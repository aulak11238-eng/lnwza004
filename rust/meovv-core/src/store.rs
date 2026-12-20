//! ชั้นถาวร SQLite สำหรับ double-entry ledger
//!
//! ออกแบบให้ [`Ledger`] เดิมเป็นแหล่งกติกาบัญชีแหล่งเดียว (single source of truth):
//! ทุกการเปลี่ยนแปลงจะลองทำบนสำเนาในหน่วยความจำก่อน ถ้าผ่านกติกาจึงเขียนลง
//! SQLite ในทรานแซกชันเดียว (WAL + `synchronous=FULL`) แล้วค่อยสลับสถานะจริง
//! เขียนฐานข้อมูลพลาด = สถานะในหน่วยความจำไม่เปลี่ยน ไม่มีสภาพลงครึ่งเดียว
//!
//! ตาราง:
//! - `accounts` บัญชี + ยอดคงเหลือปัจจุบัน
//! - `transactions` หัวธุรกรรม มี `idempotency_key` UNIQUE + fingerprint
//!   ทำให้ idempotency ถาวรข้าม restart (ส่งซ้ำหลังรีสตาร์ตได้ใบเสร็จเดิม)
//! - `postings` รายการเดบิต/เครดิตของแต่ละธุรกรรม
//! - `receipt_balances` ยอดหลังลงบัญชีไว้ประกอบใบเสร็จเดิมตอนส่งซ้ำ
//! - `shadow_runs` / `shadow_diffs` ประวัติการเทียบยอดโหมดเงา (อ่านอย่างเดียว
//!   ไม่แตะตารางบัญชี/เงินจริง)

use crate::ledger::{
    fingerprint, Account, AccountKind, JournalEntry, Ledger, LedgerError, Posting, Receipt,
    Satang, Side, TransactionRequest,
};
use crate::shadow::{self, DiffStatus, LegacyBalance, ShadowDiff, ShadowReport};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::BTreeMap;
use std::fmt;
use std::path::Path;

#[derive(Debug)]
pub enum StoreError {
    Ledger(LedgerError),
    Db(rusqlite::Error),
}

impl fmt::Display for StoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Ledger(e) => write!(f, "{e}"),
            Self::Db(e) => write!(f, "ฐานข้อมูลผิดพลาด: {e}"),
        }
    }
}

impl std::error::Error for StoreError {}

impl From<LedgerError> for StoreError {
    fn from(e: LedgerError) -> Self {
        Self::Ledger(e)
    }
}

