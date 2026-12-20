// Meow Claw Cards — เกมการ์ดแมวต้นฉบับ (pure logic, ทดสอบได้ ไม่แตะ IO / Discord / เงินจริง)
// เหรียญเกม "เหรียญอุ้งเท้า" แยกขาดจากเงินจริงและ Wallet ร้านค้าโดยสิ้นเชิง:
// ไม่มีฟังก์ชันแลก/ถอน/โอนเหรียญเป็นเงินจริงในไฟล์นี้ และห้ามเพิ่มในชั้นบอท

export const RARITIES = [
  { id: 'common', label: 'ธรรมดา', rate: 60, color: 0x94a3b8, emoji: '⚪', points: 1 },
  { id: 'uncommon', label: 'ไม่ธรรมดา', rate: 25, color: 0x22c55e, emoji: '🟢', points: 3 },
  { id: 'rare', label: 'หายาก', rate: 10, color: 0x38bdf8, emoji: '🔵', points: 10 },
  { id: 'legendary', label: 'ตำนาน', rate: 4, color: 0xf59e0b, emoji: '🟠', points: 30 },
  { id: 'pink', label: 'แมวชมพูในตำนาน', rate: 1, color: 0xec4899, emoji: '🌸', points: 100 }
];
export const RARITY_BY_ID = Object.fromEntries(RARITIES.map(r => [r.id, r]));
const RARITY_RANK = Object.fromEntries(RARITIES.map((r, i) => [r.id, i]));

export const CAT_CARDS_CONFIG = Object.freeze({
  packCost: 60, // เหรียญอุ้งเท้าต่อซอง
  cardsPerPack: 3,
  dailyCoins: 180, // ฟรีรายวัน = เปิดได้ 3 ซองพอดี รับได้วันละครั้ง (เวลาไทย)
  pityLimit: 30, // เปิดการ์ดครบ 30 ใบโดยไม่ได้ระดับหายากขึ้นไป ใบที่ 30 การันตีหายากขึ้นไป
  wishlistMax: 10,
  tradeDailyLimit: 5, // เทรดสำเร็จสูงสุดต่อคนต่อวัน (กันปั๊มหลายบัญชี)
  tradeTtlMs: 15 * 60 * 1000,
  minAccountAgeDaysForDaily: 3, // บัญชี Discord ใหม่เกินไปรับเหรียญฟรีไม่ได้
  minAccountAgeDaysForTrade: 7 // บัญชีใหม่เกินไปเทรดไม่ได้ (กันบัญชีปั๊มโยนการ์ด)
});

// ชุดการ์ด (set) — เก็บครบรับโบนัสเหรียญอุ้งเท้าครั้งเดียวต่อชุด
export const CARD_SETS = [
  { id: 'garden', label: 'สวนหลังบ้าน', bonusCoins: 200 },
  { id: 'market', label: 'ตลาดเช้า', bonusCoins: 200 },
  { id: 'cafe', label: 'คาเฟ่เหมียว', bonusCoins: 250 },
  { id: 'sea', label: 'ชายทะเล', bonusCoins: 300 },
  { id: 'space', label: 'อวกาศเหมียว', bonusCoins: 400 },
  { id: 'season_hot', label: 'ซีซันหน้าร้อน', bonusCoins: 250 },
  { id: 'season_rainy', label: 'ซีซันหน้าฝน', bonusCoins: 250 },
  { id: 'season_cool', label: 'ซีซันหน้าหนาว', bonusCoins: 250 }
];
export const SET_BY_ID = Object.fromEntries(CARD_SETS.map(s => [s.id, s]));

// การ์ดต้นฉบับทั้งหมด ชื่อไทย คิดขึ้นเอง ไม่ใช้ตัวละครลิขสิทธิ์ใด ๆ
// season: null = ออกได้ตลอดปี, 'hot' | 'rainy' | 'cool' = ออกเฉพาะซีซันนั้น
const card = (id, name, rarity, set, season, flavor) => ({ id, name, rarity, set, season, flavor });

export const CAT_CARDS = [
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
  // ชุดคาเฟ่เหมียว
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
  return CAT_CARDS.filter(c => !c.season || c.season === seasonId);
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

// ---------- เหรียญอุ้งเท้า (ไม่ติดลบเด็ดขาด) ----------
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
    return { ok: false, reason: `เหรียญอุ้งเท้าไม่พอ (มี ${next.coins} ต้องใช้ ${value})`, state: next };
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
  if (!pool.length) pool = CAT_CARDS.filter(c => c.rarity === rarity);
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
