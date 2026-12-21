// AI router: สลับเจ้าฟรีหลายเจ้าอัตโนมัติ แล้วค่อยตกไปเจ้าจ่ายถูกสำรอง
//
// ลำดับการทำงานต่อคำขอ:
//   1) กันเรื่องเงิน/สลิป: ไม่ส่งให้ LLM ตัดสินเด็ดขาด (คืนเครดิตทันที)
//   2) แคชคำตอบสั้น ๆ (TTL สั้น) — hit แล้วไม่คิดโทเคน
//   3) เช็กงบโทเคนต่อผู้ใช้/ต่อ guild (จองงบไว้ก่อนเรียก)
//   4) ลองเจ้าตาม AI_PROVIDER_ORDER ข้ามเจ้าที่ circuit breaker เปิดอยู่
//      เจอ 429 / โควตาหมด / timeout / 5xx / คำตอบว่าง -> เจ้าถัดไป
//   5) ทุกเจ้าใช้ไม่ได้ -> ปฏิเสธอย่างสุภาพ คืนเครดิตที่จองไว้ (tokensUsed = 0
//      ผู้เรียกจึงไม่หักโควตา และถ้าจ่ายเครดิตล่วงหน้ามาจะได้ refundCredits คืน)
//
// ตั้งค่าทั้งหมดผ่าน env ไม่มี key hardcode ในโค้ด:
//   AI_PROVIDER_ORDER=gemini,groq,openrouter,zai,cloudflare,tokenrouter,paid
//   ZAI_API_KEY / ZAI_MODEL (GLM Flash ฟรี เงื่อนไขเชิงพาณิชย์ไม่ห้าม โควตาไม่ประกาศ)
//   GEMINI_API_KEY / GEMINI_MODEL
//   GROQ_API_KEY / GROQ_MODEL
//   OPENROUTER_API_KEY / OPENROUTER_MODEL (โมเดล :free)
//   CLOUDFLARE_AI_TOKEN + CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_AI_MODEL
//   TOKENROUTER_API_KEY / TOKENROUTER_BASE_URL / TOKENROUTER_MODEL (เดิม)
//   AI_PAID_API_KEY / AI_PAID_BASE_URL / AI_PAID_MODEL (OpenAI-compatible เจ้าจ่ายถูก)
//   AI_TIMEOUT_MS, AI_TOTAL_TIMEOUT_MS, AI_CACHE_TTL_MS,
//   AI_CIRCUIT_FAILURE_THRESHOLD, AI_CIRCUIT_COOLDOWN_MS,
//   AI_USER_DAILY_TOKEN_BUDGET, AI_GUILD_DAILY_TOKEN_BUDGET (0 = ไม่จำกัด)

import { createHash } from 'node:crypto';

const PROVIDER_DEFAULTS = {
  gemini: { kind: 'gemini', model: 'gemini-2.5-flash' },
  groq: {
    kind: 'openai',
    model: 'llama-3.3-70b-versatile',
    baseUrl: 'https://api.groq.com/openai/v1'
  },
  openrouter: {
    kind: 'openai',
    model: 'meta-llama/llama-3.3-70b-instruct:free',
    baseUrl: 'https://openrouter.ai/api/v1'
  },
  cloudflare: { kind: 'cloudflare', model: '@cf/meta/llama-3.1-8b-instruct' },
  // Z.ai GLM Flash: priced Free on the international platform (checked
  // Dec 2026); commercial use not restricted in terms, rate limits are
  // unpublished so the circuit breaker handles 429s. Never send secrets.
  zai: {
    kind: 'openai',
    model: 'glm-4.7-flash',
    baseUrl: 'https://api.z.ai/api/paas/v4/chat/completions'
  },
  tokenrouter: {
    kind: 'openai',
    model: 'deepseek/deepseek-v4.1-flash-1017-free',
    baseUrl: 'https://api.tokenrouter.com/v1'
  },
  // เจ้าฟรีไม่ต้องใช้กุญแจ ใช้สำรองเมื่อเจ้าที่ตั้งกุญแจไว้ล้มหมด
  // Kilo Gateway: โมเดล :free ใช้แบบไม่ล็อกอินได้ เพดานราว 200 ครั้ง/ชม./IP
  // ข้อควรระวัง: โมเดลฟรีของ Kilo อาจเก็บข้อความไปฝึกโมเดล จึงใช้เป็นตัวสำรอง
  // ท้ายแถวเท่านั้น ไม่ส่งข้อมูลลับผ่านทางนี้
  kilo: {
    kind: 'openai',
    model: 'kilo-auto/free',
    baseUrl: 'https://ai-gateway.kilo.ai/api/v1'
  },
  // OVHcloud AI Endpoints: ไม่ใช้กุญแจได้ 2 ครั้ง/นาที/IP/โมเดล
  // สลับหลายโมเดลในโค้ดเพื่อไม่ชนเพดานตัวเดียวง่าย ๆ
  ovh: {
    kind: 'openai',
    model: 'gpt-oss-20b',
    baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1'
  },
  // Pollinations ปิดทางไม่ใช้กุญแจไปแล้ว (ปลายทางเดิมตอบ 400 ทุกโมเดล
  // ตั้งแต่กลาง ธ.ค. 2026) เหลือไว้เฉพาะเมื่อแอดมินเปิดเองด้วย env
  pollinations: {
    kind: 'openai',
    model: 'openai-fast',
    baseUrl: 'https://text.pollinations.ai/openai'
  },
  paid: { kind: 'openai', model: '', baseUrl: '' }
};

