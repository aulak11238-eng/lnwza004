import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  PLAN_CATALOG,
  computeStackedWindow,
  createPlanManager,
  effectivePlanFromSubscriptions,
  getPlan,
  listPlans,
  planAiQuota,
  planProductCatalog,
  resolvePlanByProductId
} from './plans.js';
import { AI_PLAN_PRESETS } from './aiQuota.js';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.parse('2026-12-21T00:00:00+07:00');
const USER = '111111111111111111';
const USER2 = '222222222222222222';
const GUILD = '333333333333333333';
const GUILD2 = '444444444444444444';
const GUILD3 = '555555555555555555';
const GUILD4 = '666666666666666666';

function freshManager() {
  return createPlanManager(new DatabaseSync(':memory:'));
}

function planOrder(overrides = {}) {
  return {
    ref: 'MVV-PLAN-1',
    productId: 'plan_pro_30d',
    status: 'paid',
    price: 149,
    paidAmount: 149,
    discordUserId: USER,
    guildId: GUILD,
    ...overrides
  };
}

test('แคตตาล็อก: Free / Pro 149 / Studio 399 ระยะ 30 วัน สิทธิ์เพิ่มขึ้นตามชั้น', () => {
  assert.equal(PLAN_CATALOG.free.priceThb, 0);
  assert.equal(PLAN_CATALOG.pro.priceThb, 149);
  assert.equal(PLAN_CATALOG.studio.priceThb, 399);
  assert.equal(PLAN_CATALOG.pro.durationDays, 30);
  assert.equal(PLAN_CATALOG.studio.durationDays, 30);
  // Free ต้องตรงโควตา AI ฟรีเดิมเป๊ะ ไม่แอบเปลี่ยนของที่แจกอยู่
  assert.equal(PLAN_CATALOG.free.entitlements.aiMonthlyTokens, AI_PLAN_PRESETS.free.monthlyTokenLimit);
  assert.equal(PLAN_CATALOG.free.entitlements.aiMaxOutputTokens, AI_PLAN_PRESETS.free.maxOutputTokens);
  for (const key of ['aiMonthlyTokens', 'guildLimit', 'templateSlots', 'scheduledEmbedSlots', 'promoSlots', 'affiliateRatePercent']) {
    assert.ok(PLAN_CATALOG.pro.entitlements[key] > PLAN_CATALOG.free.entitlements[key], key);
    assert.ok(PLAN_CATALOG.studio.entitlements[key] > PLAN_CATALOG.pro.entitlements[key], key);
  }
  assert.equal(listPlans().length, 3);
  assert.equal(getPlan('PRO').id, 'pro');
  assert.equal(getPlan('ไม่มี'), null);
});

test('สินค้าซื้อได้จริง: productId ผูกกลับเป็นแพ็ก และแถว seed เข้าร้านรูปแบบเดิม', () => {
  assert.equal(resolvePlanByProductId('plan_pro_30d').id, 'pro');
  assert.equal(resolvePlanByProductId('plan_studio_30d').id, 'studio');
  assert.equal(resolvePlanByProductId('ai_pro_250k'), null);
  const rows = planProductCatalog();
  assert.deepEqual(rows.map(r => [r.id, r.price]), [['plan_pro_30d', 149], ['plan_studio_30d', 399]]);
  for (const row of rows) {
    assert.equal(row.unlimited, true);
    assert.deepEqual(row.items, []);
    assert.ok(row.title && row.description && row.badge);
  }
  assert.deepEqual(planAiQuota('pro'), {
    code: 'plan_pro',
    name: 'Pro Plan AI (100,000 โทเคน/เดือน)',
    monthlyTokenLimit: 100_000,
    maxOutputTokens: 750
  });
});

