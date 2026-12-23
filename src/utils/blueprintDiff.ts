import type { Blueprint } from '../types';

export interface ExistingGuildSnapshot {
  categories: { id: string; name: string }[];
  textChannels: { id: string; name: string }[];
  roles: { id: string; name: string }[];
}

export interface BlueprintDiffResult {
  newCategories: string[];
  existingCategories: string[];
  newChannels: string[];
  existingChannels: string[];
  newRoles: string[];
  existingRoles: string[];
}

function normName(s: string): string {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
}

function normCatOrRole(s: string): string {
  return String(s || '').trim().toLowerCase();
}

// หมวดหลักชุดเดียวกับ lib/autoSetup.js ฝั่งบอท หมวดแบบร่างที่ทำหน้าที่
// เดียวกัน (WELCOME / SHOP / STAFF ชื่อแต่งหรือชื่อไทยใกล้กัน) รวมเข้า
// หมวดหลัก ไม่โชว์เป็นหมวดใหม่ซ้ำเชิงหน้าที่ในตัวดูก่อนสร้าง
const SETUP_CATEGORY_NAMES: Record<string, string> = {
  start: '📌 เริ่มต้นใช้งาน',
  shop: '🛍️ ร้านค้าและบริการ',
  community: '💬 ชุมชน',
  staff: '🔒 ทีมงาน'
};

const ROOM_CATEGORY: Record<string, string> = {
  welcome: 'start', verify: 'start',
  shop: 'shop', ticket: 'shop', cards: 'shop',
  general: 'community', events: 'community', showcase: 'community',
  study: 'community', voice: 'community',
  staff: 'staff', alerts: 'staff'
};

const SMALL_CAPS: Record<string, string> = {
  'ᴀ': 'a', 'ʙ': 'b', 'ᴄ': 'c', 'ᴅ': 'd', 'ᴇ': 'e', 'ꜰ': 'f', 'ғ': 'f',
  'ɢ': 'g', 'ʜ': 'h', 'ɪ': 'i', 'ᴊ': 'j', 'ᴋ': 'k', 'ʟ': 'l', 'ᴍ': 'm',
  'ɴ': 'n', 'ᴏ': 'o', 'ᴘ': 'p', 'ǫ': 'q', 'ʀ': 'r', 'ꜱ': 's', 'ᴛ': 't',
  'ᴜ': 'u', 'ᴠ': 'v', 'ᴡ': 'w', 'ʏ': 'y', 'ᴢ': 'z'
};

function coreName(s: string): string {
  return String(s || '')
    .normalize('NFKC')
    .replace(/[ᴀʙᴄᴅᴇꜰғɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ]/g, ch => SMALL_CAPS[ch] || ch)
    .toLowerCase()
    .replace(/[^a-z0-9\u0E00-\u0E7F]/g, '');
}

function categoryKeyFromName(name: string): string {
  const core = coreName(name);
  if (!core || core === 'ห้องตั๋ว') return '';
  for (const [key, label] of Object.entries(SETUP_CATEGORY_NAMES)) {
    if (core === coreName(label)) return key;
  }
  const aliases: [string, string[]][] = [
    ['staff', ['ทีมงาน', 'ทีมดูแล', 'staff', 'officers', 'moderators']],
    ['start', ['เริ่มต้น', 'ต้อนรับ', 'welcome', 'infoverify']],
    ['shop', ['ร้านค้า', 'หน้าร้าน', 'ร้านเกม', 'ร้านด้อม', 'ร้านแคลน', 'shop', 'storefront', 'ticket']],
    ['community', ['ชุมชน', 'พูดคุย', 'community']]
  ];
  for (const [key, words] of aliases) {
    if (words.some(word => core.includes(word))) return key;
  }
  return '';
}

