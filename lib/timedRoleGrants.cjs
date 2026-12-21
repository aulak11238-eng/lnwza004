'use strict';
// timedRoleGrants.cjs — ยศมีอายุที่ซื้อผ่าน Discord (ร้านยศในบอท)
//
// เดิมแผงร้านยศโชว์ "อายุ X วัน" แต่ตอนซื้อผ่าน Discord ไม่ได้บันทึก
// วันหมดอายุลงที่ไหนเลย ยศเลยอยู่ถาวรทั้งที่ขายแบบมีอายุ และมียศอยู่แล้ว
// ก็ซื้อต่ออายุไม่ได้ ตัวนี้เก็บวันหมดอายุลงตาราง guild_role_grants
// ตารางเดียวกับที่เว็บใช้ รอบกวาดใน server.js จึงถอดยศ+ส่ง DM แจ้ง
// หมดอายุ และเตือนก่อนหมดอายุให้เองตามเดิม ไม่ต้องมีรอบกวาดที่สอง
//
// กติกาต่ออายุแบบเดียวกับร้านขายยศเจ้าอื่น (Subscord/Krios):
// - คน+เซิร์ฟ+ยศเดียวกันมีบันทึกที่ยังไม่หมดอายุใบเดียว ต่ออายุคือ
//   บวกวันเพิ่มจากวันหมดอายุเดิม ไม่เริ่มนับจากวันที่กดซื้อ เวลาที่เหลือ
//   อยู่ไม่หาย
// - ใบเดิมที่สั้นกว่า (เช่นเว็บสร้างซ้ำไว้หลายใบ) ปิดทิ้งตอนต่ออายุ
//   ไม่งั้นรอบกวาดจะถอดยศตามใบสั้นทั้งที่จ่ายต่ออายุไปแล้ว
// - เลขอ้างอิงออเดอร์เดิมบันทึกซ้ำได้ผลเดิม ไม่บวกวันซ้ำ กดซ้ำหรือ
//   เครื่องตายกลางทางแล้วลองใหม่จึงไม่ยืดอายุฟรี
// - ต่ออายุแล้วล้างเครื่องหมายเตือนก่อนหมดอายุ เตือนรอบใหม่ตามวันใหม่

const DISCORD_ID_RE = /^\d{15,22}$/;
const DAY_MS = 86400_000;

