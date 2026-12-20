// ล้างรูปเก่าแบบเลิกทำได้: ย้ายไปถังพัก คืนกลับที่เดิม ไม่ทับไฟล์ใหม่
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanupOldUploads, restoreUploadCleanup } from './uploadTrash.js';

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-trash-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const uploadsDir = path.join(dir, 'uploads');
  const trashDir = path.join(dir, 'trash');
  fs.mkdirSync(uploadsDir, { recursive: true });
  return { dir, uploadsDir, trashDir };
}

test('ล้างรูปเก่า: ย้ายเฉพาะไฟล์เก่าไปถังพัก เลิกทำคืนกลับครบ กดซ้ำไม่ซ้ำ', (t) => {
  const { uploadsDir, trashDir } = setup(t);
  const now = Date.now();
  const old = new Date(now - 40 * 86400000);
  fs.writeFileSync(path.join(uploadsDir, 'old-slip.png'), 'old-bytes');
  fs.utimesSync(path.join(uploadsDir, 'old-slip.png'), old, old);
  fs.writeFileSync(path.join(uploadsDir, 'fresh.png'), 'fresh-bytes');

  const out = cleanupOldUploads({
    uploadsDir, trashDir, cutoffMs: now - 30 * 86400000, nowMs: now
  });
  assert.equal(out.removed, 1);
  assert.ok(out.batchId);
  assert.equal(fs.existsSync(path.join(uploadsDir, 'old-slip.png')), false);
  assert.equal(fs.existsSync(path.join(uploadsDir, 'fresh.png')), true);
  assert.equal(fs.readFileSync(path.join(trashDir, out.batchId, 'old-slip.png'), 'utf8'), 'old-bytes');

  const restored = restoreUploadCleanup({ uploadsDir, trashDir, batchId: out.batchId });
  assert.equal(restored.ok, true);
  assert.equal(restored.restored, 1);
  assert.equal(fs.readFileSync(path.join(uploadsDir, 'old-slip.png'), 'utf8'), 'old-bytes');
  // mtime เดิมคงอยู่ จึงยังถือว่าเก่าเหมือนเดิม ไม่ใช่ไฟล์ใหม่
  assert.ok(Math.abs(fs.statSync(path.join(uploadsDir, 'old-slip.png')).mtimeMs - old.getTime()) < 2000);

  const again = restoreUploadCleanup({ uploadsDir, trashDir, batchId: out.batchId });
  assert.equal(again.alreadyRestored, true);
  assert.equal(again.restored, 0);
});

test('เลิกทำล้างรูป: ชื่อชนไฟล์ใหม่ไม่เขียนทับ รายงาน conflict เก็บไว้ในถังพัก', (t) => {
  const { uploadsDir, trashDir } = setup(t);
  const now = Date.now();
  const old = new Date(now - 40 * 86400000);
  fs.writeFileSync(path.join(uploadsDir, 'proof.png'), 'old-proof');
  fs.utimesSync(path.join(uploadsDir, 'proof.png'), old, old);
  const out = cleanupOldUploads({
    uploadsDir, trashDir, cutoffMs: now - 30 * 86400000, nowMs: now
  });
  // ระหว่างนั้นมีคนอัปโหลดไฟล์ชื่อเดียวกันใหม่
  fs.writeFileSync(path.join(uploadsDir, 'proof.png'), 'new-proof');

  const restored = restoreUploadCleanup({ uploadsDir, trashDir, batchId: out.batchId });
  assert.equal(restored.ok, true);
  assert.equal(restored.restored, 0);
  assert.deepEqual(restored.conflicts, ['proof.png']);
  assert.equal(fs.readFileSync(path.join(uploadsDir, 'proof.png'), 'utf8'), 'new-proof');
  assert.equal(fs.readFileSync(path.join(trashDir, out.batchId, 'proof.png'), 'utf8'), 'old-proof');

  // เอาไฟล์ใหม่ชื่อชนออกแล้วคืนซ้ำได้
  fs.unlinkSync(path.join(uploadsDir, 'proof.png'));
  const retry = restoreUploadCleanup({ uploadsDir, trashDir, batchId: out.batchId });
  assert.equal(retry.restored, 1);
  assert.equal(fs.readFileSync(path.join(uploadsDir, 'proof.png'), 'utf8'), 'old-proof');

  assert.equal(restoreUploadCleanup({ uploadsDir, trashDir, batchId: '../etc' }).ok, false);
  assert.equal(restoreUploadCleanup({ uploadsDir, trashDir, batchId: 'up-notfound-123456' }).ok, false);
});
