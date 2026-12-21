import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAT_CARDS, LEGACY_CARDS, MAIN_CARDS, RARITIES } from './catCards.js';
import { CHARACTER_ART, LUMA_CARD_ASSETS, RARITY_FRAME, cardArtMeta } from './lumaCardArt.js';
import { isRegisteredFreeImageUrl } from './freeImages.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('การ์ดหลักทุกใบมีรูปแจกฟรีชัด กรอบตามระดับ เลขประจำใบ และประเภทตัวละคร', () => {
  assert.equal(MAIN_CARDS.length, 24);
  const codes = new Set();
  for (const card of MAIN_CARDS) {
    const meta = cardArtMeta(card);
    assert.match(meta.code, /^LD-\d{3}$/);
    assert.ok(!codes.has(meta.code), `เลขประจำใบซ้ำ ${meta.code}`);
    codes.add(meta.code);
    assert.ok(CHARACTER_ART[card.character], `ไม่มีประเภทตัวละคร ${card.character}`);
    assert.equal(isRegisteredFreeImageUrl(meta.image), true, card.id);
    assert.doesNotMatch(meta.image, /\.svg(?:\?|$)/, card.id);
  }
  for (const rarity of RARITIES) assert.ok(RARITY_FRAME[rarity.id], rarity.id);
});

test('ทะเบียนรูปการ์ดครบทุกใบและบอกผู้สร้าง แหล่งที่มา กับสิทธิ์', () => {
  assert.equal(LUMA_CARD_ASSETS.length, MAIN_CARDS.length + 3);
  const registry = read('docs/ASSET-REGISTRY.md');
  for (const asset of LUMA_CARD_ASSETS) {
    assert.equal(isRegisteredFreeImageUrl(asset.file), true, asset.code);
    assert.match(asset.source, /ภาพ .* โดย .* สิทธิ์ .* แหล่ง https:\/\//, asset.code);
    assert.match(asset.license, /ทะเบียนรูปแจกฟรี/);
    assert.ok(registry.includes(asset.code === 'BACK' || asset.code === 'SHARE' || asset.code === 'SHOP' ? asset.code.toLowerCase() : asset.cardId), asset.code);
  }
});

test('รูปการ์ดต่อเข้าหน้าเกม หน้าแรก แผง Discord ร้านค้า และภาพแชร์', () => {
  assert.match(read('src/pages/CatActivityPage.tsx'), /CARD_BACK_URL/);
  assert.match(read('src/pages/CatActivityPage.tsx'), /blur-md/);
  assert.match(read('src/pages/CatActivityPage.tsx'), /blur-none brightness-100/);
  assert.doesNotMatch(read('src/pages/CatActivityPage.tsx'), /blur-0/);
  assert.doesNotMatch(read('src/components/HomeDemo.tsx'), /blur-0/);
  assert.match(read('src/pages/CatActivityPage.tsx'), /เปิดอีกซองทันที/);
  assert.match(read('src/components/HomeDemo.tsx'), /cardImageUrl\('luma_pink_sky'\)/);
  assert.doesNotMatch(read('src/components/HomeDemo.tsx'), /น้องโมจิ|แมวชมพูในตำนาน/);
  assert.match(read('bot/XM_SYSTEM/CatCards.js'), /cardImageUrl/);
  assert.match(read('bot/XM_SYSTEM/CatCards.js'), /CARD_BACK_URL/);
  assert.match(read('lib/store.js'), /productImageUrl\('studio_card_set'\)/);
  assert.match(read('index.html'), /images\.pexels\.com\/photos\/343701/);
  assert.match(read('lib/catGameApi.js'), /cardArtMeta/);
});

test('การ์ดชุดพิเศษเดิมทุกใบมีรหัสของตัวเอง ไม่ซ้ำ LD-000 และไม่ยืมประเภทตัวละครหลัก', () => {
  const codes = new Set(CAT_CARDS.map(c => cardArtMeta(c).code));
  assert.equal(codes.size, CAT_CARDS.length);
  for (const card of LEGACY_CARDS) {
    const meta = cardArtMeta(card);
    assert.match(meta.code, /^LD-S\d{2}$/);
    assert.equal(meta.typeLabel, 'ชุดพิเศษเดิม');
  }
  assert.notEqual(cardArtMeta({ id: 'old_card_a' }).code, cardArtMeta({ id: 'old_card_b' }).code);
});
