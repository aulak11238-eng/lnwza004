// aiSupport.js — AI Support แบบ bottu: ตอบจากคลังความรู้ของเซิร์ฟเวอร์เท่านั้น

import { createHash } from 'node:crypto';
import { redactSensitive } from './aiAgent.js';
import { isMoneyDecisionRequest } from './aiRouter.js';
import { BLOCKED_AFFILIATE_CATEGORIES } from './affiliate.js';
import { listPlans } from './plans.js';

const clean = (v, max = 1000) => String(v ?? '').trim().slice(0, max);

export const SUPPORT_SOURCE_TYPES = Object.freeze(['pdf', 'web', 'discord', 'manual']);
export const CONFIDENCE_THRESHOLD = 0.55;
export const MAX_KNOWLEDGE_TEXT_CHARS = 200000;
export const MAX_CHUNKS_PER_SOURCE = 200;
const CHUNK_TARGET_CHARS = 800;
const CHUNK_MAX_CHARS = 1000;

// แยกให้ชัดสองกลุ่ม เดิมเหมารวมเรื่องเงินทั้งหมดแล้วส่งต่อทีมงาน
// ลูกค้าถามช่องทางจ่ายเงินเฉย ๆ เลยได้คำตอบ 0% ทั้งที่เป็นข้อมูลพื้นฐานร้าน
// กลุ่มแรกคือคำถามพื้นฐาน ตอบจากข้อมูลร้านจริงทันที ไม่ต้องรอคน
// กลุ่มที่สองคือเคสของตัวเองหรือขอให้ตัดสินเงิน อันนั้นทีมงานตรวจจากออเดอร์จริง
const MONEY_TOPIC_RE = /(สลิป|คืนเงิน|ขอเงินคืน|โอนเงิน|โอนแล้ว|โอนไม่|ชำระเงิน|จ่ายเงิน|จ่ายแล้ว|เติมเงิน|ยอดเงิน|ยอดคงเหลือ|เงินไม่เข้า|เงินหาย|หักเงิน|เลขบัญชี|พร้อมเพย์|promptpay|truemoney|ทรูมันนี่|วอลเล็ต|wallet|refund|chargeback|payment|slip|bank\s*transfer)/i;

// เคสเฉพาะตัว: จ่ายไปแล้วมีปัญหา ขอคืนของตัวเอง ให้ตรวจสลิป/ยอดให้
const MONEY_CASE_RE = /(สลิป|โอนแล้ว|จ่ายแล้ว|เติมแล้ว|เงินไม่เข้า|เงินหาย|หักเงิน|หักซ้ำ|ยอดไม่เข้า|ยอดหาย|ของไม่มา|ไม่ได้รับของ|ขอคืนเงิน|ขอเงินคืน|คืนเงินให้|chargeback|ดึงเงินคืน|ออเดอร์.{0,20}(คืน|เงิน|จ่าย|โอน)|ของผม|ของฉัน|ของหนู)/i;

export function isMoneyTopicQuestion(question) {
  const text = clean(question, 2000);
  if (!text) return false;
  if (MONEY_TOPIC_RE.test(text)) return true;
  return isMoneyDecisionRequest([{ role: 'user', content: text }]);
}

export function isMoneyCaseQuestion(question) {
  const text = clean(question, 2000);
  if (!text) return false;
  if (isMoneyDecisionRequest([{ role: 'user', content: text }])) return true;
  // "คืนเงินได้ไหม" แบบถามเงื่อนไขทั่วไปไม่ใช่เคสของตัวเอง
  if (/(คืนเงิน|refund)/i.test(text) && /(ได้ไหม|ได้มั้ย|เงื่อนไข|กี่วัน|ยังไง|อย่างไร|กรณีไหน|แบบไหน)/.test(text)
    && !/(ของผม|ของฉัน|ของหนู|ออเดอร์|จ่ายแล้ว|โอนแล้ว)/.test(text)) return false;
  return MONEY_CASE_RE.test(text);
}

// --- คำถามพื้นฐานของร้าน ตอบทันทีจากข้อมูลจริง ---------------------------
// shopInfo.payoutConfigured: true = ตั้งเบอร์รับเงินแล้ว, false = ยังไม่ตั้ง,
// ไม่ส่งมา = ไม่รู้สถานะ บอกช่องทางที่มีและให้ดูหน้าใบเสร็จตอนจ่ายจริง
// shopInfo.plans ทับราคาแพ็กได้ ไม่ส่งมาใช้แคตตาล็อกแพ็กจริงจาก lib/plans.js
const BASIC_PAYMENT_RE = /(จ่ายเงิน|ชำระเงิน|วิธีจ่าย|วิธีชำระ|ช่องทาง(จ่าย|ชำระ|โอน)|จ่าย(ยังไง|อย่างไร|ทางไหน|ช่องทางไหน|อะไรได้บ้าง)|โอน(ยังไง|ทางไหน)|รับโอน|สแกนจ่าย|พร้อมเพย์|promptpay|truemoney|ทรูมันนี่|อั่งเปา|กระเป๋าเงิน|กระเป๋าร้าน|เติมเงิน(ยังไง|ทางไหน|เข้ากระเป๋า)|payment)/i;
const BASIC_REFUND_RE = /(คืนเงิน|ขอเงินคืน|refund|เคลม|ประกันสินค้า)/i;
const BASIC_ORDER_RE = /(สั่งซื้อ|วิธีซื้อ|ซื้อ(ยังไง|อย่างไร|ทางไหน)|สั่ง(ยังไง|อย่างไร)|ใส่ตะกร้า|กดซื้อ|ซื้อแพ็ก|สมัครแพ็ก)/i;
const BASIC_PLAN_RE = /(ราคาแพ็ก|แพ็ก.{0,16}(ราคา|กี่บาท|เท่าไหร่)|pro.{0,16}(ราคา|กี่บาท|เท่าไหร่)|studio.{0,16}(ราคา|กี่บาท|เท่าไหร่)|ราคา.{0,16}(pro|studio|แพ็ก))/i;

