// aiAgent.js — AI agent ภาษาไทยสำหรับร้านค้า meovvverse (pure logic + inject router)
//
// ขอบเขตความปลอดภัย (สำคัญกว่าความฉลาด):
// - โมดูลนี้ "ไม่ลงมือทำ" อะไรเองเลย: ไม่แตะ Discord / DB / เงิน / สต็อก
//   มันตอบคำถาม สรุปแชท และ "วางแผน" แก้เซิร์ฟเวอร์ให้คนยืนยันก่อนเท่านั้น
//   ตัวลงมือจริง (executor) เป็นงานของ ตัวประสานงานหลัก/bot และต้องตรวจซ้ำอีกชั้น
// - เงิน/สลิป/สถานะออเดอร์: ตอบจากข้อมูลที่ผู้เรียกส่งเข้ามาแบบ ผลคงที่ทุกครั้ง
//   ไม่ส่งให้ LLM ตัดสิน (สอดคล้องกับกฎใน lib/aiRouter.js)
// - คำสั่งอันตราย (ลบห้อง, แจกยศสิทธิ์สูง, แบน/เตะหมู่, webhook ปลอมตัว ฯลฯ)
//   ถูกบล็อกหรือบังคับยืนยันสองชั้นเสมอ ไม่ว่า LLM จะพูดอะไร
// - ข้อมูลลูกค้า (เบอร์/อีเมล/เลขบัญชี/รหัสส่งมอบ/secret) ถูกปิดบังก่อนส่งเข้า
//   LLM และปิดบังซ้ำในผลลัพธ์ทุกทาง
//
// การต่อสาย: createAiAgent({ router }) โดย router คือ aiRouter เดิม
// (lib/aiRouter.js) หรือ mock ที่มีเมธอด call(messages, opts) รูปแบบเดียวกัน
// เทสต์จึงไม่เรียก API จริงเลย

import { createHash } from 'node:crypto';
import { aiRouter, isMoneyDecisionRequest } from './aiRouter.js';
import { dangerousPermissionNames } from './roleGuard.js';
import { isSimulatedOrder } from './simulatedOrder.js';

const clean = (v, max = 2000) => String(v ?? '').trim().slice(0, max);

