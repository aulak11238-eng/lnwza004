//! Double-entry ledger อย่างง่าย
//!
//! กติกา:
//! - เงินเป็นจำนวนเต็มหน่วยสตางค์ (`i64`) ไม่มี float — Node เดิมปัดทศนิยม 2 ตำแหน่ง
//!   ทุกครั้งที่แก้ยอด (`lib/store.js: adjustBotBalance`) ฝั่ง Rust ตัดปัญหานี้ทิ้ง
//! - ทุกธุรกรรมต้องมีอย่างน้อย 2 รายการ (posting) และยอดเดบิตรวม = เครดิตรวม > 0
//! - ยอดคงเหลือของบัญชี = เครดิตรวม − เดบิตรวม
//!   เช่น เติมเงิน: เดบิต `clearing:topup`, เครดิต `wallet:<discordId>` → กระเป๋าเป็นบวก
//!   ซื้อของ: เดบิต `wallet:<discordId>`, เครดิต `revenue:store` → กระเป๋าลดลง
//! - บัญชีกระเป๋าผู้ใช้ ([`AccountKind::UserWallet`]) ห้ามติดลบเด็ดขาด
//!   บัญชีระบบ/เคลียริงติดลบได้ (เป็นด้านตรงข้ามของหนี้สินต่อผู้ใช้)
//! - ทุกธุรกรรมต้องมี idempotency key: ส่งซ้ำด้วย payload เดิมได้ใบเสร็จเดิม
//!   ไม่บันทึกซ้ำ ส่ง key เดิมแต่ payload ต่าง = error (กันบั๊กฝั่งผู้เรียกเงียบ ๆ)
//! - บันทึกแบบ atomic: ตรวจครบก่อนค่อยลงบัญชี ไม่มีสภาพลงครึ่งเดียว

use std::collections::{BTreeMap, HashMap};
use std::fmt;

/// เงินหน่วยสตางค์ (100 สตางค์ = 1 บาท) ติดลบได้เฉพาะยอดคงเหลือบัญชีระบบ
pub type Satang = i64;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AccountKind {
    /// กระเป๋าเงินผู้ใช้ — ห้ามติดลบ
    UserWallet,
    /// บัญชีรายได้ร้าน
    Revenue,
    /// บัญชีพักเงินระหว่างทาง เช่น รอตรวจสลิป/ซองอั่งเปา
    Clearing,
    /// บัญชีระบบอื่น ๆ (โบนัส, ค่าธรรมเนียม, ปรับยอดโดยแอดมิน)
    System,
}

