import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURATED_SERVER_BLUEPRINTS,
  applyServerDecorStyle,
  createDividerChannel,
  stripNameDecorations,
  toSmallCaps
} from './serverDecor.ts';

test('toSmallCaps converts English letters cleanly while keeping Thai and symbols intact', () => {
  const out = toSmallCaps('ร้านค้า VIP-Shop 2025');
  assert.match(out, /ร้านค้า/);
  assert.match(out, /ᴠɪᴘ-sʜᴏᴘ 2025/);
});

test('stripNameDecorations cleanly unwraps decorated category, channel, and role names without stacking', () => {
  assert.equal(stripNameDecorations('✦ ━━ 『 ᴡᴇʟᴄᴏᴍᴇ & ʀᴜʟᴇs 』 ━━ ✦'), 'welcome & rules');
  assert.equal(stripNameDecorations('╭───〔 หน้าร้านค้า 〕───╮'), 'หน้าร้านค้า');
  assert.equal(stripNameDecorations('┃・รายการสินค้า'), 'รายการสินค้า');
  assert.equal(stripNameDecorations('【 แคลนเกม 】'), 'แคลนเกม');
});

test('applyServerDecorStyle switches styles cleanly without doubling prefixes and applies role palette', () => {
  const base = CURATED_SERVER_BLUEPRINTS[0].blueprint;
  const styledA = applyServerDecorStyle(base, 'bracket_pro', { smallCaps: false, paletteId: 'esports_crimson' });
  assert.equal(styledA.themeColor, '#ef4444');
  assert.match(styledA.cats[0].name, /^【 .+ 】$/);
  assert.match(styledA.cats[0].chs[0].name, /^▸・/);
  assert.match(styledA.roles[0].name, /^\[ .+ \]$/);

  const reverted = applyServerDecorStyle(styledA, 'classic_clean');
  assert.ok(!reverted.cats[0].name.includes('【'));
  assert.ok(!reverted.cats[0].chs[0].name.includes('▸・'));
  assert.ok(!reverted.roles[0].name.includes('['));
});

test('CURATED_SERVER_BLUEPRINTS provides 10 valid blueprints with unique ids and non-empty structures', () => {
  assert.equal(CURATED_SERVER_BLUEPRINTS.length, 10);
  const ids = new Set(CURATED_SERVER_BLUEPRINTS.map(p => p.id));
  assert.equal(ids.size, 10);
  for (const preset of CURATED_SERVER_BLUEPRINTS) {
    assert.ok(preset.blueprint.cats.length >= 4, `${preset.id} should have >=4 categories`);
    assert.ok(preset.blueprint.roles.length >= 3, `${preset.id} should have >=3 roles`);
  }
});

test('createDividerChannel creates clean styled separator entries', () => {
  const div = createDividerChannel('royal_frame', 'ร้านค้า');
  assert.equal(div.type, 'text');
  assert.match(div.name, /─── ✦ :: ร้านค้า :: ✦ ───/);
});
