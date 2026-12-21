// นับยอดใช้คลังของฟรีรวมศูนย์ แบบ persistent (SQLite node:sqlite เหมือน lib/db.js)
//
// ของเดิม: lib/freeLibrary.js recordUse เป็น pure logic เก็บ state { counts, seen } ไว้ฝั่งผู้เรียก
// (localStorage/หน่วยความจำ) — ตัวเลขจึงไม่รวมศูนย์ ข้ามเครื่อง/รีสตาร์ทแล้วหาย และ seen เก็บ userId ดิบ
// โมดูลนี้คือชั้นเก็บจริงฝั่งเซิร์ฟเวอร์ ใช้กติกาเดียวกันเป๊ะ:
// - ผู้ใช้ 1 คน นับให้ของ 1 ชิ้นได้วันละ 1 ครั้ง (วันตามเวลาไทย bangkokDayKey เดิม)
// - เพิ่มกันซ้ำระดับอุปกรณ์: ส่ง deviceId มาด้วยจะกันเคสล็อกเอาต์แล้วกดซ้ำเครื่องเดิม
//   (ถ้าส่งทั้ง userId และ deviceId ต้องไม่เคยเห็นทั้งคู่ในวันนี้จึงนับ)
// - ไม่เก็บข้อมูลส่วนตัว: เก็บเฉพาะ SHA-256 hash ของตัวตน (ใส่ salt จาก ตัวประสานงานหลัก)
//   ไม่มี userId/deviceId/IP/ชื่อผู้ใช้ดิบในฐานข้อมูลเลย และรอยกันซ้ำเก็บแค่ไม่กี่วันแล้วกวาดทิ้ง
//
// ตาราง:
// free_usage_counts(item_id, total, updated_at)         — ยอดรวมตลอดกาลต่อชิ้น
// free_usage_daily(day_key, item_id, total)             — ยอดรายวัน (เวลาไทย) ไว้ดูแนวโน้ม
// free_usage_seen(day_key, actor_hash, item_id) PK รวม  — รอยกันซ้ำรายวัน เก็บเฉพาะ hash

import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { bangkokDayKey, getFreeItem, listFreeItems, normalizeUsageState } from './freeLibrary.js';

const DEFAULT_SALT = 'meovvverse-free-usage-v1';
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * แฮชตัวตนผู้ใช้/อุปกรณ์ — kind แยก namespace ('user' | 'device') กันชนกันข้ามชนิด
 * ตัวประสานงานหลัก ควรส่ง salt ลับของตัวเองผ่าน options.salt (เช่นจาก env) และไม่เปลี่ยนพร่ำเพรื่อ
 * เพราะเปลี่ยน salt = รอยกันซ้ำเดิมใช้ไม่ได้ (ยอดรวมไม่กระทบ)
 */
export function hashActorId(kind, rawId, salt = DEFAULT_SALT) {
  const cleanKind = kind === 'device' ? 'device' : 'user';
  const cleanId = String(rawId || '').trim().slice(0, 200);
  if (!cleanId) return '';
  return crypto.createHash('sha256').update(`${salt}|${cleanKind}|${cleanId}`).digest('hex');
}

