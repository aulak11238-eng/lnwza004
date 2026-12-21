import { useEffect, useState } from 'react';
import {
  ShoppingBag,
  LogIn,
  LogOut,
  Store,
  LayoutGrid,
  Sparkles,
  Sliders,
  Shield,
  Search,
  Bot,
  Menu,
  X,
  ChevronRight
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BRAND_AVATAR_URL } from '../utils/brand';
import type { AppRoute } from '../types';
import { formatBaht } from '../utils/money';
import { canSeeOwnerArea } from '../utils/adminAccess';

const DESKTOP_NAV: { id: AppRoute; label: string; icon: typeof Store; match?: AppRoute[] }[] = [
  { id: 'store', label: 'ร้านค้า', icon: Store },
  { id: 'ai', label: 'meovv AI', icon: Bot },
  { id: 'builder', label: 'จัดเซิร์ฟ', icon: LayoutGrid },
  { id: 'studio', label: 'แต่งการ์ด', icon: Sparkles },
  { id: 'bot', label: 'บอทเซิร์ฟเวอร์', icon: Sliders, match: ['bot', 'invite'] }
];

export function TopBar() {
  const {
    route,
    navigate,
    auth,
    authChecked,
    walletBalance,
    cart,
    cartDrawerOpen,
    setCartDrawerOpen,
    requestSearchFocus,
    openAuthModal,
    logoutDiscord
  } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // เปิดเมนูมือถือแล้วพื้นหลังต้องไม่เลื่อนตาม กด Esc ปิดได้
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  const cartCount = cart.reduce((sum, item) => sum + item.qty, 0);

  const jumpToSearch = () => {
    setMobileMenuOpen(false);
    setCartDrawerOpen(false);
    requestSearchFocus();
  };

  const goRoute = (target: AppRoute) => {
    setMobileMenuOpen(false);
    setCartDrawerOpen(false);
    navigate(target);
  };

  return (
    <>
      {/* Top Clean Header */}
      <header className="sticky top-0 z-40 px-3 sm:px-4 lg:px-6 py-2 bg-[#09090d]/90 backdrop-blur-xl border-b border-white/[0.08]">
        {/* Desktop 3-Zone Clean Header */}
        <div className="hidden lg:flex max-w-6xl mx-auto h-12 items-center justify-between gap-6">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => goRoute('store')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer hover:opacity-90 transition-opacity"
          >
            <img
              src={BRAND_AVATAR_URL}
              alt="meovv"
              className="w-7 h-7 rounded-full object-cover border border-white/15 shrink-0"
            />
            <span className="text-[17px] font-extrabold tracking-tight text-white">meovv</span>
          </button>

          {/* Zone 2: Clean Text Nav Links (no pill clutter, active underline) */}
          <nav aria-label="Primary" className="flex items-center gap-1 xl:gap-2 min-w-0">
            {DESKTOP_NAV.map(item => {
              const Icon = item.icon;
              const active = item.match ? item.match.includes(route) : route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-active={active}
                  aria-current={active ? 'page' : undefined}
                  aria-label={item.label}
                  title={item.label}
                  onClick={() => goRoute(item.id)}
                  className="nav-link-clean px-2.5 xl:px-3.5 h-9 text-[13.5px] font-semibold cursor-pointer rounded-lg hover:bg-white/[0.05]"
                >
                  <Icon className="w-4 h-4 xl:hidden shrink-0" />
                  <span className="hidden xl:inline">{item.label}</span>
                </button>
              );
            })}
            {canSeeOwnerArea(auth, false) && (
              <button
                type="button"
                data-active={route === 'admin'}
                aria-current={route === 'admin' ? 'page' : undefined}
                aria-label="แอดมินร้าน"
                title="แอดมินร้าน"
                onClick={() => goRoute('admin')}
                className="nav-link-clean px-2.5 xl:px-3.5 h-9 text-[13.5px] font-semibold cursor-pointer rounded-lg hover:bg-white/[0.05]"
              >
                <Shield className="w-4 h-4 xl:w-3.5 xl:h-3.5 shrink-0" />
                <span className="hidden xl:inline">แอดมิน</span>
              </button>
            )}
          </nav>

          {/* Zone 3: Quiet Search + Cart + Single Primary CTA */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={jumpToSearch}
              aria-label="ค้นหาสินค้า"
              title="ค้นหาสินค้า"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full text-zinc-300 hover:text-white hover:bg-white/[0.07] cursor-pointer transition-colors"
            >
              <Search className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              aria-label="เปิดตะกร้าสินค้า"
              title="ตะกร้าสินค้า"
              className="relative inline-flex items-center justify-center w-9 h-9 rounded-full text-zinc-300 hover:text-white hover:bg-white/[0.07] cursor-pointer transition-colors"
            >
              <ShoppingBag className="w-[18px] h-[18px]" />
              {cartCount > 0 && (
                <span className="absolute top-0.5 right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-pink-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {cartCount}
                </span>
              )}
            </button>

            <div className="w-px h-5 bg-white/10 mx-1" aria-hidden="true" />

            {auth?.authenticated && auth.user ? (
              <div className="flex items-center gap-2 pl-1 pr-1 h-9 rounded-full bg-white/[0.05] border border-white/10">
                <img
                  src={auth.user.avatarUrl || BRAND_AVATAR_URL}
                  alt={auth.user.username}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover shrink-0"
                />
                <div className="leading-tight pr-1">
                  <div className="hidden xl:block text-xs font-semibold text-white max-w-[96px] truncate">
                    {auth.user.globalName || auth.user.username}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-emerald-300 font-semibold">
                    ฿{formatBaht(walletBalance)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={logoutDiscord}
                  title="ออกจากระบบ"
                  aria-label="ออกจากระบบ Discord"
                  className="p-1.5 rounded-full text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : !authChecked ? (
              <span className="skeleton-block inline-block w-24 h-9 !rounded-full" aria-label="กำลังตรวจสอบการเข้าสู่ระบบ" />
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal()}
                className="btn-glow-white inline-flex items-center gap-1.5 px-4 h-9 rounded-full text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>เข้าสู่ระบบ</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Slim Header */}
        <div className="lg:hidden h-11 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => goRoute('store')}
            aria-label="meovv หน้าร้านค้า"
            className="flex items-center gap-2 pr-1 min-h-[40px] cursor-pointer shrink-0"
          >
            <img
              src={BRAND_AVATAR_URL}
              alt="meovv"
              className="w-7 h-7 rounded-full object-cover border border-white/15 shrink-0"
            />
            <span className="hidden min-[361px]:inline text-[15px] font-extrabold tracking-tight text-white whitespace-nowrap">meovv</span>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={jumpToSearch}
              aria-label="ค้นหาสินค้า"
              className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-200 hover:bg-white/10 cursor-pointer"
            >
              <Search className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setCartDrawerOpen(true);
              }}
              aria-label="เปิดตะกร้าสินค้า"
              className="relative w-9 h-9 rounded-full flex items-center justify-center text-zinc-200 hover:bg-white/10 cursor-pointer"
            >
              <ShoppingBag className="w-[18px] h-[18px]" />
              {cartCount > 0 && (
                <span className="absolute top-0.5 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-pink-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {cartCount}
                </span>
              )}
            </button>

            {auth?.authenticated && auth.user ? (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(v => !v)}
                aria-label={`บัญชีของฉัน กระเป๋าเงิน ฿${formatBaht(walletBalance)}`}
                className="flex items-center gap-1.5 pl-1 pr-2 h-9 rounded-full bg-white/[0.06] border border-white/10 cursor-pointer"
              >
                <img
                  src={auth.user.avatarUrl || BRAND_AVATAR_URL}
                  alt={auth.user.username}
                  referrerPolicy="no-referrer"
                  className="w-6 h-6 rounded-full object-cover shrink-0"
                />
                <span
                  title={`฿${formatBaht(walletBalance)}`}
                  className="text-xs font-mono tabular-nums font-semibold text-emerald-300 whitespace-nowrap max-w-[74px] truncate"
                >
                  ฿{formatBaht(walletBalance)}
                </span>
              </button>
            ) : !authChecked ? (
              <span className="skeleton-block inline-block w-[76px] h-9 !rounded-full" aria-label="กำลังตรวจสอบการเข้าสู่ระบบ" />
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal()}
                className="btn-glow-white h-8 px-3 rounded-full text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                เข้าสู่ระบบ
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen(v => !v)}
              aria-label={mobileMenuOpen ? 'ปิดเมนู' : 'เปิดเมนู'}
              aria-expanded={mobileMenuOpen}
              className="w-9 h-9 rounded-full flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* เมนูมือถือเต็มจอ: จอเตี้ยหรือแนวนอนก็เลื่อนดูได้ การ์ดบัญชีไม่ทับรายการเมนู */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-[60] bg-black/88 backdrop-blur-2xl overflow-y-auto overscroll-contain"
          role="dialog"
          aria-modal="true"
          aria-label="เมนูหลัก"
          onClick={e => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="min-h-full flex flex-col gap-3 p-3 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <div className="glass-capsule rounded-full h-[52px] px-1.5 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 pl-1 min-w-0">
                <img
                  src={BRAND_AVATAR_URL}
                  alt="meovv"
                  className="w-8 h-8 rounded-full object-cover border border-white/25 shrink-0"
                />
                <span className="text-sm font-extrabold text-white whitespace-nowrap">meovv</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="ปิดเมนู"
                className="w-10 h-10 rounded-full bg-white/12 border border-white/20 flex items-center justify-center text-white cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav aria-label="เมนูมือถือ" className="glass-panel-elevated rounded-[26px] p-2 space-y-1 shrink-0">
              {[
                { id: 'store' as AppRoute, label: 'หน้าร้านค้า', icon: Store },
                { id: 'ai' as AppRoute, label: 'meovv AI — แชท สร้างรูป ค้นคว้า', icon: Bot },
                { id: 'builder' as AppRoute, label: 'จัดโครงห้องเซิร์ฟเวอร์', icon: LayoutGrid },
                { id: 'studio' as AppRoute, label: 'สร้างการ์ดและแบนเนอร์', icon: Sparkles },
                { id: 'bot' as AppRoute, label: 'ตั้งค่าบอทและคำสั่ง', icon: Sliders }
              ].map(item => {
                const Icon = item.icon;
                const active = route === item.id || (item.id === 'bot' && route === 'invite');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => goRoute(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full min-h-[52px] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl text-[15px] font-semibold transition-colors cursor-pointer ${
                      active ? 'bg-white text-zinc-950 font-bold' : 'text-zinc-200 hover:bg-white/[0.08]'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="w-5 h-5 shrink-0" />
                      <span className="min-w-0 break-words leading-snug text-left">{item.label}</span>
                    </span>
                    <ChevronRight className={`w-4 h-4 shrink-0 ${active ? 'text-zinc-700' : 'text-zinc-500'}`} />
                  </button>
                );
              })}

              <button
                type="button"
                onClick={jumpToSearch}
                className="w-full min-h-[52px] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl text-[15px] font-semibold text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Search className="w-5 h-5 shrink-0" />
                  <span className="break-words leading-snug text-left">ค้นหาสินค้า</span>
                </span>
                <ChevronRight className="w-4 h-4 shrink-0 text-zinc-500" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setCartDrawerOpen(true);
                }}
                className="w-full min-h-[52px] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl text-[15px] font-semibold text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <ShoppingBag className="w-5 h-5 shrink-0" />
                  <span className="break-words leading-snug text-left">ตะกร้าสินค้า</span>
                </span>
                <span className="text-xs font-mono font-bold text-zinc-400 whitespace-nowrap shrink-0">{cartCount} รายการ</span>
              </button>

              {canSeeOwnerArea(auth, false) && (
                <button
                  type="button"
                  onClick={() => goRoute('admin')}
                  className={`w-full min-h-[52px] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl text-[15px] font-semibold transition-colors cursor-pointer ${
                    route === 'admin' ? 'bg-white text-zinc-950 font-bold' : 'text-zinc-200 hover:bg-white/[0.08]'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Shield className="w-5 h-5 shrink-0" />
                    <span className="break-words leading-snug text-left">หลังบ้านร้าน</span>
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0 text-zinc-500" />
                </button>
              )}
            </nav>

            <div className="glass-panel-elevated rounded-[26px] p-3.5 space-y-3 mt-auto shrink-0">
            <button
              type="button"
              onClick={() => {
                if (auth?.authenticated) {
                  goRoute('store');
                } else {
                  setMobileMenuOpen(false);
                  openAuthModal();
                }
              }}
              className="w-full min-h-[60px] flex items-center justify-between gap-3 p-3 rounded-2xl bg-white/[0.05] border border-white/10 text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={auth?.user?.avatarUrl || BRAND_AVATAR_URL}
                  alt="บัญชีผู้ใช้"
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-cover border border-white/20 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white break-words leading-snug">
                    {auth?.authenticated && auth.user ? auth.user.globalName || auth.user.username : 'ยังไม่ได้เข้าสู่ระบบ'}
                  </div>
                  <div className="text-xs tabular-nums text-zinc-400 break-words leading-snug mt-0.5">
                    {auth?.authenticated
                      ? `กระเป๋าเงิน · ฿${formatBaht(walletBalance)}`
                      : 'เข้าสู่ระบบเพื่อดูออเดอร์และกระเป๋าเงินของคุณ'}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
            </button>

            {auth?.authenticated ? (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => goRoute('store')}
                    className="btn-glow-white min-h-[48px] py-2.5 px-3 rounded-full text-[13px] font-extrabold cursor-pointer"
                  >
                    หน้าร้านค้า
                  </button>
                  <button
                    type="button"
                    onClick={() => goRoute('bot')}
                    className="btn-glass min-h-[48px] py-2.5 px-3 rounded-full text-[13px] font-semibold cursor-pointer"
                  >
                    จัดการบอทเซิร์ฟ
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    logoutDiscord();
                  }}
                  className="btn-glass w-full min-h-[48px] py-2.5 rounded-full text-[13px] font-semibold text-zinc-300 cursor-pointer"
                >
                  ออกจากระบบ
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openAuthModal();
                }}
                className="w-full min-h-[52px] py-3 px-3 rounded-full bg-[#5865F2] hover:bg-[#4752c4] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>เข้าสู่ระบบด้วย Discord</span>
              </button>
            )}
            </div>
          </div>
        </div>
      )}

      {/* แถบเมนูล่างมือถือ 5 ช่องพอดี ตัวที่เลือกอยู่ชัดที่สุด (ตะกร้าอยู่ที่แถบบนแล้ว) */}
      <nav
        aria-label="เมนูล่างมือถือ"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40"
      >
        <div className="glass-dock">
          <button
            type="button"
            data-active={!cartDrawerOpen && route === 'store'}
            onClick={() => goRoute('store')}
            aria-current={route === 'store' ? 'page' : undefined}
            aria-label="ร้านค้า"
            className="dock-pill"
          >
            <Store className="w-5 h-5 shrink-0" strokeWidth={route === 'store' ? 2.4 : 1.9} />
            <span className="dock-label">ร้านค้า</span>
          </button>

          <button
            type="button"
            data-active={!cartDrawerOpen && route === 'ai'}
            onClick={() => goRoute('ai')}
            aria-current={route === 'ai' ? 'page' : undefined}
            aria-label="meovv AI"
            className="dock-pill"
          >
            <Bot className="w-5 h-5 shrink-0" strokeWidth={route === 'ai' ? 2.4 : 1.9} />
            <span className="dock-label">AI</span>
          </button>

          <button
            type="button"
            data-active={!cartDrawerOpen && route === 'builder'}
            onClick={() => goRoute('builder')}
            aria-current={route === 'builder' ? 'page' : undefined}
            aria-label="จัดเซิร์ฟ"
            className="dock-pill"
          >
            <LayoutGrid className="w-5 h-5 shrink-0" strokeWidth={route === 'builder' ? 2.4 : 1.9} />
            <span className="dock-label">จัดเซิร์ฟ</span>
          </button>

          <button
            type="button"
            data-active={!cartDrawerOpen && route === 'studio'}
            onClick={() => goRoute('studio')}
            aria-current={route === 'studio' ? 'page' : undefined}
            aria-label="การ์ดและแบนเนอร์"
            className="dock-pill"
          >
            <Sparkles className="w-5 h-5 shrink-0" strokeWidth={route === 'studio' ? 2.4 : 1.9} />
            <span className="dock-label">การ์ด</span>
          </button>

          <button
            type="button"
            data-active={!cartDrawerOpen && (route === 'bot' || route === 'invite' || route === 'admin')}
            onClick={() => goRoute('bot')}
            aria-current={route === 'bot' || route === 'invite' || route === 'admin' ? 'page' : undefined}
            aria-label="ตั้งค่าบอท"
            className="dock-pill"
          >
            <Sliders className="w-5 h-5 shrink-0" strokeWidth={route === 'bot' || route === 'invite' || route === 'admin' ? 2.4 : 1.9} />
            <span className="dock-label">บอท</span>
          </button>
        </div>
      </nav>
    </>
  );
}
