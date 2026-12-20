//! AI router policy: เรียงเจ้า + circuit breaker + งบโทเคน
//!
//! เป็นชั้น "ตัดสินใจ" ล้วน ๆ ไม่เรียก HTTP เอง — เฟสนี้ Node (`lib/aiRouter.js`)
//! ยังเป็นคนเรียก API จริงตามลำดับที่ policy นี้บอก ส่วนการย้ายตัวเรียกมา Rust
//! เป็นเฟสถัดไป (ดู `docs/RUST-MIGRATION.md`)
//!
//! พฤติกรรมอิงของเดิมใน Node:
//! - ลำดับเจ้าเริ่มต้น: gemini, groq, openrouter, zai, cloudflare, tokenrouter, paid
//!   (เจ้าฟรีก่อน เจ้าจ่ายถูกเป็นตัวสำรองท้ายสุด)
//! - เจ้าที่พังติดกันถึง threshold (429/โควตาหมด/timeout/5xx/คำตอบว่าง)
//!   จะถูก circuit breaker เปิดข้ามไปชั่วคราว แล้วลองใหม่หลัง cooldown (half-open)
//! - งบโทเคนต่อผู้ใช้/ต่อ guild: 0 = ไม่จำกัด, จองงบก่อนเรียก
//!   เรียกไม่สำเร็จทุกเจ้าต้องคืนงบที่จอง (release) ไม่หักผู้ใช้
//! - เรื่องเงิน/สลิปห้ามให้ LLM ตัดสิน: [`is_money_decision_purpose`]

use std::collections::HashMap;
use std::fmt;

/// ลำดับเจ้าเริ่มต้น ตรงกับ `DEFAULT_ORDER` ใน `lib/aiRouter.js`
pub const DEFAULT_PROVIDER_ORDER: [&str; 7] = [
    "gemini",
    "groq",
    "openrouter",
    "zai",
    "cloudflare",
    "tokenrouter",
    "paid",
];

/// purpose ที่ห้ามส่งให้ LLM ตัดสินเด็ดขาด (ตรงกับ `MONEY_PURPOSES` ใน Node)
pub fn is_money_decision_purpose(purpose: &str) -> bool {
    matches!(
        purpose.trim().to_ascii_lowercase().as_str(),
        "slip"
            | "slip_verify"
            | "payment"
            | "payment_verify"
            | "money"
            | "refund_decision"
            | "order_approve"
    )
}

/// ประมาณโทเคนจากจำนวนตัวอักษร สูตรเดียวกับ Node: max(10, ceil(chars/3))
pub fn estimate_tokens(prompt_chars: usize, reply_chars: usize) -> u64 {
    let total = prompt_chars.saturating_add(reply_chars);
    ((total as u64).div_ceil(3)).max(10)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CircuitState {
    Closed,
    Open,
    HalfOpen,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Provider {
    pub name: String,
    /// น้อย = ลองก่อน (เจ้าฟรีใส่เลขน้อย เจ้าจ่ายใส่เลขมาก)
    pub priority: u32,
    pub enabled: bool,
}

impl Provider {
    pub fn new(name: impl Into<String>, priority: u32) -> Self {
        Self { name: name.into(), priority, enabled: true }
    }
}

#[derive(Debug, Clone)]
struct ProviderState {
    provider: Provider,
    circuit: CircuitState,
    consecutive_failures: u32,
    open_until_ms: i64,
    /// half-open อนุญาตคำขอทดลองทีละ 1 ราย กันยิงซ้ำตอนเจ้ายังไม่ฟื้น
    probe_in_flight: bool,
}

/// งบโทเคนของขอบเขตหนึ่ง (ผู้ใช้รายคน หรือ guild หนึ่ง)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TokenBudget {
    /// 0 = ไม่จำกัด (ตามธรรมเนียม env เดิม AI_*_DAILY_TOKEN_BUDGET)
    pub limit: u64,
    pub used: u64,
    pub reserved: u64,
}

impl TokenBudget {
    pub fn new(limit: u64) -> Self {
        Self { limit, used: 0, reserved: 0 }
    }

    pub fn remaining(&self) -> Option<u64> {
        if self.limit == 0 {
            None // ไม่จำกัด
        } else {
            Some(self.limit.saturating_sub(self.used).saturating_sub(self.reserved))
        }
    }

    fn can_reserve(&self, tokens: u64) -> bool {
        self.remaining().map(|r| tokens <= r).unwrap_or(true)
    }
}

/// ใบจองงบโทเคน ต้อง settle (ใช้จริง) หรือ release (คืน) เสมอ
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reservation {
    pub user_id: String,
    pub guild_id: String,
    pub tokens: u64,
    /// วันเวลาไทยที่จอง (จาก `reserve_tokens_at`) ใบจองข้ามเที่ยงคืน
    /// จะปิดโดยไม่แตะงบของวันใหม่ เพราะงบวันเก่าถูกล้างไปแล้ว
    pub day: Option<i64>,
}

/// เลขวันตามเวลาไทย (UTC+7) ใช้ตัดรอบงบรายวันให้ตรงผู้ใช้
/// ตรงกับ `dayKey` ใน `lib/aiRouter.js`
pub fn thai_day_key(now_ms: i64) -> i64 {
    const DAY_MS: i64 = 24 * 60 * 60 * 1000;
    const THAI_OFFSET_MS: i64 = 7 * 60 * 60 * 1000;
    now_ms.saturating_add(THAI_OFFSET_MS).div_euclid(DAY_MS)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RouterError {
    UnknownProvider(String),
    BudgetExceeded { scope: &'static str, limit: u64, requested: u64 },
    InvalidReservation,
}

impl fmt::Display for RouterError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnknownProvider(name) => write!(f, "ไม่รู้จักเจ้า AI: {name}"),
            Self::BudgetExceeded { scope, limit, requested } => {
                write!(f, "งบโทเคน {scope} ไม่พอ (เพดาน {limit} ขอจอง {requested})")
            }
            Self::InvalidReservation => write!(f, "ใบจองงบโทเคนไม่ถูกต้องหรือคืนไปแล้ว"),
        }
    }
}

