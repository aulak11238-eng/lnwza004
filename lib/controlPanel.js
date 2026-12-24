// controlPanel.js — แผงหลักปุ่มล้วนของ meovv (ดูแผนเต็มที่ docs/BUTTON-FIRST.md)
//
// ไฟล์นี้เป็นตรรกะล้วนแบบเดียวกับ lib/discordStoreV2.js: ไม่ import discord.js
// สร้าง ชุดข้อมูลที่ส่ง แผงปุ่มแบบใหม่ เป็น JSON ดิบ ส่งผ่าน discord.js หรือ REST ได้ทั้งคู่
// และเทสต์ได้โดยไม่ต้องเปิดบอท
//
// หน้าที่ของไฟล์นี้มีแค่ 3 อย่าง
// 1. บอกสถานะแต่ละระบบจาก guild settings ที่มีอยู่จริง (พร้อมใช้ / รอตั้งค่า / ปิดอยู่)
// 2. สร้างแผงหลัก + แผงย่อยของแต่ละระบบ ทุกแผงย่อยมีปุ่มกลับแผงหลักเสมอ
// 3. วางแผนตั้งค่าอัตโนมัติตอนเชิญบอท (ขั้นไหนเสร็จแล้ว ขั้นไหนยังขาด)
//    ตัวที่ลงมือสร้างห้อง/ยศจริงคือชั้นบอท ไม่ใช่ไฟล์นี้
//
// ปุ่มทุกปุ่มฝังเจ้าของแผงไว้ใน custom_id (cp:<action>:<ownerId>:<arg>)
// คนอื่นกดแผงของเจ้าของเซิร์ฟเวอร์แทนไม่ได้ ชั้นบอทต้องตรวจด้วย isOwnerAction
// ก่อนทำอะไรทุกครั้ง และปุ่มฝั่งแอดมินต้องตรวจสิทธิ์ ManageGuild/Administrator ซ้ำ
// ที่ชั้นบอทเสมอ ไฟล์นี้แค่ซ่อนปุ่มให้ ไม่ใช่ตัวตัดสินสิทธิ์

import { isRegisteredFreeImageUrl, legacyFreeImageUrl } from './freeImages.js';
import { panelAnimatedImage } from './animatedEmoji.js';
import guildSettingsMergePkg from './guildSettingsMerge.cjs';

// ชุดรายการยศขายชุดเดียวกับแผงขายยศ แผงจำลอง และตัวรวมค่ากลาง
// แผงหลักห้ามกรองรายการเองอีกแบบ เดิมรหัสยศติดเครื่องหมายแท็กมา
// แผงจำลองล้างเหลือตัวเลขแล้วนับครบ แต่แผงหลักตัดทิ้งจนบอกไม่มีของขาย
const { validRoleShopItems } = guildSettingsMergePkg;

export const MESSAGE_FLAG_EPHEMERAL = 64;
export const MESSAGE_FLAG_IS_COMPONENTS_V2 = 32768;
export const MAX_COMPONENTS = 40;
export const MAX_TEXT_CHARS = 4000;

const COMPONENT_TYPE = Object.freeze({
  ActionRow: 1,
  Button: 2,
  StringSelect: 3,
  Section: 9,
  TextDisplay: 10,
  Thumbnail: 11,
  MediaGallery: 12,
  Separator: 14,
  Container: 17
});

const BUTTON_STYLE = Object.freeze({ Primary: 1, Secondary: 2, Success: 3, Danger: 4, Link: 5 });

const DISCORD_ID_RE = /^\d{15,22}$/;
export const isDiscordId = value => DISCORD_ID_RE.test(String(value || '').trim());

function truncate(text, max) {
  const s = String(text ?? '').trim();
  return s.length > max ? `${s.slice(0, Math.max(0, max - 1))}…` : s;
}

// ชื่อเซิร์ฟเวอร์/ข้อความจากผู้ใช้ต้องไม่แท็ก everyone ได้ และไม่พังเลย์เอาต์แผง
function safeText(text, max) {
  return truncate(String(text ?? '').replace(/@(everyone|here)/gi, '@\u200b$1'), max);
}

// ภาพใหญ่หัวแผงเป็นแบนเนอร์เมืองลอยฟ้า 1200×400 จากทะเบียนภาพ
// ฟรีมีสิทธิ์ รูปย่อเล็กเป็นอิโมจิเคลื่อนไหวต้นฉบับ Google Noto
// สัญญาอนุญาต CC BY 4.0 ไม่สร้างรูปเอง อิโมจิไฟล์ 512 จุดภาพ
// ขยายเต็มแถบหัวแผงแล้วเบลอเป็นอิโมจิยักษ์ จึงไม่วางเป็นภาพใหญ่อีก
export const PANEL_BANNER_PATH = panelAnimatedImage('main').url;
export const PANEL_THUMBNAIL_PATH = panelAnimatedImage('main').thumbnailUrl;

const NOTO_EMOJI_URL_RE = /fonts\.gstatic\.com\/s\/e\/notoemoji\//i;

// ภาพหัวประจำแผง: เจ้าของตั้งภาพจากข้างนอกจริงใช้ตามเดิม ค่าว่าง
// ลิงก์รุ่นเก่า ภาพตั้งต้นของระบบ และ GIF อิโมจิที่ผู้เรียกส่งมาเป็น
// ภาพใหญ่ ใช้แบนเนอร์เมืองลอยฟ้าประจำแผงแทน จะได้ไม่เบลอ
function panelHeaderUrl(value, panel) {
  const normalized = normalizePanelImageUrl(value);
  if (normalized && !isRegisteredFreeImageUrl(normalized)
    && !NOTO_EMOJI_URL_RE.test(normalized)) return normalized;
  return panelAnimatedImage(panel)?.url || PANEL_BANNER_PATH;
}
// รูปย่อเล็กข้างหัวข้อใช้อิโมจิเคลื่อนไหวประจำแผงนั้น ขนาดเล็กไม่เบลอ
// เจ้าของตั้งรูปย่อจากข้างนอกจริงใช้ตามเดิม
function panelThumbnailHeaderUrl(value, panel = 'main') {
  const normalized = normalizePanelImageUrl(value);
  if (normalized && !isRegisteredFreeImageUrl(normalized)) return normalized;
  return panelAnimatedImage(panel)?.thumbnailUrl || PANEL_THUMBNAIL_PATH;
}

// ลิงก์รูปแผงที่ส่งเข้ามา แปลงลิงก์รุ่นเก่าให้เป็นรูปแจกฟรีก่อนใช้
// คืนค่าว่างเมื่อใช้ไม่ได้เลย แผงจะได้ไม่มีกรอบเปล่าแทนรูปพัง
export function normalizePanelImageUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return '';
  }
  if (url.protocol !== 'https:') return '';
  const pathname = url.pathname.toLowerCase();
  // พาธรูปชุดของร้านแปลงเป็นรูปแจกฟรีจากทะเบียนกลาง
  const origin = (/\.run\.app$/i.test(url.hostname) || url.hostname === 'localhost')
    ? 'https://meovvverse.ai.studio'
    : url.origin;
  // ลิงก์รูปของร้านรุ่นเก่าทุกแบบ ชี้ไปรูปแจกฟรีที่ตรวจสิทธิ์แล้ว
  const legacy = legacyFreeImageUrl(url.href, pathname.includes('avatar') ? 512 : 1200, pathname.includes('avatar') ? 512 : 400);
  if (legacy) return legacy;
  // Discord แสดง SVG ในแผงไม่ได้ รูปอื่นต้องเป็นไฟล์ภาพจริงเท่านั้น
  // ไฟล์อัปโหลดใช้พาธเดิม แต่บนโดเมนสาธารณะเสมอ
  if (!/\.(?:png|jpe?g|gif|webp)$/i.test(pathname)) return '';
  return origin + url.pathname + url.search;
}

function isHttpsUrl(value) {
  // ใช้ได้ตามเดิมโดยไม่ต้องแปลงเท่านั้น ลิงก์ที่ต้องแปลงถือว่าใช้ตรง ๆ ไม่ได้
  const normalized = normalizePanelImageUrl(value);
  return Boolean(normalized) && normalized === String(value || '');
}
export const isDiscordPanelImageUrl = isHttpsUrl;

// ลิงก์เว็บสำหรับปุ่ม ไม่ใช่รูป ตรวจแค่ https กับโดเมนสาธารณะ
function isHttpsWebUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:'
      && !/\.run\.app$/i.test(url.hostname) && url.hostname !== 'localhost';
  } catch {
    return false;
  }
}

// ---------- ทะเบียนระบบบนแผงหลัก ----------
// ลำดับนี้คือลำดับปุ่มบนแผงหลัก อย่าเรียงใหม่โดยไม่คิด เพราะคนจะจำตำแหน่งปุ่ม
// adminOnly = ปุ่มเปิดแผงย่อยเห็นเฉพาะแอดมิน สมาชิกทั่วไปเห็นแค่สถานะในข้อความ
// (แผงหลักตัวจริงเป็น เห็นเฉพาะคนกด ของคนที่กดเปิดอยู่แล้ว แต่กันไว้สองชั้น)
export const CONTROL_SYSTEMS = Object.freeze([
  Object.freeze({
    id: 'shop', label: 'ร้านค้า', emoji: '🛍️', adminOnly: false,
    descTh: 'ดูสินค้า ใส่ตะกร้า จ่ายเงิน รับของอัตโนมัติ',
    shortcutTh: '/store'
  }),
  Object.freeze({
    id: 'verify', label: 'ยืนยันตัวตน', emoji: '🛡️', adminOnly: true,
    descTh: 'สมาชิกใหม่กดปุ่มเดียว รับยศสมาชิกเข้าห้องต่าง ๆ',
    shortcutTh: ''
  }),
  Object.freeze({
    id: 'ticket', label: 'ตั๋วติดต่อทีมงาน', emoji: '🎫', adminOnly: false,
    descTh: 'เปิดห้องคุยส่วนตัวกับทีมงาน เลือกหัวข้อจากปุ่ม',
    shortcutTh: '/ticket'
  }),
  Object.freeze({
    id: 'cat', label: 'การ์ดลูมาดริฟต์', emoji: '🐾', adminOnly: false,
    descTh: 'เปิดซอง รับเหรียญรายวัน ดูคอลเลกชัน เทรดการ์ด',
    shortcutTh: '/cat_pack'
  }),
  Object.freeze({
    id: 'support', label: 'ซัพพอร์ต', emoji: '💬', adminOnly: false,
    descTh: 'ถามเรื่องร้าน ตอบจากข้อมูลร้าน ไม่มั่นใจส่งต่อทีมงาน',
    shortcutTh: '/support'
  }),
  Object.freeze({
    id: 'ai', label: 'meovv AI', emoji: '🐱', adminOnly: false,
    descTh: 'คุย สร้างรูป ดูโควตา บัญชีเดียวกับเว็บ',
    shortcutTh: '/ai'
  }),
  Object.freeze({
    id: 'guard', label: 'กัน raid / สแปม', emoji: '🚨', adminOnly: true,
    descTh: 'กันลิงก์หลอก แท็กหมู่ สแปม และบัญชีใหม่ผิดปกติ',
    shortcutTh: ''
  }),
  Object.freeze({
    id: 'settings', label: 'ตั้งค่าเซิร์ฟเวอร์', emoji: '⚙️', adminOnly: true,
    descTh: 'ห้องต้อนรับ ยศ ทีมงาน เบอร์รับเงิน สีแผง โหมดจำลอง',
    shortcutTh: '/setup_shop'
  })
]);

export const SYSTEM_BY_ID = Object.freeze(
  Object.fromEntries(CONTROL_SYSTEMS.map(s => [s.id, s]))
);

