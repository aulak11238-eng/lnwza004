import test from 'node:test';
import assert from 'node:assert/strict';
import { displayLegacyTestName } from './displayNames';

test('ชื่อเก่าในประวัติและแบบการ์ดแสดงเป็นคำปัจจุบัน ข้อมูลเดิมไม่ถูกแก้', () => {
  const stored = 'ห้องทดสอบ ยศทดสอบ โหมดทดสอบ ออเดอร์ทดสอบ เหรียญทดสอบ สลิปทดสอบ';
  assert.equal(
    displayLegacyTestName(stored),
    'ห้องใช้งาน ยศใช้งาน โหมดจำลอง ออเดอร์จำลอง เหรียญจำลอง สลิปจำลอง'
  );
  // ตัวแปรต้นฉบับยังเป็นค่าเดิม เพราะแทนเฉพาะตอนแสดง
  assert.equal(stored, 'ห้องทดสอบ ยศทดสอบ โหมดทดสอบ ออเดอร์ทดสอบ เหรียญทดสอบ สลิปทดสอบ');
  assert.equal(displayLegacyTestName('แบบการ์ดทดสอบร้าน'), 'แบบการ์ดจำลองร้าน');
  assert.equal(displayLegacyTestName('เดโมทดลองเล่น ทดลองคำสั่ง ทดลองเล่น ร้านทดลอง เดโม'), 'ตัวอย่างจำลอง กดใช้คำสั่ง เล่นจำลอง ร้านจำลอง ตัวอย่าง');
  assert.equal(displayLegacyTestName('TEST Test test DEMO Demo demo Free Trial AI'), 'จำลอง จำลอง จำลอง ตัวอย่าง ตัวอย่าง ตัวอย่าง AI ฟรี');
  // รหัสติดกันไม่ถูกแตะ เพราะแทนเฉพาะคำแยก
  assert.equal(displayLegacyTestName('TEST-SLIP-1 contest'), 'TEST-SLIP-1 contest');
  assert.equal(displayLegacyTestName(''), '');
  assert.equal(displayLegacyTestName(null), '');
  assert.equal(displayLegacyTestName(undefined), '');
});
