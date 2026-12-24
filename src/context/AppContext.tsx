import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AppRoute, AuthStatus, CartItem, SavedCouponItem, StockProduct, ToastItem, WalletTransaction } from '../types';
import { getCloudBoundDiscordId } from '../utils/cloudBinding';
import { clearRecentOrderRefs } from '../utils/recentOrders';
import { isSingleUnitProduct, maxQtyForProduct } from '../utils/cartRules';
import { createWalletRefresher, WALLET_CHANGED_EVENT } from '../utils/walletSync';
import { recordShopFunnel } from '../utils/shopFunnel';

const LAST_DISCORD_UID_KEY = 'meovv_last_discord_uid';
const ACCOUNT_LOCAL_KEYS = [
  'meovv_cart_v2',
  'meovv_favs_v2',
  'meovv_saved_coupons_v1',
  'meovv_guild_id',
  'meovv_card_draft_v1',
  'meovv_card_presets_v1',
  'meovv_builder_draft_v1',
  'meovv_builder_presets_v1',
  'meovv_guild_snapshots_v1',
  'meovv_ref_code',
  'meovv_admin_token',
  'meovv_cloud_bound_discord_id'
];

interface AppContextValue {
  route: AppRoute;
  guildShopId: string;
  publicShopSlug: string;
  navigate: (next: AppRoute) => void;
  openGuildShop: (guildId: string) => void;
  auth: AuthStatus | null;
  authLoading: boolean;
  /** false until the first /api/auth/status check settles — use to avoid flashing logged-out UI/zero balances. */
  authChecked: boolean;
  authConnecting: boolean;
  refreshAuth: () => Promise<AuthStatus | null>;
  refreshGuilds: () => Promise<AuthStatus | null>;
  authModalOpen: boolean;
  authDiagError: string;
  blockedPopupUrl: string;
  openAuthModal: (diagMessage?: string) => void;
  closeAuthModal: () => void;
  startDiscordOAuth: (mode?: 'bot' | 'login', guildId?: string) => Promise<void>;
  logoutDiscord: () => Promise<void>;
  selectedGuildId: string;
  setSelectedGuildId: (id: string) => void;
  cart: CartItem[];
  cartDrawerOpen: boolean;
  setCartDrawerOpen: (open: boolean) => void;
  pendingCartCheckout: { couponCode: string; items: CartItem[] } | null;
  requestCartCheckout: (couponCode?: string) => void;
  clearPendingCartCheckout: () => void;
  pendingSearchFocus: boolean;
  requestSearchFocus: () => void;
  consumeSearchFocus: () => void;
  arcadeOpen: boolean;
  setArcadeOpen: (open: boolean) => void;
  savedCoupons: SavedCouponItem[];
  refreshSavedCoupons: () => Promise<void>;
  addSavedCoupon: (coupon: Omit<SavedCouponItem, 'createdAt'>) => void;
  removeSavedCoupon: (code: string) => void;
  cleanupDeadSavedCoupons: () => Promise<number>;
  addToCart: (product: StockProduct) => void;
  addCustomToCart: (item: Omit<CartItem, 'qty'>) => void;
  updateCartQty: (productId: string, delta: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  favorites: string[];
  toggleFavorite: (productId: string) => void;
  walletBalance: number;
  walletPhone: string;
  walletTransactions: WalletTransaction[];
  refreshWallet: () => Promise<void>;
  /** ยอดคงเหลือที่เซิร์ฟเวอร์ส่งกลับมากับผลธุรกรรม ใช้โชว์ทันทีไม่ต้องรอโหลดใหม่ */
  applyWalletBalance: (balance: unknown) => void;
  toasts: ToastItem[];
  showToast: (message: string, tone?: ToastItem['tone']) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function extractPublicShopSlug(pathname: string): string {
  // ชื่อร้านภาษาไทยอยู่ใน URL แบบเข้ารหัส %XX ต้องถอดก่อนเทียบ
  // ไม่งั้น slug ว่างแล้วหน้าร้านขึ้นว่าไม่พบร้าน ทั้งที่ลิงก์ถูก
  let clean = pathname.replace(/\/+$/, '') || '/';
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // รหัส % เสีย ใช้ค่าเดิมเทียบต่อ จะไม่ตรงรูปแบบแล้วคืนค่าว่างเอง
  }
  const match = clean.match(/^\/shop\/([a-z0-9\u0E00-\u0E7F][a-z0-9\u0E00-\u0E7F-]{1,63})$/i);
  return match ? match[1] : '';
}

function extractGuildShopId(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const match = clean.match(/^\/s\/(\d{15,22})$/);
  return match ? match[1] : '';
}

function pathToRoute(pathname: string, search: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (/^\/s\/\d{15,22}$/.test(clean)) return 'guildShop';
  if (/^\/shop\/[^/]+$/.test(clean)) return 'publicShop';
  if (clean === '/store') return 'store';
  if (clean === '/ai') return 'ai';
  if (clean === '/builder') return 'builder';
  if (clean === '/studio') return 'studio';
  if (clean === '/bot') return 'bot';
  if (clean === '/invite') return 'invite';
  if (clean === '/admin') return 'admin';
  if (clean === '/status') return 'status';
  if (clean === '/activity') return 'activity';
  // เปิดจาก Discord Activity: URL Mapping ชี้มาที่โดเมนหลัก Discord จะเติม
  // frame_id มาให้ พาเข้าเกมการ์ดลูมาดริฟต์เลย ไม่ต้องแก้ Mapping เป็นเส้นทางย่อย
  if (new URLSearchParams(search).has('frame_id')) return 'activity';
  const params = new URLSearchParams(search);
  const view = params.get('view');
  if (view === 'ai') return 'ai';
  if (view === 'security') return 'bot';
  if (view === 'studio') return 'studio';
  if (view === 'builder') return 'builder';
  if (view === 'admin') return 'admin';
  if (view === 'status') return 'status';
  return 'store';
}

function routeToPath(route: AppRoute, guildShopId = '', publicShopSlug = ''): string {
  switch (route) {
    case 'guildShop':
      return guildShopId ? `/s/${guildShopId}` : '/store';
    case 'publicShop':
      return publicShopSlug ? `/shop/${encodeURIComponent(publicShopSlug)}` : '/store';
    case 'ai':
      return '/ai';
    case 'builder':
      return '/builder';
    case 'studio':
      return '/studio';
    case 'bot':
      return '/bot';
    case 'invite':
      return '/invite';
    case 'admin':
      return '/admin';
    case 'status':
      return '/status';
    case 'activity':
      return '/activity';
    default:
      return '/store';
  }
}

export function formatPhoneDisplay(raw: string): string {
  const text = String(raw || '').trim();
  // เบอร์จาก API สาธารณะปิดบางส่วนมาแล้ว (เช่น 096•••4567) ต้องโชว์แบบปิดบังตามเดิม
  // ห้ามตัดเครื่องหมายปิดบังออกจนเหลือเลขไม่ครบ ลูกค้าจะเข้าใจว่าเป็นเบอร์ที่โอนได้
  if (/[•*xX]/.test(text)) return text;
  const d = text.replace(/[^0-9]/g, '');
  // เบอร์เต็มที่หลุดมาถึงหน้านี้ก็ปิดบังก่อนโชว์เสมอ หน้าเว็บลูกค้าไม่มีที่โชว์เบอร์เต็ม
  if (d.length === 10) return `${d.slice(0, 3)}•••${d.slice(6)}`;
  if (d.length === 13) return `${d.slice(0, 3)}••••••${d.slice(9)}`;
  return d ? '•••' : '';
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<AppRoute>(() =>
    pathToRoute(window.location.pathname, window.location.search)
  );
  const [guildShopId, setGuildShopId] = useState<string>(() =>
    extractGuildShopId(window.location.pathname)
  );
  const [publicShopSlug, setPublicShopSlug] = useState<string>(() =>
    extractPublicShopSlug(window.location.pathname)
  );
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authChecked, setAuthChecked] = useState(false);
  const [authConnecting, setAuthConnecting] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authDiagError, setAuthDiagError] = useState('');
  const [blockedPopupUrl, setBlockedPopupUrl] = useState('');
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const awaitingNewTabAuthRef = useRef(false);

  const stopPopupPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);
  const [selectedGuildId, setSelectedGuildId] = useState<string>(() => {
    try {
      return localStorage.getItem('meovv_guild_id') || '';
    } catch {
      return '';
    }
  });

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('meovv_cart_v2') || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.map((item: CartItem) =>
        isSingleUnitProduct(item.productId, item.category)
          ? { ...item, qty: 1, maxQty: 1 }
          : item
      );
    } catch {
      return [];
    }
  });
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [pendingCartCheckout, setPendingCartCheckout] = useState<{ couponCode: string; items: CartItem[] } | null>(null);
  const [pendingSearchFocus, setPendingSearchFocus] = useState(false);
  const [arcadeOpen, setArcadeOpen] = useState(false);
  const [savedCoupons, setSavedCoupons] = useState<SavedCouponItem[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('meovv_saved_coupons_v1') || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  });

  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('meovv_favs_v2') || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  });

  const [walletBalance, setWalletBalance] = useState(0);
  const [walletPhone, setWalletPhone] = useState('');
  const [walletTransactions, setWalletTransactions] = useState<WalletTransaction[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const showToast = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts(prev => [...prev.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3600);
  }, []);

  const navigate = useCallback((next: AppRoute) => {
    const targetPath = routeToPath(next, guildShopId, publicShopSlug);
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ route: next }, '', targetPath);
    }
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [guildShopId, publicShopSlug]);

  const openGuildShop = useCallback((id: string) => {
    const clean = String(id || '').replace(/[^0-9]/g, '');
    if (!/^\d{15,22}$/.test(clean)) return;
    setGuildShopId(clean);
    const targetPath = `/s/${clean}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ route: 'guildShop', guildShopId: clean }, '', targetPath);
    }
    setRoute('guildShop');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPop = () => {
      setGuildShopId(extractGuildShopId(window.location.pathname));
      // กดย้อนกลับ/ไปหน้าระหว่างร้านสองร้าน ต้องสลับ slug ตาม URL ด้วย
      setPublicShopSlug(extractPublicShopSlug(window.location.pathname));
      setRoute(pathToRoute(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // โหลดยอดใหม่ทุกธุรกรรมและตอนกลับมาโฟกัสหน้า
  // ผลของคำขอล่าสุดเท่านั้นที่เขียนลงจอ คำขอเก่าที่ตอบช้ากว่าจะไม่ทับยอดใหม่
  const walletRefresherRef = useRef<(() => Promise<number | null>) | null>(null);
  const authUidRef = useRef('');
  if (!walletRefresherRef.current) {
    walletRefresherRef.current = createWalletRefresher(
      async () => {
        const res = await fetch('/api/store/wallet', { credentials: 'include', cache: 'no-store' });
        const data = await res.json().catch(() => null);
        if (!data?.ok) return null;
        // ยอดต้องเป็นของบัญชีที่ล็อกอินอยู่เท่านั้น สลับบัญชีกลางทางห้ามโชว์ยอดคนก่อน
        const uid = data.discordUserId ? String(data.discordUserId) : '';
        if (authUidRef.current && uid && uid !== authUidRef.current) return null;
        if (!authUidRef.current && uid) return null;
        return {
          discordUserId: uid,
          balance: Number(data.balance || 0),
          walletPhone: data.walletPhone ? String(data.walletPhone) : '',
          transactions: Array.isArray(data.transactions) ? data.transactions : []
        };
      },
      snapshot => {
        setWalletBalance(snapshot.balance);
        // ร้านถอดเบอร์ออกต้องล้างเบอร์เก่าบนจอด้วย ไม่ค้างเบอร์เดิมให้โอนผิดบัญชี
        setWalletPhone(snapshot.walletPhone || '');
        setWalletTransactions((snapshot.transactions || []) as WalletTransaction[]);
      }
    );
  }
  const refreshWallet = useCallback(async () => {
    await walletRefresherRef.current?.();
  }, []);

  const applyWalletBalance = useCallback((balance: unknown) => {
    const value = Number(balance);
    if (Number.isFinite(value)) setWalletBalance(value);
  }, []);

  const clearAccountLocalState = useCallback(async () => {
    setCart([]);
    setFavorites([]);
    setSavedCoupons([]);
    setSelectedGuildId('');
    setWalletBalance(0);
    setWalletTransactions([]);
    setPendingCartCheckout(null);
    setCartDrawerOpen(false);
    clearRecentOrderRefs();
    try {
      for (const k of ACCOUNT_LOCAL_KEYS) {
        localStorage.removeItem(k);
      }
      localStorage.removeItem(LAST_DISCORD_UID_KEY);
    } catch {}
    try {
      // โหลด Firebase เฉพาะตอนออกจากระบบ/สลับบัญชี ไม่แบกไว้ตั้งแต่เปิดเว็บ
      const { signOutGoogleCloud } = await import('../lib/firebase');
      await signOutGoogleCloud();
    } catch {}
  }, []);

  const refreshAuth = useCallback(async (): Promise<AuthStatus | null> => {
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/status', { credentials: 'include', cache: 'no-store' });
      const data = (await res.json()) as AuthStatus;
      const nextUid = data?.authenticated && data?.user?.id ? String(data.user.id) : '';
      authUidRef.current = nextUid;
      let prevUid = '';
      try {
        prevUid = localStorage.getItem(LAST_DISCORD_UID_KEY) || '';
      } catch {}
      const boundCloudUid = getCloudBoundDiscordId();

      // If previous signed-in user switched accounts or logged out, wipe local & cloud state so nothing leaks across accounts
      if ((prevUid && prevUid !== nextUid) || (boundCloudUid && boundCloudUid !== nextUid)) {
        await clearAccountLocalState();
      }
      try {
        if (nextUid) localStorage.setItem(LAST_DISCORD_UID_KEY, nextUid);
        else localStorage.removeItem(LAST_DISCORD_UID_KEY);
      } catch {}

      setAuth(data);
      const guilds = data.managedGuilds || data.guilds || [];
      setSelectedGuildId(prev => {
        if (prev && guilds.some(g => g.id === prev)) return prev;
        if (data.lastInstalledGuild?.id && guilds.some(g => g.id === data.lastInstalledGuild?.id)) {
          return data.lastInstalledGuild.id;
        }
        return guilds[0]?.id || '';
      });
      return data;
    } catch {
      return null;
    } finally {
      setAuthLoading(false);
      setAuthChecked(true);
    }
  }, [clearAccountLocalState]);

  // ดึงรายชื่อเซิร์ฟจาก Discord ใหม่ทันที เซิร์ฟที่เพิ่งเข้าหรือเพิ่งเชิญบอท
  // จะโผล่ในตัวเลือกเลย ไม่ต้องออกจากระบบแล้วเข้าใหม่
  const refreshGuilds = useCallback(async (): Promise<AuthStatus | null> => {
    try {
      const res = await fetch('/api/auth/refresh-guilds', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store'
      });
      const data = (await res.json().catch(() => null)) as AuthStatus | null;
      if (res.ok && data?.ok) {
        setAuth(prev => ({ ...(prev || data), ...data }));
        return data;
      }
    } catch {}
    return refreshAuth();
  }, [refreshAuth]);

  const refreshSavedCoupons = useCallback(async () => {
    try {
      const res = await fetch('/api/store/my-coupons', { credentials: 'include' });
      const data = await res.json();
      if (data?.ok && data.authenticated && Array.isArray(data.coupons)) {
        setSavedCoupons(data.coupons);
        return;
      }
      // Guest mode: enrich local coupons with live status badges (active/used/expired/missing)
      let localList: SavedCouponItem[] = [];
      try {
        const raw = JSON.parse(localStorage.getItem('meovv_saved_coupons_v1') || '[]');
        localList = Array.isArray(raw) ? raw : [];
      } catch {}
      if (!localList.length) return;
      const statusRes = await fetch('/api/store/coupons/status-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codes: localList.map(c => c.code) })
      });
      const statusData = await statusRes.json();
      if (statusData?.ok && statusData.statuses) {
        setSavedCoupons(prev =>
          prev.map(item => {
            const st = statusData.statuses[item.code];
            if (!st) return item;
            return {
              ...item,
              discountType: st.discountType,
              discountValue: st.exists ? st.discountValue : item.discountValue,
              minSpend: st.minSpend,
              maxDiscount: st.maxDiscount,
              expiresAt: st.expiresAt,
              status: st.status,
              valid: st.valid,
              statusReason: st.reason
            };
          })
        );
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    refreshAuth();
    refreshWallet();
    refreshSavedCoupons();
  }, [refreshAuth, refreshWallet, refreshSavedCoupons]);

  useEffect(() => {
    if (!auth?.authenticated) return;
    void refreshWallet();
  }, [route, auth?.authenticated, refreshWallet]);

  useEffect(() => {
    if (!auth?.authenticated) return;
    const syncWhenVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshWallet();
      }
    };
    const onWalletChanged = () => {
      void refreshWallet();
    };
    window.addEventListener('focus', syncWhenVisible);
    window.addEventListener(WALLET_CHANGED_EVENT, onWalletChanged);
    document.addEventListener('visibilitychange', syncWhenVisible);
    const intervalId = window.setInterval(syncWhenVisible, 15000);
    return () => {
      window.removeEventListener('focus', syncWhenVisible);
      window.removeEventListener(WALLET_CHANGED_EVENT, onWalletChanged);
      document.removeEventListener('visibilitychange', syncWhenVisible);
      window.clearInterval(intervalId);
    };
  }, [auth?.authenticated, refreshWallet]);

  useEffect(() => {
    try {
      if (selectedGuildId) localStorage.setItem('meovv_guild_id', selectedGuildId);
    } catch {}
  }, [selectedGuildId]);

  useEffect(() => {
    try {
      localStorage.setItem('meovv_cart_v2', JSON.stringify(cart));
    } catch {}
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem('meovv_favs_v2', JSON.stringify(favorites));
    } catch {}
  }, [favorites]);

  useEffect(() => {
    try {
      localStorage.setItem('meovv_saved_coupons_v1', JSON.stringify(savedCoupons.slice(0, 12)));
    } catch {}
  }, [savedCoupons]);

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (popupRef.current && ev.source !== popupRef.current) return;
      if (!ev.data || typeof ev.data !== 'object') return;
      const msgType = ev.data.type;
      if (msgType === 'OAUTH_AUTH_SUCCESS' || (msgType === 'meovv-oauth-result' && ev.data.success)) {
        stopPopupPolling();
        popupRef.current = null;
        awaitingNewTabAuthRef.current = false;
        setAuthConnecting(false);
        setAuthModalOpen(false);
        setAuthDiagError('');
        setBlockedPopupUrl('');
        refreshAuth().then(status => {
          refreshWallet();
          refreshSavedCoupons();
          if (status?.authenticated && status.user) {
            showToast(`เข้าสู่ระบบเป็น ${status.user.globalName || status.user.username} สำเร็จ`, 'success');
          } else {
            setAuthDiagError('ยืนยันตัวตนแล้วแต่เบราว์เซอร์ไม่ได้ส่งคุกกี้กลับมา อนุญาตคุกกี้แล้วลองเปิดเว็บหลักตรง ๆ ดู');
            setAuthModalOpen(true);
          }
        });
      } else if (msgType === 'OAUTH_AUTH_ERROR' || (msgType === 'meovv-oauth-result' && !ev.data.success)) {
        stopPopupPolling();
        popupRef.current = null;
        awaitingNewTabAuthRef.current = false;
        setAuthConnecting(false);
        const rawErr = String(ev.data.error || 'เข้าสู่ระบบ Discord ไม่สำเร็จ');
        const errText = rawErr
          .replace(/invalid_client[:\s]*/gi, '')
          .replace(/Settings\s*→\s*Secrets/gi, 'การตั้งค่าระบบ')
          .trim() || 'เข้าสู่ระบบ Discord ไม่สำเร็จ';
        setAuthDiagError(errText);
        setAuthModalOpen(true);
        showToast(errText, 'error');
      }
    };
    const onFocus = () => {
      if (!awaitingNewTabAuthRef.current && !popupRef.current) return;
      if (popupRef.current && !popupRef.current.closed) return;
      awaitingNewTabAuthRef.current = false;
      refreshAuth().then(status => {
        if (status?.authenticated && status.user) {
          stopPopupPolling();
          popupRef.current = null;
          setAuthConnecting(false);
          setAuthModalOpen(false);
          setAuthDiagError('');
          setBlockedPopupUrl('');
          refreshWallet();
          refreshSavedCoupons();
          showToast(`เข้าสู่ระบบเป็น ${status.user.globalName || status.user.username} สำเร็จ`, 'success');
        }
      });
    };
    window.addEventListener('message', onMsg);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('message', onMsg);
      window.removeEventListener('focus', onFocus);
      stopPopupPolling();
    };
  }, [refreshAuth, refreshWallet, refreshSavedCoupons, showToast, stopPopupPolling]);

  const openAuthModal = useCallback((diagMessage = '') => {
    setAuthDiagError(diagMessage);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const startDiscordOAuth = useCallback(
    async (mode: 'bot' | 'login' = 'login', guildId = '') => {
      setBlockedPopupUrl('');
      setAuthDiagError('');
      setAuthConnecting(true);
      try {
        const returnTo = routeToPath(route, guildShopId);
        const qs = new URLSearchParams({ mode, returnTo });
        if (guildId) qs.set('guildId', guildId);
        const res = await fetch(`/api/auth/url?${qs.toString()}`, {
          credentials: 'include',
          cache: 'no-store'
        });
        const data = await res.json();
        if (!res.ok || !data?.url) {
          const errMsg = data?.error || 'เริ่มล็อกอิน Discord ไม่ได้';
          setAuthConnecting(false);
          setAuthDiagError(errMsg);
          setAuthModalOpen(true);
          return;
        }

        let targetOrigin = window.location.origin;
        if (typeof data.redirectUri === 'string' && data.redirectUri) {
          try {
            targetOrigin = new URL(data.redirectUri).origin;
          } catch {}
        }
        const isLocalDev =
          window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        if (targetOrigin !== window.location.origin && !isLocalDev) {
          setAuthConnecting(false);
          setAuthDiagError(
            `หน้านี้ (${window.location.origin}) ไม่ตรงกับโดเมนรับรองตัวตน (${targetOrigin}) เปิดล็อกอินจากเว็บหลักนะ คุกกี้ State จะได้ไม่หาย`
          );
          setAuthModalOpen(true);
          return;
        }

        const popup = window.open(
          data.url,
          'meovv_discord_oauth',
          'width=520,height=740,menubar=no,toolbar=no'
        );
        if (!popup || popup.closed) {
          awaitingNewTabAuthRef.current = true;
          setAuthConnecting(false);
          setBlockedPopupUrl(data.url);
          setAuthDiagError('เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กดปุ่มเปิดหน้าล็อกอินในแท็บใหม่ด้านล่างได้เลย');
          setAuthModalOpen(true);
          return;
        }

        popupRef.current = popup;
        stopPopupPolling();
        pollTimerRef.current = window.setInterval(async () => {
          if (!popup.closed) return;
          stopPopupPolling();
          popupRef.current = null;
          setAuthConnecting(false);
          // Re-check auth status in case Discord COOP severed window.opener
          const status = await refreshAuth();
          if (status?.authenticated && status.user) {
            setAuthModalOpen(false);
            setAuthDiagError('');
            setBlockedPopupUrl('');
            await Promise.all([refreshWallet(), refreshSavedCoupons()]);
            showToast(`เข้าสู่ระบบเป็น ${status.user.globalName || status.user.username} สำเร็จ`, 'success');
          }
        }, 500);
      } catch (err) {
        setAuthConnecting(false);
        const msg = err instanceof Error ? err.message : 'เชื่อมต่อระบบล็อกอินไม่สำเร็จ';
        setAuthDiagError(msg);
        setAuthModalOpen(true);
      }
    },
    [route, guildShopId, refreshAuth, refreshWallet, refreshSavedCoupons, showToast, stopPopupPolling]
  );

  const logoutDiscord = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      await clearAccountLocalState();
      await refreshAuth();
      await refreshWallet();
      await refreshSavedCoupons();
      showToast('ออกจากระบบ Discord แล้ว (ล้างข้อมูลในเครื่องและคลาวด์แล้ว)', 'info');
    } catch {
      showToast('ออกจากระบบไม่สำเร็จ', 'error');
    }
  }, [clearAccountLocalState, refreshAuth, refreshWallet, refreshSavedCoupons, showToast]);

  const addCustomToCart = useCallback(
    (item: Omit<CartItem, 'qty'>) => {
      const maxQty = typeof item.maxQty === 'number' && Number.isFinite(item.maxQty)
        ? Math.max(0, Math.floor(item.maxQty))
        : undefined;
      if (maxQty === 0) {
        showToast(`"${item.title}" ของหมดอยู่`, 'warn');
        return;
      }
      const existing = cart.find(i => i.productId === item.productId);
      if (existing) {
        const cap = maxQty ?? existing.maxQty;
        if (typeof cap === 'number' && existing.qty >= cap) {
          setCart(prev =>
            prev.map(i => (i.productId === item.productId ? { ...i, qty: cap, maxQty: cap } : i))
          );
          showToast(
            cap === 1 && isSingleUnitProduct(item.productId, item.category)
              ? `"${item.title}" อยู่ในตะกร้าแล้ว แพ็กนี้ซื้อได้ครั้งละ 1 ชิ้นต่อออเดอร์`
              : `"${item.title}" มีสต็อกสูงสุด ${cap} ชิ้น`,
            'warn'
          );
          return;
        }
        setCart(prev =>
          prev.map(i =>
            i.productId === item.productId
              ? { ...i, qty: typeof cap === 'number' ? Math.min(cap, i.qty + 1) : i.qty + 1, maxQty: cap }
              : i
          )
        );
        recordShopFunnel('add_cart', item.productId);
        showToast(`เพิ่ม "${item.title}" ลงตะกร้าแล้ว`, 'success');
        return;
      }
      setCart(prev => [...prev, { ...item, maxQty, qty: 1 }]);
      recordShopFunnel('add_cart', item.productId);
      showToast(`เพิ่ม "${item.title}" ลงตะกร้าแล้ว`, 'success');
    },
    [cart, showToast]
  );

  const addToCart = useCallback(
    (product: StockProduct) => {
      const activePrice = Number(product.effectivePrice ?? product.price ?? 0);
      const maxQty = maxQtyForProduct(product);
      addCustomToCart({
        productId: product.id,
        source: 'stock',
        title: product.title,
        category: product.category,
        price: activePrice,
        image: product.image,
        maxQty
      });
    },
    [addCustomToCart]
  );

  const updateCartQty = useCallback((productId: string, delta: number) => {
    const target = cart.find(i => i.productId === productId);
    if (!target) return;
    if (delta > 0 && typeof target.maxQty === 'number' && target.qty + delta > target.maxQty) {
      setCart(prev =>
        prev.map(item =>
          item.productId === productId ? { ...item, qty: target.maxQty as number } : item
        )
      );
      showToast(`"${target.title}" เหลือในสต็อกสูงสุด ${target.maxQty} ชิ้น`, 'warn');
      return;
    }
    setCart(prev =>
      prev
        .map(item => {
          if (item.productId !== productId) return item;
          const nextQty = item.qty + delta;
          if (delta > 0 && typeof item.maxQty === 'number' && nextQty > item.maxQty) {
            return { ...item, qty: item.maxQty };
          }
          return { ...item, qty: nextQty };
        })
        .filter(item => item.qty > 0)
    );
  }, [cart, showToast]);

  const removeFromCart = useCallback((productId: string) => {
    setCart(prev => prev.filter(item => item.productId !== productId));
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
  }, []);

  const toggleFavorite = useCallback((productId: string) => {
    setFavorites(prev =>
      prev.includes(productId) ? prev.filter(id => id !== productId) : [...prev, productId]
    );
  }, []);

  const addSavedCoupon = useCallback(
    (coupon: Omit<SavedCouponItem, 'createdAt'>) => {
      const cleanCode = String(coupon.code || '').trim().toUpperCase();
      if (!cleanCode) return;
      setSavedCoupons(prev => {
        const filtered = prev.filter(c => c.code !== cleanCode);
        return [
          { ...coupon, code: cleanCode, status: coupon.status || 'active', valid: coupon.valid ?? true, createdAt: new Date().toISOString() },
          ...filtered
        ].slice(0, 20);
      });
      if (auth?.authenticated) {
        fetch('/api/store/my-coupons', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            code: cleanCode,
            label: coupon.label,
            source: coupon.source,
            discountValue: coupon.discountValue || 0
          })
        })
          .then(r => r.json())
          .then(d => {
            if (d?.ok && Array.isArray(d.coupons)) setSavedCoupons(d.coupons);
          })
          .catch(() => {});
      }
    },
    [auth?.authenticated]
  );

  const removeSavedCoupon = useCallback(
    (code: string) => {
      const cleanCode = String(code || '').trim().toUpperCase();
      setSavedCoupons(prev => prev.filter(c => c.code !== cleanCode));
      if (auth?.authenticated && cleanCode) {
        fetch(`/api/store/my-coupons/${encodeURIComponent(cleanCode)}`, {
          method: 'DELETE',
          credentials: 'include'
        })
          .then(r => r.json())
          .then(d => {
            if (d?.ok && Array.isArray(d.coupons)) setSavedCoupons(d.coupons);
          })
          .catch(() => {});
      }
    },
    [auth?.authenticated]
  );

  const cleanupDeadSavedCoupons = useCallback(async (): Promise<number> => {
    const dead = savedCoupons.filter(c => c.valid === false || Boolean(c.status && c.status !== 'active'));
    if (!dead.length) return 0;
    setSavedCoupons(prev => prev.filter(c => c.valid !== false && (!c.status || c.status === 'active')));
    if (auth?.authenticated) {
      try {
        const res = await fetch('/api/store/my-coupons-cleanup', {
          method: 'DELETE',
          credentials: 'include'
        });
        const data = await res.json();
        if (data?.ok && Array.isArray(data.coupons)) {
          setSavedCoupons(data.coupons);
          return Number(data.removedCount || dead.length);
        }
      } catch {}
    }
    return dead.length;
  }, [auth?.authenticated, savedCoupons]);

  const requestCartCheckout = useCallback(
    (couponCode = '') => {
      if (!cart.length) return;
      setCartDrawerOpen(false);
      setPendingCartCheckout({ couponCode: couponCode.trim().toUpperCase(), items: [...cart] });
      if (route !== 'store') {
        navigate('store');
      }
    },
    [cart, navigate, route]
  );

  const clearPendingCartCheckout = useCallback(() => {
    setPendingCartCheckout(null);
  }, []);

  const requestSearchFocus = useCallback(() => {
    setPendingSearchFocus(true);
    if (route !== 'store') {
      navigate('store');
    }
  }, [navigate, route]);

  const consumeSearchFocus = useCallback(() => {
    setPendingSearchFocus(false);
  }, []);

  const value = useMemo(() => ({
    route,
    guildShopId,
    publicShopSlug,
    navigate,
    openGuildShop,
    auth,
    authLoading,
    authChecked,
    authConnecting,
    refreshAuth,
    refreshGuilds,
    authModalOpen,
    authDiagError,
    blockedPopupUrl,
    openAuthModal,
    closeAuthModal,
    startDiscordOAuth,
    logoutDiscord,
    selectedGuildId,
    setSelectedGuildId,
    cart,
    cartDrawerOpen,
    setCartDrawerOpen,
    pendingCartCheckout,
    requestCartCheckout,
    clearPendingCartCheckout,
    pendingSearchFocus,
    requestSearchFocus,
    consumeSearchFocus,
    arcadeOpen,
    setArcadeOpen,
    savedCoupons,
    refreshSavedCoupons,
    addSavedCoupon,
    removeSavedCoupon,
    cleanupDeadSavedCoupons,
    addToCart,
    addCustomToCart,
    updateCartQty,
    removeFromCart,
    clearCart,
    favorites,
    toggleFavorite,
    walletBalance,
    walletPhone,
    walletTransactions,
    refreshWallet,
    applyWalletBalance,
    toasts,
    showToast,
  }), [
    route,
    guildShopId,
    publicShopSlug,
    navigate,
    openGuildShop,
    auth,
    authLoading,
    authChecked,
    authConnecting,
    refreshAuth,
    refreshGuilds,
    authModalOpen,
    authDiagError,
    blockedPopupUrl,
    openAuthModal,
    closeAuthModal,
    startDiscordOAuth,
    logoutDiscord,
    selectedGuildId,
    setSelectedGuildId,
    cart,
    cartDrawerOpen,
    setCartDrawerOpen,
    pendingCartCheckout,
    requestCartCheckout,
    clearPendingCartCheckout,
    pendingSearchFocus,
    requestSearchFocus,
    consumeSearchFocus,
    arcadeOpen,
    setArcadeOpen,
    savedCoupons,
    refreshSavedCoupons,
    addSavedCoupon,
    removeSavedCoupon,
    cleanupDeadSavedCoupons,
    addToCart,
    addCustomToCart,
    updateCartQty,
    removeFromCart,
    clearCart,
    favorites,
    toggleFavorite,
    walletBalance,
    walletPhone,
    walletTransactions,
    refreshWallet,
    applyWalletBalance,
    toasts,
    showToast,
  ]);

  return (
    <AppContext.Provider value={value}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
