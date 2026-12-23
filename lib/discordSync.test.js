// เทสต์ซิงก์ฝั่ง Discord จากผลใช้งานจริง: ข้อความออเดอร์จำลองสาธารณะ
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
  parsePublicTestOrderText,
  classifyStudioImage,
  normalizeStudioImageUrl,
  planDuplicateSetupRoomCleanup,
  planPublicTestOrderCleanup,
  planPublicTestOrderSync,
  publicTestOrderRefFromText,
  shouldRefreshRoleShopPanel,
  labelDuplicateChannels,
  labelDuplicateRoles,
  planAdminAlertChannel,
  adminAlertSettingsPatch,
  normalizeRoleShopPanelRegistry,
  recordRoleShopPanel,
  forgetRoleShopPanel,
  planRoleShopPanelSync,
  testOrderActions,
  testOrderStatusLabel,
  validateStudioImageBuffer,
  SETUP_ROOM_STANDARD
} from './discordSync.js';
import { createTestModeStore } from './testMode.js';

const GUILD = '111111111111111111';
const USER = '333333333333333333';
const ADMIN = '444444444444444444';
const CHANNEL = '555555555555555555';
const MESSAGE = '666666666666666666';

test('ข้อความออเดอร์จำลองสาธารณะตรงสถานะทุกขั้น ไม่โชว์สลิปจำลองหรือรหัสระบบ', () => {
  const base = {
    ref: 'TEST-ABC123', itemTitle: 'ยศพิเศษ (จำลอง)', price: 99,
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

test('ออเดอร์จำลองมีข้อความสาธารณะแล้วต้องแก้เดิม ไม่โพสต์ใบใหม่ทับ', () => {
  const order = { publicChannelId: CHANNEL, publicMessageId: MESSAGE };
  assert.equal(planPublicTestOrderSync({ order }).action, 'edit');
  assert.equal(planPublicTestOrderSync({ order, messageExists: false }).action, 'recreate');
  assert.equal(planPublicTestOrderSync({ order: {} }).action, 'create');
});

test('ออเดอร์จำลองยกเลิกได้ จำข้อความสาธารณะได้ และตารางรุ่นเก่าย้ายโดยไม่ลบแถวเดิม', () => {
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

test('แบนเนอร์สตูดิโอรุ่นเก่าแปลงเป็นรูปแจกฟรีที่ Discord แสดงได้จริง', () => {
  const classified = classifyStudioImage('/banner/cosmos.svg');
  assert.equal(classified.kind, 'remote');
  assert.match(classified.url, /^https:\/\/images\.pexels\.com\//);
  assert.match(normalizeStudioImageUrl('/banner/cosmos.svg', 'https://meovvverse.ai.studio'), /^https:\/\/images\.pexels\.com\//);
  assert.match(normalizeStudioImageUrl('/banner/home-mascot.svg', 'https://meovvverse.ai.studio'), /^https:\/\/images\.pexels\.com\//);
  const png = Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), Buffer.alloc(64)]);
  const checked = validateStudioImageBuffer(png);
  assert.equal(checked.ok, true);
  assert.equal(checked.ext, 'png');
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

test('ชื่อห้องซ้ำแยกด้วยป้ายหมวด ตำแหน่ง รหัสสั้น ชื่อจริงไม่เปลี่ยน', () => {
  const labeled = labelDuplicateChannels([
    { id: '111111111111111111', name: 'หมวดร้าน', type: 4, position: 0 },
    { id: '222222222222222222', name: 'หมวดเกม', type: 4, position: 5 },
    { id: '333333333333333333', name: 'หน้าร้าน', type: 0, parentId: '111111111111111111', position: 1 },
    { id: '444444444444444444', name: 'หน้าร้าน', type: 0, parentId: '222222222222222222', position: 6 },
    { id: '555555555555555555', name: 'ประกาศ', type: 0, parentId: '111111111111111111', position: 2 }
  ]);
  const shops = labeled.filter(c => c.name === 'หน้าร้าน');
  assert.equal(shops.length, 2);
  assert.ok(shops.every(c => c.name === 'หน้าร้าน' && c.duplicateName));
  assert.match(shops[0].label, /หมวด หมวดร้าน · ตำแหน่ง 1 · #3333/);
  assert.match(shops[1].label, /หมวด หมวดเกม · ตำแหน่ง 6 · #4444/);
  assert.notEqual(shops[0].label, shops[1].label);
  const unique = labeled.find(c => c.name === 'ประกาศ');
  assert.equal(unique.label, 'ประกาศ');
  assert.equal(unique.duplicateName, false);
});

test('ชื่อยศซ้ำแยกด้วยป้ายตำแหน่งและรหัสสั้น ชื่อจริงไม่เปลี่ยน', () => {
  const labeled = labelDuplicateRoles([
    { id: '111111111111111111', name: 'VIP', position: 10 },
    { id: '222222222222222222', name: 'VIP', position: 4 },
    { id: '333333333333333333', name: 'สมาชิก', position: 1 }
  ]);
  assert.match(labeled[0].label, /^VIP · ตำแหน่ง 10 · #1111$/);
  assert.match(labeled[1].label, /^VIP · ตำแหน่ง 4 · #2222$/);
  assert.equal(labeled[2].label, 'สมาชิก');
  assert.ok(labeled.every(r => r.name === 'VIP' || r.name === 'สมาชิก'));
});

const alertChannel = (id, extra = {}) => ({
  id, name: '🔔・แจ้งเตือนระบบ', topic: 'ออเดอร์ เหตุการณ์ และกัน raid',
  type: 0, isPrivate: true, ...extra
});

test('ห้องแจ้งเตือนแอดมิน: ไม่มีห้องเลยให้สร้างใหม่ครั้งเดียว', () => {
  const plan = planAdminAlertChannel({ settings: {}, channels: [] });
  assert.equal(plan.action, 'create');
  assert.equal(plan.room.name, '🔔・แจ้งเตือนระบบ');
});

test('ห้องแจ้งเตือนแอดมิน: ห้องเดิมของระบบใช้ต่อ เติมเฉพาะช่องที่ว่าง', () => {
  const plan = planAdminAlertChannel({
    settings: { paymentLogChannelId: '999999999999999999' },
    storedAlertId: '111111111111111111',
    channels: [alertChannel('111111111111111111')]
  });
  assert.equal(plan.action, 'reuse');
  assert.equal(plan.channelId, '111111111111111111');
  assert.equal(plan.patch.paymentLogChannelId, '111111111111111111', 'ช่องชี้ไปห้องที่หายต้องเติมห้องจริง');
  assert.equal(plan.patch.ticketLogChannelId, '111111111111111111');
  assert.equal(plan.patch.automod.logChannelId, '111111111111111111');
});

test('ห้องแจ้งเตือนแอดมิน: ห้องที่แอดมินเลือกเองไม่ถูกย้ายหรือทับ', () => {
  const mine = { id: '222222222222222222', name: 'ออเดอร์ของฉัน', topic: '', type: 0, isPrivate: true };
  const plan = planAdminAlertChannel({
    settings: {
      paymentLogChannelId: mine.id,
      ticketLogChannelId: '333333333333333333',
      automod: { enabled: false, logChannelId: '444444444444444444' }
    },
    channels: [mine, alertChannel('333333333333333333'), alertChannel('444444444444444444')]
  });
  assert.equal(plan.action, 'reuse');
  assert.equal(plan.channelId, mine.id);
  assert.equal(plan.isSystemRoom, false);
  assert.deepEqual(plan.patch, {}, 'ตั้งไว้ครบแล้วห้ามทับค่าเดิม');
});

test('ห้องแจ้งเตือนแอดมิน: ชื่อตรงแต่เป็นห้องสาธารณะไม่รับมาใช้ ยอดขายห้ามหลุด', () => {
  const plan = planAdminAlertChannel({
    settings: {},
    channels: [alertChannel('111111111111111111', { topic: 'คุยเล่น', isPrivate: false })]
  });
  assert.equal(plan.action, 'create');
  const patch = adminAlertSettingsPatch(
    { automod: { enabled: true, antiSpam: true } }, '555555555555555555', []);
  assert.equal(patch.paymentLogChannelId, '555555555555555555');
  assert.equal(patch.automod.antiSpam, true, 'ค่า automod เดิมต้องอยู่ครบ');
});

test('ทะเบียนแผงร้านบันทึกทุกห้องที่ส่ง ซ้ำห้องเดิมเหลือรายการเดียว', () => {
  let registry = [];
  registry = recordRoleShopPanel(registry, { channelId: '111111111111111111', messageId: '211111111111111111' });
  registry = recordRoleShopPanel(registry, { channelId: '222222222222222222', messageId: '222222222222222221' });
  registry = recordRoleShopPanel(registry, { channelId: '111111111111111111', messageId: '311111111111111111' });
  assert.equal(registry.length, 2);
  assert.equal(registry.find(e => e.channelId === '111111111111111111').messageId, '311111111111111111');
  registry = forgetRoleShopPanel(registry, '222222222222222222');
  assert.deepEqual(registry.map(e => e.channelId), ['111111111111111111']);
  assert.deepEqual(normalizeRoleShopPanelRegistry([{ channelId: 'ไม่ใช่เลข' }, null]), []);
});

test('ซิงก์แผงร้านต้องครบทุกห้องในทะเบียน ไม่หยุดที่แผงแรก', () => {
  const channels = [
    { id: '111111111111111111', name: '🛍️・หน้าร้าน', type: 0 },
    { id: '222222222222222222', name: 'ห้องโปรโมชัน', type: 0 },
    { id: '333333333333333333', name: 'ห้องกิจกรรม', type: 0 },
    { id: '444444444444444444', name: 'ร้านค้าเก่า', type: 0 },
    { id: '555555555555555555', name: 'คุยทั่วไป', type: 0 },
    { id: '666666666666666666', name: 'หน้าร้านเสียง', type: 2 }
  ];
  const plan = planRoleShopPanelSync({
    registry: [
      { channelId: '222222222222222222', messageId: '211111111111111111' },
      { channelId: '333333333333333333', messageId: '311111111111111111' },
      { channelId: '999999999999999999', messageId: '911111111111111111' }
    ],
    storedShopId: '111111111111111111',
    channels
  });
  assert.deepEqual(plan.map(p => p.channelId), [
    '111111111111111111', '222222222222222222', '333333333333333333', '444444444444444444'
  ]);
});

test('ห้องติดต่อซ้ำห้องเสียงชื่อเดียวกันไม่นับเป็นตัวซ้ำของห้องข้อความ', () => {
  const standard = SETUP_ROOM_STANDARD.ticket;
  const plan = planDuplicateSetupRoomCleanup([
    ticketRoom('111111111111111111'),
    ticketRoom('222222222222222222', { type: 2 })
  ], {
    key: 'ticket', name: '🎫・ติดต่อทีมงาน', storedId: '111111111111111111',
    standardNames: standard.names, standardTopics: standard.topics, type: 'text'
  });
  assert.equal(plan.keeperId, '111111111111111111');
  assert.deepEqual(plan.deleteIds, []);
});

test('ห้องติดต่อจากแบบร่างชื่อแต่งที่มีแผงอยู่แล้ว ใช้ห้องเดิม ไม่สร้างห้องมาตรฐานซ้อน', () => {
  const standard = SETUP_ROOM_STANDARD.ticket;
  const plan = planDuplicateSetupRoomCleanup([
    {
      id: '222222222222222222', name: '˚ʚ・ติดต่อทีมงาน-ᴛɪᴄᴋᴇᴛ', topic: '',
      type: 0, nameMatchesKey: true, hasBotPanel: true,
      hasHumanMessage: false, historyKnown: true, scanned: 1
    }
  ], {
    key: 'ticket', name: '🎫・ติดต่อทีมงาน', storedId: '',
    standardNames: standard.names, standardTopics: standard.topics
  });
  assert.equal(plan.keeperId, '222222222222222222');
  assert.deepEqual(plan.deleteIds, []);
});

test('ห้องยืนยันซ้ำสองห้อง ห้องแบบร่างว่างจริงถูกลบ ห้องที่มีข้อความคนเก็บห้องลบเฉพาะแผง', () => {
  const standard = SETUP_ROOM_STANDARD.verify;
  const opts = {
    key: 'verify', name: '🛡️・ยืนยันตัวตน', storedId: '111111111111111111',
    standardNames: standard.names, standardTopics: standard.topics
  };
  const keeper = {
    id: '111111111111111111', name: '🛡️・ยืนยันตัวตน',
    topic: 'กดปุ่มเดียวรับยศสมาชิก', type: 0, nameMatchesKey: true,
    hasBotPanel: true, hasHumanMessage: false, historyKnown: true, scanned: 1
  };
  const blueprintRoom = extra => ({
    id: '222222222222222222', name: '˚ʚ・ยืนยันตัวตน-ᴠᴇʀɪғʏ', topic: '',
    type: 0, nameMatchesKey: true, hasBotPanel: true,
    hasHumanMessage: false, historyKnown: true, scanned: 1, ...extra
  });
  const emptyDup = planDuplicateSetupRoomCleanup([keeper, blueprintRoom({})], opts);
  assert.equal(emptyDup.keeperId, '111111111111111111');
  assert.deepEqual(emptyDup.deleteIds, ['222222222222222222']);
  assert.deepEqual(emptyDup.panelCleanupIds, []);

  const withHuman = planDuplicateSetupRoomCleanup(
    [keeper, blueprintRoom({ hasHumanMessage: true, historyKnown: false, scanned: 3 })], opts
  );
  assert.deepEqual(withHuman.deleteIds, []);
  assert.deepEqual(withHuman.panelCleanupIds, ['222222222222222222']);
  assert.match(withHuman.keepIds[0].reasonTh, /ข้อความของสมาชิก/);
});

test('ห้องตั๋วส่วนตัวที่เปิดค้างอยู่ ไม่เป็นห้องหลักและไม่ถูกลบเป็นตัวซ้ำ', () => {
  const standard = SETUP_ROOM_STANDARD.ticket;
  const plan = planDuplicateSetupRoomCleanup([
    ticketRoom('111111111111111111'),
    {
      id: '222222222222222222', name: 'ticket-somchai-1234', topic: '',
      type: 0, nameMatchesKey: false, hasBotPanel: false,
      hasHumanMessage: false, historyKnown: true, scanned: 1
    }
  ], {
    key: 'ticket', name: '🎫・ติดต่อทีมงาน', storedId: '111111111111111111',
    standardNames: standard.names, standardTopics: standard.topics
  });
  assert.equal(plan.keeperId, '111111111111111111');
  assert.deepEqual(plan.deleteIds, []);
  assert.deepEqual(plan.panelCleanupIds, []);
});

test('ห้องมาตรฐานว่างสนิทที่ตัวติดตั้งสร้างค้างไว้ เก็บกวาดได้เมื่อมีห้องหลักแล้ว', () => {
  const standard = SETUP_ROOM_STANDARD.ticket;
  const plan = planDuplicateSetupRoomCleanup([
    ticketRoom('111111111111111111'),
    ticketRoom('222222222222222222', { hasBotPanel: false, scanned: 0 })
  ], {
    key: 'ticket', name: '🎫・ติดต่อทีมงาน', storedId: '111111111111111111',
    standardNames: standard.names, standardTopics: standard.topics
  });
  assert.deepEqual(plan.deleteIds, ['222222222222222222']);
});

test('อ่านใบกลับจากข้อความสาธารณะ เลขใบต้องตรงปุ่มที่กด', () => {
  const text = buildPublicTestOrderText({
    ref: 'TEST-ABC123', itemTitle: 'ยศพิเศษ (จำลอง)', price: 99,
    status: 'slip_submitted', buyerId: '333333333333333333'
  });
  const parsed = parsePublicTestOrderText(text, 'TEST-ABC123');
  assert.equal(parsed.ref, 'TEST-ABC123');
  assert.equal(parsed.itemTitle, 'ยศพิเศษ (จำลอง)');
  assert.equal(parsed.price, 99);
  assert.equal(parsed.status, 'slip_submitted');
  assert.equal(parsed.buyerId, '333333333333333333');
  assert.equal(parsePublicTestOrderText(text, 'TEST-OTHER1'), null);
});

// อาการจริง: ห้องติดต่อทีมงานและห้องทีมงานซ้ำอย่างละสองห้อง
// ห้องซ้ำที่บอทเห็นไม่ได้ต้องบอกให้เติมสิทธิ์ ไม่ใช่เก็บไว้เงียบ ๆ
test('ห้องซ้ำที่บอทเห็นไม่ได้ บอกห้องและทางแก้ ไม่ลบห้องหรือแผงมั่ว', () => {
  const standard = SETUP_ROOM_STANDARD.ticket;
  const plan = planDuplicateSetupRoomCleanup([
    ticketRoom('111111111111111111'),
    ticketRoom('222222222222222222', {
      hasBotPanel: false, historyKnown: false, botCanSee: false
    }),
    // ห้องตั๋วส่วนตัวที่เปิดค้างอยู่ ไม่ใช่ห้องซ้ำ ห้ามแตะเด็ดขาด
    {
      id: '333333333333333333', name: 'ticket-user-1234', topic: '', type: 0,
      hasBotPanel: true, hasHumanMessage: true, historyKnown: false
    }
  ], {
    key: 'ticket', name: '🎫・ติดต่อทีมงาน', storedId: '111111111111111111',
    standardNames: standard.names, standardTopics: standard.topics
  });
  assert.equal(plan.keeperId, '111111111111111111');
  assert.equal(plan.keeperName, '🎫・ติดต่อทีมงาน');
  assert.deepEqual(plan.deleteIds, []);
  assert.deepEqual(plan.panelCleanupIds, []);
  assert.equal(plan.keepIds.length, 1);
  assert.equal(plan.keepIds[0].action, 'repair_access');
  assert.match(plan.keepIds[0].reasonTh, /ติดต่อทีมงาน/);
  assert.match(plan.keepIds[0].reasonTh, /Manage Roles/);
});

test('ห้องทีมงานซ้ำ มีข้อความคนเก็บห้องลบเฉพาะแผง ว่างจริงลบห้อง', () => {
  const standard = SETUP_ROOM_STANDARD.staff;
  const staffRoom = (id, extra = {}) => ({
    id, name: '🔒・ห้องทีมงาน', topic: 'แผงหลักและคุยงานภายใน', type: 0,
    hasBotPanel: true, hasHumanMessage: false, historyKnown: true, ...extra
  });
  const opts = {
    key: 'staff', name: '🔒・ห้องทีมงาน', storedId: '111111111111111111',
    standardNames: standard.names, standardTopics: standard.topics
  };
  const withHuman = planDuplicateSetupRoomCleanup([
    staffRoom('111111111111111111'),
    staffRoom('222222222222222222', { hasHumanMessage: true, historyKnown: false })
  ], opts);
  assert.equal(withHuman.keeperName, '🔒・ห้องทีมงาน');
  assert.deepEqual(withHuman.deleteIds, []);
  assert.deepEqual(withHuman.panelCleanupIds, ['222222222222222222']);
  assert.equal(withHuman.keepIds[0].action, 'panel_cleanup');

  const empty = planDuplicateSetupRoomCleanup([
    staffRoom('111111111111111111'),
    staffRoom('222222222222222222')
  ], opts);
  assert.deepEqual(empty.deleteIds, ['222222222222222222']);
});

// ห้องทีมงาน/ติดต่อทีมงานจากแบบร่างชื่อแต่ง ไม่มีแผงประจำ แต่ตัวสร้าง
// ใส่สิทธิ์แยกของบอทไว้และห้องว่างจริง ต้องเก็บกวาดเป็นห้องซ้ำได้
test('ห้องชื่อแต่งว่างมีสิทธิ์บอทแยกไว้ ลบได้ คนสร้างเองเก็บไว้', () => {
  const staff = SETUP_ROOM_STANDARD.staff;
  const keeper = {
    id: '111111111111111111', name: '🔒・ห้องทีมงาน', topic: 'แผงหลักและคุยงานภายใน',
    type: 0, hasBotPanel: true, hasHumanMessage: false, historyKnown: true, scanned: 2
  };
  const opts = {
    key: 'staff', name: '🔒・ห้องทีมงาน', storedId: keeper.id,
    standardNames: staff.names, standardTopics: staff.topics
  };
  const blueprintEmpty = planDuplicateSetupRoomCleanup([keeper, {
    id: '222222222222222222', name: '🔒✧ห้องทีมงาน✧', topic: '', type: 0,
    nameMatchesKey: true, hasBotPanel: false, hasBotOverwrite: true,
    hasHumanMessage: false, historyKnown: true, scanned: 0
  }], opts);
  assert.deepEqual(blueprintEmpty.deleteIds, ['222222222222222222']);

  const humanEmpty = planDuplicateSetupRoomCleanup([keeper, {
    id: '333333333333333333', name: '🔒✧ห้องทีมงาน✧', topic: '', type: 0,
    nameMatchesKey: true, hasBotPanel: false, hasBotOverwrite: false,
    hasHumanMessage: false, historyKnown: true, scanned: 0
  }], opts);
  assert.deepEqual(humanEmpty.deleteIds, []);
  assert.equal(humanEmpty.keepIds[0].action, 'keep');
});

test('รูปแผงทุกทางเป็นรูปแจกฟรีหรือไฟล์ภาพจริง ไม่มี SVG หลุดเข้า embed', () => {
  const origin = 'https://meovvverse.ai.studio';
  for (const raw of ['/brand/meovv-cover.png','/brand/รูปเก่า.gif',`${origin}/brand/meovv-avatar.png`,'/cards/luma/luma_prao.svg','/banner/ไม่มีชื่อนี้.png']) {
    const classified = classifyStudioImage(raw);
    assert.equal(classified.kind, 'remote', raw);
    assert.match(classified.url, /^https:\/\/(images\.pexels\.com|thumb\.wikimedia\.org)\//, raw);
  }
  assert.match(normalizeStudioImageUrl('/brand/รูปเก่า.png', origin), /^https:\/\/images\.pexels\.com\//);
  assert.match(normalizeStudioImageUrl('/cards/luma/luma_prao.svg', origin), /^https:\/\/images\.pexels\.com\//);
  assert.match(normalizeStudioImageUrl('/banner/ไม่มีชื่อนี้.svg', origin), /^https:\/\/images\.pexels\.com\//);
  assert.equal(normalizeStudioImageUrl('https://example.com/art.svg', origin), '');
  assert.match(normalizeStudioImageUrl('https://example.com/banner/cosmos.svg', origin), /^https:\/\/images\.pexels\.com\//);
  assert.equal(normalizeStudioImageUrl('https://example.com/banner/cosmos.png', origin), 'https://example.com/banner/cosmos.png');
  assert.equal(normalizeStudioImageUrl('https://example.com/photos/cat.png', origin), 'https://example.com/photos/cat.png');
});

// อาการจริง: ออเดอร์จำลองใบเดียวกันมีข้อความสาธารณะสองใบ ใบหนึ่งยกเลิก
// แล้ว อีกใบยังค้างรอส่งสลิป ตัววางแผนต้องเก็บใบหลักตามฐานข้อมูลและ
// ชี้ใบซ้ำของบอทเองให้ลบ โดยไม่แตะข้อความคนหรือข้อความที่แค่อ้างเลขใบ
test('กวาดใบซ้ำเก่า: เก็บใบยกเลิกที่เป็นใบหลัก ลบใบรอสลิปของบอทเอง ไม่แตะข้อความคน', () => {
  const BOT = '999999999999999999';
  const base = { ref: 'TEST-ABC123', itemTitle: 'ยศพิเศษ (จำลอง)', price: 99, buyerId: USER };
  const keeperText = buildPublicTestOrderText({ ...base, status: 'cancelled_test' });
  const staleText = buildPublicTestOrderText({ ...base, status: 'awaiting_slip' });
  const plan = planPublicTestOrderCleanup([
    { id: '700000000000000002', authorId: BOT, text: staleText, createdTimestamp: 2000 },
    { id: '700000000000000001', authorId: BOT, text: keeperText, createdTimestamp: 1000 },
    // คนพิมพ์อ้างเลขใบเดียวกัน ห้ามเข้าแผนลบเด็ดขาด
    { id: '700000000000000003', authorId: USER, text: staleText, createdTimestamp: 3000 },
    // บอทตัวอื่นโพสต์รูปแบบเดียวกันก็ไม่ใช่ของเรา ไม่แตะ
    { id: '700000000000000004', authorId: '888888888888888888', text: staleText, createdTimestamp: 4000 },
    // ข้อความบอทเองที่แค่พูดถึงเลขใบ ไม่มีบรรทัดสถานะ/ปุ่มของใบนั้น
    { id: '700000000000000005', authorId: BOT, text: 'ออเดอร์จำลอง `TEST-ABC123` ปิดไปแล้วนะ', createdTimestamp: 5000 }
  ], {
    botUserId: BOT,
    orders: [{ ref: base.ref, status: 'cancelled_test', publicMessageId: '700000000000000001' }]
  });
  assert.equal(plan.groups.length, 1);
  assert.equal(plan.groups[0].keeperId, '700000000000000001');
  assert.deepEqual(plan.groups[0].deleteIds, ['700000000000000002']);
  assert.equal(plan.groups[0].needsEdit, false);
  assert.equal(plan.duplicateCount, 1);
  assert.equal(publicTestOrderRefFromText('ออเดอร์จำลอง `TEST-ABC123` ปิดไปแล้วนะ'), '');
  assert.equal(publicTestOrderRefFromText(staleText), 'TEST-ABC123');
  // ไม่รู้รหัสบอท ไม่วางแผนลบอะไรทั้งนั้น
  assert.deepEqual(planPublicTestOrderCleanup([
    { id: '700000000000000001', authorId: BOT, text: staleText }
  ], { orders: [] }).groups, []);
});

test('กวาดใบซ้ำเก่า: ใบหลักสถานะเก่าต้องแก้ก่อนลบ และใบไม่มีในฐานเก็บใบที่จบแล้ว', () => {
  const BOT = '999999999999999999';
  const base = { ref: 'TEST-DEF456', itemTitle: 'สินค้าจำลอง', price: 10, buyerId: USER };
  const awaiting = buildPublicTestOrderText({ ...base, status: 'awaiting_slip' });
  const slipped = buildPublicTestOrderText({ ...base, status: 'slip_submitted' });
  const plan = planPublicTestOrderCleanup([
    { id: '700000000000000011', authorId: BOT, text: awaiting, createdTimestamp: 1000 },
    { id: '700000000000000012', authorId: BOT, text: awaiting, createdTimestamp: 2000 }
  ], {
    botUserId: BOT,
    orders: [{ ref: base.ref, status: 'slip_submitted', publicMessageId: '700000000000000011' }]
  });
  assert.equal(plan.groups[0].keeperId, '700000000000000011');
  assert.equal(plan.groups[0].needsEdit, true, 'ใบหลักยังรอสลิปทั้งที่ส่งสลิปแล้ว ต้องแก้ก่อนลบใบซ้ำ');
  assert.deepEqual(plan.groups[0].deleteIds, ['700000000000000012']);
  assert.ok(slipped.includes('ส่งสลิปจำลองแล้ว'));

  // ฐานข้อมูลไม่มีใบนี้ (ใบเก่าจากอีกเครื่อง) ใบยกเลิกแล้วชนะใบรอสลิป
  // ไม่ว่าใบไหนโพสต์ก่อน จะได้ไม่เหลือใบค้างรอสลิปเป็นใบเดียว
  const orphanBase = { ...base, ref: 'TEST-OLD999' };
  const orphan = planPublicTestOrderCleanup([
    { id: '700000000000000021', authorId: BOT, createdTimestamp: 1000,
      text: buildPublicTestOrderText({ ...orphanBase, status: 'awaiting_slip' }) },
    { id: '700000000000000022', authorId: BOT, createdTimestamp: 2000,
      text: buildPublicTestOrderText({ ...orphanBase, status: 'cancelled_test' }) }
  ], { botUserId: BOT, orders: [] });
  assert.equal(orphan.groups[0].orphan, true);
  assert.equal(orphan.groups[0].keeperId, '700000000000000022');
  assert.deepEqual(orphan.groups[0].deleteIds, ['700000000000000021']);
});

test('ซิงก์แผงร้านไม่หยิบห้องกฎกติกาเป็นห้องหน้าร้านจากชื่อ', () => {
  const plan = planRoleShopPanelSync({
    registry: [],
    storedShopId: '',
    channels: [
      { id: '111111111111111111', name: '📜・กฎกติการ้านค้า', type: 0 },
      { id: '222222222222222222', name: '🛍️・หน้าร้าน', type: 0 }
    ]
  });
  assert.deepEqual(plan.map(p => p.channelId), ['222222222222222222']);
});
