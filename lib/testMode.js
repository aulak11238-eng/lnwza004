// testMode.js — โหมดทดสอบประจำเซิร์ฟเวอร์ (guild)
//
// เกิดจากเทสต์จริงบนเซิร์ฟเวอร์ทดสอบ: บัญชีใหม่รับเหรียญรายวันไม่ได้ (อายุไม่ถึง 3 วัน)
// เปิดซองไม่ได้ และร้านยศยังไม่ตั้งเบอร์รับเงินจนส่งสลิปทดสอบไม่ได้เลย
// โหมดนี้ให้แอดมินเซิร์ฟเวอร์เปิดสวิตช์ทดสอบแล้วเดินครบวงได้โดยไม่แตะเงิน/ของจริง
//
// กฎความปลอดภัย (ห้ามผ่อน):
// - สวิตช์เก็บใน guild_settings เดิม (คอลัมน์ test_mode) เปิด/ปิดได้เฉพาะ
//   เจ้าของเซิร์ฟเวอร์หรือคนมีสิทธิ์ Administrator ของเซิร์ฟนั้น (ชั้นบอทตรวจก่อนเรียก)
// - เหรียญทดสอบอยู่คนละกระเป๋ากับเหรียญแสงดาวจริง แยกตาม guild+user
//   ใช้เปิดซองแบบจำลองเท่านั้น การ์ดที่สุ่มได้ไม่เข้าคอลเลกชันจริง
//   (ไม่งั้นแอดมินเซิร์ฟตัวเองเติมเหรียญฟรีแล้วปั๊มการ์ดจริงได้)
// - ออเดอร์ทดสอบอยู่ตารางแยก เลขขึ้นต้น TEST- สลิปเป็นข้อความจำลอง
//   อนุมัติแล้วก็ไม่มอบยศ/ไม่ส่งของ/ไม่เปิดสิทธิ์ใด ๆ ทั้งสิ้น ไม่มีโค้ดส่งมอบในไฟล์นี้เลย
// - ทุกการกระทำต้องส่ง testModeOn=true มาจาก settings ปัจจุบันของ guild นั้น
//   ปิดโหมดเมื่อไร เติม/ใช้เหรียญทดสอบ สร้างออเดอร์ ส่งสลิป ตัดสินสลิป ทำต่อไม่ได้ทันที
//   ยอดคงเหลือยังอยู่ให้เห็น แต่ใช้ไม่ได้จนกว่าจะเปิดโหมดอีกครั้ง
// - เหรียญ/ออเดอร์ทดสอบแลกเงินจริงไม่ได้ และไม่มีทางแปลงเป็นของจริง

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { CAT_CARDS_CONFIG, bangkokDateKey, drawCard } from './catCards.js';
import { testOrderStatusLabel } from './discordSync.js';

export const TEST_COIN_LABEL = 'เหรียญทดสอบ';
export const TEST_GRANT_MAX = 100000; // เติมครั้งเดียวสูงสุด กันพิมพ์เลขเกินจนยอดเพี้ยน
export const TEST_ORDER_STATUSES = Object.freeze([
  'awaiting_slip', 'slip_submitted', 'approved_test', 'rejected_test', 'cancelled_test'
]);

const DISCORD_ID_RE = /^\d{15,22}$/;
export const isDiscordId = value => DISCORD_ID_RE.test(String(value || '').trim());

// ใครเปิด/ปิดโหมดและเติมเหรียญได้: เจ้าของเซิร์ฟเวอร์หรือแอดมินของเซิร์ฟนั้นเท่านั้น
export function canManageTestMode({ isGuildOwner = false, isAdministrator = false } = {}) {
  return Boolean(isGuildOwner || isAdministrator);
}

