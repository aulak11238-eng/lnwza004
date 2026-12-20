import { useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { TopBar } from './components/TopBar';
import { AuthModal } from './components/AuthModal';
import { CartDrawer } from './components/CartDrawer';
import { ToastViewport } from './components/ToastViewport';
import { PolicyModal, type PolicyTab } from './components/PolicyModal';
import { StorePage } from './pages/StorePage';
import { ServerBuilderPage } from './pages/ServerBuilderPage';
import { CardStudioPage } from './pages/CardStudioPage';
import { BotAdminPage } from './pages/BotAdminPage';
import { GuildShopPage } from './pages/GuildShopPage';

function Shell() {
  const { route, navigate } = useApp();
  const [policyOpen, setPolicyOpen] = useState(false);
  const [policyTab, setPolicyTab] = useState<PolicyTab>('terms');

  const openPolicy = (tab: PolicyTab) => {
    setPolicyTab(tab);
    setPolicyOpen(true);
  };

  return (
    <div className="relative min-h-screen flex flex-col">
      <div className="glass-backdrop" aria-hidden="true" />
      <TopBar />

      <main className="flex-1">
        {route === 'store' && <StorePage />}
        {route === 'builder' && <ServerBuilderPage />}
        {route === 'studio' && <CardStudioPage />}
        {route === 'bot' && <BotAdminPage initialTab="guild" />}
        {route === 'invite' && <BotAdminPage initialTab="invite" />}
        {route === 'admin' && <BotAdminPage initialTab="owner" />}
        {route === 'guildShop' && <GuildShopPage />}
      </main>

      <footer className="max-w-6xl w-full mx-auto px-4 pb-28 md:pb-8 pt-4">
        <div className="border-t border-white/10 pt-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-zinc-400">
          <span>meovv · ระบบจัดการเซิร์ฟเวอร์และร้านค้า Discord</span>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <button type="button" onClick={() => navigate('store')} className="hover:text-white cursor-pointer">
              ร้านค้า
            </button>
            <button type="button" onClick={() => navigate('builder')} className="hover:text-white cursor-pointer">
              จัดเซิร์ฟ
            </button>
            <button type="button" onClick={() => navigate('studio')} className="hover:text-white cursor-pointer">
              แต่งการ์ด
            </button>
            <button type="button" onClick={() => navigate('bot')} className="hover:text-white cursor-pointer">
              บอทเซิร์ฟเวอร์
            </button>
            <span className="text-white/15">|</span>
            <button type="button" onClick={() => openPolicy('terms')} className="hover:text-pink-300 cursor-pointer">
              เงื่อนไข
            </button>
            <button type="button" onClick={() => openPolicy('refund')} className="hover:text-pink-300 cursor-pointer">
              คืนเงิน/เคลม
            </button>
            <button type="button" onClick={() => openPolicy('privacy')} className="hover:text-pink-300 cursor-pointer">
              ความเป็นส่วนตัว
            </button>
          </div>
        </div>
      </footer>

      <CartDrawer />
      <AuthModal />
      <PolicyModal open={policyOpen} initialTab={policyTab} onClose={() => setPolicyOpen(false)} />
      <ToastViewport />
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}

export default App;
