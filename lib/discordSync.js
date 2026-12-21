// discordSync.js — ตัวช่วยซิงก์ฝั่ง Discord จากผลทดสอบจริงเซิร์ฟเวอร์ทดสอบ
//
// แก้ห้าอาการที่เจอจริง:
// 1) ข้อความออเดอร์ทดสอบในห้องสาธารณะค้างสถานะเดิมหลังแอดมินตัดสิน
// 2) แบนเนอร์การ์ดประกาศจาก /studio ไม่ติดไป Discord (ไฟล์ต้นฉบับเป็น SVG
//    ซึ่ง Discord ไม่แสดงใน embed) เหลือแต่ข้อความ
// 3) แผงร้าน Discord ไม่ซิงก์ยศใหม่ที่ตั้งบนเว็บ
// 4) ห้องติดต่อทีมงานซ้ำสองห้อง
// 5) แผงโหมดทดสอบค้างตัวเลขเก่าจนกดกลับ
//
// ไฟล์นี้เป็นตรรกะล้วน ไม่ import discord.js และไม่มี side effect
// ชั้นบอท (bot/index.js, bot/XM_SYSTEM/*) เป็นคนส่ง/แก้ข้อความจริง
// ข้อความที่สมาชิกเห็นเป็นภาษาไทยธรรมชาติ ไม่มีรหัสระบบภายใน

export const TEST_ORDER_STATUS_LABEL = Object.freeze({
  awaiting_slip: '⏳ รอส่งสลิปจำลอง',
  slip_submitted: '🧾 ส่งสลิปจำลองแล้ว รอแอดมินตัดสิน',
  approved_test: '✅ อนุมัติแล้ว (ทดสอบ ไม่มอบยศ/ของจริง)',
  rejected_test: '✖️ ปฏิเสธแล้ว (ทดสอบ)',
  cancelled_test: '🚫 ยกเลิกแล้ว (ทดสอบ)'
});

export const testOrderStatusLabel = status =>
  TEST_ORDER_STATUS_LABEL[String(status || '')] || 'กำลังดำเนินการ (ทดสอบ)';

// ปุ่มที่ควรโชว์บนข้อความออเดอร์ทดสอบตามสถานะ ใช้ทั้งข้อความสาธารณะ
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
 * ข้อความออเดอร์ทดสอบในห้องสาธารณะ: โชว์เฉพาะชื่อสินค้า ยอด ผู้ซื้อ
 * และสถานะปัจจุบัน ไม่โชว์ข้อความสลิปจำลอง (ผู้ซื้อพิมพ์เอง อาจมีข้อมูล
 * ส่วนตัวปน) และไม่โชว์รหัสระบบภายใน
 */
export function buildPublicTestOrderText(order = {}) {
  const lines = [
    `🧪 **ออเดอร์ทดสอบ \`${safeLine(order.ref, 24) || '-'}\`**`,
    `**${safeLine(order.itemTitle, 100) || 'สินค้าทดสอบ'}**${Number(order.price) > 0 ? ` · ฿${Number(order.price).toLocaleString('th-TH')}` : ''}`,
    `สถานะ: **${testOrderStatusLabel(order.status)}**`
  ];
  if (DISCORD_ID_RE.test(String(order.buyerId || ''))) {
    lines.push(`ผู้ซื้อทดสอบ: <@${order.buyerId}>`);
  }
  lines.push('-# ออเดอร์ทดสอบ ไม่โอนเงินจริง อนุมัติแล้วก็ไม่มอบยศ/ของจริง');
  return lines.join('\n');
}

/**
 * ตัดสินว่าจะทำอะไรกับข้อความสาธารณะของออเดอร์ทดสอบหนึ่งใบ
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

// ---------- รูปการ์ดประกาศจาก /studio ----------
// Discord แสดงรูปใน embed ได้เฉพาะไฟล์ภาพจริง (png/jpg/gif/webp)
// แบนเนอร์สำเร็จรูปของสตูดิโอเป็น SVG จึงต้องแปลงเป็น PNG ก่อนส่ง
// ชุดแบนเนอร์ที่วาด PNG ให้ได้อยู่ใน lib/banners.js (BANNER_LIST)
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
 *  - banner-png : แบนเนอร์สำเร็จรูป วาด PNG แนบไฟล์ให้เลย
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
  const bannerMatch = pathname.match(/^\/banner\/([a-z0-9_-]+)\.(svg|png)$/i);
  if (bannerMatch && STUDIO_BANNER_IDS.includes(bannerMatch[1].toLowerCase())) {
    return { kind: 'banner-png', bannerId: bannerMatch[1].toLowerCase() };
  }
  const mappedBanner = LOCAL_SVG_TO_BANNER[pathname.toLowerCase()];
  if (mappedBanner) return { kind: 'banner-png', bannerId: mappedBanner };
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
 * แบนเนอร์และรูปมาสคอต SVG ชี้ไปเส้นทาง PNG ที่เว็บวาดให้ตอนใช้งาน
 * รูปอื่นคงเดิม (ชั้นบอทแนบไฟล์จริงให้อีกชั้น)
 */
