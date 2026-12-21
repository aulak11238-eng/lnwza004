'use strict';
// guildWalletLedger.cjs — กระเป๋าเงินยศประจำเซิร์ฟ (guild role wallet)
// ใช้แบบเดียวกับกระเป๋าร้านหลัก (lib/walletLedger.cjs รุ่น 2.20.0):
//
// เดิมยอดอยู่ใน guild_balances.json (คีย์ "guildId:userId" ค่าเป็นบาททศนิยม)
// เขียนทับทั้งไฟล์ทุกครั้ง ไม่มีประวัติ ไม่มีคีย์กันซ้ำ เติมซองซ้ำ/พังกลางทาง
// ยอดหลุดหรือเข้าเงินสองรอบได้ ตอนนี้เจ้าของยอดคือ SQLite:
// - guild_wallet_accounts เก็บยอดเป็นสตางค์จำนวนเต็ม แยกตามเซิร์ฟ+ผู้ใช้
// - ปรับยอด + เขียนประวัติ (guild_wallet_transactions) ในธุรกรรมเดียวกัน
// - idempotency_key มี unique index เติมซ้ำด้วยคีย์เดิมไม่เข้าเงินรอบสอง
// - guild_balances.json เหลือเป็นสำเนาอ่านอย่างเดียว เขียนทับจาก SQLite
//   ทุกครั้งที่ยอดเปลี่ยน โค้ดรุ่นเก่าอ่านไฟล์นี้เห็นยอดตรง ถอยรุ่นได้
//   ตารางที่เพิ่มเป็นแบบ additive โค้ดเก่าเปิดฐานเดียวกันได้ตามเดิม
// - ย้ายครั้งแรก: อ่าน guild_balances.json ลงยอดเปิดบัญชีในธุรกรรมเดียว
//   ตรวจผลรวมก่อน commit เก็บไฟล์เดิมเป็น guild_balances.json.pre-sqlite.bak
//   ไม่ลบไฟล์เดิม คีย์ที่รูปแบบไม่ใช่ guildId:userId ข้ามและนับไว้ในบันทึกย้าย
//   ยอดของผู้ใช้จริงที่อ่านไม่ออก/ติดลบ = หยุดทั้งรอบ ไม่ย้ายครึ่งเดียว

const fs = require('node:fs');
const path = require('node:path');

const DISCORD_ID_RE = /^\d{15,22}$/;
const MIGRATION_META_KEY = 'guild_wallet_sqlite_migrated_v1';

const toSatang = thb => Math.round(Number(thb) * 100);
const toThb = satang => Math.round(Number(satang || 0)) / 100;

