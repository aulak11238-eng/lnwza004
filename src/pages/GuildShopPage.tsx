import { Suspense, lazy, useEffect, useState } from 'react';
import { ArrowLeft, ShieldCheck, Copy, Sparkles, LogIn, ShoppingBag, Search, Clock, CheckCircle2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BRAND_AVATAR_URL } from '../utils/brand';
const CheckoutModal = lazy(() => import('../components/CheckoutModal').then(m => ({ default: m.CheckoutModal })));
import { loadRecentOrderRefs, type SavedRecentOrder } from '../utils/recentOrders';
import { isPayableOrder, orderDueAmount, paymentDeadlineTextTh } from '../utils/orderPay';
import { formatBaht } from '../utils/money';
import { EntitlementCard } from '../components/EntitlementCard';
import type { CartItem, GuildShopInfo, RoleShopItem, WebOrder } from '../types';

// หน้าร้านสาธารณะต้องไม่โชว์เบอร์รับเงินเต็มเลย ปิดบางส่วนเสมอ
// แม้ API จะส่งเบอร์เต็มมา (เช่นตอนเจ้าของร้านล็อกอินอยู่) หน้านี้ก็ปิดให้เองอีกชั้น
function maskWalletPhone(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length <= 7) return `${digits.slice(0, 2)}${'•'.repeat(Math.max(2, digits.length - 4))}${digits.slice(-2)}`;
  return `${digits.slice(0, 3)}${'•'.repeat(digits.length - 7)}${digits.slice(-4)}`;
}

type GuildShopView = GuildShopInfo & {
  walletPhoneMasked?: string;
  walletPhoneConfigured?: boolean;
  payoutConfigured?: boolean;
};

type LookedOrderView = WebOrder & {
  isTest?: boolean;
  planInfo?: {
    memberLabelTh?: string;
    stateLabelTh?: string;
    expiresAt?: string | null;
    daysLeft?: number;
  } | null;
};

