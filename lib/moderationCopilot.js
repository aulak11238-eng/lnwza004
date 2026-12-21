// moderationCopilot.js — ผู้ช่วยดูแลชุมชน: วิเคราะห์และ "เสนอ" อย่างเดียว
// (เฟส 4 ส่วน D) ต่อยอด lib/automod.js เดิม ไม่สร้างกฎคู่ขนาน
//
// เส้นแดง:
// - ตัวช่วยตรวจ ไม่มีอำนาจลงมือเอง: ทุกคำแนะนำ autoExecutable=false เสมอ
//   การลบข้อความ/timeout ต้องมีแอดมินอนุมัติก่อนผ่าน approveModerationAction
// - แบน/เตะไม่อยู่ในรายการที่อนุมัติผ่านโมดูลนี้เลย ทำได้แค่ escalate
//   ให้เจ้าของ/แอดมินตัดสินใจและทำเองใน Discord (กันแบนหมู่โดย AI)
// - timeout ที่อนุมัติได้เพดาน 60 นาที คนเดียว เป้าเดียว
//   ห้ามใช้กับแอดมิน/บอท/เจ้าของเซิร์ฟ
// - หลักฐาน (evidence) ถูกปิดบังข้อมูลส่วนตัวด้วย redactSensitive เดิม
//   ก่อนแสดง/ก่อนส่งให้ LLM อธิบาย และไม่เก็บเนื้อหาเต็มเกินจำเป็น
// - คะแนนเป็น ผลคงที่ทุกครั้ง จากสัญญาณที่อธิบายได้ ไม่ให้ LLM ตัดสินโทษ
//   LLM (ถ้ามี) ใช้แค่อธิบายเหตุผลเป็นภาษาไทยจากผล ผลคงที่ทุกครั้ง

import { checkAutoModMessage, checkAntiRaidMember } from './automod.js';
import { redactSensitive } from './aiAgent.js';

const clean = (v, max = 1000) => String(v ?? '').trim().slice(0, max);

// การกระทำที่ copilot เสนอได้ — ban/kick ไม่อยู่ในนี้โดยตั้งใจ
export const COPILOT_ACTIONS = Object.freeze([
  'none', 'monitor', 'warn', 'delete_message', 'timeout', 'escalate_admin'
]);

// การกระทำที่แอดมินอนุมัติผ่านโมดูลนี้ได้ (ที่เหลือทำเองใน Discord)
export const APPROVABLE_ACTIONS = Object.freeze(['warn', 'delete_message', 'timeout']);
export const MAX_TIMEOUT_MINUTES = 60;

const SCAM_PATTERNS = [
  { code: 'free_nitro_scam', re: /(free|แจก|ฟรี).{0,20}(nitro|ไนโตร)/i, labelTh: 'อ้างแจก Nitro ฟรี (รูปแบบหลอกลวงที่พบบ่อย)' },
  { code: 'gift_scam', re: /(steam|discord).{0,20}(gift|ของขวัญ|แจก).{0,30}(https?:\/\/|bit\.ly|tinyurl)/i, labelTh: 'ลิงก์แจกของขวัญปลอม' },
  { code: 'crypto_giveaway_scam', re: /(แจก|giveaway|airdrop).{0,25}(crypto|bitcoin|btc|usdt|เหรียญคริปโต)/i, labelTh: 'อ้างแจกคริปโต/Airdrop' },
  { code: 'credential_phishing', re: /(ยืนยัน|verify|ล็อกอิน|login).{0,30}(รหัสผ่าน|password|token|โทเคน)/i, labelTh: 'ขอรหัสผ่าน/โทเคน (ฟิชชิง)' },
  { code: 'money_double_scam', re: /(โอน|ฝาก).{0,20}(คืน|ได้).{0,15}(สองเท่า|2\s*เท่า|double)/i, labelTh: 'อ้างโอนแล้วได้คืนสองเท่า' }
];

const LINK_RE = /https?:\/\/\S+/gi;

/**
 * วิเคราะห์ข้อความเดียว คืนคำแนะนำพร้อมเหตุผลภาษาไทย
 * input: { content, authorId, authorAccountAgeDays, recentTimestamps,
 *          mentionCount, priorWarnings, isAuthorAdmin, isAuthorBot,
 *          settings (automod เดิม), nowMs }
 */
