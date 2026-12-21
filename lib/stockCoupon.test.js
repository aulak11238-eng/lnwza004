// สต็อกเว็บ+บอทแหล่งเดียว + คูปองเผาตอนจ่ายสำเร็จเท่านั้น
// จำลองในโฟลเดอร์ชั่วคราวล้วน ไม่แตะข้อมูล/เงินจริง
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createStoreManager } from './store.js';

const require = createRequire(import.meta.url);

function makeTempStore() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-stock-coupon-'));
  const botDir = path.join(rootDir, 'bot');
  fs.mkdirSync(botDir, { recursive: true });
  const store = createStoreManager(rootDir, botDir);
  return { rootDir, botDir, store };
}

function seedOneKeyProduct(store, { price = 100 } = {}) {
  store.upsertStockProduct({
    id: 'one_key', title: 'สินค้าชิ้นสุดท้าย', category: 'digital',
    price, unlimited: false, items: ['KEY-ONLY-1']
  });
  store.upsertCoupon({
    code: 'SAVE10', discountType: 'fixed', discountValue: 10,
    minSpend: 0, maxUses: 1, active: true
  });
}

const couponOf = store => store.listCoupons().find(c => c.code === 'SAVE10');
const publicOf = (store, id = 'one_key') => store.listPublicStock().find(p => p.id === id);

