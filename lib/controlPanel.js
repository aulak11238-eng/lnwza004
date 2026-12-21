// controlPanel.js — แผงหลักปุ่มล้วนของ meovv (ดูแผนเต็มที่ docs/BUTTON-FIRST.md)
//
// ไฟล์นี้เป็นตรรกะล้วนแบบเดียวกับ lib/discordStoreV2.js: ไม่ import discord.js
// สร้าง payload Components V2 เป็น JSON ดิบ ส่งผ่าน discord.js หรือ REST ได้ทั้งคู่
// และเทสต์ได้โดยไม่ต้องเปิดบอท
//
// หน้าที่ของไฟล์นี้มีแค่ 3 อย่าง
// 1. บอกสถานะแต่ละระบบจาก guild settings ที่มีอยู่จริง (พร้อมใช้ / รอตั้งค่า / ปิดอยู่)
// 2. สร้างแผงหลัก + แผงย่อยของแต่ละระบบ ทุกแผงย่อยมีปุ่มกลับแผงหลักเสมอ
// 3. วางแผนตั้งค่าอัตโนมัติตอนเชิญบอท (ขั้นไหนเสร็จแล้ว ขั้นไหนยังขาด)
//    ตัวที่ลงมือสร้างห้อง/ยศจริงคือชั้นบอท ไม่ใช่ไฟล์นี้
//
// ปุ่มทุกปุ่มฝังเจ้าของแผงไว้ใน custom_id (cp:<action>:<ownerId>:<arg>)
// คนอื่นกดแผงของเจ้าของเซิร์ฟเวอร์แทนไม่ได้ ชั้นบอทต้องตรวจด้วย isOwnerAction
// ก่อนทำอะไรทุกครั้ง และปุ่มฝั่งแอดมินต้องตรวจสิทธิ์ ManageGuild/Administrator ซ้ำ
// ที่ชั้นบอทเสมอ ไฟล์นี้แค่ซ่อนปุ่มให้ ไม่ใช่ตัวตัดสินสิทธิ์

export const MESSAGE_FLAG_EPHEMERAL = 64;
export const MESSAGE_FLAG_IS_COMPONENTS_V2 = 32768;
export const MAX_COMPONENTS = 40;
export const MAX_TEXT_CHARS = 4000;

const COMPONENT_TYPE = Object.freeze({
  ActionRow: 1,
  Button: 2,
  StringSelect: 3,
  Section: 9,
  TextDisplay: 10,
  Separator: 14,
  Container: 17
});

const BUTTON_STYLE = Object.freeze({ Primary: 1, Secondary: 2, Success: 3, Danger: 4, Link: 5 });

const DISCORD_ID_RE = /^\d{15,22}$/;
export const isDiscordId = value => DISCORD_ID_RE.test(String(value || '').trim());

function truncate(text, max) {
  const s = String(text ?? '').trim();
  return s.length > max ? `${s.slice(0, Math.max(0, max - 1))}…` : s;
}

// ชื่อเซิร์ฟเวอร์/ข้อความจากผู้ใช้ต้องไม่แท็ก everyone ได้ และไม่พังเลย์เอาต์แผง
function safeText(text, max) {
  return truncate(String(text ?? '').replace(/@(everyone|here)/gi, '@\u200b$1'), max);
}

function isHttpsUrl(value) {
  try {
    return new URL(String(value || '')).protocol === 'https:';
  } catch {
    return false;
  }
}

