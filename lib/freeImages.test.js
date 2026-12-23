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

test('รูปหัวคู่มือเริ่มต้นเป็นภาพแสงเหนือของตัวเอง ไม่ซ้ำแผงหลัก มีสำรองข้ามแหล่ง', async () => {
  const {
    GUIDE_PANEL_IMAGE_URL, GUIDE_PANEL_FALLBACK_URL, PANEL_BANNER_URL: banner,
    panelImageUrl: panelUrl, registeredFreeImageKey: registeredKey
  } = await import('./freeImages.js');
  assert.notEqual(GUIDE_PANEL_IMAGE_URL, banner);
  assert.equal(GUIDE_PANEL_IMAGE_URL, panelUrl('guide', 1200, 400));
  assert.equal(registeredKey(GUIDE_PANEL_IMAGE_URL), 'auroraLapland');
  assert.ok(GUIDE_PANEL_FALLBACK_URL);
  assert.notEqual(GUIDE_PANEL_FALLBACK_URL, GUIDE_PANEL_IMAGE_URL);
});

// รุ่น 2.58.3: ภาพหัวเดิมเป็นเมืองจริงเทาหม่น (กรุงเทพฯ ใต้เมฆพายุ)
// ไม่ใช่เมืองลอยฟ้า ทุกแผงต้องเป็นภาพแฟนตาซีท้องฟ้า แสงเหนือ ดาว
// หรือโคมลอย/เรือฟ้า คนละภาพตามระบบ ชื่อแผงที่เป็นชื่อเรียกซ้ำของ
// ระบบเดียวกันเท่านั้นที่แชร์ภาพกันได้
test('2.58.3 ภาพหัวทุกแผงเป็นแฟนตาซีแสงเหนือดาว คนละภาพตามระบบ ไม่มีเมืองจริงเทาหม่น', () => {
  const retired = ['bangkokStorm', 'balloonCity', 'pinkSky', 'catSign', 'gamingSetup', 'gamingRoom', 'streamDesk'];
  const aliasOf = { shop_home: 'shop', roleshop: 'role_shop', testmode: 'simulated', cat: 'cards' };
  const bySystem = new Map();
  for (const [panel, key] of Object.entries(PANEL_IMAGE_KEYS)) {
    assert.ok(!retired.includes(key), `${panel} ยังใช้ภาพเดิม ${key}`);
    const system = aliasOf[panel] || panel;
    if (bySystem.has(system)) assert.equal(bySystem.get(system), key, panel);
    else bySystem.set(system, key);
  }
  assert.equal(new Set(bySystem.values()).size, bySystem.size,
    `ภาพหัวซ้ำข้ามระบบ: ${[...bySystem.entries()].join(' ')}`);
  assert.equal(registeredFreeImageKey(PANEL_BANNER_URL), 'catGalaxy');
  assert.doesNotMatch(PANEL_BANNER_URL, /32339581/);
  assert.equal(registeredFreeImageKey(panelImageUrl('shop')), 'lanterns');
  assert.equal(registeredFreeImageKey(panelImageUrl('ไม่รู้จัก')), 'catGalaxy');
});

// รุ่น 2.58.5: แมวกรุงเทพฯ เลิกใช้เป็นภาพหัวแผง เครดิตจากลิงก์ภาพ
// ที่โชว์จริงต้องตรงทะเบียน และภาพนอกทะเบียนไม่มีเครดิตให้แต่ง
test('2.58.5 ภาพกรุงเทพฯ อยู่ในชุดเลิกใช้ เครดิตภาพหัวตรงทะเบียน', async () => {
  const {
    RETIRED_PANEL_IMAGE_KEYS, panelImageCredit, panelImageCreditForUrl
  } = await import('./freeImages.js');
  assert.ok(RETIRED_PANEL_IMAGE_KEYS.includes('catBangkokNight'));
  assert.ok(RETIRED_PANEL_IMAGE_KEYS.includes('bangkokStorm'));
  for (const key of RETIRED_PANEL_IMAGE_KEYS) {
    assert.ok(!Object.values(PANEL_IMAGE_KEYS).includes(key), key);
  }
  assert.equal(panelImageCreditForUrl(panelImageUrl('welcome')), panelImageCredit('welcome'));
  assert.match(panelImageCredit('welcome'), /Johannes Groll \(CC0 1\.0\)/);
  assert.equal(panelImageCreditForUrl('https://example.com/my-banner.png'), '');
  assert.doesNotMatch(FREE_IMAGE_BY_KEY.catBangkokNight.use, /แผงต้อนรับ/);
});

// เครดิตภาพหัวต้องครบทุกแผง ไม่ใช่เฉพาะแผงต้อนรับ ชื่อภาพ ผู้สร้าง
// และสิทธิ์ต้องตรงทะเบียนใบเดียวกับภาพที่แผงนั้นโชว์จริง
test('เครดิตภาพหัวครบทุกแผง ตรงภาพที่โชว์จริง', async () => {
  const { panelImageCredit, panelImageCreditForUrl } = await import('./freeImages.js');
  for (const [panel, key] of Object.entries(PANEL_IMAGE_KEYS)) {
    const item = FREE_IMAGE_BY_KEY[key];
    const credit = panelImageCredit(panel);
    assert.ok(credit.includes(item.title), `${panel} ขาดชื่อภาพในเครดิต`);
    assert.ok(credit.includes(item.creator), `${panel} ขาดผู้สร้างในเครดิต`);
    assert.ok(credit.includes(item.license), `${panel} ขาดสิทธิ์ในเครดิต`);
    assert.equal(panelImageCreditForUrl(panelImageUrl(panel)), credit, panel);
  }
});
