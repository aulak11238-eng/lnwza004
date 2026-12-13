import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStoreManager } from './store.js';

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

test('cancelling pending order with coupon restores coupon usedCount', () => {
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
      productId: 'vip_role_30d',
      contact: '@buyer',
      couponCode: 'TEST20'
    });
    assert.equal(order.couponCode, 'TEST20');
    assert.equal(order.price, 49);

    const afterCreate = store.listCoupons().find(c => c.code === 'TEST20');
    assert.equal(afterCreate.usedCount, 1);

    const cancelled = store.fulfillWebOrder(order.ref, 'cancelled');
    assert.equal(cancelled.status, 'cancelled');

    const afterCancel = store.listCoupons().find(c => c.code === 'TEST20');
    assert.equal(afterCancel.usedCount, 0);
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
    assert.ok(paid.order.deliveredItem.startsWith('MEOVV-STARTER-'));
    assert.equal(paid.balance, 61);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
