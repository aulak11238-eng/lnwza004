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

/**
 * ช่องคูปองช่องเดียวทั้งร้าน ตะกร้ากับหน้าชำระเงินอ่าน/เขียนสถานะก้อนเดียวกัน
 * ใส่โค้ดในตะกร้าแล้วไปหน้าจ่ายเงินเห็นโค้ดเดิม ส่วนลดคำนวณจากเงื่อนไข
 * ชุดเดียวกันด้วย computeAppliedCouponDiscount ทั้งสองจอจึงตรงกันเสมอ
 * คูปองผูกขอบเขตไว้: guildId ว่างคือร้านหลัก มีค่าคือร้านของเซิร์ฟนั้น
 * โค้ดร้านหลักจึงไม่หลุดไปลดออเดอร์ร้านเซิร์ฟ และกลับกัน
 */
export interface AppliedCoupon extends AppliedCouponTerms {
  code: string;
  guildId: string;
}

export interface CouponFieldState {
  input: string;
  // ช่องพิมพ์ผูกขอบเขตเดียวกับคูปอง โค้ดที่พิมพ์ค้างของอีกร้านไม่โผล่มาปน
  inputGuildId: string;
  applied: AppliedCoupon | null;
  checking: boolean;
}

export interface CouponValidateResult {
  ok: boolean;
  code?: string;
  discountType?: string;
  discountValue?: number;
  maxDiscount?: number;
  minSpend?: number;
  discountAmount?: number;
  error?: string;
}

export type CouponValidator = (
  code: string,
  subtotal: number,
  guildId: string
) => Promise<CouponValidateResult>;

export function appliedCouponForScope(
  applied: AppliedCoupon | null | undefined,
  guildId = ''
): AppliedCoupon | null {
  if (!applied) return null;
  return applied.guildId === guildId ? applied : null;
}

export function couponDiscountForScope(
  applied: AppliedCoupon | null | undefined,
  guildId: string,
  subtotal: number
): number {
  return computeAppliedCouponDiscount(appliedCouponForScope(applied, guildId), subtotal);
}

export interface CouponFieldStore {
  getState: () => CouponFieldState;
  subscribe: (listener: () => void) => () => void;
  setInput: (value: string, guildId?: string) => void;
  clear: () => void;
  apply: (
    rawCode: string,
    subtotal: number,
    guildId: string,
    validate: CouponValidator
  ) => Promise<CouponValidateResult>;
}

export function createCouponFieldStore(): CouponFieldStore {
  let state: CouponFieldState = { input: '', inputGuildId: '', applied: null, checking: false };
  const listeners = new Set<() => void>();
  const guard = createCouponRequestGuard();
  const setState = (next: CouponFieldState) => {
    state = next;
    listeners.forEach(listener => listener());
  };

  return {
    getState: () => state,
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setInput: (value, guildId = '') => setState({ ...state, input: value, inputGuildId: guildId }),
    clear: () => {
      // คำตอบตรวจที่ยังค้างอยู่ต้องไม่ทำให้คูปองที่ถอดแล้วกลับมา
      guard.invalidate();
      setState({ input: '', inputGuildId: '', applied: null, checking: false });
    },
    apply: async (rawCode, subtotal, guildId, validate) => {
      const code = normalizeCouponCode(rawCode);
      if (!code) return { ok: false, error: 'ยังไม่ได้กรอกโค้ดส่วนลด' };
      const token = guard.begin();
      setState({ ...state, input: code, inputGuildId: guildId, checking: true });
      let result: CouponValidateResult;
      try {
        result = await validate(code, subtotal, guildId);
      } catch {
        result = { ok: false, error: 'ตรวจคูปองไม่สำเร็จ ลองกดอีกครั้ง' };
      }
      if (!guard.isCurrent(token)) return result;
      if (result.ok) {
        setState({
          input: result.code || code,
          inputGuildId: guildId,
          applied: {
            code: result.code || code,
            guildId,
            discountType: result.discountType === 'fixed' ? 'fixed' : 'percent',
            discountValue: Number(result.discountValue || 0),
            maxDiscount: Number(result.maxDiscount || 0),
            minSpend: Number(result.minSpend || 0)
          },
          checking: false
        });
      } else {
        // โค้ดใหม่ใช้ไม่ได้ คูปองเดิมที่กดใช้ไว้แล้วยังอยู่ ไม่หลุดหายเพราะพิมพ์ผิด
        setState({
          ...state,
          input: state.applied && state.applied.guildId === guildId ? state.applied.code : code,
          checking: false
        });
      }
      return result;
    }
  };
}

// ตัวจริงตัวเดียวของทั้งหน้าเว็บ ตะกร้า/ชำระเงิน/ซื้อทันทีใช้ก้อนนี้ร่วมกัน
export const couponFieldStore = createCouponFieldStore();

export const validateCouponWithServer: CouponValidator = async (code, subtotal, guildId) => {
  const res = await fetch('/api/store/coupons/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, price: subtotal, guildId })
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    return { ok: false, error: data?.error || 'คูปองไม่ถูกต้องหรือใช้ไม่ได้' };
  }
  return { ...data, ok: true };
};
