// รูปเคลื่อนไหวและแบนเนอร์สำเร็จรูปจากแหล่งแจกฟรีที่ตรวจสิทธิ์แล้ว
// อิโมจิเคลื่อนไหวเป็นงาน Google Noto Animated Emoji สัญญาอนุญาต CC BY 4.0
// แบนเนอร์ภาพนิ่งมาจากทะเบียนกลาง lib/freeImages.js ไม่สร้างรูปเอง
import { animatedEmojiUrl, ANIMATED_EMOJI_CREDIT } from './animatedEmoji.js';
import { freeImageUrl } from './freeImages.js';

export const GIF_PRESETS = Object.freeze([
  { id: 'meovv-cat', filename: 'meovv-cat.gif', label: 'แมวเคลื่อนไหว', hint: ANIMATED_EMOJI_CREDIT, url: animatedEmojiUrl('cat') },
  { id: 'meovv-cat-heart', filename: 'meovv-cat-heart.gif', label: 'แมวตาใจเคลื่อนไหว', hint: ANIMATED_EMOJI_CREDIT, url: animatedEmojiUrl('cat_heart') },
  { id: 'meovv-aurora', filename: 'meovv-aurora.jpg', label: 'แสงเหนือจริง', hint: 'ภาพแจกฟรีจาก Pexels ดูเครดิตในทะเบียนรูป', url: freeImageUrl('auroraNight', 1200, 400) },
  { id: 'meovv-galaxy', filename: 'meovv-galaxy.jpg', label: 'แมวหน้ากาแล็กซี', hint: 'ภาพแจกฟรีจาก Pexels ดูเครดิตในทะเบียนรูป', url: freeImageUrl('catGalaxy', 1200, 400) },
  { id: 'meovv-shop', filename: 'meovv-shop.jpg', label: 'ป้ายแมวกวักนีออน', hint: 'ภาพแจกฟรีจาก Pexels ดูเครดิตในทะเบียนรูป', url: freeImageUrl('catSign', 1200, 400) }
]);

export function hasGifPreset(id) {
  return GIF_PRESETS.some(item => item.id === id || item.filename === id);
}

export function gifPresetUrl(id) {
  return GIF_PRESETS.find(item => item.id === id || item.filename === id)?.url || '';
}
