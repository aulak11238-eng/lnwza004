// เทสต์กระเป๋ายศประจำเซิร์ฟ (SQLite) ใช้โฟลเดอร์ชั่วคราวทั้งหมด ไม่แตะข้อมูลจริง
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import guildWalletPkg from './guildWalletLedger.cjs';

const {
  createGuildWalletLedger,
  ROLE_ORDER_CLAIM_STALE_MS,
  ROLE_ORDER_GRANTED_RECENT_MS
} = guildWalletPkg;
const ROLE = '333333333333333333';
const ROLE2 = '444444444444444444';

const GUILD = '100000000000000001';
const GUILD2 = '100000000000000002';
const UID = '111111111111111111';
const UID2 = '222222222222222222';

function setup(t, legacy = null) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-guild-wallet-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  if (legacy) {
    fs.writeFileSync(path.join(dataDir, 'guild_balances.json'), JSON.stringify(legacy));
  }
  const db = new DatabaseSync(path.join(dataDir, 'meovv.db'));
  const ledger = createGuildWalletLedger({ db, dataDir });
  return { dataDir, db, ledger };
}

test('ย้ายกระเป๋ายศจาก JSON เข้า SQLite ยอดตรงรายคน แยกเซิร์ฟ ไฟล์เดิมเก็บสำรอง', (t) => {
  const { dataDir, ledger } = setup(t, {
    [`${GUILD}:${UID}`]: 250.75,
    [`${GUILD}:${UID2}`]: 0,
    [`${GUILD2}:${UID}`]: 59.5,
    'junk-key': 999
  });

  const migrated = ledger.migrateFromJsonIfNeeded();
  assert.equal(migrated.migrated, true);
  assert.equal(migrated.accounts, 3);
  assert.equal(migrated.skipped, 1);
  assert.equal(ledger.getBalance(GUILD, UID), 250.75);
  assert.equal(ledger.getBalanceSatang(GUILD, UID), 25075);
  assert.equal(ledger.getBalance(GUILD, UID2), 0);
  assert.equal(ledger.getBalance(GUILD2, UID), 59.5);
  assert.equal(ledger.status().totalBalance, 310.25);
  assert.equal(ledger.reconciliation().ok, true);

  // ไฟล์เดิมเก็บเป็นสำเนาก่อนย้าย ส่วนไฟล์ปัจจุบันเป็นสำเนาอ่านอย่างเดียวจาก SQLite
  const backup = JSON.parse(fs.readFileSync(path.join(dataDir, 'guild_balances.json.pre-sqlite.bak'), 'utf8'));
  assert.equal(backup['junk-key'], 999);
  const mirror = JSON.parse(fs.readFileSync(path.join(dataDir, 'guild_balances.json'), 'utf8'));
  assert.equal(mirror[`${GUILD}:${UID}`], 250.75);
  assert.equal(mirror['junk-key'], undefined);

  // ย้ายซ้ำ/เปิดใหม่ต้องไม่บวกยอดเปิดบัญชีซ้ำ
  assert.equal(ledger.migrateFromJsonIfNeeded().already, true);
  const reopened = createGuildWalletLedger({
    db: new DatabaseSync(path.join(dataDir, 'meovv.db')),
    dataDir
  });
  assert.equal(reopened.getBalance(GUILD, UID), 250.75);
  assert.equal(reopened.listTransactions(GUILD, UID).filter(tx => tx.kind === 'opening_balance').length, 1);
});

