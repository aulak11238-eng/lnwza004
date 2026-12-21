// เทสต์ที่เก็บสลิป private: อัปโหลดจำลอง สิทธิ์ดู ปฏิเสธแขก ย้ายไฟล์เดิม
// ใช้โฟลเดอร์ชั่วคราวทั้งหมด ไม่แตะไฟล์/ข้อมูลจริง
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MAX_SLIP_IMAGE_BYTES } from './slipImage.js';
import {
  PRIVATE_SLIP_URL_PREFIX,
  canViewSlip,
  isSafeSlipFilename,
  migrateLegacySlips,
  moveLegacySlipToPrivate,
  parseSlipImageUrl,
  privateSlipUrl,
  resolvePrivateSlipPath,
  savePrivateSlip,
  signedPrivateSlipUrl,
  verifySlipViewToken,
  validateSlipUpload
} from './slipStorage.js';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fake-png-body-for-test')
]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fake-jpeg-body')]);

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-slip-storage-'));
  const publicDir = path.join(dir, 'public', 'uploads');
  const privateDir = path.join(dir, 'private-slips');
  fs.mkdirSync(publicDir, { recursive: true });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, publicDir, privateDir };
}

test('savePrivateSlip: อัปโหลดจำลองเก็บนอก public ชื่อสุ่มยาว URL เป็น private', (t) => {
  const { publicDir, privateDir } = setup(t);
  const saved = savePrivateSlip({ privateDir, buffer: PNG, declaredExt: 'png' });
  assert.ok(saved.url.startsWith(PRIVATE_SLIP_URL_PREFIX));
  assert.match(saved.filename, /^slip_\d+_[0-9a-f]{32}\.png$/);
  assert.equal(fs.existsSync(path.join(privateDir, saved.filename)), true);
  assert.equal(fs.existsSync(path.join(publicDir, saved.filename)), false);
  assert.deepEqual(fs.readFileSync(path.join(privateDir, saved.filename)), PNG);
  assert.equal(resolvePrivateSlipPath(privateDir, saved.filename), path.join(privateDir, saved.filename));
});

test('validateSlipUpload: ปฏิเสธไฟล์ปลอมนามสกุล ชนิดไม่รองรับ ว่าง และใหญ่เกิน', () => {
  assert.throws(() => validateSlipUpload(JPEG, 'png'), err => err.code === 'slip_type_mismatch');
  assert.throws(() => validateSlipUpload(Buffer.from('not an image'), 'png'), err => err.code === 'slip_not_image');
  assert.throws(() => validateSlipUpload(PNG, 'gif'), err => err.code === 'slip_bad_type');
  assert.throws(() => validateSlipUpload(PNG, 'exe'), err => err.code === 'slip_bad_type');
  assert.throws(() => validateSlipUpload(Buffer.alloc(0), 'png'), err => err.code === 'slip_empty');
  const big = Buffer.concat([PNG, Buffer.alloc(MAX_SLIP_IMAGE_BYTES)]);
  assert.throws(() => validateSlipUpload(big, 'png'), err => err.code === 'slip_too_large');
  assert.deepEqual(validateSlipUpload(JPEG, 'jpeg'), { ext: 'jpg', type: 'jpeg' });
});

test('ชื่อไฟล์/URL: กัน path traversal และลิงก์นอกทุกแบบ', (t) => {
  const { privateDir } = setup(t);
  for (const bad of ['../secret.png', '..\\secret.png', 'a/b.png', '.hidden.png', 'x.png?y=1', 'x%2fpng', 'x.png.exe', 'x.svg', '']) {
    assert.equal(isSafeSlipFilename(bad), false, bad);
    assert.equal(resolvePrivateSlipPath(privateDir, bad), null, bad);
  }
  assert.equal(parseSlipImageUrl('/api/private/slips/slip_1_abc.png').kind, 'private');
  assert.equal(parseSlipImageUrl('/uploads/meovv_1_abc.jpg').kind, 'legacy');
  for (const bad of [
    'https://evil.example/slip.png',
    '/uploads/../bot/config.json',
    '/api/private/slips/../../.admin.json',
    '/uploads/slip.png?x=1',
    '//uploads/slip.png',
    '/uploads/'
  ]) {
    assert.equal(parseSlipImageUrl(bad), null, bad);
  }
  assert.equal(privateSlipUrl('../x.png'), '');
});