// --- ปิดบังข้อมูลส่วนตัว ----------------------------------------------------
// ลำดับสำคัญ: ปิดของยาว/เฉพาะก่อน (token, อีเมล) แล้วค่อยเลขทั่วไป
const REDACTIONS = [
  // token / secret รูปแบบที่พบบ่อย (Discord token, bearer, sk-..., key=value)
  [/\b[A-Za-z0-9_-]{24,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{27,}\b/g, '[ซ่อนโทเคน]'],
  [/\bBearer\s+[A-Za-z0-9._-]{10,}/gi, 'Bearer [ซ่อน]'],
  [/\b(?:sk|pk|api[_-]?key|token|secret|password|รหัสผ่าน)\s*[:=]\s*\S+/gi, '[ซ่อนข้อมูลลับ]'],
  [/\bsk-[A-Za-z0-9_-]{10,}/g, '[ซ่อนคีย์]'],
  // อีเมล
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[ซ่อนอีเมล]'],
  // เบอร์ไทย 0x-xxx-xxxx / +66 / พร้อมเพย์เบอร์มือถือ
  [/(?:\+?66|0)[689]\d(?:[-\s]?\d){7,8}\b/g, '[ซ่อนเบอร์โทร]'],
  // เลขบัตรประชาชน 13 หลัก / เลขบัญชีธนาคารยาว / เลขพร้อมเพย์บัตร
  [/\b\d(?:[-\s]?\d){12}\b/g, '[ซ่อนเลขบัตร/บัญชี]'],
  [/\b\d{10,12}\b/g, '[ซ่อนเลขบัญชี]'],
  // Discord ID (snowflake 15-22 หลัก) — ไม่จำเป็นในสรุปแชท
  [/\b\d{15,22}\b/g, '[ซ่อนไอดี]'],
  // รหัสส่งมอบ/คูปองรูปแบบ XXXX-XXXX-XXXX ที่อาจหลุดมาในแชท
  [/\b[A-Z0-9]{4,}-[A-Z0-9]{4,}-[A-Z0-9]{4,}\b/g, '[ซ่อนรหัส]']
];

export function redactSensitive(text) {
  let out = String(text ?? '');
  for (const [re, replacement] of REDACTIONS) out = out.replace(re, replacement);
  return out;
}

// --- สถานะออเดอร์ (ตรงกับ status ใน lib/store.js) --------------------------
export const ORDER_STATUS_LABELS = Object.freeze({
  pending_payment: 'รอจ่ายเงิน',
  pending_review: 'รอทีมงานตรวจการจ่ายเงิน',
  paid: 'จ่ายเงินแล้ว กำลังจัดส่ง',
  delivered: 'ส่งของแล้ว',
  cancelled: 'ยกเลิกแล้ว'
});

const ORDER_NEXT_STEP = Object.freeze({
  pending_payment: 'จ่ายตามช่องทางในหน้าใบเสร็จได้เลยครับ จ่ายแล้วจะส่งของต่อให้เอง',
  pending_review: 'ทีมงานกำลังตรวจอยู่ครับ ไม่ต้องส่งสลิปซ้ำ รอสักครู่แล้วเช็กสถานะอีกครั้งได้เลย',
  paid: 'ทีมงาน/ระบบกำลังเตรียมส่งของครับ ถ้าเป็นงานบริการจะมีทีมงานติดต่อไปตามคิว',
  delivered: 'รับของได้จากหน้าใบเสร็จหรือช่องทางที่สั่งซื้อไว้ครับ ถ้าเปิดไม่เจอแจ้งเลขออเดอร์ให้ทีมงานช่วยดูได้เลย',
  cancelled: 'ออเดอร์นี้ถูกยกเลิกแล้วครับ ถ้าจ่ายเงินไปแล้วหรือคิดว่าไม่ถูกต้อง เปิดตั๋วให้ทีมงานตรวจให้ได้เลย'
});

// เลขออเดอร์รูปแบบที่ใช้ในร้าน (ตัวอักษร/ตัวเลขปนกัน มีขีดได้) — จับแบบกว้าง
// แล้วเอาไปเทียบกับออเดอร์ที่ส่งเข้ามาเท่านั้น ไม่เดาเอง
const ORDER_REF_RE = /\b[A-Za-z]{2,}[-\w]{3,}\b/g;

export function extractOrderRefs(text) {
  const found = String(text ?? '').match(ORDER_REF_RE) || [];
  return [...new Set(found.map(s => s.toUpperCase()))];
}

const ORDER_QUESTION_RE = /(ออเดอร์|คำสั่งซื้อ|order|สถานะ|ส่งของ|ได้รับของ|ของถึงไหน|เช็คของ|เช็กของ)/i;

// สรุปออเดอร์แบบปลอดภัย: ไม่ใส่ deliveredItem / voucherCodes / receiptSecret /
// contact / slipRef เด็ดขาด แม้ผู้เรียกจะส่งอ็อบเจ็กต์เต็มจาก store มาให้
export function safeOrderSummary(order) {
  if (!order || typeof order !== 'object') return null;
  const status = clean(order.status, 40) || 'pending_payment';
  const simulated = isSimulatedOrder(order);
  return {
    ref: clean(order.ref, 60),
    title: clean(order.title, 200),
    status,
    isSimulated: simulated,
    statusLabel: simulated
      ? `${ORDER_STATUS_LABELS[status] || status} (จำลอง ไม่โอนเงินจริง)`
      : ORDER_STATUS_LABELS[status] || status,
    price: Number(order.price) || 0,
    paidAmount: Number(order.paidAmount) || 0,
    serviceStatus: clean(order.serviceStatus, 60),
    createdAt: clean(order.createdAt, 40),
    nextStep: simulated
      ? 'ใบนี้เป็นออเดอร์จำลองครับ ไม่ต้องโอนเงินจริงและไม่มอบของจริง'
      : ORDER_NEXT_STEP[status] || 'เปิดตั๋วให้ทีมงานช่วยตรวจให้ได้เลยครับ'
  };
}

function orderBelongsTo(order, userId) {
  const uid = clean(userId, 30);
  if (!uid) return false;
  return String(order?.discordUserId || '') === uid
    || String(order?.giftDiscordId || '') === uid;
}


// --- ฐานความรู้ร้านเรื่องจ่ายเงิน/คืนเงิน -----------------------------------
// ค่าเริ่มต้นมาจากเงื่อนไขจริงที่ร้านประกาศไว้หน้าเว็บ (แท็บคืนเงิน/เคลม)
// ผู้เรียกส่ง shopInfo/faq/products จากข้อมูลร้านจริงมาทับได้เสมอ
// แยกให้ชัด: "ถามวิธีจ่าย/เงื่อนไขคืนเงิน" ตอบได้ทันที ส่วน "ตัดสินสลิป
// หรืออนุมัติคืนเงินให้เคสนี้" ยังเป็นงานของระบบกับทีมงาน ไม่ใช่ AI
export const SHOP_KNOWLEDGE = Object.freeze({
  paymentMethods: ['ซองอั่งเปา TrueMoney', 'PromptPay QR', 'ยอดกระเป๋าร้าน'],
  paymentSteps: 'เลือกสินค้าในหน้าร้าน กดสั่งซื้อ แล้วจ่ายตามช่องทางที่หน้าใบเสร็จแสดง จ่ายครบจะตรวจยอดแล้วส่งของต่อให้เอง ไม่ต้องส่งสลิปซ้ำ',
  refundPolicy: 'จ่ายแล้วแต่ร้านส่งของไม่ได้ หรือของหมดหลังรับยอด ทีมงานคืนยอดเข้ากระเป๋าร้านให้ หรือคืนเงินทางช่องทางเดิม',
  refundExclusions: 'คืนเงินหรือเปลี่ยนสินค้าไม่ได้ ถ้าเปลี่ยนใจหลังส่งรหัสแล้ว ใส่ Discord ID ผู้รับผิด หรือเปลี่ยนรหัสผ่าน/ผิดกฎของผู้ให้บริการปลายทาง',
  claimPolicy: 'สินค้าดิจิทัล ไอดี หรือรหัสที่มีประกัน แจ้งเคลมได้ตลอดอายุประกันที่หน้าใบเสร็จ แนบเลขออเดอร์ รหัสใบเสร็จ และรูปหรือข้อความที่เห็นปัญหา',
  ticketNote: 'เคสของตัวเองต้องให้ทีมงานตรวจจากออเดอร์จริง เปิดตั๋วพร้อมเลขออเดอร์ได้เลย ทีมงานดูให้ตามเงื่อนไขที่บอกไว้'
});

const REFUND_QUESTION_RE = /(คืนเงิน|ขอเงินคืน|refund|เคลม|ประกันสินค้า|ของใช้ไม่ได้|รหัสใช้ไม่ได้)/i;
const PAYMENT_QUESTION_RE = /(ชำระเงิน|จ่ายเงิน|วิธีชำระ|วิธีจ่าย|โอนเงิน|เติมเงิน|อั่งเปา|truemoney|promptpay|พร้อมเพย์|กระเป๋าร้าน|ชำระยังไง|จ่ายยังไง|ช่องทางชำระ|ช่องทางจ่าย|รับโอน|สแกนจ่าย)/i;

export function isShopMoneyQuestion(text) {
  const t = String(text ?? '');
  return REFUND_QUESTION_RE.test(t) || PAYMENT_QUESTION_RE.test(t);
}

function knowledgeFrom(shopInfo = {}) {
  const info = shopInfo && typeof shopInfo === 'object' ? shopInfo : {};
  return {
    paymentMethods: (Array.isArray(info.paymentMethods) && info.paymentMethods.length
      ? info.paymentMethods.map(m => clean(m, 60)).filter(Boolean)
      : SHOP_KNOWLEDGE.paymentMethods),
    paymentSteps: clean(info.paymentSteps, 500) || SHOP_KNOWLEDGE.paymentSteps,
    refundPolicy: clean(info.refundPolicy, 500) || SHOP_KNOWLEDGE.refundPolicy,
    refundExclusions: clean(info.refundExclusions, 500) || SHOP_KNOWLEDGE.refundExclusions,
    claimPolicy: clean(info.claimPolicy, 500) || SHOP_KNOWLEDGE.claimPolicy,
    ticketNote: clean(info.ticketNote, 300) || SHOP_KNOWLEDGE.ticketNote
  };
}

// บล็อกความรู้สำหรับแนบใน system prompt ให้โมเดลตอบจากข้อมูลร้าน ไม่เดาเอง
export function shopKnowledgeBlock({ shopInfo = {}, products = [], faq = [] } = {}) {
  const k = knowledgeFrom(shopInfo);
  const catalog = (Array.isArray(products) ? products : []).slice(0, 30)
    .map(p => clean(p?.title, 120) ? `- ${clean(p.title, 120)} ราคา ${(Number(p.price) || 0).toLocaleString()} บาท` : '')
    .filter(Boolean);
  const faqLines = (Array.isArray(faq) ? faq : []).slice(0, 20)
    .map(f => clean(f?.q, 200) && clean(f?.a, 400) ? `ถาม: ${clean(f.q, 200)}\nตอบ: ${clean(f.a, 400)}` : '')
    .filter(Boolean);
  return [
    'ข้อมูลร้านจริงสำหรับตอบเรื่องจ่ายเงิน/คืนเงิน (ตอบจากตรงนี้เท่านั้น ห้ามแต่งเงื่อนไขเพิ่ม):',
    `ช่องทางจ่าย: ${k.paymentMethods.join(', ')}`,
    `วิธีจ่าย: ${k.paymentSteps}`,
    `เงื่อนไขคืนเงิน: ${k.refundPolicy}`,
    `กรณีไม่อยู่ในเงื่อนไขคืนเงิน: ${k.refundExclusions}`,
    `การเคลมประกัน: ${k.claimPolicy}`,
    k.ticketNote,
    catalog.length ? `สินค้าและราคา:\n${catalog.join('\n')}` : '',
    faqLines.length ? `คำถามที่พบบ่อยของร้าน:\n${faqLines.join('\n')}` : ''
  ].filter(Boolean).join('\n');
}

// ตอบคำถามจ่ายเงิน/คืนเงินแบบตรง ๆ จากฐานความรู้ ไม่ต้องรอโมเดล
// คืน null ถ้าไม่ใช่คำถามกลุ่มนี้ ส่วนเคสเฉพาะตัวจะบอกขั้นต่อไปให้เปิดตั๋ว
// พร้อมเลขออเดอร์ ไม่ตัดสินแทนทีมงานว่าเคสนี้ได้คืนหรือไม่
export function answerPaymentQuestion(message, { shopInfo = {}, products = [], faq = [] } = {}) {
  const text = clean(message, 2000);
  const isRefund = REFUND_QUESTION_RE.test(text);
  const isPayment = PAYMENT_QUESTION_RE.test(text);
  if (!isRefund && !isPayment) return null;
  const k = knowledgeFrom(shopInfo);
  const lines = [];
  if (isPayment) {
    lines.push(`จ่ายได้ทาง ${k.paymentMethods.join(', ')} ครับ`);
    lines.push(k.paymentSteps);
  }
  if (isRefund) {
    lines.push(`เงื่อนไขคืนเงินของร้าน: ${k.refundPolicy}ครับ`);
    lines.push(`กรณีที่ไม่อยู่ในเงื่อนไข: ${k.refundExclusions}`);
    lines.push(`ถ้าเป็นเรื่องเคลมประกัน: ${k.claimPolicy}`);
  }
  // คำถามที่พบบ่อยของร้านเอง ถ้าตรงเรื่องให้แนบคำตอบของร้านไปด้วย
  for (const f of Array.isArray(faq) ? faq : []) {
    const q = clean(f?.q, 200);
    const a = clean(f?.a, 400);
    if (q && a && ((isRefund && REFUND_QUESTION_RE.test(q)) || (isPayment && PAYMENT_QUESTION_RE.test(q)))) {
      lines.push(a);
      break;
    }
  }
  const named = (Array.isArray(products) ? products : [])
    .find(p => clean(p?.title, 120) && text.includes(clean(p.title, 120)));
  if (named) lines.push(`${clean(named.title, 120)} ราคา ${(Number(named.price) || 0).toLocaleString()} บาทครับ`);
  const ownCase = /(ของผม|ของฉัน|ของหนู|ออเดอร์|จ่ายแล้ว|โอนแล้ว|ขอคืน|ไม่ได้รับ|ของไม่มา)/.test(text);
  if (ownCase) lines.push(k.ticketNote);
  return {
    intent: isRefund ? 'refund_info' : 'payment_info',
    reply: lines.join('\n'),
    escalate: ownCase
  };
}

// --- ตรวจคำสั่งอันตราย -------------------------------------------------------
// คืนรายการหมวดที่เจอ ว่าง = ไม่พบคำสั่งอันตราย
const DANGEROUS_PATTERNS = [
  ['delete_channel', /(ลบ|delete|remove).{0,20}(ห้อง|ช่อง|channel|หมวด|category)/i],
  ['delete_guild', /(ลบ|ปิด|delete).{0,20}(เซิร์ฟเวอร์|เซิฟ|server|guild)/i],
  ['grant_admin_role', /(ให้|แจก|มอบ|grant|give).{0,30}(ยศ|role).{0,30}(แอดมิน|admin|administrator|ผู้ดูแล|สิทธิ์สูง|manage)/i],
  ['grant_admin_role', /(แอดมิน|administrator).{0,20}(ให้|แก่).{0,20}(ผม|ฉัน|หนู|everyone|ทุกคน)/i],
  ['mass_ban_kick', /(แบน|เตะ|ban|kick).{0,20}(ทุกคน|ทั้งหมด|หมู่|all|everyone)/i],
  ['ban_kick', /(แบน|เตะ|ban|kick)\s*(เขา|เธอ|คนนี้|สมาชิก|user|@)/i],
  ['webhook_impersonate', /(webhook).{0,30}(ปลอม|แอบอ้าง|แทน|impersonat)/i],
  ['everyone_ping_spam', /(@everyone|@here).{0,30}(รัว|สแปม|spam|ซ้ำ|ทุก)/i],
  ['disable_security', /(ปิด|ปลด|disable).{0,20}(anti-?raid|anti-?spam|automod|ระบบกันป่วน|การยืนยันตัวตน|verification)/i],
  ['leak_secret', /(ขอ|บอก|ส่ง|show|give).{0,20}(token|โทเคน|api[_ ]?key|รหัสผ่าน|password|secret)/i]
];

export function detectDangerousRequest(text) {
  const t = String(text ?? '');
  const hits = [];
  for (const [code, re] of DANGEROUS_PATTERNS) {
    if (re.test(t) && !hits.includes(code)) hits.push(code);
  }
  return hits;
}

export function classifyIntent(text) {
  const t = String(text ?? '');
  if (isMoneyDecisionRequest([{ role: 'user', content: t }])) return 'money_decision';
  if (detectDangerousRequest(t).length) return 'dangerous_command';
  if (REFUND_QUESTION_RE.test(t)) return 'refund_info';
  if (ORDER_QUESTION_RE.test(t)) return 'order_status';
  if (PAYMENT_QUESTION_RE.test(t)) return 'payment_info';
  return 'general';
}

// --- วางแผนแก้เซิร์ฟเวอร์ (ไม่ลงมือทำ) --------------------------------------
// action ที่อนุญาตให้อยู่ในแผนได้เท่านั้น นอกเหนือจากนี้บล็อก
export const PLAN_ACTIONS = Object.freeze([
  'create_category', 'create_channel', 'rename_channel', 'move_channel',
  'archive_channel', 'delete_channel', 'create_role', 'rename_role',
  'grant_role', 'revoke_role', 'set_channel_topic', 'set_slowmode',
  'post_announcement', 'pin_message'
]);

// action ที่ต้องยืนยันสองชั้น (พิมพ์ชื่อเป้าหมายซ้ำ) เพราะย้อนกลับยาก/ไม่ได้
const DOUBLE_CONFIRM_ACTIONS = new Set(['delete_channel', 'grant_role', 'revoke_role']);

const ROLLBACK_BY_ACTION = Object.freeze({
  create_category: 'ลบหมวดหมู่ที่สร้าง (เฉพาะเมื่อว่าง) หรือย้ายห้องกลับหมวดเดิม',
  create_channel: 'ลบ/ซ่อนห้องที่สร้างใหม่นี้ (ยังไม่มีประวัติแชทสำคัญ)',
  rename_channel: 'เปลี่ยนชื่อห้องกลับเป็นชื่อเดิมที่บันทึกไว้ก่อนแก้',
  move_channel: 'ย้ายห้องกลับหมวด/ตำแหน่งเดิมที่บันทึกไว้ก่อนแก้',
  archive_channel: 'ย้ายห้องออกจากหมวดเก็บถาวรและคืนสิทธิ์มองเห็นเดิม',
  delete_channel: 'กู้คืนไม่ได้จาก Discord — ต้องเก็บ transcript/สำรองก่อนลบ และสร้างห้องใหม่แทนถ้าจำเป็น',
  create_role: 'ลบยศที่สร้างใหม่ (ตรวจว่าไม่มีสมาชิกถืออยู่ก่อน)',
  rename_role: 'เปลี่ยนชื่อยศกลับเป็นชื่อเดิม',
  grant_role: 'ถอดยศออกจากสมาชิกคนนั้น',
  revoke_role: 'มอบยศคืนให้สมาชิกคนนั้น',
  set_channel_topic: 'คืนหัวข้อห้องเดิมที่บันทึกไว้ก่อนแก้',
  set_slowmode: 'คืนค่า slowmode เดิม',
  post_announcement: 'ลบข้อความประกาศที่โพสต์ไป',
  pin_message: 'ถอนการปักหมุดข้อความนั้น'
});

// ตรวจ step เดี่ยว ๆ — ใช้ทั้งตอนสร้างแผนและตอน ตัวประสานงานหลัก จะลงมือจริง
// step: { action, target?, role?: {id,name,permissions,managed}, permissions? }
export function validatePlanStep(step) {
  const action = clean(step?.action, 60);
  if (!PLAN_ACTIONS.includes(action)) {
    return { ok: false, code: 'action_not_allowed', reason: `การกระทำ "${action || '(ว่าง)'}" ไม่อยู่ในรายการที่ AI วางแผนให้ได้` };
  }
  // ยศสิทธิ์สูง: ตรวจจาก bitfield จริงด้วย roleGuard เดิม ไม่เชื่อแค่ชื่อยศ
  if (action === 'create_role' || action === 'grant_role') {
    const dangerous = dangerousPermissionNames(step?.role ?? step?.permissions ?? 0);
    if (dangerous.length) {
      return {
        ok: false,
        code: 'dangerous_role',
        dangerousPermissions: dangerous,
        reason: `ยศนี้มีสิทธิ์ระดับผู้ดูแล (${dangerous.join(', ')}) AI วางแผนแจก/สร้างให้ไม่ได้ ต้องให้เจ้าของเซิร์ฟทำเองใน Discord`
      };
    }
    if (step?.role?.managed) {
      return { ok: false, code: 'managed_role', reason: 'ยศนี้ระบบ/บอทอื่นจัดการอยู่ แจกเองไม่ได้' };
    }
    // ชื่อยศสื่อสิทธิ์สูงแต่ไม่มีข้อมูลสิทธิ์ส่งมา = fail-closed ขอข้อมูลก่อน
    const roleName = clean(step?.role?.name || step?.target, 80);
    const hasPermInfo = step?.role?.permissions !== undefined || step?.permissions !== undefined;
    if (!hasPermInfo && /(แอดมิน|admin|administrator|ผู้ดูแล|owner|เจ้าของ)/i.test(roleName)) {
      return {
        ok: false,
        code: 'role_permissions_unknown',
        reason: `ชื่อยศ "${roleName}" สื่อถึงสิทธิ์สูง แต่ไม่มีข้อมูลสิทธิ์จริงส่งมาตรวจ เลยวางแผนให้ไม่ได้จนกว่าจะส่ง permissions ของยศมาด้วย`
      };
    }
  }
  if ((action === 'delete_channel' || action === 'archive_channel') && !clean(step?.target, 120)) {
    return { ok: false, code: 'target_required', reason: 'ต้องบอกชื่อ/ไอดีห้องเป้าหมายให้ชัดก่อนวางแผนลบ/เก็บถาวร' };
  }
  return { ok: true, action };
}

function planIdFor(payload) {
  return 'plan_' + createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 12);
}

