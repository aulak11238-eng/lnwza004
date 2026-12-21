import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearPendingPullId,
  getOrCreatePendingPullId,
  isAlreadyRecordedPull,
  revealDelayMs,
  type PullIdStorage
} from './packOpen';

function memoryStorage(): PullIdStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: key => { map.delete(key); }
  };
}

test('เน็ตหลุดแล้วลองเปิดซองใหม่ใช้รหัสเดิม ไม่หักเหรียญซ้ำ', () => {
  const storage = memoryStorage();
  let created = 0;
  const createId = () => `pull-${++created}-abcd`;
  const first = getOrCreatePendingPullId(storage, '123', createId);
  // จำลองคำขอแรกเน็ตหลุด ไม่รู้ผล กดลองใหม่ต้องได้รหัสเดิม
  const retry = getOrCreatePendingPullId(storage, '123', createId);
  assert.equal(retry, first);
  assert.equal(created, 1);
  // เซิร์ฟเวอร์ตอบแล้ว ล้างรหัส ซองถัดไปใช้รหัสใหม่
  clearPendingPullId(storage, '123');
  const next = getOrCreatePendingPullId(storage, '123', createId);
  assert.notEqual(next, first);
  // คนละบัญชีไม่ใช้รหัสค้างของกัน
  assert.notEqual(getOrCreatePendingPullId(storage, '999', createId), next);
});

test('รหัสค้างที่เสียรูปถูกทิ้งและสร้างใหม่', () => {
  const storage = memoryStorage();
  storage.setItem('meovv_luma_pending_pull_123', 'x');
  assert.equal(getOrCreatePendingPullId(storage, '123', () => 'pull-fresh-1'), 'pull-fresh-1');
});

test('แยกคำตอบซองบันทึกแล้วออกจากเปิดไม่สำเร็จจริง', () => {
  assert.equal(isAlreadyRecordedPull('ผลเปิดซองรหัสนี้ถูกบันทึกไปแล้ว (กันเปิดซ้ำ)'), true);
  assert.equal(isAlreadyRecordedPull('เหรียญไม่พอเปิดซอง'), false);
});

test('เฉลยทีละใบ ใบสุดท้ายรอนานสุด', () => {
  const delays = [0, 1, 2].map(i => revealDelayMs(i, 3));
  assert.ok(delays[0] < delays[1] && delays[1] < delays[2]);
  assert.ok(delays[2] - delays[1] > delays[1] - delays[0]);
});
