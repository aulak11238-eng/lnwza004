// คลังของฟรี meovvverse (pure logic — ไม่แตะ IO / Discord / เงินจริง ทดสอบได้ด้วย node --test)
//
// หลักการ (ดู docs/FREE-LIBRARY.md):
// - ของฟรีทุกชิ้นเป็นต้นฉบับของเราเอง หรืออ้างอิงของจริงที่มีอยู่แล้วในโค้ด
// เทมเพลตเซิร์ฟ = CURATED_SERVER_BLUEPRINTS ใน src/utils/serverDecor.ts (10 แบบ)
// แบนเนอร์ตัวอย่าง = BANNER_LIST ใน lib/banners.js (6 สไตล์)
// การ์ดตัวอย่าง = การ์ดจริงจาก lib/catCards.js
// โควตา AI ทดลอง = แพ็ก free จริงใน lib/aiQuota.js
// อีโมจิแมว = ข้อความ/คาโอโมจิที่แต่งเองในไฟล์นี้ ไม่ใช้ตัวละครลิขสิทธิ์
// - เงื่อนไขปลดล็อกมีแค่ "ล็อกอิน" หรือ "ติดตั้งบอท" เท่านั้น
// ห้ามแลกด้วยการปั่นสมาชิก/ชวนเพื่อน/บูสต์เซิร์ฟ (ผิดกฎ Discord และเราไม่ทำ)
// - นับยอดใช้กันซ้ำ: ผู้ใช้ 1 คน นับให้ของ 1 ชิ้นได้วันละ 1 ครั้ง (วันตามเวลาไทย)
// ตัวเลขที่โชว์จึงเป็นยอดคนใช้จริง ไม่ใช่ยอดกดปั่น

import { CAT_CARDS, CARD_SETS} from './catCards.js';
import { AI_PLAN_PRESETS} from './aiQuota.js';

export const FREE_LIBRARY_KINDS = Object.freeze([
{ id: 'template', label: 'เทมเพลตเซิร์ฟเวอร์ฟรี'},
{ id: 'card_pack', label: 'แพ็กการ์ดตัวอย่างฟรี'},
{ id: 'banner_pack', label: 'แบนเนอร์ตัวอย่างฟรี'},
{ id: 'emoji_pack', label: 'อีโมจิแมวของเรา'},
{ id: 'ai_trial', label: 'โควตา AI ทดลองฟรี'}
]);

// เงื่อนไขปลดล็อกที่อนุญาต — นอกเหนือจากนี้ถือว่าแคตตาล็อกผิดกฎของเราเอง
export const ALLOWED_UNLOCKS = Object.freeze(['none', 'login', 'bot_install']);

export const UNLOCK_LABELS = Object.freeze({
none: 'ใช้ได้เลย ไม่ต้องล็อกอิน',
login: 'ล็อกอิน Discord ก่อนใช้',
bot_install: 'ติดตั้งบอทเข้าเซิร์ฟของคุณก่อนใช้'
});

