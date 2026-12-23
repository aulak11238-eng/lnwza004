// guildCleanup.js — ลบห้อง/หมวดหมู่/ยศ แบบดูก่อนลบจริง
//
// ทางเดิม (/api/bot/guild-cleanup) สั่งลบได้ทันทีโดยไม่เห็นผลกระทบ
// ไฟล์นี้เป็นตัวกลางให้เว็บกับปุ่มใน Discord ใช้กติกาเดียวกัน:
//   1. ขอดูก่อน (preview) เห็นว่าของชิ้นนั้นใช้อยู่ตรงไหน ลบแล้วอะไรหาย
//      ได้รหัสยืนยันผูกกับคนขอและรายการที่เลือก หมดอายุใน 5 นาที
//   2. ลบจริงต้องยืนยันชื่อเป๊ะ ๆ หรือใส่รหัสจาก preview
//      ห้องระบบสำคัญต้องยืนยันสองชั้น ยศมีคนถืออยู่ต้องยืนยันจำนวนคนชัด ๆ
//   3. ของที่ห้ามลบเด็ดขาด: ห้องสุดท้าย, @everyone, ยศผู้ดูแล,
//      ยศจัดการเซิร์ฟเวอร์, ยศสูงกว่าหรือเท่ายศบอท, ยศของบอทเอง,
//      ยศที่ระบบอื่นจัดการ, หมวดหมู่ที่ยังมีห้องอยู่ข้างใน
//   4. กดซ้ำไม่พัง: ของหายไปแล้วตอบว่าหายไปแล้ว สร้างห้อง/ยศใช้งานซ้ำ
//      ได้ของเดิม ลบแล้วสร้างใหม่ได้
//
// โมดูลนี้ไม่แตะ Discord เอง รับ snapshot เป็นข้อมูลธรรมดาและรับ
// ฟังก์ชันลบ/สร้างจากข้างนอก เทสต์จึงใช้ของจำลองได้ทั้งชุด
// snapshot ที่ต้องส่งเข้ามา:
// {
//   guildId, guildName, ownerId,
//   systemChannelId, rulesChannelId, publicUpdatesChannelId, afkChannelId,
//   bot: { id, highestRolePosition, roleIds: [], permissions: 'ตัวเลขบิต' },
//   channels: [{ id, name, type, parentId, topic, overwriteRoleIds: [] }],
//   roles: [{ id, name, position, permissions, managed, memberCount }],
//   settings: ค่าตั้งเซิร์ฟเวอร์จาก getGuildSettings,
//   setupRoomIds: { welcome: id, verify: id, ... } ห้องที่ตัวติดตั้งสร้างไว้
// }

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  SETUP_TEMPLATES, INTEREST_PACKS, SETUP_CATEGORIES,
  planSetupRoomOnce, setupRoomKeyFromDecoratedName, assessBotRoomAccess,
  setupCategoryKeyFromName
} from './autoSetup.js';

const ID_RE = /^\d{15,22}$/;
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const cleanId = v => {
  const id = clean(v, 30);
  return ID_RE.test(id) ? id : '';
};

export const PERM = Object.freeze({
  Administrator: 1n << 3n,
  ManageChannels: 1n << 4n,
  ManageGuild: 1n << 5n,
  ManageRoles: 1n << 28n
});

export const TEST_CHANNEL_NAME = '🧪・ห้องใช้งาน';
export const TEST_CHANNEL_TOPIC = 'ห้องใช้งานของระบบ ลบห้องนี้ได้เลย ไม่กระทบระบบอื่น';
// หัวข้อรุ่นเก่า เก็บไว้พิสูจน์ว่าห้องเดิมเป็นของระบบและอัปเดตเป็นหัวข้อปัจจุบัน
export const LEGACY_TEST_CHANNEL_TOPIC = 'ห้องไว้ลองลบ ลองสร้างใหม่ ลบห้องนี้ได้เลย ไม่กระทบระบบอื่น';
export const TEST_ROLE_NAME = '🧪 ยศใช้งาน';
// ชื่อเดิมก่อนเปลี่ยนคำเรียก ห้อง/ยศที่สร้างไว้แล้วต้องหาเจอ ใช้ของเดิมต่อ และลบได้
export const LEGACY_TEST_CHANNEL_NAME = '🧪・ห้องทดสอบ';
export const LEGACY_TEST_ROLE_NAME = '🧪 ยศทดสอบ';
export const PREVIEW_TTL_MS = 5 * 60_000;

export function toBits(input) {
  if (input === null || input === undefined) return null;
  if (typeof input === 'bigint') return input;
  if (typeof input === 'number') return Number.isFinite(input) ? BigInt(Math.trunc(input)) : null;
  if (typeof input === 'string') {
    const text = input.trim();
    return /^\d+$/.test(text) ? BigInt(text) : null;
  }
  if (typeof input === 'object') {
    if ('bitfield' in input) return toBits(input.bitfield);
    if ('permissions' in input) return toBits(input.permissions);
  }
  return null;
}

function hasPerm(bits, perm) {
  if (bits === null) return false;
  return (bits & PERM.Administrator) !== 0n || (bits & perm) !== 0n;
}

// คนนี้จัดการเซิร์ฟเวอร์ได้จริงไหม: เจ้าของเซิร์ฟเวอร์ หรือมียศ
// ผู้ดูแล (Administrator) หรือจัดการเซิร์ฟเวอร์ (ManageGuild)
// เป็นแอดมินร้านบนเว็บอย่างเดียวไม่นับ ต้องดูแลเซิร์ฟนี้จริง
export function canManageGuild({ isOwner = false, permissions = null } = {}) {
  if (isOwner) return true;
  const bits = toBits(permissions);
  if (bits === null) return false;
  return (bits & PERM.Administrator) !== 0n || (bits & PERM.ManageGuild) !== 0n;
}

const CHANNEL_TYPE_NAMES = {
  0: 'text', 2: 'voice', 4: 'category', 5: 'announcement',
  10: 'thread', 11: 'thread', 12: 'thread', 13: 'stage', 15: 'forum', 16: 'media'
};

function channelTypeName(type) {
  if (typeof type === 'number') return CHANNEL_TYPE_NAMES[type] || 'other';
  const text = clean(type, 30).toLowerCase();
  if (['text', 'voice', 'category', 'announcement', 'stage', 'forum', 'media', 'thread'].includes(text)) return text;
  if (text === 'guildtext') return 'text';
  if (text === 'guildvoice') return 'voice';
  if (text === 'guildcategory') return 'category';
  if (text === 'guildannouncement') return 'announcement';
  if (text === 'guildstagevoice') return 'stage';
  if (text === 'guildforum') return 'forum';
  return 'other';
}

