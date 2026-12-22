import test from 'node:test';
import assert from 'node:assert/strict';
import { isSimulatedOrder } from './simulatedOrder.js';
import { buildDailySalesSummary, getBangkokDateKey } from './dailyReport.js';
import { buildProofStats } from './proofStats.js';
import { buildSalesChart } from './adminSafety.js';
import { buildOrderSuccessMessage, evaluateReviewCredit } from './socialProof.js';
import { safeOrderSummary } from './aiAgent.js';

const simByFlag = { ref: 'MV-AAAA1111', isTest: true, status: 'delivered', price: 199, paidAmount: 0 };
const simByReason = { ref: 'MV-BBBB2222', status: 'delivered', price: 199, paidAmount: 0, testReason: 'สร้างในโหมดจำลอง ไม่โอนเงินจริง' };
const simByRef = { ref: 'TEST-ABC123', status: 'delivered', price: 59, paidAmount: 0 };
const real = { ref: 'MV-CCCC3333', status: 'delivered', price: 149, paidAmount: 149, paymentMethod: 'promptpay' };

test('ตัวตัดสินกลางจับใบจำลองทุกแบบ ไม่เดาจากชื่อสินค้า', () => {
  assert.equal(isSimulatedOrder(simByFlag), true);
  assert.equal(isSimulatedOrder(simByReason), true);
  assert.equal(isSimulatedOrder(simByRef), true);
  assert.equal(isSimulatedOrder({ is_test: 1 }), true);
  assert.equal(isSimulatedOrder({ paymentMethod: 'เครดิตจำลอง' }), true);
  assert.equal(isSimulatedOrder({ voucherCodes: ['TEST-XYZ'] }), true);
  assert.equal(isSimulatedOrder(real), false);
  assert.equal(isSimulatedOrder({ title: 'แพ็กจำลองเสียง', status: 'paid' }), false);
  assert.equal(isSimulatedOrder(null), false);
});

test('รายงานยอดขายรายวันไม่นับใบจำลอง', () => {
  const now = new Date('2026-12-22T05:00:00.000Z');
  const at = '2026-12-22T02:00:00.000Z';
  const summary = buildDailySalesSummary([
    { ...real, title: 'ยศสมาชิกประจำ', createdAt: at },
    { ...simByFlag, title: 'ยศสมาชิกประจำ', createdAt: at },
    { ...simByReason, title: 'ยศสมาชิกประจำ', createdAt: at },
    { ref: 'TEST-SLIP1', status: 'pending_review', price: 59, createdAt: at }
  ], getBangkokDateKey(now));
  assert.equal(summary.revenueToday, 149);
  assert.equal(summary.paidCount, 1);
  assert.equal(summary.ordersToday, 1);
  assert.equal(summary.pendingSlips, 0);
  assert.equal(summary.topProducts[0].count, 1);
});

test('ตัวเลขสาธารณะไม่นับใบจำลองเป็นยอดขายที่จ่ายจริง', () => {
  const out = buildProofStats({ orders: [real, simByFlag, simByReason, simByRef] });
  assert.equal(out.stats.grossSalesThb.value, 149);
  assert.equal(out.stats.paidOrderCount.value, 1);
});

test('กราฟยอดขายแอดมินไม่นับใบจำลอง', () => {
  const nowMs = Date.parse('2026-12-22T05:00:00.000Z');
  const at = '2026-12-22T02:00:00.000Z';
  const chart = buildSalesChart([
    { ...real, createdAt: at },
    { ...simByReason, paidAmount: 199, createdAt: at }
  ], { nowMs, days: 7 });
  assert.equal(chart.today.revenue, 149);
  assert.equal(chart.today.orders, 1);
});

test('ใบจำลองไม่โพสต์เครดิตร้านและไม่รับเครดิตรีวิวเงินจริง', () => {
  assert.equal(buildOrderSuccessMessage(simByFlag), null);
  assert.equal(buildOrderSuccessMessage(simByReason), null);
  const credit = evaluateReviewCredit(simByReason, { rating: 5, comment: 'รีวิวยาวพอสำหรับเครดิต' });
  assert.equal(credit.eligible, false);
  assert.ok(buildOrderSuccessMessage(real));
});

test('สถานะไทยแยกจำลอง ไม่บอกให้จ่ายเงินจริง', () => {
  const sim = safeOrderSummary({ ...simByReason, status: 'pending_payment' });
  assert.equal(sim.isSimulated, true);
  assert.match(sim.statusLabel, /จำลอง/);
  assert.match(sim.nextStep, /ไม่ต้องโอนเงินจริง/);
  const live = safeOrderSummary({ ...real, status: 'pending_payment' });
  assert.equal(live.isSimulated, false);
  assert.doesNotMatch(live.statusLabel, /จำลอง/);
});

test('ตัวตัดสินกลางจับใบจำลองจากสลิปจำลอง สถานะจำลอง คูปองจำลอง และช่องทางจำลอง', () => {
  assert.equal(isSimulatedOrder({ ref: 'MV-SLIP1', status: 'delivered', slipRef: 'TEST-SLIP-MV-SLIP1' }), true);
  assert.equal(isSimulatedOrder({ ref: 'MV-SLIP2', status: 'delivered', slip_ref: 'TEST-SLIP-MV-SLIP2' }), true);
  assert.equal(isSimulatedOrder({ ref: 'MV-STAT1', status: 'approved_test' }), true);
  assert.equal(isSimulatedOrder({ ref: 'MV-STAT2', status: 'slip_submitted' }), true);
  assert.equal(isSimulatedOrder({ ref: 'MV-COUP1', status: 'delivered', couponCode: 'TEST-ABC' }), true);
  assert.equal(isSimulatedOrder({ ref: 'MV-CHAN1', status: 'delivered', source: 'discord_test' }), true);
  assert.equal(isSimulatedOrder({ ref: 'MV-NS001', status: 'delivered', namespace: 'test' }), true);
  assert.equal(isSimulatedOrder({ ref: 'MV-REAL1', status: 'delivered', slipRef: '20261222001', couponCode: 'WELCOME10' }), false);
});