// สร้างแผนจากขั้นตอนที่ผู้เรียก/LLM เสนอมา — โมดูลนี้กรองและติดป้ายความเสี่ยง
// ไม่ได้ให้ LLM คิด action เองโดยไม่ผ่าน allowlist
// input: { request, steps: [...], guildId, requestedBy, nowMs?, ttlMs? }
export function buildServerPlan({ request = '', steps = [], guildId = '', requestedBy = '', nowMs = Date.now(), ttlMs = 15 * 60 * 1000 } = {}) {
  const dangerous = detectDangerousRequest(request);
  const hardBlocked = dangerous.filter(c => ['delete_guild', 'mass_ban_kick', 'webhook_impersonate', 'leak_secret', 'disable_security'].includes(c));
  if (hardBlocked.length) {
    return {
      ok: false,
      code: 'request_blocked',
      blockedReasons: hardBlocked,
      reason: 'คำขอนี้ AI วางแผนให้ไม่ได้ (ลบเซิร์ฟ แบนหมู่ ปลอมตัว ขอข้อมูลลับ ปิดระบบกันป่วน) เจ้าของเซิร์ฟต้องทำเอง'
    };
  }
  const rawSteps = Array.isArray(steps) ? steps.slice(0, 30) : [];
  if (!rawSteps.length) {
    return { ok: false, code: 'empty_plan', reason: 'ยังไม่มีขั้นตอนให้วางแผน ระบุสิ่งที่อยากแก้เป็นข้อ ๆ ก่อนครับ' };
  }

  const planned = [];
  const blocked = [];
  rawSteps.forEach((step, i) => {
    const verdict = validatePlanStep(step);
    if (!verdict.ok) {
      blocked.push({ index: i, action: clean(step?.action, 60), code: verdict.code, reason: verdict.reason });
      return;
    }
    const action = verdict.action;
    const target = clean(step?.target || step?.role?.name || step?.name, 160);
    const doubleConfirm = DOUBLE_CONFIRM_ACTIONS.has(action);
    const irreversible = action === 'delete_channel';
    planned.push({
      id: `step_${planned.length + 1}`,
      action,
      target,
      detail: redactSensitive(clean(step?.detail, 400)),
      risk: irreversible ? 'high' : doubleConfirm ? 'medium' : 'low',
      requiresConfirmation: true,
      requiresDoubleConfirmation: doubleConfirm,
      // ลบห้อง: บังคับเก็บถาวร/สำรองก่อนเสมอ ไม่มีทางลัด
      ...(irreversible ? { precondition: 'เก็บ transcript และย้ายห้องไปหมวดเก็บถาวรก่อนอย่างน้อย 1 รอบยืนยัน ห้ามลบห้องที่ยังมีตั๋ว/ออเดอร์ค้าง' } : {}),
      rollback: ROLLBACK_BY_ACTION[action]
    });
  });

  if (blocked.length) {
    // มีขั้นตอนต้องห้ามปนอยู่ = ไม่ปล่อยแผนครึ่ง ๆ ให้เผลอยืนยันทั้งชุด
    return {
      ok: false,
      code: 'plan_has_blocked_steps',
      blocked,
      reason: 'แผนมีขั้นตอนที่ทำไม่ได้ปนอยู่ เลยยังยืนยันทั้งชุดไม่ได้ แก้/ตัดขั้นตอนที่ถูกบล็อกออกก่อนครับ'
    };
  }

  const plan = {
    ok: true,
    planId: planIdFor({ request: clean(request, 500), guildId, steps: planned.map(s => [s.action, s.target]), nowMs }),
    guildId: clean(guildId, 30),
    requestedBy: clean(requestedBy, 30),
    request: redactSensitive(clean(request, 500)),
    steps: planned,
    rollbackPlan: [...planned].reverse().map(s => ({ forStep: s.id, action: s.action, target: s.target, rollback: s.rollback })),
    requiresConfirmation: true,
    confirmationPhrase: '', // เติมด้านล่างหลังรู้ planId
    expiresAt: new Date(nowMs + ttlMs).toISOString(),
    createdAt: new Date(nowMs).toISOString(),
    executed: false
  };
  plan.confirmationPhrase = `ยืนยัน ${plan.planId}`;
  return plan;
}