export function normalizeSnapshot(snapshot = {}) {
  const channels = (Array.isArray(snapshot.channels) ? snapshot.channels : [])
    .slice(0, 600)
    .map(c => ({
      id: cleanId(c?.id),
      name: clean(c?.name, 100),
      type: channelTypeName(c?.type),
      parentId: cleanId(c?.parentId ?? c?.parent_id),
      topic: clean(c?.topic, 300),
      position: Number.isFinite(Number(c?.position ?? c?.rawPosition))
        ? Math.floor(Number(c?.position ?? c?.rawPosition)) : null,
      overwriteRoleIds: (Array.isArray(c?.overwriteRoleIds) ? c.overwriteRoleIds : [])
        .map(cleanId).filter(Boolean).slice(0, 60),
      // หลักฐานห้องซ้ำจากชั้นบอท (สแกนประวัติมาแล้ว) เก็บไว้ให้ตัววางแผน
      // เก็บกวาดตัดสินได้ ไม่ส่งมาก็เป็นค่าว่าง ตัดสินแบบระวังไว้ก่อน
      hasBotPanel: c?.hasBotPanel === true,
      // หลักฐานแผงขายยศมีรายการจริงไหม ไม่รู้ต้องคงค่าว่างไว้
      // ตัววางแผนจะได้ไม่ลบแผงที่เป็นหลักฐานชุดสุดท้าย
      hasRoleShopItems: typeof c?.hasRoleShopItems === 'boolean' ? c.hasRoleShopItems : null,
      createdByBot: c?.createdByBot === true,
      hasBotOverwrite: c?.hasBotOverwrite === true,
      hasHumanMessage: c?.hasHumanMessage === true,
      humanMessageCount: c?.humanMessageCount === null
        || c?.humanMessageCount === undefined
        ? null : Math.max(0, Math.floor(Number(c.humanMessageCount) || 0)),
      historyKnown: c?.historyKnown === true,
      scanned: Math.max(0, Math.floor(Number(c?.scanned) || 0)),
      botCanSee: typeof c?.botCanSee === 'boolean' ? c.botCanSee : null,
      permissionOverwrites: (Array.isArray(c?.permissionOverwrites) ? c.permissionOverwrites : [])
        .slice(0, 60)
        .map(o => ({
          id: cleanId(o?.id),
          allow: Array.isArray(o?.allow) ? o.allow.map(v => clean(v, 40)).slice(0, 40) : o?.allow,
          deny: Array.isArray(o?.deny) ? o.deny.map(v => clean(v, 40)).slice(0, 40) : o?.deny
        }))
        .filter(o => o.id)
    }))
    .filter(c => c.id && c.name);
  const roles = (Array.isArray(snapshot.roles) ? snapshot.roles : [])
    .slice(0, 300)
    .map(r => ({
      id: cleanId(r?.id),
      name: clean(r?.name, 100),
      position: Number.isFinite(Number(r?.position)) && r?.position !== null && r?.position !== undefined
        ? Math.floor(Number(r.position)) : null,
      permissions: toBits(r?.permissions),
      managed: Boolean(r?.managed),
      memberCount: r?.memberCount === null || r?.memberCount === undefined
        ? null
        : Math.max(0, Math.floor(Number(r.memberCount) || 0)),
      color: clean(r?.color, 20),
      mentionable: typeof r?.mentionable === 'boolean' ? r.mentionable : null,
      createdByBot: r?.createdByBot === true
    }))
    .filter(r => r.id && r.name);
  const bot = snapshot.bot && typeof snapshot.bot === 'object' ? snapshot.bot : {};
  return {
    guildId: cleanId(snapshot.guildId),
    guildName: clean(snapshot.guildName, 100),
    ownerId: cleanId(snapshot.ownerId),
    systemChannelId: cleanId(snapshot.systemChannelId),
    rulesChannelId: cleanId(snapshot.rulesChannelId),
    publicUpdatesChannelId: cleanId(snapshot.publicUpdatesChannelId),
    afkChannelId: cleanId(snapshot.afkChannelId),
    bot: {
      id: cleanId(bot.id),
      highestRolePosition: Number.isFinite(Number(bot.highestRolePosition))
        && bot.highestRolePosition !== null && bot.highestRolePosition !== undefined
        ? Math.floor(Number(bot.highestRolePosition)) : null,
      roleIds: (Array.isArray(bot.roleIds) ? bot.roleIds : []).map(cleanId).filter(Boolean),
      permissions: toBits(bot.permissions)
    },
    channels,
    roles,
    settings: snapshot.settings && typeof snapshot.settings === 'object' ? snapshot.settings : {},
    setupRoomIds: snapshot.setupRoomIds && typeof snapshot.setupRoomIds === 'object'
      ? snapshot.setupRoomIds : {},
    setupCategoryIds: snapshot.setupCategoryIds
      && typeof snapshot.setupCategoryIds === 'object'
      ? snapshot.setupCategoryIds : {}
  };
}

const SETUP_ROOM_LABELS = {
  welcome: 'ห้องต้อนรับที่ระบบตั้งไว้',
  verify: 'ห้องยืนยันตัวตนที่ระบบตั้งไว้',
  shop: 'ห้องร้านค้าที่ระบบตั้งไว้',
  ticket: 'ห้องเปิดตั๋วที่ระบบตั้งไว้',
  staff: 'ห้องทีมงานที่ระบบตั้งไว้',
  alerts: 'ห้องแจ้งเตือนแอดมินที่ระบบตั้งไว้',
  cards: 'ห้องการ์ดที่ระบบตั้งไว้',
  support: 'ห้องซัพพอร์ตที่ระบบตั้งไว้'
};

// ของชิ้นนี้ผูกอยู่กับอะไรบ้าง คืนรายการข้อความไทยอ่านรู้เรื่อง
export function collectUsages(snap) {
  const usage = new Map();
  const add = (kind, id, label) => {
    const cleanTarget = cleanId(id);
    if (!cleanTarget || !label) return;
    const key = `${kind}:${cleanTarget}`;
    if (!usage.has(key)) usage.set(key, []);
    if (!usage.get(key).includes(label)) usage.get(key).push(label);
  };
  const s = snap.settings || {};
  add('channel', s.welcomeChannelId, 'ห้องต้อนรับสมาชิกใหม่');
  add('category', s.ticketCategoryId, 'หมวดหมู่ห้องตั๋วติดต่อทีมงาน');
  add('channel', s.ticketLogChannelId, 'ห้องบันทึกตั๋วที่ปิดแล้ว');
  add('channel', s.paymentLogChannelId, 'ห้องแจ้งเตือนเงินเข้า');
  add('channel', s.automod?.logChannelId, 'ห้องบันทึกกันสแปม');
  add('channel', s.leveling?.announceChannelId, 'ห้องประกาศเลเวล');
  add('role', s.staffRoleId, 'ยศทีมงานที่เห็นห้องตั๋ว');
  add('role', s.autoRoleId, 'ยศสมาชิกที่แจกตอนยืนยันตัวตน');
  for (const item of (Array.isArray(s.roleShopItems) ? s.roleShopItems : [])) {
    add('role', item?.roleId, 'ขายอยู่ในร้านยศ');
  }
  for (const reward of (Array.isArray(s.leveling?.roleRewards) ? s.leveling.roleRewards : [])) {
    add('role', reward?.roleId, 'รางวัลเลเวล');
  }
  for (const [key, id] of Object.entries(snap.setupRoomIds || {})) {
    add('channel', id, SETUP_ROOM_LABELS[key] || 'ห้องที่ระบบตั้งไว้ให้');
  }
  add('channel', snap.systemChannelId, 'ห้องระบบหลักของ Discord (ข้อความสมาชิกใหม่ลงที่นี่)');
  add('channel', snap.rulesChannelId, 'ห้องกฎของเซิร์ฟเวอร์');
  add('channel', snap.publicUpdatesChannelId, 'ห้องประกาศจาก Discord');
  add('channel', snap.afkChannelId, 'ห้องพักเสียง (AFK)');

  const childCount = new Map();
  for (const ch of snap.channels) {
    if (ch.parentId) childCount.set(ch.parentId, (childCount.get(ch.parentId) || 0) + 1);
    if (/meovv:auto:/i.test(ch.topic)) add('channel', ch.id, 'ห้องที่ระบบสร้างไว้ให้');
    if (ch.name.startsWith('ticket-')) add('channel', ch.id, 'ห้องตั๋วที่ยังเปิดอยู่');
    for (const roleId of ch.overwriteRoleIds) {
      add('role', roleId, `ใช้ตั้งสิทธิ์ห้อง #${ch.name}`);
    }
  }
  // ห้องที่ใช้ตั้งสิทธิ์เยอะ ๆ โชว์แค่สามห้องแรก ที่เหลือบอกจำนวน
  for (const [key, labels] of usage) {
    const roomLabels = labels.filter(l => l.startsWith('ใช้ตั้งสิทธิ์ห้อง'));
    if (roomLabels.length > 3) {
      const kept = labels.filter(l => !l.startsWith('ใช้ตั้งสิทธิ์ห้อง'));
      usage.set(key, [...kept, ...roomLabels.slice(0, 3), `และห้องอื่นอีก ${roomLabels.length - 3} ห้อง`]);
    }
  }
  return { usage, childCount };
}

function normalizeItem(item) {
  const kind = ['channel', 'category', 'role'].includes(item?.kind) ? item.kind : '';
  const id = cleanId(item?.id);
  if (!kind || !id) return null;
  return { kind, id, name: clean(item?.name, 100) };
}

