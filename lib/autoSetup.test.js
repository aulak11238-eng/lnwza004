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

test('ส่งของเฉพาะจ่ายครบ พร้อมลองซ้ำและปุ่มช่วยเหลือ', () => {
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


// ---------- ห้องซ้ำชื่อแต่ง / สร้างครั้งเดียว / บอทเห็นห้องตัวเอง ----------
test('ชื่อแต่งตัดของแต่งแล้วเจอห้องระบบเดิม ห้องคนชื่อยาวไม่โดนเหมา', async () => {
  const { setupRoomKeyFromDecoratedName, normalizeSetupRoomName } = await import('./autoSetup.js');
  assert.equal(setupRoomKeyFromDecoratedName('˚ʚ・ติดต่อทีมงาน-ᴛɪᴄᴋᴇᴛ'), 'ticket');
  assert.equal(setupRoomKeyFromDecoratedName('🔒✧ห้องทีมงาน✧'), 'staff');
  assert.equal(setupRoomKeyFromDecoratedName('🐾・การ์ดลูมาดริฟต์'), 'cards');
  assert.equal(setupRoomKeyFromDecoratedName('เปิดซองการ์ด✨'), 'cards');
  assert.equal(setupRoomKeyFromDecoratedName('ติดต่อทีมงานเรื่องเงิน'), '');
  assert.equal(setupRoomKeyFromDecoratedName('ticket-123456789'), '');
  assert.equal(normalizeSetupRoomName('🎫・ติดต่อทีมงาน'), 'ติดต่อทีมงาน');
});

test('ห้องติดต่อทีมงานสองห้อง ห้องชื่อแต่งมีแผงใช้ต่อ ไม่สร้างห้องที่สาม', async () => {
  const { planSetupRoomOnce } = await import('./autoSetup.js');
  const plan = planSetupRoomOnce([
    { id: '111111111111111111', name: '˚ʚ・ติดต่อทีมงาน-ᴛɪᴄᴋᴇᴛ', type: 0, topic: '', hasBotPanel: true, hasHumanMessage: false, historyKnown: true, scanned: 1 },
    { id: '222222222222222222', name: '🎫・ติดต่อทีมงาน', type: 0, topic: 'กดปุ่มเปิดห้องคุยส่วนตัว', hasBotPanel: true, hasHumanMessage: false, historyKnown: true, scanned: 1 }
  ], { key: 'ticket', standardNames: ['🎫・ติดต่อทีมงาน'], standardTopics: ['กดปุ่มเปิดห้องคุยส่วนตัว'] });
  assert.equal(plan.create, false);
  assert.equal(plan.keeperId, '222222222222222222');
  assert.deepEqual(plan.duplicates.map(d => [d.id, d.action]), [['111111111111111111', 'delete_room']]);
});

test('ห้องซ้ำมีข้อความคน เก็บห้องลบเฉพาะแผง พิสูจน์ไม่ได้ไม่แตะ บอทตาบอดซ่อมสิทธิ์ก่อน', async () => {
  const { planSetupRoomOnce } = await import('./autoSetup.js');
  const keeper = { id: '111111111111111111', name: '🔒・ห้องทีมงาน', type: 0, topic: 'แผงหลักและคุยงานภายใน', hasBotPanel: true, historyKnown: true, scanned: 3 };
  const opts = { key: 'staff', storedId: keeper.id, standardNames: ['🔒・ห้องทีมงาน'], standardTopics: ['แผงหลักและคุยงานภายใน'] };
  const withHuman = planSetupRoomOnce([keeper,
    { id: '222222222222222222', name: '🔒✧ห้องทีมงาน✧', type: 0, hasBotPanel: true, hasHumanMessage: true, historyKnown: false, scanned: 9 }], opts);
  assert.equal(withHuman.duplicates[0].action, 'delete_panel_only');
  const unproven = planSetupRoomOnce([keeper,
    { id: '333333333333333333', name: 'ห้องทีมงาน', type: 0, hasBotPanel: false, hasHumanMessage: false, historyKnown: true, scanned: 0 }], opts);
  assert.equal(unproven.duplicates[0].action, 'keep');
  const blind = planSetupRoomOnce([keeper,
    { id: '444444444444444444', name: 'ห้องทีมงาน', type: 0, botCanSee: false }], opts);
  assert.equal(blind.duplicates[0].action, 'repair_access');
});

test('กดตั้งค่าพร้อมกันสามทาง สร้างห้องครั้งเดียว ได้ผลเดียวกัน', async () => {
  const { createSetupOnceLock, withSetupRoomOnce } = await import('./autoSetup.js');
  const lock = createSetupOnceLock();
  let created = 0;
  const make = () => withSetupRoomOnce('guild1', 'ticket', async () => {
    await new Promise(r => setTimeout(r, 15));
    created += 1;
    return 'room-1';
  }, lock);
  assert.deepEqual(await Promise.all([make(), make(), make()]), ['room-1', 'room-1', 'room-1']);
  assert.equal(created, 1);
  // งานจบแล้วกดใหม่ทำรอบใหม่ได้ ไม่ค้างล็อก
  assert.equal(await make(), 'room-1');
  assert.equal(created, 2);
});

test('ห้องปิด @everyone ไม่ให้สิทธิ์บอท บอทเห็นห้องตัวเองไม่ได้', async () => {
  const { assessBotRoomAccess, botRoomOverwritePlan } = await import('./autoSetup.js');
  const guildId = '111111111111111111';
  const botId = '222222222222222222';
  const blind = assessBotRoomAccess(
    { permissionOverwrites: [{ id: guildId, allow: [], deny: ['ViewChannel'] }] },
    { guildId, botUserId: botId }
  );
  assert.equal(blind.botCanSee, false);
  const plan = botRoomOverwritePlan('staff', botId);
  assert.ok(plan.allow.includes('ViewChannel'));
  const seeing = assessBotRoomAccess(
    { permissionOverwrites: [{ id: guildId, allow: [], deny: ['ViewChannel'] }, plan] },
    { guildId, botUserId: botId }
  );
  assert.equal(seeing.botCanSee, true);
  assert.equal(botRoomOverwritePlan('public', botId), null);
  assert.equal(assessBotRoomAccess({}, { guildId, botUserId: botId }).botCanSee, null);
});

test('แผนตั้งค่า ห้องมีแต่บอทเห็นไม่ได้ ถือว่ายังไม่เสร็จ', () => {
  const plan = buildAutoSetupPlan('shop', {}, {
    rooms: { staff: '111111111111111111' },
    roomAccess: { staff: false }
  });
  const step = plan.steps.find(s => s.id === 'room:staff');
  assert.equal(step.done, false);
  assert.equal(step.botOverwriteRequired, true);
  assert.match(step.blockedTh, /สิทธิ์เห็นห้อง/);
});

// อาการจริง: กดตั้งค่าทั้งหมดแล้วยังเหลือเจ็ดขั้นเพราะสิทธิ์บอท
// ซ่อมเองได้ต้องซ่อม ซ่อมเองไม่ได้ต้องบอกห้อง สิทธิ์ที่ขาด และทางแก้
test('แผนซ่อมสิทธิ์ห้องระบบ: ซ่อมเองได้ ซ่อมไม่ได้บอกชัด ไม่วนสร้างซ้ำ', async () => {
  const { planBotRoomRepair } = await import('./autoSetup.js');
  const guildId = '111111111111111111';
  const botId = '222222222222222222';
  const blindRoom = {
    name: '🎫・ติดต่อทีมงาน',
    permissionOverwrites: [{ id: guildId, allow: [], deny: ['ViewChannel'] }]
  };
  const repair = planBotRoomRepair(blindRoom,
    { guildId, botUserId: botId, botCanManageChannels: true });
  assert.equal(repair.action, 'repair');
  assert.ok(repair.missing.includes('ViewChannel'));
  assert.ok(repair.overwrite.allow.includes('ReadMessageHistory'));

  const blocked = planBotRoomRepair(blindRoom,
    { guildId, botUserId: botId, botCanManageChannels: false });
  assert.equal(blocked.action, 'blocked');
  assert.match(blocked.reasonTh, /ติดต่อทีมงาน/);
  assert.match(blocked.reasonTh, /Manage Channels/);
  assert.match(blocked.reasonTh, /ไม่สร้างซ้ำ/);

  const okRoom = planBotRoomRepair(
    { name: '👋・ต้อนรับ', permissionOverwrites: [] },
    { guildId, botUserId: botId, botCanManageChannels: false });
  assert.equal(okRoom.action, 'ok', 'ห้องสาธารณะที่ใช้ได้แล้วไม่แตะสิทธิ์');

  // ขั้นติดสิทธิ์ไม่นับรวมกับขั้นค้างธรรมดา
  const plan = buildAutoSetupPlan('shop', {}, {
    rooms: { ticket: '333333333333333333', staff: '444444444444444444' },
    roomAccess: { ticket: false, staff: false }
  });
  assert.deepEqual(plan.blocked.map(s => s.id).sort(), ['room:staff', 'room:ticket']);
  assert.ok(!plan.todo.some(s => s.id === 'room:ticket' || s.id === 'room:staff'));
  assert.match(plan.blocked[0].blockedTh, /จัดการห้อง/);
});

// อาการจริง: ห้องติดต่อทีมงานและห้องทีมงานซ้ำอย่างละสองห้อง
test('ห้องซ้ำสองชนิด: ห้องหลักชัด ห้องมีข้อความคนลบเฉพาะแผง ตั๋วส่วนตัวไม่แตะ', async () => {
  const { planSetupRoomOnce } = await import('./autoSetup.js');
  const ticketKeeper = {
    id: '111111111111111111', name: '🎫・ติดต่อทีมงาน', type: 0,
    topic: 'กดปุ่มเปิดห้องคุยส่วนตัว', hasBotPanel: true, historyKnown: true, scanned: 1
  };
  const ticketPlan = planSetupRoomOnce([ticketKeeper,
    { id: '222222222222222222', name: '˚ʚ・ติดต่อทีมงาน-ᴛɪᴄᴋᴇᴛ', type: 0, hasBotPanel: true, hasHumanMessage: true, historyKnown: false, scanned: 5 },
    { id: '333333333333333333', name: 'ticket-user-1234', type: 0, hasBotPanel: true, hasHumanMessage: true, historyKnown: false, scanned: 5 }
  ], { key: 'ticket', storedId: ticketKeeper.id, standardNames: ['🎫・ติดต่อทีมงาน'], standardTopics: ['กดปุ่มเปิดห้องคุยส่วนตัว'] });
  assert.equal(ticketPlan.keeperId, ticketKeeper.id);
  assert.equal(ticketPlan.keeperName, '🎫・ติดต่อทีมงาน');
  assert.equal(ticketPlan.create, false, 'มีห้องหลักแล้วห้ามสร้างห้องที่สาม');
  assert.deepEqual(ticketPlan.duplicates.map(d => [d.id, d.action]),
    [['222222222222222222', 'delete_panel_only']]);

  const staffKeeper = {
    id: '444444444444444444', name: '🔒・ห้องทีมงาน', type: 0,
    topic: 'แผงหลักและคุยงานภายใน', hasBotPanel: true, historyKnown: true, scanned: 2
  };
  const staffPlan = planSetupRoomOnce([staffKeeper,
    { id: '555555555555555555', name: '🔒・ห้องทีมงาน', type: 0, topic: 'แผงหลักและคุยงานภายใน', hasBotPanel: true, hasHumanMessage: false, historyKnown: true, scanned: 2 }
  ], { key: 'staff', storedId: staffKeeper.id, standardNames: ['🔒・ห้องทีมงาน'], standardTopics: ['แผงหลักและคุยงานภายใน'] });
  assert.equal(staffPlan.keeperId, staffKeeper.id);
  assert.deepEqual(staffPlan.duplicates.map(d => d.action), ['delete_room']);
});

// อาการจริง 2.32.0: กดตั้งค่าทั้งหมดเหลือเก้าขั้น ทั้งที่ติดสิทธิ์เรื่องเดียว
test('ขั้นพังจากสิทธิ์เดียวกันรวมเป็นงานเจ้าของงานเดียว ไม่นับผลพวงซ้ำ', async () => {
  const { groupSetupErrors } = await import('./autoSetup.js');
  const errors = [
    { labelTh: 'สิทธิ์สร้างห้อง', error: 'บอทไม่มีสิทธิ์จัดการห้อง เจ้าของให้สิทธิ์ Manage Channels กับยศบอท' },
    ...['แผงห้องต้อนรับ', 'แผงยืนยันตัวตน', 'แผงร้าน', 'แผงเปิดตั๋ว', 'แผงการ์ด', 'แผงเลือกแบบเซิร์ฟเวอร์', 'คู่มือเริ่มต้น']
      .map(labelTh => ({ labelTh, error: 'Missing Permissions' })),
    { labelTh: 'สิทธิ์ห้อง 🔒・ห้องทีมงาน', error: 'ห้อง 🔒・ห้องทีมงาน บอทยังขาดสิทธิ์เห็นห้อง และเติมสิทธิ์ให้ตัวเองไม่ได้ เจ้าของให้สิทธิ์จัดการห้อง (Manage Channels) และจัดการยศ (Manage Roles)' }
  ];
  const grouped = groupSetupErrors(errors);
  assert.equal(grouped.length, 1);
  assert.match(grouped[0].error, /แผงร้าน/);
  assert.match(grouped[0].error, /Manage Channels/);
  // ขั้นพังคนละเรื่องยังแยกกัน ไม่กลืนงานอื่นหาย
  const mixed = groupSetupErrors([...errors, { labelTh: 'บันทึกค่าตั้งค่า', error: 'โฮสต์ไม่ตอบ' }]);
  assert.equal(mixed.length, 2);
  assert.equal(mixed[1].labelTh, 'บันทึกค่าตั้งค่า');
});

// อาการจริง: ค้างเหลือขั้นสิทธิ์จัดการห้องและยศ ทั้งที่ขาดตัวเดียว
// หรือสิทธิ์ครบแต่ยศบอทอยู่ต่ำกว่า ต้องแยกสาเหตุและบอกทางแก้ให้ตรง
test('วินิจฉัยสิทธิ์ตั้งค่า: ขาดตัวเดียวบอกตัวเดียว ยศต่ำบอกให้ลากยศ', async () => {
  const { diagnoseSetupPermissions, grantableSubset, SETUP_PERMISSION_BITS } =
    await import('./autoSetup.js');
  const allButRoles = ['ManageChannels', 'ViewChannel', 'SendMessages',
    'ReadMessageHistory', 'EmbedLinks', 'ManageGuildExpressions',
    'CreateGuildExpressions']
    .reduce((acc, n) => acc | SETUP_PERMISSION_BITS[n], 0n);
  const missingRoles = diagnoseSetupPermissions({ botBits: allButRoles });
  assert.deepEqual(missingRoles.missing, ['ManageRoles']);
  assert.equal(missingRoles.needsInviteButton, true);
  assert.match(missingRoles.fixTh, /Manage Roles/);
  assert.match(missingRoles.fixTh, /ปุ่มเติมสิทธิ์ให้บอท/);
  assert.match(missingRoles.fixTh, /ไม่ขอผู้ดูแลสูงสุด/);
  assert.doesNotMatch(missingRoles.fixTh, /ขาดสิทธิ์จัดการห้อง/);

  const full = allButRoles | SETUP_PERMISSION_BITS.ManageRoles;
  const lowBot = diagnoseSetupPermissions({
    botBits: full, botHighestPosition: 3,
    targetRoles: [
      { id: '1', name: 'สมาชิก', position: 5 },
      { id: '2', name: 'ลูกค้า', position: 2 }
    ]
  });
  assert.deepEqual(lowBot.missing, []);
  assert.deepEqual(lowBot.hierarchyBlocked.map(r => r.name), ['สมาชิก']);
  assert.equal(lowBot.needsInviteButton, false);
  assert.match(lowBot.fixTh, /ลากยศบอท/);
  assert.match(lowBot.fixTh, /เติมสิทธิ์เพิ่มอย่างเดียวแก้จุดนี้ไม่ได้/);

  // สร้างยศทีมงานขอเฉพาะสิทธิ์ที่บอทมี ตัวที่ไม่มีแยกบอกเจ้าของ
  const subset = grantableSubset(['ManageMessages', 'ModerateMembers'], full);
  assert.deepEqual(subset, { allowed: [], dropped: ['ManageMessages', 'ModerateMembers'] });
  const withMod = grantableSubset(['ManageMessages', 'ModerateMembers'],
    full | SETUP_PERMISSION_BITS.ManageMessages);
  assert.deepEqual(withMod.allowed, ['ManageMessages']);
  assert.deepEqual(withMod.dropped, ['ModerateMembers']);
});

test('ซ่อมสิทธิ์รายห้องขาดจัดการยศอย่างเดียว ไม่บอกขาดจัดการห้องด้วย', async () => {
  const { planBotRoomRepair } = await import('./autoSetup.js');
  const blocked = planBotRoomRepair(
    { name: '🔒・ห้องทีมงาน', permissionOverwrites: [{ id: '111111111111111111', allow: [], deny: ['ViewChannel'] }] },
    { guildId: '111111111111111111', botUserId: '222222222222222222', botCanManageChannels: true, botCanManageRoles: false }
  );
  assert.equal(blocked.action, 'blocked');
  assert.match(blocked.reasonTh, /Manage Roles/);
  assert.doesNotMatch(blocked.reasonTh, /ไม่มีสิทธิ์จัดการห้อง \(Manage Channels\)/);
  assert.match(blocked.reasonTh, /ปุ่มเติมสิทธิ์ให้บอท/);
});

// ห้องทีมงาน/ติดต่อทีมงานจากแบบร่างชื่อแต่ง ไม่มีแผง แต่มีสิทธิ์แยก
// ของบอทและว่างจริง ต้องเก็บกวาดได้ ห้องเปล่าที่คนสร้างเองไม่แตะ
test('ห้องชื่อแต่งว่างมีสิทธิ์บอทแยกไว้ เก็บกวาดได้ คนสร้างเองเก็บไว้', async () => {
  const { planSetupRoomOnce } = await import('./autoSetup.js');
  const keeper = { id: '111111111111111111', name: '🔒・ห้องทีมงาน', type: 0, topic: 'แผงหลักและคุยงานภายใน', hasBotPanel: true, historyKnown: true, scanned: 2 };
  const opts = { key: 'staff', storedId: keeper.id, standardNames: ['🔒・ห้องทีมงาน'], standardTopics: ['แผงหลักและคุยงานภายใน'] };
  const blueprintEmpty = planSetupRoomOnce([keeper,
    { id: '222222222222222222', name: '🔒✧ห้องทีมงาน✧', type: 0, topic: '', hasBotPanel: false, hasBotOverwrite: true, hasHumanMessage: false, historyKnown: true, scanned: 0 }], opts);
  assert.deepEqual(blueprintEmpty.duplicates.map(d => d.action), ['delete_room']);

  const humanEmpty = planSetupRoomOnce([keeper,
    { id: '333333333333333333', name: '🔒✧ห้องทีมงาน✧', type: 0, topic: '', hasBotPanel: false, hasBotOverwrite: false, hasHumanMessage: false, historyKnown: true, scanned: 0 }], opts);
  assert.deepEqual(humanEmpty.duplicates.map(d => d.action), ['keep']);

  // มีข้อความคนและมีแผงซ้ำ เก็บห้องไว้ ลบเฉพาะแผง
  const withHuman = planSetupRoomOnce([keeper,
    { id: '444444444444444444', name: '🔒✧ห้องทีมงาน✧', type: 0, topic: '', hasBotPanel: true, hasBotOverwrite: true, hasHumanMessage: true, historyKnown: false, scanned: 4 }], opts);
  assert.deepEqual(withHuman.duplicates.map(d => d.action), ['delete_panel_only']);
});


// อาการจริง: ห้องซ้ำสามคู่ชื่ออังกฤษ contact-team / staff /
// system-alerts ไม่ตรงแกนชื่อไทย ตัวติดตั้งเลยสร้างห้องไทยซ้อนและ
// ตัวเก็บกวาดไม่เคยเห็นห้องคู่นี้เป็นห้องระบบชนิดเดียวกัน
test('ชื่อห้องอังกฤษรุ่นเก่าตรงแกนห้องระบบ ห้องคนชื่อยาวไม่โดนเหมา', async () => {
  const { setupRoomKeyFromDecoratedName } = await import('./autoSetup.js');
  assert.equal(setupRoomKeyFromDecoratedName('🎫・contact-team'), 'ticket');
  assert.equal(setupRoomKeyFromDecoratedName('contact-team-ticket'), 'ticket');
  assert.equal(setupRoomKeyFromDecoratedName('🔒・staff'), 'staff');
  assert.equal(setupRoomKeyFromDecoratedName('team-room'), 'staff');
  assert.equal(setupRoomKeyFromDecoratedName('🔔・system-alerts'), 'alerts');
  assert.equal(setupRoomKeyFromDecoratedName('contact-teamเรื่องเงิน'), '');
  assert.equal(setupRoomKeyFromDecoratedName('staff-party'), '');
  assert.equal(setupRoomKeyFromDecoratedName('ticket-123456789'), '');
});

// อาการจริงหลัง 2.38.0: ยศบอทมีสิทธิ์ครบ แต่สรุปยังบอกขาดจัดการห้อง
// และจัดการยศ เพราะข้อความรายห้องพูดถึงคำเหล่านั้นในคำแนะนำเจ้าของ
test('ขั้นพังสิทธิ์รายห้องอย่างเดียว ไม่สรุปว่าบอทขาดสิทธิ์รวม', async () => {
  const { groupSetupErrors, guildLevelMissingPermissions } = await import('./autoSetup.js');
  const roomOnly = [
    { labelTh: 'สิทธิ์ห้อง 🔒・ห้องทีมงาน', error: 'ห้อง 🔒・ห้องทีมงาน บอทยังขาดสิทธิ์เห็นห้อง และเติมสิทธิ์ให้ตัวเองไม่ได้ เจ้าของให้สิทธิ์จัดการห้อง (Manage Channels) และจัดการยศ (Manage Roles)' },
    { labelTh: 'แผงเปิดตั๋ว', error: 'บอทไม่มีสิทธิ์เห็นห้องหรือส่งข้อความในห้องนี้ ให้สิทธิ์บอทเห็นห้อง ส่งข้อความ ฝังการ์ด และอ่านประวัติแชทในห้องนี้ก่อน' },
    { labelTh: 'คู่มือเริ่มต้น', error: 'Missing Permissions' }
  ];
  assert.deepEqual(guildLevelMissingPermissions(roomOnly), []);
  const grouped = groupSetupErrors(roomOnly);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].labelTh, 'สิทธิ์รายห้องที่ยังติด');
  assert.doesNotMatch(grouped[0].error, /บอทยังขาดสิทธิ์จัดการห้อง/);
  assert.doesNotMatch(grouped[0].error, /บอทยังขาดสิทธิ์จัดการยศ/);

  const guildMissing = [
    { labelTh: 'สิทธิ์บอทที่เจ้าของต้องเติม', error: 'บอทยังขาดสิทธิ์จัดการห้อง (Manage Channels) เจ้าของกดปุ่มเติมสิทธิ์ให้บอท' },
    { labelTh: 'แผงร้าน', error: 'Missing Permissions' }
  ];
  assert.deepEqual(guildLevelMissingPermissions(guildMissing), ['ManageChannels']);
  const groupedGuild = groupSetupErrors(guildMissing);
  assert.match(groupedGuild[0].error, /Manage Channels/);
  assert.doesNotMatch(groupedGuild[0].error, /Manage Roles/);
});