// ---------- ทะเบียนระบบบนแผงหลัก ----------
// ลำดับนี้คือลำดับปุ่มบนแผงหลัก อย่าเรียงใหม่โดยไม่คิด เพราะคนจะจำตำแหน่งปุ่ม
// adminOnly = ปุ่มเปิดแผงย่อยเห็นเฉพาะแอดมิน สมาชิกทั่วไปเห็นแค่สถานะในข้อความ
// (แผงหลักตัวจริงเป็น ephemeral ของคนที่กดเปิดอยู่แล้ว แต่กันไว้สองชั้น)
export const CONTROL_SYSTEMS = Object.freeze([
  Object.freeze({
    id: 'shop', label: 'ร้านค้า', emoji: '🛍️', adminOnly: false,
    descTh: 'ดูสินค้า ใส่ตะกร้า จ่ายเงิน รับของอัตโนมัติ',
    shortcutTh: '/store'
  }),
  Object.freeze({
    id: 'verify', label: 'ยืนยันตัวตน', emoji: '🛡️', adminOnly: true,
    descTh: 'สมาชิกใหม่กดปุ่มเดียว รับยศสมาชิกเข้าห้องต่าง ๆ',
    shortcutTh: ''
  }),
  Object.freeze({
    id: 'ticket', label: 'ตั๋วติดต่อทีมงาน', emoji: '🎫', adminOnly: false,
    descTh: 'เปิดห้องคุยส่วนตัวกับทีมงาน เลือกหัวข้อจากปุ่ม',
    shortcutTh: '/ticket'
  }),
  Object.freeze({
    id: 'cat', label: 'การ์ดลูมาดริฟต์', emoji: '🐾', adminOnly: false,
    descTh: 'เปิดซอง รับเหรียญรายวัน ดูคอลเลกชัน เทรดการ์ด',
    shortcutTh: '/cat_pack'
  }),
  Object.freeze({
    id: 'support', label: 'ซัพพอร์ต', emoji: '💬', adminOnly: false,
    descTh: 'ถามเรื่องร้าน ตอบจากข้อมูลร้าน ไม่มั่นใจส่งต่อทีมงาน',
    shortcutTh: '/support'
  }),
  Object.freeze({
    id: 'ai', label: 'meovv AI', emoji: '🐱', adminOnly: false,
    descTh: 'คุย สร้างรูป ดูโควตา บัญชีเดียวกับเว็บ',
    shortcutTh: '/ai'
  }),
  Object.freeze({
    id: 'guard', label: 'กัน raid / สแปม', emoji: '🚨', adminOnly: true,
    descTh: 'กันลิงก์หลอก แท็กหมู่ สแปม และบัญชีใหม่ผิดปกติ',
    shortcutTh: ''
  }),
  Object.freeze({
    id: 'settings', label: 'ตั้งค่าเซิร์ฟเวอร์', emoji: '⚙️', adminOnly: true,
    descTh: 'ห้องต้อนรับ ยศ ทีมงาน เบอร์รับเงิน สีแผง โหมดทดสอบ',
    shortcutTh: '/setup_shop'
  })
]);

export const SYSTEM_BY_ID = Object.freeze(
  Object.fromEntries(CONTROL_SYSTEMS.map(s => [s.id, s]))
);

// ---------- สถานะระบบ ----------
// ready = ใช้ได้เลย, needs_setup = ขาดของที่ระบบตั้งให้เองได้หรือรอเจ้าของกรอก
// off = ปิดอยู่โดยตั้งใจ, unknown = อ่านสถานะไม่ได้ (เช่น บอทยังไม่เห็นห้องนั้น)
export const STATUS_LABEL_TH = Object.freeze({
  ready: '🟢 พร้อมใช้',
  needs_setup: '🟡 รอตั้งค่า',
  off: '⚪ ปิดอยู่',
  unknown: '⚫ ไม่ทราบสถานะ'
});

const hasId = value => isDiscordId(value);
const hasWalletPhone = settings =>
  /^0[689]\d{8}$/.test(String(settings?.walletPhone || '').replace(/\D/g, ''))
  && String(settings?.walletPhone || '').replace(/\D/g, '') !== '0800000000';

/**
 * อ่านสถานะทุกระบบจาก guild settings ชุดเดียวกับ lib/store.js (getGuildSettings)
 * extras คือข้อมูลที่ settings ไม่มี ต้องให้ชั้นบอทเติมมา เช่น
 * { verifyPanelPosted, shopPanelPosted, ticketPanelPosted, productCount, aiQuotaKnown }
 * ไม่ส่ง extras มาก็ได้ สถานะจะออกเป็น needs_setup/unknown แทนการเดาว่าพร้อม
 * คืน { [systemId]: { status, noteTh } } noteTh คือเหตุผลสั้น ๆ ที่โชว์บนแผง
 */
