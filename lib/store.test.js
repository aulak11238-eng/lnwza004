import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStoreManager } from './store.js';
import { createTestModeStore } from './testMode.js';
import { ensureVoiceChannelsWhenRequested } from './ai.js';

function makeTempStore() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-store-test-'));
  const botDir = path.join(rootDir, 'bot');
  fs.mkdirSync(botDir, { recursive: true });
  const store = createStoreManager(rootDir, botDir);
  return { rootDir, botDir, store };
}

test('saveBotConfig preserves valid phone and ignores invalid short phone', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const valid = store.saveBotConfig({ WalletPhone: '0987654321' });
    assert.equal(valid.WalletPhone, '0987654321');

    const invalid = store.saveBotConfig({ WalletPhone: '12345' });
    assert.equal(invalid.WalletPhone, '0987654321');

    const id13 = store.saveBotConfig({ WalletPhone: '1234567890123' });
    assert.equal(id13.WalletPhone, '1234567890123');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('cancelling pending order releases coupon reservation without burning it', () => {
  const { rootDir, store } = makeTempStore();
  try {
    store.upsertCoupon({
      code: 'TEST20',
      discountType: 'fixed',
      discountValue: 10,
      minSpend: 0,
      maxUses: 1,
      active: true
    });

    const order = store.createWebOrder({
      source: 'stock',
      productId: 'server_pro_bundle',
      contact: '@buyer',
      couponCode: 'TEST20'
    });
    assert.equal(order.couponCode, 'TEST20');
    assert.equal(order.price, 89);

    const afterCreate = store.listCoupons().find(c => c.code === 'TEST20');
    // สร้างออเดอร์แค่จองสิทธิ์ ยังไม่เผา เผาตอนจ่ายสำเร็จเท่านั้น
    assert.equal(afterCreate.usedCount, 0);
    assert.equal(afterCreate.reservedCount, 1);

    const cancelled = store.fulfillWebOrder(order.ref, 'cancelled');
    assert.equal(cancelled.status, 'cancelled');

    const afterCancel = store.listCoupons().find(c => c.code === 'TEST20');
    assert.equal(afterCancel.usedCount, 0);
    assert.equal(afterCancel.reservedCount, 0);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('payOrderWithWallet deducts balance and delivers digital stock item cleanly', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const uid = '123456789012345678';
    store.adjustBotBalance(uid, 100);

    const order = store.createWebOrder({
      source: 'stock',
      productId: 'nitro_promo_pack',
      contact: '@buyer',
      discordUserId: uid
    });

    const paid = store.payOrderWithWallet(order.ref, uid);
    assert.equal(paid.order.status, 'delivered');
    assert.match(paid.order.deliveredItem, /^MEOVV-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.equal(paid.balance, 61);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('saveGuildSettings validates and persists per-server botNickname, botRoleColor, and embedColor', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const guildId = '123456789012345678';
    const saved = store.saveGuildSettings(guildId, {
      botNickname: '  น้องเหมียว สาขา 1 เกิน32ตัวอักษรแน่นอนจ้าาา  ',
      botRoleColor: '#38bdf8',
      embedColor: '#22c55e',
      welcomeEnabled: true
    });
    assert.equal(saved.botNickname.length, 32);
    assert.equal(saved.botRoleColor, '#38bdf8');
    assert.equal(saved.embedColor, '#22c55e');

    const loaded = store.getGuildSettings(guildId);
    assert.equal(loaded.botNickname, saved.botNickname);
    assert.equal(loaded.botRoleColor, '#38bdf8');
    assert.equal(loaded.embedColor, '#22c55e');
    assert.equal(loaded.welcomeEnabled, true);

    const cleared = store.saveGuildSettings(guildId, {
      botNickname: '',
      botRoleColor: '',
      embedColor: 'invalid-color'
    });
    assert.equal(cleared.botNickname, '');
    assert.equal(cleared.botRoleColor, '');
    assert.equal(cleared.embedColor, '#22c55e');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('saveGuildSettings validates per-guild walletPhone and roleShopItems', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const guildId = '987654321098765432';
    const saved = store.saveGuildSettings(guildId, {
      walletPhone: '096-123-4567',
      paymentLogChannelId: '112233445566778899',
      roleShopItems: [
        { roleId: '555555555555555555', title: 'ยศ VIP รายเดือน', price: 59, description: 'เข้าห้องพิเศษ' },
        { roleId: 'bad-id', title: 'Invalid', price: 10 },
        { roleId: '666666666666666666', title: 'Zero Price', price: 0 }
      ]
    });
    assert.equal(saved.walletPhone, '0961234567');
    assert.equal(saved.paymentLogChannelId, '112233445566778899');
    assert.equal(saved.roleShopItems.length, 1);
    assert.equal(saved.roleShopItems[0].title, 'ยศ VIP รายเดือน');
    assert.equal(saved.roleShopItems[0].price, 59);

    assert.throws(() => store.saveGuildSettings(guildId, { walletPhone: '0800000000' }));
    assert.throws(() => store.saveGuildSettings(guildId, { walletPhone: '12345' }));

    const cleared = store.saveGuildSettings(guildId, { walletPhone: '' });
    assert.equal(cleared.walletPhone, '');
    assert.equal(cleared.roleShopItems.length, 1);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('โหมดจำลองประจำเซิร์ฟเวอร์: ปิดเป็นค่าเริ่มต้น เปิดแล้วจำได้ patch อื่นไม่ปิดเอง', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const guildId = '987654321098765433';
    assert.equal(store.getGuildSettings(guildId).testMode, false);
    const on = store.saveGuildSettings(guildId, { testMode: true, testModeBy: '444444444444444444' });
    assert.equal(on.testMode, true);
    assert.equal(on.testModeBy, '444444444444444444');
    assert.ok(on.testModeAt);
    // แก้ค่าอื่นทีหลังต้องไม่ปิดโหมดเอง และ mirror ที่บอทอ่านต้องเห็นด้วย
    const patched = store.saveGuildSettings(guildId, { embedColor: '#112233' });
    assert.equal(patched.testMode, true);
    const mirror = JSON.parse(fs.readFileSync(path.join(rootDir, 'bot', 'XM_DATA', 'guild_settings.json'), 'utf8'));
    assert.equal(mirror[guildId].testMode, true);
    const off = store.saveGuildSettings(guildId, { testMode: false, testModeBy: '444444444444444444' });
    assert.equal(off.testMode, false);
    assert.equal(store.getGuildSettings(guildId).testMode, false);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ไฟล์สำเนามีรายการยศแต่ฐานว่าง: แผงจำลองกับแผงขายยศเห็นชุดเดียวกัน บันทึกสลับโหมดไม่ล้างรายการ', () => {
  // อาการจริง: แผงขายยศอ่านไฟล์สำเนาเห็น 3 รายการซื้อได้ แต่แผงจำลอง
  // อ่านฐานเห็นโหมดปิดและยศ 0 รายการ พอสลับโหมดบันทึกจากฐาน
  // สำเนาโดนเขียนทับ รายการหาย แผงหลักเลยบอกไม่มีของขาย
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-store-mirror-'));
  const botDir = path.join(rootDir, 'bot');
  const dataDir = path.join(botDir, 'XM_DATA');
  fs.mkdirSync(dataDir, { recursive: true });
  const guildId = '987654321098765434';
  const items = [
    { id: 'vip1', title: 'VIP', roleId: '555555555555555555', price: 59 },
    { id: 'vip2', title: 'VIP Plus', roleId: '666666666666666666', price: 99 },
    { id: 'vip3', title: 'VIP Max', roleId: '777777777777777777', price: 149 }
  ];
  fs.writeFileSync(path.join(dataDir, 'guild_settings.json'),
    JSON.stringify({ [guildId]: { guildId, testMode: true, roleShopItems: items } }));
  try {
    const store = createStoreManager(rootDir, botDir);
    const seen = store.getGuildSettings(guildId);
    assert.equal(seen.testMode, true);
    assert.equal(seen.roleShopItems.length, 3);
    const off = store.saveGuildSettings(guildId, { testMode: false, testModeBy: '444444444444444444' });
    assert.equal(off.roleShopItems.length, 3);
    const mirror = JSON.parse(fs.readFileSync(path.join(dataDir, 'guild_settings.json'), 'utf8'));
    assert.equal(mirror[guildId].testMode, false);
    assert.equal(mirror[guildId].roleShopItems.length, 3);
    // สำเนาเก่าหลังจากนั้นต้องไม่ทับค่าล่าสุดในฐาน
    fs.writeFileSync(path.join(dataDir, 'guild_settings.json'),
      JSON.stringify({ [guildId]: { guildId, testMode: true, roleShopItems: [] } }));
    assert.equal(store.getGuildSettings(guildId).testMode, false);
    assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 3);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('แถวฐานเกิดก่อนตั้งยศขายแต่สำเนามี 3 รายการ: สลับโหมดปิดเปิดรายการไม่หาย', () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-store-row-'));
  const botDir = path.join(rootDir, 'bot');
  const dataDir = path.join(botDir, 'XM_DATA');
  fs.mkdirSync(dataDir, { recursive: true });
  const guildId = '987654321098765435';
  const items = [
    { id: 'a', title: 'สมาชิก', roleId: '555555555555555555', price: 59 },
    { id: 'b', title: 'ลูกค้า', roleId: '666666666666666666', price: 99 },
    { id: 'c', title: 'สมาชิกประจำ', roleId: '777777777777777777', price: 149 }
  ];
  try {
    const store = createStoreManager(rootDir, botDir);
    // ตั้งค่าอัตโนมัติสร้างแถวเปล่าไว้ก่อน แล้วสำเนามีรายการจริงตามมา
    store.saveGuildSettings(guildId, { embedColor: '#112233' });
    fs.writeFileSync(path.join(dataDir, 'guild_settings.json'),
      JSON.stringify({ [guildId]: { guildId, testMode: true, roleShopItems: items } }));
    assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 3);
    const off = store.saveGuildSettings(guildId, { testMode: false, testModeBy: '444444444444444444' });
    assert.equal(off.roleShopItems.length, 3);
    const on = store.saveGuildSettings(guildId, { testMode: true, testModeBy: '444444444444444444' });
    assert.equal(on.roleShopItems.length, 3);
    const mirror = JSON.parse(fs.readFileSync(path.join(dataDir, 'guild_settings.json'), 'utf8'));
    assert.equal(mirror[guildId].roleShopItems.length, 3);
    // จอเก่าส่งรายการว่างมาโดยไม่ตั้งใจล้าง ต้องไม่หาย
    const stale = store.saveGuildSettings(guildId, { roleShopItems: [], testMode: false });
    assert.equal(stale.roleShopItems.length, 3);
    // ลบหมดเองจริงส่งธงล้างชัด ๆ ถึงจะว่าง
    const cleared = store.saveGuildSettings(guildId, {
      roleShopItems: [], clearRoleShopItems: true,
      clearRoleShopItemIds: items.map(i => i.id)
    });
    assert.equal(cleared.roleShopItems.length, 0);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('เปิดตัวจัดการอีกตัวตอนฐานยังไม่มีรายการ: สำเนาเดิมไม่โดนล้าง ลบเองจริงไม่ฟื้น', () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-store-heal-'));
  const botDir = path.join(rootDir, 'bot');
  const dataDir = path.join(botDir, 'XM_DATA');
  fs.mkdirSync(dataDir, { recursive: true });
  const guildId = '987654321098765436';
  const items = [
    { id: 'a', title: 'สมาชิก', roleId: '555555555555555555', price: 59 },
    { id: 'b', title: 'ลูกค้า', roleId: '666666666666666666', price: 99 },
    { id: 'c', title: 'สมาชิกประจำ', roleId: '777777777777777777', price: 149 }
  ];
  try {
    const first = createStoreManager(rootDir, botDir);
    first.saveGuildSettings(guildId, { embedColor: '#112233' });
    // สำเนามีรายการจริงตามมา แล้วอีกโปรเซสเปิดตัวจัดการของตัวเอง
    // ตอนเปิดมันเขียนสำเนากลับจากฐาน ห้ามล้างรายการสามรายการนี้
    fs.writeFileSync(path.join(dataDir, 'guild_settings.json'),
      JSON.stringify({ [guildId]: { guildId, roleShopItems: items } }));
    const second = createStoreManager(rootDir, botDir);
    const mirror = JSON.parse(fs.readFileSync(path.join(dataDir, 'guild_settings.json'), 'utf8'));
    assert.equal(mirror[guildId].roleShopItems.length, 3);
    assert.equal(second.getGuildSettings(guildId).roleShopItems.length, 3);
    // เจ้าของลบหมดเองจริง ต้องว่างจริงและไม่ฟื้นจากสำเนาเก่า
    const cleared = second.saveGuildSettings(guildId, {
      roleShopItems: [], clearRoleShopItems: true,
      clearRoleShopItemIds: items.map(i => i.id)
    });
    assert.equal(cleared.roleShopItems.length, 0);
    const after = JSON.parse(fs.readFileSync(path.join(dataDir, 'guild_settings.json'), 'utf8'));
    assert.equal(after[guildId].roleShopItems.length, 0);
    assert.equal(second.getGuildSettings(guildId).roleShopItems.length, 0);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('payOrderWithSlip holds unverified offline slips in pending_review and delivers only on verified API or admin approval', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const order1 = store.createWebOrder({
      source: 'stock',
      productId: 'nitro_promo_pack',
      contact: '@slipbuyer'
    });
    const rawQr = (() => {
      const ref = 'OFFLINESLIP01';
      const sub = `0006000001010301402${String(ref.length).padStart(2, '0')}${ref}`;
      const body = `00${String(sub.length).padStart(2, '0')}${sub}5102TH540539.009104`;
      let crc = 0xFFFF;
      for (let i = 0; i < body.length; i++) {
        crc ^= body.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) crc = (crc & 0x8000) ? (((crc << 1) ^ 0x1021) & 0xFFFF) : ((crc << 1) & 0xFFFF);
      }
      return body + crc.toString(16).toUpperCase().padStart(4, '0');
    })();

    const pendingRes = store.payOrderWithSlip(order1.ref, rawQr, { configured: false });
    assert.equal(pendingRes.pendingReview, true);
    assert.equal(pendingRes.order.status, 'pending_review');
    assert.equal(pendingRes.order.deliveredItem, null);

    // Admin approves after checking bank app -> delivers key
    const approved = store.fulfillWebOrder(order1.ref, 'delivered');
    assert.equal(approved.status, 'delivered');
    assert.match(approved.deliveredItem, /^MEOVV-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.equal(approved.paidAmount, 39); // เครดิตยอดสลิปที่อนุมัติ ไม่เสกยอดเอง
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('createGuildRoleOrder creates a guild role shop order and increments completed store stats after payment', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const guildId = '777777777777777777';
    const roleId = '888888888888888888';
    store.saveGuildSettings(guildId, {
      walletPhone: '0961112222',
      roleShopItems: [{ roleId, title: 'Supporter', price: 49, description: 'ยศผู้สนับสนุน' }]
    });
    const order = store.createGuildRoleOrder({
      guildId,
      roleId,
      contact: '@fan',
      discordUserId: '123456789012345678'
    });
    assert.equal(order.source, 'guild_role');
    assert.equal(order.price, 49);

    const delivered = store.recordVoucherOrderPayment(order.ref, 49, 'VOUCHER1', 'voucher');
    assert.equal(delivered.status, 'delivered');
    assert.ok(store.getPublicStoreStats().completedOrders >= 1);
    assert.equal(store.listGuildOrders(guildId).length, 1);
    assert.equal(store.listGuildOrders(guildId)[0].guildId, guildId);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('payOrderWithSlip saves safe slipImageUrl/bank/ref and recordWalletTopup/payOrderWithWallet track ledger entries', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const uid = '222222222222222222';
    const topup = store.recordWalletTopup(uid, 120, 'VCHR99', 'เติมซองจำลอง');
    assert.equal(topup.balance, 120);

    const svcOrder = store.createWebOrder({
      productId: 'studio_card_set',
      source: 'stock',
      contact: '@buyer',
      discordUserId: uid
    });
    assert.equal(svcOrder.serviceStatus, 'queued');

    const paid = store.payOrderWithWallet(svcOrder.ref, uid);
    assert.equal(paid.balance, 51);

    const tx = store.listWalletTransactions(uid, 10);
    assert.equal(tx.length, 2);
    assert.equal(tx[0].kind, 'purchase');
    assert.equal(tx[0].amount, -69);
    assert.equal(tx[1].kind, 'topup');
    assert.equal(tx[1].amount, 120);

    const progressed = store.updateOrderServiceStatus(svcOrder.ref, 'completed');
    assert.equal(progressed.serviceStatus, 'completed');

    // Slip proof persistence & unsafe path rejection
    const order2 = store.createWebOrder({ productId: 'nitro_promo_pack', source: 'stock', contact: '@c2' });
    const rawQr = (() => {
      const ref = 'REFSLIPPROOF99';
      const sub = `0006000001010301402${String(ref.length).padStart(2, '0')}${ref}`;
      const body = `00${String(sub.length).padStart(2, '0')}${sub}5102TH540539.009104`;
      let crc = 0xFFFF;
      for (let i = 0; i < body.length; i++) {
        crc ^= body.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) crc = (crc & 0x8000) ? (((crc << 1) ^ 0x1021) & 0xFFFF) : ((crc << 1) & 0xFFFF);
      }
      return body + crc.toString(16).toUpperCase().padStart(4, '0');
    })();
    const resSlip = store.payOrderWithSlip(order2.ref, rawQr, { configured: false }, '/uploads/proof_123.png');
    assert.equal(resSlip.order.slipImageUrl, '/uploads/proof_123.png');
    assert.equal(resSlip.order.slipRef, 'REFSLIPPROOF99');
    assert.ok(resSlip.order.slipBank.length > 0);
    const badSlipOrder = store.createWebOrder({ productId: 'nitro_promo_pack', source: 'stock', contact: '@c3' });
    const rawQr2 = (() => {
      const ref = 'REFSLIPUNSAFE1';
      const sub = `0006000001010301402${String(ref.length).padStart(2, '0')}${ref}`;
      const body = `00${String(sub.length).padStart(2, '0')}${sub}5102TH540539.009104`;
      let crc = 0xFFFF;
      for (let i = 0; i < body.length; i++) {
        crc ^= body.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) crc = (crc & 0x8000) ? (((crc << 1) ^ 0x1021) & 0xFFFF) : ((crc << 1) & 0xFFFF);
      }
      return body + crc.toString(16).toUpperCase().padStart(4, '0');
    })();
    const badSlipRes = store.payOrderWithSlip(badSlipOrder.ref, rawQr2, { configured: false }, 'https://evil.test/x.png');
    assert.equal(badSlipRes.order.slipImageUrl, '');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('payOrderWithSlip supports manual image fallback when QR is unreadable, rejects empty payload, and payOrderWithWallet หักกระเป๋าเซิร์ฟเท่านั้น เงินเว็บไม่ถูกหักเอง', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const guildId = '777777777777777777';
    const roleId = '888888888888888888';
    const buyerId = '123456789012345678';
    store.adjustBotBalance(buyerId, 500);
    store.saveGuildSettings(guildId, {
      walletPhone: '0961112222',
      roleShopItems: [{ roleId, title: 'VIP Guild', price: 79, description: 'ยศ' }]
    });

    const guildOrder = store.createGuildRoleOrder({
      guildId,
      roleId,
      contact: '@fan',
      discordUserId: buyerId
    });

    assert.throws(() => store.payOrderWithWallet(guildOrder.ref, buyerId), /เงินในกระเป๋าเซิร์ฟนี้ไม่พอ/);

    // Missing QR and not manual fallback -> throws
    assert.throws(() => store.payOrderWithSlip(guildOrder.ref, '', { configured: false }, '/uploads/cropped.jpg', false));

    // Manual image fallback -> marks pending_review with slip_image_url
    const manualRes = store.payOrderWithSlip(guildOrder.ref, '', { configured: false }, '/uploads/cropped_slip.jpg', true);
    assert.equal(manualRes.pendingReview, true);
    assert.equal(manualRes.order.status, 'pending_review');
    assert.equal(manualRes.order.slipImageUrl, '/uploads/cropped_slip.jpg');
    assert.equal(manualRes.order.slipBank, 'รอตรวจรูปสลิป');
    assert.ok(manualRes.order.slipRef.startsWith('MANUAL-'));
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('createVerifiedReview enforces paid/delivered status and order secret/owner before listing reviews', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const order = store.createWebOrder({
      source: 'stock',
      productId: 'studio_card_set',
      contact: '@happybuyer',
      discordUserId: '333333333333333333'
    });

    // Unpaid order cannot review
    assert.throws(() => store.createVerifiedReview({
      orderRef: order.ref,
      receiptSecret: order.receiptSecret,
      rating: 5,
      comment: 'ส่งไวมากครับ'
    }), /จ่ายเงินหรือรับของแล้ว/);

    // ต้องจ่ายครบก่อนส่งมอบ (ล็อกส่งมอบออเดอร์ที่ยังไม่ชำระ)
    assert.throws(() => store.fulfillWebOrder(order.ref, 'delivered'), /ยังจ่ายไม่ครบ/);
    store.adjustBotBalance('333333333333333333', 100);
    store.payOrderWithWallet(order.ref, '333333333333333333');

    // Wrong secret / different user cannot review
    assert.throws(() => store.createVerifiedReview({
      orderRef: order.ref,
      receiptSecret: 'wrong-secret',
      discordUserId: '444444444444444444',
      rating: 5,
      comment: 'ส่งไวมากครับ'
    }), /ใส่รหัสใบเสร็จ/);

    // Valid secret posts review cleanly
    const created = store.createVerifiedReview({
      orderRef: order.ref,
      receiptSecret: order.receiptSecret,
      authorName: 'น้องแมว',
      rating: 5,
      comment: 'งานสวย ส่งไว จัดห้องให้เรียบร้อยเลยครับ'
    });
    assert.equal(created.orderRef, order.ref);
    assert.equal(created.rating, 5);

    // Duplicate review for same order is blocked
    assert.throws(() => store.createVerifiedReview({
      orderRef: order.ref,
      receiptSecret: order.receiptSecret,
      rating: 4,
      comment: 'รีวิวซ้ำ'
    }), /ส่งรีวิวไปแล้ว/);

    const list = store.listStoreReviews();
    assert.equal(list.totalReviews, 1);
    assert.equal(list.averageRating, 5);
    assert.equal(list.reviews[0].authorName, 'น้องแมว');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('per-guild coupons stay isolated from main store, loyalty discount auto-applies, and expiring role grants track due expirations', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const guildId = '777777777777777777';
    const roleId = '888888888888888888';
    const buyerId = '555555555555555555';

    store.saveGuildSettings(guildId, {
      walletPhone: '0961112222',
      roleShopItems: [{ roleId, title: 'VIP 30D', price: 100, description: 'VIP รายเดือน', durationDays: 30 }]
    });

    // Guild coupon belongs strictly to guildId
    store.upsertCoupon({ code: 'GUILD20', guildId, discountType: 'percent', discountValue: 20, maxUses: 10 });
    assert.equal(store.listCoupons().length, 0);
    assert.equal(store.listCoupons(guildId).length, 1);
    assert.equal(store.previewCoupon({ code: 'GUILD20', price: 100, guildId: '' }).valid, false);
    assert.equal(store.previewCoupon({ code: 'GUILD20', price: 100, guildId }).finalPrice, 80);

    const roleOrder = store.createGuildRoleOrder({
      guildId,
      roleId,
      contact: '@vipbuyer',
      discordUserId: buyerId,
      couponCode: 'GUILD20'
    });
    assert.equal(roleOrder.price, 80);
    assert.equal(roleOrder.items[0].durationDays, 30);

    // Expiring role grant tracking
    const grant = store.recordRoleGrant({
      guildId,
      discordUserId: buyerId,
      roleId,
      roleTitle: 'VIP 30D',
      orderRef: roleOrder.ref,
      durationDays: 30
    });
    assert.ok(grant && grant.id > 0);
    assert.equal(store.listGuildRoleGrants(guildId).length, 1);
    assert.equal(store.listDueRoleGrants(new Date(Date.now() + 1000).toISOString()).length, 0);
    const dueFuture = store.listDueRoleGrants(new Date(Date.now() + 31 * 86400_000).toISOString());
    assert.equal(dueFuture.length, 1);
    store.markRoleGrantRevoked(grant.id);
    assert.equal(store.listDueRoleGrants(new Date(Date.now() + 31 * 86400_000).toISOString()).length, 0);

    // Loyalty auto-discount on main store once buyer passes Silver threshold (300 THB)
    store.adjustBotBalance(buyerId, 1000);
    for (let i = 0; i < 4; i++) {
      const o = store.createWebOrder({ source: 'stock', productId: 'server_pro_bundle', contact: '@loyal', discordUserId: buyerId });
      store.payOrderWithWallet(o.ref, buyerId);
    }
    const loyalty = store.getUserLoyalty(buyerId);
    assert.equal(loyalty.tier, 'silver');
    assert.equal(loyalty.discountPercent, 3);

    const spoofedOrder = store.createWebOrder({ source: 'stock', productId: 'studio_card_set', contact: '@spoofer', discordUserId: buyerId, verifiedDiscord: false });
    assert.equal(spoofedOrder.couponCode, '');
    assert.equal(spoofedOrder.discountAmount, 0);

    const nextOrder = store.createWebOrder({ source: 'stock', productId: 'studio_card_set', contact: '@loyal', discordUserId: buyerId, verifiedDiscord: true });
    assert.equal(nextOrder.couponCode, 'VIP_SILVER');
    assert.equal(nextOrder.discountAmount, 2.07);
    assert.equal(nextOrder.price, 66.93);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('flash sale pricing, 50% service deposit, referral 5% cashback, and 1-click wallet refund work end to end', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const referrerId = '911111111111111111';
    const buyerId = '922222222222222222';
    const friendId = '933333333333333333';
    const refProfile = store.getOrCreateReferralProfile(referrerId);
    assert.ok(refProfile.code.startsWith('MV'));

    // Flash sale product
    store.upsertStockProduct({
      id: 'flash_vip_pkg',
      title: 'Flash VIP Pack',
      category: 'service',
      price: 200,
      flashSalePrice: 120,
      flashSaleEndsAt: new Date(Date.now() + 3600_000).toISOString(),
      warrantyDays: 14,
      unlimited: true,
      description: 'Test'
    });

    store.adjustBotBalance(buyerId, 500);
    const depositOrder = store.createWebOrder({
      source: 'stock',
      productId: 'flash_vip_pkg',
      contact: '@buyer',
      discordUserId: buyerId,
      giftDiscordId: friendId,
      giftMessage: 'Happy Birthday!',
      referralCode: refProfile.code,
      paymentPlan: 'deposit_50'
    });
    assert.equal(depositOrder.fullPrice, 120);
    assert.equal(depositOrder.price, 60);
    assert.equal(depositOrder.giftDiscordId, friendId);

    // Pay first 50% deposit
    const afterDep = store.payOrderWithWallet(depositOrder.ref, buyerId);
    assert.equal(afterDep.order.status, 'paid');
    assert.equal(afterDep.order.depositPaid, true);
    assert.equal(afterDep.order.price, 120);
    assert.equal(afterDep.order.paidAmount, 60);
    assert.equal(afterDep.balance, 440);

    // Referrer earned 5% of initial 60 THB = 3 THB
    assert.equal(store.getUserBalance(referrerId), 3);

    // Pay remaining 50% balance -> delivered
    const afterFull = store.payOrderWithWallet(depositOrder.ref, buyerId);
    assert.equal(afterFull.order.status, 'delivered');
    assert.equal(afterFull.order.paidAmount, 120);
    assert.equal(afterFull.balance, 380);

    // 1-Click refund to wallet returns full 120 THB
    const refunded = store.refundOrderToWallet(depositOrder.ref, 'เปลี่ยนแพ็กเกจ');
    assert.equal(refunded.refundAmount, 120);
    assert.equal(refunded.balance, 500);
    assert.equal(refunded.order.status, 'cancelled');
    assert.ok(refunded.order.refundedAt.length > 0);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('warranty claims, minigame rewards, ticket transcript saving, and backup dry-run/restore behave safely', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const uid = '944444444444444444';
    store.upsertStockProduct({
      id: 'key_warranty_item',
      title: 'Nitro Key',
      category: 'nitro',
      price: 50,
      warrantyDays: 7,
      unlimited: false,
      items: ['KEY-001', 'KEY-002'],
      description: 'Test key'
    });
    store.adjustBotBalance(uid, 200);
    const order = store.createWebOrder({
      source: 'stock',
      productId: 'key_warranty_item',
      contact: '@claimer',
      discordUserId: uid
    });
    const paid = store.payOrderWithWallet(order.ref, uid);
    assert.equal(paid.order.deliveredItem, 'KEY-001');

    const claim = store.submitWarrantyClaim({
      orderRef: order.ref,
      discordUserId: uid,
      reason: 'คีย์ใช้งานไม่ได้ขึ้น invalid',
      proofUrl: '/uploads/proof_err.png'
    });
    assert.equal(claim.status, 'open');

    const resolved = store.resolveWarrantyClaim({ claimId: claim.id, action: 'approve_auto' });
    assert.equal(resolved.claim.status, 'replaced');
    assert.equal(resolved.claim.replacementKey, 'KEY-002');
    assert.ok(resolved.order.deliveredItem.includes('KEY-002'));

    // Minigame play requires signed one-time play token for skill modes & enforces minimum elapsed duration
    assert.throws(() => store.completeMinigamePlay({
      discordUserId: uid,
      sessionKey: 'sess_test',
      gameMode: 'star_catcher',
      score: 480,
      combo: 12
    }));

    const tok = store.issueMinigamePlayToken({
      discordUserId: uid,
      sessionKey: 'sess_test',
      gameMode: 'star_catcher'
    });
    // Backdate started_at by 10s to simulate real play duration
    store.db.prepare('UPDATE minigame_play_tokens SET started_at = ? WHERE nonce = ?')
      .run(Date.now() - 10_000, tok.playToken);

    const play = store.completeMinigamePlay({
      discordUserId: uid,
      sessionKey: 'sess_test',
      gameMode: 'star_catcher',
      score: 480,
      combo: 12,
      playToken: tok.playToken
    });
    assert.ok(play.rewardCode.startsWith('GAME-'));
    assert.equal(play.walletCredited, 5);
    assert.equal(store.listMinigameLeaderboard()[0].bestScore, 480);

    // Cross-device coupon wallet auto-saved the issued GAME coupon with live status
    const saved = store.listUserSavedCoupons(uid);
    assert.equal(saved[0].code, play.rewardCode);
    assert.equal(saved[0].valid, true);
    assert.equal(saved[0].maxDiscount, 35);

    // Guest play falls back to safe practiceOnly (0 credit, no coupon minted)
    const guestSpin = store.completeMinigamePlay({
      discordUserId: '',
      sessionKey: 'guest_abc',
      gameMode: 'lucky_spin',
      score: 9999,
      combo: 99
    });
    assert.equal(guestSpin.practiceOnly, true);
    assert.equal(guestSpin.rewardCode, '');
    assert.equal(guestSpin.walletCredited, 0);
    assert.ok(guestSpin.spinOutcome && typeof guestSpin.spinOutcome.sliceIndex === 'number');

    // Admin overview & expired GAME coupon cleanup work cleanly
    const overview = store.getAdminArcadeOverview();
    assert.ok(overview.todayStats.totalPlays >= 2);
    assert.equal(overview.todayStats.totalWalletCredited, 5);
    store.db.prepare('UPDATE coupons SET used_count = max_uses WHERE code = ?').run(play.rewardCode);
    assert.equal(store.listUserSavedCoupons(uid)[0].status, 'used');
    const cleaned = store.cleanupExpiredGameCoupons();
    assert.equal(cleaned.deletedCount, 1);

    // Emergency kill switch disables new plays immediately
    store.saveArcadeConfig({ ...overview.config, enabled: false });
    assert.throws(() => store.completeMinigamePlay({
      discordUserId: uid,
      sessionKey: 'sess_test',
      gameMode: 'lucky_spin'
    }));
    store.saveArcadeConfig({ ...overview.config, enabled: true });

    // Ticket open + close transcript
    store.recordTicketOpen({
      guildId: '777777777777777777',
      channelId: '666666666666666666',
      openerId: uid,
      openerTag: 'claimer#0001',
      topic: 'ขอเปลี่ยนคีย์'
    });
    store.recordTicketClosed('666666666666666666', {
      closedBy: 'Owner#0001',
      transcript: [
        { authorTag: 'claimer#0001', authorId: uid, isBot: false, content: 'สวัสดีครับ', createdAt: new Date().toISOString() },
        { authorTag: 'meovv', authorId: '1', isBot: true, content: 'รับเรื่องแล้ว', createdAt: new Date().toISOString() }
      ]
    });
    const t = store.getTicketByChannelId('666666666666666666');
    assert.equal(t.status, 'closed');
    assert.equal(t.closedBy, 'Owner#0001');
    assert.equal(t.transcript.length, 2);

    // Backup dry-run vs apply
    const snap = store.exportBackupSnapshot();
    const dry = store.previewOrRestoreBackup(snap, false);
    assert.equal(dry.applied, false);
    assert.ok(dry.summary.stockCount >= 1);

    const applied = store.previewOrRestoreBackup(snap, true);
    assert.equal(applied.applied, true);
    assert.ok(applied.summary.restoredStock >= 1);

    // Economy config controls check-in schedule and referral rate live
    const savedEcon = store.saveEconomyConfig({
      checkinEnabled: true,
      checkinSchedule: [5, 5, 5, 5, 5, 5, 25],
      referralEnabled: true,
      referralRatePercent: 10,
      referralMinOrder: 20,
      referralMaxPayout: 100
    });
    assert.equal(savedEcon.checkinSchedule[0], 5);
    assert.equal(savedEcon.referralRatePercent, 10);
    const chk = store.claimDailyCheckin(uid);
    assert.equal(chk.rewardAmount, 5);

    // Player Arcade profile returns live quota, rank, and missions
    const profile = store.getPlayerArcadeProfile({ discordUserId: uid, sessionKey: 'sess_test' });
    assert.equal(profile.authenticated, true);
    assert.equal(profile.checkedInToday, true);
    assert.ok(profile.missions.length === 4);

    // Dead coupon bulk cleanup removes missing/expired codes cleanly
    store.saveUserCoupon(uid, { code: 'DEAD-CODE-99', label: 'expired', source: 'arcade', discountValue: 10 });
    const deadCleaned = store.cleanupUserDeadCoupons(uid);
    assert.ok(deadCleaned.removedCount >= 1);

    // Arcade ban forces practiceOnly mode cleanly without crashing, CSV export & play deletion work
    const bannedUid = '555555555555555555';
    store.upsertArcadeBan({ discordUserId: bannedUid, reason: 'ลองระงับ', bannedBy: 'owner' });
    assert.equal(store.listArcadeBans().length, 1);
    const bannedSpin = store.completeMinigamePlay({ discordUserId: bannedUid, sessionKey: 'sess_ban', gameMode: 'lucky_spin' });
    assert.equal(bannedSpin.practiceOnly, true);
    assert.equal(bannedSpin.walletCredited, 0);
    assert.equal(bannedSpin.rewardCode, '');
    store.removeArcadeBan(bannedUid);
    assert.equal(store.listArcadeBans().length, 0);

    const csv = store.exportArcadePlaysCsv(50);
    assert.ok(csv.includes('Play ID'));
    const latestPlay = store.getAdminArcadeOverview().recentPlays[0];
    assert.equal(store.deleteArcadePlay(latestPlay.id), true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('store.recordWalletTransaction is exported and records admin credit/debit ledger entries', () => {
  const { rootDir, store } = makeTempStore();
  try {
    assert.equal(typeof store.recordWalletTransaction, 'function');
    const uid = '1277943229492494359';
    const out = store.adjustBotBalance(uid, 500);
    store.recordWalletTransaction({
      discordUserId: uid,
      kind: 'admin_credit',
      amount: 500,
      balanceAfter: out.balance,
      ref: 'ADMIN',
      note: 'แอดมินปรับยอดเครดิตหน้าร้าน'
    });
    const tx = store.listWalletTransactions(uid, 10);
    assert.equal(tx.length, 1);
    assert.equal(tx[0].kind, 'admin_credit');
    assert.equal(tx[0].amount, 500);
    assert.equal(tx[0].balanceAfter, 500);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('deleteCommunityTemplate enforces author/owner permission and listCommunityTemplates hides raw authorId', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const authorId = '111111111111111111';
    const otherId = '222222222222222222';
    const tpl = store.publishCommunityTemplate({
      kind: 'blueprint',
      title: 'Test Shop Blueprint',
      description: 'Shared by author',
      authorTag: 'tester',
      authorId,
      payload: {
        name: 'Test Shop',
        themeColor: '#e12d84',
        cats: [{ name: 'General', chs: [{ name: 'chat', type: 'text', access: 'public' }] }],
        roles: [{ name: 'Member', color: '#ffffff', perm: 'member' }]
      }
    });
    assert.equal(tpl.canDelete, true);
    assert.equal(Object.hasOwn(tpl, 'authorId'), false);

    // กดแชร์ซ้ำชื่อกับเนื้อหาเดิมเป๊ะ คืนรายการเดิม ไม่สร้างแถวซ้ำ
    const again = store.publishCommunityTemplate({
      kind: 'blueprint',
      title: 'Test Shop Blueprint',
      description: 'Shared by author',
      authorTag: 'tester',
      authorId,
      payload: {
        name: 'Test Shop',
        themeColor: '#e12d84',
        cats: [{ name: 'General', chs: [{ name: 'chat', type: 'text', access: 'public' }] }],
        roles: [{ name: 'Member', color: '#ffffff', perm: 'member' }]
      }
    });
    assert.equal(again.id, tpl.id);
    assert.equal(again.duplicate, true);
    assert.equal(store.listCommunityTemplates('blueprint').length, 1);

    const guestView = store.listCommunityTemplates('blueprint', { viewerUserId: '', viewerIsAdmin: false });
    assert.equal(guestView[0].canDelete, false);
    assert.equal(Object.hasOwn(guestView[0], 'authorId'), false);

    const authorView = store.listCommunityTemplates('blueprint', { viewerUserId: authorId, viewerIsAdmin: false });
    assert.equal(authorView[0].canDelete, true);

    const adminView = store.listCommunityTemplates('blueprint', { viewerUserId: otherId, viewerIsAdmin: true });
    assert.equal(adminView[0].canDelete, true);

    assert.equal(store.deleteCommunityTemplate('tpl_missing', { actorId: authorId, isOwner: false }).status, 404);
    assert.equal(store.deleteCommunityTemplate(tpl.id, { actorId: otherId, isOwner: false }).status, 403);
    assert.equal(store.deleteCommunityTemplate(tpl.id, { actorId: '', isOwner: false }).status, 403);

    const deletedByAuthor = store.deleteCommunityTemplate(tpl.id, { actorId: authorId, isOwner: false });
    assert.equal(deletedByAuthor.ok, true);
    assert.equal(store.listCommunityTemplates('blueprint').length, 0);

    const tpl2 = store.publishCommunityTemplate({
      kind: 'card',
      title: 'Admin Removable Card',
      authorTag: 'tester',
      authorId,
      payload: { title: 'Hello', description: 'Card body', color: '#e12d84' }
    });
    const deletedByAdmin = store.deleteCommunityTemplate(tpl2.id, { actorId: otherId, isOwner: true });
    assert.equal(deletedByAdmin.ok, true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ensureVoiceChannelsWhenRequested adds voice channels when requested and leaves non-voice prompts intact', () => {
  const baseBp = {
    name: 'Shop Server',
    themeColor: '#e12d84',
    cats: [{ name: 'General', chs: [{ name: 'chat', type: 'text', access: 'public' }] }],
    roles: []
  };

  const untouched = ensureVoiceChannelsWhenRequested(baseBp, 'ร้านค้าขายคีย์และประกาศข่าว');
  assert.equal(
    untouched.cats.flatMap(c => c.chs).filter(ch => ch.type === 'voice').length,
    0
  );

  const withVoice3 = ensureVoiceChannelsWhenRequested(baseBp, 'เซิร์ฟเวอร์เกมและห้องเสียง 3 ห้อง');
  assert.equal(
    withVoice3.cats.flatMap(c => c.chs).filter(ch => ch.type === 'voice').length,
    3
  );

  const withVoiceDefault = ensureVoiceChannelsWhenRequested(baseBp, 'community with voice lounge');
  assert.ok(
    withVoiceDefault.cats.flatMap(c => c.chs).filter(ch => ch.type === 'voice').length >= 2
  );
});

test('createWebOrder blocks unverified or sub-baht decos prices and blocks double delivery', () => {
  const { rootDir, store } = makeTempStore();
  try {
    assert.throws(() => store.createWebOrder({
      source: 'decos',
      productId: '1580752143046938785',
      decosName: 'Tampered Frame',
      decosPrice: 0.01,
      contact: '@attacker'
    }));

    assert.throws(() => store.createWebOrder({
      source: 'decos',
      productId: '1580752143046938785',
      decosName: 'Tampered Frame',
      decosPrice: 0.5,
      serverVerifiedPrice: true,
      contact: '@attacker'
    }));

    const validDecos = store.createWebOrder({
      source: 'decos',
      productId: '1580752143046938785',
      decosName: 'Verified Frame',
      decosPrice: 83,
      serverVerifiedPrice: true,
      contact: '@buyer'
    });
    assert.equal(validDecos.price, 83);

    const uid = '911111111111111111';
    store.adjustBotBalance(uid, 200);
    const stockOrder = store.createWebOrder({
      source: 'stock',
      productId: 'server_pro_bundle',
      contact: '@buyer',
      discordUserId: uid,
      verifiedDiscord: true
    });
    store.payOrderWithWallet(stockOrder.ref, uid);
    assert.throws(() => store.recordVoucherOrderPayment(stockOrder.ref, 100, 'DUP_CODE', 'voucher'));
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});


test('admin safety: unpaid order cannot be marked delivered or paid, free order can', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const order = store.createWebOrder({
      source: 'stock', productId: 'nitro_promo_pack', contact: '@unpaid'
    });
    assert.throws(() => store.fulfillWebOrder(order.ref, 'delivered'), /ยังจ่ายไม่ครบ/);
    assert.throws(() => store.fulfillWebOrder(order.ref, 'paid'), /ยังจ่ายไม่ครบ/);
    assert.throws(() => store.deliverExternalWebOrder(order.ref, 'KEY'), /ยังจ่ายไม่ครบ/);
    const still = store.getOrderRaw(order.ref);
    assert.equal(still.status, 'pending_payment');
    assert.equal(still.paidAmount, 0);
    // สต็อกต้องไม่ถูกตัดเมื่อส่งมอบไม่ผ่าน
    const nitro = store.listAdminStock().find(p => p.id === 'nitro_promo_pack');
    assert.equal(nitro.items.length, 3);
    assert.ok(nitro.items.every(k => /^MEOVV-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(k)));

    store.upsertStockProduct({ id: 'free_pack', title: 'ของฟรี', price: 0, items: [], unlimited: true });
    const freeOrder = store.createWebOrder({ source: 'stock', productId: 'free_pack', contact: '@free' });
    assert.equal(store.fulfillWebOrder(freeOrder.ref, 'delivered').status, 'delivered');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('admin safety: generateCount and generate-keys append random keys, masked save keeps real keys', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const created = store.upsertStockProduct({
      id: 'gen_pack', title: 'แพ็กสุ่มคีย์', price: 10, items: [], generateCount: 5
    });
    assert.equal(created.items.length, 5);
    assert.equal(new Set(created.items).size, 5);
    assert.ok(created.items.every(k => /^MEOVV-[A-Z2-9-]{19}$/.test(k)));

    const out = store.generateStockKeysForProduct('gen_pack', 3);
    assert.equal(out.generatedCount, 3);
    assert.equal(out.product.items.length, 8);
    assert.equal(new Set(out.product.items).size, 8);

    // ส่งรายการแบบ mask กลับมาบันทึก (ฟอร์มแอดมิน) ต้องไม่ทับคีย์จริง
    const maskedItems = out.product.items.map(k => `••••••••${k.slice(-4)}`);
    const saved = store.upsertStockProduct({
      id: 'gen_pack', title: 'แพ็กสุ่มคีย์ (แก้ชื่อ)', price: 12, items: maskedItems
    });
    assert.deepEqual(saved.items, out.product.items);

    // mask ที่ไม่ตรงสต็อกเดิมต้องถูกปฏิเสธ
    assert.throws(() => store.upsertStockProduct({
      id: 'gen_pack', title: 'x', price: 1, items: ['••••••••ZZZZ']
    }), /ปิดบัง/);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('admin safety: public order lookup without secret leaks no customer data', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const order = store.createWebOrder({
      source: 'stock', productId: 'nitro_promo_pack', contact: '@secretbuyer',
      discordUserId: '123456789012345678'
    });
    assert.match(order.ref, /^MV-[A-F0-9]{10}$/);
    assert.equal(order.receiptSecret.length, 32);

    const anon = store.getPublicOrderByRef(order.ref, '', '');
    assert.equal(anon.authorized, false);
    assert.equal(anon.title, undefined);
    assert.equal(anon.price, undefined);
    assert.equal(anon.giftDiscordId, undefined);
    assert.equal(anon.deliveredItem, null);

    const wrong = store.getPublicOrderByRef(order.ref, 'wrong-secret', '');
    assert.equal(wrong.authorized, false);
    assert.equal(wrong.title, undefined);

    const bySecret = store.getPublicOrderByRef(order.ref, order.receiptSecret, '');
    assert.equal(bySecret.authorized, true);
    assert.ok(bySecret.title);
    const byOwner = store.getPublicOrderByRef(order.ref, '', '123456789012345678');
    assert.equal(byOwner.authorized, true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('admin safety: analytics chart includes today in Bangkok time', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const uid = '123456789012345678';
    store.adjustBotBalance(uid, 100);
    const order = store.createWebOrder({
      source: 'stock', productId: 'nitro_promo_pack', contact: '@today', discordUserId: uid
    });
    store.payOrderWithWallet(order.ref, uid);
    const snap = store.getAnalyticsSnapshot();
    assert.equal(snap.dailySeries.length, 7);
    assert.equal(snap.today.revenue, 39);
    assert.equal(snap.todayRevenue, 39);
    assert.equal(snap.chart[6].revenue, 39);
    assert.equal(snap.chart[6].date, snap.today.date);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('undo คืนจริง: ลบคะแนน Arcade แล้วคืนแถวเดิม id เดิม กดซ้ำไม่ซ้ำ', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const info = store.db.prepare(`INSERT INTO minigame_plays
      (discord_user_id, session_key, game_mode, score, combo, reward_type, reward_value, reward_code, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('123456789012345678', 'sess_undo', 'star_catcher', 480, 12, 'xp', 40, '', '2026-12-20T00:00:00.000Z');
    const playId = Number(info.lastInsertRowid);
    assert.equal(store.deleteArcadePlay(playId), true);
    assert.equal(store.db.prepare('SELECT id FROM minigame_plays WHERE id = ?').get(playId), undefined);
    assert.equal(store.deleteArcadePlay(playId), false);

    const restored = store.restoreArcadePlay(playId);
    assert.equal(restored.ok, true);
    assert.equal(restored.restored, true);
    const row = store.db.prepare('SELECT * FROM minigame_plays WHERE id = ?').get(playId);
    assert.equal(row.score, 480);
    assert.equal(row.combo, 12);
    assert.equal(row.session_key, 'sess_undo');
    assert.equal(row.created_at, '2026-12-20T00:00:00.000Z');

    const again = store.restoreArcadePlay(playId);
    assert.equal(again.ok, true);
    assert.equal(again.alreadyRestored, true);
    assert.equal(store.db.prepare('SELECT COUNT(*) AS c FROM minigame_plays WHERE id = ?').get(playId).c, 1);
    assert.equal(store.restoreArcadePlay(999999).ok, false);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('undo คืนจริง: ปฏิเสธเคลมแล้วคืนเป็น open ตรวจใหม่และอนุมัติได้', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const uid = '123456789012345678';
    store.upsertStockProduct({
      id: 'undo_warranty_item', title: 'Undo Warranty', category: 'digital',
      price: 100, items: ['KEY-UNDO-1', 'KEY-UNDO-2'], warrantyDays: 30
    });
    store.adjustBotBalance(uid, 200);
    const order = store.createWebOrder({
      source: 'stock', productId: 'undo_warranty_item', contact: '@undo', discordUserId: uid
    });
    store.payOrderWithWallet(order.ref, uid);
    const claim = store.submitWarrantyClaim({
      orderRef: order.ref, discordUserId: uid, reason: 'คีย์ใช้งานไม่ได้'
    });
    const rejected = store.resolveWarrantyClaim({
      claimId: claim.id, action: 'reject', adminNote: 'หลักฐานไม่พอ'
    });
    assert.equal(rejected.claim.status, 'rejected');
    assert.throws(
      () => store.resolveWarrantyClaim({ claimId: claim.id, action: 'reject' }),
      /ปฏิเสธคำขอเคลมไปแล้ว.*กดซ้ำไม่ได้/);

    const reopened = store.reopenRejectedWarrantyClaim(claim.id);
    assert.equal(reopened.ok, true);
    assert.equal(reopened.claim.status, 'open');
    assert.equal(reopened.claim.adminNote, '');
    assert.equal(reopened.claim.resolvedAt, '');
    const again = store.reopenRejectedWarrantyClaim(claim.id);
    assert.equal(again.alreadyRestored, true);

    // ตรวจใหม่หลังคืนค่า: อนุมัติส่งคีย์ทดแทนได้จริง
    const approved = store.resolveWarrantyClaim({ claimId: claim.id, action: 'approve_auto' });
    assert.equal(approved.claim.status, 'replaced');
    assert.throws(
      () => store.resolveWarrantyClaim({ claimId: claim.id, action: 'approve_auto' }),
      /เปลี่ยนคีย์ทดแทนให้แล้ว.*กดซ้ำไม่ได้/);
    // ปิดงานแบบ replaced แล้วคืนจากการปฏิเสธไม่ได้
    assert.equal(store.reopenRejectedWarrantyClaim(claim.id).ok, false);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('undo ปิด Ticket: claim กันสร้างห้องซ้ำ เปิดกลับชี้ห้องใหม่ กดซ้ำเจอห้องเดิม', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const guildId = '777777777777777777';
    const oldChannel = '666666666666666666';
    const newChannel = '888888888888888888';
    store.recordTicketOpen({
      guildId, channelId: oldChannel, openerId: '123456789012345678',
      openerTag: 'claimer#0001', topic: 'ขอเปลี่ยนคีย์'
    });
    store.recordTicketClosed(oldChannel, { closedBy: 'Owner#0001', transcript: [] });

    const claim1 = store.claimTicketReopen(oldChannel);
    assert.equal(claim1.ok, true);
    assert.equal(claim1.alreadyOpen, false);
    // คำขอแข่งกันตัวที่สอง claim ไม่ได้ จึงไม่สร้างห้องซ้ำ
    assert.equal(store.claimTicketReopen(oldChannel).ok, false);

    // เปิดกลับพัง: คืน closed แล้ว claim ใหม่ได้
    store.cancelTicketReopen(oldChannel);
    assert.equal(store.getTicketByChannelId(oldChannel).status, 'closed');
    assert.equal(store.claimTicketReopen(oldChannel).ok, true);

    const reopened = store.completeTicketReopen(oldChannel, newChannel);
    assert.equal(reopened.status, 'open');
    assert.equal(reopened.channelId, newChannel);
    assert.equal(reopened.closedBy, '');
    // กดเลิกทำซ้ำด้วยห้องเดิม: เจอแถวเดิม alreadyOpen ไม่สร้างห้องอีก
    const again = store.claimTicketReopen(oldChannel);
    assert.equal(again.ok, true);
    assert.equal(again.alreadyOpen, true);
    assert.equal(again.ticket.channelId, newChannel);
    assert.equal(store.listTickets(guildId).length, 1);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ออเดอร์จำลองจากเครดิต TEST: ไม่นับยอดขาย/ยอดซื้อสะสม/สถิติ แต่แพ็ก Pro เปิดสิทธิ์และบัตรโชว์วันหมดอายุ', async () => {
  const { createPlanManager } = await import('./plans.js');
  const { rootDir, store } = makeTempStore();
  try {
    const uid = '123456789012345678';
    const guildId = '777777777777777777';
    // แอดมินเติมเครดิตจำลองติดป้าย TEST ฿200
    const credited = store.adjustBotBalance(uid, 200);
    store.recordWalletTransaction({
      discordUserId: uid, kind: 'admin_credit', amount: 200,
      balanceAfter: credited.balance, ref: 'ADMIN', note: 'TEST เติมเครดิตจำลองตรวจระบบเงิน'
    });
    assert.equal(store.testCreditBalance(uid), 200);

    store.upsertCoupon({ code: 'WELCOME10', discountType: 'percent', discountValue: 10, minSpend: 0, maxUses: 50, active: true });
    // ส่วนลดคำนวณตามยอดปัจจุบัน: ตะกร้า 149 ลด 14.9 พอยอดเหลือ 39 ต้องลด 3.9 ไม่ติดยอดเก่า
    assert.equal(store.previewCoupon({ code: 'WELCOME10', price: 149 }).discountAmount, 14.9);
    assert.equal(store.previewCoupon({ code: 'WELCOME10', price: 39 }).discountAmount, 3.9);

    const order = store.createWebOrder({
      source: 'stock', productId: 'plan_pro_30d', contact: '@tester',
      discordUserId: uid, verifiedDiscord: true, couponCode: 'WELCOME10',
      note: `Guild:${guildId}`
    });
    assert.equal(order.price, 134.1);
    assert.equal(order.isTest, false);

    const paid = store.payOrderWithWallet(order.ref, uid);
    assert.equal(paid.testCreditUsed, 134.1);
    assert.equal(paid.balance, 65.9);
    assert.equal(paid.order.isTest, true);
    assert.match(paid.order.testReason, /เครดิตจำลอง.*ไม่มีเงินจริง/);
    assert.equal(store.testCreditBalance(uid), 65.9);

    // ยอดจริงต้องไม่ขยับเลย ส่วนยอดจำลองแยกให้เห็น
    const analytics = store.getAnalyticsSnapshot();
    assert.equal(analytics.webRevenue, 0);
    assert.equal(analytics.paidCount, 0);
    assert.equal(analytics.totalOrders, 0);
    assert.deepEqual(analytics.testOrders, { totalOrders: 1, paidCount: 1, revenue: 134.1 });
    assert.equal(store.getPublicStoreStats().completedOrders, 0);
    assert.equal(store.listOrdersByTestFlag(true).length, 1);
    assert.equal(store.listOrdersByTestFlag(false).length, 0);
    assert.equal(store.getTestOrderSummary().revenue, 134.1);

    // เปิดสิทธิ์แพ็กจากออเดอร์จำลองได้ (ไว้ตรวจระบบ) บัตรสมาชิกต้องเป็น Pro + วันหมดอายุ
    const plans = createPlanManager(store.db);
    const activated = plans.activateFromOrder({ order: store.getOrderRaw(order.ref) });
    assert.equal(activated.activated, true);
    const loyalty = store.getUserLoyalty(uid);
    assert.equal(loyalty.label, 'สมาชิก Pro');
    assert.equal(loyalty.tier, 'pro');
    assert.equal(loyalty.discountPercent, 3);
    assert.equal(loyalty.planExpiresAt, activated.subscription.expiresAt);
    assert.ok(loyalty.planDaysLeft >= 29);
    // ยอดซื้อสะสมจริงยังเป็น 0 เพราะจ่ายด้วยเครดิตจำลอง
    assert.equal(loyalty.totalSpent, 0);

    // ประวัติคำสั่งซื้อ + เช็กออเดอร์เห็นทั้งป้ายจำลองและข้อมูลแพ็ก
    const history = store.listUserWebOrders(uid);
    assert.equal(history[0].isTest, true);
    assert.equal(history[0].planInfo.memberLabelTh, 'สมาชิก Pro');
    assert.equal(history[0].planInfo.expiresAt, activated.subscription.expiresAt);
    const looked = store.getPublicOrderByRef(order.ref, order.receiptSecret, uid);
    assert.equal(looked.isTest, true);
    assert.equal(looked.planInfo.memberLabelTh, 'สมาชิก Pro');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('โหมดจำลองของเซิร์ฟเวอร์: ออเดอร์ยศติดธงจำลองและไม่นับสถิติเซิร์ฟเวอร์/ร้านหลัก', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const guildId = '777777777777777777';
    const roleId = '888888888888888888';
    store.saveGuildSettings(guildId, {
      walletPhone: '0961112222',
      testMode: true,
      roleShopItems: [{ roleId, title: 'Supporter', price: 49, description: 'ยศผู้สนับสนุน' }]
    });
    const order = store.createGuildRoleOrder({
      guildId, roleId, contact: '@fan', discordUserId: '123456789012345678'
    });
    assert.equal(order.isTest, true);
    assert.match(order.testReason, /โหมดจำลอง/);
    const delivered = store.recordVoucherOrderPayment(order.ref, 49, 'VOUCHER1', 'voucher');
    assert.equal(delivered.status, 'delivered');
    assert.equal(delivered.isTest, true);

    assert.equal(store.getPublicStoreStats().completedOrders, 0);
    const guildStats = store.getGuildAnalytics(guildId);
    assert.equal(guildStats.revenue, 0);
    assert.equal(guildStats.paidOrders, 0);
    assert.deepEqual(guildStats.testOrders, { totalOrders: 1, paidOrders: 1, revenue: 49 });

    // แอดมินถอดธงย้อนหลังได้ถ้าติดผิด ยอดกลับมานับจริงโดยไม่ลบข้อมูล
    const unmarked = store.markOrderAsTest(order.ref, false);
    assert.equal(unmarked.isTest, false);
    assert.equal(store.getGuildAnalytics(guildId).revenue, 49);
    const remarked = store.markOrderAsTest(order.ref, true, 'ตรวจระบบเงิน');
    assert.equal(remarked.isTest, true);
    assert.equal(store.getGuildAnalytics(guildId).revenue, 0);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ออเดอร์จริงยังนับยอดปกติ และรหัสจ่ายติดป้าย TEST ติดธงจำลองทันที', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const real = store.createWebOrder({ source: 'stock', productId: 'server_pro_bundle', contact: '@buyer' });
    store.recordVoucherOrderPayment(real.ref, real.price, 'VOUCHER-REAL', 'voucher');
    let analytics = store.getAnalyticsSnapshot();
    assert.equal(analytics.webRevenue, real.price);
    assert.equal(analytics.testOrders.totalOrders, 0);

    const testOrder = store.createWebOrder({ source: 'stock', productId: 'server_pro_bundle', contact: '@tester' });
    const paidTest = store.recordVoucherOrderPayment(testOrder.ref, testOrder.price, 'TEST-VOUCHER', 'voucher');
    assert.equal(paidTest.isTest, true);
    analytics = store.getAnalyticsSnapshot();
    assert.equal(analytics.webRevenue, real.price);
    assert.equal(analytics.testOrders.revenue, testOrder.price);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('สั่งสินค้าเดิมซ้ำขณะใบเดิมรอจ่ายได้ใบเดิม แม้คีย์ใหม่และชื่อติดต่อเปลี่ยน', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const uid = '123456789012345678';
    const first = store.createWebOrder({
      source: 'stock', productId: 'nitro_promo_pack', contact: '@buyer',
      discordUserId: uid, verifiedDiscord: true,
      idempotencyKey: 'first-key-1234567890'
    });
    const again = store.createWebOrder({
      source: 'stock', productId: 'nitro_promo_pack', contact: '@buyer-renamed',
      discordUserId: uid, verifiedDiscord: true,
      idempotencyKey: 'second-key-123456789'
    });
    assert.equal(again.ref, first.ref);
    assert.equal(again.duplicate, true);
    // เจ้าของใบเช็กเองได้โดยไม่ใส่รหัสลับ คนอื่นเช็กไม่ได้
    assert.equal(store.getPublicOrderByRef(first.ref, '', uid).authorized, true);
    assert.equal(store.getPublicOrderByRef(first.ref, '', '999999999999999999').authorized, false);
    // ยกเลิกใบเดิมแล้วสั่งใหม่ได้ใบใหม่
    store.fulfillWebOrder(first.ref, 'cancelled');
    const fresh = store.createWebOrder({
      source: 'stock', productId: 'nitro_promo_pack', contact: '@buyer',
      discordUserId: uid, verifiedDiscord: true,
      idempotencyKey: 'third-key-1234567890'
    });
    assert.notEqual(fresh.ref, first.ref);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ออเดอร์จำลองจาก Discord ค้นเจอในแอดมินและหน้าเซิร์ฟ ติดป้ายจำลอง ไม่นับยอดขายจริง', () => {
  const { rootDir, botDir, store } = makeTempStore();
  try {
    const guildId = '111111111111111111';
    const buyerId = '222222222222222222';
    // แผงโหมดจำลองเขียนใบลง cat_cards.db โฟลเดอร์ข้อมูลเดียวกับร้าน
    // คนละไฟล์กับ meovv.db เดิมแอดมินอ่านผิดไฟล์เลยค้นเลข TEST- ไม่เจอ
    const testStore = createTestModeStore({
      dbPath: path.join(botDir, 'XM_DATA', 'cat_cards.db')
    });
    const created = testStore.createTestOrder({
      guildId, buyerId, itemTitle: 'ยศ VIP (จำลอง)', price: 59,
      testModeOn: true, idempotencyKey: 'interaction:admin-search-1'
    });
    assert.equal(created.ok, true);
    const ref = created.order.ref;
    testStore.submitTestSlip({ ref, buyerId, testModeOn: true });
    testStore.decideTestOrder({ ref, guildId, approve: true, actorId: buyerId, testModeOn: true });
    testStore.deliverTestOrder({ ref, guildId, actorId: buyerId, testModeOn: true });

    const adminRow = store.listAdminOrders().find(o => o.ref === ref);
    assert.ok(adminRow, 'แอดมินรวมต้องค้นใบจำลองเจอ');
    assert.equal(adminRow.isTest, true);
    assert.equal(adminRow.paidAmount, 0);
    assert.match(adminRow.statusTh, /จำลอง/);

    const searched = store.searchAdminOrders(ref).find(o => o.ref === ref);
    assert.ok(searched, 'ค้นเลขตรงในแอดมินรวมต้องเจอใบจำลองทันที');
    assert.equal(searched.isTest, true);

    const guildRow = store.listGuildOrders(guildId).find(o => o.ref === ref);
    assert.ok(guildRow, 'หน้าเซิร์ฟต้องค้นใบจำลองของเซิร์ฟนี้เจอ');
    assert.equal(guildRow.isTest, true);
    assert.equal(store.listGuildOrders('999999999999999999').some(o => o.ref === ref), false);

    // ยอดขายจริงไม่ขยับ ใบจำลองอยู่กองจำลองแยกต่างหาก
    const analytics = store.getAnalyticsSnapshot();
    assert.equal(analytics.webRevenue, 0);
    assert.equal(analytics.totalOrders, 0);
    assert.deepEqual(analytics.testOrders, { totalOrders: 1, paidCount: 1, revenue: 59 });
    assert.deepEqual(store.getTestOrderSummary(), {
      totalOrders: 1, paidCount: 1, revenue: 59, realTotalOrders: 0
    });
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ใบจำลองเก่าเกินเพดานค้นเจอ อนุมัติจากเว็บแอดมินได้ กดซ้ำถูกปฏิเสธ ยอดขายจริงไม่ขยับ', async () => {
  const { rootDir, botDir, store } = makeTempStore();
  try {
    const guildId = '111111111111111111';
    const buyerId = '222222222222222222';
    store.saveGuildSettings(guildId, { testMode: true });
    const dbPath = path.join(botDir, 'XM_DATA', 'cat_cards.db');
    createTestModeStore({ dbPath });
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath);
    try {
      const now = Date.now();
      const ins = db.prepare(`INSERT INTO test_orders
        (ref, guild_id, buyer_id, item_title, role_id, price, status, slip_note,
         decided_by, public_channel_id, public_message_id, expires_at, idempotency_key,
         delivered_note, created_at, updated_at)
        VALUES (?, ?, ?, 'ยศ VIP (จำลอง)', '', 59, ?, 'สลิปจำลอง', '', '', '', ?, ?, '', ?, ?)`);
      const oldAt = new Date(now - 30 * 60 * 1000).toISOString();
      const expiresAt = new Date(now + 90 * 60 * 1000).toISOString();
      ins.run('TEST-OLDWEB1', guildId, buyerId, 'slip_submitted', expiresAt, 'old-web-1', oldAt, oldAt);
      for (let i = 0; i < 320; i += 1) {
        const created = new Date(now - 29 * 60 * 1000 + i * 1000).toISOString();
        ins.run(`TEST-NEWWEB${i}`, guildId, buyerId, 'delivered_test', expiresAt, `new-web-${i}`, created, created);
      }
    } finally {
      db.close();
    }

    const searched = store.searchAdminOrders('TEST-OLDWEB1').find(o => o.ref === 'TEST-OLDWEB1');
    assert.ok(searched, 'ค้นเลขใบจำลองเก่าต้องเจอแม้มีใบใหม่กว่าเกินเพดาน');
    assert.equal(searched.status, 'pending_review');
    assert.match(searched.slipRef, /^TEST-SLIP-/);

    const before = store.getAnalyticsSnapshot();
    const decided = store.decideSimulatedSlipForAdmin('TEST-OLDWEB1', {
      approve: true, actorId: '333333333333333333'
    });
    assert.equal(decided.order.status, 'delivered');
    assert.equal(decided.order.rawStatus, 'delivered_test');
    assert.equal(decided.realMoneyMoved, false);
    assert.equal(decided.grantedRole, false);
    assert.throws(
      () => store.decideSimulatedSlipForAdmin('TEST-OLDWEB1', { approve: true }),
      /อนุมัติ.*ไปแล้ว|กดซ้ำไม่ได้/
    );
    assert.throws(
      () => store.decideSimulatedSlipForAdmin('TEST-OLDWEB1', { approve: false }),
      /อนุมัติ.*ไปแล้ว|ซ้ำไม่ได้/
    );
    const after = store.getAnalyticsSnapshot();
    assert.equal(after.webRevenue, before.webRevenue);
    assert.equal(after.totalOrders, before.totalOrders);

    // ใบจำลองฝั่งเว็บก็เดินจากปุ่มแอดมินทางเดียวกัน ส่งสลิป อนุมัติ กดซ้ำไม่ได้
    const webOrder = store.createWebOrder({
      source: 'stock', productId: 'nitro_promo_pack', contact: '@sim',
      discordUserId: buyerId, isTest: true
    });
    const slipped = store.submitSimulatedSlipForAdmin(webOrder.ref, { actorId: '333333333333333333' });
    assert.equal(slipped.order.status, 'pending_review');
    assert.match(slipped.order.slipRef, /^TEST-SLIP-/);
    const webDecided = store.decideSimulatedSlipForAdmin(webOrder.ref, { approve: true });
    assert.equal(webDecided.order.status, 'delivered');
    assert.equal(webDecided.dmOrder.paidAmount, 0);
    assert.throws(
      () => store.decideSimulatedSlipForAdmin(webOrder.ref, { approve: true }),
      /อนุมัติสลิปจำลองไปแล้ว/
    );
    assert.equal(store.getAnalyticsSnapshot().webRevenue, before.webRevenue);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});


test('สั่งแพ็กเดิมซ้ำเซิร์ฟปลายทางเดิมได้ใบเดิม เปลี่ยนเซิร์ฟได้ใบใหม่ไม่ลงผิดเซิร์ฟ', () => {
  const { rootDir, store } = makeTempStore();
  try {
    const uid = '123456789012345678';
    const guildA = '111111111111111111';
    const guildB = '222222222222222222';
    const base = {
      items: [{ source: 'stock', productId: 'ai_pro_250k' }],
      contact: '@buyer', discordUserId: uid, verifiedDiscord: true
    };
    const first = store.createWebOrder({ ...base, guildId: guildA });
    assert.equal(first.guildId, guildA);
    const again = store.createWebOrder({ ...base, guildId: guildA });
    assert.equal(again.ref, first.ref);
    assert.equal(again.duplicate, true);
    const otherGuild = store.createWebOrder({ ...base, guildId: guildB });
    assert.notEqual(otherGuild.ref, first.ref);
    assert.equal(otherGuild.guildId, guildB);
    // แพ็กผูกเซิร์ฟไม่ระบุปลายทางสร้างออเดอร์ไม่ได้ตั้งแต่ต้น
    assert.throws(() => store.createWebOrder({ ...base, guildId: '' }), /ระบุรหัสเซิร์ฟเวอร์/);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
