// autoSetup.js — แผนตั้งค่าเซิร์ฟเวอร์และส่งมอบหลังซื้อ แบบตรรกะล้วน
// ชั้นบอทเป็นคนสร้างห้อง/ยศ/วางแผงจริง ไฟล์นี้บอกแค่ว่าต้องทำอะไร
// ลำดับไหน อะไรทำซ้ำได้ และอะไรต้องรอเจ้าของ จะได้เทสต์โดยไม่เปิด Discord
import { isSimulatedOrder } from './simulatedOrder.js';

export const SETUP_TEMPLATES = Object.freeze({
  shop: Object.freeze({
    id: 'shop', labelTh: 'ร้านค้า', emoji: '🛍️',
    memberRole: 'สมาชิก', staffRole: 'ทีมงานร้าน', customerRole: 'ลูกค้า',
    rooms: Object.freeze([
      ['welcome', '👋・ต้อนรับ', 'public', 'ทักสมาชิกใหม่และบอกทางยืนยันตัวตน'],
      ['verify', '🛡️・ยืนยันตัวตน', 'public', 'กดปุ่มเดียวรับยศสมาชิก'],
      ['shop', '🛍️・หน้าร้าน', 'member', 'กดปุ่มเปิดร้านและซื้อของ'],
      ['ticket', '🎫・ติดต่อทีมงาน', 'member', 'กดปุ่มเปิดห้องคุยส่วนตัว'],
      ['cards', '🐾・การ์ดลูมาดริฟต์', 'member', 'เปิดซองและสะสมการ์ดต้นฉบับ'],
      ['staff', '🔒・ห้องทีมงาน', 'staff', 'แผงหลักและคุยงานภายใน'],
      ['alerts', '🔔・แจ้งเตือนระบบ', 'staff', 'ออเดอร์ เหตุการณ์ และกัน raid']
    ])
  }),
  community: Object.freeze({
    id: 'community', labelTh: 'ชุมชน', emoji: '💬',
    memberRole: 'สมาชิก', staffRole: 'ทีมดูแลชุมชน', customerRole: 'สมาชิกประจำ',
    rooms: Object.freeze([
      ['welcome', '👋・ต้อนรับ', 'public', 'แนะนำตัวและอ่านกฎชุมชน'],
      ['verify', '🛡️・ยืนยันตัวตน', 'public', 'กดปุ่มเดียวรับยศสมาชิก'],
      ['general', '💬・พูดคุยทั่วไป', 'member', 'คุยกันทุกวัน'],
      ['ticket', '🎫・ขอความช่วยเหลือ', 'member', 'กดปุ่มเปิดห้องคุยกับทีมดูแล'],
      ['cards', '🐾・การ์ดลูมาดริฟต์', 'member', 'เปิดซองและสะสมการ์ดต้นฉบับ'],
      ['staff', '🔒・ห้องทีมดูแล', 'staff', 'แผงหลักและคุยงานดูแล'],
      ['alerts', '🔔・แจ้งเตือนระบบ', 'staff', 'เหตุการณ์และกัน raid']
    ])
  }),
  game: Object.freeze({
    id: 'game', labelTh: 'เกมการ์ด', emoji: '🐾',
    memberRole: 'ผู้เล่น', staffRole: 'ทีมงานเกม', customerRole: 'นักสะสม',
    rooms: Object.freeze([
      ['welcome', '👋・ต้อนรับผู้เล่น', 'public', 'เริ่มเล่นและอ่านกติกา'],
      ['verify', '🛡️・ยืนยันตัวตน', 'public', 'กดปุ่มเดียวรับยศผู้เล่น'],
      ['cards', '🐾・เปิดซองการ์ด', 'member', 'เปิดซอง รับเหรียญ และเทรด'],
      ['shop', '🛍️・ร้านเกม', 'member', 'กดปุ่มซื้อของแต่งและแพ็กของร้านเอง'],
      ['ticket', '🎫・ติดต่อทีมงาน', 'member', 'กดปุ่มเปิดห้องคุยส่วนตัว'],
      ['staff', '🔒・ห้องทีมงาน', 'staff', 'แผงหลักและคุยงานภายใน'],
      ['alerts', '🔔・แจ้งเตือนระบบ', 'staff', 'ออเดอร์ เหตุการณ์ และกัน raid']
    ])
  })
});

// หมวดหมู่ห้องชุดเดียวใช้ร่วมกันทุกทาง ทั้งตัวสร้างเซิร์ฟจากแบบร่าง
// และปุ่มตั้งค่าทั้งหมด สิทธิ์หมวดตรงกับห้องข้างใน (สาธารณะ/สมาชิก/ทีมงาน)
// ชื่อหมวดจากแบบร่างที่ทำหน้าที่เดียวกัน (WELCOME / SHOP / STAFF ชื่อแต่ง
// หรือชื่อไทยใกล้กัน) ต้องรวมเข้าหมวดชุดนี้ ไม่สร้างหมวดซ้ำเชิงหน้าที่อีก
// ห้องระบบเดิมที่ค้างอยู่ใต้หมวดชื่อเดียวกัน ย้ายเข้าหมวดหลักให้
// ห้องที่เจ้าของตั้งชื่อเองคนละหน้าที่ ไม่แตะหมวดของเขา
export const SETUP_CATEGORIES = Object.freeze({
  start: Object.freeze({
    id: 'start', name: '📌 เริ่มต้นใช้งาน', visibility: 'public',
    roomKeys: Object.freeze(['welcome', 'verify'])
  }),
  shop: Object.freeze({
    id: 'shop', name: '🛍️ ร้านค้าและบริการ', visibility: 'member',
    roomKeys: Object.freeze(['shop', 'ticket', 'cards'])
  }),
  community: Object.freeze({
    id: 'community', name: '💬 ชุมชน', visibility: 'member',
    roomKeys: Object.freeze(['general', 'events', 'showcase', 'study', 'voice'])
  }),
  staff: Object.freeze({
    id: 'staff', name: '🔒 ทีมงาน', visibility: 'staff',
    roomKeys: Object.freeze(['staff', 'alerts'])
  })
});

export function categoryForRoomKey(roomKey = '') {
  const key = String(roomKey || '');
  return Object.values(SETUP_CATEGORIES).find(c => c.roomKeys.includes(key)) || null;
}

// ชื่อหมวดจากแบบร่าง/เทมเพลตเก่าที่ทำหน้าที่เดียวกับหมวดหลัก
// เทียบหลังตัดของแต่งและแปลงตัวอักษรเล็กแต่งเป็นตัวปกติแล้ว
// หมวดห้องตั๋วส่วนตัว (ห้องตั๋ว) เป็นคนละหน้าที่ ไม่รวมเข้าหมวดร้านค้า
const SETUP_CATEGORY_ALIASES = Object.freeze([
  Object.freeze(['staff', Object.freeze(['ทีมงาน', 'ทีมดูแล', 'staff', 'officers', 'moderators'])]),
  Object.freeze(['start', Object.freeze(['เริ่มต้น', 'ต้อนรับ', 'welcome', 'infoverify'])]),
  Object.freeze(['shop', Object.freeze([
    'ร้านค้าและบริการ', 'ร้านค้า', 'หน้าร้าน', 'ร้านเกม', 'ร้านด้อม', 'ร้านแคลน',
    'shop', 'storefront', 'ticket'
  ])]),
  Object.freeze(['community', Object.freeze(['ชุมชน', 'พูดคุย', 'community'])])
]);

export function setupCategoryKeyFromName(name = '') {
  const core = normalizeSetupRoomName(name);
  if (!core || core === 'ห้องตั๋ว') return '';
  for (const def of Object.values(SETUP_CATEGORIES)) {
    if (core === normalizeSetupRoomName(def.name)) return def.id;
  }
  for (const [id, aliases] of SETUP_CATEGORY_ALIASES) {
    if (aliases.some(alias => core.includes(alias))) return id;
  }
  return '';
}

const BLUEPRINT_SYSTEM_TAGS = Object.freeze([
  'welcome', 'verify', 'shop', 'ticket', 'cards', 'staff', 'alerts',
  'general', 'events', 'showcase', 'study', 'voice'
]);

// ห้องในแบบร่างห้องนี้คือห้องระบบชนิดไหน ใช้ป้าย tag ก่อน ไม่มีป้าย
// ใช้แกนชื่อห้องตัดสิน ชื่อยาวกว่าห้องระบบเป็นห้องของเจ้าของเอง
export function blueprintRoomSystemKey(channel = {}) {
  if (channel?.type === 'voice') {
    return channel?.tag === 'voice' ? 'voice' : '';
  }
  if (BLUEPRINT_SYSTEM_TAGS.includes(channel?.tag)) return channel.tag;
  return setupRoomKeyFromDecoratedName(channel?.name || '');
}

/**
 * วางแผนหมวดของแบบร่างหนึ่งหมวดให้รวมเข้าหมวดหลักชุดเดียว
 * ดูห้องข้างในก่อน: ห้องระบบทุกห้องอยู่หมวดหลักเดียวกัน ใช้หมวดนั้น
 * ห้องระบบกระจายหลายหมวดหลัก ไม่สร้างหมวดแบบร่างให้ห้องระบบ
 * แต่ละห้องไปหมวดหลักของตัวเอง ห้องแต่งเองที่เหลือใช้หมวดแบบร่าง
 * ไม่มีห้องระบบเลย ใช้ชื่อหมวดเทียบหน้าที่แทน (WELCOME/SHOP/STAFF)
 * คืน { categoryId, source: rooms|name|mixed|'', systemKeys,
 *        needsBlueprintCategory } needsBlueprintCategory คือยังมีห้อง
 * ที่ต้องใช้หมวดชื่อเดิมของแบบร่างอยู่จริง ไม่สร้างหมวดเปล่าเผื่อไว้
 */
export function planBlueprintCategory(cat = {}) {
  const channels = Array.isArray(cat?.chs) ? cat.chs
    : Array.isArray(cat?.channels) ? cat.channels : [];
  const systemKeys = channels.map(blueprintRoomSystemKey).filter(Boolean);
  const categoryIds = [...new Set(systemKeys
    .map(key => categoryForRoomKey(key)?.id).filter(Boolean))];
  let categoryId = '';
  let source = '';
  if (categoryIds.length === 1) {
    categoryId = categoryIds[0];
    source = 'rooms';
  } else if (categoryIds.length > 1) {
    source = 'mixed';
  } else {
    categoryId = setupCategoryKeyFromName(cat?.name || '');
    source = categoryId ? 'name' : '';
  }
  const plan = { categoryId, source, systemKeys };
  plan.needsBlueprintCategory = channels.length === 0
    ? !categoryId
    : channels.some(ch => !blueprintRoomCategoryId(ch, plan));
  return plan;
}

