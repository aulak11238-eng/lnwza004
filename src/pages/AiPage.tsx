import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Brain,
  Check,
  ArrowDown,
  ChevronDown,
  Code2,
  Columns2,
  Copy,
  Download,
  Eye,
  FileText,
  FileWarning,
  Globe,
  History,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  RotateCcw,
  ScanSearch,
  Search,
  SendHorizontal,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  WandSparkles,
  X
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BRAND_AVATAR_URL } from '../utils/brand';
import { displayLegacyTestName } from '../utils/displayNames';

/* ------------------------------------------------------------------ types */

interface AiModel {
  id: string;
  name: string;
  group: string;
  description: string;
  badge: string;
  available: boolean;
}

interface AiPersona {
  id: string;
  name: string;
  description: string;
  emoji?: string;
}

interface AiQuota {
  used: number | null;
  limit: number | null;
  remaining: number | null;
  resetAt: string;
  planLabel: string;
  isGuest: boolean | null;
  imageUsed: number | null;
  imageLimit: number | null;
  imageRemaining: number | null;
}

interface AiSource {
  title: string;
  url: string;
}

interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  modelName?: string;
  compare?: { modelName: string; content: string } | null;
  compareMissing?: boolean;
  imageUrl?: string;
  imagePrompt?: string;
  sources?: AiSource[];
  attachments?: string[];
  error?: boolean;
  stopped?: boolean;
  meta?: string;
}

interface AiConversation {
  id: string;
  title: string;
  updatedAt: string;
  messages?: AiMessage[];
  fromServer: boolean;
}

interface AiAttachment {
  id: string;
  name: string;
  kindLabel: string;
  text: string;
  truncated: boolean;
}

interface FailedFile {
  id: string;
  name: string;
  reason: string;
}

type ChatMode = 'chat' | 'web' | 'deep' | 'image';

/* ------------------------------------------------- fallback catalog (UI) */
/* ใช้เฉพาะตอน GET /api/meovv-ai/catalog ตอบไม่ได้ เพื่อให้หน้าไม่โล่ง
   ชื่อ/รหัสจริงจากเซิร์ฟเวอร์จะแทนที่ทันทีที่โหลดสำเร็จ ไม่แกล้งว่าออนไลน์ */

const FALLBACK_GROUPS: { group: string; models: [string, string, string][] }[] = [
  {
    group: 'ฉลาดที่สุด',
    models: [
      ['meovv-ultra', 'meovv Ultra', 'คิดลึก วิเคราะห์งานยาก'],
      ['meovv-pro', 'meovv Pro', 'สมดุลความฉลาดและความเร็ว'],
      ['meovv-think', 'meovv Think', 'ใช้เวลาคิดก่อนตอบ'],
      ['meovv-reason', 'meovv Reason', 'ตรรกะ คณิต วางแผน'],
      ['meovv-max', 'meovv Max', 'บริบทยาว อ่านเอกสารใหญ่'],
      ['meovv-prime', 'meovv Prime', 'ตัวเรือธงสำหรับสมาชิก']
    ]
  },
  {
    group: 'เร็วและประหยัด',
    models: [
      ['meovv-flash', 'meovv Flash', 'ตอบไว ใช้ทุกวัน'],
      ['meovv-lite', 'meovv Lite', 'เบาสุด ประหยัดโควตา'],
      ['meovv-mini', 'meovv Mini', 'งานสั้น สรุป แปล'],
      ['meovv-turbo', 'meovv Turbo', 'เร็วแต่ยังฉลาด'],
      ['meovv-everyday', 'meovv Everyday', 'ผู้ช่วยประจำวัน'],
      ['meovv-spark', 'meovv Spark', 'ไอเดียสั้น ๆ ทันใจ']
    ]
  },
  {
    group: 'โค้ดและงานเทคนิค',
    models: [
      ['meovv-code', 'meovv Code', 'เขียนและแก้โค้ด'],
      ['meovv-code-pro', 'meovv Code Pro', 'โปรเจกต์ใหญ่ รีแฟกเตอร์'],
      ['meovv-debug', 'meovv Debug', 'ไล่บั๊ก อ่าน error'],
      ['meovv-web', 'meovv Web Builder', 'สร้างเว็บ HTML/CSS/JS'],
      ['meovv-data', 'meovv Data', 'วิเคราะห์ตารางและข้อมูล'],
      ['meovv-api', 'meovv API', 'ออกแบบ API และระบบ']
    ]
  },
  {
    group: 'ไทยและงานสร้างสรรค์',
    models: [
      ['meovv-thai', 'meovv Thai', 'ภาษาไทยธรรมชาติที่สุด'],
      ['meovv-writer', 'meovv Writer', 'เขียนบทความ แคปชัน'],
      ['meovv-story', 'meovv Story', 'แต่งเรื่อง บทละคร'],
      ['meovv-sell', 'meovv Seller', 'ขายของ การตลาด ร้านค้า'],
      ['meovv-tutor', 'meovv Tutor', 'สอนหนังสือ อธิบายง่าย'],
      ['meovv-creative', 'meovv Creative', 'ระดมไอเดียไม่จำกัด']
    ]
  }
];

const FALLBACK_MODELS: AiModel[] = []; // ไม่แกล้งมีโมเดล โชว์เฉพาะที่เซิร์ฟเวอร์ยืนยันว่าใช้ได้จริง

const FALLBACK_PERSONAS: AiPersona[] = [
  { id: 'friendly', name: 'เพื่อนคุย', description: 'อบอุ่น เป็นกันเอง คุยได้ทุกเรื่อง' },
  { id: 'expert', name: 'ผู้เชี่ยวชาญ', description: 'ตอบตรง มีเหตุผล อ้างอิงชัด' },
  { id: 'tutor', name: 'ครูสอน', description: 'อธิบายทีละขั้น เข้าใจง่าย' },
  { id: 'creator', name: 'สายครีเอทีฟ', description: 'ไอเดียสด เขียนสนุก มีสไตล์' },
  { id: 'seller', name: 'แม่ค้าออนไลน์', description: 'ช่วยขาย ปิดการขาย ตอบลูกค้า' }
];

const SUGGESTIONS: { label: string; prompt: string; mode: ChatMode }[] = [
  { label: 'วางแผนเปิดร้าน Discord', prompt: 'ช่วยวางแผนเปิดร้านค้าใน Discord ตั้งแต่ศูนย์ ให้ขายได้จริงภายใน 7 วัน', mode: 'chat' },
  { label: 'ค้นคว้าเชิงลึก', prompt: 'ค้นคว้าเชิงลึก: เทรนด์ร้านค้าออนไลน์ไทยปีนี้ อะไรขายดีและเพราะอะไร พร้อมแหล่งอ้างอิง', mode: 'deep' },
  { label: 'ค้นเว็บข่าวล่าสุด', prompt: 'ค้นเว็บหาข่าวเทคโนโลยีล่าสุดวันนี้ สรุปให้สั้น ๆ พร้อมลิงก์แหล่งข่าว', mode: 'web' },
  { label: 'สร้างรูปแมวร้านค้า', prompt: 'แมวขาวน่ารักใส่ผ้ากันเปื้อน ยืนหน้าร้านค้าออนไลน์สไตล์พาสเทล แสงอบอุ่น รายละเอียดสูง', mode: 'image' },
  { label: 'เขียนเว็บขายของ', prompt: 'เขียนหน้าเว็บ HTML ไฟล์เดียวสำหรับร้านขายของ มีปุ่มสั่งซื้อและตะกร้าจำลอง ให้พรีวิวได้เลย', mode: 'chat' },
  { label: 'แคปชันขายของ', prompt: 'เขียนแคปชันขายเสื้อผ้าแฟชั่นวัยรุ่นไทย 5 แบบ โทนสนุก พร้อมแฮชแท็ก', mode: 'chat' }
];

/* ------------------------------------------------------- flexible parsing */

type Rec = Record<string, unknown>;

function asRec(v: unknown): Rec | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null;
}

function unwrap(v: unknown): Rec {
  const r = asRec(v) || {};
  for (const key of ['data', 'result', 'payload']) {
    const inner = asRec(r[key]);
    if (inner && Object.keys(inner).length > 0) return { ...r, ...inner };
  }
  return r;
}

