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

export const ROLE_PERMISSION_MAP = Object.freeze([
  Object.freeze({ role: 'member', labelTh: 'สมาชิก/ผู้เล่น', sees: Object.freeze(['welcome', 'verify', 'shop', 'ticket', 'cards', 'general']), grant: 'auto', noteTh: 'ไม่มีสิทธิ์ผู้ดูแล แจกหลังยืนยันตัวตนได้' }),
  Object.freeze({ role: 'customer', labelTh: 'ลูกค้า/นักสะสม', sees: Object.freeze(['welcome', 'verify', 'shop', 'ticket', 'cards', 'general']), grant: 'purchase', noteTh: 'ให้หลังจ่ายครบเท่านั้น ไม่มีสิทธิ์ผู้ดูแล' }),
  Object.freeze({ role: 'staff', labelTh: 'ทีมงาน', sees: Object.freeze(['welcome', 'verify', 'shop', 'ticket', 'cards', 'general', 'staff', 'alerts']), grant: 'manual-only', noteTh: 'เจ้าของกดให้คนจริงเอง บอทไม่แจกเอง' })
]);

const idOk = v => /^\d{15,22}$/.test(String(v || ''));

export function buildAutoSetupPlan(templateId = 'shop', settings = {}, existing = {}) {
  const tpl = SETUP_TEMPLATES[templateId] || SETUP_TEMPLATES.shop;
  const s = settings || {};
  const rooms = existing.rooms || {};
  const steps = [
    { id: 'roles', labelTh: 'สร้างยศสมาชิก ลูกค้า และทีมงาน', done: idOk(s.autoRoleId) && idOk(s.staffRoleId) },
    ...tpl.rooms.map(([key, name, visibility, topic]) => ({
      id: `room:${key}`, key, name, visibility, topic, labelTh: `สร้างห้อง ${name}`,
      done: idOk(rooms[key]) || idOk(s[`${key}ChannelId`])
    })),
    { id: 'panels', labelTh: 'วางแผงยืนยันตัวตน ร้าน ตั๋ว และการ์ด', done: Boolean(existing.panelsPosted) },
    { id: 'guard', labelTh: 'เปิดกัน raid แบบปกติ', done: Boolean(s.automod?.enabled && idOk(s.automod?.logChannelId)) },
    { id: 'welcome', labelTh: 'เปิดข้อความต้อนรับ', done: Boolean(s.welcomeEnabled && idOk(s.welcomeChannelId)) },
    { id: 'control', labelTh: 'วางแผงหลักในห้องทีมงาน', done: Boolean(existing.controlPanelPosted) }
  ];
  return {
    template: tpl,
    steps,
    todo: steps.filter(x => !x.done),
    doneCount: steps.filter(x => x.done).length,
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
