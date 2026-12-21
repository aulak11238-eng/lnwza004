// postPayQueue.js — คิวงานหลังจ่ายแยกชิ้น เก็บถาวรในฐานข้อมูล
// จ่ายครบแล้วงานแต่ละชิ้นแยกกัน ให้ยศ เปิดห้องส่งมอบ ส่งคีย์ แจ้งลูกค้า
// ชิ้นไหนพัง ลองชิ้นนั้นซ้ำได้ ไม่ทำชิ้นที่เสร็จแล้วซ้ำ
// รหัสงานผูกกับเลขออเดอร์และชนิดงาน ใส่ซ้ำกี่ครั้งก็เป็นงานเดิม

export const POST_PAY_JOB_KINDS = Object.freeze(['role_grant', 'delivery_room', 'key_send', 'customer_dm']);

export function createPostPayQueue(db) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createPostPayQueue ต้องได้รับ db');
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
  const nowIso = () => new Date().toISOString();
  return {
    enqueue(orderRef, kinds = POST_PAY_JOB_KINDS) {
      const ref = String(orderRef || '').trim();
      if (!ref) return [];
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO post_pay_jobs (job_key, order_ref, kind, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`
      );
      const out = [];
      for (const kind of kinds.filter(k => POST_PAY_JOB_KINDS.includes(k))) {
        const key = `${ref}:${kind}`;
        stmt.run(key, ref, kind, nowIso(), nowIso());
        out.push(key);
      }
      return out;
    },
    listForOrder(orderRef) {
      return db.prepare('SELECT job_key, order_ref, kind, state, attempts, last_error, result_json, updated_at FROM post_pay_jobs WHERE order_ref = ? ORDER BY kind')
        .all(String(orderRef || ''))
        .map(r => ({ jobKey: r.job_key, orderRef: r.order_ref, kind: r.kind, state: r.state, attempts: r.attempts, lastError: r.last_error, result: r.result_json ? JSON.parse(r.result_json) : null, updatedAt: r.updated_at }));
    },
    pending(limit = 50) {
      return db.prepare("SELECT job_key, order_ref, kind, attempts FROM post_pay_jobs WHERE state IN ('pending','failed') ORDER BY created_at LIMIT ?")
        .all(Math.max(1, Math.min(200, Number(limit) || 50)))
        .map(r => ({ jobKey: r.job_key, orderRef: r.order_ref, kind: r.kind, attempts: r.attempts }));
    },
    async runJob(job, handler) {
      const row = db.prepare('SELECT state FROM post_pay_jobs WHERE job_key = ?').get(job.jobKey);
      if (!row || row.state === 'done') return { skipped: true };
      try {
        const result = await handler(job);
        db.prepare("UPDATE post_pay_jobs SET state='done', attempts=attempts+1, last_error='', result_json=?, updated_at=? WHERE job_key=?")
          .run(JSON.stringify(result ?? {}).slice(0, 2000), nowIso(), job.jobKey);
        return { done: true, result };
      } catch (err) {
        db.prepare("UPDATE post_pay_jobs SET state='failed', attempts=attempts+1, last_error=?, updated_at=? WHERE job_key=?")
          .run(String(err?.message || err).slice(0, 300), nowIso(), job.jobKey);
        return { failed: true, error: String(err?.message || err) };
      }
    }
  };
}