function roomCategoryKey(ch: { name: string; tag?: string }): string {
  const tag = String(ch.tag || '');
  if (ROOM_CATEGORY[tag]) return ROOM_CATEGORY[tag];
  const core = coreName(ch.name).replace(/\d+$/, '');
  const roomCores: Record<string, string[]> = {
    welcome: ['ต้อนรับ', 'welcome'],
    verify: ['ยืนยันตัวตน', 'verify'],
    shop: ['หน้าร้าน', 'ร้านเกม', 'ร้านค้า', 'shop'],
    ticket: ['ติดต่อทีมงาน', 'ขอความช่วยเหลือ', 'เปิดตั๋ว', 'contactteam'],
    cards: ['การ์ดลูมาดริฟต์', 'เปิดซองการ์ด'],
    staff: ['ห้องทีมงาน', 'ห้องทีมดูแล', 'staff'],
    alerts: ['แจ้งเตือนระบบ', 'แจ้งเตือนออเดอร์', 'adminlogs', 'systemalerts'],
    general: ['พูดคุยทั่วไป', 'คุยทั่วไป', 'general']
  };
  for (const [key, cores] of Object.entries(roomCores)) {
    if (cores.includes(core)) return ROOM_CATEGORY[key] || '';
  }
  return '';
}

export function computeBlueprintDiff(bp: Blueprint, existing: ExistingGuildSnapshot): BlueprintDiffResult {
  const catSet = new Set((existing.categories || []).map(c => normCatOrRole(c.name)));
  const liveCategoryKeys = new Set((existing.categories || [])
    .map(c => categoryKeyFromName(c.name)).filter(Boolean));
  const chSet = new Set((existing.textChannels || []).map(c => normName(c.name)));
  const roleSet = new Set((existing.roles || []).map(r => normCatOrRole(r.name)));

  const newCategories: string[] = [];
  const existingCategories: string[] = [];
  const newChannels: string[] = [];
  const existingChannels: string[] = [];
  const newRoles: string[] = [];
  const existingRoles: string[] = [];
  const plannedCategoryKeys = new Set<string>();

  for (const c of bp.cats || []) {
    const channels = c.chs || [];
    const newInCat = channels.filter(ch => !chSet.has(normName(ch.name)));
    // หน้าที่ของหมวดนี้จากห้องระบบข้างในก่อน ไม่มีห้องระบบใช้ชื่อหมวด
    const roomKeys = [...new Set(channels.map(roomCategoryKey).filter(Boolean))];
    const catKey = roomKeys.length === 1 ? roomKeys[0] : categoryKeyFromName(c.name);
    const targetOf = (ch: { name: string; tag?: string }) =>
      roomCategoryKey(ch) || (roomKeys.length <= 1 ? catKey : '');

    let createdUnified = false;
    for (const key of [...new Set(newInCat.map(targetOf).filter(Boolean))]) {
      if (liveCategoryKeys.has(key) || plannedCategoryKeys.has(key)) continue;
      plannedCategoryKeys.add(key);
      newCategories.push(SETUP_CATEGORY_NAMES[key]);
      createdUnified = true;
    }
    const needsBlueprintCat = newInCat.some(ch => !targetOf(ch));
    if (needsBlueprintCat) {
      if (catSet.has(normCatOrRole(c.name))) {
        existingCategories.push(c.name);
      } else {
        newCategories.push(c.name);
      }
    } else if (!createdUnified || (catKey && liveCategoryKeys.has(catKey))) {
      existingCategories.push(catKey
        ? `${c.name} → ${SETUP_CATEGORY_NAMES[catKey]}` : c.name);
    }
    for (const ch of channels) {
      if (chSet.has(normName(ch.name))) {
        existingChannels.push(ch.name);
      } else {
        newChannels.push(ch.name);
      }
    }
  }

  for (const r of bp.roles || []) {
    if (roleSet.has(normCatOrRole(r.name))) {
      existingRoles.push(r.name);
    } else {
      newRoles.push(r.name);
    }
  }

  return {
    newCategories,
    existingCategories,
    newChannels,
    existingChannels,
    newRoles,
    existingRoles
  };
}