// เทมเพลตจริงจาก CURATED_SERVER_BLUEPRINTS (src/utils/serverDecor.ts)
// sourceId/label/summary ต้องตรงกับต้นทางเสมอ — เทสต์ cross-check ให้ ถ้าแก้ต้นทางแล้วไม่แก้ที่นี่ เทสต์จะแดง
const TEMPLATE_ITEMS = [
['luxury_shop', 'shop', 'ร้านค้าพรีเมียม & ตั๋วสั่งซื้อ', '5 หมวด · 12 ห้อง · 5 ยศ — กรอบ 『 』 พร้อม verify, ticket, เครดิตลูกค้า และห้องบันทึกยอดขาย'],
['cozy_cafe', 'community', 'คอมมูนิตี้คาเฟ่ & นั่งชิล', '4 หมวด · 13 ห้อง · 5 ยศ — สไตล์ละมุน 「 」 เหมาะกับสายคุยเล่น ฟังเพลง ดูหนัง และทำกิจกรรม'],
['esports_clan', 'gaming', 'แคลนเกม & Esports 5v5', '4 หมวด · 13 ห้อง · 5 ยศ — กรอบคม 【 】 จัดห้อง Scrim, LFG, ห้องเสียง Squad และโค้ชทีม'],
['creator_studio', 'community', 'ครีเอเตอร์ & สตรีมเมอร์', '4 หมวด · 12 ห้อง · 5 ยศ — ห้องแจ้งไลฟ์สด Fan Art แชทสมาชิก Sub/Membership และมอดูเลเตอร์'],
['fivem_roleplay', 'gaming', 'เซิร์ฟ Roleplay (FiveM / Town)', '4 หมวด · 12 ห้อง · 5 ยศ — โครงเมือง RP ตรวจ Whitelist แจ้งประกาศเมือง หน่วยงาน และสภา'],
['middleman_market', 'shop', 'ตลาดกลางซื้อขาย & ตัวกลาง', '4 หมวด · 10 ห้อง · 4 ยศ — มีห้องตรวจคนโกง-แบล็กลิสต์ คิวตัวกลาง ตั๋วปลอดภัย และห้องเครดิต'],
['dev_bot_hub', 'work', 'สตูดิโอบอท & Dev Hub', '4 หมวด · 12 ห้อง · 4 ยศ — สายเขียนโค้ด มีห้องเอกสาร แจ้งบั๊ก ขอความช่วยเหลือเรื่องโค้ด และดูแลระบบ'],
['study_cowork', 'work', 'กลุ่มติวหนังสือ & Focus Room', '4 หมวด · 9 ห้อง · 4 ยศ — จัดห้องเงียบ Pomodoro No-Mic แชร์ชีทสรุป และพี่เลี้ยงติว'],
['mmorpg_raid', 'gaming', 'กิลด์ MMORPG & Raid Boss', '4 หมวด · 10 ห้อง · 4 ยศ — ห้องจัด Build ตัวละคร ตารางบอส แบ่งปาร์ตี้ Raid 3 ทีม และนายกอง'],
['private_friends', 'community', 'เซิร์ฟแก๊งเพื่อนส่วนตัว', '4 หมวด · 7 ห้อง · 3 ยศ — กระชับ คลีน น่ารัก ครบทั้งห้องคุย มีม แชร์จอ และนัดเล่นเกม']
].map(([sourceId, category, label, summary]) => ({
id: `template:${sourceId}`,
kind: 'template',
title: label,
detail: summary,
category,
sourceId,
unlock: 'none', // ลองจัดในตัวจัดเซิร์ฟได้เลยโดยไม่ต้องล็อกอิน (สร้างเข้าเซิร์ฟจริงค่อยต้องมีบอท)
action: 'builder',
ctaLabel: 'ใช้เทมเพลตนี้เลย'
}));

// แบนเนอร์ตัวอย่าง: ชื่อ/คำใบ้ตรงกับ BANNER_LIST ใน lib/banners.js (เทสต์ cross-check)
// ไม่ import banners.js ตรง ๆ เพราะไฟล์นั้นใช้ node:zlib ฝั่งเซิร์ฟเวอร์ ดึงเข้าเบราว์เซอร์ไม่ได้
const BANNER_SAMPLES = [
['cosmos', 'จักรวาลนีออน', 'ริบบิ้นแสง + พื้นกริด สีม่วง-น้ำเงิน-ชมพู'],
['aurora', 'ออโรรา', 'เส้นแสงพลิ้ว ใช้ได้ทั่วไป'],
['grid', 'กริดนีออน', 'ไซไฟ เหมาะร้านค้า/ออเดอร์'],
['nebula', 'ดาวและเนบิวลา', 'เหมาะอีเวนต์/เซิร์ฟเกม'],
['paw', 'ลายอุ้งเท้า', 'ลายประจำ meovv'],
['glow', 'มินิมอลเรืองแสง', 'เรียบ ให้ข้อความเด่น']
];

// การ์ดตัวอย่างฟรี: หยิบการ์ดจริงใบแรกของ 5 ชุดแรกใน catCards มาโชว์เป็นน้ำจิ้ม
// ชุดเต็ม (ทุกชุด ทุกระดับ) เล่น/สะสมต่อในเกมการ์ดลูมาดริฟต์และแพ็กเกจร้าน
const SAMPLE_CARD_IDS = ['mali', 'khao_niao', 'latte', 'sai', 'dao'];
const sampleCards = SAMPLE_CARD_IDS.map(id => CAT_CARDS.find(c => c.id === id)).filter(Boolean);

// อีโมจิแมวต้นฉบับแบบข้อความ/คาโอโมจิ แต่งเองทั้งหมด ก๊อปไปใช้ใน Discord ได้ทันที
export const CAT_EMOJI_PACK = Object.freeze([
{ name: 'เมี้ยวทักทาย', text: '(=^･ω･^=)ﾉ เมี้ยว~'},
{ name: 'อุ้งเท้าขอบคุณ', text: '🐾 ขอบคุณค้าบ (=^‥^=)'},
{ name: 'แมวหลับ', text: '(=˘ω˘=) zzz'},
{ name: 'แมวตกใจ', text: '(=°□°=) เมี้ยววว!'},
{ name: 'แมวดีใจ', text: 'ヽ(=^･ω･^=)丿 เย้!'},
{ name: 'แมวงอน', text: '(=｀ω´=) ฮึ่ม'},
{ name: 'แมวส่งใจ', text: '(=^･ｪ･^=) ♡'},
{ name: 'แมวเชียร์', text: 'สู้ ๆ นะเมี้ยว 🐱✨'},
{ name: 'แมวปิดร้าน', text: '🌙 ร้านปิดแล้ว เจอกันพรุ่งนี้เมี้ยว (=^‥^=)'},
{ name: 'แมวเปิดร้าน', text: '☀️ เปิดร้านแล้วเมี้ยว แวะมาได้เลย 🐾'}
]);

