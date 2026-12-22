import React, { useEffect, useState } from 'react';
import {
  Search,
  X,
  Store,
  LayoutGrid,
  Sparkles,
  Sliders,
  Shield,
  Clock,
  ImageDown,
  Gift,
  Languages,
  FileText,
  Activity,
  Bot,
  CheckCircle2,
  Loader2,
  Copy
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useLang } from '../context/LangContext';
import type { PolicyTab } from './PolicyModal';
import { isPayableOrder, orderDueAmount, orderPayPath, paymentDeadlineAtOf, paymentDeadlineTextTh } from '../utils/orderPay';

interface CommandPaletteProps {
  open: boolean;
  initialMode?: 'nav' | 'timeline' | 'xp';
  onClose: () => void;
  onOpenPolicy: (tab: PolicyTab) => void;
}

interface TimelineResponse {
  order: {
    ref: string;
    title: string;
    category: string;
    price: number;
    paidAmount: number;
    paymentPlan?: string;
    depositPaid?: boolean;
    status: string;
    serviceStatus: string;
    createdAt: string;
    payable?: boolean;
    dueAmount?: number;
    payPath?: string;
    paymentDeadlineAt?: string;
    isTest?: boolean;
    slipRef?: string;
    testReason?: string;
    couponCode?: string;
  };
  timeline: {
    cancelled: boolean;
    steps: { id: string; labelTh: string; labelEn: string; done: boolean; active?: boolean }[];
  };
}

interface XpRewardsResponse {
  authenticated: boolean;
  totalXp: number;
  spentXp: number;
  availableXp: number;
  tiers: { id: string; xpCost: number; discountValue: number; minSpend: number; labelTh: string; labelEn: string }[];
}

