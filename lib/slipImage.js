// slipImage.js — รับรูปสลิปจากไฟล์แนบ Discord แล้วถอดข้อความ QR บนสลิป
// เพื่อส่งต่อให้ระบบตรวจเงินเดิม (lib/payments.js verifySlipViaApi +
// lib/store.js payOrderWithSlip) ตัดสินเท่านั้น ไฟล์นี้ไม่ตัดสินยอดเงินเอง
// และไม่ใช้ AI อ่านสลิป: อ่านเฉพาะ QR Mini-QR ด้วย jsQR แบบเดียวกับเว็บ
// (src/utils/slipQrScanner.ts) ถอด QR ไม่ได้ = ส่งรูปให้แอดมินตรวจมือ
// ผ่านทาง manualFallback เดิม ไม่มีการอนุมัติอัตโนมัติจากรูปอย่างเดียว
//
// ความปลอดภัยไฟล์แนบ:
// - รับเฉพาะ PNG/JPEG/WebP ขนาดไม่เกิน 5 MiB และ URL ต้องอยู่บน CDN ของ
//   Discord เท่านั้น (กัน SSRF จาก URL ที่ผู้ใช้ปลอม)
// - ตรวจ magic bytes จริงเทียบกับนามสกุล/Content-Type ไฟล์ปลอมนามสกุลถูกปฏิเสธ
// - PNG ตรวจขนาดภาพจาก IHDR ก่อนถอดรหัส กัน decompression bomb
// - JPEG/WebP ไม่มีตัวถอดรหัสในโปรเจกต์: ขอ Discord CDN แปลงเป็น PNG ผ่าน
//   proxyURL (?format=png) แล้วถอด QR จาก PNG นั้น แปลงไม่ได้ก็ไปตรวจมือ

import jsQR from 'jsqr';
import { PNG } from 'pngjs';

export const MAX_SLIP_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_SLIP_IMAGE_PIXELS = 16 * 1024 * 1024;
export const MAX_SLIP_IMAGE_DIMENSION = 8000;

const DISCORD_CDN_HOSTS = new Set(['cdn.discordapp.com', 'media.discordcdn.net']);
const EXT_TO_TYPE = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp' };
const TYPE_TO_EXT = { png: 'png', jpeg: 'jpg', webp: 'webp' };
const TYPE_TO_MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };

function slipError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function isDiscordCdnUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' && DISCORD_CDN_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

/**
 * ตรวจ metadata ไฟล์แนบก่อนดาวน์โหลด
 * attachment: { name, contentType, size, url, proxyURL } แบบ discord.js
 * คืน { ext, type } หรือ throw พร้อม err.code
 */
export function validateSlipAttachment(attachment) {
  const name = String(attachment?.name || '');
  const ext = (name.match(/\.([A-Za-z0-9]+)$/)?.[1] || '').toLowerCase();
  const type = EXT_TO_TYPE[ext];
  if (!type) {
    throw slipError('slip_bad_type', 'รองรับเฉพาะรูปสลิป .png .jpg หรือ .webp เท่านั้น');
  }
  const contentType = String(attachment?.contentType || '').split(';')[0].trim().toLowerCase();
  if (contentType && contentType !== TYPE_TO_MIME[type]) {
    throw slipError('slip_type_mismatch', 'ชนิดไฟล์รูปสลิปไม่ตรงกับนามสกุล กรุณาส่งรูปจากแอปธนาคารโดยตรง');
  }
  const size = Number(attachment?.size);
  if (!Number.isFinite(size) || size <= 0) {
    throw slipError('slip_empty', 'ไฟล์รูปสลิปว่างเปล่า กรุณาแนบรูปใหม่');
  }
  if (size > MAX_SLIP_IMAGE_BYTES) {
    throw slipError('slip_too_large', `รูปสลิปต้องมีขนาดไม่เกิน ${Math.floor(MAX_SLIP_IMAGE_BYTES / 1024 / 1024)} MB`);
  }
  if (!isDiscordCdnUrl(attachment?.url)) {
    throw slipError('slip_bad_url', 'ลิงก์ไฟล์แนบไม่ถูกต้อง กรุณาแนบรูปสลิปใน Discord โดยตรง');
  }
  return { ext: TYPE_TO_EXT[type], type };
}

