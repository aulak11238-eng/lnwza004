import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createPostPayQueue } from './postPayQueue.js';

test('คิวงานหลังจ่ายแยกชิ้น ใส่ซ้ำไม่ซ้ำงาน ชิ้นพังลองซ้ำได้ ชิ้นเสร็จไม่ทำซ้ำ', async () => {
  const db = new DatabaseSync(':memory:');
  const q = createPostPayQueue(db);
  q.enqueue('MV-TEST1');
  q.enqueue('MV-TEST1');
  assert.equal(q.listForOrder('MV-TEST1').length, 5, 'รวมงานเปิดสิทธิ์แพ็ก/AI');
  let calls = 0;
  const job = q.pending()[0];
  const fail = await q.runJob(job, async () => { calls += 1; throw new Error('พังชั่วคราว'); });
  assert.equal(fail.failed, true);
  const ok = await q.runJob(job, async () => { calls += 1; return { ok: true }; });
  assert.equal(ok.done, true);
  const again = await q.runJob(job, async () => { calls += 1; });
  assert.equal(again.skipped, true);
  assert.equal(calls, 2);
  const row = q.listForOrder('MV-TEST1').find(j => j.jobKey === job.jobKey);
  assert.equal(row.state, 'done');
  assert.equal(row.attempts, 2);
});

test('งานพังแล้วรอตามเวลา ไม่หยิบมาลองก่อนถึงเวลา ครบครั้งแล้วหยุดรอให้แผงเห็น', async () => {
  const db = new DatabaseSync(':memory:');
  let clock = Date.parse('2026-12-21T00:00:00Z');
  const q = createPostPayQueue(db, { now: () => clock, retryDelaysMs: [60_000, 300_000], maxAttempts: 3 });
  q.enqueue('MV-RETRY', ['key_send'], { guildId: '123456789012345678' });
  const job = q.pending()[0];
  assert.equal(job.payload.guildId, '123456789012345678');

  const first = await q.runJob(job, async () => { throw new Error('Discord ล่มชั่วคราว'); });
  assert.equal(first.failed, true);
  assert.equal(first.retryAt, '2026-12-21T00:01:00.000Z');
  assert.equal(q.pending().length, 0, 'ยังไม่ถึงเวลา ห้ามหยิบมาลองซ้ำ');

  clock += 60_000;
  assert.equal(q.pending().length, 1, 'ถึงเวลาแล้วต้องหยิบได้');
  const second = await q.runDue({ key_send: async () => { throw new Error('ยังล่มอยู่'); } });
  assert.equal(second.failed, 1);
  assert.equal(q.listForOrder('MV-RETRY')[0].nextAttemptAt, '2026-12-21T00:06:00.000Z');

  clock += 300_000;
  const third = await q.runDue({ key_send: async () => { throw new Error('ล่มยาว'); } });
  assert.equal(third.dead, 1);
  clock += 86_400_000;
  assert.equal(q.pending().length, 0, 'งาน dead ไม่วนลองเองอีก');

  const panel = q.exportPendingForPanel();
  assert.equal(panel.counts.dead, 1);
  assert.equal(panel.stuck, 1);
  assert.equal(panel.jobs[0].kindLabel, 'ส่งคีย์/ของ');
  assert.equal(panel.jobs[0].attempts, 3);
  assert.match(panel.jobs[0].lastError, /ล่มยาว/);

  assert.equal(q.requeue('MV-RETRY:key_send'), true);
  const revived = await q.runDue({ key_send: async () => ({ sent: true }) });
  assert.equal(revived.done, 1);
  assert.equal(q.exportPendingForPanel().jobs.length, 0);
});

test('ของยังไม่พร้อมให้เลื่อนรอ ไม่นับว่าพัง และงานเดียวกันทำพร้อมกันไม่ได้', async () => {
  const db = new DatabaseSync(':memory:');
  let clock = Date.parse('2026-12-21T00:00:00Z');
  const q = createPostPayQueue(db, { now: () => clock, retryDelaysMs: [60_000] });
  q.enqueue('MV-DEFER', ['key_send']);
  const job = q.pending()[0];
  const deferred = await q.runJob(job, async () => ({ defer: true, retryAfterMs: 120_000, reason: 'ของยังไม่พร้อมส่ง' }));
  assert.equal(deferred.deferred, true);
  const row = q.listForOrder('MV-DEFER')[0];
  assert.equal(row.state, 'pending');
  assert.equal(row.attempts, 0);
  assert.equal(q.pending().length, 0);
  clock += 120_000;
  assert.equal(q.pending().length, 1);

  // ตัวจับเวลากับตัวปิดออเดอร์หยิบชิ้นเดียวกันพร้อมกัน ต้องมีคนเดียวได้ทำ
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const slow = q.runJob(job, async () => { calls += 1; await gate; return { sent: true }; });
  const clash = await q.runJob(job, async () => { calls += 1; return { sent: true }; });
  assert.equal(clash.skipped, true);
  release();
  assert.equal((await slow).done, true);
  assert.equal(calls, 1);
});

test('ฐานข้อมูลรุ่นเก่าไม่มีคอลัมน์ใหม่ก็เปิดใช้ต่อได้ ข้อมูลเดิมไม่หาย', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE post_pay_jobs (
    job_key TEXT PRIMARY KEY, order_ref TEXT NOT NULL, kind TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '', result_json TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  db.prepare("INSERT INTO post_pay_jobs VALUES ('MV-OLD:customer_dm','MV-OLD','customer_dm','done',1,'','{}','2026-12-20T00:00:00Z','2026-12-20T00:00:00Z')").run();
  const q = createPostPayQueue(db);
  q.enqueue('MV-OLD');
  const jobs = q.listForOrder('MV-OLD');
  assert.equal(jobs.length, 5);
  assert.equal(jobs.find(j => j.kind === 'customer_dm').state, 'done');
  assert.equal(q.pending().length, 4);
  const panel = q.exportPendingForPanel();
  assert.equal(panel.counts.done, 1);
  assert.equal(panel.counts.pending, 4);
});
