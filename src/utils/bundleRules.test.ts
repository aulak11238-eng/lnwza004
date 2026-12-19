import test from 'node:test';
import assert from 'node:assert/strict';
import { BUNDLE_MAX_DISCOUNT_THB, computeBundleSummary } from './bundleRules';

test('computeBundleSummary calculates progressive bundle discounts and respects max cap', () => {
  const one = computeBundleSummary([100]);
  assert.equal(one.discountPercent, 0);
  assert.equal(one.discountAmount, 0);
  assert.equal(one.progressPercent, 33);

  const two = computeBundleSummary([100, 200]);
  assert.equal(two.discountPercent, 5);
  assert.equal(two.discountAmount, 15);
  assert.equal(two.finalTotal, 285);

  const three = computeBundleSummary([100, 200, 200]);
  assert.equal(three.discountPercent, 12);
  assert.equal(three.discountAmount, 60);
  assert.equal(three.progressPercent, 100);

  const huge = computeBundleSummary([2000, 2000, 2000]);
  assert.equal(huge.discountAmount, BUNDLE_MAX_DISCOUNT_THB);
});