/** ชนิดรูปจริงจาก magic bytes: 'png' | 'jpeg' | 'webp' | null */
export function sniffImageType(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** ไฟล์จริงต้องตรงชนิดที่อ้างไว้ ไม่งั้นปฏิเสธ (กันไฟล์ปลอมนามสกุล) */
export function assertSniffMatches(buffer, expectedType) {
  const sniffed = sniffImageType(buffer);
  if (!sniffed) {
    throw slipError('slip_not_image', 'ไฟล์ที่แนบไม่ใช่รูปภาพจริง กรุณาแนบรูปสลิปจากแอปธนาคาร');
  }
  if (sniffed !== expectedType) {
    throw slipError('slip_type_mismatch', 'ชนิดไฟล์รูปสลิปไม่ตรงกับนามสกุล กรุณาส่งรูปจากแอปธนาคารโดยตรง');
  }
  return sniffed;
}

async function fetchCapped(url, fetchImpl, maxBytes) {
  const resp = await fetchImpl(url, { signal: AbortSignal.timeout(15000), redirect: 'follow' });
  if (!resp.ok) throw slipError('slip_download_failed', 'ดาวน์โหลดรูปสลิปไม่สำเร็จ กรุณาแนบใหม่อีกครั้ง');
  // redirect ออกนอก CDN ของ Discord ไม่รับ (กัน SSRF ชั้นสอง)
  if (resp.url && !isDiscordCdnUrl(resp.url)) {
    throw slipError('slip_bad_url', 'ลิงก์ไฟล์แนบไม่ถูกต้อง กรุณาแนบรูปสลิปใน Discord โดยตรง');
  }
  const declared = Number(resp.headers?.get?.('content-length') || 0);
  if (declared > maxBytes) {
    throw slipError('slip_too_large', `รูปสลิปต้องมีขนาดไม่เกิน ${Math.floor(maxBytes / 1024 / 1024)} MB`);
  }
  const buffer = Buffer.from(await resp.arrayBuffer());
  if (!buffer.length) throw slipError('slip_empty', 'ไฟล์รูปสลิปว่างเปล่า กรุณาแนบรูปใหม่');
  if (buffer.length > maxBytes) {
    throw slipError('slip_too_large', `รูปสลิปต้องมีขนาดไม่เกิน ${Math.floor(maxBytes / 1024 / 1024)} MB`);
  }
  return buffer;
}

/**
 * ดาวน์โหลดรูปสลิปจากไฟล์แนบ Discord พร้อมตรวจทุกชั้น
 * คืน { buffer, ext, type }
 */
export async function downloadSlipImage(attachment, fetchImpl = fetch) {
  const { ext, type } = validateSlipAttachment(attachment);
  const buffer = await fetchCapped(String(attachment.url), fetchImpl, MAX_SLIP_IMAGE_BYTES);
  assertSniffMatches(buffer, type);
  return { buffer, ext, type };
}

/** ถอดข้อความ QR จาก PNG buffer — คืน string หรือ null ถ้าไม่พบ/ภาพใหญ่เกิน */
export function decodeQrFromPng(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (sniffImageType(buf) !== 'png' || buf.length < 24) return null;
  // IHDR: width/height อยู่ที่ offset 16/20 — เช็กก่อนถอดรหัสกันภาพระเบิดหน่วยความจำ
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (!width || !height || width > MAX_SLIP_IMAGE_DIMENSION || height > MAX_SLIP_IMAGE_DIMENSION
    || width * height > MAX_SLIP_IMAGE_PIXELS) return null;
  let png;
  try {
    png = PNG.sync.read(buf);
  } catch {
    return null;
  }
  const hit = jsQR(new Uint8ClampedArray(png.data), png.width, png.height, { inversionAttempts: 'attemptBoth' });
  const text = String(hit?.data || '').trim();
  return text || null;
}

/**
 * ถอด QR จากรูปสลิปที่ดาวน์โหลดแล้ว
 * PNG ถอดตรง ๆ ส่วน JPEG/WebP ขอ Discord CDN แปลงเป็น PNG ผ่าน proxyURL
 * คืน { rawQr, reason } — rawQr เป็น null แปลว่าต้องให้แอดมินตรวจรูปมือ
 */
export async function extractSlipQr({ buffer, type, proxyURL = '' } = {}, fetchImpl = fetch) {
  if (type === 'png') {
    const rawQr = decodeQrFromPng(buffer);
    return { rawQr, reason: rawQr ? 'qr-decoded' : 'qr-not-found' };
  }
  if (isDiscordCdnUrl(proxyURL)) {
    try {
      const url = new URL(String(proxyURL));
      url.searchParams.set('format', 'png');
      url.searchParams.set('width', '1600');
      const pngBuffer = await fetchCapped(url.toString(), fetchImpl, MAX_SLIP_IMAGE_BYTES);
      if (sniffImageType(pngBuffer) === 'png') {
        const rawQr = decodeQrFromPng(pngBuffer);
        if (rawQr) return { rawQr, reason: 'qr-decoded-via-cdn' };
      }
    } catch {
      // แปลงรูปไม่สำเร็จไม่ใช่ความผิดผู้ใช้ — ตกไปตรวจมือด้านล่าง
    }
  }
  return { rawQr: null, reason: 'qr-decode-unavailable' };
}
