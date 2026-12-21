// autoSetup.js — แผนตั้งค่าเซิร์ฟเวอร์และส่งมอบหลังซื้อ แบบตรรกะล้วน
// ชั้นบอทเป็นคนสร้างห้อง/ยศ/วางแผงจริง ไฟล์นี้บอกแค่ว่าต้องทำอะไร
// ลำดับไหน อะไรทำซ้ำได้ และอะไรต้องรอเจ้าของ จะได้เทสต์โดยไม่เปิด Discord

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

// หมวดหมู่ห้องของตัวติดตั้ง: ห้องระบบอยู่ใต้หมวดเดียวกัน ไม่ลอยปนกับ
// ห้องที่เจ้าของสร้างเอง สิทธิ์หมวดตรงกับห้องข้างใน (สาธารณะ/สมาชิก/ทีมงาน)
// ชั้นบอทใช้หมวดเดิมก่อนเสมอ ห้องเดิมที่มีหมวดอยู่แล้วไม่ถูกย้าย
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
  const name = String(guildName || '').replace(/@(everyone|here)/gi, '@\u200b$1').trim().slice(0, 60);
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
    ...starterRooms.map(([key, name, visibility, topic]) => ({
      id: `room:${key}`, key, name, visibility, topic, labelTh: `สร้างห้อง ${name}`,
      done: idOk(rooms[key]) || idOk(s[`${key}ChannelId`])
    })),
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
    todo: steps.filter(x => !x.done),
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
  if (!paid) return { ok: false, actions: [], retry: false, helpButton: false, reasonTh: 'ยังจ่ายไม่ครบ ส่งมอบไม่ได้' };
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
    reasonTh: 'จ่ายครบแล้ว ส่งมอบตามแผนและกันทำซ้ำด้วยรหัสออเดอร์'
  };
}