// ห้องในแบบร่างต้องไปอยู่หมวดหลักไหน คืน '' ถ้าเป็นห้องแต่งเอง
// ที่ไม่ได้รวมเข้าหมวดหลัก ให้ใช้หมวดชื่อเดิมของแบบร่างแทน
export function blueprintRoomCategoryId(channel = {}, catPlan = {}) {
  const key = blueprintRoomSystemKey(channel);
  if (key) return categoryForRoomKey(key)?.id || '';
  return catPlan?.categoryId || '';
}

export const ROLE_PERMISSION_MAP = Object.freeze([
  Object.freeze({ role: 'member', labelTh: 'สมาชิก/ผู้เล่น', sees: Object.freeze(['welcome', 'verify', 'shop', 'ticket', 'cards', 'general']), grant: 'auto', noteTh: 'ไม่มีสิทธิ์ผู้ดูแล แจกหลังยืนยันตัวตนได้' }),
  Object.freeze({ role: 'customer', labelTh: 'ลูกค้า/นักสะสม', sees: Object.freeze(['welcome', 'verify', 'shop', 'ticket', 'cards', 'general']), grant: 'purchase', noteTh: 'ให้หลังจ่ายครบเท่านั้น ไม่มีสิทธิ์ผู้ดูแล' }),
  Object.freeze({ role: 'staff', labelTh: 'ทีมงาน', sees: Object.freeze(['welcome', 'verify', 'shop', 'ticket', 'cards', 'general', 'staff', 'alerts']), grant: 'manual-only', noteTh: 'เจ้าของกดให้คนจริงเอง บอทไม่แจกเอง' })
]);

// ชุมชนเริ่มเล็กก่อน: สร้างแค่ห้องพื้นฐานที่คนใช้จริงตั้งแต่วันแรก
// ห้องที่เหลือปลดล็อกทีหลังตามความสนใจของสมาชิก ไม่สร้างห้องเปล่ารอไว้รกเซิร์ฟ
// ร้านกับเกมการ์ดสร้างครบเลย เพราะห้องทุกห้องผูกกับแผงขาย/แผงเกมอยู่แล้ว
export const STARTER_ROOM_KEYS = Object.freeze({
  shop: Object.freeze(['welcome', 'verify', 'shop', 'ticket', 'cards', 'staff', 'alerts']),
  community: Object.freeze(['welcome', 'verify', 'general', 'staff', 'alerts']),
  game: Object.freeze(['welcome', 'verify', 'cards', 'shop', 'ticket', 'staff', 'alerts'])
});

/**
 * กดตั้งค่าทั้งหมดรอบนี้ต้องวางแผงร้านค้าไหม
 * แบบร้านค้า/เกมการ์ดมีห้องหน้าร้านในชุดเริ่มต้น วางเสมอ
 * แบบชุมชนเริ่มเล็ก ไม่สร้างห้องหน้าร้านรกเซิร์ฟที่ยังไม่ขายอะไร
 * แต่ถ้ามีของขายตั้งไว้จริง หรือเคยปลดล็อกห้องหน้าร้านของระบบแล้ว
 * ร้านถือว่าเปิดใช้อยู่ ต้องวางแผงให้จบ เดิมข้ามขั้นนี้ตลอด
 * แผงหลักเลยค้างรอตั้งค่า 7/8 ทั้งที่กดตั้งค่าทั้งหมดกี่รอบก็ไม่วางแผง
 */
export function shouldPlaceShopPanelOnSetup({
  templateId = '', roleShopItemCount = 0, hasStoredShopRoom = false
} = {}) {
  const starter = STARTER_ROOM_KEYS[templateId] || STARTER_ROOM_KEYS.shop;
  if (starter.includes('shop')) return true;
  return Number(roleShopItemCount) > 0 || hasStoredShopRoom === true;
}

// แพ็กความสนใจ: เจ้าของกดเลือกจากเมนูเดียวในห้องทีมงาน ระบบสร้างห้องให้เลย
// ห้องที่เทมเพลตมีอยู่แล้วแต่ไม่ได้สร้างตอนเริ่ม (ตั๋ว/การ์ดของชุมชน) ใช้ชื่อเดิม
export const INTEREST_PACKS = Object.freeze([
  Object.freeze({
    id: 'cards', labelTh: 'การ์ดลูมาดริฟต์', emoji: '🐾',
    descTh: 'ห้องเปิดซอง สะสมการ์ดต้นฉบับ และเทรดกัน',
    rooms: Object.freeze([Object.freeze(['cards', '🐾・การ์ดลูมาดริฟต์', 'member', 'เปิดซองและสะสมการ์ดต้นฉบับ', 'text'])])
  }),
  Object.freeze({
    id: 'shop', labelTh: 'ร้านค้า', emoji: '🛍️',
    descTh: 'หน้าร้านกดปุ่มซื้อของของเซิร์ฟเวอร์เอง',
    rooms: Object.freeze([Object.freeze(['shop', '🛍️・หน้าร้าน', 'member', 'กดปุ่มเปิดร้านและซื้อของ', 'text'])])
  }),
  Object.freeze({
    id: 'help', labelTh: 'ขอความช่วยเหลือ', emoji: '🎫',
    descTh: 'ปุ่มเปิดห้องคุยส่วนตัวกับทีมดูแล',
    rooms: Object.freeze([Object.freeze(['ticket', '🎫・ขอความช่วยเหลือ', 'member', 'กดปุ่มเปิดห้องคุยกับทีมดูแล', 'text'])])
  }),
  Object.freeze({
    id: 'events', labelTh: 'กิจกรรมและโหวต', emoji: '🎉',
    descTh: 'นัดกิจกรรม โหวตหัวข้อ และประกาศรอบพิเศษ',
    rooms: Object.freeze([Object.freeze(['events', '🎉・กิจกรรมและโหวต', 'member', 'กิจกรรมของชุมชนเอง ประกาศกติกาให้ชัด', 'text'])])
  }),
  Object.freeze({
    id: 'showcase', labelTh: 'โชว์ผลงาน', emoji: '🎨',
    descTh: 'แชร์งาน รูป และผลงานของตัวเอง',
    rooms: Object.freeze([Object.freeze(['showcase', '🎨・โชว์ผลงาน', 'member', 'โพสต์เฉพาะงานของตัวเอง', 'text'])])
  }),
  Object.freeze({
    id: 'study', labelTh: 'ถาม-ตอบ / เรียน', emoji: '📚',
    descTh: 'ถามเรื่องที่ติด ช่วยกันตอบและแชร์ความรู้',
    rooms: Object.freeze([Object.freeze(['study', '📚・ถาม-ตอบ', 'member', 'ถามและช่วยกันตอบ แชร์ความรู้ที่ตรวจแล้ว', 'text'])])
  }),
  Object.freeze({
    id: 'voice', labelTh: 'ห้องเสียง', emoji: '🔊',
    descTh: 'คุยเสียงรวมตัวกันแบบสบาย ๆ',
    rooms: Object.freeze([Object.freeze(['voice', '🔊・ห้องเสียงรวม', 'member', '', 'voice'])])
  })
]);

export const INTEREST_PACK_BY_ID = Object.freeze(
  Object.fromEntries(INTEREST_PACKS.map(p => [p.id, p]))
);

/**
 * วางแผนปลดล็อกหมวดตามความสนใจ: เลือกแพ็กไหน สร้างห้องของแพ็กนั้น
 * ห้องที่มีอยู่แล้ว (existingRooms มี id หรือห้องอยู่ในชุดเริ่มต้น) ไม่สร้างซ้ำ
 * คืน { create: [{key,name,visibility,topic,type,packId}], unlocked, locked, unknown }
 */
export function planInterestUnlock(templateId = 'community', interestIds = [], existingRooms = {}) {
  const tpl = SETUP_TEMPLATES[templateId] || SETUP_TEMPLATES.community;
  const starter = new Set(STARTER_ROOM_KEYS[tpl.id] || []);
  const existing = existingRooms && typeof existingRooms === 'object' ? existingRooms : {};
  const picked = [...new Set((Array.isArray(interestIds) ? interestIds : []).map(String))];
  const create = [];
  const unlocked = [];
  const unknown = [];
  for (const id of picked) {
    const pack = INTEREST_PACK_BY_ID[id];
    if (!pack) { unknown.push(id); continue; }
    unlocked.push(id);
    for (const [key, name, visibility, topic, type] of pack.rooms) {
      if (starter.has(key) || idOk(existing[key])) continue;
      if (create.some(r => r.key === key)) continue;
      create.push({ key, name, visibility, topic, type: type || 'text', packId: id });
    }
  }
  return {
    create,
    unlocked,
    locked: INTEREST_PACKS.map(p => p.id).filter(id => !unlocked.includes(id)),
    unknown
  };
}

/**
 * คู่มือเริ่มต้นที่ตัวติดตั้งวางให้เองในห้องทีมงาน อ่านจบกดต่อได้เลย
 * ไม่ต้องพิมพ์คำสั่งสักตัว เหลือแค่เรื่องที่เจ้าของต้องทำเองจริง ๆ
 */
export function buildStarterGuide(templateId = 'shop', { guildName = '' } = {}) {
  const tpl = SETUP_TEMPLATES[templateId] || SETUP_TEMPLATES.shop;
  // ชื่อเซิร์ฟเวอร์ยาวตัดด้วยหน่วยอักษรที่คนเห็น ไม่ตัดกลางสระ/วรรณยุกต์
  // หรือกลางอิโมจิ และกันที่ให้คำนำหน้ากับชื่อแบบครบ หัวข้อคู่มือจึง
  // ไม่จบกลางประโยคหรือกลางวงเล็บอีก
  const rawName = String(guildName || '').replace(/@(everyone|here)/gi, '@\u200b$1').trim();
  const graphemes = typeof Intl !== 'undefined' && Intl.Segmenter
    ? [...new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(rawName)].map(s => s.segment)
    : [...rawName];
  const frame = `คู่มือเริ่มต้น —  (แบบ${tpl.labelTh})`;
  const frameGraphemes = typeof Intl !== 'undefined' && Intl.Segmenter
    ? [...new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(frame)].length
    : [...frame].length;
  const nameBudget = Math.max(0, 62 - frameGraphemes);
  const name = graphemes.length > nameBudget
    ? `${graphemes.slice(0, Math.max(0, nameBudget - 1)).join('').trimEnd()}…`
    : rawName;
  const lines = [
    'สมาชิกใหม่กดปุ่มในห้องยืนยันตัวตน รับยศแล้วเข้าห้องอื่นได้เลย',
    tpl.id === 'community'
      ? 'ตอนนี้มีแค่ห้องพื้นฐานก่อน อยากได้ห้องเพิ่ม กดเลือกความสนใจจากเมนูด้านล่าง ระบบสร้างให้ทันที'
      : 'แผงร้าน แผงตั๋ว และแผงการ์ดวางไว้ในห้องของมันแล้ว สมาชิกกดปุ่มใช้ได้เลย',
    'เจ้าของกดปุ่มแผงหลักในห้องนี้ เห็นสถานะทุกระบบและงานที่ยังค้างในที่เดียว',
    'กัน raid เปิดแบบปกติให้แล้ว เจอของน่าสงสัยจะแจ้งในห้องแจ้งเตือน ไม่เตะใครเอง'
  ];
  return {
    templateId: tpl.id,
    titleTh: `คู่มือเริ่มต้น${name ? ` — ${name}` : ''} (แบบ${tpl.labelTh})`,
    lines,
    ownerLinesTh: [
      'กดให้ยศทีมงานกับคนที่ไว้ใจเอง บอทไม่แจกยศนี้ให้ใคร',
      ...(tpl.id === 'community' ? [] : ['กรอกเบอร์รับเงินครั้งเดียวตอนพร้อมขายจริง จากปุ่มตั้งค่าในแผงหลัก'])
    ]
  };
}

