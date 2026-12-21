// serverJanitor.js — Server Janitor: ตรวจสุขภาพเซิร์ฟเวอร์ -> แผนซ่อมแบบ diff
// -> อนุมัติหนึ่งคลิก -> executor ฝั่งบอทลงมือทีละขั้น -> ย้อนกลับได้ (เฟส 4 ส่วน D)
//
// เส้นแดง (บังคับในโค้ด ไม่ใช่แค่คำแนะนำ):
// - โมดูลนี้ไม่แตะ Discord เองเลย ไม่มี token ไม่มี network
// - แผนอัตโนมัติมีเฉพาะงานย้อนกลับได้: archive/rename/move/topic/slowmode
//   ไม่มี delete_channel, ไม่มี grant/revoke role, ไม่มี ban/kick
// - ลบเซิร์ฟเวอร์ / แบนหมู่ / ยศสิทธิ์สูง / โอนเงิน / เปลี่ยนเจ้าของ
//   อยู่ใน FORBIDDEN_JANITOR_ACTIONS และถูกปฏิเสธแม้แผนถูกแก้ระหว่างทาง
// - ปัญหาสิทธิ์อันตราย (ยศแอดมินแจกกว้าง, @everyone มีสิทธิ์ผู้ดูแล)
//   เป็น "finding ให้เจ้าของทำเอง" เท่านั้น ไม่กลายเป็นขั้นตอนในแผน
// - อนุมัติหนึ่งคลิก = แอดมินกดปุ่มเดียว แต่ต้องแนบ planHash ตรงกับแผน
//   แผนไม่หมดอายุ และ snapshot เซิร์ฟเวอร์ยังตรงกับตอนวางแผน (กันแผนค้าง)
//   ขั้นตอนเสี่ยงสองชั้น (ตาม aiAgent) ใช้หนึ่งคลิกไม่ได้เด็ดขาด
// - ต่อยอด lib/aiAgent.js เดิม: buildServerPlan/confirmServerPlan/validatePlanStep
//   เป็นตัวกรอง allowlist ชั้นสุดท้าย ไม่สร้างระบบแผนคู่ขนาน

import { createHash } from 'node:crypto';
import { buildServerPlan, confirmServerPlan, validatePlanStep } from './aiAgent.js';
import { dangerousPermissionNames } from './roleGuard.js';
import { labelDuplicateChannels, labelDuplicateRoles } from './discordSync.js';

const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const DISCORD_ID_RE = /^\d{15,22}$/;

// การกระทำที่ Janitor ไม่มีวันวางแผน/อนุมัติ/ลงมือให้ ไม่ว่าใครขอ
export const FORBIDDEN_JANITOR_ACTIONS = Object.freeze([
  'delete_guild', 'delete_server', 'transfer_ownership', 'change_owner',
  'mass_ban', 'mass_kick', 'ban_member', 'kick_member', 'ban', 'kick',
  'grant_admin_role', 'create_admin_role', 'grant_role', 'revoke_role',
  'delete_channel', 'delete_role', 'delete_category',
  'money_transfer', 'transfer_money', 'payout', 'refund', 'wallet_adjust',
  'disable_automod', 'disable_security', 'webhook_create', 'webhook_impersonate'
]);

// ขั้นตอนเดียวที่แผน Janitor อัตโนมัติสร้างได้ (ทุกตัวมี rollback ชัดเจน)
export const JANITOR_PLAN_ACTIONS = Object.freeze([
  'archive_channel', 'rename_channel', 'move_channel',
  'set_channel_topic', 'set_slowmode'
]);

const MAX_PLAN_STEPS = 20;
const STALE_DAYS_DEFAULT = 90;
const DANGEROUS_ROLE_MEMBER_THRESHOLD = 10;