export const AI_PROVIDER_NAMES = Object.keys(PROVIDER_DEFAULTS);
const DEFAULT_ORDER = ['gemini', 'groq', 'openrouter', 'zai', 'cloudflare', 'tokenrouter', 'kilo', 'ovh', 'pollinations', 'paid'];

function envInt(env, name, fallback) {
  const n = Number(env?.[name]);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

function clean(value) {
  return String(value || '').trim();
}

function resolveCompletionsUrl(rawBase) {
  const base = clean(rawBase).replace(/\/+$/, '');
  if (!base) return '';
  if (/\/chat\/completions$/i.test(base)) return base;
  if (/\/openai$/i.test(base)) return base;
  if (/\/v1$/i.test(base)) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}

// อ่าน config จาก env ทุกครั้งที่เรียก (เทสต์/หมุน key ไม่ต้อง restart state)
// คืนเฉพาะเจ้าที่ตั้งค่าครบ เรียงตาม AI_PROVIDER_ORDER
export function resolveProviders(env = process.env) {
  const orderRaw = clean(env.AI_PROVIDER_ORDER).toLowerCase();
  // ลำดับเจ้าหลักตาม AI_PROVIDER_ORDER แต่เจ้าฟรีไม่ใช้กุญแจ kilo/ovh
  // ต่อท้ายแถวเสมอ เจ้าหลักปฏิเสธกุญแจแล้วคำขอแรกต้องไม่จบเลย
  // ปิดรายเจ้าได้ด้วย MEOVV_AI_TEXT_KILO=0 / MEOVV_AI_TEXT_OVH=0 เท่านั้น
  const requested = orderRaw
    ? orderRaw.split(',').map(s => s.trim()).filter(s => PROVIDER_DEFAULTS[s])
    : DEFAULT_ORDER;
  const order = [...new Set([...requested, 'kilo', 'ovh'])];

  const defs = {
    gemini: {
      apiKey: clean(env.GEMINI_API_KEY || env.GOOGLE_AI_API_KEY),
      model: clean(env.GEMINI_MODEL) || PROVIDER_DEFAULTS.gemini.model
    },
    groq: {
      apiKey: clean(env.GROQ_API_KEY),
      model: clean(env.GROQ_MODEL) || PROVIDER_DEFAULTS.groq.model,
      baseUrl: clean(env.GROQ_BASE_URL) || PROVIDER_DEFAULTS.groq.baseUrl
    },
    openrouter: {
      apiKey: clean(env.OPENROUTER_API_KEY),
      model: clean(env.OPENROUTER_MODEL) || PROVIDER_DEFAULTS.openrouter.model,
      baseUrl: clean(env.OPENROUTER_BASE_URL) || PROVIDER_DEFAULTS.openrouter.baseUrl,
      referer: clean(env.OPENROUTER_HTTP_REFERER || env.APP_URL || env.WEB_URL),
      title: clean(env.OPENROUTER_APP_TITLE) || 'meovvverse'
    },
    cloudflare: {
      apiKey: clean(env.CLOUDFLARE_AI_TOKEN || env.CLOUDFLARE_API_TOKEN),
      accountId: clean(env.CLOUDFLARE_ACCOUNT_ID),
      model: clean(env.CLOUDFLARE_AI_MODEL) || PROVIDER_DEFAULTS.cloudflare.model
    },
    zai: {
      apiKey: clean(env.ZAI_API_KEY || env.Z_AI_API_KEY),
      model: clean(env.ZAI_MODEL) || PROVIDER_DEFAULTS.zai.model,
      baseUrl: clean(env.ZAI_BASE_URL) || PROVIDER_DEFAULTS.zai.baseUrl
    },
    tokenrouter: {
      apiKey: clean(env.TOKENROUTER_API_KEY),
      model: clean(env.TOKENROUTER_MODEL) || PROVIDER_DEFAULTS.tokenrouter.model,
      baseUrl: clean(env.TOKENROUTER_BASE_URL) || PROVIDER_DEFAULTS.tokenrouter.baseUrl
    },
    kilo: {
      apiKey: clean(env.KILO_API_KEY) || 'anonymous',
      model: clean(env.KILO_MODEL) || PROVIDER_DEFAULTS.kilo.model,
      baseUrl: clean(env.KILO_BASE_URL) || PROVIDER_DEFAULTS.kilo.baseUrl,
      timeoutMs: 20_000
    },
    ovh: {
      apiKey: clean(env.OVH_AI_API_KEY) || 'anonymous',
      model: clean(env.OVH_MODEL) || PROVIDER_DEFAULTS.ovh.model,
      baseUrl: clean(env.OVH_BASE_URL) || PROVIDER_DEFAULTS.ovh.baseUrl,
      timeoutMs: 20_000
    },
    pollinations: {
      apiKey: 'anonymous',
      model: clean(env.MEOVV_AI_TEXT_POLLINATIONS_MODEL) || PROVIDER_DEFAULTS.pollinations.model,
      baseUrl: PROVIDER_DEFAULTS.pollinations.baseUrl,
      timeoutMs: 25_000
    },
    paid: {
      apiKey: clean(env.AI_PAID_API_KEY),
      model: clean(env.AI_PAID_MODEL),
      baseUrl: clean(env.AI_PAID_BASE_URL)
    }
  };

  return order
    .map(name => ({ name, kind: PROVIDER_DEFAULTS[name].kind, ...defs[name] }))
    .filter(p => {
      // เจ้าฟรีไม่ใช้กุญแจปิดได้รายเจ้าด้วย env ของตัวเอง
      const freeOff = { kilo: 'MEOVV_AI_TEXT_KILO', ovh: 'MEOVV_AI_TEXT_OVH' };
      if (freeOff[p.name]
        && ['0', 'false', 'off', 'no'].includes(clean(env[freeOff[p.name]]).toLowerCase())) return false;
      // Pollinations ต้องเปิดเองชัด ๆ เพราะทางไม่ใช้กุญแจเดิมใช้ไม่ได้แล้ว
      if (p.name === 'pollinations'
        && !['1', 'true', 'on', 'yes'].includes(clean(env.MEOVV_AI_TEXT_POLLINATIONS).toLowerCase())) return false;
      if (!p.apiKey || !p.model) return false;
      if (p.kind === 'cloudflare' && !p.accountId) return false;
      if (p.kind === 'openai' && !p.baseUrl) return false;
      return true;
    });
}

// ห้ามใช้ LLM ตัดสินเรื่องเงิน/สลิป: จับเฉพาะคำขอให้ "ตัดสิน/อนุมัติ/ตรวจสลิป"
// ไม่จับคำถามทั่วไปเรื่องวิธีโอนหรือราคา (แชทร้านยังตอบได้ปกติ)
const MONEY_DECISION_RE = /(ตรวจ|เช็ก|เช็ค|ยืนยัน|อนุมัติ|ตัดสิน|verify|approve|validate|confirm)[^\n]{0,40}(สลิป|ยอดโอน|การโอน|การชำระ|ชำระเงิน|payment|slip|transfer)|(สลิป|slip)[^\n]{0,40}(จริง|ปลอม|ผ่าน|ถูกต้อง|ใช้ได้|valid|fake|real|ok\b)|อนุมัติ(ออเดอร์|คำสั่งซื้อ|order)/i;
const MONEY_PURPOSES = new Set(['slip', 'slip_verify', 'payment', 'payment_verify', 'money', 'refund_decision', 'order_approve']);

export function isMoneyDecisionRequest(messages, purpose = '') {
  if (MONEY_PURPOSES.has(clean(purpose).toLowerCase())) return true;
  const userText = (Array.isArray(messages) ? messages : [])
    .filter(m => m?.role === 'user')
    .map(m => String(m?.content || ''))
    .join('\n');
  return MONEY_DECISION_RE.test(userText);
}

function estimateTokens(messages, content = '') {
  const chars = (Array.isArray(messages) ? messages : [])
    .reduce((acc, m) => acc + String(m?.content || '').length, 0) + String(content).length;
  return Math.max(10, Math.ceil(chars / 3));
}

function cacheKey(messages, temperature, maxTokens, routeKey = '') {
  return createHash('sha256')
    .update(JSON.stringify({ messages, temperature, maxTokens, routeKey }))
    .digest('hex');
}

// opts.providerOrder / opts.providers / opts.modelByProvider -> คีย์แยกแคช
// กันคำตอบของโมเดลหนึ่งถูกเสิร์ฟแทนอีกโมเดลเมื่อ prompt เหมือนกัน (เช่นแชทเทียบ 2 โมเดล)
function routeCacheKey(opts = {}) {
  const order = (Array.isArray(opts.providerOrder) ? opts.providerOrder
    : Array.isArray(opts.providers) ? opts.providers : [])
    .map(name => String(name || '').trim().toLowerCase()).filter(Boolean);
  const models = opts.modelByProvider && typeof opts.modelByProvider === 'object'
    ? Object.entries(opts.modelByProvider)
      .map(([name, model]) => [String(name).trim().toLowerCase(), String(model || '').trim()])
      .filter(([, model]) => model)
      .sort(([a], [b]) => a.localeCompare(b))
    : [];
  return order.length || models.length ? JSON.stringify({ order, models }) : '';
}

function parseRetryAfterMs(res, nowMs) {
  const raw = res?.headers?.get?.('retry-after');
  if (!raw) return 0;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, 10 * 60 * 1000);
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, Math.min(at - nowMs, 10 * 60 * 1000)) : 0;
}