function pickStr(r: Rec | null, keys: string[]): string {
  if (!r) return '';
  for (const k of keys) {
    const v = r[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return '';
}

function pickNum(r: Rec | null, keys: string[]): number | null {
  if (!r) return null;
  for (const k of keys) {
    const v = r[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

function pickBool(r: Rec | null, keys: string[]): boolean | null {
  if (!r) return null;
  for (const k of keys) {
    if (typeof r[k] === 'boolean') return r[k] as boolean;
  }
  return null;
}

function pickArr(r: Rec | null, keys: string[]): unknown[] {
  if (!r) return [];
  for (const k of keys) {
    if (Array.isArray(r[k])) return r[k] as unknown[];
  }
  return [];
}

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeModel(raw: unknown, groupHint = ''): AiModel | null {
  if (typeof raw === 'string' && raw.trim()) {
    return { id: raw.trim(), name: raw.trim(), group: groupHint || 'ทั่วไป', description: '', badge: '', available: true };
  }
  const r = asRec(raw);
  if (!r) return null;
  const id = pickStr(r, ['id', 'modelId', 'slug', 'key', 'value', 'name']);
  if (!id) return null;
  const available = pickBool(r, ['available', 'enabled', 'active', 'online']);
  const status = pickStr(r, ['status']);
  const notConfigured = status === 'not_configured';
  return {
    id,
    name: pickStr(r, ['label', 'name', 'title', 'displayName']) || id,
    group:
      pickStr(r, ['groupLabel']) ||
      groupHint ||
      pickStr(r, ['group', 'category', 'family', 'tierLabel', 'section']) ||
      'ทั่วไป',
    description: pickStr(r, ['description', 'desc', 'hint', 'tagline', 'strength']),
    badge:
      pickStr(r, ['badge', 'tier', 'plan', 'tag']) ||
      (notConfigured ? 'ยังไม่พร้อม' : status === 'fallback_only' ? 'ตัวสำรอง' : ''),
    /* โชว์เฉพาะโมเดลที่ใช้ได้จริง ตัวที่ยังไม่ตั้งค่า key ปิดเลือกชัดเจน */
    available: available !== false && !notConfigured
  };
}

function parseCatalog(json: unknown): { models: AiModel[]; personas: AiPersona[]; defaultModelId: string; defaultPersonaId: string; imageReady: boolean | null; appVersion: string } {
  const root = unwrap(json);
  const models: AiModel[] = [];
  const seen = new Set<string>();
  const pushModel = (m: AiModel | null) => {
    if (m && !seen.has(m.id)) {
      seen.add(m.id);
      models.push(m);
    }
  };
  for (const item of pickArr(root, ['models', 'modelList', 'catalog'])) pushModel(normalizeModel(item));
  for (const g of pickArr(root, ['groups', 'modelGroups', 'categories', 'sections'])) {
    const gr = asRec(g);
    if (!gr) continue;
    const label = pickStr(gr, ['label', 'name', 'group', 'title', 'category']) || 'ทั่วไป';
    for (const item of pickArr(gr, ['models', 'items', 'list'])) pushModel(normalizeModel(item, label));
  }

  const personas: AiPersona[] = [];
  const seenP = new Set<string>();
  for (const item of pickArr(root, ['personas', 'personaList', 'characters', 'modes'])) {
    if (typeof item === 'string' && item.trim()) {
      if (!seenP.has(item)) {
        seenP.add(item);
        personas.push({ id: item, name: item, description: '' });
      }
      continue;
    }
    const r = asRec(item);
    if (!r) continue;
    const id = pickStr(r, ['id', 'personaId', 'slug', 'key', 'name']);
    if (!id || seenP.has(id)) continue;
    seenP.add(id);
    personas.push({
      id,
      name: pickStr(r, ['label', 'name', 'title', 'displayName']) || id,
      description: pickStr(r, ['description', 'desc', 'hint', 'tagline']),
      emoji: pickStr(r, ['emoji', 'icon']) || undefined
    });
  }
  return {
    models,
    personas,
    defaultModelId: pickStr(root, ['defaultModelId', 'defaultModel']),
    defaultPersonaId: pickStr(root, ['defaultPersonaId', 'defaultPersona']),
    imageReady: pickBool(asRec(root.image), ['ready', 'available', 'enabled']),
    appVersion: pickStr(root, ['appVersion', 'version'])
  };
}

function parseQuota(root: Rec): AiQuota | null {
  const q =
    asRec(root.quota) || asRec(root.usage) || asRec(root.limits) || asRec(root.limit) || asRec(root.credits) || root;
  let used = pickNum(q, ['used', 'usedToday', 'count', 'usageCount', 'consumed', 'spent']);
  let limit = pickNum(q, ['limit', 'dailyLimit', 'max', 'total', 'quotaLimit', 'allowance', 'cap']);
  let remaining = pickNum(q, ['remaining', 'remainingToday', 'left', 'balance', 'creditsLeft', 'available']);
  if (used === null && limit !== null && remaining !== null) used = Math.max(0, limit - remaining);
  if (remaining === null && limit !== null && used !== null) remaining = Math.max(0, limit - used);
  if (limit === null && used !== null && remaining !== null) limit = used + remaining;
  if (used === null && limit === null && remaining === null) return null;
  // เซิร์ฟเวอร์ใส่ isGuest/planLabel ไว้ในก้อน quota ส่วน identityType/
  // authenticated อยู่ชั้นนอก ต้องอ่านทั้งสองที่ ไม่งั้นป้ายแขกค้างทั้งที่ล็อกอิน
  const guest = pickBool(q, ['isGuest', 'guest']) ?? pickBool(root, ['isGuest', 'guest']);
  const authed = pickBool(root, ['authenticated', 'loggedIn', 'isMember']);
  const identityType = pickStr(root, ['identityType', 'identity_type']) || pickStr(q, ['identityType', 'identity_type']);
  const isGuest =
    authed === true || identityType === 'discord'
      ? false
      : guest !== null
        ? guest
        : identityType
          ? identityType === 'guest'
          : authed !== null
            ? !authed
            : null;
  const rawPlanLabel =
    pickStr(q, ['planLabel', 'plan', 'tier', 'label']) || pickStr(root, ['planLabel', 'plan', 'tier', 'role']);
  const imageQ = asRec(q.image);
  return {
    used,
    limit,
    remaining,
    resetAt: pickStr(q, ['resetAt', 'resetsAt', 'reset_at', 'nextResetAt']),
    planLabel:
      isGuest === false && (!rawPlanLabel || rawPlanLabel === 'แขก')
        ? 'สมาชิก'
        : rawPlanLabel || (isGuest === true ? 'แขก' : isGuest === false ? 'สมาชิก' : ''),
    isGuest,
    imageUsed: pickNum(imageQ, ['used', 'usedToday', 'count']),
    imageLimit: pickNum(imageQ, ['limit', 'dailyLimit', 'max', 'total']),
    imageRemaining: pickNum(imageQ, ['remaining', 'remainingToday', 'left'])
  };
}

function normalizeMessage(raw: unknown): AiMessage | null {
  const r = asRec(raw);
  if (!r) return null;
  const roleRaw = pickStr(r, ['role', 'sender', 'from', 'author']).toLowerCase();
  const content =
    pickStr(r, ['content', 'text', 'message', 'reply', 'answer']) ||
    pickStr(asRec(r.content), ['text']) ||
    '';
  const imageUrl = pickStr(r, ['imageUrl', 'image', 'url']);
  if (!content && !imageUrl) return null;
  const { display, files } = splitAttachmentBlock(content);
  return {
    id: pickStr(r, ['id', 'messageId']) || uid(),
    role: roleRaw === 'user' || roleRaw === 'human' ? 'user' : 'assistant',
    content: display,
    modelName: pickStr(r, ['modelName', 'model', 'modelId']),
    imageUrl: imageUrl || undefined,
    imagePrompt: pickStr(r, ['imagePrompt', 'prompt']) || undefined,
    attachments: files.length ? files : undefined
  };
}

function splitAttachmentBlock(text: string): { display: string; files: string[] } {
  const marker = '\n\n--- ไฟล์แนบ: ';
  const idx = text.indexOf(marker);
  if (idx === -1) return { display: text, files: [] };
  const tail = text.slice(idx);
  const files = [...tail.matchAll(/--- ไฟล์แนบ: (.+?) ---/g)].map(m => m[1]);
  return { display: text.slice(0, idx).trim() || 'แนบไฟล์ให้ช่วยอ่าน', files };
}

function parseConversations(root: Rec): AiConversation[] {
  const list = pickArr(root, ['conversations', 'history', 'chats', 'threads', 'sessions']);
  const out: AiConversation[] = [];
  for (const item of list) {
    const r = asRec(item);
    if (!r) continue;
    const id = pickStr(r, ['id', 'conversationId', 'threadId', 'sessionId']);
    if (!id) continue;
    const msgs = pickArr(r, ['messages', 'history', 'turns'])
      .map(normalizeMessage)
      .filter((m): m is AiMessage => m !== null);
    out.push({
      id,
      title: pickStr(r, ['title', 'name', 'subject', 'preview', 'firstMessage']) || 'บทสนทนาไม่มีชื่อ',
      updatedAt: pickStr(r, ['updatedAt', 'lastMessageAt', 'createdAt', 'updated_at']),
      messages: msgs.length ? msgs : undefined,
      fromServer: true
    });
  }
  return out;
}

interface AiMemory {
  id: string;
  content: string;
}

function parseMemories(root: Rec): AiMemory[] {
  const raw = root.memories ?? root.memory ?? root.memoryNotes ?? root.facts;
  if (typeof raw === 'string' && raw.trim()) return [{ id: '', content: raw.trim() }];
  if (!Array.isArray(raw)) return [];
  const out: AiMemory[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) out.push({ id: '', content: item.trim() });
    else {
      const r = asRec(item);
      const t = pickStr(r, ['text', 'content', 'fact', 'note', 'value', 'summary']);
      if (t) out.push({ id: pickStr(r, ['id', 'memoryId']), content: t });
    }
  }
  return out.slice(0, 50);
}

function parseSources(root: Rec): AiSource[] {
  const out: AiSource[] = [];
  for (const item of pickArr(root, ['sources', 'citations', 'references', 'links', 'searchResults'])) {
    if (typeof item === 'string' && /^https?:\/\//.test(item)) {
      out.push({ title: item, url: item });
      continue;
    }
    const r = asRec(item);
    if (!r) continue;
    const url = pickStr(r, ['url', 'link', 'href']);
    if (!/^https?:\/\//.test(url)) continue;
    out.push({ title: pickStr(r, ['title', 'name', 'label']) || url, url });
  }
  return out.slice(0, 12);
}

function answerText(root: Rec): string {
  const direct = pickStr(root, ['reply', 'answer', 'content', 'text', 'output', 'response', 'result_text']);
  if (direct) return direct;
  const msg = root.message;
  if (typeof msg === 'string' && msg.trim()) return msg.trim();
  const msgRec = asRec(msg);
  if (msgRec) return pickStr(msgRec, ['content', 'text', 'reply']);
  const choice = asRec(pickArr(root, ['choices'])[0]);
  if (choice) {
    return pickStr(choice, ['text']) || pickStr(asRec(choice.message), ['content', 'text']);
  }
  return '';
}

function imageFromResponse(root: Rec): string {
  const direct = pickStr(root, ['imageUrl', 'image_url', 'url', 'src', 'dataUrl', 'data_url']);
  if (direct && (/^https?:\/\//.test(direct) || direct.startsWith('data:image/'))) return direct;
  const b64 = pickStr(root, ['base64', 'b64_json', 'imageBase64']);
  if (b64) return b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`;
  const imgRec = asRec(root.image);
  if (imgRec) {
    const u = pickStr(imgRec, ['url', 'src', 'dataUrl']);
    if (u) return u;
    const b = pickStr(imgRec, ['base64', 'b64_json']);
    if (b) return b.startsWith('data:') ? b : `data:image/png;base64,${b}`;
  }
  for (const item of pickArr(root, ['images', 'data', 'results', 'outputs'])) {
    if (typeof item === 'string' && (/^https?:\/\//.test(item) || item.startsWith('data:image/'))) return item;
    const r = asRec(item);
    if (!r) continue;
    const u = pickStr(r, ['url', 'imageUrl', 'src', 'dataUrl']);
    if (u) return u;
    const b = pickStr(r, ['b64_json', 'base64']);
    if (b) return b.startsWith('data:') ? b : `data:image/png;base64,${b}`;
  }
  return '';
}

function errorMessage(json: unknown, status: number): string {
  const root = unwrap(json);
  const base =
    pickStr(root, ['error', 'message', 'detail', 'reason']) ||
    pickStr(asRec(root.error), ['message', 'detail']);
  // แนบรหัสสาเหตุและเจ้าที่ลองไว้ท้ายข้อความ จะได้รู้ว่าล้มเพราะอะไร
  // และเว็บที่เปิดอยู่เป็นโค้ดรุ่นไหน ไม่ต้องเดาจากข้อความรวม ๆ
  const code = pickStr(root, ['code']);
  const firstResult = asRec(pickArr(root, ['results'])[0]);
  const attemptRows = [
    ...pickArr(root, ['attempts']),
    ...(firstResult ? pickArr(firstResult, ['attempts']) : [])
  ]
    .map(item => asRec(item))
    .filter((r): r is Rec => r !== null)
    .map(r => {
      const provider = pickStr(r, ['provider']);
      const why = pickStr(r, ['code', 'skipped']) || (pickNum(r, ['status']) ? `HTTP ${pickNum(r, ['status'])}` : '');
      return provider ? `${provider}${why ? `:${why}` : ''}` : '';
    })
    .filter(Boolean);
  const tried = [...new Set(attemptRows)];
  const suffix = [
    code ? `รหัสสาเหตุ: ${code}` : '',
    tried.length ? `ลองแล้ว: ${tried.join(', ')}` : ''
  ].filter(Boolean).join(' · ');
  const msg = base && suffix ? `${base} (${suffix})` : base || suffix;
  if (status === 429) return msg || 'โควตา AI วันนี้หมดแล้ว ลองใหม่หลังรีเซ็ต หรือเข้าสู่ระบบเพื่อรับโควตามากขึ้น';
  if (status === 401 || status === 403) return msg || 'เซิร์ฟเวอร์ปฏิเสธคำขอ อาจต้องเข้าสู่ระบบก่อน';
  if (status === 404) return msg || 'ยังไม่พบ endpoint meovv AI บนเซิร์ฟเวอร์ (404) — ทีมหลังบ้านอาจยังเปิดระบบไม่เสร็จ';
  return msg || `เซิร์ฟเวอร์ตอบกลับผิดพลาด (${status})`;
}

/* ------------------------------------------------------------ local store */

const SETTINGS_KEY = 'meovv_ai_settings_v1';
const LOCAL_CONV_KEY = 'meovv_ai_local_conversations_v1';
const LOCAL_MEMORY_KEY = 'meovv_ai_memory_notes_v1';
const DRAFTS_KEY = 'meovv_ai_drafts_v1';

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* พื้นที่เต็ม — ข้ามไป ไม่ให้แชทพัง */
  }
}

function formatWhen(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/* ---------------------------------------------------------- file reading */
/* อ่านไฟล์ในเบราว์เซอร์ของผู้ใช้เองเท่านั้น ไม่ส่งไฟล์ดิบขึ้นเซิร์ฟเวอร์
   ส่งเฉพาะข้อความที่ดึงได้แนบไปกับคำถาม และบอกตรง ๆ เมื่ออ่านไม่ได้ */

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_EXTRACT_CHARS = 60000;
const TEXT_EXTS = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'log', 'xml', 'yaml', 'yml',
  'html', 'htm', 'js', 'jsx', 'ts', 'tsx', 'py', 'css', 'sql', 'ini', 'toml', 'sh'
]);

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i === -1 ? '' : name.slice(i + 1).toLowerCase();
}

async function inflate(bytes: Uint8Array, format: 'deflate' | 'deflate-raw'): Promise<Uint8Array> {
  const DS = (globalThis as Rec).DecompressionStream as
    | (new (format: string) => TransformStream<Uint8Array, Uint8Array>)
    | undefined;
  if (!DS) throw new Error('เบราว์เซอร์นี้ไม่รองรับการคลายไฟล์บีบอัด');
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DS(format));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > 8 * 1024 * 1024) throw new Error('ไฟล์ข้างในใหญ่เกินไป');
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/** แกะ ZIP (docx/xlsx คือ zip) แบบอ่านอย่างเดียว มีเพดานขนาดกัน zip bomb */
async function unzipEntries(buf: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new Error('ไฟล์เสียหรือไม่ใช่ไฟล์ Office รุ่นใหม่');
  const count = Math.min(view.getUint16(eocd + 10, true), 2000);
  let off = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const entries = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    if (off + 46 > bytes.length || view.getUint32(off, true) !== 0x02014b50) break;
    const method = view.getUint16(off + 10, true);
    const compSize = view.getUint32(off + 20, true);
    const nameLen = view.getUint16(off + 28, true);
    const extraLen = view.getUint16(off + 30, true);
    const commentLen = view.getUint16(off + 32, true);
    const localOff = view.getUint32(off + 42, true);
    const name = decoder.decode(bytes.slice(off + 46, off + 46 + nameLen));
    off += 46 + nameLen + extraLen + commentLen;
    if (!/^(word\/document\.xml|xl\/sharedStrings\.xml|xl\/workbook\.xml|xl\/worksheets\/sheet\d+\.xml)$/.test(name)) {
      continue;
    }
    if (localOff + 30 > bytes.length || view.getUint32(localOff, true) !== 0x04034b50) continue;
    const lNameLen = view.getUint16(localOff + 26, true);
    const lExtraLen = view.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const comp = bytes.slice(dataStart, dataStart + compSize);
    if (method === 0) entries.set(name, comp);
    else if (method === 8) entries.set(name, await inflate(comp, 'deflate-raw'));
  }
  return entries;
}

function xmlText(xml: string, tagLocalName: string): string[] {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const nodes = doc.getElementsByTagNameNS('*', tagLocalName);
  const out: string[] = [];
  for (let i = 0; i < nodes.length; i++) out.push(nodes[i].textContent || '');
  return out;
}

async function readDocx(buf: ArrayBuffer): Promise<string> {
  const entries = await unzipEntries(buf);
  const docXml = entries.get('word/document.xml');
  if (!docXml) throw new Error('ไม่พบเนื้อหาเอกสารในไฟล์ Word นี้');
  const xml = new TextDecoder().decode(docXml);
  const paragraphs = xmlText(xml, 'p').map(p => p.trim()).filter(Boolean);
  const text = paragraphs.join('\n');
  if (!text.trim()) throw new Error('เอกสาร Word นี้ไม่มีข้อความให้อ่าน (อาจเป็นรูปภาพล้วน)');
  return text;
}

async function readXlsx(buf: ArrayBuffer): Promise<string> {
  const entries = await unzipEntries(buf);
  const sharedXml = entries.get('xl/sharedStrings.xml');
  const shared = sharedXml ? xmlText(new TextDecoder().decode(sharedXml), 'si') : [];
  const sheetNames = [...entries.keys()]
    .filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort();
  if (!sheetNames.length) throw new Error('ไม่พบชีตข้อมูลในไฟล์ Excel นี้');
  const parts: string[] = [];
  for (const sheet of sheetNames.slice(0, 5)) {
    const xml = new TextDecoder().decode(entries.get(sheet) as Uint8Array);
    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    const rows = doc.getElementsByTagNameNS('*', 'row');
    const lines: string[] = [];
    for (let i = 0; i < rows.length && lines.length < 500; i++) {
      const cells = rows[i].getElementsByTagNameNS('*', 'c');
      const values: string[] = [];
      for (let j = 0; j < cells.length; j++) {
        const cell = cells[j];
        const type = cell.getAttribute('t') || '';
        const vNode = cell.getElementsByTagNameNS('*', 'v')[0];
        const isNode = cell.getElementsByTagNameNS('*', 'is')[0];
        let value = '';
        if (type === 's' && vNode) value = shared[Number(vNode.textContent)] || '';
        else if (type === 'inlineStr' && isNode) value = isNode.textContent || '';
        else if (vNode) value = vNode.textContent || '';
        values.push(value.replace(/\s+/g, ' ').trim());
      }
      if (values.some(v => v !== '')) lines.push(values.join('\t'));
    }
    if (lines.length) parts.push(`[ชีต ${sheet.replace(/\D/g, '') || '1'}]\n${lines.join('\n')}`);
  }
  const text = parts.join('\n\n');
  if (!text.trim()) throw new Error('ไฟล์ Excel นี้ไม่มีข้อมูลตัวอักษร/ตัวเลขให้อ่าน');
  return text;
}

function decodePdfString(raw: string): string {
  return raw
    .replace(/\\([nrtbf()\\])/g, (_, c: string) =>
      c === 'n' ? '\n' : c === 'r' ? '\r' : c === 't' ? '\t' : c
    )
    .replace(/\\([0-7]{1,3})/g, (_, oct: string) => String.fromCharCode(parseInt(oct, 8)));
}

function decodePdfHex(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  const bytes: number[] = [];
  for (let i = 0; i + 1 < clean.length; i += 2) bytes.push(parseInt(clean.slice(i, i + 2), 16));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let s = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return s;
  }
  const zeroHeavy = bytes.filter(b => b === 0).length > bytes.length / 3;
  if (zeroHeavy && bytes.length > 2) {
    let s = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return s;
  }
  return bytes.map(b => String.fromCharCode(b)).join('');
}

function extractPdfTextOps(content: string): string {
  const pieces: string[] = [];
  const re = /\((?:\\.|[^\\()])*\)\s*Tj|\[(?:[^\]])*\]\s*TJ|<([0-9A-Fa-f\s]+)>\s*Tj|\bT[dD*]\b|\bET\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const token = m[0];
    if (token.startsWith('(')) {
      pieces.push(decodePdfString(token.slice(1, token.lastIndexOf(')'))));
    } else if (token.startsWith('[')) {
      const inner = token.slice(1, token.lastIndexOf(']'));
      const parts = [...inner.matchAll(/\((?:\\.|[^\\()])*\)|<([0-9A-Fa-f\s]+)>/g)].map(p =>
        p[1] !== undefined ? decodePdfHex(p[1]) : decodePdfString(p[0].slice(1, -1))
      );
      pieces.push(parts.join(''));
    } else if (token.startsWith('<')) {
      pieces.push(decodePdfHex(m[1] || ''));
    } else {
      pieces.push('\n');
    }
  }
  return pieces.join(' ');
}

async function readPdf(buf: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buf);
  let latin = '';
  const CHUNK = 65536;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    latin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  if (!latin.startsWith('%PDF')) throw new Error('ไฟล์นี้ไม่ใช่ PDF ที่ถูกต้อง');
  const texts: string[] = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m: RegExpExecArray | null;
  let tried = 0;
  while ((m = streamRe.exec(latin)) !== null && tried < 300) {
    tried++;
    const raw = m[1];
    if (raw.length < 10) continue;
    let content = '';
    if (raw.includes(' Tj') || raw.includes(' TJ') || raw.includes('BT')) {
      content = raw;
    } else {
      const rawBytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) rawBytes[i] = raw.charCodeAt(i) & 0xff;
      for (const fmt of ['deflate', 'deflate-raw'] as const) {
        try {
          const inflated = await inflate(rawBytes, fmt);
          content = new TextDecoder('latin1').decode(inflated);
          break;
        } catch {
          /* ลองรูปแบบถัดไป */
        }
      }
    }
    if (content && (content.includes('Tj') || content.includes('TJ'))) {
      const t = extractPdfTextOps(content).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
      if (t) texts.push(t);
    }
    if (texts.join('\n').length > MAX_EXTRACT_CHARS) break;
  }
  const text = texts.join('\n').trim();
  const readable = text.replace(/[\u0E00-\u0E7Fa-zA-Z0-9\s.,;:!?()\-_/]/g, '').length;
  if (text.length < 20 || readable / Math.max(1, text.length) > 0.45) {
    throw new Error(
      'ดึงข้อความจาก PDF นี้ไม่ได้ในเบราว์เซอร์ (อาจเป็นภาพสแกน หรือฟอนต์เข้ารหัสแบบพิเศษ) — ลองแปลงเป็น .txt/.docx หรือคัดลอกข้อความมาวางแทน'
    );
  }
  return text;
}

async function readAttachment(file: File): Promise<AiAttachment> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`ไฟล์ใหญ่ ${(file.size / 1024 / 1024).toFixed(1)} MB เกินเพดาน 10 MB`);
  }
  const ext = extOf(file.name);
  let text = '';
  let kindLabel = '';
  if (TEXT_EXTS.has(ext) || file.type.startsWith('text/')) {
    text = await file.text();
    kindLabel = ext === 'csv' || ext === 'tsv' ? 'ตาราง CSV' : ext === 'json' ? 'JSON' : 'ข้อความ';
    if (!text.trim()) throw new Error('ไฟล์ข้อความนี้ว่างเปล่า');
  } else if (ext === 'docx') {
    text = await readDocx(await file.arrayBuffer());
    kindLabel = 'Word';
  } else if (ext === 'xlsx') {
    text = await readXlsx(await file.arrayBuffer());
    kindLabel = 'Excel';
  } else if (ext === 'pdf') {
    text = await readPdf(await file.arrayBuffer());
    kindLabel = 'PDF';
  } else if (ext === 'doc' || ext === 'xls' || ext === 'ppt') {
    throw new Error(
      `ไฟล์ .${ext} เป็นรูปแบบเก่า อ่านในเบราว์เซอร์อย่างปลอดภัยไม่ได้ — กรุณาแปลงเป็น .docx/.xlsx/.pdf ก่อน`
    );
  } else if (file.type.startsWith('image/')) {
    throw new Error('ตอนนี้ยังแนบรูปให้ AI อ่านไม่ได้ (รองรับไฟล์ข้อความ/PDF/Word/Excel) — ใช้โหมดสร้างรูปแทนได้');
  } else {
    throw new Error(`ยังอ่านไฟล์ .${ext || 'ไม่ทราบชนิด'} ในเบราว์เซอร์ไม่ได้ รองรับ txt/md/csv/json/pdf/docx/xlsx`);
  }
  const truncated = text.length > MAX_EXTRACT_CHARS;
  return {
    id: uid(),
    name: file.name,
    kindLabel,
    text: truncated ? text.slice(0, MAX_EXTRACT_CHARS) : text,
    truncated
  };
}

/* ------------------------------------------------- safe markdown render */
/* เรนเดอร์เองเป็น React element ล้วน ไม่แตะ HTML ดิบจากโมเดลเลย */

function safeHref(url: string): string | null {
  return /^(https?:\/\/|mailto:)/i.test(url.trim()) ? url.trim() : null;
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const pattern =
    /(!\[[^\]]*\]\([^)\s]+\)|\[[^\]]+\]\([^)\s]+\)|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|~~[^~]+~~|`[^`\n]+`)/g;
  const parts = text.split(pattern).filter(p => p !== undefined && p !== '');
  return parts.map((part, i) => {
    const key = `${keyPrefix}-${i}`;
    const img = part.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
    if (img && (/^https:\/\//.test(img[2]) || img[2].startsWith('data:image/'))) {
      return (
        <img
          key={key}
          src={img[2]}
          alt={img[1] || 'รูปจาก AI'}
          className="my-2 max-h-80 w-auto max-w-full rounded-2xl border border-white/15 object-contain"
          loading="lazy"
        />
      );
    }
    const link = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (link) {
      const href = safeHref(link[2]);
      return href ? (
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-pink-300 underline decoration-pink-300/40 underline-offset-2 hover:text-pink-200 break-all"
        >
          {link[1]}
        </a>
      ) : (
        <span key={key}>{link[1]}</span>
      );
    }
    if (/^(\*\*|__).+(\*\*|__)$/.test(part)) {
      return (
        <strong key={key} className="font-bold text-white">
          {renderInline(part.slice(2, -2), key)}
        </strong>
      );
    }
    if (/^~~.+~~$/.test(part)) return <s key={key}>{part.slice(2, -2)}</s>;
    if (/^(\*|_).+(\*|_)$/.test(part) && part.length > 2) {
      return <em key={key}>{part.slice(1, -1)}</em>;
    }
    if (/^`.+`$/.test(part)) {
      return (
        <code key={key} className="rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[0.85em] text-amber-200 break-all">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={key}>{part}</span>;
  });
}

function isPreviewable(lang: string, code: string): boolean {
  const l = lang.toLowerCase();
  return (
    ['html', 'htm', 'js', 'javascript', 'css'].includes(l) ||
    /^\s*(<!doctype html|<html[\s>])/i.test(code)
  );
}

function buildPreviewDoc(lang: string, code: string): string {
  const l = lang.toLowerCase();
  if (l === 'js' || l === 'javascript') {
    const safe = code.replace(/<\/script>/gi, '<\\/script>');
    return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:system-ui,sans-serif;background:#0b0b10;color:#f4f4f5;padding:16px}pre{background:#17171f;border:1px solid #333;border-radius:12px;padding:12px;white-space:pre-wrap;word-break:break-word}</style></head><body><h3>ผลลัพธ์ console</h3><pre id="out"></pre><script>const out=document.getElementById('out');const log=(...a)=>{out.textContent+=a.map(x=>typeof x==='object'?JSON.stringify(x,null,2):String(x)).join(' ')+'\\n'};console.log=log;console.error=log;console.warn=log;window.addEventListener('error',e=>log('Error:',e.message));try{${safe}}catch(e){log('Error:',e.message)}<\/script></body></html>`;
  }
  if (l === 'css') {
    return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${code.replace(/<\/style>/gi, '<\\/style>')}</style></head><body><h1>หัวข้อตัวอย่าง</h1><p>ย่อหน้าตัวอย่างสำหรับดูสไตล์ CSS ที่ AI เขียนให้</p><button>ปุ่มตัวอย่าง</button><div class="card">การ์ดตัวอย่าง (.card)</div></body></html>`;
  }
  return code;
}

function CodeBlock({
  lang,
  code,
  onPreview
}: {
  lang: string;
  code: string;
  onPreview: (lang: string, code: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard ไม่พร้อม */
    }
  };
  const download = () => {
    const ext = (lang || 'txt').toLowerCase().replace(/[^a-z0-9]/g, '') || 'txt';
    const url = URL.createObjectURL(new Blob([code], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `meovv-ai-code.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="my-2 min-w-0 overflow-hidden rounded-2xl border border-white/12 bg-black/50">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-white/[0.04] px-3 py-1.5">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wide text-zinc-400">
          <Code2 className="h-3.5 w-3.5" />
          {lang || 'code'}
        </span>
        <span className="flex items-center gap-1">
          {isPreviewable(lang, code) && (
            <button
              type="button"
              onClick={() => onPreview(lang, code)}
              className="inline-flex items-center gap-1 rounded-full bg-pink-500/90 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer hover:bg-pink-500"
            >
              <Eye className="h-3 w-3" /> พรีวิว
            </button>
          )}
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-1 rounded-full bg-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-zinc-200 cursor-pointer hover:bg-white/[0.14]"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
            {copied ? 'คัดลอกแล้ว' : 'คัดลอก'}
          </button>
          <button
            type="button"
            onClick={download}
            aria-label="ดาวน์โหลดโค้ด"
            className="inline-flex items-center rounded-full bg-white/[0.07] px-2 py-1 text-zinc-200 cursor-pointer hover:bg-white/[0.14]"
          >
            <Download className="h-3 w-3" />
          </button>
        </span>
      </div>
      <pre className="max-h-96 overflow-auto p-3 font-mono text-[12.5px] leading-relaxed text-zinc-100">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function Markdown({
  text,
  onPreview
}: {
  text: string;
  onPreview: (lang: string, code: string) => void;
}) {
  const blocks = useMemo(() => {
    const lines = text.split('\n');
    const out: React.ReactNode[] = [];
    let i = 0;
    let key = 0;
    const nextKey = () => `md-${key++}`;
    while (i < lines.length) {
      const line = lines[i];
      const fence = line.match(/^```(\w*)\s*$/);
      if (fence) {
        const buf: string[] = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) buf.push(lines[i++]);
        i++;
        out.push(<CodeBlock key={nextKey()} lang={fence[1] || ''} code={buf.join('\n')} onPreview={onPreview} />);
        continue;
      }
      if (!line.trim()) {
        i++;
        continue;
      }
      const heading = line.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        const level = heading[1].length;
        const cls =
          level === 1
            ? 'text-lg font-extrabold'
            : level === 2
              ? 'text-base font-extrabold'
              : 'text-sm font-bold';
        out.push(
          <p key={nextKey()} className={`${cls} mt-3 mb-1 text-white break-words`}>
            {renderInline(heading[2], nextKey())}
          </p>
        );
        i++;
        continue;
      }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        out.push(<hr key={nextKey()} className="my-3 border-white/12" />);
        i++;
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1])) {
        const splitRow = (r: string) =>
          r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        const head = splitRow(line);
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(splitRow(lines[i++]));
        out.push(
          <div key={nextKey()} className="my-2 max-w-full overflow-x-auto rounded-2xl border border-white/12">
            <table className="w-full min-w-[320px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="bg-white/[0.07]">
                  {head.map((h, hi) => (
                    <th key={hi} className="border-b border-white/12 px-3 py-2 font-bold text-white">
                      {renderInline(h, `${nextKey()}-h${hi}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, ri) => (
                  <tr key={ri} className={ri % 2 ? 'bg-white/[0.03]' : ''}>
                    {row.map((cell, ci) => (
                      <td key={ci} className="border-b border-white/[0.07] px-3 py-2 align-top break-words">
                        {renderInline(cell, `${nextKey()}-r${ri}c${ci}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }
      if (/^\s*>\s?/.test(line)) {
        const buf: string[] = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
        out.push(
          <blockquote
            key={nextKey()}
            className="my-2 border-l-4 border-pink-400/60 bg-white/[0.04] px-3 py-2 text-zinc-200 rounded-r-2xl break-words"
          >
            {renderInline(buf.join(' '), nextKey())}
          </blockquote>
        );
        continue;
      }
      if (/^\s*[-*+]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(lines[i++].replace(/^\s*[-*+]\s+/, ''));
        }
        out.push(
          <ul key={nextKey()} className="my-1.5 list-disc space-y-1 pl-5 break-words">
            {items.map((item, ii) => (
              <li key={ii}>{renderInline(item, `${nextKey()}-li${ii}`)}</li>
            ))}
          </ul>
        );
        continue;
      }
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ''));
        }
        out.push(
          <ol key={nextKey()} className="my-1.5 list-decimal space-y-1 pl-5 break-words">
            {items.map((item, ii) => (
              <li key={ii}>{renderInline(item, `${nextKey()}-ol${ii}`)}</li>
            ))}
          </ol>
        );
        continue;
      }
      const buf = [line];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^```/.test(lines[i]) &&
        !/^#{1,4}\s/.test(lines[i]) &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i]) &&
        !/^\s*>/.test(lines[i]) &&
        !/^\s*\|.*\|\s*$/.test(lines[i])
      ) {
        buf.push(lines[i++]);
      }
      out.push(
        <p key={nextKey()} className="my-1.5 leading-relaxed break-words whitespace-pre-wrap">
          {renderInline(buf.join('\n'), nextKey())}
        </p>
      );
    }
    return out;
  }, [text, onPreview]);
  return <div className="min-w-0 text-[14.5px] text-zinc-100">{blocks}</div>;
}

/* ------------------------------------------------------------ main page */

const DEVICE_KEY = 'meovv_ai_device_id_v1';

function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY) || '';
    if (!id) {
      id = uid() + uid();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

/** fetch ไป endpoint meovv AI พร้อมรหัสเครื่อง (ช่วยแขกคงโควตา/ประวัติเครื่องเดิม) */
function aiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  const did = deviceId();
  if (did) headers.set('x-device-id', did);
  if (did) headers.set('x-meovv-device-id', did);
  return fetch(path, { credentials: 'include', ...init, headers });
}

interface Settings {
  modelId: string;
  personaId: string;
  compareOn: boolean;
  compareModelId: string;
  mode: ChatMode;
  autoRead: boolean;
}

export function AiPage() {
  const { auth, openAuthModal, showToast } = useApp();

  const [models, setModels] = useState<AiModel[]>(FALLBACK_MODELS);
  const [personas, setPersonas] = useState<AiPersona[]>(FALLBACK_PERSONAS);
  const [catalogLive, setCatalogLive] = useState<boolean | null>(null);
  const [appVersion, setAppVersion] = useState('');
  const [meLive, setMeLive] = useState<boolean | null>(null);
  const [quota, setQuota] = useState<AiQuota | null>(null);
  const [serverMemories, setServerMemories] = useState<AiMemory[]>([]);
  const [imageReady, setImageReady] = useState<boolean | null>(null);
  const [conversations, setConversations] = useState<AiConversation[]>(() =>
    loadJson<AiConversation[]>(LOCAL_CONV_KEY, [])
  );
  const [activeConvId, setActiveConvId] = useState<string>('');
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [convNotice, setConvNotice] = useState('');
  const [input, setInput] = useState(() => loadJson<Record<string, string>>(DRAFTS_KEY, {})['new'] || '');
  const [nearBottom, setNearBottom] = useState(true);
  const [unseenCount, setUnseenCount] = useState(0);
  const [attachments, setAttachments] = useState<AiAttachment[]>([]);
  const [failedFiles, setFailedFiles] = useState<FailedFile[]>([]);
  const [readingFiles, setReadingFiles] = useState(false);
  const [sending, setSending] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [preview, setPreview] = useState<{ lang: string; code: string } | null>(null);
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState('');
  const [memoryDraft, setMemoryDraft] = useState('');
  const [localMemories, setLocalMemories] = useState<string[]>(() => loadJson<string[]>(LOCAL_MEMORY_KEY, []));
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [settings, setSettings] = useState<Settings>(() => {
    const saved = loadJson<Partial<Settings>>(SETTINGS_KEY, {});
    return {
      modelId: typeof saved.modelId === 'string' ? saved.modelId : '',
      personaId: typeof saved.personaId === 'string' && saved.personaId ? saved.personaId : FALLBACK_PERSONAS[0].id,
      compareOn: saved.compareOn === true,
      compareModelId: typeof saved.compareModelId === 'string' ? saved.compareModelId : '',
      mode: ['chat', 'web', 'deep', 'image'].includes(saved.mode || '') ? (saved.mode as ChatMode) : 'chat',
      autoRead: saved.autoRead === true
    };
  });

  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const lastPayloadRef = useRef<{ text: string; atts: AiAttachment[]; mode: ChatMode } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const activeConvRef = useRef(activeConvId);
  activeConvRef.current = activeConvId;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const nearBottomRef = useRef(true);
  const lastCountedMsgRef = useRef('');
  const draftsRef = useRef<Record<string, string>>(loadJson<Record<string, string>>(DRAFTS_KEY, {}));
  const draftKeyOf = (convId: string) => convId || 'new';

  const { modelId, personaId, compareOn, compareModelId, mode, autoRead } = settings;
  const patchSettings = useCallback((patch: Partial<Settings>) => {
    setSettings(prev => {
      const next = { ...prev, ...patch };
      saveJson(SETTINGS_KEY, next);
      return next;
    });
  }, []);

  const activeModel = models.find(m => m.id === modelId) || models[0];
  const compareModel = models.find(m => m.id === compareModelId) || models[1] || models[0];
  // เทียบได้เฉพาะเมื่อมีโมเดลพร้อมใช้อย่างน้อย 2 ตัวและตัวเทียบต่างจากตัวหลัก
  // มีโมเดลเดียวโหมดเทียบต้องปิดเอง ไม่ค้างเปิดแล้วส่งข้อความไม่ได้
  const availableModels = models.filter(m => m.available);
  const canCompare = availableModels.length >= 2;
  const compareEffective = compareOn && canCompare && compareModelId !== modelId;
  const activePersona = personas.find(p => p.id === personaId) || personas[0];
  const modelGroups = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    const groups = new Map<string, AiModel[]>();
    for (const m of models) {
      if (q && !`${m.name} ${m.id} ${m.description} ${m.group}`.toLowerCase().includes(q)) continue;
      const arr = groups.get(m.group) || [];
      arr.push(m);
      groups.set(m.group, arr);
    }
    return [...groups.entries()];
  }, [models, modelSearch]);

  // ล็อกอินอยู่จริงต้องไม่โชว์แขก แม้โควตาก้อนเก่าตอนยังไม่ล็อกอินจะค้างอยู่
  const isGuest = auth?.authenticated ? false : quota?.isGuest ?? true;
  const planLabel = isGuest ? 'แขก' : quota?.planLabel && quota.planLabel !== 'แขก' ? quota.planLabel : 'สมาชิก';
  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Rec).SpeechRecognition || (window as unknown as Rec).webkitSpeechRecognition);
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  /* ---------------------------------------------------------- data load */

  const applyMe = useCallback((json: unknown) => {
    const root = unwrap(json);
    const q = parseQuota(root);
    if (q) setQuota(q);
    setServerMemories(parseMemories(root));
    const serverConvs = parseConversations(root);
    if (serverConvs.length) {
      setConversations(prev => {
        const localById = new Map(prev.map(c => [c.id, c]));
        const merged = serverConvs.map(sc => {
          const local = localById.get(sc.id);
          return {
            ...sc,
            title: sc.title !== 'บทสนทนาไม่มีชื่อ' ? sc.title : local?.title || sc.title,
            messages: sc.messages && sc.messages.length ? sc.messages : local?.messages
          };
        });
        const serverIds = new Set(serverConvs.map(c => c.id));
        const localOnly = prev.filter(c => !c.fromServer && !serverIds.has(c.id));
        const all = [...merged, ...localOnly].slice(0, 60);
        saveJson(LOCAL_CONV_KEY, all);
        return all;
      });
    }
    return q;
  }, []);

  const refreshMe = useCallback(async (): Promise<AiQuota | null> => {
    try {
      const res = await aiFetch('/api/meovv-ai/me', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) {
        setMeLive(false);
        return null;
      }
      setMeLive(true);
      return applyMe(json);
    } catch {
      setMeLive(false);
      return null;
    }
  }, [applyMe]);

  const loadCatalog = useCallback(async () => {
    try {
      const res = await aiFetch('/api/meovv-ai/catalog', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) throw new Error('catalog failed');
      const parsed = parseCatalog(json);
      if (parsed.imageReady !== null) setImageReady(parsed.imageReady);
      if (parsed.appVersion) setAppVersion(parsed.appVersion);
      if (parsed.models.length) {
        setModels(parsed.models);
        setSettings(prev => {
          const next = { ...prev };
          if (!parsed.models.some(m => m.id === next.modelId)) {
            next.modelId =
              parsed.models.find(m => m.id === parsed.defaultModelId && m.available)?.id ||
              parsed.models.find(m => m.available)?.id ||
              parsed.models[0].id;
          }
          const available = parsed.models.filter(m => m.available);
          if (!parsed.models.some(m => m.id === next.compareModelId) || next.compareModelId === next.modelId) {
            next.compareModelId =
              available.find(m => m.id !== next.modelId)?.id || parsed.models[0].id;
          }
          if (available.length < 2 || next.compareModelId === next.modelId) {
            next.compareOn = false;
          }
          saveJson(SETTINGS_KEY, next);
          return next;
        });
      }
      if (parsed.personas.length) {
        setPersonas(parsed.personas);
        setSettings(prev => {
          if (parsed.personas.some(p => p.id === prev.personaId)) return prev;
          const next = {
            ...prev,
            personaId:
              parsed.personas.find(p => p.id === parsed.defaultPersonaId)?.id || parsed.personas[0].id
          };
          saveJson(SETTINGS_KEY, next);
          return next;
        });
      }
      setCatalogLive(parsed.models.length > 0);
    } catch {
      setCatalogLive(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
    void refreshMe();
  }, [loadCatalog, refreshMe]);

  // ล็อกอินหรือออกจากระบบหลังเปิดหน้านี้ โควตาต้องเปลี่ยนตามทันที
  // เดิมโหลดครั้งเดียวตอนเปิดหน้า ป้ายแขกกับตัวเลขโควตาแขกจึงค้างอยู่
  const authIdentity = auth?.authenticated ? String(auth.user?.id || 'member') : 'guest';
  const firstAuthIdentityRef = useRef(authIdentity);
  useEffect(() => {
    if (firstAuthIdentityRef.current === authIdentity) return;
    firstAuthIdentityRef.current = authIdentity;
    void refreshMe();
    void loadCatalog();
  }, [authIdentity, refreshMe, loadCatalog]);

  // บันทึกร่างของห้องปัจจุบันทุกครั้งที่พิมพ์ สลับห้องหรือรีเฟรชแล้วกลับมาเจอเดิม
  useEffect(() => {
    const key = draftKeyOf(activeConvRef.current);
    if (input) draftsRef.current[key] = input;
    else delete draftsRef.current[key];
    saveJson(DRAFTS_KEY, draftsRef.current);
  }, [input]);

  // สลับห้อง: ดึงร่างของห้องนั้นกลับมา และเริ่มที่ข้อความล่าสุด
  useEffect(() => {
    setInput(draftsRef.current[draftKeyOf(activeConvId)] || '');
    nearBottomRef.current = true;
    setNearBottom(true);
    setUnseenCount(0);
    const el = scrollRef.current;
    if (el) requestAnimationFrame(() => el.scrollTo({ top: el.scrollHeight }));
  }, [activeConvId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const last = messages[messages.length - 1];
    if (nearBottomRef.current || last?.role === 'user') {
      el.scrollTo({ top: el.scrollHeight, behavior: last?.role === 'user' ? 'smooth' : 'auto' });
      setUnseenCount(0);
    } else if (last?.role === 'assistant' && last.content && lastCountedMsgRef.current !== last.id) {
      lastCountedMsgRef.current = last.id;
      setUnseenCount(count => count + 1);
    }
  }, [messages, sending]);

  const handleChatScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    nearBottomRef.current = near;
    setNearBottom(near);
    if (near) setUnseenCount(0);
  };

  const scrollToLatest = () => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    nearBottomRef.current = true;
    setNearBottom(true);
    setUnseenCount(0);
  };

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      recognitionRef.current?.stop();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  /* ------------------------------------------------------- conversations */

  const persistConversation = useCallback((convId: string, title: string, msgs: AiMessage[], fromServer: boolean) => {
    const slim = msgs.slice(-80).map(m => ({
      ...m,
      imageUrl: m.imageUrl && m.imageUrl.startsWith('data:') && m.imageUrl.length > 300000 ? undefined : m.imageUrl
    }));
    setConversations(prev => {
      const rest = prev.filter(c => c.id !== convId);
      const next = [
        { id: convId, title, updatedAt: new Date().toISOString(), messages: slim, fromServer },
        ...rest
      ].slice(0, 60);
      saveJson(LOCAL_CONV_KEY, next);
      return next;
    });
  }, []);

  const newChat = useCallback(() => {
    abortRef.current?.abort();
    setActiveConvId('');
    setMessages([]);
    setConvNotice('');
    setSidebarOpen(false);
    textareaRef.current?.focus();
  }, []);

  const openConversation = useCallback(
    async (conv: AiConversation) => {
      abortRef.current?.abort();
      setActiveConvId(conv.id);
      setSidebarOpen(false);
      if (conv.messages && conv.messages.length) {
        setMessages(conv.messages);
        setConvNotice('');
        return;
      }
      setMessages([]);
      if (!conv.fromServer) {
        setConvNotice('');
        return;
      }
      setConvNotice('กำลังโหลดข้อความเดิมจากเซิร์ฟเวอร์…');
      try {
        const res = await aiFetch(`/api/meovv-ai/conversations/${encodeURIComponent(conv.id)}`, {
          cache: 'no-store'
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json) throw new Error('load failed');
        const root = unwrap(json);
        const msgs = pickArr(root, ['messages', 'history', 'turns'])
          .map(normalizeMessage)
          .filter((m): m is AiMessage => m !== null);
        if (activeConvRef.current !== conv.id) return;
        setMessages(msgs);
        setConvNotice(
          msgs.length ? '' : 'บทสนทนานี้ไม่มีข้อความให้แสดง แต่พิมพ์ต่อได้ เซิร์ฟเวอร์จำบริบทเดิมให้'
        );
        if (msgs.length) persistConversation(conv.id, conv.title, msgs, true);
      } catch {
        if (activeConvRef.current === conv.id) {
          setConvNotice(
            'โหลดข้อความเดิมจากเซิร์ฟเวอร์ไม่ได้ แต่พิมพ์ต่อในบทสนทนาเดิมได้ เซิร์ฟเวอร์ยังจำบริบทให้'
          );
        }
      }
    },
    [persistConversation]
  );

  const deleteConversation = useCallback(
    async (conv: AiConversation) => {
      if (confirmDeleteId !== conv.id) {
        setConfirmDeleteId(conv.id);
        window.setTimeout(() => setConfirmDeleteId(cur => (cur === conv.id ? '' : cur)), 3500);
        return;
      }
      setConfirmDeleteId('');
      if (conv.fromServer) {
        try {
          const res = await aiFetch(`/api/meovv-ai/conversations/${encodeURIComponent(conv.id)}`, {
            method: 'DELETE'
          });
          if (!res.ok) {
            const json = await res.json().catch(() => null);
            showToast(errorMessage(json, res.status), 'error');
            return;
          }
        } catch {
          showToast('ลบจากเซิร์ฟเวอร์ไม่ได้ เครือข่ายมีปัญหา ลองอีกครั้ง', 'error');
          return;
        }
      }
      setConversations(prev => {
        const next = prev.filter(c => c.id !== conv.id);
        saveJson(LOCAL_CONV_KEY, next);
        return next;
      });
      delete draftsRef.current[conv.id];
      saveJson(DRAFTS_KEY, draftsRef.current);
      if (activeConvRef.current === conv.id) {
        setActiveConvId('');
        setMessages([]);
        setConvNotice('');
      }
      showToast('ลบบทสนทนาแล้ว', 'success');
    },
    [confirmDeleteId, showToast]
  );

  /* -------------------------------------------------------------- quota */

  const settleQuota = useCallback(
    async (responseRoot: Rec | null, kind: 'chat' | 'image' = 'chat') => {
      const fromResponse = responseRoot ? parseQuota(responseRoot) : null;
      if (fromResponse && (fromResponse.remaining !== null || fromResponse.used !== null)) {
        setQuota(prev => ({ ...(prev || fromResponse), ...fromResponse }));
        return;
      }
      const fresh = await refreshMe();
      if (!fresh) {
        /* ตอบสำเร็จแต่ดึงโควตาใหม่ไม่ได้ — ลดตัวนับในเครื่อง 1 ครั้งตามจริงที่เพิ่งใช้ไป */
        setQuota(prev => {
          if (!prev) return prev;
          if (kind === 'image') {
            return {
              ...prev,
              imageUsed: prev.imageUsed !== null ? prev.imageUsed + 1 : prev.imageUsed,
              imageRemaining:
                prev.imageRemaining !== null ? Math.max(0, prev.imageRemaining - 1) : prev.imageRemaining
            };
          }
          return {
            ...prev,
            used: prev.used !== null ? prev.used + 1 : prev.used,
            remaining: prev.remaining !== null ? Math.max(0, prev.remaining - 1) : prev.remaining
          };
        });
      }
    },
    [refreshMe]
  );

  /* --------------------------------------------------------------- voice */

  const toggleListening = useCallback(() => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const Ctor = ((window as unknown as Rec).SpeechRecognition || (window as unknown as Rec).webkitSpeechRecognition) as
      | (new () => Rec)
      | undefined;
    if (!Ctor) {
      showToast('เบราว์เซอร์นี้ไม่รองรับการพูดเป็นข้อความ ลอง Chrome บนมือถือ/คอม', 'warn');
      return;
    }
    const rec = new Ctor() as Rec & {
      lang: string;
      interimResults: boolean;
      continuous: boolean;
      onresult: ((e: Rec) => void) | null;
      onend: (() => void) | null;
      onerror: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
    rec.lang = 'th-TH';
    rec.interimResults = true;
    rec.continuous = false;
    const base = input.trim() ? `${input.trim()} ` : '';
    rec.onresult = (e: Rec) => {
      const results = e.results as ArrayLike<{ 0: { transcript: string } }>;
      let transcript = '';
      for (let i = 0; i < results.length; i++) transcript += results[i][0].transcript;
      setInput(base + transcript);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => {
      setListening(false);
      showToast('ฟังเสียงไม่สำเร็จ เช็กสิทธิ์ไมโครโฟนแล้วลองใหม่', 'warn');
    };
    recognitionRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      showToast('เริ่มฟังเสียงไม่ได้ ลองอีกครั้ง', 'warn');
    }
  }, [input, listening, showToast]);

  const speak = useCallback(
    (msg: AiMessage) => {
      if (!ttsSupported) {
        showToast('เบราว์เซอร์นี้ไม่อ่านออกเสียงให้', 'warn');
        return;
      }
      if (speakingId === msg.id) {
        window.speechSynthesis.cancel();
        setSpeakingId('');
        return;
      }
      window.speechSynthesis.cancel();
      const clean = msg.content
        .replace(/```[\s\S]*?```/g, ' โค้ดตัวอย่าง ')
        .replace(/[#>*_`~\[\]()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 4000);
      if (!clean) return;
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = 'th-TH';
      utter.rate = 1.02;
      const thaiVoice = window.speechSynthesis.getVoices().find(v => v.lang.toLowerCase().startsWith('th'));
      if (thaiVoice) utter.voice = thaiVoice;
      utter.onend = () => setSpeakingId('');
      utter.onerror = () => setSpeakingId('');
      setSpeakingId(msg.id);
      window.speechSynthesis.speak(utter);
    },
    [speakingId, ttsSupported, showToast]
  );

  /* ---------------------------------------------------------------- send */

  const updateMessage = useCallback((id: string, patch: Partial<AiMessage>) => {
    setMessages(prev => prev.map(m => (m.id === id ? { ...m, ...patch } : m)));
  }, []);

  const sendChat = useCallback(
    async (text: string, atts: AiAttachment[], sendMode: ChatMode) => {
      const s = settingsRef.current;
      const useCompare = s.compareOn && s.compareModelId !== s.modelId;
      if (s.compareOn && !useCompare) {
        patchSettings({ compareOn: false });
        showToast('ตอนนี้มีโมเดลพร้อมใช้ตัวเดียว ปิดโหมดเทียบให้แล้ว ส่งแบบโมเดลเดียวต่อเลย', 'info');
      }
      if (text.length > 3900) {
        showToast(`ข้อความยาว ${text.length.toLocaleString('th-TH')} ตัวอักษร เกินเพดานเซิร์ฟเวอร์ 4,000 ตัวอักษร ตัดให้สั้นลงหรือแนบเป็นไฟล์แทน`, 'warn');
        return;
      }
      const userMsg: AiMessage = {
        id: uid(),
        role: 'user',
        content: text || 'ช่วยอ่านไฟล์แนบนี้แล้วสรุปให้หน่อย',
        attachments: atts.length ? atts.map(a => a.name) : undefined
      };
      const assistantId = uid();
      const placeholder: AiMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        modelName: models.find(m => m.id === s.modelId)?.name || s.modelId
      };
      const baseMessages = [...messagesRef.current, userMsg];
      setMessages([...baseMessages, placeholder]);
      setSending(true);
      lastPayloadRef.current = { text, atts, mode: sendMode };

      /* เซิร์ฟเวอร์รับข้อความรวมไม่เกิน 4,000 ตัวอักษร — แบ่งงบให้ไฟล์แนบอย่างโปร่งใส */
      let budget = 3900 - (text || 'ช่วยอ่านไฟล์แนบนี้แล้วสรุปให้หน่อย').length;
      let cutOnSend = false;
      const fitted = atts.map(a => {
        const overhead = a.name.length * 2 + 80;
        const allow = Math.max(0, Math.min(a.text.length, budget - overhead));
        budget -= allow + overhead;
        if (allow < a.text.length) cutOnSend = true;
        return { ...a, text: a.text.slice(0, allow), truncated: a.truncated || allow < a.text.length };
      });
      if (cutOnSend) {
        showToast('ไฟล์แนบยาวเกินเพดานข้อความ 4,000 ตัวอักษรของเซิร์ฟเวอร์ ส่งเฉพาะส่วนต้นของไฟล์ไปก่อน', 'warn');
      }
      const attachmentBlock = fitted
        .map(
          a =>
            `\n\n--- ไฟล์แนบ: ${a.name} (${a.kindLabel}${a.truncated ? ', ตัดมาบางส่วนเพราะไฟล์ยาว' : ''}) ---\n${a.text}\n--- จบไฟล์แนบ: ${a.name} ---`
        )
        .join('');
      const controller = new AbortController();
      abortRef.current = controller;
      const startedAt = Date.now();

      try {
        const res = await aiFetch('/api/meovv-ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            message: `${text || 'ช่วยอ่านไฟล์แนบนี้แล้วสรุปให้หน่อย'}${attachmentBlock}`,
            personaId: s.personaId,
            modelId: s.modelId,
            conversationId: activeConvRef.current || undefined,
            compareModelId: useCompare ? s.compareModelId : undefined,
            webSearch: sendMode === 'web' || sendMode === 'deep',
            deepResearch: sendMode === 'deep',
            mode: sendMode,
            attachments: atts.map(a => ({ name: a.name, kind: a.kindLabel })),
            memory: localMemories,
            deviceId: deviceId()
          })
        });

        const contentType = res.headers.get('content-type') || '';
        let root: Rec = {};
        let streamedText = '';

        if (res.ok && (contentType.includes('text/event-stream') || contentType.includes('ndjson')) && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            for (const line of lines) {
              const payload = line.replace(/^data:\s*/, '').trim();
              if (!payload || payload === '[DONE]') continue;
              try {
                const chunk = unwrap(JSON.parse(payload));
                const delta =
                  pickStr(chunk, ['delta', 'chunk', 'token']) ||
                  (chunk.done || chunk.final ? '' : answerText(chunk));
                if (delta) {
                  streamedText += delta;
                  updateMessage(assistantId, { content: streamedText });
                }
                if (chunk.done || chunk.final || answerText(chunk)) root = { ...root, ...chunk };
              } catch {
                streamedText += payload;
                updateMessage(assistantId, { content: streamedText });
              }
            }
          }
        } else {
          const json = await res.json().catch(() => null);
          if (!res.ok) throw new Error(errorMessage(json, res.status));
          root = unwrap(json);
        }

        const results = pickArr(root, ['results', 'answers', 'replies', 'responses'])
          .map(item => asRec(item))
          .filter((r): r is Rec => r !== null);
        let primaryText = streamedText || answerText(root);
        let compare: AiMessage['compare'] = null;
        const sideName = (r: Rec, fallbackId: string) =>
          pickStr(r, ['label', 'modelName']) ||
          models.find(m => m.id === (pickStr(r, ['modelId']) || fallbackId))?.name ||
          pickStr(r, ['model']) ||
          fallbackId;
        if (results.length >= 2) {
          const [first, second] = results;
          const firstText = answerText(first);
          const secondText = answerText(second);
          primaryText =
            firstText ||
            `โมเดลหลักตอบไม่ได้: ${pickStr(first, ['error', 'reason']) || 'ไม่ทราบสาเหตุ'}`;
          compare = {
            modelName: sideName(second, s.compareModelId),
            content:
              secondText ||
              `โมเดลเทียบตอบไม่ได้: ${pickStr(second, ['error', 'reason']) || 'ไม่ทราบสาเหตุ'}`
          };
        } else {
          const cmp =
            asRec(root.compare) || asRec(root.comparison) || asRec(root.secondary) ||
            asRec(root.second) || asRec(root.compareResult);
          if (cmp && answerText(cmp)) {
            compare = {
              modelName:
                pickStr(cmp, ['label', 'modelName']) ||
                models.find(m => m.id === (pickStr(cmp, ['modelId']) || s.compareModelId))?.name ||
                s.compareModelId,
              content: answerText(cmp)
            };
          }
        }
        if (!primaryText && !compare?.content) {
          throw new Error('เซิร์ฟเวอร์ตอบกลับมาแต่ไม่มีเนื้อหาคำตอบ ลองส่งอีกครั้ง');
        }

        const convId =
          pickStr(root, ['conversationId', 'threadId', 'sessionId']) ||
          pickStr(asRec(root.conversation), ['id', 'conversationId']) ||
          activeConvRef.current ||
          `local-${uid()}`;
        const fromServer = !convId.startsWith('local-');
        const usedModelName =
          (results[0] ? pickStr(results[0], ['label', 'modelName']) : '') ||
          pickStr(root, ['modelName', 'usedModel']) ||
          models.find(m => m.id === s.modelId)?.name ||
          s.modelId;
        const actualModel = pickStr(root, ['model']);
        const usage = asRec(root.usage) || asRec(root.tokens);
        const totalTokens =
          pickNum(root, ['tokensUsed', 'totalTokens']) ||
          pickNum(usage, ['totalTokens', 'total_tokens', 'total']);
        const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
        const finalMsg: AiMessage = {
          id: assistantId,
          role: 'assistant',
          content: primaryText,
          modelName: usedModelName,
          compare,
          compareMissing: useCompare && !compare,
          imageUrl: imageFromResponse(root) || undefined,
          sources: parseSources(root),
          meta: `${usedModelName}${actualModel && actualModel !== usedModelName ? ` (${actualModel})` : ''} · ${seconds} วิ${totalTokens ? ` · ${totalTokens.toLocaleString('th-TH')} โทเคน` : ''}${sendMode === 'deep' ? ' · ค้นคว้าเชิงลึก' : sendMode === 'web' ? ' · ค้นเว็บ' : ''}${root.memorySaved ? ' · บันทึกความจำแล้ว' : ''}`
        };
        const finalMessages = [...baseMessages, finalMsg];
        setMessages(finalMessages);
        setActiveConvId(convId);
        setConvNotice('');
        const title =
          pickStr(asRec(root.conversation), ['title']) ||
          conversations.find(c => c.id === convId)?.title ||
          (text || atts[0]?.name || 'บทสนทนาใหม่').slice(0, 60);
        persistConversation(convId, title, finalMessages, fromServer);
        if (root.memorySaved) void refreshMe();
        await settleQuota(root);
        if (settingsRef.current.autoRead) speak(finalMsg);
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          setMessages(prev =>
            prev.map(m =>
              m.id === assistantId
                ? { ...m, content: m.content || 'หยุดการตอบแล้ว', stopped: true }
                : m
            )
          );
        } else {
          updateMessage(assistantId, {
            content: `ตอบไม่ได้: ${(err as Error).message}`,
            error: true
          });
          void refreshMe();
        }
      } finally {
        setSending(false);
        abortRef.current = null;
      }
    },
    [models, localMemories, conversations, persistConversation, settleQuota, refreshMe, speak, updateMessage, showToast, patchSettings]
  );

  const sendImage = useCallback(
    async (prompt: string) => {
      const s = settingsRef.current;
      const userMsg: AiMessage = { id: uid(), role: 'user', content: `สร้างรูป: ${prompt}` };
      const assistantId = uid();
      const baseMessages = [...messagesRef.current, userMsg];
      setMessages([
        ...baseMessages,
        { id: assistantId, role: 'assistant', content: '', modelName: 'meovv AI Image' }
      ]);
      setSending(true);
      lastPayloadRef.current = { text: prompt, atts: [], mode: 'image' };
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const res = await aiFetch('/api/meovv-ai/image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ prompt, modelId: s.modelId, personaId: s.personaId, deviceId: deviceId() })
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(errorMessage(json, res.status));
        const root = unwrap(json);
        const imageUrl = imageFromResponse(root);
        if (!imageUrl) {
          throw new Error(answerText(root) || 'เซิร์ฟเวอร์ตอบกลับมาแต่ไม่มีรูปภาพ ลองเปลี่ยนคำบรรยายแล้วสร้างใหม่');
        }
        const finalMsg: AiMessage = {
          id: assistantId,
          role: 'assistant',
          content: answerText(root) || `สร้างรูปให้แล้ว: ${prompt}`,
          modelName: pickStr(root, ['modelName', 'model']) || 'meovv AI Image',
          imageUrl,
          imagePrompt: prompt,
          meta: 'สร้างรูปด้วย meovv AI'
        };
        const finalMessages = [...baseMessages, finalMsg];
        setMessages(finalMessages);
        const convId =
          pickStr(root, ['conversationId']) || activeConvRef.current || `local-${uid()}`;
        setActiveConvId(convId);
        persistConversation(
          convId,
          conversations.find(c => c.id === convId)?.title || `รูป: ${prompt.slice(0, 50)}`,
          finalMessages,
          !convId.startsWith('local-')
        );
        await settleQuota(root, 'image');
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          updateMessage(assistantId, { content: 'หยุดสร้างรูปแล้ว', stopped: true });
        } else {
          updateMessage(assistantId, { content: `สร้างรูปไม่ได้: ${(err as Error).message}`, error: true });
          void refreshMe();
        }
      } finally {
        setSending(false);
        abortRef.current = null;
      }
    },
    [conversations, persistConversation, settleQuota, refreshMe, updateMessage]
  );

  const submit = useCallback(() => {
    const text = input.trim();
    if (sending) return;
    if (mode === 'image') {
      if (!text) {
        showToast('พิมพ์คำบรรยายรูปก่อน เช่น แมวขาวใส่หมวกเชฟ', 'warn');
        return;
      }
      setInput('');
      void sendImage(text);
      return;
    }
    if (!text && attachments.length === 0) return;
    const atts = attachments;
    setInput('');
    setAttachments([]);
    setFailedFiles([]);
    void sendChat(text, atts, mode);
  }, [input, sending, mode, attachments, sendChat, sendImage, showToast]);

  const retryLast = useCallback(() => {
    const last = lastPayloadRef.current;
    if (!last || sending) return;
    setMessages(prev => {
      const trimmed = [...prev];
      while (trimmed.length && trimmed[trimmed.length - 1].role === 'assistant') trimmed.pop();
      if (trimmed.length && trimmed[trimmed.length - 1].role === 'user') trimmed.pop();
      return trimmed;
    });
    /* รอ state อัปเดตก่อนส่งซ้ำ ไม่งั้นข้อความซ้ำสองชุด */
    window.setTimeout(() => {
      if (last.mode === 'image') void sendImage(last.text);
      else void sendChat(last.text, last.atts, last.mode);
    }, 60);
  }, [sending, sendChat, sendImage]);

  /* ---------------------------------------------------------------- files */

  const onPickFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      setReadingFiles(true);
      const ok: AiAttachment[] = [];
      const bad: FailedFile[] = [];
      for (const file of [...files].slice(0, 5)) {
        try {
          ok.push(await readAttachment(file));
        } catch (err) {
          bad.push({ id: uid(), name: file.name, reason: (err as Error).message });
        }
      }
      setAttachments(prev => [...prev, ...ok].slice(0, 5));
      setFailedFiles(prev => [...prev, ...bad]);
      setReadingFiles(false);
      if (ok.length) showToast(`อ่านไฟล์สำเร็จ ${ok.length} ไฟล์ พร้อมแนบไปกับคำถาม`, 'success');
      if (fileInputRef.current) fileInputRef.current.value = '';
    },
    [showToast]
  );

  const downloadImage = useCallback(
    async (url: string) => {
      try {
        if (url.startsWith('data:')) {
          const a = document.createElement('a');
          a.href = url;
          a.download = `meovv-ai-${Date.now()}.png`;
          a.click();
          return;
        }
        const res = await fetch(url);
        if (!res.ok) throw new Error('fetch failed');
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = `meovv-ai-${Date.now()}.png`;
        a.click();
        URL.revokeObjectURL(objectUrl);
      } catch {
        window.open(url, '_blank', 'noopener,noreferrer');
        showToast('ดาวน์โหลดตรงไม่ได้ เปิดรูปในแท็บใหม่ให้แล้ว กดค้างเพื่อบันทึก', 'warn');
      }
    },
    [showToast]
  );

  const addLocalMemory = useCallback(async () => {
    const note = memoryDraft.trim().slice(0, 300);
    if (!note) return;
    setMemoryDraft('');
    try {
      const res = await aiFetch('/api/meovv-ai/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: note, deviceId: deviceId() })
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json) {
        const root = unwrap(json);
        const list = parseMemories(root);
        if (list.length) setServerMemories(list);
        else void refreshMe();
        showToast('บันทึกความจำบนเซิร์ฟเวอร์แล้ว AI จะจำไว้ทุกช่องทาง', 'success');
        return;
      }
      throw new Error('server memory unavailable');
    } catch {
      setLocalMemories(prev => {
        const next = [...prev, note].slice(-20);
        saveJson(LOCAL_MEMORY_KEY, next);
        return next;
      });
      showToast('บันทึกความจำในเครื่องนี้แล้ว จะส่งไปพร้อมทุกคำถาม', 'success');
    }
  }, [memoryDraft, showToast, refreshMe]);

  const deleteServerMemory = useCallback(
    async (memory: AiMemory) => {
      if (!memory.id) return;
      try {
        const res = await aiFetch(`/api/meovv-ai/memory/${encodeURIComponent(memory.id)}`, {
          method: 'DELETE'
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(errorMessage(json, res.status));
        const list = json ? parseMemories(unwrap(json)) : [];
        if (list.length || (json && Array.isArray(unwrap(json).memories))) setServerMemories(list);
        else setServerMemories(prev => prev.filter(m => m.id !== memory.id));
        showToast('ลบความจำแล้ว', 'success');
      } catch (err) {
        showToast(`ลบความจำไม่ได้: ${(err as Error).message}`, 'error');
      }
    },
    [showToast]
  );

  const removeLocalMemory = useCallback((index: number) => {
    setLocalMemories(prev => {
      const next = prev.filter((_, i) => i !== index);
      saveJson(LOCAL_MEMORY_KEY, next);
      return next;
    });
  }, []);

  const onPreview = useCallback((lang: string, code: string) => setPreview({ lang, code }), []);

  /* ------------------------------------------------------------------ UI */

  const quotaPct =
    quota && quota.limit && quota.used !== null
      ? Math.min(100, Math.round((quota.used / quota.limit) * 100))
      : null;

  const renderQuotaCard = () => (
    <section aria-label="โควตา meovv AI" className="pb-4 border-b border-white/10">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-zinc-300">โควตาวันนี้</h2>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
            isGuest ? 'bg-amber-400/15 text-amber-200' : 'bg-emerald-400/15 text-emerald-200'
          }`}
        >
          {planLabel}
        </span>
      </div>
      {quota ? (
        <>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              key={quota.remaining ?? 'na'}
              className="home-demo-pop text-3xl font-extrabold tabular-nums leading-none text-white"
            >
              {quota.remaining !== null ? quota.remaining.toLocaleString('th-TH') : '—'}
            </span>
            <span className="text-xs text-zinc-300">ครั้งที่เหลือ</span>
          </div>
          <p className="mt-1.5 text-xs text-zinc-300 tabular-nums">
            ใช้ไป {quota.used !== null ? quota.used.toLocaleString('th-TH') : '—'}
            {quota.limit !== null ? ` / ${quota.limit.toLocaleString('th-TH')}` : ''}
            {quota.resetAt ? ` · รีเซ็ต ${formatWhen(quota.resetAt)}` : ''}
          </p>
          {quota.imageRemaining !== null && (
            <p className="mt-1 text-xs text-zinc-400 tabular-nums">
              รูปเหลือ {quota.imageRemaining.toLocaleString('th-TH')}
              {quota.imageLimit !== null ? ` / ${quota.imageLimit.toLocaleString('th-TH')}` : ''} รูป
            </p>
          )}
          {quotaPct !== null && (
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={quotaPct} aria-valuemin={0} aria-valuemax={100}>
              <div
                className={`h-full rounded-full transition-[width] duration-700 ${quotaPct >= 90 ? 'bg-rose-400' : quotaPct >= 70 ? 'bg-amber-300' : 'bg-pink-400'}`}
                style={{ width: `${quotaPct}%` }}
              />
            </div>
          )}
          {isGuest && (
            <button
              type="button"
              onClick={() => openAuthModal()}
              className="btn-glass mt-3 w-full rounded-full px-3 py-2 text-xs font-semibold cursor-pointer"
            >
              ล็อกอิน Discord เพิ่มโควตา
            </button>
          )}
        </>
      ) : (
        <p className="mt-2 text-xs leading-relaxed text-zinc-400">
          {meLive === false
            ? 'โหลดโควตาไม่ได้ตอนนี้'
            : 'กำลังโหลดโควตา…'}
        </p>
      )}
    </section>
  );

  const renderSidebar = () => (
    <div className="flex min-h-0 flex-col gap-4 pr-1">
      <button
        type="button"
        onClick={newChat}
        className="btn-glow-white inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold cursor-pointer"
      >
        <Plus className="h-4 w-4" /> แชทใหม่
      </button>

      {renderQuotaCard()}

      <section aria-label="ประวัติบทสนทนา" className="min-h-0 pb-4 border-b border-white/10">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
          <History className="h-3.5 w-3.5" /> ประวัติบทสนทนา
        </h2>
        <div className="mt-2 max-h-64 space-y-0.5 overflow-y-auto pr-1 lg:max-h-[34dvh]">
          {conversations.length === 0 && (
            <p className="py-2 text-xs leading-relaxed text-zinc-400">
              ยังไม่มีประวัติ เริ่มถามได้เลย
            </p>
          )}
          {conversations.map(conv => (
            <div
              key={conv.id}
              className={`group flex items-center gap-1 rounded-xl px-2 py-1 ${
                conv.id === activeConvId ? 'bg-white text-zinc-950' : 'hover:bg-white/[0.06]'
              }`}
            >
              <button
                type="button"
                onClick={() => void openConversation(conv)}
                className="min-w-0 flex-1 cursor-pointer px-1 py-1.5 text-left"
              >
                <span className={`block truncate text-[13px] font-medium ${conv.id === activeConvId ? 'text-zinc-950 font-semibold' : 'text-zinc-200'}`}>
                  {displayLegacyTestName(conv.title)}
                </span>
                {conv.updatedAt && (
                  <span className={`block text-xs ${conv.id === activeConvId ? 'text-zinc-600' : 'text-zinc-400'}`}>
                    {formatWhen(conv.updatedAt)}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => void deleteConversation(conv)}
                aria-label={`ลบบทสนทนา ${displayLegacyTestName(conv.title)}`}
                className={`shrink-0 rounded-full px-2 py-1.5 text-xs font-semibold cursor-pointer ${
                  confirmDeleteId === conv.id
                    ? 'bg-rose-500 text-white'
                    : conv.id === activeConvId
                      ? 'text-zinc-600 hover:bg-zinc-200'
                      : 'text-zinc-400 hover:bg-white/10 hover:text-rose-300'
                }`}
              >
                {confirmDeleteId === conv.id ? 'ลบ?' : <Trash2 className="h-3.5 w-3.5" />}
              </button>
            </div>
          ))}
        </div>
      </section>

      <section aria-label="ความจำของ AI" className="pb-2">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
          <Brain className="h-3.5 w-3.5" /> ความจำของ AI
        </h2>
        {serverMemories.length > 0 ? (
          <ul className="mt-2 space-y-1.5">
            {serverMemories.map((m, i) => (
              <li
                key={m.id || i}
                className="flex items-start gap-2 rounded-xl bg-white/[0.04] px-3 py-2 text-xs leading-relaxed text-zinc-200"
              >
                <span className="min-w-0 flex-1 break-words">{displayLegacyTestName(m.content)}</span>
                {m.id && (
                  <button
                    type="button"
                    onClick={() => void deleteServerMemory(m)}
                    aria-label="ลบความจำนี้จากเซิร์ฟเวอร์"
                    className="shrink-0 text-zinc-400 hover:text-rose-300 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            ยังไม่มีความจำที่บันทึกไว้
          </p>
        )}
        {localMemories.length > 0 && (
          <ul className="mt-2 space-y-1.5">
            {localMemories.map((m, i) => (
              <li
                key={i}
                className="flex items-start gap-2 rounded-xl bg-pink-500/[0.08] px-3 py-2 text-xs leading-relaxed text-zinc-200"
              >
                <span className="min-w-0 flex-1 break-words">{m}</span>
                <button
                  type="button"
                  onClick={() => removeLocalMemory(i)}
                  aria-label="ลบโน้ตความจำนี้"
                  className="shrink-0 text-zinc-400 hover:text-rose-300 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 flex gap-1.5">
          <input
            value={memoryDraft}
            onChange={e => setMemoryDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') void addLocalMemory();
            }}
            placeholder="เช่น ชอบคำตอบสั้น ๆ"
            className="glass-input min-w-0 flex-1 rounded-full px-3 py-2 text-xs"
            maxLength={300}
          />
          <button
            type="button"
            onClick={() => void addLocalMemory()}
            className="btn-glass shrink-0 rounded-full px-3 py-2 text-xs font-semibold cursor-pointer"
          >
            จำไว้
          </button>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
          หรือพิมพ์ “จำไว้ว่า …” ในแชทได้เลย
        </p>
      </section>
    </div>
  );

  const modeButton = (value: ChatMode, label: string, Icon: typeof Globe, hint: string) => (
    <button
      key={value}
      type="button"
      title={hint}
      aria-pressed={mode === value}
      onClick={() => patchSettings({ mode: mode === value ? 'chat' : value })}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
        mode === value
          ? 'bg-white text-zinc-950'
          : 'bg-white/[0.06] border border-white/12 text-zinc-200 hover:bg-white/[0.12]'
      }`}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );

  return (
    <div className="mx-auto w-full max-w-[1440px] px-3 pt-2 pb-3 sm:px-5">
      <div className="grid items-start gap-6 lg:grid-cols-[270px_minmax(0,1fr)]">
        {/* Sidebar desktop — hairline divider แทนกล่องซ้อน */}
        <aside className="sticky top-[4.5rem] hidden max-h-[calc(100dvh-5.5rem)] overflow-y-auto border-r border-white/10 pr-5 lg:block">
          {renderSidebar()}
        </aside>

        {/* Sidebar drawer mobile */}
        {sidebarOpen && (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-label="ประวัติและความจำ">
            <button
              type="button"
              aria-label="ปิดแถบประวัติ"
              onClick={() => setSidebarOpen(false)}
              className="absolute inset-0 bg-black/70 backdrop-blur-sm cursor-pointer"
            />
            <div className="absolute inset-y-0 left-0 w-[min(88vw,340px)] overflow-y-auto bg-[#0a0a10]/95 p-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
              <div className="mb-3 flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-extrabold text-white">
                  <img src={BRAND_AVATAR_URL} alt="" className="h-7 w-7 rounded-full object-cover border border-white/25" />
                  meovv AI
                </span>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label="ปิด"
                  className="rounded-full bg-white/10 p-2 text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {renderSidebar()}
            </div>
          </div>
        )}

        {/* Main chat area — โล่งสบายตา ไม่เป็นกล่องดำซ้อนกล่อง */}
        <section className="flex h-[calc(100dvh-11.5rem)] min-h-[420px] min-w-0 flex-col overflow-hidden lg:h-[calc(100dvh-5.5rem)]">
          {/* Header */}
          <header className="shrink-0 border-b border-white/10 pb-3 pt-1">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="เปิดประวัติบทสนทนา"
                className="rounded-full bg-white/[0.06] border border-white/12 p-2 text-zinc-100 cursor-pointer lg:hidden"
              >
                <History className="h-4 w-4" />
              </button>
              <img
                src={BRAND_AVATAR_URL}
                alt="meovv AI"
                className="h-9 w-9 shrink-0 rounded-full object-cover border border-white/15"
              />
              <div className="min-w-0 flex-1">
                <h1 className="flex flex-wrap items-center gap-x-2 text-base font-extrabold leading-tight text-white sm:text-lg">
                  meovv AI
                </h1>
                <p className="text-xs text-zinc-300">
                  {models.length > 0
                    ? `${models.length} โมเดล · คุยไทย สร้างรูป ค้นเว็บ`
                    : catalogLive === null
                      ? 'กำลังโหลดรายชื่อโมเดล…'
                      : 'ยังไม่มีโมเดลพร้อมใช้ตอนนี้'}
                </p>
              </div>
              {/* มือถือแสดงโควตาตรงนี้ที่เดียว (เดสก์ท็อปอยู่ที่แถบซ้ายแล้ว ไม่ซ้ำสองที่) */}
              <div className="shrink-0 text-right lg:hidden">
                <div className="text-xs text-zinc-400">เหลือ</div>
                <div
                  key={quota?.remaining ?? 'na'}
                  className="home-demo-pop text-lg font-extrabold tabular-nums leading-none text-white"
                >
                  {quota?.remaining !== null && quota?.remaining !== undefined
                    ? quota.remaining.toLocaleString('th-TH')
                    : '—'}
                </div>
              </div>
              {(catalogLive === false || meLive === false) && (
                <button
                  type="button"
                  onClick={() => {
                    void loadCatalog();
                    void refreshMe();
                  }}
                  className="btn-glass inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" /> โหลดใหม่
                </button>
              )}
            </div>

            {/* Model + compare row */}
            <div className="relative mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setModelPickerOpen(v => !v)}
                aria-expanded={modelPickerOpen}
                className="inline-flex min-w-0 items-center gap-2 rounded-full bg-white text-zinc-950 px-3.5 py-2 text-xs font-extrabold cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-pink-600" />
                <span className="max-w-[42vw] truncate sm:max-w-none">{activeModel?.name || 'เลือกโมเดล'}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              </button>

              <button
                type="button"
                aria-pressed={compareEffective}
                disabled={!canCompare}
                title={canCompare ? undefined : 'ตอนนี้มีโมเดลพร้อมใช้ตัวเดียว เทียบไม่ได้'}
                onClick={() => patchSettings({ compareOn: !compareEffective })}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold ${
                  !canCompare
                    ? 'bg-white/[0.03] border border-white/[0.07] text-zinc-500 cursor-not-allowed'
                    : compareEffective
                      ? 'bg-violet-500 text-white cursor-pointer'
                      : 'bg-white/[0.06] border border-white/12 text-zinc-200 hover:bg-white/[0.12] cursor-pointer'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" /> เทียบโมเดล
              </button>
              {availableModels.length === 1 && (
                <span className="text-[11px] text-zinc-500">มีโมเดลพร้อมใช้ตัวเดียว เทียบไม่ได้ตอนนี้</span>
              )}

              {compareEffective && (
                <label className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-zinc-300">
                  <span className="shrink-0">เทียบกับ</span>
                  <select
                    value={compareModelId}
                    onChange={e => patchSettings({ compareModelId: e.target.value })}
                    className="glass-input max-w-[46vw] truncate rounded-full px-3 py-2 text-xs font-bold cursor-pointer sm:max-w-[220px]"
                    aria-label="เลือกโมเดลที่สองสำหรับเทียบ"
                  >
                    {[...new Map(models.map(m => [m.group, models.filter(x => x.group === m.group)])).entries()].map(
                      ([group, list]) => (
                        <optgroup key={group} label={group} className="bg-zinc-900">
                          {list.map(m => (
                            <option key={m.id} value={m.id} disabled={!m.available || m.id === modelId} className="bg-zinc-900">
                              {m.name}
                              {m.available ? '' : ' (ปิดอยู่)'}
                            </option>
                          ))}
                        </optgroup>
                      )
                    )}
                  </select>
                </label>
              )}

              <label className="ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-zinc-400">
                <input
                  type="checkbox"
                  checked={autoRead}
                  onChange={e => patchSettings({ autoRead: e.target.checked })}
                  className="h-3.5 w-3.5 accent-pink-500"
                />
                อ่านคำตอบออกเสียง
              </label>

              {modelPickerOpen && (
                <>
                  <button
                    type="button"
                    aria-label="ปิดตัวเลือกโมเดล"
                    onClick={() => setModelPickerOpen(false)}
                    className="fixed inset-0 z-20 cursor-default"
                  />
                  <div className="glass-panel-elevated absolute left-0 top-full z-30 mt-2 max-h-[62dvh] w-[min(92vw,600px)] overflow-y-auto rounded-3xl p-3">
                    <div className="sticky top-0 z-10 -m-1 mb-2 bg-[#101016]/95 p-1 backdrop-blur">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                        <input
                          value={modelSearch}
                          onChange={e => setModelSearch(e.target.value)}
                          placeholder={models.length > 0 ? `ค้นหาใน ${models.length} โมเดล…` : 'ค้นหาโมเดล…'}
                          className="glass-input w-full rounded-full py-2.5 pl-9 pr-3 text-sm"
                        />
                      </div>
                    </div>
                    {modelGroups.length === 0 && (
                      <p className="px-2 py-4 text-center text-sm text-zinc-400">
                        {models.length === 0
                          ? catalogLive === null
                            ? 'กำลังโหลดรายชื่อโมเดล…'
                            : 'ยังไม่มีโมเดลพร้อมใช้ตอนนี้'
                          : 'ไม่พบโมเดลที่ค้นหา'}
                      </p>
                    )}
                    {modelGroups.map(([group, list]) => (
                      <div key={group} className="mb-3">
                        <h3 className="px-1 pb-1.5 text-[11px] font-extrabold uppercase tracking-wider text-pink-300">
                          {group} · {list.length} ตัว
                        </h3>
                        <div className="grid gap-1.5 sm:grid-cols-2">
                          {list.map(m => (
                            <button
                              key={m.id}
                              type="button"
                              disabled={!m.available}
                              onClick={() => {
                                patchSettings(
                                  compareOn && compareModelId === m.id
                                    ? {
                                        modelId: m.id,
                                        compareModelId:
                                          models.find(x => x.id !== m.id && x.available)?.id || compareModelId
                                      }
                                    : { modelId: m.id }
                                );
                                setModelPickerOpen(false);
                              }}
                              className={`rounded-2xl border px-3 py-2.5 text-left cursor-pointer transition-colors ${
                                m.id === modelId
                                  ? 'border-pink-300/70 bg-pink-500/[0.14]'
                                  : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.09]'
                              } ${m.available ? '' : 'opacity-45 cursor-not-allowed'}`}
                            >
                              <span className="flex items-center gap-1.5 text-[13px] font-bold text-white">
                                <span className="min-w-0 flex-1 truncate">{m.name}</span>
                                {m.badge && (
                                  <span className="shrink-0 rounded-full bg-white/12 px-1.5 py-px text-[9px] font-extrabold uppercase text-zinc-200">
                                    {m.badge}
                                  </span>
                                )}
                                {m.id === modelId && <Check className="h-3.5 w-3.5 shrink-0 text-pink-300" />}
                              </span>
                              {m.description && (
                                <span className="mt-0.5 block truncate text-[11px] text-zinc-400">
                                  {m.description}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                    {catalogLive === false && (
                      <p className="rounded-2xl bg-amber-400/10 border border-amber-300/25 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
                        ยังไม่มีโมเดลที่ตั้งค่า key บนเซิร์ฟเวอร์นี้ หรือโหลดรายชื่อไม่ได้ — แอดมินตั้ง key ใน AI Studio Secrets แล้วเผยแพร่ใหม่ โมเดลที่ใช้ได้จริงจะปรากฏที่นี่
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* เปลี่ยนบุคลิก 8 ปุ่มสองแถวเป็นเมนูเลือกกะทัดรัด */}
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
                <span>บุคลิก</span>
                <select
                  value={personaId}
                  onChange={e => patchSettings({ personaId: e.target.value })}
                  aria-label="เลือกบุคลิก AI"
                  className="glass-input rounded-full px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {personas.map(p => (
                    <option key={p.id} value={p.id} className="bg-zinc-900">
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {activePersona?.description && (
                <span className="hidden text-xs text-zinc-400 md:inline">
                  {activePersona.description}
                </span>
              )}
            </div>
          </header>

          {/* Messages */}
          <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={scrollRef}
            onScroll={handleChatScroll}
            className={`min-h-0 flex-1 overflow-y-auto px-2 py-4 sm:px-5 sm:py-5 ${
              messages.length === 0 ? 'flex flex-col' : ''
            }`}
          >
            {messages.length === 0 ? (
              <div className="mx-auto my-auto w-full max-w-2xl py-2 text-center sm:py-3">
                <img
                  src={BRAND_AVATAR_URL}
                  alt=""
                  className="mx-auto h-12 w-12 rounded-full object-cover border border-white/20 sm:h-14 sm:w-14"
                />
                <h2 className="mt-3 pt-1 text-2xl font-extrabold leading-[1.45] text-white">อยากให้ช่วยอะไรดี</h2>
                <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-zinc-300">
                  ถามเป็นภาษาไทย แนบไฟล์ ค้นเว็บ หรือสั่งสร้างรูปได้เลย
                </p>
                <div className="mt-4 grid gap-2.5 text-left sm:mt-5 sm:grid-cols-2">
                  {SUGGESTIONS.map(s => (
                    <button
                      key={s.label}
                      type="button"
                      onClick={() => {
                        patchSettings({ mode: s.mode });
                        setInput(s.prompt);
                        textareaRef.current?.focus();
                      }}
                      className="rounded-2xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] hover:border-white/20 px-3.5 py-2.5 cursor-pointer transition-colors"
                    >
                      <span className="flex items-center gap-1.5 text-sm font-bold text-white">
                        {s.mode === 'image' ? (
                          <ImageIcon className="h-4 w-4 text-pink-300" />
                        ) : s.mode === 'deep' ? (
                          <ScanSearch className="h-4 w-4 text-violet-300" />
                        ) : s.mode === 'web' ? (
                          <Globe className="h-4 w-4 text-sky-300" />
                        ) : (
                          <WandSparkles className="h-4 w-4 text-amber-300" />
                        )}
                        {s.label}
                      </span>
                      <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-zinc-400">{s.prompt}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-4">
                {convNotice && (
                  <p className="rounded-2xl bg-sky-400/10 border border-sky-300/25 px-3 py-2 text-center text-xs text-sky-200">
                    {convNotice}
                  </p>
                )}
                {messages.map((msg, msgIndex) =>
                  msg.role === 'user' ? (
                    <div key={msg.id} className="flex justify-end">
                      <div className="msg-user min-w-0 max-w-[88%] rounded-[22px] rounded-br-md px-4 py-3 text-[15px] leading-relaxed sm:max-w-[75%]">
                        <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                        {msg.attachments && msg.attachments.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {msg.attachments.map(name => (
                              <span
                                key={name}
                                className="inline-flex max-w-full items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold"
                              >
                                <FileText className="h-3 w-3 shrink-0" />
                                <span className="truncate">{name}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div key={msg.id} className="flex gap-2.5">
                      <img
                        src={BRAND_AVATAR_URL}
                        alt=""
                        className="mt-1 h-8 w-8 shrink-0 rounded-full object-cover border border-white/20"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-bold text-zinc-400">
                          <span className="text-pink-300">meovv AI</span>
                          {msg.modelName && <span className="truncate">{msg.modelName}</span>}
                          {msg.meta && <span className="font-medium text-zinc-500">{msg.meta}</span>}
                        </div>

                        {msg.content === '' && sending ? (
                          <div role="status" aria-live="polite" className="mt-1.5 inline-flex items-center gap-2 rounded-[22px] rounded-tl-md bg-white/[0.06] border border-white/10 px-4 py-3 text-sm text-zinc-300">
                            <span aria-hidden="true" className="inline-flex items-end gap-1 text-pink-300">
                              <span className="typing-dot" />
                              <span className="typing-dot" />
                              <span className="typing-dot" />
                            </span>
                            {mode === 'image'
                              ? 'กำลังสร้างรูป…'
                              : mode === 'deep'
                                ? 'กำลังค้นคว้าเชิงลึก อาจใช้เวลาสักครู่…'
                                : mode === 'web'
                                  ? 'กำลังค้นเว็บและสรุป…'
                                  : 'กำลังคิด…'}
                          </div>
                        ) : msg.compare ? (
                          <div className="mt-1.5 grid min-w-0 gap-2 md:grid-cols-2">
                            {[
                              { name: msg.modelName || activeModel?.name || 'โมเดลหลัก', content: msg.content },
                              { name: msg.compare.modelName, content: msg.compare.content }
                            ].map((side, si) => (
                              <div
                                key={si}
                                className="min-w-0 rounded-[22px] rounded-tl-md bg-white/[0.055] border border-white/10 px-4 py-3"
                              >
                                <div className="mb-1.5 inline-flex rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-extrabold text-white">
                                  {si === 0 ? 'A' : 'B'} · {side.name}
                                </div>
                                <Markdown text={side.content} onPreview={onPreview} />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div
                            className={`mt-1.5 min-w-0 rounded-[22px] rounded-tl-md border px-4 py-3 ${
                              msg.error
                                ? 'border-rose-300/30 bg-rose-500/[0.09]'
                                : 'border-white/10 bg-white/[0.055]'
                            }`}
                          >
                            <Markdown text={msg.content} onPreview={onPreview} />
                            {msg.compareMissing && (
                              <p className="mt-2 rounded-xl bg-amber-400/10 border border-amber-300/25 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-200">
                                เปิดโหมดเทียบไว้ แต่เซิร์ฟเวอร์ตอบกลับมาโมเดลเดียว ({compareModel?.name} ไม่ได้ตอบ)
                                จึงแสดงคำตอบจริงที่ได้รับ ไม่สร้างคำตอบแทน
                              </p>
                            )}
                          </div>
                        )}

                        {msg.imageUrl && (
                          <figure className="mt-2 min-w-0">
                            <img
                              src={msg.imageUrl}
                              alt="รูปที่ meovv AI สร้างให้"
                              className="max-h-[480px] w-auto max-w-full rounded-3xl border border-white/15 object-contain"
                              loading="lazy"
                            />
                            <figcaption className="mt-2 flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => void downloadImage(msg.imageUrl as string)}
                                className="btn-glow-white inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-extrabold cursor-pointer"
                              >
                                <Download className="h-3.5 w-3.5" /> ดาวน์โหลดรูป
                              </button>
                              <a
                                href={msg.imageUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-glass inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
                              >
                                <Eye className="h-3.5 w-3.5" /> เปิดขนาดเต็ม
                              </a>
                              {(() => {
                                const originalPrompt =
                                  msg.imagePrompt ||
                                  (messages[msgIndex - 1]?.role === 'user'
                                    ? messages[msgIndex - 1].content.replace(/^สร้างรูป:\s*/, '')
                                    : '') ||
                                  msg.content.replace(/^สร้างรูปให้แล้ว:\s*/, '');
                                return originalPrompt ? (
                                  <button
                                    type="button"
                                    disabled={sending}
                                    onClick={() => void sendImage(originalPrompt)}
                                    title={`คำสั่งเดิม: ${originalPrompt}`}
                                    className="btn-glass inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-300"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" /> สร้างรูปใหม่จากคำสั่งเดิม
                                  </button>
                                ) : null;
                              })()}
                            </figcaption>
                          </figure>
                        )}

                        {msg.sources && msg.sources.length > 0 && (
                          <div className="mt-2 min-w-0">
                            <div className="text-[11px] font-extrabold uppercase tracking-wide text-zinc-500">
                              แหล่งอ้างอิง
                            </div>
                            <ul className="mt-1 space-y-1">
                              {msg.sources.map((s, si) => (
                                <li key={si} className="min-w-0">
                                  <a
                                    href={s.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="block truncate rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-white/[0.08]"
                                    title={s.url}
                                  >
                                    {si + 1}. {s.title}
                                  </a>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {msg.content && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard
                                  ?.writeText(msg.content)
                                  .then(() => showToast('คัดลอกคำตอบแล้ว', 'success'))
                                  .catch(() => showToast('คัดลอกไม่ได้ในเบราว์เซอร์นี้', 'warn'));
                              }}
                              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                            >
                              <Copy className="h-3 w-3" /> คัดลอก
                            </button>
                            <button
                              type="button"
                              onClick={() => speak(msg)}
                              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                            >
                              {speakingId === msg.id ? (
                                <>
                                  <VolumeX className="h-3 w-3" /> หยุดอ่าน
                                </>
                              ) : (
                                <>
                                  <Volume2 className="h-3 w-3" /> ฟังเสียง
                                </>
                              )}
                            </button>
                            {msg.error && (
                              <button
                                type="button"
                                onClick={retryLast}
                                disabled={sending}
                                className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-extrabold text-zinc-950 cursor-pointer disabled:opacity-50"
                              >
                                <RotateCcw className="h-3 w-3" /> ลองส่งอีกครั้ง
                              </button>
                            )}
                            {msg.error && isGuest && (
                              <button
                                type="button"
                                onClick={() => openAuthModal()}
                                className="inline-flex items-center gap-1 rounded-full bg-[#5865F2] px-2.5 py-1 text-[11px] font-extrabold text-white cursor-pointer"
                              >
                                เข้าสู่ระบบเพื่อโควตามากขึ้น
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                )}
              </div>
            )}
          </div>

          {!nearBottom && messages.length > 0 && (
            <button
              type="button"
              onClick={scrollToLatest}
              className="btn-glass absolute bottom-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold shadow-lg cursor-pointer"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              {unseenCount > 0 ? `ข้อความใหม่ ${unseenCount} · ลงล่างสุด` : 'ลงล่างสุด'}
            </button>
          )}
          </div>

          {/* Composer */}
          <div className="shrink-0 border-t border-white/10 bg-white/[0.03] px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2.5 sm:px-4 lg:pb-3">
            <div className="mx-auto max-w-3xl">
              <div className="chip-row flex gap-1.5 overflow-x-auto pb-2 pr-7" role="group" aria-label="โหมดการทำงาน">
                {modeButton('web', 'ค้นเว็บ', Globe, 'ค้นข้อมูลล่าสุดจากเว็บพร้อมแหล่งอ้างอิง')}
                {modeButton('deep', 'ค้นคว้าเชิงลึก', ScanSearch, 'ค้นหลายแหล่ง วิเคราะห์ละเอียด ใช้เวลานานกว่า')}
                {modeButton('image', 'สร้างรูป', ImageIcon, 'พิมพ์คำบรรยายแล้วกดส่งเพื่อสร้างรูปจริง')}
                {mode !== 'chat' && (
                  <span className="inline-flex shrink-0 items-center text-[11px] font-medium text-zinc-500">
                    {mode === 'image'
                      ? imageReady === false
                        ? 'โหมดสร้างรูป: เซิร์ฟเวอร์แจ้งว่ายังไม่พร้อมสร้างรูป ลองกดส่งเพื่อดูสถานะจริง'
                        : 'โหมดสร้างรูป: พิมพ์คำบรรยายรูปแล้วกดส่ง (เจ้าฟรีอาจมีลายน้ำ)'
                      : mode === 'deep'
                        ? 'โหมดค้นคว้าเชิงลึก: อาจใช้เวลาหลายสิบวินาที'
                        : 'โหมดค้นเว็บ: คำตอบจะมีแหล่งอ้างอิง'}
                  </span>
                )}
              </div>

              {(attachments.length > 0 || failedFiles.length > 0 || readingFiles) && (
                <div className="space-y-1.5 pb-2">
                  {readingFiles && (
                    <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> กำลังอ่านไฟล์ในเครื่องของคุณ…
                    </p>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    {attachments.map(a => (
                      <span
                        key={a.id}
                        className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-emerald-400/12 border border-emerald-300/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-200"
                      >
                        <FileText className="h-3 w-3 shrink-0" />
                        <span className="max-w-[40vw] truncate">
                          {a.name} · {a.kindLabel}
                          {a.truncated ? ' · ตัดบางส่วน' : ''}
                        </span>
                        <button
                          type="button"
                          aria-label={`เอาไฟล์ ${a.name} ออก`}
                          onClick={() => setAttachments(prev => prev.filter(x => x.id !== a.id))}
                          className="shrink-0 cursor-pointer hover:text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  {failedFiles.map(f => (
                    <p
                      key={f.id}
                      className="flex items-start gap-1.5 rounded-2xl bg-rose-500/[0.09] border border-rose-300/25 px-3 py-2 text-[11px] leading-relaxed text-rose-200"
                    >
                      <FileWarning className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 flex-1 break-words">
                        <strong>{f.name}</strong> — {f.reason}
                      </span>
                      <button
                        type="button"
                        aria-label="ปิดข้อความไฟล์นี้"
                        onClick={() => setFailedFiles(prev => prev.filter(x => x.id !== f.id))}
                        className="shrink-0 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </p>
                  ))}
                </div>
              )}

              <div className="glass-panel-elevated flex items-end gap-1.5 rounded-[26px] p-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".txt,.md,.markdown,.csv,.tsv,.json,.log,.xml,.yaml,.yml,.html,.htm,.js,.jsx,.ts,.tsx,.py,.css,.sql,.pdf,.docx,.xlsx,.doc,.xls,image/*"
                  className="hidden"
                  onChange={e => void onPickFiles(e.target.files)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={readingFiles || mode === 'image'}
                  aria-label="แนบไฟล์ txt, md, csv, json, PDF, Word, Excel"
                  title="แนบไฟล์ (txt/md/csv/json/PDF/Word/Excel) อ่านในเครื่องของคุณ"
                  className="shrink-0 rounded-full bg-white/[0.07] p-2.5 text-zinc-200 cursor-pointer hover:bg-white/[0.14] disabled:opacity-40"
                >
                  <Paperclip className="h-4.5 w-4.5" />
                </button>
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                  rows={1}
                  placeholder={
                    mode === 'image'
                      ? 'บรรยายรูปที่อยากได้ เช่น แมวขาวใส่หมวกเชฟในร้านขนม…'
                      : `ถาม meovv AI ได้เลย (${activePersona?.name || 'เพื่อนคุย'} · ${activeModel?.name || ''})`
                  }
                  aria-label="พิมพ์ข้อความถึง meovv AI"
                  className="max-h-36 min-h-[42px] min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-[15px] leading-relaxed text-white placeholder:text-zinc-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={toggleListening}
                  aria-label={listening ? 'หยุดฟังเสียง' : 'พูดเป็นข้อความภาษาไทย'}
                  title={speechSupported ? 'พูดภาษาไทยแล้วแปลงเป็นข้อความ' : 'เบราว์เซอร์นี้ไม่รองรับการพูดเป็นข้อความ'}
                  className={`shrink-0 rounded-full p-2.5 cursor-pointer ${
                    listening
                      ? 'bg-rose-500 text-white animate-pulse'
                      : 'bg-white/[0.07] text-zinc-200 hover:bg-white/[0.14]'
                  } ${speechSupported ? '' : 'opacity-45'}`}
                >
                  {listening ? <MicOff className="h-4.5 w-4.5" /> : <Mic className="h-4.5 w-4.5" />}
                </button>
                {sending ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    aria-label="หยุดการตอบ"
                    className="btn-glow-white shrink-0 rounded-full p-2.5 cursor-pointer"
                  >
                    <Square className="h-4.5 w-4.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={submit}
                    disabled={!input.trim() && attachments.length === 0}
                    aria-label={mode === 'image' ? 'สร้างรูป' : 'ส่งข้อความ'}
                    className="btn-glow-white shrink-0 rounded-full p-2.5 cursor-pointer disabled:opacity-40"
                  >
                    {mode === 'image' ? <ImageIcon className="h-4.5 w-4.5" /> : <SendHorizontal className="h-4.5 w-4.5" />}
                  </button>
                )}
              </div>
              <p className="pt-1.5 text-center text-[11px] leading-relaxed text-zinc-500">
                Enter ส่ง · Shift+Enter ขึ้นบรรทัดใหม่ · ร่างที่พิมพ์ค้างไว้เก็บในเครื่อง สลับห้องแล้วไม่หาย · ไฟล์แนบอ่านในเครื่องของคุณ ส่งเฉพาะข้อความที่ดึงได้ ·
                AI อาจตอบผิดได้ เรื่องสำคัญโปรดตรวจสอบอีกครั้ง
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Code / HTML preview (sandboxed iframe, ไม่มี allow-same-origin) */}
      {preview && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/85 p-3 backdrop-blur-md sm:p-5" role="dialog" aria-label="พรีวิวโค้ด">
          <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2 pb-3">
            <span className="inline-flex min-w-0 items-center gap-2 text-sm font-extrabold text-white">
              <Code2 className="h-4 w-4 shrink-0 text-pink-300" />
              <span className="truncate">พรีวิว {preview.lang || 'HTML'} ในกรอบปลอดภัย (sandbox)</span>
            </span>
            <button
              type="button"
              onClick={() => setPreview(null)}
              aria-label="ปิดพรีวิว"
              className="btn-glass shrink-0 rounded-full p-2 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <iframe
            title="พรีวิวโค้ดจาก meovv AI"
            sandbox="allow-scripts"
            srcDoc={buildPreviewDoc(preview.lang, preview.code)}
            className="mx-auto min-h-0 w-full max-w-5xl flex-1 rounded-3xl border border-white/20 bg-white"
          />
          <p className="mx-auto w-full max-w-5xl pt-2 text-center text-[11px] text-zinc-400">
            โค้ดรันใน iframe แบบ sandbox แยกจากเว็บหลัก เข้าถึงบัญชีหรือข้อมูลของคุณไม่ได้
          </p>
        </div>
      )}
    </div>
  );
}

export default AiPage;
