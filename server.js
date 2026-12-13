import express from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { listGifAssets, resolveSafeGif } from './lib/assets.js';
import { ensureCuratedGifAssets } from './lib/gifs.js';
import { createAuthManager } from './lib/auth.js';
import { createStoreManager } from './lib/store.js';
import { createBotManager } from './lib/botManager.js';
import { getAiConfig, callDeepSeek, fallbackChatReply, fallbackBlueprint } from './lib/ai.js';
import { redeemTrueMoneyVoucher } from './lib/voucher.js';
import { createRateLimiter } from './lib/rateLimit.js';
import { buildPromptPayPayload } from './lib/payments.js';
import { analyzeBlueprint, analyzeGuild, analyzeSecurity, extractStructure } from './lib/analyze.js';
import { hasBannerStyle, renderBannerPng } from './lib/banners.js';
import QRCode from 'qrcode';
import {
  DISCORD_API_BASE,
  DISCORD_TOKEN_URL,
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  attachSessionDb,
  buildDirectBotInviteUrl,
  buildDiscordAuthorizeUrl,
  buildPublicSessionView,
  consumeOAuthState,
  createOAuthState,
  deleteDiscordSession,
  filterManagedGuilds,
  getDiscordSession,
  getOAuthConfigStatus,
  getRedirectUri,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  resolveAppUrlForRequest,
  saveDiscordSession,
  updateDiscordSession
} from './lib/discordOAuth.js';

const authLimiter = createRateLimiter({ windowMs: 5 * 60_000, max: 12, message: 'ลองปลดล็อกถี่เกินไป รอสักครู่ค่อยลองใหม่' });
const voucherLimiter = createRateLimiter({ windowMs: 60_000, max: 15, message: 'ส่งตรวจซองถี่เกินไป รอสักครู่' });
const aiLimiter = createRateLimiter({ windowMs: 60_000, max: 20, message: 'ส่งข้อความถี่เกินไป รอสักครู่ค่อยลองใหม่นะ' });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
ensureCuratedGifAssets(__dirname);

const BOT_DIR = path.join(__dirname, 'bot');
const BOT_DATA_DIR = path.join(BOT_DIR, 'XM_DATA');
const XM_API_BASE = 'https://api-decos.xiaomei-cn.xyz';
const FIREBASE_CONFIG_PATH = path.join(__dirname, 'firebase-applet-config.json');

const store = createStoreManager(__dirname, BOT_DIR);
attachSessionDb(store.db);

const auth = createAuthManager(
  BOT_DATA_DIR,
  () => store.sanitizeBotConfig(store.readBotConfigRaw()).AdminID
);
const bot = createBotManager(BOT_DIR, store);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none',
  path: '/'
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none',
  path: '/auth/callback'
};

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

let cachedBotGuildIds = [];
let cachedBotGuildsAt = 0;

async function resolveBotGuildIds() {
  if (Array.isArray(bot.runtime.guilds) && bot.runtime.guilds.length) {
    return bot.runtime.guilds.map(g => String(g.id));
  }
  const botToken = String(process.env['DISCORD_BOT_TOKEN'] || '').trim();
  if (!botToken) return [];
  if (Date.now() - cachedBotGuildsAt < 60_000 && cachedBotGuildIds.length) {
    return cachedBotGuildIds;
  }
  try {
    const r = await fetch(`${DISCORD_API_BASE}/users/@me/guilds`, {
      headers: { Authorization: `Bot ${botToken}` },
      signal: AbortSignal.timeout(5000)
    });
    if (r.ok) {
      const list = await r.json().catch(() => []);
      if (Array.isArray(list)) {
        cachedBotGuildIds = list.map(g => String(g.id));
        cachedBotGuildsAt = Date.now();
        return cachedBotGuildIds;
      }
    }
  } catch {}
  return cachedBotGuildIds;
}

function getEffectiveAdminDiscordIds() {
  return [...auth.getAllowedDiscordAdminIds()];
}

function isUserManagingGuild(req, guildId) {
  const cleanId = String(guildId || '').trim();
  if (!/^\d{15,22}$/.test(cleanId)) return false;
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.guilds) return false;
  const managed = filterManagedGuilds(session.guilds, [], '');
  return managed.some(g => g.id === cleanId);
}

function requireAdminOrGuildManager(req, res, guildId) {
  // Check admin auth (Bearer token OR Discord AdminID)
  const status = auth.getStatus(req);
  if (status.authenticated) return { ok: true, isShopAdmin: true };

  if (guildId && isUserManagingGuild(req, guildId)) {
    return { ok: true, isShopAdmin: false };
  }
  res.status(401).json({ ok: false, error: 'กรุณาปลดล็อกสิทธิ์ผู้ดูแล หรือเข้าสู่ระบบด้วย Discord ที่เป็นแอดมินของเซิร์ฟเวอร์นี้' });
  return { ok: false };
}

/* --- Page Workspaces & Firebase Client Config --- */
app.get('/firebase-applet-config.json', (_req, res) => {
  if (!fs.existsSync(FIREBASE_CONFIG_PATH)) {
    return res.status(404).json({ ok: false, error: 'Firebase config not provisioned' });
  }
  res.sendFile(FIREBASE_CONFIG_PATH);
});

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index (1).html'));
});

app.get('/store', (_req, res) => {
  res.sendFile(path.join(__dirname, 'store.html'));
});

app.get('/invite', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index (2).html'));
});

