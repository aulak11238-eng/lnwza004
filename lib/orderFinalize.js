// orderFinalize.js — hook เดียวเปิดโควตา AI / สิทธิ์แพ็กหลังออเดอร์จ่ายครบ
// ใช้ร่วมกันทั้งเว็บ (server.js finalizePaidOrderDelivery + แอดมินเปลี่ยนสถานะ)
// และร้านในแชท Discord (bot/XM_SYSTEM/DiscordStoreV2.js onOrderPaid)
// เดิมฝั่งแชทไม่เคยเรียกเปิดแพ็ก/โควตาเลย และฝั่งเว็บเรียก aiQuota.activatePlan
// ทุกครั้งที่ finalize (กดเช็กสถานะซ้ำ = รีเซ็ตโทเคนที่ใช้ไป) — ไฟล์นี้กันเปิดซ้ำ:
// - แพ็กสมาชิก (plan_pro_30d/plan_studio_30d): planManager.activateFromOrder
//   idempotent ด้วย source_order_ref UNIQUE อยู่แล้ว + ai_quota_applied_at กันตั้งโควตาซ้ำ
// - แพ็ก AI ล้วน (ai_starter_50k/ai_pro_250k/ai_ultra_1m): ledger
//   order_entitlement_grants (grant_key PRIMARY KEY) claim ก่อน activate
//   สถานะ claimed ค้างจาก crash: รอบ retry เช็กโควตาปัจจุบันก่อน ถ้าตรงแพ็กแล้ว
//   แค่ปิดงาน ไม่ activate ซ้ำ (activatePlan รีเซ็ต used_tokens เป็น 0 เสมอ)
// ไฟล์นี้ไม่ตัดสินเงิน: เปิดสิทธิ์เฉพาะออเดอร์ paid/delivered จ่ายครบ ไม่คืนเงิน
// เท่านั้น การตัดสินว่าจ่ายจริงยังเป็น lib/store.js + lib/payments.js เดิม

import { extractGuildIdFromOrder, resolvePlanFromProductId } from './aiQuota.js';
import { resolvePlanByProductId } from './plans.js';
import { isSimulatedSlipRef } from './payments.js';

// ออเดอร์ที่ปิดวงด้วยสลิปจำลอง: ส่งมอบเป็นแบบจำลองเท่านั้น
// ห้ามเปิดแพ็ก/โควตา AI จริง แม้สถานะจะเป็น delivered และยอดจะดูจ่ายครบ
// (ต่างจากเครดิต TEST ในกระเป๋า ที่ตั้งใจเปิดสิทธิ์เพื่อทดสอบระบบจริง)
export function isSimulatedTestDelivery(order) {
  if (!order || typeof order !== 'object') return false;
  if (isSimulatedSlipRef(order.slipRef)) return true;
  if (String(order.paymentMethod || '').startsWith('test_slip_simulated')) return true;
  const codes = Array.isArray(order.voucherCodes) ? order.voucherCodes : [];
  return codes.some(code => isSimulatedSlipRef(code));
}

const DISCORD_ID_RE = /^\d{15,22}$/;
const money = value => Math.round((Number(value) || 0) * 100) / 100;

