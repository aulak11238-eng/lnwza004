import test from 'node:test';
import assert from 'node:assert/strict';
import { SETUP_TEMPLATES, ROLE_PERMISSION_MAP, STARTER_ROOM_KEYS, INTEREST_PACKS, buildAutoSetupPlan, planFulfillment, planInterestUnlock, buildStarterGuide } from './autoSetup.js';

test('มีเทมเพลตสำเร็จรูปสามแบบและห้องครบ', () => {
  assert.deepEqual(Object.keys(SETUP_TEMPLATES), ['shop', 'community', 'game']);
  for (const tpl of Object.values(SETUP_TEMPLATES)) assert.ok(tpl.rooms.length >= 7);
});

test('แผนยศแยกแจกอัตโนมัติ ซื้อ และให้เอง', () => {
  assert.deepEqual(ROLE_PERMISSION_MAP.map(x => x.grant), ['auto', 'purchase', 'manual-only']);
});

test('แผนตั้งค่าข้ามของที่มีแล้ว ไม่สร้างซ้ำ', () => {
  const plan = buildAutoSetupPlan('shop', {
    autoRoleId: '111111111111111111', staffRoleId: '222222222222222222',
    welcomeEnabled: true, welcomeChannelId: '333333333333333333',
    automod: { enabled: true, logChannelId: '444444444444444444' }
  }, { rooms: { welcome: '333333333333333333' }, panelsPosted: true, controlPanelPosted: true });
  assert.ok(plan.doneCount >= 5);
  assert.ok(!plan.todo.some(x => x.id === 'roles'));
});

test('ส่งมอบเฉพาะจ่ายครบ พร้อมลองซ้ำและปุ่มช่วยเหลือ', () => {
  assert.equal(planFulfillment({ status: 'pending', roleId: '1' }).ok, false);
  const plan = planFulfillment({ status: 'paid', ref: 'MV-1', roleId: '1', openRoom: true, deliveredItem: 'KEY' }, 1);
  assert.deepEqual(plan.actions, ['grant_role', 'open_room', 'send_key']);
  assert.equal(plan.retry, true);
  assert.equal(plan.helpButton, true);
  assert.equal(plan.idempotencyKey, 'MV-1:fulfill');
});


test('ชุมชนเริ่มเล็ก ห้องพื้นฐาน 5 ห้อง ที่เหลือปลดล็อกตามความสนใจ', () => {
  assert.deepEqual(STARTER_ROOM_KEYS.community, ['welcome', 'verify', 'general', 'staff', 'alerts']);
  const plan = buildAutoSetupPlan('community', {}, {});
  assert.deepEqual(plan.starterRoomKeys, [...STARTER_ROOM_KEYS.community]);
  assert.ok(!plan.steps.some(x => x.id === 'room:cards'));
  assert.ok(plan.steps.some(x => x.id === 'guide'));
  assert.ok(plan.lockedInterests.some(p => p.id === 'cards'));
  // หมวดที่ยังไม่ปลดล็อกไม่นับเป็นงานค้าง
  assert.ok(!plan.todo.some(x => x.id.includes('cards')));
});

test('ปลดล็อกความสนใจสร้างเฉพาะห้องที่เลือก ไม่ซ้ำของเดิม', () => {
  const plan = planInterestUnlock('community', ['cards', 'voice', 'ไม่มีจริง'], { cards: '111111111111111111' });
  assert.deepEqual(plan.create.map(r => r.key), ['voice']);
  assert.equal(plan.create[0].type, 'voice');
  assert.deepEqual(plan.unknown, ['ไม่มีจริง']);
  assert.ok(plan.locked.includes('shop'));
  const shop = planInterestUnlock('shop', ['cards', 'shop'], {});
  assert.deepEqual(shop.create, []); // ร้านสร้างครบตั้งแต่เริ่ม
  assert.ok(INTEREST_PACKS.length >= 6);
});

test('คู่มือเริ่มต้นบอกทางกดปุ่มและเรื่องที่เจ้าของทำเอง', () => {
  const guide = buildStarterGuide('community', { guildName: 'กลุ่มเพื่อน @everyone' });
  assert.match(guide.titleTh, /คู่มือเริ่มต้น/);
  assert.ok(!guide.titleTh.includes('@everyone'));
  assert.ok(guide.lines.some(l => l.includes('ความสนใจ')));
  assert.ok(guide.ownerLinesTh.some(l => l.includes('ยศทีมงาน')));
  const shopGuide = buildStarterGuide('shop', {});
  assert.ok(shopGuide.ownerLinesTh.some(l => l.includes('เบอร์รับเงิน')));
});

test('ห้องระบบทุกห้องมีหมวดหมู่ประจำ สิทธิ์หมวดตรงกับห้องข้างใน', async () => {
  const { SETUP_CATEGORIES, categoryForRoomKey } = await import('./autoSetup.js');
  for (const tpl of Object.values(SETUP_TEMPLATES)) {
    for (const [key, , visibility] of tpl.rooms) {
      const category = categoryForRoomKey(key);
      assert.ok(category, `ห้อง ${key} ต้องมีหมวด`);
      assert.equal(category.visibility, visibility, `หมวดของห้อง ${key}`);
    }
  }
  for (const pack of INTEREST_PACKS) {
    for (const [key] of pack.rooms) assert.ok(categoryForRoomKey(key), `ห้องแพ็ก ${key}`);
  }
  assert.equal(categoryForRoomKey('welcome').name, '📌 เริ่มต้นใช้งาน');
  assert.equal(categoryForRoomKey('shop').id, 'shop');
  assert.equal(categoryForRoomKey('alerts').visibility, 'staff');
  assert.equal(categoryForRoomKey('ไม่มีจริง'), null);
  assert.ok(Object.keys(SETUP_CATEGORIES).length >= 4);
});
