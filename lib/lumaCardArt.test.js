import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAT_CARDS, LEGACY_CARDS, MAIN_CARDS, RARITIES } from './catCards.js';
import {
  CHARACTER_ART, LUMA_CARD_ASSETS, RARITY_FRAME,
  cardArtMeta, cardArtSvg, cardBackSvg, lumaShareSvg, lumaShopBannerSvg
} from './lumaCardArt.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('การ์ดหลักทุกใบมีรูปต้นฉบับ กรอบตามระดับ เลขประจำใบ ไอคอนประเภท และชื่อชุด', () => {
  assert.equal(MAIN_CARDS.length, 24);
  const codes = new Set();
  for (const card of MAIN_CARDS) {
    const meta = cardArtMeta(card);
    assert.match(meta.code, /^LD-\d{3}$/);
    assert.ok(!codes.has(meta.code), `เลขประจำใบซ้ำ ${meta.code}`);
    codes.add(meta.code);
    assert.ok(CHARACTER_ART[card.character], `ไม่มีแบบตัวละคร ${card.character}`);
    const svg = cardArtSvg(card, { printNo: 7, conditionLabel: 'สภาพดี' });
    assert.match(svg, /^<svg /);
    assert.ok(svg.includes(card.name), card.id);
    assert.ok(svg.includes(meta.code), card.id);
    assert.ok(svg.includes('#7'), card.id);
    assert.ok(svg.includes('สภาพดี'), card.id);
    assert.ok(svg.includes(RARITY_FRAME[card.rarity].main), card.id);
    assert.ok(!/unsplash|pexels|pixabay|freepik/i.test(svg), card.id);
    // ไฟล์นิ่งต้องตรงกับโค้ดวาดเสมอ แก้โค้ดแล้วลืมสร้างไฟล์ใหม่เทสต์จะจับได้
    assert.equal(read(`public/cards/luma/${card.id}.svg`), cardArtSvg(card), card.id);
  }
  for (const rarity of RARITIES) assert.ok(RARITY_FRAME[rarity.id], rarity.id);
});

test('หลังการ์ด ภาพแชร์ แบนเนอร์ร้าน มีไฟล์จริงและตรงกับโค้ด', () => {
  assert.equal(read('public/cards/luma/back.svg'), cardBackSvg());
  assert.equal(read('public/cards/luma/share.svg'), lumaShareSvg());
  assert.equal(read('public/cards/luma/shop-banner.svg'), lumaShopBannerSvg());
  assert.match(lumaShareSvg(), /width="1200" height="630"/);
});

test('ทะเบียนแอสเซ็ตครบทุกไฟล์และบอกที่มากับใบอนุญาต', () => {
  assert.equal(LUMA_CARD_ASSETS.length, MAIN_CARDS.length + 3);
  for (const asset of LUMA_CARD_ASSETS) {
    assert.ok(fs.existsSync(path.join(ROOT, asset.file)), asset.file);
    assert.match(asset.source, /ต้นฉบับ/);
    assert.match(asset.license, /ต้นฉบับของ meovvverse/);
  }
  const registry = read('docs/ASSET-REGISTRY.md');
  for (const asset of LUMA_CARD_ASSETS) assert.ok(registry.includes(asset.file), asset.file);
});

test('รูปการ์ดต่อเข้าหน้าเกม หน้าแรก แผง Discord ร้านค้า และภาพแชร์', () => {
  assert.match(read('src/pages/CatActivityPage.tsx'), /\/cards\/luma\/back\.svg/);
  assert.match(read('src/pages/CatActivityPage.tsx'), /blur-md/);
  // สถานะเฉลยต้องล้างเบลอด้วยคลาสที่มีจริง blur-0 ไม่มีใน Tailwind รุ่นนี้
  // ใส่ไว้แล้วรูปเบลอค้างหลังเฉลย ต้องเป็น blur-none คู่ brightness-100
  assert.match(read('src/pages/CatActivityPage.tsx'), /blur-none brightness-100/);
  assert.doesNotMatch(read('src/pages/CatActivityPage.tsx'), /blur-0/);
  assert.doesNotMatch(read('src/components/HomeDemo.tsx'), /blur-0/);
  assert.match(read('src/pages/CatActivityPage.tsx'), /เปิดอีกซองทันที/);
  assert.match(read('src/components/HomeDemo.tsx'), /\/cards\/luma\/luma_pink_sky\.svg/);
  assert.doesNotMatch(read('src/components/HomeDemo.tsx'), /น้องโมจิ|แมวชมพูในตำนาน/);
  assert.match(read('bot/XM_SYSTEM/CatCards.js'), /cards\/luma\/\$\{c\.id\}\.png/);
  assert.match(read('bot/XM_SYSTEM/CatCards.js'), /cards\/luma\/back\.png/);
  assert.match(read('lib/store.js'), /\/cards\/luma\/shop-banner\.svg/);
  assert.match(read('index.html'), /cards\/luma\/share\.png/);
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
