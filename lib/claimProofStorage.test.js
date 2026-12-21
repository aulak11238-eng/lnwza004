// เทสต์ที่เก็บรูปหลักฐานเคลม private: อัปโหลดจำลอง สิทธิ์ดู ปฏิเสธคนอื่น ย้ายไฟล์เดิม
// ใช้โฟลเดอร์ชั่วคราวทั้งหมด ไม่แตะไฟล์/ข้อมูลจริง
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  MAX_CLAIM_PROOF_BYTES,
  PRIVATE_CLAIM_PROOF_URL_PREFIX,
  canViewClaimProof,
  migrateLegacyClaimProofs,
  parseClaimProofUrl,
  resolvePrivateClaimProofPath,
  savePrivateClaimProof,
  signClaimProofViewToken,
  signedPrivateClaimProofUrl,
  validateClaimProofUpload,
  verifyClaimProofViewToken
} from './claimProofStorage.js';
import { signSlipViewToken } from './slipStorage.js';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fake-png-body-for-test')
]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fake-jpeg-body')]);

const OWNER = '111111111111111111';
const OTHER = '222222222222222222';

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-claim-proof-'));
  const publicDir = path.join(dir, 'public', 'uploads');
  const privateDir = path.join(dir, 'private-claim-proofs');
  fs.mkdirSync(publicDir, { recursive: true });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, publicDir, privateDir };
}

test('savePrivateClaimProof: เก็บนอก public ชื่อสุ่มยาว URL เป็น private', (t) => {
  const { publicDir, privateDir } = setup(t);
  const saved = savePrivateClaimProof({ privateDir, buffer: PNG, declaredExt: 'png' });
  assert.ok(saved.url.startsWith(PRIVATE_CLAIM_PROOF_URL_PREFIX));
  assert.match(saved.filename, /^claim_\d+_[0-9a-f]{32}\.png$/);
  assert.equal(fs.existsSync(path.join(privateDir, saved.filename)), true);
  assert.equal(fs.existsSync(path.join(publicDir, saved.filename)), false);
  assert.deepEqual(fs.readFileSync(path.join(privateDir, saved.filename)), PNG);
  assert.equal(resolvePrivateClaimProofPath(privateDir, saved.filename), path.join(privateDir, saved.filename));
  assert.equal(resolvePrivateClaimProofPath(privateDir, '../secret.png'), null);
});

test('validateClaimProofUpload: ปฏิเสธไฟล์ปลอมนามสกุล ชนิดไม่รองรับ ว่าง และใหญ่เกิน', () => {
  assert.throws(() => validateClaimProofUpload(JPEG, 'png'), /ไม่ตรงกับนามสกุล/);
  assert.throws(() => validateClaimProofUpload(Buffer.from('not an image'), 'png'), /ไม่ใช่รูปภาพจริง/);
  assert.throws(() => validateClaimProofUpload(PNG, 'exe'), /รองรับเฉพาะรูปหลักฐาน/);
  assert.throws(() => validateClaimProofUpload(Buffer.alloc(0), 'png'), /ว่างเปล่า/);
  const tooBig = Buffer.concat([PNG, Buffer.alloc(MAX_CLAIM_PROOF_BYTES)]);
  assert.throws(() => validateClaimProofUpload(tooBig, 'png'), /ขนาดไม่เกิน/);
  assert.deepEqual(validateClaimProofUpload(JPEG, 'jpeg'), { ext: 'jpg', type: 'jpeg' });
});

test('canViewClaimProof: เจ้าของเคลม/แอดมินสิทธิ์ claims ดูได้ คนอื่นและแขกดูไม่ได้', () => {
  const claim = { id: 1, orderRef: 'ORD-1', discordUserId: OWNER };
  const order = { ref: 'ORD-1', discordUserId: OWNER, giftDiscordId: '', receiptSecret: 'receipt-secret-value' };

  assert.equal(canViewClaimProof({ sessionUserId: OWNER, claim, order }).ok, true);
  assert.equal(canViewClaimProof({
    actor: { authenticated: true, isOwner: false, permissions: ['claims'] }, claim, order
  }).ok, true);
  assert.equal(canViewClaimProof({
    actor: { authenticated: true, isOwner: true, permissions: [] }, claim, order
  }).ok, true);
  assert.equal(canViewClaimProof({ receiptSecret: 'receipt-secret-value', claim, order }).ok, true);

  // คนอื่นที่ล็อกอินแล้วแต่ไม่ใช่เจ้าของ = 403
  const other = canViewClaimProof({ sessionUserId: OTHER, claim, order });
  assert.equal(other.ok, false);
  assert.equal(other.status, 403);
  // แอดมินสิทธิ์อื่นที่ไม่เกี่ยวเคลม = 403
  const wrongAdmin = canViewClaimProof({
    actor: { authenticated: true, isOwner: false, permissions: ['orders', 'stock'] },
    sessionUserId: OTHER, claim, order
  });
  assert.equal(wrongAdmin.ok, false);
  assert.equal(wrongAdmin.status, 403);
  // แขกไม่มีตัวตน = 401
  const guest = canViewClaimProof({ claim, order });
  assert.equal(guest.ok, false);
  assert.equal(guest.status, 401);
  // รหัสใบเสร็จผิด = ดูไม่ได้
  assert.equal(canViewClaimProof({ receiptSecret: 'wrong-secret', claim, order }).ok, false);
});

