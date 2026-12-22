// สายเงินจำลอง: สลิปจำลองครบวง ออเดอร์ค้างหมดอายุคืนของ/สิทธิ์
// คูปองจำลองหน้าแรกปิดหลังใช้งาน และไม่เผาก่อนจ่าย
// จำลองในโฟลเดอร์ชั่วคราวล้วน ไม่แตะเงิน/ข้อมูลจริง
// รัน: node --test lib/testMoneyLoop.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createStoreManager } from './store.js';
import { createTestModeStore, TEST_ORDER_TTL_MS } from './testMode.js';
import { summarizeCouponForShop, validateCouponInput } from './coupons.js';
import { buildSimulatedSlipRef, isSimulatedSlipRef, verifySlipViaApi, verifyThaiSlipQr } from './payments.js';
import { createOrderFinalizer } from './orderFinalize.js';

function makeTempStore() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-test-money-'));
  const botDir = path.join(rootDir, 'bot');
  fs.mkdirSync(botDir, { recursive: true });
  return { rootDir, store: createStoreManager(rootDir, botDir) };
}

function seed(store) {
  store.upsertStockProduct({
    id: 'one_key', title: 'สินค้าชิ้นสุดท้าย', category: 'digital',
    price: 100, unlimited: false, items: ['KEY-ONLY-1']
  });
  store.upsertCoupon({
    code: 'TEST-HOME', discountType: 'fixed', discountValue: 10,
    minSpend: 0, maxUses: 1, active: true, public: true, isTest: true,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString()
  });
}

const couponOf = (store, code = 'TEST-HOME') => store.listCoupons().find(c => c.code === code);
const availableOf = store => store.listPublicStock().find(p => p.id === 'one_key').availableCount;
const keysOf = store => store.listAdminStock().find(p => p.id === 'one_key').items;

