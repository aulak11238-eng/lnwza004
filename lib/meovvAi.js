// meovv AI — แกนเดียวของเว็บ (/api/meovv-ai/*) และบอท Discord (คำสั่ง /ai)
//
// หลักการ:
// - identity เดียวกันทุกช่องทาง: ล็อกอิน Discord (เว็บมาจาก session เดิม,
//   บอทมาจาก interaction.user.id) = `discord:<id>` ส่วนแขกบนเว็บ =
//   `guest:<sha256(IP+UA+deviceId+ salt)>` เก็บเฉพาะ hash ไม่เก็บค่าดิบ
// - โควตารายวัน (เวลาไทย) แยกแขก/สมาชิก นับเฉพาะงานที่สำเร็จจริง
//   แชทเทียบ 2 โมเดลสำเร็จทั้งคู่ = นับ 2 ส่วนโควตาโทเคนรายเดือนต่อ guild
//   ยังคิดผ่าน lib/aiQuota.js ตัวเดียวกับเว็บเมื่อคุยผ่านบอท
// - ข้อมูลเว็บเก็บ SQLite (ตาราง meovv_ai_*) ไม่ใช้ local JSON: บทสนทนา/
//   ข้อความ/ความจำ/usage ความจำมีเฉพาะที่ผู้ใช้สั่งจำหรือบันทึกเอง ลบได้
// - แบรนด์คือ "meovv AI" เสมอ ห้ามแนะนำตัวเป็น AI ของเจ้าอื่น
//   system prompt สั้น ประวัติล่าสุดจำกัด เพื่อ overhead ต่ำ
// - โมเดล catalog ทุกตัว map ไป provider/model จริงใน lib/aiRouter.js
//   ผ่าน opts.providerOrder + opts.modelByProvider คำตอบระบุ provider/model
//   ที่ใช้จริงเสมอ (อาจเป็นตัวสำรองเมื่อเจ้าหลักล่ม/โควตาหมด)
// - สร้างรูปจริงเท่านั้น: Cloudflare Workers AI (ถ้าตั้ง env) ->
//   OpenAI-compatible จาก env เดิม -> Pollinations (ไม่ต้องใช้ key)
//   ตรวจว่าเป็นภาพ raster จริง ไม่ใช้ SVG ดิบแทนรูป ไม่มีเจ้าไหนพร้อม
//   = ตอบชัดว่ายังไม่เปิด ไม่แกล้งสำเร็จ
// - เงื่อนไขขายต่อผ่านตัวกลาง BANSOS/SORAHOST/TOKENROUTER ยังไม่ยืนยัน:
//   catalog มี commercialGate ปิดการขายต่อโมเดลตัวกลางจนกว่าแอดมินยืนยัน
//   ด้วย env flag (ชื่ออย่างเดียวใน .env.example) ไม่ย้าย/ไม่เปิด secret ใด ๆ

import crypto from 'node:crypto';
import { resolveProviders } from './aiRouter.js';
import { APP_VERSION } from './version.js';
import { researchPromptBlock, searchWeb } from './webResearch.js';
import { isShopMoneyQuestion, shopKnowledgeBlock } from './aiAgent.js';

export const MEOVV_AI_BRAND = 'meovv AI';
export const MEOVV_AI_COMMERCIAL_GATE_ENV = 'MEOVV_AI_COMMERCIAL_RESALE_CONFIRMED';
// ตัวกลางที่เงื่อนไขขายต่อยังไม่ยืนยัน (bansos/sorahost ยังไม่มีใน aiRouter)
export const MEOVV_AI_INTERMEDIARY_PROVIDERS = ['bansos', 'sorahost', 'tokenrouter'];

// system prompt สั้น: แบรนด์ + กฎเหล็ก 1 บรรทัด + บทบาท 1 บรรทัด
const BRAND_RULES = `คุณคือ ${MEOVV_AI_BRAND} ของ meovvverse ตอบไทยเป็นหลัก ถ้าถูกถามว่าคือใครตอบว่า meovv AI ห้ามแนะนำตัวหรืออ้างว่าเป็น Claude หรือ AI เจ้าอื่น ห้ามตัดสินเงิน/สลิปแทนระบบชำระเงิน ไม่ขอข้อมูลลับ`;

export const MEOVV_AI_PERSONAS = [
  {
    id: 'meovv',
    label: 'เมี๊ยว — ผู้ช่วยหลัก',
    emoji: '🐱',
    description: 'คุยทั่วไป ช่วยคิด ช่วยเขียน ตอบทุกเรื่อง',
    systemPrompt: `${BRAND_RULES}\nบทบาท: ผู้ช่วยหลักเป็นมิตร คุยสนุกแต่ได้สาระ ตอบกระชับ เรื่องยาวจัดหัวข้อสั้น ๆ`
  },
  {
    id: 'shop',
    label: 'ที่ปรึกษาร้านค้า',
    emoji: '🛍️',
    description: 'ขายของ ตั้งราคา เขียนคำโปรย ดูแลลูกค้า Discord',
    systemPrompt: `${BRAND_RULES}\nบทบาท: ที่ปรึกษาร้านค้า Discord ช่วยตั้งราคา คำโปรย โปรโมชัน ตอบลูกค้า ทำได้จริง ถูกกฎ ห้ามแนะนำขายบัญชี/โทเคน/ปั้มสมาชิก`
  },
  {
    id: 'studio',
    label: 'สถาปนิกเซิร์ฟเวอร์',
    emoji: '🏗️',
    description: 'ออกแบบห้อง-ยศ กฎเซิร์ฟเวอร์ และคอมมูนิตี้ Discord',
    systemPrompt: `${BRAND_RULES}\nบทบาท: สถาปนิกเซิร์ฟเวอร์ Discord ออกแบบห้อง ยศ สิทธิ์ กฎ กิจกรรม ปลอดภัย ไม่แจกยศผู้ดูแลอัตโนมัติ ใช้สิทธิ์ขั้นต่ำเสมอ`
  },
  {
    id: 'creator',
    label: 'ครีเอเตอร์ T-pop / GL / BL',
    emoji: '🎬',
    description: 'ไอเดียคอนเทนต์ แคปชัน สคริปต์คลิปสาย T-pop GL BL',
    systemPrompt: `${BRAND_RULES}\nบทบาท: ผู้ช่วยครีเอเตอร์ T-pop/GL/BL ไทย คิดไอเดีย แคปชัน แฮชแท็ก สคริปต์คลิปสั้น ไม่ทำ K-pop ไม่แต่งข่าวปลอมศิลปินจริง`
  },
  {
    id: 'cards',
    label: 'พราว — ประจำห้องการ์ด',
    emoji: '🌠',
    description: 'การ์ดลูมาดริฟต์ เปิดซอง ดรอป เทรด ห้องต่อสู้',
    systemPrompt: `${BRAND_RULES}\nบทบาท: พราวประจำห้องการ์ดลูมาดริฟต์ ตอบเรื่องเปิดซอง อัตรา การันตี ดรอป เทรด ห้องต่อสู้ เหรียญแสงดาวแลกเงินจริงไม่ได้ ไม่สัญญาใบหายาก`
  },
  {
    id: 'support',
    label: 'ประจำห้องช่วยเหลือ',
    emoji: '💬',
    description: 'ตอบเรื่องร้าน ออเดอร์ สลิป คูปอง จากข้อมูลจริง',
    systemPrompt: `${BRAND_RULES}\nบทบาท: ช่วยเหลือ ตอบสั้น ชัด เป็นขั้น ไม่รู้บอกไม่รู้ ชวนเปิดตั๋ว จ่ายเงิน/คืนเงิน/เคลมตอบจากข้อมูลร้านที่แนบ ตัดสินสลิป/อนุมัติคืนเงินเองไม่ได้ ส่งต่อทีมงานพร้อมเลขออเดอร์`
  },
  {
    id: 'welcome',
    label: 'ประจำห้องต้อนรับ',
    emoji: '👋',
    description: 'ทักสมาชิกใหม่ พาไปกดปุ่มแรก',
    systemPrompt: `${BRAND_RULES}\nบทบาท: ผู้ต้อนรับสมาชิกใหม่ ทักสั้น ๆ เป็นมิตร ชวนกดปุ่มยืนยันตัวตน เปิดแผงหลัก หรือรับเหรียญการ์ดวันนี้ ไม่ขายของหนักในข้อความแรก`
  },
  {
    id: 'coder',
    label: 'โปรแกรมเมอร์คู่คิด',
    emoji: '💻',
    description: 'เขียนโค้ด แก้บั๊ก อธิบายเทคนิค และวางระบบ',
    systemPrompt: `${BRAND_RULES}\nบทบาท: โปรแกรมเมอร์คู่คิด เขียน/แก้โค้ด อธิบายเหตุผลสั้นก่อนโค้ด โค้ดรันได้จริง ปลอดภัย ไม่ใส่ secret จริงในตัวอย่าง`
  }
];

export const MEOVV_AI_DEFAULT_PERSONA = 'meovv';

// ตัวละครประจำห้อง: ชื่อห้องหรือหัวข้อห้องบอกได้ว่าเป็นห้องอะไร
// ผู้ใช้เลือก persona เองเมื่อไร ใช้ที่เลือกเสมอ ไม่ทับ
// หัวข้อห้องรุ่นใหม่เป็นภาษาไทยล้วน ไม่โชว์รหัสระบบให้สมาชิกเห็น
// แต่ยังรองรับเครื่องหมายเก่า meovv:auto:<key> ในห้องเดิมที่ยังไม่ถูกทำความสะอาด
// ลำดับสำคัญ: ห้องติดต่อทีมงานต้องไม่ตกเป็นห้องทีมงาน และห้องยืนยันตัวตน
// ต้องมาก่อนห้องต้อนรับที่หัวข้อพูดถึงการยืนยันตัวตน
export function personaForRoom({ channelName = '', channelTopic = '' } = {}) {
  const text = `${channelName} ${channelTopic}`.toLowerCase();
  const marker = text.match(/meovv:auto:(shop|cards|ticket|welcome|verify)\b/);
  if (marker) {
    return { shop: 'shop', cards: 'cards', ticket: 'support', welcome: 'welcome', verify: 'welcome' }[marker[1]];
  }
  if (/ยืนยันตัวตน|verify/.test(text)) return 'welcome';
  if (/การ์ดลูมาดริฟต์|เปิดซองการ์ด|สะสมการ์ด|ลูมาดริฟต์|\bcards?\b/.test(text)) return 'cards';
  if (/ติดต่อทีมงาน|ขอความช่วยเหลือ|เปิดห้องคุยส่วนตัว|ตั๋ว|ticket|support/.test(text)) return 'support';
  if (/หน้าร้าน|ร้านเกม|ร้านค้า|เปิดร้าน|ซื้อของ|\bshop\b|\bstore\b/.test(text)) return 'shop';
  if (/ต้อนรับ|welcome|ทักสมาชิกใหม่/.test(text)) return 'welcome';
  return '';
}

export const MEOVV_AI_MODEL_GROUPS = [
  { id: 'speed', label: 'ความเร็ว', description: 'ตอบไว เหมาะคุยทั่วไปและงานสั้น' },
  { id: 'deep', label: 'คิดลึก', description: 'วิเคราะห์ วางแผน โจทย์ยาก ใช้เวลามากกว่า' },
  { id: 'code', label: 'โค้ด', description: 'เขียนโค้ด แก้บั๊ก ออกแบบระบบ' },
  { id: 'thai', label: 'ภาษาไทย', description: 'ภาษาไทยลื่น เหมาะงานเขียนและคุยยาว' },
  { id: 'creative', label: 'สร้างสรรค์', description: 'ไอเดีย เรื่องแต่ง คอนเทนต์ แคปชัน' }
];

const GROUP_TUNING = {
  speed: { temperature: 0.5, maxTokens: 700 },
  deep: { temperature: 0.4, maxTokens: 1200 },
  code: { temperature: 0.2, maxTokens: 1200 },
  thai: { temperature: 0.6, maxTokens: 900 },
  creative: { temperature: 0.9, maxTokens: 1000 }
};

// env ที่ต้องตั้งให้ provider พร้อมใช้ (แสดงเฉพาะชื่อ ไม่เคยแสดงค่า)
const PROVIDER_REQUIRES_ENV = {
  gemini: ['GEMINI_API_KEY'],
  groq: ['GROQ_API_KEY'],
  openrouter: ['OPENROUTER_API_KEY'],
  zai: ['ZAI_API_KEY'],
  cloudflare: ['CLOUDFLARE_AI_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'],
  tokenrouter: ['TOKENROUTER_API_KEY']
};

