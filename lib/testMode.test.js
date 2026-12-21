// เทสต์โหมดทดสอบ: นอกโหมดทำอะไรไม่ได้ ออเดอร์ทดสอบไม่มอบของจริง
// รัน: node --test lib/testMode.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canManageTestMode, createTestModeStore, isTestModeOn
} from './testMode.js';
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

test('เติมเหรียญทดสอบนอกโหมดทดสอบไม่ได้ ยอดไม่ขยับ', () => {
  const store = newStore();
  const off = store.grantTestCoins({ guildId: GUILD, userId: USER, amount: 500, actorId: ADMIN, testModeOn: false, nowMs: NOW });
  assert.equal(off.ok, false);
  assert.match(off.reason, /ยังไม่ได้เปิดโหมดทดสอบ/);
  assert.equal(store.getTestBalance(GUILD, USER), 0);
  // ไม่ส่ง testModeOn มาเลยก็ต้องไม่ได้ (กันผู้เรียกเผลอลืมเช็ก)
  assert.equal(store.grantTestCoins({ guildId: GUILD, userId: USER, amount: 500, nowMs: NOW }).ok, false);
  assert.equal(store.getTestBalance(GUILD, USER), 0);
});

test('ในโหมดทดสอบเติมได้ แยกกระเป๋าตาม guild และปิดโหมดแล้วใช้ต่อไม่ได้', () => {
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

test('เหรียญทดสอบรายวันไม่เช็กอายุบัญชี วันละครั้ง', () => {
  const store = newStore();
  const first = store.claimTestDaily({ guildId: GUILD, userId: USER, testModeOn: true, nowMs: NOW });
  assert.equal(first.ok, true);
  assert.equal(first.granted, CAT_CARDS_CONFIG.dailyCoins);
  assert.equal(store.claimTestDaily({ guildId: GUILD, userId: USER, testModeOn: true, nowMs: NOW + 3600000 }).ok, false);
  const tomorrow = store.claimTestDaily({ guildId: GUILD, userId: USER, testModeOn: true, nowMs: NOW + 86400000 });
  assert.equal(tomorrow.ok, true);
});

test('เปิดซองทดสอบหักเหรียญทดสอบ การ์ดไม่เข้าคอลเลกชันจริง เหรียญจริงไม่ขยับ', () => {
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

test('ออเดอร์ทดสอบเดินครบวง สลิปจำลอง อนุมัติแล้วไม่มอบยศ/ของจริง', () => {
  const store = newStore();
  const created = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (ทดสอบ)',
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
  // ตัดสินซ้ำไม่ได้
  assert.equal(store.decideTestOrder({ ref: created.order.ref, approve: true, testModeOn: true, nowMs: NOW }).ok, false);
});

test('ออเดอร์ทดสอบปฏิเสธได้ และนอกโหมดสร้าง/ส่งสลิป/ตัดสินไม่ได้', () => {
  const store = newStore();
  assert.equal(store.createTestOrder({ guildId: GUILD, buyerId: USER, itemTitle: 'x', testModeOn: false, nowMs: NOW }).ok, false);
  const created = store.createTestOrder({ guildId: GUILD, buyerId: USER, itemTitle: 'ยศทดสอบ', price: 10, testModeOn: true, nowMs: NOW });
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
});

test('กดสร้างออเดอร์ทดสอบซ้ำได้ใบเดิม ไม่ว่า interaction เดิมหรือกดรัว', () => {
  const store = newStore();
  const first = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (ทดสอบ)', price: 99,
    testModeOn: true, nowMs: NOW, idempotencyKey: 'interaction:111'
  });
  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  // interaction เดิมถูกส่งซ้ำ (บอทรับพร้อมกันสองทาง) คืนใบเดิม
  const sameInteraction = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (ทดสอบ)', price: 99,
    testModeOn: true, nowMs: NOW + 1000, idempotencyKey: 'interaction:111'
  });
  assert.equal(sameInteraction.duplicate, true);
  assert.equal(sameInteraction.order.ref, first.order.ref);
  // กดปุ่มรัวเป็น interaction ใหม่แต่ใบเดิมยังรอสลิปอยู่ ก็ใช้ใบเดิม
  const doubleClick = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (ทดสอบ)', price: 99,
    testModeOn: true, nowMs: NOW + 2000, idempotencyKey: 'interaction:222'
  });
  assert.equal(doubleClick.duplicate, true);
  assert.equal(doubleClick.order.ref, first.order.ref);
  // ยกเลิกใบเดิมแล้วสร้างใหม่ได้ทันที ไม่ติดตัวกันซ้ำ
  assert.equal(store.cancelTestOrder({ ref: first.order.ref, actorId: USER, testModeOn: true, nowMs: NOW + 3000 }).ok, true);
  const fresh = store.createTestOrder({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (ทดสอบ)', price: 99,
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

test('ทดสอบซื้อยศ: กระเป๋าเครดิตเป็นศูนย์ก็ซื้อได้ หักครั้งเดียว กดรัวไม่หักซ้ำ', () => {
  const store = newStore();
  assert.equal(store.getTestBalance(GUILD, USER), 0);
  const first = store.buyTestRole({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (ทดสอบ)',
    roleId: '555555555555555555', price: 99, testModeOn: true, nowMs: NOW
  });
  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  assert.equal(first.cost, 99);
  assert.equal(first.credited, 99); // เติมเครดิตทดสอบให้พอดีก่อนหัก
  assert.equal(first.balance, 0);
  assert.equal(first.order.status, 'delivered_test');
  assert.equal(first.grantedRole, false);
  assert.equal(first.realMoneyMoved, false);
  // กดรัวติดกันหลายครั้ง ได้ใบเดิม ยอดไม่ขยับ
  for (let i = 1; i <= 5; i += 1) {
    const again = store.buyTestRole({
      guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (ทดสอบ)',
      roleId: '555555555555555555', price: 99, testModeOn: true, nowMs: NOW + i * 1000
    });
    assert.equal(again.duplicate, true);
    assert.equal(again.order.ref, first.order.ref);
    assert.equal(again.balance, 0);
  }
  assert.equal(store.getTestBalance(GUILD, USER), 0);
});

test('ทดสอบซื้อยศ: ไม่มีรายการยศ ราคาศูนย์ ใช้ยศจำลอง 100 เครดิต รอบใหม่หักอีกรอบ', () => {
  const store = newStore();
  const first = store.buyTestRole({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศทดสอบ (จำลอง)',
    price: 0, testModeOn: true, nowMs: NOW
  });
  assert.equal(first.ok, true);
  assert.equal(first.cost, 100);
  assert.equal(first.balance, 0);
  // ปุ่มรอบใหม่ตั้งใจเริ่มรอบใหม่ หักอีกรอบด้วยใบใหม่
  const nextRound = store.buyTestRole({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศทดสอบ (จำลอง)',
    price: 0, testModeOn: true, nowMs: NOW + 2000, roundKey: 'round-2'
  });
  assert.equal(nextRound.duplicate, false);
  assert.notEqual(nextRound.order.ref, first.order.ref);
  assert.equal(nextRound.balance, 0);
  // รอบเดิมส่งซ้ำ คืนใบเดิมไม่หักซ้ำ
  const sameRound = store.buyTestRole({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศทดสอบ (จำลอง)',
    price: 0, testModeOn: true, nowMs: NOW + 3000, roundKey: 'round-2'
  });
  assert.equal(sameRound.duplicate, true);
  assert.equal(sameRound.order.ref, nextRound.order.ref);
});

test('ทดสอบซื้อยศนอกโหมดทดสอบไม่ได้ เครดิตไม่ขยับ', () => {
  const store = newStore();
  const out = store.buyTestRole({
    guildId: GUILD, buyerId: USER, itemTitle: 'ยศ VIP (ทดสอบ)',
    price: 99, testModeOn: false, nowMs: NOW
  });
  assert.equal(out.ok, false);
  assert.equal(store.getTestBalance(GUILD, USER), 0);
});