// --- รูปแบบคำขอ/คำตอบของแต่ละเจ้า ---

function buildRequest(provider, messages, { temperature, maxTokens }) {
  if (provider.kind === 'gemini') {
    const system = messages.filter(m => m.role === 'system').map(m => String(m.content || '')).join('\n');
    const contents = messages
      .filter(m => m.role !== 'system')
      .map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: String(m.content || '') }]
      }));
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(provider.model)}:generateContent`,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': provider.apiKey },
      body: {
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: contents.length ? contents : [{ role: 'user', parts: [{ text: '' }] }],
        generationConfig: { temperature, maxOutputTokens: maxTokens }
      }
    };
  }
  if (provider.kind === 'cloudflare') {
    return {
      url: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(provider.accountId)}/ai/run/${provider.model}`,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${provider.apiKey}` },
      body: { messages, max_tokens: maxTokens, temperature }
    };
  }
  // OpenAI-compatible: Groq / OpenRouter / TokenRouter / เจ้าจ่ายทั่วไป
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${provider.apiKey}` };
  if (provider.name === 'openrouter') {
    if (provider.referer) headers['HTTP-Referer'] = provider.referer;
    if (provider.title) headers['X-Title'] = provider.title;
  }
  return {
    url: resolveCompletionsUrl(provider.baseUrl),
    headers,
    body: { model: provider.model, messages, temperature, max_tokens: maxTokens }
  };
}