export function analyzeMessage(input = {}) {
  const content = clean(input.content, 4000);
  const nowMs = Number(input.nowMs) || Date.now();
  const signals = [];
  let score = 0;
  const add = (code, points, labelTh) => { signals.push({ code, points, labelTh }); score += points; };

  // กฎเดิมของเซิร์ฟเวอร์ (anti-invite / คำต้องห้าม / anti-spam)
  const automod = checkAutoModMessage(content, input.settings || {}, input.recentTimestamps || [], nowMs);
  if (automod.violation) add(`automod_${automod.rule}`, 40, automod.reason);

  // ไม่ทราบอายุบัญชี = ไม่ตีว่าเป็นบัญชีใหม่ (กัน false positive)
  const hasAccountAge = input.authorAccountAgeDays !== undefined
    && input.authorAccountAgeDays !== null && input.authorAccountAgeDays !== ''
    && Number.isFinite(Number(input.authorAccountAgeDays));
  const raid = hasAccountAge
    ? checkAntiRaidMember(
      nowMs - Math.max(0, Number(input.authorAccountAgeDays)) * 86400000,
      input.settings || {},
      nowMs
    )
    : { flagged: false, ageDays: 999, minDays: 0 };
  if (raid.flagged) add('new_account', 15, `บัญชีอายุเพียง ${raid.ageDays} วัน (เกณฑ์เซิร์ฟ ${raid.minDays} วัน)`);

  for (const pattern of SCAM_PATTERNS) {
    if (pattern.re.test(content)) add(pattern.code, 50, pattern.labelTh);
  }

  if (/@everyone|@here/i.test(content)) add('mass_ping', 35, 'แท็ก @everyone/@here');
  const mentions = Math.max(0, Math.floor(Number(input.mentionCount) || 0));
  if (mentions >= 6) add('many_mentions', 25, `แท็กสมาชิก ${mentions} คนในข้อความเดียว`);

  const links = content.match(LINK_RE) || [];
  if (links.length >= 4) add('many_links', 20, `ใส่ลิงก์ ${links.length} ลิงก์ในข้อความเดียว`);
  if (links.length >= 1 && raid.flagged) add('new_account_link', 20, 'บัญชีใหม่ส่งลิงก์ทันที');

  const recent = (Array.isArray(input.recentTimestamps) ? input.recentTimestamps : [])
    .filter(t => nowMs - Number(t) <= 10000).length;
  if (recent >= 8) add('burst_spam', 30, `ส่ง ${recent} ข้อความใน 10 วินาที`);

  // ตัวอักษรซ้ำยาวผิดปกติ (สแปมหน้าจอ)
  if (/(.)\1{24,}/u.test(content)) add('char_flood', 10, 'ตัวอักษรซ้ำยาวผิดปกติ');

  const priorWarnings = Math.max(0, Math.floor(Number(input.priorWarnings) || 0));
  if (priorWarnings >= 3 && score > 0) add('repeat_offender', 15, `เคยถูกเตือนแล้ว ${priorWarnings} ครั้ง`);

  // ข้อมูลส่วนตัวหลุดในแชท: เตือนให้ลบ ไม่ใช่โทษหนัก
  const redacted = redactSensitive(content);
  const hasPersonalData = redacted !== content && /\[(ซ่อน|ซ่อนเบอร์|ซ่อนอีเมล)/.test(redacted);
  if (hasPersonalData) add('personal_data_leak', 20, 'ข้อความมีข้อมูลส่วนตัว (เบอร์/อีเมล/เลขบัญชี) ควรลบเพื่อความปลอดภัยของผู้ส่งเอง');

  score = Math.min(100, score);
  let action = 'none';
  if (score >= 80) action = 'escalate_admin';
  else if (score >= 60) action = 'timeout';
  else if (score >= 40) action = 'delete_message';
  else if (score >= 20) action = 'warn';
  else if (score > 0) action = 'monitor';

  // แอดมิน/บอท: ไม่เสนอโทษ ให้คนตรวจกันเอง (กัน copilot ชนทีมงาน)
  const protectedAuthor = Boolean(input.isAuthorAdmin || input.isAuthorBot);
  if (protectedAuthor && action !== 'none') action = 'escalate_admin';

  return {
    action,
    score,
    confidence: score >= 60 ? 'high' : score >= 30 ? 'medium' : 'low',
    signals,
    reasonsTh: signals.map(s => s.labelTh),
    suggestedTimeoutMinutes: action === 'timeout' ? Math.min(MAX_TIMEOUT_MINUTES, score >= 75 ? 60 : 10) : 0,
    requiresApproval: APPROVABLE_ACTIONS.includes(action),
    autoExecutable: false,
    banKickSuggested: false,
    evidenceRedacted: redacted.slice(0, 500),
    authorId: clean(input.authorId, 30),
    noteTh: action === 'escalate_admin'
      ? 'ส่งต่อให้เจ้าของ/แอดมินตัดสินใจเอง ระบบช่วยตรวจไม่แบนหรือเตะให้'
      : action === 'none'
        ? 'ไม่พบสัญญาณผิดกฎ'
        : 'เป็นคำแนะนำเท่านั้น ต้องมีแอดมินอนุมัติก่อนลงมือ'
  };
}

/**
 * คัดกรองหลายข้อความ เรียงเรื่องด่วนก่อน สรุปจำนวนตามคำแนะนำ
 * จำกัด 200 ข้อความต่อรอบ กันใช้เป็นเครื่องมือสแกนหมู่ย้อนหลังเกินจำเป็น
 */
export function triageMessages(messages = []) {
  const rows = (Array.isArray(messages) ? messages : []).slice(0, 200)
    .map((m, i) => ({ index: i, messageId: clean(m?.messageId, 30), ...analyzeMessage(m) }));
  const rank = { escalate_admin: 0, timeout: 1, delete_message: 2, warn: 3, monitor: 4, none: 5 };
  rows.sort((a, b) => rank[a.action] - rank[b.action] || b.score - a.score);
  const counts = {};
  for (const row of rows) counts[row.action] = (counts[row.action] || 0) + 1;
  return {
    total: rows.length,
    counts,
    queue: rows.filter(r => r.action !== 'none'),
    autoExecutable: false,
    summaryTh: rows.length
      ? `ตรวจ ${rows.length} ข้อความ ต้องให้แอดมินดู ${rows.filter(r => r.action === 'escalate_admin').length} เรื่อง, เสนอจัดการหลังอนุมัติ ${rows.filter(r => r.requiresApproval).length} เรื่อง`
      : 'ไม่มีข้อความให้ตรวจ'
  };
}

/**
 * แอดมินอนุมัติคำแนะนำ: คืนคำสั่งที่ executor ฝั่งบอทเอาไปทำได้
 * อนุมัติได้เฉพาะ warn/delete_message/timeout(<=60 นาที) เป้าเดียว
 * ban/kick/แบนหมู่/timeout เกินเพดาน/เป้าเป็นแอดมินหรือบอท = ปฏิเสธ
 */
export function approveModerationAction(recommendation, {
  approvedBy = '', isAdmin = false, action = '', timeoutMinutes,
  targetUserId = '', targetIsAdmin = false, targetIsBot = false,
  messageId = '', nowMs = Date.now(), ttlMs = 10 * 60 * 1000
} = {}) {
  if (!isAdmin) {
    return { ok: false, code: 'admin_required', reason: 'เฉพาะแอดมินเท่านั้นที่อนุมัติการจัดการสมาชิกได้' };
  }
  const chosen = clean(action || recommendation?.action, 40);
  if (['ban', 'kick', 'mass_ban', 'mass_kick'].includes(chosen)) {
    return {
      ok: false, code: 'ban_kick_manual_only',
      reason: 'แบนหรือเตะกดอนุมัติตรงนี้ไม่ได้ เจ้าของ/แอดมินต้องตัดสินใจและทำเองใน Discord เป็นรายคน'
    };
  }
  if (!APPROVABLE_ACTIONS.includes(chosen)) {
    return { ok: false, code: 'action_not_approvable', reason: `การกระทำ "${chosen || '(ว่าง)'}" กดอนุมัติตรงนี้ไม่ได้` };
  }
  if (targetIsAdmin || targetIsBot) {
    return { ok: false, code: 'protected_target', reason: 'เป้าหมายเป็นแอดมินหรือบอท จัดการตรงนี้ไม่ได้ ให้เจ้าของเซิร์ฟตรวจเอง' };
  }
  const target = clean(targetUserId || recommendation?.authorId, 30);
  if (chosen !== 'delete_message' && !/^\d{15,22}$/.test(target)) {
    return { ok: false, code: 'target_required', reason: 'ต้องระบุสมาชิกเป้าหมายเพียงคนเดียวให้ชัดก่อนอนุมัติ' };
  }
  if (chosen === 'delete_message' && !clean(messageId, 30)) {
    return { ok: false, code: 'message_required', reason: 'ต้องระบุข้อความที่จะลบให้ชัดก่อนอนุมัติ' };
  }
  let minutes = 0;
  if (chosen === 'timeout') {
    minutes = Math.floor(Number(timeoutMinutes ?? recommendation?.suggestedTimeoutMinutes) || 0);
    if (minutes <= 0 || minutes > MAX_TIMEOUT_MINUTES) {
      return {
        ok: false, code: 'timeout_out_of_range',
        reason: `พักการใช้งานตรงนี้ได้ 1-${MAX_TIMEOUT_MINUTES} นาทีเท่านั้น นานกว่านั้นแอดมินทำเองใน Discord`
      };
    }
  }
  return {
    ok: true,
    instruction: {
      action: chosen,
      targetUserId: target,
      messageId: clean(messageId, 30),
      timeoutMinutes: minutes,
      reasonsTh: Array.isArray(recommendation?.reasonsTh) ? recommendation.reasonsTh.slice(0, 10) : [],
      evidenceRedacted: clean(recommendation?.evidenceRedacted, 500)
    },
    approvedBy: clean(approvedBy, 30),
    approvedAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + ttlMs).toISOString(),
    executed: false,
    note: 'คำสั่งอนุมัติแล้วแต่ยังไม่ลงมือ executor ฝั่งบอทต้องตรวจว่าเป้าหมาย/ข้อความยังอยู่และไม่ใช่แอดมินก่อนทำ และบันทึก audit ทุกครั้ง'
  };
}