impl AccountKind {
    pub fn allow_negative(self) -> bool {
        !matches!(self, AccountKind::UserWallet)
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "user_wallet" | "wallet" => Some(Self::UserWallet),
            "revenue" => Some(Self::Revenue),
            "clearing" => Some(Self::Clearing),
            "system" => Some(Self::System),
            _ => None,
        }
    }

    /// ชื่อมาตรฐานสำหรับเก็บลงฐานข้อมูล/ส่งออก API
    pub fn as_str(self) -> &'static str {
        match self {
            Self::UserWallet => "user_wallet",
            Self::Revenue => "revenue",
            Self::Clearing => "clearing",
            Self::System => "system",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Account {
    pub id: String,
    pub kind: AccountKind,
    pub balance_satang: Satang,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Debit,
    Credit,
}

impl Side {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "debit" | "dr" => Some(Self::Debit),
            "credit" | "cr" => Some(Self::Credit),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Debit => "debit",
            Self::Credit => "credit",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Posting {
    pub account_id: String,
    pub side: Side,
    pub amount_satang: Satang,
}

impl Posting {
    pub fn debit(account_id: impl Into<String>, amount_satang: Satang) -> Self {
        Self { account_id: account_id.into(), side: Side::Debit, amount_satang }
    }
    pub fn credit(account_id: impl Into<String>, amount_satang: Satang) -> Self {
        Self { account_id: account_id.into(), side: Side::Credit, amount_satang }
    }
    /// ผลต่อยอดคงเหลือ (เครดิตบวก เดบิตลบ)
    fn delta(&self) -> Satang {
        match self.side {
            Side::Credit => self.amount_satang,
            Side::Debit => -self.amount_satang,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TransactionRequest {
    pub idempotency_key: String,
    pub memo: String,
    pub postings: Vec<Posting>,
    /// เวลาจากผู้เรียก (epoch ms) — library ไม่แตะนาฬิกาเอง
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JournalEntry {
    pub tx_id: u64,
    pub idempotency_key: String,
    pub memo: String,
    pub postings: Vec<Posting>,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Receipt {
    pub tx_id: u64,
    pub idempotency_key: String,
    /// ยอดคงเหลือหลังลงบัญชี เฉพาะบัญชีที่ธุรกรรมนี้แตะ
    pub balances_after: BTreeMap<String, Satang>,
    /// true = เป็นการส่งซ้ำด้วย key+payload เดิม ไม่ได้ลงบัญชีใหม่
    pub duplicate: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LedgerError {
    InvalidAccountId(String),
    AccountAlreadyExists(String),
    UnknownAccount(String),
    InvalidIdempotencyKey,
    IdempotencyConflict(String),
    TooFewPostings,
    NonPositiveAmount { account_id: String, amount_satang: Satang },
    Unbalanced { debit_satang: Satang, credit_satang: Satang },
    InsufficientFunds { account_id: String, balance_satang: Satang, resulting_satang: Satang },
    Overflow,
}

impl fmt::Display for LedgerError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidAccountId(id) => write!(f, "รหัสบัญชีไม่ถูกต้อง: {id:?}"),
            Self::AccountAlreadyExists(id) => write!(f, "บัญชีมีอยู่แล้ว: {id}"),
            Self::UnknownAccount(id) => write!(f, "ไม่พบบัญชี: {id}"),
            Self::InvalidIdempotencyKey => write!(f, "idempotency key ว่างหรือยาวเกินไป"),
            Self::IdempotencyConflict(key) => {
                write!(f, "idempotency key {key} ถูกใช้กับธุรกรรมอื่นไปแล้ว")
            }
            Self::TooFewPostings => write!(f, "ธุรกรรมต้องมีอย่างน้อย 2 รายการ"),
            Self::NonPositiveAmount { account_id, amount_satang } => {
                write!(f, "จำนวนเงินต้องมากกว่า 0 ({account_id}: {amount_satang})")
            }
            Self::Unbalanced { debit_satang, credit_satang } => {
                write!(f, "เดบิต ({debit_satang}) ไม่เท่ากับเครดิต ({credit_satang})")
            }
            Self::InsufficientFunds { account_id, balance_satang, resulting_satang } => write!(
                f,
                "ยอด {account_id} ไม่พอ (มี {balance_satang} สตางค์ จะเหลือ {resulting_satang})"
            ),
            Self::Overflow => write!(f, "จำนวนเงินเกินขอบเขต i64"),
        }
    }
}

impl std::error::Error for LedgerError {}

fn validate_account_id(id: &str) -> Result<String, LedgerError> {
    let clean = id.trim();
    if clean.is_empty() || clean.len() > 128 || clean.chars().any(|c| c.is_whitespace()) {
        return Err(LedgerError::InvalidAccountId(id.to_string()));
    }
    Ok(clean.to_string())
}

/// ลายนิ้วมือของ payload สำหรับเทียบการส่งซ้ำ (ไม่รวม created_at_ms
/// เพราะ retry จาก Node อาจประทับเวลาใหม่แต่เป็นธุรกรรมเดิม)
pub(crate) fn fingerprint(req: &TransactionRequest) -> String {
    let mut parts: Vec<String> = req
        .postings
        .iter()
        .map(|p| {
            format!(
                "{}:{:?}:{}",
                p.account_id.trim(),
                p.side,
                p.amount_satang
            )
        })
        .collect();
    parts.sort();
    format!("{}|{}", req.memo.trim(), parts.join(","))
}

#[derive(Debug, Clone)]
pub struct Ledger {
    accounts: HashMap<String, Account>,
    journal: Vec<JournalEntry>,
    /// idempotency key -> (fingerprint, receipt เดิม)
    seen: HashMap<String, (String, Receipt)>,
    next_tx_id: u64,
}

impl Default for Ledger {
    fn default() -> Self {
        Self {
            accounts: HashMap::new(),
            journal: Vec::new(),
            seen: HashMap::new(),
            next_tx_id: 1,
        }
    }
}

impl Ledger {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn open_account(&mut self, id: &str, kind: AccountKind) -> Result<Account, LedgerError> {
        let id = validate_account_id(id)?;
        if self.accounts.contains_key(&id) {
            return Err(LedgerError::AccountAlreadyExists(id));
        }
        let account = Account { id: id.clone(), kind, balance_satang: 0 };
        self.accounts.insert(id, account.clone());
        Ok(account)
    }

    /// เปิดบัญชีถ้ายังไม่มี (สะดวกตอน Node เรียกครั้งแรก) คืน true ถ้าเพิ่งสร้าง
    pub fn ensure_account(&mut self, id: &str, kind: AccountKind) -> Result<bool, LedgerError> {
        match self.open_account(id, kind) {
            Ok(_) => Ok(true),
            Err(LedgerError::AccountAlreadyExists(_)) => Ok(false),
            Err(e) => Err(e),
        }
    }

    pub fn account(&self, id: &str) -> Option<&Account> {
        self.accounts.get(id.trim())
    }

    pub fn balance_satang(&self, id: &str) -> Option<Satang> {
        self.account(id).map(|a| a.balance_satang)
    }

    pub fn journal(&self) -> &[JournalEntry] {
        &self.journal
    }

    /// ยอดคงเหลือทุกบัญชี (เรียงตามรหัสบัญชี) ใช้เทียบยอด shadow/ส่งออก
    pub fn balances(&self) -> BTreeMap<String, Satang> {
        self.accounts
            .values()
            .map(|a| (a.id.clone(), a.balance_satang))
            .collect()
    }

    /// ประกอบ ledger กลับจากข้อมูลที่ชั้นถาวร (store) โหลดมา
    /// ผู้เรียกต้องรับประกันว่าข้อมูลสอดคล้องกัน (มาจากฐานข้อมูลของเราเอง)
    pub(crate) fn from_parts(
        accounts: Vec<Account>,
        journal: Vec<JournalEntry>,
        seen: Vec<(String, String, Receipt)>,
        next_tx_id: u64,
    ) -> Self {
        Self {
            accounts: accounts.into_iter().map(|a| (a.id.clone(), a)).collect(),
            journal,
            seen: seen
                .into_iter()
                .map(|(key, print, receipt)| (key, (print, receipt)))
                .collect(),
            next_tx_id: next_tx_id.max(1),
        }
    }

    /// ผลรวมยอดทุกบัญชี ต้องเป็น 0 เสมอในระบบ double-entry ที่ลงถูก
    pub fn trial_balance_satang(&self) -> Satang {
        self.accounts.values().map(|a| a.balance_satang).sum()
    }

    pub fn post(&mut self, req: TransactionRequest) -> Result<Receipt, LedgerError> {
        let key = req.idempotency_key.trim().to_string();
        if key.is_empty() || key.len() > 200 {
            return Err(LedgerError::InvalidIdempotencyKey);
        }
        let print = fingerprint(&req);
        if let Some((seen_print, receipt)) = self.seen.get(&key) {
            if *seen_print == print {
                let mut dup = receipt.clone();
                dup.duplicate = true;
                return Ok(dup);
            }
            return Err(LedgerError::IdempotencyConflict(key));
        }

        if req.postings.len() < 2 {
            return Err(LedgerError::TooFewPostings);
        }

        let mut debit_total: Satang = 0;
        let mut credit_total: Satang = 0;
        // รวม delta ต่อบัญชี (บัญชีเดียวกันโผล่หลายบรรทัดได้)
        let mut deltas: BTreeMap<String, Satang> = BTreeMap::new();
        for posting in &req.postings {
            let account_id = validate_account_id(&posting.account_id)?;
            if posting.amount_satang <= 0 {
                return Err(LedgerError::NonPositiveAmount {
                    account_id,
                    amount_satang: posting.amount_satang,
                });
            }
            if !self.accounts.contains_key(&account_id) {
                return Err(LedgerError::UnknownAccount(account_id));
            }
            match posting.side {
                Side::Debit => {
                    debit_total = debit_total
                        .checked_add(posting.amount_satang)
                        .ok_or(LedgerError::Overflow)?;
                }
                Side::Credit => {
                    credit_total = credit_total
                        .checked_add(posting.amount_satang)
                        .ok_or(LedgerError::Overflow)?;
                }
            }
            let entry = deltas.entry(account_id).or_insert(0);
            *entry = entry.checked_add(posting.delta()).ok_or(LedgerError::Overflow)?;
        }
        if debit_total != credit_total || debit_total == 0 {
            return Err(LedgerError::Unbalanced {
                debit_satang: debit_total,
                credit_satang: credit_total,
            });
        }

        // ตรวจยอดหลังลงบัญชีครบทุกบัญชีก่อนแตะข้อมูลจริง (atomic)
        let mut balances_after = BTreeMap::new();
        for (account_id, delta) in &deltas {
            let account = &self.accounts[account_id];
            let resulting = account
                .balance_satang
                .checked_add(*delta)
                .ok_or(LedgerError::Overflow)?;
            if resulting < 0 && !account.kind.allow_negative() {
                return Err(LedgerError::InsufficientFunds {
                    account_id: account_id.clone(),
                    balance_satang: account.balance_satang,
                    resulting_satang: resulting,
                });
            }
            balances_after.insert(account_id.clone(), resulting);
        }

        for (account_id, resulting) in &balances_after {
            self.accounts.get_mut(account_id).expect("ตรวจแล้วว่ามีบัญชี").balance_satang =
                *resulting;
        }

        let tx_id = self.next_tx_id;
        self.next_tx_id += 1;
        self.journal.push(JournalEntry {
            tx_id,
            idempotency_key: key.clone(),
            memo: req.memo.trim().to_string(),
            postings: req.postings,
            created_at_ms: req.created_at_ms,
        });
        let receipt = Receipt {
            tx_id,
            idempotency_key: key.clone(),
            balances_after,
            duplicate: false,
        };
        self.seen.insert(key, (print, receipt.clone()));
        Ok(receipt)
    }

    /// โอนยอดจากบัญชีหนึ่งไปอีกบัญชี (เดบิตต้นทาง เครดิตปลายทาง)
    /// ครอบคลุมเคสหลัก: เติมเงิน (clearing -> wallet), ซื้อของ (wallet -> revenue),
    /// คืนเงิน (revenue -> wallet), โบนัส (system -> wallet)
    pub fn transfer(
        &mut self,
        from_account: &str,
        to_account: &str,
        amount_satang: Satang,
        idempotency_key: &str,
        memo: &str,
        created_at_ms: i64,
    ) -> Result<Receipt, LedgerError> {
        self.post(TransactionRequest {
            idempotency_key: idempotency_key.to_string(),
            memo: memo.to_string(),
            postings: vec![
                Posting::debit(from_account, amount_satang),
                Posting::credit(to_account, amount_satang),
            ],
            created_at_ms,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ledger_with_wallet() -> Ledger {
        let mut ledger = Ledger::new();
        ledger.open_account("clearing:topup", AccountKind::Clearing).unwrap();
        ledger.open_account("wallet:111", AccountKind::UserWallet).unwrap();
        ledger.open_account("revenue:store", AccountKind::Revenue).unwrap();
        ledger
    }

    #[test]
    fn topup_then_purchase_balances() {
        let mut ledger = ledger_with_wallet();
        let topup = ledger
            .transfer("clearing:topup", "wallet:111", 10_000, "topup-1", "เติม 100 บาท", 1)
            .unwrap();
        assert_eq!(topup.tx_id, 1);
        assert_eq!(topup.balances_after["wallet:111"], 10_000);
        assert!(!topup.duplicate);

        ledger
            .transfer("wallet:111", "revenue:store", 2_550, "order-1", "ซื้อของ 25.50", 2)
            .unwrap();
        assert_eq!(ledger.balance_satang("wallet:111"), Some(7_450));
        assert_eq!(ledger.balance_satang("revenue:store"), Some(2_550));
        assert_eq!(ledger.balance_satang("clearing:topup"), Some(-10_000));
        assert_eq!(ledger.trial_balance_satang(), 0);
        assert_eq!(ledger.journal().len(), 2);
    }

    #[test]
    fn wallet_cannot_go_negative_and_nothing_is_posted() {
        let mut ledger = ledger_with_wallet();
        ledger.transfer("clearing:topup", "wallet:111", 500, "t1", "", 1).unwrap();
        let err = ledger
            .transfer("wallet:111", "revenue:store", 501, "o1", "", 2)
            .unwrap_err();
        assert!(matches!(err, LedgerError::InsufficientFunds { .. }));
        // atomic: ยอดเดิมและ journal ไม่เปลี่ยน
        assert_eq!(ledger.balance_satang("wallet:111"), Some(500));
        assert_eq!(ledger.balance_satang("revenue:store"), Some(0));
        assert_eq!(ledger.journal().len(), 1);
    }

    #[test]
    fn duplicate_key_same_payload_returns_same_receipt() {
        let mut ledger = ledger_with_wallet();
        let first = ledger
            .transfer("clearing:topup", "wallet:111", 1_000, "voucher-ABC", "ซองอั่งเปา", 1)
            .unwrap();
        // retry คนละเวลา แต่ key+payload เดิม
        let retry = ledger
            .transfer("clearing:topup", "wallet:111", 1_000, "voucher-ABC", "ซองอั่งเปา", 999)
            .unwrap();
        assert!(retry.duplicate);
        assert_eq!(retry.tx_id, first.tx_id);
        assert_eq!(ledger.balance_satang("wallet:111"), Some(1_000));
        assert_eq!(ledger.journal().len(), 1);
    }

    #[test]
    fn duplicate_key_different_payload_conflicts() {
        let mut ledger = ledger_with_wallet();
        ledger.transfer("clearing:topup", "wallet:111", 1_000, "k1", "", 1).unwrap();
        let err = ledger
            .transfer("clearing:topup", "wallet:111", 2_000, "k1", "", 2)
            .unwrap_err();
        assert!(matches!(err, LedgerError::IdempotencyConflict(_)));
        assert_eq!(ledger.balance_satang("wallet:111"), Some(1_000));
    }

    #[test]
    fn unbalanced_and_invalid_postings_rejected() {
        let mut ledger = ledger_with_wallet();
        let unbalanced = ledger.post(TransactionRequest {
            idempotency_key: "u1".into(),
            memo: String::new(),
            postings: vec![
                Posting::debit("clearing:topup", 100),
                Posting::credit("wallet:111", 99),
            ],
            created_at_ms: 1,
        });
        assert!(matches!(unbalanced, Err(LedgerError::Unbalanced { .. })));

        let zero = ledger.transfer("clearing:topup", "wallet:111", 0, "z1", "", 1);
        assert!(matches!(zero, Err(LedgerError::NonPositiveAmount { .. })));

        let unknown = ledger.transfer("clearing:topup", "wallet:nope", 100, "n1", "", 1);
        assert!(matches!(unknown, Err(LedgerError::UnknownAccount(_))));

        let empty_key = ledger.transfer("clearing:topup", "wallet:111", 100, "  ", "", 1);
        assert!(matches!(empty_key, Err(LedgerError::InvalidIdempotencyKey)));

        assert_eq!(ledger.journal().len(), 0);
        assert_eq!(ledger.trial_balance_satang(), 0);
    }

    #[test]
    fn multi_posting_split_with_fee() {
        // ซื้อ 100 บาท: กระเป๋าจ่าย 100, ร้านได้ 97, ค่าธรรมเนียมระบบ 3
        let mut ledger = ledger_with_wallet();
        ledger.open_account("system:fees", AccountKind::System).unwrap();
        ledger.transfer("clearing:topup", "wallet:111", 10_000, "t1", "", 1).unwrap();
        ledger
            .post(TransactionRequest {
                idempotency_key: "order-fee-1".into(),
                memo: "ออเดอร์พร้อมค่าธรรมเนียม".into(),
                postings: vec![
                    Posting::debit("wallet:111", 10_000),
                    Posting::credit("revenue:store", 9_700),
                    Posting::credit("system:fees", 300),
                ],
                created_at_ms: 2,
            })
            .unwrap();
        assert_eq!(ledger.balance_satang("wallet:111"), Some(0));
        assert_eq!(ledger.balance_satang("system:fees"), Some(300));
        assert_eq!(ledger.trial_balance_satang(), 0);
    }

    #[test]
    fn account_opening_rules() {
        let mut ledger = Ledger::new();
        assert!(ledger.open_account("  ", AccountKind::System).is_err());
        assert!(ledger.open_account("has space", AccountKind::System).is_err());
        ledger.open_account("wallet:1", AccountKind::UserWallet).unwrap();
        assert!(matches!(
            ledger.open_account("wallet:1", AccountKind::UserWallet),
            Err(LedgerError::AccountAlreadyExists(_))
        ));
        assert!(!ledger.ensure_account("wallet:1", AccountKind::UserWallet).unwrap());
        assert!(ledger.ensure_account("wallet:2", AccountKind::UserWallet).unwrap());
    }
}
