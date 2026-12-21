import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCouponCode,
  validateCouponInput,
  computeCouponDiscount,
  summarizeCouponForShop,
  summarizeCouponsForShop
} from './coupons.js';

test('normalizeCouponCode trims, uppercases, and strips invalid characters', () => {
  assert.equal(normalizeCouponCode('  meovv-20!@# '), 'MEOVV-20');
  assert.equal(normalizeCouponCode('vip_sale_2026_extra_long_code_name').length, 24);
});

test('validateCouponInput validates percent/fixed bounds and dates', () => {
  const pct = validateCouponInput({ code: 'save15', discountType: 'percent', discountValue: 15, minSpend: 50, maxUses: 10 });
  assert.equal(pct.code, 'SAVE15');
  assert.equal(pct.discountType, 'percent');
  assert.equal(pct.discountValue, 15);
  assert.equal(pct.minSpend, 50);
  assert.equal(pct.maxUses, 10);
  assert.equal(pct.active, true);

  const fixed = validateCouponInput({ code: 'less20', discountType: 'fixed', discountValue: 20, active: false });
  assert.equal(fixed.discountType, 'fixed');
  assert.equal(fixed.discountValue, 20);
  assert.equal(fixed.active, false);

  assert.throws(() => validateCouponInput({ code: 'ab', discountType: 'percent', discountValue: 10 }));
  assert.throws(() => validateCouponInput({ code: 'BIG', discountType: 'percent', discountValue: 95 }));
  assert.throws(() => validateCouponInput({ code: 'ZERO', discountType: 'fixed', discountValue: 0 }));
});

test('computeCouponDiscount calculates percent and fixed discounts and enforces constraints', () => {
  const baseCoupon = {
    code: 'MEOVV20',
    discountType: 'percent',
    discountValue: 20,
    minSpend: 50,
    maxUses: 5,
    usedCount: 1,
    active: true,
    expiresAt: ''
  };

  const ok = computeCouponDiscount({ price: 100, coupon: baseCoupon });
  assert.equal(ok.valid, true);
  assert.equal(ok.discountAmount, 20);
  assert.equal(ok.finalPrice, 80);

  const belowMin = computeCouponDiscount({ price: 39, coupon: baseCoupon });
  assert.equal(belowMin.valid, false);
  assert.equal(belowMin.finalPrice, 39);

  const maxed = computeCouponDiscount({ price: 100, coupon: { ...baseCoupon, usedCount: 5 } });
  assert.equal(maxed.valid, false);

  const expired = computeCouponDiscount({
    price: 100,
    coupon: { ...baseCoupon, expiresAt: '2020-01-01T00:00:00.000Z' },
    nowMs: Date.parse('2026-01-01T00:00:00.000Z')
  });
  assert.equal(expired.valid, false);

  // Fixed coupon larger than price leaves minimum 1 THB for TrueMoney voucher redemption
  const floorCheck = computeCouponDiscount({
    price: 39,
    coupon: { ...baseCoupon, discountType: 'fixed', discountValue: 100, minSpend: 0 }
  });
  assert.equal(floorCheck.valid, true);
  assert.equal(floorCheck.finalPrice, 1);
  assert.equal(floorCheck.discountAmount, 38);

  // Percent coupon with maxDiscount caps THB discount on expensive orders
  const capped = computeCouponDiscount({
    price: 1000,
    coupon: { ...baseCoupon, discountType: 'percent', discountValue: 15, maxDiscount: 35 }
  });
  assert.equal(capped.valid, true);
  assert.equal(capped.discountAmount, 35);
  assert.equal(capped.finalPrice, 965);
});