test('ลิงก์เซ็นชื่อหลักฐานเคลมหมดอายุใช้ไม่ได้ และโทเคนสลิปเอามาใช้แทนไม่ได้', (t) => {
  const { privateDir } = setup(t);
  const saved = savePrivateClaimProof({ privateDir, buffer: PNG, declaredExt: 'png' });
  const secret = 'test-signing-secret';
  const now = Date.now();

  const signed = signedPrivateClaimProofUrl(saved.url, secret, now);
  const token = new URLSearchParams(signed.split('?')[1]).get('t');
  assert.equal(verifyClaimProofViewToken(saved.filename, token, secret, now), true);
  assert.equal(verifyClaimProofViewToken(saved.filename, token, secret, now + 16 * 60 * 1000), false);
  assert.equal(canViewClaimProof({ signedLinkValid: true }).ok, true);

  // โทเคนของไฟล์อื่น / กุญแจอื่น / โทเคนสลิป ใช้เปิดไฟล์นี้ไม่ได้
  const otherToken = signClaimProofViewToken('claim_1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png', secret, now + 60000);
  assert.equal(verifyClaimProofViewToken(saved.filename, otherToken, secret, now), false);
  assert.equal(verifyClaimProofViewToken(saved.filename, token, 'another-secret', now), false);
  const slipToken = signSlipViewToken(saved.filename, secret, now + 60000);
  assert.equal(verifyClaimProofViewToken(saved.filename, slipToken, secret, now), false);
});

test('migrateLegacyClaimProofs: ย้ายหลักฐานเดิมจาก public เข้า private อัปเดต URL ไม่แตะไฟล์อื่น', (t) => {
  const { publicDir, privateDir } = setup(t);
  const legacyName = 'meovv_1700000000000_abcdef0123456789abcdef0123456789.png';
  fs.writeFileSync(path.join(publicDir, legacyName), PNG);
  fs.writeFileSync(path.join(publicDir, 'product-banner.png'), PNG);

  const updates = [];
  const summary = migrateLegacyClaimProofs({
    publicDir,
    privateDir,
    referencedUrls: [`/uploads/${legacyName}`, '/uploads/missing-proof.png'],
    updateReference: (oldUrl, newUrl) => updates.push([oldUrl, newUrl])
  });
  assert.equal(summary.moved, 1);
  assert.equal(summary.updated, 1);
  assert.deepEqual(summary.missing, ['missing-proof.png']);
  assert.equal(fs.existsSync(path.join(publicDir, legacyName)), false);
  assert.equal(fs.existsSync(path.join(privateDir, legacyName)), true);
  assert.deepEqual(fs.readFileSync(path.join(privateDir, legacyName)), PNG);
  assert.deepEqual(updates, [[`/uploads/${legacyName}`, `${PRIVATE_CLAIM_PROOF_URL_PREFIX}${legacyName}`]]);
  // รูปสินค้าที่ไม่มีเคลมอ้างถึงยังอยู่ public ตามเดิม
  assert.equal(fs.existsSync(path.join(publicDir, 'product-banner.png')), true);

  // ทำซ้ำปลอดภัย ไม่ย้ายซ้ำ ไม่ error
  const again = migrateLegacyClaimProofs({
    publicDir,
    privateDir,
    referencedUrls: [`${PRIVATE_CLAIM_PROOF_URL_PREFIX}${legacyName}`]
  });
  assert.equal(again.alreadyPrivate, 1);
  assert.equal(again.moved, 0);
});

test('parseClaimProofUrl: ปฏิเสธ traversal ลิงก์นอก และ query string', () => {
  assert.equal(parseClaimProofUrl('/uploads/../secret.png'), null);
  assert.equal(parseClaimProofUrl('https://example.com/proof.png'), null);
  assert.equal(parseClaimProofUrl('/api/private/claim-proofs/claim_1_abc.png?t=x'), null);
  assert.deepEqual(
    parseClaimProofUrl('/api/private/claim-proofs/claim_1_abc.png'),
    { kind: 'private', filename: 'claim_1_abc.png' }
  );
});
