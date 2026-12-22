// Luma Drift Cards — การ์ดตัวละครต้นฉบับ เมืองลอยฟ้าเก็บแสงดาว
// ชุดแมวเดิมเก็บเป็นชุดพิเศษ ของสะสมผู้เล่นเดิมไม่หาย
// ส่วนบน: pure logic ตรวจได้ ไม่แตะ IO / Discord / เงินจริง (API เดิมทั้งหมดคงไว้เหมือนเดิม)
// ส่วนล่าง (createCatCardStore): ชั้นเก็บข้อมูล SQLite (node:sqlite, ต้องใช้ Node >= 22.5)
//   แทน JSON ไฟล์เดิม รองรับหลายโปรเซสด้วย WAL + busy_timeout + BEGIN IMMEDIATE
// เหรียญเกม "เหรียญแสงดาว" แยกขาดจากเงินจริงและ Wallet ร้านค้าโดยสิ้นเชิง:
// ไม่มีฟังก์ชันแลก/ถอนเหรียญเป็นเงินจริงในไฟล์นี้ และห้ามเพิ่มในชั้นบอท
// (transferCoins ใน store เป็นการโอนภายในระบบเท่านั้น ห้ามเปิดเป็นคำสั่งให้ผู้เล่นโอนกันเอง)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const RARITIES = [
  { id: 'common', label: 'ธรรมดา', rate: 60, color: 0x94a3b8, emoji: '⚪', points: 1 },
  { id: 'uncommon', label: 'ไม่ธรรมดา', rate: 25, color: 0x22c55e, emoji: '🟢', points: 3 },
  { id: 'rare', label: 'หายาก', rate: 10, color: 0x38bdf8, emoji: '🔵', points: 10 },
  { id: 'legendary', label: 'ตำนาน', rate: 4, color: 0xf59e0b, emoji: '🟠', points: 30 },
  { id: 'pink', label: 'แสงชมพูเหนือเมือง', rate: 1, color: 0xec4899, emoji: '🌸', points: 100 }
];
export const RARITY_BY_ID = Object.fromEntries(RARITIES.map(r => [r.id, r]));
const RARITY_RANK = Object.fromEntries(RARITIES.map((r, i) => [r.id, i]));

export const CAT_CARDS_CONFIG = Object.freeze({
  packCost: 60, // เหรียญแสงดาวต่อซอง
  cardsPerPack: 3,
  dailyCoins: 180, // ฟรีรายวัน = เปิดได้ 3 ซองพอดี รับได้วันละครั้ง (เวลาไทย)
  pityLimit: 30, // เปิดการ์ดครบ 30 ใบโดยไม่ได้ระดับหายากขึ้นไป ใบที่ 30 การันตีหายากขึ้นไป
  wishlistMax: 10,
  tradeDailyLimit: 5, // เทรดสำเร็จสูงสุดต่อคนต่อวัน (กันปั๊มหลายบัญชี)
  tradeTtlMs: 15 * 60 * 1000,
  minAccountAgeDaysForDaily: 3, // บัญชี Discord ใหม่เกินไปรับเหรียญฟรีไม่ได้
  minAccountAgeDaysForTrade: 7, // บัญชีใหม่เกินไปเทรดไม่ได้ (กันบัญชีปั๊มโยนการ์ด)
  dropCost: 60, // ดรอปเลือกหนึ่งจากสาม ราคาเท่าซองหนึ่งซอง
  dropChoices: 3,
  dropTtlMs: 10 * 60 * 1000, // ไม่เลือกใน 10 นาที คืนเหรียญเต็มจำนวน
  tagMaxPerCard: 5, // แท็กคลังต่อการ์ดหนึ่งแบบต่อคน
  tagMaxLen: 24
});

// ชุดการ์ด (set) — เก็บครบรับโบนัสเหรียญแสงดาวครั้งเดียวต่อชุด
export const CARD_SETS = [
  { id: 'luma_city', label: 'เมืองลอยฟ้าพราวแสง', theme: 'luma', bonusCoins: 300 },
  { id: 'cloud_port', label: 'ท่าเรือเมฆ', theme: 'luma', bonusCoins: 300 },
  { id: 'star_bell', label: 'หอระฆังดาว', theme: 'luma', bonusCoins: 350 },
  { id: 'aurora_forest', label: 'ป่าแสงเหนือ', theme: 'luma', bonusCoins: 400 },
  { id: 'drift_hot', label: 'ซีซันลมร้อนเหนือเมฆ', theme: 'luma', bonusCoins: 300 },
  { id: 'drift_rainy', label: 'ซีซันฝนดาวตก', theme: 'luma', bonusCoins: 300 },
  { id: 'drift_cool', label: 'ซีซันแสงเหนือปลายปี', theme: 'luma', bonusCoins: 300 },
  { id: 'garden', label: 'ชุดพิเศษเดิม · สวนหลังบ้าน', theme: 'legacy', special: true, bonusCoins: 200 },
  { id: 'market', label: 'ชุดพิเศษเดิม · ตลาดเช้า', theme: 'legacy', special: true, bonusCoins: 200 },
  { id: 'cafe', label: 'ชุดพิเศษเดิม · คาเฟ่', theme: 'legacy', special: true, bonusCoins: 250 },
  { id: 'sea', label: 'ชุดพิเศษเดิม · ชายทะเล', theme: 'legacy', special: true, bonusCoins: 300 },
  { id: 'space', label: 'ชุดพิเศษเดิม · อวกาศ', theme: 'legacy', special: true, bonusCoins: 400 },
  { id: 'season_hot', label: 'ชุดพิเศษเดิม · หน้าร้อน', theme: 'legacy', special: true, bonusCoins: 250 },
  { id: 'season_rainy', label: 'ชุดพิเศษเดิม · หน้าฝน', theme: 'legacy', special: true, bonusCoins: 250 },
  { id: 'season_cool', label: 'ชุดพิเศษเดิม · หน้าหนาว', theme: 'legacy', special: true, bonusCoins: 250 }
];
export const SET_BY_ID = Object.fromEntries(CARD_SETS.map(s => [s.id, s]));

// การ์ดต้นฉบับทั้งหมด ชื่อไทย คิดขึ้นเอง ไม่ใช้ตัวละครลิขสิทธิ์ใด ๆ
// season: null = ออกได้ตลอดปี, 'hot' | 'rainy' | 'cool' = ออกเฉพาะซีซันนั้น
const card = (id, name, rarity, set, season, flavor, extra = {}) => ({ id, name, rarity, set, season, flavor, theme: extra.theme || SET_BY_ID[set]?.theme || 'legacy', character: extra.character || '', role: extra.role || '', outfit: extra.outfit || '', place: extra.place || '', palette: extra.palette || [], special: Boolean(extra.special) });

export const MAIN_CARDS = [
  card('luma_prao', 'พราว นักเก็บแสงดาว', 'common', 'luma_city', null, 'เก็บแสงที่หล่นจากหลังคาเมืองใส่ขวดแก้วทุกเช้า', { character: 'พราว', role: 'นักเก็บแสง', outfit: 'เสื้อคลุมครีมกับผ้าพันคอชมพู', place: 'ถนนหินลอยฟ้า', palette: ['#f9a8d4','#fde68a'] }),
  card('luma_thian', 'เทียน ช่างซ่อมโคมลอย', 'common', 'luma_city', null, 'โคมดับกี่ดวง เขาจุดให้สว่างก่อนฟ้ามืด', { character: 'เทียน', role: 'ช่างโคม', outfit: 'เอี๊ยมน้ำตาลกับถุงมือหนัง', place: 'ตรอกโคมเก่า', palette: ['#f59e0b','#78350f'] }),
  card('luma_nara', 'นารา นักวาดแผนที่เมฆ', 'uncommon', 'luma_city', null, 'แผนที่ของเธอเปลี่ยนทุกครั้งที่ลมเปลี่ยนทิศ', { character: 'นารา', role: 'นักวาดแผนที่', outfit: 'หมวกปีกกว้างสีฟ้า', place: 'หอสังเกตเมฆ', palette: ['#38bdf8','#e0f2fe'] }),
  card('luma_first_light', 'แสงแรกของเมืองพราว', 'rare', 'luma_city', null, 'วันที่เมืองลอยขึ้นเหนือเมฆครั้งแรก', { character: 'พราว', role: 'ผู้เปิดประตูแสง', outfit: 'ชุดขาวทอง', place: 'ประตูเมืองลอยฟ้า', palette: ['#fbbf24','#ec4899'] }),
  card('luma_pink_sky', 'พราวใต้ฟ้าชมพู', 'pink', 'luma_city', null, 'แสงชมพูทั้งเมืองรวมกันในขวดเดียว', { character: 'พราว', role: 'ผู้ถือแสงชมพู', outfit: 'ชุดชมพูขาวปักดาว', place: 'ลานกลางเมือง', palette: ['#ec4899','#ffffff'] }),
  card('port_wind', 'ลมเหนือ กัปตันเรือเมฆ', 'common', 'cloud_port', null, 'เรือของเขาแล่นบนเมฆ ไม่ใช่น้ำ', { character: 'ลมเหนือ', role: 'กัปตันเรือเมฆ', outfit: 'เสื้อคลุมเขียวเข้ม', place: 'ท่าเรือเมฆ', palette: ['#22c55e','#bae6fd'] }),
  card('port_maliwan', 'ใบบุญ ผู้ส่งจดหมายดาวตก', 'common', 'cloud_port', null, 'จดหมายทุกฉบับถึงก่อนดาวตกดับ', { character: 'ใบบุญ', role: 'ผู้ส่งจดหมาย', outfit: 'กระเป๋าหนังใบใหญ่', place: 'สะพานเชือกเหนือเมฆ', palette: ['#fde68a','#86efac'] }),
  card('port_kirin', 'คีริน ช่างเครื่องลม', 'uncommon', 'cloud_port', null, 'ฟังเสียงเครื่องยนต์แล้วรู้ว่าลมจะมาทางไหน', { character: 'คีริน', role: 'ช่างเครื่องลม', outfit: 'แว่นกันลมทองเหลือง', place: 'อู่เรือลอยฟ้า', palette: ['#f59e0b','#334155'] }),
  card('port_storm', 'ฝ่าพายุเมฆม่วง', 'rare', 'cloud_port', null, 'ทั้งท่าเรือหยุดดูเรือลำเดียวฝ่าพายุ', { character: 'ลมเหนือ', role: 'กัปตันเรือเมฆ', outfit: 'เสื้อกันฝนสีม่วง', place: 'ช่องลมพายุ', palette: ['#8b5cf6','#38bdf8'] }),
  card('port_legend', 'เรือตำนานแห่งท่าเมฆ', 'legendary', 'cloud_port', null, 'เรือที่ไม่มีวันจอด เพราะเมืองทั้งเมืองรอแสงจากมัน', { character: 'ลมเหนือ', role: 'กัปตันในตำนาน', outfit: 'ชุดขาวทอง', place: 'ท่าเรือยามค่ำ', palette: ['#f59e0b','#0ea5e9'] }),
  card('bell_arin', 'อาริน ผู้ดูแลหอระฆังดาว', 'common', 'star_bell', null, 'ตีระฆังหนึ่งครั้ง ดาวทั้งฟ้าตื่นพร้อมกัน', { character: 'อาริน', role: 'ผู้ดูแลหอระฆัง', outfit: 'เสื้อคลุมน้ำเงินเข้ม', place: 'หอระฆังดาว', palette: ['#2563eb','#fde68a'] }),
  card('bell_sai', 'สายไหม นักร้อยเสียงระฆัง', 'common', 'star_bell', null, 'ร้อยเสียงระฆังเป็นสร้อยให้เมืองฟัง', { character: 'สายไหม', role: 'นักร้อยเสียง', outfit: 'เดรสม่วงอ่อน', place: 'บันไดหอระฆัง', palette: ['#c4b5fd','#f9a8d4'] }),
  card('bell_echo', 'เสียงก้องข้ามสามเมือง', 'uncommon', 'star_bell', null, 'ระฆังใบเดียวดังไปถึงเมืองที่มองไม่เห็น', { character: 'อาริน', role: 'ผู้ดูแลหอระฆัง', outfit: 'ชุดพิธีสีเงิน', place: 'ยอดหอระฆัง', palette: ['#e5e7eb','#60a5fa'] }),
  card('bell_midnight', 'ระฆังเที่ยงคืนสีชมพู', 'pink', 'star_bell', null, 'คืนเดียวในรอบปีที่ระฆังเปล่งแสงชมพู', { character: 'สายไหม', role: 'ผู้ตีระฆังชมพู', outfit: 'ชุดชมพูเงิน', place: 'หอระฆังเที่ยงคืน', palette: ['#ec4899','#c4b5fd'] }),
  card('aurora_pha', 'ผาไพร ผู้เฝ้าป่าแสงเหนือ', 'common', 'aurora_forest', null, 'เดินป่าด้วยแสงเหนือเป็นตะเกียง', { character: 'ผาไพร', role: 'ผู้เฝ้าป่า', outfit: 'เสื้อคลุมเขียวมอส', place: 'ป่าแสงเหนือ', palette: ['#22c55e','#67e8f9'] }),
  card('aurora_nam', 'น้ำค้าง นักปลูกต้นแสง', 'common', 'aurora_forest', null, 'ต้นไม้ของเธอออกดอกเป็นแสงเล็ก ๆ', { character: 'น้ำค้าง', role: 'นักปลูกต้นแสง', outfit: 'หมวกสานกับผ้ากันเปื้อน', place: 'สวนต้นแสง', palette: ['#86efac','#fde68a'] }),
  card('aurora_river', 'แม่น้ำแสงไหลกลับฟ้า', 'uncommon', 'aurora_forest', null, 'แม่น้ำสายเดียวที่ไหลขึ้นไปบนท้องฟ้า', { character: 'น้ำค้าง', role: 'ผู้เฝ้าแม่น้ำแสง', outfit: 'ชุดฟ้าเขียว', place: 'ริมแม่น้ำแสง', palette: ['#2dd4bf','#38bdf8'] }),
  card('aurora_king', 'ราชาแสงเหนือ', 'legendary', 'aurora_forest', null, 'แสงเหนือทั้งผืนโค้งลงเมื่อเขาก้าวออกมา', { character: 'ผาไพร', role: 'ราชาแสงเหนือ', outfit: 'เสื้อคลุมดำเขียวปักแสง', place: 'ลานแสงเหนือ', palette: ['#052e16','#4ade80'] }),
  card('drift_summer', 'ลมร้อนเหนือเมฆ', 'uncommon', 'drift_hot', 'hot', 'พราวเปิดขวดแสงรับลมร้อนแรกของปี', { character: 'พราว', role: 'นักเก็บแสง', outfit: 'ชุดขาวฟ้า', place: 'ระเบียงเมืองลอยฟ้า', palette: ['#38bdf8','#fde68a'] }),
  card('drift_sun', 'เทศกาลเรือรับแดด', 'rare', 'drift_hot', 'hot', 'เรือเมฆทุกลำกางใบรับแดดพร้อมกัน', { character: 'ลมเหนือ', role: 'กัปตันเรือเมฆ', outfit: 'เสื้อลายแสงแดด', place: 'ท่าเรือเมฆ', palette: ['#f59e0b','#38bdf8'] }),
  card('drift_rain', 'ฝนดาวตกเหนือหอระฆัง', 'uncommon', 'drift_rainy', 'rainy', 'อารินตีระฆังรับฝนดาวทุกดวง', { character: 'อาริน', role: 'ผู้ดูแลหอระฆัง', outfit: 'เสื้อกันฝนสีน้ำเงิน', place: 'หอระฆังดาว', palette: ['#60a5fa','#f9a8d4'] }),
  card('drift_rain_pink', 'ร่มแสงชมพูของพราว', 'pink', 'drift_rainy', 'rainy', 'ฝนดาวตกแต่แสงชมพูไม่เคยเปียก', { character: 'พราว', role: 'ผู้ถือแสงชมพู', outfit: 'ชุดชมพูขาว', place: 'ถนนเปียกแสง', palette: ['#ec4899','#93c5fd'] }),
  card('drift_winter', 'แสงเหนือปลายปี', 'uncommon', 'drift_cool', 'cool', 'ป่าแสงเหนือสว่างที่สุดในคืนสุดท้ายของปี', { character: 'ผาไพร', role: 'ผู้เฝ้าป่า', outfit: 'เสื้อคลุมขนสัตว์สีครีม', place: 'ป่าแสงเหนือ', palette: ['#4ade80','#e0f2fe'] }),
  card('drift_newyear', 'ระฆังปีใหม่เหนือเมืองลอยฟ้า', 'legendary', 'drift_cool', 'cool', 'เสียงระฆังพาแสงปีใหม่ไปทุกหลังคา', { character: 'สายไหม', role: 'นักร้อยเสียง', outfit: 'ชุดทองชมพู', place: 'ยอดหอระฆัง', palette: ['#f59e0b','#ec4899'] })
];

export const LEGACY_CARDS = [
  // ชุดสวนหลังบ้าน
  card('mali', 'มะลิหลับใต้ต้นมะลิ', 'common', 'garden', null, 'หอมจนฝันเป็นดอกไม้'),
  card('thuagok', 'ถั่วงอกนักขุดดิน', 'common', 'garden', null, 'ขุดเก่งกว่าพลั่วของเจ้าของบ้าน'),
  card('buaban', 'บัวบานริมบ่อ', 'uncommon', 'garden', null, 'นั่งเฝ้าปลาแต่ไม่เคยจับได้สักตัว'),
  card('fukthong', 'ฟักทองยักษ์ผู้พิทักษ์สวน', 'rare', 'garden', null, 'ตัวใหญ่กว่าฟักทองที่มันนอนทับ'),
  card('suan_queen', 'ราชินีสวนชมพู', 'pink', 'garden', null, 'กลีบดอกไม้ร่วงตามทุกก้าวที่เดิน'),
  // ชุดตลาดเช้า
  card('khao_niao', 'ข้าวเหนียวห่อใบตอง', 'common', 'market', null, 'ชอบนอนในตะกร้าข้างแผงข้าวเหนียว'),
  card('pla_thu', 'ปลาทูนักชิม', 'common', 'market', null, 'ชิมทุกแผงแต่จ่ายด้วยเสียงเมี้ยว'),
  card('som_tam', 'ส้มตำเผ็ดน้อย', 'uncommon', 'market', null, 'เผ็ดน้อยของมันคือเผ็ดมากของคนอื่น'),
  card('mae_kha', 'แม่ค้าเหมียวตลาดเช้า', 'rare', 'market', null, 'ทอนเงินแม่นกว่าเครื่องคิดเลข'),
  card('talat_legend', 'ตำนานตลาดรุ่งอรุณ', 'legendary', 'market', null, 'ปรากฏตัวเฉพาะตอนฟ้าสางเท่านั้น'),
  // ชุดหอระฆังดาว
  card('latte', 'ลาเต้อาร์ตหัวใจ', 'common', 'cafe', null, 'ฟองนมบนหนวดคือลายเซ็นประจำตัว'),
  card('croissant', 'ครัวซองต์อบใหม่', 'common', 'cafe', null, 'อบอุ่นและกรอบนอกนุ่มในเหมือนขนมปัง'),
  card('matcha', 'มัทฉะเข้มข้น', 'uncommon', 'cafe', null, 'ตื่นตลอดเวลาเพราะคาเฟอีนในสายเลือด'),
  card('barista', 'บาริสต้าอุ้งเท้าทอง', 'rare', 'cafe', null, 'ชงกาแฟด้วยอุ้งเท้าเดียวไม่หกสักหยด'),
  card('cafe_pink', 'เจ้าของคาเฟ่ชมพู', 'pink', 'cafe', null, 'ร้านของมันไม่มีวันปิด เพราะมันไม่เคยตื่นมาเปิด'),
  // ชุดชายทะเล
  card('sai', 'ทรายติดอุ้งเท้า', 'common', 'sea', null, 'เดินไปไหนทรายตามไปทุกที่'),
  card('pu', 'ปูน้อยเพื่อนซี้', 'common', 'sea', null, 'เพื่อนต่างสายพันธุ์ที่หนีบกันทุกวัน'),
  card('kluen', 'คลื่นซัดฝั่ง', 'uncommon', 'sea', null, 'วิ่งหนีคลื่นเร็วกว่าแสง'),
  card('prathan', 'กัปตันเรือประมง', 'rare', 'sea', null, 'ออกเรือทุกเช้า กลับมาพร้อมปลาเต็มลำ'),
  card('sea_legend', 'เงือกแมวแห่งทะเลลึก', 'legendary', 'sea', null, 'เสียงร้องของมันทำให้คลื่นสงบ'),
  // ชุดอวกาศเหมียว
  card('dao', 'ดาวเคราะห์น้อยขี้เซา', 'uncommon', 'space', null, 'โคจรรอบโซฟาเป็นวงรี'),
  card('jan', 'จันทร์เสี้ยวบนหลังคา', 'uncommon', 'space', null, 'เห่าพระจันทร์แทนหมาเป็นบางคืน'),
  card('rocket', 'นักบินกล่องกระดาษ', 'rare', 'space', null, 'กล่องใบเดียวพาไปได้ทั้งจักรวาล'),
  card('nebula', 'เนบิวลาขนฟู', 'legendary', 'space', null, 'ขนของมันคือกลุ่มดาวที่ยังไม่มีชื่อ'),
  card('galaxy_pink', 'กาแล็กซีชมพู', 'pink', 'space', null, 'ใจกลางกาแล็กซีคืออุ้งเท้าสีชมพูของมัน'),
  // การ์ดประจำซีซันหน้าร้อน (มี.ค.–พ.ค.)
  card('songkran', 'สงกรานต์เปียกปอน', 'rare', 'season_hot', 'hot', 'โดนสาดน้ำแต่ยังทำหน้าเท่'),
  card('mamuang', 'มะม่วงสุกทองคำ', 'legendary', 'season_hot', 'hot', 'หวานจนผึ้งต้องขอคิว'),
  // การ์ดประจำซีซันหน้าฝน (มิ.ย.–ต.ค.)
  card('rom', 'ร่มคันจิ๋ว', 'uncommon', 'season_rainy', 'rainy', 'ร่มเล็กกว่าตัวแต่ใจใหญ่กว่า'),
  card('fon_chomphu', 'ฝนชมพูโปรยปราย', 'pink', 'season_rainy', 'rainy', 'ฝนที่ตกเป็นกลีบซากุระเฉพาะที่มันยืน'),
  // การ์ดประจำซีซันหน้าหนาว (พ.ย.–ก.พ.)
  card('pha_hom', 'ผ้าห่มผืนโปรด', 'uncommon', 'season_cool', 'cool', 'ยึดผ้าห่มทั้งผืนไว้คนเดียว'),
  card('mok', 'หมอกยามเช้าบนดอย', 'legendary', 'season_cool', 'cool', 'โผล่จากหมอกมาขอข้าวเช้าเสมอ')
];
for (const c of LEGACY_CARDS) { c.theme = 'legacy'; c.special = true; }
export const CAT_CARDS = [...MAIN_CARDS, ...LEGACY_CARDS];
export const CARD_BY_ID = Object.fromEntries(CAT_CARDS.map(c => [c.id, c]));

