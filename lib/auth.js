import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

export function createAuthManager(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const adminAuthPath = path.join(dataDir, '.admin.json');
  const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
  const activeTokens = new Map();

  function getEnvPasscode() {
    return (process.env.ADMIN_PASSCODE || '').trim();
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

  function issueToken() {
    const token = crypto.createHmac('sha256', sessionSecret).update(crypto.randomBytes(32)).digest('hex');
    activeTokens.set(token, { expiresAt: Date.now() + TOKEN_TTL_MS });
    return token;
  }

  function extractBearer(req) {
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ')) return '';
    return h.slice(7).trim();
  }

  function isTokenValid(token) {
    if (!token) return false;
    const rec = activeTokens.get(token);
    if (!rec) return false;
    if (Date.now() > rec.expiresAt) {
      activeTokens.delete(token);
      return false;
    }
    return true;
  }

  function requireAdmin(req, res, next) {
    if (!isTokenValid(extractBearer(req))) {
      return res.status(401).json({ ok: false, error: 'กรุณาปลดล็อกสิทธิ์ผู้ดูแลระบบก่อน' });
    }
    next();
  }

  function getStatus(req) {
    const envConfigured = Boolean(getEnvPasscode());
    const claimed = Boolean(readClaimedAdmin());
    return {
      ok: true,
      authenticated: isTokenValid(extractBearer(req)),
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
    return { status: 200, token: issueToken() };
  }

  function login(passcode) {
    const clean = String(passcode || '').trim();
    if (!clean || !verifyPasscode(clean)) {
      return { status: 401, error: 'รหัสผ่านแอดมินไม่ถูกต้อง' };
    }
    return { status: 200, token: issueToken() };
  }

  function logout(req) {
    const token = extractBearer(req);
    if (token) activeTokens.delete(token);
  }

  return { requireAdmin, getStatus, claimFirstRun, login, logout };
}