export function deriveSystemStatuses(settings = {}, extras = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const x = extras && typeof extras === 'object' ? extras : {};
  const automod = s.automod && typeof s.automod === 'object' ? s.automod : {};
  const roleItems = Array.isArray(s.roleShopItems) ? s.roleShopItems : [];
  const productCount = Number.isFinite(Number(x.productCount)) ? Number(x.productCount) : null;

  const shop = (() => {
    if (!hasWalletPhone(s)) {
      return { status: 'needs_setup', noteTh: 'ยังไม่มีเบอร์รับเงิน เจ้าของร้านกดตั้งค่าแล้วกรอกเบอร์ครั้งเดียว' };
    }
    if (productCount === 0 && roleItems.length === 0) {
      return { status: 'needs_setup', noteTh: 'มีเบอร์รับเงินแล้ว แต่ยังไม่มีสินค้าหรือยศที่เปิดขาย' };
    }
    if (x.shopPanelPosted === false) {
      return { status: 'needs_setup', noteTh: 'ขายได้แล้ว แต่ยังไม่ได้วางแผงร้านในห้องแชท' };
    }
    return { status: 'ready', noteTh: 'ลูกค้ากดซื้อจากแผงได้เลย' };
  })();

  const verify = (() => {
    if (!hasId(s.autoRoleId) && x.verifyRoleId === undefined) {
      return { status: 'needs_setup', noteTh: 'ยังไม่มียศสมาชิกสำหรับแจกตอนยืนยันตัวตน' };
    }
    if (x.verifyPanelPosted === false) {
      return { status: 'needs_setup', noteTh: 'มียศแล้ว แต่ยังไม่ได้วางแผงยืนยันตัวตน' };
    }
    if (x.verifyPanelPosted === undefined) {
      return { status: 'unknown', noteTh: 'มียศสมาชิกแล้ว แต่เช็กแผงในห้องไม่ได้' };
    }
    return { status: 'ready', noteTh: 'สมาชิกใหม่กดยืนยันรับยศได้เลย' };
  })();

  const ticket = (() => {
    if (!hasId(s.ticketCategoryId)) {
      return { status: 'needs_setup', noteTh: 'ยังไม่มีหมวดห้องตั๋ว ระบบสร้างให้เองได้' };
    }
    if (!hasId(s.staffRoleId)) {
      return { status: 'needs_setup', noteTh: 'ยังไม่ได้เลือกยศทีมงานที่เห็นห้องตั๋ว' };
    }
    if (x.ticketPanelPosted === false) {
      return { status: 'needs_setup', noteTh: 'ห้องพร้อมแล้ว แต่ยังไม่ได้วางแผงเปิดตั๋ว' };
    }
    return { status: 'ready', noteTh: 'สมาชิกกดเปิดตั๋วได้เลย' };
  })();

  const guard = (() => {
    const on = Boolean(automod.enabled || automod.antiRaid || automod.antiRaidEnabled);
    if (!on) return { status: 'off', noteTh: 'ยังไม่เปิดกันสแปม/raid กดเปิดแบบปกติได้เลย' };
    if (!hasId(automod.logChannelId)) {
      return { status: 'needs_setup', noteTh: 'เปิดอยู่ แต่ยังไม่มีห้องแจ้งเตือนทีมงาน' };
    }
    return { status: 'ready', noteTh: 'เฝ้าลิงก์หลอก แท็กหมู่ และบัญชีใหม่ให้อยู่' };
  })();

  return {
    shop,
    verify,
    ticket,
    // การ์ดลูมาดริฟต์ไม่ต้องตั้งค่าต่อเซิร์ฟเวอร์ เปิดซองได้ทันทีที่บอทเข้าห้อง
    cat: { status: 'ready', noteTh: 'เปิดซองและรับเหรียญรายวันได้เลย' },
    support: { status: 'ready', noteTh: 'ถามได้เลย ตอบจากข้อมูลร้าน' },
    ai: x.aiQuotaKnown === false
      ? { status: 'unknown', noteTh: 'เช็กโควตาเซิร์ฟเวอร์นี้ไม่ได้ตอนนี้' }
      : { status: 'ready', noteTh: 'คุยและสร้างรูปได้เลย' },
    guard,
    settings: { status: 'ready', noteTh: 'แก้ค่าทุกอย่างจากปุ่มและเมนูเลือก' }
  };
}

// แปลง payload แผงให้ส่งได้จริงทั้ง reply และ update
// reply ต้องคง flag Components V2 ไว้คู่กับ ephemeral ห้ามเขียน flags ทับ
// update บนข้อความเดิมที่เป็น embed ต้องล้าง content/embeds เดิมออกก่อน
// ไม่งั้น Discord ปฏิเสธเพราะข้อความ V2 ใช้ content กับ embeds ร่วมไม่ได้
// และ flag ephemeral ใช้กับ update ไม่ได้ ต้องถอดออก
export function panelReplyPayload(payload) {
  if (!payload) return payload;
  return { ...payload, flags: (Number(payload.flags) || 0) | MESSAGE_FLAG_IS_COMPONENTS_V2 | MESSAGE_FLAG_EPHEMERAL };
}
export function panelUpdatePayload(payload) {
  if (!payload) return payload;
  return {
    ...payload,
    content: null,
    embeds: [],
    attachments: [],
    flags: ((Number(payload.flags) || 0) | MESSAGE_FLAG_IS_COMPONENTS_V2) & ~MESSAGE_FLAG_EPHEMERAL
  };
}

export function countReady(statuses = {}) {
  return CONTROL_SYSTEMS.filter(sys => statuses?.[sys.id]?.status === 'ready').length;
}

// ---------- custom_id ----------
// รูปแบบ cp:<action>:<ownerId>:<arg> เหมือน dsv2 ของร้านค้า
// action: home | open | act | refresh | setup
// arg ของ open คือ systemId, ของ act คือ "<systemId>.<actionId>"
export function encodeCustomId(action, ownerId, arg = '') {
  const cleanAction = String(action || '').replace(/[^a-z_]/g, '').slice(0, 16);
  const cleanArg = String(arg || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 48);
  return `cp:${cleanAction}:${String(ownerId || '')}:${cleanArg}`.slice(0, 100);
}

export function parseCustomId(customId) {
  const parts = String(customId || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'cp') return null;
  const [, action, ownerId, arg] = parts;
  if (!action || !isDiscordId(ownerId)) return null;
  return { action, ownerId, arg };
}

