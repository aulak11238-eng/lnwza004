import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Heart,
  ShoppingBag,
  Wallet,
  X,
  ArrowLeft,
  ArrowRight,
  Gift,
  CheckCircle2,
  LayoutGrid,
  Sparkles,
  BadgeCheck,
  Download,
  RefreshCw,
  Trash2,
  Clock,
  Star,
  Cloud,
  MessageSquareHeart,
  Eye,
  Play,
  Image as ImageIcon,
  Headphones,
  Flame,
  ShieldCheck,
  Gamepad2,
  Share2,
  Upload,
  Bell,
  BellRing,
  CalendarCheck,
  Crown,
  Megaphone,
  AlertCircle,
  Layers,
  CreditCard,
  KeyRound,
  Cpu,
  Server,
  MessageSquare,
  Zap
} from 'lucide-react';
import { formatPhoneDisplay, useApp } from '../context/AppContext';
import type {
  CartItem,
  CheckinStatus,
  LoyaltyProfile,
  ReferralProfile,
  SiteConfig,
  StockProduct,
  StorePublicStats,
  UserRoleGrant,
  WarrantyClaim,
  WebOrder,
  XmDecosProduct
} from '../types';
const CheckoutModal = lazy(() => import('../components/CheckoutModal').then(m => ({ default: m.CheckoutModal })));
const ArcadeHubModal = lazy(() => import('../components/ArcadeHubModal').then(m => ({ default: m.ArcadeHubModal })));
const MemberCardModal = lazy(() => import('../components/MemberCardModal').then(m => ({ default: m.MemberCardModal })));
const BundleBuilderModal = lazy(() => import('../components/BundleBuilderModal').then(m => ({ default: m.BundleBuilderModal })));
const DiscordPreviewModal = lazy(() => import('../components/DiscordPreviewModal').then(m => ({ default: m.DiscordPreviewModal })));
import { LiveEventBanner } from '../components/LiveEventBanner';
const HomeDemo = lazy(() => import('../components/HomeDemo').then(m => ({ default: m.HomeDemo })));
const GrowthHub = lazy(() => import('../components/GrowthHub').then(m => ({ default: m.GrowthHub })));
const FreeLibrary = lazy(() => import('../components/FreeLibrary').then(m => ({ default: m.FreeLibrary })));
import { PricingCompare } from '../components/PricingCompare';
import { EntitlementCard } from '../components/EntitlementCard';
const CreatorOsPanel = lazy(() => import('../components/CreatorOsPanel').then(m => ({ default: m.CreatorOsPanel })));
import { SafetyProof } from '../components/SafetyProof';
import { BRAND_AVATAR_URL, BRAND_COVER_URL } from '../utils/brand';
import { FreeImage } from '../components/FreeImage';
import { AnimatedEmoji } from '../components/AnimatedEmoji';
import { TICKET_PANEL_IMAGE_URL, cardImageUrl } from '../../lib/freeImages.js';
import { getProductVisualMeta, resolveProductImage, type ProductVisualKind } from '../utils/productMedia';
import { formatBaht } from '../utils/money';
import { recordShopFunnel } from '../utils/shopFunnel';
import { RenewalCenter } from '../components/RenewalCenter';
import { SERVER_TEMPLATE_COUNT } from '../utils/templateStats';
import { downloadReceiptImage } from '../utils/receiptCanvas';
import { loadRecentOrderRefs, removeRecentOrderRef, saveRecentOrderRef, type SavedRecentOrder } from '../utils/recentOrders';
import { isPayableOrder, orderDueAmount, orderPayPath, parseOrderPayLink, paymentDeadlineTextTh, sortOrdersForHistory, voucherLinkErrorTh, voucherLinkLiveErrorTh } from '../utils/orderPay';
import { uploadImageFile } from '../utils/imageUpload';
import { formatFlashCountdownText } from '../utils/engagement';
import {
  getCloudBoundDiscordId,
  isCloudSessionMatchingDiscord
} from '../utils/cloudBinding';

// Firebase โหลดเฉพาะเมื่อผูกคลาวด์ไว้แล้วหรือผู้ใช้กดเชื่อม/สำรอง/ดึงข้อมูล
// เปิดหน้าร้านเฉย ๆ ไม่ต้องแบกโค้ดคลาวด์ไปด้วย
type CloudModule = typeof import('../lib/firebase');
let cloudModulePromise: Promise<CloudModule> | null = null;
function loadCloud(): Promise<CloudModule> {
  cloudModulePromise ??= import('../lib/firebase');
  return cloudModulePromise;
}
interface CloudUserLike {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}
// @ts-expect-error -- lib/storeView.js เป็น pure JS ยังไม่มี type declarations
import { parseReviewStats, productFromStorePath } from '../../lib/storeView.js';

type StoreTab = 'catalog' | 'orders';