test('เติมกระเป๋ายศซ้ำด้วยคีย์เดิมไม่เข้าเงินสองรอบ คีย์ชนข้อมูลอื่นถูกปฏิเสธ', (t) => {
  const { ledger } = setup(t);
  const key = 'guild-topup:test-hash-1';
  const first = ledger.applyDelta({
    guildId: GUILD, userId: UID, deltaSatang: 10000,
    kind: 'guild_topup', note: 'เติมซองจำลอง', idempotencyKey: key
  });
  assert.equal(first.balance, 100);
  assert.equal(first.duplicate, false);

  const retry = ledger.applyDelta({
    guildId: GUILD, userId: UID, deltaSatang: 10000,
    kind: 'guild_topup', note: 'เติมซองจำลอง', idempotencyKey: key
  });
  assert.equal(retry.duplicate, true);
  assert.equal(retry.balance, 100);
  assert.equal(ledger.getBalance(GUILD, UID), 100);
  assert.equal(ledger.listTransactions(GUILD, UID).length, 1);
  assert.equal(ledger.findByIdempotencyKey(key).amount, 100);

  assert.throws(() => ledger.applyDelta({
    guildId: GUILD, userId: UID, deltaSatang: 5000, idempotencyKey: key
  }), /เคยใช้กับรายการเงินอื่น/);
  assert.throws(() => ledger.applyDelta({
    guildId: GUILD2, userId: UID, deltaSatang: 10000, idempotencyKey: key
  }), /เคยใช้กับรายการเงินอื่น/);
  assert.equal(ledger.getBalance(GUILD, UID), 100);
});

test('หักกระเป๋ายศพร้อมประวัติในธุรกรรมเดียว ยอดไม่พอไม่ขยับและไม่มีประวัติเพิ่ม', (t) => {
  const { dataDir, ledger } = setup(t, { [`${GUILD}:${UID}`]: 80 });
  const bought = ledger.applyDelta({
    guildId: GUILD, userId: UID, deltaSatang: -5900,
    kind: 'guild_role_buy', ref: 'ROLE-TEST', idempotencyKey: 'guild-role-buy:ROLE-TEST'
  });
  assert.equal(bought.balance, 21);
  const tx = ledger.listTransactions(GUILD, UID);
  assert.equal(tx[0].kind, 'guild_role_buy');
  assert.equal(tx[0].amount, -59);
  assert.equal(tx[0].balanceAfter, 21);
  assert.equal(ledger.reconciliation().ok, true);

  assert.throws(() => ledger.applyDelta({
    guildId: GUILD, userId: UID, deltaSatang: -5000, kind: 'guild_role_buy'
  }), /ไม่พอให้หัก/);
  assert.equal(ledger.getBalance(GUILD, UID), 21);
  assert.equal(ledger.listTransactions(GUILD, UID).length, tx.length);

  // สำเนา JSON ตามยอดจริง โค้ดเก่าอ่านเห็นยอดตรง (ถอยรุ่นได้)
  const mirror = JSON.parse(fs.readFileSync(path.join(dataDir, 'guild_balances.json'), 'utf8'));
  assert.equal(mirror[`${GUILD}:${UID}`], 21);
});

test('ตั้งยอดกระเป๋ายศตรง ๆ คิดส่วนต่างพร้อมประวัติ ยอดเท่าเดิมไม่เขียนแถวเปล่า', (t) => {
  const { ledger } = setup(t);
  const set = ledger.setBalance({ guildId: GUILD, userId: UID, targetSatang: 12345 });
  assert.equal(set.balance, 123.45);
  const again = ledger.setBalance({ guildId: GUILD, userId: UID, targetSatang: 12345 });
  assert.equal(again.unchanged, true);
  assert.equal(ledger.listTransactions(GUILD, UID).length, 1);
  assert.equal(ledger.reconciliation().ok, true);
});

