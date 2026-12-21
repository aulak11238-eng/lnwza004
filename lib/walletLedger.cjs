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
// ซองที่จองไว้เกินเวลานี้ถือว่าค้าง (เครื่องดับ/เน็ตหลุดกลางทาง) คนถัดไปรับช่วงตรวจต่อได้
const VOUCHER_CLAIM_STALE_MS = 3 * 60 * 1000;

// กฎปัดเศษเงิน: สตางค์จำนวนเต็ม ครึ่งสตางค์ปัดขึ้นตามขนาด เผื่อคลาดเคลื่อน
// ทศนิยมลอย เช่น 1.005 บาทคือ 101 สตางค์ ไม่ใช่ 100 จากเลขลอยที่ต่ำกว่าครึ่งนิดเดียว
const toSatang = thb => {
  const value = Number(thb);
  if (!Number.isFinite(value)) return 0;
  const scaled = value * 100;
  return Math.round(scaled + (scaled >= 0 ? 1e-9 : -1e-9)) + 0;
};
// ชนิดรายการกว้าง ๆ ที่ผู้เรียกเติมป้ายจริงตามหลังได้ ไม่ถือว่าชนกับป้ายเฉพาะ
const GENERIC_TX_KINDS = new Set(['', 'wallet_credit', 'wallet_debit', 'adjust', 'bot_credit', 'bot_debit']);
const PENDING_RECORD_TTL_MS = 5 * 60 * 1000;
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
      CREATE TABLE IF NOT EXISTS truemoney_voucher_claims (
        code TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'claimed',
        amount_satang INTEGER NOT NULL DEFAULT 0,
        payer TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT '',
        order_ref TEXT NOT NULL DEFAULT '',
        discord_user_id TEXT NOT NULL DEFAULT '',
        claimed_at TEXT NOT NULL,
        redeemed_at TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );
    `);
    const cols = db.prepare('PRAGMA table_info(wallet_transactions)').all().map(c => c.name);
    if (!cols.includes('amount_satang')) db.exec('ALTER TABLE wallet_transactions ADD COLUMN amount_satang INTEGER');
    if (!cols.includes('balance_after_satang')) db.exec('ALTER TABLE wallet_transactions ADD COLUMN balance_after_satang INTEGER');
    if (!cols.includes('idempotency_key')) db.exec("ALTER TABLE wallet_transactions ADD COLUMN idempotency_key TEXT NOT NULL DEFAULT ''");
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_tx_idempotency
        ON wallet_transactions(idempotency_key) WHERE idempotency_key <> '';
    `);
    backfillLegacyIdempotencyKeys();
  }

  // รายการเงินรุ่นเก่าไม่มีคีย์กันซ้ำ เติมคีย์ให้แถวเดิมตอนเปิดฐาน
  // ซองเดิม/คืนเงินออเดอร์เดิมจึงชนคีย์เดิม ไม่เข้าเงินรอบสองหลังรีสตาร์ต
  // แถวซ้ำที่เกินมาได้คีย์แยกตามเลขแถว ประวัติเดิมไม่หายและไม่ถูกแก้ยอด
  function backfillLegacyIdempotencyKeys() {
    let rows = [];
    try {
      rows = db.prepare(`
        SELECT id, kind, ref FROM wallet_transactions
        WHERE COALESCE(idempotency_key, '') = ''
          AND kind IN ('topup', 'purchase', 'refund', 'purchase_refund', 'admin_credit', 'admin_debit')
        ORDER BY id ASC
      `).all();
    } catch {
      return;
    }
    if (!rows.length) return;
    const upd = db.prepare(
      "UPDATE wallet_transactions SET idempotency_key = ? WHERE id = ? AND COALESCE(idempotency_key, '') = ''"
    );
    for (const row of rows) {
      const ref = String(row.ref || '').trim();
      let key = '';
      if (row.kind === 'topup' && ref) key = `topup:${ref}`;
      else if (row.kind === 'refund' && ref) key = `order-refund:${ref}`;
      else if (row.kind === 'purchase') key = `wallet-pay-legacy:${ref || 'order'}:${row.id}`;
      else if (row.kind === 'purchase_refund') key = `purchase-refund-legacy:${ref || 'order'}:${row.id}`;
      else if (row.kind === 'admin_credit' || row.kind === 'admin_debit') key = `admin-adjust-legacy:${row.id}`;
      if (!key) continue;
      try { upd.run(key.slice(0, 160), row.id); } catch { /* คีย์หลักมีแถวแรกถือไว้แล้ว แถวนี้คงเดิม */ }
    }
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
          'SELECT id, discord_user_id, kind, ref, amount, balance_after, amount_satang, balance_after_satang FROM wallet_transactions WHERE idempotency_key = ?'
        ).get(key);
        if (existing) {
          // แถวรุ่นเก่าไม่มีช่องสตางค์ ใช้ยอดบาทเดิมเทียบแทน
          const existingAmountSatang = existing.amount_satang == null
            ? toSatang(existing.amount || 0)
            : Number(existing.amount_satang);
          const existingBalanceAfterSatang = existing.balance_after_satang == null
            ? toSatang(existing.balance_after || 0)
            : Number(existing.balance_after_satang);
          // คีย์เดิมยอดเท่ากันแต่คนละออเดอร์หรือคนละชนิดรายการ คือชนกัน
          // ไม่งั้นออเดอร์ใบที่สองจะได้ผลสำเร็จหลอก ๆ ทั้งที่เงินไม่ถูกหัก
          const refConflict = Boolean(String(existing.ref || '').trim() && String(ref || '').trim()
            && String(existing.ref).trim() !== String(ref).trim());
          const kindConflict = Boolean(!GENERIC_TX_KINDS.has(String(existing.kind || ''))
            && !GENERIC_TX_KINDS.has(String(kind || ''))
            && String(existing.kind) !== String(kind));
          if (existing.discord_user_id !== cleanId || existingAmountSatang !== delta
            || refConflict || kindConflict) {
            const err = new Error('รหัสกันทำรายการซ้ำนี้เคยใช้กับรายการเงินอื่นแล้ว กรุณาสร้างรายการใหม่');
            err.code = 'WALLET_IDEMPOTENCY_CONFLICT';
            throw err;
          }
          const current = Number(accountRow(cleanId)?.balance_satang || 0);
          return {
            userId: cleanId,
            previousSatang: existingBalanceAfterSatang - delta,
            balanceSatang: current,
            // ผลของรายการเดิมเป๊ะ ๆ ไว้โชว์ตอนกดซ้ำ แม้ยอดปัจจุบันขยับไปแล้ว
            balanceAfterSatang: existingBalanceAfterSatang,
            currentBalanceSatang: current,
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
      return {
        userId: cleanId, previousSatang: before, balanceSatang: after,
        balanceAfterSatang: after, currentBalanceSatang: after, txId, duplicate: false
      };
    });

    // รายการซ้ำไม่ตั้งตัวรอเติมป้ายทับรายการใหม่ล่าสุด ไม่งั้นบันทึกประวัติตามหลัง
    // อาจไปเติมป้ายลงแถวเก่าแทนแถวที่เพิ่งเกิด
    if (!out.duplicate) {
      pendingByUser.set(cleanId, {
        txId: out.txId,
        amountSatang: delta,
        balanceAfterSatang: out.balanceSatang,
        atMs: Date.now()
      });
    }
    // อยู่ในธุรกรรมของผู้เรียก สำเนา JSON รอเขียนรอบถัดไป ยอดจริงอยู่ใน SQLite แล้ว
    const mirrorOk = wasInTransaction ? null : writeJsonMirror();
    return {
      ...out,
      previous: toThb(out.previousSatang),
      balance: toThb(out.balanceSatang),
      resultBalance: toThb(out.balanceAfterSatang),
      currentBalance: toThb(out.currentBalanceSatang),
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
      const existing = db.prepare(
        'SELECT id, discord_user_id, kind, ref, amount_satang FROM wallet_transactions WHERE idempotency_key = ?'
      ).get(key);
      if (existing) {
        const refConflict = Boolean(String(existing.ref || '').trim() && String(ref || '').trim()
          && String(existing.ref).trim() !== String(ref).trim());
        const kindConflict = Boolean(!GENERIC_TX_KINDS.has(String(existing.kind || ''))
          && !GENERIC_TX_KINDS.has(String(kind || ''))
          && String(existing.kind) !== String(kind));
        if (existing.discord_user_id !== cleanId
          || (existing.amount_satang != null && Number(existing.amount_satang) !== amount)
          || refConflict || kindConflict) {
          const err = new Error('รหัสกันทำรายการซ้ำนี้เคยใช้กับรายการเงินอื่นแล้ว กรุณาสร้างรายการใหม่');
          err.code = 'WALLET_IDEMPOTENCY_CONFLICT';
          throw err;
        }
        pendingByUser.delete(cleanId);
        return enrich(Number(existing.id));
      }
    }
    const pending = pendingByUser.get(cleanId);
    if (pending && Date.now() - Number(pending.atMs || 0) > PENDING_RECORD_TTL_MS) {
      pendingByUser.delete(cleanId);
    } else if (pending && pending.amountSatang === amount && pending.balanceAfterSatang === balanceAfter) {
      pendingByUser.delete(cleanId);
      return enrich(pending.txId);
    }
    // ปรับยอดกับบันทึกประวัติมาจากคนละโปรเซส ตัวรอในหน่วยความจำมองไม่เห็นกัน
    // หาแถวเดิมจากฐานข้อมูลตรง ๆ: แถวป้ายกว้างยอดตรงกันคือรายการเดียวกัน เติมป้ายลงแถวนั้น
    const generic = db.prepare(`
      SELECT id FROM wallet_transactions
      WHERE discord_user_id = ? AND amount_satang = ? AND balance_after_satang = ?
        AND kind IN ('wallet_credit', 'wallet_debit', 'adjust', 'bot_credit', 'bot_debit')
        AND COALESCE(ref, '') = ''
      ORDER BY id DESC LIMIT 1
    `).get(cleanId, amount, balanceAfter);
    if (generic) return enrich(Number(generic.id));
    // ประวัติชนิดเดียวกันเลขอ้างอิงเดียวกันยอดเดียวกันมีอยู่แล้ว เช่นเช็กอินวันเดียวกัน
    // บันทึกซ้ำต้องคืนแถวเดิม ไม่สร้างแถวที่สองจนผลรวมประวัติเกินยอดจริง
    if (String(ref || '').trim()) {
      const sameRef = db.prepare(`
        SELECT id FROM wallet_transactions
        WHERE discord_user_id = ? AND kind = ? AND ref = ?
          AND amount_satang = ? AND balance_after_satang = ?
        ORDER BY id DESC LIMIT 1
      `).get(cleanId, String(kind || 'topup').slice(0, 24), String(ref).slice(0, 80), amount, balanceAfter);
      if (sameRef) return Number(sameRef.id);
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

  function findByIdempotencyKey(idempotencyKey) {
    const key = String(idempotencyKey || '').trim().slice(0, 160);
    if (!key) return null;
    migrateFromJsonIfNeeded();
    const row = db.prepare(
      'SELECT id, discord_user_id, kind, amount, balance_after, amount_satang, balance_after_satang, ref, note, created_at FROM wallet_transactions WHERE idempotency_key = ?'
    ).get(key);
    if (!row) return null;
    return {
      id: Number(row.id),
      discordUserId: row.discord_user_id,
      kind: row.kind,
      amountSatang: row.amount_satang == null ? toSatang(row.amount || 0) : Number(row.amount_satang),
      amount: row.amount_satang == null ? Number(row.amount || 0) : toThb(row.amount_satang),
      balanceAfterSatang: row.balance_after_satang == null ? toSatang(row.balance_after || 0) : Number(row.balance_after_satang),
      balanceAfter: row.balance_after_satang == null ? Number(row.balance_after || 0) : toThb(row.balance_after_satang),
      ref: row.ref || '',
      note: row.note || '',
      createdAt: row.created_at
    };
  }

  // --- จองซอง TrueMoney ในฐานข้อมูล ---
  // กดพร้อมกันจากเว็บ/บอท/คนละโปรเซส มีผู้ชนะจองได้คนเดียวเพราะรหัสซองเป็นคีย์หลัก
  // รับซองสำเร็จแล้วแถวเป็น redeemed ถาวร รีสตาร์ตหรือไฟล์ topups.json หายก็ยังรู้ว่าซองนี้ใช้แล้ว
  // และยอดที่รับไว้ยังอยู่ ขั้นเติมเข้ากระเป๋าพังกลางทาง กดซ้ำจึงเติมต่อจากยอดเดิมได้โดยไม่รับซองซ้ำ
  function mapVoucherClaim(row) {
    if (!row) return null;
    return {
      code: row.code,
      status: row.status,
      amountSatang: Number(row.amount_satang || 0),
      amount: toThb(row.amount_satang || 0),
      payer: row.payer || '',
      source: row.source || '',
      orderRef: row.order_ref || '',
      discordUserId: row.discord_user_id || '',
      claimedAt: row.claimed_at,
      redeemedAt: row.redeemed_at || '',
      updatedAt: row.updated_at
    };
  }

  function getVoucherClaim(code) {
    const cleanCode = String(code || '').trim();
    if (!cleanCode) return null;
    return mapVoucherClaim(
      db.prepare('SELECT * FROM truemoney_voucher_claims WHERE code = ?').get(cleanCode)
    );
  }

  function claimVoucher({ code, source = '', orderRef = '', discordUserId = '', nowMs = Date.now(), staleMs = VOUCHER_CLAIM_STALE_MS } = {}) {
    const cleanCode = String(code || '').trim();
    if (!/^[A-Za-z0-9]{6,64}$/.test(cleanCode)) throw new Error('รหัสซองอั่งเปาไม่ถูกต้อง');
    const now = new Date(nowMs).toISOString();
    return runInTransaction(() => {
      const existing = db.prepare('SELECT * FROM truemoney_voucher_claims WHERE code = ?').get(cleanCode);
      if (!existing) {
        db.prepare(`
          INSERT INTO truemoney_voucher_claims
            (code, status, source, order_ref, discord_user_id, claimed_at, updated_at)
          VALUES (?, 'claimed', ?, ?, ?, ?, ?)
        `).run(cleanCode, String(source || '').slice(0, 40), String(orderRef || '').slice(0, 40),
          String(discordUserId || '').slice(0, 24), now, now);
        return { state: 'claimed', tookOver: false, claim: getVoucherClaim(cleanCode) };
      }
      if (existing.status === 'redeemed') {
        return { state: 'redeemed', tookOver: false, claim: mapVoucherClaim(existing) };
      }
      if (existing.status === 'stuck') {
        return { state: 'stuck', tookOver: false, claim: mapVoucherClaim(existing) };
      }
      const claimedMs = Date.parse(existing.claimed_at || '');
      const ageMs = Number.isFinite(claimedMs) ? nowMs - claimedMs : Number.POSITIVE_INFINITY;
      if (ageMs < Math.max(0, Number(staleMs) || 0)) {
        return { state: 'in_progress', tookOver: false, claim: mapVoucherClaim(existing) };
      }
      // รายการจองค้างเกินเวลา รับช่วงตรวจต่อ แถวเดิมยังเป็นหลักฐานว่าซองนี้เคยถูกแตะแล้ว
      db.prepare(`
        UPDATE truemoney_voucher_claims
        SET source = ?, order_ref = ?, discord_user_id = ?, claimed_at = ?, updated_at = ?
        WHERE code = ? AND status = 'claimed'
      `).run(String(source || '').slice(0, 40), String(orderRef || '').slice(0, 40),
        String(discordUserId || '').slice(0, 24), now, now, cleanCode);
      return { state: 'claimed', tookOver: true, claim: getVoucherClaim(cleanCode) };
    });
  }

  function completeVoucherClaim({ code, amountSatang, payer = '', source = '', orderRef = '', discordUserId = '', nowMs = Date.now() } = {}) {
    const cleanCode = String(code || '').trim();
    const amount = Math.round(Number(amountSatang));
    if (!cleanCode || !Number.isSafeInteger(amount) || amount <= 0) {
      throw new Error('ยอดซองอั่งเปาไม่ถูกต้อง');
    }
    const now = new Date(nowMs).toISOString();
    return runInTransaction(() => {
      const existing = db.prepare('SELECT * FROM truemoney_voucher_claims WHERE code = ?').get(cleanCode);
      if (existing?.status === 'redeemed') {
        return { duplicate: true, claim: mapVoucherClaim(existing) };
      }
      if (existing) {
        db.prepare(`
          UPDATE truemoney_voucher_claims
          SET status = 'redeemed', amount_satang = ?, payer = ?,
              source = CASE WHEN ? <> '' THEN ? ELSE source END,
              order_ref = CASE WHEN ? <> '' THEN ? ELSE order_ref END,
              discord_user_id = CASE WHEN ? <> '' THEN ? ELSE discord_user_id END,
              redeemed_at = ?, updated_at = ?
          WHERE code = ?
        `).run(amount, String(payer || '').slice(0, 80),
          String(source || '').slice(0, 40), String(source || '').slice(0, 40),
          String(orderRef || '').slice(0, 40), String(orderRef || '').slice(0, 40),
          String(discordUserId || '').slice(0, 24), String(discordUserId || '').slice(0, 24),
          now, now, cleanCode);
      } else {
        db.prepare(`
          INSERT INTO truemoney_voucher_claims
            (code, status, amount_satang, payer, source, order_ref, discord_user_id, claimed_at, redeemed_at, updated_at)
          VALUES (?, 'redeemed', ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(cleanCode, amount, String(payer || '').slice(0, 80), String(source || '').slice(0, 40),
          String(orderRef || '').slice(0, 40), String(discordUserId || '').slice(0, 24), now, now, now);
      }
      return { duplicate: false, claim: getVoucherClaim(cleanCode) };
    });
  }

  // ตรวจซองไม่ผ่านและซองยังไม่ถูกใช้ ปล่อยการจองให้ลองใหม่ได้
  // ถ้ารับช่วงจากรายการค้างแล้วตรวจไม่ผ่าน อาจเป็นซองที่รอบก่อนรับไปแล้วแต่เครื่องดับก่อนบันทึก
  // เก็บแถวเป็น stuck ไว้ให้แอดมินตามยอด ไม่ปล่อยให้ใครหยิบซองใบเดิมไปวนซ้ำ
  function releaseVoucherClaim(code, { stuck = false, nowMs = Date.now() } = {}) {
    const cleanCode = String(code || '').trim();
    if (!cleanCode) return false;
    if (stuck) {
      const info = db.prepare(
        "UPDATE truemoney_voucher_claims SET status = 'stuck', updated_at = ? WHERE code = ? AND status = 'claimed'"
      ).run(new Date(nowMs).toISOString(), cleanCode);
      return info.changes > 0;
    }
    const info = db.prepare(
      "DELETE FROM truemoney_voucher_claims WHERE code = ? AND status = 'claimed'"
    ).run(cleanCode);
    return info.changes > 0;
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
    const KIND_LABELS_TH = {
      checkin: 'โบนัสเช็กอินรายวัน', topup: 'เติมเงินเข้ากระเป๋า',
      purchase: 'ชำระคำสั่งซื้อ', purchase_refund: 'คืนเงินคำสั่งซื้อ',
      refund: 'คืนเงินเข้ากระเป๋า', review_credit: 'เครดิตรีวิว',
      admin_credit: 'แอดมินเติมเครดิต', admin_debit: 'แอดมินหักเครดิต',
      opening_balance: 'ยอดยกมา', wallet_credit: 'เงินเข้ากระเป๋า',
      wallet_debit: 'เงินออกจากกระเป๋า', adjust: 'ปรับยอดกระเป๋า',
      bot_credit: 'เงินเข้ากระเป๋า', bot_debit: 'เงินออกจากกระเป๋า',
      bot_set_balance: 'ตั้งยอดกระเป๋าโดยแอดมิน'
    };
    return rows.map(r => ({
      id: r.id,
      kind: r.kind,
      kindLabelTh: KIND_LABELS_TH[r.kind] || 'รายการกระเป๋าเงิน',
      amount: r.amount_satang == null ? Number(r.amount || 0) : toThb(r.amount_satang),
      amountSatang: r.amount_satang == null ? toSatang(r.amount || 0) : Number(r.amount_satang),
      balanceAfter: r.balance_after_satang == null ? Number(r.balance_after || 0) : toThb(r.balance_after_satang),
      balanceAfterSatang: r.balance_after_satang == null
        ? toSatang(r.balance_after || 0) : Number(r.balance_after_satang),
      ref: r.ref || '',
      note: r.note || '',
      createdAt: r.created_at
    }));
  }

  // เทียบยอดบัญชีกับผลรวมประวัติฝั่ง SQLite (แถวเก่าก่อนย้ายไม่มี amount_satang ไม่นับ)
  // diff ไม่เป็นศูนย์แปลว่ามีรายการประวัติอย่างเดียวหรือยอดถูกแก้จากทางอื่น ต้องให้แอดมินตรวจ
  function reconciliation() {
    migrateFromJsonIfNeeded();
    // รวมผู้ใช้ที่มีประวัติแต่ไม่มีแถวบัญชีด้วย ประวัติลอย ๆ ต้องโผล่เป็นส่วนต่าง
    // ไม่ใช่หายจากรายงานจนแอดมินคิดว่ายอดตรงทุกบัญชี
    const rows = db.prepare(`
      SELECT ids.user_id AS user_id,
             COALESCE(a.balance_satang, 0) AS balance_satang,
             COALESCE(SUM(t.amount_satang), 0) AS ledger_satang
      FROM (
        SELECT discord_user_id AS user_id FROM wallet_accounts
        UNION
        SELECT discord_user_id AS user_id FROM wallet_transactions
          WHERE amount_satang IS NOT NULL
      ) ids
      LEFT JOIN wallet_accounts a ON a.discord_user_id = ids.user_id
      LEFT JOIN wallet_transactions t
        ON t.discord_user_id = ids.user_id AND t.amount_satang IS NOT NULL
      GROUP BY ids.user_id, a.balance_satang
      ORDER BY ids.user_id
    `).all();
    const accounts = rows.map(r => ({
      discordUserId: r.user_id,
      balance: toThb(r.balance_satang),
      balanceSatang: Number(r.balance_satang),
      ledgerTotal: toThb(r.ledger_satang),
      ledgerTotalSatang: Number(r.ledger_satang),
      diff: toThb(Number(r.balance_satang) - Number(r.ledger_satang)),
      diffSatang: Number(r.balance_satang) - Number(r.ledger_satang)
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
    findByIdempotencyKey,
    getVoucherClaim,
    claimVoucher,
    completeVoucherClaim,
    releaseVoucherClaim,
    listTransactions,
    reconciliation,
    status,
    balanceJsonPath
  };
}

module.exports = { createWalletLedger, toSatang, toThb, MIGRATION_META_KEY, VOUCHER_CLAIM_STALE_MS };
