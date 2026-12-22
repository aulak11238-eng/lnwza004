import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildCatalogPayload } from './discordStoreV2.js';
import {
  buildControlPanelPayload, buildStarterGuidePayload, buildSystemPanelPayload
} from './controlPanel.js';
import { assessBotPanelStaleness, classifyBotPanelMessage } from './panelDedupe.js';

const require = createRequire(import.meta.url);
const home = require('../bot/XM_EM/XM_HoMe.js');
const RoleShop = require('../bot/XM_SYSTEM/RoleShop.js');
const { toComponentsV2 } = require('../bot/componentsV2.js');

const OWNER = '123456789012345678';
const NOTO_GIF = /^https:\/\/fonts\.gstatic\.com\/s\/e\/notoemoji\/latest\/[0-9a-f]+\/512\.gif$/;
const CAT_GALAXY = 'https://images.pexels.com/photos/16383427/pexels-photo-16383427/free-photo-of-a-cat-in-front-of-galaxy-background.jpeg?auto=compress&cs=tinysrgb&w=1200&h=400&fit=crop';

// แยกภาพใหญ่ในแกลเลอรีออกจากรูปย่อเล็กข้างหัวข้อ
const galleryUrls = payload => {
  const urls = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (node.type === 12) urls.push(...(node.items || []).map(item => item.media.url));
    walk(node.components);
    walk(node.accessory);
  };
  walk(payload.components);
  return urls;
};
const thumbnailUrls = payload => {
  const urls = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (node.type === 11) urls.push(node.media.url);
    walk(node.components);
    walk(node.accessory);
  };
  walk(payload.components);
  return urls;
};
const assertBannerPanel = (payload, label) => {
  const gallery = galleryUrls(payload);
  assert.ok(gallery.length >= 1, `${label} ต้องมีแบนเนอร์ภาพใหญ่`);
  for (const url of gallery) {
    assert.doesNotMatch(url, /notoemoji/, `${label} ภาพใหญ่ห้ามเป็นอิโมจิยักษ์ ${url}`);
    // Pexels ครอป 1200×400 ส่วน Wikimedia เสิร์ฟขนาดมาตรฐาน 1280px
    assert.match(url, /(w=1200&h=400|\/1280px-)/, `${label} แบนเนอร์ต้องขนาดพอดีแถบ ${url}`);
  }
  const thumbs = thumbnailUrls(payload);
  assert.ok(thumbs.length >= 1, `${label} ต้องมีรูปย่อเล็กขยับ`);
  assert.ok(thumbs.every(url => NOTO_GIF.test(url)), `${label} ${thumbs.join(' ')}`);
  assert.match(JSON.stringify(payload), /CC BY 4\.0/, label);
};

// อาการเดิม: ภาพหัวเป็น GIF อิโมจิ Google Noto ขยายเต็มแถบแล้วเบลอ
// ค่าภาพเก่าของระบบไม่นับเป็นภาพเจ้าของ แผงหน้าร้านใช้แบนเนอร์
// เมืองลอยฟ้าจากทะเบียนภาพฟรี รูปย่อเล็กเป็นตะกร้าเคลื่อนไหวแทน
test('ค่าภาพเก่าของระบบไม่นับเป็นภาพเจ้าของ แผงหน้าร้านใช้แบนเนอร์เมืองลอยฟ้า', () => {
  assert.equal(typeof home.ownerPanelImageUrl, 'function');
  for (const legacy of [
    '/file_000000002e048211a5d7d52644cd252e.gif',
    '/meovv-galaxy.jpg',
    '/banner/home-mascot.png?w=1200&h=400',
    '/brand/cover.png',
    CAT_GALAXY,
    `${CAT_GALAXY}&v=2`
  ]) {
    assert.equal(home.ownerPanelImageUrl(legacy), '', legacy);
  }
  // ภาพที่เจ้าของตั้งเองจากข้างนอกจริงยังใช้ตามเดิม
  assert.equal(
    home.ownerPanelImageUrl('https://example.com/my-shop.gif'),
    'https://example.com/my-shop.gif');
  assertBannerPanel(toComponentsV2(home.HomePanel()), 'หน้าร้าน');
});

