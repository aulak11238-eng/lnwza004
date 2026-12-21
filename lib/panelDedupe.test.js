// เทสต์กันแผง/การ์ดต้อนรับซ้ำและเก็บกวาดตัวซ้ำเดิมของบอทเอง
// รัน: node --test lib/panelDedupe.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  panelKey,
  panelKind,
  isRecentWelcomeCard,
  planWelcomeCardCleanup,
  isBotPanelMessage,
  planPanelPost,
  planWelcomeCardSweep,
  normalizePanelEditPayload,
  panelErrorTh,
  sharedPanelLock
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

// อาการจริงรุ่น 2.27.0: การ์ดต้อนรับค้างสามใบ ใบเก่าสองใบรูปเทา
// เพราะเก็บกวาดเฉพาะใบในห้านาทีแรก กดทดสอบห่างกันเกินนั้นใบเก่าไม่หาย
test('เก็บกวาดการ์ดต้อนรับทั้งห้อง ใบเก่ารูปพังหาย เหลือใบล่าสุดของแต่ละคน', () => {
  const old = card('111111111111111111', NOW - 3 * 24 * 60 * 60000);
  const older = card('222222222222222222', NOW - 2 * 24 * 60 * 60000);
  const newest = card('333333333333333331', NOW - 60000);
  const otherUser = card('444444444444444441', NOW - 5000, '444444444444444444');
  const human = card('555555555555555551', NOW - 4000, USER, '555555555555555555');
  const orderEmbed = {
    id: '666666666666666661',
    author: { id: BOT, bot: true },
    createdTimestamp: NOW - 3000,
    content: '',
    embeds: [{ title: 'ออเดอร์ใหม่', description: `ลูกค้า <@${USER}> จ่ายแล้ว` }]
  };
  const plan = planWelcomeCardSweep(
    [old, older, newest, otherUser, human, orderEmbed],
    { botUserId: BOT }
  );
  assert.deepEqual(plan.deleteIds.sort(), ['111111111111111111', '222222222222222222']);
  assert.ok(plan.keeperIds.includes('333333333333333331'));
  assert.ok(plan.keeperIds.includes('444444444444444441'));
  // ระบุคนเดียว เก็บเฉพาะการ์ดของคนนั้น
  const oneUser = planWelcomeCardSweep([old, newest, otherUser], { botUserId: BOT, userId: USER });
  assert.deepEqual(oneUser.deleteIds, ['111111111111111111']);
  // ไม่รู้รหัสบอท ไม่ลบอะไรเลย
  assert.deepEqual(planWelcomeCardSweep([old, newest], {}).deleteIds, []);
});

const panelMsg = (id, at, customIds, authorId = BOT, content = '') => ({
  id,
  author: { id: authorId, bot: authorId === BOT },
  createdTimestamp: at,
  content,
  embeds: [],
  components: [{ type: 1, components: customIds.map(custom_id => ({ type: 2, custom_id })) }]
});

test('แยกแผงประจำจากรหัสปุ่มจริง ไม่ชนปุ่มส่วนตัวและข้อความที่แค่พูดถึงชื่อปุ่ม', () => {
  // แผงยืนยันรุ่นต่อท้ายรหัสยศ และแผงตั๋วรุ่นต่อท้ายหัวข้อ นับเป็นแผงเดิม
  assert.equal(isBotPanelMessage(panelMsg('1', NOW, ['meovv_verify:123456789012345678']), BOT, 'meovv_verify'), true);
  assert.equal(isBotPanelMessage(panelMsg('2', NOW, ['meovv_ticket_open:ติดต่อสอบถาม']), BOT, ['meovv_ticket_open', 'meovv_ticket_select']), true);
  assert.equal(isBotPanelMessage(panelMsg('3', NOW, ['cp_template:shop']), BOT, 'cp_template:'), true);
  // ปุ่มเปิดซองส่วนตัวของสมาชิกไม่ใช่แผงประจำห้องการ์ด ห้ามแก้ทับ/ลบ
  assert.equal(isBotPanelMessage(panelMsg('4', NOW, [`cc_open:${USER}`]), BOT, 'cc_open'), false);
  assert.equal(isBotPanelMessage(panelMsg('5', NOW, ['cc_open']), BOT, 'cc_open'), true);
  // ข้อความบอทที่เนื้อหาพูดถึงชื่อปุ่ม แต่ไม่มีปุ่มนั้น ไม่ใช่แผง
  assert.equal(isBotPanelMessage(panelMsg('6', NOW, [], BOT, 'กด meovv_verify ได้เลย'), BOT, 'meovv_verify'), false);
  // แผงของคนอื่นหรือบอทตัวอื่น ไม่แตะ
  assert.equal(isBotPanelMessage(panelMsg('7', NOW, ['meovv_verify'], '555555555555555555'), BOT, 'meovv_verify'), false);
  // เมนูในคู่มือแบบคอมโพเนนต์รุ่นใหม่ซ้อนอยู่ในกล่อง ยังหาเจอ
  const guide = {
    id: '8', author: { id: BOT, bot: true }, createdTimestamp: NOW, content: '', embeds: [],
    components: [{ type: 17, components: [{ type: 1, components: [{ type: 3, custom_id: 'cp_interest:shop' }] }] }]
  };
  assert.equal(isBotPanelMessage(guide, BOT, 'cp_interest:'), true);
});

test('วางแผนวางแผง ใบล่าสุดเป็นหลัก ใบเก่าของบอทเองคือตัวซ้ำ', () => {
  const plan = planPanelPost([
    panelMsg('111111111111111111', NOW - 60000, ['meovv_verify']),
    panelMsg('222222222222222222', NOW - 5000, ['meovv_verify:123456789012345678']),
    panelMsg('333333333333333331', NOW - 1000, ['meovv_verify'], '555555555555555555')
  ], { botUserId: BOT, markers: 'meovv_verify' });
  assert.equal(plan.keeperId, '222222222222222222');
  assert.deepEqual(plan.duplicateIds, ['111111111111111111']);
});

test('แก้แผงเดิมล้างเนื้อหาเก่า แผงคอมโพเนนต์รุ่นใหม่ไม่พกเนื้อหา/การ์ดฝัง', () => {
  assert.deepEqual(
    normalizePanelEditPayload({ embeds: [{ title: 'ใหม่' }], components: [] }),
    { content: null, embeds: [{ title: 'ใหม่' }], components: [] }
  );
  assert.deepEqual(
    normalizePanelEditPayload({ content: 'สรุป', components: [{ type: 1 }] }),
    { content: 'สรุป', embeds: [], components: [{ type: 1 }] }
  );
  const v2 = normalizePanelEditPayload({ flags: 32768, content: 'x', embeds: [{}], components: [{ type: 17 }] });
  assert.equal('content' in v2, false);
  assert.equal('embeds' in v2, false);
  assert.equal(v2.flags, 32768);
});

test('เหตุผลวางแผงไม่ได้บอกทางแก้เป็นภาษาคน และล็อกแผงใช้ร่วมตัวเดียวกัน', () => {
  assert.match(panelErrorTh({ code: 50013, message: 'Missing Permissions' }), /ไม่มีสิทธิ์เห็นห้อง/);
  assert.match(panelErrorTh({ code: 10008, message: 'Unknown Message' }), /ถูกลบไปแล้ว/);
  assert.equal(sharedPanelLock(), sharedPanelLock());
});
