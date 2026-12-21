import { useEffect, useRef, useState } from 'react';
import {
  X,
  QrCode,
  Gift,
  Wallet,
  CheckCircle2,
  Copy,
  Loader2,
  Upload,
  Tag,
  Download,
  Clock
} from 'lucide-react';
import { formatPhoneDisplay, useApp } from '../context/AppContext';
import type { CartItem, LoyaltyProfile, WebOrder } from '../types';
import { scanSlipQrFile } from '../utils/slipQrScanner';
import { downloadReceiptImage } from '../utils/receiptCanvas';
import { saveRecentOrderRef } from '../utils/recentOrders';
import { uploadImageFile } from '../utils/imageUpload';
import { computeBundleSummary } from '../utils/bundleRules';
import { formatBaht } from '../utils/money';
import { isCloudSessionMatchingDiscord } from '../utils/cloudBinding';
import { createCouponRequestGuard, normalizeCouponCode } from '../utils/couponSmart';

// ซิงก์ใบเสร็จขึ้นคลาวด์เฉพาะคนที่เชื่อมคลาวด์ไว้ โหลด Firebase ตอนนั้นเท่านั้น
function syncOrderToCloudIfBound(
  order: { ref: string; title?: string; category?: string; price?: number; status?: string; receiptSecret?: string },
  discordId: string
) {
  if (!order.receiptSecret || !isCloudSessionMatchingDiscord(discordId)) return;
  void import('../lib/firebase')
    .then(async cloud => {
      const fbUser = await cloud.getCurrentCloudUser();
      if (!fbUser?.uid || !fbUser.emailVerified) return;
      await cloud.syncSavedOrderToCloud(fbUser.uid, {
        orderRef: order.ref,
        title: order.title || 'คำสั่งซื้อ',
        category: (order.category || 'stock') as 'vip' | 'digital' | 'service' | 'decos' | 'stock',
        price: Number(order.price || 0),
        status: (order.status || 'pending_payment') as 'pending_payment' | 'pending_review' | 'paid' | 'delivered' | 'cancelled',
        receiptSecret: order.receiptSecret || '',
        discordUserId: discordId
      });
    })
    .catch(() => {});
}

interface CheckoutModalProps {
  open: boolean;
  items: CartItem[];
  couponCode: string;
  guildShopId?: string;
  guildWalletPhone?: string;
  guildPayoutConfigured?: boolean;
  onClose: () => void;
  onSuccessClearCart?: () => void;
}

type PayTab = 'voucher' | 'promptpay' | 'wallet';

const CHECKOUT_DRAFT_KEY = 'meovv_checkout_draft_v1';

interface CheckoutDraft {
  contact?: string;
  note?: string;
  manualDiscordId?: string;
  decosRecipientId?: string;
  giftDiscordId?: string;
  giftMessage?: string;
  serviceInviteUrl?: string;
  serviceThemeColor?: string;
}

