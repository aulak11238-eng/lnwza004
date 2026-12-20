import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createAiQuotaManager } from './aiQuota.js';
import { createPlanManager } from './plans.js';
import { createOrderFinalizer } from './orderFinalize.js';

const USER = '111111111111111111';
const GUILD = '333333333333333333';
const T0 = Date.parse('2026-12-21T00:00:00+07:00');

function fresh() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE guild_ai_quotas (
      guild_id TEXT PRIMARY KEY,
      plan_code TEXT NOT NULL DEFAULT 'free',
      plan_name TEXT NOT NULL DEFAULT 'Free Trial AI',
      monthly_token_limit INTEGER NOT NULL DEFAULT 5000,
      used_tokens INTEGER NOT NULL DEFAULT 0,
      max_output_tokens INTEGER NOT NULL DEFAULT 350,
      reset_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  const aiQuota = createAiQuotaManager(db);
  const planManager = createPlanManager(db);
  const finalizer = createOrderFinalizer({ db, planManager, aiQuota });
  return { db, aiQuota, planManager, finalizer };
}

const aiOrder = (overrides = {}) => ({
  ref: 'MV-AI-1',
  productId: 'ai_pro_250k',
  status: 'paid',
  price: 199,
  paidAmount: 199,
  discordUserId: USER,
  guildId: GUILD,
  items: [],
  ...overrides
});

const planOrder = (overrides = {}) => ({
  ref: 'MV-PLAN-1',
  productId: 'plan_pro_30d',
  status: 'delivered',
  price: 149,
  paidAmount: 149,
  discordUserId: USER,
  guildId: GUILD,
  items: [],
  ...overrides
});

test('แพ็ก AI จ่ายในแชท: finalize เปิดโควตา และเรียกซ้ำไม่รีเซ็ตโทเคนที่ใช้ไป', () => {
  const { aiQuota, finalizer } = fresh();
  const order = aiOrder({ note: `discord-store-v2 guild:${GUILD}`, guildId: '' });

  const first = finalizer.finalizeOrderEntitlements(order, { guildId: GUILD, nowMs: T0 });
  assert.equal(first.ok, true);
  assert.equal(first.grants.length, 1);
  assert.equal(aiQuota.getQuota(GUILD, T0).monthlyTokenLimit, 250_000);

  aiQuota.consumeTokens(GUILD, 40_000, T0);
  // กดเช็กสถานะ/จ่ายซ้ำช่องทางอื่นเรียก finalize อีก ต้องไม่เปิดซ้ำ
  const again = finalizer.finalizeOrderEntitlements(order, { guildId: GUILD, nowMs: T0 + 1000 });
  assert.equal(again.grants.length, 0);
  assert.equal(again.duplicates.length, 1);
  assert.equal(aiQuota.getQuota(GUILD, T0).usedTokens, 40_000);
});

test('แพ็กแผน: เปิดสิทธิ์+โควตา AI ครั้งเดียว เรียกซ้ำเป็น duplicate ไม่ต่ออายุซ้ำ', () => {
  const { aiQuota, planManager, finalizer } = fresh();
  const order = planOrder();

  const first = finalizer.finalizeOrderEntitlements(order, { nowMs: T0 });
  assert.equal(first.ok, true);
  assert.equal(first.grants[0].kind, 'plan');
  assert.equal(aiQuota.getQuota(GUILD, T0).monthlyTokenLimit, 100_000);
  const expiresAt = planManager.getEffectivePlan({ discordUserId: USER, guildId: GUILD, nowMs: T0 }).expiresAt;

  aiQuota.consumeTokens(GUILD, 10_000, T0);
  const again = finalizer.finalizeOrderEntitlements(order, { nowMs: T0 + 60_000 });
  assert.equal(again.grants.length, 0);
  assert.equal(again.duplicates.length, 1);
  assert.equal(planManager.getEffectivePlan({ discordUserId: USER, guildId: GUILD, nowMs: T0 }).expiresAt, expiresAt);
  assert.equal(aiQuota.getQuota(GUILD, T0).usedTokens, 10_000);
});