export function isOwnerAction(customId, userId) {
  const parsed = parseCustomId(customId);
  return Boolean(parsed) && parsed.ownerId === String(userId || '');
}

/**
 * แปลง custom_id เป็นคำสั่งให้ชั้นบอททำต่อ คืน null ถ้าไม่ใช่ของแผงหลัก
 * หรืออ้างระบบ/การกระทำที่ไม่มีจริง (กัน custom_id ปลอมจากข้อความเก่า)
 */
export function parseIntent(customId) {
  const parsed = parseCustomId(customId);
  if (!parsed) return null;
  const { action, ownerId, arg } = parsed;
  if (action === 'home' || action === 'setup') {
    return { kind: action, ownerId };
  }
  if (action === 'refresh') {
    // รีเฟรชจากแผงย่อยพก systemId มาด้วย ชั้นบอทจะได้วาดแผงเดิมซ้ำ
    return SYSTEM_BY_ID[arg]
      ? { kind: 'refresh', ownerId, systemId: arg }
      : { kind: 'refresh', ownerId };
  }
  if (action === 'open') {
    if (!SYSTEM_BY_ID[arg]) return null;
    return { kind: 'open', ownerId, systemId: arg };
  }
  if (action === 'act') {
    const dot = arg.indexOf('.');
    if (dot <= 0) return null;
    const systemId = arg.slice(0, dot);
    const actionId = arg.slice(dot + 1);
    const known = (SYSTEM_ACTIONS[systemId] || []).some(a => a.id === actionId);
    if (!known) return null;
    return { kind: 'act', ownerId, systemId, actionId };
  }
  return null;
}

// ---------- ปุ่มในแผงย่อยแต่ละระบบ ----------
// รายการนี้คือสัญญากับชั้นบอท: กดแล้วชั้นบอทต้องพาไปของเดิมที่มีอยู่แล้ว
// ไม่สร้างตรรกะซ้ำ เช่น shop.open_catalog เปิดแคตตาล็อก Components V2 เดิม
// adminOnly ต่อปุ่ม แยกจาก adminOnly ของทั้งระบบ (เช่น เปิดตั๋วใครก็กดได้
// แต่ปุ่มวางแผงตั๋วเป็นของแอดมิน)
export const SYSTEM_ACTIONS = Object.freeze({
  shop: Object.freeze([
    { id: 'open_catalog', label: 'เปิดร้าน', emoji: '🛍️', style: 'Primary', adminOnly: false },
    { id: 'my_balance', label: 'เช็กเงินของฉัน', emoji: '👛', style: 'Secondary', adminOnly: false },
    { id: 'post_panel', label: 'วางแผงร้านในห้องนี้', emoji: '📌', style: 'Success', adminOnly: true },
    { id: 'set_phone', label: 'ตั้งเบอร์รับเงิน', emoji: '🧧', style: 'Secondary', adminOnly: true },
    { id: 'manage_items', label: 'จัดการสินค้า/ยศที่ขาย', emoji: '🧺', style: 'Secondary', adminOnly: true }
  ]),
  verify: Object.freeze([
    { id: 'post_panel', label: 'วางแผงยืนยันตัวตน', emoji: '📌', style: 'Success', adminOnly: true },
    { id: 'pick_role', label: 'เลือกยศสมาชิก', emoji: '🏷️', style: 'Secondary', adminOnly: true },
    { id: 'test_verify', label: 'ลองกดยืนยันเอง', emoji: '🧪', style: 'Secondary', adminOnly: true }
  ]),
  ticket: Object.freeze([
    { id: 'open_ticket', label: 'เปิดตั๋วของฉัน', emoji: '🎫', style: 'Primary', adminOnly: false },
    { id: 'post_panel', label: 'วางแผงเปิดตั๋ว', emoji: '📌', style: 'Success', adminOnly: true },
    { id: 'pick_staff_role', label: 'เลือกยศทีมงาน', emoji: '👥', style: 'Secondary', adminOnly: true }
  ]),
  cat: Object.freeze([
    { id: 'open_pack', label: 'เปิดซองการ์ด', emoji: '🐾', style: 'Primary', adminOnly: false },
    { id: 'daily', label: 'รับเหรียญวันนี้', emoji: '🎁', style: 'Success', adminOnly: false },
    { id: 'coins', label: 'เช็กเหรียญ', emoji: '👛', style: 'Secondary', adminOnly: false },
    { id: 'collection', label: 'คอลเลกชันของฉัน', emoji: '🗂️', style: 'Secondary', adminOnly: false },
    { id: 'top', label: 'อันดับนักสะสม', emoji: '🏆', style: 'Secondary', adminOnly: false }
  ]),
  support: Object.freeze([
    { id: 'ask', label: 'ถามซัพพอร์ต', emoji: '💬', style: 'Primary', adminOnly: false },
    { id: 'faq', label: 'คำถามที่พบบ่อย', emoji: '📘', style: 'Secondary', adminOnly: false },
    { id: 'open_ticket', label: 'คุยกับทีมงาน', emoji: '🎫', style: 'Secondary', adminOnly: false }
  ]),
  ai: Object.freeze([
    { id: 'chat', label: 'คุยกับ meovv AI', emoji: '🐱', style: 'Primary', adminOnly: false },
    { id: 'image', label: 'สร้างรูป', emoji: '🎨', style: 'Secondary', adminOnly: false },
    { id: 'quota', label: 'ดูโควตา', emoji: '📊', style: 'Secondary', adminOnly: false }
  ]),
  guard: Object.freeze([
    { id: 'preset_normal', label: 'เปิดแบบปกติ (แนะนำ)', emoji: '🛡️', style: 'Success', adminOnly: true },
    { id: 'preset_light', label: 'เปิดแบบเบา', emoji: '🌿', style: 'Secondary', adminOnly: true },
    { id: 'preset_strict', label: 'เปิดแบบเข้ม', emoji: '🔒', style: 'Secondary', adminOnly: true },
    { id: 'turn_off', label: 'ปิดกัน raid/สแปม', emoji: '⏸️', style: 'Danger', adminOnly: true }
  ]),
  settings: Object.freeze([
    { id: 'auto_setup', label: 'ตั้งค่าทั้งหมดให้เลย', emoji: '⚡', style: 'Success', adminOnly: true },
    { id: 'welcome', label: 'ห้องต้อนรับ', emoji: '👋', style: 'Secondary', adminOnly: true },
    { id: 'roles', label: 'ยศสมาชิก/ทีมงาน', emoji: '🏷️', style: 'Secondary', adminOnly: true },
    { id: 'money', label: 'เบอร์รับเงิน/ห้องแจ้งเตือน', emoji: '🧧', style: 'Secondary', adminOnly: true },
    { id: 'test_mode', label: 'โหมดทดสอบ', emoji: '🧪', style: 'Secondary', adminOnly: true }
  ])
});

