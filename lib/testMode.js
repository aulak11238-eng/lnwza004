// testMode.js — โหมดจำลองประจำเซิร์ฟเวอร์ (guild)
//
// เกิดจากลองใช้จริงบนเซิร์ฟเวอร์ใช้งาน: บัญชีใหม่รับเหรียญรายวันไม่ได้ (อายุไม่ถึง 3 วัน)
// เปิดซองไม่ได้ และร้านยศยังไม่ตั้งเบอร์รับเงินจนส่งสลิปจำลองไม่ได้เลย
// โหมดนี้ให้แอดมินเซิร์ฟเวอร์เปิดสวิตช์จำลองแล้วเดินครบวงได้โดยไม่แตะเงิน/ของจริง
//
// กฎความปลอดภัย (ห้ามผ่อน):
// - สวิตช์เก็บใน guild_settings เดิม (คอลัมน์ test_mode) เปิด/ปิดได้เฉพาะ
//   เจ้าของเซิร์ฟเวอร์หรือคนมีสิทธิ์ Administrator ของเซิร์ฟนั้น (ชั้นบอทตรวจก่อนเรียก)
// - เหรียญจำลองอยู่คนละกระเป๋ากับเหรียญแสงดาวจริง แยกตาม guild+user
//   ใช้เปิดซองแบบจำลองเท่านั้น การ์ดที่สุ่มได้ไม่เข้าคอลเลกชันจริง
//   (ไม่งั้นแอดมินเซิร์ฟตัวเองเติมเหรียญฟรีแล้วปั๊มการ์ดจริงได้)
// - ออเดอร์จำลองอยู่ตารางแยก เลขขึ้นต้น TEST- สลิปเป็นข้อความจำลอง
//   อนุมัติแล้วก็ไม่มอบยศ/ไม่ส่งของ/ไม่เปิดสิทธิ์ใด ๆ ทั้งสิ้น ไม่มีโค้ดส่งมอบในไฟล์นี้เลย
// - ทุกการกระทำต้องส่ง testModeOn=true มาจาก settings ปัจจุบันของ guild นั้น
//   ปิดโหมดเมื่อไร เติม/ใช้เหรียญจำลอง สร้างออเดอร์ ส่งสลิป ตัดสินสลิป ทำต่อไม่ได้ทันที
//   ยอดคงเหลือยังอยู่ให้เห็น แต่ใช้ไม่ได้จนกว่าจะเปิดโหมดอีกครั้ง
// - เหรียญ/ออเดอร์จำลองแลกเงินจริงไม่ได้ และไม่มีทางแปลงเป็นของจริง

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { CAT_CARDS_CONFIG, bangkokDateKey, drawCard, resolveCatCardDataDir } from './catCards.js';
import { testOrderStatusLabel } from './discordSync.js';

export const TEST_COIN_LABEL = 'เหรียญจำลอง';
export const TEST_GRANT_MAX = 100000; // เติมครั้งเดียวสูงสุด กันพิมพ์เลขเกินจนยอดเพี้ยน
export const TEST_ORDER_STATUSES = Object.freeze([
  'awaiting_slip', 'slip_submitted', 'approved_test', 'rejected_test',
  'cancelled_test', 'delivered_test', 'expired_test'
]);
// ออเดอร์จำลองค้างเกินเวลานี้ถือว่าหมดอายุเอง ไม่ค้างรอสลิปตลอดไป
export const TEST_ORDER_TTL_MS = 2 * 60 * 60 * 1000;

const DISCORD_ID_RE = /^\d{15,22}$/;

// เลขใบจากคีย์ประจำการกด: บอทสองเครื่องใช้กุญแจเดียวกันแต่ฐานข้อมูล
// คนละไฟล์ การกดครั้งเดียวจะสร้างเลขใบเดียวกันทั้งสองเครื่อง ข้อความ
// สาธารณะใบแรกจึงเป็นใบของทั้งคู่ และปุ่มบนใบนั้นหาใบเจอทุกเครื่อง
export function testOrderRefForKey(key) {
  const clean = String(key || '').trim();
  if (!clean) return '';
  return `TEST-${crypto.createHash('sha256').update(clean).digest('hex').slice(0, 6).toUpperCase()}`;
}
export const isDiscordId = value => DISCORD_ID_RE.test(String(value || '').trim());

// ใครเปิด/ปิดโหมดและเติมเหรียญได้: เจ้าของเซิร์ฟเวอร์หรือแอดมินของเซิร์ฟนั้นเท่านั้น
export function canManageTestMode({ isGuildOwner = false, isAdministrator = false } = {}) {
  return Boolean(isGuildOwner || isAdministrator);
}

export function isTestModeOn(settings) {
  return settings?.testMode === true;
}

// โฟลเดอร์ข้อมูลของออเดอร์จำลองต้องเป็นโฟลเดอร์เดียวกันทุกโปรเซส
// บอทถูก fork ด้วย cwd = bot/ ส่วนเว็บ/ตัวที่เริ่มเอง cwd เป็นรากโปรเจกต์
// ถ้า MEOVV_XM_DATA_DIR เป็นเส้นทางสัมพัทธ์แล้วตีความตาม cwd แต่ละโปรเซส
// จะเปิด cat_cards.db คนละไฟล์: กดครั้งเดียวเกิดออเดอร์สองใบ (ตัวกันซ้ำ
// ในฐานข้อมูลช่วยไม่ได้เพราะอยู่คนละไฟล์) และปุ่มข้อความเฉพาะตัวที่อีก
// โปรเซสรับไปจะบอกไม่พบออเดอร์ ทั้งที่ข้อความสาธารณะเดินปกติ
// กติกาเดียวกับฐานการ์ด: ค่าสัมพัทธ์ยึดรากโปรเจกต์เสมอ ไม่ยึด cwd
export const resolveTestDataDir = resolveCatCardDataDir;

// รากโปรเจกต์จากตำแหน่งไฟล์นี้เอง (lib/ อยู่ใต้รากหนึ่งชั้น) ใช้ยึดเส้นทาง
// ฐานข้อมูลสัมพัทธ์ในตัวสร้างด้านล่าง ไม่ให้ขึ้นกับโฟลเดอร์ทำงานของโปรเซส
export const TEST_MODE_PROJECT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), '..');

