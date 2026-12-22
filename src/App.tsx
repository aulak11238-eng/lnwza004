import { Suspense, lazy, useEffect, useState, type ComponentType, type LazyExoticComponent } from 'react';
import { BRAND_AVATAR_URL } from './utils/brand';
import { AppProvider, useApp } from './context/AppContext';
import { LangProvider, useLang } from './context/LangContext';
import { TopBar } from './components/TopBar';
import { ToastViewport } from './components/ToastViewport';
import type { PolicyTab } from './components/PolicyModal';
import { isChunkLoadError, reloadOnceForStaleChunk } from './components/ErrorBoundary';
// ทุกหน้าและโมดัลโหลดแยก chunk ตอนเปิดใช้จริง
// เข้าลิงก์ AI/แอดมินตรง ๆ จะไม่ต้องโหลดโค้ดหน้าร้าน และกลับกัน
// โหลด chunk พลาดครั้งแรกมีสองสาเหตุหลัก: เน็ตสะดุดชั่วคราว กับเว็บเพิ่ง
// เผยแพร่รุ่นใหม่แล้ว chunk ชื่อเก่าหายไป อย่างแรกให้ลองโหลดซ้ำสั้น ๆ
// อย่างหลังต้องโหลดหน้าใหม่หนึ่งครั้งเพื่อรับไฟล์รุ่นล่าสุด ไม่งั้นหน้า
// อย่าง /status จะพังครั้งแรกทุกครั้งหลังอัปเดตเว็บ
function lazyWithRetry<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>
): LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await load();
    } catch (firstError) {
      await new Promise(resolve => setTimeout(resolve, 350));
      try {
        return await load();
      } catch (secondError) {
        if (isChunkLoadError(secondError) || isChunkLoadError(firstError)) {
          // สั่งโหลดหน้าใหม่แล้ว รอหน้าใหม่มาแทน ไม่โยนจอพังให้ผู้ใช้เห็นก่อน
          if (reloadOnceForStaleChunk()) {
            return new Promise<{ default: T }>(() => {});
          }
        }
        throw secondError;
      }
    }
  });
}

const StorePage = lazyWithRetry(() => import('./pages/StorePage').then(m => ({ default: m.StorePage })));
const AuthModal = lazyWithRetry(() => import('./components/AuthModal').then(m => ({ default: m.AuthModal })));
const CartDrawer = lazyWithRetry(() => import('./components/CartDrawer').then(m => ({ default: m.CartDrawer })));
const PolicyModal = lazyWithRetry(() => import('./components/PolicyModal').then(m => ({ default: m.PolicyModal })));
const CommandPalette = lazyWithRetry(() => import('./components/CommandPalette').then(m => ({ default: m.CommandPalette })));
const ServerBuilderPage = lazyWithRetry(() => import('./pages/ServerBuilderPage').then(m => ({ default: m.ServerBuilderPage })));
const CardStudioPage = lazyWithRetry(() => import('./pages/CardStudioPage').then(m => ({ default: m.CardStudioPage })));
const BotAdminPage = lazyWithRetry(() => import('./pages/BotAdminPage').then(m => ({ default: m.BotAdminPage })));
const GuildShopPage = lazyWithRetry(() => import('./pages/GuildShopPage').then(m => ({ default: m.GuildShopPage })));
const AiPage = lazyWithRetry(() => import('./pages/AiPage').then(m => ({ default: m.AiPage })));
const PublicShopPage = lazyWithRetry(() => import('./pages/PublicShopPage').then(m => ({ default: m.PublicShopPage })));
const StatusPage = lazyWithRetry(() => import('./pages/StatusPage').then(m => ({ default: m.StatusPage })));
const CatActivityPage = lazyWithRetry(() => import('./pages/CatActivityPage').then(m => ({ default: m.CatActivityPage })));

function PageLoading() {
  return (
    <div className="max-w-6xl mx-auto px-4 py-8 sm:py-10" role="status" aria-label="กำลังโหลดหน้า">
      <div className="flex items-center gap-3">
        <img src={BRAND_AVATAR_URL} alt="" width={40} height={40} className="h-10 w-10 rounded-2xl animate-pulse" />
        <div className="min-w-0">
          <p className="text-sm font-extrabold text-white">meovvverse</p>
          <p className="text-xs text-zinc-400">กำลังเปิดหน้านี้ให้…</p>
        </div>
      </div>
      <div className="mt-4 h-1.5 w-44 max-w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
        <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-emerald-300 via-sky-400 to-pink-400 animate-pulse" />
      </div>
    </div>
  );
}

