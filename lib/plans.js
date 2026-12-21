import { productImageUrl } from './freeImages.js';
// แพ็กสมาชิก meovvverse: Free / Pro ฿149 / Studio ฿399 (30 วัน)
//
// ต่อยอดของเดิม ไม่สร้างระบบคู่ขนาน:
// - สินค้าซื้อผ่านร้านเดิม (stock_products + web_orders ใน lib/store.js) ด้วย productId
//   plan_pro_30d / plan_studio_30d — ดู planProductCatalog() สำหรับแถวสินค้าที่ coordinator เอาไป seed
// - โควตา AI ใช้ lib/aiQuota.js เดิม: โมดูลนี้แค่บอก aiQuota { code, name, monthlyTokenLimit,
//   maxOutputTokens } ให้ coordinator เรียก createAiQuotaManager(db).activatePlan(guildId, aiQuota)
//   (activatePlan รับ custom plan ได้อยู่แล้ว) โมดูลนี้ไม่แตะ guild_ai_quotas เอง
// - affiliate rate เป็น "พื้นขั้นต่ำ" ทับ lib/affiliate.js: ใช้ max(rate ตาม tier, rate ตามแพ็ก)
//   เพดานต่อออเดอร์/วัน/เดือนเดิมยังคุมอยู่ ไม่ได้ยกเลิก
// - การ์ดลูมาดริฟต์: เหรียญแสงดาวเป็นเหรียญเกมเท่านั้น (lib/catCards.js) โบนัสแพ็กแลกเงินจริงไม่ได้
// - เทมเพลต/ประกาศตั้งเวลา/พื้นที่โปรโมต อ้างตารางเดิม community_templates / scheduled_embeds
//   โมดูลนี้เก็บแค่ตัวเลขสิทธิ์ (entitlements) การบังคับใช้ตอนสร้างจริงเป็นหน้าที่ coordinator
//
// ขอบเขตสิทธิ์: หนึ่งการซื้อ = ผู้ซื้อ (หรือผู้รับของขวัญ) 1 คน + เซิร์ฟเวอร์ (guild) 1 แห่ง
// เพราะโควตา AI เดิมคิดต่อ guild — ซื้อให้หลายเซิร์ฟต้องซื้อแยก แต่จำนวนเซิร์ฟที่ถือแพ็ก
// พร้อมกันได้ถูกจำกัดด้วย guildLimit ของแพ็กที่ซื้อ
//
// กติกาซ้อนแพ็ก (guild เดิม ผู้ใช้เดิม):
// - ซื้อแพ็กเดิมซ้ำขณะยังไม่หมดอายุ = ต่ออายุจากวันหมดอายุเดิม (+30 วัน) ไม่เสียวันที่เหลือ
// - อัปเกรด (Pro -> Studio) = เริ่มทันที แพ็กต่ำกว่ายังเดินเวลาต่อแต่ถูกบังไว้
//   (effective plan เลือกชั้นสูงสุดที่ยัง active) พอ Studio หมด ถ้า Pro ยังเหลือเวลาก็กลับมาใช้ต่อ
// - ซื้อแพ็กต่ำกว่าขณะแพ็กสูงกว่ายัง active = เข้าคิว เริ่มนับเมื่อแพ็กสูงกว่าหมดอายุ ไม่เสียวันทิ้ง
// - เปิดสิทธิ์ซ้ำด้วย order เดิมไม่ได้: source_order_ref เป็น UNIQUE เรียกซ้ำคืนรายการเดิม (idempotent)

import { extractGuildIdFromOrder } from './aiQuota.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DISCORD_ID_RE = /^\d{15,22}$/;

export const PLAN_IDS = Object.freeze(['free', 'pro', 'studio']);

