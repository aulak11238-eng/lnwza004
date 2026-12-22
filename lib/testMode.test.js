// เทสต์โหมดจำลอง: นอกโหมดทำอะไรไม่ได้ ออเดอร์จำลองไม่มอบของจริง
// รัน: node --test lib/testMode.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canManageTestMode, createTestModeStore, isTestModeOn, resolveTestDataDir,
  resolveTestDbPath, TEST_MODE_PROJECT_ROOT
} from './testMode.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CAT_CARDS_CONFIG, createCatCardStore } from './catCards.js';

const GUILD = '111111111111111111';
const OTHER_GUILD = '222222222222222222';
const USER = '333333333333333333';
const ADMIN = '444444444444444444';
const NOW = Date.parse('2026-12-21T03:00:00Z'); // 10:00 เวลาไทย

const newStore = () => createTestModeStore({ dbPath: ':memory:' });

test('สิทธิ์เปิดโหมด: เจ้าของเซิร์ฟเวอร์/แอดมินเท่านั้น', () => {
  assert.equal(canManageTestMode({ isGuildOwner: true }), true);
  assert.equal(canManageTestMode({ isAdministrator: true }), true);
  assert.equal(canManageTestMode({}), false);
  assert.equal(isTestModeOn({ testMode: true }), true);
  assert.equal(isTestModeOn({ testMode: 'true' }), false);
  assert.equal(isTestModeOn(null), false);
});

test('เติมเหรียญจำลองนอกโหมดจำลองไม่ได้ ยอดไม่ขยับ', () => {
  const store = newStore();
  const off = store.grantTestCoins({ guildId: GUILD, userId: USER, amount: 500, actorId: ADMIN, testModeOn: false, nowMs: NOW });
  assert.equal(off.ok, false);
  assert.match(off.reason, /ยังไม่ได้เปิดโหมดจำลอง/);
  assert.equal(store.getTestBalance(GUILD, USER), 0);
  // ไม่ส่ง testModeOn มาเลยก็ต้องไม่ได้ (กันผู้เรียกเผลอลืมเช็ก)
  assert.equal(store.grantTestCoins({ guildId: GUILD, userId: USER, amount: 500, nowMs: NOW }).ok, false);
  assert.equal(store.getTestBalance(GUILD, USER), 0);
});

test('ในโหมดจำลองเติมได้ แยกกระเป๋าตาม guild และปิดโหมดแล้วใช้ต่อไม่ได้', () => {
  const store = newStore();
  const granted = store.grantTestCoins({ guildId: GUILD, userId: USER, amount: 500, actorId: ADMIN, testModeOn: true, nowMs: NOW });
  assert.equal(granted.ok, true);
  assert.equal(granted.balance, 500);
  // เซิร์ฟเวอร์อื่นยอดไม่ปนกัน
  assert.equal(store.getTestBalance(OTHER_GUILD, USER), 0);
  // ปิดโหมด: เปิดซอง/รับรายวันต่อไม่ได้ แต่ยอดยังเห็นอยู่
  assert.equal(store.openTestPack({ guildId: GUILD, userId: USER, testModeOn: false, nowMs: NOW }).ok, false);
  assert.equal(store.claimTestDaily({ guildId: GUILD, userId: USER, testModeOn: false, nowMs: NOW }).ok, false);
  assert.equal(store.getTestBalance(GUILD, USER), 500);
});

test('เหรียญจำลองรายวันไม่เช็กอายุบัญชี วันละครั้ง', () => {
  const store = newStore();
  const first = store.claimTestDaily({ guildId: GUILD, userId: USER, testModeOn: true, nowMs: NOW });
  assert.equal(first.ok, true);
  assert.equal(first.granted, CAT_CARDS_CONFIG.dailyCoins);
  assert.equal(store.claimTestDaily({ guildId: GUILD, userId: USER, testModeOn: true, nowMs: NOW + 3600000 }).ok, false);
  const tomorrow = store.claimTestDaily({ guildId: GUILD, userId: USER, testModeOn: true, nowMs: NOW + 86400000 });
  assert.equal(tomorrow.ok, true);
});

test('เปิดซองจำลองหักเหรียญจำลอง การ์ดไม่เข้าคอลเลกชันจริง เหรียญจริงไม่ขยับ', () => {
  const store = newStore();
  store.grantTestCoins({ guildId: GUILD, userId: USER, amount: 1000, actorId: ADMIN, testModeOn: true, nowMs: NOW });
  const pack = store.openTestPack({ guildId: GUILD, userId: USER, testModeOn: true, rng: () => 0.5, nowMs: NOW });
  assert.equal(pack.ok, true);
  assert.equal(pack.cards.length, CAT_CARDS_CONFIG.cardsPerPack);
  assert.equal(pack.savedToCollection, false);
  assert.equal(pack.balance, 1000 - CAT_CARDS_CONFIG.packCost);
  // กระเป๋าจริงใน cat store คนละใบ ไม่ถูกแตะเลย
  const real = createCatCardStore({ dbPath: ':memory:' });
  assert.equal(real.getPlayer(USER).coins, 0);
  assert.deepEqual(real.getPlayer(USER).collection, {});
});

