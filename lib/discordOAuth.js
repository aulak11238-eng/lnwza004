import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 5000;
const OAUTH_PROBE_TTL_MS = 60 * 1000;

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';
export const DISCORD_API_BASE = 'https://discord.com/api/v10';
export const DISCORD_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
export const DISCORD_TOKEN_URL = 'https://discord.com/api/v10/oauth2/token';

const globalStore = globalThis;
const pendingStates = (globalStore.__meovvOAuthPendingStates ??= new Map());
const sessions = (globalStore.__meovvOAuthSessions ??= new Map());

let cachedOAuthProbe = null;
let cachedOAuthProbeKey = '';
let cachedOAuthProbeAt = 0;

export function cleanSecretValue(value) {
  let s = String(value ?? '').trim();
  if (
    s.length >= 2 &&
    ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))
  ) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

export function getCleanDiscordSecret() {
  return cleanSecretValue(process.env['DISCORD_CLIENT_SECRET']);
}

export function invalidateOAuthProbeCache() {
  cachedOAuthProbe = null;
  cachedOAuthProbeKey = '';
  cachedOAuthProbeAt = 0;
}

export function sanitizeReturnToPath(rawPath) {
  const s = String(rawPath || '').trim();
  if (s === '/store' || s === '/invite' || s === '/studio' || s === '/bot' || s === '/') return s;
  return '/';
}

export function getAppUrl() {
  const raw = cleanSecretValue(process.env['APP_URL']) || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin() {
  return new URL(getAppUrl()).origin;
}

export function getSiblingOrigin(originStr) {
  try {
    const u = new URL(originStr);
    const portSuffix = u.port ? `:${u.port}` : '';
    if (u.hostname.startsWith('ais-dev-')) {
      return `${u.protocol}//${u.hostname.replace(/^ais-dev-/, 'ais-pre-')}${portSuffix}`;
    }
    if (u.hostname.startsWith('ais-pre-')) {
      return `${u.protocol}//${u.hostname.replace(/^ais-pre-/, 'ais-dev-')}${portSuffix}`;
    }
  } catch {}
  return '';
}

export function getAllowedOrigins() {
  const origins = new Set();
  try {
    const primary = getExpectedOrigin();
    origins.add(primary);
    const sibling = getSiblingOrigin(primary);
    if (sibling) origins.add(sibling);
  } catch {}
  return origins;
}

const LOCAL_DEV_ORIGINS = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000'
]);

export function isAllowedRequestOrigin(originHeader) {
  if (!originHeader) return false;
  const trimmed = String(originHeader).trim();
  return getAllowedOrigins().has(trimmed) || LOCAL_DEV_ORIGINS.has(trimmed);
}

export function resolveAppUrlForHost(hostHeader) {
  const rawHost = String(hostHeader || '').split(',')[0].trim().toLowerCase();
  if (rawHost) {
    for (const origin of getAllowedOrigins()) {
      try {
        if (new URL(origin).host.toLowerCase() === rawHost) {
          return origin;
        }
      } catch {}
    }
  }
  return getAppUrl();
}

export function resolveAppUrlForRequest(req) {
  const hostHeader = req?.get?.('x-forwarded-host') || req?.get?.('host') || req?.headers?.['x-forwarded-host'] || req?.headers?.host || '';
  return resolveAppUrlForHost(hostHeader);
}

export function getRedirectUri(callbackPath = '/auth/callback', baseUrlOverride = '') {
  const base = String(baseUrlOverride || '').trim().replace(/\/+$/, '') || getAppUrl();
  return `${base}${callbackPath}`;
}

export function buildDirectBotInviteUrl(clientId, guildId = '') {
  const cleanClientId = cleanSecretValue(clientId);
  if (!/^\d{15,22}$/.test(cleanClientId)) return null;
  const params = new URLSearchParams({
    client_id: cleanClientId,
    permissions: '8',
    scope: 'bot applications.commands'
  });
  const cleanGuildId = cleanSecretValue(guildId);
  if (/^\d{15,22}$/.test(cleanGuildId)) {
    params.set('guild_id', cleanGuildId);
  }
  return `${DISCORD_AUTHORIZE_URL}?${params.toString()}`;
}

