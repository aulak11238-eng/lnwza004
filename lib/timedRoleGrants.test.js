// เทสต์ยศมีอายุ (บันทึกวันหมดอายุ ต่ออายุจากวันเดิม) ใช้ฐานชั่วคราวล้วน
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import timedPkg from './timedRoleGrants.cjs';
import guildWalletPkg from './guildWalletLedger.cjs';

const { createTimedRoleGrants } = timedPkg;
const { createGuildWalletLedger } = guildWalletPkg;
const GUILD = '100000000000000001';
const UID = '111111111111111111';
const ROLE = '333333333333333333';
const DAY = 86400_000;
const T0 = Date.parse('2026-12-21T00:00:00.000Z');

function setup(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-timed-role-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const db = new DatabaseSync(path.join(dataDir, 'meovv.db'));
  t.after(() => db.close());
  return { dataDir, db, grants: createTimedRoleGrants({ db }) };
}

test('ซื้อยศมีอายุบันทึกวันหมดอายุ ต่ออายุบวกจากวันเดิมไม่ใช่จากวันที่กด', (t) => {
  const { grants } = setup(t);
  const first = grants.recordOrExtendGrant({
    guildId: GUILD, userId: UID, roleId: ROLE, roleTitle: 'VIP',
    orderRef: 'ROLE-A', durationDays: 30, nowMs: T0
  });
  assert.equal(first.renewed, false);
  assert.equal(first.grant.expiresAt, new Date(T0 + 30 * DAY).toISOString());

  // ต่ออายุตอนเหลืออีก 10 วัน ต้องได้ 30+30 จากวันเริ่ม ไม่ใช่ 20+30
  const second = grants.recordOrExtendGrant({
    guildId: GUILD, userId: UID, roleId: ROLE, roleTitle: 'VIP',
    orderRef: 'ROLE-B', durationDays: 30, nowMs: T0 + 20 * DAY
  });
  assert.equal(second.renewed, true);
  assert.equal(second.grant.id, first.grant.id);
  assert.equal(second.grant.expiresAt, new Date(T0 + 60 * DAY).toISOString());
  assert.equal(second.grant.durationDays, 60);
  assert.equal(second.grant.lastOrderRef, 'ROLE-B');
});

test('เลขอ้างอิงเดิมบันทึกซ้ำไม่บวกวันซ้ำ', (t) => {
  const { grants } = setup(t);
  const input = {
    guildId: GUILD, userId: UID, roleId: ROLE, orderRef: 'ROLE-A', durationDays: 30, nowMs: T0
  };
  const first = grants.recordOrExtendGrant(input);
  const again = grants.recordOrExtendGrant({ ...input, nowMs: T0 + DAY });
  assert.equal(again.duplicate, true);
  assert.equal(again.grant.expiresAt, first.grant.expiresAt);

  // ต่ออายุแล้วกดซ้ำด้วยใบต่ออายุเดิมก็ไม่บวกซ้ำ
  grants.recordOrExtendGrant({ ...input, orderRef: 'ROLE-B', nowMs: T0 + DAY });
  const renewAgain = grants.recordOrExtendGrant({ ...input, orderRef: 'ROLE-B', nowMs: T0 + 2 * DAY });
  assert.equal(renewAgain.duplicate, true);
  assert.equal(renewAgain.grant.expiresAt, new Date(T0 + 60 * DAY).toISOString());
});

test('หมดอายุแล้วซื้อใหม่เริ่มนับจากวันนี้ ใบเก่าเข้าเงื่อนไขรอบกวาดถอดยศ', (t) => {
  const { db, grants } = setup(t);
  grants.recordOrExtendGrant({
    guildId: GUILD, userId: UID, roleId: ROLE, orderRef: 'ROLE-A', durationDays: 7, nowMs: T0
  });
  // เงื่อนไขเดียวกับรอบกวาดใน server.js (listDueRoleGrants)
  const dueAt = nowMs => db.prepare(
    "SELECT id FROM guild_role_grants WHERE revoked_at = '' AND expires_at != '' AND expires_at <= ?"
  ).all(new Date(nowMs).toISOString());
  assert.equal(dueAt(T0 + 6 * DAY).length, 0);
  assert.equal(dueAt(T0 + 7 * DAY).length, 1);
  assert.equal(grants.getActiveGrant(GUILD, UID, ROLE, T0 + 8 * DAY), null);

  const fresh = grants.recordOrExtendGrant({
    guildId: GUILD, userId: UID, roleId: ROLE, orderRef: 'ROLE-B', durationDays: 7, nowMs: T0 + 10 * DAY
  });
  assert.equal(fresh.renewed, false);
  assert.equal(fresh.grant.expiresAt, new Date(T0 + 17 * DAY).toISOString());
});