function myEntitlementOrders(orders: WebOrder[]): WebOrder[] {
  const seen = new Set<string>();
  return [...orders]
    .filter(o => o.entitlement && !o.isTest && (o.status === 'paid' || o.status === 'delivered'))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .filter(o => {
      const e = o.entitlement!;
      if (e.missingGuild) return true;
      const key = `${e.guildId}:${e.ai ? 'ai' : e.productIds.join('+')}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
type CategoryFilter = 'all' | 'digital' | 'service' | 'ai' | 'decos';
type DecosTypeFilter = 'all' | 'avatar_decoration' | 'nameplate' | 'profile_effect' | 'bundle';

interface StoreReviewItem {
  id: number;
  orderRef: string;
  authorName: string;
  productTitle: string;
  rating: number;
  comment: string;
  createdAt: string;
}

const DECOS_TYPE_FILTERS: { id: DecosTypeFilter; label: string }[] = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'avatar_decoration', label: 'กรอบอวาตาร์' },
  { id: 'nameplate', label: 'ป้ายชื่อ' },
  { id: 'profile_effect', label: 'พื้นหลังโปรไฟล์' },
  { id: 'bundle', label: 'บันเดิล' }
];

const SHOWCASE_TEMPLATES = [
  {
    id: 'shop',
    title: '✦ ━━ 『 ร้านค้าพรีเมียม & ตั๋วอัตโนมัติ 』 ━━ ✦',
    detail: 'กรอบ Unicode 『 』 จัดหมวดหน้าร้าน ห้องรีวิว ตั๋วเปิดบิล คำอธิบายห้อง และห้องแจ้งยอดแอดมิน',
    badge: '5 หมวด · 12 ห้อง · 5 ยศ'
  },
  {
    id: 'community',
    title: '♡ · 「 คอมมูนิตี้คาเฟ่ & นั่งชิล 」 · ♡',
    detail: 'สไตล์ละมุน 「 」 พร้อมห้องแนะนำตัว ห้องมีม ลานเพลง Lofi และโต๊ะนั่งคุยแยกชัดเจน',
    badge: '4 หมวด · 13 ห้อง · 5 ยศ'
  },
  {
    id: 'gaming',
    title: '【 แคลนเกม & Esports 5v5 】',
    detail: 'กรอบคม 【 】 แยกตารางซ้อม Scrim, หาตี้ LFG, ห้องเสียง Squad Alpha/Bravo และห้องโค้ช',
    badge: '4 หมวด · 13 ห้อง · 5 ยศ'
  }
];

// แพ็ก AI ใช้ภาพสำรองร่วมกัน เลยแยกแต่ละแพ็กด้วยสีทับบาง ๆ กับป้ายชื่อระดับ
const AI_PACK_PALETTES = [
  'from-rose-500/30 via-fuchsia-500/12 to-transparent',
  'from-sky-500/30 via-indigo-500/12 to-transparent',
  'from-amber-400/30 via-orange-500/12 to-transparent',
  'from-emerald-400/28 via-teal-500/12 to-transparent',
  'from-violet-500/30 via-purple-500/12 to-transparent'
];
function aiPackVisual(product: { id: string; title: string }): { tint: string; label: string } {
  const key = `${product.id} ${product.title}`.toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  const tint = AI_PACK_PALETTES[hash % AI_PACK_PALETTES.length];
  if (/ultra|flagship|premium|pro\b|โปร/.test(key)) return { tint, label: 'แพ็ก Pro' };
  if (/starter|basic|เริ่มต้น|ทดลอง/.test(key)) return { tint, label: 'AI เริ่มต้น' };
  if (/quota|credit|token|เครดิต|โควตา/.test(key)) return { tint, label: 'เครดิต AI' };
  if (/chat|คุย|ตอบ/.test(key)) return { tint, label: 'AI ตอบแชท' };
  return { tint, label: 'แพ็ก AI' };
}

function ProductTypeIcon({ kind, className = 'w-6 h-6' }: { kind: ProductVisualKind; className?: string }) {
  switch (kind) {
    case 'ai-pro':
      return <Crown className={className} />;
    case 'ai-starter':
      return <Zap className={className} />;
    case 'ai-credit':
      return <Cpu className={className} />;
    case 'ai-chat':
      return <MessageSquare className={className} />;
    case 'server':
      return <Server className={className} />;
    case 'card-set':
      return <Sparkles className={className} />;
    default:
      return <KeyRound className={className} />;
  }
}

const ORDER_STATUS_THAI: Record<string, string> = {
  pending_payment: 'รอจ่ายเงิน',
  pending_review: 'รอตรวจสลิป',
  paid: 'จ่ายแล้ว',
  delivered: 'ส่งของแล้ว',
  cancelled: 'ยกเลิกแล้ว'
};

const SERVICE_STATUS_THAI: Record<string, { label: string; cls: string }> = {
  queued: { label: 'รอรับคิวงาน', cls: 'bg-zinc-500/20 text-zinc-200 border-white/15' },
  in_progress: { label: 'กำลังทำอยู่', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/30' },
  completed: { label: 'งานเสร็จสมบูรณ์', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30' }
};

const PRODUCT_INCLUDES: Record<string, string[]> = {
  nitro_promo_pack: [
    'รับรหัสหรือลิงก์ใช้งานทันทีเมื่อยอดจ่ายเข้าแล้ว',
    'เช็กประวัติและเปิดดูคีย์ย้อนหลังได้ตลอดจากเลขออเดอร์',
    'จ่ายสะดวกทั้งซองอั่งเปา TrueMoney, สลิปโอนเงิน และกระเป๋าเงิน'
  ],
  studio_card_set: [
    'แต่งการ์ดประกาศ กฎร้าน และแบนเนอร์ได้ครบในหน้าเดียว',
    'กดส่งตรงเข้าห้อง Discord ผ่านบอทหรือลิงก์ Webhook ของร้านคุณ',
    'กลับมาแก้ข้อความ สีการ์ด และปุ่มกดใหม่ได้ตลอดเวลา'
  ],
  server_pro_bundle: [
    'จัดโครงห้องแชท ห้องเสียง และหมวดหมู่ให้พร้อมใช้งานจริง',
    'เปิดระบบต้อนรับสมาชิกใหม่ ห้องเปิด Ticket และร้านขายยศในตัว',
    'ตั้งชื่อบอท สีบทบาท และเบอร์รับเงินแยกเฉพาะเซิร์ฟของคุณได้เอง'
  ]
};

// ข้อความย่อสำหรับแสดงบนการ์ดหน้าร้านเท่านั้น (2 บรรทัดจบประโยค ไม่แก้ข้อมูลจริงในฐานข้อมูล)
const CARD_SHORT_DESCRIPTIONS: Record<string, string> = {
  plan_pro_30d: 'AI 100,000 โทเคน/เดือน ใช้ได้ 3 เซิร์ฟ เทมเพลต 20 ชิ้น ลดร้าน 3%',
  plan_studio_30d: 'AI 500,000 โทเคน/เดือน ใช้ได้ 10 เซิร์ฟ เทมเพลต 100 ชิ้น คิว VIP',
  nitro_promo_pack: 'ส่งโค้ดทันทีหลังชำระ แถมคูปองต้อนรับและไกด์จัดหน้าร้าน',
  studio_card_set: 'การ์ดประกาศ 6 ห้อง พร้อมแบนเนอร์ 1200×400 แก้ได้ 1 รอบ',
  server_pro_bundle: 'จัดหมวด ห้อง ยศสีอัตโนมัติ พร้อมกันป่วน Audit Log และ Ticket',
  ai_starter_50k: 'เปิดใช้ /ai ในเซิร์ฟ โควตา 50,000 โทเคน/เดือน รีเซ็ตทุก 30 วัน',
  ai_pro_250k: 'ใช้ได้ 250,000 โทเคนต่อเดือน ตอบครั้งละยาวกว่าแพ็กฟรี',
  ai_ultra_1m: 'จัดเซิร์ฟ Pro การ์ด 6 ห้อง แบนเนอร์ และ AI 1 ล้านโทเคน/เดือน'
};

function getCardShortDescription(product: { id: string; description?: string }): string {
  if (CARD_SHORT_DESCRIPTIONS[product.id]) return CARD_SHORT_DESCRIPTIONS[product.id];
  const raw = String(product.description || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  if (raw.length <= 72) return raw;
  const segments = raw.split(/\s*[•·|]\s*/).map(s => s.trim()).filter(Boolean);
  if (segments.length > 1) {
    let acc = segments[0];
    for (let i = 1; i < segments.length; i++) {
      const next = `${acc} · ${segments[i]}`;
      if (next.length > 72) break;
      acc = next;
    }
    return acc;
  }
  const cut = raw.slice(0, 72);
  const lastSpace = cut.lastIndexOf(' ');
  return lastSpace > 36 ? cut.slice(0, lastSpace) : cut;
}

export function StorePage() {
  const {
    auth,
    authChecked,
    navigate,
    openGuildShop,
    addToCart,
    addCustomToCart,
    clearCart,
    cart,
    favorites,
    toggleFavorite,
    walletBalance,
    walletPhone: ctxWalletPhone,
    walletTransactions,
    refreshWallet,
    applyWalletBalance,
    openAuthModal,
    setCartDrawerOpen,
    pendingCartCheckout,
    clearPendingCartCheckout,
    pendingSearchFocus,
    consumeSearchFocus,
    arcadeOpen,
    setArcadeOpen,
    savedCoupons,
    addSavedCoupon,
    removeSavedCoupon,
    cleanupDeadSavedCoupons,
    setSelectedGuildId,
    showToast
  } = useApp();

  const [products, setProducts] = useState<StockProduct[]>([]);
  const [decosProducts, setDecosProducts] = useState<XmDecosProduct[]>([]);
  const [decosLoading, setDecosLoading] = useState(false);
  const [decosError, setDecosError] = useState('');
  const [stats, setStats] = useState<StorePublicStats>({
    completedOrders: 0,
    totalProducts: 0,
    guildsConfigured: 0
  });
  const [storePhone, setStorePhone] = useState(ctxWalletPhone || '');
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<StoreTab>('catalog');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [decosTypeFilter, setDecosTypeFilter] = useState<DecosTypeFilter>('all');
  const [decosCollectionFilter, setDecosCollectionFilter] = useState<string>('all');
  const [previewDecos, setPreviewDecos] = useState<XmDecosProduct | null>(null);
  const [previewAnimated, setPreviewAnimated] = useState(true);
  const [query, setQuery] = useState('');

  const [detailProduct, setDetailProduct] = useState<StockProduct | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutItems, setCheckoutItems] = useState<CartItem[]>([]);
  const [checkoutCoupon, setCheckoutCoupon] = useState('');
  const [checkoutFromCart, setCheckoutFromCart] = useState(false);
  // ออเดอร์ใบเดิมที่กดจ่ายต่อจากหน้าเช็กออเดอร์ เปิดหน้าจ่ายใบนั้นตรง ๆ
  const [resumeOrder, setResumeOrder] = useState<WebOrder | null>(null);
  const [resumeSecret, setResumeSecret] = useState('');

  const [guideOpen, setGuideOpen] = useState(false);
  const [showHomeExtras, setShowHomeExtras] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [myOrders, setMyOrders] = useState<WebOrder[]>([]);
  const [myOrdersLoading, setMyOrdersLoading] = useState(false);
  const [myOrdersLoaded, setMyOrdersLoaded] = useState(false);
  // โหลดประวัติพลาดหรือโหลดได้บางส่วน ต้องบอกตรง ๆ ไม่สรุปว่าไม่มีออเดอร์
  const [myOrdersError, setMyOrdersError] = useState('');
  const [myOrdersPartial, setMyOrdersPartial] = useState(false);
  // เลขรอบโหลดประวัติ สลับบัญชีแล้วคำตอบรอบเก่าที่มาช้าห้ามทับประวัติบัญชีใหม่
  const myOrdersReqRef = useRef(0);
  const [recentOrders, setRecentOrders] = useState<SavedRecentOrder[]>(() => loadRecentOrderRefs());
  const [lookupRef, setLookupRef] = useState('');
  const [lookupSecret, setLookupSecret] = useState('');
  const [lookupResult, setLookupResult] = useState<WebOrder | null>(null);
  const [loyaltyProfile, setLoyaltyProfile] = useState<LoyaltyProfile | null>(null);
  const [topupVoucher, setTopupVoucher] = useState('');
  const [topupVoucherError, setTopupVoucherError] = useState('');
  const [topupBusy, setTopupBusy] = useState(false);
  // เดินเวลาไว้โชว์เวลาเหลือก่อนเส้นตายจ่ายในประวัติ/ผลเช็กออเดอร์
  const [deadlineNowMs, setDeadlineNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (tab !== 'orders') return;
    setDeadlineNowMs(Date.now());
    const timer = window.setInterval(() => setDeadlineNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [tab]);

  const [reviews, setReviews] = useState<StoreReviewItem[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [coverLoaded, setCoverLoaded] = useState(false);
  const [reviewStats, setReviewStats] = useState<{ totalReviews: number; averageRating: number }>({
    totalReviews: 0,
    averageRating: 0
  });
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [revOrderRef, setRevOrderRef] = useState('');
  const [revSecret, setRevSecret] = useState('');
  const [revAuthor, setRevAuthor] = useState('');
  const [revRating, setRevRating] = useState(5);
  const [revComment, setRevComment] = useState('');
  const [revSubmitting, setRevSubmitting] = useState(false);

  const [cloudUser, setCloudUser] = useState<CloudUserLike | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);

  const [savedGameCoupon, setSavedGameCoupon] = useState('');
  const [memberCardOpen, setMemberCardOpen] = useState(false);
  const [bundleOpen, setBundleOpen] = useState(false);
  const [discordPreviewId, setDiscordPreviewId] = useState<string | null>(null);
  const [referralProfile, setReferralProfile] = useState<ReferralProfile | null>(null);
  const [myClaims, setMyClaims] = useState<WarrantyClaim[]>([]);
  const [claimOrder, setClaimOrder] = useState<WebOrder | null>(null);
  const [claimReason, setClaimReason] = useState('');
  const [claimProofUrl, setClaimProofUrl] = useState('');
  const [claimUploading, setClaimUploading] = useState(false);
  const [claimSubmitting, setClaimSubmitting] = useState(false);
  const [payingBalanceRef, setPayingBalanceRef] = useState('');
  const [siteConfig, setSiteConfig] = useState<SiteConfig | null>(null);
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);
  const [checkinStatus, setCheckinStatus] = useState<CheckinStatus | null>(null);
  const [checkinBusy, setCheckinBusy] = useState(false);
  const [myRoles, setMyRoles] = useState<UserRoleGrant[]>([]);
  const [restockAlertIds, setRestockAlertIds] = useState<string[]>([]);
  const [restockBusyId, setRestockBusyId] = useState('');
  const [myOrderStatusFilter, setMyOrderStatusFilter] = useState<'all' | 'active' | 'done' | 'simulated'>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/stock');
      const data = await res.json();
      if (data?.ok) {
        setProducts(Array.isArray(data.products) ? data.products : []);
        // ร้านถอดเบอร์ออกต้องล้างเบอร์เก่าบนจอด้วย ไม่ค้างเบอร์เดิมให้โอนผิดบัญชี
        setStorePhone(data.walletPhone ? String(data.walletPhone) : '');
        if (data.stats) {
          setStats({
            completedOrders: Number(data.stats.completedOrders || 0),
            totalProducts: Number(data.stats.totalProducts || 0),
            guildsConfigured: Number(data.stats.guildsConfigured || 0)
          });
        }
      }
    } catch {
      showToast('โหลดรายการสินค้าไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const fetchDecosCatalog = useCallback(async (searchQuery = '') => {
    setDecosLoading(true);
    setDecosError('');
    try {
      const q = searchQuery.trim();
      const url = q ? `/api/xm/products?q=${encodeURIComponent(q)}&limit=24` : '/api/xm/catalog';
      const res = await fetch(url);
      const data = await res.json();
      if (!data?.ok) {
        setDecosProducts([]);
        setDecosError(data?.message || 'คลังกรอบโปรไฟล์ยังต่อไม่ได้ตอนนี้');
        return;
      }
      const list: XmDecosProduct[] = q
        ? Array.isArray(data.products)
          ? data.products
          : []
        : Array.isArray(data.newProducts) && data.newProducts.length > 0
          ? data.newProducts
          : Array.isArray(data.popularProducts)
            ? data.popularProducts
            : [];
      setDecosProducts(list);
    } catch {
      setDecosProducts([]);
      setDecosError('โหลดรายการกรอบโปรไฟล์ไม่ได้ตอนนี้');
    } finally {
      setDecosLoading(false);
    }
  }, []);

  const fetchMyOrders = useCallback(async () => {
    const reqSeq = ++myOrdersReqRef.current;
    const isCurrentReq = () => myOrdersReqRef.current === reqSeq;
    if (!auth?.authenticated) {
      setMyOrders([]);
      setMyOrdersLoaded(false);
      setMyOrdersError('');
      setMyOrdersPartial(false);
      setLoyaltyProfile(null);
      setReferralProfile(null);
      setMyClaims([]);
      setCheckinStatus(null);
      setMyRoles([]);
      return;
    }
    setMyOrdersLoading(true);
    // ประวัติออเดอร์แยกโหลดเดี่ยวและโชว์ทันทีที่ตอบ ไม่รอข้อมูลเสริมอีก
    // ห้าตัว ตัวใดพังก็ไม่ทิ้งประวัติที่โหลดสำเร็จไปด้วย
    const ordersTask = fetch('/api/store/my-orders', { credentials: 'include', cache: 'no-store' })
      .then(async r => ({ status: r.status, data: await r.json().catch(() => null) }))
      .then(({ status, data }) => {
        if (!isCurrentReq()) return;
        if (data?.ok && Array.isArray(data.orders)) {
          // คำตอบเซิร์ฟเวอร์รอบเดียวห้ามลบใบค้างจ่ายที่เครื่องนี้พิสูจน์
          // ความเป็นเจ้าของแล้ว (มีรหัสใบเสร็จเก็บไว้) ออกจากประวัติ
          // ใบพวกนั้นจะถูกดึงสถานะล่าสุดซ้ำจากตัวรวมใบในเครื่องต่อเอง
          setMyOrders(prev => {
            const serverRefs = new Set(data.orders.map((o: WebOrder) => o.ref));
            const kept = prev.filter(o => !serverRefs.has(o.ref)
              && o.receiptSecret && !o.isTest && isPayableOrder(o));
            return kept.length ? [...kept, ...data.orders] : data.orders;
          });
          setMyOrdersLoaded(true);
          setMyOrdersError('');
          setMyOrdersPartial(Boolean(data.partial));
        } else {
          // โหลดพลาดเก็บใบเดิมที่เคยเห็นไว้ และบอกว่าโหลดไม่สำเร็จ
          // เดิมเงียบแล้วหน้าจอสรุปเองว่าบัญชีนี้ยังไม่มีออเดอร์
          setMyOrdersError(
            status === 401
              ? 'เซสชันล็อกอินหมดอายุ เข้าสู่ระบบ Discord อีกครั้งแล้วประวัติจะกลับมา'
              : 'โหลดประวัติออเดอร์ไม่สำเร็จตอนนี้ ออเดอร์ของคุณยังอยู่ กดลองอีกครั้งได้เลย'
          );
        }
      })
      .catch(() => {
        if (!isCurrentReq()) return;
        setMyOrdersError('โหลดประวัติออเดอร์ไม่สำเร็จตอนนี้ ออเดอร์ของคุณยังอยู่ กดลองอีกครั้งได้เลย');
      })
      .finally(() => { if (isCurrentReq()) setMyOrdersLoading(false); });
    const extra = (url: string) => fetch(url, { credentials: 'include' })
      .then(r => r.json().catch(() => null)).catch(() => null);
    const [loyData, refData, clData, chkData, roleData] = await Promise.all([
      extra('/api/store/loyalty'),
      extra('/api/store/referral'),
      extra('/api/store/warranty-claims'),
      extra('/api/store/checkin'),
      extra('/api/store/my-roles')
    ]);
    if (loyData?.ok) setLoyaltyProfile(loyData as LoyaltyProfile);
    if (refData?.ok && refData.profile) setReferralProfile(refData.profile as ReferralProfile);
    if (clData?.ok && Array.isArray(clData.claims)) setMyClaims(clData.claims);
    if (chkData?.ok) setCheckinStatus(chkData as CheckinStatus);
    if (roleData?.ok && Array.isArray(roleData.roles)) setMyRoles(roleData.roles);
    await ordersTask;
  }, [auth?.authenticated, auth?.user?.id]);

  // จ่ายในหน้าจ่ายเงินแล้วประวัติต้องขยับทันที ไม่รอปิดหน้าต่างหรือโหลดใหม่
  const mergeMyOrder = useCallback((order: WebOrder) => {
    if (!order?.ref) return;
    setMyOrders(prev => {
      const found = prev.some(o => o.ref === order.ref);
      const next = found
        ? prev.map(o => (o.ref === order.ref ? { ...o, ...order } : o))
        : [order, ...prev];
      return next;
    });
    setMyOrdersLoaded(true);
  }, []);

  const fetchSiteAndAlerts = useCallback(async () => {
    try {
      const [siteRes, alertRes] = await Promise.all([
        fetch('/api/store/site-config'),
        fetch('/api/store/restock-alerts', { credentials: 'include' })
      ]);
      const siteData = await siteRes.json();
      const alertData = await alertRes.json();
      if (siteData?.ok && siteData.config) setSiteConfig(siteData.config as SiteConfig);
      if (alertData?.ok && Array.isArray(alertData.productIds)) setRestockAlertIds(alertData.productIds);
    } catch {}
  }, []);

  const fetchReviews = useCallback(async () => {
    setReviewsLoading(true);
    try {
      const res = await fetch('/api/store/reviews?limit=9');
      const data = await res.json();
      if (data?.ok) {
        setReviews(Array.isArray(data.reviews) ? data.reviews : []);
        setReviewStats(parseReviewStats(data));
      }
    } catch {
    } finally {
      setReviewsLoading(false);
    }
  }, []);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const refCode = String(params.get('ref') || '').trim().toUpperCase();
      if (refCode && /^[A-Z0-9-]{4,20}$/.test(refCode)) {
        localStorage.setItem('meovv_ref_code', refCode);
      }
    } catch {}
    fetchCatalog();
    fetchReviews();
    fetchSiteAndAlerts();
  }, [fetchCatalog, fetchReviews, fetchSiteAndAlerts]);

  // เปิดดูรายละเอียดสินค้า = ขั้นแรกของตัวเลข funnel ฝั่งเว็บ
  const viewedProductRef = useRef('');
  useEffect(() => {
    const id = detailProduct?.id || '';
    if (!id || viewedProductRef.current === id) return;
    viewedProductRef.current = id;
    recordShopFunnel('view_product', id);
  }, [detailProduct?.id]);

  // เปิดลิงก์สินค้าตรง (/store/<ชื่อ>-<รหัส>) ต้องเจอสินค้าตัวนั้นเลย ไม่ใช่หน้ารวมเฉย ๆ
  const [deepLinkDone, setDeepLinkDone] = useState(false);
  useEffect(() => {
    if (deepLinkDone || !products.length) return;
    setDeepLinkDone(true);
    const found = productFromStorePath(window.location.pathname, products);
    if (found) setDetailProduct(found);
  }, [deepLinkDone, products]);

  useEffect(() => {
    const hasActiveTimer = products.some(p => p.flashSaleActive && Boolean(p.flashSaleEndsAt));
    if (!hasActiveTimer) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [products]);

  useEffect(() => {
    const activeDiscordId = auth?.authenticated && auth?.user?.id ? String(auth.user.id) : '';
    // ไม่เคยเชื่อมคลาวด์ในเครื่องนี้ ไม่ต้องโหลด Firebase เลย
    if (!getCloudBoundDiscordId()) {
      setCloudUser(null);
      return;
    }
    let unsub: (() => void) | undefined;
    let cancelled = false;
    void loadCloud().then(cloud => {
      if (cancelled) return;
      unsub = cloud.subscribeCloudAuth(st => {
        if (!st.user) {
          setCloudUser(null);
          return;
        }
        const boundId = getCloudBoundDiscordId();
        if (!boundId || boundId !== activeDiscordId) {
          // บัญชีคลาวด์ไม่ตรงกับ Discord ปัจจุบัน ตัดออกกันข้อมูลข้ามบัญชี
          setCloudUser(null);
          void cloud.signOutGoogleCloud().catch(() => {});
          return;
        }
        setCloudUser(st.user);
      });
    }).catch(() => {});
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [auth?.authenticated, auth?.user?.id]);

  useEffect(() => {
    setMyOrders([]);
    setMyOrdersLoaded(false);
    setMyOrdersError('');
    setMyOrdersPartial(false);
    setLookupResult(null);
    setMyClaims([]);
    setMyRoles([]);
    setRecentOrders(loadRecentOrderRefs());
  }, [auth?.user?.id]);

  useEffect(() => {
    if (tab === 'catalog' && category === 'decos' && siteConfig?.showDecos) {
      const timer = window.setTimeout(() => {
        fetchDecosCatalog(query);
      }, query ? 260 : 0);
      return () => window.clearTimeout(timer);
    }
  }, [tab, category, query, fetchDecosCatalog, siteConfig?.showDecos]);

  useEffect(() => {
    if (tab === 'orders') {
      fetchMyOrders();
      refreshWallet();
      setRecentOrders(loadRecentOrderRefs());
      // ตัวกรองค้างจากรอบก่อนห้ามซ่อนใบค้างจ่ายจริง เปิดแท็บออเดอร์
      // เมื่อไรเห็นทั้งหมดก่อนเสมอ ใบจ่ายต่ออยู่บนสุดอยู่แล้ว
      setMyOrderStatusFilter('all');
    }
  }, [tab, fetchMyOrders, refreshWallet]);

  useEffect(() => {
    if (!lookupResult?.ref) return;
    if (lookupResult.status === 'delivered' || lookupResult.status === 'cancelled') return;
    const qs = lookupSecret.trim() ? `?secret=${encodeURIComponent(lookupSecret.trim())}` : '';
    const es = new EventSource(`/api/store/orders/${encodeURIComponent(lookupResult.ref)}/stream${qs}`, {
      withCredentials: true
    });
    const onOrderUpdate = (ev: MessageEvent) => {
      try {
        const nextOrder = JSON.parse(ev.data) as WebOrder;
        setLookupResult(prev => {
          if (prev && prev.status !== nextOrder.status && (nextOrder.status === 'delivered' || nextOrder.status === 'paid')) {
            showToast(`ออเดอร์ ${nextOrder.ref} อัปเดตสถานะแล้ว!`, 'success');
            fetchMyOrders();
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
  }, [lookupResult?.ref, lookupResult?.status, lookupSecret, showToast, fetchMyOrders]);

  useEffect(() => {
    if (!pendingCartCheckout || !pendingCartCheckout.items.length) return;
    setCheckoutItems(pendingCartCheckout.items);
    setCheckoutCoupon(pendingCartCheckout.couponCode || savedGameCoupon);
    setCheckoutFromCart(true);
    setResumeOrder(null);
    setResumeSecret('');
    setCheckoutOpen(true);
    clearPendingCartCheckout();
  }, [pendingCartCheckout, savedGameCoupon, clearPendingCartCheckout]);

  useEffect(() => {
    if (!pendingSearchFocus) return;
    setTab('catalog');
    const rafId = window.requestAnimationFrame(() => {
      const input = document.getElementById('store-search-input') as HTMLInputElement | null;
      if (input) {
        input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        input.focus();
      }
      consumeSearchFocus();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [pendingSearchFocus, consumeSearchFocus]);

  const decosCollections = useMemo(() => {
    const set = new Set<string>();
    for (const item of decosProducts) {
      if (item.collection) set.add(item.collection);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [decosProducts]);

  const decosCollectionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of decosProducts) {
      if (item.collection) counts.set(item.collection, (counts.get(item.collection) || 0) + 1);
    }
    return counts;
  }, [decosProducts]);

  const filteredDecosProducts = useMemo(() => {
    return decosProducts.filter(item => {
      if (decosTypeFilter !== 'all' && item.type !== decosTypeFilter) return false;
      if (decosCollectionFilter !== 'all' && item.collection !== decosCollectionFilter) return false;
      return true;
    });
  }, [decosProducts, decosTypeFilter, decosCollectionFilter]);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter(p => {
      if (category !== 'all' && p.category !== category) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.badge.toLowerCase().includes(q)
      );
    });
  }, [products, category, query]);

  const favoriteProducts = useMemo(() => {
    const favoriteIds = new Set(favorites);
    return products.filter(p => favoriteIds.has(p.id));
  }, [products, favorites]);

  const handleSubmitReview = async () => {
    if (!revOrderRef.trim() || !revComment.trim()) {
      showToast('กรอกเลขออเดอร์กับข้อความรีวิวหน่อย', 'warn');
      return;
    }
    setRevSubmitting(true);
    try {
      const res = await fetch('/api/store/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          orderRef: revOrderRef.trim(),
          receiptSecret: revSecret.trim(),
          authorName: revAuthor.trim(),
          rating: revRating,
          comment: revComment.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'ส่งรีวิวไม่สำเร็จ', 'error');
        return;
      }
      if (cloudUser?.uid && cloudUser.emailVerified && data.review) {
        void loadCloud().then(cloud => cloud.syncStoreReviewToCloud(cloudUser.uid, {
          orderRef: data.review.orderRef,
          authorName: data.review.authorName,
          productTitle: data.review.productTitle,
          rating: data.review.rating,
          comment: data.review.comment
        })).catch(() => {});
      }
      showToast('ขอบคุณสำหรับรีวิวของคุณ!', 'success');
      setReviewModalOpen(false);
      setRevOrderRef('');
      setRevSecret('');
      setRevComment('');
      await fetchReviews();
    } catch {
      showToast('ส่งรีวิวไม่สำเร็จ', 'error');
    } finally {
      setRevSubmitting(false);
    }
  };

  const handleCloudConnect = async () => {
    setCloudSyncing(true);
    try {
      const user = await (await loadCloud()).signInWithGoogleCloud(auth?.user?.id || '');
      showToast(`เชื่อมบัญชีเก็บใบเสร็จ (${user.email}) แล้ว`, 'success');
    } catch {
      showToast('เชื่อมบัญชีเก็บใบเสร็จไม่สำเร็จ', 'error');
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleCloudBackupOrders = async () => {
    if (!cloudUser?.uid) return;
    if (auth?.authenticated && !isCloudSessionMatchingDiscord(auth?.user?.id)) {
      showToast('บัญชีคลาวด์ไม่ตรงกับ Discord ตอนนี้ เชื่อมต่อใหม่หน่อย', 'warn');
      await loadCloud().then(cloud => cloud.signOutGoogleCloud()).catch(() => {});
      return;
    }
    setCloudSyncing(true);
    try {
      const merged = [
        ...myOrders.map(o => ({
          orderRef: o.ref,
          title: o.title,
          category: (o.category || 'stock') as 'vip' | 'digital' | 'service' | 'ai' | 'decos' | 'stock',
          price: Number(o.price || 0),
          status: (['pending_payment', 'pending_review', 'paid', 'delivered', 'cancelled'].includes(o.status)
            ? o.status
            : 'pending_payment') as 'pending_payment' | 'pending_review' | 'paid' | 'delivered' | 'cancelled',
          receiptSecret: o.receiptSecret || 'CLOUDORDER1',
          discordUserId: auth?.user?.id || ''
        })),
        ...recentOrders.map(r => ({
          orderRef: r.ref,
          title: r.title,
          category: 'stock' as const,
          price: Number(r.price || 0),
          status: 'paid' as const,
          receiptSecret: r.receiptSecret || 'CLOUDORDER1',
          discordUserId: auth?.user?.id || ''
        }))
      ].filter(x => x.receiptSecret && x.receiptSecret.length >= 8);

      const unique = new Map(merged.map(m => [m.orderRef, m]));
      for (const item of unique.values()) {
        await (await loadCloud()).syncSavedOrderToCloud(cloudUser.uid, item);
      }
      showToast(`สำรองใบเสร็จ ${unique.size} รายการขึ้นคลาวด์แล้ว`, 'success');
    } catch {
      showToast('สำรองใบเสร็จขึ้นคลาวด์ไม่สำเร็จ', 'error');
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleCloudRestoreOrders = async () => {
    if (!cloudUser?.uid) return;
    if (auth?.authenticated && !isCloudSessionMatchingDiscord(auth?.user?.id)) {
      showToast('บัญชีคลาวด์ไม่ตรงกับ Discord ตอนนี้ เชื่อมต่อใหม่หน่อย', 'warn');
      await loadCloud().then(cloud => cloud.signOutGoogleCloud()).catch(() => {});
      return;
    }
    setCloudSyncing(true);
    try {
      const cloudList = await (await loadCloud()).fetchCloudSavedOrders(cloudUser.uid);
      for (const item of cloudList) {
        saveRecentOrderRef({
          ref: item.orderRef,
          receiptSecret: item.receiptSecret,
          title: item.title,
          price: item.price,
          createdAt: new Date().toISOString()
        });
      }
      setRecentOrders(loadRecentOrderRefs());
      showToast(`ดึงใบเสร็จจากคลาวด์ ${cloudList.length} รายการแล้ว`, 'success');
    } catch {
      showToast('ดึงใบเสร็จจากคลาวด์ไม่สำเร็จ', 'error');
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleInstantBuy = (p: StockProduct) => {
    setDetailProduct(null);
    const activePrice = Number(p.effectivePrice ?? p.price ?? 0);
    setCheckoutItems([
      {
        productId: p.id,
        title: p.title,
        category: p.category,
        price: activePrice,
        image: resolveProductImage(p.id, p.image, p.category),
        qty: 1
      }
    ]);
    setCheckoutCoupon(savedGameCoupon);
    setCheckoutFromCart(false);
    setResumeOrder(null);
    setResumeSecret('');
    setCheckoutOpen(true);
  };

  // ลิงก์ต่ออายุจากข้อความเตือนใน Discord: /store?renew=plan_pro_30d&guild=…
  // หยิบแพ็กเดิมเข้าหน้าจ่ายและเลือกเซิร์ฟเดิมให้เลย กดจ่ายต่อได้ทันที
  // สิทธิ์นับต่อจากวันหมดเดิมฝั่งเซิร์ฟเวอร์ ไม่ขาดช่วง
  const [renewLinkDone, setRenewLinkDone] = useState(false);
  useEffect(() => {
    if (renewLinkDone || !products.length) return;
    const params = new URLSearchParams(window.location.search);
    const renewId = String(params.get('renew') || '').trim();
    if (!renewId) { setRenewLinkDone(true); return; }
    if (!['plan_pro_30d', 'plan_studio_30d'].includes(renewId)) { setRenewLinkDone(true); return; }
    const product = products.find(p => p.id === renewId);
    if (!product) return;
    setRenewLinkDone(true);
    const guildId = String(params.get('guild') || '').trim();
    if (/^\d{15,22}$/.test(guildId)) setSelectedGuildId(guildId);
    showToast(`ต่ออายุ ${product.title} ให้เซิร์ฟเดิม สิทธิ์นับต่อจากวันหมดเดิม ไม่ขาดช่วง`, 'success');
    handleInstantBuy(product);
    // ทำครั้งเดียวตอนเปิดลิงก์ ค่าที่ใช้เป็นค่าตั้งต้นของรอบนี้
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renewLinkDone, products]);

  const resolveDecosPrice = (item: XmDecosProduct): number =>
    Number(item.salePrice ?? item.price ?? 0);

  const resolveDecosImage = (item: XmDecosProduct): string =>
    item.image || item.motionUrl || item.thumbUrl || item.assetUrl || BRAND_COVER_URL;

  const handleInstantBuyDecos = (item: XmDecosProduct) => {
    setCheckoutItems([
      {
        productId: item.id,
        source: 'decos',
        title: item.nameTh || item.name,
        category: 'decos',
        price: resolveDecosPrice(item),
        image: resolveDecosImage(item),
        qty: 1
      }
    ]);
    setCheckoutCoupon(savedGameCoupon);
    setCheckoutFromCart(false);
    setResumeOrder(null);
    setResumeSecret('');
    setCheckoutOpen(true);
  };

  const handleAddDecosToCart = (item: XmDecosProduct) => {
    setCartDrawerOpen(true);
    addCustomToCart({
      productId: item.id,
      source: 'decos',
      title: item.nameTh || item.name,
      category: 'decos',
      price: resolveDecosPrice(item),
      image: resolveDecosImage(item)
    });
  };

  const handlePayDepositBalance = async (orderRef: string) => {
    setPayingBalanceRef(orderRef);
    try {
      const res = await fetch(`/api/store/orders/${encodeURIComponent(orderRef)}/pay-balance`, {
        method: 'POST',
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'จ่ายงวดสุดท้ายไม่สำเร็จ', 'error');
        return;
      }
      await Promise.all([fetchMyOrders(), refreshWallet()]);
      showToast(`จ่ายงวดสุดท้ายออเดอร์ ${orderRef} แล้ว`, 'success');
    } catch {
      showToast('จ่ายงวดสุดท้ายไม่สำเร็จ', 'error');
    } finally {
      setPayingBalanceRef('');
    }
  };

  const handleUploadClaimProof = async (file: File | null) => {
    if (!file) return;
    setClaimUploading(true);
    const out = await uploadImageFile(file, 'claim');
    setClaimUploading(false);
    if (!out.ok || !out.url) {
      showToast(out.error || 'อัปโหลดรูปไม่สำเร็จ', 'error');
      return;
    }
    setClaimProofUrl(out.url);
    showToast('แนบภาพหลักฐานแล้ว', 'success');
  };

  const handleSubmitWarrantyClaim = async () => {
    if (!claimOrder || claimReason.trim().length < 4) {
      showToast('เขียนเหตุผลเคลมอย่างน้อย 4 ตัวอักษรหน่อย', 'warn');
      return;
    }
    setClaimSubmitting(true);
    try {
      const res = await fetch('/api/store/warranty-claims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          orderRef: claimOrder.ref,
          receiptSecret: claimOrder.receiptSecret || '',
          reason: claimReason.trim(),
          proofUrl: claimProofUrl.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'ส่งคำขอเคลมไม่สำเร็จ', 'error');
        return;
      }
      showToast('ส่งคำขอเคลมแล้ว', 'success');
      setClaimOrder(null);
      setClaimReason('');
      setClaimProofUrl('');
      await fetchMyOrders();
    } catch {
      showToast('ส่งคำขอเคลมไม่สำเร็จ', 'error');
    } finally {
      setClaimSubmitting(false);
    }
  };

  const performLookupOrder = async (
    refInput: string,
    secretInput: string,
    opts: { quiet?: boolean; mergeOnly?: boolean } = {}
  ): Promise<WebOrder | null> => {
    if (!refInput.trim()) return null;
    try {
      const qs = secretInput.trim() ? `?secret=${encodeURIComponent(secretInput.trim())}` : '';
      const res = await fetch(`/api/store/orders/${encodeURIComponent(refInput.trim().toUpperCase())}${qs}`, {
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (!opts.mergeOnly) setLookupResult(null);
        if (!opts.quiet) {
          showToast(data?.error || 'ไม่พบออเดอร์หรือรหัสใบเสร็จไม่ถูกต้อง', 'warn');
        }
        return null;
      }
      if (!opts.mergeOnly) setLookupResult(data.order);
      // เปิดลิงก์ตรงแล้วใบเป็นของบัญชีที่ล็อกอินอยู่ รวมเข้าประวัติทันที
      // ใบสร้างแบบไม่ล็อกอินหรือซื้อด้วยบัญชีอื่น แต่เครื่องนี้มีรหัสใบเสร็จ
      // เก็บไว้ ก็รวมเข้าประวัติพร้อมป้ายบอกที่มา จะได้เห็นใบค้างจ่าย
      // กับปุ่มจ่ายต่อใบเดิม ไม่ต้องค้นเลขเองทุกครั้งที่เปิดหน้านี้
      if (data.order?.ownerMatch) mergeMyOrder(data.order as WebOrder);
      else if (data.order?.authorized && secretInput.trim()) {
        mergeMyOrder({
          ...(data.order as WebOrder),
          channelTh: (data.order as WebOrder).channelTh || 'ใบที่บันทึกไว้ในเครื่องนี้',
          receiptSecret: secretInput.trim()
        });
      }
      return data.order as WebOrder;
    } catch {
      if (!opts.quiet) showToast('ค้นหาออเดอร์ไม่สำเร็จ', 'error');
      return null;
    }
  };

  // กดจ่ายต่อ: เปิดหน้าจ่ายเงินด้วยออเดอร์ใบเดิม ไม่สร้างใบใหม่
  // ออเดอร์ยศของเซิร์ฟส่งรหัสเซิร์ฟไปด้วย เงินเข้ากระเป๋าเซิร์ฟนั้นเหมือนเดิม
  const openResumePay = (order: WebOrder, secret = '') => {
    setResumeOrder(order);
    setResumeSecret(secret.trim());
    setCheckoutItems([]);
    setCheckoutCoupon('');
    setCheckoutFromCart(false);
    setCheckoutOpen(true);
  };

  const handleLookupOrder = async () => {
    await performLookupOrder(lookupRef, lookupSecret);
  };

  // ใบที่เครื่องนี้บันทึกเลขกับรหัสใบเสร็จไว้ แต่ประวัติบัญชีไม่เห็น
  // (สร้างแบบไม่ล็อกอิน หรือซื้อด้วยบัญชีอื่น) ดึงมาโชว์ในประวัติให้เอง
  // ครั้งเดียวต่อบัญชีต่อใบ เซิร์ฟเวอร์ตรวจรหัสใบเสร็จก่อนคืนข้อมูลเสมอ
  const recentMergeTriedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (tab !== 'orders' || !auth?.authenticated || !myOrdersLoaded) return;
    // ใบเข้าประวัติแล้วล้างตัวจำไว้ โหลดประวัติรอบหน้าถ้าใบหายไป
    // เพราะคำตอบจากเซิร์ฟเวอร์ทับรายการ จะได้ดึงกลับมาโชว์อีกครั้ง
    for (const item of recentOrders) {
      if (myOrders.some(o => o.ref === item.ref)) {
        recentMergeTriedRef.current.delete(`${auth.user?.id || ''}:${item.ref}`);
      }
    }
    const missing = recentOrders.filter(item =>
      item.ref && item.receiptSecret && !myOrders.some(o => o.ref === item.ref));
    for (const item of missing) {
      const key = `${auth.user?.id || ''}:${item.ref}`;
      if (recentMergeTriedRef.current.has(key)) continue;
      recentMergeTriedRef.current.add(key);
      void performLookupOrder(item.ref, item.receiptSecret, { quiet: true, mergeOnly: true });
    }
    // performLookupOrder อ่านค่าปัจจุบันของรอบนี้พอ ไม่ต้องผูกเป็นตัวกระตุ้นซ้ำ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, auth?.authenticated, auth?.user?.id, myOrdersLoaded, myOrders, recentOrders]);

  // ลิงก์จ่ายจาก Discord/ห้องส่งของ: /store?tab=orders&order=MV-…
  // เดิมหน้าร้านไม่อ่านค่านี้เลย กดลิงก์จ่ายแล้วไปโผล่หน้ารวมสินค้า
  // ตอนนี้เปิดแท็บออเดอร์ ค้นใบนั้นให้ และถ้ายังรอจ่ายก็เปิดหน้าจ่ายต่อเลย
  // รหัสใบเสร็จหยิบจากที่เครื่องนี้เคยบันทึกไว้ หรือที่แผงเช็กออเดอร์ฝากไว้
  // ชั่วคราวในแท็บเดียวกัน ไม่เคยอยู่ในลิงก์
  const [payLinkDone, setPayLinkDone] = useState(false);
  const payLinkTriedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (payLinkDone) return;
    setPayLinkDone(true);
    const { tab: linkTab, orderRef } = parseOrderPayLink(window.location.search);
    if (!linkTab) return;
    setTab('orders');
    if (!orderRef) return;
    setLookupRef(orderRef);
    let secret = '';
    try {
      secret = sessionStorage.getItem(`meovv_resume_secret_${orderRef}`) || '';
      sessionStorage.removeItem(`meovv_resume_secret_${orderRef}`);
    } catch {}
    if (!secret) {
      secret = loadRecentOrderRefs().find(item => item.ref === orderRef)?.receiptSecret || '';
    }
    if (secret) setLookupSecret(secret);
    void (async () => {
      const order = await performLookupOrder(orderRef, secret, { quiet: true });
      if (order && !order.isTest && isPayableOrder(order)) {
        openResumePay(order, secret);
      } else if (!order) {
        showToast(
          `ออเดอร์ ${orderRef} ใส่รหัสใบเสร็จด้านล่าง หรือเข้าสู่ระบบบัญชีที่สั่งซื้อ แล้วกดจ่ายต่อได้เลย`,
          'warn'
        );
      }
    })();
    // ทำครั้งเดียวตอนเปิดหน้า ค่าที่ใช้เป็นค่าตั้งต้นของรอบนี้
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payLinkDone]);

  // เปิดลิงก์จ่ายตอนยังไม่ล็อกอินหรือประวัติยังโหลดไม่เสร็จ รอบแรกค้นใบ
  // ไม่เจอเพราะยังไม่มีสิทธิ์ ล็อกอินเสร็จหรือประวัติโหลดครบต้องลองค้น
  // ใบเดิมอีกครั้งเอง ไม่ปล่อยให้ใบค้างจ่ายหายจากประวัติเฉย ๆ
  useEffect(() => {
    if (!payLinkDone || tab !== 'orders') return;
    const { orderRef } = parseOrderPayLink(window.location.search);
    if (!orderRef) return;
    if (!auth?.authenticated && !myOrdersLoaded) return;
    const key = `${auth?.user?.id || 'guest'}:${orderRef}:${myOrdersLoaded ? 'loaded' : 'auth'}`;
    if (payLinkTriedRef.current.has(key)) return;
    payLinkTriedRef.current.add(key);
    if (myOrders.some(o => o.ref === orderRef)) return;
    let secret = '';
    try {
      const recent = loadRecentOrderRefs().find(item => item.ref === orderRef);
      secret = recent?.receiptSecret || '';
    } catch {}
    void performLookupOrder(orderRef, secret, { quiet: true, mergeOnly: true });
    // performLookupOrder อ่านค่าปัจจุบันของรอบนี้พอ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payLinkDone, tab, auth?.authenticated, auth?.user?.id, myOrdersLoaded, myOrders]);

  const handleTopupWallet = async () => {
    if (!auth?.authenticated) {
      openAuthModal('เข้าสู่ระบบ Discord ก่อนเติมเงินเข้ากระเป๋า');
      return;
    }
    const linkError = voucherLinkErrorTh(topupVoucher, 'เติมเงิน');
    if (linkError) {
      // ช่องว่าง/ลิงก์ผิดรูปแบบเตือนใต้ช่องทันที ไม่เงียบ ไม่ยิงไปเซิร์ฟเวอร์
      // ไม่หักเงิน ไม่สร้างรายการเติม และซองยังไม่ถูกใช้
      setTopupVoucherError(linkError);
      showToast(linkError, 'warn');
      document.getElementById('wallet-topup-voucher')?.focus();
      return;
    }
    setTopupVoucherError('');
    setTopupBusy(true);
    try {
      const res = await fetch('/api/store/wallet/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ voucherUrl: topupVoucher.trim() })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        // คำเตือนจากเซิร์ฟเวอร์ค้างใต้ช่องด้วย ไม่หายไปกับข้อความชั่วคราว
        setTopupVoucherError(data?.error || 'เติมเงินไม่สำเร็จ');
        showToast(data?.error || 'เติมเงินไม่สำเร็จ', 'error');
      } else {
        setTopupVoucher('');
        await refreshWallet();
        showToast(data.messageTh || (data.duplicate
          ? `ซองนี้เติมเข้ากระเป๋าไปแล้ว ฿${data.amountReceived} ไม่ได้เติมซ้ำ`
          : `เงินเข้าจริงแล้ว เติมเข้ากระเป๋า ฿${data.amountReceived} ใช้ซื้อของในหน้าร้านได้เลย`), 'success');
      }
    } catch {
      showToast('เติมเงินไม่สำเร็จ', 'error');
    } finally {
      setTopupBusy(false);
    }
  };

  const handleClaimCheckin = async () => {
    if (!auth?.authenticated) {
      openAuthModal('เข้าสู่ระบบ Discord เพื่อรับโบนัสเช็กอินรายวัน');
      return;
    }
    setCheckinBusy(true);
    try {
      const res = await fetch('/api/store/checkin', {
        method: 'POST',
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'เช็กอินไม่สำเร็จ', 'warn');
        return;
      }
      setCheckinStatus(data as CheckinStatus);
      // ยอดบนแถบเมนูเปลี่ยนทันทีตามยอดจริงที่เซิร์ฟเวอร์ส่งกลับมา
      applyWalletBalance(data.balance);
      await refreshWallet();
      showToast(
        `เช็กอินวันที่ ${data.streak} สำเร็จ! รับโบนัส +฿${data.rewardAmount} เข้ากระเป๋าแล้ว`,
        'success'
      );
    } catch {
      showToast('เช็กอินไม่สำเร็จ', 'error');
    } finally {
      setCheckinBusy(false);
    }
  };

  const handleToggleRestockAlert = async (product: StockProduct) => {
    if (!auth?.authenticated) {
      openAuthModal(`เข้าสู่ระบบ Discord เพื่อรับแจ้งเตือน DM ทันทีที่ "${product.title}" เติมสต็อก`);
      return;
    }
    setRestockBusyId(product.id);
    try {
      const res = await fetch('/api/store/restock-alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ productId: product.id })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'ตั้งแจ้งเตือนไม่สำเร็จ', 'error');
        return;
      }
      setRestockAlertIds(Array.isArray(data.productIds) ? data.productIds : []);
      showToast(
        data.subscribed
          ? `เปิดแจ้งเตือน DM เมื่อ "${product.title}" เติมสต็อกแล้ว`
          : `ปิดการแจ้งเตือน "${product.title}" แล้ว`,
        'success'
      );
    } catch {
      showToast('ตั้งแจ้งเตือนไม่สำเร็จ', 'error');
    } finally {
      setRestockBusyId('');
    }
  };

  // หยิบลงตะกร้าแล้วเปิดลิ้นชักตะกร้าให้เห็นยอดทันที อยู่หน้าเดิมต่อได้
  const addAndOpenCart = (product: StockProduct) => {
    addToCart(product);
    setCartDrawerOpen(true);
  };

  // ปุ่มกลับหัวหน้าร้าน: มีหน้าเดิมในเว็บนี้ให้กลับไปก่อน เปิดมาตรง ๆ
  // ไม่มีประวัติในเว็บก็อยู่หน้าแรก (หน้าร้านคือหน้าแรก) เลื่อนขึ้นบนสุด
  const goBackFromStore = () => {
    const cameFromThisSite =
      Boolean(window.history.state?.route) ||
      document.referrer.startsWith(window.location.origin);
    if (window.history.length > 1 && cameFromThisSite) {
      window.history.back();
      return;
    }
    navigate('store');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToCatalog = () => {
    const el = document.getElementById('store-catalog-section');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ตัวเลขหัวหน้า: อันไหนยังเป็นศูนย์ไม่โชว์ ใช้จำนวนเทมเพลตบนหน้านี้แทน
  const heroStats: { value: string; label: string }[] = [
    ...(stats.totalProducts > 0 || products.length > 0
      ? [{ value: String(stats.totalProducts || products.length), label: 'สินค้าพร้อมขาย' }]
      : []),
    ...(stats.completedOrders > 0
      ? [{ value: String(stats.completedOrders), label: 'ออเดอร์สำเร็จ' }]
      : []),
    ...(stats.guildsConfigured > 0
      ? [{ value: String(stats.guildsConfigured), label: 'เซิร์ฟเวอร์ที่ใช้บอท' }]
      : []),
    { value: String(SERVER_TEMPLATE_COUNT), label: 'เทมเพลตเซิร์ฟให้ลองจัด' },
    ...(reviewStats.totalReviews > 0
      ? [
          {
            value: `${reviewStats.averageRating.toFixed(1)}/5`,
            label: `จากรีวิวผู้ซื้อจริง ${reviewStats.totalReviews.toLocaleString('th-TH')} รายการ`
          }
        ]
      : [])
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 pt-1 sm:pt-4 md:pt-7 pb-24 md:pb-16 space-y-2 sm:space-y-5 md:space-y-7">
      {/* มือถือมีแถบเมนูล่างกับโลโก้บนสุดอยู่แล้ว ซ่อนปุ่มย้อนกลับ สินค้าจะได้ขึ้นจอแรก */}
      <div className="hidden sm:block">
        <button
          type="button"
          onClick={goBackFromStore}
          className="btn-glass inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 py-2 text-[13px] font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-300"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>ย้อนกลับ</span>
        </button>
      </div>

      {siteConfig?.announcement && !announcementDismissed && (
        <div className="rounded-2xl bg-white/[0.06] border border-white/15 px-4 py-2 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Megaphone className="w-3.5 h-3.5 text-rose-300 shrink-0" />
            <span className="text-zinc-100 truncate">{siteConfig.announcement}</span>
            {siteConfig.promoCouponCode && (
              <button
                type="button"
                onClick={async () => {
                  addSavedCoupon({
                    code: siteConfig.promoCouponCode,
                    label: 'โค้ดโปรโมชั่นหน้าร้าน',
                    source: 'promo'
                  });
                  try {
                    await navigator.clipboard.writeText(siteConfig.promoCouponCode);
                    showToast(`คัดลอกและบันทึกโค้ด ${siteConfig.promoCouponCode} ลงกระเป๋าคูปองแล้ว`, 'success');
                  } catch {
                    showToast(`บันทึกโค้ด ${siteConfig.promoCouponCode} ลงกระเป๋าคูปองแล้ว`, 'success');
                  }
                }}
                className="btn-glass px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold text-emerald-200 shrink-0 cursor-pointer"
              >
                โค้ด {siteConfig.promoCouponCode}
              </button>
            )}
            {siteConfig.promoCouponCode && siteConfig.promoCoupon && (
              <span className="text-[11px] text-zinc-300 shrink-0">
                {siteConfig.promoCoupon.discountType === 'percent'
                  ? `ลด ${siteConfig.promoCoupon.discountValue}%`
                  : `ลด ฿${formatBaht(siteConfig.promoCoupon.discountValue)}`}
                {siteConfig.promoCoupon.minSpend > 0
                  ? ` เมื่อสั่งขั้นต่ำ ฿${formatBaht(siteConfig.promoCoupon.minSpend)}`
                  : ' ไม่มีขั้นต่ำ'}
                {siteConfig.promoCoupon.discountType === 'percent' && siteConfig.promoCoupon.maxDiscount > 0
                  ? ` ลดสูงสุด ฿${formatBaht(siteConfig.promoCoupon.maxDiscount)}`
                  : ''}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setAnnouncementDismissed(true)}
            aria-label="ปิดประกาศหน้าร้าน"
            className="inline-flex w-9 h-9 -mr-1.5 items-center justify-center rounded-full text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {siteConfig?.maintenanceMode && (
        <div className="rounded-2xl bg-amber-500/12 border border-amber-400/30 px-4 py-3 flex items-center gap-2.5 text-xs text-amber-100">
          <AlertCircle className="w-4 h-4 text-amber-300 shrink-0" />
          <span>{siteConfig.maintenanceMessage}</span>
        </div>
      )}

      {/* ส่วนหัวหน้าแรก: วางบนพื้นตรง ๆ ไม่มีกล่องซ้อน ลดปุ่มที่แย่งกัน */}
      <section className="luma-hero relative pt-1 sm:pt-8 pb-3 sm:pb-7">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Left: Headline, Primary CTA & Quiet Search */}
          <div className="lg:col-span-7 space-y-2 sm:space-y-5">
            <div className="space-y-1.5 sm:space-y-3">
              <p className="star-chip max-sm:px-2.5 max-sm:py-0.5 max-sm:text-[11px]">
                ร้าน meovv · ขายของและเครื่องมือสำหรับ Discord
              </p>
              <h1 className="text-[25px] sm:text-[48px] lg:text-[52px] font-extrabold leading-[1.22] sm:leading-[1.2] tracking-tight text-white [text-wrap:balance]">
                บอกแบบที่อยากได้
                <br />
                ได้เซิร์ฟ Discord{' '}
                <span className="aurora-text whitespace-nowrap">
                  พร้อมขาย
                </span>
              </h1>
              <p className="text-[13px] sm:text-base text-zinc-300 leading-snug sm:leading-relaxed max-w-lg line-clamp-2 sm:line-clamp-none">
                บอกว่าอยากได้เซิร์ฟแบบไหน ระบบจัดห้อง ยศ และร้านให้ดูตัวอย่างก่อนสร้าง กดยืนยันเองได้ ย้อนกลับได้
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 sm:gap-x-5 gap-y-2 sm:gap-y-3 sm:pt-1">
              <button
                type="button"
                onClick={() => navigate('builder')}
                className="btn-aurora min-h-[44px] sm:min-h-[48px] px-5 sm:px-6 py-2.5 sm:py-3 rounded-full text-sm font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4" />
                <span>เริ่มจัดเซิร์ฟฟรี</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={scrollToCatalog}
                className="min-h-[44px] px-1 text-sm font-semibold text-zinc-200 hover:text-white underline decoration-white/25 underline-offset-4 cursor-pointer whitespace-nowrap"
              >
                ดูสินค้าทั้งหมด
              </button>
            </div>
            <p className="text-[11px] text-zinc-400">
              ลองจัดฟรีก่อน ไม่ต้องสมัคร<span className="hidden sm:inline"> · เห็นรายการที่จะสร้างก่อนกดยืนยัน · ย้อนกลับได้</span> ·{' '}
              <button
                type="button"
                onClick={() => setGuideOpen(true)}
                className="font-semibold text-zinc-300 underline underline-offset-4 hover:text-white cursor-pointer"
              >
                วิธีใช้งาน
              </button>
            </p>

            {/* ช่องค้นหาเรียบ ๆ ไม่แย่งปุ่มหลัก */}
            <div className="flex items-center border border-white/20 bg-[#0a0c1e]/60 backdrop-blur-md rounded-full p-1 pl-4 max-w-md shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] focus-within:border-emerald-300/60 focus-within:shadow-[0_0_0_3px_rgba(110,231,200,0.16)] transition-[border-color,box-shadow]">
              <Search className="w-4 h-4 text-zinc-400 shrink-0 mr-2.5" />
              <input
                id="store-search-input"
                type="search"
                value={query}
                onChange={e => {
                  setQuery(e.target.value);
                  if (tab !== 'catalog') setTab('catalog');
                }}
                placeholder="ค้นหาสินค้า คีย์ หรือบริการ…"
                aria-label="ค้นหาสินค้า คีย์ หรือบริการ"
                autoComplete="off"
                className="w-full min-w-0 bg-transparent border-0 outline-none text-sm text-white placeholder:text-zinc-400 py-1 sm:py-2 pr-2"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-full text-xs font-semibold text-zinc-300 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
                >
                  ล้าง
                </button>
              )}
            </div>

            {query.trim() && (
              <p className="text-xs text-zinc-300" role="status">
                {loading
                  ? 'กำลังค้นหา…'
                  : filteredProducts.length > 0
                    ? `พบ ${filteredProducts.length} รายการสำหรับ "${query.trim()}"`
                    : `ไม่พบ "${query.trim()}" ลองคำอื่น เช่น คีย์ แพ็ก AI จัดเซิร์ฟ`}
              </p>
            )}
          </div>

          {/* ภาพปกฝั่งขวา ไม่มีกล่องทับด้านล่าง มือถือซ่อนไว้ก่อน สินค้าจะได้ขึ้นมาเร็ว */}
          <div className="hidden sm:block lg:col-span-5">
            <div className="hero-cover-placeholder relative rounded-[24px] overflow-hidden border border-white/20 aspect-[1200/630] flex items-center justify-center shadow-[0_28px_60px_rgba(2,3,12,0.55)]">
              {!coverLoaded && (
                <div aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                  <img src={BRAND_AVATAR_URL} alt="" className="h-16 w-16 rounded-2xl animate-pulse" />
                  <span className="text-xs font-semibold text-zinc-200">กำลังโหลดภาพแมว…</span>
                </div>
              )}
              <FreeImage
                src={BRAND_COVER_URL}
                alt="แมวอยู่หน้าฉากกาแล็กซี"
                width={1200}
                height={630}
                fetchPriority="high"
                onLoad={() => setCoverLoaded(true)}
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${coverLoaded ? 'opacity-100' : 'opacity-0'}`}
              />
              <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-[#07081a]/85 via-transparent to-[#07081a]/20" />
              {/* พัดการ์ดชุดลูมาดริฟต์ ภาพจริงจากทะเบียนภาพ กดไปเปิดซองได้ */}
              <button
                type="button"
                onClick={() => navigate('activity')}
                aria-label="ไปเกมการ์ดลูมาดริฟต์ เปิดซองสะสมการ์ดเมืองลอยฟ้า"
                className="hero-card-fan relative z-10 flex w-full items-end justify-center gap-2 px-6 pt-4 pb-11 cursor-pointer"
              >
                <FreeImage src={cardImageUrl('aurora_pha')} alt="" width={600} height={840} loading="lazy" className="fan-card w-24 aspect-[5/7] object-cover" />
                <FreeImage src={cardImageUrl('luma_prao')} alt="" width={600} height={840} className="fan-card w-28 aspect-[5/7] object-cover" />
                <FreeImage src={cardImageUrl('port_legend')} alt="" width={600} height={840} loading="lazy" className="fan-card w-24 aspect-[5/7] object-cover" />
              </button>
              <span className="star-chip absolute bottom-3 left-3 z-10">การ์ดลูมาดริฟต์ · เปิดซองสะสมได้เลย</span>
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-zinc-400">
              <span>วางโครงเซิร์ฟเวอร์ฟรีก่อน ไม่ต้องสมัครสมาชิก</span>
              <button
                type="button"
                onClick={() => navigate('studio')}
                className="font-semibold text-zinc-200 hover:text-white underline decoration-white/25 underline-offset-4 cursor-pointer whitespace-nowrap"
              >
                ลองแต่งการ์ด
              </button>
            </div>
          </div>
        </div>

        {/* ตัวเลขสำคัญแบบเรียบ ไม่มีกรอบซ้อน */}
        <div
          className="hidden sm:flex flex-wrap items-center gap-x-8 gap-y-4 pt-6 mt-7 border-t border-white/[0.12]"
          aria-busy={loading}
        >
          {loading ? (
            <>
              {[1, 2, 3].map(n => (
                <div key={n} aria-hidden="true">
                  <div className="skeleton-block h-6 w-16" />
                </div>
              ))}
              <span className="sr-only">กำลังโหลดข้อมูลร้าน…</span>
            </>
          ) : (
            heroStats.map(stat => (
              <div key={stat.label} className="min-w-0">
                <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-white">
                  {stat.value}
                </div>
                <div className="text-xs text-zinc-400 mt-0.5">{stat.label}</div>
              </div>
            ))
          )}

          <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
            {auth?.authenticated ? (
              <>
                {storePhone && (
                  <span
                    className="text-xs text-zinc-300 inline-flex items-center gap-1.5"
                    title="เบอร์รับเงินปิดบางส่วนไว้ จ่ายผ่าน QR ในหน้าจ่ายเงินเท่านั้น"
                  >
                    <span className="text-zinc-400">เบอร์รับเงิน</span>
                    <span className="font-mono tabular-nums font-semibold text-white">{formatPhoneDisplay(storePhone)}</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setTab('orders')}
                  className="px-3.5 py-2 rounded-full border border-emerald-400/25 bg-emerald-500/10 text-xs inline-flex items-center gap-1.5 text-emerald-200 hover:bg-emerald-500/15 cursor-pointer"
                >
                  <Wallet className="w-3.5 h-3.5 text-emerald-300" />
                  <span className="font-mono tabular-nums font-semibold">
                    {authChecked ? `กระเป๋า ฿${formatBaht(walletBalance)}` : 'กระเป๋า …'}
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setTab('orders')}
                className="text-xs font-semibold text-zinc-300 hover:text-white underline decoration-white/25 underline-offset-4 cursor-pointer"
              >
                เช็กออเดอร์ด้วยรหัสใบเสร็จ
              </button>
            )}
          </div>
        </div>
      </section>

      <LiveEventBanner siteConfig={siteConfig} />

      {/* หมวดสินค้าและรายการสินค้า อยู่ต่อจากส่วนหัวทันที */}
      {/* แถบหมวดหมู่แบบเส้นใต้ อ่านง่าย ไม่แย่งปุ่มสั่งซื้อ */}
      <div id="store-catalog-section" className="flex flex-row items-end justify-between gap-2 sm:gap-3 border-b border-white/10 scroll-mt-20">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto chip-row pr-6" role="tablist" aria-label="หมวดหมู่สินค้า">
          {[
            { id: 'all' as CategoryFilter, label: `ทั้งหมด${loading ? '' : ` (${products.length} รายการ)`}` },
            { id: 'digital' as CategoryFilter, label: 'คีย์ดิจิทัล' },
            { id: 'service' as CategoryFilter, label: 'บริการ Discord' },
            { id: 'ai' as CategoryFilter, label: 'AI เซิร์ฟเวอร์' },
            ...(siteConfig?.showDecos ? [{ id: 'decos' as CategoryFilter, label: 'กรอบโปรไฟล์' }] : [])
          ].map(item => {
            const active = tab === 'catalog' && category === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setTab('catalog');
                  setCategory(item.id);
                }}
                className={`relative shrink-0 px-3 sm:px-3.5 py-2.5 sm:py-3 text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-gradient-to-r from-pink-400 to-violet-400"
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setTab(tab === 'orders' ? 'catalog' : 'orders')}
          className={`relative shrink-0 px-3 sm:px-3.5 py-2.5 sm:py-3 text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
            tab === 'orders' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          ออเดอร์และกระเป๋าเงิน
          {tab === 'orders' && (
            <span
              aria-hidden="true"
              className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-gradient-to-r from-pink-400 to-violet-400"
            />
          )}
        </button>
      </div>

      {tab === 'catalog' ? (
        category === 'decos' ? (
          !siteConfig?.showDecos ? (
            <div className="glass-panel rounded-[26px] p-10 text-center space-y-4">
              <p className="text-sm font-bold text-white">หมวดกรอบโปรไฟล์ปิดอยู่แป๊บหนึ่ง</p>
              <p className="text-xs text-zinc-400">
                เลือกซื้อคีย์ดิจิทัล บริการจัดเซิร์ฟ หรือสินค้าหลักของร้านได้เลยครับ
              </p>
              <button
                type="button"
                onClick={() => setCategory('all')}
                className="btn-glow-white px-5 py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
              >
                กลับไปดูสินค้าทั้งหมด
              </button>
            </div>
          ) : (
          <div className="space-y-4">
            {/* DeCoS Sub-Filters */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="tactile-group">
                {DECOS_TYPE_FILTERS.map(f => (
                  <button
                    key={f.id}
                    type="button"
                    data-active={decosTypeFilter === f.id}
                    aria-pressed={decosTypeFilter === f.id}
                    onClick={() => setDecosTypeFilter(f.id)}
                    className="tactile-btn min-h-[40px] px-3.5 py-2 text-[13px] font-bold"
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {decosCollections.length > 0 && (
                <div className="chip-row flex gap-1.5 overflow-x-auto pb-0.5 pr-7" role="group" aria-label="กรองคอลเลกชันกรอบโปรไฟล์">
                  <button
                    type="button"
                    aria-pressed={decosCollectionFilter === 'all'}
                    onClick={() => setDecosCollectionFilter('all')}
                    className={`shrink-0 min-h-[40px] rounded-full px-3.5 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                      decosCollectionFilter === 'all'
                        ? 'bg-white text-zinc-950 border border-white'
                        : 'bg-white/[0.06] border border-white/12 text-zinc-200 hover:bg-white/[0.12]'
                    }`}
                  >
                    ทุกคอลเลกชัน{decosLoading ? '' : ` (${decosProducts.length} ชิ้น)`}
                  </button>
                  {decosCollections.map(col => {
                    const count = decosCollectionCounts.get(col) || 0;
                    const active = decosCollectionFilter === col;
                    return (
                      <button
                        key={col}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDecosCollectionFilter(col)}
                        className={`shrink-0 min-h-[40px] rounded-full px-3.5 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                          active
                            ? 'bg-white text-zinc-950 border border-white'
                            : 'bg-white/[0.06] border border-white/12 text-zinc-200 hover:bg-white/[0.12]'
                        }`}
                      >
                        {col} ({count})
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {decosLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6" aria-busy="true" aria-label="กำลังโหลดกรอบโปรไฟล์">
                {[1, 2, 3].map(n => (
                  <div key={n} className={`hero-cover-placeholder skeleton-block rounded-[26px] h-48 sm:h-64 border border-white/10 ${n > 2 ? 'hidden sm:block' : ''}`} aria-hidden="true" />
                ))}
              </div>
            ) : filteredDecosProducts.length === 0 ? (
              <div className="glass-panel rounded-[26px] p-10 text-center space-y-4">
                <p className="text-sm text-zinc-300">
                  {decosError || 'ไม่พบกรอบโปรไฟล์ที่ตรงกับหมวดหมู่หรือคำค้นหา'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDecosTypeFilter('all');
                      setDecosCollectionFilter('all');
                      fetchDecosCatalog(query);
                    }}
                    className="btn-glass px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>รีเซ็ตตัวกรองและโหลดใหม่</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setCategory('all');
                    }}
                    className="btn-glow-white px-5 py-2 rounded-full text-xs font-extrabold cursor-pointer"
                  >
                    กลับไปดูสินค้าหลัก
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredDecosProducts.map(item => {
                  const displayTitle = item.nameTh || item.name;
                  const imgSrc = resolveDecosImage(item);
                  const price = resolveDecosPrice(item);
                  return (
                    <article
                      key={item.id}
                      className="rounded-2xl border border-white/10 bg-white/[0.025] p-3 flex flex-col gap-3.5 hover:border-white/20 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewAnimated(true);
                          setPreviewDecos(item);
                        }}
                        className="product-img-stage relative aspect-[4/3] rounded-xl overflow-hidden border border-white/[0.14] flex items-center justify-center cursor-pointer group w-full text-left"
                      >
                        <img
                          src={imgSrc}
                          alt={displayTitle}
                          referrerPolicy="no-referrer"
                          className="product-img w-full h-full object-contain p-3 transition-transform duration-300 group-hover:scale-[1.04]"
                        />
                        {item.isNew && (
                          <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-rose-500 text-white text-xs font-bold">
                            มาใหม่
                          </span>
                        )}
                        <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/70 text-xs font-medium text-zinc-100 inline-flex items-center gap-1">
                          <Eye className="w-3.5 h-3.5" />
                          <span>ลองสวม</span>
                        </span>
                      </button>
                      <div className="px-1 pb-1 flex-1 flex flex-col justify-between gap-3.5">
                        <div className="space-y-1">
                          <div className="text-xs text-zinc-400">
                            {item.typeLabel || 'กรอบโปรไฟล์ Discord'}
                            {item.collection ? ` · ${item.collection}` : ''}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewAnimated(true);
                              setPreviewDecos(item);
                            }}
                            className="text-left block w-full cursor-pointer hover:underline"
                          >
                            <h3 className="text-base font-bold text-white leading-snug">
                              {displayTitle}
                            </h3>
                          </button>
                          {item.description && (
                            <p className="text-xs text-zinc-300 leading-relaxed">
                              {item.description}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center justify-between pt-3 border-t border-white/[0.08]">
                          <div className="text-lg font-extrabold font-mono tabular-nums text-white">
                            ฿{price.toLocaleString('th-TH')}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleAddDecosToCart(item)}
                              aria-label={`เพิ่ม ${displayTitle} ลงตะกร้า`}
                              className="btn-glass w-10 h-10 rounded-full flex items-center justify-center cursor-pointer shrink-0"
                            >
                              <ShoppingBag className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleInstantBuyDecos(item)}
                              className="btn-glow-white min-h-[40px] px-5 py-2 rounded-full text-xs font-bold cursor-pointer whitespace-nowrap"
                            >
                              สั่งซื้อ
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
          )
        ) : loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6" aria-busy="true" aria-label="กำลังโหลดรายการสินค้า">
            {[1, 2, 3, 4, 5, 6].map(n => (
              <div key={n} className={`glass-panel rounded-[26px] p-3 space-y-3 ${n > 2 ? 'hidden sm:block' : ''}`} aria-hidden="true">
                <div className="skeleton-block aspect-[16/9] sm:aspect-[16/10] w-full !rounded-[18px]" />
                <div className="px-1.5 pb-1 space-y-2">
                  <div className="skeleton-block h-4 w-3/4" />
                  <div className="flex items-center justify-between pt-1">
                    <div className="skeleton-block h-6 w-16" />
                    <div className="skeleton-block h-8 w-20 !rounded-full" />
                  </div>
                </div>
              </div>
            ))}
            <span className="sr-only">กำลังโหลดรายการสินค้า…</span>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="glass-panel rounded-[26px] p-12 text-center space-y-4">
            <p className="text-sm text-zinc-300">ไม่พบสินค้าที่ตรงกับคำค้นหา</p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCategory('all');
              }}
              className="btn-glow-white px-5 py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
            >
              แสดงสินค้าทั้งหมด
            </button>
          </div>
        ) : (
          <div className="catalog-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            {filteredProducts.map(product => {
              const isFav = favorites.includes(product.id);
              const stockText = product.unlimited
                ? 'มีของ'
                : `เหลือ ${product.availableCount ?? 0} ชิ้น`;
              const imgSrc = resolveProductImage(product.id, product.image, product.category);
              const hasFlash = Boolean(product.flashSaleActive && Number(product.originalPrice || product.price) > Number(product.price));
              const flashCountdown = hasFlash && product.flashSaleEndsAt
                ? formatFlashCountdownText(product.flashSaleEndsAt, nowMs)
                : '';
              const isOutOfStock = !product.unlimited && Number(product.availableCount ?? 0) <= 0;
              const isAlertSubscribed = restockAlertIds.includes(product.id);

              const visual = getProductVisualMeta(product);
              const hasCustomPhoto = true; // รูปสินค้าทุกใบเป็นภาพจริงแจกฟรีหรือรูปที่ร้านอัปโหลด โชว์ชัดเต็มใบ
              const daysMatch = product.id.match(/_(\d+)d$/);
              const metaParts = [
                visual.shortLabel,
                isOutOfStock ? 'หมดชั่วคราว' : stockText,
                daysMatch ? `${daysMatch[1]} วัน` : '',
                (product.warrantyDays ?? 0) > 0 ? `ประกัน ${product.warrantyDays} วัน` : '',
                flashCountdown
              ].filter(Boolean);

              return (
                <article
                  key={product.id}
                  className="product-card rounded-[22px] p-2.5 sm:p-3 flex flex-col gap-3 sm:gap-3.5"
                >
                  {/* หัวการ์ดแยกสีและไอคอนตามประเภทสินค้า กดเปิดรายละเอียดได้ */}
                  <div className={`relative aspect-[16/9] sm:aspect-[16/10] rounded-2xl overflow-hidden border border-white/[0.16] bg-gradient-to-br ${visual.backdropClass}`}>
                    <button
                      type="button"
                      onClick={() => setDetailProduct(product)}
                      aria-label={`ดูรายละเอียด ${product.title}`}
                      className="w-full h-full block text-left cursor-pointer group"
                    >
                      <FreeImage
                        src={imgSrc}
                        alt={product.title}
                        width={1200}
                        height={675}
                        loading="lazy"
                        className={`product-img w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                          hasCustomPhoto ? 'opacity-100' : 'opacity-30 mix-blend-lighten'
                        }`}
                      />
                      <span
                        className={`pointer-events-none absolute top-3 left-3 z-10 px-2.5 py-1 rounded-full text-[11px] font-extrabold text-white border ${
                          product.category === 'ai'
                            ? 'bg-rose-600/90 border-rose-300/50'
                            : product.category === 'service'
                              ? 'bg-emerald-600/90 border-emerald-300/50'
                              : 'bg-sky-600/90 border-sky-300/50'
                        }`}
                      >
                        {product.category === 'ai'
                          ? 'แพ็ก AI'
                          : product.category === 'service'
                            ? 'บริการ Discord'
                            : 'คีย์ดิจิทัล'}
                      </span>
                      {product.category === 'ai' && (
                        <>
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none absolute inset-0 bg-gradient-to-tr ${aiPackVisual(product).tint}`}
                          />
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute bottom-2.5 right-2.5 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/65 border border-white/25 text-[11px] font-bold text-white"
                          >
                            {aiPackVisual(product).label}
                          </span>
                        </>
                      )}
                      {!hasCustomPhoto && (
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 flex flex-col items-start justify-end p-4 bg-gradient-to-t from-black/75 via-black/20 to-transparent"
                        >
                          <span className={`mb-2 inline-flex h-11 w-11 items-center justify-center rounded-xl border ${visual.iconBgClass}`}>
                            <ProductTypeIcon kind={visual.kind} className="w-5 h-5" />
                          </span>
                          <span className={`text-xs font-bold tracking-wide ${visual.accentTextClass}`}>
                            {product.badge || visual.shortLabel}
                          </span>
                        </div>
                      )}
                    </button>

                    {hasFlash && (
                      <span className="absolute top-12 left-3 z-10 px-2.5 py-1 rounded-full bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1 shadow-lg">
                        <Flame className="w-3 h-3" />
                        <span>-{product.discountPercent}%</span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleFavorite(product.id)}
                      aria-pressed={isFav}
                      aria-label={isFav ? `เอา ${product.title} ออกจากรายการโปรด` : `บันทึก ${product.title} ในรายการโปรด`}
                      className={`absolute top-2.5 right-2.5 w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                        isFav
                          ? 'bg-rose-500 text-white'
                          : 'bg-black/45 text-zinc-200 hover:bg-black/70'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  {/* เนื้อหาสินค้า: อ่านง่าย ไม่ตัดคำกลางประโยค ไม่มีป้ายกองซ้อน */}
                  <div className="px-1 pb-1 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className={`text-xs tabular-nums ${isOutOfStock ? 'text-amber-300 font-semibold' : 'text-zinc-400'}`}>
                        {metaParts.join(' · ')}
                      </div>
                      <button
                        type="button"
                        onClick={() => setDetailProduct(product)}
                        className="text-left block w-full cursor-pointer hover:underline"
                      >
                        <h3 className="text-base font-bold text-white leading-snug">
                          {product.title}
                        </h3>
                      </button>
                      <p className="text-[13px] text-zinc-300 leading-[1.55] line-clamp-2 sm:line-clamp-none">
                        {getCardShortDescription(product)}
                      </p>
                      <p className="text-xs text-zinc-400 pt-0.5">
                        {product.category === 'service' ? 'แบ่งจ่ายมัดจำ 50% ได้' : 'จ่ายแล้วรับของเลย'}
                      </p>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-white/[0.08]">
                      <div className="flex items-baseline gap-2">
                        <div className="text-lg font-extrabold font-mono tabular-nums text-white">
                          ฿{formatBaht(Number(product.price))}
                        </div>
                        {hasFlash && (
                          <span className="text-xs font-mono tabular-nums text-zinc-400 line-through">
                            ฿{formatBaht(Number(product.originalPrice))}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {isOutOfStock ? (
                          <button
                            type="button"
                            disabled={restockBusyId === product.id}
                            aria-pressed={isAlertSubscribed}
                            aria-busy={restockBusyId === product.id}
                            onClick={() => handleToggleRestockAlert(product)}
                            className={`px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                              isAlertSubscribed
                                ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-200'
                                : 'btn-glass text-amber-200'
                            }`}
                          >
                            {isAlertSubscribed ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
                            <span>{isAlertSubscribed ? 'แจ้งเตือนแล้ว' : 'แจ้งเตือน'}</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => addAndOpenCart(product)}
                              aria-label={`เพิ่ม ${product.title} ลงตะกร้า`}
                              className="btn-glass w-10 h-10 rounded-full flex items-center justify-center cursor-pointer shrink-0"
                            >
                              <ShoppingBag className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleInstantBuy(product)}
                              className="btn-glow-white min-h-[40px] px-5 py-2 rounded-full text-xs font-bold cursor-pointer whitespace-nowrap"
                            >
                              สั่งซื้อ
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : (
        /* Orders, Wallet Top-up & Favorites View */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="glass-panel rounded-[26px] p-6 space-y-5">
            {loyaltyProfile && (
              <div className="p-4 rounded-2xl bg-gradient-to-br from-rose-500/12 via-white/[0.04] to-transparent border border-rose-300/20 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-bold text-white">
                    ระดับสมาชิก · <span className="text-rose-200">{loyaltyProfile.label}</span>
                  </div>
                  <div className="font-mono tabular-nums text-emerald-300 font-bold">
                    {loyaltyProfile.discountPercent > 0
                      ? `ลดอัตโนมัติ ${loyaltyProfile.discountPercent}%`
                      : 'สะสมยอดเพื่อรับส่วนลดถาวร'}
                  </div>
                </div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden" role="progressbar" aria-label="ความคืบหน้าระดับสมาชิก" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(loyaltyProfile.progressPercent)}>
                  <div
                    className="h-full w-full origin-left rounded-full bg-gradient-to-r from-rose-400 to-amber-300 transition-transform"
                    style={{ transform: `scaleX(${Math.min(100, Math.max(0, loyaltyProfile.progressPercent)) / 100})` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-300 font-mono tabular-nums">
                  <span>ยอดซื้อสะสม ฿{loyaltyProfile.totalSpent.toLocaleString('th-TH')}</span>
                  <span>
                    {loyaltyProfile.nextTier
                      ? `อีก ฿${loyaltyProfile.remainingToNext.toLocaleString('th-TH')} ถึง ${loyaltyProfile.nextTier}`
                      : 'ระดับสูงสุดแล้ว'}
                  </span>
                </div>
              </div>
            )}

            {/* Daily Check-in Card */}
            <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-white inline-flex items-center gap-1.5">
                  <CalendarCheck className="w-4 h-4 text-emerald-300" />
                  <span>เช็กอินรายวันรับโบนัส Wallet</span>
                </div>
                {checkinStatus?.authenticated && (
                  <span className="text-[11px] font-mono tabular-nums text-amber-200 font-semibold">
                    ต่อเนื่อง {checkinStatus.streak} วัน
                  </span>
                )}
              </div>
              <div className="grid grid-cols-7 gap-1.5 text-center">
                {(checkinStatus?.schedule || [2, 2, 3, 3, 4, 5, 10]).map((amt, idx) => {
                  const dayNum = idx + 1;
                  const activeDay = checkinStatus?.claimedToday
                    ? dayNum <= checkinStatus.nextCycleDay
                    : dayNum === (checkinStatus?.nextCycleDay || 1);
                  const pastDay = checkinStatus?.claimedToday
                    ? dayNum <= checkinStatus.nextCycleDay
                    : dayNum < (checkinStatus?.nextCycleDay || 1);
                  return (
                    <div
                      key={dayNum}
                      className={`rounded-xl py-1.5 px-1 border text-[10px] font-mono tabular-nums ${
                        pastDay
                          ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200 font-bold'
                          : activeDay
                            ? 'bg-white/15 border-white/35 text-white font-bold'
                            : 'bg-white/[0.03] border-white/[0.08] text-zinc-400'
                      }`}
                    >
                      <div>D{dayNum}</div>
                      <div>+฿{amt}</div>
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={checkinBusy || Boolean(checkinStatus?.claimedToday)}
                onClick={handleClaimCheckin}
                className="btn-glow-white w-full py-2 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {!auth?.authenticated
                  ? 'เข้าสู่ระบบ Discord เพื่อเช็กอินรับเงินฟรี'
                  : checkinStatus?.claimedToday
                    ? 'เช็กอินวันนี้แล้ว · กลับมาใหม่พรุ่งนี้'
                    : checkinBusy
                      ? 'กำลังรับโบนัส...'
                      : `กดเช็กอินวันนี้ (+฿${checkinStatus?.nextReward || 2} เข้ากระเป๋า)`}
              </button>
            </div>

            {savedCoupons.length > 0 && (
              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-white">
                  <span>
                    กระเป๋าคูปองของฉัน ({savedCoupons.length})
                    {auth?.authenticated && (
                      <span className="ml-2 text-[10px] font-normal text-emerald-300">ซิงก์กับบัญชี Discord แล้ว</span>
                    )}
                  </span>
                  <div className="flex items-center gap-2.5">
                    {savedCoupons.some(c => c.valid === false || (c.status && c.status !== 'active')) && (
                      <button
                        type="button"
                        onClick={async () => {
                          const removed = await cleanupDeadSavedCoupons();
                          if (removed > 0) {
                            showToast(`ล้างคูปองที่ใช้ไม่ได้ออก ${removed} ใบแล้ว`, 'success');
                          }
                        }}
                        className="text-[11px] text-amber-300 hover:underline cursor-pointer"
                      >
                        ล้างใบที่ใช้ไม่ได้ ({savedCoupons.filter(c => c.valid === false || (c.status && c.status !== 'active')).length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setArcadeOpen(true)}
                      className="text-[11px] text-rose-300 hover:underline cursor-pointer"
                    >
                      + เล่นเกมหาเพิ่ม
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  {savedCoupons.slice(0, 8).map(c => {
                    const unusable = c.valid === false || (c.status && c.status !== 'active');
                    return (
                      <div
                        key={c.code}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${
                          unusable
                            ? 'bg-black/25 border-white/[0.05] opacity-65'
                            : 'bg-black/40 border-white/[0.08]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`font-mono font-bold ${unusable ? 'line-through text-zinc-400' : 'text-emerald-300'}`}>
                              {c.code}
                            </span>
                            {unusable ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 font-semibold">
                                {c.statusReason || 'ใช้ไม่ได้แล้ว'}
                              </span>
                            ) : (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-semibold">
                                พร้อมใช้
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-zinc-400 truncate mt-0.5">
                            {c.label}
                            {c.minSpend ? ` · ขั้นต่ำ ฿${c.minSpend}` : ''}
                            {c.maxDiscount ? ` · ลดสูงสุด ฿${c.maxDiscount}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!unusable && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(c.code);
                                  showToast(`คัดลอกโค้ด ${c.code} แล้ว`, 'success');
                                } catch {}
                              }}
                              className="btn-glass px-2.5 py-1 rounded-full text-[11px] cursor-pointer"
                            >
                              คัดลอก
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeSavedCoupon(c.code)}
                            aria-label={`ลบคูปอง ${c.code}`}
                            className="text-zinc-500 hover:text-rose-300 px-1.5 py-1 text-[11px] cursor-pointer"
                          >
                            ลบ
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Gift className="w-4 h-4 text-rose-400" />
                  <span>เติมเงินเข้ากระเป๋าเว็บด้วยซองอั่งเปา</span>
                </h2>
                {auth?.authenticated && (
                  <span className="font-mono tabular-nums text-sm font-extrabold text-emerald-300">
                    ฿{formatBaht(walletBalance)}
                  </span>
                )}
              </div>
              {!auth?.authenticated && (
                <p className="text-xs text-zinc-400">
                  กระเป๋าเงินผูกกับบัญชี Discord เข้าสู่ระบบก่อนถึงจะเติมเงินและเห็นยอดคงเหลือได้
                </p>
              )}
              <p className="text-xs text-zinc-400 leading-relaxed">
                ยอดนี้คือกระเป๋าเว็บ ใช้จ่ายหน้าร้านนี้กับตะกร้าใน Discord ส่วนกระเป๋าเซิร์ฟเป็นยอดแยกไว้ซื้อยศของเซิร์ฟนั้น โอนจากกระเป๋าเว็บเข้ากระเป๋าเซิร์ฟได้ที่แผงร้านยศใน Discord หรือหน้าจ่ายเงินของร้านประจำเซิร์ฟ โอนกลับไม่ได้
              </p>
              <div className="flex gap-2">
                <input
                  id="wallet-topup-voucher"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="ลิงก์ซองอั่งเปา TrueMoney"
                  aria-invalid={Boolean(topupVoucherError)}
                  aria-describedby={topupVoucherError ? 'wallet-topup-voucher-error' : undefined}
                  value={topupVoucher}
                  onChange={e => { setTopupVoucher(e.target.value); setTopupVoucherError(voucherLinkLiveErrorTh(e.target.value)); }}
                  onBlur={e => { const err = voucherLinkErrorTh(e.target.value, 'เติมเงิน'); if (err) setTopupVoucherError(err); }}
                  placeholder="วางลิงก์ซอง TrueMoney…"
                  className="glass-input flex-1 min-w-0 rounded-full px-4 py-2.5 text-xs"
                />
                <button
                  type="button"
                  disabled={topupBusy}
                  aria-busy={topupBusy}
                  onClick={handleTopupWallet}
                  className="btn-glow-white px-5 py-2.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {topupBusy ? 'กำลังเติม…' : 'เติมเงิน'}
                </button>
              </div>
              {topupVoucherError && (
                <p id="wallet-topup-voucher-error" role="alert" className="text-xs font-bold text-amber-300">
                  {topupVoucherError}
                </p>
              )}
            </div>

            <div className="pt-5 border-t border-white/[0.08] space-y-3">
              <h3 className="text-sm font-bold text-white">เช็กสถานะออเดอร์ด้วยรหัสใบเสร็จ</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="เลขออเดอร์"
                  value={lookupRef}
                  onChange={e => setLookupRef(e.target.value)}
                  placeholder="เลขออเดอร์ เช่น MV-…"
                  className="glass-input min-w-0 rounded-full px-4 py-2.5 text-xs font-mono"
                />
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="รหัสใบเสร็จ"
                  value={lookupSecret}
                  onChange={e => setLookupSecret(e.target.value)}
                  placeholder="รหัสใบเสร็จที่ได้ตอนสั่งซื้อ"
                  className="glass-input min-w-0 rounded-full px-4 py-2.5 text-xs font-mono"
                />
              </div>
              <button
                type="button"
                onClick={handleLookupOrder}
                className="btn-glass px-5 py-2 rounded-full text-xs font-semibold cursor-pointer"
              >
                ค้นหาออเดอร์
              </button>
              {lookupResult && (
                <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-white">
                    <span className="font-mono">{lookupResult.ref}</span>
                    <div className="flex items-center gap-1.5">
                      {lookupResult.category === 'service' && lookupResult.serviceStatus && (
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
                            SERVICE_STATUS_THAI[lookupResult.serviceStatus]?.cls ||
                            'bg-white/10 text-zinc-200 border-white/15'
                          }`}
                        >
                          {SERVICE_STATUS_THAI[lookupResult.serviceStatus]?.label || lookupResult.serviceStatus}
                        </span>
                      )}
                      <span>{ORDER_STATUS_THAI[lookupResult.status] || lookupResult.status}</span>
                    </div>
                  </div>
                  <div className="text-zinc-300">{lookupResult.title}</div>
                  {(() => {
                    const durations = (lookupResult.items || [])
                      .map(item => item.durationDays)
                      .filter((d): d is number => Boolean(d && d > 0));
                    const deadlineText = paymentDeadlineTextTh(lookupResult, deadlineNowMs);
                    if (!deadlineText && durations.length === 0) return null;
                    return (
                      <div className="space-y-1.5">
                        {durations.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {durations.map((d, i) => (
                              <span key={i} className="rounded-full bg-white/[0.05] border border-white/10 px-2 py-0.5 text-[10px] font-semibold text-zinc-300">
                                แพ็กใช้งาน {d} วัน
                              </span>
                            ))}
                          </div>
                        )}
                        {deadlineText && (
                          <p role="status" className="order-deadline rounded-xl px-3 py-2 text-[11px] font-semibold leading-relaxed">
                            {deadlineText}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                  <EntitlementCard entitlement={lookupResult.entitlement} orderRef={lookupResult.ref} receiptSecret={lookupSecret} />
                  {lookupResult.deliveredItem && (
                    <pre className="mt-2 p-3 rounded-xl bg-black/50 font-mono text-emerald-200 whitespace-pre-wrap break-all">
                      {lookupResult.deliveredItem}
                    </pre>
                  )}
                  {!lookupResult.isTest && isPayableOrder(lookupResult) && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openResumePay(lookupResult, lookupSecret)}
                        className="btn-glow-white min-h-[40px] px-5 py-2 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                      >
                        <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>จ่ายต่อใบนี้ ฿{formatBaht(orderDueAmount(lookupResult))}</span>
                      </button>
                      <span className="text-[11px] text-zinc-400">
                        ใบเดิมเลขเดิม ไม่ต้องสั่งซื้อใหม่
                      </span>
                    </div>
                  )}
                  {lookupResult.status === 'pending_review' && (
                    <p className="text-[11px] text-amber-200">
                      ส่งสลิปแล้ว รอแอดมินตรวจยอด ไม่ต้องจ่ายซ้ำ
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => downloadReceiptImage(lookupResult, lookupResult.deliveredItem || '')}
                    className="btn-glass px-3.5 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>บันทึกใบเสร็จ (.png)</span>
                  </button>
                </div>
              )}

              {recentOrders.length > 0 && (
                <div className="pt-3 border-t border-white/[0.06] space-y-2">
                  <div className="text-[11px] font-semibold text-zinc-400">
                    เลขออเดอร์ล่าสุดที่บันทึกไว้ในเครื่อง ({recentOrders.length})
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {recentOrders.map(item => (
                      <div
                        key={item.ref}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.08] text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setLookupRef(item.ref);
                            setLookupSecret(item.receiptSecret);
                            performLookupOrder(item.ref, item.receiptSecret);
                          }}
                          className="min-w-0 flex-1 text-left cursor-pointer hover:underline"
                        >
                          <span className="font-mono text-white font-semibold">{item.ref}</span>
                          <span className="text-zinc-400 ml-2 truncate">
                            {item.title} · ฿{item.price}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={`ลบเลขออเดอร์ ${item.ref}`}
                          onClick={() => setRecentOrders(removeRecentOrderRef(item.ref))}
                          className="inline-flex w-9 h-9 items-center justify-center rounded-full text-zinc-500 hover:text-rose-300 hover:bg-white/10 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="glass-panel rounded-[26px] p-6 space-y-5">
            {referralProfile && (
              <div className="p-4 rounded-2xl bg-gradient-to-br from-sky-500/12 via-white/[0.03] to-transparent border border-sky-400/25 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-white inline-flex items-center gap-1.5">
                    <Share2 className="w-3.5 h-3.5 text-sky-300" />
                    <span>ตัวแทนชวนเพื่อนซื้อ รับค่าคอมฯ 5% เข้ากระเป๋าเว็บ</span>
                  </span>
                  <span className="font-mono text-emerald-300 font-bold">
                    {referralProfile.totalInvites} ออเดอร์ · +฿{referralProfile.totalEarned.toLocaleString('th-TH')}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    aria-label="ลิงก์ชวนเพื่อนของคุณ"
                    onFocus={e => e.currentTarget.select()}
                    value={`${typeof window !== 'undefined' ? window.location.origin : ''}/store?ref=${referralProfile.code}`}
                    className="glass-input flex-1 min-w-[180px] rounded-full px-3.5 py-1.5 text-[11px] font-mono text-sky-100"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const url = `${window.location.origin}/store?ref=${referralProfile.code}`;
                      try {
                        await navigator.clipboard.writeText(url);
                        showToast(`คัดลอกลิงก์แนะนำ (${referralProfile.code}) แล้ว`, 'success');
                      } catch {}
                    }}
                    className="btn-glass px-3.5 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer"
                  >
                    คัดลอกลิงก์เชิญ
                  </button>
                </div>
                <p className="text-[11px] leading-relaxed text-zinc-400">
                  ค่าคอมมิชชันนับเฉพาะออเดอร์ที่จ่ายสำเร็จจริง มีเพดานต่อวัน/ต่อเดือน
                  ถอนเป็นเครดิตกระเป๋าเว็บเท่านั้น (ไม่โอนเงินสด) · ซื้อผ่านลิงก์ตัวเองและวงจรแนะนำกันเองไม่นับ
                  · ออเดอร์ที่คืนเงิน จะดึงค่าคอมฯ คืน
                </p>
              </div>
            )}

            {auth?.authenticated && (
              <RenewalCenter endpoint="/api/me/renewals" />
            )}

            {auth?.authenticated && myEntitlementOrders(myOrders).length > 0 && (
              <div className="space-y-3">
                <h2 className="text-sm font-bold text-white">สิทธิ์ของฉัน</h2>
                <p className="text-[11px] leading-relaxed text-zinc-400">
                  แพ็กและงานบริการที่จ่ายแล้วของคุณ โทเคนคงเหลือเป็นยอดปัจจุบันของแต่ละเซิร์ฟ
                  กดปุ่มในการ์ดไปใช้ต่อได้เลย
                </p>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {myEntitlementOrders(myOrders).map(o => (
                    <EntitlementCard
                      key={o.ref}
                      entitlement={o.entitlement}
                      orderRef={o.ref}
                      receiptSecret={o.receiptSecret}
                      onCopy={(text, message) => {
                        void navigator.clipboard?.writeText(text).catch(() => {});
                        showToast(message, 'success');
                      }}
                    />
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-white">
                  ประวัติออเดอร์และรายการโปรด
                  {auth?.authenticated && auth.user?.username && (
                    <span className="ml-2 text-[11px] font-semibold text-zinc-400">
                      ประวัติของ {auth.user.username}
                    </span>
                  )}
                </h2>
                {myOrders.length > 0 && (
                  <div className="flex items-center gap-1 p-1 rounded-full bg-white/[0.04] border border-white/10 text-[11px]">
                    {(
                      [
                        { id: 'all', label: 'ทั้งหมด' },
                        { id: 'active', label: 'รออยู่' },
                        { id: 'done', label: 'สำเร็จ' },
                        { id: 'simulated', label: 'จำลอง' }
                      ] as const
                    ).map(f => (
                      <button
                        key={f.id}
                        type="button"
                        aria-pressed={myOrderStatusFilter === f.id}
                        onClick={() => setMyOrderStatusFilter(f.id)}
                        className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                          myOrderStatusFilter === f.id ? 'bg-white text-zinc-950' : 'text-zinc-300 hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {!auth?.authenticated ? (
                <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-3">
                  <span className="text-xs text-zinc-300">เข้าสู่ระบบ Discord เพื่อดูประวัติออเดอร์ของคุณ</span>
                  <button
                    type="button"
                    onClick={() => openAuthModal()}
                    className="btn-glow-white px-4 py-2 rounded-full text-xs font-extrabold shrink-0 cursor-pointer"
                  >
                    เข้าสู่ระบบ
                  </button>
                </div>
              ) : !myOrdersLoaded && !myOrdersError ? (
                <p className="text-xs text-zinc-400">กำลังโหลดประวัติออเดอร์…</p>
              ) : myOrders.length === 0 && myOrdersError ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs text-amber-200">{myOrdersError}</p>
                  <button
                    type="button"
                    onClick={() => void fetchMyOrders()}
                    className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                  >
                    ลองโหลดอีกครั้ง
                  </button>
                </div>
              ) : myOrders.length === 0 ? (
                <p className="text-xs text-zinc-400">
                  บัญชีนี้ยังไม่มีออเดอร์ ถ้าสั่งซื้อด้วยบัญชีอื่นหรือแบบไม่ล็อกอิน
                  ใบจะไม่ผูกกับบัญชีนี้ ใส่เลขออเดอร์กับรหัสใบเสร็จด้านบนเพื่อเปิดใบเดิมและจ่ายต่อได้เลย
                </p>
              ) : (
                <div className="space-y-2.5">
                  {(myOrdersError || myOrdersPartial) && (
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[11px] text-amber-200">
                        {myOrdersError || 'ประวัติโหลดมาได้บางส่วน ใบจากบางช่องทางอาจยังไม่แสดง กดลองอีกครั้งได้เลย'}
                      </p>
                      <button
                        type="button"
                        onClick={() => void fetchMyOrders()}
                        className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                      >
                        ลองโหลดอีกครั้ง
                      </button>
                    </div>
                  )}
                <div className="space-y-2.5 max-h-96 lg:max-h-[30rem] overflow-y-auto pr-1" role="region" aria-label="รายการประวัติออเดอร์" tabIndex={0}>
                  {sortOrdersForHistory(myOrders)
                    .filter(o => {
                      if (myOrderStatusFilter === 'active') {
                        return o.status === 'pending_payment' || o.status === 'pending_review' || o.status === 'paid';
                      }
                      if (myOrderStatusFilter === 'done') {
                        return o.status === 'delivered' && !o.isTest;
                      }
                      if (myOrderStatusFilter === 'simulated') {
                        return Boolean(o.isTest);
                      }
                      return true;
                    })
                    .map(o => {
                    const balanceDue =
                      o.paymentPlan === 'deposit_50' &&
                      o.depositPaid &&
                      o.status === 'paid' &&
                      Number(o.price - (o.paidAmount || 0)) > 0
                        ? Math.round((o.price - (o.paidAmount || 0)) * 100) / 100
                        : 0;
                    return (
                      <div
                        key={o.ref}
                        className={`order-card p-3.5 rounded-2xl text-xs space-y-2 ${
                          o.isTest ? 'order-card-sim' : isPayableOrder(o) ? 'order-card-due' : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-white">
                          <span className="break-all">
                            เลขออเดอร์ <span className="font-mono">{o.ref}</span>
                          </span>
                          <div className="flex items-center gap-1.5">
                            {o.category === 'service' && o.serviceStatus && (
                              <span
                                className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
                                  SERVICE_STATUS_THAI[o.serviceStatus]?.cls ||
                                  'bg-white/10 text-zinc-200 border-white/15'
                                }`}
                              >
                                {SERVICE_STATUS_THAI[o.serviceStatus]?.label || o.serviceStatus}
                              </span>
                            )}
                            <span className="font-mono tabular-nums">
                              ฿{o.price} · {o.statusTh || ORDER_STATUS_THAI[o.status] || o.status}
                            </span>
                          </div>
                        </div>
                        <div className="text-zinc-300">
                          {o.title}
                          {o.channelTh && <span className="text-zinc-500"> · {o.channelTh}</span>}
                        </div>
                        {!o.isTest && paymentDeadlineTextTh(o, deadlineNowMs) && (
                          <p role="status" className="order-deadline rounded-xl px-3 py-2 text-[11px] font-semibold leading-relaxed">
                            {paymentDeadlineTextTh(o, deadlineNowMs)}
                          </p>
                        )}
                        {(o.isTest || o.planInfo) && (
                          <div className="flex flex-wrap gap-1.5">
                            {o.isTest && (
                              <span className="px-2 py-0.5 rounded-full border border-amber-300/30 bg-amber-300/10 text-[10px] font-semibold text-amber-200">
                                ออเดอร์จำลอง ไม่นับยอดขายจริง ไม่โอนเงินจริง ไม่มอบของจริง
                              </span>
                            )}
                            {o.planInfo && (
                              <span className="px-2 py-0.5 rounded-full border border-pink-300/30 bg-pink-300/10 text-[10px] font-semibold text-pink-200">
                                {o.planInfo.memberLabelTh}
                                {o.planInfo.expiresAt
                                  ? ` · หมดอายุ ${new Date(o.planInfo.expiresAt).toLocaleDateString('th-TH', { dateStyle: 'medium' })} เหลือ ${o.planInfo.daysLeft} วัน`
                                  : ` · ${o.planInfo.stateLabelTh}`}
                              </span>
                            )}
                          </div>
                        )}
                        {o.entitlement && (o.status === 'paid' || o.status === 'delivered' || o.status === 'pending_review') && (
                          <EntitlementCard
                            entitlement={o.entitlement}
                            orderRef={o.ref}
                            receiptSecret={o.receiptSecret}
                            compact
                            onCopy={(text, message) => {
                              void navigator.clipboard?.writeText(text).catch(() => {});
                              showToast(message, 'success');
                            }}
                          />
                        )}
                        {o.deliveredItem && (
                          <pre className="mt-1.5 p-2.5 rounded-xl bg-black/45 font-mono text-emerald-200 whitespace-pre-wrap break-all">
                            {o.deliveredItem}
                          </pre>
                        )}
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {!o.isTest && isPayableOrder(o) && (
                            <>
                              <button
                                type="button"
                                onClick={() => openResumePay(o)}
                                className="btn-glow-white min-h-[40px] px-4 py-1.5 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                              >
                                <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>จ่ายต่อ ฿{formatBaht(orderDueAmount(o))}</span>
                              </button>
                              <a
                                href={o.payPath || orderPayPath(o.ref)}
                                className="btn-glass min-h-[40px] px-4 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center cursor-pointer"
                              >
                                ลิงก์จ่ายต่อใบนี้
                              </a>
                            </>
                          )}
                          {o.status === 'pending_review' && (
                            <span className="text-[11px] text-amber-200">
                              ส่งสลิปแล้ว รอแอดมินตรวจยอด ไม่ต้องจ่ายซ้ำ
                            </span>
                          )}
                          {o.source === 'discord_xm' && o.status === 'pending_payment' && (
                            <span className="text-[11px] text-zinc-300">
                              จ่ายด้วยกระเป๋าแล้ว กำลังส่งของ ไม่ต้องจ่ายซ้ำ
                            </span>
                          )}
                          {o.source === 'discord_wallet' && o.status === 'paid' && (
                            <span className="text-[11px] text-zinc-300">
                              หักกระเป๋าเซิร์ฟแล้ว รอมอบยศ ไม่ต้องจ่ายซ้ำ
                            </span>
                          )}
                          {!o.isTest && balanceDue > 0 && (
                            <button
                              type="button"
                              disabled={payingBalanceRef === o.ref}
                              onClick={() => handlePayDepositBalance(o.ref)}
                              className="btn-glow-white px-3.5 py-1 rounded-full text-[11px] font-extrabold cursor-pointer disabled:opacity-50"
                            >
                              {payingBalanceRef === o.ref
                                ? 'กำลังจ่าย...'
                                : `จ่ายงวดสุดท้ายด้วยกระเป๋า (฿${balanceDue})`}
                            </button>
                          )}
                          {o.status === 'delivered' && !o.refundedAt && (
                            <button
                              type="button"
                              onClick={() => {
                                setClaimOrder(o);
                                setClaimReason('');
                                setClaimProofUrl('');
                              }}
                              className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold text-amber-200 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ShieldCheck className="w-3 h-3" />
                              <span>แจ้งเคลมสินค้า</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                </div>
              )}

              {myClaims.length > 0 && (
                <div className="pt-3 border-t border-white/[0.08] space-y-2">
                  <div className="text-xs font-semibold text-zinc-300">สถานะการแจ้งเคลมของฉัน ({myClaims.length})</div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {myClaims.map(c => (
                      <div key={c.id} className="p-3 rounded-xl bg-white/[0.03] border border-white/10 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-white">{c.orderRef}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            c.status === 'replaced'
                              ? 'bg-emerald-500/20 text-emerald-200'
                              : c.status === 'rejected'
                                ? 'bg-rose-500/20 text-rose-200'
                                : 'bg-amber-500/20 text-amber-200'
                          }`}>
                            {c.status === 'replaced' ? 'ส่งทดแทนแล้ว' : c.status === 'rejected' ? 'ไม่เข้าเงื่อนไข' : 'รอแอดมินตรวจ'}
                          </span>
                        </div>
                        <div className="text-zinc-400">{c.reason}</div>
                        {c.replacementKey && (
                          <pre className="p-2 rounded-lg bg-black/50 font-mono text-emerald-200 whitespace-pre-wrap break-all">
                            {c.replacementKey}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {auth?.authenticated && myRoles.length > 0 && (
                <div className="pt-3 border-t border-white/[0.08] space-y-2">
                  <div className="text-xs font-semibold text-zinc-300 inline-flex items-center gap-1.5">
                    <Crown className="w-3.5 h-3.5 text-amber-300" />
                    <span>ยศ VIP ของฉันในเซิร์ฟเวอร์ ({myRoles.length})</span>
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {myRoles.map(r => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.08] text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">
                            {r.roleTitle || 'VIP Role'} · <span className="text-zinc-400">{r.guildName}</span>
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                            {r.daysLeft != null
                              ? `เหลือเวลา ${r.daysLeft} วัน${r.expiresAt ? ` · หมดอายุ ${new Date(r.expiresAt).toLocaleDateString('th-TH', { dateStyle: 'medium' })}` : ''}`
                              : 'อายุการใช้งานถาวร'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openGuildShop(r.guildId)}
                          className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer"
                        >
                          ต่ออายุยศ
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Wallet Ledger Transactions */}
            {auth?.authenticated && (
              <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-zinc-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-emerald-300" />
                    <span>ความเคลื่อนไหวกระเป๋าเงินล่าสุด</span>
                  </span>
                  <span className="font-mono text-zinc-400">{walletTransactions.length} รายการ</span>
                </div>
                {walletTransactions.length === 0 ? (
                  <p className="text-xs text-zinc-400">ยังไม่มีรายการเติมหรือใช้เงินผ่านกระเป๋า</p>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto">
                    {walletTransactions.map(tx => {
                      const isCredit = Number(tx.amount) >= 0;
                      return (
                        <div
                          key={tx.id}
                          className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-xs"
                        >
                          <div className="min-w-0">
                            <div className="text-white font-medium truncate">
                              {tx.note || (tx.kind === 'topup' ? 'เติมเงินด้วยอั่งเปา' : 'จ่ายออเดอร์')}
                            </div>
                            <div className="text-[10px] text-zinc-400 font-mono">
                              {tx.ref ? `${tx.ref} · ` : ''}คงเหลือ ฿{Number(tx.balanceAfter || 0).toLocaleString('th-TH')}
                            </div>
                          </div>
                          <span
                            className={`font-mono font-bold tabular-nums shrink-0 ${
                              isCredit ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            {isCredit ? '+' : ''}฿{Number(tx.amount).toLocaleString('th-TH')}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {favoriteProducts.length > 0 && (
              <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
                <div className="text-xs font-semibold text-zinc-300">รายการโปรด ({favoriteProducts.length})</div>
                <div className="space-y-2">
                  {favoriteProducts.map(fp => (
                    <div key={fp.id} className="flex items-center justify-between p-3 rounded-2xl bg-white/[0.04]">
                      <span className="text-xs text-white truncate pr-2">{fp.title}</span>
                      <button
                        type="button"
                        onClick={() => handleInstantBuy(fp)}
                        className="btn-glow-white px-3.5 py-1.5 rounded-full text-[11px] font-extrabold shrink-0 cursor-pointer"
                      >
                        ฿{fp.price}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* เก็บใบเสร็จไว้เปิดเครื่องอื่น */}
            <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Cloud className="w-4 h-4 text-sky-300" />
                  <span>เก็บใบเสร็จไว้เปิดเครื่องอื่น</span>
                </div>
                {cloudUser && (
                  <button
                    type="button"
                    onClick={() => void loadCloud().then(cloud => cloud.signOutGoogleCloud()).catch(() => {})}
                    className="text-[11px] text-zinc-400 hover:text-white cursor-pointer"
                  >
                    ออกจากคลาวด์
                  </button>
                )}
              </div>
              {!cloudUser ? (
                <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 flex flex-wrap items-center justify-between gap-2.5">
                  <span className="text-[11px] text-zinc-300">
                    เชื่อมต่อ Google เพื่อสำรองเลขออเดอร์และรหัสใบเสร็จไว้เปิดบนมือถือหรือคอมเครื่องอื่น
                  </span>
                  <button
                    type="button"
                    disabled={cloudSyncing}
                    onClick={handleCloudConnect}
                    className="btn-glass px-4 py-1.5 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {cloudSyncing ? 'กำลังเชื่อม…' : 'เชื่อมบัญชีเก็บใบเสร็จ'}
                  </button>
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-sky-500/10 border border-sky-400/25 space-y-2.5">
                  <div className="text-[11px] text-sky-200 truncate">
                    ซิงก์กับบัญชี {cloudUser.email}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={cloudSyncing}
                      onClick={handleCloudBackupOrders}
                      className="btn-glass px-3.5 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      สำรองใบเสร็จขึ้นคลาวด์
                    </button>
                    <button
                      type="button"
                      disabled={cloudSyncing}
                      onClick={handleCloudRestoreOrders}
                      className="btn-glow-white px-3.5 py-1.5 rounded-full text-[11px] font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      ดึงใบเสร็จจากคลาวด์
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ตัวอย่างระบบจริงกดเล่นได้ อยู่หลังสินค้า คนมาซื้อเห็นของก่อน */}
      <Suspense fallback={<div className="h-36 sm:h-48 hero-cover-placeholder skeleton-block rounded-3xl border border-white/10" aria-label="กำลังโหลดตัวอย่างระบบ" />}>
        <HomeDemo onTryBuilder={() => navigate('builder')} onPlayCards={() => navigate('activity')} />
      </Suspense>

      {/* ส่วนเสริมอื่นพับไว้ก่อน สินค้าอยู่ใกล้มือกว่า */}
      <button
        type="button"
        aria-expanded={showHomeExtras}
        onClick={() => setShowHomeExtras(v => !v)}
        className="btn-glass w-full py-3 rounded-full text-xs font-bold cursor-pointer"
      >
        {showHomeExtras
          ? 'พับส่วนของฟรีและเครื่องมือครีเอเตอร์'
          : 'ดูของฟรีและเครื่องมือครีเอเตอร์'}
      </button>
      {showHomeExtras && (
        <Suspense fallback={<div className="h-28 sm:h-36 hero-cover-placeholder skeleton-block rounded-3xl border border-white/10" aria-label="กำลังโหลดส่วนเสริม" />}>
      <GrowthHub
        onTryBuilder={() => navigate('builder')}
        onInviteBot={() => navigate('invite')}
        showToast={(msg, tone) => showToast(msg, tone === 'error' ? 'error' : tone === 'success' ? 'success' : 'info')}
      />

      {/* คลังของฟรี */}
      <FreeLibrary
        loggedIn={Boolean(auth?.authenticated)}
        botInstalled={Boolean(
          auth?.lastInstalledGuild?.id ||
            (auth?.managedGuilds || auth?.guilds || []).some(g => g.botPresent)
        )}
        userId={auth?.authenticated && auth?.user?.id ? String(auth.user.id) : null}
        onNavigate={navigate}
        onRequireLogin={() => openAuthModal()}
        showToast={showToast}
      />

      {/* เครื่องมือครีเอเตอร์ */}
      <Suspense fallback={<div className="h-28 sm:h-36 hero-cover-placeholder skeleton-block rounded-3xl border border-white/10" aria-label="กำลังโหลดเครื่องมือครีเอเตอร์" />}>
        <CreatorOsPanel
        loggedIn={Boolean(auth?.authenticated)}
        onRequireLogin={() => openAuthModal()}
          showToast={showToast}
        />
      </Suspense>
        </Suspense>
      )}

      {/* แถบเครื่องมือเสริมของร้าน แบบแถบเรียบไม่ซ้อนกล่อง */}
      <section className="py-4 border-y border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={BRAND_AVATAR_URL}
            alt="ร้านค้าทางการ meovv"
            className="w-9 h-9 rounded-full object-cover border border-white/15 shrink-0"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold text-white">meovv Official</span>
              <BadgeCheck className="w-4 h-4 text-[#5865F2] shrink-0" />
            </div>
            <p className="text-xs text-zinc-300">
              ลองจัดห้อง สร้างการ์ด และเชิญบอทได้ฟรี
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMemberCardOpen(true)}
            className="btn-glass px-3.5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <CreditCard className="w-3.5 h-3.5 text-amber-300" />
            <span>บัตรสมาชิก</span>
          </button>
          <button
            type="button"
            onClick={() => setBundleOpen(true)}
            className="btn-glass px-3.5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-sky-300" />
            <span>จัดเซ็ตสินค้า</span>
          </button>
          <button
            type="button"
            onClick={() => setArcadeOpen(true)}
            className="btn-glass px-3.5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Gamepad2 className="w-3.5 h-3.5 text-pink-300" />
            <span>มินิเกม</span>
          </button>
        </div>
      </section>

      {/* Pricing comparison + safety proof */}
      <PricingCompare
        onStartFree={() => navigate('builder')}
        onChoosePaid={tier => {
          const product = products.find(item => item.id === `plan_${tier}_30d`);
          if (product) {
            addAndOpenCart(product);
            showToast(`เพิ่มแพ็ก ${tier === 'pro' ? 'Pro 149 บาท' : 'Studio 399 บาท'} ลงตะกร้าแล้ว ใส่รหัสเซิร์ฟในหมายเหตุตอนสั่งซื้อ`, 'success');
          } else {
            setTab('catalog');
            scrollToCatalog();
            showToast('กำลังโหลดสินค้าแพ็กเกจ ลองกดอีกครั้งในอีกสักครู่', 'info');
          }
        }}
      />
      <SafetyProof />

      {/* Showcase Templates, Verified Reviews & Quick Support */}
      <section className="space-y-5 pt-2">
        {/* Real Showcase Templates */}
        <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-white">ตัวอย่างโครงสร้างเซิร์ฟพร้อมใช้งานจริง</h2>
              <p className="text-xs text-zinc-400">กดเลือกเทมเพลตเพื่อลองปรับชื่อห้องและสีธีมในหน้าจัดเซิร์ฟเวอร์ได้ทันที</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('builder')}
              className="btn-glass px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
            >
              <span>เปิดสตูดิโอจัดเซิร์ฟ</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {SHOWCASE_TEMPLATES.map(tpl => (
              <button
                key={tpl.id}
                type="button"
                onClick={() =>
                  setDiscordPreviewId(
                    tpl.id === 'shop'
                      ? 'luxury_shop'
                      : tpl.id === 'community'
                        ? 'cozy_cafe'
                        : 'esports_clan'
                  )
                }
                className="text-left rounded-2xl bg-white/[0.035] hover:bg-white/[0.07] border border-white/10 p-4 space-y-2 transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-mono text-rose-300 flex items-center justify-between gap-2">
                  <span>{tpl.badge}</span>
                  <span className="text-[10px] text-sky-300">กดลองดูตัวอย่าง →</span>
                </div>
                <div className="text-sm font-bold text-white">{tpl.title}</div>
                <p className="text-xs text-zinc-400 leading-relaxed">{tpl.detail}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Verified Buyer Reviews & Quick Support */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 glass-panel rounded-[26px] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                  <MessageSquareHeart className="w-4 h-4 text-rose-400" />
                  <span>รีวิวจากผู้ซื้อที่ยืนยันเลขออเดอร์จริง</span>
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {reviewsLoading
                    ? 'กำลังโหลดรีวิวจากผู้ซื้อ…'
                    : reviewStats.totalReviews > 0
                      ? `คะแนนเฉลี่ย ${reviewStats.averageRating.toFixed(1)}/5 จาก ${reviewStats.totalReviews.toLocaleString('th-TH')} รีวิวผู้ซื้อจริง`
                      : 'เขียนรีวิวได้เฉพาะออเดอร์ที่จ่ายเงินหรือรับของแล้ว'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewModalOpen(true)}
                className="btn-glass px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
              >
                เขียนรีวิวจากออเดอร์ของคุณ
              </button>
            </div>

            {reviewsLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" aria-busy="true" aria-label="กำลังโหลดรีวิว">
                {[1, 2].map(n => (
                  <div key={n} className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2" aria-hidden="true">
                    <div className="skeleton-block h-4 w-1/2" />
                    <div className="skeleton-block h-3 w-2/3" />
                    <div className="skeleton-block h-3 w-full" />
                  </div>
                ))}
              </div>
            ) : reviews.length === 0 ? (
              <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-6 text-center text-xs text-zinc-400">
                ยังไม่มีรีวิวเลย สั่งซื้อแล้วรับของแล้ว กด "เขียนรีวิวจากออเดอร์ของคุณ" ด้านบนได้เลย
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {reviews.map(rv => (
                  <article key={rv.id} className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white truncate">{rv.authorName}</span>
                      <span className="inline-flex items-center gap-0.5 text-amber-300 font-mono">
                        <Star className="w-3.5 h-3.5 fill-current" />
                        <span>{rv.rating}/5</span>
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400 truncate">
                      {rv.productTitle} · <span className="font-mono">{rv.orderRef}</span>
                    </div>
                    <p className="text-zinc-200 leading-relaxed">{rv.comment}</p>
                  </article>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-4 glass-panel rounded-[26px] p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="relative overflow-hidden rounded-2xl border border-white/10">
                <FreeImage src={TICKET_PANEL_IMAGE_URL} alt="โต๊ะคอมพิวเตอร์และไมโครโฟนของทีมช่วยเหลือ" width={1200} height={400} loading="lazy" className="h-28 w-full object-cover" />
                <span className="absolute bottom-2 right-2 rounded-full bg-black/60 p-1"><AnimatedEmoji id="ticket" size={28} /></span>
              </div>
              <div className="inline-flex items-center gap-2 text-sm font-extrabold text-white">
                <Headphones className="w-4 h-4 text-sky-300" />
                <span>มีปัญหาตรงไหน ทักมาได้เลย</span>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                สลิปค้างตรวจ คีย์ใช้ไม่ได้ หรืออยากถามคิวงานจัดเซิร์ฟ ทักแอดมินมาได้เลย
              </p>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setSupportOpen(true)}
                className="btn-glow-white w-full py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
              >
                ทักแอดมิน
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('orders');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="btn-glass w-full py-2 rounded-full text-xs font-semibold cursor-pointer"
              >
                เช็กสถานะออเดอร์และใบเสร็จ
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Translucent Product Quick-Detail Modal */}
      {detailProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setDetailProduct(null);
          }}
        >
          <div className="glass-panel-elevated w-full max-w-lg rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-zinc-400">
                  {detailProduct.category === 'service' ? 'บริการ Discord' : detailProduct.category === 'ai' ? 'แพ็ก AI ประจำเซิร์ฟ' : 'คีย์ดิจิทัล'} ·{' '}
                  {detailProduct.unlimited ? 'มีของ' : `เหลือ ${detailProduct.availableCount ?? 0} ชิ้น`}
                </div>
                <h2 className="text-lg font-extrabold text-white mt-0.5">{detailProduct.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailProduct(null)}
                aria-label="ปิดรายละเอียดสินค้า"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const detailVisual = getProductVisualMeta(detailProduct);
              const detailCustomPhoto = true;
              return (
                <div className={`relative aspect-[16/9] rounded-xl overflow-hidden bg-gradient-to-br ${detailVisual.backdropClass} border border-white/10`}>
                  <FreeImage
                    src={resolveProductImage(detailProduct.id, detailProduct.image, detailProduct.category)}
                    alt={detailProduct.title}
                    width={1200}
                    height={675}
                    className={`w-full h-full object-cover ${detailCustomPhoto ? 'opacity-100' : 'opacity-30 mix-blend-lighten'}`}
                  />
                  {detailProduct.category === 'ai' && (
                    <>
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute inset-0 bg-gradient-to-tr ${aiPackVisual(detailProduct).tint}`}
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute bottom-2.5 right-2.5 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/65 border border-white/25 text-[11px] font-bold text-white"
                      >
                        {aiPackVisual(detailProduct).label}
                      </span>
                    </>
                  )}
                  {!detailCustomPhoto && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 flex flex-col items-start justify-end p-4 bg-gradient-to-t from-black/75 via-black/20 to-transparent"
                    >
                      <span className={`mb-2 inline-flex h-11 w-11 items-center justify-center rounded-xl border ${detailVisual.iconBgClass}`}>
                        <ProductTypeIcon kind={detailVisual.kind} className="w-5 h-5" />
                      </span>
                      <span className={`text-xs font-bold tracking-wide ${detailVisual.accentTextClass}`}>
                        {detailProduct.badge || detailVisual.shortLabel}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}

            <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed">{detailProduct.description}</p>

            <ul className="space-y-2 rounded-2xl bg-white/[0.04] border border-white/10 p-4 text-xs text-zinc-200">
              {(PRODUCT_INCLUDES[detailProduct.id] || [
                'รับข้อมูลสินค้าและใบเสร็จทันทีเมื่อยอดจ่ายเข้าแล้ว',
                'ปรับแต่งชื่อเล่นบอท สียศ และเบอร์รับเงินเฉพาะเซิร์ฟได้ตลอดในหน้าตั้งค่าบอท'
              ]).map((line, i) => (
                <li key={i} className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>

            <div className="flex items-center justify-between pt-2 border-t border-white/10">
              <div className="text-2xl font-extrabold font-mono tabular-nums text-white">
                ฿{Number(detailProduct.price).toLocaleString('th-TH')}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    addAndOpenCart(detailProduct);
                    setDetailProduct(null);
                  }}
                  className="btn-glass px-4 py-2.5 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>ลงตะกร้า</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleInstantBuy(detailProduct)}
                  className="btn-glow-white px-5 py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
                >
                  สั่งซื้อทันที
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Frosted Guide Modal */}
      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setGuideOpen(false);
          }}
        >
          <div className="glass-panel-elevated w-full max-w-lg rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-white">วิธีใช้งานและตั้งค่าบอทหลังซื้อ</h2>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="ปิดหน้าต่าง"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs text-zinc-300 leading-relaxed">
              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                <strong className="text-white block mb-1">ทำเองฟรี (฿0) vs แพ็กเกจร้าน (฿39–฿99)</strong>
                จัดโครงห้อง สร้างการ์ด Embed ตั้งค่าบอทพื้นฐานเองได้ฟรี แพ็กร้านได้คีย์พร้อมใช้ หรือให้ทีมงานจัดเซ็ตการ์ด/เซิร์ฟให้ ส่งเข้าห้องจริงเลย
              </div>
              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                <strong className="text-white block mb-1">เปลี่ยนชื่อบอท สียศ และเบอร์รับเงินทีหลังได้ตลอด</strong>
                เชิญบอทเข้าเซิร์ฟแล้ว เข้ามาที่แท็บ <strong className="text-white">ตั้งค่าบอท</strong> แก้ชื่อเล่นบอท สีบทบาท meovv Theme เบอร์ TrueMoney รับเงินของเซิร์ฟตัวเอง และตั้งร้านขายยศ <code className="font-mono text-zinc-100">/setup_shop</code> ได้ทุกเมื่อ
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setGuideOpen(false);
                  navigate('bot');
                }}
                className="btn-glow-white px-5 py-2.5 rounded-full text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                <span>ไปหน้าตั้งค่าบอท</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DeCoS Live Profile Preview Modal */}
      {previewDecos && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setPreviewDecos(null);
          }}
        >
          <div className="glass-panel-elevated w-full max-w-md rounded-3xl p-5 sm:p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-zinc-400">
                  {previewDecos.typeLabel || 'ของตกแต่งโปรไฟล์'}
                  {previewDecos.collection ? ` · ${previewDecos.collection}` : ''}
                </div>
                <h2 className="text-lg font-extrabold text-white mt-0.5">
                  {previewDecos.nameTh || previewDecos.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDecos(null)}
                aria-label="ปิดตัวอย่างกรอบโปรไฟล์"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Discord Profile Card Preview Mockup */}
            <div className="rounded-3xl overflow-hidden bg-[#1e1f22] border border-white/15 shadow-2xl">
              <div
                className="h-24 relative bg-gradient-to-r from-rose-500/35 via-indigo-500/30 to-sky-500/30"
                style={
                  previewDecos.type === 'profile_effect'
                    ? {
                        backgroundImage: `url(${(previewAnimated && previewDecos.motionUrl) || previewDecos.image || ''})`,
                        backgroundSize: 'cover',
                        backgroundPosition: 'center'
                      }
                    : undefined
                }
              >
                {previewDecos.motionUrl && (
                  <button
                    type="button"
                    onClick={() => setPreviewAnimated(v => !v)}
                    className="absolute top-3 right-3 px-3 py-1 rounded-full bg-black/65 border border-white/20 text-[10px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    {previewAnimated ? <Play className="w-3 h-3" /> : <ImageIcon className="w-3 h-3" />}
                    <span>{previewAnimated ? 'กำลังเล่นแบบเคลื่อนไหว' : 'ภาพนิ่ง'}</span>
                  </button>
                )}
              </div>

              <div className="px-5 pb-5 -mt-12 relative space-y-3">
                <div className="relative w-24 h-24">
                  <img
                    src={auth?.user?.avatarUrl || BRAND_AVATAR_URL}
                    alt="ตัวอย่างโปรไฟล์"
                    className="w-20 h-20 rounded-full object-cover border-4 border-[#1e1f22] absolute left-2 top-2 bg-black"
                  />
                  {previewDecos.type !== 'nameplate' && (
                    <img
                      src={
                        (previewAnimated && previewDecos.motionUrl) ||
                        previewDecos.image ||
                        previewDecos.thumbUrl ||
                        ''
                      }
                      alt={previewDecos.nameTh || previewDecos.name}
                      referrerPolicy="no-referrer"
                      className="w-24 h-24 object-contain relative z-10 pointer-events-none"
                    />
                  )}
                </div>

                <div
                  className="rounded-2xl p-3 border border-white/10"
                  style={
                    previewDecos.type === 'nameplate'
                      ? {
                          backgroundImage: `linear-gradient(90deg, rgba(16,17,22,0.8), rgba(16,17,22,0.35)), url(${
                            (previewAnimated && previewDecos.motionUrl) || previewDecos.image || ''
                          })`,
                          backgroundSize: 'cover',
                          backgroundPosition: 'center'
                        }
                      : { backgroundColor: 'rgba(255,255,255,0.04)' }
                  }
                >
                  <div className="text-sm font-extrabold text-white">
                    {auth?.user?.globalName || auth?.user?.username || 'สมาชิก meovv'}
                  </div>
                  <div className="text-xs text-zinc-300">
                    @{auth?.user?.username || 'meovv_user'}
                  </div>
                </div>
              </div>
            </div>

            {previewDecos.description && (
              <p className="text-xs text-zinc-300 leading-relaxed">{previewDecos.description}</p>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-white/10">
              <div className="text-2xl font-extrabold font-mono tabular-nums text-white">
                ฿{resolveDecosPrice(previewDecos).toLocaleString('th-TH')}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    handleAddDecosToCart(previewDecos);
                    setPreviewDecos(null);
                  }}
                  className="btn-glass px-4 py-2.5 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>ลงตะกร้า</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const item = previewDecos;
                    setPreviewDecos(null);
                    handleInstantBuyDecos(item);
                  }}
                  className="btn-glow-white px-5 py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
                >
                  สั่งซื้อทันที
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Verified Review Modal */}
      {reviewModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setReviewModalOpen(false);
          }}
        >
          <div className="glass-panel-elevated w-full max-w-md rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-white">เขียนรีวิวจากออเดอร์ของคุณ</h2>
              <button
                type="button"
                onClick={() => setReviewModalOpen(false)}
                aria-label="ปิดหน้าต่างรีวิว"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                aria-label="เลขออเดอร์ที่จ่ายแล้ว"
                value={revOrderRef}
                onChange={e => setRevOrderRef(e.target.value.toUpperCase())}
                placeholder="เลขออเดอร์ที่จ่ายแล้ว เช่น MV-A1B2C3"
                className="glass-input w-full rounded-full px-4 py-2.5 font-mono uppercase"
              />
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                aria-label="รหัสใบเสร็จ"
                value={revSecret}
                onChange={e => setRevSecret(e.target.value)}
                placeholder="รหัสใบเสร็จที่ได้ตอนสั่งซื้อ"
                className="glass-input w-full rounded-full px-4 py-2.5 font-mono"
              />
              <input
                type="text"
                autoComplete="nickname"
                aria-label="ชื่อที่จะแสดงในรีวิว"
                value={revAuthor}
                onChange={e => setRevAuthor(e.target.value)}
                placeholder="ชื่อที่จะแสดงในรีวิว (เว้นว่างได้)"
                className="glass-input w-full rounded-full px-4 py-2.5"
              />
              <div className="flex items-center justify-between px-2">
                <span className="text-zinc-300">ความพึงพอใจ</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map(n => (
                    <button
                      key={n}
                      type="button"
                      aria-label={`ให้ ${n} ดาว`}
                      aria-pressed={revRating === n}
                      onClick={() => setRevRating(n)}
                      className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer ${
                        revRating >= n ? 'text-amber-300' : 'text-zinc-600'
                      }`}
                    >
                      <Star className={`w-4 h-4 ${revRating >= n ? 'fill-current' : ''}`} />
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={3}
                aria-label="ข้อความรีวิว"
                value={revComment}
                onChange={e => setRevComment(e.target.value)}
                placeholder="ใช้แล้วเป็นยังไง เล่าให้ฟังหน่อย…"
                className="glass-input w-full rounded-2xl p-3.5"
              />
            </div>
            <button
              type="button"
              disabled={revSubmitting}
              aria-busy={revSubmitting}
              onClick={handleSubmitReview}
              className="btn-glow-white w-full py-2.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
            >
              {revSubmitting ? 'กำลังส่งรีวิว…' : 'ยืนยันส่งรีวิว'}
            </button>
          </div>
        </div>
      )}

      {/* Quick Support Contact Modal */}
      {supportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setSupportOpen(false);
          }}
        >
          <div className="glass-panel-elevated w-full max-w-md rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-white">ทักแอดมินร้าน</h2>
              <button
                type="button"
                onClick={() => setSupportOpen(false)}
                aria-label="ปิดหน้าต่างทักแอดมิน"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative overflow-hidden rounded-2xl border border-white/10">
              <FreeImage src={TICKET_PANEL_IMAGE_URL} alt="โต๊ะคอมพิวเตอร์และไมโครโฟนของทีมช่วยเหลือ" width={1200} height={400} className="h-32 w-full object-cover" />
              <span className="absolute bottom-2 right-2 rounded-full bg-black/60 p-1"><AnimatedEmoji id="ticket" size={32} /></span>
            </div>
            <div className="space-y-3 text-xs text-zinc-300 leading-relaxed">
              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-1.5">
                <div className="font-bold text-white">1. แจ้งสลิปค้างตรวจ หรือคีย์มีปัญหา</div>
                <p>จดเลขออเดอร์ (ขึ้นต้นด้วย <span className="font-mono text-white">MV-</span>) กับภาพใบเสร็จไว้ แล้วเปิดตั๋วในเซิร์ฟ Discord ของร้าน แอดมินจะดูให้</p>
              </div>
              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-1.5">
                <div className="font-bold text-white">2. เบอร์รับเงินของร้าน</div>
                {storePhone ? (
                  <div className="space-y-1 pt-1">
                    <span className="font-mono text-white font-bold">{formatPhoneDisplay(storePhone)}</span>
                    <p>เบอร์นี้ปิดบางส่วนไว้ กันคนอื่นเห็น ใช้เทียบเลขท้ายตอนสแกน QR ในหน้าจ่ายเงินอย่างเดียว อย่าโอนตามเลขที่เห็นตรงนี้</p>
                  </div>
                ) : (
                  <p>ร้านยังไม่ได้ตั้งเบอร์รับเงิน หรือเบอร์รับเงินจริงจะโชว์แบบปิดบางส่วนในหน้าจ่ายเงินหลังสร้างออเดอร์ โอนเข้าบัญชีอื่นนอกจาก QR ในหน้านั้นไม่ได้</p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSupportOpen(false)}
              className="btn-glow-white w-full py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
            >
              รับทราบ
            </button>
          </div>
        </div>
      )}

      {/* Warranty Claim Modal */}
      {claimOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setClaimOrder(null);
          }}
        >
          <div className="glass-panel-elevated w-full max-w-md rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-white">แจ้งเคลมสินค้า ({claimOrder.ref})</h2>
              <button
                type="button"
                onClick={() => setClaimOrder(null)}
                aria-label="ปิดหน้าต่างแจ้งเคลม"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 text-zinc-300">
                สินค้า: <strong className="text-white">{claimOrder.title}</strong>
              </div>
              <textarea
                rows={3}
                aria-label="อธิบายปัญหาที่พบ"
                value={claimReason}
                onChange={e => setClaimReason(e.target.value)}
                placeholder="อธิบายปัญหาที่พบ เช่น คีย์ใช้งานไม่ได้ / ยศหลุดก่อนกำหนด…"
                className="glass-input w-full rounded-2xl p-3.5"
              />
              <label className="btn-glass w-full py-2.5 px-4 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{claimUploading ? 'กำลังอัปโหลด…' : claimProofUrl ? 'เปลี่ยนภาพหลักฐานแล้ว ✓' : 'แนบภาพหลักฐาน (ถ้ามี)'}</span>
                <input
                  type="file"
                  accept="image/*"
                  aria-label="แนบภาพหลักฐาน"
                  className="sr-only"
                  onChange={e => {
                    handleUploadClaimProof(e.target.files?.[0] || null);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
            </div>
            <button
              type="button"
              disabled={claimSubmitting}
              aria-busy={claimSubmitting}
              onClick={handleSubmitWarrantyClaim}
              className="btn-glow-white w-full py-2.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
            >
              {claimSubmitting ? 'กำลังส่งคำขอ…' : 'ยืนยันส่งคำขอเคลม'}
            </button>
          </div>
        </div>
      )}

      {arcadeOpen && (
        <Suspense fallback={null}>
          <ArcadeHubModal
        open={arcadeOpen}
        onClose={() => setArcadeOpen(false)}
        onApplyCoupon={code => {
          setSavedGameCoupon(code);
          addSavedCoupon({ code, label: 'โค้ดส่วนลดที่เลือกใช้ล่าสุด', source: 'arcade' });
          showToast(`บันทึกโค้ด ${code} ไว้ใช้ตอนสั่งซื้อแล้ว!`, 'success');
          }}
          />
        </Suspense>
      )}

      {memberCardOpen && (
        <Suspense fallback={null}>
      <MemberCardModal
        open={memberCardOpen}
        onClose={() => setMemberCardOpen(false)}
        loyaltyProfile={loyaltyProfile}
        checkinStatus={checkinStatus}
        referralProfile={referralProfile}
      />
        </Suspense>
      )}

      {bundleOpen && (
        <Suspense fallback={null}>
          <BundleBuilderModal open={bundleOpen} onClose={() => setBundleOpen(false)} products={products} />
        </Suspense>
      )}

      {discordPreviewId && (
        <Suspense fallback={null}>
      <DiscordPreviewModal
        open={Boolean(discordPreviewId)}
        onClose={() => setDiscordPreviewId(null)}
        initialPresetId={discordPreviewId || undefined}
      />
        </Suspense>
      )}

      {checkoutOpen && (
        <Suspense fallback={null}>
      <CheckoutModal
        open={checkoutOpen}
        items={checkoutItems}
        couponCode={checkoutCoupon}
        fromCart={checkoutFromCart}
        existingOrder={resumeOrder}
        existingOrderSecret={resumeSecret}
        guildShopId={
          resumeOrder?.source === 'guild_role' && resumeOrder.guildId
            ? resumeOrder.guildId
            : undefined
        }
        guildWalletPhone={resumeOrder?.walletPhoneMasked || ''}
        guildPayoutConfigured={resumeOrder?.payoutConfigured}
        onClose={() => {
          setCheckoutOpen(false);
          setResumeOrder(null);
          setResumeSecret('');
          fetchCatalog();
          fetchMyOrders();
          setRecentOrders(loadRecentOrderRefs());
          if (lookupRef.trim()) {
            void performLookupOrder(lookupRef, lookupSecret, { quiet: true });
          }
        }}
        onOrderChange={mergeMyOrder}
        onSuccessClearCart={usedCouponCode => {
          if (checkoutFromCart) clearCart();
          // ถอดใบที่ใช้ออเดอร์นี้จริง ผู้ใช้อาจสลับโค้ดในหน้าจ่ายเงินจากใบตั้งต้น
          const used = usedCouponCode || checkoutCoupon;
          if (used) removeSavedCoupon(used);
          setSavedGameCoupon('');
        }}
      />
        </Suspense>
      )}
    </div>
  );
}
