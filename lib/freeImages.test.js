import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FREE_IMAGES, PANEL_BANNER_URL, PANEL_THUMBNAIL_URL,
  cardImageUrl, legacyFreeImageUrl, productImageUrl
} from './freeImages.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('ทะเบียนรูปแจกฟรีครบผู้สร้าง แหล่งที่มา สิทธิ์ และจุดใช้ทุกใบ', () => {
  assert.ok(FREE_IMAGES.length >= 30);
  const keys = new Set();
  const registry = fs.readFileSync(path.join(ROOT, 'docs/ASSET-REGISTRY.md'), 'utf8');
  for (const item of FREE_IMAGES) {
    assert.ok(!keys.has(item.key), item.key);
    keys.add(item.key);
    assert.ok(item.title && item.creator && item.alt && item.use, item.key);
    assert.match(item.sourcePage, /^https:\/\//, item.key);
    assert.match(item.directUrl, /^https:\/\/(images\.pexels\.com|thumb\.wikimedia\.org)\//, item.key);
    assert.match(item.license, /Pexels License|CC0 1\.0|Public Domain/, item.key);
    assert.ok(registry.includes(item.sourcePage), item.key);
    assert.ok(registry.includes(item.creator), item.key);
  }
});

test('แผง การ์ด สินค้า และลิงก์รุ่นเก่าได้รูปจริงชัด ไม่ใช่ SVG วาดเอง', () => {
  for (const url of [
    PANEL_BANNER_URL, PANEL_THUMBNAIL_URL,
    cardImageUrl('luma_pink_sky'), cardImageUrl('port_legend'),
    productImageUrl('ai_pro_250k'), productImageUrl('studio_card_set'),
    legacyFreeImageUrl('/banner/cosmos.svg'),
    legacyFreeImageUrl('https://meovvverse.ai.studio/cards/luma/luma_prao.png'),
    legacyFreeImageUrl('/brand/meovv-avatar.svg')
  ]) {
    assert.match(url, /^https:\/\//);
    assert.doesNotMatch(url, /\.svg(?:\?|$)/);
  }
  assert.match(cardImageUrl('luma_pink_sky'), /w=600&h=840/);
  assert.match(PANEL_BANNER_URL, /w=1200&h=400/);
});
