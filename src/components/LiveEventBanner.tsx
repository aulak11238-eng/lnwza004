import { useEffect, useState } from 'react';
import { Flame, TicketPercent, Copy } from 'lucide-react';
import type { SiteConfig } from '../types';
import { useApp } from '../context/AppContext';

interface LiveEventBannerProps {
  siteConfig: SiteConfig | null;
}

function formatLiveTick(endsAtIso?: string, nowMs = Date.now()): { text: string; expired: boolean } {
  if (!endsAtIso) return { text: '', expired: false };
  const endMs = Date.parse(endsAtIso);
  if (!Number.isFinite(endMs)) return { text: '', expired: false };
  const diffSec = Math.floor((endMs - nowMs) / 1000);
  if (diffSec <= 0) return { text: 'จบกิจกรรมแล้ว', expired: true };
  const d = Math.floor(diffSec / 86400);
  const h = Math.floor((diffSec % 86400) / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  if (d > 0) return { text: `${d} วัน ${h} ชม. ${m} น.`, expired: false };
  return {
    text: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`,
    expired: false
  };
}

export function LiveEventBanner({ siteConfig }: LiveEventBannerProps) {
  const { addSavedCoupon, showToast } = useApp();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!siteConfig?.eventActive || !siteConfig.eventEndsAt) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [siteConfig?.eventActive, siteConfig?.eventEndsAt]);

  if (!siteConfig?.eventActive || !siteConfig.eventTitle) return null;

  const countdown = formatLiveTick(siteConfig.eventEndsAt, nowMs);
  if (countdown.expired) return null;

  const code = (siteConfig.eventCouponCode || '').trim().toUpperCase();

  return (
    <section className="rounded-3xl bg-gradient-to-r from-[#241122] via-[#191529] to-[#0f1d2e] border border-rose-400/35 px-3.5 sm:px-6 py-2.5 sm:py-3.5 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-full bg-rose-500/20 border border-rose-400/40 flex items-center justify-center shrink-0">
          <Flame className="w-4 h-4 text-rose-300" />
        </div>
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-extrabold text-white truncate">
            {siteConfig.eventTitle}
          </div>
          {code && siteConfig.eventCoupon && (
            <div className="text-[11px] text-zinc-300">
              {siteConfig.eventCoupon.discountType === 'percent'
                ? `ลด ${siteConfig.eventCoupon.discountValue}%`
                : `ลด ฿${siteConfig.eventCoupon.discountValue}`}
              {siteConfig.eventCoupon.minSpend > 0
                ? ` เมื่อสั่งขั้นต่ำ ฿${siteConfig.eventCoupon.minSpend}`
                : ' ไม่มีขั้นต่ำ'}
              {siteConfig.eventCoupon.discountType === 'percent' && siteConfig.eventCoupon.maxDiscount > 0
                ? ` ลดสูงสุด ฿${siteConfig.eventCoupon.maxDiscount}`
                : ''}
            </div>
          )}
          {countdown.text && (
            <div className="text-[11px] font-mono text-amber-300 font-bold tabular-nums">
              เหลือเวลาอีก {countdown.text}
            </div>
          )}
        </div>
      </div>

      {code && (
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={async () => {
              addSavedCoupon({
                code,
                label: siteConfig.eventTitle || 'คูปองอีเวนต์พิเศษ',
                source: 'promo'
              });
              try {
                await navigator.clipboard.writeText(code);
              } catch {}
              showToast(`เก็บโค้ด ${code} เข้ากระเป๋าคูปองแล้ว!`, 'success');
            }}
            className="btn-glow-white px-4 py-1.5 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <TicketPercent className="w-3.5 h-3.5" />
            <span>เก็บโค้ด {code}</span>
            <Copy className="w-3 h-3 opacity-70" />
          </button>
        </div>
      )}
    </section>
  );
}
