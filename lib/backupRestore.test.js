import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStoreManager } from './store.js';
import { encryptBackupSnapshot, unwrapBackupSnapshot } from './adminSafety.js';
import { sanitizeBackupSnapshot, summarizeBackupSnapshot } from './backupRestore.js';

// ซ้อมกู้ในเครื่องด้วยข้อมูลจำลองติดป้ายชัดเท่านั้น ตัวเลขทุกตัวเป็น
// ตัวเลขจำลองสำหรับซ้อม ไม่ใช่ยอดเก่าของร้านและไม่นับเป็นยอดขายจริง
const UID = '123456789012345678';
const GUILD_ID = '987654321098765432';
const DRILL_PASSWORD = 'รหัสผ่านจำลองสำหรับซ้อมกู้-1234';
const FAKE_STOCK_KEY = 'คีย์จำลองสำหรับซ้อมกู้-0001';
const FAKE_PAYOUT_NUMBER = '0960000000';

function makeTempStore() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-backup-restore-'));
  const botDir = path.join(rootDir, 'bot');
  fs.mkdirSync(botDir, { recursive: true });
  return { rootDir, store: createStoreManager(rootDir, botDir) };
}

test('ซ้อมกู้ไฟล์สำรองเข้ารหัส: ยอดและออเดอร์จำลองกลับครบ แยกยอดจริงออกจากจำลอง', () => {
  const a = makeTempStore();
  const b = makeTempStore();
  try {
    a.store.upsertStockProduct({
      id: 'drill_simulated_pack',
      title: 'สินค้าจำลองสำหรับซ้อมกู้',
      category: 'digital',
      price: 321,
      items: [FAKE_STOCK_KEY, 'คีย์จำลองสำหรับซ้อมกู้-0002']
    });
    a.store.saveGuildSettings(GUILD_ID, { walletPhone: FAKE_PAYOUT_NUMBER });
    a.store.adjustBotBalance(UID, 1234.5);
    a.store.transferWebToGuildWallet({
      guildId: GUILD_ID,
      userId: UID,
      amount: 234.5,
      idempotencyKey: 'backup-drill-simulated-1'
    });
    assert.equal(a.store.getUserBalance(UID), 1000);

    const realOrder = a.store.createWebOrder({
      source: 'stock',
      productId: 'drill_simulated_pack',
      contact: '@drill-real-label',
      discordUserId: UID
    });
    a.store.db.prepare(
      "UPDATE web_orders SET status = 'paid', paid_amount = 321 WHERE ref = ?"
    ).run(realOrder.ref);
    const simulatedOrder = a.store.createWebOrder({
      source: 'stock',
      productId: 'drill_simulated_pack',
      contact: '@drill-simulated-label',
      discordUserId: UID,
      isTest: true,
      testReason: 'ออเดอร์จำลองสำหรับซ้อมกู้ ไม่นับยอดขายจริง'
    });
    a.store.db.prepare(
      "UPDATE web_orders SET status = 'paid', paid_amount = 321 WHERE ref = ?"
    ).run(simulatedOrder.ref);

    const snap = a.store.exportBackupSnapshot();
    const snapJson = JSON.stringify(snap);
    assert.equal(snap.secretsOmitted, true);
    assert.ok(!snapJson.includes(FAKE_STOCK_KEY), 'คีย์สต็อกต้องไม่ลงไฟล์สำรอง');
    assert.ok(!snapJson.includes(FAKE_PAYOUT_NUMBER), 'เบอร์รับเงินต้องไม่ลงไฟล์สำรอง');
    assert.ok(!snapJson.includes('receiptSecret'), 'รหัสใบเสร็จต้องไม่ลงไฟล์สำรอง');
    assert.equal(snap.orderSalesSummary.realRevenue, 321);
    assert.equal(snap.orderSalesSummary.simulatedRevenue, 321);

    const envelope = encryptBackupSnapshot(snap, DRILL_PASSWORD);
    const envelopeJson = JSON.stringify(envelope);
    assert.ok(!envelopeJson.includes(FAKE_STOCK_KEY));
    assert.ok(!envelopeJson.includes('@drill-real-label'), 'ไฟล์ที่ดาวน์โหลดต้องไม่มีข้อมูลเปล่า');
    assert.throws(
      () => unwrapBackupSnapshot(envelope, 'รหัสผ่านจำลองที่ผิด-9999'),
      /เปิดไฟล์สำรองไม่ได้/
    );

    const unwrapped = unwrapBackupSnapshot(envelope, DRILL_PASSWORD);
    assert.equal(unwrapped.encrypted, true);
    const dry = b.store.previewOrRestoreBackup(unwrapped.snapshot, false);
    assert.equal(dry.summary.orderCount, 2);
    assert.equal(dry.summary.realOrderCount, 1);
    assert.equal(dry.summary.simulatedOrderCount, 1);
    assert.equal(dry.summary.realRevenue, 321);
    assert.equal(dry.summary.simulatedRevenue, 321);
    assert.equal(dry.summary.walletTotalSatang, 100000);
    assert.equal(dry.summary.guildWalletTotalSatang, 23450);
    assert.ok(dry.summary.stockKeysOmitted >= 2);
    assert.equal(dry.summary.stockKeysOmitted, summarizeBackupSnapshot(snap).stockKeysOmitted);
    assert.equal(b.store.getUserBalance(UID), 0, 'ดูตัวอย่างอย่างเดียวห้ามแตะยอดจริง');

    const applied = b.store.previewOrRestoreBackup(unwrapped.snapshot, true);
    assert.equal(applied.summary.restoredOrders, 2);
    assert.equal(applied.summary.restoredWalletAccounts, 1);
    assert.equal(applied.summary.restoredGuildWalletAccounts, 1);
    assert.equal(b.store.getUserBalance(UID), 1000);
    assert.equal(b.store.getWalletBalances(GUILD_ID, UID).guildBalance, 234.5);
    assert.equal(b.store.getOrderRaw(realOrder.ref)?.status, 'paid');
    assert.equal(b.store.getOrderRaw(simulatedOrder.ref)?.isTest, true);
    const restoredProduct = b.store.listAdminStock()
      .find(p => p.id === 'drill_simulated_pack');
    assert.deepEqual(restoredProduct.items, [], 'เครื่องใหม่ได้สินค้าเปล่า เจ้าของเติมคีย์เอง');
    assert.equal(b.store.getGuildSettings(GUILD_ID).walletPhone, '');

    const again = b.store.previewOrRestoreBackup(unwrapped.snapshot, true);
    assert.equal(again.summary.restoredOrders, 0);
    assert.equal(b.store.getUserBalance(UID), 1000);
    assert.equal(b.store.readWebOrders().length, 2);

    // กู้ทับเครื่องเดิมแบบเลิกทำ คีย์สต็อกและเบอร์รับเงินปัจจุบันต้องไม่หาย
    a.store.previewOrRestoreBackup(unwrapped.snapshot, true);
    const sourceProduct = a.store.listAdminStock()
      .find(p => p.id === 'drill_simulated_pack');
    assert.equal(sourceProduct.items.length, 2);
    assert.equal(a.store.getGuildSettings(GUILD_ID).walletPhone, FAKE_PAYOUT_NUMBER);
  } finally {
    fs.rmSync(a.rootDir, { recursive: true, force: true });
    fs.rmSync(b.rootDir, { recursive: true, force: true });
  }
});