test('ออเดอร์จำลองเดินครบวง สลิปจำลอง อนุมัติแล้วไม่มอบยศ/ของจริง', () => {
  const store = newStore();
  const created = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)',
    roleId: '555555555555555555', price: 99, testModeOn: true, nowMs: NOW
  });
  assert.equal(created.ok, true);
  assert.match(created.order.ref, /^TEST-/);
  assert.equal(created.order.status, 'awaiting_slip');
  assert.equal(created.order.delivered, false);

  const slipped = store.submitTestSlip({
    ref: created.order.ref, buyerId: USER, slipNote: 'สลิปจำลองยอด 99',
    testModeOn: true, nowMs: NOW
  });
  assert.equal(slipped.ok, true);
  assert.equal(slipped.order.status, 'slip_submitted');

  const decided = store.decideTestOrder({
    ref: created.order.ref, approve: true, actorId: ADMIN, testModeOn: true, nowMs: NOW
  });
  assert.equal(decided.ok, true);
  assert.equal(decided.order.status, 'approved_test');
  assert.equal(decided.delivered, false);
  assert.equal(decided.grantedRole, false);
  assert.equal(decided.order.delivered, false);
  // ตัดสินซ้ำไม่ได้ และบอกตรงว่าอนุมัติไปแล้ว
  const dupApprove = store.decideTestOrder({ ref: created.order.ref, approve: true, testModeOn: true, nowMs: NOW });
  assert.equal(dupApprove.ok, false);
  assert.match(dupApprove.reason, /อนุมัติสลิปจำลองไปแล้ว.*กดซ้ำไม่ได้/);
  assert.match(
    store.decideTestOrder({ ref: created.order.ref, approve: false, testModeOn: true, nowMs: NOW }).reason,
    /อนุมัติสลิปจำลองไปแล้ว.*ปฏิเสธซ้ำไม่ได้/);
});

test('ออเดอร์จำลองปฏิเสธได้ และนอกโหมดสร้าง/ส่งสลิป/ตัดสินไม่ได้', () => {
  const store = newStore();
  assert.equal(store.createTestOrder({ guildId: GUILD, buyerId: USER, itemTitle: 'x', testModeOn: false, nowMs: NOW }).ok, false);
  const created = store.createTestOrder({ guildId: GUILD, buyerId: USER, itemTitle: 'ยศใช้งาน', price: 10, testModeOn: true, nowMs: NOW });
  const ref = created.order.ref;
  // ปิดโหมดกลางทาง: ส่งสลิปต่อไม่ได้
  assert.equal(store.submitTestSlip({ ref, buyerId: USER, testModeOn: false, nowMs: NOW }).ok, false);
  // คนอื่นส่งสลิปแทนไม่ได้
  assert.equal(store.submitTestSlip({ ref, buyerId: ADMIN, testModeOn: true, nowMs: NOW }).ok, false);
  assert.equal(store.submitTestSlip({ ref, buyerId: USER, testModeOn: true, nowMs: NOW }).ok, true);
  assert.equal(store.decideTestOrder({ ref, approve: false, testModeOn: false, nowMs: NOW }).ok, false);
  const rejected = store.decideTestOrder({ ref, approve: false, actorId: ADMIN, testModeOn: true, nowMs: NOW });
  assert.equal(rejected.ok, true);
  assert.equal(rejected.order.status, 'rejected_test');
  assert.equal(rejected.delivered, false);
  assert.match(
    store.decideTestOrder({ ref, approve: false, actorId: ADMIN, testModeOn: true, nowMs: NOW }).reason,
    /ปฏิเสธสลิปจำลองไปแล้ว.*กดซ้ำไม่ได้/);
  assert.match(
    store.decideTestOrder({ ref, approve: true, actorId: ADMIN, testModeOn: true, nowMs: NOW }).reason,
    /ปฏิเสธสลิปจำลองไปแล้ว.*อนุมัติซ้ำไม่ได้/);
});