function extractContent(provider, data) {
  if (provider.kind === 'gemini') {
    const parts = data?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return '';
    return parts.map(p => String(p?.text || '')).join('').trim();
  }
  if (provider.kind === 'cloudflare') {
    const r = data?.result;
    if (typeof r?.response === 'string') return r.response.trim();
    // โมเดลบางตัวตอบเป็น OpenAI-compatible อยู่ใต้ result
    return String(r?.choices?.[0]?.message?.content || '').trim();
  }
  const message = data?.choices?.[0]?.message || {};
  if (Array.isArray(message.content)) {
    const joined = message.content.map(part => String(part?.text || part?.content || '')).join('').trim();
    if (joined) return joined;
  }
  // โมเดลสายคิดบางตัวใส่คำตอบไว้ช่อง reasoning เมื่อ content ว่าง
  return String(message.content || message.reasoning_content || '').trim();
}

function extractTokens(provider, data, messages, content) {
  const reported = provider.kind === 'gemini'
    ? Number(data?.usageMetadata?.totalTokenCount || 0)
    : Number(data?.usage?.total_tokens || data?.result?.usage?.total_tokens || 0);
  return reported > 0 ? reported : estimateTokens(messages, content);
}

function extractError(provider, data, status) {
  const msg = data?.error?.message
    || (Array.isArray(data?.errors) ? data.errors[0]?.message : '')
    || data?.message;
  return clean(msg) || `${provider.name} HTTP ${status}`;
}

const TOKENROUTER_FREE_MODELS = [
  'deepseek/deepseek-v4.1-flash-1214-free',
  'deepseek/deepseek-v4.1-flash-1017-free',
  'z-ai/glm-5.3-flash-free'
];

function attemptCode(status, reason = '') {
  if (status === 401 || status === 403) return 'provider_auth';
  if (status === 429 || status === 402) return 'provider_rate_limit';
  if (status === 404 || status === 400) return 'provider_model';
  if (status >= 500) return 'provider_unavailable';
  if (/timeout/i.test(reason)) return 'provider_timeout';
  if (status === 200) return 'provider_empty';
  return 'provider_failed';
}

// ชื่อตัวแปรที่แอดมินต้องตรวจเมื่อเจ้าปฏิเสธกุญแจ บอกเฉพาะชื่อ ไม่เปิดค่า
const PROVIDER_ENV_NAMES = {
  gemini: 'GEMINI_API_KEY',
  groq: 'GROQ_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  zai: 'ZAI_API_KEY',
  cloudflare: 'CLOUDFLARE_AI_TOKEN + CLOUDFLARE_ACCOUNT_ID',
  tokenrouter: 'TOKENROUTER_API_KEY',
  paid: 'AI_PAID_API_KEY'
};

