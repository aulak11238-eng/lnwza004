import test from 'node:test';
import assert from 'node:assert/strict';
import { isSingleUnitProduct, maxQtyForProduct } from './cartRules';

test('membership plans are single unit per order', () => {
  assert.equal(isSingleUnitProduct('plan_pro_30d'), true);
  assert.equal(isSingleUnitProduct('plan_studio_30d', 'service'), true);
  assert.equal(maxQtyForProduct({ id: 'plan_pro_30d', unlimited: true }), 1);
});

test('ai packs are single unit, normal stock keeps its cap', () => {
  assert.equal(maxQtyForProduct({ id: 'ai_starter', category: 'ai', unlimited: true }), 1);
  assert.equal(maxQtyForProduct({ id: 'key_1', category: 'digital', availableCount: 3 }), 3);
  assert.equal(maxQtyForProduct({ id: 'svc_1', category: 'service', unlimited: true }), undefined);
  assert.equal(maxQtyForProduct({ id: 'key_2', category: 'digital', availableCount: 0 }), 0);
});