// รหัสประจำแบบการ์ด ใช้โชว์บนเว็บ แผง Discord และรูปการ์ด ต้องตรงกันทุกที่
// ชุดหลักเรียงตามลำดับใน MAIN_CARDS ชุดพิเศษเดิมใช้ LD-S ตามลำดับของตัวเอง
// เพิ่มการ์ดชุดหลักใบใหม่ทีหลัง รหัสชุดพิเศษเดิมจึงไม่ขยับตาม
// การ์ดนอกแคตตาล็อกปัจจุบัน (ของเดิมที่ย้ายข้อมูลมา) สร้างรหัสจาก id เดิม
// แบบตายตัว ใบเดิมได้รหัสเดิมทุกครั้ง ไม่ต้องแก้ข้อมูลคอลเลกชันของผู้เล่น
// รหัสนี้คู่กับเลขพิมพ์รายใบ (printNo) คือรหัสเฉพาะใบจริงของแต่ละคน
export function cardCode(cardOrId) {
  const id = String(typeof cardOrId === 'string' ? cardOrId : cardOrId?.id || '');
  const mainIndex = MAIN_CARDS.findIndex(c => c.id === id);
  if (mainIndex >= 0) return `LD-${String(mainIndex + 1).padStart(3, '0')}`;
  const legacyIndex = LEGACY_CARDS.findIndex(c => c.id === id);
  if (legacyIndex >= 0) return `LD-S${String(legacyIndex + 1).padStart(2, '0')}`;
  let h = 2166136261;
  for (const ch of id || 'unknown') { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return `LD-U${(h >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(-6)}`;
}

export function findCard(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return null;
  if (CARD_BY_ID[q]) return CARD_BY_ID[q];
  return CAT_CARDS.find(c => c.name.toLowerCase() === q)
    || CAT_CARDS.find(c => c.name.toLowerCase().includes(q))
    || null;
}

// ---------- วันที่ / ซีซัน (อิงเวลาไทย) ----------
export function bangkokDateKey(nowMs = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date(nowMs));
}

export function seasonOf(nowMs = Date.now()) {
  const month = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Bangkok', month: 'numeric'
  }).format(new Date(nowMs)));
  if (month >= 3 && month <= 5) return { id: 'hot', label: 'หน้าร้อน' };
  if (month >= 6 && month <= 10) return { id: 'rainy', label: 'หน้าฝน' };
  return { id: 'cool', label: 'หน้าหนาว' };
}

export function cardsInPool(seasonId) {
  return MAIN_CARDS.filter(c => !c.season || c.season === seasonId);
}

// ---------- สถานะผู้เล่น ----------
const cleanCount = v => Math.max(0, Math.floor(Number(v) || 0));

export function createPlayerState() {
  return {
    coins: 0,
    pity: 0, // จำนวนการ์ดที่เปิดติดกันโดยไม่ได้ระดับหายากขึ้นไป
    collection: {}, // cardId -> จำนวนใบ
    wishlist: [],
    claimedSets: [],
    lastDailyKey: '',
    tradeDayKey: '',
    tradesToday: 0,
    packsOpened: 0,
    updatedAt: ''
  };
}

export function normalizePlayerState(raw) {
  const s = createPlayerState();
  if (!raw || typeof raw !== 'object') return s;
  s.coins = cleanCount(raw.coins);
  s.pity = Math.min(CAT_CARDS_CONFIG.pityLimit - 1, cleanCount(raw.pity));
  if (raw.collection && typeof raw.collection === 'object') {
    for (const [id, n] of Object.entries(raw.collection)) {
      if (CARD_BY_ID[id] && cleanCount(n) > 0) s.collection[id] = cleanCount(n);
    }
  }
  if (Array.isArray(raw.wishlist)) {
    s.wishlist = [...new Set(raw.wishlist.filter(id => CARD_BY_ID[id]))]
      .slice(0, CAT_CARDS_CONFIG.wishlistMax);
  }
  if (Array.isArray(raw.claimedSets)) {
    s.claimedSets = [...new Set(raw.claimedSets.filter(id => SET_BY_ID[id]))];
  }
  s.lastDailyKey = String(raw.lastDailyKey || '');
  s.tradeDayKey = String(raw.tradeDayKey || '');
  s.tradesToday = cleanCount(raw.tradesToday);
  s.packsOpened = cleanCount(raw.packsOpened);
  s.updatedAt = String(raw.updatedAt || '');
  return s;
}

const cloneState = state => normalizePlayerState(JSON.parse(JSON.stringify(state || {})));

// ---------- เหรียญแสงดาว (ไม่ติดลบเด็ดขาด) ----------
export function addCoins(state, amount) {
  const next = cloneState(state);
  const value = cleanCount(amount);
  if (value <= 0) return { ok: false, reason: 'จำนวนเหรียญไม่ถูกต้อง', state: next };
  next.coins += value;
  return { ok: true, state: next, balance: next.coins };
}

export function spendCoins(state, amount) {
  const next = cloneState(state);
  const value = cleanCount(amount);
  if (value <= 0) return { ok: false, reason: 'จำนวนเหรียญไม่ถูกต้อง', state: next };
  if (next.coins < value) {
    return { ok: false, reason: `เหรียญแสงดาวไม่พอ (มี ${next.coins} ต้องใช้ ${value})`, state: next };
  }
  next.coins -= value;
  return { ok: true, state: next, balance: next.coins };
}

const accountAgeDays = (createdAtMs, nowMs) =>
  Number.isFinite(Number(createdAtMs)) && Number(createdAtMs) > 0
    ? Math.floor((nowMs - Number(createdAtMs)) / 86400000)
    : null;

// เหรียญฟรีรายวัน: วันละครั้งตามเวลาไทย บัญชีใหม่เกินไปรับไม่ได้ (กันปั๊มหลายบัญชี)
export function claimDaily(state, { nowMs = Date.now(), accountCreatedAtMs = null } = {}) {
  const next = cloneState(state);
  const age = accountAgeDays(accountCreatedAtMs, nowMs);
  if (age !== null && age < CAT_CARDS_CONFIG.minAccountAgeDaysForDaily) {
    return {
      ok: false,
      reason: `บัญชี Discord ต้องมีอายุอย่างน้อย ${CAT_CARDS_CONFIG.minAccountAgeDaysForDaily} วันถึงจะรับเหรียญฟรีได้`,
      state: next
    };
  }
  const today = bangkokDateKey(nowMs);
  if (next.lastDailyKey === today) {
    return { ok: false, reason: 'วันนี้รับเหรียญฟรีไปแล้ว พรุ่งนี้มาใหม่นะ', state: next };
  }
  next.lastDailyKey = today;
  next.coins += CAT_CARDS_CONFIG.dailyCoins;
  next.updatedAt = new Date(nowMs).toISOString();
  return { ok: true, state: next, granted: CAT_CARDS_CONFIG.dailyCoins, balance: next.coins };
}

// ---------- สุ่มการ์ด / pity ----------
// กฎที่โชว์ผู้เล่น: ตัวนับนับเฉพาะใบที่ได้รับเข้าคลังติดกันโดยไม่ได้ระดับ
// หายากขึ้นไป เปิดซองนับครบทุกใบในซอง ดรอปนับเฉพาะใบที่เลือกเก็บ
// ใบที่เห็นในดรอปแต่ไม่ได้เลือกไม่นับ ได้หายากขึ้นไปเมื่อไรตัวนับเริ่มใหม่
// นับครบ 29 ใบติดกัน ใบถัดไป (ใบที่ 30) การันตีหายากขึ้นไป
// ตัวนับจึงไม่มีวันเกิน 29 ข้อมูลเดิมที่ค้าง 30 ให้ถือเป็น 29 (อีก 1 ใบการันตี)
export function pityRemainingOf(pity) {
  const counted = Math.min(CAT_CARDS_CONFIG.pityLimit - 1, cleanCount(pity));
  return CAT_CARDS_CONFIG.pityLimit - counted;
}
export function nextPityAfter(rarity, pity) {
  if (RARITY_RANK[rarity] >= RARITY_RANK.rare) return 0;
  return Math.min(CAT_CARDS_CONFIG.pityLimit - 1, cleanCount(pity) + 1);
}
const clamp01 = v => Math.max(0, Math.min(0.999999999, Number(v) || 0));

export function drawRarity(rng = Math.random, pity = 0) {
  const pityTriggered = cleanCount(pity) >= CAT_CARDS_CONFIG.pityLimit - 1;
  const pool = pityTriggered ? RARITIES.filter(r => RARITY_RANK[r.id] >= RARITY_RANK.rare) : RARITIES;
  const total = pool.reduce((sum, r) => sum + r.rate, 0);
  let roll = clamp01(rng()) * total;
  for (const r of pool) {
    roll -= r.rate;
    if (roll < 0) return { rarity: r.id, pityTriggered };
  }
  return { rarity: pool[pool.length - 1].id, pityTriggered };
}

export function drawCard({ rng = Math.random, pity = 0, nowMs = Date.now() } = {}) {
  const season = seasonOf(nowMs);
  const { rarity, pityTriggered } = drawRarity(rng, pity);
  let pool = cardsInPool(season.id).filter(c => c.rarity === rarity);
  if (!pool.length) pool = MAIN_CARDS.filter(c => c.rarity === rarity);
  const cardDef = pool[Math.floor(clamp01(rng()) * pool.length)];
  return {
    card: cardDef,
    rarity,
    pityTriggered,
    nextPity: nextPityAfter(rarity, pity),
    season
  };
}

// ---------- ชุดการ์ด ----------
export function computeSets(collection = {}) {
  return CARD_SETS.map(set => {
    const cards = CAT_CARDS.filter(c => c.set === set.id);
    const owned = cards.filter(c => cleanCount(collection[c.id]) > 0);
    const missing = cards.filter(c => cleanCount(collection[c.id]) <= 0);
    return {
      setId: set.id,
      label: set.label,
      bonusCoins: set.bonusCoins,
      theme: set.theme,
      special: Boolean(set.special),
      ownedCount: owned.length,
      total: cards.length,
      complete: missing.length === 0,
      missingIds: missing.map(c => c.id)
    };
  });
}

// ---------- เปิดซอง ----------
export function openPack(state, { rng = Math.random, nowMs = Date.now() } = {}) {
  const spent = spendCoins(state, CAT_CARDS_CONFIG.packCost);
  if (!spent.ok) return { ok: false, reason: spent.reason, state: spent.state };
  const next = spent.state;
  const beforeComplete = new Set(computeSets(next.collection).filter(s => s.complete).map(s => s.setId));
  const drawn = [];
  for (let i = 0; i < CAT_CARDS_CONFIG.cardsPerPack; i += 1) {
    const result = drawCard({ rng, pity: next.pity, nowMs });
    const isNew = cleanCount(next.collection[result.card.id]) === 0;
    next.collection[result.card.id] = cleanCount(next.collection[result.card.id]) + 1;
    next.pity = result.nextPity;
    drawn.push({ ...result.card, isNew, pityTriggered: result.pityTriggered });
  }
  next.packsOpened += 1;
  // โบนัสเก็บครบชุด: จ่ายครั้งเดียวต่อชุดเท่านั้น
  const setBonuses = [];
  for (const s of computeSets(next.collection)) {
    if (s.complete && !beforeComplete.has(s.setId) && !next.claimedSets.includes(s.setId)) {
      next.claimedSets.push(s.setId);
      next.coins += s.bonusCoins;
      setBonuses.push({ setId: s.setId, label: s.label, bonusCoins: s.bonusCoins });
    }
  }
  next.updatedAt = new Date(nowMs).toISOString();
  const best = drawn.reduce((a, b) => (RARITY_RANK[b.rarity] > RARITY_RANK[a.rarity] ? b : a), drawn[0]);
  return {
    ok: true,
    state: next,
    cards: drawn,
    bestRarity: best.rarity,
    cost: CAT_CARDS_CONFIG.packCost,
    balance: next.coins,
    pity: next.pity,
    pityRemaining: pityRemainingOf(next.pity),
    setBonuses,
    season: seasonOf(nowMs)
  };
}

// ---------- wishlist ----------
export function toggleWishlist(state, cardId) {
  const next = cloneState(state);
  if (!CARD_BY_ID[cardId]) return { ok: false, reason: 'ไม่พบการ์ดนี้', state: next };
  const idx = next.wishlist.indexOf(cardId);
  if (idx >= 0) {
    next.wishlist.splice(idx, 1);
    return { ok: true, state: next, added: false, wishlist: next.wishlist };
  }
  if (next.wishlist.length >= CAT_CARDS_CONFIG.wishlistMax) {
    return { ok: false, reason: `wishlist เต็มแล้ว (สูงสุด ${CAT_CARDS_CONFIG.wishlistMax} ใบ)`, state: next };
  }
  next.wishlist.push(cardId);
  return { ok: true, state: next, added: true, wishlist: next.wishlist };
}

// ---------- คะแนนนักสะสม / อันดับ ----------
export function collectorScore(state) {
  const s = normalizePlayerState(state);
  let score = 0;
  let unique = 0;
  let total = 0;
  for (const [id, n] of Object.entries(s.collection)) {
    const pts = RARITY_BY_ID[CARD_BY_ID[id].rarity].points;
    unique += 1;
    total += n;
    score += pts * 10 + Math.min(n - 1, 5) * pts; // ใบซ้ำให้แต้มน้อยกว่า กันปั๊มใบเดียว
  }
  const setsComplete = computeSets(s.collection).filter(x => x.complete).length;
  score += setsComplete * 150;
  return { score, unique, total, setsComplete };
}

export function rankCollectors(players = {}, limit = 10) {
  return Object.entries(players)
    .map(([userId, state]) => ({ userId, ...collectorScore(state) }))
    .filter(r => r.total > 0)
    .sort((a, b) => b.score - a.score || b.unique - a.unique || String(a.userId).localeCompare(String(b.userId)))
    .slice(0, Math.max(1, cleanCount(limit) || 10));
}

// ---------- เทรด (แลก 1 ต่อ 1 เท่านั้น ยืนยันสองฝ่าย) ----------
// แลกแบบ 1:1 เสมอ + ห้ามโอนเหรียญในการเทรด = บัญชีปั๊มโยนการ์ดฝ่ายเดียวไม่ได้
export function createTradeOffer({
  id, fromId, toId, giveCardId, wantCardId, nowMs = Date.now()
} = {}) {
  if (!id || !fromId || !toId) return { ok: false, reason: 'ข้อมูลเทรดไม่ครบ' };
  if (String(fromId) === String(toId)) return { ok: false, reason: 'เทรดกับตัวเองไม่ได้' };
  if (!CARD_BY_ID[giveCardId] || !CARD_BY_ID[wantCardId]) return { ok: false, reason: 'ไม่เจอการ์ดใบนั้น' };
  if (giveCardId === wantCardId) return { ok: false, reason: 'การ์ดสองฝั่งเป็นใบเดียวกัน เทรดไปก็ไม่มีอะไรเปลี่ยน' };
  return {
    ok: true,
    offer: {
      id: String(id),
      fromId: String(fromId),
      toId: String(toId),
      giveCardId,
      wantCardId,
      status: 'pending', // pending | executed | cancelled | expired
      confirmations: { from: false, to: false },
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + CAT_CARDS_CONFIG.tradeTtlMs).toISOString()
    }
  };
}

const isExpired = (offer, nowMs) => Date.parse(offer?.expiresAt || '') <= nowMs;

export function confirmTradeOffer(offer, actorId, nowMs = Date.now()) {
  if (!offer || offer.status !== 'pending') return { ok: false, reason: 'รายการเทรดนี้ปิดไปแล้ว' };
  if (isExpired(offer, nowMs)) {
    return { ok: false, reason: 'รายการเทรดหมดอายุแล้ว', offer: { ...offer, status: 'expired' } };
  }
  const next = JSON.parse(JSON.stringify(offer));
  if (String(actorId) === next.fromId) next.confirmations.from = true;
  else if (String(actorId) === next.toId) next.confirmations.to = true;
  else return { ok: false, reason: 'เฉพาะคู่เทรดเท่านั้นที่ยืนยันได้' };
  return {
    ok: true,
    offer: next,
    bothConfirmed: Boolean(next.confirmations.from && next.confirmations.to)
  };
}

export function cancelTradeOffer(offer, actorId) {
  if (!offer || offer.status !== 'pending') return { ok: false, reason: 'รายการเทรดนี้ปิดไปแล้ว' };
  if (String(actorId) !== offer.fromId && String(actorId) !== offer.toId) {
    return { ok: false, reason: 'เฉพาะคู่เทรดเท่านั้นที่ยกเลิกได้' };
  }
  return { ok: true, offer: { ...JSON.parse(JSON.stringify(offer)), status: 'cancelled' } };
}

function tradesUsedToday(state, nowMs) {
  return state.tradeDayKey === bangkokDateKey(nowMs) ? state.tradesToday : 0;
}

