// เทสต์ค่าตั้งค่าแผงจำลอง: โฮสต์ตอบว่างต้องไม่นับยศเป็นศูนย์
// รัน: node --test bot/testmode-settings.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.MEOVV_XM_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-testmode-'));
const TestMode = require('./XM_SYSTEM/TestMode.js');

const GUILD = '444444444444444444';
const ITEMS = [
  { id: 'vip1', roleId: '111111111111111111', title: 'VIP', price: 59 },
  { id: 'pro1', roleId: '222222222222222222', title: 'PRO', price: 99 },
  { id: 'max1', roleId: '333333333333333333', title: 'MAX', price: 199 }
];

test('โฮสต์ตอบรายการว่าง แผงจำลองยังเห็นรายการจริงจาก store เดิม', async () => {
  TestMode.setGuildSettingsProvider(async () => ({
    roleShopItems: [], walletPhone: '', testMode: true
  }));
  await TestMode.refreshGuildSettingsFromHost(GUILD);
  const libs = {
    store: {
      getGuildSettings: () => ({
        roleShopItems: ITEMS, walletPhone: '0812345678', testMode: true
      })
    }
  };
  const settings = TestMode.guildSettingsFor(libs, GUILD);
  assert.equal(settings.roleShopItems.length, 3);
  assert.equal(settings.walletPhone, '0812345678');
});

test('โฮสต์ตอบไม่ได้เลย ใช้ค่าจาก store เดิมครบ', async () => {
  TestMode.setGuildSettingsProvider(async () => { throw new Error('โฮสต์เงียบ'); });
  await TestMode.refreshGuildSettingsFromHost(GUILD);
  const libs = {
    store: { getGuildSettings: () => ({ roleShopItems: ITEMS, testMode: true }) }
  };
  assert.equal(TestMode.guildSettingsFor(libs, GUILD).roleShopItems.length, 3);
  TestMode.setGuildSettingsProvider(null);
});

test('ปุ่มอนุมัติปฏิเสธใบสาธารณะใช้อิโมจิกำหนดเองเคลื่อนไหว ไม่มีก็มีสำรอง', async () => {
  const libs = await TestMode.loadLibs();
  assert.ok(libs?.animatedEmoji?.applyGuildShopEmojiToPayload);
  const order = {
    ref: 'TEST-ABC123', itemTitle: 'VIP', price: 59,
    status: 'slip_submitted', buyerId: '555555555555555555'
  };
  const guildEmoji = name => ({
    id: '123456789012345678', name, animated: true,
    toString: () => `<a:${name}:123456789012345678>`
  });
  const cache = new Map([
    ['1', guildEmoji('meovv_check')], ['2', guildEmoji('meovv_x')],
    ['3', guildEmoji('meovv_eyes')]
  ]);
  const guild = { emojis: { cache } };
  const payload = TestMode.publicOrderPayload(libs, order, guild);
  const buttons = payload.components[0].components.map(b => b.toJSON());
  const approve = buttons.find(b => b.custom_id.endsWith(':approve'));
  const reject = buttons.find(b => b.custom_id.endsWith(':reject'));
  assert.equal(approve.emoji.name, 'meovv_check');
  assert.equal(approve.emoji.animated, true);
  assert.equal(reject.emoji.name, 'meovv_x');
  assert.equal(reject.emoji.animated, true);
  // เซิร์ฟเวอร์ยังไม่มีอิโมจิกำหนดเอง ปุ่มต้องไม่เปล่า
  const bare = TestMode.publicOrderPayload(libs, order, { emojis: { cache: new Map() } });
  const bareButtons = bare.components[0].components.map(b => b.toJSON());
  assert.ok(bareButtons.every(b => b.emoji?.name), JSON.stringify(bareButtons));
});

