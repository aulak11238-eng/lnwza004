import { useEffect, useRef, useState } from 'react';
import { X, Plus, Minus, Trash2, Tag, ArrowRight, Store, TicketPercent, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { resolveProductImage } from '../utils/productMedia';
import {
  computeAppliedCouponDiscount,
  createCouponRequestGuard,
  evaluateCouponForSubtotal,
  normalizeCouponCode,
  pickBestCouponForSubtotal
} from '../utils/couponSmart';
import { computeBundleSummary } from '../utils/bundleRules';
import { formatBaht } from '../utils/money';
import { isSingleUnitProduct } from '../utils/cartRules';

interface CartDrawerProps {
  onCheckout?: (couponCode: string, discountAmount: number) => void;
}

export function CartDrawer({ onCheckout }: CartDrawerProps) {
  const {
    route,
    navigate,
    cart,
    cartDrawerOpen,
    setCartDrawerOpen,
    requestCartCheckout,
    savedCoupons,
    updateCartQty,
    removeFromCart,
    clearCart,
    showToast
  } = useApp();

  const [couponInput, setCouponInput] = useState('');
  // เก็บเงื่อนไขคูปองไว้ ไม่เก็บยอดลดตายตัว ส่วนลดต้องคำนวณใหม่ทุกครั้งที่ยอดตะกร้าเปลี่ยน
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountType: 'percent' | 'fixed';
    discountValue: number;
    maxDiscount: number;
    minSpend: number;
  } | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const couponGuardRef = useRef(createCouponRequestGuard());

  const removeCoupon = () => {
    // คำตอบตรวจคูปองที่ยังค้างอยู่ต้องไม่ทำให้คูปองที่ถอดแล้วกลับมา
    couponGuardRef.current.invalidate();
    setValidatingCoupon(false);
    setAppliedCoupon(null);
    setCouponInput('');
  };

  // ล้างตะกร้า/ลบของจนหมด คูปองต้องหายไปด้วย เพิ่มสินค้าใหม่คูปองเก่าต้องไม่กลับมาเอง
  useEffect(() => {
    if (cart.length === 0 && (appliedCoupon || couponInput)) {
      couponGuardRef.current.invalidate();
      setAppliedCoupon(null);
      setCouponInput('');
    }
  }, [cart.length, appliedCoupon, couponInput]);

  if (!cartDrawerOpen) return null;

  const subtotal = Math.round(cart.reduce((sum, item) => sum + item.price * item.qty, 0) * 100) / 100;
  const expandedPrices = cart.flatMap(item => Array.from({ length: Math.max(1, item.qty) }, () => item.price));
  const bundleSummary = computeBundleSummary(expandedPrices);
  // คำนวณส่วนลดจากยอดปัจจุบันเสมอ สูตรเดียวกับเซิร์ฟเวอร์ (เพดานลด + เหลือจ่ายอย่างน้อย ฿1)
  const couponUsable = Boolean(appliedCoupon && subtotal >= appliedCoupon.minSpend && subtotal > 0);
  const couponDiscount = computeAppliedCouponDiscount(appliedCoupon, subtotal);
  const autoBundleDiscount = !appliedCoupon && bundleSummary.discountAmount > 0 ? bundleSummary.discountAmount : 0;
  const discount = appliedCoupon ? couponDiscount : autoBundleDiscount;
  const total = Math.max(0, Math.round((subtotal - discount) * 100) / 100);

  const applyCoupon = async (overrideCode?: string) => {
    const code = normalizeCouponCode(overrideCode ?? couponInput);
    if (!code) return;
    const token = couponGuardRef.current.begin();
    setCouponInput(code);
    setValidatingCoupon(true);
    try {
      const res = await fetch('/api/store/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, price: subtotal })
      });
      const data = await res.json();
      if (!couponGuardRef.current.isCurrent(token)) return;
      if (!res.ok || !data.ok) {
        setAppliedCoupon(null);
        showToast(data?.error || 'คูปองไม่ถูกต้องหรือใช้ไม่ได้', 'warn');
      } else {
        setAppliedCoupon({
          code: data.code || code,
          discountType: data.discountType === 'fixed' ? 'fixed' : 'percent',
          discountValue: Number(data.discountValue || 0),
          maxDiscount: Number(data.maxDiscount || 0),
          minSpend: Number(data.minSpend || 0)
        });
        showToast(`ใช้คูปอง ${data.code || code} ลด ฿${data.discountAmount}`, 'success');
      }
    } catch {
      if (couponGuardRef.current.isCurrent(token)) showToast('ตรวจคูปองไม่สำเร็จ', 'error');
    } finally {
      if (couponGuardRef.current.isCurrent(token)) setValidatingCoupon(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm"
      onClick={e => {
        if (e.target === e.currentTarget) setCartDrawerOpen(false);
      }}
    >
      <aside
        aria-label="ตะกร้าสินค้า"
        className="glass-panel-elevated w-full max-w-md h-full max-h-dvh flex flex-col p-4 sm:p-6 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-6"
      >
        <div className="flex items-center justify-between pb-4 border-b border-white/10">
          <h2 className="text-base font-extrabold text-white min-w-0 break-words">
            ตะกร้าสินค้า ({cart.reduce((s, i) => s + i.qty, 0)})
          </h2>
          <button
            type="button"
            onClick={() => setCartDrawerOpen(false)}
            aria-label="ปิดตะกร้า"
            className="btn-glass w-10 h-10 rounded-full flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain py-4 space-y-3">
          {cart.length === 0 ? (
            <div className="text-center py-14 space-y-4">
              <div className="text-sm text-zinc-400">
                ยังไม่มีสินค้าในตะกร้า เลือกสินค้าจากหน้าร้านได้เลย
              </div>
              <button
                type="button"
                onClick={() => {
                  setCartDrawerOpen(false);
                  if (route !== 'store') {
                    navigate('store');
                  }
                }}
                className="btn-glow-white min-h-[48px] px-5 py-2.5 rounded-full text-[13px] font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Store className="w-3.5 h-3.5" />
                <span>ไปเลือกสินค้าหน้าร้าน</span>
              </button>
            </div>
          ) : (
            cart.map(item => (
              <div
                key={item.productId}
                className="flex items-center gap-2.5 sm:gap-3 p-3 rounded-2xl bg-white/[0.04] border border-white/10"
              >
                <img
                  src={resolveProductImage(item.productId, item.image, item.category)}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 sm:w-14 rounded-xl object-cover shrink-0 bg-zinc-950"
                />
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-bold text-white leading-snug break-words line-clamp-2">{item.title}</div>
                  <div className="text-xs text-zinc-400 font-mono tabular-nums mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>฿{formatBaht(item.price)}</span>
                    {typeof item.maxQty === 'number' && (
                      <span className="text-[10px] text-amber-300/90 font-sans">
                        {isSingleUnitProduct(item.productId, item.category)
                          ? 'ซื้อได้ครั้งละ 1 ชิ้น'
                          : `เหลือ ${item.maxQty} ชิ้น`}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.productId, -1)}
                    aria-label="ลดจำนวน"
                    className="btn-glass w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-7 text-center text-[13px] font-mono tabular-nums text-white">{item.qty}</span>
                  <button
                    type="button"
                    disabled={typeof item.maxQty === 'number' && item.qty >= item.maxQty}
                    onClick={() => updateCartQty(item.productId, 1)}
                    aria-label="เพิ่มจำนวน"
                    className="btn-glass w-9 h-9 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFromCart(item.productId)}
                    aria-label="ลบรายการ"
                    className="w-9 h-9 rounded-full text-rose-400 hover:bg-rose-500/15 flex items-center justify-center cursor-pointer ml-0.5"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {cart.length > 0 && (
          <div className="pt-4 border-t border-white/10 space-y-3">
            {savedCoupons.length > 0 && (() => {
              const best = pickBestCouponForSubtotal(savedCoupons, subtotal);
              const showBestBtn = best && (!appliedCoupon || best.evaluation.savings > discount);
              return (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-zinc-400">
                    <span className="flex items-center gap-1.5">
                      <TicketPercent className="w-3.5 h-3.5 text-emerald-300" />
                      <span>กระเป๋าคูปองของคุณ</span>
                    </span>
                    {showBestBtn && best && (
                      <button
                        type="button"
                        onClick={() => applyCoupon(best.coupon.code)}
                        className="inline-flex min-h-[36px] items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-[11px] font-bold hover:bg-emerald-500/25 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>ใช้ใบคุ้มสุด (-฿{formatBaht(best.evaluation.savings)})</span>
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {savedCoupons.slice(0, 6).map(c => {
                      const active = appliedCoupon?.code === c.code;
                      const evalInfo = evaluateCouponForSubtotal(c, subtotal);
                      const disabled = evalInfo.dead || evalInfo.missingSpend > 0;
                      return (
                        <button
                          key={c.code}
                          type="button"
                          disabled={disabled}
                          title={
                            evalInfo.dead
                              ? evalInfo.reason
                              : evalInfo.missingSpend > 0
                                ? `ขั้นต่ำ ฿${c.minSpend} · ${evalInfo.reason}`
                                : c.maxDiscount
                                  ? `ประหยัด ฿${evalInfo.savings} (ลดสูงสุด ฿${c.maxDiscount})`
                                  : c.label
                          }
                          onClick={() => applyCoupon(c.code)}
                          className={`min-h-[36px] max-w-full px-3 py-1.5 rounded-2xl text-[11px] font-mono font-bold leading-snug break-words text-left transition-colors ${
                            evalInfo.dead
                              ? 'bg-white/[0.03] border border-white/10 text-zinc-500 line-through cursor-not-allowed'
                              : evalInfo.missingSpend > 0
                                ? 'bg-amber-500/10 border border-amber-400/25 text-amber-200/80 cursor-not-allowed'
                                : active
                                  ? 'bg-emerald-400 text-zinc-950 cursor-pointer'
                                  : 'bg-white/[0.06] border border-white/15 text-emerald-200 hover:bg-white/[0.12] cursor-pointer'
                          }`}
                        >
                          <span>{c.code}</span>
                          {evalInfo.reason ? (
                            <span className="ml-1 font-sans font-semibold text-[10px] opacity-90">
                              {evalInfo.dead ? `(${evalInfo.reason})` : evalInfo.missingSpend > 0 ? `· ${evalInfo.reason}` : `· ${evalInfo.reason}`}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Tag className="w-3.5 h-3.5 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={couponInput}
                  onChange={e => setCouponInput(e.target.value)}
                  placeholder="โค้ดส่วนลด (ถ้ามี)"
                  className="glass-input w-full min-h-[44px] rounded-full pl-9 pr-3 py-2 text-base sm:text-xs font-mono uppercase"
                />
              </div>
              <button
                type="button"
                disabled={validatingCoupon}
                onClick={() => applyCoupon()}
                className="btn-glass min-h-[44px] px-4 py-2 rounded-full text-[13px] font-semibold cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
              >
                {validatingCoupon ? 'ตรวจ...' : 'ใช้โค้ด'}
              </button>
            </div>

            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-zinc-400">
                <span>รวมสินค้า</span>
                <span className="font-mono tabular-nums">฿{formatBaht(subtotal)}</span>
              </div>
              {appliedCoupon && (
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-emerald-300">
                  <span>
                    ส่วนลด ({appliedCoupon.code})
                    {!couponUsable && (
                      <span className="text-amber-300"> · ยอดยังไม่ถึงขั้นต่ำ ฿{formatBaht(appliedCoupon.minSpend)} ส่วนลดจึงเป็น ฿0</span>
                    )}
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span className="font-mono tabular-nums">-฿{formatBaht(couponDiscount)}</span>
                    <button
                      type="button"
                      onClick={removeCoupon}
                      aria-label={`ถอดคูปอง ${appliedCoupon.code}`}
                      className="inline-flex min-h-[36px] items-center gap-1 px-3 py-1 rounded-full bg-white/[0.06] border border-white/15 text-zinc-200 text-[11px] font-semibold hover:bg-white/[0.12] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      <span>ถอดคูปอง</span>
                    </button>
                  </span>
                </div>
              )}
              {!appliedCoupon && discount > 0 && (
                <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5 text-emerald-300">
                  <span>{`ส่วนลดจัดเซ็ตอัตโนมัติ (-${bundleSummary.discountPercent}%)`}</span>
                  <span className="font-mono tabular-nums">-฿{formatBaht(discount)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-extrabold text-white pt-1">
                <span>ยอดสุทธิ</span>
                <span className="font-mono tabular-nums">฿{formatBaht(total)}</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  removeCoupon();
                  clearCart();
                }}
                className="btn-glass min-h-[52px] px-3.5 sm:px-4 py-2.5 rounded-full text-[13px] font-medium cursor-pointer shrink-0"
              >
                ล้างตะกร้า
              </button>
              <button
                type="button"
                onClick={() => {
                  const chosenCode = appliedCoupon && couponUsable && couponDiscount > 0 ? appliedCoupon.code : '';
                  setCartDrawerOpen(false);
                  if (onCheckout) {
                    onCheckout(chosenCode, discount);
                  } else {
                    requestCartCheckout(chosenCode);
                  }
                }}
                className="btn-glow-white flex-1 min-w-0 min-h-[52px] py-2.5 px-4 rounded-full text-sm font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>ดำเนินการชำระเงิน</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