function hashOf(payload) {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

// ลายนิ้วมือ snapshot: ใช้เช็กว่าเซิร์ฟเวอร์เปลี่ยนไปจากตอนวางแผนหรือยัง
// เอาเฉพาะโครงสร้าง ไม่เอาเนื้อหาแชท/ข้อมูลสมาชิก
export function snapshotFingerprint(snapshot) {
  // normalize ก่อนเสมอ ให้ snapshot ดิบกับ snapshot ที่ผ่าน audit แล้ว
  // ได้ลายนิ้วมือเดียวกัน (ค่าเริ่มต้น type/parentId ตรงกัน)
  const snap = normalizeSnapshot(snapshot);
  const channels = snap.channels
    .map(c => [c.id, c.name, c.type, c.parentId])
    .sort();
  const roles = snap.roles
    .map(r => [r.id, r.name, String(r.permissions ?? '')])
    .sort();
  return hashOf({ guildId: snap.guildId, channels, roles }).slice(0, 32);
}

function normalizeSnapshot(snapshot) {
  const channels = (Array.isArray(snapshot?.channels) ? snapshot.channels : [])
    .slice(0, 500)
    .map(c => ({
      id: clean(c?.id, 30),
      name: clean(c?.name, 100),
      type: clean(c?.type, 20) || 'text',
      parentId: clean(c?.parentId ?? c?.parent_id, 30),
      parentName: clean(c?.parentName ?? c?.parent_name, 100),
      position: Number.isFinite(Number(c?.position ?? c?.rawPosition))
        ? Math.floor(Number(c?.position ?? c?.rawPosition)) : null,
      topic: clean(c?.topic, 300),
      slowmodeSeconds: Math.max(0, Math.floor(Number(c?.slowmodeSeconds) || 0)),
      lastActivityDaysAgo: Number.isFinite(Number(c?.lastActivityDaysAgo))
        ? Math.max(0, Math.floor(Number(c.lastActivityDaysAgo)))
        : null,
      isTicket: Boolean(c?.isTicket) || clean(c?.name, 100).startsWith('ticket-'),
      hasPendingWork: Boolean(c?.hasPendingWork || c?.hasPendingOrders || c?.hasOpenTicket)
    }))
    .filter(c => c.id && c.name);
  const roles = (Array.isArray(snapshot?.roles) ? snapshot.roles : [])
    .slice(0, 250)
    .map(r => ({
      id: clean(r?.id, 30),
      name: clean(r?.name, 100),
      permissions: r?.permissions ?? 0,
      managed: Boolean(r?.managed),
      position: Number.isFinite(Number(r?.position))
        ? Math.floor(Number(r.position)) : null,
      memberCount: Math.max(0, Math.floor(Number(r?.memberCount) || 0))
    }))
    .filter(r => r.id && r.name);
  return { guildId: clean(snapshot?.guildId, 30), channels, roles };
}

/**
 * ตรวจ snapshot เซิร์ฟเวอร์ คืน findings เรียงตามความรุนแรง
 * finding: { code, severity: 'high'|'medium'|'low', titleTh, detailTh,
 *            targetType, targetId, targetName, autoFixable, manualOnly }
 * autoFixable=true เฉพาะงานย้อนกลับได้ที่เข้าแผนหนึ่งคลิกได้
 */
export function auditGuildSnapshot(snapshot, { staleDays = STALE_DAYS_DEFAULT } = {}) {
  const snap = normalizeSnapshot(snapshot);
  const findings = [];
  const categories = snap.channels.filter(c => c.type === 'category');
  const categoryIds = new Set(categories.map(c => c.id));
  const regular = snap.channels.filter(c => c.type !== 'category');

  // --- สิทธิ์อันตราย: แจ้งเตือนอย่างเดียว เจ้าของทำเองใน Discord ---
  for (const role of snap.roles) {
    const dangerous = dangerousPermissionNames(role);
    if (!dangerous.length || role.managed) continue;
    const isEveryone = snap.guildId && role.id === snap.guildId;
    if (isEveryone) {
      findings.push({
        code: 'everyone_dangerous_permissions', severity: 'high', autoFixable: false, manualOnly: true,
        targetType: 'role', targetId: role.id, targetName: '@everyone',
        titleTh: '@everyone มีสิทธิ์ระดับผู้ดูแล',
        detailTh: `ยศ @everyone มีสิทธิ์ ${dangerous.join(', ')} สมาชิกทุกคนใช้ได้ทันที เจ้าของเซิร์ฟต้องถอดเองใน Discord Janitor ไม่แก้สิทธิ์ให้`
      });
    } else if (role.memberCount > DANGEROUS_ROLE_MEMBER_THRESHOLD) {
      findings.push({
        code: 'dangerous_role_wide_grant', severity: 'high', autoFixable: false, manualOnly: true,
        targetType: 'role', targetId: role.id, targetName: role.name,
        titleTh: `ยศสิทธิ์สูง "${role.name}" มีสมาชิกถืออยู่ ${role.memberCount} คน`,
        detailTh: `สิทธิ์ ${dangerous.join(', ')} กระจายกว้างผิดปกติ ตรวจว่าแจกพลาดหรือถูกยกระดับสิทธิ์ Janitor ไม่ถอดยศให้ ต้องให้เจ้าของตรวจรายชื่อเอง`
      });
    }
  }

  // --- หัวข้อห้องโชว์รหัสระบบ / ห้องระบบซ้ำกัน ---
  // รุ่นเก่าเขียน meovv:auto:<key> ไว้ในหัวข้อห้อง สมาชิกเห็นแล้วอ่านไม่รู้เรื่อง
  // เสนอทำความสะอาดหัวข้อเป็นภาษาไทย (ย้อนกลับได้) ส่วนห้องระบบซ้ำกัน
  // Janitor ไม่ลบห้องเอง ให้ตัวติดตั้งเก็บกวาดเฉพาะห้องที่พิสูจน์ได้ว่า
  // ระบบสร้างเองและไม่มีข้อความของคนอยู่ข้างใน
  const autoKeyOf = ch => {
    const m = String(ch.topic || '').match(/meovv:auto:([a-z][a-z0-9_-]*)/i);
    return m ? m[1].toLowerCase() : '';
  };
  const cleanAutoTopic = ch => String(ch.topic || '')
    .replace(/[·•|/-]?\s*meovv:auto:[a-z][a-z0-9_-]*/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[·•|/-]\s*$/, '')
    .trim();
  const autoGroups = new Map();
  for (const ch of regular) {
    const key = autoKeyOf(ch);
    if (!key) continue;
    if (!autoGroups.has(key)) autoGroups.set(key, []);
    autoGroups.get(key).push(ch);
  }
  for (const ch of regular) {
    const key = autoKeyOf(ch);
    if (!key) continue;
    // ห้องซ้ำชุดเดียวกันยังตัดสินไม่จบ เครื่องหมายในหัวข้อคือหลักฐาน
    // พิสูจน์ห้องระบบ ห้ามทำความสะอาดทิ้งก่อน ไม่งั้นห้องซ้ำจะยิ่ง
    // พิสูจน์ไม่ได้และค้างสองห้องตลอดไป กดตั้งค่าทั้งหมดก่อนเสมอ
    const duplicatePending = (autoGroups.get(key) || []).length >= 2;
    findings.push({
      code: 'visible_auto_marker', severity: 'low',
      autoFixable: !duplicatePending, manualOnly: duplicatePending,
      targetType: 'channel', targetId: ch.id, targetName: ch.name,
      suggestedTopic: cleanAutoTopic(ch) || `ห้อง ${ch.name}`,
      titleTh: `หัวข้อห้อง "${ch.name}" โชว์รหัสระบบให้สมาชิกเห็น`,
      detailTh: duplicatePending
        ? 'ห้องชุดนี้ซ้ำกันอยู่ กดตั้งค่าทั้งหมดในแผงหลักก่อนให้ตัวติดตั้งตัดสินห้องหลักและเก็บกวาดห้องซ้ำ แล้วค่อยทำความสะอาดหัวข้อ เครื่องหมายนี้เป็นหลักฐานพิสูจน์ห้องระบบ ลบทิ้งก่อนจะตัดสินห้องซ้ำไม่ได้'
        : 'เสนอตัดรหัสระบบออกจากหัวข้อ เหลือข้อความภาษาไทยที่สมาชิกอ่านรู้เรื่อง ระบบยังจำห้องนี้ได้จากรหัสห้องและชื่อห้องมาตรฐาน'
    });
  }
  const labeledChannels = labelDuplicateChannels(snap.channels);
  const channelLabelById = new Map(labeledChannels.map(c => [c.id, c.label]));
  for (const [key, group] of autoGroups) {
    if (group.length < 2) continue;
    for (const ch of group.slice(1)) {
      findings.push({
        code: 'duplicate_auto_room', severity: 'medium', autoFixable: false, manualOnly: true,
        targetType: 'channel', targetId: ch.id, targetName: ch.name,
        targetLabel: channelLabelById.get(ch.id) || ch.name,
        titleTh: `ห้องระบบ "${ch.name}" ซ้ำกัน ${group.length} ห้อง`,
        detailTh: `ห้องชุดนี้ระบบสร้างเองซ้ำกัน (ชุด ${key}) กดตั้งค่าทั้งหมดในแผงหลักอีกครั้ง ตัวติดตั้งจะใช้ห้องเดิมห้องเดียวและเก็บกวาดห้องซ้ำที่ว่างหรือมีแต่แผงของบอทให้ ห้องที่มีข้อความของคนอยู่จะไม่ถูกลบ Janitor ไม่ลบห้องเอง`
      });
    }
  }

  // --- ชื่อห้อง/ยศซ้ำ: แยกด้วยป้ายชื่อ ไม่เปลี่ยนชื่อจริงให้ ---
  // ชื่อจริงเป็นของเจ้าของเซิร์ฟเวอร์ Janitor ไม่เสนอเปลี่ยนชื่อในแผนอีก
  // ข้อมูลที่ส่งให้เว็บมีป้ายชื่อแยกด้วยหมวด ตำแหน่ง และรหัสสั้นแทน
  const byName = new Map();
  for (const ch of regular) {
    const key = ch.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(ch);
  }
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    // ห้องระบบซ้ำกันจัดการด้วย finding ข้างบน ไม่เสนอเปลี่ยนชื่อให้สับสน
    const autoKeys = group.map(autoKeyOf).filter(Boolean);
    if (autoKeys.length === group.length && new Set(autoKeys).size === 1) continue;
    for (const ch of group) {
      const label = channelLabelById.get(ch.id) || ch.name;
      findings.push({
        code: 'duplicate_channel_name', severity: 'low', autoFixable: false, manualOnly: true,
        targetType: 'channel', targetId: ch.id, targetName: ch.name, targetLabel: label,
        titleTh: `ชื่อห้อง "${ch.name}" ซ้ำกัน ${group.length} ห้อง`,
        detailTh: `ห้องนี้แยกด้วยป้าย "${label}" ในหน้าเว็บแล้ว Janitor ไม่เปลี่ยนชื่อจริงให้ ถ้าอยากให้สมาชิกแยกง่ายขึ้นเจ้าของเปลี่ยนชื่อเองใน Discord ได้`
      });
    }
  }

  const labeledRoles = labelDuplicateRoles(snap.roles);
  const roleGroups = new Map();
  for (const role of labeledRoles) {
    const key = role.name.toLowerCase();
    if (!roleGroups.has(key)) roleGroups.set(key, []);
    roleGroups.get(key).push(role);
  }
  for (const group of roleGroups.values()) {
    if (group.length < 2) continue;
    for (const role of group) {
      findings.push({
        code: 'duplicate_role_name', severity: 'low', autoFixable: false, manualOnly: true,
        targetType: 'role', targetId: role.id, targetName: role.name, targetLabel: role.label,
        titleTh: `ชื่อยศ "${role.name}" ซ้ำกัน ${group.length} ยศ`,
        detailTh: `ยศนี้แยกด้วยป้าย "${role.label}" ในหน้าเว็บแล้ว Janitor ไม่เปลี่ยนชื่อจริงและไม่แตะยศให้ ถ้าอยากแยกชัดกว่าเดิมเจ้าของเปลี่ยนชื่อเองใน Discord ได้`
      });
    }
  }

  for (const ch of regular) {
    // ห้องกำพร้า: parentId ชี้ไปหมวดที่ไม่มีแล้ว
    if (ch.parentId && categoryIds.size && !categoryIds.has(ch.parentId)) {
      findings.push({
        code: 'orphan_channel', severity: 'medium', autoFixable: categories.length > 0, manualOnly: categories.length === 0,
        targetType: 'channel', targetId: ch.id, targetName: ch.name,
        suggestedParentId: categories[0]?.id || '',
        suggestedParentName: categories[0]?.name || '',
        titleTh: `ห้อง "${ch.name}" อยู่ใต้หมวดที่ไม่มีอยู่แล้ว`,
        detailTh: categories.length
          ? `เสนอขยับไปหมวด "${categories[0].name}" ชั่วคราว ย้ายกลับได้`
          : 'ไม่มีหมวดหมู่ให้ย้ายไป สร้างหมวดก่อนแล้วค่อยย้ายเอง'
      });
    }
    // ห้องเงียบเกินเกณฑ์: เสนอเก็บถาวร ไม่ลบเด็ดขาด และไม่แตะห้องงานค้าง
    if (ch.lastActivityDaysAgo !== null && ch.lastActivityDaysAgo >= staleDays
      && !ch.isTicket && !ch.hasPendingWork && ch.type === 'text') {
      findings.push({
        code: 'stale_channel', severity: 'low', autoFixable: true, manualOnly: false,
        targetType: 'channel', targetId: ch.id, targetName: ch.name,
        titleTh: `ห้อง "${ch.name}" ไม่มีความเคลื่อนไหว ${ch.lastActivityDaysAgo} วัน`,
        detailTh: 'เสนอเก็บถาวร (archive) ไม่ลบประวัติ กู้กลับได้ทันทีถ้าต้องการใช้ต่อ'
      });
    }
    // ห้องข้อความไม่มีหัวข้อ: เสนอหัวข้อกลาง ๆ ให้แอดมินแก้ต่อ
    if (ch.type === 'text' && !ch.topic && !ch.isTicket) {
      findings.push({
        code: 'missing_topic', severity: 'low', autoFixable: true, manualOnly: false,
        targetType: 'channel', targetId: ch.id, targetName: ch.name,
        suggestedTopic: `ห้อง ${ch.name} — อ่านกฎของเซิร์ฟเวอร์ก่อนโพสต์`,
        titleTh: `ห้อง "${ch.name}" ไม่มีหัวข้อห้อง`,
        detailTh: 'สมาชิกใหม่ไม่รู้ว่าห้องนี้ใช้ทำอะไร เสนอหัวข้อเริ่มต้นให้แก้ต่อได้'
      });
    }
    // ห้องประกาศไม่มี slowmode: เสี่ยงสแปมรัว
    if (ch.type === 'text' && /(ประกาศ|announce|news)/i.test(ch.name) && ch.slowmodeSeconds === 0) {
      findings.push({
        code: 'announcement_no_slowmode', severity: 'medium', autoFixable: true, manualOnly: false,
        targetType: 'channel', targetId: ch.id, targetName: ch.name,
        suggestedSlowmodeSeconds: 30,
        titleTh: `ห้องประกาศ "${ch.name}" ไม่มี slowmode`,
        detailTh: 'เสนอ slowmode 30 วินาทีกันโพสต์รัว ปรับกลับเป็น 0 ได้ทันที'
      });
    }
  }

  // หมวดว่าง: แจ้งอย่างเดียว (การลบหมวดไม่อยู่ในแผนอัตโนมัติ)
  for (const cat of categories) {
    if (!regular.some(c => c.parentId === cat.id)) {
      findings.push({
        code: 'empty_category', severity: 'low', autoFixable: false, manualOnly: true,
        targetType: 'category', targetId: cat.id, targetName: cat.name,
        titleTh: `หมวด "${cat.name}" ว่างเปล่า`,
        detailTh: 'ไม่มีห้องอยู่ใต้หมวดนี้ ถ้าไม่ใช้แล้วเจ้าของลบเองได้ Janitor ไม่ลบหมวดให้'
      });
    }
  }

  const rank = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return {
    guildId: snap.guildId,
    fingerprint: snapshotFingerprint(snap),
    channelCount: snap.channels.length,
    roleCount: snap.roles.length,
    findings,
    summaryTh: findings.length
      ? `พบ ${findings.length} จุด (แก้ในแผนหนึ่งคลิกได้ ${findings.filter(f => f.autoFixable).length} จุด, ต้องทำเอง ${findings.filter(f => f.manualOnly).length} จุด)`
      : 'เซิร์ฟเวอร์เรียบร้อย ไม่พบจุดที่ต้องซ่อม'
  };
}

