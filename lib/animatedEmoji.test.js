import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANIMATED_EMOJI,
  ANIMATED_EMOJI_CREDIT,
  DISCORD_EMOJI_MAX_BYTES,
  SHOP_ANIMATED_EMOJI,
  animatedEmojiById,
  animatedEmojiUrl,
  findGuildAnimatedEmoji,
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

test('ประกายและตั๋วอยู่ในทะเบียน ชื่อประจำเซิร์ฟเวอร์ตรงกับที่บอทอัปโหลด', () => {
  assert.equal(animatedEmojiById('sparkles')?.codepoint, '2728');
  assert.equal(suggestedGuildEmojiName('sparkles'), 'meovv_sparkles');
  assert.equal(suggestedGuildEmojiName('ticket'), 'meovv_ticket');
  assert.equal(
    animatedEmojiUrl('sparkles'),
    'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.gif'
  );
});

test('หาอิโมจิจากแคช discord.js ได้ ไม่สนตัวพิมพ์เล็กใหญ่', () => {
  const cache = new Map([
    ['1', { name: 'Meovv_Sparkles', id: '111', animated: true }],
    ['2', { name: 'meovv_ticket', id: '222', animated: false }]
  ]);
  assert.deepEqual(findGuildAnimatedEmoji({ cache }, 'meovv_sparkles'), {
    id: '111', name: 'Meovv_Sparkles', animated: true
  });
  // ตัวนิ่งชื่อตรงก็ไม่นับ ปุ่มจะได้ไม่ค้างอิโมจิไม่ขยับ
  assert.equal(findGuildAnimatedEmoji(cache, 'meovv_ticket'), null);
  assert.equal(guildAnimatedEmoji({ cache }, 'meovv_sparkles'), '<a:Meovv_Sparkles:111>');
});

test('ชุดร้านค้าทุกตัวไฟล์ไม่เกินเพดาน Discord', () => {
  assert.equal(DISCORD_EMOJI_MAX_BYTES, 262144);
  assert.ok(SHOP_ANIMATED_EMOJI.length >= 31);
  for (const item of SHOP_ANIMATED_EMOJI) {
    assert.ok(item.uploadBytes > 0, item.id);
    assert.ok(item.uploadBytes <= DISCORD_EMOJI_MAX_BYTES, `${item.id} ${item.uploadBytes}`);
    assert.ok(item.label && item.use, item.id);
  }
});

test('ชื่อประจำเซิร์ฟเวอร์ของชุดร้านค้าไม่ซ้ำและขึ้นต้น meovv_', () => {
  const names = SHOP_ANIMATED_EMOJI.map((item) => item.guildName);
  assert.equal(new Set(names).size, names.length);
  for (const item of SHOP_ANIMATED_EMOJI) {
    assert.equal(item.guildName, `meovv_${item.id}`);
    assert.match(item.guildName, /^meovv_[a-z0-9_]+$/);
    assert.equal(suggestedGuildEmojiName(item.id), item.guildName);
  }
});

test('ลิงก์อัปโหลดชุดร้านค้าชี้ CDN Google และรูปแบบตรงกับที่บันทึก', () => {
  for (const item of SHOP_ANIMATED_EMOJI) {
    const source = animatedEmojiById(item.id);
    assert.ok(source?.guildUpload, item.id);
    assert.equal(item.uploadFormat, source.uploadFormat);
    assert.equal(item.uploadBytes, source.uploadBytes);
    assert.equal(
      item.uploadUrl,
      `https://fonts.gstatic.com/s/e/notoemoji/latest/${source.codepoint}/512.${item.uploadFormat}`,
    );
    assert.equal(item.uploadUrl, animatedEmojiUrl(item.id, item.uploadFormat));
  }
});

test('ตัวเว็บอย่างเดียวไม่อยู่ในชุดร้านค้า', () => {
  const shopIds = new Set(SHOP_ANIMATED_EMOJI.map((item) => item.id));
  for (const item of ANIMATED_EMOJI) {
    if (item.guildUpload) {
      assert.ok(shopIds.has(item.id), item.id);
    } else {
      assert.ok(!shopIds.has(item.id), item.id);
    }
  }
  // มงกุฎ เหรียญ ตะกร้า ของขวัญทั่วไปจาก Google ไฟล์ใหญ่เกินเพดาน ใช้บนเว็บและรูปย่อแทน
  for (const id of ['crown', 'coin', 'cart', 'gift', 'cat', 'cat_heart', 'star', 'party', 'robot', 'boom']) {
    assert.equal(animatedEmojiById(id)?.guildUpload, false, id);
    assert.ok(!shopIds.has(id), id);
    assert.match(animatedEmojiUrl(id), /fonts\.gstatic\.com/, id);
  }
});