export function normalizeItems(items) {
  const seen = new Set();
  const out = [];
  for (const raw of (Array.isArray(items) ? items : []).slice(0, 50)) {
    const item = normalizeItem(raw);
    if (!item) continue;
    const key = `${item.kind}:${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

// ตรวจของหนึ่งชิ้น: ลบได้ไหม ติดอะไร ใช้อยู่ตรงไหน ลบแล้วเกิดอะไร
// selectedKeys ใช้คิดเรื่องห้องสุดท้ายตอนเลือกหลายห้องพร้อมกัน
function assessOne(snap, item, ctx) {
  const { usage, childCount, selectedChannelIds } = ctx;
  const base = {
    kind: item.kind, id: item.id, name: item.name || '',
    exists: false, alreadyGone: false, blocked: false,
    blockReasons: [], warnings: [], usages: [], impact: [],
    risk: 'normal', memberCount: null, childCount: 0,
    remainingChildCount: 0, childIds: [],
    hasHumanMessage: false, humanMessageCount: null, historyKnown: false
  };

  if (item.kind === 'role') {
    const role = snap.roles.find(r => r.id === item.id);
    if (!role) return { ...base, alreadyGone: true, impact: ['ยศนี้ไม่มีอยู่แล้ว ไม่ต้องลบซ้ำ'] };
    base.exists = true;
    base.name = role.name;
    base.memberCount = role.memberCount;
    base.usages = usage.get(`role:${role.id}`) || [];

    if (role.id === snap.guildId) base.blockReasons.push('ห้ามลบยศ @everyone');
    if (role.managed) base.blockReasons.push('ยศนี้ระบบอื่นหรือบอทตัวอื่นจัดการอยู่ ลบจากที่นี่ไม่ได้');
    if (snap.bot.roleIds.includes(role.id)) base.blockReasons.push('นี่คือยศของบอทเอง ลบแล้วบอททำงานต่อไม่ได้');
    if (role.permissions !== null && (role.permissions & PERM.Administrator) !== 0n) {
      base.blockReasons.push('ยศผู้ดูแล (Administrator) ห้ามลบจากที่นี่ ถ้าจะเอาออกจริงให้เจ้าของเซิร์ฟเวอร์ทำเองใน Discord');
    } else if (role.permissions !== null && (role.permissions & PERM.ManageGuild) !== 0n) {
      base.blockReasons.push('ยศจัดการเซิร์ฟเวอร์ (Manage Server) ห้ามลบจากที่นี่ ถ้าจะเอาออกจริงให้เจ้าของเซิร์ฟเวอร์ทำเองใน Discord');
    }
    if (role.position === null || snap.bot.highestRolePosition === null) {
      base.blockReasons.push('ไม่รู้ลำดับยศเทียบกับบอท ขอไม่ลบไว้ก่อน');
    } else if (role.position >= snap.bot.highestRolePosition) {
      base.blockReasons.push('ยศนี้อยู่สูงกว่าหรือเท่ากับยศบอท บอทลบให้ไม่ได้');
    }
    if (!hasPerm(snap.bot.permissions, PERM.ManageRoles)) {
      base.blockReasons.push('บอทยังไม่มีสิทธิ์จัดการยศ (Manage Roles) ในเซิร์ฟเวอร์นี้');
    }

    if (role.memberCount === null) {
      base.warnings.push('นับจำนวนคนที่ถือยศนี้ไม่ได้ตอนนี้ อาจมีคนใช้อยู่');
      base.impact.push('คนที่ถือยศนี้อยู่จะเสียยศทันที (ไม่รู้จำนวนแน่ชัด)');
    } else if (role.memberCount > 0) {
      base.warnings.push(`มีสมาชิกถือยศนี้อยู่ ${role.memberCount} คน`);
      base.impact.push(`สมาชิก ${role.memberCount} คนจะเสียยศนี้ทันที สิทธิ์ที่ยศนี้ให้ก็หายไปด้วย`);
    } else {
      base.impact.push('ตอนนี้ไม่มีใครถือยศนี้ ลบแล้วไม่มีใครเสียยศ');
    }
    if (base.usages.length) {
      base.impact.push(`ระบบที่ผูกกับยศนี้จะใช้ไม่ได้จนกว่าจะตั้งยศใหม่แทน: ${base.usages.join(', ')}`);
    }
  } else {
    const channel = snap.channels.find(c => c.id === item.id);
    if (!channel) return { ...base, alreadyGone: true, impact: ['ห้องนี้ไม่มีอยู่แล้ว ไม่ต้องลบซ้ำ'] };
    base.exists = true;
    base.name = channel.name;
    base.childCount = childCount.get(channel.id) || 0;
    base.hasHumanMessage = channel.hasHumanMessage === true;
    base.humanMessageCount = channel.humanMessageCount;
    // ห้องเสียงไม่มีข้อความให้หาย ไม่ต้องเตือนเรื่องประวัติ
    base.historyKnown = channel.historyKnown === true
      || ['voice', 'stage', 'category'].includes(channel.type);
    const isCategory = channel.type === 'category';
    const children = isCategory
      ? snap.channels.filter(c => c.parentId === channel.id) : [];
    base.childIds = children.map(c => c.id);
    const remainingChildren = children.filter(c => !selectedChannelIds.has(c.id));
    base.remainingChildCount = remainingChildren.length;
    if (item.kind === 'category' && !isCategory) {
      base.blockReasons.push('รายการนี้ไม่ใช่หมวดหมู่แล้ว โหลดรายการใหม่ก่อน');
    }
    if (item.kind === 'channel' && isCategory) {
      base.kind = 'category';
    }
    base.usages = [
      ...(usage.get(`channel:${channel.id}`) || []),
      ...(usage.get(`category:${channel.id}`) || [])
    ];

    if (channel.type === 'thread') {
      base.blockReasons.push('เธรดลบจากหน้านี้ไม่ได้ ปิดเธรดใน Discord โดยตรง');
    }
    if (isCategory && channel.name === '📦-archive') {
      base.blockReasons.push('หมวดหมู่เก็บของเก่า (Archive) ข้ามไว้ ไม่ลบ');
    }
    // เลือกหมวดพร้อมห้องลูกครบทุกห้อง ลบห้องลูกก่อนแล้วลบหมวดต่อได้เลย
    // เดิมบล็อกหมวดไว้เสมอ เลือกครบชุดก็ลบหมวดไม่เคยได้ ต้องกดซ้ำอีกรอบ
    // เหลือห้องลูกที่ไม่ได้เลือก บอกชื่อห้องที่ค้างไว้รายห้อง ไม่ข้ามเงียบ ๆ
    if (isCategory && remainingChildren.length > 0) {
      const names = remainingChildren.slice(0, 3).map(c => `#${c.name}`).join(', ');
      const more = remainingChildren.length > 3
        ? ` และอีก ${remainingChildren.length - 3} ห้อง` : '';
      base.blockReasons.push(
        `ยังมีห้องอยู่ข้างในที่ไม่ได้เลือก ${remainingChildren.length} ห้อง (${names}${more}) `
        + 'เลือกห้องเหล่านั้นด้วย หรือย้ายออกก่อนค่อยลบหมวด');
      base.impact.push(`ห้องลูกที่ไม่ได้เลือก ${remainingChildren.length} ห้องยังอยู่ในหมวดนี้`);
    }
    if (!isCategory && channel.type !== 'thread') {
      const regular = snap.channels.filter(c => c.type !== 'category' && c.type !== 'thread');
      const deletingOthers = [...selectedChannelIds].filter(id => id !== channel.id
        && regular.some(c => c.id === id)).length;
      if (regular.length - deletingOthers <= 1) {
        base.blockReasons.push('ห้ามลบห้องสุดท้ายของเซิร์ฟเวอร์');
      }
    }
    if (!hasPerm(snap.bot.permissions, PERM.ManageChannels)) {
      base.blockReasons.push('บอทยังไม่มีสิทธิ์จัดการห้อง (Manage Channels) ในเซิร์ฟเวอร์นี้');
    }

    if (isCategory) {
      base.impact.push(base.childCount > 0
        ? `ลบห้องลูกที่เลือก ${base.childCount} ห้องก่อน แล้วลบหมวดนี้ต่อในรอบเดียวกัน`
        : 'ลบหมวดหมู่แล้วสร้างคืนชื่อเดิมได้ แต่ต้องจัดห้องเข้าหมวดใหม่เอง');
    } else {
      base.impact.push('ข้อความและไฟล์ในห้องนี้หายถาวร กู้คืนไม่ได้');
      // ห้องมีข้อความคนจริง หรืออ่านประวัติไม่ได้จนไม่รู้ว่ามีไหม
      // ต้องเตือนชัดและยืนยันสองชั้นก่อนลบ ไม่ลบจากรายการรวมเงียบ ๆ
      if (['text', 'announcement', 'forum', 'media'].includes(channel.type)) {
        if (base.hasHumanMessage) {
          base.warnings.push(base.humanMessageCount === null
            ? 'ห้องนี้มีข้อความของสมาชิกอยู่ ลบแล้วข้อความหายถาวร'
            : base.historyKnown
              ? `ห้องนี้มีข้อความของสมาชิก ${base.humanMessageCount} ข้อความ ลบแล้วหายถาวร`
              : `ห้องนี้มีข้อความของสมาชิกอย่างน้อย ${base.humanMessageCount} ข้อความ ลบแล้วหายถาวร`);
        } else if (!base.historyKnown) {
          base.warnings.push('อ่านประวัติห้องนี้ไม่ได้ จึงไม่รู้ว่ามีข้อความของสมาชิกอยู่ไหม');
        }
      }
    }
    if (base.usages.length) {
      base.warnings.push('ห้องนี้เป็นห้องระบบสำคัญ ระบบที่ผูกไว้จะหยุดทำงานจนกว่าจะตั้งห้องใหม่แทน');
      base.impact.push(`ใช้อยู่ตรงนี้: ${base.usages.join(', ')}`);
    }
  }

  base.blocked = base.blockReasons.length > 0;
  base.risk = base.blocked ? 'blocked'
    : (base.usages.length || base.warnings.length ? 'high' : 'normal');
  return base;
}

export function assessItems(snapshot, items) {
  const snap = normalizeSnapshot(snapshot);
  const picked = normalizeItems(items);
  const ctx = {
    ...collectUsages(snap),
    selectedChannelIds: new Set(picked.filter(i => i.kind !== 'role').map(i => i.id))
  };
  return picked.map(item => assessOne(snap, item, ctx));
}

