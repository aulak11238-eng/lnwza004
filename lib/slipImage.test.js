import test from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStoreManager } from './store.js';
import { createAiQuotaManager } from './aiQuota.js';
import { createPlanManager } from './plans.js';
import { createOrderFinalizer } from './orderFinalize.js';
import { crc16Ccitt, verifyThaiSlipQr } from './payments.js';
import {
  MAX_SLIP_IMAGE_BYTES,
  assertSniffMatches,
  decodeQrFromPng,
  downloadSlipImage,
  extractSlipQr,
  sniffImageType,
  validateSlipAttachment
} from './slipImage.js';

const CDN_URL = 'https://cdn.discordapp.com/attachments/111/222/slip.png';
const PROXY_URL = 'https://media.discordcdn.net/attachments/111/222/slip.jpg';

function makeSlipQr(ref = 'SLIP20261221AABB') {
  const bank = '014';
  const sub = `0006000001` + `01${String(bank.length).padStart(2, '0')}${bank}` + `02${String(ref.length).padStart(2, '0')}${ref}`;
  let payload = `00${String(sub.length).padStart(2, '0')}${sub}5102TH9104`;
  return payload + crc16Ccitt(payload);
}

const fakeFetch = (buffer, { url = CDN_URL, contentLength = null } = {}) => async () => ({
  ok: true,
  url,
  headers: { get: name => (name === 'content-length' && contentLength !== null ? String(contentLength) : null) },
  arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
});

test('validateSlipAttachment: รับเฉพาะ png/jpg/webp บน CDN Discord ขนาดไม่เกินเพดาน', () => {
  assert.deepEqual(
    validateSlipAttachment({ name: 'slip.JPG', contentType: 'image/jpeg', size: 1024, url: CDN_URL }),
    { ext: 'jpg', type: 'jpeg' }
  );
  const bad = [
    { name: 'slip.gif', contentType: 'image/gif', size: 1024, url: CDN_URL },
    { name: 'slip.png.exe', contentType: 'image/png', size: 1024, url: CDN_URL },
    { name: 'slip.png', contentType: 'application/octet-stream', size: 1024, url: CDN_URL },
    { name: 'slip.png', contentType: 'image/png', size: MAX_SLIP_IMAGE_BYTES + 1, url: CDN_URL },
    { name: 'slip.png', contentType: 'image/png', size: 0, url: CDN_URL },
    { name: 'slip.png', contentType: 'image/png', size: 1024, url: 'https://evil.example/slip.png' },
    { name: 'slip.png', contentType: 'image/png', size: 1024, url: 'http://cdn.discordapp.com/attachments/1/2/slip.png' }
  ];
  for (const attachment of bad) {
    assert.throws(() => validateSlipAttachment(attachment), err => Boolean(err.code), attachment.name);
  }
});

test('sniffImageType + assertSniffMatches: ไฟล์ปลอมนามสกุลถูกปฏิเสธ', () => {
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
  const webpHeader = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
  assert.equal(sniffImageType(pngHeader), 'png');
  assert.equal(sniffImageType(jpegHeader), 'jpeg');
  assert.equal(sniffImageType(webpHeader), 'webp');
  assert.equal(sniffImageType(Buffer.from('<html>not an image</html>')), null);
  // เอาไฟล์ JPEG เปลี่ยนนามสกุลเป็น .png ต้องไม่ผ่าน
  assert.throws(() => assertSniffMatches(jpegHeader, 'png'), err => err.code === 'slip_type_mismatch');
  assert.throws(() => assertSniffMatches(Buffer.from('MZ executable'), 'png'), err => err.code === 'slip_not_image');
});