// อาการจริง: ห้องปิด @everyone ไว้ แต่ยศบอทได้รับอนุญาตครบทุกตัว
// ไม่มีรายการแยกของตัวบอท เดิมแผนซ่อมนับเฉพาะรายการของตัวบอท
// เลยสรุปว่าขาดครบและติดสิทธิ์ ทั้งที่บอทใช้ห้องและแก้แผงได้อยู่แล้ว
test('ยศบอทอนุญาตครบในห้องปิด ไม่สรุปว่าติดสิทธิ์รายห้อง', async () => {
  const { planBotRoomRepair, BOT_ROOM_ALLOW } = await import('./autoSetup.js');
  const guildId = '111111111111111111';
  const botId = '222222222222222222';
  const botRoleId = '333333333333333333';
  const roleAllowedRoom = {
    name: '🎫・ติดต่อทีมงาน',
    permissionOverwrites: [
      { id: guildId, allow: [], deny: ['ViewChannel'] },
      { id: botRoleId, allow: [...BOT_ROOM_ALLOW], deny: [] }
    ]
  };
  const ok = planBotRoomRepair(roleAllowedRoom, {
    guildId, botUserId: botId, botRoleIds: [botRoleId],
    botCanManageChannels: false, botCanManageRoles: false
  });
  assert.equal(ok.action, 'ok');
  assert.deepEqual(ok.missing, []);

  // สิทธิ์รายห้องแบบเลขบิตจาก Discord ก็ต้องอ่านออก ไม่ตีว่าไม่มีอะไรเลย
  const allBits = (1n << 10n) | (1n << 11n) | (1n << 13n)
    | (1n << 14n) | (1n << 15n) | (1n << 16n);
  const bitfieldRoom = {
    name: '🔒・ห้องทีมงาน',
    permissionOverwrites: [
      { id: guildId, allow: '0', deny: String(1n << 10n) },
      { id: botRoleId, allow: String(allBits), deny: '0' }
    ]
  };
  const okBits = planBotRoomRepair(bitfieldRoom, {
    guildId, botUserId: botId, botRoleIds: [botRoleId],
    botCanManageChannels: false, botCanManageRoles: false
  });
  assert.equal(okBits.action, 'ok');
  assert.deepEqual(okBits.missing, []);

  // ปิดสิทธิ์แยกของตัวบอทยังชนะการอนุญาตของยศ ต้องบอกตัวที่ติดจริง
  const memberDenied = planBotRoomRepair({
    name: '🎫・ติดต่อทีมงาน',
    permissionOverwrites: [
      ...roleAllowedRoom.permissionOverwrites,
      { id: botId, allow: [], deny: ['SendMessages'] }
    ]
  }, {
    guildId, botUserId: botId, botRoleIds: [botRoleId],
    botCanManageChannels: true, botCanManageRoles: true
  });
  assert.equal(memberDenied.action, 'repair');
  assert.deepEqual(memberDenied.missing, ['SendMessages']);
});

