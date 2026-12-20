import { useEffect, useState } from 'react';
import { AlertTriangle, Eye, EyeOff, RotateCcw, X } from 'lucide-react';

/**
 * ชิ้นส่วน UI ร่วมของหน้าแอดมิน (รอบสาม ส่วน A)
 * - AdminConfirmModal: หน้าต่างยืนยันแทน window.confirm รองรับพิมพ์คำยืนยัน
 * - AdminUndoToast: แถบแจ้งเตือนพร้อมปุ่ม "เลิกทำ"
 * - MaskedValue: ปิดบังค่า (คีย์สต็อก/เบอร์รับเงิน) เห็นหัว-ท้ายนิดเดียว แสดงชั่วคราวได้
 * - AdminEmptyState / AdminPagination: สถานะว่างและแบ่งหน้าแบบเดียวกันทั้งหน้า
 */

export interface AdminConfirmRequest {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'default';
  /** ถ้าระบุ ผู้ใช้ต้องพิมพ์คำนี้ให้ตรงก่อนจึงกดยืนยันได้ (งานเสี่ยงสูง เช่น กู้คืนฐานข้อมูล) */
  requireText?: string;
  requireTextHint?: string;
  onConfirm: () => void | Promise<void>;
}

export function AdminConfirmModal({
  request,
  onClose
}: {
  request: AdminConfirmRequest | null;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTyped('');
    setBusy(false);
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [request, busy, onClose]);

  if (!request) return null;

  const needText = Boolean(request.requireText);
  const textOk = !needText || typed.trim() === request.requireText;
  const tone = request.tone || 'danger';

  const handleConfirm = async () => {
    if (!textOk || busy) return;
    setBusy(true);
    try {
      await request.onConfirm();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={request.title}
      onClick={e => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="glass-panel-elevated w-full max-w-md rounded-3xl p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-sm sm:text-base font-extrabold text-white flex items-start gap-2 min-w-0">
            <AlertTriangle
              className={`w-5 h-5 shrink-0 mt-0.5 ${tone === 'danger' ? 'text-rose-300' : 'text-amber-300'}`}
            />
            <span className="break-words">{request.title}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="ปิดหน้าต่างยืนยัน"
            className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {request.description && (
          <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed break-words">{request.description}</p>
        )}

        {needText && (
          <div className="space-y-1.5">
            <label className="block text-xs text-zinc-300">
              {request.requireTextHint || 'พิมพ์คำยืนยันต่อไปนี้ให้ตรงเพื่อดำเนินการต่อ:'}{' '}
              <strong className="text-white font-mono">{request.requireText}</strong>
            </label>
            <input
              type="text"
              value={typed}
              onChange={e => setTyped(e.target.value)}
              placeholder={request.requireText}
              autoComplete="off"
              className="glass-input w-full rounded-full px-4 py-2.5 text-sm font-mono"
            />
            {typed && !textOk && <p className="text-[11px] text-rose-300">คำที่พิมพ์ยังไม่ตรง กรุณาตรวจอีกครั้ง</p>}
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="btn-glass px-5 py-2.5 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {request.cancelLabel || 'ยกเลิก'}
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={busy || !textOk}
            className={`flex-1 py-2.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              tone === 'danger'
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : tone === 'warning'
                  ? 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
                  : 'btn-glow-white'
            }`}
          >
            {busy ? 'กำลังดำเนินการ...' : request.confirmLabel || 'ยืนยัน'}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface AdminUndoToastState {
  id: number;
  message: string;
  /** ป้ายปุ่มเลิกทำ เช่น "เลิกทำ" / "สร้างกลับ" / "เปิดบอทอีกครั้ง" */
  undoLabel?: string;
  onUndo: () => void | Promise<void>;
}

export function AdminUndoToast({
  toast,
  onDismiss
}: {
  toast: AdminUndoToastState | null;
  onDismiss: () => void;
}) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBusy(false);
    if (!toast) return;
    const t = window.setTimeout(onDismiss, 12000);
    return () => window.clearTimeout(t);
  }, [toast, onDismiss]);

  if (!toast) return null;

  return (
    <div
      className="fixed left-3 right-3 sm:left-auto sm:right-5 bottom-24 md:bottom-6 z-[65] sm:max-w-sm rounded-2xl border border-white/15 bg-zinc-950/95 backdrop-blur px-4 py-3 shadow-2xl flex items-center gap-3"
      role="status"
    >
      <p className="flex-1 min-w-0 text-xs text-zinc-100 break-words">{toast.message}</p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (busy) return;
          setBusy(true);
          try {
            await toast.onUndo();
            onDismiss();
          } finally {
            setBusy(false);
          }
        }}
        className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white text-zinc-950 text-xs font-extrabold cursor-pointer disabled:opacity-50"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span>{busy ? 'กำลังเลิกทำ...' : toast.undoLabel || 'เลิกทำ'}</span>
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="ปิดการแจ้งเตือน"
        className="shrink-0 text-zinc-400 hover:text-white p-1 cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

/** ปิดบังค่า เหลือหัว 2 ตัว ท้าย 2 ตัว เช่น AB••••••YZ */
export function maskSecretValue(value: string): string {
  const v = String(value || '');
  if (!v) return '—';
  if (v.length <= 6) return '••••••';
  return `${v.slice(0, 2)}${'•'.repeat(Math.min(8, v.length - 4))}${v.slice(-2)}`;
}

/** ปิดบังเบอร์โทร เหลือหัว 2 หลัก ท้าย 2 หลัก เช่น 09••••••90 */
export function maskPhoneValue(value: string): string {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '—';
  if (digits.length <= 4) return '••••';
  return `${digits.slice(0, 2)}${'•'.repeat(digits.length - 4)}${digits.slice(-2)}`;
}

export function MaskedValue({
  value,
  kind = 'secret',
  label
}: {
  value: string;
  kind?: 'secret' | 'phone';
  label?: string;
}) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!shown) return;
    const t = window.setTimeout(() => setShown(false), 8000);
    return () => window.clearTimeout(t);
  }, [shown]);

  if (!value) return <span className="text-zinc-500">—</span>;

  return (
    <span className="inline-flex items-center gap-1.5 min-w-0">
      <span className="font-mono break-all">{shown ? value : kind === 'phone' ? maskPhoneValue(value) : maskSecretValue(value)}</span>
      <button
        type="button"
        onClick={() => setShown(v => !v)}
        aria-label={shown ? `ซ่อน${label || 'ค่า'}` : `แสดง${label || 'ค่า'}ชั่วคราว`}
        title={shown ? 'ซ่อน' : 'แสดงชั่วคราว (ซ่อนอัตโนมัติใน 8 วินาที)'}
        className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-[10px] font-semibold text-zinc-200 hover:bg-white/[0.12] cursor-pointer"
      >
        {shown ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
        <span>{shown ? 'ซ่อน' : 'แสดง'}</span>
      </button>
    </span>
  );
}

export function AdminEmptyState({ title, description }: { title: string; description?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.02] px-4 py-5 text-center space-y-1">
      <p className="text-xs font-semibold text-zinc-300">{title}</p>
      {description && <p className="text-[11px] text-zinc-500 leading-relaxed">{description}</p>}
    </div>
  );
}

export function AdminPagination({
  page,
  totalPages,
  total,
  onPage
}: {
  page: number;
  totalPages: number;
  total: number;
  onPage: (page: number) => void;
}) {
  if (total <= 0) return null;
  const safePage = Math.min(Math.max(1, page), Math.max(1, totalPages));
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
      <span className="text-[11px] text-zinc-400 tabular-nums">
        ทั้งหมด {total.toLocaleString('th-TH')} รายการ · หน้า {safePage}/{Math.max(1, totalPages)}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPage(safePage - 1)}
          className="btn-glass px-3.5 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          ก่อนหน้า
        </button>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPage(safePage + 1)}
          className="btn-glass px-3.5 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          ถัดไป
        </button>
      </div>
    </div>
  );
}