test('เปิดสิทธิ์หลังจ่ายครบ: effective plan + โควตา AI รอตั้งค่า', () => {
  const plans = freshManager();
  const out = plans.activateFromOrder({ order: planOrder(), nowMs: T0 });
  assert.equal(out.activated, true);
  assert.equal(out.mode, 'new');
  assert.equal(out.aiQuotaPending, true);
  assert.equal(out.subscription.expiresAtMs, T0 + 30 * DAY);

  const eff = plans.getEffectivePlan({ discordUserId: USER, guildId: GUILD, nowMs: T0 + DAY });
  assert.equal(eff.planId, 'pro');
  assert.equal(eff.isPaid, true);
  assert.equal(eff.daysLeft, 29);
  assert.equal(eff.entitlements.aiMonthlyTokens, 100_000);

  const pending = plans.listPendingAiQuota(T0 + DAY);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].aiQuota.monthlyTokenLimit, 100_000);
  assert.equal(plans.markAiQuotaApplied(out.subscription.id, T0 + DAY), true);
  assert.equal(plans.markAiQuotaApplied(out.subscription.id, T0 + DAY), false);
  assert.equal(plans.listPendingAiQuota(T0 + DAY).length, 0);
});

test('กันเปิดซ้ำด้วย order id: เรียกซ้ำคืนรายการเดิม ไม่ขยายวัน ไม่เปิดให้คนอื่น', () => {
  const plans = freshManager();
  const first = plans.activateFromOrder({ order: planOrder(), nowMs: T0 });
  const again = plans.activateFromOrder({ order: planOrder(), nowMs: T0 + 5 * DAY });
  assert.equal(again.activated, false);
  assert.equal(again.duplicate, true);
  assert.equal(again.subscription.id, first.subscription.id);
  assert.equal(again.subscription.expiresAtMs, T0 + 30 * DAY);
  assert.equal(plans.listSubscriptions(USER).length, 1);
  assert.throws(
    () => plans.activateFromOrder({ order: planOrder({ discordUserId: USER2 }), nowMs: T0 }),
    err => err.code === 'order_already_used'
  );
});

test('เปิดไม่ได้ถ้ายังไม่จ่าย / จ่ายไม่ครบ / มัดจำค้าง / คืนเงิน / ไม่ใช่สินค้าแพ็ก / ไม่มี guild', () => {
  const plans = freshManager();
  const cases = [
    [{ status: 'pending_payment', paidAmount: 0 }, 'order_not_paid'],
    [{ status: 'pending_review', paidAmount: 149 }, 'order_not_paid'],
    [{ paidAmount: 74.5, paymentPlan: 'deposit', depositPaid: true }, 'order_underpaid'],
    [{ refundedAt: '2026-12-21T01:00:00+07:00' }, 'order_refunded'],
    [{ productId: 'studio_card_set', price: 69, paidAmount: 69 }, 'not_a_plan'],
    [{ guildId: '', note: 'ไม่มีเลขเซิร์ฟ' }, 'missing_guild'],
    [{ discordUserId: '' }, 'missing_user']
  ];
  cases.forEach(([overrides, code], i) => {
    assert.throws(
      () => plans.activateFromOrder({ order: planOrder({ ref: `MVV-X-${i}`, ...overrides }), nowMs: T0 }),
      err => err.code === code,
      code
    );
  });
  // จ่ายด้วยคูปองจนยอดสุทธิลดลง แต่ paidAmount ครบตาม price สุทธิ = เปิดได้
  const discounted = plans.activateFromOrder({
    order: planOrder({ ref: 'MVV-COUPON', price: 134.1, paidAmount: 134.1, couponCode: 'WELCOME10' }),
    nowMs: T0
  });
  assert.equal(discounted.activated, true);
});

test('guild จากหมายเหตุออเดอร์และผู้รับของขวัญใช้เปิดสิทธิ์ได้', () => {
  const plans = freshManager();
  const out = plans.activateFromOrder({
    order: planOrder({ ref: 'MVV-GIFT', guildId: '', note: `เซิร์ฟ ${GUILD2}`, giftDiscordId: USER2 }),
    nowMs: T0
  });
  assert.equal(out.subscription.discordUserId, USER2);
  assert.equal(out.subscription.guildId, GUILD2);
});

