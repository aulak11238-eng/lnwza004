// เทสต์ต้นเหตุแผงหลัก/แผงจำลองเห็นยศศูนย์สวนแผงขายยศ
// ค่าว่างจากโฮสต์ทับรายการจริง ฐานว่างแต่แผงเดิมยังวางอยู่
// และเจ้าของลบหมดเองต้องไม่ฟื้นกลับมา
// รัน: node --test lib/guildSettingsMerge.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mergePkg from './guildSettingsMerge.cjs';
import instancePkg from './botInstance.cjs';
import { createStoreManager } from './store.js';
import { buildControlPanelPayload } from './controlPanel.js';

const { mergeGuildSettings, parseRoleShopPanelMessage, canRecoverFromPanel } = mergePkg;
const { botIdentityText, readAppVersion } = instancePkg;

const ITEMS = [
  { id: 'vip1', roleId: '111111111111111111', title: 'VIP', price: 59, description: '', durationDays: 30 },
  { id: 'pro1', roleId: '222222222222222222', title: 'PRO', price: 99, description: 'คุ้มสุด', durationDays: 0 },
  { id: 'max1', roleId: '333333333333333333', title: 'MAX', price: 199, description: '', durationDays: 365 }
];

test('โฮสต์ตอบรายการว่าง ไม่ทับรายการจริงในสำเนา', () => {
  const merged = mergeGuildSettings(
    { roleShopItems: [], walletPhone: '', testMode: true },
    { roleShopItems: ITEMS, walletPhone: '0812345678', testMode: false });
  assert.equal(merged.roleShopItems.length, 3);
  assert.equal(merged.walletPhone, '0812345678');
  // ช่องอื่นโฮสต์ชนะตามเดิม โหมดจำลองไม่สวนกัน
  assert.equal(merged.testMode, true);
});

test('เจ้าของลบหมดเอง สำเนาเก่าที่มีรายการห้ามฟื้นกลับ', () => {
  const merged = mergeGuildSettings(
    { roleShopItems: [], roleShopClearedAt: '2026-12-22T10:00:00.000Z' },
    { roleShopItems: ITEMS });
  assert.equal(merged.roleShopItems.length, 0);
  assert.ok(merged.roleShopClearedAt);
});

test('โฮสต์มีรายการใหม่ ชนะสำเนาเก่า ไม่ฟื้นรายการที่ลบไปแล้ว', () => {
  const merged = mergeGuildSettings(
    { roleShopItems: [ITEMS[0]] },
    { roleShopItems: ITEMS });
  assert.deepEqual(merged.roleShopItems.map(i => i.id), ['vip1']);
});

test('อ่านรายการยศจากแผงปุ่มแบบใหม่ที่วางอยู่ ครบชื่อ ราคา อายุ และรหัสเมนูเดิม', () => {
  const message = {
    components: [{
      type: 17,
      components: [
        { type: 10, content: '## 👑 ร้านค้ายศอัตโนมัติ' },
        {
          type: 10,
          content: [
            '**1. VIP** — <@&111111111111111111>\n　`฿59` · อายุ 30 วัน',
            '**2. PRO** — <@&222222222222222222>\n　`฿99` · ถาวร\n　↳ คุ้มสุด',
            '**3. MAX** — <@&333333333333333333>\n　`฿199` · อายุ 365 วัน'
          ].join('\n')
        },
        {
          type: 1,
          components: [{
            type: 3,
            custom_id: 'meovv_roleshop_pick',
            options: [
              { label: 'VIP (59฿)', value: 'vip1' },
              { label: 'PRO (99฿)', value: 'pro1' },
              { label: 'MAX (199฿)', value: 'max1' }
            ]
          }]
        }
      ]
    }]
  };
  const items = parseRoleShopPanelMessage(message);
  assert.equal(items.length, 3);
  assert.deepEqual(items.map(i => i.id), ['vip1', 'pro1', 'max1']);
  assert.deepEqual(items.map(i => i.price), [59, 99, 199]);
  assert.deepEqual(items.map(i => i.durationDays), [30, 0, 365]);
  assert.equal(items[1].description, 'คุ้มสุด');
});

test('อ่านรายการจากแผง embed เดิมได้เหมือนกัน', () => {
  const message = {
    embeds: [{
      description: '**1. VIP** — <@&111111111111111111>\n　`฿59` · อายุ 30 วัน'
    }],
    components: []
  };
  const items = parseRoleShopPanelMessage(message);
  assert.equal(items.length, 1);
  assert.equal(items[0].roleId, '111111111111111111');
});

test('เจ้าของลบหมดเองหลังวางแผง ไม่กู้รายการจากแผงเก่ากลับมา', () => {
  const cleared = { roleShopItems: [], roleShopClearedAt: '2026-12-22T10:00:00.000Z' };
  const panelBefore = Date.parse('2026-12-22T09:00:00.000Z');
  const panelAfter = Date.parse('2026-12-22T11:00:00.000Z');
  assert.equal(canRecoverFromPanel(cleared, panelBefore), false);
  assert.equal(canRecoverFromPanel(cleared, panelAfter), true);
  assert.equal(canRecoverFromPanel({ roleShopItems: [] }, panelBefore), true);
  assert.equal(canRecoverFromPanel({ roleShopItems: ITEMS }, panelAfter), false);
});

