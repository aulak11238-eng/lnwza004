// antiRaid.js — Anti-Raid + Honeypot + Analytics เชิงรุก (รอบ 6 ส่วน B)

import { createHash } from 'node:crypto';
import { analyzeMessage } from './moderationCopilot.js';

const clean = (v, max = 1000) => String(v ?? '').trim().slice(0, max);
const DISCORD_ID_RE = /^\d{15,22}$/;
const INVITE_RE = /(discord\.gg\/|discord\.com\/invite\/|discordapp\.com\/invite\/)/i;
const LINK_RE = /https?:\/\/\S+/gi;

// รูปแบบหลอกลวงทั่วไป (เสริมจาก moderationCopilot เน้นลิงก์/คำชวนแบบ raid)
const RAID_SCAM_PATTERNS = [
  { code: 'free_gift_link', re: /(free|แจก|ฟรี|รับฟรี).{0,25}(nitro|ไนโตร|gift|ของขวัญ|steam|robux|v-?bucks).{0,40}(https?:\/\/|bit\.ly|tinyurl|discord\.gg)/i, points: 45, labelTh: 'ชวนรับของฟรีพร้อมลิงก์ (รูปแบบหลอกลวงที่พบบ่อย)' },
  { code: 'fake_login_link', re: /(login|ล็อกอิน|เข้าสู่ระบบ|ยืนยันตัวตน|verify).{0,30}(https?:\/\/\S*(login|verify|auth|gift|free|claim)\S*)/i, points: 45, labelTh: 'ลิงก์ให้ล็อกอิน/ยืนยันตัวตน (เสี่ยงฟิชชิง)' },
  { code: 'claim_reward_scam', re: /(claim|กดรับ|รับรางวัล|แจกรางวัล).{0,30}(https?:\/\/|bit\.ly|tinyurl)/i, points: 35, labelTh: 'ชวนกดลิงก์รับรางวัล' }
];

export const ANTIRAID_ACTIONS = Object.freeze([
  'none', 'watch', 'timeout_recommended', 'alert_admin'
]);
export const ANTIRAID_DEFAULTS = Object.freeze({
  alertThreshold: 5, // เหตุการณ์เสี่ยงสูงในหน้าต่างเวลา ถึงเกณฑ์แจ้งเตือนเชิงรุก
  windowMinutes: 10,
  highRiskScore: 50
});
const DUPLICATE_WINDOW_MS = 5 * 60 * 1000;
const JOIN_BURST_WINDOW_MS = 10 * 60 * 1000;

