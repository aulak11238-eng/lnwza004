import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PERM, TEST_CHANNEL_NAME, TEST_ROLE_NAME,
  canManageGuild, assessItems, buildPreviewLines,
  createGuildCleanupService, executeCleanup,
  findTestResource, ensureTestResource,
  cleanupButtonId, parseCleanupButton
} from './guildCleanup.js';

// เซิร์ฟเวอร์จำลองทั้งชุด เทสต์ไม่แตะ Discord จริงและไม่ลบของจริง
const GUILD = '111111111111111111';
const OWNER = '222222222222222222';
const BOT_ROLE = '333333333333333333';

function fakeGuild() {
  return {
    guildId: GUILD,
    guildName: 'เซิร์ฟใช้งาน',
    ownerId: OWNER,
    systemChannelId: '444444444444444444',
    bot: {
      id: '555555555555555555',
      highestRolePosition: 10,
      roleIds: [BOT_ROLE],
      permissions: (PERM.ManageChannels | PERM.ManageRoles).toString()
    },
    channels: [
      { id: '444444444444444444', name: 'ต้อนรับ', type: 'text', parentId: '' },
      { id: '666666666666666666', name: 'คุยทั่วไป', type: 'text', parentId: '777777777777777777' },
      { id: '777777777777777777', name: 'หมวดหลัก', type: 'category', parentId: '' },
      { id: '888888888888888888', name: 'ห้องเก่า', type: 'text', parentId: '777777777777777777', overwriteRoleIds: ['999999999999999999'] },
      { id: '101010101010101010', name: 'หมวดว่าง', type: 'category', parentId: '' }
    ],
    roles: [
      { id: GUILD, name: '@everyone', position: 0, permissions: '0', managed: false, memberCount: 50 },
      { id: BOT_ROLE, name: 'meovv', position: 10, permissions: '0', managed: true, memberCount: 1 },
      { id: '121212121212121212', name: 'ผู้ดูแล', position: 9, permissions: PERM.Administrator.toString(), managed: false, memberCount: 2 },
      { id: '131313131313131313', name: 'จัดการเซิร์ฟ', position: 8, permissions: PERM.ManageGuild.toString(), managed: false, memberCount: 1 },
      { id: '141414141414141414', name: 'ยศสูงกว่าบอท', position: 11, permissions: '0', managed: false, memberCount: 0 },
      { id: '151515151515151515', name: 'ยศเท่าบอท', position: 10, permissions: '0', managed: false, memberCount: 0 },
      { id: '161616161616161616', name: 'ทีมงาน', position: 5, permissions: '0', managed: false, memberCount: 3 },
      { id: '999999999999999999', name: 'สมาชิก', position: 1, permissions: '0', managed: false, memberCount: 40 },
      { id: '171717171717171717', name: 'ยศเปล่า', position: 2, permissions: '0', managed: false, memberCount: 0 }
    ],
    settings: {
      welcomeChannelId: '444444444444444444',
      staffRoleId: '161616161616161616',
      autoRoleId: '999999999999999999',
      roleShopItems: [{ roleId: '171717171717171717' }]
    },
    setupRoomIds: { welcome: '444444444444444444' }
  };
}

// ตัวลบ/สร้างจำลอง แก้ snapshot ให้เหมือนของจริงหาย/เกิด
function fakeDiscord(guild) {
  const calls = { deleted: [], created: [] };
  let nextId = 200000000000000000n;
  return {
    calls,
    async deleteItem(item) {
      calls.deleted.push(`${item.kind}:${item.id}`);
      if (item.kind === 'role') guild.roles = guild.roles.filter(r => r.id !== item.id);
      else guild.channels = guild.channels.filter(c => c.id !== item.id);
    },
    async createItem(item) {
      nextId += 1n;
      const created = { id: nextId.toString(), name: item.name };
      calls.created.push(`${item.kind}:${item.name}`);
      if (item.kind === 'role') {
        guild.roles.push({ id: created.id, name: item.name, position: 1, permissions: '0', managed: false, memberCount: 0 });
      } else {
        guild.channels.push({ id: created.id, name: item.name, type: 'text', parentId: '' });
      }
      return created;
    }
  };
}

const admin = { id: OWNER, tag: 'เจ้าของเซิร์ฟ', canManageGuild: true };

test('สิทธิ์จัดการเซิร์ฟเวอร์จริง: เจ้าของ/ผู้ดูแล/จัดการเซิร์ฟเวอร์เท่านั้น', () => {
  assert.equal(canManageGuild({ isOwner: true }), true);
  assert.equal(canManageGuild({ permissions: PERM.Administrator.toString() }), true);
  assert.equal(canManageGuild({ permissions: PERM.ManageGuild.toString() }), true);
  assert.equal(canManageGuild({ permissions: PERM.ManageChannels.toString() }), false);
  assert.equal(canManageGuild({ permissions: '0' }), false);
  assert.equal(canManageGuild({}), false);
});

test('preview บอกผลกระทบและใช้อยู่ตรงไหน', () => {
  const guild = fakeGuild();
  const service = createGuildCleanupService();
  const preview = service.preview(guild, [
    { kind: 'channel', id: '444444444444444444' },
    { kind: 'role', id: '161616161616161616' }
  ], { actorId: OWNER });
  assert.equal(preview.ok, true);
  assert.ok(preview.confirmCode);
  assert.equal(preview.requiresDoubleConfirm, true);
  assert.equal(preview.requiresMemberAck, true);
  const lines = buildPreviewLines(preview).join('\n');
  assert.match(lines, /ห้องต้อนรับสมาชิกใหม่/);
  assert.match(lines, /ห้องระบบหลักของ Discord/);
  assert.match(lines, /ยศทีมงานที่เห็นห้องตั๋ว/);
  assert.match(lines, /มีสมาชิกถือยศนี้อยู่ 3 คน/);
  assert.match(lines, /ยืนยันสองชั้น/);
});