test('ฐานว่างแต่สำเนามีรายการ เว็บอ่านเห็นครบ และลบเองแล้วสำเนาเก่าไม่เติมกลับ', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-merge-'));
  const botDir = path.join(root, 'bot');
  const dataDir = path.join(botDir, 'XM_DATA');
  fs.mkdirSync(dataDir, { recursive: true });
  const guildId = '444444444444444444';
  fs.writeFileSync(path.join(dataDir, 'guild_settings.json'), JSON.stringify({
    [guildId]: { roleShopItems: ITEMS, testMode: true }
  }));
  const store = createStoreManager(root, botDir, { dataDir });
  assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 3);
  // เจ้าของลบหมดเอง เครื่องหมายลบต้องติดไปกับค่าที่อ่านได้
  const cleared = store.saveGuildSettings(guildId, {
    roleShopItems: [], clearRoleShopItems: true,
    clearRoleShopItemIds: ITEMS.map(i => i.id)
  });
  assert.equal(cleared.roleShopItems.length, 0);
  assert.ok(cleared.roleShopClearedAt);
  assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 0);
  assert.ok(store.getGuildSettings(guildId).roleShopClearedAt);
  // เพิ่มรายการกลับ เครื่องหมายลบหมดความหมาย
  const back = store.saveGuildSettings(guildId, { roleShopItems: [ITEMS[0]] });
  assert.equal(back.roleShopClearedAt, '');
});

test('แผงหลักโชว์เลขรุ่นและรหัสเครื่องของบอทตัวที่ตอบ', () => {
  const payload = buildControlPanelPayload({
    guildName: 'ร้านตัวอย่าง',
    ownerId: '555555555555555555',
    settings: { roleShopItems: ITEMS },
    extras: {
      roleShopItemCount: 3, productCount: 3, shopPanelPosted: true,
      botVersion: '2.51.0', botInstanceId: 'a1b2c3d4'
    },
    isAdmin: true
  });
  const text = JSON.stringify(payload);
  assert.match(text, /บอทตัวที่ตอบ: รุ่น 2\.51\.0 · เครื่อง a1b2c3d4/);
  assert.equal(botIdentityText({ version: '2.51.0', instanceId: 'a1b2c3d4' }),
    'รุ่น 2.51.0 · เครื่อง a1b2c3d4');
  assert.match(readAppVersion(path.join(import.meta.dirname, '..')), /^\d+\.\d+\.\d+$/);
});

// ---------- อาการจริงรุ่น 2.51.0: ยศขาย 3 รายการหายเหลือ 0 ----------
// สมาชิก 59 / ลูกค้า 99 / สมาชิกประจำ 149 แผงจำลองกับแผงขายยศ
// เห็นศูนย์ตรงกัน แผงหลักค้าง 7/8 ทั้งที่เว็บมีสินค้า 8 รายการ
const LIVE_ITEMS = [
  { id: 'member59', roleId: '555555555555555555', title: 'สมาชิก', price: 59, description: '', durationDays: 0 },
  { id: 'customer99', roleId: '666666666666666666', title: 'ลูกค้า', price: 99, description: '', durationDays: 0 },
  { id: 'regular149', roleId: '777777777777777777', title: 'สมาชิกประจำ', price: 149, description: '', durationDays: 0 }
];

function tempStore() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-roleshop-'));
  const botDir = path.join(root, 'bot');
  const dataDir = path.join(botDir, 'XM_DATA');
  fs.mkdirSync(dataDir, { recursive: true });
  return { root, botDir, dataDir, store: createStoreManager(root, botDir, { dataDir }) };
}

function mirrorItems(dataDir, guildId) {
  const map = JSON.parse(fs.readFileSync(path.join(dataDir, 'guild_settings.json'), 'utf8'));
  return map[guildId]?.roleShopItems || [];
}

