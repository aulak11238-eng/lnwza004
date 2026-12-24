import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  buildRenewalCenter,
  createRenewalReminders,
  duePlanReminders,
  dueUnpaidReminders,
  planRenewPath
} from './renewalReminders.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-24T03:00:00.000Z');
const UID = '123456789012345678';
const GID = '987654321098765432';

const sub = (over = {}) => ({
  id: 1, discordUserId: UID, guildId: GID, planId: 'pro', status: 'active',
  startsAtMs: NOW - 23 * DAY, expiresAtMs: NOW + 7 * DAY, ...over
});

test('เตือนแพ็กที่ 7/3/1 วัน ปุ่มพาต่ออายุแพ็กเดิมเซิร์ฟเดิม', () => {
  for (const [leftDays, bucket] of [[7, 7], [6, 7], [3, 3], [2, 3], [1, 1], [0.5, 1]]) {
    const due = duePlanReminders([sub({ expiresAtMs: NOW + leftDays * DAY })], NOW);
    assert.equal(due.length, 1, `เหลือ ${leftDays} วันต้องเตือน`);
    assert.equal(due[0].bucketDays, bucket);
    assert.equal(due[0].actionPath, `/store?renew=plan_pro_30d&guild=${GID}`);
    assert.match(due[0].bodyTh, /ไม่ขาดช่วง/);
    assert.ok(!due[0].bodyTh.includes('ทดสอบ'));
  }
  assert.equal(duePlanReminders([sub({ expiresAtMs: NOW + 8 * DAY })], NOW).length, 0);
  assert.equal(duePlanReminders([sub({ expiresAtMs: NOW - DAY })], NOW).length, 0);
  assert.equal(planRenewPath({ productId: 'plan_studio_30d' }, GID),
    `/store?renew=plan_studio_30d&guild=${GID}`);
});

test('ต่อไว้แล้วมีแพ็กเข้าคิวรอ ไม่ทักซ้ำ', () => {
  const queued = sub({ id: 2, startsAtMs: NOW + 7 * DAY, expiresAtMs: NOW + 37 * DAY });
  assert.equal(duePlanReminders([sub(), queued], NOW).length, 0);
});

const order = (over = {}) => ({
  ref: 'MV-ABC1234567', title: 'แพ็ก Pro 30 วัน', status: 'pending_payment',
  price: 149, paidAmount: 0, discordUserId: UID, guildId: GID,
  createdAt: new Date(NOW - 12 * HOUR).toISOString(), ...over
});

test('เตือนใบค้างจ่ายก่อนเส้นตาย 12 และ 2 ชั่วโมง ปุ่มจ่ายใบเดิม', () => {
  const due12 = dueUnpaidReminders([order()], NOW);
  assert.equal(due12.length, 1);
  assert.equal(due12[0].bucketHours, 12);
  assert.equal(due12[0].actionPath, '/store?tab=orders&order=MV-ABC1234567');
  assert.match(due12[0].bodyTh, /฿149/);
  assert.ok(!due12[0].bodyTh.includes('ทดสอบ'));

  const due2 = dueUnpaidReminders(
    [order({ createdAt: new Date(NOW - 22 * HOUR).toISOString() })], NOW);
  assert.equal(due2[0].bucketHours, 2);

  // เพิ่งสร้างใบ ยังไม่ถึงรอบเตือน
  assert.equal(dueUnpaidReminders(
    [order({ createdAt: new Date(NOW - HOUR).toISOString() })], NOW).length, 0);
  // หมดเวลาแล้วไม่ทัก (ใบจะถูกกวาดยกเลิก)
  assert.equal(dueUnpaidReminders(
    [order({ createdAt: new Date(NOW - 25 * HOUR).toISOString() })], NOW).length, 0);
});

