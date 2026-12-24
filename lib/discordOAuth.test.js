import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAppDatabase } from './db.js';
import {
  attachSessionDb,
  buildDirectBotInviteUrl,
  buildDiscordAuthorizeUrl,
  buildGuildOptionLists,
  buildPublicSessionView,
  cleanSecretValue,
  clearInMemoryOAuthStatesForTest,
  consumeOAuthState,
  createOAuthState,
  filterManagedGuilds,
  getAppUrl,
  getCleanDiscordSecret,
  getOAuthConfigStatus,
  getRedirectUri,
  isAllowedRequestOrigin,
  isRequestOriginMismatch,
  mapDiscordOAuthErrorToThai,
  renderOAuthCallbackHtml,
  resolveAppUrlForHost,
  sanitizeAllowedRedirectUri,
  sanitizeReturnToPath,
  saveDiscordSession,
  getDiscordSession,
  deleteDiscordSession
} from './discordOAuth.js';

test('cleanSecretValue strips outer quotes and whitespace without breaking inner characters', () => {
  assert.equal(cleanSecretValue('  "my-secret-value"  '), 'my-secret-value');
  assert.equal(cleanSecretValue(" 'abc_123' "), 'abc_123');
  assert.equal(cleanSecretValue('raw-secret-no-quotes'), 'raw-secret-no-quotes');
  const prevSecret = process.env['DISCORD_CLIENT_SECRET'];
  try {
    process.env['DISCORD_CLIENT_SECRET'] = ' "quoted_secret_key" ';
    assert.equal(getCleanDiscordSecret(), 'quoted_secret_key');
  } finally {
    if (prevSecret === undefined) delete process.env['DISCORD_CLIENT_SECRET'];
    else process.env['DISCORD_CLIENT_SECRET'] = prevSecret;
  }
});

test('sanitizeReturnToPath only permits known app pages', () => {
  assert.equal(sanitizeReturnToPath('/store'), '/store');
  assert.equal(sanitizeReturnToPath('/invite'), '/invite');
  assert.equal(sanitizeReturnToPath('/studio'), '/studio');
  assert.equal(sanitizeReturnToPath('/bot'), '/bot');
  assert.equal(sanitizeReturnToPath('/'), '/');
  assert.equal(sanitizeReturnToPath('https://evil.com'), '/');
  assert.equal(sanitizeReturnToPath('//evil.com'), '/');
});

test('getAppUrl strips trailing slashes, resolves dev/pre siblings safely, and rejects untrusted origins', () => {
  const prev = process.env['APP_URL'];
  try {
    process.env['APP_URL'] = 'https://ais-dev-example.asia-east1.run.app///';
    assert.equal(getAppUrl(), 'https://ais-dev-example.asia-east1.run.app');
    assert.equal(getRedirectUri('/auth/callback'), 'https://ais-dev-example.asia-east1.run.app/auth/callback');
    assert.equal(isAllowedRequestOrigin('https://ais-dev-example.asia-east1.run.app'), true);
    assert.equal(isAllowedRequestOrigin('https://ais-pre-example.asia-east1.run.app'), true);
    assert.equal(isAllowedRequestOrigin('http://localhost:3000'), true);
    assert.equal(isAllowedRequestOrigin('http://127.0.0.1:3000'), true);
    assert.equal(isAllowedRequestOrigin('http://localhost:8080'), false);
    assert.equal(isAllowedRequestOrigin('https://evil.example.com'), false);
    assert.equal(isAllowedRequestOrigin(undefined), false);

    assert.equal(
      resolveAppUrlForHost('ais-pre-example.asia-east1.run.app'),
      'https://ais-pre-example.asia-east1.run.app'
    );
    assert.equal(
      resolveAppUrlForHost('evil.example.com'),
      'https://ais-dev-example.asia-east1.run.app'
    );
    assert.equal(
      resolveAppUrlForHost('localhost:3000'),
      'https://ais-dev-example.asia-east1.run.app'
    );
  } finally {
    if (prev === undefined) delete process.env['APP_URL'];
    else process.env['APP_URL'] = prev;
  }
});

