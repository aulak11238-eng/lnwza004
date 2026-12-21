import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function readPkgVersion(pkgPath) {
  try {
    const raw = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return String(raw.version || '0.0.0');
  } catch {
    return 'unknown';
  }
}

function readDepVersion(name) {
  return readPkgVersion(path.join(ROOT_DIR, 'node_modules', name, 'package.json'));
}

export const APP_VERSION = '2.14.0';
export const API_VERSION = '2.0';
export const SCHEMA_VERSION = 2;
export const RELEASE_NAME = 'meovvverse รอบสิบสี่';
export const BUILD_DATE = '2026-12-21';

export const CHANGELOG = [
  'รอบสิบห้า: ปุ่มแผงหลักและปุ่มกลับทุกแผงทำงานครบ คอลเลกชันกับอันดับการ์ดมีปุ่มตรง ยืนยันตัวตนใช้ยศที่ตั้งไว้และไม่แจกก่อนกด',
  'คิวงานหลังจ่ายแยกชิ้นเก็บถาวร ให้ยศ เปิดห้องส่งมอบ ส่งคีย์ แจ้งลูกค้า ชิ้นพังลองซ้ำเฉพาะชิ้นนั้น ตัวเลขเทมเพลตตรงแบบร่างจริง',
  'รอบสิบสี่: เชิญบอทเข้าเซิร์ฟเวอร์แล้วตั้งค่าให้เอง สร้างห้อง ยศ แผงร้าน ตั๋ว การ์ด และกัน raid พร้อมใช้ กดปุ่มอย่างเดียว',
  'แผงหลักต่อเข้าบอทจริง เทมเพลตสำเร็จรูปสามแบบ ร้านค้า ชุมชน เกมการ์ด ออเดอร์มีปุ่มขอความช่วยเหลือ',
  'รอบสิบสาม: การ์ดเปลี่ยนเป็นธีมต้นฉบับลูมาดริฟต์ เมืองลอยฟ้าเก็บแสงดาว ตัวละครออกแบบเองทั้งหมด ชุดเดิมเก็บเป็นชุดพิเศษ ของสะสมไม่หาย',
  'เปิดซองใน Discord เห็นแสงก่อนเห็นการ์ด เปิดทีละใบ ใบสุดท้ายลุ้นสุด กดเปิดอีกซองได้ทันที อัตราและการันตีโชว์ชัด',
  'รอบสิบสอง: ปุ่มและแผงควบคุมเป็นทางหลักทั้งระบบ คำสั่งเหลือทางลัดเสริม',
  'แท็กหมู่จากคนไม่มีสิทธิ์ถูกลบและเตือนทันที เจ้าของกับทีมงานไม่โดนแตะ',
  'โหมดทดสอบประจำเซิร์ฟเวอร์ เหรียญและออเดอร์ทดสอบแยกจากของจริง กดปุ่มทำครบวง',
  'ร้านยังไม่ตั้งเบอร์รับเงิน แผงบอกขั้นตั้งค่าพร้อมปุ่มพาไปกรอกทีละขั้น',
  'รอบสิบเอ็ด: โลโก้ ภาพปก แบนเนอร์สินค้า และ favicon เป็น SVG วาดเอง ไม่หายตอนส่งขึ้น GitHub อีก',
  'หน้าเกมการ์ดลูมาดริฟต์ /activity เล่นในเบราว์เซอร์ได้ เปิดซอง สะสม ดูซีซัน ข้อมูลชุดเดียวกับบอท',
  'ตัวตรวจยศอันตรายย้ายไป Rust แล้ว เทียบผลกับของเดิมก่อนสลับใช้',
  'พิมพ์ลิงก์ตัวใหญ่พาไปหน้าเดิม ชื่อแท็บแยกตามหน้า',
  'รอบสิบ: ลิงก์ตายตอบ 404 จริง ไม่กลบเป็นหน้าร้าน API ผิดเส้นตอบ JSON ภาษาไทย',
  'คะแนนรีวิวหน้าร้านโชว์จากรีวิวจริง ลิงก์สินค้าเปิดรายละเอียดตัวนั้นเลย',
  'แบบร่างเปล่าไม่ได้เกรด A อีก คำถามพื้นฐานซัพพอร์ตตอบตรงจากคลังไม่ต้องรอ',
  'รูปแบรนด์ย้ายเข้าที่ของตัวเอง ไฟล์ภาพส่วนตัวไม่ติดไปกับตัวเว็บที่ปล่อยจริง',
  'รอบเก้า: แชท AI ล้มแล้วหน้าเว็บโชว์รหัสสาเหตุและเจ้าที่ลอง ไม่เหลือข้อความรวม ๆ',
  'เจ้าฟรีสำรองเปลี่ยนเป็น Kilo Gateway กับ OVHcloud แทน Pollinations ที่ปิดทางไม่ใช้กุญแจแล้ว',
  'หน้า /ai โชว์เลขรุ่นโค้ดบนเซิร์ฟเวอร์ เทียบกับหน้า /status ได้ทันที',
  'รอบเจ็ด: หน้า AI เปิดได้ทั้งแขกและสมาชิก ช่องถามซัพพอร์ตตอบราคาแพ็กเองพร้อมแหล่งอ้างอิง',
  'ลิงก์ sitemap robots canonical และข้อมูลร้านใช้โดเมนหลัก meovvverse.ai.studio ทุกจุด',
  'เช็กว่าเว็บจริงเป็นโค้ดล่าสุดได้ที่ /api/version ดูเลขรุ่น 2.14.0',
  'รวมระบบความปลอดภัยเต็มรูปแบบ: Security Headers, CSRF Origin Guard, Upload Auth, Rate Limit และ Formula-Safe CSV',
  'อัปเกรด Admin Hub v2.0: Action Queue, Customer 360, Store Ban, Bulk Retry DeCoS, Low-Stock Alert และ Inline Confirm',
  'เปลี่ยนช่องกรอก Discord ID เป็น Smart DiscordUserPicker ค้นหาได้จาก @username, ชื่อ, ออเดอร์ MV-... หรือวาง ID',
  'อัปเกรด Server Builder: Live Diff Preview, Deploy History พร้อม Safe Undo (ลบ/Archive) และ Cleanup Mode',
  'เพิ่ม ErrorBoundary, PolicyModal (เงื่อนไข/คืนเงิน/ความเป็นส่วนตัว), SEO OpenGraph/Twitter เต็มรูปแบบ, PWA Manifest และ /api/health + /api/version',
  'อัปเดตเวอร์ชันแพ็กเกจหลักและฐานข้อมูลเป็น Schema v2'
];

export function getSystemVersionInfo() {
  return {
    appVersion: APP_VERSION,
    releaseName: RELEASE_NAME,
    apiVersion: API_VERSION,
    schemaVersion: SCHEMA_VERSION,
    buildDate: BUILD_DATE,
    runtime: {
      node: process.version,
      express: readDepVersion('express'),
      discordJs: readDepVersion('discord.js'),
      react: readDepVersion('react'),
      vite: readDepVersion('vite'),
      typescript: readDepVersion('typescript'),
      tailwindcss: readDepVersion('tailwindcss'),
      lucideReact: readDepVersion('lucide-react'),
      firebase: readDepVersion('firebase'),
      eslint: readDepVersion('eslint')
    },
    changelog: CHANGELOG
  };
}