test('ใบจำลอง ใบจ่ายบางส่วน ใบส่งสลิปแล้ว ไม่เตือนเส้นตาย', () => {
  assert.equal(dueUnpaidReminders([order({ isTest: true })], NOW).length, 0);
  assert.equal(dueUnpaidReminders([order({ ref: 'TEST-ABC123' })], NOW).length, 0);
  assert.equal(dueUnpaidReminders([order({ paidAmount: 50 })], NOW).length, 0);
  assert.equal(dueUnpaidReminders([order({ slipRef: 'SLIP-1' })], NOW).length, 0);
  assert.equal(dueUnpaidReminders([order({ status: 'paid', paidAmount: 149 })], NOW).length, 0);
});

test('กวาดจริงจากตารางแพ็ก กันเตือนซ้ำ ส่งพลาดปล่อยจองลองใหม่', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE plan_subscriptions (
    id INTEGER PRIMARY KEY, discord_user_id TEXT, guild_id TEXT, plan_id TEXT,
    status TEXT, starts_at TEXT, expires_at TEXT)`);
  db.prepare('INSERT INTO plan_subscriptions VALUES (1, ?, ?, ?, ?, ?, ?)')
    .run(UID, GID, 'pro', 'active',
      new Date(NOW - 27 * DAY).toISOString(), new Date(NOW + 3 * DAY).toISOString());
  const reminders = createRenewalReminders(db);

  let sent = [];
  const first = await reminders.runSweep({
    orders: [order()], nowMs: NOW,
    send: r => { sent.push(r.dedupeKey); return true; }
  });
  assert.deepEqual(first, { due: 2, sent: 2, skippedDuplicate: 0, failed: 0 });

  // รอบถัดไปนาทีเดียวกัน ไม่ทักซ้ำ
  sent = [];
  const second = await reminders.runSweep({
    orders: [order()], nowMs: NOW + 60_000,
    send: r => { sent.push(r.dedupeKey); return true; }
  });
  assert.equal(second.sent, 0);
  assert.equal(second.skippedDuplicate, 2);
  assert.equal(sent.length, 0);

  // ส่งพลาด (บอทออฟไลน์) ปล่อยจอง รอบหน้าเตือนได้อีก
  const db2 = new DatabaseSync(':memory:');
  const reminders2 = createRenewalReminders(db2);
  const fail = await reminders2.runSweep({ orders: [order()], nowMs: NOW, send: () => false });
  assert.equal(fail.failed, 1);
  const retry = await reminders2.runSweep({ orders: [order()], nowMs: NOW, send: () => true });
  assert.equal(retry.sent, 1);
});


test('รายการต่ออายุและใบค้างจ่ายเห็นชัด ว่างก็มีโครง ใบจ่ายบางส่วนยังอยู่', () => {
  const empty = buildRenewalCenter({ subscriptions: [], orders: [], nowMs: NOW });
  assert.deepEqual(empty.plans, []);
  assert.deepEqual(empty.unpaidOrders, []);
  assert.match(empty.emptyTh.plans, /ยังไม่มีแพ็ก/);
  assert.match(empty.emptyTh.unpaidOrders, /ยังไม่มีใบค้างจ่าย/);

  const center = buildRenewalCenter({
    subscriptions: [sub()],
    orders: [
      {
        ref: 'MV-PARTIAL1', title: 'แพ็ก Pro', price: 199, paidAmount: 50,
        status: 'pending_payment', discordUserId: UID, guildId: GID,
        createdAt: new Date(NOW - HOUR).toISOString()
      },
      {
        ref: 'MV-OTHER001', title: 'ของคนอื่น', price: 99, paidAmount: 0,
        status: 'pending_payment', discordUserId: '222222222222222222', guildId: GID,
        createdAt: new Date(NOW - HOUR).toISOString()
      }
    ],
    nowMs: NOW,
    viewerDiscordId: UID
  });
  assert.equal(center.plans.length, 1);
  assert.equal(center.plans[0].expiringSoon, true);
  assert.equal(center.plans[0].renewPath, `/store?renew=plan_pro_30d&guild=${GID}`);
  assert.equal(center.unpaidOrders.length, 1);
  assert.equal(center.unpaidOrders[0].dueAmount, 149);
  assert.match(center.unpaidOrders[0].payPath, /MV-PARTIAL1/);
  assert.equal(center.counts.unpaidOrders, 1);
});