// เทรดทีเดียวจบในเชิงตรรกะ: ตรวจทุกเงื่อนไขก่อนแตะสถานะใด ๆ
// ถ้าเงื่อนไขใดไม่ผ่าน จะคืนสถานะเดิมทั้งสองฝ่าย (ไม่มีการ์ดหายหรือซ้ำ)
// ผู้เรียก (ชั้นบอท) ต้องถือ lock ระหว่างอ่าน-แก้-เขียนไฟล์ เพื่อกัน race ข้ามคำสั่ง
export function executeTrade(fromState, toState, offer, {
  nowMs = Date.now(),
  fromAccountCreatedAtMs = null,
  toAccountCreatedAtMs = null
} = {}) {
  const from = cloneState(fromState);
  const to = cloneState(toState);
  const fail = reason => ({ ok: false, reason, fromState: from, toState: to, offer });
  if (!offer || offer.status !== 'pending') return fail('รายการเทรดนี้ปิดไปแล้ว (กันเทรดซ้ำ)');
  if (isExpired(offer, nowMs)) return { ...fail('รายการเทรดหมดอายุแล้ว'), offer: { ...offer, status: 'expired' } };
  if (!offer.confirmations?.from || !offer.confirmations?.to) {
    return fail('ต้องยืนยันครบทั้งสองฝ่ายก่อนเทรด');
  }
  for (const [label, created] of [['ผู้เสนอ', fromAccountCreatedAtMs], ['คู่เทรด', toAccountCreatedAtMs]]) {
    const age = accountAgeDays(created, nowMs);
    if (age !== null && age < CAT_CARDS_CONFIG.minAccountAgeDaysForTrade) {
      return fail(`บัญชี Discord ของ${label}ต้องมีอายุอย่างน้อย ${CAT_CARDS_CONFIG.minAccountAgeDaysForTrade} วันถึงจะเทรดได้`);
    }
  }
  if (tradesUsedToday(from, nowMs) >= CAT_CARDS_CONFIG.tradeDailyLimit
    || tradesUsedToday(to, nowMs) >= CAT_CARDS_CONFIG.tradeDailyLimit) {
    return fail(`เทรดครบโควตาวันนี้แล้ว (สูงสุด ${CAT_CARDS_CONFIG.tradeDailyLimit} ครั้งต่อวัน)`);
  }
  // ตรวจความเป็นเจ้าของ ณ วินาทีเทรดจริง ไม่ใช่ตอนเสนอ
  if (cleanCount(from.collection[offer.giveCardId]) < 1) return fail('ผู้เสนอไม่มีการ์ดใบที่จะให้แล้ว');
  if (cleanCount(to.collection[offer.wantCardId]) < 1) return fail('คู่เทรดไม่มีการ์ดใบที่ขอแล้ว');

  const today = bangkokDateKey(nowMs);
  const move = (state, outId, inId) => {
    state.collection[outId] -= 1;
    if (state.collection[outId] <= 0) delete state.collection[outId];
    state.collection[inId] = cleanCount(state.collection[inId]) + 1;
    state.tradesToday = tradesUsedToday(state, nowMs) + 1;
    state.tradeDayKey = today;
    state.updatedAt = new Date(nowMs).toISOString();
  };
  move(from, offer.giveCardId, offer.wantCardId);
  move(to, offer.wantCardId, offer.giveCardId);
  return {
    ok: true,
    fromState: from,
    toState: to,
    offer: { ...JSON.parse(JSON.stringify(offer)), status: 'executed', executedAt: new Date(nowMs).toISOString() }
  };
}

export function collectionSummary(state, nowMs = Date.now()) {
  const s = normalizePlayerState(state);
  const season = seasonOf(nowMs);
  const pool = cardsInPool(season.id);
  const ownedInPool = pool.filter(c => cleanCount(s.collection[c.id]) > 0).length;
  return {
    coins: s.coins,
    pity: s.pity,
    pityRemaining: pityRemainingOf(s.pity),
    packsOpened: s.packsOpened,
    season,
    poolTotal: pool.length,
    ownedInPool,
    ...collectorScore(s),
    sets: computeSets(s.collection),
    wishlist: s.wishlist.map(id => CARD_BY_ID[id])
  };
}


// ---------- สภาพการ์ด / เลขพิมพ์ / กรอบและสี / แท็กคลัง / ย่อยการ์ด ----------
// การ์ดแต่ละใบที่ถือจริงมีเลขพิมพ์ (ลำดับที่พิมพ์ของแบบนั้นทั้งเซิร์ฟเวอร์)
// กับสภาพของใบนั้นแยกกัน ใบเก่าที่มีอยู่ก่อนระบบนี้ยังอยู่ครบ เลขพิมพ์จะถูก
// ออกให้ตอนเปิดคลังครั้งแรกหลังอัปเดต สภาพตั้งเป็น "สภาพดี" ตามเดิม
export const CARD_CONDITIONS = [
  { id: 'mint', label: 'สภาพกริบ', rate: 5, dismantleRatio: 1.5, powerBonus: 3 },
  { id: 'near_mint', label: 'เกือบกริบ', rate: 20, dismantleRatio: 1.25, powerBonus: 2 },
  { id: 'standard', label: 'สภาพดี', rate: 55, dismantleRatio: 1, powerBonus: 1 },
  { id: 'worn', label: 'มีรอยใช้งาน', rate: 20, dismantleRatio: 0.7, powerBonus: 0 }
];
export const CONDITION_BY_ID = Object.fromEntries(CARD_CONDITIONS.map(c => [c.id, c]));

export function rollCondition(rng = Math.random) {
  const total = CARD_CONDITIONS.reduce((sum, c) => sum + c.rate, 0);
  let roll = clamp01(rng()) * total;
  for (const c of CARD_CONDITIONS) {
    roll -= c.rate;
    if (roll < 0) return c.id;
  }
  return 'standard';
}

// กรอบการ์ด: ของตกแต่งล้วน ไม่มีผลกับพลังต่อสู้ ซื้อครั้งเดียวใช้ได้ทุกใบ
// ราคา frame_gold/frame_pink ตรงกับ COSMETIC_SINKS ใน catActivity.js
export const CARD_FRAMES = [
  { id: 'frame_wood', label: 'กรอบไม้โคมเก่า', color: '#b45309', coins: 200 },
  { id: 'frame_sky', label: 'กรอบฟ้าเหนือเมฆ', color: '#38bdf8', coins: 300 },
  { id: 'frame_aurora', label: 'กรอบแสงเหนือ', color: '#4ade80', coins: 400 },
  { id: 'frame_gold', label: 'กรอบการ์ดสีทอง', color: '#f59e0b', coins: 500 },
  { id: 'frame_pink', label: 'กรอบการ์ดชมพู', color: '#ec4899', coins: 500 },
  { id: 'frame_midnight', label: 'กรอบเที่ยงคืนหอระฆัง', color: '#312e81', coins: 600 }
];
export const FRAME_BY_ID = Object.fromEntries(CARD_FRAMES.map(f => [f.id, f]));

// ไม่ใส่กรอบที่ซื้อ สีขอบตามระดับความหายากของการ์ดใบนั้น
export function defaultFrameForCard(cardDef) {
  const rarity = RARITY_BY_ID[cardDef?.rarity] || RARITIES[0];
  return {
    id: `rarity_${rarity.id}`,
    label: `ขอบ${rarity.label}`,
    color: `#${rarity.color.toString(16).padStart(6, '0')}`
  };
}

export function frameForCopy(copy) {
  return FRAME_BY_ID[copy?.frameId] || defaultFrameForCard(CARD_BY_ID[copy?.cardId]);
}

// ย่อยการ์ดใบซ้ำเป็นเหรียญแสงดาว ค่าตามระดับกับสภาพใบนั้น
// เปิดซอง 60 เหรียญได้ 3 ใบ ย่อยทิ้งทั้งซองโดยเฉลี่ยได้น้อยกว่าค่าซองเสมอ
export function dismantleValue(cardId, conditionId = 'standard') {
  const cardDef = CARD_BY_ID[cardId];
  if (!cardDef) return 0;
  const base = RARITY_BY_ID[cardDef.rarity].points * 3;
  const ratio = CONDITION_BY_ID[conditionId]?.dismantleRatio ?? 1;
  return Math.max(1, Math.floor(base * ratio));
}

// ย่อยได้เฉพาะใบซ้ำ ใบสุดท้ายของแบบนั้นเก็บไว้เสมอ ชุดที่เก็บครบจึงไม่พัง
export function planDismantle(state, cardId, count = 1) {
  const s = normalizePlayerState(state);
  if (!CARD_BY_ID[cardId]) return { ok: false, reason: 'ไม่พบการ์ดนี้' };
  const owned = cleanCount(s.collection[cardId]);
  const want = cleanCount(count);
  if (want <= 0) return { ok: false, reason: 'ใส่จำนวนใบที่จะย่อยก่อน' };
  if (owned <= 1) return { ok: false, reason: 'เหลือใบสุดท้ายของแบบนี้ ย่อยไม่ได้ เก็บไว้ให้ครบชุดก่อน' };
  if (want > owned - 1) {
    return { ok: false, reason: `ย่อยได้สูงสุด ${owned - 1} ใบ (ต้องเหลือติดคลัง 1 ใบ)` };
  }
  return { ok: true, cardId, count: want, ownedBefore: owned, ownedAfter: owned - want };
}

// แท็กคลัง: ชื่อสั้น ๆ ที่ผู้เล่นตั้งเอง เช่น "ใบโปรด" "รอเทรด" ตัดช่องว่างหัวท้าย
export function cleanTagName(raw) {
  const tag = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, CAT_CARDS_CONFIG.tagMaxLen);
  return tag || null;
}

// กรองคลังตามแท็ก/ชุด/ระดับ ใช้ทำหน้ารายการการ์ดแบบมีตัวกรอง
export function filterCollection(state, { tag = null, tagsByCard = {}, setId = null, rarity = null, wishlistOnly = false } = {}) {
  const s = normalizePlayerState(state);
  const cleanTag = tag ? cleanTagName(tag) : null;
  return Object.entries(s.collection)
    .map(([cardId, count]) => ({ ...CARD_BY_ID[cardId], count, tags: tagsByCard[cardId] || [] }))
    .filter(row => !cleanTag || row.tags.includes(cleanTag))
    .filter(row => !setId || row.set === setId)
    .filter(row => !rarity || row.rarity === rarity)
    .filter(row => !wishlistOnly || s.wishlist.includes(row.id))
    .sort((a, b) => RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity] || a.name.localeCompare(b.name, 'th'));
}

// รายการอยากได้: การ์ดที่โผล่มาในดรอป/ซองตรงกับ wishlist หรือเปล่า
export function wishlistHits(state, cardIds = []) {
  const s = normalizePlayerState(state);
  return [...new Set(cardIds)].filter(id => s.wishlist.includes(id));
}

// ใครถือการ์ดที่อีกฝ่ายอยากได้บ้าง ใช้เสนอเทรดให้ตรงใจทั้งสองฝั่ง
export function findWishlistMatches(players = {}, userId, limit = 10) {
  const me = normalizePlayerState(players[userId]);
  if (!me.wishlist.length) return [];
  const myDupes = Object.entries(me.collection).filter(([, n]) => n > 1).map(([id]) => id);
  const rows = [];
  for (const [otherId, raw] of Object.entries(players)) {
    if (String(otherId) === String(userId)) continue;
    const other = normalizePlayerState(raw);
    const theyHave = me.wishlist.filter(id => cleanCount(other.collection[id]) > 1);
    if (!theyHave.length) continue;
    const iCanGive = myDupes.filter(id => other.wishlist.includes(id));
    rows.push({ userId: otherId, theyHave, iCanGive, mutual: iCanGive.length > 0 });
  }
  return rows
    .sort((a, b) => Number(b.mutual) - Number(a.mutual) || b.theyHave.length - a.theyHave.length)
    .slice(0, Math.max(1, cleanCount(limit) || 10));
}

// ดรอปเลือกหนึ่งจากสาม: สุ่มสามใบให้เห็นก่อน จ่ายเท่าซองหนึ่งซอง
// ตัวนับการันตีไม่เดินตอนเห็นใบ เดินเฉพาะใบที่เลือกเก็บเข้าคลังจริง
// (ชั้น store บวก/รีเซ็ตตัวนับตอน claimDrop ตามระดับใบที่เลือก)
// ไม่เลือกทันเวลาคืนเหรียญเต็มและตัวนับไม่ขยับ จึงปั๊มตัวนับฟรีไม่ได้
// ถ้าตัวการันตีเต็มอยู่แล้ว (29 ใบติดกัน) สามใบที่เห็นเป็นหายากขึ้นไปทั้งหมด
// เลือกใบไหนก็ได้ใบการันตี แล้วตัวนับเริ่มใหม่ตอนเก็บใบนั้น
export function drawDropChoices(state, { rng = Math.random, nowMs = Date.now() } = {}) {
  const s = normalizePlayerState(state);
  const guaranteed = s.pity >= CAT_CARDS_CONFIG.pityLimit - 1;
  const choices = [];
  for (let i = 0; i < CAT_CARDS_CONFIG.dropChoices; i += 1) {
    // ใบที่เห็นไม่นับเข้าตัวการันตี สุ่มตามอัตราปกติ ยกเว้นรอบการันตีเต็ม
    const result = drawCard({
      rng,
      pity: guaranteed ? CAT_CARDS_CONFIG.pityLimit - 1 : 0,
      nowMs
    });
    choices.push({
      ...result.card,
      isNew: cleanCount(s.collection[result.card.id]) === 0,
      wishlist: s.wishlist.includes(result.card.id),
      pityTriggered: guaranteed
    });
  }
  return {
    choices,
    guaranteed,
    pity: s.pity,
    nextPity: s.pity,
    pityRemaining: pityRemainingOf(s.pity),
    season: seasonOf(nowMs)
  };
}

// ---------- ชั้นเก็บข้อมูล SQLite (node:sqlite) ----------
// แทนที่ JSON ไฟล์เดียว { players, trades, pulls } เดิมของชั้นบอท
// หลายโปรเซสใช้ไฟล์เดียวกันได้: WAL + busy_timeout และทุกการเขียนที่อ่าน-แก้-เขียน
// วิ่งใน BEGIN IMMEDIATE (ล็อกเขียนตั้งแต่ต้น transaction) จึงไม่มี race แบบ
// อ่านยอดเดิมพร้อมกันแล้วเขียนทับกัน ยอดเหรียญติดลบไม่ได้ทั้งจากตรรกะและ CHECK ในตาราง
//
// ตาราง:
//   cat_players       ผู้เล่น: เหรียญ / pity / รายวัน / โควตาเทรด / จำนวนซอง
//   cat_collection    การ์ดครอบครอง (user_id, card_id, count)
//   cat_wishlist      wishlist เรียงตาม position
//   cat_claimed_sets  ชุดที่รับโบนัสแล้ว (กันจ่ายซ้ำ)
//   cat_trades        รายการเทรด + สถานะยืนยันสองฝ่าย
//   cat_pulls         ผลเปิดซองล่าสุด (ใช้แชร์ผล เหมือน pulls ใน JSON เดิม)
//   cat_season_stats  สถิติรายซีซันต่อผู้เล่น (ซอง/การ์ด/หายากขึ้นไป)
//   cat_coin_ledger   บัญชีเหรียญทุกการเคลื่อนไหว (เปิดซอง/โบนัส/รายวัน/โอน)
//   cat_meta          schema version + เครื่องหมาย migration จาก JSON
export const CAT_CARDS_DB_FILENAME = 'cat_cards.db';
export const CAT_CARDS_JSON_FILENAME = 'cat_cards.json';
const CAT_CARDS_SCHEMA_VERSION = 1;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS cat_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cat_players (
  user_id TEXT PRIMARY KEY,
  coins INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0),
  pity INTEGER NOT NULL DEFAULT 0 CHECK (pity >= 0 AND pity <= ${CAT_CARDS_CONFIG.pityLimit}),
  last_daily_key TEXT NOT NULL DEFAULT '',
  trade_day_key TEXT NOT NULL DEFAULT '',
  trades_today INTEGER NOT NULL DEFAULT 0 CHECK (trades_today >= 0),
  packs_opened INTEGER NOT NULL DEFAULT 0 CHECK (packs_opened >= 0),
  updated_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS cat_collection (
  user_id TEXT NOT NULL REFERENCES cat_players(user_id) ON DELETE CASCADE,
  card_id TEXT NOT NULL,
  count INTEGER NOT NULL CHECK (count > 0),
  PRIMARY KEY (user_id, card_id)
);
CREATE TABLE IF NOT EXISTS cat_wishlist (
  user_id TEXT NOT NULL REFERENCES cat_players(user_id) ON DELETE CASCADE,
  card_id TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, card_id)
);
CREATE TABLE IF NOT EXISTS cat_claimed_sets (
  user_id TEXT NOT NULL REFERENCES cat_players(user_id) ON DELETE CASCADE,
  set_id TEXT NOT NULL,
  PRIMARY KEY (user_id, set_id)
);
CREATE TABLE IF NOT EXISTS cat_trades (
  id TEXT PRIMARY KEY,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL CHECK (from_id <> to_id),
  give_card_id TEXT NOT NULL,
  want_card_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'executed', 'cancelled', 'expired')),
  confirm_from INTEGER NOT NULL DEFAULT 0,
  confirm_to INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  executed_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS cat_pulls (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  card_ids_json TEXT NOT NULL DEFAULT '[]',
  best_rarity TEXT NOT NULL DEFAULT '',
  season_id TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cat_season_stats (
  user_id TEXT NOT NULL REFERENCES cat_players(user_id) ON DELETE CASCADE,
  season_id TEXT NOT NULL,
  packs_opened INTEGER NOT NULL DEFAULT 0 CHECK (packs_opened >= 0),
  cards_drawn INTEGER NOT NULL DEFAULT 0 CHECK (cards_drawn >= 0),
  rare_plus_drawn INTEGER NOT NULL DEFAULT 0 CHECK (rare_plus_drawn >= 0),
  updated_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, season_id)
);
CREATE TABLE IF NOT EXISTS cat_coin_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  reason TEXT NOT NULL,
  ref TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
-- รางวัล กิจกรรมต่อเนื่อง (บัตรผ่านซีซัน / จบซีซัน / raid / UGC): มอบจริงใน store เดียวกับการ์ด
-- id เป็นคีย์ idempotency คงที่ต่อรางวัลหนึ่งชิ้น (เช่น pass:S1:free:10:<userId>)
-- insert สำเร็จ = มอบเหรียญ+การ์ด+ฉายา+ตราใน transaction เดียวกัน
-- id ซ้ำ = มอบไปแล้ว ไม่จ่ายซ้ำเด็ดขาด แม้ผู้เรียกตายกลางทางแล้วลองใหม่
CREATE TABLE IF NOT EXISTS cat_reward_grants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT '',
  coins INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0),
  card_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  badge TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cat_titles (
  user_id TEXT NOT NULL REFERENCES cat_players(user_id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  source_ref TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL,
  PRIMARY KEY (user_id, title)
);
CREATE TABLE IF NOT EXISTS cat_badges (
  user_id TEXT NOT NULL REFERENCES cat_players(user_id) ON DELETE CASCADE,
  badge TEXT NOT NULL,
  source_ref TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL,
  PRIMARY KEY (user_id, badge)
);
-- การ์ดรายใบ: เลขพิมพ์กับสภาพของใบที่ถือจริง จำนวนรวมยังนับจาก cat_collection
-- แถวที่นี่ต้องตรงกับจำนวนนั้นเสมอ (ensureCopies ปรับให้ตรง ใบเดิมไม่หาย)
CREATE TABLE IF NOT EXISTS cat_card_copies (
  copy_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES cat_players(user_id) ON DELETE CASCADE,
  card_id TEXT NOT NULL,
  print_no INTEGER NOT NULL CHECK (print_no > 0),
  condition TEXT NOT NULL DEFAULT 'standard',
  frame_id TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT '',
  UNIQUE (card_id, print_no)
);
CREATE TABLE IF NOT EXISTS cat_print_counters (
  card_id TEXT PRIMARY KEY,
  last_print_no INTEGER NOT NULL DEFAULT 0 CHECK (last_print_no >= 0)
);
CREATE TABLE IF NOT EXISTS cat_frames_owned (
  user_id TEXT NOT NULL REFERENCES cat_players(user_id) ON DELETE CASCADE,
  frame_id TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, frame_id)
);
CREATE TABLE IF NOT EXISTS cat_card_tags (
  user_id TEXT NOT NULL REFERENCES cat_players(user_id) ON DELETE CASCADE,
  card_id TEXT NOT NULL,
  tag TEXT NOT NULL,
  PRIMARY KEY (user_id, card_id, tag)
);
CREATE TABLE IF NOT EXISTS cat_drops (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  card_ids_json TEXT NOT NULL DEFAULT '[]',
  cost INTEGER NOT NULL DEFAULT 0 CHECK (cost >= 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'claimed', 'expired')),
  chosen_card_id TEXT NOT NULL DEFAULT '',
  pity_before INTEGER NOT NULL DEFAULT -1,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
