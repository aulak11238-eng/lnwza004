import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('ตะกร้ามีปุ่มข้อความกลับไปเลือกสินค้า ปิดลิ้นชักอย่างเดียวไม่ล้างตะกร้า/คูปอง', () => {
  const src = read('src/components/CartDrawer.tsx');
  const at = src.indexOf('กลับไปเลือกสินค้า');
  assert.ok(at > 0, 'ต้องมีปุ่มข้อความกลับไปเลือกสินค้า');
  // ปุ่มที่อยู่ก่อนป้ายนี้ต้องปิดลิ้นชักอย่างเดียว
  const buttonBlock = src.slice(src.lastIndexOf('<button', at), at);
  assert.match(buttonBlock, /onClick=\{\(\) => setCartDrawerOpen\(false\)\}/);
  assert.doesNotMatch(buttonBlock, /clearCart|couponFieldStore\.clear|navigate/);
});

test('หัวหน้าร้านมีปุ่มย้อนกลับ กลับหน้าเดิมหรือหน้าแรก', () => {
  const src = read('src/pages/StorePage.tsx');
  assert.match(src, /ย้อนกลับ/);
  assert.match(src, /window\.history\.back\(\)/);
  assert.match(src, /navigate\('store'\)/);
  // ปุ่มอยู่ช่วงหัวหน้าก่อนส่วน hero
  assert.ok(src.indexOf('ย้อนกลับ') < src.indexOf('ส่วนหัวหน้าแรก'));
});

test('เทมเพลตมีปุ่มยกเลิกทั้งขั้นเลือกและขั้นยืนยัน คืนแบบร่างเดิม ไม่เรียก API', () => {
  const src = read('src/pages/ServerBuilderPage.tsx');
  assert.match(src, /ยกเลิกเทมเพลต กลับแบบร่างเดิม/);
  assert.match(src, /ยกเลิก กลับแบบร่างเดิม/);
  assert.match(src, /ยกเลิก ไม่ใช้เทมเพลตชุมชน/);
  // เก็บภาพสถานะก่อนเลือกเทมเพลตสำเร็จรูป ชุมชน และแบบที่บันทึกไว้
  assert.ok((src.match(/rememberDraftBeforeTemplate\(/g) || []).length >= 4);
  const cancel = src.slice(
    src.indexOf('const cancelTemplateSelection'),
    src.indexOf('const loadCommunityTemplates')
  );
  assert.match(cancel, /setBlueprint\(JSON\.parse\(JSON\.stringify\(templateSnapshot\.blueprint\)\)/);
  assert.match(cancel, /setActivePreset\(templateSnapshot\.activePreset\)/);
  assert.match(cancel, /setDeployConfirmOpen\(false\)/);
  assert.doesNotMatch(cancel, /fetch\(|handleDeployBlueprint|localStorage\.removeItem/);
});

test('ใต้รูป AI มีปุ่มสร้างรูปใหม่จากคำสั่งเดิม ใช้คำสั่งเดิมจริง', () => {
  const src = read('src/pages/AiPage.tsx');
  assert.match(src, /สร้างรูปใหม่จากคำสั่งเดิม/);
  assert.match(src, /imagePrompt: prompt/);
  assert.match(src, /sendImage\(originalPrompt\)/);
  // ปุ่มอยู่ในส่วนแสดงรูป ใต้รูปภาพ
  const figureAt = src.indexOf('<figure');
  const buttonAt = src.indexOf('สร้างรูปใหม่จากคำสั่งเดิม');
  assert.ok(figureAt > 0 && buttonAt > figureAt);
});