/* --- Discord OAuth 2.0 Routes (Popup Login + Auto-Bot-Invite) --- */
app.get('/api/auth/url', (req, res) => {
  const appBase = resolveAppUrlForRequest(req);
  const oauthCfg = getOAuthConfigStatus(appBase);
  const guildId = typeof req.query.guildId === 'string' ? req.query.guildId.trim() : '';
  const directInviteUrl = buildDirectBotInviteUrl(oauthCfg.clientId || bot.runtime.botId, guildId);

  if (!oauthCfg.configured) {
    return res.status(400).json({
      ok: false,
      configured: false,
      redirectUri: oauthCfg.redirectUri,
      altRedirectUri: oauthCfg.altRedirectUri,
      directInviteUrl,
      error: 'ยังไม่ได้ตั้งค่าการเชื่อมต่อ Discord OAuth2 ในระบบ'
    });
  }

  const mode = req.query.mode === 'login' ? 'login' : 'bot';
  const { state, nonce } = createOAuthState(mode);

  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000
  });

  const url = buildDiscordAuthorizeUrl({
    clientId: oauthCfg.clientId,
    redirectUri: oauthCfg.redirectUri,
    state,
    mode,
    guildId
  });

  res.json({
    ok: true,
    configured: true,
    mode,
    redirectUri: oauthCfg.redirectUri,
    altRedirectUri: oauthCfg.altRedirectUri,
    directInviteUrl,
    url
  });
});

app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query.error === 'string' ? req.query.error : undefined;
  const code = typeof req.query.code === 'string' ? req.query.code : undefined;
  const state = typeof req.query.state === 'string' ? req.query.state : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME];

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  const stateCheck = consumeOAuthState(state, stateNonce);
  if (error || !code || !stateCheck.valid) {
    return res.status(400).type('html').send(renderOAuthCallbackHtml(false, error || 'Invalid OAuth state'));
  }

  const appBase = resolveAppUrlForRequest(req);
  const oauthCfg = getOAuthConfigStatus(appBase);
  if (!oauthCfg.configured) {
    return res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'Discord OAuth is not configured on the server'));
  }

  try {
    const tokenResp = await fetch(DISCORD_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: oauthCfg.clientId,
        client_secret: String(process.env['DISCORD_CLIENT_SECRET'] || '').trim(),
        code,
        redirect_uri: getRedirectUri('/auth/callback', appBase)
      }),
      signal: AbortSignal.timeout(10000)
    });

    const tokenData = await tokenResp.json().catch(() => null);
    if (!tokenResp.ok || !tokenData?.access_token) {
      throw new Error(tokenData?.error_description || tokenData?.error || 'Token exchange failed');
    }

    const [userRes, guildsRes] = await Promise.all([
      fetch(`${DISCORD_API_BASE}/users/@me`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(8000)
      }),
      fetch(`${DISCORD_API_BASE}/users/@me/guilds`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(8000)
      })
    ]);

    if (!userRes.ok) {
      throw new Error(`Failed to fetch Discord profile (HTTP ${userRes.status})`);
    }

    const user = await userRes.json();
    const guilds = guildsRes.ok ? await guildsRes.json().catch(() => []) : [];

    const botToken = String(process.env['DISCORD_BOT_TOKEN'] || '').trim();
    if (oauthCfg.backupGuildId && botToken && String(tokenData.scope || '').includes('guilds.join')) {
      fetch(`${DISCORD_API_BASE}/guilds/${oauthCfg.backupGuildId}/members/${user.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bot ${botToken}`
        },
        body: JSON.stringify({ access_token: tokenData.access_token }),
        signal: AbortSignal.timeout(5000)
      }).catch(() => null);
    }

    const lastInstalledGuild = tokenData.guild && tokenData.guild.id
      ? { id: String(tokenData.guild.id), name: String(tokenData.guild.name || 'Discord Server'), icon: tokenData.guild.icon || '' }
      : null;

    if (lastInstalledGuild) {
      cachedBotGuildsAt = 0;
      if (!cachedBotGuildIds.includes(lastInstalledGuild.id)) {
        cachedBotGuildIds.push(lastInstalledGuild.id);
      }
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveDiscordSession(sessionId, {
      accessToken: tokenData.access_token,
      scope: String(tokenData.scope || ''),
      user,
      guilds: Array.isArray(guilds) ? guilds : [],
      lastInstalledGuild
    });

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000
    });
    return res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('Discord OAuth callback error:', err);
    return res.status(500).type('html').send(renderOAuthCallbackHtml(false, err instanceof Error ? err.message : 'Token exchange failed'));
  }
});

app.get('/api/auth/status', async (req, res) => {
  const oauthCfg = getOAuthConfigStatus(resolveAppUrlForRequest(req));
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const botGuildIds = session ? await resolveBotGuildIds() : [];
  const adminIds = getEffectiveAdminDiscordIds();
  const effectiveClientId = oauthCfg.clientId || bot.runtime.botId || '';

  res.json({
    ok: true,
    configured: oauthCfg.configured,
    hasClientId: oauthCfg.hasClientId,
    redirectUri: oauthCfg.redirectUri,
    altRedirectUri: oauthCfg.altRedirectUri,
    directInviteUrl: buildDirectBotInviteUrl(effectiveClientId),
    ...buildPublicSessionView(session, botGuildIds, adminIds, effectiveClientId)
  });
});

