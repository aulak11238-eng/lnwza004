import test from 'node:test';
import assert from 'node:assert/strict';
import { mainGuildRoleEntries, planOrderRoleGrants } from './mainGuildRoles.js';

const CFG = {
  MainGuildId: '111111111111111111',
  Role_Customer_ID: '222222222222222222',
  Role_PlanPro_ID: '333333333333333333',
  Role_PlanStudio_ID: '444444444444444444'
};

test('สินค้าทุกชิ้นได้ยศลูกค้าเซิร์ฟหลัก แพ็กได้ยศแพ็กเพิ่ม สินค้าผูกยศได้ยศนั้น', () => {
  const plain = mainGuildRoleEntries({ title: 'ของทั่วไป', items: [{ productId: 'x' }] }, CFG);
  assert.deepEqual(plain.map(e => e.roleId), [CFG.Role_Customer_ID]);

  const pro = mainGuildRoleEntries({ title: 'แพ็ก', items: [{ productId: 'plan_pro_30d' }] }, CFG);
  assert.deepEqual(pro.map(e => e.roleId), [CFG.Role_Customer_ID, CFG.Role_PlanPro_ID]);
  assert.equal(pro[1].durationDays, 30);

  const studio = mainGuildRoleEntries({ title: 'แพ็ก', productId: 'plan_studio_30d', items: [] }, CFG);
  assert.ok(studio.some(e => e.roleId === CFG.Role_PlanStudio_ID));

  const withRole = mainGuildRoleEntries(
    { title: 'VIP', items: [{ productId: 'vip', roleId: '555555555555555555', durationDays: 7 }] }, CFG);
  assert.ok(withRole.some(e => e.roleId === '555555555555555555' && e.durationDays === 7));
});

test('ออเดอร์ยศเซิร์ฟอื่นไม่หยิบยศเซิร์ฟนั้นมาเซิร์ฟหลัก ได้เฉพาะยศลูกค้า', () => {
  const entries = mainGuildRoleEntries({
    source: 'guild_role', title: 'ยศเซิร์ฟอื่น', roleId: '666666666666666666',
    items: [{ roleId: '666666666666666666' }]
  }, CFG);
  assert.deepEqual(entries.map(e => e.roleId), [CFG.Role_Customer_ID]);
});

test('ไม่ตั้งเซิร์ฟหลักหรือยศ = ไม่มีรายการ ไม่เดาแทนเจ้าของ', () => {
  assert.deepEqual(mainGuildRoleEntries({ title: 'x', items: [] }, {}), []);
  assert.deepEqual(mainGuildRoleEntries({ title: 'x', items: [] }, { MainGuildId: CFG.MainGuildId }), []);
});


test('ปลายทางไม่ใช่เซิร์ฟหลัก: ยศสินค้าไม่ลงเซิร์ฟหลักซ้ำ เหลือยศลูกค้า/ยศแพ็ก', () => {
  const entries = mainGuildRoleEntries({
    title: 'แพ็กพร้อมยศสินค้า',
    items: [
      { productId: 'plan_pro_30d' },
      { productId: 'vip', roleId: '555555555555555555', durationDays: 7 }
    ],
    roleId: '555555555555555555'
  }, CFG, { includeProductRoles: false });
  assert.deepEqual(entries.map(e => e.roleId), [CFG.Role_Customer_ID, CFG.Role_PlanPro_ID]);
});

test('แผนมอบยศ: ยศสินค้าลงเซิร์ฟปลายทาง ยศลูกค้าและยศแพ็กลงเซิร์ฟหลัก', () => {
  const order = {
    title: 'แพ็กพร้อมยศสินค้า',
    items: [
      { productId: 'plan_pro_30d' },
      { productId: 'vip', roleId: '555555555555555555', title: 'VIP', durationDays: 7 }
    ],
    roleId: '555555555555555555'
  };
  const plan = planOrderRoleGrants(order, CFG, '777777777777777777');
  assert.deepEqual(plan.map(g => [g.guildId, g.roleId, g.mainGuild]), [
    ['777777777777777777', '555555555555555555', false],
    [CFG.MainGuildId, CFG.Role_Customer_ID, true],
    [CFG.MainGuildId, CFG.Role_PlanPro_ID, true]
  ]);
  assert.equal(plan[0].durationDays, 7);
});

test('แผนมอบยศ: ปลายทางคือเซิร์ฟหลักหรือไม่ได้ระบุ ยศสินค้าลงเซิร์ฟหลักใบเดียวไม่ซ้ำ', () => {
  const order = { title: 'VIP', items: [{ productId: 'vip', roleId: '555555555555555555' }] };
  for (const destination of [CFG.MainGuildId, '', 'ไม่ใช่รหัส']) {
    const plan = planOrderRoleGrants(order, CFG, destination);
    assert.deepEqual(plan.map(g => [g.guildId, g.roleId]), [
      [CFG.MainGuildId, CFG.Role_Customer_ID],
      [CFG.MainGuildId, '555555555555555555']
    ]);
  }
});

test('แผนมอบยศ: ไม่ตั้งเซิร์ฟหลักแต่มีปลายทาง ยศสินค้ายังลงปลายทาง', () => {
  const plan = planOrderRoleGrants(
    { source: 'guild_role', title: 'ยศประจำเซิร์ฟ', roleId: '666666666666666666', items: [] },
    {}, '777777777777777777');
  assert.deepEqual(plan.map(g => [g.guildId, g.roleId, g.mainGuild]),
    [['777777777777777777', '666666666666666666', false]]);
});