test('กดสร้างออเดอร์จำลองซ้ำได้ใบเดิม ไม่ว่า interaction เดิมหรือกดรัว', () => {
  const store = newStore();
  const first = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)', price: 99,
    testModeOn: true, nowMs: NOW, idempotencyKey: 'interaction:111'
  });
  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  // interaction เดิมถูกส่งซ้ำ (บอทรับพร้อมกันสองทาง) คืนใบเดิม
  const sameInteraction = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)', price: 99,
    testModeOn: true, nowMs: NOW + 1000, idempotencyKey: 'interaction:111'
  });
  assert.equal(sameInteraction.duplicate, true);
  assert.equal(sameInteraction.order.ref, first.order.ref);
  // กดปุ่มรัวเป็น interaction ใหม่แต่ใบเดิมยังรอสลิปอยู่ ก็ใช้ใบเดิม
  const doubleClick = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)', price: 99,
    testModeOn: true, nowMs: NOW + 2000, idempotencyKey: 'interaction:222'
  });
  assert.equal(doubleClick.duplicate, true);
  assert.equal(doubleClick.order.ref, first.order.ref);
  // ยกเลิกใบเดิมแล้วสร้างใหม่ได้ทันที ไม่ติดตัวกันซ้ำ
  assert.equal(store.cancelTestOrder({ ref: first.order.ref, actorId: USER, testModeOn: true, nowMs: NOW + 3000 }).ok, true);
  const fresh = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)', price: 99,
    testModeOn: true, nowMs: NOW + 4000, idempotencyKey: 'interaction:333'
  });
  assert.equal(fresh.duplicate, false);
  assert.notEqual(fresh.order.ref, first.order.ref);
  // ส่งสลิปและตัดสินซ้ำไม่ได้ สถานะไม่ขยับรอบสอง
  assert.equal(store.submitTestSlip({ ref: fresh.order.ref, buyerId: USER, testModeOn: true, nowMs: NOW + 5000 }).ok, true);
  assert.equal(store.submitTestSlip({ ref: fresh.order.ref, buyerId: USER, testModeOn: true, nowMs: NOW + 6000 }).ok, false);
  assert.equal(store.decideTestOrder({ ref: fresh.order.ref, approve: true, actorId: ADMIN, testModeOn: true, nowMs: NOW + 7000 }).ok, true);
  assert.equal(store.decideTestOrder({ ref: fresh.order.ref, approve: false, actorId: ADMIN, testModeOn: true, nowMs: NOW + 8000 }).ok, false);
  assert.equal(store.getTestOrder(fresh.order.ref).status, 'approved_test');
});

test('ลองซื้อยศ: กระเป๋าเครดิตเป็นศูนย์ก็ซื้อได้ หักครั้งเดียว กดรัวไม่หักซ้ำ', () => {
  const store = newStore();
  assert.equal(store.getTestBalance(GUILD, USER), 0);
  const first = store.buyTestRole({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)',
    roleId: '555555555555555555', price: 99, testModeOn: true, nowMs: NOW
  });
  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  assert.equal(first.cost, 99);
  assert.equal(first.credited, 99); // เติมเครดิตจำลองให้พอดีก่อนหัก
  assert.equal(first.balance, 0);
  assert.equal(first.order.status, 'delivered_test');
  assert.equal(first.grantedRole, false);
  assert.equal(first.realMoneyMoved, false);
  // กดรัวติดกันหลายครั้ง ได้ใบเดิม ยอดไม่ขยับ
  for (let i = 1; i <= 5; i += 1) {
    const again = store.buyTestRole({
      guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)',
      roleId: '555555555555555555', price: 99, testModeOn: true, nowMs: NOW + i * 1000
    });
    assert.equal(again.duplicate, true);
    assert.equal(again.order.ref, first.order.ref);
    assert.equal(again.balance, 0);
  }
  assert.equal(store.getTestBalance(GUILD, USER), 0);
});

test('ลองซื้อยศ: ไม่มีรายการยศ ราคาศูนย์ ใช้ยศจำลอง 100 เครดิต รอบใหม่หักอีกรอบ', () => {
  const store = newStore();
  const first = store.buyTestRole({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศจำลอง',
    price: 0, testModeOn: true, nowMs: NOW
  });
  assert.equal(first.ok, true);
  assert.equal(first.cost, 100);
  assert.equal(first.balance, 0);
  // ปุ่มรอบใหม่ตั้งใจเริ่มรอบใหม่ หักอีกรอบด้วยใบใหม่
  const nextRound = store.buyTestRole({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศจำลอง',
    price: 0, testModeOn: true, nowMs: NOW + 2000, roundKey: 'round-2'
  });
  assert.equal(nextRound.duplicate, false);
  assert.notEqual(nextRound.order.ref, first.order.ref);
  assert.equal(nextRound.balance, 0);
  // รอบเดิมส่งซ้ำ คืนใบเดิมไม่หักซ้ำ
  const sameRound = store.buyTestRole({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศจำลอง',
    price: 0, testModeOn: true, nowMs: NOW + 3000, roundKey: 'round-2'
  });
  assert.equal(sameRound.duplicate, true);
  assert.equal(sameRound.order.ref, nextRound.order.ref);
});

