import React from 'react';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
  chunkError: boolean;
}

// หลังเผยแพร่รุ่นใหม่ ไฟล์ chunk ชื่อเก่าหายไปจากเซิร์ฟเวอร์
// หน้าเดิมที่เปิดค้างหรือแคชไว้จะโหลดหน้าแยกไม่สำเร็จด้วยข้อความพวกนี้
// ทางแก้คือโหลดหน้าใหม่หนึ่งครั้งเพื่อรับไฟล์รุ่นล่าสุด ไม่ใช่ให้ผู้ใช้เจอจอพัง
export function isChunkLoadError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error || '');
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|chunkloaderror|loading chunk \d+ failed|failed to load module script/i.test(text);
}

const CHUNK_RELOAD_KEY = 'meovv-chunk-reload-at';

// โหลดใหม่เฉพาะเมื่อยังไม่เคยโหลดเพราะเรื่องนี้ในช่วงสั้น ๆ กันวนโหลดไม่จบ
// คืน true เมื่อสั่งโหลดใหม่ไปแล้ว
export function reloadOnceForStaleChunk(now: number = Date.now()): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
    if (last && now - last < 60_000) return false;
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    // เก็บค่าไม่ได้ก็ยังโหลดใหม่ครั้งนี้ได้ ตัวกันวนจะทำงานเท่าที่ทำได้
  }
  window.location.reload();
  return true;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '', chunkError: false };

  static getDerivedStateFromError(error: unknown): State {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'เกิดข้อผิดพลาดที่ไม่คาดคิด',
      chunkError: isChunkLoadError(error)
    };
  }

  componentDidCatch(error: unknown) {
    console.error('[ErrorBoundary]', error);
    // chunk เก่าหลังอัปเดตเว็บ: โหลดรุ่นใหม่ให้เองครั้งเดียว ผู้ใช้ไม่ต้องกดอะไร
    if (isChunkLoadError(error)) reloadOnceForStaleChunk();
  }

  handleReload = () => {
    try {
      window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
    } catch {
      // ไม่เป็นไร โหลดใหม่ต่อได้เลย
    }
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
            <h1 className="text-lg font-semibold text-white">
              {this.state.chunkError ? 'เว็บเพิ่งอัปเดตรุ่นใหม่' : 'หน้าเว็บสะดุดชั่วคราว'}
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              {this.state.chunkError
                ? 'ไฟล์หน้าเว็บรุ่นเดิมใช้ไม่ได้แล้ว กำลังโหลดรุ่นล่าสุดให้ ถ้ายังไม่ไปไหน กดโหลดใหม่อีกครั้งได้เลย ข้อมูลบัญชีและออเดอร์ของคุณยังปลอดภัยอยู่'
                : 'ขออภัย เกิดข้อผิดพลาดระหว่างแสดงผลหน้านี้ ข้อมูลบัญชีและออเดอร์ของคุณยังปลอดภัยอยู่'}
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
