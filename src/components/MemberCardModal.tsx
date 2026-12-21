import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Download, Copy, Crown, Flame, TicketPercent, Sparkles, LogIn, Award } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatBaht } from '../utils/money';
import type { CheckinStatus, LoyaltyProfile, PlayerArcadeProfile, ReferralProfile } from '../types';

interface PlanSubscriptionView {
  planId: string;
  status: string;
  guildId?: string;
  startsAt: string;
  expiresAt: string;
}

interface MemberPlanView {
  planId: string;
  memberLabelTh: string;
  expiresAt: string;
  daysLeft: number;
  storeDiscountPercent: number;
}

// เลือกแพ็กชั้นสูงสุดที่เริ่มแล้วและยังไม่หมดอายุจากทุกเซิร์ฟเวอร์
// ซื้อ Pro แล้วบัตรต้องเป็นสมาชิก Pro พร้อมวันหมดอายุ ไม่ค้างเป็นสมาชิกทั่วไป
function pickMemberPlan(subscriptions: unknown): MemberPlanView | null {
  if (!Array.isArray(subscriptions)) return null;
  const rank: Record<string, number> = { free: 0, pro: 1, studio: 2 };
  const now = Date.now();
  const live = (subscriptions as PlanSubscriptionView[])
    .filter(sub => sub && sub.status === 'active'
      && Date.parse(sub.startsAt) <= now && Date.parse(sub.expiresAt) > now
      && (rank[sub.planId] || 0) > 0)
    .sort((a, b) => (rank[b.planId] || 0) - (rank[a.planId] || 0)
      || Date.parse(b.expiresAt) - Date.parse(a.expiresAt));
  const current = live[0];
  if (!current) return null;
  const name = current.planId === 'studio' ? 'Studio' : 'Pro';
  return {
    planId: current.planId,
    memberLabelTh: `สมาชิก ${name}`,
    expiresAt: current.expiresAt,
    daysLeft: Math.max(0, Math.ceil((Date.parse(current.expiresAt) - now) / 86400000)),
    storeDiscountPercent: current.planId === 'studio' ? 5 : 3
  };
}

function formatThaiDate(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric'
  });
}

interface MemberCardModalProps {
  open: boolean;
  onClose: () => void;
  loyaltyProfile?: LoyaltyProfile | null;
  checkinStatus?: CheckinStatus | null;
  referralProfile?: ReferralProfile | null;
}

