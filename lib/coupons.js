export function normalizeCouponCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
}

export function validateCouponInput(input = {}) {
  const code = normalizeCouponCode(input.code);
  if (code.length < 3) {
    throw new Error('รหัสคูปองต้องมีอย่างน้อย 3 ตัวอักษร (A-Z, 0-9, -, _)');
  }
  const discountType = input.discountType === 'fixed' ? 'fixed' : 'percent';
  const discountValue = Number(input.discountValue);
  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    throw new Error('มูลค่าส่วนลดต้องมากกว่า 0');
  }
  if (discountType === 'percent' && discountValue > 90) {
    throw new Error('ส่วนลดแบบเปอร์เซ็นต์กำหนดได้สูงสุด 90%');
  }
  if (discountType === 'fixed' && discountValue > 50000) {
    throw new Error('ส่วนลดแบบบาทกำหนดได้สูงสุด 50,000 บาท');
  }
  const minSpend = Math.max(0, Math.round((Number(input.minSpend) || 0) * 100) / 100);
  const maxDiscount = Math.min(50000, Math.max(0, Math.round((Number(input.maxDiscount) || 0) * 100) / 100));
  const maxUses = Math.min(100000, Math.max(1, Math.floor(Number(input.maxUses) || 50)));
  const expiresAtRaw = String(input.expiresAt || '').trim();
  let expiresAt = '';
  if (expiresAtRaw) {
    const ts = Date.parse(expiresAtRaw);
    if (Number.isNaN(ts)) throw new Error('วันหมดอายุไม่ถูกต้อง');
    expiresAt = new Date(ts).toISOString();
  }
  return {
    code,
    discountType,
    discountValue: Math.round(discountValue * 100) / 100,
    minSpend,
    maxDiscount,
    maxUses,
    active: input.active !== false,
    expiresAt
  };
}

export function computeCouponDiscount({ price, coupon, nowMs = Date.now() }) {
  const originalPrice = Math.max(0, Math.round((Number(price) || 0) * 100) / 100);
  if (!coupon) {
    return { valid: false, reason: 'ไม่พบรหัสคูปองนี้', originalPrice, discountAmount: 0, finalPrice: originalPrice };
  }
  if (!coupon.active) {
    return { valid: false, reason: 'คูปองนี้ถูกปิดใช้งานชั่วคราว', originalPrice, discountAmount: 0, finalPrice: originalPrice };
  }
  if (coupon.expiresAt && Date.parse(coupon.expiresAt) < nowMs) {
    return { valid: false, reason: 'คูปองนี้หมดอายุแล้ว', originalPrice, discountAmount: 0, finalPrice: originalPrice };
  }
  if (Number(coupon.usedCount) >= Number(coupon.maxUses)) {
    return { valid: false, reason: 'คูปองนี้ถูกใช้ครบจำนวนสิทธิ์แล้ว', originalPrice, discountAmount: 0, finalPrice: originalPrice };
  }
  if (originalPrice < Number(coupon.minSpend || 0)) {
    return {
      valid: false,
      reason: `คูปองนี้ใช้ได้เมื่อสั่งซื้อขั้นต่ำ ฿${Number(coupon.minSpend)}`,
      originalPrice,
      discountAmount: 0,
      finalPrice: originalPrice
    };
  }

  let rawDiscount = coupon.discountType === 'fixed'
    ? Number(coupon.discountValue)
    : (originalPrice * Number(coupon.discountValue)) / 100;

  const maxDiscountCap = Number(coupon.maxDiscount || 0);
  if (coupon.discountType === 'percent' && maxDiscountCap > 0 && rawDiscount > maxDiscountCap) {
    rawDiscount = maxDiscountCap;
  }

  let discountAmount = Math.round(rawDiscount * 100) / 100;
  // Ensure payable TrueMoney voucher amount stays at least 1 THB if original > 0
  const maxAllowedDiscount = originalPrice > 1 ? Math.round((originalPrice - 1) * 100) / 100 : originalPrice;
  if (discountAmount > maxAllowedDiscount) {
    discountAmount = maxAllowedDiscount;
  }
  const finalPrice = Math.max(0, Math.round((originalPrice - discountAmount) * 100) / 100);
  return {
    valid: true,
    code: coupon.code,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    minSpend: Number(coupon.minSpend || 0),
    maxDiscount: maxDiscountCap,
    originalPrice,
    discountAmount,
    finalPrice
  };
}
