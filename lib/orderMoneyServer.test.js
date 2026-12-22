import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// ตรวจสายเซิร์ฟเวอร์ของออเดอร์จริง/เงินโดยไม่ต้องเปิดเซิร์ฟเวอร์จริง
// พฤติกรรมตัวเลขและกันซ้ำเทสต์ที่ walletLedger/checkoutTrust/publicShop แล้ว
const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');

test('สร้างออเดอร์เว็บและร้านยศบังคับคีย์กันกดซ้ำทั้งสองทาง', () => {
  const required = server.match(/IDEMPOTENCY_KEY_REQUIRED/g) || [];
  assert.equal(required.length, 2);
  assert.match(server, /app\.post\('\/api\/public\/guild-shop\/:guildId\/orders'/);
  assert.match(server, /app\.post\('\/api\/store\/orders', orderLimiter/);
});

test('พร้อมเพย์ไม่ส่ง payload ดิบที่มีเบอร์เต็มออกไป', () => {
  const start = server.indexOf("app.get('/api/store/orders/:ref/promptpay'");
  const end = server.indexOf("app.get('/api/store/referral'", start);
  const block = server.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.equal(/^\s+payload,$/m.test(block), false);
  assert.match(block, /qrDataUrl/);
  assert.match(block, /publicReceiverPhoneInfo/);
});

test('ไฟล์เว็บหลังเผยแพร่: หน้าแรกไม่ค้างรุ่นเก่า ไฟล์หายไม่ถูกแคชจำไว้', () => {
  assert.match(server, /staticCacheControlForPath\(filePath\)/);
  assert.match(server, /res\.setHeader\('Cache-Control', 'no-cache'\);\s*\n\s*res\.sendFile\(path\.join\(distDir, 'index\.html'\)\)/);
  assert.match(server, /kind === 'file'[\s\S]{0,200}Cache-Control', 'no-store'/);
});

test('สถานะระบบรวมผลตรวจจริงของตะกร้า การ์ดสมาชิก และเบอร์รับเงิน', () => {
  assert.match(server, /mergeRealHealthChecks\(base, computeRealHealthChecks\(\)\)/);
  assert.match(server, /id: 'cart', labelTh: 'ตะกร้าและหน้าชำระเงิน'/);
  assert.match(server, /id: 'memberCard', labelTh: 'การ์ดสมาชิก กระเป๋า และเช็กอิน'/);
  assert.match(server, /ยังไม่ได้ตั้งเบอร์รับเงิน จ่ายพร้อมเพย์\/ซองอั่งเปาไม่ได้ตอนนี้/);
});

test('เช็กอินตอบประวัติกระเป๋ากลับไปพร้อมกัน', () => {
  const start = server.indexOf("app.post('/api/store/checkin'");
  const end = server.indexOf("app.get('/api/store/my-roles'", start);
  const block = server.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /transactions/);
  assert.match(block, /tx\.kind === 'checkin'/);
});

test('ปุ่มสลิปจำลองเว็บแอดมินมีปลายทางเซิร์ฟเวอร์ครบทั้งร้านหลักและหน้าเซิร์ฟ', () => {
  assert.match(server, /app\.post\('\/api\/admin\/orders\/:ref\/simulated-slip', auth\.requirePermission\('orders'\)/);
  assert.match(server, /app\.post\('\/api\/admin\/orders\/:ref\/simulated-slip\/decide', auth\.requirePermission\('orders'\)/);
  assert.match(server, /app\.post\('\/api\/bot\/guild-orders\/:ref\/simulated-slip'/);
  assert.match(server, /app\.post\('\/api\/bot\/guild-orders\/:ref\/simulated-slip\/decide'/);
  // DM ส่งเฉพาะหลังตัดสินสำเร็จครั้งเดียว กดซ้ำที่ถูกปฏิเสธต้องไม่ทักซ้ำ
  const start = server.indexOf('async function handleSimulatedSlipForAdmin');
  assert.ok(start >= 0, 'ต้องมีตัวจัดการสลิปจำลองกลางฝั่งเซิร์ฟเวอร์');
  const block = server.slice(start, start + 4000);
  assert.ok(block.indexOf('decideSimulatedSlipForAdmin') < block.indexOf('sendCustomerOrderDm'));
  assert.match(block, /realMoneyMoved: false/);
});
