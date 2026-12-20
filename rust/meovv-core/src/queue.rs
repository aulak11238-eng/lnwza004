//! คิวงานพื้นหลังแบบง่ายแต่เก็บถาวร (เฟส 6 ใน `docs/RUST-MIGRATION.md`)
//!
//! งานที่ไม่มีผู้ใช้รอหน้าจอ เช่น รายงานรายวัน ตรวจสลิปค้าง ทำความสะอาดข้อมูล
//! ส่งประกาศตามเวลา — ใส่คิวไว้ worker หยิบไปทำทีละงาน พังก็ลองใหม่แบบถอยหลัง
//! (backoff) ครบจำนวนครั้งแล้วย้ายไปกองงานตาย (dead) ให้คนมาดู ไม่วนพังไม่รู้จบ
//!
//! กติกาความปลอดภัยของคิวนี้:
//! - ทุกงานมี idempotency key ใส่ซ้ำได้งานเดิม ไม่เกิดงานซ้ำตอน retry ฝั่งผู้ส่ง
//! - หยิบงานแล้วถือ lease ชั่วคราว worker ตายกลางทาง งานกลับมาหยิบใหม่ได้เอง
//! - payload เป็นข้อความสั้น ๆ ห้ามใส่ secret/รหัสผ่านลงไปเด็ดขาด
//!   เก็บแค่รหัสอ้างอิงแล้วให้ worker ไปอ่านข้อมูลจริงจากที่เก็บของมันเอง
//! - คิวยังไม่เชื่อมกับ Node เดิม งานเดิมยังวิ่งฝั่งเดิมจนกว่าจะย้ายทีละตัว

use rusqlite::{params, Connection, OptionalExtension};
use std::fmt;

/// payload ยาวสุด 16 KiB งานพื้นหลังควรส่งแค่รหัสอ้างอิง ไม่ใช่ข้อมูลทั้งก้อน
pub const MAX_PAYLOAD_BYTES: usize = 16 * 1024;
const BASE_BACKOFF_MS: i64 = 30_000;
const MAX_BACKOFF_MS: i64 = 60 * 60 * 1000;