function fingerprintOf(assessed) {
  const rows = assessed.map(a => [
    a.kind, a.id, a.name, a.exists, a.blocked, a.risk,
    a.memberCount, a.childCount, a.remainingChildCount,
    a.hasHumanMessage, a.historyKnown,
    a.usages.join('|'), a.blockReasons.join('|')
  ]);
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex').slice(0, 32);
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function makeConfirmCode() {
  const bytes = randomBytes(6);
  return [...bytes].map(b => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}
const hashCode = code => createHash('sha256').update(String(code || '').trim().toUpperCase()).digest('hex');

// ที่เก็บ preview ในหน่วยความจำของโปรเซสที่ออก preview
// เว็บออกเองตรวจเอง ปุ่มใน Discord ก็ออกเองตรวจเอง ไม่ส่งรหัสข้ามโปรเซส
export function createGuildCleanupService({ ttlMs = PREVIEW_TTL_MS, now = () => Date.now() } = {}) {
  const previews = new Map();

  function prune() {
    const at = now();
    for (const [id, record] of previews) {
      if (record.expiresAt <= at) previews.delete(id);
    }
    while (previews.size > 200) previews.delete(previews.keys().next().value);
  }

  function preview(snapshot, items, { actorId = '' } = {}) {
    prune();
    const snap = normalizeSnapshot(snapshot);
    if (!snap.guildId) return { ok: false, code: 'guild_required', error: 'ไม่รู้ว่าเป็นเซิร์ฟเวอร์ไหน' };
    const picked = normalizeItems(items);
    if (!picked.length) return { ok: false, code: 'items_required', error: 'เลือกห้องหรือยศที่จะลบก่อน' };
    const assessed = assessItems(snap, picked);
    const previewId = randomBytes(9).toString('hex');
    const confirmCode = makeConfirmCode();
    const expiresAt = now() + ttlMs;
    const record = {
      previewId,
      guildId: snap.guildId,
      actorId: cleanId(actorId),
      items: picked,
      names: assessed.filter(a => a.exists).map(a => a.name),
      fingerprint: fingerprintOf(assessed),
      codeHash: hashCode(confirmCode),
      expiresAt
    };
    previews.set(previewId, record);
    return { ok: true, ...describePreview(record, assessed, confirmCode) };
  }

  function describePreview(record, assessed, confirmCode = '') {
    const deletable = assessed.filter(a => a.exists && !a.blocked);
    const blocked = assessed.filter(a => a.blocked);
    const gone = assessed.filter(a => a.alreadyGone);
    const requiresDoubleConfirm = deletable.some(a => a.risk === 'high');
    const memberRoles = deletable.filter(a => a.kind === 'role'
      && (a.memberCount === null || a.memberCount > 0));
    const humanRooms = deletable.filter(a => a.kind === 'channel'
      && (a.hasHumanMessage || !a.historyKnown));
    return {
      previewId: record.previewId,
      ...(confirmCode ? { confirmCode } : {}),
      guildId: record.guildId,
      expiresAt: new Date(record.expiresAt).toISOString(),
      items: assessed,
      deletableCount: deletable.length,
      blockedCount: blocked.length,
      alreadyGoneCount: gone.length,
      requiresDoubleConfirm,
      requiresMemberAck: memberRoles.length > 0,
      memberAckText: memberRoles.map(a => (a.memberCount === null
        ? `ยศ "${a.name}" ไม่รู้จำนวนคนถือ`
        : `ยศ "${a.name}" มีคนถืออยู่ ${a.memberCount} คน`)).join(', '),
      requiresHumanAck: humanRooms.length > 0,
      humanAckText: humanRooms.map(a => (a.hasHumanMessage
        ? `ห้อง #${a.name} มีข้อความของสมาชิกอยู่`
        : `ห้อง #${a.name} อ่านประวัติไม่ได้ ไม่รู้ว่ามีข้อความของสมาชิกไหม`)).join(', ')
    };
  }

  // ตรวจการยืนยันกับ preview ที่ออกไว้และสภาพเซิร์ฟเวอร์ล่าสุด
  // ชื่อต้องเป๊ะทุกตัวอักษร หรือรหัสต้องตรง ของเปลี่ยนไปจากตอนดู
  // (เปลี่ยนชื่อ คนถือยศเปลี่ยน ผูกระบบเพิ่ม) ให้ดูก่อนใหม่
  function verify({ previewId = '', confirmCode = '', confirmName = '', confirmNames = null,
    guildId = '', items = [], actorId = '', snapshot = null } = {}) {
    prune();
    const record = previews.get(clean(previewId, 40));
    if (!record) {
      return { ok: false, code: 'preview_expired', error: 'รายการที่ดูก่อนหมดอายุหรือไม่มีอยู่ กดดูก่อนลบอีกครั้ง' };
    }
    if (cleanId(guildId) && cleanId(guildId) !== record.guildId) {
      return { ok: false, code: 'guild_mismatch', error: 'รายการนี้เป็นของอีกเซิร์ฟเวอร์หนึ่ง' };
    }
    if (record.actorId && cleanId(actorId) !== record.actorId) {
      return { ok: false, code: 'actor_mismatch', error: 'รายการนี้คนอื่นขอดูไว้ ให้คนที่ขอเป็นคนกดยืนยันเอง' };
    }
    const picked = normalizeItems(items);
    const sameItems = picked.length === record.items.length
      && picked.every(item => record.items.some(r => r.kind === item.kind && r.id === item.id));
    if (!sameItems) {
      return { ok: false, code: 'items_mismatch', error: 'รายการที่จะลบไม่ตรงกับที่ดูก่อนไว้ กดดูก่อนลบอีกครั้ง' };
    }

    const assessed = snapshot ? assessItems(snapshot, record.items) : null;
    const codeOk = Boolean(confirmCode)
      && timingSafeEqual(Buffer.from(hashCode(confirmCode)), Buffer.from(record.codeHash));
    let nameOk = false;
    if (assessed) {
      const names = Array.isArray(confirmNames) && confirmNames.length
        ? confirmNames.map(n => String(n ?? ''))
        : (confirmName ? [String(confirmName)] : []);
      const wanted = record.names?.length ? record.names : assessed.filter(a => a.exists).map(a => a.name);
      nameOk = names.length === wanted.length
        && wanted.every(name => names.includes(name));
    }
    if (!codeOk && !nameOk) {
      return {
        ok: false, code: 'confirm_mismatch',
        error: 'ยืนยันไม่ตรง พิมพ์ชื่อให้เป๊ะทุกตัวอักษร หรือใส่รหัสยืนยันจากหน้าดูก่อนลบ'
      };
    }
    if (assessed && fingerprintOf(assessed) !== record.fingerprint) {
      // ของหายไปเองระหว่างรอ ถือว่าไม่ต้องดูก่อนใหม่ กดซ้ำได้ผลเดิม
      const onlyGone = assessed.every(a => a.alreadyGone || !a.blocked);
      const wasDeletable = assessed.some(a => a.alreadyGone);
      if (!(onlyGone && wasDeletable)) {
        return {
          ok: false, code: 'preview_stale',
          error: 'เซิร์ฟเวอร์เปลี่ยนไปจากตอนดูก่อนไว้ (ชื่อ คนถือยศ หรือระบบที่ผูกไว้เปลี่ยน) กดดูก่อนลบอีกครั้ง'
        };
      }
    }
    return { ok: true, record, assessed };
  }

  return { preview, verify, describePreview };
}

// ข้อความสรุป preview ใช้ร่วมกันทั้งเว็บและ Discord
export function buildPreviewLines(preview) {
  const lines = [];
  for (const item of preview?.items || []) {
    const label = item.kind === 'role' ? `ยศ "${item.name}"`
      : item.kind === 'category' ? `หมวดหมู่ "${item.name}"` : `ห้อง #${item.name}`;
    if (item.alreadyGone) {
      lines.push(`${label} ไม่มีอยู่แล้ว ไม่ต้องลบซ้ำ`);
      continue;
    }
    if (item.blocked) {
      lines.push(`⛔ ${label} ลบไม่ได้: ${item.blockReasons.join(' · ')}`);
      continue;
    }
    lines.push(`${item.risk === 'high' ? '⚠️' : '🗑️'} ${label}`);
    for (const usage of item.usages) lines.push(`   ใช้อยู่: ${usage}`);
    for (const warning of item.warnings) lines.push(`   ${warning}`);
    for (const impact of item.impact) lines.push(`   ลบแล้ว: ${impact}`);
  }
  if (preview?.requiresDoubleConfirm) {
    lines.push('รายการนี้มีห้องระบบสำคัญหรือของที่ผูกระบบอยู่ ต้องยืนยันสองชั้น');
  }
  if (preview?.requiresMemberAck) {
    lines.push(`ยืนยันชัด ๆ ก่อน: ${preview.memberAckText} ลบแล้วยศหายจากตัวทุกคนทันที`);
  }
  if (preview?.requiresHumanAck) {
    lines.push(`ยืนยันชัด ๆ ก่อน: ${preview.humanAckText} ลบแล้วข้อความกู้คืนไม่ได้`);
  }
  return lines;
}

// ลบจริง: ตรวจสิทธิ์คนสั่ง สิทธิ์บอท ของห้ามลบ และการยืนยันอีกครั้ง
// จากสภาพล่าสุดเสมอ ไม่เชื่อ preview อย่างเดียว
export async function executeCleanup({
  service, snapshot, items, actor = null,
  confirmation = {}, deleteItem, audit = null
} = {}) {
  const snap = normalizeSnapshot(snapshot);
  const picked = normalizeItems(items);
  if (!snap.guildId) return { ok: false, code: 'guild_required', error: 'ไม่รู้ว่าเป็นเซิร์ฟเวอร์ไหน' };
  if (!picked.length) return { ok: false, code: 'items_required', error: 'เลือกห้องหรือยศที่จะลบก่อน' };
  if (actor && !actor.canManageGuild) {
    return {
      ok: false, code: 'actor_forbidden',
      error: 'เฉพาะเจ้าของเซิร์ฟเวอร์หรือคนที่มีสิทธิ์ผู้ดูแล/จัดการเซิร์ฟเวอร์เท่านั้นที่ลบห้องหรือยศได้'
    };
  }
  if (!service || typeof service.verify !== 'function') {
    return { ok: false, code: 'preview_required', error: 'กดดูก่อนลบก่อน แล้วค่อยยืนยัน' };
  }
  const checked = service.verify({
    previewId: confirmation.previewId,
    confirmCode: confirmation.confirmCode,
    confirmName: confirmation.confirmName,
    confirmNames: confirmation.confirmNames,
    guildId: snap.guildId,
    items: picked,
    actorId: actor?.id || '',
    snapshot: snap
  });
  if (!checked.ok) return checked;

  const assessed = checked.assessed || assessItems(snap, picked);
  const deletable = assessed.filter(a => a.exists && !a.blocked);
  if (deletable.some(a => a.risk === 'high') && confirmation.doubleConfirmed !== true) {
    return {
      ok: false, code: 'double_confirm_required',
      error: 'รายการนี้มีห้องระบบสำคัญหรือของที่ผูกระบบอยู่ ต้องยืนยันอีกชั้นก่อนลบ'
    };
  }
  const humanRooms = deletable.filter(a => a.kind === 'channel'
    && (a.hasHumanMessage || !a.historyKnown));
  if (humanRooms.length && confirmation.confirmHumanMessages !== true
    && confirmation.doubleConfirmed !== true) {
    return {
      ok: false, code: 'human_ack_required',
      error: `ยืนยันห้องมีข้อความของสมาชิกก่อน: ${humanRooms.map(a => (a.hasHumanMessage
        ? `ห้อง #${a.name} มีข้อความของสมาชิกอยู่`
        : `ห้อง #${a.name} อ่านประวัติไม่ได้ ไม่รู้ว่ามีข้อความของสมาชิกไหม`)).join(', ')}`
    };
  }
  const memberRoles = deletable.filter(a => a.kind === 'role'
    && (a.memberCount === null || a.memberCount > 0));
  if (memberRoles.length && confirmation.confirmMembers !== true) {
    return {
      ok: false, code: 'member_ack_required',
      error: `ยืนยันจำนวนคนก่อน: ${memberRoles.map(a => (a.memberCount === null
        ? `ยศ "${a.name}" ไม่รู้จำนวนคนถือ`
        : `ยศ "${a.name}" มีคนถืออยู่ ${a.memberCount} คน`)).join(', ')}`
    };
  }

  const deleted = [];
  const alreadyGone = [];
  const skipped = [];
  const errors = [];
  // ลบห้องก่อนหมวดหมู่ เผื่อเลือกทั้งหมวดและห้องลูกมาพร้อมกัน
  const ordered = [...assessed].sort((a, b) => {
    const rank = { channel: 0, role: 1, category: 2 };
    return rank[a.kind] - rank[b.kind];
  });
  const outcomeById = new Map();
  const assessedIds = new Set(assessed.map(a => a.id));
  for (const item of ordered) {
    if (item.alreadyGone) {
      alreadyGone.push({ kind: item.kind, id: item.id, name: item.name });
      outcomeById.set(item.id, 'gone');
      continue;
    }
    if (item.blocked) {
      skipped.push({ kind: item.kind, id: item.id, name: item.name, reason: item.blockReasons.join(' · ') });
      outcomeById.set(item.id, 'skipped');
      continue;
    }
    // หมวดที่เลือกพร้อมห้องลูก ลบหมวดได้เมื่อห้องลูกที่เลือกหายครบแล้ว
    // ห้องลูกชิ้นไหนลบพลาดหรือถูกข้าม เก็บหมวดไว้และบอกเหตุผลรายชิ้น
    // ไม่ลบหมวดทิ้งให้ห้องลูกที่เหลือลอยไม่มีหมวด
    if (item.kind === 'category' && item.childIds?.length) {
      const unfinished = item.childIds.filter(id =>
        assessedIds.has(id)
        && !['deleted', 'gone'].includes(outcomeById.get(id)));
      if (unfinished.length) {
        const names = unfinished.map(id =>
          assessed.find(a => a.id === id)?.name || id).join(', ');
        skipped.push({
          kind: item.kind, id: item.id, name: item.name,
          reason: `ห้องลูกยังลบไม่ครบ (${names}) จึงเก็บหมวดนี้ไว้ก่อน แก้ห้องลูกแล้วกดลบหมวดอีกครั้ง`
        });
        outcomeById.set(item.id, 'skipped');
        continue;
      }
    }
    try {
      await deleteItem({ kind: item.kind, id: item.id, name: item.name });
      deleted.push({ kind: item.kind, id: item.id, name: item.name, memberCount: item.memberCount });
      outcomeById.set(item.id, 'deleted');
    } catch (err) {
      if (err?.code === 10003 || err?.code === 10011 || /unknown channel|unknown role/i.test(String(err?.message || ''))) {
        alreadyGone.push({ kind: item.kind, id: item.id, name: item.name });
        outcomeById.set(item.id, 'gone');
      } else {
        errors.push({ kind: item.kind, id: item.id, name: item.name, error: clean(err?.message, 200) || 'ลบไม่สำเร็จ' });
        outcomeById.set(item.id, 'error');
      }
    }
  }

  const result = { ok: true, guildId: snap.guildId, deleted, alreadyGone, skipped, errors };
  if (typeof audit === 'function' && (deleted.length || skipped.length || errors.length)) {
    try {
      await audit({
        action: 'guild_cleanup_delete',
        guildId: snap.guildId,
        actorId: actor?.id || '',
        actorTag: actor?.tag || '',
        deleted, alreadyGone, skipped, errors,
        summary: deleted.length
          ? `ลบ ${deleted.map(d => (d.kind === 'role' ? `ยศ "${d.name}"` : `ห้อง #${d.name}`)).join(', ')}`
            + (skipped.length ? ` (ข้าม ${skipped.length} รายการที่ห้ามลบ)` : '')
          : `ลองลบแต่ไม่มีรายการที่ลบได้ (ข้าม ${skipped.length}, พลาด ${errors.length})`
      });
    } catch {}
  }
  return result;
}

// ---------- เปลี่ยนชื่อห้อง/ยศชื่อเก่าให้เป็นชื่อใช้งานจริง ----------
// ชื่อเก่าตรงเป๊ะอย่างเดียวไม่พอ ต้องมีหลักฐานว่าเป็นของระบบก่อนเปลี่ยน
// ห้อง: หัวข้อที่ระบบเขียนไว้ เครื่องหมายเก่า แผงของบอท สิทธิ์แยกของบอท
// รหัสห้องที่บันทึกไว้ หรือบันทึกการสร้างว่าบอทเป็นคนสร้าง
// ยศ: บันทึกการสร้างว่าบอทสร้าง ถูกระบบอ้างถึงอยู่ ใช้ตั้งสิทธิ์ห้อง หรือ
// รูปแบบตรงกับตอนระบบสร้างเป๊ะ (ไม่มีสิทธิ์เลย แท็กไม่ได้ สีเริ่มต้น)
// ห้อง/ยศที่คนสร้างเองรูปไม่ตรงนี้ไม่แตะเลย เปลี่ยนชื่อไม่ลบอะไร
// ข้อความคนและคนถือยศอยู่ครบเหมือนเดิม แค่ชื่อเปลี่ยน
// ถ้ามีชื่อใหม่แยกอีกชิ้นอยู่แล้ว ไม่เปลี่ยนให้ชื่อซ้ำกัน รายงานให้เจ้าของตัดสิน
export function planLegacyNameRenames(snapshot = {}) {
  const snap = normalizeSnapshot(snapshot);
  const renames = [];
  const skipped = [];
  const storedIds = new Set(Object.values(snap.setupRoomIds || {}).map(v => cleanId(v)).filter(Boolean));
  // ชื่อเก่าไม่ได้มีแค่ชื่อเป๊ะเดิม ห้องที่แต่งชื่อไว้อย่าง
  // 🧪・ห้องทดสอบ-2 หรือห้องทดสอบระบบ เดิมตัวเปลี่ยนชื่อมองข้ามไปเลย
  // ชื่อใหม่คือชื่อเดิมที่เปลี่ยนเฉพาะคำว่าทดสอบเป็นใช้งาน คงของแต่งไว้
  const legacyNameOf = name => String(name || '').includes('ทดสอบ')
    ? String(name).replaceAll('ทดสอบ', 'ใช้งาน').slice(0, 100) : '';
  const channelNames = new Set(snap.channels.filter(c => c.type === 'text').map(c => c.name));
  const plannedChannelNames = new Set();
  for (const channel of snap.channels) {
    const legacyName = legacyNameOf(channel.name);
    const toName = legacyName || channel.name;
    const topicStale = channel.topic === LEGACY_TEST_CHANNEL_TOPIC;
    if ((!legacyName && !topicStale) || channel.type !== 'text') continue;
    if (/^ticket-/i.test(channel.name)) continue;
    const proven = channel.createdByBot
      || channel.topic === TEST_CHANNEL_TOPIC
      || topicStale
      || /meovv:auto:/i.test(channel.topic)
      || channel.hasBotPanel
      || channel.hasBotOverwrite
      || storedIds.has(channel.id);
    if (!proven) {
      skipped.push({ kind: 'channel', id: channel.id, name: channel.name,
        reasonTh: 'ชื่อตรงชื่อเก่าแต่พิสูจน์ไม่ได้ว่าระบบสร้าง เลยไม่แตะห้องนี้' });
    } else if (legacyName && (channelNames.has(toName) || plannedChannelNames.has(toName))) {
      skipped.push({ kind: 'channel', id: channel.id, name: channel.name,
        reasonTh: `มีห้องชื่อ "${toName}" แยกอีกห้องอยู่แล้ว ไม่เปลี่ยนชื่อให้ซ้ำกัน เจ้าของเลือกห้องหลักแล้วลบอีกห้องจากปุ่มลบห้องในแผงหลักได้ ห้องที่มีข้อความของสมาชิกจะไม่ถูกลบเอง` });
    } else if (!hasPerm(snap.bot.permissions, PERM.ManageChannels)) {
      skipped.push({ kind: 'channel', id: channel.id, name: channel.name,
        reasonTh: 'บอทยังไม่มีสิทธิ์จัดการห้อง (Manage Channels) เปลี่ยนชื่อห้องให้ไม่ได้' });
    } else {
      if (legacyName) plannedChannelNames.add(toName);
      renames.push({ kind: 'channel', id: channel.id, fromName: channel.name,
        toName, ...(topicStale ? { toTopic: TEST_CHANNEL_TOPIC } : {}),
        hasHumanMessage: channel.hasHumanMessage,
        reasonTh: !legacyName
          ? 'หัวข้อห้องใช้งานเป็นคำเก่า อัปเดตหัวข้อให้เป็นปัจจุบัน ข้อความในห้องอยู่ครบ'
          : channel.hasHumanMessage
            ? 'ห้องระบบชื่อเก่า เปลี่ยนชื่อเป็นห้องใช้งาน ข้อความของสมาชิกอยู่ครบ'
            : 'ห้องระบบชื่อเก่า เปลี่ยนชื่อเป็นห้องใช้งาน' });
    }
  }
  const settings = snap.settings || {};
  const referencedRoleIds = new Set([
    settings.autoRoleId, settings.staffRoleId, settings.customerRoleId,
    ...(Array.isArray(settings.roleShopItems) ? settings.roleShopItems.map(i => i?.roleId) : []),
    ...(Array.isArray(settings.leveling?.roleRewards)
      ? settings.leveling.roleRewards.map(i => i?.roleId) : [])
  ].map(v => cleanId(v)).filter(Boolean));
  const overwriteRoleIds = new Set(snap.channels.flatMap(c => c.overwriteRoleIds));
  const roleNames = new Set(snap.roles.filter(r => !r.managed).map(r => r.name));
  const plannedRoleNames = new Set();
  for (const role of snap.roles) {
    const toName = legacyNameOf(role.name);
    if (!toName || toName === role.name) continue;
    const defaultShape = role.permissions === 0n && role.mentionable === false
      && ['', '#000000', '0'].includes(String(role.color || '').toLowerCase());
    const proven = !role.managed && role.id !== snap.guildId
      && (role.createdByBot || referencedRoleIds.has(role.id)
        || overwriteRoleIds.has(role.id) || defaultShape);
    if (!proven) {
      skipped.push({ kind: 'role', id: role.id, name: role.name,
        reasonTh: 'ชื่อตรงชื่อเก่าแต่พิสูจน์ไม่ได้ว่าระบบสร้าง เลยไม่แตะยศนี้' });
    } else if (roleNames.has(toName) || plannedRoleNames.has(toName)) {
      skipped.push({ kind: 'role', id: role.id, name: role.name,
        reasonTh: `มียศชื่อ "${toName}" แยกอีกยศอยู่แล้ว ไม่เปลี่ยนชื่อให้ซ้ำกัน เจ้าของเลือกยศหลักแล้วลบอีกยศจากปุ่มลบยศในแผงหลักได้ ยศที่มีคนถืออยู่จะไม่ถูกลบเอง` });
    } else if (!hasPerm(snap.bot.permissions, PERM.ManageRoles)) {
      skipped.push({ kind: 'role', id: role.id, name: role.name,
        reasonTh: 'บอทยังไม่มีสิทธิ์จัดการยศ (Manage Roles) เปลี่ยนชื่อยศให้ไม่ได้' });
    } else if (role.position === null || snap.bot.highestRolePosition === null
      || role.position >= snap.bot.highestRolePosition) {
      skipped.push({ kind: 'role', id: role.id, name: role.name,
        reasonTh: 'ยศนี้อยู่สูงกว่าหรือเท่ายศบอท เจ้าของลากยศบอทขึ้นไปเหนือยศนี้แล้วกดตั้งค่าทั้งหมดอีกครั้ง' });
    } else {
      plannedRoleNames.add(toName);
      renames.push({ kind: 'role', id: role.id, fromName: role.name,
        toName, memberCount: role.memberCount,
        reasonTh: 'ยศระบบชื่อเก่า เปลี่ยนชื่อเป็นยศใช้งาน คนถือยศอยู่ครบ' });
    }
  }
  return { renames, skipped };
}

export async function executeLegacyNameRenames(plan = {}, { renameItem } = {}) {
  const renamed = [];
  const errors = [];
  for (const item of Array.isArray(plan?.renames) ? plan.renames : []) {
    if (typeof renameItem !== 'function') {
      errors.push({ ...item, error: 'ไม่มีฟังก์ชันเปลี่ยนชื่อให้เรียก' });
      continue;
    }
    try {
      await renameItem({
        kind: item.kind, id: item.id, fromName: item.fromName, toName: item.toName,
        ...(item.toTopic ? { toTopic: item.toTopic } : {})
      });
      renamed.push(item);
    } catch (err) {
      const gone = err?.code === 10003 || err?.code === 10011
        || /unknown channel|unknown role/i.test(String(err?.message || ''));
      if (gone) errors.push({ ...item, error: 'ของชิ้นนี้ไม่มีอยู่แล้ว ไม่ต้องเปลี่ยนชื่อ' });
      else errors.push({ ...item, error: clean(err?.message, 200) || 'เปลี่ยนชื่อไม่สำเร็จ' });
    }
  }
  return { renamed, skipped: Array.isArray(plan?.skipped) ? plan.skipped : [], errors };
}

// ชื่อเก่าในประวัติแชท/แบบการ์ดที่เก็บไว้ แสดงเป็นคำปัจจุบันตอนโชว์เท่านั้น
// ข้อมูลเดิมในฐานข้อมูลไม่ถูกแก้ ลบ หรือเขียนทับ
export function displayLegacyTestName(text = '') {
  return String(text ?? '')
    .replaceAll('Free Trial AI', 'AI ฟรี')
    .replaceAll('เดโมทดลองเล่น', 'ตัวอย่าง')
    .replaceAll('เดโมทดลอง', 'ตัวอย่าง')
    .replaceAll('ทดลองคำสั่ง', 'กดใช้คำสั่ง')
    .replaceAll('โหมดทดลองเล่น', 'โหมดจำลอง')
    .replaceAll('ทดลองเล่น', 'เล่นจำลอง')
    .replaceAll('ห้องทดสอบ', 'ห้องใช้งาน')
    .replaceAll('ยศทดสอบ', 'ยศใช้งาน')
    .replaceAll('โหมดทดสอบ', 'โหมดจำลอง')
    .replaceAll('ออเดอร์ทดสอบ', 'ออเดอร์จำลอง')
    .replaceAll('เหรียญทดสอบ', 'เหรียญจำลอง')
    .replaceAll('เครดิตทดสอบ', 'เครดิตจำลอง')
    .replaceAll('สลิปทดสอบ', 'สลิปจำลอง')
    .replaceAll('ทดสอบ', 'จำลอง')
    .replaceAll('ทดลอง', 'จำลอง')
    .replaceAll('เดโม', 'ตัวอย่าง')
    .replace(/(?<![A-Za-z0-9_-])TEST(?![A-Za-z0-9_-])/g, 'จำลอง')
    .replace(/(?<![A-Za-z0-9_-])Test(?![A-Za-z0-9_-])/g, 'จำลอง')
    .replace(/(?<![A-Za-z0-9_-])test(?![A-Za-z0-9_-])/g, 'จำลอง')
    .replace(/(?<![A-Za-z0-9_-])DEMO(?![A-Za-z0-9_-])/g, 'ตัวอย่าง')
    .replace(/(?<![A-Za-z0-9_-])Demo(?![A-Za-z0-9_-])/g, 'ตัวอย่าง')
    .replace(/(?<![A-Za-z0-9_-])demo(?![A-Za-z0-9_-])/g, 'ตัวอย่าง')
    .replace(/(?<![A-Za-z0-9_-])Trial(?![A-Za-z0-9_-])/g, 'ฟรี')
    .replace(/(?<![A-Za-z0-9_-])trial(?![A-Za-z0-9_-])/g, 'ฟรี');
}

// ห้อง/ยศใช้งาน: มีอยู่แล้วใช้ของเดิม ไม่มีค่อยสร้าง ลบไปแล้วสร้างใหม่ได้
// ของที่สร้างด้วยชื่อเดิมก็ยังนับเป็นใบเดียวกัน ไม่สร้างซ้อนอีกใบ
export function findTestResource(snapshot, kind) {
  const snap = normalizeSnapshot(snapshot);
  // ชื่อแต่งที่มีคำว่าห้องทดสอบ/ยศทดสอบก็นับเป็นชิ้นเดียวกัน เดิมหาเจอ
  // เฉพาะชื่อเป๊ะ กดสร้างห้องใช้งานเลยสร้างห้องใหม่ซ้อนข้างห้องเก่า
  if (kind === 'role') {
    const matches = snap.roles.filter(r => (r.name === TEST_ROLE_NAME
      || r.name.includes('ยศทดสอบ')) && !r.managed && r.id !== snap.guildId);
    const found = matches.find(r => r.name === TEST_ROLE_NAME)
      || matches.find(r => r.name === LEGACY_TEST_ROLE_NAME) || matches[0];
    return found ? { kind, id: found.id, name: found.name, duplicates: matches.length - 1 } : null;
  }
  const matches = snap.channels.filter(c => (c.name === TEST_CHANNEL_NAME
    || c.name.includes('ห้องทดสอบ')) && c.type === 'text' && !/^ticket-/i.test(c.name));
  const found = matches.find(c => c.name === TEST_CHANNEL_NAME)
    || matches.find(c => c.name === LEGACY_TEST_CHANNEL_NAME) || matches[0];
  return found ? { kind: 'channel', id: found.id, name: found.name, duplicates: matches.length - 1 } : null;
}

export async function ensureTestResource({ snapshot, kind, createItem, renameItem = null, audit = null, actor = null } = {}) {
  const snap = normalizeSnapshot(snapshot);
  const wantedKind = kind === 'role' ? 'role' : 'channel';
  if (actor && !actor.canManageGuild) {
    return {
      ok: false, code: 'actor_forbidden',
      error: 'เฉพาะเจ้าของเซิร์ฟเวอร์หรือคนที่มีสิทธิ์ผู้ดูแล/จัดการเซิร์ฟเวอร์เท่านั้น'
    };
  }
  if (wantedKind === 'channel' && !hasPerm(snap.bot.permissions, PERM.ManageChannels)) {
    return { ok: false, code: 'bot_forbidden', error: 'บอทยังไม่มีสิทธิ์จัดการห้อง (Manage Channels) ในเซิร์ฟเวอร์นี้' };
  }
  if (wantedKind === 'role' && !hasPerm(snap.bot.permissions, PERM.ManageRoles)) {
    return { ok: false, code: 'bot_forbidden', error: 'บอทยังไม่มีสิทธิ์จัดการยศ (Manage Roles) ในเซิร์ฟเวอร์นี้' };
  }
  const existing = findTestResource(snap, wantedKind);
  if (existing) {
    // ของเดิมชื่อเก่าที่พิสูจน์ได้ว่าเป็นของระบบ เปลี่ยนชื่อให้เลยตอนกดใช้
    // ไม่สร้างชิ้นใหม่ซ้อน และไม่แตะของที่พิสูจน์ไม่ได้
    const existingChannel = wantedKind === 'channel'
      ? snap.channels.find(c => c.id === existing.id) : null;
    if ((existing.name.includes('ทดสอบ')
      || existingChannel?.topic === LEGACY_TEST_CHANNEL_TOPIC)
      && typeof renameItem === 'function') {
      const plan = planLegacyNameRenames(snap);
      const item = plan.renames.find(r => r.kind === wantedKind && r.id === existing.id);
      if (item) {
        const out = await executeLegacyNameRenames({ renames: [item] }, { renameItem });
        if (out.renamed.length) {
          return { ok: true, created: false, reused: true, renamed: true,
            resource: { ...existing, name: item.toName } };
        }
      }
    }
    return { ok: true, created: false, reused: true, resource: existing };
  }
  const created = await createItem({
    kind: wantedKind,
    name: wantedKind === 'role' ? TEST_ROLE_NAME : TEST_CHANNEL_NAME,
    topic: wantedKind === 'channel' ? TEST_CHANNEL_TOPIC : ''
  });
  const resource = {
    kind: wantedKind,
    id: cleanId(created?.id),
    name: clean(created?.name, 100) || (wantedKind === 'role' ? TEST_ROLE_NAME : TEST_CHANNEL_NAME)
  };
  if (typeof audit === 'function') {
    try {
      await audit({
        action: wantedKind === 'role' ? 'guild_cleanup_test_role_create' : 'guild_cleanup_test_channel_create',
        guildId: snap.guildId,
        actorId: actor?.id || '',
        actorTag: actor?.tag || '',
        resource,
        summary: wantedKind === 'role' ? `สร้างยศใช้งาน "${resource.name}"` : `สร้างห้องใช้งาน #${resource.name}`
      });
    } catch {}
  }
  return { ok: true, created: true, reused: false, resource };
}

