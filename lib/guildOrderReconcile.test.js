// เทสต์กระทบยอดออเดอร์ยศ Discord กับแอดมินเว็บ ใช้โฟลเดอร์ชั่วคราวทั้งหมด
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import guildWalletPkg from './guildWalletLedger.cjs';
import { createStoreManager } from './store.js';
import {
  WALLET_ROLE_ORDER_STATUS_TH,
  guildOrderStatusTh,
  mergeGuildAdminOrders,
  readWalletRoleOrders,
  summarizeWalletRoleOrders,
  summarizeWalletRoleOrdersFromDb,
  walletRoleOrderToAdminOrder
} from './guildOrderReconcile.js';

const { createGuildWalletLedger, ROLE_ORDER_STATUS_TH } = guildWalletPkg;
const GUILD = '100000000000000001';
const OTHER_GUILD = '100000000000000002';
const UID = '111111111111111111';
const UID2 = '222222222222222222';
const ROLE = '333333333333333333';
const ROLE2 = '444444444444444444';

test('คำสถานะไทยชุดเดียวกันทั้งกระเป๋าเซิร์ฟและแอดมินเว็บ', () => {
  assert.deepEqual({ ...WALLET_ROLE_ORDER_STATUS_TH }, { ...ROLE_ORDER_STATUS_TH });
  assert.equal(guildOrderStatusTh('granted'), 'ปิดแล้ว มอบยศแล้ว');
  assert.equal(guildOrderStatusTh('pending_review'), 'สลิปรอตรวจ');
  assert.equal(guildOrderStatusTh('อะไรก็ไม่รู้'), 'ไม่ทราบสถานะ');
});

test('รวมใบเว็บกับใบกระเป๋าเซิร์ฟ เลขอ้างอิงซ้ำเก็บใบเดียว เรียงใหม่สุดก่อน', () => {
  const merged = mergeGuildAdminOrders(
    [{ ref: 'WEB-1', status: 'delivered', price: 49, isTest: true, createdAt: '2026-12-20T00:00:00.000Z' }],
    [
      walletRoleOrderToAdminOrder({
        ref: 'ROLE-1', guildId: GUILD, discordUserId: UID, roleId: ROLE,
        roleTitle: 'VIP', price: 59, status: 'granted', createdAt: '2026-12-21T00:00:00.000Z'
      }),
      walletRoleOrderToAdminOrder({
        ref: 'WEB-1', guildId: GUILD, discordUserId: UID, roleId: ROLE,
        price: 59, status: 'granted', createdAt: '2026-12-22T00:00:00.000Z'
      })
    ]
  );
  assert.deepEqual(merged.map(o => o.ref), ['ROLE-1', 'WEB-1']);
  assert.equal(merged[0].channelTh, 'ซื้อใน Discord ด้วยกระเป๋าเซิร์ฟ');
  assert.equal(merged[0].statusTh, 'ปิดแล้ว มอบยศแล้ว');
  assert.equal(merged[0].isTest, false);
  assert.equal(merged[1].isTest, true);
  assert.equal(merged[1].statusTh, 'ส่งแล้ว');
});

test('สรุปยอดกระเป๋าเซิร์ฟ นับรายได้เฉพาะมอบยศแล้ว ใบค้างใบคืนแยกยอด', () => {
  const orders = [
    { status: 'granted', price: 59 },
    { status: 'superseded', price: 59 },
    { status: 'claimed', price: 99 },
    { status: 'refunded', price: 49 },
    { status: 'granted', price: 1000, isTest: true }
  ];
  assert.deepEqual(summarizeWalletRoleOrders(orders), {
    totalOrders: 4,
    paidOrders: 2,
    revenue: 118,
    pendingOrders: 1,
    pendingAmount: 99,
    refundedOrders: 1,
    refundedAmount: 49
  });
});