function createTimedRoleGrants({ db } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createTimedRoleGrants ต้องได้รับ db (node:sqlite)');
  let savepointSeq = 0;

  function ensureSchema() {
    db.exec(`
      CREATE TABLE IF NOT EXISTS guild_role_grants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        discord_user_id TEXT NOT NULL,
        role_id TEXT NOT NULL,
        role_title TEXT NOT NULL DEFAULT '',
        order_ref TEXT NOT NULL DEFAULT '',
        duration_days INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT NOT NULL DEFAULT '',
        revoked_at TEXT NOT NULL DEFAULT '',
        reminder_sent_at TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_role_grants_expiring ON guild_role_grants(revoked_at, expires_at);
    `);
    // คอลัมน์เพิ่มแบบ additive โค้ดเก่าเปิดฐานเดียวกันได้ตามเดิม
    const cols = db.prepare('PRAGMA table_info(guild_role_grants)').all().map(c => c.name);
    if (!cols.includes('reminder_sent_at')) {
      db.exec("ALTER TABLE guild_role_grants ADD COLUMN reminder_sent_at TEXT NOT NULL DEFAULT ''");
    }
    if (!cols.includes('last_order_ref')) {
      db.exec("ALTER TABLE guild_role_grants ADD COLUMN last_order_ref TEXT NOT NULL DEFAULT ''");
    }
  }
  ensureSchema();

  function runInTransaction(fn) {
    if (db.isTransaction) {
      const name = `timed_role_sp_${++savepointSeq}`;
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

  function rowToGrant(row) {
    if (!row) return null;
    return {
      id: Number(row.id),
      guildId: row.guild_id,
      discordUserId: row.discord_user_id,
      roleId: row.role_id,
      roleTitle: row.role_title || '',
      orderRef: row.order_ref || '',
      lastOrderRef: row.last_order_ref || '',
      durationDays: Number(row.duration_days || 0),
      expiresAt: row.expires_at || '',
      revokedAt: row.revoked_at || '',
      createdAt: row.created_at
    };
  }

  function cleanIds(guildId, userId, roleId) {
    const g = String(guildId || '').trim();
    const u = String(userId || '').trim();
    const r = String(roleId || '').trim();
    return DISCORD_ID_RE.test(g) && DISCORD_ID_RE.test(u) && DISCORD_ID_RE.test(r)
      ? { guildId: g, userId: u, roleId: r }
      : null;
  }

  /**
   * บันทึกยศมีอายุหลังมอบยศสำเร็จ หรือต่ออายุใบเดิมที่ยังไม่หมดอายุ
   * durationDays เป็น 0 = ยศถาวร ไม่บันทึก คืน null
   * orderRef เดิมเรียกซ้ำคืนใบเดิม ไม่บวกวันซ้ำ
   */
  function recordOrExtendGrant({
    guildId, userId, roleId, roleTitle = '', orderRef = '', durationDays = 0, nowMs = Date.now()
  } = {}) {
    const days = Math.min(365, Math.max(0, Math.round(Number(durationDays) || 0)));
    if (days <= 0) return null;
    const ids = cleanIds(guildId, userId, roleId);
    if (!ids) throw new Error('รหัสเซิร์ฟเวอร์ ผู้ใช้ และยศต้องเป็นตัวเลข 15–22 หลัก');
    const ref = String(orderRef || '').trim().slice(0, 80);
    const title = String(roleTitle || '').slice(0, 80);
    const nowIso = new Date(nowMs).toISOString();

    return runInTransaction(() => {
      if (ref) {
        const sameOrder = db.prepare(`
          SELECT * FROM guild_role_grants
          WHERE guild_id = ? AND discord_user_id = ? AND role_id = ?
            AND revoked_at = '' AND (order_ref = ? OR last_order_ref = ?)
          ORDER BY id DESC LIMIT 1
        `).get(ids.guildId, ids.userId, ids.roleId, ref, ref);
        if (sameOrder) {
          return { duplicate: true, renewed: false, grant: rowToGrant(sameOrder) };
        }
      }

      const active = db.prepare(`
        SELECT * FROM guild_role_grants
        WHERE guild_id = ? AND discord_user_id = ? AND role_id = ?
          AND revoked_at = '' AND expires_at != '' AND expires_at > ?
        ORDER BY expires_at DESC, id DESC
      `).all(ids.guildId, ids.userId, ids.roleId, nowIso);

      if (active.length) {
        const [keeper, ...shorter] = active;
        const baseMs = Math.max(nowMs, Date.parse(keeper.expires_at));
        const expiresAt = new Date(baseMs + days * DAY_MS).toISOString();
        db.prepare(`
          UPDATE guild_role_grants
          SET expires_at = ?, duration_days = duration_days + ?,
              role_title = CASE WHEN ? != '' THEN ? ELSE role_title END,
              last_order_ref = ?, reminder_sent_at = ''
          WHERE id = ?
        `).run(expiresAt, days, title, title, ref, keeper.id);
        // ใบสั้นกว่าถูกใบที่ต่ออายุครอบไว้หมดแล้ว ปิดทิ้งกันรอบกวาดถอดยศก่อนเวลา
        for (const row of shorter) {
          db.prepare('UPDATE guild_role_grants SET revoked_at = ? WHERE id = ?').run(nowIso, row.id);
        }
        const updated = db.prepare('SELECT * FROM guild_role_grants WHERE id = ?').get(keeper.id);
        return { duplicate: false, renewed: true, grant: rowToGrant(updated) };
      }

      const expiresAt = new Date(nowMs + days * DAY_MS).toISOString();
      const info = db.prepare(`
        INSERT INTO guild_role_grants
          (guild_id, discord_user_id, role_id, role_title, order_ref, last_order_ref,
           duration_days, expires_at, revoked_at, reminder_sent_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '', ?)
      `).run(ids.guildId, ids.userId, ids.roleId, title, ref, ref, days, expiresAt, nowIso);
      const row = db.prepare('SELECT * FROM guild_role_grants WHERE id = ?').get(Number(info.lastInsertRowid));
      return { duplicate: false, renewed: false, grant: rowToGrant(row) };
    });
  }

  // ใบที่ยังไม่หมดอายุของยศนี้ (วันหมดอายุไกลสุด) ไม่มีคืน null
  function getActiveGrant(guildId, userId, roleId, nowMs = Date.now()) {
    const ids = cleanIds(guildId, userId, roleId);
    if (!ids) return null;
    const row = db.prepare(`
      SELECT * FROM guild_role_grants
      WHERE guild_id = ? AND discord_user_id = ? AND role_id = ?
        AND revoked_at = '' AND expires_at != '' AND expires_at > ?
      ORDER BY expires_at DESC, id DESC LIMIT 1
    `).get(ids.guildId, ids.userId, ids.roleId, new Date(nowMs).toISOString());
    return rowToGrant(row);
  }

  // ยศมีอายุทั้งหมดของคนนี้ในเซิร์ฟนี้ที่ยังไม่หมดอายุ ไว้โชว์ตอนกดเช็กยอด
  function listActiveGrantsForUser(guildId, userId, nowMs = Date.now()) {
    const g = String(guildId || '').trim();
    const u = String(userId || '').trim();
    if (!DISCORD_ID_RE.test(g) || !DISCORD_ID_RE.test(u)) return [];
    const rows = db.prepare(`
      SELECT * FROM guild_role_grants
      WHERE guild_id = ? AND discord_user_id = ?
        AND revoked_at = '' AND expires_at != '' AND expires_at > ?
      ORDER BY expires_at ASC, id ASC
    `).all(g, u, new Date(nowMs).toISOString());
    // ยศเดียวกันเหลือใบเดียว วันหมดอายุไกลสุด
    const byRole = new Map();
    for (const row of rows) byRole.set(row.role_id, rowToGrant(row));
    return [...byRole.values()].sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
  }

  return { ensureSchema, recordOrExtendGrant, getActiveGrant, listActiveGrantsForUser };
}

module.exports = { createTimedRoleGrants };