/// เวลารอก่อนลองใหม่ครั้งถัดไป: 30 วิ → 1 นาที → 2 นาที ... เพดาน 1 ชั่วโมง
pub fn backoff_ms(attempt: u32) -> i64 {
    let shift = attempt.saturating_sub(1).min(20);
    BASE_BACKOFF_MS
        .saturating_mul(1i64 << shift)
        .min(MAX_BACKOFF_MS)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JobStatus {
    Pending,
    Running,
    Done,
    /// ลองครบจำนวนครั้งแล้วยังพัง รอคนมาดู
    Dead,
    Cancelled,
}

impl JobStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Running => "running",
            Self::Done => "done",
            Self::Dead => "dead",
            Self::Cancelled => "cancelled",
        }
    }

    fn parse(s: &str) -> Self {
        match s {
            "running" => Self::Running,
            "done" => Self::Done,
            "dead" => Self::Dead,
            "cancelled" => Self::Cancelled,
            _ => Self::Pending,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Job {
    pub id: u64,
    pub kind: String,
    pub payload: String,
    pub idempotency_key: String,
    pub status: JobStatus,
    /// มาก = หยิบก่อน
    pub priority: i64,
    pub attempts: u32,
    pub max_attempts: u32,
    pub run_at_ms: i64,
    pub locked_until_ms: Option<i64>,
    pub last_error: Option<String>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewJob {
    pub kind: String,
    pub payload: String,
    pub idempotency_key: String,
    pub run_at_ms: i64,
    pub priority: i64,
    pub max_attempts: u32,
}

impl NewJob {
    pub fn new(kind: impl Into<String>, payload: impl Into<String>, key: impl Into<String>) -> Self {
        Self {
            kind: kind.into(),
            payload: payload.into(),
            idempotency_key: key.into(),
            run_at_ms: 0,
            priority: 0,
            max_attempts: 3,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EnqueueOutcome {
    pub job: Job,
    /// key เดิมเคยใส่แล้ว คืนงานเดิม ไม่สร้างซ้ำ
    pub duplicate: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct QueueStats {
    pub pending: u64,
    pub running: u64,
    pub done: u64,
    pub dead: u64,
    pub cancelled: u64,
    /// งานรอที่ถึงเวลาทำแล้ว ณ ตอนถาม
    pub due_now: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RunOutcome {
    Idle,
    Done(u64),
    Retried { id: u64, run_at_ms: i64 },
    Dead(u64),
}

#[derive(Debug)]
pub enum QueueError {
    Invalid(String),
    NotFound(u64),
    InvalidState { id: u64, status: JobStatus },
    Db(rusqlite::Error),
}

impl fmt::Display for QueueError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Invalid(msg) => write!(f, "งานไม่ถูกต้อง: {msg}"),
            Self::NotFound(id) => write!(f, "ไม่พบงานหมายเลข {id}"),
            Self::InvalidState { id, status } => {
                write!(f, "งาน {id} อยู่สถานะ {} ทำรายการนี้ไม่ได้", status.as_str())
            }
            Self::Db(e) => write!(f, "ฐานข้อมูลคิวผิดพลาด: {e}"),
        }
    }
}

impl std::error::Error for QueueError {}

impl From<rusqlite::Error> for QueueError {
    fn from(e: rusqlite::Error) -> Self {
        Self::Db(e)
    }
}

pub struct JobQueue {
    conn: Connection,
}

impl JobQueue {
    pub fn open(path: &str) -> Result<Self, QueueError> {
        let conn = Connection::open(path)?;
        Self::init(conn)
    }

    pub fn open_in_memory() -> Result<Self, QueueError> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> Result<Self, QueueError> {
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA synchronous=FULL;
             CREATE TABLE IF NOT EXISTS jobs (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 kind TEXT NOT NULL,
                 payload TEXT NOT NULL,
                 idempotency_key TEXT NOT NULL UNIQUE,
                 status TEXT NOT NULL DEFAULT 'pending',
                 priority INTEGER NOT NULL DEFAULT 0,
                 attempts INTEGER NOT NULL DEFAULT 0,
                 max_attempts INTEGER NOT NULL DEFAULT 3,
                 run_at_ms INTEGER NOT NULL DEFAULT 0,
                 locked_until_ms INTEGER,
                 last_error TEXT,
                 created_at_ms INTEGER NOT NULL,
                 updated_at_ms INTEGER NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_jobs_claim
                 ON jobs(status, run_at_ms, priority);",
        )?;
        Ok(Self { conn })
    }

    fn validate(job: &NewJob) -> Result<(), QueueError> {
        let kind = job.kind.trim();
        if kind.is_empty()
            || kind.len() > 64
            || !kind
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
        {
            return Err(QueueError::Invalid(
                "kind ต้องเป็นตัวอักษร/ตัวเลข/_/-/. ยาวไม่เกิน 64".into(),
            ));
        }
        if job.payload.len() > MAX_PAYLOAD_BYTES {
            return Err(QueueError::Invalid(format!(
                "payload ยาวเกิน {MAX_PAYLOAD_BYTES} ไบต์ ส่งแค่รหัสอ้างอิงพอ"
            )));
        }
        let key = job.idempotency_key.trim();
        if key.is_empty() || key.len() > 128 {
            return Err(QueueError::Invalid("idempotency_key ว่างหรือยาวเกิน 128".into()));
        }
        if !(1..=10).contains(&job.max_attempts) {
            return Err(QueueError::Invalid("max_attempts ต้องอยู่ระหว่าง 1–10".into()));
        }
        Ok(())
    }

    pub fn enqueue(&mut self, job: &NewJob, now_ms: i64) -> Result<EnqueueOutcome, QueueError> {
        Self::validate(job)?;
        let inserted = self.conn.execute(
            "INSERT INTO jobs (kind, payload, idempotency_key, status, priority,
                               attempts, max_attempts, run_at_ms, created_at_ms, updated_at_ms)
             VALUES (?1, ?2, ?3, 'pending', ?4, 0, ?5, ?6, ?7, ?7)
             ON CONFLICT(idempotency_key) DO NOTHING",
            params![
                job.kind.trim(),
                job.payload,
                job.idempotency_key.trim(),
                job.priority,
                job.max_attempts,
                job.run_at_ms,
                now_ms
            ],
        )?;
        let stored = self
            .by_key(job.idempotency_key.trim())?
            .expect("เพิ่งใส่หรือมีอยู่เดิม ต้องอ่านเจอ");
        Ok(EnqueueOutcome { job: stored, duplicate: inserted == 0 })
    }

    fn by_key(&self, key: &str) -> Result<Option<Job>, QueueError> {
        Ok(self
            .conn
            .query_row("SELECT * FROM jobs WHERE idempotency_key = ?1", params![key], row_to_job)
            .optional()?)
    }

    pub fn get(&self, id: u64) -> Result<Option<Job>, QueueError> {
        Ok(self
            .conn
            .query_row("SELECT * FROM jobs WHERE id = ?1", params![id], row_to_job)
            .optional()?)
    }

    /// หยิบงานที่ถึงเวลาแล้วหนึ่งงาน: priority สูงก่อน ถึงเวลาก่อนก่อน
    /// งานที่ worker เดิมถือ lease หมดอายุแล้วก็หยิบต่อได้ (worker ตายกลางทาง)
    pub fn claim_next(&mut self, now_ms: i64, lease_ms: i64) -> Result<Option<Job>, QueueError> {
        let tx = self.conn.transaction()?;
        let candidate: Option<u64> = tx
            .query_row(
                "SELECT id FROM jobs
                 WHERE (status = 'pending' AND run_at_ms <= ?1)
                    OR (status = 'running' AND locked_until_ms IS NOT NULL
                        AND locked_until_ms <= ?1)
                 ORDER BY priority DESC, run_at_ms ASC, id ASC
                 LIMIT 1",
                params![now_ms],
                |row| row.get::<_, i64>(0).map(|v| v as u64),
            )
            .optional()?;
        let Some(id) = candidate else {
            tx.commit()?;
            return Ok(None);
        };
        tx.execute(
            "UPDATE jobs SET status = 'running', attempts = attempts + 1,
                             locked_until_ms = ?2, updated_at_ms = ?1
             WHERE id = ?3",
            params![now_ms, now_ms.saturating_add(lease_ms.max(0)), id as i64],
        )?;
        let job = tx.query_row("SELECT * FROM jobs WHERE id = ?1", params![id as i64], row_to_job)?;
        tx.commit()?;
        Ok(Some(job))
    }

    pub fn complete(&mut self, id: u64, now_ms: i64) -> Result<Job, QueueError> {
        self.transition(id, now_ms, |job| {
            if job.status != JobStatus::Running {
                return Err(QueueError::InvalidState { id, status: job.status });
            }
            Ok(("done", job.run_at_ms, None))
        })
    }

    /// งานพัง: ยังไม่ครบจำนวนครั้งก็ตั้งเวลาลองใหม่แบบถอยหลัง
    /// ครบแล้วไปกอง dead พร้อมเหตุผลล่าสุด
    pub fn fail(&mut self, id: u64, error: &str, now_ms: i64) -> Result<Job, QueueError> {
        let error: String = error.chars().take(500).collect();
        self.transition(id, now_ms, |job| {
            if job.status != JobStatus::Running {
                return Err(QueueError::InvalidState { id, status: job.status });
            }
            if job.attempts >= job.max_attempts {
                Ok(("dead", job.run_at_ms, Some(error.clone())))
            } else {
                Ok(("pending", now_ms.saturating_add(backoff_ms(job.attempts)), Some(error.clone())))
            }
        })
    }

    /// ยกเลิกงานที่ยังรออยู่ (งานกำลังทำยกเลิกไม่ได้ ต้องรอผล)
    pub fn cancel(&mut self, id: u64, now_ms: i64) -> Result<Job, QueueError> {
        self.transition(id, now_ms, |job| {
            if job.status != JobStatus::Pending {
                return Err(QueueError::InvalidState { id, status: job.status });
            }
            Ok(("cancelled", job.run_at_ms, Some("ยกเลิกโดยผู้ดูแล".into())))
        })
    }

    fn transition<F>(&mut self, id: u64, now_ms: i64, decide: F) -> Result<Job, QueueError>
    where
        F: FnOnce(&Job) -> Result<(&'static str, i64, Option<String>), QueueError>,
    {
        let job = self.get(id)?.ok_or(QueueError::NotFound(id))?;
        let (status, run_at_ms, last_error) = decide(&job)?;
        self.conn.execute(
            "UPDATE jobs SET status = ?1, run_at_ms = ?2, locked_until_ms = NULL,
                             last_error = COALESCE(?3, last_error), updated_at_ms = ?4
             WHERE id = ?5",
            params![status, run_at_ms, last_error, now_ms, id as i64],
        )?;
        self.get(id)?.ok_or(QueueError::NotFound(id))
    }

    /// หยิบหนึ่งงานแล้วทำเลย ตัว handler คืน `Err(เหตุผล)` เมื่อพัง
    /// worker ภายนอกวนเรียกตัวนี้พร้อมนอนพักเมื่อได้ `Idle`
    pub fn run_once<F>(&mut self, now_ms: i64, lease_ms: i64, handler: F) -> Result<RunOutcome, QueueError>
    where
        F: FnOnce(&Job) -> Result<(), String>,
    {
        let Some(job) = self.claim_next(now_ms, lease_ms)? else {
            return Ok(RunOutcome::Idle);
        };
        match handler(&job) {
            Ok(()) => {
                self.complete(job.id, now_ms)?;
                Ok(RunOutcome::Done(job.id))
            }
            Err(reason) => {
                let after = self.fail(job.id, &reason, now_ms)?;
                Ok(if after.status == JobStatus::Dead {
                    RunOutcome::Dead(job.id)
                } else {
                    RunOutcome::Retried { id: job.id, run_at_ms: after.run_at_ms }
                })
            }
        }
    }

    pub fn stats(&self, now_ms: i64) -> Result<QueueStats, QueueError> {
        let mut stats = QueueStats::default();
        let mut stmt = self.conn.prepare("SELECT status, COUNT(*) FROM jobs GROUP BY status")?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)? as u64))
        })?;
        for row in rows {
            let (status, count) = row?;
            match JobStatus::parse(&status) {
                JobStatus::Pending => stats.pending = count,
                JobStatus::Running => stats.running = count,
                JobStatus::Done => stats.done = count,
                JobStatus::Dead => stats.dead = count,
                JobStatus::Cancelled => stats.cancelled = count,
            }
        }
        stats.due_now = self.conn.query_row(
            "SELECT COUNT(*) FROM jobs WHERE status = 'pending' AND run_at_ms <= ?1",
            params![now_ms],
            |row| row.get::<_, i64>(0).map(|v| v as u64),
        )?;
        Ok(stats)
    }

    /// ลบงานที่จบแล้วเก่ากว่าเวลาที่กำหนด คืนจำนวนที่ลบ
    /// งาน dead ก็ลบด้วยถ้าเก่าพอ — ดูรายงานก่อนเรียก ไม่ลบงานที่ยังค้าง
    pub fn prune_finished(&mut self, before_ms: i64) -> Result<u64, QueueError> {
        let deleted = self.conn.execute(
            "DELETE FROM jobs
             WHERE status IN ('done', 'dead', 'cancelled') AND updated_at_ms < ?1",
            params![before_ms],
        )?;
        Ok(deleted as u64)
    }
}