test('ตั้งค่าทั้งหมดห้ามลบแผงขายยศหน้าร้าน ห้องที่มีแผงคือห้องหลัก', async () => {
  const { planSetupRoomOnce } = await import('./autoSetup.js');
  const storedEmpty = {
    id: '100000000000000001', name: '🛍️・หน้าร้าน',
    hasBotPanel: false, historyKnown: true, hasHumanMessage: false, scanned: 0
  };
  const panelRoom = {
    id: '100000000000000002', name: '🛍️・หน้าร้าน',
    hasBotPanel: true, historyKnown: true, hasHumanMessage: true, scanned: 5
  };
  // ห้องที่บันทึกไว้ไม่มีแผง ห้องอีกห้องมีแผงขายยศและข้อความคน
  // ห้องที่มีแผงต้องเป็นห้องหลัก ไม่สั่งลบแผงในห้องนั้น
  const plan = planSetupRoomOnce([storedEmpty, panelRoom], {
    key: 'shop', storedId: storedEmpty.id,
    standardNames: ['🛍️・หน้าร้าน'], standardTopics: []
  });
  assert.equal(plan.keeperId, panelRoom.id);
  assert.ok(!plan.duplicates.some(d => d.id === panelRoom.id));
  // ทั้งสองห้องมีแผง แต่ยังพิสูจน์ไม่ได้ว่าแผงห้องหลักมีรายการจริง
  // เก็บแผงซ้ำไว้ก่อน ไม่ลบหลักฐานรายการชุดสุดท้าย
  const bothPanels = planSetupRoomOnce([
    { ...storedEmpty, hasBotPanel: true },
    { ...panelRoom, hasHumanMessage: false, scanned: 1 }
  ], {
    key: 'shop', storedId: storedEmpty.id,
    standardNames: ['🛍️・หน้าร้าน'], standardTopics: []
  });
  const dup = bothPanels.duplicates.find(d => d.id === panelRoom.id);
  assert.equal(dup.action, 'keep');
  // พิสูจน์ได้ว่าแผงห้องหลักมีรายการจริงและแผงซ้ำไม่มีรายการ
  // ค่อยเก็บกวาดแผงซ้ำได้ตามเดิม
  const proven = planSetupRoomOnce([
    { ...storedEmpty, hasBotPanel: true, hasRoleShopItems: true },
    { ...panelRoom, hasHumanMessage: false, scanned: 1, hasRoleShopItems: false }
  ], {
    key: 'shop', storedId: storedEmpty.id,
    standardNames: ['🛍️・หน้าร้าน'], standardTopics: []
  });
  assert.notEqual(
    proven.duplicates.find(d => d.id === panelRoom.id).action, 'keep');
});