// ปุ่มใน Discord: gc:<งาน> หรือ gc:confirm:<previewId>:<รหัส>
// preview ผูกกับคนขอไว้แล้ว คนอื่นกดยืนยันแทนไม่ได้
export function cleanupButtonId(action, preview = null) {
  if ((action === 'confirm' || action === 'confirm2') && preview?.previewId && preview?.confirmCode) {
    return `gc:${action}:${preview.previewId}:${preview.confirmCode}`;
  }
  return `gc:${action}`;
}

export function parseCleanupButton(customId) {
  const text = clean(customId, 100);
  if (!text.startsWith('gc:')) return null;
  const [, action, previewId, confirmCode] = text.split(':');
  const known = ['open', 'pick_channel', 'pick_role', 'test_create_channel', 'test_create_role',
    'test_delete_channel', 'test_delete_role', 'confirm', 'confirm2', 'cancel', 'back'];
  if (!known.includes(action)) return null;
  if ((action === 'confirm' || action === 'confirm2')
    && (!/^[a-f0-9]{18}$/.test(previewId || '') || !/^[A-Z2-9]{6}$/.test(confirmCode || ''))) {
    return null;
  }
  return { action, previewId: previewId || '', confirmCode: confirmCode || '' };
}

// ---------- เก็บกวาดห้องระบบซ้ำทั้งเซิร์ฟเวอร์ ----------
// เดิมตัวเก็บกวาดลบได้เฉพาะห้องที่มีเครื่องหมายเก่าในหัวข้อ ห้องรุ่นใหม่
// หัวข้อไทยล้วนและห้องชื่อแต่งจากแบบร่างเลยค้างเป็นห้องที่สองตลอด
// (ติดต่อทีมงาน ห้องทีมงาน การ์ด อย่างละสองห้อง) ตัวนี้รวมหลักฐาน
// ชื่อมาตรฐาน/ชื่อแต่ง + หัวข้อ + แผงของบอท + ประวัติห้อง ตัดสินรายห้อง
// ลบห้องเฉพาะที่พิสูจน์ได้ว่าบอทสร้างและว่าง/มีแค่แผงซ้ำของบอท
// ห้องมีข้อความคนเก็บห้องไว้ ลบเฉพาะแผงซ้ำ ห้องพิสูจน์ไม่ได้ไม่แตะเลย

