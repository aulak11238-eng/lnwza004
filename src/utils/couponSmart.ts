import type { SavedCouponItem } from '../types';

export interface CouponCartEval {
  code: string;
  usable: boolean;
  dead: boolean;
  savings: number;
  missingSpend: number;
  reason: string;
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
  savings = Math.min(subtotal, Math.round(savings * 100) / 100);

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
