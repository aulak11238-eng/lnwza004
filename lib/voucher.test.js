import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractVoucherCode,
  normalizePayerName,
  parseVoucherVerifyResponse
} from './voucher.js';

test('extractVoucherCode validates gift.truemoney.com URLs strictly', () => {
  assert.equal(
    extractVoucherCode('https://gift.truemoney.com/campaign/?v=0193abcDEF123456'),
    '0193abcDEF123456'
  );
  assert.equal(extractVoucherCode('https://evil.example/?v=0193abcDEF123456'), null);
  assert.equal(extractVoucherCode('http://gift.truemoney.com/campaign/?v=0193abcDEF123456'), null);
  assert.equal(extractVoucherCode('not-a-url'), null);
});

test('normalizePayerName strips Thai/English honorifics and returns first name', () => {
  assert.equal(normalizePayerName('นาย สมชาย ใจดี'), 'สมชาย');
  assert.equal(normalizePayerName('Ms. Jane Doe'), 'Jane');
  assert.equal(normalizePayerName('Mrs Jane Doe'), 'Jane');
});

test('parseVoucherVerifyResponse detects valid, exhausted, and invalid vouchers', () => {
  const valid = parseVoucherVerifyResponse({
    status: { message: 'success' },
    data: {
      owner_profile: { full_name: 'นางสาว มะลิ ใจดี' },
      voucher: { amount_baht: '69.00', available: 1 }
    }
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.amount, 69);

  const empty = parseVoucherVerifyResponse({
    status: { message: 'success' },
    data: {
      owner_profile: { full_name: 'นาย ก้อง' },
      voucher: { amount_baht: '50.00', available: 0 }
    }
  });
  assert.equal(empty.ok, false);
  assert.match(empty.error, /หมดแล้ว/);

  const bad = parseVoucherVerifyResponse({ status: { message: 'VOUCHER_NOT_FOUND' } });
  assert.equal(bad.ok, false);
});