export function answerBasicShopQuestion(question, shopInfo = {}, { includePlan = true } = {}) {
  const q = clean(question, 1000);
  if (!q) return null;
  const info = shopInfo && typeof shopInfo === 'object' ? shopInfo : {};
  const wantPayment = BASIC_PAYMENT_RE.test(q);
  const wantRefund = BASIC_REFUND_RE.test(q);
  const wantOrder = BASIC_ORDER_RE.test(q);
  const wantPlan = includePlan && BASIC_PLAN_RE.test(q);
  if (!wantPayment && !wantRefund && !wantOrder && !wantPlan) return null;

  const lines = [];
  if (wantPayment || wantOrder) {
    if (info.payoutConfigured === false) {
      lines.push('ตอนนี้ร้านยังไม่ได้ตั้งเบอร์รับเงิน เลยจ่ายผ่าน PromptPay QR กับซองอั่งเปา TrueMoney ยังไม่ได้ครับ ใช้ยอดกระเป๋าเงินในเว็บจ่ายได้ตามปกติ');
    } else if (info.payoutConfigured === true) {
      lines.push('จ่ายได้ 3 ทางครับ ซองอั่งเปา TrueMoney, PromptPay QR และยอดกระเป๋าเงินในเว็บ');
    } else {
      lines.push('ร้านรับซองอั่งเปา TrueMoney, PromptPay QR และยอดกระเป๋าเงินในเว็บครับ ช่องทางที่ใช้ได้จริงจะโชว์ในหน้าใบเสร็จตอนสั่งซื้อ');
    }
  }
  if (wantOrder) {
    lines.push('วิธีสั่งซื้อ เลือกสินค้าในหน้าร้าน กดใส่ตะกร้าแล้วกดสั่งซื้อ จ่ายตามช่องทางที่หน้าใบเสร็จแสดง จ่ายครบระบบตรวจยอดแล้วส่งของหรือเปิดสิทธิ์ให้เอง ไม่ต้องส่งสลิปซ้ำครับ');
  } else if (wantPayment) {
    lines.push('เลือกสินค้าในหน้าร้าน กดสั่งซื้อ แล้วจ่ายตามช่องทางในหน้าใบเสร็จได้เลย จ่ายครบระบบส่งของต่อให้เองครับ');
  }
  if (wantPlan) {
    const plans = (Array.isArray(info.plans) && info.plans.length ? info.plans : listPlans())
      .filter(p => p && clean(p.nameTh || p.name, 60));
    if (plans.length) {
      const parts = plans.map(p => {
        const price = Number(p.priceThb ?? p.price) || 0;
        const days = Number(p.durationDays) || 0;
        return `${clean(p.nameTh || p.name, 60)} ${price > 0 ? `${price.toLocaleString('th-TH')} บาท${days ? `/${days} วัน` : ''}` : 'ฟรี'}`;
      });
      lines.push(`ราคาแพ็กตอนนี้ ${parts.join(' · ')} ซื้อเป็นครั้ง ๆ ไม่หักเงินอัตโนมัติครับ`);
    }
  }
  if (wantRefund) {
    lines.push('เงื่อนไขคืนเงิน ถ้าจ่ายแล้วร้านส่งของไม่ได้ หรือของหมดหลังรับยอด ทีมงานคืนยอดเข้ากระเป๋าร้านให้ หรือคืนทางช่องทางเดิมครับ แจ้งภายใน 7 วันโดยเปิดตั๋วพร้อมเลขออเดอร์ได้เลย');
    lines.push('เปลี่ยนใจหลังส่งมอบรหัสแล้ว ป้อน Discord ID ผู้รับผิด หรือเปลี่ยนรหัสผ่าน/ละเมิดกฎของผู้ให้บริการปลายทาง จะไม่อยู่ในเงื่อนไขคืนเงินครับ ส่วนสินค้าที่มีประกัน แจ้งเคลมได้ตลอดอายุประกันที่หน้าใบเสร็จ แนบเลขออเดอร์กับรูปหรือข้อความที่เห็นปัญหา');
  }
  if (!lines.length) return null;
  return {
    ok: true, answered: true, handoff: false, reason: '',
    confidence: 1, answer: lines.join('\n'), citations: [],
    usedLlm: false, provider: '', source: 'shop_info', productIds: [],
    citations: [{ title: 'ข้อมูลร้าน meovvverse', url: 'https://meovvverse.ai.studio/store', sourceType: 'manual' }],
    messageTh: ''
  };
}

// --- Tokenize ไทย/อังกฤษ -------------------------------------------------
// ไทยไม่มีเว้นวรรค ใช้ Intl.Segmenter ตัดคำ ถ้า runtime ไม่มี ใช้ trigram แทน
const STOPWORDS = new Set([
  // ไทย: คำถาม/คำเชื่อม/คำลงท้าย ที่ไม่ช่วยแยกเนื้อหา
  'ที่', 'และ', 'หรือ', 'ไหม', 'มั้ย', 'ครับ', 'ค่ะ', 'คะ', 'อะไร', 'ยังไง',
  'อย่างไร', 'ได้', 'มี', 'เป็น', 'ให้', 'ของ', 'ใน', 'ไป', 'มา', 'นี้',
  'นั้น', 'แล้ว', 'ก็', 'จะ', 'การ', 'ความ', 'กับ', 'จาก', 'ถึง', 'เลย',
  'หน่อย', 'บ้าง', 'เมื่อ', 'ตอน', 'แบบ', 'อย่าง', 'กัน', 'อยู่', 'เอา',
  'อยาก', 'รู้', 'ถาม', 'ขอ', 'ช่วย', 'บอก', 'คือ', 'ว่า', 'ถ้า', 'แต่',
  'กี่', 'ไหน', 'เท่าไหร่', 'เท่า', 'ไหร่', 'เมื่อไหร่', 'ใคร', 'ทำไม', 'เพียง', 'เท่านั้น',
  // อังกฤษ
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'do', 'does', 'did', 'how',
  'what', 'when', 'where', 'why', 'who', 'can', 'could', 'i', 'you', 'we',
  'it', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'with', 'me', 'my',
  'please', 'this', 'that', 'there', 'have', 'has'
]);

let segmenter = null;
try {
  segmenter = new Intl.Segmenter('th', { granularity: 'word' });
} catch {
  segmenter = null;
}

export function tokenize(text) {
  const raw = String(text ?? '').toLowerCase();
  const tokens = [];
  const push = (token) => {
    const t = token.trim();
    if (t.length < 2 || STOPWORDS.has(t)) return;
    if (/^\d+$/.test(t) && t.length < 2) return;
    tokens.push(t);
  };
  if (segmenter) {
    for (const part of segmenter.segment(raw)) {
      if (!part.isWordLike) continue;
      push(part.segment);
    }
  } else {
    for (const word of raw.match(/[a-z0-9]+/g) || []) push(word);
    const thai = raw.replace(/[^฀-๿]/g, '');
    for (let i = 0; i + 3 <= thai.length; i += 1) push(thai.slice(i, i + 3));
  }
  return tokens;
}

// --- แบ่ง chunk ------------------------------------------------------------
// รวมย่อหน้าให้ใกล้เป้า 800 ตัวอักษร ย่อหน้ายาวเกินเพดานตัดตามประโยค/ช่องว่าง
export function chunkText(text, { targetChars = CHUNK_TARGET_CHARS, maxChars = CHUNK_MAX_CHARS } = {}) {
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  const pieces = [];
  for (const paragraph of normalized.split(/\n{2,}/)) {
    const para = paragraph.replace(/[ \t]+/g, ' ').trim();
    if (!para) continue;
    if (para.length <= maxChars) {
      pieces.push(para);
      continue;
    }
    let rest = para;
    while (rest.length > maxChars) {
      let cut = rest.lastIndexOf(' ', maxChars);
      if (cut < maxChars * 0.5) cut = maxChars;
      pieces.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) pieces.push(rest);
  }
  const chunks = [];
  let current = '';
  for (const piece of pieces) {
    if (!current) {
      current = piece;
    } else if (current.length + 1 + piece.length <= targetChars) {
      current += `\n${piece}`;
    } else {
      chunks.push(current);
      current = piece;
    }
  }
  if (current) chunks.push(current);
  return chunks.filter(Boolean);
}