// ตัวเลขสิทธิ์ทุกตัวผูกกับระบบที่มีจริง:
// aiMonthlyTokens/aiMaxOutputTokens -> guild_ai_quotas (free ตรง AI_PLAN_PRESETS.free เป๊ะ)
// guildLimit -> จำนวน guild ที่ถือแพ็กพร้อมกัน (โควตา AI คิดต่อ guild)
// templateSlots -> เทมเพลตชุมชนที่เผยแพร่ได้ (community_templates)
// scheduledEmbedSlots -> ประกาศตั้งเวลา (scheduled_embeds)
// promoSlots -> พื้นที่โปรโมต: เทมเพลต/ประกาศที่ปักหมุดเด่นได้พร้อมกัน
// cardDailyBonusCoins/wishlistMax/tradeDailyLimit -> lib/catCards.js (ฐานเดิม 180/10/5)
// affiliateRatePercent -> พื้นขั้นต่ำของค่าคอมฯ ตัวแทน (ฐานเดิม 5% ใน lib/affiliate.js)
// storeDiscountPercent -> ส่วนลดร้าน ใช้ตัวมากสุดระหว่างแพ็กกับ loyalty VIP ไม่บวกซ้อนกัน
export const PLAN_CATALOG = Object.freeze({
  free: Object.freeze({
    id: 'free',
    productId: null,
    name: 'Free',
    nameTh: 'แพ็กฟรี',
    priceThb: 0,
    durationDays: 0,
    badge: 'Free',
    description: 'คลังของฟรีครบชุด + โควตา AI ทดลอง 5,000 โทเคน/เดือน ต่อเซิร์ฟเวอร์',
    image: productImageUrl('plan_free'),
    entitlements: Object.freeze({
      aiMonthlyTokens: 5_000,
      aiMaxOutputTokens: 350,
      guildLimit: 1,
      templateSlots: 3,
      scheduledEmbedSlots: 1,
      promoSlots: 0,
      cardDailyBonusCoins: 0,
      wishlistMax: 10,
      tradeDailyLimit: 5,
      affiliateRatePercent: 5,
      storeDiscountPercent: 0,
      supportPriority: 'standard'
    })
  }),
  pro: Object.freeze({
    id: 'pro',
    productId: 'plan_pro_30d',
    name: 'Pro',
    nameTh: 'แพ็ก Pro 30 วัน',
    priceThb: 149,
    durationDays: 30,
    badge: 'Pro',
    description:
      'AI 100,000 โทเคน/เดือน (750 โทเคน/คำตอบ) · ใช้ได้ 3 เซิร์ฟเวอร์ · เทมเพลตชุมชน 20 ชิ้น · ' +
      'ประกาศตั้งเวลา 10 รายการ · พื้นที่โปรโมต 1 จุด · เหรียญแสงดาวโบนัส +60/วัน · ' +
      'ค่าคอมฯ ตัวแทนขั้นต่ำ 7% · ส่วนลดร้าน 3%',
    image: productImageUrl('plan_pro_30d'),
    entitlements: Object.freeze({
      aiMonthlyTokens: 100_000,
      aiMaxOutputTokens: 750,
      guildLimit: 3,
      templateSlots: 20,
      scheduledEmbedSlots: 10,
      promoSlots: 1,
      cardDailyBonusCoins: 60,
      wishlistMax: 20,
      tradeDailyLimit: 8,
      affiliateRatePercent: 7,
      storeDiscountPercent: 3,
      supportPriority: 'priority'
    })
  }),
  studio: Object.freeze({
    id: 'studio',
    productId: 'plan_studio_30d',
    name: 'Studio',
    nameTh: 'แพ็ก Studio 30 วัน',
    priceThb: 399,
    durationDays: 30,
    badge: 'Studio',
    description:
      'AI 500,000 โทเคน/เดือน (1,000 โทเคน/คำตอบ) · ใช้ได้ 10 เซิร์ฟเวอร์ · เทมเพลตชุมชน 100 ชิ้น · ' +
      'ประกาศตั้งเวลา 50 รายการ · พื้นที่โปรโมต 5 จุด · เหรียญแสงดาวโบนัส +180/วัน · ' +
      'ค่าคอมฯ ตัวแทนขั้นต่ำ 10% · ส่วนลดร้าน 5% · คิวดูแล VIP',
    image: productImageUrl('plan_studio_30d'),
    entitlements: Object.freeze({
      aiMonthlyTokens: 500_000,
      aiMaxOutputTokens: 1_000,
      guildLimit: 10,
      templateSlots: 100,
      scheduledEmbedSlots: 50,
      promoSlots: 5,
      cardDailyBonusCoins: 180,
      wishlistMax: 30,
      tradeDailyLimit: 12,
      affiliateRatePercent: 10,
      storeDiscountPercent: 5,
      supportPriority: 'vip'
    })
  })
});

const PLAN_RANK = { free: 0, pro: 1, studio: 2 };

export function getPlan(planId) {
  return PLAN_CATALOG[String(planId || '').trim().toLowerCase()] || null;
}

export function resolvePlanByProductId(productId) {
  const id = String(productId || '').trim();
  if (!id) return null;
  return Object.values(PLAN_CATALOG).find(p => p.productId === id) || null;
}

/** แคตตาล็อกสาธารณะสำหรับหน้าเว็บ/ร้าน (ไม่มีข้อมูลภายใน) */
export function listPlans() {
  return PLAN_IDS.map(id => {
    const p = PLAN_CATALOG[id];
    return {
      id: p.id,
      productId: p.productId,
      name: p.name,
      nameTh: p.nameTh,
      priceThb: p.priceThb,
      durationDays: p.durationDays,
      badge: p.badge,
      description: p.description,
      image: p.image,
      entitlements: { ...p.entitlements }
    };
  });
}