// ชื่อแท็บแยกตามหน้า เปิดหลายแท็บจะได้รู้ว่าแท็บไหนคืออะไร
// เดิมทุกหน้าใช้ชื่อเดียวกันหมด
const PAGE_TITLES: Record<string, [string, string]> = {
  store: ['ร้านค้า | meovv', 'Store | meovv'],
  ai: ['AI ผู้ช่วย | meovv', 'AI Assistant | meovv'],
  builder: ['สร้างเซิร์ฟเวอร์ Discord | meovv', 'Server Builder | meovv'],
  studio: ['สตูดิโอการ์ดประกาศ | meovv', 'Card Studio | meovv'],
  bot: ['ตั้งค่าบอท | meovv', 'Bot Settings | meovv'],
  invite: ['เชิญบอทเข้าเซิร์ฟเวอร์ | meovv', 'Invite the Bot | meovv'],
  admin: ['หลังร้าน | meovv', 'Admin | meovv'],
  guildShop: ['ร้านประจำเซิร์ฟเวอร์ | meovv', 'Server Shop | meovv'],
  publicShop: ['หน้าร้าน | meovv', 'Shop | meovv'],
  status: ['สถานะระบบ | meovv', 'System Status | meovv'],
  activity: ['เกมการ์ดลูมาดริฟต์ | meovv', 'Cat Cards | meovv']
};

