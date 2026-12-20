// seaSku.js — ขยาย SEA: หลายภาษา/หลายสกุลเงิน + SKU เตรียมเสียบ
// Discord Premium Apps เมื่อไทยเปิด (เฟส 5 ส่วน D)
//
// หลักการ:
// - สิทธิ์ (entitlement) ใช้ของเดิมจาก lib/plans.js ทั้งหมด ไม่สร้างแพ็กคู่ขนาน
//   SKU เป็นแค่ "ป้ายชื่อสินค้า" ชี้กลับ productId/entitlement เดิม
// - ราคาฐานคือบาทจาก plans ราคาสกุลอื่นเป็นราคาแสดงผลโดยประมาณเท่านั้น
//   คำนวณจากอัตราแลกเปลี่ยนที่ผู้เรียกส่งมาพร้อมแหล่ง/เวลา ไม่ hardcode
//   อัตราเอง และยอดเก็บจริงต้องยืนยันที่ช่องทางชำระเงินเสมอ
// - ตรวจภูมิภาคแบบไม่มุด: ประเทศที่แจ้ง ประเทศบัตร/ชำระเงิน และประเทศ IP
//   ต้องสอดคล้องกัน ไม่ตรง = หยุดให้ตรวจ ไม่แนะนำ VPN/เปลี่ยนภูมิภาค
//   เพื่อเลี่ยงข้อจำกัด Premium Apps หรือราคา
// - Premium Apps ยังไม่เปิดไทย: โหมดขายคือร้านเดิม (direct_checkout)
//   เมื่อ Discord เปิดประเทศนั้นจริง ค่อยใส่รหัสประเทศใน
//   PREMIUM_APPS_COUNTRIES (env) แล้ว SKU เดิมเสียบได้ทันที
// - โมดูลนี้ไม่รับเงิน ไม่เปิดสิทธิ์เอง mapPremiumEntitlement แค่แปล
//   สิทธิ์ที่ Discord ยืนยันแล้วให้ coordinator เอาไปเปิดผ่าน plans เดิม

import { PLAN_CATALOG, getPlan, resolvePlanByProductId } from './plans.js';

const clean = (v, max = 100) => String(v ?? '').trim().slice(0, max);

export const SEA_LANGUAGES = Object.freeze(['th', 'en', 'ms', 'id', 'vi']);
export const SEA_CURRENCIES = Object.freeze(['THB', 'MYR', 'IDR', 'VND', 'USD']);

export const LOCALE_BY_LANGUAGE = Object.freeze({
  th: 'th-TH', en: 'en-US', ms: 'ms-MY', id: 'id-ID', vi: 'vi-VN'
});

export const CURRENCY_BY_COUNTRY = Object.freeze({
  TH: 'THB', MY: 'MYR', ID: 'IDR', VN: 'VND'
});

export const LANGUAGE_BY_COUNTRY = Object.freeze({
  TH: 'th', MY: 'ms', ID: 'id', VN: 'vi'
});