export function hashContent(content) {
  const normalized = String(content ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  return normalized ? createHash('sha256').update(normalized).digest('hex') : '';
}

// บุคลิกแมว meovv: น่ารักแต่ชัดว่าเกิดอะไรและต้องทำอะไรต่อ
export function catWarningMessage(action, reasonsTh = []) {
  const reasonText = reasonsTh.length ? ` (${reasonsTh[0]})` : '';
  if (action === 'alert_admin') {
    return `เมี้ยว! 🐱 น้องแมวเจอพฤติกรรมเสี่ยงสูง${reasonText} แจ้งพี่แอดมินให้มาตรวจด่วนแล้วค่ะ ใครเห็นลิงก์แปลก ๆ อย่าเพิ่งกดนะคะ 🐾`;
  }
  if (action === 'timeout_recommended') {
    return `เมี้ยว~ 🐱 ข้อความนี้ดูเสี่ยง${reasonText} น้องแมวเสนอให้พี่แอดมินพักการส่งข้อความชั่วคราวก่อนค่ะ รอพี่ ๆ ตรวจสักครู่นะคะ 🐾`;
  }
  if (action === 'watch') {
    return `เมี้ยว~ 🐱 น้องแมวขอจับตาดูสักพักนะคะ${reasonText} เล่นกันดี ๆ ไม่ส่งลิงก์ชวน/ของฟรีแปลก ๆ น้า 🐾`;
  }
  return '';
}

function actionFromScore(score) {
  if (score >= 75) return 'alert_admin';
  if (score >= 50) return 'timeout_recommended';
  if (score >= 20) return 'watch';
  return 'none';
}

function accountAgeMs(input, nowMs) {
  if (Number.isFinite(Number(input.accountCreatedAtMs)) && Number(input.accountCreatedAtMs) > 0) {
    return Math.max(0, nowMs - Number(input.accountCreatedAtMs));
  }
  if (input.accountAgeDays !== undefined && input.accountAgeDays !== null
    && Number.isFinite(Number(input.accountAgeDays))) {
    return Math.max(0, Number(input.accountAgeDays)) * 86400000;
  }
  return null; // ไม่ทราบอายุ = ไม่ตีว่าเป็นบัญชีใหม่ (กัน false positive)
}

export function createAntiRaid(db, { now = Date.now } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createAntiRaid ต้องได้รับ db (node:sqlite)');
  db.exec(`
    CREATE TABLE IF NOT EXISTS antiraid_config (
      guild_id TEXT PRIMARY KEY,
      honeypot_channel_ids_json TEXT NOT NULL DEFAULT '[]',
      alert_threshold INTEGER NOT NULL DEFAULT ${ANTIRAID_DEFAULTS.alertThreshold},
      window_minutes INTEGER NOT NULL DEFAULT ${ANTIRAID_DEFAULTS.windowMinutes},
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS antiraid_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL DEFAULT '',
      event_type TEXT NOT NULL,
      channel_id TEXT NOT NULL DEFAULT '',
      risk_score INTEGER NOT NULL DEFAULT 0,
      action TEXT NOT NULL DEFAULT 'none',
      signals_json TEXT NOT NULL DEFAULT '[]',
      content_hash TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_antiraid_events_guild
      ON antiraid_events(guild_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_antiraid_events_user_hash
      ON antiraid_events(guild_id, user_id, content_hash, created_at);
  `);
  const iso = (ms) => new Date(ms).toISOString();

  function getConfig(guildId) {
    const guild = clean(guildId, 30);
    const row = guild
      ? db.prepare('SELECT * FROM antiraid_config WHERE guild_id = ?').get(guild)
      : null;
    let honeypotChannelIds = [];
    try { honeypotChannelIds = JSON.parse(row?.honeypot_channel_ids_json || '[]'); } catch {}
    return {
      guildId: guild,
      honeypotChannelIds: Array.isArray(honeypotChannelIds) ? honeypotChannelIds : [],
      alertThreshold: row?.alert_threshold ?? ANTIRAID_DEFAULTS.alertThreshold,
      windowMinutes: row?.window_minutes ?? ANTIRAID_DEFAULTS.windowMinutes,
      enabled: row ? row.enabled === 1 : true,
      configured: Boolean(row)
    };
  }

  /**
   * ตั้งค่า honeypot ต่อเซิร์ฟเวอร์: { guildId, honeypotChannelIds, alertThreshold?, windowMinutes?, enabled? }
   * ห้อง honeypot คือห้องล่อที่สมาชิกปกติไม่ควรโพสต์ (เช่น ห้องซ่อนที่บอทสแปมชอบยิง)
   */
  function setConfig({ guildId = '', honeypotChannelIds, alertThreshold, windowMinutes, enabled } = {}) {
    const guild = clean(guildId, 30);
    if (!guild) return { ok: false, code: 'guild_required', reasonTh: 'ต้องระบุเซิร์ฟเวอร์ (guildId)' };
    const current = getConfig(guild);
    let channels = current.honeypotChannelIds;
    if (honeypotChannelIds !== undefined) {
      if (!Array.isArray(honeypotChannelIds)) {
        return { ok: false, code: 'channels_invalid', reasonTh: 'honeypotChannelIds ต้องเป็น array ของไอดีห้อง' };
      }
      channels = [...new Set(honeypotChannelIds.map(id => clean(id, 30)).filter(Boolean))];
      const invalid = channels.filter(id => !DISCORD_ID_RE.test(id));
      if (invalid.length) {
        return { ok: false, code: 'channel_id_invalid', reasonTh: `ไอดีห้องไม่ถูกต้อง: ${invalid.join(', ')}` };
      }
      if (channels.length > 20) {
        return { ok: false, code: 'too_many_channels', reasonTh: 'ห้อง honeypot ได้สูงสุด 20 ห้องต่อเซิร์ฟเวอร์' };
      }
    }
    const threshold = alertThreshold === undefined
      ? current.alertThreshold
      : Math.min(100, Math.max(1, Math.floor(Number(alertThreshold) || 0)));
    if (alertThreshold !== undefined && !threshold) {
      return { ok: false, code: 'threshold_invalid', reasonTh: 'alertThreshold ต้องเป็นจำนวนเต็ม 1-100' };
    }
    const windowMin = windowMinutes === undefined
      ? current.windowMinutes
      : Math.min(1440, Math.max(1, Math.floor(Number(windowMinutes) || 0)));
    if (windowMinutes !== undefined && !windowMin) {
      return { ok: false, code: 'window_invalid', reasonTh: 'windowMinutes ต้องเป็นจำนวนเต็ม 1-1440' };
    }
    const enabledFlag = enabled === undefined ? current.enabled : Boolean(enabled);
    db.prepare(`INSERT INTO antiraid_config
        (guild_id, honeypot_channel_ids_json, alert_threshold, window_minutes, enabled, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(guild_id) DO UPDATE SET
        honeypot_channel_ids_json = excluded.honeypot_channel_ids_json,
        alert_threshold = excluded.alert_threshold,
        window_minutes = excluded.window_minutes,
        enabled = excluded.enabled,
        updated_at = excluded.updated_at`)
      .run(guild, JSON.stringify(channels), threshold, windowMin, enabledFlag ? 1 : 0, iso(now()));
    return { ok: true, config: getConfig(guild) };
  }

  function recordEvent({ guild, userId, eventType, channelId, score, action, signals, contentHash, summary, atMs }) {
    const inserted = db.prepare(`INSERT INTO antiraid_events
      (guild_id, user_id, event_type, channel_id, risk_score, action, signals_json, content_hash, summary, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(guild, userId, eventType, channelId, score, action,
        JSON.stringify(signals.map(s => s.code)), contentHash, summary, iso(atMs));
    return Number(inserted.lastInsertRowid);
  }

  // แจ้งเตือนเชิงรุก: เหตุการณ์เสี่ยงสูงในหน้าต่างเวลาเกิน threshold หรือยัง
  // คืน alert object ให้ parent ส่งเอง (โมดูลไม่ส่งข้อความ) พร้อม dedupeKey กันแจ้งซ้ำ
  function checkAlert(guild, atMs) {
    const config = getConfig(guild);
    if (!config.enabled) return null;
    const sinceIso = iso(atMs - config.windowMinutes * 60000);
    const rows = db.prepare(`SELECT signals_json, risk_score FROM antiraid_events
      WHERE guild_id = ? AND created_at >= ? AND risk_score >= ?`)
      .all(guild, sinceIso, ANTIRAID_DEFAULTS.highRiskScore);
    if (rows.length < config.alertThreshold) return null;
    const signalCounts = {};
    for (const row of rows) {
      let codes = [];
      try { codes = JSON.parse(row.signals_json || '[]'); } catch {}
      for (const code of codes) signalCounts[code] = (signalCounts[code] || 0) + 1;
    }
    const topSignals = Object.entries(signalCounts)
      .sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([code, count]) => ({ code, count }));
    const bucket = Math.floor(atMs / (config.windowMinutes * 60000));
    return {
      shouldAlert: true,
      guildId: guild,
      highRiskEvents: rows.length,
      threshold: config.alertThreshold,
      windowMinutes: config.windowMinutes,
      maxRiskScore: Math.max(...rows.map(r => r.risk_score)),
      topSignals,
      dedupeKey: `antiraid:${guild}:${bucket}`,
      messageTh: `เมี้ยว! 🐱 น้องแมวเห็นเหตุการณ์เสี่ยงสูง ${rows.length} ครั้งใน ${config.windowMinutes} นาที อาจมี raid/สแปมกำลังเข้ามาค่ะ พี่แอดมินช่วยมาตรวจด่วนนะคะ น้องแมวไม่แบนใครเองค่ะ 🐾`
    };
  }

  // enforcement คือส่วนที่บอทลงมือได้เลยโดยไม่ต้องรอแอดมิน (ลบข้อความแท็กหมู่
  // ที่ไม่มีสิทธิ์ + เตือนสั้น ๆ + บันทึก log) ส่วนโทษหนักกว่านั้นยังเป็นแค่
  // คำแนะนำเสมอ autoExecutable จึงยังเป็น false และไม่มีแบน/เตะเองเด็ดขาด
  const NO_ENFORCEMENT = Object.freeze({
    deleteMessage: false, warn: false, log: false, alertAdmin: false, reasonTh: ''
  });

  function finish({ guild, userId, eventType, channelId, signals, contentHash, summary, atMs, protectedAuthor, enforcement, warningOverrideTh }) {
    let score = Math.min(100, signals.reduce((sum, s) => sum + s.points, 0));
    let action = actionFromScore(score);
    if (protectedAuthor && action !== 'none') {
      // แอดมิน/บอท: ไม่เสนอโทษ แจ้งให้เจ้าของตรวจกันเอง (เช่น ลองใช้ห้อง honeypot)
      action = 'watch';
      signals.push({ code: 'protected_author', points: 0, labelTh: 'ผู้ส่งเป็นแอดมิน/บอท ไม่เสนอโทษ ให้เจ้าของตรวจเอง' });
    }
    const eventId = recordEvent({
      guild, userId, eventType, channelId, score, action, signals, contentHash, summary, atMs
    });
    const reasonsTh = signals.filter(s => s.points > 0).map(s => s.labelTh);
    return {
      ok: true, eventId, guildId: guild, userId, eventType,
      riskScore: score, action, signals, reasonsTh,
      suggestedTimeoutMinutes: action === 'timeout_recommended' ? 10
        : action === 'alert_admin' ? 60 : 0,
      requiresApproval: action === 'timeout_recommended' || action === 'alert_admin',
      autoExecutable: false,
      banSuggested: false,
      enforcement: enforcement || NO_ENFORCEMENT,
      warningMessageTh: warningOverrideTh !== undefined
        ? warningOverrideTh
        : catWarningMessage(action, reasonsTh),
      alert: checkAlert(guild, atMs)
    };
  }

  /**
   * ตรวจสมาชิกเข้าใหม่: { guildId, userId, accountCreatedAtMs | accountAgeDays,
   *   username?, hasAvatar?, isBot?, nowMs? }
   * จับบัญชีใหม่มาก + ชื่อชวนของฟรี/ลิงก์เชิญ + คนเข้าเป็นกลุ่มก้อน (raid burst)
   */
  function evaluateJoin(input = {}) {
    const guild = clean(input.guildId, 30);
    if (!guild) return { ok: false, code: 'guild_required', reasonTh: 'ต้องระบุเซิร์ฟเวอร์ (guildId)' };
    const atMs = Number(input.nowMs) || now();
    const userId = clean(input.userId, 30);
    const signals = [];
    const add = (code, points, labelTh) => signals.push({ code, points, labelTh });

    const ageMs = accountAgeMs(input, atMs);
    if (ageMs !== null) {
      if (ageMs < 3600000) add('account_under_1h', 45, 'บัญชีเพิ่งสร้างไม่ถึง 1 ชั่วโมง');
      else if (ageMs < 86400000) add('account_under_1d', 30, 'บัญชีอายุไม่ถึง 1 วัน');
      else if (ageMs < 3 * 86400000) add('account_under_3d', 15, 'บัญชีอายุไม่ถึง 3 วัน');
      else if (ageMs < 7 * 86400000) add('account_under_7d', 8, 'บัญชีอายุไม่ถึง 7 วัน');
    }
    if (input.hasAvatar === false) add('no_avatar', 10, 'ไม่มีรูปโปรไฟล์');
    const username = clean(input.username, 60);
    if (/(free|nitro|gift|steam|แจก|ฟรี|รับรางวัล)/i.test(username)) {
      add('suspicious_username', 20, 'ชื่อผู้ใช้มีคำชวนของฟรี/รางวัล');
    }
    if (INVITE_RE.test(username)) add('invite_in_username', 25, 'ชื่อผู้ใช้มีลิงก์เชิญเซิร์ฟอื่น');

    // raid burst: นับ join ที่บันทึกไว้ในหน้าต่างเวลา (รวมรอบนี้)
    const recentJoins = db.prepare(`SELECT COUNT(*) AS n FROM antiraid_events
      WHERE guild_id = ? AND event_type = 'join' AND created_at >= ?`)
      .get(guild, iso(atMs - JOIN_BURST_WINDOW_MS)).n;
    if (recentJoins + 1 >= 10) add('join_burst_large', 40, `สมาชิกเข้า ${recentJoins + 1} คนใน 10 นาที (กลุ่มก้อนใหญ่)`);
    else if (recentJoins + 1 >= 5) add('join_burst', 25, `สมาชิกเข้า ${recentJoins + 1} คนใน 10 นาที`);

    return finish({
      guild, userId, eventType: 'join', channelId: '', signals,
      contentHash: '', summary: `ageMs=${ageMs === null ? 'unknown' : ageMs}`,
      atMs, protectedAuthor: Boolean(input.isBot)
    });
  }

  /**
   * ตรวจข้อความ: { guildId, userId, channelId, content, accountCreatedAtMs |
   *   accountAgeDays, mentionCount?, isAdmin?, isBot?, settings? (automod เดิม), nowMs?,
   *   mentionsEveryone?, canMentionEveryone?, isGuildOwner? }
   * ใช้ moderationCopilot เป็นฐาน (scam/แท็กหมู่/ลิงก์/บัญชีใหม่) แล้วเสริม
   * honeypot + ลิงก์เชิญ + ข้อความซ้ำข้ามห้อง/ซ้ำถี่ ซึ่งเป็นสัญญาณ raid โดยเฉพาะ
   *
   * แท็กหมู่ (@everyone/@here) ตัดสินแยกจากคะแนนเสี่ยง เพราะรอคะแนนถึงเกณฑ์
   * อย่างเดียวข้อความจะไม่ถูกลบเลย (เจอจริงตอนใช้งานจริง) กติกาคือ:
   * - เจ้าของเซิร์ฟเวอร์/ทีมงาน/บอท: ไม่แตะเลย
   * - มีสิทธิ์แท็กหมู่ตามยศแต่ไม่ใช่ทีมงาน: ไม่ลบ ไม่เตือนในห้อง บันทึก log อย่างเดียว
   *   (ยศประกาศที่เซิร์ฟเวอร์ตั้งใจให้ใช้ ต้องประกาศได้)
   * - ไม่มีสิทธิ์แท็กหมู่: ลบ + เตือนสั้น ๆ + บันทึก log ทันที ไม่แบน/เตะเอง
   *   ถ้าแท็กซ้ำใน 10 นาทีหรือเป็นบัญชีใหม่ จะแจ้งทีมงานเพิ่มด้วย
   * ผู้เรียกที่ไม่ส่ง mentionsEveryone มา จะเดาจากเนื้อความแทน และถ้าไม่ส่ง
   * canMentionEveryone/isGuildOwner มา จะถือว่าไม่มีสิทธิ์/ไม่ใช่เจ้าของ
   * (ชั้นบอทกันทีมงานกับเจ้าของไว้ก่อนส่งมาอยู่แล้ว)
   */
  function evaluateMessage(input = {}) {
    const guild = clean(input.guildId, 30);
    if (!guild) return { ok: false, code: 'guild_required', reasonTh: 'ต้องระบุเซิร์ฟเวอร์ (guildId)' };
    const atMs = Number(input.nowMs) || now();
    const userId = clean(input.userId, 30);
    const channelId = clean(input.channelId, 30);
    const content = clean(input.content, 4000);
    const config = getConfig(guild);
    const signals = [];
    const add = (code, points, labelTh) => signals.push({ code, points, labelTh });
    const ageMs = accountAgeMs(input, atMs);
    const isNewAccount = ageMs !== null && ageMs < 3 * 86400000;
    const mentionsEveryone = input.mentionsEveryone !== undefined
      ? Boolean(input.mentionsEveryone)
      : /@everyone|@here/i.test(content);
    const canMentionEveryone = Boolean(input.canMentionEveryone);
    const isGuildOwner = Boolean(input.isGuildOwner);
    const protectedAuthor = Boolean(input.isAdmin || input.isBot || isGuildOwner);
    // แท็กหมู่แบบมีสิทธิ์ (เจ้าของ/ทีมงาน/บอท/ยศที่ให้สิทธิ์) ไม่นับเป็นสัญญาณเสี่ยง
    const massPingPermitted = mentionsEveryone && (protectedAuthor || canMentionEveryone);

    if (config.enabled && channelId && config.honeypotChannelIds.includes(channelId)) {
      add('honeypot_post', 60, 'โพสต์ในห้อง honeypot (ห้องล่อที่สมาชิกปกติไม่ควรโพสต์)');
    }

    // ฐานจาก moderationCopilot: ไม่เอาสัญญาณ personal_data_leak มาคิด raid
    const copilot = analyzeMessage({
      content,
      authorId: userId,
      authorAccountAgeDays: ageMs === null ? undefined : ageMs / 86400000,
      mentionCount: input.mentionCount,
      settings: input.settings || {},
      nowMs: atMs
    });
    const copilotCodes = new Set();
    for (const signal of copilot.signals) {
      if (signal.code === 'personal_data_leak') continue;
      if (signal.code === 'mass_ping' && massPingPermitted) continue;
      copilotCodes.add(signal.code);
      add(signal.code, signal.points, signal.labelTh);
    }

    for (const pattern of RAID_SCAM_PATTERNS) {
      if (pattern.re.test(content) && !copilotCodes.has('free_nitro_scam')) {
        add(pattern.code, pattern.points, pattern.labelTh);
      }
    }

    const hasInvite = INVITE_RE.test(content);
    const links = content.match(LINK_RE) || [];
    if (hasInvite && isNewAccount) {
      add('new_account_invite', 35, 'บัญชีใหม่มากส่งลิงก์เชิญเซิร์ฟอื่นทันที');
    } else if (hasInvite && !copilotCodes.has('automod_anti_invite')) {
      add('invite_link', 15, 'ส่งลิงก์เชิญเซิร์ฟอื่น');
    }
    if (links.length >= 1 && ageMs !== null && ageMs < 3600000
      && !copilotCodes.has('new_account_link')) {
      add('brand_new_account_link', 25, 'บัญชีอายุไม่ถึงชั่วโมงส่งลิงก์ทันที');
    }

    // ตัดสินแท็กหมู่ให้ชัด บอทจะได้ทำตามได้เลยโดยไม่ต้องรอคะแนนถึงเกณฑ์
    let enforcement = null;
    let warningOverrideTh;
    if (mentionsEveryone && protectedAuthor) {
      enforcement = {
        deleteMessage: false, warn: false, log: false, alertAdmin: false,
        reasonTh: 'เจ้าของเซิร์ฟเวอร์/ทีมงานแท็กหมู่ได้ ไม่แตะข้อความนี้'
      };
      warningOverrideTh = '';
    } else if (mentionsEveryone && canMentionEveryone) {
      add('mass_ping_permitted', 0, 'แท็กหมู่โดยมีสิทธิ์ตามยศที่เซิร์ฟเวอร์ให้');
      enforcement = {
        deleteMessage: false, warn: false, log: true, alertAdmin: false,
        reasonTh: 'มีสิทธิ์แท็กหมู่ตามยศ ไม่ลบข้อความ แต่บันทึกให้ทีมงานเห็น'
      };
      warningOverrideTh = '';
    } else if (mentionsEveryone) {
      // นับครั้งก่อนใน 10 นาทีจากเหตุการณ์ที่บันทึกไว้ (ครั้งนี้ยังไม่ถูกบันทึก)
      const priorMassPings = userId
        ? db.prepare(`SELECT COUNT(*) AS n FROM antiraid_events
            WHERE guild_id = ? AND user_id = ? AND event_type = 'message'
              AND created_at >= ?
              AND (signals_json LIKE '%"mass_ping"%' OR signals_json LIKE '%mass_ping_no_permission%')`)
          .get(guild, userId, iso(atMs - 10 * 60000)).n
        : 0;
      const repeat = priorMassPings >= 1;
      add('mass_ping_no_permission', 15, 'แท็ก @everyone/@here ทั้งที่ไม่มีสิทธิ์แท็กหมู่');
      if (repeat) add('mass_ping_repeat', 25, `แท็กหมู่ซ้ำ ครั้งที่ ${priorMassPings + 1} ใน 10 นาที`);
      if (isNewAccount) add('mass_ping_new_account', 25, 'บัญชีใหม่มากแท็กหมู่ทันที');
      const escalate = repeat || isNewAccount;
      enforcement = {
        deleteMessage: true, warn: true, log: true, alertAdmin: escalate,
        reasonTh: repeat
          ? 'แท็กหมู่ซ้ำทั้งที่ไม่มีสิทธิ์ ลบข้อความและแจ้งทีมงาน'
          : isNewAccount
            ? 'บัญชีใหม่แท็กหมู่ทั้งที่ไม่มีสิทธิ์ ลบข้อความและแจ้งทีมงาน'
            : 'แท็กหมู่ทั้งที่ไม่มีสิทธิ์ ลบข้อความและเตือน'
      };
      warningOverrideTh = escalate
        ? 'เมี้ยว! 🐱 แท็ก @everyone/@here แบบนี้รบกวนทุกคนในเซิร์ฟเวอร์ค่ะ น้องแมวลบข้อความให้แล้วและแจ้งพี่ทีมงานมาตรวจต่อนะคะ อย่าแท็กหมู่ซ้ำน้า 🐾'
        : 'เมี้ยว~ 🐱 ห้องนี้แท็ก @everyone/@here ไม่ได้นะคะ น้องแมวลบข้อความให้แล้ว คุยกันปกติได้เลยค่ะ 🐾';
    }

    // ข้อความซ้ำข้ามห้อง / ซ้ำถี่: เทียบ hash กับเหตุการณ์ล่าสุดของผู้ใช้คนเดิม
    const contentHash = hashContent(content);
    if (contentHash && userId) {
      const recent = db.prepare(`SELECT channel_id FROM antiraid_events
        WHERE guild_id = ? AND user_id = ? AND content_hash = ? AND event_type = 'message'
          AND created_at >= ?`)
        .all(guild, userId, contentHash, iso(atMs - DUPLICATE_WINDOW_MS));
      const otherChannels = new Set(recent.map(r => r.channel_id).filter(id => id && id !== channelId));
      if (otherChannels.size >= 2) {
        add('duplicate_across_channels', 40, `ข้อความเดียวกันถูกส่งซ้ำใน ${otherChannels.size + 1} ห้องภายใน 5 นาที`);
      } else if (otherChannels.size === 1) {
        add('duplicate_other_channel', 25, 'ข้อความเดียวกันถูกส่งซ้ำอีกห้องภายใน 5 นาที');
      } else if (recent.length >= 3) {
        add('duplicate_repeat', 20, `ส่งข้อความเดิมซ้ำ ${recent.length + 1} ครั้งใน 5 นาที`);
      }
    }

    return finish({
      guild, userId, eventType: 'message', channelId, signals, contentHash,
      summary: `len=${content.length} links=${links.length} mentions=${Math.max(0, Math.floor(Number(input.mentionCount) || 0))} invite=${hasInvite ? 1 : 0} everyone=${mentionsEveryone ? 1 : 0}`,
      atMs, protectedAuthor, enforcement, warningOverrideTh
    });
  }

  function analytics({ guildId = '', sinceMs = 0 } = {}) {
    const guild = clean(guildId, 30);
    if (!guild) return { ok: false, code: 'guild_required', reasonTh: 'ต้องระบุเซิร์ฟเวอร์ (guildId)' };
    const sinceIso = iso(Math.max(0, Number(sinceMs) || 0));
    const rows = db.prepare(`SELECT user_id, event_type, action, risk_score, signals_json
      FROM antiraid_events WHERE guild_id = ? AND created_at >= ?`).all(guild, sinceIso);
    const byAction = {};
    const bySignal = {};
    const users = new Map();
    let joins = 0;
    let messages = 0;
    let honeypotHits = 0;
    let scoreSum = 0;
    let maxRiskScore = 0;
    for (const row of rows) {
      byAction[row.action] = (byAction[row.action] || 0) + 1;
      if (row.event_type === 'join') joins += 1;
      if (row.event_type === 'message') messages += 1;
      scoreSum += row.risk_score;
      maxRiskScore = Math.max(maxRiskScore, row.risk_score);
      let codes = [];
      try { codes = JSON.parse(row.signals_json || '[]'); } catch {}
      for (const code of codes) bySignal[code] = (bySignal[code] || 0) + 1;
      if (codes.includes('honeypot_post')) honeypotHits += 1;
      if (row.user_id) {
        const entry = users.get(row.user_id) || { userId: row.user_id, events: 0, maxRiskScore: 0 };
        entry.events += 1;
        entry.maxRiskScore = Math.max(entry.maxRiskScore, row.risk_score);
        users.set(row.user_id, entry);
      }
    }
    return {
      ok: true, guildId: guild,
      totalEvents: rows.length, joins, messages, honeypotHits,
      byAction, bySignal,
      uniqueUsers: users.size,
      avgRiskScore: rows.length ? Math.round((scoreSum / rows.length) * 10) / 10 : 0,
      maxRiskScore,
      highRiskEvents: rows.filter(r => r.risk_score >= ANTIRAID_DEFAULTS.highRiskScore).length,
      topUsers: [...users.values()]
        .sort((a, b) => b.maxRiskScore - a.maxRiskScore || b.events - a.events)
        .slice(0, 10),
      config: getConfig(guild)
    };
  }

  function recentEvents({ guildId = '', limit = 50, minScore = 0 } = {}) {
    const guild = clean(guildId, 30);
    if (!guild) return { ok: false, code: 'guild_required', reasonTh: 'ต้องระบุเซิร์ฟเวอร์ (guildId)' };
    const rows = db.prepare(`SELECT id, user_id, event_type, channel_id, risk_score, action,
        signals_json, summary, created_at
      FROM antiraid_events WHERE guild_id = ? AND risk_score >= ?
      ORDER BY created_at DESC, id DESC LIMIT ?`)
      .all(guild, Math.max(0, Math.floor(Number(minScore) || 0)),
        Math.min(200, Math.max(1, Math.floor(Number(limit) || 50))));
    return {
      ok: true,
      events: rows.map(r => {
        let signals = [];
        try { signals = JSON.parse(r.signals_json || '[]'); } catch {}
        return {
          eventId: r.id, userId: r.user_id, eventType: r.event_type,
          channelId: r.channel_id, riskScore: r.risk_score, action: r.action,
          signals, summary: r.summary, createdAt: r.created_at
        };
      })
    };
  }

  // ลบเหตุการณ์เก่า (hash/สรุปเท่านั้น แต่ก็ไม่เก็บตลอดไป)
  function pruneOldEvents({ olderThanDays = 30 } = {}) {
    const days = Math.min(365, Math.max(1, Math.floor(Number(olderThanDays) || 30)));
    const result = db.prepare('DELETE FROM antiraid_events WHERE created_at < ?')
      .run(iso(now() - days * 86400000));
    return { ok: true, deleted: result.changes, olderThanDays: days };
  }

  return { setConfig, getConfig, evaluateJoin, evaluateMessage, analytics, recentEvents, pruneOldEvents };
}
