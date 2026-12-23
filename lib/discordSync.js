// discordSync.js — ตัวช่วยซิงก์ฝั่ง Discord จากผลใช้งานจริงบนเซิร์ฟเวอร์ใช้งาน
//
// แก้ห้าอาการที่เจอจริง:
// 1) ข้อความออเดอร์จำลองในห้องสาธารณะค้างสถานะเดิมหลังแอดมินตัดสิน
// 2) แบนเนอร์การ์ดประกาศจาก /studio ไม่ติดไป Discord (ไฟล์ต้นฉบับเป็น SVG
//    ซึ่ง Discord ไม่แสดงใน embed) เหลือแต่ข้อความ
// 3) แผงร้าน Discord ไม่ซิงก์ยศใหม่ที่ตั้งบนเว็บ
// 4) ห้องติดต่อทีมงานซ้ำสองห้อง
// 5) แผงโหมดจำลองค้างตัวเลขเก่าจนกดกลับ
//
// ไฟล์นี้เป็นตรรกะล้วน ไม่ import discord.js และไม่มี side effect
// ชั้นบอท (bot/index.js, bot/XM_SYSTEM/*) เป็นคนส่ง/แก้ข้อความจริง
// ข้อความที่สมาชิกเห็นเป็นภาษาไทยธรรมชาติ ไม่มีรหัสระบบภายใน

import { legacyFreeImageUrl } from './freeImages.js';

export const TEST_ORDER_STATUS_LABEL = Object.freeze({
  awaiting_slip: '⏳ รอส่งสลิปจำลอง',
  slip_submitted: '🧾 ส่งสลิปจำลองแล้ว รอแอดมินตัดสิน',
  approved_test: '✅ อนุมัติแล้ว (จำลอง ไม่มอบยศ/ของจริง)',
  rejected_test: '✖️ ปฏิเสธแล้ว (จำลอง)',
  cancelled_test: '🚫 ยกเลิกแล้ว (จำลอง)',
  delivered_test: '📦 ส่งจำลองแล้ว (จำลอง ไม่มอบยศ/ของจริง)',
  expired_test: '⌛ หมดอายุแล้ว (จำลอง)'
});

export const testOrderStatusLabel = status =>
  TEST_ORDER_STATUS_LABEL[String(status || '')] || 'กำลังทำอยู่ (จำลอง)';

// ปุ่มที่ควรโชว์บนข้อความออเดอร์จำลองตามสถานะ ใช้ทั้งข้อความสาธารณะ
// และแผงส่วนตัว จะได้ไม่เหลือปุ่มกดต่อไม่ได้ค้างหลังตัดสินแล้ว
export function testOrderActions(status) {
  switch (String(status || '')) {
    case 'awaiting_slip':
      return ['slip', 'cancel'];
    case 'slip_submitted':
      return ['approve', 'reject', 'cancel'];
    default:
      return [];
  }
}

const DISCORD_ID_RE = /^\d{15,22}$/;
const safeLine = (value, max = 120) => String(value ?? '')
  .replace(/@(everyone|here)/gi, '@\u200b$1')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, max);

/**
 * ข้อความออเดอร์จำลองในห้องสาธารณะ: โชว์เฉพาะชื่อสินค้า ยอด ผู้ซื้อ
 * และสถานะปัจจุบัน ไม่โชว์ข้อความสลิปจำลอง (ผู้ซื้อพิมพ์เอง อาจมีข้อมูล
 * ส่วนตัวปน) และไม่โชว์รหัสระบบภายใน
 */
// อ่านใบกลับจากข้อความสาธารณะ: บอทอีกเครื่องสร้างใบไว้แต่ฐานข้อมูล
// เครื่องนี้ไม่มีใบนั้น ปุ่มบนข้อความสาธารณะต้องไม่ตอบว่าไม่พบใบ
// อ่านเฉพาะรูปแบบที่ระบบโพสต์เอง เลขใบต้องตรงกับปุ่มที่กด
// ข้อความที่โพสต์ด้วยคำเรียกเดิมก็อ่านได้ ยึดเลขใบ TEST- กับคำสถานะหลัก
export function parsePublicTestOrderText(content, expectedRef = '') {
  const text = String(content || '');
  const ref = text.match(/`(TEST-[A-Z0-9]+)`/)?.[1] || '';
  if (!ref || (expectedRef && ref !== String(expectedRef).trim().toUpperCase())) return null;
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
  const titleLine = lines.find(line => line.startsWith('**') && !line.includes('`TEST-')) || '';
  const priceMatch = titleLine.match(/·\s*฿([\d,]+(?:\.\d+)?)/);
  const statusLine = lines.find(line => line.startsWith('สถานะ:')) || '';
  const status = [
    ['delivered_test', 'ส่งจำลองแล้ว'],
    ['approved_test', 'อนุมัติแล้ว'],
    ['rejected_test', 'ปฏิเสธแล้ว'],
    ['cancelled_test', 'ยกเลิกแล้ว'],
    ['expired_test', 'หมดอายุแล้ว'],
    ['slip_submitted', 'ส่งสลิปจำลองแล้ว'],
    ['awaiting_slip', 'รอส่งสลิปจำลอง']
  ].find(([, keyword]) => statusLine.includes(keyword))?.[0] || 'awaiting_slip';
  const buyerId = text.match(/ผู้ซื้อ[^:\n]*:\s*<@(\d{15,22})>/)?.[1] || '';
  return {
    ref,
    itemTitle: titleLine.replace(/\*\*/g, '').replace(/·\s*฿[\d,]+(?:\.\d+)?\s*$/, '').trim().slice(0, 100) || 'สินค้าจำลอง',
    price: priceMatch ? Number(priceMatch[1].replace(/,/g, '')) || 0 : 0,
    status,
    buyerId
  };
}

export function buildPublicTestOrderText(order = {}) {
  const lines = [
    `🧪 **ออเดอร์จำลอง \`${safeLine(order.ref, 24) || '-'}\`**`,
    `**${safeLine(order.itemTitle, 100) || 'สินค้าจำลอง'}**${Number(order.price) > 0 ? ` · ฿${Number(order.price).toLocaleString('th-TH')}` : ''}`,
    `สถานะ: **${testOrderStatusLabel(order.status)}**`
  ];
  if (DISCORD_ID_RE.test(String(order.buyerId || ''))) {
    lines.push(`ผู้ซื้อ: <@${order.buyerId}>`);
  }
  lines.push('-# ออเดอร์จำลอง ไม่โอนเงินจริง อนุมัติแล้วก็ไม่มอบยศ/ของจริง');
  return lines.join('\n');
}