// คำถามพื้นฐานที่ลูกค้าถามบ่อย ใส่ให้ตั้งแต่เปิดระบบ เจ้าของเติมของตัวเองเพิ่มได้
// ช่องทางจ่ายเงิน เงื่อนไขคืนเงิน วิธีสั่งซื้อ เป็นข้อมูลพื้นฐาน ตอบเองได้เลย
// เคสเงินของตัวเองเท่านั้นที่ส่งต่อทีมงานตรวจจากออเดอร์จริง
export const SUPPORT_SEED = Object.freeze([
  ['ราคาแพ็ก Pro และ Studio', 'https://meovvverse.ai.studio/', 'คำถาม: แพ็ก Pro ราคาเท่าไหร่ แพ็ก Studio ราคาเท่าไหร่ ราคาแพ็กเกจต่อเดือนกี่บาท คำตอบ: แพ็กฟรีใช้ได้เลย ไม่ต้องใช้บัตร แพ็ก Pro ราคา 149 บาทต่อ 30 วัน แพ็ก Studio ราคา 399 บาทต่อ 30 วัน ซื้อเป็นครั้ง ๆ ไม่หักเงินอัตโนมัติ'],
  ['เริ่มใช้งาน', 'https://meovvverse.ai.studio/', 'คำถาม: เริ่มใช้งานยังไง ใช้เวลานานไหม คำตอบ: เริ่มใช้งานใช้เวลาประมาณ 3 นาที เลือกแบบสำเร็จรูปหรือพิมพ์ประโยคเดียวให้จัดโครงเซิร์ฟเวอร์ แล้วเชิญบอทเข้าเซิร์ฟเวอร์ของคุณ'],
  ['สิทธิ์บอท', 'https://meovvverse.ai.studio/bot', 'คำถาม: บอทขอสิทธิ์อะไรบ้าง ขอ Administrator ไหม คำตอบ: บอทไม่ขอสิทธิ์ Administrator ขอเฉพาะสิทธิ์ที่ต้องใช้ เช่น จัดการห้อง จัดการยศ ส่งข้อความ และใช้คำสั่ง'],
  ['เกมการ์ดลูมาดริฟต์', 'https://meovvverse.ai.studio/', 'คำถาม: เกมการ์ดลูมาดริฟต์เล่นยังไง เหรียญถอนได้ไหม คำตอบ: เกมการ์ดลูมาดริฟต์เล่นใน Discord เปิดซอง สะสมการ์ด แลกกับเพื่อน เหรียญในเกมถอนเป็นเงินจริงไม่ได้'],
  ['หน้าร้านสาธารณะ', 'https://meovvverse.ai.studio/', 'คำถาม: หน้าร้านสาธารณะคืออะไร แชร์ลิงก์ร้านยังไง คำตอบ: หน้าร้านสาธารณะแชร์ลิงก์ได้ที่ /shop/ชื่อร้าน ลูกค้าเห็นสินค้า รีวิวจริง และคูปองที่ร้านเปิดเผย'],
  ['ใช้ AI ฟรี', 'https://meovvverse.ai.studio/ai', 'คำถาม: ใช้ AI ฟรีได้ไหม ต้องล็อกอินไหม สร้างรูปได้ไหม คำตอบ: เปิดหน้า meovv AI ใช้ได้ทั้งแขกและสมาชิก แขกมีโควตาแชทและสร้างรูปทุกวัน เข้าสู่ระบบด้วย Discord ได้โควตามากกว่า'],
  ['วิธีซื้อแพ็ก', 'https://meovvverse.ai.studio/store', 'คำถาม: ซื้อแพ็ก Pro หรือ Studio ยังไง คำตอบ: เลือกแพ็กในหน้าร้านหรือตารางราคา ใส่ตะกร้า แล้วชำระตามขั้นตอนในเว็บ สิทธิ์เปิดหลังชำระสำเร็จ'],
  ['ช่องทางจ่ายเงิน', 'https://meovvverse.ai.studio/store', 'คำถาม: จ่ายเงินช่องทางไหนได้บ้าง ชำระเงินยังไง รับพร้อมเพย์ไหม รับซองอั่งเปา TrueMoney ไหม คำตอบ: ร้านรับซองอั่งเปา TrueMoney, PromptPay QR และยอดกระเป๋าเงินในเว็บ เลือกสินค้าในหน้าร้าน กดสั่งซื้อ แล้วจ่ายตามช่องทางที่หน้าใบเสร็จแสดง จ่ายครบระบบส่งของต่อให้เอง'],
  ['เงื่อนไขคืนเงิน', 'https://meovvverse.ai.studio/store', 'คำถาม: คืนเงินได้ไหม เงื่อนไขคืนเงินคืออะไร เคลมประกันยังไง คำตอบ: จ่ายแล้วร้านส่งของไม่ได้ หรือของหมดหลังรับยอด ทีมงานคืนยอดเข้ากระเป๋าร้านให้ หรือคืนทางช่องทางเดิม แจ้งภายใน 7 วันโดยเปิดตั๋วพร้อมเลขออเดอร์ สินค้าที่มีประกันแจ้งเคลมได้ตลอดอายุประกันที่หน้าใบเสร็จ'],
  ['วิธีสั่งซื้อ', 'https://meovvverse.ai.studio/store', 'คำถาม: สั่งซื้อยังไง ซื้อของในร้านยังไง คำตอบ: เลือกสินค้าในหน้าร้าน กดใส่ตะกร้าแล้วกดสั่งซื้อ จ่ายตามช่องทางที่หน้าใบเสร็จแสดง จ่ายครบระบบตรวจยอดแล้วส่งของหรือเปิดสิทธิ์ให้เอง ไม่ต้องส่งสลิปซ้ำ']
]);

export function seedSupportKnowledge(support, guildId = 'meovvverse') {
  let added = 0;
  for (const [title, url, text] of SUPPORT_SEED) {
    const result = support.ingestKnowledge({ guildId, sourceType: 'manual', title, url, text });
    if (result?.ok && !result.duplicate) added += 1;
  }
  return added;
}

// คลังเก็บแบบ "คำถาม: ... คำตอบ: ..." ไว้ให้ค้นเจอง่าย แต่ตอนตอบลูกค้า
// ต้องส่งเฉพาะเนื้อคำตอบ ไม่ใช่ทั้งก้อนที่มีคำถามติดมาด้วย
export function answerTextFromChunk(text) {
  const raw = String(text ?? '').trim();
  const marker = raw.indexOf('คำตอบ:');
  if (marker >= 0 && raw.slice(0, marker).includes('คำถาม:')) {
    return raw.slice(marker + 'คำตอบ:'.length).trim();
  }
  return raw;
}

const hashOf = (value) => createHash('sha256').update(String(value)).digest('hex');
const normalizeForHash = (text) => String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