/**
 * แถวสินค้าสำหรับ seed เข้า stock_products รูปแบบเดียวกับ DEFAULT_STOCK ใน lib/store.js
 * unlimited: true = ไม่ต้องมีสต็อกคีย์ ส่งมอบคือการเปิดสิทธิ์ด้วย activateFromOrder
 */
export function planProductCatalog() {
  return ['pro', 'studio'].map(id => {
    const p = PLAN_CATALOG[id];
    return {
      id: p.productId,
      title: `${p.nameTh} — สิทธิ์สมาชิก meovvverse`,
      category: 'plan',
      price: p.priceThb,
      badge: p.badge,
      description: p.description + ' (ระบุรหัสเซิร์ฟเวอร์ในหมายเหตุตอนสั่งซื้อ)',
      image: p.image,
      roleId: '',
      unlimited: true,
      items: []
    };
  });
}

/** โควตา AI ที่ต้องส่งให้ aiQuota.activatePlan(guildId, ...) เมื่อแพ็กเริ่มมีผล */
export function planAiQuota(planId) {
  const plan = getPlan(planId) || PLAN_CATALOG.free;
  return {
    code: `plan_${plan.id}`,
    name: `${plan.name} Plan AI (${plan.entitlements.aiMonthlyTokens.toLocaleString('en-US')} โทเคน/เดือน)`,
    monthlyTokenLimit: plan.entitlements.aiMonthlyTokens,
    maxOutputTokens: plan.entitlements.aiMaxOutputTokens
  };
}

function planError(code, messageTh) {
  const err = new Error(messageTh);
  err.code = code;
  return err;
}

function iso(ms) {
  return new Date(ms).toISOString();
}

/**
 * คำนวณช่วงเวลาเริ่ม/หมดอายุของการซื้อใหม่เทียบกับแพ็กที่ active อยู่ (pure)
 * existing: [{ planId, startsAtMs, expiresAtMs, status }] ของผู้ใช้+guild เดียวกัน
 * คืน { startsAtMs, expiresAtMs, mode: 'new'|'extend'|'upgrade'|'queued', extendTargetIndex }
 */
export function computeStackedWindow(existing, planId, nowMs = Date.now()) {
  const plan = getPlan(planId);
  if (!plan || plan.durationDays <= 0) throw planError('invalid_plan', 'แพ็กนี้ซื้อไม่ได้');
  const durationMs = plan.durationDays * DAY_MS;
  const active = (Array.isArray(existing) ? existing : [])
    .filter(s => s && s.status === 'active' && Number(s.expiresAtMs) > nowMs)
    .sort((a, b) => Number(a.expiresAtMs) - Number(b.expiresAtMs));

  const samePlan = active.filter(s => s.planId === plan.id);
  if (samePlan.length) {
    // ต่ออายุ: ขยายรายการที่หมดอายุช้าที่สุดของแพ็กเดิม ไม่สร้างแถวใหม่ซ้อน
    const target = samePlan[samePlan.length - 1];
    return {
      mode: 'extend',
      startsAtMs: Number(target.startsAtMs),
      expiresAtMs: Number(target.expiresAtMs) + durationMs,
      extendTarget: target
    };
  }

  const higher = active.filter(s => PLAN_RANK[s.planId] > PLAN_RANK[plan.id]);
  if (higher.length) {
    // แพ็กต่ำกว่าเข้าคิวหลังแพ็กสูงกว่าหมดอายุ ไม่เสียวันทิ้ง
    const startsAtMs = Math.max(...higher.map(s => Number(s.expiresAtMs)));
    return { mode: 'queued', startsAtMs, expiresAtMs: startsAtMs + durationMs, extendTarget: null };
  }

  const lower = active.filter(s => PLAN_RANK[s.planId] < PLAN_RANK[plan.id]);
  return {
    mode: lower.length ? 'upgrade' : 'new',
    startsAtMs: nowMs,
    expiresAtMs: nowMs + durationMs,
    extendTarget: null
  };
}

/** แพ็กที่มีผลจริงจากรายการ subscription ณ เวลา nowMs (pure) — ชั้นสูงสุดที่เริ่มแล้วและยังไม่หมด */
export function effectivePlanFromSubscriptions(subscriptions, nowMs = Date.now()) {
  const live = (Array.isArray(subscriptions) ? subscriptions : []).filter(
    s => s && s.status === 'active' && Number(s.startsAtMs) <= nowMs && Number(s.expiresAtMs) > nowMs
  );
  if (!live.length) return null;
  return live.sort((a, b) => PLAN_RANK[b.planId] - PLAN_RANK[a.planId] || Number(b.expiresAtMs) - Number(a.expiresAtMs))[0];
}

