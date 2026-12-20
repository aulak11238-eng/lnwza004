import test from 'node:test';
import assert from 'node:assert/strict';
import { SETUP_TEMPLATES, ROLE_PERMISSION_MAP, buildAutoSetupPlan, planFulfillment } from './autoSetup.js';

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