export function createAiSupport(db, { router = null, now = Date.now, threshold = CONFIDENCE_THRESHOLD, shopInfoProvider = null } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createAiSupport ต้องได้รับ db (node:sqlite)');
  const confidenceThreshold = Math.min(1, Math.max(0, Number(threshold) || CONFIDENCE_THRESHOLD));
  db.exec(`
    CREATE TABLE IF NOT EXISTS knowledge_sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'manual',
      title TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      content_hash TEXT NOT NULL,
      char_count INTEGER NOT NULL DEFAULT 0,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(guild_id, content_hash)
    );
    CREATE INDEX IF NOT EXISTS idx_knowledge_sources_guild
      ON knowledge_sources(guild_id, created_at);
    CREATE TABLE IF NOT EXISTS knowledge_chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id INTEGER NOT NULL REFERENCES knowledge_sources(id) ON DELETE CASCADE,
      guild_id TEXT NOT NULL,
      chunk_index INTEGER NOT NULL DEFAULT 0,
      text TEXT NOT NULL,
      token_count INTEGER NOT NULL DEFAULT 0,
      content_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(source_id, chunk_index)
    );
    CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_guild
      ON knowledge_chunks(guild_id, source_id);
    CREATE TABLE IF NOT EXISTS support_unanswered (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      question TEXT NOT NULL,
      question_hash TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT 'low_confidence',
      confidence REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open',
      answer TEXT NOT NULL DEFAULT '',
      answered_by TEXT NOT NULL DEFAULT '',
      source_id INTEGER,
      asked_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      answered_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_support_unanswered_queue
      ON support_unanswered(guild_id, status, created_at);
    -- บันทึกผลการถามเพื่อคิดอัตราตอบได้/ส่งต่อ ไม่เก็บเนื้อหาคำถามซ้ำที่นี่
    CREATE TABLE IF NOT EXISTS support_ask_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      outcome TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      confidence REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_support_ask_log_guild
      ON support_ask_log(guild_id, created_at);
  `);
  const iso = (ms) => new Date(ms).toISOString();

  function logAsk(guildId, outcome, reason, confidence) {
    db.prepare(`INSERT INTO support_ask_log (guild_id, outcome, reason, confidence, created_at)
      VALUES (?, ?, ?, ?, ?)`)
      .run(guildId, outcome, reason, Math.round(confidence * 1000) / 1000, iso(now()));
  }

  /**
   * ป้อนความรู้เข้าเซิร์ฟเวอร์: { guildId, sourceType, title, url?, text }
   * text คือข้อความที่สกัดมาแล้ว (PDF/เว็บฝั่ง parent สกัดให้) โมดูลนี้ไม่ fetch เอง
   * เนื้อหาซ้ำเป๊ะในเซิร์ฟเดิม = ไม่สร้างซ้ำ คืน duplicate:true
   */
  function ingestKnowledge({ guildId = '', sourceType = 'manual', title = '', url = '', text = '' } = {}) {
    const guild = clean(guildId, 30);
    if (!guild) return { ok: false, code: 'guild_required', reasonTh: 'ต้องระบุเซิร์ฟเวอร์ (guildId)' };
    const type = SUPPORT_SOURCE_TYPES.includes(sourceType) ? sourceType : '';
    if (!type) {
      return { ok: false, code: 'source_type_invalid', reasonTh: `sourceType ต้องเป็น ${SUPPORT_SOURCE_TYPES.join('/')}` };
    }
    const body = String(text ?? '').trim();
    if (!body) return { ok: false, code: 'text_empty', reasonTh: 'เนื้อหาความรู้ว่างเปล่า ป้อนเข้าไม่ได้' };
    if (body.length > MAX_KNOWLEDGE_TEXT_CHARS) {
      return {
        ok: false, code: 'text_too_large',
        reasonTh: `เนื้อหายาว ${body.length} ตัวอักษร เกินเพดาน ${MAX_KNOWLEDGE_TEXT_CHARS} แบ่งเป็นหลายแหล่งก่อน`
      };
    }
    const cleanUrl = clean(url, 500);
    if (cleanUrl && !/^https?:\/\/\S+$/.test(cleanUrl)) {
      return { ok: false, code: 'url_invalid', reasonTh: 'url แหล่งอ้างอิงต้องเป็น http/https เท่านั้น' };
    }
    const contentHash = hashOf(normalizeForHash(body));
    const existing = db.prepare(
      'SELECT id, title, chunk_count FROM knowledge_sources WHERE guild_id = ? AND content_hash = ?'
    ).get(guild, contentHash);
    if (existing) {
      return {
        ok: true, duplicate: true, sourceId: existing.id,
        title: existing.title, chunkCount: existing.chunk_count,
        reasonTh: 'เนื้อหานี้มีอยู่ในคลังแล้ว ไม่สร้างซ้ำ'
      };
    }
    const seenChunkHashes = new Set();
    const chunks = chunkText(body).filter((chunk) => {
      const h = hashOf(normalizeForHash(chunk));
      if (seenChunkHashes.has(h)) return false;
      seenChunkHashes.add(h);
      return true;
    });
    if (!chunks.length) return { ok: false, code: 'text_empty', reasonTh: 'เนื้อหาความรู้ว่างเปล่า ป้อนเข้าไม่ได้' };
    if (chunks.length > MAX_CHUNKS_PER_SOURCE) {
      return {
        ok: false, code: 'too_many_chunks',
        reasonTh: `แบ่งได้ ${chunks.length} chunk เกินเพดาน ${MAX_CHUNKS_PER_SOURCE} ต่อแหล่ง แบ่งเอกสารก่อน`
      };
    }
    const at = iso(now());
    const sourceTitle = clean(title, 200) || 'แหล่งความรู้ไม่มีชื่อ';
    const inserted = db.prepare(`INSERT INTO knowledge_sources
      (guild_id, source_type, title, url, content_hash, char_count, chunk_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(guild, type, sourceTitle, cleanUrl, contentHash, body.length, chunks.length, at, at);
    const sourceId = Number(inserted.lastInsertRowid);
    const insertChunk = db.prepare(`INSERT INTO knowledge_chunks
      (source_id, guild_id, chunk_index, text, token_count, content_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    chunks.forEach((chunk, index) => {
      insertChunk.run(sourceId, guild, index, chunk, tokenize(chunk).length,
        hashOf(normalizeForHash(chunk)), at);
    });
    return { ok: true, duplicate: false, sourceId, title: sourceTitle, sourceType: type, chunkCount: chunks.length, charCount: body.length };
  }

  function listSources({ guildId = '', limit = 100 } = {}) {
    const guild = clean(guildId, 30);
    if (!guild) return { ok: false, code: 'guild_required', reasonTh: 'ต้องระบุเซิร์ฟเวอร์ (guildId)' };
    const rows = db.prepare(`SELECT id, source_type, title, url, char_count, chunk_count, created_at, updated_at
      FROM knowledge_sources WHERE guild_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`)
      .all(guild, Math.min(500, Math.max(1, Math.floor(Number(limit) || 100))));
    return {
      ok: true,
      sources: rows.map(r => ({
        sourceId: r.id, sourceType: r.source_type, title: r.title, url: r.url,
        charCount: r.char_count, chunkCount: r.chunk_count,
        createdAt: r.created_at, updatedAt: r.updated_at
      }))
    };
  }

  function removeSource({ guildId = '', sourceId = 0 } = {}) {
    const guild = clean(guildId, 30);
    const id = Math.floor(Number(sourceId) || 0);
    if (!guild || !id) return { ok: false, code: 'source_required', reasonTh: 'ต้องระบุ guildId และ sourceId' };
    db.prepare('DELETE FROM knowledge_chunks WHERE guild_id = ? AND source_id = ?').run(guild, id);
    const result = db.prepare('DELETE FROM knowledge_sources WHERE guild_id = ? AND id = ?').run(guild, id);
    return result.changes > 0
      ? { ok: true, removed: true, sourceId: id }
      : { ok: false, code: 'source_not_found', reasonTh: 'ไม่พบแหล่งความรู้นี้ในเซิร์ฟเวอร์' };
  }

  // ค้น chunk ด้วย token overlap ถ่วงน้ำหนัก IDF (คำหายากมีน้ำหนักกว่า)
  // confidence = สัดส่วนน้ำหนัก token ของคำถามที่ chunk ครอบคลุม (0-1)
  function searchChunks(guild, question) {
    const questionTokens = [...new Set(tokenize(question))];
    if (!questionTokens.length) return { questionTokens, hits: [] };
    const rows = db.prepare(`SELECT c.id AS chunk_id, c.text, c.source_id,
        s.title, s.url, s.source_type
      FROM knowledge_chunks c JOIN knowledge_sources s ON s.id = c.source_id
      WHERE c.guild_id = ?`).all(guild);
    if (!rows.length) return { questionTokens, hits: [] };
    const chunkTokenSets = rows.map(row => new Set(tokenize(row.text)));
    const docFreq = new Map(questionTokens.map(t => [t, 0]));
    for (const set of chunkTokenSets) {
      for (const token of questionTokens) {
        if (set.has(token)) docFreq.set(token, docFreq.get(token) + 1);
      }
    }
    const totalChunks = rows.length;
    // IDF แบบ smoothed: คำหายากหนักกว่า แต่คำที่ไม่เจอเลยต้องไม่หนักสุด
    // ไม่งั้นคำถามธรรมชาติที่มีคำเกินคลังจะถูกกด confidence เกินจริง
    const weight = new Map(questionTokens.map(t => [
      t, Math.log(2 + totalChunks / (1 + docFreq.get(t)))
    ]));
    const totalWeight = [...weight.values()].reduce((a, b) => a + b, 0) || 1;
    const hits = [];
    rows.forEach((row, i) => {
      const set = chunkTokenSets[i];
      let matchedWeight = 0;
      const matchedTokens = [];
      for (const token of questionTokens) {
        if (set.has(token)) {
          matchedWeight += weight.get(token);
          matchedTokens.push(token);
        }
      }
      if (!matchedTokens.length) return;
      hits.push({
        chunkId: row.chunk_id, sourceId: row.source_id, text: row.text,
        title: row.title, url: row.url, sourceType: row.source_type,
        matchedTokens, score: matchedWeight / totalWeight
      });
    });
    hits.sort((a, b) => b.score - a.score || b.matchedTokens.length - a.matchedTokens.length);
    return { questionTokens, hits };
  }

  function enqueueUnanswered(guild, question, reason, confidence) {
    const questionHash = hashOf(normalizeForHash(question));
    const open = db.prepare(`SELECT id, asked_count FROM support_unanswered
      WHERE guild_id = ? AND question_hash = ? AND status = 'open'`).get(guild, questionHash);
    if (open) {
      db.prepare('UPDATE support_unanswered SET asked_count = asked_count + 1 WHERE id = ?').run(open.id);
      return { unansweredId: open.id, askedCount: open.asked_count + 1, duplicate: true };
    }
    const inserted = db.prepare(`INSERT INTO support_unanswered
      (guild_id, question, question_hash, reason, confidence, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'open', ?)`)
      .run(guild, clean(question, 1000), questionHash, reason,
        Math.round(confidence * 1000) / 1000, iso(now()));
    return { unansweredId: Number(inserted.lastInsertRowid), askedCount: 1, duplicate: false };
  }

  function handoffResult(guild, question, reason, confidence, messageTh) {
    const queued = enqueueUnanswered(guild, question, reason, confidence);
    logAsk(guild, 'handoff', reason, confidence);
    return {
      ok: true, answered: false, handoff: true, reason,
      confidence: Math.round(confidence * 1000) / 1000,
      answer: '', citations: [],
      unansweredId: queued.unansweredId, askedCount: queued.askedCount,
      messageTh
    };
  }

  /**
   * ถามคำถาม: { guildId, question, userId?, shopInfo? }
   * คำถามพื้นฐานของร้าน (ช่องทางจ่ายเงิน คืนเงิน วิธีสั่งซื้อ ราคาแพ็ก)
   * ตอบจากข้อมูลร้านจริงทันที ไม่ส่งต่อทีมงานและไม่โชว์คะแนน 0%
   * เคสเงินของตัวเองส่งต่อทีมงานพร้อมบอกเงื่อนไขให้ก่อน ไม่ทิ้งว่าง
   * คำถามอื่นตอบจาก chunk เมื่อมั่นใจพอ ไม่งั้น handoff + เข้าคิว
   */
  async function ask({ guildId = '', question = '', userId = '', catalog = null, coupons = [], reviewSummaries = [], shopInfo = null } = {}) {
    const guild = clean(guildId, 30);
    if (!guild) return { ok: false, code: 'guild_required', reasonTh: 'ต้องระบุเซิร์ฟเวอร์ (guildId)' };
    const q = clean(question, 1000);
    if (!q) return { ok: false, code: 'question_empty', reasonTh: 'คำถามว่างเปล่า' };

    let liveShopInfo = shopInfo && typeof shopInfo === 'object' ? shopInfo : null;
    if (!liveShopInfo && typeof shopInfoProvider === 'function') {
      try { liveShopInfo = shopInfoProvider() || null; } catch { liveShopInfo = null; }
    }
    const basic = answerBasicShopQuestion(q, liveShopInfo || {}, { includePlan: !Array.isArray(catalog) });
    if (isMoneyCaseQuestion(q)) {
      const policy = basic ? `${basic.answer}\n` : '';
      return handoffResult(guild, q, 'money_topic', 0,
        `${policy}เคสนี้ต้องให้ทีมงานตรวจจากออเดอร์จริงครับ เปิดตั๋วพร้อมเลขออเดอร์ได้เลย ทีมงานดูให้ตามเงื่อนไขข้างต้น`);
    }
    if (basic) {
      logAsk(guild, 'answered', 'shop_info', 1);
      return { ...basic, answer: redactSensitive(basic.answer) };
    }

    // ผูกแค็ตตาล็อกจริงมาเมื่อไหร่ คำถามราคา/สต็อก/วิธีใช้/คูปอง/รีวิว
    // ตอบจากแค็ตตาล็อกชุดนั้นเท่านั้น ไม่หยิบข้อความเก่าในคลังมาตอบแทน
    if (Array.isArray(catalog) && isShopCatalogQuestion(q, catalog)) {
      const shop = answerShopQuestion({
        question: q, products: catalog, coupons, reviewSummaries, shopInfo: liveShopInfo || {}
      });
      if (!shop.answered) {
        // แคตตาล็อกตอบราคาแพ็กไม่ได้ ค่อยตกไปราคาแพ็กมาตรฐานของร้าน
        const planOnly = answerBasicShopQuestion(q, liveShopInfo || {});
        if (planOnly) {
          logAsk(guild, 'answered', 'shop_info', 1);
          return { ...planOnly, answer: redactSensitive(planOnly.answer) };
        }
        return handoffResult(guild, q, shop.reason || 'no_catalog_match', 0, shop.messageTh);
      }
      logAsk(guild, 'answered', 'catalog', 1);
      return {
        ok: true, answered: true, handoff: false, reason: '',
        confidence: 1, answer: redactSensitive(shop.answer), citations: [],
        usedLlm: false, provider: '', source: 'catalog', productIds: shop.productIds,
        messageTh: ''
      };
    }

    const { hits } = searchChunks(guild, q);
    const best = hits[0];
    const confidence = best ? best.score : 0;
    if (!best || confidence < confidenceThreshold) {
      return handoffResult(guild, q, best ? 'low_confidence' : 'no_knowledge', confidence,
        'เมี้ยว~ คำถามนี้ข้อมูลในคลังยังไม่พอให้น้องแมวตอบเองค่ะ ส่งต่อให้ทีมงานช่วยตอบให้นะคะ 🐾');
    }

    const chosen = hits
      .filter(hit => hit.score >= Math.max(0.35, confidence - 0.25))
      .slice(0, 3);
    const citations = chosen.map(hit => ({
      sourceId: hit.sourceId, chunkId: hit.chunkId, title: hit.title,
      url: hit.url, sourceType: hit.sourceType,
      score: Math.round(hit.score * 1000) / 1000
    }));
    const citationText = [...new Map(citations.map(c => [c.sourceId, c])).values()]
      .map(c => `[แหล่ง: ${c.title}${c.url ? ` ${c.url}` : ''}]`)
      .join(' ');
    let answer = `${chosen.map(hit => answerTextFromChunk(hit.text)).join('\n\n')}\n\n${citationText}`;
    let usedLlm = false;
    let provider = '';

    // คำตอบสำเร็จรูปในคลัง (ชุดคำถามพื้นฐาน/ทีมงานตอบไว้) ส่งตรงเลย
    // ไม่ต้องรอ AI เรียบเรียงให้ช้าและเสี่ยงเพี้ยนจากต้นฉบับ
    const readyMade = chosen.every(hit => answerTextFromChunk(hit.text) !== String(hit.text).trim());

    if (!readyMade && router && typeof router.call === 'function') {
      const result = await router.call(
        [
          {
            role: 'system',
            content: 'เรียบเรียงคำตอบซัพพอร์ตภาษาไทยสั้น ๆ จากข้อมูลที่ให้เท่านั้น ห้ามเติมข้อมูลนอกข้อมูล ห้ามตัดสินเรื่องเงิน/สลิป/คืนเงิน ปิดท้ายด้วยบรรทัดแหล่งอ้างอิงตามที่ให้เป๊ะ ๆ'
          },
          {
            role: 'user',
            content: `คำถาม: ${q}\n\nข้อมูลจากคลังความรู้:\n${chosen.map((hit, i) => `(${i + 1}) ${answerTextFromChunk(hit.text)}`).join('\n\n')}\n\nแหล่งอ้างอิงที่ต้องแนบ: ${citationText}`
          }
        ],
        // หน้าต่างรอฝั่ง Discord รอซัพพอร์ต 30 วิ งบรวมต้องจบก่อนนั้น
        // ตัวสำรองฟรีท้ายแถวยังได้ลองในงบนี้ ไม่รอจนประตูปิด
        { purpose: 'ai_support', userId: clean(userId, 30), guildId: guild, maxTokens: 500, cache: false, timeoutMs: 8000, totalTimeoutMs: 20000 }
      ).catch(() => null);
      const llmText = clean(result?.content, 3000);
      if (result?.ok && llmText) {
        answer = llmText.includes('[แหล่ง:') ? llmText : `${llmText}\n\n${citationText}`;
        usedLlm = true;
        provider = result.provider || '';
      }
    }

    logAsk(guild, 'answered', '', confidence);
    return {
      ok: true, answered: true, handoff: false, reason: '',
      confidence: Math.round(confidence * 1000) / 1000,
      answer: redactSensitive(answer), citations, usedLlm, provider,
      messageTh: ''
    };
  }

  function listUnanswered({ guildId = '', status = 'open', limit = 50 } = {}) {
    const guild = clean(guildId, 30);
    if (!guild) return { ok: false, code: 'guild_required', reasonTh: 'ต้องระบุเซิร์ฟเวอร์ (guildId)' };
    const wanted = ['open', 'answered', 'all'].includes(status) ? status : 'open';
    const cap = Math.min(200, Math.max(1, Math.floor(Number(limit) || 50)));
    const rows = wanted === 'all'
      ? db.prepare(`SELECT * FROM support_unanswered WHERE guild_id = ?
          ORDER BY asked_count DESC, created_at ASC LIMIT ?`).all(guild, cap)
      : db.prepare(`SELECT * FROM support_unanswered WHERE guild_id = ? AND status = ?
          ORDER BY asked_count DESC, created_at ASC LIMIT ?`).all(guild, wanted, cap);
    return {
      ok: true,
      items: rows.map(r => ({
        unansweredId: r.id, question: r.question, reason: r.reason,
        confidence: r.confidence, status: r.status, answer: r.answer,
        answeredBy: r.answered_by, sourceId: r.source_id,
        askedCount: r.asked_count, createdAt: r.created_at, answeredAt: r.answered_at
      }))
    };
  }

  /**
   * เจ้าของ/ทีมงานเติมคำตอบให้คิว: กลายเป็น knowledge (manual) และปิดคิว
   * { unansweredId (หรือ id), answer, answeredBy }
   */
  function answerUnanswered({ unansweredId = 0, id = 0, answer = '', answeredBy = '' } = {}) {
    const queueId = Math.floor(Number(unansweredId || id) || 0);
    const body = clean(answer, 4000);
    if (!queueId) return { ok: false, code: 'unanswered_required', reasonTh: 'ต้องระบุ unansweredId' };
    if (!body) return { ok: false, code: 'answer_empty', reasonTh: 'คำตอบว่างเปล่า' };
    const row = db.prepare('SELECT * FROM support_unanswered WHERE id = ?').get(queueId);
    if (!row) return { ok: false, code: 'unanswered_not_found', reasonTh: 'ไม่พบคำถามในคิวนี้' };
    if (row.status === 'answered') {
      return { ok: false, code: 'already_answered', reasonTh: 'คำถามนี้ถูกตอบและปิดคิวไปแล้ว', sourceId: row.source_id };
    }
    const ingested = ingestKnowledge({
      guildId: row.guild_id,
      sourceType: 'manual',
      title: `คำตอบทีมงาน: ${clean(row.question, 120)}`,
      text: `คำถาม: ${row.question}\nคำตอบ: ${body}`
    });
    if (!ingested.ok) return ingested;
    db.prepare(`UPDATE support_unanswered
      SET status = 'answered', answer = ?, answered_by = ?, source_id = ?, answered_at = ?
      WHERE id = ?`)
      .run(body, clean(answeredBy, 30), ingested.sourceId, iso(now()), queueId);
    return {
      ok: true, unansweredId: queueId, sourceId: ingested.sourceId,
      duplicateKnowledge: Boolean(ingested.duplicate),
      reasonTh: 'บันทึกคำตอบเป็นความรู้แล้ว ครั้งต่อไประบบตอบเองได้ (ยกเว้นเรื่องเงินที่ยังส่งต่อคนเสมอ)'
    };
  }

  function stats({ guildId = '', sinceMs = 0 } = {}) {
    const guild = clean(guildId, 30);
    if (!guild) return { ok: false, code: 'guild_required', reasonTh: 'ต้องระบุเซิร์ฟเวอร์ (guildId)' };
    const sinceIso = iso(Math.max(0, Number(sinceMs) || 0));
    const sources = db.prepare(
      'SELECT COUNT(*) AS n, COALESCE(SUM(chunk_count), 0) AS chunks FROM knowledge_sources WHERE guild_id = ?'
    ).get(guild);
    const queue = db.prepare(`SELECT status, COUNT(*) AS n, COALESCE(SUM(asked_count), 0) AS asked
      FROM support_unanswered WHERE guild_id = ? GROUP BY status`).all(guild);
    const asks = db.prepare(`SELECT outcome, reason, COUNT(*) AS n FROM support_ask_log
      WHERE guild_id = ? AND created_at >= ? GROUP BY outcome, reason`).all(guild, sinceIso);
    let answered = 0;
    let handoffs = 0;
    const handoffByReason = {};
    for (const row of asks) {
      if (row.outcome === 'answered') answered += row.n;
      if (row.outcome === 'handoff') {
        handoffs += row.n;
        handoffByReason[row.reason || 'unknown'] = row.n;
      }
    }
    const totalAsks = answered + handoffs;
    const openRow = queue.find(r => r.status === 'open');
    const answeredRow = queue.find(r => r.status === 'answered');
    return {
      ok: true, guildId: guild,
      sources: sources.n, chunks: sources.chunks,
      unansweredOpen: openRow?.n || 0,
      unansweredAskedTotal: openRow?.asked || 0,
      queueAnswered: answeredRow?.n || 0,
      totalAsks, answered, handoffs, handoffByReason,
      answerRate: totalAsks ? Math.round((answered / totalAsks) * 1000) / 1000 : null,
      handoffRate: totalAsks ? Math.round((handoffs / totalAsks) * 1000) / 1000 : null,
      threshold: confidenceThreshold
    };
  }

  return { ingestKnowledge, listSources, removeSource, ask, listUnanswered, answerUnanswered, stats };
}

// ---------- AI ประจำร้าน: ตอบจากแค็ตตาล็อกจริงเท่านั้น ----------
// ราคา สต็อก วิธีใช้ คูปอง รีวิว มาจากข้อมูลที่ผู้เรียกส่งเข้ามาตอนถามเท่านั้น
// ไม่ใช้ข้อความเก่าในคลังความรู้ ไม่เดาราคา/สต็อก/ขั้นตอนที่แค็ตตาล็อกไม่ได้บอก
// คำถามพื้นฐานเรื่องจ่ายเงิน/คืนเงินตอบจากข้อมูลร้าน เคสของตัวเองส่งต่อคน
const SHOP_INTENT_RE = {
  coupon: /(คูปอง|ส่วนลด|โค้ดลด|coupon|promo)/i,
  review: /(รีวิว|คะแนนสินค้า|กี่ดาว|review)/i,
  stock: /(สต็อก|เหลือกี่|เหลือไหม|หมดหรือยัง|หมดไหม|พร้อมส่ง|stock)/i,
  price: /(ราคา|กี่บาท|เท่าไหร่|price)/i,
  usage: /(วิธีใช้|ใช้ยังไง|ใช้งานยังไง|ติดตั้งยังไง|เริ่มใช้ยังไง|how to use)/i,
  list: /(มีอะไรขาย|สินค้าอะไรบ้าง|แคตตาล็อก|รายการสินค้า|ขายอะไรบ้าง|มีสินค้าอะไร)/i
};

function normalizeCatalogProduct(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = clean(raw.title, 120);
  const price = Math.round((Number(raw.price ?? raw.priceThb) || 0) * 100) / 100;
  const category = String(raw.category || 'digital').trim().toLowerCase();
  if (!title || !(price > 0) || BLOCKED_AFFILIATE_CATEGORIES.includes(category)) return null;
  const unlimited = Boolean(raw.unlimited);
  const stockRaw = raw.availableCount ?? raw.stockLeft ?? raw.stock;
  const availableCount = unlimited ? null : Math.max(0, Math.floor(Number(stockRaw) || 0));
  return {
    id: String(raw.id || '').trim().slice(0, 80),
    title,
    category,
    price,
    unlimited,
    availableCount,
    inStock: unlimited || availableCount > 0,
    description: clean(raw.description, 400),
    warrantyDays: Math.max(0, Math.floor(Number(raw.warrantyDays) || 0)),
    badge: clean(raw.badge, 40)
  };
}

export function normalizeShopCatalog(products) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(products) ? products : []) {
    const product = normalizeCatalogProduct(raw);
    if (!product) continue;
    const key = product.id || product.title;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(product);
  }
  return out;
}