test('ของห้ามลบ: @everyone ยศผู้ดูแล จัดการเซิร์ฟ สูงกว่า/เท่าบอท ยศบอท หมวดมีห้องลูก', () => {
  const guild = fakeGuild();
  const assessed = assessItems(guild, [
    { kind: 'role', id: GUILD },
    { kind: 'role', id: '121212121212121212' },
    { kind: 'role', id: '131313131313131313' },
    { kind: 'role', id: '141414141414141414' },
    { kind: 'role', id: '151515151515151515' },
    { kind: 'role', id: BOT_ROLE },
    { kind: 'category', id: '777777777777777777' }
  ]);
  for (const item of assessed) {
    assert.equal(item.blocked, true, `${item.name}: ${item.blockReasons.join(',')}`);
  }
  assert.match(assessed[0].blockReasons.join(' '), /@everyone/);
  assert.match(assessed[1].blockReasons.join(' '), /ผู้ดูแล/);
  assert.match(assessed[2].blockReasons.join(' '), /จัดการเซิร์ฟเวอร์/);
  assert.match(assessed[5].blockReasons.join(' '), /ยศของบอทเอง|ระบบอื่น/);
  assert.match(assessed[6].blockReasons.join(' '), /ยังมีห้องอยู่/);
});

test('ห้ามลบห้องสุดท้าย ทั้งเลือกห้องเดียวและเลือกพร้อมกันทุกห้อง', () => {
  const guild = fakeGuild();
  guild.channels = guild.channels.filter(c => c.id !== '888888888888888888' && c.id !== '666666666666666666');
  const [only] = assessItems(guild, [{ kind: 'channel', id: '444444444444444444' }]);
  assert.equal(only.blocked, true);
  assert.match(only.blockReasons.join(' '), /ห้องสุดท้าย/);

  const full = fakeGuild();
  const all = assessItems(full, [
    { kind: 'channel', id: '444444444444444444' },
    { kind: 'channel', id: '666666666666666666' },
    { kind: 'channel', id: '888888888888888888' }
  ]);
  assert.ok(all.some(a => a.blocked && /ห้องสุดท้าย/.test(a.blockReasons.join(' '))));
});

test('บอทไม่มีสิทธิ์จัดการห้อง/ยศ ลบไม่ได้และบอกชัด', () => {
  const guild = fakeGuild();
  guild.bot.permissions = '0';
  const [channel, role] = assessItems(guild, [
    { kind: 'channel', id: '888888888888888888' },
    { kind: 'role', id: '171717171717171717' }
  ]);
  assert.match(channel.blockReasons.join(' '), /Manage Channels/);
  assert.match(role.blockReasons.join(' '), /Manage Roles/);
});

test('ลบห้องธรรมดาด้วยรหัสจาก preview กดซ้ำได้ผลเดิมและบันทึก audit', async () => {
  const guild = fakeGuild();
  const fake = fakeDiscord(guild);
  const service = createGuildCleanupService();
  const audits = [];
  const items = [{ kind: 'channel', id: '888888888888888888' }];
  const preview = service.preview(guild, items, { actorId: OWNER });
  const confirmation = { previewId: preview.previewId, confirmCode: preview.confirmCode, doubleConfirmed: true };

  const first = await executeCleanup({
    service, snapshot: guild, items, actor: admin, confirmation,
    deleteItem: fake.deleteItem, audit: entry => audits.push(entry)
  });
  assert.equal(first.ok, true);
  assert.equal(first.deleted.length, 1);
  assert.equal(audits.length, 1);
  assert.match(audits[0].summary, /ห้องเก่า/);

  const second = await executeCleanup({
    service, snapshot: guild, items, actor: admin, confirmation,
    deleteItem: fake.deleteItem, audit: entry => audits.push(entry)
  });
  assert.equal(second.ok, true);
  assert.equal(second.deleted.length, 0);
  assert.equal(second.alreadyGone.length, 1);
  assert.deepEqual(fake.calls.deleted, ['channel:888888888888888888']);
});

test('ยืนยันชื่อต้องเป๊ะ ชื่อผิดลบไม่ได้', async () => {
  const guild = fakeGuild();
  const fake = fakeDiscord(guild);
  const service = createGuildCleanupService();
  const items = [{ kind: 'role', id: '171717171717171717' }];
  const preview = service.preview(guild, items, { actorId: OWNER });

  const wrong = await executeCleanup({
    service, snapshot: guild, items, actor: admin,
    confirmation: { previewId: preview.previewId, confirmName: 'ยศเปล่า ', doubleConfirmed: true },
    deleteItem: fake.deleteItem
  });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.code, 'confirm_mismatch');
  assert.equal(fake.calls.deleted.length, 0);

  const right = await executeCleanup({
    service, snapshot: guild, items, actor: admin,
    confirmation: { previewId: preview.previewId, confirmName: 'ยศเปล่า', doubleConfirmed: true },
    deleteItem: fake.deleteItem
  });
  assert.equal(right.ok, true);
  assert.equal(right.deleted.length, 1);
});

