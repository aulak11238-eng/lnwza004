import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDirectBotInviteUrl,
  buildDiscordAuthorizeUrl,
  buildPublicSessionView,
  cleanSecretValue,
  consumeOAuthState,
  createOAuthState,
  filterManagedGuilds,
  getAppUrl,
  getCleanDiscordSecret,
  getOAuthConfigStatus,
  getRedirectUri,
  isAllowedRequestOrigin,
  mapDiscordOAuthErrorToThai,
  renderOAuthCallbackHtml,
  resolveAppUrlForHost,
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
  assert.equal(url.searchParams.get('permissions'), '8');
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

  const second = createOAuthState('login', '/store');
  const ok = consumeOAuthState(second.state, second.nonce);
  assert.deepEqual(ok, { valid: true, mode: 'login', returnTo: '/store' });
  // Cannot replay
  assert.equal(consumeOAuthState(second.state, second.nonce).valid, false);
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
  assert.equal(botUrl.searchParams.get('permissions'), '8');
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