const idOk = v => /^\d{15,22}$/.test(String(v || ''));

export function buildAutoSetupPlan(templateId = 'shop', settings = {}, existing = {}) {
  const tpl = SETUP_TEMPLATES[templateId] || SETUP_TEMPLATES.shop;
  const s = settings || {};
  const rooms = existing.rooms || {};
  const starterKeys = STARTER_ROOM_KEYS[tpl.id] || tpl.rooms.map(r => r[0]);
  const starterRooms = tpl.rooms.filter(([key]) => starterKeys.includes(key));
  const steps = [
    { id: 'roles', labelTh: 'สร้างยศสมาชิก ลูกค้า และทีมงาน', done: idOk(s.autoRoleId) && idOk(s.staffRoleId) },
    ...starterRooms.map(([key, name, visibility, topic]) => {
      const roomId = idOk(rooms[key]) ? rooms[key] : (idOk(s[`${key}ChannelId`]) ? s[`${key}ChannelId`] : '');
      // ห้องมีอยู่แต่บอทเห็นห้องตัวเองไม่ได้ = ยังไม่เสร็จ วางแผง/อ่านประวัติ
      // ไม่ได้ และรอบหน้าจะมองไม่เห็นห้องเดิมแล้วสร้างห้องซ้ำอีกห้อง
      const botBlind = existing.roomAccess?.[key] === false;
      return {
        id: `room:${key}`, key, name, visibility, topic, labelTh: `สร้างห้อง ${name}`,
        roomId,
        botOverwriteRequired: visibility !== 'public',
        done: Boolean(roomId) && !botBlind,
        // ติดสิทธิ์แยกจากขั้นที่ยังไม่ได้ทำ กดตั้งค่าซ้ำอย่างเดียวไม่จบ
        // ต้องบอกชื่อห้อง สิทธิ์ที่ขาด และทางแก้ให้เจ้าของทำครั้งเดียว
        ...(botBlind ? {
          blocked: true,
          blockedTh: `ห้อง ${name} บอทเห็นห้องไม่ได้ ขาดสิทธิ์เห็นห้อง ส่งข้อความ และอ่านประวัติแชทในห้องนี้ เจ้าของให้สิทธิ์จัดการห้องกับยศบอท หรือเพิ่มสิทธิ์สามอย่างนี้ให้บอทในห้อง ${name} เอง แล้วกดตั้งค่าทั้งหมดอีกครั้ง ใช้ห้องเดิม ไม่สร้างซ้ำ`
        } : {})
      };
    }),
    { id: 'panels', labelTh: 'วางแผงยืนยันตัวตนและแผงประจำห้อง', done: Boolean(existing.panelsPosted) },
    { id: 'guard', labelTh: 'เปิดกัน raid แบบปกติ', done: Boolean(s.automod?.enabled && idOk(s.automod?.logChannelId)) },
    { id: 'welcome', labelTh: 'เปิดข้อความต้อนรับ', done: Boolean(s.welcomeEnabled && idOk(s.welcomeChannelId)) },
    { id: 'guide', labelTh: 'วางคู่มือเริ่มต้นในห้องทีมงาน', done: Boolean(existing.guidePosted) },
    { id: 'control', labelTh: 'วางแผงหลักในห้องทีมงาน', done: Boolean(existing.controlPanelPosted) }
  ];
  const unlocked = Array.isArray(existing.unlockedInterests) ? existing.unlockedInterests : [];
  return {
    template: tpl,
    steps,
    // ขั้นติดสิทธิ์ไม่นับรวมกับขั้นที่กดตั้งค่าแล้วจบ ตัวเลขขั้นค้าง
    // จะได้ไม่ค้างเจ็ดขั้นทั้งที่กดตั้งค่าทั้งหมดไปแล้ว
    todo: steps.filter(x => !x.done && !x.blocked),
    blocked: steps.filter(x => x.blocked),
    doneCount: steps.filter(x => x.done).length,
    starterRoomKeys: [...starterKeys],
    // หมวดที่ยังไม่ปลดล็อก ไม่นับเป็นงานค้าง เจ้าของกดเลือกเมื่อสมาชิกอยากได้
    lockedInterests: INTEREST_PACKS.filter(p => !unlocked.includes(p.id)
      && !p.rooms.every(([key]) => starterKeys.includes(key) || idOk(rooms[key]))),
    ownerOnlyTh: ['กรอกเบอร์รับเงินเมื่อพร้อมขายจริง', 'กดให้ยศทีมงานกับคนที่ไว้ใจเอง']
  };
}

export function planFulfillment(order = {}, attempt = 0) {
  const paid = ['paid', 'delivered'].includes(String(order.status || '').toLowerCase());
  if (!paid) return { ok: false, actions: [], retry: false, helpButton: false, reasonTh: 'ยังจ่ายไม่ครบ ส่งของไม่ได้' };
  const actions = [];
  if (order.roleId) actions.push('grant_role');
  if (order.openRoom) actions.push('open_room');
  if (order.deliveredItem || order.key) actions.push('send_key');
  if (!actions.length) actions.push('notify_buyer');
  const maxAttempts = 3;
  return {
    ok: true,
    actions,
    attempt: Math.max(0, Number(attempt) || 0),
    retry: (Number(attempt) || 0) < maxAttempts,
    maxAttempts,
    backoffMs: [0, 5000, 30000, 120000][Math.min(3, Math.max(0, Number(attempt) || 0))],
    helpButton: true,
    idempotencyKey: `${String(order.ref || 'order')}:fulfill`,
    reasonTh: 'จ่ายครบแล้ว ส่งของตามแผนและกันทำซ้ำด้วยรหัสออเดอร์'
  };
}

// ---------- ตัวตนห้องระบบ: ชื่อแต่งต้องเจอห้องเดิม ไม่สร้างซ้อน ----------
// ห้องจากแบบร่างชื่อแต่งอย่าง ˚ʚ・ติดต่อทีมงาน-ᴛɪᴄᴋᴇᴛ หรือ 🔒✧ห้องทีมงาน✧
// เทียบชื่อเป๊ะกับชื่อมาตรฐานไม่เจอ ตัวติดตั้งเลยสร้างห้องมาตรฐานซ้อนเป็น
// ห้องที่สอง แล้วแผงประจำก็มีสองที่ ตัวด้านล่างตัดของแต่งออกเหลือแกนชื่อ
// แล้วเทียบกับแกนชื่อมาตรฐานของห้องระบบแต่ละชนิด
// ชื่อแกนตรงอย่างเดียวใช้เลือกห้องเดิมมาใช้ต่อได้ แต่ยังไม่พอสำหรับลบห้อง
// การลบต้องมีหลักฐานเพิ่มตาม planSetupRoomOnce ข้างล่าง

const SMALL_CAPS = {
  'ᴀ': 'a', 'ʙ': 'b', 'ᴄ': 'c', 'ᴅ': 'd', 'ᴇ': 'e', 'ꜰ': 'f', 'ғ': 'f', 'ɢ': 'g',
  'ʜ': 'h', 'ɪ': 'i', 'ᴊ': 'j', 'ᴋ': 'k', 'ʟ': 'l', 'ᴍ': 'm', 'ɴ': 'n',
  'ᴏ': 'o', 'ᴘ': 'p', 'ǫ': 'q', 'ʀ': 'r', 'ꜱ': 's', 'ᴛ': 't', 'ᴜ': 'u',
  'ᴠ': 'v', 'ᴡ': 'w', 'ʏ': 'y', 'ᴢ': 'z'
};

export function normalizeSetupRoomName(name = '') {
  return String(name || '')
    .normalize('NFKC')
    .replace(/[ᴀʙᴄᴅᴇꜰғɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ]/g, ch => SMALL_CAPS[ch] || ch)
    .toLowerCase()
    // เก็บเฉพาะตัวอักษรไทย ตัวเลข และ a-z ของแต่ง อีโมจิ เครื่องหมายคั่น
    // ช่องว่าง และตัวแปรอีโมจิ ตัดออกหมด
    .replace(/[^a-z0-9\u0E00-\u0E7F]/g, '');
}

// แกนชื่อห้องระบบแต่ละชนิด (หลังตัดของแต่ง) รวมทุกเทมเพลตและแพ็กปลดล็อก
export const SETUP_ROOM_NAME_CORES = Object.freeze({
  welcome: Object.freeze(['ต้อนรับ', 'ต้อนรับผู้เล่น', 'ต้อนรับสมาชิกใหม่', 'welcome']),
  verify: Object.freeze(['ยืนยันตัวตน', 'verify', 'verification']),
  shop: Object.freeze(['หน้าร้าน', 'ร้านเกม', 'ร้านค้า', 'shop', 'store']),
  ticket: Object.freeze([
    'ติดต่อทีมงาน', 'ขอความช่วยเหลือ', 'เปิดตั๋ว', 'สั่งซื้อตั๋ว',
    // ห้องรุ่นเก่า/แบบร่างภาษาอังกฤษที่เจอจริง contact-team เคยไม่ตรง
    // แกนชื่อไทยเลย ตัวติดตั้งมองไม่เห็นห้องเดิมแล้วสร้างห้องไทยซ้อน
    // ห้องซ้ำคู่นี้เลยไม่เคยเข้าแผนเก็บกวาดสักรอบ
    'contactteam', 'contactstaff', 'openticket', 'ticketroom', 'supportticket'
  ]),
  cards: Object.freeze(['การ์ดลูมาดริฟต์', 'เปิดซองการ์ด']),
  staff: Object.freeze([
    'ห้องทีมงาน', 'ห้องทีมดูแล',
    'staff', 'staffroom', 'staffonly', 'staffteam', 'teamroom', 'teamstaff'
  ]),
  alerts: Object.freeze([
    'แจ้งเตือนระบบ', 'แจ้งเตือนออเดอร์',
    'systemalerts', 'systemalert', 'adminalerts', 'alertsystem', 'serveralerts',
    'adminlogs'
  ]),
  general: Object.freeze(['พูดคุยทั่วไป', 'คุยทั่วไป', 'general', 'generalchat']),
  events: Object.freeze(['กิจกรรมและโหวต']),
  showcase: Object.freeze(['โชว์ผลงาน']),
  study: Object.freeze(['ถามตอบ']),
  voice: Object.freeze(['ห้องเสียงรวม'])
});

