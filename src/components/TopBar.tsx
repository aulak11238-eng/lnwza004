import { useState } from 'react';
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
      {/* Top Translucent Glass Header */}
      <header className="sticky top-0 z-40 px-3 lg:px-4 pt-2 lg:pt-3 pb-2 pointer-events-none bg-gradient-to-b from-black/80 via-black/45 to-transparent">
        {/* Desktop 3-Zone Detached Floating Header */}
        <div className="hidden lg:flex max-w-6xl mx-auto h-12 items-center justify-between gap-3 xl:gap-6">
          {/* Zone 1: Brand Glass Pill with White Kitten Avatar */}
          <button
            type="button"
            onClick={() => goRoute('store')}
            className="pointer-events-auto glass-capsule flex items-center gap-2.5 pl-2 pr-4 h-11 rounded-full text-left whitespace-nowrap shrink-0 cursor-pointer transition-transform active:scale-105"
          >
            <img
              src={BRAND_AVATAR_URL}
              alt="meovv"
              className="w-7 h-7 rounded-full object-cover border border-white/25 shrink-0"
            />
            <span className="text-base font-extrabold tracking-tight text-white">meovv</span>
          </button>

          {/* Zone 2: Detached Floating Glass Nav Pills */}
          <nav aria-label="Primary" className="pointer-events-auto flex items-center min-w-0">
            <div className="tactile-group topbar-nav gap-1.5 xl:gap-2">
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
                    className={`tactile-btn px-3 xl:px-4 h-10 text-xs font-bold ${item.id === 'ai' && !active ? '!border-pink-400/60 !text-pink-200 shadow-[0_0_18px_rgba(225,45,132,0.35)]' : ''}`}
                  >
                    <Icon className={`w-4 h-4 xl:w-3.5 xl:h-3.5 ${item.id === 'ai' && !active ? 'text-pink-300' : ''}`} />
                    <span className="hidden xl:inline">{item.label}</span>
                    {item.id === 'ai' && !active && (
                      <span className="hidden xl:inline rounded-full bg-pink-500 px-1.5 py-px text-[9px] font-extrabold leading-none text-white">ใหม่</span>
                    )}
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
                  className="tactile-btn px-3 xl:px-3.5 h-10 text-xs font-bold"
                >
                  <Shield className="w-4 h-4 xl:w-3.5 xl:h-3.5" />
                  <span className="hidden xl:inline">แอดมินร้าน</span>
                </button>
              )}
            </div>
          </nav>

          {/* Zone 3: Quick Search + Cart + Account Wallet Pill */}
          <div className="pointer-events-auto flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={jumpToSearch}
              aria-label="ค้นหาสินค้า"
              className="glass-capsule inline-flex items-center justify-center w-10 h-10 rounded-full text-zinc-200 hover:text-white hover:bg-white/15 cursor-pointer transition-transform active:scale-105"
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              aria-label="เปิดตะกร้าสินค้า"
              className="glass-capsule relative inline-flex items-center justify-center w-10 h-10 rounded-full text-zinc-200 hover:text-white hover:bg-white/15 cursor-pointer transition-transform active:scale-105"
            >
              <ShoppingBag className="w-4 h-4" />
              {cartCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-zinc-950 text-[10px] font-extrabold flex items-center justify-center tabular-nums shadow">
                  {cartCount}
                </span>
              )}
            </button>

            {auth?.authenticated && auth.user ? (
              <div className="glass-capsule flex items-center gap-2 pl-1.5 pr-1.5 h-10 rounded-full">
                <img
                  src={auth.user.avatarUrl || BRAND_AVATAR_URL}
                  alt={auth.user.username}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover border border-white/20 shrink-0"
                />
                <div className="leading-tight pr-1">
                  <div className="hidden xl:block text-[11px] font-bold text-white max-w-[90px] truncate">
                    {auth.user.globalName || auth.user.username}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-emerald-300 font-semibold">
                    ฿{formatBaht(walletBalance)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={logoutDiscord}
                  title="ออกจากระบบ"
                  aria-label="ออกจากระบบ Discord"
                  className="p-1.5 rounded-full text-zinc-300 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : !authChecked ? (
              <span className="skeleton-block inline-block w-24 h-10 !rounded-full" aria-label="กำลังตรวจสอบการเข้าสู่ระบบ" />
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal()}
                className="btn-glow-white inline-flex items-center gap-1.5 px-4 h-10 rounded-full text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>เข้าสู่ระบบ</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Floating Frosted Glass Header Pill (inspired by sleek reference header) */}
        <div className="lg:hidden pointer-events-auto glass-capsule rounded-full h-12 px-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => goRoute('store')}
            className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-full cursor-pointer min-w-0"
          >
            <img
              src={BRAND_AVATAR_URL}
              alt="meovv"
              className="w-8 h-8 rounded-full object-cover border border-white/25 shrink-0"
            />
            <span className="text-sm font-extrabold tracking-tight text-white truncate">meovv</span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={jumpToSearch}
              aria-label="ค้นหาสินค้า"
              className="w-8 h-8 rounded-full bg-white/[0.06] border border-white/12 flex items-center justify-center text-zinc-200 cursor-pointer active:scale-105"
            >
              <Search className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setCartDrawerOpen(true);
              }}
              aria-label="เปิดตะกร้าสินค้า"
              className="relative w-8 h-8 rounded-full bg-white/[0.06] border border-white/12 flex items-center justify-center text-zinc-200 cursor-pointer active:scale-105"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              {cartCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-white text-zinc-950 text-[9px] font-extrabold flex items-center justify-center tabular-nums">
                  {cartCount}
                </span>
              )}
            </button>

            {auth?.authenticated && auth.user ? (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(v => !v)}
                className="flex items-center gap-1.5 pl-1 pr-2.5 h-8 rounded-full bg-white/[0.07] border border-white/14 cursor-pointer"
              >
                <img
                  src={auth.user.avatarUrl || BRAND_AVATAR_URL}
                  alt={auth.user.username}
                  referrerPolicy="no-referrer"
                  className="w-6 h-6 rounded-full object-cover shrink-0"
                />
                <span className="text-[10px] font-mono tabular-nums font-bold text-emerald-300">
                  ฿{formatBaht(walletBalance)}
                </span>
              </button>
            ) : !authChecked ? (
              <span className="skeleton-block inline-block w-16 h-8 !rounded-full" aria-label="กำลังตรวจสอบการเข้าสู่ระบบ" />
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal()}
                className="btn-glow-white h-8 px-3 rounded-full text-[11px] font-extrabold cursor-pointer whitespace-nowrap"
              >
                เข้าสู่ระบบ
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen(v => !v)}
              aria-label={mobileMenuOpen ? 'ปิดเมนู' : 'เปิดเมนู'}
              aria-expanded={mobileMenuOpen}
              className="w-8 h-8 rounded-full bg-white/[0.08] border border-white/16 flex items-center justify-center text-white cursor-pointer active:scale-105"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Translucent Frosted Overlay Menu Drawer */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/88 backdrop-blur-2xl flex flex-col justify-between p-4 pt-3 pb-6"
          onClick={e => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="space-y-3">
            {/* Mirror top bar inside menu */}
            <div className="glass-capsule rounded-full h-12 px-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 pl-1">
                <img
                  src={BRAND_AVATAR_URL}
                  alt="meovv"
                  className="w-8 h-8 rounded-full object-cover border border-white/25"
                />
                <span className="text-sm font-extrabold text-white">meovv</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="ปิดเมนู"
                className="w-8 h-8 rounded-full bg-white/12 border border-white/20 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Translucent Navigation Links Card */}
            <div className="glass-panel-elevated rounded-[26px] p-3 space-y-1">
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
                    className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl text-sm font-semibold transition-colors cursor-pointer ${
                      active ? 'bg-white text-zinc-950 font-bold' : 'text-zinc-200 hover:bg-white/[0.08]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    <ChevronRight className={`w-4 h-4 ${active ? 'text-zinc-700' : 'text-zinc-500'}`} />
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setCartDrawerOpen(true);
                }}
                className="w-full flex items-center justify-between px-4 py-3 rounded-2xl text-sm font-semibold text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <ShoppingBag className="w-4 h-4" />
                  <span>ตะกร้าสินค้า</span>
                </span>
                <span className="text-xs font-mono font-bold text-zinc-400">{cartCount} รายการ</span>
              </button>

              {canSeeOwnerArea(auth, false) && (
                <button
                  type="button"
                  onClick={() => goRoute('admin')}
                  className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl text-sm font-semibold transition-colors cursor-pointer ${
                    route === 'admin' ? 'bg-white text-zinc-950 font-bold' : 'text-zinc-200 hover:bg-white/[0.08]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Shield className="w-4 h-4" />
                    <span>หลังบ้านร้าน</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-zinc-500" />
                </button>
              )}
            </div>
          </div>

          {/* Bottom Frosted Account Card */}
          <div className="glass-panel-elevated rounded-[26px] p-4 space-y-3">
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
              className="w-full flex items-center justify-between gap-3 p-2.5 rounded-2xl bg-white/[0.05] border border-white/10 text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={auth?.user?.avatarUrl || BRAND_AVATAR_URL}
                  alt="บัญชีผู้ใช้"
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-cover border border-white/20 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">
                    {auth?.authenticated && auth.user ? auth.user.globalName || auth.user.username : 'ยังไม่ได้เข้าสู่ระบบ'}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-zinc-400">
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
                    className="btn-glow-white py-2.5 px-3 rounded-full text-xs font-extrabold cursor-pointer"
                  >
                    หน้าร้านค้า
                  </button>
                  <button
                    type="button"
                    onClick={() => goRoute('bot')}
                    className="btn-glass py-2.5 px-3 rounded-full text-xs font-semibold cursor-pointer"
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
                  className="btn-glass w-full py-2.5 rounded-full text-xs font-semibold text-zinc-300 cursor-pointer"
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
                className="w-full py-3 rounded-full bg-[#5865F2] hover:bg-[#4752c4] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>เข้าสู่ระบบด้วย Discord</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Mobile Bottom Translucent Floating Dock (expanding white stadium pill with label on active tab) */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-[calc(0.625rem+env(safe-area-inset-bottom))] inset-x-0 z-40 flex justify-center px-3 pointer-events-none"
      >
        <div className="glass-dock pointer-events-auto">
          <button
            type="button"
            data-active={!cartDrawerOpen && route === 'store'}
            onClick={() => goRoute('store')}
            aria-label="ร้านค้า"
            className="dock-pill"
          >
            <Store className="w-4 h-4 shrink-0" strokeWidth={2.2} />
            {!cartDrawerOpen && route === 'store' && <span className="text-[11px] font-extrabold">ร้านค้า</span>}
          </button>

          <button
            type="button"
            data-active={!cartDrawerOpen && route === 'ai'}
            onClick={() => goRoute('ai')}
            aria-label="meovv AI"
            className={`dock-pill ${route !== 'ai' ? '!border-pink-400/50 text-pink-200' : ''}`}
          >
            <Bot className="w-4 h-4 shrink-0" strokeWidth={2.2} />
            {!cartDrawerOpen && route === 'ai' && <span className="text-[11px] font-extrabold">AI</span>}
          </button>

          <button
            type="button"
            data-active={!cartDrawerOpen && route === 'builder'}
            onClick={() => goRoute('builder')}
            aria-label="จัดเซิร์ฟ"
            className="dock-pill"
          >
            <LayoutGrid className="w-4 h-4 shrink-0" strokeWidth={2.2} />
            {!cartDrawerOpen && route === 'builder' && <span className="text-[11px] font-extrabold">จัดเซิร์ฟ</span>}
          </button>

          <button
            type="button"
            data-active={!cartDrawerOpen && route === 'studio'}
            onClick={() => goRoute('studio')}
            aria-label="การ์ดและแบนเนอร์"
            className="dock-pill"
          >
            <Sparkles className="w-4 h-4 shrink-0" strokeWidth={2.2} />
            {!cartDrawerOpen && route === 'studio' && <span className="text-[11px] font-extrabold">การ์ด</span>}
          </button>

          <button
            type="button"
            data-active={cartDrawerOpen}
            onClick={() => setCartDrawerOpen(true)}
            aria-label="เปิดตะกร้าสินค้า"
            className="dock-pill"
          >
            <ShoppingBag className="w-4 h-4 shrink-0" strokeWidth={2.2} />
            {cartDrawerOpen && <span className="text-[11px] font-extrabold">ตะกร้า</span>}
            {cartCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-extrabold flex items-center justify-center tabular-nums">
                {cartCount}
              </span>
            )}
          </button>

          <button
            type="button"
            data-active={!cartDrawerOpen && (route === 'bot' || route === 'invite' || route === 'admin')}
            onClick={() => goRoute('bot')}
            aria-label="ตั้งค่าบอท"
            className="dock-pill"
          >
            <Sliders className="w-4 h-4 shrink-0" strokeWidth={2.2} />
            {!cartDrawerOpen && (route === 'bot' || route === 'invite' || route === 'admin') && (
              <span className="text-[11px] font-extrabold">บอท</span>
            )}
          </button>
        </div>
      </nav>
    </>
  );
}