function Shell() {
  const { route, publicShopSlug, navigate, authModalOpen, cartDrawerOpen } = useApp();
  const { lang, toggleLang, t } = useLang();
  const [policyOpen, setPolicyOpen] = useState(false);
  const [policyTab, setPolicyTab] = useState<PolicyTab>('terms');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMode, setPaletteMode] = useState<'nav' | 'timeline' | 'xp'>('nav');
  // โมดัลโหลดครั้งแรกตอนกดเปิด หลังจากนั้นคงไว้ในหน้า
  // ปิดแล้วเปิดใหม่คูปองในตะกร้าและฟอร์มเดิมจึงไม่หาย
  const [everOpened, setEverOpened] = useState({ auth: false, cart: false, policy: false, palette: false });
  useEffect(() => {
    setEverOpened(prev => {
      const next = {
        auth: prev.auth || authModalOpen,
        cart: prev.cart || cartDrawerOpen,
        policy: prev.policy || policyOpen,
        palette: prev.palette || paletteOpen
      };
      return next.auth === prev.auth && next.cart === prev.cart && next.policy === prev.policy && next.palette === prev.palette
        ? prev
        : next;
    });
  }, [authModalOpen, cartDrawerOpen, policyOpen, paletteOpen]);

  const openPolicy = (tab: PolicyTab) => {
    setPolicyTab(tab);
    setPolicyOpen(true);
  };

  const openPalette = (mode: 'nav' | 'timeline' | 'xp' = 'nav') => {
    setPaletteMode(mode);
    setPaletteOpen(true);
  };

  useEffect(() => {
    const title = PAGE_TITLES[route];
    if (title) document.title = lang === 'th' ? title[0] : title[1];
  }, [route, lang]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteMode('nav');
        setPaletteOpen(prev => !prev);
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="relative min-h-screen flex flex-col">
      <div className="glass-backdrop" aria-hidden="true" />
      {/* คนใช้คีย์บอร์ดกด Tab ครั้งแรก ข้ามเมนูไปเนื้อหาได้เลย */}
      <a href="#main" className="skip-link">
        {t('ข้ามไปเนื้อหา', 'Skip to content')}
      </a>
      <TopBar />

      <main key={route} id="main" className="page-rise flex-1 min-w-0 pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-0">
        <Suspense fallback={<PageLoading />}>
          {route === 'store' && <StorePage />}
          {route === 'builder' && <ServerBuilderPage />}
          {route === 'studio' && <CardStudioPage />}
          {route === 'bot' && <BotAdminPage initialTab="guild" />}
          {route === 'invite' && <BotAdminPage initialTab="invite" />}
          {route === 'admin' && <BotAdminPage initialTab="owner" />}
          {route === 'guildShop' && <GuildShopPage />}
          {route === 'ai' && <AiPage />}
          {route === 'publicShop' && <PublicShopPage slug={publicShopSlug} />}
          {route === 'status' && <StatusPage />}
          {route === 'activity' && <CatActivityPage />}
        </Suspense>
      </main>

      <footer className="max-w-6xl w-full mx-auto px-3 sm:px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-10 pt-8">
        <div className="relative border-t border-white/10 pt-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-zinc-300">
          <span aria-hidden="true" className="absolute -top-px left-0 h-px w-40 bg-gradient-to-r from-emerald-300 via-sky-400 to-pink-400" />
          <span className="text-zinc-300 font-semibold">{t('meovvverse · เมืองลอยฟ้าเก็บแสงดาว', 'meovvverse · Luma Drift')}</span>
          <div className="flex items-center justify-center gap-x-1 gap-y-1 flex-wrap">
            <button type="button" onClick={() => openPalette('timeline')} className="inline-flex min-h-[40px] items-center px-2.5 hover:text-white transition-colors cursor-pointer">
              {t('เช็กออเดอร์', 'Orders')}
            </button>
            <button type="button" onClick={() => openPalette('xp')} className="inline-flex min-h-[40px] items-center px-2.5 hover:text-white transition-colors cursor-pointer">
              {t('แลก XP', 'XP')}
            </button>
            <button type="button" onClick={() => navigate('status')} className="inline-flex min-h-[40px] items-center px-2.5 hover:text-white transition-colors cursor-pointer">
              {t('สถานะระบบ', 'Status')}
            </button>
            <button type="button" onClick={() => navigate('activity')} className="inline-flex min-h-[40px] items-center px-2.5 hover:text-white transition-colors cursor-pointer">
              {t('เกมการ์ด', 'Cat Cards')}
            </button>
            <button type="button" onClick={() => openPalette('nav')} className="hidden sm:inline-flex min-h-[40px] items-center px-2.5 hover:text-white transition-colors cursor-pointer font-mono text-xs text-zinc-400">
              Ctrl+K
            </button>
            <button type="button" onClick={() => openPolicy('terms')} className="inline-flex min-h-[40px] items-center px-2.5 hover:text-white transition-colors cursor-pointer">
              {t('เงื่อนไข', 'Terms')}
            </button>
            <button type="button" onClick={() => openPolicy('refund')} className="hidden sm:inline-flex min-h-[40px] items-center px-2.5 hover:text-white transition-colors cursor-pointer">
              {t('คืนเงิน', 'Refund')}
            </button>
            <button type="button" onClick={() => openPolicy('privacy')} className="hidden sm:inline-flex min-h-[40px] items-center px-2.5 hover:text-white transition-colors cursor-pointer">
              {t('ความเป็นส่วนตัว', 'Privacy')}
            </button>
            <button
              type="button"
              onClick={toggleLang}
              aria-label={lang === 'th' ? 'Switch to English' : 'เปลี่ยนเป็นภาษาไทย'}
              className="inline-flex min-h-[40px] items-center rounded-full border border-white/15 px-3.5 py-1 text-xs font-semibold text-zinc-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer"
            >
              {lang === 'th' ? 'EN' : 'TH'}
            </button>
          </div>
        </div>
      </footer>

      <Suspense fallback={null}>
        {everOpened.cart && <CartDrawer />}
        {everOpened.auth && <AuthModal />}
        {everOpened.policy && (
          <PolicyModal open={policyOpen} initialTab={policyTab} onClose={() => setPolicyOpen(false)} />
        )}
        {everOpened.palette && (
          <CommandPalette open={paletteOpen} initialMode={paletteMode} onClose={() => setPaletteOpen(false)} onOpenPolicy={openPolicy} />
        )}
      </Suspense>
      <ToastViewport />
    </div>
  );
}

export function App() {
  return (
    <LangProvider>
      <AppProvider>
        <Shell />
      </AppProvider>
    </LangProvider>
  );
}

export default App;