// คำอังกฤษต่อท้ายชื่อแต่งที่พบบ่อย ตัดออกแล้วแกนชื่อยังต้องตรงเป๊ะ
const DECORATED_SUFFIXES = ['ticket', 'support', 'shop', 'cards', 'staff', 'verify', 'welcome', 'alerts'];

/**
 * ชื่อห้องนี้ (รวมชื่อแต่ง) คือห้องระบบชนิดไหน คืน '' ถ้าแกนชื่อไม่ตรง
 * ห้องตั๋วส่วนตัวที่เปิดค้าง (ticket-<เลข>) ไม่ใช่ห้องวางแผง คืน '' เสมอ
 * ห้องที่คนตั้งชื่อยาวกว่านี้ เช่น ติดต่อทีมงานเรื่องเงิน ไม่นับ เพราะ
 * แกนชื่อไม่ตรงเป๊ะ เป็นห้องของคน ไม่ใช่ห้องระบบ
 */
export function setupRoomKeyFromDecoratedName(name = '') {
  const raw = String(name || '').trim();
  if (/^ticket-\d/i.test(raw)) return '';
  let core = normalizeSetupRoomName(raw).replace(/\d+$/, '');
  if (!core) return '';
  const keyOf = value => {
    for (const [key, cores] of Object.entries(SETUP_ROOM_NAME_CORES)) {
      if (cores.includes(value)) return key;
    }
    return '';
  };
  // แกนชื่ออังกฤษอย่าง systemalerts ต้องตรงก่อนตัดคำต่อท้าย alerts
  // เดิมตัดก่อนเหลือแค่ system แล้วเทียบไม่เจอ ห้องแจ้งเตือนซ้ำเลยค้าง
  const direct = keyOf(core);
  if (direct) return direct;
  for (const suffix of DECORATED_SUFFIXES) {
    if (core.length > suffix.length && core.endsWith(suffix)) {
      core = core.slice(0, -suffix.length).replace(/\d+$/, '');
      break;
    }
  }
  return keyOf(core);
}

const setupRoomMarkerKey = topic => {
  const match = String(topic || '').match(/meovv:auto:([a-z][a-z0-9_-]*)/i);
  return match ? match[1].toLowerCase() : '';
};

const roomTypeMatches = (channel, type) => {
  if (!type) return true;
  const raw = channel?.type;
  if (raw === undefined || raw === null || raw === '') return true;
  if (typeof raw === 'number') return type === 'voice' ? raw === 2 : raw === 0 || raw === 5;
  const text = String(raw).toLowerCase();
  return type === 'voice'
    ? text === 'voice' || text === 'guildvoice'
    : ['text', 'announcement', 'guildtext', 'guildannouncement'].includes(text);
};

/**
 * วางแผนห้องระบบหนึ่งชนิดให้เหลือห้องเดียว
 * channels แนบหลักฐานมาได้: hasBotPanel, hasHumanMessage, historyKnown,
 * scanned, botCanSee (บอทเห็นห้องนั้นไหม ไม่รู้ให้เว้นว่าง)
 * คืน keeperId ห้องที่ใช้ต่อ, create ต้องสร้างใหม่ไหม,
 * duplicates ห้องซ้ำพร้อมสิ่งที่ทำได้จริงต่อห้อง:
 *   delete_room       พิสูจน์ได้ว่าบอทสร้าง ว่างหรือมีแค่แผงของบอท ลบห้องได้
 *   delete_panel_only พิสูจน์ได้แต่มีข้อความคนหรืออ่านประวัติไม่ครบ
 *                     เก็บห้องไว้ ลบเฉพาะแผงซ้ำของบอท
 *   repair_access     บอทเห็นห้องไม่ได้ อ่านหลักฐานไม่ได้ เติมสิทธิ์บอทก่อน
 *   keep              พิสูจน์ไม่ได้ว่าเป็นห้องของบอท เก็บไว้ ไม่แตะ
 */
