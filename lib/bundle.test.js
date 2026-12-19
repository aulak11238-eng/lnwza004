import test from 'node:test';
import assert from 'node:assert/strict';
import { BUNDLE_MAX_DISCOUNT_THB, computeBundleDiscount } from './bundle.js';

test('computeBundleDiscount returns no discount for 0 or 1 item', () => {
  assert.equal(computeBundleDiscount([]).applied, false);
  assert.equal(computeBundleDiscount([100]).applied, false);
});

test('computeBundleDiscount applies 5% for 2 items and 12% for 3+ items', () => {
  const two = computeBundleDiscount([40, 60]);
  assert.equal(two.applied, true);
  assert.equal(two.code, 'BUNDLE5');
  assert.equal(two.discountAmount, 5);
  assert.equal(two.finalPrice, 95);

  const three = computeBundleDiscount([100, 100, 100]);
  assert.equal(three.applied, true);
  assert.equal(three.code, 'BUNDLE12');
  assert.equal(three.discountAmount, 36);
  assert.equal(three.finalPrice, 264);
});

test('computeBundleDiscount respects max cap and keeps >= 1 THB payable', () => {
  const capped = computeBundleDiscount([1500, 1500, 1500]);
  assert.equal(capped.discountAmount, BUNDLE_MAX_DISCOUNT_THB);
  assert.equal(capped.finalPrice, 4500 - BUNDLE_MAX_DISCOUNT_THB);

  const tiny = computeBundleDiscount([0.8, 0.8]);
  assert.ok(tiny.finalPrice >= 1);
});