/**
 * ตัดสินว่าจะทำอะไรกับข้อความสาธารณะของออเดอร์จำลองหนึ่งใบ
 * มีข้อความเดิมอยู่แล้วต้องแก้ข้อความเดิมเสมอ ไม่โพสต์ใบใหม่ทับ
 * ข้อความเดิมหายไปจริง ๆ ค่อยโพสต์ใหม่แล้วบันทึกเลขข้อความใหม่
 */
export function planPublicTestOrderSync({ order = {}, storedChannelId = '', storedMessageId = '', messageExists = null } = {}) {
  const channelId = String(storedChannelId || order.publicChannelId || '');
  const messageId = String(storedMessageId || order.publicMessageId || '');
  if (!DISCORD_ID_RE.test(channelId)) return { action: 'create', channelId: '', messageId: '' };
  if (!DISCORD_ID_RE.test(messageId)) return { action: 'create', channelId, messageId: '' };
  if (messageExists === false) return { action: 'recreate', channelId, messageId };
  return { action: 'edit', channelId, messageId };
}

// ---------- เก็บกวาดข้อความออเดอร์จำลองซ้ำเก่าในห้อง ----------
// อาการจริง: ออเดอร์ใบเดียวกันมีข้อความสาธารณะสองใบ ใบหนึ่งแก้เป็น
// ยกเลิกแล้ว อีกใบยังค้างรอส่งสลิป เพราะทางแก้ข้อความเดิมไม่เคยลบใบซ้ำ
// และตัวค้นใบเดิมอ่านแค่ห้าสิบข้อความล่าสุด ใบเก่ากว่านั้นเลยไม่เคยเจอ
// ตัววางแผนนี้จัดกลุ่มตามเลขใบจากข้อความที่สแกนมา เลือกใบหลักใบเดียว
// แล้วบอกว่าใบไหนลบได้ ชั้นบอทเป็นคนแก้ใบหลักให้ตรงสถานะจริงก่อนลบ
// ใบซ้ำเสมอ แก้ไม่สำเร็จก็ไม่ลบ จะได้ไม่เหลือใบสถานะเก่าเป็นใบเดียว
//
// นับเป็นข้อความออเดอร์จำลองเฉพาะรูปแบบที่ระบบโพสต์เองเท่านั้น:
// หัวข้อออเดอร์จำลองพร้อมเลขใบในเครื่องหมายคำพูด บวกบรรทัดสถานะ
// หรือปุ่มทำรายการของใบเดียวกัน ข้อความที่แค่พูดถึงเลขใบ (แผงรวม
// ข้อความตอบสมาชิก คนพิมพ์อ้างเลขใบ) ไม่เข้าแผนนี้เลย
const PUBLIC_TEST_ORDER_HEADER_RE = /ออเดอร์จำลอง\s*`(TEST-[A-Z0-9]+)`/;
const PUBLIC_TEST_ORDER_BUTTON_RE = /meovv_test_(?:slip|cancel):(TEST-[A-Z0-9]+)|meovv_test_decide:(TEST-[A-Z0-9]+):(?:approve|reject)/g;

export function publicTestOrderRefFromText(text = '') {
  const raw = String(text || '');
  const headerRef = raw.match(PUBLIC_TEST_ORDER_HEADER_RE)?.[1] || '';
  if (!headerRef) return '';
  const hasStatusLine = raw.split('\n').some(line => line.trim().startsWith('สถานะ:'));
  if (hasStatusLine) return headerRef;
  for (const match of raw.matchAll(PUBLIC_TEST_ORDER_BUTTON_RE)) {
    if ((match[1] || match[2]) === headerRef) return headerRef;
  }
  return '';
}

// สถานะที่จบแล้วชนะสถานะค้างเสมอ ใช้ตัดสินใบหลักตอนฐานข้อมูลไม่มีใบนี้
// (ใบเก่าจากอีกเครื่อง/ฐานเดิม) ใบยกเลิกแล้วต้องไม่แพ้ใบรอสลิปที่ค้างอยู่
const TEST_ORDER_STATUS_RANK = Object.freeze({
  awaiting_slip: 1,
  slip_submitted: 2,
  approved_test: 3,
  rejected_test: 4,
  cancelled_test: 4,
  delivered_test: 5,
  expired_test: 4
});

const compareMessageIds = (a, b) => {
  try {
    const left = BigInt(a);
    const right = BigInt(b);
    return left < right ? -1 : left > right ? 1 : 0;
  } catch {
    return String(a).localeCompare(String(b));
  }
};

/**
 * วางแผนเก็บกวาดข้อความออเดอร์จำลองซ้ำทั้งห้อง
 * messages: ข้อความที่สแกนมา แต่ละใบมี id, authorId (หรือ author.id),
 * text (เนื้อความรวมทุกชั้นรวมรหัสปุ่ม) และ createdTimestamp ถ้ามี
 * orders: ออเดอร์จำลองในฐานข้อมูล (ref, status, publicMessageId)
 *   ใช้เลือกใบหลักและบอกสถานะจริงที่ใบหลักต้องแก้ให้ตรง
 * คืน groups รายใบ: keeperId ใบหลัก, deleteIds ใบซ้ำของบอทเองที่ลบได้,
 * needsEdit ใบหลักยังโชว์สถานะไม่ตรงฐานข้อมูล, orphan ฐานข้อมูลไม่มีใบนี้
 * ข้อความของคน ข้อความบอทอื่น และข้อความที่ไม่ใช่รูปแบบออเดอร์จำลอง
 * ไม่เข้าแผนเลยสักใบ ไม่รู้รหัสบอทก็ไม่วางแผนลบอะไรทั้งนั้น
 */
