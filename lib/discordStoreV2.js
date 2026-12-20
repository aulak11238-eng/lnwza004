// discordStoreV2.js — ร้านค้าในแชท Discord ด้วย Components V2 (เฟส 3 ส่วน C)
//
// สถาปัตยกรรม: ไฟล์นี้เป็นตรรกะล้วน (ESM, ไม่มี side effect, ไม่ import discord.js)
// สร้าง payload เป็น JSON ดิบตาม Discord API โดยตรง จึงส่งได้ทั้งผ่าน
// discord.js (interaction.reply/update รับ raw component JSON ได้) และผ่าน REST ตรง ๆ
// ชั้น Discord จริงอยู่ที่ bot/XM_SYSTEM/DiscordStoreV2.js
//
// กฎเหล็กด้านเงิน/ของ:
// - ราคา/สต็อก/ออเดอร์ตัดสินโดย lib/store.js เดิมเท่านั้น (createWebOrder คิดราคาฝั่งเซิร์ฟเวอร์)
// - ไฟล์นี้ไม่ตัดสินว่า "จ่ายแล้ว" เอง: PromptPay ต้องผ่าน payOrderWithSlip (ตรวจสลิปเดิม)
//   TrueMoney ต้องผ่าน redeemTrueMoneyVoucher + recordVoucherOrderPayment เดิม
// - ส่งของ/ให้ยศได้เฉพาะออเดอร์สถานะ paid/delivered จากระบบเดิม และกันส่งซ้ำด้วย ledger
// - ยศสิทธิ์ผู้ดูแลถูกบล็อกด้วย lib/roleGuard.js เสมอ ไม่ว่าสินค้าจะตั้ง roleId อะไรไว้
// - ไม่ขายสินค้าผิดกฎ Discord (Nitro/บัญชี/โทเคน/ปั้มสมาชิก ฯลฯ) — หมวดต้องห้ามถูกตัดจากแคตตาล็อก

import { assertGrantableRole } from './roleGuard.js';
import {
  BLOCKED_AFFILIATE_CATEGORIES,
  detectReferralCycle,
  isValidAffiliateCode,
  normalizeAffiliateCode
} from './affiliate.js';

// ---------- ค่าคงที่ Discord Components V2 ----------
export const MESSAGE_FLAG_EPHEMERAL = 64; // 1 << 6
export const MESSAGE_FLAG_IS_COMPONENTS_V2 = 32768; // 1 << 15
export const MAX_COMPONENTS = 40; // เพดานรวมทุกชั้นตาม Discord docs
export const MAX_TEXT_CHARS = 4000; // ข้อความรวมใน TextDisplay ทั้งข้อความ
export const CATALOG_PAGE_SIZE = 5;
export const MAX_CART_LINES = 8; // ชนิดสินค้าสูงสุดในตะกร้า (คุมจำนวน component)
export const MAX_CART_QTY = 15; // ตรงกับเพดาน items ของ store.createWebOrder
export const CART_TTL_MS = 30 * 60 * 1000;

export const COMPONENT_TYPE = Object.freeze({
  ActionRow: 1,
  Button: 2,
  StringSelect: 3,
  TextInput: 4,
  UserSelect: 5,
  Section: 9,
  TextDisplay: 10,
  Thumbnail: 11,
  MediaGallery: 12,
  File: 13,
  Separator: 14,
  Container: 17
});

export const BUTTON_STYLE = Object.freeze({ Primary: 1, Secondary: 2, Success: 3, Danger: 4, Link: 5 });

// หมวดสินค้าที่ห้ามขายในร้าน Discord (ผิดกฎ Discord) — ใช้ชุดเดียวกับ affiliate
export const BLOCKED_PRODUCT_CATEGORIES = Object.freeze([...BLOCKED_AFFILIATE_CATEGORIES]);

const DISCORD_ID_RE = /^\d{15,22}$/;
export const isDiscordId = value => DISCORD_ID_RE.test(String(value || '').trim());

const money = value => Math.round((Number(value) || 0) * 100) / 100;
export const formatThb = value => `฿${money(value).toLocaleString('th-TH', { minimumFractionDigits: money(value) % 1 ? 2 : 0 })}`;

function truncate(text, max) {
  const s = String(text ?? '').trim();
  return s.length > max ? `${s.slice(0, Math.max(0, max - 1))}…` : s;
}

// ตัด markdown ที่อาจถูกใช้หลอก/พังเลย์เอาต์จากชื่อสินค้า-คำอธิบายที่แอดมินกรอก
function safeText(text, max) {
  return truncate(String(text ?? '').replace(/@(everyone|here)/gi, '@\u200b$1'), max);
}

function isHttpsUrl(value) {
  try {
    return new URL(String(value || '')).protocol === 'https:';
  } catch {
    return false;
  }
}

// ---------- custom_id codec ----------
// รูปแบบ dsv2:<action>:<ownerId>:<arg> — ownerId คือเจ้าของตะกร้า/ออเดอร์
// ปุ่มทุกปุ่มผูกเจ้าของไว้ คนอื่นกดแทนไม่ได้ (ชั้นบอทตรวจด้วย isOwnerAction)
const CUSTOM_ID_PREFIX = 'dsv2';

