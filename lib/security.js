import {
  SETUP_CATEGORIES, planBlueprintCategory, blueprintRoomCategoryId,
  setupCategoryKeyFromName
} from './autoSetup.js';

export function isValidDiscordId(raw) {
  return /^\d{15,22}$/.test(String(raw || '').trim());
}

export function applySecurityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

export function csvCell(value) {
  let s = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

export function isTrustedCookieMutation(req, isAllowedOriginFn) {
  const origin = req?.headers?.origin;
  if (origin) {
    return Boolean(isAllowedOriginFn(origin));
  }
  const authHeader = String(req?.headers?.authorization || '');
  if (authHeader.startsWith('Bearer ') && authHeader.slice(7).trim().length >= 16) {
    return true;
  }
  return false;
}

export function computeBlueprintDiff(blueprint = {}, resources = {}) {
  const liveRoles = Array.isArray(resources?.roles) ? resources.roles : [];
  const liveCats = Array.isArray(resources?.categories) ? resources.categories : [];
  const liveText = Array.isArray(resources?.textChannels) ? resources.textChannels : [];
  const liveVoice = Array.isArray(resources?.voiceChannels) ? resources.voiceChannels : [];

  const roleNames = new Set(liveRoles.map(r => String(r?.name || '').trim().toLowerCase()));
  const catNames = new Set(liveCats.map(c => String(c?.name || '').trim().toLowerCase()));
  const chNames = new Set(
    [...liveText, ...liveVoice].map(c => String(c?.name || '').trim().toLowerCase())
  );

  const toCreateRoles = [];
  const toSkipRoles = [];
  for (const r of Array.isArray(blueprint?.roles) ? blueprint.roles : []) {
    const name = String(r?.name || '').trim();
    if (!name) continue;
    if (roleNames.has(name.toLowerCase())) toSkipRoles.push(name);
    else toCreateRoles.push({ name, color: r.color || '#e12d84', perm: r.perm || 'member' });
  }

  const toCreateCats = [];
  const toSkipCats = [];
  const toCreateChannels = [];
  const toSkipChannels = [];
  // หมวดแบบร่างที่ทำหน้าที่เดียวกับหมวดหลักรวมเข้าหมวดหลักชุดเดียว
  // ตัวดูก่อนสร้างต้องโชว์หมวดหลักที่จะสร้างจริง ไม่โชว์ WELCOME
  // SHOP STAFF เป็นหมวดใหม่ซ้ำกับหมวดหลักที่มีอยู่แล้ว
  const liveCategoryKeys = new Set(liveCats
    .map(c => setupCategoryKeyFromName(c?.name || '')).filter(Boolean));
  const plannedCategoryKeys = new Set();

  for (const cat of Array.isArray(blueprint?.cats) ? blueprint.cats : []) {
    const catName = String(cat?.name || '').trim();
    if (!catName) continue;
    const catPlan = planBlueprintCategory(cat);
    const channels = Array.isArray(cat?.chs) ? cat.chs : [];
    const newChannels = channels.filter(ch => {
      const chName = String(ch?.name || '').trim();
      return chName && !chNames.has(chName.toLowerCase());
    });
    // หมวดหลักสร้างเฉพาะเมื่อมีห้องใหม่ต้องใช้หมวดนั้นจริง
    const targetKeys = [...new Set(newChannels
      .map(ch => blueprintRoomCategoryId(ch, catPlan)).filter(Boolean))];
    let createdUnified = false;
    for (const key of targetKeys) {
      if (liveCategoryKeys.has(key) || plannedCategoryKeys.has(key)) continue;
      plannedCategoryKeys.add(key);
      toCreateCats.push(SETUP_CATEGORIES[key].name);
      createdUnified = true;
    }
    const needsBlueprintCat = newChannels.some(ch => !blueprintRoomCategoryId(ch, catPlan));
    if (needsBlueprintCat) {
      if (catNames.has(catName.toLowerCase())) toSkipCats.push(catName);
      else toCreateCats.push(catName);
    } else if (!createdUnified
      || (catPlan.categoryId && liveCategoryKeys.has(catPlan.categoryId))) {
      const label = catPlan.categoryId
        ? `${catName} → ${SETUP_CATEGORIES[catPlan.categoryId].name}` : catName;
      toSkipCats.push(label);
    }

    for (const ch of channels) {
      const chName = String(ch?.name || '').trim();
      if (!chName) continue;
      if (chNames.has(chName.toLowerCase())) {
        toSkipChannels.push(chName);
      } else {
        const targetKey = blueprintRoomCategoryId(ch, catPlan);
        toCreateChannels.push({
          name: chName,
          category: targetKey ? SETUP_CATEGORIES[targetKey].name : catName,
          type: ch.type === 'voice' ? 'voice' : 'text',
          access: ch.access || 'public'
        });
      }
    }
  }

  return {
    toCreateRoles,
    toSkipRoles,
    toCreateCats,
    toSkipCats,
    toCreateChannels,
    toSkipChannels,
    summary: {
      createRolesCount: toCreateRoles.length,
      skipRolesCount: toSkipRoles.length,
      createCatsCount: toCreateCats.length,
      skipCatsCount: toSkipCats.length,
      createChannelsCount: toCreateChannels.length,
      skipChannelsCount: toSkipChannels.length
    }
  };
}

// --- High-privilege Discord permission checks ---------------------------------
// สิทธิ์ระดับสูงที่ทำให้ยศ/สมาชิกอันตรายหากถูกมอบให้คนทั่วไปหรือบอทภายนอก
// ใช้ตรวจก่อนมอบยศอัตโนมัติ, self-role, scheduled embed, แบบร่าง ฯลฯ
export const HIGH_PRIVILEGE_PERMISSIONS = Object.freeze([
  'Administrator',
  'ManageRoles',
  'ManageChannels',
  'ManageGuild',
  'BanMembers',
  'KickMembers',
  'ManageWebhooks'
]);

// ค่าบิตตาม Discord PermissionFlagsBits (discord.js)
export const HIGH_PRIVILEGE_PERMISSION_BITS = Object.freeze({
  KickMembers: 1n << 1n,
  BanMembers: 1n << 2n,
  Administrator: 1n << 3n,
  ManageChannels: 1n << 4n,
  ManageGuild: 1n << 5n,
  ManageRoles: 1n << 28n,
  ManageWebhooks: 1n << 29n
});

const HIGH_PRIVILEGE_BY_NORMALIZED_NAME = new Map(
  HIGH_PRIVILEGE_PERMISSIONS.map(name => [name.toLowerCase().replace(/[^a-z0-9]/g, ''), name])
);

function normalizePermissionName(raw) {
  return HIGH_PRIVILEGE_BY_NORMALIZED_NAME.get(
    String(raw || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  ) || null;
}

function namesFromBitfield(bits) {
  let value;
  try {
    value = BigInt(bits);
  } catch {
    return [];
  }
  return HIGH_PRIVILEGE_PERMISSIONS.filter(
    name => (value & HIGH_PRIVILEGE_PERMISSION_BITS[name]) === HIGH_PRIVILEGE_PERMISSION_BITS[name]
  );
}

/**
 * คืนรายชื่อสิทธิ์ระดับสูงที่พบจาก input หลายรูปแบบ:
 * - discord.js PermissionsBitField (มี .has() / .toArray() / .bitfield)
 * - role/member object ที่มี .permissions หรือ .memberPermissions
 * - bitfield เป็น bigint / number / numeric string
 * - array/Set ของชื่อสิทธิ์หรือค่าบิต
 * - ชื่อสิทธิ์เดี่ยว หรือ plain object map { Administrator: true }
 */
export function listHighPrivilegePermissions(input) {
  if (input == null) return [];

  if (typeof input === 'bigint' || typeof input === 'number') {
    return namesFromBitfield(input);
  }

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (/^\d+$/.test(trimmed)) return namesFromBitfield(trimmed);
    const name = normalizePermissionName(trimmed);
    return name ? [name] : [];
  }

  if (Array.isArray(input) || input instanceof Set) {
    const found = new Set();
    for (const item of input) {
      for (const name of listHighPrivilegePermissions(item)) found.add(name);
    }
    return HIGH_PRIVILEGE_PERMISSIONS.filter(name => found.has(name));
  }

  if (typeof input === 'object') {
    // role / member / interaction-like wrappers
    if ('permissions' in input) return listHighPrivilegePermissions(input.permissions);
    if ('memberPermissions' in input) return listHighPrivilegePermissions(input.memberPermissions);

    if (typeof input.has === 'function') {
      return HIGH_PRIVILEGE_PERMISSIONS.filter(name => {
        try {
          // checkAdmin=false: รายงานเฉพาะสิทธิ์ที่มีจริง ไม่ให้ Administrator
          // อย่างเดียวทำให้ดูเหมือนมีครบทุกสิทธิ์
          if (input.has(HIGH_PRIVILEGE_PERMISSION_BITS[name], false)) return true;
        } catch { /* ลองแบบชื่อด้านล่าง */ }
        try {
          return Boolean(input.has(name, false));
        } catch {
          return false;
        }
      });
    }

    if (typeof input.toArray === 'function') {
      try {
        return listHighPrivilegePermissions(input.toArray());
      } catch { /* ตกไปตรวจ bitfield / map */ }
    }

    if ('bitfield' in input) return listHighPrivilegePermissions(input.bitfield);

    // plain object map เช่น { administrator: true, manage_roles: true }
    const found = new Set();
    for (const [key, value] of Object.entries(input)) {
      if (!value) continue;
      const name = normalizePermissionName(key);
      if (name) found.add(name);
    }
    return HIGH_PRIVILEGE_PERMISSIONS.filter(name => found.has(name));
  }

  return [];
}

export function hasHighPrivilegePermission(input) {
  return listHighPrivilegePermissions(input).length > 0;
}

// ชื่อสั้นสำหรับเรียกใช้ทั่วไป
export const hasHighPrivilege = hasHighPrivilegePermission;

// ตรวจยศ (role) โดยตรง: role.permissions หรือ role เอง
export function isHighPrivilegeRole(role) {
  return hasHighPrivilegePermission(role);
}