test('downloadSlipImage: ดาวน์โหลดแล้วตรวจไฟล์จริง ขนาดจริง และ redirect ออกนอก CDN', async () => {
  const png = await QRCode.toBuffer(makeSlipQr(), { width: 320, margin: 2 });
  const ok = await downloadSlipImage(
    { name: 'slip.png', contentType: 'image/png', size: png.length, url: CDN_URL },
    fakeFetch(png)
  );
  assert.equal(ok.type, 'png');
  assert.equal(ok.buffer.length, png.length);

  // metadata บอกเล็กแต่ไฟล์จริงใหญ่เกินเพดาน
  const huge = Buffer.alloc(MAX_SLIP_IMAGE_BYTES + 1);
  png.copy(huge);
  await assert.rejects(
    downloadSlipImage({ name: 'slip.png', contentType: 'image/png', size: 1024, url: CDN_URL }, fakeFetch(huge)),
    err => err.code === 'slip_too_large'
  );
  // เนื้อไฟล์ไม่ใช่รูปตามนามสกุล
  await assert.rejects(
    downloadSlipImage(
      { name: 'slip.png', contentType: 'image/png', size: 16, url: CDN_URL },
      fakeFetch(Buffer.from('not a real png!!'))
    ),
    err => err.code === 'slip_not_image'
  );
  // redirect ไปโฮสต์อื่น
  await assert.rejects(
    downloadSlipImage(
      { name: 'slip.png', contentType: 'image/png', size: png.length, url: CDN_URL },
      fakeFetch(png, { url: 'https://evil.example/slip.png' })
    ),
    err => err.code === 'slip_bad_url'
  );
});

test('extractSlipQr: รูป PNG สลิปถอด QR ได้และผ่านตัวตรวจสลิปเดิม', async () => {
  const rawQr = makeSlipQr();
  const png = await QRCode.toBuffer(rawQr, { width: 480, margin: 2 });
  const { rawQr: decoded, reason } = await extractSlipQr({ buffer: png, type: 'png' });
  assert.equal(reason, 'qr-decoded');
  assert.equal(decoded, rawQr);
  // ข้อความที่ถอดได้ต้องไปตัดสินด้วยระบบเดิม ไม่ใช่เชื่อรูปตรง ๆ
  const parsed = verifyThaiSlipQr(decoded);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.ref, 'SLIP20261221AABB');
});

test('extractSlipQr: JPEG ขอ CDN แปลงเป็น PNG ก่อนถอด แปลงไม่ได้คืน null ให้ตรวจมือ', async () => {
  const rawQr = makeSlipQr('SLIP20261221CCDD');
  const png = await QRCode.toBuffer(rawQr, { width: 480, margin: 2 });
  let requestedUrl = '';
  const fetchImpl = async url => {
    requestedUrl = String(url);
    return fakeFetch(png, { url: PROXY_URL })();
  };
  const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  const converted = await extractSlipQr({ buffer: jpegBytes, type: 'jpeg', proxyURL: PROXY_URL }, fetchImpl);
  assert.equal(converted.rawQr, rawQr);
  assert.match(requestedUrl, /format=png/);

  const noProxy = await extractSlipQr({ buffer: jpegBytes, type: 'jpeg', proxyURL: 'https://evil.example/x.jpg' }, fetchImpl);
  assert.equal(noProxy.rawQr, null);
  assert.equal(noProxy.reason, 'qr-decode-unavailable');
});

test('decodeQrFromPng: รูปไม่มี QR และภาพขนาดเกินเพดานคืน null ไม่ระเบิดหน่วยความจำ', async () => {
  const blank = await QRCode.toBuffer('hello', { width: 64, margin: 1 });
  assert.equal(typeof decodeQrFromPng(blank), 'string'); // QR ธรรมดาถอดได้ แต่ verifyThaiSlipQr จะปฏิเสธเอง
  assert.equal(verifyThaiSlipQr(decodeQrFromPng(blank)).ok, false);
  assert.equal(decodeQrFromPng(Buffer.from('not png')), null);
  // IHDR อ้างขนาดมหาศาล: ต้องปฏิเสธก่อนถอดรหัส
  const bomb = Buffer.alloc(32);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bomb);
  bomb.writeUInt32BE(100000, 16);
  bomb.writeUInt32BE(100000, 20);
  assert.equal(decodeQrFromPng(bomb), null);
});


