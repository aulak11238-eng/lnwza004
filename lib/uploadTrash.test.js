// กวาดรูปกำพร้าแบบเลิกทำได้: ย้ายไปถังพัก คืนกลับที่เดิม ไม่ทับไฟล์ใหม่
// และกวาดเฉพาะไฟล์ที่มีหลักฐานชัดว่าไม่มีใครอ้างอิงแล้วเท่านั้น
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  cleanupOldUploads,
  cleanupOrphanUploads,
  collectReferencedUploadFilenames,
  planOrphanUploadCleanup,
  restoreUploadCleanup
} from './uploadTrash.js';

// ชื่อรูปแบบเดียวกับที่ /api/upload-image สร้าง
const sysName = (n, ext = 'png') => `meovv_170000000000${n}_${String(n).repeat(32).slice(0, 32)}.${ext}`;

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-trash-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const uploadsDir = path.join(dir, 'uploads');
  const trashDir = path.join(dir, 'trash');
  fs.mkdirSync(uploadsDir, { recursive: true });
  return { dir, uploadsDir, trashDir };
}

function putOld(uploadsDir, name, body, now) {
  fs.writeFileSync(path.join(uploadsDir, name), body);
  const old = new Date(now - 40 * 86400000);
  fs.utimesSync(path.join(uploadsDir, name), old, old);
  return old;
}

test('กวาดรูปกำพร้า: ย้ายเฉพาะไฟล์เก่าไม่มีอ้างอิงไปถังพัก เลิกทำคืนกลับครบ กดซ้ำไม่ซ้ำ', (t) => {
  const { uploadsDir, trashDir } = setup(t);
  const now = Date.now();
  const orphan = sysName(1);
  const old = putOld(uploadsDir, orphan, 'old-bytes', now);
  fs.writeFileSync(path.join(uploadsDir, sysName(2)), 'fresh-bytes');

  const out = cleanupOrphanUploads({
    uploadsDir, trashDir, cutoffMs: now - 30 * 86400000, nowMs: now,
    references: [{ imageUrl: `/uploads/${sysName(2)}` }],
    evidenceComplete: true,
    evidenceSources: ['stockProducts', 'orders']
  });
  assert.equal(out.ok, true);
  assert.equal(out.removed, 1);
  assert.ok(out.batchId);
  assert.equal(fs.existsSync(path.join(uploadsDir, orphan)), false);
  assert.equal(fs.existsSync(path.join(uploadsDir, sysName(2))), true);
  assert.equal(fs.readFileSync(path.join(trashDir, out.batchId, orphan), 'utf8'), 'old-bytes');
  const manifest = JSON.parse(fs.readFileSync(path.join(trashDir, out.batchId, 'manifest.json'), 'utf8'));
  assert.equal(manifest.reason, 'orphan_no_reference');
  assert.deepEqual(manifest.evidenceSources, ['stockProducts', 'orders']);
  assert.match(manifest.files[0].sha256, /^[0-9a-f]{64}$/);

  const restored = restoreUploadCleanup({ uploadsDir, trashDir, batchId: out.batchId });
  assert.equal(restored.ok, true);
  assert.equal(restored.restored, 1);
  assert.equal(fs.readFileSync(path.join(uploadsDir, orphan), 'utf8'), 'old-bytes');
  // mtime เดิมคงอยู่ จึงยังถือว่าเก่าเหมือนเดิม ไม่ใช่ไฟล์ใหม่
  assert.ok(Math.abs(fs.statSync(path.join(uploadsDir, orphan)).mtimeMs - old.getTime()) < 2000);

  const again = restoreUploadCleanup({ uploadsDir, trashDir, batchId: out.batchId });
  assert.equal(again.alreadyRestored, true);
  assert.equal(again.restored, 0);
});

test('ไม่มีหลักฐานอ้างอิงครบ ไม่ย้ายไฟล์ใด ๆ แม้ไฟล์จะเก่ามาก', (t) => {
  const { uploadsDir, trashDir } = setup(t);
  const now = Date.now();
  const orphan = sysName(3);
  putOld(uploadsDir, orphan, 'old-bytes', now);

  // ชื่อเดิมที่ server เรียกอยู่ ถ้ายังไม่ส่งหลักฐานมา ต้องไม่ย้าย (fail closed)
  const legacyCall = cleanupOldUploads({ uploadsDir, trashDir, cutoffMs: now - 30 * 86400000, nowMs: now });
  assert.equal(legacyCall.ok, false);
  assert.equal(legacyCall.code, 'reference_evidence_required');
  assert.equal(legacyCall.removed, 0);
  assert.equal(fs.existsSync(path.join(uploadsDir, orphan)), true);

  // ส่ง references มาแต่ไม่ยืนยันว่าสแกนครบ ก็ยังไม่กวาด
  const partial = cleanupOrphanUploads({
    uploadsDir, trashDir, cutoffMs: now - 30 * 86400000, nowMs: now, references: []
  });
  assert.equal(partial.ok, false);
  assert.equal(fs.existsSync(path.join(uploadsDir, orphan)), true);

  // cutoff ใหม่เกินไป (รูปเพิ่งอัปโหลดอาจยังไม่ทันผูกใช้งาน) ปฏิเสธ
  const tooRecent = cleanupOrphanUploads({
    uploadsDir, trashDir, cutoffMs: now - 86400000, nowMs: now,
    references: [], evidenceComplete: true
  });
  assert.equal(tooRecent.ok, false);
  assert.equal(tooRecent.code, 'cutoff_too_recent');
  assert.equal(fs.existsSync(path.join(uploadsDir, orphan)), true);
});