impl std::error::Error for RouterError {}

#[derive(Debug, Clone)]
pub struct AiRouterPolicy {
    providers: Vec<ProviderState>,
    failure_threshold: u32,
    cooldown_ms: i64,
    user_daily_limit: u64,
    guild_daily_limit: u64,
    user_budgets: HashMap<String, TokenBudget>,
    guild_budgets: HashMap<String, TokenBudget>,
    /// วันเวลาไทยล่าสุดที่เห็น ใช้ล้างงบอัตโนมัติเมื่อข้ามวัน
    current_day: Option<i64>,
}

impl AiRouterPolicy {
    /// `failure_threshold` = พังติดกันกี่ครั้งจึงเปิดวงจร (อย่างน้อย 1)
    /// `cooldown_ms` = ข้ามเจ้านั้นนานเท่าไรก่อนลองใหม่
    /// เพดานงบ 0 = ไม่จำกัด
    pub fn new(
        mut providers: Vec<Provider>,
        failure_threshold: u32,
        cooldown_ms: i64,
        user_daily_limit: u64,
        guild_daily_limit: u64,
    ) -> Self {
        providers.sort_by(|a, b| a.priority.cmp(&b.priority).then_with(|| a.name.cmp(&b.name)));
        // ชื่อซ้ำเก็บตัวแรกตามลำดับ priority
        providers.dedup_by(|a, b| a.name == b.name);
        Self {
            providers: providers
                .into_iter()
                .map(|provider| ProviderState {
                    provider,
                    circuit: CircuitState::Closed,
                    consecutive_failures: 0,
                    open_until_ms: 0,
                    probe_in_flight: false,
                })
                .collect(),
            failure_threshold: failure_threshold.max(1),
            cooldown_ms: cooldown_ms.max(0),
            user_daily_limit,
            guild_daily_limit,
            user_budgets: HashMap::new(),
            guild_budgets: HashMap::new(),
            current_day: None,
        }
    }

    /// สร้างจากลำดับเริ่มต้นของ Node (ทุกเจ้าเปิดใช้ priority ตามลำดับ)
    pub fn with_default_providers(
        failure_threshold: u32,
        cooldown_ms: i64,
        user_daily_limit: u64,
        guild_daily_limit: u64,
    ) -> Self {
        let providers = DEFAULT_PROVIDER_ORDER
            .iter()
            .enumerate()
            .map(|(i, name)| Provider::new(*name, (i as u32) * 10))
            .collect();
        Self::new(providers, failure_threshold, cooldown_ms, user_daily_limit, guild_daily_limit)
    }

    fn find_mut(&mut self, name: &str) -> Option<&mut ProviderState> {
        self.providers.iter_mut().find(|p| p.provider.name == name)
    }

