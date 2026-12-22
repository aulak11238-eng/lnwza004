import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bahtToSatang, buildBalanceSnapshot, buildCouponShadowCase,
  buildWalletLedgerShadowCase, buildWalletReconciliationShadowCase,
  buildSimulatedOrderShadowCase, createRustShadow
} from './rustShadow.js';
import { computeCouponDiscount } from './coupons.js';

// โทเคนสำหรับเทสต์เท่านั้น ไม่ใช่ secret จริง
const TEST_ENV = {
  MEOVV_RUST_SHADOW: '1',
  MEOVV_CORE_AUTH_TOKEN: 'test-token-0123456789abcdef',
  MEOVV_RUST_CORE_URL: 'http://127.0.0.1:8787'
};
const USER = '123456789012345678';

function fakeFetch(responseBody, { status = 200 } = {}) {
  const calls = [];
  const impl = async (url, options) => {
    calls.push({ url, options });
    return { ok: status >= 200 && status < 300, status, json: async () => responseBody };
  };
  return { impl, calls };
}

test('ปิดเป็นค่าเริ่มต้น: ไม่ตั้งสวิตช์ ไม่เรียกเครือข่ายเลย', async () => {
  const { impl, calls } = fakeFetch({ ok: true });
  const shadow = createRustShadow({ env: {}, fetchImpl: impl });
  assert.equal(shadow.status().enabled, false);
  assert.equal(shadow.status().decidesMoney, false);
  const result = await shadow.compareBalances({ [USER]: 65.9 });
  assert.equal(result.skipped, true);
  assert.equal(result.reason, 'disabled');
  const commerce = await shadow.compareCommerce([{ domain: 'wallet_adjust', input: {}, observed: {} }]);
  assert.equal(commerce.reason, 'disabled');
  assert.equal(calls.length, 0);
});

test('เปิดสวิตช์แต่ไม่มีโทเคนหรือ URL ไม่ใช่ loopback: ไม่ส่งอะไรออกไป', async () => {
  const { impl, calls } = fakeFetch({ ok: true });
  const noToken = createRustShadow({ env: { MEOVV_RUST_SHADOW: '1' }, fetchImpl: impl });
  assert.equal((await noToken.compareBalances({ [USER]: 1 })).reason, 'missing_token');
  // URL ออกเครือข่ายต้องถูกปฏิเสธ โทเคนภายในห้ามหลุดออกนอกเครื่อง
  const remote = createRustShadow({
    env: { ...TEST_ENV, MEOVV_RUST_CORE_URL: 'http://example.com:8787' },
    fetchImpl: impl
  });
  assert.equal(remote.status().urlOk, false);
  assert.equal((await remote.compareBalances({ [USER]: 1 })).reason, 'url_not_loopback');
  assert.equal(calls.length, 0);
  // สถานะต้องไม่เปิดเผยโทเคน
  assert.equal(JSON.stringify(remote.status()).includes(TEST_ENV.MEOVV_CORE_AUTH_TOKEN), false);
});

test('แปลงยอดเป็นสตางค์และตัด ID ที่ไม่ใช่ Discord ID', () => {
  assert.equal(bahtToSatang(134.1), 13410);
  assert.equal(bahtToSatang('65.90'), 6590);
  assert.equal(bahtToSatang('ไม่ใช่ตัวเลข'), null);
  const snapshot = buildBalanceSnapshot({ [USER]: 65.9, 'ไม่ใช่ไอดี': 100, '999999999999999999': 'พัง' });
  assert.deepEqual(snapshot, [{ account_id: `wallet:${USER}`, balance_satang: 6590 }]);
});

