// รูปการ์ดลูมาดริฟต์วาดต้นฉบับด้วย SVG จากโค้ดชุดนี้ล้วน
// ตัวละคร เมืองลอยฟ้า ท่าเรือเมฆ หอระฆังดาว ป่าแสงเหนือ คิดขึ้นเองทั้งหมด
// ไม่ใช้ภาพสต็อก ภาพคนจริง ตัวละครมีลิขสิทธิ์ หรือโลโก้ของใครเป็นตัวตนการ์ด
// ไฟล์ภาพนิ่งใน public/cards/luma สร้างจาก scripts/generate-luma-card-art.mjs
import { CARD_SETS, MAIN_CARDS, RARITIES, cardCode } from './catCards.js';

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
    image: index >= 0 ? `/cards/luma/${card.id}.svg` : '/cards/luma/back.svg'
  };
}
export const cardArtPath = card => cardArtMeta(card).image;

const esc = value => String(value ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

// ดาวประจำใบ ตำแหน่งเดิมทุกครั้งที่สร้างไฟล์ ไม่สุ่มตอนเปิดหน้า
function seedOf(text) {
  let h = 2166136261;
  for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function stars(seed, count, width = 600, height = 560) {
  let s = seed || 1;
  const next = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  return Array.from({ length: count }, () => {
    const x = Math.round(24 + next() * (width - 48));
    const y = Math.round(70 + next() * (height - 120));
    const r = (1 + next() * 2.4).toFixed(1);
    const o = (0.35 + next() * 0.65).toFixed(2);
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="${o}"/>`;
  }).join('');
}
const sparkle = (x, y, size, color, opacity = 0.9) =>
  `<path d="M${x} ${y - size} L${x + size * 0.28} ${y - size * 0.28} L${x + size} ${y} L${x + size * 0.28} ${y + size * 0.28} L${x} ${y + size} L${x - size * 0.28} ${y + size * 0.28} L${x - size} ${y} L${x - size * 0.28} ${y - size * 0.28} Z" fill="${color}" opacity="${opacity}"/>`;

function clouds(y, color, opacity = 0.85) {
  return `<g fill="${color}" opacity="${opacity}">
    <ellipse cx="92" cy="${y}" rx="118" ry="34"/><ellipse cx="210" cy="${y - 18}" rx="96" ry="38"/>
    <ellipse cx="410" cy="${y - 8}" rx="128" ry="40"/><ellipse cx="540" cy="${y + 8}" rx="104" ry="32"/>
  </g>`;
}

function sceneCity(palette) {
  return `
  <g>
    <path d="M54 492 L168 442 L282 492 L238 548 L104 548 Z" fill="#312e4d"/>
    <path d="M318 492 L438 436 L552 492 L508 550 L362 550 Z" fill="#3b3558"/>
    <path d="M168 442 L282 492 L104 548 L54 492 Z" fill="#241f3d" opacity=".55"/>
    ${[[92, 392, 64, 78, '#5b4a7a'], [164, 362, 78, 108, '#6d568c'], [388, 372, 72, 92, '#5b4a7a'], [466, 398, 58, 66, '#7a5f8f']]
      .map(([x, y, w, h, fill]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${fill}"/>
        <path d="M${x - 8} ${y + 4} L${x + w / 2} ${y - 34} L${x + w + 8} ${y + 4} Z" fill="#2b2145"/>
        <rect x="${x + w * 0.22}" y="${y + 22}" width="13" height="18" rx="6" fill="#fde68a"/>
        <rect x="${x + w * 0.62}" y="${y + 42}" width="13" height="18" rx="6" fill="${palette[0]}"/>`).join('')}
    <path d="M118 468 Q300 520 482 468" fill="none" stroke="#c4b5fd" stroke-width="7" stroke-linecap="round"/>
    <path d="M150 452 L150 492 M230 474 L230 506 M370 474 L370 506 M450 452 L450 492" stroke="#8b7bb8" stroke-width="5"/>
    ${[150, 230, 370, 450].map(x => `<circle cx="${x}" cy="446" r="11" fill="#fde68a"/><circle cx="${x}" cy="446" r="20" fill="#fde68a" opacity=".22"/>`).join('')}
  </g>`;
}
function scenePort(palette) {
  return `
  <g>
    <path d="M70 512 Q300 468 530 512 L492 560 L112 560 Z" fill="#3f2d20"/>
    <path d="M96 512 L504 512" stroke="#8a5a33" stroke-width="10" stroke-linecap="round"/>
    ${[140, 220, 380, 460].map(x => `<path d="M${x} 512 L${x} 552" stroke="#5b3a24" stroke-width="9"/>`).join('')}
    <path d="M408 500 L408 214" stroke="#5b3a24" stroke-width="12" stroke-linecap="round"/>
    <path d="M408 226 Q492 286 408 366 Q452 292 408 226" fill="#f8fafc"/>
    <path d="M398 252 Q322 306 398 380 Q360 312 398 252" fill="${palette[0]}"/>
    <path d="M338 500 Q408 466 486 500 L458 536 L366 536 Z" fill="#7c4a2d"/>
    <path d="M408 214 L462 232 L408 252 Z" fill="#ec4899"/>
    <path d="M104 500 L104 318" stroke="#5b3a24" stroke-width="9" stroke-linecap="round"/>
    <path d="M104 330 Q166 374 104 432 Q138 378 104 330" fill="#e0f2fe"/>
    <path d="M58 500 Q104 474 158 500 L140 528 L78 528 Z" fill="#6d4527"/>
  </g>`;
}
function sceneBell(palette) {
  return `
  <g>
    <path d="M408 548 L438 286 L522 286 L552 548 Z" fill="#2e2a52"/>
    <path d="M424 286 L480 196 L536 286 Z" fill="#1e1b3d"/>
    <path d="M480 196 L480 160" stroke="#fde68a" stroke-width="7" stroke-linecap="round"/>
    ${sparkle(480, 146, 20, '#fde68a')}
    <rect x="442" y="302" width="76" height="96" rx="34" fill="#17142e"/>
    <path d="M480 318 q34 10 30 52 l10 22 h-80 l10-22 q-4-42 30-52" fill="#f59e0b"/>
    <circle cx="480" cy="402" r="11" fill="#92400e"/>
    ${[430, 456, 482, 508].map((y, i) => `<rect x="${446 - i * 4}" y="${y}" width="${68 + i * 8}" height="13" rx="6" fill="#4c4378"/>`).join('')}
    <path d="M48 548 L150 470 L252 548 Z" fill="#241f3d"/>
    <path d="M92 500 L128 430 L164 500 Z" fill="#312e4d"/>
    <rect x="116" y="462" width="24" height="34" rx="11" fill="${palette[0]}"/>
    <path d="M150 470 Q300 420 438 470" fill="none" stroke="#c4b5fd" stroke-width="5" stroke-dasharray="2 12" stroke-linecap="round"/>
  </g>`;
}
function sceneForest(palette) {
  const pine = (x, y, s, fill) => `<g transform="translate(${x} ${y}) scale(${s})">
    <rect x="-7" y="62" width="14" height="44" fill="#3f2d20"/>
    <path d="M0 -96 L48 8 L18 8 L58 72 L-58 72 L-18 8 L-48 8 Z" fill="${fill}"/></g>`;
  return `
  <g>
    <path d="M-20 150 Q150 70 300 138 T620 108 L620 190 Q430 250 280 188 T-20 226 Z" fill="#4ade80" opacity=".34"/>
    <path d="M-20 206 Q170 128 330 196 T620 168 L620 224 Q420 286 270 230 T-20 272 Z" fill="#67e8f9" opacity=".28"/>
    <path d="M-20 258 Q190 196 360 252 T620 232 L620 272 Q400 322 250 282 T-20 306 Z" fill="#c084fc" opacity=".22"/>
    ${pine(86, 430, 1.15, '#14532d')}${pine(168, 462, 0.9, '#166534')}${pine(452, 448, 1.05, '#14532d')}${pine(532, 474, 0.82, '#166534')}
    <path d="M40 560 Q190 512 300 548 T560 540 L560 600 L40 600 Z" fill="#0f2e2a"/>
    <path d="M226 600 Q286 536 344 600" fill="none" stroke="${palette[1]}" stroke-width="17" stroke-linecap="round" opacity=".8"/>
    ${[120, 210, 410, 492].map((x, i) => sparkle(x, 500 + (i % 2) * 26, 11, '#a7f3d0', 0.85)).join('')}
  </g>`;
}
function seasonOverlay(card, palette) {
  if (card.season === 'hot') return `<circle cx="502" cy="150" r="46" fill="#fde68a"/><circle cx="502" cy="150" r="72" fill="#fde68a" opacity=".2"/>
    ${Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return `<path d="M${502 + Math.cos(a) * 58} ${150 + Math.sin(a) * 58} L${502 + Math.cos(a) * 82} ${150 + Math.sin(a) * 82}" stroke="#f59e0b" stroke-width="7" stroke-linecap="round"/>`; }).join('')}`;
  if (card.season === 'rainy') return Array.from({ length: 26 }, (_, i) => {
    const x = 52 + (i * 83) % 500; const y = 120 + (i * 61) % 360;
    return `<path d="M${x} ${y} l-12 30" stroke="#bae6fd" stroke-width="4" stroke-linecap="round" opacity=".75"/>${i % 5 === 0 ? sparkle(x + 18, y + 8, 9, palette[0], 0.8) : ''}`;
  }).join('');
  if (card.season === 'cool') return Array.from({ length: 30 }, (_, i) => {
    const x = 44 + (i * 71) % 512; const y = 110 + (i * 53) % 400;
    return `<circle cx="${x}" cy="${y}" r="${2 + i % 3}" fill="#fff" opacity=".85"/>`;
  }).join('');
  return '';
}
function sceneFor(card, palette) {
  if (card.set === 'cloud_port' || card.set === 'drift_hot') return scenePort(palette);
  if (card.set === 'star_bell' || card.set === 'drift_rainy' || card.set === 'drift_cool') return sceneBell(palette);
  if (card.set === 'aurora_forest') return sceneForest(palette);
  return sceneCity(palette);
}

function propSvg(prop, x, y, trim) {
  switch (prop) {
    case 'jar': return `<g><rect x="${x - 24}" y="${y - 30}" width="48" height="58" rx="14" fill="#e0f2fe" opacity=".88" stroke="#fff" stroke-width="4"/>
      <rect x="${x - 17}" y="${y - 42}" width="34" height="14" rx="6" fill="#92400e"/>${sparkle(x, y, 17, '#fde68a')}${sparkle(x - 13, y + 16, 8, '#f9a8d4')}</g>`;
    case 'lantern': return `<g><path d="M${x} ${y - 48} L${x} ${y - 28}" stroke="#78350f" stroke-width="6"/>
      <path d="M${x - 27} ${y - 28} h54 l-8 58 h-38 Z" fill="#f59e0b" stroke="#78350f" stroke-width="5"/>
      <circle cx="${x}" cy="${y}" r="17" fill="#fef3c7"/><circle cx="${x}" cy="${y}" r="34" fill="#fde68a" opacity=".25"/></g>`;
    case 'map': return `<g transform="rotate(-8 ${x} ${y})"><rect x="${x - 44}" y="${y - 32}" width="88" height="64" rx="8" fill="#fef3c7" stroke="#b45309" stroke-width="4"/>
      <path d="M${x - 32} ${y + 16} Q${x - 8} ${y - 22} ${x + 14} ${y + 2} T${x + 34} ${y - 14}" fill="none" stroke="#0284c7" stroke-width="5" stroke-dasharray="7 6"/>
      ${sparkle(x + 28, y + 16, 10, '#ec4899')}</g>`;
    case 'flag': return `<g><path d="M${x} ${y + 42} L${x} ${y - 52}" stroke="#5b3a24" stroke-width="7" stroke-linecap="round"/>
      <path d="M${x} ${y - 52} Q${x + 48} ${y - 38} ${x} ${y - 12} Z" fill="${trim}"/>${sparkle(x + 18, y - 32, 9, '#fff')}</g>`;
    case 'letter': return `<g transform="rotate(7 ${x} ${y})"><rect x="${x - 42}" y="${y - 28}" width="84" height="56" rx="8" fill="#fff7ed" stroke="#b45309" stroke-width="4"/>
      <path d="M${x - 42} ${y - 24} L${x} ${y + 8} L${x + 42} ${y - 24}" fill="none" stroke="#b45309" stroke-width="4"/>
      <circle cx="${x}" cy="${y + 10}" r="10" fill="#ec4899"/></g>`;
    case 'gear': return `<g fill="#b45309">${Array.from({ length: 8 }, (_, i) => `<rect x="${x - 8}" y="${y - 44}" width="16" height="24" rx="5" transform="rotate(${i * 45} ${x} ${y})"/>`).join('')}
      <circle cx="${x}" cy="${y}" r="31"/><circle cx="${x}" cy="${y}" r="14" fill="#e0f2fe"/></g>`;
    case 'bell': return `<g><path d="M${x} ${y - 46} q30 8 27 44 l9 20 h-72 l9-20 q-3-36 27-44" fill="#f59e0b" stroke="#92400e" stroke-width="4"/>
      <circle cx="${x}" cy="${y + 28}" r="10" fill="#92400e"/>${sparkle(x + 34, y - 30, 10, '#fde68a')}</g>`;
    case 'thread': return `<g><rect x="${x - 17}" y="${y - 38}" width="34" height="76" rx="9" fill="#7c3aed"/>
      ${[-24, -8, 8, 24].map(dy => `<path d="M${x - 17} ${y + dy} h34" stroke="#f9a8d4" stroke-width="5"/>`).join('')}
      <path d="M${x + 17} ${y - 20} Q${x + 62} ${y + 4} ${x + 34} ${y + 40}" fill="none" stroke="#f9a8d4" stroke-width="5"/></g>`;
    case 'staff': return `<g><path d="M${x} ${y + 58} L${x + 8} ${y - 52}" stroke="#5b3a24" stroke-width="8" stroke-linecap="round"/>
      <circle cx="${x + 10}" cy="${y - 62}" r="19" fill="#a7f3d0"/><circle cx="${x + 10}" cy="${y - 62}" r="34" fill="#4ade80" opacity=".25"/>
      ${sparkle(x + 10, y - 62, 13, '#ecfdf5')}</g>`;
    case 'plant': return `<g><path d="M${x - 30} ${y + 8} h60 l-9 42 h-42 Z" fill="#b45309"/>
      <path d="M${x} ${y + 8} C${x} ${y - 24} ${x - 30} ${y - 26} ${x - 36} ${y - 48} C${x - 12} ${y - 46} ${x} ${y - 30} ${x} ${y - 12} C${x + 2} ${y - 34} ${x + 24} ${y - 42} ${x + 38} ${y - 54} C${x + 36} ${y - 28} ${x + 16} ${y - 16} ${x} ${y + 8}" fill="#22c55e"/>
      ${sparkle(x, y - 54, 12, '#fde68a')}</g>`;
    default: return sparkle(x, y, 22, trim);
  }
}

function hairSvg(spec, cx, cy) {
  const c = spec.hairColor;
  if (spec.hair === 'long') return `<path d="M${cx - 52} ${cy + 86} C${cx - 66} ${cy - 8} ${cx - 44} ${cy - 58} ${cx} ${cy - 60} C${cx + 44} ${cy - 58} ${cx + 66} ${cy - 8} ${cx + 52} ${cy + 86} L${cx + 30} ${cy + 74} L${cx + 34} ${cy - 6} L${cx - 34} ${cy - 6} L${cx - 30} ${cy + 74} Z" fill="${c}"/>`;
  if (spec.hair === 'bun') return `<circle cx="${cx}" cy="${cy - 58}" r="24" fill="${c}"/>
    <path d="M${cx - 48} ${cy + 4} C${cx - 50} ${cy - 48} ${cx + 50} ${cy - 48} ${cx + 48} ${cy + 4} C${cx + 24} ${cy - 24} ${cx - 24} ${cy - 24} ${cx - 48} ${cy + 4}" fill="${c}"/>`;
  if (spec.hair === 'braid') return `<path d="M${cx - 48} ${cy + 6} C${cx - 52} ${cy - 52} ${cx + 52} ${cy - 52} ${cx + 48} ${cy + 6} C${cx + 22} ${cy - 26} ${cx - 22} ${cy - 26} ${cx - 48} ${cy + 6}" fill="${c}"/>
    ${[0, 1, 2, 3].map(i => `<ellipse cx="${cx + 52 - (i % 2) * 12}" cy="${cy + 28 + i * 30}" rx="17" ry="22" fill="${c}"/>`).join('')}`;
  if (spec.hair === 'hood') return `<path d="M${cx - 62} ${cy + 66} C${cx - 70} ${cy - 34} ${cx - 38} ${cy - 72} ${cx} ${cy - 74} C${cx + 42} ${cy - 72} ${cx + 70} ${cy - 30} ${cx + 60} ${cy + 66} L${cx + 38} ${cy + 52} C${cx + 48} ${cy - 20} ${cx + 30} ${cy - 48} ${cx} ${cy - 50} C${cx - 30} ${cy - 48} ${cx - 48} ${cy - 18} ${cx - 38} ${cy + 52} Z" fill="${spec.coat}"/>`;
  if (spec.hair === 'spiky') return `<path d="M${cx - 48} ${cy + 2} L${cx - 38} ${cy - 42} L${cx - 16} ${cy - 28} L${cx - 4} ${cy - 58} L${cx + 12} ${cy - 30} L${cx + 34} ${cy - 50} L${cx + 40} ${cy - 18} L${cx + 50} ${cy + 4} C${cx + 22} ${cy - 20} ${cx - 22} ${cy - 20} ${cx - 48} ${cy + 2}" fill="${c}"/>`;
  return `<path d="M${cx - 48} ${cy + 8} C${cx - 52} ${cy - 46} ${cx + 52} ${cy - 46} ${cx + 48} ${cy + 8} C${cx + 24} ${cy - 22} ${cx - 24} ${cy - 22} ${cx - 48} ${cy + 8}" fill="${c}"/>`;
}

function characterSvg(card) {
  const spec = CHARACTER_ART[card.character] || CHARACTER_ART['พราว'];
  const cx = 300; const headY = 330;
  const hat = card.character === 'นารา'
    ? `<ellipse cx="${cx}" cy="${headY - 42}" rx="82" ry="18" fill="#2563eb"/><path d="M${cx - 42} ${headY - 42} q42 -46 84 0 Z" fill="#38bdf8"/>`
    : card.character === 'น้ำค้าง'
      ? `<ellipse cx="${cx}" cy="${headY - 40}" rx="78" ry="17" fill="#d6a94f"/><path d="M${cx - 40} ${headY - 40} q40 -40 80 0 Z" fill="#e7c46a"/>`
      : card.character === 'ลมเหนือ'
        ? `<path d="M${cx - 48} ${headY - 34} q48 -34 96 0 l6 16 h-108 Z" fill="#0f2e1d"/><rect x="${cx - 54}" y="${headY - 22}" width="108" height="11" rx="5" fill="#fde68a"/>`
        : card.character === 'คีริน'
          ? `<g fill="none" stroke="#b45309" stroke-width="8"><circle cx="${cx - 24}" cy="${headY - 34}" r="19"/><circle cx="${cx + 24}" cy="${headY - 34}" r="19"/><path d="M${cx - 5} ${headY - 34} h10"/></g>`
          : '';
  return `<g>
    <ellipse cx="${cx}" cy="590" rx="118" ry="22" fill="#000" opacity=".3"/>
    <path d="M${cx - 34} 520 L${cx - 42} 584 h34 l10-48 l10 48 h34 L${cx + 34} 520 Z" fill="#2f2a44"/>
    <path d="M${cx - 48} 584 h42 v14 h-52 Z M${cx + 8} 584 h42 l10 14 h-52 Z" fill="#3f2d20"/>
    <path d="M${cx - 66} 548 C${cx - 58} 440 ${cx - 44} 398 ${cx} 392 C${cx + 44} 398 ${cx + 58} 440 ${cx + 66} 548 L${cx + 34} 560 L${cx} 532 L${cx - 34} 560 Z" fill="${spec.coat}"/>
    <path d="M${cx - 30} 398 L${cx} 452 L${cx + 30} 398 L${cx + 16} 390 L${cx} 420 L${cx - 16} 390 Z" fill="${spec.trim}"/>
    <rect x="${cx - 48}" y="486" width="96" height="17" rx="8" fill="#3f2d20"/>
    <rect x="${cx - 13}" y="483" width="26" height="23" rx="5" fill="#fde68a"/>
    <path d="M${cx - 52} 420 Q${cx - 104} 462 ${cx - 92} 516" fill="none" stroke="${spec.coat}" stroke-width="30" stroke-linecap="round"/>
    <path d="M${cx + 52} 420 Q${cx + 104} 452 ${cx + 104} 486" fill="none" stroke="${spec.coat}" stroke-width="30" stroke-linecap="round"/>
    <circle cx="${cx - 92}" cy="522" r="16" fill="${spec.skin}"/>
    <circle cx="${cx + 104}" cy="490" r="16" fill="${spec.skin}"/>
    ${hairSvg(spec, cx, headY)}
    <circle cx="${cx}" cy="${headY}" r="48" fill="${spec.skin}"/>
    ${spec.hair === 'long' || spec.hair === 'braid' ? `<path d="M${cx - 48} ${headY - 6} C${cx - 46} ${headY - 54} ${cx + 46} ${headY - 54} ${cx + 48} ${headY - 6} C${cx + 22} ${headY - 34} ${cx - 22} ${headY - 34} ${cx - 48} ${headY - 6}" fill="${spec.hairColor}"/>` : ''}
    <circle cx="${cx - 17}" cy="${headY + 4}" r="5" fill="#241f2e"/>
    <circle cx="${cx + 17}" cy="${headY + 4}" r="5" fill="#241f2e"/>
    <path d="M${cx - 11} ${headY + 22} Q${cx} ${headY + 31} ${cx + 11} ${headY + 22}" fill="none" stroke="#9a4a3a" stroke-width="4" stroke-linecap="round"/>
    <ellipse cx="${cx - 31}" cy="${headY + 18}" rx="10" ry="6" fill="#f9a8d4" opacity=".65"/>
    <ellipse cx="${cx + 31}" cy="${headY + 18}" rx="10" ry="6" fill="#f9a8d4" opacity=".65"/>
    ${hat}
    ${propSvg(spec.prop, cx + 122, 486, spec.trim)}
  </g>`;
}

function iconSvg(icon, x, y, color) {
  const s = `fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"`;
  const paths = {
    jar: `<rect x="${x - 11}" y="${y - 13}" width="22" height="27" rx="7" ${s}/><path d="M${x - 8} ${y - 19} h16" ${s}/>`,
    lantern: `<path d="M${x - 12} ${y - 14} h24 l-4 28 h-16 Z" ${s}/><circle cx="${x}" cy="${y}" r="5" fill="${color}"/>`,
    map: `<path d="M${x - 16} ${y - 12} l11 5 10-5 11 5 v24 l-11-5-10 5-11-5 Z" ${s}/>`,
    sail: `<path d="M${x} ${y - 18} v32 M${x} ${y - 16} q16 10 0 24 M${x - 15} ${y + 15} h30 l-6 7 h-18 Z" ${s}/>`,
    letter: `<rect x="${x - 17}" y="${y - 12}" width="34" height="24" rx="4" ${s}/><path d="M${x - 16} ${y - 10} L${x} ${y + 3} L${x + 16} ${y - 10}" ${s}/>`,
    gear: `<circle cx="${x}" cy="${y}" r="8" ${s}/><path d="M${x} ${y - 18} v7 M${x} ${y + 11} v7 M${x - 18} ${y} h7 M${x + 11} ${y} h7 M${x - 13} ${y - 13} l5 5 M${x + 8} ${y + 8} l5 5 M${x + 13} ${y - 13} l-5 5 M${x - 8} ${y + 8} l-5 5" ${s}/>`,
    bell: `<path d="M${x} ${y - 17} q14 4 12 20 l4 8 h-32 l4-8 q-2-16 12-20 M${x - 5} ${y + 17} a5 5 0 0 0 10 0" ${s}/>`,
    thread: `<rect x="${x - 9}" y="${y - 17}" width="18" height="34" rx="4" ${s}/><path d="M${x - 9} ${y - 7} h18 M${x - 9} ${y + 3} h18" ${s}/>`,
    pine: `<path d="M${x} ${y - 19} l13 17 h-7 l11 15 h-34 l11-15 h-7 Z M${x} ${y + 13} v8" ${s}/>`,
    sprout: `<path d="M${x} ${y + 18} v-18 M${x} ${y - 2} q-16 2-18-14 q15 0 18 14 M${x} ${y - 8} q2-15 17-16 q-1 15-17 16" ${s}/>`
  };
  return paths[icon] || sparkle(x, y, 15, color);
}

function wrapThai(text, max) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    if ((line + ' ' + word).trim().length > max && line) { lines.push(line); line = word; }
    else line = (line + ' ' + word).trim();
  }
  if (line) lines.push(line);
  return lines.slice(0, 2);
}

export function cardArtSvg(card, { printNo = null, conditionLabel = '' } = {}) {
  const meta = cardArtMeta(card);
  const frame = RARITY_FRAME[card.rarity] || RARITY_FRAME.common;
  const palette = card.palette?.length >= 2 ? card.palette : ['#8b5cf6', '#38bdf8'];
  const rank = RARITY_RANK[card.rarity] ?? 0;
  const nameSize = card.name.length > 24 ? 31 : card.name.length > 18 ? 35 : 40;
  const flavorLines = wrapThai(card.flavor, 36);
  const gems = Array.from({ length: rank + 1 }, (_, i) =>
    `<path d="M${252 + i * 24} 634 l10 13 l-10 13 l-10-13 Z" fill="${frame.main}" stroke="#fff" stroke-width="2"/>`).join('');
  const foil = rank >= 2
    ? `<g opacity="${rank >= 3 ? 0.34 : 0.2}">${Array.from({ length: 7 }, (_, i) =>
        `<path d="M${-80 + i * 110} 640 L${160 + i * 110} 60" stroke="#fff" stroke-width="16"/>`).join('')}</g>`
    : '';
  const rays = rank >= 3
    ? `<g opacity=".28" fill="${frame.glow}">${Array.from({ length: 12 }, (_, i) => {
        const a = i * Math.PI / 6;
        return `<path d="M300 430 L${300 + Math.cos(a - 0.07) * 360} ${430 + Math.sin(a - 0.07) * 360} L${300 + Math.cos(a + 0.07) * 360} ${430 + Math.sin(a + 0.07) * 360} Z"/>`;
      }).join('')}</g>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="840" viewBox="0 0 600 840" role="img" aria-label="${esc(card.name)}">
  <title>${esc(card.name)} · ${esc(meta.code)}</title>
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#17142e"/><stop offset=".52" stop-color="${palette[1]}"/><stop offset="1" stop-color="${palette[0]}"/>
    </linearGradient>
    <linearGradient id="frame" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${frame.glow}"/><stop offset=".45" stop-color="${frame.main}"/><stop offset="1" stop-color="${frame.deep}"/>
    </linearGradient>
    <clipPath id="art"><rect x="34" y="34" width="532" height="578" rx="34"/></clipPath>
  </defs>
  <rect width="600" height="840" rx="46" fill="url(#frame)"/>
  <rect x="14" y="14" width="572" height="812" rx="38" fill="#120e24"/>
  <g clip-path="url(#art)">
    <rect x="34" y="34" width="532" height="578" fill="url(#sky)"/>
    <rect x="34" y="34" width="532" height="578" fill="#17142e" opacity=".38"/>
    ${stars(seedOf(card.id), rank >= 3 ? 90 : 62)}
    <circle cx="108" cy="132" r="34" fill="#fef9c3" opacity=".92"/>
    <circle cx="126" cy="120" r="30" fill="${palette[1]}" opacity=".55"/>
    ${rays}
    ${sceneFor(card, palette)}
    ${seasonOverlay(card, palette)}
    ${clouds(586, '#e0e7ff', 0.5)}
    ${characterSvg(card)}
    ${foil}
    <rect x="34" y="34" width="532" height="578" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="3"/>
  </g>
  <g font-family="'Noto Sans Thai',sans-serif">
    <rect x="48" y="52" width="118" height="38" rx="19" fill="#120e24" opacity=".78"/>
    <text x="107" y="78" text-anchor="middle" font-size="21" font-weight="800" fill="#fff">${meta.code}</text>
    <circle cx="512" cy="78" r="34" fill="#120e24" opacity=".82" stroke="${frame.main}" stroke-width="4"/>
    ${iconSvg(meta.icon, 512, 78, frame.glow)}
    <rect x="34" y="612" width="532" height="194" rx="30" fill="${frame.plate}"/>
    <rect x="34" y="612" width="532" height="194" rx="30" fill="none" stroke="${frame.main}" stroke-width="3"/>
    ${gems}
    <text x="300" y="704" text-anchor="middle" font-size="${nameSize}" font-weight="800" fill="#fff">${esc(card.name)}</text>
    <text x="300" y="736" text-anchor="middle" font-size="20" font-weight="700" fill="${frame.glow}">${esc(card.character)} · ${esc(card.role)} · ${esc(meta.typeLabel)}</text>
    ${flavorLines.map((line, i) => `<text x="300" y="${764 + i * 24}" text-anchor="middle" font-size="17" fill="#e7e5f4">${esc(line)}</text>`).join('')}
    <text x="56" y="800" font-size="16" font-weight="700" fill="#cbd5e1">${esc(SET_LABEL[card.set] || card.set)}</text>
    <text x="544" y="800" text-anchor="end" font-size="16" font-weight="800" fill="${frame.glow}">${esc(RARITY_LABEL[card.rarity] || card.rarity)}</text>
    <g transform="translate(512 560)">
      <path d="M0 -42 L42 0 L0 42 L-42 0 Z" fill="#120e24" opacity=".88" stroke="${frame.main}" stroke-width="4"/>
      <text y="-2" text-anchor="middle" font-size="15" font-weight="800" fill="#fff">${printNo ? `#${esc(printNo)}` : meta.code}</text>
      <text y="19" text-anchor="middle" font-size="12" fill="${frame.glow}">${esc(conditionLabel || 'ต้นฉบับ')}</text>
    </g>
  </g>
</svg>
`;
}

export function cardBackSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="840" viewBox="0 0 600 840" role="img" aria-label="หลังการ์ดลูมาดริฟต์">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ec4899"/><stop offset=".55" stop-color="#8b5cf6"/><stop offset="1" stop-color="#38bdf8"/></linearGradient></defs>
  <rect width="600" height="840" rx="46" fill="url(#g)"/><rect x="16" y="16" width="568" height="808" rx="38" fill="#17142e"/>
  ${stars(987654, 110, 600, 840)}
  ${sceneCity(['#ec4899', '#38bdf8'])}
  ${clouds(612, '#e0e7ff', 0.55)}
  <circle cx="300" cy="330" r="118" fill="none" stroke="#fbcfe8" stroke-width="7"/>
  <circle cx="300" cy="330" r="92" fill="#241f3d" opacity=".82"/>
  ${sparkle(300, 330, 62, '#fde68a')}
  <g font-family="'Noto Sans Thai',sans-serif" text-anchor="middle">
    <text x="300" y="522" font-size="46" font-weight="800" fill="#fff">ลูมาดริฟต์</text>
    <text x="300" y="562" font-size="22" font-weight="700" fill="#fbcfe8">เมืองลอยฟ้าเก็บแสงดาว</text>
    <text x="300" y="748" font-size="18" fill="#cbd5e1">LUMA DRIFT CARDS · meovvverse</text>
  </g>
</svg>
`;
}

function miniCard(card, x, y, scale, rotate) {
  const frame = RARITY_FRAME[card.rarity] || RARITY_FRAME.common;
  const palette = card.palette?.length >= 2 ? card.palette : ['#8b5cf6', '#38bdf8'];
  return `<g transform="translate(${x} ${y}) rotate(${rotate}) scale(${scale})">
    <rect x="-150" y="-210" width="300" height="420" rx="28" fill="${frame.main}"/>
    <rect x="-138" y="-198" width="276" height="396" rx="22" fill="${palette[1]}"/>
    <rect x="-138" y="-198" width="276" height="300" rx="22" fill="${palette[0]}" opacity=".55"/>
    ${sparkle(0, -70, 54, '#fff', 0.9)}
    <circle cx="0" cy="28" r="42" fill="#f2c9a4"/><path d="M-62 150 C-52 74 52 74 62 150 Z" fill="#241f3d"/>
    <rect x="-138" y="102" width="276" height="96" fill="${frame.plate}"/>
    <text y="146" text-anchor="middle" font-family="'Noto Sans Thai',sans-serif" font-size="27" font-weight="800" fill="#fff">${esc(card.character)}</text>
    <text y="178" text-anchor="middle" font-family="'Noto Sans Thai',sans-serif" font-size="18" fill="${frame.glow}">${esc(card.role)}</text>
  </g>`;
}

export function lumaShareSvg() {
  const picks = ['luma_pink_sky', 'port_legend', 'aurora_king']
    .map(id => MAIN_CARDS.find(c => c.id === id)).filter(Boolean);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="การ์ดลูมาดริฟต์ เมืองลอยฟ้าเก็บแสงดาว">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#17142e"/><stop offset=".55" stop-color="#4c1d95"/><stop offset="1" stop-color="#9d174d"/></linearGradient></defs>
  <rect width="1200" height="630" fill="url(#g)"/>${stars(24680, 130, 1200, 630)}
  ${picks.map((card, i) => miniCard(card, 760 + i * 150, 322, 0.82, [-8, 0, 8][i])).join('')}
  <g font-family="'Noto Sans Thai',sans-serif">
    <text x="72" y="196" font-size="76" font-weight="800" fill="#fff">ลูมาดริฟต์</text>
    <text x="76" y="258" font-size="34" font-weight="700" fill="#fbcfe8">เมืองลอยฟ้าเก็บแสงดาว</text>
    <text x="76" y="326" font-size="25" fill="#e7e5f4">เปิดซอง สะสมการ์ดต้นฉบับ เทรดกับเพื่อนใน Discord</text>
    <rect x="76" y="376" width="330" height="58" rx="29" fill="#ec4899"/>
    <text x="241" y="414" text-anchor="middle" font-size="24" font-weight="800" fill="#fff">เล่นฟรีทุกวัน</text>
    <text x="76" y="536" font-size="20" fill="#cbd5e1">meovvverse · LUMA DRIFT CARDS</text>
  </g>
</svg>
`;
}

export function lumaShopBannerSvg() {
  const picks = ['luma_prao', 'bell_midnight', 'port_wind']
    .map(id => MAIN_CARDS.find(c => c.id === id)).filter(Boolean);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800" role="img" aria-label="เซ็ตการ์ดลูมาดริฟต์">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#082f49"/><stop offset=".55" stop-color="#4c1d95"/><stop offset="1" stop-color="#500724"/></linearGradient></defs>
  <rect width="1200" height="800" fill="url(#g)"/>${stars(13579, 150, 1200, 800)}
  ${picks.map((card, i) => miniCard(card, 300 + i * 300, 392, 1.18, [-7, 0, 7][i])).join('')}
  <g font-family="'Noto Sans Thai',sans-serif" text-anchor="middle">
    <text x="600" y="112" font-size="58" font-weight="800" fill="#fff">การ์ดลูมาดริฟต์</text>
    <text x="600" y="722" font-size="27" font-weight="700" fill="#fbcfe8">ตัวละครและเมืองต้นฉบับของ meovvverse</text>
  </g>
</svg>
`;
}

export const LUMA_CARD_ASSETS = [
  ...MAIN_CARDS.map(card => ({
    file: `public/cards/luma/${card.id}.svg`,
    cardId: card.id,
    code: cardArtMeta(card).code,
    source: 'วาดต้นฉบับด้วยโค้ดใน lib/lumaCardArt.js',
    license: 'งานต้นฉบับของ meovvverse ใช้ในสินค้าและสื่อของร้านได้'
  })),
  { file: 'public/cards/luma/back.svg', cardId: null, code: 'BACK', source: 'วาดต้นฉบับด้วยโค้ดใน lib/lumaCardArt.js', license: 'งานต้นฉบับของ meovvverse ใช้ในสินค้าและสื่อของร้านได้' },
  { file: 'public/cards/luma/share.svg', cardId: null, code: 'SHARE', source: 'วาดต้นฉบับด้วยโค้ดใน lib/lumaCardArt.js', license: 'งานต้นฉบับของ meovvverse ใช้ในสินค้าและสื่อของร้านได้' },
  { file: 'public/cards/luma/shop-banner.svg', cardId: null, code: 'SHOP', source: 'วาดต้นฉบับด้วยโค้ดใน lib/lumaCardArt.js', license: 'งานต้นฉบับของ meovvverse ใช้ในสินค้าและสื่อของร้านได้' }
];
