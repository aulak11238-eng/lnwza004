// discordStoreV2.js — ร้านค้าในแชท Discord ด้วย แผงปุ่มแบบใหม่ (เฟส 3 ส่วน C)
//
// สถาปัตยกรรม: ไฟล์นี้เป็นตรรกะล้วน (ESM, ไม่มี side effect, ไม่ import discord.js)
// สร้าง ชุดข้อมูลที่ส่ง เป็น JSON ดิบตาม Discord API โดยตรง จึงส่งได้ทั้งผ่าน
// discord.js (interaction.reply/update รับ raw component JSON ได้) และผ่าน REST ตรง ๆ
// ชั้น Discord จริงอยู่ที่ bot/XM_SYSTEM/DiscordStoreV2.js
//
// กฎเหล็กด้านเงิน/ของ:
// - ราคา/สต็อก/ออเดอร์ตัดสินโดย lib/store.js เดิมเท่านั้น (createWebOrder คิดราคาฝั่งเซิร์ฟเวอร์)
// - ไฟล์นี้ไม่ตัดสินว่า "จ่ายแล้ว" เอง: PromptPay ต้องผ่าน payOrderWithSlip (ตรวจสลิปเดิม)
//   TrueMoney ต้องผ่าน redeemTrueMoneyVoucher + recordVoucherOrderPayment เดิม
// - ส่งของ/ให้ยศได้เฉพาะออเดอร์สถานะ paid/delivered จากระบบเดิม และกันส่งซ้ำด้วย สมุดบัญชี
// - ยศสิทธิ์ผู้ดูแลถูกบล็อกด้วย lib/roleGuard.js เสมอ ไม่ว่าสินค้าจะตั้ง roleId อะไรไว้
// - ไม่ขายสินค้าผิดกฎ Discord (Nitro/บัญชี/โทเคน/ปั้มสมาชิก ฯลฯ) — หมวดต้องห้ามถูกตัดจากแคตตาล็อก

import { assertGrantableRole } from './roleGuard.js';
import { normalizePanelImageUrl } from './controlPanel.js';
import { isRegisteredFreeImageUrl } from './freeImages.js';
import { panelAnimatedImage } from './animatedEmoji.js';
import orderRefPkg from './orderRef.cjs';

const { paymentDeadlineTextTh } = orderRefPkg;
import {
  BLOCKED_AFFILIATE_CATEGORIES,
  detectReferralCycle,
  isValidAffiliateCode,
  normalizeAffiliateCode
} from './affiliate.js';

// ---------- ค่าคงที่ Discord แผงปุ่มแบบใหม่ ----------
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

// ตรวจ ชุดข้อมูลที่ส่ง ก่อนส่ง: flag V2, ไม่เกิน 40 component, ข้อความรวมไม่เกิน 4000,
// ไม่มี content/embeds (แผงปุ่มแบบใหม่ ห้ามใช้ร่วม), custom_id ไม่เกิน 100 ตัวอักษร
export function validatePayload(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object') return { ok: false, count: 0, errors: ['payload ไม่ถูกต้อง'] };
  if (!(Number(payload.flags) & MESSAGE_FLAG_IS_COMPONENTS_V2)) errors.push('ขาด flag IS_COMPONENTS_V2');
  if (payload.content) errors.push('แผงปุ่มแบบใหม่ใส่ข้อความธรรมดาร่วมไม่ได้');
  if (Array.isArray(payload.embeds) && payload.embeds.length) errors.push('แผงปุ่มแบบใหม่ใส่การ์ดข้อความร่วมไม่ได้');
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

// แพ็กหลักของร้านต้องเห็นตั้งแต่หน้าแรกเสมอ สินค้าที่แอดมินเพิ่มเองได้
// ลำดับหน้าสุดจากฐานข้อมูล แพ็กตั้งต้นอยู่ท้ายสุด ถ้าเรียงตามฐานตรง ๆ
// หน้าแรกห้ารายการจะเหลือแค่เซ็ตพรอมต์/เครดิตกับแผนสมาชิก ลูกค้า
// นึกว่าร้านไม่มีแพ็ก AI 199 กับชุดใหญ่ 499 ขาย ทั้งที่มีอยู่จริง
export const PINNED_CATALOG_PRODUCT_IDS = Object.freeze([
  'ai_pro_250k', 'ai_ultra_1m', 'ai_starter_50k'
]);

export function sellableProducts(rawProducts) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(rawProducts) ? rawProducts : []) {
    const product = sanitizeProduct(raw);
    if (!product || seen.has(product.id)) continue;
    seen.add(product.id);
    out.push(product);
  }
  const pinned = PINNED_CATALOG_PRODUCT_IDS
    .map(id => out.find(product => product.id === id))
    .filter(Boolean);
  const rest = out.filter(product => !PINNED_CATALOG_PRODUCT_IDS.includes(product.id));
  return [...pinned, ...rest];
}

// ห้องกฎกติกาไม่ใช่ห้องหน้าร้านและไม่ใช่ห้องแจ้งเตือน ชื่อห้องกฎมักมี
// คำว่าร้านค้าหรือร้านเกมปนอยู่ ตัวจับคู่จากชื่อเลยหยิบห้องกฎไปลง
// แจ้งเตือนออเดอร์แทนห้องที่ตั้งไว้ ทุกทางที่เดาห้องจากชื่อต้องข้ามห้องนี้
export const RULES_CHANNEL_NAME_RE = /กฎ|กติกา|ระเบียบ|\brules?\b/i;
export const isRulesChannelName = name => RULES_CHANNEL_NAME_RE.test(String(name || ''));

// ห้องแจ้งเตือนออเดอร์: ห้องที่เซิร์ฟตั้งไว้เองชนะเสมอ ห้องรวมเก่าของ
// ร้านหลักใช้เฉพาะเมื่อเซิร์ฟไม่ได้ตั้งห้องไว้ เดิมตัวแจ้งหยิบห้องรวม
// อย่างเดียว ค่าเก่าชี้ห้องกฎกติกาออเดอร์เลยลงผิดห้องทุกใบ
export function resolveOrderNotifyChannelId({ guildSettings = null, globalChannelId = '' } = {}) {
  const candidates = [
    guildSettings?.paymentLogChannelId,
    guildSettings?.adminAlertChannelId,
    guildSettings?.setupRoomIds?.alerts,
    globalChannelId
  ];
  for (const candidate of candidates) {
    const id = String(candidate || '').trim();
    if (isDiscordId(id)) return id;
  }
  return '';
}