export function encodeCustomId(action, ownerId, arg = '') {
  const cleanAction = String(action || '').replace(/[^a-z_]/g, '').slice(0, 24);
  const cleanArg = String(arg || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
  return `${CUSTOM_ID_PREFIX}:${cleanAction}:${String(ownerId || '')}:${cleanArg}`.slice(0, 100);
}

export function parseCustomId(customId) {
  const parts = String(customId || '').split(':');
  if (parts.length !== 4 || parts[0] !== CUSTOM_ID_PREFIX) return null;
  const [, action, ownerId, arg] = parts;
  if (!action || !isDiscordId(ownerId)) return null;
  return { action, ownerId, arg };
}

export function isOwnerAction(customId, userId) {
  const parsed = parseCustomId(customId);
  return Boolean(parsed) && parsed.ownerId === String(userId || '');
}

// ---------- ตัวช่วยสร้าง component (JSON ดิบ) ----------
const textDisplay = content => ({ type: COMPONENT_TYPE.TextDisplay, content: truncate(content, 2000) });
const separator = () => ({ type: COMPONENT_TYPE.Separator, divider: true, spacing: 1 });
const button = ({ action, ownerId, arg = '', label, style = BUTTON_STYLE.Secondary, emoji, disabled = false, url }) => {
  const btn = { type: COMPONENT_TYPE.Button, style, label: truncate(label, 80) };
  if (emoji) btn.emoji = { name: emoji };
  if (disabled) btn.disabled = true;
  if (style === BUTTON_STYLE.Link && url) btn.url = url;
  else btn.custom_id = encodeCustomId(action, ownerId, arg);
  return btn;
};
const actionRow = components => ({ type: COMPONENT_TYPE.ActionRow, components });

function containerPayload(children, { accentColor = 0xe12d84, ephemeral = true } = {}) {
  return {
    flags: MESSAGE_FLAG_IS_COMPONENTS_V2 | (ephemeral ? MESSAGE_FLAG_EPHEMERAL : 0),
    components: [{ type: COMPONENT_TYPE.Container, accent_color: accentColor, components: children }]
  };
}

// นับ component ทุกชั้นแบบที่ Discord นับ (รวม Container/Section/ActionRow และลูกข้างใน)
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

// ตรวจ payload ก่อนส่ง: flag V2, ไม่เกิน 40 component, ข้อความรวมไม่เกิน 4000,
// ไม่มี content/embeds (Components V2 ห้ามใช้ร่วม), custom_id ไม่เกิน 100 ตัวอักษร
export function validatePayload(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object') return { ok: false, count: 0, errors: ['payload ไม่ถูกต้อง'] };
  if (!(Number(payload.flags) & MESSAGE_FLAG_IS_COMPONENTS_V2)) errors.push('ขาด flag IS_COMPONENTS_V2');
  if (payload.content) errors.push('Components V2 ใช้ content ร่วมไม่ได้');
  if (Array.isArray(payload.embeds) && payload.embeds.length) errors.push('Components V2 ใช้ embeds ร่วมไม่ได้');
  const count = countComponents(payload.components || []);
  if (count > MAX_COMPONENTS) errors.push(`component เกินเพดาน ${count}/${MAX_COMPONENTS}`);
  if (totalTextChars(payload.components || []) > MAX_TEXT_CHARS) errors.push('ข้อความรวมเกิน 4000 ตัวอักษร');
  const walk = node => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.custom_id && String(node.custom_id).length > 100) errors.push('custom_id ยาวเกิน 100');
    if (node.type === COMPONENT_TYPE.ActionRow && Array.isArray(node.components)) {
      const selects = node.components.filter(c => [3, 5, 6, 7, 8].includes(c.type));
      if (selects.length && node.components.length > 1) errors.push('ActionRow ที่มีเมนูเลือกต้องมีเมนูเดียว');
      if (node.components.length > 5) errors.push('ActionRow มีปุ่มเกิน 5');
    }
    if (node.type === COMPONENT_TYPE.StringSelect && Array.isArray(node.options) && node.options.length > 25) {
      errors.push('StringSelect มีตัวเลือกเกิน 25');
    }
    if (Array.isArray(node.components)) walk(node.components);
    if (node.accessory) walk(node.accessory);
  };
  walk(payload.components || []);
  return { ok: errors.length === 0, count, errors };
}

export function isEphemeralPayload(payload) {
  return Boolean(Number(payload?.flags) & MESSAGE_FLAG_EPHEMERAL);
}

// ---------- แคตตาล็อก ----------
// แปลงสินค้าจาก store.listPublicStock() ให้ปลอดภัยสำหรับแสดงใน Discord
// คืน null ถ้าขายใน Discord ไม่ได้ (หมวดต้องห้าม/ราคาไม่ถูกต้อง/ไม่มี id)
export function sanitizeProduct(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
  const title = safeText(raw.title, 90);
  const price = money(raw.price);
  const category = String(raw.category || 'digital').trim().toLowerCase();
  if (!id || !title || !(price > 0)) return null;
  if (BLOCKED_PRODUCT_CATEGORIES.includes(category)) return null;
  const unlimited = Boolean(raw.unlimited);
  const availableCount = unlimited ? 999 : Math.max(0, Math.floor(Number(raw.availableCount) || 0));
  return {
    id,
    title,
    category,
    price,
    originalPrice: money(raw.originalPrice) > price ? money(raw.originalPrice) : price,
    flashSaleActive: Boolean(raw.flashSaleActive),
    badge: safeText(raw.badge, 40),
    description: safeText(raw.description, 220),
    image: isHttpsUrl(raw.image) ? String(raw.image) : '',
    roleId: isDiscordId(raw.roleId) ? String(raw.roleId) : '',
    unlimited,
    availableCount,
    inStock: unlimited || availableCount > 0,
    warrantyDays: Math.max(0, Math.floor(Number(raw.warrantyDays) || 0))
  };
}

export function sellableProducts(rawProducts) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(rawProducts) ? rawProducts : []) {
    const product = sanitizeProduct(raw);
    if (!product || seen.has(product.id)) continue;
    seen.add(product.id);
    out.push(product);
  }
  return out;
}

export function paginateCatalog(products, page = 0, pageSize = CATALOG_PAGE_SIZE) {
  const list = Array.isArray(products) ? products : [];
  const size = Math.max(1, Math.min(10, Math.floor(pageSize) || CATALOG_PAGE_SIZE));
  const pageCount = Math.max(1, Math.ceil(list.length / size));
  const safePage = Math.min(pageCount - 1, Math.max(0, Math.floor(Number(page) || 0)));
  return {
    items: list.slice(safePage * size, safePage * size + size),
    page: safePage,
    pageCount,
    total: list.length
  };
}

