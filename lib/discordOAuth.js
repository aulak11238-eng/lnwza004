import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 5000;

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';
export const DISCORD_API_BASE = 'https://discord.com/api/v10';
export const DISCORD_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
export const DISCORD_TOKEN_URL = 'https://discord.com/api/v10/oauth2/token';

const globalStore = globalThis;
const pendingStates = (globalStore.__meovvOAuthPendingStates ??= new Map());
const sessions = (globalStore.__meovvOAuthSessions ??= new Map());

export function getAppUrl() {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return String(raw).trim().replace(/\/+$/, '');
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

export function isAllowedRequestOrigin(originHeader) {
  if (!originHeader) return false;
  return getAllowedOrigins().has(String(originHeader).trim());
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
  const cleanClientId = String(clientId || '').trim();
  if (!/^\d{15,22}$/.test(cleanClientId)) return null;
  const params = new URLSearchParams({
    client_id: cleanClientId,
    permissions: '8',
    scope: 'bot applications.commands'
  });
  const cleanGuildId = String(guildId || '').trim();
  if (/^\d{15,22}$/.test(cleanGuildId)) {
    params.set('guild_id', cleanGuildId);
  }
  return `${DISCORD_AUTHORIZE_URL}?${params.toString()}`;
}

export function getOAuthConfigStatus(baseUrlOverride = '') {
  const clientId = String(process.env['DISCORD_CLIENT_ID'] || '').trim();
  const clientSecret = String(process.env['DISCORD_CLIENT_SECRET'] || '').trim();
  const backupGuildId = String(process.env['DISCORD_BACKUP_GUILD_ID'] || '').trim();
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

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

export function createOAuthState(mode = 'bot') {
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
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    mode: cleanMode,
    expiresAt: now + STATE_TTL_MS
  });
  return { state, nonce, mode: cleanMode };
}

export function consumeOAuthState(incomingState, cookieNonce) {
  if (!incomingState || !cookieNonce) return { valid: false, mode: null };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false, mode: null };
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return { valid: false, mode: null };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const valid =
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);
  return { valid, mode: valid ? entry.mode : null };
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
    client_id: String(clientId || '').trim(),
    redirect_uri: String(redirectUri || getRedirectUri('/auth/callback')),
    response_type: 'code',
    state: String(state || '')
  });

  if (cleanMode === 'bot') {
    params.set('scope', 'identify guilds bot applications.commands');
    params.set('permissions', '8');
    if (/^\d{15,22}$/.test(String(guildId || '').trim())) {
      params.set('guild_id', String(guildId).trim());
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

export function renderOAuthCallbackHtml(success, errorMessage = '') {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: String(errorMessage || 'Authentication failed') };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'เข้าสู่ระบบ Discord สำเร็จ หน้าต่างนี้จะปิดอัตโนมัติ...'
    : 'เข้าสู่ระบบ Discord ไม่สำเร็จ คุณสามารถปิดหน้าต่างนี้แล้วลองใหม่ได้';

  return `<!doctype html>
<html lang="th">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Discord OAuth Callback — meovv</title>
    <style>
      body{margin:0;min-height:100vh;display:grid;place-items:center;background:#09090b;color:#fafafa;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}
      .card{max-width:380px;background:#16161a;border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:24px}
      .dot{width:12px;height:12px;border-radius:50%;display:inline-block;margin-right:8px;background:${success ? '#22c55e' : '#ef4444'}}
      p{margin:10px 0 0;color:#a1a1aa;font-size:14px}
    </style>
  </head>
  <body>
    <div class="card">
      <div><span class="dot"></span><strong>${success ? 'เชื่อมต่อ Discord สำเร็จ' : 'เชื่อมต่อไม่สำเร็จ'}</strong></div>
      <p>${statusText}</p>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`;
}