// ชุดตั้งค่ากัน raid แบบกดเลือก ไม่ต้องพิมพ์ตัวเลขเอง
// ทุกชุดใช้ antiRaidAction เป็น log เสมอ ระบบไม่เตะใครเองจากปุ่มเดียว
// เจ้าของอยากให้เตะบัญชีใหม่ต้องไปเปิดแยกในเว็บ Studio พร้อมคำเตือน
export const GUARD_PRESETS = Object.freeze({
  light: Object.freeze({
    labelTh: 'เบา — กันลิงก์ชวนเซิร์ฟเวอร์อื่นอย่างเดียว',
    automod: Object.freeze({
      enabled: true, antiInvite: true, antiSpam: false,
      antiRaid: false, minAccountAgeDays: 0, antiRaidAction: 'log'
    })
  }),
  normal: Object.freeze({
    labelTh: 'ปกติ — กันลิงก์ชวน สแปม และแจ้งเตือนบัญชีใหม่',
    automod: Object.freeze({
      enabled: true, antiInvite: true, antiSpam: true,
      antiRaid: true, minAccountAgeDays: 1, antiRaidAction: 'log'
    })
  }),
  strict: Object.freeze({
    labelTh: 'เข้ม — เหมือนปกติ แต่จับตาบัญชีอายุน้อยกว่า 7 วัน',
    automod: Object.freeze({
      enabled: true, antiInvite: true, antiSpam: true,
      antiRaid: true, minAccountAgeDays: 7, antiRaidAction: 'log'
    })
  })
});

export function guardPresetPatch(presetId, logChannelId = '') {
  const preset = GUARD_PRESETS[presetId];
  if (!preset) return null;
  return {
    automod: {
      ...preset.automod,
      ...(isDiscordId(logChannelId) ? { logChannelId: String(logChannelId) } : {})
    }
  };
}

// ---------- ตัวช่วยสร้าง component ----------
const textDisplay = content => ({ type: COMPONENT_TYPE.TextDisplay, content: truncate(content, 2000) });
const separator = () => ({ type: COMPONENT_TYPE.Separator, divider: true, spacing: 1 });
const actionRow = components => ({ type: COMPONENT_TYPE.ActionRow, components });

function button({ action, ownerId, arg = '', label, emoji, style = BUTTON_STYLE.Secondary, disabled = false, url }) {
  const btn = { type: COMPONENT_TYPE.Button, style, label: truncate(label, 80) };
  if (emoji) btn.emoji = { name: emoji };
  if (disabled) btn.disabled = true;
  if (style === BUTTON_STYLE.Link && url) btn.url = url;
  else btn.custom_id = encodeCustomId(action, ownerId, arg);
  return btn;
}

