// adminGuard.js — ชั้นความปลอดภัยฝั่งแอดมิน (pure logic, ไม่แตะ IO/DB/Discord โดยตรง)
//
// รวมกฎที่ ตัวประสานงานหลัก (server.js / bot) ต้องบังคับใช้จริงฝั่งเซิร์ฟเวอร์เสมอ:
//   1. บทบาท owner/staff/support จาก Discord ID lists ใน env/config ที่ส่งเข้ามา
//   2. Step-up confirmation สำหรับคืนเงิน/ลบ/เปลี่ยนเบอร์รับเงิน (พิมพ์ยืนยัน + หมดอายุสั้น + ใช้ครั้งเดียว)
//   3. Audit log entry builder (ตัด secret, mask เบอร์บัญชี, hash chain กันแก้ย้อนหลัง)
//   4. Rate limit การปลดล็อกแอดมินผิด + แจ้งเตือนเมื่อเกินเกณฑ์
//   5. Overview aggregator จากข้อมูลที่ส่งเข้า (ยอดขาย/ออเดอร์ค้าง/สต็อก/AI quota/ต้นทุน/บอท/error)
//   6. Soft delete + undo helper
//   7. โหมดข้อมูลจำลองแยก namespace (test ไม่ปน live)
//   8. CSV export ปลอดภัยจาก formula injection + ตัดคอลัมน์ secret
//   9. เช็กออเดอร์รหัสสั้นต้องมี รหัสลับใบเสร็จ + การจำกัดจำนวนครั้ง
//
// ไฟล์นี้ไม่เก็บ secret ใด ๆ และไม่ log ค่าที่ส่งเข้ามา ผู้เรียกต้องไม่ส่ง passcode
// มาเป็น key ของ rate limit (ใช้ actorId/IP เท่านั้น)

import crypto from 'node:crypto';
import {
  LOW_STOCK_THRESHOLD,
  buildSalesChart,
  normalizeAiQuotaRow,
  stockQuantityOf
} from './adminSafety.js';

export { LOW_STOCK_THRESHOLD };

// ---------------------------------------------------------------------------
// 1. บทบาท owner / staff / support
// ---------------------------------------------------------------------------

export const ADMIN_ROLES = Object.freeze(['owner', 'staff', 'support']);
export const ROLE_RANK = Object.freeze({ support: 1, staff: 2, owner: 3 });

const DISCORD_ID_RE = /^\d{15,22}$/;

