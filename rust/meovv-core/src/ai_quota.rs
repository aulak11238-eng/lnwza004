//! โควตา AI ราย guild ตามแพ็กที่ซื้อ (ย้ายตรรกะจาก `lib/aiQuota.js`)
//!
//! ชั้นนี้เป็นนโยบายล้วนในหน่วยความจำ: บอกได้ว่า guild นี้เหลือโทเคนเท่าไร
//! เรียกต่อได้ไหม และตอบได้ยาวสุดกี่โทเคน แต่ยังไม่หักเงิน ไม่เปิดแพ็กให้ใครเอง
//! การซื้อ/ต่ออายุแพ็กยังเป็นของระบบเดิม (Node + ร้าน) จนกว่าจะเทียบผลกันครบ
//! เวลาทุกจุดรับเป็น `now_ms` จากผู้เรียก เทสต์จึงไม่ต้องรอเวลาจริง

use std::collections::HashMap;
use std::fmt;

/// รอบโควตาหนึ่งรอบ = 30 วัน ตรงกับของเดิมใน Node
pub const QUOTA_WINDOW_MS: i64 = 30 * 24 * 60 * 60 * 1000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlanPreset {
    /// รหัสสินค้าในร้าน (`None` = แพ็กฟรี ไม่ได้ขาย)
    pub product_id: Option<&'static str>,
    pub code: &'static str,
    pub name: &'static str,
    pub monthly_token_limit: u64,
    pub max_output_tokens: u64,
}

/// แพ็กทั้งหมด ตัวเลขตรงกับ `AI_PLAN_PRESETS` ใน `lib/aiQuota.js`
pub const PLAN_PRESETS: [PlanPreset; 4] = [
    PlanPreset {
        product_id: None,
        code: "free",
        name: "Free Trial AI",
        monthly_token_limit: 5_000,
        max_output_tokens: 350,
    },
    PlanPreset {
        product_id: Some("ai_starter_50k"),
        code: "starter",
        name: "Starter AI (50K โทเคน/เดือน)",
        monthly_token_limit: 50_000,
        max_output_tokens: 600,
    },
    PlanPreset {
        product_id: Some("ai_pro_250k"),
        code: "pro",
        name: "Pro AI (250K โทเคน/เดือน)",
        monthly_token_limit: 250_000,
        max_output_tokens: 900,
    },
    PlanPreset {
        product_id: Some("ai_ultra_1m"),
        code: "ultra",
        name: "Ultra Flagship AI (1M โทเคน/เดือน)",
        monthly_token_limit: 1_000_000,
        max_output_tokens: 1_200,
    },
];

pub fn free_plan() -> PlanPreset {
    PLAN_PRESETS[0]
}

/// หาแพ็กจากรหัสสินค้าในร้าน แพ็กฟรีคืน `None` เพราะไม่ได้มาจากการซื้อ
pub fn plan_by_product_id(product_id: &str) -> Option<PlanPreset> {
    let id = product_id.trim();
    PLAN_PRESETS
        .iter()
        .copied()
        .find(|p| p.product_id == Some(id))
}

pub fn plan_by_code(code: &str) -> Option<PlanPreset> {
    let code = code.trim();
    PLAN_PRESETS.iter().copied().find(|p| p.code == code)
}

/// guild id ของ Discord เป็นตัวเลข 15–22 หลัก นอกนั้นถือว่าใช้ไม่ได้
pub fn is_valid_guild_id(guild_id: &str) -> bool {
    let id = guild_id.trim();
    (15..=22).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
}