fn row_to_job(row: &rusqlite::Row<'_>) -> rusqlite::Result<Job> {
    Ok(Job {
        id: row.get::<_, i64>("id")? as u64,
        kind: row.get("kind")?,
        payload: row.get("payload")?,
        idempotency_key: row.get("idempotency_key")?,
        status: JobStatus::parse(&row.get::<_, String>("status")?),
        priority: row.get("priority")?,
        attempts: row.get::<_, i64>("attempts")? as u32,
        max_attempts: row.get::<_, i64>("max_attempts")? as u32,
        run_at_ms: row.get("run_at_ms")?,
        locked_until_ms: row.get("locked_until_ms")?,
        last_error: row.get("last_error")?,
        created_at_ms: row.get("created_at_ms")?,
        updated_at_ms: row.get("updated_at_ms")?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn queue() -> JobQueue {
        JobQueue::open_in_memory().unwrap()
    }

    #[test]
    fn enqueue_is_idempotent_by_key() {
        let mut q = queue();
        let job = NewJob::new("daily_report", "{\"date\":\"2026-12-21\"}", "report:2026-12-21");
        let first = q.enqueue(&job, 0).unwrap();
        assert!(!first.duplicate);
        // ผู้ส่ง retry เพราะไม่เห็นคำตอบ ต้องได้งานเดิม ไม่ใช่งานซ้ำสองใบ
        let again = q.enqueue(&job, 1_000).unwrap();
        assert!(again.duplicate);
        assert_eq!(again.job.id, first.job.id);
        assert_eq!(q.stats(0).unwrap().pending, 1);
    }

    #[test]
    fn invalid_jobs_are_rejected() {
        let mut q = queue();
        assert!(q.enqueue(&NewJob::new("", "x", "k1"), 0).is_err());
        assert!(q.enqueue(&NewJob::new("มีช่องว่าง ไม่ได้", "x", "k2"), 0).is_err());
        assert!(q.enqueue(&NewJob::new("ok_kind", "x".repeat(MAX_PAYLOAD_BYTES + 1), "k3"), 0).is_err());
        assert!(q.enqueue(&NewJob::new("ok_kind", "x", ""), 0).is_err());
        let mut bad = NewJob::new("ok_kind", "x", "k4");
        bad.max_attempts = 0;
        assert!(q.enqueue(&bad, 0).is_err());
    }

    #[test]
    fn claim_respects_priority_and_schedule() {
        let mut q = queue();
        let mut low = NewJob::new("cleanup", "", "low");
        low.priority = 0;
        let mut high = NewJob::new("slip_recheck", "", "high");
        high.priority = 10;
        let mut future = NewJob::new("announce", "", "future");
        future.priority = 99;
        future.run_at_ms = 60_000;
        q.enqueue(&low, 0).unwrap();
        q.enqueue(&high, 0).unwrap();
        q.enqueue(&future, 0).unwrap();

        // งานอนาคต priority สูงแค่ไหนก็ยังไม่ถึงเวลา
        let claimed = q.claim_next(0, 30_000).unwrap().unwrap();
        assert_eq!(claimed.kind, "slip_recheck");
        assert_eq!(claimed.attempts, 1);
        assert_eq!(claimed.status, JobStatus::Running);

        let claimed = q.claim_next(0, 30_000).unwrap().unwrap();
        assert_eq!(claimed.kind, "cleanup");
        assert!(q.claim_next(0, 30_000).unwrap().is_none());
        // ถึงเวลาแล้วหยิบงานประกาศได้
        assert_eq!(q.claim_next(60_000, 30_000).unwrap().unwrap().kind, "announce");
    }

    #[test]
    fn expired_lease_can_be_reclaimed() {
        let mut q = queue();
        q.enqueue(&NewJob::new("daily_report", "", "r1"), 0).unwrap();
        let first = q.claim_next(0, 10_000).unwrap().unwrap();
        // worker ตัวแรกยังถือ lease อยู่ หยิบซ้ำไม่ได้
        assert!(q.claim_next(5_000, 10_000).unwrap().is_none());
        // lease หมด (worker ตาย) หยิบต่อได้ attempts นับเพิ่ม
        let second = q.claim_next(10_000, 10_000).unwrap().unwrap();
        assert_eq!(second.id, first.id);
        assert_eq!(second.attempts, 2);
    }

    #[test]
    fn failure_backs_off_then_dies() {
        let mut q = queue();
        let mut job = NewJob::new("slip_recheck", "", "s1");
        job.max_attempts = 2;
        let id = q.enqueue(&job, 0).unwrap().job.id;

        q.claim_next(0, 10_000).unwrap().unwrap();
        let after = q.fail(id, "ธนาคารตอบช้า", 0).unwrap();
        assert_eq!(after.status, JobStatus::Pending);
        assert_eq!(after.run_at_ms, backoff_ms(1));
        assert_eq!(after.last_error.as_deref(), Some("ธนาคารตอบช้า"));
        // ยังไม่ถึงเวลาลองใหม่ หยิบไม่ได้
        assert!(q.claim_next(1_000, 10_000).unwrap().is_none());

        q.claim_next(after.run_at_ms, 10_000).unwrap().unwrap();
        let after = q.fail(id, "พังอีก", after.run_at_ms).unwrap();
        assert_eq!(after.status, JobStatus::Dead);
        assert_eq!(q.stats(0).unwrap().dead, 1);

        assert_eq!(backoff_ms(1), 30_000);
        assert_eq!(backoff_ms(2), 60_000);
        assert_eq!(backoff_ms(99), MAX_BACKOFF_MS);
    }

    #[test]
    fn run_once_done_retry_dead_and_idle() {
        let mut q = queue();
        assert_eq!(q.run_once(0, 10_000, |_| Ok(())).unwrap(), RunOutcome::Idle);

        let mut job = NewJob::new("cleanup", "", "c1");
        job.max_attempts = 1;
        let id = q.enqueue(&job, 0).unwrap().job.id;
        assert_eq!(
            q.run_once(0, 10_000, |_| Err("ลบไฟล์ไม่ได้".into())).unwrap(),
            RunOutcome::Dead(id)
        );

        q.enqueue(&NewJob::new("cleanup", "", "c2"), 0).unwrap();
        match q.run_once(0, 10_000, |_| Ok(())).unwrap() {
            RunOutcome::Done(done_id) => {
                assert_eq!(q.get(done_id).unwrap().unwrap().status, JobStatus::Done)
            }
            other => panic!("ควรเสร็จ ได้ {other:?}"),
        }
    }

    #[test]
    fn cancel_prune_and_stats() {
        let mut q = queue();
        let id = q.enqueue(&NewJob::new("announce", "", "a1"), 0).unwrap().job.id;
        q.enqueue(&NewJob::new("announce", "", "a2"), 0).unwrap();
        let cancelled = q.cancel(id, 100).unwrap();
        assert_eq!(cancelled.status, JobStatus::Cancelled);
        // ยกเลิกซ้ำไม่ได้
        assert!(q.cancel(id, 200).is_err());
        assert!(q.complete(id, 200).is_err());
        assert!(q.cancel(999_999, 200).is_err());

        let stats = q.stats(0).unwrap();
        assert_eq!((stats.pending, stats.cancelled, stats.due_now), (1, 1, 1));
        // ลบเฉพาะงานจบที่เก่าพอ งานรออยู่ต้องอยู่ครบ
        assert_eq!(q.prune_finished(50).unwrap(), 0);
        assert_eq!(q.prune_finished(200).unwrap(), 1);
        assert_eq!(q.stats(0).unwrap().pending, 1);
    }

    #[test]
    fn queue_survives_restart() {
        let dir = std::env::temp_dir().join(format!("meovv-queue-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("queue.db");
        let path_str = path.to_str().unwrap().to_string();
        let _ = std::fs::remove_file(&path);

        {
            let mut q = JobQueue::open(&path_str).unwrap();
            q.enqueue(&NewJob::new("daily_report", "{}", "report:restart"), 0).unwrap();
        }
        {
            let mut q = JobQueue::open(&path_str).unwrap();
            // key เดิมหลัง restart ยังกันซ้ำได้ และงานเดิมหยิบทำต่อได้
            let again = q
                .enqueue(&NewJob::new("daily_report", "{}", "report:restart"), 1_000)
                .unwrap();
            assert!(again.duplicate);
            assert!(q.claim_next(1_000, 10_000).unwrap().is_some());
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