`;

// ดัชนีสร้างหลังเติมช่องตารางเก่าเสมอ ตารางรุ่นก่อนอาจยังไม่มีช่อง
// ที่ดัชนีใช้ (status / at ฯลฯ) ถ้าสร้างดัชนีในชุดเดียวกับตาราง
// จะพังก่อนถึงขั้นเติมช่อง ระบบการ์ดเลยปิดค้างทุกปุ่ม
// ดัชนีแบบไม่ซ้ำท้ายชื่อ _uniq กันแถวซ้ำให้ ON CONFLICT ทำงานได้
// แม้ตารางเก่าไม่ได้ประกาศคีย์หลักไว้
const SCHEMA_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS idx_cat_trades_party
  ON cat_trades(status, from_id, to_id);
CREATE INDEX IF NOT EXISTS idx_cat_coin_ledger_user ON cat_coin_ledger(user_id, id);
CREATE INDEX IF NOT EXISTS idx_cat_reward_grants_user ON cat_reward_grants(user_id, at);
CREATE INDEX IF NOT EXISTS idx_cat_card_copies_user ON cat_card_copies(user_id, card_id);
CREATE INDEX IF NOT EXISTS idx_cat_drops_user ON cat_drops(user_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_meta_key_uniq ON cat_meta(key);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_players_user_uniq ON cat_players(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_collection_uniq ON cat_collection(user_id, card_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_wishlist_uniq ON cat_wishlist(user_id, card_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_claimed_sets_uniq ON cat_claimed_sets(user_id, set_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_trades_id_uniq ON cat_trades(id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_pulls_id_uniq ON cat_pulls(id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_season_stats_uniq ON cat_season_stats(user_id, season_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_reward_grants_id_uniq ON cat_reward_grants(id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_titles_uniq ON cat_titles(user_id, title);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_badges_uniq ON cat_badges(user_id, badge);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_print_counters_uniq ON cat_print_counters(card_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_frames_owned_uniq ON cat_frames_owned(user_id, frame_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_card_tags_uniq ON cat_card_tags(user_id, card_id, tag);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_drops_id_uniq ON cat_drops(id);
`;

// โฟลเดอร์ข้อมูลการ์ดต้องเป็นโฟลเดอร์เดียวกันทั้งเว็บและบอท
// บอทถูก fork ด้วย cwd = bot/ ส่วนเว็บ cwd เป็นรากโปรเจกต์
// ถ้า MEOVV_XM_DATA_DIR เป็นเส้นทางสัมพัทธ์แล้วปล่อยให้ตีความตาม cwd
// สองโปรเซสจะเปิด cat_cards.db คนละไฟล์กันเงียบ ๆ
// กติกากลาง: ค่าสัมพัทธ์ให้ยึด baseDir (รากโปรเจกต์) เสมอ ไม่ยึด cwd
// ไม่ได้ตั้งค่า = fallbackDir เดิม (bot/XM_DATA)
export function resolveCatCardDataDir({ configured, baseDir, fallbackDir } = {}) {
  // ค่าที่กรอกในช่องเก็บลับบางทีติดเครื่องหมายคำพูดมาด้วย ซ้อนกันสองชั้น
  // หรือปิดไม่ครบ ถ้าไม่ถอดออกจะกลายเป็นโฟลเดอร์ชื่อมีเครื่องหมายคำพูด
  // คนละไฟล์เงียบ ๆ ถอดเฉพาะเครื่องหมายที่ขอบนอกสุดเท่านั้น
  // ชื่อโฟลเดอร์จริงที่มีช่องว่างข้างในยังใช้ได้เหมือนเดิม
  let raw = String(configured ?? '').trim();
  for (let i = 0; i < 4; i += 1) {
    const unquoted = raw.replace(/^(['"`])(.*)\1$/, '$2').trim();
    if (unquoted === raw) break;
    raw = unquoted;
  }
  raw = raw.replace(/^['"`]+/, '').replace(/['"`]+$/, '').trim();
  if (!raw) return path.resolve(fallbackDir);
  if (path.isAbsolute(raw)) return path.resolve(raw);
  return path.resolve(baseDir || fallbackDir, raw);
}

// ตารางเดิมบนเครื่องเผยแพร่อาจสร้างจากรุ่นก่อนแล้วขาดช่องที่รุ่นนี้ใช้
// CREATE TABLE IF NOT EXISTS ไม่เติมช่องให้ ตารางเก่าเลยทำให้ prepare
// พังตอนเปิดทุกครั้ง เติมเฉพาะช่องที่ขาดให้ครบทุกตารางที่โค้ดแตะ
// ข้อมูลเดิมอยู่ครบ ไม่ลบอะไร ช่องที่เคยเป็น NULL ก็เติมค่าเริ่มต้นให้
// เพราะแถวเก่าที่เหรียญเป็น NULL จะทำให้กดรับเหรียญ/เปิดซองพังทั้งที่เปิดฐานได้
const CAT_CARD_COLUMN_BACKFILL = {
  cat_meta: {
    key: "TEXT NOT NULL DEFAULT ''",
    value: "TEXT NOT NULL DEFAULT ''"
  },
  cat_players: {
    user_id: "TEXT NOT NULL DEFAULT ''",
    coins: 'INTEGER NOT NULL DEFAULT 0',
    pity: 'INTEGER NOT NULL DEFAULT 0',
    last_daily_key: "TEXT NOT NULL DEFAULT ''",
    trade_day_key: "TEXT NOT NULL DEFAULT ''",
    trades_today: 'INTEGER NOT NULL DEFAULT 0',
    packs_opened: 'INTEGER NOT NULL DEFAULT 0',
    updated_at: "TEXT NOT NULL DEFAULT ''"
  },
  cat_collection: {
    user_id: "TEXT NOT NULL DEFAULT ''",
    card_id: "TEXT NOT NULL DEFAULT ''",
    count: 'INTEGER NOT NULL DEFAULT 0'
  },
  cat_wishlist: {
    user_id: "TEXT NOT NULL DEFAULT ''",
    card_id: "TEXT NOT NULL DEFAULT ''",
    position: 'INTEGER NOT NULL DEFAULT 0'
  },
  cat_claimed_sets: {
    user_id: "TEXT NOT NULL DEFAULT ''",
    set_id: "TEXT NOT NULL DEFAULT ''"
  },
  cat_trades: {
    id: "TEXT NOT NULL DEFAULT ''",
    from_id: "TEXT NOT NULL DEFAULT ''",
    to_id: "TEXT NOT NULL DEFAULT ''",
    give_card_id: "TEXT NOT NULL DEFAULT ''",
    want_card_id: "TEXT NOT NULL DEFAULT ''",
    status: "TEXT NOT NULL DEFAULT 'pending'",
    confirm_from: 'INTEGER NOT NULL DEFAULT 0',
    confirm_to: 'INTEGER NOT NULL DEFAULT 0',
    created_at: "TEXT NOT NULL DEFAULT ''",
    expires_at: "TEXT NOT NULL DEFAULT ''",
    executed_at: "TEXT NOT NULL DEFAULT ''"
  },
  cat_pulls: {
    id: "TEXT NOT NULL DEFAULT ''",
    user_id: "TEXT NOT NULL DEFAULT ''",
    card_ids_json: "TEXT NOT NULL DEFAULT '[]'",
    best_rarity: "TEXT NOT NULL DEFAULT ''",
    season_id: "TEXT NOT NULL DEFAULT ''",
    at: "TEXT NOT NULL DEFAULT ''"
  },
  cat_season_stats: {
    user_id: "TEXT NOT NULL DEFAULT ''",
    season_id: "TEXT NOT NULL DEFAULT ''",
    packs_opened: 'INTEGER NOT NULL DEFAULT 0',
    cards_drawn: 'INTEGER NOT NULL DEFAULT 0',
    rare_plus_drawn: 'INTEGER NOT NULL DEFAULT 0',
    updated_at: "TEXT NOT NULL DEFAULT ''"
  },
  cat_coin_ledger: {
    id: 'INTEGER NOT NULL DEFAULT 0',
    user_id: "TEXT NOT NULL DEFAULT ''",
    delta: 'INTEGER NOT NULL DEFAULT 0',
    balance_after: 'INTEGER NOT NULL DEFAULT 0',
    reason: "TEXT NOT NULL DEFAULT ''",
    ref: "TEXT NOT NULL DEFAULT ''",
    at: "TEXT NOT NULL DEFAULT ''"
  },
  cat_reward_grants: {
    id: "TEXT NOT NULL DEFAULT ''",
    user_id: "TEXT NOT NULL DEFAULT ''",
    kind: "TEXT NOT NULL DEFAULT ''",
    coins: 'INTEGER NOT NULL DEFAULT 0',
    card_id: "TEXT NOT NULL DEFAULT ''",
    title: "TEXT NOT NULL DEFAULT ''",
    badge: "TEXT NOT NULL DEFAULT ''",
    at: "TEXT NOT NULL DEFAULT ''"
  },
  cat_titles: {
    user_id: "TEXT NOT NULL DEFAULT ''",
    title: "TEXT NOT NULL DEFAULT ''",
    source_ref: "TEXT NOT NULL DEFAULT ''",
    at: "TEXT NOT NULL DEFAULT ''"
  },
  cat_badges: {
    user_id: "TEXT NOT NULL DEFAULT ''",
    badge: "TEXT NOT NULL DEFAULT ''",
    source_ref: "TEXT NOT NULL DEFAULT ''",
    at: "TEXT NOT NULL DEFAULT ''"
  },
  cat_card_copies: {
    copy_id: 'INTEGER NOT NULL DEFAULT 0',
    user_id: "TEXT NOT NULL DEFAULT ''",
    card_id: "TEXT NOT NULL DEFAULT ''",
    print_no: 'INTEGER NOT NULL DEFAULT 0',
    condition: "TEXT NOT NULL DEFAULT 'standard'",
    frame_id: "TEXT NOT NULL DEFAULT ''",
    source: "TEXT NOT NULL DEFAULT ''",
    at: "TEXT NOT NULL DEFAULT ''"
  },
  cat_print_counters: {
    card_id: "TEXT NOT NULL DEFAULT ''",
    last_print_no: 'INTEGER NOT NULL DEFAULT 0'
  },
  cat_frames_owned: {
    user_id: "TEXT NOT NULL DEFAULT ''",
    frame_id: "TEXT NOT NULL DEFAULT ''",
    at: "TEXT NOT NULL DEFAULT ''"
  },
  cat_card_tags: {
    user_id: "TEXT NOT NULL DEFAULT ''",
    card_id: "TEXT NOT NULL DEFAULT ''",
    tag: "TEXT NOT NULL DEFAULT ''"
  },
  cat_drops: {
    id: "TEXT NOT NULL DEFAULT ''",
    user_id: "TEXT NOT NULL DEFAULT ''",
    card_ids_json: "TEXT NOT NULL DEFAULT '[]'",
    cost: 'INTEGER NOT NULL DEFAULT 0',
    status: "TEXT NOT NULL DEFAULT 'pending'",
    chosen_card_id: "TEXT NOT NULL DEFAULT ''",
    pity_before: 'INTEGER NOT NULL DEFAULT -1',
    created_at: "TEXT NOT NULL DEFAULT ''",
    expires_at: "TEXT NOT NULL DEFAULT ''"
  }
};

function ensureCatCardColumns(db) {
  for (const [table, columns] of Object.entries(CAT_CARD_COLUMN_BACKFILL)) {
    const existing = new Set(
      db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name)
    );
    if (!existing.size) continue; // ตารางยังไม่มี SCHEMA_SQL สร้างให้ครบแล้ว
    for (const [column, definition] of Object.entries(columns)) {
      if (!existing.has(column)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
      }
      // แถวเก่าที่ช่องนี้เป็น NULL เติมค่าเริ่มต้นของช่องนั้นให้
      // ค่าที่มีอยู่แล้วไม่แตะเลย
      const fallback = definition.match(/DEFAULT (.+)$/)?.[1];
      if (fallback) {
        db.exec(`UPDATE ${table} SET ${column} = ${fallback} WHERE ${column} IS NULL`);
      }
    }
  }
}

// ตารางเก่าที่ไม่ได้ประกาศคีย์หลักอาจมีแถวซ้ำคีย์เดียวกัน
// ดัชนีแบบไม่ซ้ำจะสร้างไม่ผ่านและเปิดฐานไม่ได้อีก
// รวมแถวซ้ำก่อนสร้างดัชนีแบบไม่ทำข้อมูลหาย:
// จำนวนการ์ด/สถิติซีซันบวกกัน ตัวนับเลขพิมพ์เอาค่าสูงสุด
// ผู้เล่นซ้ำเอายอดสูงสุดของแต่ละช่อง ไม่ปั้นเหรียญเพิ่มจากการบวก
// แถวซ้ำชนิดอื่นเก็บแถวแรกไว้ แถวที่เหลือเป็นสำเนาคีย์เดียวกันเป๊ะ
function mergeDuplicateCatCardRows(db) {
  const merges = [
    `UPDATE cat_collection SET count = (
       SELECT SUM(c2.count) FROM cat_collection c2
       WHERE c2.user_id = cat_collection.user_id AND c2.card_id = cat_collection.card_id)
     WHERE rowid IN (SELECT MIN(rowid) FROM cat_collection GROUP BY user_id, card_id)`,
    `DELETE FROM cat_collection
     WHERE rowid NOT IN (SELECT MIN(rowid) FROM cat_collection GROUP BY user_id, card_id)`,
    `UPDATE cat_season_stats SET
       packs_opened = (SELECT SUM(s2.packs_opened) FROM cat_season_stats s2
         WHERE s2.user_id = cat_season_stats.user_id AND s2.season_id = cat_season_stats.season_id),
       cards_drawn = (SELECT SUM(s2.cards_drawn) FROM cat_season_stats s2
         WHERE s2.user_id = cat_season_stats.user_id AND s2.season_id = cat_season_stats.season_id),
       rare_plus_drawn = (SELECT SUM(s2.rare_plus_drawn) FROM cat_season_stats s2
         WHERE s2.user_id = cat_season_stats.user_id AND s2.season_id = cat_season_stats.season_id)
     WHERE rowid IN (SELECT MIN(rowid) FROM cat_season_stats GROUP BY user_id, season_id)`,
    `DELETE FROM cat_season_stats
     WHERE rowid NOT IN (SELECT MIN(rowid) FROM cat_season_stats GROUP BY user_id, season_id)`,
    `UPDATE cat_print_counters SET last_print_no = (
       SELECT MAX(p2.last_print_no) FROM cat_print_counters p2
       WHERE p2.card_id = cat_print_counters.card_id)
     WHERE rowid IN (SELECT MIN(rowid) FROM cat_print_counters GROUP BY card_id)`,
    `DELETE FROM cat_print_counters
     WHERE rowid NOT IN (SELECT MIN(rowid) FROM cat_print_counters GROUP BY card_id)`,
    `UPDATE cat_players SET
       coins = (SELECT MAX(p2.coins) FROM cat_players p2 WHERE p2.user_id = cat_players.user_id),
       pity = (SELECT MAX(p2.pity) FROM cat_players p2 WHERE p2.user_id = cat_players.user_id),
       packs_opened = (SELECT MAX(p2.packs_opened) FROM cat_players p2 WHERE p2.user_id = cat_players.user_id),
       trades_today = (SELECT MAX(p2.trades_today) FROM cat_players p2 WHERE p2.user_id = cat_players.user_id)
     WHERE rowid IN (SELECT MIN(rowid) FROM cat_players GROUP BY user_id)`,
    `DELETE FROM cat_players
     WHERE rowid NOT IN (SELECT MIN(rowid) FROM cat_players GROUP BY user_id)`,
    // ค่า meta ซ้ำคีย์เดียวกัน แถวล่าสุดคือค่าที่เขียนทับล่าสุด เก็บแถวนั้น
    `DELETE FROM cat_meta
     WHERE rowid NOT IN (SELECT MAX(rowid) FROM cat_meta GROUP BY key)`
  ];
  const keepFirst = [
    ['cat_wishlist', 'user_id, card_id'],
    ['cat_claimed_sets', 'user_id, set_id'],
    ['cat_trades', 'id'],
    ['cat_pulls', 'id'],
    ['cat_reward_grants', 'id'],
    ['cat_titles', 'user_id, title'],
    ['cat_badges', 'user_id, badge'],
    ['cat_frames_owned', 'user_id, frame_id'],
    ['cat_card_tags', 'user_id, card_id, tag'],
    ['cat_drops', 'id']
  ];
  // ตารางที่ยังไม่มีข้ามไปก่อน SCHEMA_SQL จะสร้างให้ครบแล้วค่อยรวมอีกรอบ
  const existing = new Set(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'cat\\_%' ESCAPE '\\'"
  ).all().map(r => r.name));
  for (const sql of merges) {
    const table = sql.match(/^(?:UPDATE|DELETE FROM) (\w+)/)?.[1];
    if (table && existing.has(table)) db.exec(sql);
  }
  for (const [table, keys] of keepFirst) {
    if (!existing.has(table)) continue;
    db.exec(`DELETE FROM ${table}
      WHERE rowid NOT IN (SELECT MIN(rowid) FROM ${table} GROUP BY ${keys})`);
  }
}


// ตารางที่เลขประจำแถวต้องวิ่งเอง (การ์ดรายใบ / สมุดบัญชีเหรียญ)
// ถ้าตารางเก่าประกาศช่องเลขไว้ธรรมดา ไม่ใช่คีย์หลักแบบเลขวิ่งเอง
// แถวใหม่จะได้เลขซ้ำค่าเริ่มต้นแล้วเปิดซองพังกลางทาง
// สร้างตารางใหม่รูปถูกต้อง ย้ายแถวเดิมครบทุกแถวเรียงตามเดิม
// แล้วสลับชื่อแทน ข้อมูลเดิมไม่หาย เลขแถวใหม่วิ่งต่อจากแถวที่ย้ายมา
function rebuildAutoIdCatCardTables(db) {
  const targets = [
    {
      table: 'cat_card_copies', idColumn: 'copy_id',
      create: `CREATE TABLE cat_card_copies_rebuild (
        copy_id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        card_id TEXT NOT NULL,
        print_no INTEGER NOT NULL DEFAULT 0,
        condition TEXT NOT NULL DEFAULT 'standard',
        frame_id TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT '',
        at TEXT NOT NULL DEFAULT ''
      )`,
      columns: ['user_id', 'card_id', 'print_no', 'condition', 'frame_id', 'source', 'at']
    },
    {
      table: 'cat_coin_ledger', idColumn: 'id',
      create: `CREATE TABLE cat_coin_ledger_rebuild (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        delta INTEGER NOT NULL DEFAULT 0,
        balance_after INTEGER NOT NULL DEFAULT 0,
        reason TEXT NOT NULL DEFAULT '',
        ref TEXT NOT NULL DEFAULT '',
        at TEXT NOT NULL DEFAULT ''
      )`,
      columns: ['user_id', 'delta', 'balance_after', 'reason', 'ref', 'at']
    }
  ];
  for (const { table, idColumn, create, columns } of targets) {
    const info = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!info.length) continue; // ยังไม่มีตาราง SCHEMA_SQL สร้างรูปถูกให้
    const idInfo = info.find(c => c.name === idColumn);
    if (idInfo && idInfo.pk > 0 && /INT/i.test(idInfo.type || '')) continue;
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.exec(`DROP TABLE IF EXISTS ${table}_rebuild`);
        db.exec(create);
        db.exec(`INSERT INTO ${table}_rebuild (${columns.join(', ')})
          SELECT ${columns.join(', ')} FROM ${table} ORDER BY rowid`);
        db.exec(`DROP TABLE ${table}`);
        db.exec(`ALTER TABLE ${table}_rebuild RENAME TO ${table}`);
        db.exec('COMMIT');
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { /* ปิดไปแล้ว */ }
        throw err;
      }
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }
}

// ไฟล์ที่ชื่อ cat_cards.db แต่เนื้อในไม่ใช่ SQLite เลย (เช่นไฟล์ JSON เดิม
// ถูกวางชื่อผิด หรือหน้า error ของโฮสต์ถูกบันทึกทับ) เปิดยังไงก็ไม่ผ่าน
// และจะปิดระบบการ์ดค้างทุกปุ่ม ย้ายไฟล์นั้นเก็บเป็นสำรองชื่อใหม่ก่อน
// ไม่ลบ ไม่เขียนทับ แล้วเปิดฐานใหม่ ถ้าเนื้อในเป็น JSON ข้อมูลผู้เล่นเดิม
// จะย้ายข้อมูลจากไฟล์สำรองนั้นเข้าให้ด้วย ข้อมูลเดิมจึงไม่หาย
// ไฟล์ที่เป็น SQLite จริงแต่เสียข้างในหัวไฟล์ยังตรง จะไม่แตะต้องเลย
// ให้เจ้าของกู้จากไฟล์เดิมเอง ไม่เริ่มจากศูนย์ทับเงียบ ๆ
const SQLITE_HEADER = 'SQLite format 3\0';
function quarantineNonSqliteFile(dbPath) {
  let stat;
  try {
    stat = fs.statSync(dbPath);
  } catch {
    return null; // ยังไม่มีไฟล์ เปิดใหม่ได้เลย
  }
  if (stat.isDirectory()) {
    // โฟลเดอร์เปล่าชื่อเดียวกับไฟล์ฐานข้อมูล (เช่นตัวติดตั้งสร้างเผื่อไว้)
    // เอาออกแล้วเปิดไฟล์ได้ โฟลเดอร์ที่มีของข้างในไม่แตะ บอกสาเหตุให้ชัด
    const entries = fs.readdirSync(dbPath);
    if (!entries.length) {
      fs.rmdirSync(dbPath);
      return { removedEmptyDir: true };
    }
    throw new Error(
      `เปิดฐานข้อมูลการ์ดไม่ได้ (${dbPath}): เส้นทางนี้เป็นโฟลเดอร์และมีไฟล์ข้างใน ${entries.length} รายการ ย้ายโฟลเดอร์นั้นออกก่อนแล้วลองใหม่`
    );
  }
  if (!stat.isFile() || stat.size === 0) return null; // ไฟล์ว่าง SQLite เปิดเป็นฐานใหม่ได้
  const head = Buffer.alloc(16);
  const fd = fs.openSync(dbPath, 'r');
  try {
    fs.readSync(fd, head, 0, 16, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (head.toString('latin1') === SQLITE_HEADER) return null;
  // เว็บกับบอทเปิดพร้อมกันตอนไฟล์ยังไม่ใช่ SQLite อีกโปรเซสอาจย้ายไฟล์เดิม
  // เก็บแล้วสร้างฐานใหม่แทนไปก่อน ถ้าเราย้ายต่อจะย้ายฐานใหม่ของเขาหนี
  // แล้วสองโปรเซสจะเขียนคนละไฟล์กันเงียบ ๆ เช็กว่าเป็นไฟล์เดิมตัวเดิมก่อนย้าย
  try {
    const now = fs.statSync(dbPath);
    if (now.ino !== stat.ino || now.size !== stat.size) return null;
    const headAgain = Buffer.alloc(16);
    const fdAgain = fs.openSync(dbPath, 'r');
    try { fs.readSync(fdAgain, headAgain, 0, 16, 0); } finally { fs.closeSync(fdAgain); }
    if (headAgain.toString('latin1') === SQLITE_HEADER) return null;
  } catch {
    return null; // ไฟล์หายไปแล้ว อีกโปรเซสจัดการให้ เปิดใหม่ได้เลย
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let backupPath = `${dbPath}.not-sqlite-${stamp}.bak`;
  for (let i = 1; fs.existsSync(backupPath); i += 1) {
    backupPath = `${dbPath}.not-sqlite-${stamp}-${i}.bak`;
  }
  try {
    fs.renameSync(dbPath, backupPath);
  } catch (err) {
    // อีกโปรเซสอาจเพิ่งย้ายไฟล์เดียวกันไปก่อน ไฟล์ใหม่ที่มาแทน
    // ถ้าเป็น SQLite จริงก็เปิดต่อได้เลย ไม่ต้องพังตาม
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  // ไฟล์ข้างเคียงของ journal เดิมต้องย้ายตาม ไม่งั้นฐานใหม่จะเจอ
  // wal/shm ของไฟล์เก่าที่ไม่เข้ากันแล้วเปิดไม่ผ่านอีก
  for (const suffix of ['-wal', '-shm', '-journal']) {
    try {
      fs.renameSync(`${dbPath}${suffix}`, `${backupPath}${suffix}`);
    } catch { /* ไม่มีไฟล์ข้างเคียงก็ข้าม */ }
  }
  return { backupPath };
}

// ฐานที่ตาราง ช่อง และดัชนีกันซ้ำครบอยู่แล้วไม่ต้องวิ่งงานซ่อมทุกครั้งที่เปิด
// งานซ่อมมีคำสั่งแตะทุกตารางหลายสิบคำสั่ง บนเครื่องเผยแพร่ที่ดิสก์ช้า
// การกดปุ่มแรกหลังบอทเริ่มอาจเกินเวลาตอบของ Discord จนเห็นว่าปุ่มพัง
// ทั้งที่ฐานดีอยู่ ขาดอะไรแม้แต่ชิ้นเดียวให้ตกไปทางซ่อมเต็มเหมือนเดิม
const CAT_CARD_UNIQUE_INDEXES = [
  'idx_cat_meta_key_uniq', 'idx_cat_players_user_uniq', 'idx_cat_collection_uniq',
  'idx_cat_wishlist_uniq', 'idx_cat_claimed_sets_uniq', 'idx_cat_trades_id_uniq',
  'idx_cat_pulls_id_uniq', 'idx_cat_season_stats_uniq', 'idx_cat_reward_grants_id_uniq',
  'idx_cat_titles_uniq', 'idx_cat_badges_uniq', 'idx_cat_print_counters_uniq',
  'idx_cat_frames_owned_uniq', 'idx_cat_card_tags_uniq', 'idx_cat_drops_id_uniq'
];
function catCardSchemaComplete(db) {
  const tables = new Set(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'cat\\_%' ESCAPE '\\'"
  ).all().map(r => r.name));
  for (const table of Object.keys(CAT_CARD_COLUMN_BACKFILL)) {
    if (!tables.has(table)) return false;
    const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
    for (const column of Object.keys(CAT_CARD_COLUMN_BACKFILL[table])) {
      if (!columns.has(column)) return false;
    }
  }
  const indexes = new Set(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx\\_cat\\_%' ESCAPE '\\'"
  ).all().map(r => r.name));
  if (!CAT_CARD_UNIQUE_INDEXES.every(name => indexes.has(name))) return false;
  // ตารางเลขวิ่งเองต้องเป็นคีย์หลักจริง ไม่งั้นแถวใหม่ชนเลขเดิมตอนเปิดซอง
  for (const [table, idColumn] of [['cat_card_copies', 'copy_id'], ['cat_coin_ledger', 'id']]) {
    const idInfo = db.prepare(`PRAGMA table_info(${table})`).all().find(c => c.name === idColumn);
    if (!idInfo || idInfo.pk <= 0 || !/INT/i.test(idInfo.type || '')) return false;
  }
  return true;
}

// เปิดไฟล์ฐานข้อมูลการ์ด โฟลเดอร์ข้อมูลไม่ได้อยู่ในชุดเผยแพร่
// (bot/XM_DATA/* ถูกกันไว้ใน .gitignore) เครื่องใหม่จึงอาจไม่มีโฟลเดอร์เลย
// สร้างให้เองตรงนี้ เปิดพลาดต้องบอกเส้นทางกับสาเหตุให้ชัดใน log
// และปิด handle ทิ้งก่อน throw ไม่งั้นรอบลองใหม่จะชนล็อกของตัวเอง
function openCatCardDatabase(dbPath, busyTimeoutMs) {
  let openReport = null;
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (err) {
      throw new Error(
        `สร้างโฟลเดอร์ข้อมูลการ์ดไม่ได้ (${dir}): ${err.code || ''} ${err.message}`.trim()
      );
    }
    if (!fs.statSync(dir).isDirectory()) {
      throw new Error(`เส้นทางโฟลเดอร์ข้อมูลการ์ดไม่ใช่โฟลเดอร์ (${dir})`);
    }
    openReport = quarantineNonSqliteFile(dbPath);
  }
  let db = null;
  try {
    db = new DatabaseSync(dbPath);
    const busy = Math.max(0, Math.floor(Number(busyTimeoutMs) || 0));
    db.exec(`PRAGMA busy_timeout = ${busy};`);
    // ดิสก์บางแบบไม่รองรับ WAL เปิดไม่ได้ก็ถอยไปใช้ journal ปกติ
    // เกมยังเล่นได้ ดีกว่าปิดระบบการ์ดทั้งระบบเพราะโหมด journal
    try {
      const journal = db.prepare('PRAGMA journal_mode = WAL').get()?.journal_mode;
      if (String(journal).toLowerCase() !== 'wal') {
        try { db.exec('PRAGMA journal_mode = DELETE;'); } catch { /* ใช้โหมดที่ได้ */ }
      }
    } catch {
      try { db.exec('PRAGMA journal_mode = DELETE;'); } catch { /* ใช้โหมดเดิมของไฟล์ */ }
    }
    db.exec('PRAGMA foreign_keys = ON;');
    try { db.exec('PRAGMA synchronous = NORMAL;'); } catch { /* ค่าเดิมของไฟล์ใช้ได้ */ }
    // ชื่อตารางการ์ดถูก view ใช้อยู่ เขียนลงไปไม่ได้และไม่ควรลบ view ทิ้งเอง
    // บอกชื่อให้ชัด เจ้าของย้าย view ออกแล้วข้อมูลเดิมยังอยู่ครบ
    const views = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'view' AND name LIKE 'cat\\_%' ESCAPE '\\'"
    ).all().map(r => r.name);
    if (views.length) {
      throw new Error(`ชื่อตารางการ์ดถูก view ใช้อยู่ (${views.join(', ')}) ย้าย view เหล่านั้นออกก่อนแล้วลองใหม่ ข้อมูลเดิมยังไม่ถูกแตะ`);
    }
    // ลำดับสำคัญ: ซ่อมตารางเก่าที่มีอยู่ก่อน (เติมช่อง รวมแถวซ้ำ
    // และทำ user_id ให้ไม่ซ้ำ ไม่งั้นตารางลูกที่อ้างอิงผู้เล่นจะชนกัน)
    // แล้วสร้างตารางที่ยังไม่มี ซ่อมซ้ำอีกรอบ สุดท้ายค่อยสร้างดัชนี
    // สลับลำดับเมื่อไรตารางเก่าจะพังก่อนซ่อมตัวเอง
    if (!catCardSchemaComplete(db)) {
      ensureCatCardColumns(db);
      mergeDuplicateCatCardRows(db);
      rebuildAutoIdCatCardTables(db);
      const hasPlayers = db.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'cat_players'"
      ).get();
      if (hasPlayers) {
        db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_players_user_uniq ON cat_players(user_id)');
      }
      db.exec(SCHEMA_SQL);
      ensureCatCardColumns(db);
      mergeDuplicateCatCardRows(db);
      db.exec(SCHEMA_INDEX_SQL);
    }
    const metaRow = db.prepare('SELECT value FROM cat_meta WHERE key = ?').get('schema_version');
    if (!metaRow) {
      db.prepare('INSERT OR IGNORE INTO cat_meta (key, value) VALUES (?, ?)')
        .run('schema_version', String(CAT_CARDS_SCHEMA_VERSION));
    }
    return { db, openReport };
  } catch (err) {
    try { db?.close(); } catch { /* ปิดไปแล้ว */ }
    throw new Error(`เปิดฐานข้อมูลการ์ดไม่ได้ (${dbPath}): ${err.message}`);
  }
}

