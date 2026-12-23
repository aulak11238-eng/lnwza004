// เทสต์แผงหลักปุ่มล้วน: สถานะจาก settings จริง, ปุ่มกลับทุกแผง,
// เจ้าของแผงเท่านั้นที่กดได้, แผนตั้งค่าอัตโนมัติ, payload ไม่เกินเพดาน V2
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTROL_SYSTEMS,
  GUARD_PRESETS,
  MAX_COMPONENTS,
  MESSAGE_FLAG_EPHEMERAL,
  MESSAGE_FLAG_IS_COMPONENTS_V2,
  SYSTEM_ACTIONS,
  buildControlPanelPayload,
  buildStarterGuidePayload,
  derivePendingTasks,
  buildSetupPlan,
  buildSystemPanelPayload,
  countComponents,
  countReady,
  deriveSystemStatuses,
  encodeCustomId,
  guardPresetPatch,
  isOwnerAction,
  normalizePanelImageUrl,
  parseCustomId,
  panelReplyPayload,
  panelUpdatePayload,
  parseIntent,
  validatePayload
} from './controlPanel.js';

const OWNER = '111111111111111111';
const OTHER = '222222222222222222';
const ROLE = '333333333333333333';
const STAFF = '444444444444444444';
const CHAN = '555555555555555555';
const CAT = '666666666666666666';
const LOG = '777777777777777777';

const fullSettings = {
  walletPhone: '0812345678',
  roleShopItems: [{ id: 'vip', title: 'VIP', roleId: ROLE, price: 99 }],
  autoRoleId: ROLE,
  staffRoleId: STAFF,
  ticketCategoryId: CAT,
  welcomeChannelId: CHAN,
  welcomeEnabled: true,
  automod: { enabled: true, antiInvite: true, antiSpam: true, antiRaid: true, logChannelId: LOG }
};
const fullExtras = {
  verifyPanelPosted: true, shopPanelPosted: true,
  ticketPanelPosted: true, controlPanelPosted: true, productCount: 3,
  catDbReady: true, supportReady: true, aiReady: true,
  guardLogChannelReady: true
};

function allButtons(payload) {
  const out = [];
  const walk = node => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.type === 2) out.push(node);
    if (Array.isArray(node.components)) walk(node.components);
    if (node.accessory) walk(node.accessory);
  };
  walk(payload.components);
  return out;
}

function allText(payload) {
  const out = [];
  const walk = node => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.type === 10) out.push(node.content);
    if (Array.isArray(node.components)) walk(node.components);
  };
  walk(payload.components);
  return out.join('\n');
}

test('เซิร์ฟเวอร์เปล่า: ซัพพอร์ต/AI/การ์ดต้องรอผลตรวจจริง ที่เหลือบอกว่าขาดอะไร', () => {
  const st = deriveSystemStatuses({}, {});
  // ไม่ได้ลองเปิดฐานข้อมูลการ์ด ห้ามเดาว่าพร้อมใช้ทั้งที่ปุ่มอาจกดแล้วพัง
  assert.equal(st.cat.status, 'unknown');
  assert.equal(deriveSystemStatuses({}, { catDbReady: true }).cat.status, 'ready');
  const down = deriveSystemStatuses({}, { catDbReady: false });
  assert.equal(down.cat.status, 'unknown');
  assert.match(down.cat.noteTh, /ฐานข้อมูลการ์ดเปิดไม่ได้ตอนนี้/);
  // ไม่ได้ลองเรียกโฮสต์จริง ห้ามเดาว่าพร้อมใช้ทั้งที่กดแล้วอาจพัง
  assert.equal(st.support.status, 'unknown');
  assert.equal(st.ai.status, 'unknown');
  const probed = deriveSystemStatuses({}, { supportReady: true, aiReady: true });
  assert.equal(probed.support.status, 'ready');
  assert.equal(probed.ai.status, 'ready');
  assert.equal(deriveSystemStatuses({}, { supportReady: false }).support.status, 'unknown');
  // ร้านตัดสินจากของขายกับแผงที่วางจริง ไม่ได้ตรวจแคตตาล็อกคือไม่ทราบ
  // เบอร์รับเงินเป็นงานเจ้าของ ไม่เอามาตัดสินสถานะระบบ
  assert.equal(st.shop.status, 'unknown');
  assert.match(st.shop.noteTh, /สินค้าเปิดขาย/);
  assert.equal(st.verify.status, 'needs_setup');
  assert.equal(st.ticket.status, 'needs_setup');
  assert.equal(st.guard.status, 'off');
});

test('ตั้งครบทุกอย่าง สถานะพร้อมใช้ครบ 8 ระบบ', () => {
  const st = deriveSystemStatuses(fullSettings, fullExtras);
  for (const sys of CONTROL_SYSTEMS) {
    assert.equal(st[sys.id].status, 'ready', `${sys.id}: ${st[sys.id].noteTh}`);
  }
  assert.equal(countReady(st), CONTROL_SYSTEMS.length);
});

test('ยศขาย 3 รายการกู้กลับมา แผงหลักพร้อมใช้ 8/8 ผลตรวจค้างเป็นศูนย์ไม่หัก', () => {
  const items = [
    { id: 'a', title: 'สมาชิก', roleId: ROLE, price: 59 },
    { id: 'b', title: 'ลูกค้า', roleId: STAFF, price: 99 },
    { id: 'c', title: 'สมาชิกประจำ', roleId: CHAN, price: 149 }
  ];
  const settings = { ...fullSettings, roleShopItems: items };
  // ผลตรวจยศค้างเป็น 0 แต่ไม่มีรายการไหนถูกตัด ชุดที่บันทึกมี 3 รายการ
  const st = deriveSystemStatuses(settings, {
    ...fullExtras, productCount: 8, roleShopItemCount: 0, blockedRoleShopItemCount: 0
  });
  assert.equal(st.shop.status, 'ready');
  assert.equal(countReady(st), 8);
  // รายการหายจริงเหลือศูนย์ ร้านต้องไม่พร้อม เหลือ 7/8 ตามจริง
  const gone = deriveSystemStatuses(
    { ...settings, roleShopItems: [] },
    { ...fullExtras, productCount: 0, roleShopItemCount: 0, blockedRoleShopItemCount: 0 });
  assert.equal(gone.shop.status, 'needs_setup');
  assert.equal(countReady(gone), 7);
});

test('มีเบอร์แต่ไม่มีของขาย ร้านยังไม่พร้อม และไม่เดาว่าแผงวางแล้ว', () => {
  const st = deriveSystemStatuses(
    { walletPhone: '0812345678', roleShopItems: [], autoRoleId: ROLE },
    { productCount: 0 }
  );
  assert.equal(st.shop.status, 'needs_setup');
  assert.match(st.shop.noteTh, /ยังไม่มีสินค้า/);
  assert.equal(st.verify.status, 'unknown');
});

test('แผงยืนยันวางอยู่แล้วแต่ไม่รู้ว่าปุ่มแจกยศไหน ไม่เดาว่าพร้อมใช้', () => {
  const st = deriveSystemStatuses({}, { verifyPanelPosted: true });
  assert.equal(st.verify.status, 'unknown');
  const st2 = deriveSystemStatuses({}, { verifyRoleId: ROLE, verifyPanelPosted: true });
  assert.equal(st2.verify.status, 'ready');
});

test('เบอร์รับเงินตัวอย่าง 0800000000 ไม่นับว่าตั้งแล้ว ยังเป็นงานเจ้าของ', () => {
  const settings = { ...fullSettings, walletPhone: '0800000000' };
  // แผงวางแล้วของขายครบ ร้านพร้อมใช้ เบอร์ตัวอย่างไม่หักคะแนนระบบ
  assert.equal(deriveSystemStatuses(settings, fullExtras).shop.status, 'ready');
  assert.deepEqual(buildSetupPlan(settings, fullExtras).ownerTasks.map(t => t.id),
    ['wallet_phone']);
});