function stockLine(product) {
  if (!product.inStock) return '🔴 หมดสต็อกชั่วคราว';
  if (product.unlimited) return '🟢 พร้อมส่ง/เปิดสิทธิ์ทันทีหลังชำระ';
  return product.availableCount <= 3 ? `🟡 เหลือ ${product.availableCount} ชิ้น` : `🟢 พร้อมส่ง (เหลือ ${product.availableCount})`;
}

export function buildCatalogPayload({
  products = [],
  page = 0,
  ownerId,
  cartCount = 0,
  storeName = 'meovv STORE',
  bannerUrl = '',
  accentColor = 0xe12d84,
  ephemeral = true,
  testMode = false
} = {}) {
  const { items, page: safePage, pageCount, total } = paginateCatalog(products, page);
  const children = [
    textDisplay(`# 🛍️ ${safeText(storeName, 60)}\nร้านค้าในแชท — เลือกสินค้าใส่ตะกร้า จ่ายด้วย PromptPay หรือซองอั่งเปา TrueMoney ส่งของอัตโนมัติหลังระบบยืนยันยอด\n-# หน้านี้เห็นเฉพาะคุณ · หน้า ${safePage + 1}/${pageCount} · สินค้า ${total} รายการ`)
  ];
  if (isHttpsUrl(bannerUrl)) {
    children.push({ type: COMPONENT_TYPE.MediaGallery, items: [{ media: { url: bannerUrl } }] });
  }
  if (testMode) {
    children.push(textDisplay('🧪 **เซิร์ฟเวอร์นี้อยู่ในโหมดทดสอบ** กดปุ่ม **สร้างออเดอร์ทดสอบ** เพื่อเดินวงสลิปจำลองได้เลย ไม่โอนเงินจริง และอนุมัติแล้วก็ไม่มอบยศ/ของจริง'));
  }
  children.push(separator());

  if (!items.length) {
    children.push(textDisplay('ตอนนี้ยังไม่มีสินค้าที่เปิดขายใน Discord ครับ ลองใหม่อีกครั้งภายหลังหรือดูหน้าร้านบนเว็บ'));
  }
  for (const product of items) {
    const priceText = product.flashSaleActive && product.originalPrice > product.price
      ? `~~${formatThb(product.originalPrice)}~~ **${formatThb(product.price)}** ⚡ Flash Sale`
      : `**${formatThb(product.price)}**`;
    const meta = [product.badge, product.warrantyDays ? `ประกัน ${product.warrantyDays} วัน` : '', product.roleId ? 'มี ยศแถม' : '']
      .filter(Boolean).join(' · ');
    children.push({
      type: COMPONENT_TYPE.Section,
      components: [textDisplay(
        `### ${product.title}\n${priceText} · ${stockLine(product)}${meta ? `\n-# ${meta}` : ''}${product.description ? `\n${product.description}` : ''}`
      )],
      accessory: button({
        action: 'add', ownerId, arg: product.id,
        label: product.inStock ? 'ใส่ตะกร้า' : 'หมดสต็อก',
        emoji: '🛒', style: BUTTON_STYLE.Primary, disabled: !product.inStock
      })
    });
  }

  const inStockItems = items.filter(p => p.inStock);
  if (inStockItems.length) {
    children.push(actionRow([{
      type: COMPONENT_TYPE.StringSelect,
      custom_id: encodeCustomId('pick', ownerId),
      placeholder: 'เลือกสินค้าเร็ว ๆ เพื่อใส่ตะกร้า…',
      min_values: 1,
      max_values: 1,
      options: inStockItems.slice(0, 25).map(p => ({
        label: truncate(`${p.title} — ${formatThb(p.price)}`, 100),
        value: p.id,
        description: truncate(stockLine(p), 100)
      }))
    }]));
  }
  children.push(separator());
  children.push(actionRow([
    button({ action: 'page', ownerId, arg: String(safePage - 1), label: 'ก่อนหน้า', emoji: '◀️', disabled: safePage <= 0 }),
    button({ action: 'page', ownerId, arg: String(safePage + 1), label: 'ถัดไป', emoji: '▶️', disabled: safePage >= pageCount - 1 }),
    button({
      action: 'cart', ownerId, label: cartCount > 0 ? `ตะกร้า (${cartCount})` : 'ตะกร้า',
      emoji: '🧺', style: cartCount > 0 ? BUTTON_STYLE.Success : BUTTON_STYLE.Secondary
    }),
    button({ action: 'myref', ownerId, label: 'รหัสแนะนำของฉัน', emoji: '🤝' })
  ]));
  children.push(actionRow([
    ...(testMode
      ? [button({ action: 'test_order', ownerId, label: 'สร้างออเดอร์ทดสอบ (ไม่จ่ายจริง)', emoji: '🧪', style: BUTTON_STYLE.Primary })]
      : []),
    button({ action: 'test_panel', ownerId, label: 'แผงโหมดทดสอบ', emoji: '🧪' })
  ]));
  return containerPayload(children, { accentColor, ephemeral });
}

