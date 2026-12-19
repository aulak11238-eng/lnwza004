import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function ToastViewport() {
  const { toasts } = useApp();
  if (!toasts.length) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-20 md:bottom-6 inset-x-4 md:left-auto md:right-6 z-50 flex flex-col items-center md:items-end gap-2 pointer-events-none"
    >
      {toasts.map(toast => {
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
            className={`glass-capsule ${toneCls} pointer-events-auto max-w-sm rounded-full px-4 py-2 text-xs font-semibold flex items-center gap-2`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span>{toast.message}</span>
          </div>
        );
      })}
    </div>
  );
}