export function planSetupRoomOnce(channels = [], {
  key = '', storedId = '', type = 'text', standardNames = [], standardTopics = []
} = {}) {
  const list = (Array.isArray(channels) ? channels : [])
    .filter(c => c?.id && roomTypeMatches(c, type)
      && !/^ticket-\d/i.test(String(c.name || '')));
  const names = new Set(standardNames.map(String));
  const topics = new Set(standardTopics.map(t => String(t || '').trim()));
  const scoreOf = c => {
    const marker = setupRoomMarkerKey(c.topic) === String(key).toLowerCase() && key;
    const standardName = names.has(String(c.name || ''));
    const decoratedName = setupRoomKeyFromDecoratedName(c.name) === key && Boolean(key);
    let score = 0;
    if (storedId && String(c.id) === String(storedId)) score = 100;
    else if (marker && standardName) score = 90;
    else if (marker) score = 80;
    else if (standardName && c.hasBotPanel === true) score = 75;
    else if (standardName) score = 70;
    else if (decoratedName && c.hasBotPanel === true) score = 65;
    else if (decoratedName) score = 55;
    // ห้องหน้าร้านที่มีแผงขายยศวางอยู่คือหน้าร้านจริงของลูกค้า
    // ห้องที่บันทึกไว้แต่ไม่มีแผงห้ามชนะแล้วสั่งลบแผงในห้องจริง
    // ตอนตั้งค่าทั้งหมด แผงที่มีรายการยศอยู่ชนะแผงเปล่าอีกชั้น
    if (key === 'shop' && score > 0) {
      if (c.hasRoleShopItems === true) score += 60;
      else if (c.hasBotPanel === true) score += 40;
    }
    return score;
  };
  // คะแนนเท่ากันตัดสินด้วยกฎคงที่ ไม่ใช่ลำดับที่ส่งเข้ามา กดตั้งค่ากี่รอบ
  // ห้องหลักต้องเป็นห้องเดิมเสมอ: มีแผงก่อน มีข้อความคนก่อน ห้องเก่ากว่าก่อน
  const ranked = list
    .map(c => ({ channel: c, score: scoreOf(c) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score
      || Number(b.channel.hasBotPanel === true) - Number(a.channel.hasBotPanel === true)
      || Number(b.channel.hasHumanMessage === true) - Number(a.channel.hasHumanMessage === true)
      || (/^\d+$/.test(String(a.channel.id)) && /^\d+$/.test(String(b.channel.id))
        ? (BigInt(a.channel.id) < BigInt(b.channel.id) ? -1
          : BigInt(a.channel.id) > BigInt(b.channel.id) ? 1 : 0)
        : String(a.channel.id).localeCompare(String(b.channel.id))));
  const keeper = ranked[0]?.channel || null;

  const duplicates = [];
  if (keeper) {
    for (const c of list) {
      if (String(c.id) === String(keeper.id)) continue;
      if (storedId && String(c.id) === String(storedId)) continue;
      if (scoreOf(c) === 0) continue;
      const marker = setupRoomMarkerKey(c.topic) === String(key).toLowerCase() && Boolean(key);
      const standardName = names.has(String(c.name || ''));
      const decoratedName = setupRoomKeyFromDecoratedName(c.name) === key && Boolean(key);
      const standardTopic = topics.has(String(c.topic || '').trim());
      const emptyKnown = c.historyKnown === true && c.hasHumanMessage !== true
        && Number(c.scanned) === 0;
      // ห้องชื่อแต่งจากแบบร่างที่ไม่มีแผง (ห้องทีมงานแบบร่างไม่เคยถูกวางแผง)
      // พิสูจน์ได้จากสิทธิ์แยกของบอทที่ตัวสร้างห้องใส่ไว้ให้เอง บวกประวัติ
      // ที่อ่านครบว่าไม่มีข้อความคน ห้องเปล่าชื่อเดียวกันที่คนสร้างเองและ
      // ไม่เคยให้สิทธิ์บอทแยกไว้ จะไม่เข้าข่ายนี้
      const proven = Boolean(marker
        || ((standardName || decoratedName) && c.hasBotPanel === true)
        || ((standardName || decoratedName) && c.hasBotOverwrite === true
          && c.historyKnown === true && c.hasHumanMessage !== true)
        || (standardName && standardTopic && emptyKnown));
      let action = 'keep';
      let reasonTh = 'พิสูจน์ไม่ได้ว่าบอทสร้างห้องนี้เอง จึงเก็บไว้ ไม่แตะห้องของสมาชิก';
      // แผงขายยศในห้องหน้าร้านซ้ำห้ามลบตอนตั้งค่าทั้งหมด จนกว่าจะ
      // พิสูจน์ได้ว่าแผงห้องหลักมีรายการยศจริงอยู่ หรือแผงใบนี้
      // ไม่มีรายการเลย แผงใบนี้อาจเป็นหลักฐานรายการชุดสุดท้าย
      // ลบไปแล้วรายการยศหายทั้งระบบและลูกค้าเห็นหน้าร้านว่าง
      const shopPanelProtected = key === 'shop' && c.hasBotPanel === true
        && c.hasRoleShopItems !== false
        && keeper.hasRoleShopItems !== true;
      if (shopPanelProtected) {
        action = 'keep';
        reasonTh = 'ห้องนี้มีแผงขายยศวางอยู่ เก็บแผงไว้ก่อนจนกว่าแผงห้องหลักจะมีรายการยศจริงครบ จะได้ไม่ลบหลักฐานรายการชุดสุดท้ายตอนตั้งค่าทั้งหมด';
      } else if (c.botCanSee === false && !marker) {
        action = 'repair_access';
        reasonTh = 'บอทเห็นห้องนี้ไม่ได้ อ่านหลักฐานข้างในไม่ได้ เติมสิทธิ์ให้บอทเห็นห้องก่อนแล้วค่อยตัดสิน';
      } else if (proven && c.hasHumanMessage === true) {
        action = c.hasBotPanel === true ? 'delete_panel_only' : 'keep';
        const humanCount = Number.isFinite(Number(c.humanMessageCount))
          ? Math.max(0, Math.floor(Number(c.humanMessageCount))) : null;
        reasonTh = humanCount === null
          ? 'ห้องนี้มีข้อความของสมาชิกอยู่ เก็บห้องไว้ ลบเฉพาะแผงซ้ำของบอท'
          : c.historyKnown === true
            ? `ห้องนี้มีข้อความของสมาชิก ${humanCount} ข้อความ เก็บห้องไว้ ลบเฉพาะแผงซ้ำของบอท`
            : `ห้องนี้มีข้อความของสมาชิกอย่างน้อย ${humanCount} ข้อความ เก็บห้องไว้ ลบเฉพาะแผงซ้ำของบอท`;
      } else if (proven && c.historyKnown !== true) {
        action = c.hasBotPanel === true ? 'delete_panel_only' : 'keep';
        reasonTh = 'อ่านประวัติห้องนี้ไม่ครบ จึงเก็บห้องไว้ ลบเฉพาะแผงซ้ำของบอท';
      } else if (proven) {
        action = 'delete_room';
        reasonTh = 'พิสูจน์ได้ว่าเป็นห้องซ้ำที่บอทสร้าง และว่างหรือมีแค่แผงของบอท ลบห้องได้';
      }
      duplicates.push({ id: String(c.id), name: String(c.name || ''), score: scoreOf(c), proven, action, reasonTh });
    }
  }
  return {
    keeperId: keeper ? String(keeper.id) : '',
    keeperName: keeper ? String(keeper.name || '') : '',
    keeperScore: ranked[0]?.score || 0,
    create: !keeper,
    duplicates
  };
}

// ---------- ล็อกสร้างห้องครั้งเดียว ----------
// กดตั้งค่าพร้อมกันหลายทาง (ปุ่มแผงหลัก แบบร่าง เว็บ) ต้องได้ห้องเดียว
// ทางที่มาทีหลังระหว่างงานแรกยังไม่จบ ให้รอผลเดียวกัน ไม่เริ่มสร้างอีกรอบ
// เดิมแต่ละทางมีล็อกของตัวเอง กุญแจไม่ตรงกันเลยสร้างซ้อนกันได้
export function createSetupOnceLock() {
  const inFlight = new Map();
  return {
    run(lockKey, fn) {
      const k = String(lockKey || '');
      if (inFlight.has(k)) return inFlight.get(k);
      const task = Promise.resolve().then(() => fn());
      inFlight.set(k, task);
      task.finally(() => {
        if (inFlight.get(k) === task) inFlight.delete(k);
      }).catch(() => null);
      return task;
    },
    has(lockKey) {
      return inFlight.has(String(lockKey || ''));
    }
  };
}

// ล็อกตัวเดียวใช้ร่วมทุกทางในโปรเซสเดียวกัน (แผงหลัก แบบร่าง ปลดล็อกแพ็ก)
export function sharedSetupOnceLock() {
  if (!globalThis.__meovvSetupOnceLock) {
    globalThis.__meovvSetupOnceLock = createSetupOnceLock();
  }
  return globalThis.__meovvSetupOnceLock;
}

export function withSetupRoomOnce(guildId, roomKey, fn, lock = sharedSetupOnceLock()) {
  return lock.run(`setup-room:${String(guildId || '')}:${String(roomKey || '')}`, fn);
}

// ---------- สิทธิ์บอทในห้องระบบของตัวเอง ----------
// ห้องสมาชิก/ทีมงานปิด @everyone ไว้ ถ้าไม่ให้สิทธิ์บอทแยกไว้ด้วย บอทจะ
// เห็นห้องที่ตัวเองสร้างไม่ได้ วางแผงไม่ได้ อ่านประวัติเก็บกวาดไม่ได้
// แล้วรอบหน้าก็มองไม่เห็นห้องเดิม สร้างห้องซ้ำอีกห้องวนไป
export const BOT_ROOM_ALLOW = Object.freeze([
  'ViewChannel', 'SendMessages', 'ReadMessageHistory',
  'EmbedLinks', 'AttachFiles', 'ManageMessages'
]);

export function botRoomOverwritePlan(visibility = 'public', botUserId = '') {
  if (visibility === 'public' || !/^\d{15,22}$/.test(String(botUserId || ''))) return null;
  return { id: String(botUserId), allow: [...BOT_ROOM_ALLOW], deny: [] };
}

const VIEW_CHANNEL_BIT = 1n << 10n;
const overwriteHasView = (value) => {
  if (Array.isArray(value)) return value.map(String).includes('ViewChannel');
  if (value && typeof value === 'object') return value.ViewChannel === true;
  if (typeof value === 'bigint') return (value & VIEW_CHANNEL_BIT) !== 0n;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return (BigInt(Math.trunc(value)) & VIEW_CHANNEL_BIT) !== 0n;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return (BigInt(value.trim()) & VIEW_CHANNEL_BIT) !== 0n;
  }
  return false;
};

/**
 * บอทเห็นห้องนี้จริงไหม จากสิทธิ์รายห้องใน snapshot
 * channel.permissionOverwrites: [{ id, allow, deny }] allow/deny เป็น
 * รายชื่อสิทธิ์ ตัวเลขบิต หรืออ็อบเจกต์ { ViewChannel: true } ก็ได้
 * คืน { botCanSee: true|false|null, reasonTh } null คือข้อมูลไม่พอตัดสิน
 */
export function assessBotRoomAccess(channel = {}, { guildId = '', botUserId = '', botRoleIds = [] } = {}) {
  if (typeof channel?.botCanSee === 'boolean') {
    return {
      botCanSee: channel.botCanSee,
      reasonTh: channel.botCanSee ? 'บอทเห็นห้องนี้อยู่' : 'บอทเห็นห้องนี้ไม่ได้ ต้องเติมสิทธิ์ให้บอทในห้อง'
    };
  }
  const overwrites = Array.isArray(channel?.permissionOverwrites)
    ? channel.permissionOverwrites : null;
  if (!overwrites) {
    return { botCanSee: null, reasonTh: 'ไม่มีข้อมูลสิทธิ์รายห้อง ตัดสินไม่ได้ว่าบอทเห็นห้องนี้ไหม' };
  }
  const byId = id => overwrites.find(o => String(o?.id || '') === String(id || ''));
  const bot = botUserId ? byId(botUserId) : null;
  if (bot && overwriteHasView(bot.deny)) {
    return { botCanSee: false, reasonTh: 'สิทธิ์รายห้องปิดการเห็นห้องของบอทไว้ ต้องเปิดให้บอทก่อน' };
  }
  if (bot && overwriteHasView(bot.allow)) {
    return { botCanSee: true, reasonTh: 'บอทมีสิทธิ์เห็นห้องนี้แยกไว้แล้ว' };
  }
  const roleIds = (Array.isArray(botRoleIds) ? botRoleIds : []).map(String);
  if (roleIds.some(id => {
    const entry = byId(id);
    return entry && overwriteHasView(entry.allow) && !overwriteHasView(entry.deny);
  })) {
    return { botCanSee: true, reasonTh: 'ยศของบอทเห็นห้องนี้ได้' };
  }
  const everyone = guildId ? byId(guildId) : null;
  if (everyone && overwriteHasView(everyone.deny)) {
    return {
      botCanSee: false,
      reasonTh: 'ห้องปิด @everyone ไว้และไม่ได้ให้สิทธิ์บอทแยก บอทจึงเห็นห้องตัวเองไม่ได้'
    };
  }
  return { botCanSee: true, reasonTh: 'ห้องไม่ได้ปิดการเห็นไว้ บอทเห็นห้องนี้ได้' };
}

const BOT_ROOM_PERMISSION_LABELS = Object.freeze({
  ViewChannel: 'เห็นห้อง',
  SendMessages: 'ส่งข้อความ',
  ReadMessageHistory: 'อ่านประวัติแชท',
  EmbedLinks: 'ฝังการ์ด',
  AttachFiles: 'แนบไฟล์',
  ManageMessages: 'จัดการข้อความ'
});

const BOT_ROOM_PERMISSION_BITS = Object.freeze({
  ViewChannel: 1n << 10n,
  SendMessages: 1n << 11n,
  ManageMessages: 1n << 13n,
  EmbedLinks: 1n << 14n,
  AttachFiles: 1n << 15n,
  ReadMessageHistory: 1n << 16n
});

// สิทธิ์รายห้องใน snapshot มาได้หลายรูป: รายชื่อ อ็อบเจกต์เปิด/ปิด
// หรือเลขบิตจาก Discord เดิมอ่านเฉพาะสองรูปแรก เลขบิตที่อนุญาตครบ
// เลยถูกตีว่าไม่ได้อนุญาตอะไรเลย แล้วสรุปว่าติดสิทธิ์ทุกครั้ง
const overwriteAllowNames = value => {
  if (Array.isArray(value)) return value.map(String);
  if (value && typeof value === 'object' && typeof value.toArray === 'function') {
    return value.toArray().map(String);
  }
  if (value && typeof value === 'object' && !('bitfield' in value)) {
    return Object.entries(value).filter(([, on]) => on === true).map(([name]) => name);
  }
  const raw = value && typeof value === 'object' ? value.bitfield : value;
  let bits = null;
  if (typeof raw === 'bigint') bits = raw;
  else if (typeof raw === 'number' && Number.isFinite(raw)) bits = BigInt(Math.trunc(raw));
  else if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) bits = BigInt(raw.trim());
  if (bits === null) return [];
  return BOT_ROOM_ALLOW.filter(name => (bits & BOT_ROOM_PERMISSION_BITS[name]) !== 0n);
};

/**
 * วางแผนซ่อมสิทธิ์บอทในห้องหรือหมวดระบบหนึ่งที่
 * channel.permissionOverwrites รูปเดียวกับ assessBotRoomAccess
 * botCanManageChannels บอกว่าสิทธิ์รวมของบอทแก้สิทธิ์รายห้องได้ไหม
 * คืน action: ok ไม่ต้องซ่อม / repair บอทซ่อมเองได้ /
 * blocked ซ่อมเองไม่ได้ ต้องบอกเจ้าของว่าติดสิทธิ์อะไร ห้องไหน แก้ยังไง
 * เดิมชั้นบอทลองซ่อมแล้วกลืนความผิดพลาดเงียบ ๆ ขั้นตั้งค่าเลยค้าง
 * เป็นตัวเลขรวมโดยไม่มีใครรู้ว่าต้องไปแก้สิทธิ์ตรงไหน
 */
