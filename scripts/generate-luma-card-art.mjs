// แสดงทะเบียนรูปการ์ดแจกฟรีที่ใช้อยู่ ไม่สร้างหรือวาดรูปเอง
import { LUMA_CARD_ASSETS } from '../lib/lumaCardArt.js';

for (const asset of LUMA_CARD_ASSETS) {
  console.log(`${asset.code}\t${asset.file}\t${asset.source}`);
}
