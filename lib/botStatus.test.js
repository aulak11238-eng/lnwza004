// เทสต์สถานะบอทชุดเดียว + กันแผงซ้ำ
// รัน: node --test lib/botStatus.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveBotStatus, botNotReadyMessage } from './botStatus.js';
import { panelKey, welcomeCardKey, createKeyedLock, isRecentWelcomeCard } from './panelDedupe.js';

const NOW = Date.parse('2026-12-21T10:00:00Z');
const iso = ms => new Date(ms).toISOString();

test('โปรเซสอยู่แต่ยังล็อกอินไม่เสร็จ ไม่โชว์ออนไลน์', () => {
  const s = deriveBotStatus(
    { running: true, botTag: null, startedAt: iso(NOW - 5000) },
    { hasToken: true, nowMs: NOW }
  );
  assert.equal(s.state, 'starting');
  assert.equal(s.online, false);
  assert.match(s.messageTh, /กำลังเชื่อมต่อ/);
});

test('ออนไลน์จริงต้องมีชื่อบอทและสัญญาณชีพสด', () => {
  const s = deriveBotStatus(
    { running: true, botTag: 'meovv#0001', lastHeartbeatAt: iso(NOW - 10000) },
    { hasToken: true, nowMs: NOW }
  );
  assert.equal(s.state, 'online');
  assert.equal(s.online, true);
  assert.equal(botNotReadyMessage(s), '');
});

test('สัญญาณชีพเงียบนาน = ค้าง ไม่ตอบ กดลองเชื่อมใหม่ได้', () => {
  const s = deriveBotStatus(
    { running: true, botTag: 'meovv#0001', lastHeartbeatAt: iso(NOW - 5 * 60000) },
    { hasToken: true, nowMs: NOW }
  );
  assert.equal(s.state, 'stale');
  assert.equal(s.online, false);
  assert.equal(s.canRetry, true);
  assert.match(botNotReadyMessage(s), /ลองเชื่อมใหม่/);
});

test('หลุดแล้วรอเชื่อมเอง บอกเวลารอและกดเริ่มทันทีได้', () => {
  const s = deriveBotStatus(
    { running: false, reconnectAt: iso(NOW + 20000), reconnectAttempts: 2 },
    { hasToken: true, nowMs: NOW }
  );
  assert.equal(s.state, 'reconnecting');
  assert.match(s.messageTh, /20 วินาที/);
  assert.equal(s.canRetry, true);
});

test('ไม่มีกุญแจบอท บอกตรง ๆ ว่าต้องใส่ก่อน ไม่ชวนกดลองซ้ำเปล่า ๆ', () => {
  const s = deriveBotStatus({ running: false }, { hasToken: false, nowMs: NOW });
  assert.equal(s.state, 'no_token');
  assert.equal(s.canRetry, false);
});

test('ออฟไลน์พร้อมสาเหตุล่าสุด ผู้ใช้รู้ว่าเกิดอะไร', () => {
  const s = deriveBotStatus(
    { running: false, lastError: 'เชื่อมต่อ Discord ไม่สำเร็จ' },
    { hasToken: true, nowMs: NOW }
  );
  assert.equal(s.state, 'offline');
  assert.match(s.messageTh, /เชื่อมต่อ Discord ไม่สำเร็จ/);
});

test('กุญแจแผงใช้ห้องบวกชนิดแผง ห้องเดียวกันคนละชนิดไม่ชนกัน', () => {
  assert.equal(panelKey('123', 'meovv_verify'), '123:meovv_verify');
  assert.equal(panelKey('123', ['meovv_welcome_info', 'meovv_verify']), '123:meovv_welcome_info');
  assert.notEqual(panelKey('123', 'meovv_verify'), panelKey('123', 'meovv_ticket_open'));
  assert.equal(welcomeCardKey('g1', 'u1'), 'welcome:g1:u1');
});

test('ล็อกกุญแจเดียวกันเรียงคิว ทางที่สองเห็นผลของทางแรก', async () => {
  const lock = createKeyedLock();
  const posted = [];
  const postPanel = () => lock.run(panelKey('room1', 'meovv_verify'), async () => {
    // จำลองสแกนห้องช้า: ถ้าไม่เรียงคิว ทั้งสองทางจะไม่เจอแผงเดิมแล้วโพสต์ซ้ำ
    await new Promise(r => setTimeout(r, 10));
    if (posted.length) return 'updated';
    posted.push('panel');
    return 'posted';
  });
  const results = await Promise.all([postPanel(), postPanel(), postPanel()]);
  assert.deepEqual(results, ['posted', 'updated', 'updated']);
  assert.equal(posted.length, 1);
});