test('ห้องระบบสำคัญต้องยืนยันสองชั้น ยศมีคนใช้ต้องยืนยันจำนวน', async () => {
  const guild = fakeGuild();
  const fake = fakeDiscord(guild);
  const service = createGuildCleanupService();
  const items = [
    { kind: 'channel', id: '444444444444444444' },
    { kind: 'role', id: '161616161616161616' }
  ];
  const preview = service.preview(guild, items, { actorId: OWNER });
  const base = { previewId: preview.previewId, confirmCode: preview.confirmCode };

  const noDouble = await executeCleanup({
    service, snapshot: guild, items, actor: admin,
    confirmation: { ...base, confirmMembers: true }, deleteItem: fake.deleteItem
  });
  assert.equal(noDouble.code, 'double_confirm_required');

  const noAck = await executeCleanup({
    service, snapshot: guild, items, actor: admin,
    confirmation: { ...base, doubleConfirmed: true }, deleteItem: fake.deleteItem
  });
  assert.equal(noAck.code, 'member_ack_required');
  assert.match(noAck.error, /3 คน/);
  assert.equal(fake.calls.deleted.length, 0);

  const done = await executeCleanup({
    service, snapshot: guild, items, actor: admin,
    confirmation: { ...base, doubleConfirmed: true, confirmMembers: true },
    deleteItem: fake.deleteItem
  });
  assert.equal(done.ok, true);
  assert.equal(done.deleted.length, 2);
});

test('คนไม่มีสิทธิ์จัดการเซิร์ฟเวอร์ลบไม่ได้ คนอื่นใช้ preview แทนไม่ได้ preview หมดอายุใช้ไม่ได้', async () => {
  const guild = fakeGuild();
  const fake = fakeDiscord(guild);
  let clock = 1_000_000;
  const service = createGuildCleanupService({ ttlMs: 60_000, now: () => clock });
  const items = [{ kind: 'channel', id: '888888888888888888' }];
  const preview = service.preview(guild, items, { actorId: OWNER });
  const confirmation = { previewId: preview.previewId, confirmCode: preview.confirmCode, doubleConfirmed: true };

  const noPerm = await executeCleanup({
    service, snapshot: guild, items,
    actor: { id: OWNER, canManageGuild: false }, confirmation, deleteItem: fake.deleteItem
  });
  assert.equal(noPerm.code, 'actor_forbidden');

  const otherPerson = await executeCleanup({
    service, snapshot: guild, items,
    actor: { id: '181818181818181818', canManageGuild: true }, confirmation, deleteItem: fake.deleteItem
  });
  assert.equal(otherPerson.code, 'actor_mismatch');

  clock += 61_000;
  const expired = await executeCleanup({
    service, snapshot: guild, items, actor: admin, confirmation, deleteItem: fake.deleteItem
  });
  assert.equal(expired.code, 'preview_expired');
  assert.equal(fake.calls.deleted.length, 0);
});

test('ของเปลี่ยนไประหว่างดูก่อนกับลบจริง ต้องดูก่อนใหม่', async () => {
  const guild = fakeGuild();
  const fake = fakeDiscord(guild);
  const service = createGuildCleanupService();
  const items = [{ kind: 'role', id: '161616161616161616' }];
  const preview = service.preview(guild, items, { actorId: OWNER });
  guild.roles.find(r => r.id === '161616161616161616').memberCount = 9;
  const stale = await executeCleanup({
    service, snapshot: guild, items, actor: admin,
    confirmation: {
      previewId: preview.previewId, confirmCode: preview.confirmCode,
      doubleConfirmed: true, confirmMembers: true
    },
    deleteItem: fake.deleteItem
  });
  assert.equal(stale.code, 'preview_stale');
  assert.equal(fake.calls.deleted.length, 0);
});

test('รายการผสม: ของห้ามลบถูกข้าม ของลบได้ถูกลบ ตัวลบไม่ถูกเรียกกับของห้ามลบ', async () => {
  const guild = fakeGuild();
  const fake = fakeDiscord(guild);
  const service = createGuildCleanupService();
  const items = [
    { kind: 'role', id: '121212121212121212' },
    { kind: 'channel', id: '101010101010101010' }
  ];
  const preview = service.preview(guild, items, { actorId: OWNER });
  const result = await executeCleanup({
    service, snapshot: guild, items, actor: admin,
    confirmation: { previewId: preview.previewId, confirmCode: preview.confirmCode },
    deleteItem: fake.deleteItem
  });
  assert.equal(result.ok, true);
  assert.equal(result.deleted.length, 1);
  assert.equal(result.skipped.length, 1);
  assert.deepEqual(fake.calls.deleted, ['category:101010101010101010']);
});