// ---------- ตะกร้า (in-memory + TTL) ----------
// เก็บเฉพาะ productId + จำนวน + ของขวัญ/รหัสแนะนำ ไม่เก็บราคา (ราคาตัดสินตอนสร้างออเดอร์)
export function createCartStore({ ttlMs = CART_TTL_MS, now = () => Date.now() } = {}) {
  const sessions = new Map();
  const keyOf = (guildId, userId) => `${String(guildId || 'dm')}:${String(userId || '')}`;

  function prune() {
    const t = now();
    for (const [key, session] of sessions) {
      if (t - session.updatedAt > ttlMs) sessions.delete(key);
    }
  }

  function get(guildId, userId) {
    prune();
    const key = keyOf(guildId, userId);
    let session = sessions.get(key);
    if (!session) {
      session = {
        guildId: String(guildId || ''), userId: String(userId || ''),
        lines: new Map(), giftUserId: '', giftMessage: '', referralCode: '',
        page: 0, updatedAt: now()
      };
      sessions.set(key, session);
    }
    return session;
  }

  function touch(session) { session.updatedAt = now(); return session; }
  const totalQty = session => [...session.lines.values()].reduce((sum, qty) => sum + qty, 0);

  return {
    get,
    prune,
    totalQty,
    add(guildId, userId, productId) {
      const session = get(guildId, userId);
      const id = String(productId || '');
      if (!session.lines.has(id) && session.lines.size >= MAX_CART_LINES) {
        return { ok: false, error: `ตะกร้าใส่สินค้าได้สูงสุด ${MAX_CART_LINES} ชนิดต่อครั้ง` };
      }
      if (totalQty(session) >= MAX_CART_QTY) {
        return { ok: false, error: `ตะกร้าใส่ได้สูงสุด ${MAX_CART_QTY} ชิ้นต่อออเดอร์` };
      }
      session.lines.set(id, (session.lines.get(id) || 0) + 1);
      touch(session);
      return { ok: true, session, count: totalQty(session) };
    },
    remove(guildId, userId, productId) {
      const session = get(guildId, userId);
      const id = String(productId || '');
      const qty = session.lines.get(id) || 0;
      if (qty <= 1) session.lines.delete(id);
      else session.lines.set(id, qty - 1);
      touch(session);
      return { ok: true, session, count: totalQty(session) };
    },
    clear(guildId, userId) {
      const session = get(guildId, userId);
      session.lines.clear();
      session.giftUserId = '';
      session.giftMessage = '';
      touch(session);
      return session;
    },
    setGift(guildId, userId, giftUserId, giftMessage = '') {
      const session = get(guildId, userId);
      session.giftUserId = String(giftUserId || '');
      session.giftMessage = truncate(giftMessage, 200);
      return touch(session);
    },
    setReferral(guildId, userId, code) {
      const session = get(guildId, userId);
      session.referralCode = normalizeAffiliateCode(code || '');
      return touch(session);
    },
    setPage(guildId, userId, page) {
      const session = get(guildId, userId);
      session.page = Math.max(0, Math.floor(Number(page) || 0));
      return touch(session);
    }
  };
}

// จับคู่ตะกร้ากับแคตตาล็อกปัจจุบันเพื่อแสดงผล (ราคาปัจจุบัน ไม่ใช่ราคาตอนใส่ตะกร้า)
export function resolveCartLines(session, products) {
  const byId = new Map((Array.isArray(products) ? products : []).map(p => [p.id, p]));
  const lines = [];
  const missing = [];
  for (const [productId, qty] of session?.lines || []) {
    const product = byId.get(productId);
    if (!product) { missing.push(productId); continue; }
    lines.push({ product, qty, lineTotal: money(product.price * qty) });
  }
  return {
    lines,
    missing,
    total: money(lines.reduce((sum, line) => sum + line.lineTotal, 0)),
    count: lines.reduce((sum, line) => sum + line.qty, 0)
  };
}

export function buildCartPayload({
  session, products = [], ownerId, accentColor = 0xe12d84, ephemeral = true
} = {}) {
  const { lines, missing, total, count } = resolveCartLines(session, products);
  const children = [
    textDisplay(`# 🧺 ตะกร้าของคุณ\n-# เห็นเฉพาะคุณ · ราคาสุดท้ายระบบคิดตอนสร้างออเดอร์ (รวมส่วนลด/โปรโมชันถ้ามี)`),
    separator()
  ];
  if (!lines.length) {
    children.push(textDisplay('ตะกร้ายังว่างอยู่ กดปุ่มด้านล่างกลับไปเลือกสินค้าได้เลย'));
  }
  for (const line of lines.slice(0, MAX_CART_LINES)) {
    children.push({
      type: COMPONENT_TYPE.Section,
      components: [textDisplay(
        `**${line.product.title}** × ${line.qty}\n${formatThb(line.product.price)} / ชิ้น · รวม **${formatThb(line.lineTotal)}**${line.product.inStock ? '' : '\n🔴 สินค้านี้หมดสต็อกแล้ว กรุณานำออกก่อนจ่าย'}`
      )],
      accessory: button({ action: 'remove', ownerId, arg: line.product.id, label: '−1', emoji: '➖', style: BUTTON_STYLE.Danger })
    });
  }
  if (missing.length) {
    children.push(textDisplay(`-# ⚠️ มีสินค้า ${missing.length} รายการที่ร้านถอดออกแล้ว จะไม่ถูกคิดเงิน`));
  }
  children.push(separator());
  const giftLine = session?.giftUserId
    ? `🎁 **ส่งเป็นของขวัญให้** <@${session.giftUserId}> — ของ/ยศจะเข้าบัญชีเพื่อน ไม่ใช่ของคุณ`
    : '🎁 ยังไม่ได้เลือกผู้รับของขวัญ (ซื้อให้ตัวเอง) — เลือกเพื่อนจากเมนูด้านล่างถ้าต้องการให้ของขวัญ';
  const refLine = session?.referralCode
    ? `\n🤝 รหัสแนะนำที่ใช้: \`${session.referralCode}\``
    : '';
  children.push(textDisplay(`${giftLine}${refLine}\n## รวมโดยประมาณ ${formatThb(total)} (${count} ชิ้น)`));
  children.push(actionRow([{
    type: COMPONENT_TYPE.UserSelect,
    custom_id: encodeCustomId('gift', ownerId),
    placeholder: 'เลือกเพื่อนที่จะส่งของขวัญให้…',
    min_values: 1,
    max_values: 1
  }]));
  children.push(actionRow([
    button({ action: 'back', ownerId, label: 'เลือกสินค้าต่อ', emoji: '🛍️' }),
    button({ action: 'ref', ownerId, label: 'ใส่รหัสแนะนำ', emoji: '🤝' }),
    ...(session?.giftUserId
      ? [button({ action: 'gift_clear', ownerId, label: 'ยกเลิกของขวัญ', emoji: '✖️' })]
      : []),
    button({ action: 'clear', ownerId, label: 'ล้างตะกร้า', emoji: '🗑️', style: BUTTON_STYLE.Danger, disabled: !lines.length })
  ]));
  children.push(actionRow([
    button({
      action: 'checkout', ownerId, label: `สร้างออเดอร์และจ่าย ${formatThb(total)}`,
      emoji: '💳', style: BUTTON_STYLE.Success, disabled: !lines.length || lines.some(l => !l.product.inStock)
    })
  ]));
  return containerPayload(children, { accentColor, ephemeral });
}

