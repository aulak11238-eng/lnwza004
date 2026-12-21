// คูปองจำลองที่โชว์หน้าแรกได้ แต่ต้องมีวันหมดอายุเสมอและปิดหลังใช้งานจบ
// ไม่งั้นโค้ดจำลองจะค้างเป็นส่วนลดจริงให้ลูกค้าทั่วไปใช้ตลอดไป
export const TEST_COUPON_TTL_MS = 24 * 60 * 60 * 1000;
export const TEST_COUPON_MAX_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function isTestCoupon(coupon) {
  if (!coupon || typeof coupon !== 'object') return false;
  if (coupon.isTest === true || Number(coupon.is_test) === 1) return true;
  // ใบเก่าก่อนมีธง is_test: รหัสขึ้นต้น TEST- / TEST_ ถือเป็นใบจำลอง
  return /^TEST[-_]/.test(normalizeCouponCode(coupon.code));
}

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
  const isTest = input.isTest === true || input.test === true || /^TEST[-_]/.test(code);
  if (isTest) {
    const nowMs = Number.isFinite(Number(input.nowMs)) ? Number(input.nowMs) : Date.now();
    if (!expiresAt) expiresAt = new Date(nowMs + TEST_COUPON_TTL_MS).toISOString();
    if (Date.parse(expiresAt) <= nowMs) throw new Error('คูปองจำลองต้องหมดอายุในอนาคต');
    if (Date.parse(expiresAt) > nowMs + TEST_COUPON_MAX_TTL_MS) {
      throw new Error('คูปองจำลองตั้งวันหมดอายุได้ไม่เกิน 7 วัน ใช้งานจบแล้วระบบปิดให้เอง');
    }
  }
  return {
    code,
    discountType,
    discountValue: Math.round(discountValue * 100) / 100,
    minSpend,
    maxDiscount,
    maxUses,
    active: input.active !== false,
    // เปิดเผยบนแผงร้านเฉพาะเมื่อร้านตั้งใจโชว์ โค้ดเฉพาะคนต้องไม่หลุด
    public: input.public === true,
    isTest,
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
  if (coupon.expiresAt && Date.parse(coupon.expiresAt) <= nowMs) {
    return { valid: false, reason: 'คูปองนี้หมดอายุแล้ว', originalPrice, discountAmount: 0, finalPrice: originalPrice };
  }
  // สิทธิ์ที่ออเดอร์อื่นจองไว้ (ยังไม่จ่าย) นับรวมด้วย กันสองออเดอร์แย่งสิทธิ์สุดท้าย
  // usedCount คือเผาแล้วตอนจ่ายสำเร็จเท่านั้น reservedCount คือจองค้างอยู่
  if (Number(coupon.usedCount || 0) + Number(coupon.reservedCount || 0) >= Number(coupon.maxUses)) {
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

// ---------- สรุปคูปองสำหรับแผงร้าน ----------
// แสดงเฉพาะสิ่งที่ลูกค้าต้องรู้: รหัส มูลค่าส่วนลด เงื่อนไขขั้นต่ำ/เพดาน/วันหมดอายุ
// ไม่เปิดข้อมูลภายในร้าน เช่น จำนวนสิทธิ์ที่ใช้ไป/คงเหลือ เจ้าของเซิร์ฟเวอร์ หรือเวลาแก้ไข
// คูปองที่ปิดใช้งาน หมดอายุ หรือใช้ครบสิทธิ์แล้ว คืน null (แผงร้านจะไม่โชว์เลย)
// ถ้าส่ง price (ยอดตะกร้าจริง) มาด้วย จะแนบผลคำนวณจาก computeCouponDiscount ตัวเดิม
// ให้แผงโชว์ส่วนลดจริงของตะกร้าใบนั้น ไม่คำนวณซ้ำเองคนละสูตร
const thbText = value => {
  const n = Math.round((Number(value) || 0) * 100) / 100;
  return `฿${n.toLocaleString('th-TH', { minimumFractionDigits: n % 1 ? 2 : 0 })}`;
};

export function summarizeCouponForShop(coupon, { nowMs = Date.now(), price = null } = {}) {
  if (!coupon || typeof coupon !== 'object') return null;
  const code = normalizeCouponCode(coupon.code);
  if (code.length < 3) return null;
  if (!coupon.active) return null;
  if (coupon.public !== true) return null;
  const expiresAtMs = coupon.expiresAt ? Date.parse(String(coupon.expiresAt)) : NaN;
  if (!Number.isNaN(expiresAtMs) && expiresAtMs <= nowMs) return null;
  const maxUses = Number(coupon.maxUses);
  if (Number.isFinite(maxUses) && maxUses > 0 && Number(coupon.usedCount || 0) + Number(coupon.reservedCount || 0) >= maxUses) return null;
  const discountType = coupon.discountType === 'fixed' ? 'fixed' : 'percent';
  const discountValue = Math.round((Number(coupon.discountValue) || 0) * 100) / 100;
  if (!(discountValue > 0)) return null;
  const minSpend = Math.max(0, Math.round((Number(coupon.minSpend) || 0) * 100) / 100);
  const maxDiscount = Math.max(0, Math.round((Number(coupon.maxDiscount) || 0) * 100) / 100);

  const testCoupon = isTestCoupon(coupon);
  const labelTh = (discountType === 'fixed'
    ? `ลด ${thbText(discountValue)}`
    : `ลด ${discountValue}%${maxDiscount > 0 ? ` สูงสุด ${thbText(maxDiscount)}` : ''}`)
    + (testCoupon ? ' (คูปองจำลอง)' : '');
  const conditions = [];
  if (testCoupon) conditions.push('ใช้ได้เฉพาะออเดอร์ในโหมดจำลอง ใช้งานจบระบบปิดคูปองนี้ให้เอง');
  if (minSpend > 0) conditions.push(`ใช้ได้เมื่อยอดสั่งซื้อขั้นต่ำ ${thbText(minSpend)}`);
  if (!Number.isNaN(expiresAtMs)) {
    conditions.push(`ใช้ได้ถึง ${new Date(expiresAtMs).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' })}`);
  }
  conditions.push('ใช้ได้ครั้งเดียวต่อออเดอร์ ส่วนลดสุดท้ายระบบคิดตอนสร้างออเดอร์');

  const summary = {
    code,
    discountType,
    discountValue,
    minSpend,
    maxDiscount,
    expiresAt: Number.isNaN(expiresAtMs) ? null : new Date(expiresAtMs).toISOString(),
    isTest: testCoupon,
    available: true,
    labelTh,
    conditionsTh: conditions.join(' · ')
  };
  if (price !== null && price !== undefined && Number.isFinite(Number(price))) {
    const preview = computeCouponDiscount({ price: Number(price), coupon, nowMs });
    summary.preview = {
      valid: preview.valid,
      reason: preview.valid ? '' : preview.reason,
      originalPrice: preview.originalPrice,
      discountAmount: preview.discountAmount,
      finalPrice: preview.finalPrice
    };
  }
  return summary;
}

// สรุปหลายใบสำหรับแผงร้าน: ตัดใบที่ใช้ไม่ได้ออก เหลือเฉพาะใบที่โชว์ได้จริง
// หมายเหตุ: ฟังก์ชันนี้ไม่ตัดสินว่าใบไหน "เปิดเผยสาธารณะ" ผู้เรียกต้องส่งเฉพาะ
// คูปองที่ร้านตั้งใจโชว์ หรือใบที่ลูกค้ากรอกโค้ดมาเองเท่านั้น
export function summarizeCouponsForShop(coupons, options = {}) {
  const seen = new Set();
  const out = [];
  for (const coupon of Array.isArray(coupons) ? coupons : []) {
    const summary = summarizeCouponForShop(coupon, options);
    if (!summary || seen.has(summary.code)) continue;
    seen.add(summary.code);
    out.push(summary);
  }
  return out;
}
