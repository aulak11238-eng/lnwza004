import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getDiscordSession, SESSION_COOKIE_NAME } from './discordOAuth.js';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

const ALL_OWNER_PERMISSIONS = ['coupons', 'stock', 'orders', 'refunds', 'claims', 'tickets', 'staff', 'audit'];

export function createAuthManager(dataDir, getAdminDiscordIds = () => [], getStaffRecord = () => null) {
  fs.mkdirSync(dataDir, { recursive: true });
  const adminAuthPath = path.join(dataDir, '.admin.json');
  const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
  const activeTokens = new Map();

  function getEnvPasscode() {
    return (process.env.ADMIN_PASSCODE || '').trim();
  }

  function getAllowedDiscordAdminIds() {
    const envIds = String(process.env.ADMIN_DISCORD_IDS || '')
      .split(/[\s,]+/)
      .map(s => s.trim())
      .filter(s => /^\d{15,22}$/.test(s));
    const storeIds = typeof getAdminDiscordIds === 'function' ? getAdminDiscordIds() : [];
    return new Set([...envIds, ...(Array.isArray(storeIds) ? storeIds.map(String) : [])]);
  }

  function getSessionDiscordUser(req) {
    const sid = req.cookies?.[SESSION_COOKIE_NAME];
    const session = getDiscordSession(sid);
    return session?.user?.id ? session.user : null;
  }

  function resolveDiscordPrivilege(discordUser) {
    if (!discordUser?.id) return null;
    const uid = String(discordUser.id);
    const allowed = getAllowedDiscordAdminIds();
    const tag = discordUser.global_name || discordUser.username || uid;
    if (allowed.has(uid)) {
      return {
        authenticated: true,
        isOwner: true,
        role: 'owner',
        permissions: [...ALL_OWNER_PERMISSIONS],
        actorId: uid,
        actorTag: tag,
        user: discordUser
      };
    }
    const staff = typeof getStaffRecord === 'function' ? getStaffRecord(uid) : null;
    if (staff) {
      return {
        authenticated: true,
        isOwner: false,
        role: staff.role || 'support',
        permissions: Array.isArray(staff.permissions) ? staff.permissions : [],
        actorId: uid,
        actorTag: staff.displayName || tag,
        user: discordUser
      };
    }
    return null;
  }

  function isDiscordAdminSession(req) {
    const user = getSessionDiscordUser(req);
    const priv = resolveDiscordPrivilege(user);
    return priv ? user : null;
  }

  function readClaimedAdmin() {
    try {
      if (!fs.existsSync(adminAuthPath)) return null;
      const raw = JSON.parse(fs.readFileSync(adminAuthPath, 'utf8'));
      if (raw && typeof raw.salt === 'string' && typeof raw.hash === 'string') return raw;
    } catch {}
    return null;
  }

  function verifyPasscode(candidate) {
    const input = String(candidate || '');
    const envPass = getEnvPasscode();
    if (envPass) {
      const a = crypto.createHash('sha256').update(input).digest();
      const b = crypto.createHash('sha256').update(envPass).digest();
      return crypto.timingSafeEqual(a, b);
    }
    const claimed = readClaimedAdmin();
    if (!claimed) return false;
    const derived = crypto.scryptSync(input, claimed.salt, 64);
    const stored = Buffer.from(claimed.hash, 'hex');
    return stored.length === derived.length && crypto.timingSafeEqual(derived, stored);
  }

  function issueToken(meta = {}) {
    const token = crypto.createHmac('sha256', sessionSecret).update(crypto.randomBytes(32)).digest('hex');
    activeTokens.set(token, { expiresAt: Date.now() + TOKEN_TTL_MS, ...meta });
    return token;
  }

  function extractBearer(req) {
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ')) return '';
    return h.slice(7).trim();
  }

  function getValidTokenRecord(token) {
    if (!token) return null;
    const rec = activeTokens.get(token);
    if (!rec) return null;
    if (Date.now() > rec.expiresAt) {
      activeTokens.delete(token);
      return null;
    }
    return rec;
  }

  function isTokenValid(token) {
    return Boolean(getValidTokenRecord(token));
  }

  function guestActor() {
    return {
      authenticated: false,
      isOwner: false,
      role: 'guest',
      permissions: [],
      actorId: '',
      actorTag: ''
    };
  }

  function getActorInfo(req) {
    const tok = getValidTokenRecord(extractBearer(req));
    if (tok) {
      if (tok.via === 'discord') {
        // Token ที่ออกผ่าน Discord ต้องตรวจสิทธิ์ปัจจุบันทุกครั้ง:
        // ถ้าถูกถอดจากรายชื่อแอดมิน/ทีมงานแล้ว (resolve คืน null)
        // ต้องถือว่าไม่ได้เข้าสู่ระบบ (401) ห้ามตกไปเป็น Owner เด็ดขาด
        if (!tok.discordId) return guestActor();
        const priv = resolveDiscordPrivilege({ id: tok.discordId, username: tok.discordTag || tok.discordId });
        return priv || guestActor();
      }
      // Token จาก passcode / first-run claim เท่านั้นที่เป็น Owner โดยตรง
      return {
        authenticated: true,
        isOwner: true,
        role: 'owner',
        permissions: [...ALL_OWNER_PERMISSIONS],
        actorId: tok.discordId || 'owner',
        actorTag: tok.actorTag || 'Admin'
      };
    }

    const sessionPriv = resolveDiscordPrivilege(getSessionDiscordUser(req));
    if (sessionPriv) {
      return sessionPriv;
    }

    return guestActor();
  }

  function requireAdmin(req, res, next) {
    const actor = getActorInfo(req);
    if (actor.authenticated && actor.isOwner) {
      req.adminActor = actor;
      return next();
    }
    if (actor.authenticated && !actor.isOwner) {
      return res.status(403).json({ ok: false, error: 'ส่วนนี้สงวนสิทธิ์เฉพาะเจ้าของร้าน (Owner) เท่านั้น' });
    }
    return res.status(401).json({ ok: false, error: 'กรุณาปลดล็อกสิทธิ์ผู้ดูแลระบบก่อน' });
  }

  function requirePermission(perm) {
    return (req, res, next) => {
      const actor = getActorInfo(req);
      if (!actor.authenticated) {
        return res.status(401).json({ ok: false, error: 'กรุณาปลดล็อกสิทธิ์ผู้ดูแลระบบก่อน' });
      }
      if (!actor.isOwner && !actor.permissions.includes(perm)) {
        return res.status(403).json({ ok: false, error: 'บัญชีทีมงานของคุณไม่มีสิทธิ์ใช้งานส่วนนี้' });
      }
      req.adminActor = actor;
      return next();
    };
  }

  function getStatus(req) {
    const envConfigured = Boolean(getEnvPasscode());
    const claimed = Boolean(readClaimedAdmin());
    const actor = getActorInfo(req);
    const sessionUser = getSessionDiscordUser(req);
    const sessionPriv = resolveDiscordPrivilege(sessionUser);
    return {
      ok: true,
      authenticated: actor.authenticated,
      isOwner: actor.isOwner,
      role: actor.role,
      permissions: actor.permissions,
      discordAdmin: Boolean(sessionPriv),
      discordAdminTag: sessionPriv ? sessionPriv.actorTag : '',
      envPasscodeConfigured: envConfigured,
      needsFirstRunClaim: !envConfigured && !claimed
    };
  }

  function claimFirstRun(passcode) {
    if (getEnvPasscode()) {
      return { status: 409, error: 'ระบบใช้รหัสผ่านจาก ADMIN_PASSCODE ใน Environment แล้ว' };
    }
    if (readClaimedAdmin()) {
      return { status: 409, error: 'ตั้งรหัสแอดมินครั้งแรกไปแล้ว กรุณาเข้าสู่ระบบด้วยรหัสเดิม' };
    }
    const clean = String(passcode || '').trim();
    if (clean.length < 6) {
      return { status: 400, error: 'กรุณาตั้งรหัสผ่านแอดมินอย่างน้อย 6 ตัวอักษร' };
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(clean, salt, 64).toString('hex');
    fs.writeFileSync(adminAuthPath, JSON.stringify({ salt, hash, createdAt: new Date().toISOString() }, null, 2), { flag: 'wx' });
    return { status: 200, token: issueToken({ via: 'claim' }) };
  }

  function login(passcode) {
    const clean = String(passcode || '').trim();
    if (!clean || !verifyPasscode(clean)) {
      return { status: 401, error: 'รหัสผ่านแอดมินไม่ถูกต้อง' };
    }
    return { status: 200, token: issueToken({ via: 'passcode' }) };
  }

  function unlockViaDiscord(req) {
    const user = getSessionDiscordUser(req);
    const priv = resolveDiscordPrivilege(user);
    if (!priv) {
      return { status: 403, error: 'บัญชี Discord นี้ยังไม่มีสิทธิ์ผู้ดูแลระบบหรือทีมงาน' };
    }
    return {
      status: 200,
      token: issueToken({ via: 'discord', discordId: String(user.id), discordTag: priv.actorTag }),
      discordUser: user,
      isOwner: priv.isOwner,
      role: priv.role,
      permissions: priv.permissions
    };
  }

  function logout(req) {
    const token = extractBearer(req);
    if (token) activeTokens.delete(token);
  }

  return {
    requireAdmin,
    requirePermission,
    getActorInfo,
    getStatus,
    claimFirstRun,
    login,
    unlockViaDiscord,
    isDiscordAdminSession,
    getAllowedDiscordAdminIds,
    logout
  };
}
