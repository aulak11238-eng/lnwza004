// slipStorage.js — เก็บรูปสลิปไว้นอกโฟลเดอร์สาธารณะ เสิร์ฟเฉพาะคนมีสิทธิ์
//
// เดิมรูปสลิปอยู่ public/uploads แล้ว express.static เสิร์ฟให้ทุกคนที่มีลิงก์
// ตอนนี้ไฟล์จริงอยู่โฟลเดอร์ private (bot/XM_DATA/private-slips) และ URL ที่
// เก็บในออเดอร์เป็น /api/private/slips/<ชื่อไฟล์> ซึ่ง server ตรวจสิทธิ์ทุกครั้ง
// (แอดมินสิทธิ์ orders / เจ้าของออเดอร์ / ผู้รับของขวัญ / รหัสลับใบเสร็จ)
// ไฟล์นี้ไม่ตัดสินยอดเงิน แค่ดูแลที่เก็บ ชื่อไฟล์ และการย้ายไฟล์เดิม

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sniffImageType, MAX_SLIP_IMAGE_BYTES } from './slipImage.js';

export const PRIVATE_SLIP_URL_PREFIX = '/api/private/slips/';
export const LEGACY_SLIP_URL_PREFIX = '/uploads/';

// gif รับเฉพาะไฟล์เดิมที่เคยอัปโหลดไว้ (สลิปใหม่จากเว็บ/บอทเป็น png/jpg/webp)
const EXT_TO_TYPE = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp', gif: 'gif' };
const TYPE_TO_MIME = {
  png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif'
};
// ชื่อไฟล์ชั้นเดียวเท่านั้น: ไม่มี / \ .. % ช่องว่าง หรือจุดนำหน้า (กัน path traversal)
const SAFE_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}\.(png|jpe?g|webp|gif)$/i;

function slipStorageError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

export function isSafeSlipFilename(name) {
  const clean = String(name || '');
  return SAFE_FILENAME_RE.test(clean) && !clean.includes('..');
}

export function slipMimeForFilename(name) {
  const ext = String(name || '').match(/\.([A-Za-z0-9]+)$/)?.[1]?.toLowerCase() || '';
  return TYPE_TO_MIME[EXT_TO_TYPE[ext]] || 'application/octet-stream';
}

export function privateSlipUrl(filename) {
  return isSafeSlipFilename(filename) ? `${PRIVATE_SLIP_URL_PREFIX}${filename}` : '';
}

/**
 * แยก URL รูปสลิปที่เก็บในออเดอร์ คืน { kind: 'private'|'legacy', filename }
 * หรือ null ถ้าไม่ใช่รูปสลิปของร้าน (ลิงก์นอก, traversal, query string ฯลฯ)
 */
export function parseSlipImageUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  for (const [prefix, kind] of [[PRIVATE_SLIP_URL_PREFIX, 'private'], [LEGACY_SLIP_URL_PREFIX, 'legacy']]) {
    if (clean.startsWith(prefix)) {
      const filename = clean.slice(prefix.length);
      return isSafeSlipFilename(filename) ? { kind, filename } : null;
    }
  }
  return null;
}

/** ชนิดรูปจริงจาก magic bytes รวม gif (ไฟล์เดิม) — 'png'|'jpeg'|'webp'|'gif'|null */
export function sniffStoredImageType(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const head = buf.toString('ascii', 0, 6);
  if (head === 'GIF87a' || head === 'GIF89a') return 'gif';
  return sniffImageType(buf);
}

/**
 * ตรวจไฟล์สลิปก่อนเก็บ: ขนาดไม่เกินเพดานเดิม ชนิดจริงตรงนามสกุลที่อ้าง
 * คืน { ext, type } หรือ throw พร้อม err.code
 */
