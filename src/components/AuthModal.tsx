import { X, AlertTriangle, ExternalLink, LogIn, Bot, Loader2 } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const BRAND_AVATAR_URL =
  '/assets/aistudio/file_0000000099088207b821860c9266403f_2d4f2ad5.png';
export const BRAND_COVER_GIF_URL =
  '/assets/aistudio/d136e6b3a8e7bcd_file_00000000ef908207b2428467213abc1f_speed_0.75_9d967264.gif';

export function AuthModal() {
  const {
    auth,
    authConnecting,
    authModalOpen,
    authDiagError,
    blockedPopupUrl,
    closeAuthModal,
    startDiscordOAuth
  } = useApp();

  if (!authModalOpen) return null;

  const friendlyError = authDiagError
    ? authDiagError
        .replace(/invalid_client[:\s]*/gi, '')
        .replace(/Settings\s*→\s*Secrets/gi, 'การตั้งค่าระบบ')
        .trim()
    : '';

  const isLocalDev =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
  const targetOrigin =
    auth?.appOrigin ||
    (() => {
      try {
        return auth?.redirectUri ? new URL(auth.redirectUri).origin : '';
      } catch {
        return '';
      }
    })();
  const showOriginMismatch =
    !isLocalDev &&
    Boolean(targetOrigin) &&
    typeof window !== 'undefined' &&
    targetOrigin !== window.location.origin;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md"
      onClick={e => {
        if (e.target === e.currentTarget) closeAuthModal();
      }}
    >
      <div className="glass-panel-elevated w-full max-w-md rounded-3xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src={BRAND_AVATAR_URL}
              alt="meovv"
              className="w-10 h-10 rounded-full object-cover border border-white/15 shrink-0"
            />
            <div>
              <h2 className="text-lg font-extrabold text-white">เข้าสู่ระบบ Discord</h2>
              <p className="text-xs text-zinc-400">บัญชีเดียวใช้ได้ทั้งร้านค้าและจัดการบอท</p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label="ปิดหน้าต่าง"
            className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
          เชื่อมต่อบัญชี Discord เพื่อซิงค์ประวัติคำสั่งซื้อ กระเป๋าเงิน และเลือกเซิร์ฟเวอร์สำหรับตั้งค่าบอทได้ทันที
        </p>

        {showOriginMismatch && (
          <div className="rounded-2xl border border-amber-400/35 bg-amber-500/12 p-3.5 text-xs text-amber-100 leading-relaxed space-y-2.5">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-300 mt-0.5" />
              <span>
                หน้านี้เปิดอยู่คนละโดเมนกับระบบรับรองตัวตน Discord หากเข้าสู่ระบบตรงนี้อาจขึ้น State ไม่ถูกต้อง
              </span>
            </div>
            <a
              href={targetOrigin}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2 px-3 rounded-full bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/35 text-amber-50 font-bold flex items-center justify-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>เปิดหน้าเว็บหลักเพื่อเข้าสู่ระบบ</span>
            </a>
          </div>
        )}

        {friendlyError && (
          <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3.5 text-xs text-amber-100 leading-relaxed flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-300 mt-0.5" />
            <span>{friendlyError}</span>
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={authConnecting}
            onClick={() => startDiscordOAuth('login')}
            className="w-full py-3 px-4 rounded-full bg-[#5865F2] hover:bg-[#4752c4] disabled:opacity-60 disabled:cursor-wait text-white text-sm font-bold flex items-center justify-center gap-2 transition-transform active:scale-95 cursor-pointer shadow-[0_0_24px_rgba(88,101,242,0.35)]"
          >
            {authConnecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
            <span>{authConnecting ? 'กำลังเปิดหน้าต่าง Discord...' : 'เข้าสู่ระบบด้วย Discord'}</span>
          </button>

          <button
            type="button"
            disabled={authConnecting}
            onClick={() => startDiscordOAuth('bot')}
            className="btn-glass w-full py-2.5 px-4 rounded-full text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <Bot className="w-4 h-4" />
            <span>เข้าสู่ระบบ + เชิญบอทเข้าเซิร์ฟ</span>
          </button>

          {blockedPopupUrl && (
            <a
              href={blockedPopupUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2.5 px-4 rounded-full border border-amber-300/35 bg-amber-500/12 text-amber-100 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-amber-500/20"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>เปิดหน้าล็อกอิน Discord ในแท็บใหม่</span>
            </a>
          )}

          {auth?.directInviteUrl && (
            <a
              href={auth.directInviteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2.5 px-4 rounded-full border border-white/10 text-zinc-300 hover:text-white hover:bg-white/[0.06] text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <span>เชิญบอทเข้าเซิร์ฟเวอร์โดยตรง</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