export function createFreeUsageStore(db, options = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createFreeUsageStore ต้องได้รับ db (node:sqlite)');
  const salt = String(options.salt || DEFAULT_SALT);
  const keepSeenDays = Math.min(30, Math.max(1, Math.floor(Number(options.keepSeenDays) || 2)));

  db.exec(`
    CREATE TABLE IF NOT EXISTS free_usage_counts (
      item_id TEXT PRIMARY KEY,
      total INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS free_usage_daily (
      day_key TEXT NOT NULL,
      item_id TEXT NOT NULL,
      total INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (day_key, item_id)
    );
    CREATE TABLE IF NOT EXISTS free_usage_seen (
      day_key TEXT NOT NULL,
      actor_hash TEXT NOT NULL,
      item_id TEXT NOT NULL,
      PRIMARY KEY (day_key, actor_hash, item_id)
    );
  `);

  function getItemCount(itemId) {
    const item = getFreeItem(itemId);
    if (!item) return 0;
    const row = db.prepare('SELECT total FROM free_usage_counts WHERE item_id = ?').get(item.id);
    return Number(row?.total || 0);
  }

  function getTodayCount(itemId, nowMs = Date.now()) {
    const item = getFreeItem(itemId);
    if (!item) return 0;
    const row = db
      .prepare('SELECT total FROM free_usage_daily WHERE day_key = ? AND item_id = ?')
      .get(bangkokDayKey(nowMs), item.id);
    return Number(row?.total || 0);
  }

  /** กวาดรอยกันซ้ำที่เก่ากว่า keepSeenDays วัน (เทียบวันไทย) — ยอดรวม/รายวันไม่ถูกแตะ */
  function pruneSeen(nowMs = Date.now()) {
    const cutoffMs = nowMs - keepSeenDays * 24 * 60 * 60 * 1000;
    const cutoffDay = bangkokDayKey(cutoffMs);
    const info = db.prepare('DELETE FROM free_usage_seen WHERE day_key < ?').run(cutoffDay);
    return info.changes;
  }

  /**
   * บันทึกการใช้ของฟรี 1 ครั้ง (atomic ใน transaction เดียว)
   * input: { itemId, userId, deviceId, nowMs } — ต้องมี userId หรือ deviceId อย่างน้อยหนึ่งอย่าง
   * คืน { counted, reason, totalForItem, todayForItem, dayKey }
   * reason: 'counted' | 'already_counted_today' | 'unknown_item' | 'missing_actor'
   * รูปแบบ reason ตรงกับ recordUse เดิมใน freeLibrary (missing_actor คือ missing_user เดิม
   * แต่รองรับอุปกรณ์นิรนามด้วย)
   */
  function recordUse({ itemId, userId = '', deviceId = '', nowMs = Date.now() } = {}) {
    const item = getFreeItem(itemId);
    const dayKey = bangkokDayKey(nowMs);
    if (!item) return { counted: false, reason: 'unknown_item', totalForItem: 0, todayForItem: 0, dayKey };
    const hashes = [
      hashActorId('user', userId, salt),
      hashActorId('device', deviceId, salt)
    ].filter(Boolean);
    if (!hashes.length) {
      return {
        counted: false,
        reason: 'missing_actor',
        totalForItem: getItemCount(item.id),
        todayForItem: getTodayCount(item.id, nowMs),
        dayKey
      };
    }

    let counted = false;
    db.exec('BEGIN IMMEDIATE');
    try {
      const seenStmt = db.prepare('SELECT 1 AS hit FROM free_usage_seen WHERE day_key = ? AND actor_hash = ? AND item_id = ?');
      const alreadySeen = hashes.some(h => seenStmt.get(dayKey, h, item.id));
      if (!alreadySeen) {
        const insertSeen = db.prepare(
          'INSERT OR IGNORE INTO free_usage_seen (day_key, actor_hash, item_id) VALUES (?, ?, ?)'
        );
        for (const h of hashes) insertSeen.run(dayKey, h, item.id);
        db.prepare(
          `INSERT INTO free_usage_counts (item_id, total, updated_at) VALUES (?, 1, ?)
           ON CONFLICT(item_id) DO UPDATE SET total = total + 1, updated_at = excluded.updated_at`
        ).run(item.id, new Date(nowMs).toISOString());
        db.prepare(
          `INSERT INTO free_usage_daily (day_key, item_id, total) VALUES (?, ?, 1)
           ON CONFLICT(day_key, item_id) DO UPDATE SET total = total + 1`
        ).run(dayKey, item.id);
        counted = true;
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }
    pruneSeen(nowMs);
    return {
      counted,
      reason: counted ? 'counted' : 'already_counted_today',
      totalForItem: getItemCount(item.id),
      todayForItem: getTodayCount(item.id, nowMs),
      dayKey
    };
  }

  /** ยอดรวมทุกชิ้น { itemId: total } เฉพาะชิ้นที่มีคนใช้แล้ว (รูปแบบเดียวกับ counts เดิม) */
  function getCounts() {
    const counts = {};
    for (const row of db.prepare('SELECT item_id, total FROM free_usage_counts WHERE total > 0').all()) {
      if (getFreeItem(row.item_id)) counts[row.item_id] = Number(row.total || 0);
    }
    return counts;
  }

  /**
   * สรุปยอดใช้เรียงมากไปน้อย รูปแบบเดียวกับ usageSummary เดิม + todayUses
   * includeZero: true = แสดงครบทุกชิ้นในแคตตาล็อก (ไว้หน้าแอดมิน/หน้าโชว์ยอด)
   */
  function usageSummary({ includeZero = false, nowMs = Date.now() } = {}) {
    const counts = getCounts();
    const dayKey = bangkokDayKey(nowMs);
    const today = {};
    for (const row of db.prepare('SELECT item_id, total FROM free_usage_daily WHERE day_key = ?').all(dayKey)) {
      today[row.item_id] = Number(row.total || 0);
    }
    const items = includeZero ? listFreeItems() : listFreeItems().filter(i => counts[i.id] > 0);
    return items
      .map(item => ({
        itemId: item.id,
        kind: item.kind,
        title: item.title,
        uses: counts[item.id] || 0,
        todayUses: today[item.id] || 0
      }))
      .sort((a, b) => b.uses - a.uses || a.itemId.localeCompare(b.itemId));
  }

  /** ยอดรายวันย้อนหลังของชิ้นหนึ่ง (หรือทุกชิ้นรวมกันถ้าไม่ระบุ) เรียงวันเก่าไปใหม่ */
  function dailySeries({ itemId = '', days = 14, nowMs = Date.now() } = {}) {
    const safeDays = Math.min(90, Math.max(1, Math.floor(Number(days) || 14)));
    const fromDay = bangkokDayKey(nowMs - (safeDays - 1) * 24 * 60 * 60 * 1000);
    const rows = itemId
      ? db.prepare(
          'SELECT day_key, total FROM free_usage_daily WHERE item_id = ? AND day_key >= ? ORDER BY day_key ASC'
        ).all(String(itemId), fromDay)
      : db.prepare(
          'SELECT day_key, SUM(total) AS total FROM free_usage_daily WHERE day_key >= ? GROUP BY day_key ORDER BY day_key ASC'
        ).all(fromDay);
    const byDay = Object.fromEntries(rows.map(r => [r.day_key, Number(r.total || 0)]));
    const series = [];
    for (let i = safeDays - 1; i >= 0; i--) {
      const dayKey = bangkokDayKey(nowMs - i * 24 * 60 * 60 * 1000);
      series.push({ dayKey, uses: byDay[dayKey] || 0 });
    }
    return series;
  }

  /**
   * นำเข้ายอดเดิมจาก state ฝั่ง pure (freeLibrary) ครั้งเดียวตอนย้ายระบบ
   * ใช้ MAX ไม่บวกซ้ำ — เรียกซ้ำด้วย state เดิมยอดไม่เพิ่ม และไม่ลดยอดที่เซิร์ฟเวอร์นับไปแล้ว
   * seen เดิมมี userId ดิบอยู่ จึงไม่นำเข้า (กันเก็บข้อมูลส่วนตัว) ผลคือวันย้ายระบบอาจนับซ้ำได้หนึ่งครั้ง
   */
  function migrateFromState(rawState, nowMs = Date.now()) {
    const state = normalizeUsageState(rawState);
    let imported = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      const stmt = db.prepare(
        `INSERT INTO free_usage_counts (item_id, total, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(item_id) DO UPDATE SET total = MAX(total, excluded.total), updated_at = excluded.updated_at`
      );
      for (const [itemId, total] of Object.entries(state.counts)) {
        stmt.run(itemId, total, new Date(nowMs).toISOString());
        imported += 1;
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }
    return { importedItems: imported, counts: getCounts() };
  }

  return {
    recordUse,
    getItemCount,
    getTodayCount,
    getCounts,
    usageSummary,
    dailySeries,
    migrateFromState,
    pruneSeen
  };
}

/**
 * เปิดไฟล์ SQLite แยกสำหรับยอดคลังฟรี (ถ้า ตัวประสานงานหลัก ไม่อยากใช้ db หลักจาก lib/db.js)
 * คืน { db, store } — ปิดด้วย db.close() เมื่อเลิกใช้
 */
export function openFreeUsageDatabase(filePath, options = {}) {
  const db = new DatabaseSync(String(filePath));
  db.exec('PRAGMA journal_mode = WAL;');
  return { db, store: createFreeUsageStore(db, options) };
}

export { bangkokDayKey };
export const FREE_USAGE_DAY_KEY_RE = DAY_KEY_RE;
