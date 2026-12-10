import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { listGifAssets, resolveSafeGif } from './lib/assets.js';
import { createAuthManager } from './lib/auth.js';
import { createStoreManager } from './lib/store.js';
import { createBotManager } from './lib/botManager.js';
import { getAiConfig, callDeepSeek, fallbackChatReply, fallbackBlueprint } from './lib/ai.js';
import { redeemTrueMoneyVoucher } from './lib/voucher.js';
import { createRateLimiter } from './lib/rateLimit.js';

const authLimiter = createRateLimiter({ windowMs: 5 * 60_000, max: 12, message: 'ลองปลดล็อกหลายครั้งเกินไป กรุณารอสักครู่' });
const voucherLimiter = createRateLimiter({ windowMs: 60_000, max: 15, message: 'ส่งตรวจซองถี่เกินไป กรุณารอสักครู่' });
const aiLimiter = createRateLimiter({ windowMs: 60_000, max: 20, message: 'ใช้งาน AI ถี่เกินไป กรุณารอสักครู่' });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BOT_DIR = path.join(__dirname, 'bot');
const BOT_DATA_DIR = path.join(BOT_DIR, 'XM_DATA');
const XM_API_BASE = 'https://api-decos.xiaomei-cn.xyz';

const auth = createAuthManager(BOT_DATA_DIR);
const store = createStoreManager(__dirname, BOT_DIR);
const bot = createBotManager(BOT_DIR, store);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

/* --- Page Workspaces --- */
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index (1).html'));
});

app.get('/store', (_req, res) => {
  res.sendFile(path.join(__dirname, 'store.html'));
});

app.get('/invite', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index (2).html'));
});

/* --- Public Assets & Storefront Catalog --- */
app.get('/api/assets', (_req, res) => {
  res.json({ ok: true, gifs: listGifAssets(__dirname) });
});