test('ตัวร้านค้าใหม่ที่ตรวจขนาดแล้วอยู่ในชุดอัปโหลด', () => {
  const expected = {
    package: 127532, check: 90322, warning: 195836, bell: 172580,
    lock: 217968, chart: 109238, bulb: 102938, dice: 230848,
    alarm: 185270, thumbs: 159212, clap: 163090, zap: 166316,
    hundred: 168659, new: 78298, free: 64134, cool: 82010,
    up: 64026, sos: 160736, x: 154604, exclaim: 134694,
    eyes: 155162, pray: 186580,
  };
  for (const [id, bytes] of Object.entries(expected)) {
    const item = SHOP_ANIMATED_EMOJI.find((entry) => entry.id === id);
    assert.ok(item, id);
    assert.equal(item.uploadBytes, bytes, id);
  }
  // เหรียญอยู่ในทะเบียนเว็บ แต่ไฟล์ใหญ่เกินเพดานอัปโหลด
  assert.equal(animatedEmojiById('coin')?.codepoint, '1fa99');
  assert.equal(animatedEmojiById('coin')?.uploadBytes, 1002042);
});

import { readFileSync } from 'node:fs';
import {
  applyGuildShopEmojiToPayload,
  planShopEmojiUpload,
  shopEmojiSummaryTh,
} from './animatedEmoji.js';

test('ทะเบียนครบ 44 ตัว ทุกตัวมีขนาดไฟล์รูปแบบที่เล็กกว่าตรวจจริงแล้ว', () => {
  assert.equal(ANIMATED_EMOJI.length, 44);
  for (const item of ANIMATED_EMOJI) {
    assert.ok(['gif', 'webp'].includes(item.uploadFormat), item.id);
    assert.ok(item.uploadBytes > 0, item.id);
    // อัปโหลดได้เฉพาะตัวที่ไฟล์ไม่เกินเพดาน ไม่มีข้อยกเว้น
    assert.equal(item.guildUpload, item.uploadBytes <= DISCORD_EMOJI_MAX_BYTES, item.id);
  }
  assert.equal(SHOP_ANIMATED_EMOJI.length, 31);
});

test('ตัวที่ทั้ง gif และ webp เกินเพดานมี 13 ตัว บอกขนาดตรงและไม่อยู่ในชุดอัปโหลด', () => {
  const overCap = {
    cat: 577926, cat_heart: 740766, party: 304340, gift: 571536,
    star: 276736, star_struck: 580418, coin: 1002042, cart: 511652,
    robot: 340568, crown: 530106, boom: 410202, love_face: 443836,
    celebrate: 534632,
  };
  const shopIds = new Set(SHOP_ANIMATED_EMOJI.map((item) => item.id));
  for (const [id, bytes] of Object.entries(overCap)) {
    assert.equal(animatedEmojiById(id)?.uploadBytes, bytes, id);
    assert.equal(animatedEmojiById(id)?.guildUpload, false, id);
    assert.ok(!shopIds.has(id), id);
  }
  assert.equal(ANIMATED_EMOJI.filter((item) => !item.guildUpload).length, 13);
});

test('แผนอัปโหลด: มีเดิม 2 ตัว ช่องว่างพอ ต้องอัปโหลดที่เหลือ 29 ตัว ตัวหลักก่อน', () => {
  const plan = planShopEmojiUpload(
    SHOP_ANIMATED_EMOJI,
    ['meovv_ticket', 'meovv_sparkles'],
    { canCreate: true, slotsLeft: 48 },
  );
  assert.equal(plan.total, 31);
  assert.equal(plan.existing, 2);
  assert.equal(plan.toUpload.length, 29);
  assert.deepEqual(
    plan.toUpload.slice(0, 4).map((item) => item.id),
    ['money', 'package', 'check', 'free'],
  );
  assert.equal(plan.skippedFull, 0);
  assert.equal(plan.skippedNoPermission, 0);
});