function standardRoomsByKey() {
  const byKey = new Map();
  const add = (key, name, topic) => {
    if (!byKey.has(key)) byKey.set(key, { names: new Set(), topics: new Set() });
    const entry = byKey.get(key);
    if (name) entry.names.add(name);
    if (topic) entry.topics.add(topic);
  };
  for (const tpl of Object.values(SETUP_TEMPLATES)) {
    for (const [key, name, , topic] of tpl.rooms) add(key, name, topic);
  }
  for (const pack of INTEREST_PACKS) {
    for (const [key, name, , topic] of pack.rooms) add(key, name, topic);
  }
  return byKey;
}

/**
 * วางแผนเก็บกวาดห้องระบบซ้ำทุกชนิดจาก snapshot ชุดเดียว
 * snapshot.channels แนบหลักฐานรายห้องมาได้ (hasBotPanel, hasHumanMessage,
 * historyKnown, scanned, botCanSee, permissionOverwrites) ชั้นบอทเป็นคน
 * สแกนประวัติจริงมาให้ ไม่แนบมาถือว่าอ่านประวัติไม่ครบ ไม่ลบห้องเด็ดขาด
 * คืน { groups: [{ key, keeperId, duplicates }], actions: [...] }
 * actions คือรายการแบนพร้อมทำ: delete_room / delete_panel_only /
 * repair_access / keep พร้อมเหตุผลภาษาคนทุกห้อง
 */