function matchCatalogProducts(question, catalog) {
  const q = clean(question, 1000).toLowerCase();
  const qTokens = new Set(tokenize(q));
  return catalog
    .map(product => {
      const title = product.title.toLowerCase();
      const titleTokens = [...new Set(tokenize(title))];
      const overlap = titleTokens.filter(t => qTokens.has(t)).length;
      const substring = title.length >= 3 && q.includes(title) ? 2 : 0;
      const score = overlap + substring;
      return { product, score, ratio: titleTokens.length ? overlap / titleTokens.length : 0 };
    })
    .filter(m => m.score > 0 && (m.ratio >= 0.34 || m.score >= 2))
    .sort((a, b) => b.score - a.score || b.ratio - a.ratio)
    .map(m => m.product);
}

export function isShopCatalogQuestion(question, products = []) {
  const q = clean(question, 1000);
  if (!q) return false;
  if (Object.values(SHOP_INTENT_RE).some(re => re.test(q))) return true;
  const catalog = normalizeShopCatalog(products);
  return catalog.length > 0 && matchCatalogProducts(q, catalog).length > 0;
}

const shopThb = value => `฿${(Math.round(Number(value) * 100) / 100).toLocaleString('th-TH', { minimumFractionDigits: Number(value) % 1 ? 2 : 0 })}`;
const shopStockText = product => product.unlimited
  ? 'พร้อมส่ง/เปิดสิทธิ์หลังชำระยืนยัน (ไม่จำกัดจำนวน)'
  : product.inStock ? `เหลือ ${product.availableCount} ชิ้น` : 'หมดสต็อกชั่วคราว';

