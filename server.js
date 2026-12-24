import express from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { listGifAssets, resolveSafeGif } from './lib/assets.js';
import { createAuthManager } from './lib/auth.js';
import { createStoreManager } from './lib/store.js';
import { createBotManager } from './lib/botManager.js';
import { createGuildCleanupService, executeCleanup, buildPreviewLines } from './lib/guildCleanup.js';
import { getAiConfig, callDeepSeek, fallbackChatReply, fallbackBlueprint, ensureVoiceChannelsWhenRequested } from './lib/ai.js';
import { redeemTrueMoneyVoucher } from './lib/voucher.js';
import { planOrderRoleGrants } from './lib/mainGuildRoles.js';
import { destinationGuildIdForOrder } from './lib/discordStoreV2.js';
import { createRateLimiter } from './lib/rateLimit.js';
import { buildPromptPayPayload, verifySlipViaApi } from './lib/payments.js';
import {
  PAYOUT_NOT_CONFIGURED_CODE,
  payoutNotConfiguredMessage,
  promptPayNotConfiguredResponse,
  publicReceiverPhoneInfo,
  resolveOrderReceiverPhone
} from './lib/paymentTarget.js';
import { analyzeBlueprint, analyzeGuild, analyzeSecurity, extractStructure, blueprintPromptSystemBlock, enforcePromptOnBlueprint } from './lib/analyze.js';
import { bannerImageUrl } from './lib/banners.js';
import { toComponentsV2 } from './lib/componentsV2.js';
import { PANEL_BANNER_URL, PANEL_THUMBNAIL_URL, cardImageUrl } from './lib/freeImages.js';
import { normalizeStudioImageUrl, shouldRefreshRoleShopPanel } from './lib/discordSync.js';
import { applySecurityHeaders, computeBlueprintDiff, isTrustedCookieMutation, isValidDiscordId } from './lib/security.js';
import { createAdminUpgradeManager } from './lib/adminUpgrade.js';
import { API_VERSION, APP_VERSION, SCHEMA_VERSION, getSystemVersionInfo } from './lib/version.js';
import { buildDailySalesEmbed, buildDailySalesSummary, buildOrderTimelineSteps, getBangkokDateKey } from './lib/dailyReport.js';
import { XP_COUPON_TIERS, getUserAvailableXp, redeemXpTier } from './lib/xpRedeem.js';
import { AI_PLAN_PRESETS, createAiQuotaManager, extractGuildIdFromOrder } from './lib/aiQuota.js';
import { buildEntitlementView } from './lib/entitlementView.js';
import { createPlanManager, listPlans } from './lib/plans.js';
import { createOrderFinalizer } from './lib/orderFinalize.js';
import { buildRenewalCenter, createRenewalReminders } from './lib/renewalReminders.js';
import { createPostPayQueue } from './lib/postPayQueue.js';
import { createReviewManager } from './lib/reviews.js';
import { createFreeUsageStore } from './lib/freeUsage.js';
import { createAiAgent } from './lib/aiAgent.js';
import { createCommunity } from './lib/community.js';
import {
  buildGiveawayTermsTh,
  createPayoutLedger,
  createSubmissionRoom,
  creatorOsOverview,
  evaluateAdvancedAffiliate,
  evaluateGiveawayCompliance,
  listCreatorTemplates,
  renderCreatorTemplate
} from './lib/creatorOs.js';
import { payoutAdminQueue, payoutPublicTransparency, payoutSlaView, payoutZeroBacklogPlan } from './lib/payoutOps.js';
import { createCheckoutTrust, mergeRealHealthChecks } from './lib/checkoutTrust.js';
import { buildPublicStatus, createLedgerPromotion } from './lib/ledgerPromotion.js';
import { buildRobotsTxt, buildSitemap, createAnalytics, productJsonLd, resolvePublicBaseUrl } from './lib/analyticsOps.js';
import { aiProviderDashboard, buildExceptionCenter, safeCsv } from './lib/opsCenter.js';
import { aiRouter } from './lib/aiRouter.js';
import { createMeovvAiService } from './lib/meovvAi.js';
import { registerAgentSeaEndpoints } from './lib/agentSeaEndpoints.js';
import { createAdminGuard } from './lib/adminGuard.js';
import { isSimulatedOrder } from './lib/simulatedOrder.js';
import { listTemplates, blueprintFromSentence, createDemoState, demoReducer, demoView } from './lib/onboarding.js';
import { createPublicShop, buildPublicShopPage, staticCacheControlForPath } from './lib/publicShop.js';
import { collectProofStats } from './lib/proofStats.js';
import { createAiSupport, seedSupportKnowledge } from './lib/aiSupport.js';
import { createAntiRaid } from './lib/antiRaid.js';
import { SEO_SLUGS, renderSeoHtml, appendSeoEntriesToSitemapXml } from './lib/seoPages.js';
import { cleanupOldUploads, collectReferencedUploadFilenames, restoreUploadCleanup } from './lib/uploadTrash.js';
import { createRustShadow } from './lib/rustShadow.js';
import {
  canViewSlip,
  migrateLegacySlips,
  moveLegacySlipToPrivate,
  parseSlipImageUrl,
  privateSlipUrl,
  resolvePrivateSlipPath,
  savePrivateSlip,
  signedPrivateSlipUrl,
  slipMimeForFilename,
  sniffStoredImageType,
  verifySlipViewToken
} from './lib/slipStorage.js';
import {
  canViewClaimProof,
  claimProofMimeForFilename,
  migrateLegacyClaimProofs,
  moveLegacyClaimProofToPrivate,
  parseClaimProofUrl,
  privateClaimProofUrl,
  resolvePrivateClaimProofPath,
  savePrivateClaimProof,
  signedPrivateClaimProofUrl,
  verifyClaimProofViewToken
} from './lib/claimProofStorage.js';
import { canonicalRedirectPath, classifyFallbackPath, renderNotFoundHtml } from './lib/httpFallback.js';
import orderRefPkg from './lib/orderRef.cjs';
import voucherMessagesPkg from './lib/voucherMessages.cjs';
const { voucherNoPayoutMessage, voucherTopupSuccessMessage, voucherOrderSuccessMessage, mainGuildRoleLine } = voucherMessagesPkg;

const { orderPayPath, orderDueAmount, isPayableOrder, paymentDeadlineAt, voucherLinkErrorTh } = orderRefPkg;
import { createCatCardStore, resolveCatCardDataDir, MAIN_CARDS } from './lib/catCards.js';
import { assertPersistentDataDir } from './lib/dataPersistence.js';
import { createCatGameApi } from './lib/catGameApi.js';
import {
  LOW_STOCK_THRESHOLD,
  actorAuditIdentity,
  maskStockKey,
  maskStockProduct,
  maskStockProducts,
  normalizeAiQuotaRow,
  sessionFingerprint,
  summarizeAiQuotas,
  validateQuotaReset,
  validateWalletAdjust,
  encryptBackupSnapshot,
  encryptedBackupFilename,
  unwrapBackupSnapshot,
  validateBackupPassword
} from './lib/adminSafety.js';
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
  getCleanDiscordSecret,
  getDiscordSession,
  getOAuthConfigStatus,
  getRedirectUri,
  invalidateOAuthProbeCache,
  isAllowedRequestOrigin,
  isRequestOriginMismatch,
  mapDiscordOAuthErrorToThai,
  probeDiscordClientCredentials,
  renderOAuthCallbackHtml,
  resolveAppUrlForRequest,
  sanitizeAllowedRedirectUri,
  sanitizeReturnToPath,
  saveDiscordSession,
  updateDiscordSession
} from './lib/discordOAuth.js';

const authLimiter = createRateLimiter({ windowMs: 5 * 60_000, max: 12, message: 'ลองปลดล็อกถี่เกินไป รอสักครู่ค่อยลองใหม่' });
const voucherLimiter = createRateLimiter({ windowMs: 60_000, max: 15, message: 'ส่งตรวจซองถี่เกินไป รอสักครู่' });
const aiLimiter = createRateLimiter({ windowMs: 60_000, max: 20, message: 'ส่งข้อความถี่เกินไป รอสักครู่ค่อยลองใหม่นะ' });
const orderLimiter = createRateLimiter({ windowMs: 60_000, max: 10, message: 'สร้างออเดอร์ถี่เกินไป รอแป๊บ' });
const reviewLimiter = createRateLimiter({ windowMs: 60_000, max: 8, message: 'ส่งรีวิวถี่เกินไป รอแป๊บ' });
const catGameLimiter = createRateLimiter({ windowMs: 60_000, max: 60, message: 'กดเร็วไปหน่อย รอสักครู่ค่อยเปิดซองต่อนะ' });
const analyticsLimiter = createRateLimiter({ windowMs: 60_000, max: 180, message: 'ส่งตัวเลขถี่เกินไป รอสักครู่' });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// รูปตั้งต้นมาจากทะเบียนรูปแจกฟรี ไม่สร้างไฟล์ GIF เองตอนเริ่มเซิร์ฟเวอร์

const BOT_DIR = path.join(__dirname, 'bot');
const BOT_DATA_DIR = path.join(BOT_DIR, 'XM_DATA');
const XM_API_BASE = 'https://api-decos.xiaomei-cn.xyz';
const FIREBASE_CONFIG_PATH = path.join(__dirname, 'firebase-applet-config.json');

// ร้านหลักใช้โฟลเดอร์ข้อมูลเดียวกับบอทและการ์ดเสมอ ตั้งค่าผ่าน
// MEOVV_XM_DATA_DIR แล้วเว็บต้องตามไปด้วย ไม่ใช่ค้างที่โฟลเดอร์เดิม
// ไม่งั้นเว็บกับ Discord เปิดฐานร้าน/เหรียญคนละไฟล์กันเงียบ ๆ
const STORE_DATA_DIR = resolveCatCardDataDir({
  configured: process.env.MEOVV_XM_DATA_DIR,
  baseDir: __dirname,
  fallbackDir: BOT_DATA_DIR
});
// เครื่องใช้งานจริงตั้ง MEOVV_REQUIRE_PERSISTENT_DATA=1 ได้ ระบบจะหยุด
// เริ่มทันทีถ้าโฟลเดอร์ข้อมูลยังอยู่ในตัวแอป กันเผยแพร่เครื่องใหม่แล้ว
// เปิดฐานว่างรับออเดอร์ทับข้อมูลเดิมที่ยังกู้ได้โดยไม่มีใครรู้
assertPersistentDataDir({
  appRootDir: __dirname,
  dataDir: STORE_DATA_DIR,
  configuredDir: process.env.MEOVV_XM_DATA_DIR,
  requirePersistent: process.env.MEOVV_REQUIRE_PERSISTENT_DATA === '1'
});
const store = createStoreManager(__dirname, BOT_DIR, {
  dataDir: STORE_DATA_DIR,
  configuredDataDir: process.env.MEOVV_XM_DATA_DIR || ''
});
for (const warning of store.getDataHealth().warnings) {
  console.warn(`[data] ⚠️ ${warning}`);
}
attachSessionDb(store.db);
const aiQuota = createAiQuotaManager(store.db);
const adminUpgrade = createAdminUpgradeManager(store.db);
const planManager = createPlanManager(store.db);
// hook เดียวเปิดโควตา AI/สิทธิ์แพ็กหลังจ่ายครบ ใช้ร่วมกับร้านในแชท Discord
// (bot/XM_SYSTEM/DiscordStoreV2.js) กันเปิดซ้ำในตัว เรียกซ้ำได้ทุกช่องทาง
const orderFinalizer = createOrderFinalizer({ db: store.db, planManager, aiQuota });
const postPayQueue = createPostPayQueue(store.db);
const reviewManager = createReviewManager(store.db, { ownerDiscordIds: String(process.env.ADMIN_DISCORD_IDS || '').split(',').map(x => x.trim()).filter(Boolean) });
const freeUsage = createFreeUsageStore(store.db, { salt: process.env.FREE_USAGE_SALT || process.env.SESSION_SECRET || '' });
const checkoutTrust = createCheckoutTrust(store.db);
const ledgerPromotion = createLedgerPromotion(store.db);
const rustShadow = createRustShadow({
  recordRun: run => ledgerPromotion.recordShadowRun(run),
  recordCommerce: (result, opts) => ledgerPromotion.recordCommerceRun(result, opts)
});
const analytics = createAnalytics(store.db, { salt: process.env.SESSION_SECRET || '' });
// เตือนก่อนแพ็กหมดอายุและก่อนใบค้างจ่ายหมดเวลา กันซ้ำในตัว (lib/renewalReminders.js)
const renewalReminders = createRenewalReminders(store.db);
const aiAgent = createAiAgent({ router: aiRouter });
const community = createCommunity();
const adminGuard = createAdminGuard({ env: process.env });
const publicShop = createPublicShop(store.db);
// ผู้ช่วยร้านตอบคำถามพื้นฐานจากสถานะร้านจริงตอนถาม ไม่ใช่ข้อความตายตัว
// เบอร์รับเงินยังไม่ตั้งต้องบอกตรงว่าจ่ายพร้อมเพย์/ซองยังไม่ได้ ใช้กระเป๋าได้
const aiSupport = createAiSupport(store.db, {
  router: aiRouter,
  shopInfoProvider: () => {
    const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
    return {
      payoutConfigured: publicReceiverPhoneInfo(cfg.WalletPhone).payoutConfigured,
      plans: listPlans()
    };
  }
});
const antiRaid = createAntiRaid(store.db);
// ฐานความรู้กลางของร้าน เติมทุกครั้งที่เปิดระบบ เนื้อหาเดิมไม่สร้างซ้ำ
try { seedSupportKnowledge(aiSupport); } catch {}
try {
  store.db.exec("CREATE TABLE IF NOT EXISTS community_state (id INTEGER PRIMARY KEY CHECK (id = 1), state_json TEXT NOT NULL, updated_at TEXT NOT NULL)");
  const savedCommunity = store.db.prepare('SELECT state_json FROM community_state WHERE id = 1').get();
  if (savedCommunity?.state_json) community.importState(JSON.parse(savedCommunity.state_json));
} catch {}
function persistCommunity() {
  try {
    store.db.prepare("INSERT INTO community_state (id, state_json, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at")
      .run(JSON.stringify(community.exportState()), new Date().toISOString());
  } catch {}
}

// เครื่องมือครีเอเตอร์ รอบสี่ ส่วน C: ห้องฝากผลงานอนุมัติ + ยอดค้างจ่ายและอนุมัติ
// (ไม่โอนเงินจริงในระบบ) เก็บ state แยกตารางเดียวกับรูปแบบ community_state
const submissionRoom = createSubmissionRoom();
const payoutLedger = createPayoutLedger();
try {
  store.db.exec("CREATE TABLE IF NOT EXISTS creator_os_state (id INTEGER PRIMARY KEY CHECK (id = 1), state_json TEXT NOT NULL, updated_at TEXT NOT NULL)");
  const savedCreatorOs = store.db.prepare('SELECT state_json FROM creator_os_state WHERE id = 1').get();
  if (savedCreatorOs?.state_json) {
    const parsed = JSON.parse(savedCreatorOs.state_json);
    if (parsed.submissions) submissionRoom.importState(parsed.submissions);
    if (parsed.payout) payoutLedger.importState(parsed.payout);
  }
} catch {}
function persistCreatorOs() {
  try {
    store.db.prepare("INSERT INTO creator_os_state (id, state_json, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at")
      .run(JSON.stringify({ submissions: submissionRoom.exportState(), payout: payoutLedger.exportState() }), new Date().toISOString());
    return true;
  } catch { return false; }
}

// ไฟล์ปลดล็อกแอดมินอยู่โฟลเดอร์ข้อมูลเดียวกับร้านเสมอ เดิมค้างที่
// โฟลเดอร์ตั้งต้นของบอท ตั้งโฟลเดอร์ข้อมูลถาวรแล้วสองชุดแยกกัน
// คัดลอกไฟล์เดิมตามไปครั้งเดียวถ้าปลายทางยังไม่มี ไม่ลบต้นฉบับ
try {
  const legacyAuthPath = path.join(BOT_DATA_DIR, '.admin.json');
  const authPath = path.join(STORE_DATA_DIR, '.admin.json');
  if (legacyAuthPath !== authPath && fs.existsSync(legacyAuthPath) && !fs.existsSync(authPath)) {
    fs.mkdirSync(STORE_DATA_DIR, { recursive: true });
    fs.copyFileSync(legacyAuthPath, authPath);
  }
} catch {}
const auth = createAuthManager(
  STORE_DATA_DIR,
  () => store.sanitizeBotConfig(store.readBotConfigRaw()).AdminID,
  (discordUserId) => store.getStaffRecord(discordUserId)
);
const bot = createBotManager(BOT_DIR, store);
// เซิร์ฟเวอร์โดนปิดตอนเผยแพร่รุ่นใหม่ ต้องปิดบอทลูกตามทันที
// เดิมไม่มีตัวดักสัญญาณปิดเลย บอทเก่าค้างออนไลน์แย่งตอบปุ่มกับตัวใหม่
// แผงหลักเลยเห็นค่าชุดเก่า ทั้งที่เว็บเป็นรุ่นใหม่แล้ว
let httpServer = null;
let shuttingDown = false;
async function shutdownServer(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ได้รับ ${signal} ปิดบอทลูกแล้วปิดเซิร์ฟเวอร์`);
  try { await bot.stop(); } catch {}
  try { httpServer?.close(); } catch {}
  setTimeout(() => process.exit(0), 500).unref?.();
  process.exitCode = 0;
}
process.on('SIGTERM', () => { void shutdownServer('SIGTERM'); });
process.on('SIGINT', () => { void shutdownServer('SIGINT'); });
// preview ลบห้อง/ยศเก็บในโปรเซสเว็บ ออกรหัสยืนยันผูกคนขอไว้ 5 นาที
const guildCleanup = createGuildCleanupService();
bot.setAiQuotaManager(aiQuota);
bot.setOrderFinalizer(orderFinalizer);
// meovv AI แกนเดียวเว็บ↔บอท: identity Discord/session เดิม โควตารายวัน
// บทสนทนา/ความจำใน SQLite ชุดเดียวกัน บอท /ai ใช้ instance นี้ผ่าน RPC
const meovvAi = createMeovvAiService({
  db: store.db,
  router: aiRouter,
  quotaManager: aiQuota,
  env: process.env
});
if (typeof bot.setMeovvAiService === 'function') bot.setMeovvAiService(meovvAi);
if (typeof bot.setAntiRaidService === 'function') bot.setAntiRaidService(antiRaid);
if (typeof bot.setAiSupportService === 'function') bot.setAiSupportService(aiSupport);

function auditFromReq(req, action, targetType, targetId, summary) {
  try {
    const actor = req.adminActor || auth.getActorInfo(req);
    const sid = req.cookies?.[SESSION_COOKIE_NAME];
    const sessionUser = getDiscordSession(sid)?.user || null;
    const identity = actorAuditIdentity(actor, sessionUser);
    store.recordAuditLog({
      ...identity,
      action,
      targetType,
      targetId: String(targetId || ''),
      summary
    });
  } catch {}
}

function auditEvent(identity, action, targetType, targetId, summary) {
  try {
    store.recordAuditLog({
      actorId: String(identity?.actorId || ''),
      actorTag: String(identity?.actorTag || identity?.actorUsername || identity?.actorId || 'unknown'),
      actorRole: String(identity?.role || identity?.actorRole || 'owner'),
      action,
      targetType,
      targetId: String(targetId || ''),
      summary
    });
  } catch {}
}

function isShopOwner(req) {
  const actor = auth.getActorInfo(req);
  return Boolean(actor.authenticated && actor.isOwner);
}

// เบอร์รับเงินบน API สาธารณะและฝั่งลูกค้า: ใช้ publicReceiverPhoneInfo ปิดบังเสมอ
// ไม่ว่าใครล็อกอินอยู่ เบอร์เต็มเห็นเฉพาะหน้าแอดมินเจ้าของร้าน/แอดมินเซิร์ฟเท่านั้น

// เช็กออเดอร์รหัสสั้น: rate limit + ต้องมี รหัสลับใบเสร็จ (หรือเจ้าของออเดอร์/
// เจ้าของร้านที่ล็อกอินตรง) ไม่หลุดข้อมูลลูกค้า และไม่บอกว่าออเดอร์มีอยู่จริงไหม
// เมื่อ secret ไม่ตรง/ไม่พบออเดอร์ (ตอบข้อความเดียวกัน)
function guardOrderLookup(req, res, rawRef, secret, sessionUserId) {
  const ref = String(rawRef || '').trim().toUpperCase();
  const key = `order-lookup:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
  const actor = auth.getActorInfo(req);
  const order = store.getOrderRaw ? store.getOrderRaw(ref) : null;
  if (actor.authenticated && actor.isOwner) {
    const rate = adminGuard.orderLookup.check(key);
    if (rate.locked || rate.allowed === false) {
      res.status(429).json({ ok: false, error: 'เช็กออเดอร์ถี่เกินไป รอแป๊บแล้วลองใหม่', retryAfterMs: rate.retryAfterMs || 0 });
      return null;
    }
    if (!order) {
      res.status(404).json({ ok: false, error: 'ไม่พบออเดอร์นี้ หรือรหัสลับใบเสร็จไม่ถูกต้อง' });
      return null;
    }
    return order;
  }
  const decision = adminGuard.attemptOrderLookup(key, {
    code: ref,
    receiptSecret: secret || '',
    order,
    actorDiscordId: sessionUserId || '',
    // เจ้าของใบคือผู้ซื้อ หรือผู้รับของขวัญ เช็กเองได้โดยไม่ต้องใส่รหัสลับ
    ownerDiscordId: order && sessionUserId && (
      String(order.discordUserId || '') === String(sessionUserId)
      || String(order.giftDiscordId || '') === String(sessionUserId)
    ) ? String(sessionUserId) : undefined
  }, { ip: req.ip || '' });
  if (!decision.ok) {
    if (decision.code === 'rate_limited') {
      res.status(429).json({ ok: false, error: decision.reason, retryAfterMs: decision.retryAfterMs || 0 });
    } else if (decision.code === 'secret_required') {
      res.status(401).json({ ok: false, error: 'ใบนี้ต้องใส่รหัสลับใบเสร็จ หรือเข้าสู่ระบบด้วยบัญชี Discord ที่สั่งซื้อก่อน ถึงจะเช็กได้' });
    } else if (decision.code === 'invalid_code') {
      res.status(400).json({ ok: false, error: decision.reason });
    } else {
      // not_found / secret_mismatch ตอบเหมือนกันเป๊ะ กันไล่เดารหัสออเดอร์
      res.status(404).json({ ok: false, error: 'ไม่พบออเดอร์นี้ หรือรหัสลับใบเสร็จไม่ถูกต้อง' });
    }
    return null;
  }
  return order;
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));
// ข้อมูลที่ส่งมาพังหรือใหญ่เกิน ต้องตอบ JSON ภาษาไทย ไม่ใช่หน้า Error อังกฤษของ Express
app.use((err, _req, res, next) => {
  if (!err) return next();
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ ok: false, error: 'ข้อมูลที่ส่งมาใหญ่เกินไป ลองลดขนาดแล้วส่งใหม่' });
  }
  if (err instanceof SyntaxError || err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, error: 'ข้อมูลที่ส่งมาอ่านไม่ออก ลองส่งใหม่อีกครั้ง' });
  }
  return next(err);
});
app.use(cookieParser());
app.use(applySecurityHeaders);

// CSRF Origin protection for cookie-authenticated mutations on admin/bot/meovv-ai endpoints
app.use(['/api/admin', '/api/bot', '/api/meovv-ai'], (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers.cookie && !isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin (CSRF protection)' });
  }
  return next();
});

function assertNotStoreBanned(discordUserId) {
  const uid = String(discordUserId || '').trim();
  if (!isValidDiscordId(uid)) return null;
  const ban = adminUpgrade.getStoreBan(uid);
  if (ban) {
    return `บัญชีนี้ถูกระงับการใช้งานร้านค้าชั่วคราว${ban.reason ? `: ${ban.reason}` : ''}`;
  }
  return null;
}

// ห้องแจ้งเตือนแอดมินต้องมีเองอัตโนมัติ: ใช้ห้องที่ตั้งไว้ก่อน
// ไม่มีก็ให้บอทสร้าง/ใช้ห้องเดิมในเซิร์ฟที่ตั้งค่าไว้ ไม่รอแอดมินกรอกเอง
async function resolveAdminAlertChannel() {
  const cfgCh = String(store.sanitizeBotConfig(store.readBotConfigRaw())?.Channel_Order_Admin || '').replace(/[^0-9]/g, '');
  if (isValidDiscordId(cfgCh)) return cfgCh;
  try {
    const row = store.db.prepare(
      "SELECT guild_id, payment_log_channel_id FROM guild_settings WHERE payment_log_channel_id GLOB '[0-9]*' ORDER BY updated_at DESC LIMIT 1"
    ).get();
    if (isValidDiscordId(String(row?.payment_log_channel_id || ''))) return String(row.payment_log_channel_id);
    const guildRow = row || store.db.prepare('SELECT guild_id FROM guild_settings ORDER BY updated_at DESC LIMIT 1').get();
    if (guildRow?.guild_id && bot.runtime.running) {
      const ensured = await bot.ensureAdminAlertChannel(guildRow.guild_id, 'sales-report').catch(() => null);
      if (isValidDiscordId(String(ensured?.channelId || ''))) return String(ensured.channelId);
    }
  } catch {}
  return '';
}

let lastLowStockAlertAt = 0;
async function sendLowStockAlertIfNeeded(force = false) {
  const now = Date.now();
  if (!force && now - lastLowStockAlertAt < 6 * 60 * 60 * 1000) return { ok: true, skipped: true };
  const q = adminUpgrade.buildActionQueue(store, LOW_STOCK_THRESHOLD);
  if (!q.outOfStock && !q.lowStock) return { ok: true, skipped: true, outOfStock: 0, lowStock: 0 };
  const announceCh = await resolveAdminAlertChannel();
  if (!isValidDiscordId(announceCh) || !bot.runtime.running) {
    return { ok: false, error: 'ตั้งห้องแจ้งเตือนแอดมินอัตโนมัติไม่สำเร็จ หรือบอทออฟไลน์', queue: q };
  }
  const lines = [
    ...q.outOfStockItems.map(i => `🔴 **หมดสต็อก:** ${i.title} (เหลือ 0)`),
    ...q.lowStockItems.map(i => `🟡 **ใกล้หมด:** ${i.title} (เหลือ ${i.qty})`)
  ].slice(0, 15);
  const res = await bot.sendEmbedToChannel(announceCh, [{
    color: q.outOfStock ? 0xef4444 : 0xf59e0b,
    title: '⚠️ แจ้งเตือนสต็อกสินค้า',
    description: lines.join('\n') || 'ตรวจสอบสต็อกสินค้าหน้าร้าน',
    timestamp: new Date().toISOString()
  }]).catch(() => null);
  if (res?.ok) {
    lastLowStockAlertAt = now;
    return { ok: true, sent: true, outOfStock: q.outOfStock, lowStock: q.lowStock };
  }
  return { ok: false, error: 'ส่งแจ้งเตือนเข้าห้องแอดมินไม่สำเร็จ' };
}

// ข้อมูลกลับไปจ่ายใบเดิม แนบไปกับทุกทางเช็กออเดอร์ หน้าเว็บจะได้โชว์
// ปุ่มจ่ายต่อพร้อมยอดค้างและลิงก์ที่เปิดใบนี้ตรง ๆ เลขในลิงก์เป็นเลขเดียว
// กับที่แอดมินเห็น เบอร์รับเงินปิดบางส่วนเสมอ ไม่ส่งเบอร์เต็มฝั่งลูกค้า
function orderPayInfo(order) {
  const info = publicReceiverPhoneInfo(resolveOrderWalletPhone(order), {
    guild: order?.source === 'guild_role'
  });
  return {
    payable: isPayableOrder(order),
    dueAmount: orderDueAmount(order),
    payPath: orderPayPath(order?.ref),
    // เส้นตายจ่ายใบจริงทุกทางเช็ก/สร้าง/ประวัติ หน้าเว็บโชว์วันเวลาไทย
    // กับเวลาเหลือจากค่านี้ ใบจำลอง/จ่ายบางส่วน/ส่งสลิปแล้วเป็นค่าว่าง
    paymentDeadlineAt: paymentDeadlineAt(order),
    payoutConfigured: info.payoutConfigured,
    walletPhoneMasked: info.walletPhoneMasked
  };
}

// สรุปสิทธิ์หลังซื้อแนบไปกับออเดอร์ทุกทางที่ลูกค้าเห็น (หลังจ่าย ประวัติ เช็กออเดอร์)
// แพ็ก 199/499 เดิมโชว์แค่ "เปิดสิทธิ์บริการสำเร็จ" ลูกค้าไม่รู้ว่าได้อะไร เซิร์ฟไหน
// โทเคนเหลือเท่าไหร่ ตัวเลขโทเคนเป็นโควตาปัจจุบันของเซิร์ฟนั้น ไม่ใช่ยอดตอนซื้อ
// อ่านอย่างเดียว ไม่เปิดสิทธิ์ซ้ำและไม่แตะเงิน
function entitlementForOrder(order, session = null) {
  try {
    if (!order?.ref) return null;
    const guildId = extractGuildIdFromOrder(order);
    let grantState = '';
    try {
      const row = store.db
        .prepare("SELECT state FROM order_entitlement_grants WHERE order_ref = ? AND kind = 'ai_pack' ORDER BY updated_at DESC LIMIT 1")
        .get(String(order.ref));
      grantState = String(row?.state || '');
    } catch {}
    const guildName =
      (Array.isArray(bot.runtime?.guilds) ? bot.runtime.guilds : []).find(g => String(g.id) === guildId)?.name ||
      (Array.isArray(session?.guilds) ? session.guilds : []).find(g => String(g.id) === guildId)?.name ||
      '';
    const botGuilds = Array.isArray(bot.runtime?.guilds) ? bot.runtime.guilds : [];
    return buildEntitlementView(order, {
      quota: guildId ? aiQuota.getQuota(guildId) : null,
      grantState,
      guildName,
      // บอทออฟไลน์/ยังไม่รู้รายชื่อเซิร์ฟ = ไม่ตัดสินว่าบอทไม่อยู่ กันเตือนผิด
      botPresent: guildId && bot.runtime?.running && botGuilds.length
        ? botGuilds.some(g => String(g.id) === guildId)
        : null,
      planInfo: order.planInfo || null
    });
  } catch {
    return null;
  }
}

app.get('/api/store/orders/:ref/timeline', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const secret = String(req.query.secret || req.get('x-order-secret') || '');
  const order = guardOrderLookup(req, res, req.params.ref, secret, session?.user?.id || '');
  if (!order) return;
  res.json({
    ok: true,
    authorized: true,
    order: {
      ref: order.ref,
      title: order.title,
      category: order.category,
      source: order.source || '',
      guildId: order.guildId || '',
      price: Number(order.price || 0),
      paidAmount: Number(order.paidAmount || 0),
      paymentPlan: order.paymentPlan || 'full',
      depositPaid: Boolean(order.depositPaid),
      status: order.status,
      serviceStatus: order.serviceStatus || '',
      createdAt: order.createdAt,
      ...orderPayInfo(order)
    },
    timeline: buildOrderTimelineSteps(order)
  });
});

app.get('/api/store/xp-rewards', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const uid = session?.user?.id || '';
  const bal = uid ? getUserAvailableXp(store.db, uid) : { totalXp: 0, spentXp: 0, availableXp: 0 };
  res.json({ ok: true, authenticated: Boolean(uid), ...bal, tiers: XP_COUPON_TIERS });
});

app.post('/api/store/xp-redeem', aiLimiter, (req, res) => {
  if (!isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบด้วย Discord ก่อนแลกคูปอง' });
  }
  const banMsg = assertNotStoreBanned(session.user.id);
  if (banMsg) return res.status(403).json({ ok: false, error: banMsg });
  try {
    const out = redeemXpTier(store.db, session.user.id, String(req.body?.tierId || ''));
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// เกมการ์ดลูมาดริฟต์หน้าเว็บ (/activity): ข้อมูลชุดเดียวกับคำสั่งบอท ใช้ store SQLite
// ไฟล์เดียวกัน (WAL ข้ามโปรเซส) ล็อกอินด้วย session Discord เดิมของเว็บ
// เปิด store แบบ lazy ครั้งแรกที่มีคนเล่น เปิดไม่สำเร็จตอบ 503 ชัด ๆ ไม่ล้มทั้งเว็บ
// เปิดพลาดชั่วคราวไม่ปิดค้างจนรีสตาร์ท รอสิบห้าวินาทีแล้วลองใหม่เอง
// แบบเดียวกับฝั่งบอท (bot/XM_SYSTEM/CatCards.js)
let catGameApi = null;
let catGameApiError = null;
let catGameApiRetryAt = 0;
function getCatGameApi() {
  if (catGameApi) return catGameApi;
  if (catGameApiError && Date.now() < catGameApiRetryAt) return null;
  try {
    // เส้นทางสัมพัทธ์ยึดรากโปรเจกต์ ไม่ยึด cwd ให้ตรงกับฝั่งบอทเสมอ
    const dataDir = resolveCatCardDataDir({
      configured: process.env.MEOVV_XM_DATA_DIR,
      baseDir: __dirname,
      fallbackDir: BOT_DATA_DIR
    });
    // ไฟล์สถานะกิจกรรมต้องไฟล์เดียวกับที่บอทเขียน ค่าสัมพัทธ์ยึดราก
    // โปรเจกต์ ไม่ยึดโฟลเดอร์ทำงาน ไม่งั้นสองฝั่งอ่านคนละไฟล์เงียบ ๆ
    const activityStatePath = resolveCatCardDataDir({
      configured: process.env.CAT_ACTIVITY_STATE_PATH,
      baseDir: __dirname,
      fallbackDir: path.join(dataDir, 'cat_activity.json')
    });
    const catStore = createCatCardStore({
      dbPath: path.join(dataDir, 'cat_cards.db'),
      jsonPath: path.join(dataDir, 'cat_cards.json')
    });
    catStore.healthCheck();
    if (catStore.openReport?.backupPath) {
      console.warn(`[CatActivityWeb] ⚠️ ไฟล์ cat_cards.db เดิมไม่ใช่ฐานข้อมูล SQLite ย้ายเก็บไว้ที่ ${catStore.openReport.backupPath} แล้วเปิดฐานใหม่ให้ กู้ข้อมูลผู้เล่นเดิมได้ ${catStore.openReport.recoveredPlayers || 0} คน ไฟล์เดิมยังอยู่ครบไม่ถูกลบ`);
    }
    catGameApi = createCatGameApi({
      store: catStore,
      readActivityState: () => {
        try { return JSON.parse(fs.readFileSync(activityStatePath, 'utf8')); } catch { return null; }
      }
    });
    catGameApiError = null;
    catGameApiRetryAt = 0;
  } catch (err) {
    catGameApi = null;
    catGameApiError = err;
    catGameApiRetryAt = Date.now() + 15000;
    console.error(`[CatActivityWeb] เปิดฐานข้อมูลการ์ดไม่สำเร็จ จะลองใหม่เองใน 15 วินาที: ${err.message}`);
  }
  return catGameApi;
}

function catGameUser(req, res) {
  const session = getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME]);
  if (!session?.user?.id) {
    res.status(401).json({ ok: false, error: 'เข้าสู่ระบบด้วย Discord ก่อน แล้วค่อยมาเปิดซองกัน' });
    return null;
  }
  return session.user;
}

function catGameReply(res, out) {
  if (!out) return res.status(503).json({ ok: false, error: 'เกมการ์ดลูมาดริฟต์ปิดชั่วคราว (ฐานข้อมูลการ์ดเปิดไม่สำเร็จ) ลองเล่นผ่านคำสั่งบอทใน Discord แทนก่อนนะ' });
  return res.status(out.ok ? 200 : 400).json(out);
}

app.get('/api/activity/state', catGameLimiter, (req, res) => {
  const user = catGameUser(req, res);
  if (!user) return;
  catGameReply(res, getCatGameApi()?.getState(user));
});

for (const [route, action] of [
  ['/api/activity/pack', (api, user, body) => api.openPack(user, { pullId: body?.pullId })],
  ['/api/activity/daily', (api, user) => api.claimDaily(user)],
  ['/api/activity/wishlist', (api, user, body) => api.toggleWishlist(user, { cardId: body?.cardId })]
]) {
  app.post(route, catGameLimiter, (req, res) => {
    if (!isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
      return res.status(403).json({ ok: false, error: 'Forbidden origin' });
    }
    const user = catGameUser(req, res);
    if (!user) return;
    const api = getCatGameApi();
    catGameReply(res, api ? action(api, user, req.body) : null);
  });
}

async function sendDailySalesReportIfNeeded(force = false) {
  const todayKey = getBangkokDateKey();
  const lastKey = adminUpgrade.getMetaValue('last_daily_report_date');
  if (!force && lastKey === todayKey) return { ok: true, skipped: true };
  if (!force) {
    const bkkHour = new Date(Date.now() + 7 * 60 * 60 * 1000).getUTCHours();
    if (bkkHour < 8) return { ok: true, skipped: true };
  }
  const announceCh = await resolveAdminAlertChannel();
  if (!isValidDiscordId(announceCh) || !bot.runtime.running) {
    return { ok: false, error: 'ตั้งห้องแจ้งเตือนแอดมินอัตโนมัติไม่สำเร็จ หรือบอทออฟไลน์' };
  }
  const orders = store.readWebOrders ? store.readWebOrders() : [];
  const summary = buildDailySalesSummary(orders, todayKey);
  const embed = buildDailySalesEmbed(summary);
  const res = await bot.sendEmbedToChannel(announceCh, [embed]).catch(() => null);
  if (res?.ok) {
    adminUpgrade.setMetaValue('last_daily_report_date', todayKey);
    return { ok: true, sent: true, summary };
  }
  return { ok: false, error: 'ส่งรายงานยอดขายเข้า Discord ไม่สำเร็จ' };
}

app.get('/api/version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, ...getSystemVersionInfo() });
});