test('แผงหลักแอดมินเห็นปุ่มครบทุกระบบ payload ผ่านกฎ V2 และเป็น ephemeral', () => {
  const payload = buildControlPanelPayload({
    guildName: 'ร้านตัวอย่าง @everyone', ownerId: OWNER,
    settings: fullSettings, extras: fullExtras, isAdmin: true,
    webUrl: 'https://example.com/'
  });
  const check = validatePayload(payload);
  assert.equal(check.ok, true, check.errors.join(','));
  assert.ok(countComponents(payload.components) <= MAX_COMPONENTS);
  assert.ok(payload.flags & MESSAGE_FLAG_IS_COMPONENTS_V2);
  assert.ok(payload.flags & MESSAGE_FLAG_EPHEMERAL);
  assert.equal(payload.content, undefined);
  assert.equal(payload.embeds, undefined);

  const opens = allButtons(payload)
    .map(b => parseIntent(b.custom_id || ''))
    .filter(i => i?.kind === 'open')
    .map(i => i.systemId);
  assert.deepEqual(opens, CONTROL_SYSTEMS.map(s => s.id));
  assert.ok(allButtons(payload).some(b => parseIntent(b.custom_id || '')?.kind === 'setup'));
  assert.ok(allButtons(payload).some(b => b.url === 'https://example.com'));
  // ชื่อเซิร์ฟเวอร์แท็ก everyone ผ่านแผงไม่ได้
  assert.ok(!allText(payload).includes('@everyone'));
});

test('แผงหลักสมาชิกทั่วไปไม่เห็นปุ่มและสถานะฝั่งแอดมิน', () => {
  const payload = buildControlPanelPayload({
    ownerId: OWNER, settings: {}, extras: {}, isAdmin: false
  });
  const opens = allButtons(payload)
    .map(b => parseIntent(b.custom_id || ''))
    .filter(i => i?.kind === 'open')
    .map(i => i.systemId);
  assert.deepEqual(opens, ['shop', 'ticket', 'cat', 'support', 'ai']);
  assert.ok(!allButtons(payload).some(b => parseIntent(b.custom_id || '')?.kind === 'setup'));
  const text = allText(payload);
  for (const sys of CONTROL_SYSTEMS.filter(x => !x.adminOnly)) {
    assert.ok(text.includes(sys.label), sys.id);
  }
  // สถานะระบบแอดมิน (ยืนยันตัวตน/กัน raid/ตั้งค่า) ไม่โชว์ให้สมาชิกทั่วไป
  assert.ok(!text.includes('กัน raid / สแปม'));
  assert.ok(!text.includes('ตั้งค่าเซิร์ฟเวอร์'));
});

test('ทุกแผงย่อยมีปุ่มกลับแผงหลัก และปุ่มทุกปุ่ม parse เป็น intent ได้', () => {
  for (const sys of CONTROL_SYSTEMS) {
    const payload = buildSystemPanelPayload({
      systemId: sys.id, ownerId: OWNER,
      settings: fullSettings, extras: fullExtras, isAdmin: true
    });
    assert.ok(payload, sys.id);
    assert.equal(validatePayload(payload).ok, true, sys.id);
    const intents = allButtons(payload).map(b => parseIntent(b.custom_id || ''));
    assert.ok(intents.every(Boolean), `${sys.id} มีปุ่มที่ parse ไม่ได้`);
    assert.ok(intents.some(i => i.kind === 'home'), `${sys.id} ไม่มีปุ่มกลับ`);
    const acts = intents.filter(i => i.kind === 'act').map(i => i.actionId);
    assert.deepEqual(acts, SYSTEM_ACTIONS[sys.id].map(a => a.id), sys.id);
    const refresh = intents.find(i => i.kind === 'refresh');
    assert.equal(refresh.systemId, sys.id);
  }
  assert.equal(buildSystemPanelPayload({ systemId: 'ไม่มีจริง', ownerId: OWNER }), null);
});

test('แผงย่อยสมาชิกทั่วไปเห็นเฉพาะปุ่มที่ไม่ใช่ของแอดมิน', () => {
  const shop = buildSystemPanelPayload({ systemId: 'shop', ownerId: OWNER, isAdmin: false });
  const acts = allButtons(shop)
    .map(b => parseIntent(b.custom_id || ''))
    .filter(i => i?.kind === 'act')
    .map(i => i.actionId);
  assert.deepEqual(acts, ['open_catalog', 'my_balance']);

  const guard = buildSystemPanelPayload({ systemId: 'guard', ownerId: OWNER, isAdmin: false });
  assert.ok(!allButtons(guard).some(b => parseIntent(b.custom_id || '')?.kind === 'act'));
  assert.match(allText(guard), /เฉพาะแอดมิน/);
});

test('custom_id ผูกเจ้าของแผง คนอื่นกดแทนไม่ได้ ของปลอม parse ไม่ผ่าน', () => {
  const id = encodeCustomId('act', OWNER, 'shop.open_catalog');
  assert.deepEqual(parseCustomId(id), { action: 'act', ownerId: OWNER, arg: 'shop.open_catalog' });
  assert.equal(isOwnerAction(id, OWNER), true);
  assert.equal(isOwnerAction(id, OTHER), false);
  assert.deepEqual(parseIntent(id), {
    kind: 'act', ownerId: OWNER, systemId: 'shop', actionId: 'open_catalog'
  });
  assert.equal(parseIntent(encodeCustomId('act', OWNER, 'shop.ไม่มีจริง')), null);
  assert.equal(parseIntent(encodeCustomId('open', OWNER, 'ไม่มีจริง')), null);
  assert.equal(parseIntent('dsv2:pick:111111111111111111:x'), null);
  assert.equal(parseIntent('cp:home:ไม่ใช่ไอดี:'), null);
  assert.ok(encodeCustomId('act', OWNER, 'x'.repeat(200)).length <= 100);
});

test('ชุดกัน raid แบบกดเลือกไม่เตะใครเอง และ patch ใช้กับ settings เดิมได้', () => {
  for (const preset of Object.values(GUARD_PRESETS)) {
    assert.equal(preset.automod.antiRaidAction, 'log');
    assert.equal(preset.automod.enabled, true);
  }
  const patch = guardPresetPatch('normal', LOG);
  assert.equal(patch.automod.logChannelId, LOG);
  assert.equal(patch.automod.minAccountAgeDays, 1);
  assert.equal(guardPresetPatch('ไม่มีจริง'), null);
  assert.equal(guardPresetPatch('light', 'ไม่ใช่ไอดี').automod.logChannelId, undefined);
});

test('แผนตั้งค่าอัตโนมัติ: เซิร์ฟเปล่าเริ่มที่ยศ ตั้งครบแล้วไม่มีขั้นค้าง', () => {
  const empty = buildSetupPlan({}, {});
  assert.equal(empty.doneCount, 0);
  assert.equal(empty.nextStep.id, 'roles');
  assert.equal(empty.totalCount, empty.steps.length);

  const full = buildSetupPlan(fullSettings, fullExtras);
  assert.equal(full.doneCount, full.totalCount);
  assert.equal(full.nextStep, null);
  assert.deepEqual(full.waitingOwner, []);
});