// ---------- สถานะระบบ ----------
// ready = ใช้ได้เลย, needs_setup = ขาดของที่ระบบตั้งให้เองได้
// off = ปิดอยู่โดยตั้งใจ, unknown = อ่านสถานะไม่ได้ (เช่น บอทยังไม่เห็นห้องนั้น)
// งานที่เจ้าของต้องทำเอง เช่น กรอกเบอร์รับเงิน ไม่หักสถานะระบบ
// แยกโชว์ใต้หัวข้อเจ้าของต้องทำในงานค้างแทน
export const STATUS_LABEL_TH = Object.freeze({
  ready: '🟢 พร้อมใช้',
  needs_setup: '🟡 รอตั้งค่า',
  off: '⚪ ปิดอยู่',
  unknown: '⚫ ไม่ทราบสถานะ'
});

const hasId = value => isDiscordId(value);
const hasWalletPhone = settings =>
  /^0[689]\d{8}$/.test(String(settings?.walletPhone || '').replace(/\D/g, ''))
  && String(settings?.walletPhone || '').replace(/\D/g, '') !== '0800000000';

/**
 * อ่านสถานะทุกระบบจาก guild settings ชุดเดียวกับ lib/store.js (getGuildSettings)
 * extras คือข้อมูลที่ settings ไม่มี ต้องให้ชั้นบอทเติมมา เช่น
 * { verifyPanelPosted, shopPanelPosted, ticketPanelPosted, productCount, aiQuotaKnown }
 * ไม่ส่ง extras มาก็ได้ สถานะจะออกเป็น needs_setup/unknown แทนการเดาว่าพร้อม
 * คืน { [systemId]: { status, noteTh } } noteTh คือเหตุผลสั้น ๆ ที่โชว์บนแผง
 */
export function deriveSystemStatuses(settings = {}, extras = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const x = extras && typeof extras === 'object' ? extras : {};
  const automod = s.automod && typeof s.automod === 'object' ? s.automod : {};
  // นับเฉพาะรายการที่ขายได้จริงจากชุดกลางชุดเดียวกับทุกแผง
  // รายการค้างที่ราคาเป็นศูนย์ ไม่มีชื่อ หรือรหัสยศใช้ไม่ได้
  // ห้ามทำให้ร้านดูพร้อมทั้งที่ลูกค้ากดซื้อไม่ได้สักรายการ
  const roleItems = validRoleShopItems(s.roleShopItems);
  const productCount = Number.isFinite(Number(x.productCount)) ? Number(x.productCount) : null;

  const shop = (() => {
    // เบอร์รับเงินเป็นงานเจ้าของ ไม่ใช่ขั้นตั้งค่าระบบ เดิมเช็กเบอร์ก่อน
    // ทุกอย่าง แผงวางแล้วของขายครบก็ยังโดนหักเหลือพร้อมใช้ 7 จาก 8
    // ทั้งที่สรุปตั้งค่าบอกครบ ร้านจึงตัดสินจากของขายกับแผงที่วางจริง
    // ชั้นบอทตรวจยศขายกับเซิร์ฟจริงแล้วส่งจำนวนที่ขายได้มาใน
    // extras.roleShopItemCount ยศที่หายไปหรือสิทธิ์สูงเกินไม่นับเป็นของขาย
    // ไม่ได้ส่งผลตรวจมา ใช้จำนวนรายการที่บันทึกไว้ตามเดิม
    const checkedRoleCount = x.roleShopItemCount === undefined || x.roleShopItemCount === null
      ? null
      : (Number.isFinite(Number(x.roleShopItemCount)) ? Number(x.roleShopItemCount) : null);
    const blockedRoleCount = Number.isFinite(Number(x.blockedRoleShopItemCount))
      ? Number(x.blockedRoleShopItemCount) : 0;
    // ผลตรวจเชื่อเต็มเฉพาะเมื่อนับครบชุดที่บันทึก หรือเจอรายการขายได้จริง
    // ผลตรวจบอกขายได้ 0 แต่ชุดที่บันทึกมีรายการและถูกตัดไม่ครบชุด
    // แปลว่าผลตรวจเก่าค้างหรือนับจากค่าคนละรอบ ไม่ใช่ของขายหายหมด
    // รายการที่ไม่ได้ถูกตัดยังเป็นของขาย แผงหลักจะได้ไม่ค้าง 7/8
    // ทั้งที่แผงขายยศกับแผงจำลองเห็นรายการชุดเดียวกันครบ
    // ถูกตัดครบทั้งชุดจริงถึงสรุปว่าขายไม่ได้สักรายการ
    const roleCount = checkedRoleCount === null
      ? roleItems.length
      : checkedRoleCount > 0
        ? checkedRoleCount
        : Math.max(0, roleItems.length - Math.max(0, blockedRoleCount));
    // ชั้นบอทตรวจยศขายได้จริงมาแล้ว ตัดสินจากยศชุดนั้นอย่างเดียว
    // สินค้าเว็บแปดรายการห้ามกลบยศขายศูนย์รายการจนแผงหลักบอก
    // พร้อมครบทั้งที่แผงขายยศว่าง ยังไม่ได้ตรวจยศจริงค่อยใช้
    // จำนวนสินค้าแคตตาล็อกตามเดิม
    const hasSaleItems = roleCount > 0
      || (checkedRoleCount === null && productCount !== null && productCount > 0);
    const unknownRoleCount = Number.isFinite(Number(x.unknownRoleShopItemCount))
      ? Number(x.unknownRoleShopItemCount) : 0;
    if (checkedRoleCount === 0 && unknownRoleCount > 0 && blockedRoleCount === 0) {
      return { status: 'unknown', noteTh: 'มีรายการยศตั้งไว้ แต่ยังตรวจกับ Discord ไม่ได้ตอนนี้ กดรีเฟรชอีกครั้ง ไม่ได้แปลว่าไม่มีของขาย' };
    }
    const blockedReasons = (Array.isArray(x.roleShopBlockedReasons)
      ? x.roleShopBlockedReasons : [])
      .map(r => safeText(r, 90)).filter(Boolean).slice(0, 3);
    const blockedNote = blockedRoleCount > 0
      ? `ยศที่ตั้งไว้ขายไม่ได้ตอนนี้ รายการยศตั้งไว้ ${roleItems.length} ใบ กดซื้อได้ ${roleCount} ใบ รอเจ้าของแก้ ${blockedRoleCount} ใบ`
        + (blockedReasons.length ? `: ${blockedReasons.join(' · ')}` : ' ดูเหตุผลใต้ชื่อยศบนแผงร้านยศ')
      : '';
    if (!hasSaleItems && (productCount === 0 || checkedRoleCount !== null)) {
      return blockedRoleCount > 0
        ? { status: 'needs_setup', noteTh: `${blockedNote} แก้แล้วกดรีเฟรช เมนูเลือกยศกลับมาเอง ไม่ต้องตั้งรายการใหม่` }
        : { status: 'needs_setup', noteTh: 'ยังไม่มีสินค้าหรือยศที่เปิดขาย เพิ่มของขายก่อนลูกค้าจะกดซื้อได้' };
    }
    if (!hasSaleItems) {
      // ไม่ได้ตรวจแคตตาล็อกจริง ห้ามเดาว่ามีของขาย
      return { status: 'unknown', noteTh: 'ยังไม่ได้ตรวจว่ามีสินค้าเปิดขายไหม กดรีเฟรชอีกครั้ง' };
    }
    if (x.shopPanelPosted === false) {
      return { status: 'needs_setup', noteTh: 'มีของขายแล้ว แต่ยังไม่ได้วางแผงร้านในห้องแชท' };
    }
    if (x.shopPanelPosted === undefined) {
      return { status: 'unknown', noteTh: 'มีของขายแล้ว แต่เช็กแผงร้านในห้องไม่ได้ กดรีเฟรชอีกครั้ง' };
    }
    if (x.shopPanelStale === true) {
      return { status: 'needs_setup', noteTh: 'แผงร้านในห้องยังเป็นข้อความเก่า ตัวเลขบนแผงไม่ตรงสินค้าปัจจุบัน กดตั้งค่าทั้งหมดหรือรีเฟรชแผงให้แก้เป็นปัจจุบันก่อน' };
    }
    return {
      status: 'ready',
      noteTh: (hasWalletPhone(s)
        ? 'ลูกค้ากดซื้อจากแผงได้เลย'
        : 'ซื้อด้วยยอดเงินในเซิร์ฟได้แล้ว เหลือเจ้าของกรอกเบอร์รับเงินไว้รับซอง')
        + (blockedNote ? ` · ${blockedNote}` : '')
    };
  })();

  const verify = (() => {
    // ยศที่ใช้จริงอาจอยู่ในปุ่มแผงที่วางไว้แล้ว (เซิร์ฟเวอร์เก่าก่อนตัวติดตั้ง)
    // ชั้นบอทส่ง verifyRoleId/verifyPanelPosted จากของจริงมาให้ สถานะต้องตรงแผง
    const roleId = hasId(s.autoRoleId) ? s.autoRoleId : (hasId(x.verifyRoleId) ? x.verifyRoleId : '');
    if (!roleId && x.verifyPanelPosted !== true) {
      return { status: 'needs_setup', noteTh: 'ยังไม่มียศสมาชิกสำหรับแจกตอนยืนยันตัวตน กดตั้งค่าทั้งหมดสร้างให้เลย' };
    }
    if (x.verifyPanelPosted === false) {
      return { status: 'needs_setup', noteTh: 'มียศแล้ว แต่ยังไม่ได้วางแผงยืนยันตัวตน กดวางแผงได้เลย' };
    }
    if (x.verifyPanelPosted === undefined) {
      return { status: 'unknown', noteTh: 'มียศสมาชิกแล้ว แต่เช็กแผงในห้องไม่ได้' };
    }
    if (!roleId) {
      // แผงวางอยู่แต่ไม่รู้ว่าปุ่มแจกยศไหน กดแล้วอาจไม่ได้รับยศ
      return { status: 'unknown', noteTh: 'มีแผงยืนยันตัวตนอยู่ แต่เช็กไม่ได้ว่าปุ่มแจกยศไหน กดรีเฟรชอีกครั้ง' };
    }
    if (x.verifyRoleExists === false) {
      return { status: 'needs_setup', noteTh: 'ยศสมาชิกที่ตั้งไว้ถูกลบไปแล้ว เลือกยศใหม่ก่อนสมาชิกจะกดยืนยันได้' };
    }
    return { status: 'ready', noteTh: 'สมาชิกใหม่กดยืนยันรับยศได้เลย' };
  })();

  const ticket = (() => {
    if (x.ticketCategoryExists === false || x.staffRoleExists === false) {
      return { status: 'needs_setup', noteTh: 'หมวดห้องตั๋วหรือยศทีมงานที่ตั้งไว้ถูกลบไปแล้ว กดตั้งค่าทั้งหมดสร้างให้ใหม่' };
    }
    // แผงเปิดตั๋ววางอยู่แล้วคือกดเปิดห้องได้จริง หมวดเป็นแค่ที่จัดห้อง
    // และยศทีมงานตัวเปิดห้องหาเองจากยศระบบได้ รหัสสองตัวนี้หายจากค่า
    // ที่อ่านมารอบเดียวห้ามหักสถานะจนแผงหลักถอยจากพร้อมใช้ครบแปด
    // ทั้งที่สมาชิกเห็นแผงตั๋วอยู่ตรงหน้าและกดใช้ได้
    if (x.ticketPanelPosted === true) {
      return { status: 'ready', noteTh: 'สมาชิกกดเปิดตั๋วได้เลย' };
    }
    if (!hasId(s.ticketCategoryId)) {
      return { status: 'needs_setup', noteTh: 'ยังไม่มีหมวดห้องตั๋ว ระบบสร้างให้เองได้' };
    }
    if (!hasId(s.staffRoleId)) {
      return { status: 'needs_setup', noteTh: 'ยังไม่ได้เลือกยศทีมงานที่เห็นห้องตั๋ว' };
    }
    if (x.ticketPanelPosted === false) {
      return { status: 'needs_setup', noteTh: 'ห้องพร้อมแล้ว แต่ยังไม่ได้วางแผงเปิดตั๋ว' };
    }
    if (x.ticketPanelPosted === undefined) {
      return { status: 'unknown', noteTh: 'ห้องพร้อมแล้ว แต่เช็กแผงเปิดตั๋วในห้องไม่ได้ กดรีเฟรชอีกครั้ง' };
    }
    return { status: 'ready', noteTh: 'สมาชิกกดเปิดตั๋วได้เลย' };
  })();

  const guard = (() => {
    // โหมดปัจจุบันต้องโชว์ทุกสถานะ ไม่ใช่เฉพาะตอนพร้อมใช้ครบ
    const mode = currentGuardPreset(automod);
    const modeTh = `โหมดปัจจุบัน: ${mode.labelTh}`;
    const on = Boolean(automod.enabled || automod.antiRaid || automod.antiRaidEnabled);
    if (!on) return { status: 'off', noteTh: `${modeTh} กดเปิดแบบปกติได้เลย` };
    if (!hasId(automod.logChannelId)) {
      return { status: 'needs_setup', noteTh: `${modeTh} แต่ยังไม่มีห้องแจ้งเตือนทีมงาน` };
    }
    if (x.guardLogChannelReady === false) {
      return { status: 'needs_setup', noteTh: `${modeTh} แต่ห้องแจ้งเตือนทีมงานหายหรือบอทโพสต์ในห้องนั้นไม่ได้ กดตั้งค่าทั้งหมดซ่อมให้` };
    }
    if (x.guardLogChannelReady === undefined) {
      return { status: 'unknown', noteTh: `${modeTh} แต่ยังไม่ได้ตรวจว่าบอทโพสต์ห้องแจ้งเตือนได้จริง กดรีเฟรชอีกครั้ง` };
    }
    return { status: 'ready', noteTh: modeTh };
  })();

  return {
    shop,
    verify,
    ticket,
    // การ์ดลูมาดริฟต์ไม่ต้องตั้งค่าต่อเซิร์ฟเวอร์ แต่พร้อมใช้จริงเฉพาะ
    // เมื่อชั้นบอทลองเปิดฐานข้อมูลการ์ดผ่านแล้วเท่านั้น (extras.catDbReady)
    // ไม่ส่งผลตรวจมา = ไม่ทราบสถานะ ไม่เดาว่าพร้อมทั้งที่ปุ่มกดแล้วพัง
    cat: x.catDbReady === true
      ? { status: 'ready', noteTh: 'เปิดซองและรับเหรียญรายวันได้เลย' }
      : x.catDbReady === false
        ? { status: 'unknown', noteTh: 'ฐานข้อมูลการ์ดเปิดไม่ได้ตอนนี้ จะลองเปิดใหม่เอง รอสักครู่แล้วกดอีกที' }
        : { status: 'unknown', noteTh: 'ยังไม่ได้ตรวจฐานข้อมูลการ์ด กดรีเฟรชแผงอีกครั้ง' },
    // ซัพพอร์ตกับ AI ต้องลองเรียกโฮสต์จริงก่อนบอกพร้อมใช้ เดิมบอกพร้อม
    // ตลอดแม้โฮสต์ล่มหรือยังไม่มีกุญแจ AI สมาชิกกดแล้วพังโดยไม่รู้เหตุ
    support: x.supportReady === true
      ? { status: 'ready', noteTh: 'ถามได้เลย ตอบจากข้อมูลร้าน' }
      : x.supportReady === false
        ? { status: 'unknown', noteTh: 'ซัพพอร์ตตอบไม่ได้ตอนนี้ เปิดตั๋วคุยกับทีมงานแทนได้เลย' }
        : { status: 'unknown', noteTh: 'ยังไม่ได้ตรวจซัพพอร์ต กดรีเฟรชแผงอีกครั้ง' },
    ai: x.aiReady === true
      ? { status: 'ready', noteTh: 'คุยและสร้างรูปได้เลย' }
      : x.aiReady === false || x.aiQuotaKnown === false
        ? { status: 'unknown', noteTh: 'เช็กโควตาเซิร์ฟเวอร์นี้ไม่ได้ตอนนี้' }
        : { status: 'unknown', noteTh: 'ยังไม่ได้ตรวจ meovv AI กดรีเฟรชแผงอีกครั้ง' },
    guard,
    settings: (() => {
      const templateLabel = { shop: 'ร้านค้า', community: 'ชุมชน', game: 'เกมการ์ด' }[s.setupTemplateId] || '';
      const hasEvidence = Boolean(templateLabel) || x.settingsReady === true
        || hasId(s.autoRoleId) || hasId(s.ticketCategoryId) || hasId(s.staffRoleId)
        || hasId(automod.logChannelId) || roleItems.length > 0
        || hasWalletPhone(s) || hasId(s.paymentLogChannelId);
      return hasEvidence
        ? {
          status: 'ready',
          noteTh: `แบบเซิร์ฟเวอร์ปัจจุบัน: ${templateLabel || 'ตั้งค่าไว้แล้ว'}`
            + ` · โหมดจำลอง${s.testMode === true ? 'เปิดอยู่ (ออเดอร์/เหรียญจำลองแยกจากของจริง)' : 'ปิดอยู่'}`
        }
        : {
          status: 'needs_setup',
          noteTh: 'ยังไม่เคยตั้งค่าอัตโนมัติ กดตั้งค่าทั้งหมดสร้างห้อง ยศ และแผงให้เลย'
            + ` · โหมดจำลอง${s.testMode === true ? 'เปิดอยู่ (ออเดอร์/เหรียญจำลองแยกจากของจริง)' : 'ปิดอยู่'}`
        };
    })()
  };
}

