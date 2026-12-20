//! ตัวตรวจคะแนนเสี่ยง raid / แท็กหมู่ (pure ไม่มีฐานข้อมูล ไม่มีเครือข่าย)
//!
//! ย้ายตรรกะคะแนนจาก `lib/antiRaid.js` (evaluateJoin / evaluateMessage)
//! ซึ่งใช้สัญญาณฐานจาก `lib/moderationCopilot.js` (analyzeMessage)
//! มาเทียบผลกันก่อนสลับใช้จริงตามแผนเฟส 7 ใน `docs/RUST-MIGRATION.md`
//! ตอนนี้ยังไม่มีใครเรียกจากบอทเดิม พฤติกรรมบอทจึงไม่เปลี่ยน
//! ย้อนกลับ = ไม่เรียกโมดูลนี้
//!
//! ส่วนที่ต้องอ่านฐานข้อมูลฝั่ง JS (นับคนเข้าในหน้าต่างเวลา, ข้อความซ้ำข้ามห้อง,
//! ห้อง honeypot, กฎ automod ของเซิร์ฟเวอร์) ผู้เรียกนับมาให้เป็นตัวเลข/ธง
//! โมดูลนี้ตัดสินแค่คะแนนกับคำแนะนำเหมือนเดิม: ไม่ลบ ไม่ timeout ไม่แบนเอง
//! `auto_executable` และ `ban_suggested` เป็น false เสมอ
//!
//! ต่างจาก JS โดยตั้งใจสองจุดเล็ก ๆ:
//! - รูปแบบข้อความหลอกลวงใช้การเทียบคำใกล้กัน (ระยะห่างเป็นตัวอักษร)
//!   แทน regex จึงไม่สนขึ้นบรรทัดใหม่ระหว่างคำ ต่างจาก `.` ใน JS
//!   ที่ไม่ข้ามบรรทัด ฝั่งนี้จึงจับได้กว้างกว่าเล็กน้อย ไม่แคบกว่า
//! - อายุบัญชีรับเป็นมิลลิวินาทีตรง ๆ ผู้เรียกแปลงจากวัน/เวลาสร้างบัญชีเอง

use sha2::{Digest, Sha256};

/// เกณฑ์คะแนนตรง `actionFromScore` ใน antiRaid.js
pub const SCORE_WATCH: u32 = 20;
pub const SCORE_TIMEOUT: u32 = 50;
pub const SCORE_ALERT: u32 = 75;

const HOUR_MS: u64 = 3_600_000;
const DAY_MS: u64 = 86_400_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RaidAction {
    None,
    Watch,
    TimeoutRecommended,
    AlertAdmin,
}

impl RaidAction {
    pub fn as_str(&self) -> &'static str {
        match self {
            RaidAction::None => "none",
            RaidAction::Watch => "watch",
            RaidAction::TimeoutRecommended => "timeout_recommended",
            RaidAction::AlertAdmin => "alert_admin",
        }
    }
}

