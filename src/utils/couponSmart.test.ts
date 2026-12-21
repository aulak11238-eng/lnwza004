import test from 'node:test';
import assert from 'node:assert/strict';
import type { SavedCouponItem } from '../types';
import {
  computeAppliedCouponDiscount,
  countDeadCoupons,
  createCouponRequestGuard,
  evaluateCouponForSubtotal,
  isCouponDead,
  normalizeCouponCode,
  pickBestCouponForSubtotal,
  appliedCouponForScope,
  couponDiscountForScope,
  createCouponFieldStore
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

test('ส่วนลดตรงสูตรเซิร์ฟเวอร์ เหลือจ่ายอย่างน้อย 1 บาท', () => {
  // คูปองลด 50 บาทกับยอด 40 บาท ลดได้จริง 39 บาท ไม่ใช่ 40
  assert.equal(
    computeAppliedCouponDiscount({ discountType: 'fixed', discountValue: 50, maxDiscount: 0, minSpend: 0 }, 40),
    39
  );
  assert.equal(evaluateCouponForSubtotal(baseCoupon({ discountType: 'fixed', discountValue: 50, minSpend: 0 }), 40).savings, 39);
  // ยอดยังไม่ถึงขั้นต่ำ ส่วนลดเป็นศูนย์ทันที
  assert.equal(
    computeAppliedCouponDiscount({ discountType: 'percent', discountValue: 10, maxDiscount: 0, minSpend: 100 }, 60),
    0
  );
  assert.equal(normalizeCouponCode('  meovv10 '), 'MEOVV10');
});

test('ถอดคูปองแล้วคำตอบตรวจที่มาช้าต้องไม่ทำให้คูปองกลับมา', () => {
  const guard = createCouponRequestGuard();
  const slowToken = guard.begin();
  guard.invalidate(); // ผู้ใช้กดถอดคูปองระหว่างรอคำตอบ
  assert.equal(guard.isCurrent(slowToken), false);
  // สลับไปโค้ดใหม่ คำตอบโค้ดเก่าต้องถูกทิ้ง โค้ดใหม่เท่านั้นที่ใช้ได้
  const oldToken = guard.begin();
  const newToken = guard.begin();
  assert.equal(guard.isCurrent(oldToken), false);
  assert.equal(guard.isCurrent(newToken), true);
});

test('ช่องคูปองช่องเดียว: ใส่ในตะกร้าแล้วหน้าจ่ายเงินเห็นโค้ดและส่วนลดเดียวกัน', async () => {
  const store = createCouponFieldStore();
  const validate = async (code: string) => code === 'MEOVV10'
    ? { ok: true, code, discountType: 'percent', discountValue: 10, maxDiscount: 35, minSpend: 40, discountAmount: 20 }
    : { ok: false, error: 'ไม่พบรหัสคูปองนี้' };
  const result = await store.apply(' meovv10 ', 200, '', validate);
  assert.equal(result.ok, true);
  // สองจออ่านสถานะก้อนเดียวกัน ส่วนลดคำนวณสูตรเดียวกันจึงตรงกัน
  assert.equal(store.getState().applied?.code, 'MEOVV10');
  assert.equal(couponDiscountForScope(store.getState().applied, '', 200), 20);
  assert.equal(couponDiscountForScope(store.getState().applied, '', 500), 35);
  // ยอดลดต่ำกว่าขั้นต่ำ ส่วนลดเป็นศูนย์ทั้งสองจอ โค้ดยังอยู่ในช่องเดียวเดิม
  assert.equal(couponDiscountForScope(store.getState().applied, '', 30), 0);
  // โค้ดร้านหลักไม่หลุดไปลดออเดอร์ร้านเซิร์ฟ
  assert.equal(appliedCouponForScope(store.getState().applied, '123456789012345678'), null);
  assert.equal(couponDiscountForScope(store.getState().applied, '123456789012345678', 200), 0);
});

test('ช่องคูปองช่องเดียว: พิมพ์โค้ดผิดคูปองเดิมไม่หลุด ถอดแล้วคำตอบช้าไม่พากลับมา', async () => {
  const store = createCouponFieldStore();
  await store.apply('GOOD10', 200, '', async code => ({
    ok: true, code, discountType: 'percent', discountValue: 10, maxDiscount: 0, minSpend: 0, discountAmount: 20
  }));
  const failed = await store.apply('WRONG', 200, '', async () => ({ ok: false, error: 'ไม่พบรหัสคูปองนี้' }));
  assert.equal(failed.ok, false);
  assert.equal(store.getState().applied?.code, 'GOOD10');
  assert.equal(store.getState().input, 'GOOD10');

  let release: (value: { ok: boolean; code: string; discountType: string; discountValue: number; maxDiscount: number; minSpend: number }) => void = () => {};
  const pending = store.apply('SLOW10', 200, '', () => new Promise(resolve => { release = resolve; }));
  store.clear();
  release({ ok: true, code: 'SLOW10', discountType: 'percent', discountValue: 10, maxDiscount: 0, minSpend: 0 });
  await pending;
  assert.equal(store.getState().applied, null);
  assert.equal(store.getState().input, '');
});

test('ช่องพิมพ์ผูกขอบเขตร้าน โค้ดที่พิมพ์ค้างอีกร้านไม่ปนมาอีกช่อง', () => {
  const store = createCouponFieldStore();
  store.setInput('GUILD10', '123456789012345678');
  assert.equal(store.getState().inputGuildId, '123456789012345678');
  store.setInput('MAIN10', '');
  assert.equal(store.getState().input, 'MAIN10');
  assert.equal(store.getState().inputGuildId, '');
});
