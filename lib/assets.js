// รายการรูปสำเร็จรูปให้เลือกใช้ในร้านและสตูดิโอ
// ทุกใบเป็นลิงก์ภายนอกแจกฟรีที่ตรวจสิทธิ์แล้ว ไม่พึ่งไฟล์วาดเองในเครื่อง
import { GIF_PRESETS, gifPresetUrl } from './gifs.js';
import { BRAND_COVER_URL } from './freeImages.js';

export function listGifAssets() {
  return [
    {
      id: 'meovv-cover-free',
      name: 'meovv-cover-free.jpg',
      label: 'แมวหน้ากาแล็กซี',
      hint: 'ภาพปกแจกฟรีจาก Pexels ดูเครดิตในทะเบียนรูป',
      url: BRAND_COVER_URL,
      rawPath: BRAND_COVER_URL,
      sizeKb: 0
    },
    ...GIF_PRESETS.map(preset => ({
      id: preset.id,
      name: preset.filename,
      label: preset.label,
      hint: preset.hint,
      url: preset.url,
      rawPath: preset.url,
      sizeKb: 0
    }))
  ];
}

// เส้นทางไฟล์รุ่นเก่า /meovv-cat.gif และชื่อใกล้เคียง พาไปรูปแจกฟรีใบเดิม
// คืนลิงก์ภายนอกให้ชั้นเซิร์ฟเวอร์ส่งต่อ ไม่คืนไฟล์ในเครื่องอีก
export function resolveSafeGif(_rootDir, filename) {
  const name = String(filename || '').toLowerCase();
  if (!/\.(gif|jpe?g|png|webp)$/i.test(name)) return null;
  return gifPresetUrl(name) || null;
}
