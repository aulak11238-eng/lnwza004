import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  QrCode,
  Gift,
  Wallet,
  CheckCircle2,
  Copy,
  Loader2,
  Upload,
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
import { paymentDeadlineTextTh, voucherLinkErrorTh, voucherLinkLiveErrorTh } from '../utils/orderPay';
import { isCloudSessionMatchingDiscord } from '../utils/cloudBinding';
import { CouponField, useCouponField } from './CouponField';
import { EntitlementCard } from './EntitlementCard';
import { useOverlayScrollLock } from './CartDrawer';
import {
  appliedCouponForScope,
  computeAppliedCouponDiscount,
  couponFieldStore,
  normalizeCouponCode,
  validateCouponWithServer
} from '../utils/couponSmart';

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
  // มาจากตะกร้า: ช่องคูปองอยู่จอตะกร้าจอเดียว หน้านี้โชว์สรุปกับปุ่มกลับไปแก้
  // ซื้อทันที/ร้านเซิร์ฟ: ไม่มีจอตะกร้า จึงใช้ช่องคูปองตัวเดียวกันในหน้านี้
  fromCart?: boolean;
  // กลับมาจ่ายออเดอร์ใบเดิมจากหน้าเช็กออเดอร์ เปิดตรงขั้นจ่ายเงินเลย
  // ไม่สร้างออเดอร์ใหม่ เลขใบเดิมตรงกับที่แอดมินเห็น
  existingOrder?: WebOrder | null;
  existingOrderSecret?: string;
  onClose: () => void;
  onSuccessClearCart?: (couponCode: string) => void;
  // ประวัติออเดอร์ด้านหลังต้องเห็นสถานะใหม่ทันทีหลังจ่าย ไม่รอปิดหน้าต่าง
  onOrderChange?: (order: WebOrder) => void;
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
  entitlementGuildId?: string;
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
  fromCart = false,
  existingOrder = null,
  existingOrderSecret = '',
  onClose,
  onSuccessClearCart,
  onOrderChange
}: CheckoutModalProps) {
  const {
    auth,
    selectedGuildId,
    walletBalance,
    walletPhone: storeWalletPhone,
    refreshWallet,
    refreshGuilds,
    openAuthModal,
    setCartDrawerOpen,
    showToast
  } = useApp();
  // ช่องคูปองช่องเดียวใช้ร่วมกับตะกร้า ไม่เก็บโค้ด/ส่วนลดแยกในหน้านี้อีก
  const couponField = useCouponField();
  const appliedCoupon = appliedCouponForScope(couponField.applied, guildShopId || '');

  // ออเดอร์ร้านยศโชว์เฉพาะเบอร์ของเซิร์ฟนั้น (แบบปิดบางส่วน) ไม่มีเบอร์ก็โชว์ว่าไม่มี
  // ห้ามหยิบเบอร์ร้านหลักมาโชว์แทนเด็ดขาด ลูกค้าจะโอนเข้าผิดบัญชี
  const activePhone = guildShopId
    ? (guildWalletPhone || existingOrder?.walletPhoneMasked || '')
    : (storeWalletPhone || existingOrder?.walletPhoneMasked || '');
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
  // เซิร์ฟที่จะเปิดสิทธิ์แพ็ก AI/สมาชิก เลือกตั้งแต่ก่อนจ่าย สิทธิ์จะได้ไม่ค้างเพราะไม่รู้เซิร์ฟ
  const [entitlementGuildId, setEntitlementGuildId] = useState('');
  // โค้ดตั้งต้นที่ส่งมาจากตะกร้า/เกม ลองใช้ให้ครั้งเดียวต่อการเปิดหนึ่งรอบ
  // ผู้ใช้ถอดคูปองเองแล้วต้องไม่ถูกใส่กลับ
  const initialCouponTriedRef = useRef('');
  // คีย์กันสร้างออเดอร์ซ้ำต่อการกดสั่งซื้อหนึ่งครั้ง เน็ตหลุดกดใหม่ใช้คีย์เดิม เซิร์ฟเวอร์คืนใบเดิมแทนสร้างซ้ำ
  const orderKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const [loyalty, setLoyalty] = useState<LoyaltyProfile | null>(null);

  const [order, setOrder] = useState<WebOrder | null>(null);
  const [creating, setCreating] = useState(false);
  const [payTab, setPayTab] = useState<PayTab>('voucher');
  const [voucherUrl, setVoucherUrl] = useState('');
  const [voucherError, setVoucherError] = useState('');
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
  // เดินเวลาไว้โชว์เวลาเหลือก่อนเส้นตายจ่าย เปิดหน้าค้างไว้ตัวเลขต้องขยับตาม
  const [deadlineNowMs, setDeadlineNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    setDeadlineNowMs(Date.now());
    const timer = window.setInterval(() => setDeadlineNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [open]);
  // เปิดกล่องจ่ายแล้วหน้าเว็บข้างหลังห้ามเลื่อนตาม กล่องติดจอเสมอ เนื้อหากลางเลื่อนในกล่องเอง
  useOverlayScrollLock(open);
  const panelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    // โฟกัสเข้ากล่องทันทีที่เปิด กด Tab/Esc ทำงานในกล่อง ไม่หลุดไปหน้าเว็บข้างหลัง
    panelRef.current?.focus({ preventScroll: true });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // onClose เปลี่ยนทุกเรนเดอร์จากฝั่งแม่ ผูกครั้งเดียวต่อการเปิดหนึ่งรอบพอ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  // ยอดกระเป๋าเซิร์ฟของร้านยศนี้ null = ยังโหลดไม่เสร็จหรือยังไม่ล็อกอิน
  // ออเดอร์ยศหักยอดนี้ ไม่ใช่กระเป๋าเว็บ โชว์ผิดฝั่งลูกค้าจะเข้าใจว่าเงินหาย
  const [guildWalletBalance, setGuildWalletBalance] = useState<number | null>(null);
  const [transferring, setTransferring] = useState(false);

  const loadGuildWalletBalance = async () => {
    if (!guildShopId || !auth?.authenticated) return;
    try {
      const res = await fetch(`/api/store/guild-wallet/${encodeURIComponent(guildShopId)}`, {
        credentials: 'include'
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) setGuildWalletBalance(Number(data.guildBalance || 0));
    } catch {}
  };

  useEffect(() => {
    if (open) void loadGuildWalletBalance();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, guildShopId, auth?.authenticated]);

  const hasDecosItem = items.some(i => i.source === 'decos');
  const hasServiceItem = items.some(i => i.category === 'service' || i.productId === 'ai_ultra_1m');
  // แพ็ก AI/สมาชิกเปิดโควตาให้เซิร์ฟเดียว ต้องรู้เซิร์ฟก่อนจ่าย ไม่งั้นจ่ายแล้วสิทธิ์ค้างเงียบ
  const needsEntitlementGuild = items.some(
    i => i.category === 'ai' || i.category === 'plan' ||
      ['ai_starter_50k', 'ai_pro_250k', 'ai_ultra_1m', 'plan_pro_30d', 'plan_studio_30d'].includes(i.productId)
  );
  // ตัวเลือกปลายทางเปิดสิทธิ์: ทุกเซิร์ฟที่บอทอยู่และบัญชีนี้เป็นสมาชิก
  // เซิร์ฟหลักอยู่บนสุดเสมอ ไม่ใช่เฉพาะเซิร์ฟที่ดูแลได้
  const managedGuilds = auth?.entitlementGuilds?.length
    ? auth.entitlementGuilds
    : (auth?.managedGuilds || auth?.guilds || []);
  const effectiveEntitlementGuildId = (entitlementGuildId || selectedGuildId || '').trim();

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
  // ส่วนลดคำนวณจากเงื่อนไขคูปองด้วยสูตรเดียวกับจอตะกร้าเป๊ะ ยอดสองจอจึงตรงกัน
  const couponDiscountPreview = computeAppliedCouponDiscount(appliedCoupon, subtotalPreview);
  const discountPreview = appliedCoupon ? couponDiscountPreview : autoDiscountPreview;
  const netPreview = Math.max(0, Math.round((subtotalPreview - discountPreview) * 100) / 100);
  // ไม่มีเบอร์รับเงินก็ซื้อด้วยกระเป๋าได้ ถ้าเงินกระเป๋าเซิร์ฟบวกกระเป๋าเว็บพอจ่าย
  // เงินเว็บโอนเข้ากระเป๋าเซิร์ฟก่อนจ่ายในขั้นถัดไป สลิปกับซองยังปิดเหมือนเดิม
  const guildWalletPayable = Boolean(guildShopId) && Boolean(auth?.authenticated)
    && guildWalletBalance !== null
    && guildWalletBalance + walletBalance >= netPreview;
  const guildCreateBlocked = guildPayoutMissing && !guildWalletPayable;

  useEffect(() => {
    if (open) {
      // จ่ายต่อใบเดิม: วางออเดอร์เดิมลงขั้นจ่ายเงินเลย รหัสใบเสร็จที่คนเช็ก
      // กรอกมาแนบไปด้วย เซิร์ฟเวอร์เช็กเจ้าของใบซ้ำทุกครั้งที่จ่าย
      setOrder(existingOrder
        ? { ...existingOrder, receiptSecret: existingOrderSecret || existingOrder.receiptSecret || '' }
        : null);
      setPayTab('voucher');
      setVoucherUrl('');
      setVoucherError('');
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
      setEntitlementGuildId(draft.entitlementGuildId || '');
      setContact(draft.contact || (auth?.user?.username ? `@${auth.user.username}` : ''));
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
  }, [open, auth?.authenticated, auth?.user?.username, auth?.user?.id, couponCode, subtotalPreview, guildShopId, refreshWallet, existingOrder?.ref, existingOrderSecret]);

  // โค้ดตั้งต้นจากตะกร้า/เกม: ใช้ผ่านช่องคูปองร่วมครั้งเดียวต่อการเปิดหนึ่งรอบ
  // แยก effect จากตัวรีเซ็ตฟอร์ม สลับหรือถอดคูปองกลางทางฟอร์มต้องไม่หาย
  useEffect(() => {
    if (!open) {
      initialCouponTriedRef.current = '';
      return;
    }
    const cleanCoupon = normalizeCouponCode(couponCode || '');
    if (!cleanCoupon || subtotalPreview <= 0) return;
    const initialKey = `${guildShopId || ''}|${cleanCoupon}`;
    if (initialCouponTriedRef.current === initialKey) return;
    const current = appliedCouponForScope(couponFieldStore.getState().applied, guildShopId || '');
    if (current?.code === cleanCoupon) {
      initialCouponTriedRef.current = initialKey;
      return;
    }
    initialCouponTriedRef.current = initialKey;
    void couponFieldStore
      .apply(cleanCoupon, subtotalPreview, guildShopId || '', validateCouponWithServer)
      .then(result => {
        if (!result.ok && result.error) {
          showToast(`โค้ด ${cleanCoupon} ใช้กับยอดนี้ไม่ได้: ${result.error}`, 'warn');
        }
      });
  }, [open, couponCode, guildShopId, subtotalPreview, showToast]);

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
          serviceThemeColor,
          entitlementGuildId
        } satisfies CheckoutDraft)
      );
    } catch {}
  }, [open, order, contact, note, manualDiscordId, decosRecipientId, giftDiscordId, giftMessage, serviceInviteUrl, serviceThemeColor, entitlementGuildId]);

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
        onOrderChange?.(nextOrder);
        setOrder(prev => {
          const prevStatus = prev?.status;
          if (nextOrder.deliveredItem) setDeliveredMsg(nextOrder.deliveredItem);
          if (prevStatus && prevStatus !== nextOrder.status && (nextOrder.status === 'delivered' || nextOrder.status === 'paid')) {
            showToast(`ออเดอร์ ${nextOrder.ref} เสร็จแล้ว!`, 'success');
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
  }, [open, order?.ref, order?.receiptSecret, order?.status, auth?.user?.id, showToast, onOrderChange]);

  if (!open) return null;

  const createOrder = async () => {
    if (!items.length) return;
    if (guildCreateBlocked) {
      showToast('เซิร์ฟนี้ยังไม่ได้ตั้งเบอร์รับเงิน จ่ายด้วยสลิปหรือซองไม่ได้ตอนนี้ มีเงินในกระเป๋าเซิร์ฟหรือกระเป๋าเว็บพอจ่ายก็ซื้อได้เลย ส่วนเบอร์รับเงินเจ้าของเซิร์ฟต้องตั้งเอง', 'warn');
      return;
    }
    if (!contact.trim()) {
      showToast('ใส่ชื่อ Discord หรือช่องทางติดต่อก่อนสร้างออเดอร์', 'warn');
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
    if (!guildShopId && needsEntitlementGuild && !/^\d{15,22}$/.test(effectiveEntitlementGuildId)) {
      showToast('เลือกเซิร์ฟเวอร์ที่จะเปิดสิทธิ์แพ็กนี้ก่อน โควตา AI ผูกกับเซิร์ฟเดียว จ่ายแล้วจะได้ใช้ได้ทันทีไม่ต้องรอแจ้งทีหลัง', 'warn');
      return;
    }
    const extraNotes = [
      !guildShopId && (needsEntitlementGuild || hasServiceItem) && /^\d{15,22}$/.test(effectiveEntitlementGuildId)
        ? `เซิร์ฟเวอร์ที่จะเปิดสิทธิ์: ${effectiveEntitlementGuildId}`
        : '',
      hasDecosItem && decosRecipientId.trim() ? `ID ผู้รับกรอบ: ${decosRecipientId.trim()}` : '',
      hasServiceItem && serviceInviteUrl.trim() ? `ลิงก์เซิร์ฟ/Discord: ${serviceInviteUrl.trim()}` : '',
      hasServiceItem && serviceThemeColor.trim() ? `โทนสีงาน: ${serviceThemeColor.trim()}` : '',
      note.trim()
    ]
      .filter(Boolean)
      .join(' | ');

    setCreating(true);
    const orderFingerprint = JSON.stringify([guildShopId || '', items.map(i => [i.productId, i.qty]), appliedCoupon?.code || '', contact.trim(), effectiveEntitlementGuildId]);
    if (!orderKeyRef.current || orderKeyRef.current.fingerprint !== orderFingerprint) {
      const rand = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
      orderKeyRef.current = { fingerprint: orderFingerprint, key: `web-${rand}` };
    }
    const idempotencyKey = orderKeyRef.current.key;
    try {
      const effectiveCoupon = appliedCoupon && couponDiscountPreview > 0 ? appliedCoupon.code : '';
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
            guildId: /^\d{15,22}$/.test(effectiveEntitlementGuildId) ? effectiveEntitlementGuildId : '',
            note: extraNotes
          })
        });
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'สร้างออเดอร์ไม่สำเร็จ', 'error');
        return;
      }
      orderKeyRef.current = null;
      // ออเดอร์สร้างแล้ว คูปองใบนี้ถูกจองกับออเดอร์ ล้างช่องร่วมกันใช้ซ้ำจอถัดไป
      if (effectiveCoupon) couponFieldStore.clear();
      setOrder(data.order);
      onOrderChange?.(data.order);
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
      onSuccessClearCart?.(effectiveCoupon);
      showToast(`สร้างออเดอร์ ${data.order.ref} แล้ว`, 'success');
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
        setPromptPayMessage(data?.error || 'ร้านนี้ยังไม่ได้ตั้งเบอร์รับเงิน เลยยังจ่ายผ่านพร้อมเพย์ไม่ได้');
      } else {
        setPromptPayState('error');
        setPromptPayMessage(data?.error || 'สร้างคิวอาร์ไม่สำเร็จ ลองกดโหลดใหม่');
      }
    } catch {
      setPromptPayState('error');
      setPromptPayMessage('โหลดคิวอาร์ PromptPay ไม่สำเร็จ เช็กอินเทอร์เน็ตแล้วลองใหม่');
    }
  };

  const submitVoucher = async () => {
    if (!order) return;
    const linkError = voucherLinkErrorTh(voucherUrl, 'ยืนยัน');
    if (linkError) {
      // ช่องว่าง/ลิงก์ผิดรูปแบบเตือนใต้ช่องทันที ไม่ยิงไปเซิร์ฟเวอร์ ไม่แตะซอง
      setVoucherError(linkError);
      showToast(linkError, 'warn');
      document.getElementById('checkout-voucher-url')?.focus();
      return;
    }
    setVoucherError('');
    setPaying(true);
    try {
      const res = await fetch(`/api/store/orders/${encodeURIComponent(order.ref)}/pay-voucher`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(order.receiptSecret ? { 'x-order-secret': order.receiptSecret } : {}) },
        body: JSON.stringify({ voucherUrl: voucherUrl.trim() })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        // คำเตือนจากเซิร์ฟเวอร์ค้างใต้ช่องด้วย ไม่ใช่หายไปกับข้อความชั่วคราว
        setVoucherError(data?.error || 'เช็กซองไม่ผ่าน');
        showToast(data?.error || 'เช็กซองไม่ผ่าน', 'error');
        return;
      }
      setOrder(prev => (prev ? { ...prev, ...data.order } : data.order));
      if (data.order) onOrderChange?.(data.order);
      if (data.order?.deliveredItem) setDeliveredMsg(data.order.deliveredItem);
      await refreshWallet();
      showToast(data.messageTh || (data.entitlementErrors?.length ? `เงินเข้าจริงแล้ว แต่เปิดสิทธิ์ยังไม่ครบ: ${data.entitlementErrors[0]}` : `เงินเข้าจริงแล้ว ฿${data.amountReceived} สิทธิ์ออกแล้ว เช็กของที่ซื้อในหน้าออเดอร์นี้ได้เลย`), data.entitlementErrors?.length || data.stillDue > 0 ? 'warn' : 'success');
    } catch {
      showToast('เช็กซองไม่สำเร็จ', 'error');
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
        showToast(data?.error || 'เช็กสลิปไม่สำเร็จ', 'error');
        return;
      }
      setOrder(prev => (prev ? { ...prev, ...data.order } : data.order));
      if (data.order) onOrderChange?.(data.order);
      if (data.order?.deliveredItem) setDeliveredMsg(data.order.deliveredItem);
      await refreshWallet();
      if (data.pendingReview) {
        showToast('รับสลิปแล้ว รอแอดมินตรวจยอดก่อนส่งของ', 'info');
      } else if (data.entitlementErrors?.length) {
        showToast(`ยืนยันสลิปแล้ว แต่เปิดสิทธิ์ยังไม่ครบ: ${data.entitlementErrors[0]}`, 'warn');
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
      showToast('อ่าน QR จากสลิปแล้ว กำลังส่งไปเช็ก…', 'success');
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
      if (data.order) onOrderChange?.(data.order);
      if (data.order?.deliveredItem) setDeliveredMsg(data.order.deliveredItem);
      await refreshWallet();
      showToast(data.entitlementErrors?.length ? `หักกระเป๋าแล้ว แต่เปิดสิทธิ์ยังไม่ครบ: ${data.entitlementErrors[0]}` : 'จ่ายด้วยยอดกระเป๋าสำเร็จ', data.entitlementErrors?.length ? 'warn' : 'success');
    } catch {
      showToast('จ่ายด้วยยอดกระเป๋าไม่สำเร็จ', 'error');
    } finally {
      setPaying(false);
    }
  };

  // โอนเงินกระเป๋าเว็บเข้ากระเป๋าเซิร์ฟเฉพาะส่วนที่ยังขาด โอนกลับไม่ได้
  const transferWebToGuild = async () => {
    if (!guildShopId || guildWalletBalance === null) return;
    const due = order ? Math.max(0, Number(order.price - (order.paidAmount || 0))) : netPreview;
    const amount = Math.min(walletBalance, Math.max(0, Math.round((due - guildWalletBalance) * 100) / 100));
    if (!(amount > 0)) return;
    setTransferring(true);
    try {
      const key = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const res = await fetch(`/api/store/guild-wallet/${encodeURIComponent(guildShopId)}/transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ amount, idempotencyKey: key })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'โอนเงินไม่สำเร็จ', 'error');
        return;
      }
      setGuildWalletBalance(Number(data.guildBalance || 0));
      await refreshWallet();
      showToast(`โอน ฿${formatBaht(amount)} เข้ากระเป๋าเซิร์ฟนี้แล้ว`, 'success');
    } catch {
      showToast('โอนเงินไม่สำเร็จ ลองอีกที', 'error');
    } finally {
      setTransferring(false);
    }
  };

  const submitWalletBalancePay = async () => {
    if (!order) return;
    if (!auth?.authenticated) {
      openAuthModal('เข้าสู่ระบบด้วย Discord เพื่อจ่ายงวดสุดท้าย');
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
        showToast(data?.error || 'จ่ายงวดสุดท้ายไม่สำเร็จ', 'error');
        return;
      }
      setOrder(prev => (prev ? { ...prev, ...data.order } : data.order));
      if (data.order) onOrderChange?.(data.order);
      if (data.order?.deliveredItem) setDeliveredMsg(data.order.deliveredItem);
      await refreshWallet();
      showToast(data.entitlementErrors?.length ? `จ่ายงวดสุดท้ายแล้ว แต่เปิดสิทธิ์ยังไม่ครบ: ${data.entitlementErrors[0]}` : 'จ่ายงวดสุดท้ายครบแล้ว!', data.entitlementErrors?.length ? 'warn' : 'success');
    } catch {
      showToast('จ่ายงวดสุดท้ายไม่สำเร็จ', 'error');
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
  const orderDeadlineText = order ? paymentDeadlineTextTh(order, deadlineNowMs) : '';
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

  // ปุ่มยืนยันหลักของแต่ละขั้นอยู่ท้ายกล่องนอกพื้นที่เลื่อนเสมอ
  // เนื้อหายาวแค่ไหนหรือจอเตี้ยแค่ไหน ปุ่มจ่ายก็ติดล่างจอ กดถึงตลอด ไม่ต้องเลื่อนหา
  const footerAction = !order ? (
    <button
      type="button"
      disabled={creating || guildCreateBlocked}
      onClick={createOrder}
      className="btn-glow-white w-full min-h-[52px] py-3 px-4 rounded-full text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
    >
      {creating && <Loader2 className="w-4 h-4 animate-spin" />}
      <span>
        {guildCreateBlocked
          ? 'ยอดกระเป๋ายังไม่พอ และเซิร์ฟยังไม่ตั้งเบอร์รับเงิน'
          : hasServiceItem && paymentPlan === 'deposit_50' && netPreview >= 20
            ? `ยืนยันมัดจำ ฿${formatBaht(depositInitialPreview)} จากยอดรวม ฿${formatBaht(netPreview)}`
            : `สร้างออเดอร์ ฿${formatBaht(netPreview)} แล้วเลือกวิธีจ่าย`}
      </span>
    </button>
  ) : !isPartialDeposit && (order.status === 'delivered' || order.status === 'paid') ? (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => {
          const ok = downloadReceiptImage(order, deliveredMsg || order.deliveredItem || '');
          if (ok) showToast('บันทึกภาพใบเสร็จแล้ว', 'success');
        }}
        className="btn-glass min-h-[48px] px-4 py-2.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span>บันทึกใบเสร็จ (.png)</span>
      </button>
      <button
        type="button"
        onClick={onClose}
        className="btn-glow-white flex-1 min-h-[48px] py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
      >
        เสร็จ
      </button>
    </div>
  ) : order.status === 'pending_review' ? (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => {
          const ok = downloadReceiptImage(order);
          if (ok) showToast('บันทึกภาพใบเสร็จแล้ว', 'success');
        }}
        className="btn-glass min-h-[48px] px-4 py-2.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span>บันทึกใบเสร็จ (.png)</span>
      </button>
      <button
        type="button"
        onClick={onClose}
        className="btn-glow-white flex-1 min-h-[48px] py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
      >
        ปิดหน้าต่าง
      </button>
    </div>
  ) : payTab === 'voucher' ? (
    <button
      type="button"
      disabled={paying || !activePhone}
      aria-busy={paying}
      onClick={submitVoucher}
      className="btn-glow-white w-full min-h-[52px] py-2.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
    >
      {paying ? 'กำลังเช็กซอง…' : `ยืนยันซองอั่งเปา ฿${formatBaht(dueAmount)}`}
    </button>
  ) : payTab === 'promptpay' ? (
    promptPayState === 'unconfigured' ? (
      <button
        type="button"
        onClick={() => setPayTab('wallet')}
        className="btn-glow-white w-full min-h-[52px] py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
      >
        จ่ายด้วยยอดกระเป๋าแทน
      </button>
    ) : slipNoQrFallback && slipProofUrl ? (
      <button
        type="button"
        disabled={paying}
        onClick={() => submitSlipQr('', slipProofUrl, true)}
        className="btn-glow-white w-full min-h-[52px] py-2.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
      >
        {paying ? 'กำลังส่งรูปสลิป…' : `ส่งรูปสลิป ฿${formatBaht(dueAmount)} ให้แอดมินเช็ก`}
      </button>
    ) : (
      <label
        htmlFor="checkout-slip-file"
        aria-disabled={scanningSlip || paying}
        className={`btn-glow-white w-full min-h-[52px] py-2.5 rounded-full text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer ${scanningSlip || paying ? 'opacity-50 pointer-events-none' : ''}`}
      >
        <Upload className="w-4 h-4" />
        <span>{scanningSlip ? 'กำลังอ่านคิวอาร์จากสลิป…' : `เลือกรูปสลิปโอนเงิน ฿${formatBaht(dueAmount)}`}</span>
      </label>
    )
  ) : auth?.authenticated ? (
    <div className="space-y-2">
      {guildShopId && (guildWalletBalance ?? 0) < dueAmount && walletBalance > 0 && (
        <button
          type="button"
          disabled={transferring || paying}
          onClick={transferWebToGuild}
          className="btn-glass w-full min-h-[48px] py-2.5 rounded-full text-xs font-bold cursor-pointer disabled:opacity-50"
        >
          {transferring ? 'กำลังโอน…' : `โอนจากกระเป๋าเว็บ ฿${formatBaht(Math.min(walletBalance, Math.max(0, dueAmount - (guildWalletBalance ?? 0))))} เข้ากระเป๋าเซิร์ฟนี้`}
        </button>
      )}
      <button
        type="button"
        disabled={paying || (guildShopId ? guildWalletBalance === null || guildWalletBalance < dueAmount : walletBalance < dueAmount)}
        onClick={submitWalletPay}
        className="btn-glow-white w-full min-h-[52px] py-2.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
      >
        {paying ? 'กำลังหักยอด…' : `หัก${guildShopId ? 'กระเป๋าเซิร์ฟ' : 'กระเป๋าเว็บ'} ฿${formatBaht(dueAmount)} จ่ายเลย`}
      </button>
    </div>
  ) : (
    <button
      type="button"
      onClick={() => openAuthModal('เข้าสู่ระบบด้วย Discord เพื่อหักยอดกระเป๋า')}
      className="btn-glow-white w-full min-h-[52px] py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
    >
      เข้าสู่ระบบด้วย Discord
    </button>
  );

  // ติดกล่องที่ body ตรง ๆ ไม่วางไว้ในหน้า เพราะหน้าใต้ main มีแอนิเมชันค้าง
  // transform ไว้ ตัว fixed จะอิงกล่องหน้าแทนจอจริง เลื่อนลงมาเปิดกล่องแล้ว
  // หัวกล่องจะตัดเหนือจอ ติดที่ body กล่องอยู่กลางจอเสมอไม่ว่าหน้าเลื่อนไปไหน
  return createPortal(
    <div
      className="checkout-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={order ? `จ่ายเงินออเดอร์ ${order.ref}` : 'สรุปรายการสั่งซื้อ'}
        tabIndex={-1}
        className="checkout-panel glass-panel-elevated w-full max-w-lg rounded-3xl flex flex-col min-h-0 overflow-hidden outline-none"
      >
        <div className="checkout-head flex-none">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-white">
              {order ? `ออเดอร์ ${order.ref}` : 'สรุปรายการสั่งซื้อ'}
            </h2>
            <p className="text-xs text-zinc-400">
              {order
                ? (activePhone
                  ? `บัญชีรับจ่าย ${formatPhoneDisplay(activePhone)} (ปิดบางส่วนไว้)`
                  : 'ร้านนี้ยังไม่ได้ตั้งเบอร์รับเงิน')
                : 'ตรวจรายการก่อน แล้วค่อยเลือกวิธีจ่ายในขั้นถัดไป'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างจ่ายเงิน"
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
        {orderDurations.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {orderDurations.map((d, i) => (
              <span key={i} className="rounded-full bg-white/[0.06] border border-white/12 px-2 py-0.5 text-[10px] font-semibold text-zinc-200">
                แพ็กใช้งาน {d} วัน
              </span>
            ))}
          </div>
        )}
        </div>

        {/* เนื้อหากลางเลื่อนในกล่องนี้เอง หัวกล่องกับท้ายกล่องอยู่นอกพื้นที่เลื่อน ติดจอตลอด */}
        <div className="checkout-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain">
          <div className="px-5 py-5 sm:px-6">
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

            {fromCart ? (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-2xl bg-white/[0.03] border border-white/10 px-4 py-3 text-xs">
                <span className={appliedCoupon ? 'text-emerald-300' : 'text-zinc-400'}>
                  {couponField.checking
                    ? 'กำลังตรวจคูปอง…'
                    : appliedCoupon
                      ? couponDiscountPreview > 0
                        ? `คูปอง ${appliedCoupon.code} ลด ฿${formatBaht(couponDiscountPreview)}`
                        : `คูปอง ${appliedCoupon.code} ยอดยังไม่ถึงขั้นต่ำ ฿${formatBaht(appliedCoupon.minSpend)} ส่วนลดเลยเป็น ฿0`
                      : 'ยังไม่ได้ใช้คูปอง'}
                </span>
                <span className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      setCartDrawerOpen(true);
                    }}
                    className="btn-glass min-h-[40px] px-4 py-2 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    {appliedCoupon ? 'แก้คูปองในตะกร้า' : 'ใส่คูปองในตะกร้า'}
                  </button>
                  {appliedCoupon && (
                    <button
                      type="button"
                      onClick={() => couponFieldStore.clear()}
                      className="btn-glass min-h-[40px] px-4 py-2 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap text-rose-200"
                    >
                      ถอดคูปอง
                    </button>
                  )}
                </span>
              </div>
            ) : (
              <CouponField subtotal={subtotalPreview} guildShopId={guildShopId || ''} />
            )}

            {!guildShopId && hasServiceItem && netPreview >= 20 && (
              <div className="space-y-2 rounded-2xl bg-white/[0.03] border border-white/10 p-3.5">
                <div className="text-xs font-bold text-white">รูปแบบการจ่ายเงินค่าบริการ</div>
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
                    ? `จ่ายมัดจำวันนี้ ฿${depositInitialPreview.toLocaleString('th-TH')} แล้วจ่ายอีก ฿${Math.max(0, Math.round((netPreview - depositInitialPreview) * 100) / 100).toLocaleString('th-TH')} เมื่อทีมงานส่งของงาน`
                    : 'จ่ายเต็มครั้งเดียว ร้านเริ่มงานและส่งของให้เลย'}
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

              {!guildShopId && (needsEntitlementGuild || hasServiceItem) && (
                <div className="rounded-2xl border border-sky-400/30 bg-sky-500/[0.08] p-3.5 space-y-2.5">
                  <label htmlFor="entitlement-guild" className="block text-xs font-bold text-white">
                    เซิร์ฟเวอร์ที่จะเปิดสิทธิ์{needsEntitlementGuild ? ' (ต้องเลือก)' : ' (ถ้ามี)'}
                  </label>
                  <p className="text-[11px] leading-relaxed text-zinc-300">
                    โควตา AI และงานจัดเซิร์ฟ/การ์ดประกาศผูกกับเซิร์ฟเดียว เลือกไว้ตอนนี้
                    จ่ายครบแล้วเปิดให้เซิร์ฟนี้ทันที ใช้คำสั่ง /ai ใน Discord เซิร์ฟนั้นได้เลย
                  </p>
                  {managedGuilds.length > 0 && (
                    <select
                      id="entitlement-guild"
                      value={effectiveEntitlementGuildId}
                      onChange={e => setEntitlementGuildId(e.target.value)}
                      className="glass-input w-full rounded-2xl px-4 py-2.5 text-xs"
                    >
                      <option value="">— เลือกเซิร์ฟเวอร์ของคุณ —</option>
                      {managedGuilds.map(g => (
                        <option key={g.id} value={g.id}>
                          {g.name}{g.isMain ? ' (เซิร์ฟหลักของร้าน)' : ''} …{g.idTail || g.id.slice(-4)}{g.botPresent === false ? ' (บอทยังไม่อยู่ในเซิร์ฟนี้)' : ''}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="พิมพ์รหัสเซิร์ฟเวอร์เอง"
                      value={entitlementGuildId}
                      onChange={e => setEntitlementGuildId(e.target.value.replace(/[^0-9]/g, ''))}
                      placeholder="ไม่เห็นเซิร์ฟที่ต้องการ พิมพ์รหัสเซิร์ฟเองได้ ตัวเลข 15–22 หลัก"
                      className="glass-input flex-1 min-w-[220px] rounded-2xl px-4 py-2.5 text-xs font-mono"
                    />
                    {auth?.authenticated && (
                      <button
                        type="button"
                        onClick={() => void refreshGuilds()}
                        className="min-h-[44px] px-4 py-2 rounded-full text-xs font-bold border border-white/20 text-white cursor-pointer"
                      >
                        รีเฟรชรายชื่อเซิร์ฟ
                      </button>
                    )}
                  </div>
                  {(auth?.guildDiagnostics || []).length > 0 && (
                    <ul className="space-y-1">
                      {(auth?.guildDiagnostics || []).slice(0, 4).map(d => (
                        <li key={`${d.id}-${d.reasonTh}`} className="text-[11px] leading-relaxed text-amber-200">
                          {d.name ? `${d.name} …${d.idTail || ''} — ` : ''}{d.reasonTh}
                        </li>
                      ))}
                    </ul>
                  )}
                  {!auth?.authenticated && (
                    <p className="text-[11px] text-amber-200">
                      เข้าสู่ระบบ Discord ก่อนจะเลือกเซิร์ฟจากรายการได้เลย ไม่ต้องพิมพ์รหัสเอง
                    </p>
                  )}
                </div>
              )}

              {!guildShopId && (
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-3.5 space-y-2.5">
                  <label className="flex items-center justify-between gap-2 text-xs font-semibold text-white cursor-pointer">
                    <span>ส่งเป็นของขวัญให้เพื่อน</span>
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
                    placeholder="ใส่ ID ผู้รับกรอบ (เว้นว่างได้ ถ้ารับในบัญชีที่ล็อกอินอยู่)"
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
                      placeholder="เช่น discord.gg/ชื่อเซิร์ฟ"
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
              <p>1. ซองอั่งเปา TrueMoney — วางลิงก์ซอง ตรวจยอดให้ทันที</p>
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
                <p className="font-bold text-amber-50">เซิร์ฟนี้ยังไม่ได้ตั้งเบอร์รับเงิน</p>
                <p>จ่ายด้วยสลิปหรือซองอั่งเปาไม่ได้ตอนนี้ เงินต้องเข้าบัญชีของเซิร์ฟนี้อย่างเดียว จะไม่ส่งไปบัญชีร้านหลักแทน แต่เงินในกระเป๋าเซิร์ฟจ่ายได้เลย{auth?.authenticated && guildWalletBalance !== null ? ` ตอนนี้กระเป๋าเซิร์ฟของคุณมี ฿${formatBaht(guildWalletBalance)} กระเป๋าเว็บมี ฿${formatBaht(walletBalance)} โอนข้ามกันได้ในขั้นจ่ายเงิน` : ' เข้าสู่ระบบ Discord ก่อนถึงจะเห็นยอดกระเป๋า'}</p>
                <a href="/admin" className="btn-glass px-4 py-2 rounded-full text-xs font-bold cursor-pointer inline-flex items-center">
                  เจ้าของเซิร์ฟไปตั้งเบอร์รับเงิน
                </a>
                {!guildWalletPayable && (
                  <p className="text-amber-200/80">ยอดกระเป๋ายังไม่พอจ่ายรายการนี้ เติมเงินเข้ากระเป๋าเว็บก่อน หรือแจ้งเจ้าของเซิร์ฟให้ตั้งเบอร์รับเงิน</p>
                )}
              </div>
            )}
          </div>
        ) : !isPartialDeposit && (order.status === 'delivered' || order.status === 'paid') ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-400/35 bg-emerald-500/12 p-4 space-y-2">
              <div className="flex items-center gap-2 text-emerald-200 font-bold text-sm">
                <CheckCircle2 className="w-5 h-5" />
                <span>{order.status === 'delivered' ? 'จ่ายเงินและส่งแล้ว!' : 'จ่ายเงินแล้ว!'}</span>
              </div>
              <p className="text-xs text-emerald-100/85">
                เลขออเดอร์ <span className="font-mono font-bold">{order.ref}</span>
                {order.receiptSecret ? ` · รหัสใบเสร็จ ${order.receiptSecret}` : ''}
              </p>
            </div>

            <EntitlementCard entitlement={order.entitlement} orderRef={order.ref} receiptSecret={order.receiptSecret} onCopy={copyText} />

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
          </div>
        ) : order.status === 'pending_review' ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-amber-400/35 bg-amber-500/12 p-4 space-y-2">
              <div className="flex items-center gap-2 text-amber-200 font-bold text-sm">
                <Clock className="w-5 h-5" />
                <span>รับสลิปแล้ว · รอแอดมินตรวจยอด</span>
              </div>
              <p className="text-xs text-amber-100/85 leading-relaxed">
                เปิดหน้านี้ค้างไว้ ของจะเข้าทันทีที่แอดมินอนุมัติ หรือเอาเลขออเดอร์{' '}
                <strong className="font-mono text-white">{order.ref}</strong>
                {order.receiptSecret ? (
                  <> กับรหัสใบเสร็จ <strong className="font-mono text-white">{order.receiptSecret}</strong></>
                ) : null}{' '}
                มาเช็กทีหลังก็ได้ ไม่ต้องจ่ายซ้ำ
              </p>
            </div>
            <EntitlementCard entitlement={order.entitlement} orderRef={order.ref} receiptSecret={order.receiptSecret} onCopy={copyText} />
          </div>
        ) : (
          <div className="space-y-4">
            {isPartialDeposit && (
              <div className="rounded-2xl border border-amber-400/35 bg-amber-500/12 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2 text-amber-200 font-bold text-xs">
                  <span>จ่ายมัดจำ 50% แล้ว (฿{formatBaht(Number(order.paidAmount || 0))})</span>
                  <span className="font-mono">
                    ค้างจ่าย ฿{formatBaht(Number(order.price - (order.paidAmount || 0)))}
                  </span>
                </div>
                <p className="text-[11px] text-amber-100/85">
                  ทีมงานรับคิวแล้ว จ่ายงวดสุดท้ายด้านล่างได้เลย หรือกลับมาจ่ายทีหลังที่แท็บออเดอร์
                </p>
                {auth?.authenticated && (
                  <button
                    type="button"
                    disabled={paying}
                    onClick={submitWalletBalancePay}
                    className="btn-glass px-4 py-1.5 rounded-full text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    จ่ายงวดสุดท้าย ฿{formatBaht(dueAmount)} ด้วยกระเป๋า
                  </button>
                )}
              </div>
            )}
            <div className="flex items-center justify-between text-xs px-4 py-3 rounded-2xl bg-white/[0.04] border border-white/10">
              <span className="text-zinc-300">
                {order.receiptSecret ? (
                  <>รหัสใบเสร็จ: <strong className="font-mono text-white">{order.receiptSecret}</strong></>
                ) : (
                  'ใบเดิมของคุณ จ่ายต่อได้เลย ไม่ต้องสร้างออเดอร์ใหม่'
                )}
              </span>
              <span className="font-mono tabular-nums font-extrabold text-sm text-white">
                ยอดจ่าย ฿{formatBaht(Number(order.price - (order.paidAmount || 0)))}
              </span>
            </div>

            {orderDeadlineText && (
              <p role="status" className="rounded-2xl border border-amber-400/35 bg-amber-500/12 px-4 py-3 text-xs font-semibold leading-relaxed text-amber-100">
                {orderDeadlineText}
              </p>
            )}

            {/* Detached tactile payment method buttons */}
            <div className="tactile-group w-full grid grid-cols-3 gap-2">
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
              <button
                type="button"
                data-active={payTab === 'wallet'}
                onClick={() => {
                  setPayTab('wallet');
                  if (auth?.authenticated) {
                    void refreshWallet();
                    void loadGuildWalletBalance();
                  }
                }}
                className="tactile-btn w-full py-2 px-2 text-xs font-bold"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>{auth?.authenticated
                  ? guildShopId
                    ? `กระเป๋าเซิร์ฟ (฿${formatBaht(guildWalletBalance ?? 0)})`
                    : `กระเป๋าเว็บ (฿${formatBaht(walletBalance)})`
                  : 'กระเป๋าเงิน'}</span>
              </button>
            </div>

            {payTab === 'voucher' && (
              <div className="space-y-3">
                {!activePhone && (
                  <div className="rounded-2xl border border-amber-400/35 bg-amber-500/12 p-3.5 text-xs text-amber-100 leading-relaxed">
                    {guildShopId
                      ? 'เซิร์ฟนี้ยังไม่ได้ตั้งเบอร์รับเงิน เลยรับซองอั่งเปาไม่ได้ อย่าส่งซองไปบัญชีอื่น จ่ายด้วยกระเป๋าเซิร์ฟแทนได้เลย กดแท็บกระเป๋าเซิร์ฟด้านบน'
                      : 'ร้านยังไม่ได้ตั้งเบอร์รับเงิน เลยยังรับซองอั่งเปาไม่ได้ตอนนี้ จ่ายด้วยยอดกระเป๋าในเว็บแทนได้เลย'}
                  </div>
                )}
                <label htmlFor="checkout-voucher-url" className="block text-xs text-zinc-300">
                  วางลิงก์ซองอั่งเปา TrueMoney{activePhone ? ` (ส่งเข้าเบอร์ ${formatPhoneDisplay(activePhone)} ปิดบางส่วนไว้)` : ''}
                </label>
                <input
                  id="checkout-voucher-url"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="ลิงก์ซองอั่งเปา TrueMoney"
                  aria-invalid={Boolean(voucherError)}
                  aria-describedby={voucherError ? 'checkout-voucher-error' : undefined}
                  value={voucherUrl}
                  onChange={e => { setVoucherUrl(e.target.value); setVoucherError(voucherLinkLiveErrorTh(e.target.value)); }}
                  onBlur={e => { const err = voucherLinkErrorTh(e.target.value, 'ยืนยัน'); if (err) setVoucherError(err); }}
                  placeholder="https://gift.truemoney.com/campaign/?v=..."
                  className="glass-input w-full rounded-full px-4 py-2.5 text-xs"
                />
                {voucherError && (
                  <p id="checkout-voucher-error" role="alert" className="text-xs font-bold text-amber-300">
                    {voucherError}
                  </p>
                )}              </div>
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
                    <p>{promptPayMessage || 'ร้านนี้ยังไม่ได้ตั้งเบอร์รับเงิน เลยยังจ่ายผ่านพร้อมเพย์ไม่ได้'}</p>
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
                  <div className="text-center py-4 text-xs text-zinc-400">กำลังสร้าง QR PromptPay…</div>
                )}

                {promptPayState !== 'unconfigured' && (
                <>
                <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-2xl border border-dashed border-white/25 bg-white/[0.03] hover:bg-white/[0.06] cursor-pointer transition-colors">
                  <input
                    id="checkout-slip-file"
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
                    {scanningSlip ? 'กำลังอ่านคิวอาร์จากสลิป…' : 'อัปโหลดรูปสลิปโอนเงิน'}
                  </span>
                  <span className="text-[11px] text-zinc-400">รองรับไฟล์ภาพ .png / .jpg จากแอปธนาคาร</span>
                </label>

                {slipNoQrFallback && slipProofUrl && (
                  <div className="rounded-2xl border border-amber-400/35 bg-amber-500/12 p-3.5 space-y-2.5">
                    <p className="text-[11px] text-amber-100/90 leading-relaxed">
                      หารหัส QR บนรูปนี้ไม่เจอ (รูปอาจโดนครอปหรือไม่ชัด) แต่อัปโหลดรูปสลิปแล้ว ส่งให้แอดมินตรวจยอดได้เลย
                    </p>                  </div>
                )}

                <details className="rounded-2xl bg-white/[0.025] border border-white/[0.08] p-3">
                  <summary className="text-[11px] text-zinc-400 cursor-pointer select-none">
                    หรือวางโค้ด Mini-QR จากสลิปเอง
                  </summary>
                  <div className="mt-2.5 space-y-2">
                    <input
                      type="text"
                      value={slipRawQr}
                      onChange={e => setSlipRawQr(e.target.value)}
                      placeholder="วางข้อความโค้ด Mini-QR จากสลิปธนาคาร…"
                      className="glass-input w-full rounded-full px-4 py-2 text-xs font-mono"
                    />
                    <button
                      type="button"
                      disabled={paying || !slipRawQr.trim()}
                      onClick={() => submitSlipQr()}
                      className="btn-glass w-full py-2.5 rounded-full text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {paying ? 'กำลังตรวจสลิป…' : `ส่งเช็กสลิป ฿${formatBaht(dueAmount)}`}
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
                    <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 text-xs text-zinc-300 space-y-2">
                      <div className="flex justify-between items-center">
                        <span>{guildShopId ? 'กระเป๋าเซิร์ฟนี้ ใช้จ่ายใบนี้' : 'กระเป๋าเว็บของคุณ'}</span>
                        <strong className="font-mono text-sm text-emerald-300 tabular-nums">
                          ฿{formatBaht(guildShopId ? (guildWalletBalance ?? 0) : walletBalance)}
                        </strong>
                      </div>
                      {guildShopId && (
                        <div className="flex justify-between items-center text-zinc-400">
                          <span>กระเป๋าเว็บ โอนเข้ามาได้ โอนกลับไม่ได้</span>
                          <strong className="font-mono tabular-nums">฿{formatBaht(walletBalance)}</strong>
                        </div>
                      )}
                    </div>
                    {(guildShopId ? (guildWalletBalance ?? 0) : walletBalance) < dueAmount && (
                      <p className="text-[11px] text-amber-200">
                        {guildShopId && walletBalance > 0
                          ? 'ยอดกระเป๋าเซิร์ฟยังไม่พอ โอนจากกระเป๋าเว็บเข้ามาก่อน แล้วกดหักกระเป๋าเซิร์ฟจ่ายได้เลย ไม่ต้องรอเบอร์รับเงิน'
                          : 'ยอดในกระเป๋ายังไม่พอกับยอดที่ต้องจ่าย เติมเงินก่อน หรือจ่ายด้วยซองอั่งเปา/PromptPay แทนได้เลย'}
                      </p>
                    )}                  </>
                ) : (
                  <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2.5 text-xs text-zinc-300">
                    <p>กระเป๋าเงินผูกกับบัญชี Discord เข้าสู่ระบบก่อนถึงจะเห็นยอดและหักจ่ายได้</p>                  </div>
                )}
              </div>
            )}
          </div>
        )}
          </div>
        </div>

        <div className="checkout-foot flex-none">{footerAction}</div>
      </div>
    </div>,
    document.body
  );
}
