import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fork } from 'child_process';
import { formatWeeklyChampionEmbed, toDiscordTimestamp } from './discordPolish.js';
import { BOT_INVITE_PERMISSIONS, BOT_INVITE_PERMISSION_NAMES, dangerousPermissionNames } from './roleGuard.js';
import { callDeepSeek } from './ai.js';
import { createMeovvAiService } from './meovvAi.js';
import { deriveBotStatus, botNotReadyMessage } from './botStatus.js';
import { botReconnectDelayMs, cleanBotToken, sanitizeBotErrorText, botStderrCause } from './botLogin.js';
import botInstancePkg from './botInstance.cjs';
import botLeasePkg from './botLease.cjs';
import { APP_VERSION } from './version.js';
import { slipDecisionBlockReason } from './adminSafety.js';
import { isSimulatedOrder } from './simulatedOrder.js';
import orderRefPkg from './orderRef.cjs';

const { paymentDeadlineTextTh } = orderRefPkg;

// บรรทัดสิทธิ์ใน DM หลังจ่าย: ลูกค้าซื้อบนเว็บต้องเห็นใน Discord ทันทีว่า
// เปิดให้เซิร์ฟไหน โทเคนเหลือเท่าไหร่ งานจัดเซิร์ฟ/การ์ดอยู่ขั้นไหน
// ไม่ใช่แค่ "ส่งของแล้ว" แล้วต้องกลับไปเดาบนเว็บเอง
export function entitlementDmLines(order, quota = null) {
  if (!order || !['paid', 'delivered'].includes(String(order.status || ''))) return [];
  const productIds = [
    order.productId,
    ...(Array.isArray(order.items) ? order.items.map(i => i?.productId) : [])
  ].map(id => String(id || ''));
  const hasAi = productIds.some(id =>
    ['ai_starter_50k', 'ai_pro_250k', 'ai_ultra_1m', 'plan_pro_30d', 'plan_studio_30d'].includes(id));
  const hasService = productIds.some(id =>
    ['ai_ultra_1m', 'studio_card_set', 'server_pro_bundle'].includes(id));
  if (!hasAi && !hasService) return [];
  const guildId = String(order.guildId || '').trim()
    || (String(order.note || '').match(/เซิร์ฟเวอร์ที่จะเปิดสิทธิ์:\s*(\d{15,22})/)?.[1] || '');
  const lines = [];
  if (String(order.autoDeliverError || '').startsWith('เปิดสิทธิ์ไม่ครบ')) {
    lines.push(`⏳ ${order.autoDeliverError} ทีมงานกำลังตามให้ ไม่ต้องจ่ายซ้ำ`);
  } else if (hasAi && guildId) {
    lines.push(`🤖 เปิดสิทธิ์ให้เซิร์ฟเวอร์ \`${guildId}\` แล้ว พิมพ์ \`/ai quota\` ในเซิร์ฟนั้นเช็กได้เลย`);
  } else if (hasAi) {
    lines.push('⏳ ยังไม่รู้ว่าจะเปิดสิทธิ์ให้เซิร์ฟไหน เปิดหน้าประวัติออเดอร์บนเว็บแล้วเลือกเซิร์ฟได้เลย ไม่ต้องจ่ายซ้ำ');
  }
  if (quota && Number(quota.monthlyTokenLimit) > 0) {
    lines.push(`โทเคนคงเหลือ ${Number(quota.remainingTokens || 0).toLocaleString('th-TH')} / ${Number(quota.monthlyTokenLimit).toLocaleString('th-TH')} (${quota.planName || 'แพ็ก AI'})`);
  }
  if (hasService) {
    const serviceLabel = order.serviceStatus === 'completed'
      ? 'งานจัดเซิร์ฟ/การ์ดประกาศเสร็จแล้ว'
      : order.serviceStatus === 'in_progress'
        ? 'งานจัดเซิร์ฟ/การ์ดประกาศกำลังทำอยู่'
        : 'งานจัดเซิร์ฟ/การ์ดประกาศเข้าคิวแล้ว เริ่มจัดเซิร์ฟที่หน้า /builder และทำการ์ดที่ /studio บนเว็บได้เลย';
    lines.push(`🛠️ ${serviceLabel}`);
  }
  return lines;
}

const {
  createBotProcessIdentity, readAppVersion, shortHostLabel,
  isLocalDevBot, canonicalStatusUrl
} = botInstancePkg;
const {
  claimBotLease, readBotLease, releaseBotLease, LEASE_RENEW_MS,
  parseCanonicalStatus, decideCanonicalYield,
  CANONICAL_CHECK_MS, CANONICAL_YIELD_SIGHTINGS, CANONICAL_YIELD_WINDOW_MS,
  CANONICAL_SELF_RESUME_SIGHTINGS,
  CANONICAL_ABSENT_RESUME_MS, CANONICAL_ABSENT_RESUME_CHECKS
} = botLeasePkg;

// สิทธิ์เชิญบอทขั้นต่ำ (แทน Administrator=8) — ตัวสร้างลิงก์เชิญต้องใช้ค่านี้
export { BOT_INVITE_PERMISSIONS, BOT_INVITE_PERMISSION_NAMES };

const DISCORD_API_BASE = 'https://discord.com/api/v10';