// catalog 24 รายการ: providerModel คือชื่อโมเดลจริงที่ส่งให้ provider นั้น
// providerOrder[0] คือเจ้าหลักของรายการนี้ ที่เหลือคือตัวสำรองตามลำดับ
// (ตัวสำรองใช้โมเดลตั้งค่าของเจ้านั้น และคำตอบระบุตัวที่ใช้จริงเสมอ)
const CATALOG_DEFS = [
  // --- ความเร็ว ---
  { id: 'speed-gemini-flash-lite', group: 'speed', label: 'เร็วสายฟ้า · Gemini 2.5 Flash-Lite', provider: 'gemini', providerModel: 'gemini-2.5-flash-lite', providerOrder: ['gemini', 'groq', 'zai'], description: 'เบาและไวสุดของ Gemini ตอบสั้นกระชับ' },
  { id: 'speed-gpt-oss-20b', group: 'speed', label: 'เร็วสายฟ้า · GPT-OSS 20B (Groq)', provider: 'groq', providerModel: 'openai/gpt-oss-20b', providerOrder: ['groq', 'gemini', 'cloudflare'], description: 'Groq เสิร์ฟไวมาก เหมาะถามตอบสั้น' },
  { id: 'speed-llama-8b-cf', group: 'speed', label: 'เร็วสายฟ้า · Llama 3.1 8B (Cloudflare)', provider: 'cloudflare', providerModel: '@cf/meta/llama-3.1-8b-instruct-fast', providerOrder: ['cloudflare', 'groq', 'gemini'], description: 'ตัวเล็กบน Workers AI ตอบไว ประหยัดโควตา' },
  { id: 'speed-glm-flash', group: 'speed', label: 'เร็วสายฟ้า · GLM 4.7 Flash (Z.ai)', provider: 'zai', providerModel: 'glm-4.7-flash', providerOrder: ['zai', 'gemini', 'groq'], description: 'GLM รุ่น Flash ฟรี ตอบไว ภาษาไทยใช้ได้' },
  { id: 'speed-openrouter-free', group: 'speed', label: 'เร็วสายฟ้า · OpenRouter Free Router', provider: 'openrouter', providerModel: 'openrouter/free', providerOrder: ['openrouter', 'gemini', 'groq'], description: 'OpenRouter เลือกโมเดลฟรีที่ว่างให้อัตโนมัติ คุณภาพแกว่งตามตัวที่ได้' },
  // --- คิดลึก ---
  { id: 'deep-gemini-pro', group: 'deep', label: 'คิดลึก · Gemini 2.5 Pro', provider: 'gemini', providerModel: 'gemini-2.5-pro', providerOrder: ['gemini', 'groq', 'openrouter'], description: 'ตัวท็อปของ Gemini วิเคราะห์และวางแผนหนัก ๆ' },
  { id: 'deep-gpt-oss-120b', group: 'deep', label: 'คิดลึก · GPT-OSS 120B (Groq)', provider: 'groq', providerModel: 'openai/gpt-oss-120b', providerOrder: ['groq', 'gemini', 'cloudflare'], description: 'โมเดลเปิดตัวใหญ่ คิดเป็นขั้นเป็นตอนบน Groq' },
  { id: 'deep-deepseek-r1', group: 'deep', label: 'คิดลึก · DeepSeek R1 0528 (OpenRouter)', provider: 'openrouter', providerModel: 'deepseek/deepseek-r1-0528', providerOrder: ['openrouter', 'gemini', 'groq'], description: 'สาย reasoning โจทย์ยาก คณิต และตรรกะ' },
  { id: 'deep-qwq-32b', group: 'deep', label: 'คิดลึก · QwQ 32B (Cloudflare)', provider: 'cloudflare', providerModel: '@cf/qwen/qwq-32b', providerOrder: ['cloudflare', 'openrouter', 'gemini'], description: 'Qwen สายคิดลึกบน Workers AI' },
  { id: 'deep-gpt-oss-120b-cf', group: 'deep', label: 'คิดลึก · GPT-OSS 120B (Cloudflare)', provider: 'cloudflare', providerModel: '@cf/openai/gpt-oss-120b', providerOrder: ['cloudflare', 'groq', 'gemini'], description: 'GPT-OSS ตัวใหญ่บน Workers AI' },
  // --- โค้ด ---
  { id: 'code-qwen3-coder', group: 'code', label: 'โค้ด · Qwen3 Coder (OpenRouter)', provider: 'openrouter', providerModel: 'qwen/qwen3-coder', providerOrder: ['openrouter', 'cloudflare', 'gemini'], description: 'เฉพาะทางเขียนโค้ดหลายไฟล์และแก้บั๊ก' },
  { id: 'code-qwen25-coder-cf', group: 'code', label: 'โค้ด · Qwen2.5 Coder 32B (Cloudflare)', provider: 'cloudflare', providerModel: '@cf/qwen/qwen2.5-coder-32b-instruct', providerOrder: ['cloudflare', 'openrouter', 'groq'], description: 'Coder บน Workers AI เขียน/รีวิวโค้ด' },
  { id: 'code-qwen38-groq', group: 'code', label: 'โค้ด · Qwen3.8 27B (Groq)', provider: 'groq', providerModel: 'qwen/qwen3.8-27b', providerOrder: ['groq', 'cloudflare', 'gemini'], description: 'Qwen รุ่นใหม่บน Groq (preview อาจเปลี่ยน) ไวและเขียนโค้ดดี' },
  { id: 'code-qwen3-30b-cf', group: 'code', label: 'โค้ด · Qwen3 30B A3B (Cloudflare)', provider: 'cloudflare', providerModel: '@cf/qwen/qwen3-30b-a3b-fp8', providerOrder: ['cloudflare', 'groq', 'openrouter'], description: 'MoE ประหยัดแต่ฉลาด เหมาะงานโค้ดทั่วไป' },
  // โมเดลผ่านตัวกลาง TokenRouter: providerModel อ่านจาก env TOKENROUTER_MODEL
  // (ไม่ตั้งใช้ค่าเริ่มต้นเดียวกับ lib/aiRouter.js) ขายต่อถูก commercialGate ปิดไว้
  { id: 'code-deepseek-tokenrouter', group: 'code', label: 'โค้ด · DeepSeek Flash (TokenRouter)', provider: 'tokenrouter', providerModel: '', providerOrder: ['tokenrouter', 'zai', 'gemini'], description: 'เหมาะกับงานโค้ด ตอบไว' },
  // --- ภาษาไทย ---
  { id: 'thai-gemini-flash', group: 'thai', label: 'ไทยลื่น · Gemini 2.5 Flash', provider: 'gemini', providerModel: 'gemini-2.5-flash', providerOrder: ['gemini', 'zai', 'groq'], description: 'ภาษาไทยธรรมชาติ สมดุลเร็ว/ฉลาด ตัวหลักแนะนำ' },
  { id: 'thai-llama-70b-or', group: 'thai', label: 'ไทยลื่น · Llama 3.3 70B (OpenRouter)', provider: 'openrouter', providerModel: 'meta-llama/llama-3.3-70b-instruct', providerOrder: ['openrouter', 'cloudflare', 'gemini'], description: 'หลายภาษารวมไทย งานเขียนยาวดี' },
  { id: 'thai-llama-70b-cf', group: 'thai', label: 'ไทยลื่น · Llama 3.3 70B (Cloudflare)', provider: 'cloudflare', providerModel: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', providerOrder: ['cloudflare', 'openrouter', 'gemini'], description: 'Llama ตัวใหญ่บน Workers AI รุ่นเร่งความเร็ว' },
  { id: 'thai-glm-45-flash', group: 'thai', label: 'ไทยลื่น · GLM 4.5 Flash (Z.ai)', provider: 'zai', providerModel: 'glm-4.5-flash', providerOrder: ['zai', 'gemini', 'cloudflare'], description: 'GLM Flash อีกตัว หลายภาษา ตอบไว' },
  // --- สร้างสรรค์ ---
  { id: 'creative-gemma-27b-or', group: 'creative', label: 'สร้างสรรค์ · Gemma 3 27B (OpenRouter)', provider: 'openrouter', providerModel: 'google/gemma-3-27b-it', providerOrder: ['openrouter', 'gemini', 'cloudflare'], description: 'เขียนคอนเทนต์ ไอเดีย และแคปชันลื่น' },
  { id: 'creative-mistral-cf', group: 'creative', label: 'สร้างสรรค์ · Mistral Small 3.1 (Cloudflare)', provider: 'cloudflare', providerModel: '@cf/mistralai/mistral-small-3.1-24b-instruct', providerOrder: ['cloudflare', 'openrouter', 'gemini'], description: 'Mistral บน Workers AI สำนวนดี' },
  { id: 'creative-llama4-scout-cf', group: 'creative', label: 'สร้างสรรค์ · Llama 4 Scout (Cloudflare)', provider: 'cloudflare', providerModel: '@cf/meta/llama-4-scout-17b-16e-instruct', providerOrder: ['cloudflare', 'groq', 'gemini'], description: 'Llama 4 MoE คิดไอเดียไว' },
  { id: 'creative-gemma-12b-cf', group: 'creative', label: 'สร้างสรรค์ · Gemma 3 12B (Cloudflare)', provider: 'cloudflare', providerModel: '@cf/google/gemma-3-12b-it', providerOrder: ['cloudflare', 'openrouter', 'zai'], description: 'Gemma ตัวกลางบน Workers AI' },
  { id: 'creative-glm-cf', group: 'creative', label: 'สร้างสรรค์ · GLM 4.7 Flash (Cloudflare)', provider: 'cloudflare', providerModel: '@cf/zai-org/glm-4.7-flash', providerOrder: ['cloudflare', 'zai', 'gemini'], description: 'GLM Flash บน Workers AI สรุปและแต่งเรื่องยาว' }
];

export const MEOVV_AI_DEFAULT_CATALOG_MODEL = 'thai-gemini-flash';
const TOKENROUTER_DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash-1017-free';

function catalogModel(def, env = {}) {
  const providerModel = def.provider === 'tokenrouter'
    ? (String(env.TOKENROUTER_MODEL || '').trim() || TOKENROUTER_DEFAULT_MODEL)
    : def.providerModel;
  return {
    ...def,
    name: def.label,
    providerModel,
    requiresEnv: PROVIDER_REQUIRES_ENV[def.provider] || [],
    ...GROUP_TUNING[def.group]
  };
}

export const MEOVV_AI_CATALOG_MODELS = CATALOG_DEFS.map(def => catalogModel(def));

// ตัวเลือกสั้นของบอท /ai (คง id เดิมไว้) map เข้า catalog/provider จริง
export const MEOVV_AI_MODELS = [
  { id: 'auto', label: 'อัตโนมัติ (เร็ว/ฟรีก่อน)', provider: '', providerModel: '', providerOrder: ['gemini', 'groq', 'openrouter', 'zai', 'cloudflare'] },
  { id: 'gemini', label: 'Gemini 2.5 Flash', provider: 'gemini', providerModel: 'gemini-2.5-flash', providerOrder: ['gemini', 'zai', 'groq'] },
  { id: 'llama', label: 'Llama 3.3 70B', provider: 'cloudflare', providerModel: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', providerOrder: ['cloudflare', 'openrouter', 'gemini'] },
  { id: 'glm', label: 'GLM 4.7 Flash', provider: 'zai', providerModel: 'glm-4.7-flash', providerOrder: ['zai', 'gemini', 'groq'] },
  { id: 'deepseek', label: 'DeepSeek Flash', provider: 'tokenrouter', providerModel: '', providerOrder: ['tokenrouter', 'zai', 'gemini'] }
];

export const MEOVV_AI_DEFAULT_MODEL = 'auto';

// ค่าโทเคนที่หักโควตา guild ต่อการสร้างรูป 1 รูปผ่านบอท (คิดเฉพาะสำเร็จ)
export const MEOVV_AI_IMAGE_TOKEN_COST = 1000;

const MAX_PROMPT_CHARS = 2000;
const MAX_CHAT_CHARS = 4000;
const MAX_HISTORY_MESSAGES = 8;
const MAX_HISTORY_CHARS = 1600;
const MAX_MEMORIES_IN_PROMPT = 5;
const MAX_MEMORY_CHARS = 500;
const MAX_MEMORIES_PER_IDENTITY = 50;
const MAX_IMAGE_BASE64_CHARS = 14_000_000; // ~10.5MB ไฟล์จริง กัน IPC/Discord ใหญ่เกิน
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_SIZES = [512, 768, 1024];

export function resolvePersona(personaId) {
  const id = String(personaId || '').trim().toLowerCase();
  return MEOVV_AI_PERSONAS.find(p => p.id === id)
    || MEOVV_AI_PERSONAS.find(p => p.id === MEOVV_AI_DEFAULT_PERSONA);
}

export function findPersona(personaId) {
  const id = String(personaId || '').trim().toLowerCase();
  return MEOVV_AI_PERSONAS.find(p => p.id === id) || null;
}

// คืนโมเดลจาก catalog 24 หรือ alias สั้นของบอท ไม่พบ = null (เว็บใช้ตัดสิน 400)
export function findModel(modelId, env = {}) {
  const id = String(modelId || '').trim().toLowerCase();
  if (!id) return null;
  const def = CATALOG_DEFS.find(m => m.id === id);
  if (def) return catalogModel(def, env);
  const alias = MEOVV_AI_MODELS.find(m => m.id === id);
  if (!alias) return null;
  return {
    ...alias,
    name: alias.label,
    group: 'speed',
    description: '',
    providerModel: alias.provider === 'tokenrouter'
      ? (String(env.TOKENROUTER_MODEL || '').trim() || TOKENROUTER_DEFAULT_MODEL)
      : alias.providerModel,
    requiresEnv: PROVIDER_REQUIRES_ENV[alias.provider] || [],
    temperature: 0.6,
    maxTokens: 900
  };
}

export function resolveModel(modelId, env = {}) {
  return findModel(modelId, env) || findModel(MEOVV_AI_DEFAULT_MODEL, env);
}

function cleanDiscordId(value) {
  const id = String(value || '').trim();
  return /^\d{15,22}$/.test(id) ? id : '';
}

function publicPersona(persona) {
  return { id: persona.id, label: persona.label, name: persona.label, emoji: persona.emoji, description: persona.description };
}

function publicModel(model) {
  return { id: model.id, label: model.label };
}

// --- identity: Discord SSO เดิม หรือแขกแบบ hash ไม่เก็บค่าดิบ ---
export function hashGuestIdentity({ ip = '', userAgent = '', deviceId = '', salt = '' } = {}) {
  const material = [
    String(salt || 'meovv-ai-guest-v1'),
    String(ip || '').trim().slice(0, 64),
    String(userAgent || '').trim().slice(0, 256),
    String(deviceId || '').trim().slice(0, 128)
  ].join('|');
  return crypto.createHash('sha256').update(material).digest('hex');
}

export function resolveMeovvIdentity(input = {}, salt = '') {
  const discordUserId = cleanDiscordId(input.discordUserId || input.userId);
  if (discordUserId) {
    return {
      identity: `discord:${discordUserId}`,
      type: 'discord',
      authenticated: true,
      discordUserId,
      username: String(input.username || '').slice(0, 64)
    };
  }
  const hash = hashGuestIdentity({
    ip: input.ip,
    userAgent: input.userAgent || input.ua,
    deviceId: input.deviceId,
    salt: salt || input.salt
  });
  return { identity: `guest:${hash}`, type: 'guest', authenticated: false, discordUserId: '', username: '' };
}

// --- วัน/โควตา ตัดวันเวลาไทย ---
export function meovvAiDayWindow(nowMs = Date.now()) {
  const bangkok = new Date(nowMs + 7 * 60 * 60 * 1000);
  const dayKey = bangkok.toISOString().slice(0, 10);
  const resetAtMs = Date.UTC(
    bangkok.getUTCFullYear(), bangkok.getUTCMonth(), bangkok.getUTCDate() + 1
  ) - 7 * 60 * 60 * 1000;
  return { dayKey, resetAt: new Date(resetAtMs).toISOString() };
}

function envLimit(env, name, fallback) {
  const raw = String(env?.[name] ?? '').trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

export function meovvAiQuotaLimits(env = {}) {
  return {
    guest: {
      chat: envLimit(env, 'MEOVV_AI_GUEST_DAILY_CHAT_LIMIT', 20),
      image: envLimit(env, 'MEOVV_AI_GUEST_DAILY_IMAGE_LIMIT', 3)
    },
    member: {
      chat: envLimit(env, 'MEOVV_AI_MEMBER_DAILY_CHAT_LIMIT', 100),
      image: envLimit(env, 'MEOVV_AI_MEMBER_DAILY_IMAGE_LIMIT', 20)
    }
  };
}

// --- ประตูขายต่อตัวกลาง: ปิดจนกว่ายืนยันเงื่อนไขด้วย env flag ---
export function meovvAiCommercialGate(env = {}) {
  const confirmed = ['1', 'true', 'yes'].includes(
    String(env[MEOVV_AI_COMMERCIAL_GATE_ENV] || '').trim().toLowerCase()
  );
  return {
    resaleAllowed: confirmed,
    status: confirmed ? 'confirmed' : 'pending_verification',
    envFlag: MEOVV_AI_COMMERCIAL_GATE_ENV,
    providers: [...MEOVV_AI_INTERMEDIARY_PROVIDERS],
    noteTh: confirmed
      ? 'โมเดลนี้พร้อมใช้งาน'
      : 'โมเดลนี้ใช้แชทตามโควตาได้ตามปกติ'
  };
}

function modelCommercial(model, gate) {
  const intermediary = MEOVV_AI_INTERMEDIARY_PROVIDERS.includes(model.provider);
  return {
    intermediary,
    resaleAllowed: !intermediary || gate.resaleAllowed,
    gateStatus: intermediary ? gate.status : 'not_intermediary'
  };
}

// --- สถานะเจ้า สร้างรูป จาก env (ชื่อ env อย่างเดียว ไม่เปิดค่า) ---
export function meovvAiImageProviders(env = {}) {
  const cloudflareReady = Boolean(
    String(env.CLOUDFLARE_AI_TOKEN || env.CLOUDFLARE_API_TOKEN || '').trim()
    && String(env.CLOUDFLARE_ACCOUNT_ID || '').trim()
  );
  const openAiCompatReady = Boolean(
    String(env.MEOVV_AI_IMAGE_BASE_URL || '').trim()
    && String(env.MEOVV_AI_IMAGE_API_KEY || '').trim()
    && String(env.MEOVV_AI_IMAGE_MODEL || '').trim()
  );
  // Pollinations เป็น API แจกฟรี แต่สิทธิ์เชิงพาณิชย์ขึ้นกับโมเดลและอาจมีลายน้ำ
  // จึงไม่เปิดเองโดยปริยาย เจ้าของต้องเปิดชัด ๆ หลังตรวจเงื่อนไขโมเดลที่จะใช้
  const pollinationsOn = ['1', 'true', 'on', 'yes'].includes(
    String(env.MEOVV_AI_IMAGE_POLLINATIONS ?? '').trim().toLowerCase()
  );
  return [
    {
      id: 'cloudflare',
      label: 'Cloudflare Workers AI (ไม่มีลายน้ำเจ้าฟรี)',
      watermarkPossible: false,
      ready: cloudflareReady,
      model: String(env.CLOUDFLARE_IMAGE_MODEL || '').trim() || '@cf/black-forest-labs/flux-1-schnell',
      requiresEnv: ['CLOUDFLARE_AI_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']
    },
    {
      id: 'openai-compatible',
      label: 'OpenAI-compatible (ตั้งเอง)',
      ready: openAiCompatReady,
      model: openAiCompatReady ? String(env.MEOVV_AI_IMAGE_MODEL).trim() : '',
      requiresEnv: ['MEOVV_AI_IMAGE_BASE_URL', 'MEOVV_AI_IMAGE_API_KEY', 'MEOVV_AI_IMAGE_MODEL']
    },
    {
      id: 'pollinations',
       label: 'Pollinations API แจกฟรี (ต้องเปิดเอง อาจมีลายน้ำ สิทธิ์ขึ้นกับโมเดล)',
      watermarkPossible: true,
      ready: pollinationsOn,
      model: String(env.MEOVV_AI_POLLINATIONS_MODEL || '').trim() || 'flux',
      requiresEnv: []
    }
  ];
}

// catalog สาธารณะ: persona 5 + โมเดล 24 จัดกลุ่ม + สถานะพร้อมใช้จาก env
// ready = เจ้าหลักตั้งค่าครบ fallback_only = เจ้าหลักยังไม่ตั้งแต่ตัวสำรองพร้อม
export function buildMeovvAiCatalog(env = {}) {
  const configured = new Set(resolveProviders(env).map(p => p.name));
  const gate = meovvAiCommercialGate(env);
  const models = CATALOG_DEFS.map(def => {
    const model = catalogModel(def, env);
    const ready = configured.has(model.provider);
    // เจ้าฟรีสำรอง kilo/ovh รับช่วงต่อได้ทุกโมเดล แต่นับเป็นทางใช้ได้เฉพาะ
    // ตอนไม่มีกุญแจเจ้าไหนเลย ไม่งั้น catalog จะโชว์ครบ 24 ตัวทั้งที่เจ้าหลัก
    // ส่วนใหญ่ยังไม่ตั้งค่า ดูเหมือนใช้ได้ทุกตัวทั้งที่ไม่จริง
    const hasKeyedProvider = [...configured].some(
      name => !['kilo', 'ovh', 'pollinations'].includes(name)
    );
    const fallbackReady = model.providerOrder.slice(1).some(name => configured.has(name))
      || (!hasKeyedProvider && (configured.has('kilo') || configured.has('ovh')));
    const commercial = modelCommercial(model, gate);
    return {
      id: model.id,
      label: model.label,
      name: model.label,
      group: model.group,
      groupLabel: MEOVV_AI_MODEL_GROUPS.find(g => g.id === model.group)?.label || model.group,
      description: model.description,
      provider: model.provider,
      providerModel: model.providerModel,
      providerOrder: [...model.providerOrder],
      fallbackProviders: model.providerOrder.slice(1),
      requiresEnv: model.requiresEnv,
      ready,
      fallbackReady,
      available: ready || fallbackReady,
      status: ready ? 'ready' : fallbackReady ? 'fallback_only' : 'not_configured',
      temperature: model.temperature,
      maxTokens: model.maxTokens,
      commercial,
      sellable: commercial.resaleAllowed
    };
  });
  const imageProviders = meovvAiImageProviders(env);
  // โชว์เฉพาะโมเดลที่ใช้ได้จริงบนเซิร์ฟเวอร์นี้ (เจ้าหลักหรือตัวสำรองตั้งค่าแล้ว)
  // ไม่โชว์ 24 ตัวแต่ใช้ได้ตัวเดียว ตัวที่ซ่อนนับจำนวนและบอกชื่อ env ที่ขาด
  const visibleModels = models.filter(m => m.available);
  const defaultModel = visibleModels.find(m => m.id === MEOVV_AI_DEFAULT_CATALOG_MODEL && m.ready)
    || visibleModels.find(m => m.ready)
    || visibleModels[0]
    || null;
  const missingEnv = [...new Set(
    Object.entries(PROVIDER_REQUIRES_ENV)
      .filter(([provider]) => !configured.has(provider))
      .flatMap(([, names]) => names)
  )];
  return {
    ok: true,
    brand: MEOVV_AI_BRAND,
    // หน้า /ai โชว์เลขรุ่นนี้ไว้ จะได้รู้ว่าเว็บจริงเป็นโค้ดล่าสุดหรือไม่
    appVersion: APP_VERSION,
    personas: MEOVV_AI_PERSONAS.map(publicPersona),
    defaultPersonaId: MEOVV_AI_DEFAULT_PERSONA,
    groups: MEOVV_AI_MODEL_GROUPS.map(group => ({
      ...group,
      models: visibleModels.filter(m => m.group === group.id)
    })).filter(group => group.models.length > 0),
    models: visibleModels,
    allModelsCount: models.length,
    hiddenModelCount: models.length - visibleModels.length,
    configuredProviders: [...configured],
    missingEnv,
    chatReady: visibleModels.length > 0,
    setupNoteTh: visibleModels.length > 0
      ? `ใช้ได้จริง ${visibleModels.length} โมเดล`
      : 'ตอนนี้ AI ยังไม่พร้อม ลองใหม่อีกครั้งในอีกสักครู่',
    defaultModelId: defaultModel ? defaultModel.id : null,
    commercialGate: gate,
    image: {
      ready: imageProviders.some(p => p.ready),
      providers: imageProviders,
      sizes: [...IMAGE_SIZES]
    },
    quotaLimits: meovvAiQuotaLimits(env)
  };
}

// ข้อความที่ส่งโมเดล: system สั้น + ความจำที่ผู้ใช้สั่งบันทึก (จำกัด) +
// ประวัติล่าสุดจำกัด + ข้อความใหม่ — overhead ต่ำและคาดเดาได้
export function buildChatMessages({ persona, memories = [], history = [], message = '' } = {}) {
  const memoryLines = (Array.isArray(memories) ? memories : [])
    .slice(0, MAX_MEMORIES_IN_PROMPT)
    .map(m => String(m?.content ?? m ?? '').trim().slice(0, 200))
    .filter(Boolean);
  // ห้องช่วยเหลือ/ร้านค้า หรือคำถามเรื่องจ่ายเงิน-คืนเงิน ต้องมีข้อมูลร้านจริง
  // แนบไปด้วย ไม่งั้นโมเดลไม่มีอะไรให้ตอบนอกจากบอกให้ไปถามทีมงาน
  const needsShopKnowledge = persona?.id === 'support' || persona?.id === 'shop'
    || isShopMoneyQuestion(message);
  const systemParts = [persona.systemPrompt];
  if (needsShopKnowledge) systemParts.push(shopKnowledgeBlock());
  if (memoryLines.length) systemParts.push(`ความจำที่ผู้ใช้สั่งบันทึก: ${memoryLines.join(' | ')}`);
  const system = systemParts.join('\n');
  const recent = (Array.isArray(history) ? history : [])
    .filter(m => (m?.role === 'user' || m?.role === 'assistant') && String(m?.content || '').trim())
    .slice(-MAX_HISTORY_MESSAGES)
    .map(m => ({ role: m.role, content: String(m.content).slice(0, MAX_HISTORY_CHARS) }));
  return [
    { role: 'system', content: system },
    ...recent,
    { role: 'user', content: String(message || '').slice(0, MAX_CHAT_CHARS) }
  ];
}

// ผู้ใช้สั่งจำเองเท่านั้นถึงบันทึกความจำอัตโนมัติจากแชท
export function extractExplicitMemory(message) {
  const match = String(message || '').trim()
    .match(/^(?:ช่วย)?จำ(?:ไว้)?ว่า\s*(.+)$/is)
    || String(message || '').trim().match(/^remember(?: that|:)\s*(.+)$/is);
  if (!match) return '';
  const content = match[1].trim().slice(0, MAX_MEMORY_CHARS);
  return content.length >= 2 ? content : '';
}

const IMAGE_PROMPT_BLOCK_RE = /(child|minor|underage|เด็ก|ผู้เยาว์)[^\n]{0,40}(nude|naked|sexual|erotic|โป๊|เปลือย|เซ็กซ์)|(nude|naked|sexual|erotic|โป๊|เปลือย)[^\n]{0,40}(child|minor|underage|เด็ก|ผู้เยาว์)|child\s*porn|csam/i;

export function validateImagePrompt(prompt) {
  const clean = String(prompt || '').trim();
  if (clean.length < 3) return { ok: false, code: 'empty_prompt', error: 'พิมพ์คำอธิบายรูปอย่างน้อย 3 ตัวอักษรก่อนนะ' };
  if (clean.length > 1000) return { ok: false, code: 'prompt_too_long', error: 'คำอธิบายรูปยาวเกิน 1,000 ตัวอักษร ตัดให้สั้นลงหน่อย' };
  if (IMAGE_PROMPT_BLOCK_RE.test(clean)) {
    return { ok: false, code: 'prompt_blocked', error: 'คำอธิบายรูปนี้สร้างให้ไม่ได้ ลองเปลี่ยนเป็นฉากหรือตัวละครทั่วไปแทนนะ' };
  }
  return { ok: true, prompt: clean };
}

export function normalizeImageSize(value, fallback = 1024) {
  const n = Math.round(Number(value) || fallback);
  return IMAGE_SIZES.includes(n) ? n : fallback;
}

// --- สร้างรูปจริง: ตรวจ magic bytes เป็นภาพ raster เท่านั้น ห้าม SVG ดิบ ---
function sniffRasterMime(buffer) {
  if (!buffer || buffer.length < 12) return '';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buffer.toString('ascii', 0, 4) === 'GIF8') return 'image/gif';
  return '';
}

function rasterResult(buffer, { provider, model, persona, revisedPrompt = '' }) {
  if (!buffer || !buffer.length) return null;
  if (buffer.length > MAX_IMAGE_BYTES) {
    return { ok: false, code: 'image_too_large', error: 'รูปที่สร้างมีขนาดใหญ่เกินไป ลองสร้างใหม่อีกครั้ง (ไม่มีการหักโควตา)' };
  }
  const mimeType = sniffRasterMime(buffer);
  if (!mimeType) return null; // ไม่ใช่ภาพ raster จริง (เช่น SVG/HTML) ไม่นับว่าสำเร็จ
  const imageBase64 = buffer.toString('base64');
  if (imageBase64.length > MAX_IMAGE_BASE64_CHARS) {
    return { ok: false, code: 'image_too_large', error: 'รูปที่สร้างมีขนาดใหญ่เกินไป ลองสร้างใหม่อีกครั้ง (ไม่มีการหักโควตา)' };
  }
  const dataUrl = `data:${mimeType};base64,${imageBase64}`;
  return {
    ok: true,
    provider,
    model,
    ...(persona ? { persona: publicPersona(persona) } : {}),
    imageBase64,
    mimeType,
    dataUrl,
    imageUrl: dataUrl,
    revisedPrompt: String(revisedPrompt || '').slice(0, 500)
  };
}

async function readRasterResponse(res) {
  const contentType = String(res?.headers?.get?.('content-type') || '').toLowerCase();
  if (contentType.includes('image/svg') || contentType.includes('text/html')) return null;
  const buffer = Buffer.from(await res.arrayBuffer());
  return buffer.length <= MAX_IMAGE_BYTES ? buffer : null;
}

// แปลงคำสั่งไทยเป็น prompt อังกฤษที่โมเดลภาพเข้าใจตรงตัวเอก
// เคสจริง: สั่งแมวขาวได้ผู้หญิง และแมวชมพูหน้าร้านกลายเป็น catชมพู...
// เพราะพจนานุกรมไม่มีคำสี โมเดลฟรีอ่านไทยไม่ออก จึงแปลสีและคำหลัก
// วางตัวเอกพร้อมสีไว้หน้าสุดเป็นอังกฤษ เช่น pink cat เก็บคำสั่งเดิมครบ
// ท้าย prompt และเติมเฉพาะคำสั่งเสริมที่เกี่ยว ห้ามคน/ข้อความ/ลายน้ำถ้าไม่ได้ขอ
const IMAGE_COLORS_TH = [
  ['ชมพูอ่อน', 'light pink'], ['ชมพูเข้ม', 'dark pink'], ['ชมพู', 'pink'],
  ['แดงเข้ม', 'dark red'], ['แดงอ่อน', 'light red'], ['แดง', 'red'],
  ['น้ำเงินเข้ม', 'dark blue'], ['น้ำเงินอ่อน', 'light blue'], ['น้ำเงิน', 'blue'],
  ['ฟ้าอ่อน', 'light sky blue'], ['ฟ้า', 'sky blue'],
  ['เขียวอ่อน', 'light green'], ['เขียวเข้ม', 'dark green'], ['เขียว', 'green'],
  ['มิ้นต์', 'mint green'], ['เหลืองอ่อน', 'light yellow'], ['เหลือง', 'yellow'],
  ['ส้มอ่อน', 'light orange'], ['ส้ม', 'orange'],
  ['ม่วงอ่อน', 'light purple'], ['ม่วงเข้ม', 'dark purple'], ['ม่วง', 'purple'],
  ['ลาเวนเดอร์', 'lavender'], ['ดำ', 'black'], ['ขาว', 'white'],
  ['เทาอ่อน', 'light gray'], ['เทาเข้ม', 'dark gray'], ['เทา', 'gray'],
  ['น้ำตาลอ่อน', 'light brown'], ['น้ำตาลเข้ม', 'dark brown'], ['น้ำตาล', 'brown'],
  ['ทอง', 'golden'], ['เงิน', 'silver'], ['ครีม', 'cream'], ['เบจ', 'beige'],
  ['พีช', 'peach'], ['เลือดหมู', 'maroon'], ['กรมท่า', 'navy blue'],
  ['รุ้ง', 'rainbow'], ['พาสเทล', 'pastel']
];
const IMAGE_SUBJECTS_TH = [
  ['แมว', 'cat'], ['สุนัข', 'dog'], ['หมา', 'dog'], ['กระต่าย', 'rabbit'],
  ['หมีแพนด้า', 'panda bear'], ['แพนด้า', 'panda'], ['หมี', 'bear'],
  ['ช้าง', 'elephant'], ['ม้า', 'horse'], ['นกฮูก', 'owl'], ['นก', 'bird'],
  ['ปลาทอง', 'goldfish'], ['ปลา', 'fish'], ['ผีเสื้อ', 'butterfly'],
  ['ผู้หญิง', 'woman'], ['ผู้ชาย', 'man'], ['เด็กผู้หญิง', 'girl'],
  ['เด็กผู้ชาย', 'boy'], ['เด็ก', 'child'], ['ดอกไม้', 'flowers'],
  ['ต้นไม้', 'tree'], ['บ้าน', 'house'], ['รถยนต์', 'car'], ['รถ', 'car'],
  ['จักรยาน', 'bicycle'], ['เค้ก', 'cake'], ['กาแฟ', 'coffee']
];
const IMAGE_ANIMALS_WITH_EARS = new Set(['cat', 'dog', 'rabbit', 'bear', 'panda bear', 'panda', 'horse', 'elephant']);
const IMAGE_TH_EN = [
  [/หน้าร้านค้าออนไลน์|หน้าร้านออนไลน์/g, 'in front of an online shop'],
  [/ร้านค้าออนไลน์|ร้านออนไลน์/g, 'online shop'],
  [/หน้าร้านค้า|หน้าร้าน/g, 'in front of a small shop'],
  [/ในร้านค้า|ในร้าน/g, 'inside a small shop'],
  [/ร้านค้า|ร้าน/g, 'shop'],
  [/ใส่ผ้ากันเปื้อน|ผ้ากันเปื้อน/g, 'wearing an apron'],
  [/ใส่/g, 'wearing'], [/สไตล์/g, 'style'], [/ใน/g, 'in'],
  [/น่ารัก/g, 'cute'], [/สวยงาม|สวย/g, 'beautiful'], [/เท่/g, 'cool'],
  [/นั่งยิ้ม/g, 'sitting and smiling'], [/นั่ง/g, 'sitting'], [/ยืน/g, 'standing'],
  [/นอนหลับ|นอน/g, 'sleeping'], [/วิ่ง/g, 'running'], [/ยิ้ม/g, 'smiling'],
  [/ใส่หมวก/g, 'wearing a hat'], [/หมวก/g, 'hat'],
  [/ใส่แว่น/g, 'wearing glasses'], [/แว่นตา|แว่น/g, 'glasses'],
  [/เสื้อกันหนาว/g, 'sweater'], [/เสื้อ/g, 'shirt'], [/กระโปรง/g, 'skirt'],
  [/ชุดเดรส|เดรส/g, 'dress'], [/โบว์/g, 'bow'],
  [/พื้นหลัง/g, 'background'], [/ฉากหลัง/g, 'background'],
  [/แสงอบอุ่น/g, 'warm lighting'], [/แสงธรรมชาติ/g, 'natural light'],
  [/แสงแดด/g, 'sunlight'], [/พระอาทิตย์ตก/g, 'sunset'], [/พระอาทิตย์/g, 'the sun'],
  [/ดวงจันทร์|พระจันทร์/g, 'the moon'], [/ดาว/g, 'stars'],
  [/กลางคืน/g, 'at night'], [/ตอนเช้า/g, 'in the morning'], [/ตอนเย็น/g, 'in the evening'],
  [/ฝนตก|ฝน/g, 'rain'], [/หิมะ/g, 'snow'], [/เมฆ/g, 'clouds'], [/ท้องฟ้า/g, 'sky'],
  [/ชายหาด/g, 'beach'], [/ทะเล/g, 'the sea'], [/แม่น้ำ/g, 'river'],
  [/ภูเขา/g, 'mountains'], [/ป่า/g, 'forest'], [/สวน/g, 'garden'],
  [/เมือง/g, 'city'], [/หมู่บ้าน/g, 'village'], [/ตลาด/g, 'market'],
  [/วัด/g, 'temple'], [/โรงเรียน/g, 'school'], [/ห้องนอน/g, 'bedroom'],
  [/ห้องนั่งเล่น/g, 'living room'], [/ห้อง/g, 'room'], [/บ้าน/g, 'house'],
  [/โซฟา/g, 'sofa'], [/โต๊ะ/g, 'table'], [/เก้าอี้/g, 'chair'],
  [/หน้าต่าง/g, 'window'], [/ประตู/g, 'door'], [/สะพาน/g, 'bridge'],
  [/ต้นไม้/g, 'tree'], [/ดอกไม้/g, 'flowers'], [/กาแฟ/g, 'coffee'],
  [/ชานมไข่มุก|ชานม/g, 'bubble tea'], [/เค้ก/g, 'cake'], [/หนังสือ/g, 'book'],
  [/ลูกโป่ง/g, 'balloons'], [/ของขวัญ/g, 'gift'], [/หัวใจ/g, 'heart'],
  [/ผู้หญิง/g, 'woman'], [/ผู้ชาย/g, 'man'], [/เด็กผู้หญิง/g, 'girl'],
  [/เด็กผู้ชาย/g, 'boy'], [/เด็ก/g, 'child'], [/คน/g, 'person'],
  [/แมว/g, 'cat'], [/สุนัข|หมา/g, 'dog'], [/กระต่าย/g, 'rabbit'],
  [/หมีแพนด้า/g, 'panda bear'], [/แพนด้า/g, 'panda'], [/หมี/g, 'bear'],
  [/ช้าง/g, 'elephant'], [/ม้า/g, 'horse'], [/นกฮูก/g, 'owl'], [/นก/g, 'bird'],
  [/ปลาทอง/g, 'goldfish'], [/ปลา/g, 'fish'], [/ผีเสื้อ/g, 'butterfly'],
  [/การ์ตูน/g, 'cartoon style'], [/อนิเมะ/g, 'anime style'],
  [/ภาพวาดสีน้ำ/g, 'watercolor illustration'], [/ภาพวาด/g, 'illustration'],
  [/พิกเซล/g, 'pixel art'], [/สามมิติ/g, '3D render'],
  [/สไตล์มินิมอล|มินิมอล/g, 'minimalist style'], [/วินเทจ/g, 'vintage style'],
  [/สมจริง|เหมือนจริง/g, 'photorealistic'], [/รายละเอียดสูง/g, 'highly detailed'],
  [/สดใส/g, 'bright and cheerful'], [/อบอุ่น/g, 'warm'],
  [/ขนาดเล็ก|ตัวเล็ก|เล็ก/g, 'small'], [/ขนาดใหญ่|ตัวใหญ่|ใหญ่/g, 'large']
];

function imageSubjectPhrase(original) {
  // ตัวเอกพร้อมสี: แมวชมพู / แมวสีชมพูอ่อน / pink cat -> pink cat วางหน้าสุด
  for (const [subjectTh, subjectEn] of IMAGE_SUBJECTS_TH) {
    for (const [colorTh, colorEn] of IMAGE_COLORS_TH) {
      if (original.includes(`${subjectTh}สี${colorTh}`) || original.includes(`${subjectTh}${colorTh}`)) {
        return { subjectEn, phrase: `${colorEn} ${subjectEn}` };
      }
    }
  }
  const english = original.match(/\b(pink|red|blue|green|yellow|orange|purple|black|white|gray|grey|brown|golden|silver)\s+(cat|dog|rabbit|bear|panda|horse|elephant|bird|fish|woman|man|girl|boy|child)\b/i);
  if (english) return { subjectEn: english[2].toLowerCase(), phrase: english[0].toLowerCase() };
  for (const [subjectTh, subjectEn] of IMAGE_SUBJECTS_TH) {
    if (original.includes(subjectTh)) return { subjectEn, phrase: subjectEn };
  }
  return null;
}

export function enhanceImagePrompt(prompt) {
  const original = String(prompt || '').trim();
  const subject = imageSubjectPhrase(original);
  let translated = original;
  // แทนตัวเอกพร้อมสีก่อนคำทั่วไป แมวชมพูต้องเป็น pink cat ไม่ใช่ catชมพู
  for (const [subjectTh, subjectEn] of IMAGE_SUBJECTS_TH) {
    for (const [colorTh, colorEn] of IMAGE_COLORS_TH) {
      translated = translated
        .split(`${subjectTh}สี${colorTh}`).join(` ${colorEn} ${subjectEn} `)
        .split(`${subjectTh}${colorTh}`).join(` ${colorEn} ${subjectEn} `);
    }
  }
  for (const [re, en] of IMAGE_TH_EN) translated = translated.replace(re, ` ${en} `);
  // คำสีที่เหลือ (พื้นหลังชมพูอ่อน ฯลฯ) แปลตามหลังคำยาวก่อนคำสั้น
  for (const [colorTh, colorEn] of IMAGE_COLORS_TH) {
    translated = translated.split(`สี${colorTh}`).join(` ${colorEn} `).split(colorTh).join(` ${colorEn} `);
  }
  translated = translated.replace(/\s+/g, ' ').replace(/\s+([,.!?])/g, '$1').trim();

  const asksPerson = /ผู้หญิง|ผู้ชาย|คน|เด็ก|woman|man|person|girl|boy|human/i.test(original);
  const hints = [];
  if (subject && ['cat', 'dog'].includes(subject.subjectEn)) {
    hints.push(`a ${subject.subjectEn} is the only main subject, clearly visible in the center`);
  } else if (subject) {
    hints.push('main subject clearly visible in the center');
  }
  if (subject) hints.push('full subject centered in the frame with generous empty space around it');
  if (subject && IMAGE_ANIMALS_WITH_EARS.has(subject.subjectEn)) {
    hints.push('whole head and ears fully visible, nothing cropped at the edges');
  }
  if (!asksPerson) hints.push('no people, no woman, no man, no human figures');
  hints.push('exactly as described', 'no text', 'no watermark', 'no logo');

  const lead = subject ? `${subject.phrase}, ` : '';
  const hasThai = /[฀-๿]/.test(original);
  // เก็บคำสั่งเดิมของผู้ใช้ไว้ครบ ไม่ตัดทิ้งตอนแปล
  const keepOriginal = hasThai && translated !== original
    ? `, original request: "${original}"`
    : '';
  return `${lead}${translated}${keepOriginal}, ${hints.join(', ')}`;
}

// ตัวสร้างรูปจาก env: Cloudflare Workers AI -> OpenAI-compatible เดิม ->
// Pollinations (ไม่ใส่ key) เจ้าไหนพังลองเจ้าถัดไป ไม่มีเจ้าไหนพร้อมเลย
// คืน image_not_configured ชัด ๆ ไม่แกล้งสำเร็จ
export function createEnvImageGenerator(env = process.env, fetchImpl = globalThis.fetch) {
  return async function generateImage({ prompt, persona, width = 1024, height = 1024, seed } = {}) {
    const check = validateImagePrompt(prompt);
    if (!check.ok) return check;
    if (typeof fetchImpl !== 'function') {
      return { ok: false, code: 'image_not_configured', error: 'เซิร์ฟเวอร์นี้เรียกผู้ให้บริการสร้างรูปไม่ได้' };
    }
    const sizeW = normalizeImageSize(width);
    const sizeH = normalizeImageSize(height);
    const enhancedPrompt = enhanceImagePrompt(check.prompt);
    const providers = meovvAiImageProviders(env);
    const attempts = [];
    let anyReady = false;

    for (const provider of providers) {
      if (!provider.ready) continue;
      anyReady = true;
      try {
        if (provider.id === 'cloudflare') {
          const token = String(env.CLOUDFLARE_AI_TOKEN || env.CLOUDFLARE_API_TOKEN || '').trim();
          const accountId = String(env.CLOUDFLARE_ACCOUNT_ID || '').trim();
          const isFlux = /flux/i.test(provider.model);
          const res = await fetchImpl(
            `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${provider.model}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
              body: JSON.stringify(isFlux
                ? { prompt: enhancedPrompt, steps: 4 }
                : { prompt: enhancedPrompt, width: sizeW, height: sizeH }),
              signal: AbortSignal.timeout(90_000)
            }
          );
          if (!res.ok) { attempts.push({ provider: provider.id, status: res.status }); continue; }
          const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
          let buffer = null;
          if (contentType.includes('application/json')) {
            const json = await res.json().catch(() => null);
            const base64 = String(json?.result?.image || '');
            if (base64) buffer = Buffer.from(base64, 'base64');
          } else {
            buffer = await readRasterResponse(res);
          }
          const out = buffer && rasterResult(buffer, { provider: provider.id, model: provider.model, persona });
          if (out?.ok) return { ...out, attempts };
          if (out?.code === 'image_too_large') return out;
          attempts.push({ provider: provider.id, status: res.status, reason: 'not_raster' });
          continue;
        }

        if (provider.id === 'openai-compatible') {
          const baseUrl = String(env.MEOVV_AI_IMAGE_BASE_URL || '').trim().replace(/\/+$/, '');
          const url = /\/images\/generations$/i.test(baseUrl) ? baseUrl : `${baseUrl}/images/generations`;
          const res = await fetchImpl(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${String(env.MEOVV_AI_IMAGE_API_KEY || '').trim()}`
            },
            body: JSON.stringify({
              model: provider.model,
              prompt: enhancedPrompt,
              n: 1,
              size: `${sizeW}x${sizeH}`,
              response_format: 'b64_json'
            }),
            signal: AbortSignal.timeout(90_000)
          });
          const json = await res.json().catch(() => null);
          const first = json?.data?.[0] || {};
          if (!res.ok || (!first.b64_json && !first.url)) {
            attempts.push({ provider: provider.id, status: res.status });
            continue;
          }
          let buffer = first.b64_json ? Buffer.from(String(first.b64_json), 'base64') : null;
          if (!buffer && first.url) {
            // URL จากเจ้าต้องโหลดมาตรวจว่าเป็นภาพ raster จริงก่อนนับสำเร็จ
            const fetched = await fetchImpl(String(first.url), { signal: AbortSignal.timeout(30_000) });
            if (fetched.ok) buffer = await readRasterResponse(fetched);
          }
          const out = buffer && rasterResult(buffer, {
            provider: provider.id, model: provider.model, persona, revisedPrompt: first.revised_prompt
          });
          if (out?.ok) return { ...out, attempts };
          if (out?.code === 'image_too_large') return out;
          attempts.push({ provider: provider.id, status: res.status, reason: 'not_raster' });
          continue;
        }

        // Pollinations: GET ภาพตรง ๆ ไม่ต้องใช้ key ตรวจ raster ก่อนคืน
        const params = new URLSearchParams({
          width: String(sizeW),
          height: String(sizeH),
          model: provider.model,
          nologo: 'true',
          seed: String(Number.isFinite(Number(seed)) ? Math.abs(Math.floor(Number(seed))) : Math.floor(Math.random() * 1_000_000))
        });
        // เจ้าฟรีล้มเป็นครั้งคราว ลองซ้ำหนึ่งครั้งด้วย seed ใหม่ก่อนยอมแพ้
        let lastStatus = 0;
        for (let attempt = 0; attempt < 2; attempt++) {
          if (attempt > 0) params.set('seed', String(Math.floor(Math.random() * 1_000_000)));
          const res = await fetchImpl(
            `https://image.pollinations.ai/prompt/${encodeURIComponent(enhancedPrompt)}?${params}`,
            { signal: AbortSignal.timeout(90_000) }
          );
          lastStatus = res.status;
          if (!res.ok) { attempts.push({ provider: provider.id, status: res.status, attempt }); continue; }
          const buffer = await readRasterResponse(res);
          const out = buffer && rasterResult(buffer, { provider: provider.id, model: provider.model, persona });
          if (out?.ok) {
            return {
              ...out, attempts,
              watermarkPossible: true,
              watermarkNoteTh: 'รูปจาก API แจกฟรี Pollinations อาจมีลายน้ำ และสิทธิ์ใช้เชิงพาณิชย์ขึ้นกับโมเดลที่เลือก ตรวจเงื่อนไขของโมเดลก่อนนำไปขายหรือใช้เป็นสินค้า'
            };
          }
          if (out?.code === 'image_too_large') return out;
          attempts.push({ provider: provider.id, status: res.status, reason: 'not_raster', attempt });
        }
        void lastStatus;
      } catch (err) {
        attempts.push({
          provider: provider.id,
          status: 0,
          reason: err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'timeout' : 'fetch_failed'
        });
      }
    }

    if (!anyReady) {
      return {
        ok: false,
        code: 'image_not_configured',
        error: 'ระบบสร้างรูปของ meovv AI ยังไม่ได้เปิดใช้งานบนเซิร์ฟเวอร์นี้ เจ้าของตั้งค่า API สร้างรูปที่ตรวจสิทธิ์แล้วในที่เก็บลับก่อน ไม่มีการหักโควตา',
        attempts
      };
    }
    return {
      ok: false,
      code: 'image_failed',
      error: 'สร้างรูปไม่สำเร็จชั่วคราว ทุกเจ้าที่เปิดไว้ตอบไม่ได้ ลองใหม่อีกครั้งในอีกสักครู่ (ไม่มีการหักโควตา)',
      attempts
    };
  };
}