// ข้อความหน้าร้าน 5 ภาษา (ต้นฉบับของร้านเอง ไม่คัดลอกใคร)
export const SEA_STRINGS = Object.freeze({
  plan_pro_name: Object.freeze({
    th: 'แพ็ก Pro 30 วัน', en: 'Pro Plan (30 days)', ms: 'Pelan Pro (30 hari)',
    id: 'Paket Pro (30 hari)', vi: 'Gói Pro (30 ngày)'
  }),
  plan_studio_name: Object.freeze({
    th: 'แพ็ก Studio 30 วัน', en: 'Studio Plan (30 days)', ms: 'Pelan Studio (30 hari)',
    id: 'Paket Studio (30 hari)', vi: 'Gói Studio (30 ngày)'
  }),
  per_30_days: Object.freeze({
    th: 'ต่อ 30 วัน', en: 'per 30 days', ms: 'setiap 30 hari',
    id: 'per 30 hari', vi: 'mỗi 30 ngày'
  }),
  price_estimate_note: Object.freeze({
    th: 'ราคาแสดงผลโดยประมาณ ยอดเก็บจริงยืนยันที่หน้าชำระเงิน',
    en: 'Displayed price is an estimate; the final amount is confirmed at checkout.',
    ms: 'Harga yang dipaparkan ialah anggaran; jumlah akhir disahkan semasa pembayaran.',
    id: 'Harga yang ditampilkan adalah perkiraan; jumlah akhir dikonfirmasi saat pembayaran.',
    vi: 'Giá hiển thị là ước tính; số tiền cuối cùng được xác nhận khi thanh toán.'
  }),
  direct_checkout_note: Object.freeze({
    th: 'ชำระผ่านร้านของเราโดยตรง (PromptPay/TrueMoney สำหรับไทย)',
    en: 'Pay directly through our store checkout.',
    ms: 'Bayar terus melalui kedai kami.',
    id: 'Bayar langsung melalui toko kami.',
    vi: 'Thanh toán trực tiếp qua cửa hàng của chúng tôi.'
  }),
  premium_apps_note: Object.freeze({
    th: 'ชำระผ่าน Discord Premium Apps สิทธิ์เปิดอัตโนมัติหลัง Discord ยืนยัน',
    en: 'Pay via Discord Premium Apps; access activates after Discord confirms.',
    ms: 'Bayar melalui Discord Premium Apps; akses aktif selepas Discord mengesahkan.',
    id: 'Bayar melalui Discord Premium Apps; akses aktif setelah Discord mengonfirmasi.',
    vi: 'Thanh toán qua Discord Premium Apps; quyền truy cập kích hoạt sau khi Discord xác nhận.'
  }),
  region_mismatch_note: Object.freeze({
    th: 'ประเทศที่แจ้งไม่ตรงกับประเทศชำระเงิน กรุณาใช้ประเทศจริงของคุณ ระบบไม่รองรับการเปลี่ยนภูมิภาคเพื่อเลี่ยงข้อจำกัด',
    en: 'Your declared country does not match your payment country. Please use your actual country; region circumvention is not supported.',
    ms: 'Negara yang diisytiharkan tidak sepadan dengan negara pembayaran. Sila gunakan negara sebenar anda; pengelakan wilayah tidak disokong.',
    id: 'Negara yang dinyatakan tidak cocok dengan negara pembayaran. Gunakan negara Anda yang sebenarnya; pengelakan wilayah tidak didukung.',
    vi: 'Quốc gia khai báo không khớp với quốc gia thanh toán. Vui lòng dùng quốc gia thật của bạn; không hỗ trợ lách khu vực.'
  })
});

export function normalizeLanguage(lang, country = '') {
  const code = clean(lang, 10).toLowerCase().split('-')[0];
  if (SEA_LANGUAGES.includes(code)) return code;
  return LANGUAGE_BY_COUNTRY[clean(country, 4).toUpperCase()] || 'en';
}

export function t(key, lang) {
  const entry = SEA_STRINGS[key];
  if (!entry) return key;
  return entry[normalizeLanguage(lang)] || entry.en || entry.th || key;
}

// SKU สำหรับ Premium Apps: ชื่อคงที่ ไม่ผูกสกุลเงิน/ประเทศ
// ราคาแยกตามภูมิภาคเป็นเรื่องของ Discord ตอนเปิดขายจริง
export const PREMIUM_SKUS = Object.freeze([
  Object.freeze({
    skuId: 'meovvverse.pro.30d',
    productId: 'plan_pro_30d',
    planId: 'pro',
    durationDays: 30,
    consumable: false,
    durable: true
  }),
  Object.freeze({
    skuId: 'meovvverse.studio.30d',
    productId: 'plan_studio_30d',
    planId: 'studio',
    durationDays: 30,
    consumable: false,
    durable: true
  })
]);

export function resolveSku(skuId) {
  const id = clean(skuId, 80).toLowerCase();
  return PREMIUM_SKUS.find(s => s.skuId === id) || null;
}