export function GuildShopPage() {
  const { guildShopId, navigate, auth, openAuthModal, showToast } = useApp();
  const [shop, setShop] = useState<GuildShopView | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutItems, setCheckoutItems] = useState<CartItem[]>([]);
  const [resumeOrder, setResumeOrder] = useState<WebOrder | null>(null);

  const [recentRefs, setRecentRefs] = useState<SavedRecentOrder[]>([]);
  const [lookupRef, setLookupRef] = useState('');
  const [lookupSecret, setLookupSecret] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookedOrder, setLookedOrder] = useState<LookedOrderView | null>(null);

  useEffect(() => {
    setRecentRefs(loadRecentOrderRefs());
  }, [checkoutOpen]);

  useEffect(() => {
    if (!guildShopId) {
      setLoading(false);
      setErrorMsg('ไม่พบรหัสเซิร์ฟเวอร์');
      return;
    }
    let active = true;
    setLoading(true);
    setErrorMsg('');
    fetch(`/api/public/guild-shop/${encodeURIComponent(guildShopId)}`)
      .then(r => r.json())
      .then(data => {
        if (!active) return;
        if (!data?.ok) {
          setErrorMsg(data?.error || 'โหลดข้อมูลร้านประจำเซิร์ฟเวอร์ไม่สำเร็จ');
          setShop(null);
        } else {
          setShop(data);
        }
      })
      .catch(() => {
        if (active) setErrorMsg('ต่อเซิร์ฟร้านไม่ได้');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [guildShopId]);

  const handleBuyRole = (item: RoleShopItem) => {
    if (!shop) return;
    setCheckoutItems([
      {
        productId: item.roleId,
        title: `ยศ ${item.title}`,
        category: 'vip',
        price: Number(item.price || 0),
        image: shop.iconUrl || BRAND_AVATAR_URL,
        qty: 1
      }
    ]);
    setResumeOrder(null);
    setCheckoutOpen(true);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast('คัดลอกลิงก์หน้าร้านขายยศแล้ว', 'success');
    } catch {}
  };

  useEffect(() => {
    if (!lookedOrder?.ref) return;
    if (lookedOrder.status === 'delivered' || lookedOrder.status === 'cancelled') return;
    const qs = lookupSecret.trim() ? `?secret=${encodeURIComponent(lookupSecret.trim())}` : '';
    const es = new EventSource(`/api/store/orders/${encodeURIComponent(lookedOrder.ref)}/stream${qs}`, {
      withCredentials: true
    });
    const onUpdate = (ev: MessageEvent) => {
      try {
        const nextOrder = JSON.parse(ev.data) as LookedOrderView;
        setLookedOrder(prev => {
          if (prev && prev.status !== nextOrder.status && nextOrder.status === 'delivered') {
            showToast(`ออเดอร์ ${nextOrder.ref} อนุมัติและมอบยศแล้ว!`, 'success');
          }
          return prev ? { ...prev, ...nextOrder } : nextOrder;
        });
      } catch {}
    };
    es.addEventListener('order:update', onUpdate as EventListener);
    return () => {
      es.removeEventListener('order:update', onUpdate as EventListener);
      es.close();
    };
  }, [lookedOrder?.ref, lookedOrder?.status, lookupSecret, showToast]);

  const handleLookupOrder = async (refOverride?: string, secretOverride?: string) => {
    const cleanRef = (refOverride ?? lookupRef).trim().toUpperCase();
    const cleanSecret = (secretOverride ?? lookupSecret).trim();
    if (!cleanRef) {
      showToast('ใส่เลขออเดอร์หน่อย', 'warn');
      return;
    }
    setLookupLoading(true);
    try {
      const qs = cleanSecret ? `?secret=${encodeURIComponent(cleanSecret)}` : '';
      const res = await fetch(`/api/store/orders/${encodeURIComponent(cleanRef)}${qs}`, { credentials: 'include' });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setLookedOrder(null);
        showToast(data?.error || 'ไม่พบออเดอร์นี้', 'warn');
        return;
      }
      setLookedOrder(data.order);
    } catch {
      showToast('เช็กออเดอร์ไม่สำเร็จ', 'error');
    } finally {
      setLookupLoading(false);
    }
  };

  // เบอร์ที่โชว์/ส่งต่อหน้าชำระเงินเป็นแบบปิดบางส่วนเสมอ ไม่ส่งเบอร์เต็มออกจากหน้านี้
  // ถ้า API บอกว่าเซิร์ฟเวอร์ยังไม่ได้ตั้งเบอร์เฉพาะของตัวเอง ห้ามหยิบเบอร์อื่นมาโชว์แทน
  const payoutConfigured = shop?.payoutConfigured ?? shop?.walletPhoneConfigured;
  const maskedWalletPhone =
    payoutConfigured === false
      ? ''
      : maskWalletPhone(shop?.walletPhoneMasked || shop?.walletPhone || '');

  return (
    <div className="max-w-5xl mx-auto px-4 pt-5 md:pt-8 pb-28 md:pb-16 space-y-6">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('store')}
          className="btn-glass px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>กลับหน้าร้านหลัก</span>
        </button>

        <button
          type="button"
          onClick={handleCopyLink}
          className="btn-glass px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5" />
          <span>คัดลอกลิงก์ร้านนี้</span>
        </button>
      </div>

      {loading ? (
        <div className="glass-panel rounded-[28px] p-10 text-center text-xs text-zinc-400">
          กำลังโหลดหน้าร้านประจำเซิร์ฟเวอร์...
        </div>
      ) : errorMsg || !shop ? (
        <div className="glass-panel rounded-[28px] p-8 text-center space-y-4">
          <p className="text-sm text-zinc-300">{errorMsg || 'ไม่พบร้านค้าของเซิร์ฟเวอร์นี้'}</p>
          <button
            type="button"
            onClick={() => navigate('store')}
            className="btn-glow-white px-5 py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
          >
            กลับไปหน้าร้านหลัก
          </button>
        </div>
      ) : (
        <>
          <section
            className="glass-panel rounded-[28px] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5"
            style={{
              backgroundImage: `radial-gradient(480px circle at 85% 15%, ${shop.embedColor || '#e12d84'}22, transparent 70%)`
            }}
          >
            <div className="flex items-center gap-4 min-w-0">
              <img
                src={shop.iconUrl || BRAND_AVATAR_URL}
                alt={shop.guildName}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-2xl object-cover border border-white/20 shrink-0"
              />
              <div className="min-w-0 space-y-1">
                <h1 className="text-xl sm:text-3xl font-extrabold text-white truncate">{shop.guildName}</h1>
                <p className="text-xs text-zinc-300">
                  ร้านขายยศประจำเซิร์ฟเวอร์ ·{' '}
                  {maskedWalletPhone
                    ? `เบอร์รับเงินของเซิร์ฟเวอร์นี้ ${maskedWalletPhone} (ปิดบางส่วนไว้เสมอ) จ่ายผ่าน QR หรือซองอั่งเปาในหน้าจ่ายเงินเท่านั้น`
                    : 'เซิร์ฟเวอร์นี้ยังไม่ได้ตั้งเบอร์รับเงินของตัวเอง เลยยังไม่เปิดขายยศ'}
                </p>
              </div>
            </div>

            {!auth?.authenticated ? (
              <button
                type="button"
                onClick={() => openAuthModal('ล็อกอิน Discord ก่อนซื้อ ยศจะได้เข้าตัวคุณทันที')}
                className="px-5 py-2.5 rounded-full bg-[#5865F2] hover:bg-[#4752c4] text-white text-xs font-bold inline-flex items-center gap-2 shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>เข้าสู่ระบบ Discord เพื่อรับยศไว</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-500/15 border border-emerald-400/25 text-xs text-emerald-200 shrink-0">
                <ShieldCheck className="w-4 h-4" />
                <span>เชื่อมต่อบัญชี @{auth.user?.username} แล้ว</span>
              </div>
            )}
          </section>

          {payoutConfigured === false && (
            <section className="rounded-3xl border border-amber-400/35 bg-amber-500/12 p-5 space-y-3 text-xs text-amber-100 leading-relaxed">
              <h2 className="text-sm font-bold text-amber-50">จ่ายด้วยกระเป๋าได้เลย</h2>
              <p>เซิร์ฟนี้ยังไม่ได้ตั้งเบอร์รับเงิน สลิปกับซองอั่งเปาเลยยังปิดอยู่ แต่ซื้อยศด้วยยอดในกระเป๋าเซิร์ฟได้ เงินเว็บโอนเข้ากระเป๋าเซิร์ฟได้ในหน้าจ่ายเงิน</p>
              <div className="flex flex-wrap gap-2">
                <a href="/admin" className="btn-glow-white px-4 py-2 rounded-full text-xs font-extrabold cursor-pointer inline-flex items-center">
                  แอดมินเซิร์ฟไปตั้งเบอร์รับเงิน
                </a>
              </div>
              <p className="text-amber-200/80">เจ้าของเซิร์ฟตั้งเบอร์เมื่อไร สลิปกับซองอั่งเปาจะเปิดตาม</p>
            </section>
          )}

          {shop.roleShopItems.length === 0 ? (
            <div className="glass-panel rounded-[26px] p-10 text-center space-y-3">
              <Sparkles className="w-7 h-7 text-zinc-400 mx-auto" />
              <h2 className="text-sm font-bold text-white">เซิร์ฟเวอร์นี้ยังไม่ได้ตั้งรายการยศสำหรับขาย</h2>
              <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
                แอดมินเซิร์ฟเพิ่มรายการยศ ราคา และเบอร์รับเงินได้ที่หน้า{' '}
                <strong className="text-white">ตั้งค่าบอทเซิร์ฟ</strong> แล้วลิงก์นี้จะอัปเดตสินค้าให้อัตโนมัติ
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {shop.roleShopItems.map((item, idx) => (
                <article key={item.id || idx} className="glass-panel tactile-card rounded-[24px] p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="text-xs text-zinc-400">
                      ยศ Discord · มอบเข้าตัวละคร ·{' '}
                      {Number(item.durationDays || 0) > 0 ? `อายุ ${item.durationDays} วัน` : 'ถาวร'}
                    </div>
                    <h2 className="text-lg font-extrabold text-white">{item.title}</h2>
                    <p className="text-xs text-zinc-300 leading-relaxed">
                      {item.description || 'รับยศพิเศษประจำเซิร์ฟเวอร์ทันทีหลังยืนยันยอดจ่าย'}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-white/[0.08]">
                    <div className="text-2xl font-extrabold font-mono tabular-nums text-white">
                      ฿{Number(item.price).toLocaleString('th-TH')}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleBuyRole(item)}
                      className="btn-glow-white px-5 py-2 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      <span>ซื้อยศนี้</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          <section className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white">เช็กออเดอร์ยศในร้านนี้</h2>
                <p className="text-xs text-zinc-400">ดูว่าสลิปได้รับการอนุมัติและมอบยศเข้าตัวแล้วหรือยัง</p>
              </div>
              {recentRefs.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {recentRefs.slice(0, 3).map(r => (
                    <button
                      key={r.ref}
                      type="button"
                      onClick={() => {
                        setLookupRef(r.ref);
                        setLookupSecret(r.receiptSecret || '');
                        void handleLookupOrder(r.ref, r.receiptSecret || '');
                      }}
                      className="btn-glass px-3 py-1 rounded-full text-[11px] font-mono cursor-pointer"
                    >
                      {r.ref}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                value={lookupRef}
                onChange={e => setLookupRef(e.target.value.toUpperCase())}
                placeholder="เลขออเดอร์ เช่น MV-A1B2C3"
                className="glass-input sm:col-span-5 rounded-full px-4 py-2 text-xs font-mono uppercase"
              />
              <input
                type="text"
                value={lookupSecret}
                onChange={e => setLookupSecret(e.target.value)}
                placeholder="รหัสใบเสร็จ (ถ้ามี)"
                className="glass-input sm:col-span-4 rounded-full px-4 py-2 text-xs font-mono"
              />
              <button
                type="button"
                disabled={lookupLoading}
                onClick={() => void handleLookupOrder()}
                className="btn-glow-white sm:col-span-3 px-4 py-2 rounded-full text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{lookupLoading ? 'กำลังค้น…' : 'เช็กสถานะ'}</span>
              </button>
            </div>

            {lookedOrder && (
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-white">
                    {lookedOrder.ref} · {lookedOrder.title}
                  </div>
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                    {lookedOrder.status === 'delivered' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5 text-amber-300" />}
                    <span>
                      {lookedOrder.status === 'delivered'
                        ? 'มอบยศแล้ว'
                        : lookedOrder.status === 'pending_review'
                          ? 'รอแอดมินตรวจสลิป'
                          : lookedOrder.status === 'paid'
                            ? 'จ่ายแล้ว'
                            : lookedOrder.status === 'cancelled'
                              ? 'ยกเลิกแล้ว'
                              : 'รอจ่ายเงิน'}
                    </span>
                  </span>
                </div>
                {lookedOrder.isTest && (
                  <p className="text-amber-200 bg-amber-500/10 border border-amber-400/25 rounded-xl px-3 py-2">
                    ออเดอร์จำลอง ไม่นับเป็นยอดขายจริง ไม่โอนเงินจริง และไม่มอบของจริง
                  </p>
                )}
                {lookedOrder.planInfo && (
                  <p className="text-sky-200 bg-sky-500/10 border border-sky-400/25 rounded-xl px-3 py-2">
                    {lookedOrder.planInfo.memberLabelTh}
                    {lookedOrder.planInfo.stateLabelTh ? ` · ${lookedOrder.planInfo.stateLabelTh}` : ''}
                    {lookedOrder.planInfo.expiresAt
                      ? ` · หมดอายุ ${new Date(lookedOrder.planInfo.expiresAt).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' })}${lookedOrder.planInfo.daysLeft ? ` (เหลือ ${lookedOrder.planInfo.daysLeft} วัน)` : ''}`
                      : ''}
                  </p>
                )}
                <EntitlementCard entitlement={lookedOrder.entitlement} orderRef={lookedOrder.ref} compact />
                {!lookedOrder.isTest && paymentDeadlineTextTh(lookedOrder) && (
                  <p role="status" className="rounded-xl border border-amber-400/30 bg-amber-500/12 px-3 py-2 text-[11px] font-semibold leading-relaxed text-amber-100">
                    {paymentDeadlineTextTh(lookedOrder)}
                  </p>
                )}
                {isPayableOrder(lookedOrder) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setResumeOrder(lookedOrder);
                        setCheckoutItems([]);
                        setCheckoutOpen(true);
                      }}
                      className="btn-glow-white min-h-[40px] px-5 py-2 rounded-full text-xs font-extrabold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                    >
                      จ่ายต่อใบนี้ ฿{formatBaht(orderDueAmount(lookedOrder))}
                    </button>
                    <span className="text-[11px] text-zinc-400">ใบเดิมเลขเดิม ไม่ต้องซื้อยศใหม่</span>
                  </div>
                )}
                {lookedOrder.status === 'pending_review' && (
                  <p className="text-[11px] text-amber-200">ส่งสลิปแล้ว รอแอดมินตรวจยอด ไม่ต้องจ่ายซ้ำ</p>
                )}
                {lookedOrder.deliveredItem && (
                  <p className="text-emerald-200 bg-emerald-500/10 border border-emerald-400/25 rounded-xl px-3 py-2">
                    {lookedOrder.deliveredItem}
                  </p>
                )}
              </div>
            )}
          </section>

          {checkoutOpen && (
            <Suspense fallback={null}>
          <CheckoutModal
            open={checkoutOpen}
            items={checkoutItems}
            couponCode=""
            guildShopId={shop.guildId}
            guildWalletPhone={maskedWalletPhone}
            guildPayoutConfigured={payoutConfigured}
            existingOrder={resumeOrder}
            existingOrderSecret={lookupSecret}
            onClose={() => {
              setCheckoutOpen(false);
              setResumeOrder(null);
              if (lookedOrder?.ref) void handleLookupOrder(lookedOrder.ref, lookupSecret);
            }}
          />
            </Suspense>
          )}
        </>
      )}
    </div>
  );
}
