import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';

// public/assets/aistudio เป็นไฟล์ที่เจ้าของวางไว้เอง มีภาพหน้าจอปนอยู่
// Vite คัดลอก public/ ทั้งก้อนเข้า dist ถ้าไม่กันไว้ ไฟล์พวกนั้นจะเปิดสาธารณะไปด้วย
// รูปแบรนด์ที่ใช้จริงย้ายไป public/brand แล้ว โฟลเดอร์เดิมจึงตัดออกจากตัวปล่อยได้เลย
function keepPrivateFilesOutOfDist() {
  return {
    name: 'keep-private-files-out-of-dist',
    closeBundle() {
      for (const dir of ['assets/aistudio', 'uploads']) {
        fs.rmSync(path.resolve('dist', dir), { recursive: true, force: true });
      }
    }
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), keepPrivateFilesOutOfDist()],
  server: {
    hmr: false
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // React แยกก้อนคงที่ เบราว์เซอร์แคชไว้ข้ามรุ่นได้
        // โค้ดหน้าเว็บที่แก้บ่อยจึงโหลดใหม่เฉพาะก้อนเล็กของตัวเอง
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'vendor-react';
          return undefined;
        }
      }
    }
  }
});