export function skuForProductId(productId) {
  const id = clean(productId, 80);
  return PREMIUM_SKUS.find(s => s.productId === id) || null;
}

// ประเทศที่ Premium Apps เปิดขายได้จริง อ่านจาก env เท่านั้น
// ไม่เดาเองว่าไทยเปิดแล้ว: ค่าเริ่มต้นว่าง = ขายผ่านร้านเดิมทุกประเทศ
export function premiumAppsCountries(env = process.env) {
  return [...new Set(
    clean(env?.PREMIUM_APPS_COUNTRIES, 500).toUpperCase()
      .split(',').map(s => s.trim()).filter(s => /^[A-Z]{2}$/.test(s))
  )];
}

export function checkoutModeForCountry(country, env = process.env) {
  const code = clean(country, 4).toUpperCase();
  return premiumAppsCountries(env).includes(code) ? 'premium_apps' : 'direct_checkout';
}

/**
 * ตรวจภูมิภาคแบบไม่มุด: ประเทศที่แจ้ง/ชำระเงิน/IP ต้องไม่ขัดกัน
 * ไม่ตรง = review (หยุดขายให้ตรวจ) ไม่ใช่แนะนำวิธีเลี่ยง
 * คืนสกุลเงิน/ภาษาที่ควรแสดงตามประเทศจริงที่สอดคล้องกัน
 */
export function checkRegionEligibility({
  declaredCountry = '', billingCountry = '', ipCountry = '', env = process.env
} = {}) {
  const declared = clean(declaredCountry, 4).toUpperCase();
  const billing = clean(billingCountry, 4).toUpperCase();
  const ip = clean(ipCountry, 4).toUpperCase();
  const known = [declared, billing, ip].filter(c => /^[A-Z]{2}$/.test(c));
  if (!known.length) {
    return {
      ok: false, code: 'country_required', needsReview: true,
      reasonTh: 'ต้องทราบประเทศจริงของผู้ซื้อก่อนแสดงราคา/ช่องทางชำระเงิน',
      country: '', currency: 'USD', language: 'en', checkoutMode: 'direct_checkout'
    };
  }
  const unique = [...new Set(known)];
  if (unique.length > 1) {
    return {
      ok: false, code: 'region_mismatch', needsReview: true,
      countries: unique,
      reasonTh: t('region_mismatch_note', LANGUAGE_BY_COUNTRY[declared] || 'th'),
      country: declared || billing || ip,
      currency: CURRENCY_BY_COUNTRY[declared] || 'USD',
      language: LANGUAGE_BY_COUNTRY[declared] || 'en',
      checkoutMode: 'direct_checkout'
    };
  }
  const country = unique[0];
  return {
    ok: true, code: 'region_ok', needsReview: false,
    country,
    currency: CURRENCY_BY_COUNTRY[country] || 'USD',
    language: LANGUAGE_BY_COUNTRY[country] || 'en',
    checkoutMode: checkoutModeForCountry(country, env),
    reasonTh: checkoutModeForCountry(country, env) === 'premium_apps'
      ? 'ประเทศนี้เปิด Premium Apps แล้ว ชำระผ่าน Discord ได้'
      : 'ประเทศนี้ยังไม่เปิด Premium Apps ชำระผ่านร้านเดิมโดยตรง'
  };
}

// ปัดเศษราคาแสดงผลตามสกุลเงิน: IDR/VND ไม่มีทศนิยมและปัดเป็นหลักพัน/ร้อย
function roundDisplayAmount(amount, currency) {
  if (currency === 'IDR') return Math.round(amount / 1000) * 1000;
  if (currency === 'VND') return Math.round(amount / 1000) * 1000;
  if (currency === 'THB') return Math.round(amount);
  return Math.round(amount * 100) / 100;
}

