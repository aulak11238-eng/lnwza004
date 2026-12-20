//! ตัวตรวจสลิปเชิงโครงสร้าง (ย้ายตรรกะจาก `lib/payments.js` + `lib/checkoutTrust.js`)
//!
//! ตรวจสี่ชั้นเหมือนของเดิม: ผู้รับ / ยอด / ซ้ำ / เวลาโอน
//! แต่ชั้นนี้ **ไม่ตัดสินเรื่องเงินแทนระบบหลัก** ผลที่ได้เป็นแค่รายงานว่า
//! โครงสร้างสลิปสอดคล้องไหม ส่งของ/เติมยอด/คืนเงินยังเป็นหน้าที่ Node เดิม
//! จนกว่าจะเทียบผลสองฝั่งจนตรงตามเกณฑ์ใน `docs/RUST-MIGRATION.md`
//!
//! ยอดทุกจุดเป็นสตางค์จำนวนเต็ม ไม่มี float ให้ปัดเศษเพี้ยน

use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fmt;

const DAY_MS: i64 = 24 * 60 * 60 * 1000;
/// เวลาโอนเป็นอนาคตได้ไม่เกิน 5 นาที (นาฬิกาธนาคาร/ผู้ใช้เพี้ยนนิดหน่อยพอรับได้)
const FUTURE_TOLERANCE_MS: i64 = 5 * 60 * 1000;
/// สลิปเก่ากว่าออเดอร์เกิน 7 วันถือว่าน่าสงสัย
const MAX_SLIP_AGE_BEFORE_ORDER_MS: i64 = 7 * DAY_MS;
/// ยอดขาดได้ไม่เกิน 1 สตางค์จากการปัดเศษ (ของเดิมยอม 0.01 บาท)
const AMOUNT_TOLERANCE_SATANG: i64 = 1;

fn bank_name(code: &str) -> String {
    // ตารางเดียวกับ THAI_BANKS ใน lib/payments.js
    let name = match code {
        "002" => "ธนาคารกรุงเทพ",
        "004" => "ธนาคารกสิกรไทย",
        "006" => "ธนาคารกรุงไทย",
        "011" => "ธนาคารทีทีบี",
        "014" => "ธนาคารไทยพาณิชย์",
        "025" => "ธนาคารกรุงศรีอยุธยา",
        "030" => "ธนาคารออมสิน",
        "069" => "ธนาคารเกียรตินาคินภัทร",
        "073" => "ธนาคารแลนด์ แอนด์ เฮ้าส์",
        _ => return if code.is_empty() { "ธนาคารไทย".into() } else { format!("รหัสธนาคาร {code}") },
    };
    name.to_string()
}

/// CRC16-CCITT (poly 0x1021, init 0xFFFF) แบบเดียวกับ QR ธนาคารไทย
pub fn crc16_ccitt(data: &str) -> String {
    let mut crc: u16 = 0xFFFF;
    for byte in data.bytes() {
        crc ^= (byte as u16) << 8;
        for _ in 0..8 {
            crc = if crc & 0x8000 != 0 {
                (crc << 1) ^ 0x1021
            } else {
                crc << 1
            };
        }
    }
    format!("{crc:04X}")
}

/// แกะ EMV TLV (tag 2 หลัก + ความยาว 2 หลัก + ค่า) เจอท่อนพังหยุดตรงนั้น
pub fn parse_emv_tlv(raw: &str) -> HashMap<String, String> {
    let bytes = raw.as_bytes();
    let mut map = HashMap::new();
    let mut i = 0;
    while i + 4 <= bytes.len() {
        let (Ok(tag), Ok(len_str)) = (
            std::str::from_utf8(&bytes[i..i + 2]),
            std::str::from_utf8(&bytes[i + 2..i + 4]),
        ) else {
            break;
        };
        let Ok(len) = len_str.parse::<usize>() else { break };
        if i + 4 + len > bytes.len() {
            break;
        }
        let Ok(value) = std::str::from_utf8(&bytes[i + 4..i + 4 + len]) else { break };
        map.insert(tag.to_string(), value.to_string());
        i += 4 + len;
    }
    map
}

