import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function ToastViewport() {
  const { toasts } = useApp();
  if (!toasts.length) return null;

  // มือถือให้แจ้งเตือนอยู่ด้านบนใต้แถบเมนู เพราะด้านล่างมีแถบเมนูล่าง
  // กับปุ่มชำระเงินในตะกร้า/หน้าต่างจ่ายเงินอยู่ กดพลาดหรือบังปุ่มไม่ได้
  // จอใหญ่ให้อยู่มุมล่างซ้าย ตะกร้าและปุ่มชำระเงินอยู่ฝั่งขวา
  // ตัวแจ้งเตือนกดไม่ได้เลย (pointer-events-none) ข้อความยาวก็ห่อบรรทัดในกรอบ
  return (
    <div
      aria-live="polite"
      className="fixed top-[calc(4.75rem+env(safe-area-inset-top))] inset-x-3 z-[80] flex flex-col items-center gap-2 pointer-events-none md:top-auto md:bottom-6 md:left-6 md:right-auto md:inset-x-auto md:items-start"
    >
      {toasts.slice(-3).map(toast => {
        const Icon =
          toast.tone === 'success'
            ? CheckCircle2
            : toast.tone === 'warn' || toast.tone === 'error'
              ? AlertCircle
              : Info;
        const toneCls =
          toast.tone === 'success'
            ? 'border-emerald-400/40 text-emerald-100'
            : toast.tone === 'error'
              ? 'border-rose-400/45 text-rose-100'
              : toast.tone === 'warn'
                ? 'border-amber-400/45 text-amber-100'
                : 'border-white/20 text-zinc-100';

        return (
          <div
            key={toast.id}
            role="status"
            className={`glass-capsule toast-in ${toneCls} pointer-events-none w-full max-w-sm rounded-3xl px-4 py-2.5 text-[13px] leading-snug font-semibold flex items-start gap-2`}
          >
            <Icon className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="min-w-0 break-words">{toast.message}</span>
          </div>
        );
      })}
    </div>
  );
}