// ---------- ของขวัญ / ตัวแทน ----------
// ผู้รับของ/ยศของออเดอร์: เพื่อนที่ได้รับของขวัญก่อนเสมอ ไม่ใช่ผู้ซื้อ
export function recipientIdForOrder(order) {
  const gift = String(order?.giftDiscordId || '').trim();
  if (isDiscordId(gift)) return gift;
  const buyer = String(order?.discordUserId || '').trim();
  return isDiscordId(buyer) ? buyer : '';
}

export function validateGift({ buyerId, giftUserId, giftIsBot = false } = {}) {
  const buyer = String(buyerId || '').trim();
  const gift = String(giftUserId || '').trim();
  if (!gift) return { ok: true, giftUserId: '' };
  if (!isDiscordId(gift)) return { ok: false, error: 'ไม่พบผู้รับของขวัญที่ถูกต้อง' };
  if (gift === buyer) return { ok: false, error: 'ส่งของขวัญให้ตัวเองไม่ได้ ถ้าซื้อใช้เองให้ยกเลิกของขวัญก่อน' };
  if (giftIsBot) return { ok: false, error: 'ส่งของขวัญให้บอทไม่ได้ กรุณาเลือกสมาชิกจริง' };
  return { ok: true, giftUserId: gift };
}

// ตรวจรหัสแนะนำก่อนสร้างออเดอร์: รูปแบบ + ซื้อตัวเอง + วงจรแนะนำ
// resolveReferrer(code, buyerId) มาจาก store.resolveReferrerByCode เดิม (กัน self/cycle ในตัวอยู่แล้ว)
// ตรวจซ้ำที่นี่อีกชั้นแบบ defense-in-depth เผื่อ resolver เปลี่ยนพฤติกรรม
export function checkReferralCode({ code, buyerId, resolveReferrer, edges = [] } = {}) {
  const normalized = normalizeAffiliateCode(code || '');
  if (!String(code || '').trim()) return { ok: true, code: '', referrerId: '' };
  if (!normalized || !isValidAffiliateCode(normalized)) {
    return { ok: false, error: 'รูปแบบรหัสแนะนำไม่ถูกต้อง' };
  }
  const resolved = typeof resolveReferrer === 'function' ? resolveReferrer(normalized, buyerId) : null;
  if (!resolved?.discordUserId) {
    return { ok: false, error: 'รหัสแนะนำนี้ใช้ไม่ได้ (อาจไม่มีอยู่ เป็นรหัสของตัวเอง หรือเป็นวงจรแนะนำกันเอง)' };
  }
  if (String(resolved.discordUserId) === String(buyerId || '')) {
    return { ok: false, error: 'ใช้รหัสแนะนำของตัวเองไม่ได้' };
  }
  if (detectReferralCycle(edges, resolved.discordUserId, buyerId)) {
    return { ok: false, error: 'รหัสแนะนำนี้เป็นวงจรแนะนำกันเอง ใช้ไม่ได้' };
  }
  return { ok: true, code: normalized, referrerId: String(resolved.discordUserId) };
}

// ---------- สร้างออเดอร์ / แผนชำระเงิน ----------
// แปลงตะกร้าเป็น input ของ store.createWebOrder เดิม (ราคาตัดสินฝั่งร้าน ไม่ส่งราคาจากแชท)
export function buildOrderInputFromCart({ session, buyerId, buyerName, guildId } = {}) {
  const items = [];
  for (const [productId, qty] of session?.lines || []) {
    for (let i = 0; i < Math.min(qty, MAX_CART_QTY); i++) {
      if (items.length >= MAX_CART_QTY) break;
      items.push({ source: 'stock', productId });
    }
  }
  if (!items.length) throw new Error('ตะกร้าว่าง สร้างออเดอร์ไม่ได้');
  return {
    items,
    contact: truncate(buyerName || buyerId, 80),
    discordUserId: String(buyerId || ''),
    verifiedDiscord: true, // มาจาก interaction จริงใน Discord ไม่ใช่ค่าที่ผู้ใช้พิมพ์เอง
    giftDiscordId: session?.giftUserId || '',
    giftMessage: session?.giftMessage || '',
    referralCode: session?.referralCode || '',
    note: `discord-store-v2${guildId ? ` guild:${guildId}` : ''}`
  };
}

// ยังไม่ตั้งเบอร์รับเงิน: บอกขั้นตั้งค่าให้ชัด ไม่ปล่อยปุ่มหายเงียบ ๆ
export const WALLET_SETUP_GUIDE = [
  '⚠️ **ร้านยังไม่ได้ตั้งเบอร์รับเงิน จึงยังจ่ายเงินจริงผ่านหน้านี้ไม่ได้**',
  'แอดมินร้านตั้งค่าตามนี้:',
  '1. เปิดเว็บ Studio ของร้าน เข้าหน้าแอดมินบอท หัวข้อ **เบอร์รับเงินและคูปอง**',
  '2. กรอกเบอร์ TrueMoney Wallet / PromptPay 10 หลักของร้านแล้วกดบันทึก',
  '3. กลับมาพิมพ์ `/store` ใหม่ ปุ่มส่งสลิป/ใส่ซองอั่งเปาจะใช้ได้ทันที',
  '-# ร้านยศประจำเซิร์ฟเวอร์ใช้เบอร์แยกของเซิร์ฟนั้น ตั้งด้วย `/setup_shop เบอร์รับเงิน:09xxxxxxxx` (แอดมินเซิร์ฟเวอร์) แล้วส่งแผงใหม่ด้วย `/role_shop`'
].join('\n');