/**
 * สรุปแพ็กของผู้ใช้หนึ่งคนจากทุกเซิร์ฟเวอร์ สำหรับบัตรสมาชิก/เช็กออเดอร์ (pure)
 * เลือกแพ็กชั้นสูงสุดที่เริ่มแล้วและยังไม่หมดอายุ ถ้าชั้นเท่ากันเอาอันที่หมดช้าที่สุด
 * ไม่มีแพ็กจ่ายเงินที่ยังใช้ได้ = สมาชิกทั่วไป ไม่มีวันหมดอายุ (ไม่แต่งวันขึ้นมา)
 * subscriptions: รูปแบบ mapRow (planId/status/startsAtMs/expiresAtMs/guildId)
 */
export function summarizeUserPlan(subscriptions, nowMs = Date.now()) {
  const live = (Array.isArray(subscriptions) ? subscriptions : [])
    .filter(s => s && s.status === 'active' && Number(s.startsAtMs) <= nowMs && Number(s.expiresAtMs) > nowMs)
    .sort((a, b) => PLAN_RANK[b.planId] - PLAN_RANK[a.planId] || Number(b.expiresAtMs) - Number(a.expiresAtMs));
  const queued = (Array.isArray(subscriptions) ? subscriptions : [])
    .filter(s => s && s.status === 'active' && Number(s.startsAtMs) > nowMs)
    .sort((a, b) => Number(a.startsAtMs) - Number(b.startsAtMs))[0] || null;
  const current = live[0] || null;
  if (!current) {
    return {
      planId: 'free',
      planName: 'Free',
      memberLabelTh: 'สมาชิกทั่วไป',
      isPaid: false,
      guildId: '',
      startsAt: null,
      expiresAt: null,
      daysLeft: 0,
      storeDiscountPercent: 0,
      queuedPlanId: queued ? queued.planId : null,
      queuedStartsAt: queued ? queued.startsAt : null
    };
  }
  const plan = getPlan(current.planId) || PLAN_CATALOG.free;
  return {
    planId: plan.id,
    planName: plan.name,
    memberLabelTh: `สมาชิก ${plan.name}`,
    isPaid: true,
    guildId: String(current.guildId || ''),
    startsAt: current.startsAt || iso(Number(current.startsAtMs)),
    expiresAt: current.expiresAt || iso(Number(current.expiresAtMs)),
    daysLeft: Math.max(0, Math.ceil((Number(current.expiresAtMs) - nowMs) / DAY_MS)),
    storeDiscountPercent: plan.entitlements.storeDiscountPercent,
    queuedPlanId: queued ? queued.planId : null,
    queuedStartsAt: queued ? queued.startsAt : null
  };
}

/**
 * ข้อมูลแพ็กที่ผูกกับออเดอร์หนึ่งใบ สำหรับหน้าเช็กออเดอร์/ประวัติคำสั่งซื้อ (pure)
 * order: { productId, items, status } subscription: แถวที่ source_order_ref ตรงออเดอร์ (ถ้ามี)
 * คืน null ถ้าออเดอร์นี้ไม่มีสินค้าแพ็กเลย
 */
export function planInfoForOrder(order, subscription = null, nowMs = Date.now()) {
  const productIds = [
    String(order?.productId || ''),
    ...(Array.isArray(order?.items) ? order.items.map(i => String(i?.productId || '')) : [])
  ];
  const plan = productIds.map(id => resolvePlanByProductId(id)).find(Boolean)
    || (subscription ? getPlan(subscription.planId) : null);
  if (!plan) return null;
  if (!subscription) {
    return {
      planId: plan.id,
      planName: plan.name,
      memberLabelTh: `สมาชิก ${plan.name}`,
      state: 'pending_activation',
      stateLabelTh: 'จ่ายครบแล้วระบบจะเปิดสิทธิ์แพ็กให้อัตโนมัติ',
      guildId: '',
      startsAt: null,
      expiresAt: null,
      daysLeft: 0
    };
  }
  const startsAtMs = Number(subscription.startsAtMs ?? Date.parse(subscription.startsAt || ''));
  const expiresAtMs = Number(subscription.expiresAtMs ?? Date.parse(subscription.expiresAt || ''));
  let state = 'active';
  let stateLabelTh = 'สิทธิ์แพ็กกำลังใช้งาน';
  if (subscription.status === 'revoked') { state = 'revoked'; stateLabelTh = 'สิทธิ์แพ็กถูกเพิกถอนแล้ว'; }
  else if (subscription.status === 'extended') { state = 'extended'; stateLabelTh = 'ต่ออายุแพ็กแล้ว วันหมดอายุเลื่อนออกไปตามรอบที่ซื้อเพิ่ม'; }
  else if (Number.isFinite(startsAtMs) && startsAtMs > nowMs) { state = 'queued'; stateLabelTh = 'แพ็กเข้าคิว จะเริ่มนับเมื่อแพ็กปัจจุบันหมดอายุ'; }
  else if (Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs) { state = 'expired'; stateLabelTh = 'แพ็กหมดอายุแล้ว'; }
  return {
    planId: plan.id,
    planName: plan.name,
    memberLabelTh: `สมาชิก ${plan.name}`,
    state,
    stateLabelTh,
    guildId: String(subscription.guildId || ''),
    startsAt: subscription.startsAt || null,
    expiresAt: subscription.expiresAt || null,
    daysLeft: Number.isFinite(expiresAtMs) ? Math.max(0, Math.ceil((expiresAtMs - nowMs) / DAY_MS)) : 0
  };
}