function failureSummary(attempts) {
  const codes = attempts.map(a => a.code).filter(Boolean);
  const tried = attempts.map(a => a.provider).filter(Boolean);
  const triedText = '';
  const adminDetail = tried.length ? ` ลองแล้ว: ${[...new Set(tried)].join(', ')}` : '';
  // เจ้าหลักปฏิเสธกุญแจ ถึงตัวสำรองจะล้มด้วยเหตุอื่นก็ต้องบอกชื่อตัวแปร
  // ที่ต้องตรวจ ไม่งั้นแอดมินไม่รู้ว่าต้องแก้อะไร
  const authProviders = [...new Set(attempts.filter(a => a.code === 'provider_auth').map(a => a.provider))];
  if (authProviders.length) {
    const names = authProviders.map(n => PROVIDER_ENV_NAMES[n]).filter(Boolean);
    const check = names.length ? names.join(' / ') : 'กุญแจ AI ที่ตั้งไว้';
    return { code: 'provider_auth', reason: 'ตอนนี้ AI ตอบไม่ได้ชั่วคราว ลองใหม่อีกครั้งในอีกสักครู่ ไม่มีการหักโควตา', adminReason: `กุญแจ AI ใช้ไม่ได้ เจ้าปฏิเสธการยืนยันตัวตน แอดมินตรวจ ${check} ใน AI Studio Secrets ว่าค่าถูกและยังไม่หมดอายุ หรือตั้ง GEMINI_API_KEY / GROQ_API_KEY เพิ่ม แล้วเผยแพร่ใหม่${adminDetail} ไม่มีการหักโควตา` };
  }
  if (codes.includes('provider_model')) {
    const modelProviders = [...new Set(attempts.filter(a => a.code === 'provider_model').map(a => a.provider))];
    const hint = modelProviders.includes('tokenrouter')
      ? ' แอดมินตรวจ TOKENROUTER_MODEL ให้เป็นรุ่นฟรีที่เจ้ารองรับ หรือปล่อยว่างใช้ค่าเริ่มต้น'
      : '';
    return { code: 'provider_model', reason: 'ตอนนี้ AI ตอบไม่ได้ชั่วคราว ลองใหม่อีกครั้งในอีกสักครู่ ไม่มีการหักโควตา', adminReason: `ชื่อโมเดลที่ตั้งไว้ใช้ไม่ได้${hint}${adminDetail} ไม่มีการหักโควตา` };
  }
  if (codes.length && codes.every(c => c === 'provider_rate_limit' || c === 'provider_circuit_open')) {
    return { code: 'provider_rate_limit', reason: 'ตอนนี้คนใช้ AI เยอะ รอสักครู่แล้วลองใหม่ ไม่มีการหักโควตา', adminReason: `เจ้า AI ชนเพดานฟรีชั่วคราว แอดมินตั้งกุญแจเจ้าเพิ่ม${adminDetail} ไม่มีการหักโควตา` };
  }
  if (codes.length && codes.every(c => c === 'provider_timeout' || c === 'provider_total_timeout')) {
    return { code: 'provider_timeout', reason: 'AI ตอบช้าเกินไป ลองใหม่อีกครั้ง ไม่มีการหักโควตา', adminReason: `เจ้า AI ตอบช้าเกินเวลาที่กำหนด${adminDetail} ไม่มีการหักโควตา` };
  }
  return { code: 'all_providers_failed', reason: 'ตอนนี้ AI ตอบไม่ได้ชั่วคราว ลองใหม่อีกครั้งในอีกสักครู่ ไม่มีการหักโควตา', adminReason: `AI ทุกเจ้าใช้งานไม่ได้ชั่วคราว${adminDetail} เครดิตที่จองไว้คืนให้แล้ว` };
}

