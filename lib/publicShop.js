// publicShop.js — หน้าร้านสาธารณะ /shop/:slug + โปรไฟล์ร้าน + affiliate พื้นฐาน

import { isValidAffiliateCode, normalizeAffiliateCode } from './affiliate.js';
import { maskCustomerLabel, sanitizePublicText } from './socialProof.js';
import { isSimulatedOrder } from './simulatedOrder.js';

const DISCORD_ID_RE = /^\d{15,22}$/;
// slug: อังกฤษตัวเล็ก ตัวเลข ไทย และขีดกลางคั่นกลางเท่านั้น
const SLUG_RE = /^[a-z0-9\u0E00-\u0E7F]+(?:-[a-z0-9\u0E00-\u0E7F]+)*$/u;
const RESERVED_SLUGS = new Set([
  'admin', 'api', 'shop', 'shops', 'store', 'login', 'logout', 'register',
  'meovvverse', 'meovv', 'support', 'help', 'dashboard', 'settings',
  'checkout', 'cart', 'orders', 'order', 'account', 'bot', 'discord',
  'แอดมิน', 'ร้านค้า', 'เข้าสู่ระบบ'
]);

function shopError(code, messageTh) {
  const err = new Error(messageTh);
  err.code = code;
  return err;
}

function money(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(Math.max(0, n) * 100) / 100 : 0;
}

function toMs(now) {
  if (now instanceof Date) return now.getTime();
  if (typeof now === 'number' && Number.isFinite(now)) return now;
  const parsed = Date.parse(String(now || ''));
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

/** แปลงข้อความอิสระให้เป็น slug ที่ใช้ได้ (สำหรับเสนอชื่อตอนสมัคร) — ไม่การันตีว่าไม่ซ้ำ */
export function normalizeSlug(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9\u0E00-\u0E7F-]/gu, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

/**
 * ตรวจ slug ร้าน: ไทย/อังกฤษได้ ยาว 3–40 ตัวอักษร ขีดกลางคั่นกลางเท่านั้น
 * คืน { ok, slug, code, reasonTh } — slug เป็นตัวเล็กเสมอ
 */
export function validateSlug(raw) {
  const slug = String(raw || '').trim().toLowerCase();
  const fail = (code, reasonTh) => ({ ok: false, slug, code, reasonTh });
  const length = Array.from(slug).length;
  if (length < 3) return fail('slug_too_short', 'ลิงก์ร้านต้องมีอย่างน้อย 3 ตัวอักษร');
  if (length > 40) return fail('slug_too_long', 'ลิงก์ร้านยาวได้สูงสุด 40 ตัวอักษร');
  if (!SLUG_RE.test(slug)) {
    return fail(
      'slug_invalid_chars',
      'ลิงก์ร้านใช้ได้เฉพาะตัวอักษรไทย/อังกฤษ ตัวเลข และขีดกลางคั่นกลาง (ห้ามเว้นวรรคหรือสัญลักษณ์อื่น)'
    );
  }
  if (/^\d+$/.test(slug)) return fail('slug_numeric', 'ลิงก์ร้านเป็นตัวเลขล้วนไม่ได้ ใส่ตัวอักษรด้วยนะครับ');
  if (RESERVED_SLUGS.has(slug)) return fail('slug_reserved', 'ลิงก์ร้านนี้เป็นคำสงวนของระบบ เลือกชื่ออื่นได้เลย');
  return { ok: true, slug, code: 'ok', reasonTh: '' };
}

export function shopSharePath(slug) {
  const check = validateSlug(slug);
  return check.ok ? `/shop/${encodeURIComponent(check.slug)}` : '';
}

function safeHttpsUrl(raw, maxLen = 500) {
  const value = String(raw || '').trim().slice(0, maxLen);
  if (!value) return '';
  if (/^\/(?!\/)[^\s]*$/.test(value)) return value; // path ภายในเว็บ
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.toString();
    if (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)) return url.toString();
  } catch {}
  return '';
}

