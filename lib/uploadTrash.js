// กวาดรูปอัปโหลดกำพร้าแบบเลิกทำได้จริง: ย้ายไฟล์ไปถังพัก (นอก public
// ไม่ถูกเสิร์ฟ) พร้อม manifest แทนการลบถาวร เลิกทำ = ย้ายกลับที่เดิมเป๊ะ
// ไฟล์ชื่อชนกับไฟล์ใหม่ที่อัปโหลดทับระหว่างนั้นจะไม่เขียนทับ รายงานเป็น conflict
//
// กฎกวาด (เข้มกว่าเดิมที่ย้ายทุกไฟล์เก่าโดยไม่ดูว่ายังใช้อยู่ไหม):
// ไฟล์จะถูกย้ายก็ต่อเมื่อครบทุกข้อเท่านั้น
//   1. ชื่อตรงรูปแบบที่ระบบอัปโหลดสร้างเอง (meovv_<เวลา>_<สุ่ม 32 hex>.<รูป>)
//      ไฟล์ที่วางมือ/ชื่ออื่น สลิป (slip_) หลักฐานเคลม (claim_) ไม่แตะเลย
//   2. เก่ากว่า cutoff และ cutoff ต้องย้อนหลังอย่างน้อย 7 วัน กันกวาดรูป
//      ที่เพิ่งอัปโหลดแต่ยังไม่ทันบันทึกผูกกับสินค้า/ตั้งค่า
//   3. ผู้เรียกส่งหลักฐานอ้างอิงครบ (references + evidenceComplete: true)
//      และชื่อไฟล์ไม่อยู่ในชุดที่ถูกอ้างอิงเลย ไม่มีหลักฐาน = ไม่ย้ายสักไฟล์
// ไม่มีฟังก์ชันลบถาวรในไฟล์นี้ การลบจริงจากถังพักเป็นขั้นแยกที่แอดมินตัดสินเอง
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const BATCH_ID_RE = /^[a-z0-9][a-z0-9-]{7,63}$/;
const MANIFEST = 'manifest.json';

// ชื่อไฟล์รูปที่ /api/upload-image สร้างเองเท่านั้น (ดู server.js)
export const SYSTEM_UPLOAD_FILENAME_RE = /^meovv_\d+_[0-9a-f]{32}\.(png|jpe?g|webp|gif)$/i;
const SAFE_IMAGE_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,120}\.(png|jpe?g|webp|gif)$/i;
export const ORPHAN_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;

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

/**
 * เก็บชื่อไฟล์รูปที่ถูกอ้างอิงจากข้อมูลทุกแบบ (แถว DB, snapshot สำรอง,
 * ตั้งค่าเซิร์ฟ, ข้อความ embed ที่มี /uploads/... ปนอยู่) เดินลึกแบบมีเพดาน
 * กันข้อมูลวนซ้ำ/ใหญ่ผิดปกติ คืน Set ของชื่อไฟล์ล้วน (ไม่มี path)
 * URL private ของสลิป/เคลมไม่นับ เพราะเป็นคนละโฟลเดอร์กับ uploads สาธารณะ
 */
