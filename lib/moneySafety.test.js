import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStoreManager } from './store.js';
import {
  PAYOUT_NOT_CONFIGURED_CODE,
  promptPayNotConfiguredResponse,
  publicReceiverPhoneInfo,
  resolveOrderReceiverPhone
} from './paymentTarget.js';

function makeTempStore() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-money-safety-'));
  const botDir = path.join(rootDir, 'bot');
  fs.mkdirSync(botDir, { recursive: true });
  const store = createStoreManager(rootDir, botDir);
  return { rootDir, store };
}

const GUILD_ID = '111111111111111111';
const ROLE_ID = '222222222222222222';

function seedRoleShop(store, walletPhone) {
  store.saveGuildSettings(GUILD_ID, {
    walletPhone,
    roleShopItems: [{ roleId: ROLE_ID, title: 'VIP เซิร์ฟ', price: 100, durationDays: 30 }]
  });
}

test('ไม่มีเบอร์รับเงิน: สร้างออเดอร์ร้านยศถูกบล็อก ไม่เกิดออเดอร์ ไม่จองคูปอง ไม่ชี้ไปร้านหลัก', () => {
  const { rootDir, store } = makeTempStore();
  try {
    // ร้านหลักมีเบอร์อยู่ แต่ห้ามเอามาใช้แทนเซิร์ฟที่ยังไม่ตั้งเบอร์เด็ดขาด
    store.saveBotConfig({ WalletPhone: '0987654321' });
    seedRoleShop(store, '');
    store.upsertCoupon({
      code: 'GUILD10', discountType: 'fixed', discountValue: 10,
      minSpend: 0, maxUses: 1, active: true, guildId: GUILD_ID
    });

    assert.throws(
      () => store.createGuildRoleOrder({
        guildId: GUILD_ID, roleId: ROLE_ID, contact: '@member', couponCode: 'GUILD10'
      }),
      err => err.code === PAYOUT_NOT_CONFIGURED_CODE && /ยังไม่ได้ตั้งเบอร์รับเงิน/.test(err.message)
    );
    assert.equal(store.listGuildOrders(GUILD_ID).length, 0);
    const coupon = store.listCoupons(GUILD_ID).find(c => c.code === 'GUILD10');
    assert.equal(coupon.usedCount, 0);
    assert.equal(coupon.reservedCount, 0);

    // เบอร์หลอก/เบอร์เก่าในฐานข้อมูลก็ใช้เปิดขายไม่ได้
    store.db.prepare('UPDATE guild_settings SET wallet_phone = ? WHERE guild_id = ?')
      .run('0800000000', GUILD_ID);
    assert.throws(
      () => store.createGuildRoleOrder({ guildId: GUILD_ID, roleId: ROLE_ID, contact: '@member' }),
      err => err.code === PAYOUT_NOT_CONFIGURED_CODE
    );

    // ตั้งเบอร์ของเซิร์ฟแล้วสร้างได้ตามปกติ
    seedRoleShop(store, '0961112222');
    const order = store.createGuildRoleOrder({
      guildId: GUILD_ID, roleId: ROLE_ID, contact: '@member', couponCode: 'GUILD10'
    });
    assert.equal(order.source, 'guild_role');
    assert.equal(order.price, 90);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('QR พร้อมเพย์เมื่อยังไม่ตั้งเบอร์: เซิร์ฟเวอร์ตอบทันทีว่าใช้ไม่ได้ พร้อมทางเลือก ไม่ค้างสร้าง QR', () => {
  const guildOrder = { ref: 'MV-TEST1', source: 'guild_role', guildId: GUILD_ID };
  const mainOrder = { ref: 'MV-TEST2', source: 'stock' };

  // ปลายทางเงินออเดอร์ยศไม่มีวันตกไปเบอร์ร้านหลัก
  assert.equal(resolveOrderReceiverPhone(guildOrder, {
    guildWalletPhone: '', mainWalletPhone: '0987654321'
  }), '');
  assert.equal(resolveOrderReceiverPhone(guildOrder, {
    guildWalletPhone: '0961112222', mainWalletPhone: '0987654321'
  }), '0961112222');
  assert.equal(resolveOrderReceiverPhone(mainOrder, {
    guildWalletPhone: '0961112222', mainWalletPhone: ''
  }), '');

  const guildRes = promptPayNotConfiguredResponse(guildOrder);
  assert.equal(guildRes.configured, false);
  assert.equal(guildRes.code, PAYOUT_NOT_CONFIGURED_CODE);
  assert.match(guildRes.error, /ยังไม่ได้ตั้งเบอร์รับเงิน/);
  assert.equal(guildRes.walletPhone, '');
  assert.deepEqual(guildRes.alternatives, []);
  assert.equal(guildRes.setupPath, '/admin');

  const mainRes = promptPayNotConfiguredResponse(mainOrder);
  assert.equal(mainRes.configured, false);
  assert.deepEqual(mainRes.alternatives, ['wallet']);

  // หน้าเว็บต้องมีสถานะจบงาน ไม่ใช่ตัวหมุนค้าง และไม่หยิบเบอร์ร้านหลักโชว์แทนร้านยศ
  const checkout = fs.readFileSync(new URL('../src/components/CheckoutModal.tsx', import.meta.url), 'utf8');
  assert.match(checkout, /promptPayState === 'unconfigured'/);
  assert.match(checkout, /ยังจ่ายผ่านพร้อมเพย์ไม่ได้/);
  assert.doesNotMatch(checkout, /guildWalletPhone \|\| storeWalletPhone/);
});

test('ออเดอร์ยศเก่า: เซิร์ฟถอดเบอร์ออกแล้วรับสลิปไม่ได้ สลิปไม่ถูกเผา', () => {
  const { rootDir, store } = makeTempStore();
  try {
    seedRoleShop(store, '0961112222');
    const order = store.createGuildRoleOrder({
      guildId: GUILD_ID, roleId: ROLE_ID, contact: '@member'
    });
    seedRoleShop(store, '');
    assert.throws(
      () => store.payOrderWithSlip(order.ref, '', { configured: false }, '/uploads/cropped_slip.jpg', true),
      err => err.code === PAYOUT_NOT_CONFIGURED_CODE && /ยังไม่ได้ตั้งเบอร์รับเงิน/.test(err.message)
    );
    assert.equal(store.getOrderRaw(order.ref).status, 'pending_payment');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('คูปอง WELCOME15 บนแบนเนอร์ใช้ได้จริงลด 15% ตามโฆษณา และหมดสิทธิ์แล้วแบนเนอร์หายเอง', () => {
  const { rootDir, store } = makeTempStore();
  try {
    // สภาพร้านจริง: แบนเนอร์โฆษณา WELCOME15 แต่ยังไม่มีแถวคูปองในระบบ
    store.db.prepare(`
      INSERT OR REPLACE INTO site_settings (key, value_json, updated_at) VALUES ('storefront', ?, ?)
    `).run(JSON.stringify({
      announcement: 'ลูกค้าใหม่ลด 15% ใช้โค้ด WELCOME15',
      promoCouponCode: 'WELCOME15'
    }), new Date().toISOString());

    const publicConfig = store.getSiteConfig({ public: true });
    assert.equal(publicConfig.promoCouponCode, 'WELCOME15');
    assert.equal(publicConfig.promoCoupon.discountType, 'percent');
    assert.equal(publicConfig.promoCoupon.discountValue, 15);
    assert.equal(publicConfig.promoCoupon.minSpend, 0);
    assert.equal(publicConfig.promoCoupon.maxDiscount, 0);

    const preview = store.previewCoupon({ code: 'WELCOME15', price: 200 });
    assert.equal(preview.valid, true);
    assert.equal(preview.discountAmount, 30);
    assert.equal(preview.finalPrice, 170);

    // ใช้กับออเดอร์จริงได้ จองสิทธิ์ก่อน เผาตอนจ่ายสำเร็จเท่านั้น
    const order = store.createWebOrder({
      source: 'stock', productId: 'server_pro_bundle',
      contact: '@buyer', couponCode: 'WELCOME15'
    });
    assert.equal(order.couponCode, 'WELCOME15');
    assert.equal(order.discountAmount, 14.85);
    let coupon = store.listCoupons().find(c => c.code === 'WELCOME15');
    assert.equal(coupon.usedCount, 0);
    assert.equal(coupon.reservedCount, 1);
    store.fulfillWebOrder(order.ref, 'cancelled');
    coupon = store.listCoupons().find(c => c.code === 'WELCOME15');
    assert.equal(coupon.usedCount, 0);
    assert.equal(coupon.reservedCount, 0);

    // แอดมินลบคูปองทิ้ง ระบบต้องไม่สร้างกลับเอง และแบนเนอร์สาธารณะต้องไม่โฆษณาต่อ
    store.deleteCoupon('WELCOME15');
    const afterDelete = store.getSiteConfig({ public: true });
    assert.equal(afterDelete.promoCouponCode, '');
    assert.equal(afterDelete.promoCoupon, null);
    assert.equal(afterDelete.announcement, '');
    assert.equal(store.previewCoupon({ code: 'WELCOME15', price: 200 }).valid, false);
    // ฝั่งแอดมินยังเห็นค่าที่ตั้งไว้ จะได้แก้ประกาศเองได้
    assert.equal(store.getSiteConfig().promoCouponCode, 'WELCOME15');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ตั้งโค้ดโฆษณาใหม่ที่ไม่มีคูปองจริงไม่ได้ กันแบนเนอร์โชว์โค้ดที่ใช้ไม่ได้', () => {
  const { rootDir, store } = makeTempStore();
  try {
    assert.throws(
      () => store.saveSiteConfig({ announcement: 'ลดหนัก ใช้โค้ด NOPE50', promoCouponCode: 'NOPE50' }),
      /ยังไม่มีคูปองจริง/
    );
    // WELCOME15 ตั้งได้เลย ระบบสร้างคูปอง 15% ให้ตามโฆษณา
    const saved = store.saveSiteConfig({ announcement: 'ลูกค้าใหม่ลด 15%', promoCouponCode: 'WELCOME15' });
    assert.equal(saved.promoCouponCode, 'WELCOME15');
    assert.equal(store.previewCoupon({ code: 'WELCOME15', price: 100 }).discountAmount, 15);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('เบอร์รับเงินบน API สาธารณะปิดบังเสมอ ไม่หลุดเบอร์เต็ม', () => {
  const main = publicReceiverPhoneInfo('0987654321');
  assert.equal(main.payoutConfigured, true);
  assert.equal(main.walletPhone, '098•••4321');
  assert.equal(main.walletPhoneMasked, '098•••4321');
  assert.ok(!JSON.stringify(main).includes('0987654321'));

  const guild = publicReceiverPhoneInfo('0961112222', { guild: true });
  assert.equal(guild.walletPhone, '096•••2222');
  assert.ok(!JSON.stringify(guild).includes('0961112222'));

  const unset = publicReceiverPhoneInfo('', { guild: true });
  assert.equal(unset.payoutConfigured, false);
  assert.equal(unset.walletPhone, '');

  // ทุกจุดใน server.js ที่ส่งเบอร์ออกสาธารณะต้องผ่านตัวปิดบังตัวเดียวกัน
  const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.doesNotMatch(server, /walletPhone:\s*(cfg\.WalletPhone|gs\.walletPhone|targetPhone)\b/);
  assert.match(server, /publicReceiverPhoneInfo\(cfg\.WalletPhone\)/);
  assert.match(server, /publicReceiverPhoneInfo\(gs\.walletPhone/);
});