function sanitizeProfileInput(input = {}) {
  const check = validateSlug(input.slug);
  if (!check.ok) throw shopError(check.code, check.reasonTh);
  const displayName = sanitizePublicText(input.displayName, 80);
  if (displayName.length < 2) throw shopError('name_too_short', 'ชื่อร้านต้องมีอย่างน้อย 2 ตัวอักษร');
  const ownerDiscordId = String(input.ownerDiscordId || '').trim();
  if (ownerDiscordId && !DISCORD_ID_RE.test(ownerDiscordId)) {
    throw shopError('invalid_owner', 'Discord ID ของเจ้าของร้านไม่ถูกต้อง');
  }
  const guildId = String(input.guildId || '').trim();
  if (guildId && !DISCORD_ID_RE.test(guildId)) throw shopError('invalid_guild', 'รหัสเซิร์ฟเวอร์ ไม่ถูกต้อง');
  const accentColor = /^#[0-9a-fA-F]{6}$/.test(String(input.accentColor || '').trim())
    ? String(input.accentColor).trim().toLowerCase()
    : '#e12d84';
  const affiliateRatePercent = Math.min(30, Math.max(0, Number(input.affiliateRatePercent) || 0));
  return {
    slug: check.slug,
    ownerDiscordId,
    guildId,
    displayName,
    tagline: sanitizePublicText(input.tagline, 140),
    description: sanitizePublicText(input.description, 600),
    avatarUrl: safeHttpsUrl(input.avatarUrl),
    bannerUrl: safeHttpsUrl(input.bannerUrl),
    accentColor,
    isPublic: input.isPublic !== false,
    publicCouponCode: String(input.publicCouponCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24),
    affiliateEnabled: input.affiliateEnabled === true,
    affiliateRatePercent: Math.round(affiliateRatePercent * 100) / 100
  };
}