function loadCheckoutDraft(): CheckoutDraft {
  try {
    const raw = localStorage.getItem(CHECKOUT_DRAFT_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? (parsed as CheckoutDraft) : {};
  } catch {
    return {};
  }
}

export function CheckoutModal({
  open,
  items,
  couponCode,
  guildShopId,
  guildWalletPhone,
  guildPayoutConfigured,
  onClose,
  onSuccessClearCart
}: CheckoutModalProps) {
  const {
    auth,
    walletBalance,
    walletPhone: storeWalletPhone,
    refreshWallet,
    openAuthModal,
    savedCoupons,
    showToast
  } = useApp();

  // ออเดอร์ร้านยศโชว์เฉพาะเบอร์ของเซิร์ฟนั้น (แบบปิดบางส่วน) ไม่มีเบอร์ก็โชว์ว่าไม่มี
  // ห้ามหยิบเบอร์ร้านหลักมาโชว์แทนเด็ดขาด ลูกค้าจะโอนเข้าผิดบัญชี
  const activePhone = guildShopId ? (guildWalletPhone || '') : storeWalletPhone;
  const guildPayoutMissing = Boolean(guildShopId) && guildPayoutConfigured === false;

  const [contact, setContact] = useState('');
  const [note, setNote] = useState('');
  const [manualDiscordId, setManualDiscordId] = useState('');
  const [decosRecipientId, setDecosRecipientId] = useState('');
  const [isGift, setIsGift] = useState(false);
  const [giftDiscordId, setGiftDiscordId] = useState('');
  const [giftMessage, setGiftMessage] = useState('');
  const [paymentPlan, setPaymentPlan] = useState<'full' | 'deposit_50'>('full');
  const [referralInput, setReferralInput] = useState('');
  const [serviceInviteUrl, setServiceInviteUrl] = useState('');
  const [serviceThemeColor, setServiceThemeColor] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const couponGuardRef = useRef(createCouponRequestGuard());
  // คีย์กันสร้างออเดอร์ซ้ำต่อการกดสั่งซื้อหนึ่งครั้ง เน็ตหลุดกดใหม่ใช้คีย์เดิม เซิร์ฟเวอร์คืนใบเดิมแทนสร้างซ้ำ
  const orderKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const [loyalty, setLoyalty] = useState<LoyaltyProfile | null>(null);

  const [order, setOrder] = useState<WebOrder | null>(null);
  const [creating, setCreating] = useState(false);
  const [payTab, setPayTab] = useState<PayTab>('voucher');
  const [voucherUrl, setVoucherUrl] = useState('');
  const [slipRawQr, setSlipRawQr] = useState('');
  const [slipPreview, setSlipPreview] = useState('');
  const [slipProofUrl, setSlipProofUrl] = useState('');
  const [slipNoQrFallback, setSlipNoQrFallback] = useState(false);
  const [scanningSlip, setScanningSlip] = useState(false);
  const [promptPayQr, setPromptPayQr] = useState('');
  // สถานะ QR ต้องจบเสมอ: โหลดอยู่ / พร้อมสแกน / ร้านยังไม่ตั้งเบอร์ / โหลดไม่สำเร็จ
  // ห้ามค้างที่ "กำลังสร้าง QR" เมื่อเซิร์ฟเวอร์ตอบแล้วว่ายังไม่ตั้งเบอร์รับเงิน
  const [promptPayState, setPromptPayState] = useState<'idle' | 'loading' | 'ready' | 'unconfigured' | 'error'>('idle');
  const [promptPayMessage, setPromptPayMessage] = useState('');
  const [paying, setPaying] = useState(false);
  const [deliveredMsg, setDeliveredMsg] = useState('');

  const hasDecosItem = items.some(i => i.source === 'decos');
  const hasServiceItem = items.some(i => i.category === 'service');

  const subtotalPreview = items.reduce((s, i) => s + i.price * i.qty, 0);
  const expandedPrices = items.flatMap(i => Array.from({ length: Math.max(1, i.qty) }, () => i.price));
  const bundleSummaryPreview = computeBundleSummary(expandedPrices);
  const bundleDiscountPreview =
    !guildShopId && !appliedCoupon && bundleSummaryPreview.discountAmount > 0 && subtotalPreview > 1
      ? bundleSummaryPreview.discountAmount
      : 0;
  const loyaltyDiscountPreview =
    !guildShopId && !appliedCoupon && loyalty && loyalty.discountPercent > 0 && subtotalPreview > 0
      ? Math.min(
          subtotalPreview > 1 ? Math.round((subtotalPreview - 1) * 100) / 100 : subtotalPreview,
          Math.round(((subtotalPreview * loyalty.discountPercent) / 100) * 100) / 100
        )
      : 0;
  const usingBundlePreview = !appliedCoupon && bundleDiscountPreview > 0 && bundleDiscountPreview >= loyaltyDiscountPreview;
  const autoDiscountPreview = usingBundlePreview ? bundleDiscountPreview : loyaltyDiscountPreview;
  const discountPreview = appliedCoupon
    ? Math.min(
        subtotalPreview > 1 ? Math.round((subtotalPreview - 1) * 100) / 100 : subtotalPreview,
        Math.max(0, appliedCoupon.discountAmount)
      )
    : autoDiscountPreview;
  const netPreview = Math.max(0, Math.round((subtotalPreview - discountPreview) * 100) / 100);

  // ยอดตะกร้าเปลี่ยน ส่วนลดคูปองต้องคำนวณใหม่ตามยอดจริง ไม่ค้างยอดลดเก่า
  const appliedCouponCode = appliedCoupon?.code || '';
  useEffect(() => {
    if (!open || !appliedCouponCode || subtotalPreview <= 0) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch('/api/store/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: appliedCouponCode, price: subtotalPreview, guildId: guildShopId || '' })
      })
        .then(r => r.json())
        .then(d => {
          if (cancelled) return;
          if (d?.ok) {
            setAppliedCoupon(prev => (prev?.code === appliedCouponCode
              ? { code: appliedCouponCode, discountAmount: Number(d.discountAmount || 0) }
              : prev));
          } else {
            setAppliedCoupon(prev => (prev?.code === appliedCouponCode ? null : prev));
          }
        })
        .catch(() => {});
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [open, appliedCouponCode, subtotalPreview, guildShopId]);

  useEffect(() => {
    if (open) {
      setOrder(null);
      setPayTab('voucher');
      setVoucherUrl('');
      setSlipRawQr('');
      setSlipPreview('');
      setSlipProofUrl('');
      setSlipNoQrFallback(false);
      setPromptPayQr('');
      setPromptPayState('idle');
      setPromptPayMessage('');
      setDeliveredMsg('');
      const draft = loadCheckoutDraft();
      setNote(draft.note || '');
      setManualDiscordId(draft.manualDiscordId || '');
      setDecosRecipientId(draft.decosRecipientId || auth?.user?.id || '');
      setIsGift(false);
      setGiftDiscordId(draft.giftDiscordId || '');
      setGiftMessage(draft.giftMessage || '');
      setPaymentPlan('full');
      try {
        setReferralInput(localStorage.getItem('meovv_ref_code') || '');
      } catch {
        setReferralInput('');
      }
      setServiceInviteUrl(draft.serviceInviteUrl || '');
      setServiceThemeColor(draft.serviceThemeColor || '');
      setContact(draft.contact || (auth?.user?.username ? `@${auth.user.username}` : ''));
      const cleanCoupon = normalizeCouponCode(couponCode || '');
      setCouponInput(cleanCoupon);
      setAppliedCoupon(null);
      const initialCouponToken = couponGuardRef.current.begin();
      if (cleanCoupon && subtotalPreview > 0) {
        fetch('/api/store/coupons/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: cleanCoupon, price: subtotalPreview, guildId: guildShopId || '' })
        })
          .then(r => r.json())
          .then(d => {
            if (!couponGuardRef.current.isCurrent(initialCouponToken)) return;
            if (d?.ok) {
              setAppliedCoupon({ code: d.code || cleanCoupon, discountAmount: Number(d.discountAmount || 0) });
            }
          })
          .catch(() => {});
      }
      if (!guildShopId && auth?.authenticated) {
        void refreshWallet();
        fetch('/api/store/loyalty', { credentials: 'include' })
          .then(r => r.json())
          .then(d => {
            if (d?.ok) setLoyalty(d as LoyaltyProfile);
          })
          .catch(() => setLoyalty(null));
      } else {
        setLoyalty(null);
      }
    }
  }, [open, auth?.authenticated, auth?.user?.username, auth?.user?.id, couponCode, subtotalPreview, guildShopId, refreshWallet]);

  useEffect(() => {
    if (!open || order) return;
    try {
      localStorage.setItem(
        CHECKOUT_DRAFT_KEY,
        JSON.stringify({
          contact,
          note,
          manualDiscordId,
          decosRecipientId,
          giftDiscordId,
          giftMessage,
          serviceInviteUrl,
          serviceThemeColor
        } satisfies CheckoutDraft)
      );
    } catch {}
  }, [open, order, contact, note, manualDiscordId, decosRecipientId, giftDiscordId, giftMessage, serviceInviteUrl, serviceThemeColor]);

  useEffect(() => {
    if (!open || !order?.ref) return;
    if (order.status === 'delivered' || order.status === 'cancelled') return;
    const secretParam = order.receiptSecret ? `?secret=${encodeURIComponent(order.receiptSecret)}` : '';
    const es = new EventSource(`/api/store/orders/${encodeURIComponent(order.ref)}/stream${secretParam}`, {
      withCredentials: true
    });
    const onOrderUpdate = (ev: MessageEvent) => {
      try {
        const nextOrder = JSON.parse(ev.data) as WebOrder;
        setOrder(prev => {
          const prevStatus = prev?.status;
          if (nextOrder.deliveredItem) setDeliveredMsg(nextOrder.deliveredItem);
          if (prevStatus && prevStatus !== nextOrder.status && (nextOrder.status === 'delivered' || nextOrder.status === 'paid')) {
            showToast(`ออเดอร์ ${nextOrder.ref} อัปเดตสถานะเป็นสำเร็จแล้ว!`, 'success');
            syncOrderToCloudIfBound(nextOrder, nextOrder.discordUserId || auth?.user?.id || '');
          }
          return prev ? { ...prev, ...nextOrder } : nextOrder;
        });
      } catch {}
    };
    es.addEventListener('order:update', onOrderUpdate as EventListener);
    return () => {
      es.removeEventListener('order:update', onOrderUpdate as EventListener);
      es.close();
    };
  }, [open, order?.ref, order?.receiptSecret, order?.status, auth?.user?.id, showToast]);

  if (!open) return null;

  const applyCouponCode = async (overrideCode?: string) => {
    const code = normalizeCouponCode(overrideCode ?? couponInput);
    const token = couponGuardRef.current.begin();
    if (!code) {
      setAppliedCoupon(null);
      return;
    }
    setCouponInput(code);
    setCheckingCoupon(true);
    try {
      const res = await fetch('/api/store/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, price: subtotalPreview, guildId: guildShopId || '' })
      });
      const data = await res.json();
      if (!couponGuardRef.current.isCurrent(token)) return;
      if (!res.ok || !data.ok) {
        setAppliedCoupon(null);
        showToast(data?.error || 'โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุ', 'warn');
      } else {
        setAppliedCoupon({ code: data.code || code, discountAmount: Number(data.discountAmount || 0) });
        showToast(`ใช้โค้ด ${data.code || code} ลด ฿${data.discountAmount}`, 'success');
      }
    } catch {
      if (couponGuardRef.current.isCurrent(token)) {
        showToast('ตรวจสอบโค้ดส่วนลดไม่สำเร็จ', 'error');
      }
    } finally {
      if (couponGuardRef.current.isCurrent(token)) setCheckingCoupon(false);
    }
  };

  const createOrder = async () => {
    if (!items.length) return;
    if (guildPayoutMissing) {
      showToast('เซิร์ฟเวอร์นี้ยังไม่ได้ตั้งเบอร์รับเงินของตัวเอง จึงยังสร้างออเดอร์ร้านยศไม่ได้ แอดมินเซิร์ฟตั้งเบอร์ก่อนแล้วค่อยเปิดขาย', 'warn');
      return;
    }
    if (!contact.trim()) {
      showToast('กรุณาระบุชื่อ Discord หรือช่องทางติดต่อก่อนสร้างออเดอร์', 'warn');
      return;
    }
    const cleanExtraId = manualDiscordId.replace(/\s+/g, '').trim();
    if (cleanExtraId && !/^\d{15,22}$/.test(cleanExtraId)) {
      showToast('รหัสบัญชี Discord ต้องเป็นตัวเลข 15–22 หลัก', 'warn');
      return;
    }
    if (!guildShopId && isGift) {
      const cleanGift = giftDiscordId.replace(/\s+/g, '').trim();
      if (!/^\d{15,22}$/.test(cleanGift)) {
        showToast('กรอกรหัสบัญชี Discord ของผู้รับของขวัญ (ตัวเลข 15–22 หลัก)', 'warn');
        return;
      }
    }
    const extraNotes = [
      hasDecosItem && decosRecipientId.trim() ? `ID ผู้รับกรอบ: ${decosRecipientId.trim()}` : '',
      hasServiceItem && serviceInviteUrl.trim() ? `ลิงก์เซิร์ฟ/Discord: ${serviceInviteUrl.trim()}` : '',
      hasServiceItem && serviceThemeColor.trim() ? `โทนสีงาน: ${serviceThemeColor.trim()}` : '',
      note.trim()
    ]
      .filter(Boolean)
      .join(' | ');

    setCreating(true);
    const orderFingerprint = JSON.stringify([guildShopId || '', items.map(i => [i.productId, i.qty]), appliedCoupon?.code || '', contact.trim()]);
    if (!orderKeyRef.current || orderKeyRef.current.fingerprint !== orderFingerprint) {
      const rand = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
      orderKeyRef.current = { fingerprint: orderFingerprint, key: `web-${rand}` };
    }
    const idempotencyKey = orderKeyRef.current.key;
    try {
      const effectiveCoupon = appliedCoupon?.code || '';
      const effectiveDiscordId = auth?.user?.id || cleanExtraId || '';
      let res: Response;
      if (guildShopId) {
        const first = items[0];
        res = await fetch(`/api/public/guild-shop/${encodeURIComponent(guildShopId)}/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
          credentials: 'include',
          body: JSON.stringify({
            roleId: first.productId,
            couponCode: effectiveCoupon,
            contact: contact.trim(),
            discordUserId: effectiveDiscordId,
            note: extraNotes
          })
        });
      } else {
        const flatItems = items.flatMap(i =>
          Array.from({ length: i.qty }, () => ({
            productId: i.productId,
            source: i.source === 'decos' ? 'decos' : 'stock',
            decosName: i.source === 'decos' ? i.title : undefined,
            decosPrice: i.source === 'decos' ? i.price : undefined,
            title: i.title,
            category: i.category,
            price: i.price
          }))
        );
        res = await fetch('/api/store/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
          credentials: 'include',
          body: JSON.stringify({
            items: flatItems,
            couponCode: effectiveCoupon,
            contact: contact.trim(),
            discordUserId: effectiveDiscordId,
            giftDiscordId: isGift ? giftDiscordId.replace(/\s+/g, '').trim() : '',
            giftMessage: isGift ? giftMessage.trim() : '',
            referralCode: referralInput.trim().toUpperCase(),
            paymentPlan: hasServiceItem ? paymentPlan : 'full',
            note: extraNotes
          })
        });
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'สร้างคำสั่งซื้อไม่สำเร็จ', 'error');
        return;
      }
      orderKeyRef.current = null;
      setOrder(data.order);
      try {
        localStorage.removeItem(CHECKOUT_DRAFT_KEY);
      } catch {}
      saveRecentOrderRef({
        ref: data.order.ref,
        receiptSecret: data.order.receiptSecret || '',
        title: data.order.title || 'คำสั่งซื้อ',
        price: Number(data.order.price || 0),
        createdAt: data.order.createdAt || new Date().toISOString()
      });
      syncOrderToCloudIfBound(data.order, effectiveDiscordId);
      onSuccessClearCart?.();
      showToast(`สร้างออเดอร์ ${data.order.ref} เรียบร้อย`, 'success');
    } catch {
      showToast('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'error');
    } finally {
      setCreating(false);
    }
  };

  const loadPromptPay = async (ref: string, secret?: string) => {
    setPromptPayState('loading');
    setPromptPayMessage('');
    try {
      const qs = secret ? `?secret=${encodeURIComponent(secret)}` : '';
      const res = await fetch(`/api/store/orders/${encodeURIComponent(ref)}/promptpay${qs}`, {
        credentials: 'include'
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.qrDataUrl) {
        setPromptPayQr(data.qrDataUrl);
        setPromptPayState('ready');
      } else if (data?.configured === false || data?.code === 'PAYOUT_NOT_CONFIGURED') {
        // เซิร์ฟเวอร์ตอบทันทีว่ายังไม่ตั้งเบอร์ หยุดตัวหมุนแล้วบอกทางเลือกแทน
        setPromptPayQr('');
        setPromptPayState('unconfigured');
        setPromptPayMessage(data?.error || 'ร้านนี้ยังไม่ได้ตั้งเบอร์รับเงิน จึงยังจ่ายผ่านพร้อมเพย์ไม่ได้');
      } else {
        setPromptPayState('error');
        setPromptPayMessage(data?.error || 'สร้างคิวอาร์ไม่สำเร็จ ลองกดโหลดใหม่อีกครั้ง');
      }
    } catch {
      setPromptPayState('error');
      setPromptPayMessage('โหลดคิวอาร์ PromptPay ไม่สำเร็จ เช็กอินเทอร์เน็ตแล้วลองใหม่');
    }
  };

  const submitVoucher = async () => {
    if (!order || !voucherUrl.trim()) return;
    setPaying(true);
    try {
      const res = await fetch(`/api/store/orders/${encodeURIComponent(order.ref)}/pay-voucher`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(order.receiptSecret ? { 'x-order-secret': order.receiptSecret } : {}) },
        body: JSON.stringify({ voucherUrl: voucherUrl.trim() })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'ตรวจสอบซองไม่ผ่าน', 'error');
        return;
      }
      setOrder(prev => (prev ? { ...prev, ...data.order } : data.order));
      if (data.order?.deliveredItem) setDeliveredMsg(data.order.deliveredItem);
      await refreshWallet();
      showToast(`รับยอดเรียบร้อย (฿${data.amountReceived})`, 'success');
    } catch {
      showToast('ตรวจสอบซองไม่สำเร็จ', 'error');
    } finally {
      setPaying(false);
    }
  };

  const submitSlipQr = async (overrideQr?: string, overrideSlipUrl?: string, manualFallback = false) => {
    const raw = (overrideQr ?? slipRawQr).trim();
    const slipUrl = (overrideSlipUrl ?? slipProofUrl).trim();
    if (!order || (!raw && !(manualFallback && slipUrl))) return;
    setPaying(true);
    try {
      const res = await fetch(`/api/store/orders/${encodeURIComponent(order.ref)}/pay-slip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(order.receiptSecret ? { 'x-order-secret': order.receiptSecret } : {}) },
        body: JSON.stringify({ rawQr: raw, slipImageUrl: slipUrl, manualFallback })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'ตรวจสอบสลิปไม่สำเร็จ', 'error');
        return;
      }
      setOrder(prev => (prev ? { ...prev, ...data.order } : data.order));
      if (data.order?.deliveredItem) setDeliveredMsg(data.order.deliveredItem);
      await refreshWallet();
      if (data.pendingReview) {
        showToast('รับสลิปเรียบร้อย รอแอดมินตรวจสอบยอดก่อนส่งมอบ', 'info');
      } else {
        showToast(`ยืนยันสลิป ${data.bankName || ''} สำเร็จ`, 'success');
      }
    } catch {
      showToast('ส่งข้อมูลสลิปไม่สำเร็จ', 'error');
    } finally {
      setPaying(false);
    }
  };

  const handleSlipFileChange = async (file: File | null) => {
    if (!file) return;
    setScanningSlip(true);
    setSlipNoQrFallback(false);
    try {
      const reader = new FileReader();
      reader.onload = () => setSlipPreview(String(reader.result || ''));
      reader.readAsDataURL(file);

      const [qrPayload, uploaded] = await Promise.all([
        scanSlipQrFile(file),
        uploadImageFile(file, 'slip').catch(() => ({ ok: false, url: '' }))
      ]);
      const uploadedUrl = uploaded?.ok && uploaded.url ? uploaded.url : '';
      if (uploadedUrl) setSlipProofUrl(uploadedUrl);

      if (!qrPayload) {
        if (uploadedUrl) {
          setSlipNoQrFallback(true);
          showToast('ไม่พบ QR บนรูปสลิป แต่บันทึกรูปไว้แล้ว กดปุ่มส่งให้แอดมินตรวจได้เลย', 'info');
        } else {
          showToast('ไม่พบคิวอาร์โค้ดบนรูปสลิป ลองเลือกรูปที่ชัดเจนขึ้น', 'warn');
        }
        return;
      }
      setSlipRawQr(qrPayload);
      showToast('อ่าน QR จากสลิปแล้ว กำลังส่งตรวจสอบ...', 'success');
      await submitSlipQr(qrPayload, uploadedUrl, false);
    } catch {
      showToast('อ่านรูปสลิปไม่สำเร็จ', 'error');
    } finally {
      setScanningSlip(false);
    }
  };

  const submitWalletPay = async () => {
    if (!order) return;
    if (!auth?.authenticated) {
      openAuthModal('เข้าสู่ระบบด้วย Discord เพื่อหักยอดกระเป๋า');
      return;
    }
    setPaying(true);
    try {
      const res = await fetch(`/api/store/orders/${encodeURIComponent(order.ref)}/pay-wallet`, {
        method: 'POST',
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'หักยอดกระเป๋าไม่สำเร็จ', 'error');
        return;
      }
      setOrder(prev => (prev ? { ...prev, ...data.order } : data.order));
      if (data.order?.deliveredItem) setDeliveredMsg(data.order.deliveredItem);
      await refreshWallet();
      showToast('ชำระด้วยยอดกระเป๋าสำเร็จ', 'success');
    } catch {
      showToast('ชำระด้วยยอดกระเป๋าไม่สำเร็จ', 'error');
    } finally {
      setPaying(false);
    }
  };

  const submitWalletBalancePay = async () => {
    if (!order) return;
    if (!auth?.authenticated) {
      openAuthModal('เข้าสู่ระบบด้วย Discord เพื่อชำระงวดสุดท้าย');
      return;
    }
    setPaying(true);
    try {
      const res = await fetch(`/api/store/orders/${encodeURIComponent(order.ref)}/pay-balance`, {
        method: 'POST',
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'ชำระงวดสุดท้ายไม่สำเร็จ', 'error');
        return;
      }
      setOrder(prev => (prev ? { ...prev, ...data.order } : data.order));
      if (data.order?.deliveredItem) setDeliveredMsg(data.order.deliveredItem);
      await refreshWallet();
      showToast('ชำระงวดสุดท้ายครบถ้วนแล้ว!', 'success');
    } catch {
      showToast('ชำระงวดสุดท้ายไม่สำเร็จ', 'error');
    } finally {
      setPaying(false);
    }
  };

  const copyText = async (txt: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      showToast(msg, 'success');
    } catch {}
  };

  const depositInitialPreview = Math.max(1, Math.round((netPreview * 0.5) * 100) / 100);
  const dueAmount = order ? Math.max(0, Number(order.price - (order.paidAmount || 0))) : netPreview;
  const orderExpiresAt = order
    ? (order as unknown as { expiresAt?: string }).expiresAt || ''
    : '';
  const orderDurations = (order?.items || [])
    .map(item => item.durationDays)
    .filter((d): d is number => Boolean(d && d > 0));
  const isPartialDeposit = Boolean(
    order &&
    order.paymentPlan === 'deposit_50' &&
    order.depositPaid &&
    order.status === 'paid' &&
    Number(order.price - (order.paidAmount || 0)) > 0
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md overflow-y-auto"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel-elevated w-full max-w-lg rounded-3xl p-6 space-y-5 my-auto">
        <div className="checkout-sticky-head">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-white">
              {order ? `ออเดอร์ ${order.ref}` : 'สรุปรายการสั่งซื้อ'}
            </h2>
            <p className="text-xs text-zinc-400">
              {order
                ? (activePhone
                  ? `บัญชีรับชำระ ${formatPhoneDisplay(activePhone)} (ปิดบางส่วนไว้)`
                  : 'ร้านนี้ยังไม่ได้ตั้งเบอร์รับเงิน')
                : 'ตรวจรายการก่อน แล้วค่อยเลือกวิธีจ่ายในขั้นถัดไป'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างชำระเงิน"
            className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
          <span className="min-w-0 truncate text-zinc-300">
            {order
              ? order.title
              : items.map(i => `${i.title} × ${i.qty}`).join(' · ') || 'ไม่มีสินค้า'}
          </span>
          <span className="shrink-0 font-mono tabular-nums font-extrabold text-white">
            {order && dueAmount <= 0 ? 'จ่ายครบแล้ว' : `ยอดที่ต้องจ่าย ฿${formatBaht(dueAmount)}`}
          </span>
        </div>
        {(orderDurations.length > 0 || orderExpiresAt) && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {orderDurations.map((d, i) => (
              <span key={i} className="rounded-full bg-white/[0.06] border border-white/12 px-2 py-0.5 text-[10px] font-semibold text-zinc-200">
                แพ็กใช้งาน {d} วัน
              </span>
            ))}
            {orderExpiresAt && (
              <span className="rounded-full bg-amber-500/12 border border-amber-400/30 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                หมดอายุ {new Date(orderExpiresAt).toLocaleDateString('th-TH', { dateStyle: 'medium' })}
              </span>
            )}
          </div>
        )}
        </div>

        {!order ? (
          <div className="space-y-4">
            <div className="rounded-2xl bg-white/[0.04] border border-white/10 divide-y divide-white/[0.07]">
              {items.map(i => (
                <div key={i.productId} className="flex justify-between items-center px-4 py-3 text-xs">
                  <span className="text-zinc-200">
                    {i.title} × {i.qty}
                  </span>
                  <span className="font-mono tabular-nums text-white font-bold">
                    ฿{formatBaht(i.price * i.qty)}
                  </span>
                </div>
              ))}
              {discountPreview > 0 && (
                <div className="flex justify-between items-center px-4 py-2.5 text-xs text-emerald-300">
                  <span>
                    {appliedCoupon
                      ? `ส่วนลดคูปอง (${appliedCoupon.code})`
                      : usingBundlePreview
                        ? `ส่วนลดจัดเซ็ตอัตโนมัติ (-${bundleSummaryPreview.discountPercent}%)`
                        : `ส่วนลดอัตโนมัติระดับ ${loyalty?.label} (-${loyalty?.discountPercent}%)`}
                  </span>
                  <span className="font-mono tabular-nums font-bold">
                    -฿{formatBaht(discountPreview)}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center px-4 py-3 text-sm font-extrabold text-white">
                <span>ยอดสุทธิ</span>
                <span className="font-mono tabular-nums">฿{formatBaht(netPreview)}</span>
              </div>
            </div>

            {/* Coupon code input inside Checkout Modal */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Tag className="w-3.5 h-3.5 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={couponInput}
                    onChange={e => setCouponInput(e.target.value)}
                    placeholder="กรอกโค้ดส่วนลด (ถ้ามี)"
                    aria-label="โค้ดส่วนลด"
                    className="glass-input w-full rounded-full pl-9 pr-3 py-2 text-xs font-mono uppercase"
                  />
                </div>
                <button
                  type="button"
                  disabled={checkingCoupon}
                  onClick={() => applyCouponCode()}
                  className="btn-glass px-4 py-2 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {checkingCoupon ? 'กำลังตรวจ...' : 'ใช้โค้ด'}
                </button>
                {appliedCoupon && (
                  <button
                    type="button"
                    onClick={() => { couponGuardRef.current.invalidate(); setCheckingCoupon(false); setAppliedCoupon(null); setCouponInput(''); }}
                    className="btn-glass px-4 py-2 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap text-rose-200"
                  >
                    ถอดคูปอง
                  </button>
                )}
              </div>
              {!guildShopId && savedCoupons.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-zinc-400">โค้ดที่เก็บไว้:</span>
                  {savedCoupons.slice(0, 5).map(c => {
                    const unusable = c.valid === false || (c.status && c.status !== 'active');
                    return (
                      <button
                        key={c.code}
                        type="button"
                        disabled={Boolean(unusable)}
                        title={
                          unusable
                            ? c.statusReason || 'ใช้งานไม่ได้'
                            : c.minSpend
                              ? `ขั้นต่ำ ฿${c.minSpend}${c.maxDiscount ? ` · ลดสูงสุด ฿${c.maxDiscount}` : ''}`
                              : c.label
                        }
                        onClick={() => applyCouponCode(c.code)}
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold ${
                          unusable
                            ? 'bg-white/[0.03] border border-white/10 text-zinc-500 line-through cursor-not-allowed'
                            : appliedCoupon?.code === c.code
                              ? 'bg-emerald-400 text-zinc-950 cursor-pointer'
                              : 'bg-white/[0.06] border border-white/15 text-emerald-200 hover:bg-white/[0.12] cursor-pointer'
                        }`}
                      >
                        {c.code}
                        {unusable && c.statusReason ? ` (${c.statusReason})` : ''}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {!guildShopId && hasServiceItem && netPreview >= 20 && (
              <div className="space-y-2 rounded-2xl bg-white/[0.03] border border-white/10 p-3.5">
                <div className="text-xs font-bold text-white">รูปแบบการชำระเงินค่าบริการ</div>
                <div className="tactile-group w-full grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-active={paymentPlan === 'full'}
                    onClick={() => setPaymentPlan('full')}
                    className="tactile-btn py-2 px-3 text-xs font-bold"
                  >
                    จ่ายเต็ม 100% (฿{formatBaht(netPreview)})
                  </button>
                  <button
                    type="button"
                    data-active={paymentPlan === 'deposit_50'}
                    onClick={() => setPaymentPlan('deposit_50')}
                    className="tactile-btn py-2 px-3 text-xs font-bold"
                  >
                    มัดจำ 50% (฿{formatBaht(depositInitialPreview)})
                  </button>
                </div>
                <p className="text-[11px] text-zinc-400">
                  {paymentPlan === 'deposit_50'
                    ? `ชำระมัดจำวันนี้ ฿${depositInitialPreview.toLocaleString('th-TH')} แล้วจ่ายอีก ฿${Math.max(0, Math.round((netPreview - depositInitialPreview) * 100) / 100).toLocaleString('th-TH')} เมื่อทีมงานส่งมอบงาน`
                    : 'ชำระเต็มจำนวนครั้งเดียว เริ่มดำเนินงานและส่งมอบได้ทันที'}
                </p>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-zinc-300 mb-1.5">ช่องทางติดต่อ / ชื่อ Discord</label>
                <input
                  type="text"
                  value={contact}
                  onChange={e => setContact(e.target.value)}
                  placeholder="เช่น @username หรือเบอร์ติดต่อ"
                  className="glass-input w-full rounded-2xl px-4 py-2.5 text-xs"
                />
              </div>

              {!guildShopId && (
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-3.5 space-y-2.5">
                  <label className="flex items-center justify-between gap-2 text-xs font-semibold text-white cursor-pointer">
                    <span>ส่งเป็นของขวัญให้เพื่อน (Gift to Friend)</span>
                    <input
                      type="checkbox"
                      checked={isGift}
                      onChange={e => setIsGift(e.target.checked)}
                      className="rounded border-white/25 bg-black/40"
                    />
                  </label>
                  {isGift && (
                    <div className="space-y-2 pt-1">
                      <input
                        type="text"
                        value={giftDiscordId}
                        onChange={e => setGiftDiscordId(e.target.value)}
                        placeholder="Discord User ID ของเพื่อน (15–22 หลัก)"
                        className="glass-input w-full rounded-full px-3.5 py-2 text-xs font-mono"
                      />
                      <input
                        type="text"
                        value={giftMessage}
                        onChange={e => setGiftMessage(e.target.value)}
                        placeholder="ข้อความอวยพร / โน้ตให้เพื่อน (ถ้ามี)"
                        className="glass-input w-full rounded-full px-3.5 py-2 text-xs"
                      />
                    </div>
                  )}
                </div>
              )}

              {guildShopId && !auth?.authenticated && (
                <div>
                  <label className="block text-xs text-zinc-300 mb-1.5">
                    Discord User ID สำหรับมอบยศอัตโนมัติ (แนะนำ)
                  </label>
                  <input
                    type="text"
                    value={manualDiscordId}
                    onChange={e => setManualDiscordId(e.target.value)}
                    placeholder="เลข Discord ID 15–22 หลัก (ดูจากการกดคัดลอก ID ผู้ใช้)"
                    className="glass-input w-full rounded-2xl px-4 py-2.5 text-xs font-mono"
                  />
                </div>
              )}

              {hasDecosItem && (
                <div>
                  <label className="block text-xs text-zinc-300 mb-1.5">
                    Discord User ID บัญชีที่จะรับกรอบ/ป้ายชื่อ
                  </label>
                  <input
                    type="text"
                    value={decosRecipientId}
                    onChange={e => setDecosRecipientId(e.target.value)}
                    placeholder="ระบุ ID ผู้รับกรอบ (เว้นว่างได้หากรับในบัญชีที่ล็อกอินอยู่)"
                    className="glass-input w-full rounded-2xl px-4 py-2.5 text-xs font-mono"
                  />
                </div>
              )}

              {hasServiceItem && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs text-zinc-300 mb-1.5">ลิงก์เชิญเซิร์ฟเวอร์ / ID เซิร์ฟ</label>
                    <input
                      type="text"
                      value={serviceInviteUrl}
                      onChange={e => setServiceInviteUrl(e.target.value)}
                      placeholder="เช่น discord.gg/..."
                      className="glass-input w-full rounded-2xl px-4 py-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-300 mb-1.5">โทนสีหรือสไตล์ที่ต้องการ</label>
                    <input
                      type="text"
                      value={serviceThemeColor}
                      onChange={e => setServiceThemeColor(e.target.value)}
                      placeholder="เช่น ชมพูพาสเทล / มินิมอล"
                      className="glass-input w-full rounded-2xl px-4 py-2.5 text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {!guildShopId && (
                  <div>
                    <label className="block text-xs text-zinc-300 mb-1.5">รหัสแนะนำเพื่อน (ถ้ามี)</label>
                    <input
                      type="text"
                      value={referralInput}
                      onChange={e => setReferralInput(e.target.value.toUpperCase())}
                      placeholder="เช่น MV-A1B2C3"
                      className="glass-input w-full rounded-2xl px-4 py-2.5 text-xs font-mono uppercase"
                    />
                  </div>
                )}
                <div className={guildShopId ? 'sm:col-span-2' : ''}>
                  <label className="block text-xs text-zinc-300 mb-1.5">หมายเหตุถึงร้าน (ถ้ามี)</label>
                  <input
                    type="text"
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    placeholder="รายละเอียดเพิ่มเติมถึงแอดมิน"
                    className="glass-input w-full rounded-2xl px-4 py-2.5 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-3.5 space-y-1.5 text-xs text-zinc-300">
              <div className="font-bold text-white">ขั้นต่อไปจ่ายได้ {guildShopId ? 2 : 3} วิธี</div>
              <p>1. ซองอั่งเปา TrueMoney — วางลิงก์ซอง ระบบตรวจยอดให้ทันที</p>
              <p>2. PromptPay — สแกน QR แล้วอัปโหลดสลิป รอร้านตรวจยอด</p>
              {!guildShopId && (
                <p>
                  3. กระเป๋าเงินในเว็บ
                  {auth?.authenticated
                    ? ` — ยอดคงเหลือตอนนี้ ฿${formatBaht(walletBalance)} หักได้ทันทีถ้ายอดพอ`
                    : ' — ต้องเข้าสู่ระบบ Discord ก่อนถึงจะใช้ได้'}
                </p>
              )}
              <p className="text-zinc-500">กดปุ่มด้านล่างคือสร้างออเดอร์ก่อน ยังไม่ถูกหักเงินจนกว่าจะจ่ายจริงในขั้นถัดไป · ข้อมูลที่กรอกบันทึกในเครื่องนี้อัตโนมัติ ปิดแล้วกลับมากรอกต่อได้</p>
            </div>

            {guildPayoutMissing && (
              <div className="rounded-2xl border border-amber-400/35 bg-amber-500/12 p-4 space-y-3 text-xs text-amber-100 leading-relaxed">
                <p className="font-bold text-amber-50">ร้านยศนี้ยังไม่เปิดขาย</p>
                <p>เซิร์ฟเวอร์นี้ยังไม่ได้ตั้งเบอร์รับเงินของตัวเอง จึงยังสร้างออเดอร์ไม่ได้ เงินต้องเข้าบัญชีของเซิร์ฟนี้เท่านั้น ระบบจะไม่ส่งไปบัญชีร้านหลักแทน</p>
                <a href="/admin" className="btn-glass px-4 py-2 rounded-full text-xs font-bold cursor-pointer inline-flex items-center">
                  แอดมินเซิร์ฟไปตั้งเบอร์รับเงิน
                </a>
                <p className="text-amber-200/80">ถ้าคุณเป็นลูกค้า แจ้งแอดมินเซิร์ฟเวอร์ให้ตั้งเบอร์ก่อน แล้วค่อยกลับมาซื้อ</p>
              </div>
            )}

            <button
              type="button"
              disabled={creating || guildPayoutMissing}
              onClick={createOrder}
              className="btn-glow-white w-full py-3 px-4 rounded-full text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {creating && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {guildPayoutMissing
                  ? 'ยังสร้างออเดอร์ไม่ได้ รอแอดมินเซิร์ฟตั้งเบอร์รับเงิน'
                  : hasServiceItem && paymentPlan === 'deposit_50' && netPreview >= 20
                    ? `ยืนยันมัดจำ ฿${formatBaht(depositInitialPreview)} จากยอดรวม ฿${formatBaht(netPreview)}`
                    : `สร้างออเดอร์ ฿${formatBaht(netPreview)} แล้วเลือกวิธีจ่าย`}
              </span>
            </button>
          </div>
        ) : !isPartialDeposit && (order.status === 'delivered' || order.status === 'paid') ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-400/35 bg-emerald-500/12 p-4 space-y-2">
              <div className="flex items-center gap-2 text-emerald-200 font-bold text-sm">
                <CheckCircle2 className="w-5 h-5" />
                <span>{order.status === 'delivered' ? 'ชำระเงินและส่งมอบเรียบร้อย!' : 'ชำระเงินเรียบร้อย!'}</span>
              </div>
              <p className="text-xs text-emerald-100/85">
                เลขออเดอร์ <span className="font-mono font-bold">{order.ref}</span>
                {order.receiptSecret ? ` · รหัสใบเสร็จ ${order.receiptSecret}` : ''}
              </p>
            </div>

            {(deliveredMsg || order.deliveredItem) && (
              <div className="rounded-2xl bg-white/[0.05] border border-white/12 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-300">คีย์ / ข้อมูลที่ได้รับ</span>
                  <button
                    type="button"
                    onClick={() => copyText(deliveredMsg || order.deliveredItem || '', 'คัดลอกข้อมูลแล้ว')}
                    className="text-xs text-white flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>คัดลอก</span>
                  </button>
                </div>
                <pre className="text-xs font-mono text-emerald-200 whitespace-pre-wrap break-all bg-black/50 p-3 rounded-xl">
                  {deliveredMsg || order.deliveredItem}
                </pre>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const ok = downloadReceiptImage(order, deliveredMsg || order.deliveredItem || '');
                  if (ok) showToast('บันทึกภาพใบเสร็จแล้ว', 'success');
                }}
                className="btn-glass px-4 py-2.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>บันทึกใบเสร็จ (.png)</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="btn-glow-white flex-1 py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
              >
                เสร็จสิ้น
              </button>
            </div>
          </div>
        ) : order.status === 'pending_review' ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-amber-400/35 bg-amber-500/12 p-4 space-y-2">
              <div className="flex items-center gap-2 text-amber-200 font-bold text-sm">
                <Clock className="w-5 h-5" />
                <span>รับสลิปเรียบร้อย · รอแอดมินตรวจสอบยอด</span>
              </div>
              <p className="text-xs text-amber-100/85 leading-relaxed">
                เปิดหน้านี้ค้างไว้เพื่อรับคีย์ทันทีที่แอดมินอนุมัติ หรือนำเลขออเดอร์{' '}
                <strong className="font-mono text-white">{order.ref}</strong> และรหัสใบเสร็จ{' '}
                <strong className="font-mono text-white">{order.receiptSecret || '-'}</strong>{' '}
                มาเช็กภายหลังได้เลย
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const ok = downloadReceiptImage(order);
                  if (ok) showToast('บันทึกภาพใบเสร็จแล้ว', 'success');
                }}
                className="btn-glass px-4 py-2.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>บันทึกใบเสร็จ (.png)</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="btn-glow-white flex-1 py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {isPartialDeposit && (
              <div className="rounded-2xl border border-amber-400/35 bg-amber-500/12 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2 text-amber-200 font-bold text-xs">
                  <span>ชำระมัดจำ 50% เรียบร้อย (฿{formatBaht(Number(order.paidAmount || 0))})</span>
                  <span className="font-mono">
                    ค้างชำระ ฿{formatBaht(Number(order.price - (order.paidAmount || 0)))}
                  </span>
                </div>
                <p className="text-[11px] text-amber-100/85">
                  ทีมงานรับคิวงานแล้ว คุณสามารถชำระงวดสุดท้ายได้ด้านล่างหรือกลับมาจ่ายภายหลังจากแท็บออเดอร์
                </p>
                {auth?.authenticated && (
                  <button
                    type="button"
                    disabled={paying}
                    onClick={submitWalletBalancePay}
                    className="btn-glass px-4 py-1.5 rounded-full text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    ชำระงวดสุดท้าย ฿{formatBaht(dueAmount)} ด้วยกระเป๋า
                  </button>
                )}
              </div>
            )}
            <div className="flex items-center justify-between text-xs px-4 py-3 rounded-2xl bg-white/[0.04] border border-white/10">
              <span className="text-zinc-300">
                รหัสใบเสร็จ: <strong className="font-mono text-white">{order.receiptSecret || '-'}</strong>
              </span>
              <span className="font-mono tabular-nums font-extrabold text-sm text-white">
                ยอดชำระ ฿{formatBaht(Number(order.price - (order.paidAmount || 0)))}
              </span>
            </div>

            {/* Detached tactile payment method buttons */}
            <div className={`tactile-group w-full grid ${guildShopId ? 'grid-cols-2' : 'grid-cols-3'} gap-2`}>
              <button
                type="button"
                data-active={payTab === 'voucher'}
                onClick={() => setPayTab('voucher')}
                className="tactile-btn w-full py-2 px-2 text-xs font-bold"
              >
                <Gift className="w-3.5 h-3.5" />
                <span>ซองอั่งเปา</span>
              </button>
              <button
                type="button"
                data-active={payTab === 'promptpay'}
                onClick={() => {
                  setPayTab('promptpay');
                  if (promptPayState !== 'ready' && promptPayState !== 'loading') {
                    loadPromptPay(order.ref, order.receiptSecret);
                  }
                }}
                className="tactile-btn w-full py-2 px-2 text-xs font-bold"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>PromptPay</span>
              </button>
              {!guildShopId && (
                <button
                  type="button"
                  data-active={payTab === 'wallet'}
                  onClick={() => {
                    setPayTab('wallet');
                    if (auth?.authenticated) void refreshWallet();
                  }}
                  className="tactile-btn w-full py-2 px-2 text-xs font-bold"
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>{auth?.authenticated ? `กระเป๋า (฿${formatBaht(walletBalance)})` : 'กระเป๋าเงิน'}</span>
                </button>
              )}
            </div>

            {payTab === 'voucher' && (
              <div className="space-y-3">
                {!activePhone && (
                  <div className="rounded-2xl border border-amber-400/35 bg-amber-500/12 p-3.5 text-xs text-amber-100 leading-relaxed">
                    {guildShopId
                      ? 'เซิร์ฟเวอร์นี้ยังไม่ได้ตั้งเบอร์รับเงินของตัวเอง จึงยังรับซองอั่งเปาไม่ได้ อย่าส่งซองไปบัญชีอื่น แจ้งแอดมินเซิร์ฟให้ตั้งเบอร์ก่อน'
                      : 'ร้านยังไม่ได้ตั้งเบอร์รับเงิน จึงยังรับซองอั่งเปาไม่ได้ตอนนี้ จ่ายด้วยยอดกระเป๋าในเว็บแทนได้เลย'}
                  </div>
                )}
                <label className="block text-xs text-zinc-300">
                  วางลิงก์ซองอั่งเปา TrueMoney{activePhone ? ` (ส่งเข้าเบอร์ ${formatPhoneDisplay(activePhone)} ปิดบางส่วนไว้)` : ''}
                </label>
                <input
                  type="url"
                  value={voucherUrl}
                  onChange={e => setVoucherUrl(e.target.value)}
                  placeholder="https://gift.truemoney.com/campaign/?v=..."
                  className="glass-input w-full rounded-full px-4 py-2.5 text-xs"
                />
                <button
                  type="button"
                  disabled={paying || !voucherUrl.trim() || !activePhone}
                  onClick={submitVoucher}
                  className="btn-glow-white w-full py-2.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  {paying ? 'กำลังตรวจสอบซอง...' : `ยืนยันซองอั่งเปา ฿${formatBaht(dueAmount)}`}
                </button>
              </div>
            )}

            {payTab === 'promptpay' && (
              <div className="space-y-3">
                {promptPayState === 'ready' && promptPayQr ? (
                  <div className="flex flex-col items-center gap-2 p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                    <img src={promptPayQr} alt="PromptPay QR" className="w-36 h-36 rounded-xl bg-white p-1.5" />
                    <span className="text-[11px] text-zinc-300">
                      สแกนจ่ายเข้าเบอร์ {formatPhoneDisplay(activePhone)} (ปิดบางส่วนไว้) แล้วอัปโหลดรูปสลิปด้านล่าง
                    </span>
                  </div>
                ) : promptPayState === 'unconfigured' ? (
                  <div className="rounded-2xl border border-amber-400/35 bg-amber-500/12 p-4 space-y-3 text-xs text-amber-100 leading-relaxed">
                    <p className="font-bold text-amber-50">ยังจ่ายผ่านพร้อมเพย์ไม่ได้</p>
                    <p>{promptPayMessage || 'ร้านนี้ยังไม่ได้ตั้งเบอร์รับเงิน จึงยังจ่ายผ่านพร้อมเพย์ไม่ได้'}</p>
                    <p>อย่าโอนไปบัญชีอื่นแทน เงินจะเข้าผิดบัญชีและระบบยืนยันให้ไม่ได้</p>
                    <div className="flex flex-wrap gap-2">
                      {!guildShopId && (
                        <button
                          type="button"
                          onClick={() => setPayTab('wallet')}
                          className="btn-glow-white px-4 py-2 rounded-full text-xs font-extrabold cursor-pointer"
                        >
                          จ่ายด้วยยอดกระเป๋าแทน
                        </button>
                      )}
                      <a
                        href="/admin"
                        className="btn-glass px-4 py-2 rounded-full text-xs font-bold cursor-pointer inline-flex items-center"
                      >
                        {guildShopId ? 'แอดมินเซิร์ฟไปตั้งเบอร์รับเงิน' : 'แอดมินร้านไปตั้งเบอร์รับเงิน'}
                      </a>
                      <button
                        type="button"
                        onClick={() => loadPromptPay(order.ref, order.receiptSecret)}
                        className="btn-glass px-4 py-2 rounded-full text-xs font-bold cursor-pointer"
                      >
                        ตั้งเบอร์แล้ว โหลด QR ใหม่
                      </button>
                    </div>
                    {guildShopId && (
                      <p className="text-amber-200/80">ถ้าคุณเป็นลูกค้า แจ้งแอดมินเซิร์ฟเวอร์ให้ตั้งเบอร์รับเงินก่อน แล้วกลับมาจ่ายออเดอร์ใบเดิมได้เลย</p>
                    )}
                  </div>
                ) : promptPayState === 'error' ? (
                  <div className="rounded-2xl border border-rose-400/35 bg-rose-500/12 p-4 space-y-3 text-xs text-rose-100 leading-relaxed">
                    <p>{promptPayMessage || 'โหลดคิวอาร์ PromptPay ไม่สำเร็จ'}</p>
                    <button
                      type="button"
                      onClick={() => loadPromptPay(order.ref, order.receiptSecret)}
                      className="btn-glass px-4 py-2 rounded-full text-xs font-bold cursor-pointer"
                    >
                      ลองโหลด QR อีกครั้ง
                    </button>
                  </div>
                ) : (
                  <div className="text-center py-4 text-xs text-zinc-400">กำลังสร้าง QR PromptPay...</div>
                )}

                {promptPayState !== 'unconfigured' && (
                <>
                <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-2xl border border-dashed border-white/25 bg-white/[0.03] hover:bg-white/[0.06] cursor-pointer transition-colors">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={e => handleSlipFileChange(e.target.files?.[0] || null)}
                    className="sr-only"
                  />
                  {slipPreview ? (
                    <img src={slipPreview} alt="สลิปที่เลือก" className="h-20 rounded-xl object-contain" />
                  ) : (
                    <Upload className="w-5 h-5 text-zinc-300" />
                  )}
                  <span className="text-xs font-bold text-white">
                    {scanningSlip ? 'กำลังสแกนคิวอาร์จากสลิป...' : 'อัปโหลดรูปสลิปโอนเงิน'}
                  </span>
                  <span className="text-[11px] text-zinc-400">รองรับไฟล์ภาพ .png / .jpg จากแอปธนาคาร</span>
                </label>

                {slipNoQrFallback && slipProofUrl && (
                  <div className="rounded-2xl border border-amber-400/35 bg-amber-500/12 p-3.5 space-y-2.5">
                    <p className="text-[11px] text-amber-100/90 leading-relaxed">
                      ตรวจไม่พบคิวอาร์บนรูปนี้ (รูปอาจถูกครอปหรือไม่ชัด) แต่ระบบอัปโหลดรูปสลิปเรียบร้อยแล้ว คุณสามารถส่งให้แอดมินตรวจยอดได้เลย
                    </p>
                    <button
                      type="button"
                      disabled={paying}
                      onClick={() => submitSlipQr('', slipProofUrl, true)}
                      className="btn-glow-white w-full py-2 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      {paying ? 'กำลังส่งรูปสลิป...' : `ส่งรูปสลิป ฿${formatBaht(dueAmount)} ให้แอดมินตรวจสอบ`}
                    </button>
                  </div>
                )}

                <details className="rounded-2xl bg-white/[0.025] border border-white/[0.08] p-3">
                  <summary className="text-[11px] text-zinc-400 cursor-pointer select-none">
                    หรือวางโค้ด Mini-QR จากสลิปด้วยตนเอง
                  </summary>
                  <div className="mt-2.5 space-y-2">
                    <input
                      type="text"
                      value={slipRawQr}
                      onChange={e => setSlipRawQr(e.target.value)}
                      placeholder="วางข้อความโค้ด Mini-QR จากสลิปธนาคาร..."
                      className="glass-input w-full rounded-full px-4 py-2 text-xs font-mono"
                    />
                    <button
                      type="button"
                      disabled={paying || !slipRawQr.trim()}
                      onClick={() => submitSlipQr()}
                      className="btn-glass w-full py-2.5 rounded-full text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {paying ? 'กำลังตรวจสลิป...' : `ส่งตรวจสอบสลิป ฿${formatBaht(dueAmount)}`}
                    </button>
                  </div>
                </details>
                </>
                )}
              </div>
            )}

            {payTab === 'wallet' && (
              <div className="space-y-3">
                {auth?.authenticated ? (
                  <>
                    <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 text-xs text-zinc-300 flex justify-between items-center">
                      <span>ยอดเงินในกระเป๋า Discord ของคุณ</span>
                      <strong className="font-mono text-sm text-emerald-300 tabular-nums">
                        ฿{formatBaht(walletBalance)}
                      </strong>
                    </div>
                    {walletBalance < Number(order.price - (order.paidAmount || 0)) && (
                      <p className="text-[11px] text-amber-200">
                        ยอดในกระเป๋ายังไม่พอกับยอดที่ต้องจ่าย เติมเงินก่อน หรือจ่ายด้วยซองอั่งเปา/PromptPay แทนได้เลย
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={paying || walletBalance < Number(order.price - (order.paidAmount || 0))}
                      onClick={submitWalletPay}
                      className="btn-glow-white w-full py-2.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      {paying ? 'กำลังดำเนินการ...' : `หักกระเป๋า ฿${formatBaht(dueAmount)} เพื่อชำระ`}
                    </button>
                  </>
                ) : (
                  <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2.5 text-xs text-zinc-300">
                    <p>กระเป๋าเงินผูกกับบัญชี Discord เข้าสู่ระบบก่อนถึงจะเห็นยอดและหักจ่ายได้</p>
                    <button
                      type="button"
                      onClick={() => openAuthModal('เข้าสู่ระบบด้วย Discord เพื่อหักยอดกระเป๋า')}
                      className="btn-glow-white w-full py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
                    >
                      เข้าสู่ระบบด้วย Discord
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
