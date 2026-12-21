// claimProofStorage.js — เก็บรูปหลักฐานเคลมประกันไว้นอกโฟลเดอร์สาธารณะ
//
// เดิมรูปหลักฐานเคลมอัปโหลดเข้า public/uploads เหมือนรูปทั่วไป ใครมีลิงก์ก็เปิดดูได้
// ตอนนี้ไฟล์จริงอยู่โฟลเดอร์ private (bot/XM_DATA/private-claim-proofs) และ URL ที่
// เก็บในคำขอเคลมเป็น /api/private/claim-proofs/<ชื่อไฟล์> ซึ่ง server ตรวจสิทธิ์
// ทุกครั้ง (แอดมินสิทธิ์ claims / เจ้าของเคลม / เจ้าของออเดอร์ / รหัสลับใบเสร็จ /
// ลิงก์เซ็นชื่อหมดอายุสั้น) รูปแบบเดียวกับรูปสลิปใน lib/slipStorage.js
// ไฟล์นี้ไม่ตัดสินผลเคลม แค่ดูแลที่เก็บ ชื่อไฟล์ สิทธิ์ดู และการย้ายไฟล์เดิม

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sniffStoredImageType, slipMimeForFilename } from './slipStorage.js';

export const PRIVATE_CLAIM_PROOF_URL_PREFIX = '/api/private/claim-proofs/';
export const LEGACY_CLAIM_PROOF_URL_PREFIX = '/uploads/';
// เพดานเดียวกับ endpoint อัปโหลดรูปของเว็บ (3 MB)
export const MAX_CLAIM_PROOF_BYTES = 3 * 1024 * 1024;

const EXT_TO_TYPE = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp', gif: 'gif' };
// ชื่อไฟล์ชั้นเดียวเท่านั้น: ไม่มี / \ .. % ช่องว่าง หรือจุดนำหน้า (กัน path traversal)
const SAFE_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}\.(png|jpe?g|webp|gif)$/i;

function claimProofError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

export function isSafeClaimProofFilename(name) {
  const clean = String(name || '');
  return SAFE_FILENAME_RE.test(clean) && !clean.includes('..');
}

export function claimProofMimeForFilename(name) {
  return slipMimeForFilename(name);
}

export function privateClaimProofUrl(filename) {
  return isSafeClaimProofFilename(filename) ? `${PRIVATE_CLAIM_PROOF_URL_PREFIX}${filename}` : '';
}

/**
 * แยก URL รูปหลักฐานเคลมที่เก็บในคำขอเคลม คืน { kind: 'private'|'legacy', filename }
 * หรือ null ถ้าไม่ใช่รูปหลักฐานของร้าน (ลิงก์นอก, traversal, query string ฯลฯ)
 */
export function parseClaimProofUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  for (const [prefix, kind] of [[PRIVATE_CLAIM_PROOF_URL_PREFIX, 'private'], [LEGACY_CLAIM_PROOF_URL_PREFIX, 'legacy']]) {
    if (clean.startsWith(prefix)) {
      const filename = clean.slice(prefix.length);
      return isSafeClaimProofFilename(filename) ? { kind, filename } : null;
    }
  }
  return null;
}

/**
 * ตรวจไฟล์หลักฐานก่อนเก็บ: ขนาดไม่เกินเพดาน ชนิดจริงจากเนื้อไฟล์ตรงนามสกุลที่อ้าง
 * คืน { ext, type } หรือ throw พร้อม err.code
 */
export function validateClaimProofUpload(buffer, declaredExt) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const ext = String(declaredExt || '').toLowerCase().replace(/^\./, '');
  const type = EXT_TO_TYPE[ext];
  if (!type) {
    throw claimProofError('claim_proof_bad_type', 'รองรับเฉพาะรูปหลักฐาน .png .jpg .webp หรือ .gif เท่านั้น');
  }
  if (!buf.length) throw claimProofError('claim_proof_empty', 'ไฟล์รูปหลักฐานว่างเปล่า กรุณาแนบรูปใหม่');
  if (buf.length > MAX_CLAIM_PROOF_BYTES) {
    throw claimProofError('claim_proof_too_large', `รูปหลักฐานต้องมีขนาดไม่เกิน ${Math.floor(MAX_CLAIM_PROOF_BYTES / 1024 / 1024)} MB`);
  }
  const sniffed = sniffStoredImageType(buf);
  if (!sniffed) throw claimProofError('claim_proof_not_image', 'ไฟล์ที่แนบไม่ใช่รูปภาพจริง กรุณาแนบภาพหลักฐานใหม่');
  if (sniffed !== type) {
    throw claimProofError('claim_proof_type_mismatch', 'ชนิดไฟล์รูปหลักฐานไม่ตรงกับนามสกุล กรุณาแนบภาพต้นฉบับโดยตรง');
  }
  return { ext: type === 'jpeg' ? 'jpg' : ext, type };
}