const aiFree = AI_PLAN_PRESETS.free;

export const FREE_LIBRARY_ITEMS = Object.freeze([
...TEMPLATE_ITEMS,
{
id: 'card_pack:starter_sample',
kind: 'card_pack',
title: 'แพ็กการ์ดลูมาดริฟต์ตัวอย่าง (ชุดเริ่มต้น)',
detail:
`การ์ดต้นฉบับตัวอย่าง ${sampleCards.length} ใบจาก ${CARD_SETS.length} ชุดสะสม: ` +
sampleCards.map(c => c.name).join(' · ') +
' — ชุดเต็มสะสมต่อได้ในเกมการ์ดลูมาดริฟต์',
unlock: 'login',
action: 'studio',
ctaLabel: 'ไปดูการ์ดตัวอย่าง',
sampleCardIds: sampleCards.map(c => c.id),
upsell: 'สะสมครบชุดรับโบนัสเหรียญแสงดาวในเกม (เหรียญเกมอย่างเดียว แลกเงินจริงไม่ได้)'
},
{
id: 'banner_pack:sample_styles',
kind: 'banner_pack',
title: 'แบนเนอร์ตัวอย่าง 6 สไตล์',
detail:
'สไตล์แบนเนอร์ต้นฉบับของเรา: ' +
BANNER_SAMPLES.map(([, name]) => name).join(' · ') +
' — ลองแต่งการ์ด/แบนเนอร์ฟรีในสตูดิโอ ชุดเต็มพร้อมลายเซ็นร้านอยู่ในแพ็กเกจร้าน',
unlock: 'none',
action: 'studio',
ctaLabel: 'ลองแต่งแบนเนอร์ฟรี',
bannerIds: BANNER_SAMPLES.map(([id]) => id)
},
{
id: 'emoji_pack:cat_text',
kind: 'emoji_pack',
title: 'อีโมจิแมวแบบข้อความ (ก๊อปใช้ได้เลย)',
detail: `คาโอโมจิแมวต้นฉบับ ${CAT_EMOJI_PACK.length} แบบ แต่งเองทั้งหมด ก๊อปวางใน Discord ได้ทันที ไม่ต้องอัปโหลดอะไร`,
unlock: 'none',
action: 'copy',
ctaLabel: 'ก๊อปชุดอีโมจิแมว'
},
{
id: 'ai_trial:free_quota',
kind: 'ai_trial',
title: `โควตา AI ทดลองฟรี ${aiFree.monthlyTokenLimit.toLocaleString('en-US')} โทเคน/เดือน`,
detail:
'ทุกเซิร์ฟที่ติดตั้งบอทได้โควตา AI ฟรีรายเดือนไว้ลองสั่งงานบอทและร่างโครงเซิร์ฟ ' +
'หมดแล้วค่อยอัปเกรดแพ็ก AI ในร้าน ไม่มีการเก็บเงินย้อนหลัง',
unlock: 'bot_install',
action: 'bot',
ctaLabel: 'ติดตั้งบอทเพื่อรับโควตา',
monthlyTokenLimit: aiFree.monthlyTokenLimit
}
]);

const ITEM_BY_ID = Object.fromEntries(FREE_LIBRARY_ITEMS.map(item => [item.id, item]));

export function getFreeItem(itemId) {
return ITEM_BY_ID[String(itemId || '')] || null;
}

export function listFreeItems(kind = null) {
if (!kind) return [...FREE_LIBRARY_ITEMS];
return FREE_LIBRARY_ITEMS.filter(item => item.kind === kind);
}