function stepForFinding(finding, snap) {
  const ch = snap.channels.find(c => c.id === finding.targetId);
  if (!ch) return null;
  switch (finding.code) {
    case 'orphan_channel':
      return {
        action: 'move_channel', target: ch.name, targetId: ch.id,
        detail: `ย้ายห้อง "${ch.name}" ไปหมวด "${finding.suggestedParentName}"`,
        diff: { field: 'parentId', before: ch.parentId, after: finding.suggestedParentId, afterName: finding.suggestedParentName }
      };
    case 'stale_channel':
      return {
        action: 'archive_channel', target: ch.name, targetId: ch.id,
        detail: `เก็บถาวรห้องเงียบ "${ch.name}" (ไม่ลบ)`,
        diff: { field: 'archived', before: false, after: true }
      };
    case 'visible_auto_marker':
    case 'missing_topic':
      return {
        action: 'set_channel_topic', target: ch.name, targetId: ch.id,
        detail: `ตั้งหัวข้อห้อง "${ch.name}"`,
        diff: { field: 'topic', before: ch.topic, after: finding.suggestedTopic }
      };
    case 'announcement_no_slowmode':
      return {
        action: 'set_slowmode', target: ch.name, targetId: ch.id,
        detail: `ตั้ง slowmode ห้อง "${ch.name}" เป็น ${finding.suggestedSlowmodeSeconds} วินาที`,
        diff: { field: 'slowmodeSeconds', before: ch.slowmodeSeconds, after: finding.suggestedSlowmodeSeconds }
      };
    default:
      return null;
  }
}