test('มี 3 รายการแล้ว ทุกทางที่ส่งค่าว่างมา รายการต้องไม่หายทั้งฐานและสำเนา', () => {
  const { root, dataDir, store } = tempStore();
  const guildId = '444444444444444444';
  try {
    store.saveGuildSettings(guildId, { roleShopItems: LIVE_ITEMS });
    assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 3);

    // เว็บส่งรายการว่างเฉย ๆ
    assert.equal(store.saveGuildSettings(guildId,
      { roleShopItems: [] }).roleShopItems.length, 3);
    // เว็บส่งว่างพร้อมธงล้าง แต่จอไม่ได้เห็นชุดเดิม (ไม่มีหลักฐาน)
    assert.equal(store.saveGuildSettings(guildId,
      { roleShopItems: [], clearRoleShopItems: true }).roleShopItems.length, 3);
    // ธงล้างพร้อมรหัสของเซิร์ฟอื่น/ชุดเก่า
    assert.equal(store.saveGuildSettings(guildId, {
      roleShopItems: [], clearRoleShopItems: true,
      clearRoleShopItemIds: ['ของเซิร์ฟอื่น']
    }).roleShopItems.length, 3);
    // ธงล้างพร้อมเวลาเก่าค้าง ไม่ตรงชุดล่าสุด
    assert.equal(store.saveGuildSettings(guildId, {
      roleShopItems: [], clearRoleShopItems: true,
      updatedAt: '2020-01-01T00:00:00.000Z'
    }).roleShopItems.length, 3);
    // รายการที่ส่งมาพังทุกชิ้น กรองแล้วเหลือว่าง ก็ห้ามล้างชุดจริง
    assert.equal(store.saveGuildSettings(guildId,
      { roleShopItems: [{ title: 'พัง' }] }).roleShopItems.length, 3);
    // บันทึกเรื่องอื่นอย่างเดียว สลับโหมดจำลอง/ตั้งสีแผง
    assert.equal(store.saveGuildSettings(guildId,
      { testMode: true, testModeBy: guildId }).roleShopItems.length, 3);
    assert.equal(store.saveGuildSettings(guildId,
      { embedColor: '#112233' }).roleShopItems.length, 3);

    // โฮสต์ตอบว่างรวมกับสำเนาที่มีรายการจริง
    assert.equal(mergeGuildSettings(
      { roleShopItems: [], roleShopClearedAt: '' },
      { roleShopItems: LIVE_ITEMS }).roleShopItems.length, 3);

    // ไฟล์สำเนาโดนเขียนเป็นว่างจากทางอื่น บันทึกครั้งต่อไปต้องเติมกลับ
    fs.writeFileSync(path.join(dataDir, 'guild_settings.json'),
      JSON.stringify({ [guildId]: { guildId, roleShopItems: [] } }));
    store.saveGuildSettings(guildId, { embedColor: '#445566' });
    assert.equal(mirrorItems(dataDir, guildId).length, 3);

    // เขียนฐานตรง ๆ ให้ว่างโดยไม่มีเครื่องหมายลบ ฐานปฏิเสธเลย
    assert.throws(() => store.db.prepare(
      "UPDATE guild_settings SET role_shop_json = '[]' WHERE guild_id = ?"
    ).run(guildId));
    assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 3);
    assert.equal(mirrorItems(dataDir, guildId).length, 3);
    assert.deepEqual(
      store.getGuildSettings(guildId).roleShopItems.map(i => [i.title, i.price]),
      [['สมาชิก', 59], ['ลูกค้า', 99], ['สมาชิกประจำ', 149]]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ฐานย้ายเครื่องว่างแต่สำเนามี 3 รายการ บันทึกเรื่องอื่นต้องกู้เข้าฐาน ไม่ล้างสำเนา', () => {
  const { root, dataDir, store } = tempStore();
  const guildId = '444444444444444445';
  try {
    // แถวในฐานเกิดจากตั้งค่าอัตโนมัติก่อนเจ้าของตั้งยศขาย
    store.saveGuildSettings(guildId, { embedColor: '#112233' });
    fs.writeFileSync(path.join(dataDir, 'guild_settings.json'),
      JSON.stringify({ [guildId]: { guildId, roleShopItems: LIVE_ITEMS } }));
    const saved = store.saveGuildSettings(guildId,
      { testMode: true, testModeBy: guildId });
    assert.equal(saved.roleShopItems.length, 3);
    assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 3);
    assert.equal(mirrorItems(dataDir, guildId).length, 3);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ฐานกับสำเนาว่างหมดแต่แผงเดิมมี 3 รายการ กู้กลับครบทั้งฐานและสำเนา', () => {
  const { root, dataDir, store } = tempStore();
  const guildId = '444444444444444446';
  try {
    store.saveGuildSettings(guildId, { embedColor: '#112233' });
    assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 0);
    // แผงขายยศเดิมที่วางอยู่ รูปแบบเดียวกับที่แผงสร้างจริง
    const panelMessage = {
      embeds: [{
        description: [
          '**1. สมาชิก** — <@&555555555555555555>\n　`฿59` · ถาวร',
          '**2. ลูกค้า** — <@&666666666666666666>\n　`฿99` · ถาวร',
          '**3. สมาชิกประจำ** — <@&777777777777777777>\n　`฿149` · ถาวร'
        ].join('\n')
      }],
      components: [{
        type: 1,
        components: [{
          type: 3,
          custom_id: 'meovv_roleshop_pick',
          options: [
            { label: 'สมาชิก (59฿)', value: 'member59' },
            { label: 'ลูกค้า (99฿)', value: 'customer99' },
            { label: 'สมาชิกประจำ (149฿)', value: 'regular149' }
          ]
        }]
      }]
    };
    const parsed = parseRoleShopPanelMessage(panelMessage);
    assert.equal(parsed.length, 3);
    const adopted = store.adoptRecoveredRoleShopItems(
      guildId, parsed, Date.parse('2026-12-22T09:00:00.000Z'));
    assert.equal(adopted.roleShopItems.length, 3);
    assert.deepEqual(
      store.getGuildSettings(guildId).roleShopItems.map(i => [i.id, i.title, i.price]),
      [['member59', 'สมาชิก', 59], ['customer99', 'ลูกค้า', 99],
        ['regular149', 'สมาชิกประจำ', 149]]);
    assert.equal(mirrorItems(dataDir, guildId).length, 3);
    // กู้ซ้ำไม่ทับชุดที่บันทึกจริงแล้ว
    assert.equal(store.adoptRecoveredRoleShopItems(
      guildId, [LIVE_ITEMS[0]], Date.now()).roleShopItems.length, 3);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('แผงรุ่นเก่าราคาเขียนเป็นบาท อ่านรายการกลับได้เหมือนกัน', () => {
  const items = parseRoleShopPanelMessage({
    embeds: [{
      description: [
        '**สมาชิก** <@&555555555555555555> ราคา 59 บาท',
        '**ลูกค้า** <@&666666666666666666> ราคา 99 บาท อายุ 30 วัน'
      ].join('\n')
    }],
    components: []
  });
  assert.equal(items.length, 2);
  assert.deepEqual(items.map(i => i.price), [59, 99]);
  assert.equal(items[1].durationDays, 30);
});

test('เจ้าของลบหมดเองจริง ไม่ฟื้นจากแผงเดิม สำเนาเก่า หรือโฮสต์ว่าง', () => {
  const { root, dataDir, store } = tempStore();
  const guildId = '444444444444444447';
  try {
    store.saveGuildSettings(guildId, { roleShopItems: LIVE_ITEMS });
    const panelBeforeClear = Date.now() - 60_000;
    // ลบเองแบบเว็บปัจจุบัน: จอโหลดชุดล่าสุดไปแล้วส่งเวลาชุดนั้นกลับมา
    const loaded = store.getGuildSettings(guildId);
    const cleared = store.saveGuildSettings(guildId, {
      roleShopItems: [], clearRoleShopItems: true, updatedAt: loaded.updatedAt
    });
    assert.equal(cleared.roleShopItems.length, 0);
    assert.ok(cleared.roleShopClearedAt);
    assert.equal(mirrorItems(dataDir, guildId).length, 0);
    // แผงเดิมก่อนลบกู้กลับไม่ได้
    assert.equal(store.adoptRecoveredRoleShopItems(
      guildId, LIVE_ITEMS, panelBeforeClear).roleShopItems.length, 0);
    // สำเนาเก่าที่มีรายการเติมกลับไม่ได้
    fs.writeFileSync(path.join(dataDir, 'guild_settings.json'),
      JSON.stringify({ [guildId]: { guildId, roleShopItems: LIVE_ITEMS } }));
    assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 0);
    store.saveGuildSettings(guildId, { embedColor: '#112233' });
    assert.equal(mirrorItems(dataDir, guildId).length, 0);
    // เพิ่มรายการกลับเอง เครื่องหมายลบหมดความหมาย
    const back = store.saveGuildSettings(guildId, { roleShopItems: [LIVE_ITEMS[0]] });
    assert.equal(back.roleShopItems.length, 1);
    assert.equal(back.roleShopClearedAt, '');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ---------- อาการจริงรุ่น 2.52.0: แผงโดนแก้เป็นว่าง สำเนาว่าง ----------
// หลักฐานที่เหลือคือออเดอร์เดิม อ่านค่าครั้งแรกต้องกู้กลับเองครบ 3 รายการ
test('แผงกับสำเนาว่างหมด เหลือออเดอร์จำลองเดิม อ่านแล้วกู้กลับครบ 3 รายการ', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { root, dataDir, store } = tempStore();
  const guildId = '444444444444444448';
  try {
    store.saveGuildSettings(guildId, { embedColor: '#112233' });
    assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 0);
    // ออเดอร์จำลองที่ส่งมอบแล้วอยู่ใน cat_cards.db เหมือนเครื่องจริง
    const testDb = new DatabaseSync(path.join(dataDir, 'cat_cards.db'));
    testDb.exec(`CREATE TABLE test_orders (
      ref TEXT PRIMARY KEY, guild_id TEXT, buyer_id TEXT, item_title TEXT,
      role_id TEXT, price REAL, status TEXT, created_at TEXT, updated_at TEXT)`);
    const insert = testDb.prepare(
      'INSERT INTO test_orders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    LIVE_ITEMS.forEach((item, i) => {
      const at = `2026-12-22T08:0${i}:00.000Z`;
      insert.run(`SIM-${i}`, guildId, '999999999999999999',
        item.title, item.roleId, item.price, 'delivered_test', at, at);
    });
    // ใบยกเลิกกับใบรอจ่ายไม่ใช่หลักฐานว่าเปิดขาย ห้ามโผล่มาเป็นรายการ
    insert.run('SIM-X', guildId, '999999999999999999', 'ของยกเลิก',
      '888888888888888888', 1, 'cancelled_test',
      '2026-12-22T08:09:00.000Z', '2026-12-22T08:09:00.000Z');
    testDb.close();

    // อ่านครั้งแรกกู้กลับเอง ไม่ต้องกดแผงหรือบันทึกอะไรก่อน
    const got = store.getGuildSettings(guildId);
    assert.deepEqual(
      got.roleShopItems.map(i => [i.title, i.price, i.roleId]),
      LIVE_ITEMS.map(i => [i.title, i.price, i.roleId]));
    assert.equal(mirrorItems(dataDir, guildId).length, 3);
    // เว็บส่งค่าว่างตามมาอีกรอบ รายการที่กู้มาต้องไม่หาย
    assert.equal(store.saveGuildSettings(guildId,
      { roleShopItems: [] }).roleShopItems.length, 3);
    assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 3);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ออเดอร์ยศจริงใน Discord เป็นหลักฐานกู้ได้ และลบเองหลังออเดอร์ไม่ฟื้น', () => {
  const { root, dataDir, store } = tempStore();
  const guildId = '444444444444444449';
  try {
    store.saveGuildSettings(guildId, { embedColor: '#112233' });
    // ตารางออเดอร์ยศเกิดตอนเปิดร้านแล้ว ใส่ใบที่มอบยศไปจริงสามใบ
    const insert = store.db.prepare(`
      INSERT INTO guild_role_orders
        (guild_id, discord_user_id, item_id, role_id, price_satang, ref,
         status, created_at, updated_at, duration_days, role_title)
      VALUES (?, ?, ?, ?, ?, ?, 'granted', ?, ?, ?, ?)`);
    LIVE_ITEMS.forEach((item, i) => {
      const at = `2026-12-22T07:0${i}:00.000Z`;
      insert.run(guildId, '999999999999999999', item.id, item.roleId,
        item.price * 100, `ROLE-${i}`, at, at, item.durationDays, item.title);
    });
    const got = store.getGuildSettings(guildId);
    assert.deepEqual(got.roleShopItems.map(i => i.id),
      LIVE_ITEMS.map(i => i.id));
    assert.equal(mirrorItems(dataDir, guildId).length, 3);

    // เจ้าของลบหมดเองหลังออเดอร์ อ่านซ้ำต้องไม่ฟื้นจากออเดอร์เดิม
    const loaded = store.getGuildSettings(guildId);
    const cleared = store.saveGuildSettings(guildId, {
      roleShopItems: [], clearRoleShopItems: true,
      clearRoleShopItemIds: loaded.roleShopItems.map(i => i.id)
    });
    assert.equal(cleared.roleShopItems.length, 0);
    assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 0);
    assert.equal(mirrorItems(dataDir, guildId).length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('หลักฐานมอบยศอย่างเดียวไม่มีราคา ตั้งรายการเดิมกลับ 59/99/149 ครบสามใบ', () => {
  const { items, seededCount } = mergePkg.roleShopItemsFromEvidence([
    { roleId: '111111111111111111', title: 'สมาชิก', price: 0, durationDays: 30, atMs: 1000 },
    { roleId: '222222222222222222', title: 'ลูกค้า', price: 0, durationDays: 30, atMs: 2000 },
    { roleId: '333333333333333333', title: 'สมาชิกประจำ', price: 0, durationDays: 0, atMs: 3000 }
  ]);
  assert.equal(seededCount, 3);
  assert.deepEqual(items.map(i => [i.title, i.price, i.durationDays]), [
    ['สมาชิก', 59, 30], ['ลูกค้า', 99, 30], ['สมาชิกประจำ', 149, 30]
  ]);
  // ราคาจริงจากออเดอร์ชนะราคาตั้งกลับเสมอ ไม่เขียนทับราคาเดิม
  const mixed = mergePkg.roleShopItemsFromEvidence([
    { roleId: '111111111111111111', title: 'สมาชิก', price: 79, durationDays: 30, atMs: 1000 },
    { roleId: '222222222222222222', title: 'ลูกค้า', price: 0, durationDays: 30, atMs: 2000 }
  ]);
  assert.deepEqual(mixed.items.map(i => i.price), [79, 99]);
  // ไม่มีหลักฐานเลย ไม่เดารายการให้เซิร์ฟใหม่ทั่วไป
  assert.equal(mergePkg.roleShopItemsFromEvidence([]).items.length, 0);
});

test('แผงเดิมเหลือแค่เมนูเลือกยศ กู้ชื่อ ราคาเดิม และรหัสเมนูเดิมคู่ยศจริง', () => {
  const message = {
    embeds: [{
      description: 'ตอนนี้ยังไม่มียศเปิดขายในเซิร์ฟเวอร์นี้ครับ (0 รายการ)',
      fields: [{ name: 'จำนวนยศที่เปิดขาย', value: '`3 รายการ`' }]
    }],
    components: [{ type: 1, components: [{
      type: 3, custom_id: 'meovv_roleshop_pick',
      options: [
        { label: 'สมาชิก (59฿)', value: 'member59' },
        { label: 'ลูกค้า (99฿)', value: 'customer99' },
        { label: 'สมาชิกประจำ (149฿)', value: 'regular149' }
      ]
    }] }]
  };
  const evidence = mergePkg.parseRoleShopPanelEvidence(message);
  assert.equal(evidence.declaredCount, 3);
  const seeded = mergePkg.seedRoleShopItemsFromPanelEvidence(evidence, [
    { id: '111111111111111111', name: 'สมาชิก' },
    { id: '222222222222222222', name: 'ลูกค้า' },
    { id: '333333333333333333', name: 'สมาชิกประจำ' },
    { id: '444444444444444444', name: 'ทีมงาน' }
  ]);
  assert.deepEqual(seeded.map(i => [i.id, i.price]),
    [['member59', 59], ['customer99', 99], ['regular149', 149]]);
  // แผงว่างล้วนของเซิร์ฟใหม่ ไม่มีเมนู ไม่มีจำนวนรายการ ไม่เดาให้
  const emptyEvidence = mergePkg.parseRoleShopPanelEvidence({
    embeds: [{ description: 'ยังไม่มียศเปิดขาย', fields: [{ name: 'จำนวนยศที่เปิดขาย', value: '`0 รายการ`' }] }],
    components: []
  });
  assert.deepEqual(mergePkg.seedRoleShopItemsFromPanelEvidence(emptyEvidence, [
    { id: '111111111111111111', name: 'VIP' }
  ]), []);
  // เหลือแค่จำนวนรายการบนแผงเดิม เลือกยศปลอดภัยสามใบราคาเดิม
  const byCount = mergePkg.seedRoleShopItemsFromPanelEvidence(
    { options: [], declaredCount: 3 }, [
      { id: '111111111111111111', name: 'สมาชิก' },
      { id: '222222222222222222', name: 'ลูกค้า' },
      { id: '333333333333333333', name: 'สมาชิกประจำ' },
      { id: '444444444444444444', name: 'ทีมงาน', dangerous: true }
    ]);
  assert.deepEqual(byCount.map(i => i.price), [59, 99, 149]);
});

test('ฐานแยกเครื่องเหลือรายการเดียว สำเนาครบสามและใหม่กว่า ใช้ชุดครบ', () => {
  const merged = mergeGuildSettings(
    { roleShopItems: [ITEMS[0]], updatedAt: '2026-12-20T00:00:00.000Z' },
    { roleShopItems: ITEMS, updatedAt: '2026-12-22T00:00:00.000Z' });
  assert.equal(merged.roleShopItems.length, 3);
  // ชุดหลักใหม่กว่าคือเจ้าของลบบางรายการเองจริง ชุดหลักชนะ
  const ownerTrimmed = mergeGuildSettings(
    { roleShopItems: [ITEMS[0]], updatedAt: '2026-12-22T00:00:00.000Z' },
    { roleShopItems: ITEMS, updatedAt: '2026-12-20T00:00:00.000Z' });
  assert.deepEqual(ownerTrimmed.roleShopItems.map(i => i.id), ['vip1']);
  // เจ้าของลบหมดเองบนอีกเครื่อง เครื่องหมายลบใหม่กว่าชุดหลัก
  const clearedElsewhere = mergeGuildSettings(
    { roleShopItems: ITEMS, updatedAt: '2026-12-20T00:00:00.000Z' },
    { roleShopItems: [], roleShopClearedAt: '2026-12-22T00:00:00.000Z' });
  assert.equal(clearedElsewhere.roleShopItems.length, 0);
});

test('ฐานว่างเหลือแค่บันทึกมอบยศ อ่านค่าครั้งแรกตั้งรายการเดิมกลับสามใบ', () => {
  const { root, dataDir, store } = tempStore();
  const guildId = '444444444444444450';
  try {
    store.saveGuildSettings(guildId, { embedColor: '#112233' });
    const insert = store.db.prepare(`
      INSERT INTO guild_role_grants
        (guild_id, discord_user_id, role_id, role_title, order_ref,
         duration_days, expires_at, revoked_at, created_at)
      VALUES (?, '999999999999999999', ?, ?, ?, 30, '', '', ?)`);
    LIVE_ITEMS.forEach((item, i) => {
      insert.run(guildId, item.roleId, item.title, `GRANT-${i}`,
        `2026-12-22T06:0${i}:00.000Z`);
    });
    const got = store.getGuildSettings(guildId);
    assert.deepEqual(got.roleShopItems.map(i => [i.title, i.price]),
      LIVE_ITEMS.map(i => [i.title, i.price]));
    assert.equal(mirrorItems(dataDir, guildId).length, 3);
    // เจ้าของลบหมดเองหลังหลักฐาน อ่านซ้ำต้องไม่ตั้งกลับมาอีก
    const cleared = store.saveGuildSettings(guildId, {
      roleShopItems: [], clearRoleShopItems: true,
      clearRoleShopItemIds: got.roleShopItems.map(i => i.id)
    });
    assert.equal(cleared.roleShopItems.length, 0);
    assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// แผงขายยศในห้องหน้าร้านที่คุยกันเยอะจมลึกเกิน 50 ข้อความล่าสุด
// ตัวกู้เดิมอ่านแค่ 50 ข้อความแรก เลยไม่เห็นแผงเดิม แล้วตัวรีเฟรช
// ที่สแกนลึก 500 ข้อความแก้แผงใบนั้นเป็นว่าง หลักฐานชุดสุดท้ายหาย
// รายการเลยค้างศูนย์ซ้ำทุกรุ่น ตัวกู้ต้องอ่านลึกเท่าตัวแก้แผง
test('แผงเดิมจมลึกเกิน 50 ข้อความ ตัวกู้ยังอ่านเจอครบ 3 รายการ', async () => {
  const panelMessage = {
    id: '100000000000000001',
    createdTimestamp: 1000,
    isPanel: true,
    embeds: [{
      description: [
        '**1. ทีมดูแลชุมชน** — <@&111111111111111111>\n　`฿59` · อายุ 30 วัน',
        '**2. นักสะสม** — <@&222222222222222222>\n　`฿99` · อายุ 30 วัน',
        '**3. สมาชิกประจำ** — <@&333333333333333333>\n　`฿149` · อายุ 30 วัน'
      ].join('\n'),
      fields: [{ name: 'จำนวนยศที่เปิดขาย', value: '`3 รายการ`' }]
    }],
    components: [{
      type: 1,
      components: [{
        type: 3,
        custom_id: 'meovv_roleshop_pick',
        options: [
          { label: 'ทีมดูแลชุมชน (59฿)', value: 'a1' },
          { label: 'นักสะสม (99฿)', value: 'a2' },
          { label: 'สมาชิกประจำ (149฿)', value: 'a3' }
        ]
      }]
    }]
  };
  // ข้อความใหม่กว่าแผง 130 ข้อความ แผงไม่ได้ปักหมุด
  const newer = Array.from({ length: 130 }, (_, i) => ({
    id: String(100000000000000002 + i),
    createdTimestamp: 2000 + i,
    isPanel: false,
    embeds: [],
    components: []
  }));
  const all = [...newer.reverse(), panelMessage];
  const channel = {
    messages: {
      fetch: async ({ limit = 50, before } = {}) => {
        const start = before
          ? all.findIndex(m => m.id === before) + 1
          : 0;
        const batch = all.slice(start, start + limit);
        return {
          size: batch.length,
          values: () => batch[Symbol.iterator]()
        };
      }
    }
  };
  assert.equal(typeof mergePkg.fetchPanelCandidateMessages, 'function',
    'ต้องมีตัวอ่านประวัติห้องแบบไล่หน้าใช้ร่วมกันทุกทางกู้');
  const { candidates, readAny } = await mergePkg
    .fetchPanelCandidateMessages(channel, m => m.isPanel === true);
  assert.equal(readAny, true);
  assert.equal(candidates.length, 1);
  const items = parseRoleShopPanelMessage(candidates[0]);
  assert.deepEqual(items.map(i => [i.title, i.price]), [
    ['ทีมดูแลชุมชน', 59], ['นักสะสม', 99], ['สมาชิกประจำ', 149]
  ]);
});

// เครื่องหมายลบเก่าที่ค้างอยู่ ห้ามกลบหลักฐานเมนู/จำนวนบนแผงที่
// ถูกแก้ทีหลังเครื่องหมายนั้น แผงที่โชว์เมนูหลังเวลาลบแปลว่า
// รายการกลับมาขายอีกหรือเครื่องหมายนั้นไม่ใช่การลบจริงครั้งล่าสุด
// กติกาเดียวกับบรรทัดรายการบนแผง ไม่ใช่มีเครื่องหมายแล้วห้ามตลอดไป
test('หลักฐานเมนูบนแผงใหม่กว่าเครื่องหมายลบ กู้ได้ ลบหลังแผงกู้ไม่ได้', () => {
  assert.equal(typeof mergePkg.canSeedFromPanelEvidence, 'function');
  const cleared = {
    roleShopItems: [],
    roleShopClearedAt: '2026-12-22T10:00:00.000Z'
  };
  assert.equal(mergePkg.canSeedFromPanelEvidence(
    cleared, Date.parse('2026-12-22T11:00:00.000Z')), true);
  assert.equal(mergePkg.canSeedFromPanelEvidence(
    cleared, Date.parse('2026-12-22T09:00:00.000Z')), false);
  assert.equal(mergePkg.canSeedFromPanelEvidence(
    { roleShopItems: [] }, Date.parse('2026-12-22T09:00:00.000Z')), true);
  assert.equal(mergePkg.canSeedFromPanelEvidence(
    { roleShopItems: ITEMS }, Date.parse('2026-12-22T11:00:00.000Z')), false);
});

// กู้รายการกลับครบแล้ว เมนูเลือกยศต้องโผล่บนแผงขายยศ และร้าน
// บนแผงหลักต้องพร้อมใช้แม้เจ้าของยังไม่กรอกเบอร์รับเงิน
test('รายการกลับครบ 3 เมนูเลือกยศโผล่ และร้านพร้อมใช้ไม่รอเบอร์รับเงิน', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const RoleShop = require('../bot/XM_SYSTEM/RoleShop.js');
  const items = [
    { id: 'a1', roleId: '111111111111111111', title: 'ทีมดูแลชุมชน', price: 59, durationDays: 30, description: '' },
    { id: 'a2', roleId: '222222222222222222', title: 'นักสะสม', price: 99, durationDays: 30, description: '' },
    { id: 'a3', roleId: '333333333333333333', title: 'สมาชิกประจำ', price: 149, durationDays: 30, description: '' }
  ];
  const payload = RoleShop.RoleShopPanel('999999999999999999', {
    roleShopItems: items, walletPhone: '', testMode: true, embedColor: '#e12d84'
  });
  const rows = payload.components.map(row =>
    typeof row.toJSON === 'function' ? row.toJSON() : row);
  const select = rows.flatMap(row => row.components || [])
    .find(c => c.custom_id === 'meovv_roleshop_pick');
  assert.ok(select, 'แผงขายยศต้องมีเมนูเลือกยศ');
  assert.equal(select.options.length, 3);
  const { deriveSystemStatuses } = await import('./controlPanel.js');
  const statuses = deriveSystemStatuses(
    { roleShopItems: items, walletPhone: '' },
    { roleShopItemCount: 3, blockedRoleShopItemCount: 0, shopPanelPosted: true });
  assert.equal(statuses.shop.status, 'ready');
});

// วงจรเต็มของต้นเหตุรอบนี้: ฐานกับสำเนาว่าง แผงเดิมจมลึกในห้อง
// กู้กลับครบสามรายการเข้าฐานและสำเนา แล้วบันทึกเรื่องอื่นพร้อม
// รายการว่างตามมา รายการต้องอยู่ครบ ไม่หายซ้ำแบบเดิม
test('กู้จากแผงจมลึกเข้าฐานและสำเนา บันทึกค่าว่างตามมาไม่หายอีก', async () => {
  const { root, dataDir, store } = tempStore();
  const guildId = '444444444444444451';
  try {
    store.saveGuildSettings(guildId, { embedColor: '#112233' });
    assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 0);
    const panelMessage = {
      id: '100000000000000001',
      createdTimestamp: Date.now(),
      isPanel: true,
      embeds: [{
        description: LIVE_ITEMS.map((item, i) =>
          `**${i + 1}. ${item.title}** — <@&${item.roleId}>\n　\`฿${item.price}\` · ถาวร`
        ).join('\n'),
        fields: [{ name: 'จำนวนยศที่เปิดขาย', value: '`3 รายการ`' }]
      }],
      components: [{
        type: 1,
        components: [{
          type: 3,
          custom_id: 'meovv_roleshop_pick',
          options: LIVE_ITEMS.map(item => ({
            label: `${item.title} (${item.price}฿)`, value: item.id
          }))
        }]
      }]
    };
    const newer = Array.from({ length: 130 }, (_, i) => ({
      id: String(100000000000000002 + i),
      createdTimestamp: Date.now() + i + 1,
      isPanel: false,
      embeds: [],
      components: []
    }));
    const all = [...newer.reverse(), panelMessage];
    const channel = {
      messages: {
        fetch: async ({ limit = 50, before } = {}) => {
          const start = before ? all.findIndex(m => m.id === before) + 1 : 0;
          const batch = all.slice(start, start + limit);
          return { size: batch.length, values: () => batch[Symbol.iterator]() };
        }
      }
    };
    const { candidates } = await mergePkg
      .fetchPanelCandidateMessages(channel, m => m.isPanel === true);
    assert.equal(candidates.length, 1);
    const items = parseRoleShopPanelMessage(candidates[0]);
    const adopted = store.adoptRecoveredRoleShopItems(
      guildId, items, candidates[0].createdTimestamp);
    assert.deepEqual(adopted.roleShopItems.map(i => i.price), [59, 99, 149]);
    assert.equal(mirrorItems(dataDir, guildId).length, 3);
    // บันทึกเรื่องอื่นพร้อมรายการว่างจากจอเก่า ห้ามล้างชุดที่เพิ่งกู้
    const after = store.saveGuildSettings(guildId, {
      roleShopItems: [], embedColor: '#445566'
    });
    assert.equal(after.roleShopItems.length, 3);
    assert.equal(store.getGuildSettings(guildId).roleShopItems.length, 3);
    assert.equal(mirrorItems(dataDir, guildId).length, 3);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('โฮสต์ตอบค่าว่างชุดเริ่มต้น ไม่ทับหมวดตั๋ว ยศทีมงาน และกัน raid ที่ตั้งครบแล้ว', () => {
  // อาการแผงหลักถอยจากพร้อมใช้ครบแปดเหลือหก: ร้านกับยืนยันตัวตนรอด
  // เพราะมีหลักฐานแผงและรายการยศช่วย แต่ตั๋วโดนค่าว่างทับหมวดกับยศ
  // ทีมงาน ส่วนกัน raid โดนชุดค่าเริ่มต้นที่ปิดอยู่ทับชุดที่เปิดแล้ว
  const mirror = {
    setupTemplateId: 'shop',
    autoRoleId: '111111111111111111',
    staffRoleId: '222222222222222222',
    ticketCategoryId: '333333333333333333',
    ticketLogChannelId: '444444444444444444',
    welcomeChannelId: '555555555555555555',
    paymentLogChannelId: '444444444444444444',
    automod: {
      enabled: true, antiInvite: true, antiSpam: true, antiRaid: true,
      minAccountAgeDays: 1, antiRaidAction: 'log',
      logChannelId: '444444444444444444'
    }
  };
  const hostEmpty = {
    setupTemplateId: '',
    autoRoleId: '', staffRoleId: '', ticketCategoryId: '',
    ticketLogChannelId: '', welcomeChannelId: '', paymentLogChannelId: '',
    automod: {
      enabled: false, antiInvite: true, antiSpam: false, antiRaid: false,
      minAccountAgeDays: 0, antiRaidAction: 'log', logChannelId: ''
    }
  };
  const merged = mergeGuildSettings(hostEmpty, mirror);
  assert.equal(merged.ticketCategoryId, mirror.ticketCategoryId);
  assert.equal(merged.staffRoleId, mirror.staffRoleId);
  assert.equal(merged.autoRoleId, mirror.autoRoleId);
  assert.equal(merged.welcomeChannelId, mirror.welcomeChannelId);
  assert.equal(merged.automod.enabled, true);
  assert.equal(merged.automod.antiRaid, true);
  assert.equal(merged.automod.logChannelId, mirror.automod.logChannelId);
  // แอดมินปิดกัน raid เองจริง ชุดหลักยังมีห้องแจ้งเตือนเดิมกำกับ
  // ต้องเคารพการปิดนั้น ไม่เปิดกลับเองจากสำเนาเก่า
  const turnedOff = mergeGuildSettings(
    { automod: { ...mirror.automod, enabled: false, antiInvite: false, antiSpam: false, antiRaid: false } },
    mirror);
  assert.equal(turnedOff.automod.enabled, false);
  assert.equal(turnedOff.automod.antiRaid, false);
  // ค่าหลักที่ตั้งจริงชนะสำเนาเสมอ เปลี่ยนหมวดตั๋วเองไม่โดนย้อนกลับ
  const moved = mergeGuildSettings(
    { ticketCategoryId: '999999999999999999' }, mirror);
  assert.equal(moved.ticketCategoryId, '999999999999999999');
});
