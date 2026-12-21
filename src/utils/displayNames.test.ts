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
  assert.equal(displayLegacyTestName(''), '');
  assert.equal(displayLegacyTestName(null), '');
  assert.equal(displayLegacyTestName(undefined), '');
});