// แปลง ชุดข้อมูลที่ส่ง แผงให้ส่งได้จริงทั้ง reply และ update
// reply ต้องคง flag แผงปุ่มแบบใหม่ ไว้คู่กับ เห็นเฉพาะคนกด ห้ามเขียน flags ทับ
// update บนข้อความเดิมที่เป็น embed ต้องล้าง content/embeds เดิมออกก่อน
// ไม่งั้น Discord ปฏิเสธเพราะข้อความ V2 ใช้ content กับ embeds ร่วมไม่ได้
// และ flag เห็นเฉพาะคนกด ใช้กับ update ไม่ได้ ต้องถอดออก
export function panelReplyPayload(payload) {
  if (!payload) return payload;
  return { ...payload, flags: (Number(payload.flags) || 0) | MESSAGE_FLAG_IS_COMPONENTS_V2 | MESSAGE_FLAG_EPHEMERAL };
}
export function panelUpdatePayload(payload) {
  if (!payload) return payload;
  return {
    ...payload,
    content: null,
    embeds: [],
    attachments: [],
    flags: ((Number(payload.flags) || 0) | MESSAGE_FLAG_IS_COMPONENTS_V2) & ~MESSAGE_FLAG_EPHEMERAL
  };
}

export function countReady(statuses = {}) {
  return CONTROL_SYSTEMS.filter(sys => statuses?.[sys.id]?.status === 'ready').length;
}

/**
 * งานค้างที่ต้องโผล่บนแผงหลัก ไม่ให้เจ้าของต้องไล่เปิดทุกแผงย่อยเอง
 * มาจาก 3 ทาง: ขั้นตั้งค่าที่ยังไม่เสร็จ/รอเจ้าของ, ระบบที่ยังไม่พร้อม,
 * และ extras.pendingTasks ที่ชั้นบอทเติมมา (เช่น ตั๋วรอตอบ ออเดอร์รอตรวจ)
 * รูปแบบ extras: [{ labelTh, count, systemId, adminOnly }]
 * คืน [{ id, labelTh, systemId, adminOnly, waitingOwner }]
 */
export function derivePendingTasks(settings = {}, extras = {}) {
  const tasks = [];
  const seen = new Set();
  const push = task => {
    if (seen.has(task.id)) return;
    seen.add(task.id);
    tasks.push(task);
  };

  const plan = buildSetupPlan(settings, extras);
  // ขั้นที่ระบบทำเองได้รวมเป็นงานเดียวและบอกชื่อขั้นไว้เลย เหลือขั้น
  // เดียวจะได้รู้ว่าขั้นไหน ไม่ใช่ตัวเลขลอย ๆ ส่วนงานเจ้าของแยกชัด
  const todoSteps = plan.steps.filter(step => step.state === 'todo');
  if (todoSteps.length) {
    push({
      id: 'setup:todo',
      labelTh: `ตั้งค่ายังเหลือ ${todoSteps.length} ขั้น: ${todoSteps.map(step => step.labelTh).join(', ')} กดตั้งค่าทั้งหมดได้เลย`,
      systemId: 'settings',
      adminOnly: true,
      waitingOwner: false
    });
  }
  // ขั้นที่ติดสิทธิ์บอทแยกออกมา ไม่นับรวมกับขั้นที่กดตั้งค่าแล้วจบ
  // ไม่งั้นกดตั้งค่ากี่รอบตัวเลขก็ค้างเท่าเดิม เจ้าของไม่รู้ว่าติดตรงไหน
  for (const step of plan.steps.filter(s => s.state === 'blocked')) {
    push({
      id: `setup:blocked:${step.id}`,
      labelTh: step.blockedTh || `${step.labelTh} ติดสิทธิ์บอท`,
      systemId: 'settings',
      adminOnly: true,
      waitingOwner: true
    });
  }
  // เบอร์รับเงินเป็นงานเจ้าของแยกจากขั้นตั้งค่าระบบ ไม่ผูกกับขั้นวางแผง
  // ร้านอีก แผงวางแล้วขั้นนั้นเสร็จเลย เบอร์โชว์ใต้หัวข้อเจ้าของต้องทำ
  // แต่ยังไม่โชว์ระหว่างขั้นระบบยังค้าง กดตั้งค่าทั้งหมดให้ครบก่อน
  // ไม่งั้นงานเจ้าของปนกับขั้นระบบจนดูเหมือนตั้งค่าไม่จบสักที
  if (!todoSteps.length && !plan.blocked.length) {
    for (const task of plan.ownerTasks) {
      push({
        id: `owner:${task.id}`,
        labelTh: task.labelTh,
        systemId: 'settings',
        adminOnly: true,
        waitingOwner: true
      });
    }
  }

  // ยังมีขั้นตั้งค่าค้างอยู่ ปุ่มตั้งค่าทั้งหมดแก้ระบบที่ยังไม่พร้อมให้ในครั้งเดียว
  // ไม่ต้องแยกโชว์ทีละระบบซ้ำอีก สถานะแต่ละระบบเห็นในแถวของมันอยู่แล้ว
  const statuses = deriveSystemStatuses(settings, extras);
  // แบบชุมชนยังไม่ปลดล็อกห้องร้าน/ตั๋วตอนตั้งค่าทั้งหมด ขั้นพวกนี้
  // เป็น skipped ในแผนแล้ว งานค้างรายระบบต้องไม่โผล่ซ้ำเป็นขั้นค้างอีก
  const skippedSystemIds = new Set(plan.steps
    .filter(step => step.state === 'skipped')
    .map(step => ({ shop_panel: 'shop', ticket_panel: 'ticket' })[step.id])
    .filter(Boolean));
  for (const sys of todoSteps.length ? [] : CONTROL_SYSTEMS) {
    const st = statuses[sys.id];
    if (!st || st.status === 'ready' || st.status === 'unknown') continue;
    if (skippedSystemIds.has(sys.id)) continue;
    push({
      id: `system:${sys.id}`,
      labelTh: `${sys.label}: ${st.noteTh}`,
      systemId: sys.id,
      adminOnly: sys.adminOnly,
      waitingOwner: false
    });
  }

  const extraTasks = Array.isArray(extras?.pendingTasks) ? extras.pendingTasks : [];
  for (const raw of extraTasks.slice(0, 10)) {
    if (!raw || typeof raw !== 'object') continue;
    const label = safeText(raw.labelTh, 90);
    if (!label) continue;
    const count = Number(raw.count);
    push({
      id: `extra:${safeText(raw.id || label, 40)}`,
      labelTh: Number.isFinite(count) && count > 0 ? `${label} (${Math.floor(count)})` : label,
      systemId: SYSTEM_BY_ID[raw.systemId] ? raw.systemId : '',
      adminOnly: raw.adminOnly !== false,
      waitingOwner: false
    });
  }
  return tasks;
}