export function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!/^0\d{9}$/.test(digits)) return 'ยังไม่ได้ตั้งเบอร์รับเงิน';
  return `${digits.slice(0, 3)}-xxx-${digits.slice(6)}`;
}

// แผนชำระเงินของออเดอร์หนึ่งใบ — แค่คำนวณยอดค้าง/ช่องทาง ไม่ตัดสินว่าจ่ายแล้ว
export function planCheckout({ order, walletPhone } = {}) {
  const price = money(order?.price);
  const paidAmount = money(order?.paidAmount);
  const amountDue = Math.max(0, money(price - paidAmount));
  const digits = String(walletPhone || '').replace(/\D/g, '');
  const configured = /^0\d{9}$/.test(digits) && digits !== '0800000000';
  return {
    ref: String(order?.ref || ''),
    price,
    paidAmount,
    amountDue,
    configured,
    maskedPhone: maskPhone(digits),
    alreadyPaid: ['paid', 'delivered'].includes(String(order?.status || '')) || amountDue <= 0
  };
}

// ประตูส่งของ: ต้องเป็นออเดอร์ที่ระบบเดิมยืนยันชำระแล้วเท่านั้น
export function isPaymentConfirmed(order) {
  return ['paid', 'delivered'].includes(String(order?.status || ''))
    && money(order?.paidAmount) > 0
    && !order?.refundedAt;
}

export function buildCheckoutPayload({
  order, plan, ownerId, promptPayPayload = '', qrImageUrl = '',
  webOrderUrl = '', accentColor = 0xe12d84, testMode = false
} = {}) {
  const giftNote = order?.giftDiscordId
    ? `\n🎁 ออเดอร์นี้เป็นของขวัญให้ <@${order.giftDiscordId}> — ของ/ยศจะส่งให้เพื่อนหลังชำระยืนยัน`
    : '';
  const children = [
    textDisplay(
      `# 💳 ชำระเงินออเดอร์ \`${plan?.ref || order?.ref || '-'}\`\n**${safeText(order?.title, 100)}**\nยอดที่ต้องจ่าย **${formatThb(plan?.amountDue)}**${plan?.paidAmount > 0 ? ` (จ่ายแล้ว ${formatThb(plan.paidAmount)} จาก ${formatThb(plan.price)})` : ''}${giftNote}\n-# หน้านี้เห็นเฉพาะคุณ อย่าแชร์ QR/ลิงก์จ่ายให้คนอื่น`
    ),
    separator()
  ];
  if (!plan?.configured) {
    children.push(textDisplay(WALLET_SETUP_GUIDE + (testMode
      ? '\n🧪 เซิร์ฟเวอร์นี้เปิดโหมดทดสอบอยู่: สร้างออเดอร์ทดสอบจากหน้า `/store` หรือ `/test_mode order` แล้วส่งสลิปจำลองได้เลย ไม่ต้องรอตั้งเบอร์และไม่โอนเงินจริง'
      : '')));
  } else {
    if (qrImageUrl && (isHttpsUrl(qrImageUrl) || qrImageUrl.startsWith('attachment://'))) {
      children.push({
        type: COMPONENT_TYPE.MediaGallery,
        items: [{ media: { url: qrImageUrl }, description: 'PromptPay QR สำหรับออเดอร์นี้' }]
      });
    }
    children.push(textDisplay(
      `**PromptPay** สแกน QR ด้านบน (เบอร์รับเงิน ${plan.maskedPhone} ยอด ${formatThb(plan.amountDue)} ตั้งไว้ให้แล้ว) โอนเสร็จกดปุ่ม **ส่งสลิป** แล้ววางข้อความ QR บนสลิป หรือพิมพ์ \`/pay-slip\` แนบรูปสลิปจากแอปธนาคาร ระบบจะตรวจกับธนาคารก่อนส่งของ\n` +
      `**TrueMoney** สร้างซองอั่งเปายอด ${formatThb(plan.amountDue)} แล้วกดปุ่ม **ใส่ซองอั่งเปา** วางลิงก์ซอง ระบบรับซองเข้าบัญชีร้านและยืนยันยอดเอง` +
      (promptPayPayload ? `\n-# สแกนไม่ได้ ใช้ข้อความ PromptPay นี้ในแอปธนาคารได้: \`${truncate(promptPayPayload, 120)}\`` : '')
    ));
  }
  children.push(separator());
  children.push(actionRow([
    button({ action: 'slip', ownerId, arg: plan?.ref, label: 'ส่งสลิป PromptPay', emoji: '🧾', style: BUTTON_STYLE.Primary, disabled: !plan?.configured }),
    button({ action: 'voucher', ownerId, arg: plan?.ref, label: 'ใส่ซองอั่งเปา TrueMoney', emoji: '🧧', style: BUTTON_STYLE.Success, disabled: !plan?.configured }),
    button({ action: 'status', ownerId, arg: plan?.ref, label: 'เช็กสถานะ', emoji: '🔎' })
  ]));
  const secondRow = [button({ action: 'cart', ownerId, label: 'กลับไปตะกร้า', emoji: '🧺' })];
  if (!plan?.configured) {
    secondRow.push(button({ action: 'setup_guide', ownerId, label: 'วิธีตั้งเบอร์รับเงินทีละขั้น', emoji: '⚙️', style: BUTTON_STYLE.Primary }));
  }
  if (testMode) {
    secondRow.push(button({ action: 'test_order', ownerId, label: 'สร้างออเดอร์ทดสอบแทน', emoji: '🧪' }));
  }
  if (isHttpsUrl(webOrderUrl)) {
    secondRow.push(button({ label: 'จ่าย/แนบรูปสลิปบนเว็บ', emoji: '🌐', style: BUTTON_STYLE.Link, url: webOrderUrl }));
  }
  children.push(actionRow(secondRow));
  // checkout เห็นเฉพาะผู้ซื้อเสมอ ไม่มีตัวเลือกปิด ephemeral
  return containerPayload(children, { accentColor, ephemeral: true });
}

