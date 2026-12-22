import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// หน้า bot ต้องบอกสถานะจริงเมื่อบอทล้ม: เดิมหน้าเชิญบอทโชว์ป้ายเขียว
// "พร้อมเชิญเข้าเซิร์ฟเวอร์" เป็นค่าเริ่มต้น บอทออฟไลน์หรือเช็กสถานะ
// ไม่ได้ก็ยังเขียวเหมือนปกติ และหลังบ้านค้างสถานะเก่าเมื่อเช็กซ้ำพัง

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

test('หน้าเชิญบอท: ยังไม่รู้สถานะบอกกำลังเช็ก ไม่โชว์เขียวล่วงหน้า', () => {
  const invite = read('src/pages/InvitePage.tsx');
  assert.doesNotMatch(invite, /พร้อมเชิญเข้าเซิร์ฟเวอร์/);
  assert.match(invite, /useState<'checking' \| 'online' \| 'offline' \| 'unknown'>\('checking'\)/);
  assert.match(invite, /กำลังเช็กสถานะบอท…/);
  // เขียวเฉพาะตอนเซิร์ฟเวอร์บอกว่าออนไลน์จริง
  assert.match(invite, /botState === 'online'\s*\n?\s*\? 'text-emerald-300'/);
});

test('หน้าเชิญบอท: บอทล้มหรือเช็กไม่ได้ บอกตรงพร้อมเหตุผลจากเซิร์ฟเวอร์', () => {
  const invite = read('src/pages/InvitePage.tsx');
  assert.match(invite, /live\?\.online === true \|\| d\.status === 'online'/);
  assert.match(invite, /setBotState\('offline'\)/);
  assert.match(invite, /live\?\.labelTh \|\| 'บอทยังไม่ออนไลน์ตอนนี้'/);
  assert.match(invite, /live\?\.messageTh/);
  assert.match(invite, /setBotState\('unknown'\)/);
  assert.match(invite, /เช็กสถานะบอทไม่ได้ตอนนี้/);
  // เปิดค้างไว้แล้วบอทล้มต้องเห็นเอง ไม่ต้องโหลดหน้าใหม่
  assert.match(invite, /setInterval\(\(\) => \{\s*\n?\s*if \(document\.visibilityState === 'visible'\) load\(\);/);
});

test('หลังบ้านเจ้าของร้าน: เช็กสถานะบอทไม่ได้ ล้างสถานะเก่า ไม่โชว์ออนไลน์ค้าง', () => {
  const page = read('src/pages/BotAdminPage.tsx');
  assert.match(page, /labelTh: 'เช็กสถานะไม่ได้'/);
  assert.match(page, /อย่าเพิ่งเชื่อว่าบอทปกติ/);
  assert.match(page, /สถานะล่าสุดอาจไม่ตรงแล้ว/);
  // ไอคอนเครื่องหมายถูกเฉพาะตอนออนไลน์จริง
  assert.match(page, /botStatus\?\.online \? \(\s*\n?\s*<CheckCircle2/);
  // ป้ายเซิร์ฟบอกแค่มีบอทเป็นสมาชิก ไม่เคลมว่าพร้อมใช้งานตอนบอทอาจล้มอยู่
  assert.match(page, /guild\.botPresent \? ' · มีบอทในเซิร์ฟแล้ว'/);
  assert.doesNotMatch(page, /บอทพร้อมใช้งาน/);
});