// ---------- custom_id ----------
// รูปแบบ cp:<action>:<ownerId>:<arg> เหมือน dsv2 ของร้านค้า
// action: home | open | act | refresh | setup
// arg ของ open คือ systemId, ของ act คือ "<systemId>.<actionId>"
export function encodeCustomId(action, ownerId, arg = '') {
  const cleanAction = String(action || '').replace(/[^a-z_]/g, '').slice(0, 16);
  const cleanArg = String(arg || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 48);
  return `cp:${cleanAction}:${String(ownerId || '')}:${cleanArg}`.slice(0, 100);
}

export function parseCustomId(customId) {
  const parts = String(customId || '').split(':');
  // ปุ่มซ้ำในข้อความเดียวมีเลขท้ายกันซ้ำ :dup2 ต่อมาอีกช่อง
  // เดิมบังคับสี่ช่องเป๊ะ ปุ่มใบที่สองเลยอ่านไม่ออกและกดแล้วเงียบ
  if (parts.length === 5 && /^dup\d+$/.test(parts[4])) parts.pop();
  if (parts.length !== 4 || parts[0] !== 'cp') return null;
  const [, action, ownerId, arg] = parts;
  if (!action || !isDiscordId(ownerId)) return null;
  return { action, ownerId, arg };
}

export function isOwnerAction(customId, userId) {
  const parsed = parseCustomId(customId);
  return Boolean(parsed) && parsed.ownerId === String(userId || '');
}

/**
 * แปลง custom_id เป็นคำสั่งให้ชั้นบอททำต่อ คืน null ถ้าไม่ใช่ของแผงหลัก
 * หรืออ้างระบบ/การกระทำที่ไม่มีจริง (กัน custom_id ปลอมจากข้อความเก่า)
 */
export function parseIntent(customId) {
  const parsed = parseCustomId(customId);
  if (!parsed) return null;
  const { action, ownerId, arg } = parsed;
  if (action === 'home' || action === 'setup') {
    return { kind: action, ownerId };
  }
  if (action === 'pick') {
    // เมนูเลือกหมวดบนแผงหลัก ค่าที่เลือกอยู่ใน interaction.values[0]
    // ชั้นบอทต้องตรวจว่าค่านั้นเป็น systemId จริงก่อนเปิดแผงย่อย
    return { kind: 'pick', ownerId };
  }
  if (action === 'refresh') {
    // รีเฟรชจากแผงย่อยพก systemId มาด้วย ชั้นบอทจะได้วาดแผงเดิมซ้ำ
    return SYSTEM_BY_ID[arg]
      ? { kind: 'refresh', ownerId, systemId: arg }
      : { kind: 'refresh', ownerId };
  }
  if (action === 'open') {
    if (!SYSTEM_BY_ID[arg]) return null;
    return { kind: 'open', ownerId, systemId: arg };
  }
  if (action === 'act') {
    const dot = arg.indexOf('.');
    if (dot <= 0) return null;
    const systemId = arg.slice(0, dot);
    const actionId = arg.slice(dot + 1);
    const known = (SYSTEM_ACTIONS[systemId] || []).some(a => a.id === actionId);
    if (!known) return null;
    return { kind: 'act', ownerId, systemId, actionId };
  }
  return null;
}

// ---------- ปุ่มในแผงย่อยแต่ละระบบ ----------
// รายการนี้คือสัญญากับชั้นบอท: กดแล้วชั้นบอทต้องพาไปของเดิมที่มีอยู่แล้ว
// ไม่สร้างตรรกะซ้ำ เช่น shop.open_catalog เปิดแคตตาล็อก แผงปุ่มแบบใหม่ เดิม
// adminOnly ต่อปุ่ม แยกจาก adminOnly ของทั้งระบบ (เช่น เปิดตั๋วใครก็กดได้
// แต่ปุ่มวางแผงตั๋วเป็นของแอดมิน)
export const SYSTEM_ACTIONS = Object.freeze({
  shop: Object.freeze([
    { id: 'open_catalog', label: 'เปิดร้าน', emoji: '🛍️', style: 'Primary', adminOnly: false },
    { id: 'my_balance', label: 'เช็กเงินของฉัน', emoji: '👛', style: 'Secondary', adminOnly: false },
    { id: 'post_panel', label: 'วางแผงร้านในห้องนี้', emoji: '📌', style: 'Success', adminOnly: true },
    { id: 'set_phone', label: 'ตั้งเบอร์รับเงิน', emoji: '🧧', style: 'Secondary', adminOnly: true },
    { id: 'manage_items', label: 'จัดการสินค้า/ยศที่ขาย', emoji: '🧺', style: 'Secondary', adminOnly: true }
  ]),
  verify: Object.freeze([
    { id: 'post_panel', label: 'วางแผงยืนยันตัวตน', emoji: '📌', style: 'Success', adminOnly: true },
    { id: 'pick_role', label: 'เลือกยศสมาชิก', emoji: '🏷️', style: 'Secondary', adminOnly: true },
    { id: 'test_verify', label: 'ลองกดยืนยันเอง', emoji: '🧪', style: 'Secondary', adminOnly: true }
  ]),
  ticket: Object.freeze([
    { id: 'open_ticket', label: 'เปิดตั๋วของฉัน', emoji: '🎫', style: 'Primary', adminOnly: false },
    { id: 'post_panel', label: 'วางแผงเปิดตั๋ว', emoji: '📌', style: 'Success', adminOnly: true },
    { id: 'pick_staff_role', label: 'เลือกยศทีมงาน', emoji: '👥', style: 'Secondary', adminOnly: true }
  ]),
  cat: Object.freeze([
    { id: 'open_pack', label: 'เปิดซองการ์ด', emoji: '🐾', style: 'Primary', adminOnly: false },
    { id: 'daily', label: 'รับเหรียญวันนี้', emoji: '🎁', style: 'Success', adminOnly: false },
    { id: 'coins', label: 'เช็กเหรียญ', emoji: '👛', style: 'Secondary', adminOnly: false },
    { id: 'collection', label: 'คอลเลกชันของฉัน', emoji: '🗂️', style: 'Secondary', adminOnly: false },
    { id: 'top', label: 'อันดับนักสะสม', emoji: '🏆', style: 'Secondary', adminOnly: false },
    { id: 'drop', label: 'ดรอปเลือกหนึ่งจากสาม', emoji: '🌠', style: 'Secondary', adminOnly: false },
    { id: 'battle', label: 'ห้องต่อสู้การ์ด', emoji: '⚔️', style: 'Secondary', adminOnly: false }
  ]),
  support: Object.freeze([
    { id: 'ask', label: 'ถามซัพพอร์ต', emoji: '💬', style: 'Primary', adminOnly: false },
    { id: 'faq', label: 'คำถามที่พบบ่อย', emoji: '📘', style: 'Secondary', adminOnly: false },
    { id: 'open_ticket', label: 'คุยกับทีมงาน', emoji: '🎫', style: 'Secondary', adminOnly: false }
  ]),
  ai: Object.freeze([
    { id: 'chat', label: 'คุยกับ meovv AI', emoji: '🐱', style: 'Primary', adminOnly: false },
    { id: 'image', label: 'สร้างรูป', emoji: '🎨', style: 'Secondary', adminOnly: false },
    { id: 'quota', label: 'ดูโควตา', emoji: '📊', style: 'Secondary', adminOnly: false }
  ]),
  guard: Object.freeze([
    { id: 'preset_normal', label: 'เปิดแบบปกติ (แนะนำ)', emoji: '🛡️', style: 'Success', adminOnly: true },
    { id: 'preset_light', label: 'เปิดแบบเบา', emoji: '🌿', style: 'Secondary', adminOnly: true },
    { id: 'preset_strict', label: 'เปิดแบบเข้ม', emoji: '🔒', style: 'Secondary', adminOnly: true },
    { id: 'turn_off', label: 'ปิดกัน raid/สแปม', emoji: '⏸️', style: 'Danger', adminOnly: true }
  ]),
  settings: Object.freeze([
    { id: 'auto_setup', label: 'ตั้งค่าทั้งหมดให้เลย', emoji: '⚡', style: 'Success', adminOnly: true },
    { id: 'welcome', label: 'ห้องต้อนรับ', emoji: '👋', style: 'Secondary', adminOnly: true },
    { id: 'roles', label: 'ยศสมาชิก/ทีมงาน', emoji: '🏷️', style: 'Secondary', adminOnly: true },
    { id: 'money', label: 'เบอร์รับเงิน/ห้องแจ้งเตือน', emoji: '🧧', style: 'Secondary', adminOnly: true },
    { id: 'test_mode', label: 'โหมดจำลอง', emoji: '🧪', style: 'Secondary', adminOnly: true },
    { id: 'template_shop', label: 'เทมเพลตร้านค้า', emoji: '🛍️', style: 'Secondary', adminOnly: true },
    { id: 'template_community', label: 'เทมเพลตชุมชน', emoji: '💬', style: 'Secondary', adminOnly: true },
    { id: 'template_game', label: 'เทมเพลตเกมการ์ด', emoji: '🐾', style: 'Secondary', adminOnly: true }
  ])
});

// ชุดตั้งค่ากัน raid แบบกดเลือก ไม่ต้องพิมพ์ตัวเลขเอง
// ทุกชุดใช้ antiRaidAction เป็น log เสมอ ระบบไม่เตะใครเองจากปุ่มเดียว
// เจ้าของอยากให้เตะบัญชีใหม่ต้องไปเปิดแยกในเว็บ Studio พร้อมคำเตือน
export const GUARD_PRESETS = Object.freeze({
  light: Object.freeze({
    labelTh: 'เบา — กันลิงก์ชวนเซิร์ฟเวอร์อื่นอย่างเดียว',
    automod: Object.freeze({
      enabled: true, antiInvite: true, antiSpam: false,
      antiRaid: false, minAccountAgeDays: 0, antiRaidAction: 'log'
    })
  }),
  normal: Object.freeze({
    labelTh: 'ปกติ — กันลิงก์ชวน สแปม และแจ้งเตือนบัญชีใหม่',
    automod: Object.freeze({
      enabled: true, antiInvite: true, antiSpam: true,
      antiRaid: true, minAccountAgeDays: 1, antiRaidAction: 'log'
    })
  }),
  strict: Object.freeze({
    labelTh: 'เข้ม — เหมือนปกติ แต่จับตาบัญชีอายุน้อยกว่า 7 วัน',
    automod: Object.freeze({
      enabled: true, antiInvite: true, antiSpam: true,
      antiRaid: true, minAccountAgeDays: 7, antiRaidAction: 'log'
    })
  })
});