// รับได้ทั้ง string คั่นด้วย comma/space/semicolon, array, Set — คืน array ของ ID ที่ valid ไม่ซ้ำ
export function parseDiscordIdList(input) {
  const raw = input instanceof Set ? [...input]
    : Array.isArray(input) ? input
      : String(input ?? '').split(/[\s,;]+/);
  const out = [];
  for (const item of raw) {
    const id = String(item ?? '').trim();
    if (DISCORD_ID_RE.test(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

// รวม ID lists จาก config ที่ส่งเข้า + env
// env ที่รองรับ: OWNER_DISCORD_IDS / ADMIN_OWNER_DISCORD_IDS / ADMIN_DISCORD_IDS (เดิม = owner)
//                STAFF_DISCORD_IDS / ADMIN_STAFF_DISCORD_IDS
//                SUPPORT_DISCORD_IDS / ADMIN_SUPPORT_DISCORD_IDS
export function resolveAdminRoleLists({ ownerIds, staffIds, supportIds, env = {} } = {}) {
  const merge = (...sources) => [...new Set(sources.flatMap(s => parseDiscordIdList(s)))];
  return {
    owner: merge(ownerIds, env.OWNER_DISCORD_IDS, env.ADMIN_OWNER_DISCORD_IDS, env.ADMIN_DISCORD_IDS),
    staff: merge(staffIds, env.STAFF_DISCORD_IDS, env.ADMIN_STAFF_DISCORD_IDS),
    support: merge(supportIds, env.SUPPORT_DISCORD_IDS, env.ADMIN_SUPPORT_DISCORD_IDS)
  };
}

const isRoleLists = v => v && typeof v === 'object'
  && (Array.isArray(v.owner) || Array.isArray(v.staff) || Array.isArray(v.support));

// config รับได้ทั้ง { ownerIds, staffIds, supportIds, env } หรือ lists ที่ resolve แล้ว { owner, staff, support }
export function roleForDiscordId(discordId, config = {}) {
  const id = String(discordId ?? '').trim();
  if (!DISCORD_ID_RE.test(id)) return null;
  const lists = isRoleLists(config) ? resolveAdminRoleLists({
    ownerIds: config.owner, staffIds: config.staff, supportIds: config.support
  }) : resolveAdminRoleLists(config);
  if (lists.owner.includes(id)) return 'owner';
  if (lists.staff.includes(id)) return 'staff';
  if (lists.support.includes(id)) return 'support';
  return null;
}

export function hasMinRole(role, minRole) {
  return (ROLE_RANK[role] || 0) >= (ROLE_RANK[minRole] || Infinity);
}

// ตารางสิทธิ์: action -> บทบาทขั้นต่ำ + ต้อง step-up หรือไม่
// คืนเงิน/ลบ = staff ขึ้นไป + step-up, เปลี่ยนเบอร์รับเงิน = owner เท่านั้น + step-up
export const ADMIN_ACTIONS = Object.freeze({
  overview: Object.freeze({ minRole: 'support', stepUp: false, label: 'ดูภาพรวม' }),
  order_lookup: Object.freeze({ minRole: 'support', stepUp: false, label: 'เช็กออเดอร์' }),
  ticket_reply: Object.freeze({ minRole: 'support', stepUp: false, label: 'ตอบ ticket' }),
  orders_manage: Object.freeze({ minRole: 'staff', stepUp: false, label: 'จัดการออเดอร์' }),
  stock_manage: Object.freeze({ minRole: 'staff', stepUp: false, label: 'จัดการสต็อก' }),
  products_manage: Object.freeze({ minRole: 'staff', stepUp: false, label: 'จัดการสินค้า' }),
  export_csv: Object.freeze({ minRole: 'staff', stepUp: false, label: 'ส่งออก CSV' }),
  test_data: Object.freeze({ minRole: 'staff', stepUp: false, label: 'ใช้ข้อมูลจำลอง' }),
  refund: Object.freeze({ minRole: 'staff', stepUp: true, label: 'คืนเงิน' }),
  delete: Object.freeze({ minRole: 'staff', stepUp: true, label: 'ลบข้อมูล' }),
  change_payout_account: Object.freeze({ minRole: 'owner', stepUp: true, label: 'เปลี่ยนเบอร์รับเงิน' }),
  manage_admins: Object.freeze({ minRole: 'owner', stepUp: false, label: 'จัดการแอดมิน' }),
  audit_view: Object.freeze({ minRole: 'owner', stepUp: false, label: 'ดูบันทึกการทำงาน' })
});

const ACTION_ALIASES = Object.freeze({
  view_overview: 'overview',
  refund_order: 'refund',
  delete_record: 'delete',
  soft_delete: 'delete',
  export: 'export_csv',
  change_payout: 'change_payout_account',
  update_payout_account: 'change_payout_account',
  payout_account: 'change_payout_account'
});

export function normalizeAdminAction(action) {
  const key = String(action ?? '').trim().toLowerCase();
  return ACTION_ALIASES[key] || key;
}

// ตัดสินสิทธิ์แบบ fail-closed: action ไม่รู้จัก = ปฏิเสธทุกคน
// stepUpVerified: ผู้เรียกยืนยัน step-up ผ่านแล้ว (หรือใช้ createAdminGuard ที่ verify ให้)
export function authorizeAdminAction({ discordId, role, action, config, stepUpVerified = false } = {}) {
  const normalized = normalizeAdminAction(action);
  const spec = ADMIN_ACTIONS[normalized];
  const actorRole = role || roleForDiscordId(discordId, config || {});
  if (!spec) {
    return {
      ok: false, code: 'unknown_action', action: normalized, role: actorRole,
      requiredRole: null, requiresStepUp: false,
      reason: `ไม่รู้จัก action "${normalized}" ปฏิเสธไว้ก่อน (fail-closed)`
    };
  }
  if (!actorRole) {
    return {
      ok: false, code: 'not_admin', action: normalized, role: null,
      requiredRole: spec.minRole, requiresStepUp: spec.stepUp,
      reason: 'บัญชีนี้ไม่มีบทบาทแอดมิน (owner/staff/support)'
    };
  }
  if (!hasMinRole(actorRole, spec.minRole)) {
    return {
      ok: false, code: 'insufficient_role', action: normalized, role: actorRole,
      requiredRole: spec.minRole, requiresStepUp: spec.stepUp,
      reason: `ต้องเป็น ${spec.minRole} ขึ้นไปถึงจะ${spec.label}ได้ (ปัจจุบัน: ${actorRole})`
    };
  }
  if (spec.stepUp && !stepUpVerified) {
    return {
      ok: false, code: 'step_up_required', action: normalized, role: actorRole,
      requiredRole: spec.minRole, requiresStepUp: true,
      reason: `${spec.label}ต้องยืนยันขั้นที่สองก่อน (พิมพ์ยืนยันภายในเวลาสั้น ๆ)`
    };
  }
  return {
    ok: true, code: 'ok', action: normalized, role: actorRole,
    requiredRole: spec.minRole, requiresStepUp: spec.stepUp, reason: ''
  };
}

// ---------------------------------------------------------------------------
// 2. Step-up confirmation (คืนเงิน / ลบ / เปลี่ยนเบอร์รับเงิน)
// ---------------------------------------------------------------------------

export const DEFAULT_STEP_UP_TTL_MS = 2 * 60 * 1000; // 2 นาที
const STEP_UP_TTL_MIN_MS = 10 * 1000;
const STEP_UP_TTL_MAX_MS = 10 * 60 * 1000;

export const STEP_UP_ACTIONS = Object.freeze({
  refund: Object.freeze({ label: 'คืนเงิน', phrase: 'ยืนยันคืนเงิน' }),
  delete: Object.freeze({ label: 'ลบข้อมูล', phrase: 'ยืนยันลบ' }),
  change_payout_account: Object.freeze({ label: 'เปลี่ยนเบอร์รับเงิน', phrase: 'ยืนยันเปลี่ยนเบอร์รับเงิน' })
});

const clampStepUpTtl = ttlMs => {
  const n = Number(ttlMs);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_STEP_UP_TTL_MS;
  return Math.min(STEP_UP_TTL_MAX_MS, Math.max(STEP_UP_TTL_MIN_MS, Math.floor(n)));
};

// สร้าง challenge: วลีที่ต้องพิมพ์ผูกกับ action + target เสมอ กันเอา challenge
// ของรายการหนึ่งไปยืนยันอีกรายการหนึ่ง
export function createStepUpChallenge({ actorId, action, targetId = '', nowMs = Date.now(), ttlMs } = {}) {
  const normalized = normalizeAdminAction(action);
  const spec = STEP_UP_ACTIONS[normalized];
  if (!spec) {
    return { ok: false, code: 'not_step_up_action', reason: `action "${normalized}" ไม่ใช่รายการที่ต้อง step-up` };
  }
  const actor = String(actorId ?? '').trim();
  if (!actor) return { ok: false, code: 'missing_actor', reason: 'ต้องใส่ผู้ยืนยัน (actorId)' };
  const target = String(targetId ?? '').trim();
  const ttl = clampStepUpTtl(ttlMs);
  const challenge = {
    id: crypto.randomUUID(),
    actorId: actor,
    action: normalized,
    targetId: target,
    phrase: target ? `${spec.phrase} ${target}` : spec.phrase,
    issuedAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + ttl).toISOString(),
    ttlMs: ttl
  };
  return { ok: true, challenge };
}

const normalizeTyped = text => String(text ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

export function verifyStepUpChallenge(challenge, {
  actorId, action, targetId, typedText, text, nowMs = Date.now()
} = {}) {
  if (!challenge || typeof challenge !== 'object' || !challenge.phrase || !challenge.expiresAt) {
    return { ok: false, code: 'invalid_challenge', reason: 'ไม่เจอรายการยืนยัน เริ่มยืนยันใหม่หน่อย' };
  }
  const expiresMs = Date.parse(challenge.expiresAt);
  if (!Number.isFinite(expiresMs) || nowMs >= expiresMs) {
    return { ok: false, code: 'expired', reason: 'ยืนยันหมดอายุแล้ว เริ่มยืนยันใหม่หน่อย', expiresAt: challenge.expiresAt };
  }
  if (actorId !== undefined && String(actorId) !== String(challenge.actorId)) {
    return { ok: false, code: 'actor_mismatch', reason: 'ผู้ยืนยันไม่ใช่คนที่เริ่มรายการนี้' };
  }
  if (action !== undefined && normalizeAdminAction(action) !== challenge.action) {
    return { ok: false, code: 'action_mismatch', reason: 'การยืนยันนี้ใช้กับรายการอื่นไม่ได้' };
  }
  if (targetId !== undefined && String(targetId ?? '').trim() !== String(challenge.targetId ?? '')) {
    return { ok: false, code: 'target_mismatch', reason: 'การยืนยันนี้ผูกกับเป้าหมายอื่น ใช้แทนกันไม่ได้' };
  }
  if (normalizeTyped(typedText ?? text) !== normalizeTyped(challenge.phrase)) {
    return { ok: false, code: 'phrase_mismatch', reason: `พิมพ์ไม่ตรง ต้องพิมพ์ว่า "${challenge.phrase}"` };
  }
  return { ok: true, code: 'ok', reason: '', remainingMs: expiresMs - nowMs };
}

// Manager แบบ stateful: challenge ใช้ได้ครั้งเดียว พิมพ์ผิดครบ maxAttempts จะถูกยกเลิก
export function createStepUpManager({ ttlMs, maxAttempts = 3, now = Date.now } = {}) {
  const pending = new Map(); // id -> { challenge, attemptsLeft }
  const prune = nowMs => {
    for (const [id, entry] of pending) {
      if (nowMs >= Date.parse(entry.challenge.expiresAt)) pending.delete(id);
    }
  };
  return {
    issue({ actorId, action, targetId = '', nowMs = now() } = {}) {
      prune(nowMs);
      const created = createStepUpChallenge({ actorId, action, targetId, nowMs, ttlMs });
      if (!created.ok) return created;
      pending.set(created.challenge.id, {
        challenge: created.challenge,
        attemptsLeft: Math.max(1, Math.floor(Number(maxAttempts) || 3))
      });
      return created;
    },
    verify(challengeId, { actorId, action, targetId, typedText, text, nowMs = now() } = {}) {
      const entry = pending.get(String(challengeId ?? ''));
      if (!entry) {
        return { ok: false, code: 'invalid_challenge', reason: 'ไม่พบรายการยืนยัน (อาจหมดอายุหรือถูกใช้ไปแล้ว)' };
      }
      const result = verifyStepUpChallenge(entry.challenge, {
        actorId, action, targetId, typedText, text, nowMs
      });
      if (result.ok) {
        pending.delete(entry.challenge.id); // ใช้ครั้งเดียว กัน replay
        return { ...result, challenge: entry.challenge };
      }
      if (result.code === 'expired') {
        pending.delete(entry.challenge.id);
        return result;
      }
      entry.attemptsLeft -= 1;
      if (entry.attemptsLeft <= 0) {
        pending.delete(entry.challenge.id);
        return { ...result, code: 'attempts_exhausted', reason: 'พิมพ์ยืนยันผิดหลายครั้ง รายการนี้ยกเลิกแล้ว เริ่มใหม่หน่อย' };
      }
      return { ...result, attemptsLeft: entry.attemptsLeft };
    },
    pendingCount(nowMs = now()) { prune(nowMs); return pending.size; }
  };
}

// ---------------------------------------------------------------------------
// 3. Audit log entry builder
// ---------------------------------------------------------------------------

const SECRET_KEY_RE = /(pass(word|code)?|secret|token|api[_-]?key|authorization|cookie|private[_-]?key|receipt[_-]?secret|session)/i;
const ACCOUNT_KEY_RE = /(payout|bank|account|phone|mobile|promptpay|truemoney|wallet[_-]?id)/i;

const maskAccount = value => {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length < 4) return '***';
  return `***${digits.slice(-4)}`;
};

// ตัด secret ออกจากค่าที่จะลง บันทึกการทำงาน เสมอ (recursive, จำกัดความลึก/ความยาว)
export function redactForAudit(value, keyHint = '', depth = 0) {
  if (SECRET_KEY_RE.test(String(keyHint))) return '[redacted]';
  if (ACCOUNT_KEY_RE.test(String(keyHint)) && (typeof value === 'string' || typeof value === 'number')) {
    return maskAccount(value);
  }
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === 'string') return value.slice(0, 500);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (depth >= 4) return '[truncated]';
  if (Array.isArray(value)) return value.slice(0, 50).map(v => redactForAudit(v, '', depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactForAudit(v, k, depth + 1);
    return out;
  }
  return String(value).slice(0, 200);
}

// diff แบบ shallow: { field: { from, to } } เฉพาะฟิลด์ที่เปลี่ยน ค่าถูก redact แล้ว
export function diffForAudit(before = {}, after = {}) {
  const a = before && typeof before === 'object' ? before : {};
  const b = after && typeof after === 'object' ? after : {};
  const changes = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (JSON.stringify(a[key] ?? null) !== JSON.stringify(b[key] ?? null)) {
      changes[key] = { from: redactForAudit(a[key] ?? null, key), to: redactForAudit(b[key] ?? null, key) };
    }
  }
  return changes;
}

const stableStringify = value => {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
};

const auditHash = entry => crypto.createHash('sha256')
  .update(`${entry.prevHash || ''}|${stableStringify({ ...entry, hash: undefined })}`)
  .digest('hex');

// สร้าง audit entry พร้อม hash chain (ส่ง prevHash ของ entry ก่อนหน้าเข้ามา)
// entry ที่คืนไม่มี secret และเบอร์บัญชี/เบอร์รับเงินถูก mask เหลือ 4 หลักท้าย
export function buildAuditEntry({
  actorId = '', actorTag = '', role = null, action = '',
  targetType = '', targetId = '', before, after, changes,
  reason = '', ip = '', userAgent = '', namespace, testMode,
  prevHash = '', id, nowMs = Date.now(), at
} = {}) {
  const entry = {
    id: id ? String(id) : crypto.randomUUID(),
    at: at ? new Date(at).toISOString() : new Date(nowMs).toISOString(),
    actor: {
      id: String(actorId ?? ''),
      tag: String(actorTag ?? '').slice(0, 80),
      role: ADMIN_ROLES.includes(role) ? role : null
    },
    action: normalizeAdminAction(action) || String(action ?? ''),
    target: { type: String(targetType ?? ''), id: String(targetId ?? '') },
    changes: changes && typeof changes === 'object'
      ? redactForAudit(changes)
      : diffForAudit(before, after),
    reason: String(reason ?? '').slice(0, 300),
    context: {
      ip: String(ip ?? '').slice(0, 64),
      userAgent: String(userAgent ?? '').slice(0, 200)
    },
    namespace: resolveNamespace({ namespace, testMode }),
    prevHash: String(prevHash ?? '')
  };
  entry.hash = auditHash(entry);
  return entry;
}

export function verifyAuditEntryHash(entry) {
  if (!entry || typeof entry !== 'object' || !entry.hash) return false;
  return auditHash(entry) === entry.hash;
}

// ---------------------------------------------------------------------------
// 4. Rate limit การปลดล็อกผิด + แจ้งเตือนเมื่อเกินเกณฑ์
// ---------------------------------------------------------------------------

// key ต้องเป็น actorId หรือ IP เท่านั้น ห้ามใช้ passcode/secret เป็น key
// alert ยิงครั้งเดียวเมื่อจำนวนครั้งผิดแตะ alertThreshold และอีกครั้งเมื่อถูกล็อก
// (ถ้าสองเกณฑ์เท่ากัน ยิงครั้งเดียวระดับ critical) ผ่าน onAlert และในผลลัพธ์
export function createUnlockGuard({
  maxFailures = 5,
  windowMs = 10 * 60 * 1000,
  lockoutMs = 15 * 60 * 1000,
  alertThreshold = 3,
  onAlert = null,
  now = Date.now
} = {}) {
  const max = Math.max(1, Math.floor(Number(maxFailures) || 5));
  const window = Math.max(1000, Math.floor(Number(windowMs) || 600000));
  const lockout = Math.max(1000, Math.floor(Number(lockoutMs) || 900000));
  const threshold = Math.max(1, Math.floor(Number(alertThreshold) || 3));
  const buckets = new Map(); // key -> { failures: [ts], lockedUntil, alertedAtCount }

  const bucketFor = (key, nowMs) => {
    const k = String(key ?? 'unknown').slice(0, 128) || 'unknown';
    let bucket = buckets.get(k);
    if (!bucket) {
      bucket = { failures: [], lockedUntil: 0, alertedAtCount: 0 };
      buckets.set(k, bucket);
    }
    bucket.failures = bucket.failures.filter(t => nowMs - t < window);
    if (bucket.lockedUntil && nowMs >= bucket.lockedUntil) {
      bucket.lockedUntil = 0;
      bucket.failures = [];
      bucket.alertedAtCount = 0;
    }
    return { key: k, bucket };
  };

  const decision = (key, bucket, nowMs, alert = null) => {
    const locked = bucket.lockedUntil > nowMs;
    return {
      allowed: !locked,
      locked,
      failures: bucket.failures.length,
      remainingAttempts: Math.max(0, max - bucket.failures.length),
      retryAfterMs: locked ? bucket.lockedUntil - nowMs : 0,
      lockedUntil: locked ? new Date(bucket.lockedUntil).toISOString() : null,
      shouldAlert: Boolean(alert),
      alert
    };
  };

  const fireAlert = alert => {
    if (!alert || typeof onAlert !== 'function') return;
    try { onAlert(alert); } catch { /* แจ้งเตือนพังต้องไม่ทำให้ guard พัง */ }
  };

  return {
    check(key, { nowMs = now() } = {}) {
      const { key: k, bucket } = bucketFor(key, nowMs);
      return decision(k, bucket, nowMs);
    },
    recordFailure(key, { nowMs = now(), actorId = '', ip = '' } = {}) {
      const { key: k, bucket } = bucketFor(key, nowMs);
      if (bucket.lockedUntil > nowMs) return decision(k, bucket, nowMs);
      bucket.failures.push(nowMs);
      const count = bucket.failures.length;
      let alert = null;
      if (count >= max) {
        bucket.lockedUntil = nowMs + lockout;
        alert = {
          type: 'admin_unlock_locked', severity: 'critical', key: k,
          actorId: String(actorId ?? ''), ip: String(ip ?? ''),
          failures: count, threshold, maxFailures: max,
          lockedUntil: new Date(bucket.lockedUntil).toISOString(),
          at: new Date(nowMs).toISOString(),
          message: `ปลดล็อกแอดมินผิด ${count} ครั้ง ล็อกชั่วคราว ${Math.round(lockout / 60000)} นาที`
        };
      } else if (count >= threshold && bucket.alertedAtCount < threshold) {
        bucket.alertedAtCount = count;
        alert = {
          type: 'admin_unlock_failures', severity: 'warning', key: k,
          actorId: String(actorId ?? ''), ip: String(ip ?? ''),
          failures: count, threshold, maxFailures: max,
          lockedUntil: null, at: new Date(nowMs).toISOString(),
          message: `ปลดล็อกแอดมินผิด ${count} ครั้ง (เกณฑ์แจ้งเตือน ${threshold} ครั้ง)`
        };
      }
      fireAlert(alert);
      return decision(k, bucket, nowMs, alert);
    },
    recordSuccess(key, { nowMs = now() } = {}) {
      const { key: k } = bucketFor(key, nowMs);
      buckets.delete(k);
      return { allowed: true, locked: false, failures: 0, remainingAttempts: max, retryAfterMs: 0, lockedUntil: null, shouldAlert: false, alert: null };
    },
    reset(key) { buckets.delete(String(key ?? 'unknown').slice(0, 128)); }
  };
}

// ---------------------------------------------------------------------------
// 7. โหมดข้อมูลจำลองแยก namespace (ประกาศก่อน overview เพราะ overview ใช้กรอง)
// ---------------------------------------------------------------------------

export function normalizeNamespace(input) {
  const v = String(input ?? '').trim().toLowerCase();
  if (['test', 'testing', 'sandbox', 'staging', 'dev'].includes(v)) return 'test';
  if (['live', 'production', 'prod', 'real'].includes(v)) return 'live';
  return null;
}

export function resolveNamespace({ namespace, testMode, env = {} } = {}) {
  const explicit = normalizeNamespace(namespace);
  if (explicit) return explicit;
  if (testMode === true) return 'test';
  if (testMode === false) return 'live';
  if (String(env.TEST_MODE ?? '').toLowerCase() === 'true' || env.TEST_MODE === '1') return 'test';
  return normalizeNamespace(env.APP_ENV || env.NODE_ENV) || 'live';
}

const NAMESPACE_PREFIX_RE = /^(live|test):/;

// คีย์เก็บข้อมูลแยก namespace: live:orders / test:orders — ข้อมูลจำลองไม่มีวันปนของจริง
export function namespaceKey(namespace, key) {
  const ns = normalizeNamespace(namespace) || 'live';
  const clean = String(key ?? '').replace(NAMESPACE_PREFIX_RE, '');
  return `${ns}:${clean}`;
}

export function parseNamespacedKey(key) {
  const raw = String(key ?? '');
  const match = raw.match(NAMESPACE_PREFIX_RE);
  if (!match) return { namespace: 'live', key: raw };
  return { namespace: match[1], key: raw.slice(match[0].length) };
}

export function recordNamespace(record) {
  if (!record || typeof record !== 'object') return 'live';
  const explicit = normalizeNamespace(record.namespace);
  if (explicit) return explicit;
  if (record.isTest === true || record.test === true || record.testMode === true) return 'test';
  if (Number(record.is_test) === 1) return 'test';
  const simLabel = /(^|[^A-Za-z])TEST([^A-Za-z]|$)|จำลอง|ทดสอบ/i;
  if (simLabel.test(String(record.paymentMethod ?? record.payment_method ?? ''))) return 'test';
  if (simLabel.test(String(record.testReason ?? record.test_reason ?? ''))) return 'test';
  const idLike = String(record.id ?? record.ref ?? '');
  if (idLike.startsWith('test:') || idLike.startsWith('TEST-')) return 'test';
  return 'live';
}

export const isTestRecord = record => recordNamespace(record) === 'test';

export function filterByNamespace(records, namespace) {
  const ns = normalizeNamespace(namespace) || 'live';
  return (Array.isArray(records) ? records : []).filter(r => recordNamespace(r) === ns);
}

export function tagRecordNamespace(record, namespace) {
  const ns = normalizeNamespace(namespace) || 'live';
  return { ...(record && typeof record === 'object' ? record : {}), namespace: ns, isTest: ns === 'test' };
}

export function createNamespaceScope(namespaceOrOptions = 'live') {
  const namespace = typeof namespaceOrOptions === 'object'
    ? resolveNamespace(namespaceOrOptions)
    : (normalizeNamespace(namespaceOrOptions) || 'live');
  return {
    namespace,
    isTest: namespace === 'test',
    key: key => namespaceKey(namespace, key),
    parseKey: parseNamespacedKey,
    tag: record => tagRecordNamespace(record, namespace),
    filter: records => filterByNamespace(records, namespace),
    // กันเขียนข้าม namespace: record ที่ติดป้าย test ห้ามลง live และกลับกัน
    assertRecord(record) {
      const actual = recordNamespace(record);
      return actual === namespace
        ? { ok: true, namespace, reason: '' }
        : { ok: false, namespace, reason: `ข้อมูล namespace "${actual}" เขียนลง "${namespace}" ไม่ได้` };
    }
  };
}

// ---------------------------------------------------------------------------
// 5. Overview aggregator
// ---------------------------------------------------------------------------

const PENDING_ORDER_STATUSES = new Set([
  'pending', 'awaiting_payment', 'unpaid', 'paid', 'processing',
  'delivering', 'in_progress', 'claim_pending', 'manual_review'
]);
const PAID_ORDER_STATUSES = new Set([
  'paid', 'processing', 'delivering', 'delivered', 'completed', 'complete', 'success'
]);
const REFUNDED_ORDER_STATUSES = new Set(['refunded', 'refund', 'partially_refunded']);

const num = v => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const orderAmount = o => num(o?.paidAmount ?? o?.total ?? o?.amount ?? o?.price ?? 0);
const orderStatus = o => String(o?.status ?? '').trim().toLowerCase();
const timeMs = v => {
  const t = typeof v === 'number' ? v : Date.parse(v ?? '');
  return Number.isFinite(t) ? t : null;
};
const bangkokDateKey = ms => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date(ms));

// รวมภาพรวมแอดมินจากข้อมูลที่ผู้เรียกส่งเข้ามาเท่านั้น (ไม่ query DB เอง)
// input: { orders, products|stockItems|stock, aiQuota, costs, bot, errors, sales }
// options: { nowMs, namespace|testMode, lowStockThreshold=LOW_STOCK_THRESHOLD (ค่าเดียวร่วม คิวงานเร่งด่วน), aiQuotaWarnRatio=0.8,
//            pendingStaleMs=24h, botStaleMs=5min }
// โหมด live ไม่นับข้อมูลจำลอง โหมด test นับเฉพาะข้อมูลจำลอง
export function buildAdminOverview(input = {}, options = {}) {
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const namespace = resolveNamespace({ namespace: options.namespace, testMode: options.testMode });
  const lowStockThreshold = Math.max(0, Math.floor(num(options.lowStockThreshold ?? LOW_STOCK_THRESHOLD)));
  const aiWarnRatio = Math.min(1, Math.max(0, num(options.aiQuotaWarnRatio ?? 0.8) || 0.8));
  const pendingStaleMs = Math.max(0, num(options.pendingStaleMs ?? 86400000));
  const botStaleMs = Math.max(0, num(options.botStaleMs ?? 300000));
  const alerts = [];

  // --- ออเดอร์ / ยอดขาย ---
  const orders = filterByNamespace(Array.isArray(input.orders) ? input.orders : [], namespace);
  const todayKey = bangkokDateKey(nowMs);
  let totalRevenue = 0;
  let todayRevenue = 0;
  let paidOrderCount = 0;
  let refundedCount = 0;
  let refundedAmount = 0;
  const pendingByStatus = {};
  let pendingCount = 0;
  let oldestPendingMs = null;
  for (const order of orders) {
    const status = orderStatus(order);
    const amount = orderAmount(order);
    const createdMs = timeMs(order?.createdAt ?? order?.created_at);
    if (PAID_ORDER_STATUSES.has(status)) {
      totalRevenue += amount;
      paidOrderCount += 1;
      if (createdMs !== null && bangkokDateKey(createdMs) === todayKey) todayRevenue += amount;
    }
    if (REFUNDED_ORDER_STATUSES.has(status) || order?.refundedAt) {
      refundedCount += 1;
      refundedAmount += num(order?.refundAmount ?? amount);
    }
    if (PENDING_ORDER_STATUSES.has(status)) {
      pendingCount += 1;
      pendingByStatus[status] = (pendingByStatus[status] || 0) + 1;
      if (createdMs !== null) oldestPendingMs = oldestPendingMs === null ? createdMs : Math.min(oldestPendingMs, createdMs);
    }
  }
  // ไม่มีออเดอร์ส่งเข้ามาแต่มีตัวเลขยอดขายสำเร็จรูป ใช้ตัวเลขนั้นแทน
  const salesInput = input.sales && typeof input.sales === 'object' ? input.sales : null;
  if (!orders.length && salesInput) {
    totalRevenue = num(salesInput.totalRevenue ?? salesInput.total);
    todayRevenue = num(salesInput.todayRevenue ?? salesInput.today);
    paidOrderCount = Math.floor(num(salesInput.paidOrderCount ?? salesInput.orderCount));
  }
  const oldestPendingAgeMs = oldestPendingMs === null ? null : Math.max(0, nowMs - oldestPendingMs);
  if (oldestPendingAgeMs !== null && pendingStaleMs > 0 && oldestPendingAgeMs > pendingStaleMs) {
    alerts.push({
      level: 'warning', code: 'pending_orders_stale',
      message: `มีออเดอร์ค้างเก่าสุด ${Math.floor(oldestPendingAgeMs / 3600000)} ชม. (${pendingCount} รายการ)`
    });
  }

  // --- สต็อกใกล้หมด ---
  const stockItems = filterByNamespace(
    input.products || input.stockItems || input.stock || [], namespace
  );
  const lowStock = [];
  for (const item of Array.isArray(stockItems) ? stockItems : []) {
    if (!item || typeof item !== 'object' || item.unlimited === true) continue;
    const stock = stockQuantityOf(item);
    if (stock === null) continue;
    const threshold = Math.max(0, Math.floor(num(item.lowStockThreshold ?? item.threshold ?? lowStockThreshold)));
    if (stock <= threshold) {
      lowStock.push({
        id: String(item.id ?? item.productId ?? ''),
        title: String(item.title ?? item.name ?? '').slice(0, 120),
        stock, threshold
      });
    }
  }
  lowStock.sort((a, b) => a.stock - b.stock || a.title.localeCompare(b.title));
  if (lowStock.length) {
    alerts.push({
      level: lowStock.some(i => i.stock === 0) ? 'critical' : 'warning',
      code: 'low_stock',
      message: `สต็อกใกล้หมด/หมด ${lowStock.length} รายการ`
    });
  }

  // --- โควตา AI ---
  const quotaInput = input.aiQuota ?? input.ai ?? null;
  const providerRows = Array.isArray(quotaInput) ? quotaInput
    : Array.isArray(quotaInput?.providers) ? quotaInput.providers
      : quotaInput && typeof quotaInput === 'object' ? [quotaInput] : [];
  const providers = providerRows.map(p => {
    const row = normalizeAiQuotaRow(p, p?.guildName);
    return {
      name: String(p?.name ?? p?.provider ?? row.guildName ?? row.guildId ?? 'ai').slice(0, 60),
      guildId: row.guildId,
      guildName: row.guildName,
      planCode: row.planCode,
      planName: row.planName,
      used: row.used, limit: row.limit,
      remaining: row.limit > 0 ? row.remaining : null,
      ratio: row.ratio,
      resetAt: row.resetAt,
      cost: Math.max(0, num(p?.cost ?? p?.costThb ?? p?.spent))
    };
  });
  const aiUsed = providers.reduce((s, p) => s + p.used, 0);
  const aiLimit = providers.reduce((s, p) => s + p.limit, 0);
  const aiCost = providers.reduce((s, p) => s + p.cost, 0);
  const aiRatio = aiLimit > 0 ? aiUsed / aiLimit : null;
  const aiWarning = aiRatio !== null && aiRatio >= aiWarnRatio;
  if (aiRatio !== null && aiRatio >= 1) {
    alerts.push({ level: 'critical', code: 'ai_quota_exhausted', message: 'โควตา AI หมดแล้ว' });
  } else if (aiWarning) {
    alerts.push({ level: 'warning', code: 'ai_quota_high', message: `โควตา AI ใช้ไป ${Math.round(aiRatio * 100)}%` });
  }

  // --- ต้นทุน ---
  const costBreakdown = {};
  if (typeof input.costs === 'number') costBreakdown.other = Math.max(0, input.costs);
  else if (Array.isArray(input.costs)) {
    for (const row of input.costs) {
      const label = String(row?.label ?? row?.name ?? 'other').slice(0, 60) || 'other';
      costBreakdown[label] = (costBreakdown[label] || 0) + Math.max(0, num(row?.amount ?? row?.cost));
    }
  } else if (input.costs && typeof input.costs === 'object') {
    for (const [k, v] of Object.entries(input.costs)) costBreakdown[k] = Math.max(0, num(v));
  }
  if (costBreakdown.ai === undefined && aiCost > 0) costBreakdown.ai = aiCost;
  const totalCost = Object.values(costBreakdown).reduce((s, v) => s + v, 0);

  // --- สถานะบอท ---
  const botInput = input.bot && typeof input.bot === 'object' ? input.bot : {};
  const heartbeatMs = timeMs(botInput.lastHeartbeatAt ?? botInput.heartbeatAt);
  const heartbeatAgeMs = heartbeatMs === null ? null : Math.max(0, nowMs - heartbeatMs);
  const stale = heartbeatAgeMs !== null && botStaleMs > 0 && heartbeatAgeMs > botStaleMs;
  const reportedOnline = botInput.online === true
    || ['online', 'ready', 'running'].includes(String(botInput.status ?? '').toLowerCase());
  const botOnline = reportedOnline && !stale;
  if (input.bot && !botOnline) {
    alerts.push({
      level: 'critical', code: stale ? 'bot_stale' : 'bot_offline',
      message: stale ? 'บอทไม่ส่ง heartbeat นานผิดปกติ' : 'บอทออฟไลน์'
    });
  }

  // --- error ล่าสุด ---
  const errorRows = Array.isArray(input.errors) ? input.errors
    : Array.isArray(input.errors?.recent) ? input.errors.recent : [];
  const errorTotal = Math.max(errorRows.length, Math.floor(num(input.errors?.count ?? input.errorCount)));
  const recent24h = errorRows.filter(e => {
    const t = timeMs(e?.at ?? e?.createdAt ?? e?.time);
    return t !== null && nowMs - t < 86400000;
  }).length;
  const latestErrors = [...errorRows]
    .sort((a, b) => (timeMs(b?.at ?? b?.createdAt) || 0) - (timeMs(a?.at ?? a?.createdAt) || 0))
    .slice(0, 5)
    .map(e => ({
      at: (() => { const t = timeMs(e?.at ?? e?.createdAt ?? e?.time); return t === null ? null : new Date(t).toISOString(); })(),
      level: String(e?.level ?? 'error').slice(0, 20),
      message: String(e?.message ?? e?.error ?? '')
        .replace(/(token|secret|password|passcode|api[_-]?key)\s*[:=]\s*\S+/gi, '$1=[redacted]')
        .slice(0, 200)
    }));
  if (recent24h > 0) {
    alerts.push({ level: 'warning', code: 'recent_errors', message: `มี error ใน 24 ชม.ล่าสุด ${recent24h} รายการ` });
  }

  const salesChart = buildSalesChart(orders, { nowMs, days: options.chartDays ?? 7 });
  // กราฟต้องรวมยอดวันนี้จากชุดข้อมูลเดียวกันเสมอ (แท่งสุดท้าย = todayRevenue)
  if (orders.length) {
    todayRevenue = salesChart.today.revenue;
  } else if (salesChart.series.length) {
    salesChart.series[salesChart.series.length - 1].revenue = todayRevenue;
    salesChart.today.revenue = todayRevenue;
  }

  return {
    generatedAt: new Date(nowMs).toISOString(),
    namespace,
    lowStockThreshold,
    sales: {
      totalRevenue, todayRevenue,
      today: salesChart.today,
      dailySeries: salesChart.series,
      chart: salesChart.series,
      orderCount: orders.length || Math.floor(num(salesInput?.orderCount)),
      paidOrderCount,
      averageOrderValue: paidOrderCount > 0 ? totalRevenue / paidOrderCount : 0,
      refundedCount, refundedAmount
    },
    pendingOrders: { count: pendingCount, byStatus: pendingByStatus, oldestAgeMs: oldestPendingAgeMs },
    lowStock,
    aiQuota: {
      used: aiUsed, limit: aiLimit,
      remaining: aiLimit > 0 ? Math.max(0, aiLimit - aiUsed) : null,
      ratio: aiRatio, warning: aiWarning, cost: aiCost, providers,
      guilds: providers.filter(p => p.guildId).map(p => ({
        guildId: p.guildId, guildName: p.guildName, planCode: p.planCode, planName: p.planName,
        used: p.used, remaining: p.remaining, limit: p.limit, ratio: p.ratio, resetAt: p.resetAt
      }))
    },
    costs: { total: totalCost, breakdown: costBreakdown },
    bot: {
      online: botOnline,
      status: stale ? 'stale' : botOnline ? 'online' : input.bot ? 'offline' : 'unknown',
      uptimeMs: Math.max(0, num(botInput.uptimeMs)),
      guildCount: Math.floor(num(botInput.guildCount ?? botInput.guilds)),
      pingMs: botInput.pingMs === undefined ? null : num(botInput.pingMs),
      heartbeatAgeMs
    },
    errors: { total: errorTotal, recent24h, latest: latestErrors },
    alerts
  };
}

// ---------------------------------------------------------------------------
// 6. Soft delete / undo
// ---------------------------------------------------------------------------

export const DEFAULT_UNDO_WINDOW_MS = 30 * 86400000;

export const isSoftDeleted = record => Boolean(
  record && typeof record === 'object' && (record.deletedAt || record._deleted === true)
);

// ลบแบบ soft: ไม่แตะ record เดิม คืนสำเนาที่ติดป้ายลบ + เวลาสุดท้ายที่ undo ได้
export function softDeleteRecord(record, {
  actorId = '', reason = '', nowMs = Date.now(), undoWindowMs = DEFAULT_UNDO_WINDOW_MS
} = {}) {
  if (!record || typeof record !== 'object') {
    return { ok: false, code: 'invalid_record', reason: 'ไม่มีข้อมูลให้ลบ', record: record ?? null };
  }
  if (isSoftDeleted(record)) {
    return { ok: false, code: 'already_deleted', reason: 'รายการนี้ถูกลบไปแล้ว', record: { ...record } };
  }
  const window = Math.max(0, num(undoWindowMs));
  return {
    ok: true,
    code: 'ok',
    record: {
      ...record,
      _deleted: true,
      deletedAt: new Date(nowMs).toISOString(),
      deletedBy: String(actorId ?? ''),
      deleteReason: String(reason ?? '').slice(0, 300),
      deleteUndoUntil: new Date(nowMs + window).toISOString()
    }
  };
}

// กู้คืนรายการที่ soft-delete ไว้ เกินหน้าต่าง undo ต้อง force (เช่น owner สั่ง)
export function restoreSoftDeleted(record, { actorId = '', nowMs = Date.now(), force = false } = {}) {
  if (!record || typeof record !== 'object' || !isSoftDeleted(record)) {
    return { ok: false, code: 'not_deleted', reason: 'รายการนี้ไม่ได้อยู่ในสถานะถูกลบ', record: record ?? null };
  }
  const undoUntilMs = timeMs(record.deleteUndoUntil);
  if (!force && undoUntilMs !== null && nowMs > undoUntilMs) {
    return { ok: false, code: 'undo_expired', reason: 'เกินเวลาที่กู้คืนได้แล้ว', record: { ...record } };
  }
  const restored = { ...record };
  delete restored._deleted;
  delete restored.deletedAt;
  delete restored.deletedBy;
  delete restored.deleteReason;
  delete restored.deleteUndoUntil;
  restored.restoredAt = new Date(nowMs).toISOString();
  restored.restoredBy = String(actorId ?? '');
  return { ok: true, code: 'ok', record: restored };
}

export const undoSoftDelete = restoreSoftDeleted;
export const activeRecords = records => (Array.isArray(records) ? records : []).filter(r => !isSoftDeleted(r));
export const softDeletedRecords = records => (Array.isArray(records) ? records : []).filter(r => isSoftDeleted(r));

// รายการที่พ้นหน้าต่าง undo แล้ว ลบถาวรได้ (ผู้เรียกเป็นคนลบจริง)
export function purgeCandidates(records, { nowMs = Date.now() } = {}) {
  return softDeletedRecords(records).filter(r => {
    const until = timeMs(r.deleteUndoUntil);
    return until !== null && nowMs > until;
  });
}

// ---------------------------------------------------------------------------
// 8. CSV export ปลอดภัยจาก formula injection
// ---------------------------------------------------------------------------

const FORMULA_START_RE = /^[=+\-@|%]/;
const PLAIN_NUMBER_RE = /^[+-]?\d+(\.\d+)?$/;

// เซลล์ CSV ปลอดภัย: ค่าที่ขึ้นต้น (หลังช่องว่าง/แท็บ/ตัวควบคุม) ด้วย = + - @ | %
// จะถูกเติม ' นำหน้า Excel/Sheets จึงไม่ตีความเป็นสูตร (ตัวเลขล้วนติดลบยังเป็นตัวเลข)
// คอลัมน์ secret ถูกตัดเป็น [redacted] เบอร์บัญชี/เบอร์รับเงิน mask เหลือ 4 หลักท้าย
export function safeCsvCell(value, { columnKey = '', redactSecrets = true } = {}) {
  if (redactSecrets && SECRET_KEY_RE.test(String(columnKey))) return '"[redacted]"';
  if (redactSecrets && ACCOUNT_KEY_RE.test(String(columnKey))
    && (typeof value === 'string' || typeof value === 'number') && String(value).trim()) {
    return `"${maskAccount(value)}"`;
  }
  let s;
  if (value === null || value === undefined) s = '';
  else if (value instanceof Date) s = value.toISOString();
  else if (typeof value === 'number') s = Number.isFinite(value) ? String(value) : '';
  else if (typeof value === 'boolean') s = value ? 'true' : 'false';
  else if (typeof value === 'object') s = JSON.stringify(value);
  else s = String(value);
  const stripped = s.replace(/^[\s\u0000-\u001f\ufeff]+/, '');
  if (FORMULA_START_RE.test(stripped) && !PLAIN_NUMBER_RE.test(stripped.trim())) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

// rows: array ของ object (หรือ array ของ array ถ้าส่ง columns เป็นชื่อหัวคอลัมน์)
// columns: [{ key, label }] หรือ ['key', ...] ไม่ส่ง = ใช้คีย์ของแถวแรก
// bom: ใส่ UTF-8 BOM ให้ Excel เปิดภาษาไทยถูก (ค่าเริ่มต้นเปิด)
export function toSafeCsv(rows = [], { columns, bom = true, redactSecrets = true } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  let cols;
  if (Array.isArray(columns) && columns.length) {
    cols = columns.map(c => (typeof c === 'string'
      ? { key: c, label: c }
      : { key: String(c.key ?? ''), label: String(c.label ?? c.header ?? c.key ?? '') }));
  } else if (list.length && list[0] && typeof list[0] === 'object' && !Array.isArray(list[0])) {
    cols = Object.keys(list[0]).map(k => ({ key: k, label: k }));
  } else {
    cols = [];
  }
  const lines = [];
  if (cols.length) lines.push(cols.map(c => safeCsvCell(c.label)).join(','));
  for (const row of list) {
    if (Array.isArray(row)) {
      lines.push(row.map((v, i) => safeCsvCell(v, { columnKey: cols[i]?.key || '', redactSecrets })).join(','));
    } else if (row && typeof row === 'object') {
      lines.push(cols.map(c => safeCsvCell(row[c.key], { columnKey: c.key, redactSecrets })).join(','));
    }
  }
  return `${bom ? '\ufeff' : ''}${lines.join('\r\n')}${lines.length ? '\r\n' : ''}`;
}

export const buildSafeCsv = toSafeCsv;

// ---------------------------------------------------------------------------
// 9. เช็กออเดอร์รหัสสั้นต้องมี รหัสลับใบเสร็จ + การจำกัดจำนวนครั้ง
// ---------------------------------------------------------------------------

// รหัสออเดอร์ปัจจุบัน MV-XXXXXX (9 ตัว) เดาสุ่มได้ง่าย จึงถือเป็น "รหัสสั้น"
// และต้องใช้ รหัสลับใบเสร็จ ประกอบเสมอ (ยกเว้นเจ้าของออเดอร์ที่ล็อกอิน Discord ตรงกัน)
export const SHORT_ORDER_CODE_MAX_LENGTH = 12;

export const normalizeOrderCode = code => String(code ?? '').trim().toUpperCase().replace(/\s+/g, '');
export const isShortOrderCode = (code, { maxLength = SHORT_ORDER_CODE_MAX_LENGTH } = {}) =>
  normalizeOrderCode(code).length <= maxLength;

// เทียบ secret แบบ constant-time ผ่าน hash (ไม่รั่วความยาว/ตำแหน่งที่ต่าง)
export function timingSafeSecretEqual(a, b) {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  if (!sa || !sb) return false;
  const ha = crypto.createHash('sha256').update(sa).digest();
  const hb = crypto.createHash('sha256').update(sb).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// ตัดสินการเช็กออเดอร์ (pure ไม่ query DB): ผู้เรียกส่ง order ที่ค้นมา (หรือ null ถ้าไม่พบ)
// หรือ expectedReceiptSecret มาให้ ลำดับเช็ก: rate limit -> รูปแบบรหัส -> ต้องมี secret
// -> ไม่พบออเดอร์ -> secret ไม่ตรง -> ผ่าน (ไม่เปิดเผยว่าออเดอร์มีอยู่จริงก่อนมี secret)
export function decideOrderLookup({
  code, ref, orderRef, receiptSecret = '', order, expectedReceiptSecret,
  actorDiscordId = '', ownerDiscordId = '', rateLimit = null
} = {}) {
  const normalizedCode = normalizeOrderCode(code ?? ref ?? orderRef);
  const short = isShortOrderCode(normalizedCode);
  const base = { isShortCode: short, requiresSecret: true, retryAfterMs: 0 };

  if (rateLimit && rateLimit.allowed === false) {
    return {
      ...base, ok: false, allowed: false, code: 'rate_limited', httpStatus: 429,
      retryAfterMs: Math.max(0, num(rateLimit.retryAfterMs)),
      reason: 'เช็กออเดอร์ถี่ไป รอสักครู่แล้วลองใหม่'
    };
  }
  if (!/^[A-Z0-9][A-Z0-9-]{2,63}$/.test(normalizedCode)) {
    return {
      ...base, ok: false, allowed: false, code: 'invalid_code', httpStatus: 400,
      reason: 'รูปแบบรหัสออเดอร์ไม่ถูกต้อง'
    };
  }
  const orderOwnerId = String(ownerDiscordId || order?.discordUserId || order?.discord_user_id || '');
  const isOwner = Boolean(actorDiscordId) && DISCORD_ID_RE.test(String(actorDiscordId))
    && String(actorDiscordId) === orderOwnerId;
  const secret = String(receiptSecret ?? '').trim();
  if (!secret && !isOwner) {
    return {
      ...base, ok: false, allowed: false, code: 'secret_required', httpStatus: 401,
      reason: 'รหัสออเดอร์สั้นต้องใช้รหัสลับใบเสร็จ (รหัสลับใบเสร็จ) ประกอบการเช็ก'
    };
  }
  const expected = expectedReceiptSecret ?? order?.receiptSecret ?? order?.receipt_secret;
  if (order === null || (expected === undefined && order === undefined)) {
    return {
      ...base, ok: false, allowed: false, code: 'not_found', httpStatus: 404,
      reason: 'ไม่พบออเดอร์นี้ หรือรหัสลับใบเสร็จไม่ถูกต้อง'
    };
  }
  if (secret && expected !== undefined && !timingSafeSecretEqual(secret, expected)) {
    return {
      ...base, ok: false, allowed: false, code: 'secret_mismatch', httpStatus: 401,
      reason: 'ไม่พบออเดอร์นี้ หรือรหัสลับใบเสร็จไม่ถูกต้อง'
    };
  }
  // ต้องมี รหัสลับใบเสร็จ ประกอบเสมอไม่ว่ารหัสออเดอร์จะสั้นหรือยาว
  // (ยกเว้นเจ้าของออเดอร์ที่ล็อกอิน Discord ตรงกัน)
  if (!isOwner && expected !== undefined && !timingSafeSecretEqual(secret, expected)) {
    return {
      ...base, ok: false, allowed: false, code: 'secret_mismatch', httpStatus: 401,
      reason: 'ไม่พบออเดอร์นี้ หรือรหัสลับใบเสร็จไม่ถูกต้อง'
    };
  }
  return { ...base, ok: true, allowed: true, code: 'ok', httpStatus: 200, reason: '' };
}

// ตัวห่อ rate limit สำหรับการเช็กออเดอร์: เดารหัสผิด/ไม่พบออเดอร์นับเป็น failure
// (กันไล่เดารหัสสั้น) สำเร็จแล้วล้างตัวนับ แจ้งเตือนเมื่อเกินเกณฑ์ผ่าน onAlert
export function createOrderLookupGuard({
  maxFailures = 8, windowMs = 10 * 60 * 1000, lockoutMs = 15 * 60 * 1000,
  alertThreshold = 5, onAlert = null, now = Date.now
} = {}) {
  const guard = createUnlockGuard({ maxFailures, windowMs, lockoutMs, alertThreshold, onAlert, now });
  return {
    check(key, options = {}) { return guard.check(key, options); },
    attempt(key, lookupInput = {}, { nowMs = now(), actorId = '', ip = '' } = {}) {
      const rateLimit = guard.check(key, { nowMs });
      const decision = decideOrderLookup({ ...lookupInput, rateLimit });
      if (decision.ok) {
        guard.recordSuccess(key, { nowMs });
        return { ...decision, rateLimit: guard.check(key, { nowMs }) };
      }
      if (decision.code === 'secret_mismatch' || decision.code === 'not_found') {
        const after = guard.recordFailure(key, { nowMs, actorId, ip });
        return {
          ...decision,
          rateLimit: after,
          ...(after.locked ? { code: 'rate_limited', httpStatus: 429, retryAfterMs: after.retryAfterMs } : {})
        };
      }
      return { ...decision, rateLimit };
    },
    reset(key) { guard.reset(key); }
  };
}

// ---------------------------------------------------------------------------
// ตัวรวม: createAdminGuard(config) สำหรับ ตัวประสานงานหลัก ต่อสายครั้งเดียว
// config: { ownerIds, staffIds, supportIds, env, namespace, testMode,
//           stepUpTtlMs, unlock: {...}, orderLookup: {...}, onAlert, now }
// ---------------------------------------------------------------------------

export function createAdminGuard(config = {}) {
  const now = typeof config.now === 'function' ? config.now : Date.now;
  const roleLists = resolveAdminRoleLists(config);
  const scope = createNamespaceScope({ namespace: config.namespace, testMode: config.testMode, env: config.env });
  const stepUp = createStepUpManager({ ttlMs: config.stepUpTtlMs, now });
  const unlock = createUnlockGuard({ ...(config.unlock || {}), onAlert: config.onAlert, now });
  const orderLookup = createOrderLookupGuard({ ...(config.orderLookup || {}), onAlert: config.onAlert, now });

  const guard = {
    roleLists,
    namespace: scope.namespace,
    scope,
    stepUp,
    unlock,
    orderLookup,

    roleFor: discordId => roleForDiscordId(discordId, roleLists),

    // authorize พร้อม step-up ในตัว: ถ้า action ต้อง step-up ให้ส่ง
    // stepUpChallengeId + typedText (+ targetId) มาด้วย จะ verify+consume ให้
    // ถ้ายังไม่มี challenge จะคืน code 'step_up_required' ให้ผู้เรียก issueStepUp ต่อ
    authorize({ discordId, role, action, targetId, stepUpChallengeId, typedText, text, nowMs = now() } = {}) {
      const preCheck = authorizeAdminAction({
        discordId, role, action, config: roleLists, stepUpVerified: true
      });
      if (!preCheck.ok) return preCheck;
      if (!preCheck.requiresStepUp) return preCheck;
      if (!stepUpChallengeId) {
        return authorizeAdminAction({ discordId, role, action, config: roleLists, stepUpVerified: false });
      }
      const verified = stepUp.verify(stepUpChallengeId, {
        actorId: discordId, action, targetId, typedText, text, nowMs
      });
      if (!verified.ok) {
        return {
          ok: false, code: verified.code, action: preCheck.action, role: preCheck.role,
          requiredRole: preCheck.requiredRole, requiresStepUp: true, reason: verified.reason
        };
      }
      return preCheck;
    },

    issueStepUp: ({ actorId, action, targetId = '', nowMs = now() } = {}) =>
      stepUp.issue({ actorId, action, targetId, nowMs }),
    verifyStepUp: (challengeId, options = {}) => stepUp.verify(challengeId, options),

    checkUnlock: (key, options) => unlock.check(key, options),
    recordUnlockFailure: (key, options) => unlock.recordFailure(key, options),
    recordUnlockSuccess: (key, options) => unlock.recordSuccess(key, options),

    audit: (entry = {}) => buildAuditEntry({ namespace: scope.namespace, ...entry }),

    overview: (input = {}, options = {}) =>
      buildAdminOverview(input, { namespace: scope.namespace, ...options }),

    softDelete: (record, options) => softDeleteRecord(record, options),
    restore: (record, options) => restoreSoftDeleted(record, options),
    activeRecords,
    toCsv: (rows, options) => toSafeCsv(rows, options),
    decideOrderLookup: input => decideOrderLookup(input),
    attemptOrderLookup: (key, input, options) => orderLookup.attempt(key, input, options)
  };
  return guard;
}