test('ลองซื้อยศนอกโหมดจำลองไม่ได้ เครดิตไม่ขยับ', () => {
  const store = newStore();
  const out = store.buyTestRole({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)',
    price: 99, testModeOn: false, nowMs: NOW
  });
  assert.equal(out.ok, false);
  assert.equal(store.getTestBalance(GUILD, USER), 0);
});


test('โฟลเดอร์ข้อมูลออเดอร์จำลอง: เส้นทางสัมพัทธ์ยึดรากโปรเจกต์ ไม่ยึด cwd', () => {
  const root = path.join(path.sep, 'srv', 'meovvverse');
  const fallback = path.join(root, 'bot', 'XM_DATA');
  // ค่าสัมพัทธ์ต้องได้โฟลเดอร์เดียวกันไม่ว่าโปรเซสเริ่มจากโฟลเดอร์ไหน
  // เดิมตีความตาม cwd บอทที่ fork ด้วย cwd = bot/ กับตัวที่เริ่มจากราก
  // โปรเจกต์เลยเปิด cat_cards.db คนละไฟล์ ออเดอร์ซ้ำและหาใบไม่พบ
  assert.equal(
    resolveTestDataDir({ configured: 'data', baseDir: root, fallbackDir: fallback }),
    path.join(root, 'data'));
  assert.equal(
    resolveTestDataDir({ configured: 'bot/XM_DATA', baseDir: root, fallbackDir: fallback }),
    path.join(root, 'bot', 'XM_DATA'));
  assert.equal(
    resolveTestDataDir({ configured: '', baseDir: root, fallbackDir: fallback }),
    fallback);
  assert.equal(
    resolveTestDataDir({ configured: path.join(path.sep, 'var', 'meovv'), baseDir: root, fallbackDir: fallback }),
    path.join(path.sep, 'var', 'meovv'));
});

test('กดสร้างข้ามสายติดกันได้ใบเดิม แม้ชื่อสินค้า/ราคาต่างกันและส่งสลิปไปแล้ว', () => {
  const store = newStore();
  // ปุ่มสาธารณะหยิบรายการยศแรก ร้านในแชทหยิบสินค้าแรกในแคตตาล็อก
  const first = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)', price: 99,
    testModeOn: true, nowMs: NOW, idempotencyKey: 'interaction:public-1'
  });
  const crossLine = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'สินค้าจำลอง', price: 0,
    testModeOn: true, nowMs: NOW + 1000, idempotencyKey: 'interaction:ephemeral-1'
  });
  assert.equal(crossLine.duplicate, true);
  assert.equal(crossLine.order.ref, first.order.ref);
  // ส่งสลิปแล้วกดสร้างซ้ำก็ยังใบเดิม ไม่เกิดใบที่สองระหว่างรอตัดสิน
  assert.equal(store.submitTestSlip({
    ref: first.order.ref, buyerId: USER, testModeOn: true, nowMs: NOW + 2000
  }).ok, true);
  const afterSlip = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)', price: 99,
    testModeOn: true, nowMs: NOW + 3000, idempotencyKey: 'interaction:public-2'
  });
  assert.equal(afterSlip.duplicate, true);
  assert.equal(afterSlip.order.ref, first.order.ref);
  assert.equal(afterSlip.order.status, 'slip_submitted');
  // ปฏิเสธแล้วสร้างใบใหม่ได้ทันที
  assert.equal(store.decideTestOrder({
    ref: first.order.ref, approve: false, actorId: ADMIN, testModeOn: true, nowMs: NOW + 4000
  }).ok, true);
  const fresh = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)', price: 99,
    testModeOn: true, nowMs: NOW + 5000, idempotencyKey: 'interaction:public-3'
  });
  assert.equal(fresh.duplicate, false);
  assert.notEqual(fresh.order.ref, first.order.ref);
});

