import test from 'node:test';
import assert from 'node:assert/strict';
import { GIF_PRESETS, hasGifPreset, renderPresetGif } from './gifs.js';

test('GIF_PRESETS exposes 4 curated presets and validates preset ids', () => {
  assert.equal(GIF_PRESETS.length, 4);
  for (const preset of GIF_PRESETS) {
    assert.equal(hasGifPreset(preset.id), true);
  }
  assert.equal(hasGifPreset('non-existent'), false);
});

test('renderPresetGif outputs valid animated GIF89a with NETSCAPE2.0 loop and trailer', () => {
  for (const preset of GIF_PRESETS) {
    const buf = renderPresetGif(preset.id, 120, 40, 8);
    assert.ok(Buffer.isBuffer(buf));
    assert.ok(buf.length > 800, `${preset.id} buffer should contain image data`);
    assert.equal(buf.subarray(0, 6).toString('ascii'), 'GIF89a');
    assert.equal(buf.readUInt16LE(6), 120);
    assert.equal(buf.readUInt16LE(8), 40);
    assert.ok(buf.includes(Buffer.from('NETSCAPE2.0', 'ascii')), 'must loop infinitely');
    assert.equal(buf[buf.length - 1], 0x3b, 'must end with GIF trailer 0x3B');
  }
});