test('วางแผงร้านแล้วแต่ยังไม่มีเบอร์ ขั้นตั้งค่านับครบ เบอร์แยกเป็นงานเจ้าของ', () => {
  const settings = { ...fullSettings, walletPhone: '' };
  const plan = buildSetupPlan(settings, fullExtras);
  const shopStep = plan.steps.find(s => s.id === 'shop_panel');
  // แผงวางแล้วขั้นนี้เสร็จเลย ไม่ค้างเป็นรอเจ้าของ ตัวเลขตรงสรุปตั้งค่า
  assert.equal(shopStep.state, 'done');
  assert.equal(plan.doneCount, plan.totalCount);
  assert.equal(plan.nextStep, null);
  assert.deepEqual(plan.waitingOwner, []);
  assert.deepEqual(plan.ownerTasks.map(t => t.id), ['wallet_phone']);
  assert.match(plan.ownerTasks[0].labelTh, /เบอร์รับเงิน/);

  // เบอร์ไม่หักคะแนนระบบ แผงหลักพร้อมใช้ครบ 8 จาก 8
  const st = deriveSystemStatuses(settings, fullExtras);
  assert.equal(st.shop.status, 'ready');
  assert.equal(countReady(st), CONTROL_SYSTEMS.length);

  const tasks = derivePendingTasks(settings, fullExtras);
  assert.equal(tasks.length, 1, 'เบอร์รับเงินเป็นงานเจ้าของอย่างเดียว ไม่นับขั้นระบบค้าง');
  assert.equal(tasks[0].id, 'owner:wallet_phone');
  assert.equal(tasks[0].waitingOwner, true);
  assert.match(tasks[0].labelTh, /เบอร์รับเงิน/);
  assert.ok(!tasks.some(task => task.id === 'setup:todo'));

  // บนแผงหลักเบอร์อยู่ใต้หัวข้อเจ้าของต้องทำ ไม่ใช่งานค้างวางแผงร้านค้า
  const payload = buildControlPanelPayload({
    ownerId: OWNER, settings, extras: fullExtras, isAdmin: true
  });
  const text = allText(payload);
  assert.match(text, /พร้อมใช้ 8\/8 ระบบ/);
  assert.match(text, /เจ้าของต้องทำ \(1\)/);
  assert.match(text, /กรอกเบอร์รับเงิน/);
  assert.ok(!text.includes('งานค้าง'), 'ระบบครบแล้วต้องไม่มีหัวข้องานค้าง');
  assert.ok(!text.includes('วางแผงร้านค้า'), 'แผงวางแล้วต้องไม่ค้างเป็นงานวางแผง');
  assert.equal(validatePayload(payload).ok, true, validatePayload(payload).errors.join(','));
});

test('ยศขาย 3 รายการ แผงวางแล้ว ยังไม่มีเบอร์ ร้านพร้อมใช้ครบ 8 ระบบ', () => {
  const settings = {
    ...fullSettings,
    walletPhone: '',
    roleShopItems: [
      { id: 'vip1', title: 'VIP', roleId: ROLE, price: 59 },
      { id: 'vip2', title: 'VIP Plus', roleId: STAFF, price: 99 },
      { id: 'vip3', title: 'VIP Max', roleId: CHAN, price: 149 }
    ]
  };
  const extras = { ...fullExtras, productCount: 3, roleShopItemCount: 3, blockedRoleShopItemCount: 0 };
  const st = deriveSystemStatuses(settings, extras);
  assert.equal(st.shop.status, 'ready');
  assert.match(st.shop.noteTh, /ซื้อด้วยยอดเงินในเซิร์ฟได้แล้ว/);
  assert.equal(countReady(st), CONTROL_SYSTEMS.length);
  const tasks = derivePendingTasks(settings, extras);
  assert.deepEqual(tasks.map(t => t.id), ['owner:wallet_phone']);
  const text = allText(buildControlPanelPayload({
    ownerId: OWNER, settings, extras, isAdmin: true
  }));
  assert.match(text, /พร้อมใช้ 8\/8 ระบบ/);
  assert.doesNotMatch(text, /ยังไม่มีสินค้าหรือยศที่เปิดขาย/);
});

test('ยศที่บันทึกไว้ขายไม่ได้สักรายการ ร้านบอกเหตุจริง ไม่บอกว่าไม่มีของขายเฉย ๆ', () => {
  const settings = {
    ...fullSettings,
    walletPhone: '',
    roleShopItems: [{ id: 'vip1', title: 'VIP', roleId: ROLE, price: 59 }]
  };
  const extras = { ...fullExtras, productCount: 0, roleShopItemCount: 0, blockedRoleShopItemCount: 1 };
  const st = deriveSystemStatuses(settings, extras);
  assert.equal(st.shop.status, 'needs_setup');
  assert.match(st.shop.noteTh, /รอเจ้าของแก้ \d+ ใบ/);
});

test('ปิดข้อความทักอัตโนมัติเองไม่ค้างเป็นขั้นตั้งค่า หลังตั้งค่าทั้งหมด', () => {
  const settings = { ...fullSettings, welcomeEnabled: false };
  const plan = buildSetupPlan(settings, fullExtras);
  assert.equal(plan.steps.find(step => step.id === 'welcome_on').state, 'done');
  assert.equal(plan.nextStep, null);
  assert.deepEqual(derivePendingTasks(settings, fullExtras), []);
});

test('แบบชุมชนตั้งค่าครบแล้ว แผงร้านและตั๋วที่ยังไม่ปลดล็อกไม่ค้างหนึ่งขั้น', () => {
  // ยังไม่มีของขายตั้งไว้ ร้านยังไม่ปลดล็อกจริง ขั้นวางแผงจึงข้ามได้
  // มีของขายเมื่อไรขั้นนี้ต้องค้างให้เห็น ดูเทสต์แบบชุมชนมีของขายจริงด้านล่าง
  const settings = {
    ...fullSettings,
    setupTemplateId: 'community',
    walletPhone: '',
    welcomeEnabled: false,
    roleShopItems: []
  };
  const extras = {
    ...fullExtras,
    productCount: 0,
    roleShopItemCount: 0,
    blockedRoleShopItemCount: 0,
    shopPanelPosted: false,
    ticketPanelPosted: false
  };
  const plan = buildSetupPlan(settings, extras);
  assert.equal(plan.steps.find(step => step.id === 'shop_panel').state, 'skipped');
  assert.equal(plan.steps.find(step => step.id === 'ticket_panel').state, 'skipped');
  assert.equal(plan.nextStep, null);
  assert.equal(plan.totalCount, plan.steps.length - 2);
  assert.equal(plan.doneCount, plan.totalCount, 'เบอร์รับเงินไม่ทำให้ขั้นตั้งค่าขาดหนึ่งขั้น');

  const tasks = derivePendingTasks(settings, extras);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].id, 'owner:wallet_phone');
  assert.equal(tasks[0].waitingOwner, true);
  assert.match(tasks[0].labelTh, /เบอร์รับเงิน/);
  assert.ok(!tasks.some(task => task.id === 'setup:todo' || task.id === 'system:ticket'));
});

test('ขั้นระบบค้างจริงบอกชื่อขั้น ไม่โชว์แค่ตัวเลขหนึ่งขั้น', () => {
  const settings = { ...fullSettings, walletPhone: '' };
  const extras = { ...fullExtras, shopPanelPosted: false };
  const plan = buildSetupPlan(settings, extras);
  assert.equal(plan.nextStep.id, 'shop_panel');
  const tasks = derivePendingTasks(settings, extras);
  const todo = tasks.find(task => task.id === 'setup:todo');
  assert.ok(todo);
  assert.match(todo.labelTh, /เหลือ 1 ขั้น: วางแผงร้านค้า/);
  assert.ok(!tasks.some(task => task.waitingOwner && /เบอร์รับเงิน/.test(task.labelTh)),
    'แผงร้านยังไม่วาง ไม่แยกเบอร์เป็นงานเจ้าของซ้ำก่อนขั้นระบบเสร็จ');
});