test('ครบวงเว็บ: ออเดอร์จำลอง สลิปจำลอง อนุมัติ ส่งจำลอง ไม่แตะเงิน/สต็อกจริง ปิดคูปองจำลอง', () => {
  const { rootDir, store } = makeTempStore();
  try {
    seed(store);
    // คูปองจำลองหน้าแรกใช้กับออเดอร์จริงไม่ได้
    assert.equal(store.previewCoupon({ code: 'TEST-HOME', price: 100 }).valid, false);
    assert.throws(
      () => store.createWebOrder({ source: 'stock', productId: 'one_key', contact: '@real', couponCode: 'TEST-HOME' }),
      /เฉพาะออเดอร์ในโหมดจำลอง/
    );
    assert.equal(couponOf(store).usedCount, 0);
    assert.equal(couponOf(store).reservedCount, 0);

    const order = store.createWebOrder({
      source: 'stock', productId: 'one_key', contact: '@tester',
      couponCode: 'TEST-HOME', isTest: true
    });
    assert.equal(order.isTest, true);
    assert.equal(order.price, 90);
    // สร้างออเดอร์แค่จอง ยังไม่เผาคูปองและยังไม่ตัดสต็อก
    assert.equal(couponOf(store).usedCount, 0);
    assert.equal(couponOf(store).reservedCount, 1);
    assert.equal(availableOf(store), 0);
    assert.deepEqual(keysOf(store), ['KEY-ONLY-1']);

    // นอกโหมดจำลองส่งสลิปจำลองไม่ได้
    assert.throws(() => store.submitSimulatedTestSlip(order.ref), /เฉพาะตอนเปิดโหมดจำลอง/);
    const slipped = store.submitSimulatedTestSlip(order.ref, { testModeOn: true });
    assert.equal(slipped.order.status, 'pending_review');
    assert.equal(slipped.order.paidAmount, 0);
    assert.equal(isSimulatedSlipRef(slipped.order.slipRef), true);
    assert.equal(slipped.realMoneyMoved, false);
    // สลิปจำลองไม่ถูกบันทึกเป็นสลิปจริง และคูปองยังไม่เผาก่อนตัดสิน
    assert.equal(store.db.prepare('SELECT COUNT(*) AS cnt FROM used_slips').get().cnt, 0);
    assert.equal(couponOf(store).usedCount, 0);
    assert.equal(couponOf(store).reservedCount, 1);
    // จ่ายเงินจริงทับวงจำลองไม่ได้
    assert.throws(() => store.recordVoucherOrderPayment(order.ref, 90, 'VOUCHER-REAL', 'voucher'), /สลิปจำลอง/);

    assert.throws(() => store.decideSimulatedTestSlip(order.ref, { approve: true }), /เฉพาะตอนเปิดโหมดจำลอง/);
    const decided = store.decideSimulatedTestSlip(order.ref, { approve: true, testModeOn: true, actorId: '444444444444444444' });
    assert.equal(decided.order.status, 'delivered');
    assert.match(decided.order.deliveredItem, /ส่งจำลอง/);
    assert.doesNotMatch(decided.order.deliveredItem, /KEY-ONLY-1/);
    assert.equal(decided.order.paidAmount, 0);
    assert.equal(decided.simulatedDelivered, true);
    assert.equal(decided.grantedEntitlement, false);
    assert.equal(decided.couponClosed, true);
    // สต็อกจริงกลับมาขาย คีย์ยังอยู่ครบ คูปองไม่เผาแต่ปิดและถอดจากหน้าแรกแล้ว
    assert.equal(availableOf(store), 1);
    assert.deepEqual(keysOf(store), ['KEY-ONLY-1']);
    const coupon = couponOf(store);
    assert.equal(coupon.usedCount, 0);
    assert.equal(coupon.reservedCount, 0);
    assert.equal(coupon.active, false);
    assert.equal(coupon.public, false);
    assert.equal(summarizeCouponForShop(coupon), null);
    assert.equal(store.previewCoupon({ code: 'TEST-HOME', price: 100, isTest: true }).valid, false);
    // ตัดสินซ้ำไม่ได้ บอกตรงว่าอนุมัติไปแล้ว
    assert.throws(() => store.decideSimulatedTestSlip(order.ref, { approve: true, testModeOn: true }), /อนุมัติสลิปจำลองไปแล้ว.*กดซ้ำไม่ได้/);
    assert.throws(() => store.decideSimulatedTestSlip(order.ref, { approve: false, testModeOn: true }), /อนุมัติสลิปจำลองไปแล้ว.*ปฏิเสธซ้ำไม่ได้/);
    assert.throws(() => store.fulfillWebOrder(order.ref, 'pending_payment'), /อนุมัติสลิปจำลองไปแล้ว.*ปฏิเสธซ้ำไม่ได้/);
    assert.equal(store.getOrderRaw(order.ref).status, 'delivered');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ปฏิเสธสลิปจำลองกลับไปรอส่งใหม่ ไม่เผาคูปอง ปุ่มส่งของทั่วไปก็จบแบบจำลอง', () => {
  const { rootDir, store } = makeTempStore();
  try {
    seed(store);
    store.upsertCoupon({
      code: 'SAVE10', discountType: 'fixed', discountValue: 10,
      minSpend: 0, maxUses: 1, active: true
    });
    const order = store.createWebOrder({
      source: 'stock', productId: 'one_key', contact: '@tester',
      couponCode: 'SAVE10', isTest: true
    });
    store.submitSimulatedTestSlip(order.ref, { testModeOn: true });
    const rejected = store.decideSimulatedTestSlip(order.ref, { approve: false, testModeOn: true });
    assert.equal(rejected.order.status, 'pending_payment');
    assert.equal(rejected.order.slipRef, '');
    // ปฏิเสธซ้ำ/อนุมัติทับหลังปฏิเสธ บอกตรงว่าปฏิเสธไปแล้ว
    assert.throws(() => store.decideSimulatedTestSlip(order.ref, { approve: false, testModeOn: true }), /ปฏิเสธสลิปจำลองไปแล้ว.*กดซ้ำไม่ได้/);
    assert.throws(() => store.decideSimulatedTestSlip(order.ref, { approve: true, testModeOn: true }), /ปฏิเสธสลิปจำลองไปแล้ว.*รอส่งสลิปจำลองใหม่/);
    assert.throws(() => store.fulfillWebOrder(order.ref, 'delivered'), /ปฏิเสธสลิปจำลองไปแล้ว.*รอส่งสลิปจำลองใหม่/);
    assert.equal(couponOf(store, 'SAVE10').usedCount, 0);
    assert.equal(couponOf(store, 'SAVE10').reservedCount, 1);
    assert.equal(availableOf(store), 0);

    // ส่งใหม่แล้วแอดมินกดส่งมอบทางทั่วไป ต้องไม่หลุดไปส่งคีย์จริง/เผาคูปองจริง
    store.submitSimulatedTestSlip(order.ref, { testModeOn: true });
    const delivered = store.fulfillWebOrder(order.ref, 'delivered');
    assert.match(delivered.deliveredItem, /ส่งจำลอง/);
    assert.equal(delivered.paidAmount, 0);
    assert.deepEqual(keysOf(store), ['KEY-ONLY-1']);
    assert.equal(availableOf(store), 1);
    // คูปองจริงคืนสิทธิ์ ไม่เผา และไม่ถูกปิด
    assert.equal(couponOf(store, 'SAVE10').usedCount, 0);
    assert.equal(couponOf(store, 'SAVE10').reservedCount, 0);
    assert.equal(couponOf(store, 'SAVE10').active, true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('สลิปจำลองอนุมัติแพ็กแล้วไม่เปิดสิทธิ์จริงผ่านตัวปิดวงออเดอร์', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const order = store.createWebOrder({
      source: 'stock', productId: 'plan_pro_30d', contact: '@tester',
      discordUserId: '111111111111111111', note: 'Guild:333333333333333333', isTest: true
    });
    store.submitSimulatedTestSlip(order.ref, { testModeOn: true });
    const decided = store.decideSimulatedTestSlip(order.ref, { approve: true, testModeOn: true });
    let grantCalls = 0;
    const finalizer = createOrderFinalizer({
      db: store.db,
      planManager: { activateFromOrder() { grantCalls += 1; throw new Error('ห้ามเรียก'); } },
      aiQuota: { activatePlan() { grantCalls += 1; throw new Error('ห้ามเรียก'); }, getQuota: () => ({}) }
    });
    // แม้ยอดจะถูกทำเครื่องหมายจ่ายครบภายหลัง เครื่องหมายสลิปจำลองยังกันสิทธิ์จริง
    const result = finalizer.finalizeOrderEntitlements(
      { ...decided.order, paidAmount: decided.order.price },
      { guildId: '333333333333333333' }
    );
    assert.equal(result.skipped, 'simulated_test_delivery');
    assert.equal(result.simulated, true);
    assert.equal(result.grants.length, 0);
    assert.equal(grantCalls, 0);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ออเดอร์จำลองค้างหมดอายุคืนสต็อกและคูปอง รวมใบส่งสลิปจำลองรอตัดสิน', () => {
  const { rootDir, store } = makeTempStore();
  try {
    seed(store);
    const backdate = (ref, hours) => store.db.prepare(
      'UPDATE web_orders SET created_at = ? WHERE ref = ?'
    ).run(new Date(Date.now() - hours * 60 * 60 * 1000).toISOString(), ref);

    // ค้างรอสลิปเกินเวลาจำลอง แต่ยังไม่ถึงเวลาออเดอร์จริง
    const stale = store.createWebOrder({
      source: 'stock', productId: 'one_key', contact: '@slow',
      couponCode: 'TEST-HOME', isTest: true
    });
    backdate(stale.ref, 3);
    let out = store.expireStalePendingOrders();
    assert.deepEqual(out.testExpired, [stale.ref]);
    assert.equal(store.getOrderRaw(stale.ref).status, 'cancelled');
    assert.equal(availableOf(store), 1);
    assert.equal(couponOf(store).reservedCount, 0);
    assert.equal(couponOf(store).usedCount, 0);
    // คูปองจำลองยังเปิดอยู่เพื่อลองใหม่ จนกว่าจะใช้งานจบหรือหมดอายุของมันเอง
    assert.equal(couponOf(store).active, true);

    // ส่งสลิปจำลองแล้วไม่มีใครตัดสิน ก็หมดอายุและคืนของ/สิทธิ์เช่นกัน
    const slipped = store.createWebOrder({
      source: 'stock', productId: 'one_key', contact: '@slow2',
      couponCode: 'TEST-HOME', isTest: true
    });
    store.submitSimulatedTestSlip(slipped.ref, { testModeOn: true });
    backdate(slipped.ref, 3);
    out = store.expireStalePendingOrders();
    assert.deepEqual(out.testExpired, [slipped.ref]);
    assert.equal(store.getOrderRaw(slipped.ref).status, 'cancelled');
    assert.equal(availableOf(store), 1);
    assert.equal(couponOf(store).reservedCount, 0);
    assert.equal(store.expireStalePendingOrders().count, 0);

    // ออเดอร์จริงค้าง 3 ชั่วโมงยังไม่หมดอายุ
    const real = store.createWebOrder({ source: 'stock', productId: 'one_key', contact: '@real' });
    backdate(real.ref, 3);
    assert.equal(store.expireStalePendingOrders().count, 0);
    assert.equal(store.getOrderRaw(real.ref).status, 'pending_payment');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('คูปองจำลองหน้าแรกหมดอายุแล้วปิดและหายจากแผงเอง ไม่เผาสิทธิ์', () => {
  const { rootDir, store } = makeTempStore();
  try {
    seed(store);
    assert.equal(summarizeCouponForShop(couponOf(store)).isTest, true);
    assert.match(summarizeCouponForShop(couponOf(store)).labelTh, /คูปองจำลอง/);
    store.db.prepare('UPDATE coupons SET expires_at = ? WHERE code = ?')
      .run(new Date(Date.now() - 1000).toISOString(), 'TEST-HOME');
    const coupon = couponOf(store); // อ่านรายการหน้าแรกแล้วระบบปิดให้เอง
    assert.equal(coupon.active, false);
    assert.equal(coupon.public, false);
    assert.equal(coupon.usedCount, 0);
    assert.equal(summarizeCouponForShop(coupon), null);
    assert.equal(store.previewCoupon({ code: 'TEST-HOME', price: 100, isTest: true }).valid, false);
    // ปิดคูปองจริงด้วยทางคูปองจำลองไม่ได้
    store.upsertCoupon({ code: 'REAL10', discountType: 'fixed', discountValue: 10, maxUses: 5, active: true, public: true });
    assert.equal(store.closeTestCoupon('REAL10'), null);
    assert.equal(couponOf(store, 'REAL10').active, true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ตั้งคูปองจำลองต้องมีวันหมดอายุไม่เกิน 7 วัน ไม่ตั้งให้เอง 24 ชั่วโมง', () => {
  const nowMs = Date.parse('2026-12-21T03:00:00Z');
  const coupon = validateCouponInput({
    code: 'TEST-HOME', discountType: 'fixed', discountValue: 10, isTest: true, public: true, nowMs
  });
  assert.equal(coupon.isTest, true);
  assert.equal(Date.parse(coupon.expiresAt) - nowMs, 24 * 60 * 60 * 1000);
  assert.throws(() => validateCouponInput({
    code: 'TEST-LONG', discountType: 'fixed', discountValue: 10, isTest: true, nowMs,
    expiresAt: new Date(nowMs + 8 * 24 * 60 * 60 * 1000).toISOString()
  }), /ไม่เกิน 7 วัน/);
});

test('สลิปจำลองตรวจธนาคารจริงไม่ได้และไม่ยิง API ตรวจสลิป', async () => {
  const ref = buildSimulatedSlipRef('MV-ABC123');
  assert.equal(ref, 'TEST-SLIP-MV-ABC123');
  assert.equal(verifyThaiSlipQr(ref).ok, false);
  let fetchCalls = 0;
  const out = await verifySlipViaApi(ref, 90, async () => { fetchCalls += 1; throw new Error('ห้ามเรียก'); });
  assert.equal(out.simulated, true);
  assert.equal(out.verified, false);
  assert.equal(fetchCalls, 0);
});

test('ออเดอร์ยศโหมดจำลองไม่ต้องตั้งเบอร์รับเงิน เดินสลิปจำลองจบโดยไม่มอบยศ', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const guildId = '111111111111111111';
    const roleId = '222222222222222222';
    store.saveGuildSettings(guildId, {
      testMode: true,
      roleShopItems: [{ roleId, title: 'VIP เซิร์ฟ', price: 100, durationDays: 30 }]
    });
    const order = store.createGuildRoleOrder({ guildId, roleId, contact: '@member' });
    assert.equal(order.isTest, true);
    store.submitSimulatedTestSlip(order.ref, { testModeOn: true });
    const decided = store.decideSimulatedTestSlip(order.ref, { approve: true, testModeOn: true });
    assert.equal(decided.order.status, 'delivered');
    assert.equal(decided.order.roleId, '');
    assert.match(decided.order.deliveredItem, /ส่งจำลอง/);
    assert.equal(decided.grantedRole, false);

    // ปิดโหมดจำลองแล้วเซิร์ฟไม่มีเบอร์รับเงิน สร้างออเดอร์จริงไม่ได้เหมือนเดิม
    store.saveGuildSettings(guildId, { testMode: false });
    assert.throws(() => store.createGuildRoleOrder({ guildId, roleId, contact: '@member' }), /เบอร์รับเงิน/);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ตารางออเดอร์จำลองในแชท: อนุมัติแล้วส่งจำลอง ค้างแล้วหมดอายุเอง', () => {
  const store = createTestModeStore({ dbPath: ':memory:' });
  const guildId = '111111111111111111';
  const userId = '333333333333333333';
  const nowMs = Date.parse('2026-12-21T03:00:00Z');
  const created = store.createTestOrder({
    guildId, buyerId: userId, itemTitle: 'ยศ VIP (จำลอง)', price: 99, testModeOn: true, nowMs
  });
  assert.equal(Date.parse(created.order.expiresAt) - nowMs, TEST_ORDER_TTL_MS);
  store.submitTestSlip({ ref: created.order.ref, buyerId: userId, testModeOn: true, nowMs });
  const decided = store.decideTestOrder({ ref: created.order.ref, approve: true, testModeOn: true, nowMs });
  assert.equal(decided.simulatedDeliveryPending, true);
  assert.equal(store.deliverTestOrder({ ref: created.order.ref, testModeOn: false, nowMs }).ok, false);
  const delivered = store.deliverTestOrder({ ref: created.order.ref, testModeOn: true, nowMs });
  assert.equal(delivered.ok, true);
  assert.equal(delivered.order.status, 'delivered_test');
  assert.equal(delivered.simulatedDelivered, true);
  assert.equal(delivered.delivered, false);
  assert.equal(delivered.grantedRole, false);
  assert.match(delivered.order.deliveredNote, /ส่งจำลอง/);
  assert.equal(store.deliverTestOrder({ ref: created.order.ref, testModeOn: true, nowMs }).ok, false);

  const stale = store.createTestOrder({
    guildId, buyerId: userId, itemTitle: 'ค้างจำลอง', price: 10, testModeOn: true, nowMs
  });
  const later = nowMs + TEST_ORDER_TTL_MS + 1000;
  assert.equal(store.submitTestSlip({ ref: stale.order.ref, buyerId: userId, testModeOn: true, nowMs: later }).ok, false);
  assert.equal(store.getTestOrder(stale.order.ref).status, 'expired_test');

  const swept = store.createTestOrder({
    guildId, buyerId: userId, itemTitle: 'กวาดจำลอง', price: 10, testModeOn: true, nowMs
  });
  store.submitTestSlip({ ref: swept.order.ref, buyerId: userId, testModeOn: true, nowMs });
  assert.deepEqual(store.expireStaleTestOrders({ nowMs: later }).expired, [swept.order.ref]);
  assert.equal(store.getTestOrder(swept.order.ref).status, 'expired_test');
});

test('ย้ายตารางออเดอร์จำลองรุ่นเก่าเก็บแถวและข้อความสาธารณะเดิมไว้', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-test-mode-'));
  const dbPath = path.join(dir, 'test.db');
  try {
    const old = new DatabaseSync(dbPath);
    old.exec(`
      CREATE TABLE test_orders (
        ref TEXT PRIMARY KEY, guild_id TEXT NOT NULL, buyer_id TEXT NOT NULL,
        item_title TEXT NOT NULL, role_id TEXT NOT NULL DEFAULT '',
        price REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'awaiting_slip'
          CHECK (status IN ('awaiting_slip', 'slip_submitted', 'approved_test', 'rejected_test', 'cancelled_test')),
        slip_note TEXT NOT NULL DEFAULT '', decided_by TEXT NOT NULL DEFAULT '',
        public_channel_id TEXT NOT NULL DEFAULT '', public_message_id TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      INSERT INTO test_orders VALUES (
        'TEST-OLD111', '111111111111111111', '333333333333333333', 'ของเดิม', '', 10,
        'approved_test', 'สลิปจำลอง', '444444444444444444',
        '555555555555555555', '666666666666666666',
        '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z'
      );
    `);
    old.close();
    const store = createTestModeStore({ dbPath });
    const order = store.getTestOrder('TEST-OLD111');
    assert.equal(order.status, 'approved_test');
    assert.equal(order.publicChannelId, '555555555555555555');
    assert.equal(order.publicMessageId, '666666666666666666');
    const delivered = store.deliverTestOrder({
      ref: 'TEST-OLD111', testModeOn: true, nowMs: Date.parse('2026-12-21T01:00:00Z')
    });
    assert.equal(delivered.ok, true);
    assert.equal(delivered.order.status, 'delivered_test');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