function mapProfileRow(row) {
  if (!row) return null;
  return {
    slug: String(row.slug),
    ownerDiscordId: String(row.owner_discord_id || ''),
    guildId: String(row.guild_id || ''),
    displayName: String(row.display_name),
    tagline: String(row.tagline || ''),
    description: String(row.description || ''),
    avatarUrl: String(row.avatar_url || ''),
    bannerUrl: String(row.banner_url || ''),
    accentColor: String(row.accent_color || '#e12d84'),
    isPublic: Number(row.is_public) === 1,
    publicCouponCode: String(row.public_coupon_code || ''),
    affiliateEnabled: Number(row.affiliate_enabled) === 1,
    affiliateRatePercent: Number(row.affiliate_rate_percent || 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

/**
 * โปรไฟล์ร้านสาธารณะในตาราง shop_profiles (slug ไม่ซ้ำทั้งระบบ)
 * parent สร้างครั้งเดียวด้วย db เดิมของแอป (node:sqlite จาก lib/db.js)
 */
export function createPublicShop(db) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createPublicShop ต้องได้รับ db (node:sqlite)');
  db.exec(`
    CREATE TABLE IF NOT EXISTS shop_profiles (
      slug TEXT PRIMARY KEY,
      owner_discord_id TEXT NOT NULL DEFAULT '',
      guild_id TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL,
      tagline TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      banner_url TEXT NOT NULL DEFAULT '',
      accent_color TEXT NOT NULL DEFAULT '#e12d84',
      is_public INTEGER NOT NULL DEFAULT 1,
      public_coupon_code TEXT NOT NULL DEFAULT '',
      affiliate_enabled INTEGER NOT NULL DEFAULT 0,
      affiliate_rate_percent REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_shop_profiles_owner ON shop_profiles(owner_discord_id);
    CREATE INDEX IF NOT EXISTS idx_shop_profiles_public ON shop_profiles(is_public, updated_at);
  `);

  function getProfile(rawSlug) {
    const slug = String(rawSlug || '').trim().toLowerCase();
    if (!slug) return null;
    return mapProfileRow(db.prepare('SELECT * FROM shop_profiles WHERE slug = ?').get(slug));
  }

  function getByOwner(ownerDiscordId) {
    const uid = String(ownerDiscordId || '').trim();
    if (!DISCORD_ID_RE.test(uid)) return null;
    return mapProfileRow(
      db.prepare('SELECT * FROM shop_profiles WHERE owner_discord_id = ? ORDER BY created_at ASC LIMIT 1').get(uid)
    );
  }

  function isSlugAvailable(rawSlug, ownerDiscordId = '') {
    const check = validateSlug(rawSlug);
    if (!check.ok) return { available: false, code: check.code, reasonTh: check.reasonTh };
    const existing = getProfile(check.slug);
    if (!existing) return { available: true, code: 'ok', reasonTh: '' };
    if (ownerDiscordId && existing.ownerDiscordId === String(ownerDiscordId).trim()) {
      return { available: true, code: 'own_slug', reasonTh: 'ลิงก์นี้เป็นของร้านคุณอยู่แล้ว' };
    }
    return { available: false, code: 'slug_taken', reasonTh: 'ลิงก์ร้านนี้มีคนใช้แล้ว ลองเติมคำต่อท้ายดูนะครับ' };
  }

  /**
   * สร้าง/แก้โปรไฟล์ร้าน — slug ซ้ำกับเจ้าของคนอื่นไม่ได้เด็ดขาด
   * input: { slug, ownerDiscordId, guildId, displayName, tagline, description,
   *          avatarUrl, bannerUrl, accentColor, isPublic, publicCouponCode,
   *          affiliateEnabled, affiliateRatePercent }
   */
  function upsertProfile(input = {}, { nowMs = Date.now() } = {}) {
    const clean = sanitizeProfileInput(input);
    const nowIso = new Date(nowMs).toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      const existing = getProfile(clean.slug);
      if (existing && existing.ownerDiscordId !== clean.ownerDiscordId) {
        throw shopError('slug_taken', 'ลิงก์ร้านนี้มีคนใช้แล้ว ลองเติมคำต่อท้ายดูนะครับ');
      }
      if (existing) {
        db.prepare(
          `UPDATE shop_profiles SET guild_id = ?, display_name = ?, tagline = ?, description = ?,
             avatar_url = ?, banner_url = ?, accent_color = ?, is_public = ?,
             public_coupon_code = ?, affiliate_enabled = ?, affiliate_rate_percent = ?, updated_at = ?
           WHERE slug = ?`
        ).run(
          clean.guildId, clean.displayName, clean.tagline, clean.description,
          clean.avatarUrl, clean.bannerUrl, clean.accentColor, clean.isPublic ? 1 : 0,
          clean.publicCouponCode, clean.affiliateEnabled ? 1 : 0, clean.affiliateRatePercent,
          nowIso, clean.slug
        );
      } else {
        db.prepare(
          `INSERT INTO shop_profiles
             (slug, owner_discord_id, guild_id, display_name, tagline, description, avatar_url,
              banner_url, accent_color, is_public, public_coupon_code, affiliate_enabled,
              affiliate_rate_percent, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          clean.slug, clean.ownerDiscordId, clean.guildId, clean.displayName, clean.tagline,
          clean.description, clean.avatarUrl, clean.bannerUrl, clean.accentColor,
          clean.isPublic ? 1 : 0, clean.publicCouponCode, clean.affiliateEnabled ? 1 : 0,
          clean.affiliateRatePercent, nowIso, nowIso
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }
    return getProfile(clean.slug);
  }

  function listProfiles({ limit = 24, offset = 0, publicOnly = true } = {}) {
    const safeLimit = Math.min(100, Math.max(1, Math.floor(Number(limit) || 24)));
    const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
    const rows = publicOnly
      ? db.prepare('SELECT * FROM shop_profiles WHERE is_public = 1 ORDER BY updated_at DESC LIMIT ? OFFSET ?')
          .all(safeLimit, safeOffset)
      : db.prepare('SELECT * FROM shop_profiles ORDER BY updated_at DESC LIMIT ? OFFSET ?').all(safeLimit, safeOffset);
    return rows.map(mapProfileRow);
  }

  function countPublicProfiles() {
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM shop_profiles WHERE is_public = 1').get();
    return Number(row?.cnt || 0);
  }

  return { upsertProfile, getProfile, getByOwner, isSlugAvailable, listProfiles, countPublicProfiles };
}

// ---------- เบอร์รับเงินบนหน้าร้านสาธารณะ ----------
// หน้าร้านสาธารณะ (/s/<guildId> และ /shop/<slug>) ต้องไม่เห็นเบอร์เต็มเลย
// ไม่ว่าผู้ชมจะเป็นเจ้าของร้านหรือแอดมินก็ตาม ปิดบางส่วนเสมอ
// และถ้าเซิร์ฟเวอร์ยังไม่ได้ตั้งเบอร์เฉพาะของตัวเอง ต้องบอกตรง ๆ ว่ายังไม่ได้ตั้ง
// ห้ามหยิบเบอร์ร้านหลักมาโชว์แทนจนสถานะขัดกันเอง

/** ปิดเบอร์รับเงินสำหรับหน้าสาธารณะ: โชว์ 3 ตัวแรก + 4 ตัวท้ายเท่านั้น */
export function maskPublicWalletPhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length <= 7) return `${digits.slice(0, 2)}${'•'.repeat(Math.max(2, digits.length - 4))}${digits.slice(-2)}`;
  return `${digits.slice(0, 3)}${'•'.repeat(digits.length - 7)}${digits.slice(-4)}`;
}

/**
 * สถานะเบอร์รับเงินของร้านประจำเซิร์ฟเวอร์สำหรับหน้าสาธารณะ
 * รับเฉพาะเบอร์ที่เซิร์ฟเวอร์ตั้งไว้เอง ไม่มีพารามิเตอร์เบอร์ร้านหลักให้หยิบมาแทน
 * คืน { configured, walletPhoneMasked, labelTh, noteTh } ไม่มีเบอร์เต็มในผลลัพธ์
 */
export function publicGuildWalletInfo(guildWalletPhone) {
  const masked = maskPublicWalletPhone(guildWalletPhone);
  if (!masked) {
    return {
      configured: false,
      walletPhoneMasked: '',
      labelTh: 'เซิร์ฟเวอร์นี้ยังไม่ได้ตั้งเบอร์รับเงินเฉพาะเซิร์ฟเวอร์',
      noteTh: 'แอดมินเซิร์ฟเวอร์ตั้งเบอร์รับเงินได้ที่หน้าตั้งค่าบอทเซิร์ฟ แล้วหน้าร้านนี้จะแสดงเบอร์แบบปิดบางส่วนให้เอง'
    };
  }
  return {
    configured: true,
    walletPhoneMasked: masked,
    labelTh: `เบอร์รับเงินของเซิร์ฟเวอร์นี้ ${masked} (ปิดบางส่วนไว้)`,
    noteTh: 'เบอร์เต็มไม่แสดงบนหน้าเว็บ จ่ายผ่าน QR ในหน้าจ่ายเงินหลังสร้างออเดอร์เท่านั้น'
  };
}

// ---------- หัวข้อแคชไฟล์เว็บหลังเผยแพร่รุ่นใหม่ ----------
// หน้าแรกต้องตรวจรุ่นใหม่ทุกครั้ง ไม่งั้นเบราว์เซอร์ถือหน้าเก่าที่ชี้ไปไฟล์
// ชิ้นย่อย (chunk) ชื่อเดิมซึ่งถูกลบไปแล้ว ตะกร้า/หน้าชำระเงินจะเปิดไม่ขึ้น
// ไฟล์ใต้ /assets/ มีรหัสเนื้อหาในชื่อ เปลี่ยนเนื้อหาเมื่อไหร่ชื่อเปลี่ยน
// จึงเก็บยาวได้ ส่วนไฟล์ชื่อคงที่อื่นเก็บสั้นพอให้รุ่นใหม่ตามทัน
export function staticCacheControlForPath(pathname) {
  const clean = String(pathname || '').replace(/\\/g, '/');
  if (clean === '/' || clean.endsWith('/index.html') || clean.endsWith('.html')) {
    return 'no-cache';
  }
  if (clean.includes('/assets/') || clean.startsWith('assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  return 'public, max-age=3600';
}

// ---------- หน้าร้านสาธารณะ (pure) ----------

function isPaidOrder(order) {
  if (!order || order.refundedAt) return false;
  // ออเดอร์จำลองไม่นับเป็นยอดขาย/ขายดีบนหน้าร้านสาธารณะ
  if (isSimulatedOrder(order)) return false;
  const status = String(order.status || '').trim().toLowerCase();
  return status === 'paid' || status === 'delivered';
}

function stockLeftOf(product) {
  if (product.unlimited) return null; // ไม่จำกัด ไม่แต่งตัวเลขสต็อก
  if (Number.isFinite(Number(product.availableCount))) return Math.max(0, Math.floor(Number(product.availableCount)));
  if (Array.isArray(product.items)) return product.items.length; // นับอย่างเดียว ไม่ส่งคีย์ออกไป
  if (Number.isFinite(Number(product.stock))) return Math.max(0, Math.floor(Number(product.stock)));
  return 0;
}

function toPublicProduct(product) {
  const stockLeft = stockLeftOf(product);
  const dropEndsAtRaw = product.dropEndsAt || product.flashSaleEndsAt || '';
  const dropEndsAtMs = Date.parse(String(dropEndsAtRaw || ''));
  return {
    id: String(product.id || ''),
    title: sanitizePublicText(product.title, 120) || 'สินค้าในร้าน',
    category: sanitizePublicText(product.category, 40),
    priceThb: money(product.price ?? product.effectivePrice),
    originalPriceThb: money(product.originalPrice ?? product.price ?? product.effectivePrice),
    badge: sanitizePublicText(product.badge, 40),
    description: sanitizePublicText(product.description, 300),
    image: safeHttpsUrl(product.image),
    unlimited: Boolean(product.unlimited),
    stockLeft,
    inStock: Boolean(product.unlimited) || stockLeft > 0,
    dropEndsAt: Number.isNaN(dropEndsAtMs) ? null : new Date(dropEndsAtMs).toISOString()
  };
}

function toPublicReview(review) {
  const rating = Number(review.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return null;
  if (review.status && String(review.status).toLowerCase() !== 'visible') return null;
  return {
    productId: String(review.productId || review.product_id || '').trim().slice(0, 80),
    authorLabel:
      sanitizePublicText(review.authorLabel, 40) ||
      maskCustomerLabel({ displayName: review.authorName || review.author_name || '' }),
    productTitle: sanitizePublicText(review.productTitle || review.product_title, 80),
    rating,
    comment: sanitizePublicText(review.comment, 400),
    verifiedPurchase: true,
    createdAt: String(review.createdAt || review.created_at || '')
  };
}

function toPublicCoupon(coupon, nowMs) {
  // เปิดเผยเฉพาะคูปองที่เจ้าของตั้งใจให้สาธารณะเห็นเท่านั้น
  if (!coupon || !(coupon.public === true || coupon.isPublic === true)) return null;
  if (coupon.active === false) return null;
  const code = String(coupon.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
  if (code.length < 3) return null;
  const expiresAtMs = coupon.expiresAt ? Date.parse(String(coupon.expiresAt)) : NaN;
  if (!Number.isNaN(expiresAtMs) && expiresAtMs <= nowMs) return null;
  const maxUses = Number(coupon.maxUses);
  const usedCount = (Number(coupon.usedCount) || 0) + (Number(coupon.reservedCount) || 0);
  if (Number.isFinite(maxUses) && maxUses > 0 && usedCount >= maxUses) return null;
  const discountType = coupon.discountType === 'fixed' ? 'fixed' : 'percent';
  const discountValue = money(coupon.discountValue);
  if (discountValue <= 0) return null;
  return {
    code,
    discountType,
    discountValue,
    labelTh: discountType === 'fixed' ? `ลด ฿${discountValue}` : `ลด ${discountValue}%`,
    minSpendThb: money(coupon.minSpend),
    expiresAt: Number.isNaN(expiresAtMs) ? null : new Date(expiresAtMs).toISOString(),
    // ไม่เปิดจำนวนสิทธิ์คงเหลือเป๊ะ ๆ (ข้อมูลภายในร้าน) บอกแค่ว่ายังใช้ได้
    available: true
  };
}


// ชื่อหมวดที่ลูกค้าอ่านรู้เรื่อง หมวดที่ร้านตั้งเองใช้ชื่อเดิมตามที่กรอก
const CATEGORY_LABELS_TH = {
  digital: 'สินค้าดิจิทัล',
  service: 'บริการ',
  ai: 'AI และเครดิต',
  vip: 'ยศและสิทธิ์พิเศษ',
  decos: 'ของตกแต่ง',
  stock: 'สินค้าในร้าน',
  other: 'อื่น ๆ'
};

export function categoryLabelTh(category) {
  const key = String(category || '').trim().toLowerCase() || 'other';
  return CATEGORY_LABELS_TH[key] || sanitizePublicText(category, 40) || CATEGORY_LABELS_TH.other;
}

/**
 * จัดกลุ่มสินค้าสาธารณะตามหมวด เรียงตามหมวดที่เจอก่อนในแคตตาล็อก
 * คืน [{ category, labelTh, count, inStockCount, products }]
 */
export function groupProductsByCategory(products) {
  const groups = new Map();
  for (const product of Array.isArray(products) ? products : []) {
    if (!product || typeof product !== 'object') continue;
    const category = String(product.category || '').trim().toLowerCase() || 'other';
    if (!groups.has(category)) {
      groups.set(category, { category, labelTh: categoryLabelTh(category), count: 0, inStockCount: 0, products: [] });
    }
    const group = groups.get(category);
    group.products.push(product);
    group.count += 1;
    if (product.inStock) group.inStockCount += 1;
  }
  return [...groups.values()];
}

/**
 * สร้างข้อมูลหน้าร้านสาธารณะจากข้อมูลจริง (pure)
 * input: { profile, products, reviews, orders, coupons, baseUrl, now }
 * - profile ว่าง/ไม่ public -> คืน null (parent ตอบ 404)
 * - ขายดีนับจากออเดอร์ paid/delivered ไม่คืนเงินเท่านั้น
 * - live drop = dropEndsAt/flashSaleEndsAt ในอนาคต + ยังมีสต็อก
 * - รีวิวเฉลี่ยจากรีวิวจริง ไม่มีรีวิว = null
 */
export function buildPublicShopPage({ profile, products = [], reviews = [], orders = [], coupons = [], baseUrl = '', now } = {}) {
  if (!profile || profile.isPublic === false) return null;
  const slugCheck = validateSlug(profile.slug);
  if (!slugCheck.ok) return null;
  const nowMs = toMs(now);
  const sharePath = shopSharePath(slugCheck.slug);
  const safeBase = safeHttpsUrl(baseUrl).replace(/\/$/, '');

  const publicProducts = (Array.isArray(products) ? products : [])
    .filter(p => p && String(p.id || '').trim())
    .map(toPublicProduct);
  const productById = new Map(publicProducts.map(p => [p.id, p]));

  // ขายดี: นับจำนวนออเดอร์จ่ายจริงต่อสินค้า (รองรับออเดอร์หลายชิ้น items[])
  const soldCounts = new Map();
  for (const order of Array.isArray(orders) ? orders : []) {
    if (!isPaidOrder(order)) continue;
    const ids = Array.isArray(order.items) && order.items.length
      ? order.items.map(item => String(item?.productId || '')).filter(Boolean)
      : [String(order.productId || '')].filter(Boolean);
    for (const id of new Set(ids)) soldCounts.set(id, (soldCounts.get(id) || 0) + 1);
  }
  const bestSellers = [...soldCounts.entries()]
    .filter(([id]) => productById.has(id))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([id, soldCount]) => ({ ...productById.get(id), soldCount }));

  const liveDrops = publicProducts
    .filter(p => p.dropEndsAt && Date.parse(p.dropEndsAt) > nowMs && p.inStock)
    .sort((a, b) => Date.parse(a.dropEndsAt) - Date.parse(b.dropEndsAt))
    .map(p => ({ ...p, msLeft: Date.parse(p.dropEndsAt) - nowMs }));

  const publicReviews = (Array.isArray(reviews) ? reviews : []).map(toPublicReview).filter(Boolean);
  const reviewCount = publicReviews.length;
  const averageRating = reviewCount
    ? Math.round((publicReviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount) * 10) / 10
    : null;
  const recentReviews = [...publicReviews]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 12);

  // สรุปรีวิวแยกตามสินค้า (เฉพาะรีวิวที่ผูก productId ไว้) ไม่มีรีวิว = null ไม่แต่งคะแนน
  const ratingsByProduct = new Map();
  for (const review of publicReviews) {
    if (!review.productId) continue;
    if (!ratingsByProduct.has(review.productId)) ratingsByProduct.set(review.productId, []);
    ratingsByProduct.get(review.productId).push(review.rating);
  }
  for (const product of publicProducts) {
    const ratings = ratingsByProduct.get(product.id) || [];
    product.reviewSummary = ratings.length
      ? {
          totalReviews: ratings.length,
          averageRating: Math.round((ratings.reduce((sum, r) => sum + r, 0) / ratings.length) * 10) / 10,
          labelTh: `⭐ ${Math.round((ratings.reduce((sum, r) => sum + r, 0) / ratings.length) * 10) / 10} จาก ${ratings.length} รีวิว`
        }
      : { totalReviews: 0, averageRating: null, labelTh: 'ยังไม่มีรีวิวจากผู้ซื้อจริง' };
  }

  for (const copy of [...bestSellers, ...liveDrops]) {
    copy.reviewSummary = productById.get(copy.id)?.reviewSummary || null;
  }

  const publicCoupons = (Array.isArray(coupons) ? coupons : [])
    .map(c => toPublicCoupon(c, nowMs))
    .filter(Boolean);
  // โค้ดต้อนรับที่เจ้าของร้านใส่ในโปรไฟล์เอง = ตั้งใจเปิดเผย แต่ไม่แต่งมูลค่าส่วนลด
  const profileCouponCode = String(profile.publicCouponCode || '').trim().toUpperCase();
  if (profileCouponCode.length >= 3 && !publicCoupons.some(c => c.code === profileCouponCode)) {
    publicCoupons.push({
      code: profileCouponCode,
      discountType: null,
      discountValue: null,
      labelTh: 'ใส่โค้ดนี้ตอนสั่งซื้อเพื่อดูส่วนลด',
      minSpendThb: 0,
      expiresAt: null,
      available: true
    });
  }

  return {
    profile: {
      slug: slugCheck.slug,
      displayName: sanitizePublicText(profile.displayName, 80),
      tagline: sanitizePublicText(profile.tagline, 140),
      description: sanitizePublicText(profile.description, 600),
      avatarUrl: safeHttpsUrl(profile.avatarUrl),
      bannerUrl: safeHttpsUrl(profile.bannerUrl),
      accentColor: /^#[0-9a-fA-F]{6}$/.test(String(profile.accentColor || '')) ? profile.accentColor : '#e12d84'
      // ไม่มี ownerDiscordId / guildId ในข้อมูลสาธารณะ
    },
    sharePath,
    shareUrl: safeBase ? `${safeBase}${sharePath}` : sharePath,
    products: publicProducts,
    categories: groupProductsByCategory(publicProducts),
    bestSellers,
    liveDrops,
    reviews: {
      averageRating,
      reviewCount,
      recent: recentReviews,
      noteTh: reviewCount ? 'คะแนนเฉลี่ยจากรีวิวผู้ซื้อจริงทั้งหมด' : 'ยังไม่มีรีวิวจากผู้ซื้อจริง'
    },
    publicCoupons,
    affiliate: {
      enabled: profile.affiliateEnabled === true,
      ratePercent: profile.affiliateEnabled === true ? money(profile.affiliateRatePercent) : 0,
      noteTh:
        profile.affiliateEnabled === true
          ? 'แชร์ลิงก์ร้านพร้อมรหัสตัวแทนของคุณ รับเครดิตกระเป๋าเว็บเมื่อเพื่อนซื้อจริง (ซื้อเองไม่นับ)'
          : ''
    },
    generatedAt: new Date(nowMs).toISOString()
  };
}

// ---------- Affiliate พื้นฐานของหน้าร้าน ----------

/** ลิงก์แชร์ร้านพร้อมรหัสตัวแทน: /shop/:slug?ref=CODE (baseUrl https เท่านั้น) */
export function buildAffiliateShopLink({ slug, refCode, baseUrl = '' } = {}) {
  const path = shopSharePath(slug);
  const code = normalizeAffiliateCode(refCode);
  if (!path || !isValidAffiliateCode(code)) return '';
  const safeBase = safeHttpsUrl(baseUrl).replace(/\/$/, '');
  if (baseUrl && !safeBase) return '';
  return `${safeBase}${path}?ref=${encodeURIComponent(code)}`;
}

/** ดึงรหัสตัวแทนจาก URL/ query string อย่างปลอดภัย คืน '' ถ้าไม่มี/ไม่ถูกต้อง */
export function parseAffiliateRef(urlOrQuery) {
  const raw = String(urlOrQuery || '');
  let ref = '';
  try {
    ref = new URL(raw, 'https://meovvverse.invalid').searchParams.get('ref') || '';
  } catch {
    const match = raw.match(/[?&]ref=([^&#]+)/);
    ref = match ? decodeURIComponent(match[1]) : '';
  }
  const code = normalizeAffiliateCode(ref);
  return isValidAffiliateCode(code) ? code : '';
}

/**
 * ตรวจว่าออเดอร์นี้คิดค่าคอมฯ ตัวแทนได้ไหม (ชั้นพื้นฐานของหน้าร้าน)
 * กันซื้อตัวเอง: ผู้ซื้อ = ตัวแทน หรือผู้ซื้อ = เจ้าของร้าน -> ไม่นับ
 * เพดาน/โฮลด์/การจ่ายจริงใช้ lib/affiliate.js เดิมต่อจากนี้
 */
export function validateAffiliatePurchase({
  refCode,
  buyerDiscordId = '',
  affiliateDiscordId = '',
  shopOwnerDiscordId = '',
  affiliateEnabled = true
} = {}) {
  const deny = (code, reasonTh) => ({ eligible: false, code, reasonTh, refCode: normalizeAffiliateCode(refCode) });
  if (!affiliateEnabled) return deny('affiliate_disabled', 'ร้านนี้ยังไม่เปิดระบบตัวแทน');
  const code = normalizeAffiliateCode(refCode);
  if (!isValidAffiliateCode(code)) return deny('invalid_ref', 'รหัสตัวแทนไม่ถูกต้อง');
  const buyer = String(buyerDiscordId || '').trim();
  const affiliate = String(affiliateDiscordId || '').trim();
  const owner = String(shopOwnerDiscordId || '').trim();
  if (!DISCORD_ID_RE.test(buyer)) return deny('missing_buyer', 'ต้องล็อกอิน Discord ก่อนถึงจะคิดค่าคอมฯ ตัวแทนได้');
  if (!DISCORD_ID_RE.test(affiliate)) return deny('unknown_affiliate', 'ไม่พบเจ้าของรหัสตัวแทนนี้');
  if (buyer === affiliate) return deny('self_purchase', 'ซื้อผ่านลิงก์ของตัวเองไม่นับค่าคอมฯ ครับ');
  if (owner && buyer === owner) return deny('owner_purchase', 'เจ้าของร้านซื้อร้านตัวเองไม่นับค่าคอมฯ ครับ');
  if (owner && affiliate === owner) return deny('owner_affiliate', 'เจ้าของร้านเป็นตัวแทนร้านตัวเองไม่ได้');
  return { eligible: true, code: 'ok', reasonTh: '', refCode: code };
}