test('ห้องใช้งานและยศใช้งาน: สร้าง กดซ้ำใช้ของเดิม ลบ สร้างใหม่ได้', async () => {
  const guild = fakeGuild();
  const fake = fakeDiscord(guild);
  const service = createGuildCleanupService();
  const audits = [];

  const room1 = await ensureTestResource({
    snapshot: guild, kind: 'channel', createItem: fake.createItem,
    actor: admin, audit: entry => audits.push(entry)
  });
  assert.equal(room1.created, true);
  assert.equal(room1.resource.name, TEST_CHANNEL_NAME);
  const room2 = await ensureTestResource({
    snapshot: guild, kind: 'channel', createItem: fake.createItem, actor: admin
  });
  assert.equal(room2.reused, true);
  assert.equal(room2.resource.id, room1.resource.id);

  const role1 = await ensureTestResource({
    snapshot: guild, kind: 'role', createItem: fake.createItem, actor: admin
  });
  assert.equal(role1.created, true);
  assert.equal(role1.resource.name, TEST_ROLE_NAME);
  assert.equal(findTestResource(guild, 'role').id, role1.resource.id);

  // ชั้นบอทสแกนประวัติห้องใช้งานมาให้ก่อนดูก่อนลบ ห้องว่างจริงจึงลบชั้นเดียวได้
  Object.assign(guild.channels.find(c => c.id === room1.resource.id),
    { hasHumanMessage: false, historyKnown: true, scanned: 0 });
  for (const resource of [room1.resource, role1.resource]) {
    const items = [{ kind: resource.kind, id: resource.id }];
    const preview = service.preview(guild, items, { actorId: OWNER });
    assert.equal(preview.requiresDoubleConfirm, false);
    const deleted = await executeCleanup({
      service, snapshot: guild, items, actor: admin,
      confirmation: { previewId: preview.previewId, confirmCode: preview.confirmCode },
      deleteItem: fake.deleteItem
    });
    assert.equal(deleted.deleted.length, 1);
  }
  assert.equal(findTestResource(guild, 'channel'), null);
  assert.equal(findTestResource(guild, 'role'), null);

  const room3 = await ensureTestResource({
    snapshot: guild, kind: 'channel', createItem: fake.createItem, actor: admin
  });
  const role3 = await ensureTestResource({
    snapshot: guild, kind: 'role', createItem: fake.createItem, actor: admin
  });
  assert.equal(room3.created, true);
  assert.notEqual(room3.resource.id, room1.resource.id);
  assert.equal(role3.created, true);
  assert.notEqual(role3.resource.id, role1.resource.id);
  assert.ok(audits.length >= 1);
});

test('ปุ่ม Discord: รหัสปุ่มไปกลับได้ ปุ่มยืนยันต้องมี preview กับรหัสครบ', () => {
  const preview = { previewId: 'abcdef0123456789ab', confirmCode: 'K7PX2Q' };
  assert.deepEqual(parseCleanupButton(cleanupButtonId('open')), { action: 'open', previewId: '', confirmCode: '' });
  assert.deepEqual(parseCleanupButton(cleanupButtonId('confirm', preview)),
    { action: 'confirm', previewId: preview.previewId, confirmCode: preview.confirmCode });
  assert.equal(parseCleanupButton('gc:confirm:สั้น'), null);
  assert.equal(parseCleanupButton('gc:ลบทุกอย่าง'), null);
  assert.equal(parseCleanupButton('meovv_panel_main'), null);
});


// ---------- เก็บกวาดห้องระบบซ้ำทั้งเซิร์ฟเวอร์ ----------
test('ห้องซ้ำสามชนิดอย่างละสองห้อง ลบเฉพาะตัวซ้ำที่พิสูจน์ได้และว่าง', async () => {
  const { planDuplicateSetupRoomSweep, executeDuplicateSetupRoomSweep } = await import('./guildCleanup.js');
  const room = (id, name, topic, extra = {}) => ({
    id, name, type: 'text', topic,
    hasBotPanel: true, hasHumanMessage: false, historyKnown: true, scanned: 1, ...extra
  });
  const snapshot = {
    guildId: GUILD,
    bot: { id: '555555555555555555', roleIds: [BOT_ROLE], permissions: PERM.ManageChannels.toString() },
    setupRoomIds: {
      ticket: '210000000000000001', staff: '210000000000000003', cards: '210000000000000005'
    },
    channels: [
      room('210000000000000001', '🎫・ติดต่อทีมงาน', 'กดปุ่มเปิดห้องคุยส่วนตัว'),
      room('210000000000000002', '˚ʚ・ติดต่อทีมงาน-ᴛɪᴄᴋᴇᴛ', ''),
      room('210000000000000003', '🔒・ห้องทีมงาน', 'แผงหลักและคุยงานภายใน'),
      room('210000000000000004', '🔒✧ห้องทีมงาน✧', '', { hasHumanMessage: true, historyKnown: false, scanned: 7 }),
      room('210000000000000005', '🐾・การ์ดลูมาดริฟต์', 'เปิดซองและสะสมการ์ดต้นฉบับ'),
      room('210000000000000006', '🐾・การ์ดลูมาดริฟต์', 'เปิดซองและสะสมการ์ดต้นฉบับ'),
      // ห้องของคนชื่อคล้ายแต่ยาวกว่า ไม่ใช่ห้องระบบ ไม่แตะ
      room('210000000000000007', 'ติดต่อทีมงานเรื่องเงิน', '', { hasHumanMessage: true }),
      // ตั๋วส่วนตัวที่เปิดค้าง ไม่แตะ
      room('210000000000000008', 'ticket-123456', '', { hasHumanMessage: true })
    ],
    roles: []
  };
  const plan = planDuplicateSetupRoomSweep(snapshot);
  const byId = Object.fromEntries(plan.actions.map(a => [a.id, a.action]));
  assert.equal(byId['210000000000000002'], 'delete_room');
  assert.equal(byId['210000000000000004'], 'delete_panel_only');
  assert.equal(byId['210000000000000006'], 'delete_room');
  assert.equal(byId['210000000000000007'], undefined);
  assert.equal(byId['210000000000000008'], undefined);

  const deletedRooms = [];
  const deletedPanels = [];
  const result = await executeDuplicateSetupRoomSweep(plan, {
    deleteRoom: async id => { deletedRooms.push(id); },
    deletePanel: async id => { deletedPanels.push(id); }
  });
  assert.deepEqual(deletedRooms.sort(), ['210000000000000002', '210000000000000006']);
  assert.deepEqual(deletedPanels, ['210000000000000004']);
  assert.equal(result.deletedRooms, 2);
  assert.equal(result.cleanedPanels, 1);
});