/// ดึง guild id จากออเดอร์: ช่องตรงมาก่อน ไม่มีค่อยหาเลข 17–20 หลักในโน้ต
/// (พฤติกรรมเดียวกับ `extractGuildIdFromOrder` ฝั่ง Node)
pub fn extract_guild_id(direct: &str, note: &str) -> Option<String> {
    let direct = direct.trim();
    if is_valid_guild_id(direct) {
        return Some(direct.to_string());
    }
    // หาเลขติดกันยาว 17–20 หลักในโน้ต เอาชุดแรกที่เข้าเกณฑ์
    let bytes = note.as_bytes();
    let mut start: Option<usize> = None;
    for i in 0..=bytes.len() {
        let is_digit = i < bytes.len() && bytes[i].is_ascii_digit();
        match (start, is_digit) {
            (None, true) => start = Some(i),
            (Some(s), false) => {
                if (17..=20).contains(&(i - s)) {
                    return Some(note[s..i].to_string());
                }
                start = None;
            }
            _ => {}
        }
    }
    None
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GuildQuota {
    pub guild_id: String,
    pub plan_code: String,
    pub plan_name: String,
    pub monthly_token_limit: u64,
    pub used_tokens: u64,
    pub max_output_tokens: u64,
    pub reset_at_ms: i64,
}

impl GuildQuota {
    fn from_plan(guild_id: &str, plan: PlanPreset, now_ms: i64) -> Self {
        Self {
            guild_id: guild_id.to_string(),
            plan_code: plan.code.to_string(),
            plan_name: plan.name.to_string(),
            monthly_token_limit: plan.monthly_token_limit,
            used_tokens: 0,
            max_output_tokens: plan.max_output_tokens,
            reset_at_ms: now_ms.saturating_add(QUOTA_WINDOW_MS),
        }
    }

    pub fn remaining_tokens(&self) -> u64 {
        self.monthly_token_limit.saturating_sub(self.used_tokens)
    }

    /// ครบรอบ 30 วันแล้วเริ่มรอบใหม่ ยอดใช้กลับเป็นศูนย์
    fn roll_window(&mut self, now_ms: i64) {
        if now_ms >= self.reset_at_ms {
            self.used_tokens = 0;
            self.reset_at_ms = now_ms.saturating_add(QUOTA_WINDOW_MS);
        }
    }
}

/// ผลตรวจโควตาก่อนเรียก AI ผู้เรียกเอาไปตัดสินใจต่อเอง
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QuotaDecision {
    pub allowed: bool,
    pub plan_code: String,
    pub remaining_tokens: u64,
    pub max_output_tokens: u64,
    pub reset_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum QuotaError {
    InvalidGuildId(String),
    UnknownPlan(String),
}

impl fmt::Display for QuotaError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidGuildId(id) => {
                write!(f, "Guild ID ไม่ถูกต้อง (ต้องเป็นตัวเลข 15–22 หลัก): {id}")
            }
            Self::UnknownPlan(code) => write!(f, "ไม่รู้จักแพ็ก AI: {code}"),
        }
    }
}

impl std::error::Error for QuotaError {}

/// สมุดโควตาทุก guild (ในหน่วยความจำ ชั้นเก็บถาวรเป็นงานเฟสถัดไป)
#[derive(Debug, Default, Clone)]
pub struct QuotaBook {
    quotas: HashMap<String, GuildQuota>,
}

impl QuotaBook {
    pub fn new() -> Self {
        Self::default()
    }

    /// อ่านโควตาปัจจุบัน guild ที่ยังไม่มีแพ็กได้แพ็กฟรี
    /// guild id ใช้ไม่ได้ก็ได้ภาพแพ็กฟรีกลับไป แต่ไม่บันทึกอะไรไว้
    pub fn quota(&mut self, guild_id: &str, now_ms: i64) -> GuildQuota {
        let id = guild_id.trim();
        if !is_valid_guild_id(id) {
            return GuildQuota::from_plan(id, free_plan(), now_ms);
        }
        let entry = self
            .quotas
            .entry(id.to_string())
            .or_insert_with(|| GuildQuota::from_plan(id, free_plan(), now_ms));
        entry.roll_window(now_ms);
        entry.clone()
    }

    pub fn check(&mut self, guild_id: &str, now_ms: i64) -> QuotaDecision {
        let q = self.quota(guild_id, now_ms);
        QuotaDecision {
            allowed: q.remaining_tokens() > 0,
            remaining_tokens: q.remaining_tokens(),
            plan_code: q.plan_code,
            max_output_tokens: q.max_output_tokens,
            reset_at_ms: q.reset_at_ms,
        }
    }