export function planBotRoomRepair(channel = {}, {
  guildId = '', botUserId = '', botRoleIds = [], botCanManageChannels = null,
  botCanManageRoles = null
} = {}) {
  const roomName = String(channel?.name || 'ห้องระบบ').slice(0, 80);
  const access = assessBotRoomAccess(channel, { guildId, botUserId, botRoleIds });
  const overwrites = Array.isArray(channel?.permissionOverwrites)
    ? channel.permissionOverwrites : [];
  const botEntry = botUserId
    ? overwrites.find(o => String(o?.id || '') === String(botUserId)) : null;
  // สิทธิ์ที่ยศบอทได้รับอนุญาตในห้องนี้ใช้ได้จริงเหมือนสิทธิ์แยกของ
  // ตัวบอท เดิมนับเฉพาะรายการของตัวบอท ห้องที่ยศบอทอนุญาตครบแต่
  // ไม่มีรายการแยกของตัวบอทเลยถูกสรุปว่าขาดทุกตัว ต้องซ่อมหรือติด
  // สิทธิ์ ทั้งที่วางและแก้แผงได้อยู่แล้ว การปิดสิทธิ์แยกของตัวบอท
  // ยังชนะทุกอย่างตามกฎ Discord จึงยังนับเป็นตัวที่ขาดอยู่
  const allowed = new Set(overwriteAllowNames(botEntry?.allow));
  for (const roleId of (Array.isArray(botRoleIds) ? botRoleIds : [])) {
    if (String(roleId) === String(guildId)) continue;
    const roleEntry = overwrites.find(o => String(o?.id || '') === String(roleId));
    for (const name of overwriteAllowNames(roleEntry?.allow)) allowed.add(name);
  }
  const denied = new Set(overwriteAllowNames(botEntry?.deny));
  // ห้องเปิดสาธารณะและบอทไม่ได้ถูกปิดสิทธิ์แยก ไม่ต้องเติมสิทธิ์รายห้อง
  const everyone = guildId
    ? overwrites.find(o => String(o?.id || '') === String(guildId)) : null;
  const everyoneDenied = overwriteHasView(everyone?.deny);
  if (access.botCanSee === true && !everyoneDenied && !botEntry && !denied.size) {
    return { action: 'ok', roomName, missing: [], missingTh: [], reasonTh: 'บอทใช้ห้องนี้ได้อยู่แล้ว' };
  }
  const missing = BOT_ROOM_ALLOW.filter(name => !allowed.has(name) || denied.has(name));
  if (!missing.length && access.botCanSee === true) {
    return { action: 'ok', roomName, missing: [], missingTh: [], reasonTh: 'บอทมีสิทธิ์ในห้องนี้ครบแล้ว' };
  }
  const missingTh = missing.map(name => BOT_ROOM_PERMISSION_LABELS[name] || name);
  // แก้สิทธิ์รายห้อง (permission overwrites) Discord ใช้สิทธิ์จัดการยศ
  // (Manage Roles) ไม่ใช่จัดการห้องอย่างเดียว บอกเฉพาะตัวที่ขาดจริง
  // เดิมบอกขาดทั้งคู่ทุกครั้ง เจ้าของเติมตัวเดียวแล้วข้อความเดิมยังค้าง
  const gateMissing = [
    ...(botCanManageRoles === false ? ['จัดการยศ (Manage Roles)'] : []),
    ...(botCanManageChannels === false && botCanManageRoles !== false
      ? ['จัดการห้อง (Manage Channels)'] : [])
  ];
  if (gateMissing.length) {
    return {
      action: 'blocked',
      roomName,
      missing,
      missingTh,
      reasonTh: `ห้อง ${roomName} บอทยังขาดสิทธิ์${missingTh.join(' / ')} และบอทไม่มีสิทธิ์${gateMissing.join(' และ ')} จึงเติมสิทธิ์รายห้องให้ตัวเองไม่ได้ เจ้าของกดปุ่มเติมสิทธิ์ให้บอทในข้อความนี้ หรือให้สิทธิ์${gateMissing.join(' และ ')}กับยศบอท หรือเพิ่มสิทธิ์${missingTh.join(' / ')}ให้บอทในห้อง ${roomName} เอง แล้วกดตั้งค่าทั้งหมดอีกครั้ง ใช้ห้องเดิม ไม่สร้างซ้ำ`
    };
  }
  return {
    action: 'repair',
    roomName,
    missing,
    missingTh,
    overwrite: botUserId ? { id: String(botUserId), allow: [...BOT_ROOM_ALLOW], deny: [] } : null,
    reasonTh: `ห้อง ${roomName} บอทยังขาดสิทธิ์${missingTh.join(' / ')} ระบบเติมสิทธิ์ให้บอทเอง`
  };
}


// รวมขั้นที่พังจากต้นเหตุสิทธิ์เดียวกันให้เป็นงานเจ้าของงานเดียว
// เดิมกดตั้งค่าทั้งหมดครั้งเดียวเหลือเก้าขั้น ทั้งที่เจ้าของต้องแก้เรื่องเดียว:
// ไม่มีสิทธิ์จัดการห้องหนึ่งข้อ แผงเจ็ดใบวางไม่ได้เพราะสิทธิ์ห้องเดียวกัน
// และขั้นซ่อมสิทธิ์รายห้อง/หมวดถูกนับซ้ำอีกชั้น ตัวเลขเลยไม่เคยลด
// ผู้นำสายบอท (Carl-bot, MEE6, Dyno) บอกสิทธิ์ที่ขาดเป็นรายการเดียว
// พร้อมห้องที่กระทบ ไม่นับผลพวงแยกเป็นงานใหม่ทุกใบ
const SETUP_PERMISSION_RE = /Manage Channels|Manage Roles|จัดการห้อง|จัดการยศ|สิทธิ์|Missing Permissions|ขาดสิทธิ์/i;
// ขาดสิทธิ์รวมของเซิร์ฟจริง ต้องมีประโยคบอกตรง ๆ ว่าบอทขาด/ไม่มีสิทธิ์
// ตัวนั้น เดิมแค่ข้อความรายห้องพูดถึงคำว่าจัดการห้องหรือจัดการยศ
// ตัวรวมขั้นก็สรุปว่าบอทขาดทั้งสองตัว ทั้งที่ยศบอทมีสิทธิ์ครบแล้ว
// เจ้าของเติมสิทธิ์เท่าไรข้อความเดิมก็ยังค้าง เพราะต้นเหตุเป็นสิทธิ์รายห้อง
export function guildLevelMissingPermissions(errors = []) {
  const missing = new Set();
  for (const e of Array.isArray(errors) ? errors : []) {
    const text = `${e?.labelTh || ''} ${e?.error || ''}`;
    // อ่านเฉพาะช่วงหลังคำว่าบอทขาด/ไม่มีสิทธิ์ ตัดจบก่อนคำแนะนำเจ้าของ
    // ข้อความรายห้องที่บอกให้เจ้าของให้สิทธิ์จัดการห้องจึงไม่ถูกเหมารวม
    for (const match of text.matchAll(/บอท(?:ยัง)?(?:ขาด|ไม่มี)สิทธิ์/g)) {
      const segment = text.slice(match.index, match.index + 140)
        .split(/เจ้าของ|จึง|เพื่อ|หรือให้|หรือเปิด|หรือเพิ่ม/)[0];
      if (/Manage Channels|จัดการห้อง/.test(segment)) missing.add('ManageChannels');
      if (/Manage Roles|จัดการยศ/.test(segment)) missing.add('ManageRoles');
    }
    if (e?.labelTh === 'สิทธิ์บอทที่เจ้าของต้องเติม' && !missing.size) {
      if (/Manage Channels|จัดการห้อง/.test(text)) missing.add('ManageChannels');
      if (/Manage Roles|จัดการยศ/.test(text)) missing.add('ManageRoles');
    }
  }
  return [...missing];
}
export function groupSetupErrors(errors = []) {
  const list = (Array.isArray(errors) ? errors : []).filter(e => e && (e.labelTh || e.error));
  // ขั้นยศบอทอยู่ต่ำกว่ายศที่ต้องแจก แก้ด้วยการลากยศ ไม่ใช่เติมสิทธิ์
  // รวมเข้าก้อนเติมสิทธิ์แล้วคำแนะนำลากยศจะหาย เจ้าของแก้ผิดทางวนไป
  const permission = list.filter(e => SETUP_PERMISSION_RE.test(`${e.labelTh || ''} ${e.error || ''}`)
    && !/อยู่ต่ำกว่า|ลากยศบอท/.test(`${e.labelTh || ''} ${e.error || ''}`));
  const rest = list.filter(e => !permission.includes(e));
  if (permission.length <= 1) return list;
  const labels = [...new Set(permission.map(e => String(e.labelTh || '').trim()).filter(Boolean))];
  const guildMissing = guildLevelMissingPermissions(permission);
  if (guildMissing.length) {
    const grant = [
      guildMissing.includes('ManageChannels') && 'จัดการห้อง (Manage Channels)',
      guildMissing.includes('ManageRoles') && 'จัดการยศ (Manage Roles)'
    ].filter(Boolean).join(' และ ');
    return [{
      labelTh: 'สิทธิ์บอทที่เจ้าของต้องเติม',
      error: `บอทยังขาดสิทธิ์${grant} ขั้นที่ติดเพราะเรื่องเดียวกัน: ${labels.join(' / ')} เจ้าของกดปุ่มเติมสิทธิ์ให้บอทด้านล่าง (ลิงก์เชิญขอเฉพาะสิทธิ์ที่ต้องใช้ ไม่ขอผู้ดูแลสูงสุด) หรือเติมสิทธิ์ให้ยศบอทเอง แล้วกดตั้งค่าทั้งหมดอีกครั้ง ใช้ห้องกับแผงเดิม ไม่สร้างซ้ำ`
    }, ...rest];
  }
  // ไม่มีหลักฐานว่าขาดสิทธิ์รวม ห้ามสรุปว่าขาดจัดการห้องหรือจัดการยศ
  // บอกว่าเป็นสิทธิ์รายห้องและเก็บรายละเอียดห้องแรกไว้ให้เจ้าของแก้ตรงจุด
  const detail = String(permission[0]?.error || '').trim();
  return [{
    labelTh: 'สิทธิ์รายห้องที่ยังติด',
    error: `ขั้นที่ติดเรื่องสิทธิ์รายห้อง: ${labels.join(' / ')}${detail ? ` รายละเอียด: ${detail}` : ''} เจ้าของเพิ่มสิทธิ์เห็นห้อง / ส่งข้อความ / อ่านประวัติแชท / ฝังการ์ดให้บอทในห้องเหล่านั้นเอง แล้วกดตั้งค่าทั้งหมดอีกครั้ง ใช้ห้องกับแผงเดิม ไม่สร้างซ้ำ`
  }, ...rest];
}

