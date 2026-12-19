import test from 'node:test';
import assert from 'node:assert/strict';
import { computeLoyaltyDiscount, computeLoyaltyProfile, parseBulkStockItems } from './loyalty.js';

test('computeLoyaltyProfile calculates tiers and remaining spend accurately', () => {
  const starter = computeLoyaltyProfile(120);
  assert.equal(starter.tier, 'member');
  assert.equal(starter.discountPercent, 0);
  assert.equal(starter.nextTier, 'Silver VIP');
  assert.equal(starter.remainingToNext, 180);

  const silver = computeLoyaltyProfile(300);
  assert.equal(silver.tier, 'silver');
  assert.equal(silver.discountPercent, 3);
  assert.equal(silver.nextTier, 'Gold VIP');

  const gold = computeLoyaltyProfile(1500);
  assert.equal(gold.tier, 'gold');
  assert.equal(gold.discountPercent, 5);

  const diamond = computeLoyaltyProfile(3500);
  assert.equal(diamond.tier, 'diamond');
  assert.equal(diamond.discountPercent, 8);
  assert.equal(diamond.nextTier, null);
  assert.equal(diamond.progressPercent, 100);
});

test('computeLoyaltyDiscount caps discount safely to keep >= 1 THB payable', () => {
  const disc = computeLoyaltyDiscount(100, 1200);
  assert.equal(disc.applied, true);
  assert.equal(disc.code, 'VIP_GOLD');
  assert.equal(disc.discountAmount, 5);
  assert.equal(disc.finalPrice, 95);

  const tiny = computeLoyaltyDiscount(1.02, 5000);
  assert.equal(tiny.finalPrice >= 1, true);
});

test('parseBulkStockItems cleans CSV/multiline entries and deduplicates cleanly', () => {
  const out = parseBulkStockItems('KEY-001\n"KEY-002", KEY-003\nKEY-001\n\nhttps://example.com/redeem?a=1,2');
  assert.deepEqual(out, ['KEY-001', 'KEY-002', 'KEY-003', 'https://example.com/redeem?a=1,2']);
});