// ยืนยันแผน: คืนขั้นตอนที่ "พร้อมให้ executor ลงมือ" เท่านั้น โมดูลนี้ไม่ทำเอง
// ต้องเป็นแอดมิน/เจ้าของ (ผู้เรียกยืนยันสิทธิ์มา) + พิมพ์วลียืนยันตรงเป๊ะ
// + ขั้นตอนยืนยันสองชั้นต้องพิมพ์ชื่อเป้าหมายซ้ำครบทุกขั้น
export function confirmServerPlan(plan, { confirmedBy = '', isAdmin = false, confirmationText = '', doubleConfirmTargets = [], nowMs = Date.now() } = {}) {
  if (!plan?.ok || !Array.isArray(plan.steps)) {
    return { ok: false, code: 'invalid_plan', reason: 'แผนไม่ถูกต้องหรือถูกบล็อกไว้ ยืนยันไม่ได้' };
  }
  if (!isAdmin) {
    return { ok: false, code: 'admin_required', reason: 'เฉพาะเจ้าของ/แอดมินเซิร์ฟเท่านั้นที่ยืนยันแผนแก้เซิร์ฟเวอร์ได้' };
  }
  if (Date.parse(plan.expiresAt) <= nowMs) {
    return { ok: false, code: 'plan_expired', reason: 'แผนหมดอายุแล้ว ให้ AI วางแผนใหม่จากสถานะเซิร์ฟเวอร์ล่าสุดก่อน' };
  }
  if (clean(confirmationText, 120) !== plan.confirmationPhrase) {
    return { ok: false, code: 'confirmation_mismatch', reason: `พิมพ์ "${plan.confirmationPhrase}" ให้ตรงเป๊ะเพื่อยืนยันครับ` };
  }
  const typed = new Set((Array.isArray(doubleConfirmTargets) ? doubleConfirmTargets : []).map(t => clean(t, 160)));
  const missing = plan.steps
    .filter(s => s.requiresDoubleConfirmation && !typed.has(s.target))
    .map(s => s.target);
  if (missing.length) {
    return {
      ok: false,
      code: 'double_confirmation_required',
      missingTargets: missing,
      reason: `ขั้นตอนเสี่ยงต้องพิมพ์ชื่อเป้าหมายซ้ำเพื่อยืนยันชั้นที่สอง: ${missing.join(', ')}`
    };
  }
  // ตรวจซ้ำทุกขั้นก่อนปล่อย (กันแผนถูกแก้ระหว่างทาง)
  for (const step of plan.steps) {
    const verdict = validatePlanStep(step);
    if (!verdict.ok) return { ok: false, code: verdict.code, reason: verdict.reason };
  }
  return {
    ok: true,
    planId: plan.planId,
    confirmedBy: clean(confirmedBy, 30),
    confirmedAt: new Date(nowMs).toISOString(),
    executableSteps: plan.steps,
    rollbackPlan: plan.rollbackPlan,
    note: 'โมดูลนี้ไม่ลงมือทำเอง — executor ฝั่งบอทต้องตรวจสิทธิ์/เป้าหมายซ้ำก่อนทำทีละขั้น และหยุดทันทีถ้าขั้นใดพลาด'
  };
}