// ---------- กู้รายการยศขายเมื่อหลักฐานบนแผงโดนแก้เป็นว่างหมด ----------
const RECOVERY_GUILD = '999999999999999999';
const RECOVERY_ROLES = [
  { id: '111111111111111111', name: 'ทีมดูแลชุมชน', managed: false, dangerous: false, position: 3 },
  { id: '222222222222222222', name: 'นักสะสม', managed: false, dangerous: false, position: 2 },
  { id: '333333333333333333', name: 'สมาชิกประจำ', managed: false, dangerous: false, position: 1 }
];

test('หลักฐานว่างหมดแต่มีออเดอร์จำลองเดิม กู้ครบ 3 ใบจากชื่อ+ราคาเดิมจับคู่ยศจริง', async () => {
  const { planRoleShopRecovery } = await import('./autoSetup.js');
  const plan = planRoleShopRecovery({
    items: [], clearedAt: '', guildId: RECOVERY_GUILD,
    orders: [
      { roleTitle: 'ทีมดูแลชุมชน', price: 59, status: 'approved_test', isTest: true },
      { roleTitle: 'นักสะสม', price: 99, status: 'delivered_test', isTest: true },
      { roleTitle: 'สมาชิกประจำ', price: 149, status: 'granted', isTest: false },
      // ใบคืนเงิน/ยกเลิกไม่ใช่หลักฐานว่าเคยขาย ห้ามฟื้นรายการจากใบพวกนี้
      { roleTitle: 'ยศยกเลิกแล้ว', price: 999, status: 'refunded', isTest: false }
    ],
    guildRoles: RECOVERY_ROLES, botHighestPosition: 10
  });
  assert.equal(plan.action, 'recover');
  assert.deepEqual(plan.items.map(i => [i.title, i.price, i.roleId]), [
    ['ทีมดูแลชุมชน', 59, '111111111111111111'],
    ['นักสะสม', 99, '222222222222222222'],
    ['สมาชิกประจำ', 149, '333333333333333333']
  ]);
  assert.deepEqual(plan.createRoles, []);
});