/**
 * ให้ LLM อธิบายคำแนะนำเป็นภาษาไทย (ตัวเลือกเสริม ใช้ aiRouter เดิม)
 * ส่งเฉพาะสัญญาณ + หลักฐานที่ปิดบังแล้ว ไม่ส่งให้ LLM ตัดสินโทษใหม่
 * router ใช้ไม่ได้ = คืนคำอธิบาย ผลคงที่ทุกครั้ง เดิม
 */
export async function explainRecommendation(recommendation, { router, userId = '', guildId = '' } = {}) {
  const fallback = {
    ok: true, usedLlm: false,
    explanationTh: recommendation?.reasonsTh?.length
      ? `เหตุผล: ${recommendation.reasonsTh.join('; ')} — คำแนะนำ: ${recommendation.action} (ต้องมีแอดมินอนุมัติก่อน)`
      : 'ไม่พบสัญญาณผิดกฎ ไม่ต้องดำเนินการ'
  };
  if (!router || typeof router.call !== 'function' || !recommendation?.signals?.length) return fallback;
  const result = await router.call(
    [
      {
        role: 'system',
        content: 'อธิบายเหตุผลคำแนะนำดูแลชุมชนเป็นภาษาไทยสั้น ๆ ให้แอดมินอ่านก่อนตัดสินใจ ห้ามเปลี่ยนคำแนะนำ ห้ามเสนอแบน/เตะ ห้ามใส่ข้อมูลส่วนตัวของสมาชิก'
      },
      {
        role: 'user',
        content: `คำแนะนำ: ${recommendation.action}\nสัญญาณ: ${recommendation.reasonsTh.join('; ')}\nหลักฐาน (ปิดบังแล้ว): ${recommendation.evidenceRedacted || '-'}`
      }
    ],
    { purpose: 'moderation_copilot', userId: clean(userId, 30), guildId: clean(guildId, 30), maxTokens: 300, cache: false }
  ).catch(() => null);
  if (!result?.ok || !clean(result.content)) return fallback;
  return {
    ok: true, usedLlm: true, provider: result.provider || '',
    explanationTh: redactSensitive(clean(result.content, 1200))
  };
}