test('แผนอัปโหลด: ไม่มีสิทธิ์หรือช่องเต็ม ข้ามพร้อมเหตุผล ไม่เงียบเป็น 0 ตัว', () => {
  const noPerm = planShopEmojiUpload(
    SHOP_ANIMATED_EMOJI, ['meovv_ticket', 'meovv_sparkles'],
    { canCreate: false, slotsLeft: 48 },
  );
  assert.equal(noPerm.toUpload.length, 0);
  assert.equal(noPerm.skippedNoPermission, 29);

  const full = planShopEmojiUpload(
    SHOP_ANIMATED_EMOJI, ['meovv_ticket', 'meovv_sparkles'],
    { canCreate: true, slotsLeft: 3 },
  );
  assert.equal(full.toUpload.length, 3);
  assert.equal(full.skippedFull, 26);

  const text = shopEmojiSummaryTh({
    uploaded: 0, existing: 2, skippedFailed: 29, registryLoaded: true,
    firstFailureTh: 'เงินบิน: Discord ปฏิเสธ รหัส 50013',
  });
  assert.match(text, /อัปโหลดใหม่ 0 ตัว/);
  assert.match(text, /ตัวแรกที่พลาด: เงินบิน/);
  assert.match(text, /CC BY 4\.0/);
});

test('ปุ่มจากโมดูลอื่นได้อิโมจิเคลื่อนไหวประจำเซิร์ฟเวอร์ตอนส่ง', () => {
  const guildEmojis = [
    { name: 'meovv_sparkles', id: '111', animated: true },
    { name: 'meovv_package', id: '222', animated: true },
    { name: 'meovv_ticket', id: '333', animated: false },
  ];
  const payload = {
    components: [{
      components: [
        { custom_id: 'cc_open:123', emoji: '✨' },
        { custom_id: 'xm_buy:100:5', emoji: '🎁' },
        // ตัวนิ่งชื่อตรงไม่นับ ปล่อยอิโมจิเดิมไว้
        { custom_id: 'meovv_ticket_open:ติดต่อสอบถาม', emoji: '🎫' },
        { custom_id: 'ปุ่มอื่น', emoji: '🏠' },
      ],
    }],
  };
  applyGuildShopEmojiToPayload(payload, guildEmojis);
  const [open, buy, ticket, other] = payload.components[0].components;
  assert.deepEqual(open.emoji, { id: '111', name: 'meovv_sparkles', animated: true });
  assert.deepEqual(buy.emoji, { id: '222', name: 'meovv_package', animated: true });
  assert.equal(ticket.emoji, '🎫');
  assert.equal(other.emoji, '🏠');

  // ปุ่มแบบ discord.js builder ใช้ setEmoji ให้
  const builder = {
    data: { custom_id: 'cc_daily:123' },
    emojiSet: null,
    setEmoji(value) { this.emojiSet = value; return this; },
  };
  applyGuildShopEmojiToPayload(
    { components: [{ components: [builder] }] },
    [{ name: 'meovv_free', id: '444', animated: true }],
  );
  assert.deepEqual(builder.emojiSet, { id: '444', name: 'meovv_free', animated: true });
});

test('ทะเบียนเอกสารมีครบ 44 ตัว พร้อมผู้สร้าง สัญญา และขนาด', () => {
  const doc = readFileSync(new URL('../docs/ASSET-REGISTRY.md', import.meta.url), 'utf8');
  for (const item of ANIMATED_EMOJI) {
    const row = doc.split('\n').find((line) => line.startsWith(`| \`${item.id}\` |`));
    assert.ok(row, item.id);
    assert.match(row, /Google Noto Animated Emoji/, item.id);
    assert.match(row, /CC BY 4\.0/, item.id);
    assert.ok(row.includes(item.uploadBytes.toLocaleString('en-US')), `${item.id} ${row}`);
    assert.ok(row.includes(item.label), item.id);
    assert.ok(row.includes(item.use), item.id);
    if (item.guildUpload) assert.ok(row.includes(`meovv_${item.id}`), item.id);
  }
});

