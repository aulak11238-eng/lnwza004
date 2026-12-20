import React from 'react';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): State {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'เกิดข้อผิดพลาดที่ไม่คาดคิด'
    };
  }

  componentDidCatch(error: unknown) {
    console.error('[ErrorBoundary]', error);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleGoHome = () => {
    window.location.href = '/';
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#0c0a0f] text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-pink-500/25 bg-[#15121a]/95 p-6 shadow-2xl text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-pink-500/15 text-pink-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold text-white">หน้าเว็บสะดุดชั่วคราว</h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              ขออภัย เกิดข้อผิดพลาดระหว่างแสดงผลหน้านี้ ข้อมูลบัญชีและออเดอร์ของคุณยังปลอดภัยอยู่
            </p>
            {this.state.message && (
              <p className="mt-2 rounded-lg bg-black/40 border border-white/5 px-3 py-2 text-xs text-zinc-400 break-words font-mono">
                {this.state.message.slice(0, 180)}
              </p>
            )}
          </div>
          <div className="flex items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-2 rounded-xl bg-pink-600 hover:bg-pink-500 px-4 py-2 text-sm font-medium text-white transition"
            >
              <RotateCcw className="h-4 w-4" />
              โหลดใหม่
            </button>
            <button
              type="button"
              onClick={this.handleGoHome}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 px-4 py-2 text-sm font-medium text-zinc-200 transition"
            >
              <Home className="h-4 w-4" />
              กลับหน้าแรก
            </button>
          </div>
        </div>
      </div>
    );
  }
}