test('เว็บ: สร้างออเดอร์จองสต็อก+คูปองไว้ก่อน ยังไม่ตัด/ไม่เผา คนอื่นแย่งชิ้นสุดท้ายไม่ได้', () => {
  const { rootDir, store } = makeTempStore();
  try {
    seedOneKeyProduct(store);
    const order = store.createWebOrder({
      source: 'stock', productId: 'one_key', contact: '@web-buyer', couponCode: 'SAVE10'
    });
    assert.equal(order.price, 90);
    // จองไว้เฉย ๆ คีย์ยังอยู่ในคลัง คูปองยังไม่เผา แต่ขายต่อไม่ได้
    assert.equal(publicOf(store).availableCount, 0);
    assert.deepEqual(store.listAdminStock().find(p => p.id === 'one_key').items, ['KEY-ONLY-1']);
    assert.equal(couponOf(store).usedCount, 0);
    assert.equal(couponOf(store).reservedCount, 1);
    assert.equal(store.getOrderReservationState(order.ref).coupon.status, 'reserved');
    assert.equal(store.previewCoupon({ code: 'SAVE10', price: 100 }).valid, false);
    assert.throws(
      () => store.createWebOrder({ source: 'stock', productId: 'one_key', contact: '@second' }),
      /สต็อกไม่เพียงพอ/
    );
    assert.throws(
      () => store.createWebOrder({ source: 'stock', productId: 'server_pro_bundle', contact: '@second', couponCode: 'SAVE10' }),
      /ใช้ครบจำนวนสิทธิ์/
    );

    // ยกเลิก = คืนทั้งสต็อกและสิทธิ์คูปอง ขายต่อได้ทันที
    store.fulfillWebOrder(order.ref, 'cancelled');
    assert.equal(publicOf(store).availableCount, 1);
    assert.equal(couponOf(store).usedCount, 0);
    assert.equal(couponOf(store).reservedCount, 0);
    const retry = store.createWebOrder({
      source: 'stock', productId: 'one_key', contact: '@second', couponCode: 'SAVE10'
    });
    assert.equal(retry.price, 90);
    // กดยกเลิกซ้ำไม่คืนซ้ำ
    store.fulfillWebOrder(order.ref, 'cancelled');
    assert.equal(couponOf(store).reservedCount, 1);
    assert.equal(publicOf(store).availableCount, 0);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('จ่ายบางส่วนยังไม่เผาคูปอง จ่ายครบเผาครั้งเดียว ส่งของตัดสต็อกครั้งเดียว', () => {
  const { rootDir, store } = makeTempStore();
  try {
    seedOneKeyProduct(store);
    const order = store.createWebOrder({
      source: 'stock', productId: 'one_key', contact: '@buyer', couponCode: 'SAVE10'
    });
    const partial = store.recordVoucherOrderPayment(order.ref, 40, 'VOUCHER-PART', 'voucher');
    assert.equal(partial.status, 'pending_payment');
    assert.equal(couponOf(store).usedCount, 0);
    assert.equal(couponOf(store).reservedCount, 1);
    assert.equal(publicOf(store).availableCount, 0);

    const paid = store.recordVoucherOrderPayment(order.ref, 50, 'VOUCHER-REST', 'voucher');
    assert.equal(paid.status, 'delivered');
    assert.equal(paid.deliveredItem, 'KEY-ONLY-1');
    assert.equal(couponOf(store).usedCount, 1);
    assert.equal(couponOf(store).reservedCount, 0);
    assert.equal(store.getOrderReservationState(order.ref).stock[0].status, 'consumed');
    assert.equal(store.listAdminStock().find(p => p.id === 'one_key').items.length, 0);

    // จ่าย/ส่งซ้ำต้องไม่เผาคูปองหรือตัดสต็อกซ้ำ
    assert.throws(() => store.recordVoucherOrderPayment(order.ref, 90, 'VOUCHER-AGAIN', 'voucher'));
    store.fulfillWebOrder(order.ref, 'delivered');
    assert.equal(couponOf(store).usedCount, 1);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ออเดอร์หมดอายุคืนสต็อก+คูปอง ส่วนจ่ายบางส่วนและรอตรวจสลิปไม่ถูกกวาด', () => {
  const { rootDir, store } = makeTempStore();
  try {
    seedOneKeyProduct(store);
    const stale = store.createWebOrder({
      source: 'stock', productId: 'one_key', contact: '@slow', couponCode: 'SAVE10'
    });
    const oldIso = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    store.db.prepare('UPDATE web_orders SET created_at = ? WHERE ref = ?').run(oldIso, stale.ref);

    const out = store.expireStalePendingOrders();
    assert.deepEqual(out.expired, [stale.ref]);
    assert.equal(store.getOrderRaw(stale.ref).status, 'cancelled');
    assert.equal(publicOf(store).availableCount, 1);
    assert.equal(couponOf(store).usedCount, 0);
    assert.equal(couponOf(store).reservedCount, 0);
    // กวาดซ้ำไม่มีอะไรคืนซ้ำ
    assert.equal(store.expireStalePendingOrders().count, 0);

    // จ่ายบางส่วนแล้วเก่าแค่ไหนก็ไม่หมดอายุ ของยังจองให้เจ้าของ
    const partial = store.createWebOrder({
      source: 'stock', productId: 'one_key', contact: '@partial', couponCode: 'SAVE10'
    });
    store.recordVoucherOrderPayment(partial.ref, 10, 'VOUCHER-PART', 'voucher');
    store.db.prepare('UPDATE web_orders SET created_at = ? WHERE ref = ?').run(oldIso, partial.ref);
    assert.equal(store.expireStalePendingOrders().count, 0);
    assert.equal(store.getOrderRaw(partial.ref).status, 'pending_payment');
    store.fulfillWebOrder(partial.ref, 'cancelled');

    // ส่งสลิปให้ตรวจแล้วไม่ถูกกวาด แอดมินอนุมัติส่งของถึงเผาคูปอง+ตัดสต็อก
    const slipOrder = store.createWebOrder({
      source: 'stock', productId: 'one_key', contact: '@slip', couponCode: 'SAVE10'
    });
    const slip = store.payOrderWithSlip(slipOrder.ref, '', null, '/uploads/slip-test.jpg', true);
    assert.equal(slip.pendingReview, true);
    store.db.prepare('UPDATE web_orders SET created_at = ? WHERE ref = ?').run(oldIso, slipOrder.ref);
    assert.equal(store.expireStalePendingOrders().count, 0);
    assert.equal(couponOf(store).usedCount, 0);
    const approved = store.fulfillWebOrder(slipOrder.ref, 'delivered');
    assert.equal(approved.status, 'delivered');
    assert.equal(approved.deliveredItem, 'KEY-ONLY-1');
    assert.equal(couponOf(store).usedCount, 1);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('บอท /stock ใช้สต็อกแหล่งเดียวกับเว็บ: เว็บจองไว้บอทซื้อไม่ได้ บอทซื้อแล้วเว็บเห็นหมด', async () => {
  const { rootDir, botDir, store } = makeTempStore();
  const Stock = require('../bot/XM_SYSTEM/Stock.js');
  try {
    seedOneKeyProduct(store);
    const uid = '123456789012345678';
    store.adjustBotBalance(uid, 500);

    // เว็บจองชิ้นสุดท้ายไว้ ปุ่มบอทต้องซื้อไม่ได้และไม่หักเงิน
    const webOrder = store.createWebOrder({
      source: 'stock', productId: 'one_key', contact: '@web', couponCode: 'SAVE10'
    });
    Stock.__setStoreForTest(store);
    const replies = [];
    const fakeInteraction = () => ({
      customId: 'xm_stock_buy:one_key',
      user: { id: uid, username: 'bot-buyer', send: async () => null },
      member: { roles: { add: async () => null } },
      client: { channels: { fetch: async () => null } },
      isButton: () => true,
      isStringSelectMenu: () => false,
      deferReply: async () => null,
      editReply: async msg => { replies.push(String(msg)); return null; }
    });
    await Stock.Handle(fakeInteraction());
    assert.match(replies.at(-1), /ของหมดอยู่/);
    assert.equal(store.getUserBalance(uid), 500);

    // เว็บยกเลิกคืนของ บอทซื้อสำเร็จจากคลังเดียวกัน เว็บเห็นสต็อกหมดทันที
    store.fulfillWebOrder(webOrder.ref, 'cancelled');
    await Stock.Handle(fakeInteraction());
    assert.match(replies.at(-1), /สำเร็จ/);
    assert.match(replies.at(-1), /KEY-ONLY-1/);
    assert.equal(store.getUserBalance(uid), 400);
    assert.equal(publicOf(store).availableCount, 0);
    assert.equal(store.listAdminStock().find(p => p.id === 'one_key').items.length, 0);
    const botOrder = store.readWebOrders().find(o => o.discordUserId === uid && o.status === 'delivered');
    assert.ok(botOrder, 'ออเดอร์บอทต้องอยู่ในตารางเดียวกับเว็บ');

    // เงินไม่พอ: ออเดอร์ถูกยกเลิก สต็อกที่จองคืนทันที ไม่ค้างจอง
    store.upsertStockProduct({
      id: 'one_key', title: 'สินค้าชิ้นสุดท้าย', category: 'digital',
      price: 100, unlimited: false, items: ['KEY-ONLY-2']
    });
    const poorUid = '223456789012345678';
    store.adjustBotBalance(poorUid, 10);
    const poor = fakeInteraction();
    poor.user = { id: poorUid, username: 'poor-buyer', send: async () => null };
    await Stock.Handle(poor);
    assert.match(replies.at(-1), /คงเหลือ 10\.00/);
    assert.equal(publicOf(store).availableCount, 1);
    assert.equal(store.getUserBalance(poorUid), 10);
  } finally {
    Stock.__setStoreForTest(null);
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ออเดอร์ยศบอท: คูปองประจำเซิร์ฟจองก่อน เผาตอนจ่าย ยกเลิกคืนสิทธิ์', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const guildId = '111111111111111111';
    const roleId = '222222222222222222';
    store.saveGuildSettings(guildId, {
      walletPhone: '0961112222',
      roleShopItems: [{ roleId, title: 'VIP เซิร์ฟ', price: 100, durationDays: 30 }]
    });
    store.upsertCoupon({
      code: 'GUILD10', discountType: 'fixed', discountValue: 10,
      minSpend: 0, maxUses: 1, active: true, guildId
    });
    const guildCoupon = () => store.listCoupons(guildId).find(c => c.code === 'GUILD10');

    const cancelled = store.createGuildRoleOrder({
      guildId, roleId, contact: '@member', couponCode: 'GUILD10'
    });
    assert.equal(cancelled.price, 90);
    assert.equal(guildCoupon().usedCount, 0);
    assert.equal(guildCoupon().reservedCount, 1);
    store.fulfillWebOrder(cancelled.ref, 'cancelled');
    assert.equal(guildCoupon().reservedCount, 0);

    const order = store.createGuildRoleOrder({
      guildId, roleId, contact: '@member', couponCode: 'GUILD10'
    });
    const paid = store.recordVoucherOrderPayment(order.ref, 90, 'VOUCHER-GUILD', 'voucher');
    assert.equal(paid.status, 'delivered');
    assert.equal(guildCoupon().usedCount, 1);
    assert.equal(guildCoupon().reservedCount, 0);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ออเดอร์รุ่นเก่าเผาคูปองไปแล้ว: ยกเลิกคืนให้ จ่ายสำเร็จไม่เผาซ้ำ', () => {
  const { rootDir, store } = makeTempStore();
  try {
    seedOneKeyProduct(store);
    const insertLegacy = ref => {
      const now = new Date().toISOString();
      store.db.prepare(`
        INSERT INTO web_orders
          (ref, receipt_secret, source, product_id, title, category, price, original_price,
           coupon_code, discount_amount, contact, status, items_json, created_at, updated_at)
        VALUES (?, 'secret', 'stock', 'server_pro_bundle', 'งานบริการ', 'service', 89, 99,
                'SAVE10', 10, '@legacy', 'pending_payment', '[]', ?, ?)
      `).run(ref, now, now);
      store.db.prepare("UPDATE coupons SET used_count = 1 WHERE code = 'SAVE10'").run();
    };

    insertLegacy('MV-LEGACY1');
    store.fulfillWebOrder('MV-LEGACY1', 'cancelled');
    assert.equal(couponOf(store).usedCount, 0);

    insertLegacy('MV-LEGACY2');
    const paid = store.recordVoucherOrderPayment('MV-LEGACY2', 89, 'VOUCHER-LEGACY', 'voucher');
    assert.equal(paid.status, 'delivered');
    assert.equal(couponOf(store).usedCount, 1);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('แอดมินลบ/ลดสต็อกหรือคูปองที่ถูกจองอยู่ไม่ได้', () => {
  const { rootDir, store } = makeTempStore();
  try {
    seedOneKeyProduct(store);
    const order = store.createWebOrder({
      source: 'stock', productId: 'one_key', contact: '@buyer', couponCode: 'SAVE10'
    });
    assert.throws(() => store.deleteStockProduct('one_key'), /จองสต็อกไว้/);
    assert.throws(() => store.deleteCoupon('SAVE10'), /จองสิทธิ์ไว้/);
    assert.throws(() => store.upsertStockProduct({
      id: 'one_key', title: 'สินค้าชิ้นสุดท้าย', category: 'digital',
      price: 100, unlimited: false, items: []
    }), /จองไว้ 1 ชิ้น/);
    // เพิ่มสิทธิ์เป็น 2 แล้วจองใบที่สอง ลดกลับเหลือ 1 ไม่ได้
    store.upsertCoupon({
      code: 'SAVE10', discountType: 'fixed', discountValue: 10,
      minSpend: 0, maxUses: 2, active: true
    });
    const second = store.createWebOrder({
      source: 'stock', productId: 'server_pro_bundle', contact: '@second', couponCode: 'SAVE10'
    });
    assert.throws(() => store.upsertCoupon({
      code: 'SAVE10', discountType: 'fixed', discountValue: 10,
      minSpend: 0, maxUses: 1, active: true
    }), /จองไว้อีก 2 สิทธิ์/);
    store.fulfillWebOrder(second.ref, 'cancelled');
    // จ่ายจบแล้วลบได้ตามปกติ
    store.recordVoucherOrderPayment(order.ref, 90, 'VOUCHER-DONE', 'voucher');
    assert.equal(store.deleteStockProduct('one_key'), true);
    assert.equal(store.deleteCoupon('SAVE10'), true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('มัดจำงานบริการจ่ายครบงวดแรก = จ่ายสำเร็จ เผาคูปองตอนนั้น', () => {
  const { rootDir, store } = makeTempStore();
  try {
    store.upsertStockProduct({
      id: 'svc_one', title: 'งานบริการ', category: 'service',
      price: 200, unlimited: true, items: []
    });
    store.upsertCoupon({
      code: 'SAVE10', discountType: 'fixed', discountValue: 10,
      minSpend: 0, maxUses: 1, active: true
    });
    const order = store.createWebOrder({
      source: 'stock', productId: 'svc_one', contact: '@svc',
      couponCode: 'SAVE10', paymentPlan: 'deposit_50'
    });
    assert.equal(order.price, 95);
    assert.equal(couponOf(store).usedCount, 0);
    const paid = store.recordVoucherOrderPayment(order.ref, 95, 'VOUCHER-DEPOSIT', 'voucher');
    assert.equal(paid.status, 'paid');
    assert.equal(paid.depositPaid, true);
    assert.equal(couponOf(store).usedCount, 1);
    assert.equal(couponOf(store).reservedCount, 0);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