// ปุ่มเปลี่ยนหน้าเก็บแค่ทิศ (prev/next) ไม่เก็บเลขหน้าเป้าหมาย
// กดจากแผงเก่าเมื่อไรก็เดินจากหน้าปัจจุบันในที่เก็บจริงเสมอ
// แผงรุ่นก่อนฝังเลขหน้าเป้าหมายไว้ในปุ่ม: ตีความเป็นทิศเทียบหน้าปัจจุบัน
// เป้าหมายสูงกว่า = ถัดไปหนึ่งหน้า ต่ำกว่า = ก่อนหน้าหนึ่งหน้า เท่ากัน =
// อยู่หน้านั้นแล้ว แค่แสดงแผงล่าสุดซ้ำ ไม่กระโดดตามเลขค้างในข้อความเก่า
export function resolveCatalogPageArg(arg, currentPage = 0, pageCount = 1) {
  const lastPage = Math.max(0, Math.floor(Number(pageCount) || 1) - 1);
  const current = Math.min(lastPage, Math.max(0, Math.floor(Number(currentPage) || 0)));
  const raw = String(arg ?? '').trim().toLowerCase();
  let target = current;
  if (raw === 'next') target = current + 1;
  else if (raw === 'prev') target = current - 1;
  else if (/^-?\d+$/.test(raw)) {
    const baked = Number(raw);
    if (baked > current) target = current + 1;
    else if (baked < current) target = current - 1;
  }
  return Math.min(lastPage, Math.max(0, target));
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


// ---------- หมวดสินค้าในแผงเดียว ----------
export const ALL_CATEGORIES = 'all';
const CATEGORY_LABELS = {
  digital: 'สินค้าดิจิทัล', service: 'บริการ', ai: 'AI และเครดิต',
  vip: 'ยศและสิทธิ์พิเศษ', decos: 'ของตกแต่ง', stock: 'สินค้าในร้าน', other: 'อื่น ๆ'
};
export const categoryLabel = category => {
  const key = String(category || '').trim().toLowerCase() || 'other';
  return CATEGORY_LABELS[key] || safeText(category, 40) || CATEGORY_LABELS.other;
};

export function listCatalogCategories(products) {
  const groups = new Map();
  for (const product of Array.isArray(products) ? products : []) {
    const id = String(product?.category || 'other').trim().toLowerCase() || 'other';
    if (!groups.has(id)) groups.set(id, { id, label: categoryLabel(id), count: 0, inStockCount: 0 });
    const group = groups.get(id);
    group.count += 1;
    if (product.inStock) group.inStockCount += 1;
  }
  return [...groups.values()];
}

// หมวดที่ไม่มีอยู่แล้ว (ร้านถอดสินค้าออกหมด) ตกกลับไป "ทั้งหมด" แผงจะได้ไม่ค้างหน้าว่าง
export function filterProductsByCategory(products, category = ALL_CATEGORIES) {
  const list = Array.isArray(products) ? products : [];
  const wanted = String(category || ALL_CATEGORIES).trim().toLowerCase();
  if (!wanted || wanted === ALL_CATEGORIES) return { category: ALL_CATEGORIES, products: list };
  const filtered = list.filter(p => String(p.category || 'other').toLowerCase() === wanted);
  return filtered.length
    ? { category: wanted, products: filtered }
    : { category: ALL_CATEGORIES, products: list };
}

function stockLine(product) {
  if (!product.inStock) return '🔴 ของหมดอยู่';
  if (product.unlimited) return '🟢 พร้อมส่ง/เปิดสิทธิ์ทันทีหลังจ่าย';
  return product.availableCount <= 3 ? `🟡 เหลือ ${product.availableCount} ชิ้น` : `🟢 พร้อมส่ง (เหลือ ${product.availableCount})`;
}

// แผงร้านเดียวจบ: เลือกหมวด เลือกสินค้า ดูคูปอง/รีวิวจริง ถาม AI ประจำร้าน จากหน้าเดียว
// coupons = สรุปคูปองสาธารณะจาก lib/coupons.js (summarizeCouponsForShop)
// reviewSummaries = สรุปแยกตามสินค้าจาก lib/reviews.js, reviewsOverall = สรุปรวมทั้งร้าน
export function buildCatalogPayload({
  products = [],
  page = 0,
  ownerId,
  cartCount = 0,
  storeName = 'meovv STORE',
  bannerUrl = '',
  accentColor = 0xe12d84,
  ephemeral = true,
  testMode = false,
  category = ALL_CATEGORIES,
  coupons = [],
  reviewSummaries = [],
  reviewsOverall = null
} = {}) {
  const categories = listCatalogCategories(products);
  const { category: activeCategory, products: visible } = filterProductsByCategory(products, category);
  const { items, page: safePage, pageCount, total } = paginateCatalog(visible, page);
  const summaryByProduct = new Map(
    (Array.isArray(reviewSummaries) ? reviewSummaries : [])
      .filter(r => r && r.productId)
      .map(r => [String(r.productId), r])
  );
  const catalogEmpty = products.length === 0;
  const children = [
    textDisplay(catalogEmpty
      ? `# 🛍️ ${safeText(storeName, 60)}\nตอนนี้ยังไม่มีสินค้าเปิดขายในร้านนี้ครับ เลยยังเลือกซื้อหรือใส่ตะกร้าไม่ได้\n-# หน้านี้เห็นเฉพาะคุณ · สินค้า 0 รายการ · ถาม AI ประจำร้านหรือดูรีวิวเดิมได้จากปุ่มด้านล่าง`
      : `# 🛍️ ${safeText(storeName, 60)}\nร้านค้าในแชท — เลือกหมวด เลือกสินค้าใส่ตะกร้า จ่ายด้วย PromptPay หรือซองอั่งเปา TrueMoney ส่งของอัตโนมัติหลังระบบยืนยันยอด\n-# หน้านี้เห็นเฉพาะคุณ · หมวด${activeCategory === ALL_CATEGORIES ? 'ทั้งหมด' : categoryLabel(activeCategory)} · หน้า ${safePage + 1}/${pageCount} · สินค้า ${total} รายการ${reviewsOverall?.totalReviews ? ` · ${reviewsOverall.labelTh}` : ''}`)
  ];
  // รูปหัวแผงร้านแปลงจุดที่รู้ว่าพัง (ไฟล์แบรนด์ไบนารี/SVG) ก่อน
  // เจ้าของตั้งภาพจากข้างนอกจริงใช้ภาพเดิม ค่าภาพเก่าของระบบและ
  // ภาพตั้งต้นในทะเบียนใช้แบนเนอร์เมืองลอยฟ้า 1200×400 แทน
  // GIF อิโมจิขยายเต็มแถบเบลอ อิโมจิอยู่บนปุ่มพร้อมเครดิตท้ายแผง
  const normalizedBanner = normalizePanelImageUrl(bannerUrl);
  const ownerBanner = normalizedBanner && !isRegisteredFreeImageUrl(normalizedBanner)
    ? normalizedBanner : '';
  const animatedBanner = ownerBanner ? null : panelAnimatedImage('shop');
  const banner = ownerBanner || animatedBanner?.url || '';
  if (banner) {
    children.push({ type: COMPONENT_TYPE.MediaGallery, items: [{ media: { url: banner } }] });
  }
  if (animatedBanner) {
    children.push(textDisplay(`-# ${animatedBanner.credit}`));
  }
  if (testMode) {
    children.push(textDisplay('🧪 **เซิร์ฟเวอร์นี้อยู่ในโหมดจำลอง** กดปุ่ม **สร้างออเดอร์จำลอง** เพื่อเดินวงสลิปจำลองได้เลย ไม่โอนเงินจริง และอนุมัติแล้วก็ไม่มอบยศ/ของจริง'));
  }
  if (categories.length > 1) {
    children.push(actionRow([{
      type: COMPONENT_TYPE.StringSelect,
      custom_id: encodeCustomId('category', ownerId),
      placeholder: 'เลือกหมวดสินค้า…',
      min_values: 1,
      max_values: 1,
      options: [
        {
          label: truncate(`ทั้งหมด (${products.length} รายการ)`, 100),
          value: ALL_CATEGORIES,
          default: activeCategory === ALL_CATEGORIES
        },
        ...categories.slice(0, 24).map(c => ({
          label: truncate(`${c.label} (${c.count} รายการ)`, 100),
          value: c.id.slice(0, 100),
          description: truncate(c.inStockCount ? `พร้อมขาย ${c.inStockCount} รายการ` : 'ของหมดอยู่', 100),
          default: activeCategory === c.id
        }))
      ]
    }]));
  }
  const shownCoupons = (Array.isArray(coupons) ? coupons : []).filter(c => c && c.code && c.labelTh).slice(0, 3);
  if (shownCoupons.length) {
    children.push(textDisplay(
      `🎟️ **คูปองที่ใช้ได้ตอนนี้**\n${shownCoupons.map(c => `- \`${safeText(c.code, 24)}\` ${safeText(c.labelTh, 80)}${c.conditionsTh ? ` · ${safeText(c.conditionsTh, 160)}` : ''}`).join('\n')}\n-# ใส่โค้ดในตะกร้า จะเช็กส่วนลดจริงให้ก่อนจ่าย`
    ));
  }
  children.push(separator());

  if (!items.length) {
    children.push(textDisplay('ตอนนี้ยังไม่มีสินค้าเปิดขายใน Discord ครับ ลองใหม่ทีหลังหรือดูหน้าร้านบนเว็บ'));
  }
  for (const product of items) {
    const priceText = product.flashSaleActive && product.originalPrice > product.price
      ? `~~${formatThb(product.originalPrice)}~~ **${formatThb(product.price)}** ⚡ Flash Sale`
      : `**${formatThb(product.price)}**`;
    const review = summaryByProduct.get(product.id);
    const meta = [categoryLabel(product.category), product.badge, product.warrantyDays ? `ประกัน ${product.warrantyDays} วัน` : '', product.roleId ? 'มี ยศแถม' : '', review?.totalReviews ? review.labelTh : '']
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
    button({ action: 'page', ownerId, arg: 'prev', label: 'ก่อนหน้า', emoji: '◀️', disabled: safePage <= 0 }),
    button({ action: 'page', ownerId, arg: 'next', label: 'ถัดไป', emoji: '▶️', disabled: safePage >= pageCount - 1 }),
    button({
      action: 'cart', ownerId, label: cartCount > 0 ? `ตะกร้า (${cartCount})` : 'ตะกร้า',
      emoji: '🧺', style: cartCount > 0 ? BUTTON_STYLE.Success : BUTTON_STYLE.Secondary,
      disabled: catalogEmpty && cartCount === 0
    }),
    button({ action: 'coupon', ownerId, label: 'ใส่คูปอง', emoji: '🎟️', disabled: catalogEmpty }),
    button({ action: 'reviews', ownerId, label: 'รีวิวจริง', emoji: '⭐' })
  ]));
  children.push(actionRow([
    button({ action: 'ask_ai', ownerId, label: 'ถาม AI ประจำร้าน', emoji: '🤖', style: BUTTON_STYLE.Primary }),
    button({ action: 'myref', ownerId, label: 'รหัสแนะนำของฉัน', emoji: '🤝' }),
    ...(testMode
      ? [
        button({ action: 'test_order', ownerId, label: 'สร้างออเดอร์จำลอง (ไม่จ่ายจริง)', emoji: '🧪', style: BUTTON_STYLE.Primary }),
        button({ action: 'test_panel', ownerId, label: 'แผงโหมดจำลอง', emoji: '🧪' })
      ]
      : [])
  ]));
  return containerPayload(children, { accentColor, ephemeral });
}

// ---------- เซิร์ฟปลายทางของสิทธิ์ ----------
// แพ็ก AI 199/499 แพ็กสมาชิก งานจัดเซิร์ฟ/การ์ด และสินค้าที่ผูกยศไว้
// สิทธิ์ทั้งหมดลงเซิร์ฟเดียว ต้องเลือกเซิร์ฟปลายทางในตะกร้าก่อนสร้างออเดอร์
// ตั้งเซิร์ฟหลักของร้านไว้ให้ก่อนแต่เปลี่ยนได้ ไม่เลือก = สร้างออเดอร์/จ่ายไม่ได้
// ห้ามเดาปลายทางจากเซิร์ฟที่กดซื้อแทนการเลือกของผู้ซื้อ
export const GUILD_BOUND_PRODUCT_IDS = Object.freeze([
  'ai_starter_50k', 'ai_pro_250k', 'ai_ultra_1m',
  'plan_pro_30d', 'plan_studio_30d',
  'studio_card_set', 'server_pro_bundle'
]);

export function isGuildBoundProduct(product) {
  if (!product || typeof product !== 'object') return false;
  if (GUILD_BOUND_PRODUCT_IDS.includes(String(product.id || product.productId || ''))) return true;
  const category = String(product.category || '').trim().toLowerCase();
  if (['ai', 'plan', 'service'].includes(category)) return true;
  return isDiscordId(product.roleId);
}

export function cartNeedsTargetGuild(lines) {
  return (Array.isArray(lines) ? lines : []).some(line => isGuildBoundProduct(line?.product || line));
}

function normalizeGuildOptions(guildOptions, { mainGuildId = '', currentGuildId = '' } = {}) {
  const mainId = isDiscordId(mainGuildId) ? String(mainGuildId) : '';
  const currentId = isDiscordId(currentGuildId) ? String(currentGuildId) : '';
  const byId = new Map();
  for (const raw of Array.isArray(guildOptions) ? guildOptions : []) {
    const id = String(raw?.id || raw?.guildId || '').trim();
    if (!isDiscordId(id) || byId.has(id)) continue;
    byId.set(id, {
      id,
      name: safeText(raw?.name || raw?.guildName, 80),
      isMain: Boolean(raw?.isMain) || id === mainId,
      isCurrent: Boolean(raw?.isCurrent) || id === currentId
    });
  }
  // เซิร์ฟหลัก/เซิร์ฟที่กดอยู่ต้องอยู่ในตัวเลือกเสมอแม้ชั้นบอทส่งรายชื่อมาไม่ครบ
  if (mainId && !byId.has(mainId)) {
    byId.set(mainId, { id: mainId, name: '', isMain: true, isCurrent: mainId === currentId });
  }
  if (currentId && !byId.has(currentId)) {
    byId.set(currentId, { id: currentId, name: '', isMain: currentId === mainId, isCurrent: true });
  }
  const sorted = [...byId.values()].sort((a, b) =>
    Number(b.isMain) - Number(a.isMain)
    || Number(b.isCurrent) - Number(a.isCurrent)
    || a.name.localeCompare(b.name, 'th')
    || a.id.localeCompare(b.id));
  // ชื่อซ้ำหรือคล้ายกัน เติมรหัสท้ายให้แยกออก ไม่เดาจากชื่ออย่างเดียว
  const nameCounts = new Map();
  for (const option of sorted) {
    const key = option.name.trim().toLowerCase();
    if (key) nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
  }
  for (const option of sorted) {
    option.idTail = option.id.slice(-4);
    if (option.name && nameCounts.get(option.name.trim().toLowerCase()) > 1
      && !option.name.includes(option.idTail)) {
      option.name = `${option.name} …${option.idTail}`;
    }
  }
  return sorted.slice(0, 25);
}