/** ชื่อไฟล์หลักฐานใหม่ สุ่ม 128 บิต เดาจากเวลา/เลขเคลมไม่ได้ */
export function newClaimProofFilename(ext, nowMs = Date.now()) {
  const cleanExt = String(ext || '').toLowerCase().replace(/^\./, '');
  if (!EXT_TO_TYPE[cleanExt]) {
    throw claimProofError('claim_proof_bad_type', 'รองรับเฉพาะรูปหลักฐาน .png .jpg .webp หรือ .gif เท่านั้น');
  }
  return `claim_${nowMs}_${crypto.randomBytes(16).toString('hex')}.${cleanExt === 'jpeg' ? 'jpg' : cleanExt}`;
}

/** เก็บรูปหลักฐานลงโฟลเดอร์ private คืน { filename, url, sizeBytes } */
export function savePrivateClaimProof({ privateDir, buffer, declaredExt } = {}) {
  const { ext } = validateClaimProofUpload(buffer, declaredExt);
  fs.mkdirSync(privateDir, { recursive: true });
  const filename = newClaimProofFilename(ext);
  // wx = ไม่เขียนทับไฟล์เดิมเด็ดขาด ชื่อชน (แทบเป็นไปไม่ได้) ให้ error ชัด ๆ
  fs.writeFileSync(path.join(privateDir, filename), buffer, { flag: 'wx', mode: 0o600 });
  return { filename, url: privateClaimProofUrl(filename), sizeBytes: buffer.length };
}

/**
 * หา path จริงของหลักฐานในโฟลเดอร์ private คืน null ถ้าชื่อไม่ปลอดภัย
 * ไฟล์ไม่มี หรือเป็น symlink (กันชี้ออกนอกโฟลเดอร์)
 */
export function resolvePrivateClaimProofPath(privateDir, filename) {
  if (!isSafeClaimProofFilename(filename)) return null;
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
 * ย้ายหลักฐานเดิมจากโฟลเดอร์สาธารณะเข้า private แบบไม่ทำข้อมูลหาย:
 * คัดลอกก่อน ตรวจ hash ตรงกัน แล้วค่อยลบตัวสาธารณะ
 * ชื่อชนกับไฟล์เดิมเนื้อหาต่างกัน = เก็บเป็นชื่อใหม่ ไม่เขียนทับทั้งสองฝั่ง
 * คืน { ok, filename, url, moved } หรือ { ok:false, code:'missing'|'unsafe' }
 */
export function moveLegacyClaimProofToPrivate({ publicDir, privateDir, filename } = {}) {
  if (!isSafeClaimProofFilename(filename)) return { ok: false, code: 'unsafe' };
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
      return { ok: true, filename: destName, url: privateClaimProofUrl(destName), moved: true, deduped: true };
    }
    const ext = filename.match(/\.([A-Za-z0-9]+)$/)[1].toLowerCase();
    destName = newClaimProofFilename(ext);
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
  return { ok: true, filename: destName, url: privateClaimProofUrl(destName), moved: true };
}

/**
 * ย้ายหลักฐานเดิมที่คำขอเคลมอ้างถึงเข้า private (เรียกตอนบูตเซิร์ฟเวอร์ ทำซ้ำได้ปลอดภัย):
 * URL แบบ /uploads/... ย้ายแล้วเรียก updateReference(เดิม, ใหม่) ให้ชั้นที่ถือ DB
 * อัปเดตแถวเอง ไฟล์หาย/ย้ายไม่ได้ = ไม่แตะ DB รายงานใน missing/failed
 * ไม่กวาดไฟล์กำพร้าใน uploads เพราะชื่อไฟล์เดิม (meovv_*) แยกจากรูปสินค้าไม่ได้
 * กวาดมั่วจะย้ายรูปสินค้าที่ต้องสาธารณะไปด้วย
 */