test('ไม่มีออเดอร์แต่ยศชื่อตรงชุดเริ่มต้นมีอยู่จริง กู้ครบ 3 ใบราคาเริ่มต้น', async () => {
  const { planRoleShopRecovery } = await import('./autoSetup.js');
  const plan = planRoleShopRecovery({
    items: [], clearedAt: '', guildId: RECOVERY_GUILD,
    orders: [], guildRoles: RECOVERY_ROLES, botHighestPosition: 10
  });
  assert.equal(plan.action, 'recover');
  assert.deepEqual(plan.items.map(i => [i.title, i.price]),
    [['ทีมดูแลชุมชน', 59], ['นักสะสม', 99], ['สมาชิกประจำ', 149]]);
  assert.deepEqual(plan.createRoles, []);
});

test('ไม่มียศเลย วางแผนสร้างชุดเริ่มต้น 3 ใบสิทธิ์ปลอดภัยไม่มีสิทธิ์ผู้ดูแล', async () => {
  const { planRoleShopRecovery, roleShopRecoveryItems } = await import('./autoSetup.js');
  const plan = planRoleShopRecovery({
    items: [], clearedAt: '', guildId: RECOVERY_GUILD,
    orders: [], guildRoles: [], botHighestPosition: 10
  });
  assert.equal(plan.action, 'recover');
  assert.deepEqual(plan.items, []);
  assert.deepEqual(plan.createRoles.map(r => [r.title, r.price]),
    [['ทีมดูแลชุมชน', 59], ['นักสะสม', 99], ['สมาชิกประจำ', 149]]);
  for (const role of plan.createRoles) assert.deepEqual(role.permissions, []);
  // ชั้นบอทสร้างยศแล้วประกอบรายการขายจากรหัสยศที่สร้างจริง
  const items = roleShopRecoveryItems(plan, {
    'ทีมดูแลชุมชน': '111111111111111111',
    'นักสะสม': '222222222222222222',
    'สมาชิกประจำ': '333333333333333333'
  });
  assert.equal(items.length, 3);
  assert.deepEqual(items.map(i => i.price), [59, 99, 149]);
});