app.get('/api/invite-config', (_req, res) => {
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  const clientId = (process.env.DISCORD_CLIENT_ID || '').trim() || bot.runtime.botId || '';
  const gifs = listGifAssets(__dirname);
  const homeImage = cfg.HomeImage && cfg.HomeImage !== 'รูป Emdeb' ? cfg.HomeImage : (gifs[0]?.rawPath || '');

  res.json({
    ok: true,
    botName: 'lnwzameovv₊˚⊹',
    status: bot.runtime.running && bot.runtime.botTag ? 'online' : bot.hasBotToken() ? 'ready' : 'preview',
    botTag: bot.runtime.botTag,
    hasToken: bot.hasBotToken(),
    hasDeepSeek: getAiConfig().configured,
    aiModel: getAiConfig().model,
    color: cfg.Color,
    homeImage,
    profitPercent: cfg.ProfitPercent,
    walletPhone: cfg.WalletPhone,
    commands: ['/meovv', '/gifts', '/stock', '/ai', '/add_point', '/check'],
    inviteUrl: /^\d{15,22}$/.test(clientId)
      ? `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=8&scope=bot%20applications.commands`
      : null,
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

app.post('/api/store/orders', (req, res) => {
  try {
    const order = store.createWebOrder(req.body || {});
    const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
    bot.notifyWebOrder(order, 'ออเดอร์ใหม่จาก /store');
    res.status(201).json({
      ok: true,
      order: {
        ref: order.ref,
        receiptSecret: order.receiptSecret,
        title: order.title,
        category: order.category,
        price: order.price,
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
    const updated = store.recordVoucherOrderPayment(check.order.ref, redeemed.amount, redeemed.code);
    let roleGrant = { ok: false };
    if (updated.status === 'delivered' && updated.roleId && updated.discordUserId) {
      roleGrant = bot.grantDiscordRole(updated.discordUserId, updated.roleId, `Web Order ${updated.ref}`);
    }
    bot.notifyWebOrder(
      updated,
      updated.status === 'delivered' ? 'ชำระซองสำเร็จ & ส่งมอบอัตโนมัติ' : 'รับซองอั่งเปาแล้ว'
    );
    res.json({
      ok: true,
      amountReceived: redeemed.amount,
      payer: redeemed.payer,
      roleGrantTriggered: Boolean(roleGrant.ok),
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

app.get('/api/store/orders/:ref', (req, res) => {
  const secret = String(req.query.secret || req.get('x-order-secret') || '');
  const order = store.getPublicOrderByRef(req.params.ref, secret);
  if (!order) return res.status(404).json({ ok: false, error: 'ไม่พบเลขที่ออเดอร์นี้' });
  res.json({ ok: true, order });
});

app.get('/api/xm/products', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 120);
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  const profit = cfg.ProfitPercent;
  if (!q) return res.json({ ok: true, products: [], profitPercent: profit });

  const calcSale = cost => Math.ceil(Number((Number(cost) * (1 + profit / 100)).toFixed(6)));
  try {
    const apiRes = await fetch(`${XM_API_BASE}/api/v2/products?q=${encodeURIComponent(q)}&limit=12`, {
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
      .map(p => ({
        id: p.id || p.slug,
        name: p.name,
        cost: Number(p.price),
        salePrice: calcSale(p.price),
        image: p.image ? (String(p.image).startsWith('http') ? p.image : XM_API_BASE + p.image) : null,
        collection: p.collection_name || ''
      }));
    res.json({ ok: true, products, profitPercent: profit });
  } catch (err) {
    res.json({ ok: false, products: [], profitPercent: profit, message: `เชื่อมต่อ XM API ไม่สำเร็จ: ${err.message}` });
  }
});

/* --- DeepSeek V4.1 Flash (TokenRouter) AI Routes --- */
app.get('/api/ai/status', (_req, res) => {
  const cfg = getAiConfig();
  res.json({ ok: true, configured: cfg.configured, model: cfg.model });
});

app.post('/api/ai/chat', aiLimiter, async (req, res) => {
  const message = String(req.body?.message || '').trim().slice(0, 1200);
  const mode = String(req.body?.mode || 'studio').slice(0, 24);
  if (!message) return res.status(400).json({ ok: false, error: 'กรุณาพิมพ์ข้อความ' });

  const stock = store.listPublicStock();
  const stockSummary = stock.map(p => `- ${p.title} (฿${p.price}, ${p.unlimited ? 'พร้อมบริการ' : `เหลือ ${p.availableCount}`})`).join('\n');
  const systemPrompt = mode === 'store'
    ? `คุณคือผู้ช่วยขายของร้าน meovv & XM Gift Shop ตอบภาษาไทยสั้น กระชับ เป็นมิตร\nสินค้าสต็อกในร้านตอนนี้:\n${stockSummary}\nนอกจากนี้ยังมีกรอบโปรไฟล์ Discord ผ่าน XM DeCoS API และบริการแต่งเซิร์ฟเวอร์ใน Studio (/)`
    : `คุณคือผู้ช่วยอัจฉริยะของ meovv Discord Studio ตอบภาษาไทยกระชับ ชัดเจน\nความสามารถที่มีในเว็บ: 1) สร้างเซิร์ฟ Discord (/meovv), 2) แต่งการ์ด Embed & .GIF, 3) ร้านค้า Digital Stock/VIP และกรอบโปรไฟล์ DeCoS (/store), 4) หน้าเชิญบอท (/invite)\nสินค้าสต็อกร้าน:\n${stockSummary}`;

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
  if (!prompt) return res.status(400).json({ ok: false, error: 'กรุณาพิมพ์แนวเซิร์ฟเวอร์ที่ต้องการ' });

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

/* --- Protected Admin Bot, Stock & Orders Routes --- */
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
  if (!apiKey) return res.status(400).json({ ok: false, error: 'ยังไม่ได้ตั้งค่า XM_API_KEY ใน Settings → Secrets' });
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

app.post('/api/bot/send-embed', auth.requireAdmin, (req, res) => {
  const channelId = String(req.body?.channelId || '').trim();
  if (!/^\d{15,22}$/.test(channelId)) {
    return res.status(400).json({ ok: false, error: 'กรุณาระบุ Channel ID ให้ถูกต้อง (ตัวเลข 15–22 หลัก)' });
  }
  const embeds = Array.isArray(req.body?.embeds) ? req.body.embeds : [];
  if (!embeds.length) {
    return res.status(400).json({ ok: false, error: 'ไม่พบข้อมูลการ์ด Embed' });
  }
  const result = bot.sendEmbedToChannel(channelId, embeds, req.body?.buttons || []);
  if (!result.ok) return res.status(400).json(result);
  res.json({ ok: true });
});

app.post('/api/admin/orders/:ref/status', auth.requireAdmin, (req, res) => {
  try {
    const order = store.fulfillWebOrder(req.params.ref, String(req.body?.status || ''));
    let roleGrant = { ok: false };
    if (order.status === 'delivered' && order.roleId && order.discordUserId) {
      roleGrant = bot.grantDiscordRole(order.discordUserId, order.roleId, `Admin Fulfill ${order.ref}`);
    }
    bot.notifyWebOrder(order, 'แอดมินอัปเดตสถานะออเดอร์');
    res.json({ ok: true, order, roleGrantTriggered: Boolean(roleGrant.ok) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/orders/:ref/fulfill-decos', auth.requireAdmin, async (req, res) => {
  const cleanRef = String(req.params.ref || '').trim().toUpperCase();
  const order = store.readWebOrders().find(x => x.ref === cleanRef);
  if (!order) return res.status(404).json({ ok: false, error: 'ไม่พบออเดอร์นี้' });
  if (order.source !== 'decos' || !order.productId) {
    return res.status(400).json({ ok: false, error: 'ออเดอร์นี้ไม่ใช่รายการกรอบโปรไฟล์ XM DeCoS' });
  }
  if (order.status === 'delivered' || order.status === 'cancelled') {
    return res.status(400).json({ ok: false, error: 'ออเดอร์นี้ดำเนินการเสร็จสิ้นหรือถูกยกเลิกแล้ว' });
  }
  const apiKey = bot.getXmApiKey();
  if (!apiKey) {
    return res.status(400).json({ ok: false, error: 'ยังไม่ได้ตั้งค่า XM_API_KEY ใน Settings → Secrets' });
  }
  try {
    const apiRes = await fetch(`${XM_API_BASE}/api/v2/buy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
      body: JSON.stringify({ product_id: order.productId, quantity: 1, client_ref: order.ref }),
      signal: AbortSignal.timeout(15000)
    });
    const json = await apiRes.json().catch(() => null);
    const data = json?.data || {};
    const gifts = Array.isArray(data?.gifts) ? data.gifts.filter(Boolean) : [];
    if (!apiRes.ok || json?.status !== 'success' || !gifts.length) {
      const msg = json?.error?.message || data?.message || `XM API HTTP ${apiRes.status}`;
      return res.status(apiRes.status >= 400 ? apiRes.status : 502).json({ ok: false, error: msg });
    }
    const updated = store.deliverExternalWebOrder(order.ref, gifts.join('\n'));
    bot.notifyWebOrder(updated, 'ส่งมอบกรอบโปรไฟล์ DeCoS ผ่าน XM API');
    res.json({ ok: true, order: updated, gifts });
  } catch (err) {
    res.status(502).json({ ok: false, error: `เชื่อมต่อ XM API ไม่สำเร็จ: ${err.message}` });
  }
});

app.post('/api/bot/users/balance', auth.requireAdmin, (req, res) => {
  try {
    const out = store.adjustBotBalance(req.body?.userId, req.body?.delta);
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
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
});