export function normalizeStudioImageUrl(rawUrl, publicOrigin = '') {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  const origin = String(publicOrigin || '').trim().replace(/\/+$/, '');
  const pathname = imagePathname(raw);
  const bannerMatch = pathname.match(/^\/banner\/([a-z0-9_-]+)\.svg$/i);
  if (bannerMatch && STUDIO_BANNER_IDS.includes(bannerMatch[1].toLowerCase())) {
    const pngPath = `/banner/${bannerMatch[1].toLowerCase()}.png?w=1200&h=400`;
    return origin ? `${origin}${pngPath}` : pngPath;
  }
  const mappedBanner = LOCAL_SVG_TO_BANNER[pathname.toLowerCase()];
  if (mappedBanner) {
    const pngPath = `/banner/${mappedBanner}.png?w=1200&h=400`;
    return origin ? `${origin}${pngPath}` : pngPath;
  }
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
// บันทึกยศขาย/เบอร์รับเงิน/โหมดทดสอบ/สีการ์ดบนเว็บแล้ว แผงเดิมใน Discord
// ต้องถูกแก้ให้ตรงทันที ไม่รอแอดมินกดส่งแผงใหม่เอง
const ROLE_SHOP_PANEL_FIELDS = ['roleShopItems', 'walletPhone', 'testMode', 'embedColor'];
export function shouldRefreshRoleShopPanel(patch = {}) {
  if (!patch || typeof patch !== 'object') return false;
  return ROLE_SHOP_PANEL_FIELDS.some(field => patch[field] !== undefined);
}

// ---------- ห้องระบบซ้ำ: ใช้ห้องเดิม เก็บกวาดเฉพาะที่พิสูจน์ได้ ----------
// ห้องรุ่นใหม่หัวข้อเป็นภาษาไทยล้วน ไม่มีเครื่องหมายระบบในหัวข้อให้พิสูจน์
// หลักฐานที่ยอมรับว่าห้องซ้ำเป็นห้องที่ระบบสร้างเอง ต้องครบทุกข้อ:
// ชื่อห้องตรงแบบมาตรฐานเป๊ะ + หัวข้อตรงแบบมาตรฐานเป๊ะ + มีแผงของบอท
// ประจำห้องนั้นอยู่จริง ส่วนเครื่องหมายเก่าในหัวข้อใช้พิสูจน์ได้เหมือนเดิม
// ห้องที่มีข้อความของคนอยู่ หรืออ่านประวัติไม่ได้ = ห้ามลบเด็ดขาด
export function isProvenDuplicateSetupRoom(channel = {}, {
  key = '', standardNames = [], standardTopics = []
} = {}) {
  if (!channel?.id) return false;
  const marker = String(channel.topic || '').match(/meovv:auto:([a-z][a-z0-9_-]*)/i);
  if (marker && marker[1].toLowerCase() === String(key).toLowerCase()) return true;
  const nameMatches = standardNames.includes(String(channel.name || ''));
  const topicMatches = standardTopics.includes(String(channel.topic || '').trim());
  return Boolean(nameMatches && topicMatches && channel.hasBotPanel === true);
}

/**
 * วางแผนใช้ห้องเดิมและเก็บกวาดห้องซ้ำ
 * channels แต่ละห้องแนบหลักฐานมาแล้ว: hasBotPanel, hasHumanMessage,
 * historyKnown (อ่านประวัติครบจนพิสูจน์ได้ว่าไม่มีข้อความคน)
 * คืน keeperId ห้องที่ใช้ต่อ, deleteIds ห้องซ้ำที่ลบได้จริง,
 * keepIds ห้องซ้ำที่ต้องเก็บไว้พร้อมเหตุผลภาษาคน
 */
export function planDuplicateSetupRoomCleanup(channels = [], {
  key = '', name = '', storedId = '', standardNames = [], standardTopics = []
} = {}) {
  const list = (Array.isArray(channels) ? channels : []).filter(c => c?.id);
  const names = standardNames.length ? standardNames : (name ? [name] : []);
  const score = c => {
    if (storedId && String(c.id) === String(storedId)) return 100;
    const marker = String(c.topic || '').match(/meovv:auto:([a-z][a-z0-9_-]*)/i);
    if (marker && marker[1].toLowerCase() === String(key).toLowerCase()) {
      return names.includes(String(c.name || '')) ? 90 : 80;
    }
    if (names.includes(String(c.name || '')) && c.hasBotPanel === true) return 75;
    if (name && c.name === name) return 70;
    if (names.includes(String(c.name || ''))) return 60;
    return 0;
  };
  const ranked = list
    .map(c => ({ channel: c, score: score(c) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const keeper = ranked[0]?.channel || null;
  const deleteIds = [];
  const keepIds = [];
  if (keeper) {
    for (const c of list) {
      if (String(c.id) === String(keeper.id)) continue;
      if (score(c) === 0) continue;
      if (storedId && String(c.id) === String(storedId)) continue;
      const proven = isProvenDuplicateSetupRoom(c, { key, standardNames: names, standardTopics });
      if (!proven) {
        keepIds.push({ id: String(c.id), reasonTh: 'พิสูจน์ไม่ได้ว่าระบบสร้างห้องนี้เอง จึงเก็บไว้' });
      } else if (c.hasHumanMessage === true) {
        keepIds.push({ id: String(c.id), reasonTh: 'ห้องนี้มีข้อความของสมาชิกอยู่ จึงเก็บไว้' });
      } else if (c.historyKnown !== true) {
        keepIds.push({ id: String(c.id), reasonTh: 'อ่านประวัติห้องนี้ไม่ครบ จึงยังไม่เก็บกวาด' });
      } else {
        deleteIds.push(String(c.id));
      }
    }
  }
  return {
    keeperId: keeper ? String(keeper.id) : '',
    keeperScore: ranked[0]?.score || 0,
    deleteIds,
    keepIds
  };
}

// ชื่อ/หัวข้อมาตรฐานของห้องระบบแต่ละแบบ รวมทุกเทมเพลตและแพ็กปลดล็อก
// ใช้พิสูจน์ห้องซ้ำรุ่นใหม่ที่หัวข้อไทยล้วน
export const SETUP_ROOM_STANDARD = Object.freeze({
  ticket: Object.freeze({
    names: Object.freeze(['🎫・ติดต่อทีมงาน', '🎫・ขอความช่วยเหลือ']),
    topics: Object.freeze(['กดปุ่มเปิดห้องคุยส่วนตัว', 'กดปุ่มเปิดห้องคุยกับทีมดูแล']),
    panelMarkers: Object.freeze(['meovv_ticket_open', 'meovv_ticket_select'])
  }),
  shop: Object.freeze({
    names: Object.freeze(['🛍️・หน้าร้าน', '🛍️・ร้านเกม']),
    topics: Object.freeze(['กดปุ่มเปิดร้านและซื้อของ', 'หน้าร้านกดปุ่มซื้อของของเซิร์ฟเวอร์เอง']),
    panelMarkers: Object.freeze(['meovv_guild_bal', 'meovv_roleshop_pick'])
  }),
  welcome: Object.freeze({
    names: Object.freeze(['👋・ต้อนรับ', '👋・ต้อนรับผู้เล่น']),
    topics: Object.freeze(['ทักสมาชิกใหม่และบอกทางยืนยันตัวตน']),
    panelMarkers: Object.freeze(['meovv_welcome_info'])
  }),
  verify: Object.freeze({
    names: Object.freeze(['🛡️・ยืนยันตัวตน']),
    topics: Object.freeze(['กดปุ่มเดียวรับยศสมาชิก']),
    panelMarkers: Object.freeze(['meovv_verify'])
  }),
  cards: Object.freeze({
    names: Object.freeze(['🐾・การ์ดลูมาดริฟต์', '🐾・เปิดซองการ์ด']),
    topics: Object.freeze(['เปิดซองและสะสมการ์ดต้นฉบับ']),
    panelMarkers: Object.freeze(['cc_open'])
  }),
  staff: Object.freeze({
    names: Object.freeze(['🔒・ห้องทีมงาน', '🔒・ห้องทีมดูแล']),
    topics: Object.freeze(['แผงหลักและคุยงานภายใน', 'แผงหลักและคุยงานดูแล']),
    panelMarkers: Object.freeze(['cp_template:', 'cp_interest:'])
  }),
  alerts: Object.freeze({
    names: Object.freeze(['🔔・แจ้งเตือนระบบ']),
    topics: Object.freeze(['ออเดอร์ เหตุการณ์ และกัน raid']),
    panelMarkers: Object.freeze([])
  }),
  general: Object.freeze({
    names: Object.freeze(['💬・พูดคุยทั่วไป']),
    topics: Object.freeze(['คุยกันทุกวัน']),
    panelMarkers: Object.freeze([])
  })
});