export function planDuplicateSetupRoomSweep(snapshot = {}) {
  const snap = normalizeSnapshot(snapshot);
  const standards = standardRoomsByKey();
  const channels = snap.channels
    .filter(c => c.type === 'text' || c.type === 'announcement')
    .map(c => ({
      ...c,
      // สิทธิ์แยกของบอทในห้อง พิสูจน์ห้องชื่อแต่งที่ไม่มีแผงได้
      hasBotOverwrite: c.hasBotOverwrite || (c.permissionOverwrites || []).some(o =>
        String(o.id) === String(snap.bot.id || '')
        && Array.isArray(o.allow)
        && ['ViewChannel', 'SendMessages', 'ReadMessageHistory']
          .every(name => o.allow.includes(name))),
      botCanSee: c.botCanSee !== null ? c.botCanSee
        : assessBotRoomAccess(c, {
          guildId: snap.guildId,
          botUserId: snap.bot.id,
          botRoleIds: snap.bot.roleIds
        }).botCanSee
    }));
  const groups = [];
  const actions = [];
  for (const [key, standard] of standards) {
    const plan = planSetupRoomOnce(channels, {
      key,
      storedId: snap.setupRoomIds?.[key] || '',
      type: 'text',
      standardNames: [...standard.names],
      standardTopics: [...standard.topics]
    });
    if (!plan.keeperId || !plan.duplicates.length) continue;
    groups.push({ key, keeperId: plan.keeperId, duplicates: plan.duplicates });
    for (const dup of plan.duplicates) actions.push({ key, keeperId: plan.keeperId, ...dup });
  }
  return { groups, actions };
}