test('payload แผงส่งได้จริงทั้ง reply และ update บนข้อความ embed เดิม', () => {
  const payload = buildControlPanelPayload({ ownerId: OWNER, settings: fullSettings, extras: fullExtras, isAdmin: true });
  const reply = panelReplyPayload(payload);
  assert.equal(reply.flags & MESSAGE_FLAG_IS_COMPONENTS_V2, MESSAGE_FLAG_IS_COMPONENTS_V2);
  assert.equal(reply.flags & MESSAGE_FLAG_EPHEMERAL, MESSAGE_FLAG_EPHEMERAL);
  const update = panelUpdatePayload(payload);
  assert.equal(update.flags & MESSAGE_FLAG_IS_COMPONENTS_V2, MESSAGE_FLAG_IS_COMPONENTS_V2);
  assert.equal(update.flags & MESSAGE_FLAG_EPHEMERAL, 0);
  assert.equal(update.content, null);
  assert.deepEqual(update.embeds, []);
  assert.deepEqual(update.attachments, []);
});


function allNodes(payload, type) {
  const out = [];
  const walk = node => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.type === type) out.push(node);
    if (Array.isArray(node.components)) walk(node.components);
    if (node.accessory) walk(node.accessory);
  };
  walk(payload.components);
  return out;
}

test('แผงหลักมีแบนเนอร์ หัวข้อคู่รูป ปุ่มข้างคำอธิบาย เส้นคั่น และเมนูหมวดเดียว', () => {
  const payload = buildControlPanelPayload({
    guildName: 'ร้านตัวอย่าง', ownerId: OWNER,
    settings: fullSettings, extras: fullExtras, isAdmin: true,
    bannerUrl: 'https://example.com/brand/meovv-cover.gif',
    thumbnailUrl: 'https://example.com/brand/meovv-avatar.png'
  });
  assert.equal(validatePayload(payload).ok, true, validatePayload(payload).errors.join(','));
  assert.ok(countComponents(payload.components) <= MAX_COMPONENTS);
  const galleries = allNodes(payload, 12);
  assert.equal(galleries.length, 1);
  // ภาพใหญ่เป็นแบนเนอร์เมืองลอยฟ้า 1200×400 ไม่ใช่ GIF อิโมจิยักษ์เบลอ
  assert.match(galleries[0].items[0].media.url, /images\.pexels\.com/);
  assert.match(galleries[0].items[0].media.url, /w=1200&h=400/);
  assert.doesNotMatch(galleries[0].items[0].media.url, /notoemoji/);
  assert.equal(allNodes(payload, 11).length, 1); // รูปเล็กข้างหัวข้อ
  assert.match(allNodes(payload, 11)[0].media.url, /notoemoji/);
  assert.ok(allNodes(payload, 14).length >= 2); // เส้นคั่น
  // ทุกระบบเป็นแถวคำอธิบายคู่ปุ่มข้าง ๆ
  const sections = allNodes(payload, 9).filter(s => s.accessory?.type === 2);
  assert.equal(sections.length, CONTROL_SYSTEMS.length);
  assert.ok(sections.every(s => parseIntent(s.accessory.custom_id)?.kind === 'open'));
  // เมนูเลือกหมวดเดียว ตัวเลือกครบทุกหมวดที่เห็น
  const selects = allNodes(payload, 3);
  assert.equal(selects.length, 1);
  assert.deepEqual(selects[0].options.map(o => o.value), CONTROL_SYSTEMS.map(s => s.id));
  assert.deepEqual(parseIntent(selects[0].custom_id), { kind: 'pick', ownerId: OWNER });
  // ตั้งครบแล้วไม่มีงานค้างโผล่
  assert.ok(!allText(payload).includes('งานค้าง'));
});

test('งานค้างโผล่บนแผงหลักแอดมิน สมาชิกทั่วไปไม่เห็นงานฝั่งแอดมิน', () => {
  const extras = { pendingTasks: [{ id: 'tickets', labelTh: 'ตั๋วรอตอบ', count: 3, systemId: 'ticket' }] };
  const tasks = derivePendingTasks({}, extras);
  assert.ok(tasks.some(t => t.id === 'setup:todo'));
  assert.ok(tasks.some(t => t.labelTh === 'ตั๋วรอตอบ (3)'));

  const admin = buildControlPanelPayload({ ownerId: OWNER, settings: {}, extras, isAdmin: true });
  assert.match(allText(admin), /งานค้าง/);
  assert.match(allText(admin), /ตั๋วรอตอบ \(3\)/);
  assert.equal(validatePayload(admin).ok, true, validatePayload(admin).errors.join(','));

  const member = buildControlPanelPayload({ ownerId: OWNER, settings: {}, extras, isAdmin: false });
  assert.ok(!allText(member).includes('ตั๋วรอตอบ'));
  assert.equal(validatePayload(member).ok, true);
  // เมนูหมวดของสมาชิกไม่มีหมวดแอดมิน
  assert.deepEqual(allNodes(member, 3)[0].options.map(o => o.value), ['shop', 'ticket', 'cat', 'support', 'ai']);
});

test('รอเจ้าของกรอกเบอร์แยกหัวข้อเจ้าของต้องทำ ไม่ซ้ำกับสถานะร้าน', () => {
  const settings = { ...fullSettings, walletPhone: '' };
  const tasks = derivePendingTasks(settings, fullExtras);
  assert.ok(tasks.some(t => t.waitingOwner && /เบอร์รับเงิน/.test(t.labelTh)));
  assert.ok(!tasks.some(t => t.id === 'system:shop'));

  const text = allText(buildControlPanelPayload({
    ownerId: OWNER, settings, extras: fullExtras, isAdmin: true
  }));
  assert.match(text, /🙋 เจ้าของต้องทำ/);
  assert.ok(!text.includes('📋 งานค้าง'));
});

test('แผงร้านยังไม่วางหรือไม่มีของขาย ร้านยังโดนหักตามจริง เบอร์แยกหัวข้อ', () => {
  // มีเบอร์ครบแต่แผงยังไม่วาง คือขั้นระบบค้างจริง ต้องบอกวางแผงร้านค้า
  const noPanel = deriveSystemStatuses(fullSettings, { ...fullExtras, shopPanelPosted: false });
  assert.equal(noPanel.shop.status, 'needs_setup');
  assert.match(noPanel.shop.noteTh, /วางแผงร้าน/);
  assert.equal(countReady(noPanel), CONTROL_SYSTEMS.length - 1);

  // แผงวางแล้วแต่ไม่มีของขายและยังไม่มีเบอร์ งานระบบกับงานเจ้าของแยกกัน
  const settings = { ...fullSettings, walletPhone: '', roleShopItems: [] };
  const extras = { ...fullExtras, productCount: 0 };
  const st = deriveSystemStatuses(settings, extras);
  assert.equal(st.shop.status, 'needs_setup');
  assert.match(st.shop.noteTh, /ยังไม่มีสินค้า/);
  const tasks = derivePendingTasks(settings, extras);
  assert.ok(tasks.some(t => t.id === 'system:shop' && !t.waitingOwner));
  assert.ok(tasks.some(t => t.id === 'owner:wallet_phone' && t.waitingOwner));

  const text = allText(buildControlPanelPayload({
    ownerId: OWNER, settings, extras, isAdmin: true
  }));
  assert.match(text, /📋 งานค้าง/);
  assert.match(text, /🙋 เจ้าของต้องทำ/);
});

