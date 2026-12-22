import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSellableRole,
  pickRoleShopPanelChannel,
  suggestRoleShopItems,
  validateRoleShopDraft
} from './roleShopSetup';

// จำลองยศในเซิร์ฟเวอร์ใช้งาน: มียศเจ้าของ ทีมงาน VIP และสมาชิกธรรมดา
const roles = [
  { id: '1', name: 'Owner', dangerous: true },
  { id: '2', name: 'ทีมงาน', dangerous: false },
  { id: '3', name: 'VIP', dangerous: false },
  { id: '4', name: 'Premium Plus', dangerous: false },
  { id: '5', name: 'สมาชิก', dangerous: false },
  { id: '6', name: '@everyone', dangerous: false },
  { id: '7', name: 'นักสะสมการ์ด', dangerous: false }
];

test('ตั้งยศขายให้เลยเลือกเฉพาะยศปลอดภัย ไม่ขายยศทีมงานหรือสิทธิ์ผู้ดูแล', () => {
  const items = suggestRoleShopItems(roles, []);
  assert.deepEqual(items.map(i => i.roleId), ['3', '4', '5']);
  assert.deepEqual(items.map(i => i.price), [59, 99, 149]);
  assert.equal(isSellableRole(roles[0]), false);
  assert.equal(isSellableRole(roles[1]), false);
  assert.equal(isSellableRole(roles[5]), false);
});

test('กดตั้งให้เลยซ้ำไม่สร้างรายการซ้ำกับที่มีอยู่แล้ว', () => {
  const first = suggestRoleShopItems(roles, []);
  const second = suggestRoleShopItems(roles, first);
  assert.deepEqual(second.map(i => i.roleId), ['7']);
  assert.equal(suggestRoleShopItems([], []).length, 0);
  assert.equal(suggestRoleShopItems(null, null).length, 0);
});

test('เลือกห้องส่งแผงเฉพาะชื่อห้องที่บอกชัดว่าเป็นร้าน ไม่เดาห้องมั่ว', () => {
  assert.equal(
    pickRoleShopPanelChannel([
      { id: 'a', name: 'general' },
      { id: 'b', name: 'ร้านค้า' },
      { id: 'c', name: 'ขายยศ' }
    ]),
    'c'
  );
  assert.equal(pickRoleShopPanelChannel([{ id: 'a', name: 'general' }]), '');
  assert.equal(pickRoleShopPanelChannel(null), '');
});

test('ตรวจร่างก่อนบันทึกจับยศซ้ำ ราคา 0 และยศอันตราย', () => {
  const good = suggestRoleShopItems(roles, []);
  assert.deepEqual(validateRoleShopDraft(good, roles), []);

  const bad = [
    { roleId: '3', title: 'VIP', price: 0, durationDays: 30, description: '' },
    { roleId: '3', title: 'VIP อีกใบ', price: 99, durationDays: 30, description: '' },
    { roleId: '1', title: 'Owner', price: 999, durationDays: 0, description: '' },
    { roleId: '', title: '', price: 59, durationDays: 30, description: '' }
  ];
  const issues = validateRoleShopDraft(bad, roles).join(' ');
  assert.match(issues, /ราคาต้องมากกว่า 0/);
  assert.match(issues, /ยศซ้ำ/);
  assert.match(issues, /สิทธิ์ผู้ดูแล/);
  assert.match(issues, /ยังไม่ได้เลือกยศ/);
});

test('ยศสมาชิกชื่อซ้ำสองใบ ร่างขายใบเดียว ไม่ตั้งสองราคาให้ชื่อเดียวกัน', async () => {
  const { suggestRoleShopItemsWithWarnings } = await import('./roleShopSetup');
  const dupRoles = [
    { id: '111111111111111111', name: 'สมาชิก', dangerous: false, position: 3, memberCount: 40 },
    { id: '222222222222222222', name: 'สมาชิก', dangerous: false, position: 2, memberCount: 1 },
    { id: '333333333333333333', name: 'VIP', dangerous: false, position: 5, memberCount: 2 }
  ];
  const { items, warnings } = suggestRoleShopItemsWithWarnings(dupRoles, []);
  assert.deepEqual(items.map(i => i.title), ['VIP', 'สมาชิก']);
  assert.equal(items.filter(i => i.title === 'สมาชิก').length, 1);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /ยศชื่อซ้ำกัน/);
  assert.match(warnings[0], /รหัสท้าย 1111/);
  assert.match(warnings[0], /รหัสท้าย 2222/);
  // กดซ้ำตอนมีรายการสมาชิกอยู่แล้ว ไม่ร่างใบที่สองทับชื่อเดิม
  const again = suggestRoleShopItemsWithWarnings(dupRoles, items);
  assert.equal(again.items.length, 0);
  assert.ok(again.warnings.length >= 1);
});

test('ตรวจร่างก่อนบันทึกเตือนชื่อโชว์ซ้ำและยศชื่อเดียวกันคนละใบ', () => {
  const dupRoles = [
    { id: '111111111111111111', name: 'สมาชิก', dangerous: false },
    { id: '222222222222222222', name: 'สมาชิก', dangerous: false }
  ];
  const issues = validateRoleShopDraft([
    { roleId: '111111111111111111', title: 'สมาชิก', price: 59, durationDays: 30, description: '' },
    { roleId: '222222222222222222', title: 'สมาชิก', price: 149, durationDays: 30, description: '' }
  ], dupRoles).join(' ');
  assert.match(issues, /ชื่อที่โชว์ซ้ำ/);
  assert.match(issues, /ยศชื่อเดียวกับรายการที่ 1/);
  assert.match(issues, /รหัสท้าย 2222/);
});

test('ร่างรายการเดิมไม่หยิบยศที่ระบบจัดการ และราคาเรียงตามลำดับยศ', () => {
  const items = suggestRoleShopItems([
    { id: '111111111111111111', name: 'VIP ทอง', dangerous: false, position: 9 },
    { id: '222222222222222222', name: 'VIP เงิน', dangerous: false, position: 4 },
    { id: '333333333333333333', name: 'Premium บอท', dangerous: false, managed: true, position: 2 },
    { id: '444444444444444444', name: 'Premium ประจำ', dangerous: false, position: 6 }
  ], []);
  assert.deepEqual(items.map(i => [i.title, i.price]), [
    ['VIP เงิน', 59], ['Premium ประจำ', 99], ['VIP ทอง', 149]
  ]);
});