test('ยังไม่จ่าย/จ่ายไม่ครบ/คืนเงิน: ไม่เปิดสิทธิ์อะไรเลย', () => {
  const { aiQuota, finalizer } = fresh();
  for (const order of [
    aiOrder({ status: 'pending_payment', paidAmount: 0 }),
    aiOrder({ status: 'pending_review', paidAmount: 0 }),
    aiOrder({ paidAmount: 100 }),
    aiOrder({ refundedAt: new Date(T0).toISOString() }),
    planOrder({ status: 'pending_payment', paidAmount: 0 })
  ]) {
    const res = finalizer.finalizeOrderEntitlements(order, { nowMs: T0 });
    assert.equal(res.grants.length, 0, order.status);
    assert.ok(res.skipped, order.status);
  }
  assert.equal(aiQuota.getQuota(GUILD, T0).planCode, 'free');
});

test('ไม่รู้ Guild ID: ไม่ claim ทิ้งไว้ พอรู้ guild แล้ว retry เปิดได้', () => {
  const { aiQuota, finalizer } = fresh();
  const order = aiOrder({ guildId: '', note: 'discord-store-v2' });

  const missing = finalizer.finalizeOrderEntitlements(order, { nowMs: T0 });
  assert.equal(missing.ok, false);
  assert.equal(missing.pending[0].reason, 'missing_guild_id');
  assert.equal(aiQuota.getQuota(GUILD, T0).planCode, 'free');

  const retry = finalizer.finalizeOrderEntitlements(order, { guildId: GUILD, nowMs: T0 });
  assert.equal(retry.ok, true);
  assert.equal(retry.grants.length, 1);
  assert.equal(aiQuota.getQuota(GUILD, T0).monthlyTokenLimit, 250_000);
});

test('claim ค้างจาก crash แต่โควตาเปิดไปแล้ว: ปิดงานโดยไม่รีเซ็ตโทเคน', () => {
  const { db, aiQuota, finalizer } = fresh();
  const order = aiOrder();
  finalizer.finalizeOrderEntitlements(order, { nowMs: T0 });
  aiQuota.consumeTokens(GUILD, 5_000, T0);
  // จำลอง crash หลัง activatePlan แต่ก่อนปิด ledger
  db.prepare("UPDATE order_entitlement_grants SET state = 'claimed' WHERE order_ref = ?").run(order.ref);

  const res = finalizer.finalizeOrderEntitlements(order, { nowMs: T0 + 1000 });
  assert.equal(res.duplicates.length, 1);
  assert.equal(aiQuota.getQuota(GUILD, T0).usedTokens, 5_000);
  const row = db.prepare('SELECT state FROM order_entitlement_grants WHERE order_ref = ?').get(order.ref);
  assert.equal(row.state, 'done');
});

test('ตะกร้าหลายชิ้น: แพ็ก AI ใน items เปิดชั้นสูงสุดชั้นเดียว สินค้าธรรมดาไม่แตะ', () => {
  const { aiQuota, finalizer } = fresh();
  const order = aiOrder({
    ref: 'MV-CART-1',
    productId: 'studio_card_set',
    price: 500,
    paidAmount: 500,
    items: [
      { productId: 'studio_card_set', price: 99 },
      { productId: 'ai_starter_50k', price: 79 },
      { productId: 'ai_ultra_1m', price: 499 }
    ]
  });
  const res = finalizer.finalizeOrderEntitlements(order, { nowMs: T0 });
  assert.equal(res.ok, true);
  assert.equal(res.grants.length, 1);
  assert.equal(res.grants[0].productId, 'ai_ultra_1m');
  assert.equal(aiQuota.getQuota(GUILD, T0).monthlyTokenLimit, 1_000_000);
});

test('ออเดอร์เดียวมีสองแพ็กแผน: แพ็กที่สองเป็นงานค้าง ไม่เงียบว่าเปิดสำเร็จ', () => {
  const { finalizer } = fresh();
  const order = planOrder({
    ref: 'MV-MULTI-1',
    price: 548,
    paidAmount: 548,
    items: [
      { productId: 'plan_pro_30d', price: 149 },
      { productId: 'plan_studio_30d', price: 399 }
    ]
  });
  const res = finalizer.finalizeOrderEntitlements(order, { nowMs: T0 });
  assert.equal(res.ok, false);
  assert.ok(res.pending.some(p => p.reason === 'multi_plan_order'));
  assert.ok(res.errors.length > 0);
});
