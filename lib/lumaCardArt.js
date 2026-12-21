// ชื่อ ตัวละคร เมือง และเรื่องของการ์ดเป็นต้นฉบับของ meovvverse
// ส่วนรูปประกอบใช้ภาพแจกฟรีที่ตรวจสิทธิ์แล้วจากทะเบียนกลาง lib/freeImages.js
// ไม่วาดรูปเอง ไม่ใช้ภาพคนจริง ตัวละครมีลิขสิทธิ์ K-pop หรือโลโก้ของใคร
import { CARD_SETS, MAIN_CARDS, RARITIES, cardCode } from './catCards.js';
import { CARD_BACK_URL, CARD_SHARE_URL, SHOP_BANNER_URL, cardImageKey, cardImageUrl, freeImageCredit } from './freeImages.js';

const SET_LABEL = Object.fromEntries(CARD_SETS.map(s => [s.id, s.label]));
const RARITY_LABEL = Object.fromEntries(RARITIES.map(r => [r.id, r.label]));
const RARITY_RANK = Object.fromEntries(RARITIES.map((r, i) => [r.id, i]));

// กรอบตามระดับ เห็นสีก็รู้ระดับก่อนอ่านตัวหนังสือ
export const RARITY_FRAME = {
  common: { main: '#94a3b8', deep: '#334155', glow: '#cbd5e1', plate: '#1e293b' },
  uncommon: { main: '#22c55e', deep: '#14532d', glow: '#86efac', plate: '#052e16' },
  rare: { main: '#38bdf8', deep: '#075985', glow: '#bae6fd', plate: '#082f49' },
  legendary: { main: '#f59e0b', deep: '#92400e', glow: '#fde68a', plate: '#451a03' },
  pink: { main: '#ec4899', deep: '#9d174d', glow: '#fbcfe8', plate: '#500724' }
};

// ประเภทการ์ดตามตัวละคร ไอคอนอยู่มุมเดิมทุกใบ
export const CHARACTER_ART = {
  'พราว': { type: 'เก็บแสง', icon: 'jar', hair: 'long', hairColor: '#7c3f4d', skin: '#f2c9a4', coat: '#f5e6c8', trim: '#ec4899', prop: 'jar' },
  'เทียน': { type: 'ช่างโคม', icon: 'lantern', hair: 'short', hairColor: '#2f2118', skin: '#d99e6a', coat: '#8a5a33', trim: '#f59e0b', prop: 'lantern' },
  'นารา': { type: 'วาดแผนที่', icon: 'map', hair: 'long', hairColor: '#274156', skin: '#f6d3ae', coat: '#2e6f9e', trim: '#bae6fd', prop: 'map' },
  'ลมเหนือ': { type: 'กัปตันเรือเมฆ', icon: 'sail', hair: 'short', hairColor: '#1f2937', skin: '#e8b184', coat: '#14532d', trim: '#fde68a', prop: 'flag' },
  'ใบบุญ': { type: 'ส่งจดหมาย', icon: 'letter', hair: 'bun', hairColor: '#4a2c1a', skin: '#f2c9a4', coat: '#b45309', trim: '#86efac', prop: 'letter' },
  'คีริน': { type: 'ช่างเครื่องลม', icon: 'gear', hair: 'spiky', hairColor: '#57442a', skin: '#c98a5a', coat: '#475569', trim: '#f59e0b', prop: 'gear' },
  'อาริน': { type: 'ดูแลระฆัง', icon: 'bell', hair: 'long', hairColor: '#1e3a5f', skin: '#f6d3ae', coat: '#1e40af', trim: '#fde68a', prop: 'bell' },
  'สายไหม': { type: 'ร้อยเสียง', icon: 'thread', hair: 'braid', hairColor: '#6d28d9', skin: '#f8dcc0', coat: '#8b5cf6', trim: '#f9a8d4', prop: 'thread' },
  'ผาไพร': { type: 'เฝ้าป่า', icon: 'pine', hair: 'hood', hairColor: '#24351f', skin: '#d99e6a', coat: '#365314', trim: '#67e8f9', prop: 'staff' },
  'น้ำค้าง': { type: 'ปลูกต้นแสง', icon: 'sprout', hair: 'bun', hairColor: '#5b3a24', skin: '#f2c9a4', coat: '#4d7c0f', trim: '#fde68a', prop: 'plant' }
};

export function cardArtMeta(card) {
  const index = MAIN_CARDS.findIndex(c => c.id === card?.id);
  const spec = CHARACTER_ART[card?.character];
  return {
    number: index >= 0 ? index + 1 : 0,
    // รหัสเฉพาะแบบจากแกนกลาง ชุดพิเศษเดิมกับใบเดิมนอกแคตตาล็อกก็มีรหัสของตัวเอง
    code: cardCode(card),
    // ใบชุดพิเศษเดิมไม่มีตัวละครลูมาดริฟต์ อย่ายืมประเภทของพราวมาโชว์แทน
    typeLabel: spec?.type || 'ชุดพิเศษเดิม',
    icon: spec?.icon || 'jar',
    image: index >= 0 ? cardImageUrl(card.id) : CARD_BACK_URL
  };
}
export const cardArtPath = card => cardArtMeta(card).image;

export const LUMA_CARD_ASSETS = [
  ...MAIN_CARDS.map(card => ({
    file: cardImageUrl(card.id),
    cardId: card.id,
    code: cardArtMeta(card).code,
    source: freeImageCredit(cardImageKey(card.id)),
    license: 'ดูทะเบียนรูปแจกฟรี lib/freeImages.js'
  })),
  { file: CARD_BACK_URL, cardId: null, code: 'BACK', source: freeImageCredit('nebula'), license: 'ดูทะเบียนรูปแจกฟรี lib/freeImages.js' },
  { file: CARD_SHARE_URL, cardId: null, code: 'SHARE', source: freeImageCredit('shipSquare'), license: 'ดูทะเบียนรูปแจกฟรี lib/freeImages.js' },
  { file: SHOP_BANNER_URL, cardId: null, code: 'SHOP', source: freeImageCredit('catSign'), license: 'ดูทะเบียนรูปแจกฟรี lib/freeImages.js' }
];