// เทียบค่ากัน raid ปัจจุบันย้อนกลับเป็นชื่อโหมด ค่าที่แอดมินปรับเอง
// ต้องโชว์กำหนดเอง ห้ามเดาเป็นโหมดใกล้เคียง เดิมแผงไม่บอกโหมดปัจจุบันเลย
// กดเปลี่ยนโหมดเสร็จก็ยังไม่รู้ว่าอยู่โหมดไหน
export function currentGuardPreset(automod = {}) {
  const a = automod && typeof automod === 'object' ? automod : {};
  const on = Boolean(a.enabled || a.antiRaid || a.antiRaidEnabled);
  if (!on && !a.antiInvite && !a.antiSpam) return { id: 'off', labelTh: 'ปิดอยู่' };
  for (const [id, preset] of Object.entries(GUARD_PRESETS)) {
    const p = preset.automod;
    if (Boolean(a.enabled) === p.enabled
      && Boolean(a.antiInvite) === p.antiInvite
      && Boolean(a.antiSpam) === p.antiSpam
      && Boolean(a.antiRaid) === p.antiRaid
      && Number(a.minAccountAgeDays || 0) === p.minAccountAgeDays
      && String(a.antiRaidAction || 'log') === p.antiRaidAction) {
      return { id, labelTh: preset.labelTh };
    }
  }
  return { id: 'custom', labelTh: 'กำหนดเอง' };
}

export function guardPresetPatch(presetId, logChannelId = '') {
  const preset = GUARD_PRESETS[presetId];
  if (!preset) return null;
  return {
    automod: {
      ...preset.automod,
      ...(isDiscordId(logChannelId) ? { logChannelId: String(logChannelId) } : {})
    }
  };
}

// ---------- ตัวช่วยสร้าง component ----------
const textDisplay = content => ({ type: COMPONENT_TYPE.TextDisplay, content: truncate(content, 2000) });
const separator = () => ({ type: COMPONENT_TYPE.Separator, divider: true, spacing: 1 });
const actionRow = components => ({ type: COMPONENT_TYPE.ActionRow, components });

// แบนเนอร์บนสุดของแผง ใส่เฉพาะ URL https จริง ไม่มีรูปก็ไม่มีกรอบเปล่า
const mediaGallery = urls => ({
  type: COMPONENT_TYPE.MediaGallery,
  items: urls.filter(isHttpsUrl).slice(0, 10).map(url => ({ media: { url: String(url) } }))
});

// ข้อความคู่รูปเล็กข้าง ๆ (โลโก้/รูปประจำระบบ) ใช้ในหัวแผง
const sectionWithThumbnail = (content, thumbnailUrl) => ({
  type: COMPONENT_TYPE.Section,
  components: [textDisplay(content)],
  accessory: { type: COMPONENT_TYPE.Thumbnail, media: { url: String(thumbnailUrl) } }
});

// คำอธิบายคู่ปุ่มข้าง ๆ คนอ่านแล้วกดตรงนั้นเลย ไม่ต้องไล่หาปุ่มด้านล่าง
const sectionWithButton = (content, btn) => ({
  type: COMPONENT_TYPE.Section,
  components: [textDisplay(content)],
  accessory: btn
});

function button({ action, ownerId, arg = '', label, emoji, style = BUTTON_STYLE.Secondary, disabled = false, url }) {
  const btn = { type: COMPONENT_TYPE.Button, style, label: truncate(label, 80) };
  if (emoji) btn.emoji = { name: emoji };
  if (disabled) btn.disabled = true;
  if (style === BUTTON_STYLE.Link && url) btn.url = url;
  else btn.custom_id = encodeCustomId(action, ownerId, arg);
  return btn;
}

function containerPayload(children, { accentColor = 0xe12d84, ephemeral = true } = {}) {
  // รหัสปุ่มซ้ำในข้อความเดียวทำให้ Discord ปฏิเสธทั้งแผง ปุ่มข้าง
  // คำอธิบาย เมนูเลือก และปุ่มท้ายแผงประกอบคนละทาง ซ้ำกันได้โดยไม่รู้ตัว
  // ใบแรกคงรหัสเดิม ใบซ้ำเติม :dup2 ตัวรับอ่านเลขท้ายนี้ออกให้แล้ว
  const used = new Set();
  const walk = node => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== 'object') return node;
    const out = { ...node };
    if (out.type === COMPONENT_TYPE.Button && out.style === BUTTON_STYLE.Link) {
      delete out.custom_id;
    } else if (out.custom_id) {
      const base = String(out.custom_id).slice(0, 100);
      if (used.has(base)) {
        for (let n = 2; n < 100; n += 1) {
          const suffix = `:dup${n}`;
          const candidate = `${base.slice(0, 100 - suffix.length)}${suffix}`;
          if (!used.has(candidate)) {
            out.custom_id = candidate;
            break;
          }
        }
      } else {
        out.custom_id = base;
      }
      used.add(out.custom_id);
    }
    if (Array.isArray(out.components)) out.components = out.components.map(walk);
    if (out.accessory) out.accessory = walk(out.accessory);
    return out;
  };
  return {
    flags: MESSAGE_FLAG_IS_COMPONENTS_V2 | (ephemeral ? MESSAGE_FLAG_EPHEMERAL : 0),
    components: [{ type: COMPONENT_TYPE.Container, accent_color: accentColor, components: walk(children) }]
  };
}

export function countComponents(node) {
  if (Array.isArray(node)) return node.reduce((sum, item) => sum + countComponents(item), 0);
  if (!node || typeof node !== 'object') return 0;
  let count = typeof node.type === 'number' ? 1 : 0;
  if (Array.isArray(node.components)) count += countComponents(node.components);
  if (node.accessory) count += countComponents(node.accessory);
  return count;
}

export function totalTextChars(node) {
  if (Array.isArray(node)) return node.reduce((sum, item) => sum + totalTextChars(item), 0);
  if (!node || typeof node !== 'object') return 0;
  let sum = node.type === COMPONENT_TYPE.TextDisplay ? String(node.content || '').length : 0;
  if (Array.isArray(node.components)) sum += totalTextChars(node.components);
  if (node.accessory) sum += totalTextChars(node.accessory);
  return sum;
}

// ตรวจ ชุดข้อมูลที่ส่ง ก่อนส่ง กฎเดียวกับร้านค้า V2 แต่เขียนแยกไว้ในไฟล์นี้
// เพื่อให้แผงหลักไม่พังตามไฟล์ร้านเวลาอีกสายกำลังแก้อยู่
export function validatePayload(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object') return { ok: false, count: 0, errors: ['payload ไม่ถูกต้อง'] };
  if (!(Number(payload.flags) & MESSAGE_FLAG_IS_COMPONENTS_V2)) errors.push('ขาด flag IS_COMPONENTS_V2');
  if (payload.content) errors.push('แผงปุ่มแบบใหม่ใส่ข้อความธรรมดาร่วมไม่ได้');
  if (Array.isArray(payload.embeds) && payload.embeds.length) errors.push('แผงปุ่มแบบใหม่ใส่การ์ดข้อความร่วมไม่ได้');
  const count = countComponents(payload.components || []);
  if (count > MAX_COMPONENTS) errors.push(`component เกินเพดาน ${count}/${MAX_COMPONENTS}`);
  if (totalTextChars(payload.components || []) > MAX_TEXT_CHARS) errors.push('ข้อความรวมเกิน 4000 ตัวอักษร');
  const seenIds = new Set();
  const walk = node => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.custom_id) {
      if (String(node.custom_id).length > 100) errors.push('custom_id ยาวเกิน 100');
      if (seenIds.has(node.custom_id)) errors.push(`custom_id ซ้ำในข้อความเดียว: ${node.custom_id}`);
      seenIds.add(node.custom_id);
    }
    if (node.type === COMPONENT_TYPE.ActionRow && Array.isArray(node.components)) {
      const selects = node.components.filter(c => [3, 5, 6, 7, 8].includes(c.type));
      if (selects.length && node.components.length > 1) errors.push('ActionRow ที่มีเมนูเลือกต้องมีเมนูเดียว');
      if (node.components.length > 5) errors.push('ActionRow มีปุ่มเกิน 5');
    }
    if (node.type === COMPONENT_TYPE.StringSelect) {
      if (!Array.isArray(node.options) || !node.options.length || node.options.length > 25) {
        errors.push('เมนูเลือกต้องมีตัวเลือก 1-25 รายการ');
      }
    }
    if (node.type === COMPONENT_TYPE.MediaGallery) {
      const items = Array.isArray(node.items) ? node.items : [];
      if (!items.length || items.length > 10) errors.push('แกลเลอรีต้องมีรูป 1-10 รูป');
      if (items.some(item => !isHttpsUrl(item?.media?.url))) errors.push('รูปในแกลเลอรีต้องเป็น URL https');
    }
    if (node.type === COMPONENT_TYPE.Section) {
      const texts = Array.isArray(node.components) ? node.components : [];
      if (!texts.length || texts.length > 3 || texts.some(c => c.type !== COMPONENT_TYPE.TextDisplay)) {
        errors.push('Section ต้องมีข้อความ 1-3 ก้อน');
      }
      if (!node.accessory || ![COMPONENT_TYPE.Button, COMPONENT_TYPE.Thumbnail].includes(node.accessory.type)) {
        errors.push('Section ต้องมีปุ่มหรือรูปเล็กข้างข้อความ');
      }
      if (node.accessory?.type === COMPONENT_TYPE.Thumbnail && !isHttpsUrl(node.accessory.media?.url)) {
        errors.push('รูปเล็กข้างข้อความต้องเป็น URL https');
      }
    }
    if (Array.isArray(node.components)) walk(node.components);
    if (node.accessory) walk(node.accessory);
  };
  walk(payload.components || []);
  return { ok: errors.length === 0, count, errors };
}

// งานระบบกับงานเจ้าของแยกหัวข้อกันชัด เจ้าของเห็นเลยว่าอันไหน
// กดตั้งค่าทั้งหมดแล้วจบ อันไหนต้องลงมือเอง เช่น กรอกเบอร์รับเงิน
// อยู่ก้อนข้อความเดียว ไม่เพิ่ม component ให้แผงเกินเพดาน
function pendingText(tasks) {
  const block = (heading, list, icon) => {
    const shown = list.slice(0, 5);
    const lines = shown.map(t => `${icon} ${safeText(t.labelTh, 220)}`);
    if (list.length > shown.length) lines.push(`…และอีก ${list.length - shown.length} งาน กดรีเฟรชหลังทำเสร็จทีละอย่าง`);
    return `### ${heading} (${list.length})\n${lines.join('\n')}`;
  };
  const systemTasks = tasks.filter(t => !t.waitingOwner);
  const ownerTasks = tasks.filter(t => t.waitingOwner);
  return [
    ...(systemTasks.length ? [block('📋 งานค้าง', systemTasks, '📌')] : []),
    ...(ownerTasks.length ? [block('🙋 เจ้าของต้องทำ', ownerTasks, '⏳')] : [])
  ].join('\n');
}

// เมนูเลือกหมวดเดียวบนแผงหลัก เลือกแล้วชั้นบอทเปิดแผงย่อยของหมวดนั้น
function categorySelect(ownerId, visible, statuses) {
  return actionRow([{
    type: COMPONENT_TYPE.StringSelect,
    custom_id: encodeCustomId('pick', ownerId),
    placeholder: 'เลือกหมวดที่อยากเข้า…',
    min_values: 1,
    max_values: 1,
    options: visible.map(sys => ({
      label: truncate(sys.label, 100),
      value: sys.id,
      description: truncate(`${STATUS_LABEL_TH[statuses[sys.id]?.status] || STATUS_LABEL_TH.unknown} · ${sys.descTh}`, 100),
      emoji: { name: sys.emoji }
    }))
  }]);
}

