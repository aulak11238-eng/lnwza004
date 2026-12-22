// เทสต์สิทธิ์ตอบปุ่มตัวเดียว: รุ่นใหม่แย่งสิทธิ์ ตัวซ้ำรุ่นเดียวกันถอย
// ตัวเก่าตื่นกลับมาแพ้ และเจ้าของเงียบเกินอายุแล้วตัวใหม่รับช่วงต่อ
// รัน: node --test lib/botLease.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import leasePkg from './botLease.cjs';

const { claimBotLease, readBotLease, releaseBotLease, compareVersions } = leasePkg;

function freshDb() {
  return new DatabaseSync(':memory:');
}

test('เทียบเลขรุ่น ใหม่กว่า เก่ากว่า เท่ากัน และค่าเทียบไม่ได้', () => {
  assert.equal(compareVersions('2.52.0', '2.51.9'), 1);
  assert.equal(compareVersions('2.51.0', '2.52.0'), -1);
  assert.equal(compareVersions('2.52.0', '2.52.0'), 0);
  assert.equal(compareVersions('ไม่ทราบ', '2.52.0'), 0);
});

test('ตัวแรกได้สิทธิ์ ตัวซ้ำรุ่นเดียวกันไม่ได้ และเจ้าของเดิมต่ออายุได้', () => {
  const db = freshDb();
  const t0 = 1_000_000;
  const first = claimBotLease(db, {
    instanceId: 'aaaa1111', version: '2.52.0', nowMs: t0
  });
  assert.equal(first.owner, true);
  assert.equal(first.holder.instanceId, 'aaaa1111');
  assert.equal(first.holder.epoch, 1);

  const dup = claimBotLease(db, {
    instanceId: 'bbbb2222', version: '2.52.0', nowMs: t0 + 5000
  });
  assert.equal(dup.owner, false);
  assert.equal(dup.reason, 'held-by-other');
  assert.equal(dup.holder.instanceId, 'aaaa1111');

  const renewed = claimBotLease(db, {
    instanceId: 'aaaa1111', version: '2.52.0', nowMs: t0 + 15000
  });
  assert.equal(renewed.owner, true);
  assert.equal(renewed.reason, 'renewed');
  assert.equal(renewed.holder.epoch, 1);
  assert.ok(renewed.holder.leaseUntilMs > t0 + 45000);
});

test('เผยแพร่รุ่นใหม่แย่งสิทธิ์ทันที ตัวเก่าขอคืนไม่ได้', () => {
  const db = freshDb();
  const t0 = 2_000_000;
  claimBotLease(db, { instanceId: 'old11111', version: '2.51.0', nowMs: t0 });
  const newer = claimBotLease(db, {
    instanceId: 'new22222', version: '2.52.0', nowMs: t0 + 3000
  });
  assert.equal(newer.owner, true);
  assert.equal(newer.reason, 'took-over-newer-version');
  assert.equal(newer.holder.epoch, 2);

  // ตัวเก่าต่ออายุรอบถัดไปต้องรู้ตัวว่าเสียสิทธิ์แล้ว
  const oldAgain = claimBotLease(db, {
    instanceId: 'old11111', version: '2.51.0', nowMs: t0 + 15000
  });
  assert.equal(oldAgain.owner, false);
  assert.equal(oldAgain.reason, 'held-by-newer-version');
  assert.equal(oldAgain.holder.instanceId, 'new22222');
  assert.equal(readBotLease(db).instanceId, 'new22222');
});

test('เจ้าของเงียบเกินอายุ ตัวใหม่รับช่วงต่อ และคืนสิทธิ์เองแล้วรับต่อได้ทันที', () => {
  const db = freshDb();
  const t0 = 3_000_000;
  claimBotLease(db, { instanceId: 'aaaa1111', version: '2.52.0', nowMs: t0 });
  const afterExpiry = claimBotLease(db, {
    instanceId: 'bbbb2222', version: '2.52.0', nowMs: t0 + 46000
  });
  assert.equal(afterExpiry.owner, true);
  assert.equal(afterExpiry.reason, 'claimed-expired');

  // คืนสิทธิ์ของคนอื่นไม่ได้
  assert.equal(releaseBotLease(db, 'aaaa1111'), false);
  assert.equal(readBotLease(db).instanceId, 'bbbb2222');
  // เจ้าของคืนเอง ตัวถัดไปรับต่อทันทีไม่ต้องรอหมดอายุ
  assert.equal(releaseBotLease(db, 'bbbb2222'), true);
  const next = claimBotLease(db, {
    instanceId: 'cccc3333', version: '2.52.0', nowMs: t0 + 47000
  });
  assert.equal(next.owner, true);
  assert.equal(next.holder.instanceId, 'cccc3333');
});

test('รุ่นเดียวกัน โปรเซสที่เริ่มทีหลังชัดเจนรับช่วงต่อ ตัวเก่าแย่งคืนไม่ได้', () => {
  const db = freshDb();
  const t0 = 4_000_000;
  // เครื่องเก่าเริ่มก่อน ถือสิทธิ์อยู่และยังส่งสัญญาณ
  claimBotLease(db, {
    instanceId: 'old11111', version: '2.53.0',
    processStartedAtMs: t0, nowMs: t0 + 1000
  });
  // ตัวซ้ำที่เริ่มพร้อมกันไม่แย่ง กันสลับเจ้าของไปมา
  const simultaneous = claimBotLease(db, {
    instanceId: 'dup22222', version: '2.53.0',
    processStartedAtMs: t0 + 3000, nowMs: t0 + 4000
  });
  assert.equal(simultaneous.owner, false);
  assert.equal(simultaneous.holder.instanceId, 'old11111');

  // เจ้าของเดิมยังต่ออายุอยู่ สิทธิ์ยังไม่หมดอายุ
  claimBotLease(db, {
    instanceId: 'old11111', version: '2.53.0',
    processStartedAtMs: t0, nowMs: t0 + 50000
  });
  // เผยแพร่ซ้ำรุ่นเดิม โปรเซสใหม่เริ่มหลังชัดเจน รับช่วงต่อทันที
  const redeployed = claimBotLease(db, {
    instanceId: 'new33333', version: '2.53.0',
    processStartedAtMs: t0 + 60000, nowMs: t0 + 61000
  });
  assert.equal(redeployed.owner, true);
  assert.equal(redeployed.reason, 'took-over-newer-process');
  assert.equal(redeployed.holder.instanceId, 'new33333');
  assert.equal(redeployed.holder.startedAtMs, t0 + 60000);

  // ตัวเก่าลองขอคืน เริ่มโปรเซสก่อนเจ้าของใหม่ แย่งกลับไม่ได้
  const oldAgain = claimBotLease(db, {
    instanceId: 'old11111', version: '2.53.0',
    processStartedAtMs: t0, nowMs: t0 + 70000
  });
  assert.equal(oldAgain.owner, false);
  assert.equal(oldAgain.holder.instanceId, 'new33333');
});
