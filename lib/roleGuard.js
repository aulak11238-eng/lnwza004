// roleGuard.js — ตัวตรวจยศอันตราย + สิทธิ์เชิญบอทขั้นต่ำ (เฟส 0 ส่วน B)
//
// หลักการ: บอทต้องไม่แจก/ขายยศที่มีสิทธิ์ระดับผู้ดูแลให้สมาชิกทั่วไปผ่าน
// เส้นทางอัตโนมัติใด ๆ (self-role, auto-role, verify, XP reward, ร้านยศ,
// grant_role จากเว็บ) ไม่ว่าแอดมินเซิร์ฟจะตั้งค่าผิดหรือถูกหลอกให้ตั้งก็ตาม
// การตรวจต้องทำฝั่งบอทตอนแจกจริงเสมอ ไม่ใช่แค่ซ่อนในหน้าเว็บ

// บิตสิทธิ์ Discord ที่ถือว่าอันตรายถ้าแจกอัตโนมัติ (ค่าตาม Discord API docs)
export const DANGEROUS_PERMISSION_BITS = Object.freeze({
  KickMembers: 1n << 1n, // เตะสมาชิก
  BanMembers: 1n << 2n, // แบนสมาชิก
  Administrator: 1n << 3n, // สิทธิ์สูงสุดทุกอย่าง
  ManageChannels: 1n << 4n, // สร้าง/แก้/ลบห้อง
  ManageGuild: 1n << 5n, // แก้ตั้งค่าเซิร์ฟเวอร์
  ManageRoles: 1n << 28n, // สร้าง/แก้/แจกยศ (เลื่อนยศตัวเองต่อได้)
  ManageWebhooks: 1n << 29n // สร้าง webhook ปลอมตัวโพสต์ได้
});

export const DANGEROUS_PERMISSIONS_MASK = Object.values(DANGEROUS_PERMISSION_BITS)
  .reduce((acc, bit) => acc | bit, 0n);

// แปลงค่าที่รับมาได้หลายรูปแบบให้เป็น BigInt bitfield
// รับ: BigInt, number, string ตัวเลข, PermissionsBitField ({ bitfield }),
// Role ของ discord.js ({ permissions: { bitfield } }), หรือ REST role ({ permissions: "8" })
export function toPermissionBitfield(input) {
  if (input === null || input === undefined) return 0n;
  if (typeof input === 'bigint') return input;
  if (typeof input === 'number') return Number.isFinite(input) ? BigInt(Math.trunc(input)) : 0n;
  if (typeof input === 'string') {
    const clean = input.trim();
    return /^\d+$/.test(clean) ? BigInt(clean) : 0n;
  }
  if (typeof input === 'object') {
    if ('bitfield' in input) return toPermissionBitfield(input.bitfield);
    if ('permissions' in input) return toPermissionBitfield(input.permissions);
  }
  return 0n;
}

// คืนรายชื่อสิทธิ์อันตรายที่มีใน bitfield/role นั้น (ว่าง = ปลอดภัย)
export function dangerousPermissionNames(input) {
  const bits = toPermissionBitfield(input);
  return Object.entries(DANGEROUS_PERMISSION_BITS)
    .filter(([, bit]) => (bits & bit) !== 0n)
    .map(([name]) => name);
}

export function isDangerousRole(input) {
  return dangerousPermissionNames(input).length > 0;
}

// ตรวจว่ายศนี้แจกอัตโนมัติได้หรือไม่
// role: discord.js Role หรืออ็อบเจ็กต์ { id, name, managed, permissions }
// คืน { ok, dangerousPermissions, reason } — reason เป็นข้อความไทยพร้อมแสดงผู้ใช้
export function assertGrantableRole(role, { guildId = '' } = {}) {
  if (!role || typeof role !== 'object') {
    return { ok: false, dangerousPermissions: [], reason: 'ไม่พบยศนี้ในเซิร์ฟเวอร์แล้ว' };
  }
  if (guildId && String(role.id || '') === String(guildId)) {
    return { ok: false, dangerousPermissions: [], reason: 'ห้ามแจกยศ @everyone อัตโนมัติ' };
  }
  if (role.managed) {
    return { ok: false, dangerousPermissions: [], reason: 'ยศนี้เป็นยศที่ระบบ/บอทอื่นจัดการ แจกเองไม่ได้' };
  }
  const dangerousPermissions = dangerousPermissionNames(role);
  if (dangerousPermissions.length > 0) {
    return {
      ok: false,
      dangerousPermissions,
      reason: `ยศ "${role.name || role.id}" มีสิทธิ์ระดับผู้ดูแล (${dangerousPermissions.join(', ')}) ห้ามแจก/ขายอัตโนมัติเด็ดขาด`
    };
  }
  return { ok: true, dangerousPermissions: [], reason: '' };
}