function mapRow(r) {
  if (!r) return null;
  return {
    id: Number(r.id),
    discordUserId: String(r.discord_user_id),
    guildId: String(r.guild_id),
    planId: String(r.plan_id),
    status: String(r.status),
    startsAt: String(r.starts_at),
    expiresAt: String(r.expires_at),
    startsAtMs: Date.parse(r.starts_at),
    expiresAtMs: Date.parse(r.expires_at),
    sourceOrderRef: String(r.source_order_ref),
    aiQuotaAppliedAt: String(r.ai_quota_applied_at || ''),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at)
  };
}

export function createPlanManager(db) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createPlanManager ต้องได้รับ db (node:sqlite)');
  db.exec(`
    CREATE TABLE IF NOT EXISTS plan_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      discord_user_id TEXT NOT NULL,
      guild_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      starts_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      source_order_ref TEXT NOT NULL UNIQUE,
      ai_quota_applied_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_plan_subs_user_guild ON plan_subscriptions(discord_user_id, guild_id, status);
    CREATE INDEX IF NOT EXISTS idx_plan_subs_expiring ON plan_subscriptions(status, expires_at);
  `);

  function rowsFor(discordUserId, guildId) {
    return db
      .prepare('SELECT * FROM plan_subscriptions WHERE discord_user_id = ? AND guild_id = ? ORDER BY expires_at ASC')
      .all(String(discordUserId), String(guildId))
      .map(mapRow);
  }

  function getSubscriptionByOrder(orderRef) {
    const ref = String(orderRef || '').trim();
    if (!ref) return null;
    return mapRow(db.prepare('SELECT * FROM plan_subscriptions WHERE source_order_ref = ?').get(ref));
  }

  function listSubscriptions(discordUserId, { guildId = '' } = {}) {
    const uid = String(discordUserId || '').trim();
    if (!DISCORD_ID_RE.test(uid)) return [];
    const rows = guildId
      ? db.prepare('SELECT * FROM plan_subscriptions WHERE discord_user_id = ? AND guild_id = ? ORDER BY expires_at DESC').all(uid, String(guildId))
      : db.prepare('SELECT * FROM plan_subscriptions WHERE discord_user_id = ? ORDER BY expires_at DESC').all(uid);
    return rows.map(mapRow);
  }

  function activeGuildCount(discordUserId, nowMs) {
    const row = db
      .prepare(
        `SELECT COUNT(DISTINCT guild_id) AS cnt FROM plan_subscriptions
         WHERE discord_user_id = ? AND status = 'active' AND expires_at > ?`
      )
      .get(String(discordUserId), iso(nowMs));
    return Number(row?.cnt || 0);
  }

  /**
   * เปิดสิทธิ์จากออเดอร์ที่จ่ายครบแล้ว — เรียกซ้ำด้วย order เดิมปลอดภัย (idempotent)
   * order: ออเดอร์รูปแบบเดียวกับ getOrderRaw ใน lib/store.js
   *   { ref, productId, status, price, paidAmount, discordUserId, giftDiscordId, guildId, note, refundedAt, paymentPlan }
   * คืน { activated, duplicate, mode, subscription, plan, aiQuota, aiQuotaPending }
   * coordinator ต้องเอา aiQuota ไปเรียก aiQuotaManager.activatePlan(guildId, aiQuota)
   * เฉพาะเมื่อ aiQuotaPending เป็น true แล้วเรียก markAiQuotaApplied(subscription.id)
   * (แพ็กเข้าคิวจะ aiQuotaPending เมื่อถึงวันเริ่ม ผ่าน listPendingAiQuota)
   */
  function activateFromOrder({ order, discordUserId = '', guildId = '', nowMs = Date.now() } = {}) {
    if (!order || !String(order.ref || '').trim()) throw planError('missing_order', 'ไม่พบออเดอร์สำหรับเปิดแพ็ก');
    const orderRef = String(order.ref).trim();
    const plan = resolvePlanByProductId(order.productId);
    if (!plan) throw planError('not_a_plan', 'สินค้าในออเดอร์นี้ไม่ใช่แพ็กสมาชิก');

    const ownerId = String(discordUserId || order.giftDiscordId || order.discordUserId || '').trim();
    const cleanGuildId = String(guildId || order.guildId || extractGuildIdFromOrder(order) || '').trim();

    const existing = getSubscriptionByOrder(orderRef);
    if (existing) {
      if (existing.discordUserId !== ownerId || existing.guildId !== cleanGuildId) {
        throw planError('order_already_used', 'ออเดอร์นี้ถูกใช้เปิดแพ็กให้บัญชี/เซิร์ฟเวอร์อื่นไปแล้ว');
      }
      return {
        activated: false,
        duplicate: true,
        mode: 'duplicate',
        subscription: existing,
        plan: getPlan(existing.planId),
        aiQuota: planAiQuota(existing.planId),
        aiQuotaPending: !existing.aiQuotaAppliedAt && existing.startsAtMs <= nowMs && existing.status === 'active'
      };
    }

    const status = String(order.status || '').trim().toLowerCase();
    if (order.refundedAt) throw planError('order_refunded', 'ออเดอร์นี้ถูกคืนเงินแล้ว เปิดแพ็กไม่ได้');
    if (status !== 'paid' && status !== 'delivered') {
      throw planError('order_not_paid', 'เปิดแพ็กได้เฉพาะออเดอร์ที่ชำระเงินสำเร็จแล้วเท่านั้น');
    }
    // ผ่อนจ่าย/มัดจำที่ยังจ่ายไม่ครบห้ามเปิดสิทธิ์เต็ม — price คือยอดสุทธิหลังคูปองในระบบเดิม
    const price = Math.max(0, Number(order.price) || 0);
    const paid = Math.max(0, Number(order.paidAmount) || 0);
    if (price <= 0 || paid < price - 0.01) {
      throw planError('order_underpaid', 'ออเดอร์นี้ยังชำระไม่ครบ เปิดแพ็กไม่ได้');
    }
    if (!DISCORD_ID_RE.test(ownerId)) throw planError('missing_user', 'ต้องมี Discord ID ของผู้รับแพ็กก่อนเปิดสิทธิ์');
    if (!DISCORD_ID_RE.test(cleanGuildId)) {
      throw planError('missing_guild', 'ต้องระบุรหัสเซิร์ฟเวอร์ที่จะใช้แพ็ก (ตัวเลข 15–22 หลัก)');
    }

    const current = rowsFor(ownerId, cleanGuildId);
    const hasActiveHere = current.some(s => s.status === 'active' && s.expiresAtMs > nowMs);
    if (!hasActiveHere && activeGuildCount(ownerId, nowMs) >= plan.entitlements.guildLimit) {
      throw planError(
        'guild_limit',
        `แพ็ก ${plan.name} ใช้ได้พร้อมกันสูงสุด ${plan.entitlements.guildLimit} เซิร์ฟเวอร์ — รอแพ็กเดิมหมดอายุหรืออัปเกรดแพ็กก่อน`
      );
    }

    const window_ = computeStackedWindow(current, plan.id, nowMs);
    const nowIso = iso(nowMs);
    let subscription;
    db.exec('BEGIN IMMEDIATE');
    try {
      // กันแข่งกันเปิดซ้ำ: เช็ก order ซ้ำอีกครั้งใน transaction
      const raced = getSubscriptionByOrder(orderRef);
      if (raced) {
        db.exec('COMMIT');
        return {
          activated: false,
          duplicate: true,
          mode: 'duplicate',
          subscription: raced,
          plan: getPlan(raced.planId),
          aiQuota: planAiQuota(raced.planId),
          aiQuotaPending: !raced.aiQuotaAppliedAt && raced.startsAtMs <= nowMs && raced.status === 'active'
        };
      }
      if (window_.mode === 'extend' && window_.extendTarget) {
        // ต่ออายุแถวเดิม แต่ต้องผูก order ใหม่ไว้กันใช้ซ้ำ — เก็บเป็นแถวประวัติสถานะ 'extended'
        // ชี้ช่วงเวลาที่ซื้อเพิ่ม ส่วนสิทธิ์จริงอยู่แถวหลักที่ถูกขยายวันหมดอายุ
        db.prepare('UPDATE plan_subscriptions SET expires_at = ?, updated_at = ? WHERE id = ?')
          .run(iso(window_.expiresAtMs), nowIso, window_.extendTarget.id);
        db.prepare(
          `INSERT INTO plan_subscriptions
             (discord_user_id, guild_id, plan_id, status, starts_at, expires_at, source_order_ref, ai_quota_applied_at, created_at, updated_at)
           VALUES (?, ?, ?, 'extended', ?, ?, ?, ?, ?, ?)`
        ).run(
          ownerId, cleanGuildId, plan.id,
          iso(window_.extendTarget.expiresAtMs), iso(window_.expiresAtMs), orderRef,
          nowIso, nowIso, nowIso
        );
        subscription = mapRow(db.prepare('SELECT * FROM plan_subscriptions WHERE id = ?').get(window_.extendTarget.id));
      } else {
        const info = db.prepare(
          `INSERT INTO plan_subscriptions
             (discord_user_id, guild_id, plan_id, status, starts_at, expires_at, source_order_ref, created_at, updated_at)
           VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?)`
        ).run(ownerId, cleanGuildId, plan.id, iso(window_.startsAtMs), iso(window_.expiresAtMs), orderRef, nowIso, nowIso);
        subscription = mapRow(db.prepare('SELECT * FROM plan_subscriptions WHERE id = ?').get(Number(info.lastInsertRowid)));
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }

    return {
      activated: true,
      duplicate: false,
      mode: window_.mode,
      subscription,
      plan,
      aiQuota: planAiQuota(plan.id),
      // ต่ออายุไม่รีเซ็ตโควตา AI กลางรอบ (กันปั่นโทเคน) — รอบโควตาเดิมเดินต่อ
      aiQuotaPending: window_.mode !== 'extend' && subscription.startsAtMs <= nowMs
    };
  }

  /** สิทธิ์ที่มีผลจริงของผู้ใช้ใน guild นี้ — ไม่มีแพ็กจ่ายเงิน = Free เสมอ ไม่ throw */
  function getEffectivePlan({ discordUserId = '', guildId = '', nowMs = Date.now() } = {}) {
    const uid = String(discordUserId || '').trim();
    const gid = String(guildId || '').trim();
    const subs = DISCORD_ID_RE.test(uid) && DISCORD_ID_RE.test(gid) ? rowsFor(uid, gid) : [];
    const live = effectivePlanFromSubscriptions(subs, nowMs);
    const plan = live ? getPlan(live.planId) : PLAN_CATALOG.free;
    const queued = subs
      .filter(s => s.status === 'active' && s.startsAtMs > nowMs)
      .sort((a, b) => a.startsAtMs - b.startsAtMs)[0] || null;
    return {
      planId: plan.id,
      plan,
      isPaid: Boolean(live),
      subscription: live,
      queuedSubscription: queued,
      entitlements: { ...plan.entitlements },
      expiresAt: live ? live.expiresAt : null,
      daysLeft: live ? Math.max(0, Math.ceil((live.expiresAtMs - nowMs) / DAY_MS)) : 0
    };
  }

  /**
   * เช็กโควตาเชิงจำนวน เช่น templateSlots / scheduledEmbedSlots / promoSlots / guildLimit
   * คืน { allowed, limit, used, remaining, planId, reasonTh }
   */
  function checkLimit({ discordUserId = '', guildId = '', key, currentUsage = 0, nowMs = Date.now() } = {}) {
    const eff = getEffectivePlan({ discordUserId, guildId, nowMs });
    const limit = Number(eff.entitlements[key]);
    if (!Number.isFinite(limit)) throw planError('unknown_entitlement', `ไม่รู้จักสิทธิ์ ${key}`);
    const used = Math.max(0, Math.floor(Number(currentUsage) || 0));
    const allowed = used < limit;
    return {
      allowed,
      limit,
      used,
      remaining: Math.max(0, limit - used),
      planId: eff.planId,
      reasonTh: allowed
        ? ''
        : `แพ็ก ${eff.plan.name} ใช้สิทธิ์นี้ได้สูงสุด ${limit} รายการ — อัปเกรดแพ็กเพื่อเพิ่มโควตา`
    };
  }

  /** rate ค่าคอมฯ ที่ใช้จริง = max(rate ตาม tier ตัวแทนเดิม, พื้นขั้นต่ำของแพ็ก) */
  function affiliateRateFor({ discordUserId = '', guildId = '', tierRatePercent = 5, nowMs = Date.now() } = {}) {
    const eff = getEffectivePlan({ discordUserId, guildId, nowMs });
    return Math.max(Number(tierRatePercent) || 0, eff.entitlements.affiliateRatePercent);
  }

  /** ส่วนลดร้านที่ใช้จริง = ตัวมากสุดระหว่างแพ็กกับ loyalty VIP ไม่บวกซ้อน */
  function storeDiscountFor({ discordUserId = '', guildId = '', loyaltyDiscountPercent = 0, nowMs = Date.now() } = {}) {
    const eff = getEffectivePlan({ discordUserId, guildId, nowMs });
    return Math.max(Number(loyaltyDiscountPercent) || 0, eff.entitlements.storeDiscountPercent);
  }

  /** แพ็กที่เริ่มมีผลแล้วแต่ยังไม่ได้ตั้งโควตา AI (รวมแพ็กเข้าคิวที่ถึงวันเริ่ม) */
  function listPendingAiQuota(nowMs = Date.now()) {
    return db
      .prepare(
        `SELECT * FROM plan_subscriptions
         WHERE status = 'active' AND ai_quota_applied_at = '' AND starts_at <= ? AND expires_at > ?
         ORDER BY starts_at ASC`
      )
      .all(iso(nowMs), iso(nowMs))
      .map(mapRow)
      .map(subscription => ({ subscription, aiQuota: planAiQuota(subscription.planId) }));
  }

  function markAiQuotaApplied(subscriptionId, nowMs = Date.now()) {
    const info = db
      .prepare("UPDATE plan_subscriptions SET ai_quota_applied_at = ?, updated_at = ? WHERE id = ? AND ai_quota_applied_at = ''")
      .run(iso(nowMs), iso(nowMs), Number(subscriptionId));
    return info.changes > 0;
  }

  /** กวาดแพ็กหมดอายุ -> status 'expired' คืนรายการที่เพิ่งหมด (ไว้แจ้งเตือน/ลดโควตา AI กลับ Free) */
  function expireSweep(nowMs = Date.now()) {
    const due = db
      .prepare("SELECT * FROM plan_subscriptions WHERE status = 'active' AND expires_at <= ?")
      .all(iso(nowMs))
      .map(mapRow);
    if (due.length) {
      db.prepare("UPDATE plan_subscriptions SET status = 'expired', updated_at = ? WHERE status = 'active' AND expires_at <= ?")
        .run(iso(nowMs), iso(nowMs));
    }
    return due;
  }

  /** แพ็กใกล้หมดอายุภายใน days วัน (ไว้ส่งเตือนต่ออายุ) */
  function listExpiringSoon(days = 3, nowMs = Date.now()) {
    const until = iso(nowMs + Math.max(1, Math.floor(Number(days) || 3)) * DAY_MS);
    return db
      .prepare("SELECT * FROM plan_subscriptions WHERE status = 'active' AND starts_at <= ? AND expires_at > ? AND expires_at <= ? ORDER BY expires_at ASC")
      .all(iso(nowMs), iso(nowMs), until)
      .map(mapRow);
  }

  /** เพิกถอนสิทธิ์จากออเดอร์ที่คืนเงิน — คืน subscription ที่ถูกเพิกถอน หรือ null */
  function revokeByOrderRef(orderRef, nowMs = Date.now()) {
    const sub = getSubscriptionByOrder(orderRef);
    if (!sub || sub.status === 'revoked') return null;
    if (sub.status === 'extended') {
      // ออเดอร์ต่ออายุถูกคืนเงิน: หดวันหมดอายุแถวหลักกลับเท่าที่ออเดอร์นี้เคยเพิ่ม
      const addedMs = sub.expiresAtMs - sub.startsAtMs;
      const main = rowsFor(sub.discordUserId, sub.guildId)
        .filter(s => s.status === 'active' && s.planId === sub.planId)
        .sort((a, b) => b.expiresAtMs - a.expiresAtMs)[0];
      if (main && addedMs > 0) {
        const shrunk = Math.max(nowMs, main.expiresAtMs - addedMs);
        db.prepare('UPDATE plan_subscriptions SET expires_at = ?, updated_at = ? WHERE id = ?')
          .run(iso(shrunk), iso(nowMs), main.id);
      }
    }
    db.prepare("UPDATE plan_subscriptions SET status = 'revoked', updated_at = ? WHERE id = ?").run(iso(nowMs), sub.id);
    return { ...sub, status: 'revoked' };
  }

  /** สรุปแพ็กของผู้ใช้จากทุกเซิร์ฟเวอร์ สำหรับบัตรสมาชิก (ไม่มี guild ก็ตอบได้) */
  function getUserPlanSummary(discordUserId, nowMs = Date.now()) {
    return summarizeUserPlan(listSubscriptions(discordUserId), nowMs);
  }

  return {
    activateFromOrder,
    getEffectivePlan,
    getUserPlanSummary,
    checkLimit,
    affiliateRateFor,
    storeDiscountFor,
    listSubscriptions,
    getSubscriptionByOrder,
    listPendingAiQuota,
    markAiQuotaApplied,
    expireSweep,
    listExpiringSoon,
    revokeByOrderRef
  };
}
