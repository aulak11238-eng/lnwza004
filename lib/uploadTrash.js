// ล้างรูปอัปโหลดเก่าแบบเลิกทำได้จริง: ย้ายไฟล์ไปถังพัก (นอก public ไม่ถูกเสิร์ฟ)
// พร้อม manifest แทนการ unlink ถาวร เลิกทำ = ย้ายกลับที่เดิมเป๊ะ
// ไฟล์ชื่อชนกับไฟล์ใหม่ที่อัปโหลดทับระหว่างนั้นจะไม่เขียนทับ รายงานเป็น conflict
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const BATCH_ID_RE = /^[a-z0-9][a-z0-9-]{7,63}$/;
const MANIFEST = 'manifest.json';

function batchDir(trashDir, batchId) {
  if (!BATCH_ID_RE.test(String(batchId || ''))) return null;
  return path.join(trashDir, String(batchId));
}

function readManifest(dir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeManifest(dir, manifest) {
  const tmp = path.join(dir, `${MANIFEST}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2));
  fs.renameSync(tmp, path.join(dir, MANIFEST));
}

// ย้ายไฟล์เก่ากว่า cutoffMs ไปถังพัก คืน batchId ไว้เลิกทำ
// เขียน manifest ก่อนย้าย: ตายกลางทางไฟล์ที่ย้ายไปแล้วยังตามคืนได้จาก manifest
export function cleanupOldUploads({ uploadsDir, trashDir, cutoffMs, nowMs = Date.now() } = {}) {
  const batchId = `up-${nowMs.toString(36)}-${crypto.randomBytes(6).toString('hex')}`;
  const dir = batchDir(trashDir, batchId);
  const files = [];
  let names = [];
  try { names = fs.readdirSync(uploadsDir); } catch { names = []; }
  for (const file of names) {
    if (file === MANIFEST) continue;
    const fp = path.join(uploadsDir, file);
    try {
      const st = fs.statSync(fp);
      if (st.isFile() && st.mtimeMs < cutoffMs) {
        files.push({ name: file, sizeBytes: st.size, mtimeMs: st.mtimeMs });
      }
    } catch { /* ไฟล์หายระหว่างสแกน ข้าม */ }
  }
  if (!files.length) return { ok: true, removed: 0, batchId: null, files: [] };
  fs.mkdirSync(dir, { recursive: true });
  const manifest = {
    batchId,
    createdAt: new Date(nowMs).toISOString(),
    cutoffMs,
    status: 'moving', // moving -> trashed -> restored
    files
  };
  writeManifest(dir, manifest);
  let removed = 0;
  for (const f of files) {
    try {
      fs.renameSync(path.join(uploadsDir, f.name), path.join(dir, f.name));
      removed += 1;
    } catch { /* ย้ายไม่ได้ ไฟล์ยังอยู่เดิม ไม่นับ */ }
  }
  manifest.status = 'trashed';
  manifest.removed = removed;
  writeManifest(dir, manifest);
  return { ok: true, removed, batchId, files: files.map(f => f.name) };
}

// เลิกทำล้างรูป: ย้ายไฟล์ใน batch กลับ uploads เดิม คง mtime เดิม
// กดซ้ำหลังคืนแล้ว = alreadyRestored ไม่ย้ายซ้ำ/ไม่ทับไฟล์ใหม่
export function restoreUploadCleanup({ uploadsDir, trashDir, batchId } = {}) {
  const dir = batchDir(trashDir, batchId);
  if (!dir) return { ok: false, error: 'รหัสชุดล้างรูปไม่ถูกต้อง' };
  const manifest = readManifest(dir);
  if (!manifest) return { ok: false, error: 'ไม่พบชุดไฟล์ที่ล้างไว้สำหรับคืนค่า' };
  if (manifest.status === 'restored') {
    return { ok: true, restored: 0, conflicts: [], alreadyRestored: true };
  }
  fs.mkdirSync(uploadsDir, { recursive: true });
  let restored = 0;
  const conflicts = [];
  for (const f of Array.isArray(manifest.files) ? manifest.files : []) {
    const name = path.basename(String(f?.name || ''));
    if (!name || name === MANIFEST) continue;
    const src = path.join(dir, name);
    const dest = path.join(uploadsDir, name);
    if (!fs.existsSync(src)) continue; // ไม่ได้ย้ายไปตั้งแต่แรก/คืนไปแล้ว
    if (fs.existsSync(dest)) {
      conflicts.push(name); // มีไฟล์ใหม่ชื่อเดียวกัน ไม่เขียนทับ เก็บไว้ในถังพัก
      continue;
    }
    fs.renameSync(src, dest);
    if (Number(f.mtimeMs) > 0) {
      const when = new Date(Number(f.mtimeMs));
      try { fs.utimesSync(dest, when, when); } catch {}
    }
    restored += 1;
  }
  if (!conflicts.length) {
    manifest.status = 'restored';
    manifest.restoredAt = new Date().toISOString();
    writeManifest(dir, manifest);
  }
  return { ok: true, restored, conflicts, alreadyRestored: false };
}
