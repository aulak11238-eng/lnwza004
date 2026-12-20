import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALLOWED_UNLOCKS,
  CAT_EMOJI_PACK,
  FREE_LIBRARY_ITEMS,
  bangkokDayKey,
  createUsageState,
  evaluateUnlock,
  getFreeItem,
  listFreeItems,
  normalizeUsageState,
  recordUse,
  usageSummary,
  validateCatalog
} from './freeLibrary.js';
import { BANNER_LIST } from './banners.js';
import { CARD_BY_ID } from './catCards.js';
import { AI_PLAN_PRESETS } from './aiQuota.js';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('แคตตาล็อกผ่านกฎของเรา: ปลดล็อกได้แค่ none/login/bot_install ไม่มีแลกปั่นสมาชิก', () => {
  assert.deepEqual(validateCatalog(), []);
  for (const item of FREE_LIBRARY_ITEMS) {
    assert.ok(ALLOWED_UNLOCKS.includes(item.unlock), `${item.id} unlock=${item.unlock}`);
  }
  // เงื่อนไขสายปั่นต้องถูกจับได้ถ้ามีใครเผลอใส่เข้ามา
  const bad = [{ id: 'x', kind: 'template', title: 't', detail: 'd', ctaLabel: 'c', unlock: 'invite_10_members' }];
  assert.equal(validateCatalog(bad).length, 1);
});

test('เทมเพลตในคลังคือเทมเพลตจริงจาก CURATED_SERVER_BLUEPRINTS ครบ 10 แบบ ชื่อ/สรุปตรงต้นทาง', () => {
  const decorSource = fs.readFileSync(path.join(repoRoot, 'src/utils/serverDecor.ts'), 'utf8');
  const templates = listFreeItems('template');
  assert.equal(templates.length, 10);
  for (const tpl of templates) {
    assert.ok(decorSource.includes(`id: '${tpl.sourceId}'`), `ไม่พบ ${tpl.sourceId} ใน serverDecor.ts`);
    assert.ok(decorSource.includes(`label: '${tpl.title}'`), `ชื่อ ${tpl.title} ไม่ตรงต้นทาง`);
    assert.ok(decorSource.includes(`summary: '${tpl.detail}'`), `สรุปของ ${tpl.sourceId} ไม่ตรงต้นทาง`);
    assert.equal(tpl.unlock, 'none');
    assert.equal(tpl.action, 'builder');
  }
});

test('แบนเนอร์ตัวอย่างตรงกับ BANNER_LIST จริง และการ์ดตัวอย่างเป็นการ์ดจริงใน catCards', () => {
  const bannerItem = getFreeItem('banner_pack:sample_styles');
  assert.deepEqual(bannerItem.bannerIds, BANNER_LIST.map(b => b.id));
  for (const b of BANNER_LIST) assert.ok(bannerItem.detail.includes(b.name), `ขาดชื่อแบนเนอร์ ${b.name}`);

  const cardItem = getFreeItem('card_pack:starter_sample');
  assert.equal(cardItem.sampleCardIds.length, 5);
  for (const id of cardItem.sampleCardIds) {
    assert.ok(CARD_BY_ID[id], `การ์ด ${id} ไม่มีจริงใน catCards`);
    assert.ok(cardItem.detail.includes(CARD_BY_ID[id].name));
  }
  assert.equal(cardItem.unlock, 'login');
});

test('โควตา AI ทดลองคือแพ็ก free จริงใน aiQuota และต้องติดตั้งบอทก่อน', () => {
  const aiItem = getFreeItem('ai_trial:free_quota');
  assert.equal(aiItem.monthlyTokenLimit, AI_PLAN_PRESETS.free.monthlyTokenLimit);
  assert.equal(aiItem.unlock, 'bot_install');
  assert.equal(evaluateUnlock(aiItem, { loggedIn: true, botInstalled: false }).unlocked, false);
  assert.deepEqual(evaluateUnlock(aiItem, { loggedIn: true, botInstalled: false }).missing, ['bot_install']);
  assert.equal(evaluateUnlock(aiItem, { loggedIn: true, botInstalled: true }).unlocked, true);
});

test('evaluateUnlock: ของฟรีไม่ต้องล็อกอินใช้ได้เลย ของต้องล็อกอินกันคนยังไม่ล็อกอิน', () => {
  const emoji = getFreeItem('emoji_pack:cat_text');
  assert.equal(evaluateUnlock(emoji, {}).unlocked, true);
  const cards = getFreeItem('card_pack:starter_sample');
  assert.equal(evaluateUnlock(cards, { loggedIn: false }).unlocked, false);
  assert.equal(evaluateUnlock(cards, { loggedIn: true }).unlocked, true);
  assert.equal(evaluateUnlock(null, {}).unlocked, false);
  assert.ok(CAT_EMOJI_PACK.length >= 8);
  assert.equal(new Set(CAT_EMOJI_PACK.map(e => e.text)).size, CAT_EMOJI_PACK.length);
});

