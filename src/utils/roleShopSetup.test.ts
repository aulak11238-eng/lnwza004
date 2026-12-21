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
