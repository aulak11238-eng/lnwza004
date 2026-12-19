import test from 'node:test';
import assert from 'node:assert/strict';
import type { SavedCouponItem } from '../types';
import {
  countDeadCoupons,
  evaluateCouponForSubtotal,
  isCouponDead,
  pickBestCouponForSubtotal
} from './couponSmart';

const baseCoupon = (overrides: Partial<SavedCouponItem>): SavedCouponItem => ({
  code: 'TEST10',
  label: 'ลด 10%',
  source: 'arcade',
  discountType: 'percent',
  discountValue: 10,
  minSpend: 40,
  maxDiscount: 35,
  status: 'active',
  valid: true,
  createdAt: '2026-12-19T00:00:00.000Z',
  ...overrides
});

test('evaluateCouponForSubtotal computes percent cap, missing spend, and dead coupons', () => {
  const belowMin = evaluateCouponForSubtotal(baseCoupon({ minSpend: 100 }), 75);
  assert.equal(belowMin.usable, false);
  assert.equal(belowMin.missingSpend, 25);

  const capped = evaluateCouponForSubtotal(baseCoupon({ discountValue: 20, maxDiscount: 30 }), 500);
  assert.equal(capped.usable, true);
  assert.equal(capped.savings, 30);

  const dead = evaluateCouponForSubtotal(baseCoupon({ valid: false, status: 'expired', statusReason: 'หมดอายุแล้ว' }), 200);
  assert.equal(dead.dead, true);
  assert.equal(dead.usable, false);
  assert.equal(isCouponDead(baseCoupon({ status: 'used' })), true);
});

test('pickBestCouponForSubtotal chooses highest usable discount and ignores dead or ineligible coupons', () => {
  const coupons: SavedCouponItem[] = [
    baseCoupon({ code: 'EXPIRED', valid: false, status: 'expired', discountValue: 50 }),
    baseCoupon({ code: 'SMALL10', discountType: 'percent', discountValue: 10, minSpend: 40, maxDiscount: 35 }),
    baseCoupon({ code: 'BIGFIX', discountType: 'fixed', discountValue: 25, minSpend: 100 }),
    baseCoupon({ code: 'VIP', discountType: 'fixed', discountValue: 80, minSpend: 500 })
  ];
  assert.equal(countDeadCoupons(coupons), 1);

  const bestAt150 = pickBestCouponForSubtotal(coupons, 150);
  assert.equal(bestAt150?.coupon.code, 'BIGFIX');
  assert.equal(bestAt150?.evaluation.savings, 25);

  const bestAt60 = pickBestCouponForSubtotal(coupons, 60);
  assert.equal(bestAt60?.coupon.code, 'SMALL10');
  assert.equal(bestAt60?.evaluation.savings, 6);
});
