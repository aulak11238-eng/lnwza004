//! โหมดเงาเทียบยอด (shadow compare)
//!
//! รับยอดคงเหลือจากระบบเดิม (Node: `balance.json` / `wallet_transactions`)
//! มาเทียบกับยอดใน ledger ฝั่ง Rust แล้วรายงานส่วนต่างเท่านั้น
//! **ไม่แตะเงินจริง**: ฟังก์ชันในโมดูลนี้เป็น pure function อ่านอย่างเดียว
//! ไม่แก้ยอด ไม่ลงบัญชี ไม่สร้างธุรกรรม ใช้พิสูจน์ว่า ledger ตรงกับระบบเดิม
//! ก่อนสลับให้ Rust เป็นเจ้าของข้อมูลจริงในเฟสถัดไป

use crate::ledger::Satang;
use std::collections::BTreeMap;

/// ยอดหนึ่งบัญชีจากระบบเดิม (หน่วยสตางค์)
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LegacyBalance {
    pub account_id: String,
    pub balance_satang: Satang,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiffStatus {
    /// ยอดตรงกัน
    Match,
    /// มีทั้งสองฝั่งแต่ยอดต่างกัน
    Mismatch,
    /// ระบบเดิมมีบัญชีนี้ แต่ ledger ยังไม่มี (ยังไม่ได้เปิด/ย้ายมา)
    MissingInLedger,
    /// ledger มีบัญชีนี้ แต่ระบบเดิมไม่ได้ส่งมา (เฉพาะเมื่อขอ include_ledger_only)
    MissingInLegacy,
}

impl DiffStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Match => "match",
            Self::Mismatch => "mismatch",
            Self::MissingInLedger => "missing_in_ledger",
            Self::MissingInLegacy => "missing_in_legacy",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShadowDiff {
    pub account_id: String,
    pub status: DiffStatus,
    /// ยอดฝั่งระบบเดิม (`None` = ระบบเดิมไม่ได้ส่งบัญชีนี้มา)
    pub legacy_satang: Option<Satang>,
    /// ยอดฝั่ง ledger (`None` = ledger ยังไม่มีบัญชีนี้)
    pub ledger_satang: Option<Satang>,
    /// ส่วนต่าง = ledger − legacy (ฝั่งที่ไม่มีคิดเป็น 0)
    pub diff_satang: Satang,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShadowReport {
    /// รหัสของรอบเทียบเมื่อบันทึกลงฐานข้อมูลแล้ว (`None` = เทียบแบบไม่บันทึก)
    pub run_id: Option<u64>,
    pub source: String,
    pub created_at_ms: i64,
    pub matched: usize,
    pub mismatched: usize,
    /// ผลรวมค่าสัมบูรณ์ของส่วนต่างทุกบัญชี (สตางค์)
    pub total_abs_diff_satang: Satang,
    /// เฉพาะบัญชีที่ไม่ตรงกัน (บัญชีที่ตรงนับใน `matched` ไม่ลงรายการ)
    pub diffs: Vec<ShadowDiff>,
}

impl ShadowReport {
    /// ตรงกันทุกบัญชีที่เทียบหรือไม่
    pub fn is_clean(&self) -> bool {
        self.mismatched == 0
    }
}

/// เทียบยอดระบบเดิมกับยอด ledger (pure, ไม่แก้ข้อมูลใด ๆ)
///
/// - เทียบทุกบัญชีที่ระบบเดิมส่งมา บัญชีซ้ำในรายการเดิมใช้ค่าหลังสุด
/// - `include_ledger_only = true` จะรายงานบัญชีที่ ledger มีแต่ระบบเดิมไม่ส่งมาด้วย
///   (ค่าเริ่มต้นปิด เพราะ snapshot ระบบเดิมมักมีเฉพาะกระเป๋าผู้ใช้
///   ส่วน ledger มีบัญชี clearing/revenue ที่ระบบเดิมไม่มี)
pub fn compare(
    ledger_balances: &BTreeMap<String, Satang>,
    legacy: &[LegacyBalance],
    include_ledger_only: bool,
    source: &str,
    created_at_ms: i64,
) -> ShadowReport {
    let legacy_map: BTreeMap<&str, Satang> = legacy
        .iter()
        .map(|b| (b.account_id.trim(), b.balance_satang))
        .collect();

    let mut matched = 0usize;
    let mut diffs = Vec::new();

    for (account_id, legacy_satang) in &legacy_map {
        match ledger_balances.get(*account_id) {
            Some(ledger_satang) if ledger_satang == legacy_satang => matched += 1,
            Some(ledger_satang) => diffs.push(ShadowDiff {
                account_id: account_id.to_string(),
                status: DiffStatus::Mismatch,
                legacy_satang: Some(*legacy_satang),
                ledger_satang: Some(*ledger_satang),
                diff_satang: ledger_satang.saturating_sub(*legacy_satang),
            }),
            None => diffs.push(ShadowDiff {
                account_id: account_id.to_string(),
                status: DiffStatus::MissingInLedger,
                legacy_satang: Some(*legacy_satang),
                ledger_satang: None,
                diff_satang: 0i64.saturating_sub(*legacy_satang),
            }),
        }
    }

    if include_ledger_only {
        for (account_id, ledger_satang) in ledger_balances {
            if !legacy_map.contains_key(account_id.as_str()) {
                diffs.push(ShadowDiff {
                    account_id: account_id.clone(),
                    status: DiffStatus::MissingInLegacy,
                    legacy_satang: None,
                    ledger_satang: Some(*ledger_satang),
                    diff_satang: *ledger_satang,
                });
            }
        }
    }

    diffs.sort_by(|a, b| a.account_id.cmp(&b.account_id));
    let total_abs_diff_satang = diffs
        .iter()
        .fold(0i64, |acc, d| acc.saturating_add(d.diff_satang.saturating_abs()));

    ShadowReport {
        run_id: None,
        source: source.trim().to_string(),
        created_at_ms,
        matched,
        mismatched: diffs.len(),
        total_abs_diff_satang,
        diffs,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ledger_balances() -> BTreeMap<String, Satang> {
        BTreeMap::from([
            ("wallet:111".to_string(), 7_450),
            ("wallet:222".to_string(), 1_000),
            ("clearing:topup".to_string(), -8_450),
        ])
    }

    #[test]
    fn matching_snapshot_is_clean() {
        let legacy = vec![
            LegacyBalance { account_id: "wallet:111".into(), balance_satang: 7_450 },
            LegacyBalance { account_id: "wallet:222".into(), balance_satang: 1_000 },
        ];
        let report = compare(&ledger_balances(), &legacy, false, "node", 1);
        assert!(report.is_clean());
        assert_eq!(report.matched, 2);
        assert_eq!(report.total_abs_diff_satang, 0);
        assert!(report.diffs.is_empty());
    }

    #[test]
    fn diffs_report_mismatch_and_missing_without_touching_balances() {
        let balances = ledger_balances();
        let legacy = vec![
            LegacyBalance { account_id: "wallet:111".into(), balance_satang: 7_000 },
            LegacyBalance { account_id: "wallet:999".into(), balance_satang: 500 },
        ];
        let report = compare(&balances, &legacy, false, "node", 2);
        assert!(!report.is_clean());
        assert_eq!(report.matched, 0);
        assert_eq!(report.mismatched, 2);
        assert_eq!(report.total_abs_diff_satang, 450 + 500);
        let mismatch = &report.diffs[0];
        assert_eq!(mismatch.account_id, "wallet:111");
        assert_eq!(mismatch.status, DiffStatus::Mismatch);
        assert_eq!(mismatch.diff_satang, 450); // ledger มากกว่าเดิม 4.50 บาท
        let missing = &report.diffs[1];
        assert_eq!(missing.status, DiffStatus::MissingInLedger);
        assert_eq!(missing.ledger_satang, None);
        // เทียบยอดต้องไม่แตะยอดจริง
        assert_eq!(balances, ledger_balances());
    }

    #[test]
    fn include_ledger_only_reports_extra_accounts() {
        let legacy = vec![LegacyBalance { account_id: "wallet:111".into(), balance_satang: 7_450 }];
        let report = compare(&ledger_balances(), &legacy, true, "node", 3);
        assert_eq!(report.matched, 1);
        assert_eq!(report.mismatched, 2); // wallet:222 + clearing:topup
        assert!(report.diffs.iter().all(|d| d.status == DiffStatus::MissingInLegacy));
    }
}
