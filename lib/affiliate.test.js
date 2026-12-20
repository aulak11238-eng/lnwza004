import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AFFILIATE_PAYOUT_TYPE,
  affiliateTierForStats,
  assessAffiliateFraudSignals,
  buildAffiliateLink,
  detectReferralCycle,
  evaluateAffiliateCommission,
  extractAffiliateCode,
  planAffiliateWithdrawal,
  sanitizeAffiliateConfig,
  summarizeAffiliateReport
} from './affiliate.js';

const REFERRER = '911111111111111111';
const BUYER = '922222222222222222';
const THIRD = '933333333333333333';

function paidOrder(overrides = {}) {
  return {
    ref: 'MV-TEST01',
    status: 'delivered',
    category: 'service',
    title: 'แพ็กเกจจัดเซิร์ฟเวอร์',
    price: 200,
    paidAmount: 200,
    discordUserId: BUYER,
    referrerDiscordId: REFERRER,
    refundedAt: '',
    ...overrides
  };
}

test('buildAffiliateLink builds safe store links and rejects unsafe bases', () => {
  assert.equal(
    buildAffiliateLink('https://meovvverse.ai.studio', 'mv1234abcd'),
    'https://meovvverse.ai.studio/store?ref=MV1234ABCD'
  );
  assert.equal(buildAffiliateLink('', 'MV1234ABCD', { campaign: 'Launch Day!' }), '/store?ref=MV1234ABCD&utm_campaign=launchday');
  assert.equal(buildAffiliateLink('javascript:alert(1)', 'MV1234ABCD'), '');
  assert.equal(buildAffiliateLink('http://evil.example.com', 'MV1234ABCD'), '');
  assert.equal(buildAffiliateLink('https://meovvverse.ai.studio', 'x'), '');
  // credentials ใน baseUrl ต้องถูกตัดทิ้ง
  const link = buildAffiliateLink('https://user:pass@meovvverse.ai.studio/store?x=1', 'MV1234ABCD');
  assert.ok(!link.includes('pass'));
  assert.ok(link.includes('ref=MV1234ABCD'));
});

test('extractAffiliateCode parses links, query strings and bare codes', () => {
  assert.equal(extractAffiliateCode('https://meovvverse.ai.studio/store?ref=mv1234abcd&utm_campaign=a'), 'MV1234ABCD');
  assert.equal(extractAffiliateCode('/store?ref=MV1234ABCD'), 'MV1234ABCD');
  assert.equal(extractAffiliateCode('mv1234abcd'), 'MV1234ABCD');
  assert.equal(extractAffiliateCode('https://meovvverse.ai.studio/store'), '');
  assert.equal(extractAffiliateCode(''), '');
  assert.equal(extractAffiliateCode('!!'), '');
});

test('evaluateAffiliateCommission pays only on truly paid orders', () => {
  const ok = evaluateAffiliateCommission(paidOrder());
  assert.equal(ok.eligible, true);
  assert.equal(ok.commissionThb, 10); // 5% ของ 200
  assert.equal(ok.payoutType, AFFILIATE_PAYOUT_TYPE);

  for (const status of ['pending_payment', 'pending_review', 'cancelled', '']) {
    const res = evaluateAffiliateCommission(paidOrder({ status }));
    assert.equal(res.eligible, false, status);
    assert.equal(res.commissionThb, 0);
  }
  assert.equal(evaluateAffiliateCommission(paidOrder({ refundedAt: '2026-12-21T00:00:00.000Z' })).code, 'refunded');
  assert.equal(evaluateAffiliateCommission(paidOrder({ paidAmount: 0 })).eligible, false);
  assert.equal(evaluateAffiliateCommission(paidOrder({ paidAmount: 5, price: 5 })).code, 'below_min_order');
  // ราคาเต็มสูงแต่จ่ายจริงน้อย ใช้ยอดจ่ายจริงเท่านั้น
  const partial = evaluateAffiliateCommission(paidOrder({ price: 1000, paidAmount: 100 }));
  assert.equal(partial.commissionThb, 5);
});