test('ต่ออายุแพ็กเดิม: ขยายจากวันหมดอายุเดิม ไม่เสียวันที่เหลือ และไม่รีเซ็ตโควตา AI', () => {
  const plans = freshManager();
  plans.activateFromOrder({ order: planOrder(), nowMs: T0 });
  const renew = plans.activateFromOrder({ order: planOrder({ ref: 'MVV-PLAN-2' }), nowMs: T0 + 10 * DAY });
  assert.equal(renew.mode, 'extend');
  assert.equal(renew.subscription.expiresAtMs, T0 + 60 * DAY);
  assert.equal(renew.aiQuotaPending, false);
  // order ต่ออายุใช้ซ้ำไม่ได้เช่นกัน
  const dup = plans.activateFromOrder({ order: planOrder({ ref: 'MVV-PLAN-2' }), nowMs: T0 + 11 * DAY });
  assert.equal(dup.duplicate, true);
  assert.equal(plans.getEffectivePlan({ discordUserId: USER, guildId: GUILD, nowMs: T0 + 45 * DAY }).planId, 'pro');
});

test('ซ้อนแพ็ก: อัปเกรดเริ่มทันที ดาวน์เกรดเข้าคิวหลังแพ็กสูงหมด', () => {
  const plans = freshManager();
  plans.activateFromOrder({ order: planOrder(), nowMs: T0 });
  const upgrade = plans.activateFromOrder({
    order: planOrder({ ref: 'MVV-STUDIO-1', productId: 'plan_studio_30d', price: 399, paidAmount: 399 }),
    nowMs: T0 + 5 * DAY
  });
  assert.equal(upgrade.mode, 'upgrade');
  assert.equal(plans.getEffectivePlan({ discordUserId: USER, guildId: GUILD, nowMs: T0 + 6 * DAY }).planId, 'studio');
  // Studio หมดที่ T0+35d, Pro เดิมหมด T0+30d ไปแล้ว จึงตกกลับ Free
  assert.equal(plans.getEffectivePlan({ discordUserId: USER, guildId: GUILD, nowMs: T0 + 36 * DAY }).planId, 'free');

  const plans2 = freshManager();
  plans2.activateFromOrder({
    order: planOrder({ ref: 'MVV-STUDIO-2', productId: 'plan_studio_30d', price: 399, paidAmount: 399 }),
    nowMs: T0
  });
  const queued = plans2.activateFromOrder({ order: planOrder({ ref: 'MVV-PRO-QUEUED' }), nowMs: T0 + DAY });
  assert.equal(queued.mode, 'queued');
  assert.equal(queued.subscription.startsAtMs, T0 + 30 * DAY);
  assert.equal(queued.subscription.expiresAtMs, T0 + 60 * DAY);
  assert.equal(queued.aiQuotaPending, false);
  const during = plans2.getEffectivePlan({ discordUserId: USER, guildId: GUILD, nowMs: T0 + 2 * DAY });
  assert.equal(during.planId, 'studio');
  assert.equal(during.queuedSubscription.planId, 'pro');
  // ถึงคิว Pro: โผล่ในรายการรอตั้งโควตา AI และ effective เปลี่ยนเป็น Pro
  assert.equal(plans2.getEffectivePlan({ discordUserId: USER, guildId: GUILD, nowMs: T0 + 31 * DAY }).planId, 'pro');
  const pending = plans2.listPendingAiQuota(T0 + 31 * DAY);
  assert.ok(pending.some(p => p.subscription.planId === 'pro'));
});

test('computeStackedWindow / effectivePlanFromSubscriptions (pure)', () => {
  const existing = [{ planId: 'pro', status: 'active', startsAtMs: T0, expiresAtMs: T0 + 30 * DAY }];
  assert.equal(computeStackedWindow(existing, 'pro', T0 + DAY).mode, 'extend');
  assert.equal(computeStackedWindow(existing, 'studio', T0 + DAY).mode, 'upgrade');
  assert.equal(computeStackedWindow([], 'pro', T0).mode, 'new');
  assert.equal(effectivePlanFromSubscriptions(existing, T0 + 31 * DAY), null);
  assert.equal(effectivePlanFromSubscriptions(existing, T0 + DAY).planId, 'pro');
});