test('แผงย่อยปุ่มอยู่ข้างคำอธิบายทุกปุ่ม และคู่มือเริ่มต้นมีเมนูปลดล็อก', () => {
  const panel = buildSystemPanelPayload({
    systemId: 'settings', ownerId: OWNER, settings: fullSettings, extras: fullExtras,
    isAdmin: true, bannerUrl: 'https://example.com/cover.gif',
    thumbnailUrl: 'https://example.com/avatar.png'
  });
  assert.equal(validatePayload(panel).ok, true, validatePayload(panel).errors.join(','));
  const sections = allNodes(panel, 9).filter(s => s.accessory?.type === 2);
  assert.equal(sections.length, SYSTEM_ACTIONS.settings.length);
  assert.ok(sections.every(s => s.components[0].content.includes('\n')));

  const guide = buildStarterGuidePayload({
    guide: {
      templateId: 'community', titleTh: 'คู่มือเริ่มต้น — กลุ่มเพื่อน',
      lines: ['กดปุ่มยืนยันตัวตน'], ownerLinesTh: ['กดให้ยศทีมงานเอง']
    },
    interestPacks: [{ id: 'cards', labelTh: 'การ์ดลูมาดริฟต์', emoji: '🐾', descTh: 'ห้องเปิดซอง' }],
    bannerUrl: 'https://example.com/cover.gif'
  });
  assert.equal(validatePayload(guide).ok, true, validatePayload(guide).errors.join(','));
  assert.equal(guide.flags & MESSAGE_FLAG_EPHEMERAL, 0); // ข้อความถาวรในห้องทีมงาน
  const select = allNodes(guide, 3)[0];
  assert.equal(select.custom_id, 'cp_interest:community');
  assert.equal(select.options[0].value, 'cards');
});

test('สถานะร้าน/ตั๋วไม่เดาว่าพร้อมเมื่อเช็กแผงในห้องไม่ได้', () => {
  const st = deriveSystemStatuses(
    { walletPhone: '0961234567', ticketCategoryId: '111111111111111111', staffRoleId: '222222222222222222' },
    { productCount: 2 }
  );
  assert.equal(st.shop.status, 'unknown');
  assert.equal(st.ticket.status, 'unknown');
  const st2 = deriveSystemStatuses(
    { walletPhone: '0961234567', ticketCategoryId: '111111111111111111', staffRoleId: '222222222222222222' },
    { productCount: 2, shopPanelPosted: true, ticketPanelPosted: false }
  );
  assert.equal(st2.shop.status, 'ready');
  assert.equal(st2.ticket.status, 'needs_setup');
});

test('สถานะตั้งค่าโชว์แบบเซิร์ฟเวอร์ปัจจุบันและโหมดจำลองตามจริง', () => {
  const st = deriveSystemStatuses({ setupTemplateId: 'community', testMode: true }, {});
  assert.match(st.settings.noteTh, /แบบเซิร์ฟเวอร์ปัจจุบัน: ชุมชน/);
  assert.match(st.settings.noteTh, /โหมดจำลองเปิดอยู่/);
  const st2 = deriveSystemStatuses({}, {});
  assert.match(st2.settings.noteTh, /ยังไม่เคยตั้งค่าอัตโนมัติ/);
  assert.match(st2.settings.noteTh, /โหมดจำลองปิดอยู่/);
});


// ---------- ตอบรับทันที งานหนักเข้าคิว สถานะมีหลักฐาน ----------
test('ปุ่มแผงหลักทุกชนิดมีแผนตอบรับก่อนงานช้า modal ไม่ defer', async () => {
  const { panelAckPlan } = await import('./controlPanel.js');
  assert.equal(panelAckPlan({ kind: 'home' }).ack, 'deferUpdate');
  assert.equal(panelAckPlan({ kind: 'open', systemId: 'shop' }).ack, 'deferUpdate');
  assert.equal(panelAckPlan({ kind: 'setup' }).dedupe, true);
  assert.equal(panelAckPlan({ kind: 'act', systemId: 'shop', actionId: 'post_panel' }).ack, 'deferReply');
  assert.equal(panelAckPlan({ kind: 'act', systemId: 'ai', actionId: 'chat' }).ack, 'modal');
  assert.equal(panelAckPlan({ kind: 'act', systemId: 'guard', actionId: 'preset_normal' }).ack, 'deferUpdate');
  assert.equal(panelAckPlan({ kind: 'act', systemId: 'ai', actionId: 'quota' }).heavy, true);
});

test('กดแผงหลักงานช้า ตอบรับก่อนเสมอ กดซ้ำตั้งค่ารอผลเดิมไม่ทำซ้อน', async () => {
  const { runPanelIntent, createPanelJobQueue } = await import('./controlPanel.js');
  const queue = createPanelJobQueue();
  const order = [];
  let setupRuns = 0;
  const press = () => runPanelIntent({
    intent: { kind: 'setup' },
    guildId: 'guild1',
    queue,
    ack: async plan => { order.push('ack:' + plan.ack); },
    work: async () => {
      order.push('work-start');
      await new Promise(r => setTimeout(r, 20));
      setupRuns += 1;
      order.push('work-done');
      return 'done';
    }
  });
  const results = await Promise.all([press(), press(), press()]);
  assert.equal(setupRuns, 1);
  assert.ok(results.every(r => r.ok && r.result === 'done'));
  assert.equal(order[0], 'ack:deferUpdate');
  assert.ok(order.indexOf('ack:deferUpdate') < order.indexOf('work-start'));
});

test('ตอบรับไม่ทัน ไม่เริ่มงานหนักต่อ กันห้องและแผงซ้ำจากปุ่มหมดเวลา', async () => {
  const { runPanelIntent, createPanelJobQueue } = await import('./controlPanel.js');
  let worked = false;
  const result = await runPanelIntent({
    intent: { kind: 'setup' },
    guildId: 'guild1',
    queue: createPanelJobQueue(),
    ack: async () => { throw new Error('Unknown interaction'); },
    work: async () => { worked = true; }
  });
  assert.equal(result.ok, false);
  assert.equal(result.ackFailed, true);
  assert.equal(worked, false);
});

test('ตรวจสถานะหลายจุดพร้อมกัน จุดช้าเกินเวลาออกเป็นไม่ทราบ ไม่ค้างทั้งแผง', async () => {
  const { runPanelProbes } = await import('./controlPanel.js');
  const started = Date.now();
  const probes = await runPanelProbes({
    fast: async () => true,
    slow: () => new Promise(r => setTimeout(() => r(true), 200)),
    broken: async () => { throw new Error('พัง'); }
  }, { timeoutMs: 30 });
  assert.equal(probes.fast, true);
  assert.equal(probes.slow, undefined);
  assert.equal(probes.broken, undefined);
  assert.ok(Date.now() - started < 150);
});

test('สถานะร้าน/กัน raid ต้องมีหลักฐานตรวจจริงก่อนบอกพร้อมใช้', () => {
  const shopUnknown = deriveSystemStatuses(
    { walletPhone: '0812345678', roleShopItems: [] },
    { shopPanelPosted: true }
  );
  assert.equal(shopUnknown.shop.status, 'unknown');
  const guardUnknown = deriveSystemStatuses(fullSettings, { ...fullExtras, guardLogChannelReady: undefined });
  assert.equal(guardUnknown.guard.status, 'unknown');
  const guardBroken = deriveSystemStatuses(fullSettings, { ...fullExtras, guardLogChannelReady: false });
  assert.equal(guardBroken.guard.status, 'needs_setup');
});

