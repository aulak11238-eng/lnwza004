// ออเดอร์ยศจ่ายด้วยกระเป๋าเซิร์ฟได้โดยไม่ต้องมีเบอร์รับเงิน
// เงินเว็บที่ค้างอยู่โอนเข้ากระเป๋าเซิร์ฟก่อนได้ ไม่แยกกันจนใช้ไม่ได้
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStoreManager } from './store.js';

const GUILD_ID = '111111111111111111';
const ROLE_ID = '222222222222222222';
const UID = '333333333333333333';

function makeTempStore() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-guild-wallet-pay-'));
  const botDir = path.join(rootDir, 'bot');
  fs.mkdirSync(botDir, { recursive: true });
  const store = createStoreManager(rootDir, botDir);
  // ร้านยศราคา 39 บาท เซิร์ฟยังไม่ตั้งเบอร์รับเงิน
  store.saveGuildSettings(GUILD_ID, {
    walletPhone: '',
    roleShopItems: [{ roleId: ROLE_ID, title: 'VIP เซิร์ฟ', price: 39, durationDays: 30 }]
  });
  return { rootDir, store };
}

test('ไม่มีเบอร์และไม่มีเงินกระเป๋า ยังสร้างออเดอร์ยศไม่ได้', () => {
  const { rootDir, store } = makeTempStore();
  try {
    assert.throws(
      () => store.createGuildRoleOrder({
        guildId: GUILD_ID, roleId: ROLE_ID, contact: '@member', discordUserId: UID
      }),
      /ยังไม่ได้ตั้งเบอร์รับเงิน/
    );
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('เงินเว็บ 39 ค้างอยู่ โอนเข้ากระเป๋าเซิร์ฟแล้วซื้อยศได้เลย ไม่ต้องมีเบอร์', () => {
  const { rootDir, store } = makeTempStore();
  try {
    store.adjustBotBalance(UID, 39, { kind: 'topup', ref: 'seed', idempotencyKey: 'seed:39' });
    assert.deepEqual(
      (({ webBalance, guildBalance }) => ({ webBalance, guildBalance }))(store.getWalletBalances(GUILD_ID, UID)),
      { webBalance: 39, guildBalance: 0 }
    );

    const order = store.createGuildRoleOrder({
      guildId: GUILD_ID, roleId: ROLE_ID, contact: '@member', discordUserId: UID
    });
    // ยังไม่โอน กระเป๋าเซิร์ฟเป็น 0 จ่ายเลยไม่ได้ และเงินเว็บไม่ถูกแตะ
    assert.throws(() => store.payOrderWithWallet(order.ref, UID), /กระเป๋าเซิร์ฟนี้ไม่พอ/);
    assert.equal(store.getWalletBalances(GUILD_ID, UID).webBalance, 39);

    const moved = store.transferWebToGuildWallet({
      guildId: GUILD_ID, userId: UID, amount: 39, idempotencyKey: 'web:test:1'
    });
    assert.equal(moved.webBalance, 0);
    assert.equal(moved.guildBalance, 39);

    const paid = store.payOrderWithWallet(order.ref, UID);
    assert.equal(paid.paid, 39);
    assert.equal(paid.guildBalance, 0);
    assert.equal(paid.webBalance, 0);
    assert.equal(store.getOrderRaw(order.ref).paidAmount, 39);
    assert.ok(['paid', 'delivered'].includes(store.getOrderRaw(order.ref).status));

    // กดจ่ายซ้ำใบเดิม ไม่หักเงินรอบสอง
    assert.throws(() => store.payOrderWithWallet(order.ref, UID));
    assert.equal(store.getWalletBalances(GUILD_ID, UID).guildBalance, 0);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
