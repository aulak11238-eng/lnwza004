// เทสต์กันอาการเดิมรอบแผง Luma Drift: รายการยศค้างศูนย์ แผงหลัก 7/8
// อิโมจิปุ่มซ้ำ ภาพหัวซ้ำ และหลักฐานรายการหายตอนรีเฟรช
// รัน: node --test lib/lumaRolePanel.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import mergePkg from './guildSettingsMerge.cjs';
import { deriveSystemStatuses, countReady } from './controlPanel.js';
import { fixRoleShopPanelPayload, roleShopPanelState } from './discordStoreV2.js';
import {
  PANEL_ANIMATED_IMAGES, SHOP_ANIMATED_EMOJI, applyGuildShopEmojiToPayload
} from './animatedEmoji.js';

const require = createRequire(import.meta.url);
const RoleShop = require('../bot/XM_SYSTEM/RoleShop.js');
const { toComponentsV2 } = require('../bot/componentsV2.js');

const GUILD = '999999999999999999';
const ITEMS = [
  { id: 'r1', roleId: '111111111111111111', title: 'ทีมดูแลชุมชน', price: 59, description: '', durationDays: 30 },
  { id: 'r2', roleId: '222222222222222222', title: 'นักสะสม', price: 99, description: '', durationDays: 30 },
  { id: 'r3', roleId: '333333333333333333', title: 'สมาชิกประจำ', price: 149, description: '', durationDays: 30 }
];
const REASON = 'ยศนี้อยู่สูงกว่ายศบอท บอทมอบให้ลูกค้าไม่ได้ ลากยศบอทขึ้นเหนือยศที่ขายก่อน';

const plain = payload => JSON.parse(JSON.stringify(payload, (k, v) =>
  (v && typeof v.toJSON === 'function' ? v.toJSON() : v)));
const allText = payload => JSON.stringify(plain(payload));
const selectOptions = payload => {
  const found = [];
  const walk = node => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.custom_id === 'meovv_roleshop_pick') found.push(...(node.options || []));
    if (Array.isArray(node.components)) walk(node.components);
    if (node.accessory) walk(node.accessory);
  };
  walk(plain(payload).components || []);
  return found;
};

test('หลักฐานเมนูเดิมชื่อตรงเป๊ะ กู้ครบสามใบแม้ยศติดเงื่อนไขสิทธิ์', () => {
  const evidence = {
    options: ITEMS.map(it => ({ id: it.id, title: it.title, price: it.price })),
    declaredCount: 3
  };
  const roles = ITEMS.map((it, i) => ({
    id: it.roleId, name: it.title, managed: false, dangerous: i === 0
  }));
  const restored = mergePkg.seedRoleShopItemsFromPanelEvidence(evidence, roles);
  assert.equal(restored.length, 3);
  assert.deepEqual(restored.map(i => i.title), ITEMS.map(i => i.title));
  assert.deepEqual(restored.map(i => i.price), [59, 99, 149]);
});

test('แผงร้านยศติดเงื่อนไขทุกใบ โชว์ครบสามใบพร้อมเหตุผล ไม่มีเมนู และหลักฐานอ่านกลับได้', () => {
  const payload = RoleShop.RoleShopPanel(GUILD, {
    roleShopItems: [],
    roleShopBlockedItems: ITEMS.map(it => ({ ...it, reason: REASON })),
    roleShopItemsBlockedOnly: true,
    walletPhone: '', testMode: false
  });
  const text = allText(payload);
  for (const it of ITEMS) assert.match(text, new RegExp(it.title));
  assert.match(text, /3 รายการ/);
  assert.match(text, /กดซื้อได้ 0 ใบ/);
  assert.match(text, /รอเจ้าของแก้ 3 ใบ/);
  assert.match(text, /ลากยศบอทขึ้นเหนือยศที่ขาย/);
  assert.equal(selectOptions(payload).length, 0);
  // แผงที่วางจริงเป็น Components V2 อ่านรายการกลับเป็นหลักฐานได้ครบ
  const v2 = toComponentsV2(payload);
  const back = mergePkg.parseRoleShopPanelMessage({ components: v2.components });
  assert.equal(back.length, 3);
  assert.deepEqual(back.map(i => i.price), [59, 99, 149]);
});

test('ขายได้สองใบ รอแก้หนึ่งใบ เมนูมีเฉพาะใบขายได้ ตัวเลขรวมยังสาม', () => {
  const payload = RoleShop.RoleShopPanel(GUILD, {
    roleShopItems: ITEMS.slice(1),
    roleShopBlockedItems: [{ ...ITEMS[0], reason: REASON }],
    walletPhone: '', testMode: true
  });
  assert.equal(selectOptions(payload).length, 2);
  const text = allText(payload);
  assert.match(text, /3 รายการ/);
  assert.match(text, /กดซื้อได้ 2 ใบ/);
  assert.match(text, /ทีมดูแลชุมชน/);
});