// deps:
//   db                          — node:sqlite (store.db) เปิดตาราง meovv_ai_*
//                                 ไม่มี db = โหมดบอทเดิม (ประวัติในหน่วยความจำ)
//   router                      — lib/aiRouter.js aiRouter (call/getStatus)
//   callAi(messages, opts)      — ทางเลือกแทน router (lib/ai.js callDeepSeek)
//   quotaManager                — lib/aiQuota.js โควตาโทเคน guild สำหรับบอท
//   imageGenerator({prompt,...})— ไม่ส่ง = createEnvImageGenerator(env)
//   env, fetchImpl, now, salt   — สำหรับเทสต์/ตั้งค่า
export function createMeovvAiService(deps = {}) {
  const env = deps.env || process.env;
  const db = deps.db || null;
  const router = deps.router || null;
  const callAi = typeof deps.callAi === 'function' ? deps.callAi : null;
  const quotaManager = deps.quotaManager || null;
  const imageGenerator = typeof deps.imageGenerator === 'function'
    ? deps.imageGenerator
    : createEnvImageGenerator(env, deps.fetchImpl);
  const now = typeof deps.now === 'function' ? deps.now : Date.now;
  const memory = new Map(); // บอท: `${discordUserId}:${personaId}` -> [{role, content}]
  const lastPersonaByUser = new Map();
  const memoryStore = deps.memoryStore || null;
  const webSearchImpl = typeof deps.webSearchImpl === 'function' ? deps.webSearchImpl : searchWeb;

  if (db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS meovv_ai_conversations (
        id TEXT PRIMARY KEY,
        identity TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        persona_id TEXT NOT NULL DEFAULT 'meovv',
        model_id TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_meovv_ai_conv_identity
        ON meovv_ai_conversations(identity, updated_at);
      CREATE TABLE IF NOT EXISTS meovv_ai_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL REFERENCES meovv_ai_conversations(id) ON DELETE CASCADE,
        identity TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        provider TEXT NOT NULL DEFAULT '',
        model TEXT NOT NULL DEFAULT '',
        persona_id TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_meovv_ai_msg_conv
        ON meovv_ai_messages(conversation_id, id);
      CREATE TABLE IF NOT EXISTS meovv_ai_memories (
        id TEXT PRIMARY KEY,
        identity TEXT NOT NULL,
        content TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'user',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_meovv_ai_mem_identity
        ON meovv_ai_memories(identity, created_at);
      CREATE TABLE IF NOT EXISTS meovv_ai_usage (
        identity TEXT NOT NULL,
        day_key TEXT NOT NULL,
        kind TEXT NOT NULL,
        used INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (identity, day_key, kind)
      );
    `);
  }

  const isoNow = () => new Date(now()).toISOString();

  function resolveCtx(input = {}) {
    // identity ที่ resolve แล้วจากชั้นเซิร์ฟเวอร์ภายในเท่านั้น (ไม่รับจาก client ตรง)
    if (input.identity && input.type
      && (/^discord:\d{15,22}$/.test(input.identity) || /^guest:[0-9a-f]{64}$/.test(input.identity))) {
      return {
        identity: input.identity,
        type: input.type === 'discord' ? 'discord' : 'guest',
        authenticated: input.type === 'discord',
        discordUserId: input.type === 'discord' ? input.identity.slice(8) : '',
        username: String(input.username || '').slice(0, 64)
      };
    }
    return resolveMeovvIdentity(input, deps.salt || env.MEOVV_AI_GUEST_SALT || env.SESSION_SECRET || '');
  }

  async function callModel(messages, opts) {
    if (router && typeof router.call === 'function') return router.call(messages, opts);
    if (callAi) return callAi(messages, opts);
    return null;
  }

  // --- โควตารายวัน นับเฉพาะสำเร็จ ---
  function quotaEntry(ctx, kind) {
    const { dayKey, resetAt } = meovvAiDayWindow(now());
    const limits = meovvAiQuotaLimits(env);
    const limit = limits[ctx.type === 'discord' ? 'member' : 'guest'][kind];
    let used = 0;
    if (db) {
      const row = db.prepare(
        'SELECT used FROM meovv_ai_usage WHERE identity = ? AND day_key = ? AND kind = ?'
      ).get(ctx.identity, dayKey, kind);
      used = Number(row?.used || 0);
    }
    return { kind, used, limit, remaining: Math.max(0, limit - used), resetAt, dayKey };
  }

  function quotaBundle(ctx) {
    const chat = quotaEntry(ctx, 'chat');
    const image = quotaEntry(ctx, 'image');
    // ฟิลด์แบนด้านบนสะท้อนโควตาแชท ให้ client อ่าน used/limit/remaining/resetAt ตรง ๆ
    return {
      chat,
      image,
      used: chat.used,
      limit: chat.limit,
      remaining: chat.remaining,
      resetAt: chat.resetAt,
      isGuest: ctx.type !== 'discord',
      planLabel: ctx.type === 'discord' ? 'สมาชิก' : 'แขก'
    };
  }

  function incrementUsage(ctx, kind, count = 1) {
    if (!db || count <= 0) return;
    const { dayKey } = meovvAiDayWindow(now());
    db.prepare(`
      INSERT INTO meovv_ai_usage (identity, day_key, kind, used, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(identity, day_key, kind)
      DO UPDATE SET used = used + excluded.used, updated_at = excluded.updated_at
    `).run(ctx.identity, dayKey, kind, count, isoNow());
  }

  // --- ความจำที่ผู้ใช้สั่งบันทึกเอง ---
  function listMemories(ctx) {
    if (!db) return [];
    return db.prepare(
      'SELECT id, content, source, created_at FROM meovv_ai_memories WHERE identity = ? ORDER BY created_at DESC, id DESC LIMIT ?'
    ).all(ctx.identity, MAX_MEMORIES_PER_IDENTITY)
      .map(row => ({ id: row.id, content: row.content, source: row.source, createdAt: row.created_at }));
  }

  function saveMemory(ctx, content, source = 'user') {
    const clean = String(content || '').trim().slice(0, MAX_MEMORY_CHARS);
    if (clean.length < 2) return { ok: false, code: 'empty_memory', error: 'พิมพ์สิ่งที่อยากให้จำอย่างน้อย 2 ตัวอักษร' };
    const existing = db.prepare(
      'SELECT id, content, source, created_at FROM meovv_ai_memories WHERE identity = ? AND content = ?'
    ).get(ctx.identity, clean);
    if (existing) {
      return { ok: true, deduped: true, memory: { id: existing.id, content: existing.content, source: existing.source, createdAt: existing.created_at } };
    }
    const count = db.prepare('SELECT COUNT(*) AS n FROM meovv_ai_memories WHERE identity = ?').get(ctx.identity);
    if (Number(count?.n || 0) >= MAX_MEMORIES_PER_IDENTITY) {
      return { ok: false, code: 'memory_full', error: `ความจำเต็มแล้ว (${MAX_MEMORIES_PER_IDENTITY} รายการ) ลบรายการเก่าก่อนบันทึกเพิ่ม` };
    }
    const memoryRow = { id: crypto.randomUUID(), content: clean, source, createdAt: isoNow() };
    db.prepare('INSERT INTO meovv_ai_memories (id, identity, content, source, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(memoryRow.id, ctx.identity, clean, source, memoryRow.createdAt);
    return { ok: true, memory: memoryRow };
  }

  // --- บทสนทนา (เจ้าของเท่านั้น คนอื่นเห็นเป็น 404 ไม่บอกว่ามีอยู่) ---
  function getOwnedConversation(ctx, conversationId) {
    if (!db || !conversationId) return null;
    return db.prepare(
      'SELECT * FROM meovv_ai_conversations WHERE id = ? AND identity = ?'
    ).get(String(conversationId), ctx.identity) || null;
  }

  function publicConversation(row, messageCount) {
    return {
      id: row.id,
      title: row.title,
      personaId: row.persona_id,
      modelId: row.model_id,
      ...(messageCount !== undefined ? { messageCount } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  function listConversations(ctx, limit = 20) {
    if (!db) return [];
    return db.prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM meovv_ai_messages m WHERE m.conversation_id = c.id) AS message_count
      FROM meovv_ai_conversations c WHERE c.identity = ?
      ORDER BY c.updated_at DESC LIMIT ?
    `).all(ctx.identity, Math.min(50, Math.max(1, limit)))
      .map(row => publicConversation(row, Number(row.message_count || 0)));
  }

  function conversationHistory(conversationId) {
    return db.prepare(
      'SELECT role, content FROM meovv_ai_messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?'
    ).all(conversationId, MAX_HISTORY_MESSAGES).reverse();
  }

  function persistExchange(ctx, { conversation, title, personaId, modelId, userContent, assistant }) {
    const ts = isoNow();
    let conversationId = conversation?.id || '';
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!conversationId) {
        conversationId = crypto.randomUUID();
        db.prepare(`
          INSERT INTO meovv_ai_conversations (id, identity, title, persona_id, model_id, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(conversationId, ctx.identity, String(title || '').slice(0, 60), personaId, modelId, ts, ts);
      } else {
        db.prepare('UPDATE meovv_ai_conversations SET persona_id = ?, model_id = ?, updated_at = ? WHERE id = ? AND identity = ?')
          .run(personaId, modelId, ts, conversationId, ctx.identity);
      }
      const insert = db.prepare(`
        INSERT INTO meovv_ai_messages (conversation_id, identity, role, content, provider, model, persona_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      insert.run(conversationId, ctx.identity, 'user', userContent, '', '', personaId, ts);
      insert.run(conversationId, ctx.identity, 'assistant', assistant.content,
        assistant.provider || '', assistant.model || '', personaId, ts);
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }
    return conversationId;
  }

  const fail = (status, code, error, extra = {}) => ({ status, body: { ok: false, code, error, ...extra } });
  const dbMissing = () => fail(503, 'db_not_configured', 'ฐานข้อมูล meovv AI ยังไม่พร้อมบนเซิร์ฟเวอร์นี้');

  // ================= เว็บ: /api/meovv-ai/* =================

  function catalog(input = {}) {
    const ctx = resolveCtx(input);
    return {
      status: 200,
      body: {
        ...buildMeovvAiCatalog(env),
        identityType: ctx.type,
        authenticated: ctx.authenticated,
        ...(db ? { quota: quotaBundle(ctx) } : {})
      }
    };
  }

  function me(input = {}) {
    if (!db) return dbMissing();
    const ctx = resolveCtx(input);
    return {
      status: 200,
      body: {
        ok: true,
        brand: MEOVV_AI_BRAND,
        identityType: ctx.type,
        // ไม่เปิด hash ของแขกออกไป client ไม่จำเป็นต้องใช้
        identity: ctx.type === 'discord' ? ctx.identity : 'guest',
        authenticated: ctx.authenticated,
        user: ctx.type === 'discord'
          ? { id: ctx.discordUserId, username: ctx.username || '' }
          : null,
        quota: quotaBundle(ctx),
        conversations: listConversations(ctx),
        memories: listMemories(ctx)
      }
    };
  }

  async function chatWeb(input = {}) {
    if (!db) return dbMissing();
    const ctx = resolveCtx(input);
    const message = String(input.message ?? input.prompt ?? '').trim();
    if (!message) return fail(400, 'empty_message', 'พิมพ์ข้อความก่อนส่งนะ');
    if (message.length > MAX_CHAT_CHARS) {
      return fail(400, 'message_too_long', `ข้อความยาวเกิน ${MAX_CHAT_CHARS.toLocaleString()} ตัวอักษร ตัดให้สั้นลงหน่อย`);
    }
    const persona = input.personaId || input.persona
      ? findPersona(input.personaId || input.persona)
      : resolvePersona();
    if (!persona) return fail(400, 'unknown_persona', 'ไม่รู้จัก persona นี้ เลือกจาก catalog อีกครั้ง');
    const model = input.modelId || input.model
      ? findModel(input.modelId || input.model, env)
      : findModel(MEOVV_AI_DEFAULT_CATALOG_MODEL, env);
    if (!model) return fail(400, 'unknown_model', 'ไม่รู้จักโมเดลนี้ เลือกจาก catalog อีกครั้ง');
    let compareModel = null;
    if (input.compareModelId) {
      compareModel = findModel(input.compareModelId, env);
      if (!compareModel) return fail(400, 'unknown_model', 'ไม่รู้จักโมเดลเทียบนี้ เลือกจาก catalog อีกครั้ง');
      if (compareModel.id === model.id) {
        return fail(400, 'compare_same_model', 'โมเดลเทียบต้องต่างจากโมเดลหลัก');
      }
    }
    let conversation = null;
    if (input.conversationId) {
      // รหัสบทสนทนาเก่าจากตอนเป็นแขก พอล็อกอินแล้วเจ้าของเปลี่ยน
      // ไม่ต้องพังทั้งแชท เริ่มบทสนทนาใหม่ให้เลย
      conversation = getOwnedConversation(ctx, input.conversationId);
    }

    // สั่งจำเอง: บันทึกความจำเสมอ ถ้าเป็นคำสั่งจำล้วน ๆ ตอบยืนยันเลย
    // ไม่เรียกโมเดลและไม่หักโควตา
    const explicitMemory = extractExplicitMemory(message);
    let memorySaved = null;
    if (explicitMemory) {
      const saved = saveMemory(ctx, explicitMemory, 'explicit');
      if (saved.ok) memorySaved = saved.memory;
      if (!compareModel) {
        const reply = saved.ok
          ? `จำไว้ให้แล้ว: ${explicitMemory} (ลบได้ในส่วนความจำของ meovv AI)`
          : saved.error;
        const conversationId = persistExchange(ctx, {
          conversation,
          title: message,
          personaId: persona.id,
          modelId: model.id,
          userContent: message,
          assistant: { content: reply, provider: 'meovv', model: 'memory' }
        });
        return {
          status: 200,
          body: {
            ok: true, brand: MEOVV_AI_BRAND, conversationId,
            personaId: persona.id, modelId: model.id,
            reply, provider: 'meovv', model: 'memory', tokensUsed: 0,
            memorySaved, quota: quotaBundle(ctx)
          }
        };
      }
    }

    const legs = compareModel ? [model, compareModel] : [model];
    const quotaBefore = quotaEntry(ctx, 'chat');
    if (quotaBefore.remaining < legs.length) {
      return fail(429, 'quota_exhausted',
        ctx.type === 'discord'
          ? `โควตาแชทวันนี้ใช้ครบแล้ว (${quotaBefore.used}/${quotaBefore.limit}) รีเซ็ตหลังเที่ยงคืนเวลาไทย`
          : `โควตาแชทแขกวันนี้ใช้ครบแล้ว (${quotaBefore.used}/${quotaBefore.limit}) ล็อกอิน Discord เพื่อรับโควตามากกว่า หรือรอรีเซ็ตหลังเที่ยงคืนเวลาไทย`,
        { quota: quotaBundle(ctx) });
    }
    if (!router && !callAi) {
      return fail(503, 'not_configured', `${MEOVV_AI_BRAND} ยังไม่ได้เชื่อมแกนโมเดลบนเซิร์ฟเวอร์นี้`, { quota: quotaBundle(ctx) });
    }

    const history = conversation ? conversationHistory(conversation.id) : [];
    // ความจำบนเซิร์ฟเวอร์ + ที่ผู้ใช้บันทึกเองในเครื่องแล้ว client ส่งมา
    // (จำกัดจำนวน/ความยาวใน buildChatMessages ไม่บันทึกฝั่งเซิร์ฟเวอร์เพิ่ม)
    const clientMemories = (Array.isArray(input.memory) ? input.memory : [])
      .map(item => ({ content: String(item?.content ?? item ?? '').trim().slice(0, 200) }))
      .filter(item => item.content);
    const serverMemories = listMemories(ctx);
    const seenMemory = new Set(serverMemories.map(m => m.content));
    const messages = buildChatMessages({
      persona,
      memories: [...serverMemories, ...clientMemories.filter(m => !seenMemory.has(m.content))],
      history,
      message
    });
    // โหมดค้นเว็บ/ค้นคว้าเชิงลึก: ค้นจริงก่อนเรียกโมเดล แนบแหล่งอ้างอิง
    // ค้นไม่สำเร็จบอกตรง ๆ ในคำตอบ ไม่แต่งแหล่ง
    let research = null;
    if (input.webSearch || input.deepResearch || input.mode === 'web' || input.mode === 'research') {
      research = await webSearchImpl(message, { deep: Boolean(input.deepResearch || input.mode === 'research') }).catch(() => null);
      if (research?.sources?.length) {
        messages.splice(1, 0, { role: 'system', content: researchPromptBlock(research.sources) });
      } else {
        messages.splice(1, 0, { role: 'system', content: 'ผู้ใช้ขอค้นเว็บแต่ค้นไม่สำเร็จหรือไม่มีผลลัพธ์ ต้องบอกตรง ๆ ว่าค้นเว็บไม่ได้ในรอบนี้และตอบจากความรู้เดิมโดยไม่แต่งแหล่งอ้างอิง' });
      }
    }

    const results = await Promise.all(legs.map(async (legModel) => {
      const result = await callModel(messages, {
        // ลองเจ้าของโมเดลก่อน พังแล้วค่อยลองเจ้าอื่นที่ใส่กุญแจไว้ทุกเจ้า
        // ไว้จริง (เช่นมีแค่ TOKENROUTER_API_KEY แชทเริ่มต้นก็ตอบได้ ไม่ล้มเพราะ
        // โมเดลหลักระบุเฉพาะเจ้าที่ยังไม่ตั้งค่า) คำตอบระบุเจ้า/โมเดลจริงเสมอ
        providers: legModel.providerOrder,
        ...(legModel.provider && legModel.providerModel
          ? { modelByProvider: { [legModel.provider]: legModel.providerModel } }
          : {}),
        temperature: legModel.temperature,
        maxTokens: legModel.maxTokens,
        userId: ctx.identity,
        purpose: 'meovv_ai_chat',
        // รอบแรกต้องมีตัวสำรองท้ายแถวได้ลองจริงในงบเวลาเดียวกับฝั่ง Discord
        timeoutMs: 12000,
        totalTimeoutMs: 50000,
        cache: false // ประวัติ/ความจำส่วนตัว ไม่ใช้แคชข้ามผู้ใช้หรือข้ามโมเดล
      }).catch(() => null);
      const content = String(result?.content || '').trim();
      return {
        modelId: legModel.id,
        label: legModel.label,
        requestedProvider: legModel.provider,
        requestedModel: legModel.providerModel,
        ok: Boolean(result?.ok && content),
        ...(result?.ok && content
          ? {
              reply: content,
              provider: String(result.provider || ''),
              model: String(result.model || ''),
              tokensUsed: Math.max(0, Math.round(Number(result.tokensUsed) || 0))
            }
          : {
              provider: '',
              model: '',
              tokensUsed: 0,
              code: result?.code || 'all_providers_failed',
              attempts: (result?.attempts || []).map(a => ({
                provider: a.provider || '', status: a.status ?? null,
                code: a.code || a.skipped || ''
              })),
              error: result?.reason || `${MEOVV_AI_BRAND} ตอบไม่ได้ชั่วคราว ลองใหม่อีกครั้งในอีกสักครู่`
            })
      };
    }));

    const succeeded = results.filter(r => r.ok);
    if (!succeeded.length) {
      const code = results[0]?.code || 'all_providers_failed';
      return fail(code === 'not_configured' ? 503 : 502, code,
        `${results[0]?.error || 'ตอบไม่ได้ชั่วคราว'} (ไม่มีการหักโควตา)`,
        { results, quota: quotaBundle(ctx), ...(memorySaved ? { memorySaved } : {}) });
    }

    // นับโควตาเฉพาะขาที่สำเร็จ (เทียบสำเร็จ 2 ขา = นับ 2) พร้อมบันทึกบทสนทนา
    const stored = results[0].ok ? results[0] : results[1];
    const conversationId = persistExchange(ctx, {
      conversation,
      title: message,
      personaId: persona.id,
      modelId: model.id,
      userContent: message,
      assistant: { content: stored.reply, provider: stored.provider, model: stored.model }
    });
    incrementUsage(ctx, 'chat', succeeded.length);

    return {
      status: 200,
      body: {
        ok: true,
        brand: MEOVV_AI_BRAND,
        conversationId,
        personaId: persona.id,
        modelId: model.id,
        reply: stored.reply,
        provider: stored.provider,
        model: stored.model,
        modelName: stored.label,
        tokensUsed: succeeded.reduce((sum, r) => sum + r.tokensUsed, 0),
        results,
        ...(compareModel ? { compare: results[1] } : {}),
        ...(memorySaved ? { memorySaved } : {}),
        ...(research ? { sources: research.sources || [], research: { ok: Boolean(research.ok), deep: Boolean(research.deep), reason: research.reason || '' } } : {}),
        quota: quotaBundle(ctx)
      }
    };
  }

  async function imageWeb(input = {}) {
    if (!db) return dbMissing();
    const ctx = resolveCtx(input);
    const check = validateImagePrompt(input.prompt);
    if (!check.ok) return fail(400, check.code, check.error, { quota: quotaBundle(ctx) });
    const width = normalizeImageSize(input.width);
    const height = normalizeImageSize(input.height);
    const quotaBefore = quotaEntry(ctx, 'image');
    if (quotaBefore.remaining < 1) {
      return fail(429, 'quota_exhausted',
        ctx.type === 'discord'
          ? `โควตาสร้างรูปวันนี้ใช้ครบแล้ว (${quotaBefore.used}/${quotaBefore.limit}) รีเซ็ตหลังเที่ยงคืนเวลาไทย`
          : `โควตาสร้างรูปแขกวันนี้ใช้ครบแล้ว (${quotaBefore.used}/${quotaBefore.limit}) ล็อกอิน Discord เพื่อรับโควตามากกว่า หรือรอรีเซ็ตหลังเที่ยงคืนเวลาไทย`,
        { quota: quotaBundle(ctx) });
    }

    let generated = null;
    try {
      generated = await imageGenerator({ prompt: check.prompt, width, height, seed: input.seed });
    } catch {
      generated = null;
    }

    // รับเฉพาะภาพ raster จริงที่เรนเดอร์ได้: data URL raster หรือ https URL
    // SVG ดิบ/HTML ไม่นับสำเร็จและไม่หักโควตา
    let dataUrl = '';
    let imageUrl = '';
    let mimeType = '';
    if (generated?.ok && generated.imageBase64) {
      const buffer = Buffer.from(String(generated.imageBase64), 'base64');
      mimeType = sniffRasterMime(buffer);
      if (mimeType && buffer.length <= MAX_IMAGE_BYTES) {
        dataUrl = `data:${mimeType};base64,${String(generated.imageBase64)}`;
        imageUrl = dataUrl;
      }
    } else if (generated?.ok && generated.dataUrl) {
      const match = String(generated.dataUrl).match(/^data:(image\/(?:png|jpeg|webp|gif));base64,/);
      if (match) { mimeType = match[1]; dataUrl = String(generated.dataUrl); imageUrl = dataUrl; }
    } else if (generated?.ok && /^https:\/\//i.test(String(generated.imageUrl || ''))) {
      imageUrl = String(generated.imageUrl);
      mimeType = String(generated.mimeType || '');
    }
    if (!imageUrl) {
      const code = generated?.code || 'image_failed';
      return fail(code === 'image_not_configured' ? 503 : 502, code,
        generated?.error || 'สร้างรูปไม่สำเร็จชั่วคราว ลองใหม่อีกครั้งในอีกสักครู่ (ไม่มีการหักโควตา)',
        { quota: quotaBundle(ctx), imageProviders: meovvAiImageProviders(env) });
    }

    incrementUsage(ctx, 'image', 1);
    return {
      status: 200,
      body: {
        ok: true,
        brand: MEOVV_AI_BRAND,
        prompt: check.prompt,
        reply: `สร้างรูปให้แล้ว: ${check.prompt}`,
        provider: String(generated.provider || ''),
        model: String(generated.model || ''),
        modelName: 'meovv AI Image',
        image: { dataUrl, url: imageUrl, mimeType, width, height },
        dataUrl,
        imageUrl,
        mimeType,
        width,
        height,
        quota: quotaBundle(ctx)
      }
    };
  }

  function getConversation(input = {}) {
    if (!db) return dbMissing();
    const ctx = resolveCtx(input);
    const conversation = getOwnedConversation(ctx, input.conversationId || input.id);
    if (!conversation) return fail(404, 'conversation_not_found', 'ไม่พบบทสนทนานี้');
    const messages = db.prepare(
      'SELECT id, role, content, provider, model, persona_id, created_at FROM meovv_ai_messages WHERE conversation_id = ? ORDER BY id ASC LIMIT 200'
    ).all(conversation.id).map(row => ({
      id: row.id, role: row.role, content: row.content,
      provider: row.provider, model: row.model,
      personaId: row.persona_id, createdAt: row.created_at
    }));
    return { status: 200, body: { ok: true, conversation: publicConversation(conversation, messages.length), messages } };
  }

  function deleteConversation(input = {}) {
    if (!db) return dbMissing();
    const ctx = resolveCtx(input);
    const conversation = getOwnedConversation(ctx, input.conversationId || input.id);
    if (!conversation) return fail(404, 'conversation_not_found', 'ไม่พบบทสนทนานี้');
    db.prepare('DELETE FROM meovv_ai_messages WHERE conversation_id = ?').run(conversation.id);
    db.prepare('DELETE FROM meovv_ai_conversations WHERE id = ? AND identity = ?').run(conversation.id, ctx.identity);
    return { status: 200, body: { ok: true, deleted: true, conversationId: conversation.id } };
  }

  function addMemory(input = {}) {
    if (!db) return dbMissing();
    const ctx = resolveCtx(input);
    const saved = saveMemory(ctx, input.content, 'user');
    if (!saved.ok) return fail(saved.code === 'memory_full' ? 409 : 400, saved.code, saved.error);
    return {
      status: saved.deduped ? 200 : 201,
      body: { ok: true, memory: saved.memory, memories: listMemories(ctx) }
    };
  }

  function deleteMemory(input = {}) {
    if (!db) return dbMissing();
    const ctx = resolveCtx(input);
    const info = db.prepare('DELETE FROM meovv_ai_memories WHERE id = ? AND identity = ?')
      .run(String(input.memoryId || input.id || ''), ctx.identity);
    if (!info.changes) return fail(404, 'memory_not_found', 'ไม่พบความจำนี้');
    return { status: 200, body: { ok: true, deleted: true, memories: listMemories(ctx) } };
  }

  function memories(input = {}) {
    if (!db) return dbMissing();
    const ctx = resolveCtx(input);
    return { status: 200, body: { ok: true, memories: listMemories(ctx) } };
  }

  function conversations(input = {}) {
    if (!db) return dbMissing();
    const ctx = resolveCtx(input);
    return { status: 200, body: { ok: true, conversations: listConversations(ctx, input.limit) } };
  }

  // ================= บอท Discord: /ai (identity เดียวกับเว็บ) =================

  function memoryKey(discordUserId, personaId) {
    return `${discordUserId}:${personaId}`;
  }

  async function readMemory(discordUserId, personaId) {
    if (!discordUserId) return [];
    const key = memoryKey(discordUserId, personaId);
    let turns = null;
    if (memoryStore) {
      try { turns = await memoryStore.get(key); } catch { turns = null; }
    }
    if (!Array.isArray(turns)) turns = memory.get(key) || [];
    return turns
      .filter(t => (t?.role === 'user' || t?.role === 'assistant') && String(t?.content || '').trim())
      .slice(-MAX_HISTORY_MESSAGES)
      .map(t => ({ role: t.role, content: String(t.content).slice(0, MAX_HISTORY_CHARS) }));
  }

  async function writeMemory(discordUserId, personaId, turns) {
    if (!discordUserId) return;
    const key = memoryKey(discordUserId, personaId);
    const trimmed = turns.slice(-MAX_HISTORY_MESSAGES);
    memory.set(key, trimmed);
    if (memoryStore) {
      try { await memoryStore.set(key, trimmed); } catch {}
    }
  }

  function quotaFor(guildId) {
    if (!quotaManager || !guildId) return null;
    try { return quotaManager.getQuota(guildId); } catch { return null; }
  }

  function checkGuildQuota(guildId) {
    if (!quotaManager || !guildId) return { allowed: true, quota: null };
    try { return quotaManager.checkQuota(guildId); } catch { return { allowed: true, quota: null }; }
  }

  function consumeGuildQuota(guildId, tokensUsed) {
    if (!quotaManager || !guildId || !(tokensUsed > 0)) return quotaFor(guildId);
    try { return quotaManager.consumeTokens(guildId, tokensUsed); } catch { return quotaFor(guildId); }
  }

  // โควตารายวันสมาชิกใช้ร่วมเว็บ↔บอทเมื่อมี db (server inject ตัวเดียวกัน)
  function botDailyCtx(discordUserId) {
    return db && discordUserId ? resolveCtx({ discordUserId }) : null;
  }

  async function chat(input = {}) {
    const discordUserId = cleanDiscordId(input.discordUserId);
    const guildId = cleanDiscordId(input.guildId);
    const prompt = String(input.prompt || '').trim().slice(0, MAX_PROMPT_CHARS);
    const persona = resolvePersona(input.persona || lastPersonaByUser.get(discordUserId));
    const model = resolveModel(input.model, env);
    if (!prompt) return { ok: false, code: 'empty_prompt', error: 'พิมพ์คำถามก่อนส่งนะ' };
    if (!router && !callAi) {
      return { ok: false, code: 'not_configured', error: `${MEOVV_AI_BRAND} ยังไม่ได้เชื่อมแกนโมเดลบนเซิร์ฟเวอร์นี้` };
    }

    const dailyCtx = botDailyCtx(discordUserId);
    if (dailyCtx && quotaEntry(dailyCtx, 'chat').remaining < 1) {
      const entry = quotaEntry(dailyCtx, 'chat');
      return {
        ok: false, code: 'quota_exhausted',
        error: `โควตาแชท meovv AI วันนี้ใช้ครบแล้ว (${entry.used}/${entry.limit}) รีเซ็ตหลังเที่ยงคืนเวลาไทย`,
        persona: publicPersona(persona), model: publicModel(model),
        quota: quotaFor(guildId), dailyQuota: quotaBundle(dailyCtx)
      };
    }

    const check = checkGuildQuota(guildId);
    if (!check.allowed) {
      return {
        ok: false,
        code: 'quota_exhausted',
        error: check.error || 'โควตา meovv AI ประจำเดือนของเซิร์ฟเวอร์นี้เต็มแล้ว อัปเกรดแพ็ก AI ได้ที่ /store',
        persona: publicPersona(persona),
        model: publicModel(model),
        quota: check.quota || null
      };
    }

    // สั่งจำผ่านบอทก็บันทึกความจำชุดเดียวกับเว็บ
    let memorySaved = null;
    const explicitMemory = extractExplicitMemory(prompt);
    if (dailyCtx && explicitMemory) {
      const saved = saveMemory(dailyCtx, explicitMemory, 'explicit');
      if (saved.ok) memorySaved = saved.memory;
    }

    const history = await readMemory(discordUserId, persona.id);
    const messages = buildChatMessages({
      persona,
      memories: dailyCtx ? listMemories(dailyCtx) : [],
      history,
      message: prompt
    });
    const maxTokens = Math.min(1200, Math.max(200, Number(check.quota?.maxOutputTokens) || model.maxTokens || 700));
    const result = await callModel(messages, {
      userId: discordUserId,
      guildId,
      maxTokens,
      temperature: model.temperature,
      purpose: 'meovv_ai_chat',
      // ลองตามลำดับโมเดลก่อน พังแล้วค่อยลองเจ้าอื่นที่ตั้งค่าไว้จริง
      // งบเวลารวมสั้นกว่าหน้าต่างรอของ Discord เสมอ ต่อเจ้าลองสั้น ๆ
      // หลายเจ้า เจ้าไหนช้าข้ามไปเจ้าถัดไป ไม่รอจนประตูปิดแล้วค่อยตอบ
      timeoutMs: 12000,
      totalTimeoutMs: 50000,
      providers: model.providerOrder,
      ...(model.provider && model.providerModel
        ? { modelByProvider: { [model.provider]: model.providerModel } }
        : {}),
      cache: false
    }).catch(err => ({
      ok: false,
      code: 'provider_error',
      reason: `${MEOVV_AI_BRAND} ตอบไม่ได้ชั่วคราว ลองใหม่อีกครั้งในอีกสักครู่ (ไม่มีการหักโควตา)`,
      adminReason: String(err?.message || err || 'provider_error').slice(0, 300)
    }));

    if (!result?.ok || !String(result.content || '').trim()) {
      return {
        ok: false,
        code: result?.code || 'all_providers_failed',
        error: result?.reason || `${MEOVV_AI_BRAND} ตอบไม่ได้ชั่วคราว ลองใหม่อีกครั้งในอีกสักครู่ (ไม่มีการหักโควตา)`,
        // สาเหตุจริงสำหรับแอดมินแยกจากข้อความผู้ใช้ เดิมถูกทิ้งหมด
        // เลยแยกไม่ออกว่ากุญแจใช้ไม่ได้ โควตาเต็ม หรือหมดเวลา
        ...(result?.adminReason ? { adminReason: String(result.adminReason).slice(0, 300) } : {}),
        ...(Array.isArray(result?.attempts) ? { attempts: result.attempts.slice(0, 8) } : {}),
        persona: publicPersona(persona),
        model: publicModel(model),
        quota: check.quota || quotaFor(guildId),
        ...(dailyCtx ? { dailyQuota: quotaBundle(dailyCtx) } : {})
      };
    }

    const content = String(result.content).trim();
    const tokensUsed = Math.max(0, Math.round(Number(result.tokensUsed) || 0));
    const quota = consumeGuildQuota(guildId, tokensUsed) || check.quota || null;
    if (dailyCtx) incrementUsage(dailyCtx, 'chat', 1);
    if (discordUserId) lastPersonaByUser.set(discordUserId, persona.id);
    await writeMemory(discordUserId, persona.id, [
      ...history,
      { role: 'user', content: prompt },
      { role: 'assistant', content: content.slice(0, MAX_PROMPT_CHARS) }
    ]);

    return {
      ok: true,
      brand: MEOVV_AI_BRAND,
      content,
      persona: publicPersona(persona),
      model: { ...publicModel(model), actual: String(result.model || ''), provider: String(result.provider || '') },
      tokensUsed,
      quota,
      ...(dailyCtx ? { dailyQuota: quotaBundle(dailyCtx) } : {}),
      ...(memorySaved ? { memorySaved } : {})
    };
  }

  async function image(input = {}) {
    const discordUserId = cleanDiscordId(input.discordUserId);
    const guildId = cleanDiscordId(input.guildId);
    const promptCheck = validateImagePrompt(input.prompt);
    const persona = resolvePersona(input.persona || lastPersonaByUser.get(discordUserId));
    if (!promptCheck.ok) return { ok: false, code: promptCheck.code, error: promptCheck.error };
    const prompt = promptCheck.prompt;

    const dailyCtx = botDailyCtx(discordUserId);
    if (dailyCtx && quotaEntry(dailyCtx, 'image').remaining < 1) {
      const entry = quotaEntry(dailyCtx, 'image');
      return {
        ok: false, code: 'quota_exhausted',
        error: `โควตาสร้างรูป meovv AI วันนี้ใช้ครบแล้ว (${entry.used}/${entry.limit}) รีเซ็ตหลังเที่ยงคืนเวลาไทย`,
        persona: publicPersona(persona), quota: quotaFor(guildId), dailyQuota: quotaBundle(dailyCtx)
      };
    }

    const check = checkGuildQuota(guildId);
    if (!check.allowed || (check.quota && check.quota.remainingTokens < MEOVV_AI_IMAGE_TOKEN_COST)) {
      return {
        ok: false,
        code: 'quota_exhausted',
        error: check.error
          || `โควตา meovv AI คงเหลือไม่พอสร้างรูป (ต้องใช้ ${MEOVV_AI_IMAGE_TOKEN_COST.toLocaleString()} โทเคน/รูป) อัปเกรดแพ็ก AI ได้ที่ /store`,
        persona: publicPersona(persona),
        quota: check.quota || null
      };
    }

    let generated = null;
    try {
      generated = await imageGenerator({
        prompt,
        persona,
        discordUserId,
        guildId,
        width: normalizeImageSize(input.width),
        height: normalizeImageSize(input.height)
      });
    } catch {
      generated = null;
    }
    if (!generated?.ok || (!generated.imageBase64 && !generated.imageUrl)) {
      return {
        ok: false,
        code: generated?.code || 'image_failed',
        error: generated?.error || 'สร้างรูปไม่สำเร็จชั่วคราว ลองใหม่อีกครั้งในอีกสักครู่ (ไม่มีการหักโควตา)',
        persona: publicPersona(persona),
        quota: check.quota || quotaFor(guildId),
        ...(dailyCtx ? { dailyQuota: quotaBundle(dailyCtx) } : {})
      };
    }
    if (generated.imageBase64 && String(generated.imageBase64).length > MAX_IMAGE_BASE64_CHARS) {
      return {
        ok: false,
        code: 'image_too_large',
        error: 'รูปที่สร้างมีขนาดใหญ่เกินส่งเข้า Discord ลองสร้างใหม่อีกครั้ง (ไม่มีการหักโควตา)',
        persona: publicPersona(persona),
        quota: check.quota || quotaFor(guildId)
      };
    }

    const quota = consumeGuildQuota(guildId, MEOVV_AI_IMAGE_TOKEN_COST) || check.quota || null;
    if (dailyCtx) incrementUsage(dailyCtx, 'image', 1);
    if (discordUserId) lastPersonaByUser.set(discordUserId, persona.id);
    return {
      ok: true,
      brand: MEOVV_AI_BRAND,
      prompt,
      persona: publicPersona(persona),
      provider: String(generated.provider || ''),
      model: String(generated.model || ''),
      ...(generated.imageBase64
        ? { imageBase64: String(generated.imageBase64), mimeType: String(generated.mimeType || 'image/png') }
        : {}),
      ...(generated.imageUrl ? { imageUrl: String(generated.imageUrl) } : {}),
      ...(generated.dataUrl ? { dataUrl: String(generated.dataUrl) } : {}),
      revisedPrompt: String(generated.revisedPrompt || '').slice(0, 500),
      tokensUsed: MEOVV_AI_IMAGE_TOKEN_COST,
      quota,
      ...(dailyCtx ? { dailyQuota: quotaBundle(dailyCtx) } : {})
    };
  }

  function quota(input = {}) {
    const discordUserId = cleanDiscordId(input.discordUserId);
    const guildId = cleanDiscordId(input.guildId);
    const persona = resolvePersona(input.persona || lastPersonaByUser.get(discordUserId));
    const check = checkGuildQuota(guildId);
    const dailyCtx = botDailyCtx(discordUserId);
    return {
      ok: true,
      brand: MEOVV_AI_BRAND,
      persona: publicPersona(persona),
      personas: MEOVV_AI_PERSONAS.map(publicPersona),
      models: MEOVV_AI_MODELS.map(publicModel),
      catalogModelCount: CATALOG_DEFS.length,
      imageTokenCost: MEOVV_AI_IMAGE_TOKEN_COST,
      allowed: check.allowed !== false,
      quota: check.quota || quotaFor(guildId),
      ...(dailyCtx ? { dailyQuota: quotaBundle(dailyCtx) } : {}),
      commercialGate: meovvAiCommercialGate(env),
      imageProviders: meovvAiImageProviders(env)
    };
  }

  return {
    // บอท Discord
    chat,
    image,
    quota,
    // เว็บ /api/meovv-ai/*
    catalog,
    me,
    chatWeb,
    imageWeb,
    conversations,
    getConversation,
    deleteConversation,
    memories,
    addMemory,
    deleteMemory,
    // ช่วยเทสต์/งานดูแล
    _resolveCtx: resolveCtx,
    _quotaBundle: (input) => quotaBundle(resolveCtx(input))
  };
}
