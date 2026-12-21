import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createPostPayQueue } from './postPayQueue.js';

test('คิวงานหลังจ่ายแยกชิ้น ใส่ซ้ำไม่ซ้ำงาน ชิ้นพังลองซ้ำได้ ชิ้นเสร็จไม่ทำซ้ำ', async () => {
  const db = new DatabaseSync(':memory:');
  const q = createPostPayQueue(db);
  q.enqueue('MV-TEST1');
  q.enqueue('MV-TEST1');
  assert.equal(q.listForOrder('MV-TEST1').length, 4);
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