/**
 * สร้างแผนซ่อมจาก snapshot: findings ที่ autoFixable กลายเป็นขั้นตอน
 * ผ่าน buildServerPlan เดิมกรองอีกชั้น คืนแผนพร้อม diff + planHash
 * สำหรับปุ่มอนุมัติหนึ่งคลิก (แผนยังไม่ถูกทำอะไรทั้งสิ้น)
 */
export function buildJanitorPlan(snapshot, { requestedBy = '', nowMs = Date.now(), ttlMs = 15 * 60 * 1000, staleDays } = {}) {
  const snap = normalizeSnapshot(snapshot);
  if (!DISCORD_ID_RE.test(snap.guildId)) {
    return { ok: false, code: 'invalid_guild', reason: 'ต้องมีรหัสเซิร์ฟเวอร์ที่ถูกต้องก่อนวางแผนซ่อม' };
  }
  const audit = auditGuildSnapshot(snap, { staleDays });
  const rawSteps = audit.findings
    .filter(f => f.autoFixable)
    .map(f => stepForFinding(f, snap))
    .filter(Boolean)
    .slice(0, MAX_PLAN_STEPS);

  if (!rawSteps.length) {
    return {
      ok: true, empty: true, guildId: snap.guildId, audit,
      plan: null,
      reason: 'ไม่มีขั้นตอนที่ซ่อมอัตโนมัติได้ จุดที่พบต้องให้เจ้าของทำเองตามรายการ findings'
    };
  }

  const base = buildServerPlan({
    request: 'Server Janitor: ซ่อมโครงสร้างเซิร์ฟเวอร์ตามผลตรวจ',
    steps: rawSteps,
    guildId: snap.guildId,
    requestedBy,
    nowMs,
    ttlMs
  });
  if (!base.ok) return { ...base, audit };

  // ผูก diff/targetId กลับเข้าขั้นตอนที่ผ่านการกรองแล้ว (ลำดับเดียวกัน)
  const steps = base.steps.map((step, i) => ({
    ...step,
    targetId: rawSteps[i].targetId,
    diff: rawSteps[i].diff
  }));
  const plan = {
    ...base,
    kind: 'server_janitor',
    steps,
    snapshotFingerprint: audit.fingerprint,
    oneClickApprovable: steps.every(s => !s.requiresDoubleConfirmation
      && JANITOR_PLAN_ACTIONS.includes(s.action)),
    executed: false
  };
  plan.planHash = hashOf({
    planId: plan.planId, guildId: plan.guildId,
    fingerprint: plan.snapshotFingerprint,
    steps: steps.map(s => [s.action, s.targetId, s.diff]),
    expiresAt: plan.expiresAt
  }).slice(0, 32);
  return { ok: true, empty: false, guildId: snap.guildId, audit, plan };
}

