import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  createCheckoutTrust,
  evaluateSlipFourLayers,
  mergeRealHealthChecks,
  reconcileOrders,
  vatInclusiveBreakdown
} from './checkoutTrust.js';

const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const order = {
  ref: 'MV-TEST01', price: 149, paidAmount: 0,
  createdAt: new Date(NOW - 3_600_000).toISOString(), status: 'pending_payment'
};

test('slip four layers auto-approve only when receiver amount duplicate time pass', () => {
  const ok = evaluateSlipFourLayers({
    order,
    slip: { ref: 'ABC123', transferredAt: new Date(NOW - 60_000).toISOString() },
    apiVerification: { configured: true, verified: true, amount: 149, receiverName: 'ร้านเมียว' },
    nowMs: NOW,
    receiverNameEnv: 'ร้านเมียว'
  });
  assert.equal(ok.verdict, 'auto_approve');
  assert.ok(Object.values(ok.checks).every(c => c.ok));

  const wrongReceiver = evaluateSlipFourLayers({
    order,
    slip: { ref: 'ABC124', transferredAt: new Date(NOW).toISOString() },
    apiVerification: { configured: true, verified: true, amount: 149, receiverName: 'คนอื่น' },
    nowMs: NOW,
    receiverNameEnv: 'ร้านเมียว'
  });
  assert.equal(wrongReceiver.verdict, 'reject');

  const dup = evaluateSlipFourLayers({
    order, slip: { ref: 'ABC125', amount: 149 },
    duplicateOrderRef: 'MV-OTHER', nowMs: NOW, receiverNameEnv: ''
  });
  assert.equal(dup.verdict, 'reject');

  const noTime = evaluateSlipFourLayers({
    order, slip: { ref: 'ABC126' },
    apiVerification: { configured: true, verified: true, amount: 149, receiverName: 'ร้านเมียว' },
    nowMs: NOW, receiverNameEnv: 'ร้านเมียว'
  });
  assert.equal(noTime.verdict, 'manual_review');
  assert.equal(noTime.checks.time.ok, false);

  const under = evaluateSlipFourLayers({
    order, slip: { ref: 'ABC127', amount: 100, transferredAt: new Date(NOW).toISOString() },
    nowMs: NOW, receiverNameEnv: ''
  });
  assert.equal(under.checks.amount.ok, false);
  assert.equal(under.verdict, 'manual_review');
});

test('checkout session locks remaining amount and is idempotent', () => {
  const trust = createCheckoutTrust(new DatabaseSync(':memory:'), { now: () => NOW });
  const a = trust.openCheckoutSession({ order, idempotencyKey: 'k1' });
  const b = trust.openCheckoutSession({ order, idempotencyKey: 'k1' });
  assert.equal(a.session.amountThb, 149);
  assert.equal(b.duplicate, true);
  assert.equal(a.session.id, b.session.id);
  assert.equal(trust.closeCheckoutSession(a.session.id, 'paid').ok, true);
  assert.equal(trust.openCheckoutSession({ order: { ...order, paidAmount: 149 } }).ok, false);
});

test('slip check record is idempotent and cross-order reuse rejects', () => {
  const trust = createCheckoutTrust(new DatabaseSync(':memory:'), { now: () => NOW });
  const slip = { ref: 'SLIP999', amount: 149, transferredAt: new Date(NOW).toISOString() };
  const first = trust.recordSlipCheck({ order, slip });
  const again = trust.recordSlipCheck({ order, slip });
  const other = trust.recordSlipCheck({ order: { ...order, ref: 'MV-OTHER' }, slip });
  assert.equal(first.duplicate, false);
  assert.equal(again.duplicate, true);
  assert.equal(again.sameOrder, true);
  assert.equal(other.verdict, 'reject');
});

test('reconciliation proves totals and flags mismatches', () => {
  const report = reconcileOrders([
    { ref: 'A', price: 100, paidAmount: 100, status: 'delivered', slipRef: 's1', slipAmount: 100 },
    { ref: 'B', price: 200, paidAmount: 50, status: 'delivered' },
    { ref: 'C', price: 80, paidAmount: 80, status: 'paid', refundedAt: '2026-12-21', refundAmount: 80 }
  ]);
  assert.equal(report.expectedThb, 380);
  assert.equal(report.paidThb, 230);
  assert.equal(report.refundedThb, 80);
  assert.equal(report.netThb, 150);
  assert.equal(report.matched, false);
  assert.ok(report.mismatches.some(m => m.kind === 'delivered_unpaid'));
  const cleanReport = reconcileOrders([
    { ref: 'A', price: 100, paidAmount: 100, status: 'delivered' }
  ]);
  assert.equal(cleanReport.matched, true);
});

test('refund case caps at paid amount, idempotent, decision records only', () => {
  const trust = createCheckoutTrust(new DatabaseSync(':memory:'), { now: () => NOW });
  const paidOrder = { ...order, paidAmount: 149, status: 'delivered' };
  assert.equal(trust.openRefundCase({ order: paidOrder, amountThb: 999, reason: 'x' }).ok, false);
  const a = trust.openRefundCase({ order: paidOrder, amountThb: 149, reason: 'ของใช้ไม่ได้', idempotencyKey: 'r1' });
  const b = trust.openRefundCase({ order: paidOrder, amountThb: 149, reason: 'ของใช้ไม่ได้', idempotencyKey: 'r1' });
  assert.equal(b.duplicate, true);
  const decided = trust.decideRefundCase(a.case.id, { decisionBy: 'owner', decision: 'approve' });
  assert.equal(decided.case.status, 'approved_pending_transfer');
  assert.equal(decided.transfersRealMoney, false);
  assert.equal(trust.decideRefundCase(a.case.id, { decision: 'approve' }).ok, false);
});