function downloadReceiptPng(order: TimelineResponse['order']) {
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 420;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const grad = ctx.createLinearGradient(0, 0, 720, 420);
  grad.addColorStop(0, '#140f1c');
  grad.addColorStop(0.55, '#1f1228');
  grad.addColorStop(1, '#2a1228');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 720, 420);

  ctx.strokeStyle = 'rgba(225,45,132,0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, 680, 380);

  const simulated = Boolean(
    order.isTest || /^TEST-/i.test(String(order.ref || ''))
    || /^TEST-SLIP-/i.test(String(order.slipRef || ''))
    || String(order.status || '').endsWith('_test')
    || /(^|[^A-Za-z])TEST([^A-Za-z]|$)|จำลอง|ทดสอบ/i.test(String(order.testReason || ''))
  );
  ctx.fillStyle = '#f472b6';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(simulated ? 'meovv • ใบจำลอง ไม่ใช่ใบเสร็จเงินจริง' : 'meovv • ใบเสร็จ', 52, 76);

  ctx.fillStyle = '#a1a1aa';
  ctx.font = '16px monospace';
  ctx.fillText(new Date(order.createdAt).toLocaleString('th-TH'), 52, 108);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px monospace';
  ctx.fillText(order.ref, 52, 175);

  ctx.fillStyle = '#e4e4e7';
  ctx.font = '22px sans-serif';
  ctx.fillText(order.title.slice(0, 42), 52, 224);

  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 30px monospace';
  ctx.fillText(simulated ? 'THB 0.00 · ไม่ได้โอนเงินจริง' : `THB ${(order.paidAmount || order.price).toFixed(2)}`, 52, 286);

  ctx.fillStyle = '#f9a8d4';
  ctx.font = '18px sans-serif';
  const statusTh: Record<string, string> = {
    pending_payment: 'รอจ่ายเงิน',
    pending_review: 'รอตรวจสลิป',
    paid: 'จ่ายแล้ว',
    delivered: 'ส่งแล้ว',
    cancelled: 'ยกเลิกแล้ว'
  };
  ctx.fillText(simulated ? 'สถานะ: จำลอง ไม่นับยอดขายจริง' : `สถานะ: ${statusTh[order.status] || order.status}`, 52, 326);

  ctx.fillStyle = '#71717a';
  ctx.font = '14px monospace';
  ctx.fillText('meovvverse.ai.studio', 52, 370);

  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = `${simulated ? 'simulated-receipt' : 'receipt'}-${order.ref}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  initialMode = 'nav',
  onClose,
  onOpenPolicy
}) => {
  const { navigate, auth, showToast, refreshWallet, refreshSavedCoupons } = useApp();
  const { lang, toggleLang, t } = useLang();

  const [mode, setMode] = useState<'nav' | 'timeline' | 'xp'>(initialMode);
  const [query, setQuery] = useState('');

  const [refInput, setRefInput] = useState('');
  const [secretInput, setSecretInput] = useState('');
  const [tlLoading, setTlLoading] = useState(false);
  const [tlData, setTlData] = useState<TimelineResponse | null>(null);
  const [tlError, setTlError] = useState('');

  const [xpLoading, setXpLoading] = useState(false);
  const [xpData, setXpData] = useState<XpRewardsResponse | null>(null);
  const [xpError, setXpError] = useState('');
  const [redeemBusy, setRedeemBusy] = useState('');
  const [lastCode, setLastCode] = useState('');

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setQuery('');
      setTlError('');
    }
  }, [open, initialMode]);

  const loadXp = async () => {
    setXpLoading(true);
    setXpError('');
    try {
      const res = await fetch('/api/store/xp-rewards', { credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setXpData(data);
      } else if (res.status !== 401) {
        setXpError(t('โหลดแต้ม XP ไม่สำเร็จ ลองใหม่', 'Could not load XP, try again'));
      }
    } catch {
      setXpError(t('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ ลองใหม่', 'Connection failed, try again'));
    } finally {
      setXpLoading(false);
    }
  };

  useEffect(() => {
    if (open && mode === 'xp') void loadXp();
  }, [open, mode]);

  if (!open) return null;

  const lookupTimeline = async () => {
    const clean = refInput.trim().toUpperCase();
    if (!clean) {
      setTlError(t('กรอกเลขออเดอร์ก่อน', 'Enter your order number first'));
      return;
    }
    if (!auth?.authenticated && !secretInput.trim()) {
      setTlError(
        t(
          'กรอกรหัสลับใบเสร็จที่ได้รับตอนสั่งซื้อด้วย หรือเข้าสู่ระบบด้วยบัญชีที่สั่งซื้อ',
          'Enter the receipt code from your order, or sign in with the buyer account'
        )
      );
      return;
    }
    setTlLoading(true);
    setTlError('');
    setTlData(null);
    try {
      const res = await fetch(`/api/store/orders/${encodeURIComponent(clean)}/timeline`, {
        credentials: 'include',
        headers: secretInput.trim() ? { 'x-order-secret': secretInput.trim() } : {}
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setTlError(data?.error || t('ไม่พบออเดอร์นี้ หรือรหัสลับใบเสร็จไม่ตรง ลองตรวจอีกครั้ง', 'Order not found, or the receipt code does not match'));
        return;
      }
      setTlData(data);
    } catch {
      setTlError(t('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'Connection failed'));
    } finally {
      setTlLoading(false);
    }
  };

  const handleRedeem = async (tierId: string) => {
    setRedeemBusy(tierId);
    try {
      const res = await fetch('/api/store/xp-redeem', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tierId })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showToast(data.error || t('แลกคูปองไม่สำเร็จ', 'Redeem failed'), 'error');
        return;
      }
      setLastCode(data.code);
      showToast(t(`แลกคูปอง ${data.code} สำเร็จ!`, `Redeemed coupon ${data.code}!`), 'success');
      void loadXp();
      void refreshWallet();
      void refreshSavedCoupons();
    } catch {
      showToast(t('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'Connection failed'), 'error');
    } finally {
      setRedeemBusy('');
    }
  };

  const navItems = [
    { id: 'store', label: t('ร้านค้า', 'Store'), icon: Store, run: () => { navigate('store'); onClose(); } },
    { id: 'builder', label: t('จัดเซิร์ฟเวอร์', 'Server Builder'), icon: LayoutGrid, run: () => { navigate('builder'); onClose(); } },
    { id: 'studio', label: t('แต่งการ์ดประกาศ', 'Card Studio'), icon: Sparkles, run: () => { navigate('studio'); onClose(); } },
    { id: 'bot', label: t('ตั้งค่าบอทเซิร์ฟเวอร์', 'Bot Settings'), icon: Sliders, run: () => { navigate('bot'); onClose(); } },
    { id: 'ai', label: t('meovv AI แชทและสร้างรูป', 'meovv AI Chat & Image'), icon: Bot, run: () => { navigate('ai'); onClose(); } },
    { id: 'status', label: t('สถานะระบบ', 'System Status'), icon: Activity, run: () => { navigate('status'); onClose(); } },
    ...(auth?.isAdmin ? [{ id: 'admin', label: t('หลังบ้านแอดมินร้าน', 'Owner Admin'), icon: Shield, run: () => { navigate('admin'); onClose(); } }] : []),
    { id: 'timeline', label: t('เช็กออเดอร์ / ใบเสร็จ', 'Orders & Receipt'), icon: Clock, run: () => setMode('timeline') },
    { id: 'xp', label: t('แลกแต้ม XP เป็นคูปองส่วนลด', 'Redeem XP for Coupons'), icon: Gift, run: () => setMode('xp') },
    { id: 'lang', label: lang === 'th' ? 'Switch Language → English' : 'สลับภาษา → ภาษาไทย', icon: Languages, run: () => { toggleLang(); } },
    { id: 'terms', label: t('เงื่อนไขและนโยบายร้านค้า', 'Terms & Privacy Policy'), icon: FileText, run: () => { onClose(); onOpenPolicy('terms'); } }
  ].filter(item => !query.trim() || item.label.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div
      className="fixed inset-0 z-[110] flex items-start justify-center pt-[10vh] bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t('แผงลัด', 'Quick menu')}
    >
      <div
        className="glass-panel-elevated w-full max-w-lg rounded-3xl text-zinc-100 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-1.5">
            {[
              { id: 'nav' as const, label: t('คำสั่งลัด', 'Quick') },
              { id: 'timeline' as const, label: t('เช็กออเดอร์', 'Orders') },
              { id: 'xp' as const, label: t('แลกแต้ม XP', 'XP Rewards') }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer transition ${
                  mode === tab.id ? 'bg-pink-500/20 text-pink-200 border border-pink-500/40' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={onClose} aria-label={t('ปิดแผงนี้', 'Close')} className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-pink-300">
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'nav' && (
          <div className="p-3 space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('พิมพ์ค้นหาเมนู… (Esc ปิด)', 'Search menus… (Esc to close)')}
                className="w-full rounded-xl border border-white/10 bg-black/40 pl-9 pr-3 py-2 text-xs text-white focus:border-pink-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-400/60"
              />
            </div>
            <div className="max-h-72 overflow-y-auto space-y-1">
              {navItems.length === 0 && (
                <p className="px-3 py-3 text-xs text-zinc-400">
                  {t(`ไม่พบเมนูที่ตรงกับ "${query}" ลองคำอื่น เช่น ร้านค้า บอท เช็กออเดอร์`, `No menu matches "${query}"`)}
                </p>
              )}
              {navItems.map(({ id, label, icon: Icon, run }) => (
                <button
                  key={id}
                  type="button"
                  onClick={run}
                  className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                >
                  <Icon className="w-4 h-4 text-pink-300 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {mode === 'timeline' && (
          <div className="p-4 space-y-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={refInput}
                onChange={(e) => setRefInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void lookupTimeline(); }}
                placeholder="MV-XXXXXX"
                aria-label={t('เลขออเดอร์', 'Order number')}
                autoComplete="off"
                spellCheck={false}
                className="flex-1 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs font-mono text-white focus:border-pink-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-400/60"
              />
              <button
                type="button"
                disabled={tlLoading}
                onClick={() => void lookupTimeline()}
                className="rounded-xl bg-pink-600 hover:bg-pink-500 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {tlLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : t('เช็กเลย', 'Check')}
              </button>
            </div>
            <input
              type="password"
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void lookupTimeline(); }}
              placeholder={t('รหัสลับใบเสร็จ (ได้ตอนสั่งซื้อ)', 'Receipt secret from your order')}
              aria-label={t('รหัสลับใบเสร็จ', 'Receipt secret')}
              autoComplete="off"
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs font-mono text-white focus:border-pink-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-400/60"
            />
            <p className="text-[11px] text-zinc-500">
              {auth?.authenticated
                ? t('ล็อกอินอยู่ เช็กออเดอร์ของบัญชีนี้ได้เลยโดยไม่ต้องกรอกรหัสลับ', 'Signed in: your own orders need no secret')
                : t('ต้องใช้เลขออเดอร์คู่กับรหัสลับใบเสร็จ คนอื่นเดาเลขออเดอร์อย่างเดียวเช็กแทนไม่ได้', 'Order number plus receipt code are both required')}
            </p>
            {tlError && <div className="text-xs text-rose-300">{tlError}</div>}
            {tlData && (
              <div className="rounded-xl border border-white/10 bg-black/30 p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono text-pink-300 font-bold">{tlData.order.ref}</div>
                    <div className="text-sm font-semibold text-white">{tlData.order.title}</div>
                    {(tlData as { authorized?: boolean }).authorized ? (
                      <div className="text-[11px] text-emerald-300 font-mono">฿{(tlData.order.paidAmount || tlData.order.price).toFixed(2)}</div>
                    ) : (
                      <div className="text-[10px] text-zinc-400">{t('เข้าสู่ระบบด้วยบัญชีที่สั่งซื้อเพื่อดูรายละเอียดและยอดเงิน', 'Sign in with the buyer account to view item and amount')}</div>
                    )}
                  </div>
                  {(tlData as { authorized?: boolean }).authorized && (
                    <button
                      type="button"
                      onClick={() => downloadReceiptPng(tlData.order)}
                      className="inline-flex items-center gap-1 rounded-lg border border-pink-500/40 bg-pink-500/15 px-2.5 py-1.5 text-[11px] text-pink-200 hover:bg-pink-500/25 cursor-pointer"
                    >
                      <ImageDown className="w-3.5 h-3.5" />
                      {t('เซฟการ์ด PNG', 'Save PNG')}
                    </button>
                  )}
                </div>
                <div className="space-y-2">
                  {tlData.timeline.steps.map(step => (
                    <div key={step.id} className="flex items-center gap-2 text-xs">
                      <CheckCircle2 className={`w-4 h-4 shrink-0 ${step.done ? 'text-emerald-400' : step.active ? 'text-amber-300' : 'text-zinc-600'}`} />
                      <span className={step.done ? 'text-white font-medium' : step.active ? 'text-amber-200' : 'text-zinc-500'}>
                        {lang === 'en' ? step.labelEn : step.labelTh}
                      </span>
                    </div>
                  ))}
                </div>
                {paymentDeadlineTextTh(tlData.order) && (
                  <p role="status" className="rounded-xl border border-amber-400/30 bg-amber-500/12 px-3 py-2 text-[11px] font-semibold leading-relaxed text-amber-100">
                    {lang === 'en' && paymentDeadlineAtOf(tlData.order)
                      ? `Pay by ${new Date(paymentDeadlineAtOf(tlData.order)).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' })} (Thailand time). After that this order is cancelled and its reserved stock/coupon is released.`
                      : paymentDeadlineTextTh(tlData.order)}
                  </p>
                )}
                {isPayableOrder(tlData.order) ? (
                  <a
                    href={tlData.order.payPath || orderPayPath(tlData.order.ref)}
                    onClick={() => {
                      // ฝากรหัสใบเสร็จไว้ในแท็บนี้ชั่วคราว หน้าร้านหยิบไปเปิด
                      // ใบเดิมให้แล้วลบทิ้ง รหัสไม่เคยอยู่ในลิงก์
                      try {
                        if (secretInput.trim()) {
                          sessionStorage.setItem(
                            `meovv_resume_secret_${tlData.order.ref}`,
                            secretInput.trim()
                          );
                        }
                      } catch {}
                    }}
                    className="flex min-h-[44px] items-center justify-center rounded-xl bg-pink-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-pink-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-300"
                  >
                    {t(
                      `จ่ายต่อใบนี้ ฿${orderDueAmount(tlData.order).toLocaleString('th-TH')}`,
                      `Pay this order ฿${orderDueAmount(tlData.order).toLocaleString('en-US')}`
                    )}
                  </a>
                ) : tlData.order.status === 'pending_review' ? (
                  <p className="text-[11px] text-amber-200">
                    {t('ส่งสลิปแล้ว รอแอดมินตรวจยอด ไม่ต้องจ่ายซ้ำ', 'Slip received, waiting for review. No need to pay again.')}
                  </p>
                ) : null}
              </div>
            )}
          </div>
        )}

        {mode === 'xp' && (
          <div className="p-4 space-y-3">
            {xpLoading ? (
              <div className="flex items-center gap-2 text-xs text-zinc-400 py-4 justify-center">
                <Loader2 className="w-4 h-4 animate-spin text-pink-400" />
                {t('กำลังโหลดแต้ม XP…', 'Loading XP…')}
              </div>
            ) : xpError ? (
              <div className="text-center text-xs text-zinc-300 py-4 space-y-2">
                <p>{xpError}</p>
                <button
                  type="button"
                  onClick={() => void loadXp()}
                  className="rounded-lg bg-pink-600 hover:bg-pink-500 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                >
                  {t('ลองโหลดใหม่', 'Retry')}
                </button>
              </div>
            ) : !xpData?.authenticated ? (
              <div className="text-center text-xs text-zinc-400 py-4">
                {t('เข้าสู่ระบบด้วย Discord เพื่อดูแต้ม XP และแลกคูปองส่วนลด', 'Sign in with Discord to view XP and redeem coupons')}
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-pink-500/25 bg-pink-500/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="text-pink-100 font-semibold">{t('แต้มแลกคูปองคงเหลือ', 'Redeemable XP')}</div>
                    <div className="text-[10px] text-pink-200/70">
                      {t('คำนวณจากเช็กอินรายวัน (+15 XP/วัน) และกิจกรรมเซิร์ฟเวอร์ (แยกจาก Arcade Rank XP)', 'From daily check-in (+15 XP/day) & server XP (separate from Arcade Rank XP)')}
                    </div>
                  </div>
                  <span className="text-lg font-extrabold font-mono text-pink-300 shrink-0">{xpData.availableXp} XP</span>
                </div>
                {lastCode && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 flex items-center justify-between text-xs">
                    <span className="font-mono text-emerald-200 font-bold">{lastCode}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(lastCode).catch(() => null);
                        showToast(t('คัดลอกโค้ดแล้ว', 'Copied code'), 'success');
                      }}
                      className="inline-flex items-center gap-1 text-emerald-300 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {t('คัดลอก', 'Copy')}
                    </button>
                  </div>
                )}
                <div className="space-y-2">
                  {xpData.tiers.map(tier => {
                    const canRedeem = xpData.availableXp >= tier.xpCost;
                    return (
                      <div key={tier.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-xs">
                        <div>
                          <div className="font-semibold text-white">{lang === 'en' ? tier.labelEn : tier.labelTh}</div>
                          <div className="text-[11px] font-mono text-zinc-400">{tier.xpCost} XP</div>
                        </div>
                        <button
                          type="button"
                          disabled={!canRedeem || Boolean(redeemBusy)}
                          onClick={() => void handleRedeem(tier.id)}
                          className="rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-40 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          {redeemBusy === tier.id ? '…' : t('แลกเลย', 'Redeem')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
