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
  // ตัวเลือกเมนูซ้ำอิโมจิกับปุ่มในแผงเดียวกันไม่ได้ ตัวแรกได้ตัวสำรอง
  // ที่ยังว่างในเซิร์ฟเวอร์ ตัวที่สองไม่มีตัวว่างเหลือจึงถอดอิโมจิออก
  assert.deepEqual(selectRow.components[0].options[0].emoji,
    { id: '111', name: 'meovv_sparkles', animated: true });
  assert.equal(selectRow.components[0].options[1].emoji, undefined);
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

import {
  BUTTON_SHOP_EMOJI,
  DSV2_ACTION_EMOJI,
  panelAnimatedImage,
  panelAnimatedImageUrl,
} from './animatedEmoji.js';
import { buildCatalogPayload } from './discordStoreV2.js';

test('ภาพใหญ่หัวแผงเป็นแบนเนอร์เมืองลอยฟ้า อิโมจิประจำแผงอยู่รูปย่อเล็ก', () => {
  // GIF อิโมจิ 512 จุดภาพขยายเต็มแถบแล้วเบลอ ภาพใหญ่จึงเป็นแบนเนอร์
  // 1200×400 จากทะเบียนภาพฟรีมีสิทธิ์ อิโมจิขยับในรูปย่อเล็กแทน
  const shop = panelAnimatedImage('shop');
  assert.equal(shop.emojiId, 'cart');
  assert.match(shop.url, /images\.pexels\.com/);
  assert.match(shop.url, /w=1200&h=400/);
  assert.doesNotMatch(shop.url, /notoemoji/);
  assert.equal(shop.thumbnailUrl,
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f6d2/512.gif');
  assert.match(shop.credit, /Google \(Noto Animated Emoji\)/);
  assert.match(shop.credit, /CC BY 4\.0/);
  assert.equal(panelAnimatedImage('role_shop').emojiId, 'crown');
  assert.doesNotMatch(panelAnimatedImageUrl('role_shop'), /notoemoji/);
  assert.match(panelAnimatedImage('role_shop').thumbnailUrl, /1f451\/512\.gif$/);
  assert.equal(panelAnimatedImage('simulated').emojiId, 'dice');
  assert.match(panelAnimatedImage('simulated').thumbnailUrl, /1f3b2\/512\.gif$/);
  // แผงชนิดใหม่ที่ยังไม่ลงตารางตกไปแบนเนอร์หลัก ไม่ปล่อยหัวแผงว่าง
  assert.match(panelAnimatedImageUrl('แผงที่ไม่มี'), /16383427/);
});

test('แผงร้านในแชทตั้งต้นใช้แบนเนอร์เมืองลอยฟ้า เจ้าของตั้งภาพเองไว้คงภาพเดิม', () => {
  const ownerId = '123456789012345678';
  const fallback = buildCatalogPayload({ products: [], ownerId });
  const fallbackText = JSON.stringify(fallback);
  assert.match(fallbackText, /2797789/);
  assert.match(fallbackText, /w=1200&h=400/);
  assert.doesNotMatch(fallbackText, /notoemoji/);
  assert.match(fallbackText, /CC BY 4\.0/);
  const own = buildCatalogPayload({
    products: [], ownerId, bannerUrl: 'https://example.com/my-banner.png',
  });
  const ownText = JSON.stringify(own);
  assert.match(ownText, /example\.com\/my-banner\.png/);
  assert.doesNotMatch(ownText, /2797789/);
});

test('ปุ่มร้านในแชท ปุ่มโหมดจำลอง และปุ่มออเดอร์ยศ ได้อิโมจิเคลื่อนไหวครบสามชุด', () => {
  const guildEmojis = SHOP_ANIMATED_EMOJI.map((item, i) => ({
    name: item.guildName, id: String(1000 + i), animated: true,
  }));
  const owner = '123456789012345678';
  const payload = {
    components: [{ components: [
      { custom_id: `dsv2:add:${owner}:p1`, emoji: { name: '🛒' } },
      { custom_id: `dsv2:checkout:${owner}:`, emoji: { name: '💳' } },
      { custom_id: `dsv2:test_order:${owner}:`, emoji: { name: '🧪' } },
      { custom_id: 'meovv_test_panel', label: 'แผงจำลอง' },
      { custom_id: 'meovv_test_daily', label: 'รับเหรียญจำลองรายวัน' },
      { custom_id: 'meovv_test_role_buy_new', label: 'ซื้อจำลองรอบใหม่' },
      { custom_id: 'meovv_test_decide:TEST-1:approve', label: 'อนุมัติ (แอดมิน)' },
      { custom_id: 'meovv_test_decide:TEST-1:reject', label: 'ปฏิเสธ (แอดมิน)' },
      { custom_id: 'meovv_roleorder_admin', label: 'แอดมิน: ออเดอร์ยศค้าง' },
      { custom_id: 'meovv_roleorder_close:MV-1', label: 'ปิดออเดอร์ มอบยศให้เลย' },
      { custom_id: 'meovv_roleorder_refund:MV-1', label: 'คืนเงินเข้ากระเป๋าเซิร์ฟ' },
      { custom_id: 'meovv_roleshop_buy:item1', label: 'ซื้อด้วยยอดเงิน' },
      {
        custom_id: 'meovv_roleshop_pick',
        options: [{ label: 'ยศทอง (100฿)', value: 'item1' }],
      },
      {
        custom_id: 'meovv_roleorder_pick',
        options: [{ label: 'MV-1 · 100฿', value: 'MV-1' }],
      },
      {
        custom_id: `dsv2:pick:${owner}:`,
        options: [{ label: 'สินค้า — ฿100', value: 'p1' }],
      },
    ] }],
  };
  applyGuildShopEmojiToPayload(payload, guildEmojis);
  const rows = payload.components[0].components;
  const nameOf = (node) => node.emoji?.name;
  assert.equal(nameOf(rows[0]), 'meovv_package');
  assert.equal(nameOf(rows[1]), 'meovv_money');
  assert.equal(nameOf(rows[2]), 'meovv_dice');
  // อิโมจิซ้ำในแผงเดียวกันไม่ได้ ตัวที่มาทีหลังได้ตัวสำรองที่ยังว่าง
  const allNames = rows.map(row => row.emoji?.name || row.options?.[0]?.emoji?.name);
  assert.equal(new Set(allNames).size, allNames.length, allNames.join(' '));
  for (const row of rows) {
    const emoji = row.emoji || row.options?.[0]?.emoji;
    assert.equal(emoji.animated, true, row.custom_id);
  }
});

test('ตัวที่จับคู่ให้ปุ่มทุกตัวอัปโหลดเข้าเซิร์ฟเวอร์ได้จริง ไม่มีตัวเกินเพดานหลุดมา', () => {
  const shopIds = new Set(SHOP_ANIMATED_EMOJI.map((item) => item.id));
  for (const [key, emojiId] of Object.entries(BUTTON_SHOP_EMOJI)) {
    assert.ok(shopIds.has(emojiId), `${key} -> ${emojiId}`);
  }
  for (const [key, emojiId] of Object.entries(DSV2_ACTION_EMOJI)) {
    assert.ok(shopIds.has(emojiId), `dsv2 ${key} -> ${emojiId}`);
  }
});

test('ตัวเคลื่อนไหวเดิมครบ 31 ตัวไม่อัปโหลดซ้ำ ตัวนิ่งชื่อเดิมถูกแทนตามแผน', () => {
  const allNames = SHOP_ANIMATED_EMOJI.map((item) => item.guildName);
  const complete = planShopEmojiUpload(SHOP_ANIMATED_EMOJI, allNames, {
    canCreate: true, canManage: true, slotsLeft: 50,
  });
  assert.equal(complete.existing, 31);
  assert.equal(complete.toUpload.length, 0);
  assert.deepEqual(complete.staticToReplace, []);
  // ชื่อเดิมแต่เป็นภาพนิ่ง: ไม่นับว่ามีอยู่ ต้องอัปโหลดตัวเคลื่อนไหวทับ
  const withStatic = planShopEmojiUpload(
    SHOP_ANIMATED_EMOJI,
    allNames.filter((name) => name !== 'meovv_ticket'),
    { canCreate: true, canManage: true, slotsLeft: 50, staticNames: ['meovv_ticket'] },
  );
  assert.equal(withStatic.existing, 30);
  assert.deepEqual(withStatic.toUpload.map((item) => item.id), ['ticket']);
  assert.deepEqual(withStatic.staticToReplace, ['ticket']);
  assert.equal(withStatic.staticBlockedNoManage, 0);
});

test('ขาดสิทธิ์สร้างกับขาดสิทธิ์จัดการแยกเหตุกันชัดในแผนและสรุป', () => {
  const noCreate = planShopEmojiUpload(SHOP_ANIMATED_EMOJI, [], {
    canCreate: false, canManage: true, slotsLeft: 50,
  });
  assert.equal(noCreate.skippedNoPermission, 31);
  assert.equal(noCreate.staticBlockedNoManage, 0);
  const noManage = planShopEmojiUpload(
    SHOP_ANIMATED_EMOJI,
    SHOP_ANIMATED_EMOJI.map((item) => item.guildName)
      .filter((name) => name !== 'meovv_money'),
    {
      canCreate: true, canManage: false, slotsLeft: 50,
      staticNames: ['meovv_money'],
    },
  );
  assert.equal(noManage.skippedNoPermission, 0);
  assert.deepEqual(noManage.staticToReplace, ['money']);
  assert.equal(noManage.staticBlockedNoManage, 1);

  const createText = shopEmojiSummaryTh({
    uploaded: 0, existing: 0, skippedNoPermission: 31, registryLoaded: true,
  });
  assert.match(createText, /ไม่มีสิทธิ์สร้างการแสดงความรู้สึก/);
  const manageText = shopEmojiSummaryTh({
    uploaded: 1, existing: 30, repairBlockedNoManage: 1, registryLoaded: true,
  });
  assert.match(manageText, /ลบตัวนิ่งชื่อเดิมไม่ได้ 1 ตัวเพราะบอทยังไม่มีสิทธิ์จัดการการแสดงความรู้สึก/);
  assert.doesNotMatch(manageText, /ไม่มีสิทธิ์สร้าง/);
  // ดึงรายการสดพลาดต้องบอกในสรุป ไม่ใช้แคชเงียบ ๆ
  const fetchText = shopEmojiSummaryTh({
    uploaded: 0, existing: 31, registryLoaded: true, fetchFailed: true,
  });
  assert.match(fetchText, /ดึงรายการอิโมจิจาก Discord ไม่สำเร็จ/);
});

test('ชนิดไฟล์ใน data URI ตรงเนื้อจริงทั้ง GIF และ WebP ไม่สลับป้ายกัน', () => {
  assert.match(animatedEmojiDataUri(gifBytes(2)), /^data:image\/gif;base64,R0lGOD/);
  assert.doesNotMatch(animatedEmojiDataUri(webpBytes(2)), /image\/gif/);
  assert.match(animatedEmojiDataUri(webpBytes(2)), /^data:image\/webp;base64,/);
});

test('แผงร้านยศกับแผงโหมดจำลองใช้ภาพเคลื่อนไหวและชื่อปุ่มหลักไม่มีอิโมจิธรรมดานำ', () => {
  const roleShop = readFileSync(
    new URL('../bot/XM_SYSTEM/RoleShop.js', import.meta.url), 'utf8');
  assert.doesNotMatch(roleShop, /panelImageUrl\('shop'\)/);
  assert.match(roleShop, /1f451\/512\.gif/);
  assert.match(roleShop, /CC BY 4\.0/);
  for (const label of [
    'เติมซองอั่งเปา', 'เช็กยอดเงิน', 'โอนจากกระเป๋าเว็บ',
    'ซื้อยศจำลอง (เครดิตจำลอง)', 'สร้างออเดอร์จำลอง', 'แอดมิน: ออเดอร์ยศค้าง',
    'ค้นด้วยเลขอ้างอิง', 'รีเฟรชรายการ', 'ปิดออเดอร์ มอบยศให้เลย',
  ]) {
    assert.ok(roleShop.includes(`.setLabel('${label}')`), label);
  }
  const testMode = readFileSync(
    new URL('../bot/XM_SYSTEM/TestMode.js', import.meta.url), 'utf8');
  assert.match(testMode, /1f3b2\/512\.gif/);
  assert.match(testMode, /\.setImage\(SIMULATED_PANEL_IMAGE_URL\)/);
  assert.match(testMode, /1f431\/512\.gif/);
  assert.match(testMode, /\.setThumbnail\(SIMULATED_PANEL_THUMBNAIL_URL\)/);
  assert.match(testMode, /CC BY 4\.0/);
  for (const label of [
    'รับเหรียญจำลองรายวัน', 'เปิดซองจำลอง', 'สร้างออเดอร์จำลอง',
    'ซื้อยศจำลอง (เครดิตจำลอง)', 'เติมเหรียญให้สมาชิก',
    'อนุมัติสลิปจำลอง', 'ปฏิเสธสลิปจำลอง', 'รีเฟรชสถานะ',
    'กลับไปแผงจำลอง', 'ส่งสลิปจำลอง', 'ยกเลิกออเดอร์จำลอง',
  ]) {
    assert.ok(testMode.includes(`'${label}'`), label);
  }
});

test('แบนเนอร์หัวแผงครบทุกแผงหลัก อิโมจิประจำแผงอยู่รูปย่อเล็ก', () => {
  const expectedThumb = {
    verify: /1f512\/512\.gif$/, ticket: /1f39f\/512\.gif$/,
    cards: /2728\/512\.gif$/, welcome: /1f496\/512\.gif$/,
    guide: /1f4a1\/512\.gif$/, main: /1f4c8\/512\.gif$/,
  };
  for (const [panel, pattern] of Object.entries(expectedThumb)) {
    assert.doesNotMatch(panelAnimatedImageUrl(panel), /notoemoji/, panel);
    assert.match(panelAnimatedImageUrl(panel), /(w=1200&h=400|\/1280px-)/, panel);
    assert.match(panelAnimatedImage(panel).thumbnailUrl, pattern, panel);
    assert.match(panelAnimatedImage(panel).credit, /CC BY 4\.0/);
  }
});

// อาการกดจริง 2.56.0: ปุ่มแผงจำลองเก่าได้ตัวเคลื่อนไหวแล้ว
// แต่ชื่อปุ่มยังฝังอิโมจิธรรมดา เห็นซ้ำสองตัวบนปุ่มเดียว
test('ใส่ตัวเคลื่อนไหวแล้วถอดอิโมจิธรรมดาหน้าชื่อปุ่ม ไม่ซ้ำ', () => {
  const payload = { components: [{ type: 1, components: [
    { type: 2, custom_id: 'meovv_test_daily', label: '🎁 รับเหรียญจำลองรายวัน', emoji: { name: '🎁' } },
    { type: 2, custom_id: 'meovv_test_pack', label: '🐾 เปิดซองจำลอง' },
    { type: 2, custom_id: 'meovv_test_on', label: '▶️ เปิดโหมดจำลอง' },
    { type: 2, custom_id: 'meovv_test_reject', label: '✖️ ปฏิเสธสลิปจำลอง' },
    { type: 2, custom_id: 'cp:home:123:', label: '⬅️ กลับแผงหลัก' },
  ] }] };
  const guildEmojis = ['meovv_free', 'meovv_sparkles', 'meovv_zap', 'meovv_x', 'meovv_rocket']
    .map((name, i) => ({ id: String(100 + i), name, animated: true }));
  applyGuildShopEmojiToPayload(payload, guildEmojis);
  assert.deepEqual(
    payload.components[0].components.map(b => b.label),
    ['รับเหรียญจำลองรายวัน', 'เปิดซองจำลอง', 'เปิดโหมดจำลอง', 'ปฏิเสธสลิปจำลอง', 'กลับแผงหลัก']);
  for (const b of payload.components[0].components) {
    assert.equal(b.emoji.animated, true, b.custom_id);
  }
  // เซิร์ฟเวอร์ยังไม่มีตัวขยับ ชื่อเดิมต้องอยู่ครบ ไม่ถอดทิ้งเฉย ๆ
  const still = { components: [{ type: 1, components: [
    { type: 2, custom_id: 'meovv_test_daily', label: '🎁 รับเหรียญจำลองรายวัน' },
  ] }] };
  applyGuildShopEmojiToPayload(still, []);
  assert.equal(still.components[0].components[0].label, '🎁 รับเหรียญจำลองรายวัน');
});

test('แบนเนอร์หัวแผงครบแผงคำถามบ่อย กัน raid ลบห้อง เลือกแบบ', () => {
  const expectedThumb = {
    control: /1f4c8\/512\.gif$/, faq: /2757\/512\.gif$/,
    antiraid: /26a0\/512\.gif$/, cleanup: /274c\/512\.gif$/,
    template: /1f680\/512\.gif$/,
  };
  for (const [panel, pattern] of Object.entries(expectedThumb)) {
    assert.doesNotMatch(panelAnimatedImageUrl(panel), /notoemoji/, panel);
    assert.match(panelAnimatedImage(panel).thumbnailUrl, pattern, panel);
    assert.match(panelAnimatedImage(panel).credit, /CC BY 4\.0/);
  }
});