export function getOAuthConfigStatus(baseUrlOverride = '') {
  const clientId = cleanSecretValue(process.env['DISCORD_CLIENT_ID']);
  const clientSecret = getCleanDiscordSecret();
  const backupGuildId = cleanSecretValue(process.env['DISCORD_BACKUP_GUILD_ID']);
  const baseUrl = String(baseUrlOverride || '').trim().replace(/\/+$/, '') || getAppUrl();
  const siblingOrigin = getSiblingOrigin(baseUrl);
  const hasClientId = /^\d{15,22}$/.test(clientId);
  return {
    clientId,
    hasClientId,
    hasClientSecret: Boolean(clientSecret),
    configured: hasClientId && Boolean(clientSecret),
    backupGuildId: /^\d{15,22}$/.test(backupGuildId) ? backupGuildId : '',
    redirectUri: getRedirectUri('/auth/callback', baseUrl),
    altRedirectUri: siblingOrigin && siblingOrigin !== baseUrl ? `${siblingOrigin}/auth/callback` : '',
    directInviteUrl: buildDirectBotInviteUrl(clientId)
  };
}

export function mapDiscordOAuthErrorToThai(rawError = '', redirectUri = '') {
  const msg = String(rawError || '').trim();
  const lower = msg.toLowerCase();
  if (lower.includes('invalid_client')) {
    return (
      'invalid_client: DISCORD_CLIENT_SECRET ไม่ตรงกับ DISCORD_CLIENT_ID หรือเปิด Public Client อยู่\n' +
      'วิธีแก้: ไปที่ Discord Developer Portal → OAuth2 → General กด Reset Secret (และปิดสวิตช์ Public Client) แล้วนำ Client Secret ใหม่มาใส่ใน AI Studio Settings → Secrets'
    );
  }
  if (lower.includes('invalid_grant') || lower.includes('redirect_uri')) {
    return (
      `invalid_grant: โค้ดหมดอายุหรือ Redirect URI ไม่ตรงกับที่บันทึกใน Discord Developer Portal` +
      (redirectUri ? `\nกรุณาตรวจสอบว่ามีลิงก์นี้ใน OAuth2 → Redirects: ${redirectUri}` : '')
    );
  }
  if (lower.includes('access_denied')) {
    return 'ยกเลิกการอนุญาตเชื่อมต่อบัญชี Discord แล้ว (access_denied)';
  }
  if (lower.includes('invalid_scope')) {
    return 'invalid_scope: กรุณาเปิดใช้สิทธิ์ OAuth2 ที่จำเป็นใน Discord Developer Portal แล้วลองใหม่';
  }
  return msg || 'เข้าสู่ระบบ Discord ไม่สำเร็จ';
}

export async function probeDiscordClientCredentials(fetchImpl = fetch) {
  const clientId = cleanSecretValue(process.env['DISCORD_CLIENT_ID']);
  const clientSecret = getCleanDiscordSecret();
  if (!/^\d{15,22}$/.test(clientId) || !clientSecret) {
    return { status: 'unconfigured' };
  }

  const keyHash = sha256Hex(`${clientId}:${clientSecret}`);
  if (cachedOAuthProbe && cachedOAuthProbeKey === keyHash && Date.now() - cachedOAuthProbeAt < OAUTH_PROBE_TTL_MS) {
    return cachedOAuthProbe;
  }

  try {
    const resp = await fetchImpl(DISCORD_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
        scope: 'identify'
      }),
      signal: AbortSignal.timeout(5000)
    });
    const data = await resp.json().catch(() => null);
    let result;
    if (resp.ok && data?.access_token) {
      result = { status: 'valid', httpStatus: resp.status };
    } else if (String(data?.error || '').toLowerCase() === 'invalid_client') {
      result = { status: 'invalid_client', httpStatus: resp.status };
    } else {
      result = { status: 'valid', httpStatus: resp.status };
    }
    cachedOAuthProbe = result;
    cachedOAuthProbeKey = keyHash;
    cachedOAuthProbeAt = Date.now();
    return result;
  } catch {
    return { status: 'unreachable' };
  }
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

export function createOAuthState(mode = 'bot', returnTo = '/') {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const cleanMode = mode === 'login' ? 'login' : 'bot';
  const cleanReturnTo = sanitizeReturnToPath(returnTo);
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    mode: cleanMode,
    returnTo: cleanReturnTo,
    expiresAt: now + STATE_TTL_MS
  });
  return { state, nonce, mode: cleanMode, returnTo: cleanReturnTo };
}

export function consumeOAuthState(incomingState, cookieNonce) {
  if (!incomingState || !cookieNonce) return { valid: false, mode: null, returnTo: '/' };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false, mode: null, returnTo: '/' };
  pendingStates.delete(incomingState);
  const returnTo = sanitizeReturnToPath(entry.returnTo);
  if (entry.expiresAt <= Date.now()) return { valid: false, mode: null, returnTo };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const valid =
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);
  return { valid, mode: valid ? entry.mode : null, returnTo };
}