/**
 * แผงหลัก แผงปุ่มแบบใหม่: แบนเนอร์บนสุด (ถ้ามีรูป) หัวข้อคู่รูปเล็ก
 * งานค้างโผล่ก่อนระบบอื่น แล้วระบบละแถว คำอธิบายคู่ปุ่มข้าง ๆ
 * ปิดท้ายด้วยเมนูเลือกหมวดเดียวกับปุ่มรีเฟรช/ตั้งค่าทั้งหมด
 * isAdmin=false ไม่เห็นปุ่มและงานค้างฝั่งแอดมิน แต่เห็นสถานะรวมครบ
 * bannerUrl/galleryUrls/thumbnailUrl ต้องเป็น https ไม่ใส่ก็ไม่มีกรอบเปล่า
 */
export function buildControlPanelPayload({
  guildName = '',
  ownerId,
  settings = {},
  extras = {},
  isAdmin = false,
  webUrl = '',
  bannerUrl = '',
  galleryUrls = [],
  thumbnailUrl = '',
  accentColor = 0xe12d84
} = {}) {
  const statuses = deriveSystemStatuses(settings, extras);
  const ready = countReady(statuses);
  const visible = CONTROL_SYSTEMS.filter(sys => isAdmin || !sys.adminOnly);
  const pending = derivePendingTasks(settings, extras)
    .filter(task => isAdmin || !task.adminOnly);
  const title = guildName
    ? `-# LUMA DRIFT · เมืองลอยฟ้า\n## 🐱 แผงควบคุม meovv — ${safeText(guildName, 60)}`
    : '-# LUMA DRIFT · เมืองลอยฟ้า\n## 🐱 แผงควบคุม meovv';
  // ตัวที่ตอบแผงนี้รุ่นไหนเครื่องไหน เห็นเลยไม่ต้องเดาว่าบอทเก่าค้างตอบ
  const identity = [
    extras.botVersion ? `รุ่น ${safeText(extras.botVersion, 16)}` : '',
    extras.botInstanceId ? `เครื่อง ${safeText(extras.botInstanceId, 8)}` : ''
  ].filter(Boolean).join(' · ');
  const header = `${title}\nกดปุ่มข้างระบบที่ต้องการ หรือเลือกหมวดจากเมนูด้านล่าง ไม่ต้องพิมพ์คำสั่ง\nตอนนี้พร้อมใช้ ${ready}/${CONTROL_SYSTEMS.length} ระบบ`
    + (identity ? `\n-# บอทตัวที่ตอบ: ${identity}` : '');

  const children = [];
  const gallery = [...new Set([
    panelHeaderUrl(bannerUrl, 'main'),
    ...(Array.isArray(galleryUrls) ? galleryUrls : [])
      .map(url => panelHeaderUrl(url, 'main'))
  ])];
  children.push(mediaGallery(gallery));
  const thumbnail = panelThumbnailHeaderUrl(thumbnailUrl, 'main');
  children.push(sectionWithThumbnail(header, thumbnail));
  children.push(separator());

  if (pending.length) {
    children.push(textDisplay(pendingText(pending)));
    children.push(separator());
  }

  for (const sys of visible) {
    const st = statuses[sys.id] || { status: 'unknown', noteTh: '' };
    children.push(sectionWithButton(
      `${sys.emoji} **${sys.label}** ${STATUS_LABEL_TH[st.status] || STATUS_LABEL_TH.unknown}\n${sys.descTh}`
      + (st.noteTh && st.status !== 'ready' ? `\n-# ${safeText(st.noteTh, 100)}` : ''),
      button({
        action: 'open', ownerId, arg: sys.id,
        label: st.status === 'ready' ? 'เข้าใช้งาน' : 'ไปตั้งค่า',
        emoji: sys.emoji,
        style: st.status === 'ready' ? BUTTON_STYLE.Primary : BUTTON_STYLE.Secondary
      })
    ));
  }
  if (!isAdmin) {
    children.push(textDisplay('-# เรื่องหลังบ้าน แอดมินดูแลให้อยู่ กดปุ่มด้านบนใช้งานได้เลย'));
  }

  children.push(separator());
  children.push(categorySelect(ownerId, visible, statuses));

  const footer = [
    button({ action: 'refresh', ownerId, label: 'รีเฟรชสถานะ', emoji: '🔄' })
  ];
  if (isAdmin) {
    footer.push(button({
      action: 'setup', ownerId, label: 'ตั้งค่าทั้งหมดให้เลย', emoji: '⚡',
      style: BUTTON_STYLE.Success
    }));
  }
  if (isHttpsWebUrl(webUrl)) {
    footer.push(button({
      label: 'เว็บ Studio', emoji: '🎨', style: BUTTON_STYLE.Link,
      url: String(webUrl).replace(/\/+$/, '')
    }));
  }
  children.push(actionRow(footer));
  if (gallery.some(url => /notoemoji/i.test(url)) || /notoemoji/i.test(thumbnail)) {
    children.push(textDisplay('-# อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) สัญญาอนุญาต CC BY 4.0'));
  }

  return containerPayload(children, { accentColor });
}

// คำอธิบายสั้นคู่ปุ่มในแผงย่อย อ่านแล้วรู้ว่ากดแล้วเกิดอะไร
const ACTION_DESC_TH = Object.freeze({
  'shop.open_catalog': 'ดูสินค้า ใส่ตะกร้า และจ่ายเงินในแชท',
  'shop.my_balance': 'ยอดเงินและเครดิตของบัญชีคุณ',
  'shop.post_panel': 'วางแผงร้านถาวรในห้องนี้ให้สมาชิกกดซื้อเอง',
  'shop.set_phone': 'เบอร์รับซองอั่งเปา กรอกครั้งเดียวขายจริงได้',
  'shop.manage_items': 'เพิ่ม แก้ราคา หรือปิดสินค้าและยศที่ขาย',
  'verify.post_panel': 'วางปุ่มยืนยันตัวตนให้สมาชิกใหม่กดรับยศ',
  'verify.pick_role': 'เลือกยศที่จะแจกหลังยืนยันตัวตน',
  'verify.test_verify': 'ลองกดเองหนึ่งครั้ง เช็กว่ายศเข้าจริง',
  'ticket.open_ticket': 'เปิดห้องคุยส่วนตัวกับทีมงาน',
  'ticket.post_panel': 'วางปุ่มเปิดตั๋วถาวรในห้องนี้',
  'ticket.pick_staff_role': 'เลือกยศที่เห็นห้องตั๋วของสมาชิก',
  'cat.open_pack': 'เปิดซองการ์ดลูมาดริฟต์ลุ้นตัวหายาก',
  'cat.daily': 'รับเหรียญฟรีประจำวัน',
  'cat.coins': 'ดูเหรียญคงเหลือของคุณ',
  'cat.collection': 'การ์ดทั้งหมดที่สะสมไว้',
  'cat.top': 'อันดับนักสะสมในเซิร์ฟเวอร์นี้',
  'cat.drop': 'เห็นการ์ดสามใบ เลือกเก็บหนึ่งใบ ไม่เลือกในสิบนาทีคืนเหรียญ',
  'cat.battle': 'จัดสำรับสามใบ สู้กับตัวละครประจำสนาม บัฟตามชุดการ์ด',
  'support.ask': 'ถามเรื่องร้าน ตอบจากข้อมูลร้านจริง',
  'support.faq': 'คำตอบเรื่องที่คนถามบ่อย',
  'support.open_ticket': 'คุยกับทีมงานโดยตรงเมื่อคำตอบไม่พอ',
  'ai.chat': 'คุยกับ meovv AI บัญชีเดียวกับเว็บ',
  'ai.image': 'สร้างรูปจากคำอธิบายสั้น ๆ',
  'ai.quota': 'โควตาคุยและสร้างรูปที่เหลือ',
  'guard.preset_normal': 'กันลิงก์ชวน สแปม แจ้งบัญชีใหม่ ไม่เตะใครเอง',
  'guard.preset_light': 'กันเฉพาะลิงก์ชวนเซิร์ฟเวอร์อื่น',
  'guard.preset_strict': 'เหมือนปกติ แต่จับตาบัญชีอายุน้อยกว่า 7 วัน',
  'guard.turn_off': 'หยุดกัน raid/สแปมทั้งหมด',
  'settings.auto_setup': 'สร้างห้อง ยศ แผง และคู่มือเริ่มต้นให้ครบในครั้งเดียว',
  'settings.welcome': 'ห้องและข้อความทักสมาชิกใหม่',
  'settings.roles': 'ยศสมาชิกและยศทีมงานที่ใช้อยู่',
  'settings.money': 'เบอร์รับเงินและห้องแจ้งเตือนออเดอร์',
  'settings.test_mode': 'ลองระบบโดยไม่ใช้เงินจริง',
  'settings.template_shop': 'ห้องหน้าร้าน ตั๋ว ยืนยันตัวตน และห้องทีมงานพร้อมขาย',
  'settings.template_community': 'ห้องคุย กิจกรรม และคู่มือเริ่มต้นสำหรับชุมชน',
  'settings.template_game': 'ห้องการ์ดลูมาดริฟต์ เปิดซอง ดรอป และห้องต่อสู้'
});

/**
 * แผงย่อยของระบบเดียว: แบนเนอร์ (ถ้ามี) หัวข้อคู่รูปเล็ก สถานะ
 * แล้วปุ่มละแถวคู่คำอธิบาย ปุ่มกลับแผงหลักมีเสมอ
 * ปุ่มฝั่งแอดมินถูกซ่อนเมื่อ isAdmin=false ชั้นบอทต้องตรวจสิทธิ์ซ้ำตอนกดจริง
 */
