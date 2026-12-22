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
  const dupRefund = trust.decideRefundCase(a.case.id, { decision: 'approve' });
  assert.equal(dupRefund.ok, false);
  assert.match(dupRefund.reasonTh, /อนุมัติคืนเงินไปแล้ว.*กดซ้ำไม่ได้/);
  assert.match(trust.decideRefundCase(a.case.id, { decision: 'reject' }).reasonTh, /อนุมัติคืนเงินไปแล้ว.*ตัดสินซ้ำไม่ได้/);
  assert.match(trust.decideRefundCase('ไม่มีเคสนี้', { decision: 'approve' }).reasonTh, /ไม่พบเคสคืนเงินนี้/);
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
      { id: 'payments', labelTh: 'จ่ายเงิน PromptPay/TrueMoney', status: 'operational', noteTh: 'ทำงานปกติ' }
    ]
  };
  const cartBroken = mergeRealHealthChecks(base, [
    { id: 'cart', labelTh: 'ตะกร้าและหน้าจ่ายเงิน', status: 'outage', noteTh: 'ไฟล์ตะกร้าไม่ครบ' },
    { id: 'memberCard', labelTh: 'การ์ดสมาชิก กระเป๋า และเช็กอิน', status: 'operational', noteTh: 'ทำงานปกติ' }
  ]);
  assert.equal(cartBroken.overall, 'outage');
  assert.notEqual(cartBroken.overallTh, 'ทุกระบบทำงานปกติ');
  assert.equal(cartBroken.components.find(c => c.id === 'cart').status, 'outage');

  const noPayout = mergeRealHealthChecks(base, [
    { id: 'payments', labelTh: 'จ่ายเงิน PromptPay/TrueMoney', status: 'degraded', noteTh: 'ยังไม่ได้ตั้งเบอร์รับเงิน' }
  ]);
  assert.equal(noPayout.overall, 'degraded');
  assert.equal(noPayout.components.find(c => c.id === 'payments').noteTh, 'ยังไม่ได้ตั้งเบอร์รับเงิน');

  // ผลตรวจผ่านต้องไม่ลบคำเตือนเดิม และของเดิมต้องไม่ถูกแก้ตามไปด้วย
  const warned = mergeRealHealthChecks(noPayout, [
    { id: 'payments', labelTh: 'จ่ายเงิน PromptPay/TrueMoney', status: 'operational', noteTh: 'ทำงานปกติ' }
  ]);
  assert.equal(warned.overall, 'degraded');
  assert.equal(base.components.find(c => c.id === 'payments').status, 'operational');
});

test('สลิปขาด 1 สตางค์ไม่ผ่านชั้นยอด ออเดอร์จ่ายครบแล้วอนุมัติซ้ำไม่ได้', () => {
  const short = evaluateSlipFourLayers({
    order,
    slip: { ref: 'SHORT1', transferredAt: new Date(NOW - 60_000).toISOString() },
    apiVerification: { configured: true, verified: true, amount: 148.99, receiverName: 'ร้านเมียว' },
    nowMs: NOW,
    receiverNameEnv: 'ร้านเมียว'
  });
  assert.equal(short.checks.amount.ok, false);
  assert.match(short.checks.amount.labelTh, /ยอดขาด/);
  assert.notEqual(short.verdict, 'auto_approve');

  const alreadyPaid = evaluateSlipFourLayers({
    order: { ...order, paidAmount: 149, status: 'paid' },
    slip: { ref: 'AGAIN1', transferredAt: new Date(NOW - 60_000).toISOString() },
    apiVerification: { configured: true, verified: true, amount: 149, receiverName: 'ร้านเมียว' },
    nowMs: NOW,
    receiverNameEnv: 'ร้านเมียว'
  });
  assert.equal(alreadyPaid.checks.amount.ok, false);
  assert.notEqual(alreadyPaid.verdict, 'auto_approve');

  // ไม่มีวันสร้างออเดอร์ สลิปเก่าเกิน 7 วันก็ห้ามผ่านชั้นเวลาอัตโนมัติ
  const oldSlip = evaluateSlipFourLayers({
    order: { ref: 'MV-NODATE', price: 149, paidAmount: 0 },
    slip: { ref: 'OLD1', amount: 149, transferredAt: new Date(NOW - 30 * 86_400_000).toISOString() },
    nowMs: NOW,
    receiverNameEnv: ''
  });
  assert.equal(oldSlip.checks.time.ok, false);
});

test('กระทบยอดแยกออเดอร์จำลองออกจากยอดขายจริง และจับออเดอร์ยกเลิกแต่เงินค้าง', () => {
  const report = reconcileOrders([
    { ref: 'REAL1', price: 100, paidAmount: 100, status: 'delivered', createdAt: '2026-12-21T00:00:00.000Z' },
    { ref: 'SIM1', price: 500, paidAmount: 500, status: 'delivered', isTest: true, createdAt: '2026-12-21T00:00:00.000Z' },
    { ref: 'SIM2', price: 300, paidAmount: 300, status: 'paid', paymentMethod: 'test_slip_simulated', createdAt: '2026-12-21T00:00:00.000Z' },
    { ref: 'CXL1', price: 80, paidAmount: 80, status: 'cancelled', createdAt: '2026-12-21T00:00:00.000Z' }
  ]);
  assert.equal(report.paidThb, 100);
  assert.equal(report.expectedThb, 100);
  assert.equal(report.simulatedOrderCount, 2);
  assert.equal(report.simulatedPaidThb, 800);
  assert.equal(report.orderCount, 2);
  const cancelled = report.mismatches.find(m => m.kind === 'cancelled_but_paid');
  assert.ok(cancelled);
  assert.match(cancelled.labelTh, /ยกเลิก/);
  // ระบุช่วงเวลาแล้ว ออเดอร์ไม่มีวันสร้างไม่หลุดเข้าช่วง
  const ranged = reconcileOrders(
    [{ ref: 'NODATE', price: 100, paidAmount: 100, status: 'paid' }],
    { fromMs: NOW - 1000, toMs: NOW + 1000 }
  );
  assert.equal(ranged.orderCount, 0);
  assert.equal(ranged.paidThb, 0);
});

