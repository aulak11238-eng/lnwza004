import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DANGEROUS_PERMISSIONS_MASK,
  BOT_INVITE_PERMISSIONS,
  BOT_INVITE_PERMISSION_NAMES,
  toPermissionBitfield,
  dangerousPermissionNames,
  isDangerousRole,
  assertGrantableRole,
  filterGrantableRoleItems,
  isChannelInGuild,
  isTicketChannel
} from './roleGuard.js';
import { createBotManager } from './botManager.js';

// บิตตาม Discord API
const ADMIN = 1n << 3n;
const MANAGE_ROLES = 1n << 28n;
const MANAGE_CHANNELS = 1n << 4n;
const MANAGE_GUILD = 1n << 5n;
const BAN = 1n << 2n;
const KICK = 1n << 1n;
const MANAGE_WEBHOOKS = 1n << 29n;
const SEND = 1n << 11n;
const VIEW = 1n << 10n;

test('dangerous mask covers exactly the seven privileged permissions', () => {
  assert.equal(
    DANGEROUS_PERMISSIONS_MASK,
    ADMIN | MANAGE_ROLES | MANAGE_CHANNELS | MANAGE_GUILD | BAN | KICK | MANAGE_WEBHOOKS
  );
});

test('Owner role with Administrator is blocked (proven exploit)', () => {
  const owner = { id: '111111111111111111', name: 'Owner', permissions: { bitfield: ADMIN | SEND | VIEW } };
  assert.equal(isDangerousRole(owner), true);
  const res = assertGrantableRole(owner, { guildId: '999999999999999999' });
  assert.equal(res.ok, false);
  assert.deepEqual(res.dangerousPermissions, ['Administrator']);
});

test('each dangerous permission alone blocks granting', () => {
  for (const bit of [ADMIN, MANAGE_ROLES, MANAGE_CHANNELS, MANAGE_GUILD, BAN, KICK, MANAGE_WEBHOOKS]) {
    assert.equal(assertGrantableRole({ id: '1', name: 'X', permissions: bit.toString() }).ok, false);
  }
});

test('plain member/VIP role is grantable', () => {
  const vip = { id: '222222222222222222', name: 'VIP', permissions: { bitfield: SEND | VIEW } };
  assert.equal(assertGrantableRole(vip).ok, true);
  assert.deepEqual(dangerousPermissionNames(vip), []);
});

test('@everyone and managed roles are blocked even without dangerous bits', () => {
  assert.equal(assertGrantableRole({ id: '999', name: '@everyone', permissions: '0' }, { guildId: '999' }).ok, false);
  assert.equal(assertGrantableRole({ id: '123', name: 'BotRole', managed: true, permissions: '0' }).ok, false);
  assert.equal(assertGrantableRole(null).ok, false);
});

test('bitfield parsing accepts REST string, number, bigint and discord.js shapes', () => {
  assert.equal(toPermissionBitfield('8'), 8n);
  assert.equal(toPermissionBitfield(8), 8n);
  assert.equal(toPermissionBitfield(8n), 8n);
  assert.equal(toPermissionBitfield({ bitfield: 8n }), 8n);
  assert.equal(toPermissionBitfield({ permissions: '8' }), 8n);
  assert.equal(toPermissionBitfield('garbage'), 0n);
  assert.equal(toPermissionBitfield(null), 0n);
  // ModerateMembers is bit 40 — must survive string round-trip beyond 32 bits
  assert.equal(toPermissionBitfield((1n << 40n).toString()), 1n << 40n);
});

test('role shop filter drops dangerous and unknown roles, keeps safe ones', () => {
  const roles = new Map([
    ['111', { id: '111', name: 'Owner', permissions: ADMIN.toString() }],
    ['222', { id: '222', name: 'VIP', permissions: SEND.toString() }]
  ]);
  const items = [
    { roleId: '111', title: 'Owner ฿59' },
    { roleId: '222', title: 'VIP' },
    { roleId: '333', title: 'Ghost' },
    { roleId: '', title: 'Unset' }
  ];
  assert.deepEqual(filterGrantableRoleItems(items, roles).map(i => i.roleId), ['222']);
});