test('หน้าเว็บดึงอิโมจิจากทะเบียนกลางตัวเดียว ไม่ฮาร์ดโค้ดรายการแยก', () => {
  const freeLibrary = readFileSync(
    new URL('../src/components/FreeLibrary.tsx', import.meta.url), 'utf8');
  assert.match(freeLibrary, /ANIMATED_EMOJI_LIST\.map/);
  assert.match(freeLibrary, /ANIMATED_EMOJI_LIST\.length/);
  assert.doesNotMatch(freeLibrary, /fonts\.gstatic\.com/);
  const animated = readFileSync(
    new URL('../src/components/AnimatedEmoji.tsx', import.meta.url), 'utf8');
  assert.match(animated, /from '\.\.\/\.\.\/lib\/animatedEmoji\.js'/);
});

import {
  animatedEmojiDataUri,
  animatedEmojiUploadCandidates,
  sniffAnimatedEmojiFormat,
} from './animatedEmoji.js';

const gifBytes = (frames) => Buffer.concat([
  Buffer.from('GIF89a', 'latin1'),
  ...Array.from({ length: frames }, () => Buffer.from([0x21, 0xf9, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00])),
  Buffer.from([0x3b]),
]);
const webpBytes = (frames) => Buffer.concat([
  Buffer.from('RIFFxxxxWEBPVP8X', 'latin1'),
  Buffer.from('ANIM', 'latin1'),
  ...Array.from({ length: frames }, () => Buffer.from('ANMFxxxxxxxx', 'latin1')),
]);

test('ตรวจไฟล์เคลื่อนไหวจากเนื้อจริง ภาพนิ่งไม่ผ่าน', () => {
  assert.equal(sniffAnimatedEmojiFormat(gifBytes(3)), 'gif');
  assert.equal(sniffAnimatedEmojiFormat(gifBytes(1)), '');
  assert.equal(sniffAnimatedEmojiFormat(webpBytes(2)), 'webp');
  assert.equal(sniffAnimatedEmojiFormat(webpBytes(1)), '');
  assert.equal(sniffAnimatedEmojiFormat(Buffer.from('ไม่ใช่รูปเลยสักนิดเดียว')), '');
  assert.equal(sniffAnimatedEmojiFormat(null), '');
});

test('ไฟล์อัปโหลดเป็น data URI ชนิดตรงเนื้อจริง ไม่ใช่ image/jpg', () => {
  // ต้นเหตุเดิม: ส่ง Buffer ดิบเข้า discord.js แล้วมันติดป้าย image/jpg
  // ให้ทุกไฟล์ Discord เลยเก็บอิโมจิเป็นภาพนิ่ง ปุ่มไม่ขยับ
  assert.match(animatedEmojiDataUri(gifBytes(2)), /^data:image\/gif;base64,/);
  assert.match(animatedEmojiDataUri(webpBytes(2)), /^data:image\/webp;base64,/);
  assert.equal(animatedEmojiDataUri(gifBytes(1)), '');
  assert.doesNotMatch(animatedEmojiDataUri(gifBytes(2)), /image\/jpg/);
});

test('ลำดับไฟล์อัปโหลดลอง GIF ก่อน WebP ทุกตัวในชุดร้านค้า', () => {
  for (const item of SHOP_ANIMATED_EMOJI) {
    const candidates = animatedEmojiUploadCandidates(item.id);
    assert.deepEqual(candidates.map(c => c.format), ['gif', 'webp'], item.id);
    assert.equal(candidates[0].url, animatedEmojiUrl(item.id, 'gif'), item.id);
    assert.equal(candidates[1].url, animatedEmojiUrl(item.id, 'webp'), item.id);
  }
  assert.deepEqual(animatedEmojiUploadCandidates('ไม่มีตัวนี้'), []);
});

test('บอทอัปโหลดด้วย data URI ไม่ส่ง Buffer ดิบเข้า Discord อีก', () => {
  const bot = readFileSync(new URL('../bot/index.js', import.meta.url), 'utf8');
  assert.match(bot, /animatedEmojiDataUri/);
  assert.match(bot, /animatedEmojiUploadCandidates/);
  assert.doesNotMatch(bot, /attachment: buffer/);
});