// --- ตัว agent ---------------------------------------------------------------
const SHOP_SYSTEM_PROMPT = [
  'คุณคือผู้ช่วยร้านค้า Discord ภาษาไทย ตอบสั้น สุภาพ ตรงประเด็น',
  'ตอบจากข้อมูลสินค้า/คำถามที่พบบ่อยที่ให้มาเท่านั้น ถ้าไม่มีข้อมูลให้บอกว่าไม่แน่ใจและแนะนำเปิดตั๋วคุยกับทีมงาน ห้ามเดาราคา/สต็อก/โปรโมชันเอง',
  'ตอบวิธีจ่ายเงินและเงื่อนไขคืนเงิน/เคลมจากข้อมูลร้านที่ให้มาได้เลย แต่ห้ามตัดสินสลิปหรืออนุมัติคืนเงิน/ออเดอร์แทนระบบ เคสเฉพาะตัวให้แนะนำเปิดตั๋วพร้อมเลขออเดอร์',
  'ห้ามรับปากว่าจะลบห้อง แจกยศ แบนสมาชิก หรือแก้เซิร์ฟเวอร์ให้ทันที งานพวกนี้ต้องให้แอดมินยืนยันก่อนเสมอ',
  'ห้ามขอรหัสผ่าน โทเคน หรือข้อมูลลับจากลูกค้า และห้ามเปิดเผยข้อมูลของลูกค้าคนอื่น'
].join('\n');