const STATUS_LABEL = {
  pending_payment: '⏳ รอชำระเงิน',
  pending_review: '🧾 รอแอดมินตรวจสลิป',
  paid: '✅ ชำระแล้ว กำลังจัดส่ง/เปิดสิทธิ์',
  delivered: '🎉 ส่งมอบเรียบร้อย',
  cancelled: '✖️ ยกเลิกแล้ว'
};

export function buildOrderStatusPayload({
  order, viewerId, accentColor = 0xe12d84, deliveryNote = ''
} = {}) {
  const recipientId = recipientIdForOrder(order);
  const isRecipient = String(viewerId || '') === recipientId;
  const isBuyer = String(viewerId || '') === String(order?.discordUserId || '');
  const lines = [
    `# 📦 ออเดอร์ \`${order?.ref || '-'}\``,
    `**${safeText(order?.title, 100)}**`,
    `สถานะ: **${STATUS_LABEL[order?.status] || order?.status || '-'}** · ยอด ${formatThb(order?.price)} · จ่ายแล้ว ${formatThb(order?.paidAmount)}`
  ];
  if (order?.giftDiscordId) {
    lines.push(isBuyer && !isRecipient
      ? `🎁 ของขวัญสำหรับ <@${order.giftDiscordId}> (รายละเอียดของส่งให้ผู้รับโดยตรง ไม่แสดงที่นี่)`
      : '🎁 ออเดอร์ของขวัญ');
  }
  if (deliveryNote) lines.push(deliveryNote);
  // ของที่ส่งมอบ (คีย์/โค้ด) แสดงเฉพาะผู้รับตัวจริงในข้อความ ephemeral เท่านั้น
  if (order?.status === 'delivered' && order?.deliveredItem && isRecipient) {
    lines.push(`## ของที่ได้รับ\n\`\`\`\n${truncate(order.deliveredItem, 1200)}\n\`\`\``);
  } else if (order?.status === 'delivered' && !isRecipient) {
    lines.push('-# ส่งมอบให้ผู้รับเรียบร้อยแล้ว');
  }
  const children = [textDisplay(lines.join('\n')), separator(), actionRow([
    button({ action: 'status', ownerId: viewerId, arg: order?.ref, label: 'รีเฟรชสถานะ', emoji: '🔎' }),
    button({ action: 'back', ownerId: viewerId, label: 'กลับไปร้าน', emoji: '🛍️' }),
    button({ action: 'help', ownerId: viewerId, arg: order?.ref, label: 'ขอความช่วยเหลือ', emoji: '🎫' })
  ])];
  return containerPayload(children, { accentColor, ephemeral: true });
}

const TEST_STATUS_LABEL = {
  awaiting_slip: '⏳ รอส่งสลิปจำลอง',
  slip_submitted: '🧾 ส่งสลิปจำลองแล้ว รอแอดมินตัดสิน',
  approved_test: '✅ อนุมัติแล้ว (ทดสอบ ไม่มอบยศ/ของจริง)',
  rejected_test: '✖️ ปฏิเสธแล้ว (ทดสอบ)'
};

export function buildTestOrderPayload({ order, ownerId, accentColor = 0xe12d84, note = '' } = {}) {
  const children = [
    textDisplay([
      `# 🧪 ออเดอร์ทดสอบ \`${order?.ref || '-'}\``,
      note,
      `**${safeText(order?.itemTitle, 100)}**${order?.price ? ` · ${formatThb(order.price)}` : ''}`,
      `สถานะ: **${TEST_STATUS_LABEL[order?.status] || order?.status || '-'}**`,
      order?.slipNote ? `สลิปจำลอง: ${safeText(order.slipNote, 200)}` : '',
      '-# ไม่โอนเงินจริง ไม่ตัดสต็อก อนุมัติแล้วก็ไม่ส่งของ/ไม่ให้ยศ'
    ].filter(Boolean).join('\n')),
    separator()
  ];
  const row = [];
  if (order?.status === 'awaiting_slip') {
    row.push(button({ action: 'test_slip', ownerId, arg: order.ref, label: 'ส่งสลิปจำลอง', emoji: '🧾', style: BUTTON_STYLE.Primary }));
  }
  if (order?.status === 'slip_submitted') {
    row.push(button({ action: 'test_approve', ownerId, arg: order.ref, label: 'อนุมัติ (แอดมิน)', emoji: '✅', style: BUTTON_STYLE.Success }));
    row.push(button({ action: 'test_reject', ownerId, arg: order.ref, label: 'ปฏิเสธ (แอดมิน)', emoji: '✖️', style: BUTTON_STYLE.Danger }));
  }
  row.push(button({ action: 'back', ownerId, label: 'กลับไปร้าน', emoji: '🛍️' }));
  row.push(button({ action: 'test_panel', ownerId, label: 'แผงโหมดทดสอบ', emoji: '🧪' }));
  children.push(actionRow(row));
  return containerPayload(children, { accentColor, ephemeral: true });
}

export const buildTestSlipModal = ({ ownerId, ref }) => buildModal({
  action: 'test_slip_submit', ownerId, arg: ref,
  title: `สลิปจำลอง ${ref}`,
  fieldId: 'test_slip_note',
  label: 'ข้อความสลิปจำลอง (ไม่โอนจริง)',
  placeholder: 'เช่น โอนจำลองยอดตามออเดอร์',
  maxLength: 300
});