test('canViewSlip: แขก 401 คนอื่น 403 เจ้าของ/ของขวัญ/แอดมิน orders/รหัสใบเสร็จดูได้', () => {
  const order = { discordUserId: '111111111111111111', giftDiscordId: '222222222222222222', receiptSecret: 'receipt-secret-xyz' };
  // แขกไม่มีตัวตนเลย
  assert.deepEqual(canViewSlip({ order }), { ok: false, status: 401 });
  assert.deepEqual(canViewSlip({}), { ok: false, status: 401 });
  // ล็อกอินแล้วแต่เป็นคนอื่น
  assert.deepEqual(canViewSlip({ order, sessionUserId: '999999999999999999' }), { ok: false, status: 403 });
  // ทีมงานไม่มีสิทธิ์ orders
  assert.equal(canViewSlip({ order, actor: { authenticated: true, isOwner: false, permissions: ['tickets'] } }).ok, false);
  // รหัสใบเสร็จผิด
  assert.deepEqual(canViewSlip({ order, receiptSecret: 'wrong' }), { ok: false, status: 403 });
  // ผู้มีสิทธิ์ทุกแบบ
  assert.equal(canViewSlip({ order, sessionUserId: order.discordUserId }).via, 'owner');
  assert.equal(canViewSlip({ order, sessionUserId: order.giftDiscordId }).via, 'owner');
  assert.equal(canViewSlip({ order, receiptSecret: 'receipt-secret-xyz' }).via, 'receipt_secret');
  assert.equal(canViewSlip({ order, actor: { authenticated: true, isOwner: true, permissions: [] } }).via, 'admin');
  assert.equal(canViewSlip({ actor: { authenticated: true, isOwner: false, permissions: ['orders'] } }).via, 'admin');
  // สลิปไม่มีออเดอร์ผูก (ไฟล์ค้าง) เจ้าของเดาเอาไม่ได้ แอดมินเท่านั้น
  assert.equal(canViewSlip({ sessionUserId: order.discordUserId }).ok, false);
});

test('ลิงก์เซ็นชื่อแอดมิน: ใช้ได้ก่อนหมดอายุ หมดอายุ/ปลอม/ข้ามไฟล์/กุญแจผิดใช้ไม่ได้', () => {
  const secret = 'test-secret-not-real';
  const now = 1_800_000_000_000;
  const url = signedPrivateSlipUrl('/api/private/slips/slip_1_aaaa.png', secret, now);
  const token = url.split('?t=')[1];
  assert.ok(token);
  assert.equal(verifySlipViewToken('slip_1_aaaa.png', token, secret, now + 60_000), true);
  assert.equal(verifySlipViewToken('slip_1_aaaa.png', token, secret, now + 16 * 60_000), false);
  assert.equal(verifySlipViewToken('slip_2_bbbb.png', token, secret, now + 60_000), false);
  assert.equal(verifySlipViewToken('slip_1_aaaa.png', token, 'other-secret', now + 60_000), false);
  assert.equal(verifySlipViewToken('slip_1_aaaa.png', `${now + 999_999}.deadbeef`, secret, now), false);
  assert.equal(canViewSlip({ signedLinkValid: true }).via, 'signed_link');
  // URL เดิมแบบสาธารณะไม่ถูกเซ็น (รอ migration ย้ายก่อน)
  assert.equal(signedPrivateSlipUrl('/uploads/meovv_1.png', secret, now), '/uploads/meovv_1.png');
});