test('คีย์กันซ้ำ checkout และเคสคืนเงิน ชนกันเมื่อคนละออเดอร์หรือยอด', () => {
  let clock = NOW;
  const trust = createCheckoutTrust(new DatabaseSync(':memory:'), { now: () => clock });
  const a = trust.openCheckoutSession({ order, idempotencyKey: 'shared-key' });
  assert.equal(a.ok, true);
  assert.equal(a.session.statusTh, 'รอจ่ายเงิน');
  const otherOrder = trust.openCheckoutSession({
    order: { ...order, ref: 'MV-OTHER2' }, idempotencyKey: 'shared-key'
  });
  assert.equal(otherOrder.ok, false);
  assert.equal(otherOrder.code, 'idempotency_conflict');
  // session หมดอายุแล้วกดซ้ำคีย์เดิม ต้องได้ใบเปิดใหม่ยอดล่าสุด ไม่ใช่ใบหมดอายุ
  clock = NOW + 31 * 60_000;
  const reopened = trust.openCheckoutSession({
    order: { ...order, paidAmount: 49 }, idempotencyKey: 'shared-key'
  });
  assert.equal(reopened.ok, true);
  assert.equal(reopened.reopened, true);
  assert.equal(reopened.session.id, a.session.id);
  assert.equal(reopened.session.amountThb, 100);
  assert.equal(reopened.session.status, 'open');

  const paidOrder = { ...order, ref: 'MV-PAID1', paidAmount: 100, status: 'delivered' };
  const first = trust.openRefundCase({
    order: paidOrder, amountThb: 60, reason: 'ของมีปัญหา', idempotencyKey: 'refund-key'
  });
  assert.equal(first.ok, true);
  assert.equal(first.case.statusTh, 'รอทีมงานตรวจ');
  // คีย์เดิมยอดต่างคือชนกัน
  assert.equal(trust.openRefundCase({
    order: paidOrder, amountThb: 40, reason: 'ของมีปัญหา', idempotencyKey: 'refund-key'
  }).code, 'idempotency_conflict');
  // เคสที่สองรวมกับเคสแรกเกินยอดจ่ายจริง เปิดไม่ได้ แม้ใบเดียวไม่เกิน
  const over = trust.openRefundCase({ order: paidOrder, amountThb: 50, reason: 'ขอเพิ่ม' });
  assert.equal(over.ok, false);
  assert.match(over.reasonTh, /เคสคืนเงินค้างอยู่/);
  // ปฏิเสธเคสแรกแล้วจึงขอคืนส่วนที่เหลือได้
  trust.decideRefundCase(first.case.id, { decisionBy: 'owner', decision: 'reject' });
  assert.equal(trust.openRefundCase({ order: paidOrder, amountThb: 100, reason: 'ขอเต็ม' }).ok, true);
});

test('ใบเสร็จออกเฉพาะออเดอร์จ่ายแล้ว เลขรันเดือนตามเวลาไทย', () => {
  // 2026-12-31 17:30 UTC คือ 2027-01-01 00:30 เวลาไทย เลขต้องเป็นเดือน 202701
  const trust = createCheckoutTrust(new DatabaseSync(':memory:'), {
    now: () => Date.parse('2026-12-31T17:30:00.000Z')
  });
  assert.equal(trust.issueTaxReceipt({
    order: { ...order, ref: 'MV-PEND', paidAmount: 149, status: 'pending_payment' }
  }).ok, false);
  assert.equal(trust.issueTaxReceipt({
    order: { ...order, ref: 'MV-CXL', paidAmount: 149, status: 'cancelled' }
  }).ok, false);
  const issued = trust.issueTaxReceipt({
    order: { ...order, ref: 'MV-DONE', paidAmount: 149, status: 'delivered' }
  });
  assert.equal(issued.ok, true);
  assert.equal(issued.receipt.receiptNo, 'MV-202701-0001');
});

test('ต่ออายุหักกระเป๋ายอดขาด 1 สตางค์ต้องแจ้งเติม ไม่สั่งหักเกินยอด', () => {
  const trust = createCheckoutTrust(new DatabaseSync(':memory:'), { now: () => NOW });
  const set = trust.setSubscriptionLifecycle({
    discordUserId: '123456789012345678', guildId: '123456789012345679',
    planId: 'pro', autoRenew: true, renewMode: 'wallet_auto'
  });
  assert.equal(
    trust.planRenewal({ lifecycle: set.lifecycle, walletBalanceThb: 148.99, priceThb: 149 }).action,
    'dunning'
  );
  assert.equal(
    trust.planRenewal({ lifecycle: set.lifecycle, walletBalanceThb: 149, priceThb: 149 }).action,
    'wallet_debit'
  );
});