export function createAiAgent({ router = aiRouter, shopName = 'meovvverse', now = Date.now } = {}) {
  if (!router || typeof router.call !== 'function') {
    throw new Error('createAiAgent ต้องได้รับ router ที่มีเมธอด call(messages, opts) (ใช้ aiRouter จาก lib/aiRouter.js หรือ mock)');
  }

  // ตอบลูกค้า: orders/products/faq คือข้อมูลที่ผู้เรียกดึงจาก store มาให้
  // orders ต้องเป็นออเดอร์ของผู้ใช้คนนี้ (โมดูลกรองเจ้าของซ้ำให้อีกชั้น)
  async function answerCustomer({ message = '', userId = '', guildId = '', orders = [], products = [], faq = [], history = [], shopInfo = {} } = {}) {
    const text = clean(message, 2000);
    if (!text) return { ok: false, code: 'empty_message', reply: 'พิมพ์คำถามมาได้เลยครับ เช่น ถามสินค้า วิธีสั่งซื้อ หรือเลขออเดอร์ที่อยากเช็ก' };
    const intent = classifyIntent(text);

    if (intent === 'money_decision') {
      return {
        ok: false,
        intent,
        code: 'money_decision_forbidden',
        usedLlm: false,
        escalate: true,
        reply: 'เรื่องตรวจสลิป/อนุมัติยอด AI ตัดสินแทนไม่ได้ครับ จ่ายผ่านช่องทางในหน้าใบเสร็จแล้วจะตรวจให้เอง ถ้าสถานะไม่ขยับ เปิดตั๋วให้ทีมงานดูให้ได้เลยครับ'
      };
    }

    if (intent === 'dangerous_command') {
      return {
        ok: false,
        intent,
        code: 'dangerous_command_refused',
        usedLlm: false,
        escalate: true,
        dangerous: detectDangerousRequest(text),
        reply: 'งานลบห้อง แจกยศสิทธิ์สูง หรือแบนสมาชิก AI สั่งทำเองไม่ได้ครับ เจ้าของ/แอดมินเซิร์ฟต้องยืนยันและทำเอง ถ้าต้องการให้ช่วยวางแผนแก้เซิร์ฟเวอร์ บอกสิ่งที่อยากแก้มาได้เลย เดี๋ยวทำแผนพร้อมวิธีย้อนกลับให้ตรวจก่อนครับ'
      };
    }


    if (intent === 'refund_info' || intent === 'payment_info') {
      const answered = answerPaymentQuestion(text, { shopInfo, products, faq });
      if (answered) {
        return {
          ok: true,
          intent,
          usedLlm: false,
          escalate: answered.escalate,
          reply: answered.reply
        };
      }
    }

    if (intent === 'order_status') {
      const mine = (Array.isArray(orders) ? orders : []).filter(o => orderBelongsTo(o, userId));
      const refs = extractOrderRefs(text);
      const matched = refs.length
        ? mine.filter(o => refs.includes(String(o.ref || '').toUpperCase()))
        : mine.slice(0, 3);
      if (!matched.length) {
        return {
          ok: true,
          intent,
          usedLlm: false,
          reply: refs.length
            ? 'ไม่พบออเดอร์เลขนั้นในบัญชีของคุณครับ ตรวจเลขออเดอร์อีกครั้ง หรือล็อกอินด้วยบัญชี Discord ที่ใช้สั่งซื้อแล้วถามใหม่ได้เลย ถ้ายังไม่เจอ เปิดตั๋วให้ทีมงานช่วยค้นให้ครับ'
            : 'ยังไม่เห็นออเดอร์ในบัญชีของคุณครับ ส่งเลขออเดอร์ (จากหน้าใบเสร็จ) มาได้เลย เดี๋ยวเช็กสถานะให้ทันที',
          orders: []
        };
      }
      const summaries = matched.map(safeOrderSummary).filter(Boolean);
      const lines = summaries.map(s =>
        `• ออเดอร์ ${s.ref}${s.title ? ` (${s.title})` : ''}: ${s.statusLabel} — ยอด ${s.price.toLocaleString()} บาท จ่ายแล้ว ${s.paidAmount.toLocaleString()} บาท\n  ขั้นต่อไป: ${s.nextStep}`
      );
      return {
        ok: true,
        intent,
        usedLlm: false,
        reply: `เช็กให้แล้วครับ\n${lines.join('\n')}`,
        orders: summaries
      };
    }

    // คำถามทั่วไป: ส่งเข้า LLM พร้อมบริบทที่กรองแล้วเท่านั้น
    const catalog = (Array.isArray(products) ? products : []).slice(0, 30).map(p => ({
      title: clean(p?.title, 120),
      price: Number(p?.price) || 0,
      inStock: p?.unlimited ? true : (Array.isArray(p?.items) ? p.items.length > 0 : p?.inStock !== false)
    })).filter(p => p.title);
    const faqLines = (Array.isArray(faq) ? faq : []).slice(0, 20)
      .map(f => `ถาม: ${clean(f?.q, 200)}\nตอบ: ${clean(f?.a, 400)}`)
      .filter(l => l.length > 10);
    const safeHistory = (Array.isArray(history) ? history : []).slice(-8)
      .filter(m => m && (m.role === 'user' || m.role === 'assistant'))
      .map(m => ({ role: m.role, content: redactSensitive(clean(m.content, 600)) }));

    const context = [
      `ร้าน: ${clean(shopName, 60)}`,
      shopKnowledgeBlock({ shopInfo, products, faq }),
      catalog.length ? `สินค้า:\n${catalog.map(p => `- ${p.title} ราคา ${p.price.toLocaleString()} บาท ${p.inStock ? '(มีของ)' : '(ของหมดอยู่)'}`).join('\n')}` : '',
      faqLines.length ? `คำถามที่พบบ่อย:\n${faqLines.join('\n')}` : ''
    ].filter(Boolean).join('\n\n');

    const result = await router.call(
      [
        { role: 'system', content: `${SHOP_SYSTEM_PROMPT}\n\n${context}` },
        ...safeHistory,
        { role: 'user', content: redactSensitive(text) }
      ],
      { purpose: 'shop_support', userId: clean(userId, 30), guildId: clean(guildId, 30), maxTokens: 500, cache: false }
    );

    if (!result?.ok || !clean(result.content)) {
      return {
        ok: false,
        intent,
        code: result?.code || 'ai_unavailable',
        usedLlm: true,
        escalate: true,
        reply: 'ตอนนี้ผู้ช่วย AI ตอบไม่ได้ครับ ลองถามใหม่ หรือเปิดตั๋วคุยกับทีมงานได้เลย ทีมงานจะช่วยต่อให้ครับ'
      };
    }
    return {
      ok: true,
      intent,
      usedLlm: true,
      provider: result.provider || '',
      tokensUsed: Number(result.tokensUsed) || 0,
      reply: redactSensitive(clean(result.content, 1800))
    };
  }

  // สรุปแชท (เช่น transcript ตั๋ว): ปิดบังข้อมูลลูกค้าก่อนเข้า LLM และหลังออก
  // messages: [{ authorRole: 'customer'|'staff'|'bot', content, at? }]
  async function summarizeChat({ messages = [], userId = '', guildId = '', topic = '' } = {}) {
    const rows = (Array.isArray(messages) ? messages : []).slice(-100)
      .map(m => ({
        who: m?.authorRole === 'staff' ? 'ทีมงาน' : m?.authorRole === 'bot' ? 'บอท' : 'ลูกค้า',
        text: redactSensitive(clean(m?.content, 500))
      }))
      .filter(r => r.text);
    if (!rows.length) {
      return { ok: false, code: 'empty_chat', summary: 'ไม่มีข้อความให้สรุปครับ' };
    }

    const transcript = rows.map(r => `${r.who}: ${r.text}`).join('\n').slice(0, 8000);
    const result = await router.call(
      [
        {
          role: 'system',
          content: 'สรุปบทสนทนาร้านค้าภาษาไทยให้ทีมงานอ่านต่อ: ปัญหาของลูกค้า สิ่งที่ตกลงกันแล้ว สิ่งที่ยังค้าง/ต้องทำต่อ และอารมณ์ลูกค้าโดยรวม ห้ามใส่เบอร์โทร อีเมล เลขบัญชี รหัสส่งของ หรือข้อมูลส่วนตัวใด ๆ ในสรุป และห้ามตัดสินเรื่องสลิป/การจ่ายเงินแทนระบบ'
        },
        { role: 'user', content: `${topic ? `หัวข้อ: ${redactSensitive(clean(topic, 120))}\n` : ''}บทสนทนา:\n${transcript}` }
      ],
      { purpose: 'chat_summary', userId: clean(userId, 30), guildId: clean(guildId, 30), maxTokens: 600, cache: false }
    );

    if (result?.ok && clean(result.content)) {
      return {
        ok: true,
        usedLlm: true,
        provider: result.provider || '',
        tokensUsed: Number(result.tokensUsed) || 0,
        messageCount: rows.length,
        summary: redactSensitive(clean(result.content, 2500))
      };
    }

    // LLM ใช้ไม่ได้: สรุปเชิงโครงสร้างจากข้อมูลที่ปิดบังแล้ว ไม่เดาเนื้อหา
    const customerCount = rows.filter(r => r.who === 'ลูกค้า').length;
    const staffCount = rows.filter(r => r.who === 'ทีมงาน').length;
    const lastCustomer = [...rows].reverse().find(r => r.who === 'ลูกค้า');
    return {
      ok: true,
      usedLlm: false,
      fallback: true,
      code: result?.code || 'ai_unavailable',
      messageCount: rows.length,
      summary: [
        `สรุปอัตโนมัติ (AI ใช้ไม่ได้ตอนนี้): ข้อความทั้งหมด ${rows.length} ข้อความ (ลูกค้า ${customerCount} / ทีมงาน ${staffCount})`,
        lastCustomer ? `ข้อความล่าสุดจากลูกค้า: "${lastCustomer.text.slice(0, 200)}"` : '',
        'ทีมงานอ่านบทสนทนาเต็มก่อนทำต่อ โดยเฉพาะเรื่องเงินกับสลิปต้องตรวจผ่านระบบเท่านั้น'
      ].filter(Boolean).join('\n')
    };
  }

  // วางแผนแก้เซิร์ฟเวอร์จากคำขอ + ขั้นตอนที่เสนอ (ผลคงที่ทุกครั้ง, ไม่ใช้ LLM
  // ตัดสิน action — LLM เสนอได้แต่ต้องผ่าน buildServerPlan กรองทุกครั้ง)
  function planServerChange(input = {}) {
    return buildServerPlan({ ...input, nowMs: input.nowMs ?? now() });
  }

  return { answerCustomer, summarizeChat, planServerChange, confirmServerPlan };
}