test('ปุ่มแผงหลัก cp: ทุกทางได้อิโมจิเคลื่อนไหว รวมปุ่มข้างคำอธิบายและเมนูเลือกหมวด', () => {
  const guildEmojis = [
    { name: 'meovv_ticket', id: '333', animated: true },
    { name: 'meovv_package', id: '222', animated: true },
    { name: 'meovv_zap', id: '777', animated: true },
    { name: 'meovv_money', id: '555', animated: true },
    { name: 'meovv_sparkles', id: '111', animated: true },
    { name: 'meovv_eyes', id: '888', animated: true },
  ];
  const owner = '123456789012345678';
  // โครงแผงหลักจริง: ปุ่มเข้าใช้งานอยู่ใน accessory ของ section
  // ปุ่มท้ายแผงอยู่ในแถว เมนูเลือกหมวดตัวเลือกใช้ชื่อระบบเป็นค่า
  const payload = {
    components: [{
      type: 17,
      components: [
        {
          type: 9,
          components: [{ type: 10, content: 'ร้านค้า' }],
          accessory: {
            type: 2, custom_id: `cp:open:${owner}:shop`, emoji: { name: '🛍️' },
          },
        },
        {
          type: 1,
          components: [
            { type: 2, custom_id: `cp:act:${owner}:ticket.open_ticket`, emoji: { name: '🎫' } },
            { type: 2, custom_id: `cp:act:${owner}:shop.my_balance:dup2`, emoji: { name: '👛' } },
            { type: 2, custom_id: `cp:refresh:${owner}:`, emoji: { name: '🔄' } },
            { type: 2, custom_id: `cp:setup:${owner}:`, emoji: { name: '⚡' } },
          ],
        },
        {
          type: 1,
          components: [{
            type: 3,
            custom_id: `cp:pick:${owner}:`,
            options: [
              { label: 'ร้านค้า', value: 'shop', emoji: { name: '🛍️' } },
              { label: 'ตั๋ว', value: 'ticket', emoji: { name: '🎫' } },
            ],
          }],
        },
      ],
    }],
  };
  applyGuildShopEmojiToPayload(payload, guildEmojis);
  const [section, row, selectRow] = payload.components[0].components;
  assert.deepEqual(section.accessory.emoji,
    { id: '222', name: 'meovv_package', animated: true });
  assert.deepEqual(row.components[0].emoji,
    { id: '333', name: 'meovv_ticket', animated: true });
  assert.deepEqual(row.components[1].emoji,
    { id: '555', name: 'meovv_money', animated: true });
  assert.deepEqual(row.components[2].emoji,
    { id: '888', name: 'meovv_eyes', animated: true });
  assert.deepEqual(row.components[3].emoji,
    { id: '777', name: 'meovv_zap', animated: true });
  assert.deepEqual(selectRow.components[0].options[0].emoji,
    { id: '222', name: 'meovv_package', animated: true });
  assert.deepEqual(selectRow.components[0].options[1].emoji,
    { id: '333', name: 'meovv_ticket', animated: true });
});

test('ตัวนิ่งชื่อเดิมไม่นับว่ามีอยู่แล้ว แผนบอกตัวที่ต้องแทนและสรุปบอกผลซ่อม', () => {
  const plan = planShopEmojiUpload(
    SHOP_ANIMATED_EMOJI,
    ['meovv_sparkles'],
    {
      canCreate: true, slotsLeft: 50,
      staticNames: ['meovv_ticket', 'meovv_money', 'ของคนอื่น'],
    },
  );
  assert.equal(plan.existing, 1);
  assert.ok(plan.toUpload.some((item) => item.id === 'ticket'));
  assert.deepEqual(plan.staticToReplace.sort(), ['money', 'ticket']);
  const text = shopEmojiSummaryTh({
    uploaded: 0, existing: 31, repairedStatic: 2, registryLoaded: true,
  });
  assert.match(text, /อัปโหลดใหม่ 0 ตัว/);
  assert.match(text, /มีอยู่แล้ว 31 ตัว/);
  assert.match(text, /แทนตัวนิ่งชื่อเดิม 2 ตัว/);
  const bot = readFileSync(new URL('../bot/index.js', import.meta.url), 'utf8');
  assert.match(bot, /repairStaticShopEmojiDuplicates/);
  assert.match(bot, /botLeaseStillMine/);
});