test('subscription lifecycle honest about PromptPay and wallet renewal', () => {
  const trust = createCheckoutTrust(new DatabaseSync(':memory:'), { now: () => NOW });
  const set = trust.setSubscriptionLifecycle({
    discordUserId: '123456789012345678', guildId: '123456789012345679',
    planId: 'pro', autoRenew: true, renewMode: 'promptpay_manual'
  });
  assert.equal(set.ok, true);
  assert.match(set.lifecycle.noteTh, /หักอัตโนมัติไม่ได้/);
  assert.equal(trust.planRenewal({ lifecycle: set.lifecycle, priceThb: 149 }).action, 'create_renewal_order');
  const wallet = trust.setSubscriptionLifecycle({
    discordUserId: '123456789012345678', guildId: '123456789012345679',
    planId: 'pro', autoRenew: true, renewMode: 'wallet_auto'
  });
  assert.equal(trust.planRenewal({ lifecycle: wallet.lifecycle, walletBalanceThb: 10, priceThb: 149 }).action, 'dunning');
  assert.equal(trust.planRenewal({ lifecycle: wallet.lifecycle, walletBalanceThb: 200, priceThb: 149 }).action, 'wallet_debit');
  const cancelled = trust.setSubscriptionLifecycle({
    discordUserId: '123456789012345678', guildId: '123456789012345679',
    planId: 'pro', cancelAtPeriodEnd: true
  });
  assert.equal(cancelled.lifecycle.autoRenew, false);
  assert.equal(trust.planRenewal({ lifecycle: cancelled.lifecycle, priceThb: 149 }).action, 'none');
});

test('tax receipt VAT breakdown exact and idempotent per order', () => {
  assert.deepEqual(vatInclusiveBreakdown(107), {
    totalThb: 107, vatRatePercent: 7, vatThb: 7, netThb: 100
  });
  const trust = createCheckoutTrust(new DatabaseSync(':memory:'), { now: () => NOW });
  const paidOrder = { ...order, paidAmount: 149, status: 'delivered' };
  const a = trust.issueTaxReceipt({ order: paidOrder, sellerVatRegistered: true });
  const b = trust.issueTaxReceipt({ order: paidOrder, sellerVatRegistered: true });
  assert.equal(a.receipt.receiptNo, 'MV-202612-0001');
  assert.equal(b.duplicate, true);
  assert.equal(a.receipt.isTaxInvoice, true);
  assert.equal(Math.round((a.receipt.netThb + a.receipt.vatThb) * 100), 14900);
});

test('สถานะจริง: ตะกร้าพังหรือยังไม่ตั้งเบอร์รับเงิน ต้องไม่บอกว่าปกติทุกอย่าง', () => {
  const base = {
    overall: 'operational',
    overallTh: 'ทุกระบบทำงานปกติ',
    components: [
      { id: 'web', labelTh: 'เว็บไซต์และร้านค้า', status: 'operational', noteTh: 'ทำงานปกติ' },
      { id: 'payments', labelTh: 'ชำระเงิน PromptPay/TrueMoney', status: 'operational', noteTh: 'ทำงานปกติ' }
    ]
  };
  const cartBroken = mergeRealHealthChecks(base, [
    { id: 'cart', labelTh: 'ตะกร้าและหน้าชำระเงิน', status: 'outage', noteTh: 'ไฟล์ตะกร้าไม่ครบ' },
    { id: 'memberCard', labelTh: 'การ์ดสมาชิก กระเป๋า และเช็กอิน', status: 'operational', noteTh: 'ทำงานปกติ' }
  ]);
  assert.equal(cartBroken.overall, 'outage');
  assert.notEqual(cartBroken.overallTh, 'ทุกระบบทำงานปกติ');
  assert.equal(cartBroken.components.find(c => c.id === 'cart').status, 'outage');

  const noPayout = mergeRealHealthChecks(base, [
    { id: 'payments', labelTh: 'ชำระเงิน PromptPay/TrueMoney', status: 'degraded', noteTh: 'ยังไม่ได้ตั้งเบอร์รับเงิน' }
  ]);
  assert.equal(noPayout.overall, 'degraded');
  assert.equal(noPayout.components.find(c => c.id === 'payments').noteTh, 'ยังไม่ได้ตั้งเบอร์รับเงิน');

  // ผลตรวจผ่านต้องไม่ลบคำเตือนเดิม และของเดิมต้องไม่ถูกแก้ตามไปด้วย
  const warned = mergeRealHealthChecks(noPayout, [
    { id: 'payments', labelTh: 'ชำระเงิน PromptPay/TrueMoney', status: 'operational', noteTh: 'ทำงานปกติ' }
  ]);
  assert.equal(warned.overall, 'degraded');
  assert.equal(base.components.find(c => c.id === 'payments').status, 'operational');
});