// อาการจริง: ปุ่มแผงหลักชนิดเดียวกันใบที่สองมีเลขท้ายกันซ้ำ ตัวรับเดิม
// บังคับรหัสสี่ช่องเป๊ะ ปุ่มใบซ้ำเลยกดแล้วเงียบ
test('ปุ่มแผงหลักเลขท้ายกันซ้ำ อ่านเจตนาเดิมได้ทุกใบ', () => {
  const base = encodeCustomId('act', OWNER, 'support.faq');
  assert.deepEqual(parseIntent(`${base}:dup2`),
    { kind: 'act', ownerId: OWNER, systemId: 'support', actionId: 'faq' });
  assert.equal(isOwnerAction(`${base}:dup3`, OWNER), true);
  assert.equal(isOwnerAction(`${base}:dup3`, OTHER), false);
  // แผงที่สร้างจริงทุกใบรหัสไม่ซ้ำกันในข้อความเดียว
  for (const payload of [
    buildControlPanelPayload({ ownerId: OWNER, settings: fullSettings, extras: fullExtras, isAdmin: true }),
    buildSystemPanelPayload({ systemId: 'support', ownerId: OWNER, settings: fullSettings, extras: fullExtras, isAdmin: true }),
    buildSystemPanelPayload({ systemId: 'settings', ownerId: OWNER, settings: fullSettings, extras: fullExtras, isAdmin: true })
  ]) {
    assert.equal(validatePayload(payload).ok, true, validatePayload(payload).errors.join(','));
    const ids = allButtons(payload).map(b => b.custom_id).filter(Boolean);
    assert.equal(new Set(ids).size, ids.length);
  }
});

// อาการจริง: กดตั้งค่าทั้งหมดแล้วยังเหลือเจ็ดขั้น เพราะห้องระบบปิดสิทธิ์
// บอทไว้ ขั้นที่ติดสิทธิ์ต้องแยกออกมาพร้อมชื่อห้องและทางแก้
test('ขั้นติดสิทธิ์บอทแยกจากขั้นค้าง บอกห้องและทางแก้ชัด', () => {
  const blockedTh = 'ห้อง 🛡️・ยืนยันตัวตน บอทเห็นห้องหรืออ่านประวัติแชทไม่ได้ ขาดสิทธิ์เห็นห้อง / ส่งข้อความ / อ่านประวัติแชทในห้องนี้ เจ้าของให้สิทธิ์จัดการห้องกับยศบอท แล้วกดตั้งค่าทั้งหมดอีกครั้ง';
  const plan = buildSetupPlan(fullSettings, {
    ...fullExtras,
    verifyPanelPosted: undefined,
    setupBlocked: { verify_panel: blockedTh }
  });
  const step = plan.steps.find(s => s.id === 'verify_panel');
  assert.equal(step.state, 'blocked');
  assert.match(step.blockedTh, /ยืนยันตัวตน/);
  assert.match(step.blockedTh, /จัดการห้อง/);
  assert.equal(plan.nextStep, null, 'ขั้นติดสิทธิ์ไม่นับเป็นขั้นถัดไปที่กดแล้วจบ');
  assert.deepEqual(plan.blocked.map(s => s.id), ['verify_panel']);

  const tasks = derivePendingTasks(fullSettings, {
    ...fullExtras,
    verifyPanelPosted: undefined,
    setupBlocked: { verify_panel: blockedTh }
  });
  assert.ok(!tasks.some(t => t.id === 'setup:todo'), 'ไม่โชว์ตัวเลขขั้นค้างรวมอีก');
  const blockedTask = tasks.find(t => t.id === 'setup:blocked:verify_panel');
  assert.ok(blockedTask);
  assert.match(blockedTask.labelTh, /ยืนยันตัวตน/);
});

test('ปุ่มถามตอบและโควตา ตอบรับก่อนงานช้าเสมอ', async () => {
  const { panelAckPlan } = await import('./controlPanel.js');
  assert.equal(panelAckPlan({ kind: 'act', systemId: 'support', actionId: 'faq' }).ack, 'deferReply');
  assert.equal(panelAckPlan({ kind: 'act', systemId: 'ai', actionId: 'quota' }).ack, 'deferReply');
  assert.equal(panelAckPlan({ kind: 'act', systemId: 'guard', actionId: 'preset_normal' }).ack, 'deferUpdate');
});

// อาการจริง: กัน raid ไม่โชว์โหมดปัจจุบัน กดเปลี่ยนแล้วไม่รู้อยู่โหมดไหน
test('กัน raid โชว์โหมดปัจจุบันและติ๊กปุ่มที่ใช้อยู่ ค่าปรับเองโชว์กำหนดเอง', async () => {
  const { currentGuardPreset, isDiscordPanelImageUrl } = await import('./controlPanel.js');
  assert.equal(currentGuardPreset({}).id, 'off');
  assert.equal(currentGuardPreset(guardPresetPatch('light', LOG).automod).id, 'light');
  assert.equal(currentGuardPreset(guardPresetPatch('normal', LOG).automod).id, 'normal');
  assert.equal(currentGuardPreset(guardPresetPatch('strict', LOG).automod).id, 'strict');
  assert.equal(currentGuardPreset({ ...guardPresetPatch('normal', LOG).automod, minAccountAgeDays: 3 }).id, 'custom');
  const settings = { ...fullSettings, automod: guardPresetPatch('normal', LOG).automod };
  const payload = buildSystemPanelPayload({ systemId: 'guard', ownerId: OWNER, settings, isAdmin: true });
  const text = JSON.stringify(payload);
  assert.match(text, /โหมดปัจจุบัน: ปกติ/);
  assert.match(text, /ใช้อยู่/);
  assert.equal(deriveSystemStatuses(settings, { guardLogChannelReady: true }).guard.noteTh.includes('โหมดปัจจุบัน: ปกติ'), true);
  // รูปแผงต้องเป็นภาพจริงแจกฟรี ลิงก์รุ่นเก่าใช้ตรง ๆ ไม่ได้
  // ต้องผ่านตัวแปลงเป็นรูปแจกฟรีก่อน ตัวสร้างแผงแปลงให้เองทุกใบ
  assert.equal(isDiscordPanelImageUrl('https://meovvverse.ai.studio/brand/meovv-cover.gif'), false);
  assert.equal(isDiscordPanelImageUrl('https://meovvverse.ai.studio/banner/nebula.png?w=1200&h=400'), false);
  assert.equal(isDiscordPanelImageUrl('https://meovvverse.ai.studio/banner/paw.png?w=512&h=512'), false);
  assert.equal(isDiscordPanelImageUrl('https://meovvverse.ai.studio/cards/luma/back.svg'), false);
  assert.equal(isDiscordPanelImageUrl('https://example.asia-east1.run.app/brand/meovv-cover.gif'), false);
});