export function buildSystemPanelPayload({
  systemId,
  ownerId,
  settings = {},
  extras = {},
  isAdmin = false,
  bannerUrl = '',
  thumbnailUrl = '',
  accentColor = 0xe12d84
} = {}) {
  const sys = SYSTEM_BY_ID[systemId];
  if (!sys) return null;
  const statuses = deriveSystemStatuses(settings, extras);
  const st = statuses[systemId] || { status: 'unknown', noteTh: '' };
  const header = `-# LUMA DRIFT · เมืองลอยฟ้า\n## ${sys.emoji} ${sys.label}\n${sys.descTh}\nสถานะ: ${STATUS_LABEL_TH[st.status] || STATUS_LABEL_TH.unknown}`
    + (st.noteTh ? `\n${safeText(st.noteTh, 160)}` : '');

  const children = [];
  // ภาพหัวประจำระบบนั้น ผู้เรียกส่งภาพหลักมาให้ทุกแผงย่อยก็ยังได้
  // แบนเนอร์เมืองลอยฟ้าตรงระบบ ส่วนภาพเจ้าของจากข้างนอกจริงคงตามเดิม
  const banner = panelHeaderUrl(
    bannerUrl === PANEL_BANNER_PATH ? '' : bannerUrl, systemId);
  children.push(mediaGallery([banner]));
  const thumbnail = panelThumbnailHeaderUrl(thumbnailUrl, systemId);
  children.push(sectionWithThumbnail(header, thumbnail));
  children.push(separator());

  const actions = (SYSTEM_ACTIONS[systemId] || []).filter(a => isAdmin || !a.adminOnly);
  const guardMode = systemId === 'guard' ? currentGuardPreset(settings?.automod || {}) : null;
  for (const a of actions) {
    const isCurrentGuard = guardMode && (
      a.id === `preset_${guardMode.id}` || (a.id === 'turn_off' && guardMode.id === 'off'));
    children.push(sectionWithButton(
      `**${a.label}**${isCurrentGuard ? ' — ✅ ใช้อยู่ตอนนี้' : ''}\n${ACTION_DESC_TH[`${systemId}.${a.id}`] || sys.descTh}`,
      button({
        action: 'act', ownerId, arg: `${systemId}.${a.id}`,
        label: isCurrentGuard ? `✅ ${a.label} (ใช้อยู่)` : a.label, emoji: a.emoji,
        style: BUTTON_STYLE[a.style] || BUTTON_STYLE.Secondary,
        disabled: Boolean(isCurrentGuard)
      })
    ));
  }
  if (!actions.length) {
    children.push(textDisplay('ระบบนี้ตั้งค่าได้เฉพาะแอดมินเซิร์ฟเวอร์'));
  }

  children.push(separator());
  children.push(actionRow([
    button({ action: 'home', ownerId, label: 'กลับแผงหลัก', emoji: '⬅️' }),
    button({ action: 'refresh', ownerId, arg: systemId, label: 'รีเฟรชสถานะ', emoji: '🔄' })
  ]));
  if (/notoemoji/i.test(banner) || /notoemoji/i.test(thumbnail)) {
    children.push(textDisplay('-# อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) สัญญาอนุญาต CC BY 4.0'));
  }

  // สีแถบข้างประจำเกาะของแต่ละระบบ เห็นสีแล้วรู้ว่าอยู่แผงไหน
  const SYSTEM_ACCENT = {
    shop: 0xf59e0b, verify: 0x38bdf8, ticket: 0x22c55e, cat: 0xa855f7,
    support: 0x06b6d4, ai: 0xec4899, guard: 0xef4444, settings: 0x64748b
  };
  return containerPayload(children, {
    accentColor: SYSTEM_ACCENT[systemId] || accentColor
  });
}

/**
 * คู่มือเริ่มต้นที่ตัวติดตั้งวางถาวรในห้องทีมงาน: แบนเนอร์ หัวข้อคู่รูป
 * ขั้นตอนกดปุ่มอย่างเดียว เรื่องที่เจ้าของต้องทำเอง และเมนูเลือก
 * ความสนใจเพื่อปลดล็อกห้องเพิ่ม (interestPacks จาก lib/autoSetup.js)
 * ข้อความนี้อยู่ถาวรจึงไม่มีปุ่มผูกเจ้าของแผง เมนูปลดล็อกชั้นบอทตรวจ
 * สิทธิ์แอดมินเองตอนกดเลือก
 */
export function buildStarterGuidePayload({
  guide = {},
  interestPacks = [],
  bannerUrl = '',
  thumbnailUrl = '',
  accentColor = 0xe12d84
} = {}) {
  const lines = Array.isArray(guide.lines) ? guide.lines : [];
  const ownerLines = Array.isArray(guide.ownerLinesTh) ? guide.ownerLinesTh : [];
  // หัวข้อคู่มือประกอบให้พอดีตั้งแต่ต้นทาง ห้ามตัดรวมทั้งประโยคที่นี่
  // ชื่อเซิร์ฟเวอร์ยาวถูกย่อแบบไม่ตัดกลางอักษรมาจาก buildStarterGuide แล้ว
  const header = `-# LUMA DRIFT · เมืองลอยฟ้า\n## 📘 ${String(guide.titleTh || 'คู่มือเริ่มต้น').trim()}\nตั้งค่าให้ครบแล้ว กดปุ่มอย่างเดียว ไม่ต้องพิมพ์คำสั่ง`;
  const children = [];
  const banner = panelHeaderUrl(bannerUrl, 'guide');
  children.push(mediaGallery([banner]));
  const thumbnail = panelThumbnailHeaderUrl(thumbnailUrl, 'guide');
  children.push(sectionWithThumbnail(header, thumbnail));
  children.push(separator());
  if (lines.length) {
    children.push(textDisplay(lines.map((line, i) => `${i + 1}. ${safeText(line, 180)}`).join('\n')));
  }
  if (ownerLines.length) {
    children.push(separator());
    children.push(textDisplay(`### เจ้าของทำเองแค่นี้\n${ownerLines.map(line => `• ${safeText(line, 160)}`).join('\n')}`));
  }
  // คู่มือบอกให้เจ้าของกดปุ่มแผงหลักในห้องนี้ ปุ่มนั้นต้องอยู่บนคู่มือจริง
  // ปุ่มถาวรไม่ผูกเจ้าของคนเดียว ชั้นบอทตรวจสิทธิ์แอดมินซ้ำตอนกด
  children.push(separator());
  children.push(actionRow([{
    type: COMPONENT_TYPE.Button,
    custom_id: 'meovv_panel_main',
    label: 'เปิดแผงหลัก',
    style: 1,
    emoji: { name: '📊' }
  }]));
  const packs = (Array.isArray(interestPacks) ? interestPacks : []).slice(0, 25);
  if (packs.length) {
    children.push(separator());
    children.push(textDisplay('### อยากได้ห้องเพิ่ม เลือกความสนใจได้เลย\nเลือกกี่หมวดก็ได้ ระบบสร้างห้องให้ทันที ไม่สร้างห้องเปล่ารอไว้'));
    children.push(actionRow([{
      type: COMPONENT_TYPE.StringSelect,
      custom_id: `cp_interest:${safeText(guide.templateId || 'community', 24).replace(/[^a-z-]/g, '') || 'community'}`,
      placeholder: 'เลือกหมวดที่อยากปลดล็อก…',
      min_values: 1,
      max_values: Math.min(packs.length, 10),
      options: packs.map(pack => ({
        label: truncate(pack.labelTh, 100),
        value: String(pack.id).slice(0, 100),
        description: truncate(pack.descTh || '', 100),
        emoji: pack.emoji ? { name: pack.emoji } : undefined
      }))
    }]));
  }
  if (/notoemoji/i.test(banner) || /notoemoji/i.test(thumbnail)) {
    children.push(textDisplay('-# อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) สัญญาอนุญาต CC BY 4.0'));
  }
  return containerPayload(children, { accentColor, ephemeral: false });
}

// ---------- แผนตั้งค่าอัตโนมัติตอนเชิญบอท ----------
// แต่ละขั้นบอกว่าต้องสร้างอะไร เก็บ id ลง settings ช่องไหน ขั้นพวกนี้
// เป็นงานระบบล้วน กรอกเบอร์รับเงินเป็นงานเจ้าของแยกต่างหากใน ownerTasks
// ไม่ผูกกับขั้นวางแผงร้านและไม่นับรวมตัวเลขขั้นตั้งค่า ส่วนให้ยศทีมงาน
// กับคนจริงเจ้าของทำเองเพราะบอทแจกยศทีมงานเองไม่ได้ตามกฎ roleGuard
// ชั้นบอทต้องทำแบบ ทำซ้ำได้ไม่ซ้ำซ้อน: เจอห้อง/ยศชื่อเดิมที่ตัวเองสร้างไว้ให้ใช้ต่อ
// ไม่สร้างซ้ำ และไม่แตะห้องเดิมของเซิร์ฟเวอร์ที่ไม่ได้สร้างเอง
export const SETUP_STEPS = Object.freeze([
  Object.freeze({
    id: 'roles', labelTh: 'สร้างยศสมาชิกและยศทีมงาน',
    detailTh: 'ยศสมาชิกแจกอัตโนมัติได้ ยศทีมงานสร้างไว้เฉย ๆ เจ้าของกดให้คนจริงเอง',
    fillsSettings: Object.freeze(['autoRoleId', 'staffRoleId']),
    ownerActionTh: 'กดให้ยศทีมงานกับคนที่ไว้ใจเอง บอทไม่แจกให้'
  }),
  Object.freeze({
    id: 'channels', labelTh: 'สร้างหมวดและห้องพื้นฐาน',
    detailTh: 'ต้อนรับ ยืนยันตัวตน หน้าร้าน เปิดตั๋ว ห้องทีมงาน ห้องแจ้งเตือน',
    fillsSettings: Object.freeze(['welcomeChannelId', 'ticketCategoryId', 'ticketLogChannelId', 'paymentLogChannelId']),
    ownerActionTh: ''
  }),
  Object.freeze({
    id: 'verify_panel', labelTh: 'วางแผงยืนยันตัวตน',
    detailTh: 'ปุ่มเดียวรับยศสมาชิก ใช้ปุ่ม meovv_verify เดิม',
    fillsSettings: Object.freeze([]),
    ownerActionTh: ''
  }),
  Object.freeze({
    id: 'shop_panel', labelTh: 'วางแผงร้านค้า',
    detailTh: 'แผงร้านขายยศในห้องหน้าร้าน วางแล้วขั้นนี้เสร็จเลย',
    fillsSettings: Object.freeze([]),
    ownerActionTh: ''
  }),
  Object.freeze({
    id: 'ticket_panel', labelTh: 'วางแผงเปิดตั๋ว',
    detailTh: 'สมาชิกกดเปิดห้องคุยส่วนตัวกับทีมงานได้เลย',
    fillsSettings: Object.freeze([]),
    ownerActionTh: ''
  }),
  Object.freeze({
    id: 'guard_on', labelTh: 'เปิดกัน raid/สแปมแบบปกติ',
    detailTh: 'กันลิงก์ชวน สแปม แจ้งเตือนบัญชีใหม่ ไม่เตะใครเอง',
    fillsSettings: Object.freeze(['automod']),
    ownerActionTh: ''
  }),
  Object.freeze({
    id: 'welcome_on', labelTh: 'ห้องต้อนรับพร้อมใช้',
    detailTh: 'มีห้องต้อนรับและแผงบอกทางไปยืนยันตัวตน ข้อความทักอัตโนมัติเปิดหรือปิดตามที่แอดมินตั้งไว้',
    fillsSettings: Object.freeze(['welcomeChannelId']),
    ownerActionTh: ''
  }),
  Object.freeze({
    id: 'control_panel', labelTh: 'วางแผงหลักในห้องทีมงาน',
    detailTh: 'เจ้าของกดแผงเดียวเห็นสถานะทุกระบบและตั้งค่าต่อจากปุ่ม',
    fillsSettings: Object.freeze([]),
    ownerActionTh: ''
  })
]);

/**
 * ประเมินแผนตั้งค่าจาก settings + extras ชุดเดียวกับ deriveSystemStatuses
 * state: done | todo | blocked | skipped
 * skipped คือแบบเซิร์ฟเวอร์นี้ไม่ได้สร้างห้องนั้นตอนตั้งค่าทั้งหมด
 * กดตั้งค่าซ้ำก็ไม่จบ จึงไม่นับเป็นขั้นค้าง
 * ownerTasks คือเรื่องเจ้าของต้องทำเอง (กรอกเบอร์รับเงิน) แยกจากขั้น
 * ตั้งค่า ไม่นับใน doneCount/totalCount ตัวเลขเลยตรงกับสรุปตั้งค่า
 */