test('evaluateAffiliateCommission blocks self-referral, cycles and forbidden categories', () => {
  assert.equal(
    evaluateAffiliateCommission(paidOrder({ discordUserId: REFERRER })).code,
    'self_referral'
  );
  // A ชวน B มาก่อน แล้ว B จะชวน A กลับ = วงจร
  const cycle = evaluateAffiliateCommission(
    paidOrder({ discordUserId: REFERRER, referrerDiscordId: BUYER }),
    {},
    { edges: [{ referrerId: REFERRER, buyerId: BUYER }] }
  );
  assert.equal(cycle.code, 'referral_cycle');
  // วงจรยาว A→B→C แล้ว C ชวน A
  assert.equal(
    detectReferralCycle(
      [
        { referrerId: REFERRER, buyerId: BUYER },
        { referrerId: BUYER, buyerId: THIRD }
      ],
      THIRD,
      REFERRER
    ),
    true
  );
  assert.equal(detectReferralCycle([{ referrerId: REFERRER, buyerId: BUYER }], REFERRER, THIRD), false);
  for (const category of ['nitro', 'account', 'token', 'member_boost']) {
    assert.equal(evaluateAffiliateCommission(paidOrder({ category })).code, 'blocked_category', category);
  }
});

test('evaluateAffiliateCommission applies per-order, daily, monthly and per-buyer caps', () => {
  // เพดานต่อออเดอร์ 250
  const big = evaluateAffiliateCommission(paidOrder({ price: 100000, paidAmount: 100000 }));
  assert.equal(big.commissionThb, 250);

  const daily = evaluateAffiliateCommission(paidOrder(), {}, { earnedTodayThb: 495 });
  assert.equal(daily.eligible, true);
  assert.equal(daily.commissionThb, 5);
  assert.deepEqual(daily.cappedBy, ['daily_cap']);

  assert.equal(evaluateAffiliateCommission(paidOrder(), {}, { earnedTodayThb: 500 }).code, 'daily_cap');
  assert.equal(evaluateAffiliateCommission(paidOrder(), {}, { earnedThisMonthThb: 3000 }).code, 'monthly_cap');
  assert.equal(
    evaluateAffiliateCommission(paidOrder(), {}, { earnedFromBuyerThisMonthThb: 250 }).code,
    'buyer_monthly_cap'
  );
});

test('evaluateAffiliateCommission pays only the delta on installment orders', () => {
  // มัดจำ 50% ของ 120 จ่ายค่าคอมฯ ไปแล้ว 3 บาท จ่ายครบ 120 ต้องได้เพิ่มอีก 3 ไม่ใช่ 6 ซ้ำ
  const second = evaluateAffiliateCommission(
    paidOrder({ price: 120, paidAmount: 120 }),
    {},
    { alreadyPaidCommissionThb: 3 }
  );
  assert.equal(second.eligible, true);
  assert.equal(second.grossCommissionThb, 6);
  assert.equal(second.commissionThb, 3);

  const done = evaluateAffiliateCommission(paidOrder(), {}, { alreadyPaidCommissionThb: 10 });
  assert.equal(done.eligible, false);
  assert.equal(done.code, 'already_paid');
});

test('affiliate tiers scale rate with real paid orders and sales', () => {
  assert.equal(affiliateTierForStats({ paidOrders: 0, grossSalesThb: 0 }).id, 'bronze');
  assert.equal(affiliateTierForStats({ paidOrders: 10, grossSalesThb: 0 }).ratePercent, 7);
  assert.equal(affiliateTierForStats({ paidOrders: 0, grossSalesThb: 10000 }).id, 'gold');
  const silver = affiliateTierForStats({ paidOrders: 12, grossSalesThb: 3500 });
  assert.equal(silver.nextTier.id, 'gold');
  assert.equal(silver.ordersToNextTier, 18);
});