/**
 * อนุมัติหนึ่งคลิก: แอดมินกดปุ่มเดียวพร้อม planHash ที่แสดงในแผน
 * คืนขั้นตอนที่พร้อมให้ executor ฝั่งบอททำ — โมดูลนี้ไม่ทำเอง
 * currentSnapshot (ถ้าส่งมา) ต้อง fingerprint ตรงกับตอนวางแผน
 */
export function approveJanitorPlan(plan, {
  approvedBy = '', isAdmin = false, planHash = '', currentSnapshot = null, nowMs = Date.now()
} = {}) {
  if (!plan?.ok || plan.kind !== 'server_janitor' || !Array.isArray(plan.steps)) {
    return { ok: false, code: 'invalid_plan', reason: 'แผน Janitor ไม่ถูกต้อง อนุมัติไม่ได้' };
  }
  if (!isAdmin) {
    return { ok: false, code: 'admin_required', reason: 'เฉพาะเจ้าของ/แอดมินเซิร์ฟเท่านั้นที่อนุมัติแผนซ่อมได้' };
  }
  if (!plan.oneClickApprovable) {
    return { ok: false, code: 'one_click_not_allowed', reason: 'แผนนี้มีขั้นตอนเสี่ยงสองชั้น ใช้ปุ่มอนุมัติหนึ่งคลิกไม่ได้ ต้องยืนยันแบบพิมพ์ชื่อเป้าหมายตาม aiAgent' };
  }
  if (!clean(planHash, 64) || clean(planHash, 64) !== plan.planHash) {
    return { ok: false, code: 'plan_hash_mismatch', reason: 'รหัสแผนไม่ตรงกับแผนที่แสดงอยู่ อาจมีการแก้แผนระหว่างทาง ให้ตรวจแผนใหม่ก่อนอนุมัติ' };
  }
  if (currentSnapshot && snapshotFingerprint(currentSnapshot) !== plan.snapshotFingerprint) {
    return { ok: false, code: 'snapshot_changed', reason: 'โครงสร้างเซิร์ฟเวอร์เปลี่ยนไปจากตอนวางแผนแล้ว ให้ Janitor ตรวจและวางแผนใหม่ก่อน' };
  }
  for (const step of plan.steps) {
    if (FORBIDDEN_JANITOR_ACTIONS.includes(step.action) || !JANITOR_PLAN_ACTIONS.includes(step.action)) {
      return { ok: false, code: 'forbidden_action', reason: `ขั้นตอน "${step.action}" ไม่อยู่ในขอบเขต Janitor อนุมัติไม่ได้` };
    }
    const verdict = validatePlanStep(step);
    if (!verdict.ok) return { ok: false, code: verdict.code, reason: verdict.reason };
  }
  // ใช้ตัว confirm เดิมของ aiAgent เป็นชั้นสุดท้าย (เช็กหมดอายุ/สิทธิ์ซ้ำ)
  const confirmed = confirmServerPlan(plan, {
    confirmedBy: approvedBy,
    isAdmin,
    confirmationText: plan.confirmationPhrase,
    doubleConfirmTargets: [],
    nowMs
  });
  if (!confirmed.ok) return confirmed;
  return {
    ...confirmed,
    kind: 'server_janitor',
    approvedBy: clean(approvedBy, 30),
    planHash: plan.planHash,
    snapshotFingerprint: plan.snapshotFingerprint,
    executed: false,
    note: 'อนุมัติแล้วแต่ยังไม่ลงมือ — executor ฝั่งบอทต้องตรวจห้อง/สิทธิ์ซ้ำก่อนทำทีละขั้น หยุดทันทีเมื่อขั้นใดพลาด และเก็บผลไว้ย้อนกลับ'
  };
}