test('ล็อกกุญแจต่างกันทำพร้อมกันได้ ไม่หน่วงกัน', async () => {
  const lock = createKeyedLock();
  const order = [];
  await Promise.all([
    lock.run('a', async () => { await new Promise(r => setTimeout(r, 20)); order.push('a'); }),
    lock.run('b', async () => { order.push('b'); })
  ]);
  assert.deepEqual(order, ['b', 'a']);
});

test('การ์ดต้อนรับใบเดิมของบอทที่เพิ่งทักคนนี้ นับเป็นตัวซ้ำ', () => {
  const msg = {
    author: { id: '999', bot: true },
    createdTimestamp: NOW - 30000,
    content: '',
    embeds: [{ description: 'สวัสดี <@333333333333333333> ยินดีต้อนรับ' }]
  };
  assert.equal(isRecentWelcomeCard(msg, { botUserId: '999', userId: '333333333333333333', nowMs: NOW }), true);
  // ข้อความเก่าเกินช่วง หรือทักคนอื่น ไม่นับ
  assert.equal(isRecentWelcomeCard(
    { ...msg, createdTimestamp: NOW - 3600000 },
    { botUserId: '999', userId: '333333333333333333', nowMs: NOW }
  ), false);
  assert.equal(isRecentWelcomeCard(msg, { botUserId: '999', userId: '444444444444444444', nowMs: NOW }), false);
  // ข้อความของคนอื่นที่แท็กสมาชิก ไม่ใช่การ์ดของบอท
  assert.equal(isRecentWelcomeCard(
    { ...msg, author: { id: '555', bot: false } },
    { botUserId: '999', userId: '333333333333333333', nowMs: NOW }
  ), false);
});

test('กุญแจใช้ไม่ได้ โชว์สถานะต้องแก้ก่อนพร้อมวิธีแก้ ไม่วนเงียบ', () => {
  const s = deriveBotStatus(
    { running: false, fatalError: true, lastError: 'กุญแจบอทใช้ไม่ได้ เปลี่ยนกุญแจในที่เก็บลับแล้วกดลองเชื่อมใหม่' },
    { hasToken: true, nowMs: NOW }
  );
  assert.equal(s.state, 'fatal');
  assert.equal(s.online, false);
  assert.equal(s.canRetry, true);
  assert.match(s.messageTh, /ที่เก็บลับ/);
});

test('รอเชื่อมใหม่ โชว์สาเหตุล่าสุดด้วย ไม่ใช่แค่ตัวเลขนับถอยหลัง', () => {
  const s = deriveBotStatus(
    { running: false, reconnectAt: iso(NOW + 30000), reconnectAttempts: 3, lastError: 'เชื่อมต่อ Discord ค้างนานผิดปกติ' },
    { hasToken: true, nowMs: NOW }
  );
  assert.equal(s.state, 'reconnecting');
  assert.match(s.messageTh, /30 วินาที/);
  assert.match(s.messageTh, /ค้างนานผิดปกติ/);
});


test('เกตเวย์หลุดหลังสัญญาณชีพล่าสุด ไม่โชว์ออนไลน์ค้าง', () => {
  const s = deriveBotStatus(
    {
      running: true, botTag: 'meovv#0001',
      lastHeartbeatAt: iso(NOW - 10000),
      gatewayState: 'disconnected',
      gatewayDisconnectedAt: iso(NOW - 5000)
    },
    { hasToken: true, nowMs: NOW }
  );
  assert.equal(s.online, false);
  assert.equal(s.state, 'reconnecting');
});

test('ลองเรียกบอทจริงไม่ตอบ ลดสถานะเป็นไม่ตอบ ไม่เขียวหลอก', async () => {
  const { probeBotStatus, derivePublicBotComponent } = await import('./botStatus.js');
  const runtime = { running: true, botTag: 'meovv#0001', lastHeartbeatAt: iso(NOW - 5000) };
  const ok = await probeBotStatus(runtime, { nowMs: NOW, probe: async () => true });
  assert.equal(ok.online, true);
  assert.equal(derivePublicBotComponent(ok).status, 'operational');
  const dead = await probeBotStatus(runtime, {
    nowMs: NOW, timeoutMs: 20,
    probe: () => new Promise(r => setTimeout(() => r(true), 200))
  });
  assert.equal(dead.online, false);
  assert.equal(dead.state, 'unresponsive');
  assert.equal(derivePublicBotComponent(dead).status, 'degraded');
  assert.match(derivePublicBotComponent(dead).noteTh, /ไม่ตอบ/);
});