test('รูปที่ยังถูกอ้างอิง สลิป หลักฐานเคลม และไฟล์ชื่ออื่น ไม่ถูกกวาด', (t) => {
  const { uploadsDir, trashDir } = setup(t);
  const now = Date.now();
  const referenced = sysName(4);
  const orphan = sysName(5, 'jpg');
  putOld(uploadsDir, referenced, 'product-image', now);
  putOld(uploadsDir, orphan, 'orphan-image', now);
  putOld(uploadsDir, 'slip_1700000000000_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png', 'slip', now);
  putOld(uploadsDir, 'claim_1700000000000_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png', 'claim', now);
  putOld(uploadsDir, 'banner-manual.png', 'manual', now);

  // หลักฐานอ้างอิงซ่อนอยู่ในโครงสร้างซ้อนและข้อความ embed ก็ต้องเจอ
  const references = {
    stockProducts: [{ id: 'p1', imageUrl: `/uploads/${referenced}` }],
    guildSettings: [{ welcome: `ดูรูป https://shop.example/uploads/${referenced} นะ` }]
  };
  const plan = planOrphanUploadCleanup({
    uploadsDir, cutoffMs: now - 30 * 86400000, nowMs: now, references, evidenceComplete: true
  });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.candidates.map(f => f.name), [orphan]);
  assert.deepEqual(plan.keptReferenced, [referenced]);
  assert.equal(plan.keptNotSystemUpload.length, 3);
  // แผนอย่างเดียวต้องไม่ย้ายไฟล์
  assert.equal(fs.existsSync(path.join(uploadsDir, orphan)), true);

  const out = cleanupOrphanUploads({
    uploadsDir, trashDir, cutoffMs: now - 30 * 86400000, nowMs: now, references, evidenceComplete: true
  });
  assert.equal(out.removed, 1);
  for (const kept of [referenced, 'slip_1700000000000_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png',
    'claim_1700000000000_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png', 'banner-manual.png']) {
    assert.equal(fs.existsSync(path.join(uploadsDir, kept)), true, kept);
  }
});

test('collectReferencedUploadFilenames: เก็บจาก URL ซ้อน ชื่อไฟล์ล้วน ไม่นับ URL private', () => {
  const a = sysName(6);
  const b = sysName(7);
  const found = collectReferencedUploadFilenames([
    { rows: [{ image_url: `/uploads/${a}` }, { note: `ฝัง /uploads/${b}?v=2 ไว้` }] },
    `/api/private/slips/${sysName(8)}`,
    sysName(9),
    null,
    42
  ]);
  assert.deepEqual([...found].sort(), [a, b, sysName(9)].sort());
});

test('เลิกทำกวาดรูป: ชื่อชนไฟล์ใหม่ไม่เขียนทับ รายงาน conflict เก็บไว้ในถังพัก', (t) => {
  const { uploadsDir, trashDir } = setup(t);
  const now = Date.now();
  const orphan = sysName(9);
  putOld(uploadsDir, orphan, 'old-proof', now);
  const out = cleanupOrphanUploads({
    uploadsDir, trashDir, cutoffMs: now - 30 * 86400000, nowMs: now,
    references: [], evidenceComplete: true
  });
  assert.equal(out.removed, 1);
  // ระหว่างนั้นมีคนอัปโหลดไฟล์ชื่อเดียวกันใหม่
  fs.writeFileSync(path.join(uploadsDir, orphan), 'new-proof');

  const restored = restoreUploadCleanup({ uploadsDir, trashDir, batchId: out.batchId });
  assert.equal(restored.ok, true);
  assert.equal(restored.restored, 0);
  assert.deepEqual(restored.conflicts, [orphan]);
  assert.equal(fs.readFileSync(path.join(uploadsDir, orphan), 'utf8'), 'new-proof');
  assert.equal(fs.readFileSync(path.join(trashDir, out.batchId, orphan), 'utf8'), 'old-proof');

  // เอาไฟล์ใหม่ชื่อชนออกแล้วคืนซ้ำได้
  fs.unlinkSync(path.join(uploadsDir, orphan));
  const retry = restoreUploadCleanup({ uploadsDir, trashDir, batchId: out.batchId });
  assert.equal(retry.restored, 1);
  assert.equal(fs.readFileSync(path.join(uploadsDir, orphan), 'utf8'), 'old-proof');

  assert.equal(restoreUploadCleanup({ uploadsDir, trashDir, batchId: '../etc' }).ok, false);
  assert.equal(restoreUploadCleanup({ uploadsDir, trashDir, batchId: 'up-notfound-123456' }).ok, false);
});