test('รูปหัวแผง/รูปย่อเป็นภาพแจกฟรีเสมอ ไม่มี SVG หรือโดเมนหลังบ้าน', () => {
  assert.match(
    normalizePanelImageUrl('https://meovvverse.ai.studio/banner/nebula.png?w=1200&h=400'),
    /^https:\/\/images\.pexels\.com\/.*w=1200&h=400/
  );
  assert.match(
    normalizePanelImageUrl('https://ais-dev-example.asia-east1.run.app/banner/nebula.png?w=1200&h=400'),
    /^https:\/\/images\.pexels\.com\//
  );
  assert.equal(
    normalizePanelImageUrl('https://ais-dev-example.asia-east1.run.app/uploads/welcome.png'),
    'https://meovvverse.ai.studio/uploads/welcome.png'
  );
  // แบรนด์ SVG ทุกชื่อแปลงเป็นรูปวาดสด
  assert.match(normalizePanelImageUrl('https://meovvverse.ai.studio/brand/รูปเก่า.svg'), /^https:\/\/images\.pexels\.com\//);
  assert.match(normalizePanelImageUrl('https://meovvverse.ai.studio/brand/meovv-avatar.svg'), /34216550/);
  // พาธชุดของร้านรุ่นเก่า แปลงเป็นรูปแจกฟรีใบเดียวกันทุกโดเมน
  assert.match(
    normalizePanelImageUrl('https://example.com/banner/cosmos.svg'),
    /^https:\/\/images\.pexels\.com\//
  );
  assert.equal(
    normalizePanelImageUrl('https://example.com/uploads/welcome.png'),
    'https://example.com/uploads/welcome.png'
  );
  // SVG นอกชุดพาธของร้านใช้ไม่ได้เลย
  assert.equal(normalizePanelImageUrl('https://example.com/art.svg'), '');
});

test('ยศขายได้จริงศูนย์ สินค้าเว็บแปดรายการกลบไม่ได้ ร้านยังไม่พร้อมตามจริง', () => {
  const st = deriveSystemStatuses(
    { ...fullSettings, roleShopItems: [] },
    { ...fullExtras, productCount: 8, roleShopItemCount: 0, blockedRoleShopItemCount: 0 });
  assert.equal(st.shop.status, 'needs_setup');
  assert.equal(countReady(st), 7);
  // รายการค้างราคาเป็นศูนย์ไม่นับเป็นของขาย แม้ผลตรวจค้างเป็นศูนย์
  const invalid = deriveSystemStatuses(
    { ...fullSettings, roleShopItems: [{ id: 'a', roleId: ROLE, title: 'สมาชิก', price: 0 }] },
    { ...fullExtras, productCount: 0, roleShopItemCount: 0, blockedRoleShopItemCount: 0 });
  assert.equal(invalid.shop.status, 'needs_setup');
  // ขั้นวางแผงร้านเสร็จจากแผงที่วางจริง ยศศูนย์โชว์เป็นงานระบบร้าน
  // แยกกัน ไม่ค้างเป็นขั้นตั้งค่าที่กดตั้งค่าทั้งหมดก็สร้างรายการเองไม่ได้
  const emptyPanel = buildSetupPlan(
    { ...fullSettings, roleShopItems: [] },
    { ...fullExtras, roleShopItemCount: 0, blockedRoleShopItemCount: 0 });
  assert.equal(emptyPanel.steps.find(s => s.id === 'shop_panel').state, 'done');
  assert.ok(derivePendingTasks(
    { ...fullSettings, roleShopItems: [] },
    { ...fullExtras, productCount: 0, roleShopItemCount: 0, blockedRoleShopItemCount: 0 })
    .some(t => t.id === 'system:shop'));
  const fullPanel = buildSetupPlan(fullSettings,
    { ...fullExtras, roleShopItemCount: 1, blockedRoleShopItemCount: 0 });
  assert.equal(fullPanel.steps.find(s => s.id === 'shop_panel').state, 'done');
  // เบอร์รับเงินยังเป็นงานเจ้าของ ไม่หักขั้นวางแผงร้าน
  const noPhone = buildSetupPlan(
    { ...fullSettings, walletPhone: '' },
    { ...fullExtras, roleShopItemCount: 1, blockedRoleShopItemCount: 0 });
  assert.equal(noPhone.steps.find(s => s.id === 'shop_panel').state, 'done');
  assert.deepEqual(noPhone.ownerTasks.map(t => t.id), ['wallet_phone']);
});

test('รายการชุดเดียวกับแผงจำลองนับ 3 แผงหลักเห็น 3 พร้อมใช้ 8/8 ไม่บอกไม่มีของขาย', () => {
  // รหัสยศติดเครื่องหมายแท็กมา แผงจำลองกับตัวรวมค่ากลางล้างเหลือ
  // ตัวเลขแล้วนับครบ 3 แผงหลักต้องตัดสินจากชุดเดียวกัน ไม่กรองทิ้งเอง
  const settings = {
    ...fullSettings,
    walletPhone: '',
    roleShopItems: [
      { id: 'a', title: 'สมาชิก', roleId: `<@&${ROLE}>`, price: 59 },
      { id: 'b', title: 'ลูกค้า', roleId: `<@&${STAFF}>`, price: 99 },
      { id: 'c', title: 'สมาชิกประจำ', roleId: `<@&${CHAN}>`, price: 149 }
    ]
  };
  const extras = {
    ...fullExtras, productCount: 0, roleShopItemCount: 0, blockedRoleShopItemCount: 0
  };
  const st = deriveSystemStatuses(settings, extras);
  assert.equal(st.shop.status, 'ready');
  assert.equal(countReady(st), 8);
  const text = allText(buildControlPanelPayload({
    ownerId: OWNER, settings, extras, isAdmin: true
  }));
  assert.match(text, /พร้อมใช้ 8\/8 ระบบ/);
  assert.doesNotMatch(text, /ยังไม่มีสินค้าหรือยศที่เปิดขาย/);
});

test('ผลตรวจยศนับไม่ครบชุดที่บันทึก แผงหลักไม่ตัดของขายที่เหลือทิ้ง', () => {
  const settings = {
    ...fullSettings,
    walletPhone: '',
    roleShopItems: [
      { id: 'a', title: 'สมาชิก', roleId: ROLE, price: 59 },
      { id: 'b', title: 'ลูกค้า', roleId: STAFF, price: 99 },
      { id: 'c', title: 'สมาชิกประจำ', roleId: CHAN, price: 149 }
    ]
  };
  // ผลตรวจบอกขายได้ 0 ถูกตัด 1 แต่ชุดที่บันทึกมี 3 ผลตรวจจึงไม่ครบชุด
  // รายการที่เหลืออีก 2 ยังเป็นของขาย ห้ามสรุปว่าไม่มีของขายทั้งร้าน
  const st = deriveSystemStatuses(settings, {
    ...fullExtras, productCount: 0, roleShopItemCount: 0, blockedRoleShopItemCount: 1
  });
  assert.equal(st.shop.status, 'ready');
  assert.equal(countReady(st), 8);
  // ถูกตัดครบทั้ง 3 รายการจริง ร้านยังไม่พร้อมและบอกเหตุตรง ๆ
  const blockedAll = deriveSystemStatuses(settings, {
    ...fullExtras, productCount: 0, roleShopItemCount: 0, blockedRoleShopItemCount: 3
  });
  assert.equal(blockedAll.shop.status, 'needs_setup');
  assert.match(blockedAll.shop.noteTh, /รอเจ้าของแก้ \d+ ใบ/);
  assert.equal(countReady(blockedAll), 7);
});

test('คู่มือห้องทีมงานมีปุ่มแผงหลักตามที่คู่มือบอก และหัวข้อไม่ตัดกลางประโยค', async () => {
  const { buildStarterGuide } = await import('./autoSetup.js');
  const longName = 'เซิร์ฟเวอร์ของเพื่อน ๆ ที่รักการ์ดและร้านค้าไทยแลนด์แดนสยามเมืองยิ้ม 🎉🎉🎉 ยาวมาก ๆ เกินงบหัวข้อแน่นอน';
  for (const templateId of ['shop', 'community', 'game']) {
    const guide = buildStarterGuide(templateId, { guildName: longName });
    assert.match(guide.titleTh, /\)$/, `หัวข้อแบบ ${templateId} ต้องจบวงเล็บครบ`);
    assert.ok(guide.titleTh.length <= 82, guide.titleTh);
    const payload = buildStarterGuidePayload({
      guide,
      interestPacks: [],
      bannerUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4a1/512.gif',
      thumbnailUrl: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f431/512.gif'
    });
    const text = JSON.stringify(payload);
    assert.match(text, /meovv_panel_main/);
    assert.match(text, /เปิดแผงหลัก/);
    assert.match(text, /CC BY 4\.0/);
    assert.ok(text.includes(guide.titleTh), 'หัวข้อในแผงต้องครบ ไม่ถูกตัดซ้ำ');
  }
});