app.post('/api/auth/refresh-guilds', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.accessToken) {
    return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบด้วย Discord ก่อน' });
  }
  try {
    cachedBotGuildsAt = 0;
    const guildsRes = await fetch(`${DISCORD_API_BASE}/users/@me/guilds`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
      signal: AbortSignal.timeout(8000)
    });
    if (!guildsRes.ok) {
      return res.status(400).json({ ok: false, error: `ดึงรายชื่อเซิร์ฟเวอร์จาก Discord ไม่สำเร็จ (HTTP ${guildsRes.status})` });
    }
    const guilds = await guildsRes.json().catch(() => []);
    const updated = updateDiscordSession(sid, { guilds: Array.isArray(guilds) ? guilds : session.guilds });
    const botGuildIds = await resolveBotGuildIds();
    const oauthCfg = getOAuthConfigStatus();
    const adminIds = getEffectiveAdminDiscordIds();

    res.json({
      ok: true,
      ...buildPublicSessionView(updated, botGuildIds, adminIds, oauthCfg.clientId)
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  deleteDiscordSession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

/* --- Public Assets & Storefront Catalog --- */
app.get('/api/assets', (_req, res) => {
  res.json({ ok: true, gifs: listGifAssets(__dirname) });
});

app.get('/api/invite-config', (req, res) => {
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  const oauthCfg = getOAuthConfigStatus(resolveAppUrlForRequest(req));
  const clientId = oauthCfg.clientId || bot.runtime.botId || '';
  const gifs = listGifAssets(__dirname);
  const homeImage = cfg.HomeImage && cfg.HomeImage !== 'รูป Emdeb' ? cfg.HomeImage : (gifs[0]?.rawPath || '');

  res.json({
    ok: true,
    botName: 'lnwzameovv₊˚⊹',
    status: bot.runtime.running && bot.runtime.botTag ? 'online' : bot.hasBotToken() ? 'ready' : 'preview',
    botTag: bot.runtime.botTag,
    hasToken: bot.hasBotToken(),
    oauthConfigured: oauthCfg.configured,
    redirectUri: oauthCfg.redirectUri,
    altRedirectUri: oauthCfg.altRedirectUri,
    hasDeepSeek: getAiConfig().configured,
    aiModel: getAiConfig().model,
    color: cfg.Color,
    homeImage,
    profitPercent: cfg.ProfitPercent,
    walletPhone: cfg.WalletPhone,
    commands: ['/meovv', '/gifts', '/stock', '/ticket', '/ai', '/add_point', '/check'],
    inviteUrl: buildDirectBotInviteUrl(clientId),
    gifs
  });
});

app.get('/api/stock', (_req, res) => {
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  res.json({
    ok: true,
    walletPhone: cfg.WalletPhone,
    products: store.listPublicStock()
  });
});

app.post('/api/store/coupons/validate', (req, res) => {
  const code = String(req.body?.code || '').trim();
  const price = Number(req.body?.price || 0);
  const result = store.previewCoupon({ code, price });
  if (!result.valid) {
    return res.status(400).json({ ok: false, error: result.reason });
  }
  res.json({ ok: true, ...result });
});

app.get('/api/store/my-orders', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบด้วย Discord เพื่อดูประวัติคำสั่งซื้อ' });
  }
  res.json({ ok: true, orders: store.listUserWebOrders(session.user.id) });
});

app.get('/api/store/wallet', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  if (!session?.user?.id) {
    return res.json({ ok: true, authenticated: false, balance: 0, walletPhone: cfg.WalletPhone });
  }
  res.json({
    ok: true,
    authenticated: true,
    discordUserId: session.user.id,
    balance: store.getUserBalance(session.user.id),
    walletPhone: cfg.WalletPhone
  });
});

