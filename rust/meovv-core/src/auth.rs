//! Auth token สำหรับบริการภายใน (shared secret ระหว่าง Node กับ meovv-core)
//!
//! กติกา:
//! - token จริงมาจาก environment variable เท่านั้น ห้าม hardcode ในโค้ด/ไฟล์
//! - ในหน่วยความจำเก็บเฉพาะ SHA-256 hash ของ token ไม่เก็บตัว token เอง
//! - เทียบ hash แบบคงที่เวลา (constant-time) ด้วย `subtle` กัน timing attack
//! - ห้ามพิมพ์ token/hash ลง log — `Debug` ของ [`AuthToken`] ปิดบังเสมอ

use sha2::{Digest, Sha256};
use std::fmt;
use subtle::ConstantTimeEq;

/// ชื่อ env var มาตรฐานที่ binary อ่าน token
pub const AUTH_TOKEN_ENV: &str = "MEOVV_CORE_AUTH_TOKEN";
/// ความยาวขั้นต่ำของ token (สั้นกว่านี้ถือว่าตั้งค่าผิด ปฏิเสธตั้งแต่เปิดบริการ)
pub const MIN_TOKEN_LEN: usize = 16;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AuthError {
    /// env var ไม่ได้ตั้งหรือว่าง
    Missing,
    /// token สั้นเกินไป
    TooShort,
}

impl fmt::Display for AuthError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Missing => write!(f, "ไม่ได้ตั้งค่า auth token (env ว่าง)"),
            Self::TooShort => write!(f, "auth token สั้นเกินไป (ขั้นต่ำ {MIN_TOKEN_LEN} ตัวอักษร)"),
        }
    }
}

impl std::error::Error for AuthError {}

fn hash_token(token: &str) -> [u8; 32] {
    let digest = Sha256::digest(token.as_bytes());
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    out
}

/// ตัวตรวจ token: เก็บเฉพาะ hash ของ token ที่ถูกต้อง
#[derive(Clone)]
pub struct AuthToken {
    expected_hash: [u8; 32],
}

impl fmt::Debug for AuthToken {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        // ห้ามรั่วทั้ง token และ hash ลง log/debug output
        f.write_str("AuthToken(<redacted>)")
    }
}

impl AuthToken {
    /// สร้างจาก token ที่ผู้เรียกอ่านมาจาก env/secret store แล้ว
    /// (ตัว token ไม่ถูกเก็บไว้ เก็บเฉพาะ hash)
    pub fn from_token(token: &str) -> Result<Self, AuthError> {
        let token = token.trim();
        if token.is_empty() {
            return Err(AuthError::Missing);
        }
        if token.chars().count() < MIN_TOKEN_LEN {
            return Err(AuthError::TooShort);
        }
        Ok(Self { expected_hash: hash_token(token) })
    }

    /// อ่านจาก env var ที่ระบุ — `Ok(None)` = ไม่ได้ตั้งค่า (โหมดภายในเครื่องเท่านั้น)
    pub fn from_env(var: &str) -> Result<Option<Self>, AuthError> {
        match std::env::var(var) {
            Ok(raw) if !raw.trim().is_empty() => Self::from_token(&raw).map(Some),
            _ => Ok(None),
        }
    }

    /// ตรวจ token ที่ผู้เรียกส่งมา เทียบ hash แบบคงที่เวลาเสมอ
    /// (hash ก่อนเทียบทำให้ความยาว token ที่ส่งมาไม่รั่วผ่านเวลาเทียบ)
    pub fn verify(&self, presented: Option<&str>) -> bool {
        let presented_hash = hash_token(presented.unwrap_or("").trim());
        bool::from(presented_hash.ct_eq(&self.expected_hash))
    }

    /// ตรวจจาก header `Authorization: Bearer <token>` หรือ token เปล่า ๆ
    pub fn verify_authorization(&self, header_value: Option<&str>) -> bool {
        let token = header_value.and_then(|raw| {
            let raw = raw.trim();
            raw.strip_prefix("Bearer ")
                .or_else(|| raw.strip_prefix("bearer "))
                .or(Some(raw))
        });
        self.verify(token)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // token สำหรับเทสต์เท่านั้น ไม่ใช่ secret จริง
    const TEST_TOKEN: &str = "test-only-token-0123456789abcdef";

    #[test]
    fn correct_token_passes_wrong_and_missing_fail() {
        let auth = AuthToken::from_token(TEST_TOKEN).unwrap();
        assert!(auth.verify(Some(TEST_TOKEN)));
        assert!(auth.verify_authorization(Some(&format!("Bearer {TEST_TOKEN}"))));
        assert!(!auth.verify(Some("test-only-token-0123456789abcdeg"))); // ผิดตัวท้าย
        assert!(!auth.verify(Some("short")));
        assert!(!auth.verify(Some("")));
        assert!(!auth.verify(None));
        assert!(!auth.verify_authorization(None));
        assert!(!auth.verify_authorization(Some("Bearer wrong-token-0123456789")));
    }

    #[test]
    fn empty_and_short_tokens_rejected_at_setup() {
        assert_eq!(AuthToken::from_token("  ").unwrap_err(), AuthError::Missing);
        assert_eq!(AuthToken::from_token("abc123").unwrap_err(), AuthError::TooShort);
    }

    #[test]
    fn debug_never_leaks_token() {
        let auth = AuthToken::from_token(TEST_TOKEN).unwrap();
        let shown = format!("{auth:?}");
        assert!(!shown.contains(TEST_TOKEN));
        assert!(shown.contains("redacted"));
    }
}