test('หมดอายุ: effective ตกกลับ Free, expireSweep กวาดครั้งเดียว, เตือนใกล้หมด', () => {
  const plans = freshManager();
  plans.activateFromOrder({ order: planOrder(), nowMs: T0 });
  assert.equal(plans.listExpiringSoon(3, T0 + 28 * DAY).length, 1);
  assert.equal(plans.listExpiringSoon(3, T0 + 20 * DAY).length, 0);
  const swept = plans.expireSweep(T0 + 31 * DAY);
  assert.equal(swept.length, 1);
  assert.equal(plans.expireSweep(T0 + 32 * DAY).length, 0);
  const eff = plans.getEffectivePlan({ discordUserId: USER, guildId: GUILD, nowMs: T0 + 31 * DAY });
  assert.equal(eff.planId, 'free');
  assert.equal(eff.isPaid, false);
  assert.equal(eff.entitlements.aiMonthlyTokens, 5_000);
  // ซื้อใหม่หลังหมดอายุเริ่มนับจากวันนี้ ไม่ใช่ต่อจากของเก่า
  const rebuy = plans.activateFromOrder({ order: planOrder({ ref: 'MVV-PLAN-3' }), nowMs: T0 + 40 * DAY });
  assert.equal(rebuy.mode, 'new');
  assert.equal(rebuy.subscription.expiresAtMs, T0 + 70 * DAY);
});

test('guildLimit: Pro ถือได้ 3 เซิร์ฟพร้อมกัน เซิร์ฟที่ 4 ถูกกัน แต่ต่ออายุเซิร์ฟเดิมได้', () => {
  const plans = freshManager();
  [GUILD, GUILD2, GUILD3].forEach((guildId, i) => {
    plans.activateFromOrder({ order: planOrder({ ref: `MVV-G-${i}`, guildId }), nowMs: T0 });
  });
  assert.throws(
    () => plans.activateFromOrder({ order: planOrder({ ref: 'MVV-G-4', guildId: GUILD4 }), nowMs: T0 }),
    err => err.code === 'guild_limit'
  );
  const renew = plans.activateFromOrder({ order: planOrder({ ref: 'MVV-G-RENEW', guildId: GUILD }), nowMs: T0 + DAY });
  assert.equal(renew.mode, 'extend');
  // Studio limit สูงกว่า เปิดเซิร์ฟที่ 4 ด้วย Studio ได้
  const studio = plans.activateFromOrder({
    order: planOrder({ ref: 'MVV-G-STUDIO', guildId: GUILD4, productId: 'plan_studio_30d', price: 399, paidAmount: 399 }),
    nowMs: T0
  });
  assert.equal(studio.activated, true);
});

test('checkLimit / affiliate floor / ส่วนลดร้านไม่บวกซ้อน loyalty', () => {
  const plans = freshManager();
  const freeCheck = plans.checkLimit({ discordUserId: USER, guildId: GUILD, key: 'templateSlots', currentUsage: 3, nowMs: T0 });
  assert.equal(freeCheck.allowed, false);
  assert.equal(freeCheck.limit, 3);
  plans.activateFromOrder({ order: planOrder(), nowMs: T0 });
  const proCheck = plans.checkLimit({ discordUserId: USER, guildId: GUILD, key: 'templateSlots', currentUsage: 3, nowMs: T0 });
  assert.equal(proCheck.allowed, true);
  assert.equal(proCheck.remaining, 17);
  assert.throws(
    () => plans.checkLimit({ discordUserId: USER, guildId: GUILD, key: 'ไม่มีสิทธิ์นี้', nowMs: T0 }),
    err => err.code === 'unknown_entitlement'
  );
  // affiliate: tier เดิม 5% ถูกยกเป็นพื้น Pro 7% แต่ tier Gold 10% ยังชนะ
  assert.equal(plans.affiliateRateFor({ discordUserId: USER, guildId: GUILD, tierRatePercent: 5, nowMs: T0 }), 7);
  assert.equal(plans.affiliateRateFor({ discordUserId: USER, guildId: GUILD, tierRatePercent: 10, nowMs: T0 }), 10);
  // ส่วนลด: Pro 3% vs loyalty Diamond 8% ใช้ตัวมากสุด ไม่ใช่ 11%
  assert.equal(plans.storeDiscountFor({ discordUserId: USER, guildId: GUILD, loyaltyDiscountPercent: 8, nowMs: T0 }), 8);
  assert.equal(plans.storeDiscountFor({ discordUserId: USER, guildId: GUILD, loyaltyDiscountPercent: 0, nowMs: T0 }), 3);
});

