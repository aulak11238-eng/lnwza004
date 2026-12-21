// สร้างไฟล์รูปการ์ดลูมาดริฟต์จากโค้ดวาดต้นฉบับใน lib/lumaCardArt.js
// รันใหม่เมื่อแก้ตัวละคร ฉาก หรือกรอบ แล้วไฟล์ใน public/cards/luma จะตรงกับโค้ดเสมอ
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAIN_CARDS } from '../lib/catCards.js';
import { cardArtSvg, cardBackSvg, lumaShareSvg, lumaShopBannerSvg } from '../lib/lumaCardArt.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public/cards/luma');
fs.mkdirSync(outDir, { recursive: true });

for (const card of MAIN_CARDS) {
  fs.writeFileSync(path.join(outDir, `${card.id}.svg`), cardArtSvg(card));
}
fs.writeFileSync(path.join(outDir, 'back.svg'), cardBackSvg());
fs.writeFileSync(path.join(outDir, 'share.svg'), lumaShareSvg());
fs.writeFileSync(path.join(outDir, 'shop-banner.svg'), lumaShopBannerSvg());
console.log(`สร้างรูปการ์ดลูมาดริฟต์ ${MAIN_CARDS.length} ใบ + หลังการ์ด + ภาพแชร์ + แบนเนอร์ร้านแล้ว`);