function shopHandoff(reason, messageTh) {
  return { ok: true, answered: false, handoff: true, reason, answer: '', productIds: [], source: 'catalog', messageTh };
}

/**
 * ตอบคำถามร้านจากแค็ตตาล็อกจริง (pure ไม่เรียก LLM)
 * input: { question, products, coupons (สรุปสาธารณะแล้ว), reviewSummaries }
 */
export function answerShopQuestion({ question = '', products = [], coupons = [], reviewSummaries = [], shopInfo = {} } = {}) {
  const q = clean(question, 1000);
  if (!q) return { ok: false, code: 'question_empty', answered: false, handoff: false, reason: '', answer: '', productIds: [], messageTh: 'คำถามว่างเปล่า' };
  const catalog = normalizeShopCatalog(products);
  const intent = Object.fromEntries(
    Object.entries(SHOP_INTENT_RE).map(([name, re]) => [name, re.test(q)])
  );
  const matched = matchCatalogProducts(q, catalog);
  // ราคาสินค้าเฉพาะชิ้นให้แคตตาล็อกจริงตอบ ราคาแพ็กมาตรฐานใช้เมื่อไม่มีแคตตาล็อก
  const basic = answerBasicShopQuestion(q, shopInfo, {
    includePlan: !matched.length && !catalog.length
  });
  if (isMoneyCaseQuestion(q)) {
    return shopHandoff('money_topic',
      `${basic ? `${basic.answer}\n` : ''}เคสนี้ต้องให้ทีมงานตรวจจากออเดอร์จริงครับ เปิดตั๋วพร้อมเลขออเดอร์ได้เลย`);
  }
  if (basic) return basic;

  if (intent.coupon && !matched.length) {
    const shown = (Array.isArray(coupons) ? coupons : []).filter(c => c && c.code && c.labelTh);
    if (!shown.length) {
      return {
        ok: true, answered: true, handoff: false, reason: '', productIds: [], source: 'catalog',
        answer: 'ตอนนี้แผงร้านยังไม่มีคูปองที่เปิดโชว์อยู่ครับ ถ้ามีโค้ดอยู่แล้ว กดปุ่มใส่คูปองในตะกร้า ระบบจะเช็กส่วนลดจริงให้ก่อนสร้างออเดอร์',
        messageTh: ''
      };
    }
    return {
      ok: true, answered: true, handoff: false, reason: '', productIds: [], source: 'catalog',
      answer: ['คูปองที่ใช้ได้ตอนนี้:', ...shown.slice(0, 5).map(c => `- \`${c.code}\` ${c.labelTh}${c.conditionsTh ? ` (${c.conditionsTh})` : ''}`)].join('\n'),
      messageTh: ''
    };
  }

  if (intent.review && !matched.length) {
    const summaries = (Array.isArray(reviewSummaries) ? reviewSummaries : [])
      .filter(s => s && s.totalReviews > 0);
    if (!summaries.length) {
      return {
        ok: true, answered: true, handoff: false, reason: '', productIds: [], source: 'catalog',
        answer: 'ตอนนี้ยังไม่มีรีวิวจากผู้ซื้อจริงในระบบครับ เลยยังไม่มีคะแนนให้โชว์',
        messageTh: ''
      };
    }
    return {
      ok: true, answered: true, handoff: false, reason: '',
      productIds: summaries.map(s => s.productId).filter(Boolean), source: 'catalog',
      answer: ['รีวิวจากผู้ซื้อจริง:', ...summaries.slice(0, 5).map(s => `- ${s.productTitle}: ${s.labelTh || `⭐ ${s.averageRating} จาก ${s.totalReviews} รีวิว`}`)].join('\n'),
      messageTh: ''
    };
  }

  if (!catalog.length) {
    return shopHandoff('no_catalog',
      'ตอนนี้แค็ตตาล็อกร้านยังว่างหรือโหลดไม่สำเร็จ เลยตอบราคา/สต็อกให้ไม่ได้ครับ ส่งต่อให้ทีมงานช่วยดูให้');
  }

  if (matched.length) {
    const chosen = matched.slice(0, 3);
    const lines = [];
    let usageMissing = false;
    for (const product of chosen) {
      const parts = [`**${product.title}**`];
      if (intent.price || intent.list || (!intent.stock && !intent.usage && !intent.review)) {
        parts.push(`ราคา ${shopThb(product.price)}`);
      }
      if (intent.stock || (!intent.price && !intent.usage && !intent.review)) {
        parts.push(shopStockText(product));
      }
      if (intent.review) {
        const summary = (Array.isArray(reviewSummaries) ? reviewSummaries : [])
          .find(s => s && (s.productId === product.id || s.productTitle === product.title));
        parts.push(summary?.totalReviews
          ? (summary.labelTh || `⭐ ${summary.averageRating} จาก ${summary.totalReviews} รีวิว`)
          : 'ยังไม่มีรีวิวจากผู้ซื้อจริง');
      }
      lines.push(`- ${parts.join(' · ')}`);
      if (intent.usage) {
        if (product.description) lines.push(`  วิธีใช้/รายละเอียดจากร้าน: ${product.description}`);
        else usageMissing = true;
        if (product.warrantyDays) lines.push(`  ประกัน ${product.warrantyDays} วัน`);
      } else if (product.description && !intent.price && !intent.stock) {
        lines.push(`  ${product.description}`);
      }
    }
    if (usageMissing && lines.every(line => !line.includes('วิธีใช้'))) {
      return shopHandoff('no_usage_info',
        'แค็ตตาล็อกไม่ได้เขียนวิธีใช้ของสินค้านี้ไว้ครับ เลยไม่เดาขั้นตอนให้ ส่งต่อให้ทีมงานช่วยอธิบายให้');
    }
    if (usageMissing) lines.push('-# บางรายการร้านยังไม่ได้เขียนวิธีใช้ไว้ ถามทีมงานเพิ่มได้เลย');
    return {
      ok: true, answered: true, handoff: false, reason: '',
      productIds: chosen.map(p => p.id).filter(Boolean), source: 'catalog',
      answer: lines.join('\n'), messageTh: ''
    };
  }

  if (intent.list || intent.price || intent.stock) {
    const shown = catalog.slice(0, 8);
    const lines = shown.map(p => `- **${p.title}** · ${shopThb(p.price)} · ${shopStockText(p)}`);
    if (catalog.length > shown.length) lines.push(`-# และอีก ${catalog.length - shown.length} รายการ เลือกหมวดในแผงร้านเพื่อดูต่อได้`);
    return {
      ok: true, answered: true, handoff: false, reason: '',
      productIds: shown.map(p => p.id).filter(Boolean), source: 'catalog',
      answer: ['สินค้าที่เปิดขายตอนนี้:', ...lines].join('\n'), messageTh: ''
    };
  }

  return shopHandoff('no_catalog_match',
    'คำถามนี้ไม่ตรงกับสินค้าในแค็ตตาล็อกตอนนี้ครับ เลยไม่เดาคำตอบให้ ส่งต่อให้ทีมงานช่วยตอบให้');
}