/**
* ตรวจแคตตาล็อกว่ายังอยู่ในกฎของเราเอง คืนรายการปัญหา (ว่าง = ผ่าน)
* กฎสำคัญ: ปลดล็อกได้แค่ none/login/bot_install — ห้ามมีเงื่อนไขชวนสมาชิก/ปั่นยอดใด ๆ
*/
export function validateCatalog(items = FREE_LIBRARY_ITEMS) {
const issues = [];
const seen = new Set();
for (const item of items) {
if (!item.id || seen.has(item.id)) issues.push(`id ซ้ำหรือว่าง: ${item.id || '(ว่าง)'}`);
seen.add(item.id);
if (!FREE_LIBRARY_KINDS.some(k => k.id === item.kind)) issues.push(`${item.id}: kind ไม่รู้จัก ${item.kind}`);
if (!ALLOWED_UNLOCKS.includes(item.unlock)) {
issues.push(`${item.id}: เงื่อนไขปลดล็อก "${item.unlock}" ไม่อยู่ในรายการที่อนุญาต (ห้ามแลกปั่นสมาชิก)`);
}
if (!item.title ||!item.detail ||!item.ctaLabel) issues.push(`${item.id}: ข้อมูลแสดงผลไม่ครบ`);
}
return issues;
}

/**
* ผู้ใช้คนนี้ปลดล็อกของชิ้นนี้หรือยัง
* ctx: { loggedIn?: boolean, botInstalled?: boolean}
*/
export function evaluateUnlock(item, ctx = {}) {
if (!item) return { unlocked: false, missing: ['unknown_item'], label: 'ไม่พบของชิ้นนี้'};
const missing = [];
if (item.unlock === 'login' &&!ctx.loggedIn) missing.push('login');
if (item.unlock === 'bot_install' &&!ctx.botInstalled) missing.push('bot_install');
return {
unlocked: missing.length === 0,
missing,
label: UNLOCK_LABELS[item.unlock] || item.unlock
};
}

// วันตามเวลาไทย (UTC+7 ไม่มี DST) ใช้ตัดรอบกันนับซ้ำรายวัน
export function bangkokDayKey(nowMs = Date.now()) {
return new Date(nowMs + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function createUsageState() {
return { counts: {}, seen: {}};
}

/** ทำความสะอาด state ที่โหลดมาจากที่เก็บ (localStorage/DB) ให้ใช้ต่อได้อย่างปลอดภัย */
export function normalizeUsageState(raw) {
const state = createUsageState();
if (!raw || typeof raw!== 'object') return state;
if (raw.counts && typeof raw.counts === 'object') {
for (const [itemId, n] of Object.entries(raw.counts)) {
if (ITEM_BY_ID[itemId] && Number.isFinite(n) && n > 0) state.counts[itemId] = Math.floor(n);
}
}
if (raw.seen && typeof raw.seen === 'object') {
for (const [key, day] of Object.entries(raw.seen)) {
if (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)) state.seen[key] = day;
}
}
return state;
}

/**
* บันทึกการใช้ของฟรี 1 ครั้ง (pure — คืน state ใหม่ ไม่แก้ของเดิม)
* กันนับซ้ำ: userId เดิม + ของชิ้นเดิม + วันเดียวกัน (เวลาไทย) นับแค่ครั้งแรก
* คืน { state, counted, reason, totalForItem}
* reason: 'counted' | 'already_counted_today' | 'unknown_item' | 'missing_user'
*/
export function recordUse(state, { itemId, userId, nowMs = Date.now()} = {}) {
const base = normalizeUsageState(state);
const item = getFreeItem(itemId);
if (!item) return { state: base, counted: false, reason: 'unknown_item', totalForItem: 0};
const uid = String(userId || '').trim();
if (!uid) {
return { state: base, counted: false, reason: 'missing_user', totalForItem: base.counts[item.id] || 0};
}
const today = bangkokDayKey(nowMs);
const seenKey = `${uid}|${item.id}`;
// เก็บเฉพาะรอยของวันนี้ไว้ กัน state โตไม่จำกัด (ของวันก่อนไม่มีผลต่อการกันซ้ำแล้ว)
const seen = {};
for (const [key, day] of Object.entries(base.seen)) {
if (day === today) seen[key] = day;
}
if (seen[seenKey] === today) {
return {
state: { counts: base.counts, seen},
counted: false,
reason: 'already_counted_today',
totalForItem: base.counts[item.id] || 0
};
}
seen[seenKey] = today;
const counts = {...base.counts, [item.id]: (base.counts[item.id] || 0) + 1};
return { state: { counts, seen}, counted: true, reason: 'counted', totalForItem: counts[item.id]};
}

/** สรุปยอดใช้เรียงจากมากไปน้อย เฉพาะชิ้นที่มีคนใช้แล้ว */
export function usageSummary(state) {
const { counts} = normalizeUsageState(state);
return Object.entries(counts)
.map(([itemId, uses]) => ({ itemId, title: ITEM_BY_ID[itemId]?.title || itemId, uses}))
.sort((a, b) => b.uses - a.uses);
}
