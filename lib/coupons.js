// คูปองจำลองที่โชว์หน้าแรกได้ แต่ต้องมีวันหมดอายุเสมอและปิดหลังใช้งานจบ
// ไม่งั้นโค้ดจำลองจะค้างเป็นส่วนลดจริงให้ลูกค้าทั่วไปใช้ตลอดไป
// กฎปัดเศษเงินทั้งร้าน: คิดเป็นสตางค์จำนวนเต็ม ครึ่งสตางค์ปัดขึ้น
// ส่วนลดเปอร์เซ็นต์คิดจากสตางค์ตรง ๆ ไม่ผ่านเลขทศนิยมลอย ไม่งั้นราคา
// 1.45 บาทลด 10% จะได้ 14 สตางค์แทน 15 และเงา Rust จะรายงานต่าง 1 สตางค์
export function bahtToSatangHalfUp(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const scaled = n * 100;
  // เผื่อคลาดเคลื่อนทศนิยมลอยระดับ 1e-9 เช่น 1.005 * 100 = 100.49999999999999
  return Math.round(scaled + (scaled >= 0 ? 1e-9 : -1e-9)) + 0;
}
const satangToBaht = satang => satang / 100;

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
  const minSpend = satangToBaht(Math.max(0, bahtToSatangHalfUp(input.minSpend)));
  const maxDiscount = satangToBaht(Math.min(5_000_000, Math.max(0, bahtToSatangHalfUp(input.maxDiscount))));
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
  const roundedDiscountValue = satangToBaht(bahtToSatangHalfUp(discountValue));
  if (!(roundedDiscountValue > 0)) {
    throw new Error('มูลค่าส่วนลดต้องมากกว่า 0');
  }
  return {
    code,
    discountType,
    discountValue: roundedDiscountValue,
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
  const priceSatang = Math.max(0, bahtToSatangHalfUp(price));
  const originalPrice = satangToBaht(priceSatang);
  const reject = reason => ({
    valid: false, reason, originalPrice, discountAmount: 0, finalPrice: originalPrice
  });
  if (!coupon) return reject('ไม่พบรหัสคูปองนี้');
  if (!coupon.active) return reject('คูปองนี้ถูกปิดใช้งานชั่วคราว');
  if (coupon.expiresAt) {
    const expiresMs = Date.parse(coupon.expiresAt);
    // วันหมดอายุอ่านไม่ออกห้ามตีว่าไม่มีวันหมดอายุ ไม่งั้นคูปองจำลองค้างใช้ได้ตลอด
    if (!Number.isFinite(expiresMs)) return reject('คูปองนี้ตั้งวันหมดอายุไม่ถูกต้อง ใช้ไม่ได้ชั่วคราว');
    if (expiresMs <= nowMs) return reject('คูปองนี้หมดอายุแล้ว');
  }
  const discountType = coupon.discountType === 'fixed' ? 'fixed' : 'percent';
  const discountValue = Number(coupon.discountValue);
  // ใบเก่าในฐานที่ค่าหลุดกรอบตอนสร้าง (ติดลบ เกินเพดาน อ่านไม่ออก) ห้ามเอาไปคิดเงิน
  // เดิมส่วนลดติดลบทำให้ยอดจ่ายแพงกว่าราคาปกติ ส่วนลดเกินเพดานลดจนเกือบฟรี
  if (!Number.isFinite(discountValue) || discountValue <= 0
    || (discountType === 'percent' && discountValue > 90)
    || (discountType === 'fixed' && discountValue > 50000)) {
    return reject('คูปองนี้ตั้งค่าส่วนลดไม่ถูกต้อง ใช้ไม่ได้ชั่วคราว');
  }
  // สิทธิ์ที่ออเดอร์อื่นจองไว้ (ยังไม่จ่าย) นับรวมด้วย กันสองออเดอร์แย่งสิทธิ์สุดท้าย
  // usedCount คือเผาแล้วตอนจ่ายสำเร็จเท่านั้น reservedCount คือจองค้างอยู่
  // maxUses อ่านไม่ออกหรือเป็นศูนย์ถือว่าไม่มีสิทธิ์เหลือ ไม่ใช่ใช้ได้ไม่จำกัด
  const maxUses = Number(coupon.maxUses);
  const usedCount = Math.max(0, Math.floor(Number(coupon.usedCount) || 0));
  const reservedCount = Math.max(0, Math.floor(Number(coupon.reservedCount) || 0));
  if (!Number.isFinite(maxUses) || maxUses <= 0 || usedCount + reservedCount >= maxUses) {
    return reject('คูปองนี้ถูกใช้ครบจำนวนสิทธิ์แล้ว');
  }
  const minSpendSatang = Math.max(0, bahtToSatangHalfUp(coupon.minSpend));
  if (priceSatang < minSpendSatang) {
    return reject(`คูปองนี้ใช้ได้เมื่อสั่งซื้อขั้นต่ำ ฿${satangToBaht(minSpendSatang)}`);
  }

  const maxDiscountSatang = Math.max(0, bahtToSatangHalfUp(coupon.maxDiscount));
  let discountSatang;
  if (discountType === 'fixed') {
    discountSatang = bahtToSatangHalfUp(discountValue);
  } else {
    // เปอร์เซ็นต์เก็บสองตำแหน่ง คูณเป็นจำนวนเต็มแล้วปัดครึ่งขึ้น ตรงสูตรเงา Rust
    // (price_satang * percent_x100 + 5000) / 10000 ผลต่างจึงเป็นศูนย์ทุกเคส
    const percentX100 = bahtToSatangHalfUp(discountValue);
    discountSatang = Math.floor((priceSatang * percentX100 + 5000) / 10000);
    if (maxDiscountSatang > 0 && discountSatang > maxDiscountSatang) {
      discountSatang = maxDiscountSatang;
    }
  }
  // ยอดจ่ายจริงเหลืออย่างน้อย 1 บาทเมื่อราคาเกิน 1 บาท ไว้ให้ซอง TrueMoney รับได้
  const maxAllowedSatang = priceSatang > 100 ? priceSatang - 100 : priceSatang;
  discountSatang = Math.min(Math.max(0, discountSatang), maxAllowedSatang);
  const finalSatang = Math.max(0, priceSatang - discountSatang);
  return {
    valid: true,
    code: coupon.code,
    discountType,
    discountValue: satangToBaht(bahtToSatangHalfUp(discountValue)),
    minSpend: satangToBaht(minSpendSatang),
    maxDiscount: satangToBaht(maxDiscountSatang),
    originalPrice,
    discountAmount: satangToBaht(discountSatang),
    finalPrice: satangToBaht(finalSatang)
  };
}