test('ซื้อใน Discord แล้วแอดมินเห็นใบเดียวกัน รายได้ตรง ใบจำลองไม่ปน', (t) => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-guild-reconcile-'));
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  const botDir = path.join(rootDir, 'bot');
  fs.mkdirSync(botDir, { recursive: true });
  const store = createStoreManager(rootDir, botDir);
  const dataDir = path.join(botDir, 'XM_DATA');

  // ออเดอร์จำลองจากหน้าร้าน จ่ายจบแล้วก็ต้องไม่นับยอดขายจริง
  store.saveGuildSettings(GUILD, {
    walletPhone: '0961112222',
    testMode: true,
    roleShopItems: [{ roleId: ROLE, title: 'Supporter', price: 49, description: 'ยศผู้สนับสนุน' }]
  });
  const simulated = store.createGuildRoleOrder({
    guildId: GUILD, roleId: ROLE, contact: '@fan', discordUserId: UID
  });
  store.recordVoucherOrderPayment(simulated.ref, 49, 'VOUCHER-SIM', 'voucher');

  // ใบจริงสามใบใน Discord: มอบยศแล้ว ค้างอยู่ และคืนเงินแล้ว
  const db = new DatabaseSync(path.join(dataDir, 'meovv.db'));
  const ledger = createGuildWalletLedger({ db, dataDir });
  ledger.applyDelta({ guildId: GUILD, userId: UID, deltaSatang: 50000, kind: 'topup', ref: 'TOP-1' });
  ledger.applyDelta({ guildId: GUILD, userId: UID2, deltaSatang: 50000, kind: 'topup', ref: 'TOP-2' });
  ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, roleId: ROLE, priceSatang: 5900,
    ref: 'ROLE-GRANTED', roleTitle: 'VIP'
  });
  ledger.completeRoleOrder('ROLE-GRANTED');
  ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, roleId: ROLE2, priceSatang: 9900,
    ref: 'ROLE-PENDING', roleTitle: 'VIP Plus'
  });
  ledger.claimRoleOrder({
    guildId: GUILD, userId: UID2, roleId: ROLE, priceSatang: 4900,
    ref: 'ROLE-REFUNDED', roleTitle: 'Supporter'
  });
  ledger.refundRoleOrder('ROLE-REFUNDED');
  // ใบของเซิร์ฟอื่นต้องไม่หลุดเข้ามา
  ledger.applyDelta({ guildId: OTHER_GUILD, userId: UID, deltaSatang: 50000, kind: 'topup', ref: 'TOP-3' });
  ledger.claimRoleOrder({
    guildId: OTHER_GUILD, userId: UID, roleId: ROLE, priceSatang: 5900, ref: 'ROLE-OTHER'
  });
  ledger.completeRoleOrder('ROLE-OTHER');

  const adminOrders = store.listGuildOrders(GUILD);
  const byRef = new Map(adminOrders.map(o => [o.ref, o]));
  assert.equal(byRef.get('ROLE-GRANTED').statusTh, 'ปิดแล้ว มอบยศแล้ว');
  assert.equal(byRef.get('ROLE-GRANTED').channel, 'discord_wallet');
  assert.equal(byRef.get('ROLE-GRANTED').guildId, GUILD);
  assert.equal(byRef.get('ROLE-GRANTED').isTest, false);
  assert.equal(byRef.get('ROLE-PENDING').statusTh, 'ค้างอยู่ (หักเงินแล้ว ยังไม่ปิดใบ)');
  assert.equal(byRef.get('ROLE-REFUNDED').statusTh, 'คืนเงินแล้ว');
  assert.equal(byRef.get('ROLE-REFUNDED').paidAmount, 0);
  assert.equal(byRef.get(simulated.ref).isTest, true);
  assert.equal(byRef.has('ROLE-OTHER'), false);

  // ตัวอ่านฝั่งกระทบยอดกับตัวสรุปในกระเป๋าต้องได้ยอดเดียวกัน
  assert.equal(readWalletRoleOrders(db, GUILD).length, 3);
  assert.deepEqual(summarizeWalletRoleOrdersFromDb(db, GUILD), ledger.roleOrderSummary(GUILD));
  assert.deepEqual(ledger.listRoleOrders(GUILD).map(o => o.ref).sort(),
    ['ROLE-GRANTED', 'ROLE-PENDING', 'ROLE-REFUNDED']);
  assert.equal(ledger.listRoleOrders(GUILD)[0].statusTh.length > 0, true);

  const analytics = store.getGuildAnalytics(GUILD);
  assert.equal(analytics.revenue, 59);
  assert.equal(analytics.paidOrders, 1);
  assert.equal(analytics.totalOrders, 3);
  assert.deepEqual(analytics.walletOrders, {
    totalOrders: 3,
    paidOrders: 1,
    revenue: 59,
    pendingOrders: 1,
    pendingAmount: 99,
    refundedOrders: 1,
    refundedAmount: 49
  });
  assert.deepEqual(analytics.testOrders, { totalOrders: 1, paidOrders: 1, revenue: 49 });
  db.close();
});

test('เซิร์ฟที่บอทยังไม่เคยเปิดกระเป๋า อ่านยอดได้ศูนย์ไม่พัง', (t) => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-guild-reconcile-empty-'));
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  const db = new DatabaseSync(path.join(rootDir, 'meovv.db'));
  assert.deepEqual(readWalletRoleOrders(db, GUILD), []);
  assert.equal(summarizeWalletRoleOrdersFromDb(db, GUILD).revenue, 0);
  db.close();
});
