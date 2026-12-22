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

// เครื่องพัฒนาคือเครื่องที่ไม่ได้รันแบบเผยแพร่จริง บอทในเครื่องต้อง
// ไม่แย่งตอบปุ่มตัวจริงบนโดเมนหลัก งานในเครื่องที่ตั้งใจเปิดบอทเอง
// ตั้ง MEOVV_BOT_ALLOW_LOCAL=1 ไว้ชัด ๆ ถึงข้ามกติกานี้ได้
function isLocalDevBot(env = process.env) {
  return String(env?.NODE_ENV || '') !== 'production'
    && String(env?.MEOVV_BOT_ALLOW_LOCAL || '') !== '1';
}

// หน้า status สาธารณะของโดเมนหลัก ใช้ตัดสินบอทข้ามเครื่อง
// ตรึงโดเมนหลักไว้ ไม่ตามค่าที่อยู่เว็บของเครื่องตัวเอง ไม่งั้นเครื่องเก่า
// จะเช็กตัวเองแล้วคิดว่าตัวเองเป็นตัวจริงตลอด ย้ายโดเมนหลักจริงค่อยตั้ง
// MEOVV_CANONICAL_STATUS_URL เป็นที่อยู่ https สาธารณะของโดเมนใหม่
const CANONICAL_STATUS_URL = 'https://meovvverse.ai.studio/api/status';
function canonicalStatusUrl(env = process.env) {
  const raw = String(env?.MEOVV_CANONICAL_STATUS_URL || '').trim();
  if (!raw) return CANONICAL_STATUS_URL;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const privateHost = host === 'localhost' || host.endsWith('.local')
      || /^127\./.test(host) || /^10\./.test(host)
      || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
      || host === '::1' || host.endsWith('.run.app');
    if (url.protocol !== 'https:' || url.username || url.password || privateHost) {
      return CANONICAL_STATUS_URL;
    }
    return url.href;
  } catch {
    return CANONICAL_STATUS_URL;
  }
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
  isLocalDevBot,
  CANONICAL_STATUS_URL,
  canonicalStatusUrl,
  botIdentityText
};
