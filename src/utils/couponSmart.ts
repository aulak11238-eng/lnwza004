import type { SavedCouponItem } from '../types';

export interface CouponCartEval {
  code: string;
  usable: boolean;
  dead: boolean;
  savings: number;
  missingSpend: number;
  reason: string;
}

export function normalizeCouponCode(raw: string): string {
  return String(raw || '').trim().toUpperCase();
}

/**
 * ตัวกันคำตอบคูปองมาช้าแล้วทับสถานะล่าสุด
 * กดใช้โค้ด A แล้วถอดออก หรือสลับไปโค้ด B คำตอบของ A ที่มาทีหลังต้องถูกทิ้ง
 * ไม่งั้นคูปองที่ถอดแล้วจะกลับมาเอง
 */
export interface CouponRequestGuard {
  begin: () => number;
  invalidate: () => void;
  isCurrent: (token: number) => boolean;
}

export function createCouponRequestGuard(): CouponRequestGuard {
  let seq = 0;
  return {
    begin: () => ++seq,
    invalidate: () => { seq += 1; },
    isCurrent: token => token === seq
  };
}

export interface AppliedCouponTerms {
  discountType: 'percent' | 'fixed';
  discountValue: number;
  maxDiscount: number;
  minSpend: number;
}

/**
 * ส่วนลดของคูปองที่ใช้แล้ว คำนวณจากยอดปัจจุบันด้วยสูตรเดียวกับเซิร์ฟเวอร์
 * เพดานส่วนลด และยอดจ่ายต้องเหลืออย่างน้อย 1 บาทเมื่อยอดเกิน 1 บาท
 */
export function computeAppliedCouponDiscount(
  terms: AppliedCouponTerms | null | undefined,
  rawSubtotal: number
): number {
  if (!terms) return 0;
  const subtotal = Math.max(0, Math.round((Number(rawSubtotal) || 0) * 100) / 100);
  if (subtotal <= 0 || subtotal < Math.max(0, Number(terms.minSpend) || 0)) return 0;
  let raw = terms.discountType === 'fixed'
    ? Math.max(0, Number(terms.discountValue) || 0)
    : (subtotal * Math.max(0, Number(terms.discountValue) || 0)) / 100;
  const maxDiscount = Math.max(0, Number(terms.maxDiscount) || 0);
  if (terms.discountType === 'percent' && maxDiscount > 0) raw = Math.min(raw, maxDiscount);
  const maxAllowed = subtotal > 1 ? Math.round((subtotal - 1) * 100) / 100 : subtotal;
  return Math.max(0, Math.min(maxAllowed, Math.round(raw * 100) / 100));
}

export function isCouponDead(coupon: SavedCouponItem): boolean {
  return coupon.valid === false || Boolean(coupon.status && coupon.status !== 'active');
}

export function countDeadCoupons(coupons: SavedCouponItem[]): number {
  return coupons.filter(isCouponDead).length;
}

export function evaluateCouponForSubtotal(
  coupon: SavedCouponItem,
  rawSubtotal: number
): CouponCartEval {
  const subtotal = Math.max(0, Number(rawSubtotal) || 0);
  const dead = isCouponDead(coupon);
  if (dead) {
    return {
      code: coupon.code,
      usable: false,
      dead: true,
      savings: 0,
      missingSpend: 0,
      reason: coupon.statusReason || 'คูปองใช้งานไม่ได้'
    };
  }

  const minSpend = Math.max(0, Number(coupon.minSpend) || 0);
  if (subtotal < minSpend) {
    const missingSpend = Math.max(0, Math.round((minSpend - subtotal) * 100) / 100);
    return {
      code: coupon.code,
      usable: false,
      dead: false,
      savings: 0,
      missingSpend,
      reason: `ซื้อเพิ่ม ฿${missingSpend}`
    };
  }

  const discountType = coupon.discountType === 'fixed' ? 'fixed' : 'percent';
  const discountValue = Math.max(0, Number(coupon.discountValue) || 0);
  let savings =
    discountType === 'fixed'
      ? discountValue
      : Math.round(subtotal * (discountValue / 100) * 100) / 100;

  const maxDiscount = Math.max(0, Number(coupon.maxDiscount) || 0);
  if (discountType === 'percent' && maxDiscount > 0) {
    savings = Math.min(savings, maxDiscount);
  }
  // สูตรเดียวกับเซิร์ฟเวอร์: ยอดจ่ายเหลืออย่างน้อย 1 บาทเมื่อยอดเกิน 1 บาท
  const maxAllowed = subtotal > 1 ? Math.round((subtotal - 1) * 100) / 100 : subtotal;
  savings = Math.max(0, Math.min(maxAllowed, Math.round(savings * 100) / 100));

  return {
    code: coupon.code,
    usable: savings > 0,
    dead: false,
    savings,
    missingSpend: 0,
    reason: savings > 0 ? `ลด ฿${savings}` : ''
  };
}

export function pickBestCouponForSubtotal(
  coupons: SavedCouponItem[],
  subtotal: number
): { coupon: SavedCouponItem; evaluation: CouponCartEval } | null {
  let best: { coupon: SavedCouponItem; evaluation: CouponCartEval } | null = null;
  for (const coupon of coupons) {
    const evaluation = evaluateCouponForSubtotal(coupon, subtotal);
    if (!evaluation.usable || evaluation.savings <= 0) continue;
    if (!best || evaluation.savings > best.evaluation.savings) {
      best = { coupon, evaluation };
    }
  }
  return best;
}