/// แปลงยอดบาทแบบทศนิยมใน QR ("100.00") เป็นสตางค์โดยไม่ผ่าน float
/// ทศนิยมเกิน 2 ตำแหน่งหรือรูปแบบแปลก ๆ คืน `None`
pub fn parse_baht_to_satang(raw: &str) -> Option<i64> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    let (whole, frac) = match s.split_once('.') {
        Some((w, f)) => (w, f),
        None => (s, ""),
    };
    if whole.is_empty()
        || !whole.bytes().all(|b| b.is_ascii_digit())
        || frac.len() > 2
        || !frac.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let baht: i64 = whole.parse().ok()?;
    let satang: i64 = format!("{frac:0<2}").parse().unwrap_or(0);
    baht.checked_mul(100)?.checked_add(satang)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedSlipQr {
    pub reference: String,
    pub bank_code: String,
    pub bank_name: String,
    pub amount_satang: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SlipQrError {
    BadLength,
    CrcMismatch,
    NotThaiSlipQr,
    BadReference,
}

impl SlipQrError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::BadLength => "bad_length",
            Self::CrcMismatch => "crc_mismatch",
            Self::NotThaiSlipQr => "not_thai_slip_qr",
            Self::BadReference => "bad_reference",
        }
    }
}

impl fmt::Display for SlipQrError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let msg = match self {
            Self::BadLength => "รูปแบบข้อมูล QR สลิปไม่ถูกต้อง",
            Self::CrcMismatch => "ค่าตรวจสอบ CRC16 ไม่ตรงกัน",
            Self::NotThaiSlipQr => "ไม่ใช่ QR ตรวจสอบสลิปธนาคารไทยมาตรฐาน (Mini-QR)",
            Self::BadReference => "เลขอ้างอิงสลิปไม่อยู่ในรูปแบบที่รองรับ",
        };
        f.write_str(msg)
    }
}

impl std::error::Error for SlipQrError {}

/// ตรวจโครงสร้าง QR สลิปธนาคารไทย (Mini-QR) อย่างเดียว
/// ผ่านตรงนี้แปลว่า QR ไม่ได้ถูกแก้ตัวเลข ไม่ได้แปลว่าเงินเข้าจริง
/// ยอดจริงต้องยืนยันกับธนาคาร/ระบบหลักอีกชั้นเสมอ
pub fn parse_slip_qr(raw_qr: &str) -> Result<ParsedSlipQr, SlipQrError> {
    let raw = raw_qr.trim();
    if !(24..=512).contains(&raw.len()) || !raw.is_ascii() {
        return Err(SlipQrError::BadLength);
    }
    let top = parse_emv_tlv(raw);
    let crc_given = top
        .get("91")
        .or_else(|| top.get("63"))
        .map(|v| v.to_ascii_uppercase())
        .unwrap_or_default();
    if crc_given.len() != 4 || crc_given != crc16_ccitt(&raw[..raw.len() - 4]) {
        return Err(SlipQrError::CrcMismatch);
    }
    let sub = top.get("00").map(|v| parse_emv_tlv(v)).unwrap_or_default();
    if sub.get("00").map(String::as_str) != Some("000001") || !sub.contains_key("02") {
        return Err(SlipQrError::NotThaiSlipQr);
    }
    let reference = sub["02"].trim().to_string();
    let ref_ok = (6..=64).contains(&reference.len())
        && reference
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if !ref_ok {
        return Err(SlipQrError::BadReference);
    }
    let bank_code = sub.get("01").map(|v| v.trim().to_string()).unwrap_or_default();
    Ok(ParsedSlipQr {
        reference,
        bank_name: bank_name(&bank_code),
        bank_code,
        amount_satang: top
            .get("54")
            .and_then(|v| parse_baht_to_satang(v))
            .filter(|a| *a > 0),
    })
}