export function MemberCardModal({
  open,
  onClose,
  loyaltyProfile: initialLoyalty,
  checkinStatus: initialCheckin,
  referralProfile: initialReferral
}: MemberCardModalProps) {
  const { auth, savedCoupons, walletBalance, openAuthModal, showToast } = useApp();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50 });
  const [arcadeProfile, setArcadeProfile] = useState<PlayerArcadeProfile | null>(null);
  const [loyalty, setLoyalty] = useState<LoyaltyProfile | null>(initialLoyalty ?? null);
  const [checkin, setCheckin] = useState<CheckinStatus | null>(initialCheckin ?? null);
  const [referral, setReferral] = useState<ReferralProfile | null>(initialReferral ?? null);
  const [memberPlan, setMemberPlan] = useState<MemberPlanView | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setLoyalty(initialLoyalty ?? null);
  }, [initialLoyalty]);

  useEffect(() => {
    setCheckin(initialCheckin ?? null);
  }, [initialCheckin]);

  useEffect(() => {
    setReferral(initialReferral ?? null);
  }, [initialReferral]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const sk =
      typeof window !== 'undefined'
        ? localStorage.getItem('meovv_arcade_session_v1') || 'guest_card'
        : 'guest_card';
    Promise.all([
      fetch(`/api/minigame/me?sessionKey=${encodeURIComponent(sk)}`, { credentials: 'include' })
        .then(r => r.json())
        .catch(() => null),
      fetch('/api/store/loyalty', { credentials: 'include' }).then(r => r.json()).catch(() => null),
      auth?.authenticated
        ? fetch('/api/store/my-plan', { credentials: 'include' }).then(r => r.json()).catch(() => null)
        : Promise.resolve(null),
      !initialCheckin
        ? fetch('/api/store/checkin', { credentials: 'include' }).then(r => r.json()).catch(() => null)
        : Promise.resolve(null),
      !initialReferral && auth?.authenticated
        ? fetch('/api/store/referral', { credentials: 'include' }).then(r => r.json()).catch(() => null)
        : Promise.resolve(null)
    ]).then(([arc, loy, planRes, chk, ref]) => {
      if (!active) return;
      if (arc?.ok && arc.profile) setArcadeProfile(arc.profile);
      // /api/store/loyalty ส่งโปรไฟล์แบบแบน (ไม่มีตัวห่อ profile) รองรับทั้งสองแบบ
      const loyaltyProfile = loy?.profile || (loy?.ok && loy.label ? loy : null);
      if (loyaltyProfile) setLoyalty(loyaltyProfile);
      // แพ็กจาก loyalty (เซิร์ฟเวอร์รวมให้แล้ว) หรือจากรายการ subscription โดยตรง
      const planFromLoyalty = loyaltyProfile?.plan?.isPaid
        ? {
            planId: loyaltyProfile.plan.planId,
            memberLabelTh: loyaltyProfile.plan.memberLabelTh,
            expiresAt: loyaltyProfile.plan.expiresAt,
            daysLeft: loyaltyProfile.plan.daysLeft,
            storeDiscountPercent: loyaltyProfile.plan.storeDiscountPercent
          }
        : null;
      setMemberPlan(planFromLoyalty || pickMemberPlan(planRes?.subscriptions));
      if (chk?.ok && chk.status) setCheckin(chk.status);
      if (ref?.ok && ref.profile) setReferral(ref.profile);
    });
    return () => {
      active = false;
    };
  }, [open, auth?.authenticated, initialLoyalty, initialCheckin, initialReferral]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / Math.max(1, rect.height)));
    setTilt({
      rx: (0.5 - py) * 14,
      ry: (px - 0.5) * 16,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100)
    });
  }, []);

  const handlePointerLeave = useCallback(() => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50 });
  }, []);

  const displayName = auth?.user?.globalName || auth?.user?.username || 'meovv Guest';
  const userTag = auth?.user?.id ? `ID ···${auth.user.id.slice(-6)}` : 'ยังไม่ได้เข้าสู่ระบบ';
  const vipLabel = memberPlan?.memberLabelTh || loyalty?.label || 'สมาชิกทั่วไป';
  const vipDiscount = Math.max(
    Number(loyalty?.discountPercent || 0),
    Number(memberPlan?.storeDiscountPercent || 0)
  );
  const planExpiryLabel = memberPlan
    ? `แพ็กหมดอายุ ${formatThaiDate(memberPlan.expiresAt)}${memberPlan.daysLeft ? ` · เหลือ ${memberPlan.daysLeft} วัน` : ''}`
    : '';
  const rankLabel = arcadeProfile?.rank?.label || 'มือใหม่ Arcade';
  const rankXp = Number(arcadeProfile?.rank?.xp || 0);
  const rankPct = Number(arcadeProfile?.rank?.progressPct || 0);
  const streakDays = Number(checkin?.streak || 0);
  const activeCoupons = savedCoupons.filter(c => c.valid !== false && (!c.status || c.status === 'active')).length;
  const refCode = referral?.code || '';
  const isGuest = !auth?.authenticated;

  const handleDownloadPng = useCallback(async () => {
    setExporting(true);
    try {
      const W = 1200;
      const H = 720;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');

      // Deep dark metallic background
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#0c0d14');
      bg.addColorStop(0.5, '#191426');
      bg.addColorStop(1, '#091622');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(0, 0, W, H, 48);
      ctx.fill();

      // Subtle holographic aurora glow
      const glow1 = ctx.createRadialGradient(260, 140, 20, 260, 140, 460);
      glow1.addColorStop(0, 'rgba(225, 45, 132, 0.34)');
      glow1.addColorStop(1, 'rgba(225, 45, 132, 0)');
      ctx.fillStyle = glow1;
      ctx.fillRect(0, 0, W, H);

      const glow2 = ctx.createRadialGradient(960, 560, 20, 960, 560, 460);
      glow2.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
      glow2.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = glow2;
      ctx.fillRect(0, 0, W, H);

      // Border frame
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(18, 18, W - 36, H - 36, 40);
      ctx.stroke();

      // Brand header
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 34px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
      ctx.fillText('meovv MEMBER PASS', 72, 98);
      ctx.fillStyle = '#f9a8d4';
      ctx.font = '700 22px "JetBrains Mono", monospace';
      ctx.fillText(vipLabel.toUpperCase(), 72, 136);
      if (planExpiryLabel) {
        ctx.fillStyle = '#e4e4e7';
        ctx.font = '600 20px "Noto Sans Thai", sans-serif';
        ctx.fillText(planExpiryLabel, 72, 168);
      }

      // Avatar circle
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.arc(146, 286, 74, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 54px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText((displayName[0] || 'M').toUpperCase(), 146, 305);
      ctx.textAlign = 'left';

      // Display Name + ID
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 52px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
      ctx.fillText(displayName.slice(0, 22), 252, 276);
      ctx.fillStyle = '#a1a1aa';
      ctx.font = '600 24px "JetBrains Mono", monospace';
      ctx.fillText(`${userTag}  ·  ${rankLabel}`, 252, 322);

      // Rank progress bar
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.roundRect(72, 412, W - 144, 22, 11);
      ctx.fill();
      const barGrad = ctx.createLinearGradient(72, 0, W - 72, 0);
      barGrad.addColorStop(0, '#f43f5e');
      barGrad.addColorStop(0.5, '#fbbf24');
      barGrad.addColorStop(1, '#34d399');
      ctx.fillStyle = barGrad;
      const barW = Math.max(24, ((W - 144) * Math.min(100, Math.max(8, rankPct))) / 100);
      ctx.beginPath();
      ctx.roundRect(72, 412, barW, 22, 11);
      ctx.fill();

      // Stats grid
      const stats = [
        { k: 'ARCADE XP', v: `${rankXp}` },
        { k: 'CHECK-IN STREAK', v: `${streakDays} DAYS` },
        { k: 'WALLET BALANCE', v: isGuest ? '-' : `฿${formatBaht(walletBalance)}` },
        { k: 'ACTIVE COUPONS', v: `${activeCoupons}` }
      ];
      stats.forEach((st, idx) => {
        const x = 72 + idx * 270;
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath();
        ctx.roundRect(x, 470, 246, 120, 24);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#a1a1aa';
        ctx.font = '700 18px "JetBrains Mono", monospace';
        ctx.fillText(st.k, x + 24, 514);
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 36px "JetBrains Mono", sans-serif';
        ctx.fillText(st.v, x + 24, 562);
      });

      // Footer
      ctx.fillStyle = '#d4d4d8';
      ctx.font = '600 22px "JetBrains Mono", monospace';
      ctx.fillText(refCode ? `REF CODE: ${refCode}` : 'เข้าสู่ระบบเพื่อรับรหัสแนะนำเพื่อน', 72, 654);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#71717a';
      ctx.fillText('meovv Discord Studio & Store', W - 72, 654);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `meovv-member-card${refCode ? `-${refCode.toLowerCase()}` : ''}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast('ดาวน์โหลดการ์ดสมาชิก PNG เรียบร้อยแล้ว!', 'success');
    } catch {
      showToast('สร้างไฟล์รูปภาพการ์ดไม่สำเร็จ', 'error');
    } finally {
      setExporting(false);
    }
  }, [activeCoupons, displayName, isGuest, planExpiryLabel, rankLabel, rankPct, rankXp, refCode, showToast, streakDays, userTag, vipLabel, walletBalance]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 overflow-y-auto"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-[#0e1017] border border-white/15 shadow-[0_28px_68px_rgba(0,0,0,0.8)] w-full max-w-2xl rounded-[28px] p-5 sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-rose-300" />
              <span>บัตรสมาชิก meovv</span>
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              ดูระดับ VIP, ยอดกระเป๋า และบันทึกเป็นรูปไว้แชร์ได้
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดการ์ดสมาชิก"
            className="btn-glass w-9 h-9 rounded-full flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive 3D Holographic Card */}
        <div className="py-2 [perspective:1200px]">
          <div
            ref={cardRef}
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            style={{
              transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              backgroundImage: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.22), rgba(225,45,132,0.16) 28%, rgba(56,189,248,0.14) 52%, transparent 72%), linear-gradient(135deg, #12101d 0%, #1d1529 48%, #0c1926 100%)`
            }}
            className="relative overflow-hidden rounded-[26px] border border-white/25 p-5 sm:p-7 transition-transform duration-150 ease-out shadow-[0_24px_60px_rgba(0,0,0,0.65)] select-none"
          >
            {/* Subtle holographic diagonal sheen */}
            <div
              aria-hidden="true"
              style={{
                background: `linear-gradient(115deg, transparent 20%, rgba(255,255,255,0.14) ${tilt.gx}%, transparent 82%)`
              }}
              className="pointer-events-none absolute inset-0"
            />

            <div className="relative z-10 space-y-5">
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="text-[10px] sm:text-[11px] font-mono tracking-[0.14em] sm:tracking-[0.22em] text-zinc-300 uppercase whitespace-nowrap">
                    meovv Member Pass
                  </div>
                  <div className="mt-1 inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-300 whitespace-nowrap">
                    <Crown className="w-3.5 h-3.5 shrink-0" />
                    <span>{vipLabel}</span>
                    {vipDiscount > 0 && <span className="text-emerald-300">· ลด {vipDiscount}%</span>}
                  </div>
                  {planExpiryLabel && (
                    <div className="mt-0.5 text-[11px] font-semibold text-zinc-200 whitespace-nowrap">
                      {planExpiryLabel}
                    </div>
                  )}
                </div>
                <div className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[10px] sm:text-[11px] font-bold text-white whitespace-nowrap shrink-0">
                  <Award className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                  <span>{rankLabel}</span>
                </div>
              </div>

              <div className="flex items-center gap-3.5 sm:gap-4">
                {auth?.user?.avatarUrl ? (
                  <img
                    src={auth.user.avatarUrl}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-white/40 object-cover shrink-0 bg-zinc-900"
                  />
                ) : (
                  <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-white/35 bg-white/10 flex items-center justify-center text-xl sm:text-2xl font-extrabold text-white shrink-0">
                    {(displayName[0] || 'M').toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-lg sm:text-2xl font-extrabold text-white truncate">{displayName}</div>
                  <div className="text-xs font-mono text-zinc-400 truncate">{userTag}</div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono text-zinc-300">
                  <span>Arcade Rank XP</span>
                  <span>
                    {rankXp} XP
                    {arcadeProfile?.rank?.nextXp ? ` / ${arcadeProfile.rank.nextXp}` : ''}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-black/55 overflow-hidden border border-white/10">
                  <div
                    className="h-full bg-gradient-to-r from-rose-400 via-amber-300 to-emerald-400 transition-all duration-300"
                    style={{ width: `${Math.max(5, rankPct)}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:gap-2.5 text-center">
                <div className="rounded-2xl bg-black/40 border border-white/10 px-2 py-2.5 flex flex-col items-center justify-between">
                  <div className="text-[10px] text-zinc-400 inline-flex items-center gap-1 whitespace-nowrap">
                    <Flame className="w-3 h-3 text-amber-300 shrink-0" />
                    <span className="sm:hidden">เช็คอิน</span>
                    <span className="hidden sm:inline">เช็คอินติดกัน</span>
                  </div>
                  <div className="text-sm sm:text-base font-mono font-extrabold text-white tabular-nums mt-1 whitespace-nowrap">
                    {streakDays} วัน
                  </div>
                </div>
                <div className="rounded-2xl bg-black/40 border border-white/10 px-2 py-2.5 flex flex-col items-center justify-between">
                  <div className="text-[10px] text-zinc-400 whitespace-nowrap">ยอดกระเป๋า</div>
                  <div className="text-sm sm:text-base font-mono font-extrabold text-emerald-300 tabular-nums mt-1 whitespace-nowrap">
                    {isGuest ? '—' : `฿${formatBaht(walletBalance)}`}
                  </div>
                </div>
                <div className="rounded-2xl bg-black/40 border border-white/10 px-2 py-2.5 flex flex-col items-center justify-between">
                  <div className="text-[10px] text-zinc-400 inline-flex items-center gap-1 whitespace-nowrap">
                    <TicketPercent className="w-3 h-3 text-sky-300 shrink-0" />
                    <span className="sm:hidden">คูปอง</span>
                    <span className="hidden sm:inline">คูปองพร้อมใช้</span>
                  </div>
                  <div className="text-sm sm:text-base font-mono font-extrabold text-sky-300 tabular-nums mt-1 whitespace-nowrap">
                    {activeCoupons} ใบ
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px] font-mono">
                <span className="text-zinc-300">{refCode ? `รหัสแนะนำเพื่อน: ${refCode}` : 'รหัสแนะนำเพื่อนมีให้หลังเข้าสู่ระบบ'}</span>
                {refCode && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(refCode);
                      showToast(`คัดลอกรหัสแนะนำ ${refCode} แล้ว`, 'success');
                    } catch {}
                  }}
                  className="inline-flex items-center gap-1 text-rose-200 hover:underline cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>คัดลอกรหัส</span>
                </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {!auth?.authenticated ? (
            <button
              type="button"
              onClick={() => openAuthModal('เข้าสู่ระบบ Discord เพื่อซิงก์ข้อมูลบัตรสมาชิกส่วนตัว')}
              className="btn-glass px-4 py-2.5 rounded-full text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>เข้าสู่ระบบ Discord เพื่อซิงก์ข้อมูลจริง</span>
            </button>
          ) : (
            <span className="text-[11px] text-emerald-300 font-medium">
              ซิงก์ข้อมูลจริงจากบัญชี Discord แล้ว
            </span>
          )}
          <button
            type="button"
            disabled={exporting}
            onClick={handleDownloadPng}
            className="btn-glow-white px-5 py-2.5 rounded-full text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting ? 'กำลังสร้างรูป...' : 'บันทึกรูปการ์ด'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