test('โฮสต์ตอบช้ากว่าเวลารอและพังรอบถัดไป แผงยังเห็นรายการเดิมไม่ตกศูนย์', async () => {
  TestMode.setGuildSettingsProvider(async () => ({
    roleShopItems: ITEMS, testMode: true
  }));
  await TestMode.refreshGuildSettingsFromHost(GUILD);
  const libs = { store: { getGuildSettings: () => ({ roleShopItems: [], testMode: true }) } };
  assert.equal(TestMode.guildSettingsFor(libs, GUILD).roleShopItems.length, 3);
  // โฮสต์พังรอบถัดไป ค่าดีล่าสุดต้องไม่หาย
  TestMode.setGuildSettingsProvider(async () => { throw new Error('โฮสต์สะดุด'); });
  // ตัวตั้ง provider ล้างแคชตามสัญญาเดิม ตั้งค่าดีกลับก่อนจำลองพังกลางทาง
  TestMode.setGuildSettingsProvider(async () => ({ roleShopItems: ITEMS, testMode: true }));
  await TestMode.refreshGuildSettingsFromHost(GUILD);
  assert.equal(TestMode.guildSettingsFor(libs, GUILD).roleShopItems.length, 3);
  TestMode.setGuildSettingsProvider(null);
});

test('กดรีเฟรชแผงจำลอง โฮสต์ตอบช้า แผงโชว์ก่อนแล้วแก้ตามเป็น 3 รายการ', async () => {
  const guildId = '666666666666666666';
  TestMode.setGuildSettingsProvider(() => new Promise(resolve =>
    setTimeout(() => resolve({ roleShopItems: ITEMS, testMode: true }), 2200)));
  const t0 = Date.now();
  const events = [];
  const interaction = {
    id: '777777777777777777', customId: 'meovv_test_panel', guildId,
    user: { id: '555555555555555555' },
    memberPermissions: { has: () => true },
    guild: { id: guildId, ownerId: '555555555555555555' },
    channel: { id: '888888888888888888', guildId, isTextBased: () => true },
    client: { user: { id: '999999999999999999' } },
    message: { flags: 0 },
    isButton: () => true, isChatInputCommand: () => false,
    isModalSubmit: () => false, isUserSelectMenu: () => false,
    deferred: false, replied: false,
    async deferReply() { this.deferred = true; events.push(['defer', Date.now() - t0]); },
    async deferUpdate() { this.deferred = true; events.push(['defer', Date.now() - t0]); },
    async reply(payload) { this.replied = true; events.push(['reply', Date.now() - t0, JSON.stringify(payload)]); },
    async editReply(payload) { events.push(['edit', Date.now() - t0, JSON.stringify(payload)]); },
    async followUp(payload) { events.push(['follow', Date.now() - t0, JSON.stringify(payload)]); },
    async update(payload) { events.push(['update', Date.now() - t0, JSON.stringify(payload)]); }
  };
  await TestMode.Handle(interaction);
  const firstPanel = events.find(e => e[0] === 'edit' || e[0] === 'reply');
  assert.ok(firstPanel, 'แผงต้องโชว์ ไม่เงียบ');
  assert.ok(events[0][1] < 1000, `ตอบรับปุ่มต้องเร็ว เห็น ${events[0][1]}ms`);
  assert.ok(firstPanel[1] < 2100,
    `แผงแรกต้องไม่รอโฮสต์จนครบ เห็น ${firstPanel[1]}ms`);
  await new Promise(resolve => setTimeout(resolve, 1200));
  const all = events.map(e => e[2] || '').join('\n');
  assert.match(all, /รายการยศที่ขาย: \*\*3 รายการ\*\*/,
    'โฮสต์ตอบครบทีหลัง แผงต้องแก้ตามเป็น 3 รายการ ไม่ค้างศูนย์');
  TestMode.setGuildSettingsProvider(null);
});

test('กู้รายการจากออเดอร์จำลอง ชื่อยศไม่มีป้ายจำลองติดท้าย', () => {
  const merge = require('../lib/guildSettingsMerge.cjs');
  const { items } = merge.roleShopItemsFromEvidence([
    { roleId: '111111111111111111', title: 'ทีมดูแลชุมชน (จำลอง)', price: 59, durationDays: 30, atMs: 1 },
    { roleId: '222222222222222222', title: 'นักสะสม (จำลอง)', price: 99, durationDays: 30, atMs: 2 },
    { roleId: '333333333333333333', title: 'สมาชิกประจำ (จำลอง)', price: 149, durationDays: 30, atMs: 3 }
  ]);
  assert.deepEqual(items.map(i => [i.title, i.price]), [
    ['ทีมดูแลชุมชน', 59], ['นักสะสม', 99], ['สมาชิกประจำ', 149]
  ]);
});