    pub fn circuit_state(&self, name: &str) -> Option<CircuitState> {
        self.providers
            .iter()
            .find(|p| p.provider.name == name)
            .map(|p| p.circuit)
    }

    /// รายชื่อเจ้าที่ลองได้ตอนนี้ เรียงตาม priority
    /// ข้ามเจ้าที่ปิดใช้/วงจรเปิดอยู่ เจ้าที่ครบ cooldown จะกลายเป็น half-open
    /// และถูกเสนอเป็นคำขอทดลอง (probe) เพียงรายเดียวจนกว่าจะรู้ผล
    pub fn ordered_candidates(&mut self, now_ms: i64) -> Vec<String> {
        let mut out = Vec::new();
        for state in &mut self.providers {
            if !state.provider.enabled {
                continue;
            }
            match state.circuit {
                CircuitState::Closed => out.push(state.provider.name.clone()),
                CircuitState::Open => {
                    if now_ms >= state.open_until_ms {
                        state.circuit = CircuitState::HalfOpen;
                        state.probe_in_flight = true;
                        out.push(state.provider.name.clone());
                    }
                }
                CircuitState::HalfOpen => {
                    if !state.probe_in_flight {
                        state.probe_in_flight = true;
                        out.push(state.provider.name.clone());
                    }
                }
            }
        }
        out
    }

    pub fn record_success(&mut self, name: &str) -> Result<(), RouterError> {
        let state = self
            .find_mut(name)
            .ok_or_else(|| RouterError::UnknownProvider(name.to_string()))?;
        state.circuit = CircuitState::Closed;
        state.consecutive_failures = 0;
        state.open_until_ms = 0;
        state.probe_in_flight = false;
        Ok(())
    }

    /// บันทึกความล้มเหลว คืนสถานะวงจรหลังบันทึก
    /// `retry_after_ms` จาก header Retry-After ของเจ้า (ถ้ามี) จะยืด cooldown ให้
    pub fn record_failure(
        &mut self,
        name: &str,
        now_ms: i64,
        retry_after_ms: Option<i64>,
    ) -> Result<CircuitState, RouterError> {
        self.record_failure_with_status(name, now_ms, retry_after_ms, 0)
    }

    /// เหมือน `record_failure` แต่รู้ HTTP status ด้วย
    /// เจ้าตอบ 429 = โควตาหมด/ชนลิมิต พักเจ้านั้นทันทีไม่ต้องรอครบ threshold
    /// (พฤติกรรมเดียวกับฝั่ง Node) เคารพ Retry-After ถ้ายาวกว่า cooldown ปกติ
    pub fn record_failure_with_status(
        &mut self,
        name: &str,
        now_ms: i64,
        retry_after_ms: Option<i64>,
        status: u16,
    ) -> Result<CircuitState, RouterError> {
        let threshold = self.failure_threshold;
        let cooldown = self.cooldown_ms.max(retry_after_ms.unwrap_or(0).max(0));
        let state = self
            .find_mut(name)
            .ok_or_else(|| RouterError::UnknownProvider(name.to_string()))?;
        state.consecutive_failures = state.consecutive_failures.saturating_add(1);
        state.probe_in_flight = false;
        if status == 429
            || state.circuit == CircuitState::HalfOpen
            || state.consecutive_failures >= threshold
        {
            state.circuit = CircuitState::Open;
            state.open_until_ms = now_ms.saturating_add(cooldown);
        }
        Ok(state.circuit)
    }

    fn user_budget(&mut self, user_id: &str) -> &mut TokenBudget {
        let limit = self.user_daily_limit;
        self.user_budgets.entry(user_id.to_string()).or_insert_with(|| TokenBudget::new(limit))
    }

    fn guild_budget(&mut self, guild_id: &str) -> &mut TokenBudget {
        let limit = self.guild_daily_limit;
        self.guild_budgets.entry(guild_id.to_string()).or_insert_with(|| TokenBudget::new(limit))
    }

    pub fn user_budget_snapshot(&self, user_id: &str) -> TokenBudget {
        self.user_budgets.get(user_id).copied().unwrap_or_else(|| TokenBudget::new(self.user_daily_limit))
    }

    pub fn guild_budget_snapshot(&self, guild_id: &str) -> TokenBudget {
        self.guild_budgets.get(guild_id).copied().unwrap_or_else(|| TokenBudget::new(self.guild_daily_limit))
    }