test('สายจริงในแชท: รูปสลิป -> ตรวจเดิม -> จ่ายครบ -> finalize เปิดโควตา สลิปซ้ำ/ยอดผิดไม่ผ่าน', async () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-slip-chat-'));
  try {
    const botDir = path.join(rootDir, 'bot');
    fs.mkdirSync(botDir, { recursive: true });
    const store = createStoreManager(rootDir, botDir);
    const aiQuota = createAiQuotaManager(store.db);
    const finalizer = createOrderFinalizer({ db: store.db, planManager: createPlanManager(store.db), aiQuota });
    const userId = '111111111111111111';
    const guildId = '333333333333333333';
    const makeOrder = () => store.createWebOrder({
      items: [{ source: 'stock', productId: 'ai_pro_250k' }],
      contact: 'buyer',
      discordUserId: userId,
      verifiedDiscord: true,
      note: `discord-store-v2 guild:${guildId}`
    });

    // รูปสลิปจริง (QR Mini-QR) ถอดแล้วส่งให้ระบบเดิมตัดสินยอดจาก API ธนาคาร
    const order = makeOrder();
    const png = await QRCode.toBuffer(makeSlipQr('CHATSLIP0001'), { width: 480, margin: 2 });
    const { rawQr } = await extractSlipQr({ buffer: png, type: 'png' });
    process.env.SLIP_RECEIVER_NAME = 'ร้านตัวอย่าง';
    const paid = store.payOrderWithSlip(order.ref, rawQr,
      { configured: true, verified: true, amount: order.price, receiverName: 'ร้านตัวอย่าง' },
      '/uploads/slip_test.png', false);
    assert.equal(paid.pendingReview, false);
    assert.ok(['paid', 'delivered'].includes(paid.order.status));

    const fin = finalizer.finalizeOrderEntitlements(paid.order, { guildId });
    assert.equal(fin.grants.length, 1);
    assert.equal(aiQuota.getQuota(guildId).monthlyTokenLimit, 250_000);

    // สลิปใบเดิมใช้จ่ายออเดอร์ที่สองไม่ได้ (used_slips เดิม)
    const order2 = makeOrder();
    assert.throws(
      () => store.payOrderWithSlip(order2.ref, rawQr,
        { configured: true, verified: true, amount: order2.price, receiverName: 'ร้านตัวอย่าง' }, '', false),
      /สลิปนี้ใช้ไปแล้ว/
    );

    // ยอดในสลิปน้อยกว่ายอดออเดอร์: ระบบเดิมปฏิเสธ ไม่เปิดโควตาเพิ่ม
    const order3 = makeOrder();
    const png3 = await QRCode.toBuffer(makeSlipQr('CHATSLIP0003'), { width: 480, margin: 2 });
    const { rawQr: rawQr3 } = await extractSlipQr({ buffer: png3, type: 'png' });
    assert.throws(
      () => store.payOrderWithSlip(order3.ref, rawQr3,
        { configured: true, verified: true, amount: 50, receiverName: 'ร้านตัวอย่าง' }, '', false),
      /น้อยกว่ายอดที่ต้องจ่าย/
    );

    // รูปอ่าน QR ไม่ได้: รอแอดมินตรวจมือเท่านั้น finalize ไม่เปิดอะไร
    const order4 = makeOrder();
    const manual = store.payOrderWithSlip(order4.ref, '', null, '/uploads/slip_manual.jpg', true);
    assert.equal(manual.pendingReview, true);
    assert.equal(manual.order.status, 'pending_review');
    const finManual = finalizer.finalizeOrderEntitlements(manual.order, { guildId });
    assert.equal(finManual.grants.length, 0);
    assert.equal(finManual.skipped, 'not_paid');
  } finally {
    delete process.env.SLIP_RECEIVER_NAME;
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