/**
 * ลงมือทำแผนที่อนุมัติแล้วผ่าน executor ที่ผู้เรียกฉีดเข้ามา (ฝั่งบอท)
 * executor.applyStep(step) -> { ok, detail? } หยุดที่ขั้นแรกที่พลาด
 * คืน appliedSteps พร้อม rollback ของแต่ละขั้นที่ทำสำเร็จ
 */
export async function applyJanitorPlan(approval, { executor } = {}) {
  if (!approval?.ok || !Array.isArray(approval.executableSteps)) {
    return { ok: false, code: 'not_approved', reason: 'แผนยังไม่ผ่านการอนุมัติ ลงมือทำไม่ได้' };
  }
  if (!executor || typeof executor.applyStep !== 'function') {
    return { ok: false, code: 'executor_required', reason: 'ต้องมี executor ฝั่งบอท (applyStep) โมดูลนี้ไม่แตะ Discord เอง' };
  }
  const applied = [];
  for (const step of approval.executableSteps) {
    if (FORBIDDEN_JANITOR_ACTIONS.includes(step.action) || !JANITOR_PLAN_ACTIONS.includes(step.action)) {
      return {
        ok: false, code: 'forbidden_action', appliedSteps: applied,
        reason: `หยุดก่อนทำขั้นตอนต้องห้าม "${step.action}" ขั้นที่ทำไปแล้ว ${applied.length} ขั้นย้อนกลับได้ตาม rollbackPlan`
      };
    }
    const verdict = validatePlanStep(step);
    if (!verdict.ok) {
      return { ok: false, code: verdict.code, appliedSteps: applied, reason: verdict.reason };
    }
    let result;
    try {
      result = await executor.applyStep(step);
    } catch (err) {
      result = { ok: false, detail: String(err?.message || err) };
    }
    if (!result?.ok) {
      return {
        ok: false, code: 'step_failed', failedStep: step, appliedSteps: applied,
        reason: `ขั้นตอน ${step.id} (${step.action} ${step.target}) ไม่สำเร็จ หยุดแผนทันที ไม่ทำขั้นที่เหลือ`,
        detail: clean(result?.detail, 300)
      };
    }
    applied.push({ ...step, appliedDetail: clean(result.detail, 300) });
  }
  return {
    ok: true,
    appliedSteps: applied,
    rollbackPlan: [...applied].reverse().map(s => ({ forStep: s.id, action: s.action, target: s.target, targetId: s.targetId, diff: s.diff, rollback: s.rollback }))
  };
}