test('ไฟล์ยอดกระเป๋ายศเดิมเสียหรือยอดติดลบ หยุดย้ายทั้งรอบไม่เดายอดศูนย์', (t) => {
  const bad = setup(t, { [`${GUILD}:${UID}`]: -5 });
  assert.throws(() => bad.ledger.migrateFromJsonIfNeeded(), /หยุดการย้ายยอด/);
  assert.equal(bad.ledger.status().migrated, false);

  const corruptDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-guild-wallet-corrupt-'));
  t.after(() => fs.rmSync(corruptDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(corruptDir, 'guild_balances.json'), '{not-json');
  const corrupt = createGuildWalletLedger({
    db: new DatabaseSync(path.join(corruptDir, 'meovv.db')),
    dataDir: corruptDir
  });
  assert.throws(() => corrupt.getBalance(GUILD, UID), /ไฟล์ guild_balances\.json เสีย/);
});

test('ซื้อยศกดพร้อมกัน/กดซ้ำ: หักครั้งเดียว ประวัติแถวเดียว คืนใบเดิม', (t) => {
  const { dataDir, ledger } = setup(t, { [`${GUILD}:${UID}`]: 200 });
  // อีกการเชื่อมต่อแทนบอทอีกโปรเซสที่รับปุ่มเดียวกันพร้อมกัน
  const other = createGuildWalletLedger({
    db: new DatabaseSync(path.join(dataDir, 'meovv.db')),
    dataDir
  });
  const buy = (led, ref) => led.claimRoleOrder({
    guildId: GUILD, userId: UID, itemId: 'vip1', roleId: ROLE,
    priceSatang: 5900, ref, note: 'ซื้อยศ VIP'
  });

  const first = buy(ledger, 'ROLE-A');
  assert.equal(first.action, 'charged');
  assert.equal(first.balance, 141);

  // กดครั้งที่สองระหว่างใบแรกยังไม่มอบยศ ทั้งโปรเซสเดิมและอีกโปรเซส
  for (const dup of [buy(ledger, 'ROLE-B'), buy(other, 'ROLE-C')]) {
    assert.equal(dup.action, 'duplicate');
    assert.equal(dup.granted, false);
    assert.equal(dup.order.ref, 'ROLE-A');
    assert.equal(dup.balance, 141);
  }
  assert.equal(ledger.getBalance(GUILD, UID), 141);
  assert.equal(ledger.listTransactions(GUILD, UID).filter(tx => tx.kind === 'guild_role_buy').length, 1);

  // มอบสำเร็จแล้วกดซ้ำทันที คืนผลเดิมแม้แคชยศยังไม่เห็นยศ
  assert.equal(ledger.completeRoleOrder('ROLE-A').ok, true);
  assert.equal(ledger.completeRoleOrder('ROLE-A').duplicate, true);
  const again = buy(other, 'ROLE-D');
  assert.equal(again.action, 'duplicate');
  assert.equal(again.granted, true);
  assert.equal(again.order.ref, 'ROLE-A');
  assert.equal(ledger.getBalance(GUILD, UID), 141);
  assert.equal(ledger.listTransactions(GUILD, UID).filter(tx => tx.kind === 'guild_role_buy').length, 1);
  assert.equal(ledger.reconciliation().ok, true);

  // คนละยศ คนละผู้ซื้อ คนละเซิร์ฟ ซื้อแยกกันได้ ไม่โดนล็อกข้ามกัน
  ledger.setBalance({ guildId: GUILD, userId: UID2, targetSatang: 10000 });
  ledger.setBalance({ guildId: GUILD2, userId: UID, targetSatang: 10000 });
  assert.equal(ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, roleId: ROLE2, priceSatang: 1000, ref: 'ROLE-E'
  }).action, 'charged');
  assert.equal(ledger.claimRoleOrder({
    guildId: GUILD, userId: UID2, roleId: ROLE, priceSatang: 5900, ref: 'ROLE-F'
  }).action, 'charged');
  assert.equal(ledger.claimRoleOrder({
    guildId: GUILD2, userId: UID, roleId: ROLE, priceSatang: 5900, ref: 'ROLE-G'
  }).action, 'charged');
});

test('ซื้อยศเงินไม่พอไม่เหลือออเดอร์ค้าง มียศอยู่แล้วไม่หัก', (t) => {
  const { ledger } = setup(t, { [`${GUILD}:${UID}`]: 10 });
  assert.throws(() => ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, roleId: ROLE, priceSatang: 5900, ref: 'ROLE-POOR'
  }), /ไม่พอให้หัก/);
  assert.equal(ledger.findActiveRoleOrder(GUILD, UID, ROLE), null);
  assert.equal(ledger.getBalance(GUILD, UID), 10);
  assert.equal(ledger.listTransactions(GUILD, UID).filter(tx => tx.kind === 'guild_role_buy').length, 0);

  // เติมเงินแล้วกดใหม่ได้เลย ไม่ติดใบที่ล้มเหลวรอบก่อน
  ledger.applyDelta({ guildId: GUILD, userId: UID, deltaSatang: 10000, kind: 'guild_topup' });
  const has = ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, roleId: ROLE, priceSatang: 5900,
    ref: 'ROLE-HAS', memberHasRole: true
  });
  assert.equal(has.action, 'already_has');
  assert.equal(ledger.getBalance(GUILD, UID), 110);
  assert.equal(ledger.findActiveRoleOrder(GUILD, UID, ROLE), null);
});

