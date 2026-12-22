// สิทธิ์ตอบปุ่มของบอท: มีเจ้าของได้ตัวเดียว เก็บไว้ในฐานข้อมูลชุดเดียว
// กับร้าน (meovv.db ในโฟลเดอร์ข้อมูล) ไม่ใช่ไฟล์ในโฟลเดอร์โค้ด
// เดิมล็อกเป็นไฟล์ข้างโค้ด เผยแพร่รุ่นใหม่คนละเครื่อง/คนละกล่อง
// แต่ละตัวเห็นไฟล์ของตัวเอง เลยคิดว่าตัวเองเป็นตัวเดียวทั้งคู่
// แล้วแย่งตอบปุ่มกัน แผงหลักกับหน้า status โชว์รหัสเครื่องไม่ตรงกัน
//
// กติกาแย่งสิทธิ์:
// - ไม่มีเจ้าของ หรือเจ้าของเงียบเกินอายุสัญญา ตัวที่มาใหม่รับช่วงต่อ
// - รุ่นใหม่กว่าชนะทันที ตอนเผยแพร่รุ่นใหม่ตัวเก่าต้องถอยเอง
// - รุ่นเท่ากันแต่โปรเซสเริ่มทีหลังชัดเจน (เผยแพร่ซ้ำรุ่นเดิมหรือ
//   รีสตาร์ทเครื่องใหม่) ตัวใหม่รับช่วงต่อ ตัวเก่าถอยเอง ตัวซ้ำที่เริ่ม
//   พร้อมกันหรือเริ่มก่อนเจ้าของเดิมไม่แย่ง กันสลับเจ้าของไปมา
// - รุ่นเก่ากว่าแพ้เสมอ ตัวเก่าที่ตื่นกลับมาจะได้ไม่แย่งตอบ
// เจ้าของต่ออายุเรื่อย ๆ ตัวที่เสียสิทธิ์หยุดตอบและปิดตัวเอง
// ขอบเขตตรง ๆ: กลไกนี้ตัดสินได้เฉพาะตัวที่เปิดฐานชุดเดียวกัน
// ตัวเก่ารุ่นก่อนมีระบบนี้ หรือเครื่องที่ฐานแยกกันสนิท โค้ดฝั่งนี้
// ปิดให้ไม่ได้ ต้องปิดโปรเซสนั้นที่โฮสต์หรือเปลี่ยนกุญแจบอท

const LEASE_TTL_MS = 45 * 1000;
const LEASE_RENEW_MS = 15 * 1000;
// โปรเซสรุ่นเดียวกันต้องเริ่มหลังเจ้าของเดิมเกินช่วงนี้ถึงรับช่วงต่อได้
// กันสองตัวที่เริ่มพร้อมกันตอนขยายเครื่องสลับแย่งสิทธิ์กันไปมา
const LEASE_TAKEOVER_GRACE_MS = 10 * 1000;

function parseVersion(value) {
  const parts = String(value || '').trim().split('.')
    .map(part => Number.parseInt(part, 10));
  if (parts.length !== 3 || parts.some(part => !Number.isFinite(part) || part < 0)) {
    return null;
  }
  return parts;
}

// คืน 1 เมื่อ a ใหม่กว่า b, -1 เมื่อเก่ากว่า, 0 เมื่อเท่ากันหรือเทียบไม่ได้
function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
  }
  return 0;
}