// โฟลเดอร์ข้อมูลที่จะส่งให้บอท กติกาเดียวกับเว็บและฝั่งบอทเป๊ะ ๆ
// ถอดเครื่องหมายคำพูดที่ติดมาตอนวางค่า (ซ้อนกันหรือปิดไม่ครบก็ถอด)
// ค่าสัมพัทธ์ยึดรากโปรเจกต์ ไม่ได้ตั้งค่าใช้ bot/XM_DATA เดิม
export function resolveBotDataDir(configured, botDir) {
  let raw = String(configured ?? '').trim();
  for (let i = 0; i < 4; i += 1) {
    const unquoted = raw.replace(/^(['"`])(.*)\1$/, '$2').trim();
    if (unquoted === raw) break;
    raw = unquoted;
  }
  raw = raw.replace(/^['"`]+/, '').replace(/['"`]+$/, '').trim();
  if (!raw) return path.join(botDir, 'XM_DATA');
  if (path.isAbsolute(raw)) return path.resolve(raw);
  return path.resolve(path.dirname(botDir), raw);
}

// ปลายทางข้อความออเดอร์บนเว็บ: ห้องแจ้งเตือน ห้องหน้าร้าน และห้องของ
// เซิร์ฟเจ้าของออเดอร์ ตัดปลายทางซ้ำออกก่อนส่ง ทุกเป้าติดชนิดห้องไว้
// ห้องที่ตั้งไว้หายหรือใช้ไม่ได้ บอทหาห้องชนิดเดียวกันในเซิร์ฟที่
// ตัดสินจากหลักฐานจริงแทน ออเดอร์ร้านหลักไม่มีเซิร์ฟติดมา ส่งเป้าให้
// บอทตัดสินเซิร์ฟจากห้องที่ตั้งไว้ เซิร์ฟเจ้าของร้าน หรือแผงขายยศพร้อม
// ห้องแจ้งเตือนของระบบ ไม่เดาเซิร์ฟจนรายละเอียดออเดอร์หลุดไปผิดที่
export function planWebOrderNotifyTargets({ adminChannelId = '', customerChannelId = '', guildId = '', guildLogChannelId = '' } = {}) {
  const clean = v => (/^\d{15,22}$/.test(String(v || '').trim()) ? String(v).trim() : '');
  const admin = clean(adminChannelId);
  const customer = clean(customerChannelId);
  const guild = clean(guildId);
  const guildLog = clean(guildLogChannelId);
  const targets = [];
  const seen = new Set();
  const add = target => {
    const key = target.channelId ? `ch:${target.channelId}` : `target:${target.target}:${target.guildId}`;
    if (seen.has(key)) return;
    seen.add(key);
    targets.push(target);
  };
  if (admin) add({ channelId: admin, guildId: guild, target: 'alert' });
  if (customer) add({ channelId: customer, guildId: guild, target: 'shop' });
  if (guild) {
    if (guildLog) add({ channelId: guildLog, guildId: guild, target: 'alert' });
    else add({ channelId: '', guildId: guild, target: 'alert' });
    add({ channelId: '', guildId: guild, target: 'shop' });
  } else {
    if (!admin) add({ channelId: '', guildId: '', target: 'alert' });
    if (!customer) add({ channelId: '', guildId: '', target: 'shop' });
  }
  return targets;
}

export function createBotManager(botDir, storeManager, options = {}) {
  // ตัวตนประจำโฮสต์โปรเซสนี้ สร้างครั้งเดียว ใช้เลขเดิมตลอดอายุโปรเซส
  // รอบเชื่อมใหม่และรอบลองรับสิทธิ์ตอบปุ่มไม่สุ่มเลขใหม่ หน้า status
  // จะได้ไม่เปลี่ยนรหัสเครื่องทุกครั้งที่โหลดทั้งที่บอทตัวเดิมยังตอบอยู่
  const processIdentity = createBotProcessIdentity(
    Number(options.processStartedAtMs) || Date.now());
  const runtime = {
    child: null,
    running: false,
    pid: null,
    botTag: null,
    botId: null,
    membersIntent: null,
    startedAt: null,
    lastExitCode: null,
    manualStop: false,
    reconnectAttempts: 0,
    reconnectTimer: null,
    reconnectAt: null,
    lastHeartbeatAt: null,
    readyAt: null,
    lastError: '',
    fatalError: false,
    watchdogTimer: null,
    lastWebOrigin: '',
    // ตัวตนบอทตัวที่รันอยู่ โชว์บนเว็บเทียบกับรุ่นเว็บได้เลย
    instanceId: String(options.instanceId || processIdentity.instanceId)
      .replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || processIdentity.instanceId,
    processStartedAtMs: processIdentity.startedAtMs,
    botVersion: options.version ? String(options.version).slice(0, 16) : null,
    // เจ้าของสิทธิ์ตอบปุ่มในฐานกลาง ตัวนี้เป็นเจ้าของไหม ใครถืออยู่
    // หน้า status โชว์ชุดนี้เทียบกับแผงหลักได้ตรง ๆ
    lease: null,
    // ผลเช็กบอทบนโดเมนหลักข้ามเครื่อง ถอยแล้วเก็บไว้ว่าให้ตัวไหน
    // รอบเริ่มอัตโนมัติจะได้ไม่ฟื้นขึ้นมาแย่งตอบซ้ำเอง
    canonicalYield: null,
    canonicalLastCheckAt: null,
    canonicalLastReason: '',
    dataDirLabel: '',
    guilds: [],
    logs: []
  };

  const pendingRpc = new Map();
  const deployJobs = new Map();
  let aiQuotaManager = null;
  let orderFinalizer = null;
  let meovvAiService = null;
  let antiRaidService = null;
  let aiSupportService = null;

  function setAiQuotaManager(mgr) {
    aiQuotaManager = mgr || null;
  }

  // จุดเสียบแกน meovv AI ร่วมเว็บ↔บอท: server.js inject service ตัวเดียวกับ
  // ที่เว็บใช้ (identity Discord / โควตา / persona / ความจำ ชุดเดียวกัน) ได้ที่
  // bot.setMeovvAiService(service) — ไม่ inject จะใช้แกนเริ่มต้น lib/meovvAi.js
  // + lib/ai.js (aiRouter) + aiQuotaManager ตัวเดียวกับ /api/ai/chat บนเว็บ
  function setMeovvAiService(service) {
    meovvAiService = service || null;
  }
  function setAntiRaidService(service) { antiRaidService = service || null; }
  function setAiSupportService(service) { aiSupportService = service || null; }

  function getMeovvAiService() {
    if (!meovvAiService) {
      meovvAiService = createMeovvAiService({
        callAi: callDeepSeek,
        // proxy อ่าน aiQuotaManager ล่าสุดเสมอ (server inject หลังสร้าง manager)
        quotaManager: {
          getQuota: guildId => (aiQuotaManager ? aiQuotaManager.getQuota(guildId) : null),
          checkQuota: guildId => (aiQuotaManager
            ? aiQuotaManager.checkQuota(guildId)
            : { allowed: true, quota: null }),
          consumeTokens: (guildId, tokens) => (aiQuotaManager
            ? aiQuotaManager.consumeTokens(guildId, tokens)
            : null)
        }
      });
    }
    return meovvAiService;
  }

  // host RPC ของ /ai: บอทส่ง identity Discord มา โฮสต์ตัดสินโควตา/persona/
  // ความจำและเรียกโมเดลเอง บอทไม่ถือ API key และไม่เห็น system prompt
  async function handleMeovvAiRpc(msg) {
    const service = getMeovvAiService();
    const input = {
      discordUserId: String(msg.discordUserId || '').slice(0, 22),
      guildId: String(msg.guildId || '').slice(0, 22),
      channelId: String(msg.channelId || '').slice(0, 22),
      prompt: String(msg.prompt || '').slice(0, 2000),
      persona: String(msg.persona || '').slice(0, 24),
      model: String(msg.model || '').slice(0, 24)
    };
    if (msg.type === 'meovv_ai_chat') return service.chat(input);
    if (msg.type === 'meovv_ai_image') return service.image(input);
    return service.quota(input);
  }

  // hook ร่วมเปิดโควตา AI/สิทธิ์แพ็ก (lib/orderFinalize.js) — แอดมินอนุมัติ
  // สลิปผ่าน Discord ต้องเปิดสิทธิ์เหมือนจ่ายผ่านเว็บ/แชท ไม่ข้ามขั้นตอน
  function setOrderFinalizer(finalizer) {
    orderFinalizer = finalizer || null;
  }

  function pushLog(level, line) {
    runtime.logs.push({
      ts: new Date().toISOString(),
      level,
      msg: String(line).slice(0, 500)
    });
    if (runtime.logs.length > 80) runtime.logs.shift();
  }

  function hasBotToken() {
    if (cleanBotToken(process.env.DISCORD_BOT_TOKEN)) return true;
    const cfg = storeManager.readBotConfigRaw();
    return Boolean(cleanBotToken(cfg.TokenBot));
  }

  function getXmApiKey() {
    const envKey = (process.env.XM_API_KEY || '').trim();
    if (envKey) return envKey;
    const cfg = storeManager.readBotConfigRaw();
    const cfgKey = String(cfg.ApiKey || '').trim();
    return cfgKey && !cfgKey.includes('ใส่คีย์') ? cfgKey : '';
  }

  function clearReconnectTimer() {
    if (runtime.reconnectTimer) {
      clearTimeout(runtime.reconnectTimer);
      runtime.reconnectTimer = null;
    }
    runtime.reconnectAt = null;
  }

  // สถานะชุดเดียวให้ทุกจุดใช้ (เว็บ สถานะสาธารณะ หลังบ้าน) ไม่ตัดสินกันเอง
  function getBotStatus() {
    return deriveBotStatus(runtime, { hasToken: hasBotToken() });
  }

  function clearWatchdog() {
    if (runtime.watchdogTimer) {
      clearInterval(runtime.watchdogTimer);
      runtime.watchdogTimer = null;
    }
  }

  // ตัวเฝ้า: ล็อกอินค้างเกิน 60 วิ หรือออนไลน์แล้วเงียบเกิน 90 วิ
  // ถือว่าค้าง ปิดตัวเดิมทิ้งให้รอบเชื่อมใหม่อัตโนมัติเริ่มแทน ไม่ค้างเงียบตลอดไป
  function startWatchdog(child) {
    clearWatchdog();
    runtime.watchdogTimer = setInterval(() => {
      if (runtime.child !== child || !runtime.running) return;
      const status = getBotStatus();
      const stuckStarting = status.state === 'starting' && status.canRetry;
      if (status.state !== 'stale' && !stuckStarting) return;
      runtime.lastError = status.state === 'stale'
        ? 'บอทเงียบไม่ส่งสัญญาณชีพ จะปิดตัวที่ค้างแล้วเชื่อมใหม่ให้เอง'
        : 'บอทเชื่อมต่อค้างนานผิดปกติ จะปิดตัวเดิมแล้วเชื่อมใหม่ให้เอง';
      pushLog('warn', runtime.lastError);
      try { child.kill('SIGTERM'); } catch {}
      setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 3000).unref?.();
    }, 15000);
    runtime.watchdogTimer.unref?.();
  }

  // สิทธิ์ตอบปุ่มในฐานกลาง (lib/botLease.cjs) ตัดสินข้ามโปรเซสและ
  // ข้ามเครื่องที่เปิดฐานชุดเดียวกัน รุ่นใหม่แย่งสิทธิ์ตัวเก่าได้ทันที
  // ตัวซ้ำรุ่นเดียวกันหรือรุ่นเก่ากว่าต้องถอย ไฟล์ล็อกข้างโค้ดด้านล่าง
  // เหลือไว้กันตัวเก่ารุ่นก่อนมีระบบนี้บนเครื่องเดียวกันเท่านั้น
  let leaseTimer = null;
  function ownAppVersion() {
    if (options.version) return String(options.version).slice(0, 16);
    return readAppVersion(path.dirname(botDir));
  }
  function leaseDb() {
    const db = storeManager?.db;
    return db && typeof db.prepare === 'function' ? db : null;
  }
  function claimLease() {
    const db = leaseDb();
    if (!db) {
      runtime.lease = null;
      return { owner: true, reason: 'no-database', holder: null };
    }
    try {
      const out = claimBotLease(db, {
        instanceId: runtime.instanceId,
        version: ownAppVersion(),
        hostLabel: shortHostLabel(),
        pid: runtime.pid || process.pid,
        processStartedAtMs: runtime.processStartedAtMs
      });
      runtime.lease = {
        owner: out.owner,
        reason: out.reason,
        holderInstanceId: out.holder?.instanceId || '',
        holderVersion: out.holder?.version || '',
        epoch: out.holder?.epoch || 0,
        heartbeatAt: out.holder?.heartbeatAtMs
          ? new Date(out.holder.heartbeatAtMs).toISOString() : null,
        leaseUntil: out.holder?.leaseUntilMs
          ? new Date(out.holder.leaseUntilMs).toISOString() : null
      };
      return out;
    } catch (err) {
      // อ่านฐานไม่ได้พิสูจน์ไม่ได้ว่าเป็นตัวเดียว ปิดประตูไว้ก่อน
      runtime.lease = { owner: false, reason: 'lease-error', holderInstanceId: '', holderVersion: '' };
      return { owner: false, reason: 'lease-error', holder: null, error: err };
    }
  }
  // ตัวตนบอทตัวที่ตอบจริง อ่านแถวสิทธิ์สดจากฐานกลางทุกครั้งที่ถาม
  // ไม่ใช้ภาพจำตอนขอสิทธิ์ครั้งก่อน หน้า status กับแผงหลักใน Discord
  // จึงชี้เครื่องเดียวกันเสมอแม้เจ้าของสิทธิ์เป็นบอทอีกเครื่องหนึ่ง
  // อ่านอย่างเดียว ไม่ขอสิทธิ์แทนกันตอนเปิดหน้าเว็บ
  function getRuntimeIdentity() {
    const ownInstanceId = runtime.instanceId || '';
    const readVersion = ownAppVersion();
    const ownVersion = runtime.botVersion
      || (readVersion && readVersion !== 'ไม่ทราบ' ? readVersion : '');
    const db = leaseDb();
    let holder = null;
    if (db) {
      try { holder = readBotLease(db); } catch { holder = null; }
    }
    const leaseFresh = Boolean(holder && holder.leaseUntilMs > Date.now());
    if (holder) {
      runtime.lease = {
        owner: holder.instanceId === ownInstanceId,
        reason: runtime.lease?.reason || (leaseFresh ? 'held' : 'expired'),
        holderInstanceId: holder.instanceId,
        holderVersion: holder.version || '',
        epoch: holder.epoch || 0,
        heartbeatAt: holder.heartbeatAtMs
          ? new Date(holder.heartbeatAtMs).toISOString() : null,
        leaseUntil: holder.leaseUntilMs
          ? new Date(holder.leaseUntilMs).toISOString() : null
      };
    }
    // เจ้าของสิทธิ์ที่ยังส่งสัญญาณอยู่คือตัวที่ตอบปุ่ม แผงหลักโชว์เลข
    // ของตัวนั้น หน้า status ต้องโชว์เลขเดียวกัน ไม่ใช่เลขเครื่องเว็บนี้
    const answering = leaseFresh ? holder : null;
    return {
      ownInstanceId,
      ownVersion,
      processStartedAtMs: runtime.processStartedAtMs,
      ownStartedAtMs: runtime.processStartedAtMs,
      answeringInstanceId: answering?.instanceId || ownInstanceId,
      answeringVersion: (answering?.version && answering.version !== 'ไม่ทราบ'
        ? answering.version : '') || ownVersion,
      // เวลาเริ่มโปรเซสของตัวที่ตอบจริง เครื่องอื่นใช้เทียบว่าใครใหม่กว่า
      // ตัวถือสิทธิ์เป็นอีกโปรเซสใช้เวลาเริ่มของตัวนั้น ไม่ใช่เครื่องเว็บนี้
      answeringStartedAtMs: answering?.startedAtMs || runtime.processStartedAtMs,
      answeringOnline: leaseFresh || Boolean(runtime.running && runtime.child),
      leaseOwner: holder ? holder.instanceId === ownInstanceId : null,
      leaseHolderInstanceId: holder?.instanceId || '',
      leaseHolderVersion: holder?.version || '',
      leaseEpoch: holder?.epoch || 0,
      leaseFresh,
      leaseHeartbeatAtMs: holder?.heartbeatAtMs || 0,
      canonicalYielded: Boolean(runtime.canonicalYield),
      canonicalYieldInstanceId: runtime.canonicalYield?.instanceId || '',
      // ไม่มีฐานกลางให้ตัดสิน แยกเครื่องคนละฐานกันระบบฝั่งนี้กันบอท
      // ซ้ำให้ไม่ได้ ต้องบอกตรง ๆ ไม่แกล้งทำเป็นมีเจ้าของตัวเดียว
      leaseKnown: Boolean(db)
    };
  }
  function clearLeaseTimer() {
    if (leaseTimer) { clearInterval(leaseTimer); leaseTimer = null; }
  }
  function startLeaseRenewal() {
    clearLeaseTimer();
    if (!leaseDb()) return;
    leaseTimer = setInterval(() => {
      if (!runtime.running) return;
      const out = claimLease();
      if (!out.owner) {
        handleLeaseLost(out);
      }
    }, LEASE_RENEW_MS);
    leaseTimer.unref?.();
  }
  // เสียสิทธิ์ให้ตัวอื่นแล้ว หยุดตอบทันที ปิดบอทลูก แล้วรอรับช่วงต่อ
  // เมื่อเจ้าของตัวนั้นเงียบเกินอายุ ไม่แย่งตอบซ้ำระหว่างรอ
  function handleLeaseLost(out) {
    clearLeaseTimer();
    const holder = out?.holder;
    runtime.lastError = `มีบอทอีกตัวถือสิทธิ์ตอบปุ่มอยู่ (รุ่น ${holder?.version || 'ไม่ทราบ'} เครื่อง ${holder?.instanceId || 'ไม่ทราบ'}) ตัวนี้ถอยให้ก่อน จะลองรับช่วงต่อเองเมื่อตัวนั้นเงียบไป`;
    pushLog('warn', runtime.lastError);
    void stop({ byUser: false }).then(() => {
      if (runtime.manualStop) return;
      clearReconnectTimer();
      runtime.reconnectAt = new Date(Date.now() + 30000).toISOString();
      runtime.reconnectTimer = setTimeout(() => {
        runtime.reconnectTimer = null;
        runtime.reconnectAt = null;
        start(runtime.lastWebOrigin);
      }, 30000);
      runtime.reconnectTimer.unref?.();
    });
  }
  function scheduleLeaseRetry() {
    clearReconnectTimer();
    runtime.reconnectAt = new Date(Date.now() + 20000).toISOString();
    runtime.reconnectTimer = setTimeout(() => {
      runtime.reconnectTimer = null;
      runtime.reconnectAt = null;
      if (!runtime.manualStop) start(runtime.lastWebOrigin);
    }, 20000);
    runtime.reconnectTimer.unref?.();
  }

  // ---- บอทตัวเดียวข้ามเครื่อง: เช็กหน้า status ของโดเมนหลักเป็นระยะ ----
  // ฐานไฟล์คนละเครื่องตัดสินกันไม่ได้ ตัวเก่าเห็นตัวใหม่กว่าหรือเริ่ม
  // ทีหลังกำลังตอบอยู่บนโดเมนหลักแล้วถอยและปิดบอทตัวเอง ตัวใหม่ไม่ถอย
  // ถอยแล้วรอบเริ่มอัตโนมัติห้ามฟื้นเอง จะกลับมารับช่วงเฉพาะเมื่อโดเมน
  // หลักชี้มาที่เครื่องนี้ติดกันหลายรอบ หรือโดเมนหลักเงียบหายไปนานพอ
  // เครื่องพัฒนาไม่เริ่มแย่งตอบตัวจริง อ่านโดเมนหลักไม่ได้ก็รอไว้ก่อน
  let canonicalTimer = null;
  let canonicalCheckerForced = false;
  let canonicalChecking = false;
  let canonicalYieldSightings = { instanceId: '', count: 0, firstAtMs: 0 };
  let canonicalSelfSightings = 0;
  let canonicalAbsentSinceMs = 0;
  let canonicalAbsentChecks = 0;
  const canonicalCheckMs = Math.max(1000,
    Number(options.canonicalCheckMs) || CANONICAL_CHECK_MS);
  const canonicalYieldSightingsNeeded = Math.max(1,
    Number(options.canonicalYieldSightings) || CANONICAL_YIELD_SIGHTINGS);
  const canonicalAbsentResumeMs = Math.max(0,
    Number(options.canonicalAbsentResumeMs ?? CANONICAL_ABSENT_RESUME_MS) || 0);

  function canonicalLocalDev() {
    if (options.localDev !== undefined) return options.localDev === true;
    return isLocalDevBot(process.env);
  }
  function canonicalEnabled() {
    if (canonicalCheckerForced) return true;
    if (options.canonicalCheck !== undefined) return options.canonicalCheck === true;
    return process.env.NODE_ENV === 'production'
      || process.env.MEOVV_CANONICAL_CHECK === '1';
  }
  async function fetchCanonicalStatusPayload() {
    if (typeof options.fetchCanonicalStatus === 'function') {
      return options.fetchCanonicalStatus();
    }
    const url = new URL(canonicalStatusUrl(process.env));
    // กันแคชค้างตัวเก่าไว้ตัดสินผิด ตัวเช็กต้องเห็นสถานะรอบปัจจุบัน
    url.searchParams.set('botCheck', runtime.instanceId || 'bot');
    url.searchParams.set('t', String(Date.now()));
    const res = await fetch(url.href, {
      headers: { accept: 'application/json', 'cache-control': 'no-cache' },
      redirect: 'manual',
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const text = await res.text();
    if (text.length > 200000) throw new Error('status ใหญ่ผิดปกติ');
    return JSON.parse(text);
  }
  function clearCanonicalChecker() {
    if (canonicalTimer) { clearInterval(canonicalTimer); canonicalTimer = null; }
  }
  function startCanonicalChecker(force = false) {
    if (force) canonicalCheckerForced = true;
    if (canonicalTimer) return true;
    if (!force && !canonicalEnabled()) return false;
    canonicalTimer = setInterval(() => { void checkCanonicalOnce(); }, canonicalCheckMs);
    canonicalTimer.unref?.();
    return true;
  }
  function canonicalYieldMessage(canonical, reason) {
    if (reason === 'local-dev' || reason === 'local-dev-unverified') {
      return 'เครื่องนี้เป็นเครื่องพัฒนา บอทตัวจริงบนโดเมนหลักตอบอยู่แล้ว ตัวนี้เลยไม่เริ่มแย่งตอบ ถ้าตั้งใจเปิดบอทในเครื่องเอง ให้ตั้ง MEOVV_BOT_ALLOW_LOCAL=1 ก่อนเริ่ม';
    }
    return `มีบอทตัวใหม่กว่าตอบอยู่บนโดเมนหลัก (รุ่น ${canonical?.version || 'ไม่ทราบ'} เครื่อง ${canonical?.instanceId || 'ไม่ทราบ'}) ตัวนี้ถอยและปิดบอทตัวเองแล้ว ไม่แย่งตอบซ้ำ จะกลับมารับช่วงเองเมื่อโดเมนหลักชี้มาที่เครื่องนี้หรือเงียบหายไปนานพอ`;
  }
  async function applyCanonicalYield(canonical, reason) {
    runtime.canonicalYield = {
      instanceId: canonical?.instanceId || '',
      version: canonical?.version || '',
      startedAtMs: canonical?.startedAtMs || 0,
      reason,
      atMs: Date.now()
    };
    canonicalSelfSightings = 0;
    canonicalAbsentSinceMs = 0;
    canonicalAbsentChecks = 0;
    clearReconnectTimer();
    runtime.lastError = canonicalYieldMessage(canonical, reason);
    pushLog('warn', runtime.lastError);
    if (runtime.running || runtime.child) {
      await stop({ byUser: false });
      // ปิดบอทลูกแล้วตัวจับเวลาเชื่อมใหม่อาจตั้งค้างไว้ ล้างทิ้ง
      // ตัวที่ถอยแล้วห้ามฟื้นเองจากรอบเชื่อมใหม่ธรรมดา
      clearReconnectTimer();
    }
  }
  function resumeFromCanonicalYield(reason) {
    runtime.canonicalYield = null;
    canonicalYieldSightings = { instanceId: '', count: 0, firstAtMs: 0 };
    canonicalSelfSightings = 0;
    canonicalAbsentSinceMs = 0;
    canonicalAbsentChecks = 0;
    runtime.lastError = '';
    pushLog('info', reason === 'canonical-self'
      ? 'โดเมนหลักชี้มาที่เครื่องนี้แล้ว เริ่มบอทรับช่วงตอบปุ่มต่อ'
      : 'โดเมนหลักเงียบหายไปนานพอแล้ว เริ่มบอทตัวนี้รับช่วงตอบปุ่มแทน');
    return start(runtime.lastWebOrigin);
  }
  async function checkCanonicalOnce() {
    if (canonicalChecking) return { action: 'keep', reason: 'checking' };
    canonicalChecking = true;
    try {
      const nowMs = Date.now();
      let parsed;
      try {
        parsed = parseCanonicalStatus(await fetchCanonicalStatusPayload(), nowMs);
      } catch {
        parsed = { ok: false, reason: 'unreadable', canonical: null };
      }
      runtime.canonicalLastCheckAt = new Date(nowMs).toISOString();
      const decision = decideCanonicalYield({
        me: {
          instanceId: runtime.instanceId,
          version: ownAppVersion(),
          processStartedAtMs: runtime.processStartedAtMs,
          localDev: canonicalLocalDev(),
          allowLocal: process.env.MEOVV_BOT_ALLOW_LOCAL === '1'
        },
        canonical: parsed.canonical,
        nowMs
      });
      runtime.canonicalLastReason = decision.reason;
      // คนสั่งปิดเองระหว่างรอผลเช็ก ผลรอบนี้ห้ามตั้งสถานะถอยค้างไว้
      // ไม่งั้นกดเริ่มครั้งต่อไปจะโดนกันทั้งที่คนเป็นคนสั่งปิดเอง
      if (runtime.manualStop) return decision;

      if (runtime.canonicalYield) {
        if (decision.reason === 'canonical-self') {
          canonicalAbsentSinceMs = 0;
          canonicalAbsentChecks = 0;
          canonicalSelfSightings += 1;
          if (canonicalSelfSightings >= CANONICAL_SELF_RESUME_SIGHTINGS
            && !runtime.manualStop) {
            resumeFromCanonicalYield('canonical-self');
          }
          return decision;
        }
        canonicalSelfSightings = 0;
        // เว็บโดเมนหลักยังตอบแต่บอทตัวนั้นไม่สด อาจปิดเองหรือกำลังเริ่ม
        // ไม่นับเป็นโดเมนหลักหาย ตัวที่ถอยแล้วห้ามแย่งกลับเอง
        const absent = !parsed.ok && parsed.reason !== 'not-live';
        if (!absent) {
          canonicalAbsentSinceMs = 0;
          canonicalAbsentChecks = 0;
          return decision;
        }
        if (!canonicalAbsentSinceMs) canonicalAbsentSinceMs = nowMs;
        canonicalAbsentChecks += 1;
        const localDevYield = runtime.canonicalYield.reason === 'local-dev'
          || runtime.canonicalYield.reason === 'local-dev-unverified';
        if (!localDevYield && !runtime.manualStop
          && canonicalAbsentChecks >= CANONICAL_ABSENT_RESUME_CHECKS
          && nowMs - canonicalAbsentSinceMs >= canonicalAbsentResumeMs) {
          resumeFromCanonicalYield('canonical-absent');
        }
        return decision;
      }

      if (decision.action === 'yield' || decision.action === 'hold') {
        const sightingId = decision.canonical?.instanceId || decision.reason;
        if (canonicalYieldSightings.instanceId !== sightingId
          || nowMs - canonicalYieldSightings.firstAtMs > CANONICAL_YIELD_WINDOW_MS) {
          canonicalYieldSightings = { instanceId: sightingId, count: 0, firstAtMs: nowMs };
        }
        canonicalYieldSightings.count += 1;
        // ยังไม่เริ่มบอทอยู่แล้วถอยทันทีได้เลย ไม่มีอะไรให้ปิด
        // กำลังตอบอยู่ต้องเห็นตัวใหม่ซ้ำครบก่อน กันผลรอบเดียวจากแคช
        // หรือเส้นทางสลับไปมาฆ่าตัวที่ตอบจริง
        if (!runtime.running
          || canonicalYieldSightings.count >= canonicalYieldSightingsNeeded) {
          await applyCanonicalYield(decision.canonical, decision.reason);
        }
        return decision;
      }
      return decision;
    } finally {
      canonicalChecking = false;
    }
  }

  // กันบอทสองตัวใช้กุญแจเดียวกันบนเครื่องเดียวกัน: ตัวที่สองจะได้รับ
  // เหตุการณ์ชุดเดียวกันแล้วตอบซ้ำ (การ์ดซ้ำ ออเดอร์ซ้ำ) และแย่งกัน
  // ล็อกอินจน Discord จำกัดการเชื่อม ตัวแรกถือไฟล์ล็อกและต่ออายุเรื่อย ๆ
  const instanceLockPath = path.join(botDir, '.bot-instance.lock.json');
  let instanceLockTimer = null;
  function writeInstanceLock() {
    fs.writeFileSync(instanceLockPath, JSON.stringify({
      pid: process.pid,
      childPid: runtime.pid || null,
      instanceId: runtime.instanceId || '',
      version: ownAppVersion(),
      at: Date.now()
    }));
  }
  function claimInstanceLock(forceTakeover = false) {
    try {
      const raw = fs.readFileSync(instanceLockPath, 'utf8');
      const lock = JSON.parse(raw);
      if (lock.pid && lock.pid !== process.pid) {
        let parentAlive = false;
        try { process.kill(lock.pid, 0); parentAlive = true; } catch {}
        // เจ้าของเดิมยังมีชีวิตอยู่และฐานกลางไม่ได้ตัดสินให้เราแย่ง
        // ห้ามแย่ง ตัวที่ถูกแช่แข็งแล้วตื่นกลับมาจะได้ไม่กลายเป็นบอทซอมบี้
        // รุ่นใหม่ที่ฐานกลางให้สิทธิ์แล้วแย่งได้ โฮสต์เก่าเห็นไฟล์ล็อก
        // เปลี่ยนเจ้าของจะปิดบอทลูกของตัวเองตาม
        if (parentAlive && !forceTakeover) return false;
        if (parentAlive && forceTakeover) {
          pushLog('warn', `รุ่นใหม่รับสิทธิ์ตอบปุ่มแทนตัวเก่า (รุ่น ${lock.version || 'ไม่ทราบ'} เครื่อง ${lock.instanceId || 'ไม่ทราบ'}) ปิดบอทลูกตัวเก่าก่อนเริ่มตัวใหม่`);
        }
      }
      // บอทลูกตัวก่อนยังค้างออนไลน์ ไม่ว่าโฮสต์เดิมตายหรือเป็นรอบก่อน
      // ของโฮสต์นี้เอง คือตัวเก่าแย่งตอบปุ่มกับตัวใหม่ ปิดตัวค้างก่อน
      // เริ่มตัวใหม่เสมอ รหัสเครื่องคงเดิมตลอดอายุโฮสต์ ตัวค้างจึงแยก
      // จากตัวใหม่ด้วยเลขโปรเซสลูกในไฟล์ล็อก ไม่ใช่รหัสเครื่อง
      const orphanPid = Number(lock.childPid) || 0;
      if (orphanPid && orphanPid !== process.pid
        && orphanPid !== runtime.pid) {
        let orphanAlive = false;
        try { process.kill(orphanPid, 0); orphanAlive = true; } catch {}
        if (orphanAlive) {
          pushLog('warn', `เจอบอทตัวเก่าค้างอยู่ (รุ่น ${lock.version || 'ไม่ทราบ'} เครื่อง ${lock.instanceId || 'ไม่ทราบ'}) ปิดตัวเก่าก่อนเริ่มตัวใหม่`);
          try { process.kill(orphanPid, 'SIGTERM'); } catch {}
          setTimeout(() => {
            try { process.kill(orphanPid, 'SIGKILL'); } catch {}
          }, 3000).unref?.();
        }
      }
    } catch {}
    try {
      writeInstanceLock();
    } catch {
      // เขียนล็อกไม่ได้แปลว่าพิสูจน์ไม่ได้ว่าเป็นบอทตัวเดียว
      // ปิดประตูไว้ก่อน ไม่เริ่มบอทซ้อนกันเงียบ ๆ
      return false;
    }
    if (instanceLockTimer) clearInterval(instanceLockTimer);
    instanceLockTimer = setInterval(() => {
      try {
        const current = JSON.parse(fs.readFileSync(instanceLockPath, 'utf8'));
        if (current.pid !== process.pid
          || (current.instanceId && runtime.instanceId
            && current.instanceId !== runtime.instanceId)) {
          // ล็อกไม่ใช่ของเราแล้ว อีกตัวเป็นเจ้าของ หยุดตัวเองทันที
          clearInterval(instanceLockTimer);
          instanceLockTimer = null;
          handleLeaseLost({
            holder: {
              instanceId: current.instanceId || '',
              version: current.version || ''
            }
          });
          return;
        }
        writeInstanceLock();
      } catch {}
    }, 30000);
    instanceLockTimer.unref?.();
    return true;
  }
  function releaseInstanceLock() {
    if (instanceLockTimer) { clearInterval(instanceLockTimer); instanceLockTimer = null; }
    try {
      const lock = JSON.parse(fs.readFileSync(instanceLockPath, 'utf8'));
      if (lock.pid === process.pid) fs.unlinkSync(instanceLockPath);
    } catch {}
  }

  function stop({ byUser = true } = {}) {
    if (byUser) {
      runtime.manualStop = true;
      // คนสั่งปิดเอง ตัวเช็กโดเมนหลักต้องไม่ฟื้นบอทขึ้นมาเอง
      // เริ่มใหม่เมื่อไรตัวเช็กค่อยกลับมาทำงานพร้อมกัน
      clearCanonicalChecker();
      runtime.canonicalYield = null;
    }
    clearReconnectTimer();
    clearWatchdog();
    clearLeaseTimer();
    // คืนสิทธิ์ตอบปุ่มเฉพาะแถวของตัวเอง ตัวถัดไปรับช่วงต่อได้ทันที
    // เสียสิทธิ์ไปแล้วแถวเป็นของตัวอื่น คืนไม่ได้และไม่แตะ
    if (leaseDb() && runtime.instanceId) {
      releaseBotLease(leaseDb(), runtime.instanceId);
    }
    return new Promise(resolve => {
      if (!runtime.child || !runtime.running) {
        runtime.running = false;
        runtime.child = null;
        runtime.pid = null;
        runtime.botTag = null;
        releaseInstanceLock();
        return resolve(false);
      }
      const proc = runtime.child;
      const timer = setTimeout(() => {
        try { proc.kill('SIGKILL'); } catch {}
        // ตัวเดิมไม่ยอมตายตามเวลา ตัดออกจากสถานะเลย รอบเริ่มใหม่จะได้ไม่ติด
        // ตัวค้างตัวเดิม (เหตุการณ์ exit ของตัวเก่ามาทีหลังก็ไม่ทับตัวใหม่)
        if (runtime.child === proc) {
          runtime.child = null;
          runtime.running = false;
          runtime.pid = null;
          runtime.botTag = null;
        }
        resolve(true);
      }, 2500);
      proc.once('exit', () => {
        clearTimeout(timer);
        resolve(true);
      });
      try { proc.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(false); }
    });
  }

  function start(webOrigin) {
    if (runtime.running && runtime.child) {
      return { ok: true, alreadyRunning: true, pid: runtime.pid };
    }
    if (!hasBotToken()) {
      pushLog('warn', 'ยังไม่ได้ตั้งค่า DISCORD_BOT_TOKEN ใน Secrets / Environment');
      return { ok: false, error: 'ยังไม่ได้ตั้งค่า DISCORD_BOT_TOKEN ใน Settings → Secrets' };
    }
    if (runtime.canonicalYield) {
      // ถอยให้บอทบนโดเมนหลักไปแล้ว รอบเริ่มอัตโนมัติห้ามฟื้นมาแย่งตอบ
      // ตัวเช็กยังทำงานอยู่ โดเมนหลักชี้มาที่เครื่องนี้หรือเงียบหายไป
      // นานพอถึงกลับมารับช่วงเอง คนตั้งใจให้ตัวนี้รับช่วงกดลองเชื่อมใหม่
      startCanonicalChecker(true);
      runtime.lastError = canonicalYieldMessage(
        runtime.canonicalYield, runtime.canonicalYield.reason);
      return { ok: false, error: runtime.lastError, canonicalYield: runtime.canonicalYield };
    }
    runtime.manualStop = false;
    clearReconnectTimer();
    if (webOrigin) runtime.lastWebOrigin = webOrigin;
    if (startCanonicalChecker()) void checkCanonicalOnce();
    // รหัสเครื่องประจำโฮสต์โปรเซสนี้คงเดิมทุกรอบเริ่ม แผงหลักกับ
    // สถานะเว็บโชว์เลขเดียวกัน ไม่สุ่มใหม่ตอนลองรับสิทธิ์หรือเชื่อมใหม่
    // ขอสิทธิ์ตอบปุ่มจากฐานกลางก่อนเริ่มเสมอ รุ่นใหม่แย่งตัวเก่าได้
    // ตัวซ้ำรุ่นเดียวกันหรือรุ่นเก่ากว่าถอยและรอรับช่วงต่อเอง
    const lease = claimLease();
    if (!lease.owner) {
      const holder = lease.holder;
      runtime.lastError = holder
        ? `มีบอทอีกตัวถือสิทธิ์ตอบปุ่มอยู่ (รุ่น ${holder.version || 'ไม่ทราบ'} เครื่อง ${holder.instanceId || 'ไม่ทราบ'}) ตัวนี้เลยไม่เริ่มซ้ำ จะลองรับช่วงต่อเองเมื่อตัวนั้นเงียบไป ปุ่มใน Discord ให้ตัวนั้นตอบตัวเดียว`
        : 'เช็กสิทธิ์ตอบปุ่มจากฐานข้อมูลไม่ได้ ตัวนี้เลยยังไม่เริ่มซ้ำ จะลองใหม่เองอีกสักครู่';
      pushLog('warn', runtime.lastError);
      scheduleLeaseRetry();
      return { ok: false, error: runtime.lastError, lease: runtime.lease };
    }
    if (lease.tookOver) {
      pushLog('warn', `รับสิทธิ์ตอบปุ่มแทนบอทตัวก่อนแล้ว (รอบสิทธิ์ที่ ${lease.holder?.epoch || '?'}) ตัวเก่าต้องถอยเองเมื่อเห็นสิทธิ์เปลี่ยนมือ`);
    }
    const forceTakeover = lease.reason === 'took-over-newer-version'
      || lease.reason === 'took-over-newer-process'
      || lease.reason === 'claimed-expired';
    if (!claimInstanceLock(forceTakeover)) {
      runtime.lastError = 'มีบอทอีกตัวใช้กุญแจเดียวกันกำลังทำงานอยู่บนเครื่องนี้ ตัวนี้เลยไม่เริ่มซ้ำ จะลองรับช่วงต่อเองเมื่อตัวเดิมปิดหรือเงียบไป ไม่อย่างนั้นปุ่มใน Discord จะตอบซ้ำหรือเชื่อมไม่ติด';
      pushLog('warn', runtime.lastError);
      if (leaseDb()) releaseBotLease(leaseDb(), runtime.instanceId);
      scheduleLeaseRetry();
      return { ok: false, error: runtime.lastError };
    }

    // โฟลเดอร์ข้อมูลแปลงเป็นเส้นทางเต็มยึดรากโปรเจกต์ก่อนส่งให้บอทเสมอ
    // บอททำงานในโฟลเดอร์ bot/ ถ้าส่งค่าสัมพัทธ์ดิบไป แต่ละโมดูลตีความ
    // ตามโฟลเดอร์ทำงานของตัวเองแล้วเปิดฐานคนละไฟล์กับเว็บเงียบ ๆ
    const absoluteDataDir = resolveBotDataDir(process.env.MEOVV_XM_DATA_DIR, botDir);
    const child = fork(path.join(botDir, 'index.js'), [], {
      cwd: botDir,
      silent: true,
      env: {
        ...process.env,
        MEOVV_XM_DATA_DIR: absoluteDataDir,
        MEOVV_BOT_INSTANCE_ID: runtime.instanceId,
        WEB_URL: (process.env.WEB_URL || runtime.lastWebOrigin || '').trim()
      }
    });
    runtime.child = child;
    runtime.running = true;
    runtime.pid = child.pid;
    // โชว์แค่ชื่อโฟลเดอร์ข้อมูล พอรู้ว่าใช้ฐานชุดไหน ไม่โชว์เส้นทางเต็ม
    runtime.dataDirLabel = path.basename(absoluteDataDir);
    try { writeInstanceLock(); } catch {}
    runtime.botTag = null;
    runtime.botId = null;
    runtime.lastHeartbeatAt = null;
    runtime.gatewayState = null;
    runtime.gatewayDisconnectedAt = null;
    runtime.readyAt = null;
    runtime.fatalError = false;
    runtime.lastError = '';
    runtime.startedAt = new Date().toISOString();
    runtime.lastExitCode = null;
    startWatchdog(child);
    // ต่ออายุสิทธิ์ตอบปุ่มเรื่อย ๆ เสียสิทธิ์เมื่อไรถอยเองทันที
    claimLease();
    startLeaseRenewal();
    pushLog('info', `เริ่มการทำงานบอท รุ่น ${ownAppVersion()} เครื่อง ${runtime.instanceId} (PID ${child.pid})...`);

    // เก็บบรรทัด stderr ล่าสุดของรอบนี้ไว้ ถ้าบอทตายโดยไม่ส่งสาเหตุ
    // มาทาง IPC จะได้หยิบสาเหตุจริงมาโชว์แทนข้อความทั่วไปลอย ๆ
    // ตัดรหัสลับก่อนเก็บและก่อนลงบันทึกทุกบรรทัด
    const stderrTail = [];
    child.stdout?.on('data', chunk => {
      String(chunk).split(/\r?\n/).filter(Boolean)
        .forEach(l => pushLog('ok', sanitizeBotErrorText(l)));
    });
    child.stderr?.on('data', chunk => {
      String(chunk).split(/\r?\n/).filter(Boolean).forEach(l => {
        const safe = sanitizeBotErrorText(l);
        stderrTail.push(safe);
        if (stderrTail.length > 40) stderrTail.shift();
        pushLog('err', safe);
      });
    });

    child.on('message', msg => {
      if (!msg) return;
      if (msg.type === 'heartbeat') {
        // สัญญาณชีพจากตัวบอทเอง โฮสต์ใช้ตัดสินว่าออนไลน์จริงหรือค้างเงียบ
        if (runtime.child === child) {
          runtime.lastHeartbeatAt = new Date().toISOString();
          if (msg.tag && !runtime.botTag) runtime.botTag = msg.tag;
          if (msg.id && !runtime.botId) runtime.botId = msg.id;
          if (msg.version) runtime.botVersion = String(msg.version).slice(0, 16);
          if (msg.instanceId) runtime.instanceId = String(msg.instanceId).slice(0, 16);
        }
      } else if (msg.type === 'gateway_state') {
        if (runtime.child === child && msg.state === 'disconnected') {
          // จดสถานะหลุดไว้ให้ตัวตัดสินสถานะเลิกโชว์ออนไลน์ค้าง
          runtime.gatewayState = 'disconnected';
          runtime.gatewayDisconnectedAt = new Date().toISOString();
          runtime.lastError = 'Discord หลุดอยู่ กำลังรอเชื่อมกลับเอง';
          pushLog('warn', runtime.lastError);
        } else if (runtime.child === child && msg.state === 'resumed') {
          runtime.gatewayState = 'resumed';
          runtime.gatewayDisconnectedAt = null;
          runtime.lastHeartbeatAt = new Date().toISOString();
          pushLog('ok', 'เชื่อมต่อ Discord กลับมาแล้ว');
        }
      } else if (msg.type === 'login_failed') {
        // ตัวบอทบอกสาเหตุล็อกอินพังมาทุกครั้ง ไม่ใช่แค่เรื่องแก้เองไม่ได้
        // สถานะจะได้โชว์สาเหตุระหว่างรอเชื่อมใหม่ ไม่วนเงียบ
        if (runtime.child === child) {
          runtime.fatalError = Boolean(msg.fatal);
          runtime.lastError = String(msg.messageTh || 'บอทล็อกอินไม่สำเร็จ').slice(0, 400);
          pushLog(msg.fatal ? 'err' : 'warn', runtime.lastError);
        }
      } else if (msg.type === 'fatal') {
        // สาเหตุที่ลองซ้ำเองไม่ช่วย (เช่น กุญแจบอทใช้ไม่ได้) หยุดวนเชื่อม
        // แล้วบอกชัดให้คนแก้ก่อนกดลองเชื่อมใหม่ ไม่เดาค่ากุญแจแทนใคร
        if (runtime.child === child) {
          runtime.fatalError = true;
          runtime.lastError = String(msg.messageTh || 'บอทเริ่มไม่ได้').slice(0, 300);
          pushLog('err', runtime.lastError);
        }
      } else if (msg.type === 'ready') {
        runtime.botTag = msg.tag || null;
        runtime.lastHeartbeatAt = new Date().toISOString();
        runtime.readyAt = runtime.lastHeartbeatAt;
        runtime.lastError = '';
        runtime.botId = msg.id || null;
        runtime.botVersion = msg.version ? String(msg.version).slice(0, 16) : null;
        if (msg.instanceId) runtime.instanceId = String(msg.instanceId).slice(0, 16);
        runtime.membersIntent = Boolean(msg.membersIntent);
        runtime.reconnectAttempts = 0;
        if (Array.isArray(msg.guilds)) runtime.guilds = msg.guilds;
        pushLog('ok', `เชื่อมต่อ Discord สำเร็จ: ${msg.tag} รุ่น ${runtime.botVersion || 'ไม่ทราบ'} เครื่อง ${runtime.instanceId || 'ไม่ทราบ'} (${runtime.guilds.length} เซิร์ฟ)`);
      } else if (msg.type === 'guilds_update' && Array.isArray(msg.guilds)) {
        runtime.guilds = msg.guilds;
      } else if (msg.type === 'ticket_opened') {
        try {
          storeManager.recordTicketOpen(msg);
          pushLog('info', `เปิด Ticket ใหม่โดย ${msg.openerTag} (${msg.topic})`);
        } catch {}
      } else if (msg.type === 'ticket_closed') {
        try {
          storeManager.recordTicketClosed(msg.channelId, {
            transcript: msg.transcript,
            closedBy: msg.closedBy
          });
          pushLog('info', `ปิดห้อง Ticket #${msg.channelId} แล้ว${Array.isArray(msg.transcript) ? ` (บันทึก ${msg.transcript.length} ข้อความ)` : ''}`);
        } catch {}
      } else if (msg.type === 'award_xp_ipc' && msg.requestId) {
        try {
          const result = storeManager.awardGuildMessageXp({
            guildId: msg.guildId,
            discordUserId: msg.discordUserId,
            username: msg.username,
            xpGain: msg.xpGain,
            cooldownSec: msg.cooldownSec
          });
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: true, result });
        } catch (err) {
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: err.message });
        }
      } else if (msg.type === 'get_xp_rank_ipc' && msg.requestId) {
        try {
          const leaderboard = storeManager.listGuildXpLeaderboard(msg.guildId, 50);
          const me = leaderboard.find(x => x.discordUserId === msg.discordUserId) || null;
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: true, leaderboard: leaderboard.slice(0, 10), me });
        } catch (err) {
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: err.message });
        }
      } else if (msg.type === 'check_ai_quota_ipc' && msg.requestId) {
        try {
          if (!aiQuotaManager) {
            child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: true, allowed: true, quota: null });
          } else {
            const check = aiQuotaManager.checkQuota(msg.guildId);
            child.send({
              type: 'host_rpc_result',
              requestId: msg.requestId,
              ok: true,
              allowed: check.allowed,
              quota: check.quota,
              error: check.error || ''
            });
          }
        } catch (err) {
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: err.message });
        }
      } else if (msg.type === 'consume_ai_quota_ipc' && msg.requestId) {
        try {
          const quota = aiQuotaManager ? aiQuotaManager.consumeTokens(msg.guildId, msg.tokensUsed) : null;
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: true, quota });
        } catch (err) {
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: err.message });
        }
      } else if (['meovv_ai_chat', 'meovv_ai_image', 'meovv_ai_quota'].includes(msg.type) && msg.requestId) {
        handleMeovvAiRpc(msg)
          .then(result => {
            child.send({ type: 'host_rpc_result', requestId: msg.requestId, ...result });
          })
          .catch(err => {
            child.send({
              type: 'host_rpc_result',
              requestId: msg.requestId,
              ok: false,
              code: 'meovv_ai_error',
              error: `meovv AI ประมวลผลไม่ได้ตอนนี้ (${String(err?.message || err).slice(0, 160)})`
            });
          });
      } else if (msg.type === 'antiraid_ipc' && msg.requestId) {
        try {
          if (!antiRaidService) throw new Error('anti-raid ยังไม่พร้อม');
          const input = {
            guildId: String(msg.guildId || '').slice(0, 22),
            userId: String(msg.userId || '').slice(0, 22),
            channelId: String(msg.channelId || '').slice(0, 22),
            content: String(msg.content || '').slice(0, 2000),
            accountCreatedAtMs: Number(msg.accountCreatedAtMs) || 0,
            username: String(msg.username || '').slice(0, 80),
            hasAvatar: msg.hasAvatar === true,
            isBot: msg.isBot === true,
            isAdmin: msg.isAdmin === true,
            mentionCount: Number(msg.mentionCount) || 0,
            mentionsEveryone: msg.mentionsEveryone === true,
            canMentionEveryone: msg.canMentionEveryone === true,
            isGuildOwner: msg.isGuildOwner === true
          };
          const result = msg.kind === 'join'
            ? antiRaidService.evaluateJoin(input)
            : antiRaidService.evaluateMessage(input);
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: true, result });
        } catch (err) {
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: err.message });
        }
      } else if (msg.type === 'ai_support_ipc' && msg.requestId) {
        if (!aiSupportService) {
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: 'AI support ยังไม่พร้อม' });
        } else {
          aiSupportService.ask({
            guildId: String(msg.guildId || '').slice(0, 22),
            question: String(msg.question || '').slice(0, 1000),
            userId: String(msg.userId || '').slice(0, 22)
          }).then(result => {
            child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: true, result });
          }).catch(err => {
            child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: err.message });
          });
        }
      } else if (msg.type === 'record_invite_ipc') {
        try {
          storeManager.recordGuildInviteJoin({
            guildId: msg.guildId,
            memberId: msg.memberId,
            inviterId: msg.inviterId,
            inviterTag: msg.inviterTag,
            inviteCode: msg.inviteCode
          });
        } catch {}
      } else if (msg.type === 'record_invite_leave_ipc') {
        try {
          storeManager.recordGuildInviteLeave(msg.guildId, msg.memberId);
        } catch {}
      } else if (msg.type === 'deploy_progress' && msg.jobId) {
        const job = deployJobs.get(msg.jobId);
        if (job) {
          job.step = msg.step;
          job.total = msg.total;
          job.logs.push(String(msg.message || ''));
          if (job.logs.length > 40) job.logs.shift();
        }
      } else if (msg.type === 'get_guild_settings_ipc' && msg.requestId) {
        try {
          // ค่าตั้งค่าเซิร์ฟเวอร์ชุดเดียวจากฐานเว็บ แผงหลักกับแผงขายยศ
          // ฝั่งบอทอ่านชุดนี้ ไม่ตัดสินจากไฟล์สำเนาอย่างเดียวอีก
          const settings = storeManager.getGuildSettings(msg.guildId);
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: true, settings });
        } catch (err) {
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: err.message });
        }
      } else if (msg.type === 'save_guild_settings_ipc' && msg.requestId) {
        try {
          const settings = storeManager.saveGuildSettings(msg.guildId, msg.patch || {});
          pushLog('ok', `อัปเดตเบอร์รับเงิน/ร้านค้าเซิร์ฟ ${msg.guildId} ผ่านคำสั่ง Discord`);
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: true, settings });
        } catch (err) {
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: err.message });
        }
      } else if (msg.type === 'guild_cleanup_audit_ipc' && msg.requestId) {
        // ลบห้อง/ยศหรือสร้างห้อง/ยศใช้งานจากปุ่มใน Discord ต้องมีบันทึก
        // ชุดเดียวกับที่เว็บเห็น ไม่ใช่รู้กันแค่ในห้องแชท
        try {
          const guildId = /^\d{15,22}$/.test(String(msg.guildId || '')) ? String(msg.guildId) : '';
          if (!guildId) throw new Error('ไม่รู้ว่าเป็นเซิร์ฟเวอร์ไหน');
          storeManager.recordAuditLog({
            actorId: String(msg.actorId || '').slice(0, 40),
            actorTag: String(msg.actorTag || 'แอดมินเซิร์ฟเวอร์').slice(0, 80),
            actorRole: 'guild_admin',
            action: String(msg.action || 'guild_cleanup_delete').slice(0, 60),
            targetType: 'guild',
            targetId: guildId,
            summary: String(msg.summary || '').slice(0, 300)
          });
          pushLog('ok', `บันทึกการลบห้อง/ยศเซิร์ฟ ${guildId} จากปุ่ม Discord (${msg.actorTag || 'admin'})`);
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: true });
        } catch (err) {
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: err.message });
        }
      } else if (msg.type === 'get_store_stats_ipc' && msg.requestId) {
        try {
          const orders = typeof storeManager.readWebOrders === 'function' ? storeManager.readWebOrders() : [];
          const completedOrders = Array.isArray(orders)
            ? orders.filter(o => o && !isSimulatedOrder(o) && (o.status === 'delivered' || o.status === 'paid')).length
            : 0;
          const productCount = typeof storeManager.listPublicStock === 'function'
            ? storeManager.listPublicStock().length : null;
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: true, completedOrders, productCount });
        } catch (err) {
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: err.message });
        }
      } else if (msg.type === 'pending_tasks_ipc' && msg.requestId) {
        try {
          const guildId = /^\d{15,22}$/.test(String(msg.guildId || '')) ? String(msg.guildId) : '';
          const tickets = typeof storeManager.listTickets === 'function' ? storeManager.listTickets(guildId) : [];
          const openTickets = tickets.filter(t => t.status === 'open').length;
          const orders = typeof storeManager.readWebOrders === 'function' ? storeManager.readWebOrders() : [];
          const inGuild = o => !guildId || String(o.guildId || o.items?.[0]?.guildId || '') === guildId;
          const slipWaiting = orders.filter(o => inGuild(o) && !isSimulatedOrder(o) && o.status === 'pending_payment' && (o.slipImageUrl || o.slipRef)).length;
          const paidNotDelivered = orders.filter(o => inGuild(o) && !isSimulatedOrder(o) && o.status === 'paid').length;
          const tasks = [];
          if (openTickets) tasks.push({ id: 'tickets-open', labelTh: 'ตั๋วที่ยังเปิดอยู่ รอทีมงานตอบ', count: openTickets, systemId: 'ticket', adminOnly: true });
          if (slipWaiting) tasks.push({ id: 'slip-waiting', labelTh: 'สลิปที่รอตรวจ', count: slipWaiting, systemId: 'shop', adminOnly: true });
          if (paidNotDelivered) tasks.push({ id: 'paid-not-delivered', labelTh: 'ออเดอร์จ่ายแล้วแต่ยังไม่ส่งของ', count: paidNotDelivered, systemId: 'shop', adminOnly: true });
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: true, tasks });
        } catch (err) {
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: err.message });
        }
      } else if (msg.type === 'order_slip_action_ipc' && msg.requestId) {
        try {
          const cleanRef = String(msg.ref || '').trim().toUpperCase();
          const action = msg.action === 'approve' ? 'approve' : msg.action === 'reject' ? 'reject' : '';
          const current = /^MV-[A-Z0-9]{4,12}$/.test(cleanRef) && action
            ? storeManager.getOrderRaw(cleanRef)
            : null;
          const blockReason = current ? slipDecisionBlockReason(current, {
            approve: action === 'approve',
            simulated: /^TEST-SLIP-/i.test(String(current.slipRef || ''))
              || String(current.paymentMethod || '').startsWith('test_slip_simulated')
          }) : '';
          if (!/^MV-[A-Z0-9]{4,12}$/.test(cleanRef) || !action) {
            child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: 'คำสั่งหรือเลขออเดอร์ไม่ถูกต้อง' });
          } else if (!current) {
            child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: 'ไม่พบออเดอร์นี้' });
          } else if (blockReason) {
            // กดซ้ำจากปุ่มเดิม: บอกตรงว่าอนุมัติ/ปฏิเสธไปแล้ว ไม่ส่ง DM
            // ไม่บันทึกว่าตัดสินอีกรอบ และปฏิเสธหลังอนุมัติต้องไม่ยกเลิกใบที่ส่งแล้ว
            child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: blockReason });
          } else {
            const targetStatus = action === 'approve' ? 'delivered' : 'cancelled';
            let updated = storeManager.fulfillWebOrder(cleanRef, targetStatus);
            if (action === 'approve') {
              const fin = orderFinalizer?.finalizeOrderEntitlements(updated);
              if (fin?.errors?.length) {
                pushLog('warn', `ออเดอร์ ${cleanRef} เปิดสิทธิ์ไม่ครบ: ${fin.errors.join(' | ')}`);
                updated = storeManager.markOrderAutoDeliverError(
                  cleanRef, `เปิดสิทธิ์ไม่ครบ: ${fin.errors.join(' | ')}`
                ) || updated;
              }
              sendCustomerOrderDm(updated, fin?.errors?.length
                ? 'ยืนยันยอดแล้ว แต่เปิดสิทธิ์ยังไม่ครบ ทีมงานกำลังตามให้ ไม่ต้องจ่ายซ้ำ'
                : 'ยืนยันยอดแล้ว ส่งของให้แล้ว');
            }
            pushLog('ok', `แอดมิน${action === 'approve' ? 'อนุมัติสลิป' : 'ปฏิเสธสลิป'} ${cleanRef} ผ่าน Discord (${msg.actorTag || 'admin'})`);
            child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: true, order: updated });
          }
        } catch (err) {
          child.send({ type: 'host_rpc_result', requestId: msg.requestId, ok: false, error: err.message });
        }
      } else if (msg.type === 'rpc_result' && msg.requestId) {
        const waiter = pendingRpc.get(msg.requestId);
        if (waiter) {
          clearTimeout(waiter.timer);
          pendingRpc.delete(msg.requestId);
          waiter.resolve(msg);
        }
      }
    });

    child.on('error', err => {
      if (runtime.child !== child) return;
      runtime.lastError = `เริ่มโปรเซสบอทไม่สำเร็จ (${sanitizeBotErrorText(err?.message || err).slice(0, 160)}) จะลองใหม่ให้เอง`;
      pushLog('err', runtime.lastError);
    });

    child.on('exit', code => {
      if (runtime.child !== child) return;
      clearWatchdog();
      clearLeaseTimer();
      if (leaseDb() && runtime.instanceId) {
        releaseBotLease(leaseDb(), runtime.instanceId);
      }
      runtime.running = false;
      runtime.child = null;
      runtime.pid = null;
      runtime.botTag = null;
      runtime.lastExitCode = code;
      if (code === 2) runtime.fatalError = true;
      if (!runtime.manualStop && code !== 0 && !runtime.lastError) {
        const cause = botStderrCause(stderrTail);
        runtime.lastError = cause
          ? `โปรเซสบอทหยุดทำงาน (รหัสออก ${code ?? 'สัญญาณปิด'}): ${cause} จะลองเชื่อมใหม่ให้เอง`
          : `โปรเซสบอทหยุดทำงาน (รหัสออก ${code ?? 'สัญญาณปิด'}) จะลองเชื่อมใหม่ให้เอง`;
      }
      releaseInstanceLock();
      for (const [reqId, waiter] of pendingRpc.entries()) {
        clearTimeout(waiter.timer);
        pendingRpc.delete(reqId);
        waiter.resolve({ ok: false, error: 'โปรเซสบอทหยุดทำงานระหว่างประมวลผล' });
      }
      pushLog(code === 0 ? 'info' : 'warn', `โปรเซสบอทหยุดทำงาน (exit ${code ?? 'signal'})`);

      // เชื่อมใหม่อัตโนมัติไม่เลิกกลางทาง: เว้นระยะโตขึ้นแต่ไม่เกิน 60 วิ
      // เดิมครบ 5 ครั้งแล้วออฟไลน์เงียบตลอดไป ต่อมาโตถึง 5 นาทีจนดูเหมือนหยุด
      // ยกเว้นสาเหตุที่ลองซ้ำไม่ช่วย (fatalError) อันนั้นรอคนแก้แล้วกดลองเชื่อมใหม่
      if (!runtime.manualStop && !runtime.fatalError && hasBotToken()) {
        runtime.reconnectAttempts += 1;
        const delayMs = botReconnectDelayMs(runtime.reconnectAttempts);
        runtime.reconnectAt = new Date(Date.now() + delayMs).toISOString();
        pushLog('info', `กำลังเชื่อมต่อบอทใหม่อัตโนมัติใน ${Math.round(delayMs / 1000)} วินาที (ครั้งที่ ${runtime.reconnectAttempts})...`);
        runtime.reconnectTimer = setTimeout(() => {
          runtime.reconnectTimer = null;
          runtime.reconnectAt = null;
          start(runtime.lastWebOrigin);
        }, delayMs);
        runtime.reconnectTimer.unref?.();
      } else if (runtime.fatalError && !runtime.manualStop) {
        pushLog('err', 'หยุดลองเชื่อมเองอยู่ แก้สาเหตุด้านบนแล้วกดลองเชื่อมใหม่ได้เลย');
      }
    });

    return { ok: true, pid: child.pid };
  }

  async function bootAutoStart(defaultOrigin = '') {
    if (process.env.DISABLE_BOT_AUTOSTART === '1') return { ok: false, disabled: true };
    if (!hasBotToken()) return { ok: false, error: 'ยังไม่ได้ตั้งค่ากุญแจบอท' };
    const origin = (process.env.APP_URL || process.env.WEB_URL || defaultOrigin || '').trim();
    if (origin) runtime.lastWebOrigin = origin;
    // เช็กโดเมนหลักก่อนเริ่มเสมอ เครื่องเก่าที่เพิ่งฟื้นหรือเครื่องพัฒนา
    // จะได้ไม่แย่งตอบตัวจริงตั้งแต่รอบแรก ตัวเช็กทำงานต่อเป็นระยะ
    // อ่านโดเมนหลักไม่ได้ เครื่องจริงเริ่มต่อได้ เครื่องพัฒนารอไว้ก่อน
    startCanonicalChecker(true);
    const decision = await checkCanonicalOnce();
    if (runtime.canonicalYield) {
      return { ok: false, error: runtime.lastError, canonicalYield: runtime.canonicalYield };
    }
    if (decision.action === 'hold') {
      return { ok: false, error: runtime.lastError };
    }
    return start(origin);
  }

  // ปุ่มลองเชื่อมใหม่: ใช้ได้ทุกสถานะ ปิดตัวที่ค้าง/ยกเลิกรอบรอเชื่อม
  // แล้วเริ่มทันที นับรอบเชื่อมใหม่อัตโนมัติใหม่ตั้งแต่ต้น
  async function retry(webOrigin) {
    if (!hasBotToken()) {
      return { ok: false, error: getBotStatus().messageTh, status: getBotStatus() };
    }
    clearReconnectTimer();
    runtime.reconnectAttempts = 0;
    runtime.fatalError = false;
    runtime.lastError = '';
    // คนกดลองเชื่อมใหม่คือสั่งให้ตัวนี้รับช่วงเอง ล้างสถานะถอยก่อน
    // ตัวเช็กโดเมนหลักยังทำงานต่อ เจอตัวใหม่กว่ายังตอบอยู่จะถอยอีกครั้ง
    runtime.canonicalYield = null;
    canonicalYieldSightings = { instanceId: '', count: 0, firstAtMs: 0 };
    if (runtime.child || runtime.running) await stop();
    const started = start(webOrigin || runtime.lastWebOrigin);
    return { ...started, status: getBotStatus() };
  }

  function callBotRpc(type, payload = {}, timeoutMs = 15000) {
    const status = getBotStatus();
    if (!status.online) {
      return Promise.resolve({ ok: false, error: botNotReadyMessage(status), botStatus: status });
    }
    const requestId = crypto.randomBytes(8).toString('hex');
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        pendingRpc.delete(requestId);
        resolve({ ok: false, error: 'บอทไม่ตอบภายในเวลาที่กำหนด ลองกดอีกครั้ง ถ้ายังเงียบให้กดลองเชื่อมใหม่ในหน้าสถานะบอท' });
      }, timeoutMs);
      pendingRpc.set(requestId, { resolve, timer });
      try {
        runtime.child.send({ type, requestId, ...payload });
      } catch (err) {
        clearTimeout(timer);
        pendingRpc.delete(requestId);
        resolve({ ok: false, error: err.message });
      }
    });
  }

  // หน้าเว็บขอรายการห้อง/ยศพร้อมกันหลายทาง (รายการหลัก + สิทธิ์บอท)
  // รวมเป็นรอบเดียว ไม่ยิง Discord ซ้ำจนโดนจำกัดอัตราแล้วได้รายการเก่า
  const inspectInFlight = new Map();
  function inspectGuildResources(guildId) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
      return Promise.resolve({ ok: false, error: 'รหัสเซิร์ฟเวอร์ไม่ถูกต้อง' });
    }
    if (inspectInFlight.has(cleanId)) return inspectInFlight.get(cleanId);
    const run = inspectGuildResourcesInner(cleanId)
      .finally(() => inspectInFlight.delete(cleanId));
    inspectInFlight.set(cleanId, run);
    return run;
  }

  async function inspectGuildResourcesInner(cleanId) {

    if (runtime.running && runtime.botTag) {
      const res = await callBotRpc('inspect_guild', { guildId: cleanId }, 10000);
      if (res.ok) return res;
    }

    // Fallback via Discord Bot REST API if child process is starting or stopped
    const token = cleanBotToken(process.env.DISCORD_BOT_TOKEN);
    if (!token) return { ok: false, error: 'บอทออฟไลน์และยังไม่มี DISCORD_BOT_TOKEN' };
    try {
      const [chRes, roleRes] = await Promise.all([
        fetch(`${DISCORD_API_BASE}/guilds/${cleanId}/channels`, {
          headers: { Authorization: `Bot ${token}` },
          signal: AbortSignal.timeout(7000)
        }),
        fetch(`${DISCORD_API_BASE}/guilds/${cleanId}/roles`, {
          headers: { Authorization: `Bot ${token}` },
          signal: AbortSignal.timeout(7000)
        })
      ]);
      if (!chRes.ok || !roleRes.ok) {
        return { ok: false, error: 'บอทยังไม่ได้เข้าเซิร์ฟเวอร์นี้ หรือไม่มีสิทธิ์อ่านข้อมูลห้อง/ยศ' };
      }
      const chList = await chRes.json();
      const roleList = await roleRes.json();
      const categories = chList.filter(c => c.type === 4).sort((a, b) => a.position - b.position).map(c => ({ id: c.id, name: c.name }));
      const textChannels = chList.filter(c => c.type === 0 || c.type === 5).sort((a, b) => a.position - b.position).map(c => ({ id: c.id, name: c.name, parentId: c.parent_id || '' }));
      const voiceChannels = chList.filter(c => c.type === 2).sort((a, b) => a.position - b.position).map(c => ({ id: c.id, name: c.name, parentId: c.parent_id || '' }));
      const roles = roleList
        .filter(r => r.id !== cleanId && !r.managed)
        .sort((a, b) => b.position - a.position)
        .map(r => {
          const dangerousPermissions = dangerousPermissionNames(r.permissions);
          return {
            id: r.id,
            name: r.name,
            color: r.color ? `#${r.color.toString(16).padStart(6, '0')}` : '#949ba4',
            permissions: String(r.permissions || '0'),
            dangerous: dangerousPermissions.length > 0,
            dangerousPermissions
          };
        });
      return { ok: true, fetchedAt: new Date().toISOString(), categories, textChannels, voiceChannels, roles };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async function inspectGuildHealth(guildId) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return { ok: false, error: 'รหัสเซิร์ฟเวอร์ไม่ถูกต้อง' };

    if (runtime.running && runtime.botTag) {
      const res = await callBotRpc('inspect_guild_health', { guildId: cleanId }, 10000);
      if (res.ok && res.guild) return res;
    }

    const token = cleanBotToken(process.env.DISCORD_BOT_TOKEN);
    if (!token) return { ok: false, error: 'บอทออฟไลน์และยังไม่มี DISCORD_BOT_TOKEN' };
    try {
      const [gRes, chRes, roleRes] = await Promise.all([
        fetch(`${DISCORD_API_BASE}/guilds/${cleanId}?with_counts=true`, {
          headers: { Authorization: `Bot ${token}` },
          signal: AbortSignal.timeout(7000)
        }),
        fetch(`${DISCORD_API_BASE}/guilds/${cleanId}/channels`, {
          headers: { Authorization: `Bot ${token}` },
          signal: AbortSignal.timeout(7000)
        }),
        fetch(`${DISCORD_API_BASE}/guilds/${cleanId}/roles`, {
          headers: { Authorization: `Bot ${token}` },
          signal: AbortSignal.timeout(7000)
        })
      ]);
      if (!gRes.ok || !chRes.ok || !roleRes.ok) {
        return { ok: false, error: 'บอทยังไม่ได้เข้าเซิร์ฟเวอร์นี้ หรือไม่มีสิทธิ์อ่านข้อมูลเซิร์ฟเวอร์' };
      }
      const [guild, channels, roles] = await Promise.all([gRes.json(), chRes.json(), roleRes.json()]);
      return { ok: true, guild, channels, roles };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async function backupGuildToBlueprint(guildId) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return { ok: false, error: 'รหัสเซิร์ฟเวอร์ไม่ถูกต้อง' };
    return callBotRpc('backup_guild', { guildId: cleanId }, 12000);
  }

  function startDeployBlueprintJob(guildId, blueprint, onComplete = null) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return { ok: false, error: 'เลือกเซิร์ฟปลายทางก่อน' };
    if (!runtime.running || !runtime.botTag) {
      return { ok: false, error: 'บอทยังออฟไลน์ เปิดบอทก่อนสร้างเซิร์ฟ' };
    }
    const jobId = 'dep_' + crypto.randomBytes(4).toString('hex');
    const job = {
      jobId,
      guildId: cleanId,
      status: 'running',
      step: 0,
      total: (blueprint?.cats?.length || 0) + (blueprint?.roles?.length || 0) + 1,
      logs: ['เริ่มต้นสร้างหมวดหมู่ ห้อง และยศตาม Blueprint...'],
      summary: null,
      error: ''
    };
    deployJobs.set(jobId, job);
    if (deployJobs.size > 30) {
      const oldest = deployJobs.keys().next().value;
      if (oldest) deployJobs.delete(oldest);
    }

    callBotRpc('deploy_blueprint', { jobId, guildId: cleanId, blueprint }, 60000).then(res => {
      if (res.ok) {
        job.status = 'completed';
        job.step = job.total;
        job.summary = res.summary;
        pushLog('ok', `สร้างเซิร์ฟเวอร์ ${res.guildName || cleanId} สำเร็จ`);
        if (typeof onComplete === 'function') {
          try {
            onComplete(res, job);
          } catch (err) {
            pushLog('warn', `บันทึกประวัติ Deploy ไม่สำเร็จ: ${err.message}`);
          }
        }
      } else {
        job.status = 'failed';
        job.error = res.error || 'สร้างเซิร์ฟเวอร์ไม่สำเร็จ';
        job.logs.push(`❌ ${job.error}`);
      }
    });

    return { ok: true, job };
  }

  async function deleteGuildItems(guildId, items, mode = 'delete') {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return { ok: false, error: 'รหัสเซิร์ฟเวอร์ไม่ถูกต้อง' };
    if (!runtime.running || !runtime.botTag) {
      return { ok: false, error: 'บอทยังออฟไลน์ เปิดบอทก่อนจัดการห้องหรือยศ' };
    }
    return callBotRpc('delete_guild_items', {
      guildId: cleanId,
      items: Array.isArray(items) ? items : [],
      mode: mode === 'archive' ? 'archive' : 'delete'
    }, 30000);
  }

  // ลบห้อง/ยศแบบดูก่อนลบ: เว็บขอ snapshot ไปทำ preview เอง
  // ตอนลบจริงส่งชื่อคนสั่งไปด้วย บอทตรวจสิทธิ์คนนั้นในเซิร์ฟอีกชั้น
  async function guildCleanupSnapshot(guildId, items = []) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return { ok: false, error: 'รหัสเซิร์ฟเวอร์ไม่ถูกต้อง' };
    if (!runtime.running || !runtime.botTag) {
      return { ok: false, error: 'บอทยังออฟไลน์ เปิดบอทก่อนจัดการห้องหรือยศ' };
    }
    // ส่งรายการที่เลือกไปด้วย บอทสแกนข้อความคนเฉพาะห้องเหล่านั้น
    // ก่อนบอกผลกระทบ ไม่สแกนทุกห้องในเซิร์ฟเวอร์
    return callBotRpc('guild_cleanup_snapshot', {
      guildId: cleanId,
      items: (Array.isArray(items) ? items : []).slice(0, 50)
        .map(item => ({ kind: item?.kind, id: String(item?.id || '') }))
    }, 30000);
  }

  async function guildCleanupDelete(guildId, items, actor = {}) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return { ok: false, error: 'รหัสเซิร์ฟเวอร์ไม่ถูกต้อง' };
    if (!/^\d{15,22}$/.test(String(actor.id || ''))) {
      return { ok: false, error: 'ต้องเข้าสู่ระบบ Discord ที่ดูแลเซิร์ฟเวอร์นี้ก่อนลบห้องหรือยศ' };
    }
    if (!runtime.running || !runtime.botTag) {
      return { ok: false, error: 'บอทยังออฟไลน์ เปิดบอทก่อนจัดการห้องหรือยศ' };
    }
    return callBotRpc('guild_cleanup_delete', {
      guildId: cleanId,
      items: Array.isArray(items) ? items : [],
      actorId: String(actor.id),
      actorTag: String(actor.tag || '').slice(0, 80)
    }, 30000);
  }

  // ห้องใช้งาน/ยศใช้งาน: สร้างหรือใช้ของเดิม และเช็กว่ามีอยู่ไหม
  // ลบห้อง/ยศใช้งานใช้ทาง preview + ยืนยันเดียวกับของจริง ไม่ลัดขั้นตอน
  async function guildCleanupTestResource(guildId, kind, action, actor = {}) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return { ok: false, error: 'รหัสเซิร์ฟเวอร์ไม่ถูกต้อง' };
    if (!/^\d{15,22}$/.test(String(actor.id || ''))) {
      return { ok: false, error: 'ต้องเข้าสู่ระบบ Discord ที่ดูแลเซิร์ฟเวอร์นี้ก่อน' };
    }
    if (!runtime.running || !runtime.botTag) {
      return { ok: false, error: 'บอทยังออฟไลน์ เปิดบอทก่อน' };
    }
    return callBotRpc('guild_cleanup_test_resource', {
      guildId: cleanId,
      kind: kind === 'role' ? 'role' : 'channel',
      action: action === 'status' ? 'status' : 'create',
      actorId: String(actor.id),
      actorTag: String(actor.tag || '').slice(0, 80)
    }, 20000);
  }

  async function searchGuildMembers(query, guildId = '') {
    const q = String(query || '').trim();
    if (!q || !runtime.running || !runtime.botTag) return { ok: true, members: [] };
    const cleanGuildId = /^\d{15,22}$/.test(String(guildId || '').trim()) ? String(guildId).trim() : '';
    return callBotRpc('search_guild_members', { query: q, guildId: cleanGuildId }, 5000);
  }

  function getDeployJob(jobId) {
    return deployJobs.get(String(jobId || '')) || null;
  }

  // กดลองส่งการ์ดต้อนรับรัว ๆ หรือเว็บส่งคำขอซ้ำ ได้การ์ดใบเดียว
  // คำขอที่มาพร้อมกันใช้ผลรอบเดียวกัน ตั้งใจลองส่งอีกครั้งรอเกินห้าวินาที
  const welcomeTestRecent = new Map();
  async function sendWelcomeTest(guildId, settings, userId = '') {
    const key = `${guildId}:${userId || ''}:${settings?.welcomeChannelId || ''}`;
    const now = Date.now();
    for (const [k, entry] of welcomeTestRecent) {
      if (now - entry.at > 60000) welcomeTestRecent.delete(k);
    }
    const recent = welcomeTestRecent.get(key);
    if (recent && now - recent.at < 5000) {
      const out = await recent.promise;
      return out?.ok ? { ...out, duplicate: true } : out;
    }
    const promise = callBotRpc('send_welcome_test', { guildId, settings, userId }, 10000);
    welcomeTestRecent.set(key, { at: now, promise });
    const out = await promise;
    if (!out?.ok) welcomeTestRecent.delete(key);
    return out;
  }

  async function applyGuildBranding(guildId, settings = {}) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return { ok: false, error: 'รหัสเซิร์ฟเวอร์ไม่ถูกต้อง' };

    if (runtime.running && runtime.botTag) {
      const res = await callBotRpc('apply_guild_branding', { guildId: cleanId, settings }, 10000);
      if (res.ok) {
        pushLog('ok', `อัปเดตตัวตนบอทเซิร์ฟ ${cleanId} (${settings.botNickname || 'ชื่อเดิม'})`);
        return res;
      }
      return res;
    }

    const token = cleanBotToken(process.env.DISCORD_BOT_TOKEN);
    if (!token) {
      return { ok: false, savedOnly: true, error: 'บอทออฟไลน์ (บันทึกค่าลงฐานข้อมูลแล้ว จะซิงค์เข้าเซิร์ฟเมื่อเปิดบอท)' };
    }
    try {
      const nickRes = await fetch(`${DISCORD_API_BASE}/guilds/${cleanId}/members/@me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bot ${token}`
        },
        body: JSON.stringify({ nick: settings.botNickname ? String(settings.botNickname).slice(0, 32) : null }),
        signal: AbortSignal.timeout(7000)
      });
      if (!nickRes.ok) {
        return { ok: false, savedOnly: true, error: 'บันทึกแล้ว แต่บอทยังออฟไลน์จึงเปลี่ยนชื่อ/สียศทันทีไม่ได้' };
      }
      return {
        ok: true,
        restFallback: true,
        branding: {
          nicknameApplied: true,
          nicknameValue: settings.botNickname || '',
          roleColorApplied: false,
          roleColorNote: settings.botRoleColor ? 'บันทึกสียศแล้ว (เปิดบอทออนไลน์เพื่ออัปเดตสียศอัตโนมัติ)' : ''
        }
      };
    } catch (err) {
      return { ok: false, savedOnly: true, error: err.message };
    }
  }

  function getStatusSnapshot() {
    const balances = storeManager.readXmJson('balance');
    const pending = storeManager.readXmJson('orders_pending');
    const success = storeManager.readXmJson('orders_success');
    const failed = storeManager.readXmJson('orders_failed');
    const webOrders = storeManager.readWebOrders();

    const webRevenue = webOrders
      .filter(o => !isSimulatedOrder(o) && (o.status === 'paid' || o.status === 'delivered'))
      .reduce((sum, o) => sum + (Number(o.paidAmount) || Number(o.price) || 0), 0);

    const status = getBotStatus();
    const identity = getRuntimeIdentity();
    return {
      ok: true,
      status,
      online: status.online,
      running: runtime.running,
      pid: runtime.pid,
      botTag: runtime.botTag,
      botId: runtime.botId,
      // พิสูจน์ตัวที่ตอบ: รุ่นเว็บ รุ่นบอท รหัสเครื่อง ตรงกันไหม
      // instanceId คือเครื่องตัวที่ตอบจริงตรงกับแผงหลัก เลขเครื่อง
      // เว็บนี้แยกไว้ที่ ownInstanceId ไม่ปนกันจนเทียบผิดตัว
      appVersion: APP_VERSION,
      botVersion: identity.answeringVersion || runtime.botVersion,
      instanceId: identity.answeringInstanceId,
      ownInstanceId: identity.ownInstanceId,
      answeringInstanceId: identity.answeringInstanceId,
      answeringVersion: identity.answeringVersion,
      answeringStartedAtMs: identity.answeringStartedAtMs,
      ownStartedAtMs: identity.ownStartedAtMs,
      leaseFresh: identity.leaseFresh,
      leaseKnown: identity.leaseKnown,
      canonicalYield: runtime.canonicalYield,
      canonicalLastCheckAt: runtime.canonicalLastCheckAt,
      canonicalLastReason: runtime.canonicalLastReason,
      versionMatch: identity.answeringVersion
        ? identity.answeringVersion === APP_VERSION : null,
      lease: runtime.lease,
      dataDirLabel: runtime.dataDirLabel || '',
      membersIntent: runtime.membersIntent,
      guilds: runtime.guilds,
      startedAt: runtime.startedAt,
      readyAt: runtime.readyAt,
      lastHeartbeatAt: runtime.lastHeartbeatAt,
      reconnectAttempts: runtime.reconnectAttempts,
      reconnectAt: runtime.reconnectAt,
      lastError: runtime.lastError,
      lastExitCode: runtime.lastExitCode,
      hasToken: hasBotToken(),
      hasApiKey: Boolean(getXmApiKey()),
      hasClientId: Boolean((process.env.DISCORD_CLIENT_ID || '').trim()),
      hasClientSecret: Boolean((process.env.DISCORD_CLIENT_SECRET || '').trim()),
      hasDeepSeek: Boolean((process.env.TOKENROUTER_API_KEY || '').trim()),
      logs: runtime.logs.slice(-30),
      stats: {
        users: Object.keys(balances).length,
        pending: Object.keys(pending).length,
        success: Object.keys(success).length,
        failed: Object.keys(failed).length,
        webOrders: webOrders.length,
        webRevenue: Math.round(webRevenue * 100) / 100
      }
    };
  }

  // ลิงก์จ่ายต่อใบเดิมบนโดเมนสาธารณะ เลขเดียวกับที่แอดมินเห็น
  // ไม่ใส่รหัสใบเสร็จในลิงก์ ลูกค้าล็อกอินบัญชีตัวเองแล้วจ่ายต่อได้
  function publicBaseUrl() {
    const raw = String(process.env.PUBLIC_URL || process.env.SITE_URL
      || process.env.WEB_URL || runtime.lastWebOrigin || '').trim().replace(/\/+$/, '');
    return /^https:\/\/[^/\s]+$/i.test(raw)
      && !/\.run\.app$/i.test(raw) && !/localhost/i.test(raw)
      ? raw : 'https://meovvverse.ai.studio';
  }

  function orderPayUrl(order) {
    const ref = String(order?.ref || '').trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,24}$/.test(ref)) return '';
    return `${publicBaseUrl()}/store?tab=orders&order=${encodeURIComponent(ref)}`;
  }

  function sendOrderEmbedToChannel(channelId, order, headline, accentColor, guildId = '', target = '', configured = {}) {
    // ห้องว่างแต่รู้เซิร์ฟ บอทตั้งห้องแจ้งเตือนให้เอง เดิมคืน false ทันที
    // ออเดอร์ค้างจ่ายเลยไม่มีข้อความใน Discord เลยสักห้อง
    if ((!channelId && !/^\d{15,22}$/.test(String(guildId || '')) && !target)
      || !runtime.running || !runtime.child) return false;
    try {
      runtime.child.send({
        type: 'web_order_notify',
        channelId,
        guildId,
        target,
        // ห้องที่ตั้งไว้ทั้งสองห้อง บอทใช้ชี้เซิร์ฟเจ้าของร้านหลัก
        // เมื่อออเดอร์ไม่มีเซิร์ฟติดมาและบอทอยู่หลายเซิร์ฟ
        adminChannelId: configured.adminChannelId || '',
        customerChannelId: configured.customerChannelId || '',
        embed: {
          title: `🛍️ ${headline}`,
          color: accentColor || '#e12d84',
          ref: order.ref,
          item: order.title,
          price: order.price,
          paidAmount: Number(order.paidAmount || 0),
          contact: order.contact,
          discordUserId: order.discordUserId || '',
          deliveredItem: order.deliveredItem || '',
          status: order.status,
          // เส้นตายจ่ายใบจริง ข้อความห้อง Discord โชว์วันเวลาไทยกับเวลาเหลือ
          paymentDeadlineText: paymentDeadlineTextTh(order),
          payUrl: orderPayUrl(order)
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  function notifyWebOrder(order, headline = 'อัปเดตออเดอร์จาก /store') {
    pushLog('info', `${headline}: ${order.ref} (${order.title} · ฿${order.price}) [${order.status}]`);
    const cfg = storeManager.readBotConfigRaw();
    const guildId = String(order.guildId || order.items?.[0]?.guildId || '').trim();
    const gs = /^\d{15,22}$/.test(guildId) ? storeManager.getGuildSettings(guildId) : null;
    // ออเดอร์ร้านหลักไม่มีเซิร์ฟติดมา เดิมส่งแค่ห้องแจ้งเตือนห้องเดียว
    // ห้องนั้นว่างก็เงียบทั้งสองห้อง เหลือ DM อย่างเดียว ตอนนี้วางแผน
    // ปลายทางครบ ห้องแจ้งเตือน ห้องหน้าร้าน และห้องของเซิร์ฟเจ้าของใบ
    const targets = planWebOrderNotifyTargets({
      adminChannelId: cfg.Channel_Order_Admin,
      customerChannelId: cfg.Channel_Order_Customer,
      guildId,
      guildLogChannelId: gs?.paymentLogChannelId
    });
    let sent = false;
    for (const target of targets) {
      const ok = sendOrderEmbedToChannel(
        target.channelId, order, headline,
        gs?.embedColor || cfg.Color, target.guildId, target.target,
        { adminChannelId: cfg.Channel_Order_Admin, customerChannelId: cfg.Channel_Order_Customer });
      if (ok) sent = true;
      else {
        pushLog('warn', `แจ้งออเดอร์ ${order.ref} ไป${target.target === 'shop' ? 'ห้องหน้าร้าน' : 'ห้องแจ้งเตือน'}ไม่ได้: ${runtime.running && runtime.child ? 'ส่งคำสั่งให้บอทไม่สำเร็จ' : 'บอทออฟไลน์'}`);
      }
    }
    if (!sent) {
      pushLog('warn', `แจ้งออเดอร์ ${order.ref} เข้าห้อง Discord ไม่ได้เลยสักห้อง เหลือเฉพาะ DM ลูกค้า`);
    }
    return sent;
  }

  function notifyWarrantyClaim(claim) {
    if (!claim) return false;
    pushLog('warn', `คำขอเคลมประกันใหม่: ${claim.orderRef || '-'}`);
    const cfg = storeManager.readBotConfigRaw();
    const adminChannelId = String(cfg.Channel_Order_Admin || '').trim();
    if (!/^\d{15,22}$/.test(adminChannelId) || !runtime.running || !runtime.child) return false;
    try {
      const embed = {
        color: '#f59e0b',
        title: `🛡️ คำขอเคลมประกันใหม่ (${claim.orderRef || '-'})`,
        description: `ผู้แจ้ง: ${claim.discordUserId ? `<@${claim.discordUserId}>` : 'ลูกค้าหน้าร้าน'}\nสาเหตุ: **${String(claim.reason || '-').slice(0, 600)}**`,
        fields: [
          { name: 'เลขออเดอร์', value: `\`${claim.orderRef || '-'}\``, inline: true },
          { name: 'สถานะ', value: 'รออยู่', inline: true }
        ],
        footer: 'เช็กแล้วอนุมัติเปลี่ยนคีย์หรือคืนเครดิตได้ที่หน้าแอดมิน'
      };
      if (claim.proofUrl && /^https?:\/\//i.test(String(claim.proofUrl))) {
        embed.fields.push({ name: 'หลักฐานแนบ', value: String(claim.proofUrl).slice(0, 500), inline: false });
      }
      sendEmbedToChannel(adminChannelId, [embed], [], '', '', { internalTrusted: true }).catch(() => null);
      return true;
    } catch {
      return false;
    }
  }

  function sendCustomerOrderDm(order, headline = 'ใบเสร็จคำสั่งซื้อของคุณ', overrideUserId = '') {
    const uid = String(overrideUserId || order?.discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(uid) || !runtime.running || !runtime.child || !runtime.botTag) return false;
    // ใบจำลองใช้คำจำลองของตัวเอง ห้ามชวนจ่ายเงินจริงหรือแนบลิงก์จ่ายต่อ
    const simulated = isSimulatedOrder(order);
    const statusLabel = simulated
      ? order.status === 'delivered' ? 'อนุมัติสลิปจำลองและส่งจำลองแล้ว ไม่มอบสิทธิ์จริง'
        : order.status === 'pending_review' ? 'ส่งสลิปจำลองแล้ว รอแอดมินตัดสิน ไม่ใช่เงินจริง'
          : order.status === 'pending_payment' ? 'รอส่งสลิปจำลอง ไม่ต้องโอนเงินจริง'
            : order.status === 'cancelled' ? 'ยกเลิกออเดอร์จำลองแล้ว' : 'ออเดอร์จำลอง'
      : order.status === 'delivered' ? 'ส่งของแล้ว'
        : order.status === 'paid' ? 'จ่ายเงินแล้ว'
          : order.status === 'pending_payment' ? 'รอจ่ายเงิน กดลิงก์จ่ายต่อใบเดิมได้เลย'
            : order.status === 'pending_review' ? 'ส่งสลิปแล้ว รอตรวจยอด ไม่ต้องจ่ายซ้ำ'
              : order.status === 'cancelled' ? 'ยกเลิกแล้ว' : order.status;
    const isGiftRecipient = Boolean(order?.giftDiscordId && uid === String(order.giftDiscordId) && order.discordUserId && String(order.discordUserId) !== uid);
    // ใบจำลองจอง DM ร่วมกับฝั่ง Discord ก่อนทัก เดิมเว็บทักโดยไม่จอง
    // Discord เห็นสถานะเปลี่ยนแล้วทักตามอีกใบ ผู้ซื้อเลยได้สองใบ
    // จองไม่ได้แปลว่าอีกทางทักไปแล้ว ไม่ทักซ้ำ
    let dmClaim = null;
    if (simulated && typeof storeManager.claimSimulatedDmNotice === 'function') {
      dmClaim = storeManager.claimSimulatedDmNotice({
        ref: order.ref, status: order.status, buyerId: uid
      });
      if (dmClaim && !dmClaim.claimed) return false;
      if (dmClaim?.degraded) {
        pushLog('warn', `จอง DM ออเดอร์จำลอง ${order.ref} ไม่สำเร็จ เปิดฐานข้อมูลกันซ้ำไม่ได้ ทักรอบนี้โดยไม่มีตัวกันซ้ำ`);
      }
    }
    try {
      runtime.child.send({
        type: 'send_customer_dm',
        userId: uid,
        embed: {
          title: isGiftRecipient ? `🎁 คุณได้ของขวัญจากร้าน meovv!` : headline,
          ref: order.ref,
          statusLabel,
          price: order.price,
          paidAmount: Number(order.paidAmount || 0),
          description: (() => {
            const base = isGiftRecipient
              ? `มีผู้ใจดี (${order.contact || 'เพื่อนของคุณ'}) ส่ง **${order.title}** เป็นของขวัญให้คุณ!${order.giftMessage ? `\n\n💌 ข้อความจากผู้ส่ง: "${order.giftMessage}"` : ''}`
              : `รายการ: **${order.title}**${order.giftDiscordId ? `\n🎁 ผู้รับของขวัญ: <@${order.giftDiscordId}>` : ''}`;
            if (simulated) return base;
            const guildForQuota = String(order.guildId || '').trim()
              || (String(order.note || '').match(/เซิร์ฟเวอร์ที่จะเปิดสิทธิ์:\s*(\d{15,22})/)?.[1] || '');
            let quota = null;
            try { quota = guildForQuota && aiQuotaManager ? aiQuotaManager.getQuota(guildForQuota) : null; } catch {}
            const lines = entitlementDmLines(order, quota);
            return lines.length ? `${base}\n${lines.join('\n')}` : base;
          })(),
          deliveredItem: order.status === 'delivered' ? (order.deliveredItem || '') : '',
          // เส้นตายจ่ายใบจริงใน DM ลูกค้าเห็นก่อนใบถูกยกเลิก ไม่ต้องเดา
          // ใบจำลองไม่มีเส้นตายจ่ายและไม่มีลิงก์จ่ายเงินจริงเด็ดขาด
          paymentDeadlineText: simulated ? '' : paymentDeadlineTextTh(order),
          payUrl: !simulated && order.status === 'pending_payment' ? orderPayUrl(order) : ''
        }
      });
      return true;
    } catch {
      // ส่งคำสั่งให้บอทไม่สำเร็จ ปล่อยจองให้รอบหลังทักแทนได้
      if (dmClaim && typeof storeManager.releaseSimulatedDmNotice === 'function') {
        storeManager.releaseSimulatedDmNotice(dmClaim);
      }
      return false;
    }
  }

  function sendRenewalReminderDm(grant, storeUrl = '') {
    const uid = String(grant?.discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(uid) || !runtime.running || !runtime.child || !runtime.botTag) return false;
    try {
      const expRel = toDiscordTimestamp(grant.expiresAt, 'R');
      const expFull = toDiscordTimestamp(grant.expiresAt, 'f');
      runtime.child.send({
        type: 'send_customer_dm',
        userId: uid,
        embed: {
          color: '#f59e0b',
          title: `⏳ ยศ "${grant.roleTitle || 'VIP'}" ใกล้หมดอายุแล้ว`,
          ref: grant.orderRef || '-',
          statusLabel: expRel ? `หมดอายุ ${expRel}` : `เหลืออีก ~${grant.remainingDays || 3} วัน`,
          price: '-',
          paidAmount: '-',
          description: `ยศ **${grant.roleTitle || 'VIP'}** ในเซิร์ฟเวอร์ของคุณจะหมดอายุ${expFull ? ` ${expFull}` : ` วันที่ ${String(grant.expiresAt || '').slice(0, 10)}`}${expRel ? ` (${expRel})` : ''}`,
          actionUrl: /^https:\/\//.test(String(storeUrl || '')) ? String(storeUrl) : '',
          actionLabel: 'ต่ออายุยศเลย'
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  // DM เตือนแพ็กใกล้หมดอายุ / ใบค้างจ่ายใกล้หมดเวลา จาก lib/renewalReminders.js
  // ปุ่มเดียวพาไปต่ออายุแพ็กเดิมหรือจ่ายใบเดิม ไม่ต้องค้นหาเอง
  // คืน true เฉพาะเมื่อส่งคำสั่งให้บอทได้จริง ชั้นกันซ้ำจะได้ปล่อยจองถ้าส่งพลาด
  function sendShopReminderDm(reminder) {
    const uid = String(reminder?.discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(uid) || !runtime.running || !runtime.child || !runtime.botTag) return false;
    const actionPath = String(reminder?.actionPath || '');
    const actionUrl = actionPath.startsWith('/store') ? `${publicBaseUrl()}${actionPath}` : '';
    const expRel = reminder?.expiresAtMs ? toDiscordTimestamp(new Date(reminder.expiresAtMs).toISOString(), 'R') : '';
    try {
      runtime.child.send({
        type: 'send_customer_dm',
        userId: uid,
        embed: {
          color: '#f59e0b',
          title: String(reminder.titleTh || 'แจ้งเตือนจากร้าน meovv').slice(0, 240),
          ref: reminder.orderRef || '-',
          statusLabel: expRel ? `หมดเวลา ${expRel}` : 'กดปุ่มด้านล่างทำต่อได้เลย',
          price: '-',
          paidAmount: '-',
          description: String(reminder.bodyTh || '').slice(0, 3500),
          actionUrl,
          actionLabel: String(reminder.actionLabelTh || 'ทำต่อเลย').slice(0, 80)
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  function sendRestockAlertDm(discordUserId, product, storeUrl = '') {
    const uid = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(uid) || !runtime.running || !runtime.child || !runtime.botTag) return false;
    try {
      runtime.child.send({
        type: 'send_customer_dm',
        userId: uid,
        embed: {
          title: `🔔 สินค้า "${product?.title || 'สินค้าในร้าน'}" เติมสต็อกแล้ว!`,
          ref: product?.id || '-',
          statusLabel: `พร้อมส่ง ${Array.isArray(product?.items) ? product.items.length : ''} ชิ้น`,
          price: Number(product?.price || 0),
          paidAmount: '-',
          description: `สินค้าที่คุณกดแจ้งเตือนไว้เติมสต็อกเข้าหน้าร้านแล้ว!${storeUrl ? `\nรีบสั่งซื้อได้เลยที่: ${storeUrl}` : ''}`
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  function grantDiscordRole(userId, roleId, reason = '', guildId = '') {
    const cleanUser = String(userId || '').trim();
    const cleanRole = String(roleId || '').trim();
    const cleanGuild = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanUser) || !/^\d{15,22}$/.test(cleanRole)) {
      return { ok: false, reason: 'ข้อมูล Discord User ID หรือ Role ID ไม่ถูกต้อง' };
    }
    if (!runtime.running || !runtime.child || !runtime.botTag) {
      pushLog('warn', `รอเปิดบอทเพื่อมอบยศ ${cleanRole} ให้ผู้ใช้ ${cleanUser}`);
      return { ok: false, reason: 'บอทยังออฟไลน์' };
    }
    try {
      runtime.child.send({
        type: 'grant_role',
        userId: cleanUser,
        roleId: cleanRole,
        guildId: /^\d{15,22}$/.test(cleanGuild) ? cleanGuild : '',
        reason: String(reason || '').slice(0, 120)
      });
      pushLog('info', `ส่งคำสั่งมอบยศ ${cleanRole} → ผู้ใช้ ${cleanUser}${cleanGuild ? ` (เซิร์ฟ ${cleanGuild})` : ''}`);
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: err.message };
    }
  }

  function revokeDiscordRole(userId, roleId, guildId, reason = 'VIP Role Expired') {
    const cleanUser = String(userId || '').trim();
    const cleanRole = String(roleId || '').trim();
    const cleanGuild = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanUser) || !/^\d{15,22}$/.test(cleanRole) || !/^\d{15,22}$/.test(cleanGuild)) {
      return { ok: false };
    }
    if (!runtime.running || !runtime.child || !runtime.botTag) {
      return { ok: false };
    }
    try {
      runtime.child.send({
        type: 'revoke_role',
        userId: cleanUser,
        roleId: cleanRole,
        guildId: cleanGuild,
        reason: String(reason || '').slice(0, 120)
      });
      pushLog('info', `ถอดยศหมดอายุ ${cleanRole} ← ผู้ใช้ ${cleanUser} (เซิร์ฟ ${cleanGuild})`);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }

  // โพสต์การ์ดจากเว็บ/ตั้งเวลาต้องระบุ guild เสมอ เพื่อให้บอทเช็กว่าห้องอยู่ใน
  // guild นั้นจริง (กัน cross-guild) ยกเว้นข้อความภายในระบบ (internalTrusted)
  // ที่ host ส่งเองไปยังห้องแอดมินตาม config เท่านั้น
  async function sendEmbedToChannel(channelId, embeds, buttons = [], editMessageId = '', guildId = '', opts = {}) {
    const cleanGuild = /^\d{15,22}$/.test(String(guildId || '').trim()) ? String(guildId).trim() : '';
    // ข้อความแจ้งเตือนภายในไปยังห้องแอดมินตาม config ถือเป็น internal
    // (เช่น เตือนสต็อก/รายงานยอดขาย) แต่ปุ่มแจกยศยังถูกตรวจฝั่งบอทเสมอ
    let adminChannelId = '';
    try {
      adminChannelId = String(storeManager.readBotConfigRaw()?.Channel_Order_Admin || '').replace(/[^0-9]/g, '');
    } catch {}
    const internalTrusted = Boolean(opts.internalTrusted)
      || (!cleanGuild && adminChannelId && String(channelId || '').replace(/[^0-9]/g, '') === adminChannelId);
    if (!cleanGuild && !internalTrusted) {
      return { ok: false, error: 'เลือกเซิร์ฟปลายทางก่อนโพสต์การ์ด' };
    }
    return callBotRpc('send_studio_embed', { channelId, guildId: cleanGuild, embeds, buttons, editMessageId, internalTrusted }, 10000);
  }

  async function announceWeeklySeason(channelId, season, storeUrl = '') {
    const cleanCh = String(channelId || '').replace(/[^0-9]/g, '');
    if (!/^\d{15,22}$/.test(cleanCh)) return { ok: false, error: 'ไม่มีห้องประกาศซีซัน' };
    const embed = formatWeeklyChampionEmbed(season);
    if (!embed) return { ok: false, error: 'ยังไม่มีผู้เล่นในซีซันนี้' };
    const buttons = /^https?:\/\//i.test(String(storeUrl || ''))
      ? [{ label: 'ไปเล่นมินิเกมเก็บแต้ม', url: storeUrl }]
      : [];
    return sendEmbedToChannel(cleanCh, [embed], buttons, '', '', { internalTrusted: true });
  }

  async function sendRoleShopPanel(guildId, channelId) {
    const cleanGuild = String(guildId || '').trim();
    const cleanChannel = String(channelId || '').replace(/[^0-9]/g, '');
    if (!/^\d{15,22}$/.test(cleanGuild) || !/^\d{15,22}$/.test(cleanChannel)) {
      return { ok: false, error: 'เลือกเซิร์ฟกับห้องแชทปลายทางให้ถูกหน่อย' };
    }
    const settings = storeManager.getGuildSettings(cleanGuild);
    return callBotRpc('send_role_shop_panel', { guildId: cleanGuild, channelId: cleanChannel, settings }, 10000);
  }

  // บันทึกยศขายบนเว็บแล้วรีเฟรชแผงร้านเดิมใน Discord ให้ตรงทันที
  // บอทออฟไลน์หรือยังไม่มีแผงเดิมก็ไม่ถือว่าบันทึกพัง แค่รายงานตรง ๆ
  async function refreshRoleShopPanel(guildId, settings = null) {
    const cleanGuild = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanGuild)) {
      return { ok: false, refreshed: false, error: 'เลือกเซิร์ฟให้ถูกหน่อย' };
    }
    if (!runtime.running || !runtime.child || !runtime.botTag) {
      return { ok: false, refreshed: false, error: 'บอทยังออฟไลน์ แผงร้านจะซิงก์เมื่อบอทกลับมาออนไลน์และกดส่งแผงอีกครั้ง' };
    }
    const current = settings || storeManager.getGuildSettings(cleanGuild);
    const result = await callBotRpc(
      'refresh_role_shop_panel',
      { guildId: cleanGuild, settings: current },
      15000
    );
    return { refreshed: false, ...result };
  }

  async function ensureAdminAlertChannel(guildId, reason = 'host') {
    const cleanGuild = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanGuild)) return { ok: false, error: 'เลือกเซิร์ฟก่อนตั้งห้องแจ้งเตือนแอดมิน' };
    if (!runtime.running || !runtime.child) return { ok: false, error: 'บอทยังออฟไลน์ ตั้งห้องแจ้งเตือนแอดมินอัตโนมัติไม่ได้' };
    return callBotRpc('ensure_admin_alert_channel', { guildId: cleanGuild, reason }, 15000);
  }

  async function closeTicketChannel(channelId, actorTag = 'Studio Admin', guildId = '') {
    const cleanCh = String(channelId || '').replace(/[^0-9]/g, '');
    const cleanGuild = /^\d{15,22}$/.test(String(guildId || '').trim()) ? String(guildId).trim() : '';
    if (!/^\d{15,22}$/.test(cleanCh)) return { ok: false, error: 'Channel ID ไม่ถูกต้อง' };
    if (!cleanGuild) return { ok: false, error: 'บอกเซิร์ฟของ Ticket ก่อนปิดห้อง' };
    // ปฏิเสธ Ticket ที่ไม่รู้จัก / อยู่คนละ guild กับที่สั่งปิด (กัน cross-guild)
    const knownTicket = typeof storeManager.getTicketByChannelId === 'function'
      ? storeManager.getTicketByChannelId(cleanCh)
      : null;
    if (!knownTicket) return { ok: false, error: 'ไม่พบ Ticket นี้ในระบบ (ปฏิเสธ Ticket ที่ไม่รู้จัก)' };
    if (String(knownTicket.guildId || '') !== cleanGuild) {
      return { ok: false, error: 'Ticket นี้ไม่ได้อยู่ในเซิร์ฟเวอร์ที่เลือก' };
    }
    if (runtime.running && runtime.botTag) {
      const res = await callBotRpc('close_ticket', { channelId: cleanCh, guildId: cleanGuild, actorTag }, 12000);
      if (res.ok) {
        storeManager.recordTicketClosed(cleanCh, {
          transcript: res.transcript,
          closedBy: res.closedBy || actorTag
        });
        pushLog('info', `ปิด Ticket #${cleanCh} ผ่านแดชบอร์ด (${actorTag})${res.deleted ? ' · ลบห้อง Discord แล้ว' : ''}`);
        return res;
      }
      return res;
    }
    storeManager.recordTicketClosed(cleanCh, { closedBy: actorTag });
    pushLog('info', `บันทึกสถานะปิด Ticket #${cleanCh} แล้ว (บอทออฟไลน์ — ยังไม่ได้ลบห้องบน Discord)`);
    return { ok: true, deleted: false, localOnly: true };
  }

  // เลิกทำปิด Ticket คืนจริง: claim แถวก่อน (กันสร้างห้องซ้ำแข่งกัน) แล้วให้บอท
  // ใช้ห้องเดิมถ้ายังอยู่ หรือสร้างห้องใหม่พร้อมสรุป transcript เดิม
  // บอทออฟไลน์ = คืนสถานะ closed เดิมแล้วตอบตรง ๆ ว่าเปิดกลับไม่ได้ตอนนี้
  // (ไม่แกล้งคืนแค่บนหน้าจอ) กดเลิกทำซ้ำหลังเปิดแล้ว = alreadyOpen ห้องเดิม
  async function reopenTicketChannel(channelId, actorTag = 'Studio Admin', guildId = '') {
    const cleanCh = String(channelId || '').replace(/[^0-9]/g, '');
    const cleanGuild = /^\d{15,22}$/.test(String(guildId || '').trim()) ? String(guildId).trim() : '';
    if (!/^\d{15,22}$/.test(cleanCh)) return { ok: false, error: 'Channel ID ไม่ถูกต้อง' };
    if (!cleanGuild) return { ok: false, error: 'บอกเซิร์ฟของ Ticket ก่อนเปิดห้องใหม่' };
    const knownTicket = typeof storeManager.getTicketForReopen === 'function'
      ? storeManager.getTicketForReopen(cleanCh)
      : null;
    if (!knownTicket) return { ok: false, error: 'ไม่พบ Ticket นี้ในระบบ (ปฏิเสธ Ticket ที่ไม่รู้จัก)' };
    if (String(knownTicket.guildId || '') !== cleanGuild) {
      return { ok: false, error: 'Ticket นี้ไม่ได้อยู่ในเซิร์ฟเวอร์ที่เลือก' };
    }
    const claim = storeManager.claimTicketReopen(cleanCh);
    if (!claim.ok) return claim;
    if (claim.alreadyOpen) {
      return { ok: true, alreadyOpen: true, recreated: false, channelId: claim.ticket.channelId };
    }
    const ticket = claim.ticket;
    if (!runtime.running || !runtime.botTag) {
      storeManager.cancelTicketReopen(cleanCh);
      return { ok: false, error: 'บอทออฟไลน์ สร้างห้อง Ticket กลับไม่ได้ตอนนี้ ลองเลิกทำอีกครั้งเมื่อบอทออนไลน์' };
    }
    const transcriptTail = (ticket.transcript || []).slice(-20)
      .map(m => `${m.authorTag}: ${m.content}`.slice(0, 200));
    const res = await callBotRpc('reopen_ticket', {
      channelId: ticket.channelId,
      guildId: cleanGuild,
      actorTag,
      openerId: ticket.openerId,
      openerTag: ticket.openerTag,
      topic: ticket.topic,
      transcriptTail
    }, 15000);
    if (!res.ok || !res.channelId) {
      storeManager.cancelTicketReopen(cleanCh);
      return { ok: false, error: res.error || 'เปิด Ticket กลับไม่สำเร็จ' };
    }
    let reopened;
    try {
      reopened = storeManager.completeTicketReopen(cleanCh, res.channelId);
    } catch (err) {
      storeManager.cancelTicketReopen(cleanCh);
      return { ok: false, error: `สร้างห้องแล้วแต่บันทึก Ticket ไม่สำเร็จ: ${err.message}` };
    }
    pushLog('info', `เปิด Ticket กลับ #${res.channelId} ผ่านแดชบอร์ด (${actorTag})${res.recreated ? ' · สร้างห้องใหม่แทนห้องที่ลบไป' : ' · ใช้ห้องเดิม'}`);
    return {
      ok: true, alreadyOpen: false, recreated: Boolean(res.recreated),
      channelId: res.channelId, ticket: reopened
    };
  }

  // ห้องส่งมอบส่วนตัวต่อออเดอร์: ส่งงานให้บอทเปิดห้อง/ส่งคีย์ คืนผลจริงกลับมา
  // คีย์เดินทางในข้อความ IPC ไปห้องส่วนตัวเท่านั้น ไม่เก็บลงคิวงานหรือ log
  async function deliveryRoomAction(action, order, guildId = '') {
    const cleanGuild = /^\d{15,22}$/.test(String(guildId || order?.guildId || order?.items?.[0]?.guildId || ''))
      ? String(guildId || order?.guildId || order?.items?.[0]?.guildId) : '';
    if (!cleanGuild) return { ok: false, error: 'ออเดอร์นี้ยังไม่รู้เซิร์ฟเวอร์ที่จะเปิดห้องส่งของ' };
    if (!order?.ref) return { ok: false, error: 'ไม่รู้เลขออเดอร์' };
    const settings = storeManager.getGuildSettings ? storeManager.getGuildSettings(cleanGuild) : {};
    return callBotRpc('delivery_room_action', {
      action,
      guildId: cleanGuild,
      staffRoleId: settings?.staffRoleId || '',
      categoryId: settings?.ticketCategoryId || '',
      order: {
        ref: order.ref, title: order.title || '', discordUserId: order.discordUserId || '',
        giftDiscordId: order.giftDiscordId || '',
        deliveredItem: action === 'key_send' ? (order.deliveredItem || '') : ''
      }
    }, 30000);
  }

  return {
    runtime,
    deliveryRoomAction,
    hasBotToken,
    getXmApiKey,
    start,
    stop,
    retry,
    getBotStatus,
    getRuntimeIdentity,
    checkCanonicalOnce,
    bootAutoStart,
    inspectGuildResources,
    inspectGuildHealth,
    backupGuildToBlueprint,
    startDeployBlueprintJob,
    deleteGuildItems,
    guildCleanupSnapshot,
    guildCleanupDelete,
    guildCleanupTestResource,
    searchGuildMembers,
    getDeployJob,
    sendWelcomeTest,
    applyGuildBranding,
    getStatusSnapshot,
    notifyWebOrder,
    notifyWarrantyClaim,
    sendCustomerOrderDm,
    sendRenewalReminderDm,
    sendShopReminderDm,
    sendRestockAlertDm,
    grantDiscordRole,
    revokeDiscordRole,
    sendEmbedToChannel,
    announceWeeklySeason,
    sendRoleShopPanel,
    refreshRoleShopPanel,
    ensureAdminAlertChannel,
    closeTicketChannel,
    reopenTicketChannel,
    setAiQuotaManager,
    setMeovvAiService,
    setAntiRaidService,
    setAiSupportService,
    setOrderFinalizer
  };
}
