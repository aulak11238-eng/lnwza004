// ตัวตนบอทตัวที่ตอบอยู่: เลขรุ่นกับรหัสเครื่องสั้น ๆ
// โชว์ในแผงหลักและสถานะเว็บ กดจริงแล้วรู้เลยว่าตัวที่ตอบเป็นรุ่นไหน
// เครื่องไหน ไม่ต้องเดาว่าโค้ดใหม่ขึ้นหรือบอทเก่าค้างตอบแทน
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

// รหัสประจำรอบเริ่มบอทหนึ่งรอบ สั้นพอโชว์บนแผง ไม่ใช่รหัสลับ
function newBotInstanceId() {
  return crypto.randomBytes(4).toString('hex');
}

function shortInstanceId(value) {
  const clean = String(value || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
  return clean || 'ไม่ทราบ';
}

// เลขรุ่นจากไฟล์แพ็กเกจของโค้ดชุดที่กำลังรันจริง ไม่ใช่ค่าที่ใครพิมพ์ส่งมา
function readAppVersion(rootDir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    const version = String(pkg.version || '').trim();
    if (/^\d+\.\d+\.\d+$/.test(version)) return version;
  } catch {}
  return 'ไม่ทราบ';
}

// ชื่อเครื่องแบบสั้น ตัดส่วนที่ยาวเกิน ไม่โชว์เส้นทางไฟล์เต็ม
function shortHostLabel() {
  return String(os.hostname() || '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 24) || 'เครื่องนี้';
}

// ข้อความสั้นใต้หัวแผงหลัก เช่น รุ่น 2.51.0 · เครื่อง a1b2c3d4
function botIdentityText({ version = '', instanceId = '' } = {}) {
  const parts = [];
  if (version) parts.push(`รุ่น ${version}`);
  if (instanceId) parts.push(`เครื่อง ${shortInstanceId(instanceId)}`);
  return parts.join(' · ');
}

module.exports = {
  newBotInstanceId,
  shortInstanceId,
  readAppVersion,
  shortHostLabel,
  botIdentityText
};