export function buildDiscordAuthorizeUrl({
  clientId,
  redirectUri,
  state,
  mode = 'bot',
  guildId = ''
}) {
  const cleanMode = mode === 'login' ? 'login' : 'bot';
  const params = new URLSearchParams({
    client_id: cleanSecretValue(clientId),
    redirect_uri: String(redirectUri || getRedirectUri('/auth/callback')),
    response_type: 'code',
    state: String(state || '')
  });

  if (cleanMode === 'bot') {
    params.set('scope', 'identify guilds bot applications.commands');
    params.set('permissions', '8');
    if (/^\d{15,22}$/.test(cleanSecretValue(guildId))) {
      params.set('guild_id', cleanSecretValue(guildId));
    }
  } else {
    params.set('scope', 'identify guilds guilds.join');
  }

  return `${DISCORD_AUTHORIZE_URL}?${params.toString()}`;
}

export function buildDiscordAvatarUrl(user) {
  const id = String(user?.id || '').trim();
  const avatar = String(user?.avatar || '').trim();
  if (id && avatar) {
    const ext = avatar.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${id}/${avatar}.${ext}?size=128`;
  }
  const disc = Number(user?.discriminator || 0);
  const idx = id ? Number((BigInt(id) >> 22n) % 6n) : disc % 5;
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

export function buildGuildIconUrl(guild) {
  const id = String(guild?.id || '').trim();
  const icon = String(guild?.icon || '').trim();
  if (!id || !icon) return '';
  const ext = icon.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/icons/${id}/${icon}.${ext}?size=128`;
}

export function filterManagedGuilds(guilds, botGuildIds = [], clientId = '') {
  const botSet = new Set((Array.isArray(botGuildIds) ? botGuildIds : []).map(String));
  const cleanClientId = /^\d{15,22}$/.test(String(clientId || '').trim()) ? String(clientId).trim() : '';

  return (Array.isArray(guilds) ? guilds : [])
    .filter(g => {
      if (!g || !/^\d{15,22}$/.test(String(g.id || ''))) return false;
      if (g.owner) return true;
      try {
        const perms = BigInt(g.permissions ?? 0);
        return (perms & 0x8n) !== 0n || (perms & 0x20n) !== 0n;
      } catch {
        return false;
      }
    })
    .map(g => {
      const id = String(g.id);
      let isAdmin = Boolean(g.owner);
      try {
        isAdmin = isAdmin || (BigInt(g.permissions ?? 0) & 0x8n) !== 0n;
      } catch {}
      return {
        id,
        name: String(g.name || 'Discord Server').slice(0, 100),
        iconUrl: buildGuildIconUrl(g),
        owner: Boolean(g.owner),
        isAdmin,
        botPresent: botSet.has(id),
        directInviteUrl: cleanClientId
          ? `${DISCORD_AUTHORIZE_URL}?client_id=${cleanClientId}&permissions=8&scope=bot%20applications.commands&guild_id=${id}`
          : null
      };
    })
    .sort((a, b) => Number(b.botPresent) - Number(a.botPresent) || Number(b.owner) - Number(a.owner));
}

let sessionDb = null;

export function attachSessionDb(db) {
  sessionDb = db || null;
  if (!sessionDb) return;
  try {
    sessionDb.prepare('DELETE FROM discord_sessions WHERE expires_at <= ?').run(Date.now());
  } catch {}
}

export function saveDiscordSession(sessionId, data) {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  const record = {
    ...data,
    expiresAt: now + SESSION_TTL_MS
  };
  sessions.set(sessionId, record);
  if (sessionDb) {
    try {
      sessionDb.prepare(
        'INSERT OR REPLACE INTO discord_sessions (sid, payload_json, expires_at) VALUES (?, ?, ?)'
      ).run(sessionId, JSON.stringify(record), record.expiresAt);
    } catch {}
  }
}

export function getDiscordSession(sessionId) {
  if (!sessionId) return null;
  let entry = sessions.get(sessionId);
  if (!entry && sessionDb) {
    try {
      const row = sessionDb.prepare(
        'SELECT payload_json, expires_at FROM discord_sessions WHERE sid = ?'
      ).get(sessionId);
      if (row) {
        if (Number(row.expires_at) <= Date.now()) {
          sessionDb.prepare('DELETE FROM discord_sessions WHERE sid = ?').run(sessionId);
          return null;
        }
        entry = JSON.parse(row.payload_json);
        sessions.set(sessionId, entry);
      }
    } catch {}
  }
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    if (sessionDb) {
      try { sessionDb.prepare('DELETE FROM discord_sessions WHERE sid = ?').run(sessionId); } catch {}
    }
    return null;
  }
  return entry;
}