test('summarizeCouponForShop: โชว์เงื่อนไขจริง ไม่เปิดข้อมูลภายใน ตัดใบที่ใช้ไม่ได้', () => {
  const coupon = {
    code: 'meovv20', discountType: 'percent', discountValue: 20,
    minSpend: 100, maxDiscount: 50, maxUses: 10, usedCount: 3,
    active: true, public: true, expiresAt: '2099-01-01T00:00:00.000Z', guildId: '111111111111111111'
  };
  const summary = summarizeCouponForShop(coupon, { price: 200 });
  assert.equal(summary.code, 'MEOVV20');
  assert.match(summary.labelTh, /ลด 20% สูงสุด ฿50/);
  assert.match(summary.conditionsTh, /ขั้นต่ำ ฿100/);
  assert.equal(summary.preview.valid, true);
  assert.equal(summary.preview.discountAmount, 40);
  assert.equal(summary.preview.finalPrice, 160);
  assert.equal('usedCount' in summary, false);
  assert.equal('maxUses' in summary, false);
  assert.equal('guildId' in summary, false);

  const belowMin = summarizeCouponForShop(coupon, { price: 50 });
  assert.equal(belowMin.preview.valid, false);
  assert.match(belowMin.preview.reason, /ขั้นต่ำ/);

  assert.equal(summarizeCouponForShop({ ...coupon, active: false }), null);
  assert.equal(summarizeCouponForShop({ ...coupon, usedCount: 10 }), null);
  assert.equal(summarizeCouponForShop({ ...coupon, expiresAt: '2020-01-01T00:00:00.000Z' }), null);
  assert.equal(summarizeCouponForShop(null), null);
  // โค้ดเฉพาะคนไม่เปิดธงสาธารณะ ห้ามโผล่บนแผงร้าน
  assert.equal(summarizeCouponForShop({ ...coupon, public: false }), null);
  assert.equal(summarizeCouponForShop({ ...coupon, public: undefined }), null);

  const list = summarizeCouponsForShop([coupon, coupon, { ...coupon, code: 'OFF', active: false }]);
  assert.equal(list.length, 1);
});

test('ปัดเศษส่วนลดเป็นสตางค์ครึ่งขึ้น ตรงสูตรเงา Rust ทุกเคส', () => {
  const coupon = {
    code: 'PCT10', discountType: 'percent', discountValue: 10,
    minSpend: 0, maxUses: 100, usedCount: 0, active: true, expiresAt: ''
  };
  // 1.45 บาทลด 10% = 14.5 สตางค์ ต้องปัดขึ้นเป็น 15 ไม่ใช่ 14 จากเลขทศนิยมลอย
  const half = computeCouponDiscount({ price: 1.45, coupon });
  assert.equal(half.discountAmount, 0.15);
  assert.equal(half.finalPrice, 1.3);
  // ไล่เทียบสูตร Rust (price_satang * percent_x100 + 5000) / 10000 หลายราคา/เปอร์เซ็นต์
  for (const percent of [5, 7.5, 10, 15, 20, 33.33, 90]) {
    for (let priceSatang = 101; priceSatang < 20000; priceSatang += 137) {
      const result = computeCouponDiscount({
        price: priceSatang / 100,
        coupon: { ...coupon, discountValue: percent }
      });
      const rustDiscount = Math.min(
        Math.floor((priceSatang * Math.round(percent * 100) + 5000) / 10000),
        priceSatang - 100
      );
      assert.equal(Math.round(result.discountAmount * 100), rustDiscount,
        `ราคา ${priceSatang} สตางค์ ลด ${percent}%`);
      assert.equal(
        Math.round(result.discountAmount * 100) + Math.round(result.finalPrice * 100),
        priceSatang
      );
    }
  }
});

test('คูปองค่าหลุดกรอบหรือวันหมดอายุอ่านไม่ออก ใช้คิดเงินไม่ได้', () => {
  const base = {
    code: 'BAD1', discountType: 'percent', discountValue: 10,
    minSpend: 0, maxUses: 10, usedCount: 0, active: true, expiresAt: ''
  };
  // ส่วนลดติดลบเดิมทำให้ยอดจ่ายแพงกว่าราคาปกติ
  assert.equal(computeCouponDiscount({ price: 100, coupon: { ...base, discountValue: -50 } }).valid, false);
  assert.equal(computeCouponDiscount({ price: 100, coupon: { ...base, discountValue: 150 } }).valid, false);
  assert.equal(computeCouponDiscount({
    price: 100, coupon: { ...base, discountType: 'fixed', discountValue: 999999 }
  }).valid, false);
  // วันหมดอายุพังห้ามตีว่าไม่มีวันหมดอายุ โดยเฉพาะใบจำลอง
  const badExpiry = { ...base, code: 'TEST-BAD', isTest: true, expiresAt: 'ไม่ใช่วันที่' };
  assert.equal(computeCouponDiscount({ price: 100, coupon: badExpiry }).valid, false);
  assert.equal(summarizeCouponForShop({ ...badExpiry, public: true }), null);
  // สิทธิ์อ่านไม่ออกถือว่าไม่มีสิทธิ์เหลือ ไม่ใช่ใช้ได้ไม่จำกัด
  assert.equal(computeCouponDiscount({ price: 100, coupon: { ...base, maxUses: 'พัง' } }).valid, false);
  assert.equal(computeCouponDiscount({ price: 100, coupon: { ...base, maxUses: 0 } }).valid, false);
  // ส่วนลดเล็กจนปัดเป็นศูนย์ สร้างไม่ได้
  assert.throws(() => validateCouponInput({ code: 'TINY', discountType: 'fixed', discountValue: 0.001 }));
});
