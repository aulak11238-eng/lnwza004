// เทสต์กันแผง/การ์ดต้อนรับซ้ำและเก็บกวาดตัวซ้ำเดิมของบอทเอง
// รัน: node --test lib/panelDedupe.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  panelKey,
  panelKind,
  isRecentWelcomeCard,
  planWelcomeCardCleanup
} from './panelDedupe.js';

const NOW = Date.parse('2026-12-21T20:00:00Z');
const BOT = '999999999999999999';
const USER = '333333333333333333';

const card = (id, at, userId = USER, authorId = BOT) => ({
  id,
  author: { id: authorId, bot: authorId === BOT },
  createdTimestamp: at,
  content: '',
  embeds: [{ description: `สวัสดี <@${userId}> ยินดีต้อนรับ` }]
});

test('แผงตั๋วสองทางที่เริ่มด้วยปุ่มคนละตัว ได้กุญแจล็อกดอกเดียวกัน', () => {
  assert.equal(
    panelKey('room1', ['meovv_ticket_select', 'meovv_ticket_open']),
    panelKey('room1', ['meovv_ticket_open', 'meovv_ticket_select'])
  );
  assert.equal(panelKind(['meovv_ticket_select']), 'meovv_ticket_open');
  // แผงต้อนรับที่มีปุ่มยืนยันรุ่นเก่าปนอยู่ ยังเป็นแผงต้อนรับ ไม่ชนแผงยืนยัน
  assert.equal(panelKind(['meovv_welcome_info', 'meovv_verify']), 'meovv_welcome_info');
  assert.notEqual(
    panelKey('room1', ['meovv_welcome_info', 'meovv_verify']),
    panelKey('room1', 'meovv_verify')
  );
});

test('การ์ดต้อนรับซ้ำสองใบ เก็บใบล่าสุด ลบใบเก่าของบอทเอง', () => {
  const plan = planWelcomeCardCleanup([
    card('111111111111111111', NOW - 60000),
    card('222222222222222222', NOW - 5000)
  ], { botUserId: BOT, userId: USER, nowMs: NOW });
  assert.equal(plan.keeperId, '222222222222222222');
  assert.deepEqual(plan.deleteIds, ['111111111111111111']);
  assert.equal(plan.cardCount, 2);
});

test('กดทดสอบการ์ดใบใหม่ ลบใบเก่าทุกใบของคนเดียวกัน เหลือใบที่เพิ่งส่ง', () => {
  const plan = planWelcomeCardCleanup([
    card('111111111111111111', NOW - 120000),
    card('222222222222222222', NOW - 1000)
  ], { botUserId: BOT, userId: USER, nowMs: NOW, keepNewest: true });
  // ชั้นบอทส่งใบใหม่ก่อนแล้วค่อยเก็บกวาด ใบล่าสุดคือใบใหม่ที่ต้องเก็บ
  assert.equal(plan.keeperId, '222222222222222222');
  assert.deepEqual(plan.deleteIds, ['111111111111111111']);
});

test('ไม่แตะข้อความคน การ์ดของสมาชิกคนอื่น การ์ดเก่า และข้อความธรรมดาของบอท', () => {
  const human = card('111111111111111111', NOW - 5000, USER, '555555555555555555');
  const otherUser = card('222222222222222222', NOW - 5000, '444444444444444444');
  const old = card('333333333333333333', NOW - 60 * 60000);
  const plainBotMessage = {
    id: '444444444444444444',
    author: { id: BOT, bot: true },
    createdTimestamp: NOW - 5000,
    content: `ยืนยันตัวตนเรียบร้อย <@${USER}>`,
    embeds: []
  };
  const plan = planWelcomeCardCleanup(
    [human, otherUser, old, plainBotMessage],
    { botUserId: BOT, userId: USER, nowMs: NOW }
  );
  assert.equal(plan.cardCount, 0);
  assert.deepEqual(plan.deleteIds, []);
  assert.equal(isRecentWelcomeCard(plainBotMessage, { botUserId: BOT, userId: USER, nowMs: NOW }), false);
});