/**
 * ลงมือเก็บกวาดตามแผน ชั้นบอทส่งฟังก์ชันลบจริงเข้ามา
 * deleteRoom(id, key) ลบห้อง, deletePanel(id, key) ลบเฉพาะแผงซ้ำของบอท
 * ห้อง keep/repair_access ไม่ถูกแตะเลย ผลรายห้องเก็บไว้รายงานเจ้าของ
 */
export async function executeDuplicateSetupRoomSweep(plan = {}, { deleteRoom, deletePanel } = {}) {
  const results = [];
  for (const action of Array.isArray(plan?.actions) ? plan.actions : []) {
    if (action.action !== 'delete_room' && action.action !== 'delete_panel_only') {
      results.push({ ...action, done: false, skipped: true });
      continue;
    }
    const run = action.action === 'delete_room' ? deleteRoom : deletePanel;
    if (typeof run !== 'function') {
      results.push({ ...action, done: false, error: 'ไม่มีฟังก์ชันลบให้เรียก' });
      continue;
    }
    try {
      await run(action.id, action.key);
      results.push({ ...action, done: true });
    } catch (err) {
      const gone = err?.code === 10003 || /unknown channel/i.test(String(err?.message || ''));
      results.push({
        ...action,
        done: gone,
        ...(gone ? { alreadyGone: true } : { error: clean(err?.message, 200) || 'ลบไม่สำเร็จ' })
      });
    }
  }
  return {
    results,
    deletedRooms: results.filter(r => r.done && r.action === 'delete_room').length,
    cleanedPanels: results.filter(r => r.done && r.action === 'delete_panel_only').length,
    kept: results.filter(r => r.skipped).length,
    errors: results.filter(r => r.error)
  };
}

// ห้องนี้ชื่อแต่ง/ชื่อมาตรฐานตรงห้องระบบชนิดไหน ใช้โชว์ป้ายในหน้าเก็บกวาด
export function duplicateRoomKeyLabel(channel = {}) {
  const key = setupRoomKeyFromDecoratedName(channel?.name || '');
  return key ? (SETUP_ROOM_LABELS[key] || 'ห้องที่ระบบตั้งไว้ให้') : '';
}

/**
 * วางแผนเก็บกวาดหมวดซ้ำเชิงหน้าที่ เช่น WELCOME คู่กับหมวดเริ่มต้นใช้งาน
 * SHOP คู่กับหมวดร้านค้าและบริการ STAFF คู่กับหมวดทีมงาน
 * หมวดหลักคือหมวดที่บันทึกไว้หรือชื่อมาตรฐานตรงเป๊ะ หมวดชื่อเดียวกัน
 * อีกใบลบได้เฉพาะตอนว่างเปล่าแล้วเท่านั้น ยังมีห้องอยู่ข้างในเก็บไว้
 * พร้อมเหตุผลและจำนวนห้อง ไม่ย้ายหรือลบห้องของสมาชิกเอง
 * ไม่มีหมวดหลักอยู่เลย ไม่แตะหมวดชื่อเดิม เจ้าของอาจใช้อยู่เป็นหมวดเดียว
 */
export function planDuplicateSetupCategorySweep(snapshot = {}) {
  const snap = normalizeSnapshot(snapshot);
  const categories = snap.channels.filter(c => c.type === 'category');
  const childCount = new Map();
  for (const ch of snap.channels) {
    if (ch.parentId) childCount.set(ch.parentId, (childCount.get(ch.parentId) || 0) + 1);
  }
  const actions = [];
  for (const def of Object.values(SETUP_CATEGORIES)) {
    const candidates = categories.filter(c => setupCategoryKeyFromName(c.name) === def.id);
    if (candidates.length < 2) continue;
    const storedId = cleanId(snap.setupCategoryIds?.[def.id]);
    const keeper = candidates.find(c => storedId && c.id === storedId)
      || candidates.find(c => c.name === def.name)
      || null;
    if (!keeper) continue;
    for (const dup of candidates) {
      if (dup.id === keeper.id) continue;
      const children = childCount.get(dup.id) || 0;
      actions.push({
        key: def.id,
        keeperId: keeper.id,
        keeperName: keeper.name,
        id: dup.id,
        name: dup.name,
        childCount: children,
        action: children === 0 ? 'delete_category' : 'keep',
        reasonTh: children === 0
          ? `หมวด "${dup.name}" ทำหน้าที่เดียวกับหมวดหลัก "${keeper.name}" และว่างเปล่าแล้ว ลบหมวดซ้ำได้`
          : `หมวด "${dup.name}" ทำหน้าที่เดียวกับหมวดหลัก "${keeper.name}" แต่ยังมีห้องอยู่ข้างใน ${children} ห้อง เก็บไว้ก่อน ไม่ย้ายหรือลบห้องของสมาชิกเอง เจ้าของย้ายห้องที่อยากเก็บเข้าหมวดหลักแล้วกดตั้งค่าทั้งหมดอีกครั้ง`
      });
    }
  }
  return { actions };
}

export async function executeDuplicateSetupCategorySweep(plan = {}, { deleteCategory } = {}) {
  const results = [];
  for (const action of Array.isArray(plan?.actions) ? plan.actions : []) {
    if (action.action !== 'delete_category') {
      results.push({ ...action, done: false, skipped: true });
      continue;
    }
    if (typeof deleteCategory !== 'function') {
      results.push({ ...action, done: false, error: 'ไม่มีฟังก์ชันลบหมวดให้เรียก' });
      continue;
    }
    try {
      await deleteCategory(action.id, action.key);
      results.push({ ...action, done: true });
    } catch (err) {
      const gone = err?.code === 10003 || /unknown channel/i.test(String(err?.message || ''));
      results.push({
        ...action,
        done: gone,
        ...(gone ? { alreadyGone: true } : { error: clean(err?.message, 200) || 'ลบหมวดไม่สำเร็จ' })
      });
    }
  }
  return {
    results,
    deletedCategories: results.filter(r => r.done && r.action === 'delete_category').length,
    kept: results.filter(r => r.skipped).length,
    errors: results.filter(r => r.error)
  };
}
