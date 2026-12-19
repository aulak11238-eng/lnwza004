import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AppRoute, AuthStatus, CartItem, SavedCouponItem, StockProduct, ToastItem, WalletTransaction } from '../types';

interface AppContextValue {
  route: AppRoute;
  guildShopId: string;
  navigate: (next: AppRoute) => void;
  openGuildShop: (guildId: string) => void;
  auth: AuthStatus | null;
  authLoading: boolean;
  refreshAuth: () => Promise<void>;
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
  toasts: ToastItem[];
  showToast: (message: string, tone?: ToastItem['tone']) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function extractGuildShopId(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const match = clean.match(/^\/s\/(\d{15,22})$/);
  return match ? match[1] : '';
}

function pathToRoute(pathname: string, search: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (/^\/s\/\d{15,22}$/.test(clean)) return 'guildShop';
  if (clean === '/store') return 'store';
  if (clean === '/builder') return 'builder';
  if (clean === '/studio') return 'studio';
  if (clean === '/bot') return 'bot';
  if (clean === '/invite') return 'invite';
  if (clean === '/admin') return 'admin';
  const params = new URLSearchParams(search);
  const view = params.get('view');
  if (view === 'security') return 'bot';
  if (view === 'studio') return 'studio';
  if (view === 'builder') return 'builder';
  if (view === 'admin') return 'admin';
  return 'store';
}

function routeToPath(route: AppRoute, guildShopId = ''): string {
  switch (route) {
    case 'guildShop':
      return guildShopId ? `/s/${guildShopId}` : '/store';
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
    default:
      return '/store';
  }
}

export function formatPhoneDisplay(raw: string): string {
  const d = String(raw || '0969732390').replace(/[^0-9]/g, '');
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return d || '096-973-2390';
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<AppRoute>(() =>
    pathToRoute(window.location.pathname, window.location.search)
  );
  const [guildShopId, setGuildShopId] = useState<string>(() =>
    extractGuildShopId(window.location.pathname)
  );
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authDiagError, setAuthDiagError] = useState('');
  const [blockedPopupUrl, setBlockedPopupUrl] = useState('');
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
      return Array.isArray(raw) ? raw : [];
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
  const [walletPhone, setWalletPhone] = useState('0969732390');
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
    const targetPath = routeToPath(next, guildShopId);
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ route: next }, '', targetPath);
    }
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [guildShopId]);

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
      setRoute(pathToRoute(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const refreshWallet = useCallback(async () => {
    try {
      const res = await fetch('/api/store/wallet', { credentials: 'include' });
      const data = await res.json();
      if (data?.ok) {
        setWalletBalance(Number(data.balance || 0));
        if (data.walletPhone) setWalletPhone(String(data.walletPhone));
        setWalletTransactions(Array.isArray(data.transactions) ? data.transactions : []);
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/status', { credentials: 'include' });
      const data = (await res.json()) as AuthStatus;
      setAuth(data);
      const guilds = data.managedGuilds || [];
      setSelectedGuildId(prev => {
        if (prev && guilds.some(g => g.id === prev)) return prev;
        if (data.lastInstalledGuild?.id && guilds.some(g => g.id === data.lastInstalledGuild?.id)) {
          return data.lastInstalledGuild.id;
        }
        return guilds[0]?.id || '';
      });
    } catch {
      // ignore
    } finally {
      setAuthLoading(false);
    }
  }, []);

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
      if (!ev.data || typeof ev.data !== 'object') return;
      const msgType = ev.data.type;
      if (msgType === 'OAUTH_AUTH_SUCCESS' || (msgType === 'meovv-oauth-result' && ev.data.success)) {
        setAuthModalOpen(false);
        setAuthDiagError('');
        setBlockedPopupUrl('');
        refreshAuth();
        refreshWallet();
        refreshSavedCoupons();
        showToast('เข้าสู่ระบบ Discord สำเร็จ', 'success');
      } else if (msgType === 'OAUTH_AUTH_ERROR' || (msgType === 'meovv-oauth-result' && !ev.data.success)) {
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
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [refreshAuth, refreshWallet, refreshSavedCoupons, showToast]);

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
      try {
        const returnTo = routeToPath(route, guildShopId);
        const qs = new URLSearchParams({ mode, returnTo });
        if (guildId) qs.set('guildId', guildId);
        const res = await fetch(`/api/auth/url?${qs.toString()}`, { credentials: 'include' });
        const data = await res.json();
        if (!res.ok || !data?.url) {
          const errMsg = data?.error || 'ไม่สามารถเริ่มล็อกอิน Discord ได้';
          setAuthDiagError(errMsg);
          setAuthModalOpen(true);
          return;
        }
        const popup = window.open(data.url, 'meovv_discord_oauth', 'width=520,height=740,menubar=no,toolbar=no');
        if (!popup || popup.closed) {
          setBlockedPopupUrl(data.url);
          setAuthDiagError('เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กดปุ่มเปิดหน้าล็อกอินในแท็บใหม่ด้านล่างได้เลย');
          setAuthModalOpen(true);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'เชื่อมต่อระบบล็อกอินไม่สำเร็จ';
        setAuthDiagError(msg);
        setAuthModalOpen(true);
      }
    },
    [route, guildShopId]
  );

  const logoutDiscord = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      await refreshAuth();
      await refreshWallet();
      await refreshSavedCoupons();
      showToast('ออกจากระบบ Discord แล้ว', 'info');
    } catch {
      showToast('ออกจากระบบไม่สำเร็จ', 'error');
    }
  }, [refreshAuth, refreshWallet, refreshSavedCoupons, showToast]);

  const addCustomToCart = useCallback(
    (item: Omit<CartItem, 'qty'>) => {
      setCart(prev => {
        const existing = prev.find(i => i.productId === item.productId);
        if (existing) {
          return prev.map(i => (i.productId === item.productId ? { ...i, qty: i.qty + 1 } : i));
        }
        return [...prev, { ...item, qty: 1 }];
      });
      showToast(`เพิ่ม "${item.title}" ลงตะกร้าแล้ว`, 'success');
    },
    [showToast]
  );

  const addToCart = useCallback(
    (product: StockProduct) => {
      addCustomToCart({
        productId: product.id,
        source: 'stock',
        title: product.title,
        category: product.category,
        price: Number(product.price || 0),
        image: product.image
      });
    },
    [addCustomToCart]
  );

  const updateCartQty = useCallback((productId: string, delta: number) => {
    setCart(prev =>
      prev
        .map(item => (item.productId === productId ? { ...item, qty: item.qty + delta } : item))
        .filter(item => item.qty > 0)
    );
  }, []);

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

  return (
    <AppContext.Provider
      value={{
        route,
        guildShopId,
        navigate,
        openGuildShop,
        auth,
        authLoading,
        refreshAuth,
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
        toasts,
        showToast
      }}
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
