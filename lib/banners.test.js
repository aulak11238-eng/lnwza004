import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BANNER_LIST,
  encodeRgbaToPng,
  hasBannerStyle,
  renderBannerPng,
  renderBannerRgba
} from './banners.js';

test('BANNER_LIST exposes 6 unique banner styles', () => {
  assert.equal(BANNER_LIST.length, 6);
  for (const item of BANNER_LIST) {
    assert.equal(hasBannerStyle(item.id), true);
  }
  assert.equal(hasBannerStyle('nonexistent'), false);
});

test('renderBannerRgba renders deterministic RGBA buffer of exact byte length', () => {
  const a = renderBannerRgba('cosmos', 48, 16);
  const b = renderBannerRgba('cosmos', 48, 16);
  assert.equal(a.length, 48 * 16 * 4);
  assert.deepEqual(a, b);
  assert.equal(a[3], 255);
});

test('renderBannerPng produces valid PNG header, IHDR dimensions, and caches output', () => {
  const png1 = renderBannerPng('paw', 120, 40);
  const png2 = renderBannerPng('paw', 120, 40);
  assert.strictEqual(png1, png2); // cached Buffer reference
  assert.deepEqual(png1.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  assert.equal(png1.subarray(12, 16).toString('ascii'), 'IHDR');
  assert.equal(png1.readUInt32BE(16), 120);
  assert.equal(png1.readUInt32BE(20), 40);
  assert.equal(png1.subarray(png1.length - 8, png1.length - 4).toString('ascii'), 'IEND');
});

test('encodeRgbaToPng handles small synthetic RGBA buffers', () => {
  const rgba = new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 255, 0, 255,
    0, 0, 255, 255,
    255, 255, 255, 255
  ]);
  const png = encodeRgbaToPng(rgba, 2, 2);
  assert.ok(png.length > 30);
  assert.equal(png.readUInt32BE(16), 2);
  assert.equal(png.readUInt32BE(20), 2);
});

test('รูปย่อแผงวาดสดขนาดสี่เหลี่ยมได้จริง ไม่โดนตัดความสูง', () => {
  const png = renderBannerPng('paw', 512, 512);
  assert.equal(png.readUInt32BE(16), 512);
  assert.equal(png.readUInt32BE(20), 512);
  assert.ok(png.length > 1000);
});