function createGuildWalletLedger({ db, dataDir } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createGuildWalletLedger ต้องได้รับ db (node:sqlite)');
  if (!dataDir) throw new Error('createGuildWalletLedger ต้องได้รับ dataDir');
  const balancesJsonPath = path.join(dataDir, 'guild_balances.json');
  let savepointSeq = 0;

  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');

  function ensureSchema() {
    db.exec(`
      CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS guild_wallet_accounts (
        guild_id TEXT NOT NULL,
        discord_user_id TEXT NOT NULL,
        balance_satang INTEGER NOT NULL DEFAULT 0 CHECK (balance_satang >= 0),
        version INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (guild_id, discord_user_id)
      );
      CREATE TABLE IF NOT EXISTS guild_wallet_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        discord_user_id TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'adjust',
        amount_satang INTEGER NOT NULL DEFAULT 0,
        balance_after_satang INTEGER NOT NULL DEFAULT 0,
        ref TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        idempotency_key TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_guild_wallet_tx_account
        ON guild_wallet_transactions(guild_id, discord_user_id, created_at);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_guild_wallet_tx_idempotency
        ON guild_wallet_transactions(idempotency_key) WHERE idempotency_key <> '';
    `);
  }
  ensureSchema();

  function runInTransaction(fn) {
    if (db.isTransaction) {
      const name = `guild_wallet_sp_${++savepointSeq}`;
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
    if (!fs.existsSync(balancesJsonPath)) return {};
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(balancesJsonPath, 'utf8'));
    } catch {
      // ไฟล์ยอดอ่านพังห้ามเดาว่ายอดเป็นศูนย์ เก็บสำเนาไฟล์เสียแล้วหยุดรายการเงิน
      try { fs.copyFileSync(balancesJsonPath, `${balancesJsonPath}.corrupt-${Date.now()}`); } catch {}
      throw new Error('ไฟล์ guild_balances.json เสีย ระบบหยุดรายการเงินกระเป๋ายศไว้ก่อนเพื่อกันยอดหาย แจ้งแอดมินให้กู้จากไฟล์สำรอง');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('ไฟล์ guild_balances.json รูปแบบไม่ถูกต้อง ระบบหยุดรายการเงินกระเป๋ายศไว้ก่อนเพื่อกันยอดหาย แจ้งแอดมินให้ตรวจไฟล์');
    }
    return parsed;
  }

  // ย้ายยอดจาก guild_balances.json เข้า SQLite ครั้งเดียว เรียกซ้ำได้ ไม่ย้ายทับยอดที่เดินแล้ว
  function migrateFromJsonIfNeeded() {
    if (isMigrated()) return { migrated: false, already: true };
    const legacy = readLegacyBalances();
    const entries = [];
    let skipped = 0;
    for (const [rawKey, rawValue] of Object.entries(legacy)) {
      const [guildId, userId, ...rest] = String(rawKey || '').trim().split(':');
      if (rest.length || !DISCORD_ID_RE.test(guildId || '') || !DISCORD_ID_RE.test(userId || '')) {
        skipped++;
        continue;
      }
      const value = Number(rawValue);
      if (!Number.isFinite(value) || value < 0) {
        throw new Error(`ยอดกระเป๋ายศเดิมของเซิร์ฟ ${guildId} ผู้ใช้ ${userId} ไม่ถูกต้อง ระบบหยุดการย้ายยอดไว้ก่อน แจ้งแอดมินให้ตรวจ guild_balances.json`);
      }
      entries.push({ guildId, userId, satang: toSatang(value) });
    }
    // สำเนาก่อนย้าย เก็บครั้งเดียว ไม่เขียนทับของเดิมถ้าเคยย้ายค้างแล้วลองใหม่
    try {
      const backupPath = `${balancesJsonPath}.pre-sqlite.bak`;
      if (fs.existsSync(balancesJsonPath) && !fs.existsSync(backupPath)) fs.copyFileSync(balancesJsonPath, backupPath);
    } catch {}

    const now = new Date().toISOString();
    const totalSatang = entries.reduce((sum, e) => sum + e.satang, 0);
    const result = runInTransaction(() => {
      if (isMigrated()) return { migrated: false, already: true };
      const insAccount = db.prepare(`
        INSERT INTO guild_wallet_accounts (guild_id, discord_user_id, balance_satang, version, created_at, updated_at)
        VALUES (?, ?, ?, 0, ?, ?)
        ON CONFLICT(guild_id, discord_user_id) DO NOTHING
      `);
      const insTx = db.prepare(`
        INSERT OR IGNORE INTO guild_wallet_transactions
          (guild_id, discord_user_id, kind, amount_satang, balance_after_satang, ref, note, idempotency_key, created_at)
        VALUES (?, ?, 'opening_balance', ?, ?, '', 'ยอดเปิดบัญชีจาก guild_balances.json เดิม', ?, ?)
      `);
      for (const e of entries) {
        insAccount.run(e.guildId, e.userId, e.satang, now, now);
        insTx.run(e.guildId, e.userId, e.satang, e.satang, `guild-opening:v1:${e.guildId}:${e.userId}`, now);
      }
      const check = db.prepare('SELECT COALESCE(SUM(balance_satang), 0) AS total, COUNT(*) AS cnt FROM guild_wallet_accounts').get();
      if (Number(check.total) !== totalSatang || Number(check.cnt) !== entries.length) {
        throw new Error('ผลรวมยอดกระเป๋ายศหลังย้ายไม่ตรงกับ guild_balances.json เดิม ยกเลิกการย้ายทั้งรอบ ข้อมูลเดิมยังอยู่ครบ');
      }
      db.prepare('INSERT OR REPLACE INTO app_meta (key, value, updated_at) VALUES (?, ?, ?)')
        .run(MIGRATION_META_KEY, JSON.stringify({ at: now, accounts: entries.length, totalSatang, skipped }), now);
      return { migrated: true, already: false, accounts: entries.length, totalSatang, skipped };
    });
    if (result.migrated) writeJsonMirror();
    return result;
  }

  // สำเนา guild_balances.json สำหรับโค้ดเก่า/ตัวอ่านเดิม เขียนจาก SQLite เสมอ
  // เขียนพลาดไม่ทำให้รายการเงินที่ commit แล้วกลายเป็นล้มเหลว แต่รายงานกลับให้รู้
  function writeJsonMirror() {
    try {
      const rows = db.prepare(
        'SELECT guild_id, discord_user_id, balance_satang FROM guild_wallet_accounts ORDER BY guild_id, discord_user_id'
      ).all();
      const map = {};
      for (const r of rows) map[`${r.guild_id}:${r.discord_user_id}`] = toThb(r.balance_satang);
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(`${balancesJsonPath}.tmp`, JSON.stringify(map, null, 2));
      fs.renameSync(`${balancesJsonPath}.tmp`, balancesJsonPath);
      return true;
    } catch {
      return false;
    }
  }

  function cleanIds(guildId, userId) {
    const g = String(guildId || '').trim();
    const u = String(userId || '').trim();
    return DISCORD_ID_RE.test(g) && DISCORD_ID_RE.test(u) ? { guildId: g, userId: u } : null;
  }

  function accountRow(guildId, userId) {
    return db.prepare(
      'SELECT guild_id, discord_user_id, balance_satang, version FROM guild_wallet_accounts WHERE guild_id = ? AND discord_user_id = ?'
    ).get(guildId, userId);
  }

  function getBalanceSatang(guildId, userId) {
    const ids = cleanIds(guildId, userId);
    if (!ids) return 0;
    migrateFromJsonIfNeeded();
    return Number(accountRow(ids.guildId, ids.userId)?.balance_satang || 0);
  }

  function getBalance(guildId, userId) {
    return toThb(getBalanceSatang(guildId, userId));
  }

  function listBalances() {
    migrateFromJsonIfNeeded();
    const map = {};
    for (const r of db.prepare('SELECT guild_id, discord_user_id, balance_satang FROM guild_wallet_accounts').all()) {
      map[`${r.guild_id}:${r.discord_user_id}`] = toThb(r.balance_satang);
    }
    return map;
  }

  function findByIdempotencyKey(idempotencyKey) {
    const key = String(idempotencyKey || '').trim().slice(0, 160);
    if (!key) return null;
    migrateFromJsonIfNeeded();
    const row = db.prepare(
      'SELECT id, guild_id, discord_user_id, kind, amount_satang, balance_after_satang, ref, created_at FROM guild_wallet_transactions WHERE idempotency_key = ?'
    ).get(key);
    if (!row) return null;
    return {
      id: Number(row.id),
      guildId: row.guild_id,
      discordUserId: row.discord_user_id,
      kind: row.kind,
      amountSatang: Number(row.amount_satang),
      amount: toThb(row.amount_satang),
      balanceAfterSatang: Number(row.balance_after_satang),
      ref: row.ref || '',
      createdAt: row.created_at
    };
  }

  function insertTx({ guildId, userId, kind, amountSatang, balanceAfterSatang, ref, note, idempotencyKey, now }) {
    const info = db.prepare(`
      INSERT INTO guild_wallet_transactions
        (guild_id, discord_user_id, kind, amount_satang, balance_after_satang, ref, note, idempotency_key, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      guildId,
      userId,
      String(kind || 'adjust').slice(0, 24),
      amountSatang,
      balanceAfterSatang,
      String(ref || '').slice(0, 80),
      String(note || '').slice(0, 200),
      String(idempotencyKey || '').slice(0, 160),
      now
    );
    return Number(info.lastInsertRowid);
  }

  // แกนปรับยอด ใช้ทั้ง applyDelta และ setBalance ต้องเรียกในธุรกรรมแล้วเท่านั้น
  function applyDeltaInTx({ guildId, userId, delta, kind, ref, note, key }) {
    if (key) {
      const existing = db.prepare(
        'SELECT id, guild_id, discord_user_id, amount_satang, balance_after_satang FROM guild_wallet_transactions WHERE idempotency_key = ?'
      ).get(key);
      if (existing) {
        if (existing.guild_id !== guildId || existing.discord_user_id !== userId || Number(existing.amount_satang) !== delta) {
          const err = new Error('รหัสกันทำรายการซ้ำนี้เคยใช้กับรายการเงินอื่นแล้ว กรุณาสร้างรายการใหม่');
          err.code = 'GUILD_WALLET_IDEMPOTENCY_CONFLICT';
          throw err;
        }
        const current = Number(accountRow(guildId, userId)?.balance_satang || 0);
        return {
          guildId,
          userId,
          previousSatang: Number(existing.balance_after_satang) - delta,
          balanceSatang: current,
          txId: Number(existing.id),
          duplicate: true
        };
      }
    }
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO guild_wallet_accounts (guild_id, discord_user_id, balance_satang, version, created_at, updated_at)
      VALUES (?, ?, 0, 0, ?, ?) ON CONFLICT(guild_id, discord_user_id) DO NOTHING
    `).run(guildId, userId, now, now);
    const before = Number(accountRow(guildId, userId)?.balance_satang || 0);
    const upd = db.prepare(`
      UPDATE guild_wallet_accounts
      SET balance_satang = balance_satang + ?, version = version + 1, updated_at = ?
      WHERE guild_id = ? AND discord_user_id = ? AND balance_satang + ? >= 0
    `).run(delta, now, guildId, userId, delta);
    if (upd.changes === 0) {
      const err = new Error(`ยอดเงินในเซิร์ฟนี้ไม่พอให้หัก (ปัจจุบันมี ฿${toThb(before)})`);
      err.code = 'INSUFFICIENT_BALANCE';
      err.balanceSatang = before;
      throw err;
    }
    const after = before + delta;
    const txId = insertTx({
      guildId,
      userId,
      kind: kind || (delta > 0 ? 'guild_credit' : 'guild_debit'),
      amountSatang: delta,
      balanceAfterSatang: after,
      ref,
      note,
      idempotencyKey: key,
      now
    });
    return { guildId, userId, previousSatang: before, balanceSatang: after, txId, duplicate: false };
  }

  /**
   * ปรับยอด + เขียนประวัติในธุรกรรมเดียว
   * idempotencyKey เดิม + เซิร์ฟ/ผู้ใช้/จำนวนเดิม = คืนผลเดิม ไม่ปรับยอดซ้ำ
   * คีย์เดิมแต่ข้อมูลต่าง = โยน error รหัส GUILD_WALLET_IDEMPOTENCY_CONFLICT
   */
  function applyDelta({ guildId, userId, deltaSatang, kind = '', ref = '', note = '', idempotencyKey = '' } = {}) {
    const ids = cleanIds(guildId, userId);
    if (!ids) throw new Error('รหัสเซิร์ฟเวอร์และ Discord User ID ต้องเป็นตัวเลข 15–22 หลัก');
    const delta = Math.round(Number(deltaSatang));
    if (!Number.isSafeInteger(delta) || delta === 0) throw new Error('จำนวนเงินต้องไม่เป็น 0');
    const key = String(idempotencyKey || '').trim().slice(0, 160);
    migrateFromJsonIfNeeded();
    const wasInTransaction = Boolean(db.isTransaction);
    const out = runInTransaction(() => applyDeltaInTx({ ...ids, delta, kind, ref, note, key }));
    const mirrorOk = wasInTransaction ? null : writeJsonMirror();
    return { ...out, previous: toThb(out.previousSatang), balance: toThb(out.balanceSatang), mirrorOk };
  }

  /**
   * ตั้งยอดตรง ๆ (ทางเข้าเดิม XM_Store.set('guild_balances', ...))
   * คิดส่วนต่างและเขียนประวัติในธุรกรรมเดียว ยอดเท่าเดิม = ไม่เขียนแถวเปล่า
   */
  function setBalance({ guildId, userId, targetSatang, kind = 'guild_set_balance', ref = '', note = '' } = {}) {
    const ids = cleanIds(guildId, userId);
    if (!ids) throw new Error('รหัสเซิร์ฟเวอร์และ Discord User ID ต้องเป็นตัวเลข 15–22 หลัก');
    const target = Math.round(Number(targetSatang));
    if (!Number.isSafeInteger(target) || target < 0) throw new Error('ยอดเงินที่ตั้งต้องไม่ติดลบ');
    migrateFromJsonIfNeeded();
    const wasInTransaction = Boolean(db.isTransaction);
    const out = runInTransaction(() => {
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO guild_wallet_accounts (guild_id, discord_user_id, balance_satang, version, created_at, updated_at)
        VALUES (?, ?, 0, 0, ?, ?) ON CONFLICT(guild_id, discord_user_id) DO NOTHING
      `).run(ids.guildId, ids.userId, now, now);
      const before = Number(accountRow(ids.guildId, ids.userId)?.balance_satang || 0);
      if (before === target) {
        return { ...ids, previousSatang: before, balanceSatang: before, txId: null, duplicate: false, unchanged: true };
      }
      return applyDeltaInTx({ ...ids, delta: target - before, kind, ref, note, key: '' });
    });
    const mirrorOk = wasInTransaction ? null : writeJsonMirror();
    return { ...out, previous: toThb(out.previousSatang), balance: toThb(out.balanceSatang), mirrorOk };
  }

  function listTransactions(guildId, userId, limit = 30) {
    const ids = cleanIds(guildId, userId);
    if (!ids) return [];
    const rows = db.prepare(`
      SELECT id, kind, amount_satang, balance_after_satang, ref, note, created_at
      FROM guild_wallet_transactions
      WHERE guild_id = ? AND discord_user_id = ?
      ORDER BY id DESC
      LIMIT ?
    `).all(ids.guildId, ids.userId, Math.min(100, Math.max(1, Number(limit) || 30)));
    return rows.map(r => ({
      id: r.id,
      kind: r.kind,
      amount: toThb(r.amount_satang),
      balanceAfter: toThb(r.balance_after_satang),
      ref: r.ref || '',
      note: r.note || '',
      createdAt: r.created_at
    }));
  }

  // เทียบยอดบัญชีกับผลรวมประวัติ diff ไม่เป็นศูนย์แปลว่ายอดถูกแก้จากทางอื่น ต้องให้แอดมินตรวจ
  function reconciliation() {
    migrateFromJsonIfNeeded();
    const rows = db.prepare(`
      SELECT a.guild_id, a.discord_user_id, a.balance_satang,
             COALESCE(SUM(t.amount_satang), 0) AS ledger_satang
      FROM guild_wallet_accounts a
      LEFT JOIN guild_wallet_transactions t
        ON t.guild_id = a.guild_id AND t.discord_user_id = a.discord_user_id
      GROUP BY a.guild_id, a.discord_user_id, a.balance_satang
      ORDER BY a.guild_id, a.discord_user_id
    `).all();
    const accounts = rows.map(r => ({
      guildId: r.guild_id,
      discordUserId: r.discord_user_id,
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
    const agg = db.prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(balance_satang), 0) AS total FROM guild_wallet_accounts').get();
    return {
      migrated: Boolean(meta?.value),
      migration,
      accounts: Number(agg.cnt || 0),
      totalBalance: toThb(agg.total),
      balancesJsonPath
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
    findByIdempotencyKey,
    applyDelta,
    setBalance,
    listTransactions,
    reconciliation,
    status,
    balancesJsonPath
  };
}

module.exports = { createGuildWalletLedger, toSatang, toThb, MIGRATION_META_KEY };