// ตรวจสายที่ลูกค้าใช้จริง ไม่ใช่แค่ฐานข้อมูลตอบได้: ไฟล์หน้าเว็บ/ตะกร้า
// หลังเผยแพร่ แคตตาล็อก คูปอง ตารางกระเป๋า/เช็กอิน และการ์ดสมาชิก
// ผลตรวจพักไว้ 10 วินาที หน้าสถานะกดรัวก็ไม่ต้องสแกนไฟล์ซ้ำทุกครั้ง
let realHealthCache = { at: 0, checks: [] };
function computeRealHealthChecks() {
  if (Date.now() - realHealthCache.at < 10_000 && realHealthCache.checks.length) {
    return realHealthCache.checks;
  }
  const checks = [];
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.join(__dirname, 'dist');
  const distIndex = path.join(distDir, 'index.html');
  if (isProd) {
    let missingAssets = [];
    try {
      const html = fs.readFileSync(distIndex, 'utf8');
      const refs = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(m => m[1]);
      missingAssets = refs.filter(ref => !fs.existsSync(path.join(distDir, ref.replace(/^\//, ''))));
      if (!refs.length) missingAssets = ['index.html ไม่ชี้ไฟล์แอปเลย'];
    } catch {
      missingAssets = ['ไม่พบ dist/index.html'];
    }
    checks.push(missingAssets.length
      ? { id: 'web', labelTh: 'เว็บไซต์และร้านค้า', status: 'outage', noteTh: 'ไฟล์หน้าเว็บรุ่นปัจจุบันไม่ครบ ลองรีเฟรชอีกครั้ง ทีมงานกำลังตรวจการเผยแพร่' }
      : { id: 'web', labelTh: 'เว็บไซต์และร้านค้า', status: 'operational', noteTh: 'ทำงานปกติ' });

    let assetNames = [];
    try { assetNames = fs.readdirSync(path.join(distDir, 'assets')); } catch {}
    const missingChunks = ['CartDrawer-', 'CheckoutModal-', 'MemberCardModal-']
      .filter(prefix => !assetNames.some(name => name.startsWith(prefix) && name.endsWith('.js')));
    if (missingChunks.length) {
      checks.push({
        id: 'cart', labelTh: 'ตะกร้าและหน้าชำระเงิน', status: 'outage',
        noteTh: 'ไฟล์ตะกร้า/ชำระเงิน/การ์ดสมาชิกของรุ่นปัจจุบันไม่ครบ เปิดตะกร้าไม่ได้ชั่วคราว'
      });
    }
  }
  try {
    const products = store.listPublicStock();
    store.previewCoupon({ code: '', price: 0 });
    store.db.prepare('SELECT COUNT(*) AS cnt FROM order_creation_keys').get();
    if (!checks.some(c => c.id === 'cart')) {
      checks.push(Array.isArray(products) && products.length
        ? { id: 'cart', labelTh: 'ตะกร้าและหน้าชำระเงิน', status: 'operational', noteTh: 'ทำงานปกติ' }
        : { id: 'cart', labelTh: 'ตะกร้าและหน้าชำระเงิน', status: 'degraded', noteTh: 'แคตตาล็อกสินค้าว่างอยู่ สั่งซื้อไม่ได้ตอนนี้' });
    }
  } catch {
    checks.push({ id: 'cart', labelTh: 'ตะกร้าและหน้าชำระเงิน', status: 'outage', noteTh: 'โหลดแคตตาล็อกหรือตรวจคูปองไม่ได้ชั่วคราว' });
  }
  try {
    store.db.prepare('SELECT COUNT(*) AS cnt FROM wallet_transactions').get();
    store.db.prepare('SELECT COUNT(*) AS cnt FROM user_checkins').get();
    store.db.prepare('SELECT COUNT(*) AS cnt FROM web_orders').get();
    checks.push({ id: 'memberCard', labelTh: 'การ์ดสมาชิก กระเป๋า และเช็กอิน', status: 'operational', noteTh: 'ทำงานปกติ' });
  } catch {
    checks.push({ id: 'memberCard', labelTh: 'การ์ดสมาชิก กระเป๋า และเช็กอิน', status: 'outage', noteTh: 'อ่านกระเป๋า ประวัติเช็กอิน หรือออเดอร์ของสมาชิกไม่ได้ชั่วคราว' });
  }
  // ต้องลองเปิดและอ่านฐานข้อมูลการ์ดจริงตรงนี้ทุกครั้ง ไม่งั้นถ้ายังไม่มี
  // ใครเล่นหน้าเว็บ หน้าสถานะจะบอกปกติทั้งที่คำสั่งบอทเปิดฐานไม่ได้
  // และต้องมีบรรทัดเกมการ์ดเสมอ เปิดได้บอกปกติ เปิดไม่ได้บอกปิดชั่วคราว
  // ไม่เงียบหายไปจากรายการ (getCatGameApi พักรอบลองใหม่ไว้สิบห้าวินาที)
  const catApi = getCatGameApi();
  let cardsOk = false;
  try {
    cardsOk = catApi?.healthCheck?.().ok === true;
  } catch {
    cardsOk = false;
  }
  if (cardsOk) {
    checks.push({ id: 'cards', labelTh: 'เกมการ์ดลูมาดริฟต์', status: 'operational', noteTh: 'ทำงานปกติ' });
  } else {
    if (catApi) {
      // ตัวที่เปิดค้างไว้ใช้ต่อไม่ได้แล้ว ทิ้งแคชให้รอบถัดไปลองเปิดใหม่เอง
      catGameApi = null;
      catGameApiError = new Error('ฐานข้อมูลการ์ดที่เปิดอยู่ใช้ต่อไม่ได้');
      catGameApiRetryAt = 0;
    }
    checks.push({ id: 'cards', labelTh: 'เกมการ์ดลูมาดริฟต์', status: 'degraded', noteTh: 'ฐานข้อมูลการ์ดเปิดไม่สำเร็จ ระบบการ์ดปิดชั่วคราว ระบบอื่นยังใช้ได้ปกติ' });
  }
  try {
    const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
    if (!publicReceiverPhoneInfo(cfg.WalletPhone).payoutConfigured) {
      checks.push({
        id: 'payments', labelTh: 'ชำระเงิน PromptPay/TrueMoney', status: 'degraded',
        noteTh: 'ร้านยังไม่ได้ตั้งเบอร์รับเงิน จ่ายพร้อมเพย์/ซองอั่งเปาไม่ได้ตอนนี้ หักยอดกระเป๋าในเว็บยังใช้ได้'
      });
    }
  } catch {}
  realHealthCache = { at: Date.now(), checks };
  return checks;
}

function currentPublicStatus() {
  let dbOk = false;
  try { store.db.prepare('SELECT 1').get(); dbOk = true; } catch {}
  const botStatusNow = bot.getBotStatus();
  const base = buildPublicStatus({
    dbOk,
    botRunning: botStatusNow.online,
    botNoteTh: botStatusNow.messageTh,
    aiConfigured: aiRouter.getStatus().configured,
    ledgerMode: ledgerPromotion.getMode().mode
  });
  return { dbOk, status: mergeRealHealthChecks(base, computeRealHealthChecks()) };
}

app.get('/api/status', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  // รุ่นเว็บ รุ่นบอทตัวที่ตอบ และรหัสเครื่อง ชุดเดียวกับที่แผงหลักโชว์
  // หน้า /status เทียบได้เลยว่าเว็บกับบอทตรงรุ่นกันไหม มีบอทตัวเก่า
  // ค้างอยู่หรือเปล่า รหัสเครื่องเป็นเลขสั้นประจำรอบเริ่มบอท ไม่ใช่รหัสลับ
  // อ่านเจ้าของสิทธิ์ตอบปุ่มสดจากฐานกลางทุกครั้งที่โหลด ไม่ใช้ภาพจำ
  // รหัสเครื่องที่โชว์คือตัวที่ตอบจริงตัวเดียวกับแผงหลักใน Discord
  // เลขเครื่องเว็บนี้แยกส่งไปต่างหาก ไม่ให้สองเลขปนกันจนดูเหมือน
  // รหัสเปลี่ยนทุกโหลดทั้งที่ตัวที่ตอบยังเป็นตัวเดิม
  // เวลาเริ่มโปรเซสของตัวที่ตอบกับเวลาเซิร์ฟเวอร์ตอนตอบ ส่งไปด้วย
  // เครื่องเก่าคนละฐานใช้ตัดสินว่าตัวบนโดเมนหลักใหม่กว่าและข้อมูลสด
  // จริงไหม ข้อมูลเก่าหรือแคชจะได้ไม่ฆ่าตัวที่กำลังตอบอยู่
  const identity = bot.getRuntimeIdentity();
  const botVersion = identity.answeringVersion || null;
  res.json({
    ok: true,
    status: currentPublicStatus().status,
    runtime: {
      appVersion: APP_VERSION,
      botVersion,
      instanceId: identity.answeringInstanceId || null,
      answeringInstanceId: identity.answeringInstanceId || null,
      ownInstanceId: identity.ownInstanceId || null,
      versionMatch: botVersion ? botVersion === APP_VERSION : null,
      leaseOwner: identity.leaseOwner,
      leaseHolderInstanceId: identity.leaseHolderInstanceId || null,
      leaseHolderVersion: identity.leaseHolderVersion || null,
      leaseFresh: identity.leaseFresh,
      leaseKnown: identity.leaseKnown,
      leaseHeartbeatAtMs: identity.leaseHeartbeatAtMs || null,
      answeringStartedAtMs: identity.answeringStartedAtMs || null,
      ownStartedAtMs: identity.ownStartedAtMs || null,
      canonicalYielded: identity.canonicalYielded,
      serverTimeMs: Date.now(),
      botOnline: identity.answeringOnline
    }
  });
});
app.get('/api/admin/ledger', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !(actor.isOwner || actor.permissions.length)) return res.status(401).json({ ok: false, error: 'ต้องปลดล็อกแอดมินก่อน' });
  res.json({ ok: true, ledger: ledgerPromotion.status() });
});
app.post('/api/admin/ledger/shadow-run', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !actor.isOwner) return res.status(401).json({ ok: false, error: 'เฉพาะเจ้าของร้านเท่านั้น' });
  const result = ledgerPromotion.recordShadowRun({
    source: String(req.body?.source || 'rust-shadow'),
    matched: Number(req.body?.matched) || 0,
    mismatched: Number(req.body?.mismatched) || 0,
    totalAbsDiffSatang: Number(req.body?.totalAbsDiffSatang) || 0
  });
  res.json({ ok: true, ...result, ledger: ledgerPromotion.status() });
});
app.post('/api/admin/ledger/mode', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !actor.isOwner) return res.status(401).json({ ok: false, error: 'เฉพาะเจ้าของร้านเท่านั้น' });
  const result = ledgerPromotion.setMode(String(req.body?.mode || ''), {
    decidedBy: String(actor.actorId || 'owner'),
    reason: String(req.body?.reason || ''),
    force: req.body?.force === true
  });
  if (!result.ok) return res.status(400).json({ ok: false, error: result.reasonTh, code: result.code, verdict: result.verdict || null });
  auditFromReq(req, 'ledger_mode', 'ledger', result.mode.mode, `เปลี่ยนโหมด ledger เป็น ${result.mode.mode}`);
  res.json({ ok: true, ...result });
});

app.get('/sitemap.xml', (_req, res) => {
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  const baseUrl = resolvePublicBaseUrl();
  res.send(appendSeoEntriesToSitemapXml(buildSitemap({
    baseUrl,
    products: store.listPublicStock()
  }), baseUrl));
});
app.get('/robots.txt', (_req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(buildRobotsTxt({
    baseUrl: resolvePublicBaseUrl()
  }));
});
app.post('/api/analytics/event', analyticsLimiter, (req, res) => {
  const session = getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME]);
  // หน้าเว็บส่งได้เฉพาะดูสินค้า/ใส่ตะกร้า ขั้นเงิน (สร้างออเดอร์ จ่าย ได้สิทธิ์)
  // เซิร์ฟเวอร์บันทึกเองจากออเดอร์จริง ใครส่งขั้นเงินมาจากเบราว์เซอร์ก็ปั่นตัวเลขไม่ได้
  const step = String(req.body?.step || '');
  if (!['view_product', 'add_cart'].includes(step)) {
    return res.status(400).json({ ok: false, error: 'ขั้นเหตุการณ์นี้หน้าเว็บส่งไม่ได้' });
  }
  const ref = String(req.body?.ref || '').trim();
  // ใส่ตะกร้าจากหน้ารวมโดยไม่เปิดรายละเอียดก็แปลว่าเห็นสินค้าแล้ว
  // ตัวบันทึกเส้นทางเติมขั้นดูสินค้าให้ ตัวเลขไม่ย้อนขั้น
  const result = analytics.recordShopJourneyStep({
    channel: 'web',
    step,
    actorId: session?.user?.id || String(req.body?.deviceId || '').slice(0, 128),
    ref: /^[A-Za-z0-9_-]{1,80}$/.test(ref) ? ref : ''
  });
  if (!result.ok) return res.status(400).json({ ok: false, error: result.reasonTh });
  res.json({ ok: true });
});
app.get('/api/admin/analytics-ops', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !(actor.isOwner || actor.permissions.length)) return res.status(401).json({ ok: false, error: 'ต้องปลดล็อกแอดมินก่อน' });
  const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
  res.json({ ok: true, analytics: analytics.summary({ sinceMs: Date.now() - days * 86_400_000 }) });
});
app.get('/api/discovery/products', (_req, res) => {
  const baseUrl = resolvePublicBaseUrl();
  res.json({
    ok: true,
    products: store.listPublicStock().map(product => productJsonLd({ baseUrl, product }))
  });
});

function adminExceptionCenter() {
  const orders = store.readWebOrders();
  const stock = store.listAdminStock ? store.listAdminStock() : [];
  return buildExceptionCenter({
    payoutPlan: payoutZeroBacklogPlan(payoutLedger.exportState().payouts),
    reconciliation: checkoutTrust.reconcile(orders),
    refundCases: checkoutTrust.listRefundCases({ limit: 100 }),
    orders,
    aiProviders: aiRouter.getStatus().providers,
    ledger: ledgerPromotion.status(),
    lowStock: stock.filter(item => !item.unlimited && Number(item.availableCount ?? item.qty ?? 99) <= LOW_STOCK_THRESHOLD)
  });
}
app.get('/api/admin/exceptions', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !(actor.isOwner || actor.permissions.length)) return res.status(401).json({ ok: false, error: 'ต้องปลดล็อกแอดมินก่อน' });
  res.json({
    ok: true,
    exceptions: adminExceptionCenter(),
    aiDashboard: aiProviderDashboard({ routerStatus: aiRouter.getStatus() }),
    analytics: analytics.summary({ sinceMs: Date.now() - 30 * 86_400_000 })
  });
});
app.get('/api/admin/export/exceptions.csv', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !(actor.isOwner || actor.permissions.length)) return res.status(401).json({ ok: false, error: 'ต้องปลดล็อกแอดมินก่อน' });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="meovv-exceptions.csv"');
  res.send(safeCsv(adminExceptionCenter().items, ['severity', 'kind', 'titleTh', 'detailTh', 'ref']));
});


// รอบหก: เริ่มร้านใน 3 นาที หน้าร้านสาธารณะ ตัวเลขจริง ซัพพอร์ต กัน raid หน้า SEO
app.get('/api/onboarding/templates', (_req, res) => {
  res.json({ ok: true, templates: listTemplates() });
});
app.post('/api/onboarding/blueprint', aiLimiter, (req, res) => {
  const sentence = String(req.body?.sentence || '').trim();
  if (!sentence) {
    return res.status(400).json({ ok: false, error: 'พิมพ์ประโยคเดียวก่อน เช่น ทำเซิร์ฟร้านขายของมีห้องรีวิว' });
  }
  try {
    const blueprint = blueprintFromSentence(sentence);
    res.json({ ok: true, blueprint });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});
app.post('/api/onboarding/demo', aiLimiter, (req, res) => {
  try {
    const action = req.body?.action && typeof req.body.action === 'object' ? req.body.action : { type: 'reset' };
    const state = req.body?.state && typeof req.body.state === 'object' ? req.body.state : createDemoState();
    const next = demoReducer(state, action);
    res.json({ ok: true, state: next, demo: demoView(next) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message, code: err.code || '' });
  }
});
app.get('/api/proof', (_req, res) => {
  try {
    const proof = collectProofStats(store.db, { orders: store.readWebOrders() });
    res.json({ ok: true, proof });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});
app.get('/api/public-shop/:slug', (req, res) => {
  const profile = publicShop.getProfile(req.params.slug);
  if (!profile || profile.isPublic === false) {
    return res.status(404).json({ ok: false, error: 'ไม่พบหน้าร้านนี้' });
  }
  const baseUrl = resolvePublicBaseUrl();
  const page = buildPublicShopPage({
    profile,
    products: store.listPublicStock(),
    reviews: reviewManager.listPublicReviews({ limit: 50 }),
    orders: store.readWebOrders(),
    coupons: store.listCoupons(),
    baseUrl
  });
  if (!page) return res.status(404).json({ ok: false, error: 'ไม่พบหน้าร้านนี้' });
  res.json({ ok: true, page });
});
app.post('/api/public-shop', aiLimiter, (req, res) => {
  if (!isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const session = getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME]);
  if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบด้วย Discord ก่อนเปิดหน้าร้าน' });
  try {
    const profile = publicShop.upsertProfile({
      ...(req.body || {}),
      ownerDiscordId: session.user.id
    });
    res.json({ ok: true, profile: { slug: profile.slug, displayName: profile.displayName, isPublic: profile.isPublic } });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message, code: err.code || '' });
  }
});
app.post('/api/ai-support/ask', aiLimiter, async (req, res) => {
  try {
    const session = getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME]);
    const result = await aiSupport.ask({
      guildId: String(req.body?.guildId || 'meovvverse'),
      question: String(req.body?.question || ''),
      userId: session?.user?.id || ''
    });
    res.json({ ok: true, result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});
app.post('/api/admin/ai-support/knowledge', aiLimiter, (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !actor.isOwner) return res.status(401).json({ ok: false, error: 'เฉพาะเจ้าของร้านเท่านั้น' });
  try {
    const result = aiSupport.ingestKnowledge(req.body || {});
    // งานไม่ผ่านต้องตอบ 400 ไม่ใช่ 200 ok ฝั่งเว็บจะได้ไม่โชว์ว่าสำเร็จ
    if (!result.ok) return res.status(400).json({ ok: false, error: result.reasonTh || 'ป้อนความรู้ไม่สำเร็จ', result });
    res.json({ ok: true, result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});
app.get('/api/admin/ai-support/unanswered', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !(actor.isOwner || actor.permissions.length)) return res.status(401).json({ ok: false, error: 'ต้องปลดล็อกแอดมินก่อน' });
  res.json({
    ok: true,
    unanswered: aiSupport.listUnanswered({ guildId: String(req.query.guildId || ''), limit: Number(req.query.limit) || 50 }),
    stats: aiSupport.stats({ guildId: String(req.query.guildId || '') })
  });
});
app.post('/api/admin/ai-support/unanswered/:id/answer', aiLimiter, (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !actor.isOwner) return res.status(401).json({ ok: false, error: 'เฉพาะเจ้าของร้านเท่านั้น' });
  try {
    const result = aiSupport.answerUnanswered({
      unansweredId: Number(req.params.id),
      answer: String(req.body?.answer || ''),
      answeredBy: String(actor.actorId || 'owner')
    });
    if (!result.ok) return res.status(400).json({ ok: false, error: result.reasonTh || 'บันทึกคำตอบไม่สำเร็จ', result });
    res.json({ ok: true, result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});
app.get('/api/admin/anti-raid', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !(actor.isOwner || actor.permissions.length)) return res.status(401).json({ ok: false, error: 'ต้องปลดล็อกแอดมินก่อน' });
  const guildId = String(req.query.guildId || '');
  res.json({ ok: true, analytics: antiRaid.analytics({ guildId }), config: antiRaid.getConfig(guildId) });
});
app.post('/api/admin/anti-raid/config', aiLimiter, (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !actor.isOwner) return res.status(401).json({ ok: false, error: 'เฉพาะเจ้าของร้านเท่านั้น' });
  try {
    const config = antiRaid.setConfig(req.body || {});
    if (!config.ok) return res.status(400).json({ ok: false, error: config.reasonTh || 'ตั้งค่า Anti-Raid ไม่สำเร็จ', config });
    res.json({ ok: true, config });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});
for (const slug of SEO_SLUGS) {
  app.get(`/${slug}`, (_req, res) => {
    const baseUrl = resolvePublicBaseUrl();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderSeoHtml(slug, baseUrl));
  });
}

app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { dbOk, status } = currentPublicStatus();
  res.json({
    ok: dbOk,
    dbOk,
    status: status.overall,
    components: status.components,
    version: APP_VERSION,
    apiVersion: API_VERSION,
    schemaVersion: SCHEMA_VERSION,
    botRunning: bot.getBotStatus().online,
    botStatus: bot.getBotStatus(),
    botTag: bot.runtime.botTag || '',
    uptimeSec: Math.floor(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

const UPLOADS_DIR = path.join(__dirname, 'public', 'uploads');
// ถังพักรูปที่ล้างแล้ว อยู่นอก public จึงไม่ถูกเสิร์ฟ เลิกทำย้ายกลับได้จริง
const UPLOADS_TRASH_DIR = path.join(STORE_DATA_DIR, 'upload-trash');
// รูปสลิปอยู่นอก public เสมอ เสิร์ฟผ่าน /api/private/slips ที่ตรวจสิทธิ์ทุกครั้ง
// (บอท Discord เขียนลงโฟลเดอร์เดียวกันนี้ ดู bot/XM_SYSTEM/DiscordStoreV2.js)
const PRIVATE_SLIPS_DIR = process.env.MEOVV_PRIVATE_SLIPS_DIR
  ? resolveCatCardDataDir({ configured: process.env.MEOVV_PRIVATE_SLIPS_DIR, baseDir: __dirname, fallbackDir: path.join(BOT_DATA_DIR, 'private-slips') })
  : path.join(resolveCatCardDataDir({ configured: process.env.MEOVV_XM_DATA_DIR, baseDir: __dirname, fallbackDir: BOT_DATA_DIR }), 'private-slips');
// รูปหลักฐานเคลมประกันอยู่นอก public เช่นกัน เสิร์ฟผ่าน /api/private/claim-proofs
const PRIVATE_CLAIM_PROOFS_DIR = process.env.MEOVV_PRIVATE_CLAIM_PROOFS_DIR
  ? resolveCatCardDataDir({ configured: process.env.MEOVV_PRIVATE_CLAIM_PROOFS_DIR, baseDir: __dirname, fallbackDir: path.join(BOT_DATA_DIR, 'private-claim-proofs') })
  : path.join(resolveCatCardDataDir({ configured: process.env.MEOVV_XM_DATA_DIR, baseDir: __dirname, fallbackDir: BOT_DATA_DIR }), 'private-claim-proofs');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_SLIPS_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_CLAIM_PROOFS_DIR, { recursive: true });
// กุญแจเซ็นลิงก์ดูสลิปอายุสั้นให้หน้าแอดมิน (<img> ส่ง Bearer ไม่ได้)
// ไม่มี SESSION_SECRET ก็สุ่มใหม่ทุกครั้งที่บูต ลิงก์เก่าหมดอายุไปเอง
const SLIP_VIEW_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));

// ย้ายสลิปเดิมที่เคยอยู่โฟลเดอร์สาธารณะเข้า private ตอนบูต ทำซ้ำได้ปลอดภัย
// คัดลอก+ตรวจ hash ก่อนลบตัวสาธารณะ ไฟล์หาย/ย้ายไม่ได้ไม่แตะแถวออเดอร์
try {
  const slipRows = store.db.prepare(
    "SELECT DISTINCT slip_image_url AS url FROM web_orders WHERE slip_image_url LIKE '/uploads/%'"
  ).all();
  const migrated = migrateLegacySlips({
    publicDir: UPLOADS_DIR,
    privateDir: PRIVATE_SLIPS_DIR,
    referencedUrls: slipRows.map(r => r.url),
    updateReference: (oldUrl, newUrl) => {
      store.db.prepare('UPDATE web_orders SET slip_image_url = ? WHERE slip_image_url = ?').run(newUrl, oldUrl);
    }
  });
  if (migrated.moved || migrated.orphansMoved || migrated.missing.length || migrated.failed.length) {
    console.log(`[SlipStorage] ย้ายสลิปเดิมเข้า private ${migrated.moved} ไฟล์ (ไม่มีออเดอร์อ้าง ${migrated.orphansMoved}) หาย ${migrated.missing.length} ย้ายไม่ได้ ${migrated.failed.length}`);
  }
} catch (err) {
  console.error(`[SlipStorage] ย้ายสลิปเดิมไม่สำเร็จ: ${err.message}`);
}

// ย้ายรูปหลักฐานเคลมเดิมที่เคยอยู่โฟลเดอร์สาธารณะเข้า private ตอนบูต ทำซ้ำได้ปลอดภัย
// คัดลอก+ตรวจ hash ก่อนลบตัวสาธารณะ ไฟล์หาย/ย้ายไม่ได้ไม่แตะแถวคำขอเคลม
try {
  const proofRows = store.db.prepare(
    "SELECT DISTINCT proof_url AS url FROM warranty_claims WHERE proof_url LIKE '/uploads/%'"
  ).all();
  const migratedProofs = migrateLegacyClaimProofs({
    publicDir: UPLOADS_DIR,
    privateDir: PRIVATE_CLAIM_PROOFS_DIR,
    referencedUrls: proofRows.map(r => r.url),
    updateReference: (oldUrl, newUrl) => {
      store.db.prepare('UPDATE warranty_claims SET proof_url = ? WHERE proof_url = ?').run(newUrl, oldUrl);
    }
  });
  if (migratedProofs.moved || migratedProofs.missing.length || migratedProofs.failed.length) {
    console.log(`[ClaimProofStorage] ย้ายรูปหลักฐานเคลมเดิมเข้า private ${migratedProofs.moved} ไฟล์ หาย ${migratedProofs.missing.length} ย้ายไม่ได้ ${migratedProofs.failed.length}`);
  }
} catch (err) {
  console.error(`[ClaimProofStorage] ย้ายรูปหลักฐานเคลมเดิมไม่สำเร็จ: ${err.message}`);
}

// ตัวตามเก็บออเดอร์ที่หักกระเป๋าแล้วแต่ปิดไม่จบ (เครื่องพังกลางทางรุ่นก่อน)
// ปิดออเดอร์ให้เองโดยไม่หักซ้ำ บันทึก audit ให้แอดมินเห็นทุกใบที่เก็บกวาด
function runWalletOrderReconciler(source) {
  try {
    const out = store.reconcileWalletOrders();
    for (const item of out.closed) {
      auditEvent(
        { actorId: '', actorTag: 'System', role: 'system' },
        'wallet_order_reconciled', 'order', item.ref,
        `ตัวตามเก็บ (${source}) ปิดออเดอร์ ${item.ref} ที่หักกระเป๋า ฿${item.amount} แล้วแต่ค้างอยู่ ให้เป็น ${item.status} โดยไม่หักซ้ำ`
      );
      console.log(`[WalletReconciler] ปิดออเดอร์ค้าง ${item.ref} เป็น ${item.status} (หักไปแล้ว ฿${item.amount} ไม่หักซ้ำ)`);
      // ปิดใบอย่างเดียวไม่พอ: เปิดสิทธิ์แพ็ก/AI ให้ยศ เปิดห้องส่งของ และแจ้ง
      // ลูกค้าต่อเหมือนจ่ายปกติ ไม่งั้นใบที่กู้ได้จะ delivered เงียบไม่มีสิทธิ์
      const closedOrder = store.getOrderRaw(item.ref);
      if (closedOrder) {
        void finalizePaidOrderDelivery(closedOrder)
          .then(fin => {
            bot.notifyWebOrder(
              fin.order,
              fin.entitlementErrors.length
                ? 'ตัวตามเก็บปิดออเดอร์หักกระเป๋าค้างให้แล้ว แต่เปิดสิทธิ์ยังไม่ครบ ทีมงานต้องตามให้'
                : 'ตัวตามเก็บปิดออเดอร์หักกระเป๋าค้างและส่งมอบให้แล้ว'
            );
          })
          .catch(err => console.error(`[WalletReconciler] ปิดวงส่งมอบ ${item.ref} ไม่สำเร็จ: ${err.message}`));
      }
    }
    for (const item of out.flagged) {
      console.error(`[WalletReconciler] ออเดอร์ ${item.ref} หักกระเป๋าแล้วแต่ปิดเองไม่ได้: ${item.reason}`);
    }
    return out;
  } catch (err) {
    console.error(`[WalletReconciler] เก็บกวาดออเดอร์ค้างไม่สำเร็จ: ${err.message}`);
    return null;
  }
}
runWalletOrderReconciler('ตอนบูตเซิร์ฟเวอร์');

// ออเดอร์จ่ายครบรุ่นก่อนที่ไม่มีงานเปิดสิทธิ์ในคิว (เช่น ซื้อผ่านปุ่มสต็อกใน
// Discord หรือใบที่ตัวตามเก็บปิดให้) กวาดใส่คิว entitlement ให้ลองเปิดเอง
// งานที่เสร็จแล้วไม่ถูกปลุกซ้ำ งานที่หยุดรอ dead ค้างให้เห็นในแผงตามเดิม
const ENTITLEMENT_SWEEP_PRODUCT_IDS = new Set([
  'ai_starter_50k', 'ai_pro_250k', 'ai_ultra_1m', 'plan_pro_30d', 'plan_studio_30d'
]);
function sweepEntitlementJobs() {
  try {
    let queued = 0;
    for (const order of store.readWebOrders()) {
      if (!['paid', 'delivered'].includes(order.status)) continue;
      if (order.isTest || order.refundedAt) continue;
      if (Number(order.paidAmount || 0) + 0.01 < Number(order.price || 0)) continue;
      const productIds = [
        order.productId,
        ...(Array.isArray(order.items) ? order.items.map(i => i.productId) : [])
      ];
      if (!productIds.some(id => ENTITLEMENT_SWEEP_PRODUCT_IDS.has(String(id || '')))) continue;
      const before = postPayQueue.listForOrder(order.ref).some(j => j.kind === 'entitlement');
      if (before) continue;
      postPayQueue.enqueue(order.ref, ['entitlement'], {
        guildId: String(order.guildId || order.items?.[0]?.guildId || '')
      });
      queued += 1;
    }
    return queued;
  } catch (err) {
    console.error(`[EntitlementSweep] กวาดงานเปิดสิทธิ์ค้างไม่สำเร็จ: ${err.message}`);
    return 0;
  }
}
sweepEntitlementJobs();

// เสิร์ฟรูปสลิปเฉพาะแอดมินสิทธิ์ orders / เจ้าของออเดอร์ / ผู้รับของขวัญ /
// คนมีรหัสลับใบเสร็จ ตรวจสิทธิ์ทุกครั้ง แขกและคนอื่นเปิดไม่ได้แม้รู้ชื่อไฟล์
app.get('/api/private/slips/:filename', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const filename = String(req.params.filename || '');
  const actor = auth.getActorInfo(req);
  const session = getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME]);
  let order = null;
  try {
    const row = store.db.prepare(
      'SELECT ref FROM web_orders WHERE slip_image_url IN (?, ?) LIMIT 1'
    ).get(privateSlipUrl(filename), `/uploads/${filename}`);
    if (row?.ref) order = store.getOrderRaw(row.ref);
  } catch { order = null; }
  const gate = canViewSlip({
    actor,
    sessionUserId: session?.user?.id || '',
    order,
    receiptSecret: req.get('x-order-secret') || '',
    signedLinkValid: verifySlipViewToken(filename, req.query?.t, SLIP_VIEW_SECRET)
  });
  if (!gate.ok) {
    return res.status(gate.status).json({ ok: false, error: gate.status === 401 ? 'เข้าสู่ระบบก่อนดูรูปสลิป' : 'ไม่มีสิทธิ์ดูรูปสลิปนี้' });
  }
  const fp = resolvePrivateSlipPath(PRIVATE_SLIPS_DIR, filename);
  if (!fp) return res.status(404).json({ ok: false, error: 'ไม่พบรูปสลิปนี้' });
  res.setHeader('Content-Type', slipMimeForFilename(filename));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  return res.sendFile(fp);
});