test('เจ้าของลบหมดเองมีเครื่องหมายลบ ไม่ฟื้นรายการและไม่สร้างยศ', async () => {
  const { planRoleShopRecovery } = await import('./autoSetup.js');
  const plan = planRoleShopRecovery({
    items: [], clearedAt: '2026-12-22T10:00:00.000Z', guildId: RECOVERY_GUILD,
    orders: [{ roleTitle: 'นักสะสม', price: 99, status: 'granted' }],
    guildRoles: RECOVERY_ROLES, botHighestPosition: 10
  });
  assert.equal(plan.action, 'respect_cleared');
  assert.deepEqual(plan.items, []);
  assert.deepEqual(plan.createRoles, []);
});

test('รายการเดิมยังมีอยู่ ไม่แตะชุดเดิม', async () => {
  const { planRoleShopRecovery } = await import('./autoSetup.js');
  const plan = planRoleShopRecovery({
    items: [{ id: 'x', roleId: '111111111111111111', title: 'ทีมดูแลชุมชน', price: 59 }],
    clearedAt: '', guildId: RECOVERY_GUILD,
    orders: [], guildRoles: RECOVERY_ROLES, botHighestPosition: 10
  });
  assert.equal(plan.action, 'keep');
  assert.deepEqual(plan.createRoles, []);
});