app.post('/api/store/wallet/topup', voucherLimiter, async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบด้วย Discord ก่อนเติมเงินเข้ากระเป๋า' });
  }
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  const redeemed = await redeemTrueMoneyVoucher(
    BOT_DATA_DIR,
    req.body?.voucherUrl,
    cfg.WalletPhone,
    { source: 'web_wallet_topup', discordUserId: session.user.id }
  );
  if (!redeemed.ok) {
    return res.status(redeemed.status || 400).json({ ok: false, error: redeemed.error });
  }
  try {
    const out = store.adjustBotBalance(session.user.id, redeemed.amount);
    res.json({
      ok: true,
      amountReceived: redeemed.amount,
      payer: redeemed.payer,
      balance: out.balance
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/store/orders/:ref/promptpay', async (req, res) => {
  const order = store.getOrderRaw(req.params.ref);
  if (!order) return res.status(404).json({ ok: false, error: 'ไม่พบออเดอร์นี้' });
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  const remaining = Math.max(1, Math.round((Number(order.price) - Number(order.paidAmount || 0)) * 100) / 100);
  try {
    const payload = buildPromptPayPayload(cfg.WalletPhone, remaining);
    const qrDataUrl = await QRCode.toDataURL(payload, { width: 260, margin: 2, color: { dark: '#09090b', light: '#ffffff' } });
    res.json({
      ok: true,
      ref: order.ref,
      amount: remaining,
      walletPhone: cfg.WalletPhone,
      configured: cfg.WalletPhone !== '0800000000',
      payload,
      qrDataUrl
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/store/orders', (req, res) => {
  try {
    const sid = req.cookies?.[SESSION_COOKIE_NAME];
    const session = getDiscordSession(sid);
    const body = { ...(req.body || {}) };
    if (!body.discordUserId && session?.user?.id) {
      body.discordUserId = String(session.user.id);
    }
    const order = store.createWebOrder(body);
    const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
    bot.notifyWebOrder(order, 'ออเดอร์ใหม่จาก /store');
    res.status(201).json({
      ok: true,
      order: {
        ref: order.ref,
        receiptSecret: order.receiptSecret,
        title: order.title,
        category: order.category,
        items: order.items,
        price: order.price,
        originalPrice: order.originalPrice,
        couponCode: order.couponCode,
        discountAmount: order.discountAmount,
        paidAmount: order.paidAmount,
        status: order.status,
        createdAt: order.createdAt
      },
      walletPhone: cfg.WalletPhone
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

async function autoFulfillDecosOrder(order) {
  const apiKey = bot.getXmApiKey();
  if (!apiKey) {
    return { ok: false, error: 'ระบบส่งมอบอัตโนมัติยังไม่ได้เชื่อมต่อคีย์ร้านค้า (รอแอดมินส่งมอบ)' };
  }
  const items = Array.isArray(order.items) && order.items.length
    ? order.items.filter(i => i.source === 'decos' && i.productId)
    : (order.source === 'decos' && order.productId ? [{ productId: order.productId, title: order.title }] : []);
  if (!items.length) {
    return { ok: false, error: 'ไม่พบรายการกรอบโปรไฟล์ในออเดอร์นี้' };
  }

  try {
    const allGifts = [];
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const clientRef = items.length > 1 ? `${order.ref}-${idx + 1}` : order.ref;
      const apiRes = await fetch(`${XM_API_BASE}/api/v2/buy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
        body: JSON.stringify({ product_id: item.productId, quantity: 1, client_ref: clientRef }),
        signal: AbortSignal.timeout(15000)
      });
      const json = await apiRes.json().catch(() => null);
      const data = json?.data || {};
      const gifts = Array.isArray(data?.gifts) ? data.gifts.filter(Boolean) : [];
      if (!apiRes.ok || json?.status !== 'success' || !gifts.length) {
        const msg = json?.error?.message || data?.message || `XM API HTTP ${apiRes.status}`;
        return { ok: false, error: msg, httpStatus: apiRes.status >= 400 ? apiRes.status : 502 };
      }
      gifts.forEach(g => allGifts.push(items.length > 1 ? `${item.title}: ${g}` : g));
    }
    const combined = [order.deliveredItem, ...allGifts].filter(Boolean).join('\n');
    const updated = store.deliverExternalWebOrder(order.ref, combined);
    return { ok: true, order: updated, gifts: allGifts };
  } catch (err) {
    return { ok: false, error: `เชื่อมต่อ XM API ไม่สำเร็จ: ${err.message}`, httpStatus: 502 };
  }
}

function triggerOrderRoles(order) {
  if (!order.discordUserId) return false;
  const roleSet = new Set();
  if (order.roleId) roleSet.add(String(order.roleId));
  if (Array.isArray(order.items)) {
    order.items.forEach(i => { if (i.roleId) roleSet.add(String(i.roleId)); });
  }
  let anyTriggered = false;
  for (const rid of roleSet) {
    const res = bot.grantDiscordRole(order.discordUserId, rid, `Web Order ${order.ref}`);
    if (res.ok) anyTriggered = true;
  }
  return anyTriggered;
}

async function finalizePaidOrderDelivery(updated) {
  let order = updated;
  let decosAutoDelivered = false;
  let decosNote = '';
  const hasDecos = order.source === 'decos' || (Array.isArray(order.items) && order.items.some(i => i.source === 'decos'));

  if (order.status === 'paid' && hasDecos) {
    const auto = await autoFulfillDecosOrder(order);
    if (auto.ok) {
      order = auto.order;
      decosAutoDelivered = true;
    } else {
      decosNote = auto.error;
      order = store.markOrderAutoDeliverError(order.ref, auto.error);
    }
  }

  const roleGrantTriggered = order.status === 'delivered' ? triggerOrderRoles(order) : false;
  return { order, decosAutoDelivered, decosNote, roleGrantTriggered };
}

app.post('/api/store/orders/:ref/pay-voucher', voucherLimiter, async (req, res) => {
  const check = store.canAutoDeliverOrder(req.params.ref);
  if (!check.ok) return res.status(check.status).json({ ok: false, error: check.error });

  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  const redeemed = await redeemTrueMoneyVoucher(
    BOT_DATA_DIR,
    req.body?.voucherUrl,
    cfg.WalletPhone,
    { source: 'web_store', orderRef: check.order.ref }
  );
  if (!redeemed.ok) {
    return res.status(redeemed.status || 400).json({ ok: false, error: redeemed.error });
  }

  try {
    const paidOrder = store.recordVoucherOrderPayment(check.order.ref, redeemed.amount, redeemed.code, 'voucher');
    const fin = await finalizePaidOrderDelivery(paidOrder);
    const updated = fin.order;

    bot.notifyWebOrder(
      updated,
      updated.status === 'delivered'
        ? (fin.decosAutoDelivered ? 'ชำระซอง & ส่งมอบกรอบ DeCoS อัตโนมัติสำเร็จ' : 'ชำระซองสำเร็จ & ส่งมอบอัตโนมัติ')
        : 'รับซองอั่งเปาแล้ว'
    );

    res.json({
      ok: true,
      amountReceived: redeemed.amount,
      payer: redeemed.payer,
      roleGrantTriggered: fin.roleGrantTriggered,
      decosAutoDelivered: fin.decosAutoDelivered,
      decosNote: fin.decosNote,
      order: {
        ref: updated.ref,
        title: updated.title,
        price: updated.price,
        paidAmount: updated.paidAmount,
        status: updated.status,
        deliveredItem: updated.status === 'delivered' ? updated.deliveredItem : null
      }
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/store/orders/:ref/pay-wallet', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบด้วย Discord ก่อนชำระด้วยยอดกระเป๋า' });
  }
  try {
    const result = store.payOrderWithWallet(req.params.ref, session.user.id);
    const fin = await finalizePaidOrderDelivery(result.order);
    const updated = fin.order;
    bot.notifyWebOrder(updated, 'ชำระด้วยยอดกระเป๋าสำเร็จ');
    res.json({
      ok: true,
      amountReceived: result.paid,
      balance: result.balance,
      roleGrantTriggered: fin.roleGrantTriggered,
      decosAutoDelivered: fin.decosAutoDelivered,
      decosNote: fin.decosNote,
      order: {
        ref: updated.ref,
        title: updated.title,
        price: updated.price,
        paidAmount: updated.paidAmount,
        status: updated.status,
        deliveredItem: updated.status === 'delivered' ? updated.deliveredItem : null
      }
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/store/orders/:ref/pay-slip', voucherLimiter, async (req, res) => {
  try {
    const result = store.payOrderWithSlip(req.params.ref, req.body?.rawQr);
    const fin = await finalizePaidOrderDelivery(result.order);
    const updated = fin.order;
    bot.notifyWebOrder(updated, `ชำระด้วยสลิป ${result.slip.bankName} สำเร็จ`);
    res.json({
      ok: true,
      amountReceived: result.amountReceived,
      bankName: result.slip.bankName,
      slipRef: result.slip.ref,
      roleGrantTriggered: fin.roleGrantTriggered,
      decosAutoDelivered: fin.decosAutoDelivered,
      decosNote: fin.decosNote,
      order: {
        ref: updated.ref,
        title: updated.title,
        price: updated.price,
        paidAmount: updated.paidAmount,
        status: updated.status,
        deliveredItem: updated.status === 'delivered' ? updated.deliveredItem : null
      }
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/store/orders/:ref', (req, res) => {
  const secret = String(req.query.secret || req.get('x-order-secret') || '');
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const order = store.getPublicOrderByRef(req.params.ref, secret, session?.user?.id || '');
  if (!order) return res.status(404).json({ ok: false, error: 'ไม่พบเลขที่ออเดอร์นี้' });
  res.json({ ok: true, order });
});

const absXmUrl = u => (!u ? null : String(u).startsWith('http') ? String(u) : XM_API_BASE + String(u));

function mapXmProduct(p, profitPercent) {
  const cost = Number(p?.price || 0);
  const salePrice = Math.ceil(Number((cost * (1 + Number(profitPercent || 0) / 100)).toFixed(6)));
  return {
    id: p.id || p.slug,
    slug: p.slug || '',
    name: p.name || '',
    nameTh: p.name_th || '',
    type: p.type || '',
    typeLabel: p.type_label || '',
    cost,
    salePrice,
    image: absXmUrl(p.image_url || p.image_source || p.image),
    motionUrl: absXmUrl(p.motion_url),
    collectionId: p.collection_id || '',
    collection: p.collection_name || '',
    isNew: Boolean(p.is_new),
    hot: Number(p.hot || 0)
  };
}

let xmCatalogCache = { data: null, expiresAt: 0, profitKey: null };

app.get('/api/xm/catalog', async (_req, res) => {
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  const profit = Number(cfg.ProfitPercent || 0);
  const stockCount = store.listPublicStock().length;

  if (xmCatalogCache.data && Date.now() < xmCatalogCache.expiresAt && xmCatalogCache.profitKey === profit) {
    return res.json({ ok: true, ...xmCatalogCache.data, stockCount, profitPercent: profit });
  }

  try {
    const [colRes, prodRes] = await Promise.all([
      fetch(`${XM_API_BASE}/api/v2/collections`, { signal: AbortSignal.timeout(9000) }),
      fetch(`${XM_API_BASE}/api/v2/products?limit=24`, { signal: AbortSignal.timeout(9000) })
    ]);
    const colJson = await colRes.json().catch(() => null);
    const prodJson = await prodRes.json().catch(() => null);

    const rawCols = Array.isArray(colJson?.data?.collections) ? colJson.data.collections : [];
    const sortedCols = rawCols.slice().sort((a, b) => new Date(b.updated_at || 0) - new Date(a.updated_at || 0));
    const featuredCols = sortedCols.slice(0, 6);

    const colItemsResponses = await Promise.all(
      featuredCols.map(c =>
        fetch(`${XM_API_BASE}/api/v2/products?collection=${encodeURIComponent(c.slug)}&limit=6`, {
          signal: AbortSignal.timeout(8000)
        })
          .then(r => r.json().catch(() => null))
          .catch(() => null)
      )
    );

    const collections = featuredCols.map((c, idx) => {
      const items = (colItemsResponses[idx]?.data?.products || [])
        .filter(p => p.available && Number(p.price) > 0)
        .map(p => mapXmProduct(p, profit));
      return {
        slug: c.slug,
        name: c.name,
        count: Number(c.count || c.total_count || items.length || 0),
        banner: absXmUrl(c.banner),
        updatedAt: c.updated_at || '',
        types: Array.isArray(c.types) ? c.types : [],
        items
      };
    });

    const pool = [];
    const seen = new Set();
    for (const c of collections) {
      for (const item of c.items) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          pool.push(item);
        }
      }
    }
    for (const p of (prodJson?.data?.products || [])) {
      if (!p.available || Number(p.price) <= 0) continue;
      const mapped = mapXmProduct(p, profit);
      if (!seen.has(mapped.id)) {
        seen.add(mapped.id);
        pool.push(mapped);
      }
    }

    const newProducts = pool
      .slice()
      .sort((a, b) => Number(b.isNew) - Number(a.isNew))
      .slice(0, 12);
    const popularProducts = pool
      .slice()
      .sort((a, b) => b.hot - a.hot || Number(b.isNew) - Number(a.isNew))
      .slice(0, 12);

    const payload = {
      stats: {
        totalProducts: Number(prodJson?.data?.total || pool.length || 0),
        totalCollections: Number(colJson?.data?.total || rawCols.length || 0),
        thaiNamedCount: pool.filter(p => Boolean(p.nameTh)).length
      },
      newProducts,
      popularProducts,
      collections,
      allCollections: sortedCols.map(c => ({
        slug: c.slug,
        name: c.name,
        count: Number(c.count || c.total_count || 0),
        banner: absXmUrl(c.banner)
      }))
    };

    xmCatalogCache = { data: payload, expiresAt: Date.now() + 10 * 60 * 1000, profitKey: profit };
    res.json({ ok: true, ...payload, stockCount, profitPercent: profit });
  } catch (err) {
    res.json({
      ok: false,
      stats: { totalProducts: 0, totalCollections: 0, thaiNamedCount: 0 },
      newProducts: [],
      popularProducts: [],
      collections: [],
      allCollections: [],
      stockCount,
      profitPercent: profit,
      message: `เชื่อมต่อ XM API ไม่สำเร็จ: ${err.message}`
    });
  }
});

app.get('/api/xm/products', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 120);
  const collection = String(req.query.collection || '').trim().slice(0, 80);
  const type = String(req.query.type || '').trim().slice(0, 40);
  const limit = Math.min(36, Math.max(1, Number(req.query.limit || 24)));
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  const profit = cfg.ProfitPercent;

  try {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (q) qs.set('q', q);
    if (collection) qs.set('collection', collection);
    if (type) qs.set('type', type);

    const apiRes = await fetch(`${XM_API_BASE}/api/v2/products?${qs.toString()}`, {
      signal: AbortSignal.timeout(10000)
    });
    const json = await apiRes.json().catch(() => null);
    if (!apiRes.ok || json?.status !== 'success') {
      return res.json({
        ok: false,
        products: [],
        profitPercent: profit,
        message: json?.error?.message || `XM API HTTP ${apiRes.status}`
      });
    }
    const products = (json?.data?.products || [])
      .filter(p => p.available && Number(p.price) > 0)
      .map(p => mapXmProduct(p, profit));
    res.json({ ok: true, products, total: Number(json?.data?.total || products.length), profitPercent: profit });
  } catch (err) {
    res.json({ ok: false, products: [], profitPercent: profit, message: `เชื่อมต่อ XM API ไม่สำเร็จ: ${err.message}` });
  }
});

/* --- AI Assistant Routes --- */
app.get('/api/ai/status', (_req, res) => {
  const cfg = getAiConfig();
  res.json({ ok: true, configured: cfg.configured, model: cfg.model });
});

app.post('/api/ai/chat', aiLimiter, async (req, res) => {
  const message = String(req.body?.message || '').trim().slice(0, 1200);
  const mode = String(req.body?.mode || 'studio').slice(0, 24);
  if (!message) return res.status(400).json({ ok: false, error: 'พิมพ์ข้อความก่อนส่ง' });

  const stock = store.listPublicStock();
  const stockSummary = stock.map(p => `- ${p.title} (฿${p.price}, ${p.unlimited ? 'พร้อมส่ง' : `เหลือ ${p.availableCount}`})`).join('\n');
  const systemPrompt = mode === 'store'
    ? `ตอบเป็นภาษาไทยเหมือนเจ้าของร้าน meovv คุยแชทกับลูกค้าเอง สั้น ตรงประเด็น 1-3 ประโยค ห้ามพูดคำว่า AI โมเดล บอทอัจฉริยะ หรือผู้ช่วยอัตโนมัติ ห้ามร่ายหัวข้อยาวๆ\nสินค้าสต็อกในร้านตอนนี้:\n${stockSummary}\nหน้าร้านยังมีกรอบโปรไฟล์ Discord (/store) และสแกนสลิป PromptPay / ซองทรูมันนี่`
    : `ตอบเป็นภาษาไทยเหมือนทีมงานร้าน meovv คุยกับลูกค้าเอง สั้น กระชับ 1-3 ประโยค ห้ามพูดคำว่า AI โมเดล หรือผู้ช่วยอัตโนมัติ\nสิ่งที่หน้าเว็บทำได้: จัดโครงห้อง-ยศ Discord (/meovv), แต่งการ์ด Embed & .GIF พร้อมปุ่มกด, หน้าร้าน /store ขายกรอบโปรไฟล์-คีย์-ยศ VIP, และหน้าเชิญบอท (/invite)\nสินค้าสต็อก:\n${stockSummary}`;

  const result = await callDeepSeek([
    { role: 'system', content: systemPrompt },
    { role: 'user', content: message }
  ]);

  if (result.ok) {
    return res.json({ ok: true, source: 'deepseek', model: result.model, reply: result.content });
  }
  return res.json({
    ok: true,
    source: 'fallback',
    model: getAiConfig().model,
    reason: result.reason,
    reply: fallbackChatReply(message, stock)
  });
});

app.post('/api/ai/blueprint', aiLimiter, async (req, res) => {
  const prompt = String(req.body?.prompt || '').trim().slice(0, 500);
  if (!prompt) return res.status(400).json({ ok: false, error: 'พิมพ์แนวเซิร์ฟที่อยากได้ก่อน' });

  const sys = `You are a Discord Server Architect. Reply ONLY with valid JSON (no markdown fences) using this schema:
{"themeColor":"#e12d84","cats":[{"name":"string","chs":[{"name":"string","type":"text|voice","access":"public|member|staff","tag":"verify|ticket|"}]}],"roles":[{"name":"string","color":"#hex","perm":"admin|staff|vip|member"}]}
Rules: Thai or English channel names, max 6 categories, max 20 channels total, include 1 verify channel (access:"public",tag:"verify") and 1 staff log channel (access:"staff").`;

  const result = await callDeepSeek([
    { role: 'system', content: sys },
    { role: 'user', content: prompt }
  ], { temperature: 0.4, maxTokens: 900 });

  if (result.ok) {
    try {
      const cleaned = result.content.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed?.cats) && parsed.cats.length && Array.isArray(parsed?.roles) && parsed.roles.length) {
        const safeBp = {
          themeColor: /^#[0-9a-fA-F]{6}$/.test(String(parsed.themeColor || '')) ? parsed.themeColor : '#e12d84',
          cats: parsed.cats.slice(0, 7).map(c => ({
            name: String(c.name || 'หมวดหมู่').slice(0, 48),
            chs: (Array.isArray(c.chs) ? c.chs : []).slice(0, 8).map(ch => ({
              name: String(ch.name || 'general').slice(0, 48),
              type: ch.type === 'voice' ? 'voice' : 'text',
              access: ['public', 'member', 'staff'].includes(ch.access) ? ch.access : 'member',
              ...(ch.tag === 'verify' || ch.tag === 'ticket' ? { tag: ch.tag } : {})
            }))
          })),
          roles: parsed.roles.slice(0, 10).map(r => ({
            name: String(r.name || 'Member').slice(0, 40),
            color: /^#[0-9a-fA-F]{6}$/.test(String(r.color || '')) ? r.color : '#e12d84',
            perm: ['admin', 'staff', 'vip', 'member'].includes(r.perm) ? r.perm : 'member'
          }))
        };
        return res.json({ ok: true, source: 'deepseek', model: result.model, blueprint: safeBp });
      }
    } catch {}
  }

  return res.json({
    ok: true,
    source: 'fallback',
    model: getAiConfig().model,
    blueprint: fallbackBlueprint(prompt)
  });
});

/* --- Admin Auth Routes --- */
app.get('/api/admin/auth-status', (req, res) => {
  res.json(auth.getStatus(req));
});

app.post('/api/admin/discord-unlock', authLimiter, (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const out = auth.unlockViaDiscord(req);
  if (out.error) return res.status(out.status).json({ ok: false, error: out.error });
  res.json({ ok: true, token: out.token, discordUser: out.discordUser });
});

app.post('/api/admin/claim', authLimiter, (req, res) => {
  const out = auth.claimFirstRun(req.body?.passcode);
  if (out.error) return res.status(out.status).json({ ok: false, error: out.error });
  res.json({ ok: true, token: out.token });
});

app.post('/api/admin/login', authLimiter, (req, res) => {
  const out = auth.login(req.body?.passcode);
  if (out.error) return res.status(out.status).json({ ok: false, error: out.error });
  res.json({ ok: true, token: out.token });
});

app.post('/api/admin/logout', (req, res) => {
  auth.logout(req);
  res.json({ ok: true });
});

/* --- Server Inspector, Deploy Blueprint, Guild Settings & Tickets --- */
app.get('/api/bot/guild-resources', async (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  const out = await bot.inspectGuildResources(guildId);
  if (!out.ok) return res.status(400).json(out);
  res.json(out);
});

app.get('/api/bot/guild-health', async (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  const snap = await bot.inspectGuildHealth(guildId);
  if (!snap.ok) return res.status(400).json(snap);
  res.json({
    ok: true,
    guildId,
    guildName: snap.guild?.name || '',
    health: analyzeGuild(snap),
    security: analyzeSecurity(snap),
    structure: extractStructure(snap)
  });
});

app.post('/api/analyze-blueprint', (req, res) => {
  try {
    const bp = req.body?.blueprint || req.body || {};
    const out = analyzeBlueprint(bp);
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/bot/guild-backup', async (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const out = await bot.backupGuildToBlueprint(guildId);
  if (!out.ok) return res.status(400).json(out);
  res.json(out);
});

app.post('/api/bot/deploy-blueprint', (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  try {
    const bp = store.saveBlueprint(req.body?.blueprint || req.body || {});
    const out = bot.startDeployBlueprintJob(guildId, bp);
    if (!out.ok) return res.status(400).json(out);
    res.json({ ok: true, job: out.job });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/bot/deploy-jobs/:jobId', (req, res) => {
  const job = bot.getDeployJob(req.params.jobId);
  if (!job) return res.status(404).json({ ok: false, error: 'ไม่พบงานสร้างเซิร์ฟเวอร์นี้' });
  const gate = requireAdminOrGuildManager(req, res, job.guildId);
  if (!gate.ok) return;
  res.json({ ok: true, job });
});

app.get('/api/bot/guild-settings', (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  res.json({ ok: true, settings: store.getGuildSettings(guildId) });
});

app.post('/api/bot/guild-settings', (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  try {
    const settings = store.saveGuildSettings(guildId, req.body || {});
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/bot/guild-settings/test-welcome', async (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  try {
    const settings = store.saveGuildSettings(guildId, req.body || {});
    const out = await bot.sendWelcomeTest(guildId, settings, session?.user?.id || '');
    if (!out.ok) return res.status(400).json(out);
    res.json(out);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/bot/tickets', (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  res.json({ ok: true, tickets: store.listTickets(guildId) });
});

app.post('/api/bot/tickets/:channelId/close', async (req, res) => {
  const channelId = String(req.params.channelId || '').replace(/[^0-9]/g, '');
  const ticket = store.getTicketByChannelId(channelId);
  const targetGuildId = String(ticket?.guildId || req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, targetGuildId);
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const actorTag = session?.user?.username ? `@${session.user.username}` : 'Shop Admin';
  const out = await bot.closeTicketChannel(channelId, actorTag);
  if (!out.ok) return res.status(400).json(out);
  res.json({ ok: true, ...out, tickets: store.listTickets(targetGuildId) });
});

app.get('/api/bot/activity', auth.requireAdmin, (_req, res) => {
  const snap = bot.getStatusSnapshot();
  res.json({
    ok: true,
    logs: snap.logs || [],
    events: store.getRecentActivity(24)
  });
});

/* --- Protected Admin Bot, Stock, Coupons, Analytics & Orders Routes --- */
app.get('/api/bot/status', auth.requireAdmin, (_req, res) => {
  res.json(bot.getStatusSnapshot());
});

app.get('/api/bot/config', auth.requireAdmin, (_req, res) => {
  res.json({ ok: true, config: store.sanitizeBotConfig(store.readBotConfigRaw()) });
});

app.post('/api/bot/config', auth.requireAdmin, async (req, res) => {
  const saved = store.saveBotConfig(req.body);
  let restarted = false;
  if (bot.runtime.running) {
    const origin = `${req.protocol}://${req.get('host')}`;
    await bot.stop();
    const started = bot.start(origin);
    restarted = Boolean(started.ok);
  }
  res.json({ ok: true, config: saved, restarted });
});

app.post('/api/bot/control', auth.requireAdmin, async (req, res) => {
  const action = String(req.body?.action || '');
  const origin = `${req.protocol}://${req.get('host')}`;
  if (action === 'stop') {
    await bot.stop();
    return res.json({ ok: true, running: false });
  }
  if (action === 'restart') {
    await bot.stop();
    const r = bot.start(origin);
    return res.status(r.ok ? 200 : 400).json(r);
  }
  if (action === 'start') {
    const r = bot.start(origin);
    return res.status(r.ok ? 200 : 400).json(r);
  }
  return res.status(400).json({ ok: false, error: 'คำสั่งไม่ถูกต้อง' });
});

app.get('/api/bot/data', auth.requireAdmin, (_req, res) => {
  res.json({
    ok: true,
    balances: store.readXmJson('balance'),
    pending: Object.values(store.readXmJson('orders_pending')),
    success: Object.values(store.readXmJson('orders_success')).slice(-20),
    failed: Object.values(store.readXmJson('orders_failed')).slice(-20)
  });
});

app.post('/api/bot/xm-balance', auth.requireAdmin, async (_req, res) => {
  const apiKey = bot.getXmApiKey();
  if (!apiKey) return res.status(400).json({ ok: false, error: 'ยังไม่ได้ตั้งค่าคีย์ API ร้านค้าในระบบเซิร์ฟเวอร์' });
  try {
    const apiRes = await fetch(`${XM_API_BASE}/api/v2/balance`, {
      headers: { 'X-API-Key': apiKey },
      signal: AbortSignal.timeout(10000)
    });
    const json = await apiRes.json().catch(() => null);
    if (!apiRes.ok || json?.status !== 'success') {
      return res.status(apiRes.status || 502).json({ ok: false, error: json?.error?.message || `HTTP ${apiRes.status}` });
    }
    const balance = json?.data?.balance ?? json?.data?.user?.balance ?? null;
    res.json({ ok: true, balance });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

app.get('/api/admin/analytics', auth.requireAdmin, (_req, res) => {
  res.json({ ok: true, analytics: store.getAnalyticsSnapshot() });
});

app.get('/api/admin/coupons', auth.requireAdmin, (_req, res) => {
  res.json({ ok: true, coupons: store.listCoupons() });
});

app.post('/api/admin/coupons', auth.requireAdmin, (req, res) => {
  try {
    const coupon = store.upsertCoupon(req.body || {});
    res.json({ ok: true, coupon });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/admin/coupons/:code', auth.requireAdmin, (req, res) => {
  const removed = store.deleteCoupon(req.params.code);
  if (!removed) return res.status(404).json({ ok: false, error: 'ไม่พบคูปองนี้' });
  res.json({ ok: true });
});

app.get('/api/admin/stock', auth.requireAdmin, (_req, res) => {
  res.json({ ok: true, products: store.listAdminStock() });
});

app.post('/api/admin/stock', auth.requireAdmin, (req, res) => {
  try {
    const product = store.upsertStockProduct(req.body || {});
    res.json({ ok: true, product });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/admin/stock/:id', auth.requireAdmin, (req, res) => {
  const removed = store.deleteStockProduct(req.params.id);
  if (!removed) return res.status(404).json({ ok: false, error: 'ไม่พบสินค้า' });
  res.json({ ok: true });
});

app.get('/api/admin/orders', auth.requireAdmin, (_req, res) => {
  res.json({ ok: true, orders: store.readWebOrders() });
});

app.get('/api/bot/blueprint', auth.requireAdmin, (_req, res) => {
  res.json({ ok: true, blueprint: store.readBlueprint() });
});

app.post('/api/bot/blueprint', auth.requireAdmin, (req, res) => {
  try {
    const saved = store.saveBlueprint(req.body || {});
    res.json({ ok: true, blueprint: saved });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/bot/send-embed', async (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const channelId = String(req.body?.channelId || '').trim();
  if (!/^\d{15,22}$/.test(channelId)) {
    return res.status(400).json({ ok: false, error: 'กรุณาเลือกหรือระบุ Channel ID ให้ถูกต้อง (ตัวเลข 15–22 หลัก)' });
  }
  // If non-shop-admin guild manager, verify channel belongs to their managed guild
  if (!gate.isShopAdmin) {
    const inspected = await bot.inspectGuildResources(guildId);
    const allowedCh = inspected.ok && (inspected.textChannels || []).some(c => c.id === channelId);
    if (!allowedCh) {
      return res.status(403).json({ ok: false, error: 'ห้องแชทนี้ไม่ได้อยู่ในเซิร์ฟเวอร์ที่คุณดูแล' });
    }
  }
  const embeds = Array.isArray(req.body?.embeds) ? req.body.embeds : [];
  if (!embeds.length) {
    return res.status(400).json({ ok: false, error: 'ไม่พบข้อมูลการ์ด Embed' });
  }
  const publicOrigin = resolveAppUrlForRequest(req);
  const normalizedEmbeds = embeds.map(em => {
    const rawImg = String(em?.imageUrl || '').trim();
    const imageUrl = rawImg.startsWith('/') && publicOrigin ? `${publicOrigin}${rawImg}` : rawImg;
    return { ...em, imageUrl };
  });
  const result = await bot.sendEmbedToChannel(channelId, normalizedEmbeds, req.body?.buttons || []);
  if (!result.ok) return res.status(400).json(result);
  res.json({ ok: true, channelName: result.channelName || '' });
});

app.post('/api/admin/orders/:ref/status', auth.requireAdmin, (req, res) => {
  try {
    const order = store.fulfillWebOrder(req.params.ref, String(req.body?.status || ''));
    const roleGrantTriggered = order.status === 'delivered' ? triggerOrderRoles(order) : false;
    bot.notifyWebOrder(order, 'แอดมินอัปเดตสถานะออเดอร์');
    res.json({ ok: true, order, roleGrantTriggered });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/orders/:ref/fulfill-decos', auth.requireAdmin, async (req, res) => {
  const cleanRef = String(req.params.ref || '').trim().toUpperCase();
  const order = store.getOrderRaw(cleanRef);
  if (!order) return res.status(404).json({ ok: false, error: 'ไม่พบออเดอร์นี้' });
  if (order.source !== 'decos' || !order.productId) {
    return res.status(400).json({ ok: false, error: 'ออเดอร์นี้ไม่ใช่รายการกรอบโปรไฟล์ Discord' });
  }
  if (order.status === 'delivered' || order.status === 'cancelled') {
    return res.status(400).json({ ok: false, error: 'ออเดอร์นี้ดำเนินการเสร็จสิ้นหรือถูกยกเลิกแล้ว' });
  }
  const auto = await autoFulfillDecosOrder(order);
  if (!auto.ok) {
    return res.status(auto.httpStatus || 400).json({ ok: false, error: auto.error });
  }
  bot.notifyWebOrder(auto.order, 'ส่งมอบกรอบโปรไฟล์อัตโนมัติ');
  res.json({ ok: true, order: auto.order, gifts: auto.gifts });
});

app.post('/api/bot/users/balance', auth.requireAdmin, (req, res) => {
  try {
    const out = store.adjustBotBalance(req.body?.userId, req.body?.delta);
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

/* --- Procedural Banner PNG Route (for Discord embeds & studio previews) --- */
app.get('/banner/:id.png', (req, res) => {
  const id = String(req.params.id || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!hasBannerStyle(id)) return res.status(404).end();
  const w = Math.max(120, Math.min(1200, Number(req.query.w) || 600));
  const h = Math.max(40, Math.min(400, Number(req.query.h) || 200));
  const png = renderBannerPng(id, w, h);
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.send(png);
});

/* --- Confined Public GIF Asset Route --- */
app.get('/:filename', (req, res, next) => {
  const resolved = resolveSafeGif(__dirname, req.params.filename);
  if (!resolved) return next();
  return res.sendFile(resolved);
});

app.use((_req, res) => {
  res.sendFile(path.join(__dirname, 'index (1).html'));
});

app.listen(PORT, HOST, () => {
  console.log(`meovv Discord Studio listening on http://${HOST}:${PORT}`);
  bot.bootAutoStart();
});
