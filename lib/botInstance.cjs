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

function cleanBotInstanceId(value) {
  return String(value || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
}

// ตัวตนของโฮสต์หนึ่งโปรเซส สร้างครั้งเดียวตอนโฮสต์เริ่ม แล้วใช้เลขเดิม
// ตลอดอายุโปรเซสนั้น ทั้งรอบเชื่อมใหม่ รอบลองรับสิทธิ์ และหน้า status
// เดิมสุ่มเลขใหม่ทุกครั้งที่ลองเริ่มบอท ตัวที่แพ้สิทธิ์ตอบปุ่มลองใหม่
// ทุก 20 วินาที รหัสเครื่องบนหน้า status เลยเปลี่ยนทุกครั้งที่โหลด
// ทั้งที่บอทตัวที่ตอบจริงยังเป็นตัวเดิม โฮสต์รอบใหม่ (เผยแพร่ใหม่หรือ
// รีสตาร์ทเครื่อง) ค่อยได้เลขใหม่พร้อมเวลาเริ่มโปรเซสไว้เทียบว่าใครใหม่กว่า
function createBotProcessIdentity(nowMs = Date.now()) {
  return Object.freeze({
    instanceId: newBotInstanceId(),
    startedAtMs: Number(nowMs) || Date.now()
  });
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
  cleanBotInstanceId,
  createBotProcessIdentity,
  shortInstanceId,
  readAppVersion,
  shortHostLabel,
  botIdentityText
};