// ---------- วินิจฉัยสิทธิ์บอทก่อนตั้งค่า แยกสาเหตุให้ตรง ----------
// อาการจริง: กดตั้งค่าทั้งหมดค้างเหลือขั้นสิทธิ์จัดการห้องและยศ
// ทั้งที่ลิงก์เชิญขอครบ สาเหตุที่แยกกันจริงมีสามแบบและแก้คนละทาง:
// 1) ยศบอทในเซิร์ฟนี้ขาดสิทธิ์จริง (เชิญด้วยลิงก์เก่า หรือเจ้าของถอดออก)
//    แก้ด้วยปุ่มเติมสิทธิ์ ลิงก์เชิญขอเฉพาะสิทธิ์ที่ต้องใช้ ไม่ขอผู้ดูแลสูงสุด
// 2) สิทธิ์ครบแต่ยศบอทอยู่ต่ำกว่ายศสมาชิก/ลูกค้า/ทีมงานที่มีอยู่เดิม
//    Discord ให้แจก/แก้เฉพาะยศที่อยู่ต่ำกว่ายศสูงสุดของตัวเองเท่านั้น
//    เติมสิทธิ์เท่าไรก็ไม่จบ ต้องลากยศบอทขึ้นไปเหนือยศเหล่านั้น
// 3) บอทให้สิทธิ์ที่ตัวเองไม่มีไม่ได้ สร้างยศทีมงานที่มีสิทธิ์ดูแลสมาชิก
//    ทั้งที่บอทไม่มีสิทธิ์นั้น หรือใส่สิทธิ์รายห้องเกินสิทธิ์รวมของบอท
//    ทั้งก้อนถูกปฏิเสธ ขั้นอื่นเลยพังตาม วิธีแก้คือขอเฉพาะส่วนที่บอทมี
//    ทำขั้นที่ทำได้ต่อ แล้วบอกเจ้าของว่าขาดตัวไหน
export const SETUP_PERMISSION_BITS = Object.freeze({
  ManageChannels: 1n << 4n,
  ViewChannel: 1n << 10n,
  SendMessages: 1n << 11n,
  ManageMessages: 1n << 13n,
  EmbedLinks: 1n << 14n,
  AttachFiles: 1n << 15n,
  ReadMessageHistory: 1n << 16n,
  ManageRoles: 1n << 28n,
  // จัดการอิโมจิบิต 30 กับสร้างการแสดงความรู้สึกบิต 43 คนละตัว
  // อัปโหลดอิโมจิเคลื่อนไหวเข้าเซิร์ฟเวอร์ต้องใช้ตัวสร้างด้วย
  ManageGuildExpressions: 1n << 30n,
  CreateGuildExpressions: 1n << 43n,
  ModerateMembers: 1n << 40n,
  Administrator: 1n << 3n
});

export const SETUP_PERMISSION_LABELS_TH = Object.freeze({
  ManageChannels: 'จัดการห้อง (Manage Channels)',
  ManageRoles: 'จัดการยศ (Manage Roles)',
  ViewChannel: 'เห็นห้อง (View Channel)',
  SendMessages: 'ส่งข้อความ (Send Messages)',
  ManageMessages: 'จัดการข้อความ (Manage Messages)',
  EmbedLinks: 'ฝังการ์ด (Embed Links)',
  AttachFiles: 'แนบไฟล์ (Attach Files)',
  ReadMessageHistory: 'อ่านประวัติแชท (Read Message History)',
  ModerateMembers: 'ดูแลสมาชิก (Moderate Members)',
  ManageGuildExpressions: 'จัดการอิโมจิ (Manage Expressions)',
  CreateGuildExpressions: 'สร้างการแสดงความรู้สึก (Create Expressions)'
});

// สิทธิ์ที่ตัวติดตั้งต้องใช้จริง ขาดตัวไหนขั้นไหนติดบอกตามนี้
export const SETUP_REQUIRED_PERMISSIONS = Object.freeze([
  'ManageChannels', 'ManageRoles', 'ViewChannel', 'SendMessages',
  'ReadMessageHistory', 'EmbedLinks',
  // อัปโหลดอิโมจิตั๋วเคลื่อนไหว Google Noto เข้าเซิร์ฟเวอร์ให้ปุ่มขยับ
  // ต้องมีทั้งจัดการและสร้าง ขาดตัวสร้างช่องว่างก็อัปโหลดไม่ได้
  'ManageGuildExpressions', 'CreateGuildExpressions'
]);

const toBits = input => {
  if (typeof input === 'bigint') return input;
  if (typeof input === 'number' && Number.isFinite(input)) return BigInt(Math.trunc(input));
  if (typeof input === 'string' && /^\d+$/.test(input.trim())) return BigInt(input.trim());
  if (Array.isArray(input)) {
    return input.reduce((acc, name) => acc | (SETUP_PERMISSION_BITS[name] || 0n), 0n);
  }
  if (input && typeof input === 'object') {
    if ('bitfield' in input) return toBits(input.bitfield);
    if ('permissions' in input) return toBits(input.permissions);
  }
  return 0n;
};

export function botHasSetupPermission(bits, name) {
  const value = toBits(bits);
  if ((value & SETUP_PERMISSION_BITS.Administrator) !== 0n) return true;
  return (value & (SETUP_PERMISSION_BITS[name] || 0n)) !== 0n;
}

/**
 * ขอเฉพาะสิทธิ์ที่บอทมีจริง ใช้ตอนสร้างยศทีมงานและใส่สิทธิ์รายห้อง
 * คืน { allowed, dropped } dropped คือตัวที่บอทไม่มี ต้องบอกเจ้าของ
 */
export function grantableSubset(requested = [], botBits = 0n) {
  const allowed = [];
  const dropped = [];
  for (const name of (Array.isArray(requested) ? requested : [])) {
    (botHasSetupPermission(botBits, name) ? allowed : dropped).push(name);
  }
  return { allowed, dropped };
}

/**
 * วินิจฉัยสิทธิ์ตั้งค่าจากข้อมูลจริงของเซิร์ฟ
 * botBits: สิทธิ์รวมของบอท (bitfield/ตัวเลข/รายชื่อ)
 * botHighestPosition: ตำแหน่งยศสูงสุดของบอท ไม่รู้ให้เว้นว่าง
 * targetRoles: [{ id, name, position, kind }] ยศที่บอทต้องแจกหรือแก้
 * คืน missing (ขาดจริง), hierarchyBlocked (ยศอยู่สูงกว่าบอท),
 * fixTh ข้อความบอกเจ้าของว่าแก้ตรงไหน กดปุ่มไหน
 */
export function diagnoseSetupPermissions({
  botBits = 0n, botHighestPosition = null, targetRoles = []
} = {}) {
  const missing = SETUP_REQUIRED_PERMISSIONS
    .filter(name => !botHasSetupPermission(botBits, name));
  const highest = Number.isFinite(Number(botHighestPosition))
    && botHighestPosition !== null && botHighestPosition !== ''
    ? Number(botHighestPosition) : null;
  const hierarchyBlocked = highest === null ? [] : (Array.isArray(targetRoles) ? targetRoles : [])
    .filter(r => r && Number.isFinite(Number(r.position)) && Number(r.position) >= highest)
    .map(r => ({
      id: String(r.id || ''), name: String(r.name || 'ยศระบบ'),
      position: Number(r.position), kind: String(r.kind || '')
    }));
  const lines = [];
  if (missing.length) {
    lines.push(`บอทยังขาดสิทธิ์${missing.map(n => SETUP_PERMISSION_LABELS_TH[n] || n).join(' / ')} เจ้าของกดปุ่มเติมสิทธิ์ให้บอทด้านล่าง เลือกเซิร์ฟเวอร์นี้แล้วอนุญาตสิทธิ์ตามที่ลิงก์ขอ (ขอเฉพาะสิทธิ์ที่ต้องใช้ ไม่ขอผู้ดูแลสูงสุด) หรือเปิดสิทธิ์เหล่านี้ให้ยศบอทในตั้งค่าเซิร์ฟเวอร์ > ยศ เอง แล้วกดตั้งค่าทั้งหมดอีกครั้ง`);
  }
  if (hierarchyBlocked.length) {
    lines.push(`สิทธิ์บอทครบ แต่ยศบอทอยู่ต่ำกว่ายศ ${hierarchyBlocked.map(r => r.name).join(' / ')} บอทจึงแจกหรือแก้ยศเหล่านั้นไม่ได้ เจ้าของเปิดตั้งค่าเซิร์ฟเวอร์ > ยศ แล้วลากยศบอทขึ้นไปอยู่เหนือยศเหล่านั้น จากนั้นกดตั้งค่าทั้งหมดอีกครั้ง เติมสิทธิ์เพิ่มอย่างเดียวแก้จุดนี้ไม่ได้`);
  }
  return {
    ok: !missing.length && !hierarchyBlocked.length,
    missing,
    missingTh: missing.map(n => SETUP_PERMISSION_LABELS_TH[n] || n),
    hierarchyBlocked,
    needsInviteButton: missing.length > 0,
    fixTh: lines.join('\n')
  };
}

// ---------- กู้รายการยศขายเมื่อหลักฐานทุกทางว่าง ----------
// เดิมทางกู้มีแค่หลักฐานบนแผงที่วางอยู่ แผงโดนแก้เป็นว่างรอบเดียว
// (รีเฟรชตอนฐานว่าง) หลักฐานชุดสุดท้ายหาย รายการค้างศูนย์ เมนูเลือกยศ
// ไม่โผล่ และแผงหลักค้าง 7/8 ตลอด เจ้าของต้องตั้งรายการใหม่เอง
// ตัววางแผนนี้กู้ตามลำดับหลักฐานที่ยังเหลืออยู่จริง:
//   1) ออเดอร์จำลอง/ออเดอร์จริงเดิมที่เคยซื้อยศ (ชื่อ+ราคาเดิม)
//      จับคู่ยศที่มีอยู่จริงในเซิร์ฟก่อน
//   2) ยศที่มีอยู่จริงในเซิร์ฟที่ชื่อตรงชุดเริ่มต้น
//   3) ยศยังไม่มี สร้างชุดเริ่มต้น 3 ใบสิทธิ์ปลอดภัยให้เอง
// เจ้าของลบหมดเองจริงมีเครื่องหมายลบกำกับ เคารพเสมอ ไม่ฟื้น ไม่สร้าง
// ยศที่จับคู่ได้แต่ขายไม่ได้ตอนนี้ (สิทธิ์สูงเกิน อยู่สูงกว่าบอท
// ยศระบบจัดการ) เก็บรายการไว้พร้อมเหตุผล ชั้นบอทโชว์บนแผง ไม่ตัดทิ้ง