export function targetGuildLabel(option, fallbackId = '') {
  const id = String(option?.id || fallbackId || '');
  const name = safeText(option?.name, 60);
  const tags = [option?.isMain && !name.includes('เซิร์ฟหลัก') ? 'เซิร์ฟหลักของร้าน' : '', option?.isCurrent ? 'เซิร์ฟนี้' : '']
    .filter(Boolean).join(' · ');
  const base = name || (id ? `เซิร์ฟเวอร์ …${id.slice(-4)}` : 'ยังไม่ได้เลือกเซิร์ฟ');
  return tags ? `${base} (${tags})` : base;
}

// ปลายทางที่ตะกร้าเลือกไว้: ผู้ซื้อเลือกเองชนะเสมอ ไม่ได้เลือกใช้เซิร์ฟหลัก
// เป็นค่าเริ่มต้นที่โชว์ชัดในตะกร้า เลือกไว้แล้วแต่บอทเข้าเซิร์ฟนั้นไม่ได้อีก
// (ไม่อยู่ในตัวเลือกปัจจุบัน) ถือว่ายังไม่เลือก ห้ามแอบสลับไปเซิร์ฟหลักแทน
export function resolveCartTargetGuild({ session, guildOptions = [], mainGuildId = '', currentGuildId = '' } = {}) {
  const options = normalizeGuildOptions(guildOptions, { mainGuildId, currentGuildId });
  const explicitId = isDiscordId(session?.targetGuildId) ? String(session.targetGuildId) : '';
  if (explicitId) {
    const found = options.find(o => o.id === explicitId);
    if (found || options.length === 0) {
      return {
        ok: true, options, source: 'chosen',
        targetGuildId: explicitId,
        targetGuildName: found?.name || safeText(session?.targetGuildName, 80),
        option: found || { id: explicitId, name: safeText(session?.targetGuildName, 80), isMain: explicitId === String(mainGuildId || ''), isCurrent: explicitId === String(currentGuildId || '') }
      };
    }
    return { ok: false, options, source: 'stale', targetGuildId: '', targetGuildName: '', option: null, staleGuildId: explicitId };
  }
  const main = options.find(o => o.isMain);
  if (main) {
    return { ok: true, options, source: 'main_default', targetGuildId: main.id, targetGuildName: main.name, option: main };
  }
  return { ok: false, options, source: 'none', targetGuildId: '', targetGuildName: '', option: null };
}

export function validateCartTargetGuild({ session, products = [], guildOptions = [], mainGuildId = '', currentGuildId = '' } = {}) {
  const { lines } = resolveCartLines(session, products);
  const needsTargetGuild = cartNeedsTargetGuild(lines);
  const resolved = resolveCartTargetGuild({ session, guildOptions, mainGuildId, currentGuildId });
  if (!needsTargetGuild) return { ok: true, error: '', needsTargetGuild, ...resolved };
  if (!resolved.ok) {
    return {
      ok: false, needsTargetGuild, ...resolved,
      error: resolved.source === 'stale'
        ? 'เซิร์ฟที่เลือกไว้บอทเข้าไม่ได้แล้ว เลือกเซิร์ฟปลายทางใหม่ในตะกร้าก่อนสร้างออเดอร์'
        : 'เลือกเซิร์ฟที่จะเปิดสิทธิ์ในตะกร้าก่อนสร้างออเดอร์ สิทธิ์ของแพ็กนี้ลงเซิร์ฟเดียว'
    };
  }
  return { ok: true, error: '', needsTargetGuild, ...resolved };
}

