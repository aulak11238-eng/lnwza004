import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// รูปการ์ดหน้าเกมเคยเบลอค้างหลังเฉลย และรูปหัวหน้าโหลดช้าเพราะ lazy
// เทสต์นี้กันจุดเดิม: เฉลยแล้วต้องล้างเบลอ โหลดรูปก่อนเฉลย
// รูปทุกใบมีขนาดกันจอกระตุก รูปหัวหน้าไม่ lazy

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const page = readFileSync(path.join(ROOT, 'src/pages/CatActivityPage.tsx'), 'utf8');

test('การ์ดที่เฉลยแล้วล้างเบลอด้วยคลาสที่มีจริง และโหลดรูปก่อนเริ่มเฉลย', () => {
  assert.match(page, /i < revealed \? 'scale-100 blur-none brightness-100'/);
  assert.match(page, /preload\.decode\(\)/);
  // มีเพดานเวลารอรูป เน็ตช้าต้องไม่ค้างทั้งซอง
  assert.match(page, /setTimeout\(resolve, 1200\)/);
});

test('รูปการ์ดทุกใบมีขนาดและสัดส่วนกันจอกระตุก', () => {
  const imgs = page.match(/<FreeImage[\s\S]*?\/>/g) || [];
  assert.ok(imgs.length >= 6, `เจอรูป ${imgs.length} ใบ`);
  for (const img of imgs) {
    assert.match(img, /width=\{\d+\}/, img.slice(0, 80));
    assert.match(img, /height=\{\d+\}/, img.slice(0, 80));
  }
  assert.match(page, /aspect-\[5\/7\]/);
});

test('รูปหัวหน้าเกมโหลดก่อน ไม่ lazy รูปในคอลเลกชัน lazy ตามเดิม', () => {
  assert.match(page, /CARD_SHARE_URL[^>]*fetchPriority="high"/);
  assert.doesNotMatch(page, /cardImageUrl\('luma_prao'\)[^>]*loading="lazy"/);
  assert.match(page, /loading="lazy"/);
  // แตะหรือโฟกัสการ์ด โหลดรูปใหญ่ล่วงหน้าก่อนเปิดขยาย
  assert.match(page, /onMouseEnter=\{\(\) => \{ if \(owned && card\.image\)/);
  assert.match(page, /onFocus=\{\(\) => \{ if \(owned && card\.image\)/);
});
