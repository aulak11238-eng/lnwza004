import test from 'node:test';
import assert from 'node:assert/strict';
import { BANNER_LIST, bannerImageUrl, hasBannerStyle } from './banners.js';
import { isRegisteredFreeImageUrl } from './freeImages.js';

test('แบบแบนเนอร์ทุกแบบชี้รูปแจกฟรีที่ลงทะเบียนไว้ ไม่วาดสดเอง', () => {
  assert.equal(BANNER_LIST.length, 6);
  for (const item of BANNER_LIST) {
    assert.equal(hasBannerStyle(item.id), true);
    const url = bannerImageUrl(item.id, 1200, 400);
    assert.match(url, /^https:\/\//);
    assert.equal(isRegisteredFreeImageUrl(url), true, item.id);
    assert.doesNotMatch(url, /\.svg(?:\?|$)/);
  }
  assert.equal(hasBannerStyle('nonexistent'), false);
  assert.equal(isRegisteredFreeImageUrl(bannerImageUrl('nonexistent')), true);
});
