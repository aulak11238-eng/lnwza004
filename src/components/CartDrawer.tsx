import { useEffect } from 'react';
import { X, Plus, Minus, Trash2, ArrowLeft, ArrowRight, Store } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { resolveProductImage } from '../utils/productMedia';
import { CouponField, useCouponField } from './CouponField';
import {
  appliedCouponForScope,
  computeAppliedCouponDiscount,
  couponFieldStore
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
    updateCartQty,
    removeFromCart,
    clearCart
  } = useApp();
  // ช่องคูปองช่องเดียวใช้ร่วมกับหน้าชำระเงิน สถานะไม่ได้เก็บแยกในตะกร้าอีก
  const couponField = useCouponField();
  const appliedCoupon = appliedCouponForScope(couponField.applied, '');

  // ล้างตะกร้า/ลบของจนหมด คูปองต้องหายไปด้วย เพิ่มสินค้าใหม่คูปองเก่าต้องไม่กลับมาเอง
  useEffect(() => {
    if (cart.length === 0 && appliedCoupon) couponFieldStore.clear();
  }, [cart.length, appliedCoupon]);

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

        <button
          type="button"
          onClick={() => setCartDrawerOpen(false)}
          className="btn-glass mt-3 inline-flex min-h-[44px] items-center justify-center gap-2 self-start rounded-full px-4 py-2 text-[13px] font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-300"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>กลับไปเลือกสินค้า</span>
        </button>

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
            <CouponField subtotal={subtotal} />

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
                  <span className="font-mono tabular-nums">-฿{formatBaht(couponDiscount)}</span>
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
                  couponFieldStore.clear();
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