impl From<rusqlite::Error> for StoreError {
    fn from(e: rusqlite::Error) -> Self {
        Self::Db(e)
    }
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    balance_satang INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS transactions (
    tx_id INTEGER PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    fingerprint TEXT NOT NULL,
    memo TEXT NOT NULL DEFAULT '',
    created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS postings (
    tx_id INTEGER NOT NULL REFERENCES transactions(tx_id),
    seq INTEGER NOT NULL,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    side TEXT NOT NULL CHECK (side IN ('debit','credit')),
    amount_satang INTEGER NOT NULL CHECK (amount_satang > 0),
    PRIMARY KEY (tx_id, seq)
);
CREATE TABLE IF NOT EXISTS receipt_balances (
    tx_id INTEGER NOT NULL REFERENCES transactions(tx_id),
    account_id TEXT NOT NULL,
    balance_satang INTEGER NOT NULL,
    PRIMARY KEY (tx_id, account_id)
);
CREATE TABLE IF NOT EXISTS shadow_runs (
    run_id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL DEFAULT '',
    created_at_ms INTEGER NOT NULL DEFAULT 0,
    matched INTEGER NOT NULL,
    mismatched INTEGER NOT NULL,
    total_abs_diff_satang INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS shadow_diffs (
    run_id INTEGER NOT NULL REFERENCES shadow_runs(run_id),
    account_id TEXT NOT NULL,
    status TEXT NOT NULL,
    legacy_satang INTEGER,
    ledger_satang INTEGER,
    diff_satang INTEGER NOT NULL,
    PRIMARY KEY (run_id, account_id)
);
";

/// Ledger ที่เก็บถาวรใน SQLite ไฟล์เดียว (หรือ `:memory:` สำหรับเทสต์)
pub struct SqliteLedger {
    conn: Connection,
    ledger: Ledger,
}

impl fmt::Debug for SqliteLedger {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SqliteLedger")
            .field("accounts", &self.ledger.balances().len())
            .field("journal_len", &self.ledger.journal().len())
            .finish()
    }
}

impl SqliteLedger {
    /// เปิดฐานข้อมูลจากไฟล์ (สร้างใหม่ถ้ายังไม่มี) แล้วโหลดสถานะเดิมทั้งหมด
    pub fn open(path: impl AsRef<Path>) -> Result<Self, StoreError> {
        let conn = Connection::open(path)?;
        Self::from_connection(conn)
    }

    /// ฐานข้อมูลในหน่วยความจำ (เทสต์/สาธิตเท่านั้น รีสตาร์ตแล้วหาย)
    pub fn open_in_memory() -> Result<Self, StoreError> {
        Self::from_connection(Connection::open_in_memory()?)
    }

    fn from_connection(conn: Connection) -> Result<Self, StoreError> {
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA synchronous=FULL;
             PRAGMA foreign_keys=ON;
             PRAGMA busy_timeout=5000;",
        )?;
        conn.execute_batch(SCHEMA)?;
        conn.pragma_update(None, "user_version", 1)?;
        let ledger = load_ledger(&conn)?;
        Ok(Self { conn, ledger })
    }

    pub fn balance_satang(&self, id: &str) -> Option<Satang> {
        self.ledger.balance_satang(id)
    }

    pub fn balances(&self) -> BTreeMap<String, Satang> {
        self.ledger.balances()
    }

    pub fn trial_balance_satang(&self) -> Satang {
        self.ledger.trial_balance_satang()
    }

    pub fn journal_len(&self) -> usize {
        self.ledger.journal().len()
    }

    pub fn open_account(&mut self, id: &str, kind: AccountKind) -> Result<Account, StoreError> {
        let mut next = self.ledger.clone();
        let account = next.open_account(id, kind)?;
        self.conn.execute(
            "INSERT INTO accounts (id, kind, balance_satang) VALUES (?1, ?2, 0)",
            params![account.id, account.kind.as_str()],
        )?;
        self.ledger = next;
        Ok(account)
    }

    /// เปิดบัญชีถ้ายังไม่มี คืน true ถ้าเพิ่งสร้าง (พฤติกรรมเดิมของ HTTP API)
    pub fn ensure_account(&mut self, id: &str, kind: AccountKind) -> Result<bool, StoreError> {
        match self.open_account(id, kind) {
            Ok(_) => Ok(true),
            Err(StoreError::Ledger(LedgerError::AccountAlreadyExists(_))) => Ok(false),
            Err(e) => Err(e),
        }
    }

    /// ลงธุรกรรม double-entry แบบถาวร + idempotency ข้าม restart
    /// ส่งซ้ำ key+payload เดิม (แม้หลังรีสตาร์ต) ได้ใบเสร็จเดิม `duplicate: true`
    pub fn post(&mut self, req: TransactionRequest) -> Result<Receipt, StoreError> {
        let print = fingerprint(&req);
        let memo = req.memo.trim().to_string();
        let created_at_ms = req.created_at_ms;
        let postings = req.postings.clone();

        let mut next = self.ledger.clone();
        let receipt = next.post(req)?;
        if receipt.duplicate {
            return Ok(receipt); // ไม่เขียนอะไรเพิ่ม ไม่ลงบัญชีซ้ำ
        }

        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT INTO transactions (tx_id, idempotency_key, fingerprint, memo, created_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![receipt.tx_id as i64, receipt.idempotency_key, print, memo, created_at_ms],
        )?;
        for (seq, posting) in postings.iter().enumerate() {
            tx.execute(
                "INSERT INTO postings (tx_id, seq, account_id, side, amount_satang)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    receipt.tx_id as i64,
                    seq as i64,
                    posting.account_id.trim(),
                    posting.side.as_str(),
                    posting.amount_satang
                ],
            )?;
        }
        for (account_id, balance) in &receipt.balances_after {
            tx.execute(
                "INSERT INTO receipt_balances (tx_id, account_id, balance_satang)
                 VALUES (?1, ?2, ?3)",
                params![receipt.tx_id as i64, account_id, balance],
            )?;
            tx.execute(
                "UPDATE accounts SET balance_satang = ?2 WHERE id = ?1",
                params![account_id, balance],
            )?;
        }
        tx.commit()?;

        self.ledger = next;
        Ok(receipt)
    }