export function buildNoticePayload({ title, body, ownerId, accentColor = 0xe12d84 } = {}) {
  const children = [textDisplay(`# ${safeText(title, 80)}\n${truncate(body, 1800)}`)];
  if (ownerId) {
    children.push(separator(), actionRow([
      button({ action: 'back', ownerId, label: 'กลับไปร้าน', emoji: '🛍️' }),
      button({ action: 'cart', ownerId, label: 'ตะกร้า', emoji: '🧺' })
    ]));
  }
  return containerPayload(children, { accentColor, ephemeral: true });
}

// ---------- Modal (JSON ดิบ ส่งผ่าน showModal ของ discord.js หรือ REST ได้) ----------
function buildModal({ action, ownerId, arg = '', title, fieldId, label, placeholder, maxLength = 512 }) {
  return {
    custom_id: encodeCustomId(action, ownerId, arg),
    title: truncate(title, 45),
    components: [actionRow([{
      type: COMPONENT_TYPE.TextInput,
      custom_id: fieldId,
      style: 2, // paragraph
      label: truncate(label, 45),
      placeholder: truncate(placeholder, 100),
      required: true,
      max_length: maxLength
    }])]
  };
}

export const buildSlipModal = ({ ownerId, ref }) => buildModal({
  action: 'slip_submit', ownerId, arg: ref,
  title: `ส่งสลิปออเดอร์ ${ref}`,
  fieldId: 'slip_qr',
  label: 'ข้อความ QR บนสลิป (Mini-QR)',
  placeholder: 'วางข้อความจาก QR สลิปธนาคาร หรือแนบรูปสลิปบนเว็บร้านแทน'
});

export const buildVoucherModal = ({ ownerId, ref }) => buildModal({
  action: 'voucher_submit', ownerId, arg: ref,
  title: `ซองอั่งเปาออเดอร์ ${ref}`,
  fieldId: 'voucher_url',
  label: 'ลิงก์ซองอั่งเปา TrueMoney',
  placeholder: 'https://gift.truemoney.com/campaign/?v=...',
  maxLength: 300
});

export const buildReferralModal = ({ ownerId }) => buildModal({
  action: 'ref_submit', ownerId,
  title: 'ใส่รหัสแนะนำ',
  fieldId: 'referral_code',
  label: 'รหัสแนะนำของเพื่อน',
  placeholder: 'เช่น MV1234ABCD (ใช้รหัสตัวเองไม่ได้)',
  maxLength: 32
});

// ---------- ส่งของ/ให้ยศหลังชำระยืนยัน (idempotent) ----------
// ledger: { has(key), record(key) } — ชั้นบอทเก็บลง SQLite (ไฟล์ .db ที่ gitignore แล้ว)
// getRole(roleId) -> role object ของ guild หรือ null; grantRole(role, recipientId) -> โยน error ถ้าให้ไม่ได้
// deliver({ recipientId, order, deliveredItem, isGift }) -> ส่ง DM ของให้ผู้รับ โยน error ถ้าส่งไม่ได้
export function createMemoryLedger() {
  const done = new Set();
  return {
    has: key => done.has(String(key)),
    record: key => { done.add(String(key)); },
    keys: () => [...done]
  };
}

export function roleIdsForOrder(order) {
  const ids = new Set();
  if (isDiscordId(order?.roleId)) ids.add(String(order.roleId));
  for (const item of Array.isArray(order?.items) ? order.items : []) {
    if (isDiscordId(item?.roleId)) ids.add(String(item.roleId));
  }
  return [...ids];
}

export async function fulfillPaidOrder({ order, ledger, getRole, grantRole, deliver, guildId = '' } = {}) {
  const ref = String(order?.ref || '');
  const result = {
    ok: false, ref, recipientId: recipientIdForOrder(order),
    grantedRoles: [], blockedRoles: [], pendingRoles: [],
    delivered: false, duplicate: false, reason: ''
  };
  if (!ref || !ledger) { result.reason = 'missing-order-or-ledger'; return result; }
  if (!isPaymentConfirmed(order)) { result.reason = 'payment-not-confirmed'; return result; }
  if (!result.recipientId) { result.reason = 'missing-recipient'; return result; }
  result.ok = true;
  const isGift = Boolean(order.giftDiscordId) && result.recipientId !== String(order.discordUserId || '');

  for (const roleId of roleIdsForOrder(order)) {
    const key = `${ref}:role:${roleId}:${result.recipientId}`;
    if (ledger.has(key)) { result.duplicate = true; continue; }
    const role = typeof getRole === 'function' ? await getRole(roleId) : null;
    if (!role) { result.pendingRoles.push({ roleId, reason: 'ไม่พบยศนี้ในเซิร์ฟเวอร์ที่สั่งซื้อ' }); continue; }
    const guard = assertGrantableRole(role, { guildId });
    if (!guard.ok) { result.blockedRoles.push({ roleId, reason: guard.reason }); continue; }
    try {
      await grantRole(role, result.recipientId);
      ledger.record(key); // บันทึกหลังให้สำเร็จเท่านั้น พลาดแล้วลองใหม่ได้ แต่สำเร็จแล้วไม่ให้ซ้ำ
      result.grantedRoles.push(roleId);
    } catch (err) {
      result.pendingRoles.push({ roleId, reason: truncate(err?.message || 'ให้ยศไม่สำเร็จ', 160) });
    }
  }

  if (order.status === 'delivered' && order.deliveredItem && typeof deliver === 'function') {
    const key = `${ref}:deliver:${result.recipientId}`;
    if (ledger.has(key)) {
      result.duplicate = true;
      result.delivered = true;
    } else {
      try {
        await deliver({ recipientId: result.recipientId, order, deliveredItem: order.deliveredItem, isGift });
        ledger.record(key);
        result.delivered = true;
      } catch (err) {
        result.deliveryError = truncate(err?.message || 'ส่งของให้ผู้รับไม่สำเร็จ', 160);
      }
    }
  }
  return result;
}