    /// หักโทเคนที่ใช้จริง คืนโควตาล่าสุด
    /// guild id ใช้ไม่ได้คืน `None` ไม่บันทึก (ตรงกับฝั่ง Node)
    pub fn consume(&mut self, guild_id: &str, tokens: u64, now_ms: i64) -> Option<GuildQuota> {
        let id = guild_id.trim();
        if !is_valid_guild_id(id) {
            return None;
        }
        let _ = self.quota(id, now_ms); // ให้รอบ 30 วันเลื่อนก่อนหัก
        let entry = self.quotas.get_mut(id)?;
        entry.used_tokens = entry.used_tokens.saturating_add(tokens);
        Some(entry.clone())
    }

    /// คืนโทเคนที่หักไปแล้ว เช่น เรียก AI ทุกเจ้าไม่สำเร็จหลังจองไว้
    /// ลดยอดใช้แต่ไม่ต่ำกว่าศูนย์
    pub fn refund(&mut self, guild_id: &str, tokens: u64, now_ms: i64) -> Option<GuildQuota> {
        let id = guild_id.trim();
        if !is_valid_guild_id(id) {
            return None;
        }
        let _ = self.quota(id, now_ms);
        let entry = self.quotas.get_mut(id)?;
        entry.used_tokens = entry.used_tokens.saturating_sub(tokens);
        Some(entry.clone())
    }

    /// เปิดแพ็กให้ guild (หลังระบบหลักยืนยันการซื้อแล้วเท่านั้น)
    /// เริ่มรอบใหม่ทันที ยอดใช้กลับเป็นศูนย์
    pub fn activate_plan(
        &mut self,
        guild_id: &str,
        plan_code: &str,
        now_ms: i64,
    ) -> Result<GuildQuota, QuotaError> {
        let id = guild_id.trim();
        if !is_valid_guild_id(id) {
            return Err(QuotaError::InvalidGuildId(id.to_string()));
        }
        let plan = plan_by_code(plan_code)
            .or_else(|| plan_by_product_id(plan_code))
            .ok_or_else(|| QuotaError::UnknownPlan(plan_code.to_string()))?;
        let quota = GuildQuota::from_plan(id, plan, now_ms);
        self.quotas.insert(id.to_string(), quota.clone());
        Ok(quota)
    }