test('ตรวจยศกับ Discord ไม่ได้ชั่วคราว แผงหลักบอกยังตรวจไม่ได้ ไม่บอกไม่มีของขาย', () => {
  const settings = {
    ...fullSettings,
    roleShopItems: [
      { id: 'a', title: 'สมาชิก', roleId: ROLE, price: 59 },
      { id: 'b', title: 'ลูกค้า', roleId: STAFF, price: 99 },
      { id: 'c', title: 'สมาชิกประจำ', roleId: CHAN, price: 149 }
    ]
  };
  const st = deriveSystemStatuses(settings, {
    ...fullExtras, productCount: 0, roleShopItemCount: 0,
    blockedRoleShopItemCount: 0, unknownRoleShopItemCount: 3
  });
  assert.equal(st.shop.status, 'unknown');
  assert.match(st.shop.noteTh, /ยังตรวจกับ Discord ไม่ได้/);
  assert.doesNotMatch(st.shop.noteTh, /ยังไม่มีสินค้าหรือยศ/);
});

test('แผงหลักและแผงย่อยภาพใหญ่เป็นแบนเนอร์ รูปย่อขยับ มีเครดิตในแผงเดียวกัน', () => {
  // ผู้เรียกเก่าส่ง GIF อิโมจิมาเป็นภาพใหญ่ ต้องถูกสลับเป็นแบนเนอร์
  // เมืองลอยฟ้า อิโมจิเหลือเฉพาะรูปย่อเล็กพร้อมเครดิต CC BY 4.0
  const bannerUrl = 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4c8/512.gif';
  const thumbnailUrl = 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f431/512.gif';
  const main = buildControlPanelPayload({
    guildName: 'กลุ่มเพื่อน', ownerId: '123456789012345678',
    isAdmin: true, bannerUrl, thumbnailUrl,
  });
  const mainGallery = allNodes(main, 12)[0].items[0].media.url;
  assert.doesNotMatch(mainGallery, /notoemoji/);
  assert.match(mainGallery, /w=1200&h=400/);
  assert.match(allNodes(main, 11)[0].media.url, /1f431\/512\.gif$/);
  assert.match(JSON.stringify(main), /Noto Animated Emoji.*CC BY 4\.0/);
  assert.equal(validatePayload(main).ok, true, validatePayload(main).errors.join(','));
  const system = buildSystemPanelPayload({
    systemId: 'shop', ownerId: '123456789012345678',
    isAdmin: true, bannerUrl, thumbnailUrl,
  });
  assert.doesNotMatch(allNodes(system, 12)[0].items[0].media.url, /notoemoji/);
  assert.match(JSON.stringify(system), /Noto Animated Emoji.*CC BY 4\.0/);
  assert.equal(validatePayload(system).ok, true, validatePayload(system).errors.join(','));
});

test('กู้ยศขายครบ 3 ใบ แผงวางแล้ว ไม่มีเบอร์รับเงิน แผงหลักพร้อมใช้ 8/8', () => {
  const settings = {
    ...fullSettings, walletPhone: '',
    roleShopItems: [
      { id: 'a', title: 'ทีมดูแลชุมชน', roleId: ROLE, price: 59 },
      { id: 'b', title: 'นักสะสม', roleId: STAFF, price: 99 },
      { id: 'c', title: 'สมาชิกประจำ', roleId: CHAN, price: 149 }
    ]
  };
  const st = deriveSystemStatuses(settings, {
    ...fullExtras, productCount: 3, roleShopItemCount: 3,
    blockedRoleShopItemCount: 0, shopPanelPosted: true
  });
  assert.equal(st.shop.status, 'ready');
  assert.match(st.shop.noteTh, /เบอร์รับเงิน/);
  assert.equal(countReady(st), 8);
});

test('แบบชุมชนมีของขายจริงแต่แผงร้านยังไม่วาง ขั้นวางแผงร้านไม่ถูกข้าม วางแล้วครบ 8/8', () => {
  const settings = {
    ...fullSettings, setupTemplateId: 'community', walletPhone: '',
    roleShopItems: [
      { id: 'a', title: 'ทีมดูแลชุมชน', roleId: ROLE, price: 59 },
      { id: 'b', title: 'นักสะสม', roleId: STAFF, price: 99 },
      { id: 'c', title: 'สมาชิกประจำ', roleId: CHAN, price: 149 }
    ]
  };
  const extras = {
    ...fullExtras, productCount: 3, roleShopItemCount: 3,
    blockedRoleShopItemCount: 0, shopPanelPosted: false
  };
  const st = deriveSystemStatuses(settings, extras);
  assert.equal(st.shop.status, 'needs_setup');
  assert.equal(countReady(st), 7);
  // มีของขายตั้งไว้แล้ว ร้านไม่ใช่หมวดที่ยังไม่ปลดล็อกอีก
  // แผนตั้งค่าต้องบอกขั้นวางแผงร้านค้าง กดตั้งค่าทั้งหมดจะได้วางให้จบ
  const plan = buildSetupPlan(settings, extras);
  assert.equal(plan.steps.find(step => step.id === 'shop_panel').state, 'todo');
  assert.equal(plan.nextStep.id, 'shop_panel');
  const tasks = derivePendingTasks(settings, extras);
  assert.ok(tasks.some(task => task.id === 'setup:todo' && /วางแผงร้านค้า/.test(task.labelTh)));
  // แผงวางแล้วและของขายจริงครบ เบอร์รับเงินเป็นงานเจ้าของ ไม่หักคะแนน
  const doneExtras = { ...extras, shopPanelPosted: true };
  assert.equal(deriveSystemStatuses(settings, doneExtras).shop.status, 'ready');
  assert.equal(countReady(deriveSystemStatuses(settings, doneExtras)), 8);
  assert.equal(buildSetupPlan(settings, doneExtras)
    .steps.find(step => step.id === 'shop_panel').state, 'done');
});

test('แบบชุมชนยังไม่มีของขายและยังไม่ปลดล็อกร้าน ขั้นวางแผงร้านข้ามตามเดิม', () => {
  const settings = {
    ...fullSettings, setupTemplateId: 'community', walletPhone: '',
    roleShopItems: []
  };
  const extras = {
    ...fullExtras, productCount: 0, roleShopItemCount: 0,
    blockedRoleShopItemCount: 0, shopPanelPosted: false
  };
  const plan = buildSetupPlan(settings, extras);
  assert.equal(plan.steps.find(step => step.id === 'shop_panel').state, 'skipped');
});

test('แผงตั๋ววางแล้วนับพร้อมใช้ แม้รหัสหมวดกับยศทีมงานหายจากค่าที่อ่านได้', () => {
  // แผงเปิดตั๋วที่วางอยู่กดเปิดห้องได้จริง หมวดเป็นแค่ที่จัดห้อง
  // ยศทีมงานตัวเปิดห้องหาเองจากชื่อยศระบบได้ ค่าที่อ่านมารอบนี้
  // ขาดรหัสสองตัวนี้ห้ามทำให้แผงหลักถอยจากพร้อมใช้ครบแปดเหลือเจ็ด
  const settings = { ...fullSettings, ticketCategoryId: '', staffRoleId: '' };
  const st = deriveSystemStatuses(settings, fullExtras);
  assert.equal(st.ticket.status, 'ready');
  assert.equal(countReady(st), CONTROL_SYSTEMS.length);
  // ยังไม่ได้วางแผงและไม่มีรหัสเลย ยังรอตั้งค่าตามจริง
  const noPanel = deriveSystemStatuses(settings, { ...fullExtras, ticketPanelPosted: false });
  assert.equal(noPanel.ticket.status, 'needs_setup');
  // หมวดหรือยศที่ตั้งไว้ถูกลบจริง ต้องบอกให้ซ่อม ไม่นับพร้อมจากแผงอย่างเดียว
  const deleted = deriveSystemStatuses(fullSettings, { ...fullExtras, ticketCategoryExists: false });
  assert.equal(deleted.ticket.status, 'needs_setup');
});
