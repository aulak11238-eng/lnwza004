import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HIGH_PRIVILEGE_PERMISSIONS,
  HIGH_PRIVILEGE_PERMISSION_BITS,
  listHighPrivilegePermissions,
  hasHighPrivilegePermission,
  hasHighPrivilege,
  isHighPrivilegeRole
} from './security.js';

test('HIGH_PRIVILEGE_PERMISSIONS ครอบคลุมสิทธิ์ระดับสูงทั้ง 7 ตัว', () => {
  assert.deepEqual([...HIGH_PRIVILEGE_PERMISSIONS].sort(), [
    'Administrator',
    'BanMembers',
    'KickMembers',
    'ManageChannels',
    'ManageGuild',
    'ManageRoles',
    'ManageWebhooks'
  ]);
  for (const name of HIGH_PRIVILEGE_PERMISSIONS) {
    assert.equal(typeof HIGH_PRIVILEGE_PERMISSION_BITS[name], 'bigint', name);
  }
});

test('ตรวจจาก bitfield bigint/number/numeric string', () => {
  const bits = HIGH_PRIVILEGE_PERMISSION_BITS.ManageRoles | HIGH_PRIVILEGE_PERMISSION_BITS.BanMembers;
  assert.deepEqual(listHighPrivilegePermissions(bits), ['ManageRoles', 'BanMembers']);
  assert.equal(hasHighPrivilegePermission(Number(HIGH_PRIVILEGE_PERMISSION_BITS.Administrator)), true);
  assert.equal(hasHighPrivilege(String(HIGH_PRIVILEGE_PERMISSION_BITS.KickMembers)), true);
  // ViewChannel (1<<10) + SendMessages (1<<11) ไม่ใช่สิทธิ์ระดับสูง
  assert.equal(hasHighPrivilegePermission((1n << 10n) | (1n << 11n)), false);
  assert.deepEqual(listHighPrivilegePermissions(0n), []);
});

test('ตรวจจาก array/Set ของชื่อสิทธิ์', () => {
  assert.deepEqual(
    listHighPrivilegePermissions(['ViewChannel', 'ManageWebhooks', 'SendMessages']),
    ['ManageWebhooks']
  );
  assert.equal(hasHighPrivilegePermission(new Set(['manage_guild'])), true);
  assert.equal(hasHighPrivilegePermission(['ViewChannel', 'SendMessages']), false);
  assert.equal(hasHighPrivilegePermission('Administrator'), true);
});

test('ตรวจจาก discord.js PermissionsBitField-like (.has)', () => {
  const held = new Set([HIGH_PRIVILEGE_PERMISSION_BITS.ManageChannels]);
  const perms = { has: (bit) => held.has(bit) };
  assert.deepEqual(listHighPrivilegePermissions(perms), ['ManageChannels']);
  assert.equal(isHighPrivilegeRole({ permissions: perms }), true);
  assert.equal(isHighPrivilegeRole({ permissions: { has: () => false } }), false);
});

test('ตรวจจาก role/member wrapper และ plain object map', () => {
  assert.equal(isHighPrivilegeRole({ permissions: ['KickMembers'] }), true);
  assert.equal(hasHighPrivilegePermission({ memberPermissions: HIGH_PRIVILEGE_PERMISSION_BITS.ManageGuild }), true);
  assert.deepEqual(listHighPrivilegePermissions({ administrator: true, view_channel: true }), ['Administrator']);
  assert.equal(hasHighPrivilegePermission({ administrator: false }), false);
});

test('input ว่าง/ผิดรูปแบบต้องไม่ throw และคืน false', () => {
  for (const bad of [null, undefined, '', 'not-a-permission', {}, [], NaN]) {
    assert.equal(hasHighPrivilegePermission(bad), false, String(bad));
  }
});