    /// เปิดแพ็กกำหนดเอง ตัวเลขถูกบีบเข้าเกณฑ์เดียวกับฝั่ง Node
    /// (เพดานอย่างน้อย 1,000 โทเคน ตอบยาว 200–2,000 โทเคน)
    pub fn activate_custom(
        &mut self,
        guild_id: &str,
        code: &str,
        name: &str,
        monthly_token_limit: u64,
        max_output_tokens: u64,
        now_ms: i64,
    ) -> Result<GuildQuota, QuotaError> {
        let id = guild_id.trim();
        if !is_valid_guild_id(id) {
            return Err(QuotaError::InvalidGuildId(id.to_string()));
        }
        let quota = GuildQuota {
            guild_id: id.to_string(),
            plan_code: code.chars().take(24).collect(),
            plan_name: name.chars().take(80).collect(),
            monthly_token_limit: monthly_token_limit.max(1_000),
            used_tokens: 0,
            max_output_tokens: max_output_tokens.clamp(200, 2_000),
            reset_at_ms: now_ms.saturating_add(QUOTA_WINDOW_MS),
        };
        self.quotas.insert(id.to_string(), quota.clone());
        Ok(quota)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const G: &str = "123456789012345678";

    #[test]
    fn presets_match_node_numbers() {
        assert_eq!(free_plan().monthly_token_limit, 5_000);
        assert_eq!(plan_by_product_id("ai_starter_50k").unwrap().monthly_token_limit, 50_000);
        assert_eq!(plan_by_product_id("ai_pro_250k").unwrap().max_output_tokens, 900);
        assert_eq!(plan_by_product_id("ai_ultra_1m").unwrap().monthly_token_limit, 1_000_000);
        // แพ็กฟรีไม่ได้มาจากการซื้อ และรหัสแปลก ๆ ต้องไม่เจอ
        assert!(plan_by_product_id("free").is_none());
        assert!(plan_by_product_id("ai_nope").is_none());
    }

    #[test]
    fn new_guild_gets_free_plan_and_invalid_id_is_not_stored() {
        let mut book = QuotaBook::new();
        let q = book.quota(G, 1_000);
        assert_eq!(q.plan_code, "free");
        assert_eq!(q.remaining_tokens(), 5_000);
        assert_eq!(q.reset_at_ms, 1_000 + QUOTA_WINDOW_MS);

        let bad = book.quota("ไม่ใช่ไอดี", 1_000);
        assert_eq!(bad.plan_code, "free");
        assert!(book.consume("ไม่ใช่ไอดี", 100, 1_000).is_none());
        assert!(book.refund("ไม่ใช่ไอดี", 100, 1_000).is_none());
    }

    #[test]
    fn consume_refund_and_exhaustion() {
        let mut book = QuotaBook::new();
        let q = book.consume(G, 4_900, 0).unwrap();
        assert_eq!(q.remaining_tokens(), 100);
        assert!(book.check(G, 0).allowed);

        let q = book.consume(G, 200, 0).unwrap(); // หักเกินเพดานได้ เหลือศูนย์ ไม่ติดลบ
        assert_eq!(q.remaining_tokens(), 0);
        assert!(!book.check(G, 0).allowed);

        // เรียกไม่สำเร็จ คืนโทเคนกลับมาใช้ต่อได้ แต่คืนเกินที่ใช้ไม่ทำให้ยอดติดลบ
        let q = book.refund(G, 999_999, 0).unwrap();
        assert_eq!(q.used_tokens, 0);
        assert_eq!(q.remaining_tokens(), 5_000);
    }

    #[test]
    fn window_rolls_after_thirty_days() {
        let mut book = QuotaBook::new();
        book.consume(G, 5_000, 0).unwrap();
        assert!(!book.check(G, QUOTA_WINDOW_MS - 1).allowed);
        let decision = book.check(G, QUOTA_WINDOW_MS);
        assert!(decision.allowed);
        assert_eq!(decision.remaining_tokens, 5_000);
        assert_eq!(decision.reset_at_ms, QUOTA_WINDOW_MS * 2);
    }

    #[test]
    fn activate_plan_resets_usage_and_rejects_bad_input() {
        let mut book = QuotaBook::new();
        book.consume(G, 5_000, 0).unwrap();
        let q = book.activate_plan(G, "ai_pro_250k", 10_000).unwrap();
        assert_eq!(q.plan_code, "pro");
        assert_eq!(q.used_tokens, 0);
        assert_eq!(q.remaining_tokens(), 250_000);
        assert_eq!(q.reset_at_ms, 10_000 + QUOTA_WINDOW_MS);

        assert!(book.activate_plan("123", "pro", 0).is_err());
        assert!(book.activate_plan(G, "แพ็กมั่ว", 0).is_err());

        // แพ็กกำหนดเองโดนบีบตัวเลขเข้าเกณฑ์
        let q = book.activate_custom(G, "custom", "แพ็กพิเศษ", 10, 99_999, 0).unwrap();
        assert_eq!(q.monthly_token_limit, 1_000);
        assert_eq!(q.max_output_tokens, 2_000);
    }

    #[test]
    fn extract_guild_id_from_direct_or_note() {
        assert_eq!(extract_guild_id(G, "").as_deref(), Some(G));
        assert_eq!(
            extract_guild_id("", &format!("ต่ออายุให้เซิร์ฟ {G} ครับ")).as_deref(),
            Some(G)
        );
        assert_eq!(extract_guild_id("สั้น", "ไม่มีเลขยาวพอ 12345"), None);
    }
}