    /// จองงบก่อนเรียก AI ทั้งโควตาผู้ใช้และ guild ต้องพอ ไม่งั้นไม่จองเลยสักฝั่ง
    /// guild_id ว่าง = ไม่คิดโควตา guild (เช่น DM)
    pub fn reserve_tokens(
        &mut self,
        user_id: &str,
        guild_id: &str,
        tokens: u64,
    ) -> Result<Reservation, RouterError> {
        self.reserve_inner(user_id, guild_id, tokens, None)
    }

    /// จองงบพร้อมบอกเวลาปัจจุบัน ข้ามวันเวลาไทยแล้วงบรายวันล้างเอง
    /// ไม่ต้องมีใครมาคอยเรียก `reset_daily_budgets` ตอนเที่ยงคืน
    pub fn reserve_tokens_at(
        &mut self,
        user_id: &str,
        guild_id: &str,
        tokens: u64,
        now_ms: i64,
    ) -> Result<Reservation, RouterError> {
        let day = thai_day_key(now_ms);
        if self.current_day != Some(day) {
            if self.current_day.is_some() {
                self.user_budgets.clear();
                self.guild_budgets.clear();
            }
            self.current_day = Some(day);
        }
        self.reserve_inner(user_id, guild_id, tokens, Some(day))
    }

    fn reserve_inner(
        &mut self,
        user_id: &str,
        guild_id: &str,
        tokens: u64,
        day: Option<i64>,
    ) -> Result<Reservation, RouterError> {
        if !self.user_budget(user_id).can_reserve(tokens) {
            return Err(RouterError::BudgetExceeded {
                scope: "user",
                limit: self.user_daily_limit,
                requested: tokens,
            });
        }
        if !guild_id.is_empty() && !self.guild_budget(guild_id).can_reserve(tokens) {
            return Err(RouterError::BudgetExceeded {
                scope: "guild",
                limit: self.guild_daily_limit,
                requested: tokens,
            });
        }
        self.user_budget(user_id).reserved += tokens;
        if !guild_id.is_empty() {
            self.guild_budget(guild_id).reserved += tokens;
        }
        Ok(Reservation {
            user_id: user_id.to_string(),
            guild_id: guild_id.to_string(),
            tokens,
            day,
        })
    }

    /// ปิดใบจองด้วยยอดใช้จริง (อาจน้อยกว่าที่จอง ส่วนต่างคืนอัตโนมัติ
    /// ใช้จริงเกินที่จองก็บันทึกตามจริง เพื่อไม่ให้งบหายจากบัญชี)
    pub fn settle_tokens(&mut self, reservation: &Reservation, actual_tokens: u64) -> Result<(), RouterError> {
        if let (Some(day), Some(current)) = (reservation.day, self.current_day) {
            if day != current {
                return Ok(()); // ข้ามวันไปแล้ว ยอดใช้เป็นของวันเก่า ไม่นับเข้าวันใหม่
            }
        }
        self.take_reservation(reservation)?;
        self.user_budget(&reservation.user_id).used += actual_tokens;
        if !reservation.guild_id.is_empty() {
            self.guild_budget(&reservation.guild_id).used += actual_tokens;
        }
        Ok(())
    }

    /// คืนใบจองทั้งหมด (ทุกเจ้าพัง/คำตอบจากแคช) ไม่หักงบใคร
    pub fn release_tokens(&mut self, reservation: &Reservation) -> Result<(), RouterError> {
        self.take_reservation(reservation)
    }

    fn take_reservation(&mut self, reservation: &Reservation) -> Result<(), RouterError> {
        // ใบจองของวันก่อน: งบวันนั้นถูกล้างตอนข้ามวันไปแล้ว
        // ปิดใบเฉย ๆ ไม่แตะงบวันใหม่ (settle ก็ไม่นับยอดใช้เข้าวันใหม่)
        if let (Some(day), Some(current)) = (reservation.day, self.current_day) {
            if day != current {
                return Ok(());
            }
        }
        // ตรวจทั้งสองฝั่งก่อนหัก กันสภาพหักฝั่งเดียว
        if self.user_budget(&reservation.user_id).reserved < reservation.tokens {
            return Err(RouterError::InvalidReservation);
        }
        if !reservation.guild_id.is_empty()
            && self.guild_budget(&reservation.guild_id).reserved < reservation.tokens
        {
            return Err(RouterError::InvalidReservation);
        }
        self.user_budget(&reservation.user_id).reserved -= reservation.tokens;
        if !reservation.guild_id.is_empty() {
            self.guild_budget(&reservation.guild_id).reserved -= reservation.tokens;
        }
        Ok(())
    }