// เส้นทางไฟล์ฐานข้อมูล: ค่าสัมพัทธ์ยึดรากโปรเจกต์เสมอ ค่าเต็มใช้ตามนั้น
// ':memory:' และ URI แบบ file: ส่งต่อให้ตัวเปิดฐานข้อมูลตรง ๆ
export function resolveTestDbPath(dbPath, projectRoot = TEST_MODE_PROJECT_ROOT) {
  const raw = String(dbPath || '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  if (!raw || raw === ':memory:' || raw.startsWith('file:')) return raw;
  return path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(projectRoot, raw);
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS test_coin_balances (
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (guild_id, user_id)
);
CREATE TABLE IF NOT EXISTS test_coin_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  reason TEXT NOT NULL,
  actor_id TEXT NOT NULL DEFAULT '',
  ref TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_test_coin_ledger_user ON test_coin_ledger(guild_id, user_id, id);
CREATE TABLE IF NOT EXISTS test_orders (
  ref TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  buyer_id TEXT NOT NULL,
  item_title TEXT NOT NULL,
  role_id TEXT NOT NULL DEFAULT '',
  price REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'awaiting_slip'
    CHECK (status IN ('awaiting_slip', 'slip_submitted', 'approved_test', 'rejected_test', 'cancelled_test', 'delivered_test', 'expired_test')),
  slip_note TEXT NOT NULL DEFAULT '',
  decided_by TEXT NOT NULL DEFAULT '',
  public_channel_id TEXT NOT NULL DEFAULT '',
  public_message_id TEXT NOT NULL DEFAULT '',
  delivered_note TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_test_orders_guild ON test_orders(guild_id, created_at);
`;

// dbPath ชี้ไฟล์เดียวกับ cat_cards.db ได้ (ตารางแยกชื่อ test_* ไม่ชนของเดิม)
// หรือ ':memory:' สำหรับเทสต์
export function createTestModeStore({ dbPath, busyTimeoutMs = 5000 } = {}) {
  if (!dbPath) throw new Error('createTestModeStore ต้องระบุ dbPath');
  // ยึดรากโปรเจกต์ตรงนี้เลย ผู้เรียกส่งเส้นทางสัมพัทธ์มาก็เปิดไฟล์เดียวกัน
  // ทุกโปรเซส ไม่ใช่คนละไฟล์ตามโฟลเดอร์ทำงานของใครของมัน
  const resolvedDbPath = resolveTestDbPath(dbPath);
  if (resolvedDbPath !== ':memory:' && !resolvedDbPath.startsWith('file:')) {
    fs.mkdirSync(path.dirname(resolvedDbPath), { recursive: true });
  }
  const db = new DatabaseSync(resolvedDbPath);
  db.exec(`PRAGMA busy_timeout = ${Math.max(0, Math.floor(Number(busyTimeoutMs) || 0))};`);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA_SQL);
  // ตารางเดิมจากรุ่นก่อนยังไม่มีสถานะยกเลิกและช่องเก็บข้อความสาธารณะ
  // ย้ายตารางแบบเก็บทุกแถวเดิมไว้ ไม่ลบออเดอร์จำลองของใคร
  const tableSql = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'test_orders'"
  ).get()?.sql || '';
  if (!tableSql.includes('delivered_test') || !tableSql.includes('expired_test')) {
    // ตารางรุ่นก่อนอาจมีช่องข้อความสาธารณะแล้ว ต้องย้ายค่าตามไปด้วย ไม่ทิ้ง
    const oldColumns = db.prepare('PRAGMA table_info(test_orders)').all().map(c => c.name);
    const carry = col => (oldColumns.includes(col) ? col : `''`);
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE test_orders_new (
        ref TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        buyer_id TEXT NOT NULL,
        item_title TEXT NOT NULL,
        role_id TEXT NOT NULL DEFAULT '',
        price REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'awaiting_slip'
          CHECK (status IN ('awaiting_slip', 'slip_submitted', 'approved_test', 'rejected_test', 'cancelled_test', 'delivered_test', 'expired_test')),
        slip_note TEXT NOT NULL DEFAULT '',
        decided_by TEXT NOT NULL DEFAULT '',
        public_channel_id TEXT NOT NULL DEFAULT '',
        public_message_id TEXT NOT NULL DEFAULT '',
        delivered_note TEXT NOT NULL DEFAULT '',
        expires_at TEXT NOT NULL DEFAULT '',
        idempotency_key TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO test_orders_new
        (ref, guild_id, buyer_id, item_title, role_id, price, status, slip_note, decided_by, public_channel_id, public_message_id, idempotency_key, created_at, updated_at)
        SELECT ref, guild_id, buyer_id, item_title, role_id, price, status, slip_note, decided_by, ${carry('public_channel_id')}, ${carry('public_message_id')}, ${carry('idempotency_key')}, created_at, updated_at
        FROM test_orders;
      DROP TABLE test_orders;
      ALTER TABLE test_orders_new RENAME TO test_orders;
      CREATE INDEX IF NOT EXISTS idx_test_orders_guild ON test_orders(guild_id, created_at);
      COMMIT;
    `);
  }
  {
    const columns = db.prepare('PRAGMA table_info(test_orders)').all().map(c => c.name);
    for (const col of ['public_channel_id', 'public_message_id', 'delivered_note', 'expires_at', 'idempotency_key']) {
      if (!columns.includes(col)) {
        db.exec(`ALTER TABLE test_orders ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`);
      }
    }
  }
  // กดปุ่มครั้งเดียวต้องได้ออเดอร์ใบเดียว: คีย์ประจำ interaction ชนกัน
  // ข้ามโปรเซสก็สร้างซ้ำไม่ได้ ฐานข้อมูลเป็นคนตัดสิน ไม่ใช่หน่วยความจำ
  // ฐานเดิมจากช่วงที่ยังไม่มีดัชนีเฉพาะอาจมีคีย์ซ้ำค้างอยู่ ถ้าสร้างดัชนี
  // ตรง ๆ จะพังทุกครั้งที่เปิดจนแผงจำลองใช้ไม่ได้เลย ล้างคีย์ของใบหลัง
  // ทิ้งก่อน เก็บคีย์ไว้ที่ใบแรกสุดของแต่ละคีย์ ออเดอร์ทุกใบยังอยู่ครบ
  // ไม่ลบใบไหนทิ้ง แค่ใบหลังจะไม่ถูกหยิบมาเป็นใบเดิมของคีย์นั้นอีก
  {
    const indexSql = db.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_test_orders_idempotency'"
    ).get()?.sql || '';
    const needsUniqueIndex = !/CREATE UNIQUE INDEX/i.test(indexSql);
    if (needsUniqueIndex) {
      try {
        db.exec(`
          BEGIN IMMEDIATE;
          UPDATE test_orders SET idempotency_key = ''
          WHERE idempotency_key != '' AND EXISTS (
            SELECT 1 FROM test_orders AS earlier
            WHERE earlier.idempotency_key = test_orders.idempotency_key
              AND (earlier.created_at < test_orders.created_at
                OR (earlier.created_at = test_orders.created_at
                  AND earlier.rowid < test_orders.rowid))
          );
          DROP INDEX IF EXISTS idx_test_orders_idempotency;
          CREATE UNIQUE INDEX idx_test_orders_idempotency
            ON test_orders(idempotency_key) WHERE idempotency_key != '';
          COMMIT;
        `);
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { /* ไม่มีธุรกรรมค้างอยู่ */ }
        throw err;
      }
    }
  }

  const stmt = {
    balanceRow: db.prepare('SELECT balance FROM test_coin_balances WHERE guild_id = ? AND user_id = ?'),
    upsertBalance: db.prepare(`INSERT INTO test_coin_balances (guild_id, user_id, balance, updated_at)
      VALUES (?, ?, ?, ?) ON CONFLICT(guild_id, user_id)
      DO UPDATE SET balance = excluded.balance, updated_at = excluded.updated_at`),
    insertLedger: db.prepare(`INSERT INTO test_coin_ledger
      (guild_id, user_id, delta, balance_after, reason, actor_id, ref, at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
    ledgerByRef: db.prepare(`SELECT id FROM test_coin_ledger
      WHERE guild_id = ? AND user_id = ? AND reason = ? AND ref = ? LIMIT 1`),
    insertOrder: db.prepare(`INSERT INTO test_orders
      (ref, guild_id, buyer_id, item_title, role_id, price, status, expires_at, idempotency_key, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'awaiting_slip', ?, ?, ?, ?)`),
    orderByIdempotencyKey: db.prepare(
      "SELECT * FROM test_orders WHERE idempotency_key = ? AND idempotency_key != '' LIMIT 1"),
    recentTestRoleBuy: db.prepare(`SELECT * FROM test_orders
      WHERE guild_id = ? AND buyer_id = ? AND item_title = ? AND price = ?
        AND status = 'delivered_test' AND created_at >= ?
      ORDER BY created_at DESC LIMIT 1`),
    // ใบที่ยังเปิดอยู่ของผู้ซื้อคนเดิมในเซิร์ฟเดิม ใช้เป็นตัวกันสร้างซ้ำ
    // ไม่ผูกชื่อสินค้า/ราคา เพราะปุ่มสาธารณะหยิบรายการยศแรก ส่วนร้านในแชท
    // หยิบสินค้าแรกในแคตตาล็อก ชื่อกับราคาเลยต่างกันทั้งที่เป็นการกดรอบเดียว
    // และนับใบที่ส่งสลิปแล้วด้วย ไม่งั้นกดสร้างซ้ำหลังส่งสลิปจะได้ใบที่สอง
    // ไม่ตัดด้วยเวลา: เดิมกันซ้ำแค่หกสิบวินาที กดสร้างอีกครั้งหลังจากนั้น
    // ทั้งที่ใบเดิมยังเปิดอยู่ก็ได้ใบใหม่และข้อความสาธารณะใบที่สองในห้อง
    // หน้าร้านทันที ใบเดิมหมดอายุเมื่อไรตัวเรียกจะปิดใบแล้วค่อยสร้างใหม่
    openOrder: db.prepare(`SELECT * FROM test_orders
      WHERE guild_id = ? AND buyer_id = ?
        AND status IN ('awaiting_slip', 'slip_submitted')
      ORDER BY created_at DESC LIMIT 1`),
    updateDelivered: db.prepare(`UPDATE test_orders
      SET status = 'delivered_test', delivered_note = ?, decided_by = ?, updated_at = ?
      WHERE ref = ? AND status = 'approved_test'`),
    expireOrder: db.prepare(`UPDATE test_orders
      SET status = 'expired_test', updated_at = ?
      WHERE ref = ? AND status IN ('awaiting_slip', 'slip_submitted')`),
    staleOrders: db.prepare(`SELECT ref FROM test_orders
      WHERE status IN ('awaiting_slip', 'slip_submitted')
        AND ((expires_at != '' AND expires_at <= ?) OR (expires_at = '' AND created_at <= ?))
      ORDER BY created_at ASC LIMIT 200`),
    orderRow: db.prepare('SELECT * FROM test_orders WHERE ref = ?'),
    // เปลี่ยนสถานะแบบมีเงื่อนไขสถานะเดิม กดตัดสินพร้อมกันสองทาง
    // มีทางเดียวที่เปลี่ยนได้ อีกทางเห็นว่าใบนี้ปิดไปแล้ว
    updateOrderIfStatus: db.prepare(`UPDATE test_orders
      SET status = ?, slip_note = ?, decided_by = ?, updated_at = ?
      WHERE ref = ? AND status = ?`),
    // ยกเลิกแบบตัดสินในคำสั่งเดียว: ส่งสลิปแข่งกันเข้ามาก่อนเสี้ยววินาที
    // ก็ยังยกเลิกได้และข้อความสลิปเดิมไม่หาย ไม่ใช่ตอบว่าใบปิดไปแล้ว
    // ทั้งที่สถานะจริงคือส่งสลิปแล้วและยังยกเลิกได้อยู่
    cancelOrder: db.prepare(`UPDATE test_orders
      SET status = 'cancelled_test', decided_by = ?, updated_at = ?
      WHERE ref = ? AND status IN ('awaiting_slip', 'slip_submitted')`),
    // เขียนเลขข้อความสาธารณะแบบมีเงื่อนไขค่าเดิม สองทางอ่านค่าว่างพร้อมกัน
    // แล้วเขียนแข่งกัน ทางที่มาทีหลังต้องแพ้ ไม่เขียนทับใบแรกจนใบแรก
    // กลายเป็นใบลอยที่ไม่มีใครแก้สถานะให้อีก
    updatePublicMessageIfCurrent: db.prepare(`UPDATE test_orders
      SET public_channel_id = ?, public_message_id = ?, updated_at = ?
      WHERE ref = ? AND public_message_id = ?`),
    // จองสิทธิ์โพสต์ข้อความสาธารณะแบบมีเงื่อนไขค่าเดิม โปรเซสที่จองได้
    // เท่านั้นที่โพสต์ อีกโปรเซสรอแล้วแก้ข้อความใบเดียวกันแทน
    claimPublicMessage: db.prepare(`UPDATE test_orders
      SET public_channel_id = ?, public_message_id = ?, updated_at = ?
      WHERE ref = ? AND public_message_id = ?`)
  };

  let inTransaction = false;
  function tx(fn) {
    if (inTransaction) return fn();
    db.exec('BEGIN IMMEDIATE');
    inTransaction = true;
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ปิดไปแล้ว */ }
      throw err;
    } finally {
      inTransaction = false;
    }
  }

  const iso = nowMs => new Date(nowMs).toISOString();
  const balanceOf = (guildId, userId) => stmt.balanceRow.get(guildId, userId)?.balance || 0;

  // ประตูเดียวของทุกการกระทำ: โหมดปิด = ทำอะไรกับของจำลองไม่ได้เลย
  function gate({ guildId, userId, testModeOn }) {
    if (!isDiscordId(guildId)) return 'ใช้ได้เฉพาะในเซิร์ฟเวอร์ Discord เท่านั้น';
    if (userId !== undefined && !isDiscordId(userId)) return 'ไม่พบสมาชิกที่ถูกต้อง';
    if (testModeOn !== true) {
      return 'เซิร์ฟเวอร์นี้ยังไม่ได้เปิดโหมดจำลอง (เจ้าของเซิร์ฟเวอร์/แอดมินเปิดด้วย /โหมดจำลอง เปิด ก่อน)';
    }
    return '';
  }

  // เลขอ้างอิงต้องเป็นของเซิร์ฟเวอร์เดียวกับที่กดปุ่มอยู่ ไม่งั้นคนในเซิร์ฟ
  // หนึ่งหยิบเลขของอีกเซิร์ฟไปส่งสลิป/ตัดสิน/ยกเลิกข้ามเซิร์ฟได้ และ
  // สถานะโหมดจำลองของเซิร์ฟที่กดก็ไม่ใช่ของเซิร์ฟเจ้าของใบ
  // ไม่แนบใบกลับไปในผลลัพธ์ จะได้ไม่โชว์สถานะของเซิร์ฟอื่นให้คนกดเห็น
  function wrongGuild(order, guildId) {
    if (guildId === undefined || guildId === null || guildId === '') return '';
    if (String(order.guildId) === String(guildId)) return '';
    return 'ออเดอร์จำลองใบนี้ไม่ได้อยู่ในเซิร์ฟเวอร์นี้ กดทำรายการจากเซิร์ฟเวอร์เจ้าของออเดอร์เท่านั้น';
  }

  function moveCoins({ guildId, userId, delta, reason, actorId = '', ref = '', nowMs }) {
    const next = balanceOf(guildId, userId) + delta;
    if (next < 0) return null;
    stmt.upsertBalance.run(guildId, userId, next, iso(nowMs));
    stmt.insertLedger.run(guildId, userId, delta, next, reason, String(actorId || ''), String(ref || ''), iso(nowMs));
    return next;
  }

  const rowToOrder = row => (row ? {
    ref: row.ref,
    guildId: row.guild_id,
    buyerId: row.buyer_id,
    itemTitle: row.item_title,
    roleId: row.role_id,
    price: row.price,
    status: row.status,
    slipNote: row.slip_note,
    decidedBy: row.decided_by,
    publicChannelId: row.public_channel_id || '',
    publicMessageId: row.public_message_id || '',
    deliveredNote: row.delivered_note || '',
    simulatedDelivered: row.status === 'delivered_test',
    expiresAt: row.expires_at || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isTest: true,
    delivered: false // ออเดอร์จำลองไม่ส่งของอะไรเลย ไม่ว่าสถานะไหน
  } : null);

  // หมดอายุเองเมื่อค้างเกินเวลา ใช้ได้แม้ปิดโหมดจำลองไปแล้ว (งานเก็บกวาด)
  // แถวเก่าไม่มี expires_at ให้นับจากเวลาเริ่มสร้างแทน
  function expireIfStale(order, nowMs) {
    if (!order || !['awaiting_slip', 'slip_submitted'].includes(order.status)) return false;
    const deadline = order.expiresAt
      ? Date.parse(order.expiresAt)
      : Date.parse(order.createdAt) + TEST_ORDER_TTL_MS;
    if (!Number.isFinite(deadline) || deadline > nowMs) return false;
    return stmt.expireOrder.run(iso(nowMs), order.ref).changes > 0;
  }

  return {
    // เส้นทางไฟล์จริงหลังยึดรากโปรเจกต์แล้ว ไว้ตรวจว่าเปิดไฟล์เดียวกัน
    dbPath: resolvedDbPath,
    // อ่านยอดได้เสมอ (แม้ปิดโหมด) จะได้เห็นว่าเหลือเท่าไร แต่ใช้ไม่ได้ถ้าโหมดปิด
    getTestBalance(guildId, userId) {
      if (!isDiscordId(guildId) || !isDiscordId(userId)) return 0;
      return balanceOf(String(guildId), String(userId));
    },

    // แอดมินเติมเหรียญจำลองให้สมาชิก (ชั้นบอทตรวจสิทธิ์แอดมินก่อนเรียก)
    grantTestCoins({ guildId, userId, amount, actorId = '', testModeOn, nowMs = Date.now() } = {}) {
      const blocked = gate({ guildId, userId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      const value = Math.floor(Number(amount) || 0);
      if (value <= 0 || value > TEST_GRANT_MAX) {
        return { ok: false, reason: `จำนวนเหรียญจำลองต้องอยู่ระหว่าง 1 ถึง ${TEST_GRANT_MAX.toLocaleString('th-TH')}` };
      }
      return tx(() => ({
        ok: true,
        granted: value,
        balance: moveCoins({
          guildId: String(guildId), userId: String(userId), delta: value,
          reason: 'admin_grant', actorId, nowMs
        })
      }));
    },

    // เหรียญจำลองรายวัน: ไม่เช็กอายุบัญชี (จุดที่ลองใช้จริงติด) วันละครั้งตามเวลาไทย
    claimTestDaily({ guildId, userId, testModeOn, nowMs = Date.now() } = {}) {
      const blocked = gate({ guildId, userId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      const today = bangkokDateKey(nowMs);
      return tx(() => {
        if (stmt.ledgerByRef.get(String(guildId), String(userId), 'test_daily', today)) {
          return { ok: false, reason: 'วันนี้รับเหรียญจำลองไปแล้ว พรุ่งนี้มาใหม่นะ', balance: balanceOf(String(guildId), String(userId)) };
        }
        return {
          ok: true,
          granted: CAT_CARDS_CONFIG.dailyCoins,
          balance: moveCoins({
            guildId: String(guildId), userId: String(userId),
            delta: CAT_CARDS_CONFIG.dailyCoins, reason: 'test_daily', ref: today, nowMs
          })
        };
      });
    },

    // เปิดซองจำลองด้วยเหรียญจำลอง: สุ่มจริงตามเรตเดิม แต่การ์ดไม่เข้าคอลเลกชัน
    // และไม่แตะเหรียญแสงดาวจริงของผู้เล่นเลย
    openTestPack({ guildId, userId, testModeOn, rng = Math.random, nowMs = Date.now() } = {}) {
      const blocked = gate({ guildId, userId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      const cost = CAT_CARDS_CONFIG.packCost;
      return tx(() => {
        const balance = balanceOf(String(guildId), String(userId));
        if (balance < cost) {
          return { ok: false, reason: `เหรียญจำลองไม่พอ (มี ${balance} ต้องใช้ ${cost}) รับรายวันด้วย /โหมดจำลอง รายวัน หรือให้แอดมินเติมให้`, balance };
        }
        const next = moveCoins({
          guildId: String(guildId), userId: String(userId), delta: -cost,
          reason: 'test_pack', nowMs
        });
        const cards = [];
        let pity = 0;
        for (let i = 0; i < CAT_CARDS_CONFIG.cardsPerPack; i += 1) {
          const drawn = drawCard({ rng, pity, nowMs });
          pity = drawn.nextPity;
          cards.push({ ...drawn.card, pityTriggered: drawn.pityTriggered });
        }
        return { ok: true, cards, cost, balance: next, isTest: true, savedToCollection: false };
      });
    },

    // ออเดอร์จำลอง: ไม่ตัดสต็อก ไม่สร้างออเดอร์จริงใน web_orders
    // กดครั้งเดียวได้ใบเดียว: interaction เดิมส่งซ้ำ (บอทสองตัวรับพร้อมกัน)
    // เจอคีย์เดิมคืนใบเดิม (ดัชนีเฉพาะในฐานข้อมูลตัดสิน) กดปุ่มรัว ๆ กด
    // ข้ามสายสาธารณะ/เฉพาะตัว หรือกดอีกครั้งทีหลัง ก็ใช้ใบที่ยังเปิดอยู่
    // ใบเดิมแทนใบใหม่ จนกว่าใบนั้นจะปิดหรือหมดอายุ
    // ทั้งหมดอยู่ในธุรกรรม BEGIN IMMEDIATE โปรเซสอื่นที่เปิดไฟล์เดียวกัน
    // ต้องรอและเห็นใบเดิม ไม่สร้างแข่งกันได้
    createTestOrder({ guildId, buyerId, itemTitle, roleId = '', price = 0, testModeOn, ttlMs = TEST_ORDER_TTL_MS, nowMs = Date.now(), idempotencyKey = '' } = {}) {
      const blocked = gate({ guildId, userId: buyerId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      const title = String(itemTitle || '').trim().slice(0, 100) || 'สินค้าจำลอง';
      const cleanPrice = Math.max(0, Math.round((Number(price) || 0) * 100) / 100);
      const key = String(idempotencyKey || '').trim().slice(0, 120);
      return tx(() => {
        if (key) {
          const same = rowToOrder(stmt.orderByIdempotencyKey.get(key));
          if (same) return { ok: true, duplicate: true, order: same };
        }
        // ใบเปิดอยู่ใบเดียวต่อผู้ซื้อต่อเซิร์ฟ ไม่ว่าจะกดสร้างซ้ำเมื่อไร
        // ใบที่ค้างจนหมดอายุปิดทิ้งก่อน แล้วค่อยดูว่ามีใบเปิดใบอื่นเหลือไหม
        for (let guard = 0; guard < 20; guard += 1) {
          const open = rowToOrder(stmt.openOrder.get(String(guildId), String(buyerId)));
          if (!open) break;
          if (!expireIfStale(open, nowMs)) {
            return { ok: true, duplicate: true, order: open };
          }
        }
        const ref = testOrderRefForKey(key) || `TEST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const ttl = Math.min(24 * 60 * 60 * 1000, Math.max(60 * 1000, Number(ttlMs) || TEST_ORDER_TTL_MS));
        try {
          stmt.insertOrder.run(
            ref, String(guildId), String(buyerId), title,
            isDiscordId(roleId) ? String(roleId) : '',
            cleanPrice,
            iso(nowMs + ttl), key, iso(nowMs), iso(nowMs)
          );
        } catch (err) {
          // อีกโปรเซสสร้างใบเดียวกันตัดหน้าไปเสี้ยววินาที คืนใบนั้นแทน
          if (/unique|constraint/i.test(String(err?.message || ''))) {
            const same = (key && rowToOrder(stmt.orderByIdempotencyKey.get(key)))
              || rowToOrder(stmt.orderRow.get(ref));
            if (same) return { ok: true, duplicate: true, order: same };
          }
          throw err;
        }
        return { ok: true, duplicate: false, order: rowToOrder(stmt.orderRow.get(ref)) };
      });
    },

    // ลองซื้อยศด้วยเครดิตจำลอง: เดินวงซื้อครบโดยไม่แตะเงินจริง
    // ร้านปิด ไม่มีเบอร์รับเงิน ไม่มีรายการยศ หรือกระเป๋าจริงเป็นศูนย์ก็ลองใช้ได้
    // เครดิตไม่พอระบบเติมเครดิตจำลองให้พอดีราคาก่อน แล้วหักครั้งเดียว
    // กดรัวติดกัน (หรือบอทสองตัวรับพร้อมกัน) เจอใบเดิมคืนผลเดิม ไม่หักซ้ำ
    // อยากลองรอบใหม่จริง ๆ ส่ง roundKey ใหม่มา จะข้ามใบเดิมในหน้าต่างกันซ้ำ
    // ไม่มอบยศจริง ไม่ตัดสต็อก ไม่สร้างออเดอร์จริง สถานะจบที่ delivered_test
    buyTestRole({ guildId, buyerId, itemTitle, roleId = '', price = 0, testModeOn, nowMs = Date.now(), idempotencyKey = '', roundKey = '' } = {}) {
      const blocked = gate({ guildId, userId: buyerId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      const title = String(itemTitle || '').trim().slice(0, 100) || 'ยศจำลอง';
      // ราคาเครดิตจำลองเป็นจำนวนเต็ม ไม่มีรายการ/ราคาเป็นศูนย์ใช้ 100 เครดิต
      const cost = Math.max(1, Math.ceil(Number(price) || 0)) || 100;
      const testCost = Number(price) > 0 ? cost : 100;
      const key = String(idempotencyKey || '').trim().slice(0, 120);
      const round = String(roundKey || '').trim().slice(0, 80);
      return tx(() => {
        if (key) {
          const same = rowToOrder(stmt.orderByIdempotencyKey.get(key));
          if (same) {
            return {
              ok: true, duplicate: true, order: same, cost: testCost,
              balance: balanceOf(String(guildId), String(buyerId)),
              grantedRole: false, realMoneyMoved: false
            };
          }
        }
        if (!round) {
          const recent = rowToOrder(stmt.recentTestRoleBuy.get(
            String(guildId), String(buyerId), title, testCost, iso(nowMs - 60000)));
          if (recent) {
            return {
              ok: true, duplicate: true, order: recent, cost: testCost,
              balance: balanceOf(String(guildId), String(buyerId)),
              grantedRole: false, realMoneyMoved: false
            };
          }
        }
        const ref = testOrderRefForKey(key || (round ? `test-role-round:${guildId}:${buyerId}:${round}` : ''))
          || `TEST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const orderKey = key || (round ? `test-role-round:${guildId}:${buyerId}:${round}` : '');
        try {
          stmt.insertOrder.run(
            ref, String(guildId), String(buyerId), title,
            isDiscordId(roleId) ? String(roleId) : '',
            testCost, iso(nowMs + TEST_ORDER_TTL_MS), orderKey, iso(nowMs), iso(nowMs)
          );
        } catch (err) {
          if (orderKey && /unique|constraint/i.test(String(err?.message || ''))) {
            const same = rowToOrder(stmt.orderByIdempotencyKey.get(orderKey));
            if (same) {
              return {
                ok: true, duplicate: true, order: same, cost: testCost,
                balance: balanceOf(String(guildId), String(buyerId)),
                grantedRole: false, realMoneyMoved: false
              };
            }
          }
          throw err;
        }
        // เครดิตจำลองไม่พอ เติมให้พอดีก่อนหัก จะได้ลองวงซื้อได้ทันที
        // ทุกยอดอยู่ในบัญชีเครดิตจำลองเท่านั้น แยกจากกระเป๋าเงินจริงเด็ดขาด
        let balance = balanceOf(String(guildId), String(buyerId));
        let credited = 0;
        if (balance < testCost) {
          credited = testCost - balance;
          balance = moveCoins({
            guildId: String(guildId), userId: String(buyerId), delta: credited,
            reason: 'test_role_credit', ref, nowMs
          });
        }
        balance = moveCoins({
          guildId: String(guildId), userId: String(buyerId), delta: -testCost,
          reason: 'test_role_buy', ref, nowMs
        });
        const note = `จำลองมอบยศ: ${title} — หักเครดิตจำลอง ${testCost} ไม่ได้มอบยศจริงและไม่แตะเงินจริง`;
        db.prepare(`UPDATE test_orders
          SET status = 'delivered_test', delivered_note = ?, slip_note = ?, updated_at = ?
          WHERE ref = ?`).run(note, 'จ่ายด้วยเครดิตจำลอง (จำลอง)', iso(nowMs), ref);
        return {
          ok: true, duplicate: false, order: rowToOrder(stmt.orderRow.get(ref)),
          cost: testCost, credited, balance,
          grantedRole: false, realMoneyMoved: false
        };
      });
    },

    getTestOrder(ref) {
      return rowToOrder(stmt.orderRow.get(String(ref || '').trim().toUpperCase()));
    },

    // ออเดอร์จำลองของเซิร์ฟนี้สำหรับงานกวาดข้อความซ้ำในห้องหน้าร้าน
    // ตัวกวาดต้องรู้สถานะจริงและเลขข้อความหลักของทุกใบที่เจอในห้อง
    // จะได้แก้ใบหลักให้ตรงก่อนลบใบซ้ำ ไม่ตัดสินจากข้อความเก่าอย่างเดียว
    listTestOrdersForGuild(guildId, { limit = 500 } = {}) {
      if (!isDiscordId(guildId)) return [];
      const capped = Math.max(1, Math.min(2000, Math.floor(Number(limit) || 500)));
      return db.prepare(`SELECT * FROM test_orders
        WHERE guild_id = ? ORDER BY created_at DESC LIMIT ?`)
        .all(String(guildId), capped)
        .map(rowToOrder);
    },

    // รับใบที่อีกเครื่องสร้างไว้เข้าฐานเครื่องนี้จากข้อมูลบนข้อความ
    // สาธารณะ มีใบอยู่แล้วคืนใบเดิม ไม่เขียนทับสถานะที่เดินไปแล้ว
    adoptTestOrder({ ref, guildId, buyerId, itemTitle, price = 0, status = 'awaiting_slip', publicChannelId = '', publicMessageId = '', nowMs = Date.now() } = {}) {
      const cleanRef = String(ref || '').trim().toUpperCase();
      if (!/^TEST-[A-Z0-9]+$/.test(cleanRef) || !isDiscordId(guildId) || !isDiscordId(buyerId)) return null;
      const existing = rowToOrder(stmt.orderRow.get(cleanRef));
      if (existing) return existing;
      const safeStatus = TEST_ORDER_STATUSES.includes(status) ? status : 'awaiting_slip';
      try {
        db.prepare(`INSERT INTO test_orders
          (ref, guild_id, buyer_id, item_title, role_id, price, status, public_channel_id, public_message_id, expires_at, idempotency_key, created_at, updated_at)
          VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, '', ?, ?)`).run(
          cleanRef, String(guildId), String(buyerId),
          String(itemTitle || 'สินค้าจำลอง').trim().slice(0, 100) || 'สินค้าจำลอง',
          Math.max(0, Number(price) || 0), safeStatus,
          isDiscordId(publicChannelId) ? String(publicChannelId) : '',
          isDiscordId(publicMessageId) ? String(publicMessageId) : '',
          iso(nowMs + TEST_ORDER_TTL_MS), iso(nowMs), iso(nowMs));
      } catch {
        return rowToOrder(stmt.orderRow.get(cleanRef));
      }
      return rowToOrder(stmt.orderRow.get(cleanRef));
    },

    // ส่งสลิปจำลอง: เก็บแค่ข้อความที่พิมพ์ ไม่ตรวจธนาคาร ไม่แตะเงินจริง
    submitTestSlip({ ref, guildId, buyerId, slipNote = '', testModeOn, nowMs = Date.now() } = {}) {
      const order = rowToOrder(stmt.orderRow.get(String(ref || '').trim().toUpperCase()));
      if (!order) return { ok: false, reason: 'ไม่พบออเดอร์จำลองนี้' };
      const guildBlocked = wrongGuild(order, guildId);
      if (guildBlocked) return { ok: false, reason: guildBlocked };
      const blocked = gate({ guildId: order.guildId, userId: buyerId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      if (order.buyerId !== String(buyerId)) return { ok: false, reason: 'ออเดอร์จำลองนี้ไม่ใช่ของคุณ' };
      if (expireIfStale(order, nowMs)) {
        return { ok: false, reason: 'ออเดอร์จำลองนี้หมดอายุแล้ว สร้างใบใหม่เพื่อลองใหม่', order: rowToOrder(stmt.orderRow.get(order.ref)) };
      }
      if (order.status !== 'awaiting_slip') {
        return { ok: false, reason: `ออเดอร์จำลองนี้ส่งสลิปไปแล้วหรือปิดไปแล้ว (ตอนนี้ ${testOrderStatusLabel(order.status)})`, order };
      }
      const note = String(slipNote || '').trim().slice(0, 300) || 'สลิปจำลอง';
      const upd = stmt.updateOrderIfStatus.run('slip_submitted', note, '', iso(nowMs), order.ref, 'awaiting_slip');
      if (!upd.changes) {
        const fresh = rowToOrder(stmt.orderRow.get(order.ref));
        return { ok: false, reason: `ออเดอร์จำลองนี้ส่งสลิปไปแล้วหรือปิดไปแล้ว (ตอนนี้ ${testOrderStatusLabel(fresh?.status)})`, order: fresh };
      }
      return { ok: true, order: rowToOrder(stmt.orderRow.get(order.ref)) };
    },

    // แอดมินอนุมัติ/ปฏิเสธสลิปจำลอง: เปลี่ยนแค่สถานะในตารางจำลอง
    // ไม่มอบยศ ไม่ส่งของ ไม่เปิดสิทธิ์ — ผลลัพธ์บอกชัดทุกครั้ง
    decideTestOrder({ ref, guildId, approve, actorId = '', testModeOn, nowMs = Date.now() } = {}) {
      const order = rowToOrder(stmt.orderRow.get(String(ref || '').trim().toUpperCase()));
      if (!order) return { ok: false, reason: 'ไม่พบออเดอร์จำลองนี้' };
      const guildBlocked = wrongGuild(order, guildId);
      if (guildBlocked) return { ok: false, reason: guildBlocked };
      const blocked = gate({ guildId: order.guildId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      if (expireIfStale(order, nowMs)) {
        return { ok: false, reason: 'ออเดอร์จำลองนี้หมดอายุแล้ว ตัดสินสลิปจำลองต่อไม่ได้', order: rowToOrder(stmt.orderRow.get(order.ref)) };
      }
      if (order.status !== 'slip_submitted') {
        return { ok: false, reason: `ตัดสินได้เฉพาะออเดอร์ที่ส่งสลิปจำลองแล้ว (ตอนนี้ ${testOrderStatusLabel(order.status)})`, order };
      }
      const status = approve ? 'approved_test' : 'rejected_test';
      const upd = stmt.updateOrderIfStatus.run(status, order.slipNote, String(actorId || ''), iso(nowMs), order.ref, 'slip_submitted');
      if (!upd.changes) {
        const fresh = rowToOrder(stmt.orderRow.get(order.ref));
        return { ok: false, reason: `ตัดสินได้เฉพาะออเดอร์ที่ส่งสลิปจำลองแล้ว (ตอนนี้ ${testOrderStatusLabel(fresh?.status)})`, order: fresh };
      }
      return {
        ok: true,
        order: rowToOrder(stmt.orderRow.get(order.ref)),
        delivered: false,
        grantedRole: false,
        // อนุมัติแล้วยังต้องกดส่งมอบจำลองอีกขั้นถึงจะครบวง ปฏิเสธคือจบเลย
        simulatedDeliveryPending: Boolean(approve)
      };
    },

    // ส่งมอบจำลองหลังอนุมัติสลิปจำลอง: บันทึกข้อความจำลองเท่านั้น
    // ไม่มอบยศ ไม่ส่งคีย์ ไม่เปิดสิทธิ์ใด ๆ เรียกซ้ำหลังส่งแล้วไม่ได้
    deliverTestOrder({ ref, guildId, actorId = '', testModeOn, nowMs = Date.now() } = {}) {
      const order = rowToOrder(stmt.orderRow.get(String(ref || '').trim().toUpperCase()));
      if (!order) return { ok: false, reason: 'ไม่พบออเดอร์จำลองนี้' };
      const guildBlocked = wrongGuild(order, guildId);
      if (guildBlocked) return { ok: false, reason: guildBlocked };
      const blocked = gate({ guildId: order.guildId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      if (order.status !== 'approved_test') {
        return { ok: false, reason: `ส่งจำลองได้เฉพาะออเดอร์ที่อนุมัติสลิปจำลองแล้ว (ตอนนี้ ${testOrderStatusLabel(order.status)})`, order };
      }
      const note = `ส่งจำลอง: ${order.itemTitle} — ไม่ได้มอบยศ/ของ/สิทธิ์จริง`;
      const upd = stmt.updateDelivered.run(note, String(actorId || order.decidedBy || ''), iso(nowMs), order.ref);
      if (!upd.changes) {
        const fresh = rowToOrder(stmt.orderRow.get(order.ref));
        return {
          ok: false,
          reason: `ส่งจำลองไม่ได้แล้ว ตอนนี้ออเดอร์จำลองนี้${testOrderStatusLabel(fresh?.status)}`,
          order: fresh
        };
      }
      return {
        ok: true,
        order: rowToOrder(stmt.orderRow.get(order.ref)),
        delivered: false,
        simulatedDelivered: true,
        grantedRole: false,
        realMoneyMoved: false
      };
    },

    // กวาดออเดอร์จำลองที่ค้างหมดอายุ ทำงานแม้ปิดโหมดจำลองแล้ว
    // ออเดอร์กลุ่มนี้ไม่เคยจองสต็อก/คูปองจริง จึงไม่มีอะไรต้องคืน แค่ปิดใบ
    expireStaleTestOrders({ nowMs = Date.now() } = {}) {
      const cutoff = iso(nowMs);
      const legacyCutoff = iso(nowMs - TEST_ORDER_TTL_MS);
      const expired = [];
      for (const { ref } of stmt.staleOrders.all(cutoff, legacyCutoff)) {
        if (stmt.expireOrder.run(cutoff, ref).changes > 0) expired.push(ref);
      }
      return { expired, count: expired.length };
    },

    // ยกเลิกออเดอร์จำลอง: ผู้ซื้อกดเองหรือแอดมินกดให้ เฉพาะใบที่ยังไม่ตัดสิน
    cancelTestOrder({ ref, guildId, actorId = '', isManager = false, testModeOn, nowMs = Date.now() } = {}) {
      const order = rowToOrder(stmt.orderRow.get(String(ref || '').trim().toUpperCase()));
      if (!order) return { ok: false, reason: 'ไม่พบออเดอร์จำลองนี้' };
      const guildBlocked = wrongGuild(order, guildId);
      if (guildBlocked) return { ok: false, reason: guildBlocked };
      const blocked = gate({ guildId: order.guildId, userId: actorId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      if (order.buyerId !== String(actorId) && !isManager) {
        return { ok: false, reason: 'ออเดอร์จำลองนี้ไม่ใช่ของคุณ ยกเลิกแทนกันไม่ได้' };
      }
      // ไม่ตัดสินจากภาพสถานะที่อ่านมาก่อน ให้คำสั่งเดียวในฐานข้อมูลตัดสิน
      // ส่งสลิปแข่งเข้ามาก่อนก็ยังยกเลิกได้ (ใบที่ส่งสลิปแล้วยกเลิกได้อยู่)
      // ส่วนใบที่อีกทางตัดสิน/ยกเลิกไปก่อน จะได้สถานะจริงกลับไปตอบ
      const upd = stmt.cancelOrder.run(String(actorId || ''), iso(nowMs), order.ref);
      if (!upd.changes) {
        const fresh = rowToOrder(stmt.orderRow.get(order.ref));
        return {
          ok: false,
          reason: `ยกเลิกไม่ได้แล้ว ตอนนี้ออเดอร์จำลองนี้${testOrderStatusLabel(fresh?.status)}`,
          order: fresh
        };
      }
      return { ok: true, order: rowToOrder(stmt.orderRow.get(order.ref)), delivered: false, grantedRole: false };
    },

    // จำข้อความสาธารณะประจำออเดอร์ไว้ จะได้แก้ข้อความเดิมทุกขั้น
    // ไม่โพสต์ใบใหม่ซ้ำจนสถานะเก่าค้างในห้อง ถ้ามีเลขข้อความจริงอยู่แล้ว
    // ห้ามเขียนทับเป็นใบอื่น ไม่งั้นใบแรกจะค้างสถานะเก่าในห้องตลอดไป
    // expectedMessageId คือค่าเดิมที่ผู้เรียกเห็นตอนตัดสินใจเขียน ถ้าค่าใน
    // ฐานข้อมูลขยับไปแล้วระหว่างนั้น การเขียนต้องแพ้และคืนใบล่าสุดกลับไป
    // ไม่ส่งค่านี้มาก็ใช้ค่าที่อ่านได้ตอนเริ่มเป็นเงื่อนไขอยู่ดี
    setTestOrderPublicMessage(ref, channelId, messageId, nowMs = Date.now(), expectedMessageId) {
      const order = rowToOrder(stmt.orderRow.get(String(ref || '').trim().toUpperCase()));
      if (!order) return { ok: false, reason: 'ไม่พบออเดอร์จำลองนี้' };
      if (!isDiscordId(channelId) || !isDiscordId(messageId)) {
        return { ok: false, reason: 'ห้องหรือข้อความปลายทางไม่ถูกต้อง' };
      }
      const current = String(order.publicMessageId || '');
      if (current.startsWith('claim:')) {
        return { ok: false, pending: true, reason: 'อีกทางกำลังโพสต์ข้อความสาธารณะของออเดอร์นี้อยู่', order };
      }
      if (isDiscordId(current) && current !== String(messageId)) {
        return { ok: false, reason: 'ออเดอร์นี้มีข้อความสาธารณะอยู่แล้ว', order };
      }
      const expected = expectedMessageId === undefined ? current : String(expectedMessageId || '');
      const upd = stmt.updatePublicMessageIfCurrent.run(
        String(channelId), String(messageId), iso(nowMs), order.ref, expected);
      const fresh = rowToOrder(stmt.orderRow.get(order.ref));
      if (!upd.changes) {
        return { ok: false, reason: 'ออเดอร์นี้มีข้อความสาธารณะอยู่แล้ว', order: fresh };
      }
      return { ok: true, order: fresh };
    },

    // จองสิทธิ์โพสต์ข้อความสาธารณะก่อนส่งจริง เก็บเครื่องหมายจองไว้ในช่อง
    // เลขข้อความชั่วคราว (claim:<เวลาที่จอง>:<ค่าสุ่ม>) ฐานข้อมูลตัดสินว่า
    // ใครได้จอง โปรเซสอื่นเห็นเครื่องหมายแล้วรอแก้ใบเดียวกัน ไม่โพสต์ซ้ำ
    // เครื่องหมายค้างเกินสามสิบวินาทีถือว่าเจ้าของหายไป จองทับได้
    // replaceMessageId ใช้เฉพาะตอนข้อความเดิมหายไปจากห้องจริง ๆ
    claimTestOrderPublicMessage(ref, channelId, claimId, { replaceMessageId = '', nowMs = Date.now() } = {}) {
      const order = rowToOrder(stmt.orderRow.get(String(ref || '').trim().toUpperCase()));
      if (!order) return { ok: false, reason: 'ไม่พบออเดอร์จำลองนี้' };
      if (!isDiscordId(channelId) || !/^claim:\d+:[A-Za-z0-9_-]{6,40}$/.test(String(claimId || ''))) {
        return { ok: false, reason: 'ห้องหรือเครื่องหมายจองไม่ถูกต้อง' };
      }
      const current = String(order.publicMessageId || '');
      if (isDiscordId(current) && current !== String(replaceMessageId || '')) {
        return { ok: false, reason: 'ออเดอร์นี้มีข้อความสาธารณะอยู่แล้ว', order };
      }
      const claimAt = Number(String(current).split(':')[1]) || 0;
      if (current.startsWith('claim:') && nowMs - claimAt < 30000) {
        return { ok: false, pending: true, reason: 'อีกทางกำลังโพสต์ข้อความสาธารณะของออเดอร์นี้อยู่', order };
      }
      const upd = stmt.claimPublicMessage.run(
        String(channelId), String(claimId), iso(nowMs), order.ref, current);
      if (!upd.changes) {
        return { ok: false, pending: true, reason: 'อีกทางกำลังโพสต์ข้อความสาธารณะของออเดอร์นี้อยู่', order: rowToOrder(stmt.orderRow.get(order.ref)) };
      }
      return { ok: true, order: rowToOrder(stmt.orderRow.get(order.ref)) };
    },

    // โพสต์สำเร็จแล้วเปลี่ยนเครื่องหมายจองเป็นเลขข้อความจริง เฉพาะเจ้าของ
    // เครื่องหมายเท่านั้นที่เปลี่ยนได้ กันโปรเซสอื่นเขียนทับทีหลัง
    finishTestOrderPublicMessage(ref, claimId, channelId, messageId, nowMs = Date.now()) {
      if (!isDiscordId(channelId) || !isDiscordId(messageId)) {
        return { ok: false, reason: 'ห้องหรือข้อความปลายทางไม่ถูกต้อง' };
      }
      const cleanRef = String(ref || '').trim().toUpperCase();
      const upd = stmt.claimPublicMessage.run(
        String(channelId), String(messageId), iso(nowMs), cleanRef, String(claimId || ''));
      const order = rowToOrder(stmt.orderRow.get(cleanRef));
      if (!order) return { ok: false, reason: 'ไม่พบออเดอร์จำลองนี้' };
      return upd.changes ? { ok: true, order } : { ok: false, reason: 'เครื่องหมายจองหมดสิทธิ์ไปแล้ว', order };
    },

    // โพสต์ไม่สำเร็จคืนเครื่องหมายจอง รอบถัดไปจะได้โพสต์แทนได้ทันที
    releaseTestOrderPublicMessage(ref, claimId, nowMs = Date.now()) {
      const cleanRef = String(ref || '').trim().toUpperCase();
      const upd = stmt.claimPublicMessage.run('', '', iso(nowMs), cleanRef, String(claimId || ''));
      return { ok: upd.changes > 0, order: rowToOrder(stmt.orderRow.get(cleanRef)) };
    },

    // ย้ายเลขข้อความหลักไปใบที่เก็บไว้จริงตอนกวาดใบซ้ำเก่า
    // เดิมฐานข้อมูลชี้ใบซ้ำที่กำลังจะถูกลบ ตัวกวาดแก้ใบหลักเสร็จแล้ว
    // รอบซิงก์ถัดไปยังไปแก้ใบที่หายไป แล้วโพสต์ใบใหม่ซ้อนกลับมาอีก
    // เขียนแบบมีเงื่อนไขค่าเดิม ค่าขยับไประหว่างกวาดการเขียนต้องแพ้
    // และตัวกวาดห้ามลบใบซ้ำต่อจนกว่าจะรู้ว่าใบหลักคือใบไหนแน่
    repointTestOrderPublicMessage(ref, channelId, messageId, { expectedMessageId = '', nowMs = Date.now() } = {}) {
      const cleanRef = String(ref || '').trim().toUpperCase();
      const order = rowToOrder(stmt.orderRow.get(cleanRef));
      if (!order) return { ok: false, reason: 'ไม่พบออเดอร์จำลองนี้' };
      if (!isDiscordId(channelId) || !isDiscordId(messageId)) {
        return { ok: false, reason: 'ห้องหรือข้อความปลายทางไม่ถูกต้อง', order };
      }
      const current = String(order.publicMessageId || '');
      if (current === String(messageId)
        && String(order.publicChannelId || '') === String(channelId)) {
        return { ok: true, order };
      }
      if (current.startsWith('claim:')) {
        return { ok: false, pending: true, reason: 'อีกทางกำลังโพสต์ข้อความสาธารณะของออเดอร์นี้อยู่', order };
      }
      const expected = expectedMessageId === '' ? current : String(expectedMessageId);
      if (current !== expected) {
        return { ok: false, reason: 'ข้อความหลักของออเดอร์นี้เปลี่ยนไปแล้ว', order };
      }
      const upd = stmt.updatePublicMessageIfCurrent.run(
        String(channelId), String(messageId), iso(nowMs), cleanRef, current);
      const fresh = rowToOrder(stmt.orderRow.get(cleanRef));
      return upd.changes
        ? { ok: true, order: fresh }
        : { ok: false, reason: 'ข้อความหลักของออเดอร์นี้เปลี่ยนไปแล้ว', order: fresh };
    }
  };
}
