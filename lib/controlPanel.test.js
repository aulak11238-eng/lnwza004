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
  buildSetupPlan,
  buildSystemPanelPayload,
  countComponents,
  countReady,
  deriveSystemStatuses,
  encodeCustomId,
  guardPresetPatch,
  isOwnerAction,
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
  ticketPanelPosted: true, controlPanelPosted: true, productCount: 3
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

test('เซิร์ฟเวอร์เปล่า: การ์ดลูมาดริฟต์/ซัพพอร์ต/AI ใช้ได้เลย ที่เหลือบอกว่าขาดอะไร', () => {
  const st = deriveSystemStatuses({}, {});
  assert.equal(st.cat.status, 'ready');
  assert.equal(st.support.status, 'ready');
  assert.equal(st.ai.status, 'ready');
  assert.equal(st.shop.status, 'needs_setup');
  assert.match(st.shop.noteTh, /เบอร์รับเงิน/);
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

test('มีเบอร์แต่ไม่มีของขาย ร้านยังไม่พร้อม และไม่เดาว่าแผงวางแล้ว', () => {
  const st = deriveSystemStatuses(
    { walletPhone: '0812345678', roleShopItems: [], autoRoleId: ROLE },
    { productCount: 0 }
  );
  assert.equal(st.shop.status, 'needs_setup');
  assert.match(st.shop.noteTh, /ยังไม่มีสินค้า/);
  assert.equal(st.verify.status, 'unknown');
});

test('เบอร์รับเงินตัวอย่าง 0800000000 ไม่นับว่าตั้งแล้ว', () => {
  const st = deriveSystemStatuses({ walletPhone: '0800000000' }, { productCount: 5 });
  assert.equal(st.shop.status, 'needs_setup');
});

test('แผงหลักแอดมินเห็นปุ่มครบทุกระบบ payload ผ่านกฎ V2 และเป็น ephemeral', () => {
  const payload = buildControlPanelPayload({
    guildName: 'ร้านทดสอบ @everyone', ownerId: OWNER,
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

test('แผงหลักสมาชิกทั่วไปไม่เห็นปุ่มฝั่งแอดมิน แต่เห็นสถานะครบ', () => {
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
  for (const sys of CONTROL_SYSTEMS) assert.ok(text.includes(sys.label), sys.id);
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

test('วางแผงร้านแล้วแต่ยังไม่มีเบอร์ แผนบอกว่ารอเจ้าของกรอกเบอร์', () => {
  const plan = buildSetupPlan(
    { ...fullSettings, walletPhone: '' },
    fullExtras
  );
  const shopStep = plan.steps.find(s => s.id === 'shop_panel');
  assert.equal(shopStep.state, 'waiting_owner');
  assert.deepEqual(plan.waitingOwner.map(s => s.id), ['shop_panel']);
  assert.match(shopStep.ownerActionTh, /เบอร์รับเงิน/);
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