// createCatCardStore({ dbPath, jsonPath?, busyTimeoutMs? })
// - dbPath: ไฟล์ SQLite (หรือ ':memory:' สำหรับเทสต์) โฟลเดอร์จะถูกสร้างให้
// - jsonPath: ถ้าระบุและไฟล์ JSON เดิมมีอยู่ จะ migrate ให้อัตโนมัติครั้งเดียวตอนเปิด
//   (ไฟล์ JSON เดิมไม่ถูกแก้/ไม่ถูกลบ และสำรองเป็น <jsonPath>.pre-sqlite.bak ให้)
//   ถ้า JSON เสีย (parse ไม่ได้) จะ throw ทันที ไม่เริ่มจากศูนย์เงียบ ๆ ให้ข้อมูลหาย
//   ไฟล์ว่างเปล่าไม่มีข้อมูลเดิมให้ย้าย เปิดฐานใหม่ได้เลย ไม่ต้องค้างปิดระบบ
// คืน store ที่มีเมธอดชื่อ/รูปผลลัพธ์ตรงกับ pure function เดิมให้มากที่สุด
// ทุกเมธอดเป็น synchronous (node:sqlite) ชั้นบอทเรียกใน async handler ได้เลย
export function createCatCardStore({ dbPath: rawDbPath, jsonPath = null, busyTimeoutMs = 5000 } = {}) {
  if (!rawDbPath) throw new Error('createCatCardStore ต้องระบุ dbPath');
  const dbPath = rawDbPath === ':memory:' ? rawDbPath : path.resolve(String(rawDbPath));
  const { db, openReport } = openCatCardDatabase(dbPath, busyTimeoutMs);
  try {
    return buildCatCardStore(db, dbPath, jsonPath, openReport);
  } catch (err) {
    // ปิด handle ก่อน throw ทุกทาง รอบลองเปิดใหม่จะได้ไม่ชนล็อกของตัวเอง
    // และข้อความต้องบอกเส้นทางไฟล์เสมอ คนดูแลจะได้รู้ว่าไฟล์ไหนพัง
    try { db.close(); } catch { /* ปิดไปแล้ว */ }
    if (/ฐานข้อมูลการ์ด|JSON เกมการ์ดเดิม/.test(err.message)) throw err;
    throw new Error(`เปิดฐานข้อมูลการ์ดไม่ได้ (${dbPath}): ${err.message}`);
  }
}