// เสิร์ฟรูปหลักฐานเคลมเฉพาะแอดมินสิทธิ์ claims / เจ้าของเคลม / เจ้าของออเดอร์ /
// คนมีรหัสลับใบเสร็จ / ลิงก์เซ็นชื่อหมดอายุสั้น ตรวจสิทธิ์ทุกครั้ง
// แขกและคนอื่นเปิดไม่ได้แม้รู้ชื่อไฟล์
app.get('/api/private/claim-proofs/:filename', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const filename = String(req.params.filename || '');
  const actor = auth.getActorInfo(req);
  const session = getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME]);
  let claim = null;
  let order = null;
  try {
    const row = store.db.prepare(
      'SELECT id, order_ref, discord_user_id FROM warranty_claims WHERE proof_url IN (?, ?) ORDER BY id DESC LIMIT 1'
    ).get(privateClaimProofUrl(filename), `/uploads/${filename}`);
    if (row) {
      claim = { id: row.id, orderRef: row.order_ref, discordUserId: row.discord_user_id };
      if (row.order_ref) order = store.getOrderRaw(row.order_ref);
    }
  } catch { claim = null; order = null; }
  const gate = canViewClaimProof({
    actor,
    sessionUserId: session?.user?.id || '',
    claim,
    order,
    receiptSecret: req.get('x-order-secret') || '',
    signedLinkValid: verifyClaimProofViewToken(filename, req.query?.t, SLIP_VIEW_SECRET)
  });
  if (!gate.ok) {
    return res.status(gate.status).json({ ok: false, error: gate.status === 401 ? 'เข้าสู่ระบบก่อนดูรูปหลักฐานเคลม' : 'ไม่มีสิทธิ์ดูรูปหลักฐานเคลมนี้' });
  }
  const fp = resolvePrivateClaimProofPath(PRIVATE_CLAIM_PROOFS_DIR, filename);
  if (!fp) return res.status(404).json({ ok: false, error: 'ไม่พบรูปหลักฐานเคลมนี้' });
  res.setHeader('Content-Type', claimProofMimeForFilename(filename));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  return res.sendFile(fp);
});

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
let cachedBotGuilds = [];
let cachedBotGuildsAt = 0;

async function resolveBotGuilds() {
  if (Array.isArray(bot.runtime.guilds) && bot.runtime.guilds.length) {
    return bot.runtime.guilds
      .map(g => ({ id: String(g.id), name: String(g.name || '') }))
      .filter(g => /^\d{15,22}$/.test(g.id));
  }
  const botToken = String(process.env['DISCORD_BOT_TOKEN'] || '').trim();
  if (!botToken) return cachedBotGuilds;
  if (Date.now() - cachedBotGuildsAt < 60_000 && cachedBotGuilds.length) {
    return cachedBotGuilds;
  }
  try {
    const r = await fetch(`${DISCORD_API_BASE}/users/@me/guilds`, {
      headers: { Authorization: `Bot ${botToken}` },
      signal: AbortSignal.timeout(5000)
    });
    if (r.ok) {
      const list = await r.json().catch(() => []);
      if (Array.isArray(list)) {
        cachedBotGuilds = list
          .map(g => ({ id: String(g.id), name: String(g.name || '') }))
          .filter(g => /^\d{15,22}$/.test(g.id));
        cachedBotGuildIds = cachedBotGuilds.map(g => g.id);
        cachedBotGuildsAt = Date.now();
        return cachedBotGuilds;
      }
    }
  } catch {}
  return cachedBotGuilds;
}

async function resolveBotGuildIds() {
  return (await resolveBotGuilds()).map(g => g.id);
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

function requireAdminOrGuildManager(req, res, guildId, staffPerm = '') {
  const actor = auth.getActorInfo(req);
  if (actor.isOwner || (actor.authenticated && staffPerm && actor.permissions.includes(staffPerm))) {
    req.adminActor = actor;
    return { ok: true, isShopAdmin: true };
  }

  if (guildId && isUserManagingGuild(req, guildId)) {
    return { ok: true, isShopAdmin: false };
  }
  res.status(401).json({ ok: false, error: 'ปลดล็อกสิทธิ์ผู้ดูแล หรือเข้าสู่ระบบด้วย Discord ที่เป็นแอดมินของเซิร์ฟเวอร์นี้' });
  return { ok: false };
}

// ลบห้อง/ยศใช้เกณฑ์เข้มกว่าหน้าตั้งค่าทั่วไป: คนสั่งต้องเป็นเจ้าของ
// เซิร์ฟเวอร์หรือมีสิทธิ์ผู้ดูแล/จัดการเซิร์ฟเวอร์ในเซิร์ฟนั้นจริง
// ปลดล็อกแอดมินร้านอย่างเดียวไม่พอ บอทจะตรวจซ้ำในเซิร์ฟอีกชั้น
function requireGuildManagerActor(req, res, guildId) {
  const cleanId = String(guildId || '').trim();
  if (!/^\d{15,22}$/.test(cleanId)) {
    res.status(400).json({ ok: false, error: 'เลือกเซิร์ฟเวอร์ Discord ที่ถูกต้อง' });
    return { ok: false };
  }
  const session = getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME]);
  const managed = session?.guilds ? filterManagedGuilds(session.guilds, [], '') : [];
  const guild = managed.find(g => g.id === cleanId);
  if (!session?.user?.id || !guild) {
    const actor = auth.getActorInfo(req);
    res.status(actor.authenticated ? 403 : 401).json({
      ok: false,
      code: 'guild_manager_required',
      error: 'ลบห้องหรือยศได้เฉพาะเจ้าของเซิร์ฟเวอร์หรือคนที่มีสิทธิ์ผู้ดูแล/จัดการเซิร์ฟเวอร์ในเซิร์ฟนี้ เข้าสู่ระบบ Discord บัญชีที่ดูแลเซิร์ฟนี้ก่อน'
    });
    return { ok: false };
  }
  return {
    ok: true,
    guild,
    actor: {
      id: String(session.user.id),
      tag: String(session.user.username || session.user.id),
      canManageGuild: true
    }
  };
}

// Agent/Voice/SEA รอบสี่: Janitor วางแผนอนุมัติก่อนทำ, moderation copilot เสนออย่างเดียว,
// voice ไทยเฉพาะเจ้าฟรี/ในเครื่อง, SKU SEA ไม่มุดภูมิภาค (ไม่มี endpoint โอนเงิน/ลบเซิร์ฟ/แบนหมู่)
registerAgentSeaEndpoints(app, {
  guardAdmin: (req, res, guildId) => requireAdminOrGuildManager(req, res, guildId),
  router: aiRouter,
  env: process.env
});

/* --- Page Workspaces & Firebase Client Config --- */
app.get('/firebase-applet-config.json', (req, res, next) => {
  if ('import' in req.query) return next();
  if (!fs.existsSync(FIREBASE_CONFIG_PATH)) {
    return res.status(404).json({ ok: false, error: 'Firebase config not provisioned' });
  }
  res.sendFile(FIREBASE_CONFIG_PATH);
});

/* --- Discord OAuth 2.0 Routes (Popup Login + Auto-Bot-Invite) --- */
app.get('/api/auth/url', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const appBase = resolveAppUrlForRequest(req);
  const oauthCfg = getOAuthConfigStatus(appBase);
  const guildId = typeof req.query.guildId === 'string' ? req.query.guildId.trim() : '';
  const directInviteUrl = buildDirectBotInviteUrl(oauthCfg.clientId || bot.runtime.botId, guildId);
  const originMismatch = isRequestOriginMismatch(req, oauthCfg.redirectUri);

  if (!oauthCfg.configured) {
    return res.status(400).json({
      ok: false,
      configured: false,
      appOrigin: oauthCfg.appOrigin,
      originMismatch,
      redirectUri: oauthCfg.redirectUri,
      altRedirectUri: oauthCfg.altRedirectUri,
      directInviteUrl,
      error: 'ยังไม่ได้ตั้งค่าการเชื่อมต่อ Discord OAuth2 ในระบบ'
    });
  }

  const mode = req.query.mode === 'login' ? 'login' : 'bot';
  const returnTo = sanitizeReturnToPath(typeof req.query.returnTo === 'string' ? req.query.returnTo : '/');
  const { state, nonce } = createOAuthState(mode, returnTo, oauthCfg.redirectUri);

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
    returnTo,
    appOrigin: oauthCfg.appOrigin,
    originMismatch,
    redirectUri: oauthCfg.redirectUri,
    altRedirectUri: oauthCfg.altRedirectUri,
    directInviteUrl,
    url
  });
});

app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const error = typeof req.query.error === 'string' ? req.query.error : undefined;
  const code = typeof req.query.code === 'string' ? req.query.code : undefined;
  const state = typeof req.query.state === 'string' ? req.query.state : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME];

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  const appBase = resolveAppUrlForRequest(req);
  const fallbackRedirectUri = getRedirectUri('/auth/callback', appBase);
  const stateCheck = consumeOAuthState(state, stateNonce);
  const redirectUri = sanitizeAllowedRedirectUri(stateCheck.redirectUri, fallbackRedirectUri);
  const returnTo = stateCheck.returnTo || '/';

  if (error || !code || !stateCheck.valid) {
    let msg;
    if (error) {
      msg = mapDiscordOAuthErrorToThai(error, redirectUri);
    } else if (stateCheck.reason === 'missing_cookie') {
      msg = `ไม่พบคุกกี้ยืนยันตัวตน (State) บนโดเมนนี้ เปิดเข้าสู่ระบบจากหน้าเว็บหลัก ${new URL(redirectUri).origin} และอนุญาตคุกกี้ของเบราว์เซอร์`;
    } else {
      msg = 'รหัสยืนยันการเข้าสู่ระบบ (State) หมดอายุหรือไม่ถูกต้อง กดเข้าสู่ระบบใหม่อีกครั้ง';
    }
    return res.status(400).type('html').send(renderOAuthCallbackHtml(false, msg, returnTo));
  }

  const oauthCfg = getOAuthConfigStatus(appBase);
  const clientSecret = getCleanDiscordSecret();
  if (!oauthCfg.configured || !clientSecret) {
    return res.status(400).type('html').send(
      renderOAuthCallbackHtml(false, 'ยังไม่ได้ตั้งค่า DISCORD_CLIENT_ID หรือ DISCORD_CLIENT_SECRET บนเซิร์ฟเวอร์', returnTo)
    );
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
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri
      }),
      signal: AbortSignal.timeout(10000)
    });

    const tokenData = await tokenResp.json().catch(() => null);
    if (!tokenResp.ok || !tokenData?.access_token) {
      const rawErr = String(tokenData?.error || tokenData?.error_description || 'Token exchange failed');
      if (rawErr.toLowerCase().includes('invalid_client')) {
        invalidateOAuthProbeCache();
      }
      const friendly = mapDiscordOAuthErrorToThai(rawErr, redirectUri);
      return res.status(400).type('html').send(renderOAuthCallbackHtml(false, friendly, returnTo));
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
    if (!user?.id) {
      throw new Error('Failed to load Discord user profile');
    }
    const guilds = guildsRes.ok ? await guildsRes.json().catch(() => []) : [];
    const guildsLoadFailed = !guildsRes.ok;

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
      guildsFetchedAt: guildsLoadFailed ? 0 : Date.now(),
      lastInstalledGuild
    });

    auditEvent(
      { actorId: String(user?.id || ''), actorTag: String(user?.username || user?.id || ''), role: 'user' },
      'user_login', 'session', String(user?.id || ''), `เข้าสู่ระบบด้วย Discord (${user?.username || user?.id || ''})`
    );
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000
    });
    return res.type('html').send(renderOAuthCallbackHtml(true, '', returnTo));
  } catch (err) {
    console.error('Discord OAuth callback error:', err);
    const rawMsg = err instanceof Error ? err.message : 'Token exchange failed';
    return res.status(400).type('html').send(renderOAuthCallbackHtml(false, mapDiscordOAuthErrorToThai(rawMsg, redirectUri), returnTo));
  }
});

app.get('/api/auth/status', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const appBase = resolveAppUrlForRequest(req);
  const oauthCfg = getOAuthConfigStatus(appBase);
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  let session = getDiscordSession(sid);
  // รายชื่อเซิร์ฟเป็นภาพถ่ายตอนล็อกอิน เข้าเซิร์ฟหรือเชิญบอททีหลังต้องโผล่เอง
  // เก่ากว่า 10 นาทีหรือดึงพลาดรอบล็อกอิน ดึงใหม่ตรงนี้เลย ไม่รอเจ้าของกดเอง
  if (session?.accessToken
    && Date.now() - Number(session.guildsFetchedAt || 0) > 10 * 60_000) {
    try {
      const guildsRes = await fetch(`${DISCORD_API_BASE}/users/@me/guilds`, {
        headers: { Authorization: `Bearer ${session.accessToken}` },
        signal: AbortSignal.timeout(8000)
      });
      if (guildsRes.ok) {
        const guilds = await guildsRes.json().catch(() => null);
        if (Array.isArray(guilds)) {
          session = updateDiscordSession(sid, { guilds, guildsFetchedAt: Date.now() }) || session;
          cachedBotGuildsAt = 0;
        }
      }
    } catch {}
  }
  const [botGuilds, oauthProbe] = await Promise.all([
    session ? resolveBotGuilds() : Promise.resolve([]),
    probeDiscordClientCredentials()
  ]);
  const botGuildIds = botGuilds.map(g => g.id);
  const adminIds = getEffectiveAdminDiscordIds();
  const actor = auth.getActorInfo(req);
  const effectiveClientId = oauthCfg.clientId || bot.runtime.botId || '';
  const botId = String(bot.runtime.botId || '').trim();
  const botIdMatchesClientId = !botId || !oauthCfg.clientId ? null : botId === oauthCfg.clientId;
  const originMismatch = isRequestOriginMismatch(req, oauthCfg.redirectUri);

  res.json({
    ok: true,
    configured: oauthCfg.configured,
    hasClientId: oauthCfg.hasClientId,
    oauthCredentialStatus: oauthProbe.status,
    botIdMatchesClientId,
    appOrigin: oauthCfg.appOrigin,
    originMismatch,
    redirectUri: oauthCfg.redirectUri,
    altRedirectUri: oauthCfg.altRedirectUri,
    directInviteUrl: buildDirectBotInviteUrl(effectiveClientId),
    isAdmin: Boolean(actor.authenticated && (actor.isOwner || actor.permissions.length > 0)),
    isOwner: Boolean(actor.isOwner),
    role: actor.role,
    permissions: actor.permissions,
    ...buildPublicSessionView(session, botGuildIds, adminIds, effectiveClientId, {
      mainGuildId: mainGuildRoleConfig().guildId,
      botGuilds
    })
  });
});

app.post('/api/auth/refresh-guilds', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.accessToken) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบด้วย Discord ก่อน' });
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
    const updated = updateDiscordSession(sid, { guilds: Array.isArray(guilds) ? guilds : session.guilds, guildsFetchedAt: Date.now() });
    const botGuilds = await resolveBotGuilds();
    const botGuildIds = botGuilds.map(g => g.id);
    const oauthCfg = getOAuthConfigStatus(resolveAppUrlForRequest(req));
    const adminIds = getEffectiveAdminDiscordIds();
    const actor = auth.getActorInfo(req);

    res.json({
      ok: true,
      isAdmin: Boolean(actor.authenticated && (actor.isOwner || actor.permissions.length > 0)),
      isOwner: Boolean(actor.isOwner),
      role: actor.role,
      permissions: actor.permissions,
      ...buildPublicSessionView(updated, botGuildIds, adminIds, oauthCfg.clientId, {
        mainGuildId: mainGuildRoleConfig().guildId,
        botGuilds
      })
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/auth/logout', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const sessionUser = getDiscordSession(sid)?.user || null;
  deleteDiscordSession(sid);
  if (sessionUser?.id) {
    auditEvent(
      { actorId: String(sessionUser.id), actorTag: String(sessionUser.username || sessionUser.id), role: 'user' },
      'user_logout', 'session', String(sessionUser.id), `ออกจากระบบ Discord (${sessionUser.username || sessionUser.id})`
    );
  }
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
  const rawHomeImage = cfg.HomeImage && cfg.HomeImage !== 'รูป Emdeb' ? cfg.HomeImage : '';
  const isValidLocalHomeImage =
    rawHomeImage.startsWith('/') &&
    !rawHomeImage.startsWith('//') &&
    fs.existsSync(path.join(__dirname, 'public', rawHomeImage.replace(/^\/+/, '')));
  const isRemoteHomeImage = /^https?:\/\//i.test(rawHomeImage);
  const homeImage =
    isValidLocalHomeImage || isRemoteHomeImage
      ? rawHomeImage
      : (gifs[0]?.url || gifs[0]?.rawPath || '');

  res.json({
    ok: true,
    botName: 'lnwzameovv₊˚⊹',
    // สถานะชุดเดียวกับหลังบ้าน: ออนไลน์เฉพาะตอนล็อกอินเสร็จและสัญญาณชีพสด
    status: bot.getBotStatus().online ? 'online' : bot.hasBotToken() ? 'ready' : 'preview',
    botStatus: bot.getBotStatus(),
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
    ...publicReceiverPhoneInfo(cfg.WalletPhone),
    commands: ['/meovv', '/stock', '/role_shop', '/setup_shop', '/ticket', '/ai', '/add_point', '/check'],
    inviteUrl: buildDirectBotInviteUrl(clientId),
    gifs
  });
});

app.get('/api/stock', (req, res) => {
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  res.json({
    ok: true,
    ...publicReceiverPhoneInfo(cfg.WalletPhone),
    products: store.listPublicStock(),
    stats: store.getPublicStoreStats()
  });
});

app.post('/api/upload-image', aiLimiter, express.json({ limit: '5mb' }), (req, res) => {
  if (!isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const adminActor = auth.getActorInfo(req);
  if (!session?.user?.id && !adminActor?.authenticated) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบด้วย Discord ก่อนอัปโหลดรูปภาพ' });
  }
  const dataUrl = String(req.body?.dataUrl || '').trim();
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return res.status(400).json({ ok: false, error: 'รองรับเฉพาะไฟล์รูป .png, .jpg, .webp หรือ .gif' });
  }
  const extRaw = match[1].toLowerCase();
  const ext = extRaw === 'jpeg' ? 'jpg' : extRaw;
  const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buf.length || buf.length > 3 * 1024 * 1024) {
    return res.status(400).json({ ok: false, error: 'ไฟล์รูปต้องมีขนาดไม่เกิน 3 MB' });
  }
  // ชนิดไฟล์จริงต้องตรงกับที่อ้างใน dataUrl กันไฟล์ปลอมนามสกุล
  const sniffed = sniffStoredImageType(buf);
  const claimedType = ext === 'jpg' ? 'jpeg' : ext;
  if (!sniffed || sniffed !== claimedType) {
    return res.status(400).json({ ok: false, error: 'ไฟล์ที่อัปโหลดไม่ใช่รูปภาพตามชนิดที่ระบุ' });
  }
  // รูปสลิปเก็บ private ทันที ไม่ผ่านโฟลเดอร์สาธารณะ
  if (String(req.body?.purpose || '') === 'slip') {
    try {
      const saved = savePrivateSlip({ privateDir: PRIVATE_SLIPS_DIR, buffer: buf, declaredExt: ext });
      return res.json({ ok: true, url: saved.url, sizeBytes: saved.sizeBytes });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message });
    }
  }
  // รูปหลักฐานเคลมประกันเก็บ private ทันทีเช่นกัน ไม่ผ่านโฟลเดอร์สาธารณะ
  if (String(req.body?.purpose || '') === 'claim') {
    try {
      const saved = savePrivateClaimProof({ privateDir: PRIVATE_CLAIM_PROOFS_DIR, buffer: buf, declaredExt: ext });
      return res.json({ ok: true, url: saved.url, sizeBytes: saved.sizeBytes });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message });
    }
  }
  const filename = `meovv_${Date.now()}_${crypto.randomBytes(16).toString('hex')}.${ext}`;
  const outPath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(outPath, buf, { flag: 'wx' });
  res.json({ ok: true, url: `/uploads/${filename}`, sizeBytes: buf.length });
});

app.get('/api/public/guild-shop/:guildId', async (req, res) => {
  const guildId = String(req.params.guildId || '').trim();
  if (!/^\d{15,22}$/.test(guildId)) {
    return res.status(400).json({ ok: false, error: 'รหัสเซิร์ฟเวอร์ไม่ถูกต้อง' });
  }
  const gs = store.getGuildSettings(guildId);
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  let guildName = 'ร้านค้ายศประจำเซิร์ฟเวอร์';
  let iconUrl = '';
  const botToken = String(process.env.DISCORD_BOT_TOKEN || '').trim();
  if (botToken) {
    try {
      const r = await fetch(`${DISCORD_API_BASE}/guilds/${guildId}?with_counts=true`, {
        headers: { Authorization: `Bot ${botToken}` },
        signal: AbortSignal.timeout(4000)
      });
      if (r.ok) {
        const g = await r.json().catch(() => null);
        if (g?.name) guildName = g.name;
        if (g?.icon) iconUrl = `https://cdn.discordapp.com/icons/${guildId}/${g.icon}.png?size=128`;
      }
    } catch {}
  }
  res.json({
    ok: true,
    guildId,
    guildName,
    iconUrl,
    embedColor: gs.embedColor || '#e12d84',
    ...publicReceiverPhoneInfo(gs.walletPhone || '', { guild: true }),
    roleShopItems: Array.isArray(gs.roleShopItems) ? gs.roleShopItems : []
  });
});

app.post('/api/public/guild-shop/:guildId/orders', orderLimiter, (req, res) => {
  if (req.headers.cookie && !isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  try {
    const sid = req.cookies?.[SESSION_COOKIE_NAME];
    const session = getDiscordSession(sid);
    const guildId = String(req.params.guildId || '').trim();
    const body = req.body || {};
    const targetUserId = session?.user?.id ? String(session.user.id) : String(body.discordUserId || '');
    const banMsg = assertNotStoreBanned(targetUserId) || assertNotStoreBanned(session?.user?.id);
    if (banMsg) return res.status(403).json({ ok: false, error: banMsg });
    // กดซ้ำต้องไม่เกิดใบใหม่: ไม่มีคีย์กันซ้ำไม่สร้างออเดอร์เลย
    // หน้าเว็บรุ่นเก่าที่ค้างแคชจะได้ข้อความให้รีเฟรช แทนสร้างใบซ้ำเงียบ ๆ
    const idempotencyKey = req.get('Idempotency-Key') || body.idempotencyKey || '';
    if (!String(idempotencyKey).trim()) {
      return res.status(400).json({
        ok: false,
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        error: 'หน้าเว็บรุ่นนี้เก่าเกินไป รีเฟรชหน้าแล้วสั่งซื้ออีกครั้ง เพื่อกันออเดอร์ซ้ำจากการกดซ้ำ'
      });
    }
    const order = store.createGuildRoleOrder({
      guildId,
      roleId: body.roleId,
      contact: body.contact,
      discordUserId: targetUserId,
      verifiedDiscord: Boolean(session?.user?.id),
      note: body.note,
      couponCode: body.couponCode,
      idempotencyKey
    });
    const gs = store.getGuildSettings(guildId);
    const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
    // ใบเดิมที่ยังค้างจ่ายและถูกกดซ้ำ แจ้งเข้าห้องซ้ำเพื่อเติมข้อความ
    // ที่รอบแรกส่งไม่ถึง ฝั่งบอทแก้ข้อความเดิมไม่โพสต์ซ้ำ ส่วน DM
    // ส่งเฉพาะใบใหม่ ลูกค้าจะได้ไม่โดนทักซ้ำ
    bot.notifyWebOrder(order, `ออเดอร์ยศเซิร์ฟ ${guildId}`);
    if (!order.duplicate && order.status === 'pending_payment') {
      bot.sendCustomerOrderDm(order, 'ออเดอร์ของคุณรอจ่ายเงินอยู่ กดจ่ายต่อใบเดิมได้เลย');
    }
    res.status(order.duplicate ? 200 : 201).json({
      ok: true,
      duplicate: Boolean(order.duplicate),
      order: {
        ref: order.ref,
        receiptSecret: order.receiptSecret,
        source: order.source,
        guildId: order.guildId || guildId,
        channelTh: 'ซื้อผ่านหน้าร้านประจำเซิร์ฟ',
        isTest: Boolean(order.isTest),
        testReason: order.testReason || '',
        ...orderPayInfo(order),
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
      ...publicReceiverPhoneInfo(gs.walletPhone || '', { guild: true })
    });
  } catch (err) {
    res.status(err.code === 'IDEMPOTENCY_CONFLICT' ? 409 : 400)
      .json({ ok: false, error: err.message, code: err.code || '' });
  }
});

app.post('/api/store/coupons/validate', (req, res) => {
  // ตะกร้ากับหน้าชำระเงินเรียกชื่อช่องต่างกันได้ แต่ผลตรวจต้องชุดเดียวกัน
  // ทั้งโค้ดที่ปรับรูปแล้ว ส่วนลด และก้อน appliedCoupon สำหรับโชว์บนจอ
  const code = String(req.body?.code || req.body?.couponCode || '').trim();
  const price = Number(req.body?.price ?? req.body?.subtotal ?? 0);
  const guildId = String(req.body?.guildId || '').trim();
  const result = store.previewCoupon({ code, price, guildId });
  if (!result.valid) {
    return res.status(400).json({ ok: false, error: result.reason });
  }
  res.json({ ok: true, ...result });
});

app.get('/api/store/loyalty', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const profile = store.getUserLoyalty(session?.user?.id || '');
  res.json({ ok: true, authenticated: Boolean(session?.user?.id), ...profile });
});

app.get('/api/store/my-orders', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบด้วย Discord เพื่อดูประวัติคำสั่งซื้อ' });
  }
  const history = store.listUserOrderHistory(session.user.id);
  res.json({
    ok: true,
    // โหลดบางแหล่งพลาดต้องบอกตรง ๆ หน้าเว็บจะได้ไม่สรุปว่าไม่มีออเดอร์
    partial: Boolean(history.partial),
    orders: history.orders.map(o => ({
      ...o,
      ...orderPayInfo(o),
      // ใบจำลองห้ามมีปุ่มจ่ายเงินจริงในประวัติ ไม่ว่าสถานะค้างจ่ายแค่ไหน
      payable: o.isTest ? false : isPayableOrder(o),
      // สิทธิ์ที่ได้จากใบนี้ (แพ็ก AI/ชุดใหญ่/จัดเซิร์ฟ/การ์ด) อ่านจากใบจริง
      // เพราะประวัติไม่พาหมายเหตุที่ระบุเซิร์ฟมาด้วย ใบจากช่องทางอื่นไม่มีใบจริงให้ข้าม
      entitlement: entitlementForOrder(store.getOrderRaw(o.ref) || o, session),
      postPayJobs: postPayQueue.listForOrder(o.ref)
    }))
  });
});

app.get('/api/store/wallet', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  if (!session?.user?.id) {
    return res.json({ ok: true, authenticated: false, balance: 0, ...publicReceiverPhoneInfo(cfg.WalletPhone), transactions: [] });
  }
  res.json({
    ok: true,
    authenticated: true,
    discordUserId: session.user.id,
    balance: store.getUserBalance(session.user.id),
    ...publicReceiverPhoneInfo(cfg.WalletPhone),
    transactions: store.listWalletTransactions(session.user.id, 30)
  });
});

app.post('/api/store/wallet/topup', voucherLimiter, async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบด้วย Discord ก่อนเติมเงินเข้ากระเป๋า' });
  }
  const banMsg = assertNotStoreBanned(session.user.id);
  if (banMsg) return res.status(403).json({ ok: false, error: banMsg });
  // ลิงก์ว่าง/ผิดรูปแบบเตือนชัดก่อนเช็กเบอร์รับเงิน ไม่แตะซอง ไม่สร้างรายการ
  const topupVoucherError = voucherLinkErrorTh(req.body?.voucherUrl, 'เติมเงิน');
  if (topupVoucherError) {
    return res.status(400).json({ ok: false, code: 'VOUCHER_LINK_INVALID', field: 'voucherUrl', error: topupVoucherError });
  }
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  if (!/^0\d{9}$/.test(String(cfg.WalletPhone || '')) || cfg.WalletPhone === '0800000000') {
    return res.status(400).json({
      ok: false,
      code: PAYOUT_NOT_CONFIGURED_CODE,
      error: voucherNoPayoutMessage()
    });
  }
  const redeemed = await redeemTrueMoneyVoucher(
    STORE_DATA_DIR,
    req.body?.voucherUrl,
    cfg.WalletPhone,
    { source: 'web_wallet_topup', discordUserId: session.user.id }
  );
  if (!redeemed.ok) {
    return res.status(redeemed.status || 400).json({ ok: false, code: redeemed.code || 'VOUCHER_REDEEM_FAILED', error: redeemed.error });
  }
  try {
    const out = store.recordWalletTopup(
      session.user.id,
      redeemed.amount,
      redeemed.code,
      redeemed.payer ? `เติมซองจาก ${redeemed.payer}` : 'เติมเงินด้วยซองอั่งเปา'
    );
    const duplicate = Boolean(out.duplicate);
    const recovered = Boolean(redeemed.duplicate && !out.duplicate);
    res.json({
      ok: true,
      amountReceived: redeemed.amount,
      payer: redeemed.payer,
      balance: out.balance,
      duplicate,
      recovered,
      ref: out.ref || '',
      messageTh: voucherTopupSuccessMessage({
        amount: redeemed.amount, balance: out.balance, ref: out.ref, duplicate, recovered
      })
    });
  } catch (err) {
    const conflict = err.code === 'WALLET_IDEMPOTENCY_CONFLICT';
    res.status(conflict ? 409 : 500).json({
      ok: false,
      code: conflict ? 'VOUCHER_ALREADY_USED' : 'TOPUP_FAILED',
      error: conflict ? 'ซองนี้ใช้ไปแล้ว ไม่ได้เติมเงินซ้ำ เช็กยอดกระเป๋าได้เลย ถ้ายอดไม่ตรง ทักแอดมินพร้อมเวลาที่กดเติม' : err.message
    });
  }
});

// ปลายทางเงินของออเดอร์ตัดสินที่เซิร์ฟเวอร์ ออเดอร์ยศใช้เบอร์เซิร์ฟของตัวเองเท่านั้น
// เซิร์ฟไม่ตั้งเบอร์ = คืน '' ให้ชั้นจ่ายเงินบล็อกทันที ไม่หยิบเบอร์ร้านหลักมาแทน
function resolveOrderWalletPhone(order) {
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  const guildId = String(order?.guildId || order?.items?.[0]?.guildId || '').trim();
  const gs = /^\d{15,22}$/.test(guildId) ? store.getGuildSettings(guildId) : null;
  return resolveOrderReceiverPhone(order, {
    guildWalletPhone: gs?.walletPhone || '',
    mainWalletPhone: cfg.WalletPhone
  });
}

app.get('/api/store/orders/:ref/promptpay', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const secret = String(req.query.secret || req.get('x-order-secret') || '');
  const order = guardOrderLookup(req, res, req.params.ref, secret, session?.user?.id || '');
  if (!order) return;
  const targetPhone = resolveOrderWalletPhone(order);
  if (!targetPhone) {
    // ตอบทันทีว่ายังไม่ตั้งเบอร์ หน้าเว็บหยุดตัวหมุนแล้วโชว์ทางเลือก ไม่ค้างที่กำลังสร้าง QR
    return res.json(promptPayNotConfiguredResponse(order));
  }
  const remaining = Math.max(1, Math.round((Number(order.price) - Number(order.paidAmount || 0)) * 100) / 100);
  try {
    const payload = buildPromptPayPayload(targetPhone, remaining);
    const qrDataUrl = await QRCode.toDataURL(payload, { width: 260, margin: 2, color: { dark: '#09090b', light: '#ffffff' } });
    // QR เฉพาะออเดอร์ผูก checkout session ยอดล็อก + หมดอายุ 30 นาที
    const checkout = checkoutTrust.openCheckoutSession({
      order,
      idempotencyKey: String(req.query.idempotencyKey || req.get('idempotency-key') || '')
    });
    res.json({
      ok: true,
      ref: order.ref,
      amount: remaining,
      checkoutSession: checkout.ok ? checkout.session : null,
      ...publicReceiverPhoneInfo(targetPhone, { guild: order.source === 'guild_role' }),
      configured: true,
      // ไม่ส่ง payload ดิบออกไป ในนั้นมีเบอร์รับเงินเต็มแบบอ่านออก
      // หน้าเว็บใช้แค่รูป QR กับเบอร์ปิดบังก็พอ
      qrDataUrl
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/store/referral', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.json({ ok: true, authenticated: false, profile: null });
  }
  try {
    const profile = store.getOrCreateReferralProfile(session.user.id);
    res.json({ ok: true, authenticated: true, profile });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/store/affiliate-report', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบด้วย Discord ก่อน' });
  }
  try {
    res.json({ ok: true, report: store.getAffiliateReport(session.user.id) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/minigame/config', (_req, res) => {
  res.json({ ok: true, config: store.getArcadeConfig() });
});

app.get('/api/minigame/me', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const sessionKey = String(req.query.sessionKey || sid || req.ip || 'guest');
  res.json({
    ok: true,
    profile: store.getPlayerArcadeProfile({
      discordUserId: session?.user?.id || '',
      sessionKey
    })
  });
});

app.get('/api/minigame/season', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const sessionKey = String(req.query.sessionKey || sid || req.ip || 'guest');
  res.json({
    ok: true,
    season: store.getWeeklyArcadeSeason({
      discordUserId: session?.user?.id || '',
      sessionKey
    })
  });
});

app.get('/api/minigame/leaderboard', (req, res) => {
  const mode = String(req.query.mode || '').trim();
  res.json({ ok: true, leaderboard: store.listMinigameLeaderboard(mode) });
});

app.post('/api/minigame/start', aiLimiter, (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  try {
    const gameMode = String(req.body?.gameMode || 'star_catcher');
    const started = store.issueMinigamePlayToken({
      discordUserId: session?.user?.id || '',
      sessionKey: req.body?.sessionKey || sid || req.ip || 'guest',
      gameMode
    });
    res.json({ ok: true, ...started });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/minigame/complete', aiLimiter, (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  try {
    const gameMode = String(req.body?.gameMode || 'star_catcher');
    const result = store.completeMinigamePlay({
      discordUserId: session?.user?.id || '',
      sessionKey: req.body?.sessionKey || sid || req.ip || 'guest',
      gameMode,
      score: req.body?.score,
      combo: req.body?.combo,
      playToken: String(req.body?.playToken || ''),
      chosenChestIndex: Number(req.body?.chosenChestIndex) || 0
    });
    res.json({
      ok: true,
      reward: result,
      leaderboard: store.listMinigameLeaderboard(gameMode)
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/store/my-coupons', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.json({ ok: true, authenticated: false, coupons: [] });
  }
  res.json({
    ok: true,
    authenticated: true,
    coupons: store.listUserSavedCoupons(session.user.id)
  });
});

app.post('/api/store/my-coupons', voucherLimiter, (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบ Discord ก่อน' });
  }
  try {
    const coupons = store.saveUserCoupon(session.user.id, {
      code: req.body?.code,
      label: req.body?.label,
      source: req.body?.source,
      discountValue: req.body?.discountValue
    });
    if (!coupons) {
      return res.status(400).json({ ok: false, error: 'รหัสคูปองไม่ถูกต้อง' });
    }
    res.json({ ok: true, coupons });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/store/my-coupons/:code', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบ Discord ก่อน' });
  }
  store.removeUserSavedCoupon(session.user.id, req.params.code);
  res.json({ ok: true, coupons: store.listUserSavedCoupons(session.user.id) });
});

app.delete('/api/store/my-coupons-cleanup', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบ Discord ก่อน' });
  }
  const out = store.cleanupUserDeadCoupons(session.user.id);
  res.json({ ok: true, ...out });
});

app.post('/api/store/coupons/status-batch', voucherLimiter, (req, res) => {
  const codes = Array.isArray(req.body?.codes) ? req.body.codes : [];
  res.json({ ok: true, statuses: store.enrichCouponCodesStatus(codes) });
});

app.get('/api/store/warranty-claims', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const orderRef = String(req.query.orderRef || '').trim().toUpperCase();
  const secret = String(req.query.secret || '').trim();
  if (orderRef) {
    const order = store.getOrderRaw(orderRef);
    const ownerMatch = Boolean(session?.user?.id && order?.discordUserId === session.user.id);
    const secA = Buffer.from(secret);
    const secB = Buffer.from(String(order?.receiptSecret || ''));
    const secretMatch = secA.length > 0 && secA.length === secB.length && crypto.timingSafeEqual(secA, secB);
    if (!ownerMatch && !secretMatch) {
      return res.status(403).json({ ok: false, error: 'ไม่มีสิทธิ์ดูประวัติเคลมของออเดอร์นี้' });
    }
    return res.json({ ok: true, claims: store.listWarrantyClaims({ orderRef }) });
  }
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบ Discord ก่อน' });
  }
  res.json({ ok: true, claims: store.listWarrantyClaims({ discordUserId: session.user.id }) });
});