// ---------- สรุปคูปองสำหรับแผงร้าน ----------
// แสดงเฉพาะสิ่งที่ลูกค้าต้องรู้: รหัส มูลค่าส่วนลด เงื่อนไขขั้นต่ำ/เพดาน/วันหมดอายุ
// ไม่เปิดข้อมูลภายในร้าน เช่น จำนวนสิทธิ์ที่ใช้ไป/คงเหลือ เจ้าของเซิร์ฟเวอร์ หรือเวลาแก้ไข
// คูปองที่ปิดใช้งาน หมดอายุ หรือใช้ครบสิทธิ์แล้ว คืน null (แผงร้านจะไม่โชว์เลย)
// ถ้าส่ง price (ยอดตะกร้าจริง) มาด้วย จะแนบผลคำนวณจาก computeCouponDiscount ตัวเดิม
// ให้แผงโชว์ส่วนลดจริงของตะกร้าใบนั้น ไม่คำนวณซ้ำเองคนละสูตร
const thbText = value => {
  const n = satangToBaht(bahtToSatangHalfUp(value));
  return `฿${n.toLocaleString('th-TH', { minimumFractionDigits: n % 1 ? 2 : 0 })}`;
};

export function summarizeCouponForShop(coupon, { nowMs = Date.now(), price = null } = {}) {
  if (!coupon || typeof coupon !== 'object') return null;
  const code = normalizeCouponCode(coupon.code);
  if (code.length < 3) return null;
  if (!coupon.active) return null;
  if (coupon.public !== true) return null;
  const expiresAtMs = coupon.expiresAt ? Date.parse(String(coupon.expiresAt)) : NaN;
  // วันหมดอายุอ่านไม่ออกไม่โชว์บนแผงร้าน และ computeCouponDiscount ก็ปฏิเสธใบเดียวกัน
  if (coupon.expiresAt && Number.isNaN(expiresAtMs)) return null;
  if (!Number.isNaN(expiresAtMs) && expiresAtMs <= nowMs) return null;
  const maxUses = Number(coupon.maxUses);
  if (!Number.isFinite(maxUses) || maxUses <= 0) return null;
  if (Math.max(0, Number(coupon.usedCount) || 0) + Math.max(0, Number(coupon.reservedCount) || 0) >= maxUses) return null;
  const discountType = coupon.discountType === 'fixed' ? 'fixed' : 'percent';
  const discountValue = satangToBaht(bahtToSatangHalfUp(coupon.discountValue));
  if (!(discountValue > 0)) return null;
  if (discountType === 'percent' && discountValue > 90) return null;
  if (discountType === 'fixed' && discountValue > 50000) return null;
  const minSpend = satangToBaht(Math.max(0, bahtToSatangHalfUp(coupon.minSpend)));
  const maxDiscount = satangToBaht(Math.max(0, bahtToSatangHalfUp(coupon.maxDiscount)));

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
