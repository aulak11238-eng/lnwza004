import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBaht, formatBahtWithSign } from './money';

test('formatBaht hides decimals for whole baht', () => {
  assert.equal(formatBaht(149), '149');
  assert.equal(formatBaht(1234), '1,234');
  assert.equal(formatBaht(0), '0');
});

test('formatBaht always shows satang with two digits', () => {
  assert.equal(formatBaht(141.55), '141.55');
  assert.equal(formatBaht(119.2), '119.20');
  assert.equal(formatBahtWithSign(99.5), '฿99.50');
});

test('formatBaht guards non-finite values', () => {
  assert.equal(formatBaht(Number.NaN), '0');
  assert.equal(formatBaht(Number.POSITIVE_INFINITY), '0');
});