app.post('/api/store/warranty-claims', voucherLimiter, (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const banMsg = assertNotStoreBanned(session?.user?.id);
  if (banMsg) return res.status(403).json({ ok: false, error: banMsg });
  try {
    // หลักฐานที่ยังเป็น URL โฟลเดอร์สาธารณะ (หน้าเว็บรุ่นเก่า) ย้ายเข้า private ก่อนผูกเคลม
    let proofUrl = String(req.body?.proofUrl || '');
    const parsedProof = parseClaimProofUrl(proofUrl);
    if (parsedProof?.kind === 'legacy') {
      const moved = moveLegacyClaimProofToPrivate({
        publicDir: UPLOADS_DIR,
        privateDir: PRIVATE_CLAIM_PROOFS_DIR,
        filename: parsedProof.filename
      });
      if (moved.ok) proofUrl = moved.url;
    }
    const claim = store.submitWarrantyClaim({
      orderRef: req.body?.orderRef,
      receiptSecret: req.body?.receiptSecret,
      discordUserId: session?.user?.id || '',
      reason: req.body?.reason,
      proofUrl
    });
    bot.notifyWarrantyClaim(claim);
    res.status(201).json({ ok: true, claim });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/templates', (req, res) => {
  const kind = String(req.query.kind || '').trim();
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const actor = auth.getActorInfo(req);
  res.json({
    ok: true,
    templates: store.listCommunityTemplates(kind, {
      viewerUserId: session?.user?.id || '',
      viewerIsAdmin: Boolean(actor?.authenticated && actor?.isOwner)
    })
  });
});

app.post('/api/templates', aiLimiter, (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  try {
    const created = store.publishCommunityTemplate({
      kind: req.body?.kind === 'card' ? 'card' : 'blueprint',
      title: req.body?.title,
      description: req.body?.description,
      authorTag: session?.user?.global_name || session?.user?.username || req.body?.authorTag || 'Community Creator',
      authorId: session?.user?.id || '',
      payload: req.body?.payload
    });
    res.status(201).json({ ok: true, template: created });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/templates/:id', aiLimiter, (req, res) => {
  if (req.headers.cookie && !isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const actor = auth.getActorInfo(req);
  const isOwner = Boolean(actor?.authenticated && actor?.isOwner);
  const actorId = session?.user?.id || '';
  if (!isOwner && !actorId) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบ Discord ก่อนลบเทมเพลต' });
  }
  const out = store.deleteCommunityTemplate(req.params.id, { actorId, isOwner });
  if (!out.ok) {
    return res.status(out.status || 400).json({ ok: false, error: out.error });
  }
  if (isOwner && actorId !== out.id) {
    auditFromReq(req, 'template_delete', 'template', out.id, `ลบเทมเพลตชุมชน "${out.title || out.id}"`);
  }
  res.json({ ok: true, deletedId: out.id });
});

app.post('/api/templates/:id/use', aiLimiter, (req, res) => {
  if (req.headers.cookie && !isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  if (!store.incrementTemplateUse(req.params.id)) {
    return res.status(404).json({ ok: false, error: 'ไม่พบเทมเพลตนี้' });
  }
  res.json({ ok: true });
});

app.get('/api/store/site-config', (_req, res) => {
  // สาธารณะเห็นเฉพาะโค้ดโปรโมชั่นที่ใช้ได้จริงตอนนี้ โค้ดหมดสิทธิ์แบนเนอร์ต้องไม่โฆษณาต่อ
  res.json({ ok: true, config: store.getSiteConfig({ public: true }) });
});

app.get('/api/store/checkin', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  res.json({ ok: true, ...store.getUserCheckinStatus(session?.user?.id || '') });
});

app.post('/api/store/checkin', aiLimiter, (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบ Discord ก่อนกดเช็คอินรายวัน' });
  }
  try {
    const out = store.claimDailyCheckin(session.user.id);
    // ประวัติกระเป๋าต้องมีบรรทัดเช็กอินของวันนี้เสมอ ถ้าบันทึกตอนเคลมหลุด
    // (คนละโปรเซส/รายการแทรก) เติมป้ายให้แถวเดิมตรงนี้ ไม่สร้างยอดซ้ำ
    const checkinRef = `CHK-${out.lastCheckinDate || ''}`;
    let transactions = store.listWalletTransactions(session.user.id, 30);
    if (out.lastCheckinDate && !transactions.some(tx => tx.kind === 'checkin' && tx.ref === checkinRef)) {
      store.recordWalletTransaction({
        discordUserId: session.user.id,
        kind: 'checkin',
        amount: out.rewardAmount,
        balanceAfter: out.balance,
        ref: checkinRef,
        note: `โบนัสเช็คอินรายวัน (ต่อเนื่องวันที่ ${out.streak})`
      });
      transactions = store.listWalletTransactions(session.user.id, 30);
    }
    res.json({ ok: true, ...out, transactions });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/store/my-roles', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.json({ ok: true, authenticated: false, roles: [] });
  }
  const grants = store.listUserRoleGrants(session.user.id).map(g => {
    const knownGuild = (bot.runtime.guilds || []).find(bg => String(bg.id) === String(g.guildId))
      || (session.guilds || []).find(sg => String(sg.id) === String(g.guildId));
    return {
      ...g,
      guildName: knownGuild?.name || `Server ${String(g.guildId).slice(-4)}`
    };
  });
  res.json({ ok: true, authenticated: true, roles: grants });
});

app.get('/api/store/restock-alerts', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.json({ ok: true, productIds: [] });
  }
  res.json({ ok: true, productIds: store.listUserRestockAlerts(session.user.id) });
});