test('summarizeAffiliateReport splits pending hold, available, withdrawn and clawed back', () => {
  const now = Date.parse('2026-12-21T00:00:00.000Z');
  const report = summarizeAffiliateReport(
    [
      { orderRef: 'MV-1', buyerId: BUYER, paidAmountThb: 200, commissionThb: 10, status: 'pending', createdAt: '2026-12-10T00:00:00.000Z' },
      { orderRef: 'MV-2', buyerId: THIRD, paidAmountThb: 399, commissionThb: 19.95, status: 'pending', createdAt: '2026-12-20T00:00:00.000Z' },
      { orderRef: 'MV-3', buyerId: BUYER, paidAmountThb: 149, commissionThb: 7.45, status: 'withdrawn', createdAt: '2026-12-01T00:00:00.000Z' },
      { orderRef: 'MV-4', buyerId: BUYER, paidAmountThb: 100, commissionThb: 5, status: 'clawed_back', createdAt: '2026-12-05T00:00:00.000Z' },
      { orderRef: 'MV-5', buyerId: BUYER, paidAmountThb: 100, commissionThb: 5, status: 'rejected', createdAt: '2026-12-05T00:00:00.000Z' }
    ],
    {},
    now
  );
  assert.equal(report.paidOrders, 3);
  assert.equal(report.uniqueBuyers, 2);
  assert.equal(report.grossSalesThb, 748);
  assert.equal(report.availableThb, 10); // พ้น hold 3 วันแล้ว
  assert.equal(report.pendingHoldThb, 19.95); // ยังอยู่ในช่วงกันคืนเงิน
  assert.equal(report.withdrawnThb, 7.45);
  assert.equal(report.clawedBackThb, 5);
  assert.equal(report.canWithdraw, false); // available 10 < ขั้นต่ำ 20
});

test('planAffiliateWithdrawal allows wallet credit only, never cash', () => {
  const ok = planAffiliateWithdrawal({ amountThb: 50, availableThb: 80 });
  assert.equal(ok.ok, true);
  assert.equal(ok.payoutType, 'wallet_credit');
  assert.equal(ok.cashPayout, false);
  assert.equal(ok.remainingAvailableThb, 30);

  for (const method of ['promptpay', 'bank_transfer', 'cash', 'truemoney']) {
    const res = planAffiliateWithdrawal({ amountThb: 50, availableThb: 80, method });
    assert.equal(res.ok, false, method);
    assert.equal(res.code, 'cash_payout_not_supported');
  }
  assert.equal(planAffiliateWithdrawal({ amountThb: 10, availableThb: 80 }).code, 'below_min_withdraw');
  assert.equal(planAffiliateWithdrawal({ amountThb: 2000, availableThb: 5000 }).code, 'above_max_withdraw');
  assert.equal(planAffiliateWithdrawal({ amountThb: 100, availableThb: 80 }).code, 'insufficient_available');
});

test('assessAffiliateFraudSignals blocks self, holds same-device, allows shared IP alone', () => {
  assert.equal(assessAffiliateFraudSignals({ referrerId: REFERRER, buyerId: REFERRER }).action, 'block');
  assert.equal(assessAffiliateFraudSignals({ sameDeviceHash: true }).action, 'hold_for_review');
  assert.equal(assessAffiliateFraudSignals({ sameIpHash: true }).action, 'allow');
  assert.equal(assessAffiliateFraudSignals({}).riskScore, 0);
});

test('sanitizeAffiliateConfig clamps unsafe values to safe ranges', () => {
  const cfg = sanitizeAffiliateConfig({ ratePercent: 999, maxPerOrderThb: -5, holdDays: 999 });
  assert.equal(cfg.ratePercent, 30);
  assert.equal(cfg.maxPerOrderThb, 1);
  assert.equal(cfg.holdDays, 30);
  assert.equal(sanitizeAffiliateConfig({ enabled: false }).enabled, false);
  assert.equal(sanitizeAffiliateConfig().ratePercent, 5);
});