export function formatPrice(amount, currency, language = 'en') {
  const cur = SEA_CURRENCIES.includes(clean(currency, 8).toUpperCase())
    ? clean(currency, 8).toUpperCase() : 'USD';
  const locale = LOCALE_BY_LANGUAGE[normalizeLanguage(language)];
  const digits = ['IDR', 'VND', 'THB'].includes(cur) ? 0 : 2;
  return new Intl.NumberFormat(locale, {
    style: 'currency', currency: cur,
    minimumFractionDigits: digits, maximumFractionDigits: digits
  }).format(Number(amount) || 0);
}

/**
 * แปลงราคาฐานบาทเป็นราคาแสดงผลสกุลอื่น
 * fxRates: { MYR: 0.13, ... } = 1 THB เท่ากับกี่หน่วยสกุลนั้น
 * ต้องมี fxAsOf + fxSource กำกับ ไม่งั้นไม่แสดงราคาแปลง (กันราคามั่ว)
 */
export function displayPrice({ priceThb, currency = 'THB', language = 'th', fxRates = {}, fxAsOf = '', fxSource = '' } = {}) {
  const base = Math.max(0, Number(priceThb) || 0);
  const cur = clean(currency, 8).toUpperCase();
  if (cur === 'THB' || !SEA_CURRENCIES.includes(cur)) {
    return {
      currency: 'THB', amount: base, formatted: formatPrice(base, 'THB', language),
      isEstimate: false, basePriceThb: base
    };
  }
  const rate = Number(fxRates?.[cur]);
  if (!Number.isFinite(rate) || rate <= 0 || !clean(fxAsOf, 40) || !clean(fxSource, 80)) {
    return {
      currency: 'THB', amount: base, formatted: formatPrice(base, 'THB', language),
      isEstimate: false, basePriceThb: base,
      noteTh: `ยังไม่มีอัตราแลกเปลี่ยน ${cur} ที่ระบุแหล่ง/เวลา จึงแสดงราคาบาทแทน ไม่เดาราคาให้`
    };
  }
  const amount = roundDisplayAmount(base * rate, cur);
  return {
    currency: cur, amount, formatted: formatPrice(amount, cur, language),
    isEstimate: true, basePriceThb: base,
    fxRate: rate, fxAsOf: clean(fxAsOf, 40), fxSource: clean(fxSource, 80),
    noteTh: t('price_estimate_note', language)
  };
}

/**
 * แคตตาล็อก SEA: แพ็กเดิม + SKU + ชื่อ/ราคา/ช่องทางตามภาษาและประเทศ
 * ไม่รวมข้อมูลภายใน ไม่เปิดสิทธิ์ ไม่รับเงิน
 */
export function buildSeaCatalog({
  language = '', country = 'TH', currency = '',
  fxRates = {}, fxAsOf = '', fxSource = '', env = process.env
} = {}) {
  const region = checkRegionEligibility({ declaredCountry: country, env });
  const lang = normalizeLanguage(language || region.language, country);
  const cur = SEA_CURRENCIES.includes(clean(currency, 8).toUpperCase())
    ? clean(currency, 8).toUpperCase()
    : region.currency;
  const mode = region.checkoutMode;
  const items = PREMIUM_SKUS.map(sku => {
    const plan = PLAN_CATALOG[sku.planId];
    const price = displayPrice({
      priceThb: plan.priceThb, currency: cur, language: lang, fxRates, fxAsOf, fxSource
    });
    return {
      skuId: sku.skuId,
      productId: sku.productId,
      planId: sku.planId,
      name: t(`plan_${sku.planId}_name`, lang),
      durationDays: sku.durationDays,
      durationLabel: t('per_30_days', lang),
      price,
      checkoutMode: mode,
      checkoutNote: t(mode === 'premium_apps' ? 'premium_apps_note' : 'direct_checkout_note', lang),
      // สิทธิ์ชุดเดียวกับ plans เดิมเป๊ะ ไม่ว่าซื้อช่องทางไหน
      entitlements: { ...plan.entitlements }
    };
  });
  return {
    language: lang,
    locale: LOCALE_BY_LANGUAGE[lang],
    country: region.country,
    currency: cur,
    checkoutMode: mode,
    premiumAppsReady: mode === 'premium_apps',
    items
  };
}

