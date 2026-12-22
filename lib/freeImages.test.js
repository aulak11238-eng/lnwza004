import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FREE_IMAGES, FREE_IMAGE_BY_KEY, PANEL_BANNER_URL, PANEL_THUMBNAIL_URL,
  PANEL_IMAGE_KEYS, TICKET_PANEL_IMAGE_URL, TICKET_PANEL_FALLBACK_URL,
  WIKIMEDIA_THUMB_WIDTHS, cardImageChainUrls, cardImageUrl, freeImageUrl,
  imageFallbackChainUrls, legacyFreeImageUrl, panelImageUrl, productImageUrl,
  registeredFreeImageKey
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

test('รูป Wikimedia ใช้เฉพาะขนาดมาตรฐานที่เซิร์ฟเวอร์ตอบจริง ไม่ขอ 600 หรือ 1200 ตรง ๆ', () => {
  // ตรวจจริงแล้วขนาดนอกชุดมาตรฐานตอบ 400 การ์ดที่ชี้ภาพ Wikimedia เลยแตก
  for (const item of FREE_IMAGES.filter(entry => entry.directUrl.includes('thumb.wikimedia.org'))) {
    for (const width of [320, 512, 600, 840, 1200, 1600]) {
      const url = freeImageUrl(item.key, width, width);
      const asked = Number(url.match(/\/(\d+)px-/)?.[1]);
      assert.ok(WIKIMEDIA_THUMB_WIDTHS.includes(asked), `${item.key} ${width} -> ${url}`);
      assert.ok(asked >= width, `${item.key} ต้องไม่เล็กกว่าที่ขอจะได้ไม่เบลอ`);
    }
  }
  assert.match(cardImageUrl('port_legend'), /\/960px-/);
  assert.match(freeImageUrl('omegaNebula', 1200, 675), /\/1280px-/);
});

test('รูปหลักพังมีสำรองในทะเบียนสลับแหล่งให้ทุกการ์ดและทุกแผง', () => {
  const chain = cardImageChainUrls('port_legend');
  assert.ok(chain.length >= 4);
  assert.equal(new Set(chain).size, chain.length);
  assert.ok(chain[0].includes('thumb.wikimedia.org'));
  assert.ok(chain[1].includes('images.pexels.com'), 'สำรองใบแรกต้องข้ามแหล่ง');
  for (const url of chain) assert.ok(registeredFreeImageKey(url), url);

  const custom = imageFallbackChainUrls('https://example.com/รูปของร้าน.jpg', 600, 840);
  assert.equal(custom[0], 'https://example.com/รูปของร้าน.jpg');
  assert.ok(custom.slice(1).every(url => registeredFreeImageKey(url)));

  for (const [panel, key] of Object.entries(PANEL_IMAGE_KEYS)) {
    assert.ok(FREE_IMAGE_BY_KEY[key], panel);
    assert.ok(registeredFreeImageKey(panelImageUrl(panel)), panel);
  }
  assert.ok(TICKET_PANEL_IMAGE_URL.includes('6185081'), 'แผงตั๋วใช้แบนเนอร์หอนาฬิกาดาว clockStars');
  assert.notEqual(TICKET_PANEL_FALLBACK_URL, TICKET_PANEL_IMAGE_URL);
  assert.ok(registeredFreeImageKey(TICKET_PANEL_FALLBACK_URL));
});

test('รูปหัวคู่มือเริ่มต้นเป็นรูปทะเบียนใบเดียวกับปกแผงหลัก มีสำรองข้ามแหล่ง', async () => {
  const {
    GUIDE_PANEL_IMAGE_URL, GUIDE_PANEL_FALLBACK_URL, PANEL_BANNER_URL: banner,
    panelImageUrl: panelUrl, registeredFreeImageKey: registeredKey
  } = await import('./freeImages.js');
  assert.equal(GUIDE_PANEL_IMAGE_URL, banner);
  assert.equal(GUIDE_PANEL_IMAGE_URL, panelUrl('guide', 1200, 400));
  assert.equal(registeredKey(GUIDE_PANEL_IMAGE_URL), 'bangkokStorm');
  assert.ok(GUIDE_PANEL_FALLBACK_URL);
  assert.notEqual(GUIDE_PANEL_FALLBACK_URL, GUIDE_PANEL_IMAGE_URL);
});