test('ยศที่จับคู่ได้แต่สิทธิ์สูงเกิน เก็บรายการไว้พร้อมเหตุผล ไม่ตัดทิ้ง', async () => {
  const { planRoleShopRecovery } = await import('./autoSetup.js');
  const roles = RECOVERY_ROLES.map((r, i) => i === 0 ? { ...r, dangerous: true } : r);
  const plan = planRoleShopRecovery({
    items: [], clearedAt: '', guildId: RECOVERY_GUILD,
    orders: [], guildRoles: roles, botHighestPosition: 10
  });
  assert.equal(plan.items.length, 3);
  assert.equal(plan.blockedItems.length, 1);
  assert.equal(plan.blockedItems[0].title, 'ทีมดูแลชุมชน');
  assert.match(plan.blockedItems[0].reason, /สิทธิ์ระดับผู้ดูแล/);
});

test('ตั้งค่าทั้งหมดวางแผงร้านให้แบบชุมชนเมื่อมีของขายจริงหรือมีห้องหน้าร้านของระบบแล้ว', async () => {
  const { shouldPlaceShopPanelOnSetup } = await import('./autoSetup.js');
  // แบบร้านค้า/เกมการ์ดมีห้องหน้าร้านในชุดเริ่มต้นอยู่แล้ว วางเสมอ
  assert.equal(shouldPlaceShopPanelOnSetup({ templateId: 'shop' }), true);
  assert.equal(shouldPlaceShopPanelOnSetup({ templateId: 'game' }), true);
  // แบบชุมชนเริ่มเล็ก ยังไม่มีของขายและไม่มีห้องหน้าร้านของระบบ ไม่สร้างห้องรก
  assert.equal(shouldPlaceShopPanelOnSetup({
    templateId: 'community', roleShopItemCount: 0, hasStoredShopRoom: false
  }), false);
  // รายการยศกลับครบแล้วแต่แผงยังไม่วาง กดตั้งค่าทั้งหมดต้องวางแผงให้จบ
  assert.equal(shouldPlaceShopPanelOnSetup({
    templateId: 'community', roleShopItemCount: 3, hasStoredShopRoom: false
  }), true);
  // เคยปลดล็อกห้องหน้าร้านของระบบไว้แล้ว วาง/รีเฟรชแผงในห้องนั้นต่อ
  assert.equal(shouldPlaceShopPanelOnSetup({
    templateId: 'community', roleShopItemCount: 0, hasStoredShopRoom: true
  }), true);
});