test('ไม่มีหลักฐานประวัติ ไม่ลบห้องซ้ำเด็ดขาด', async () => {
  const { planDuplicateSetupRoomSweep } = await import('./guildCleanup.js');
  const plan = planDuplicateSetupRoomSweep({
    guildId: GUILD,
    bot: { id: '555555555555555555', roleIds: [], permissions: PERM.ManageChannels.toString() },
    setupRoomIds: { ticket: '210000000000000001' },
    channels: [
      { id: '210000000000000001', name: '🎫・ติดต่อทีมงาน', type: 'text', topic: 'กดปุ่มเปิดห้องคุยส่วนตัว' },
      { id: '210000000000000002', name: '🎫・ติดต่อทีมงาน', type: 'text', topic: 'กดปุ่มเปิดห้องคุยส่วนตัว' }
    ],
    roles: []
  });
  assert.ok(plan.actions.every(a => a.action !== 'delete_room'));
});

// ---------- เปลี่ยนชื่อเก่าเป็นชื่อใช้งานจริง ----------
test('ห้อง/ยศชื่อเก่าที่ระบบสร้าง เปลี่ยนชื่ออัตโนมัติ ข้อความคนและคนถือยศอยู่ครบ', async () => {
  const {
    planLegacyNameRenames, executeLegacyNameRenames,
    LEGACY_TEST_CHANNEL_NAME, LEGACY_TEST_ROLE_NAME, TEST_CHANNEL_TOPIC
  } = await import('./guildCleanup.js');
  const guild = fakeGuild();
  guild.channels.push({
    id: '210000000000000011', name: LEGACY_TEST_CHANNEL_NAME, type: 'text',
    topic: TEST_CHANNEL_TOPIC, hasHumanMessage: true, historyKnown: false, scanned: 5
  });
  guild.roles.push({
    id: '210000000000000012', name: LEGACY_TEST_ROLE_NAME, position: 2,
    permissions: '0', managed: false, memberCount: 3, color: '#000000', mentionable: false
  });
  const plan = planLegacyNameRenames(guild);
  assert.deepEqual(plan.renames.map(r => r.toName), [TEST_CHANNEL_NAME, TEST_ROLE_NAME]);
  assert.equal(plan.renames[0].hasHumanMessage, true);
  assert.equal(plan.renames[1].memberCount, 3);
  const renamed = [];
  const out = await executeLegacyNameRenames(plan, {
    renameItem: async item => { renamed.push(`${item.kind}:${item.toName}`); }
  });
  assert.deepEqual(renamed, [`channel:${TEST_CHANNEL_NAME}`, `role:${TEST_ROLE_NAME}`]);
  assert.equal(out.errors.length, 0);
});

test('ชื่อเก่าที่คนสร้างเองพิสูจน์ไม่ได้ ไม่แตะ และมีชื่อใหม่แยกอยู่แล้วไม่เปลี่ยนให้ซ้ำ', async () => {
  const { planLegacyNameRenames, LEGACY_TEST_CHANNEL_NAME, LEGACY_TEST_ROLE_NAME } =
    await import('./guildCleanup.js');
  const guild = fakeGuild();
  // ห้องคนสร้างเองชื่อตรงแต่หัวข้อของตัวเอง ไม่มีหลักฐานระบบ
  guild.channels.push({
    id: '210000000000000021', name: LEGACY_TEST_CHANNEL_NAME, type: 'text',
    topic: 'ห้องคุยของพวกเราเอง', hasHumanMessage: true
  });
  // ยศคนสร้างเองมีสิทธิ์และสีของตัวเอง รูปไม่ตรงตอนระบบสร้าง
  guild.roles.push({
    id: '210000000000000022', name: LEGACY_TEST_ROLE_NAME, position: 2,
    permissions: '1024', managed: false, memberCount: 3, color: '#ff0000', mentionable: true
  });
  const plan = planLegacyNameRenames(guild);
  assert.equal(plan.renames.length, 0);
  assert.equal(plan.skipped.length, 2);
  assert.match(plan.skipped[0].reasonTh, /พิสูจน์ไม่ได้/);

  // มีห้องใช้งานแยกอีกห้องอยู่แล้ว ไม่เปลี่ยนชื่อเก่าให้ซ้ำกัน
  const guild2 = fakeGuild();
  guild2.channels.push(
    { id: '210000000000000031', name: TEST_CHANNEL_NAME, type: 'text', topic: '' },
    { id: '210000000000000032', name: LEGACY_TEST_CHANNEL_NAME, type: 'text', createdByBot: true }
  );
  const plan2 = planLegacyNameRenames(guild2);
  assert.equal(plan2.renames.length, 0);
  assert.match(plan2.skipped[0].reasonTh, /แยกอีกห้อง/);
});