test('buildDirectBotInviteUrl omits redirect_uri and validates clientId/guildId', () => {
  assert.equal(buildDirectBotInviteUrl('invalid'), null);
  const url = new URL(buildDirectBotInviteUrl('1579902994252693627', '987654321098765432'));
  assert.equal(url.searchParams.get('client_id'), '1579902994252693627');
  assert.equal(url.searchParams.get('scope'), 'bot applications.commands');
  assert.equal(url.searchParams.get('permissions'), '9897014324242');
  assert.equal(url.searchParams.get('guild_id'), '987654321098765432');
  assert.equal(url.searchParams.get('redirect_uri'), null);

  const prevUrl = process.env['APP_URL'];
  const prevId = process.env['DISCORD_CLIENT_ID'];
  try {
    process.env['APP_URL'] = 'https://ais-dev-example.asia-east1.run.app';
    process.env['DISCORD_CLIENT_ID'] = '1579902994252693627';
    const status = getOAuthConfigStatus('https://ais-pre-example.asia-east1.run.app');
    assert.equal(status.redirectUri, 'https://ais-pre-example.asia-east1.run.app/auth/callback');
    assert.equal(status.altRedirectUri, 'https://ais-dev-example.asia-east1.run.app/auth/callback');
    assert.match(status.directInviteUrl || '', /scope=bot\+applications\.commands/);
  } finally {
    if (prevUrl === undefined) delete process.env['APP_URL'];
    else process.env['APP_URL'] = prevUrl;
    if (prevId === undefined) delete process.env['DISCORD_CLIENT_ID'];
    else process.env['DISCORD_CLIENT_ID'] = prevId;
  }
});

test('createOAuthState and consumeOAuthState enforce single-use nonce binding and preserve returnTo', () => {
  const { state, nonce, mode, returnTo } = createOAuthState('bot', '/invite');
  assert.equal(mode, 'bot');
  assert.equal(returnTo, '/invite');
  assert.equal(consumeOAuthState(state, 'wrong-nonce').valid, false);
  // State was deleted after failed consume attempt (single-use)
  assert.equal(consumeOAuthState(state, nonce).valid, false);

  const second = createOAuthState('login', '/store', 'https://meovvverse.ai.studio/auth/callback');
  const ok = consumeOAuthState(second.state, second.nonce);
  assert.deepEqual(ok, {
    valid: true,
    reason: 'ok',
    mode: 'login',
    returnTo: '/store',
    redirectUri: 'https://meovvverse.ai.studio/auth/callback'
  });
  // Cannot replay
  const replay = consumeOAuthState(second.state, second.nonce);
  assert.equal(replay.valid, false);
  assert.equal(replay.reason, 'unknown_or_expired_state');

  // Missing cookie reports missing_cookie
  const third = createOAuthState('login', '/bot', 'https://meovvverse.ai.studio/auth/callback');
  const missingCookie = consumeOAuthState(third.state, undefined);
  assert.equal(missingCookie.valid, false);
  assert.equal(missingCookie.reason, 'missing_cookie');
});

