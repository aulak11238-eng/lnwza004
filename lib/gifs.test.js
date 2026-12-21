import test from 'node:test';
import assert from 'node:assert/strict';
import { GIF_PRESETS, gifPresetUrl, hasGifPreset } from './gifs.js';

test('รูปสำเร็จรูปทุกใบเป็นลิงก์แจกฟรีภายนอก ไม่สร้างไฟล์เอง', () => {
  assert.ok(GIF_PRESETS.length >= 4);
  for (const preset of GIF_PRESETS) {
    assert.equal(hasGifPreset(preset.id), true);
    assert.match(preset.url, /^https:\/\/(images\.pexels\.com|fonts\.gstatic\.com)\//);
    assert.equal(gifPresetUrl(preset.filename), preset.url);
  }
  assert.equal(hasGifPreset('non-existent'), false);
});