test('กดสร้างห้องใช้งานเจอของเดิมชื่อเก่า เปลี่ยนชื่อให้ ไม่สร้างซ้อน', async () => {
  const { LEGACY_TEST_CHANNEL_NAME, TEST_CHANNEL_TOPIC } = await import('./guildCleanup.js');
  const guild = fakeGuild();
  guild.channels.push({
    id: '210000000000000041', name: LEGACY_TEST_CHANNEL_NAME, type: 'text',
    topic: TEST_CHANNEL_TOPIC
  });
  let created = 0;
  const renamed = [];
  const out = await ensureTestResource({
    snapshot: guild, kind: 'channel',
    actor: { id: OWNER, canManageGuild: true },
    createItem: async () => { created++; return { id: '210000000000000099', name: TEST_CHANNEL_NAME }; },
    renameItem: async item => { renamed.push(item.toName); }
  });
  assert.equal(created, 0);
  assert.equal(out.renamed, true);
  assert.equal(out.resource.id, '210000000000000041');
  assert.equal(out.resource.name, TEST_CHANNEL_NAME);
  assert.deepEqual(renamed, [TEST_CHANNEL_NAME]);
});

test('ชื่อเก่าในประวัติแสดงเป็นคำปัจจุบัน ข้อมูลเดิมไม่ถูกแก้', async () => {
  const { displayLegacyTestName } = await import('./guildCleanup.js');
  const stored = 'ห้องทดสอบ ยศทดสอบ โหมดทดสอบ';
  assert.equal(displayLegacyTestName(stored), 'ห้องใช้งาน ยศใช้งาน โหมดจำลอง');
  assert.equal(stored, 'ห้องทดสอบ ยศทดสอบ โหมดทดสอบ');
  assert.equal(displayLegacyTestName('เดโมทดลองเล่น ทดลองคำสั่ง TEST demo Free Trial AI'), 'ตัวอย่าง กดใช้คำสั่ง จำลอง ตัวอย่าง AI ฟรี');
});

test('ห้องหลักคงที่ไม่ขึ้นกับลำดับที่ส่งเข้ามา', async () => {
  const { planDuplicateSetupRoomSweep } = await import('./guildCleanup.js');
  const room = id => ({
    id, name: '🎫・ติดต่อทีมงาน', type: 'text', topic: 'กดปุ่มเปิดห้องคุยส่วนตัว',
    hasBotPanel: true, hasHumanMessage: false, historyKnown: true, scanned: 1
  });
  const base = {
    guildId: GUILD,
    bot: { id: '555555555555555555', roleIds: [], permissions: PERM.ManageChannels.toString() },
    setupRoomIds: {}, roles: []
  };
  const forward = planDuplicateSetupRoomSweep({
    ...base, channels: [room('210000000000000052'), room('210000000000000051')]
  });
  const backward = planDuplicateSetupRoomSweep({
    ...base, channels: [room('210000000000000051'), room('210000000000000052')]
  });
  assert.equal(forward.groups[0].keeperId, '210000000000000051');
  assert.equal(backward.groups[0].keeperId, forward.groups[0].keeperId);
});


// อาการจริงรอบกดใช้: ห้องซ้ำสามคู่ชื่ออังกฤษค้างอยู่ เพราะตัวกวาดรู้จัก
// เฉพาะชื่อไทย ห้องว่างที่พิสูจน์ได้ต้องลบ ห้องมีข้อความคนเก็บห้องไว้
// ลบเฉพาะแผงซ้ำ ตั๋วส่วนตัวไม่แตะ
test('เก็บกวาดห้องซ้ำชื่ออังกฤษ contact-team staff system-alerts', async () => {
  const { planDuplicateSetupRoomSweep } = await import('./guildCleanup.js');
  const room = (id, name, topic, extra = {}) => ({
    id, name, type: 'text', topic,
    hasBotPanel: true, hasHumanMessage: false, historyKnown: true, scanned: 1, ...extra
  });
  const plan = planDuplicateSetupRoomSweep({
    guildId: GUILD,
    bot: { id: '555555555555555555', roleIds: [BOT_ROLE], permissions: PERM.ManageChannels.toString() },
    setupRoomIds: {
      ticket: '210000000000000101', staff: '210000000000000103', alerts: '210000000000000105'
    },
    channels: [
      room('210000000000000101', '🎫・ติดต่อทีมงาน', 'กดปุ่มเปิดห้องคุยส่วนตัว'),
      room('210000000000000102', '🎫・contact-team', ''),
      room('210000000000000103', '🔒・ห้องทีมงาน', 'แผงหลักและคุยงานภายใน'),
      room('210000000000000104', '🔒・staff', '', { hasHumanMessage: true, scanned: 9 }),
      room('210000000000000105', '🔔・แจ้งเตือนระบบ', 'ออเดอร์ เหตุการณ์ และกัน raid'),
      room('210000000000000106', '🔔・system-alerts', '', { hasBotOverwrite: true }),
      room('210000000000000107', 'ticket-123456', '', { hasHumanMessage: true })
    ],
    roles: []
  });
  const byId = Object.fromEntries(plan.actions.map(a => [a.id, a.action]));
  assert.equal(byId['210000000000000102'], 'delete_room');
  assert.equal(byId['210000000000000104'], 'delete_panel_only');
  assert.equal(byId['210000000000000106'], 'delete_room');
  assert.equal(byId['210000000000000107'], undefined);
});

