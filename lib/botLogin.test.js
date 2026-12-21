// เทสต์แยกสาเหตุบอทล็อกอินไม่สำเร็จ
// รัน: node --test lib/botLogin.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyBotLoginError, botReconnectDelayMs, cleanBotToken } from './botLogin.js';

test('ล้างกุญแจที่วางมาพร้อมคำพูด คำนำหน้า และบรรทัดใหม่', () => {
  assert.equal(cleanBotToken('  "Bot abc.def.ghi"\n'), 'abc.def.ghi');
  assert.equal(cleanBotToken("'abc.def'"), 'abc.def');
  assert.equal(cleanBotToken('ใส่โทเคนบอทที่นี่'), '');
  assert.equal(cleanBotToken(''), '');
});

test('รหัสสวิตช์สิทธิ์ 4014 แยกถูก ไม่หลงเป็นกุญแจใช้ไม่ได้', () => {
  const err = new Error('gateway closed'); err.code = '4014';
  const out = classifyBotLoginError(err);
  assert.equal(out.kind, 'intents');
  assert.match(out.messageTh, /Developer Portal/);
});

test('กุญแจใช้ไม่ได้ หยุดวนและบอกแก้ในที่เก็บลับ', () => {
  const out = classifyBotLoginError(new Error('An invalid token was provided.'));
  assert.equal(out.kind, 'token');
  assert.equal(out.fatal, true);
  assert.match(out.messageTh, /ที่เก็บลับ/);
  assert.match(out.messageTh, /ลองเชื่อมใหม่/);
});

test('สิทธิ์อ่านข้อมูลยังไม่เปิดสวิตช์ ไม่หยุดวน บอกทางเปิดสวิตช์', () => {
  const out = classifyBotLoginError(new Error('Used disallowed intents'));
  assert.equal(out.kind, 'intents');
  assert.equal(out.fatal, false);
  assert.match(out.messageTh, /Server Members/);
});

test('เน็ตสะดุดและค้าง เป็นเรื่องชั่วคราว ลองใหม่เองได้ ไม่ตายตลอดไป', () => {
  for (const msg of ['fetch failed', 'read ECONNRESET', 'เชื่อมต่อ Discord ค้างเกิน 45 วินาที']) {
    const out = classifyBotLoginError(new Error(msg));
    assert.equal(out.fatal, false, msg);
    assert.match(out.messageTh, /ลองใหม่|ลองเชื่อมใหม่/);
  }
});

test('โดนจำกัดการล็อกอิน บอกอย่ากดรัว', () => {
  const out = classifyBotLoginError(new Error('429 Too Many Requests'));
  assert.equal(out.kind, 'rate_limit');
  assert.equal(out.fatal, false);
  assert.match(out.messageTh, /อย่ากด/);
});

test('สาเหตุแปลก ๆ ยังบอกข้อความจริงและทางกดต่อ ไม่เงียบ', () => {
  const out = classifyBotLoginError(new Error('something odd happened'));
  assert.equal(out.fatal, false);
  assert.match(out.messageTh, /something odd/);
});

test('ระยะรอเชื่อมใหม่โตขึ้นแต่ไม่เกิน 60 วินาที', () => {
  assert.equal(botReconnectDelayMs(1), 3000);
  assert.equal(botReconnectDelayMs(2), 6000);
  assert.equal(botReconnectDelayMs(99), 60000);
});

test('ตัดกุญแจออกจากข้อความพัง และหยิบบรรทัดสาเหตุจริงจาก stderr', async () => {
  const { sanitizeBotErrorText, botStderrCause } = await import('./botLogin.js');
  const fakeToken = `${'A'.repeat(24)}.${'B'.repeat(6)}.${'C'.repeat(30)}`;
  assert.doesNotMatch(sanitizeBotErrorText(`Bot ${fakeToken}`), new RegExp(fakeToken));
  assert.doesNotMatch(sanitizeBotErrorText(`token=${fakeToken}`), new RegExp(fakeToken));
  const cause = botStderrCause([
    'node:internal/modules/cjs/loader:1568',
    'throw err;',
    '^',
    "Error: Cannot find module './config.json'",
    'Require stack:',
    '- /bot/index.js',
    '    at Module._load (node:internal/modules/cjs/loader:1341:5)'
  ]);
  assert.equal(cause, "Error: Cannot find module './config.json'");
  assert.equal(botStderrCause([]), '');
});