test('ใบสั้นซ้ำจากทางอื่นถูกปิดตอนต่ออายุ รอบกวาดไม่ถอดยศก่อนเวลา และเตือนรอบใหม่ได้', (t) => {
  const { db, grants } = setup(t);
  grants.recordOrExtendGrant({
    guildId: GUILD, userId: UID, roleId: ROLE, orderRef: 'ROLE-A', durationDays: 30, nowMs: T0
  });
  // จำลองเว็บสร้างใบซ้ำสั้นกว่าไว้ และเตือนก่อนหมดอายุส่งไปแล้ว
  db.prepare(`
    INSERT INTO guild_role_grants
      (guild_id, discord_user_id, role_id, role_title, order_ref, duration_days, expires_at, revoked_at, reminder_sent_at, created_at)
    VALUES (?, ?, ?, 'VIP', 'WEB-1', 7, ?, '', ?, ?)
  `).run(GUILD, UID, ROLE, new Date(T0 + 7 * DAY).toISOString(), new Date(T0).toISOString(), new Date(T0).toISOString());
  db.prepare("UPDATE guild_role_grants SET reminder_sent_at = ? WHERE order_ref = 'ROLE-A'")
    .run(new Date(T0).toISOString());

  const renewed = grants.recordOrExtendGrant({
    guildId: GUILD, userId: UID, roleId: ROLE, orderRef: 'ROLE-B', durationDays: 30, nowMs: T0 + DAY
  });
  assert.equal(renewed.grant.expiresAt, new Date(T0 + 60 * DAY).toISOString());
  const rows = db.prepare('SELECT order_ref, revoked_at, reminder_sent_at FROM guild_role_grants ORDER BY id').all();
  assert.equal(rows[0].revoked_at, '');
  assert.equal(rows[0].reminder_sent_at, '');
  assert.notEqual(rows[1].revoked_at, '');
  // ไม่มีใบไหนเข้าเงื่อนไขถอดยศก่อนวันหมดอายุใหม่
  const due = db.prepare(
    "SELECT id FROM guild_role_grants WHERE revoked_at = '' AND expires_at <= ?"
  ).all(new Date(T0 + 59 * DAY).toISOString());
  assert.equal(due.length, 0);
});

test('ยศถาวรไม่บันทึก รหัสผิดโยน error รายการของฉันโชว์เฉพาะที่ยังไม่หมดอายุ', (t) => {
  const { grants } = setup(t);
  assert.equal(grants.recordOrExtendGrant({
    guildId: GUILD, userId: UID, roleId: ROLE, orderRef: 'ROLE-A', durationDays: 0, nowMs: T0
  }), null);
  assert.throws(() => grants.recordOrExtendGrant({
    guildId: 'x', userId: UID, roleId: ROLE, orderRef: 'ROLE-A', durationDays: 30, nowMs: T0
  }), /15–22/);

  grants.recordOrExtendGrant({
    guildId: GUILD, userId: UID, roleId: ROLE, roleTitle: 'VIP', orderRef: 'ROLE-A', durationDays: 30, nowMs: T0
  });
  const mine = grants.listActiveGrantsForUser(GUILD, UID, T0 + DAY);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].roleTitle, 'VIP');
  assert.equal(grants.listActiveGrantsForUser(GUILD, UID, T0 + 31 * DAY).length, 0);
});

test('ออเดอร์ยศมีอายุ: ต่ออายุหักรอบใหม่ กดซ้ำทันทีไม่หัก คืนเงินใบค้างซ้ำไม่คืนซ้ำ', (t) => {
  const { dataDir, db } = setup(t);
  const ledger = createGuildWalletLedger({ db, dataDir });
  ledger.applyDelta({ guildId: GUILD, userId: UID, deltaSatang: 20000, kind: 'guild_topup' });
  const buy = (ref, nowMs, memberHasRole) => ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, itemId: 'vip30', roleId: ROLE, priceSatang: 5900,
    ref, memberHasRole, durationDays: 30, roleTitle: 'VIP', renewTimed: true, nowMs
  });

  const first = buy('ROLE-A', T0, false);
  assert.equal(first.action, 'charged');
  assert.equal(first.order.durationDays, 30);
  ledger.completeRoleOrder('ROLE-A', { nowMs: T0 });

  // กดซ้ำทันทีหลังสำเร็จ คืนผลเดิม ไม่หักเป็นค่าต่ออายุ
  const doublePress = buy('ROLE-X', T0 + 5000, true);
  assert.equal(doublePress.action, 'duplicate');
  assert.equal(doublePress.order.ref, 'ROLE-A');
  assert.equal(ledger.getBalance(GUILD, UID), 141);

  // พ้นช่วงกันกดซ้ำ มียศอยู่แล้วซื้อซ้ำคือต่ออายุ หักอีกรอบใบใหม่
  const renew = buy('ROLE-B', T0 + 120000, true);
  assert.equal(renew.action, 'charged');
  assert.equal(ledger.getBalance(GUILD, UID), 82);
  ledger.completeRoleOrder('ROLE-B', { nowMs: T0 + 120000 });
  assert.equal(ledger.findRoleOrderByRef('ROLE-A').status, 'superseded');

  // ใบค้างคืนเงินได้ครั้งเดียว กดซ้ำคืนผลเดิมยอดไม่ขยับ
  const pending = buy('ROLE-C', T0 + 240000, true);
  assert.equal(pending.action, 'charged');
  assert.deepEqual(ledger.listPendingRoleOrders(GUILD).map(o => o.ref), ['ROLE-C']);
  const refund = ledger.refundRoleOrder('ROLE-C', { note: 'แอดมินคืนเงิน' });
  assert.equal(refund.ok, true);
  assert.equal(refund.balance, 82);
  const refundAgain = ledger.refundRoleOrder('ROLE-C', { note: 'กดซ้ำ' });
  assert.equal(refundAgain.duplicate, true);
  assert.equal(ledger.getBalance(GUILD, UID), 82);
  assert.equal(ledger.listPendingRoleOrders(GUILD).length, 0);
});