test('ภาพสำรองหัวแผงทุกทางเป็นแบนเนอร์เมืองลอยฟ้า ไม่ตกไปอิโมจิยักษ์', () => {
  assert.match(home.panelBannerUrl(), /w=1200&h=400/);
  assert.doesNotMatch(home.panelBannerUrl(), /notoemoji/);
  for (const panel of ['main', 'shop', 'ticket', 'welcome', 'verify', 'cards', 'guide', 'ไม่มีแผงนี้']) {
    assert.match(home.panelImageUrl(panel), /(w=1200&h=400|\/1280px-)/, panel);
    assert.doesNotMatch(home.panelImageUrl(panel), /notoemoji/, panel);
  }
  assert.doesNotMatch(home.ticketPanelImageUrl(), /notoemoji/);
  assert.match(home.resolveImageUrl('/ไม่มีไฟล์นี้.png'), /w=1200&h=400/);
  // อิโมจิประจำแผงอยู่รูปย่อเล็ก
  assert.match(home.panelThumbnailUrl('ticket'), /1f39f\/512\.gif$/);
  assert.match(home.panelThumbnailUrl('shop'), /1f6d2\/512\.gif$/);
});

test('แผงร้านในแชทได้แบนเนอร์แม้ค่าภาพเดิมเป็นภาพตั้งต้นของระบบ', () => {
  for (const bannerUrl of ['', CAT_GALAXY, '/file_000000002e048211a5d7d52644cd252e.gif']) {
    const payload = buildCatalogPayload({ products: [], ownerId: OWNER, bannerUrl });
    const gallery = galleryUrls(payload);
    assert.equal(gallery.length, 1, bannerUrl);
    assert.doesNotMatch(gallery[0], /notoemoji/, bannerUrl);
    assert.match(gallery[0], /w=1200&h=400/, bannerUrl);
    assert.match(JSON.stringify(payload), /CC BY 4\.0/);
  }
});

