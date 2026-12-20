// Luma Drift Cards — การ์ดตัวละครต้นฉบับ เมืองลอยฟ้าเก็บแสงดาว
// ชุดแมวเดิมเก็บเป็นชุดพิเศษ ของสะสมผู้เล่นเดิมไม่หาย
// ส่วนบน: pure logic ทดสอบได้ ไม่แตะ IO / Discord / เงินจริง (API เดิมทั้งหมดคงไว้เหมือนเดิม)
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
  minAccountAgeDaysForTrade: 7 // บัญชีใหม่เกินไปเทรดไม่ได้ (กันบัญชีปั๊มโยนการ์ด)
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
  s.pity = Math.min(CAT_CARDS_CONFIG.pityLimit, cleanCount(raw.pity));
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
      reason: `บัญชี Discord ต้องมีอายุอย่างน้อย ${CAT_CARDS_CONFIG.minAccountAgeDaysForDaily} วันจึงจะรับเหรียญฟรีได้`,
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
  const isRarePlus = RARITY_RANK[rarity] >= RARITY_RANK.rare;
  return {
    card: cardDef,
    rarity,
    pityTriggered,
    nextPity: isRarePlus ? 0 : cleanCount(pity) + 1,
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
    pityRemaining: Math.max(0, CAT_CARDS_CONFIG.pityLimit - next.pity),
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
  if (!CARD_BY_ID[giveCardId] || !CARD_BY_ID[wantCardId]) return { ok: false, reason: 'ไม่พบการ์ดที่ระบุ' };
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

// ดำเนินการเทรดแบบ atomic ในเชิงตรรกะ: ตรวจทุกเงื่อนไขก่อนแตะสถานะใด ๆ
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
      return fail(`บัญชี Discord ของ${label}ต้องมีอายุอย่างน้อย ${CAT_CARDS_CONFIG.minAccountAgeDaysForTrade} วันจึงจะเทรดได้`);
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
    pityRemaining: Math.max(0, CAT_CARDS_CONFIG.pityLimit - s.pity),
    packsOpened: s.packsOpened,
    season,
    poolTotal: pool.length,
    ownedInPool,
    ...collectorScore(s),
    sets: computeSets(s.collection),
    wishlist: s.wishlist.map(id => CARD_BY_ID[id])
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
CREATE INDEX IF NOT EXISTS idx_cat_trades_party
  ON cat_trades(status, from_id, to_id);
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
CREATE INDEX IF NOT EXISTS idx_cat_coin_ledger_user ON cat_coin_ledger(user_id, id);
-- รางวัล LiveOps (battle pass / จบซีซัน / raid / UGC): มอบจริงใน store เดียวกับการ์ด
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
CREATE INDEX IF NOT EXISTS idx_cat_reward_grants_user ON cat_reward_grants(user_id, at);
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
`;

// createCatCardStore({ dbPath, jsonPath?, busyTimeoutMs? })
// - dbPath: ไฟล์ SQLite (หรือ ':memory:' สำหรับเทสต์) โฟลเดอร์จะถูกสร้างให้
// - jsonPath: ถ้าระบุและไฟล์ JSON เดิมมีอยู่ จะ migrate ให้อัตโนมัติครั้งเดียวตอนเปิด
//   (ไฟล์ JSON เดิมไม่ถูกแก้/ไม่ถูกลบ และสำรองเป็น <jsonPath>.pre-sqlite.bak ให้)
//   ถ้า JSON เสีย (parse ไม่ได้) จะ throw ทันที ไม่เริ่มจากศูนย์เงียบ ๆ ให้ข้อมูลหาย
// คืน store ที่มีเมธอดชื่อ/รูปผลลัพธ์ตรงกับ pure function เดิมให้มากที่สุด
// ทุกเมธอดเป็น synchronous (node:sqlite) ชั้นบอทเรียกใน async handler ได้เลย
export function createCatCardStore({ dbPath, jsonPath = null, busyTimeoutMs = 5000 } = {}) {
  if (!dbPath) throw new Error('createCatCardStore ต้องระบุ dbPath');
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  const busy = Math.max(0, Math.floor(Number(busyTimeoutMs) || 0));
  db.exec(`PRAGMA busy_timeout = ${busy};`);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec(SCHEMA_SQL);
  db.prepare('INSERT OR IGNORE INTO cat_meta (key, value) VALUES (?, ?)')
    .run('schema_version', String(CAT_CARDS_SCHEMA_VERSION));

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
      Math.min(CAT_CARDS_CONFIG.pityLimit, cleanCount(state.pity)),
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
  function adjustCollection(userId, cardId, delta) {
    const current = stmt.collectionCount.get(userId, cardId)?.count || 0;
    const next = current + delta;
    if (next < 0) throw new Error(`จำนวนการ์ดติดลบ: ${userId}/${cardId}`);
    if (next === 0) stmt.deleteCard.run(userId, cardId);
    else stmt.upsertCard.run(userId, cardId, next);
    return next;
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
    // เปิดให้ coordinator/เทสต์ตรวจ PRAGMA หรือทำ admin query ได้
    // โค้ดปกติควรใช้เมธอดด้านล่างเพื่อให้อยู่ใน transaction เสมอ
    db,
    dbPath,
    jsonPath,
    migrationReport: null,

    close() { db.close(); },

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
        return { ok: true, state: loadState(id) };
      });
    },

    // เปิดซอง: หักเหรียญ + สุ่ม + pity + โบนัสครบชุด + pull + สถิติซีซัน + ledger
    // อยู่ใน transaction เดียว พังกลางทาง = rollback ทั้งหมด เหรียญไม่หาย การ์ดไม่ซ้ำ
    // ผลลัพธ์รูปเดียวกับ openPack เดิม เพิ่ม pullId (ระบุเองได้เพื่อกันกดซ้ำ/idempotency:
    // pullId ซ้ำจะ rollback และคืน ok:false โดยยอดและการ์ดไม่เปลี่ยน)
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
          const drawnCounts = {};
          for (const c of result.cards) drawnCounts[c.id] = (drawnCounts[c.id] || 0) + 1;
          for (const [cardId, n] of Object.entries(drawnCounts)) adjustCollection(id, cardId, n);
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

    // มอบรางวัล LiveOps จริงครั้งเดียว: เหรียญ + การ์ด + ฉายา + ตรา/เหรียญรางวัล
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

    // โอนเหรียญแสงดาวระหว่างบัญชีใน transaction เดียว: หัก+เพิ่ม+ledger สองบรรทัด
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
        adjustCollection(offer.fromId, offer.giveCardId, -1);
        adjustCollection(offer.fromId, offer.wantCardId, +1);
        adjustCollection(offer.toId, offer.wantCardId, -1);
        adjustCollection(offer.toId, offer.giveCardId, +1);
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
    // - JSON เสีย parse ไม่ได้ = throw ไม่เริ่มจากศูนย์เงียบ ๆ
    migrateFromJson(targetJsonPath = jsonPath) {
      if (!targetJsonPath) return { ok: false, migrated: false, reason: 'ไม่ได้ระบุ jsonPath' };
      const absPath = path.resolve(targetJsonPath);
      if (!fs.existsSync(absPath)) {
        return { ok: true, migrated: false, reason: 'ไม่พบไฟล์ JSON เดิม เริ่มฐานข้อมูลใหม่' };
      }
      const raw = fs.readFileSync(absPath, 'utf8');
      const hash = crypto.createHash('sha256').update(raw).digest('hex');
      const metaKey = `json_migration:${absPath}`;
      const existing = stmt.metaGet.get(metaKey);
      if (existing) {
        let prev = {};
        try { prev = JSON.parse(existing.value); } catch { prev = {}; }
        return {
          ok: true, migrated: false, alreadyMigrated: true,
          changed: prev.hash !== hash, hash, previous: prev
        };
      }
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        throw new Error(`ไฟล์ JSON เกมการ์ดเดิมเสีย อ่านไม่ได้ (${absPath}): ${err.message}`);
      }
      if (!parsed || typeof parsed !== 'object') {
        throw new Error(`ไฟล์ JSON เกมการ์ดเดิมไม่ใช่ object (${absPath})`);
      }
      const backupPath = `${absPath}.pre-sqlite.bak`;
      let backupCreated = false;
      try {
        fs.copyFileSync(absPath, backupPath, fs.constants.COPYFILE_EXCL);
        backupCreated = true;
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
      }
      const players = parsed.players && typeof parsed.players === 'object' ? parsed.players : {};
      const trades = parsed.trades && typeof parsed.trades === 'object' ? parsed.trades : {};
      const pulls = parsed.pulls && typeof parsed.pulls === 'object' ? parsed.pulls : {};
      const report = {
        ok: true, migrated: true, hash, backupPath, backupCreated,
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

  if (jsonPath) store.migrationReport = store.migrateFromJson(jsonPath);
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