    pub fn transfer(
        &mut self,
        from_account: &str,
        to_account: &str,
        amount_satang: Satang,
        idempotency_key: &str,
        memo: &str,
        created_at_ms: i64,
    ) -> Result<Receipt, StoreError> {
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

    /// โหมดเงา: เทียบยอดระบบเดิมกับ ledger บันทึกเฉพาะรายงานเทียบยอด
    /// ไม่แก้ยอด/ไม่ลงบัญชีใด ๆ ทั้งสิ้น (เงินจริงยังอยู่กับระบบเดิม)
    pub fn shadow_compare(
        &mut self,
        legacy: &[LegacyBalance],
        include_ledger_only: bool,
        source: &str,
        created_at_ms: i64,
    ) -> Result<ShadowReport, StoreError> {
        let mut report = shadow::compare(
            &self.ledger.balances(),
            legacy,
            include_ledger_only,
            source,
            created_at_ms,
        );

        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT INTO shadow_runs (source, created_at_ms, matched, mismatched, total_abs_diff_satang)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                report.source,
                report.created_at_ms,
                report.matched as i64,
                report.mismatched as i64,
                report.total_abs_diff_satang
            ],
        )?;
        let run_id = tx.last_insert_rowid();
        for diff in &report.diffs {
            tx.execute(
                "INSERT INTO shadow_diffs (run_id, account_id, status, legacy_satang, ledger_satang, diff_satang)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    run_id,
                    diff.account_id,
                    diff.status.as_str(),
                    diff.legacy_satang,
                    diff.ledger_satang,
                    diff.diff_satang
                ],
            )?;
        }
        tx.commit()?;

        report.run_id = Some(run_id as u64);
        Ok(report)
    }

    /// อ่านรายงานเทียบยอดรอบที่บันทึกไว้ (สำหรับตรวจย้อนหลัง)
    pub fn shadow_run(&self, run_id: u64) -> Result<Option<ShadowReport>, StoreError> {
        let head = self
            .conn
            .query_row(
                "SELECT source, created_at_ms, matched, mismatched, total_abs_diff_satang
                 FROM shadow_runs WHERE run_id = ?1",
                params![run_id as i64],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, i64>(3)?,
                        row.get::<_, i64>(4)?,
                    ))
                },
            )
            .optional()?;
        let Some((source, created_at_ms, matched, mismatched, total_abs_diff_satang)) = head
        else {
            return Ok(None);
        };

        let mut stmt = self.conn.prepare(
            "SELECT account_id, status, legacy_satang, ledger_satang, diff_satang
             FROM shadow_diffs WHERE run_id = ?1 ORDER BY account_id",
        )?;
        let diffs = stmt
            .query_map(params![run_id as i64], |row| {
                let status_raw: String = row.get(1)?;
                Ok(ShadowDiff {
                    account_id: row.get(0)?,
                    status: match status_raw.as_str() {
                        "mismatch" => DiffStatus::Mismatch,
                        "missing_in_ledger" => DiffStatus::MissingInLedger,
                        "missing_in_legacy" => DiffStatus::MissingInLegacy,
                        _ => DiffStatus::Match,
                    },
                    legacy_satang: row.get(2)?,
                    ledger_satang: row.get(3)?,
                    diff_satang: row.get(4)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(Some(ShadowReport {
            run_id: Some(run_id),
            source,
            created_at_ms,
            matched: matched as usize,
            mismatched: mismatched as usize,
            total_abs_diff_satang,
            diffs,
        }))
    }
}

/// โหลดสถานะทั้งหมดจากฐานข้อมูลประกอบกลับเป็น [`Ledger`]
/// (บัญชี, journal, idempotency ที่เคยใช้ และเลขธุรกรรมถัดไป)
fn load_ledger(conn: &Connection) -> Result<Ledger, StoreError> {
    let mut stmt = conn.prepare("SELECT id, kind, balance_satang FROM accounts")?;
    let accounts = stmt
        .query_map([], |row| {
            let kind_raw: String = row.get(1)?;
            Ok((
                row.get::<_, String>(0)?,
                kind_raw,
                row.get::<_, Satang>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .map(|(id, kind_raw, balance_satang)| Account {
            id,
            kind: AccountKind::parse(&kind_raw).unwrap_or(AccountKind::System),
            balance_satang,
        })
        .collect::<Vec<_>>();

    let mut stmt = conn.prepare(
        "SELECT tx_id, idempotency_key, fingerprint, memo, created_at_ms
         FROM transactions ORDER BY tx_id",
    )?;
    let tx_rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, i64>(4)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut journal = Vec::with_capacity(tx_rows.len());
    let mut seen = Vec::with_capacity(tx_rows.len());
    let mut max_tx_id: u64 = 0;

    for (tx_id, key, print, memo, created_at_ms) in tx_rows {
        let tx_id_u = tx_id as u64;
        max_tx_id = max_tx_id.max(tx_id_u);

        let mut stmt = conn.prepare(
            "SELECT account_id, side, amount_satang FROM postings
             WHERE tx_id = ?1 ORDER BY seq",
        )?;
        let postings = stmt
            .query_map(params![tx_id], |row| {
                let side_raw: String = row.get(1)?;
                Ok(Posting {
                    account_id: row.get(0)?,
                    side: Side::parse(&side_raw).unwrap_or(Side::Debit),
                    amount_satang: row.get(2)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut stmt = conn.prepare(
            "SELECT account_id, balance_satang FROM receipt_balances WHERE tx_id = ?1",
        )?;
        let balances_after: BTreeMap<String, Satang> = stmt
            .query_map(params![tx_id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, Satang>(1)?))
            })?
            .collect::<Result<_, _>>()?;

        journal.push(JournalEntry {
            tx_id: tx_id_u,
            idempotency_key: key.clone(),
            memo,
            postings,
            created_at_ms,
        });
        seen.push((
            key.clone(),
            print,
            Receipt { tx_id: tx_id_u, idempotency_key: key, balances_after, duplicate: false },
        ));
    }

    Ok(Ledger::from_parts(accounts, journal, seen, max_tx_id + 1))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    static COUNTER: AtomicU64 = AtomicU64::new(0);

    /// ไฟล์ฐานข้อมูลชั่วคราวเฉพาะเทสต์ ลบไฟล์ + wal/shm ตอนจบ
    struct TempDb(PathBuf);
    impl TempDb {
        fn new(tag: &str) -> Self {
            let n = COUNTER.fetch_add(1, Ordering::SeqCst);
            let nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            Self(std::env::temp_dir().join(format!(
                "meovv-core-test-{}-{tag}-{n}-{nanos}.db",
                std::process::id()
            )))
        }
    }
    impl Drop for TempDb {
        fn drop(&mut self) {
            for suffix in ["", "-wal", "-shm"] {
                let _ = std::fs::remove_file(format!("{}{suffix}", self.0.display()));
            }
        }
    }

    fn seed(store: &mut SqliteLedger) {
        store.ensure_account("clearing:topup", AccountKind::Clearing).unwrap();
        store.ensure_account("wallet:111", AccountKind::UserWallet).unwrap();
        store.ensure_account("revenue:store", AccountKind::Revenue).unwrap();
    }

    #[test]
    fn restart_persistence_balances_journal_and_idempotency() {
        let db = TempDb::new("restart");
        {
            let mut store = SqliteLedger::open(&db.0).unwrap();
            seed(&mut store);
            let receipt = store
                .transfer("clearing:topup", "wallet:111", 10_000, "voucher-ABC", "ซองอั่งเปา", 1)
                .unwrap();
            assert_eq!(receipt.tx_id, 1);
            store
                .transfer("wallet:111", "revenue:store", 2_550, "order-1", "ซื้อของ", 2)
                .unwrap();
        } // ปิด store = จำลอง restart

        let mut store = SqliteLedger::open(&db.0).unwrap();
        assert_eq!(store.balance_satang("wallet:111"), Some(7_450));
        assert_eq!(store.balance_satang("revenue:store"), Some(2_550));
        assert_eq!(store.trial_balance_satang(), 0);
        assert_eq!(store.journal_len(), 2);

        // idempotency ข้าม restart: ส่งซ้ำ key+payload เดิม ได้ใบเสร็จเดิม ไม่ลงซ้ำ
        let dup = store
            .transfer("clearing:topup", "wallet:111", 10_000, "voucher-ABC", "ซองอั่งเปา", 999)
            .unwrap();
        assert!(dup.duplicate);
        assert_eq!(dup.tx_id, 1);
        assert_eq!(dup.balances_after["wallet:111"], 10_000);
        assert_eq!(store.balance_satang("wallet:111"), Some(7_450));
        assert_eq!(store.journal_len(), 2);

        // key เดิม payload ต่างหลัง restart ต้อง conflict ไม่ใช่ลงใหม่เงียบ ๆ
        let conflict = store.transfer("clearing:topup", "wallet:111", 5_000, "voucher-ABC", "ซองอั่งเปา", 3);
        assert!(matches!(
            conflict,
            Err(StoreError::Ledger(LedgerError::IdempotencyConflict(_)))
        ));

        // ธุรกรรมใหม่หลัง restart ได้ tx_id ต่อเนื่อง ไม่ชนของเดิม
        let next = store
            .transfer("clearing:topup", "wallet:111", 100, "topup-2", "", 4)
            .unwrap();
        assert_eq!(next.tx_id, 3);
        assert_eq!(store.balance_satang("wallet:111"), Some(7_550));
    }

    #[test]
    fn rejected_transaction_writes_nothing_to_db() {
        let db = TempDb::new("atomic");
        {
            let mut store = SqliteLedger::open(&db.0).unwrap();
            seed(&mut store);
            store.transfer("clearing:topup", "wallet:111", 500, "t1", "", 1).unwrap();
            // ยอดไม่พอ: ต้องไม่เขียนลงฐานข้อมูลเลย
            assert!(store.transfer("wallet:111", "revenue:store", 501, "o1", "", 2).is_err());
        }
        let store = SqliteLedger::open(&db.0).unwrap();
        assert_eq!(store.balance_satang("wallet:111"), Some(500));
        assert_eq!(store.journal_len(), 1);
    }

    #[test]
    fn shadow_compare_reports_diff_and_never_touches_money() {
        let db = TempDb::new("shadow");
        let mut store = SqliteLedger::open(&db.0).unwrap();
        seed(&mut store);
        store.transfer("clearing:topup", "wallet:111", 7_450, "t1", "", 1).unwrap();
        let balances_before = store.balances();
        let journal_before = store.journal_len();

        let legacy = vec![
            LegacyBalance { account_id: "wallet:111".into(), balance_satang: 7_000 },
            LegacyBalance { account_id: "wallet:999".into(), balance_satang: 500 },
        ];
        let report = store.shadow_compare(&legacy, false, "node-balance.json", 10).unwrap();
        assert!(!report.is_clean());
        assert_eq!(report.mismatched, 2);
        assert_eq!(report.total_abs_diff_satang, 950);
        let run_id = report.run_id.expect("ต้องบันทึกรอบเทียบยอด");

        // เงินจริงไม่ถูกแตะ: ยอดและ journal เดิมเป๊ะ
        assert_eq!(store.balances(), balances_before);
        assert_eq!(store.journal_len(), journal_before);

        // อ่านรายงานย้อนหลังได้ แม้ restart
        drop(store);
        let store = SqliteLedger::open(&db.0).unwrap();
        let saved = store.shadow_run(run_id).unwrap().expect("มีรายงานที่บันทึกไว้");
        assert_eq!(saved.source, "node-balance.json");
        assert_eq!(saved.diffs.len(), 2);
        assert_eq!(store.balance_satang("wallet:111"), Some(7_450));
    }
}