export function updateDiscordSession(sessionId, patch) {
  const cur = getDiscordSession(sessionId);
  if (!cur) return null;
  const next = { ...cur, ...patch };
  sessions.set(sessionId, next);
  if (sessionDb) {
    try {
      sessionDb.prepare(
        'INSERT OR REPLACE INTO discord_sessions (sid, payload_json, expires_at) VALUES (?, ?, ?)'
      ).run(sessionId, JSON.stringify(next), Number(next.expiresAt || (Date.now() + SESSION_TTL_MS)));
    } catch {}
  }
  return next;
}

export function deleteDiscordSession(sessionId) {
  if (!sessionId) return;
  sessions.delete(sessionId);
  if (sessionDb) {
    try { sessionDb.prepare('DELETE FROM discord_sessions WHERE sid = ?').run(sessionId); } catch {}
  }
}

export function buildPublicSessionView(session, botGuildIds = [], adminDiscordIds = [], clientId = '') {
  if (!session || !session.user) {
    return { authenticated: false, user: null, guilds: [], lastInstalledGuild: null };
  }
  const u = session.user;
  const adminSet = new Set((Array.isArray(adminDiscordIds) ? adminDiscordIds : []).map(String));
  const combinedBotGuilds = new Set((Array.isArray(botGuildIds) ? botGuildIds : []).map(String));
  if (session.lastInstalledGuild?.id) {
    combinedBotGuilds.add(String(session.lastInstalledGuild.id));
  }

  return {
    authenticated: true,
    user: {
      id: String(u.id),
      username: String(u.username || ''),
      globalName: String(u.global_name || u.username || 'Discord User'),
      avatarUrl: buildDiscordAvatarUrl(u),
      isBotAdmin: adminSet.has(String(u.id))
    },
    guilds: filterManagedGuilds(session.guilds, [...combinedBotGuilds], clientId),
    lastInstalledGuild: session.lastInstalledGuild
      ? {
          id: String(session.lastInstalledGuild.id || ''),
          name: String(session.lastInstalledGuild.name || ''),
          iconUrl: buildGuildIconUrl(session.lastInstalledGuild)
        }
      : null
  };
}

function escapeHtmlText(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderOAuthCallbackHtml(success, errorMessage = '', returnTo = '/') {
  const safeReturnTo = sanitizeReturnToPath(returnTo);
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', returnTo: safeReturnTo }
    : { type: 'OAUTH_AUTH_ERROR', error: String(errorMessage || 'Authentication failed'), returnTo: safeReturnTo };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const safeReturnJson = JSON.stringify(safeReturnTo).replace(/</g, '\\u003c');
  const statusText = success
    ? 'เข้าสู่ระบบ Discord สำเร็จ หน้าต่างนี้จะปิดอัตโนมัติ...'
    : escapeHtmlText(errorMessage || 'เข้าสู่ระบบ Discord ไม่สำเร็จ คุณสามารถปิดหน้าต่างนี้แล้วลองใหม่ได้');

  return `<!doctype html>
<html lang="th">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Discord OAuth Callback — meovv</title>
    <style>
      body{margin:0;min-height:100vh;display:grid;place-items:center;background:#050508;background-image:radial-gradient(ellipse 70% 50% at 50% 0%,rgba(88,101,242,.2),transparent 70%),radial-gradient(ellipse 60% 45% at 90% 90%,rgba(56,189,248,.12),transparent 70%);color:#fafafa;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}
      .card{max-width:420px;background:rgba(16,17,26,.68);backdrop-filter:blur(22px) saturate(150%);-webkit-backdrop-filter:blur(22px) saturate(150%);border:1px solid rgba(255,255,255,.16);box-shadow:0 24px 60px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,255,255,.1);border-radius:18px;padding:24px}
      .dot{width:10px;height:10px;border-radius:50%;display:inline-block;margin-right:8px;background:${success ? '#22c55e' : '#ef4444'}}
      p{margin:10px 0 0;color:#cbd5e1;font-size:13.5px;line-height:1.55;white-space:pre-line}
      .back-btn{display:inline-block;margin-top:16px;padding:8px 16px;border-radius:10px;background:rgba(255,255,255,.92);color:#09090b;font-weight:700;font-size:13px;text-decoration:none}
    </style>
  </head>
  <body>
    <div class="card">
      <div><span class="dot"></span><strong>${success ? 'เชื่อมต่อ Discord สำเร็จ' : 'เชื่อมต่อไม่สำเร็จ'}</strong></div>
      <p>${statusText}</p>
      <a class="back-btn" href="${safeReturnTo}">กลับหน้าเดิม</a>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        var returnTo = ${safeReturnJson};
        if (window.opener && !window.opener.closed) {
          try { window.opener.postMessage(msg, window.location.origin); } catch (e) {}
          window.close();
          return;
        }
        if (msg.type === 'OAUTH_AUTH_SUCCESS') {
          window.location.href = returnTo || '/';
        }
      })();
    </script>
  </body>
</html>`;
}