/// ปรับชื่อผู้รับให้เทียบกันได้: ตัวเล็ก ตัดช่องว่าง/เครื่องหมาย ตัดคำนำหน้า
pub fn normalize_receiver_name(name: &str) -> String {
    let cleaned: String = name
        .to_lowercase()
        .chars()
        .filter(|c| !matches!(c, ' ' | '\t' | '.' | '_' | '-' | '(' | ')'))
        .collect();
    // นางสาวต้องมาก่อนนาง ไม่งั้นตัดเหลือ "สาว..." ค้างไว้
    for prefix in ["นางสาว", "นาย", "นาง", "mrs", "miss", "mr", "ms"] {
        if let Some(rest) = cleaned.strip_prefix(prefix) {
            return rest.to_string();
        }
    }
    cleaned
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReceiverCheck {
    pub ok: bool,
    /// ตั้งชื่อผู้รับร้านไว้ไหม ไม่ตั้ง = ตรวจชั้นนี้ไม่ได้ ไม่ใช่ผ่าน
    pub configured: bool,
    pub code: &'static str,
}

/// ชื่อผู้รับในสลิปตรงบัญชีร้านไหม (กันจ่ายเข้าบัญชีตัวเองแล้วเอาสลิปจริงมาส่ง)
pub fn check_receiver(receiver_name: &str, expected: Option<&str>) -> ReceiverCheck {
    let exp = normalize_receiver_name(expected.unwrap_or(""));
    if exp.is_empty() {
        return ReceiverCheck { ok: false, configured: false, code: "receiver_check_not_configured" };
    }
    let got = normalize_receiver_name(receiver_name);
    if got.is_empty() {
        return ReceiverCheck { ok: false, configured: true, code: "slip_receiver_missing" };
    }
    let ok = got.contains(&exp) || exp.contains(&got);
    ReceiverCheck {
        ok,
        configured: true,
        code: if ok { "receiver_match" } else { "receiver_mismatch" },
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SlipVerdict {
    /// โครงสร้างผ่านครบและธนาคารยืนยันยอดแล้ว ระบบหลักตัดสินต่อได้
    PassesStructuralChecks,
    /// มีจุดที่ต้องให้คนดู เช่น ไม่มียอด/เวลา หรือยังไม่ได้ตั้งชื่อผู้รับร้าน
    NeedsManualReview,
    /// ชนชั้นความปลอดภัย: สลิปซ้ำออเดอร์อื่น หรือผู้รับไม่ตรงร้าน
    FailsStructuralChecks,
}

impl SlipVerdict {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::PassesStructuralChecks => "passes_structural_checks",
            Self::NeedsManualReview => "needs_manual_review",
            Self::FailsStructuralChecks => "fails_structural_checks",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LayerCheck {
    pub ok: bool,
    pub code: &'static str,
    pub label_th: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SlipCheckInput {
    pub order_ref: String,
    /// ยอดค้างของออเดอร์ (สตางค์)
    pub remaining_satang: i64,
    /// ยอดในสลิป (สตางค์) ไม่พบยอดใส่ `None`
    pub amount_satang: Option<i64>,
    pub receiver_name: String,
    /// ชื่อผู้รับร้านที่ตั้งไว้ ไม่ตั้งใส่ `None`
    pub expected_receiver: Option<String>,
    /// สลิปนี้เคยใช้กับออเดอร์ไหนมาก่อน (ถ้ามี)
    pub duplicate_order_ref: Option<String>,
    pub transferred_at_ms: Option<i64>,
    pub order_created_at_ms: Option<i64>,
    pub now_ms: i64,
    /// ธนาคาร/API ตรวจสลิปยืนยันยอดแล้วหรือยัง
    pub api_verified: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SlipCheckReport {
    pub verdict: SlipVerdict,
    pub receiver: LayerCheck,
    pub amount: LayerCheck,
    pub duplicate: LayerCheck,
    pub time: LayerCheck,
    pub amount_satang: i64,
    pub remaining_satang: i64,
    pub overpaid_satang: i64,
    pub shortfall_satang: i64,
    /// ชั้นนี้ไม่ตัดสินเงินเสมอ ระบบหลักเป็นคนอนุมัติ/ปฏิเสธขั้นสุดท้าย
    pub decides_money: bool,
}

/// ตรวจสลิปสี่ชั้นเชิงโครงสร้าง กติกาเดียวกับ `evaluateSlipFourLayers` ฝั่ง Node
/// ต่างกันจุดเดียวโดยตั้งใจ: ยังไม่ตั้งชื่อผู้รับร้าน = ส่งตรวจมือ
/// ไม่ปล่อยผ่านอัตโนมัติ เพราะชั้นผู้รับยังไม่ได้ตรวจจริง
pub fn evaluate_slip(input: &SlipCheckInput) -> SlipCheckReport {
    let remaining = input.remaining_satang.max(0);
    let amount = input.amount_satang.unwrap_or(0).max(0);

    let recv = check_receiver(&input.receiver_name, input.expected_receiver.as_deref());
    let receiver = LayerCheck {
        ok: recv.ok,
        code: recv.code,
        label_th: if !recv.configured {
            "ยังไม่ได้ตั้งชื่อผู้รับร้าน ตรวจชั้นนี้ไม่ได้".into()
        } else if recv.ok {
            "ชื่อผู้รับตรงบัญชีร้าน".into()
        } else {
            "ชื่อผู้รับไม่ตรงบัญชีร้าน".into()
        },
    };

    let amount_ok = amount > 0 && amount + AMOUNT_TOLERANCE_SATANG >= remaining;
    let amount_check = LayerCheck {
        ok: amount_ok,
        code: if amount <= 0 {
            "amount_missing"
        } else if amount_ok {
            "amount_covers_remaining"
        } else {
            "amount_short"
        },
        label_th: if amount <= 0 {
            "ไม่พบยอดเงินในสลิป".into()
        } else if amount_ok {
            "ยอดครบตามออเดอร์".into()
        } else {
            format!("ยอดขาด {} สตางค์", remaining - amount)
        },
    };

    let dup_other = input
        .duplicate_order_ref
        .as_deref()
        .map(str::trim)
        .filter(|r| !r.is_empty() && *r != input.order_ref.trim());
    let duplicate = LayerCheck {
        ok: dup_other.is_none(),
        code: if dup_other.is_some() { "slip_reused_other_order" } else { "slip_not_used_before" },
        label_th: if dup_other.is_some() {
            "สลิปนี้ถูกใช้กับออเดอร์อื่นแล้ว".into()
        } else {
            "สลิปยังไม่เคยถูกใช้".into()
        },
    };

    let (time_ok, time_code, time_label) = match input.transferred_at_ms {
        None => (false, "transfer_time_missing", "ไม่มีเวลาโอนในสลิป ต้องตรวจมือ"),
        Some(t) if t > input.now_ms + FUTURE_TOLERANCE_MS => {
            (false, "transfer_time_future", "เวลาโอนเป็นอนาคตผิดปกติ")
        }
        Some(t)
            if input
                .order_created_at_ms
                .is_some_and(|o| t < o - MAX_SLIP_AGE_BEFORE_ORDER_MS) =>
        {
            (false, "slip_too_old", "สลิปเก่ากว่าออเดอร์เกิน 7 วัน")
        }
        Some(_) => (true, "transfer_time_ok", "เวลาโอนอยู่ในหน้าต่างที่ยอมรับ"),
    };
    let time = LayerCheck { ok: time_ok, code: time_code, label_th: time_label.into() };

    let verdict = if !duplicate.ok || (recv.configured && !recv.ok) {
        SlipVerdict::FailsStructuralChecks
    } else if input.api_verified && receiver.ok && amount_check.ok && time.ok {
        SlipVerdict::PassesStructuralChecks
    } else {
        SlipVerdict::NeedsManualReview
    };

    SlipCheckReport {
        verdict,
        receiver,
        amount: amount_check,
        duplicate,
        time,
        amount_satang: amount,
        remaining_satang: remaining,
        overpaid_satang: (amount - remaining).max(0),
        shortfall_satang: (remaining - amount).max(0),
        decides_money: false,
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DuplicateStatus {
    New,
    /// สลิปใบเดิมกับออเดอร์เดิม ส่งซ้ำเฉย ๆ ไม่ใช่การโกง
    SameOrder,
    OtherOrder(String),
}

/// ทะเบียนเลขอ้างอิงสลิปที่เคยเห็น เก็บเฉพาะ SHA-256 hash ไม่เก็บเลขดิบ
/// (ในหน่วยความจำ ชั้นเก็บถาวรเป็นงานเฟสถัดไป)
#[derive(Debug, Default, Clone)]
pub struct SlipRefRegistry {
    seen: HashMap<String, String>, // hash -> order_ref
}

impl SlipRefRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    fn hash_ref(reference: &str) -> String {
        let digest = Sha256::digest(reference.trim().as_bytes());
        digest.iter().map(|b| format!("{b:02x}")).collect()
    }

    pub fn lookup(&self, reference: &str, order_ref: &str) -> DuplicateStatus {
        match self.seen.get(&Self::hash_ref(reference)) {
            None => DuplicateStatus::New,
            Some(existing) if existing == order_ref => DuplicateStatus::SameOrder,
            Some(existing) => DuplicateStatus::OtherOrder(existing.clone()),
        }
    }

    /// บันทึกสลิปเข้าทะเบียน คืนสถานะก่อนบันทึก
    /// ซ้ำออเดอร์อื่นจะไม่เขียนทับเจ้าของเดิม
    pub fn register(&mut self, reference: &str, order_ref: &str) -> DuplicateStatus {
        let status = self.lookup(reference, order_ref);
        if status == DuplicateStatus::New {
            self.seen.insert(Self::hash_ref(reference), order_ref.to_string());
        }
        status
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tlv(tag: &str, value: &str) -> String {
        format!("{tag}{:02}{value}", value.len())
    }

    /// สร้าง Mini-QR สลิปไว้เทสต์ โครงเดียวกับที่ธนาคารออก
    fn build_slip_qr(bank: &str, reference: &str, amount: Option<&str>) -> String {
        let sub = tlv("00", "000001") + &tlv("01", bank) + &tlv("02", reference);
        let mut body = tlv("00", &sub);
        if let Some(amount) = amount {
            body += &tlv("54", amount);
        }
        body += "9104";
        let crc = crc16_ccitt(&body);
        body + &crc
    }

    fn base_input() -> SlipCheckInput {
        SlipCheckInput {
            order_ref: "ORD-1".into(),
            remaining_satang: 10_000,
            amount_satang: Some(10_000),
            receiver_name: "นายร้าน ตัวอย่าง".into(),
            expected_receiver: Some("ร้านตัวอย่าง".into()),
            duplicate_order_ref: None,
            transferred_at_ms: Some(1_000_000),
            order_created_at_ms: Some(900_000),
            now_ms: 1_100_000,
            api_verified: true,
        }
    }

    #[test]
    fn parse_valid_slip_qr() {
        let qr = build_slip_qr("014", "REF123456", Some("100.00"));
        let parsed = parse_slip_qr(&qr).unwrap();
        assert_eq!(parsed.reference, "REF123456");
        assert_eq!(parsed.bank_name, "ธนาคารไทยพาณิชย์");
        assert_eq!(parsed.amount_satang, Some(10_000));

        let no_amount = parse_slip_qr(&build_slip_qr("999", "ABC-123_x", None)).unwrap();
        assert_eq!(no_amount.amount_satang, None);
        assert_eq!(no_amount.bank_name, "รหัสธนาคาร 999");
    }

    #[test]
    fn same_qr_as_node_parses_the_same() {
        // เวกเตอร์นี้สร้างและตรวจผ่านด้วย lib/payments.js ฝั่ง Node มาแล้ว
        // ถ้า Rust แกะได้ไม่ตรง แปลว่าสองฝั่งเริ่มเพี้ยนจากกัน
        let parsed =
            parse_slip_qr("0030000600000101030140209REF1234565406100.009104EF0F").unwrap();
        assert_eq!(parsed.reference, "REF123456");
        assert_eq!(parsed.bank_code, "014");
        assert_eq!(parsed.amount_satang, Some(10_000));
    }

    #[test]
    fn tampered_or_foreign_qr_rejected() {
        let qr = build_slip_qr("014", "REF123456", Some("100.00"));
        // แก้ยอดใน QR โดยไม่แก้ CRC ต้องจับได้
        let tampered = qr.replacen("100.00", "900.00", 1);
        assert_eq!(parse_slip_qr(&tampered), Err(SlipQrError::CrcMismatch));
        assert_eq!(parse_slip_qr("สั้นไป"), Err(SlipQrError::BadLength));
        assert_eq!(parse_slip_qr(&"A".repeat(600)), Err(SlipQrError::BadLength));
    }

    #[test]
    fn baht_parsing_has_no_float() {
        assert_eq!(parse_baht_to_satang("0.01"), Some(1));
        assert_eq!(parse_baht_to_satang("99.9"), Some(9_990));
        assert_eq!(parse_baht_to_satang("100"), Some(10_000));
        assert_eq!(parse_baht_to_satang("1.234"), None);
        assert_eq!(parse_baht_to_satang("-5"), None);
        assert_eq!(parse_baht_to_satang(""), None);
    }

    #[test]
    fn receiver_matching_normalizes_names() {
        assert!(check_receiver("นางสาวร้าน ตัวอย่าง", Some("ร้านตัวอย่าง")).ok);
        assert!(check_receiver("MR. SHOP-EXAMPLE", Some("shop example")).ok);
        let mismatch = check_receiver("นายคนอื่น", Some("ร้านตัวอย่าง"));
        assert!(!mismatch.ok && mismatch.configured);
        // ไม่ตั้งชื่อร้าน = ตรวจไม่ได้ ไม่ใช่ผ่าน
        let unconfigured = check_receiver("ใครก็ได้", None);
        assert!(!unconfigured.ok && !unconfigured.configured);
        assert_eq!(check_receiver("", Some("ร้านตัวอย่าง")).code, "slip_receiver_missing");
    }

    #[test]
    fn all_layers_pass_but_money_decision_stays_with_main_system() {
        let report = evaluate_slip(&base_input());
        assert_eq!(report.verdict, SlipVerdict::PassesStructuralChecks);
        assert!(!report.decides_money);
        assert_eq!(report.overpaid_satang, 0);

        // ธนาคารยังไม่ยืนยันยอด โครงสร้างดีแค่ไหนก็ต้องตรวจมือ
        let mut input = base_input();
        input.api_verified = false;
        assert_eq!(evaluate_slip(&input).verdict, SlipVerdict::NeedsManualReview);

        // ยังไม่ตั้งชื่อผู้รับร้าน ก็ตรวจมือเช่นกัน
        let mut input = base_input();
        input.expected_receiver = None;
        assert_eq!(evaluate_slip(&input).verdict, SlipVerdict::NeedsManualReview);
    }

    #[test]
    fn duplicate_and_receiver_mismatch_fail_hard() {
        let mut input = base_input();
        input.duplicate_order_ref = Some("ORD-อื่น".into());
        let report = evaluate_slip(&input);
        assert_eq!(report.verdict, SlipVerdict::FailsStructuralChecks);
        assert_eq!(report.duplicate.code, "slip_reused_other_order");

        // ซ้ำออเดอร์เดิมคือส่งซ้ำ ไม่ใช่สลิปซ้ำโกง
        let mut input = base_input();
        input.duplicate_order_ref = Some("ORD-1".into());
        assert_eq!(evaluate_slip(&input).verdict, SlipVerdict::PassesStructuralChecks);

        let mut input = base_input();
        input.receiver_name = "บัญชีตัวเอง".into();
        assert_eq!(evaluate_slip(&input).verdict, SlipVerdict::FailsStructuralChecks);
    }

    #[test]
    fn amount_and_time_problems_go_to_manual_review() {
        let mut input = base_input();
        input.amount_satang = Some(9_000);
        let report = evaluate_slip(&input);
        assert_eq!(report.verdict, SlipVerdict::NeedsManualReview);
        assert_eq!(report.shortfall_satang, 1_000);

        // ขาด 1 สตางค์จากการปัดเศษยังพอรับ เกินก็บันทึกส่วนเกินไว้
        let mut input = base_input();
        input.amount_satang = Some(9_999);
        assert!(evaluate_slip(&input).amount.ok);
        input.amount_satang = Some(12_000);
        assert_eq!(evaluate_slip(&input).overpaid_satang, 2_000);

        let mut input = base_input();
        input.amount_satang = None;
        assert_eq!(evaluate_slip(&input).amount.code, "amount_missing");

        let mut input = base_input();
        input.transferred_at_ms = None;
        assert_eq!(evaluate_slip(&input).time.code, "transfer_time_missing");
        input.transferred_at_ms = Some(input.now_ms + 10 * 60 * 1000);
        assert_eq!(evaluate_slip(&input).time.code, "transfer_time_future");
        input.transferred_at_ms = Some(input.order_created_at_ms.unwrap() - 8 * DAY_MS);
        assert_eq!(evaluate_slip(&input).time.code, "slip_too_old");
    }

    #[test]
    fn registry_tracks_reuse_without_storing_raw_ref() {
        let mut registry = SlipRefRegistry::new();
        assert_eq!(registry.register("REF123456", "ORD-1"), DuplicateStatus::New);
        assert_eq!(registry.register("REF123456", "ORD-1"), DuplicateStatus::SameOrder);
        assert_eq!(
            registry.register("REF123456", "ORD-2"),
            DuplicateStatus::OtherOrder("ORD-1".into())
        );
        // เจ้าของเดิมไม่ถูกเขียนทับ
        assert_eq!(registry.lookup("REF123456", "ORD-3"), DuplicateStatus::OtherOrder("ORD-1".into()));
    }
}
