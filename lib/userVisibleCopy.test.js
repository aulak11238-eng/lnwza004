// กันคำว่า "ทดสอบ" หลุดกลับไปในข้อความที่ผู้ใช้เห็น
// เจ้าของร้านสั่งเลิกใช้คำนี้เพราะใช้จริง ของไม่ใช่เงินจริงเรียก "จำลอง"
// คำนี้เหลือได้เฉพาะตัวตรวจชื่อเก่า/ป้ายเก่าเพื่อเปลี่ยนชื่อและแยกยอด
// ไม่ใช่ประโยคที่โชว์ลูกค้า เทสต์นี้สแกนโค้ดที่ส่งข้อความออกทุกทาง
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORD = 'ทดสอบ';

// ชิ้นข้อความที่อนุญาต: ชื่อเก่าและป้ายเก่าที่โค้ดใช้จับเพื่อเปลี่ยนชื่อ
// แยกยอดจำลอง หรือแทนคำตอนแสดงเท่านั้น ห้ามเพิ่มประโยคใหม่ลงรายการนี้
const ALLOWED_LITERALS = new Set([
  'ทดสอบ',
  'ห้องทดสอบ',
  'ยศทดสอบ',
  'โหมดทดสอบ',
  'ออเดอร์ทดสอบ',
  'เหรียญทดสอบ',
  'เครดิตทดสอบ',
  'สลิปทดสอบ',
  '🧪・ห้องทดสอบ',
  '🧪 ยศทดสอบ'
]);

function sourceFiles() {
  const files = [path.join(ROOT, 'server.js'), path.join(ROOT, 'index.html')];
  for (const dir of ['src', 'bot', 'lib']) {
    const walk = current => {
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(js|cjs|ts|tsx|html)$/.test(entry.name) && !entry.name.includes('.test.')) {
          files.push(full);
        }
      }
    };
    walk(path.join(ROOT, dir));
  }
  return files;
}

// ตัดคอมเมนต์ออกก่อนสแกน คอมเมนต์อธิบายโค้ดไม่ใช่ข้อความผู้ใช้เห็น
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map(line => {
      const trimmed = line.trimStart();
      return trimmed.startsWith('//') ? '' : line;
    })
    .join('\n');
}

test('ไม่มีคำว่าทดสอบในข้อความผู้ใช้เห็น เหลือเฉพาะตัวตรวจชื่อเก่า', () => {
  const offenders = [];
  for (const file of sourceFiles()) {
    const text = stripComments(fs.readFileSync(file, 'utf8'));
    for (const [index, line] of text.split('\n').entries()) {
      if (!line.includes(WORD)) continue;
      // นิพจน์ตรวจจับป้ายเก่า (regex) ไม่ใช่ข้อความที่ส่งออก
      const withoutRegex = line.replace(/\/(?:\\.|[^\/\n])+\/[gimsuy]*/g, '');
      if (!withoutRegex.includes(WORD)) continue;
      const literals = [...withoutRegex.matchAll(/'([^']*)'|"([^"]*)"|`([^`]*)`/g)]
        .map(match => match[1] ?? match[2] ?? match[3] ?? '');
      const bad = literals.filter(literal => literal.includes(WORD) && !ALLOWED_LITERALS.has(literal));
      // ข้อความเปล่าใน HTML/JSX ที่ไม่ได้อยู่ในเครื่องหมายคำพูดก็ต้องจับ
      const outsideLiterals = literals.length
        ? withoutRegex.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, '')
        : withoutRegex;
      if (bad.length || outsideLiterals.includes(WORD)) {
        offenders.push(`${path.relative(ROOT, file)}:${index + 1}: ${line.trim().slice(0, 160)}`);
      }
    }
  }
  assert.deepEqual(offenders, [],
    `พบคำว่าทดสอบในข้อความผู้ใช้เห็น ใช้คำว่าจำลองหรือใช้งานแทน:\n${offenders.join('\n')}`);
});