test('ไฟล์สำรองรุ่นเก่าที่มีรหัสลับติดมา ต้องตัดทิ้งก่อนกู้และไม่ลดยอดปัจจุบัน', () => {
  const a = makeTempStore();
  const b = makeTempStore();
  try {
    a.store.adjustBotBalance(UID, 777);
    const order = a.store.createWebOrder({
      source: 'stock',
      productId: 'nitro_promo_pack',
      contact: '@drill-old-label',
      discordUserId: UID
    });
    const snap = a.store.exportBackupSnapshot();
    snap.guildSettings = [{ guildId: GUILD_ID, walletPhone: FAKE_PAYOUT_NUMBER }];
    snap.stockProducts = [{
      id: 'drill_legacy_pack',
      title: 'สินค้าจำลองจากไฟล์เก่า',
      category: 'digital',
      price: 111,
      items: [FAKE_STOCK_KEY]
    }];
    snap.orders[0].receiptSecret = 'รหัสใบเสร็จจำลองจากไฟล์เก่า';
    snap.orders[0].voucherCodes = ['โค้ดซองจำลองจากไฟล์เก่า'];

    const clean = sanitizeBackupSnapshot(snap);
    assert.ok(!JSON.stringify(clean).includes(FAKE_STOCK_KEY));
    assert.ok(!JSON.stringify(clean).includes(FAKE_PAYOUT_NUMBER));
    assert.equal(summarizeBackupSnapshot(clean).stockKeysOmitted, 1);

    b.store.previewOrRestoreBackup(snap, true);
    assert.equal(b.store.getGuildSettings(GUILD_ID).walletPhone, '');
    assert.deepEqual(
      b.store.listAdminStock().find(p => p.id === 'drill_legacy_pack').items,
      []
    );
    b.store.adjustBotBalance(UID, 223);
    b.store.fulfillWebOrder(order.ref, 'cancelled');

    const out = b.store.previewOrRestoreBackup(snap, true);
    assert.equal(b.store.getUserBalance(UID), 1000, 'ยอดปัจจุบันสูงกว่าไฟล์สำรอง ห้ามถอยยอด');
    assert.equal(b.store.getOrderRaw(order.ref)?.status, 'cancelled', 'ออเดอร์ปัจจุบันห้ามโดนไฟล์เก่าเขียนทับ');
    assert.ok(out.summary.skippedWalletAccounts >= 1);
  } finally {
    fs.rmSync(a.rootDir, { recursive: true, force: true });
    fs.rmSync(b.rootDir, { recursive: true, force: true });
  }
});

test('ฐานใหม่ต้องรายงานว่าเป็นฐานใหม่และเตือนเรื่องโฟลเดอร์ข้อมูลถาวร', () => {
  const a = makeTempStore();
  try {
    const health = a.store.getDataHealth();
    assert.equal(health.freshDatabase, true);
    assert.equal(health.insideAppDir, true);
    assert.equal(health.counts.orders, 0);
    assert.equal(health.counts.walletAccounts, 0);
    assert.ok(health.warnings.some(w => w.includes('MEOVV_XM_DATA_DIR')));
    assert.ok(health.warnings.some(w => w.includes('เสี่ยงหาย') || w.includes('อาจหาย')));
  } finally {
    fs.rmSync(a.rootDir, { recursive: true, force: true });
  }
});
