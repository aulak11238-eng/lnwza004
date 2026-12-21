// รายชื่อแบบแบนเนอร์ที่ลูกค้าเลือกในสตูดิโอ
// ตัวรูปจริงมาจากทะเบียนรูปแจกฟรี lib/freeImages.js ไม่วาดสดเองอีก
import { BANNER_IMAGE_KEYS, freeImageUrl } from './freeImages.js';

export const BANNER_LIST = [
  { id: 'cosmos', name: 'กาแล็กซีกังหัน', hint: 'อวกาศลึกสีม่วง เหมาะแพ็กพรีเมียม' },
  { id: 'aurora', name: 'แสงเหนือ', hint: 'แสงเหนือจริงบนท้องฟ้ายามค่ำคืน' },
  { id: 'grid', name: 'ห้องเกมแสงนีออน', hint: 'เหมาะร้านค้าและจัดเซิร์ฟเวอร์' },
  { id: 'nebula', name: 'ดาวและเนบิวลา', hint: 'เหมาะอีเวนต์และเซิร์ฟเกม' },
  { id: 'paw', name: 'แมวแสงนีออน', hint: 'รูปประจำแผง meovv' },
  { id: 'glow', name: 'กาแล็กซีเรืองแสง', hint: 'เรียบ ให้ข้อความเด่น' }
];

export function hasBannerStyle(id) {
  return BANNER_LIST.some(item => item.id === id);
}

export function bannerImageUrl(id, width = 1200, height = 400) {
  return freeImageUrl(BANNER_IMAGE_KEYS[id] || 'nebula', width, height);
}