test('มอบยศไม่สำเร็จคืนเงินรอบเดียว แล้วซื้อใหม่ได้', (t) => {
  const { ledger } = setup(t, { [`${GUILD}:${UID}`]: 100 });
  const claim = ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, roleId: ROLE, priceSatang: 5900, ref: 'ROLE-FAIL'
  });
  assert.equal(claim.balance, 41);

  const refund = ledger.refundRoleOrder('ROLE-FAIL');
  assert.equal(refund.ok, true);
  assert.equal(refund.balance, 100);
  const refundAgain = ledger.refundRoleOrder('ROLE-FAIL');
  assert.equal(refundAgain.duplicate, true);
  assert.equal(ledger.getBalance(GUILD, UID), 100);
  assert.equal(ledger.listTransactions(GUILD, UID).filter(tx => tx.kind === 'guild_role_refund').length, 1);
  assert.equal(ledger.completeRoleOrder('ROLE-FAIL').ok, false);

  const retry = ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, roleId: ROLE, priceSatang: 5900, ref: 'ROLE-RETRY'
  });
  assert.equal(retry.action, 'charged');
  assert.equal(retry.balance, 41);
  assert.equal(ledger.reconciliation().ok, true);
});

test('ใบค้างเกินเวลาให้มอบต่อใบเดิมไม่หักซ้ำ ยศหมดอายุแล้วซื้อใหม่ได้', (t) => {
  const { ledger } = setup(t, { [`${GUILD}:${UID}`]: 200 });
  const t0 = Date.now();
  const claim = ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, roleId: ROLE, priceSatang: 5900,
    ref: 'ROLE-STALE', nowMs: t0
  });
  assert.equal(claim.action, 'charged');

  // รอบก่อนตายหลังหักเงินแต่ก่อนมอบยศ กดใหม่หลังพ้นเวลา = มอบต่อใบเดิม
  const resume = ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, roleId: ROLE, priceSatang: 5900,
    ref: 'ROLE-NEW', nowMs: t0 + ROLE_ORDER_CLAIM_STALE_MS + 1000
  });
  assert.equal(resume.action, 'resume');
  assert.equal(resume.order.ref, 'ROLE-STALE');
  assert.equal(ledger.getBalance(GUILD, UID), 141);
  assert.equal(ledger.listTransactions(GUILD, UID).filter(tx => tx.kind === 'guild_role_buy').length, 1);

  // มอบสำเร็จแล้วเวลาผ่านไป ยศไม่อยู่กับตัวแล้ว (หมดอายุ) ซื้อใหม่หักรอบใหม่ได้
  ledger.completeRoleOrder('ROLE-STALE', { nowMs: t0 + ROLE_ORDER_CLAIM_STALE_MS + 2000 });
  const rebuy = ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, roleId: ROLE, priceSatang: 5900,
    ref: 'ROLE-REBUY',
    nowMs: t0 + ROLE_ORDER_CLAIM_STALE_MS + ROLE_ORDER_GRANTED_RECENT_MS + 3000
  });
  assert.equal(rebuy.action, 'charged');
  assert.equal(rebuy.order.ref, 'ROLE-REBUY');
  assert.equal(ledger.getBalance(GUILD, UID), 82);

  // แต่ถ้ายศยังอยู่กับตัว ต่อให้พ้นช่วงกันกดซ้ำก็ไม่หัก
  ledger.completeRoleOrder('ROLE-REBUY');
  const has = ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, roleId: ROLE, priceSatang: 5900,
    ref: 'ROLE-HAS2', memberHasRole: true,
    nowMs: Date.now() + ROLE_ORDER_GRANTED_RECENT_MS + 1000
  });
  assert.equal(has.action, 'already_has');
  assert.equal(ledger.getBalance(GUILD, UID), 82);
  assert.equal(ledger.reconciliation().ok, true);
});