export function collectReferencedUploadFilenames(sources) {
  const found = new Set();
  const seen = new Set();
  let budget = 200000;
  const urlRe = /\/uploads\/([A-Za-z0-9][A-Za-z0-9_-]{0,120}\.(?:png|jpe?g|webp|gif))\b/gi;
  const walk = (value, depth) => {
    if (budget-- <= 0 || depth > 12 || value === null || value === undefined) return;
    if (typeof value === 'string') {
      for (const m of value.matchAll(urlRe)) found.add(m[1]);
      // ชื่อไฟล์ล้วนที่ผู้เรียกส่งมาตรง ๆ (เช่น referencedFilenames)
      const bare = value.trim();
      if (SAFE_IMAGE_FILENAME_RE.test(bare)) found.add(bare);
      return;
    }
    if (typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (value instanceof Set) {
      for (const v of value) walk(v, depth + 1);
      return;
    }
    const items = Array.isArray(value) ? value : Object.values(value);
    for (const v of items) walk(v, depth + 1);
  };
  walk(sources, 0);
  return found;
}

function evidenceError(code, error) {
  return {
    ok: false,
    code,
    error,
    removed: 0,
    batchId: null,
    files: [],
    candidates: [],
    keptReferenced: [],
    keptRecent: [],
    keptNotSystemUpload: []
  };
}

/**
 * วางแผนกวาดอย่างเดียว ไม่ย้ายไฟล์ คืนรายการที่จะย้ายและรายการที่เก็บไว้
 * พร้อมเหตุผลแยกกลุ่ม ให้ชั้น server/UI โชว์แอดมินดูก่อนกดยืนยันได้
 * references คือข้อมูลอ้างอิงทั้งหมดที่สแกนแล้ว evidenceComplete ต้องเป็น
 * true เท่านั้นถึงจะถือว่าหลักฐานครบ (ผู้เรียกยืนยันว่าสแกนทุกแหล่งแล้ว)
 */
export function planOrphanUploadCleanup({
  uploadsDir,
  cutoffMs,
  nowMs = Date.now(),
  references,
  evidenceComplete = false
} = {}) {
  if (references === undefined || references === null || evidenceComplete !== true) {
    return evidenceError(
      'reference_evidence_required',
      'ยังกวาดรูปกำพร้าไม่ได้ เพราะไม่มีหลักฐานอ้างอิงครบว่าสแกนทุกแหล่งแล้ว (สินค้า ออเดอร์ ตั้งค่าเซิร์ฟ ร้านสาธารณะ คำขอเคลม และไฟล์ตั้งค่าบอท)'
    );
  }
  const cutoff = Number(cutoffMs);
  if (!Number.isFinite(cutoff) || cutoff > nowMs - ORPHAN_MIN_AGE_MS) {
    return evidenceError(
      'cutoff_too_recent',
      'กวาดได้เฉพาะรูปที่เก่าอย่างน้อย 7 วันเท่านั้น เพื่อกันรูปที่เพิ่งอัปโหลดแต่ยังไม่ทันบันทึกใช้งาน'
    );
  }
  const referenced = collectReferencedUploadFilenames(references);
  const candidates = [];
  const keptReferenced = [];
  const keptRecent = [];
  const keptNotSystemUpload = [];
  let names = [];
  try { names = fs.readdirSync(uploadsDir); } catch { names = []; }
  for (const file of names) {
    if (file === MANIFEST) continue;
    const fp = path.join(uploadsDir, file);
    let st;
    try {
      st = fs.lstatSync(fp);
    } catch { continue; /* ไฟล์หายระหว่างสแกน ข้าม */ }
    if (!st.isFile() || st.isSymbolicLink()) continue;
    if (!SYSTEM_UPLOAD_FILENAME_RE.test(file)) {
      keptNotSystemUpload.push(file);
      continue;
    }
    if (referenced.has(file)) {
      keptReferenced.push(file);
      continue;
    }
    if (st.mtimeMs >= cutoff) {
      keptRecent.push(file);
      continue;
    }
    candidates.push({ name: file, sizeBytes: st.size, mtimeMs: st.mtimeMs });
  }
  return {
    ok: true,
    code: '',
    error: '',
    cutoffMs: cutoff,
    referencedCount: referenced.size,
    candidates,
    keptReferenced,
    keptRecent,
    keptNotSystemUpload
  };
}

function sha256File(fp) {
  return crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex');
}

/**
 * กวาดรูปกำพร้าไปถังพักตามแผนข้างบน เขียน manifest ก่อนย้าย:
 * ตายกลางทางไฟล์ที่ย้ายไปแล้วยังตามคืนได้จาก manifest
 * ก่อนย้ายแต่ละไฟล์ตรวจซ้ำว่าขนาด/เวลาไม่เปลี่ยนจากตอนวางแผน
 * (ไฟล์ถูกเขียนทับระหว่างนั้น = ข้าม ไม่ย้ายของใหม่ไปทิ้ง)
 */
export function cleanupOrphanUploads({
  uploadsDir,
  trashDir,
  cutoffMs,
  nowMs = Date.now(),
  references,
  evidenceComplete = false,
  evidenceSources = []
} = {}) {
  const plan = planOrphanUploadCleanup({ uploadsDir, cutoffMs, nowMs, references, evidenceComplete });
  if (!plan.ok) return plan;
  const summary = {
    keptReferenced: plan.keptReferenced,
    keptRecent: plan.keptRecent,
    keptNotSystemUpload: plan.keptNotSystemUpload,
    referencedCount: plan.referencedCount
  };
  if (!plan.candidates.length) {
    return { ok: true, removed: 0, batchId: null, files: [], ...summary };
  }
  const batchId = `up-${nowMs.toString(36)}-${crypto.randomBytes(6).toString('hex')}`;
  const dir = batchDir(trashDir, batchId);
  fs.mkdirSync(dir, { recursive: true });
  const files = plan.candidates.map(f => ({
    ...f,
    sha256: (() => { try { return sha256File(path.join(uploadsDir, f.name)); } catch { return ''; } })()
  }));
  const manifest = {
    batchId,
    createdAt: new Date(nowMs).toISOString(),
    cutoffMs: plan.cutoffMs,
    status: 'moving', // moving -> trashed -> restored
    reason: 'orphan_no_reference',
    // ชื่อแหล่งที่สแกนเป็นหลักฐาน (แค่ชื่อ ไม่เก็บเนื้อหาข้อมูลลง manifest)
    evidenceSources: (Array.isArray(evidenceSources) ? evidenceSources : [])
      .map(s => String(s).slice(0, 60)).filter(Boolean).slice(0, 30),
    referencedCount: plan.referencedCount,
    keptReferencedCount: plan.keptReferenced.length,
    files
  };
  writeManifest(dir, manifest);
  let removed = 0;
  const moved = [];
  for (const f of files) {
    const src = path.join(uploadsDir, f.name);
    try {
      const st = fs.lstatSync(src);
      if (!st.isFile() || st.isSymbolicLink() || st.size !== f.sizeBytes || st.mtimeMs !== f.mtimeMs) {
        continue; // ไฟล์เปลี่ยนไประหว่างวางแผนกับย้าย เก็บไว้ก่อน
      }
      fs.renameSync(src, path.join(dir, f.name));
      removed += 1;
      moved.push(f.name);
    } catch { /* ย้ายไม่ได้ ไฟล์ยังอยู่เดิม ไม่นับ */ }
  }
  manifest.status = 'trashed';
  manifest.removed = removed;
  writeManifest(dir, manifest);
  return { ok: true, removed, batchId, files: moved, ...summary };
}

/**
 * ชื่อเดิมที่ server เรียกอยู่ ตอนนี้บังคับหลักฐานอ้างอิงเหมือนกัน:
 * ไม่ส่ง references/evidenceComplete มา = ไม่ย้ายไฟล์ใด ๆ (fail closed)
 * ชั้น server ต้องสแกนแหล่งอ้างอิงให้ครบก่อนเรียก ดู docs/BACKUP-AND-UPLOAD-SAFETY-TH.md
 */
export function cleanupOldUploads(options = {}) {
  return cleanupOrphanUploads(options);
}

// เลิกทำกวาดรูป: ย้ายไฟล์ใน batch กลับ uploads เดิม คง mtime เดิม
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