test('คืนเงิน: revokeByOrderRef เพิกถอนสิทธิ์ และออเดอร์ต่ออายุที่คืนเงินหดวันกลับ', () => {
  const plans = freshManager();
  plans.activateFromOrder({ order: planOrder(), nowMs: T0 });
  plans.activateFromOrder({ order: planOrder({ ref: 'MVV-PLAN-2' }), nowMs: T0 + DAY });
  assert.equal(plans.getEffectivePlan({ discordUserId: USER, guildId: GUILD, nowMs: T0 + 40 * DAY }).planId, 'pro');
  const revokedRenewal = plans.revokeByOrderRef('MVV-PLAN-2', T0 + 2 * DAY);
  assert.equal(revokedRenewal.status, 'revoked');
  // เหลือเฉพาะ 30 วันแรก
  assert.equal(plans.getEffectivePlan({ discordUserId: USER, guildId: GUILD, nowMs: T0 + 40 * DAY }).planId, 'free');
  assert.equal(plans.getEffectivePlan({ discordUserId: USER, guildId: GUILD, nowMs: T0 + 10 * DAY }).planId, 'pro');
  plans.revokeByOrderRef('MVV-PLAN-1', T0 + 3 * DAY);
  assert.equal(plans.getEffectivePlan({ discordUserId: USER, guildId: GUILD, nowMs: T0 + 10 * DAY }).planId, 'free');
  assert.equal(plans.revokeByOrderRef('MVV-ไม่มี', T0), null);
});

test('สรุปแพ็กผู้ใช้สำหรับบัตรสมาชิก: Pro โชว์ระดับ+วันหมดอายุ ต่ออายุบวกจากวันเดิม', async () => {
  const { summarizeUserPlan, planInfoForOrder } = await import('./plans.js');
  const plans = freshManager();

  // ยังไม่ซื้อแพ็ก = สมาชิกทั่วไป ไม่มีวันหมดอายุแต่งขึ้นมา
  const free = plans.getUserPlanSummary(USER, T0);
  assert.equal(free.memberLabelTh, 'สมาชิกทั่วไป');
  assert.equal(free.expiresAt, null);
  assert.equal(free.isPaid, false);

  const first = plans.activateFromOrder({ order: planOrder(), nowMs: T0 });
  const pro = plans.getUserPlanSummary(USER, T0);
  assert.equal(pro.planId, 'pro');
  assert.equal(pro.memberLabelTh, 'สมาชิก Pro');
  assert.equal(pro.expiresAt, first.subscription.expiresAt);
  assert.equal(pro.daysLeft, 30);
  assert.equal(pro.storeDiscountPercent, 3);

  // ต่ออายุซ้ำขณะยังไม่หมด: บวก 30 วันจากวันหมดอายุเดิม ไม่เริ่มนับใหม่จากวันนี้
  plans.activateFromOrder({ order: planOrder({ ref: 'MVV-PLAN-RENEW' }), nowMs: T0 + 10 * DAY });
  const renewed = plans.getUserPlanSummary(USER, T0 + 10 * DAY);
  assert.equal(Date.parse(renewed.expiresAt), T0 + 60 * DAY);
  assert.equal(renewed.daysLeft, 50);

  // หมดอายุแล้วกลับเป็นสมาชิกทั่วไป
  assert.equal(plans.getUserPlanSummary(USER, T0 + 61 * DAY).memberLabelTh, 'สมาชิกทั่วไป');

  // ข้อมูลแพ็กผูกออเดอร์สำหรับเช็กออเดอร์/ประวัติ
  const sub = plans.getSubscriptionByOrder('MVV-PLAN-RENEW');
  const info = planInfoForOrder(planOrder({ ref: 'MVV-PLAN-RENEW' }), sub, T0 + 10 * DAY);
  assert.equal(info.memberLabelTh, 'สมาชิก Pro');
  assert.equal(info.state, 'extended');
  assert.equal(Date.parse(info.expiresAt), T0 + 60 * DAY);
  assert.equal(planInfoForOrder({ productId: 'nitro_promo_pack', items: [] }, null, T0), null);
  assert.equal(summarizeUserPlan([], T0).planId, 'free');
});
