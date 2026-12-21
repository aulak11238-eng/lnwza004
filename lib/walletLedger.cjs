'use strict';
// walletLedger.cjs — แกนกระเป๋าเงินร้านหลัก ใช้ร่วมกันทั้งเว็บ (lib/store.js)
// และบอท (bot/XM_SYSTEM/XM_Store.js) จึงเป็น CommonJS ให้ require/import ได้ทั้งคู่
//
// เดิมยอดจริงอยู่ใน balance.json ส่วนประวัติอยู่ใน wallet_transactions (SQLite)
// สองแหล่งหลุดจากกันได้ถ้าพังกลางทาง และ retry เติมเงินซ้ำได้เพราะไม่มีคีย์กันซ้ำ
// (ดู docs/RUST-MIGRATION.md เฟส 5.1) ไฟล์นี้ย้ายเจ้าของยอดมา SQLite:
// - wallet_accounts เก็บยอดเป็นสตางค์จำนวนเต็ม ไม่ใช้ float ตัดสินเงิน
// - ปรับยอด + เขียนประวัติอยู่ในธุรกรรม SQLite เดียวกัน (BEGIN IMMEDIATE)
// - wallet_transactions.idempotency_key มี unique index กันบันทึกซ้ำจาก retry
// - balance.json เหลือเป็นสำเนาอ่านอย่างเดียว (mirror) เขียนทับจาก SQLite ทุกครั้ง
//   ที่ยอดเปลี่ยน โค้ดรุ่นเก่าที่อ่านไฟล์นี้ยังเห็นยอดตรง จึงถอยรุ่นได้โดยไม่แก้ข้อมูล
//   ตาราง/คอลัมน์ที่เพิ่มเป็นแบบ additive โค้ดเก่าเปิดฐานเดียวกันได้ตามเดิม
// - ย้ายครั้งแรก: อ่าน balance.json ลงเป็นยอดเปิดบัญชีรายคนในธุรกรรมเดียว
//   ตรวจผลรวมก่อน commit เก็บไฟล์เดิมไว้เป็น balance.json.pre-sqlite.bak
//   ไม่ลบไฟล์เดิมและไม่แตะประวัติเก่าใน wallet_transactions
//
// หมายเหตุการเรียกแบบเดิม adjust แล้ว record ตามหลัง: applyDelta เขียนประวัติ
// ให้ทันที ส่วน recordTransaction ที่ตามมาด้วยยอด/ยอดคงเหลือตรงกันจะเติม
// kind/ref/note ลงแถวเดิมแทนการเขียนแถวที่สอง ประวัติจึงมีแถวเดียวต่อรายการเงิน

const fs = require('node:fs');
const path = require('node:path');

const DISCORD_ID_RE = /^\d{15,22}$/;
const MIGRATION_META_KEY = 'wallet_sqlite_migrated_v1';

const toSatang = thb => Math.round(Number(thb) * 100);
const toThb = satang => Math.round(Number(satang || 0)) / 100;

