// Affiliate / ตัวแทนขาย — ตรรกะ pure ต่อยอดระบบ referral เดิม
// (lib/minigame.js: generateReferralCode / computeReferralCommission,
//  lib/storeExtensions.js: getOrCreateReferralProfile / applyReferralPayoutIfEligible,
//  lib/engagement.js: referralEnabled / referralRatePercent / referralMinOrder / referralMaxPayout)
//
// หลักการ:
// - ค่าคอมมิชชันเกิดเฉพาะออเดอร์ที่ชำระสำเร็จจริง (paid / delivered) และยังไม่ถูกคืนเงิน
// - กันซื้อเอง (self-referral) และกันวงจรแนะนำกันเอง (A→B→…→A)
// - มีเพดานต่อออเดอร์ / ต่อวัน / ต่อเดือน / ต่อผู้ซื้อหนึ่งรายต่อเดือน
// - ถอนได้เป็น "เครดิตกระเป๋าเว็บ" เท่านั้น ไม่มีการโอนเงินสดอัตโนมัติ
// - ไม่จ่ายค่าคอมฯ ให้สินค้าผิดกฎ Discord (Nitro / บัญชี / โทเคน / ปั้มสมาชิก)
// ไฟล์นี้ไม่มี side effect ไม่แตะ DB — ผู้เรียก (storeExtensions) เป็นคนจ่ายเข้ากระเป๋า

import { computeReferralCommission, normalizeReferralCode } from './minigame.js';

export const AFFILIATE_PAYOUT_TYPE = 'wallet_credit'; // เครดิตกระเป๋าเว็บเท่านั้น

// หมวดสินค้าที่ห้ามโปรโมตผ่านตัวแทน (ผิดกฎ Discord) — ไม่จ่ายค่าคอมฯ ให้
export const BLOCKED_AFFILIATE_CATEGORIES = [
  'nitro',
  'account',
  'accounts',
  'token',
  'tokens',
  'member_boost',
  'member_pump',
  'followers',
  'selfbot'
];

export const DEFAULT_AFFILIATE_CONFIG = {
  enabled: true,
  ratePercent: 5, // ตรงกับ referralRatePercent เดิมใน lib/engagement.js
  minOrderThb: 10, // ตรงกับ referralMinOrder เดิม
  maxPerOrderThb: 250, // ตรงกับ referralMaxPayout เดิม
  maxPerDayThb: 500,
  maxPerMonthThb: 3000,
  maxPerBuyerPerMonthThb: 250,
  holdDays: 3, // ค่าคอมฯ ต้องพ้นช่วงกันคืนเงินก่อนจึงถอนเป็นเครดิตได้
  minWithdrawCreditThb: 20,
  maxWithdrawCreditThb: 1000
};

export const AFFILIATE_TIERS = [
  { id: 'bronze', label: 'ตัวแทน Bronze', ratePercent: 5, minPaidOrders: 0, minGrossSalesThb: 0 },
  { id: 'silver', label: 'ตัวแทน Silver', ratePercent: 7, minPaidOrders: 10, minGrossSalesThb: 3000 },
  { id: 'gold', label: 'ตัวแทน Gold', ratePercent: 10, minPaidOrders: 30, minGrossSalesThb: 10000 }
];

const DISCORD_ID_RE = /^\d{15,22}$/;

function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function clampNum(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

export function isValidDiscordUserId(value) {
  return DISCORD_ID_RE.test(String(value || '').trim());
}

export function sanitizeAffiliateConfig(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const d = DEFAULT_AFFILIATE_CONFIG;
  return {
    enabled: src.enabled !== false,
    // เพดาน 30% ให้ตรงกับ referralRatePercent เดิมที่แอดมินตั้งได้ (tier ตัวแทนใช้ไม่เกิน 10%)
    ratePercent: clampNum(src.ratePercent, d.ratePercent, 0, 30),
    minOrderThb: clampNum(src.minOrderThb, d.minOrderThb, 0, 5000),
    maxPerOrderThb: clampNum(src.maxPerOrderThb, d.maxPerOrderThb, 1, 2000),
    maxPerDayThb: clampNum(src.maxPerDayThb, d.maxPerDayThb, 1, 100000),
    maxPerMonthThb: clampNum(src.maxPerMonthThb, d.maxPerMonthThb, 1, 1000000),
    maxPerBuyerPerMonthThb: clampNum(src.maxPerBuyerPerMonthThb, d.maxPerBuyerPerMonthThb, 1, 100000),
    holdDays: Math.floor(clampNum(src.holdDays, d.holdDays, 0, 30)),
    minWithdrawCreditThb: clampNum(src.minWithdrawCreditThb, d.minWithdrawCreditThb, 1, 10000),
    maxWithdrawCreditThb: clampNum(src.maxWithdrawCreditThb, d.maxWithdrawCreditThb, 1, 100000)
  };
}

export function normalizeAffiliateCode(raw) {
  return normalizeReferralCode(raw);
}

export function isValidAffiliateCode(raw) {
  const code = normalizeAffiliateCode(raw);
  return /^[A-Z0-9][A-Z0-9_-]{3,15}$/.test(code);
}

function sanitizeSlug(raw, maxLen = 32) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, maxLen);
}