function buildCatCardStore(db, dbPath, jsonPath, openReport) {

  const stmt = {
    ensurePlayer: db.prepare('INSERT OR IGNORE INTO cat_players (user_id) VALUES (?)'),
    playerRow: db.prepare('SELECT * FROM cat_players WHERE user_id = ?'),
    allPlayerIds: db.prepare('SELECT user_id FROM cat_players ORDER BY user_id'),
    writePlayer: db.prepare(`UPDATE cat_players SET coins = ?, pity = ?, last_daily_key = ?,
      trade_day_key = ?, trades_today = ?, packs_opened = ?, updated_at = ? WHERE user_id = ?`),
    collectionRows: db.prepare('SELECT card_id, count FROM cat_collection WHERE user_id = ?'),
    collectionCount: db.prepare('SELECT count FROM cat_collection WHERE user_id = ? AND card_id = ?'),
    upsertCard: db.prepare(`INSERT INTO cat_collection (user_id, card_id, count) VALUES (?, ?, ?)
      ON CONFLICT(user_id, card_id) DO UPDATE SET count = excluded.count`),
    deleteCard: db.prepare('DELETE FROM cat_collection WHERE user_id = ? AND card_id = ?'),
    wishlistRows: db.prepare('SELECT card_id FROM cat_wishlist WHERE user_id = ? ORDER BY position, card_id'),
    wishlistMaxPos: db.prepare('SELECT COALESCE(MAX(position), -1) AS p FROM cat_wishlist WHERE user_id = ?'),
    insertWishlist: db.prepare('INSERT OR IGNORE INTO cat_wishlist (user_id, card_id, position) VALUES (?, ?, ?)'),
    deleteWishlist: db.prepare('DELETE FROM cat_wishlist WHERE user_id = ? AND card_id = ?'),
    claimedRows: db.prepare('SELECT set_id FROM cat_claimed_sets WHERE user_id = ?'),
    insertClaimed: db.prepare('INSERT OR IGNORE INTO cat_claimed_sets (user_id, set_id) VALUES (?, ?)'),
    tradeRow: db.prepare('SELECT * FROM cat_trades WHERE id = ?'),
    insertTrade: db.prepare(`INSERT INTO cat_trades
      (id, from_id, to_id, give_card_id, want_card_id, status, confirm_from, confirm_to, created_at, expires_at, executed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    writeTrade: db.prepare(`UPDATE cat_trades SET status = ?, confirm_from = ?, confirm_to = ?,
      executed_at = ? WHERE id = ?`),
    pendingTradesFor: db.prepare(`SELECT * FROM cat_trades WHERE status = 'pending'
      AND (from_id = ? OR to_id = ?) ORDER BY created_at, id`),
    insertPull: db.prepare(`INSERT INTO cat_pulls (id, user_id, card_ids_json, best_rarity, season_id, at)
      VALUES (?, ?, ?, ?, ?, ?)`),
    pullRow: db.prepare('SELECT * FROM cat_pulls WHERE id = ?'),
    upsertSeasonStats: db.prepare(`INSERT INTO cat_season_stats
        (user_id, season_id, packs_opened, cards_drawn, rare_plus_drawn, updated_at)
        VALUES (?, ?, 1, ?, ?, ?)
      ON CONFLICT(user_id, season_id) DO UPDATE SET
        packs_opened = packs_opened + 1,
        cards_drawn = cards_drawn + excluded.cards_drawn,
        rare_plus_drawn = rare_plus_drawn + excluded.rare_plus_drawn,
        updated_at = excluded.updated_at`),
    insertLedger: db.prepare(`INSERT INTO cat_coin_ledger (user_id, delta, balance_after, reason, ref, at)
      VALUES (?, ?, ?, ?, ?, ?)`),
    rewardGrantRow: db.prepare('SELECT * FROM cat_reward_grants WHERE id = ?'),
    insertRewardGrant: db.prepare(`INSERT INTO cat_reward_grants
      (id, user_id, kind, coins, card_id, title, badge, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
    insertTitle: db.prepare('INSERT OR IGNORE INTO cat_titles (user_id, title, source_ref, at) VALUES (?, ?, ?, ?)'),
    insertBadge: db.prepare('INSERT OR IGNORE INTO cat_badges (user_id, badge, source_ref, at) VALUES (?, ?, ?, ?)'),
    titleRows: db.prepare('SELECT title, source_ref, at FROM cat_titles WHERE user_id = ? ORDER BY at, title'),
    badgeRows: db.prepare('SELECT badge, source_ref, at FROM cat_badges WHERE user_id = ? ORDER BY at, badge'),
    rewardGrantRows: db.prepare('SELECT * FROM cat_reward_grants WHERE user_id = ? ORDER BY at, id'),
    metaGet: db.prepare('SELECT value FROM cat_meta WHERE key = ?'),
    metaSet: db.prepare(`INSERT INTO cat_meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
  };

  let inTransaction = false;
  // เลขประจำไฟล์ตอนเปิด ใช้จับกรณีไฟล์ถูกแทนที่ใต้ handle ที่เปิดค้าง
  let openedFileIno = 0;
  if (dbPath !== ':memory:') {
    try { openedFileIno = fs.statSync(dbPath).ino || 0; } catch { openedFileIno = 0; }
  }
  // BEGIN IMMEDIATE: ขอล็อกเขียนตั้งแต่ก่อนอ่าน โปรเซสอื่นที่เขียนพร้อมกันต้องรอ
  // (busy_timeout) แทนที่จะอ่านยอดเก่าไปพร้อมกันแล้วเขียนทับกัน
  function tx(fn) {
    if (inTransaction) return fn();
    db.exec('BEGIN IMMEDIATE');
    inTransaction = true;
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* transaction ปิดไปแล้ว */ }
      throw err;
    } finally {
      inTransaction = false;
    }
  }

  const uid = userId => String(userId ?? '');
  const iso = nowMs => new Date(nowMs).toISOString();

  function loadState(userId) {
    const row = stmt.playerRow.get(userId);
    if (!row) return createPlayerState();
    const collection = {};
    for (const r of stmt.collectionRows.all(userId)) collection[r.card_id] = r.count;
    // normalize กรองการ์ด/ชุดที่ไม่มีในแคตตาล็อกปัจจุบันออกจากมุมมองตรรกะ
    // แต่แถวใน DB ยังอยู่ครบ (migration ไม่สูญข้อมูล การ์ดกลับเข้าแคตตาล็อกเมื่อไรเห็นทันที)
    return normalizePlayerState({
      coins: row.coins,
      pity: row.pity,
      collection,
      wishlist: stmt.wishlistRows.all(userId).map(r => r.card_id),
      claimedSets: stmt.claimedRows.all(userId).map(r => r.set_id),
      lastDailyKey: row.last_daily_key,
      tradeDayKey: row.trade_day_key,
      tradesToday: row.trades_today,
      packsOpened: row.packs_opened,
      updatedAt: row.updated_at
    });
  }

  function writePlayerRow(userId, state, nowMs) {
    stmt.ensurePlayer.run(userId);
    stmt.writePlayer.run(
      cleanCount(state.coins),
      Math.min(CAT_CARDS_CONFIG.pityLimit - 1, cleanCount(state.pity)),
      String(state.lastDailyKey || ''),
      String(state.tradeDayKey || ''),
      cleanCount(state.tradesToday),
      cleanCount(state.packsOpened),
      state.updatedAt || iso(nowMs),
      userId
    );
  }

  // ปรับจำนวนการ์ดทีละใบแบบ delta เท่านั้น ไม่เขียนทับคอลเลกชันทั้งก้อน
  // (แถวการ์ดนอกแคตตาล็อกที่ migrate มาเก็บไว้จึงไม่ถูกแตะ)
  // ---- การ์ดรายใบ: เลขพิมพ์ + สภาพ + กรอบที่ใส่ ----
  const CONDITION_RANK = { worn: 0, standard: 1, near_mint: 2, mint: 3 };
  const copyRow = r => ({
    copyId: r.copy_id, userId: r.user_id, cardId: r.card_id,
    printNo: r.print_no, condition: r.condition,
    conditionLabel: CONDITION_BY_ID[r.condition]?.label || r.condition,
    frameId: r.frame_id || null,
    frame: frameForCopy({ cardId: r.card_id, frameId: r.frame_id || null }),
    source: r.source, at: r.at
  });
  const copiesOf = (userId, cardId) => db.prepare(
    'SELECT * FROM cat_card_copies WHERE user_id = ? AND card_id = ? ORDER BY print_no'
  ).all(userId, cardId);
  // ใบที่จะออกจากคลังก่อน: สภาพแย่สุดก่อน เสมอเอาเลขพิมพ์สูงกว่า
  // ใบสภาพกริบกับเลขพิมพ์ต้น ๆ จึงอยู่กับเจ้าของเดิม
  const worstCopy = rows => [...rows].sort((a, b) =>
    (CONDITION_RANK[a.condition] ?? 1) - (CONDITION_RANK[b.condition] ?? 1)
    || b.print_no - a.print_no)[0] || null;

  function mintCopy(userId, cardId, { condition = 'standard', source = '', nowMs = Date.now() } = {}) {
    db.prepare(`INSERT INTO cat_print_counters (card_id, last_print_no) VALUES (?, 1)
      ON CONFLICT(card_id) DO UPDATE SET last_print_no = last_print_no + 1`).run(cardId);
    const printNo = db.prepare('SELECT last_print_no AS n FROM cat_print_counters WHERE card_id = ?')
      .get(cardId).n;
    const info = db.prepare(`INSERT INTO cat_card_copies
      (user_id, card_id, print_no, condition, frame_id, source, at) VALUES (?, ?, ?, ?, '', ?, ?)`)
      .run(userId, cardId, printNo, CONDITION_BY_ID[condition] ? condition : 'standard', source, iso(nowMs));
    return copyRow(db.prepare('SELECT * FROM cat_card_copies WHERE copy_id = ?').get(info.lastInsertRowid));
  }

  // ปรับแถวรายใบให้ตรงจำนวนใน cat_collection: ขาดก็ออกเลขพิมพ์ให้ (ใบเดิม
  // ก่อนมีระบบนี้สภาพ "สภาพดี") เกินก็ถอดใบสภาพแย่สุด จำนวนรวมไม่เปลี่ยน
  function ensureCopies(userId, nowMs = Date.now()) {
    for (const row of stmt.collectionRows.all(userId)) {
      if (!CARD_BY_ID[row.card_id]) continue;
      let copies = copiesOf(userId, row.card_id);
      while (copies.length < row.count) {
        mintCopy(userId, row.card_id, { condition: 'standard', source: 'legacy', nowMs });
        copies = copiesOf(userId, row.card_id);
      }
      while (copies.length > row.count) {
        db.prepare('DELETE FROM cat_card_copies WHERE copy_id = ?').run(worstCopy(copies).copy_id);
        copies = copiesOf(userId, row.card_id);
      }
    }
  }

  function adjustCollection(userId, cardId, delta, { rng = null, source = '', nowMs = Date.now() } = {}) {
    const current = stmt.collectionCount.get(userId, cardId)?.count || 0;
    const next = current + delta;
    if (next < 0) throw new Error(`จำนวนการ์ดติดลบ: ${userId}/${cardId}`);
    // ใบเดิมที่ยังไม่มีเลขพิมพ์ได้เลขก่อนใบใหม่ (เทียบกับจำนวนก่อนบวก)
    if (delta > 0 && CARD_BY_ID[cardId]) ensureCopies(userId, nowMs);
    if (next === 0) stmt.deleteCard.run(userId, cardId);
    else stmt.upsertCard.run(userId, cardId, next);
    const minted = [];
    if (CARD_BY_ID[cardId]) {
      if (delta > 0) {
        for (let i = 0; i < delta; i += 1) {
          minted.push(mintCopy(userId, cardId, {
            condition: rng ? rollCondition(rng) : 'standard', source, nowMs
          }));
        }
      } else if (delta < 0) {
        let copies = copiesOf(userId, cardId);
        // จำนวนลดลงแล้ว แถวรายใบอาจเกินอยู่ก่อน (ใบเดิมยังไม่เคยเปิดคลัง)
        // ถอดเฉพาะส่วนที่เกินจำนวนใหม่ ไม่แตะใบที่ยังถืออยู่
        while (copies.length > next) {
          db.prepare('DELETE FROM cat_card_copies WHERE copy_id = ?').run(worstCopy(copies).copy_id);
          copies = copiesOf(userId, cardId);
        }
      }
    }
    return { count: next, minted };
  }

  function ledger(userId, delta, balanceAfter, reason, ref, nowMs) {
    if (!delta) return;
    stmt.insertLedger.run(userId, delta, balanceAfter, reason, String(ref || ''), iso(nowMs));
  }

  // เก็บกวาดแบบเดียวกับ pruneDb เดิมในชั้นบอท: เทรดปิดแล้วเกิน 1 วันลบทิ้ง
  // เทรด pending หมดอายุเปลี่ยนสถานะ pulls เก็บล่าสุด 200 รายการ
  function prune(nowMs) {
    db.prepare(`UPDATE cat_trades SET status = 'expired'
      WHERE status = 'pending' AND expires_at <= ?`).run(iso(nowMs));
    db.prepare(`DELETE FROM cat_trades WHERE status <> 'pending' AND created_at < ?`)
      .run(iso(nowMs - 86400000));
    db.prepare(`DELETE FROM cat_pulls WHERE id NOT IN
      (SELECT id FROM cat_pulls ORDER BY at DESC, id DESC LIMIT 200)`).run();
    // ดรอปที่หมดเวลาโดยไม่เลือก คืนเหรียญเต็มจำนวนครั้งเดียวตอนเปลี่ยนสถานะ
    const expiredDrops = db.prepare(
      "SELECT * FROM cat_drops WHERE status = 'pending' AND expires_at <= ?"
    ).all(iso(nowMs));
    for (const drop of expiredDrops) {
      db.prepare("UPDATE cat_drops SET status = 'expired' WHERE id = ?").run(drop.id);
      if (drop.cost > 0) {
        stmt.ensurePlayer.run(drop.user_id);
        const state = loadState(drop.user_id);
        state.coins += drop.cost;
        state.updatedAt = iso(nowMs);
        writePlayerRow(drop.user_id, state, nowMs);
        ledger(drop.user_id, drop.cost, state.coins, 'drop_refund', drop.id, nowMs);
      }
    }
  }

  const rowToOffer = row => (row ? {
    id: row.id,
    fromId: row.from_id,
    toId: row.to_id,
    giveCardId: row.give_card_id,
    wantCardId: row.want_card_id,
    status: row.status,
    confirmations: { from: Boolean(row.confirm_from), to: Boolean(row.confirm_to) },
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    ...(row.executed_at ? { executedAt: row.executed_at } : {})
  } : null);

  function writeOffer(offer) {
    stmt.writeTrade.run(
      offer.status,
      offer.confirmations?.from ? 1 : 0,
      offer.confirmations?.to ? 1 : 0,
      offer.executedAt || '',
      offer.id
    );
  }

  const store = {
    // เปิดให้ ตัวประสานงานหลัก/เทสต์ตรวจ PRAGMA หรือทำ admin query ได้
    // โค้ดปกติควรใช้เมธอดด้านล่างเพื่อให้อยู่ใน transaction เสมอ
    db,
    dbPath,
    jsonPath,
    migrationReport: null,
    // ไฟล์เดิมที่ถูกย้ายเก็บตอนเปิด (ถ้ามี) ชั้นบอท/เว็บเอาไป log ให้เจ้าของเห็น
    openReport,

    close() { db.close(); },

    // ลองใช้ฐานจริงหนึ่งครั้ง แผง/หน้าสถานะใช้ตัดสินว่าพร้อมใช้ไหม
    // ไม่ใช่เดาจากการตั้งค่าห้องอย่างเดียว ใช้ไม่ได้ = throw ให้ผู้เรียกบอกตามจริง
    // write:true คือลองขอล็อกเขียนและเขียนจริงหนึ่งครั้งแล้วถอยกลับ
    // ไฟล์อ่านได้อย่างเดียวหรือโฟลเดอร์เขียนไม่ได้จะได้รู้ตั้งแต่หน้าสถานะ
    // ไม่ใช่บอกปกติแล้วไปพังตอนกดรับเหรียญ
    healthCheck({ write = false } = {}) {
      if (dbPath !== ':memory:' && openedFileIno) {
        // ไฟล์ถูกแทนที่ใต้ handle ที่เปิดค้างอยู่ (กู้ข้อมูล/ย้ายโฟลเดอร์)
        // handle เดิมยังเขียนไฟล์เก่าที่ไม่มีชื่อแล้ว ส่วนอีกโปรเซสเปิดไฟล์ใหม่
        // ยอดสองฝั่งจะแยกกันเงียบ ๆ บอกให้ผู้เรียกทิ้งแคชแล้วเปิดไฟล์ปัจจุบัน
        let currentIno = 0;
        try { currentIno = fs.statSync(dbPath).ino; } catch { currentIno = 0; }
        if (currentIno !== openedFileIno) {
          throw new Error(`ไฟล์ฐานข้อมูลการ์ดถูกแทนที่ระหว่างเปิดค้างไว้ (${dbPath}) ต้องเปิดไฟล์ปัจจุบันใหม่`);
        }
      }
      const players = db.prepare('SELECT COUNT(*) AS n FROM cat_players').get().n;
      db.prepare("SELECT value FROM cat_meta WHERE key = 'schema_version'").get();
      let writable = null;
      if (write) {
        if (inTransaction) {
          writable = true;
        } else {
          try {
            db.exec('BEGIN IMMEDIATE');
            try {
              db.prepare("UPDATE cat_meta SET value = value WHERE key = 'schema_version'").run();
            } finally {
              db.exec('ROLLBACK');
            }
            writable = true;
          } catch (err) {
            throw new Error(`ฐานข้อมูลการ์ดอ่านได้แต่เขียนไม่ได้ (${dbPath}): ${err.message}`);
          }
        }
      }
      return { ok: true, dbPath, players: Number(players) || 0, writable };
    },

    // อ่านสถานะผู้เล่น (ไม่มีแถว = สถานะเริ่มต้น เหมือน normalizePlayerState(undefined) เดิม)
    getPlayer(userId) { return loadState(uid(userId)); },

    // { userId: state } ทั้งหมด รูปเดียวกับ db.players ใน JSON เดิม (ใช้กับ rankCollectors เดิมได้)
    listPlayers() {
      const players = {};
      for (const { user_id: id } of stmt.allPlayerIds.all()) players[id] = loadState(id);
      return players;
    },

    rankCollectors(limit = 10) { return rankCollectors(store.listPlayers(), limit); },

    // เขียนสถานะทั้งก้อน (สำหรับแอดมิน/เครื่องมือแก้ข้อมูล) ใน transaction เดียว
    // แทนที่เฉพาะการ์ด/wishlist/ชุดที่อยู่ในแคตตาล็อกปัจจุบัน แถวนอกแคตตาล็อกคงไว้
    savePlayerState(userId, rawState, { nowMs = Date.now() } = {}) {
      const id = uid(userId);
      const state = normalizePlayerState(rawState);
      return tx(() => {
        writePlayerRow(id, state, nowMs);
        const knownCards = CAT_CARDS.map(c => c.id);
        db.prepare(`DELETE FROM cat_collection WHERE user_id = ?
          AND card_id IN (${knownCards.map(() => '?').join(',')})`).run(id, ...knownCards);
        for (const [cardId, n] of Object.entries(state.collection)) stmt.upsertCard.run(id, cardId, n);
        const knownSets = CARD_SETS.map(s => s.id);
        db.prepare(`DELETE FROM cat_claimed_sets WHERE user_id = ?
          AND set_id IN (${knownSets.map(() => '?').join(',')})`).run(id, ...knownSets);
        for (const setId of state.claimedSets) stmt.insertClaimed.run(id, setId);
        db.prepare(`DELETE FROM cat_wishlist WHERE user_id = ?
          AND card_id IN (${knownCards.map(() => '?').join(',')})`).run(id, ...knownCards);
        let pos = stmt.wishlistMaxPos.get(id).p + 1;
        for (const cardId of state.wishlist) stmt.insertWishlist.run(id, cardId, pos++);
        ensureCopies(id, nowMs);
        return { ok: true, state: loadState(id) };
      });
    },

    // เปิดซอง: หักเหรียญ + สุ่ม + pity + โบนัสครบชุด + pull + สถิติซีซัน + สมุดบัญชี
    // อยู่ใน transaction เดียว พังกลางทาง = ย้อนกลับ ทั้งหมด เหรียญไม่หาย การ์ดไม่ซ้ำ
    // ผลลัพธ์รูปเดียวกับ openPack เดิม เพิ่ม pullId (ระบุเองได้เพื่อกันกดซ้ำ/idempotency:
    // pullId ซ้ำจะ ย้อนกลับ และคืน ok:false โดยยอดและการ์ดไม่เปลี่ยน)
    openPack(userId, { rng = Math.random, nowMs = Date.now(), pullId = null } = {}) {
      const id = uid(userId);
      const finalPullId = pullId ? String(pullId) : crypto.randomBytes(6).toString('hex');
      try {
        return tx(() => {
          prune(nowMs);
          stmt.ensurePlayer.run(id);
          const before = loadState(id);
          const result = openPack(before, { rng, nowMs });
          if (!result.ok) return result;
          writePlayerRow(id, result.state, nowMs);
          for (const c of result.cards) {
            const { minted } = adjustCollection(id, c.id, 1, { rng, source: 'pack', nowMs });
            if (minted[0]) {
              c.copyId = minted[0].copyId;
              c.printNo = minted[0].printNo;
              c.condition = minted[0].condition;
              c.conditionLabel = minted[0].conditionLabel;
            }
          }
          for (const bonus of result.setBonuses) stmt.insertClaimed.run(id, bonus.setId);
          let running = before.coins - result.cost;
          ledger(id, -result.cost, running, 'pack_cost', finalPullId, nowMs);
          for (const bonus of result.setBonuses) {
            running += bonus.bonusCoins;
            ledger(id, bonus.bonusCoins, running, 'set_bonus', bonus.setId, nowMs);
          }
          stmt.insertPull.run(finalPullId, id,
            JSON.stringify(result.cards.map(c => c.id)), result.bestRarity, result.season.id, iso(nowMs));
          const rarePlus = result.cards.filter(c => RARITY_RANK[c.rarity] >= RARITY_RANK.rare).length;
          stmt.upsertSeasonStats.run(id, result.season.id, result.cards.length, rarePlus, iso(nowMs));
          return { ...result, pullId: finalPullId };
        });
      } catch (err) {
        if (/UNIQUE constraint failed: cat_pulls/.test(String(err?.message))) {
          return { ok: false, reason: 'ผลเปิดซองรหัสนี้ถูกบันทึกไปแล้ว (กันเปิดซ้ำ)', state: loadState(id) };
        }
        throw err;
      }
    },

    // เหรียญฟรีรายวัน: ตรวจ+จ่ายใน transaction เดียว กดพร้อมกันหลายโปรเซสได้ครั้งเดียว
    claimDaily(userId, { nowMs = Date.now(), accountCreatedAtMs = null } = {}) {
      const id = uid(userId);
      return tx(() => {
        prune(nowMs);
        stmt.ensurePlayer.run(id);
        const result = claimDaily(loadState(id), { nowMs, accountCreatedAtMs });
        if (result.ok) {
          writePlayerRow(id, result.state, nowMs);
          ledger(id, result.granted, result.balance, 'daily', result.state.lastDailyKey, nowMs);
        }
        return result;
      });
    },

    addCoins(userId, amount, { reason = 'grant', ref = '', nowMs = Date.now() } = {}) {
      const id = uid(userId);
      return tx(() => {
        stmt.ensurePlayer.run(id);
        const result = addCoins(loadState(id), amount);
        if (!result.ok) return result;
        result.state.updatedAt = iso(nowMs);
        writePlayerRow(id, result.state, nowMs);
        ledger(id, cleanCount(amount), result.balance, reason, ref, nowMs);
        return result;
      });
    },

    // มอบรางวัล กิจกรรมต่อเนื่อง จริงครั้งเดียว: เหรียญ + การ์ด + ฉายา + ตรา/เหรียญรางวัล
    // อยู่ใน transaction เดียวกับแถว cat_reward_grants ที่ใช้ id เป็นคีย์กันซ้ำ
    // - เรียกซ้ำ id เดิม (กดซ้ำ/race ข้ามโปรเซส/ตายกลางทางแล้ว retry) คืน
    //   alreadyGranted:true โดยไม่จ่ายอะไรเพิ่ม
    // - การ์ดที่มอบเข้าคอลเลกชันจริง (นับชุด/คะแนน/เทรดได้เหมือนใบจากซอง)
    // - ฉายา/ตราเก็บถาวรต่อผู้เล่น อ่านผ่าน getPlayerRewards
    grantReward({ id, userId, kind = 'reward', coins = 0, cardId = null, title = null, badge = null, nowMs = Date.now() } = {}) {
      const grantId = String(id ?? '').trim().slice(0, 200);
      const user = uid(userId);
      const coinValue = cleanCount(coins);
      const cleanCardId = cardId ? String(cardId) : '';
      const cleanTitle = title ? String(title).trim().slice(0, 120) : '';
      const cleanBadge = badge ? String(badge).trim().slice(0, 16) : '';
      if (!grantId || !user) return { ok: false, reason: 'รางวัลต้องมี id คงที่และผู้รับ' };
      if (cleanCardId && !CARD_BY_ID[cleanCardId]) return { ok: false, reason: `ไม่พบการ์ดรางวัล ${cleanCardId}` };
      if (!coinValue && !cleanCardId && !cleanTitle && !cleanBadge) {
        return { ok: false, reason: 'รางวัลว่างเปล่า ไม่มีอะไรให้มอบ' };
      }
      return tx(() => {
        const existing = stmt.rewardGrantRow.get(grantId);
        if (existing) {
          return {
            ok: true, alreadyGranted: true, id: grantId, userId: existing.user_id,
            kind: existing.kind, coins: existing.coins, cardId: existing.card_id || null,
            title: existing.title || null, badge: existing.badge || null,
            balance: loadState(existing.user_id).coins
          };
        }
        stmt.ensurePlayer.run(user);
        stmt.insertRewardGrant.run(grantId, user, String(kind || 'reward').slice(0, 40),
          coinValue, cleanCardId, cleanTitle, cleanBadge, iso(nowMs));
        let balance = loadState(user).coins;
        if (coinValue > 0) {
          const added = addCoins(loadState(user), coinValue);
          added.state.updatedAt = iso(nowMs);
          writePlayerRow(user, added.state, nowMs);
          balance = added.balance;
          ledger(user, coinValue, balance, String(kind || 'reward').slice(0, 40), grantId, nowMs);
        }
        if (cleanCardId) adjustCollection(user, cleanCardId, 1);
        if (cleanTitle) stmt.insertTitle.run(user, cleanTitle, grantId, iso(nowMs));
        if (cleanBadge) stmt.insertBadge.run(user, cleanBadge, grantId, iso(nowMs));
        return {
          ok: true, alreadyGranted: false, id: grantId, userId: user,
          kind: String(kind || 'reward'), coins: coinValue,
          cardId: cleanCardId || null, title: cleanTitle || null,
          badge: cleanBadge || null, balance
        };
      });
    },

    // ฉายา/ตรา/ประวัติรางวัลที่มอบจริงแล้วของผู้เล่น
    getPlayerRewards(userId) {
      const id = uid(userId);
      return {
        titles: stmt.titleRows.all(id).map(r => ({ title: r.title, sourceRef: r.source_ref, at: r.at })),
        badges: stmt.badgeRows.all(id).map(r => ({ badge: r.badge, sourceRef: r.source_ref, at: r.at })),
        grants: stmt.rewardGrantRows.all(id).map(r => ({
          id: r.id, kind: r.kind, coins: r.coins, cardId: r.card_id || null,
          title: r.title || null, badge: r.badge || null, at: r.at
        }))
      };
    },

    spendCoins(userId, amount, { reason = 'spend', ref = '', nowMs = Date.now() } = {}) {
      const id = uid(userId);
      return tx(() => {
        stmt.ensurePlayer.run(id);
        const result = spendCoins(loadState(id), amount);
        if (!result.ok) return result;
        result.state.updatedAt = iso(nowMs);
        writePlayerRow(id, result.state, nowMs);
        ledger(id, -cleanCount(amount), result.balance, reason, ref, nowMs);
        return result;
      });
    },

    // โอนเหรียญแสงดาวระหว่างบัญชีใน transaction เดียว: หัก+เพิ่ม+สมุดบัญชี สองบรรทัด
    // ยอดผู้โอนไม่พอ = ไม่เกิดอะไรเลยทั้งสองฝ่าย ยอดติดลบไม่ได้
    // หมายเหตุออกแบบเกม: ใช้เฉพาะการโอนภายในระบบ/ชดเชยโดยแอดมิน
    // ห้ามเปิดเป็นคำสั่งให้ผู้เล่นโอนเหรียญกันเอง (กันบัญชีปั๊ม ตามดีไซน์เดิม)
    transferCoins(fromId, toId, amount, { reason = 'transfer', ref = '', nowMs = Date.now() } = {}) {
      const from = uid(fromId);
      const to = uid(toId);
      const value = cleanCount(amount);
      if (!from || !to) return { ok: false, reason: 'ข้อมูลผู้โอน/ผู้รับไม่ครบ' };
      if (from === to) return { ok: false, reason: 'โอนให้ตัวเองไม่ได้' };
      if (value <= 0) return { ok: false, reason: 'จำนวนเหรียญไม่ถูกต้อง' };
      return tx(() => {
        stmt.ensurePlayer.run(from);
        stmt.ensurePlayer.run(to);
        const fromState = loadState(from);
        const spent = spendCoins(fromState, value);
        if (!spent.ok) return { ok: false, reason: spent.reason, fromBalance: fromState.coins };
        const toState = loadState(to);
        const added = addCoins(toState, value);
        spent.state.updatedAt = iso(nowMs);
        added.state.updatedAt = iso(nowMs);
        writePlayerRow(from, spent.state, nowMs);
        writePlayerRow(to, added.state, nowMs);
        const transferRef = ref || crypto.randomBytes(6).toString('hex');
        ledger(from, -value, spent.balance, `${reason}_out`, transferRef, nowMs);
        ledger(to, value, added.balance, `${reason}_in`, transferRef, nowMs);
        return {
          ok: true, amount: value, ref: transferRef,
          fromBalance: spent.balance, toBalance: added.balance
        };
      });
    },

    // wishlist: รูปผลลัพธ์เดียวกับ toggleWishlist เดิม
    toggleWishlist(userId, cardId, { nowMs = Date.now() } = {}) {
      const id = uid(userId);
      return tx(() => {
        stmt.ensurePlayer.run(id);
        const result = toggleWishlist(loadState(id), cardId);
        if (!result.ok) return result;
        if (result.added) {
          stmt.insertWishlist.run(id, cardId, stmt.wishlistMaxPos.get(id).p + 1);
        } else {
          stmt.deleteWishlist.run(id, cardId);
        }
        db.prepare('UPDATE cat_players SET updated_at = ? WHERE user_id = ?').run(iso(nowMs), id);
        const state = loadState(id);
        return { ...result, state, wishlist: state.wishlist };
      });
    },

    // เสนอเทรด: ตรวจความเป็นเจ้าของการ์ดทั้งสองฝ่ายและสร้างรายการใน transaction เดียว
    // (เดิมชั้นบอทตรวจใต้ mutex; ตอนนี้หลายโปรเซสก็ปลอดภัย)
    createTrade({ id, fromId, toId, giveCardId, wantCardId, nowMs = Date.now() } = {}) {
      return tx(() => {
        prune(nowMs);
        const created = createTradeOffer({ id, fromId, toId, giveCardId, wantCardId, nowMs });
        if (!created.ok) return created;
        const { offer } = created;
        stmt.ensurePlayer.run(offer.fromId);
        stmt.ensurePlayer.run(offer.toId);
        if (!loadState(offer.fromId).collection[giveCardId]) {
          return { ok: false, reason: `ผู้เสนอไม่มีการ์ด ${CARD_BY_ID[giveCardId].name}` };
        }
        if (!loadState(offer.toId).collection[wantCardId]) {
          return { ok: false, reason: `คู่เทรดไม่มีการ์ด ${CARD_BY_ID[wantCardId].name}` };
        }
        try {
          stmt.insertTrade.run(offer.id, offer.fromId, offer.toId, offer.giveCardId,
            offer.wantCardId, offer.status, 0, 0, offer.createdAt, offer.expiresAt, '');
        } catch (err) {
          if (/UNIQUE constraint failed: cat_trades/.test(String(err?.message))) {
            return { ok: false, reason: 'รหัสเทรดนี้ถูกใช้ไปแล้ว' };
          }
          throw err;
        }
        return { ok: true, offer };
      });
    },

    getTrade(tradeId) { return rowToOffer(stmt.tradeRow.get(String(tradeId ?? ''))); },

    listTradesForUser(userId, { nowMs = Date.now() } = {}) {
      const id = uid(userId);
      return tx(() => {
        prune(nowMs);
        return stmt.pendingTradesFor.all(id, id).map(rowToOffer);
      });
    },

    // ยืนยันเทรด: ถ้าครบสองฝ่ายจะแลกทันทีใน transaction เดียวกับที่บันทึกการยืนยัน
    // ตรวจเจ้าของการ์ด/โควตา/อายุบัญชีซ้ำ ณ วินาทีแลก (ตรรกะเดิม executeTrade)
    // เทรดพร้อมกันหลายโปรเซส: ตัวแรกที่ได้ล็อกเขียนแลกสำเร็จ ตัวถัดไปเห็นสถานะ/
    // คอลเลกชันล่าสุดและถูกปฏิเสธ การ์ดไม่หายไม่ซ้ำ
    // ผลลัพธ์: { ok:true, offer, waiting:true } รออีกฝ่าย
    //          { ok:true, offer, executed:true, fromState, toState } แลกแล้ว
    //          { ok:false, reason, offer? } ทำไม่ได้ (offer แนบมาเมื่อมีรายการอยู่)
    confirmTrade(tradeId, actorId, {
      nowMs = Date.now(), fromAccountCreatedAtMs = null, toAccountCreatedAtMs = null
    } = {}) {
      return tx(() => {
        prune(nowMs);
        const offer = rowToOffer(stmt.tradeRow.get(String(tradeId ?? '')));
        if (!offer) return { ok: false, reason: 'ไม่พบรายการเทรดนี้ (อาจหมดอายุหรือถูกปิดไปแล้ว)' };
        const confirmed = confirmTradeOffer(offer, actorId, nowMs);
        if (!confirmed.ok) {
          if (confirmed.offer) writeOffer(confirmed.offer);
          return { ok: false, reason: confirmed.reason, offer: confirmed.offer || offer };
        }
        if (!confirmed.bothConfirmed) {
          writeOffer(confirmed.offer);
          return { ok: true, offer: confirmed.offer, waiting: true };
        }
        stmt.ensurePlayer.run(offer.fromId);
        stmt.ensurePlayer.run(offer.toId);
        const executed = executeTrade(
          loadState(offer.fromId), loadState(offer.toId), confirmed.offer,
          { nowMs, fromAccountCreatedAtMs, toAccountCreatedAtMs }
        );
        // บันทึกการยืนยันเสมอแม้แลกไม่สำเร็จ (เช่น การ์ดหายไปก่อน) เหมือนพฤติกรรมเดิมของบอท
        writeOffer(executed.offer);
        if (!executed.ok) return { ok: false, reason: executed.reason, offer: executed.offer };
        writePlayerRow(offer.fromId, executed.fromState, nowMs);
        writePlayerRow(offer.toId, executed.toState, nowMs);
        // ย้ายใบจริงข้ามเจ้าของ เลขพิมพ์กับสภาพติดใบไปด้วย กรอบที่ใส่ถอดออก
        // (กรอบเป็นของเจ้าของเดิม) ส่งใบสภาพแย่สุดของแบบนั้นก่อน
        ensureCopies(offer.fromId, nowMs);
        ensureCopies(offer.toId, nowMs);
        const moveCopy = (fromUser, toUser, cardId) => {
          const copy = worstCopy(copiesOf(fromUser, cardId));
          if (copy) {
            db.prepare("UPDATE cat_card_copies SET user_id = ?, frame_id = '' WHERE copy_id = ?")
              .run(toUser, copy.copy_id);
          }
          const fromCount = (stmt.collectionCount.get(fromUser, cardId)?.count || 0) - 1;
          if (fromCount <= 0) stmt.deleteCard.run(fromUser, cardId);
          else stmt.upsertCard.run(fromUser, cardId, fromCount);
          const toCount = (stmt.collectionCount.get(toUser, cardId)?.count || 0) + 1;
          stmt.upsertCard.run(toUser, cardId, toCount);
        };
        moveCopy(offer.fromId, offer.toId, offer.giveCardId);
        moveCopy(offer.toId, offer.fromId, offer.wantCardId);
        return {
          ok: true, offer: executed.offer, executed: true,
          fromState: loadState(offer.fromId), toState: loadState(offer.toId)
        };
      });
    },

    cancelTrade(tradeId, actorId, { nowMs = Date.now() } = {}) {
      return tx(() => {
        prune(nowMs);
        const offer = rowToOffer(stmt.tradeRow.get(String(tradeId ?? '')));
        if (!offer) return { ok: false, reason: 'ไม่พบรายการเทรดนี้แล้ว' };
        const cancelled = cancelTradeOffer(offer, actorId);
        if (!cancelled.ok) return { ok: false, reason: cancelled.reason, offer };
        writeOffer(cancelled.offer);
        return { ok: true, offer: cancelled.offer, cancelled: true };
      });
    },

    // การ์ดรายใบของผู้เล่น: เลขพิมพ์ สภาพ กรอบที่ใส่ (ใบเดิมได้เลขพิมพ์ที่นี่)
    listCopies(userId, { cardId = null, nowMs = Date.now() } = {}) {
      const id = uid(userId);
      return tx(() => {
        stmt.ensurePlayer.run(id);
        ensureCopies(id, nowMs);
        const rows = cardId
          ? copiesOf(id, String(cardId))
          : db.prepare('SELECT * FROM cat_card_copies WHERE user_id = ? ORDER BY card_id, print_no').all(id);
        return rows.map(r => ({ ...copyRow(r), name: CARD_BY_ID[r.card_id]?.name || r.card_id }));
      });
    },

    // กรอบและสี: ซื้อครั้งเดียวด้วยเหรียญแสงดาว ใส่ได้ทุกใบ ถอดกลับเป็นขอบตามระดับได้
    listFrames(userId) {
      const id = uid(userId);
      const owned = new Set(db.prepare('SELECT frame_id FROM cat_frames_owned WHERE user_id = ?')
        .all(id).map(r => r.frame_id));
      return CARD_FRAMES.map(f => ({ ...f, owned: owned.has(f.id) }));
    },

    buyFrame(userId, frameId, { nowMs = Date.now() } = {}) {
      const id = uid(userId);
      const frame = FRAME_BY_ID[frameId];
      if (!frame) return { ok: false, reason: 'ไม่พบกรอบนี้' };
      return tx(() => {
        stmt.ensurePlayer.run(id);
        const owned = db.prepare('SELECT 1 AS x FROM cat_frames_owned WHERE user_id = ? AND frame_id = ?')
          .get(id, frame.id);
        if (owned) return { ok: false, reason: `มี「${frame.label}」อยู่แล้ว ซื้อซ้ำไม่ได้` };
        const spent = spendCoins(loadState(id), frame.coins);
        if (!spent.ok) return { ok: false, reason: spent.reason };
        spent.state.updatedAt = iso(nowMs);
        writePlayerRow(id, spent.state, nowMs);
        db.prepare('INSERT INTO cat_frames_owned (user_id, frame_id, at) VALUES (?, ?, ?)')
          .run(id, frame.id, iso(nowMs));
        ledger(id, -frame.coins, spent.balance, 'frame_buy', frame.id, nowMs);
        return { ok: true, frame: { ...frame }, cost: frame.coins, balance: spent.balance };
      });
    },

    // frameId ว่าง = ถอดกรอบ กลับไปใช้ขอบสีตามระดับความหายาก
    equipFrame(userId, copyId, frameId = null, { nowMs = Date.now() } = {}) {
      const id = uid(userId);
      return tx(() => {
        stmt.ensurePlayer.run(id);
        ensureCopies(id, nowMs);
        const copy = db.prepare('SELECT * FROM cat_card_copies WHERE copy_id = ? AND user_id = ?')
          .get(Math.floor(Number(copyId) || 0), id);
        if (!copy) return { ok: false, reason: 'ไม่พบการ์ดใบนี้ในคลังของคุณ' };
        if (frameId) {
          if (!FRAME_BY_ID[frameId]) return { ok: false, reason: 'ไม่พบกรอบนี้' };
          const owned = db.prepare('SELECT 1 AS x FROM cat_frames_owned WHERE user_id = ? AND frame_id = ?')
            .get(id, frameId);
          if (!owned) return { ok: false, reason: `ยังไม่มี「${FRAME_BY_ID[frameId].label}」ซื้อก่อนค่อยใส่ได้` };
        }
        db.prepare('UPDATE cat_card_copies SET frame_id = ? WHERE copy_id = ?')
          .run(frameId || '', copy.copy_id);
        const updated = db.prepare('SELECT * FROM cat_card_copies WHERE copy_id = ?').get(copy.copy_id);
        return { ok: true, copy: { ...copyRow(updated), name: CARD_BY_ID[updated.card_id]?.name } };
      });
    },

    // แท็กคลังต่อการ์ดหนึ่งแบบ เช่น ใบโปรด / รอเทรด / เก็บครบแล้ว
    listTags(userId) {
      const id = uid(userId);
      const byCard = {};
      for (const r of db.prepare(
        'SELECT card_id, tag FROM cat_card_tags WHERE user_id = ? ORDER BY card_id, tag'
      ).all(id)) {
        (byCard[r.card_id] ||= []).push(r.tag);
      }
      return byCard;
    },

    addTag(userId, cardId, rawTag) {
      const id = uid(userId);
      const tag = cleanTagName(rawTag);
      if (!CARD_BY_ID[cardId]) return { ok: false, reason: 'ไม่พบการ์ดนี้' };
      if (!tag) return { ok: false, reason: 'ตั้งชื่อแท็กก่อน' };
      return tx(() => {
        stmt.ensurePlayer.run(id);
        if (!loadState(id).collection[cardId]) {
          return { ok: false, reason: 'ยังไม่มีการ์ดแบบนี้ในคลัง ติดแท็กไม่ได้' };
        }
        const current = db.prepare('SELECT tag FROM cat_card_tags WHERE user_id = ? AND card_id = ?')
          .all(id, cardId).map(r => r.tag);
        if (current.includes(tag)) return { ok: true, added: false, tags: current };
        if (current.length >= CAT_CARDS_CONFIG.tagMaxPerCard) {
          return { ok: false, reason: `แท็กเต็มแล้ว (สูงสุด ${CAT_CARDS_CONFIG.tagMaxPerCard} แท็กต่อการ์ดหนึ่งแบบ)` };
        }
        db.prepare('INSERT INTO cat_card_tags (user_id, card_id, tag) VALUES (?, ?, ?)')
          .run(id, cardId, tag);
        return { ok: true, added: true, tags: [...current, tag] };
      });
    },

    removeTag(userId, cardId, rawTag) {
      const id = uid(userId);
      const tag = cleanTagName(rawTag);
      if (!tag) return { ok: false, reason: 'ใส่แท็กที่จะเอาออกก่อน' };
      const info = db.prepare('DELETE FROM cat_card_tags WHERE user_id = ? AND card_id = ? AND tag = ?')
        .run(id, String(cardId || ''), tag);
      return { ok: true, removed: info.changes > 0, tags: store.listTags(id)[cardId] || [] };
    },

    // ย่อยใบซ้ำเป็นเหรียญแสงดาว เลือกใบสภาพแย่สุดย่อยก่อน ใบสุดท้ายย่อยไม่ได้
    dismantle(userId, cardId, count = 1, { nowMs = Date.now() } = {}) {
      const id = uid(userId);
      return tx(() => {
        stmt.ensurePlayer.run(id);
        ensureCopies(id, nowMs);
        const plan = planDismantle(loadState(id), cardId, count);
        if (!plan.ok) return plan;
        let gained = 0;
        const dismantled = [];
        for (let i = 0; i < plan.count; i += 1) {
          const copy = worstCopy(copiesOf(id, cardId));
          const value = dismantleValue(cardId, copy?.condition);
          gained += value;
          dismantled.push({
            copyId: copy?.copy_id ?? null, printNo: copy?.print_no ?? null,
            condition: copy?.condition || 'standard', coins: value
          });
          if (copy) db.prepare('DELETE FROM cat_card_copies WHERE copy_id = ?').run(copy.copy_id);
        }
        const current = stmt.collectionCount.get(id, cardId)?.count || 0;
        stmt.upsertCard.run(id, cardId, current - plan.count);
        const state = loadState(id);
        state.coins += gained;
        state.updatedAt = iso(nowMs);
        writePlayerRow(id, state, nowMs);
        ledger(id, gained, state.coins, 'dismantle', cardId, nowMs);
        return {
          ok: true, cardId, count: plan.count, gained, balance: state.coins,
          ownedAfter: plan.ownedAfter, dismantled
        };
      });
    },

    // ดรอปเลือกหนึ่งจากสาม: หักเหรียญตอนเริ่ม เห็นสามใบก่อนเลือก
    // มีดรอปค้างอยู่แล้วเริ่มใหม่ไม่ได้ ต้องเลือกหรือรอหมดเวลา (คืนเหรียญ) ก่อน
    startDrop(userId, { rng = Math.random, nowMs = Date.now(), dropId = null } = {}) {
      const id = uid(userId);
      const finalDropId = dropId ? String(dropId) : crypto.randomBytes(6).toString('hex');
      return tx(() => {
        prune(nowMs);
        stmt.ensurePlayer.run(id);
        const pending = db.prepare(
          "SELECT * FROM cat_drops WHERE user_id = ? AND status = 'pending' ORDER BY created_at LIMIT 1"
        ).get(id);
        if (pending) {
          const pendingState = loadState(id);
          const guaranteed = Number(pending.pity_before) >= CAT_CARDS_CONFIG.pityLimit - 1;
          return {
            ok: false,
            reason: 'มีดรอปที่ยังไม่ได้เลือกค้างอยู่ เลือกใบก่อนค่อยเริ่มรอบใหม่',
            dropId: pending.id,
            choices: JSON.parse(pending.card_ids_json)
              .map(cid => ({ ...CARD_BY_ID[cid], pityTriggered: guaranteed })),
            guaranteed,
            pity: pendingState.pity,
            pityRemaining: pityRemainingOf(pendingState.pity),
            expiresAt: pending.expires_at
          };
        }
        if (db.prepare('SELECT 1 AS x FROM cat_drops WHERE id = ?').get(finalDropId)) {
          return { ok: false, reason: 'รหัสดรอปนี้ถูกใช้ไปแล้ว (กันเริ่มซ้ำ)' };
        }
        const spent = spendCoins(loadState(id), CAT_CARDS_CONFIG.dropCost);
        if (!spent.ok) return { ok: false, reason: spent.reason };
        // ตัวนับการันตีขยับตอนเลือกเก็บใบจริงเท่านั้น ตอนเห็นสามใบยังไม่นับ
        const { choices, guaranteed, pity, pityRemaining, season } =
          drawDropChoices(spent.state, { rng, nowMs });
        spent.state.updatedAt = iso(nowMs);
        writePlayerRow(id, spent.state, nowMs);
        try {
          db.prepare(`INSERT INTO cat_drops
            (id, user_id, card_ids_json, cost, status, pity_before, created_at, expires_at)
            VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)`)
            .run(finalDropId, id, JSON.stringify(choices.map(c => c.id)),
              CAT_CARDS_CONFIG.dropCost, pity,
              iso(nowMs), iso(nowMs + CAT_CARDS_CONFIG.dropTtlMs));
        } catch (err) {
          if (/UNIQUE constraint failed: cat_drops/.test(String(err?.message))) {
            return { ok: false, reason: 'รหัสดรอปนี้ถูกใช้ไปแล้ว (กันเริ่มซ้ำ)' };
          }
          throw err;
        }
        ledger(id, -CAT_CARDS_CONFIG.dropCost, spent.balance, 'drop_cost', finalDropId, nowMs);
        return {
          ok: true, dropId: finalDropId, choices, guaranteed,
          cost: CAT_CARDS_CONFIG.dropCost,
          balance: spent.balance, pity, pityRemaining,
          expiresAt: iso(nowMs + CAT_CARDS_CONFIG.dropTtlMs), season
        };
      });
    },

    // เลือกใบจากดรอป: ใบที่เลือกเข้าคลังพร้อมเลขพิมพ์/สภาพ โบนัสครบชุดจ่ายตรงนี้
    claimDrop(userId, dropId, cardId, { rng = Math.random, nowMs = Date.now() } = {}) {
      const id = uid(userId);
      return tx(() => {
        prune(nowMs);
        const drop = db.prepare('SELECT * FROM cat_drops WHERE id = ?').get(String(dropId ?? ''));
        if (!drop || drop.user_id !== id) return { ok: false, reason: 'ไม่พบดรอปนี้ของคุณ' };
        if (drop.status === 'claimed') return { ok: false, reason: 'ดรอปนี้เลือกไปแล้ว' };
        if (drop.status === 'expired') {
          return { ok: false, reason: 'ดรอปหมดเวลาแล้ว เหรียญคืนเข้ากระเป๋าให้แล้ว' };
        }
        const choiceIds = JSON.parse(drop.card_ids_json);
        if (!choiceIds.includes(cardId)) return { ok: false, reason: 'ใบที่เลือกไม่ได้อยู่ในสามใบที่เห็น' };
        stmt.ensurePlayer.run(id);
        const before = loadState(id);
        const beforeComplete = new Set(computeSets(before.collection).filter(s => s.complete).map(s => s.setId));
        const { minted } = adjustCollection(id, cardId, 1, { rng, source: 'drop', nowMs });
        db.prepare("UPDATE cat_drops SET status = 'claimed', chosen_card_id = ? WHERE id = ?")
          .run(cardId, drop.id);
        const state = loadState(id);
        // ใบที่เลือกเก็บคือใบเดียวที่นับเข้าตัวการันตี ได้หายากขึ้นไปเริ่มใหม่
        // ไม่ได้ก็บวกหนึ่ง ดรอปที่เริ่มจากรุ่นก่อน (pity_before = -1) ตัวนับ
        // เดินไปแล้วตั้งแต่ตอนเห็นสามใบ จึงไม่บวกซ้ำให้รอบค้างนั้น
        const legacyDrop = !(Number(drop.pity_before) >= 0);
        const pityTriggered = !legacyDrop
          && Number(drop.pity_before) >= CAT_CARDS_CONFIG.pityLimit - 1;
        if (!legacyDrop) {
          state.pity = nextPityAfter(CARD_BY_ID[cardId].rarity, state.pity);
        }
        const setBonuses = [];
        for (const s of computeSets(state.collection)) {
          if (s.complete && !beforeComplete.has(s.setId) && !state.claimedSets.includes(s.setId)) {
            stmt.insertClaimed.run(id, s.setId);
            state.claimedSets.push(s.setId);
            state.coins += s.bonusCoins;
            setBonuses.push({ setId: s.setId, label: s.label, bonusCoins: s.bonusCoins });
          }
        }
        state.updatedAt = iso(nowMs);
        writePlayerRow(id, state, nowMs);
        let running = before.coins;
        for (const bonus of setBonuses) {
          running += bonus.bonusCoins;
          ledger(id, bonus.bonusCoins, running, 'set_bonus', bonus.setId, nowMs);
        }
        return {
          ok: true, dropId: drop.id,
          card: {
            ...CARD_BY_ID[cardId],
            isNew: cleanCount(before.collection[cardId]) === 0,
            wishlist: before.wishlist.includes(cardId),
            copyId: minted[0]?.copyId ?? null,
            printNo: minted[0]?.printNo ?? null,
            condition: minted[0]?.condition ?? 'standard',
            conditionLabel: minted[0]?.conditionLabel ?? CONDITION_BY_ID.standard.label,
            pityTriggered
          },
          pity: state.pity,
          pityRemaining: pityRemainingOf(state.pity),
          setBonuses, balance: state.coins
        };
      });
    },

    getPull(pullId) {
      const row = stmt.pullRow.get(String(pullId ?? ''));
      if (!row) return null;
      let cardIds = [];
      try { cardIds = JSON.parse(row.card_ids_json); } catch { cardIds = []; }
      return {
        id: row.id, userId: row.user_id, cardIds,
        bestRarity: row.best_rarity, seasonId: row.season_id, at: row.at
      };
    },

    prune(nowMs = Date.now()) { return tx(() => { prune(nowMs); return { ok: true }; }); },

    // สแนปช็อต JSON รูปเดียวกับไฟล์เดิม { players, trades, pulls }
    // ใช้สำรอง/ตรวจเทียบ/ย้อนกลับได้โดยไม่ต้องแตะไฟล์เดิม
    snapshot() {
      const trades = {};
      for (const row of db.prepare('SELECT * FROM cat_trades ORDER BY created_at, id').all()) {
        trades[row.id] = rowToOffer(row);
      }
      const pulls = {};
      for (const row of db.prepare('SELECT * FROM cat_pulls ORDER BY at, id').all()) {
        pulls[row.id] = store.getPull(row.id);
      }
      return { players: store.listPlayers(), trades, pulls };
    },

    // migration จาก JSON เดิมแบบไม่สูญข้อมูล:
    // - อ่านอย่างเดียว ไม่แก้/ไม่ลบไฟล์ JSON เดิม และสำรองเป็น <path>.pre-sqlite.bak (ครั้งเดียว)
    // - เก็บครบ: ผู้เล่น เหรียญ pity คอลเลกชัน (รวมการ์ดนอกแคตตาล็อกปัจจุบัน) wishlist
    //   ชุดที่รับโบนัสแล้ว รายวัน โควตาเทรด เทรดทุกสถานะ และ pulls
    // - ทำครั้งเดียวต่อไฟล์ (เครื่องหมายใน cat_meta พร้อม hash) เรียกซ้ำไม่เขียนทับข้อมูลใน DB
    //   ถ้าไฟล์ JSON เปลี่ยนหลัง migrate จะรายงาน changed:true แต่ไม่นำเข้าทับ (SQLite คือตัวจริงแล้ว)
    // - JSON เสียห้ามปิดระบบการ์ดทั้งระบบค้าง ไม่ว่าฐานจะมีผู้เล่นแล้วหรือยัง
    //   (เว็บเปิดค้างใช้ได้ปกติแต่บอทเพิ่งเริ่มใหม่แล้วเปิดไม่ได้เลย คืออาการนี้)
    //   สำรองไฟล์เสียไว้ข้าง ๆ แบบคัดลอก ต้นฉบับไม่แตะต้อง ไม่ลบ
    //   เปิดฐานเดิมใช้ต่อ รายงาน broken ให้เจ้าของเห็นชัดใน log
    //   เจ้าของแก้ไฟล์ต้นฉบับเมื่อไร รอบเปิดถัดไปย้ายผู้เล่นที่ยังขาดเข้าให้เอง
    //   ผู้เล่นที่มีแถวแล้วไม่ถูกเขียนทับ
    migrateFromJson(targetJsonPath = jsonPath) {
      if (!targetJsonPath) return { ok: false, migrated: false, reason: 'ไม่ได้ระบุ jsonPath' };
      const absPath = path.resolve(targetJsonPath);
      const brokenJson = (message, hash = null) => {
        const playersInDb = Number(
          db.prepare('SELECT COUNT(*) AS n FROM cat_players').get().n
        ) || 0;
        let brokenBackupPath = null;
        try {
          const stamp = new Date().toISOString().replace(/[:.]/g, '-');
          brokenBackupPath = `${absPath}.broken-${stamp}.bak`;
          for (let i = 1; fs.existsSync(brokenBackupPath); i += 1) {
            brokenBackupPath = `${absPath}.broken-${stamp}-${i}.bak`;
          }
          fs.copyFileSync(absPath, brokenBackupPath, fs.constants.COPYFILE_EXCL);
        } catch {
          brokenBackupPath = null; // สำรองไม่ได้ก็ยังเปิดใช้ต่อ ต้นฉบับยังอยู่ครบ
        }
        if (hash) {
          // จำไฟล์เสียตัวนี้ไว้ รอบเปิดถัดไปไม่สำรองซ้ำ แต่ถ้าเจ้าของแก้ไฟล์
          // จนเนื้อหาเปลี่ยน จะลองย้ายข้อมูลเข้าให้ใหม่เอง
          try {
            stmt.metaSet.run(`json_migration:${absPath}`, JSON.stringify({
              hash, broken: true, at: new Date().toISOString(), brokenBackupPath
            }));
          } catch { /* เขียนเครื่องหมายไม่ได้ รอบหน้าแค่รายงานซ้ำ */ }
        }
        return {
          ok: false, migrated: false, broken: true, playersInDb, brokenBackupPath,
          reason: `${message} เปิดใช้ฐานข้อมูลการ์ดต่อได้ (ผู้เล่นในฐาน ${playersInDb} คน) ไฟล์เดิมยังอยู่ครบ${brokenBackupPath ? ` สำรองไว้ที่ ${brokenBackupPath}` : ''} แก้ไฟล์เดิมแล้วเริ่มระบบใหม่เพื่อย้ายผู้เล่นที่ยังขาด`
        };
      };
      if (!fs.existsSync(absPath)) {
        return { ok: true, migrated: false, reason: 'ไม่พบไฟล์ JSON เดิม เริ่มฐานข้อมูลใหม่' };
      }
      let raw;
      try {
        raw = fs.readFileSync(absPath, 'utf8');
      } catch (err) {
        // เส้นทางนี้เป็นโฟลเดอร์ (ตัวติดตั้งสร้างเผื่อไว้) ข้างในไม่มี
        // ข้อมูลผู้เล่นให้ย้าย เปิดฐานใหม่ได้ ไม่ปิดระบบการ์ดค้าง
        // อ่านไม่ได้เพราะสิทธิ์ยัง throw ตามเดิม เจ้าของแก้สิทธิ์แล้ว
        // ข้อมูลเดิมยังย้ายเข้าได้ ไม่เริ่มจากศูนย์ทับเงียบ ๆ
        if (err.code === 'EISDIR') {
          return { ok: true, migrated: false, reason: 'เส้นทางไฟล์ JSON เดิมเป็นโฟลเดอร์ ไม่มีข้อมูลให้ย้าย เริ่มฐานข้อมูลใหม่' };
        }
        return brokenJson(
          `อ่านไฟล์ JSON เกมการ์ดเดิมไม่ได้ (${absPath}): ${err.code || ''} ${err.message}`.trim()
        );
      }
      // ไฟล์ว่างหรือมีแต่ช่องว่างคือไม่มีข้อมูลเดิม (เช่น ไฟล์เปล่าที่ติดมากับ
      // ชุดเผยแพร่) ไม่ใช่ข้อมูลเสีย เปิดฐานใหม่ได้ ไม่ปิดระบบการ์ดค้าง
      // ไฟล์เดิมไม่แตะต้องเหมือนเดิมทุกกรณี
      if (!raw.trim()) {
        return { ok: true, migrated: false, reason: 'ไฟล์ JSON เดิมว่างเปล่า ไม่มีข้อมูลให้ย้าย เริ่มฐานข้อมูลใหม่' };
      }
      // ไฟล์ที่บันทึกจากเครื่องมือบางตัวติดอักขระ BOM หน้าสุดมาด้วย
      // ตัวอ่าน JSON ไม่รับอักขระนั้น ทั้งที่ข้อมูลข้างในดีครบ
      const rawJson = raw.replace(/^\uFEFF/, '');
      const hash = crypto.createHash('sha256').update(raw).digest('hex');
      const metaKey = `json_migration:${absPath}`;
      const existing = stmt.metaGet.get(metaKey);
      if (existing) {
        let prev = {};
        try { prev = JSON.parse(existing.value); } catch { prev = {}; }
        if (prev.broken && prev.hash === hash) {
          // ไฟล์เสียตัวเดิมที่รายงานไปแล้ว เปิดใช้ต่อเงียบ ๆ ไม่สำรองซ้ำ
          return {
            ok: false, migrated: false, broken: true, alreadyReported: true,
            brokenBackupPath: prev.brokenBackupPath || null,
            reason: `ไฟล์ JSON เกมการ์ดเดิมยังเสียอยู่ (${absPath}) เปิดใช้ฐานข้อมูลการ์ดต่อได้ แก้ไฟล์เดิมแล้วเริ่มระบบใหม่เพื่อย้ายผู้เล่นที่ยังขาด`
          };
        }
        if (!prev.broken) {
          return {
            ok: true, migrated: false, alreadyMigrated: true,
            changed: prev.hash !== hash, hash, previous: prev
          };
        }
        // เคยเสียแต่เนื้อหาเปลี่ยนแล้ว เจ้าของน่าจะแก้ไฟล์ ลองย้ายเข้าให้ใหม่
      }
      let parsed;
      try {
        parsed = JSON.parse(rawJson);
      } catch (err) {
        return brokenJson(`ไฟล์ JSON เกมการ์ดเดิมเสีย อ่านไม่ได้ (${absPath}): ${err.message}`, hash);
      }
      // null หรือ [] คือสถานะว่างที่โค้ดรุ่นก่อนเขียนไว้ตอนยังไม่มีผู้เล่น
      // ไม่มีข้อมูลให้ย้าย เปิดฐานใหม่ได้ ไฟล์เดิมไม่แตะต้อง
      if (parsed === null || (Array.isArray(parsed) && !parsed.length)) {
        return { ok: true, migrated: false, reason: 'ไฟล์ JSON เดิมเป็นสถานะว่าง ไม่มีข้อมูลให้ย้าย เริ่มฐานข้อมูลใหม่' };
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return brokenJson(`ไฟล์ JSON เกมการ์ดเดิมไม่ใช่ object (${absPath})`, hash);
      }
      const backupPath = `${absPath}.pre-sqlite.bak`;
      let backupCreated = false;
      let backupError = '';
      try {
        fs.copyFileSync(absPath, backupPath, fs.constants.COPYFILE_EXCL);
        backupCreated = true;
      } catch (err) {
        // สำรองไฟล์ไม่ได้ไม่ควรปิดระบบการ์ด ไฟล์ JSON เดิมยังอยู่ครบ
        // ไม่ได้แก้หรือลบ รายงานไว้ในผล migration ให้เห็นแทน
        if (err.code !== 'EEXIST') backupError = `${err.code || ''} ${err.message}`.trim();
      }
      const players = parsed.players && typeof parsed.players === 'object' ? parsed.players : {};
      const trades = parsed.trades && typeof parsed.trades === 'object' ? parsed.trades : {};
      const pulls = parsed.pulls && typeof parsed.pulls === 'object' ? parsed.pulls : {};
      const report = {
        ok: true, migrated: true, hash, backupPath, backupCreated, backupError,
        players: 0, playersSkipped: 0, collectionRows: 0, unknownCardRows: 0,
        wishlistRows: 0, claimedSetRows: 0, trades: 0, tradesSkipped: 0, pulls: 0
      };
      tx(() => {
        for (const [userId, rawState] of Object.entries(players)) {
          const id = uid(userId);
          if (!id) { report.playersSkipped += 1; continue; }
          const before = stmt.playerRow.get(id);
          if (before) { report.playersSkipped += 1; continue; }
          const state = normalizePlayerState(rawState);
          stmt.ensurePlayer.run(id);
          writePlayerRow(id, state, Date.now());
          // คอลเลกชัน/wishlist/ชุด: เก็บตามไฟล์เดิมทุกแถว รวม id นอกแคตตาล็อกปัจจุบัน
          const rawCollection = rawState?.collection && typeof rawState.collection === 'object'
            ? rawState.collection : {};
          for (const [cardId, n] of Object.entries(rawCollection)) {
            if (cleanCount(n) <= 0) continue;
            stmt.upsertCard.run(id, String(cardId), cleanCount(n));
            report.collectionRows += 1;
            if (!CARD_BY_ID[cardId]) report.unknownCardRows += 1;
          }
          const rawWishlist = Array.isArray(rawState?.wishlist) ? rawState.wishlist : [];
          [...new Set(rawWishlist.map(String))].forEach((cardId, i) => {
            stmt.insertWishlist.run(id, cardId, i);
            report.wishlistRows += 1;
          });
          const rawClaimed = Array.isArray(rawState?.claimedSets) ? rawState.claimedSets : [];
          for (const setId of new Set(rawClaimed.map(String))) {
            stmt.insertClaimed.run(id, setId);
            report.claimedSetRows += 1;
          }
          report.players += 1;
        }
        for (const [tradeId, offer] of Object.entries(trades)) {
          const valid = offer && typeof offer === 'object'
            && offer.fromId && offer.toId && String(offer.fromId) !== String(offer.toId)
            && offer.giveCardId && offer.wantCardId
            && ['pending', 'executed', 'cancelled', 'expired'].includes(offer.status)
            && offer.createdAt && offer.expiresAt;
          if (!valid) { report.tradesSkipped += 1; continue; }
          const inserted = db.prepare(`INSERT OR IGNORE INTO cat_trades
            (id, from_id, to_id, give_card_id, want_card_id, status, confirm_from, confirm_to, created_at, expires_at, executed_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
            String(offer.id || tradeId), String(offer.fromId), String(offer.toId),
            String(offer.giveCardId), String(offer.wantCardId), offer.status,
            offer.confirmations?.from ? 1 : 0, offer.confirmations?.to ? 1 : 0,
            String(offer.createdAt), String(offer.expiresAt), String(offer.executedAt || '')
          );
          if (inserted.changes > 0) report.trades += 1;
          else report.tradesSkipped += 1;
        }
        for (const [pullId, pull] of Object.entries(pulls)) {
          if (!pull || typeof pull !== 'object' || !pull.userId) continue;
          const inserted = db.prepare(`INSERT OR IGNORE INTO cat_pulls
            (id, user_id, card_ids_json, best_rarity, season_id, at) VALUES (?, ?, ?, ?, ?, ?)`).run(
            String(pullId), String(pull.userId),
            JSON.stringify(Array.isArray(pull.cardIds) ? pull.cardIds.map(String) : []),
            String(pull.bestRarity || ''), '',
            String(pull.at || new Date().toISOString())
          );
          if (inserted.changes > 0) report.pulls += 1;
        }
        stmt.metaSet.run(metaKey, JSON.stringify({
          hash, at: new Date().toISOString(),
          players: report.players, trades: report.trades, pulls: report.pulls
        }));
      });
      return report;
    }
  };

  // ไฟล์ชื่อฐานข้อมูลที่เนื้อในเป็น JSON ผู้เล่นเดิมถูกย้ายเก็บไว้ก่อนเปิด
  // ย้ายข้อมูลจากไฟล์สำรองนั้นเข้าก่อน แล้วค่อยไฟล์ JSON เดิมตามปกติ
  // ผู้เล่นที่มีแถวแล้วจะไม่ถูกเขียนทับทั้งสองรอบ
  if (openReport?.backupPath) {
    try {
      const recovered = store.migrateFromJson(openReport.backupPath);
      if (recovered.migrated) store.migrationReport = recovered;
    } catch {
      // เนื้อในไม่ใช่ JSON ข้อมูลผู้เล่น (เช่นหน้า error ของโฮสต์)
      // ไฟล์สำรองยังอยู่ครบให้เจ้าของตรวจเอง ฐานใหม่เปิดใช้ต่อได้เลย
      store.openReport = { ...openReport, recoveredPlayers: 0 };
    }
    if (store.migrationReport?.migrated) {
      store.openReport = { ...openReport, recoveredPlayers: store.migrationReport.players };
    } else if (store.openReport?.recoveredPlayers === undefined) {
      store.openReport = { ...openReport, recoveredPlayers: 0 };
    }
  }
  if (jsonPath) {
    const report = store.migrateFromJson(jsonPath);
    if (!store.migrationReport || report.migrated || report.broken) store.migrationReport = report;
  }
  return store;
}

// ทางลัดสำหรับสคริปต์ migration ครั้งเดียว: เปิด store, migrate, ปิด, คืนรายงาน
export function migrateCatCardsJsonToSqlite({ dbPath, jsonPath, busyTimeoutMs } = {}) {
  const store = createCatCardStore({ dbPath, busyTimeoutMs });
  try {
    return store.migrateFromJson(jsonPath);
  } finally {
    store.close();
  }
}