test('invite permissions are least-privilege, never Administrator', () => {
  const bits = BigInt(BOT_INVITE_PERMISSIONS);
  assert.equal(bits & ADMIN, 0n);
  assert.equal(bits & MANAGE_GUILD, 0n);
  assert.equal(bits & BAN, 0n);
  assert.equal(bits & MANAGE_WEBHOOKS, 0n);
  // สิ่งที่บอทใช้จริงต้องครบ
  for (const name of ['ManageChannels', 'ManageRoles', 'KickMembers', 'ManageMessages',
    'SendMessages', 'EmbedLinks', 'AttachFiles', 'ReadMessageHistory',
    'UseExternalEmojis', 'ModerateMembers', 'ViewChannel', 'ChangeNickname']) {
    assert.ok(BOT_INVITE_PERMISSION_NAMES.includes(name), `missing ${name}`);
  }
  // อัปโหลดอิโมจิเคลื่อนไหวต้องมีทั้งจัดการบิต 30 และสร้างบิต 43
  // กดจริงมีแค่จัดการ ช่องอิโมจิว่าง 0/50 ก็ยังอัปโหลดไม่ได้
  assert.ok(BOT_INVITE_PERMISSION_NAMES.includes('ManageGuildExpressions'));
  assert.ok(BOT_INVITE_PERMISSION_NAMES.includes('CreateGuildExpressions'));
  assert.equal(bits & (1n << 30n), 1n << 30n);
  assert.equal(bits & (1n << 43n), 1n << 43n);
  assert.equal(BOT_INVITE_PERMISSIONS, '9897014324242');
});

test('cross-guild channel check fails closed', () => {
  assert.equal(isChannelInGuild({ guildId: '111111111111111111' }, '111111111111111111'), true);
  assert.equal(isChannelInGuild({ guildId: '222222222222222222' }, '111111111111111111'), false);
  assert.equal(isChannelInGuild({ guildId: '111111111111111111' }, ''), false);
  assert.equal(isChannelInGuild(null, '111111111111111111'), false);
  assert.equal(isChannelInGuild({ guild: { id: '111111111111111111' } }, '111111111111111111'), true);
});

test('ticket channel recognition rejects ordinary channels', () => {
  assert.equal(isTicketChannel({ name: 'ticket-user-1234' }), true);
  assert.equal(isTicketChannel({ name: 'general', parentId: '555' }, { ticketCategoryId: '555' }), true);
  assert.equal(isTicketChannel({ name: 'general', parentId: '777' }, { ticketCategoryId: '555' }), false);
  assert.equal(isTicketChannel({ name: 'announcements' }), false);
  assert.equal(isTicketChannel(null), false);
});


function fakeBotManager(tickets = {}) {
  return createBotManager('/nonexistent-bot-dir', {
    readBotConfigRaw: () => ({}),
    getTicketByChannelId: id => tickets[id] || null,
    recordTicketClosed: () => {}
  });
}

test('closeTicketChannel rejects unknown ticket and cross-guild ticket', async () => {
  const bot = fakeBotManager({
    '111111111111111111': { channelId: '111111111111111111', guildId: '222222222222222222' }
  });
  const unknown = await bot.closeTicketChannel('333333333333333333', 'admin', '222222222222222222');
  assert.equal(unknown.ok, false);
  const crossGuild = await bot.closeTicketChannel('111111111111111111', 'admin', '999999999999999999');
  assert.equal(crossGuild.ok, false);
  const noGuild = await bot.closeTicketChannel('111111111111111111', 'admin', '');
  assert.equal(noGuild.ok, false);
});

test('sendEmbedToChannel refuses to post without a guild (scheduled/cross-guild guard)', async () => {
  const bot = fakeBotManager();
  const res = await bot.sendEmbedToChannel('111111111111111111', [{ title: 'x' }], [], '', '');
  assert.equal(res.ok, false);
});