test('migrateLegacySlips: ย้ายสลิปเดิมเข้า private เนื้อหาครบ อัปเดตอ้างอิง ไม่แตะรูปสาธารณะอื่น', (t) => {
  const { publicDir, privateDir } = setup(t);
  fs.writeFileSync(path.join(publicDir, 'meovv_1_aaaa.png'), PNG); // สลิปเว็บเดิม ออเดอร์อ้างถึง
  fs.writeFileSync(path.join(publicDir, 'slip_2_bbbb.jpg'), JPEG); // สลิปบอทเดิม ไม่มีออเดอร์อ้าง
  fs.writeFileSync(path.join(publicDir, 'meovv_3_cccc.png'), PNG); // รูปสินค้า/แบนเนอร์ ต้องอยู่ต่อ
  const updates = [];
  const summary = migrateLegacySlips({
    publicDir,
    privateDir,
    referencedUrls: ['/uploads/meovv_1_aaaa.png', '/uploads/gone.png', '/api/private/slips/slip_9_dddd.png'],
    updateReference: (oldUrl, newUrl) => updates.push([oldUrl, newUrl])
  });
  assert.equal(summary.moved, 1);
  assert.equal(summary.orphansMoved, 1);
  assert.equal(summary.alreadyPrivate, 1);
  assert.deepEqual(summary.missing, ['gone.png']); // ไฟล์หาย ไม่แตะ DB
  assert.deepEqual(updates, [['/uploads/meovv_1_aaaa.png', '/api/private/slips/meovv_1_aaaa.png']]);
  assert.deepEqual(fs.readFileSync(path.join(privateDir, 'meovv_1_aaaa.png')), PNG);
  assert.deepEqual(fs.readFileSync(path.join(privateDir, 'slip_2_bbbb.jpg')), JPEG);
  assert.equal(fs.existsSync(path.join(publicDir, 'meovv_1_aaaa.png')), false);
  assert.equal(fs.existsSync(path.join(publicDir, 'slip_2_bbbb.jpg')), false);
  assert.equal(fs.existsSync(path.join(publicDir, 'meovv_3_cccc.png')), true);
  // ทำซ้ำรอบสองไม่มีอะไรย้ายอีก ไม่พัง
  const again = migrateLegacySlips({ publicDir, privateDir, referencedUrls: ['/api/private/slips/meovv_1_aaaa.png'] });
  assert.equal(again.moved + again.orphansMoved, 0);
  assert.equal(fs.existsSync(path.join(publicDir, 'meovv_3_cccc.png')), true);
});

test('moveLegacySlipToPrivate: ชื่อชนเนื้อหาต่างกันเก็บทั้งสองไฟล์ ไม่เขียนทับ ไม่ลบข้อมูล', (t) => {
  const { publicDir, privateDir } = setup(t);
  fs.mkdirSync(privateDir, { recursive: true });
  fs.writeFileSync(path.join(privateDir, 'slip_5_eeee.png'), JPEG);
  fs.writeFileSync(path.join(publicDir, 'slip_5_eeee.png'), PNG);
  const out = moveLegacySlipToPrivate({ publicDir, privateDir, filename: 'slip_5_eeee.png' });
  assert.equal(out.ok, true);
  assert.notEqual(out.filename, 'slip_5_eeee.png');
  assert.deepEqual(fs.readFileSync(path.join(privateDir, 'slip_5_eeee.png')), JPEG); // เดิมไม่ถูกทับ
  assert.deepEqual(fs.readFileSync(path.join(privateDir, out.filename)), PNG); // ตัวที่ย้ายเนื้อหาครบ
  assert.equal(fs.existsSync(path.join(publicDir, 'slip_5_eeee.png')), false);
  // ชื่ออันตราย/ไฟล์หาย ไม่แตะอะไร
  assert.deepEqual(moveLegacySlipToPrivate({ publicDir, privateDir, filename: '../x.png' }), { ok: false, code: 'unsafe' });
  assert.deepEqual(moveLegacySlipToPrivate({ publicDir, privateDir, filename: 'nope.png' }), { ok: false, code: 'missing' });
});

test('migrateLegacySlips: ไม่มีหลักฐานสแกนออเดอร์ ไม่กวาดสลิปกำพร้า แต่สลิปที่มีอ้างอิงยังย้าย', (t) => {
  const { publicDir, privateDir } = setup(t);
  fs.writeFileSync(path.join(publicDir, 'meovv_7_aaaa.png'), PNG); // ออเดอร์อ้างถึง
  fs.writeFileSync(path.join(publicDir, 'slip_8_bbbb.jpg'), JPEG); // อาจเป็นกำพร้า แต่ยังไม่มีหลักฐาน

  const noEvidence = migrateLegacySlips({
    publicDir,
    privateDir,
    referencedUrls: undefined,
    updateReference: () => {}
  });
  assert.equal(noEvidence.orphansMoved, 0);
  assert.equal(noEvidence.orphansSkippedNoEvidence, 1);
  assert.equal(fs.existsSync(path.join(publicDir, 'slip_8_bbbb.jpg')), true);

  // ส่งหลักฐานว่า สแกนออเดอร์ครบแล้ว (array ว่างก็คือสแกนแล้วไม่พบอ้างอิง) ถึงกวาดเข้า private
  const withEvidence = migrateLegacySlips({
    publicDir,
    privateDir,
    referencedUrls: ['/uploads/meovv_7_aaaa.png']
  });
  assert.equal(withEvidence.moved, 1);
  assert.equal(withEvidence.orphansMoved, 1);
  assert.deepEqual(fs.readFileSync(path.join(privateDir, 'slip_8_bbbb.jpg')), JPEG);
});