test('เทียบยอดสำเร็จ: ส่ง snapshot สตางค์พร้อม auth และบันทึกรอบเลื่อนขั้น', async () => {
  const { impl, calls } = fakeFetch({
    ok: true, mode: 'shadow', matched: 1, mismatched: 0, clean: true, totalAbsDiffSatang: 0, diffs: []
  });
  const runs = [];
  const shadow = createRustShadow({
    env: TEST_ENV, fetchImpl: impl, recordRun: run => runs.push(run), now: () => 123
  });
  const result = await shadow.compareBalances({ [USER]: 65.9 });
  assert.equal(result.ok, true);
  assert.equal(result.clean, true);
  assert.equal(result.decidesMoney, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:8787/v1/shadow/compare');
  assert.equal(calls[0].options.headers.authorization, `Bearer ${TEST_ENV.MEOVV_CORE_AUTH_TOKEN}`);
  const payload = JSON.parse(calls[0].options.body);
  assert.deepEqual(payload.balances, [{ account_id: `wallet:${USER}`, balance_satang: 6590 }]);
  assert.equal(payload.now_ms, 123);
  assert.deepEqual(runs, [{ source: 'rust-shadow', matched: 1, mismatched: 0, totalAbsDiffSatang: 0 }]);
});

test('เทียบพฤติกรรม: ส่งเคสไป endpoint เงา จำกัดจำนวนต่อรอบ', async () => {
  const { impl, calls } = fakeFetch({
    ok: true, mode: 'shadow', decidesMoney: false, total: 1, matched: 1, mismatched: 0, clean: true, results: []
  });
  const shadow = createRustShadow({ env: TEST_ENV, fetchImpl: impl });
  const result = await shadow.compareCommerce([{
    domain: 'wallet_adjust',
    input: { user_id: USER, balance_satang: 20000, delta_satang: -13410 },
    observed: { ok: true, amount_satang: 6590, secondary_satang: 20000 }
  }]);
  assert.equal(result.ok, true);
  assert.equal(calls[0].url, 'http://127.0.0.1:8787/v1/shadow/commerce');
  assert.equal((await shadow.compareCommerce([])).reason, 'no_cases');
  assert.equal(calls.length, 1);
});

test('Rust ล่มหรือตอบ error: คืนผลข้ามรอบ ไม่ throw ใส่ธุรกรรมหลัก', async () => {
  const down = createRustShadow({
    env: TEST_ENV,
    fetchImpl: async () => { throw new Error('connect ECONNREFUSED'); }
  });
  const result = await down.compareBalances({ [USER]: 1 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'unreachable');
  const { impl } = fakeFetch({ ok: false, error: 'auth token ไม่ถูกต้อง' }, { status: 401 });
  const unauthorized = createRustShadow({ env: TEST_ENV, fetchImpl: impl });
  assert.equal((await unauthorized.compareBalances({ [USER]: 1 })).reason, 'http_401');
});

test('รอบเทียบว่างไม่บันทึกรอบสะอาด และสายเทียบไม่รู้จักถูกตัดก่อนส่ง', async () => {
  assert.equal(bahtToSatang(1.005), 101);
  const { impl, calls } = fakeFetch({ ok: true, matched: 0, mismatched: 0, totalAbsDiffSatang: 0 });
  const runs = [];
  const shadow = createRustShadow({ env: TEST_ENV, fetchImpl: impl, recordRun: run => runs.push(run) });
  const empty = await shadow.compareBalances({});
  assert.equal(empty.skipped, true);
  assert.equal(empty.reason, 'no_balances');
  const invalid = await shadow.compareCommerce([
    { domain: 'สายที่ไม่มีจริง', input: {}, observed: { ok: true } }
  ]);
  assert.equal(invalid.skipped, true);
  assert.equal(invalid.reason, 'invalid_cases');
  assert.equal(invalid.droppedInvalidCases, 1);
  assert.equal(calls.length, 0);
  assert.equal(runs.length, 0);
});

test('ตัวสร้างเคสเงาคูปอง กระเป๋า กระทบยอด ตรงรูปที่ Rust รับและผลต่างเป็นศูนย์ตามสูตร', () => {
  const coupon = {
    code: 'PCT10', discountType: 'percent', discountValue: 10,
    minSpend: 0, maxDiscount: 0, maxUses: 100, usedCount: 1, reservedCount: 2,
    active: true, expiresAt: '', guildId: ''
  };
  // ราคาเศษสตางค์ครึ่งพอดี Node กับสูตร Rust ต้องได้ส่วนลดเท่ากัน
  const result = computeCouponDiscount({ price: 1.45, coupon });
  const couponCase = buildCouponShadowCase({ price: 1.45, coupon, result, nowMs: 123 });
  assert.equal(couponCase.domain, 'coupon_claim');
  assert.equal(couponCase.input.price_satang, 145);
  assert.equal(couponCase.input.coupon.percent_x100, 1000);
  assert.equal(couponCase.input.coupon.reserved_count, 2);
  const rustDiscount = Math.floor((145 * 1000 + 5000) / 10000);
  assert.equal(couponCase.observed.amount_satang, rustDiscount);
  assert.equal(couponCase.observed.secondary_satang, 145 - rustDiscount);
  // เคสปฏิเสธส่งแค่ ok เพราะ Rust คืนยอดศูนย์ตอนปฏิเสธ ส่งยอดเต็มไปจะต่างเทียม
  const rejected = computeCouponDiscount({ price: 1.45, coupon: { ...coupon, usedCount: 100 } });
  const rejectedCase = buildCouponShadowCase({ price: 1.45, coupon, result: rejected, nowMs: 123 });
  assert.deepEqual(rejectedCase.observed, { ok: false });

  const applied = buildWalletLedgerShadowCase({
    userId: USER, balanceBeforeSatang: 5000, deltaSatang: -1500,
    outcome: { duplicate: false, previousSatang: 5000, balanceAfterSatang: 3500 }
  });
  assert.deepEqual(applied.observed, {
    ok: true, amount_satang: 3500, secondary_satang: 5000, status: 'applied'
  });
  const duplicate = buildWalletLedgerShadowCase({
    userId: USER, balanceBeforeSatang: 9000, deltaSatang: -1500,
    existing: { sameUser: true, deltaSatang: -1500, balanceAfterSatang: 3500 },
    outcome: { duplicate: true, previousSatang: 5000, currentBalanceSatang: 9000 }
  });
  assert.deepEqual(duplicate.observed, {
    ok: true, amount_satang: 9000, secondary_satang: 5000, status: 'duplicate'
  });
  const conflict = buildWalletLedgerShadowCase({
    userId: USER, balanceBeforeSatang: 5000, deltaSatang: -1500,
    existing: { sameUser: false, deltaSatang: -1500, balanceAfterSatang: 3500 },
    outcome: { ok: false, code: 'WALLET_IDEMPOTENCY_CONFLICT' }
  });
  assert.deepEqual(conflict.observed, { ok: false });

  const clean = buildWalletReconciliationShadowCase({
    discordUserId: USER, balanceSatang: 3500, ledgerTotalSatang: 3500
  });
  assert.deepEqual(clean.observed, {
    ok: true, amount_satang: 0, secondary_satang: 3500, status: 'ok'
  });
  const diff = buildWalletReconciliationShadowCase({
    discordUserId: USER, balanceSatang: 3400, ledgerTotalSatang: 3500
  });
  assert.deepEqual(diff.observed, {
    ok: false, amount_satang: -100, secondary_satang: 3500, status: 'diff'
  });
});

test('ตัวสร้างเคสเงาใบจำลองแยกยอดจริง ไม่ปนยอดขายจริง', () => {
  const real = buildSimulatedOrderShadowCase({
    ref: 'MV-CCCC3333', status: 'delivered', price: 149, paidAmount: 149,
    paymentMethod: 'promptpay'
  });
  assert.equal(real.domain, 'simulated_order');
  assert.deepEqual(real.observed, {
    ok: true, amount_satang: 14900, secondary_satang: 0, status: 'real'
  });
  const sim = buildSimulatedOrderShadowCase({
    ref: 'TEST-ABC123', status: 'delivered', price: 59, paidAmount: 0
  });
  assert.deepEqual(sim.observed, {
    ok: false, amount_satang: 0, secondary_satang: 5900, status: 'simulated'
  });
  assert.equal(sim.input.order_ref, 'TEST-ABC123');
  const simSnake = buildSimulatedOrderShadowCase({
    ref: 'MV-DDDD4444', status: 'paid', price: 199, paidAmount: 199,
    payment_method: 'เครดิตจำลอง', voucher_codes_json: '["TEST-XYZ"]'
  });
  assert.equal(simSnake.observed.status, 'simulated');
  assert.equal(simSnake.observed.secondary_satang, 19900);
  assert.deepEqual(simSnake.input.voucher_codes, ['TEST-XYZ']);
  assert.equal(buildSimulatedOrderShadowCase(null), null);
});