test('ชื่อเก่าแต่งไว้มีคำว่าทดสอบ เปลี่ยนเฉพาะคำนั้น ข้อความคนอยู่ครบ', async () => {
  const { planLegacyNameRenames, findTestResource } = await import('./guildCleanup.js');
  const guild = fakeGuild();
  guild.channels.push({
    id: '210000000000000111', name: '🧪・ห้องทดสอบ-2', type: 'text',
    topic: '', hasBotPanel: true, hasHumanMessage: true, historyKnown: true, scanned: 5
  });
  guild.roles.push({
    id: '210000000000000112', name: '🧪 ยศทดสอบพิเศษ', position: 2,
    permissions: '0', managed: false, memberCount: 4, color: '#000000', mentionable: false
  });
  const plan = planLegacyNameRenames(guild);
  assert.deepEqual(plan.renames.map(r => r.toName), ['🧪・ห้องใช้งาน-2', '🧪 ยศใช้งานพิเศษ']);
  assert.equal(plan.renames[0].hasHumanMessage, true);
  // กดสร้างห้องใช้งานต้องเจอห้องเก่าชื่อแต่ง ไม่สร้างซ้อนอีกห้อง
  assert.equal(findTestResource(guild, 'channel').id, '210000000000000111');
  assert.equal(findTestResource(guild, 'role').id, '210000000000000112');
});

// อาการจริงหลัง 2.38.0: ชื่อห้องเป็นห้องใช้งานแล้ว แต่หัวข้อยังเขียนว่า
// ลองลบลองสร้างใหม่ ต้องอัปเดตหัวข้อโดยไม่แตะข้อความในห้อง
test('ห้องใช้งานหัวข้อเก่า อัปเดตหัวข้อเป็นคำปัจจุบัน ไม่สร้างซ้อน', async () => {
  const {
    planLegacyNameRenames, LEGACY_TEST_CHANNEL_TOPIC, TEST_CHANNEL_TOPIC
  } = await import('./guildCleanup.js');
  assert.doesNotMatch(TEST_CHANNEL_TOPIC, /ลองลบ|ลองสร้าง|ทดลอง|ทดสอบ/);
  const guild = fakeGuild();
  guild.channels.push({
    id: '210000000000000051', name: TEST_CHANNEL_NAME, type: 'text',
    topic: LEGACY_TEST_CHANNEL_TOPIC, hasHumanMessage: true
  });
  const plan = planLegacyNameRenames(guild);
  assert.equal(plan.renames.length, 1);
  assert.equal(plan.renames[0].toName, TEST_CHANNEL_NAME);
  assert.equal(plan.renames[0].toTopic, TEST_CHANNEL_TOPIC);

  let created = 0;
  const renamed = [];
  const out = await ensureTestResource({
    snapshot: guild, kind: 'channel',
    actor: { id: OWNER, canManageGuild: true },
    createItem: async () => { created++; return { id: '210000000000000099', name: TEST_CHANNEL_NAME }; },
    renameItem: async item => { renamed.push(item); }
  });
  assert.equal(created, 0);
  assert.equal(out.renamed, true);
  assert.equal(renamed[0].toTopic, TEST_CHANNEL_TOPIC);
});

test('หลักฐานแผงขายยศมีรายการจริงไม่หายระหว่างทางวางแผนเก็บกวาด', async () => {
  const { planDuplicateSetupRoomSweep } = await import('./guildCleanup.js');
  const guild = fakeGuild();
  guild.setupRoomIds = {};
  guild.channels.push(
    {
      id: '210000000000000201', name: '🛍️・หน้าร้าน', type: 'text', topic: 'meovv:auto:shop',
      hasBotPanel: false, hasRoleShopItems: false, hasHumanMessage: false,
      historyKnown: true, scanned: 0
    },
    {
      id: '210000000000000202', name: '🛍️・หน้าร้าน', type: 'text', topic: 'meovv:auto:shop',
      hasBotPanel: true, hasRoleShopItems: true, hasHumanMessage: false,
      historyKnown: true, scanned: 1
    }
  );
  const plan = planDuplicateSetupRoomSweep(guild);
  const shop = plan.groups.find(group => group.key === 'shop');
  assert.equal(shop.keeperId, '210000000000000202');
  assert.equal(plan.actions.some(action => action.id === '210000000000000202'), false);
});

test('เลือกหมวดพร้อมห้องลูกครบ ลบห้องลูกแล้วลบหมวดต่อในรอบเดียว', async () => {
  const guild = fakeGuild();
  // ห้องลูกมีหลักฐานประวัติครบและไม่มีข้อความคน จะได้ไม่ติดชั้นยืนยันอื่น
  for (const ch of guild.channels) {
    if (ch.type === 'text') Object.assign(ch, { hasHumanMessage: false, historyKnown: true, scanned: 0 });
  }
  const service = createGuildCleanupService();
  const items = [
    { kind: 'category', id: '777777777777777777' },
    { kind: 'channel', id: '666666666666666666' },
    { kind: 'channel', id: '888888888888888888' }
  ];
  const preview = service.preview(guild, items, { actorId: OWNER });
  assert.equal(preview.ok, true);
  assert.equal(preview.blockedCount, 0);
  const deleted = [];
  const result = await executeCleanup({
    service, snapshot: guild, items,
    actor: { id: OWNER, canManageGuild: true },
    confirmation: {
      previewId: preview.previewId, confirmCode: preview.confirmCode,
      doubleConfirmed: true, confirmHumanMessages: true
    },
    deleteItem: async item => { deleted.push(`${item.kind}:${item.id}`); }
  });
  assert.equal(result.ok, true);
  assert.equal(result.deleted.length, 3);
  assert.equal(deleted.at(-1), 'category:777777777777777777');
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(result.errors, []);
});