// กรองรายการร้านยศให้เหลือเฉพาะยศที่ขายได้
// items: [{ roleId, ... }], rolesById: Map หรืออ็อบเจ็กต์ roleId -> role
// รายการที่หายศไม่เจอหรือยศอันตรายจะถูกตัดออก (fail-closed)
export function filterGrantableRoleItems(items, rolesById) {
  const get = rolesById instanceof Map
    ? id => rolesById.get(String(id))
    : id => (rolesById ? rolesById[String(id)] : undefined);
  return (Array.isArray(items) ? items : []).filter(item => {
    const role = item && get(item.roleId);
    return Boolean(role) && assertGrantableRole(role).ok;
  });
}

// ห้องนี้อยู่ใน guild ที่คาดหวังหรือไม่ (กัน cross-guild)
// channel: discord.js channel ({ guildId } หรือ { guild: { id } }) หรือ { guild_id }
export function isChannelInGuild(channel, guildId) {
  const expected = String(guildId || '').trim();
  if (!channel || !/^\d{15,22}$/.test(expected)) return false;
  const actual = String(channel.guildId || channel.guild_id || channel.guild?.id || '').trim();
  return actual === expected;
}

// ห้องนี้เป็นห้อง Ticket จริงหรือไม่ (กันสั่งปิด/ลบห้องทั่วไปผ่านเส้นทาง ticket)
// เกณฑ์: ชื่อขึ้นต้น ticket- หรืออยู่ใต้หมวดหมู่ ticket ที่ตั้งไว้
export function isTicketChannel(channel, settings = {}) {
  if (!channel) return false;
  if (String(channel.name || '').startsWith('ticket-')) return true;
  const categoryId = String(settings.ticketCategoryId || '').trim();
  return Boolean(categoryId && String(channel.parentId || channel.parent_id || '') === categoryId);
}

// สิทธิ์ขั้นต่ำสำหรับลิงก์เชิญบอท แทน Administrator (permissions=8) เดิม
// เลือกเฉพาะที่ใช้จริงในโค้ด:
//   ViewChannel        เห็นห้องต่าง ๆ (จำเป็นพื้นฐาน)
//   SendMessages       โพสต์แผง/ประกาศ/ticket
//   EmbedLinks         การ์ด Embed ทุกใบ
//   AttachFiles        แนบไฟล์ transcript ticket / รูปการ์ด
//   ReadMessageHistory อ่านประวัติแชททำ transcript + เช็ก ticket เดิม
//   UseExternalEmojis  อีโมจิจากเซิร์ฟอื่นในการ์ดที่ผู้ใช้แต่ง
//   ManageMessages     Auto-Mod ลบข้อความผิดกฎ
//   ManageChannels     สร้าง/ลบห้อง ticket, สร้างโครงเซิร์ฟจาก แบบร่าง
//   ManageRoles        แจก/ถอดยศ (auto-role, verify, self-role, ร้านยศ, XP)
//   KickMembers        Anti-Raid เตะบัญชีอายุน้อยกว่าเกณฑ์
//   ChangeNickname     เปลี่ยนชื่อเล่นของบอทเองตามแบรนด์เซิร์ฟ
//   ModerateMembers    ยศ Staff ที่ แบบร่าง สร้าง + timeout งานดูแลสมาชิก
//   ManageGuildExpressions (บิต 30) จัดการอิโมจิที่มีอยู่แล้ว
//   CreateGuildExpressions (บิต 43) สร้างการแสดงความรู้สึก อัปโหลด
//        อิโมจิเคลื่อนไหว Google Noto เข้าเซิร์ฟเวอร์ต้องใช้ตัวนี้
//        ขอตัวเดียวไม่พอ กดจริงช่องอิโมจิว่าง 0/50 ก็ยังอัปโหลดไม่ได้
//        เพราะมีแค่จัดการ ไม่มีสร้าง ปุ่มตั๋วเลยไม่ขยับ
// ไม่ขอ: Administrator, ManageGuild, BanMembers, ManageWebhooks,
//        ManageNicknames, AddReactions (โค้ดไม่ได้ใช้)
export const BOT_INVITE_PERMISSION_BITS = Object.freeze({
  KickMembers: 1n << 1n,
  ManageChannels: 1n << 4n,
  ViewChannel: 1n << 10n,
  SendMessages: 1n << 11n,
  ManageMessages: 1n << 13n,
  EmbedLinks: 1n << 14n,
  AttachFiles: 1n << 15n,
  ReadMessageHistory: 1n << 16n,
  UseExternalEmojis: 1n << 18n,
  ChangeNickname: 1n << 26n,
  ManageRoles: 1n << 28n,
  ModerateMembers: 1n << 40n,
  ManageGuildExpressions: 1n << 30n,
  CreateGuildExpressions: 1n << 43n
});

export const BOT_INVITE_PERMISSIONS = Object.values(BOT_INVITE_PERMISSION_BITS)
  .reduce((acc, bit) => acc | bit, 0n)
  .toString();

export const BOT_INVITE_PERMISSION_NAMES = Object.freeze(Object.keys(BOT_INVITE_PERMISSION_BITS));