export function createAiRouter({ env, fetchImpl, now = Date.now } = {}) {
  const getEnv = () => env || process.env;
  const doFetch = fetchImpl || ((...args) => fetch(...args));

  const cache = new Map(); // key -> { content, model, provider, expiresAt }
  const breakers = new Map(); // name -> { failures, openUntil }
  const budgets = new Map(); // "user:<id>" | "guild:<id>" -> { day, used, reserved }

  function breakerState(name) {
    if (!breakers.has(name)) breakers.set(name, { failures: 0, openUntil: 0 });
    return breakers.get(name);
  }

  function recordSuccess(name) {
    const b = breakerState(name);
    b.failures = 0;
    b.openUntil = 0;
  }

  function recordFailure(name, { status = 0, retryAfterMs = 0 } = {}) {
    const e = getEnv();
    const threshold = Math.max(1, envInt(e, 'AI_CIRCUIT_FAILURE_THRESHOLD', 3));
    const cooldown = envInt(e, 'AI_CIRCUIT_COOLDOWN_MS', 60_000);
    const b = breakerState(name);
    b.failures += 1;
    // 429 = โควตาหมด/ชนลิมิต พักเจ้านี้ทันทีตาม Retry-After (หรือ cooldown ปกติ)
    if (status === 429) {
      b.openUntil = now() + Math.max(retryAfterMs, cooldown);
    } else if (b.failures >= threshold) {
      b.openUntil = now() + cooldown;
    }
  }

  function dayKey(nowMs) {
    // ตัดวันตามเวลาไทย (UTC+7) ให้ตรงกับรอบวันของผู้ใช้
    return new Date(nowMs + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }

  function budgetEntry(scope, id) {
    const key = `${scope}:${id}`;
    const today = dayKey(now());
    let entry = budgets.get(key);
    if (!entry || entry.day !== today) {
      entry = { day: today, used: 0, reserved: 0 };
      budgets.set(key, entry);
    }
    return entry;
  }

  // คืน { ok, commit(actual), refund() } — จองงบก่อนเรียก ใช้จริงเท่าไรหักเท่านั้น
  function reserveBudget({ userId, guildId, estimate }) {
    const e = getEnv();
    const limits = [
      { scope: 'user', id: clean(userId), limit: envInt(e, 'AI_USER_DAILY_TOKEN_BUDGET', 50_000) },
      { scope: 'guild', id: clean(guildId), limit: envInt(e, 'AI_GUILD_DAILY_TOKEN_BUDGET', 0) }
    ].filter(x => x.id && x.limit > 0);

    const entries = limits.map(x => ({ ...x, entry: budgetEntry(x.scope, x.id) }));
    for (const { scope, limit, entry } of entries) {
      if (entry.used + entry.reserved + estimate > limit) {
        return {
          ok: false,
          scope,
          limit,
          used: entry.used + entry.reserved,
          remaining: Math.max(0, limit - entry.used - entry.reserved)
        };
      }
    }
    for (const { entry } of entries) entry.reserved += estimate;
    let settled = false;
    return {
      ok: true,
      commit(actualTokens) {
        if (settled) return;
        settled = true;
        for (const { entry } of entries) {
          entry.reserved = Math.max(0, entry.reserved - estimate);
          entry.used += Math.max(0, Math.round(actualTokens) || 0);
        }
      },
      refund() {
        if (settled) return;
        settled = true;
        for (const { entry } of entries) {
          entry.reserved = Math.max(0, entry.reserved - estimate);
        }
      }
    };
  }

  function getStatus() {
    const providers = resolveProviders(getEnv());
    return {
      configured: providers.length > 0,
      providers: providers.map(p => ({
        name: p.name,
        model: p.model,
        circuitOpen: breakerState(p.name).openUntil > now()
      })),
      model: providers[0]?.model || ''
    };
  }

  async function call(messages, opts = {}) {
    const e = getEnv();
    const temperature = opts.temperature ?? 0.6;
    const maxTokens = Math.max(1, Math.round(opts.maxTokens ?? 700));
    const prepaidCredits = Math.max(0, Math.round(Number(opts.creditsReserved) || 0));
    const attempts = [];

    const refuse = (code, reason) => {
      // คืนเครดิตที่จ่ายล่วงหน้าเสมอเมื่อไม่ได้คำตอบจาก LLM
      if (prepaidCredits > 0 && typeof opts.onRefund === 'function') {
        try { opts.onRefund({ code, reason, refundCredits: prepaidCredits }); } catch {}
      }
      return {
        ok: false,
        fallback: true,
        code,
        reason,
        tokensUsed: 0,
        refundCredits: prepaidCredits,
        creditRefunded: prepaidCredits > 0,
        attempts
      };
    };

    if (!Array.isArray(messages) || !messages.length) {
      return refuse('empty_messages', 'ไม่มีข้อความให้ประมวลผล');
    }

    // กฎเหล็ก: เงิน/สลิปต้องตัดสินด้วยระบบชำระเงิน ไม่ใช่ LLM
    if (isMoneyDecisionRequest(messages, opts.purpose)) {
      return refuse(
        'money_decision_forbidden',
        'เรื่องตรวจสลิป/อนุมัติการชำระเงินต้องผ่านระบบชำระเงินโดยตรง ใช้ AI ตัดสินแทนไม่ได้ เครดิตที่จองไว้คืนให้แล้ว'
      );
    }

    // แคชคำตอบสั้น ๆ: prompt เดิมเป๊ะภายใน TTL ไม่เรียกเจ้าไหนเลย ไม่คิดโทเคน
    const cacheTtl = envInt(e, 'AI_CACHE_TTL_MS', 5 * 60 * 1000);
    const cacheMaxChars = envInt(e, 'AI_CACHE_MAX_CHARS', 2000);
    const key = cacheTtl > 0 && opts.cache !== false
      ? cacheKey(messages, temperature, maxTokens, routeCacheKey(opts)) : '';
    if (key) {
      const hit = cache.get(key);
      if (hit && hit.expiresAt > now()) {
        if (prepaidCredits > 0 && typeof opts.onRefund === 'function') {
          try { opts.onRefund({ code: 'cache_hit', refundCredits: prepaidCredits }); } catch {}
        }
        return {
          ok: true,
          cached: true,
          provider: hit.provider,
          model: hit.model,
          content: hit.content,
          tokensUsed: 0,
          refundCredits: prepaidCredits,
          creditRefunded: prepaidCredits > 0,
          attempts
        };
      }
      if (hit) cache.delete(key);
    }

    // opts.providerOrder = ลำดับเจ้าหลักที่ผู้เรียกกำหนด (เช่น catalog meovv AI
    // ที่ระบุ provider preference ต่อโมเดล) คงลำดับนั้นไว้ แล้วต่อเจ้าฟรี
    // kilo/ovh ท้ายแถวเสมอ (เว้นแต่ปิดด้วย env) เจ้าหลักปฏิเสธกุญแจ
    // คำขอเดียวกันยังตกไปตัวสำรองได้ ไม่จบตั้งแต่รอบแรก
    // opts.providers = เจ้าที่ผู้ใช้เลือก (เช่นจาก /ai โมเดลหลัก ๆ) ลองก่อน
    // เจ้าที่เหลือยังเป็นตัวสำรองอัตโนมัติ และผลลัพธ์ระบุโมเดลที่ใช้จริงเสมอ
    // opts.modelByProvider = { ชื่อเจ้า: โมเดลจริงที่ต้องเรียก } ทับโมเดลจาก env
    // เฉพาะคำขอนี้ ทำให้ catalog ระบุโมเดลจริงและเรียกตัวนั้นจริง ไม่ใช่แค่ป้ายชื่อ
    const normalizeOrder = (list) => [...new Set((Array.isArray(list) ? list : [])
      .map(name => String(name || '').trim().toLowerCase())
      .filter(name => PROVIDER_DEFAULTS[name]))];
    const exactOrder = normalizeOrder(opts.providerOrder);
    const preferred = normalizeOrder(opts.providers);
    const modelByProvider = opts.modelByProvider && typeof opts.modelByProvider === 'object'
      ? opts.modelByProvider : {};
    const resolved = resolveProviders(e);
    const ordered = exactOrder.length
      ? [
          ...exactOrder.map(name => resolved.find(p => p.name === name)).filter(Boolean),
          // ตัวสำรองฟรีท้ายแถวเสมอ ถ้าอยู่ในแถวแล้วไม่ซ้ำและไม่ย้ายที่
          ...['kilo', 'ovh']
            .filter(name => !exactOrder.includes(name))
            .map(name => resolved.find(p => p.name === name))
            .filter(Boolean)
        ]
      : preferred.length
        ? [
            ...preferred.map(name => resolved.find(p => p.name === name)).filter(Boolean),
            ...resolved.filter(p => !preferred.includes(p.name))
          ]
        : resolved;
    const providers = ordered.map(p => {
      const override = clean(modelByProvider[p.name]);
      return override ? { ...p, model: override } : p;
    });
    if (!providers.length) {
      return refuse(
        'not_configured',
        'ยังไม่ได้ตั้งค่า AI API key (ตั้ง GEMINI_API_KEY / GROQ_API_KEY / OPENROUTER_API_KEY / CLOUDFLARE_AI_TOKEN หรือ TOKENROUTER_API_KEY อย่างน้อยหนึ่งเจ้า)'
      );
    }

    // งบโทเคนต่อผู้ใช้/ต่อ guild: จองตามประมาณการก่อนเรียก
    const estimate = estimateTokens(messages) + maxTokens;
    const budget = reserveBudget({ userId: opts.userId, guildId: opts.guildId, estimate });
    if (!budget.ok) {
      return refuse(
        'budget_exhausted',
        budget.scope === 'user'
          ? `งบโทเคน AI ของวันนี้ใช้ครบแล้ว (${budget.used.toLocaleString()} / ${budget.limit.toLocaleString()}) พรุ่งนี้ค่อยลองใหม่นะ เครดิตที่จองไว้คืนให้แล้ว`
          : `งบโทเคน AI ของเซิร์ฟเวอร์วันนี้ใช้ครบแล้ว (${budget.used.toLocaleString()} / ${budget.limit.toLocaleString()}) เครดิตที่จองไว้คืนให้แล้ว`
      );
    }

    // ผู้เรียกที่ต้องตอบในหน้าต่าง Discord กำหนดงบเองได้ และงบนั้นต้อง
    // เป็นเพดานจริง เดิมงบรวมถูกบังคับไม่ให้สั้นกว่าเวลารายเจ้า และเจ้าฟรี
    // ใช้เวลา 20 วิของตัวเองทับค่าที่ผู้เรียกกำหนด งบสั้นกว่าหน้าต่างรอ
    // เลยไม่มีผล คำตอบมาถึงหลังประตูปิด ผู้ใช้เห็นตอบไม่ได้ทั้งที่โฮสต์ทำงานต่อ
    const callerSetTimeout = opts.timeoutMs !== undefined && opts.timeoutMs !== null;
    const totalTimeout = Math.max(500,
      Math.round(opts.totalTimeoutMs ?? envInt(e, 'AI_TOTAL_TIMEOUT_MS', 75_000)));
    const perRequestTimeout = Math.min(totalTimeout,
      Math.max(100, Math.round(opts.timeoutMs ?? envInt(e, 'AI_TIMEOUT_MS', 15_000))));
    const deadline = now() + totalTimeout;
    // กันเวลาไว้ให้ตัวสำรองฟรีท้ายแถว (kilo/ovh) เสมอ เจ้าหลักลองหลายรุ่น
    // จนกินงบหมด ตัวสำรองเลยไม่เคยได้ลองจริงทั้งที่ต่อท้ายแถวไว้แล้ว
    const tailNames = providers.filter(p => p.name === 'kilo' || p.name === 'ovh').map(p => p.name);
    const hasNonTail = providers.some(p => p.name !== 'kilo' && p.name !== 'ovh');
    const tailReserveMs = tailNames.length && hasNonTail
      ? Math.min(15_000, Math.floor(totalTimeout * 0.4))
      : 0;

    for (const provider of providers) {
      const remainingMs = deadline - now();
      if (remainingMs <= 0) {
        attempts.push({ provider: provider.name, skipped: 'total_timeout', code: 'provider_total_timeout' });
        break;
      }
      const breaker = breakerState(provider.name);
      if (breaker.openUntil > now()) {
        attempts.push({ provider: provider.name, skipped: 'circuit_open', code: 'provider_circuit_open', retryAt: new Date(breaker.openUntil).toISOString() });
        continue;
      }

      const isTailFallback = provider.name === 'kilo' || provider.name === 'ovh';
      // เจ้าที่ไม่ใช่ตัวสำรองท้ายแถวใช้เวลาได้ถึงเส้นกันสำรองเท่านั้น
      const providerDeadline = isTailFallback ? deadline : deadline - tailReserveMs;
      if (providerDeadline - now() <= 0) {
        attempts.push({ provider: provider.name, skipped: 'reserve_fallback', code: 'provider_total_timeout' });
        continue;
      }
      // เวลาของเจ้าเองเป็นพื้นเฉพาะเมื่อผู้เรียกไม่ได้กำหนดเพดานรายคำขอ
      const providerTimeout = callerSetTimeout
        ? perRequestTimeout
        : Math.max(perRequestTimeout, provider.timeoutMs || 0);
      const timeoutMs = Math.min(providerTimeout, providerDeadline - now());
      const variantList = provider.name === 'tokenrouter' ? TOKENROUTER_FREE_MODELS
        : provider.name === 'kilo' ? ['kilo-auto/free', 'nvidia/nemotron-3.5-lightning:free']
        : provider.name === 'ovh' ? ['gpt-oss-20b', 'Meta-Llama-3_3-70B-Instruct', 'Mistral-Small-3.2-24B-Instruct-2506']
        : [];
      const modelVariants = [...new Set([provider.model, ...variantList])];
      for (const variantModel of modelVariants) {
      // เช็กเส้นตายก่อนทุกโมเดลสำรองของเจ้าเดียวกัน เดิมใช้เวลาเดิม
      // ทุก variant เจ้าเดียวลองสามโมเดลก็ทะลุงบรวมได้เงียบ ๆ
      // เจ้าหลักต้องหยุดที่เส้นกันสำรอง เหลือเวลาให้ตัวสำรองท้ายแถวจริง
      const variantRemainingMs = providerDeadline - now();
      if (variantRemainingMs <= 0) {
        attempts.push({ provider: provider.name, model: variantModel, skipped: 'total_timeout', code: 'provider_total_timeout' });
        break;
      }
      const variantTimeoutMs = Math.min(timeoutMs, variantRemainingMs);
      const activeProvider = variantModel === provider.model ? provider : { ...provider, model: variantModel };
      try {
        const req = buildRequest(activeProvider, messages, { temperature, maxTokens });
        const res = await doFetch(req.url, {
          method: 'POST',
          headers: req.headers,
          body: JSON.stringify(req.body),
          signal: AbortSignal.timeout(variantTimeoutMs)
        });
        const data = await res.json().catch(() => null);
        const content = res.ok ? extractContent(activeProvider, data) : '';
        if (!res.ok || !content) {
          const reason = res.ok ? 'คำตอบว่าง' : extractError(provider, data, res.status);
          attempts.push({ provider: provider.name, model: variantModel, status: res.status, code: attemptCode(res.status, reason), reason: String(reason).slice(0, 160) });
          // โมเดลผิด/ชนเพดาน/เจ้าล่ม ลองรุ่นถัดไปของเจ้าเดียวกันก่อนยอมแพ้
          // (OVH เพดานนับรายโมเดล สลับโมเดลคือทางเลี่ยงที่ตั้งใจไว้)
          if (variantList.length && [400, 404, 429].includes(res.status)) continue;
          if (variantList.length && res.status >= 500 && provider.name !== 'tokenrouter') continue;
          recordFailure(provider.name, { status: res.status, retryAfterMs: parseRetryAfterMs(res, now()) });
          break;
        }

        recordSuccess(provider.name);
        const tokensUsed = extractTokens(activeProvider, data, messages, content);
        budget.commit(tokensUsed);
        if (key && content.length <= cacheMaxChars) {
          if (cache.size >= 200) cache.delete(cache.keys().next().value);
          cache.set(key, { content, model: variantModel, provider: provider.name, expiresAt: now() + cacheTtl });
        }
        return {
          ok: true,
          provider: provider.name,
          model: variantModel,
          content,
          tokensUsed,
          refundCredits: 0,
          creditRefunded: false,
          attempts
        };
      } catch (err) {
        const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
        const reason = isTimeout ? `timeout ${variantTimeoutMs}ms` : String(err?.message || err);
        attempts.push({ provider: provider.name, model: variantModel, status: 0, code: attemptCode(0, reason), reason: reason.slice(0, 160) });
        recordFailure(provider.name, { status: 0 });
        break;
      }
      }
    }

    budget.refund();
    const summary = failureSummary(attempts);
    return { ...refuse(summary.code, summary.reason), adminReason: summary.adminReason || summary.reason };
  }

  return {
    call,
    getStatus,
    // สำหรับเทสต์/งานดูแลระบบ
    _state: { cache, breakers, budgets },
    reset() {
      cache.clear();
      breakers.clear();
      budgets.clear();
    }
  };
}

// Singleton ระดับโปรเซส: cache / circuit breaker / งบ ใช้ร่วมกันทุกคำขอ
export const aiRouter = createAiRouter();