test('เลือกหมวดแต่ห้องลูกไม่ครบ บอกชื่อห้องที่ค้างและไม่ลบหมวด', () => {
  const guild = fakeGuild();
  const [assessed] = assessItems(guild, [{ kind: 'category', id: '777777777777777777' }]);
  assert.equal(assessed.blocked, true);
  assert.equal(assessed.remainingChildCount, 2);
  assert.match(assessed.blockReasons.join(' '), /คุยทั่วไป/);
  assert.match(assessed.blockReasons.join(' '), /ห้องเก่า/);
});

test('ห้องลูกชิ้นหนึ่งลบพลาด หมวดถูกข้ามพร้อมเหตุผล ไม่ทิ้งห้องลูกไว้ลอย', async () => {
  const guild = fakeGuild();
  for (const ch of guild.channels) {
    if (ch.type === 'text') Object.assign(ch, { hasHumanMessage: false, historyKnown: true, scanned: 0 });
  }
  const service = createGuildCleanupService();
  const items = [
    { kind: 'category', id: '777777777777777777' },
    { kind: 'channel', id: '666666666666666666' },
    { kind: 'channel', id: '888888888888888888' }
  ];
  const preview = service.preview(guild, items, { actorId: OWNER });
  const result = await executeCleanup({
    service, snapshot: guild, items,
    actor: { id: OWNER, canManageGuild: true },
    confirmation: {
      previewId: preview.previewId, confirmCode: preview.confirmCode,
      doubleConfirmed: true, confirmHumanMessages: true
    },
    deleteItem: async item => {
      if (item.id === '888888888888888888') throw new Error('Missing Permissions');
    }
  });
  assert.equal(result.deleted.length, 1);
  assert.equal(result.errors.length, 1);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].kind, 'category');
  assert.match(result.skipped[0].reason, /ห้องเก่า/);
});

test('ห้องมีข้อความคนจริงต้องเตือนชัดและยืนยันสองชั้นก่อนลบ', async () => {
  const guild = fakeGuild();
  const room = guild.channels.find(c => c.id === '666666666666666666');
  Object.assign(room, { hasHumanMessage: true, humanMessageCount: 12, historyKnown: true, scanned: 12 });
  const service = createGuildCleanupService();
  const items = [{ kind: 'channel', id: room.id }];
  const preview = service.preview(guild, items, { actorId: OWNER });
  assert.equal(preview.requiresDoubleConfirm, true);
  assert.equal(preview.requiresHumanAck, true);
  assert.match(preview.humanAckText, /คุยทั่วไป/);
  assert.match(buildPreviewLines(preview).join('\n'), /ข้อความของสมาชิก 12 ข้อความ/);

  const noAck = await executeCleanup({
    service, snapshot: guild, items,
    actor: { id: OWNER, canManageGuild: true },
    confirmation: { previewId: preview.previewId, confirmCode: preview.confirmCode },
    deleteItem: async () => {}
  });
  assert.equal(noAck.ok, false);

  const deleted = [];
  const result = await executeCleanup({
    service, snapshot: guild, items,
    actor: { id: OWNER, canManageGuild: true },
    confirmation: {
      previewId: preview.previewId, confirmCode: preview.confirmCode,
      doubleConfirmed: true, confirmHumanMessages: true
    },
    deleteItem: async item => { deleted.push(item.id); }
  });
  assert.equal(result.ok, true);
  assert.deepEqual(deleted, [room.id]);
});

test('หมวดซ้ำเชิงหน้าที่ลบเฉพาะใบว่าง ใบมีห้องอยู่เก็บพร้อมเหตุผล', async () => {
  const { planDuplicateSetupCategorySweep, executeDuplicateSetupCategorySweep } =
    await import('./guildCleanup.js');
  const guild = fakeGuild();
  guild.channels.push(
    { id: '210000000000000301', name: '📌 เริ่มต้นใช้งาน', type: 'category', parentId: '' },
    { id: '210000000000000302', name: '✦ ━━ 『 ᴡᴇʟᴄᴏᴍᴇ & ʀᴜʟᴇs 』 ━━ ✦', type: 'category', parentId: '' },
    { id: '210000000000000303', name: '🛍️ ร้านค้าและบริการ', type: 'category', parentId: '' },
    { id: '210000000000000304', name: '✦ ━━ 『 sʜᴏᴘ & sᴛᴏᴄᴋ 』 ━━ ✦', type: 'category', parentId: '' },
    { id: '210000000000000305', name: 'รายการสินค้า', type: 'text', parentId: '210000000000000304' }
  );
  guild.setupCategoryIds = { start: '210000000000000301', shop: '210000000000000303' };
  const plan = planDuplicateSetupCategorySweep(guild);
  const welcome = plan.actions.find(a => a.key === 'start');
  const shop = plan.actions.find(a => a.key === 'shop');
  assert.equal(welcome.action, 'delete_category');
  assert.equal(shop.action, 'keep');
  assert.match(shop.reasonTh, /ยังมีห้องอยู่ข้างใน 1 ห้อง/);

  const deleted = [];
  const out = await executeDuplicateSetupCategorySweep(plan, {
    deleteCategory: async id => { deleted.push(id); }
  });
  assert.deepEqual(deleted, ['210000000000000302']);
  assert.equal(out.deletedCategories, 1);
  assert.equal(out.kept, 1);
});