export function validateSlipUpload(buffer, declaredExt) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const ext = String(declaredExt || '').toLowerCase().replace(/^\./, '');
  const type = EXT_TO_TYPE[ext];
  if (!type || type === 'gif') {
    throw slipStorageError('slip_bad_type', 'รองรับเฉพาะรูปสลิป .png .jpg หรือ .webp เท่านั้น');
  }
  if (!buf.length) throw slipStorageError('slip_empty', 'ไฟล์รูปสลิปว่างเปล่า กรุณาแนบรูปใหม่');
  if (buf.length > MAX_SLIP_IMAGE_BYTES) {
    throw slipStorageError('slip_too_large', `รูปสลิปต้องมีขนาดไม่เกิน ${Math.floor(MAX_SLIP_IMAGE_BYTES / 1024 / 1024)} MB`);
  }
  const sniffed = sniffStoredImageType(buf);
  if (!sniffed) throw slipStorageError('slip_not_image', 'ไฟล์ที่แนบไม่ใช่รูปภาพจริง กรุณาแนบรูปสลิปจากแอปธนาคาร');
  if (sniffed !== type) {
    throw slipStorageError('slip_type_mismatch', 'ชนิดไฟล์รูปสลิปไม่ตรงกับนามสกุล กรุณาส่งรูปจากแอปธนาคารโดยตรง');
  }
  return { ext: type === 'jpeg' ? 'jpg' : ext, type };
}

/** ชื่อไฟล์สลิปใหม่ สุ่ม 128 บิต เดาจากเวลา/เลขออเดอร์ไม่ได้ */
export function newSlipFilename(ext, nowMs = Date.now()) {
  const cleanExt = String(ext || '').toLowerCase().replace(/^\./, '');
  if (!EXT_TO_TYPE[cleanExt] || cleanExt === 'gif') {
    throw slipStorageError('slip_bad_type', 'รองรับเฉพาะรูปสลิป .png .jpg หรือ .webp เท่านั้น');
  }
  return `slip_${nowMs}_${crypto.randomBytes(16).toString('hex')}.${cleanExt === 'jpeg' ? 'jpg' : cleanExt}`;
}

/** เก็บรูปสลิปลงโฟลเดอร์ private คืน { filename, url, sizeBytes } */
export function savePrivateSlip({ privateDir, buffer, declaredExt } = {}) {
  const { ext } = validateSlipUpload(buffer, declaredExt);
  fs.mkdirSync(privateDir, { recursive: true });
  const filename = newSlipFilename(ext);
  // wx = ไม่เขียนทับไฟล์เดิมเด็ดขาด ชื่อชน (แทบเป็นไปไม่ได้) ให้ error ชัด ๆ
  fs.writeFileSync(path.join(privateDir, filename), buffer, { flag: 'wx', mode: 0o600 });
  return { filename, url: privateSlipUrl(filename), sizeBytes: buffer.length };
}

/**
 * หา path จริงของสลิปในโฟลเดอร์ private คืน null ถ้าชื่อไม่ปลอดภัย
 * ไฟล์ไม่มี หรือเป็น symlink (กันชี้ออกนอกโฟลเดอร์)
 */
export function resolvePrivateSlipPath(privateDir, filename) {
  if (!isSafeSlipFilename(filename)) return null;
  const fp = path.join(privateDir, filename);
  try {
    const st = fs.lstatSync(fp);
    if (!st.isFile() || st.isSymbolicLink()) return null;
  } catch {
    return null;
  }
  return fp;
}

function sha256File(fp) {
  return crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex');
}

/**
 * ย้ายสลิปเดิมจากโฟลเดอร์สาธารณะเข้า private แบบไม่ทำข้อมูลหาย:
 * คัดลอกก่อน ตรวจ hash ตรงกัน แล้วค่อยลบตัวสาธารณะ
 * ชื่อชนกับไฟล์เดิมเนื้อหาต่างกัน = เก็บเป็นชื่อใหม่ ไม่เขียนทับทั้งสองฝั่ง
 * คืน { ok, filename, url, moved } หรือ { ok:false, code:'missing'|'unsafe' }
 */