export function planPublicTestOrderCleanup(messages = [], {
  botUserId = '', orders = []
} = {}) {
  const botId = String(botUserId || '');
  const list = Array.isArray(messages)
    ? messages
    : [...(messages?.values ? messages.values() : [])];
  const orderByRef = new Map(
    (Array.isArray(orders) ? orders : [])
      .filter(order => order?.ref)
      .map(order => [String(order.ref).toUpperCase(), order]));
  const byRef = new Map();
  if (botId) {
    for (const message of list) {
      const authorId = String(message?.authorId || message?.author?.id || '');
      if (!message?.id || authorId !== botId) continue;
      const text = String(message.text ?? message.content ?? '');
      const ref = publicTestOrderRefFromText(text);
      if (!ref) continue;
      const parsed = parsePublicTestOrderText(text, ref);
      const group = byRef.get(ref) || [];
      group.push({
        id: String(message.id),
        ref,
        status: parsed?.status || 'awaiting_slip',
        createdTimestamp: Number(message.createdTimestamp) || 0
      });
      byRef.set(ref, group);
    }
  }
  const groups = [];
  for (const [ref, group] of byRef) {
    // ใบแรกสุดคือใบต้นฉบับที่ระบบโพสต์ก่อน เรียงจากเก่าไปใหม่เสมอ
    // ไม่พึ่งลำดับที่สแกนเจอซึ่งเปลี่ยนทุกครั้ง
    group.sort((a, b) => (a.createdTimestamp - b.createdTimestamp)
      || compareMessageIds(a.id, b.id));
    const order = orderByRef.get(ref) || null;
    const recordedId = DISCORD_ID_RE.test(String(order?.publicMessageId || ''))
      ? String(order.publicMessageId) : '';
    const keeper = group.find(message => message.id === recordedId)
      || (order
        ? group.find(message => message.status === order.status) || group[0]
        : [...group].sort((a, b) => (TEST_ORDER_STATUS_RANK[b.status] || 0)
          - (TEST_ORDER_STATUS_RANK[a.status] || 0)
          || compareMessageIds(a.id, b.id))[0]);
    groups.push({
      ref,
      keeperId: keeper.id,
      keeperStatus: keeper.status,
      deleteIds: group.filter(message => message.id !== keeper.id).map(message => message.id),
      messageIds: group.map(message => message.id),
      orderStatus: order ? String(order.status || '') : '',
      recordedMessageId: recordedId,
      orphan: !order,
      needsEdit: Boolean(order) && keeper.status !== order.status
    });
  }
  groups.sort((a, b) => a.ref.localeCompare(b.ref));
  return {
    groups,
    duplicateCount: groups.reduce((sum, group) => sum + group.deleteIds.length, 0),
    messageCount: groups.reduce((sum, group) => sum + group.messageIds.length, 0)
  };
}

// ---------- รูปการ์ดประกาศจาก /studio ----------
// Discord แสดงรูปใน embed ได้เฉพาะไฟล์ภาพจริง (png/jpg/gif/webp)
// แบนเนอร์สำเร็จรูปของสตูดิโอชี้ไปรูปแจกฟรีที่ตรวจสิทธิ์แล้ว
// ชุดชื่อแบนเนอร์อยู่ใน lib/banners.js และรูปจริงอยู่ใน lib/freeImages.js
export const STUDIO_BANNER_IDS = Object.freeze(['cosmos', 'aurora', 'grid', 'nebula', 'paw', 'glow']);
export const MAX_STUDIO_IMAGE_BYTES = 8 * 1024 * 1024;
export const STUDIO_IMAGE_FALLBACK_TH = 'รูปแบนเนอร์ใช้ไม่ได้รอบนี้ ข้อความประกาศยังส่งครบตามเดิม';

const RASTER_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
// รูปมาสคอต/ปกแบรนด์ต้นฉบับเป็น SVG และไฟล์ภาพไบนารีส่งขึ้น GitHub ไม่ได้
// จึงชี้ไปแบนเนอร์ที่เซิร์ฟเวอร์วาดเป็น PNG ให้ตอนใช้งานแทน ไม่พึ่งไฟล์ไบนารี
const LOCAL_SVG_TO_BANNER = Object.freeze({
  '/banner/home-mascot.svg': 'nebula',
  '/banner/shop-mascot.svg': 'nebula',
  '/cards/luma/shop-banner.svg': 'cosmos',
  '/brand/meovv-cover.svg': 'nebula',
  '/brand/meovv-avatar.svg': 'paw'
});