export function migrateLegacyClaimProofs({ publicDir, privateDir, referencedUrls = [], updateReference = null } = {}) {
  const summary = { moved: 0, updated: 0, missing: [], failed: [], alreadyPrivate: 0 };
  const handled = new Set();
  for (const rawUrl of Array.isArray(referencedUrls) ? referencedUrls : []) {
    const parsed = parseClaimProofUrl(rawUrl);
    if (!parsed) continue;
    if (parsed.kind === 'private') { summary.alreadyPrivate += 1; continue; }
    if (handled.has(parsed.filename)) continue;
    handled.add(parsed.filename);
    const out = moveLegacyClaimProofToPrivate({ publicDir, privateDir, filename: parsed.filename });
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
  return summary;
}

export const CLAIM_PROOF_VIEW_LINK_TTL_MS = 15 * 60 * 1000;

// เซ็นชื่อแยกโดเมนจากลิงก์สลิป โทเคนสลิปเอามาเปิดหลักฐานเคลมไม่ได้แม้ใช้กุญแจเดียวกัน
function signPayload(filename, exp) {
  return `claim-proof:${filename}.${exp}`;
}

/**
 * ลิงก์ดูหลักฐานแบบเซ็นชื่อหมดอายุ สำหรับหน้าแอดมินที่ <img> ส่ง Bearer header ไม่ได้
 * token ผูกกับชื่อไฟล์ไฟล์เดียว หมดอายุแล้วใช้ไม่ได้ เซิร์ฟเวอร์ออกให้เฉพาะ
 * endpoint แอดมินสิทธิ์ claims เท่านั้น ไม่เก็บ token ลง DB
 */
export function signClaimProofViewToken(filename, secret, expiresAtMs) {
  if (!isSafeClaimProofFilename(filename) || !secret) return '';
  const exp = Math.floor(Number(expiresAtMs) || 0);
  const sig = crypto.createHmac('sha256', String(secret)).update(signPayload(filename, exp)).digest('hex');
  return `${exp}.${sig}`;
}

export function verifyClaimProofViewToken(filename, token, secret, nowMs = Date.now()) {
  if (!isSafeClaimProofFilename(filename) || !secret) return false;
  const [expRaw, sig] = String(token || '').split('.');
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp <= nowMs || !sig) return false;
  const expected = crypto.createHmac('sha256', String(secret)).update(signPayload(filename, Math.floor(exp))).digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** เติม token หมดอายุให้ URL หลักฐาน private (URL อื่นคืนเดิม) */
export function signedPrivateClaimProofUrl(rawUrl, secret, nowMs = Date.now(), ttlMs = CLAIM_PROOF_VIEW_LINK_TTL_MS) {
  const parsed = parseClaimProofUrl(rawUrl);
  if (!parsed || parsed.kind !== 'private') return String(rawUrl || '');
  const token = signClaimProofViewToken(parsed.filename, secret, nowMs + ttlMs);
  return token ? `${privateClaimProofUrl(parsed.filename)}?t=${token}` : privateClaimProofUrl(parsed.filename);
}

function secretMatches(candidate, expected) {
  const a = Buffer.from(String(candidate || ''));
  const b = Buffer.from(String(expected || ''));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * ใครดูรูปหลักฐานเคลมได้บ้าง ตรวจทุกครั้งที่เสิร์ฟ ไม่มีลิงก์สาธารณะถาวร:
 * - แอดมินที่เข้าสู่ระบบและมีสิทธิ์ claims (เจ้าของร้านได้เสมอ)
 * - เจ้าของเคลม / เจ้าของออเดอร์ / ผู้รับของขวัญ (session Discord ตรงกัน)
 * - คนมีรหัสลับใบเสร็จของออเดอร์นั้น
 * แขกไม่มีตัวตน = 401, มีตัวตนแต่ไม่ใช่เจ้าของ/ไม่มีสิทธิ์ = 403
 */
export function canViewClaimProof({ actor = null, sessionUserId = '', claim = null, order = null, receiptSecret = '', signedLinkValid = false } = {}) {
  if (signedLinkValid) return { ok: true, via: 'signed_link' };
  const uid = String(sessionUserId || '');
  const isAdmin = Boolean(actor?.authenticated
    && (actor.isOwner || (Array.isArray(actor.permissions) && actor.permissions.includes('claims'))));
  if (isAdmin) return { ok: true, via: 'admin' };
  if (uid && claim && uid === String(claim.discordUserId || '')) {
    return { ok: true, via: 'claim_owner' };
  }
  if (uid && order && (uid === String(order.discordUserId || '') || uid === String(order.giftDiscordId || ''))) {
    return { ok: true, via: 'order_owner' };
  }
  if (order && secretMatches(receiptSecret, order.receiptSecret)) {
    return { ok: true, via: 'receipt_secret' };
  }
  const hasIdentity = Boolean(actor?.authenticated || uid || String(receiptSecret || ''));
  return { ok: false, status: hasIdentity ? 403 : 401 };
}