export function moveLegacySlipToPrivate({ publicDir, privateDir, filename } = {}) {
  if (!isSafeSlipFilename(filename)) return { ok: false, code: 'unsafe' };
  const src = path.join(publicDir, filename);
  let srcStat;
  try {
    srcStat = fs.lstatSync(src);
  } catch {
    return { ok: false, code: 'missing' };
  }
  if (!srcStat.isFile() || srcStat.isSymbolicLink()) return { ok: false, code: 'unsafe' };
  fs.mkdirSync(privateDir, { recursive: true });
  const srcHash = sha256File(src);
  let destName = filename;
  let dest = path.join(privateDir, destName);
  if (fs.existsSync(dest)) {
    if (sha256File(dest) === srcHash) {
      // ตัว private มีอยู่แล้วเนื้อหาเดียวกัน (ย้ายค้างกลางทางรอบก่อน) ลบตัวสาธารณะได้
      fs.unlinkSync(src);
      return { ok: true, filename: destName, url: privateSlipUrl(destName), moved: true, deduped: true };
    }
    const ext = filename.match(/\.([A-Za-z0-9]+)$/)[1].toLowerCase();
    destName = newSlipFilename(ext === 'gif' ? 'png' : ext).replace(/\.png$/, `.${ext}`);
    dest = path.join(privateDir, destName);
  }
  fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
  try { fs.chmodSync(dest, 0o600); } catch {}
  if (sha256File(dest) !== srcHash) {
    // คัดลอกเพี้ยน: เก็บตัวสาธารณะไว้ ลบตัวที่เพี้ยนทิ้ง รายงานว่าย้ายไม่ได้
    try { fs.unlinkSync(dest); } catch {}
    return { ok: false, code: 'copy_mismatch' };
  }
  fs.unlinkSync(src);
  return { ok: true, filename: destName, url: privateSlipUrl(destName), moved: true };
}

/**
 * ย้ายสลิปเดิมทั้งหมดเข้า private (เรียกตอนบูตเซิร์ฟเวอร์ ทำซ้ำได้ปลอดภัย):
 * - URL ที่ออเดอร์อ้างถึงแบบ /uploads/... ย้ายแล้วเรียก updateReference(เดิม, ใหม่)
 *   ให้ชั้นที่ถือ DB อัปเดตแถวเอง ไฟล์หาย/ย้ายไม่ได้ = ไม่แตะ DB รายงานใน missing/failed
 * - ไฟล์ slip_* ที่ค้างในโฟลเดอร์สาธารณะแต่ไม่มีออเดอร์อ้าง (จากบอท) ย้ายด้วย
 *   แต่เฉพาะเมื่อผู้เรียกส่ง referencedUrls เป็น array มาเป็นหลักฐานว่า
 *   สแกนออเดอร์ครบแล้วจริง ไม่ส่งมา (undefined) = ยังสรุปไม่ได้ว่าเป็นกำพร้า
 *   จึงไม่กวาด รายงานจำนวนไว้ใน orphansSkippedNoEvidence แทน
 * - ไฟล์อื่นใน uploads (รูปสินค้า/แบนเนอร์) ไม่แตะ และไม่มีการลบถาวร
 *   ตัวสาธารณะถูกลบก็ต่อเมื่อตัว private คัดลอกครบและ hash ตรงแล้วเท่านั้น
 */
export function migrateLegacySlips({ publicDir, privateDir, referencedUrls, updateReference = null } = {}) {
  const hasReferenceEvidence = Array.isArray(referencedUrls);
  const summary = {
    moved: 0, updated: 0, orphansMoved: 0, orphansSkippedNoEvidence: 0,
    missing: [], failed: [], alreadyPrivate: 0
  };
  const handled = new Set();
  for (const rawUrl of Array.isArray(referencedUrls) ? referencedUrls : []) {
    const parsed = parseSlipImageUrl(rawUrl);
    if (!parsed) continue;
    if (parsed.kind === 'private') { summary.alreadyPrivate += 1; continue; }
    if (handled.has(parsed.filename)) continue;
    handled.add(parsed.filename);
    const out = moveLegacySlipToPrivate({ publicDir, privateDir, filename: parsed.filename });
    if (out.ok) {
      summary.moved += 1;
      if (typeof updateReference === 'function') {
        updateReference(String(rawUrl), out.url);
        summary.updated += 1;
      }
    } else if (out.code === 'missing') {
      summary.missing.push(parsed.filename);
    } else {
      summary.failed.push(parsed.filename);
    }
  }
  let names = [];
  try { names = fs.readdirSync(publicDir); } catch { names = []; }
  for (const name of names) {
    if (!name.startsWith('slip_') || handled.has(name) || !isSafeSlipFilename(name)) continue;
    if (!hasReferenceEvidence) {
      summary.orphansSkippedNoEvidence += 1;
      continue;
    }
    const out = moveLegacySlipToPrivate({ publicDir, privateDir, filename: name });
    if (out.ok) summary.orphansMoved += 1;
    else if (out.code !== 'missing') summary.failed.push(name);
  }
  return summary;
}

