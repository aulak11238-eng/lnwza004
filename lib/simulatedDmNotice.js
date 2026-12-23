// ตัวจอง DM ออเดอร์จำลองชุดเดียวใช้ร่วมเว็บกับ Discord
// เดิมเว็บทัก DM ผ่านบอทโดยไม่จองอะไรเลย ส่วน Discord จองลงตาราง
// test_order_dm_notices ด้วยชื่อสถานะของตัวเอง (approved_test /
// delivered_test) ขณะที่เว็บเรียกสถานะจบว่า delivered สองทางเลย
// ไม่เห็นกัน อนุมัติครั้งเดียวผู้ซื้อได้ DM สองใบ
// ตอนนี้ทุกทางจองลงตารางเดียวกันด้วยชื่อขั้นเดียวกันก่อนทักจริง
// ขั้นอนุมัติกับส่งมอบจำลองคือ DM ใบเดียวกัน ไม่แยกสองใบ
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

// ชื่อสถานะทุกแบบที่หมายถึงขั้นเดียวกัน เว็บกับ Discord ใช้คนละชื่อ
const STATUS_GROUPS = Object.freeze({
  awaiting: ['awaiting', 'awaiting_slip', 'pending_payment'],
  slip_submitted: ['slip_submitted', 'pending_review'],
  approved: ['approved', 'approved_test', 'delivered_test', 'delivered', 'paid'],
  rejected: ['rejected', 'rejected_test'],
  cancelled: ['cancelled', 'cancelled_test'],
  expired: ['expired', 'expired_test']
});

const STATUS_TO_GROUP = new Map();
for (const [group, names] of Object.entries(STATUS_GROUPS)) {
  for (const name of names) STATUS_TO_GROUP.set(name, group);
}

export function normalizeSimulatedDmStatus(status) {
  const clean = String(status || '').trim().toLowerCase();
  return STATUS_TO_GROUP.get(clean) || clean;
}

// ชื่อสถานะเดิมทุกแบบของขั้นเดียวกัน ไว้เช็กแถวจองเก่าที่อีกทางเขียนไว้
export function simulatedDmStatusEquivalents(status) {
  const group = normalizeSimulatedDmStatus(status);
  return STATUS_GROUPS[group] ? [...STATUS_GROUPS[group]] : [group].filter(Boolean);
}

export const SIMULATED_DM_NOTICE_SCHEMA = `CREATE TABLE IF NOT EXISTS test_order_dm_notices (
  ref TEXT NOT NULL,
  status TEXT NOT NULL,
  buyer_id TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'sending',
  claim_id TEXT NOT NULL DEFAULT '',
  message_id TEXT NOT NULL DEFAULT '',
  claimed_at INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ref, status)
)`;

function openNoticeDb(dbPath) {
  const file = String(dbPath || '').trim();
  if (!file || file === ':memory:' || file.startsWith('file:')) return null;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000;');
  try { db.exec('PRAGMA journal_mode = WAL;'); } catch { /* ใช้โหมดเดิมต่อได้ */ }
  db.exec(SIMULATED_DM_NOTICE_SCHEMA);
  return db;
}

// จองสิทธิ์ทัก DM ขั้นนี้ของใบนี้ ตัวแรกเท่านั้นที่ได้จอง
// แถวเก่าที่อีกทางเขียนด้วยชื่อสถานะเดิมก็นับว่าทักไปแล้ว
// แถวที่ส่งพลาด (failed) หรือจองค้างนานเกินกำหนด รับช่วงต่อได้
// เปิดฐานไม่ได้คืน claimed: true พร้อม degraded ให้ผู้เรียกทักต่อ
// ดีกว่าผู้ซื้อไม่รู้สถานะเพราะตัวกันซ้ำสะดุด
export function claimSimulatedDmNotice(dbPath, {
  ref = '', status = '', buyerId = '', nowMs = Date.now(), staleMs = 90000
} = {}) {
  const cleanRef = String(ref || '').trim().toUpperCase();
  const group = normalizeSimulatedDmStatus(status);
  if (!cleanRef || !group) return { claimed: false, duplicate: false, ref: cleanRef, status: group };
  const claimId = `dm:${nowMs}:${crypto.randomBytes(5).toString('hex')}`;
  let db = null;
  try {
    db = openNoticeDb(dbPath);
    if (!db) return { claimed: true, degraded: true, ref: cleanRef, status: group, claimId, dbPath };
    const equivalents = simulatedDmStatusEquivalents(group);
    const marks = equivalents.map(() => '?').join(', ');
    const rows = db.prepare(
      `SELECT status, state, claim_id, claimed_at FROM test_order_dm_notices
       WHERE ref = ? AND status IN (${marks})`
    ).all(cleanRef, ...equivalents);
    const sent = rows.find(row => row.state === 'sent');
    if (sent) return { claimed: false, duplicate: true, ref: cleanRef, status: group, dbPath };
    const live = rows.find(row => row.state === 'sending'
      && nowMs - Number(row.claimed_at || 0) <= staleMs);
    if (live) return { claimed: false, duplicate: true, ref: cleanRef, status: group, dbPath };
    // ไม่มีแถวขั้นนี้ หรือแถวเดิมพลาด/ค้างนาน เขียนทับเป็นจองของรอบนี้
    // เงื่อนไขในคำสั่งเดียวกันสองทางเขียนแข่งกันแล้วได้จองทั้งคู่
    const upd = db.prepare(`INSERT INTO test_order_dm_notices
        (ref, status, buyer_id, state, claim_id, message_id, claimed_at, sent_at)
        VALUES (?, ?, ?, 'sent', ?, '', ?, ?)
        ON CONFLICT(ref, status) DO UPDATE SET
          buyer_id = excluded.buyer_id, state = 'sent',
          claim_id = excluded.claim_id, claimed_at = excluded.claimed_at,
          sent_at = excluded.sent_at
        WHERE test_order_dm_notices.state = 'failed'
          OR ? - test_order_dm_notices.claimed_at > ?`)
      .run(cleanRef, group, String(buyerId || ''), claimId, nowMs, nowMs, nowMs, staleMs);
    if (!upd.changes) {
      return { claimed: false, duplicate: true, ref: cleanRef, status: group, dbPath };
    }
    return { claimed: true, ref: cleanRef, status: group, claimId, dbPath };
  } catch {
    return { claimed: true, degraded: true, ref: cleanRef, status: group, claimId, dbPath };
  } finally {
    try { db?.close(); } catch { /* ปิดไปแล้ว */ }
  }
}

// ส่งพลาดจริงปล่อยจองของตัวเอง รอบหลังจะได้ทักแทนได้
// ปล่อยได้เฉพาะแถวที่ตัวเองจอง ไม่ลบแถวของทางอื่น
export function releaseSimulatedDmNotice(dbPath, claim = {}) {
  const cleanRef = String(claim.ref || '').trim().toUpperCase();
  const group = normalizeSimulatedDmStatus(claim.status);
  const claimId = String(claim.claimId || '');
  if (!cleanRef || !group || !claimId) return false;
  let db = null;
  try {
    db = openNoticeDb(dbPath || claim.dbPath);
    if (!db) return false;
    const upd = db.prepare(`UPDATE test_order_dm_notices SET state = 'failed'
      WHERE ref = ? AND status = ? AND claim_id = ?`)
      .run(cleanRef, group, claimId);
    return Number(upd.changes) > 0;
  } catch {
    return false;
  } finally {
    try { db?.close(); } catch { /* ปิดไปแล้ว */ }
  }
}