export function buildSetupPlan(settings = {}, extras = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const x = extras && typeof extras === 'object' ? extras : {};
  const automod = s.automod && typeof s.automod === 'object' ? s.automod : {};

  // ขั้นวางแผงร้านตัดสินจากแผงที่วางจริงอย่างเดียว ยศขายศูนย์
  // เป็นสถานะระบบร้านใน deriveSystemStatuses แยกกัน กดตั้งค่า
  // ทั้งหมดสร้างรายการยศให้เซิร์ฟใหม่เองไม่ได้ จึงไม่เอามาค้าง
  // เป็นขั้นตั้งค่า ส่วนเซิร์ฟที่เคยขายตัวกู้รายการจะเติมให้เอง
  const doneById = {
    roles: hasId(s.autoRoleId) && hasId(s.staffRoleId),
    channels: hasId(s.welcomeChannelId) && hasId(s.ticketCategoryId),
    verify_panel: x.verifyPanelPosted === true,
    shop_panel: x.shopPanelPosted === true,
    ticket_panel: x.ticketPanelPosted === true,
    guard_on: Boolean(automod.enabled || automod.antiRaid) && hasId(automod.logChannelId),
    // ห้องต้อนรับมีแล้วคือตั้งค่าครบ ข้อความทักอัตโนมัติปิดอยู่เป็น
    // ทางเลือกของแอดมิน ตัวตั้งค่าจะไม่เปิดทับให้ เดิมนับเป็นขั้นค้าง
    // ตลอด กดตั้งค่าทั้งหมดกี่รอบแผงหลักก็ยังบอกเหลือหนึ่งขั้น
    welcome_on: hasId(s.welcomeChannelId),
    control_panel: x.controlPanelPosted === true
  };
  // แบบชุมชนเริ่มจากห้องพื้นฐาน ไม่มีห้องหน้าร้านและห้องตั๋วตอนตั้งค่า
  // แผงสองใบนี้จึงไม่ใช่ขั้นค้างของตั้งค่าทั้งหมด ปลดล็อกห้องทีหลัง
  // แล้ววางแผงจริง สถานะจะกลายเป็น done จาก extras เอง
  // แต่มีของขายตั้งไว้จริงแล้ว ร้านเปิดใช้อยู่ ไม่ใช่หมวดที่ยังไม่ปลดล็อก
  // ขั้นวางแผงร้านต้องค้างให้เห็นและกดตั้งค่าทั้งหมดวางให้จบ เดิมข้าม
  // ขั้นนี้ตลอด แผนบอกตั้งค่าครบแต่สถานะร้านรอตั้งค่า ค้าง 7/8 ไม่จบ
  const hasSaleItems = validRoleShopItems(s.roleShopItems).length > 0
    || Number(x.roleShopItemCount) > 0;
  const skippedById = {
    shop_panel: s.setupTemplateId === 'community' && !doneById.shop_panel
      && !hasSaleItems,
    ticket_panel: s.setupTemplateId === 'community' && !doneById.ticket_panel
  };

  // ชั้นบอทบอกมาได้ว่าขั้นไหนติดสิทธิ์อะไร ห้องไหน เช่น บอทเห็นห้อง
  // ยืนยันตัวตนไม่ได้เพราะห้องปิดสิทธิ์ไว้และซ่อมเองไม่ได้ ขั้นแบบนี้
  // กดตั้งค่าซ้ำกี่รอบก็ไม่จบ ต้องแยกเป็น blocked พร้อมทางแก้ชัด ๆ
  // ไม่นับเป็นขั้นค้างธรรมดาที่กดปุ่มเดียวจบ
  const blockedById = x.setupBlocked && typeof x.setupBlocked === 'object'
    ? x.setupBlocked : {};
  const steps = SETUP_STEPS.map(step => {
    // แผงร้านวางแล้วคือขั้นนี้เสร็จ เบอร์รับเงินไม่ดึงขั้นกลับเป็นค้าง
    let state = doneById[step.id] ? 'done'
      : skippedById[step.id] ? 'skipped' : 'todo';
    const blockedTh = state === 'todo' && blockedById[step.id]
      ? safeText(blockedById[step.id], 220) : '';
    if (blockedTh) state = 'blocked';
    return { ...step, state, ...(blockedTh ? { blockedTh } : {}) };
  });

  return {
    steps,
    doneCount: steps.filter(step => step.state === 'done').length,
    totalCount: steps.filter(step => step.state !== 'skipped').length,
    nextStep: steps.find(step => step.state === 'todo') || null,
    // เดิมเบอร์รับเงินทำให้ขั้นวางแผงร้านเป็น waiting_owner ตัวเลขเลย
    // ไม่ตรงสรุปตั้งค่า ตอนนี้แยกเป็น ownerTasks ไม่ใช่ขั้นตั้งค่าแล้ว
    waitingOwner: [],
    ownerTasks: hasWalletPhone(s) ? [] : [{
      id: 'wallet_phone',
      labelTh: 'กรอกเบอร์รับเงินไว้รับซองอั่งเปา ยอดเงินในเซิร์ฟซื้อยศได้อยู่แล้ว'
    }],
    blocked: steps.filter(step => step.state === 'blocked')
  };
}

// ---------- ตอบรับทันที งานหนักเข้าคิว ----------
// Discord ให้เวลาตอบรับปุ่มราว 3 วินาที เดิมปุ่มแผงหลักหลายปุ่มไปสแกน
// แผงสี่ห้องเรียงกัน รอโฮสต์ และเปิดฐานการ์ดก่อนตอบรับ เลยหมดเวลา
// กติกาตรงนี้: ทุกปุ่มตอบรับก่อนเริ่มงานช้าเสมอ งานหนักเข้าคิวตามชนิด
// กดซ้ำระหว่างงานเดิมยังวิ่งอยู่ให้รอผลเดียวกัน ไม่เริ่มงานซ้อน
// ปุ่มเปิดหน้าต่างกรอก (modal) ตอบรับด้วยการเปิดหน้าต่างทันทีอย่างเดียว
// defer ก่อนแล้วเปิดหน้าต่างต่อไม่ได้

const MODAL_ACTIONS = new Set([
  'shop.set_phone', 'settings.money', 'support.ask', 'ai.chat', 'ai.image'
]);
const DEFER_REPLY_ACTIONS = new Set([
  'shop.post_panel', 'verify.post_panel', 'ticket.post_panel', 'ai.quota',
  // เมนูถามตอบต้องโผล่ทันทีที่กด ตอบรับก่อนประกอบเมนูเสมอ
  'support.faq'
]);

/**
 * แผนตอบรับของปุ่มหนึ่งปุ่มจาก intent ของ parseIntent
 * ack: deferUpdate | deferReply | modal | reply
 * heavy: งานช้าที่ต้องเข้าคิว, dedupe: กดซ้ำรอผลเดิมไม่ทำซ้อน
 */
export function panelAckPlan(intent = {}) {
  const kind = String(intent?.kind || '');
  const actionKey = intent?.systemId && intent?.actionId
    ? `${intent.systemId}.${intent.actionId}` : '';
  if (kind === 'home' || kind === 'refresh' || kind === 'open' || kind === 'pick') {
    // วาดแผงต้องสแกนห้องและถามโฮสต์ก่อน ช้ากว่าเวลาตอบรับเสมอ
    return { ack: 'deferUpdate', heavy: true, dedupe: true, job: 'panel-view' };
  }
  if (kind === 'setup' || actionKey === 'settings.auto_setup') {
    return { ack: 'deferUpdate', heavy: true, dedupe: true, job: 'setup' };
  }
  if (MODAL_ACTIONS.has(actionKey)) {
    return { ack: 'modal', heavy: false, dedupe: false, job: actionKey };
  }
  if (DEFER_REPLY_ACTIONS.has(actionKey)) {
    return { ack: 'deferReply', heavy: true, dedupe: true, job: actionKey };
  }
  if (actionKey.startsWith('guard.')) {
    return { ack: 'deferUpdate', heavy: true, dedupe: true, job: 'guard' };
  }
  if (actionKey.startsWith('settings.template_')) {
    return { ack: 'reply', heavy: false, dedupe: false, job: actionKey };
  }
  return { ack: 'reply', heavy: false, dedupe: false, job: actionKey || kind };
}

export function panelJobKey(guildId, intent = {}) {
  const plan = panelAckPlan(intent);
  // เปิดแผงคนละระบบไม่ต้องรอคิวกัน กดปุ่มเดิมซ้ำถึงจะรอผลเดียวกัน
  const target = plan.job === 'panel-view' ? `:${intent?.systemId || 'home'}` : '';
  return `panel:${String(guildId || '')}:${plan.job}${target}`;
}

/**
 * คิวงานแผง: กุญแจเดียวกันทำทีละงาน กุญแจต่างกันทำพร้อมกัน
 * dedupe=true กดซ้ำระหว่างงานเดิมวิ่งอยู่ คืนผลของงานเดิม ไม่เริ่มซ้อน
 */
export function createPanelJobQueue() {
  const tails = new Map();
  const inFlight = new Map();
  return {
    run(key, fn, { dedupe = false } = {}) {
      const k = String(key || '');
      if (dedupe && inFlight.has(k)) return inFlight.get(k);
      const previous = tails.get(k) || Promise.resolve();
      const task = previous.catch(() => null).then(() => fn());
      tails.set(k, task);
      if (dedupe) inFlight.set(k, task);
      task.finally(() => {
        if (tails.get(k) === task) tails.delete(k);
        if (inFlight.get(k) === task) inFlight.delete(k);
      }).catch(() => null);
      return task;
    },
    has(key) {
      return tails.has(String(key || ''));
    }
  };
}

const sharedPanelQueue = () => {
  if (!globalThis.__meovvPanelJobQueue) {
    globalThis.__meovvPanelJobQueue = createPanelJobQueue();
  }
  return globalThis.__meovvPanelJobQueue;
};

/**
 * เดินปุ่มแผงหลักตามกติกา: ตอบรับก่อน แล้วค่อยทำงานช้าในคิว
 * ack(plan) คือ deferUpdate/deferReply/showModal/reply ของชั้นบอท
 * work() คือสแกนห้อง ถามโฮสต์ วางแผง ตั้งค่า แล้วแก้ข้อความตอบกลับ
 * ตอบรับไม่ทันหรือพัง คืน ok:false พร้อมเหตุผล ไม่เริ่มงานหนักต่อ
 * (งานที่เริ่มทั้งที่ปุ่มหมดเวลาแล้วคือที่มาของห้อง/แผงซ้ำ)
 */
export async function runPanelIntent({
  intent, guildId = '', ack, work, queue = sharedPanelQueue()
} = {}) {
  const plan = panelAckPlan(intent);
  try {
    await ack(plan);
  } catch (err) {
    return {
      ok: false, plan, ackFailed: true,
      errorTh: 'ตอบรับปุ่มไม่ทัน กดปุ่มอีกครั้งได้เลย ระบบยังไม่ได้เริ่มงานอะไร'
    };
  }
  if (typeof work !== 'function') return { ok: true, plan, result: null };
  const runWork = () => work(plan);
  const result = plan.heavy
    ? await queue.run(panelJobKey(guildId, intent), runWork, { dedupe: plan.dedupe })
    : await runWork();
  return { ok: true, plan, result };
}

/**
 * ตรวจสถานะจริงหลายจุดพร้อมกัน ไม่เรียงกันรอทีละจุด
 * probes: { ชื่อ: () => Promise<ค่า> } จุดไหนช้าเกินเวลาหรือพัง
 * คืน undefined ให้สถานะออกเป็น ไม่ทราบ แทนการเดาว่าปกติหรือค้างทั้งแผง
 */
export async function runPanelProbes(probes = {}, { timeoutMs = 2500 } = {}) {
  const entries = Object.entries(probes && typeof probes === 'object' ? probes : {})
    .filter(([, fn]) => typeof fn === 'function');
  const settled = await Promise.all(entries.map(async ([name, fn]) => {
    let timer;
    try {
      const value = await Promise.race([
        Promise.resolve().then(() => fn()),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('probe timeout')), timeoutMs);
          timer.unref?.();
        })
      ]);
      return [name, value];
    } catch {
      return [name, undefined];
    } finally {
      clearTimeout(timer);
    }
  }));
  return Object.fromEntries(settled);
}