test('นับยอดใช้กันซ้ำรายผู้ใช้ต่อวัน (เวลาไทย) และนับใหม่ได้วันถัดไป', () => {
  const day1Morning = Date.parse('2026-12-21T03:00:00.000Z'); // 10:00 น. เวลาไทย
  const day1Night = Date.parse('2026-12-21T16:30:00.000Z'); // 23:30 น. เวลาไทย วันเดียวกัน
  const day2 = Date.parse('2026-12-21T17:30:00.000Z'); // 00:30 น. เวลาไทย วันถัดไป
  assert.equal(bangkokDayKey(day1Morning), '2026-12-21');
  assert.equal(bangkokDayKey(day2), '2026-12-22');

  let state = createUsageState();
  let r = recordUse(state, { itemId: 'template:luxury_shop', userId: 'user-a', nowMs: day1Morning });
  assert.equal(r.counted, true);
  assert.equal(r.totalForItem, 1);
  state = r.state;

  // คนเดิม ชิ้นเดิม วันเดียวกัน — ไม่นับซ้ำ
  r = recordUse(state, { itemId: 'template:luxury_shop', userId: 'user-a', nowMs: day1Night });
  assert.equal(r.counted, false);
  assert.equal(r.reason, 'already_counted_today');
  assert.equal(r.totalForItem, 1);
  state = r.state;

  // คนละคน นับเพิ่ม / คนเดิมแต่ชิ้นอื่น นับแยกชิ้น
  r = recordUse(state, { itemId: 'template:luxury_shop', userId: 'user-b', nowMs: day1Night });
  assert.equal(r.totalForItem, 2);
  state = r.state;
  r = recordUse(state, { itemId: 'emoji_pack:cat_text', userId: 'user-a', nowMs: day1Night });
  assert.equal(r.counted, true);
  state = r.state;

  // ข้ามวันเวลาไทย คนเดิมนับใหม่ได้ และรอยวันเก่าถูกเก็บกวาด
  r = recordUse(state, { itemId: 'template:luxury_shop', userId: 'user-a', nowMs: day2 });
  assert.equal(r.counted, true);
  assert.equal(r.totalForItem, 3);
  assert.ok(Object.values(r.state.seen).every(day => day === '2026-12-22'));
});

test('recordUse ปฏิเสธของที่ไม่มีจริง/ไม่มี userId และไม่แก้ state เดิม (pure)', () => {
  const state = createUsageState();
  assert.equal(recordUse(state, { itemId: 'template:ไม่มีจริง', userId: 'u1' }).reason, 'unknown_item');
  assert.equal(recordUse(state, { itemId: 'emoji_pack:cat_text', userId: '  ' }).reason, 'missing_user');
  const r = recordUse(state, { itemId: 'emoji_pack:cat_text', userId: 'u1', nowMs: Date.parse('2026-12-21T03:00:00Z') });
  assert.equal(r.counted, true);
  assert.deepEqual(state, { counts: {}, seen: {} }); // ของเดิมไม่ถูกแตะ
});

test('normalizeUsageState ทิ้งข้อมูลเสีย/ของที่ถูกลบออกจากแคตตาล็อก และ usageSummary เรียงยอด', () => {
  const dirty = {
    counts: { 'emoji_pack:cat_text': 3.9, 'template:luxury_shop': 10, 'ของเก่าที่ลบแล้ว': 99, 'ai_trial:free_quota': -5 },
    seen: { 'u1|emoji_pack:cat_text': '2026-12-21', ขยะ: 'ไม่ใช่วันที่' }
  };
  const clean = normalizeUsageState(dirty);
  assert.deepEqual(clean.counts, { 'emoji_pack:cat_text': 3, 'template:luxury_shop': 10 });
  assert.deepEqual(clean.seen, { 'u1|emoji_pack:cat_text': '2026-12-21' });
  assert.deepEqual(normalizeUsageState(null), { counts: {}, seen: {} });
  assert.deepEqual(normalizeUsageState('พัง'), { counts: {}, seen: {} });

  const summary = usageSummary(clean);
  assert.equal(summary[0].itemId, 'template:luxury_shop');
  assert.equal(summary[0].uses, 10);
  assert.ok(summary[0].title.length > 0);
});
