import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStoreManager } from './store.js';

const UID = '123456789012345678';
const GUILD_ID = '987654321098765432';

function makeTempStore() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-backup-restore-'));
  const botDir = path.join(rootDir, 'bot');
  fs.mkdirSync(botDir, { recursive: true });
  return { rootDir, store: createStoreManager(rootDir, botDir) };
}

test('ไฟล์สำรองกู้ยอดกระเป๋า กระเป๋าเซิร์ฟ และออเดอร์เดิมลงเครื่องใหม่ได้ครบ', () => {
  const a = makeTempStore();
  const b = makeTempStore();
  try {
    a.store.adjustBotBalance(UID, 4603);
    a.store.transferWebToGuildWallet({ guildId: GUILD_ID, userId: UID, amount: 100, idempotencyKey: 'backup-restore-test-1' });
    assert.equal(a.store.getUserBalance(UID), 4503);
    const order = a.store.createWebOrder({
      source: 'stock',
      productId: 'nitro_promo_pack',
      contact: '@buyer',
      discordUserId: UID
    });

    const snap = a.store.exportBackupSnapshot();
    assert.ok(Array.isArray(snap.walletAccounts), 'ไฟล์สำรองต้องมียอดกระเป๋าร้านหลัก');
    assert.ok(Array.isArray(snap.guildWalletAccounts), 'ไฟล์สำรองต้องมียอดกระเป๋าเซิร์ฟ');
    assert.equal(snap.orders.some(o => o.ref === order.ref), true);

    const dry = b.store.previewOrRestoreBackup(snap, false);
    assert.equal(dry.summary.orderCount, snap.orders.length);
    assert.equal(dry.summary.walletAccountCount, 1);
    assert.equal(b.store.getUserBalance(UID), 0, 'ดูตัวอย่างอย่างเดียวห้ามแตะยอดจริง');

    const applied = b.store.previewOrRestoreBackup(snap, true);
    assert.equal(applied.summary.restoredOrders, snap.orders.length);
    assert.equal(applied.summary.restoredWalletAccounts, 1);
    assert.equal(applied.summary.restoredGuildWalletAccounts, 1);
    assert.equal(b.store.getUserBalance(UID), 4503);
    assert.equal(b.store.getWalletBalances(GUILD_ID, UID).guildBalance, 100);
    assert.equal(b.store.getOrderRaw(order.ref)?.ref, order.ref);

    // กู้ซ้ำไฟล์เดิมต้องไม่สร้างออเดอร์ซ้ำและไม่บวกยอดซ้ำ
    const again = b.store.previewOrRestoreBackup(snap, true);
    assert.equal(again.summary.restoredOrders, 0);
    assert.equal(b.store.getUserBalance(UID), 4503);
    assert.equal(b.store.readWebOrders().filter(o => o.ref === order.ref).length, 1);
  } finally {
    fs.rmSync(a.rootDir, { recursive: true, force: true });
    fs.rmSync(b.rootDir, { recursive: true, force: true });
  }
});

test('กู้ไฟล์สำรองเก่าต้องไม่ลดยอดปัจจุบันและไม่เขียนทับออเดอร์ที่มีอยู่', () => {
  const a = makeTempStore();
  const b = makeTempStore();
  try {
    a.store.adjustBotBalance(UID, 4503);
    const order = a.store.createWebOrder({
      source: 'stock',
      productId: 'nitro_promo_pack',
      contact: '@old',
      discordUserId: UID
    });
    const snap = a.store.exportBackupSnapshot();

    b.store.previewOrRestoreBackup(snap, true);
    b.store.adjustBotBalance(UID, 500);
    b.store.fulfillWebOrder(order.ref, 'cancelled');

    const out = b.store.previewOrRestoreBackup(snap, true);
    assert.equal(b.store.getUserBalance(UID), 5003, 'ยอดปัจจุบันสูงกว่าไฟล์สำรอง ห้ามถอยยอด');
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
    assert.equal(health.counts.orders, 0);
    assert.equal(health.counts.walletAccounts, 0);
    assert.ok(health.warnings.some(w => w.includes('MEOVV_XM_DATA_DIR')));
  } finally {
    fs.rmSync(a.rootDir, { recursive: true, force: true });
  }
});
