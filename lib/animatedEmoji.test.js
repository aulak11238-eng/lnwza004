import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANIMATED_EMOJI,
  ANIMATED_EMOJI_CREDIT,
  animatedEmojiById,
  animatedEmojiUrl,
  guildAnimatedEmoji,
  suggestedGuildEmojiName,
} from './animatedEmoji.js';

test('ทุกตัวมีรหัสไม่ซ้ำและลิงก์ชี้ CDN ของ Google', () => {
  const ids = new Set(ANIMATED_EMOJI.map((item) => item.id));
  assert.equal(ids.size, ANIMATED_EMOJI.length);
  for (const item of ANIMATED_EMOJI) {
    assert.match(animatedEmojiUrl(item.id), /^https:\/\/fonts\.gstatic\.com\/s\/e\/notoemoji\/latest\/[0-9a-f]+\/512\.gif$/);
    assert.ok(item.label && item.use);
  }
});

test('เครดิต CC BY 4.0 ต้องมีเสมอ', () => {
  assert.match(ANIMATED_EMOJI_CREDIT, /Google/);
  assert.match(ANIMATED_EMOJI_CREDIT, /CC BY 4\.0/);
});

test('ตัวที่ไม่มีคืนค่าว่าง ไม่เดาลิงก์', () => {
  assert.equal(animatedEmojiById('ไม่มีตัวนี้'), null);
  assert.equal(animatedEmojiUrl('ไม่มีตัวนี้'), '');
  assert.equal(suggestedGuildEmojiName('ไม่มีตัวนี้'), '');
});

test('อิโมจิเคลื่อนไหวในเซิร์ฟเวอร์ใช้รูปแบบ Discord ถูก', () => {
  const emojis = [
    { name: 'meovv_cat', id: '111', animated: true },
    { name: 'meovv_fire', id: '222', animated: false },
  ];
  assert.equal(guildAnimatedEmoji(emojis, 'meovv_cat'), '<a:meovv_cat:111>');
  // ตัวไม่เคลื่อนไหวไม่นับ จะได้ไปใช้รูปเคลื่อนไหวแทน
  assert.equal(guildAnimatedEmoji(emojis, 'meovv_fire'), '');
  assert.equal(guildAnimatedEmoji(emojis, 'meovv_gift'), '');
  assert.equal(guildAnimatedEmoji(null, 'meovv_cat'), '');
  assert.equal(suggestedGuildEmojiName('cat'), 'meovv_cat');
});
