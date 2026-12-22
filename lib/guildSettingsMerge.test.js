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
  const cleared = store.saveGuildSettings(guildId,
    { roleShopItems: [], clearRoleShopItems: true });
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