function imagePathname(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  try {
    return new URL(text).pathname;
  } catch {
    return text.split(/[?#]/)[0];
  }
}

/**
 * จัดประเภทรูปการ์ดประกาศก่อนส่งเข้า Discord
 * kind:
 *  - remote : รูปแจกฟรีหรือลิงก์ภายนอก ดาวน์โหลดมาตรวจแล้วแนบไฟล์
 *  - local-file : ไฟล์ภาพจริงในเว็บเรา อ่านไฟล์แนบให้เลย
 *  - remote     : ลิงก์ https ภายนอก ดาวน์โหลดมาตรวจแล้วแนบไฟล์
 *  - data-url   : รูปที่ฝังมาในข้อมูล ถอดแล้วตรวจก่อนแนบ
 *  - invalid    : ใช้ไม่ได้ ส่งข้อความอย่างเดียวพร้อมบอกเหตุผลภาษาคน
 */
export function classifyStudioImage(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return { kind: 'none', reasonTh: '' };
  if (/^data:image\//i.test(raw)) {
    const match = raw.match(/^data:image\/(png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) return { kind: 'invalid', reasonTh: STUDIO_IMAGE_FALLBACK_TH };
    return { kind: 'data-url', ext: match[1].toLowerCase().replace('jpeg', 'jpg'), base64: match[2] };
  }
  const pathname = imagePathname(raw);
  const legacy = legacyFreeImageUrl(raw, 1200, 400);
  if (legacy) return { kind: 'remote', url: legacy, ext: 'jpg' };
  const ext = (pathname.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  const isLocalPath = raw.startsWith('/') && !raw.startsWith('//');
  if (isLocalPath) {
    if (RASTER_EXTS.has(ext)) {
      return { kind: 'local-file', localPath: pathname, ext: ext === 'jpeg' ? 'jpg' : ext };
    }
    return { kind: 'invalid', reasonTh: STUDIO_IMAGE_FALLBACK_TH };
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { kind: 'invalid', reasonTh: STUDIO_IMAGE_FALLBACK_TH };
  }
  if (url.protocol !== 'https:') return { kind: 'invalid', reasonTh: STUDIO_IMAGE_FALLBACK_TH };
  if (!RASTER_EXTS.has(ext)) return { kind: 'invalid', reasonTh: STUDIO_IMAGE_FALLBACK_TH };
  return { kind: 'remote', url: raw, ext: ext === 'jpeg' ? 'jpg' : ext };
}

/**
 * แปลงลิงก์รูปจากสตูดิโอให้เป็นลิงก์ที่ Discord แสดงได้จริง
 * ใช้ฝั่งเว็บก่อนส่งให้บอท/เก็บประกาศตั้งเวลา/ส่ง webhook
 * แบนเนอร์และรูปตั้งต้นรุ่นเก่าชี้ไปรูปแจกฟรีที่ตรวจสิทธิ์แล้ว
 * รูปอื่นคงเดิม (ชั้นบอทแนบไฟล์จริงให้อีกชั้น)
 */
export function normalizeStudioImageUrl(rawUrl, publicOrigin = '') {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  const origin = String(publicOrigin || '').trim().replace(/\/+$/, '');
  const pathname = imagePathname(raw);
  const legacy = legacyFreeImageUrl(raw, 1200, 400);
  if (legacy) return legacy;
  if (/\.svg$/i.test(pathname)) return '';
  if (raw.startsWith('/') && !raw.startsWith('//') && origin) return `${origin}${raw}`;
  return raw;
}

// ตรวจไฟล์ภาพจากเนื้อไฟล์จริง ไม่เชื่อนามสกุลหรือชนิดที่ผู้ส่งอ้างอย่างเดียว
export function sniffImageType(buffer) {
  if (!buffer || buffer.length < 12) return '';
  const b = buffer;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'gif';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return '';
}

export function validateStudioImageBuffer(buffer, { maxBytes = MAX_STUDIO_IMAGE_BYTES } = {}) {
  const size = buffer?.length || 0;
  if (!size) return { ok: false, ext: '', sizeBytes: 0, reasonTh: STUDIO_IMAGE_FALLBACK_TH };
  if (size > maxBytes) return { ok: false, ext: '', sizeBytes: size, reasonTh: STUDIO_IMAGE_FALLBACK_TH };
  const ext = sniffImageType(buffer);
  if (!ext) return { ok: false, ext: '', sizeBytes: size, reasonTh: STUDIO_IMAGE_FALLBACK_TH };
  return { ok: true, ext, sizeBytes: size, reasonTh: '' };
}

// ---------- แผงร้านยศต้องซิงก์หลังบันทึกบนเว็บ ----------
// บันทึกยศขาย/เบอร์รับเงิน/โหมดจำลอง/สีการ์ดบนเว็บแล้ว แผงเดิมใน Discord
// ต้องถูกแก้ให้ตรงทันที ไม่รอแอดมินกดส่งแผงใหม่เอง
const ROLE_SHOP_PANEL_FIELDS = ['roleShopItems', 'walletPhone', 'testMode', 'embedColor'];
export function shouldRefreshRoleShopPanel(patch = {}) {
  if (!patch || typeof patch !== 'object') return false;
  return ROLE_SHOP_PANEL_FIELDS.some(field => patch[field] !== undefined);
}

// ---------- ห้องระบบซ้ำ: ใช้ห้องเดิม เก็บกวาดเฉพาะที่พิสูจน์ได้ ----------
// ห้องรุ่นใหม่หัวข้อเป็นภาษาไทยล้วน ไม่มีเครื่องหมายระบบในหัวข้อให้พิสูจน์
// หลักฐานที่ยอมรับว่าห้องซ้ำเป็นห้องที่ระบบสร้างเอง:
// - เครื่องหมายเก่าในหัวข้อตรงชนิดห้อง หรือ
// - ชื่อห้องตรงแบบมาตรฐานเป๊ะ + หัวข้อตรงแบบมาตรฐานเป๊ะ + มีแผงของบอท หรือ
// - ชื่อห้องเป็นแนวห้องระบบชนิดนั้น (ห้องจากแบบร่างชื่อแต่งอย่าง
//   ˚ʚ・ติดต่อทีมงาน-ᴛɪᴄᴋᴇᴛ) + มีแผงประจำห้องของบอทอยู่จริง
//   เดิมไม่นับห้องแนวนี้ ตัวติดตั้งเลยสร้างห้องมาตรฐานซ้อนเป็นห้องที่สอง
// - ชื่อ+หัวข้อมาตรฐานเป๊ะและห้องว่างสนิทไม่มีข้อความเลยสักใบ
//   (ตัวติดตั้งสร้างห้องแล้วหยุดก่อนวางแผง ห้องเปล่าแบบนี้ไม่มีของใครอยู่)
// ห้องตั๋วส่วนตัวที่เปิดค้างอยู่ไม่ใช่ห้องแผง ห้ามนับเป็นตัวซ้ำเด็ดขาด
// ห้องที่มีข้อความของคนอยู่ หรืออ่านประวัติไม่ได้ = ห้ามลบห้องเด็ดขาด
// เก็บห้องไว้แต่ลบแผงซ้ำของบอทในห้องนั้นแทน แผงประจำมีที่เดียวพอ
export function isOpenTicketRoom(channel = {}) {
  return channel?.isOpenTicketRoom === true
    || /^ticket-/i.test(String(channel?.name || ''));
}

export function isProvenDuplicateSetupRoom(channel = {}, {
  key = '', standardNames = [], standardTopics = []
} = {}) {
  if (!channel?.id || isOpenTicketRoom(channel)) return false;
  const marker = String(channel.topic || '').match(/meovv:auto:([a-z][a-z0-9_-]*)/i);
  if (marker && marker[1].toLowerCase() === String(key).toLowerCase()) return true;
  const nameMatches = standardNames.includes(String(channel.name || ''));
  const topicMatches = standardTopics.includes(String(channel.topic || '').trim());
  if (nameMatches && topicMatches && channel.hasBotPanel === true) return true;
  if (channel.nameMatchesKey === true && channel.hasBotPanel === true) return true;
  // ห้องชื่อแต่งจากแบบร่างที่ไม่มีแผงประจำ (ห้องทีมงานแบบร่างไม่เคยถูก
  // วางแผง) เดิมพิสูจน์ไม่ได้เลยค้างเป็นห้องที่สองตลอด สิทธิ์แยกของบอท
  // ที่ตัวสร้างห้องใส่ไว้ให้เอง บวกชื่อแกนตรงชนิดห้อง และประวัติที่อ่าน
  // ครบว่าไม่มีข้อความคน เป็นหลักฐานรวมกันว่าห้องนี้ระบบสร้างเอง
  // ห้องชื่อเดียวกันที่คนสร้างเองและไม่เคยให้สิทธิ์บอทแยกไว้ไม่เข้าข่าย
  if ((nameMatches || channel.nameMatchesKey === true)
    && channel.hasBotOverwrite === true
    && channel.historyKnown === true
    && channel.hasHumanMessage !== true) return true;
  return Boolean(nameMatches && topicMatches
    && channel.historyKnown === true && channel.hasHumanMessage !== true
    && Number(channel.scanned) === 0);
}

/**
 * วางแผนใช้ห้องเดิมและเก็บกวาดห้องซ้ำ
 * channels แต่ละห้องแนบหลักฐานมาแล้ว: hasBotPanel, hasHumanMessage,
 * historyKnown (อ่านประวัติครบจนพิสูจน์ได้ว่าไม่มีข้อความคน),
 * nameMatchesKey (ชื่อห้องเป็นแนวห้องระบบชนิดนี้), scanned (จำนวนข้อความที่อ่าน)
 * คืน keeperId ห้องที่ใช้ต่อ, deleteIds ห้องซ้ำที่ลบได้จริง,
 * panelCleanupIds ห้องซ้ำที่ต้องเก็บห้องไว้แต่ลบแผงของบอทในห้องนั้นทิ้ง,
 * keepIds ห้องซ้ำที่ต้องเก็บไว้พร้อมเหตุผลภาษาคน
 */
const channelTypeMatches = (channel, type) => {
  if (!type) return true;
  const raw = channel?.type;
  if (raw === undefined || raw === null || raw === '') return true;
  if (typeof raw === 'number') return type === 'voice' ? raw === 2 : raw === 0 || raw === 5;
  const text = String(raw).toLowerCase();
  return type === 'voice'
    ? text === 'voice' || text === 'guildvoice'
    : ['text', 'announcement', 'guildtext', 'guildannouncement'].includes(text);
};

export function planDuplicateSetupRoomCleanup(channels = [], {
  key = '', name = '', storedId = '', standardNames = [], standardTopics = [], type = 'text'
} = {}) {
  // ห้องเสียง/หมวดชื่อเดียวกันไม่ใช่ห้องระบบข้อความ ห้ามนับเป็นตัวซ้ำ
  const list = (Array.isArray(channels) ? channels : [])
    .filter(c => c?.id && channelTypeMatches(c, type));
  const names = standardNames.length ? standardNames : (name ? [name] : []);
  const score = c => {
    // ห้องตั๋วส่วนตัวที่เปิดค้างอยู่ไม่ใช่ห้องวางแผง ไม่ใช้เป็นห้องหลัก
    // และไม่นับเป็นตัวซ้ำของห้องติดต่อทีมงาน
    if (isOpenTicketRoom(c)) return 0;
    if (storedId && String(c.id) === String(storedId)) return 100;
    const marker = String(c.topic || '').match(/meovv:auto:([a-z][a-z0-9_-]*)/i);
    if (marker && marker[1].toLowerCase() === String(key).toLowerCase()) {
      return names.includes(String(c.name || '')) ? 90 : 80;
    }
    if (names.includes(String(c.name || '')) && c.hasBotPanel === true) return 75;
    if (name && c.name === name) return 70;
    // ห้องจากแบบร่างชื่อแต่งที่มีแผงของบอทอยู่แล้ว ใช้ห้องนั้นต่อเลย
    // ไม่สร้างห้องมาตรฐานซ้อนอีกห้องให้สมาชิกงงว่าต้องกดห้องไหน
    if (c.nameMatchesKey === true && c.hasBotPanel === true) return 65;
    if (names.includes(String(c.name || ''))) return 60;
    // ห้องชื่อแต่งแกนตรงชนิดห้อง ใช้ห้องเดิมต่อแม้ยังไม่มีแผง
    // ไม่งั้นสร้างห้องมาตรฐานซ้อนอีกห้อง ห้องนี้ยังไม่พิสูจน์ว่าเป็น
    // ห้องระบบ จึงใช้เป็นห้องหลักได้แต่ลบเป็นตัวซ้ำไม่ได้
    if (c.nameMatchesKey === true) return 55;
    return 0;
  };
  // คะแนนเท่ากันตัดสินด้วยกฎคงที่ ไม่ใช่ลำดับแคชที่เปลี่ยนทุกครั้ง
  // ห้องที่มีแผงและกิจกรรมคนจริงก่อน แล้วห้องเก่ากว่า (รหัสเล็กกว่า)
  const ranked = list
    .map(c => ({ channel: c, score: score(c) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score
      || Number(b.channel.hasBotPanel === true) - Number(a.channel.hasBotPanel === true)
      || Number(b.channel.hasHumanMessage === true) - Number(a.channel.hasHumanMessage === true)
      || (BigInt(a.channel.id) < BigInt(b.channel.id) ? -1 : 1));
  const keeper = ranked[0]?.channel || null;
  const deleteIds = [];
  const panelCleanupIds = [];
  const keepIds = [];
  if (keeper) {
    for (const c of list) {
      if (String(c.id) === String(keeper.id)) continue;
      if (score(c) === 0) continue;
      if (storedId && String(c.id) === String(storedId)) continue;
      const proven = isProvenDuplicateSetupRoom(c, { key, standardNames: names, standardTopics });
      const base = { id: String(c.id), name: String(c.name || '') };
      if (c.botCanSee === false) {
        // บอทเห็นห้องนี้ไม่ได้ อ่านหลักฐานข้างในไม่ได้เลย ลบห้องหรือ
        // ลบแผงก็ทำไม่ได้ ต้องเติมสิทธิ์ให้บอทก่อนแล้วค่อยตัดสินรอบหน้า
        // เดิมนับเป็นห้องเก็บไว้เฉย ๆ เจ้าของไม่รู้ว่าติดสิทธิ์ห้องไหน
        keepIds.push({
          ...base,
          action: 'repair_access',
          reasonTh: `ห้อง ${base.name} บอทเห็นห้องไม่ได้ ขาดสิทธิ์เห็นห้อง ส่งข้อความ และอ่านประวัติแชทในห้องนี้ เจ้าของกดปุ่มเติมสิทธิ์ให้บอท หรือให้สิทธิ์จัดการยศ (Manage Roles) กับยศบอทสำหรับแก้สิทธิ์รายห้อง หรือเพิ่มสิทธิ์สามอย่างนี้ให้บอทในห้องนี้เอง แล้วกดตั้งค่าทั้งหมดอีกครั้ง`
        });
      } else if (!proven) {
        keepIds.push({ ...base, action: 'keep', reasonTh: 'พิสูจน์ไม่ได้ว่าระบบสร้างห้องนี้เอง จึงเก็บไว้ ไม่แตะห้องของสมาชิก' });
      } else if (c.hasHumanMessage === true) {
        // ห้องเก็บไว้ทั้งห้อง ข้อความของสมาชิกไม่หาย แต่แผงซ้ำของบอท
        // ในห้องนี้ต้องออก แผงประจำชนิดเดียวกันมีที่ห้องหลักที่เดียว
        const humanCount = Number.isFinite(Number(c.humanMessageCount))
          ? Math.max(0, Math.floor(Number(c.humanMessageCount))) : null;
        const humanText = humanCount === null
          ? 'ห้องนี้มีข้อความของสมาชิกอยู่'
          : c.historyKnown === true
            ? `ห้องนี้มีข้อความของสมาชิก ${humanCount} ข้อความ`
            : `ห้องนี้มีข้อความของสมาชิกอย่างน้อย ${humanCount} ข้อความ (อ่านประวัติได้ ${Number(c.scanned) || 0} ข้อความล่าสุด)`;
        keepIds.push({ ...base, action: 'panel_cleanup', humanMessageCount: humanCount,
          reasonTh: `${humanText} จึงเก็บห้องไว้และลบเฉพาะแผงซ้ำของบอท` });
        panelCleanupIds.push(String(c.id));
      } else if (c.historyKnown !== true) {
        keepIds.push({ ...base, action: 'panel_cleanup', reasonTh: 'อ่านประวัติห้องนี้ไม่ครบ จึงเก็บห้องไว้และลบเฉพาะแผงซ้ำของบอท' });
        panelCleanupIds.push(String(c.id));
      } else {
        deleteIds.push(String(c.id));
      }
    }
  }
  return {
    keeperId: keeper ? String(keeper.id) : '',
    keeperName: keeper ? String(keeper.name || '') : '',
    keeperScore: ranked[0]?.score || 0,
    deleteIds,
    panelCleanupIds,
    keepIds
  };
}

// ชื่อ/หัวข้อมาตรฐานของห้องระบบแต่ละแบบ รวมทุกเทมเพลตและแพ็กปลดล็อก
// ใช้พิสูจน์ห้องซ้ำรุ่นใหม่ที่หัวข้อไทยล้วน
export const SETUP_ROOM_STANDARD = Object.freeze({
  ticket: Object.freeze({
    names: Object.freeze(['🎫・ติดต่อทีมงาน', '🎫・ขอความช่วยเหลือ', '🎫・contact-team', 'contact-team']),
    topics: Object.freeze(['กดปุ่มเปิดห้องคุยส่วนตัว', 'กดปุ่มเปิดห้องคุยกับทีมดูแล']),
    panelMarkers: Object.freeze(['meovv_ticket_open', 'meovv_ticket_select'])
  }),
  shop: Object.freeze({
    names: Object.freeze(['🛍️・หน้าร้าน', '🛍️・ร้านเกม']),
    topics: Object.freeze(['กดปุ่มเปิดร้านและซื้อของ', 'หน้าร้านกดปุ่มซื้อของของเซิร์ฟเวอร์เอง', 'กดปุ่มซื้อของแต่งและแพ็กของร้านเอง']),
    panelMarkers: Object.freeze(['meovv_guild_bal', 'meovv_roleshop_pick'])
  }),
  welcome: Object.freeze({
    names: Object.freeze(['👋・ต้อนรับ', '👋・ต้อนรับผู้เล่น']),
    topics: Object.freeze(['ทักสมาชิกใหม่และบอกทางยืนยันตัวตน', 'แนะนำตัวและอ่านกฎชุมชน', 'เริ่มเล่นและอ่านกติกา']),
    // ห้องต้อนรับรุ่นเก่าอาจมีแผงยืนยันตัวตนค้างอยู่แทนแผงต้อนรับ
    // นับเป็นหลักฐานห้องระบบเหมือนกัน จะได้ใช้ห้องเดิมและแก้แผงให้ถูกชนิด
    panelMarkers: Object.freeze(['meovv_welcome_info', 'meovv_verify'])
  }),
  verify: Object.freeze({
    names: Object.freeze(['🛡️・ยืนยันตัวตน']),
    topics: Object.freeze(['กดปุ่มเดียวรับยศสมาชิก', 'กดปุ่มเดียวรับยศผู้เล่น']),
    panelMarkers: Object.freeze(['meovv_verify'])
  }),
  cards: Object.freeze({
    names: Object.freeze(['🐾・การ์ดลูมาดริฟต์', '🐾・เปิดซองการ์ด']),
    topics: Object.freeze(['เปิดซองและสะสมการ์ดต้นฉบับ', 'เปิดซอง รับเหรียญ และเทรด']),
    panelMarkers: Object.freeze(['cc_open'])
  }),
  staff: Object.freeze({
    names: Object.freeze(['🔒・ห้องทีมงาน', '🔒・ห้องทีมดูแล', '🔒・staff', 'staff', '🔒・team-room', 'team-room']),
    topics: Object.freeze(['แผงหลักและคุยงานภายใน', 'แผงหลักและคุยงานดูแล']),
    // แผงหลังบ้านทุกชนิดที่เคยวางในห้องทีมงาน รวมแผงลบห้อง/ยศ
    // แผงโหมดจำลอง และแผงกัน raid เดิมเครื่องหมายชุดนี้ไม่มีสามตัวนั้น
    // แผงเก่าคำว่าทดสอบในห้องทีมงานซ้ำเลยไม่ถูกนับเป็นแผงของบอท
    // ไม่ถูกลบออกจากห้องซ้ำ และไม่มีใครรีเฟรชให้เป็นปัจจุบัน
    panelMarkers: Object.freeze([
      'cp_template:', 'cp_interest:', 'cp:home:', 'cp:open:', 'cp:act:',
      'meovv_panel_main', 'gc:', 'meovv_test_', 'meovv_ar:'
    ])
  }),
  alerts: Object.freeze({
    names: Object.freeze(['🔔・แจ้งเตือนระบบ', '🔔・system-alerts', 'system-alerts']),
    topics: Object.freeze(['ออเดอร์ เหตุการณ์ และกัน raid', 'เหตุการณ์และกัน raid']),
    panelMarkers: Object.freeze([])
  }),
  general: Object.freeze({
    names: Object.freeze(['💬・พูดคุยทั่วไป']),
    topics: Object.freeze(['คุยกันทุกวัน']),
    panelMarkers: Object.freeze([])
  })
});

// ---------- ชื่อห้อง/ยศซ้ำ: ป้ายชื่อแยกให้ชัด ไม่เปลี่ยนชื่อจริง ----------
// เว็บได้ชื่อจริงใน name เหมือนเดิมทุกตัว เพิ่ม label ไว้โชว์แยกตัวที่ชื่อซ้ำ
// ด้วยหมวด ตำแหน่ง และรหัสสั้นท้ายเลขห้อง/ยศ ชื่อไม่ซ้ำป้ายคือชื่อเดิมล้วน
export const shortDiscordCode = id => {
  const digits = String(id || '').replace(/\D/g, '');
  return digits ? `#${digits.slice(-4)}` : '';
};

const duplicateNameKeys = items => {
  const counts = new Map();
  for (const item of items) {
    const key = String(item?.name || '').trim().toLowerCase();
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
};

const positionOf = item => {
  const raw = item?.position ?? item?.rawPosition;
  return Number.isFinite(Number(raw)) && raw !== '' && raw !== null && raw !== undefined
    ? Math.floor(Number(raw)) : null;
};

export function labelDuplicateChannels(channels = []) {
  const list = (Array.isArray(channels) ? channels : []).filter(c => c && (c.id || c.name));
  const counts = duplicateNameKeys(list);
  const nameById = new Map(list.map(c => [String(c.id || ''), String(c.name || '')]));
  return list.map(channel => {
    const name = String(channel.name || '');
    const parentId = String(channel.parentId ?? channel.parent_id ?? '');
    const parentName = String(channel.parentName ?? channel.parent_name ?? '')
      || (parentId ? nameById.get(parentId) || '' : '');
    const position = positionOf(channel);
    const duplicateName = (counts.get(name.trim().toLowerCase()) || 0) > 1;
    const shortCode = shortDiscordCode(channel.id);
    const label = duplicateName
      ? [name, `หมวด ${parentName || 'ไม่มีหมวด'}`,
        ...(position === null ? [] : [`ตำแหน่ง ${position}`]),
        ...(shortCode ? [shortCode] : [])].join(' · ')
      : name;
    return { ...channel, name, parentId, parentName, position, duplicateName, shortCode, label, displayLabel: label };
  });
}

export function labelDuplicateRoles(roles = []) {
  const list = (Array.isArray(roles) ? roles : []).filter(r => r && (r.id || r.name));
  const counts = duplicateNameKeys(list);
  return list.map(role => {
    const name = String(role.name || '');
    const position = positionOf(role);
    const duplicateName = (counts.get(name.trim().toLowerCase()) || 0) > 1;
    const shortCode = shortDiscordCode(role.id);
    const label = duplicateName
      ? [name,
        ...(position === null ? [] : [`ตำแหน่ง ${position}`]),
        ...(role.managed ? ['ระบบจัดการ'] : []),
        ...(shortCode ? [shortCode] : [])].join(' · ')
      : name;
    return { ...role, name, position, duplicateName, shortCode, label, displayLabel: label };
  });
}

// ---------- ห้องแจ้งเตือนแอดมิน: ตั้งให้เอง ใช้ห้องเดิม ไม่สร้างซ้ำ ----------
// เรียกตอนบอทเข้าเซิร์ฟเวอร์ ตอนตั้งค่า และตอนจะส่งยอดขายครั้งแรก
// ห้องที่แอดมินเลือกเองไว้แล้วใช้ห้องนั้นต่อ ไม่ย้าย ไม่ทับค่าที่ตั้งไว้
// เติมเฉพาะช่องที่ยังว่างหรือชี้ไปห้องที่หายไปแล้วเท่านั้น
export const ADMIN_ALERT_ROOM = Object.freeze({
  key: 'alerts',
  name: '🔔・แจ้งเตือนระบบ',
  topic: 'ออเดอร์ เหตุการณ์ และกัน raid'
});

const isTextChannelSnapshot = channel => channelTypeMatches(channel, 'text');

export function planAdminAlertChannel({ settings = {}, storedAlertId = '', channels = [] } = {}) {
  const list = (Array.isArray(channels) ? channels : []).filter(c => c?.id && isTextChannelSnapshot(c));
  const byId = new Map(list.map(c => [String(c.id), c]));
  const standard = SETUP_ROOM_STANDARD.alerts;
  const configured = [
    ['stored', storedAlertId],
    ['payment', settings?.paymentLogChannelId],
    ['automod', settings?.automod?.logChannelId],
    ['ticket', settings?.ticketLogChannelId]
  ];
  let picked = null;
  let source = '';
  for (const [kind, id] of configured) {
    const channel = DISCORD_ID_RE.test(String(id || '')) ? byId.get(String(id)) : null;
    if (channel) { picked = channel; source = kind; break; }
  }
  if (!picked) {
    picked = list.find(c => /meovv:auto:alerts\b/i.test(String(c.topic || ''))) || null;
    if (picked) source = 'marker';
  }
  if (!picked) {
    picked = list.find(c => standard.names.includes(String(c.name || ''))
      && standard.topics.includes(String(c.topic || '').trim())) || null;
    if (picked) source = 'standard';
  }
  if (!picked) {
    // ชื่อตรงอย่างเดียวรับมาใช้ต่อเฉพาะห้องส่วนตัว ห้องสาธารณะชื่อเดียวกัน
    // อาจเป็นห้องของคนอื่นและยอดขายห้ามหลุดไปห้องที่สมาชิกเห็น
    picked = list.find(c => standard.names.includes(String(c.name || ''))
      && c.isPrivate !== false) || null;
    if (picked) source = 'standard-name';
  }
  if (!picked) {
    return {
      action: 'create', channelId: '', source: 'create', isSystemRoom: true,
      room: { ...ADMIN_ALERT_ROOM }, patch: {}
    };
  }
  const channelId = String(picked.id);
  const patch = {};
  if (!byId.has(String(settings?.paymentLogChannelId || ''))) patch.paymentLogChannelId = channelId;
  if (!byId.has(String(settings?.ticketLogChannelId || ''))) patch.ticketLogChannelId = channelId;
  if (!byId.has(String(settings?.automod?.logChannelId || ''))) {
    patch.automod = { ...(settings?.automod || {}), logChannelId: channelId };
  }
  return {
    action: 'reuse', channelId, source,
    // ห้องระบบของตัวติดตั้งเอง บอทบังคับสิทธิ์ทีมงานอย่างเดียวได้
    // ห้องที่แอดมินเลือกเองไม่แตะสิทธิ์ของเขา
    isSystemRoom: ['stored', 'marker', 'standard', 'standard-name'].includes(source),
    room: { ...ADMIN_ALERT_ROOM }, patch
  };
}

// แพตช์หลังสร้างห้องแจ้งเตือนใหม่: เติมเฉพาะช่องที่ว่าง/ห้องหายเหมือนกัน
export function adminAlertSettingsPatch(settings = {}, channelId = '', channels = []) {
  if (!DISCORD_ID_RE.test(String(channelId || ''))) return {};
  const alive = new Set((Array.isArray(channels) ? channels : []).map(c => String(c?.id || '')));
  alive.add(String(channelId));
  const patch = {};
  if (!alive.has(String(settings?.paymentLogChannelId || ''))) patch.paymentLogChannelId = String(channelId);
  if (!alive.has(String(settings?.ticketLogChannelId || ''))) patch.ticketLogChannelId = String(channelId);
  if (!alive.has(String(settings?.automod?.logChannelId || ''))) {
    patch.automod = { ...(settings?.automod || {}), logChannelId: String(channelId) };
  }
  return patch;
}

// ---------- ทะเบียนแผงร้านยศ: บันทึกทุกห้องที่เคยส่ง ซิงก์ทุกแผง ----------
// แผงถูกส่งไปห้องไหนบ้างเก็บเลขห้อง+เลขข้อความไว้ฝั่งบอท เวลาบันทึกยศขาย
// บนเว็บจะได้แก้แผงเดิมครบทุกห้อง ไม่ใช่แค่ห้องหน้าร้านห้องเดียว
export const MAX_ROLE_SHOP_PANELS = 50;

export function normalizeRoleShopPanelRegistry(list = []) {
  const byChannel = new Map();
  for (const entry of (Array.isArray(list) ? list : [])) {
    const channelId = String(entry?.channelId || entry?.channel_id || entry?.id || '');
    if (!DISCORD_ID_RE.test(channelId)) continue;
    const messageId = String(entry?.messageId || entry?.message_id || '');
    byChannel.set(channelId, {
      channelId,
      messageId: DISCORD_ID_RE.test(messageId) ? messageId : '',
      updatedAt: String(entry?.updatedAt || '')
    });
  }
  return [...byChannel.values()].slice(-MAX_ROLE_SHOP_PANELS);
}

export function recordRoleShopPanel(list = [], { channelId = '', messageId = '', nowIso = '' } = {}) {
  if (!DISCORD_ID_RE.test(String(channelId || ''))) return normalizeRoleShopPanelRegistry(list);
  const rest = normalizeRoleShopPanelRegistry(list)
    .filter(entry => entry.channelId !== String(channelId));
  return normalizeRoleShopPanelRegistry([...rest, {
    channelId: String(channelId),
    messageId: DISCORD_ID_RE.test(String(messageId || '')) ? String(messageId) : '',
    updatedAt: String(nowIso || new Date().toISOString())
  }]);
}

export function forgetRoleShopPanel(list = [], channelId = '') {
  return normalizeRoleShopPanelRegistry(list)
    .filter(entry => entry.channelId !== String(channelId || ''));
}

/**
 * ลำดับห้องที่ต้องซิงก์แผงร้าน: ห้องหน้าร้านที่ตัวติดตั้งบันทึกไว้ก่อน
 * ตามด้วยทุกห้องในทะเบียน แล้วค่อยห้องชื่อแนวร้านที่ยังไม่เคยบันทึก
 * (แผงรุ่นเก่าก่อนมีทะเบียน) ห้องซ้ำตัดออก ห้องเสียง/หมวดไม่เอา
 */
export function planRoleShopPanelSync({ registry = [], storedShopId = '', channels = [] } = {}) {
  const list = (Array.isArray(channels) ? channels : []).filter(c => c?.id && isTextChannelSnapshot(c));
  const byId = new Map(list.map(c => [String(c.id), c]));
  const out = [];
  const seen = new Set();
  const push = (channelId, source) => {
    const id = String(channelId || '');
    if (!id || seen.has(id) || !byId.has(id)) return;
    seen.add(id);
    out.push({ channelId: id, channelName: String(byId.get(id).name || ''), source });
  };
  push(storedShopId, 'setup-shop');
  for (const entry of normalizeRoleShopPanelRegistry(registry)) push(entry.channelId, 'registry');
  for (const channel of list) {
    const name = String(channel.name || '');
    // ห้องกฎกติกาชื่อมีคำว่าร้านค้าปนได้ ไม่ใช่ห้องหน้าร้าน ห้ามซิงก์
    // แผงร้านหรือแจ้งเตือนออเดอร์ลงห้องนั้นจากชื่ออย่างเดียว
    if (/กฎ|กติกา|ระเบียบ|\brules?\b/i.test(name)) continue;
    if (/หน้าร้าน|ร้านเกม|ร้านค้า|ร้านยศ|shop|store/i.test(name)) {
      push(channel.id, 'name-match');
    }
  }
  return out;
}