test('ใบจำลองยังเปิดอยู่ กดสร้างอีกครั้งหลังผ่านไปนานก็ใบเดิม ไม่เกิดข้อความใบที่สอง', () => {
  const store = newStore();
  const first = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)', price: 99,
    testModeOn: true, nowMs: NOW, idempotencyKey: 'interaction:late-1'
  });
  // เดิมกันซ้ำแค่หกสิบวินาที กดอีกครั้งหลังจากนั้นได้ใบใหม่ทั้งที่ใบเดิม
  // ยังรอสลิปอยู่ ข้อความในห้องหน้าร้านเลยซ้ำหลายใบ
  const later = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)', price: 99,
    testModeOn: true, nowMs: NOW + 10 * 60 * 1000, idempotencyKey: 'interaction:late-2'
  });
  assert.equal(later.duplicate, true);
  assert.equal(later.order.ref, first.order.ref);
  // ส่งสลิปแล้วทิ้งไว้นาน กดสร้างซ้ำระหว่างรอตัดสินก็ยังใบเดิม
  assert.equal(store.submitTestSlip({
    ref: first.order.ref, buyerId: USER, testModeOn: true, nowMs: NOW + 11 * 60 * 1000
  }).ok, true);
  const afterSlip = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'สินค้าจำลอง', price: 0,
    testModeOn: true, nowMs: NOW + 30 * 60 * 1000, idempotencyKey: 'interaction:late-3'
  });
  assert.equal(afterSlip.duplicate, true);
  assert.equal(afterSlip.order.ref, first.order.ref);
  // ค้างจนหมดอายุแล้วสร้างใบใหม่ได้ ใบเดิมปิดเป็นหมดอายุ ไม่ค้างเปิดซ้อน
  const fresh = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)', price: 99,
    testModeOn: true, nowMs: NOW + 3 * 60 * 60 * 1000, idempotencyKey: 'interaction:late-4'
  });
  assert.equal(fresh.duplicate, false);
  assert.notEqual(fresh.order.ref, first.order.ref);
  assert.equal(store.getTestOrder(first.order.ref).status, 'expired_test');
});

test('ตัดสิน/ยกเลิกซ้ำหลังอีกทางปิดใบไปแล้ว คืนสถานะจริงแนบมาด้วย ไม่ใช่ไม่พบออเดอร์', () => {
  const store = newStore();
  const created = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)', price: 99,
    testModeOn: true, nowMs: NOW
  });
  const ref = created.order.ref;
  store.submitTestSlip({ ref, buyerId: USER, testModeOn: true, nowMs: NOW + 1000 });
  assert.equal(store.decideTestOrder({
    ref, approve: true, actorId: ADMIN, testModeOn: true, nowMs: NOW + 2000
  }).ok, true);
  // ปุ่มเฉพาะตัวกดอนุมัติ/ปฏิเสธ/ยกเลิกซ้ำ ต้องเห็นสถานะอนุมัติแล้วตรงสาธารณะ
  for (const out of [
    store.decideTestOrder({ ref, approve: true, actorId: ADMIN, testModeOn: true, nowMs: NOW + 3000 }),
    store.decideTestOrder({ ref, approve: false, actorId: ADMIN, testModeOn: true, nowMs: NOW + 3000 }),
    store.cancelTestOrder({ ref, actorId: USER, testModeOn: true, nowMs: NOW + 3000 }),
    store.submitTestSlip({ ref, buyerId: USER, testModeOn: true, nowMs: NOW + 3000 })
  ]) {
    assert.equal(out.ok, false);
    assert.equal(out.order?.ref, ref);
    assert.equal(out.order?.status, 'approved_test');
    assert.doesNotMatch(out.reason, /ไม่พบออเดอร์/);
  }
});

test('จองโพสต์ข้อความสาธารณะในฐานข้อมูล: จองได้ทางเดียว อีกทางรอแก้ใบเดิม', () => {
  const store = newStore();
  const created = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (จำลอง)', price: 99,
    testModeOn: true, nowMs: NOW
  });
  const ref = created.order.ref;
  const channel = '555555555555555555';
  const message = '700000000000000001';
  const claimA = `claim:${NOW}:aaaaaa`;
  const claimB = `claim:${NOW}:bbbbbb`;
  assert.equal(store.claimTestOrderPublicMessage(ref, channel, claimA, { nowMs: NOW }).ok, true);
  const blocked = store.claimTestOrderPublicMessage(ref, channel, claimB, { nowMs: NOW + 1000 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.pending, true);
  // เฉพาะเจ้าของเครื่องหมายจองที่บันทึกเลขข้อความจริงได้
  assert.equal(store.finishTestOrderPublicMessage(ref, claimB, channel, message, NOW + 2000).ok, false);
  assert.equal(store.finishTestOrderPublicMessage(ref, claimA, channel, message, NOW + 2000).ok, true);
  assert.equal(store.getTestOrder(ref).publicMessageId, message);
  // มีข้อความจริงแล้วห้ามจองหรือเขียนทับเป็นใบอื่น
  assert.equal(store.claimTestOrderPublicMessage(ref, channel, claimB, { nowMs: NOW + 3000 }).ok, false);
  assert.equal(store.setTestOrderPublicMessage(ref, channel, '700000000000000002', NOW + 3000).ok, false);
  assert.equal(store.getTestOrder(ref).publicMessageId, message);
  // ข้อความเดิมหายจากห้องจริง จองแทนเลขเดิมได้ แต่แทนเลขอื่นไม่ได้
  assert.equal(store.claimTestOrderPublicMessage(ref, channel, claimB, {
    replaceMessageId: '700000000000000099', nowMs: NOW + 4000
  }).ok, false);
  assert.equal(store.claimTestOrderPublicMessage(ref, channel, claimB, {
    replaceMessageId: message, nowMs: NOW + 4000
  }).ok, true);
  // โพสต์พลาดคืนเครื่องหมายจองได้ รอบถัดไปจองใหม่ทันที
  assert.equal(store.releaseTestOrderPublicMessage(ref, claimB, NOW + 5000).ok, true);
  assert.equal(store.claimTestOrderPublicMessage(ref, channel, claimA, { nowMs: NOW + 6000 }).ok, true);
});