test('SQLite-backed OAuth states survive in-memory clear and remain single-use', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-oauth-test-'));
  const { db } = createAppDatabase(tmpDir);
  attachSessionDb(db);
  try {
    const created = createOAuthState('login', '/store', 'https://meovvverse.ai.studio/auth/callback');
    clearInMemoryOAuthStatesForTest();
    const consumed = consumeOAuthState(created.state, created.nonce);
    assert.deepEqual(consumed, {
      valid: true,
      reason: 'ok',
      mode: 'login',
      returnTo: '/store',
      redirectUri: 'https://meovvverse.ai.studio/auth/callback'
    });
    // Consumed row must be removed from SQLite too
    assert.equal(consumeOAuthState(created.state, created.nonce).valid, false);
  } finally {
    attachSessionDb(null);
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('exact custom domain meovvverse.ai.studio, WEB_URL, and origin mismatch work safely without wildcards', () => {
  const prevApp = process.env['APP_URL'];
  const prevWeb = process.env['WEB_URL'];
  const prevExtra = process.env['ALLOWED_OAUTH_ORIGINS'];
  try {
    process.env['APP_URL'] = 'https://meovvverse-879368777243.asia-east1.run.app';
    process.env['WEB_URL'] = 'https://shop.example.com';
    process.env['ALLOWED_OAUTH_ORIGINS'] = 'https://alt.example.com,not-a-url';

    assert.equal(isAllowedRequestOrigin('https://meovvverse.ai.studio'), true);
    assert.equal(isAllowedRequestOrigin('https://shop.example.com'), true);
    assert.equal(isAllowedRequestOrigin('https://alt.example.com'), true);
    assert.equal(isAllowedRequestOrigin('https://evil.ai.studio'), false);
    assert.equal(isAllowedRequestOrigin('https://evil.run.app'), false);

    assert.equal(
      resolveAppUrlForHost('meovvverse.ai.studio'),
      'https://meovvverse.ai.studio'
    );
    assert.equal(
      resolveAppUrlForHost('evil.ai.studio'),
      'https://meovvverse-879368777243.asia-east1.run.app'
    );
    assert.equal(
      sanitizeAllowedRedirectUri('https://evil.com/auth/callback', 'https://meovvverse.ai.studio/auth/callback'),
      'https://meovvverse.ai.studio/auth/callback'
    );
    assert.equal(
      sanitizeAllowedRedirectUri('https://meovvverse.ai.studio/auth/callback/', 'https://shop.example.com/auth/callback'),
      'https://meovvverse.ai.studio/auth/callback'
    );
    assert.equal(
      isRequestOriginMismatch(
        { headers: { 'x-forwarded-host': 'ais-dev-other.asia-east1.run.app' } },
        'https://meovvverse.ai.studio/auth/callback'
      ),
      true
    );
    assert.equal(
      isRequestOriginMismatch(
        { headers: { 'x-forwarded-host': 'meovvverse.ai.studio' } },
        'https://meovvverse.ai.studio/auth/callback'
      ),
      false
    );
    assert.equal(
      isRequestOriginMismatch(
        { headers: { host: '127.0.0.1:8080' } },
        'https://meovvverse.ai.studio/auth/callback'
      ),
      false
    );
  } finally {
    if (prevApp === undefined) delete process.env['APP_URL'];
    else process.env['APP_URL'] = prevApp;
    if (prevWeb === undefined) delete process.env['WEB_URL'];
    else process.env['WEB_URL'] = prevWeb;
    if (prevExtra === undefined) delete process.env['ALLOWED_OAUTH_ORIGINS'];
    else process.env['ALLOWED_OAUTH_ORIGINS'] = prevExtra;
  }
});

test('buildDiscordAuthorizeUrl builds bot auto-invite and login scopes accurately', () => {
  const botUrl = new URL(buildDiscordAuthorizeUrl({
    clientId: '123456789012345678',
    redirectUri: 'https://example.com/auth/callback',
    state: 'abc123',
    mode: 'bot',
    guildId: '987654321098765432'
  }));
  assert.equal(botUrl.searchParams.get('scope'), 'identify guilds bot applications.commands');
  assert.equal(botUrl.searchParams.get('permissions'), '9897014324242');
  assert.equal(botUrl.searchParams.get('guild_id'), '987654321098765432');

  const loginUrl = new URL(buildDiscordAuthorizeUrl({
    clientId: '123456789012345678',
    redirectUri: 'https://example.com/auth/callback',
    state: 'xyz789',
    mode: 'login'
  }));
  assert.equal(loginUrl.searchParams.get('scope'), 'identify guilds guilds.join');
  assert.equal(loginUrl.searchParams.get('permissions'), null);
});

test('filterManagedGuilds retains only owner/admin/manage-guild servers and flags bot presence', () => {
  const guilds = [
    { id: '111111111111111111', name: 'Normal Member Server', owner: false, permissions: '104324673' },
    { id: '222222222222222222', name: 'My Shop Server', owner: true, permissions: '0', icon: 'a_hash123' },
    { id: '333333333333333333', name: 'Mod Guild', owner: false, permissions: String(0x20) }
  ];
  const managed = filterManagedGuilds(guilds, ['333333333333333333'], '999999999999999999');
  assert.equal(managed.length, 2);
  assert.equal(managed[0].id, '333333333333333333');
  assert.equal(managed[0].botPresent, true);
  assert.equal(managed[1].id, '222222222222222222');
  assert.equal(managed[1].botPresent, false);
  assert.match(managed[1].iconUrl, /\.gif\?/);
});

test('session storage never leaks accessToken in buildPublicSessionView', () => {
  saveDiscordSession('sess_1', {
    accessToken: 'super-secret-token',
    user: { id: '555555555555555555', username: 'meovvuser', global_name: 'Meovv Owner' },
    guilds: [{ id: '222222222222222222', name: 'Cafe', owner: true, permissions: '8' }],
    lastInstalledGuild: { id: '222222222222222222', name: 'Cafe' }
  });
  const stored = getDiscordSession('sess_1');
  assert.equal(stored?.accessToken, 'super-secret-token');

  const view = buildPublicSessionView(stored, [], ['555555555555555555'], '123456789012345678');
  assert.equal(view.authenticated, true);
  assert.equal(view.user?.isBotAdmin, true);
  assert.equal(view.guilds[0].botPresent, true);
  assert.equal(view.managedGuilds[0].isOwner, true);
  assert.equal(view.managedGuilds[0].owner, true);
  assert.equal(JSON.stringify(view).includes('super-secret-token'), false);

  deleteDiscordSession('sess_1');
  assert.equal(getDiscordSession('sess_1'), null);
});

test('mapDiscordOAuthErrorToThai explains invalid_client and redirect issues clearly', () => {
  const err1 = mapDiscordOAuthErrorToThai('invalid_client', 'https://example.com/auth/callback');
  assert.match(err1, /DISCORD_CLIENT_SECRET/);
  assert.match(err1, /Public Client/);
  const err2 = mapDiscordOAuthErrorToThai('invalid_grant', 'https://example.com/auth/callback');
  assert.match(err2, /https:\/\/example\.com\/auth\/callback/);
});

test('renderOAuthCallbackHtml escapes HTML tags and uses sanitized returnTo link', () => {
  const html = renderOAuthCallbackHtml(false, '</script><img src=x>', '/store');
  assert.equal(html.includes('</script><img'), false);
  assert.equal(html.includes('\\u003c/script>'), true);
  assert.equal(html.includes('href="/store"'), true);
});


test('ตัวเลือกเซิร์ฟรวมเซิร์ฟหลักและทุกเซิร์ฟที่บอทอยู่ เรียงหลักก่อน ชื่อซ้ำแยกด้วยรหัสท้าย', () => {
  const main = '111111111111111111';
  const lists = buildGuildOptionLists({
    userGuilds: [
      { id: '222222222222222222', name: 'ร้านเดียวกัน', owner: false, permissions: '0' },
      { id: '333333333333333333', name: 'ร้านเดียวกัน', owner: true, permissions: '8' },
      { id: '444444444444444444', name: 'เซิร์ฟไม่มีบอท', owner: true, permissions: '8' }
    ],
    botGuilds: [
      { id: '222222222222222222', name: 'ร้านเดียวกัน' },
      { id: '333333333333333333', name: 'ร้านเดียวกัน' },
      { id: main, name: 'เซิร์ฟหลักจริง' },
      { id: '555555555555555555', name: 'บอทอยู่แต่บัญชีไม่ได้อยู่' }
    ],
    mainGuildId: main,
    clientId: '999999999999999999'
  });
  // เซิร์ฟหลักโผล่บนสุดแม้บัญชีไม่ใช่แอดมินและรายชื่อสมาชิกไม่มีเซิร์ฟนั้น
  assert.equal(lists.entitlementGuilds[0].id, main);
  assert.equal(lists.entitlementGuilds[0].isMain, true);
  // สมาชิกธรรมดาในเซิร์ฟที่บอทอยู่ก็เลือกปลายทางได้ ไม่โดนตัวกรองแอดมินตัด
  assert.ok(lists.entitlementGuilds.some(g => g.id === '222222222222222222'));
  assert.equal(lists.entitlementGuilds.some(g => g.id === '444444444444444444'), false);
  // ชื่อซ้ำเติมรหัสท้ายแยกออก
  const dupes = lists.entitlementGuilds.filter(g => g.name.startsWith('ร้านเดียวกัน'));
  assert.equal(dupes.length, 2);
  assert.ok(dupes.every(g => g.name.includes(g.idTail)));
  // เซิร์ฟที่บอทอยู่แต่บัญชีไม่ได้อยู่ ไม่โผล่เงียบ ๆ มีเหตุผลให้แอดมิน
  const diag = lists.guildDiagnostics.find(d => d.id === '555555555555555555');
  assert.ok(diag);
  assert.match(diag.reasonTh, /ไม่ได้เป็นสมาชิก|รายชื่อเซิร์ฟเก่า/);
  // แอดมินยังเห็นเฉพาะเซิร์ฟที่ดูแลได้ เรียงหลักก่อนเมื่อดูแลได้
  assert.ok(lists.managedGuilds.every(g => g.canManage));
});