export function isTestModeOn(settings) {
  return settings?.testMode === true;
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
    CHECK (status IN ('awaiting_slip', 'slip_submitted', 'approved_test', 'rejected_test', 'cancelled_test')),
  slip_note TEXT NOT NULL DEFAULT '',
  decided_by TEXT NOT NULL DEFAULT '',
  public_channel_id TEXT NOT NULL DEFAULT '',
  public_message_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_test_orders_guild ON test_orders(guild_id, created_at);
`;

// dbPath ชี้ไฟล์เดียวกับ cat_cards.db ได้ (ตารางแยกชื่อ test_* ไม่ชนของเดิม)
// หรือ ':memory:' สำหรับเทสต์
export function createTestModeStore({ dbPath, busyTimeoutMs = 5000 } = {}) {
  if (!dbPath) throw new Error('createTestModeStore ต้องระบุ dbPath');
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA busy_timeout = ${Math.max(0, Math.floor(Number(busyTimeoutMs) || 0))};`);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA_SQL);
  // ตารางเดิมจากรุ่นก่อนยังไม่มีสถานะยกเลิกและช่องเก็บข้อความสาธารณะ
  // ย้ายตารางแบบเก็บทุกแถวเดิมไว้ ไม่ลบออเดอร์ทดสอบของใคร
  const tableSql = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'test_orders'"
  ).get()?.sql || '';
  if (!tableSql.includes('cancelled_test')) {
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
          CHECK (status IN ('awaiting_slip', 'slip_submitted', 'approved_test', 'rejected_test', 'cancelled_test')),
        slip_note TEXT NOT NULL DEFAULT '',
        decided_by TEXT NOT NULL DEFAULT '',
        public_channel_id TEXT NOT NULL DEFAULT '',
        public_message_id TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO test_orders_new
        (ref, guild_id, buyer_id, item_title, role_id, price, status, slip_note, decided_by, created_at, updated_at)
        SELECT ref, guild_id, buyer_id, item_title, role_id, price, status, slip_note, decided_by, created_at, updated_at
        FROM test_orders;
      DROP TABLE test_orders;
      ALTER TABLE test_orders_new RENAME TO test_orders;
      CREATE INDEX IF NOT EXISTS idx_test_orders_guild ON test_orders(guild_id, created_at);
      COMMIT;
    `);
  } else {
    const columns = db.prepare('PRAGMA table_info(test_orders)').all().map(c => c.name);
    if (!columns.includes('public_channel_id')) {
      db.exec("ALTER TABLE test_orders ADD COLUMN public_channel_id TEXT NOT NULL DEFAULT ''");
    }
    if (!columns.includes('public_message_id')) {
      db.exec("ALTER TABLE test_orders ADD COLUMN public_message_id TEXT NOT NULL DEFAULT ''");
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
      (ref, guild_id, buyer_id, item_title, role_id, price, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'awaiting_slip', ?, ?)`),
    orderRow: db.prepare('SELECT * FROM test_orders WHERE ref = ?'),
    updateOrder: db.prepare(`UPDATE test_orders SET status = ?, slip_note = ?, decided_by = ?, updated_at = ?
      WHERE ref = ?`),
    updatePublicMessage: db.prepare(`UPDATE test_orders
      SET public_channel_id = ?, public_message_id = ?, updated_at = ? WHERE ref = ?`)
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

  // ประตูเดียวของทุกการกระทำ: โหมดปิด = ทำอะไรกับของทดสอบไม่ได้เลย
  function gate({ guildId, userId, testModeOn }) {
    if (!isDiscordId(guildId)) return 'ใช้ได้เฉพาะในเซิร์ฟเวอร์ Discord เท่านั้น';
    if (userId !== undefined && !isDiscordId(userId)) return 'ไม่พบสมาชิกที่ถูกต้อง';
    if (testModeOn !== true) {
      return 'เซิร์ฟเวอร์นี้ยังไม่ได้เปิดโหมดทดสอบ (เจ้าของเซิร์ฟเวอร์/แอดมินเปิดด้วย /test_mode on ก่อน)';
    }
    return '';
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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isTest: true,
    delivered: false // ออเดอร์ทดสอบไม่ส่งมอบอะไรเลย ไม่ว่าสถานะไหน
  } : null);

  return {
    // อ่านยอดได้เสมอ (แม้ปิดโหมด) จะได้เห็นว่าเหลือเท่าไร แต่ใช้ไม่ได้ถ้าโหมดปิด
    getTestBalance(guildId, userId) {
      if (!isDiscordId(guildId) || !isDiscordId(userId)) return 0;
      return balanceOf(String(guildId), String(userId));
    },

    // แอดมินเติมเหรียญทดสอบให้สมาชิก (ชั้นบอทตรวจสิทธิ์แอดมินก่อนเรียก)
    grantTestCoins({ guildId, userId, amount, actorId = '', testModeOn, nowMs = Date.now() } = {}) {
      const blocked = gate({ guildId, userId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      const value = Math.floor(Number(amount) || 0);
      if (value <= 0 || value > TEST_GRANT_MAX) {
        return { ok: false, reason: `จำนวนเหรียญทดสอบต้องอยู่ระหว่าง 1 ถึง ${TEST_GRANT_MAX.toLocaleString('th-TH')}` };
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

    // เหรียญทดสอบรายวัน: ไม่เช็กอายุบัญชี (จุดที่เทสต์จริงติด) วันละครั้งตามเวลาไทย
    claimTestDaily({ guildId, userId, testModeOn, nowMs = Date.now() } = {}) {
      const blocked = gate({ guildId, userId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      const today = bangkokDateKey(nowMs);
      return tx(() => {
        if (stmt.ledgerByRef.get(String(guildId), String(userId), 'test_daily', today)) {
          return { ok: false, reason: 'วันนี้รับเหรียญทดสอบไปแล้ว พรุ่งนี้มาใหม่นะ', balance: balanceOf(String(guildId), String(userId)) };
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

    // เปิดซองจำลองด้วยเหรียญทดสอบ: สุ่มจริงตามเรตเดิม แต่การ์ดไม่เข้าคอลเลกชัน
    // และไม่แตะเหรียญแสงดาวจริงของผู้เล่นเลย
    openTestPack({ guildId, userId, testModeOn, rng = Math.random, nowMs = Date.now() } = {}) {
      const blocked = gate({ guildId, userId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      const cost = CAT_CARDS_CONFIG.packCost;
      return tx(() => {
        const balance = balanceOf(String(guildId), String(userId));
        if (balance < cost) {
          return { ok: false, reason: `เหรียญทดสอบไม่พอ (มี ${balance} ต้องใช้ ${cost}) รับรายวันด้วย /test_mode daily หรือให้แอดมินเติมให้`, balance };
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

    // ออเดอร์ทดสอบ: ไม่ตัดสต็อก ไม่สร้างออเดอร์จริงใน web_orders
    createTestOrder({ guildId, buyerId, itemTitle, roleId = '', price = 0, testModeOn, nowMs = Date.now() } = {}) {
      const blocked = gate({ guildId, userId: buyerId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      const title = String(itemTitle || '').trim().slice(0, 100) || 'สินค้าทดสอบ';
      const ref = `TEST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      stmt.insertOrder.run(
        ref, String(guildId), String(buyerId), title,
        isDiscordId(roleId) ? String(roleId) : '',
        Math.max(0, Math.round((Number(price) || 0) * 100) / 100),
        iso(nowMs), iso(nowMs)
      );
      return { ok: true, order: rowToOrder(stmt.orderRow.get(ref)) };
    },

    getTestOrder(ref) {
      return rowToOrder(stmt.orderRow.get(String(ref || '').trim().toUpperCase()));
    },

    // ส่งสลิปจำลอง: เก็บแค่ข้อความที่พิมพ์ ไม่ตรวจธนาคาร ไม่แตะเงินจริง
    submitTestSlip({ ref, buyerId, slipNote = '', testModeOn, nowMs = Date.now() } = {}) {
      const order = rowToOrder(stmt.orderRow.get(String(ref || '').trim().toUpperCase()));
      if (!order) return { ok: false, reason: 'ไม่พบออเดอร์ทดสอบนี้' };
      const blocked = gate({ guildId: order.guildId, userId: buyerId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      if (order.buyerId !== String(buyerId)) return { ok: false, reason: 'ออเดอร์ทดสอบนี้ไม่ใช่ของคุณ' };
      if (order.status !== 'awaiting_slip') {
        return { ok: false, reason: `ออเดอร์ทดสอบนี้ส่งสลิปไปแล้วหรือปิดไปแล้ว (ตอนนี้ ${testOrderStatusLabel(order.status)})` };
      }
      const note = String(slipNote || '').trim().slice(0, 300) || 'สลิปจำลอง (ทดสอบ)';
      stmt.updateOrder.run('slip_submitted', note, '', iso(nowMs), order.ref);
      return { ok: true, order: rowToOrder(stmt.orderRow.get(order.ref)) };
    },

    // แอดมินอนุมัติ/ปฏิเสธสลิปทดสอบ: เปลี่ยนแค่สถานะในตารางทดสอบ
    // ไม่มอบยศ ไม่ส่งของ ไม่เปิดสิทธิ์ — ผลลัพธ์บอกชัดทุกครั้ง
    decideTestOrder({ ref, approve, actorId = '', testModeOn, nowMs = Date.now() } = {}) {
      const order = rowToOrder(stmt.orderRow.get(String(ref || '').trim().toUpperCase()));
      if (!order) return { ok: false, reason: 'ไม่พบออเดอร์ทดสอบนี้' };
      const blocked = gate({ guildId: order.guildId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      if (order.status !== 'slip_submitted') {
        return { ok: false, reason: `ตัดสินได้เฉพาะออเดอร์ที่ส่งสลิปจำลองแล้ว (ตอนนี้ ${testOrderStatusLabel(order.status)})` };
      }
      const status = approve ? 'approved_test' : 'rejected_test';
      stmt.updateOrder.run(status, order.slipNote, String(actorId || ''), iso(nowMs), order.ref);
      return {
        ok: true,
        order: rowToOrder(stmt.orderRow.get(order.ref)),
        delivered: false,
        grantedRole: false
      };
    },

    // ยกเลิกออเดอร์ทดสอบ: ผู้ซื้อกดเองหรือแอดมินกดให้ เฉพาะใบที่ยังไม่ตัดสิน
    cancelTestOrder({ ref, actorId = '', isManager = false, testModeOn, nowMs = Date.now() } = {}) {
      const order = rowToOrder(stmt.orderRow.get(String(ref || '').trim().toUpperCase()));
      if (!order) return { ok: false, reason: 'ไม่พบออเดอร์ทดสอบนี้' };
      const blocked = gate({ guildId: order.guildId, userId: actorId, testModeOn });
      if (blocked) return { ok: false, reason: blocked };
      if (order.buyerId !== String(actorId) && !isManager) {
        return { ok: false, reason: 'ออเดอร์ทดสอบนี้ไม่ใช่ของคุณ ยกเลิกแทนกันไม่ได้' };
      }
      if (!['awaiting_slip', 'slip_submitted'].includes(order.status)) {
        return { ok: false, reason: `ออเดอร์ทดสอบนี้ปิดไปแล้ว (ตอนนี้ ${testOrderStatusLabel(order.status)})` };
      }
      stmt.updateOrder.run('cancelled_test', order.slipNote, String(actorId || ''), iso(nowMs), order.ref);
      return { ok: true, order: rowToOrder(stmt.orderRow.get(order.ref)), delivered: false, grantedRole: false };
    },

    // จำข้อความสาธารณะประจำออเดอร์ไว้ จะได้แก้ข้อความเดิมทุกขั้น
    // ไม่โพสต์ใบใหม่ซ้ำจนสถานะเก่าค้างในห้อง
    setTestOrderPublicMessage(ref, channelId, messageId, nowMs = Date.now()) {
      const order = rowToOrder(stmt.orderRow.get(String(ref || '').trim().toUpperCase()));
      if (!order) return { ok: false, reason: 'ไม่พบออเดอร์ทดสอบนี้' };
      if (!isDiscordId(channelId) || !isDiscordId(messageId)) {
        return { ok: false, reason: 'ห้องหรือข้อความปลายทางไม่ถูกต้อง' };
      }
      stmt.updatePublicMessage.run(String(channelId), String(messageId), iso(nowMs), order.ref);
      return { ok: true, order: rowToOrder(stmt.orderRow.get(order.ref)) };
    }
  };
}