test('ตัวสร้างยึดรากโปรเจกต์เอง เส้นทางสัมพัทธ์เปิดไฟล์เดียวกันทุกโฟลเดอร์ทำงาน', () => {
  assert.equal(
    resolveTestDbPath('bot/XM_DATA/cat_cards.db'),
    path.join(TEST_MODE_PROJECT_ROOT, 'bot', 'XM_DATA', 'cat_cards.db'));
  assert.equal(resolveTestDbPath(':memory:'), ':memory:');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-testmode-rel-'));
  const otherCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-testmode-cwd-'));
  const dbFile = path.join(dir, 'cat_cards.db');
  const relative = path.relative(TEST_MODE_PROJECT_ROOT, dbFile);
  const before = process.cwd();
  try {
    process.chdir(otherCwd);
    const store = createTestModeStore({ dbPath: relative });
    assert.equal(store.dbPath, dbFile, 'ต้องไม่ตีความเส้นทางสัมพัทธ์ตามโฟลเดอร์ทำงาน');
    const created = store.createTestOrder({
      guildId: GUILD, buyerId: USER, itemTitle: 'ยศใช้งาน', price: 10,
      testModeOn: true, nowMs: NOW, idempotencyKey: 'interaction:relative-1'
    });
    assert.equal(created.ok, true);
    assert.equal(fs.existsSync(dbFile), true);
  } finally {
    process.chdir(before);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(otherCwd, { recursive: true, force: true });
  }
});

