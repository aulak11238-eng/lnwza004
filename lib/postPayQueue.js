// postPayQueue.js — คิวงานหลังจ่ายแยกชิ้น เก็บถาวรในฐานข้อมูล
// จ่ายครบแล้วงานแต่ละชิ้นแยกกัน ให้ยศ เปิดห้องส่งมอบ ส่งคีย์ แจ้งลูกค้า
// ชิ้นไหนพัง ลองชิ้นนั้นซ้ำเองตามเวลา (หน่วงนานขึ้นเรื่อย ๆ) ไม่ทำชิ้นที่เสร็จซ้ำ
// ลองครบจำนวนครั้งแล้วยังพัง งานจะหยุดรออยู่ในสถานะ dead ให้แผงหลักเห็นและกดลองใหม่ได้
// รหัสงานผูกกับเลขออเดอร์และชนิดงาน ใส่ซ้ำกี่ครั้งก็เป็นงานเดิม
// ของที่ยังไม่พร้อมส่ง (เช่น คีย์ยังไม่มีในสต็อก) ให้ handler คืน { defer: true }
// งานจะกลับไปรอรอบหน้าโดยไม่นับเป็นครั้งที่พัง

export const POST_PAY_JOB_KINDS = Object.freeze(['role_grant', 'delivery_room', 'key_send', 'customer_dm']);

export const POST_PAY_JOB_LABELS = Object.freeze({
  role_grant: 'ให้ยศ',
  delivery_room: 'เปิดห้องส่งของ',
  key_send: 'ส่งคีย์/ของ',
  customer_dm: 'แจ้งลูกค้าในแชท'
});

// หน่วงก่อนลองซ้ำแต่ละครั้ง: 1 นาที, 5 นาที, 15 นาที, 1 ชม. แล้วค้างที่ 6 ชม.
export const DEFAULT_RETRY_DELAYS_MS = Object.freeze([60_000, 300_000, 900_000, 3_600_000, 21_600_000]);
export const DEFAULT_MAX_ATTEMPTS = 8;
// งานที่ค้างสถานะ running นานกว่านี้ถือว่าคนทำตายกลางทาง หยิบมาทำต่อได้
export const DEFAULT_STALE_RUNNING_MS = 10 * 60_000;

const clampLimit = limit => Math.max(1, Math.min(200, Number(limit) || 50));