test('แผงหลัก แผงย่อย และคู่มือมีแบนเนอร์กับรูปย่อขยับเองโดยผู้เรียกไม่ต้องส่งภาพ', () => {
  const payloads = [
    ['แผงหลัก', buildControlPanelPayload({ ownerId: OWNER })],
    ...['shop', 'verify', 'ticket', 'cat', 'support', 'ai', 'guard', 'settings']
      .map(systemId => [systemId,
        buildSystemPanelPayload({ systemId, ownerId: OWNER, isAdmin: true })]),
    ['คู่มือ', buildStarterGuidePayload({ guide: { titleTh: 'คู่มือเริ่มต้น', lines: [] } })]
  ];
  for (const [label, payload] of payloads) assertBannerPanel(payload, label);
  // ผู้เรียกส่งภาพตั้งต้นของระบบหรือ GIF อิโมจิมาเป็นภาพใหญ่
  // ต้องถูกแทนด้วยแบนเนอร์เมืองลอยฟ้า ไม่โชว์อิโมจิยักษ์เบลอ
  for (const bannerUrl of [CAT_GALAXY,
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4c8/512.gif']) {
    assertBannerPanel(
      buildControlPanelPayload({ ownerId: OWNER, bannerUrl }), bannerUrl);
  }
});

// แผงเก่าที่ยังส่ง GIF อิโมจิเป็นภาพใหญ่มาจากโมดูลอื่น ตัวแปลงกลาง
// สลับเป็นแบนเนอร์ให้เอง อิโมจิย้ายไปรูปย่อเล็ก เครดิตยังอยู่ครบ
test('ตัวแปลงกลางสลับอิโมจิยักษ์เป็นแบนเนอร์ อิโมจิไปอยู่รูปย่อเล็ก', () => {
  const payload = toComponentsV2({
    embeds: [{
      title: 'ร้านยศ',
      description: 'เลือกยศที่อยากได้',
      image: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f451/512.gif' }
    }]
  });
  assertBannerPanel(payload, 'ตัวแปลงกลาง');
  assert.match(thumbnailUrls(payload)[0], /1f451\/512\.gif$/);
  // แผง V2 ที่ประกอบมาเองแล้ววางอิโมจิในแกลเลอรี ก็ถูกสลับเช่นกัน
  const v2 = toComponentsV2({
    flags: 32768,
    components: [{ type: 17, components: [
      { type: 12, items: [{ media: {
        url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f451/512.gif' } }] },
      { type: 9, components: [{ type: 10, content: 'ร้านยศ' }],
        accessory: { type: 11, media: {
          url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f451/512.gif' } } }
    ] }]
  });
  assert.doesNotMatch(galleryUrls(v2)[0], /notoemoji/);
  assert.match(thumbnailUrls(v2)[0], /1f451\/512\.gif$/);
});

// แผงร้านยศตอนเปิดโหมดจำลองมีปุ่ม meovv_test_* ปนอยู่ เดิมตัวจำแนก
// ตีเป็นแผงโหมดจำลอง แล้วรอบรีเฟรชจะประกอบแผงจำลองไปแก้ทับแทน
test('แผงร้านยศโหมดจำลองจำแนกเป็นร้านยศและไม่ถูกตัดสินว่าเก่า', () => {
  const payload = toComponentsV2(RoleShop.RoleShopPanel(OWNER, {
    roleShopItems: [{ roleId: '123456789012345679', title: 'ยศตัวอย่าง', price: 59 }],
    walletPhone: '',
    testMode: true
  }));
  assertBannerPanel(payload, 'ร้านยศ');
  const message = {
    id: '111111111111111111', author: { id: '999999999999999999' },
    flags: 32768, components: payload.components, embeds: []
  };
  assert.equal(classifyBotPanelMessage(message, '999999999999999999'), 'roleshop');
  const assessed = assessBotPanelStaleness(message, { botUserId: '999999999999999999' });
  assert.equal(assessed.stale, false, assessed.reasonsTh.join(' / '));
  assert.doesNotMatch(assessed.currentImageUrl, /notoemoji/);
  assert.match(assessed.currentImageUrl, /(w=1200&h=400|\/1280px-)/);
});

// รุ่น 2.58.2: ภาพหัวบอลลูนซีดไม่ใช่เมืองลอยฟ้า แผงหลักต้องมีแบนเนอร์
// เมือง/แสงเหนือเสมอ และปุ่มแผงเก่าที่มีอิโมจิกำหนดเองอยู่แล้วต้องไม่เหลือ
// อิโมจิธรรมดาซ้ำหน้าชื่อ
test('2.58.2 แบนเนอร์ทุกแผงไม่ใช่บอลลูน แผงหลักมีแบนเนอร์ อิโมจิไม่ซ้ำ', async () => {
  const { PANEL_IMAGE_KEYS, PANEL_BANNER_URL, panelImageUrl } = await import('./freeImages.js');
  const { panelAnimatedImage, applyGuildShopEmojiToPayload } = await import('./animatedEmoji.js');
  for (const [panel, key] of Object.entries(PANEL_IMAGE_KEYS)) {
    assert.notEqual(key, 'balloonCity', `${panel} ยังใช้ภาพบอลลูน`);
    assert.doesNotMatch(panelImageUrl(panel), /26131289/, panel);
  }
  assert.doesNotMatch(PANEL_BANNER_URL, /26131289/);
  assert.doesNotMatch(panelImageUrl('ไม่รู้จัก'), /26131289/);
  const main = panelAnimatedImage('main');
  assert.ok(main?.bannerUrl, 'แผงหลักต้องมีแบนเนอร์เสมอ');
  assert.doesNotMatch(main.bannerUrl, /26131289/);
  assert.match(main.credit, /CC BY 4\.0/);
  assert.ok(panelAnimatedImage('ชนิดใหม่ไม่รู้จัก')?.bannerUrl, 'แผงไม่รู้จักต้องตกไปแบนเนอร์หลัก');
  const payload = buildControlPanelPayload({ guildName: 'เมืองลอยฟ้า' });
  assertBannerPanel(payload, 'แผงหลัก');
  assert.doesNotMatch(JSON.stringify(galleryUrls(payload)), /26131289/);
  const old = { components: [{ type: 1, components: [
    { type: 2, custom_id: 'unknown_old_btn', label: '🛒 เปิดร้าน', emoji: { name: 'meovv_cart', id: '111', animated: true } },
  ] }] };
  applyGuildShopEmojiToPayload(old, [{ name: 'meovv_cart', id: '111', animated: true }]);
  assert.equal(old.components[0].components[0].label, 'เปิดร้าน');
});

// รุ่น 2.58.3: แผงเก่าที่ค้างภาพเมืองจริงเทาหม่น บอลลูนซีด หรือฟ้าชมพูซีด
// ต้องถูกตัดสินว่าเก่าและเข้าแผนรีเฟรชเอง ไม่ค้างภาพเดิมเพราะภาพนั้น
// ยังอยู่ในทะเบียน ส่วนแผงที่ภาพหัวตรงภาพประจำระบบแล้วไม่รีเฟรชซ้ำ
test('2.58.3 แผงเก่าค้างภาพเมืองจริงเทาหม่นต้องรีเฟรช ภาพประจำระบบแล้วไม่ซ้ำ', async () => {
  const { panelImageUrl, panelImageCredit } = await import('./freeImages.js');
  const { planPanelRefresh } = await import('./panelDedupe.js');
  const retiredUrls = [
    'https://images.pexels.com/photos/32339581/pexels-photo-32339581/free-photo-of-dramatic-skyline-view-of-bangkok-cityscape.jpeg?auto=compress&cs=tinysrgb&w=1200&h=400&fit=crop',
    'https://images.pexels.com/photos/26131289/pexels-photo-26131289/free-photo-of-hot-air-balloon-flying-in-sky.jpeg?auto=compress&cs=tinysrgb&w=1200&h=400&fit=crop',
    'https://images.pexels.com/photos/4534134/pexels-photo-4534134.jpeg?auto=compress&cs=tinysrgb&w=1200&h=400&fit=crop'
  ];
  for (const url of retiredUrls) {
    const message = {
      id: '111111111111111111', author: { id: '999999999999999999' }, flags: 32768,
      createdTimestamp: 1,
      components: [{ type: 17, components: [
        { type: 12, items: [{ media: { url } }] },
        { type: 9, components: [{ type: 10, content: 'คู่มือเริ่มต้น' }],
          accessory: { type: 11, media: {
            url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4a1/512.gif' } } },
        { type: 1, components: [
          { type: 2, custom_id: 'meovv_panel_main', label: 'เปิดแผงหลัก' },
          { type: 3, custom_id: 'cp_interest:shop' }
        ] }
      ] }],
      embeds: []
    };
    const assessed = assessBotPanelStaleness(message, { botUserId: '999999999999999999' });
    assert.equal(assessed.kind, 'guide', url);
    assert.equal(assessed.stale, true, url);
    assert.ok(assessed.reasons.includes('stale_banner'), `${url} ${assessed.reasons}`);
    assert.equal(assessed.currentImageUrl, panelImageUrl('guide', 1200, 400));
    assert.equal(planPanelRefresh([message], { botUserId: '999999999999999999' }).refresh.length, 1, url);
    const fresh = structuredClone(message);
    fresh.components[0].components[0].items[0].media.url = panelImageUrl('guide', 1200, 400);
    fresh.components[0].components.push({ type: 10, content: panelImageCredit('guide') });
    assert.equal(assessBotPanelStaleness(fresh, { botUserId: '999999999999999999' }).stale, false, url);
  }
});