test('ฐานเดิมมีคีย์กันซ้ำซ้ำกัน เปิดได้ ล้างคีย์ใบหลัง เก็บใบแรกและออเดอร์ครบ', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-testmode-dupkey-'));
  const dbFile = path.join(dir, 'cat_cards.db');
  try {
    const old = new DatabaseSync(dbFile);
    old.exec(`
      CREATE TABLE test_orders (
        ref TEXT PRIMARY KEY, guild_id TEXT NOT NULL, buyer_id TEXT NOT NULL,
        item_title TEXT NOT NULL, role_id TEXT NOT NULL DEFAULT '',
        price REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'awaiting_slip'
          CHECK (status IN ('awaiting_slip', 'slip_submitted', 'approved_test', 'rejected_test', 'cancelled_test', 'delivered_test', 'expired_test')),
        slip_note TEXT NOT NULL DEFAULT '', decided_by TEXT NOT NULL DEFAULT '',
        public_channel_id TEXT NOT NULL DEFAULT '',
        public_message_id TEXT NOT NULL DEFAULT '',
        delivered_note TEXT NOT NULL DEFAULT '', expires_at TEXT NOT NULL DEFAULT '',
        idempotency_key TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      INSERT INTO test_orders (ref, guild_id, buyer_id, item_title, price, idempotency_key, created_at, updated_at) VALUES
        ('TEST-FIRST1', '${GUILD}', '${USER}', 'ใบแรก', 10, 'interaction:same', '2026-12-21T00:00:00Z', '2026-12-21T00:00:00Z'),
        ('TEST-SECOND', '${GUILD}', '${USER}', 'ใบหลัง', 10, 'interaction:same', '2026-12-21T00:01:00Z', '2026-12-21T00:01:00Z'),
        ('TEST-THIRD1', '${GUILD}', '${USER}', 'ใบที่สาม', 10, 'interaction:same', '2026-12-21T00:02:00Z', '2026-12-21T00:02:00Z');
    `);
    old.close();

    // เดิมสร้างดัชนีเฉพาะทับคีย์ซ้ำพังทุกครั้งที่เปิด แผงจำลองเลยใช้ไม่ได้
    const store = createTestModeStore({ dbPath: dbFile });
    assert.equal(store.getTestOrder('TEST-FIRST1').itemTitle, 'ใบแรก');
    assert.equal(store.getTestOrder('TEST-SECOND').itemTitle, 'ใบหลัง', 'ออเดอร์ใบหลังต้องไม่ถูกลบ');
    assert.equal(store.getTestOrder('TEST-THIRD1').itemTitle, 'ใบที่สาม');
    const again = store.createTestOrder({
      guildId: GUILD, buyerId: USER, itemTitle: 'ใบแรก', price: 10,
      testModeOn: true, nowMs: NOW, idempotencyKey: 'interaction:same'
    });
    assert.equal(again.duplicate, true);
    assert.equal(again.order.ref, 'TEST-FIRST1', 'คีย์เดิมต้องคืนใบแรกสุด');
    // เปิดซ้ำอีกครั้งก็ต้องไม่พัง
    const reopened = createTestModeStore({ dbPath: dbFile });
    assert.equal(reopened.getTestOrder('TEST-FIRST1').ref, 'TEST-FIRST1');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ส่งสลิป ตัดสิน ยกเลิกข้ามเซิร์ฟไม่ได้ และไม่โชว์ใบของเซิร์ฟอื่น', () => {
  const store = newStore();
  const created = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศใช้งาน', price: 10,
    testModeOn: true, nowMs: NOW
  });
  const ref = created.order.ref;
  for (const out of [
    store.submitTestSlip({ ref, guildId: OTHER_GUILD, buyerId: USER, testModeOn: true, nowMs: NOW }),
    store.decideTestOrder({ ref, guildId: OTHER_GUILD, approve: true, actorId: ADMIN, testModeOn: true, nowMs: NOW }),
    store.cancelTestOrder({ ref, guildId: OTHER_GUILD, actorId: USER, testModeOn: true, nowMs: NOW })
  ]) {
    assert.equal(out.ok, false);
    assert.match(out.reason, /ไม่ได้อยู่ในเซิร์ฟเวอร์นี้/);
    assert.equal(out.order, undefined, 'ห้ามแนบใบของเซิร์ฟอื่นกลับไปโชว์');
  }
  assert.equal(store.getTestOrder(ref).status, 'awaiting_slip', 'สถานะต้องไม่ขยับ');
  // เซิร์ฟเจ้าของใบทำได้ตามปกติ
  assert.equal(store.submitTestSlip({
    ref, guildId: GUILD, buyerId: USER, testModeOn: true, nowMs: NOW
  }).ok, true);
  assert.equal(store.decideTestOrder({
    ref, guildId: OTHER_GUILD, approve: true, actorId: ADMIN, testModeOn: true, nowMs: NOW
  }).ok, false);
  assert.equal(store.decideTestOrder({
    ref, guildId: GUILD, approve: true, actorId: ADMIN, testModeOn: true, nowMs: NOW
  }).ok, true);
});

test('ยกเลิกแข่งส่งสลิป: ส่งสลิปก่อนแล้วยกเลิกได้ ข้อความสลิปไม่หาย แพ้แข่งตอบสถานะจริง', () => {
  const store = newStore();
  const created = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศใช้งาน', price: 10,
    testModeOn: true, nowMs: NOW
  });
  const ref = created.order.ref;
  assert.equal(store.submitTestSlip({
    ref, guildId: GUILD, buyerId: USER, slipNote: 'สลิปจำลองใบนี้',
    testModeOn: true, nowMs: NOW + 1000
  }).ok, true);
  const cancelled = store.cancelTestOrder({
    ref, guildId: GUILD, actorId: USER, testModeOn: true, nowMs: NOW + 2000
  });
  assert.equal(cancelled.ok, true, 'ใบที่ส่งสลิปแล้วยังยกเลิกได้ ไม่ใช่ปิดไปแล้ว');
  assert.equal(cancelled.order.status, 'cancelled_test');
  assert.equal(cancelled.order.slipNote, 'สลิปจำลองใบนี้');
  // อีกทางส่งสลิป/ตัดสินตามหลัง ต้องเห็นสถานะยกเลิกจริง
  for (const out of [
    store.submitTestSlip({ ref, guildId: GUILD, buyerId: USER, testModeOn: true, nowMs: NOW + 3000 }),
    store.decideTestOrder({ ref, guildId: GUILD, approve: true, actorId: ADMIN, testModeOn: true, nowMs: NOW + 3000 }),
    store.cancelTestOrder({ ref, guildId: GUILD, actorId: USER, testModeOn: true, nowMs: NOW + 3000 })
  ]) {
    assert.equal(out.ok, false);
    assert.equal(out.order?.status, 'cancelled_test');
    assert.match(out.reason, /ยกเลิกแล้ว/);
  }
});

