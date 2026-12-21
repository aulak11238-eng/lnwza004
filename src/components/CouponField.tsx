import { useSyncExternalStore } from 'react';
import { Sparkles, Tag, TicketPercent, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  appliedCouponForScope,
  computeAppliedCouponDiscount,
  couponFieldStore,
  evaluateCouponForSubtotal,
  pickBestCouponForSubtotal,
  validateCouponWithServer
} from '../utils/couponSmart';
import { formatBaht } from '../utils/money';

// ช่องคูปองช่องเดียวของทั้งร้าน ใช้ตัวนี้ทั้งในตะกร้าและหน้าชำระเงินซื้อทันที
// สถานะอยู่ใน couponFieldStore ก้อนเดียว ใส่โค้ดจอไหนอีกจอเห็นโค้ดเดียวกัน
// ส่วนลดคำนวณจากเงื่อนไขชุดเดียวกันทุกจอ ยอดลดจึงไม่เพี้ยนกันระหว่างจอ
export function useCouponField() {
  return useSyncExternalStore(
    couponFieldStore.subscribe,
    couponFieldStore.getState,
    couponFieldStore.getState
  );
}

interface CouponFieldProps {
  subtotal: number;
  guildShopId?: string;
}

export function CouponField({ subtotal, guildShopId = '' }: CouponFieldProps) {
  const { savedCoupons, showToast } = useApp();
  const field = useCouponField();
  const applied = appliedCouponForScope(field.applied, guildShopId);
  const discount = computeAppliedCouponDiscount(applied, subtotal);
  // โค้ดที่พิมพ์ค้างของอีกร้านไม่โชว์ในช่องนี้ กันกดใช้โค้ดผิดร้าน
  const inputValue = field.inputGuildId === guildShopId ? field.input : '';

  const applyCoupon = async (overrideCode?: string) => {
    const result = await couponFieldStore.apply(
      overrideCode ?? inputValue,
      subtotal,
      guildShopId,
      validateCouponWithServer
    );
    if (result.ok) {
      showToast(`ใช้คูปอง ${result.code} ลด ฿${formatBaht(Number(result.discountAmount || 0))}`, 'success');
    } else if (result.error) {
      showToast(result.error, 'warn');
    }
  };

  const best = !guildShopId && savedCoupons.length > 0
    ? pickBestCouponForSubtotal(savedCoupons, subtotal)
    : null;
  const showBestBtn = Boolean(best && (!applied || best.evaluation.savings > discount));

  return (
    <div className="space-y-2">
      {!guildShopId && savedCoupons.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-zinc-400">
            <span className="flex items-center gap-1.5">
              <TicketPercent className="w-3.5 h-3.5 text-emerald-300" />
              <span>กระเป๋าคูปองของคุณ</span>
            </span>
            {showBestBtn && best && (
              <button
                type="button"
                onClick={() => void applyCoupon(best.coupon.code)}
                className="inline-flex min-h-[36px] items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-[11px] font-bold hover:bg-emerald-500/25 cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>ใช้ใบคุ้มสุด (-฿{formatBaht(best.evaluation.savings)})</span>
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {savedCoupons.slice(0, 6).map(c => {
              const active = applied?.code === c.code;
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
                  onClick={() => void applyCoupon(c.code)}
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
                      {evalInfo.dead ? `(${evalInfo.reason})` : `· ${evalInfo.reason}`}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Tag className="w-3.5 h-3.5 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={inputValue}
            onChange={e => couponFieldStore.setInput(e.target.value, guildShopId)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void applyCoupon();
              }
            }}
            placeholder="โค้ดส่วนลด (ถ้ามี)"
            aria-label="โค้ดส่วนลด"
            className="glass-input w-full min-h-[44px] rounded-full pl-9 pr-3 py-2 text-base sm:text-xs font-mono uppercase"
          />
        </div>
        <button
          type="button"
          disabled={field.checking}
          onClick={() => void applyCoupon()}
          className="btn-glass min-h-[44px] px-4 py-2 rounded-full text-[13px] font-semibold cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
        >
          {field.checking ? 'ตรวจ...' : 'ใช้โค้ด'}
        </button>
      </div>

      {applied && (
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-xs text-emerald-300">
          <span>
            ใช้คูปอง {applied.code} แล้ว
            {discount > 0
              ? ` ลด ฿${formatBaht(discount)}`
              : ` · ยอดยังไม่ถึงขั้นต่ำ ฿${formatBaht(applied.minSpend)} ส่วนลดเลยเป็น ฿0`}
          </span>
          <button
            type="button"
            onClick={() => couponFieldStore.clear()}
            aria-label={`ถอดคูปอง ${applied.code}`}
            className="inline-flex min-h-[36px] items-center gap-1 px-3 py-1 rounded-full bg-white/[0.06] border border-white/15 text-zinc-200 text-[11px] font-semibold hover:bg-white/[0.12] cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span>ถอดคูปอง</span>
          </button>
        </div>
      )}
    </div>
  );
}