/**
 * แปลสิทธิ์ที่ Discord Premium Apps ยืนยันแล้วให้เป็นแผนเปิดสิทธิ์เดิม
 * ต้องมี discordEntitlementId + สถานะ active + วันหมดอายุในอนาคต
 * โมดูลนี้ไม่เปิดสิทธิ์เอง coordinator เอาผลไปเปิดผ่าน plans เดิม
 * (activateFromOrder ด้วยออเดอร์ที่ผูก entitlement id นี้ครั้งเดียว)
 */
export function mapPremiumEntitlement({
  skuId = '', discordEntitlementId = '', entitlementStatus = '',
  discordUserId = '', guildId = '', expiresAt = '', nowMs = Date.now()
} = {}) {
  const sku = resolveSku(skuId);
  if (!sku) return { ok: false, code: 'unknown_sku', reason: `ไม่รู้จัก SKU "${clean(skuId, 80)}" เปิดสิทธิ์ให้ไม่ได้` };
  if (!clean(discordEntitlementId, 80)) {
    return { ok: false, code: 'entitlement_id_required', reason: 'ต้องมี Entitlement ID จาก Discord ก่อนเปิดสิทธิ์ กันเปิดสิทธิ์ลอย ๆ' };
  }
  if (clean(entitlementStatus, 40).toLowerCase() !== 'active') {
    return { ok: false, code: 'entitlement_not_active', reason: 'สิทธิ์จาก Discord ไม่ได้อยู่ในสถานะ active เปิดแพ็กให้ไม่ได้' };
  }
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return { ok: false, code: 'entitlement_expired', reason: 'สิทธิ์จาก Discord หมดอายุแล้วหรือไม่มีวันหมดอายุที่ตรวจได้' };
  }
  if (!/^\d{15,22}$/.test(clean(discordUserId, 30)) || !/^\d{15,22}$/.test(clean(guildId, 30))) {
    return { ok: false, code: 'missing_user_or_guild', reason: 'ต้องมี Discord ID ผู้รับและ Guild ID ก่อนเปิดสิทธิ์' };
  }
  const plan = getPlan(sku.planId);
  return {
    ok: true,
    source: 'discord_premium_apps',
    skuId: sku.skuId,
    productId: sku.productId,
    planId: sku.planId,
    discordEntitlementId: clean(discordEntitlementId, 80),
    discordUserId: clean(discordUserId, 30),
    guildId: clean(guildId, 30),
    expiresAt: new Date(expiresMs).toISOString(),
    entitlements: { ...plan.entitlements },
    activationNoteTh: 'coordinator เปิดสิทธิ์ผ่าน lib/plans.js เดิมด้วย source order ref ที่ผูก Entitlement ID นี้เพียงครั้งเดียว (idempotent) ห้ามเปิดซ้ำ'
  };
}

// ตรวจว่า SKU ทุกตัวชี้ไปแพ็ก/สินค้าที่มีจริงใน plans (กัน SKU กำพร้า)
export function validateSkuMapping() {
  const problems = [];
  for (const sku of PREMIUM_SKUS) {
    const plan = getPlan(sku.planId);
    if (!plan) problems.push(`${sku.skuId}: ไม่พบแพ็ก ${sku.planId}`);
    else if (plan.productId !== sku.productId) problems.push(`${sku.skuId}: productId ไม่ตรงกับ plans`);
    else if (resolvePlanByProductId(sku.productId)?.id !== sku.planId) problems.push(`${sku.skuId}: resolvePlanByProductId ไม่ตรง`);
    else if (plan.durationDays !== sku.durationDays) problems.push(`${sku.skuId}: ระยะเวลาไม่ตรงกับ plans`);
  }
  return { ok: problems.length === 0, problems };
}