export const DEFAULT_ROLE_SHOP_SET = Object.freeze([
  Object.freeze({ title: 'ทีมดูแลชุมชน', price: 59 }),
  Object.freeze({ title: 'นักสะสม', price: 99 }),
  Object.freeze({ title: 'สมาชิกประจำ', price: 149 })
]);

// สถานะออเดอร์ที่นับเป็นหลักฐานว่าเคยซื้อยศใบนี้จริง
// ใบคืนเงิน ยกเลิก ปฏิเสธ หรือหมดเวลา ไม่ใช่หลักฐานว่าเคยขาย
const ROLE_ORDER_EVIDENCE_STATUSES = new Set([
  'granted', 'delivered', 'claimed', 'paid', 'superseded',
  'approved_test', 'delivered_test', 'approved', 'success'
]);

const cleanRoleShopTitle = value =>
  String(value || '').replace(/[\r\n]/g, ' ').trim().slice(0, 80);
const cleanRoleShopPrice = value => {
  const price = Math.round((Number(value) || 0) * 100) / 100;
  return Number.isFinite(price) && price > 0 && price <= 100000 ? price : 0;
};

function roleShopBlockedReason(role, { guildId = '', botHighestPosition = null } = {}) {
  if (!role) return 'ไม่พบยศนี้ในเซิร์ฟเวอร์';
  if (guildId && String(role.id) === String(guildId)) {
    return 'ห้ามแจกยศ @everyone อัตโนมัติ';
  }
  if (role.managed) return 'ยศนี้เป็นยศที่ระบบ/บอทอื่นจัดการ แจกเองไม่ได้';
  if (role.dangerous) {
    return `ยศ "${role.name}" มีสิทธิ์ระดับผู้ดูแล ห้ามแจก/ขายอัตโนมัติเด็ดขาด`;
  }
  if (botHighestPosition !== null && Number.isFinite(Number(role.position))
    && Number(role.position) >= Number(botHighestPosition)) {
    return 'ยศนี้อยู่สูงกว่ายศบอท บอทมอบให้ลูกค้าไม่ได้ ลากยศบอทขึ้นเหนือยศที่ขายก่อน';
  }
  return '';
}

/**
 * วางแผนกู้รายการยศขาย
 * items: รายการที่บันทึกไว้ (ว่างถึงจะกู้), clearedAt: เครื่องหมายเจ้าของลบหมดเอง
 * orders: [{ roleTitle|title|itemTitle, price|priceSatang, roleId, durationDays, status }]
 * guildRoles: [{ id, name, managed, dangerous, position }] ยศจริงในเซิร์ฟ
 * คืน { action: keep|respect_cleared|recover, items, createRoles, blockedItems, source }
 * items คือรายการที่จับคู่ยศจริงได้แล้ว createRoles คือยศที่ชั้นบอทต้องสร้าง
 * (สิทธิ์ว่างเสมอ ไม่มีสิทธิ์ผู้ดูแล) แล้วประกอบรายการด้วย roleShopRecoveryItems
 */
export function planRoleShopRecovery({
  items = [], clearedAt = '', guildId = '', orders = [],
  guildRoles = [], botHighestPosition = null
} = {}) {
  const existing = (Array.isArray(items) ? items : []).filter(it =>
    it && /^\d{15,22}$/.test(String(it.roleId || '').replace(/[^0-9]/g, ''))
    && cleanRoleShopTitle(it.title) && cleanRoleShopPrice(it.price));
  if (existing.length) {
    return { action: 'keep', items: existing, createRoles: [], blockedItems: [], source: 'existing' };
  }
  if (String(clearedAt || '').trim()) {
    return { action: 'respect_cleared', items: [], createRoles: [], blockedItems: [], source: 'cleared' };
  }
  const highest = botHighestPosition === null || botHighestPosition === undefined
    || botHighestPosition === '' || !Number.isFinite(Number(botHighestPosition))
    ? null : Number(botHighestPosition);
  const roles = (Array.isArray(guildRoles) ? guildRoles : [])
    .filter(r => r && /^\d{15,22}$/.test(String(r.id || '')));
  const roleById = new Map(roles.map(r => [String(r.id), r]));
  // ชื่อซ้ำหลายใบ เลือกใบที่ขายได้จริงก่อน ใบติดเงื่อนไขเก็บเป็นตัวสำรอง
  // จะได้ไม่จับคู่ใบที่มอบไม่ได้ทั้งที่ใบชื่อเดียวกันอีกใบขายได้อยู่
  const roleByName = new Map();
  for (const role of roles) {
    const name = cleanRoleShopTitle(role.name);
    if (!name) continue;
    const prev = roleByName.get(name);
    if (!prev) { roleByName.set(name, role); continue; }
    const prevBlocked = roleShopBlockedReason(prev, { guildId, botHighestPosition: highest });
    const nextBlocked = roleShopBlockedReason(role, { guildId, botHighestPosition: highest });
    if (prevBlocked && !nextBlocked) roleByName.set(name, role);
  }

  // ขั้น 1: ออเดอร์เดิม ชื่อเดียวกันเก็บใบล่าสุดที่ส่งเข้ามาก่อน (ผู้เรียกเรียงใหม่สุดก่อน)
  const wanted = new Map();
  for (const order of (Array.isArray(orders) ? orders : [])) {
    if (!order || typeof order !== 'object') continue;
    // ใบจำลองไม่ใช่หลักฐานรายการขายจริง ห้ามใช้กู้รายการยศขึ้นร้านจริง
    if (isSimulatedOrder(order)) continue;
    const status = String(order.status || '').trim().toLowerCase();
    if (status && !ROLE_ORDER_EVIDENCE_STATUSES.has(status)) continue;
    const title = cleanRoleShopTitle(
      order.roleTitle || order.title || order.itemTitle || order.item_title);
    const price = cleanRoleShopPrice(order.price)
      || (Number(order.priceSatang) > 0 ? cleanRoleShopPrice(Number(order.priceSatang) / 100) : 0);
    if (!title || !price || wanted.has(title)) continue;
    wanted.set(title, {
      title, price,
      roleId: String(order.roleId || order.role_id || '').replace(/[^0-9]/g, ''),
      durationDays: Math.min(365, Math.max(0, Math.round(Number(order.durationDays) || 0))),
      source: 'order'
    });
  }

  // ขั้น 2+3: ชุดเริ่มต้นเติมเฉพาะเมื่อหลักฐานชี้มาที่ชุดนี้
  // (ออเดอร์ชื่อตรงชุด หรือมียศชื่อตรงชุดอยู่จริง) หรือไม่มีหลักฐานอะไรเลย
  // ร้านที่เคยขายยศชื่อเฉพาะของตัวเองอย่างเดียว ไม่เดาชุดเริ่มต้นทับให้
  const defaultTitles = new Set(DEFAULT_ROLE_SHOP_SET.map(d => d.title));
  const evidencePointsToDefaultSet = [...wanted.keys()].some(t => defaultTitles.has(t))
    || DEFAULT_ROLE_SHOP_SET.some(d => roleByName.has(d.title));
  if (!wanted.size || evidencePointsToDefaultSet) {
    for (const def of DEFAULT_ROLE_SHOP_SET) {
      if (!wanted.has(def.title)) {
        wanted.set(def.title, {
          title: def.title, price: def.price, roleId: '', durationDays: 0,
          source: roleByName.has(def.title) ? 'existing_role' : 'default_set'
        });
      }
    }
  }

  const recovered = [];
  const createRoles = [];
  const blockedItems = [];
  // เรียงชุดเริ่มต้นตามลำดับเดิมก่อน รายการชื่อเฉพาะตามหลัง
  const ordered = [...wanted.values()].sort((a, b) => {
    const ai = DEFAULT_ROLE_SHOP_SET.findIndex(d => d.title === a.title);
    const bi = DEFAULT_ROLE_SHOP_SET.findIndex(d => d.title === b.title);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  for (const want of ordered) {
    const role = (want.roleId && roleById.get(want.roleId))
      || roleByName.get(want.title) || null;
    if (!role) {
      // ยศหายไปแล้วแต่หลักฐานราคายังอยู่ สร้างยศชื่อเดิมสิทธิ์ปลอดภัยให้เอง
      createRoles.push({
        title: want.title, price: want.price,
        durationDays: want.durationDays, permissions: [], source: want.source
      });
      continue;
    }
    const item = {
      id: `role_${String(role.id).slice(-6)}_${recovered.length + 1}`,
      roleId: String(role.id),
      title: want.title,
      price: want.price,
      description: '',
      durationDays: want.durationDays
    };
    recovered.push(item);
    const reason = roleShopBlockedReason(role, { guildId, botHighestPosition: highest });
    if (reason) blockedItems.push({ ...item, reason });
  }
  return {
    action: 'recover',
    items: recovered,
    createRoles,
    blockedItems,
    source: ordered.some(w => w.source === 'order') ? 'order'
      : ordered.some(w => w.source === 'existing_role') ? 'existing_role' : 'default_set'
  };
}

/**
 * ประกอบรายการขายชุดสุดท้ายหลังชั้นบอทสร้างยศที่ขาดให้แล้ว
 * createdRoleIds: { ชื่อยศ: รหัสยศที่สร้างจริง } สร้างไม่สำเร็จใบไหน
 * ใบนั้นไม่เข้าเมนู แต่ใบอื่นยังขายได้ ไม่ล้มทั้งชุด
 */
export function roleShopRecoveryItems(plan = {}, createdRoleIds = {}) {
  const items = [...(Array.isArray(plan.items) ? plan.items : [])];
  for (const create of (Array.isArray(plan.createRoles) ? plan.createRoles : [])) {
    const roleId = String(createdRoleIds?.[create.title] || '').replace(/[^0-9]/g, '');
    if (!/^\d{15,22}$/.test(roleId)) continue;
    if (items.some(it => it.title === create.title || it.roleId === roleId)) continue;
    items.push({
      id: `role_${roleId.slice(-6)}_${items.length + 1}`,
      roleId,
      title: create.title,
      price: create.price,
      description: '',
      durationDays: Math.min(365, Math.max(0, Math.round(Number(create.durationDays) || 0)))
    });
  }
  const orderOf = title => {
    const idx = DEFAULT_ROLE_SHOP_SET.findIndex(d => d.title === title);
    return idx === -1 ? 99 : idx;
  };
  return items.sort((a, b) => orderOf(a.title) - orderOf(b.title));
}