export const SLIP_VIEW_LINK_TTL_MS = 15 * 60 * 1000;

/**
 * ลิงก์ดูสลิปแบบเซ็นชื่อหมดอายุ สำหรับหน้าแอดมินที่ <img> ส่ง Bearer header ไม่ได้
 * token ผูกกับชื่อไฟล์ไฟล์เดียว หมดอายุแล้วใช้ไม่ได้ เซิร์ฟเวอร์ออกให้เฉพาะ
 * endpoint แอดมินสิทธิ์ orders เท่านั้น ไม่เก็บ token ลง DB
 */
export function signSlipViewToken(filename, secret, expiresAtMs) {
  if (!isSafeSlipFilename(filename) || !secret) return '';
  const exp = Math.floor(Number(expiresAtMs) || 0);
  const sig = crypto.createHmac('sha256', String(secret)).update(`${filename}.${exp}`).digest('hex');
  return `${exp}.${sig}`;
}

export function verifySlipViewToken(filename, token, secret, nowMs = Date.now()) {
  if (!isSafeSlipFilename(filename) || !secret) return false;
  const [expRaw, sig] = String(token || '').split('.');
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp <= nowMs || !sig) return false;
  const expected = crypto.createHmac('sha256', String(secret)).update(`${filename}.${Math.floor(exp)}`).digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** เติม token หมดอายุให้ URL สลิป private (URL อื่นคืนเดิม) */
export function signedPrivateSlipUrl(rawUrl, secret, nowMs = Date.now(), ttlMs = SLIP_VIEW_LINK_TTL_MS) {
  const parsed = parseSlipImageUrl(rawUrl);
  if (!parsed || parsed.kind !== 'private') return String(rawUrl || '');
  const token = signSlipViewToken(parsed.filename, secret, nowMs + ttlMs);
  return token ? `${privateSlipUrl(parsed.filename)}?t=${token}` : privateSlipUrl(parsed.filename);
}

function secretMatches(candidate, expected) {
  const a = Buffer.from(String(candidate || ''));
  const b = Buffer.from(String(expected || ''));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * ใครดูรูปสลิปได้บ้าง ตรวจทุกครั้งที่เสิร์ฟ ไม่มีลิงก์สาธารณะถาวร:
 * - แอดมินที่เข้าสู่ระบบและมีสิทธิ์ orders (เจ้าของร้านได้เสมอ)
 * - เจ้าของออเดอร์ / ผู้รับของขวัญ (session Discord ตรง discordUserId/giftDiscordId)
 * - คนมีรหัสลับใบเสร็จของออเดอร์นั้น
 * แขกไม่มีตัวตน = 401, มีตัวตนแต่ไม่ใช่เจ้าของ/ไม่มีสิทธิ์ = 403
 */
export function canViewSlip({ actor = null, sessionUserId = '', order = null, receiptSecret = '', signedLinkValid = false } = {}) {
  if (signedLinkValid) return { ok: true, via: 'signed_link' };
  const uid = String(sessionUserId || '');
  const isAdmin = Boolean(actor?.authenticated
    && (actor.isOwner || (Array.isArray(actor.permissions) && actor.permissions.includes('orders'))));
  if (isAdmin) return { ok: true, via: 'admin' };
  if (order && uid && (uid === String(order.discordUserId || '') || uid === String(order.giftDiscordId || ''))) {
    return { ok: true, via: 'owner' };
  }
  if (order && secretMatches(receiptSecret, order.receiptSecret)) {
    return { ok: true, via: 'receipt_secret' };
  }
  const hasIdentity = Boolean(actor?.authenticated || uid || String(receiptSecret || ''));
  return { ok: false, status: hasIdentity ? 403 : 401 };
}