/**
 * สร้างลิงก์ตัวแทน เช่น https://example.com/store?ref=MV1234ABCD&utm_campaign=...
 * - baseUrl ว่าง = ลิงก์สัมพัทธ์ /store?ref=...
 * - รับเฉพาะ https (หรือ http เฉพาะ localhost สำหรับ dev) กัน open-redirect / javascript:
 * - คืน '' ถ้าโค้ดไม่ถูกต้องหรือ baseUrl ไม่ปลอดภัย
 */
export function buildAffiliateLink(baseUrl = '', rawCode = '', options = {}) {
  const code = normalizeAffiliateCode(rawCode);
  if (!isValidAffiliateCode(code)) return '';
  const params = new URLSearchParams();
  params.set('ref', code);
  const campaign = sanitizeSlug(options.campaign);
  if (campaign) params.set('utm_campaign', campaign);
  const productId = sanitizeSlug(options.productId, 48);
  if (productId) params.set('product', productId);

  const base = String(baseUrl || '').trim();
  if (!base) return `/store?${params.toString()}`;
  let url;
  try {
    url = new URL(base);
  } catch {
    return '';
  }
  const isLocalhost = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalhost)) return '';
  url.username = '';
  url.password = '';
  url.search = '';
  url.hash = '';
  if (!url.pathname || url.pathname === '/') url.pathname = '/store';
  return `${url.toString().replace(/\?$/, '')}?${params.toString()}`;
}