test('เขียนเลขข้อความสาธารณะแบบมีเงื่อนไขค่าเดิม ทางที่มาทีหลังเขียนทับไม่ได้', () => {
  const store = newStore();
  const created = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศใช้งาน', price: 10,
    testModeOn: true, nowMs: NOW
  });
  const ref = created.order.ref;
  const channel = '555555555555555555';
  // สองทางอ่านค่าว่างพร้อมกัน ทางแรกเขียนได้ ทางหลังที่ถือค่าเดิมว่างต้องแพ้
  assert.equal(store.setTestOrderPublicMessage(
    ref, channel, '700000000000000001', NOW, '').ok, true);
  const loser = store.setTestOrderPublicMessage(
    ref, channel, '700000000000000002', NOW + 1000, '');
  assert.equal(loser.ok, false);
  assert.equal(loser.order.publicMessageId, '700000000000000001');
  assert.equal(store.getTestOrder(ref).publicMessageId, '700000000000000001');
});

test('กดครั้งเดียวบอทสองเครื่องฐานคนละไฟล์ ได้เลขใบเดียวกัน', () => {
  const first = newStore();
  const second = newStore();
  const input = {
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศใช้งาน', price: 59,
    testModeOn: true, nowMs: NOW, idempotencyKey: 'interaction:999999999999999999'
  };
  const a = first.createTestOrder(input);
  const b = second.createTestOrder(input);
  assert.equal(a.order.ref, b.order.ref);
  assert.match(a.order.ref, /^TEST-[A-F0-9]{6}$/);
});

test('รับใบจากข้อความสาธารณะเข้าฐานเครื่องนี้ แล้วเดินขั้นต่อได้', () => {
  const store = newStore();
  const adopted = store.adoptTestOrder({
    ref: 'TEST-ABC123', guildId: GUILD, buyerId: USER,
    itemTitle: 'ยศพิเศษ (จำลอง)', price: 99, status: 'slip_submitted',
    publicChannelId: '555555555555555555', publicMessageId: '666666666666666666',
    nowMs: NOW
  });
  assert.equal(adopted.status, 'slip_submitted');
  const decided = store.decideTestOrder({
    ref: 'TEST-ABC123', guildId: GUILD, approve: true,
    actorId: ADMIN, testModeOn: true, nowMs: NOW + 1000
  });
  assert.equal(decided.ok, true);
  assert.equal(decided.order.status, 'approved_test');
});

// ตัวกวาดใบซ้ำในห้องหน้าร้านต้องอ่านสถานะจริงทุกใบของเซิร์ฟ และย้าย
// เลขข้อความหลักไปใบที่เก็บไว้จริงก่อนลบใบซ้ำ ไม่งั้นรอบซิงก์หน้าไปแก้
// ใบที่หายไปแล้วโพสต์ใบใหม่ซ้อนกลับมา
test('กวาดใบซ้ำ: อ่านออเดอร์ทั้งเซิร์ฟและย้ายเลขข้อความหลักแบบมีเงื่อนไขค่าเดิม', () => {
  const store = newStore();
  const created = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศจำลอง', price: 10,
    testModeOn: true, nowMs: NOW, idempotencyKey: 'interaction:sweep-1'
  });
  const ref = created.order.ref;
  const duplicateId = '700000000000000002';
  const keeperId = '700000000000000001';
  assert.equal(store.setTestOrderPublicMessage(
    ref, '555555555555555555', duplicateId).ok, true);
  const listed = store.listTestOrdersForGuild(GUILD);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].publicMessageId, duplicateId);
  assert.deepEqual(store.listTestOrdersForGuild(OTHER_GUILD), []);

  // ค่าเดิมไม่ตรงที่ตัวกวาดเห็น การย้ายต้องแพ้ ไม่เขียนทับใบหลักของอีกทาง
  const stale = store.repointTestOrderPublicMessage(
    ref, '555555555555555555', keeperId, { expectedMessageId: '700000000000000009' });
  assert.equal(stale.ok, false);
  assert.equal(store.getTestOrder(ref).publicMessageId, duplicateId);

  const moved = store.repointTestOrderPublicMessage(
    ref, '555555555555555555', keeperId, { expectedMessageId: duplicateId });
  assert.equal(moved.ok, true);
  assert.equal(store.getTestOrder(ref).publicMessageId, keeperId);
  // ย้ายซ้ำไปใบเดิมถือว่าสำเร็จ ตัวกวาดเรียกซ้ำได้ไม่พัง
  assert.equal(store.repointTestOrderPublicMessage(
    ref, '555555555555555555', keeperId, { expectedMessageId: duplicateId }).ok, true);
});