function createWalletLedger({ db, dataDir } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createWalletLedger ต้องได้รับ db (node:sqlite)');
  if (!dataDir) throw new Error('createWalletLedger ต้องได้รับ dataDir');
  const balanceJsonPath = path.join(dataDir, 'balance.json');
  const pendingByUser = new Map();
  let savepointSeq = 0;

  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');

  function ensureSchema() {
    db.exec(`
      CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS wallet_accounts (
        discord_user_id TEXT PRIMARY KEY,
        balance_satang INTEGER NOT NULL DEFAULT 0 CHECK (balance_satang >= 0),
        version INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS wallet_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_user_id TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'topup',
        amount REAL NOT NULL DEFAULT 0,
        balance_after REAL NOT NULL DEFAULT 0,
        ref TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_wallet_tx_user ON wallet_transactions(discord_user_id, created_at);
    `);
    const cols = db.prepare('PRAGMA table_info(wallet_transactions)').all().map(c => c.name);
    if (!cols.includes('amount_satang')) db.exec('ALTER TABLE wallet_transactions ADD COLUMN amount_satang INTEGER');
    if (!cols.includes('balance_after_satang')) db.exec('ALTER TABLE wallet_transactions ADD COLUMN balance_after_satang INTEGER');
    if (!cols.includes('idempotency_key')) db.exec("ALTER TABLE wallet_transactions ADD COLUMN idempotency_key TEXT NOT NULL DEFAULT ''");
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_tx_idempotency
        ON wallet_transactions(idempotency_key) WHERE idempotency_key <> '';
    `);
  }
  ensureSchema();

  function runInTransaction(fn) {
    if (db.isTransaction) {
      const name = `wallet_sp_${++savepointSeq}`;
      db.exec(`SAVEPOINT ${name}`);
      try {
        const out = fn();
        db.exec(`RELEASE ${name}`);
        return out;
      } catch (err) {
        try { db.exec(`ROLLBACK TO ${name}`); db.exec(`RELEASE ${name}`); } catch {}
        throw err;
      }
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  }

  function isMigrated() {
    const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(MIGRATION_META_KEY);
    return Boolean(row?.value);
  }

  function readLegacyBalances() {
    if (!fs.existsSync(balanceJsonPath)) return {};
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(balanceJsonPath, 'utf8'));
    } catch {
      // ไฟล์ยอดอ่านพังห้ามเดาว่ายอดเป็นศูนย์ เก็บสำเนาไฟล์เสียแล้วหยุดรายการเงิน
      try { fs.copyFileSync(balanceJsonPath, `${balanceJsonPath}.corrupt-${Date.now()}`); } catch {}
      throw new Error('ไฟล์ balance.json เสีย ระบบหยุดรายการเงินไว้ก่อนเพื่อกันยอดหาย แจ้งแอดมินให้กู้จากไฟล์สำรอง');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('ไฟล์ balance.json รูปแบบไม่ถูกต้อง ระบบหยุดรายการเงินไว้ก่อนเพื่อกันยอดหาย แจ้งแอดมินให้ตรวจไฟล์');
    }
    return parsed;
  }

  // ย้ายยอดจาก balance.json เข้า SQLite ครั้งเดียว เรียกซ้ำได้ ไม่ย้ายทับยอดที่เดินแล้ว
  function migrateFromJsonIfNeeded() {
    if (isMigrated()) return { migrated: false, already: true };
    const legacy = readLegacyBalances();
    const entries = [];
    let skipped = 0;
    for (const [rawId, rawValue] of Object.entries(legacy)) {
      const userId = String(rawId || '').trim();
      if (!DISCORD_ID_RE.test(userId)) { skipped++; continue; }
      const value = Number(rawValue);
      if (!Number.isFinite(value) || value < 0) {
        // ยอดของผู้ใช้จริงอ่านไม่ออกหรือติดลบ = ข้อมูลมีปัญหา หยุดทั้งรอบดีกว่าย้ายครึ่งเดียว
        throw new Error(`ยอดคงเหลือเดิมของผู้ใช้ ${userId} ไม่ถูกต้อง ระบบหยุดการย้ายยอดไว้ก่อน แจ้งแอดมินให้ตรวจ balance.json`);
      }
      entries.push({ userId, satang: toSatang(value) });
    }
    // สำเนาก่อนย้าย เก็บครั้งเดียว ไม่เขียนทับของเดิมถ้าเคยย้ายค้างแล้วลองใหม่
    try {
      const backupPath = `${balanceJsonPath}.pre-sqlite.bak`;
      if (fs.existsSync(balanceJsonPath) && !fs.existsSync(backupPath)) fs.copyFileSync(balanceJsonPath, backupPath);
    } catch {}

    const now = new Date().toISOString();
    const totalSatang = entries.reduce((sum, e) => sum + e.satang, 0);
    const result = runInTransaction(() => {
      if (isMigrated()) return { migrated: false, already: true };
      const insAccount = db.prepare(`
        INSERT INTO wallet_accounts (discord_user_id, balance_satang, version, created_at, updated_at)
        VALUES (?, ?, 0, ?, ?)
        ON CONFLICT(discord_user_id) DO NOTHING
      `);
      const insTx = db.prepare(`
        INSERT OR IGNORE INTO wallet_transactions
          (discord_user_id, kind, amount, balance_after, amount_satang, balance_after_satang, ref, note, idempotency_key, created_at)
        VALUES (?, 'opening_balance', ?, ?, ?, ?, '', 'ยอดเปิดบัญชีจาก balance.json เดิม', ?, ?)
      `);
      for (const e of entries) {
        insAccount.run(e.userId, e.satang, now, now);
        insTx.run(e.userId, toThb(e.satang), toThb(e.satang), e.satang, e.satang, `opening:v1:${e.userId}`, now);
      }
      const check = db.prepare('SELECT COALESCE(SUM(balance_satang), 0) AS total, COUNT(*) AS cnt FROM wallet_accounts').get();
      if (Number(check.total) !== totalSatang || Number(check.cnt) !== entries.length) {
        throw new Error('ผลรวมยอดหลังย้ายไม่ตรงกับ balance.json เดิม ยกเลิกการย้ายทั้งรอบ ข้อมูลเดิมยังอยู่ครบ');
      }
      db.prepare('INSERT OR REPLACE INTO app_meta (key, value, updated_at) VALUES (?, ?, ?)')
        .run(MIGRATION_META_KEY, JSON.stringify({ at: now, accounts: entries.length, totalSatang, skipped }), now);
      return { migrated: true, already: false, accounts: entries.length, totalSatang, skipped };
    });
    if (result.migrated) writeJsonMirror();
    return result;
  }

  // สำเนา balance.json สำหรับโค้ดเก่า/ตัวอ่านเดิม เขียนจาก SQLite เสมอ
  // เขียนพลาดไม่ทำให้รายการเงินที่ commit แล้วกลายเป็นล้มเหลว แต่รายงานกลับให้รู้
  function writeJsonMirror() {
    try {
      const rows = db.prepare('SELECT discord_user_id, balance_satang FROM wallet_accounts ORDER BY discord_user_id').all();
      const map = {};
      for (const r of rows) map[r.discord_user_id] = toThb(r.balance_satang);
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(`${balanceJsonPath}.tmp`, JSON.stringify(map, null, 2));
      fs.renameSync(`${balanceJsonPath}.tmp`, balanceJsonPath);
      return true;
    } catch {
      return false;
    }
  }

  function accountRow(userId) {
    return db.prepare('SELECT discord_user_id, balance_satang, version FROM wallet_accounts WHERE discord_user_id = ?').get(userId);
  }

  function getBalanceSatang(userId) {
    const cleanId = String(userId || '').trim();
    if (!DISCORD_ID_RE.test(cleanId)) return 0;
    migrateFromJsonIfNeeded();
    return Number(accountRow(cleanId)?.balance_satang || 0);
  }

  function getBalance(userId) {
    return toThb(getBalanceSatang(userId));
  }

  function listBalances() {
    migrateFromJsonIfNeeded();
    const map = {};
    for (const r of db.prepare('SELECT discord_user_id, balance_satang FROM wallet_accounts').all()) {
      map[r.discord_user_id] = toThb(r.balance_satang);
    }
    return map;
  }

  function insertTx({ userId, kind, amountSatang, balanceAfterSatang, ref, note, idempotencyKey, now }) {
    const info = db.prepare(`
      INSERT INTO wallet_transactions
        (discord_user_id, kind, amount, balance_after, amount_satang, balance_after_satang, ref, note, idempotency_key, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      String(kind || 'adjust').slice(0, 24),
      toThb(amountSatang),
      toThb(balanceAfterSatang),
      amountSatang,
      balanceAfterSatang,
      String(ref || '').slice(0, 80),
      String(note || '').slice(0, 200),
      String(idempotencyKey || '').slice(0, 160),
      now
    );
    return Number(info.lastInsertRowid);
  }

  /**
   * ปรับยอด + เขียนประวัติในธุรกรรมเดียว
   * idempotencyKey เดิม + ผู้ใช้/จำนวนเดิม = คืนผลเดิม ไม่ปรับยอดซ้ำ
   * คีย์เดิมแต่จำนวนหรือผู้ใช้ต่าง = โยน error รหัส WALLET_IDEMPOTENCY_CONFLICT
   */
  function applyDelta({ userId, deltaSatang, kind = '', ref = '', note = '', idempotencyKey = '' } = {}) {
    const cleanId = String(userId || '').trim();
    if (!DISCORD_ID_RE.test(cleanId)) throw new Error('Discord User ID ต้องเป็นตัวเลข 15–22 หลัก');
    const delta = Math.round(Number(deltaSatang));
    if (!Number.isSafeInteger(delta) || delta === 0) throw new Error('จำนวนเงินต้องไม่เป็น 0');
    const key = String(idempotencyKey || '').trim().slice(0, 160);
    migrateFromJsonIfNeeded();

    const wasInTransaction = Boolean(db.isTransaction);
    const out = runInTransaction(() => {
      if (key) {
        const existing = db.prepare(
          'SELECT id, discord_user_id, amount_satang, balance_after_satang FROM wallet_transactions WHERE idempotency_key = ?'
        ).get(key);
        if (existing) {
          if (existing.discord_user_id !== cleanId || Number(existing.amount_satang) !== delta) {
            const err = new Error('รหัสกันทำรายการซ้ำนี้เคยใช้กับรายการเงินอื่นแล้ว กรุณาสร้างรายการใหม่');
            err.code = 'WALLET_IDEMPOTENCY_CONFLICT';
            throw err;
          }
          const current = Number(accountRow(cleanId)?.balance_satang || 0);
          return {
            userId: cleanId,
            previousSatang: Number(existing.balance_after_satang) - delta,
            balanceSatang: current,
            txId: Number(existing.id),
            duplicate: true
          };
        }
      }
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO wallet_accounts (discord_user_id, balance_satang, version, created_at, updated_at)
        VALUES (?, 0, 0, ?, ?) ON CONFLICT(discord_user_id) DO NOTHING
      `).run(cleanId, now, now);
      const before = Number(accountRow(cleanId)?.balance_satang || 0);
      const upd = db.prepare(`
        UPDATE wallet_accounts
        SET balance_satang = balance_satang + ?, version = version + 1, updated_at = ?
        WHERE discord_user_id = ? AND balance_satang + ? >= 0
      `).run(delta, now, cleanId, delta);
      if (upd.changes === 0) {
        const err = new Error(`ยอดเงินคงเหลือไม่พอให้หัก (ปัจจุบันมี ฿${toThb(before)})`);
        err.code = 'INSUFFICIENT_BALANCE';
        err.balanceSatang = before;
        throw err;
      }
      const after = before + delta;
      const txId = insertTx({
        userId: cleanId,
        kind: kind || (delta > 0 ? 'wallet_credit' : 'wallet_debit'),
        amountSatang: delta,
        balanceAfterSatang: after,
        ref,
        note,
        idempotencyKey: key,
        now
      });
      return { userId: cleanId, previousSatang: before, balanceSatang: after, txId, duplicate: false };
    });

    pendingByUser.set(cleanId, {
      txId: out.txId,
      amountSatang: delta,
      balanceAfterSatang: out.duplicate
        ? Number(db.prepare('SELECT balance_after_satang FROM wallet_transactions WHERE id = ?').get(out.txId)?.balance_after_satang || 0)
        : out.balanceSatang
    });
    // อยู่ในธุรกรรมของผู้เรียก สำเนา JSON รอเขียนรอบถัดไป ยอดจริงอยู่ใน SQLite แล้ว
    const mirrorOk = wasInTransaction ? null : writeJsonMirror();
    return {
      ...out,
      previous: toThb(out.previousSatang),
      balance: toThb(out.balanceSatang),
      mirrorOk
    };
  }

  /**
   * บันทึกประวัติตามหลังแบบเดิม (adjust แล้ว record)
   * ถ้าตรงกับรายการที่ applyDelta เพิ่งทำ จะเติมรายละเอียดลงแถวเดิม ไม่สร้างแถวซ้ำ
   * ถ้าไม่ตรง จะเขียนแถวประวัติอย่างเดียวเหมือนพฤติกรรมเดิม ไม่แตะยอด
   */
  function recordTransaction({ userId, kind = 'topup', amountSatang = 0, balanceAfterSatang = 0, ref = '', note = '', idempotencyKey = '' } = {}) {
    const cleanId = String(userId || '').trim();
    if (!DISCORD_ID_RE.test(cleanId)) return null;
    migrateFromJsonIfNeeded();
    const amount = Math.round(Number(amountSatang) || 0);
    const balanceAfter = Math.round(Number(balanceAfterSatang) || 0);
    const key = String(idempotencyKey || '').trim().slice(0, 160);

    const enrich = txId => {
      db.prepare(`
        UPDATE wallet_transactions
        SET kind = ?, ref = CASE WHEN ? <> '' THEN ? ELSE ref END,
            note = CASE WHEN ? <> '' THEN ? ELSE note END
        WHERE id = ?
      `).run(
        String(kind || 'topup').slice(0, 24),
        String(ref || '').slice(0, 80), String(ref || '').slice(0, 80),
        String(note || '').slice(0, 200), String(note || '').slice(0, 200),
        txId
      );
      return txId;
    };

    if (key) {
      const existing = db.prepare('SELECT id FROM wallet_transactions WHERE idempotency_key = ?').get(key);
      if (existing) {
        pendingByUser.delete(cleanId);
        return enrich(Number(existing.id));
      }
    }
    const pending = pendingByUser.get(cleanId);
    if (pending && pending.amountSatang === amount && pending.balanceAfterSatang === balanceAfter) {
      pendingByUser.delete(cleanId);
      return enrich(pending.txId);
    }
    return insertTx({
      userId: cleanId,
      kind,
      amountSatang: amount,
      balanceAfterSatang: balanceAfter,
      ref,
      note,
      idempotencyKey: key,
      now: new Date().toISOString()
    });
  }

  function listTransactions(userId, limit = 30) {
    const cleanId = String(userId || '').trim();
    if (!DISCORD_ID_RE.test(cleanId)) return [];
    const rows = db.prepare(`
      SELECT id, kind, amount, balance_after, amount_satang, balance_after_satang, ref, note, created_at
      FROM wallet_transactions
      WHERE discord_user_id = ?
      ORDER BY id DESC
      LIMIT ?
    `).all(cleanId, Math.min(100, Math.max(1, Number(limit) || 30)));
    return rows.map(r => ({
      id: r.id,
      kind: r.kind,
      amount: r.amount_satang == null ? Number(r.amount || 0) : toThb(r.amount_satang),
      balanceAfter: r.balance_after_satang == null ? Number(r.balance_after || 0) : toThb(r.balance_after_satang),
      ref: r.ref || '',
      note: r.note || '',
      createdAt: r.created_at
    }));
  }

  // เทียบยอดบัญชีกับผลรวมประวัติฝั่ง SQLite (แถวเก่าก่อนย้ายไม่มี amount_satang ไม่นับ)
  // diff ไม่เป็นศูนย์แปลว่ามีรายการประวัติอย่างเดียวหรือยอดถูกแก้จากทางอื่น ต้องให้แอดมินตรวจ
  function reconciliation() {
    migrateFromJsonIfNeeded();
    const rows = db.prepare(`
      SELECT a.discord_user_id AS user_id, a.balance_satang,
             COALESCE(SUM(t.amount_satang), 0) AS ledger_satang
      FROM wallet_accounts a
      LEFT JOIN wallet_transactions t
        ON t.discord_user_id = a.discord_user_id AND t.amount_satang IS NOT NULL
      GROUP BY a.discord_user_id, a.balance_satang
      ORDER BY a.discord_user_id
    `).all();
    const accounts = rows.map(r => ({
      discordUserId: r.user_id,
      balance: toThb(r.balance_satang),
      ledgerTotal: toThb(r.ledger_satang),
      diff: toThb(Number(r.balance_satang) - Number(r.ledger_satang))
    }));
    return {
      ok: accounts.every(a => a.diff === 0),
      accounts,
      totalBalance: toThb(rows.reduce((s, r) => s + Number(r.balance_satang), 0))
    };
  }

  function status() {
    const meta = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(MIGRATION_META_KEY);
    let migration = null;
    try { migration = meta?.value ? JSON.parse(meta.value) : null; } catch {}
    const agg = db.prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(balance_satang), 0) AS total FROM wallet_accounts').get();
    return {
      migrated: Boolean(meta?.value),
      migration,
      accounts: Number(agg.cnt || 0),
      totalBalance: toThb(agg.total),
      balanceJsonPath
    };
  }

  return {
    ensureSchema,
    runInTransaction,
    migrateFromJsonIfNeeded,
    writeJsonMirror,
    getBalance,
    getBalanceSatang,
    listBalances,
    applyDelta,
    recordTransaction,
    listTransactions,
    reconciliation,
    status,
    balanceJsonPath
  };
}

module.exports = { createWalletLedger, toSatang, toThb, MIGRATION_META_KEY };