/** ดึงโค้ดตัวแทนจาก URL / query string / โค้ดเปล่า ๆ คืน '' ถ้าไม่พบหรือไม่ถูกต้อง */
export function extractAffiliateCode(input = '') {
  const raw = String(input || '').trim();
  if (!raw) return '';
  // URL/path ที่ไม่มี ref= ไม่ใช่โค้ดเปล่า ห้ามแปลงทั้ง URL เป็นโค้ด
  if (!raw.includes('ref=') && /[/:?#.\s]/.test(raw)) return '';
  let candidate = raw;
  if (raw.includes('ref=')) {
    try {
      const url = new URL(raw, 'https://placeholder.invalid');
      candidate = url.searchParams.get('ref') || '';
    } catch {
      const match = raw.match(/[?&]ref=([^&#]+)/i);
      candidate = match ? decodeURIComponent(match[1]) : '';
    }
  }
  const code = normalizeAffiliateCode(candidate);
  return isValidAffiliateCode(code) ? code : '';
}

/**
 * กันวงจรแนะนำกันเอง: edges คือคู่ { referrerId, buyerId } ที่เคยเกิดจริง
 * (referrer ชวน buyer) ถ้าเพิ่มคู่ใหม่ referrer→buyer แล้วเกิดวงจร
 * (buyer เคยชวนต่อเป็นทอด ๆ จนกลับมาถึง referrer) จะคืน true
 */
export function detectReferralCycle(edges = [], referrerId = '', buyerId = '') {
  const referrer = String(referrerId || '').trim();
  const buyer = String(buyerId || '').trim();
  if (!referrer || !buyer) return false;
  if (referrer === buyer) return true;
  const adjacency = new Map();
  for (const edge of Array.isArray(edges) ? edges : []) {
    const from = String(edge?.referrerId || '').trim();
    const to = String(edge?.buyerId || '').trim();
    if (!from || !to || from === to) continue;
    if (!adjacency.has(from)) adjacency.set(from, new Set());
    adjacency.get(from).add(to);
  }
  // เดินจาก buyer ตามทิศ "เคยชวนใคร" ถ้าไปถึง referrer แปลว่าเกิดวงจร
  const visited = new Set([buyer]);
  const queue = [buyer];
  while (queue.length) {
    const current = queue.shift();
    for (const next of adjacency.get(current) || []) {
      if (next === referrer) return true;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

export function affiliateTierForStats({ paidOrders = 0, grossSalesThb = 0 } = {}) {
  const orders = Math.max(0, Math.floor(Number(paidOrders) || 0));
  const sales = money(Math.max(0, Number(grossSalesThb) || 0));
  let active = AFFILIATE_TIERS[0];
  for (const tier of AFFILIATE_TIERS) {
    if (orders >= tier.minPaidOrders || sales >= tier.minGrossSalesThb) active = tier;
  }
  const idx = AFFILIATE_TIERS.indexOf(active);
  const next = AFFILIATE_TIERS[idx + 1] || null;
  return {
    ...active,
    paidOrders: orders,
    grossSalesThb: sales,
    nextTier: next ? { ...next } : null,
    ordersToNextTier: next ? Math.max(0, next.minPaidOrders - orders) : 0,
    salesToNextTierThb: next ? money(Math.max(0, next.minGrossSalesThb - sales)) : 0
  };
}

function ineligible(code, reasonTh, extra = {}) {
  return {
    eligible: false,
    code,
    reasonTh,
    commissionThb: 0,
    grossCommissionThb: 0,
    cappedBy: [],
    payoutType: AFFILIATE_PAYOUT_TYPE,
    ...extra
  };
}

/**
 * ประเมินค่าคอมมิชชันของออเดอร์หนึ่งรายการ (pure — ไม่จ่ายเงินเอง)
 * order: { status, paidAmount, price, refundedAt, category, discordUserId, referrerDiscordId }
 * context: { referrerId, buyerId, edges, alreadyPaidCommissionThb,
 *            earnedTodayThb, earnedThisMonthThb, earnedFromBuyerThisMonthThb }
 * alreadyPaidCommissionThb รองรับออเดอร์ผ่อนจ่าย (มัดจำ 50% แล้วจ่ายที่เหลือ):
 * จ่ายเฉพาะส่วนต่างของยอดที่ชำระสำเร็จสะสม ไม่จ่ายซ้ำ
 */
export function evaluateAffiliateCommission(order = {}, configInput = {}, context = {}) {
  const config = sanitizeAffiliateConfig(configInput);
  if (!config.enabled) return ineligible('disabled', 'ระบบตัวแทนปิดอยู่ชั่วคราว');

  const referrerId = String(context.referrerId || order.referrerDiscordId || '').trim();
  const buyerId = String(context.buyerId || order.discordUserId || '').trim();
  if (!isValidDiscordUserId(referrerId)) {
    return ineligible('invalid_referrer', 'ไม่พบบัญชีตัวแทนที่ถูกต้อง');
  }
  if (buyerId && !isValidDiscordUserId(buyerId)) {
    return ineligible('invalid_buyer', 'บัญชีผู้ซื้อไม่ถูกต้อง');
  }
  if (buyerId && referrerId === buyerId) {
    return ineligible('self_referral', 'ซื้อผ่านลิงก์ของตัวเองไม่ได้รับค่าคอมมิชชัน');
  }
  if (buyerId && detectReferralCycle(context.edges, referrerId, buyerId)) {
    return ineligible('referral_cycle', 'ตรวจพบวงจรแนะนำกันเอง จึงไม่จ่ายค่าคอมมิชชัน');
  }

  const category = String(order.category || '').trim().toLowerCase();
  if (BLOCKED_AFFILIATE_CATEGORIES.includes(category)) {
    return ineligible('blocked_category', 'สินค้าหมวดนี้ไม่เข้าร่วมโปรแกรมตัวแทน');
  }

  if (order.refundedAt) return ineligible('refunded', 'ออเดอร์ถูกคืนเงินแล้ว');
  const status = String(order.status || '').trim().toLowerCase();
  if (status !== 'paid' && status !== 'delivered') {
    return ineligible('not_paid', 'ค่าคอมมิชชันเกิดเฉพาะออเดอร์ที่ชำระสำเร็จจริงเท่านั้น');
  }

  // ใช้ยอดที่ชำระสำเร็จจริงเท่านั้น ไม่ใช้ราคาเต็มที่ยังจ่ายไม่ครบ
  const paidAmountThb = money(Math.max(0, Number(order.paidAmount) || 0));
  if (paidAmountThb <= 0) return ineligible('not_paid', 'ยังไม่มียอดชำระสำเร็จ');
  if (paidAmountThb < config.minOrderThb) {
    return ineligible('below_min_order', `ยอดชำระต่ำกว่าขั้นต่ำ ฿${config.minOrderThb}`);
  }

  const grossCommissionThb = computeReferralCommission(paidAmountThb, {
    rate: config.ratePercent / 100,
    minOrder: config.minOrderThb,
    maxPayout: config.maxPerOrderThb
  });
  if (grossCommissionThb <= 0) return ineligible('zero_commission', 'ค่าคอมมิชชันเป็นศูนย์');

  const alreadyPaidThb = money(Math.max(0, Number(context.alreadyPaidCommissionThb) || 0));
  let commissionThb = money(grossCommissionThb - alreadyPaidThb);
  if (commissionThb <= 0) {
    return ineligible('already_paid', 'จ่ายค่าคอมมิชชันของออเดอร์นี้ครบแล้ว', { grossCommissionThb });
  }

  const cappedBy = [];
  const caps = [
    ['daily_cap', config.maxPerDayThb - money(Math.max(0, Number(context.earnedTodayThb) || 0))],
    ['monthly_cap', config.maxPerMonthThb - money(Math.max(0, Number(context.earnedThisMonthThb) || 0))],
    ['buyer_monthly_cap', config.maxPerBuyerPerMonthThb - money(Math.max(0, Number(context.earnedFromBuyerThisMonthThb) || 0))]
  ];
  for (const [capCode, remainingRaw] of caps) {
    const remaining = money(remainingRaw);
    if (remaining <= 0) {
      return ineligible(capCode, 'ถึงเพดานค่าคอมมิชชันในช่วงเวลานี้แล้ว', { grossCommissionThb, cappedBy: [capCode] });
    }
    if (commissionThb > remaining) {
      commissionThb = remaining;
      cappedBy.push(capCode);
    }
  }

  return {
    eligible: true,
    code: 'ok',
    reasonTh: cappedBy.length ? 'จ่ายค่าคอมมิชชันแบบติดเพดาน' : 'จ่ายค่าคอมมิชชันได้',
    commissionThb,
    grossCommissionThb,
    alreadyPaidCommissionThb: alreadyPaidThb,
    paidAmountThb,
    ratePercent: config.ratePercent,
    cappedBy,
    payoutType: AFFILIATE_PAYOUT_TYPE,
    holdDays: config.holdDays
  };
}

/**
 * ประเมินสัญญาณทุจริตเบื้องต้น (pure) — ใช้ประกอบการตัดสินใจพักจ่าย/ตรวจมือ
 * ไม่บล็อกอัตโนมัติจาก IP อย่างเดียว (บ้าน/หอเดียวกันใช้ IP ร่วมกันได้)
 */
export function assessAffiliateFraudSignals(signals = {}) {
  const flags = [];
  let riskScore = 0;
  const referrerId = String(signals.referrerId || '').trim();
  const buyerId = String(signals.buyerId || '').trim();
  if (referrerId && buyerId && referrerId === buyerId) {
    flags.push('self_referral');
    riskScore += 100;
  }
  if (signals.sameDeviceHash) {
    flags.push('same_device');
    riskScore += 60;
  }
  if (signals.sameIpHash) {
    flags.push('same_ip');
    riskScore += 20;
  }
  const buyerAccountAgeDays = Number(signals.buyerAccountAgeDays);
  if (Number.isFinite(buyerAccountAgeDays) && buyerAccountAgeDays >= 0 && buyerAccountAgeDays < 1) {
    flags.push('brand_new_buyer_account');
    riskScore += 25;
  }
  const ordersLastHour = Math.max(0, Math.floor(Number(signals.ordersFromReferrerLastHour) || 0));
  if (ordersLastHour >= 10) {
    flags.push('order_burst');
    riskScore += 30;
  }
  const refundRate = Number(signals.referrerRefundRatePercent);
  if (Number.isFinite(refundRate) && refundRate >= 30) {
    flags.push('high_refund_rate');
    riskScore += 30;
  }
  const capped = Math.min(100, riskScore);
  return {
    riskScore: capped,
    flags,
    action: capped >= 100 ? 'block' : capped >= 50 ? 'hold_for_review' : 'allow'
  };
}

function entryAvailableAtMs(entry, holdDays) {
  const explicit = Date.parse(entry?.availableAt || '');
  if (Number.isFinite(explicit)) return explicit;
  const created = Date.parse(entry?.createdAt || '');
  if (!Number.isFinite(created)) return 0;
  return created + holdDays * 86400_000;
}

/**
 * สรุปยอดตัวแทนจากรายการค่าคอมฯ (ledger entries)
 * entry: { orderRef, buyerId, paidAmountThb, commissionThb, status, createdAt, availableAt }
 * status: pending | available | withdrawn | clawed_back | rejected
 */
export function summarizeAffiliateReport(entries = [], configInput = {}, nowMs = Date.now()) {
  const config = sanitizeAffiliateConfig(configInput);
  const list = Array.isArray(entries) ? entries : [];
  let paidOrders = 0;
  let grossSalesThb = 0;
  let earnedThb = 0;
  let pendingHoldThb = 0;
  let availableThb = 0;
  let withdrawnThb = 0;
  let clawedBackThb = 0;
  const buyers = new Set();

  for (const entry of list) {
    const commission = money(Math.max(0, Number(entry?.commissionThb) || 0));
    const status = String(entry?.status || 'pending').trim().toLowerCase();
    if (status === 'rejected' || commission <= 0) continue;
    if (status === 'clawed_back') {
      clawedBackThb = money(clawedBackThb + commission);
      continue;
    }
    paidOrders += 1;
    grossSalesThb = money(grossSalesThb + Math.max(0, Number(entry?.paidAmountThb) || 0));
    earnedThb = money(earnedThb + commission);
    if (entry?.buyerId) buyers.add(String(entry.buyerId));
    if (status === 'withdrawn') {
      withdrawnThb = money(withdrawnThb + commission);
    } else if (entryAvailableAtMs(entry, config.holdDays) <= nowMs) {
      availableThb = money(availableThb + commission);
    } else {
      pendingHoldThb = money(pendingHoldThb + commission);
    }
  }

  return {
    paidOrders,
    uniqueBuyers: buyers.size,
    grossSalesThb,
    earnedThb,
    pendingHoldThb,
    availableThb,
    withdrawnThb,
    clawedBackThb,
    holdDays: config.holdDays,
    minWithdrawCreditThb: config.minWithdrawCreditThb,
    canWithdraw: availableThb >= config.minWithdrawCreditThb,
    tier: affiliateTierForStats({ paidOrders, grossSalesThb }),
    payoutType: AFFILIATE_PAYOUT_TYPE
  };
}

/**
 * วางแผนถอนค่าคอมฯ เป็นเครดิตกระเป๋าเว็บเท่านั้น
 * ปฏิเสธการโอนเงินสด/พร้อมเพย์/ธนาคารทุกกรณี (กันภาระภาษี/ฟอกเงิน/บัญชีม้า)
 */
export function planAffiliateWithdrawal({ amountThb = 0, availableThb = 0, method = AFFILIATE_PAYOUT_TYPE } = {}, configInput = {}) {
  const config = sanitizeAffiliateConfig(configInput);
  const available = money(Math.max(0, Number(availableThb) || 0));
  if (String(method || '').trim().toLowerCase() !== AFFILIATE_PAYOUT_TYPE) {
    return {
      ok: false,
      code: 'cash_payout_not_supported',
      reasonTh: 'ถอนได้เป็นเครดิตกระเป๋าเว็บเท่านั้น ไม่โอนเงินสดอัตโนมัติ',
      payoutType: AFFILIATE_PAYOUT_TYPE,
      amountThb: 0,
      availableThb: available
    };
  }
  const amount = money(Number(amountThb) || 0);
  if (amount < config.minWithdrawCreditThb) {
    return {
      ok: false,
      code: 'below_min_withdraw',
      reasonTh: `ถอนขั้นต่ำ ฿${config.minWithdrawCreditThb}`,
      payoutType: AFFILIATE_PAYOUT_TYPE,
      amountThb: 0,
      availableThb: available
    };
  }
  if (amount > config.maxWithdrawCreditThb) {
    return {
      ok: false,
      code: 'above_max_withdraw',
      reasonTh: `ถอนได้ครั้งละไม่เกิน ฿${config.maxWithdrawCreditThb}`,
      payoutType: AFFILIATE_PAYOUT_TYPE,
      amountThb: 0,
      availableThb: available
    };
  }
  if (amount > available) {
    return {
      ok: false,
      code: 'insufficient_available',
      reasonTh: 'ยอดที่พ้นช่วงพักและถอนได้ไม่เพียงพอ',
      payoutType: AFFILIATE_PAYOUT_TYPE,
      amountThb: 0,
      availableThb: available
    };
  }
  return {
    ok: true,
    code: 'ok',
    reasonTh: 'ถอนเป็นเครดิตกระเป๋าเว็บได้',
    payoutType: AFFILIATE_PAYOUT_TYPE,
    cashPayout: false,
    amountThb: amount,
    availableThb: available,
    remainingAvailableThb: money(available - amount)
  };
}