test('หมวดแบบร่าง WELCOME SHOP STAFF รวมเข้าหมวดหลักชุดเดียว ไม่สร้างซ้ำเชิงหน้าที่', async () => {
  const { setupCategoryKeyFromName, planBlueprintCategory, blueprintRoomCategoryId } =
    await import('./autoSetup.js');
  assert.equal(setupCategoryKeyFromName('✦ ━━ 『 ᴡᴇʟᴄᴏᴍᴇ & ʀᴜʟᴇs 』 ━━ ✦'), 'start');
  assert.equal(setupCategoryKeyFromName('✦ ━━ 『 sʜᴏᴘ & sᴛᴏᴄᴋ 』 ━━ ✦'), 'shop');
  assert.equal(setupCategoryKeyFromName('✦ ━━ 『 sᴛᴀғғ ʜǫ 』 ━━ ✦'), 'staff');
  assert.equal(setupCategoryKeyFromName('🏪 ร้านค้า'), 'shop');
  assert.equal(setupCategoryKeyFromName('👋 เริ่มต้น'), 'start');
  assert.equal(setupCategoryKeyFromName('🔒 ทีมดูแล'), 'staff');
  assert.equal(setupCategoryKeyFromName('📌 เริ่มต้นใช้งาน'), 'start');
  // หมวดห้องตั๋วส่วนตัวคนละหน้าที่ ไม่รวมเข้าหมวดร้านค้า
  assert.equal(setupCategoryKeyFromName('🎫・ห้องตั๋ว'), '');
  assert.equal(setupCategoryKeyFromName('♡ · 「 ᴄᴀғᴇ ʟᴏᴜɴɢᴇ 」 · ♡'), '');

  const welcome = planBlueprintCategory({
    name: '✦ ━━ 『 ᴡᴇʟᴄᴏᴍᴇ & ʀᴜʟᴇs 』 ━━ ✦',
    chs: [
      { name: '◈・กฎกติการ้านค้า', type: 'text', access: 'public', tag: '' },
      { name: '◈・ยืนยันตัวตน-ᴠᴇʀɪғʏ', type: 'text', access: 'public', tag: 'verify' }
    ]
  });
  assert.equal(welcome.categoryId, 'start');
  assert.equal(welcome.needsBlueprintCategory, false);

  const shop = planBlueprintCategory({
    name: '✦ ━━ 『 sʜᴏᴘ & sᴛᴏᴄᴋ 』 ━━ ✦',
    chs: [
      { name: '◈・รายการสินค้าทั้งหมด', type: 'text', access: 'member', tag: '' },
      { name: '◈・โปรโมชั่น', type: 'text', access: 'member', tag: '' }
    ]
  });
  assert.equal(shop.categoryId, 'shop');
  assert.equal(shop.source, 'name');
  assert.equal(shop.needsBlueprintCategory, false);

  const staff = planBlueprintCategory({
    name: '✦ ━━ 『 sᴛᴀғғ ʜǫ 』 ━━ ✦',
    chs: [
      { name: '◈・แจ้งเตือนออเดอร์', type: 'text', access: 'staff', tag: '' },
      { name: '◈・admin-logs', type: 'text', access: 'staff', tag: '' }
    ]
  });
  assert.equal(staff.categoryId, 'staff');
  assert.equal(staff.needsBlueprintCategory, false);
});

test('หมวดแบบร่างผสมหลายหน้าที่ ห้องระบบไปหมวดหลักของตัวเอง ห้องแต่งเองใช้หมวดเดิม', async () => {
  const { planBlueprintCategory, blueprintRoomCategoryId } = await import('./autoSetup.js');
  const cat = {
    name: '// ◈ :: ᴄɪᴛʏ ɪᴍᴍɪɢʀᴀᴛɪᴏɴ',
    chs: [
      { name: '›・กฎเมือง', type: 'text', access: 'public', tag: '' },
      { name: '›・รับบัตร-ᴠᴇʀɪғʏ', type: 'text', access: 'public', tag: 'verify' },
      { name: '›・สอบเข้าเมือง', type: 'text', access: 'public', tag: 'ticket' }
    ]
  };
  const plan = planBlueprintCategory(cat);
  assert.equal(plan.source, 'mixed');
  assert.equal(plan.needsBlueprintCategory, true);
  assert.equal(blueprintRoomCategoryId(cat.chs[1], plan), 'start');
  assert.equal(blueprintRoomCategoryId(cat.chs[2], plan), 'shop');
  assert.equal(blueprintRoomCategoryId(cat.chs[0], plan), '');

  const custom = planBlueprintCategory({
    name: '♡ · 「 ᴄᴀғᴇ ʟᴏᴜɴɢᴇ 」 · ♡',
    chs: [{ name: '˚ʚ・ห้องแชทหลัก', type: 'text', access: 'member', tag: '' }]
  });
  assert.equal(custom.categoryId, '');
  assert.equal(custom.needsBlueprintCategory, true);
});