test('ตัวแก้แผงไม่เขียนทับเป็นว่างเมื่อมีใบรอเจ้าของแก้', () => {
  const state = roleShopPanelState({
    items: [], blockedItems: ITEMS, hasPhone: false, testMode: false
  });
  assert.equal(state.empty, false);
  assert.equal(state.canBuy, false);
  const payload = RoleShop.RoleShopPanel(GUILD, {
    roleShopItems: [],
    roleShopBlockedItems: ITEMS.map(it => ({ ...it, reason: REASON })),
    roleShopItemsBlockedOnly: true,
    walletPhone: '', testMode: false
  });
  const fixed = fixRoleShopPanelPayload(payload, {
    items: [], blockedItems: ITEMS, hasPhone: false, testMode: false
  });
  assert.match(allText(fixed), /ทีมดูแลชุมชน/);
  assert.doesNotMatch(allText(fixed), /0 รายการ/);
});

test('แผงหลัก: ขายได้จริงพร้อมใช้แม้มีใบรอแก้ และขายไม่ได้ทุกใบบอกเหตุผล', () => {
  const settings = {
    roleShopItems: ITEMS, walletPhone: '',
    autoRoleId: '111111111111111111', ticketCategoryId: '222222222222222222',
    staffRoleId: '333333333333333333',
    automod: { enabled: true, logChannelId: '444444444444444444' },
    setupTemplateId: 'shop', testMode: false
  };
  const extras = {
    roleShopItemCount: 2, blockedRoleShopItemCount: 1,
    roleShopBlockedReasons: [`ทีมดูแลชุมชน: ${REASON}`],
    shopPanelPosted: true, verifyPanelPosted: true,
    verifyRoleId: '111111111111111111', verifyRoleExists: true,
    ticketPanelPosted: true, ticketCategoryExists: true, staffRoleExists: true,
    guardLogChannelReady: true, catDbReady: true,
    supportReady: true, aiReady: true, productCount: 2
  };
  const ready = deriveSystemStatuses(settings, extras);
  assert.equal(ready.shop.status, 'ready');
  assert.match(ready.shop.noteTh, /รอเจ้าของแก้ 1 ใบ/);
  assert.equal(countReady(ready), 8);

  const blocked = deriveSystemStatuses(settings, {
    ...extras, roleShopItemCount: 0, blockedRoleShopItemCount: 3,
    productCount: 0
  });
  assert.equal(blocked.shop.status, 'needs_setup');
  assert.match(blocked.shop.noteTh, /รายการยศตั้งไว้ 3 ใบ/);
  assert.match(blocked.shop.noteTh, /ลากยศบอท/);
  assert.match(blocked.shop.noteTh, /ไม่ต้องตั้งรายการใหม่/);
});

test('ภาพหัวประจำแผงหลักไม่ซ้ำกันและเป็น GIF เคลื่อนไหว Google Noto', () => {
  const panels = ['main', 'shop', 'role_shop', 'simulated', 'guide',
    'welcome', 'verify', 'ticket', 'cards', 'faq'];
  const kinds = panels.map(p => PANEL_ANIMATED_IMAGES[p]);
  assert.ok(kinds.every(Boolean), kinds.join(','));
  assert.equal(new Set(kinds).size, panels.length, kinds.join(','));
});

test('ปุ่มและตัวเลือกเมนูร้านยศได้อิโมจิขยับไม่ซ้ำกันในแผงเดียว', () => {
  const payload = plain(RoleShop.RoleShopPanel(GUILD, {
    roleShopItems: ITEMS, walletPhone: '', testMode: true
  }));
  const guildEmojis = {
    cache: new Map(SHOP_ANIMATED_EMOJI.map((e, i) => [
      String(1000 + i),
      { id: String(1000 + i), name: e.guildName, animated: true }
    ]))
  };
  applyGuildShopEmojiToPayload(payload, guildEmojis);
  const emojiIds = [];
  const walk = node => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.emoji?.animated) emojiIds.push(node.emoji.id);
    if (Array.isArray(node.options)) {
      for (const opt of node.options) {
        if (opt.emoji?.animated) emojiIds.push(opt.emoji.id);
      }
    }
    if (Array.isArray(node.components)) walk(node.components);
    if (node.accessory) walk(node.accessory);
  };
  walk(payload.components);
  assert.ok(emojiIds.length >= 8, emojiIds.join(','));
  assert.equal(new Set(emojiIds).size, emojiIds.length, emojiIds.join(','));
});

test('ตัวแปลงแผงกลางใส่ป้าย Luma Drift และเครดิตภาพให้ทุกแผง', () => {
  const v2 = toComponentsV2({
    embeds: [{
      title: 'ยืนยันตัวตน', description: 'กดปุ่มเดียวรับยศ',
      image: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f512/512.gif' }
    }],
    components: []
  });
  const text = JSON.stringify(v2);
  assert.match(text, /LUMA DRIFT · เมืองลอยฟ้า/);
  assert.match(text, /CC BY 4\.0/);
  assert.equal(v2.flags & 32768, 32768);
});

test('กู้รายการครบ 3 ใบ เมนูเลือกยศโผล่ครบทุกใบ', () => {
  const payload = RoleShop.RoleShopPanel(GUILD, {
    roleShopItems: ITEMS, walletPhone: '', testMode: false
  });
  assert.equal(selectOptions(payload).length, 3);
  assert.match(allText(payload), /3 รายการ/);
  assert.match(allText(payload), /กดซื้อได้ 3 ใบ/);
});
