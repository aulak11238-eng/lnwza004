// เทสต์ซิงก์ฝั่ง Discord จากผลทดสอบจริง: ข้อความออเดอร์ทดสอบสาธารณะ
// แบนเนอร์สตูดิโอ แผงร้านยศ ห้องติดต่อทีมงานซ้ำ และสถานะยกเลิก
// รัน: node --test lib/discordSync.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  buildPublicTestOrderText,
  classifyStudioImage,
  normalizeStudioImageUrl,
  planDuplicateSetupRoomCleanup,
  planPublicTestOrderSync,
  shouldRefreshRoleShopPanel,
  testOrderActions,
  testOrderStatusLabel,
  validateStudioImageBuffer,
  SETUP_ROOM_STANDARD
} from './discordSync.js';
import { renderBannerPng } from './banners.js';
import { createTestModeStore } from './testMode.js';

const GUILD = '111111111111111111';
const USER = '333333333333333333';
const ADMIN = '444444444444444444';
const CHANNEL = '555555555555555555';
const MESSAGE = '666666666666666666';

test('ข้อความออเดอร์ทดสอบสาธารณะตรงสถานะทุกขั้น ไม่โชว์สลิปจำลองหรือรหัสระบบ', () => {
  const base = {
    ref: 'TEST-ABC123', itemTitle: 'ยศพิเศษ (ทดสอบ)', price: 99,
    buyerId: USER, slipNote: 'เบอร์ส่วนตัว 0812345678'
  };
  for (const status of ['awaiting_slip', 'slip_submitted', 'approved_test', 'rejected_test', 'cancelled_test']) {
    const text = buildPublicTestOrderText({ ...base, status });
    assert.ok(text.includes(testOrderStatusLabel(status)), status);
    assert.ok(!text.includes('0812345678'), 'ข้อความสลิปต้องไม่หลุดห้องสาธารณะ');
    assert.ok(!text.includes(status), 'รหัสสถานะภายในต้องไม่โชว์สมาชิก');
  }
  assert.deepEqual(testOrderActions('awaiting_slip'), ['slip', 'cancel']);
  assert.deepEqual(testOrderActions('slip_submitted'), ['approve', 'reject', 'cancel']);
  assert.deepEqual(testOrderActions('approved_test'), []);
  assert.deepEqual(testOrderActions('cancelled_test'), []);
});

test('ออเดอร์ทดสอบมีข้อความสาธารณะแล้วต้องแก้เดิม ไม่โพสต์ใบใหม่ทับ', () => {
  const order = { publicChannelId: CHANNEL, publicMessageId: MESSAGE };
  assert.equal(planPublicTestOrderSync({ order }).action, 'edit');
  assert.equal(planPublicTestOrderSync({ order, messageExists: false }).action, 'recreate');
  assert.equal(planPublicTestOrderSync({ order: {} }).action, 'create');
});