function containerPayload(children, { accentColor = 0xe12d84, ephemeral = true } = {}) {
  return {
    flags: MESSAGE_FLAG_IS_COMPONENTS_V2 | (ephemeral ? MESSAGE_FLAG_EPHEMERAL : 0),
    components: [{ type: COMPONENT_TYPE.Container, accent_color: accentColor, components: children }]
  };
}

export function countComponents(node) {
  if (Array.isArray(node)) return node.reduce((sum, item) => sum + countComponents(item), 0);
  if (!node || typeof node !== 'object') return 0;
  let count = typeof node.type === 'number' ? 1 : 0;
  if (Array.isArray(node.components)) count += countComponents(node.components);
  if (node.accessory) count += countComponents(node.accessory);
  return count;
}

export function totalTextChars(node) {
  if (Array.isArray(node)) return node.reduce((sum, item) => sum + totalTextChars(item), 0);
  if (!node || typeof node !== 'object') return 0;
  let sum = node.type === COMPONENT_TYPE.TextDisplay ? String(node.content || '').length : 0;
  if (Array.isArray(node.components)) sum += totalTextChars(node.components);
  if (node.accessory) sum += totalTextChars(node.accessory);
  return sum;
}

// ตรวจ payload ก่อนส่ง กฎเดียวกับร้านค้า V2 แต่เขียนแยกไว้ในไฟล์นี้
// เพื่อให้แผงหลักไม่พังตามไฟล์ร้านเวลาอีกสายกำลังแก้อยู่
export function validatePayload(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object') return { ok: false, count: 0, errors: ['payload ไม่ถูกต้อง'] };
  if (!(Number(payload.flags) & MESSAGE_FLAG_IS_COMPONENTS_V2)) errors.push('ขาด flag IS_COMPONENTS_V2');
  if (payload.content) errors.push('Components V2 ใช้ content ร่วมไม่ได้');
  if (Array.isArray(payload.embeds) && payload.embeds.length) errors.push('Components V2 ใช้ embeds ร่วมไม่ได้');
  const count = countComponents(payload.components || []);
  if (count > MAX_COMPONENTS) errors.push(`component เกินเพดาน ${count}/${MAX_COMPONENTS}`);
  if (totalTextChars(payload.components || []) > MAX_TEXT_CHARS) errors.push('ข้อความรวมเกิน 4000 ตัวอักษร');
  const seenIds = new Set();
  const walk = node => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.custom_id) {
      if (String(node.custom_id).length > 100) errors.push('custom_id ยาวเกิน 100');
      if (seenIds.has(node.custom_id)) errors.push(`custom_id ซ้ำในข้อความเดียว: ${node.custom_id}`);
      seenIds.add(node.custom_id);
    }
    if (node.type === COMPONENT_TYPE.ActionRow && Array.isArray(node.components)) {
      const selects = node.components.filter(c => [3, 5, 6, 7, 8].includes(c.type));
      if (selects.length && node.components.length > 1) errors.push('ActionRow ที่มีเมนูเลือกต้องมีเมนูเดียว');
      if (node.components.length > 5) errors.push('ActionRow มีปุ่มเกิน 5');
    }
    if (Array.isArray(node.components)) walk(node.components);
    if (node.accessory) walk(node.accessory);
  };
  walk(payload.components || []);
  return { ok: errors.length === 0, count, errors };
}

function statusLines(statuses) {
  return CONTROL_SYSTEMS.map(sys => {
    const st = statuses?.[sys.id] || { status: 'unknown', noteTh: '' };
    const note = st.noteTh ? ` — ${safeText(st.noteTh, 90)}` : '';
    return `${sys.emoji} **${sys.label}** ${STATUS_LABEL_TH[st.status] || STATUS_LABEL_TH.unknown}${note}`;
  }).join('\n');
}

/**
 * แผงหลัก: สถานะทุกระบบในข้อความเดียว + ปุ่มเข้าระบบละปุ่ม
 * isAdmin=false จะไม่เห็นปุ่มระบบฝั่งแอดมิน (ยืนยันตัวตน/กัน raid/ตั้งค่า)
 * แต่ยังเห็นสถานะครบ จะได้รู้ว่าเซิร์ฟเวอร์มีอะไรเปิดอยู่
 * webUrl ใส่มาจะมีปุ่มลิงก์ไปเว็บ Studio ไม่ใส่ก็ไม่มีปุ่มลิงก์เปล่า ๆ
 */