app.post('/api/store/restock-alerts', aiLimiter, (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบ Discord ก่อนตั้งแจ้งเตือนเติมสต็อก' });
  }
  try {
    const out = store.toggleRestockAlert(req.body?.productId, session.user.id);
    res.json({ ok: true, ...out, productIds: store.listUserRestockAlerts(session.user.id) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

async function resolveVerifiedDecosProduct(productId, profitPercent) {
  const cleanId = String(productId || '').trim();
  if (!cleanId || !/^[A-Za-z0-9_-]{3,80}$/.test(cleanId)) {
    return null;
  }
  // Check cached catalog first
  const cachedAll = [
    ...(xmCatalogCache?.data?.newProducts || []),
    ...(xmCatalogCache?.data?.popularProducts || []),
    ...((xmCatalogCache?.data?.collections || []).flatMap(c => c.items || []))
  ];
  const hit = cachedAll.find(p => String(p.id) === cleanId || String(p.slug) === cleanId);
  if (hit && Number(hit.salePrice) > 0 && xmCatalogCache.profitKey === Number(profitPercent || 0) && Date.now() < xmCatalogCache.expiresAt) {
    return {
      productId: String(hit.id),
      title: String(hit.nameTh || hit.name || 'Discord Decoration').slice(0, 120),
      price: Math.max(1, Math.round(Number(hit.salePrice) * 100) / 100)
    };
  }
  try {
    const directRes = await fetch(`${XM_API_BASE}/api/v2/products/${encodeURIComponent(cleanId)}`, {
      signal: AbortSignal.timeout(8000)
    });
    const directJson = await directRes.json().catch(() => null);
    const prod = directJson?.data?.product || directJson?.data || null;
    if (directRes.ok && directJson?.status === 'success' && prod && prod.available !== false && Number(prod.price) > 0) {
      const mapped = mapXmProduct(prod, profitPercent);
      return {
        productId: String(mapped.id),
        title: String(mapped.nameTh || mapped.name || 'Discord Decoration').slice(0, 120),
        price: Math.max(1, Math.round(Number(mapped.salePrice) * 100) / 100)
      };
    }
  } catch {}
  try {
    const searchRes = await fetch(`${XM_API_BASE}/api/v2/products?q=${encodeURIComponent(cleanId)}&limit=10`, {
      signal: AbortSignal.timeout(8000)
    });
    const searchJson = await searchRes.json().catch(() => null);
    const found = (searchJson?.data?.products || []).find(p =>
      p.available && Number(p.price) > 0 && (String(p.id) === cleanId || String(p.slug) === cleanId)
    );
    if (found) {
      const mapped = mapXmProduct(found, profitPercent);
      return {
        productId: String(mapped.id),
        title: String(mapped.nameTh || mapped.name || 'Discord Decoration').slice(0, 120),
        price: Math.max(1, Math.round(Number(mapped.salePrice) * 100) / 100)
      };
    }
  } catch {}
  return null;
}

app.post('/api/store/orders', orderLimiter, async (req, res) => {
  if (req.headers.cookie && !isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  try {
    const sid = req.cookies?.[SESSION_COOKIE_NAME];
    const session = getDiscordSession(sid);
    const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
    const body = { ...(req.body || {}) };
    // ธงจำลองตัดสินฝั่งเซิร์ฟเวอร์เท่านั้น ลูกค้าส่งเองแล้วใบจริงจะกลายเป็น
    // ใบจำลอง ไม่มีปุ่มจ่ายต่อและถูกกวาดด้วยเวลาใบจำลอง
    delete body.isTest;
    delete body.testMode;
    delete body.testReason;
    if (session?.user?.id) {
      body.discordUserId = String(session.user.id);
      body.verifiedDiscord = true;
    } else {
      body.verifiedDiscord = false;
    }
    const banMsg = assertNotStoreBanned(body.discordUserId) || assertNotStoreBanned(session?.user?.id);
    if (banMsg) return res.status(403).json({ ok: false, error: banMsg });

    // Server-side price verification for all DeCoS items (blocks client price tampering)
    if (Array.isArray(body.items) && body.items.length > 0) {
      const verifiedItems = [];
      for (const rawItem of body.items.slice(0, 15)) {
        if (rawItem?.source === 'decos') {
          const verified = await resolveVerifiedDecosProduct(rawItem.productId, cfg.ProfitPercent);
          if (!verified) {
            return res.status(400).json({ ok: false, error: 'ไม่พบกรอบโปรไฟล์นี้ในแคตตาล็อก หรือยืนยันราคาจากระบบกลางไม่ได้' });
          }
          verifiedItems.push({
            ...rawItem,
            source: 'decos',
            productId: verified.productId,
            title: verified.title,
            decosName: verified.title,
            price: verified.price,
            decosPrice: verified.price,
            serverVerifiedPrice: true
          });
        } else {
          verifiedItems.push(rawItem);
        }
      }
      body.items = verifiedItems;
    } else if (body.source === 'decos') {
      const verified = await resolveVerifiedDecosProduct(body.productId, cfg.ProfitPercent);
      if (!verified) {
        return res.status(400).json({ ok: false, error: 'ไม่พบกรอบโปรไฟล์นี้ในแคตตาล็อก หรือยืนยันราคาจากระบบกลางไม่ได้' });
      }
      body.productId = verified.productId;
      body.decosName = verified.title;
      body.decosPrice = verified.price;
      body.serverVerifiedPrice = true;
    }

    body.idempotencyKey = req.get('Idempotency-Key') || body.idempotencyKey || '';
    if (!String(body.idempotencyKey).trim()) {
      return res.status(400).json({
        ok: false,
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        error: 'หน้าเว็บรุ่นนี้เก่าเกินไป รีเฟรชหน้าแล้วสั่งซื้ออีกครั้ง เพื่อกันออเดอร์ซ้ำจากการกดซ้ำ'
      });
    }
    const order = store.createWebOrder(body);
    // ตัวเลข funnel ขั้นสร้างออเดอร์ นับครั้งเดียวต่อใบ ใบจำลองแยกถังเอง
    if (!order.duplicate) {
      try { analytics.recordShopOrderStep(order, 'order_created', { channel: 'web' }); } catch {}
    }
    bot.notifyWebOrder(order, order.giftDiscordId ? 'ออเดอร์ของขวัญใหม่จาก /store' : 'ออเดอร์ใหม่จาก /store');
    if (!order.duplicate && order.status === 'pending_payment') {
      bot.sendCustomerOrderDm(order, 'ออเดอร์ของคุณรอจ่ายเงินอยู่ กดจ่ายต่อใบเดิมได้เลย');
    }
    res.status(order.duplicate ? 200 : 201).json({
      ok: true,
      duplicate: Boolean(order.duplicate),
      order: {
        ref: order.ref,
        receiptSecret: order.receiptSecret,
        source: order.source || '',
        guildId: order.guildId || '',
        channelTh: order.source === 'guild_role' ? 'ซื้อผ่านหน้าร้านประจำเซิร์ฟ' : 'ซื้อผ่านหน้าร้านเว็บ',
        isTest: Boolean(order.isTest),
        testReason: order.testReason || '',
        ...orderPayInfo(order),
        title: order.title,
        category: order.category,
        items: order.items,
        price: order.price,
        fullPrice: order.fullPrice,
        paymentPlan: order.paymentPlan,
        depositPaid: order.depositPaid,
        originalPrice: order.originalPrice,
        couponCode: order.couponCode,
        discountAmount: order.discountAmount,
        paidAmount: order.paidAmount,
        giftDiscordId: order.giftDiscordId,
        giftMessage: order.giftMessage,
        referralCode: order.referralCode,
        guildId: order.guildId || '',
        serviceStatus: order.serviceStatus || '',
        status: order.status,
        createdAt: order.createdAt,
        entitlement: entitlementForOrder(order)
      },
      ...publicReceiverPhoneInfo(cfg.WalletPhone)
    });
  } catch (err) {
    res.status(err.code === 'IDEMPOTENCY_CONFLICT' ? 409 : 400)
      .json({ ok: false, error: err.message, code: err.code || '' });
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
        const msg = json?.error?.message || data?.message || 'คลังกรอบโปรไฟล์ตอบกลับไม่สำเร็จ ทีมงานจะส่งมอบให้เอง';
        return { ok: false, error: msg, httpStatus: apiRes.status >= 400 ? apiRes.status : 502 };
      }
      gifts.forEach(g => allGifts.push(items.length > 1 ? `${item.title}: ${g}` : g));
    }
    const combined = [order.deliveredItem, ...allGifts].filter(Boolean).join('\n');
    const updated = store.deliverExternalWebOrder(order.ref, combined);
    return { ok: true, order: updated, gifts: allGifts };
  } catch (err) {
    return { ok: false, error: 'เชื่อมต่อคลังกรอบโปรไฟล์ไม่สำเร็จ ทีมงานจะส่งมอบให้เอง', httpStatus: 502 };
  }
}

const orderSseClients = new Map();

function broadcastOrderUpdate(orderRef) {
  const cleanRef = String(orderRef || '').trim().toUpperCase();
  let subs;
  try { subs = orderSseClients.get(cleanRef); } catch { return; }
  if (!subs || subs.size === 0) return;
  for (const sub of [...subs]) {
    try {
      const pub = store.getPublicOrderByRef(cleanRef, sub.secret, sub.discordUserId);
      if (!pub) continue;
      // สิทธิ์หลังจ่ายแนบเฉพาะใบที่พิสูจน์เจ้าของแล้ว รู้แค่เลขออเดอร์ห้ามเห็นเซิร์ฟ/โทเคน
      const payload = pub.authorized
        ? { ...pub, entitlement: entitlementForOrder(store.getOrderRaw(cleanRef)) }
        : pub;
      sub.res.write(`event: order:update\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
      subs.delete(sub);
    }
  }
}

// เซิร์ฟหลักของร้านกับยศลูกค้าหลังซื้อของจริง เจ้าของตั้งรหัสเซิร์ฟและรหัสยศ
// ไว้ในค่าตั้งบอทหรือตัวแปรสภาพแวดล้อม ไม่ตั้ง = ไม่เดาเซิร์ฟหรือยศแทนเจ้าของ
function mainGuildRoleConfig() {
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  const guildId = String(process.env.MEOVV_MAIN_GUILD_ID || cfg.MainGuildId || '').replace(/\D/g, '');
  const roleId = String(process.env.MEOVV_ROLE_CUSTOMER_ID || cfg.Role_Customer_ID || '').replace(/\D/g, '');
  const guildName = (Array.isArray(bot.runtime?.guilds) ? bot.runtime.guilds : [])
    .find(g => String(g.id) === guildId)?.name || '';
  return {
    guildId: /^\d{15,22}$/.test(guildId) ? guildId : '',
    roleId: /^\d{15,22}$/.test(roleId) ? roleId : '',
    guildName
  };
}

function guildNameFor(guildId) {
  return (Array.isArray(bot.runtime?.guilds) ? bot.runtime.guilds : [])
    .find(g => String(g.id) === String(guildId || ''))?.name || '';
}

// มอบยศหลังจ่ายครบ: ยศของสินค้าไปเซิร์ฟของออเดอร์ ส่วนยศลูกค้าไปเซิร์ฟหลัก
// ของร้านเสมอ ออเดอร์จำลองไม่มอบยศจริง คืนรายละเอียดไว้บอกผู้ซื้อว่าได้ยศอะไร

// ค่าตั้งร้านรวมค่าจากสภาพแวดล้อม เซิร์ฟหลัก/ยศลูกค้า/ยศแพ็กตั้งได้ทั้งสองทาง
function shopConfig() {
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  return {
    ...cfg,
    MainGuildId: process.env.MEOVV_MAIN_GUILD_ID || cfg.MainGuildId || '',
    Role_Customer_ID: process.env.MEOVV_ROLE_CUSTOMER_ID || cfg.Role_Customer_ID || '',
    Role_PlanPro_ID: process.env.MEOVV_ROLE_PLAN_PRO_ID || cfg.Role_PlanPro_ID || '',
    Role_PlanStudio_ID: process.env.MEOVV_ROLE_PLAN_STUDIO_ID || cfg.Role_PlanStudio_ID || ''
  };
}

// รหัสซองอั่งเปาในออเดอร์ห้ามหลุดออก API ทุกทาง ซองหลายสิทธิ์อาจเหลือยอด
// ใครได้รหัสไปหยิบยอดที่เหลือได้ โชว์แค่เครื่องหมายว่าจ่ายด้วยซอง
function maskOrderVoucherCodes(order) {
  if (!order || !Array.isArray(order.voucherCodes)) return order;
  return {
    ...order,
    voucherCodes: order.voucherCodes.map(code => {
      const raw = String(code || '');
      return raw.includes(':') ? raw : 'VOUCHER:••••';
    })
  };
}

function triggerOrderRoles(order) {
  const roleRecipientId = String(order.giftDiscordId || order.discordUserId || '').trim();
  if (!/^\d{15,22}$/.test(roleRecipientId) || order.isTest) {
    return { triggered: false, roles: [], mainGuildRole: null };
  }
  let anyTriggered = false;
  const roles = [];
  const grant = (guildId, entry, mainGuild = false) => {
    if (!/^\d{15,22}$/.test(String(guildId || ''))) return;
    const res = bot.grantDiscordRole(roleRecipientId, entry.roleId, `meovvverse order ${order.ref}`, guildId);
    if (res.ok) anyTriggered = true;
    roles.push({
      roleId: entry.roleId, title: entry.title, guildId, guildName: guildNameFor(guildId),
      mainGuild, triggered: Boolean(res.ok)
    });
    if (entry.durationDays > 0) {
      try {
        store.recordRoleGrant({
          guildId, discordUserId: roleRecipientId, roleId: entry.roleId,
          roleTitle: entry.title, orderRef: order.ref, durationDays: entry.durationDays
        });
      } catch {}
    }
  };

  // ยศสินค้าลงเซิร์ฟปลายทางที่บันทึกในออเดอร์ ยศลูกค้าและยศแพ็ก
  // ลงเซิร์ฟหลักเสมอ ซื้อบนเว็บหรือใน Discord ก็มอบทันที ไม่รอแอดมิน
  const cfg = shopConfig();
  const destinationGuildId = destinationGuildIdForOrder(order);
  for (const entry of planOrderRoleGrants(order, cfg, destinationGuildId)) {
    grant(entry.guildId, entry, entry.mainGuild);
  }
  return {
    triggered: anyTriggered,
    roles,
    mainGuildRole: roles.find(r => r.mainGuild) || null
  };
}

// ตัวทำงานคิวหลังจ่าย ใช้ทั้งตอนจ่ายเสร็จทันทีและรอบลองซ้ำอัตโนมัติทุกนาที
// ห้องส่งมอบเปิดใน Discord จริงเมื่อรู้เซิร์ฟเวอร์ ไม่รู้เซิร์ฟเวอร์ให้เลื่อนรอ
// ไม่ทำเครื่องหมายเสร็จเงียบ ๆ ลูกค้าจะได้ไม่เข้าใจว่าของส่งแล้วทั้งที่ยังไม่ส่ง
async function runPostPayJob(order, job) {
  if (!order) throw new Error(`ไม่พบออเดอร์ ${job.orderRef}`);
  if (job.kind === 'entitlement') {
    // เปิดสิทธิ์แพ็ก/AI เป็นงานคิวของตัวเอง: พังแล้วลองซ้ำตามเวลา ครบครั้งแล้ว
    // ค้าง dead ให้แผงเห็น ไม่ใช่จ่ายแล้ว delivered เงียบทั้งที่โควตาไม่เปิด
    const result = orderFinalizer.finalizeOrderEntitlements(order, {
      guildId: String(job.payload?.guildId || order.guildId || '')
    });
    if (result.errors.length) throw new Error(result.errors.join(' | '));
    if (!result.skipped && String(order.autoDeliverError || '').startsWith('เปิดสิทธิ์ไม่ครบ')) {
      store.markOrderAutoDeliverError(order.ref, '');
    }
    return {
      grants: result.grants.length,
      duplicates: result.duplicates.length,
      skipped: result.skipped || ''
    };
  }
  if (job.kind === 'role_grant') {
    const mainRole = mainGuildRoleConfig();
    const expectedRoles = new Set(
      isSimulatedOrder(order)
        ? []
        : planOrderRoleGrants(order, shopConfig(), destinationGuildIdForOrder(order)).map(e => e.roleId)
    );
    if (!expectedRoles.size || !['paid', 'delivered'].includes(order.status)) return { triggered: false, expected: expectedRoles.size, roles: [] };
    const recipientId = String(order.giftDiscordId || order.discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(recipientId)) {
      throw new Error('ออเดอร์นี้มียศต้องมอบแต่ไม่มีรหัส Discord ผู้รับ แจ้งแอดมินพร้อมเลขออเดอร์');
    }
    const roleResult = triggerOrderRoles(order);
    if (!roleResult.triggered) {
      // บอทออฟไลน์/ส่งคำสั่งให้ยศไม่ได้ ห้ามปิดงานเงียบ เลื่อนไปลองรอบหน้า
      return { defer: true, retryAfterMs: 5 * 60_000, reason: 'บอทยังมอบยศไม่ได้ รอรอบหน้า' };
    }
    return { triggered: true, expected: expectedRoles.size, roles: roleResult.roles, mainGuildRole: roleResult.mainGuildRole };
  }
  if (job.kind === 'customer_dm') {
    const sent = bot.sendCustomerOrderDm(order, 'ใบเสร็จคำสั่งซื้อ meovv ของคุณ');
    if (order.giftDiscordId && order.giftDiscordId !== order.discordUserId && order.status === 'delivered') {
      bot.sendCustomerOrderDm(order, '🎁 คุณได้รับของขวัญจากร้าน meovv!', order.giftDiscordId);
    }
    if (!sent && /^\d{15,22}$/.test(String(order.discordUserId || ''))) {
      return { defer: true, retryAfterMs: 5 * 60_000, reason: 'บอทยังส่ง DM ไม่ได้ รอรอบหน้า' };
    }
    return { sent: Boolean(sent) };
  }
  if (job.kind === 'delivery_room' || job.kind === 'key_send') {
    const guildId = String(job.payload?.guildId || order.guildId || order.items?.[0]?.guildId || '');
    if (!/^\d{15,22}$/.test(guildId)) {
      // ออเดอร์เว็บล้วนไม่มีเซิร์ฟเวอร์ ห้องส่งมอบคือหน้าของที่ฉันซื้อบนเว็บ
      return { room: 'my_orders', path: orderPayPath(order.ref) };
    }
    if (job.kind === 'key_send' && !order.deliveredItem) {
      return { defer: true, retryAfterMs: 5 * 60_000, reason: 'ของยังไม่พร้อมส่ง รอรอบหน้า' };
    }
    const res = await bot.deliveryRoomAction(job.kind, order, guildId);
    if (!res?.ok) {
      if (res?.defer) return { defer: true, retryAfterMs: 5 * 60_000, reason: res.error || 'รอรอบหน้า' };
      throw new Error(res?.error || 'เปิดห้องส่งมอบไม่สำเร็จ');
    }
    return { channelId: res.channelId, created: Boolean(res.created), sent: Boolean(res.sent) };
  }
  return { skipped: true };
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

  // เปิดโควตา AI/สิทธิ์แพ็กผ่าน hook ร่วมกับฝั่งแชท (idempotent กันเปิดซ้ำ)
  const entitlementResult = orderFinalizer.finalizeOrderEntitlements(order);
  // ตัวเลข funnel ขั้นจ่ายสำเร็จ/ได้สิทธิ์ บันทึกที่นี่จุดเดียวของฝั่งเว็บ
  // กันนับซ้ำด้วยเลขใบใน analytics เอง กดเช็กสถานะซ้ำตัวเลขไม่บวม
  if (['paid', 'delivered'].includes(order.status)
    && Number(order.paidAmount || 0) >= Number(order.price || 0) - 0.01
    && Number(order.price || 0) > 0 && !order.refundedAt) {
    try {
      analytics.recordShopOrderStep(order, 'paid');
      if (order.status === 'delivered'
        || entitlementResult.grants.length > 0
        || entitlementResult.duplicates.length > 0) {
        analytics.recordShopOrderStep(order, 'entitlement_granted');
      }
    } catch {}
  }
  if (entitlementResult.errors.length) {
    console.error(`[finalize] ออเดอร์ ${order.ref} เปิดสิทธิ์ไม่ครบ: ${entitlementResult.errors.join(' | ')}`);
    // ติดธงบนออเดอร์ให้เห็นทั้งแอดมินและลูกค้า ไม่ใช่แค่บรรทัดใน log เซิร์ฟเวอร์
    order = store.markOrderAutoDeliverError(
      order.ref, `เปิดสิทธิ์ไม่ครบ: ${entitlementResult.errors.join(' | ')}`
    ) || order;
  } else if (!entitlementResult.skipped && String(order.autoDeliverError || '').startsWith('เปิดสิทธิ์ไม่ครบ')) {
    order = store.markOrderAutoDeliverError(order.ref, '') || order;
  }
  // คิวงานหลังจ่ายแยกชิ้น เก็บถาวร ชิ้นพังลองซ้ำเฉพาะชิ้นนั้น
  let roleGrantTriggered = false;
  let roleGrants = [];
  let mainGuildRole = null;
  if (order.status === 'paid' || order.status === 'delivered') {
    postPayQueue.enqueue(order.ref, undefined, { guildId: String(order.guildId || order.items?.[0]?.guildId || '') });
    const dueNowMs = Date.now();
    for (const job of postPayQueue.listForOrder(order.ref).filter(j =>
      j.state === 'pending'
      || (j.state === 'failed' && (!j.nextAttemptAt || Date.parse(j.nextAttemptAt) <= dueNowMs))
    )) {
      const outcome = await postPayQueue.runJob(job, j => runPostPayJob(order, j));
      if (job.kind === 'role_grant' && outcome?.result?.triggered) {
        roleGrantTriggered = true;
        roleGrants = outcome.result.roles || [];
        mainGuildRole = outcome.result.mainGuildRole || null;
      }
    }
  }
  broadcastOrderUpdate(order.ref);
  return {
    order, decosAutoDelivered, decosNote, roleGrantTriggered, roleGrants, mainGuildRole,
    aiPlanResult: entitlementResult.aiPlanResult,
    planResult: entitlementResult.planResult,
    entitlementResult,
    entitlementErrors: entitlementResult.errors,
    entitlementPending: entitlementResult.pending
  };
}

// จ่ายออเดอร์ได้เฉพาะเจ้าของ ผู้รับของขวัญ หรือคนมีรหัสลับใบเสร็จ
// รู้แค่เลขออเดอร์จ่ายแทนแล้วรับคีย์แทนเจ้าของไม่ได้
function isOrderPayer(req, order, session) {
  const uid = String(session?.user?.id || '');
  if (uid && (uid === String(order?.discordUserId || '') || uid === String(order?.giftDiscordId || ''))) return true;
  const secret = String(req.get('x-order-secret') || req.body?.receiptSecret || '');
  const a = Buffer.from(secret);
  const b = Buffer.from(String(order?.receiptSecret || ''));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.post('/api/store/orders/:ref/pay-voucher', voucherLimiter, async (req, res) => {
  if (req.headers.cookie && !isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const check = store.canAutoDeliverOrder(req.params.ref);
  if (!check.ok) return res.status(check.status).json({ ok: false, error: check.error });
  if (!isOrderPayer(req, check.order, session)) {
    return res.status(403).json({ ok: false, error: 'ออเดอร์นี้ไม่ใช่ของคุณ เปิดจากหน้าเว็บที่สร้างออเดอร์หรือเข้าสู่ระบบเจ้าของก่อนจ่าย' });
  }
  const banMsg = assertNotStoreBanned(session?.user?.id) || assertNotStoreBanned(check.order?.discordUserId);
  if (banMsg) return res.status(403).json({ ok: false, error: banMsg });

  // ลิงก์ว่าง/ผิดรูปแบบเตือนชัดก่อนเช็กเบอร์รับเงิน ไม่แตะซอง ไม่หักเงิน
  const payVoucherError = voucherLinkErrorTh(req.body?.voucherUrl, 'ยืนยัน');
  if (payVoucherError) {
    return res.status(400).json({ ok: false, code: 'VOUCHER_LINK_INVALID', field: 'voucherUrl', error: payVoucherError });
  }
  const targetPhone = resolveOrderWalletPhone(check.order);
  if (!/^0\d{9}$/.test(targetPhone)) {
    // ยังไม่ตั้งเบอร์ (หรือตั้งเป็นเลขพร้อมเพย์บัตรอย่างเดียว) ห้ามแตะซองลูกค้าเลย
    return res.status(400).json({
      ok: false,
      code: PAYOUT_NOT_CONFIGURED_CODE,
      error: check.order.source === 'guild_role'
        ? voucherNoPayoutMessage({ guild: true })
        : voucherNoPayoutMessage()
    });
  }
  const redeemed = await redeemTrueMoneyVoucher(
    STORE_DATA_DIR,
    req.body?.voucherUrl,
    targetPhone,
    { source: 'web_store', orderRef: check.order.ref, discordUserId: check.order.discordUserId || '', guild: check.order.source === 'guild_role' }
  );
  if (!redeemed.ok) {
    return res.status(redeemed.status || 400).json({ ok: false, code: redeemed.code || 'VOUCHER_REDEEM_FAILED', error: redeemed.error });
  }
  const dueBefore = Math.max(0, Math.round((Number(check.order.price || 0) - Number(check.order.paidAmount || 0)) * 100) / 100);

  try {
    const paidOrder = store.recordVoucherOrderPayment(check.order.ref, redeemed.amount, redeemed.code, 'voucher');
    const fin = await finalizePaidOrderDelivery(paidOrder);
    const updated = fin.order;

    if (!paidOrder.duplicate) {
      bot.notifyWebOrder(
        updated,
        fin.entitlementErrors.length
          ? 'รับซองแล้ว แต่เปิดสิทธิ์แพ็ก/AI ไม่ครบ ทีมงานต้องตามให้'
          : updated.status === 'delivered'
            ? (fin.decosAutoDelivered ? 'ชำระซอง & ส่งมอบกรอบ DeCoS อัตโนมัติสำเร็จ' : 'ชำระซองสำเร็จ & ส่งมอบอัตโนมัติ')
            : 'รับซองอั่งเปาแล้ว (จ่ายบางส่วน ยังค้างยอด)'
      );
    }

    const stillDue = Math.max(0, Math.round((Number(updated.price || 0) - Number(updated.paidAmount || 0)) * 100) / 100);
    const excess = Math.max(0, Math.round((Number(redeemed.amount || 0) - dueBefore) * 100) / 100);
    const entitlement = entitlementForOrder(updated, session);
    const roleLines = (fin.roleGrants || []).map(r => r.mainGuild
      ? mainGuildRoleLine({ roleTitle: r.title, guildName: r.guildName, pending: !r.triggered })
      : `ส่งคำสั่งมอบยศ ${r.title} ในเซิร์ฟ ${r.guildName || 'ที่ซื้อไว้'} ให้แล้ว เข้าเซิร์ฟนั้นเช็กยศได้เลย`);
    const whereUse = entitlement?.actions?.length
      ? `ใช้ได้ที่ ${entitlement.actions.map(a => a.labelTh).join(' / ')}${entitlement.discordCommands?.length ? ` หรือพิมพ์ ${entitlement.discordCommands.join(' และ ')} ใน Discord เซิร์ฟที่เลือกไว้` : ''}`
      : updated.deliveredItem
        ? 'ของที่ซื้ออยู่ในหน้าออเดอร์นี้และส่งเข้า DM Discord ให้แล้ว'
        : 'เช็กของที่ซื้อได้ที่หน้าออเดอร์นี้';
    res.json({
      ok: true,
      duplicate: Boolean(paidOrder.duplicate),
      amountReceived: redeemed.amount,
      dueBefore,
      stillDue,
      excess,
      payer: redeemed.payer,
      messageTh: voucherOrderSuccessMessage({
        amount: redeemed.amount,
        orderRef: updated.ref,
        title: updated.title,
        stillDue,
        excess,
        dueBefore,
        entitlementLabel: entitlement?.headlineTh || '',
        whereUse,
        roleLines,
        entitlementErrors: fin.entitlementErrors,
        duplicate: Boolean(paidOrder.duplicate)
      }),
      roleGrantTriggered: fin.roleGrantTriggered,
      roleGrants: fin.roleGrants || [],
      mainGuildRole: fin.mainGuildRole || null,
      decosAutoDelivered: fin.decosAutoDelivered,
      decosNote: fin.decosNote,
      entitlementErrors: fin.entitlementErrors,
      order: {
        ref: updated.ref,
        title: updated.title,
        price: updated.price,
        paidAmount: updated.paidAmount,
        status: updated.status,
        guildId: updated.guildId || '',
        serviceStatus: updated.serviceStatus || '',
        autoDeliverError: updated.autoDeliverError || '',
        deliveredItem: updated.status === 'delivered' ? updated.deliveredItem : null,
        entitlement: entitlementForOrder(updated, session)
      }
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ยอดสองกระเป๋าของคนที่ล็อกอินอยู่ โชว์คู่กันจะได้เห็นว่าเงินอยู่ฝั่งไหน
// กระเป๋าเว็บใช้จ่ายร้านหลัก กระเป๋าเซิร์ฟใช้จ่ายยศของเซิร์ฟนั้น
app.get('/api/store/guild-wallet/:guildId', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบด้วย Discord ก่อนดูยอดกระเป๋า' });
  }
  try {
    const balances = store.getWalletBalances(req.params.guildId, session.user.id);
    return res.json({ ok: true, webBalance: balances.webBalance, guildBalance: balances.guildBalance });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

// โอนกระเป๋าเว็บเข้ากระเป๋าเซิร์ฟทางเดียว โอนกลับไม่ได้
// คีย์กันซ้ำมาจากหน้าเว็บต่อการกดหนึ่งครั้ง กดซ้ำไม่โอนสองรอบ
app.post('/api/store/guild-wallet/:guildId/transfer', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบด้วย Discord ก่อนโอนเงิน' });
  }
  try {
    const key = String(req.body?.idempotencyKey || '').trim();
    if (!key) return res.status(400).json({ ok: false, error: 'รายการโอนต้องมีรหัสกันโอนซ้ำ' });
    const out = store.transferWebToGuildWallet({
      guildId: req.params.guildId,
      userId: session.user.id,
      amount: req.body?.amount,
      idempotencyKey: `web:${session.user.id}:${key}`.slice(0, 120)
    });
    return res.json({ ok: true, ...out });
  } catch (err) {
    const status = err.code === 'INSUFFICIENT_BALANCE' ? 400 : 400;
    return res.status(status).json({ ok: false, error: err.message, code: err.code || '' });
  }
});

app.post('/api/store/orders/:ref/pay-wallet', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบด้วย Discord ก่อนชำระด้วยยอดกระเป๋า' });
  }
  try {
    const existing = store.getOrderRaw(String(req.params.ref || '').trim().toUpperCase());
    if (!existing || !isOrderPayer(req, existing, session)) {
      return res.status(403).json({ ok: false, error: 'ออเดอร์นี้ไม่ใช่ของคุณ ชำระด้วยกระเป๋าแทนเจ้าของไม่ได้' });
    }
    const result = store.payOrderWithWallet(req.params.ref, session.user.id);
    const fin = await finalizePaidOrderDelivery(result.order);
    const updated = fin.order;
    bot.notifyWebOrder(updated, fin.entitlementErrors.length ? 'หักกระเป๋าแล้ว แต่เปิดสิทธิ์แพ็ก/AI ไม่ครบ ทีมงานต้องตามให้' : 'ชำระด้วยยอดกระเป๋าสำเร็จ');
    res.json({
      ok: true,
      amountReceived: result.paid,
      balance: result.balance,
      roleGrantTriggered: fin.roleGrantTriggered,
      decosAutoDelivered: fin.decosAutoDelivered,
      decosNote: fin.decosNote,
      entitlementErrors: fin.entitlementErrors,
      order: {
        ref: updated.ref,
        title: updated.title,
        price: updated.price,
        fullPrice: updated.fullPrice,
        paymentPlan: updated.paymentPlan,
        depositPaid: updated.depositPaid,
        paidAmount: updated.paidAmount,
        status: updated.status,
        guildId: updated.guildId || '',
        serviceStatus: updated.serviceStatus || '',
        autoDeliverError: updated.autoDeliverError || '',
        deliveredItem: updated.status === 'delivered' ? updated.deliveredItem : null,
        entitlement: entitlementForOrder(updated, session)
      }
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/store/orders/:ref/pay-balance', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) {
    return res.status(401).json({ ok: false, error: 'เข้าสู่ระบบด้วย Discord ก่อนชำระงวดสุดท้าย' });
  }
  try {
    const existing = store.getOrderRaw(String(req.params.ref || '').trim().toUpperCase());
    if (!existing || !isOrderPayer(req, existing, session)) {
      return res.status(403).json({ ok: false, error: 'ออเดอร์นี้ไม่ใช่ของคุณ ชำระงวดสุดท้ายแทนเจ้าของไม่ได้' });
    }
    const result = store.payOrderWithWallet(req.params.ref, session.user.id);
    const fin = await finalizePaidOrderDelivery(result.order);
    const updated = fin.order;
    bot.notifyWebOrder(updated, fin.entitlementErrors.length ? 'ชำระงวดสุดท้ายแล้ว แต่เปิดสิทธิ์แพ็ก/AI ไม่ครบ ทีมงานต้องตามให้' : 'ชำระงวดสุดท้ายครบถ้วนแล้ว');
    res.json({
      ok: true,
      amountReceived: result.paid,
      balance: result.balance,
      entitlementErrors: fin.entitlementErrors,
      order: { ref: updated.ref, title: updated.title, price: updated.price, paidAmount: updated.paidAmount, status: updated.status, deliveredItem: updated.status === 'delivered' ? updated.deliveredItem : null, entitlement: entitlementForOrder(updated, session) }
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// ใบจ่ายแล้วแต่สิทธิ์ค้างเพราะไม่รู้เซิร์ฟ (ซื้อก่อนมีตัวเลือกเซิร์ฟ หรือไม่ได้ใส่รหัสในหมายเหตุ)
// เจ้าของใบเลือกเซิร์ฟเองตรงนี้ ระบบเปิดโควตาให้ทันที ไม่ต้องรอแอดมินและไม่ต้องจ่ายซ้ำ
// ผูกได้ครั้งเดียวเฉพาะใบที่ยังไม่มีเซิร์ฟ เปลี่ยนเซิร์ฟทีหลังต้องผ่านแอดมิน กันย้ายสิทธิ์ไปมา
app.post('/api/store/orders/:ref/entitlement-guild', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const raw = store.getOrderRaw(String(req.params.ref || '').trim().toUpperCase());
  if (!raw || !isOrderPayer(req, raw, session)) {
    return res.status(403).json({ ok: false, error: 'ออเดอร์นี้ไม่ใช่ของคุณ เปิดจากบัญชีเจ้าของหรือใส่รหัสใบเสร็จก่อนผูกเซิร์ฟ' });
  }
  const guildId = String(req.body?.guildId || '').trim();
  if (!/^\d{15,22}$/.test(guildId)) {
    return res.status(400).json({ ok: false, error: 'เลือกรหัสเซิร์ฟเวอร์ตัวเลข 15–22 หลักก่อน' });
  }
  const before = entitlementForOrder(raw, session);
  if (!before || !before.missingGuild) {
    return res.status(400).json({ ok: false, error: 'ใบนี้ไม่ได้ค้างเรื่องเซิร์ฟอยู่ หรือผูกเซิร์ฟไปแล้ว เปลี่ยนเซิร์ฟแจ้งแอดมินพร้อมเลขออเดอร์' });
  }
  // เก็บรหัสเซิร์ฟลงช่อง guild_id จริง ไม่ใช่แค่ต่อท้ายหมายเหตุ
  // งานเปิดสิทธิ์ที่เคยพังจนหยุดรอต้องปลุกก่อนปิดวงรอบนี้
  const updated = store.setOrderGuildId(raw.ref, guildId);
  postPayQueue.requeue(`${updated.ref}:entitlement`);
  const fin = await finalizePaidOrderDelivery(updated);
  const entitlement = entitlementForOrder(fin.order, session);
  bot.notifyWebOrder(fin.order, fin.entitlementErrors.length
    ? 'ลูกค้าผูกเซิร์ฟให้ออเดอร์ที่สิทธิ์ค้าง แต่เปิดสิทธิ์ยังไม่ครบ ทีมงานต้องตามให้'
    : 'ลูกค้าผูกเซิร์ฟให้ออเดอร์ที่สิทธิ์ค้าง ระบบเปิดสิทธิ์ให้แล้ว');
  if (!fin.entitlementErrors.length) {
    bot.sendCustomerOrderDm(fin.order, 'เปิดสิทธิ์แพ็ก/AI ให้เซิร์ฟของคุณแล้ว');
  }
  broadcastOrderUpdate(fin.order.ref);
  res.json({
    ok: true,
    entitlementErrors: fin.entitlementErrors,
    order: {
      ref: fin.order.ref,
      status: fin.order.status,
      guildId: fin.order.guildId || '',
      autoDeliverError: fin.order.autoDeliverError || '',
      entitlement
    },
    entitlement
  });
});

app.post('/api/store/orders/:ref/pay-slip', voucherLimiter, async (req, res) => {
  if (req.headers.cookie && !isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  try {
    const sid = req.cookies?.[SESSION_COOKIE_NAME];
    const session = getDiscordSession(sid);
    const check = store.canAutoDeliverOrder(req.params.ref);
    if (!check.ok) return res.status(check.status).json({ ok: false, error: check.error });
    if (!isOrderPayer(req, check.order, session)) {
      return res.status(403).json({ ok: false, error: 'ออเดอร์นี้ไม่ใช่ของคุณ เปิดจากหน้าเว็บที่สร้างออเดอร์หรือเข้าสู่ระบบเจ้าของก่อนจ่าย' });
    }
    const banMsg = assertNotStoreBanned(session?.user?.id) || assertNotStoreBanned(check.order?.discordUserId);
    if (banMsg) return res.status(403).json({ ok: false, error: banMsg });

    if (!resolveOrderWalletPhone(check.order)) {
      // ไม่มีบัญชีปลายทางให้เทียบ ห้ามรับสลิปเข้าตรวจและห้ามเผาสลิปใบนี้
      return res.status(400).json({
        ok: false,
        code: PAYOUT_NOT_CONFIGURED_CODE,
        error: payoutNotConfiguredMessage(check.order)
      });
    }
    const rawQr = String(req.body?.rawQr || '').trim();
    // ผูกสลิปกับออเดอร์เมื่อไหร่ ไฟล์ต้องอยู่ private เสมอ: อัปโหลดแบบเดิมที่
    // ค้างในโฟลเดอร์สาธารณะย้ายเข้าตอนนี้เลย ชื่อไฟล์ที่ไม่มีอยู่จริงไม่เก็บ
    let slipImageUrl = '';
    const parsedSlip = parseSlipImageUrl(req.body?.slipImageUrl);
    if (parsedSlip?.kind === 'private' && resolvePrivateSlipPath(PRIVATE_SLIPS_DIR, parsedSlip.filename)) {
      slipImageUrl = privateSlipUrl(parsedSlip.filename);
    } else if (parsedSlip?.kind === 'legacy') {
      const moved = moveLegacySlipToPrivate({
        publicDir: UPLOADS_DIR, privateDir: PRIVATE_SLIPS_DIR, filename: parsedSlip.filename
      });
      if (moved.ok) slipImageUrl = moved.url;
    }
    const manualFallback = Boolean(req.body?.manualFallback);

    const remaining = Math.max(0, Math.round((Number(check.order.price) - Number(check.order.paidAmount || 0)) * 100) / 100);
    const apiCheck = rawQr ? await verifySlipViaApi(rawQr, remaining) : { configured: false };
    const result = store.payOrderWithSlip(req.params.ref, rawQr, apiCheck, slipImageUrl, manualFallback);
    // บันทึกผลตรวจสี่ชั้น (บัญชี/ยอด/ซ้ำ/เวลา) เป็นหลักฐานทุกครั้งที่ส่งสลิป
    let slipCheck = null;
    try {
      slipCheck = checkoutTrust.recordSlipCheck({
        order: check.order,
        slip: {
          ref: result.slip?.ref || '',
          amount: result.amountReceived,
          transferredAt: apiCheck?.transferredAt || req.body?.transferredAt || ''
        },
        apiVerification: apiCheck
      });
    } catch { slipCheck = null; }

    if (result.pendingReview) {
      bot.notifyWebOrder(result.order, `รับสลิป ${result.slip.bankName} (รอตรวจยอด)`);
      broadcastOrderUpdate(result.order.ref);
      return res.json({
        ok: true,
        pendingReview: true,
        slipCheck,
        amountReceived: result.amountReceived,
        bankName: result.slip.bankName,
        slipRef: result.slip.ref,
        order: {
          ref: result.order.ref,
          title: result.order.title,
          price: result.order.price,
          paidAmount: result.order.paidAmount,
          status: result.order.status,
          deliveredItem: null
        }
      });
    }

    const fin = await finalizePaidOrderDelivery(result.order);
    const updated = fin.order;
    bot.notifyWebOrder(updated, fin.entitlementErrors.length ? `ยืนยันสลิป ${result.slip.bankName} แล้ว แต่เปิดสิทธิ์แพ็ก/AI ไม่ครบ ทีมงานต้องตามให้` : `ชำระด้วยสลิป ${result.slip.bankName} สำเร็จ`);
    res.json({
      ok: true,
      pendingReview: false,
      slipCheck,
      amountReceived: result.amountReceived,
      bankName: result.slip.bankName,
      slipRef: result.slip.ref,
      roleGrantTriggered: fin.roleGrantTriggered,
      decosAutoDelivered: fin.decosAutoDelivered,
      decosNote: fin.decosNote,
      entitlementErrors: fin.entitlementErrors,
      order: {
        ref: updated.ref,
        title: updated.title,
        price: updated.price,
        paidAmount: updated.paidAmount,
        status: updated.status,
        guildId: updated.guildId || '',
        serviceStatus: updated.serviceStatus || '',
        autoDeliverError: updated.autoDeliverError || '',
        deliveredItem: updated.status === 'delivered' ? updated.deliveredItem : null,
        entitlement: entitlementForOrder(updated, session)
      }
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});


// --- รอบสอง: แพ็ก ห้องสมุดฟรี ผู้ช่วย AI ชุมชน ---
app.get('/api/plans', (_req, res) => res.json({ ok: true, plans: listPlans() }));
app.get('/api/store/my-plan', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'ล็อกอิน Discord ก่อน' });
  const guildId = String(req.query.guildId || '');
  res.json({ ok: true, subscriptions: planManager.listSubscriptions(session.user.id, { guildId }), effective: guildId ? planManager.getEffectivePlan({ discordUserId: session.user.id, guildId }) : null, summary: planManager.getUserPlanSummary(session.user.id) });
});
// รายการต่ออายุแพ็กและใบค้างจ่าย เห็นชัดทั้งลูกค้าและเจ้าของ แม้ยังไม่มีข้อมูล
app.get('/api/me/renewals', (req, res) => {
  const session = getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME]);
  if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'ล็อกอิน Discord ก่อน' });
  const center = buildRenewalCenter({
    subscriptions: planManager.listSubscriptions(session.user.id),
    orders: store.readWebOrders(),
    viewerDiscordId: session.user.id
  });
  res.json({ ok: true, ...center });
});
app.get('/api/admin/renewals', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !(actor.isOwner || actor.permissions.length)) {
    return res.status(401).json({ ok: false, error: 'ต้องปลดล็อกแอดมินก่อน' });
  }
  const center = buildRenewalCenter({
    subscriptions: planManager.listExpiringSoon(30),
    orders: store.readWebOrders()
  });
  res.json({ ok: true, ...center });
});
// --- Checkout trust: refund/dispute, reconciliation, subscription, receipt ---
app.post('/api/store/orders/:ref/refund-case', voucherLimiter, (req, res) => {
  if (req.headers.cookie && !isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const session = getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME]);
  const secret = String(req.body?.secret || req.get('x-order-secret') || '');
  const order = guardOrderLookup(req, res, req.params.ref, secret, session?.user?.id || '');
  if (!order) return;
  const result = checkoutTrust.openRefundCase({
    order,
    kind: String(req.body?.kind || 'refund'),
    requestedBy: session?.user?.id || 'order-secret',
    amountThb: Number(req.body?.amountThb) || 0,
    reason: String(req.body?.reason || ''),
    idempotencyKey: String(req.body?.idempotencyKey || req.get('idempotency-key') || '')
  });
  if (!result.ok) return res.status(400).json({ ok: false, error: result.reasonTh, code: result.code });
  res.json({ ok: true, ...result });
});
app.get('/api/admin/refund-cases', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !(actor.isOwner || actor.permissions.length)) return res.status(401).json({ ok: false, error: 'ต้องปลดล็อกแอดมินก่อน' });
  res.json({ ok: true, cases: checkoutTrust.listRefundCases({ status: String(req.query.status || '') }) });
});
app.post('/api/admin/refund-cases/:id/decide', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !actor.isOwner) return res.status(401).json({ ok: false, error: 'เฉพาะเจ้าของร้านเท่านั้น' });
  const result = checkoutTrust.decideRefundCase(req.params.id, {
    decisionBy: String(actor.actorId || 'owner'),
    decision: String(req.body?.decision || ''),
    note: String(req.body?.note || '')
  });
  if (!result.ok) return res.status(400).json({ ok: false, error: result.reasonTh, code: result.code });
  auditFromReq(req, 'refund_case_decide', 'refund_case', req.params.id, `ตัดสินเคสคืนเงิน: ${req.body?.decision}`);
  res.json({ ok: true, ...result });
});
app.get('/api/admin/reconciliation', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !(actor.isOwner || actor.permissions.length)) return res.status(401).json({ ok: false, error: 'ต้องปลดล็อกแอดมินก่อน' });
  res.json({ ok: true, reconciliation: checkoutTrust.reconcile(store.readWebOrders()) });
});
app.post('/api/store/subscription/lifecycle', aiLimiter, (req, res) => {
  if (req.headers.cookie && !isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const session = getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME]);
  if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'ล็อกอิน Discord ก่อน' });
  const result = checkoutTrust.setSubscriptionLifecycle({
    discordUserId: session.user.id,
    guildId: String(req.body?.guildId || ''),
    planId: String(req.body?.planId || ''),
    autoRenew: req.body?.autoRenew === undefined ? null : req.body.autoRenew === true,
    renewMode: String(req.body?.renewMode || ''),
    cancelAtPeriodEnd: req.body?.cancelAtPeriodEnd === undefined ? null : req.body.cancelAtPeriodEnd === true,
    cancelNow: req.body?.cancelNow === true
  });
  if (!result.ok) return res.status(400).json({ ok: false, error: result.reasonTh, code: result.code });
  res.json({ ok: true, ...result });
});
app.get('/api/store/orders/:ref/receipt', (req, res) => {
  const session = getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME]);
  const secret = String(req.query.secret || req.get('x-order-secret') || '');
  const order = guardOrderLookup(req, res, req.params.ref, secret, session?.user?.id || '');
  if (!order) return;
  const result = checkoutTrust.issueTaxReceipt({
    order,
    sellerVatRegistered: String(process.env.SELLER_VAT_REGISTERED || '') === '1'
  });
  if (!result.ok) return res.status(400).json({ ok: false, error: result.reasonTh, code: result.code });
  res.json({ ok: true, ...result });
});
app.get('/api/free-library/usage', (_req, res) => res.json({ ok: true, items: freeUsage.usageSummary({ includeZero: true }) }));
app.post('/api/free-library/use', aiLimiter, (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const result = freeUsage.recordUse({ itemId: String(req.body?.itemId || ''), userId: session?.user?.id || '', deviceId: String(req.body?.deviceId || '').slice(0, 128) });
  res.json({ ok: true, ...result, summary: freeUsage.usageSummary({ includeZero: true }) });
});
app.post('/api/ai/agent', aiLimiter, async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'ล็อกอิน Discord ก่อนใช้ผู้ช่วยร้านค้า' });
  try {
    const orders = store.listUserWebOrders(session.user.id).map(o => ({ ...o, discordUserId: session.user.id }));
    const result = await aiAgent.answerCustomer({ message: String(req.body?.message || '').slice(0, 2000), userId: session.user.id, guildId: String(req.body?.guildId || ''), orders, products: store.listPublicStock() });
    res.json({ ok: true, ...result });
  } catch (err) { res.status(400).json({ ok: false, error: err.message }); }
});
// --- meovv AI (เว็บ): แกนเดียวกับบอท /ai ---
// ล็อกอิน Discord (session เดิม) = identity discord:<id> โควตาสมาชิก
// แขก = hash จาก IP+UA+deviceId ที่ client ส่ง ไม่เก็บค่าดิบ
function meovvAiCtx(req) {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  return {
    discordUserId: session?.user?.id || '',
    username: session?.user?.username || '',
    ip: req.ip || req.socket?.remoteAddress || '',
    userAgent: req.get('user-agent') || '',
    deviceId: String(req.body?.deviceId || req.query?.deviceId || req.get('x-device-id') || '').slice(0, 128)
  };
}
function sendMeovvAi(res, result) {
  return res.status(result?.status || 200).json(result?.body || { ok: false, error: 'meovv AI ตอบไม่ได้ชั่วคราว' });
}
async function handleMeovvAi(req, res, run) {
  try {
    return sendMeovvAi(res, await run(meovvAiCtx(req)));
  } catch {
    return res.status(500).json({ ok: false, code: 'meovv_ai_error', error: 'meovv AI ขัดข้องชั่วคราว ลองใหม่อีกครั้ง' });
  }
}
app.get('/api/meovv-ai/catalog', (req, res) => handleMeovvAi(req, res, ctx => meovvAi.catalog(ctx)));
app.get('/api/meovv-ai/me', (req, res) => handleMeovvAi(req, res, ctx => meovvAi.me(ctx)));
app.post('/api/meovv-ai/chat', aiLimiter, (req, res) => handleMeovvAi(req, res, ctx => meovvAi.chatWeb({
  ...ctx,
  message: req.body?.message,
  personaId: req.body?.personaId,
  modelId: req.body?.modelId,
  conversationId: req.body?.conversationId,
  compareModelId: req.body?.compareModelId,
  webSearch: Boolean(req.body?.webSearch),
  deepResearch: Boolean(req.body?.deepResearch),
  mode: String(req.body?.mode || '').slice(0, 24),
  memory: req.body?.memory
})));
app.post('/api/meovv-ai/image', aiLimiter, (req, res) => handleMeovvAi(req, res, ctx => meovvAi.imageWeb({
  ...ctx,
  prompt: req.body?.prompt,
  width: req.body?.width,
  height: req.body?.height,
  seed: req.body?.seed
})));
app.get('/api/meovv-ai/conversations', (req, res) => handleMeovvAi(req, res, ctx => meovvAi.conversations(ctx)));
app.get('/api/meovv-ai/conversations/:id', (req, res) => handleMeovvAi(req, res, ctx => meovvAi.getConversation({ ...ctx, conversationId: req.params.id })));
app.delete('/api/meovv-ai/conversations/:id', aiLimiter, (req, res) => handleMeovvAi(req, res, ctx => meovvAi.deleteConversation({ ...ctx, conversationId: req.params.id })));
app.get('/api/meovv-ai/memory', (req, res) => handleMeovvAi(req, res, ctx => meovvAi.memories(ctx)));
app.post('/api/meovv-ai/memory', aiLimiter, (req, res) => handleMeovvAi(req, res, ctx => meovvAi.addMemory({ ...ctx, content: req.body?.content })));
app.delete('/api/meovv-ai/memory/:id', aiLimiter, (req, res) => handleMeovvAi(req, res, ctx => meovvAi.deleteMemory({ ...ctx, memoryId: req.params.id })));
// ชื่อพหูพจน์ที่ client บางตัวใช้ ชี้ไปตัวเดียวกัน
app.get('/api/meovv-ai/memories', (req, res) => handleMeovvAi(req, res, ctx => meovvAi.memories(ctx)));
app.post('/api/meovv-ai/memories', aiLimiter, (req, res) => handleMeovvAi(req, res, ctx => meovvAi.addMemory({ ...ctx, content: req.body?.content })));
app.delete('/api/meovv-ai/memories/:id', aiLimiter, (req, res) => handleMeovvAi(req, res, ctx => meovvAi.deleteMemory({ ...ctx, memoryId: req.params.id })));

app.get('/api/community/works', (_req, res) => res.json({ ok: true, works: community.listWorks({ status: 'approved' }) }));
app.post('/api/community/works', aiLimiter, (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'ล็อกอิน Discord ก่อนฝากผลงาน' });
  try {
    const work = community.submitWork({ ...req.body, authorId: session.user.id, authorName: session.user.username || '' });
    persistCommunity();
    res.json({ ok: true, work });
  } catch (err) { res.status(400).json({ ok: false, error: err.message, code: err.code || '' }); }
});
app.get('/api/community/giveaways', (_req, res) => res.json({ ok: true, giveaways: community.listGiveaways ? community.listGiveaways() : [] }));

// --- เครื่องมือครีเอเตอร์ round 4 part C: แบบแฟนด้อมไทย ห้องฝากผลงาน,
//     payout pending/approval (no real transfer), advanced affiliate preview,
//     giveaway compliance kit (warning checklist, not legal advice) ---
function creatorOsSession(req) {
  return getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME]);
}
function creatorOsOwner(req) {
  const actor = auth.getActorInfo(req);
  return actor?.authenticated && actor?.isOwner ? actor : null;
}
function creatorOsMutationGuard(req, res) {
  if (req.headers.cookie && !isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    res.status(403).json({ ok: false, error: 'Forbidden origin' });
    return false;
  }
  return true;
}
function creatorOsReply(res, result, { persist = false } = {}) {
  if (!result?.ok) return res.status(400).json({ ok: false, error: result?.reasonTh || 'ทำรายการไม่สำเร็จ', code: result?.code || '', result });
  if (persist && !persistCreatorOs()) {
    return res.status(500).json({ ok: false, error: 'บันทึกสถานะเครื่องมือครีเอเตอร์ไม่สำเร็จ ทักทีมงานหน่อย', result });
  }
  return res.json({ ok: true, ...result });
}
app.get('/api/creator-os/overview', (req, res) => {
  res.json({ ok: true, overview: creatorOsOverview({ planId: String(req.query.planId || 'free') }) });
});
app.get('/api/creator-os/templates', (req, res) => {
  res.json({ ok: true, templates: listCreatorTemplates(String(req.query.category || '') || null) });
});
app.get('/api/creator-os/templates/:id', (req, res) => {
  const result = renderCreatorTemplate(req.params.id, {
    fandomName: String(req.query.fandomName || ''),
    eventName: String(req.query.eventName || ''),
    mainChannelName: String(req.query.mainChannelName || '')
  });
  if (!result.ok) return res.status(result.code === 'not_found' ? 404 : 400).json({ ok: false, error: result.reasonTh, code: result.code });
  res.json({ ok: true, template: result.template });
});
app.post('/api/creator-os/compliance/check', aiLimiter, (req, res) => {
  if (!creatorOsMutationGuard(req, res)) return;
  const input = req.body && typeof req.body === 'object' ? req.body : {};
  res.json({
    ok: true,
    compliance: evaluateGiveawayCompliance(input),
    termsDraftTh: buildGiveawayTermsTh(input)
  });
});
app.get('/api/creator-os/submissions', (req, res) => {
  const scope = String(req.query.scope || 'public');
  if (scope === 'queue') {
    if (!creatorOsOwner(req)) return res.status(401).json({ ok: false, error: 'เฉพาะเจ้าของร้านที่ปลดล็อกแล้วเท่านั้น' });
    return res.json({ ok: true, submissions: submissionRoom.listQueue(), stats: submissionRoom.stats() });
  }
  if (scope === 'mine') {
    const session = creatorOsSession(req);
    if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'ล็อกอิน Discord ก่อน' });
    return res.json({ ok: true, submissions: submissionRoom.listMine(session.user.id) });
  }
  res.json({
    ok: true,
    submissions: submissionRoom.listPublic({
      category: String(req.query.category || ''),
      kind: String(req.query.kind || '')
    })
  });
});
app.post('/api/creator-os/submissions', aiLimiter, (req, res) => {
  if (!creatorOsMutationGuard(req, res)) return;
  const session = creatorOsSession(req);
  if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'ล็อกอิน Discord ก่อนฝากผลงาน' });
  const body = req.body || {};
  const result = submissionRoom.submit({
    authorId: session.user.id,
    authorName: session.user.username || '',
    title: body.title, description: body.description, kind: body.kind,
    category: body.category, url: body.url, license: body.license,
    credit: body.credit, tags: body.tags, attestations: body.attestations,
    payoutEligibleRequested: body.payoutEligibleRequested === true
  });
  creatorOsReply(res, result, { persist: result.ok });
});
app.post('/api/creator-os/submissions/:id/moderate', aiLimiter, (req, res) => {
  if (!creatorOsMutationGuard(req, res)) return;
  const actor = creatorOsOwner(req);
  if (!actor) return res.status(401).json({ ok: false, error: 'เฉพาะเจ้าของร้านที่ปลดล็อกแล้วเท่านั้น' });
  const result = submissionRoom.moderate(req.params.id, {
    moderatorId: String(actor.actorId || 'owner'),
    decision: String(req.body?.decision || ''),
    reason: String(req.body?.reason || '')
  });
  creatorOsReply(res, result, { persist: result.ok });
});
app.post('/api/creator-os/submissions/:id/resubmit', aiLimiter, (req, res) => {
  if (!creatorOsMutationGuard(req, res)) return;
  const session = creatorOsSession(req);
  if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'ล็อกอิน Discord ก่อน' });
  const body = req.body || {};
  const result = submissionRoom.resubmit(req.params.id, {
    authorId: session.user.id,
    title: body.title, description: body.description, url: body.url,
    license: body.license, credit: body.credit, tags: body.tags,
    attestations: body.attestations
  });
  creatorOsReply(res, result, { persist: result.ok });
});
app.post('/api/creator-os/submissions/:id/appeal', aiLimiter, (req, res) => {
  if (!creatorOsMutationGuard(req, res)) return;
  const session = creatorOsSession(req);
  if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'ล็อกอิน Discord ก่อน' });
  const result = submissionRoom.appeal(req.params.id, {
    authorId: session.user.id,
    note: String(req.body?.note || '')
  });
  creatorOsReply(res, result, { persist: result.ok });
});
app.get('/api/creator-os/payout/me', (req, res) => {
  const session = creatorOsSession(req);
  if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'ล็อกอิน Discord ก่อน' });
  res.json({
    ok: true,
    payee: payoutLedger.getPayee(session.user.id),
    summary: payoutLedger.summary(session.user.id),
    payouts: payoutLedger.listPayouts({ creatorId: session.user.id }).map(p => payoutSlaView(p))
  });
});
// ความโปร่งใส payout สาธารณะ: SLA + ยอดค้างรวม ไม่ระบุตัวตนครีเอเตอร์
app.get('/api/creator-os/payout/transparency', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, transparency: payoutPublicTransparency(payoutLedger.exportState().payouts) });
});
// คิวเคลียร์ค้างจ่ายสำหรับเจ้าของร้าน เรียงตามเกิน SLA นานสุดก่อน
app.get('/api/creator-os/payout/queue', (req, res) => {
  if (!creatorOsOwner(req)) return res.status(401).json({ ok: false, error: 'เฉพาะเจ้าของร้านที่ปลดล็อกแล้วเท่านั้น' });
  const all = payoutLedger.exportState().payouts;
  res.json({ ok: true, plan: payoutZeroBacklogPlan(all), queue: payoutAdminQueue(all) });
});
app.post('/api/creator-os/payout/profile', aiLimiter, (req, res) => {
  if (!creatorOsMutationGuard(req, res)) return;
  const session = creatorOsSession(req);
  if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'ล็อกอิน Discord ก่อน' });
  const body = req.body || {};
  // รับเฉพาะป้ายปิดบังปลายทาง — lib จะปฏิเสธเลขบัญชี/เบอร์เต็มเอง
  const result = payoutLedger.registerPayee({
    creatorId: session.user.id,
    method: String(body.method || 'wallet_credit'),
    maskedLabel: String(body.maskedLabel || ''),
    displayName: String(body.displayName || session.user.username || ''),
    consentPdpa: body.consentPdpa === true,
    ageConfirmed18: body.ageConfirmed18 === true,
    taxProfileStatus: String(body.taxProfileStatus || 'not_provided')
  });
  creatorOsReply(res, result, { persist: result.ok });
});
app.post('/api/creator-os/payout/request', aiLimiter, (req, res) => {
  if (!creatorOsMutationGuard(req, res)) return;
  const session = creatorOsSession(req);
  if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'ล็อกอิน Discord ก่อน' });
  const result = payoutLedger.requestPayout({
    creatorId: session.user.id,
    amountThb: Number(req.body?.amountThb) || 0,
    idempotencyKey: String(req.body?.idempotencyKey || '')
  });
  creatorOsReply(res, result, { persist: result.ok });
});
app.post('/api/creator-os/payout/:id/review', aiLimiter, (req, res) => {
  if (!creatorOsMutationGuard(req, res)) return;
  const actor = creatorOsOwner(req);
  if (!actor) return res.status(401).json({ ok: false, error: 'เฉพาะเจ้าของร้านที่ปลดล็อกแล้วเท่านั้น' });
  const reviewerId = String(actor.actorId || 'owner');
  const decision = String(req.body?.decision || '');
  // mark_paid_manual = ยืนยันว่าโอนภายนอกระบบแล้วด้วยมือ ไม่ใช่การโอนผ่านระบบนี้
  const result = decision === 'mark_paid_manual'
    ? payoutLedger.markPaidManual(req.params.id, {
      reviewerId,
      externalRefMasked: String(req.body?.externalRefMasked || ''),
      attestedTransferredOutsideSystem: req.body?.attestedTransferredOutsideSystem === true
    })
    : payoutLedger.reviewPayout(req.params.id, {
      reviewerId,
      decision,
      reason: String(req.body?.reason || '')
    });
  creatorOsReply(res, result, { persist: result.ok });
});
app.post('/api/creator-os/affiliate/evaluate', aiLimiter, (req, res) => {
  if (!creatorOsMutationGuard(req, res)) return;
  const session = creatorOsSession(req);
  if (!session?.user?.id) return res.status(401).json({ ok: false, error: 'ล็อกอิน Discord ก่อน' });
  const body = req.body || {};
  // ประเมินตัวอย่างเท่านั้น (previewOnly) ไม่เครดิตยอดจริงจากข้อมูลที่ผู้ใช้ส่งมา
  const evaluation = evaluateAdvancedAffiliate({
    order: {
      status: 'delivered',
      category: String(body.category || 'service'),
      paidAmount: Number(body.paidAmountThb) || 0,
      discordUserId: String(body.buyerDiscordId || ''),
      referrerDiscordId: session.user.id
    },
    planId: String(body.planId || 'free'),
    stats: body.stats && typeof body.stats === 'object' ? body.stats : {},
    context: body.context && typeof body.context === 'object' ? body.context : {},
    configInput: body.config && typeof body.config === 'object' ? body.config : {}
  });
  res.json({ ok: true, evaluation });
});

app.get('/api/store/reviews', (req, res) => {
  try {
    const data = { reviews: reviewManager.listPublicReviews({ limit: Number(req.query.limit) || 12 }), stats: reviewManager.getReviewStats({}) };
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/store/reviews', reviewLimiter, (req, res) => {
  if (!isTrustedCookieMutation(req, isAllowedRequestOrigin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const banMsg = assertNotStoreBanned(session?.user?.id);
  if (banMsg) return res.status(403).json({ ok: false, error: banMsg });
  try {
    const order = store.getOrderRaw(String(req.body?.orderRef || '').trim().toUpperCase());
    if (!order) return res.status(404).json({ ok: false, error: 'ไม่พบออเดอร์นี้' });
    const receiptVerified = Boolean(req.body?.receiptSecret && order.receiptSecret && String(req.body.receiptSecret) === String(order.receiptSecret));
    const review = reviewManager.createReview({
      order,
      actorDiscordUserId: session?.user?.id || '',
      receiptVerified,
      authorName: req.body?.authorName || session?.user?.username || '',
      rating: req.body?.rating,
      comment: req.body?.comment
    });
    try {
      reviewManager.grantReviewCredit(order.ref, ({ discordUserId, amountThb }) => {
        const balanceAfter = store.adjustBotBalance(discordUserId, amountThb).balance;
        store.recordWalletTransaction({ discordUserId, kind: 'review_credit', amount: amountThb, balanceAfter, ref: order.ref, note: 'เครดิตรีวิวออเดอร์ที่ส่งของแล้ว' });
        return true;
      });
    } catch {}
    res.json({ ok: true, review });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/store/orders/:ref', (req, res) => {
  const secret = String(req.query.secret || req.get('x-order-secret') || '');
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const raw = guardOrderLookup(req, res, req.params.ref, secret, session?.user?.id || '');
  if (!raw) return;
  const order = store.getPublicOrderByRef(raw.ref, secret, session?.user?.id || '');
  // เจ้าของร้านที่ปลดล็อกแล้วเช็กได้โดยไม่ต้องมี secret ของลูกค้า
  // แนบข้อมูลจ่ายต่อจากใบจริง เลขและยอดตรงกับที่แอดมินเห็นเป๊ะ
  const withPay = { ...order, ...orderPayInfo(raw), entitlement: entitlementForOrder(raw, session) };
  res.json({ ok: true, order: order?.authorized ? withPay : { ...withPay, authorized: true } });
});

app.get('/api/store/orders/:ref/stream', (req, res) => {
  const cleanRef = String(req.params.ref || '').trim().toUpperCase();
  const secret = String(req.query.secret || req.get('x-order-secret') || '');
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const rawOrder = guardOrderLookup(req, res, cleanRef, secret, session?.user?.id || '');
  if (!rawOrder) return;
  const initialPub = store.getPublicOrderByRef(cleanRef, secret, session?.user?.id || '');
  const initial = initialPub?.authorized
    ? { ...initialPub, entitlement: entitlementForOrder(rawOrder, session) }
    : initialPub;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: order:update\ndata: ${JSON.stringify(initial)}\n\n`);

  const entry = { res, secret, discordUserId: session?.user?.id || '' };
  if (!orderSseClients.has(cleanRef)) orderSseClients.set(cleanRef, new Set());
  const set = orderSseClients.get(cleanRef);
  set.add(entry);

  const keepAlive = setInterval(() => {
    try { res.write(': ping\n\n'); } catch {}
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    set.delete(entry);
    if (set.size === 0) orderSseClients.delete(cleanRef);
  });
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
// ต้นทางล่มแล้วจำไว้ครู่หนึ่ง หน้าร้านจะได้ไม่รอค้างทุกครั้งที่เปิด
let xmCatalogFailUntil = 0;

app.get('/api/xm/catalog', async (_req, res) => {
  const cfg = store.sanitizeBotConfig(store.readBotConfigRaw());
  const profit = Number(cfg.ProfitPercent || 0);
  const stockCount = store.listPublicStock().length;

  if (xmCatalogCache.data && Date.now() < xmCatalogCache.expiresAt && xmCatalogCache.profitKey === profit) {
    return res.json({ ok: true, ...xmCatalogCache.data, stockCount, profitPercent: profit });
  }
  if (Date.now() < xmCatalogFailUntil) {
    return res.json({
      ok: false,
      newProducts: [],
      popularProducts: [],
      collections: [],
      allCollections: [],
      stockCount,
      profitPercent: profit,
      message: 'คลังกรอบโปรไฟล์ยังเชื่อมต่อไม่ได้ ลองใหม่อีกสักครู่'
    });
  }

  try {
    const [colRes, prodRes] = await Promise.all([
      fetch(`${XM_API_BASE}/api/v2/collections`, { signal: AbortSignal.timeout(4500) }),
      fetch(`${XM_API_BASE}/api/v2/products?limit=24`, { signal: AbortSignal.timeout(4500) })
    ]);
    if (!colRes.ok && !prodRes.ok) throw new Error('xm upstream down');
    const colJson = await colRes.json().catch(() => null);
    const prodJson = await prodRes.json().catch(() => null);

    const rawCols = Array.isArray(colJson?.data?.collections) ? colJson.data.collections : [];
    const sortedCols = rawCols.slice().sort((a, b) => new Date(b.updated_at || 0) - new Date(a.updated_at || 0));
    const featuredCols = sortedCols.slice(0, 6);

    const colItemsResponses = await Promise.all(
      featuredCols.map(c =>
        fetch(`${XM_API_BASE}/api/v2/products?collection=${encodeURIComponent(c.slug)}&limit=6`, {
          signal: AbortSignal.timeout(3500)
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
  } catch {
    xmCatalogFailUntil = Date.now() + 60_000;
    res.json({
      ok: false,
      newProducts: [],
      popularProducts: [],
      collections: [],
      allCollections: [],
      stockCount,
      profitPercent: profit,
      message: 'คลังกรอบโปรไฟล์ยังเชื่อมต่อไม่ได้ ลองใหม่อีกสักครู่'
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
      signal: AbortSignal.timeout(5000)
    });
    const json = await apiRes.json().catch(() => null);
    if (!apiRes.ok || json?.status !== 'success') {
      return res.json({
        ok: false,
        products: [],
        profitPercent: profit,
        message: 'คลังกรอบโปรไฟล์ยังเชื่อมต่อไม่ได้ ลองใหม่อีกสักครู่'
      });
    }
    const products = (json?.data?.products || [])
      .filter(p => p.available && Number(p.price) > 0)
      .map(p => mapXmProduct(p, profit));
    res.json({ ok: true, products, total: Number(json?.data?.total || products.length), profitPercent: profit });
  } catch {
    res.json({ ok: false, products: [], profitPercent: profit, message: 'คลังกรอบโปรไฟล์ยังเชื่อมต่อไม่ได้ ลองใหม่อีกสักครู่' });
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
  const guildId = String(req.body?.guildId || '').trim();
  const trackGuildQuota = /^\d{15,22}$/.test(guildId);
  if (!message) return res.status(400).json({ ok: false, error: 'พิมพ์ข้อความก่อนส่ง' });

  let quota = null;
  if (trackGuildQuota) {
    const check = aiQuota.checkQuota(guildId);
    if (!check.allowed) {
      return res.status(429).json({ ok: false, error: check.error, quota: check.quota });
    }
    quota = check.quota;
  }

  const stock = store.listPublicStock();
  const stockSummary = stock.map(p => `- ${p.title} (฿${p.price}, ${p.unlimited ? 'พร้อมส่ง' : `เหลือ ${p.availableCount}`})`).join('\n');
  const systemPrompt = mode === 'store'
    ? `ตอบเป็นภาษาไทยเหมือนเจ้าของร้าน meovv คุยแชทกับลูกค้าเอง สั้น ตรงประเด็น 1-3 ประโยค ห้ามพูดคำว่า AI โมเดล บอทอัจฉริยะ หรือผู้ช่วยอัตโนมัติ ห้ามร่ายหัวข้อยาวๆ\nสินค้าและบริการในร้านตอนนี้:\n${stockSummary}\nหน้าร้าน (/store) ขายคีย์ดิจิทัล เซ็ตการ์ดประกาศ แบนเนอร์ แพ็ก AI ประจำเซิร์ฟ และบริการจัดเซิร์ฟเวอร์ Discord รองรับชำระผ่านซองอั่งเปา TrueMoney, PromptPay QR และกระเป๋าเงิน`
    : `ตอบเป็นภาษาไทยเหมือนทีมงานร้าน meovv คุยกับลูกค้าเอง สั้น กระชับ 1-3 ประโยค ห้ามพูดคำว่า AI โมเดล หรือผู้ช่วยอัตโนมัติ\nสิ่งที่หน้าเว็บทำได้: จัดโครงห้อง-ยศ Discord (/meovv), แต่งการ์ด Embed แบนเนอร์ & .GIF, หน้าร้าน /store ขายคีย์ดิจิทัล แพ็ก AI ประจำเซิร์ฟ และบริการจัดเซิร์ฟ, และหน้าเชิญบอท (/invite)\nสินค้าในร้าน:\n${stockSummary}`;

  const result = await callDeepSeek([
    { role: 'system', content: systemPrompt },
    { role: 'user', content: message }
  ], { ...(quota ? { maxTokens: Math.min(900, quota.maxOutputTokens) } : {}), guildId: trackGuildQuota ? guildId : '', userId: getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME])?.user?.id || '', timeoutMs: 12000, totalTimeoutMs: 50000 });

  if (result.ok) {
    if (trackGuildQuota && result.tokensUsed > 0) {
      quota = aiQuota.consumeTokens(guildId, result.tokensUsed);
    }
    return res.json({ ok: true, source: result.provider || 'ai', model: result.model, reply: result.content, quota });
  }
  return res.json({
    ok: true,
    source: 'fallback',
    model: getAiConfig().model,
    reason: result.reason,
    reply: fallbackChatReply(message, stock),
    quota
  });
});

app.post('/api/ai/blueprint', aiLimiter, async (req, res) => {
  const prompt = String(req.body?.prompt || '').trim().slice(0, 500);
  const guildId = String(req.body?.guildId || '').trim();
  const trackGuildQuota = /^\d{15,22}$/.test(guildId);
  if (!prompt) return res.status(400).json({ ok: false, error: 'พิมพ์แนวเซิร์ฟที่อยากได้ก่อน' });

  let quota = null;
  if (trackGuildQuota) {
    const check = aiQuota.checkQuota(guildId);
    if (!check.allowed) {
      return res.status(429).json({ ok: false, error: check.error, quota: check.quota });
    }
    quota = check.quota;
  }

  let sys = `You are a master Discord Server Architect. Reply ONLY with valid JSON (no markdown fences) using this schema:
{"themeColor":"#e12d84","cats":[{"name":"string","chs":[{"name":"string","type":"text|voice","access":"public|member|staff","tag":"verify|ticket|","topic":"string"}]}],"roles":[{"name":"string","color":"#hex","perm":"admin|staff|vip|member"}]}
Rules: Decorate category & channel names using crisp Unicode framing/symbols (e.g. ✦ ━━ 『 NAME 』 ━━ ✦, ╭───〔 NAME 〕───╮, ◈・, ┃・, ▸・) — NOT just basic emojis. Include 4-6 categories, 10-18 channels, short helpful topic descriptions on key text channels, 1 verify channel (access:"public",tag:"verify"), 1 ticket channel (tag:"ticket"), and 1 staff log channel (access:"staff"). If the user asks for voice channels (เสียง/voice/vc/ฟังเพลง/โทร/talk), ALWAYS include the requested number of channels with "type":"voice".`;
  sys += '\n' + blueprintPromptSystemBlock(prompt);

  const result = await callDeepSeek([
    { role: 'system', content: sys },
    { role: 'user', content: prompt }
  ], { temperature: 0.4, maxTokens: quota ? Math.max(600, quota.maxOutputTokens) : 900, guildId: trackGuildQuota ? guildId : '', userId: getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME])?.user?.id || '' });

  if (result.ok) {
    if (trackGuildQuota && result.tokensUsed > 0) {
      quota = aiQuota.consumeTokens(guildId, result.tokensUsed);
    }
    try {
      const cleaned = result.content.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed?.cats) && parsed.cats.length && Array.isArray(parsed?.roles) && parsed.roles.length) {
        const safeBp = enforcePromptOnBlueprint(ensureVoiceChannelsWhenRequested({
          themeColor: /^#[0-9a-fA-F]{6}$/.test(String(parsed.themeColor || '')) ? parsed.themeColor : '#e12d84',
          cats: parsed.cats.slice(0, 7).map(c => ({
            name: String(c.name || 'หมวดหมู่').slice(0, 56),
            chs: (Array.isArray(c.chs) ? c.chs : []).slice(0, 10).map(ch => ({
              name: String(ch.name || 'general').slice(0, 56),
              type: ch.type === 'voice' ? 'voice' : 'text',
              access: ['public', 'member', 'staff'].includes(ch.access) ? ch.access : 'member',
              ...(ch.tag === 'verify' || ch.tag === 'ticket' ? { tag: ch.tag } : {}),
              ...(ch.topic ? { topic: String(ch.topic).trim().slice(0, 180) } : {})
            }))
          })),
          roles: parsed.roles.slice(0, 10).map(r => ({
            name: String(r.name || 'Member').slice(0, 44),
            color: /^#[0-9a-fA-F]{6}$/.test(String(r.color || '')) ? r.color : '#e12d84',
            perm: ['admin', 'staff', 'vip', 'member'].includes(r.perm) ? r.perm : 'member'
          }))
        }, prompt), prompt);
        return res.json({ ok: true, source: result.provider || 'ai', model: result.model, blueprint: safeBp, quota });
      }
    } catch {}
  }

  return res.json({
    ok: true,
    source: 'fallback',
    model: getAiConfig().model,
    blueprint: enforcePromptOnBlueprint(fallbackBlueprint(prompt), prompt),
    quota
  });
});

/* --- Admin Auth Routes --- */

app.get('/api/admin/overview', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !(actor.isOwner || actor.permissions.length)) return res.status(401).json({ ok: false, error: 'ต้องปลดล็อกแอดมินก่อน' });
  const orders = store.readWebOrders();
  const stock = store.listAdminStock ? store.listAdminStock() : [];
  const guildMap = new Map(
    (Array.isArray(bot.runtime?.guilds) ? bot.runtime.guilds : []).map(g => [String(g.id), g])
  );
  // โควตา AI จริงต่อเซิร์ฟเวอร์ (used/remaining/limit) จากตาราง guild_ai_quotas
  const aiQuotas = aiQuota.listGuildQuotas(100).map(q =>
    normalizeAiQuotaRow(q, guildMap.get(String(q.guildId))?.name || ''));
  const overview = adminGuard.overview({
    orders,
    products: stock,
    aiQuota: aiQuotas,
    bot: { online: bot.getBotStatus().online, heartbeatAt: bot.runtime?.lastHeartbeatAt || null },
    errors: []
  }, { lowStockThreshold: LOW_STOCK_THRESHOLD });
  overview.aiQuotas = summarizeAiQuotas(aiQuotas);
  // หลังบ้านเห็นทันทีถ้าเครื่องนี้เปิดฐานใหม่หรือโฟลเดอร์ข้อมูลไม่ถาวร
  // ส่งเฉพาะจำนวนกับคำเตือน ไม่ส่งเส้นทางไฟล์บนเครื่องออกไป
  const { dataDir: _dataDir, ...dataHealth } = store.getDataHealth();
  overview.dataHealth = dataHealth;
  res.json({ ok: true, overview, role: actor.isOwner ? 'owner' : 'staff', lowStockThreshold: LOW_STOCK_THRESHOLD });
});
app.get('/api/admin/export/orders.csv', (req, res) => {
  const actor = auth.getActorInfo(req);
  if (!actor.authenticated || !(actor.isOwner || actor.permissions.length)) return res.status(401).json({ ok: false, error: 'ต้องปลดล็อกแอดมินก่อน' });
  // ไฟล์ส่งออกต้องแยกใบจำลองออกจากใบจริง แอดมินรวมยอดจากไฟล์จะได้ไม่ปนกัน
  const rows = store.readWebOrders().map(o => {
    const simulated = isSimulatedOrder(o);
    return { ref: o.ref, kind: simulated ? 'จำลอง ไม่นับยอดขายจริง' : 'จริง', product: o.title, price: o.price, paid: simulated ? 0 : o.paidAmount, simulatedPaid: simulated ? (Number(o.paidAmount) || Number(o.price) || 0) : 0, status: o.status, createdAt: o.createdAt };
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="meovv-orders.csv"');
  res.send(adminGuard.toCsv(rows));
});

app.get('/api/admin/auth-status', (req, res) => {
  res.json(auth.getStatus(req));
});

app.post('/api/admin/discord-unlock', authLimiter, (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const out = auth.unlockViaDiscord(req);
  if (out.error) {
    const sid = req.cookies?.[SESSION_COOKIE_NAME];
    const sessionUser = getDiscordSession(sid)?.user || null;
    auditEvent(
      { actorId: sessionUser?.id || '', actorTag: sessionUser?.username || 'unknown', role: 'guest' },
      'admin_unlock_failed', 'session', sessionUser?.id || '', 'ปลดล็อกแอดมินด้วย Discord ไม่สำเร็จ (ไม่มีสิทธิ์)'
    );
    return res.status(out.status).json({ ok: false, error: out.error });
  }
  auditEvent(out.actor, 'admin_unlock', 'session', out.actor?.actorId || '', `ปลดล็อกแอดมินด้วย Discord (${out.actor?.actorTag || ''})`);
  res.json({ ok: true, token: out.token, discordUser: out.discordUser });
});

app.post('/api/admin/claim', authLimiter, (req, res) => {
  const out = auth.claimFirstRun(req.body?.passcode, req.body?.claimCode);
  if (out.error) return res.status(out.status).json({ ok: false, error: out.error });
  auditEvent(out.actor, 'admin_claim', 'session', 'owner', 'ตั้งรหัสแอดมินครั้งแรกและเข้าสู่ระบบ');
  res.json({ ok: true, token: out.token });
});

app.post('/api/admin/login', authLimiter, (req, res) => {
  const out = auth.login(req.body?.passcode);
  if (out.error) {
    auditEvent({ actorId: '', actorTag: 'unknown', role: 'guest' }, 'admin_login_failed', 'session', '', 'เข้าสู่ระบบแอดมินด้วยรหัสผ่านไม่สำเร็จ');
    return res.status(out.status).json({ ok: false, error: out.error });
  }
  auditEvent(out.actor, 'admin_login', 'session', 'owner', 'เข้าสู่ระบบแอดมินด้วยรหัสผ่าน');
  res.json({ ok: true, token: out.token });
});

app.post('/api/admin/logout', (req, res) => {
  const revoked = auth.logout(req);
  if (revoked) {
    auditEvent(revoked, 'admin_logout', 'session', revoked.actorId, `ออกจากระบบแอดมิน (${revoked.actorTag})`);
  }
  res.json({ ok: true });
});

/* --- Admin / user sessions (ไม่โชว์ token เต็ม ใช้ fingerprint อ้างอิง) --- */
function listUserDiscordSessions() {
  let rows = [];
  try {
    rows = store.db.prepare(
      'SELECT sid, payload_json, expires_at FROM discord_sessions WHERE expires_at > ? ORDER BY expires_at DESC LIMIT 200'
    ).all(Date.now());
  } catch {}
  return rows.map(row => {
    let payload = {};
    try { payload = JSON.parse(row.payload_json || '{}'); } catch {}
    const user = payload.user || {};
    return {
      id: sessionFingerprint(row.sid),
      fingerprint: sessionFingerprint(row.sid),
      type: 'user',
      actorId: String(user.id || ''),
      username: String(user.username || ''),
      actorTag: String(user.global_name || user.username || user.id || ''),
      guildCount: Array.isArray(payload.guilds) ? payload.guilds.length : 0,
      expiresAt: new Date(Number(row.expires_at)).toISOString()
    };
  });
}

function revokeUserDiscordSessionByFingerprint(fingerprint) {
  let rows = [];
  try {
    rows = store.db.prepare('SELECT sid, payload_json FROM discord_sessions').all();
  } catch {}
  for (const row of rows) {
    if (sessionFingerprint(row.sid) !== String(fingerprint || '')) continue;
    let payload = {};
    try { payload = JSON.parse(row.payload_json || '{}'); } catch {}
    deleteDiscordSession(row.sid);
    return {
      id: sessionFingerprint(row.sid),
      actorId: String(payload.user?.id || ''),
      username: String(payload.user?.username || '')
    };
  }
  return null;
}

function revokeAllUserDiscordSessions({ exceptSid = '' } = {}) {
  let rows = [];
  try {
    rows = store.db.prepare('SELECT sid FROM discord_sessions').all();
  } catch {}
  let revoked = 0;
  for (const row of rows) {
    if (exceptSid && row.sid === exceptSid) continue;
    deleteDiscordSession(row.sid);
    revoked += 1;
  }
  return revoked;
}

app.get('/api/admin/sessions', auth.requireAdmin, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const adminSessions = auth.listSessions(auth.extractBearer(req));
  const userSessions = listUserDiscordSessions();
  res.json({
    ok: true,
    adminSessions,
    userSessions,
    sessions: [...adminSessions, ...userSessions]
  });
});

function handleRevokeSession(req, res, type, id) {
  const cleanType = type === 'user' ? 'user' : 'admin';
  const revoked = cleanType === 'user'
    ? revokeUserDiscordSessionByFingerprint(id)
    : auth.revokeSession(id);
  if (!revoked) {
    return res.status(404).json({ ok: false, error: 'ไม่พบเซสชันนี้ (อาจหมดอายุหรือถูกเพิกถอนไปแล้ว)' });
  }
  auditFromReq(
    req, 'revoke_session', 'session', revoked.actorId || revoked.id,
    `เพิกถอนเซสชัน${cleanType === 'user' ? 'ผู้ใช้' : 'แอดมิน'}ของ ${revoked.username || revoked.actorId || revoked.id}`
  );
  return res.json({ ok: true, revoked: { ...revoked, type: cleanType } });
}

app.post('/api/admin/sessions/revoke', auth.requireAdmin, (req, res) => {
  // เพิกถอนทุกเซสชันของบัญชี Discord หนึ่งบัญชีได้ด้วย discordUserId
  const discordUserId = String(req.body?.discordUserId || '').trim();
  if (/^\d{15,22}$/.test(discordUserId)) {
    const adminRevoked = auth.revokeSessionsByDiscordId(discordUserId);
    let userRevoked = 0;
    for (const session of listUserDiscordSessions().filter(x => x.actorId === discordUserId)) {
      if (revokeUserDiscordSessionByFingerprint(session.id)) userRevoked += 1;
    }
    auditFromReq(req, 'revoke_user_sessions', 'session', discordUserId,
      `เพิกถอนเซสชันทั้งหมดของบัญชี ${discordUserId} (แอดมิน ${adminRevoked}, ผู้ใช้ ${userRevoked})`);
    return res.json({ ok: true, adminRevoked, userRevoked });
  }
  return handleRevokeSession(req, res, String(req.body?.type || 'admin'), String(req.body?.id || ''));
});

app.delete('/api/admin/sessions/:type/:id', auth.requireAdmin, (req, res) => {
  return handleRevokeSession(req, res, String(req.params.type || 'admin'), String(req.params.id || ''));
});

app.post('/api/admin/sessions/revoke-all', auth.requireAdmin, (req, res) => {
  const type = ['admin', 'user', 'all'].includes(String(req.body?.type || ''))
    ? String(req.body.type)
    : 'all';
  // ค่าเริ่มต้นเก็บเซสชันปัจจุบันของเจ้าของไว้กันล็อกตัวเองออก
  // ส่ง keepCurrent: false เพื่อเพิกถอนทั้งหมดจริงรวมถึงของตัวเอง
  const keepCurrent = req.body?.keepCurrent !== false;
  const currentToken = keepCurrent ? auth.extractBearer(req) : '';
  const currentSid = keepCurrent ? String(req.cookies?.[SESSION_COOKIE_NAME] || '') : '';
  const adminRevoked = type === 'user' ? 0 : auth.revokeAllSessions({ exceptToken: currentToken });
  const userRevoked = type === 'admin' ? 0 : revokeAllUserDiscordSessions({ exceptSid: currentSid });
  auditFromReq(req, 'revoke_all_sessions', 'session', type,
    `เพิกถอนเซสชัน${type === 'all' ? 'ทั้งหมด' : type} (แอดมิน ${adminRevoked}, ผู้ใช้ ${userRevoked}${keepCurrent ? ', เก็บเซสชันปัจจุบัน' : ''})`);
  res.json({ ok: true, type, adminRevoked, userRevoked, keptCurrent: keepCurrent });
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

app.get('/api/bot/guild-permissions', async (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  const snap = await bot.inspectGuildResources(guildId);
  if (!snap.ok) {
    return res.json({
      ok: true,
      botInGuild: false,
      ready: false,
      warnings: ['ยังไม่ได้เชิญบอทเข้าเซิร์ฟเวอร์นี้ หรือบอทกำลังออฟไลน์']
    });
  }
  const warnings = [];
  if (!Array.isArray(snap.textChannels) || snap.textChannels.length === 0) {
    warnings.push('บอทยังมองไม่เห็นห้องแชท (เช็กสิทธิ์ View Channels / Send Messages)');
  }
  if (!Array.isArray(snap.roles) || snap.roles.length === 0) {
    warnings.push('ไม่พบยศในเซิร์ฟ หรือบอทยังไม่มีสิทธิ์ Manage Roles');
  }
  res.json({
    ok: true,
    botInGuild: true,
    ready: warnings.length === 0,
    channelsCount: snap.textChannels?.length || 0,
    rolesCount: snap.roles?.length || 0,
    warnings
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

app.post('/api/bot/preview-blueprint', async (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  try {
    const bp = req.body?.blueprint || store.readBlueprint() || {};
    const live = await bot.inspectGuildResources(guildId);
    if (!live.ok) return res.status(400).json(live);
    const diff = computeBlueprintDiff(bp, live);
    res.json({ ok: true, guildId, diff });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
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
    const actorTag = gate.isShopAdmin ? (req.adminActor?.actorUsername || req.adminActor?.actorTag || req.adminActor?.actorId || 'unknown') : (gate.session?.user?.username || gate.session?.user?.id || 'unknown');
    const out = bot.startDeployBlueprintJob(guildId, bp, (deployRes) => {
      const createdItems = deployRes?.summary?.createdItems;
      if (Array.isArray(createdItems) && createdItems.length > 0) {
        adminUpgrade.recordDeployHistory({ guildId, actorTag, items: createdItems });
      }
    });
    if (!out.ok) return res.status(400).json(out);
    res.json({ ok: true, job: out.job });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/bot/deploy-history', (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  res.json({ ok: true, history: adminUpgrade.listDeployHistory(guildId, 20) });
});

app.post('/api/bot/deploy-history/:id/undo', async (req, res) => {
  const entry = adminUpgrade.getDeployHistoryEntry(req.params.id);
  if (!entry) return res.status(404).json({ ok: false, error: 'ไม่พบประวัติการสร้างชุดนี้' });
  const gate = requireAdminOrGuildManager(req, res, entry.guildId);
  if (!gate.ok) return;
  const mode = req.body?.mode === 'archive' ? 'archive' : 'delete';
  const requestedIds = Array.isArray(req.body?.itemIds) && req.body.itemIds.length
    ? new Set(req.body.itemIds.map(String))
    : null;
  const targets = entry.items.filter(item =>
    item.status !== 'undone' && (!requestedIds || requestedIds.has(String(item.id)))
  );
  if (!targets.length) {
    return res.status(400).json({ ok: false, error: 'ไม่มีรายการที่เลือกสำหรับย้อนกลับ' });
  }
  const out = await bot.deleteGuildItems(entry.guildId, targets, mode);
  if (!out.ok) return res.status(400).json(out);
  const doneIds = [
    ...(Array.isArray(out.deleted) ? out.deleted.map(x => String(x.id)) : []),
    ...(Array.isArray(out.archived) ? out.archived.map(x => String(x.id)) : []),
    ...(Array.isArray(out.alreadyGone) ? out.alreadyGone.map(x => String(x.id)) : [])
  ];
  const updatedEntry = adminUpgrade.markDeployItemsUndone(entry.id, doneIds, mode);
  auditFromReq(req, mode === 'archive' ? 'archive_deploy_items' : 'undo_deploy_items', 'guild', entry.guildId, `${mode === 'archive' ? 'Archive' : 'ลบ'} ${doneIds.length} รายการจาก Deploy #${entry.id}`);
  res.json({ ok: true, result: out, entry: updatedEntry });
});

// ลบห้อง/ยศแบบดูก่อนลบ: ขอ preview ก่อน เห็นผลกระทบและรหัสยืนยัน
// แล้วค่อยส่งลบพร้อมรหัสหรือชื่อเป๊ะ ๆ ห้องระบบสำคัญยืนยันสองชั้น
// ยศมีคนถืออยู่ต้องยืนยันจำนวนคน โหมดซ่อนเก็บ (archive) ใช้ทางเดิม
async function guildCleanupSnapshot(guildId, items = []) {
  const out = await bot.guildCleanupSnapshot(guildId, items);
  if (!out.ok || !out.snapshot) return out;
  // ค่าตั้งบนเว็บสดกว่ากระจกฝั่งบอท ใช้ของเว็บตัดสินว่าผูกระบบอะไรไว้
  return { ...out, snapshot: { ...out.snapshot, settings: store.getGuildSettings(guildId) } };
}

app.post('/api/bot/guild-cleanup/preview', async (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const gate = requireGuildManagerActor(req, res, guildId);
  if (!gate.ok) return;
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!items.length) return res.status(400).json({ ok: false, error: 'เลือกห้อง หมวดหมู่ หรือยศที่จะดูก่อนลบ' });
  const snap = await guildCleanupSnapshot(guildId, items);
  if (!snap.ok) return res.status(400).json(snap);
  const preview = guildCleanup.preview(snap.snapshot, items, { actorId: gate.actor.id });
  if (!preview.ok) return res.status(400).json(preview);
  res.json({ ok: true, preview: { ...preview, lines: buildPreviewLines(preview) } });
});

app.post('/api/bot/guild-cleanup', async (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const mode = req.body?.mode === 'archive' ? 'archive' : 'delete';
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!items.length) return res.status(400).json({ ok: false, error: 'เลือกห้อง หมวดหมู่ หรือยศที่ต้องการจัดการ' });

  if (mode === 'archive') {
    const gate = requireAdminOrGuildManager(req, res, guildId);
    if (!gate.ok) return;
    const out = await bot.deleteGuildItems(guildId, items, mode);
    if (!out.ok) return res.status(400).json(out);
    auditFromReq(req, 'guild_cleanup_archive', 'guild', guildId, `ซ่อนเก็บ ${out.archived?.length || 0} รายการ (Cleanup Mode)`);
    return res.json({ ok: true, result: out });
  }

  const gate = requireGuildManagerActor(req, res, guildId);
  if (!gate.ok) return;
  const snap = await guildCleanupSnapshot(guildId, items);
  if (!snap.ok) return res.status(400).json(snap);
  const result = await executeCleanup({
    service: guildCleanup,
    snapshot: snap.snapshot,
    items,
    actor: gate.actor,
    confirmation: {
      previewId: req.body?.previewId,
      confirmCode: req.body?.confirmCode,
      confirmName: req.body?.confirmName,
      confirmNames: req.body?.confirmNames,
      doubleConfirmed: req.body?.doubleConfirmed === true,
      confirmMembers: req.body?.confirmMembers === true,
      confirmHumanMessages: req.body?.confirmHumanMessages === true
    },
    // ลบทีละชิ้นผ่านบอท บอทตรวจสิทธิ์คนสั่ง สิทธิ์บอท และของห้ามลบ
    // จากสภาพล่าสุดอีกชั้น ของหายไปแล้วตอบว่าหายไปแล้ว ไม่พัง
    deleteItem: async (item) => {
      const out = await bot.guildCleanupDelete(guildId, [item], gate.actor);
      if (!out.ok) throw new Error(out.error || 'ลบไม่สำเร็จ');
      if (out.skipped?.length) throw new Error(out.skipped[0].reason || 'รายการนี้ลบไม่ได้');
      if (out.errors?.length) throw new Error(out.errors[0].error || 'ลบไม่สำเร็จ');
    },
    audit: (entry) => auditFromReq(req, entry.action, 'guild', guildId, entry.summary)
  });
  if (!result.ok) return res.status(400).json(result);
  res.json({ ok: true, result });
});

// ห้องใช้งาน/ยศใช้งาน: สร้างหรือใช้ของเดิม กดซ้ำไม่สร้างซ้ำ
// ลบห้อง/ยศใช้งานใช้ preview + ยืนยันทางเดียวกับของจริงด้านบน
// ลบแล้วกดสร้างอีกครั้งได้ของใหม่ทันที
app.post('/api/bot/guild-cleanup/test-resource', async (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const gate = requireGuildManagerActor(req, res, guildId);
  if (!gate.ok) return;
  const kind = req.body?.kind === 'role' ? 'role' : 'channel';
  const action = req.body?.action === 'status' ? 'status' : 'create';
  const out = await bot.guildCleanupTestResource(guildId, kind, action, gate.actor);
  if (!out.ok) return res.status(400).json(out);
  if (action === 'create' && out.created) {
    auditFromReq(req,
      kind === 'role' ? 'guild_cleanup_test_role_create' : 'guild_cleanup_test_channel_create',
      'guild', guildId,
      kind === 'role' ? `สร้างยศใช้งาน "${out.resource?.name || ''}"` : `สร้างห้องใช้งาน #${out.resource?.name || ''}`);
  }
  res.json(out);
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

app.post('/api/bot/guild-settings', async (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  try {
    const settings = store.saveGuildSettings(guildId, req.body || {});
    let brandingResult = null;
    if (req.body?.botNickname !== undefined || req.body?.botRoleColor !== undefined) {
      brandingResult = await bot.applyGuildBranding(guildId, settings);
    }
    // แผงร้านใน Discord ต้องตรงยศชุดใหม่ทันที ไม่รอแอดมินกดส่งแผงเอง
    // รีเฟรชไม่สำเร็จ (บอทออฟไลน์/ยังไม่มีแผงเดิม) ไม่ทำให้การบันทึกพัง
    let roleShopPanelRefresh = null;
    if (shouldRefreshRoleShopPanel(req.body || {})) {
      roleShopPanelRefresh = await bot.refreshRoleShopPanel(guildId, settings)
        .catch(err => ({ ok: false, refreshed: false, error: err.message }));
    }
    res.json({ ok: true, settings, brandingResult, roleShopPanelRefresh });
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

app.post('/api/bot/role-shop/send-panel', async (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const channelId = String(req.body?.channelId || '').replace(/[^0-9]/g, '');
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  if (!/^\d{15,22}$/.test(channelId)) {
    return res.status(400).json({ ok: false, error: 'เลือกห้องสำหรับส่งแผงขายยศ' });
  }
  if (!gate.isShopAdmin) {
    const inspected = await bot.inspectGuildResources(guildId);
    const allowedCh = inspected.ok && (inspected.textChannels || []).some(c => c.id === channelId);
    if (!allowedCh) {
      return res.status(403).json({ ok: false, error: 'ห้องแชทนี้ไม่ได้อยู่ในเซิร์ฟเวอร์ที่คุณดูแล' });
    }
  }
  const out = await bot.sendRoleShopPanel(guildId, channelId);
  if (!out.ok) return res.status(400).json(out);
  res.json(out);
});

app.get('/api/bot/guild-orders', (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  res.setHeader('Cache-Control', 'no-store');
  // มีคำค้นให้ค้นจากฐานตรง ๆ ใบจำลองเก่าที่หลุดรายการล่าสุดต้องเจอ
  const query = String(req.query.q || '').trim().slice(0, 80);
  const orders = store.listGuildOrders(guildId, query).map(o => ({
    ...maskOrderVoucherCodes(o),
    receiptSecret: o.receiptSecret ? maskStockKey(o.receiptSecret) : '',
    receiptSecretMasked: true,
    deliveredItem: o.deliveredItem && !String(o.deliveredItem).includes(' ')
      ? maskStockKey(String(o.deliveredItem).split('\n')[0])
      : o.deliveredItem
  }));
  res.json({ ok: true, orders });
});

// ปุ่มสลิปจำลองในหน้าเซิร์ฟ: แอดมินเซิร์ฟตัดสินใบจำลองของเซิร์ฟตัวเองได้
// จากเว็บเลย ไม่ต้องกลับไปกดปุ่มบนข้อความใน Discord อย่างเดียว
// เซิร์ฟเจ้าของใบตัดสินจากใบจริงในฐาน ไม่เชื่อ guildId ที่หน้าเว็บส่งมา
function guildSimulatedSlipGate(req, res) {
  const existing = store.findSimulatedOrderForAdmin(req.params.ref);
  if (!existing) {
    res.status(404).json({ ok: false, error: 'ไม่พบออเดอร์จำลองนี้' });
    return null;
  }
  const guildId = String(existing.guildId || '').trim();
  if (!/^\d{15,22}$/.test(guildId)) {
    res.status(400).json({ ok: false, error: 'ออเดอร์จำลองใบนี้ไม่มีเซิร์ฟเวอร์เจ้าของ จัดการจากหน้าแอดมินร้านหลัก' });
    return null;
  }
  const gate = requireAdminOrGuildManager(req, res, guildId, 'orders');
  if (!gate.ok) return null;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ ok: false, error: 'Forbidden origin' });
    return null;
  }
  return guildId;
}

app.post('/api/bot/guild-orders/:ref/simulated-slip', (req, res) => {
  const guildId = guildSimulatedSlipGate(req, res);
  if (!guildId) return;
  return handleSimulatedSlipForAdmin(req, res, { action: 'submit', guildId });
});

app.post('/api/bot/guild-orders/:ref/simulated-slip/decide', (req, res) => {
  const guildId = guildSimulatedSlipGate(req, res);
  if (!guildId) return;
  return handleSimulatedSlipForAdmin(req, res, { action: 'decide', guildId });
});

app.post('/api/bot/guild-orders/:ref/status', (req, res) => {
  const cleanRef = String(req.params.ref || '').trim().toUpperCase();
  const existing = store.getOrderRaw(cleanRef);
  if (!existing) {
    return res.status(404).json({ ok: false, error: 'ไม่พบออเดอร์นี้' });
  }
  const guildId = String(existing.guildId || existing.items?.[0]?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  if (!gate.isShopAdmin && existing.source !== 'guild_role') {
    return res.status(403).json({ ok: false, error: 'จัดการได้เฉพาะออเดอร์ร้านค้ายศของเซิร์ฟเวอร์นี้เท่านั้น' });
  }
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  try {
    let order = store.fulfillWebOrder(cleanRef, String(req.body?.status || ''));
    const entitlementResult = orderFinalizer.finalizeOrderEntitlements(order);
    if (entitlementResult.errors.length) {
      order = store.markOrderAutoDeliverError(order.ref, `เปิดสิทธิ์ไม่ครบ: ${entitlementResult.errors.join(' | ')}`) || order;
    }
    if (['paid', 'delivered'].includes(order.status)) {
      postPayQueue.enqueue(order.ref, ['entitlement', 'role_grant'], { guildId });
    }
    const roleGrantTriggered = order.status === 'delivered' ? triggerOrderRoles(order).triggered : false;
    bot.notifyWebOrder(order, entitlementResult.errors.length
      ? 'เจ้าของเซิร์ฟอัปเดตออเดอร์ แต่เปิดสิทธิ์ยังไม่ครบ ทีมงานต้องตามให้'
      : `เจ้าของเซิร์ฟอัปเดตออเดอร์ยศ (${guildId})`);
    if (order.status === 'delivered' || order.status === 'paid') {
      bot.sendCustomerOrderDm(order, entitlementResult.errors.length
        ? 'ยืนยันยอดแล้ว แต่เปิดสิทธิ์ยังไม่ครบ ทีมงานกำลังตามให้ ไม่ต้องจ่ายซ้ำ'
        : 'อัปเดตคำสั่งซื้อยศประจำเซิร์ฟเวอร์');
    }
    broadcastOrderUpdate(order.ref);
    res.json({ ok: true, order: maskOrderVoucherCodes(order), roleGrantTriggered, entitlementErrors: entitlementResult.errors });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/bot/guild-coupons', (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  res.json({ ok: true, coupons: store.listCoupons(guildId) });
});

app.post('/api/bot/guild-coupons', (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  try {
    const coupon = store.upsertCoupon({ ...(req.body || {}), guildId });
    res.json({ ok: true, coupon, coupons: store.listCoupons(guildId) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/bot/guild-coupons/:code', (req, res) => {
  const guildId = String(req.query.guildId || req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const deleted = store.deleteCoupon(req.params.code, guildId);
  res.json({ ok: true, deleted, coupons: store.listCoupons(guildId) });
});

app.get('/api/bot/guild-role-grants', (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  res.json({ ok: true, grants: store.listGuildRoleGrants(guildId) });
});

app.get('/api/bot/tickets', (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId, 'tickets');
  if (!gate.ok) return;
  res.json({ ok: true, tickets: store.listTickets(guildId) });
});

app.get('/api/bot/tickets/:channelId/transcript', (req, res) => {
  const channelId = String(req.params.channelId || '').replace(/[^0-9]/g, '');
  const ticket = store.getTicketByChannelId(channelId);
  if (!ticket) return res.status(404).json({ ok: false, error: 'ไม่พบประวัติ Ticket นี้' });
  const gate = requireAdminOrGuildManager(req, res, ticket.guildId, 'tickets');
  if (!gate.ok) return;
  res.json({ ok: true, ticket });
});

app.post('/api/bot/tickets/:channelId/close', async (req, res) => {
  const channelId = String(req.params.channelId || '').replace(/[^0-9]/g, '');
  const ticket = store.getTicketByChannelId(channelId);
  const targetGuildId = String(ticket?.guildId || req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, targetGuildId, 'tickets');
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  if (!ticket && !gate.isShopAdmin) {
    const inspected = await bot.inspectGuildResources(targetGuildId);
    const allowedCh = inspected.ok && (inspected.textChannels || []).some(c => c.id === channelId);
    if (!allowedCh) {
      return res.status(403).json({ ok: false, error: 'ห้อง Ticket นี้ไม่ได้อยู่ในเซิร์ฟเวอร์ที่คุณดูแล' });
    }
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const actorTag = session?.user?.username ? `@${session.user.username}` : 'Shop Admin';
  const out = await bot.closeTicketChannel(channelId, actorTag, targetGuildId);
  if (!out.ok) return res.status(400).json(out);
  auditFromReq(req, 'close_ticket', 'ticket', channelId, `ปิด Ticket #${channelId} (ลบห้อง: ${out.deleted ? 'สำเร็จ' : 'ไม่สำเร็จ'})`);
  res.json({ ok: true, ...out, tickets: store.listTickets(targetGuildId) });
});

// เลิกทำปิด Ticket คืนจริง: ห้องเดิมยังอยู่ใช้ห้องเดิม ห้องถูกลบสร้างห้องใหม่
// สิทธิ์/สรุปแชทเดิมครบ กดซ้ำหลังเปิดแล้วได้ห้องเดิม ไม่สร้างซ้ำ
app.post('/api/bot/tickets/:channelId/reopen', async (req, res) => {
  const channelId = String(req.params.channelId || '').replace(/[^0-9]/g, '');
  const ticket = store.getTicketForReopen(channelId);
  const targetGuildId = String(ticket?.guildId || req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, targetGuildId, 'tickets');
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  if (!ticket) return res.status(404).json({ ok: false, error: 'ไม่พบ Ticket นี้ในระบบ' });
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getDiscordSession(sid);
  const actorTag = session?.user?.username ? `@${session.user.username}` : 'Shop Admin';
  const out = await bot.reopenTicketChannel(channelId, actorTag, targetGuildId);
  if (!out.ok) return res.status(409).json(out);
  auditFromReq(req, 'reopen_ticket', 'ticket', out.channelId,
    `เลิกทำปิด Ticket เปิดกลับห้อง #${out.channelId}${out.recreated ? ' (สร้างห้องใหม่แทนห้องที่ลบไป)' : ''}${out.alreadyOpen ? ' (เปิดอยู่แล้ว)' : ''}`);
  res.json({ ok: true, ...out, tickets: store.listTickets(targetGuildId) });
});

app.get('/api/bot/guild-analytics', (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  res.json({ ok: true, analytics: store.getGuildAnalytics(guildId) });
});

app.get('/api/bot/guild-xp', (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  res.json({ ok: true, leaderboard: store.listGuildXpLeaderboard(guildId, 20) });
});

app.get('/api/bot/guild-invites', (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  res.json({ ok: true, invites: store.listGuildInvites(guildId, 20) });
});

app.get('/api/bot/scheduled-embeds', (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  res.json({ ok: true, schedules: store.listScheduledEmbeds(guildId) });
});

app.post('/api/bot/scheduled-embeds', async (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  if (!gate.isShopAdmin) {
    const targetCh = String(req.body?.channelId || '').replace(/[^0-9]/g, '');
    const inspected = await bot.inspectGuildResources(guildId);
    const allowedCh = inspected.ok && (inspected.textChannels || []).some(c => c.id === targetCh);
    if (!allowedCh) {
      return res.status(403).json({ ok: false, error: 'ห้องแชทนี้ไม่ได้อยู่ในเซิร์ฟเวอร์ที่คุณดูแล' });
    }
  }
  try {
    const publicOrigin = resolveAppUrlForRequest(req);
    const rawEmbeds = Array.isArray(req.body?.embeds) ? req.body.embeds : [];
    const normalizedEmbeds = rawEmbeds.map(em => {
      const rawImg = String(em?.imageUrl || '').trim();
      const imageUrl = normalizeStudioImageUrl(rawImg, publicOrigin);
      return { ...em, imageUrl };
    });
    const sid = req.cookies?.[SESSION_COOKIE_NAME];
    const session = getDiscordSession(sid);
    const item = store.createScheduledEmbed({
      guildId,
      channelId: req.body?.channelId,
      title: req.body?.title,
      embeds: normalizedEmbeds,
      buttons: req.body?.buttons || [],
      intervalHours: req.body?.intervalHours,
      createdBy: session?.user?.username || 'Studio Admin'
    });
    res.status(201).json({ ok: true, item, schedules: store.listScheduledEmbeds(guildId) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/bot/scheduled-embeds/:id', (req, res) => {
  const guildId = String(req.query.guildId || req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  const deleted = store.deleteScheduledEmbed(req.params.id, guildId);
  res.json({ ok: true, deleted, schedules: store.listScheduledEmbeds(guildId) });
});

app.get('/api/bot/guild-auto-replies', (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  res.json({ ok: true, autoReplies: store.listGuildAutoReplies(guildId) });
});

app.post('/api/bot/guild-auto-replies', (req, res) => {
  const guildId = String(req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  if (!gate.isShopAdmin && !isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  try {
    const item = store.createGuildAutoReply(guildId, req.body || {});
    auditFromReq(req, 'create_auto_reply', 'guild', guildId, `เพิ่มคำสั่งตอบกลับ "${item.triggerText}"`);
    res.status(201).json({ ok: true, item, autoReplies: store.listGuildAutoReplies(guildId) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/bot/guild-auto-replies/:id', (req, res) => {
  const guildId = String(req.query.guildId || req.body?.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  const deleted = store.deleteGuildAutoReply(guildId, req.params.id);
  if (deleted) {
    auditFromReq(req, 'delete_auto_reply', 'guild', guildId, `ลบคำสั่งตอบกลับ #${req.params.id}`);
  }
  res.json({ ok: true, deleted, autoReplies: store.listGuildAutoReplies(guildId) });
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
  auditFromReq(req, 'save_config', 'bot_config', 'main', 'อัปเดตการตั้งค่าร้านและบอทหลัก');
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
    return res.json({ ok: true, running: false, status: bot.getBotStatus() });
  }
  if (action === 'retry') {
    // ลองเชื่อมใหม่ใช้ได้ทุกสถานะ รวมถึงตอนค้างเงียบหรือรอรอบเชื่อมอัตโนมัติ
    const r = await bot.retry(origin);
    return res.status(r.ok ? 200 : 400).json(r);
  }
  if (action === 'restart') {
    await bot.stop();
    const r = bot.start(origin);
    return res.status(r.ok ? 200 : 400).json({ ...r, status: bot.getBotStatus() });
  }
  if (action === 'start') {
    const r = bot.start(origin);
    return res.status(r.ok ? 200 : 400).json({ ...r, status: bot.getBotStatus() });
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

app.get('/api/admin/backup-db', auth.requireAdmin, (_req, res) => {
  // ไม่แจกไฟล์สำรอง JSON เปล่าอีก ข้างในมีคีย์สต็อกจริง
  res.status(400).json({ ok: false, error: 'ไฟล์สำรองต้องเข้ารหัสด้วยรหัสผ่านที่แอดมินตั้ง กดดาวน์โหลดไฟล์สำรองเข้ารหัสในหลังบ้าน' });
});

app.post('/api/admin/backup-db', auth.requireAdmin, (req, res) => {
  const check = validateBackupPassword(req.body?.password, req.body?.confirmPassword);
  if (!check.ok) return res.status(400).json({ ok: false, error: check.error });
  try {
    const envelope = encryptBackupSnapshot(store.exportBackupSnapshot(), req.body.password);
    adminUpgrade.setMetaValue('last_backup_at', new Date().toISOString());
    auditFromReq(req, 'backup_db_encrypted', 'database', 'backup', 'ดาวน์โหลดไฟล์สำรองเข้ารหัส (ไม่บันทึกค่ารหัสผ่าน)');
    res.setHeader('Content-Disposition', `attachment; filename="${encryptedBackupFilename()}"`);
    return res.json(envelope);
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/restore-db', auth.requireAdmin, express.json({ limit: '25mb' }), (req, res) => {
  try {
    const unwrapped = unwrapBackupSnapshot(req.body?.snapshot, req.body?.password);
    const out = store.previewOrRestoreBackup(unwrapped.snapshot, Boolean(req.body?.apply));
    if (out.applied) {
      auditFromReq(req, 'restore_db', 'database', 'backup', `กู้คืนข้อมูล: สินค้า ${out.summary.restoredStock}, คูปอง ${out.summary.restoredCoupons}, เซิร์ฟ ${out.summary.restoredGuilds}`);
    }
    res.json({ ok: true, ...out, encrypted: unwrapped.encrypted, legacy: unwrapped.legacy });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/admin/action-queue', auth.requirePermission('orders'), (_req, res) => {
  res.json({
    ok: true,
    lowStockThreshold: LOW_STOCK_THRESHOLD,
    queue: { ...adminUpgrade.buildActionQueue(store, LOW_STOCK_THRESHOLD), lowStockThreshold: LOW_STOCK_THRESHOLD }
  });
});

app.get('/api/admin/users/search', auth.requireAdmin, async (req, res) => {
  const q = String(req.query.q || '').trim();
  const guildId = String(req.query.guildId || '').trim();
  let extra = [];
  if (q && bot.runtime.running) {
    try {
      const mRes = await bot.searchGuildMembers(q, guildId);
      if (mRes?.ok && Array.isArray(mRes.members)) {
        extra = mRes.members.map(m => ({
          id: m.discordUserId,
          username: m.username,
          displayName: m.displayName,
          avatarUrl: m.avatarUrl
        }));
      }
    } catch {}
  }
  const users = adminUpgrade.searchUsers(q, store, extra, 15);
  res.json({ ok: true, users });
});

app.get('/api/admin/users/export-csv', auth.requireAdmin, (req, res) => {
  const type = String(req.query.type || 'orders').toLowerCase();
  if (type === 'wallet') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="meovv-wallet-ledger-${new Date().toISOString().slice(0, 10)}.csv"`);
    return res.send(adminUpgrade.buildWalletCsv());
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="meovv-orders-${new Date().toISOString().slice(0, 10)}.csv"`);
  return res.send(adminUpgrade.buildOrdersCsv(store));
});

app.get('/api/admin/users/:discordUserId', auth.requireAdmin, async (req, res) => {
  try {
    const uid = String(req.params.discordUserId || '').trim();
    let resolved = null;
    if (isValidDiscordId(uid) && bot.runtime.running) {
      try {
        const mRes = await bot.searchGuildMembers(uid);
        if (mRes?.ok && Array.isArray(mRes.members) && mRes.members[0]) {
          resolved = {
            id: mRes.members[0].discordUserId,
            username: mRes.members[0].username,
            displayName: mRes.members[0].displayName,
            avatarUrl: mRes.members[0].avatarUrl
          };
        }
      } catch {}
    }
    const profile = adminUpgrade.getCustomerProfile(uid, store, resolved);
    if (profile && Array.isArray(profile.orders)) {
      profile.orders = profile.orders.map(o => ({
        ...o,
        receiptSecret: o.receiptSecret ? maskStockKey(o.receiptSecret) : '',
        receiptSecretMasked: true
      }));
    }
    res.json({ ok: true, profile });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/admin/store-bans', auth.requireAdmin, (_req, res) => {
  res.json({ ok: true, bans: adminUpgrade.listStoreBans() });
});

app.post('/api/admin/users/:discordUserId/ban', auth.requireAdmin, (req, res) => {
  try {
    const ban = adminUpgrade.upsertStoreBan(
      req.params.discordUserId,
      req.body?.reason,
      req.adminActor?.actorUsername || req.adminActor?.actorTag || req.adminActor?.actorId || 'unknown'
    );
    auditFromReq(req, 'store_ban_user', 'user', ban.discordUserId, `แบนจากร้านค้า: ${ban.reason}`);
    res.json({ ok: true, ban, bans: adminUpgrade.listStoreBans() });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/admin/users/:discordUserId/ban', auth.requireAdmin, (req, res) => {
  const removed = adminUpgrade.removeStoreBan(req.params.discordUserId);
  if (removed) {
    auditFromReq(req, 'store_unban_user', 'user', req.params.discordUserId, 'ปลดแบนร้านค้า');
  }
  res.json({ ok: true, removed, bans: adminUpgrade.listStoreBans() });
});

app.post('/api/admin/orders/bulk-retry-decos', auth.requireAdmin, async (req, res) => {
  const all = store.readWebOrders ? store.readWebOrders() : [];
  const targets = all.filter(o => o.status === 'paid' && o.source === 'decos' && o.productId && String(o.autoDeliverError || '').trim()).slice(0, 15);
  const succeeded = [];
  const failed = [];
  for (const order of targets) {
    try {
      const auto = await autoFulfillDecosOrder(order);
      if (auto.ok) {
        succeeded.push(order.ref);
        bot.notifyWebOrder(auto.order, 'ส่งมอบกรอบโปรไฟล์ที่ค้างให้อัตโนมัติ');
        broadcastOrderUpdate(auto.order.ref);
      } else {
        failed.push({ ref: order.ref, error: auto.error });
      }
    } catch (err) {
      failed.push({ ref: order.ref, error: err.message });
    }
  }
  auditFromReq(req, 'bulk_retry_decos', 'order', 'bulk', `ลองส่งมอบกรอบที่ค้างซ้ำ ${targets.length} รายการ: สำเร็จ ${succeeded.length}, ไม่สำเร็จ ${failed.length}`);
  res.json({ ok: true, total: targets.length, succeeded, failed });
});

app.post('/api/admin/orders/bulk-status', auth.requirePermission('orders'), (req, res) => {
  const refs = Array.isArray(req.body?.refs) ? req.body.refs.slice(0, 30) : [];
  const status = String(req.body?.status || '').trim();
  if (!refs.length || !['paid', 'delivered', 'cancelled'].includes(status)) {
    return res.status(400).json({ ok: false, error: 'เลือกรายการออเดอร์และสถานะให้ถูกต้อง' });
  }
  const updated = [];
  const failed = [];
  const entitlementWarnings = [];
  for (const rawRef of refs) {
    try {
      let order = store.fulfillWebOrder(String(rawRef), status, '');
      const entitlementResult = orderFinalizer.finalizeOrderEntitlements(order);
      if (entitlementResult.errors.length) {
        order = store.markOrderAutoDeliverError(order.ref, `เปิดสิทธิ์ไม่ครบ: ${entitlementResult.errors.join(' | ')}`) || order;
        entitlementWarnings.push({ ref: order.ref, errors: entitlementResult.errors });
      }
      if (['paid', 'delivered'].includes(order.status)) {
        postPayQueue.enqueue(order.ref, ['entitlement', 'role_grant'], {
          guildId: String(order.guildId || order.items?.[0]?.guildId || '')
        });
      }
      if (order.status === 'delivered') triggerOrderRoles(order);
      updated.push(order.ref);
      broadcastOrderUpdate(order.ref);
    } catch (err) {
      failed.push({ ref: String(rawRef), error: err.message });
    }
  }
  auditFromReq(req, 'bulk_order_status', 'order', 'bulk', `เปลี่ยนสถานะ ${updated.length} ออเดอร์เป็น ${status}${entitlementWarnings.length ? ` เปิดสิทธิ์ไม่ครบ ${entitlementWarnings.length} ใบ` : ''}`);
  res.json({ ok: true, updated, failed, entitlementWarnings });
});

app.post('/api/admin/reports/send-daily', auth.requireAdmin, async (req, res) => {
  const out = await sendDailySalesReportIfNeeded(true);
  if (out.ok) auditFromReq(req, 'send_daily_report', 'report', 'daily', 'ส่งรายงานยอดขายประจำวันเข้า Discord');
  res.status(out.ok ? 200 : 400).json(out);
});

app.post('/api/admin/stock/check-low', auth.requirePermission('stock'), async (_req, res) => {
  const out = await sendLowStockAlertIfNeeded(true);
  res.status(out.ok ? 200 : 400).json(out);
});

app.get('/api/bot/ai-quota', (req, res) => {
  const guildId = String(req.query.guildId || '').trim();
  const gate = requireAdminOrGuildManager(req, res, guildId);
  if (!gate.ok) return;
  const guildName = (Array.isArray(bot.runtime?.guilds) ? bot.runtime.guilds : [])
    .find(g => String(g.id) === guildId)?.name || '';
  res.json({ ok: true, quota: normalizeAiQuotaRow(aiQuota.getQuota(guildId), guildName) });
});

app.get('/api/admin/ai-quotas', auth.requireAdmin, (_req, res) => {
  const guildMap = new Map(
    (Array.isArray(bot.runtime?.guilds) ? bot.runtime.guilds : []).map(g => [String(g.id), g])
  );
  const quotas = aiQuota.listGuildQuotas(100).map(q => {
    const g = guildMap.get(String(q.guildId));
    return {
      ...normalizeAiQuotaRow(q, g?.name || ''),
      guildIcon: g?.icon || g?.iconUrl || ''
    };
  });
  const guilds = [...guildMap.values()].map(g => ({
    id: String(g.id),
    name: String(g.name || 'Discord Server'),
    iconUrl: String(g.iconUrl || g.icon || ''),
    memberCount: Number(g.memberCount || 0)
  }));
  res.json({
    ok: true,
    quotas,
    summary: summarizeAiQuotas(quotas),
    guilds,
    presets: Object.entries(AI_PLAN_PRESETS).map(([id, p]) => ({ id, ...p }))
  });
});

// อัปเกรดแพ็ก AI: เปลี่ยน limit/plan เท่านั้น ไม่ล้าง used และไม่เลื่อนวันรีเซ็ต
// (แยกจากการรีเซ็ตโควตาด้านล่างซึ่งต้องยืนยันแยกต่างหาก)
function handleAiQuotaUpgrade(req, res) {
  try {
    const guildId = String(req.body?.guildId || '').trim();
    const planCode = String(req.body?.planCode || '').trim();
    if (String(req.body?.action || '') === 'reset') {
      return res.status(400).json({
        ok: false,
        error: 'รีเซ็ตโควตาใช้ปุ่มรีเซ็ตแยกต่างหาก และต้องพิมพ์รหัสเซิร์ฟเวอร์ยืนยันก่อน'
      });
    }
    if (!/^\d{15,22}$/.test(guildId)) {
      return res.status(400).json({ ok: false, error: 'ใส่ รหัสเซิร์ฟเวอร์ ตัวเลข 15–22 หลัก' });
    }
    const before = aiQuota.getQuota(guildId);
    const activated = planCode && planCode !== 'custom'
      ? aiQuota.activatePlan(guildId, planCode)
      : aiQuota.activatePlan(guildId, {
          code: 'custom',
          name: String(req.body?.planName || 'Custom AI Plan').slice(0, 80),
          monthlyTokenLimit: req.body?.monthlyTokenLimit,
          maxOutputTokens: req.body?.maxOutputTokens
        });
    // activatePlan รีเซ็ต used/resetAt ในตัว จึงคืนค่าการใช้จริงเดิมกลับ
    // เพื่อให้อัปเกรดไม่กลายเป็นการรีเซ็ตโควตาฟรี
    try {
      store.db.prepare('UPDATE guild_ai_quotas SET used_tokens = ?, reset_at = ?, updated_at = ? WHERE guild_id = ?')
        .run(before.usedTokens, before.resetAt, new Date().toISOString(), guildId);
    } catch {}
    const quota = normalizeAiQuotaRow(aiQuota.getQuota(guildId));
    auditFromReq(req, 'ai_quota_upgrade', 'guild', guildId,
      `อัปเกรดแพ็ก AI เป็น ${activated.planName} (${quota.limit.toLocaleString()} โทเคน/เดือน, ใช้ไปแล้ว ${quota.used.toLocaleString()} คงเหลือ ${quota.remaining.toLocaleString()})`);
    return res.json({ ok: true, quota, previousUsed: before.usedTokens });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
}

app.post('/api/admin/ai-quota', auth.requireAdmin, handleAiQuotaUpgrade);
app.post('/api/admin/ai-quota/upgrade', auth.requireAdmin, handleAiQuotaUpgrade);

// รีเซ็ตโควตา AI: แยก endpoint และต้องพิมพ์ รหัสเซิร์ฟเวอร์ ยืนยันให้ตรง
app.post('/api/admin/ai-quota/reset', auth.requireAdmin, (req, res) => {
  const check = validateQuotaReset(req.body || {});
  if (!check.ok) return res.status(400).json({ ok: false, error: check.error });
  try {
    const before = aiQuota.getQuota(check.guildId);
    aiQuota.activatePlan(check.guildId, {
      code: before.planCode || 'custom',
      name: before.planName || 'Custom AI Plan',
      monthlyTokenLimit: before.monthlyTokenLimit,
      maxOutputTokens: before.maxOutputTokens
    });
    const quota = normalizeAiQuotaRow(aiQuota.getQuota(check.guildId));
    auditFromReq(req, 'ai_quota_reset', 'guild', check.guildId,
      `รีเซ็ตโควตา AI (เดิมใช้ไป ${before.usedTokens.toLocaleString()} โทเคน) เหลือใช้ได้ ${quota.remaining.toLocaleString()} โทเคน`);
    return res.json({ ok: true, quota, previousUsed: before.usedTokens });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

// ล้างรูปเก่า = ย้ายไปถังพักพร้อม manifest ไม่ลบถาวร เลิกทำย้ายกลับได้จริง
app.post('/api/admin/uploads/cleanup', auth.requireAdmin, (_req, res) => {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  // หลักฐานอ้างอิงต้องครบก่อนกวาด: snapshot สำรองครอบสินค้า คูปอง ออเดอร์
  // ตั้งค่าเซิร์ฟ ร้านสาธารณะ คำขอเคลม และไฟล์ตั้งค่าบอทที่อ่านได้
  const references = [store.exportBackupSnapshot()];
  try { references.push(fs.readFileSync(path.join(BOT_DIR, 'config.json'), 'utf8')); } catch {}
  try {
    const tables = store.db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    ).all();
    for (const { name } of tables) {
      const cols = store.db.prepare(`PRAGMA table_info(${JSON.stringify(name)})`).all()
        .filter(c => /TEXT|CHAR|CLOB/i.test(String(c.type || 'TEXT')));
      for (const col of cols) {
        const rows = store.db.prepare(
          `SELECT ${JSON.stringify(col.name)} AS v FROM ${JSON.stringify(name)} WHERE ${JSON.stringify(col.name)} LIKE '%/uploads/%' LIMIT 5000`
        ).all();
        for (const r of rows) references.push(String(r.v || ''));
      }
    }
  } catch {}
  const out = cleanupOldUploads({
    uploadsDir: UPLOADS_DIR, trashDir: UPLOADS_TRASH_DIR, cutoffMs: cutoff,
    references, evidenceComplete: true,
    evidenceSources: ['backup-snapshot', 'bot-config', 'sqlite-text-columns']
  });
  if (!out.ok) return res.status(400).json(out);
  auditFromReq(_req, 'cleanup_uploads', 'storage', 'uploads', `ย้ายไฟล์อัปโหลดเก่ากว่า 30 วันไปถังพัก ${out.removed} ไฟล์ (batch ${out.batchId || '-'})`);
  res.json({ ok: true, removed: out.removed, batchId: out.batchId, referencedCount: out.referencedCount });
});

app.post('/api/admin/uploads/cleanup/:batchId/undo', auth.requireAdmin, (req, res) => {
  const out = restoreUploadCleanup({
    uploadsDir: UPLOADS_DIR, trashDir: UPLOADS_TRASH_DIR, batchId: req.params.batchId
  });
  if (!out.ok) return res.status(404).json(out);
  auditFromReq(req, 'undo_cleanup_uploads', 'storage', 'uploads',
    `เลิกทำล้างรูปเก่า batch ${req.params.batchId}: คืน ${out.restored} ไฟล์${out.conflicts.length ? ` ชนชื่อไฟล์ใหม่ ${out.conflicts.length} ไฟล์ (ไม่เขียนทับ)` : ''}`);
  res.json(out);
});

app.get('/api/admin/staff', auth.requireAdmin, (_req, res) => {
  res.json({ ok: true, staff: store.listStaffMembers() });
});

app.post('/api/admin/staff', auth.requireAdmin, (req, res) => {
  try {
    const member = store.upsertStaffMember({
      ...(req.body || {}),
      addedBy: req.adminActor?.actorUsername || req.adminActor?.actorTag || req.adminActor?.actorId || 'unknown'
    });
    auditFromReq(req, 'upsert_staff', 'staff', member.discordUserId, `ตั้งทีมงาน ${member.displayName} (${member.role})`);
    res.json({ ok: true, member, staff: store.listStaffMembers() });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/admin/staff/:discordUserId', auth.requireAdmin, (req, res) => {
  const removed = store.deleteStaffMember(req.params.discordUserId);
  if (removed) {
    auditFromReq(req, 'delete_staff', 'staff', req.params.discordUserId, `ถอดสิทธิ์ทีมงาน ${req.params.discordUserId}`);
  }
  res.json({ ok: true, removed, staff: store.listStaffMembers() });
});

app.get('/api/admin/audit-logs', auth.requireAdmin, (req, res) => {
  res.json({ ok: true, logs: store.listAuditLogs(Number(req.query.limit) || 60) });
});

app.get('/api/admin/coupons', auth.requirePermission('coupons'), (_req, res) => {
  res.json({ ok: true, coupons: store.listCoupons() });
});

app.post('/api/admin/coupons', auth.requirePermission('coupons'), (req, res) => {
  try {
    const coupon = store.upsertCoupon(req.body || {});
    auditFromReq(req, 'upsert_coupon', 'coupon', coupon.code, `บันทึกคูปอง ${coupon.code}`);
    res.json({ ok: true, coupon });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/admin/coupons/:code', auth.requirePermission('coupons'), (req, res) => {
  const removed = store.deleteCoupon(req.params.code);
  if (!removed) return res.status(404).json({ ok: false, error: 'ไม่พบคูปองนี้' });
  auditFromReq(req, 'delete_coupon', 'coupon', req.params.code, `ลบคูปอง ${req.params.code}`);
  res.json({ ok: true });
});

app.get('/api/admin/arcade', auth.requirePermission('coupons'), (_req, res) => {
  res.json({ ok: true, ...store.getAdminArcadeOverview() });
});

app.put('/api/admin/arcade/config', auth.requirePermission('coupons'), (req, res) => {
  try {
    const config = store.saveArcadeConfig(req.body || {});
    auditFromReq(
      req,
      'update_arcade_config',
      'arcade',
      'config',
      `อัปเดตมินิเกม: ${config.enabled ? 'เปิด' : 'ปิด'} · โควตา ${config.dailyUserLimit}/วัน · งบ ฿${config.dailyBudgetThb}/วัน`
    );
    res.json({ ok: true, config, ...store.getAdminArcadeOverview() });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/arcade/cleanup-coupons', auth.requirePermission('coupons'), (req, res) => {
  const out = store.cleanupExpiredGameCoupons();
  auditFromReq(req, 'cleanup_game_coupons', 'coupon', 'GAME-*', `ล้างคูปองเกมที่หมดอายุ/ใช้แล้ว ${out.deletedCount} ใบ`);
  res.json({ ok: true, ...out, coupons: store.listCoupons(), overview: store.getAdminArcadeOverview() });
});

app.delete('/api/admin/arcade/plays/:id', auth.requirePermission('coupons'), (req, res) => {
  const removed = store.deleteArcadePlay(req.params.id);
  if (removed) {
    auditFromReq(req, 'delete_arcade_play', 'arcade', String(req.params.id), `ลบรายการคะแนน Arcade #${req.params.id}`);
  }
  res.json({ ok: true, removed, overview: store.getAdminArcadeOverview() });
});

// เลิกทำลบคะแนน: คืนแถวเดิม id เดิมจากสำเนาใน admin_undo_archive
app.post('/api/admin/arcade/plays/:id/restore', auth.requirePermission('coupons'), (req, res) => {
  const out = store.restoreArcadePlay(req.params.id);
  if (!out.ok) return res.status(409).json(out);
  auditFromReq(req, 'restore_arcade_play', 'arcade', String(req.params.id),
    `เลิกทำลบคะแนน Arcade #${req.params.id}${out.alreadyRestored ? ' (คืนไปแล้ว)' : ''}`);
  res.json({ ...out, overview: store.getAdminArcadeOverview() });
});

app.post('/api/admin/arcade/bans', auth.requirePermission('coupons'), (req, res) => {
  try {
    const ban = store.upsertArcadeBan({
      discordUserId: req.body?.discordUserId,
      reason: req.body?.reason,
      bannedBy: req.adminActor?.actorUsername || req.adminActor?.actorTag || req.adminActor?.actorId || 'unknown'
    });
    auditFromReq(req, 'ban_arcade_user', 'arcade_ban', ban.discordUserId, `ระงับสิทธิ์รางวัล Arcade: ${ban.discordUserId} (${ban.reason})`);
    res.json({ ok: true, ban, overview: store.getAdminArcadeOverview() });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/admin/arcade/bans/:discordUserId', auth.requirePermission('coupons'), (req, res) => {
  const removed = store.removeArcadeBan(req.params.discordUserId);
  if (removed) {
    auditFromReq(req, 'unban_arcade_user', 'arcade_ban', String(req.params.discordUserId), `ปลดระงับสิทธิ์รางวัล Arcade: ${req.params.discordUserId}`);
  }
  res.json({ ok: true, removed, overview: store.getAdminArcadeOverview() });
});

app.get('/api/admin/arcade/export-csv', auth.requirePermission('coupons'), (req, res) => {
  const csv = store.exportArcadePlaysCsv(Number(req.query.limit) || 500);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="meovv-arcade-plays.csv"');
  res.send(csv);
});

app.get('/api/admin/economy-config', auth.requireAdmin, (_req, res) => {
  res.json({ ok: true, config: store.getEconomyConfig() });
});

app.put('/api/admin/economy-config', auth.requireAdmin, (req, res) => {
  try {
    const config = store.saveEconomyConfig(req.body || {});
    auditFromReq(
      req,
      'update_economy_config',
      'economy',
      'config',
      `อัปเดตเศรษฐกิจร้าน: เช็คอิน ${config.checkinEnabled ? 'เปิด' : 'ปิด'} · แนะนำเพื่อน ${config.referralEnabled ? `${config.referralRatePercent}%` : 'ปิด'}`
    );
    res.json({ ok: true, config });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/admin/season-config', auth.requirePermission('coupons'), (_req, res) => {
  res.json({ ok: true, config: store.getSeasonConfig(), season: store.getWeeklyArcadeSeason() });
});

app.put('/api/admin/season-config', auth.requirePermission('coupons'), (req, res) => {
  try {
    const config = store.saveSeasonConfig(req.body || {});
    auditFromReq(req, 'update_season_config', 'arcade', 'season', `อัปเดตซีซันรายสัปดาห์: ${config.title}`);
    res.json({ ok: true, config, season: store.getWeeklyArcadeSeason() });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/admin/site-config', auth.requireAdmin, (_req, res) => {
  res.json({ ok: true, config: store.getSiteConfig() });
});

app.post('/api/admin/site-config', auth.requireAdmin, (req, res) => {
  try {
    const config = store.saveSiteConfig(req.body || {});
    auditFromReq(
      req,
      'update_site_config',
      'site',
      'storefront',
      `อัปเดตประกาศหน้าร้าน${config.maintenanceMode ? ' (เปิดโหมดปรับปรุง)' : ''}`
    );
    res.json({ ok: true, config });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/admin/stock', auth.requirePermission('stock'), (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  // คีย์สต็อก mask เป็นค่าเริ่มต้นเสมอ แม้แต่แอดมินที่ปลดล็อกแล้ว
  res.json({ ok: true, products: maskStockProducts(store.listAdminStock()), lowStockThreshold: LOW_STOCK_THRESHOLD });
});

// แสดงคีย์จริงเฉพาะแอดมินที่มีสิทธิ์ stock และปลดล็อกแล้ว + บันทึก audit ทุกครั้ง
app.post('/api/admin/stock/:id/reveal-keys', auth.requirePermission('stock'), (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const product = store.listAdminStock().find(p => p.id === String(req.params.id || ''));
  if (!product) return res.status(404).json({ ok: false, error: 'ไม่พบสินค้านี้ในสต็อก' });
  auditFromReq(req, 'reveal_stock_keys', 'product', product.id,
    `แสดงคีย์สต็อกจริงของ ${product.title} (${Array.isArray(product.items) ? product.items.length : 0} คีย์)`);
  return res.json({ ok: true, product: { ...product, itemsMasked: false, itemCount: product.items?.length || 0 } });
});

// เติมคีย์สุ่ม crypto เข้าสต็อก (ตอบกลับแบบ mask และบันทึกการกระทำ)
app.post('/api/admin/stock/:id/generate-keys', auth.requirePermission('stock'), (req, res) => {
  try {
    const out = store.generateStockKeysForProduct(req.params.id, req.body?.count);
    auditFromReq(req, 'generate_stock_keys', 'product', out.product.id,
      `สร้างคีย์สต็อกสุ่ม ${out.generatedCount} คีย์ให้ ${out.product.title}`);
    return res.json({ ok: true, product: maskStockProduct(out.product), generatedCount: out.generatedCount });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/stock', auth.requirePermission('stock'), (req, res) => {
  try {
    const beforeList = store.listAdminStock();
    const prevProd = req.body?.id ? beforeList.find(p => p.id === String(req.body.id)) : null;
    const prevAvail = prevProd ? (prevProd.unlimited ? 999 : (prevProd.items?.length || 0)) : 0;

    const product = store.upsertStockProduct(req.body || {});
    const nextAvail = product.unlimited ? 999 : (product.items?.length || 0);
    let notifiedCount = 0;
    if (!product.unlimited && prevAvail === 0 && nextAvail > 0) {
      const subs = store.consumeRestockSubscribers(product.id);
      const origin = resolveAppUrlForRequest(req);
      const storeUrl = origin ? `${origin}/store` : '';
      for (const uid of subs) {
        if (bot.sendRestockAlertDm(uid, product, storeUrl)) notifiedCount++;
      }
    }
    auditFromReq(req, 'upsert_stock', 'product', product.id, `บันทึกสินค้า ${product.title} (฿${product.price})`);
    res.json({ ok: true, product: maskStockProduct(product), restockNotifiedCount: notifiedCount });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/admin/stock/:id', auth.requirePermission('stock'), (req, res) => {
  const removed = store.deleteStockProduct(req.params.id);
  if (!removed) return res.status(404).json({ ok: false, error: 'ไม่พบสินค้า' });
  auditFromReq(req, 'delete_stock', 'product', req.params.id, `ลบสินค้า ${req.params.id}`);
  res.json({ ok: true });
});

app.get('/api/admin/orders', auth.requirePermission('orders'), (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  // รวมออเดอร์ทุกทาง เลขเดียวกับที่ลูกค้าเห็นใน Discord ค้นเลขไหนก็เจอใบนั้น
  // มีคำค้นให้ค้นจากฐานตรง ๆ ใบจำลองเพิ่งสร้างไม่ต้องรอจอโหลดรายการใหม่
  const query = String(req.query.q || '').trim().slice(0, 80);
  const source = query ? store.searchAdminOrders(query) : store.listAdminOrders();
  const orders = source.map(o => ({
    ...maskOrderVoucherCodes(o),
    // ลิงก์รูปสลิปอายุสั้นเฉพาะแอดมินสิทธิ์ orders ที่เรียก endpoint นี้
    slipImageUrl: signedPrivateSlipUrl(o.slipImageUrl, SLIP_VIEW_SECRET),
    receiptSecret: o.receiptSecret ? maskStockKey(o.receiptSecret) : '',
    receiptSecretMasked: true,
    deliveredItem: o.deliveredItem && !String(o.deliveredItem).includes(' ')
      ? maskStockKey(String(o.deliveredItem).split('\n')[0]) + (String(o.deliveredItem).includes('\n') ? '\n…' : '')
      : o.deliveredItem
  }));
  res.json({ ok: true, orders });
});

// แสดง รหัสลับใบเสร็จ / คีย์ที่ส่งมอบแล้ว เฉพาะแอดมินปลดล็อกแล้ว และบันทึกการกระทำ
app.post('/api/admin/orders/:ref/reveal-secret', auth.requirePermission('orders'), (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const order = store.getOrderRaw(req.params.ref);
  if (!order) return res.status(404).json({ ok: false, error: 'ไม่พบออเดอร์นี้' });
  auditFromReq(req, 'reveal_order_secret', 'order', order.ref, `แสดงรหัสลับใบเสร็จ/คีย์ของออเดอร์ ${order.ref}`);
  return res.json({ ok: true, ref: order.ref, receiptSecret: order.receiptSecret, deliveredItem: order.deliveredItem });
});

// ติด/ถอดธงออเดอร์จำลองย้อนหลัง ไม่ลบข้อมูล ยอดจำลองแยกจากยอดขายจริง
app.post('/api/admin/orders/:ref/test-flag', auth.requirePermission('orders'), (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const isTest = req.body?.isTest !== false;
    const order = store.markOrderAsTest(req.params.ref, isTest, String(req.body?.reason || 'แอดมินติดธงออเดอร์จำลอง'));
    if (!order) return res.status(404).json({ ok: false, error: 'ไม่พบออเดอร์นี้' });
    auditFromReq(req, isTest ? 'mark_order_test' : 'unmark_order_test', 'order', order.ref, `${isTest ? 'ติดธงออเดอร์จำลอง' : 'ถอดธงออเดอร์จำลอง'} ${order.ref}`);
    return res.json({ ok: true, order: { ref: order.ref, isTest: Boolean(order.isTest), testReason: order.testReason || '' }, testOrders: store.getTestOrderSummary() });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

// สลิปจำลองจากปุ่มเว็บแอดมิน: ใบเว็บและใบจำลอง Discord เดินทางเดียวกัน
// ตัดสินสำเร็จครั้งเดียวเท่านั้นที่แจ้งห้องและทัก DM กดซ้ำถูกปฏิเสธจาก
// สถานะในฐาน จึงไม่มี DM ใบที่สอง และยอดขายจริงไม่ขยับเพราะใบจำลอง
// ไม่เคยเข้ากองยอดจริงตั้งแต่ต้น
async function handleSimulatedSlipForAdmin(req, res, { action, guildId = '' } = {}) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (action === 'decide' && typeof req.body?.approve !== 'boolean') {
      return res.status(400).json({ ok: false, error: 'เลือกอนุมัติหรือปฏิเสธสลิปจำลองก่อน' });
    }
    const approve = req.body?.approve === true;
    const sessionUserId = getDiscordSession(req.cookies?.[SESSION_COOKIE_NAME])?.user?.id || '';
    const actorId = String(sessionUserId || req.adminActor?.actorId || auth.getActorInfo(req)?.actorId || '');
    const out = action === 'submit'
      ? store.submitSimulatedSlipForAdmin(req.params.ref, { actorId, guildId })
      : store.decideSimulatedSlipForAdmin(req.params.ref, { approve, actorId, guildId });
    const headline = action === 'submit'
      ? '🧾 ส่งสลิปจำลองแล้ว (ไม่ใช่เงินจริง)'
      : approve
        ? '✅ อนุมัติสลิปจำลองและส่งจำลองแล้ว ไม่มอบสิทธิ์จริง'
        : '✖️ ปฏิเสธสลิปจำลองแล้ว ออเดอร์กลับไปรอส่งใหม่';
    auditFromReq(req,
      action === 'submit' ? 'submit_simulated_slip' : approve ? 'approve_simulated_slip' : 'reject_simulated_slip',
      'order', out.order.ref, `${headline} ${out.order.ref}`);
    bot.notifyWebOrder(out.dmOrder, headline);
    const dmSent = bot.sendCustomerOrderDm(out.dmOrder, headline);
    broadcastOrderUpdate(out.order.ref);
    return res.json({
      ok: true,
      order: out.order,
      simulated: true,
      simulatedDelivered: Boolean(out.simulatedDelivered),
      simulatedDeliveryPending: Boolean(out.simulatedDeliveryPending),
      delivered: false,
      grantedRole: false,
      realMoneyMoved: false,
      dmSent: Boolean(dmSent)
    });
  } catch (err) {
    const message = String(err?.message || 'สลิปจำลองไม่สำเร็จ');
    const status = /ไม่พบออเดอร์/.test(message) ? 404 : 409;
    return res.status(status).json({ ok: false, error: message });
  }
}

app.post('/api/admin/orders/:ref/simulated-slip', auth.requirePermission('orders'), (req, res) =>
  handleSimulatedSlipForAdmin(req, res, { action: 'submit' }));

app.post('/api/admin/orders/:ref/simulated-slip/decide', auth.requirePermission('orders'), (req, res) =>
  handleSimulatedSlipForAdmin(req, res, { action: 'decide' }));

app.post('/api/admin/orders/:ref/refund', auth.requirePermission('refunds'), (req, res) => {
  try {
    const reason = String(req.body?.reason || 'คืนเงินตามคำขอ').slice(0, 120);
    const requestRef = String(req.body?.requestRef || '').trim().slice(0, 80);
    const out = store.refundOrderToWallet(req.params.ref, reason, { requestRef });
    if (!out.duplicate) {
      auditFromReq(req, 'refund_order', 'order', out.order.ref, `คืนเงิน ฿${out.refundAmount} เข้ากระเป๋า ${out.order.discordUserId} (${reason})`);
      bot.notifyWebOrder(out.order, `💸 คืนเงินเข้ากระเป๋า ฿${out.refundAmount}`);
      bot.sendCustomerOrderDm(out.order, `💸 คืนเงิน ฿${out.refundAmount} เข้ากระเป๋าของคุณแล้ว`);
    }
    broadcastOrderUpdate(out.order.ref);
    res.json({
      ok: true, ...out,
      messageTh: out.duplicate
        ? 'ออเดอร์นี้คืนเงินเข้ากระเป๋าไปแล้ว ยอดเดิมยังอยู่ ไม่ได้คืนซ้ำ'
        : 'คืนเงินเข้ากระเป๋าลูกค้าแล้ว'
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/admin/warranty-claims', auth.requirePermission('claims'), (_req, res) => {
  const claims = store.listWarrantyClaims({ all: true }).map(c => ({
    ...c,
    // หลักฐานเคลมเปิดผ่านลิงก์เซ็นชื่อหมดอายุสั้น หน้าแอดมิน <img> ส่ง Bearer ไม่ได้
    proofUrl: signedPrivateClaimProofUrl(c.proofUrl, SLIP_VIEW_SECRET),
    replacementKey: c.replacementKey ? maskStockKey(c.replacementKey) : c.replacementKey
  }));
  res.json({ ok: true, claims });
});

app.post('/api/admin/warranty-claims/:id/resolve', auth.requirePermission('claims'), (req, res) => {
  try {
    const out = store.resolveWarrantyClaim({
      claimId: req.params.id,
      action: req.body?.action,
      replacementKey: req.body?.replacementKey,
      adminNote: req.body?.adminNote
    });
    auditFromReq(req, 'resolve_claim', 'claim', req.params.id, `จัดการคำขอเคลม #${req.params.id} (${out.claim.status})`);
    if (out.order) {
      bot.sendCustomerOrderDm(out.order, out.claim.status === 'replaced' ? '🛡️ คำขอเคลมได้รับการเปลี่ยนคีย์ทดแทนแล้ว' : 'แจ้งผลการตรวจสอบคำขอเคลม');
      broadcastOrderUpdate(out.order.ref);
    }
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// เลิกทำปฏิเสธเคลม: คืนสถานะ open จริงให้ตรวจใหม่ได้
app.post('/api/admin/warranty-claims/:id/reopen', auth.requirePermission('claims'), (req, res) => {
  const out = store.reopenRejectedWarrantyClaim(req.params.id);
  if (!out.ok) return res.status(409).json(out);
  auditFromReq(req, 'reopen_claim', 'claim', req.params.id,
    `เลิกทำปฏิเสธคำขอเคลม #${req.params.id} คืนเป็น open${out.alreadyRestored ? ' (คืนไปแล้ว)' : ''}`);
  res.json(out);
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
    return res.status(400).json({ ok: false, error: 'เลือกหรือใส่ Channel ID ให้ถูกต้อง (ตัวเลข 15–22 หลัก)' });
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
    const imageUrl = normalizeStudioImageUrl(rawImg, publicOrigin);
    return { ...em, imageUrl };
  });
  const editMessageId = String(req.body?.editMessageId || '').replace(/[^0-9]/g, '');
  const result = await bot.sendEmbedToChannel(channelId, normalizedEmbeds, req.body?.buttons || [], editMessageId, guildId);
  if (!result.ok) return res.status(400).json(result);
  res.json({
    ok: true,
    channelName: result.channelName || '',
    messageId: result.messageId || '',
    edited: Boolean(result.edited),
    imageAttached: Boolean(result.imageAttached),
    imageFallbackTh: result.imageFallbackTh || '',
    droppedButtons: Number(result.droppedButtons) || 0,
    droppedButtonsTh: result.droppedButtonsTh || ''
  });
});

app.post('/api/bot/send-webhook', aiLimiter, async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: 'Forbidden origin' });
  }
  const webhookUrl = String(req.body?.webhookUrl || '').trim();
  const match = webhookUrl.match(/^https:\/\/(?:ptb\.|canary\.)?discord\.com\/api\/webhooks\/(\d{15,22})\/([A-Za-z0-9._-]+)$/);
  if (!match) {
    return res.status(400).json({ ok: false, error: 'ลิงก์แจ้งเตือน Discord ไม่ถูก ต้องขึ้นต้นด้วย https://discord.com/api/webhooks/' });
  }
  const safeWebhookUrl = `https://discord.com/api/webhooks/${match[1]}/${match[2]}`;
  const embeds = Array.isArray(req.body?.embeds) ? req.body.embeds : [];
  if (!embeds.length) {
    return res.status(400).json({ ok: false, error: 'ไม่พบข้อมูลการ์ด Embed' });
  }
  const publicOrigin = resolveAppUrlForRequest(req);
  const formattedEmbeds = embeds.slice(0, 3).map(em => {
    const rawColor = String(em?.color || '#e12d84').replace(/^#/, '');
    const parsedColor = /^[0-9a-fA-F]{6}$/.test(rawColor) ? parseInt(rawColor, 16) : 0xe12d84;
    const rawImg = String(em?.imageUrl || '').trim();
    const imageUrl = normalizeStudioImageUrl(rawImg, publicOrigin);
    const payload = {
      title: String(em?.title || '').slice(0, 256) || undefined,
      description: String(em?.description || '').slice(0, 4096) || undefined,
      color: parsedColor,
      fields: Array.isArray(em?.fields)
        ? em.fields.slice(0, 12).map(f => ({
            name: String(f?.name || 'หัวข้อ').slice(0, 256),
            value: String(f?.value || '-').slice(0, 1024),
            inline: Boolean(f?.inline)
          }))
        : undefined
    };
    if (/^https?:\/\//i.test(imageUrl)) {
      payload.image = { url: imageUrl };
    }
    if (em?.footer) {
      payload.footer = { text: String(em.footer).slice(0, 2048) };
    }
    return payload;
  });

  try {
    const username = String(req.body?.username || 'meovv').trim().slice(0, 80) || 'meovv';
    const avatarUrl = publicOrigin
      ? bannerImageUrl('cosmos', 1200, 400)
      : undefined;
    // แผงที่ส่งผ่าน webhook ก็เป็น Components V2 เหมือนแผงจากบอท
    // ต้องเติม with_components=true ไม่งั้น Discord ทิ้งคอมโพเนนต์เงียบ ๆ
    const v2Payload = toComponentsV2({ embeds: formattedEmbeds });
    const resp = await fetch(`${safeWebhookUrl}?with_components=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        avatar_url: avatarUrl,
        flags: v2Payload.flags,
        allowed_mentions: { parse: ['users'] },
        components: v2Payload.components
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return res.status(400).json({ ok: false, error: `Webhook ตอบกลับ ${resp.status}: ${errText.slice(0, 120) || 'ส่งไม่สำเร็จ'}` });
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.name === 'TimeoutError' ? 'การเชื่อมต่อ Discord หมดเวลา (ลองใหม่)' : (err?.message || 'ส่งการ์ดเข้า Discord ไม่สำเร็จ') });
  }
});

app.post('/api/admin/orders/:ref/status', auth.requirePermission('orders'), (req, res) => {
  try {
    let order = store.fulfillWebOrder(
      req.params.ref,
      String(req.body?.status || ''),
      String(req.body?.serviceStatus || '')
    );
    // hook ร่วมกับฝั่งแชท: แอดมินอนุมัติสลิป/เปลี่ยนสถานะก็เปิดสิทธิ์ครั้งเดียว
    const entitlementResult = orderFinalizer.finalizeOrderEntitlements(order);
    const aiPlanResult = entitlementResult.aiPlanResult;
    if (entitlementResult.errors.length) {
      console.error(`[finalize] ออเดอร์ ${order.ref} เปิดสิทธิ์ไม่ครบ: ${entitlementResult.errors.join(' | ')}`);
      order = store.markOrderAutoDeliverError(order.ref, `เปิดสิทธิ์ไม่ครบ: ${entitlementResult.errors.join(' | ')}`) || order;
    } else if (!entitlementResult.skipped && String(order.autoDeliverError || '').startsWith('เปิดสิทธิ์ไม่ครบ')) {
      order = store.markOrderAutoDeliverError(order.ref, '') || order;
    }
    if (['paid', 'delivered'].includes(order.status)) {
      postPayQueue.enqueue(order.ref, ['entitlement', 'role_grant'], {
        guildId: String(order.guildId || order.items?.[0]?.guildId || '')
      });
    }
    const roleGrantTriggered = order.status === 'delivered' ? triggerOrderRoles(order).triggered : false;
    auditFromReq(req, 'order_status', 'order', order.ref, `เปลี่ยนสถานะออเดอร์ ${order.ref} เป็น ${order.status}${entitlementResult.errors.length ? ` เปิดสิทธิ์ไม่ครบ: ${entitlementResult.errors.join(' | ')}` : ''}`);
    bot.notifyWebOrder(order, entitlementResult.errors.length
      ? 'แอดมินอนุมัติแล้ว แต่เปิดสิทธิ์แพ็ก/AI ไม่ครบ ทีมงานต้องตามให้'
      : 'แอดมินอัปเดตสถานะออเดอร์');
    if (order.status === 'delivered' || order.status === 'paid') {
      bot.sendCustomerOrderDm(order, entitlementResult.errors.length
        ? 'ยืนยันยอดแล้ว แต่เปิดสิทธิ์ยังไม่ครบ ทีมงานกำลังตามให้ ไม่ต้องจ่ายซ้ำ'
        : 'ใบเสร็จคำสั่งซื้อ meovv ของคุณ');
      if (order.giftDiscordId && order.giftDiscordId !== order.discordUserId && order.status === 'delivered') {
        bot.sendCustomerOrderDm(order, '🎁 คุณได้รับของขวัญจากร้าน meovv!', order.giftDiscordId);
      }
    }
    broadcastOrderUpdate(order.ref);
    res.json({ ok: true, order: maskOrderVoucherCodes(order), roleGrantTriggered, aiPlanResult, entitlementErrors: entitlementResult.errors });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/orders/:ref/service-status', auth.requirePermission('orders'), (req, res) => {
  try {
    const order = store.updateOrderServiceStatus(req.params.ref, String(req.body?.serviceStatus || ''));
    auditFromReq(req, 'service_status', 'order', order.ref, `อัปเดตงานบริการ ${order.ref} -> ${order.serviceStatus}`);
    bot.notifyWebOrder(order, 'อัปเดตคิวงานบริการ');
    broadcastOrderUpdate(order.ref);
    res.json({ ok: true, order: maskOrderVoucherCodes(order) });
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
    return res.status(400).json({ ok: false, error: 'ออเดอร์นี้จบไปแล้วหรือถูกยกเลิกแล้ว' });
  }
  const auto = await autoFulfillDecosOrder(order);
  if (!auto.ok) {
    return res.status(auto.httpStatus || 400).json({ ok: false, error: auto.error });
  }
  bot.notifyWebOrder(auto.order, 'ส่งมอบกรอบโปรไฟล์อัตโนมัติ');
  bot.sendCustomerOrderDm(auto.order, 'ส่งกรอบโปรไฟล์ Discord ให้แล้ว');
  broadcastOrderUpdate(auto.order.ref);
  res.json({ ok: true, order: auto.order, gifts: auto.gifts });
});

// ปรับยอด Wallet โดยแอดมิน: บังคับ amount != 0, มีเหตุผล, และพิมพ์ยืนยัน
// ชื่อผู้ใช้ + ยอดให้ตรงกันฝั่งเซิร์ฟเวอร์ ไม่งั้นปฏิเสธ และ audit ทุกครั้ง
function handleWalletAdjust(req, res) {
  const check = validateWalletAdjust(req.body || {});
  if (!check.ok) {
    auditFromReq(req, 'adjust_wallet_rejected', 'user', check.userId || String(req.body?.userId || ''),
      `ปฏิเสธการปรับ Wallet: ${check.errors.join('; ')}`);
    return res.status(400).json({ ok: false, error: check.error, errors: check.errors });
  }
  try {
    // เลขอ้างอิงจากปุ่มยืนยันเป็นคีย์กันกดซ้ำในฐานข้อมูล
    // กดซ้ำหรือส่งคำขอเดิมใหม่ ยอดไม่ขยับอีกและตอบผลของรายการเดิมกลับไปโชว์
    const adjustKey = `admin-adjust:${check.requestRef}`;
    const kind = check.amount > 0 ? 'admin_credit' : 'admin_debit';
    const out = store.adjustBotBalance(check.userId, check.amount, {
      kind, ref: check.requestRef, note: check.reason, idempotencyKey: adjustKey
    });
    store.recordWalletTransaction({
      discordUserId: check.userId,
      kind,
      amount: check.amount,
      balanceAfter: out.resultBalance,
      ref: check.requestRef,
      note: check.reason,
      idempotencyKey: adjustKey
    });
    if (!out.duplicate) {
      auditFromReq(req, 'adjust_wallet', 'user', check.userId,
        `ปรับ Wallet ${check.username} (${check.userId}) ${check.amount >= 0 ? '+' : ''}${check.amount}฿ เหลือ ฿${out.resultBalance} เลขอ้างอิง ${check.requestRef}: ${check.reason}`);
    }
    return res.json({
      ok: true,
      ...out,
      balance: out.resultBalance,
      currentBalance: out.currentBalance,
      username: check.username,
      amount: check.amount,
      requestRef: check.requestRef,
      messageTh: out.duplicate
        ? 'รายการนี้บันทึกไปแล้ว ยอดเดิมยังอยู่ ไม่ได้ปรับซ้ำ'
        : 'ปรับยอดกระเป๋าเงินแล้ว'
    });
  } catch (err) {
    auditFromReq(req, 'adjust_wallet_rejected', 'user', check.userId,
      `ปรับ Wallet ${check.username} (${check.userId}) ${check.amount}฿ ไม่สำเร็จ: ${err.message}`);
    const conflict = err.code === 'WALLET_IDEMPOTENCY_CONFLICT';
    return res.status(conflict ? 409 : 400).json({
      ok: false,
      error: conflict
        ? 'เลขอ้างอิงนี้เคยใช้กับรายการปรับยอดอื่นแล้ว เปิดรายการใหม่จากปุ่มปรับยอด'
        : err.message
    });
  }
}

app.post('/api/bot/users/balance', auth.requireAdmin, handleWalletAdjust);
app.post('/api/admin/wallet/adjust', auth.requireAdmin, handleWalletAdjust);

/* --- เส้นทางรูปแบนเนอร์รุ่นเก่า ---
   แผงเดิมยังชี้ /banner/<ชื่อ>.png อยู่ พาไปรูปแจกฟรีที่ตรวจสิทธิ์แล้ว
   ไม่วาดรูปสดเองอีก Discord และเว็บจะเห็นภาพจริงชัด ๆ */
app.get('/banner/:id.png', (req, res) => {
  const id = String(req.params.id || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const w = Math.max(120, Math.min(1600, Number(req.query.w) || 1200));
  const h = Math.max(40, Math.min(1200, Number(req.query.h) || 400));
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.redirect(302, bannerImageUrl(id, w, h));
});

/* --- ลิงก์รูปแบรนด์รุ่นเก่าที่ค้างในแผง Discord เดิม ---
   ไฟล์ภาพไบนารีชุดนั้นหายจากชุดที่เผยแพร่จริง เว็บเคยตอบ 404
   พาไปรูปแจกฟรี แผงเก่าโหลดรูปได้เองโดยไม่ต้องวางแผงใหม่ */
app.get(/^\/brand\/[^/]+\.(?:gif|png|jpe?g|webp)$/, (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.redirect(302, /avatar/i.test(req.path) ? PANEL_THUMBNAIL_URL : PANEL_BANNER_URL);
});
// รูปหัวแผงรุ่นเก่าชี้ไฟล์อัปโหลดชื่อ file_*.gif ที่ไม่มีในชุดเผยแพร่
// แผงเดิมยังค้างลิงก์นั้นอยู่ พาไปรูปแจกฟรีแทนกรอบรูปพัง
app.get(/^\/file_[A-Za-z0-9_-]+\.gif$/, (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.redirect(302, PANEL_BANNER_URL);
});

/* --- เส้นทางรูปการ์ดรุ่นเก่า ---
   แผงเดิมชี้ /cards/luma/<รหัส>.png อยู่ พาไปรูปแจกฟรีประจำใบนั้น
   ไม่วาดภาพเบลอจากระดับการ์ดอีกต่อไป */
app.get('/cards/luma/:id.png', (req, res) => {
  const id = String(req.params.id || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  if (id === 'share') return res.redirect(302, cardImageUrl('share', 1200, 630));
  if (id === 'shop-banner') return res.redirect(302, cardImageUrl('shop-banner', 1200, 400));
  return res.redirect(302, cardImageUrl(id, 600, 840));
});

/* --- Confined Public GIF Asset Route --- */
app.get('/:filename', (req, res, next) => {
  const resolved = resolveSafeGif(__dirname, req.params.filename);
  if (!resolved) return next();
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.redirect(302, resolved);
});

async function startServer() {
  const distDir = path.join(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(distDir, 'index.html'));

  // เส้นทางที่ไม่มีอยู่ต้องตอบ 404 จริง ไม่ใช่หน้าร้าน 200 กลบไว้
  // (เส้นทาง API/หน้า SEO/ไฟล์ GIF ลงทะเบียนไว้ก่อนหน้านี้หมดแล้ว)
  const fallback = (req, res, next) => {
    const kind = classifyFallbackPath(req.path, SEO_SLUGS);
    if (kind === 'api') {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(404).json({ ok: false, error: 'ไม่พบเส้นทางนี้' });
    }
    // ไฟล์ชิ้นย่อยรุ่นเก่าที่ถูกลบหลังเผยแพร่: ตอบ 404 แบบไม่ให้แคชเก็บ
    // เบราว์เซอร์จะได้ไม่จำความพังไว้ พอโหลดหน้าใหม่ก็ได้ไฟล์รุ่นปัจจุบัน
    if (kind === 'file') {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(404).end();
    }
    // พิมพ์ /STORE หรือ //ai มาผิด ให้พาไปหน้าเดิมแทนหน้า 404
    if (kind === 'missing' && (req.method === 'GET' || req.method === 'HEAD')) {
      const canonical = canonicalRedirectPath(req.path, SEO_SLUGS);
      if (canonical) {
        const query = req.originalUrl.includes('?') ? `?${req.originalUrl.split('?')[1]}` : '';
        return res.redirect(301, `${canonical}${query}`);
      }
    }
    if (kind === 'missing' && (req.method === 'GET' || req.method === 'HEAD')) {
      return res.status(404).type('html').send(renderNotFoundHtml(req.path));
    }
    if (kind === 'missing') {
      return res.status(404).json({ ok: false, error: 'ไม่พบเส้นทางนี้' });
    }
    return next();
  };

  // ไอคอนเก่าไม่มีไฟล์แล้ว เบราว์เซอร์เก่าขอมาตรง ๆ ให้ไปตัวใหม่แทน
  app.get('/favicon.ico', (_req, res) => res.redirect(302, PANEL_THUMBNAIL_URL));

  if (isProd) {
    app.use(express.static(distDir, {
      setHeaders: (res, filePath) => {
        res.setHeader('Cache-Control', staticCacheControlForPath(filePath));
      }
    }));
    app.use(fallback);
    app.use((_req, res) => {
      // หน้าแอปต้องตรวจรุ่นใหม่ทุกครั้ง กันถือหน้าเก่าที่ชี้ไฟล์ชิ้นย่อยที่ลบแล้ว
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa'
    });
    // ตอนพัฒนา ไฟล์ต้นฉบับของ Vite ต้องผ่านก่อน ที่เหลือค่อยเช็กว่าลิงก์ตายไหม
    app.use((req, res, next) => {
      if (/^\/(src|node_modules|@vite|@fs|@id)\//.test(req.path) || req.path.startsWith('/@')) return next();
      // ไฟล์สาธารณะให้ Vite เสิร์ฟเอง ตัวที่ต้องกันคือ API ผิดเส้นกับหน้าที่ไม่มีอยู่
      if (classifyFallbackPath(req.path, SEO_SLUGS) === 'file') return next();
      return fallback(req, res, next);
    });
    app.use(vite.middlewares);
  }

  httpServer = app.listen(PORT, HOST, () => {
    console.log(`meovv Discord Studio listening on http://${HOST}:${PORT}`);
    bot.bootAutoStart();
    setInterval(async () => {
      try {
        const due = store.listDueRoleGrants();
        for (const grant of due) {
          const sent = bot.revokeDiscordRole(grant.discordUserId, grant.roleId, grant.guildId, `ครบกำหนดยศ ${grant.roleTitle || grant.durationDays + ' วัน'}`);
          if (sent.ok) {
            store.markRoleGrantRevoked(grant.id);
          }
        }
        const reminders = store.listDueRenewalReminders();
        const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
        for (const r of reminders) {
          const dmSent = bot.sendRenewalReminderDm(r, appUrl ? `${appUrl}/s/${r.guildId}` : '');
          if (dmSent) {
            store.markRoleReminderSent(r.id);
          }
        }
        // เตือนแพ็กสมาชิกใกล้หมดอายุ (7/3/1 วัน) และใบค้างจ่ายใกล้หมดเวลา (12/2 ชั่วโมง)
        // กันทักซ้ำใน renewalReminders ส่งพลาดปล่อยจองไว้ทักรอบถัดไป
        try {
          await renewalReminders.runSweep({
            orders: store.readWebOrders(),
            send: reminder => bot.sendShopReminderDm(reminder)
          });
        } catch {}
        const dueEmbeds = store.listDueScheduledEmbeds();
        for (const item of dueEmbeds) {
          const res = await bot.sendEmbedToChannel(item.channelId, item.embeds, item.buttons, '', item.guildId).catch(() => null);
          if (res?.ok) {
            store.markScheduledEmbedSent(item.id, item.intervalHours);
          }
        }
        // Auto-post Weekly Arcade Top 3 Season Podium once per seasonKey (no extra slash command needed)
        const seasonStatePath = path.join(__dirname, 'bot', 'XM_DATA', 'season_announce_state.json');
        let lastAnnouncedKey = '';
        try {
          if (fs.existsSync(seasonStatePath)) {
            lastAnnouncedKey = JSON.parse(fs.readFileSync(seasonStatePath, 'utf8')).lastSeasonKey || '';
          }
        } catch {}
        const curSeason = store.getWeeklyArcadeSeason({});
        const announceCh = String(store.sanitizeBotConfig(store.readBotConfigRaw())?.Channel_Order_Admin || '').replace(/[^0-9]/g, '');
        if (curSeason?.seasonKey && curSeason.seasonKey !== lastAnnouncedKey && Array.isArray(curSeason.podium) && curSeason.podium.length > 0 && /^\d{15,22}$/.test(announceCh)) {
          const posted = await bot.announceWeeklySeason(announceCh, curSeason, appUrl ? `${appUrl}/store` : '').catch(() => null);
          if (posted?.ok) {
            try {
              fs.mkdirSync(path.dirname(seasonStatePath), { recursive: true });
              fs.writeFileSync(seasonStatePath, JSON.stringify({ lastSeasonKey: curSeason.seasonKey, announcedAt: new Date().toISOString() }, null, 2));
            } catch {}
          }
        }
        // ตัวตามเก็บออเดอร์หักกระเป๋าแล้วแต่ปิดไม่จบ ปิดให้เองโดยไม่หักซ้ำ
        runWalletOrderReconciler('รอบตรวจประจำ');
        sweepEntitlementJobs();
        // คิวหลังจ่ายลองซ้ำเอง: เปิดสิทธิ์ ห้องส่งมอบ ส่งคีย์ ให้ยศ แจ้งลูกค้า ชิ้นพังไม่ทำชิ้นเสร็จซ้ำ
        await postPayQueue.runDue(async job => {
          const order = store.readWebOrders().find(o => o.ref === job.orderRef);
          if (!order) throw new Error(`ไม่พบออเดอร์ ${job.orderRef}`);
          return runPostPayJob(order, job);
        }, { limit: 30 });
        await sendLowStockAlertIfNeeded(false);
        await sendDailySalesReportIfNeeded(false);
        // ออเดอร์จำลองค้างหมดอายุคืนสต็อก/สิทธิ์คูปอง คูปองจำลองปิดเอง
        try { store.expireStalePendingOrders(); } catch {}
        try { store.expireTestCoupons(); } catch {}
        // Rust เทียบเงาจากยอดจริงต่อเนื่อง อ่านอย่างเดียว ปิดเป็นค่าเริ่มต้น
        // เปิดด้วย MEOVV_RUST_SHADOW=1 + โทเคนในที่เก็บลับเท่านั้น
        if (rustShadow.status().configured && Date.now() - (globalThis.__meovvRustShadowAt || 0) >= 60 * 60 * 1000) {
          globalThis.__meovvRustShadowAt = Date.now();
          try {
            const rows = store.db.prepare(
              'SELECT discord_user_id, balance_satang FROM wallet_accounts LIMIT 5000'
            ).all();
            const balances = {};
            for (const r of rows) balances[r.discord_user_id] = Number(r.balance_satang || 0) / 100;
            await rustShadow.compareBalances(balances, { source: 'wallet-accounts' });
            const nowMs = Date.now();
            const cases = store.readWebOrders().slice(0, 50).map(order => ({
              domain: 'order_expire_gate',
              ref: order.ref,
              input: {
                order_status: order.status,
                paid_satang: Math.round(Number(order.paidAmount || 0) * 100),
                has_slip_ref: Boolean(order.slipRef),
                has_slip_image: Boolean(order.slipImageUrl),
                created_at_ms: Date.parse(order.createdAt || '') || nowMs,
                now_ms: nowMs,
                ttl_ms: order.isTest ? 2 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000
              },
              observed: {
                ok: order.status === 'cancelled',
                status: order.status
              }
            }));
            if (cases.length) await rustShadow.compareCommerce(cases);
          } catch {}
        }
      } catch {}
    }, 60_000);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