test('ออเดอร์ทดสอบยกเลิกได้ จำข้อความสาธารณะได้ และตารางรุ่นเก่าย้ายโดยไม่ลบแถวเดิม', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-testmode-'));
  const dbPath = path.join(dir, 'cat_cards.db');
  // ตารางรุ่นเก่า: ยังไม่มีสถานะยกเลิกและช่องเก็บข้อความสาธารณะ
  const old = new DatabaseSync(dbPath);
  old.exec(`
    CREATE TABLE test_orders (
      ref TEXT PRIMARY KEY, guild_id TEXT NOT NULL, buyer_id TEXT NOT NULL,
      item_title TEXT NOT NULL, role_id TEXT NOT NULL DEFAULT '',
      price REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'awaiting_slip'
        CHECK (status IN ('awaiting_slip', 'slip_submitted', 'approved_test', 'rejected_test')),
      slip_note TEXT NOT NULL DEFAULT '', decided_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    INSERT INTO test_orders VALUES
      ('TEST-OLD111', '${GUILD}', '${USER}', 'ของเดิม', '', 10, 'awaiting_slip', '', '', '2026-12-21T00:00:00Z', '2026-12-21T00:00:00Z');
  `);
  old.close();

  const store = createTestModeStore({ dbPath });
  const kept = store.getTestOrder('TEST-OLD111');
  assert.equal(kept.itemTitle, 'ของเดิม', 'แถวเดิมต้องไม่หายตอนย้ายตาราง');
  assert.equal(kept.publicChannelId, '');

  const saved = store.setTestOrderPublicMessage('TEST-OLD111', CHANNEL, MESSAGE);
  assert.equal(saved.ok, true);
  assert.equal(saved.order.publicMessageId, MESSAGE);

  // คนอื่นยกเลิกแทนไม่ได้ เจ้าของยกเลิกได้ และยกเลิกซ้ำไม่ได้
  assert.equal(store.cancelTestOrder({
    ref: 'TEST-OLD111', actorId: ADMIN, testModeOn: true
  }).ok, false);
  const cancelled = store.cancelTestOrder({
    ref: 'TEST-OLD111', actorId: USER, testModeOn: true
  });
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.order.status, 'cancelled_test');
  assert.equal(cancelled.order.publicMessageId, MESSAGE, 'เลขข้อความเดิมต้องอยู่ต่อเพื่อแก้สถานะ');
  assert.equal(store.cancelTestOrder({
    ref: 'TEST-OLD111', actorId: USER, testModeOn: true
  }).ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('แบนเนอร์สตูดิโอ SVG แปลงเป็น PNG ที่ Discord แสดงได้จริง', () => {
  assert.deepEqual(classifyStudioImage('/banner/cosmos.svg'), { kind: 'banner-png', bannerId: 'cosmos' });
  assert.equal(
    normalizeStudioImageUrl('/banner/cosmos.svg', 'https://meovvverse.ai.studio'),
    'https://meovvverse.ai.studio/banner/cosmos.png?w=1200&h=400'
  );
  assert.equal(
    normalizeStudioImageUrl('/banner/home-mascot.svg', 'https://meovvverse.ai.studio'),
    'https://meovvverse.ai.studio/banner/nebula.png?w=1200&h=400'
  );
  const png = renderBannerPng('cosmos', 1200, 400);
  const checked = validateStudioImageBuffer(png);
  assert.equal(checked.ok, true);
  assert.equal(checked.ext, 'png');
  assert.ok(checked.sizeBytes <= 8 * 1024 * 1024);
});

test('รูปสตูดิโอตรวจชนิดและขนาดจากเนื้อไฟล์จริง ใช้ไม่ได้มีข้อความสำรองภาษาคน', () => {
  assert.equal(classifyStudioImage('/uploads/banner.png').kind, 'local-file');
  assert.equal(classifyStudioImage('https://example.com/banner.webp').kind, 'remote');
  assert.equal(classifyStudioImage('https://example.com/banner.svg').kind, 'invalid');
  assert.equal(classifyStudioImage('http://example.com/banner.png').kind, 'invalid');
  assert.match(classifyStudioImage('https://example.com/banner.svg').reasonTh, /ข้อความประกาศยังส่งครบ/);
  // นามสกุลหลอก: เนื้อไฟล์ไม่ใช่รูปจริงต้องไม่ผ่าน
  assert.equal(validateStudioImageBuffer(Buffer.from('<svg>not an image</svg>')).ok, false);
  assert.equal(validateStudioImageBuffer(Buffer.alloc(0)).ok, false);
  const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(32)]);
  assert.equal(validateStudioImageBuffer(gif).ext, 'gif');
});