export function buildControlPanelPayload({
  guildName = '',
  ownerId,
  settings = {},
  extras = {},
  isAdmin = false,
  webUrl = '',
  accentColor = 0xe12d84
} = {}) {
  const statuses = deriveSystemStatuses(settings, extras);
  const ready = countReady(statuses);
  const title = guildName
    ? `## 🐱 แผงควบคุม meovv — ${safeText(guildName, 60)}`
    : '## 🐱 แผงควบคุม meovv';
  const children = [
    textDisplay(`${title}\nกดปุ่มเข้าระบบที่ต้องการได้เลย ไม่ต้องพิมพ์คำสั่ง ตอนนี้พร้อมใช้ ${ready}/${CONTROL_SYSTEMS.length} ระบบ`),
    separator(),
    textDisplay(statusLines(statuses)),
    separator()
  ];

  const visible = CONTROL_SYSTEMS.filter(sys => isAdmin || !sys.adminOnly);
  for (let i = 0; i < visible.length; i += 4) {
    children.push(actionRow(visible.slice(i, i + 4).map(sys => button({
      action: 'open',
      ownerId,
      arg: sys.id,
      label: sys.label,
      emoji: sys.emoji,
      style: statuses[sys.id]?.status === 'ready' ? BUTTON_STYLE.Primary : BUTTON_STYLE.Secondary
    }))));
  }

  const footer = [
    button({ action: 'refresh', ownerId, label: 'รีเฟรชสถานะ', emoji: '🔄' })
  ];
  if (isAdmin) {
    footer.push(button({
      action: 'setup', ownerId, label: 'ตั้งค่าทั้งหมดให้เลย', emoji: '⚡',
      style: BUTTON_STYLE.Success
    }));
  }
  if (isHttpsUrl(webUrl)) {
    footer.push(button({
      label: 'เว็บ Studio', emoji: '🎨', style: BUTTON_STYLE.Link,
      url: String(webUrl).replace(/\/+$/, '')
    }));
  }
  children.push(actionRow(footer));

  return containerPayload(children, { accentColor });
}

/**
 * แผงย่อยของระบบเดียว: สถานะ เหตุผล ปุ่มใช้งาน/ตั้งค่า และปุ่มกลับเสมอ
 * ปุ่มฝั่งแอดมินถูกซ่อนเมื่อ isAdmin=false ชั้นบอทต้องตรวจสิทธิ์ซ้ำตอนกดจริง
 */
export function buildSystemPanelPayload({
  systemId,
  ownerId,
  settings = {},
  extras = {},
  isAdmin = false,
  accentColor = 0xe12d84
} = {}) {
  const sys = SYSTEM_BY_ID[systemId];
  if (!sys) return null;
  const statuses = deriveSystemStatuses(settings, extras);
  const st = statuses[systemId] || { status: 'unknown', noteTh: '' };
  const shortcut = sys.shortcutTh ? `\nทางลัดเดิมยังใช้ได้: \`${sys.shortcutTh}\`` : '';

  const children = [
    textDisplay(
      `## ${sys.emoji} ${sys.label}\n${sys.descTh}\n\nสถานะ: ${STATUS_LABEL_TH[st.status] || STATUS_LABEL_TH.unknown}`
      + (st.noteTh ? `\n${safeText(st.noteTh, 160)}` : '')
      + shortcut
    ),
    separator()
  ];

  const actions = (SYSTEM_ACTIONS[systemId] || []).filter(a => isAdmin || !a.adminOnly);
  for (let i = 0; i < actions.length; i += 3) {
    children.push(actionRow(actions.slice(i, i + 3).map(a => button({
      action: 'act',
      ownerId,
      arg: `${systemId}.${a.id}`,
      label: a.label,
      emoji: a.emoji,
      style: BUTTON_STYLE[a.style] || BUTTON_STYLE.Secondary
    }))));
  }
  if (!actions.length) {
    children.push(textDisplay('ระบบนี้ตั้งค่าได้เฉพาะแอดมินเซิร์ฟเวอร์'));
  }

  children.push(separator());
  children.push(actionRow([
    button({ action: 'home', ownerId, label: 'กลับแผงหลัก', emoji: '⬅️' }),
    button({ action: 'refresh', ownerId, arg: systemId, label: 'รีเฟรชสถานะ', emoji: '🔄' })
  ]));

  return containerPayload(children, { accentColor });
}

