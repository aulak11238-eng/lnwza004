import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { startSetupJob } = require('./setupBackground.cjs');

const sleep = ms => new Promise(r => setTimeout(r, ms));

test('ตอบรับทันทีก่อนเริ่มงาน และคนกดไม่ต้องรอจนงานเสร็จ', async () => {
  const order = [];
  const job = await startSetupJob({
    ack: async () => { order.push('ack'); },
    notifyStarted: async () => { order.push('started'); },
    run: async () => { order.push('run'); await sleep(60); order.push('run-done'); return { ok: true }; },
    onDone: async () => { order.push('done'); },
    onError: async () => { order.push('error'); }
  });
  // กลับมาหาคนกดก่อนงานเบื้องหลังเสร็จ
  assert.deepEqual(order, ['ack', 'started', 'run']);
  await job.done;
  assert.deepEqual(order, ['ack', 'started', 'run', 'run-done', 'done']);
});

test('ตอบรับไม่สำเร็จก็ยังทำงานต่อจนจบและแจ้งผล ไม่หยุดกลางทาง', async () => {
  const order = [];
  const job = await startSetupJob({
    ack: async () => { throw new Error('token หมดอายุ'); },
    notifyStarted: async () => { throw new Error('ส่งไม่ได้'); },
    run: async () => { order.push('run'); return 1; },
    onDone: async () => { order.push('done'); },
    onError: async () => { order.push('error'); }
  });
  await job.done;
  assert.deepEqual(order, ['run', 'done']);
});

test('งานพังกลางทาง ต้องแจ้งผลพังและบันทึก ไม่โยนทิ้งเงียบ ๆ', async () => {
  const seen = [];
  const job = await startSetupJob({
    ack: async () => {},
    run: async () => { throw new Error('สร้างห้องไม่ได้'); },
    onDone: async () => { seen.push('done'); },
    onError: async err => { seen.push(`error:${err.message}`); }
  });
  await job.done; // ต้องไม่ reject
  assert.deepEqual(seen, ['error:สร้างห้องไม่ได้']);
});