test('บันทึกยศขายบนเว็บต้องสั่งรีเฟรชแผงร้านเดิม บันทึกเรื่องอื่นไม่ต้อง', () => {
  assert.equal(shouldRefreshRoleShopPanel({ roleShopItems: [] }), true);
  assert.equal(shouldRefreshRoleShopPanel({ walletPhone: '0812345678' }), true);
  assert.equal(shouldRefreshRoleShopPanel({ testMode: true }), true);
  assert.equal(shouldRefreshRoleShopPanel({ welcomeTitle: 'สวัสดี' }), false);
  assert.equal(shouldRefreshRoleShopPanel({}), false);
});

const ticketRoom = (id, extra = {}) => ({
  id,
  name: '🎫・ติดต่อทีมงาน',
  topic: 'กดปุ่มเปิดห้องคุยส่วนตัว',
  type: 0,
  hasBotPanel: true,
  hasHumanMessage: false,
  historyKnown: true,
  ...extra
});

test('ห้องติดต่อทีมงานซ้ำ: ใช้ห้องเดิม เก็บกวาดเฉพาะห้องระบบที่ว่างจริง', () => {
  const standard = SETUP_ROOM_STANDARD.ticket;
  const plan = planDuplicateSetupRoomCleanup([
    ticketRoom('111111111111111111'),
    ticketRoom('222222222222222222')
  ], {
    key: 'ticket', name: '🎫・ติดต่อทีมงาน', storedId: '111111111111111111',
    standardNames: standard.names, standardTopics: standard.topics
  });
  assert.equal(plan.keeperId, '111111111111111111');
  assert.deepEqual(plan.deleteIds, ['222222222222222222']);
});

test('ห้องซ้ำที่มีข้อความคน อ่านประวัติไม่ครบ หรือพิสูจน์ไม่ได้ ห้ามลบ', () => {
  const standard = SETUP_ROOM_STANDARD.ticket;
  const opts = {
    key: 'ticket', name: '🎫・ติดต่อทีมงาน', storedId: '111111111111111111',
    standardNames: standard.names, standardTopics: standard.topics
  };
  const withHuman = planDuplicateSetupRoomCleanup([
    ticketRoom('111111111111111111'),
    ticketRoom('222222222222222222', { hasHumanMessage: true })
  ], opts);
  assert.deepEqual(withHuman.deleteIds, []);
  assert.match(withHuman.keepIds[0].reasonTh, /ข้อความของสมาชิก/);

  const unknownHistory = planDuplicateSetupRoomCleanup([
    ticketRoom('111111111111111111'),
    ticketRoom('222222222222222222', { historyKnown: false })
  ], opts);
  assert.deepEqual(unknownHistory.deleteIds, []);

  // ชื่อเหมือนกันอย่างเดียวไม่มีแผงของบอท = คนอาจสร้างเอง ห้ามลบ
  const humanMade = planDuplicateSetupRoomCleanup([
    ticketRoom('111111111111111111'),
    ticketRoom('222222222222222222', { hasBotPanel: false, topic: 'ห้องของฉันเอง' })
  ], opts);
  assert.deepEqual(humanMade.deleteIds, []);
  assert.match(humanMade.keepIds[0].reasonTh, /พิสูจน์ไม่ได้/);
});

test('ห้องซ้ำรุ่นเก่าที่มีเครื่องหมายระบบในหัวข้อยังเก็บกวาดได้เมื่อว่าง', () => {
  const standard = SETUP_ROOM_STANDARD.ticket;
  const plan = planDuplicateSetupRoomCleanup([
    ticketRoom('111111111111111111'),
    {
      id: '222222222222222222', name: '🎫・ขอความช่วยเหลือ',
      topic: 'กดปุ่มเปิดห้องคุยกับทีมดูแล · meovv:auto:ticket', type: 0,
      hasBotPanel: false, hasHumanMessage: false, historyKnown: true
    }
  ], {
    key: 'ticket', name: '🎫・ติดต่อทีมงาน', storedId: '111111111111111111',
    standardNames: standard.names, standardTopics: standard.topics
  });
  assert.deepEqual(plan.deleteIds, ['222222222222222222']);
});