function cleanInstanceId(value) {
  return String(value || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
}

// ตัดสินจากแถวเจ้าของปัจจุบันล้วน ๆ ไม่แตะฐานข้อมูล
// holder: { instanceId, version, leaseUntilMs, epoch, startedAtMs } หรือ null
// me: { instanceId, version, processStartedAtMs }
function decideLease(holder, me, nowMs = Date.now()) {
  const myId = cleanInstanceId(me?.instanceId);
  if (!myId) return { owner: false, reason: 'no-instance-id', holder: holder || null };
  if (!holder || !cleanInstanceId(holder.instanceId)) {
    return { owner: true, reason: 'claimed-empty', tookOver: false };
  }
  if (cleanInstanceId(holder.instanceId) === myId) {
    return { owner: true, reason: 'renewed', tookOver: false };
  }
  const leaseUntilMs = Number(holder.leaseUntilMs) || 0;
  if (leaseUntilMs <= nowMs) {
    return { owner: true, reason: 'claimed-expired', tookOver: true };
  }
  const cmp = compareVersions(me?.version, holder.version);
  if (cmp > 0) {
    return { owner: true, reason: 'took-over-newer-version', tookOver: true };
  }
  // รุ่นเดียวกันแต่โปรเซสนี้เริ่มหลังเจ้าของเดิมชัดเจน คือรอบเผยแพร่
  // หรือเครื่องใหม่ที่เพิ่งขึ้นมา ให้รับช่วงต่อ ตัวเก่าเห็นสิทธิ์เปลี่ยน
  // มือแล้วถอยเอง ตัวเก่าที่ลองขอคืนทีหลังเริ่มโปรเซสก่อนเจ้าของใหม่
  // จึงแย่งกลับไม่ได้ เจ้าของเลยไม่สลับไปมา
  const myStartedAtMs = Number(me?.processStartedAtMs) || 0;
  const holderStartedAtMs = Number(holder.startedAtMs) || 0;
  if (cmp === 0 && myStartedAtMs && holderStartedAtMs
    && myStartedAtMs > holderStartedAtMs + LEASE_TAKEOVER_GRACE_MS) {
    return { owner: true, reason: 'took-over-newer-process', tookOver: true };
  }
  return {
    owner: false,
    reason: cmp < 0 ? 'held-by-newer-version' : 'held-by-other',
    holder
  };
}

function ensureBotLeaseTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bot_lease (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      instance_id TEXT NOT NULL DEFAULT '',
      version TEXT NOT NULL DEFAULT '',
      host_label TEXT NOT NULL DEFAULT '',
      pid INTEGER NOT NULL DEFAULT 0,
      epoch INTEGER NOT NULL DEFAULT 0,
      started_at_ms INTEGER NOT NULL DEFAULT 0,
      heartbeat_at_ms INTEGER NOT NULL DEFAULT 0,
      lease_until_ms INTEGER NOT NULL DEFAULT 0
    );
  `);
}

function rowToHolder(row) {
  if (!row || !row.instance_id) return null;
  return {
    instanceId: String(row.instance_id),
    version: String(row.version || ''),
    hostLabel: String(row.host_label || ''),
    pid: Number(row.pid) || 0,
    epoch: Number(row.epoch) || 0,
    startedAtMs: Number(row.started_at_ms) || 0,
    heartbeatAtMs: Number(row.heartbeat_at_ms) || 0,
    leaseUntilMs: Number(row.lease_until_ms) || 0
  };
}

function readBotLease(db) {
  try {
    ensureBotLeaseTable(db);
    return rowToHolder(db.prepare('SELECT * FROM bot_lease WHERE id = 1').get());
  } catch {
    return null;
  }
}

// ขอหรือต่ออายุสิทธิ์ในธุรกรรมเดียว สองตัวกดพร้อมกันฐานเป็นคนตัดสิน
// คืน { owner, reason, tookOver, holder } holder คือเจ้าของหลังตัดสิน
function claimBotLease(db, {
  instanceId, version = '', hostLabel = '', pid = 0,
  processStartedAtMs = 0,
  nowMs = Date.now(), ttlMs = LEASE_TTL_MS
} = {}) {
  const myId = cleanInstanceId(instanceId);
  if (!db || typeof db.prepare !== 'function' || !myId) {
    return { owner: false, reason: 'no-database', holder: null };
  }
  ensureBotLeaseTable(db);
  const run = () => {
    const holder = rowToHolder(
      db.prepare('SELECT * FROM bot_lease WHERE id = 1').get());
    const decision = decideLease(holder, {
      instanceId: myId, version, processStartedAtMs
    }, nowMs);
    if (!decision.owner) return { ...decision, holder };
    const sameOwner = holder && holder.instanceId === myId;
    const epoch = sameOwner ? holder.epoch : (holder?.epoch || 0) + 1;
    // เก็บเวลาเริ่มโปรเซสของเจ้าของไว้เทียบรอบเผยแพร่ถัดไป ไม่ใช่เวลา
    // ที่ขอสิทธิ์สำเร็จ โปรเซสที่เริ่มก่อนแต่ขอสิทธิ์ทีหลังจะได้ไม่ดูใหม่กว่า
    const startedAtMs = sameOwner && holder.startedAtMs
      ? holder.startedAtMs
      : (Number(processStartedAtMs) || nowMs);
    db.prepare(`
      INSERT INTO bot_lease
        (id, instance_id, version, host_label, pid, epoch,
         started_at_ms, heartbeat_at_ms, lease_until_ms)
      VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        instance_id = excluded.instance_id,
        version = excluded.version,
        host_label = excluded.host_label,
        pid = excluded.pid,
        epoch = excluded.epoch,
        started_at_ms = excluded.started_at_ms,
        heartbeat_at_ms = excluded.heartbeat_at_ms,
        lease_until_ms = excluded.lease_until_ms
    `).run(
      myId,
      String(version || '').slice(0, 16),
      String(hostLabel || '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 24),
      Number(pid) || 0,
      epoch,
      startedAtMs,
      nowMs,
      nowMs + Math.max(1000, Number(ttlMs) || LEASE_TTL_MS)
    );
    return {
      ...decision,
      holder: rowToHolder(db.prepare('SELECT * FROM bot_lease WHERE id = 1').get())
    };
  };
  if (db.isTransaction) return run();
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = run();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

// คืนสิทธิ์ตอนปิดตัวเรียบร้อย ตัวถัดไปจะได้รับช่วงต่อทันทีไม่ต้องรอหมดอายุ
// คืนได้เฉพาะแถวที่เป็นของตัวเอง แถวของตัวอื่นห้ามแตะ
function releaseBotLease(db, instanceId) {
  const myId = cleanInstanceId(instanceId);
  if (!db || typeof db.prepare !== 'function' || !myId) return false;
  try {
    ensureBotLeaseTable(db);
    const out = db.prepare(
      'UPDATE bot_lease SET lease_until_ms = 0 WHERE id = 1 AND instance_id = ?'
    ).run(myId);
    return Number(out?.changes || 0) > 0;
  } catch {
    return false;
  }
}

module.exports = {
  LEASE_TTL_MS,
  LEASE_RENEW_MS,
  LEASE_TAKEOVER_GRACE_MS,
  compareVersions,
  decideLease,
  ensureBotLeaseTable,
  readBotLease,
  claimBotLease,
  releaseBotLease
};