// เซิร์ฟปลายทางที่บันทึกไว้ในออเดอร์ ใช้เปิดสิทธิ์/โทเคน/ยศสินค้า/การ์ดสิทธิ์
// อ่านจากช่อง guildId ของออเดอร์ก่อน รองลงมาคือป้ายในหมายเหตุแบบเดียวกับเว็บ
export function destinationGuildIdForOrder(order) {
  const direct = String(order?.guildId || order?.guild_id || '').trim();
  if (isDiscordId(direct)) return direct;
  const itemGuild = String((Array.isArray(order?.items) ? order.items : [])
    .find(i => isDiscordId(i?.guildId))?.guildId || '').trim();
  if (itemGuild) return itemGuild;
  const note = String(order?.note || '');
  const labeled = note.match(/เซิร์ฟเวอร์ที่จะเปิดสิทธิ์:\s*(\d{15,22})\b/)
    || note.match(/(?:guild|เซิร์ฟ(?:เวอร์)?(?:\s*id)?)\s*[:#]\s*(\d{15,22})/i);
  return labeled ? labeled[1] : '';
}

export function orderNeedsTargetGuild(order) {
  if (!order || typeof order !== 'object') return false;
  if (order.source === 'guild_role') return true;
  const items = Array.isArray(order.items) && order.items.length
    ? order.items
    : [{ productId: order.productId, category: order.category, roleId: order.roleId }];
  return items.some(item => isGuildBoundProduct(item));
}

// ประตูก่อนจ่ายทุกช่องทาง: สินค้าผูกเซิร์ฟแต่ใบไม่ระบุปลายทาง จ่ายไม่ได้
// กันจ่ายแล้วสิทธิ์ไปลงเซิร์ฟที่กดจ่ายแทนเซิร์ฟที่ผู้ซื้อตั้งใจ
export function validateOrderTargetGuild(order) {
  const needsTargetGuild = orderNeedsTargetGuild(order);
  const targetGuildId = destinationGuildIdForOrder(order);
  if (needsTargetGuild && !targetGuildId) {
    return {
      ok: false, needsTargetGuild, targetGuildId: '',
      error: 'ออเดอร์นี้ยังไม่ได้เลือกเซิร์ฟที่จะเปิดสิทธิ์ เลือกเซิร์ฟในหน้าจ่ายเงินก่อนจ่าย สิทธิ์จะได้ลงเซิร์ฟที่ตั้งใจ'
    };
  }
  return { ok: true, error: '', needsTargetGuild, targetGuildId };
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
        lines: new Map(), giftUserId: '', giftMessage: '', referralCode: '', couponCode: '',
        targetGuildId: '', targetGuildName: '',
        category: ALL_CATEGORIES, page: 0, updatedAt: now()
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
    // product คือสินค้าจากแคตตาล็อกปัจจุบัน (ถ้าส่งมา) ใช้กันใส่เกินสต็อกจริงตั้งแต่ตอนกด
    // ไม่ส่งมาก็ยังกันเพดานตะกร้าเดิม แต่ชั้นบอทต้องส่งเสมอ สต็อกตัดสินจากของจริงตอนนั้น
    add(guildId, userId, productId, product = null) {
      const session = get(guildId, userId);
      const id = String(productId || '');
      if (!id) return { ok: false, error: 'ไม่พบสินค้านี้แล้ว' };
      if (product) {
        if (!product.inStock) {
          return { ok: false, error: `สินค้า “${safeText(product.title, 60)}” ของหมดอยู่ ใส่ตะกร้าไม่ได้` };
        }
        const inCart = session.lines.get(id) || 0;
        if (!product.unlimited && inCart + 1 > Math.max(0, Math.floor(Number(product.availableCount) || 0))) {
          return {
            ok: false,
            error: `สินค้า “${safeText(product.title, 60)}” เหลือ ${product.availableCount} ชิ้น ในตะกร้ามี ${inCart} ชิ้นแล้ว ใส่เพิ่มไม่ได้`
          };
        }
      }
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
      session.couponCode = '';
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
    },
    setCategory(guildId, userId, category) {
      const session = get(guildId, userId);
      session.category = String(category || ALL_CATEGORIES).trim().toLowerCase().slice(0, 40) || ALL_CATEGORIES;
      session.page = 0; // เปลี่ยนหมวดแล้วกลับหน้าแรกเสมอ ไม่ค้างหน้าเกินของหมวดใหม่
      return touch(session);
    },
    setCoupon(guildId, userId, code) {
      const session = get(guildId, userId);
      session.couponCode = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
      return touch(session);
    },
    // เซิร์ฟปลายทางของสิทธิ์ ชั้นบอทตรวจว่าบอทอยู่เซิร์ฟนั้นและผู้รับเป็นสมาชิกก่อนเรียก
    setTargetGuild(guildId, userId, targetGuildId, targetGuildName = '') {
      const session = get(guildId, userId);
      session.targetGuildId = isDiscordId(targetGuildId) ? String(targetGuildId) : '';
      session.targetGuildName = session.targetGuildId ? safeText(targetGuildName, 80) : '';
      return touch(session);
    }
  };
}

// จับคู่ตะกร้ากับแคตตาล็อกปัจจุบันเพื่อแสดงผล (ราคาปัจจุบัน ไม่ใช่ราคาตอนใส่ตะกร้า)
// เช็กจำนวนในตะกร้าเทียบสต็อกจริงทุกครั้งที่แสดง/ก่อนจ่าย เพราะสต็อกอาจลดหลังใส่ตะกร้า
export function resolveCartLines(session, products) {
  const byId = new Map((Array.isArray(products) ? products : []).map(p => [p.id, p]));
  const lines = [];
  const missing = [];
  const stockIssues = [];
  for (const [productId, qty] of session?.lines || []) {
    const product = byId.get(productId);
    if (!product) { missing.push(productId); continue; }
    const availableCount = product.unlimited ? null : Math.max(0, Math.floor(Number(product.availableCount) || 0));
    const overBy = availableCount === null ? 0 : Math.max(0, qty - availableCount);
    const stockOk = product.inStock && overBy === 0;
    if (!stockOk) {
      stockIssues.push({
        productId, title: product.title, qty, availableCount, overBy,
        reason: !product.inStock
          ? 'หมดสต็อกแล้ว'
          : `ในตะกร้า ${qty} ชิ้น แต่เหลือ ${availableCount} ชิ้น`
      });
    }
    lines.push({ product, qty, lineTotal: money(product.price * qty), availableCount, overBy, stockOk });
  }
  const total = money(lines.reduce((sum, line) => sum + line.lineTotal, 0));
  return {
    lines,
    missing,
    stockIssues,
    total,
    subtotal: total,
    count: lines.reduce((sum, line) => sum + line.qty, 0),
    canCheckout: lines.length > 0 && missing.length === 0 && stockIssues.length === 0
  };
}

// ประตูก่อนสร้างออเดอร์: ตะกร้าว่าง สินค้าถูกถอด หรือจำนวนเกินสต็อกจริง จ่ายไม่ได้
export function validateCartStock(session, products) {
  const resolved = resolveCartLines(session, products);
  if (!resolved.lines.length) return { ok: false, error: 'ตะกร้าว่างอยู่ เลือกสินค้าก่อนสร้างออเดอร์', ...resolved };
  if (resolved.missing.length) {
    return { ok: false, error: 'มีสินค้าที่ร้านถอดออกแล้วในตะกร้า ล้างตะกร้าแล้วเลือกใหม่หน่อย', ...resolved };
  }
  if (resolved.stockIssues.length) {
    const first = resolved.stockIssues[0];
    return {
      ok: false,
      error: `สินค้า “${safeText(first.title, 60)}” ${first.reason} ลดจำนวนในตะกร้าก่อนจ่ายหน่อย`,
      ...resolved
    };
  }
  return { ok: true, error: '', ...resolved };
}

// couponPreview มาจาก lib/coupons.js computeCouponDiscount / store.previewCoupon ตัวเดิม
// แผงโชว์ยอดก่อนลด ส่วนลด และยอดจ่ายจริงจากผลคำนวณนั้น ไม่คิดส่วนลดเอง
export function buildCartPayload({
  session, products = [], ownerId, accentColor = 0xe12d84, ephemeral = true,
  couponPreview = null, coupons = [],
  guildOptions = [], mainGuildId = '', currentGuildId = ''
} = {}) {
  const { lines, missing, stockIssues, total, count, canCheckout } = resolveCartLines(session, products);
  const couponCode = String(session?.couponCode || '').trim();
  const couponValid = Boolean(couponCode && couponPreview?.valid);
  const discountAmount = couponValid ? money(couponPreview.discountAmount) : 0;
  const finalTotal = couponValid ? money(couponPreview.finalPrice) : total;
  // สินค้าผูกเซิร์ฟต้องเห็นปลายทางและเปลี่ยนได้ก่อนสร้างออเดอร์
  // ค่าเริ่มต้นคือเซิร์ฟหลักของร้าน โชว์ชื่อชัดในตะกร้า ไม่ได้เลือก = ปุ่มจ่ายปิด
  const guildCheck = validateCartTargetGuild({ session, products, guildOptions, mainGuildId, currentGuildId });
  const showGuildPicker = lines.length > 0 && guildCheck.needsTargetGuild;
  const children = [
    textDisplay(`# 🧺 ตะกร้าของคุณ\n-# เห็นเฉพาะคุณ · ราคาสุดท้ายระบบคิดตอนสร้างออเดอร์ (รวมส่วนลด/โปรโมชันถ้ามี)`)
  ];
  // แผงตะกร้าเต็มสุดชนเพดาน 40 ชิ้นพอดี มีตัวเลือกเซิร์ฟต้องตัดเส้นคั่นออก
  if (!showGuildPicker) children.push(separator());
  if (!lines.length) {
    children.push(textDisplay('ตะกร้ายังว่างอยู่ กดปุ่มด้านล่างกลับไปเลือกสินค้าได้เลย'));
  }
  for (const line of lines.slice(0, MAX_CART_LINES)) {
    const stockNote = !line.product.inStock
      ? '\n🔴 สินค้านี้หมดสต็อกแล้ว เอาออกก่อนจ่ายหน่อย'
      : line.overBy > 0
        ? `\n🔴 ในตะกร้า ${line.qty} ชิ้น แต่เหลือ ${line.availableCount} ชิ้น กด −1 ให้เหลือไม่เกินสต็อกก่อนจ่าย`
        : line.availableCount !== null ? `\n-# เหลือ ${line.availableCount} ชิ้น` : '';
    children.push({
      type: COMPONENT_TYPE.Section,
      components: [textDisplay(
        `**${line.product.title}** × ${line.qty}\n${formatThb(line.product.price)} / ชิ้น · รวม **${formatThb(line.lineTotal)}**${stockNote}`
      )],
      accessory: button({ action: 'remove', ownerId, arg: line.product.id, label: '−1', emoji: '➖', style: BUTTON_STYLE.Danger })
    });
  }
  const cartWarnings = [
    missing.length ? `-# ⚠️ มีสินค้า ${missing.length} รายการที่ร้านถอดออกแล้ว จะไม่ถูกคิดเงิน` : '',
    stockIssues.length ? '⚠️ **จำนวนในตะกร้าเกินสต็อกจริง** ลดจำนวนลงก่อน ระบบถึงจะให้สร้างออเดอร์' : ''
  ].filter(Boolean).join('\n');
  const giftLine = session?.giftUserId
    ? `🎁 **ส่งเป็นของขวัญให้** <@${session.giftUserId}> — ของ/ยศจะเข้าบัญชีเพื่อน ไม่ใช่ของคุณ${showGuildPicker ? ' เปลี่ยนผู้รับกดยกเลิกของขวัญก่อน' : ''}`
    : '🎁 ยังไม่ได้เลือกผู้รับของขวัญ (ซื้อให้ตัวเอง) — เลือกเพื่อนจากเมนูด้านล่างถ้าต้องการให้ของขวัญ';
  const guildLine = !showGuildPicker ? '' : guildCheck.ok
    ? `\n🏠 **เซิร์ฟที่จะเปิดสิทธิ์: ${targetGuildLabel(guildCheck.option, guildCheck.targetGuildId)}**${guildCheck.source === 'main_default' ? ' (ตั้งไว้ให้ก่อน)' : ''} — โควตาโทเคน ยศสินค้า และการ์ดสิทธิ์ลงเซิร์ฟนี้ เปลี่ยนได้จากเมนูด้านล่าง ส่วนยศลูกค้า/ยศแพ็กของร้านลงเซิร์ฟหลักเสมอ`
    : `\n🏠 **ยังไม่ได้เลือกเซิร์ฟที่จะเปิดสิทธิ์** — ${guildCheck.error} เลือกจากเมนูด้านล่างหรือกดปุ่มใส่รหัสเซิร์ฟเอง`;
  const refLine = session?.referralCode
    ? `\n🤝 รหัสแนะนำที่ใช้: \`${session.referralCode}\``
    : '';
  let couponLine = '';
  if (couponCode && couponValid) {
    couponLine = `\n🎟️ คูปอง \`${safeText(couponCode, 24)}\` ลด **${formatThb(discountAmount)}** จากยอด ${formatThb(total)}`;
  } else if (couponCode && couponPreview && !couponPreview.valid) {
    couponLine = `\n🎟️ คูปอง \`${safeText(couponCode, 24)}\` ใช้กับตะกร้านี้ไม่ได้: ${safeText(couponPreview.reason, 160)} กดเอาคูปองออกหรือแก้ยอดก่อนจ่าย`;
  } else if (couponCode) {
    couponLine = `\n🎟️ คูปอง \`${safeText(couponCode, 24)}\` จะเช็กส่วนลดจริงตอนสร้างออเดอร์`;
  } else {
    const shownCoupons = (Array.isArray(coupons) ? coupons : []).filter(c => c && c.code && c.labelTh).slice(0, 2);
    if (shownCoupons.length) {
      couponLine = `\n🎟️ คูปองที่ใช้ได้: ${shownCoupons.map(c => `\`${safeText(c.code, 24)}\` ${safeText(c.labelTh, 60)}`).join(' · ')} กดปุ่มใส่คูปองได้เลย`;
    }
  }
  const totalLine = couponValid
    ? `## รวม ${formatThb(total)} − ส่วนลด ${formatThb(discountAmount)} = จ่าย ${formatThb(finalTotal)} (${count} ชิ้น)`
    : `## รวมโดยประมาณ ${formatThb(total)} (${count} ชิ้น)`;
  children.push(textDisplay(`${cartWarnings ? `${cartWarnings}\n` : ''}${giftLine}${guildLine}${refLine}${couponLine}\n${totalLine}`));
  if (showGuildPicker && guildCheck.options.length) {
    children.push(actionRow([{
      type: COMPONENT_TYPE.StringSelect,
      custom_id: encodeCustomId('target_guild', ownerId),
      placeholder: guildCheck.ok
        ? `เซิร์ฟที่จะเปิดสิทธิ์: ${truncate(targetGuildLabel(guildCheck.option, guildCheck.targetGuildId), 60)} — กดเพื่อเปลี่ยน`
        : 'เลือกเซิร์ฟที่จะเปิดสิทธิ์ก่อนจ่าย…',
      min_values: 1,
      max_values: 1,
      options: guildCheck.options.map(option => ({
        label: truncate(targetGuildLabel(option), 100),
        value: option.id,
        description: truncate(
          option.isMain
            ? 'ค่าเริ่มต้นของร้าน สิทธิ์ลงเซิร์ฟนี้'
            : option.isCurrent
              ? 'เซิร์ฟที่กำลังกดซื้ออยู่'
              : 'คุณเป็นสมาชิกเซิร์ฟนี้',
          100),
        default: guildCheck.ok && option.id === guildCheck.targetGuildId
      }))
    }]));
  }
  // เลือกผู้รับของขวัญไว้แล้วและมีตัวเลือกเซิร์ฟ เมนูผู้รับซ่อนไว้ก่อนกันเกินเพดาน
  // กดยกเลิกของขวัญแล้วเมนูกลับมาให้เลือกใหม่ได้
  if (!(showGuildPicker && session?.giftUserId)) {
    children.push(actionRow([{
      type: COMPONENT_TYPE.UserSelect,
      custom_id: encodeCustomId('gift', ownerId),
      placeholder: 'เลือกเพื่อนที่จะส่งของขวัญให้…',
      min_values: 1,
      max_values: 1
    }]));
  }
  children.push(actionRow([
    button({ action: 'back', ownerId, label: 'เลือกสินค้าต่อ', emoji: '🛍️' }),
    button({ action: 'coupon', ownerId, label: couponCode ? 'เปลี่ยนคูปอง' : 'ใส่คูปอง', emoji: '🎟️' }),
    button({ action: 'ref', ownerId, label: 'ใส่รหัสแนะนำ', emoji: '🤝' }),
    button({ action: 'clear', ownerId, label: 'ล้างตะกร้า', emoji: '🗑️', style: BUTTON_STYLE.Danger, disabled: !lines.length }),
    ...(showGuildPicker
      ? [button({ action: 'target_guild_manual', ownerId, label: 'ใส่รหัสเซิร์ฟเอง', emoji: '🏠' })]
      : [])
  ]));
  children.push(actionRow([
    button({
      action: 'checkout', ownerId, label: `สร้างออเดอร์และจ่าย ${formatThb(finalTotal)}`,
      emoji: '💳', style: BUTTON_STYLE.Success,
      disabled: !canCheckout || !guildCheck.ok
        || Boolean(couponCode && couponPreview && !couponPreview.valid)
    }),
    // มีตัวเลือกเซิร์ฟแล้วตัดปุ่มถามร้านในตะกร้าออกกันเกินเพดาน หน้าร้านยังมีปุ่มนี้อยู่
    ...(showGuildPicker ? [] : [button({ action: 'ask_ai', ownerId, label: 'ถาม AI ประจำร้าน', emoji: '🤖' })]),
    ...(couponCode
      ? [button({ action: 'coupon_clear', ownerId, label: 'เอาคูปองออก', emoji: '✖️' })]
      : []),
    ...(session?.giftUserId
      ? [button({ action: 'gift_clear', ownerId, label: 'ยกเลิกของขวัญ', emoji: '✖️' })]
      : [])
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
  if (giftIsBot) return { ok: false, error: 'ส่งของขวัญให้บอทไม่ได้ เลือกสมาชิกจริงหน่อย' };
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
export function buildOrderInputFromCart({
  session, buyerId, buyerName, guildId,
  targetGuildId = '', needsTargetGuild = null, idempotencyKey = ''
} = {}) {
  const items = [];
  for (const [productId, qty] of session?.lines || []) {
    for (let i = 0; i < Math.min(qty, MAX_CART_QTY); i++) {
      if (items.length >= MAX_CART_QTY) break;
      items.push({ source: 'stock', productId });
    }
  }
  if (!items.length) throw new Error('ตะกร้าว่าง สร้างออเดอร์ไม่ได้');
  // สินค้าผูกเซิร์ฟใช้ปลายทางที่เลือกในตะกร้าเท่านั้น ไม่ใช้เซิร์ฟที่กดซื้อแทน
  // ชั้นบอทส่ง needsTargetGuild จากแคตตาล็อกจริงมา ไม่ส่งมาตัดสินจากรหัสสินค้า
  const needsGuild = needsTargetGuild === null
    ? items.some(i => GUILD_BOUND_PRODUCT_IDS.includes(i.productId))
    : Boolean(needsTargetGuild);
  const chosenGuildId = isDiscordId(targetGuildId)
    ? String(targetGuildId)
    : (isDiscordId(session?.targetGuildId) ? String(session.targetGuildId) : '');
  if (needsGuild && !chosenGuildId) {
    const err = new Error('เลือกเซิร์ฟที่จะเปิดสิทธิ์ในตะกร้าก่อนสร้างออเดอร์ สิทธิ์ของแพ็กนี้ลงเซิร์ฟเดียว');
    err.code = 'TARGET_GUILD_REQUIRED';
    throw err;
  }
  const orderGuildId = needsGuild ? chosenGuildId : String(guildId || '');
  const cleanKey = /^[A-Za-z0-9_-]{16,128}$/.test(String(idempotencyKey || '').trim())
    ? String(idempotencyKey).trim() : '';
  return {
    items,
    contact: truncate(buyerName || buyerId, 80),
    discordUserId: String(buyerId || ''),
    verifiedDiscord: true, // มาจาก interaction จริงใน Discord ไม่ใช่ค่าที่ผู้ใช้พิมพ์เอง
    giftDiscordId: session?.giftUserId || '',
    giftMessage: session?.giftMessage || '',
    referralCode: session?.referralCode || '',
    couponCode: session?.couponCode || '',
    guildId: orderGuildId,
    targetGuildId: needsGuild ? chosenGuildId : '',
    ...(cleanKey ? { idempotencyKey: cleanKey } : {}),
    note: needsGuild
      ? `discord-store-v2 guild:${chosenGuildId} เซิร์ฟเวอร์ที่จะเปิดสิทธิ์: ${chosenGuildId}`
      : `discord-store-v2${orderGuildId ? ` guild:${orderGuildId}` : ''}`
  };
}

// ยังไม่ตั้งเบอร์รับเงิน: บอกขั้นตั้งค่าให้ชัด ไม่ปล่อยปุ่มหายเงียบ ๆ
export const WALLET_SETUP_GUIDE = [
  '⚠️ **ร้านยังไม่ได้ตั้งเบอร์รับเงิน ช่องทางสลิปกับซองอั่งเปาเลยปิดอยู่**',
  'ยอดในกระเป๋าเงินเว็บจ่ายใบนี้ได้เลย ไม่ต้องรอตั้งเบอร์ ส่วนเบอร์รับเงินเป็นงานของเจ้าของร้าน ตั้งตามนี้:',
  '1. เปิดเว็บ Studio ของร้าน เข้าหน้าแอดมินบอท หัวข้อ **เบอร์รับเงินและคูปอง**',
  '2. กรอกเบอร์ TrueMoney Wallet / PromptPay 10 หลักของร้านแล้วกดบันทึก',
  '3. กลับมากดปุ่มเปิดร้านในแผงหลักอีกครั้ง ปุ่มส่งสลิป/ใส่ซองอั่งเปาจะใช้ได้ทันที',
  '-# ร้านยศประจำเซิร์ฟเวอร์ใช้เบอร์แยกของเซิร์ฟนั้น แอดมินตั้งจากปุ่มตั้งเบอร์รับเงินในแผงหลัก แล้วกดวางแผงร้านอีกครั้ง'
].join('\n');

export function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!/^0\d{9}$/.test(digits)) return 'ยังไม่ได้ตั้งเบอร์รับเงิน';
  return `${digits.slice(0, 3)}-xxx-${digits.slice(6)}`;
}

// แผนชำระเงินของออเดอร์หนึ่งใบ — แค่คำนวณยอดค้าง/ช่องทาง ไม่ตัดสินว่าจ่ายแล้ว
export function planCheckout({ order, walletPhone, walletBalance } = {}) {
  const price = money(order?.price);
  const paidAmount = money(order?.paidAmount);
  const amountDue = Math.max(0, money(price - paidAmount));
  const digits = String(walletPhone || '').replace(/\D/g, '');
  const configured = /^0\d{9}$/.test(digits) && digits !== '0800000000';
  // ยอดกระเป๋าเว็บจ่ายใบนี้ได้เอง ไม่เกี่ยวกับเบอร์รับเงินของร้าน
  // ไม่ส่งยอดมา = ไม่รู้ยอด ปุ่มหักกระเป๋าจะปิดไว้ก่อน ไม่เดาแทน
  const balance = walletBalance === undefined || walletBalance === null
    ? null
    : Math.max(0, money(walletBalance));
  const guildGate = validateOrderTargetGuild(order);
  return {
    ref: String(order?.ref || ''),
    price,
    paidAmount,
    amountDue,
    configured,
    maskedPhone: maskPhone(digits),
    walletBalance: balance,
    needsTargetGuild: guildGate.needsTargetGuild,
    targetGuildId: guildGate.targetGuildId,
    guildGateOk: guildGate.ok,
    guildGateError: guildGate.error,
    canPayWallet: guildGate.ok && balance !== null && amountDue > 0 && balance >= amountDue,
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
  webOrderUrl = '', accentColor = 0xe12d84, testMode = false,
  guildOptions = [], mainGuildId = '', currentGuildId = '', targetGuildName = ''
} = {}) {
  const giftNote = order?.giftDiscordId
    ? `\n🎁 ออเดอร์นี้เป็นของขวัญให้ <@${order.giftDiscordId}> — ของ/ยศจะส่งให้เพื่อนหลังจ่ายยืนยัน`
    : '';
  // ปลายทางอ่านจากออเดอร์ที่บันทึกไว้ ไม่ใช่เซิร์ฟที่เปิดหน้าจ่ายอยู่
  // ใบเก่าที่ยังไม่ระบุปลายทางเลือกตรงนี้ก่อน ปุ่มจ่ายปิดจนกว่าจะเลือก
  const guildGate = validateOrderTargetGuild(order);
  const guildBlocked = !guildGate.ok;
  const guildOptionsNorm = guildBlocked
    ? normalizeGuildOptions(guildOptions, { mainGuildId, currentGuildId }) : [];
  const guildNote = guildGate.needsTargetGuild
    ? guildBlocked
      ? `\n🏠 **ยังไม่ได้เลือกเซิร์ฟที่จะเปิดสิทธิ์** — เลือกจากเมนูด้านล่างก่อนจ่าย ปุ่มจ่ายปิดไว้ก่อน สิทธิ์จะได้ไม่ลงผิดเซิร์ฟ`
      : `\n🏠 **เซิร์ฟที่จะเปิดสิทธิ์: ${targetGuildLabel(
          { id: guildGate.targetGuildId, name: targetGuildName, isMain: guildGate.targetGuildId === String(mainGuildId || '') },
          guildGate.targetGuildId)}** — โควตาโทเคน ยศสินค้า และการ์ดสิทธิ์ลงเซิร์ฟนี้ ส่วนยศลูกค้า/ยศแพ็กของร้านลงเซิร์ฟหลักเสมอ`
    : '';
  const children = [
    textDisplay(
      `# 💳 จ่ายเงินออเดอร์ \`${plan?.ref || order?.ref || '-'}\`\n**${safeText(order?.title, 100)}**\nยอดที่ต้องจ่าย **${formatThb(plan?.amountDue)}**${plan?.paidAmount > 0 ? ` (จ่ายแล้ว ${formatThb(plan.paidAmount)} จาก ${formatThb(plan.price)})` : ''}${giftNote}${guildNote}\n-# หน้านี้เห็นเฉพาะคุณ อย่าแชร์ QR/ลิงก์จ่ายให้คนอื่น`
    ),
    separator()
  ];
  if (!plan?.configured) {
    children.push(textDisplay(WALLET_SETUP_GUIDE + (testMode
      ? '\n🧪 เซิร์ฟเวอร์นี้เปิดโหมดจำลองอยู่: สร้างออเดอร์จำลองจากหน้า `/store` หรือ `/โหมดจำลอง ออเดอร์` แล้วส่งสลิปจำลองได้เลย ไม่ต้องรอตั้งเบอร์และไม่โอนเงินจริง'
      : '')));
  } else {
    if (qrImageUrl && (isHttpsUrl(qrImageUrl) || qrImageUrl.startsWith('attachment://'))) {
      children.push({
        type: COMPONENT_TYPE.MediaGallery,
        items: [{ media: { url: qrImageUrl }, description: 'PromptPay QR สำหรับออเดอร์นี้' }]
      });
    }
    children.push(textDisplay(
      `**PromptPay** สแกน QR ด้านบน (เบอร์รับเงิน ${plan.maskedPhone} ยอด ${formatThb(plan.amountDue)} ตั้งไว้ให้แล้ว) โอนเสร็จกดปุ่ม **ส่งสลิป** แล้ววางข้อความ QR บนสลิป หรือพิมพ์ \`/pay-slip\` แนบรูปสลิปจากแอปธนาคาร จะเช็กกับธนาคารก่อนส่งของ\n` +
      `**TrueMoney** สร้างซองอั่งเปายอด ${formatThb(plan.amountDue)} แล้วกดปุ่ม **ใส่ซองอั่งเปา** วางลิงก์ซอง จะรับซองเข้าบัญชีร้านแล้วยืนยันยอดเอง` +
      (promptPayPayload ? `\n-# สแกนไม่ได้ ใช้ข้อความ PromptPay นี้ในแอปธนาคารได้: \`${truncate(promptPayPayload, 120)}\`` : '')
    ));
  }
  if (plan?.walletBalance !== null && plan?.walletBalance !== undefined) {
    children.push(textDisplay(plan.canPayWallet
      ? `**กระเป๋าเงินเว็บของคุณ** คงเหลือ ${formatThb(plan.walletBalance)} พอจ่ายใบนี้ กดปุ่มหักกระเป๋าได้เลย ไม่ต้องรอเบอร์รับเงินของร้าน`
      : `**กระเป๋าเงินเว็บของคุณ** คงเหลือ ${formatThb(plan.walletBalance)} ยังไม่พอจ่ายใบนี้ เติมเงินที่หน้าร้านบนเว็บก่อน หรือจ่ายช่องทางอื่นด้านล่าง`));
  }
  if (guildBlocked && guildOptionsNorm.length) {
    children.push(actionRow([{
      type: COMPONENT_TYPE.StringSelect,
      custom_id: encodeCustomId('order_guild', ownerId, plan?.ref || order?.ref || ''),
      placeholder: 'เลือกเซิร์ฟที่จะเปิดสิทธิ์ก่อนจ่าย…',
      min_values: 1,
      max_values: 1,
      options: guildOptionsNorm.map(option => ({
        label: truncate(targetGuildLabel(option), 100),
        value: option.id,
        description: truncate(
          option.isMain ? 'เซิร์ฟหลักของร้าน' : option.isCurrent ? 'เซิร์ฟที่กำลังกดอยู่' : 'คุณเป็นสมาชิกเซิร์ฟนี้',
          100)
      }))
    }]));
  }
  children.push(separator());
  children.push(actionRow([
    button({
      action: 'wallet_pay', ownerId, arg: plan?.ref,
      label: plan?.walletBalance !== null && plan?.walletBalance !== undefined
        ? `หักกระเป๋าเว็บ ${formatThb(plan?.amountDue)} (คงเหลือ ${formatThb(plan.walletBalance)})`
        : 'หักกระเป๋าเว็บจ่ายเลย',
      emoji: '👛', style: BUTTON_STYLE.Primary, disabled: !plan?.canPayWallet
    }),
    button({ action: 'slip', ownerId, arg: plan?.ref, label: 'ส่งสลิป PromptPay', emoji: '🧾', disabled: !plan?.configured || guildBlocked }),
    button({ action: 'voucher', ownerId, arg: plan?.ref, label: 'ใส่ซองอั่งเปา TrueMoney', emoji: '🧧', style: BUTTON_STYLE.Success, disabled: !plan?.configured || guildBlocked }),
    button({ action: 'status', ownerId, arg: plan?.ref, label: 'เช็กสถานะ', emoji: '🔎' })
  ]));
  const secondRow = [button({ action: 'cart', ownerId, label: 'กลับไปตะกร้า', emoji: '🧺' })];
  if (guildBlocked) {
    secondRow.push(button({
      action: 'order_guild_manual', ownerId, arg: plan?.ref || order?.ref || '',
      label: 'ใส่รหัสเซิร์ฟเอง', emoji: '🏠', style: BUTTON_STYLE.Primary
    }));
  }
  if (!plan?.configured) {
    secondRow.push(button({ action: 'setup_guide', ownerId, label: 'วิธีตั้งเบอร์รับเงินทีละขั้น', emoji: '⚙️', style: BUTTON_STYLE.Primary }));
  }
  if (testMode) {
    secondRow.push(button({ action: 'test_order', ownerId, label: 'สร้างออเดอร์จำลองแทน', emoji: '🧪' }));
  }
  if (isHttpsUrl(webOrderUrl)) {
    secondRow.push(button({ label: 'จ่าย/แนบรูปสลิปบนเว็บ', emoji: '🌐', style: BUTTON_STYLE.Link, url: webOrderUrl }));
  }
  children.push(actionRow(secondRow));
  // checkout เห็นเฉพาะผู้ซื้อเสมอ ไม่มีตัวเลือกปิด เห็นเฉพาะคนกด
  return containerPayload(children, { accentColor, ephemeral: true });
}

const STATUS_LABEL = {
  pending_payment: '⏳ รอจ่ายเงิน',
  pending_review: '🧾 รอแอดมินตรวจสลิป',
  paid: '✅ จ่ายแล้ว กำลังจัดส่ง/เปิดสิทธิ์',
  delivered: '🎉 ส่งแล้ว',
  cancelled: '✖️ ยกเลิกแล้ว'
};

export function buildOrderStatusPayload({
  order, viewerId, accentColor = 0xe12d84, deliveryNote = '',
  targetGuildName = '', mainGuildId = ''
} = {}) {
  const recipientId = recipientIdForOrder(order);
  const isRecipient = String(viewerId || '') === recipientId;
  const isBuyer = String(viewerId || '') === String(order?.discordUserId || '');
  const lines = [
    `# 📦 ออเดอร์ \`${order?.ref || '-'}\``,
    `**${safeText(order?.title, 100)}**`,
    `สถานะ: **${STATUS_LABEL[order?.status] || order?.status || '-'}** · ยอด ${formatThb(order?.price)} · จ่ายแล้ว ${formatThb(order?.paidAmount)}`
  ];
  const statusGuildGate = validateOrderTargetGuild(order);
  if (statusGuildGate.needsTargetGuild) {
    lines.push(statusGuildGate.ok
      ? `🏠 เซิร์ฟที่จะเปิดสิทธิ์: **${targetGuildLabel(
          { id: statusGuildGate.targetGuildId, name: targetGuildName, isMain: statusGuildGate.targetGuildId === String(mainGuildId || '') },
          statusGuildGate.targetGuildId)}**`
      : '🏠 ยังไม่ได้เลือกเซิร์ฟที่จะเปิดสิทธิ์ เปิดหน้าจ่ายเงินของใบนี้เพื่อเลือกเซิร์ฟก่อนจ่าย');
  }
  if (order?.giftDiscordId) {
    lines.push(isBuyer && !isRecipient
      ? `🎁 ของขวัญสำหรับ <@${order.giftDiscordId}> (รายละเอียดของส่งให้ผู้รับโดยตรง ไม่แสดงที่นี่)`
      : '🎁 ออเดอร์ของขวัญ');
  }
  // เส้นตายจ่ายใบจริงในแผงสถานะแชท วันเวลาไทย เวลาเหลือ และผลเมื่อหมดเวลา
  const deadlineText = paymentDeadlineTextTh(order);
  if (deadlineText) lines.push(`⏳ ${deadlineText}`);
  if (deliveryNote) lines.push(deliveryNote);
  // ของที่ส่งมอบ (คีย์/โค้ด) แสดงเฉพาะผู้รับตัวจริงในข้อความ เห็นเฉพาะคนกด เท่านั้น
  if (order?.status === 'delivered' && order?.deliveredItem && isRecipient) {
    lines.push(`## ของที่ได้รับ\n\`\`\`\n${truncate(order.deliveredItem, 1200)}\n\`\`\``);
  } else if (order?.status === 'delivered' && !isRecipient) {
    lines.push('-# ส่งให้ผู้รับแล้ว');
  }
  const children = [textDisplay(lines.join('\n')), separator(), actionRow([
    button({ action: 'status', ownerId: viewerId, arg: order?.ref, label: 'รีเฟรชสถานะ', emoji: '🔎' }),
    button({ action: 'back', ownerId: viewerId, label: 'กลับหน้าร้านค้า', emoji: '🛍️' }),
    button({ action: 'help', ownerId: viewerId, arg: order?.ref, label: 'ขอความช่วยเหลือ', emoji: '🎫' })
  ])];
  return containerPayload(children, { accentColor, ephemeral: true });
}

const TEST_STATUS_LABEL = {
  awaiting_slip: '⏳ รอส่งสลิปจำลอง',
  slip_submitted: '🧾 ส่งสลิปจำลองแล้ว รอแอดมินตัดสิน',
  approved_test: '✅ อนุมัติแล้ว (จำลอง ไม่มอบยศ/ของจริง)',
  rejected_test: '✖️ ปฏิเสธแล้ว (จำลอง)',
  cancelled_test: '🚫 ยกเลิกแล้ว (จำลอง)',
  delivered_test: '📦 ส่งจำลองแล้ว (จำลอง ไม่มอบยศ/ของจริง)',
  expired_test: '⌛ หมดอายุแล้ว (จำลอง)'
};

export function buildTestOrderPayload({ order, ownerId, accentColor = 0xe12d84, note = '' } = {}) {
  const children = [
    textDisplay([
      `# 🧪 ออเดอร์จำลอง \`${order?.ref || '-'}\``,
      note,
      `**${safeText(order?.itemTitle, 100)}**${order?.price ? ` · ${formatThb(order.price)}` : ''}`,
      `สถานะ: **${TEST_STATUS_LABEL[order?.status] || 'กำลังทำอยู่ (จำลอง)'}**`,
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
  if (['awaiting_slip', 'slip_submitted'].includes(order?.status)) {
    row.push(button({ action: 'test_cancel', ownerId, arg: order.ref, label: 'ยกเลิกออเดอร์จำลอง', emoji: '🚫' }));
  }
  row.push(button({ action: 'back', ownerId, label: 'กลับหน้าร้านค้า', emoji: '🛍️' }));
  row.push(button({ action: 'test_panel', ownerId, label: 'แผงโหมดจำลอง', emoji: '🧪' }));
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
      button({ action: 'back', ownerId, label: 'กลับหน้าร้านค้า', emoji: '🛍️' }),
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

export const buildCouponModal = ({ ownerId }) => buildModal({
  action: 'coupon_submit', ownerId,
  title: 'ใส่คูปองส่วนลด',
  fieldId: 'coupon_code',
  label: 'รหัสคูปอง',
  placeholder: 'เช่น MEOVV20 จะเช็กส่วนลดจริงให้ก่อนจ่าย',
  maxLength: 24
});

// ใส่รหัสเซิร์ฟเองเมื่อเซิร์ฟไม่อยู่ในเมนู (เช่น บอทเพิ่งเข้าเซิร์ฟนั้น)
export const buildTargetGuildModal = ({ ownerId, ref = '' }) => buildModal({
  action: ref ? 'order_guild_submit' : 'target_guild_submit', ownerId, arg: ref,
  title: 'ใส่รหัสเซิร์ฟที่จะเปิดสิทธิ์',
  fieldId: 'target_guild_id',
  label: 'รหัสเซิร์ฟเวอร์ Discord (ตัวเลข 15–22 หลัก)',
  placeholder: 'เปิดโหมดนักพัฒนาใน Discord แล้วคลิกขวาที่ชื่อเซิร์ฟเพื่อคัดลอกรหัส',
  maxLength: 32
});

export const buildAskAiModal = ({ ownerId }) => buildModal({
  action: 'ask_submit', ownerId,
  title: 'ถาม AI ประจำร้าน',
  fieldId: 'shop_question',
  label: 'ถามราคา สต็อก วิธีใช้ คูปอง หรือรีวิว',
  placeholder: 'เช่น สินค้าชิ้นนี้ราคาเท่าไหร่ เหลือกี่ชิ้น ใช้ยังไง',
  maxLength: 500
});

// แผงรีวิวจริง: สรุปแยกตามสินค้าจาก lib/reviews.js ไม่มีรีวิวก็บอกตรง ๆ ไม่แต่งคะแนน
export function buildReviewsPayload({
  reviewSummaries = [], reviewsOverall = null, ownerId, accentColor = 0xe12d84
} = {}) {
  const summaries = (Array.isArray(reviewSummaries) ? reviewSummaries : [])
    .filter(r => r && r.totalReviews > 0)
    .slice(0, 6);
  const lines = ['# ⭐ รีวิวจากผู้ซื้อจริง'];
  if (reviewsOverall?.totalReviews) lines.push(`ทั้งร้าน ${reviewsOverall.labelTh}`);
  if (!summaries.length) {
    lines.push('ตอนนี้ยังไม่มีรีวิวจากผู้ซื้อจริงครับ ซื้อและได้รับของแล้วกลับมารีวิวได้เลย');
  }
  for (const summary of summaries) {
    lines.push(`\n**${safeText(summary.productTitle, 80)}** · ${safeText(summary.labelTh, 60)}`);
    for (const latest of (summary.latest || []).slice(0, 1)) {
      if (latest.comment) {
        lines.push(`-# “${safeText(latest.comment, 180)}” — ${safeText(latest.authorLabel, 40)}`);
      }
    }
  }
  const children = [
    textDisplay(lines.join('\n')),
    separator(),
    actionRow([
      button({ action: 'back', ownerId, label: 'กลับหน้าร้านค้า', emoji: '🛍️' }),
      button({ action: 'cart', ownerId, label: 'ตะกร้า', emoji: '🧺' }),
      button({ action: 'ask_ai', ownerId, label: 'ถาม AI ประจำร้าน', emoji: '🤖' })
    ])
  ];
  return containerPayload(children, { accentColor, ephemeral: true });
}

// คำตอบ AI ประจำร้าน (จาก answerShopQuestion) ส่งต่อคนเมื่อเป็นเรื่องเงิน/ข้อมูลไม่พอ
export function buildAiAnswerPayload({
  question = '', answer = '', handoff = false, messageTh = '', ownerId, accentColor = 0xe12d84
} = {}) {
  const body = handoff
    ? (safeText(messageTh, 600) || 'เรื่องนี้ทีมงานตัวจริงต้องช่วยดูให้ครับ')
    : truncate(answer, 1800);
  const children = [
    textDisplay(`# 🤖 AI ประจำร้าน\n-# คำถาม: ${safeText(question, 200)}\n\n${body}${handoff ? '' : '\n-# ตอบจากแค็ตตาล็อกร้านตอนนี้ ราคา/สต็อกอาจเปลี่ยนตอนสร้างออเดอร์'}`),
    separator(),
    actionRow([
      button({ action: 'ask_ai', ownerId, label: 'ถามต่อ', emoji: '🤖', style: BUTTON_STYLE.Primary }),
      button({ action: 'back', ownerId, label: 'กลับหน้าร้านค้า', emoji: '🛍️' }),
      button({ action: 'cart', ownerId, label: 'ตะกร้า', emoji: '🧺' })
    ])
  ];
  return containerPayload(children, { accentColor, ephemeral: true });
}

export const buildReferralModal = ({ ownerId }) => buildModal({
  action: 'ref_submit', ownerId,
  title: 'ใส่รหัสแนะนำ',
  fieldId: 'referral_code',
  label: 'รหัสแนะนำของเพื่อน',
  placeholder: 'เช่น MV1234ABCD (ใช้รหัสตัวเองไม่ได้)',
  maxLength: 32
});

// ---------- ส่งของ/ให้ยศหลังชำระยืนยัน (ทำซ้ำได้ไม่ซ้ำซ้อน) ----------
// สมุดบัญชี: { has(key), record(key) } — ชั้นบอทเก็บลง SQLite (ไฟล์ .db ที่ gitignore แล้ว)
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
    // สมุดบัญชีแยกตามเซิร์ฟปลายทาง เคยให้ยศผิดเซิร์ฟมาก่อนต้องให้ซ้ำในเซิร์ฟที่เลือกได้
    const key = `${ref}:role:${isDiscordId(guildId) ? guildId : 'guild'}:${roleId}:${result.recipientId}`;
    if (ledger.has(key)) { result.duplicate = true; continue; }
    const role = typeof getRole === 'function' ? await getRole(roleId) : null;
    if (!role) { result.pendingRoles.push({ roleId, reason: 'ไม่พบยศนี้ในเซิร์ฟที่จะเปิดสิทธิ์' }); continue; }
    const guard = assertGrantableRole(role, { guildId });
    if (!guard.ok) { result.blockedRoles.push({ roleId, reason: guard.reason }); continue; }
    try {
      await grantRole(role, result.recipientId);
      ledger.record(key); // บันทึกหลังให้สำเร็จเท่านั้น พลาดแล้วลองใหม่ได้ แต่เสร็จแล้วไม่ให้ซ้ำ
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

// ---------- แผงร้านยศ / สต็อกร้านหลัก / แท็กผู้ใช้ ----------
// ชั้นบอทเดิมสร้างแผงร้านยศและแผงสต็อกไว้ก่อนแล้ว ฟังก์ชันชุดนี้แก้ข้อความ
// ให้ตรงสถานะจริงก่อนโพสต์: ยศเปิดขาย 0 รายการต้องบอกว่าว่างและปิดปุ่มที่
// กดแล้วไปต่อไม่ได้ ส่วน /stock คือสต็อกร้านหลักของ meovv ใช้ร่วมทุกเซิร์ฟเวอร์
// ไม่ใช่สต็อกเฉพาะเซิร์ฟเวอร์ที่กดคำสั่ง ต้องบอกขอบเขตให้ชัดทุกครั้ง

function plainPayload(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const toPlain = value => (value && typeof value.toJSON === 'function' ? value.toJSON() : value);
  return {
    ...payload,
    embeds: Array.isArray(payload.embeds) ? payload.embeds.map(toPlain) : payload.embeds,
    components: Array.isArray(payload.components) ? payload.components.map(toPlain) : payload.components
  };
}

export function roleShopPanelState({ items = [], hasPhone = false, testMode = false, blockedItems = [] } = {}) {
  // นับเฉพาะรายการที่กดซื้อได้จริง รายการค้างราคาเป็นศูนย์หรือ
  // ไม่มีรหัสยศห้ามทำให้แผงดูมีของขายทั้งที่เมนูกดแล้วไปต่อไม่ได้
  const count = Array.isArray(items)
    ? items.filter(item => item
      && (item.roleId === undefined || /^\d{15,22}$/.test(String(item.roleId || '')))
      && (item.price === undefined
        || (Number(item.price) > 0 && Number(item.price) <= 100000))).length
    : Math.max(0, Math.floor(Number(items) || 0));
  const blockedCount = Array.isArray(blockedItems) ? blockedItems.length : 0;
  if (count === 0 && blockedCount > 0) {
    // รายการตั้งไว้ครบแต่ขายไม่ได้จริงทุกใบ แผงต้องโชว์รายการเดิม
    // กับเหตุผล ไม่เขียนทับเป็นศูนย์รายการจนหลักฐานหาย
    return {
      empty: false,
      canBuy: false,
      blockedCount,
      descriptionTh: '',
      footerTh: 'รายการตั้งไว้ครบแล้วแต่ยังขายไม่ได้ ดูเหตุผลใต้ชื่อยศแต่ละใบ เจ้าของแก้แล้วเมนูเลือกยศกลับมาเอง ไม่ต้องตั้งรายการใหม่',
      disableTopup: true,
      disableSelect: true
    };
  }
  if (count === 0) {
    return {
      empty: true,
      canBuy: false,
      descriptionTh: 'ตอนนี้ยังไม่มียศเปิดขายในเซิร์ฟเวอร์นี้ครับ (0 รายการ) เลยยังเลือกยศหรือเติมเงินเพื่อซื้อยศไม่ได้\nแอดมินเพิ่มรายการยศและราคาเมื่อไร แผงนี้จะอัปเดตให้เลือกซื้อได้ทันที',
      footerTh: 'ยังไม่มียศเปิดขาย · ปุ่มเติมซองปิดไว้ก่อน จะได้ไม่เติมเงินค้างโดยยังซื้อยศไม่ได้',
      disableTopup: true,
      disableSelect: true
    };
  }
  if (!hasPhone && !testMode) {
    // เบอร์รับเงินใช้รับซองอั่งเปาอย่างเดียว ยอดเงินในเซิร์ฟที่มีอยู่แล้ว
    // ซื้อยศได้เลย เดิมเอาเบอร์ไปกั้นเมนูเลือกยศด้วย แผงเลยโชว์รายการครบ
    // แต่กดซื้อไม่ได้สักรายการ ปิดเฉพาะปุ่มเติมซองที่ต้องใช้เบอร์จริง
    return {
      empty: false,
      canBuy: true,
      descriptionTh: '',
      footerTh: 'เลือกยศซื้อด้วยยอดเงินในเซิร์ฟได้เลย โอนจากกระเป๋าเว็บเข้ามาก็ได้ · เติมซองรอเจ้าของตั้งเบอร์รับเงินก่อน',
      disableTopup: true,
      disableSelect: false
    };
  }
  return {
    empty: false,
    canBuy: true,
    descriptionTh: '',
    footerTh: '',
    disableTopup: false,
    disableSelect: false
  };
}

/**
 * แก้แผงร้านยศให้ตรงสถานะจริง รับได้ทั้ง ชุดข้อมูลที่ส่ง จาก discord.js builder
 * และ JSON ธรรมดา คืน JSON ธรรมดาที่ส่งเข้า Discord ได้เลย
 */
export function fixRoleShopPanelPayload(payload, stateInput = {}) {
  const state = roleShopPanelState(stateInput);
  const out = plainPayload(payload);
  if (!out || typeof out !== 'object') return out;
  // แผงที่ประกอบมามีรายการยศอยู่จริง แต่สถานะที่ส่งมาบอกว่าง
  // เป็นค่าค้างคนละชุด ห้ามลบรายการกับเมนูเลือกยศออกจากแผง
  // แผงเดิมคือหลักฐานสุดท้ายไว้กู้รายการตอนฐานกับสำเนาว่างหมด
  // ลบรายการเองจริงแผงที่ประกอบมาจะว่างอยู่แล้ว ทางนี้ไม่ขวาง
  if (state.empty) {
    const desc = String(out.embeds?.[0]?.description || '');
    const listsItems = /\*\*\d+\.\s*[^*]+\*\*[^\n]*<@&\d{15,22}>/.test(desc);
    const hasSelect = Array.isArray(out.components) && out.components.some(row =>
      Array.isArray(row?.components)
      && row.components.some(c => c?.custom_id === 'meovv_roleshop_pick'
        && Array.isArray(c.options) && c.options.length > 0));
    // รายการในข้อความอย่างเดียวหรือเมนูอย่างเดียวก็เป็นหลักฐาน
    // ชุดสุดท้ายเหมือนกัน อีกชิ้นหายไปเพราะโดนแก้ค้างมาก่อน
    // ห้ามแก้แผงเป็นว่างทับหลักฐานที่เหลืออยู่ชิ้นนั้น
    if (listsItems || hasSelect) return out;
  }
  if (Array.isArray(out.embeds) && out.embeds[0]) {
    const embed = { ...out.embeds[0] };
    if (state.descriptionTh) embed.description = state.descriptionTh;
    if (state.footerTh) embed.footer = { ...(embed.footer || {}), text: state.footerTh };
    out.embeds = [embed, ...out.embeds.slice(1)];
  }
  if (Array.isArray(out.components)) {
    out.components = out.components
      .map(row => {
        if (!row || !Array.isArray(row.components)) return row;
        const components = row.components
          .filter(c => !(state.disableSelect && c?.custom_id === 'meovv_roleshop_pick'))
          .map(c => (state.disableTopup && c?.custom_id === 'meovv_guild_topup'
            ? { ...c, disabled: true }
            : c));
        return { ...row, components };
      })
      .filter(row => !row || !Array.isArray(row.components) || row.components.length > 0);
  }
  return out;
}

export const MAIN_STOCK_SCOPE_TH = 'นี่คือสต็อกร้านหลักของ meovv ใช้ร่วมกันทุกเซิร์ฟเวอร์ ไม่ใช่สต็อกเฉพาะเซิร์ฟเวอร์นี้';

/** เติมขอบเขตสต็อกร้านหลักลงแผง /stock และแผงรายละเอียดสินค้า */
export function fixStockPanelPayload(payload, { guildName = '' } = {}) {
  const out = plainPayload(payload);
  if (!out || typeof out !== 'object' || !Array.isArray(out.embeds) || !out.embeds[0]) return out;
  const embed = { ...out.embeds[0] };
  const scopeLine = guildName
    ? `${MAIN_STOCK_SCOPE_TH} (กดดูจากเซิร์ฟเวอร์ ${safeText(guildName, 60)})`
    : MAIN_STOCK_SCOPE_TH;
  if (!String(embed.description || '').includes('สต็อกร้านหลักของ meovv')) {
    embed.description = `${scopeLine}\n\n${String(embed.description || '').trim()}`.trim().slice(0, 4000);
  }
  const footerText = String(embed.footer?.text || '');
  if (!footerText.includes('ร้านหลัก')) {
    embed.footer = { ...(embed.footer || {}), text: `สต็อกร้านหลักของ meovv · ${footerText}`.trim().slice(0, 200) };
  }
  out.embeds = [embed, ...out.embeds.slice(1)];
  return out;
}

const RAW_USER_MENTION_RE = /<@!?(\d{15,22})>/g;

/** รหัสผู้ใช้ที่ถูกแท็กดิบในข้อความ ใช้ชั้นบอทไปหาชื่อจริงมาแทน */
export function rawMentionUserIds(text = '') {
  return [...new Set([...String(text || '').matchAll(RAW_USER_MENTION_RE)].map(m => m[1]))];
}

/**
 * แทนแท็กดิบ <@ตัวเลข> ด้วยชื่อผู้ใช้ที่อ่านออก ใช้ในหัวข้อการ์ดและข้อความ
 * ฝัง (embed) ที่ Discord ไม่แสดงชื่อให้ ชื่อไม่รู้จริง ๆ ใช้คำว่า สมาชิก
 * แทนตัวเลขยาว ๆ ส่วนข้อความธรรมดาที่ตั้งใจแท็กเรียกคน ชั้นบอทเก็บแท็กไว้
 * พร้อม allowedMentions ให้ Discord แสดงชื่อและแจ้งเตือนได้
 */
export function replaceRawUserMentions(text = '', nameById = {}) {
  return String(text || '').replace(RAW_USER_MENTION_RE, (whole, id) => {
    const name = safeText(nameById?.[id] || '', 60).replace(/^@+/, '');
    return name ? `@${name}` : '@สมาชิก';
  });
}

export function fixMentionPayload(payload, nameById = {}) {
  if (!payload || typeof payload !== 'object') return payload;
  const out = plainPayload({ ...payload });
  const fixEmbed = embed => {
    if (!embed || typeof embed !== 'object') return embed;
    const next = { ...embed };
    for (const field of ['title', 'description']) {
      if (typeof next[field] === 'string') next[field] = replaceRawUserMentions(next[field], nameById);
    }
    if (next.author?.name) next.author = { ...next.author, name: replaceRawUserMentions(next.author.name, nameById) };
    if (next.footer?.text) next.footer = { ...next.footer, text: replaceRawUserMentions(next.footer.text, nameById) };
    if (Array.isArray(next.fields)) {
      next.fields = next.fields.map(f => ({
        ...f,
        name: replaceRawUserMentions(f?.name || '', nameById),
        value: replaceRawUserMentions(f?.value || '', nameById)
      }));
    }
    return next;
  };
  if (Array.isArray(out.embeds)) out.embeds = out.embeds.map(fixEmbed);
  // แผงปุ่มแบบใหม่เก็บข้อความใน components ไม่ใช่ embeds แท็กดิบใน
  // TextDisplay ป้ายปุ่ม และเมนูต้องแปลงเป็นชื่อเหมือนกันทุกชั้น
  const fixNode = node => {
    if (Array.isArray(node)) return node.map(fixNode);
    if (!node || typeof node !== 'object') return node;
    const next = { ...node };
    for (const field of ['content', 'label', 'placeholder', 'description']) {
      if (typeof next[field] === 'string') next[field] = replaceRawUserMentions(next[field], nameById);
    }
    if (Array.isArray(next.components)) next.components = next.components.map(fixNode);
    if (next.accessory) next.accessory = fixNode(next.accessory);
    if (Array.isArray(next.options)) next.options = next.options.map(fixNode);
    if (Array.isArray(next.items)) next.items = next.items.map(fixNode);
    return next;
  };
  if (Array.isArray(out.components)) out.components = out.components.map(fixNode);
  // ข้อความธรรมดาเก็บแท็กไว้เรียกคน แต่ต้องอนุญาตให้ Discord แสดงชื่อ
  // ถ้าเดิมสั่งปิดการแท็กไว้ทั้งหมด (parse: []) ให้เคารพเดิมและแทนด้วยชื่อ
  const contentIds = rawMentionUserIds(out.content || '');
  if (contentIds.length) {
    const allowed = out.allowedMentions;
    if (allowed && Array.isArray(allowed.parse) && allowed.parse.length === 0 && !allowed.users?.length) {
      out.content = replaceRawUserMentions(out.content, nameById);
    } else if (!allowed) {
      out.allowedMentions = { users: contentIds };
    } else if (Array.isArray(allowed.users)) {
      out.allowedMentions = { ...allowed, users: [...new Set([...allowed.users, ...contentIds])] };
    }
  }
  return out;
}
