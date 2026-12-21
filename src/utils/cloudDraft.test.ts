// คลาวด์แบบร่างต้องตอบทุกครั้ง: ค้างแล้วตัดเวลา พังแล้วบอกสาเหตุไทย
// กดซ้ำแบบเดิมไม่สร้างซ้ำ กดรัวใช้คำขอเดิมร่วมกัน
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CloudTimeoutError,
  cloudErrorTh,
  createInFlightGuard,
  stableDraftId,
  withCloudTimeout
} from './cloudDraft.ts';

test('withCloudTimeout: งานค้างถูกตัดพร้อมบอกสาเหตุ ไม่ค้างเงียบ', async () => {
  await assert.rejects(
    withCloudTimeout(new Promise(() => {}), 20, 'โหลดแบบร่างจากคลาวด์'),
    (err: unknown) => err instanceof CloudTimeoutError && /นานเกิน/.test((err as Error).message)
  );
  assert.equal(await withCloudTimeout(Promise.resolve('เสร็จ'), 1000, 'โหลด'), 'เสร็จ');
});

test('cloudErrorTh: แปลรหัสพังเป็นภาษาไทยที่รู้ว่าต้องทำอะไรต่อ', () => {
  const cases: [unknown, RegExp][] = [
    [{ code: 'auth/popup-closed-by-user' }, /หน้าต่างล็อกอิน Google ถูกปิด/],
    [{ code: 'auth/popup-blocked' }, /บล็อกหน้าต่างล็อกอิน/],
    [{ code: 'auth/unauthorized-domain' }, /ยังไม่ได้รับอนุญาตให้ล็อกอินคลาวด์/],
    [{ code: 'permission-denied' }, /ไม่มีสิทธิ์เข้าถึงแบบร่าง/],
    [{ code: 'cloud/not-signed-in' }, /ยังไม่ได้เชื่อมบัญชี/],
    [{ code: 'cloud/email-not-verified' }, /อีเมลบัญชี Google ยังไม่ยืนยัน/],
    [{ code: 'unavailable' }, /ติดต่อไม่ได้ตอนนี้/],
    // ข้อผิดพลาด Firestore ที่ห่อเป็น JSON ใน message
    [new Error(JSON.stringify({ error: 'Missing or insufficient permissions: permission-denied' })), /ไม่มีสิทธิ์/],
    [new Error('อะไรก็ไม่รู้'), /ลองกดอีกครั้ง/]
  ];
  for (const [err, pattern] of cases) {
    assert.match(cloudErrorTh(err, 'โหลดแบบร่างจากคลาวด์'), pattern);
  }
  assert.match(
    cloudErrorTh(new CloudTimeoutError('โหลดแบบร่างจากคลาวด์', 15000), 'โหลดแบบร่างจากคลาวด์'),
    /นานเกิน 15 วินาที/
  );
});

test('stableDraftId: ชื่อกับเนื้อหาเดิมได้รหัสเดิม เปลี่ยนเนื้อหาได้รหัสใหม่', () => {
  const blueprint = { themeColor: '#e12d84', cats: [{ name: 'ร้าน', chs: [] }], roles: [] };
  assert.equal(stableDraftId('แบบร้าน', blueprint), stableDraftId('แบบร้าน', { ...blueprint }));
  assert.notEqual(stableDraftId('แบบร้าน', blueprint), stableDraftId('แบบร้าน', { ...blueprint, themeColor: '#000000' }));
  assert.notEqual(stableDraftId('แบบร้าน', blueprint), stableDraftId('แบบอื่น', blueprint));
});

test('createInFlightGuard: กดรัวระหว่างงานยังไม่จบยิงคำขอเดียว จบแล้วกดใหม่ได้', async () => {
  const guard = createInFlightGuard();
  let calls = 0;
  const work = async () => {
    calls += 1;
    await new Promise(resolve => setTimeout(resolve, 20));
    return calls;
  };
  const [a, b, c] = await Promise.all([
    guard.run('save', work),
    guard.run('save', work),
    guard.run('save', work)
  ]);
  assert.equal(calls, 1);
  assert.deepEqual([a, b, c], [1, 1, 1]);
  assert.equal(guard.isRunning('save'), false);
  assert.equal(await guard.run('save', work), 2);
  // งานพังแล้วไม่ค้างในตัวกัน กดลองใหม่ได้ทันที
  await assert.rejects(guard.run('load', async () => { throw new Error('พัง'); }));
  assert.equal(guard.isRunning('load'), false);
});