pub fn action_from_score(score: u32) -> RaidAction {
    if score >= SCORE_ALERT {
        RaidAction::AlertAdmin
    } else if score >= SCORE_TIMEOUT {
        RaidAction::TimeoutRecommended
    } else if score >= SCORE_WATCH {
        RaidAction::Watch
    } else {
        RaidAction::None
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Signal {
    pub code: &'static str,
    pub points: u32,
    pub label_th: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RaidVerdict {
    pub risk_score: u32,
    pub action: RaidAction,
    pub signals: Vec<Signal>,
    pub reasons_th: Vec<String>,
    pub suggested_timeout_minutes: u32,
    pub requires_approval: bool,
    /// เสมอ false: โมดูลนี้เสนออย่างเดียว คนต้องอนุมัติก่อนลงมือ
    pub auto_executable: bool,
    /// เสมอ false: ไม่เสนอแบนจากคะแนนอัตโนมัติ
    pub ban_suggested: bool,
    pub warning_message_th: String,
}

fn finish(mut signals: Vec<Signal>, protected_author: bool) -> RaidVerdict {
    let score = signals.iter().map(|s| s.points).sum::<u32>().min(100);
    let mut action = action_from_score(score);
    if protected_author && action != RaidAction::None {
        // แอดมิน/บอท: ไม่เสนอโทษ ให้เจ้าของตรวจกันเอง เหมือนฝั่ง JS
        action = RaidAction::Watch;
        signals.push(Signal {
            code: "protected_author",
            points: 0,
            label_th: "ผู้ส่งเป็นแอดมิน/บอท ไม่เสนอโทษ ให้เจ้าของตรวจเอง".to_string(),
        });
    }
    let reasons_th: Vec<String> = signals
        .iter()
        .filter(|s| s.points > 0)
        .map(|s| s.label_th.clone())
        .collect();
    RaidVerdict {
        risk_score: score,
        action,
        suggested_timeout_minutes: match action {
            RaidAction::TimeoutRecommended => 10,
            RaidAction::AlertAdmin => 60,
            _ => 0,
        },
        requires_approval: matches!(action, RaidAction::TimeoutRecommended | RaidAction::AlertAdmin),
        auto_executable: false,
        ban_suggested: false,
        warning_message_th: cat_warning_message(action, &reasons_th),
        signals,
        reasons_th,
    }
}

/// ข้อความเตือนบุคลิกแมว ตรง `catWarningMessage` ใน antiRaid.js
pub fn cat_warning_message(action: RaidAction, reasons_th: &[String]) -> String {
    let reason = reasons_th
        .first()
        .map(|r| format!(" ({r})"))
        .unwrap_or_default();
    match action {
        RaidAction::AlertAdmin => format!(
            "เมี้ยว! 🐱 น้องแมวเจอพฤติกรรมเสี่ยงสูง{reason} แจ้งพี่แอดมินให้มาตรวจด่วนแล้วค่ะ ใครเห็นลิงก์แปลก ๆ อย่าเพิ่งกดนะคะ 🐾"
        ),
        RaidAction::TimeoutRecommended => format!(
            "เมี้ยว~ 🐱 ข้อความนี้ดูเสี่ยง{reason} น้องแมวเสนอให้พี่แอดมินพักการส่งข้อความชั่วคราวก่อนค่ะ รอพี่ ๆ ตรวจสักครู่นะคะ 🐾"
        ),
        RaidAction::Watch => format!(
            "เมี้ยว~ 🐱 น้องแมวขอจับตาดูสักพักนะคะ{reason} เล่นกันดี ๆ ไม่ส่งลิงก์ชวน/ของฟรีแปลก ๆ น้า 🐾"
        ),
        RaidAction::None => String::new(),
    }
}

/// hash เนื้อหาแบบเดียวกับ `hashContent` ใน JS: ตัวพิมพ์เล็ก ยุบช่องว่าง
/// แล้ว SHA-256 เป็น hex ข้อความว่างคืนสตริงว่าง ไม่เก็บเนื้อหาเต็ม
pub fn hash_content(content: &str) -> String {
    let normalized = content
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if normalized.is_empty() {
        return String::new();
    }
    let digest = Sha256::digest(normalized.as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

// ---------- ตัวช่วยเทียบคำในข้อความ (แทน regex ของ JS) ----------

/// ตำแหน่งเริ่ม (หน่วยตัวอักษร) ของทุกครั้งที่เจอคำในข้อความตัวพิมพ์เล็ก
fn occurrences(haystack: &[char], needle: &str) -> Vec<(usize, usize)> {
    let needle: Vec<char> = needle.chars().collect();
    if needle.is_empty() || needle.len() > haystack.len() {
        return Vec::new();
    }
    let mut found = Vec::new();
    for start in 0..=(haystack.len() - needle.len()) {
        if haystack[start..start + needle.len()] == needle[..] {
            found.push((start, start + needle.len()));
        }
    }
    found
}

fn any_occurrence(haystack: &[char], words: &[&str]) -> Vec<(usize, usize)> {
    words.iter().flat_map(|w| occurrences(haystack, w)).collect()
}

/// มีคำกลุ่มแรกตามด้วยคำกลุ่มสอง ห่างกันไม่เกิน `max_gap` ตัวอักษรหรือไม่
/// เทียบเท่า `กลุ่มแรก.{0,max_gap}กลุ่มสอง` ใน regex ของ JS
fn near(haystack: &[char], first: &[&str], second: &[&str], max_gap: usize) -> bool {
    let firsts = any_occurrence(haystack, first);
    let seconds = any_occurrence(haystack, second);
    firsts.iter().any(|(_, first_end)| {
        seconds
            .iter()
            .any(|(second_start, _)| *second_start >= *first_end && second_start - first_end <= max_gap)
    })
}

/// สามช่วงเรียงกัน เช่น ชวนของฟรี … ชื่อของ … ลิงก์
fn near3(
    haystack: &[char],
    first: &[&str],
    second: &[&str],
    gap1: usize,
    third: &[&str],
    gap2: usize,
) -> bool {
    let firsts = any_occurrence(haystack, first);
    let seconds = any_occurrence(haystack, second);
    let thirds = any_occurrence(haystack, third);
    firsts.iter().any(|(_, first_end)| {
        seconds.iter().any(|(second_start, second_end)| {
            *second_start >= *first_end
                && second_start - first_end <= gap1
                && thirds.iter().any(|(third_start, _)| {
                    *third_start >= *second_end && third_start - second_end <= gap2
                })
        })
    })
}

fn contains_any(haystack: &[char], words: &[&str]) -> bool {
    words.iter().any(|w| !occurrences(haystack, w).is_empty())
}

const INVITE_MARKERS: [&str; 3] = ["discord.gg/", "discord.com/invite/", "discordapp.com/invite/"];
const LINK_MARKERS: [&str; 2] = ["http://", "https://"];

fn count_links(haystack: &[char]) -> usize {
    // นับแบบไม่ซ้อนกัน: https:// มี http อยู่ข้างในแต่ไม่ใช่ http://
    LINK_MARKERS
        .iter()
        .map(|m| occurrences(haystack, m).len())
        .sum()
}

// ---------- สมาชิกเข้าใหม่ ----------

#[derive(Debug, Clone, Default)]
pub struct JoinInput<'a> {
    /// อายุบัญชีเป็นมิลลิวินาที ไม่ทราบ = None (ไม่ตีว่าเป็นบัญชีใหม่)
    pub account_age_ms: Option<u64>,
    /// JS นับเฉพาะ `hasAvatar === false` ไม่ทราบให้ใส่ None
    pub has_avatar: Option<bool>,
    pub username: &'a str,
    /// จำนวนคนเข้าที่บันทึกไว้แล้วใน 10 นาทีก่อนหน้านี้ ไม่รวมคนนี้
    pub recent_joins_before: u32,
    pub is_bot: bool,
}

/// ตรง `evaluateJoin` ใน antiRaid.js (ไม่รวมการบันทึกเหตุการณ์ลงฐานข้อมูล)
pub fn evaluate_join(input: &JoinInput) -> RaidVerdict {
    let mut signals: Vec<Signal> = Vec::new();
    let mut add = |code: &'static str, points: u32, label_th: String| {
        signals.push(Signal { code, points, label_th });
    };

    if let Some(age_ms) = input.account_age_ms {
        if age_ms < HOUR_MS {
            add("account_under_1h", 45, "บัญชีเพิ่งสร้างไม่ถึง 1 ชั่วโมง".into());
        } else if age_ms < DAY_MS {
            add("account_under_1d", 30, "บัญชีอายุไม่ถึง 1 วัน".into());
        } else if age_ms < 3 * DAY_MS {
            add("account_under_3d", 15, "บัญชีอายุไม่ถึง 3 วัน".into());
        } else if age_ms < 7 * DAY_MS {
            add("account_under_7d", 8, "บัญชีอายุไม่ถึง 7 วัน".into());
        }
    }
    if input.has_avatar == Some(false) {
        add("no_avatar", 10, "ไม่มีรูปโปรไฟล์".into());
    }
    let username: Vec<char> = input.username.trim().chars().take(60).collect::<String>().to_lowercase().chars().collect();
    if contains_any(&username, &["free", "nitro", "gift", "steam", "แจก", "ฟรี", "รับรางวัล"]) {
        add("suspicious_username", 20, "ชื่อผู้ใช้มีคำชวนของฟรี/รางวัล".into());
    }
    if contains_any(&username, &INVITE_MARKERS) {
        add("invite_in_username", 25, "ชื่อผู้ใช้มีลิงก์เชิญเซิร์ฟอื่น".into());
    }

    let joins_in_window = input.recent_joins_before + 1;
    if joins_in_window >= 10 {
        add(
            "join_burst_large",
            40,
            format!("สมาชิกเข้า {joins_in_window} คนใน 10 นาที (กลุ่มก้อนใหญ่)"),
        );
    } else if joins_in_window >= 5 {
        add(
            "join_burst",
            25,
            format!("สมาชิกเข้า {joins_in_window} คนใน 10 นาที"),
        );
    }

    finish(signals, input.is_bot)
}

// ---------- ข้อความ ----------

#[derive(Debug, Clone, Default)]
pub struct MessageInput<'a> {
    pub content: &'a str,
    pub account_age_ms: Option<u64>,
    pub mention_count: u32,
    /// โพสต์ในห้อง honeypot และระบบเปิดอยู่ (ผู้เรียกเช็ก config ให้แล้ว)
    pub in_honeypot: bool,
    /// กฎ automod เดิมที่ผิด เช่น "anti_invite" พร้อมเหตุผลไทย
    /// ผู้เรียกตรวจด้วยกฎเซิร์ฟเวอร์มาก่อน โมดูลนี้ไม่เก็บคำต้องห้ามเอง
    pub automod_violation: Option<(&'a str, &'a str)>,
    /// เกณฑ์อายุบัญชีขั้นต่ำของเซิร์ฟเวอร์ (วัน) 0 = ไม่ใช้กฎนี้
    pub min_account_age_days: u32,
    /// จำนวนข้อความของผู้ส่งใน 10 วินาทีล่าสุด (รวมข้อความนี้ตามฝั่ง JS)
    pub recent_messages_10s: u32,
    pub prior_warnings: u32,
    /// ข้อความเดียวกันในห้องอื่นภายใน 5 นาที กี่ห้อง (ไม่รวมห้องนี้)
    pub duplicate_other_channels: u32,
    /// ข้อความเดียวกันที่ส่งซ้ำในห้องเดิมภายใน 5 นาที กี่ครั้งก่อนหน้านี้
    pub duplicate_repeat_before: u32,
    pub is_admin: bool,
    pub is_bot: bool,
}

/// ตรง `evaluateMessage` ใน antiRaid.js รวมสัญญาณฐานของ moderationCopilot
/// ยกเว้น personal_data_leak ที่ฝั่ง JS ตัดออกจากการคิดคะแนน raid อยู่แล้ว
pub fn evaluate_message(input: &MessageInput) -> RaidVerdict {
    let mut signals: Vec<Signal> = Vec::new();
    // คะแนนสะสมระหว่างทาง ใช้ตัดสิน repeat_offender แบบเดียวกับ JS
    let score_so_far = std::cell::Cell::new(0u32);
    let mut add = |code: &'static str, points: u32, label_th: String| {
        score_so_far.set(score_so_far.get() + points);
        signals.push(Signal { code, points, label_th });
    };

    let content: Vec<char> = input
        .content
        .trim()
        .chars()
        .take(4000)
        .collect::<String>()
        .to_lowercase()
        .chars()
        .collect();
    let age_ms = input.account_age_ms;
    let is_new_account = age_ms.is_some_and(|age| age < 3 * DAY_MS);

    if input.in_honeypot {
        add(
            "honeypot_post",
            60,
            "โพสต์ในห้อง honeypot (ห้องล่อที่สมาชิกปกติไม่ควรโพสต์)".into(),
        );
    }

    // ----- สัญญาณฐานจาก moderationCopilot -----
    if let Some((rule, reason_th)) = input.automod_violation {
        let code: &'static str = match rule {
            "anti_invite" => "automod_anti_invite",
            "bad_word" => "automod_bad_word",
            "anti_spam" => "automod_anti_spam",
            _ => "automod_violation",
        };
        add(code, 40, reason_th.to_string());
    }

    // บัญชีใหม่ตามเกณฑ์เซิร์ฟเวอร์ (checkAntiRaidMember ใน automod.js)
    let raid_flagged = match (age_ms, input.min_account_age_days) {
        (Some(age), min_days) if min_days > 0 => {
            let age_days = age / DAY_MS;
            if age_days < u64::from(min_days) {
                add(
                    "new_account",
                    15,
                    format!("บัญชีอายุเพียง {age_days} วัน (เกณฑ์เซิร์ฟ {min_days} วัน)"),
                );
                true
            } else {
                false
            }
        }
        _ => false,
    };

    let free_nitro_scam = near(&content, &["free", "แจก", "ฟรี"], &["nitro", "ไนโตร"], 20);
    if free_nitro_scam {
        add("free_nitro_scam", 50, "อ้างแจก Nitro ฟรี (รูปแบบหลอกลวงที่พบบ่อย)".into());
    }
    if near3(
        &content,
        &["steam", "discord"],
        &["gift", "ของขวัญ", "แจก"],
        20,
        &["http://", "https://", "bit.ly", "tinyurl"],
        30,
    ) {
        add("gift_scam", 50, "ลิงก์แจกของขวัญปลอม".into());
    }
    if near(
        &content,
        &["แจก", "giveaway", "airdrop"],
        &["crypto", "bitcoin", "btc", "usdt", "เหรียญคริปโต"],
        25,
    ) {
        add("crypto_giveaway_scam", 50, "อ้างแจกคริปโต/Airdrop".into());
    }
    if near(
        &content,
        &["ยืนยัน", "verify", "ล็อกอิน", "login"],
        &["รหัสผ่าน", "password", "token", "โทเคน"],
        30,
    ) {
        add("credential_phishing", 50, "ขอรหัสผ่าน/โทเคน (ฟิชชิง)".into());
    }
    if near3(
        &content,
        &["โอน", "ฝาก"],
        &["คืน", "ได้"],
        20,
        &["สองเท่า", "2เท่า", "2 เท่า", "double"],
        15,
    ) {
        add("money_double_scam", 50, "อ้างโอนแล้วได้คืนสองเท่า".into());
    }

    if contains_any(&content, &["@everyone", "@here"]) {
        add("mass_ping", 35, "แท็ก @everyone/@here".into());
    }
    if input.mention_count >= 6 {
        add(
            "many_mentions",
            25,
            format!("แท็กสมาชิก {} คนในข้อความเดียว", input.mention_count),
        );
    }

    let links = count_links(&content);
    if links >= 4 {
        add("many_links", 20, format!("ใส่ลิงก์ {links} ลิงก์ในข้อความเดียว"));
    }
    let mut new_account_link = false;
    if links >= 1 && raid_flagged {
        add("new_account_link", 20, "บัญชีใหม่ส่งลิงก์ทันที".into());
        new_account_link = true;
    }
    if input.recent_messages_10s >= 8 {
        add(
            "burst_spam",
            30,
            format!("ส่ง {} ข้อความใน 10 วินาที", input.recent_messages_10s),
        );
    }
    if has_char_flood(&content) {
        add("char_flood", 10, "ตัวอักษรซ้ำยาวผิดปกติ".into());
    }
    if input.prior_warnings >= 3 && score_so_far.get() > 0 {
        add(
            "repeat_offender",
            15,
            format!("เคยถูกเตือนแล้ว {} ครั้ง", input.prior_warnings),
        );
    }

    // ----- สัญญาณ raid เสริมจาก antiRaid (ข้ามถ้าเจอ free_nitro_scam แล้ว) -----
    if !free_nitro_scam {
        if near3(
            &content,
            &["free", "แจก", "ฟรี", "รับฟรี"],
            &["nitro", "ไนโตร", "gift", "ของขวัญ", "steam", "robux", "v-bucks", "vbucks"],
            25,
            &["http://", "https://", "bit.ly", "tinyurl", "discord.gg"],
            40,
        ) {
            add(
                "free_gift_link",
                45,
                "ชวนรับของฟรีพร้อมลิงก์ (รูปแบบหลอกลวงที่พบบ่อย)".into(),
            );
        }
        if fake_login_link(&content) {
            add(
                "fake_login_link",
                45,
                "ลิงก์ให้ล็อกอิน/ยืนยันตัวตน (เสี่ยงฟิชชิง)".into(),
            );
        }
        if near(
            &content,
            &["claim", "กดรับ", "รับรางวัล", "แจกรางวัล"],
            &["http://", "https://", "bit.ly", "tinyurl"],
            30,
        ) {
            add("claim_reward_scam", 35, "ชวนกดลิงก์รับรางวัล".into());
        }
    }

    let has_invite = contains_any(&content, &INVITE_MARKERS);
    let automod_anti_invite = matches!(input.automod_violation, Some(("anti_invite", _)));
    if has_invite && is_new_account {
        add("new_account_invite", 35, "บัญชีใหม่มากส่งลิงก์เชิญเซิร์ฟอื่นทันที".into());
    } else if has_invite && !automod_anti_invite {
        add("invite_link", 15, "ส่งลิงก์เชิญเซิร์ฟอื่น".into());
    }
    if links >= 1 && age_ms.is_some_and(|age| age < HOUR_MS) && !new_account_link {
        add(
            "brand_new_account_link",
            25,
            "บัญชีอายุไม่ถึงชั่วโมงส่งลิงก์ทันที".into(),
        );
    }

    if input.duplicate_other_channels >= 2 {
        add(
            "duplicate_across_channels",
            40,
            format!(
                "ข้อความเดียวกันถูกส่งซ้ำใน {} ห้องภายใน 5 นาที",
                input.duplicate_other_channels + 1
            ),
        );
    } else if input.duplicate_other_channels == 1 {
        add(
            "duplicate_other_channel",
            25,
            "ข้อความเดียวกันถูกส่งซ้ำอีกห้องภายใน 5 นาที".into(),
        );
    } else if input.duplicate_repeat_before >= 3 {
        add(
            "duplicate_repeat",
            20,
            format!(
                "ส่งข้อความเดิมซ้ำ {} ครั้งใน 5 นาที",
                input.duplicate_repeat_before + 1
            ),
        );
    }

    finish(signals, input.is_admin || input.is_bot)
}