/**
 * ย้อนกลับขั้นที่ทำไปแล้ว เรียงจากขั้นล่าสุดก่อน ผ่าน executor.rollbackStep(step)
 * ขั้นที่ย้อนไม่สำเร็จถูกรายงานแยก ไม่กลืนเงียบ
 */
export async function rollbackJanitorPlan(appliedSteps, { executor } = {}) {
  if (!executor || typeof executor.rollbackStep !== 'function') {
    return { ok: false, code: 'executor_required', reason: 'ต้องมี executor ฝั่งบอท (rollbackStep) สำหรับย้อนกลับ' };
  }
  const steps = (Array.isArray(appliedSteps) ? appliedSteps : []).slice().reverse();
  const rolledBack = [];
  const failed = [];
  for (const step of steps) {
    let result;
    try {
      result = await executor.rollbackStep(step);
    } catch (err) {
      result = { ok: false, detail: String(err?.message || err) };
    }
    if (result?.ok) rolledBack.push(step.id);
    else failed.push({ stepId: step.id, action: step.action, target: step.target, detail: clean(result?.detail, 300), rollbackHint: step.rollback || '' });
  }
  return {
    ok: failed.length === 0,
    rolledBack,
    failed,
    reason: failed.length ? 'มีขั้นตอนที่ย้อนกลับอัตโนมัติไม่สำเร็จ ต้องทำเองตาม rollbackHint' : 'ย้อนกลับครบทุกขั้นตอน'
  };
}