// ---------- แผนตั้งค่าอัตโนมัติตอนเชิญบอท ----------
// แต่ละขั้นบอกว่าต้องสร้างอะไร เก็บ id ลง settings ช่องไหน และขั้นไหน
// เจ้าของต้องทำเองจริง ๆ (มีแค่กรอกเบอร์รับเงิน กับให้ยศทีมงานกับคนจริง
// เพราะบอทแจกยศทีมงานเองไม่ได้ตามกฎ roleGuard)
// ชั้นบอทต้องทำแบบ idempotent: เจอห้อง/ยศชื่อเดิมที่ตัวเองสร้างไว้ให้ใช้ต่อ
// ไม่สร้างซ้ำ และไม่แตะห้องเดิมของเซิร์ฟเวอร์ที่ไม่ได้สร้างเอง
export const SETUP_STEPS = Object.freeze([
  Object.freeze({
    id: 'roles', labelTh: 'สร้างยศสมาชิกและยศทีมงาน',
    detailTh: 'ยศสมาชิกแจกอัตโนมัติได้ ยศทีมงานสร้างไว้เฉย ๆ เจ้าของกดให้คนจริงเอง',
    fillsSettings: Object.freeze(['autoRoleId', 'staffRoleId']),
    ownerActionTh: 'กดให้ยศทีมงานกับคนที่ไว้ใจเอง บอทไม่แจกให้'
  }),
  Object.freeze({
    id: 'channels', labelTh: 'สร้างหมวดและห้องพื้นฐาน',
    detailTh: 'ต้อนรับ ยืนยันตัวตน หน้าร้าน เปิดตั๋ว ห้องทีมงาน ห้องแจ้งเตือน',
    fillsSettings: Object.freeze(['welcomeChannelId', 'ticketCategoryId', 'ticketLogChannelId', 'paymentLogChannelId']),
    ownerActionTh: ''
  }),
  Object.freeze({
    id: 'verify_panel', labelTh: 'วางแผงยืนยันตัวตน',
    detailTh: 'ปุ่มเดียวรับยศสมาชิก ใช้ปุ่ม meovv_verify เดิม',
    fillsSettings: Object.freeze([]),
    ownerActionTh: ''
  }),
  Object.freeze({
    id: 'shop_panel', labelTh: 'วางแผงร้านค้า',
    detailTh: 'แผงร้านขายยศและทางเข้าร้าน Components V2 เดิม',
    fillsSettings: Object.freeze([]),
    ownerActionTh: 'กรอกเบอร์รับเงินครั้งเดียวตอนพร้อมขายจริง'
  }),
  Object.freeze({
    id: 'ticket_panel', labelTh: 'วางแผงเปิดตั๋ว',
    detailTh: 'เมนูเลือกหัวข้อเดิม สมาชิกกดเปิดห้องส่วนตัวได้เลย',
    fillsSettings: Object.freeze([]),
    ownerActionTh: ''
  }),
  Object.freeze({
    id: 'guard_on', labelTh: 'เปิดกัน raid/สแปมแบบปกติ',
    detailTh: 'กันลิงก์ชวน สแปม แจ้งเตือนบัญชีใหม่ ไม่เตะใครเอง',
    fillsSettings: Object.freeze(['automod']),
    ownerActionTh: ''
  }),
  Object.freeze({
    id: 'welcome_on', labelTh: 'เปิดข้อความต้อนรับ',
    detailTh: 'ทักสมาชิกใหม่ในห้องต้อนรับพร้อมบอกทางไปยืนยันตัวตน',
    fillsSettings: Object.freeze(['welcomeEnabled']),
    ownerActionTh: ''
  }),
  Object.freeze({
    id: 'control_panel', labelTh: 'วางแผงหลักในห้องทีมงาน',
    detailTh: 'เจ้าของกดแผงเดียวเห็นสถานะทุกระบบและตั้งค่าต่อจากปุ่ม',
    fillsSettings: Object.freeze([]),
    ownerActionTh: ''
  })
]);

/**
 * ประเมินแผนตั้งค่าจาก settings + extras ชุดเดียวกับ deriveSystemStatuses
 * คืนขั้นเรียงตามลำดับทำจริง พร้อม state: done | todo | waiting_owner
 * waiting_owner คือขั้นที่ระบบทำต่อเองไม่ได้ ต้องรอเจ้าของ (เบอร์รับเงิน)
 */
export function buildSetupPlan(settings = {}, extras = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const x = extras && typeof extras === 'object' ? extras : {};
  const automod = s.automod && typeof s.automod === 'object' ? s.automod : {};

  const doneById = {
    roles: hasId(s.autoRoleId) && hasId(s.staffRoleId),
    channels: hasId(s.welcomeChannelId) && hasId(s.ticketCategoryId),
    verify_panel: x.verifyPanelPosted === true,
    shop_panel: x.shopPanelPosted === true,
    ticket_panel: x.ticketPanelPosted === true,
    guard_on: Boolean(automod.enabled || automod.antiRaid) && hasId(automod.logChannelId),
    welcome_on: Boolean(s.welcomeEnabled) && hasId(s.welcomeChannelId),
    control_panel: x.controlPanelPosted === true
  };

  const steps = SETUP_STEPS.map(step => {
    let state = doneById[step.id] ? 'done' : 'todo';
    // แผงร้านวางได้เลยแม้ยังไม่มีเบอร์ แต่ขายจริงต้องรอเจ้าของกรอกเบอร์
    if (step.id === 'shop_panel' && state === 'done' && !hasWalletPhone(s)) {
      state = 'waiting_owner';
    }
    return { ...step, state };
  });

  return {
    steps,
    doneCount: steps.filter(step => step.state === 'done').length,
    totalCount: steps.length,
    nextStep: steps.find(step => step.state === 'todo') || null,
    waitingOwner: steps.filter(step => step.state === 'waiting_owner')
  };
}