    /// เริ่มวันใหม่: ล้างยอดใช้/จองของทุกงบ (ผู้เรียกเป็นคนกำหนดเขตวัน)
    /// ปกติใช้ `reserve_tokens_at` ให้ล้างเองตามวันเวลาไทยก็พอ
    pub fn reset_daily_budgets(&mut self) {
        self.user_budgets.clear();
        self.guild_budgets.clear();
        self.current_day = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn policy() -> AiRouterPolicy {
        AiRouterPolicy::new(
            vec![
                Provider::new("paid", 60),
                Provider::new("gemini", 0),
                Provider::new("groq", 10),
            ],
            3,
            60_000,
            1_000,
            5_000,
        )
    }

    #[test]
    fn candidates_sorted_by_priority_and_skip_disabled() {
        let mut p = AiRouterPolicy::new(
            vec![
                Provider::new("paid", 60),
                Provider { name: "groq".into(), priority: 10, enabled: false },
                Provider::new("gemini", 0),
            ],
            3,
            60_000,
            0,
            0,
        );
        assert_eq!(p.ordered_candidates(0), vec!["gemini", "paid"]);
    }

    #[test]
    fn default_order_matches_node() {
        let mut p = AiRouterPolicy::with_default_providers(3, 60_000, 0, 0);
        assert_eq!(p.ordered_candidates(0), DEFAULT_PROVIDER_ORDER.to_vec());
    }

    #[test]
    fn circuit_opens_after_threshold_and_half_open_probe() {
        let mut p = policy();
        for i in 0..2 {
            assert_eq!(p.record_failure("gemini", i, None).unwrap(), CircuitState::Closed);
        }
        assert_eq!(p.record_failure("gemini", 2, None).unwrap(), CircuitState::Open);
        // ช่วง cooldown ข้าม gemini
        assert_eq!(p.ordered_candidates(1_000), vec!["groq", "paid"]);
        // ครบ cooldown (เปิดตอน 2 + 60_000) เสนอเป็น probe
        let candidates = p.ordered_candidates(60_002);
        assert_eq!(candidates, vec!["gemini", "groq", "paid"]);
        assert_eq!(p.circuit_state("gemini"), Some(CircuitState::HalfOpen));
        // probe ยังไม่รู้ผล ไม่เสนอซ้ำให้รายถัดไป
        assert_eq!(p.ordered_candidates(60_003), vec!["groq", "paid"]);
        // probe สำเร็จ ปิดวงจร กลับมาใช้ปกติ
        p.record_success("gemini").unwrap();
        assert_eq!(p.circuit_state("gemini"), Some(CircuitState::Closed));
        assert_eq!(p.ordered_candidates(60_004), vec!["gemini", "groq", "paid"]);
    }

    #[test]
    fn half_open_failure_reopens_and_retry_after_extends_cooldown() {
        let mut p = policy();
        for i in 0..3 {
            p.record_failure("groq", i, None).unwrap();
        }
        assert_eq!(p.circuit_state("groq"), Some(CircuitState::Open));
        let _ = p.ordered_candidates(60_002); // -> half-open probe
        // probe พังอีก และเจ้าสั่ง Retry-After 5 นาที
        let state = p.record_failure("groq", 60_100, Some(300_000)).unwrap();
        assert_eq!(state, CircuitState::Open);
        assert!(!p.ordered_candidates(120_000).contains(&"groq".to_string()));
        assert!(p.ordered_candidates(360_100).contains(&"groq".to_string()));
    }

    #[test]
    fn success_resets_failure_streak() {
        let mut p = policy();
        p.record_failure("gemini", 0, None).unwrap();
        p.record_failure("gemini", 1, None).unwrap();
        p.record_success("gemini").unwrap();
        p.record_failure("gemini", 2, None).unwrap();
        p.record_failure("gemini", 3, None).unwrap();
        assert_eq!(p.circuit_state("gemini"), Some(CircuitState::Closed));
        assert!(p.record_failure("nope", 0, None).is_err());
    }

    #[test]
    fn token_budget_reserve_settle_release() {
        let mut p = policy(); // user 1_000 / guild 5_000
        let r1 = p.reserve_tokens("u1", "g1", 400).unwrap();
        assert_eq!(p.user_budget_snapshot("u1").remaining(), Some(600));
        // จองเกินงบผู้ใช้ไม่ได้ และต้องไม่ไปแตะงบ guild
        assert!(matches!(
            p.reserve_tokens("u1", "g1", 601),
            Err(RouterError::BudgetExceeded { scope: "user", .. })
        ));
        assert_eq!(p.guild_budget_snapshot("g1").reserved, 400);

        // ใช้จริงน้อยกว่าที่จอง ส่วนต่างคืน
        p.settle_tokens(&r1, 250).unwrap();
        let user = p.user_budget_snapshot("u1");
        assert_eq!((user.used, user.reserved, user.remaining()), (250, 0, Some(750)));

        // ทุกเจ้าพัง คืนใบจอง ไม่หักงบ
        let r2 = p.reserve_tokens("u1", "g1", 300).unwrap();
        p.release_tokens(&r2).unwrap();
        assert_eq!(p.user_budget_snapshot("u1").used, 250);
        // คืนซ้ำใบเดิมต้อง error ไม่ใช่ลดงบติดลบเงียบ ๆ
        assert!(p.release_tokens(&r2).is_err());

        p.reset_daily_budgets();
        assert_eq!(p.user_budget_snapshot("u1").remaining(), Some(1_000));
    }

    #[test]
    fn guild_budget_and_unlimited() {
        let mut p = AiRouterPolicy::new(vec![Provider::new("gemini", 0)], 3, 1_000, 0, 100);
        // ผู้ใช้ไม่จำกัด แต่ guild จำกัด 100
        assert!(p.reserve_tokens("u1", "g1", 101).is_err());
        let r = p.reserve_tokens("u1", "", 10_000).unwrap(); // DM ไม่คิด guild
        p.settle_tokens(&r, 10_000).unwrap();
        assert_eq!(p.user_budget_snapshot("u1").remaining(), None);
    }

    #[test]
    fn rate_limit_429_opens_circuit_immediately() {
        let mut p = policy(); // threshold 3 แต่ 429 ครั้งเดียวต้องพักเลย
        let state = p.record_failure_with_status("gemini", 0, Some(120_000), 429).unwrap();
        assert_eq!(state, CircuitState::Open);
        assert_eq!(p.ordered_candidates(60_000), vec!["groq", "paid"]);
        // Retry-After 2 นาที ยาวกว่า cooldown ปกติ 1 นาที ต้องเคารพตัวที่ยาวกว่า
        assert!(p.ordered_candidates(120_000).contains(&"gemini".to_string()));
        // status อื่นยังนับตาม threshold เดิม
        let mut p = policy();
        assert_eq!(
            p.record_failure_with_status("gemini", 0, None, 500).unwrap(),
            CircuitState::Closed
        );
    }

    #[test]
    fn daily_budget_rolls_over_at_thai_midnight() {
        // 2026-01-01 16:59 UTC = 23:59 เวลาไทย / 17:00 UTC = เที่ยงคืนไทยวันถัดไป
        let before_midnight = 1_767_286_740_000; // 2026-01-01T16:59:00Z
        let after_midnight = before_midnight + 60_000;
        assert_ne!(thai_day_key(before_midnight), thai_day_key(after_midnight));

        let mut p = policy(); // ผู้ใช้เพดาน 1,000/วัน
        let r = p.reserve_tokens_at("u1", "g1", 1_000, before_midnight).unwrap();
        assert!(p.reserve_tokens_at("u1", "g1", 1, before_midnight).is_err());
        // ข้ามเที่ยงคืนไทย งบเริ่มใหม่ จองเต็มเพดานได้อีก
        let r2 = p.reserve_tokens_at("u1", "g1", 1_000, after_midnight).unwrap();
        // ใบจองวันเก่าปิดทีหลังต้องไม่แตะงบวันใหม่
        p.settle_tokens(&r, 1_000).unwrap();
        assert_eq!(p.user_budget_snapshot("u1").used, 0);
        assert_eq!(p.user_budget_snapshot("u1").reserved, 1_000);
        p.release_tokens(&r2).unwrap();
        assert_eq!(p.user_budget_snapshot("u1").remaining(), Some(1_000));
    }

    #[test]
    fn money_purpose_and_estimate_match_node_rules() {
        assert!(is_money_decision_purpose("slip_verify"));
        assert!(is_money_decision_purpose(" REFUND_DECISION "));
        assert!(!is_money_decision_purpose("chat"));
        assert_eq!(estimate_tokens(0, 0), 10);
        assert_eq!(estimate_tokens(90, 0), 30);
        assert_eq!(estimate_tokens(91, 0), 31);
    }
}