/// ตัวอักษรเดิมซ้ำติดกัน 25 ตัวขึ้นไป เทียบ `(.)\1{24,}` ใน JS
fn has_char_flood(content: &[char]) -> bool {
    let mut run = 1usize;
    for pair in content.windows(2) {
        if pair[0] == pair[1] {
            run += 1;
            if run >= 25 {
                return true;
            }
        } else {
            run = 1;
        }
    }
    false
}

/// คำชวนล็อกอิน/ยืนยัน ตามด้วยลิงก์ที่ตัวลิงก์มีคำ login/verify/auth/gift/free/claim
fn fake_login_link(content: &[char]) -> bool {
    let keywords = any_occurrence(
        content,
        &["login", "ล็อกอิน", "เข้าสู่ระบบ", "ยืนยันตัวตน", "verify"],
    );
    let links = any_occurrence(content, &LINK_MARKERS);
    keywords.iter().any(|(_, keyword_end)| {
        links.iter().any(|(link_start, _)| {
            if *link_start < *keyword_end || link_start - keyword_end > 30 {
                return false;
            }
            // ดูเฉพาะตัวลิงก์จนถึงช่องว่างถัดไป เหมือน \S* ใน regex เดิม
            let token: String = content[*link_start..]
                .iter()
                .take_while(|c| !c.is_whitespace())
                .collect();
            ["login", "verify", "auth", "gift", "free", "claim"]
                .iter()
                .any(|w| token.contains(w))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn codes(verdict: &RaidVerdict) -> Vec<&'static str> {
        verdict.signals.iter().map(|s| s.code).collect()
    }

    // เคสเดียวกับ lib/antiRaid.test.js: ข้อความปกติคะแนน 0
    #[test]
    fn normal_message_scores_zero() {
        let verdict = evaluate_message(&MessageInput {
            content: "วันนี้แมวที่บ้านน่ารักมากเลยค่ะ",
            account_age_ms: Some(900 * DAY_MS),
            ..Default::default()
        });
        assert_eq!(verdict.risk_score, 0);
        assert_eq!(verdict.action, RaidAction::None);
        assert_eq!(verdict.warning_message_th, "");
        assert!(!verdict.auto_executable);
        assert!(!verdict.ban_suggested);
    }

    // เคส honeypot ใน antiRaid.test.js: 60 คะแนน เสนอ timeout ไม่แบนเอง
    #[test]
    fn honeypot_post_is_high_risk() {
        let verdict = evaluate_message(&MessageInput {
            content: "สวัสดีครับทุกคน",
            account_age_ms: Some(400 * DAY_MS),
            in_honeypot: true,
            ..Default::default()
        });
        assert!(codes(&verdict).contains(&"honeypot_post"));
        assert_eq!(verdict.risk_score, 60);
        assert_eq!(verdict.action, RaidAction::TimeoutRecommended);
        assert_eq!(verdict.suggested_timeout_minutes, 10);
        assert!(verdict.requires_approval);
        assert!(verdict.warning_message_th.contains("เมี้ยว"));
    }

    #[test]
    fn admin_testing_honeypot_only_watches() {
        let verdict = evaluate_message(&MessageInput {
            content: "ทดสอบห้องล่อ",
            account_age_ms: Some(400 * DAY_MS),
            in_honeypot: true,
            is_admin: true,
            ..Default::default()
        });
        assert_eq!(verdict.action, RaidAction::Watch);
        assert!(!verdict.requires_approval);
        assert!(codes(&verdict).contains(&"protected_author"));
    }

    // เคส raid ใน antiRaid.test.js: บัญชี 10 นาที + แจก nitro + ลิงก์เชิญ
    #[test]
    fn brand_new_account_scam_invite_alerts_admin() {
        let verdict = evaluate_message(&MessageInput {
            content: "แจก nitro ฟรี กดเลย https://example.com/free-nitro discord.gg/abc123",
            account_age_ms: Some(10 * 60_000),
            ..Default::default()
        });
        assert_eq!(verdict.action, RaidAction::AlertAdmin);
        assert_eq!(verdict.risk_score, 100); // 50 + 35 + 25 ตัดเพดาน 100
        assert!(codes(&verdict).contains(&"free_nitro_scam"));
        assert!(codes(&verdict).contains(&"new_account_invite"));
        assert!(codes(&verdict).contains(&"brand_new_account_link"));
        // เจอ free_nitro_scam แล้วต้องไม่บวกสัญญาณเสริมซ้ำ เหมือนฝั่ง JS
        assert!(!codes(&verdict).contains(&"free_gift_link"));
        assert_eq!(verdict.suggested_timeout_minutes, 60);
        assert!(verdict.warning_message_th.contains("อย่าเพิ่งกด"));
    }

    // แท็กหมู่: @everyone 35 + แท็ก 12 คน 25 = 60
    #[test]
    fn mass_ping_plus_many_mentions() {
        let verdict = evaluate_message(&MessageInput {
            content: "@everyone มาดูนี่เร็ว",
            account_age_ms: Some(900 * DAY_MS),
            mention_count: 12,
            ..Default::default()
        });
        assert!(codes(&verdict).contains(&"mass_ping"));
        assert!(codes(&verdict).contains(&"many_mentions"));
        assert_eq!(verdict.risk_score, 60);
        assert_eq!(verdict.action, RaidAction::TimeoutRecommended);
    }

    #[test]
    fn here_ping_and_mention_boundary() {
        let five = evaluate_message(&MessageInput {
            content: "@here ดูนี่",
            mention_count: 5,
            ..Default::default()
        });
        assert_eq!(five.risk_score, 35);
        assert_eq!(five.action, RaidAction::Watch);
        let six = evaluate_message(&MessageInput {
            content: "สวัสดีทุกคน",
            mention_count: 6,
            ..Default::default()
        });
        assert_eq!(six.risk_score, 25);
    }

    #[test]
    fn duplicate_message_across_channels() {
        let other = evaluate_message(&MessageInput {
            content: "โปรลับสุดคุ้ม ทักมาเลยตอนนี้",
            account_age_ms: Some(900 * DAY_MS),
            duplicate_other_channels: 1,
            ..Default::default()
        });
        assert!(codes(&other).contains(&"duplicate_other_channel"));
        assert_eq!(other.risk_score, 25);

        let across = evaluate_message(&MessageInput {
            content: "โปรลับสุดคุ้ม ทักมาเลยตอนนี้",
            account_age_ms: Some(900 * DAY_MS),
            duplicate_other_channels: 2,
            ..Default::default()
        });
        assert!(codes(&across).contains(&"duplicate_across_channels"));
        assert_eq!(across.risk_score, 40);

        let repeat = evaluate_message(&MessageInput {
            content: "โปรลับสุดคุ้ม ทักมาเลยตอนนี้",
            account_age_ms: Some(900 * DAY_MS),
            duplicate_repeat_before: 3,
            ..Default::default()
        });
        assert!(codes(&repeat).contains(&"duplicate_repeat"));
        assert_eq!(repeat.risk_score, 20);
    }

    // เคส join ใน antiRaid.test.js: บัญชี 5 นาที ไม่มีรูป ชื่อชวนของฟรี
    #[test]
    fn fresh_join_without_avatar_alerts() {
        let verdict = evaluate_join(&JoinInput {
            account_age_ms: Some(5 * 60_000),
            has_avatar: Some(false),
            username: "free-nitro-gift",
            ..Default::default()
        });
        assert_eq!(verdict.risk_score, 75); // 45 + 10 + 20
        assert_eq!(verdict.action, RaidAction::AlertAdmin);
        assert!(!verdict.ban_suggested);
    }

    #[test]
    fn old_account_join_is_clean_and_unknown_age_is_not_new() {
        let old = evaluate_join(&JoinInput {
            account_age_ms: Some(1000 * DAY_MS),
            has_avatar: Some(true),
            username: "catlover",
            ..Default::default()
        });
        assert_eq!(old.action, RaidAction::None);
        assert_eq!(old.risk_score, 0);

        let unknown = evaluate_join(&JoinInput {
            account_age_ms: None,
            has_avatar: None,
            username: "catlover",
            ..Default::default()
        });
        assert_eq!(unknown.risk_score, 0);
    }

    #[test]
    fn join_burst_thresholds() {
        let burst = evaluate_join(&JoinInput {
            account_age_ms: Some(1000 * DAY_MS),
            has_avatar: Some(true),
            username: "member4",
            recent_joins_before: 4,
            ..Default::default()
        });
        assert!(codes(&burst).contains(&"join_burst"));
        assert_eq!(burst.risk_score, 25);

        let large = evaluate_join(&JoinInput {
            account_age_ms: Some(1000 * DAY_MS),
            has_avatar: Some(true),
            username: "member9",
            recent_joins_before: 9,
            ..Default::default()
        });
        assert!(codes(&large).contains(&"join_burst_large"));
        assert_eq!(large.risk_score, 40);
    }

    #[test]
    fn join_age_bands_and_invite_username() {
        let cases = [
            (30 * 60_000, "account_under_1h", 45),
            (12 * HOUR_MS, "account_under_1d", 30),
            (2 * DAY_MS, "account_under_3d", 15),
            (5 * DAY_MS, "account_under_7d", 8),
        ];
        for (age, code, points) in cases {
            let verdict = evaluate_join(&JoinInput {
                account_age_ms: Some(age),
                has_avatar: Some(true),
                username: "catlover",
                ..Default::default()
            });
            assert!(codes(&verdict).contains(&code), "อายุ {age} ควรติด {code}");
            assert_eq!(verdict.risk_score, points);
        }
        let invite_name = evaluate_join(&JoinInput {
            account_age_ms: Some(1000 * DAY_MS),
            has_avatar: Some(true),
            username: "join discord.gg/abc",
            ..Default::default()
        });
        assert!(codes(&invite_name).contains(&"invite_in_username"));
        assert_eq!(invite_name.risk_score, 25);
    }

    #[test]
    fn scam_patterns_from_copilot() {
        let crypto = evaluate_message(&MessageInput {
            content: "แจก bitcoin ฟรีทุกคน",
            ..Default::default()
        });
        assert!(codes(&crypto).contains(&"crypto_giveaway_scam"));

        let phishing = evaluate_message(&MessageInput {
            content: "ยืนยันตัวตนด้วยรหัสผ่านของคุณเดี๋ยวนี้",
            ..Default::default()
        });
        assert!(codes(&phishing).contains(&"credential_phishing"));

        let double = evaluate_message(&MessageInput {
            content: "โอนมาแล้วได้คืนสองเท่า",
            ..Default::default()
        });
        assert!(codes(&double).contains(&"money_double_scam"));
    }

    #[test]
    fn extra_raid_scam_patterns_when_no_free_nitro() {
        let gift = evaluate_message(&MessageInput {
            content: "รับฟรี robux กด https://example.com/x",
            account_age_ms: Some(900 * DAY_MS),
            ..Default::default()
        });
        assert!(codes(&gift).contains(&"free_gift_link"));
        assert_eq!(gift.risk_score, 45);

        let login = evaluate_message(&MessageInput {
            content: "verify ที่นี่ https://example.com/verify-now",
            account_age_ms: Some(900 * DAY_MS),
            ..Default::default()
        });
        assert!(codes(&login).contains(&"fake_login_link"));

        let claim = evaluate_message(&MessageInput {
            content: "กดรับรางวัลเลย https://example.com/x",
            account_age_ms: Some(900 * DAY_MS),
            ..Default::default()
        });
        assert!(codes(&claim).contains(&"claim_reward_scam"));
        assert_eq!(claim.risk_score, 35);
    }

    #[test]
    fn invite_link_old_vs_new_account() {
        let old = evaluate_message(&MessageInput {
            content: "มาเซิร์ฟนี้สิ discord.gg/abc123",
            account_age_ms: Some(900 * DAY_MS),
            ..Default::default()
        });
        assert!(codes(&old).contains(&"invite_link"));
        assert_eq!(old.risk_score, 15);
        assert_eq!(old.action, RaidAction::None);

        // automod จับ anti_invite ไปแล้ว ไม่บวก invite_link ซ้ำ
        let automod = evaluate_message(&MessageInput {
            content: "มาเซิร์ฟนี้สิ discord.gg/abc123",
            account_age_ms: Some(900 * DAY_MS),
            automod_violation: Some(("anti_invite", "ห้ามส่งลิงก์เชิญ Discord อื่นในห้องนี้")),
            ..Default::default()
        });
        assert!(codes(&automod).contains(&"automod_anti_invite"));
        assert!(!codes(&automod).contains(&"invite_link"));
        assert_eq!(automod.risk_score, 40);
    }

    #[test]
    fn new_account_by_guild_threshold_and_link() {
        let verdict = evaluate_message(&MessageInput {
            content: "ดูนี่ https://example.com",
            account_age_ms: Some(0),
            min_account_age_days: 7,
            ..Default::default()
        });
        assert!(codes(&verdict).contains(&"new_account"));
        assert!(codes(&verdict).contains(&"new_account_link"));
        // มี new_account_link แล้ว ไม่บวก brand_new_account_link ซ้ำ
        assert!(!codes(&verdict).contains(&"brand_new_account_link"));
        assert_eq!(verdict.risk_score, 35);
    }

    #[test]
    fn burst_flood_many_links_and_repeat_offender() {
        let burst = evaluate_message(&MessageInput {
            content: "สวัสดี",
            recent_messages_10s: 8,
            ..Default::default()
        });
        assert!(codes(&burst).contains(&"burst_spam"));
        assert_eq!(burst.risk_score, 30);

        let flood = evaluate_message(&MessageInput {
            content: &"ก".repeat(30),
            ..Default::default()
        });
        assert!(codes(&flood).contains(&"char_flood"));
        assert_eq!(flood.risk_score, 10);

        let links = evaluate_message(&MessageInput {
            content: "https://a.example https://b.example https://c.example https://d.example",
            account_age_ms: Some(900 * DAY_MS),
            ..Default::default()
        });
        assert!(codes(&links).contains(&"many_links"));
        assert_eq!(links.risk_score, 20);

        // เคยถูกเตือนอย่างเดียว ข้อความปกติไม่บวกคะแนน
        let clean = evaluate_message(&MessageInput {
            content: "สวัสดีครับ",
            prior_warnings: 5,
            ..Default::default()
        });
        assert_eq!(clean.risk_score, 0);
        let repeat = evaluate_message(&MessageInput {
            content: "@here ดูนี่",
            prior_warnings: 3,
            ..Default::default()
        });
        assert!(codes(&repeat).contains(&"repeat_offender"));
        assert_eq!(repeat.risk_score, 50);
    }

    #[test]
    fn action_threshold_boundaries() {
        assert_eq!(action_from_score(0), RaidAction::None);
        assert_eq!(action_from_score(19), RaidAction::None);
        assert_eq!(action_from_score(20), RaidAction::Watch);
        assert_eq!(action_from_score(49), RaidAction::Watch);
        assert_eq!(action_from_score(50), RaidAction::TimeoutRecommended);
        assert_eq!(action_from_score(74), RaidAction::TimeoutRecommended);
        assert_eq!(action_from_score(75), RaidAction::AlertAdmin);
        assert_eq!(action_from_score(100), RaidAction::AlertAdmin);
    }

    #[test]
    fn hash_content_matches_js_normalization() {
        // sha256 ของ "hello world" ค่าเดียวกับที่ JS คืน
        assert_eq!(
            hash_content("  Hello   World "),
            "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9"
        );
        assert_eq!(hash_content("hello world"), hash_content("  Hello   World "));
        assert_eq!(hash_content(""), "");
        assert_eq!(hash_content("   "), "");
    }

    #[test]
    fn bot_join_is_protected() {
        let verdict = evaluate_join(&JoinInput {
            account_age_ms: Some(60_000),
            has_avatar: Some(false),
            username: "free-nitro",
            is_bot: true,
            ..Default::default()
        });
        assert_eq!(verdict.action, RaidAction::Watch);
        assert!(!verdict.requires_approval);
    }
}