export function createPostPayQueue(db, options = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createPostPayQueue ต้องได้รับ db');
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const retryDelays = Array.isArray(options.retryDelaysMs) && options.retryDelaysMs.length
    ? options.retryDelaysMs.map(ms => Math.max(0, Number(ms) || 0))
    : DEFAULT_RETRY_DELAYS_MS;
  const maxAttempts = Math.max(1, Number(options.maxAttempts) || DEFAULT_MAX_ATTEMPTS);
  const staleRunningMs = Math.max(1_000, Number(options.staleRunningMs) || DEFAULT_STALE_RUNNING_MS);

  db.exec(`
    CREATE TABLE IF NOT EXISTS post_pay_jobs (
      job_key TEXT PRIMARY KEY,
      order_ref TEXT NOT NULL,
      kind TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT NOT NULL DEFAULT '',
      result_json TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_post_pay_jobs_order ON post_pay_jobs(order_ref);
    CREATE INDEX IF NOT EXISTS idx_post_pay_jobs_state ON post_pay_jobs(state);
  `);
  // ฐานข้อมูลรุ่นก่อนยังไม่มีสองคอลัมน์นี้ เติมให้โดยไม่แตะข้อมูลเดิม
  const columns = new Set(db.prepare('PRAGMA table_info(post_pay_jobs)').all().map(r => r.name));
  if (!columns.has('next_attempt_at')) db.exec("ALTER TABLE post_pay_jobs ADD COLUMN next_attempt_at TEXT NOT NULL DEFAULT ''");
  if (!columns.has('payload_json')) db.exec("ALTER TABLE post_pay_jobs ADD COLUMN payload_json TEXT NOT NULL DEFAULT ''");

  const iso = ms => new Date(ms).toISOString();
  const delayForAttempt = attempts => retryDelays[Math.min(attempts - 1, retryDelays.length - 1)] ?? 0;
  const parseJson = text => { try { return text ? JSON.parse(text) : null; } catch { return null; } };
  const toJob = r => ({
    jobKey: r.job_key,
    orderRef: r.order_ref,
    kind: r.kind,
    kindLabel: POST_PAY_JOB_LABELS[r.kind] || r.kind,
    state: r.state,
    attempts: r.attempts,
    lastError: r.last_error,
    result: parseJson(r.result_json),
    payload: parseJson(r.payload_json),
    nextAttemptAt: r.next_attempt_at || '',
    updatedAt: r.updated_at
  });
  const SELECT = 'SELECT job_key, order_ref, kind, state, attempts, last_error, result_json, payload_json, next_attempt_at, updated_at FROM post_pay_jobs';

  // งานที่ถึงเวลาทำ: รออยู่/พังแล้วถึงเวลาลองใหม่/ค้าง running นานผิดปกติ
  function dueJobs(limit, nowMs) {
    const staleCutoff = iso(nowMs - staleRunningMs);
    return db.prepare(
      `${SELECT} WHERE (state IN ('pending','failed') AND (next_attempt_at = '' OR next_attempt_at <= ?))
          OR (state = 'running' AND updated_at <= ?)
        ORDER BY CASE WHEN next_attempt_at = '' THEN created_at ELSE next_attempt_at END, created_at
        LIMIT ?`
    ).all(iso(nowMs), staleCutoff, clampLimit(limit)).map(toJob);
  }

  async function runJob(job, handler) {
    const jobKey = String(job?.jobKey || '');
    if (!jobKey || typeof handler !== 'function') return { skipped: true };
    const startedMs = now();
    // จองงานก่อนทำ กันตัวจับเวลากับตัวปิดออเดอร์หยิบชิ้นเดียวกันไปทำพร้อมกัน
    const claim = db.prepare(
      `UPDATE post_pay_jobs SET state = 'running', updated_at = ?
        WHERE job_key = ? AND state != 'done'
          AND (state != 'running' OR updated_at <= ?)`
    ).run(iso(startedMs), jobKey, iso(startedMs - staleRunningMs));
    if (!claim.changes) return { skipped: true };
    const row = db.prepare(`${SELECT} WHERE job_key = ?`).get(jobKey);
    try {
      const result = await handler(toJob(row));
      if (result && result.defer) {
        const retryMs = Math.max(1_000, Number(result.retryAfterMs) || retryDelays[0]);
        const retryAt = iso(now() + retryMs);
        db.prepare("UPDATE post_pay_jobs SET state = 'pending', next_attempt_at = ?, last_error = ?, updated_at = ? WHERE job_key = ?")
          .run(retryAt, String(result.reason || '').slice(0, 300), iso(now()), jobKey);
        return { deferred: true, retryAt };
      }
      db.prepare("UPDATE post_pay_jobs SET state = 'done', attempts = attempts + 1, last_error = '', next_attempt_at = '', result_json = ?, updated_at = ? WHERE job_key = ?")
        .run(JSON.stringify(result ?? {}).slice(0, 2000), iso(now()), jobKey);
      return { done: true, result };
    } catch (err) {
      const message = String(err?.message || err);
      const attempts = (row?.attempts || 0) + 1;
      if (attempts >= maxAttempts) {
        db.prepare("UPDATE post_pay_jobs SET state = 'dead', attempts = ?, last_error = ?, next_attempt_at = '', updated_at = ? WHERE job_key = ?")
          .run(attempts, message.slice(0, 300), iso(now()), jobKey);
        return { failed: true, dead: true, attempts, error: message };
      }
      const retryAt = iso(now() + delayForAttempt(attempts));
      db.prepare("UPDATE post_pay_jobs SET state = 'failed', attempts = ?, last_error = ?, next_attempt_at = ?, updated_at = ? WHERE job_key = ?")
        .run(attempts, message.slice(0, 300), retryAt, iso(now()), jobKey);
      return { failed: true, dead: false, attempts, retryAt, error: message };
    }
  }

  return {
    // ข้อมูลประจำงาน เก็บสิ่งที่ต้องใช้ตอนลองซ้ำ (เช่น guildId) ห้ามใส่คีย์หรือรหัสลับลงไป
    enqueue(orderRef, kinds = POST_PAY_JOB_KINDS, payload = null) {
      const ref = String(orderRef || '').trim();
      if (!ref) return [];
      const payloadJson = payload ? JSON.stringify(payload).slice(0, 2000) : '';
      const insert = db.prepare(
        `INSERT OR IGNORE INTO post_pay_jobs (job_key, order_ref, kind, payload_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      const refreshPayload = db.prepare(
        "UPDATE post_pay_jobs SET payload_json = ?, updated_at = ? WHERE job_key = ? AND state != 'done'"
      );
      const out = [];
      for (const kind of kinds.filter(k => POST_PAY_JOB_KINDS.includes(k))) {
        const key = `${ref}:${kind}`;
        const inserted = insert.run(key, ref, kind, payloadJson, iso(now()), iso(now()));
        if (!inserted.changes && payloadJson) refreshPayload.run(payloadJson, iso(now()), key);
        out.push(key);
      }
      return out;
    },

    listForOrder(orderRef) {
      return db.prepare(`${SELECT} WHERE order_ref = ? ORDER BY kind`)
        .all(String(orderRef || ''))
        .map(toJob);
    },

    // งานที่ถึงเวลาทำตอนนี้ (ตัวจับเวลาเรียกตัวนี้ผ่าน runDue)
    pending(limit = 50, nowMs = now()) {
      return dueJobs(limit, nowMs);
    },

    runJob,

    // รอบลองซ้ำอัตโนมัติ: handlers เป็นแผนที่ชนิดงาน -> ฟังก์ชัน หรือฟังก์ชันเดียวรับทุกชนิด
    // ชนิดที่ไม่มี handler จะข้ามไป ไม่นับว่าพัง
    async runDue(handlers, { limit = 50, nowMs = now() } = {}) {
      const summary = { ran: 0, done: 0, failed: 0, dead: 0, deferred: 0, skipped: 0, jobs: [] };
      for (const job of dueJobs(limit, nowMs)) {
        const handler = typeof handlers === 'function' ? handlers : handlers?.[job.kind];
        if (typeof handler !== 'function') { summary.skipped += 1; continue; }
        const outcome = await runJob(job, handler);
        if (outcome.skipped) { summary.skipped += 1; continue; }
        summary.ran += 1;
        if (outcome.done) summary.done += 1;
        if (outcome.deferred) summary.deferred += 1;
        if (outcome.failed) { summary.failed += 1; if (outcome.dead) summary.dead += 1; }
        summary.jobs.push({ jobKey: job.jobKey, orderRef: job.orderRef, kind: job.kind, ...outcome, result: undefined });
      }
      return summary;
    },

    // กดลองใหม่เองจากแผงหลัก ใช้ได้กับงานที่พังค้างและงานที่หยุดรอ (dead)
    requeue(jobKey) {
      const res = db.prepare(
        "UPDATE post_pay_jobs SET state = 'pending', attempts = 0, next_attempt_at = '', updated_at = ? WHERE job_key = ? AND state IN ('failed','dead','pending')"
      ).run(iso(now()), String(jobKey || ''));
      return res.changes > 0;
    },

    // ส่งออกงานค้างให้แผงหลักเอาไปโชว์: ตัวเลขรวม + รายการที่ยังไม่เสร็จ
    // เรียงงานที่หยุดรอ (dead) ขึ้นก่อน ตามด้วยงานที่ใกล้ถึงเวลาลองใหม่ที่สุด
    exportPendingForPanel({ limit = 100, nowMs = now() } = {}) {
      const counts = { pending: 0, running: 0, failed: 0, dead: 0, done: 0 };
      for (const r of db.prepare('SELECT state, COUNT(*) AS n FROM post_pay_jobs GROUP BY state').all()) {
        if (r.state in counts) counts[r.state] = r.n;
      }
      const jobs = db.prepare(
        `${SELECT} WHERE state != 'done'
          ORDER BY CASE state WHEN 'dead' THEN 0 WHEN 'failed' THEN 1 WHEN 'running' THEN 2 ELSE 3 END,
                   CASE WHEN next_attempt_at = '' THEN created_at ELSE next_attempt_at END, created_at
          LIMIT ?`
      ).all(clampLimit(limit)).map(r => {
        const job = toJob(r);
        const dueMs = job.nextAttemptAt ? Date.parse(job.nextAttemptAt) - nowMs : 0;
        return {
          jobKey: job.jobKey,
          orderRef: job.orderRef,
          kind: job.kind,
          kindLabel: job.kindLabel,
          state: job.state,
          attempts: job.attempts,
          maxAttempts,
          lastError: job.lastError,
          nextAttemptAt: job.nextAttemptAt,
          dueInMs: Math.max(0, dueMs || 0),
          updatedAt: job.updatedAt
        };
      });
      return { generatedAt: iso(nowMs), counts, stuck: counts.dead + counts.failed, jobs };
    }
  };
}