export function createOrderFinalizer({ db, planManager, aiQuota } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createOrderFinalizer ต้องได้รับ db (node:sqlite)');
  if (!planManager || typeof planManager.activateFromOrder !== 'function') throw new Error('createOrderFinalizer ต้องได้รับ planManager');
  if (!aiQuota || typeof aiQuota.activatePlan !== 'function') throw new Error('createOrderFinalizer ต้องได้รับ aiQuota');

  db.exec(`
    CREATE TABLE IF NOT EXISTS order_entitlement_grants (
      grant_key TEXT PRIMARY KEY,
      order_ref TEXT NOT NULL,
      kind TEXT NOT NULL,
      product_id TEXT NOT NULL,
      guild_id TEXT NOT NULL DEFAULT '',
      discord_user_id TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT 'claimed',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_entitlement_grants_order ON order_entitlement_grants(order_ref);
  `);

  function quotaAlreadyMatches(guildId, expected) {
    try {
      const q = aiQuota.getQuota(guildId);
      return q.planCode === expected.code && Number(q.monthlyTokenLimit) === Number(expected.monthlyTokenLimit);
    } catch {
      return false;
    }
  }

  // แพ็ก AI ล้วน: เปิดโควตาให้ guild ครั้งเดียวต่อออเดอร์
  function grantAiPack({ order, productId, preset, guildId, nowMs, result }) {
    if (!DISCORD_ID_RE.test(guildId)) {
      result.pending.push({ kind: 'ai_pack', productId, reason: 'missing_guild_id' });
      result.errors.push('ยังไม่รู้รหัสเซิร์ฟเวอร์ที่จะเปิดโควตา AI ให้ กรุณาแจ้งแอดมินพร้อมเลขออเดอร์');
      return;
    }
    const key = `${order.ref}:ai_pack:${productId}:${guildId}`;
    const nowIso = new Date(nowMs).toISOString();
    const claim = db.prepare(
      `INSERT OR IGNORE INTO order_entitlement_grants
         (grant_key, order_ref, kind, product_id, guild_id, discord_user_id, state, created_at, updated_at)
       VALUES (?, ?, 'ai_pack', ?, ?, ?, 'claimed', ?, ?)`
    ).run(key, order.ref, productId, guildId, String(order.giftDiscordId || order.discordUserId || ''), nowIso, nowIso);

    if (claim.changes === 0) {
      const row = db.prepare('SELECT state FROM order_entitlement_grants WHERE grant_key = ?').get(key);
      if (row?.state === 'done') {
        result.duplicates.push({ kind: 'ai_pack', productId, guildId });
        result.aiPlanResult = { activated: false, duplicate: true, guildId, plan: preset };
        return;
      }
      // claimed ค้าง (crash ระหว่าง activate): ถ้าโควตาตรงแพ็กแล้วปิดงานเลย ไม่รีเซ็ตซ้ำ
      if (quotaAlreadyMatches(guildId, preset)) {
        db.prepare("UPDATE order_entitlement_grants SET state = 'done', updated_at = ? WHERE grant_key = ?").run(nowIso, key);
        result.duplicates.push({ kind: 'ai_pack', productId, guildId, recovered: true });
        result.aiPlanResult = { activated: false, duplicate: true, guildId, plan: preset };
        return;
      }
    }

    try {
      const quota = aiQuota.activatePlan(guildId, preset.code, nowMs);
      db.prepare("UPDATE order_entitlement_grants SET state = 'done', updated_at = ? WHERE grant_key = ?")
        .run(new Date(nowMs).toISOString(), key);
      result.grants.push({ kind: 'ai_pack', productId, guildId, quota });
      result.aiPlanResult = { activated: true, guildId, quota, plan: preset };
    } catch (err) {
      // activate พลาด: คง claim ไว้สถานะ claimed ให้ retry รอบหน้าเช็กก่อนทำซ้ำ
      result.pending.push({ kind: 'ai_pack', productId, reason: 'activate_failed' });
      result.errors.push(`เปิดโควตา AI ไม่สำเร็จ: ${err.message}`);
    }
  }

  // แพ็กสมาชิก: สิทธิ์ + โควตา AI ผ่าน planManager เดิม (idempotent ในตัว)
  function grantPlan({ order, item, plan, guildId, nowMs, result }) {
    const subOrder = item === order
      ? order
      : { ...order, productId: item.productId, price: item.price, paidAmount: item.price };
    let planResult;
    try {
      planResult = planManager.activateFromOrder({ order: subOrder, guildId, nowMs });
    } catch (err) {
      result.pending.push({ kind: 'plan', productId: plan.productId, reason: err.code || 'activate_failed' });
      result.errors.push(err.message);
      return;
    }
    // ออเดอร์เดียวมีหลายแพ็ก: source_order_ref ชนกัน แพ็กที่สองจะคืน duplicate
    // ของแพ็กแรก — ต้องแจ้งเป็นงานค้าง ไม่เงียบเหมือนเปิดสำเร็จ
    if (planResult.duplicate && planResult.plan?.id !== plan.id) {
      result.pending.push({ kind: 'plan', productId: plan.productId, reason: 'multi_plan_order' });
      result.errors.push(`ออเดอร์นี้มีหลายแพ็ก แพ็ก ${plan.name} ยังไม่ได้เปิดสิทธิ์ กรุณาแจ้งแอดมินพร้อมเลขออเดอร์`);
      return;
    }
    result.planResult = planResult;
    if (planResult.aiQuotaPending && planResult.subscription?.guildId) {
      const subGuild = planResult.subscription.guildId;
      try {
        // crash หลัง activatePlan แต่ก่อน mark: โควตาตรงแล้วแค่ mark ไม่รีเซ็ตโทเคนซ้ำ
        if (!quotaAlreadyMatches(subGuild, planResult.aiQuota)) {
          aiQuota.activatePlan(subGuild, planResult.aiQuota, nowMs);
        }
        planManager.markAiQuotaApplied(planResult.subscription.id, nowMs);
      } catch (err) {
        result.pending.push({ kind: 'plan_ai_quota', productId: plan.productId, reason: 'activate_failed' });
        result.errors.push(`ตั้งโควตา AI ของแพ็ก ${plan.name} ไม่สำเร็จ: ${err.message}`);
        return;
      }
    }
    const entry = {
      kind: 'plan',
      productId: plan.productId,
      planId: plan.id,
      guildId: planResult.subscription?.guildId || guildId,
      mode: planResult.mode,
      expiresAt: planResult.subscription?.expiresAt || null
    };
    if (planResult.duplicate) result.duplicates.push(entry);
    else result.grants.push(entry);
  }

  /**
   * เปิดสิทธิ์ทุกอย่างที่ออเดอร์นี้ซื้อไว้ — เรียกซ้ำได้ปลอดภัยทุกช่องทาง
   * order: รูปแบบ getOrderRaw ของ lib/store.js
   * guildId: guild จากบริบทผู้เรียก (เช่น interaction ในแชท) ใช้เมื่อออเดอร์ไม่ระบุ
   * คืน { ok, ref, skipped, grants, duplicates, pending, errors, aiPlanResult, planResult }
   * ไม่ throw: งานที่เปิดไม่ได้อยู่ใน pending/errors ให้ผู้เรียกแจ้งผู้ใช้/แอดมิน
   */
  function finalizeOrderEntitlements(order, { guildId = '', nowMs = Date.now() } = {}) {
    const result = {
      ok: true,
      ref: String(order?.ref || ''),
      // ออเดอร์ทดสอบเปิดสิทธิ์ให้ทดสอบระบบได้ตามปกติ แต่ผู้เรียกต้องรู้ว่าไม่ใช่ยอดขายจริง
      isTest: order?.isTest === true || Number(order?.is_test) === 1,
      skipped: '',
      grants: [],
      duplicates: [],
      pending: [],
      errors: [],
      aiPlanResult: null,
      planResult: null,
      simulated: isSimulatedTestDelivery(order)
    };
    if (result.simulated) { result.skipped = 'simulated_test_delivery'; return result; }
    if (!order || !result.ref) { result.ok = false; result.skipped = 'missing_order'; return result; }
    const status = String(order.status || '').toLowerCase();
    if (status !== 'paid' && status !== 'delivered') { result.skipped = 'not_paid'; return result; }
    if (order.refundedAt) { result.skipped = 'refunded'; return result; }
    const price = money(order.price);
    const paid = money(order.paidAmount);
    if (price <= 0 || paid < price - 0.01) { result.skipped = 'underpaid'; return result; }

    const resolvedGuildId = String(
      extractGuildIdFromOrder(order) || (DISCORD_ID_RE.test(String(guildId || '')) ? guildId : '')
    ).trim();

    const items = [order, ...(Array.isArray(order.items) ? order.items : [])];
    const seen = new Set();
    const planItems = [];
    const aiPacks = [];
    for (const item of items) {
      const productId = String(item?.productId || '').trim();
      if (!productId || seen.has(productId)) continue;
      seen.add(productId);
      const plan = resolvePlanByProductId(productId);
      if (plan) { planItems.push({ item, plan }); continue; }
      const preset = resolvePlanFromProductId(productId);
      if (preset) aiPacks.push({ productId, preset });
    }

    // แพ็ก AI ล้วนก่อน แล้วแพ็กสมาชิกทับทีหลัง (พฤติกรรมเดิมของเว็บ:
    // โควตาสุดท้ายเป็นของแพ็กสมาชิกถ้าซื้อทั้งคู่ในออเดอร์เดียว)
    // หลายแพ็ก AI ในออเดอร์เดียวเปิดชั้นสูงสุดชั้นเดียวเหมือนเดิม
    aiPacks.sort((a, b) => b.preset.monthlyTokenLimit - a.preset.monthlyTokenLimit);
    if (aiPacks.length) {
      grantAiPack({ order, ...aiPacks[0], guildId: resolvedGuildId, nowMs, result });
    }
    for (const { item, plan } of planItems) {
      grantPlan({ order, item, plan, guildId: resolvedGuildId, nowMs, result });
    }

    result.ok = result.errors.length === 0;
    return result;
  }

  return { finalizeOrderEntitlements };
}
