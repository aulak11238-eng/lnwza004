// Luma Drift Cards — กิจกรรมต่อเนื่อง: ซีซัน / บัตรผ่านซีซัน / ตีบอสเซิร์ฟเวอร์ / ประกวดผลงานสมาชิก / Discord Activity
// Pure logic ทั้งไฟล์: ไม่แตะ IO / Discord / เงินจริง / ไม่มีการสุ่มใด ๆ (ไม่มี Math.random)
// ทุกอย่าง ผลคงที่ทุกครั้ง: รางวัลทุกขั้นระบุชัดล่วงหน้า ไม่ขายสุ่ม ไม่ใช่ loot box ไม่พนัน
// เหรียญแสงดาวเป็นเหรียญเกมล้วน แยกขาดจากเงินจริง/Wallet ร้านค้า ถอน/แลกเงินจริงไม่ได้
// ใช้ lib/catCards.js แบบอ่านอย่างเดียว (แคตตาล็อกการ์ด/ค่าคงที่เศรษฐกิจเดิม) ไม่แก้ไฟล์นั้น
import {
  CARD_BY_ID, CARD_FRAMES, CAT_CARDS, CAT_CARDS_CONFIG, CONDITION_BY_ID,
  RARITY_BY_ID, bangkokDateKey
} from './catCards.js';

const DAY_MS = 86400000;
const cleanCount = v => Math.max(0, Math.floor(Number(v) || 0));
const clone = v => JSON.parse(JSON.stringify(v ?? null));
const uid = v => String(v ?? '').trim();
const iso = ms => new Date(ms).toISOString();

// ============================================================
// 1) Season 6–8 สัปดาห์ (เลือก 7 สัปดาห์คงที่ เริ่มวันจันทร์เวลาไทย)
// ============================================================
export const SEASON_LENGTH_WEEKS = 7; // ต้องอยู่ในช่วง 6–8 ตาม roadmap
export const SEASON_LENGTH_MS = SEASON_LENGTH_WEEKS * 7 * DAY_MS;
// จุดยึด: จันทร์ 2026-01-05 00:00 เวลาไทย = 2026-01-04T17:00:00Z
export const SEASON_EPOCH_MS = Date.parse('2026-01-04T17:00:00.000Z');

// ธีมต้นฉบับหมุนตามลำดับซีซัน (ผลคงที่ทุกครั้ง) ไม่มี IP/ตัวละครลิขสิทธิ์/K-pop
export const SEASON_THEMES = Object.freeze([
  { id: 'luma_dawn', label: 'แสงแรกเหนือเมืองลอยฟ้า', desc: 'พราวเก็บแสงแรกของซีซันใส่ขวดแก้ว' },
  { id: 'cloud_port', label: 'ท่าเรือเมฆคึกคัก', desc: 'เรือเมฆทุกลำกางใบรับลมพร้อมกัน' },
  { id: 'star_bell', label: 'ระฆังดาวเที่ยงคืน', desc: 'เสียงระฆังพาแสงไปทุกหลังคา' },
  { id: 'aurora_forest', label: 'ป่าแสงเหนือ', desc: 'ต้นแสงออกดอกพร้อมกันทั้งป่า' },
  { id: 'rain_stars', label: 'ฝนดาวตก', desc: 'จดหมายดาวตกมาถึงก่อนแสงดับ' },
  { id: 'pink_sky', label: 'ฟ้าชมพูเหนือเมือง', desc: 'แสงชมพูรวมกันในขวดเดียว' },
  { id: 'drift_festival', label: 'เทศกาลโคมลอยฟ้า', desc: 'โคมทุกดวงลอยขึ้นพร้อมเสียงระฆัง' }
]);

export function isValidSeasonLengthWeeks(weeks) {
  return Number.isInteger(weeks) && weeks >= 6 && weeks <= 8;
}

export function getSeasonByIndex(index) {
  const i = Math.max(0, Math.floor(Number(index) || 0));
  const startsAtMs = SEASON_EPOCH_MS + i * SEASON_LENGTH_MS;
  const endsAtMs = startsAtMs + SEASON_LENGTH_MS;
  const theme = SEASON_THEMES[i % SEASON_THEMES.length];
  return {
    id: `S${i + 1}`,
    index: i,
    themeId: theme.id,
    themeLabel: theme.label,
    themeDesc: theme.desc,
    lengthWeeks: SEASON_LENGTH_WEEKS,
    startsAtMs,
    endsAtMs,
    startsAtIso: iso(startsAtMs),
    endsAtIso: iso(endsAtMs)
  };
}

/** ซีซันปัจจุบัน ณ เวลา nowMs + ความคืบหน้า (สัปดาห์ที่เท่าไร เหลือเท่าไร) */
export function getCurrentSeason(nowMs = Date.now()) {
  const now = Number(nowMs) || Date.now();
  const index = Math.max(0, Math.floor((now - SEASON_EPOCH_MS) / SEASON_LENGTH_MS));
  const season = getSeasonByIndex(index);
  const elapsedMs = Math.max(0, now - season.startsAtMs);
  return {
    ...season,
    status: now >= season.endsAtMs ? 'ended' : 'active',
    weekOfSeason: Math.min(SEASON_LENGTH_WEEKS, Math.floor(elapsedMs / (7 * DAY_MS)) + 1),
    remainingMs: Math.max(0, season.endsAtMs - now),
    progressRatio: Math.min(1, elapsedMs / SEASON_LENGTH_MS)
  };
}

// รางวัลจบซีซัน: ตารางคงที่ตามเลเวล pass สูงสุดที่ทำได้ รู้ผลล่วงหน้า ไม่สุ่ม
export const SEASON_END_REWARDS = Object.freeze([
  { minPassLevel: 30, coins: 600, title: 'ตำนานแสงดาวประจำซีซัน', badge: '🏆' },
  { minPassLevel: 20, coins: 400, title: 'นักสะสมตัวจริงประจำซีซัน', badge: '🥇' },
  { minPassLevel: 10, coins: 250, title: 'เพื่อนร่วมเมืองลอยฟ้าประจำซีซัน', badge: '🥈' },
  { minPassLevel: 5, coins: 120, title: 'ผู้ร่วมซีซัน', badge: '🥉' },
  { minPassLevel: 1, coins: 40, title: null, badge: '🐾' }
]);

export function seasonEndReward(passLevel) {
  const level = cleanCount(passLevel);
  const row = SEASON_END_REWARDS.find(r => level >= r.minPassLevel) || SEASON_END_REWARDS.at(-1);
  return { ...row, passLevel: level };
}

/**
 * เคลมรางวัลจบซีซัน (ทำซ้ำได้ไม่ซ้ำซ้อน ต่อซีซันต่อคน)
 * claimedSeasonIds: array ของ season id ที่เคยเคลมแล้ว (ชั้นเก็บข้อมูลเป็นคนถือ)
 */
export function claimSeasonEndReward({ seasonId, passLevel, claimedSeasonIds = [], nowMs = Date.now() } = {}) {
  const sid = uid(seasonId);
  if (!sid) return { ok: false, reason: 'ไม่ระบุซีซัน' };
  const season = getSeasonByIndex(Number(sid.replace(/^S/, '')) - 1);
  if (season.id !== sid) return { ok: false, reason: 'รหัสซีซันไม่ถูกต้อง' };
  if (Number(nowMs) < season.endsAtMs) {
    return { ok: false, reason: `ซีซัน ${sid} ยังไม่จบ (จบ ${season.endsAtIso})` };
  }
  if ((claimedSeasonIds || []).includes(sid)) {
    return { ok: false, reason: `เคลมรางวัลจบซีซัน ${sid} ไปแล้ว`, alreadyClaimed: true };
  }
  return {
    ok: true,
    seasonId: sid,
    reward: seasonEndReward(passLevel),
    claimedSeasonIds: [...(claimedSeasonIds || []), sid]
  };
}

// ============================================================
// 2) บัตรผ่านซีซัน ฟรี/พรีเมียม แบบ ผลคงที่ทุกครั้ง
//    - เลเวลจาก XP เควสเท่านั้น ไม่มีขายเลเวล ไม่มีสุ่มรางวัล
//    - พรีเมียม = สิทธิ์ ที่ซื้อผ่านร้านเดิม (เนื้อหารางวัลรู้ครบก่อนซื้อ)
//      ไฟล์นี้ไม่รับเงินเอง แค่บันทึกสิทธิ์ที่ระบบร้านยืนยันแล้ว
// ============================================================
export const PASS_MAX_LEVEL = 30;
export const PASS_XP_PER_LEVEL = 100;

// เควส XP: ค่าคงที่ + เพดานต่อช่วงเวลา (กันฟาร์ม/บัญชีปั๊ม)
export const PASS_QUESTS = Object.freeze({
  checkin:     { id: 'checkin',     label: 'เช็กอินประจำวัน',        xp: 20, cap: 1,  period: 'day' },
  daily_claim: { id: 'daily_claim', label: 'รับเหรียญแสงดาวรายวัน', xp: 10, cap: 1,  period: 'day' },
  pack_open:   { id: 'pack_open',   label: 'เปิดซองการ์ดลูมาดริฟต์',        xp: 15, cap: 10, period: 'day' },
  raid_hit:    { id: 'raid_hit',    label: 'ตีบอส ตีบอสเซิร์ฟเวอร์',       xp: 25, cap: 3,  period: 'day' },
  ugc_vote:    { id: 'ugc_vote',    label: 'โหวตผลงาน UGC',          xp: 10, cap: 5,  period: 'day' },
  trade_done:  { id: 'trade_done',  label: 'เทรดการ์ดสำเร็จ',         xp: 30, cap: 5,  period: 'day' },
  drop_claim:  { id: 'drop_claim',  label: 'เลือกการ์ดจากดรอปหนึ่งจากสาม', xp: 15, cap: 10, period: 'day' },
  dismantle:   { id: 'dismantle',   label: 'ย่อยการ์ดใบซ้ำ',          xp: 5,  cap: 10, period: 'day' },
  battle_done: { id: 'battle_done', label: 'จบห้องต่อสู้การ์ด',       xp: 20, cap: 3,  period: 'day' },
  ugc_submit:  { id: 'ugc_submit',  label: 'ส่งการ์ดต้นฉบับเข้าประกวด', xp: 40, cap: 1, period: 'week' }
});

const PASS_CARD_REWARDS = {
  free:    { 10: 'luma_thian', 20: 'bell_sai', 30: 'drift_sun' },
  premium: { 5: 'port_maliwan', 15: 'luma_nara', 25: 'port_storm', 30: 'aurora_king' }
};
const PASS_TITLES = {
  free:    { 5: 'มือใหม่หัดสะสม', 15: 'เพื่อนร่วมเมืองลอยฟ้า', 30: 'ผู้เก็บแสงขั้นสูง' },
  premium: { 10: 'แขกพิเศษหอระฆังดาว', 20: 'กัปตันเรือเมฆทอง', 30: 'ตำนานระฆังเที่ยงคืน' }
};
const PASS_BADGES = {
  free:    { 1: '🐾', 15: '🌿', 30: '👑' },
  premium: { 1: '✨', 15: '💎', 30: '🌸' }
};

function buildPassRewards() {
  const rows = [];
  for (let level = 1; level <= PASS_MAX_LEVEL; level++) {
    const mk = track => {
      const reward = { coins: track === 'premium' ? 60 + level * 4 : 30 + level * 2 };
      const cardId = PASS_CARD_REWARDS[track][level];
      if (cardId) { reward.cardId = cardId; reward.cardName = CARD_BY_ID[cardId].name; }
      if (PASS_TITLES[track][level]) reward.title = PASS_TITLES[track][level];
      if (PASS_BADGES[track][level]) reward.badge = PASS_BADGES[track][level];
      return Object.freeze(reward);
    };
    rows.push(Object.freeze({
      level,
      xpRequired: (level - 1) * PASS_XP_PER_LEVEL,
      free: mk('free'),
      premium: mk('premium')
    }));
  }
  return Object.freeze(rows);
}
// ตารางรางวัลครบทุกขั้น เปิดเผยล่วงหน้าได้ทั้งหมด (ใช้แสดงใน UI/Activity)
export const PASS_REWARDS = buildPassRewards();

export function passLevelFromXp(xp) {
  return Math.min(PASS_MAX_LEVEL, Math.floor(cleanCount(xp) / PASS_XP_PER_LEVEL) + 1);
}

export function describeReward(reward = {}) {
  const parts = [];
  if (reward.coins) parts.push(`🪙 ${reward.coins} เหรียญแสงดาว`);
  if (reward.cardId) parts.push(`🃏 การ์ด「${reward.cardName || CARD_BY_ID[reward.cardId]?.name || reward.cardId}」`);
  if (reward.title) parts.push(`🎖️ ฉายา「${reward.title}」`);
  if (reward.badge) parts.push(`${reward.badge} ตราประจำตัว`);
  return parts.join(' + ') || '—';
}

export function createPassState(seasonId) {
  return {
    seasonId: uid(seasonId),
    xp: 0,
    premium: false,
    premiumEntitlementId: '',
    claimedFreeLevels: [],
    claimedPremiumLevels: [],
    questCounts: {}, // `${questId}:${periodKey}` -> จำนวนครั้งที่ได้ XP แล้ว
    updatedAt: ''
  };
}

export function normalizePassState(raw, seasonId) {
  const s = createPassState(seasonId || raw?.seasonId || '');
  if (!raw || typeof raw !== 'object') return s;
  // ข้ามซีซัน = เริ่ม pass ใหม่ (XP/รางวัลไม่ยกข้ามซีซัน ประกาศชัดในเอกสาร)
  if (seasonId && uid(raw.seasonId) !== uid(seasonId)) return s;
  s.xp = cleanCount(raw.xp);
  s.premium = raw.premium === true;
  s.premiumEntitlementId = uid(raw.premiumEntitlementId);
  const levels = v => [...new Set((Array.isArray(v) ? v : []).map(cleanCount)
    .filter(n => n >= 1 && n <= PASS_MAX_LEVEL))].sort((a, b) => a - b);
  s.claimedFreeLevels = levels(raw.claimedFreeLevels);
  s.claimedPremiumLevels = levels(raw.claimedPremiumLevels);
  if (raw.questCounts && typeof raw.questCounts === 'object') {
    for (const [k, n] of Object.entries(raw.questCounts)) {
      if (cleanCount(n) > 0) s.questCounts[String(k).slice(0, 80)] = cleanCount(n);
    }
  }
  s.updatedAt = String(raw.updatedAt || '');
  return s;
}

function questPeriodKey(quest, nowMs) {
  if (quest.period === 'week') {
    // สัปดาห์อิงวันจันทร์เวลาไทย ใช้วันที่ของวันจันทร์เป็นคีย์
    const BKK = 7 * 3600000;
    const shifted = new Date(nowMs + BKK);
    const diffToMonday = shifted.getUTCDay() === 0 ? -6 : 1 - shifted.getUTCDay();
    return `w:${bangkokDateKey(nowMs + diffToMonday * DAY_MS)}`;
  }
  return `d:${bangkokDateKey(nowMs)}`;
}

/** ให้ XP จากเควสตามตารางคงที่ เกินเพดานช่วงเวลาแล้วไม่ได้ XP เพิ่ม */
export function grantQuestXp(rawState, questId, { nowMs = Date.now() } = {}) {
  const quest = PASS_QUESTS[questId];
  const state = normalizePassState(clone(rawState), rawState?.seasonId);
  if (!quest) return { ok: false, reason: `ไม่รู้จักเควส ${questId}`, state };
  const key = `${quest.id}:${questPeriodKey(quest, nowMs)}`;
  const used = cleanCount(state.questCounts[key]);
  if (used >= quest.cap) {
    return { ok: false, reason: `เควส「${quest.label}」ครบเพดาน${quest.period === 'week' ? 'สัปดาห์' : 'วัน'}นี้แล้ว (${quest.cap} ครั้ง)`, state, capped: true };
  }
  const levelBefore = passLevelFromXp(state.xp);
  state.questCounts[key] = used + 1;
  state.xp += quest.xp;
  state.updatedAt = iso(nowMs);
  const levelAfter = passLevelFromXp(state.xp);
  return {
    ok: true, state, quest, xpGained: quest.xp,
    levelBefore, levelAfter, leveledUp: levelAfter > levelBefore
  };
}

/** เปิดสิทธิ์พรีเมียมจาก สิทธิ์ ที่ร้านยืนยันแล้ว (ทำซ้ำได้ไม่ซ้ำซ้อน ไม่รับเงินในไฟล์นี้) */
export function unlockPremium(rawState, { entitlementId } = {}) {
  const state = normalizePassState(clone(rawState), rawState?.seasonId);
  const id = uid(entitlementId);
  if (!id) return { ok: false, reason: 'ต้องซื้อพรีเมียมจากร้านก่อน ถึงจะเปิดใช้ได้', state };
  if (state.premium) {
    return { ok: true, state, alreadyUnlocked: true };
  }
  state.premium = true;
  state.premiumEntitlementId = id;
  return { ok: true, state, alreadyUnlocked: false };
}

/**
 * เคลมรางวัล pass ทุกขั้นที่ถึงเลเวลแล้วและยังไม่เคยเคลม
 * พรีเมียมซื้อทีหลังเคลมย้อนหลังได้ครบ (เนื้อหารู้ล่วงหน้า ไม่ใช่สุ่ม)
 */
export function claimPassRewards(rawState, { nowMs = Date.now() } = {}) {
  const state = normalizePassState(clone(rawState), rawState?.seasonId);
  const level = passLevelFromXp(state.xp);
  const granted = [];
  for (const row of PASS_REWARDS) {
    if (row.level > level) break;
    if (!state.claimedFreeLevels.includes(row.level)) {
      state.claimedFreeLevels.push(row.level);
      granted.push({ track: 'free', level: row.level, reward: { ...row.free } });
    }
    if (state.premium && !state.claimedPremiumLevels.includes(row.level)) {
      state.claimedPremiumLevels.push(row.level);
      granted.push({ track: 'premium', level: row.level, reward: { ...row.premium } });
    }
  }
  state.claimedFreeLevels.sort((a, b) => a - b);
  state.claimedPremiumLevels.sort((a, b) => a - b);
  state.updatedAt = iso(nowMs);
  const totalCoins = granted.reduce((sum, g) => sum + cleanCount(g.reward.coins), 0);
  return { ok: true, state, level, granted, totalCoins };
}

export function passSummary(rawState) {
  const state = normalizePassState(clone(rawState), rawState?.seasonId);
  const level = passLevelFromXp(state.xp);
  const next = PASS_REWARDS.find(r => r.level === level + 1) || null;
  return {
    seasonId: state.seasonId,
    xp: state.xp,
    level,
    maxLevel: PASS_MAX_LEVEL,
    premium: state.premium,
    xpToNextLevel: next ? next.xpRequired - state.xp : 0,
    claimedFreeLevels: state.claimedFreeLevels,
    claimedPremiumLevels: state.claimedPremiumLevels,
    unclaimedFree: PASS_REWARDS.filter(r => r.level <= level && !state.claimedFreeLevels.includes(r.level)).length,
    unclaimedPremium: state.premium
      ? PASS_REWARDS.filter(r => r.level <= level && !state.claimedPremiumLevels.includes(r.level)).length
      : 0
  };
}

// ============================================================
// 3) ตีบอสเซิร์ฟเวอร์ แบบ async: บอสประจำเซิร์ฟเวอร์ HP รวม
//    สมาชิกตีคนละเวลาได้ คูลดาวน์ + เพดานรายวัน + อายุบัญชีขั้นต่ำ
//    รางวัลแบ่งตามส่วนร่วมแบบ ผลคงที่ทุกครั้ง ปิดเมื่อ HP หมด/หมดเวลา
// ============================================================
export const RAID_CONFIG = Object.freeze({
  durationDays: 7,
  cooldownMs: 4 * 3600000, // ตีได้ทุก 4 ชม.
  maxHitsPerDay: 3, // เพดานรายวันต่อคน (กันฟาร์มหลายบัญชี)
  minAccountAgeDays: 7, // บัญชีใหม่เกินไปตีไม่ได้
  baseDamage: 40,
  maxPowerBonus: 160, // ดาเมจต่อครั้งสูงสุด = 40 + 160 = 200
  rewardPoolCoins: 3000, // กองรางวัลเหรียญแสงดาวเมื่อชนะ
  timeoutPoolRatio: 0.4, // หมดเวลาแต่ไม่ชนะ ได้ 40% ของกอง
  maxRewardPerUser: 600, // เพดานรางวัลต่อคน กันบัญชีเดียวดูดกอง
  minParticipationCoins: 30 // ผู้ร่วมตีทุกคนได้อย่างน้อยเท่านี้เมื่อชนะ
});

export const RAID_BOSSES = Object.freeze([
  { id: 'market_rat_king', label: 'ราชาหนูท่อตลาดเช้า', emoji: '🐀', maxHp: 5000 },
  { id: 'rooftop_crow', label: 'อีกายักษ์บนหลังคา', emoji: '🐦‍⬛', maxHp: 8000 },
  { id: 'canal_catfish', label: 'ปลาดุกยักษ์ในคลอง', emoji: '🐟', maxHp: 12000 }
]);
export const RAID_BOSS_BY_ID = Object.fromEntries(RAID_BOSSES.map(b => [b.id, b]));

/** พลังตีจากคอลเลกชันการ์ด (อ่านอย่างเดียวจาก catCards) สูตรคงที่ มีเพดาน */
export function computeRaidPower(collection = {}) {
  let score = 0;
  for (const [cardId, count] of Object.entries(collection || {})) {
    const card = CARD_BY_ID[cardId];
    if (!card) continue;
    const points = RARITY_BY_ID[card.rarity]?.points || 1;
    score += points * Math.min(cleanCount(count), 3); // นับใบซ้ำสูงสุด 3 ใบ/แบบ
  }
  return Math.min(RAID_CONFIG.maxPowerBonus, Math.floor(Math.sqrt(score) * 5));
}

export function createRaid({ id, guildId, seasonId, bossId, nowMs = Date.now() } = {}) {
  const boss = RAID_BOSS_BY_ID[bossId] || RAID_BOSSES[0];
  if (!uid(id) || !uid(guildId)) return { ok: false, reason: 'ต้องใส่รหัส raid และเซิร์ฟเวอร์' };
  return {
    ok: true,
    raid: {
      id: uid(id),
      guildId: uid(guildId),
      seasonId: uid(seasonId),
      bossId: boss.id,
      bossLabel: boss.label,
      maxHp: boss.maxHp,
      hp: boss.maxHp,
      status: 'active', // active | defeated | expired
      startedAt: iso(nowMs),
      endsAt: iso(nowMs + RAID_CONFIG.durationDays * DAY_MS),
      contributions: {}, // userId -> { damage, hits, lastHitAt, hitDayKey, hitsToday }
      rewardsIssued: false,
      finishedAt: ''
    }
  };
}

/** เซิร์ฟเวอร์หนึ่งมี raid ที่กำลังเปิดอยู่ได้ทีละตัว */
export function canStartRaid(existingRaids = [], guildId, nowMs = Date.now()) {
  const active = (existingRaids || []).find(r =>
    r && r.guildId === uid(guildId) && r.status === 'active' && Date.parse(r.endsAt) > nowMs);
  return active
    ? { ok: false, reason: `เซิร์ฟเวอร์นี้มีบอส ${active.bossLabel} กำลังเปิดอยู่ (จบ ${active.endsAt})`, activeRaidId: active.id }
    : { ok: true };
}

const accountAgeDays = (createdAtMs, nowMs) =>
  Number.isFinite(Number(createdAtMs)) && Number(createdAtMs) > 0
    ? Math.floor((nowMs - Number(createdAtMs)) / DAY_MS)
    : null;

/**
 * ตีบอสหนึ่งครั้ง (async: ไม่ต้องออนไลน์พร้อมกัน)
 * กันบัญชีซ้ำเชิงพฤติกรรม: อายุบัญชีขั้นต่ำ + คูลดาวน์ + เพดานรายวัน + เพดานดาเมจ/รางวัล
 * (ตรวจจับบัญชีสำรองตัวจริงต้องใช้สัญญาณฝั่ง Discord เพิ่ม ดูเอกสาร)
 */
export function attackRaid(rawRaid, { userId, accountCreatedAtMs = null, collection = {}, nowMs = Date.now() } = {}) {
  const raid = clone(rawRaid);
  const id = uid(userId);
  if (!raid || !id) return { ok: false, reason: 'ข้อมูล raid/ผู้เล่นไม่ครบ', raid };
  if (raid.status !== 'active') return { ok: false, reason: `raid นี้ปิดแล้ว (${raid.status})`, raid };
  if (nowMs >= Date.parse(raid.endsAt)) {
    raid.status = 'expired';
    raid.finishedAt = iso(nowMs);
    return { ok: false, reason: 'หมดเวลา raid แล้ว', raid, expired: true };
  }
  const age = accountAgeDays(accountCreatedAtMs, nowMs);
  if (age !== null && age < RAID_CONFIG.minAccountAgeDays) {
    return { ok: false, reason: `บัญชี Discord ต้องอายุอย่างน้อย ${RAID_CONFIG.minAccountAgeDays} วันจึงตีบอสได้ (กันบัญชีปั๊ม)`, raid };
  }
  const dayKey = bangkokDateKey(nowMs);
  const mine = raid.contributions[id] || { damage: 0, hits: 0, lastHitAt: '', hitDayKey: '', hitsToday: 0 };
  if (mine.hitDayKey !== dayKey) { mine.hitDayKey = dayKey; mine.hitsToday = 0; }
  if (mine.hitsToday >= RAID_CONFIG.maxHitsPerDay) {
    return { ok: false, reason: `วันนี้ตีครบ ${RAID_CONFIG.maxHitsPerDay} ครั้งแล้ว พรุ่งนี้มาใหม่นะ`, raid };
  }
  const lastHitMs = Date.parse(mine.lastHitAt || '');
  if (Number.isFinite(lastHitMs) && nowMs - lastHitMs < RAID_CONFIG.cooldownMs) {
    const waitMin = Math.ceil((RAID_CONFIG.cooldownMs - (nowMs - lastHitMs)) / 60000);
    return { ok: false, reason: `แสงดาวพักอยู่ อีก ${waitMin} นาทีตีต่อได้`, raid, cooldownRemainingMs: RAID_CONFIG.cooldownMs - (nowMs - lastHitMs) };
  }
  const power = computeRaidPower(collection);
  const damage = Math.min(raid.hp, RAID_CONFIG.baseDamage + power);
  raid.hp -= damage;
  mine.damage += damage;
  mine.hits += 1;
  mine.hitsToday += 1;
  mine.lastHitAt = iso(nowMs);
  raid.contributions[id] = mine;
  let defeated = false;
  if (raid.hp <= 0) {
    raid.hp = 0;
    raid.status = 'defeated';
    raid.finishedAt = iso(nowMs);
    defeated = true;
  }
  return { ok: true, raid, damage, power, hpRemaining: raid.hp, defeated };
}

/**
 * ปิด raid + คำนวณรางวัลตามส่วนร่วม (เรียกซ้ำได้ ไม่จ่ายซ้ำ: rewardsIssued)
 * ชนะ: กองเต็ม / หมดเวลา: กอง 40% — แบ่งตามสัดส่วนดาเมจ มีพื้นขั้นต่ำและเพดานต่อคน
 */
export function finalizeRaid(rawRaid, { nowMs = Date.now() } = {}) {
  const raid = clone(rawRaid);
  if (!raid) return { ok: false, reason: 'ไม่พบ raid' };
  if (raid.rewardsIssued) return { ok: false, reason: 'raid นี้แจกรางวัลไปแล้ว', raid, alreadyIssued: true };
  if (raid.status === 'active' && nowMs >= Date.parse(raid.endsAt)) {
    raid.status = 'expired';
    raid.finishedAt = iso(nowMs);
  }
  if (raid.status === 'active') {
    return { ok: false, reason: 'raid ยังไม่จบ (HP ยังเหลือและยังไม่หมดเวลา)', raid };
  }
  const entries = Object.entries(raid.contributions || {})
    .map(([userId, c]) => ({ userId, damage: cleanCount(c.damage), hits: cleanCount(c.hits) }))
    .filter(e => e.damage > 0)
    .sort((a, b) => b.damage - a.damage || a.userId.localeCompare(b.userId));
  const totalDamage = entries.reduce((s, e) => s + e.damage, 0);
  const pool = raid.status === 'defeated'
    ? RAID_CONFIG.rewardPoolCoins
    : Math.floor(RAID_CONFIG.rewardPoolCoins * RAID_CONFIG.timeoutPoolRatio);
  const rewards = entries.map(e => {
    const share = totalDamage > 0 ? Math.floor(pool * e.damage / totalDamage) : 0;
    const floorCoins = raid.status === 'defeated' ? RAID_CONFIG.minParticipationCoins : 0;
    return {
      userId: e.userId,
      damage: e.damage,
      hits: e.hits,
      coins: Math.min(RAID_CONFIG.maxRewardPerUser, Math.max(floorCoins, share))
    };
  });
  raid.rewardsIssued = true;
  return { ok: true, raid, status: raid.status, poolCoins: pool, totalDamage, rewards };
}

export function raidSummary(rawRaid, nowMs = Date.now()) {
  const raid = clone(rawRaid);
  if (!raid) return null;
  const contributors = Object.entries(raid.contributions || {})
    .map(([userId, c]) => ({ userId, damage: cleanCount(c.damage), hits: cleanCount(c.hits) }))
    .sort((a, b) => b.damage - a.damage || a.userId.localeCompare(b.userId));
  return {
    id: raid.id,
    guildId: raid.guildId,
    seasonId: raid.seasonId,
    bossId: raid.bossId,
    bossLabel: raid.bossLabel,
    status: raid.status === 'active' && nowMs >= Date.parse(raid.endsAt) ? 'expired' : raid.status,
    hp: raid.hp,
    maxHp: raid.maxHp,
    hpRatio: raid.maxHp > 0 ? raid.hp / raid.maxHp : 0,
    endsAt: raid.endsAt,
    participantCount: contributors.length,
    topContributors: contributors.slice(0, 10)
  };
}

// ============================================================
// 4) ประกวดผลงานสมาชิก: การ์ดต้นฉบับของผู้เล่น
//    ส่ง → ตรวจคำเบื้องต้น → รออนุมัติแอดมิน → เผยแพร่/โหวต → จัดอันดับคงที่
//    ห้าม K-pop/IP ไม่มีสิทธิ์/สายเทา — ตัวตรวจเป็นแค่ด่านแรก แอดมินตัดสินสุดท้าย
// ============================================================
export const UGC_CONFIG = Object.freeze({
  titleMaxLen: 60,
  descMaxLen: 300,
  maxEntriesPerUser: 1, // ต่อประกวดหนึ่งรอบ
  maxVotesPerVoter: 5, // โหวตได้สูงสุด 5 ผลงานต่อรอบ โหวตผลงานเดิมซ้ำไม่ได้
  minAccountAgeDaysToVote: 3,
  minAccountAgeDaysToSubmit: 7,
  winnerRewards: Object.freeze([ // รางวัลคงที่ตามอันดับ ไม่จับสลาก
    { rank: 1, coins: 500, title: 'ศิลปินแสงดาวอันดับ 1' },
    { rank: 2, coins: 300, title: 'ศิลปินแสงดาวอันดับ 2' },
    { rank: 3, coins: 200, title: 'ศิลปินแสงดาวอันดับ 3' }
  ])
});

// คำต้องสงสัยแยกหมวด: hard = อนุมัติไม่ได้เลย / review = แอดมินต้องตรวจต้นฉบับก่อนอนุมัติ
export const UGC_FLAG_TERMS = Object.freeze({
  kpop: { severity: 'review', label: 'เข้าข่าย K-pop/ไอดอลเกาหลี (ห้ามในระบบนี้)',
    terms: ['kpop', 'k-pop', 'เคป๊อป', 'เคปอป', 'ไอดอลเกาหลี', 'วงเกาหลี', 'อปป้า'] },
  ip: { severity: 'review', label: 'เข้าข่ายใช้ IP/ตัวละครลิขสิทธิ์ของผู้อื่น',
    terms: ['fanart', 'แฟนอาร์ต', 'ตัวละครจาก', 'ลิขสิทธิ์', 'copyright', 'อนิเมะเรื่อง', 'การ์ตูนเรื่อง'] },
  gray: { severity: 'hard', label: 'เข้าข่ายสายเทา/ผิดกฎ (ขายบัญชี/Nitro/พนัน)',
    terms: ['ขายบัญชี', 'ขายไอดี', 'nitro', 'ไนโตร', 'พนัน', 'บาคาร่า', 'สล็อต', 'เติมเกมเถื่อน', 'โปรโกง'] }
});

const normalizeForScreen = s => String(s || '').toLowerCase().replace(/[\s._\-*]+/g, '');

/** ตรวจข้อความเบื้องต้น คืนรายการ flag (ไม่ตัดสินแทนแอดมิน) */
export function screenUgcText(...texts) {
  const haystack = normalizeForScreen(texts.join(' '));
  const flags = [];
  for (const [category, rule] of Object.entries(UGC_FLAG_TERMS)) {
    const hit = rule.terms.find(t => haystack.includes(normalizeForScreen(t)));
    if (hit) flags.push({ category, severity: rule.severity, label: rule.label, matchedTerm: hit });
  }
  if (/https?:\/\/|www\./i.test(texts.join(' '))) {
    flags.push({ category: 'link', severity: 'review', label: 'มีลิงก์ภายนอกในข้อความ', matchedTerm: 'url' });
  }
  return flags;
}

export function createContest({ id, seasonId, theme, submitEndsAtMs, voteEndsAtMs, nowMs = Date.now() } = {}) {
  if (!uid(id) || !uid(theme)) return { ok: false, reason: 'ต้องใส่รหัสประกวดและหัวข้อ' };
  if (!(Number(submitEndsAtMs) > nowMs) || !(Number(voteEndsAtMs) > Number(submitEndsAtMs))) {
    return { ok: false, reason: 'ช่วงเวลาประกวดไม่ถูกต้อง (ปิดส่งต้องมาก่อนปิดโหวต และยังไม่ผ่านไป)' };
  }
  return {
    ok: true,
    contest: {
      id: uid(id),
      seasonId: uid(seasonId),
      theme: String(theme).slice(0, 120),
      submitEndsAt: iso(submitEndsAtMs),
      voteEndsAt: iso(voteEndsAtMs),
      entries: [], // {id,userId,title,description,artRef,status,flags,votes:[voterId],submittedAt,reviewedBy}
      rewardsIssued: false
    }
  };
}

export function contestPhase(contest, nowMs = Date.now()) {
  if (!contest) return 'unknown';
  if (nowMs < Date.parse(contest.submitEndsAt)) return 'submitting';
  if (nowMs < Date.parse(contest.voteEndsAt)) return 'voting';
  return 'closed';
}

/** ส่งผลงาน: ต้องยืนยันว่าเป็นต้นฉบับของตัวเอง ผ่านตัวตรวจเบื้องต้น แล้วรอแอดมิน */
export function submitUgcEntry(rawContest, {
  entryId, userId, title, description = '', artRef = '',
  declaredOriginal = false, accountCreatedAtMs = null, nowMs = Date.now()
} = {}) {
  const contest = clone(rawContest);
  const author = uid(userId);
  if (!contest || !author || !uid(entryId)) return { ok: false, reason: 'ข้อมูลประกวด/ผู้ส่งไม่ครบ', contest };
  if (contestPhase(contest, nowMs) !== 'submitting') {
    return { ok: false, reason: 'ปิดรับผลงานรอบนี้แล้ว', contest };
  }
  if (declaredOriginal !== true) {
    return { ok: false, reason: 'ต้องยืนยันก่อนว่าผลงานเป็นต้นฉบับของตัวเอง ไม่ลอก IP ใคร', contest };
  }
  const age = accountAgeDays(accountCreatedAtMs, nowMs);
  if (age !== null && age < UGC_CONFIG.minAccountAgeDaysToSubmit) {
    return { ok: false, reason: `บัญชีต้องอายุอย่างน้อย ${UGC_CONFIG.minAccountAgeDaysToSubmit} วันจึงส่งผลงานได้`, contest };
  }
  const cleanTitle = String(title || '').trim().slice(0, UGC_CONFIG.titleMaxLen);
  const cleanDesc = String(description || '').trim().slice(0, UGC_CONFIG.descMaxLen);
  if (!cleanTitle) return { ok: false, reason: 'ต้องตั้งชื่อการ์ดต้นฉบับ', contest };
  if (!uid(artRef)) return { ok: false, reason: 'ต้องแนบไฟล์ภาพผลงาน (artRef) ด้วย', contest };
  if (contest.entries.some(e => e.id === uid(entryId))) {
    return { ok: false, reason: 'รหัสผลงานนี้ถูกใช้แล้ว', contest };
  }
  const mine = contest.entries.filter(e => e.userId === author && e.status !== 'rejected');
  if (mine.length >= UGC_CONFIG.maxEntriesPerUser) {
    return { ok: false, reason: `ส่งได้สูงสุด ${UGC_CONFIG.maxEntriesPerUser} ผลงานต่อรอบ`, contest };
  }
  const flags = screenUgcText(cleanTitle, cleanDesc);
  const entry = {
    id: uid(entryId),
    userId: author,
    title: cleanTitle,
    description: cleanDesc,
    artRef: uid(artRef).slice(0, 200),
    status: 'pending', // pending -> approved | rejected (แอดมินเท่านั้น)
    flags,
    votes: [],
    submittedAt: iso(nowMs),
    reviewedBy: ''
  };
  contest.entries.push(entry);
  return { ok: true, contest, entry, needsReview: flags.length > 0 };
}

/** แอดมินอนุมัติ/ปฏิเสธ: อนุมัติผลงานตัวเองไม่ได้, flag ระดับ hard อนุมัติไม่ได้เลย */
export function reviewUgcEntry(rawContest, { entryId, adminId, approve, nowMs = Date.now() } = {}) {
  const contest = clone(rawContest);
  const entry = contest?.entries.find(e => e.id === uid(entryId));
  if (!entry) return { ok: false, reason: 'ไม่พบผลงานนี้', contest };
  if (!uid(adminId)) return { ok: false, reason: 'ต้องระบุแอดมินผู้ตรวจ', contest };
  if (entry.userId === uid(adminId)) return { ok: false, reason: 'แอดมินอนุมัติผลงานของตัวเองไม่ได้', contest };
  if (entry.status !== 'pending') {
    return {
      ok: false,
      reason: entry.status === 'approved'
        ? (approve ? 'อนุมัติผลงานนี้ไปแล้ว กดซ้ำไม่ได้' : 'อนุมัติผลงานนี้ไปแล้ว ปฏิเสธซ้ำไม่ได้')
        : entry.status === 'rejected'
          ? (approve ? 'ปฏิเสธผลงานนี้ไปแล้ว อนุมัติซ้ำไม่ได้' : 'ปฏิเสธผลงานนี้ไปแล้ว กดซ้ำไม่ได้')
          : 'ผลงานนี้ตรวจไปแล้ว',
      contest
    };
  }
  if (approve && entry.flags.some(f => f.severity === 'hard')) {
    return { ok: false, reason: 'ผลงานมี flag สายเทา/ผิดกฎ อนุมัติไม่ได้ ต้องปฏิเสธเท่านั้น', contest };
  }
  entry.status = approve ? 'approved' : 'rejected';
  entry.reviewedBy = uid(adminId);
  entry.reviewedAt = iso(nowMs);
  return { ok: true, contest, entry };
}

/** โหวต: เฉพาะผลงานที่อนุมัติแล้วในช่วงโหวต ห้ามโหวตตัวเอง/ซ้ำ/เกินเพดาน */
export function voteUgcEntry(rawContest, { entryId, voterId, accountCreatedAtMs = null, nowMs = Date.now() } = {}) {
  const contest = clone(rawContest);
  const voter = uid(voterId);
  const entry = contest?.entries.find(e => e.id === uid(entryId));
  if (!entry || !voter) return { ok: false, reason: 'ไม่พบผลงาน/ผู้โหวต', contest };
  if (contestPhase(contest, nowMs) !== 'voting') {
    return { ok: false, reason: 'ยังไม่ถึงช่วงโหวต หรือปิดโหวตแล้ว', contest };
  }
  if (entry.status !== 'approved') return { ok: false, reason: 'ผลงานนี้ยังไม่ผ่านการอนุมัติ โหวตไม่ได้', contest };
  if (entry.userId === voter) return { ok: false, reason: 'โหวตผลงานของตัวเองไม่ได้', contest };
  const age = accountAgeDays(accountCreatedAtMs, nowMs);
  if (age !== null && age < UGC_CONFIG.minAccountAgeDaysToVote) {
    return { ok: false, reason: `บัญชีต้องอายุอย่างน้อย ${UGC_CONFIG.minAccountAgeDaysToVote} วันจึงโหวตได้ (กันบัญชีปั๊มโหวต)`, contest };
  }
  if (entry.votes.includes(voter)) return { ok: false, reason: 'โหวตผลงานนี้ไปแล้ว โหวตซ้ำไม่ได้', contest };
  const myVotes = contest.entries.filter(e => e.votes.includes(voter)).length;
  if (myVotes >= UGC_CONFIG.maxVotesPerVoter) {
    return { ok: false, reason: `โหวตครบ ${UGC_CONFIG.maxVotesPerVoter} ผลงานในรอบนี้แล้ว`, contest };
  }
  entry.votes.push(voter);
  return { ok: true, contest, entryId: entry.id, voteCount: entry.votes.length };
}

/** จัดอันดับคงที่: คะแนนโหวตมาก่อน เสมอให้ส่งก่อนชนะ แล้วเทียบรหัสผลงาน */
export function tallyContest(rawContest) {
  const contest = clone(rawContest);
  if (!contest) return [];
  return contest.entries
    .filter(e => e.status === 'approved')
    .map(e => ({
      entryId: e.id, userId: e.userId, title: e.title,
      votes: e.votes.length, submittedAt: e.submittedAt
    }))
    .sort((a, b) => b.votes - a.votes
      || String(a.submittedAt).localeCompare(String(b.submittedAt))
      || a.entryId.localeCompare(b.entryId))
    .map((row, i) => ({ rank: i + 1, ...row }));
}

/** ปิดประกวด + รางวัลอันดับคงที่ (ทำซ้ำได้ไม่ซ้ำซ้อน ไม่จ่ายซ้ำ) */
export function finalizeContest(rawContest, { nowMs = Date.now() } = {}) {
  const contest = clone(rawContest);
  if (!contest) return { ok: false, reason: 'ไม่พบประกวด' };
  if (contest.rewardsIssued) return { ok: false, reason: 'ประกวดรอบนี้แจกรางวัลไปแล้ว', contest, alreadyIssued: true };
  if (contestPhase(contest, nowMs) !== 'closed') {
    return { ok: false, reason: 'ประกวดยังไม่ปิดโหวต', contest };
  }
  const ranking = tallyContest(contest);
  const rewards = UGC_CONFIG.winnerRewards
    .filter(r => ranking[r.rank - 1])
    .map(r => ({ ...r, entryId: ranking[r.rank - 1].entryId, userId: ranking[r.rank - 1].userId, votes: ranking[r.rank - 1].votes }));
  contest.rewardsIssued = true;
  return { ok: true, contest, ranking, rewards };
}

// ============================================================
// 5) Discord Activity (Embedded App SDK) — โครงข้อมูล/endpoint ชุดข้อมูลที่ส่ง
//    หน้าเกม /activity เล่นในเบราว์เซอร์ได้แล้ว ส่วนการเปิดจากใน Discord
//    ยังต้องตั้งค่า Developer Portal ให้ครบก่อน (ดู docs/ACTIVITY-SETUP-TH.md)
//    ไฟล์นี้ไม่เก็บ/ไม่แสดง secret ใด ๆ เช็กแค่ "ตั้งค่าแล้วหรือยัง" เป็น boolean
// ============================================================
export const ACTIVITY_PORTAL_STEPS = Object.freeze([
  'Discord Developer Portal → เลือกแอปบอท → เปิดใช้ Activities (Embedded App) ในแท็บ Activities',
  'ตั้ง URL Mapping: prefix "/" ชี้ไปโดเมนเว็บเกมที่ deploy จริง (ต้องเป็น HTTPS สาธารณะ)',
  'เพิ่ม OAuth2 Redirect URI ของเว็บเกม และเปิด scope identify (และ guilds ถ้าต้องการบริบทเซิร์ฟเวอร์)',
  'สร้าง Entry Point Command (Primary Entry Point) ให้ผู้ใช้กดเปิด Activity จากใน Discord',
  'ตั้งค่า Client ID ในฝั่งเว็บ/Activity frontend (public) — Client Secret อยู่ฝั่งเซิร์ฟเวอร์เท่านั้น ห้ามใส่ในโค้ดฝั่ง client/Git/แชต',
  'ลองใช้ในเซิร์ฟเวอร์ใช้งานก่อน: เปิด Activity, ล็อกอิน OAuth, เรียก API state ให้ผ่าน แล้วค่อยเปิดให้ผู้เล่นจริง'
]);

export const ACTIVITY_OAUTH_SCOPES = Object.freeze(['identify', 'guilds']);

// เส้นทางจริงที่หน้าเกม /activity เรียก (ผูกเซิร์ฟเวอร์แล้วใน server.js
// ตรรกะอยู่ lib/catGameApi.js ใช้ store การ์ดตัวเดียวกับบอท)
// ล็อกอินด้วย session Discord เดิมของเว็บ ไม่ใช่ bearer token แยก
// เคลม pass/ตี raid/โหวต UGC ยังทำผ่านคำสั่งบอท เพราะสถานะ กิจกรรมต่อเนื่อง
// อยู่ในไฟล์ที่บอทถือแคชไว้ ฝั่งเว็บอ่านอย่างเดียว ไม่เขียนทับ
export const ACTIVITY_ROUTES = Object.freeze([
  { method: 'GET', path: '/api/activity/state', auth: 'discord-session-cookie',
    desc: 'แคตตาล็อกการ์ด คอลเลกชัน เหรียญ ซีซัน และ pass ของผู้เล่น' },
  { method: 'POST', path: '/api/activity/pack', auth: 'discord-session-cookie',
    desc: 'เปิดซองการ์ด ใช้ pullId กันกดซ้ำ เหรียญหักใน transaction เดียวกับบอท' },
  { method: 'POST', path: '/api/activity/daily', auth: 'discord-session-cookie',
    desc: 'รับเหรียญแสงดาวฟรีรายวัน เกณฑ์อายุบัญชีเดียวกับคำสั่งบอท' },
  { method: 'POST', path: '/api/activity/wishlist', auth: 'discord-session-cookie',
    desc: 'สลับการ์ดเข้า/ออก wishlist' }
]);

/**
 * เช็กความพร้อมตั้งค่า Activity โดยไม่รับ/ไม่คืนค่า secret
 * config: { clientIdConfigured, urlMappingConfigured, redirectUriConfigured, entryPointConfigured }
 */
export function activityReadiness(config = {}) {
  const checks = {
    clientId: config.clientIdConfigured === true,
    urlMapping: config.urlMappingConfigured === true,
    oauthRedirect: config.redirectUriConfigured === true,
    entryPointCommand: config.entryPointConfigured === true
  };
  const missing = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  return {
    ready: missing.length === 0,
    checks,
    missing,
    note: missing.length === 0
      ? 'ตั้งค่าครบตามเช็กลิสต์ ยังต้องลองเปิดจริงในเซิร์ฟเวอร์ใช้งานก่อนประกาศใช้'
      : 'ยังเปิด Activity จริงไม่ได้ ต้องตั้งค่าใน Developer Portal ให้ครบก่อน (ดู docs/CAT-ACTIVITY-LIVEOPS.md)'
  };
}

/** ชุดข้อมูลที่ส่ง ตอบ interaction เพื่อเปิด Activity (type 12 = LAUNCH_ACTIVITY) */
export function buildLaunchActivityCallback() {
  return { type: 12, data: {} };
}

/** สถานะรวมสำหรับ Activity frontend / endpoint GET /api/activity/state */
export function buildActivityState({
  userId, passState = null, raid = null, contest = null,
  activityConfig = {}, nowMs = Date.now()
} = {}) {
  const season = getCurrentSeason(nowMs);
  return {
    ok: true,
    version: 1,
    serverTimeIso: iso(nowMs),
    userId: uid(userId),
    activity: activityReadiness(activityConfig),
    season: {
      id: season.id,
      themeLabel: season.themeLabel,
      themeDesc: season.themeDesc,
      startsAtIso: season.startsAtIso,
      endsAtIso: season.endsAtIso,
      weekOfSeason: season.weekOfSeason,
      lengthWeeks: season.lengthWeeks,
      remainingMs: season.remainingMs,
      endRewards: SEASON_END_REWARDS.map(r => ({ ...r }))
    },
    pass: passState ? {
      ...passSummary(passState),
      rewardsTable: PASS_REWARDS.map(r => ({
        level: r.level, xpRequired: r.xpRequired,
        free: describeReward(r.free), premium: describeReward(r.premium)
      })),
      quests: Object.values(PASS_QUESTS).map(q => ({ ...q }))
    } : null,
    raid: raid ? raidSummary(raid, nowMs) : null,
    contest: contest ? {
      id: contest.id,
      theme: contest.theme,
      phase: contestPhase(contest, nowMs),
      submitEndsAt: contest.submitEndsAt,
      voteEndsAt: contest.voteEndsAt,
      approvedEntries: contest.entries
        .filter(e => e.status === 'approved')
        .map(e => ({ entryId: e.id, userId: e.userId, title: e.title, votes: e.votes.length }))
    } : null,
    economy: {
      currency: 'เหรียญแสงดาว',
      withdrawable: false,
      realMoneyValue: 0,
      note: 'เหรียญเกมล้วน แยกจากเงินจริง ถอน/แลกเงินจริงไม่ได้ ไม่มีการขายสุ่ม'
    }
  };
}

// ============================================================
// 6) เศรษฐกิจเกม: faucet/sink เหรียญแสงดาว แยกจากเงินจริง
// ============================================================
export const PAW_ECONOMY = Object.freeze({
  currency: 'เหรียญแสงดาว',
  withdrawable: false, // ถอนเป็นเงินจริงไม่ได้เด็ดขาด
  convertibleToWallet: false, // แปลงเป็น Wallet ร้านค้าไม่ได้
  transferableBetweenPlayers: false, // ไม่เปิดโอนระหว่างผู้เล่น (กันตลาดมืด/ปั๊มบัญชี)
  realMoneyValue: 0,
  faucets: Object.freeze([
    { id: 'daily', label: 'เหรียญฟรีรายวัน', coins: CAT_CARDS_CONFIG.dailyCoins, cap: 'วันละครั้ง บัญชีอายุขั้นต่ำตาม catCards' },
    { id: 'set_bonus', label: 'โบนัสเก็บครบชุดการ์ด', coins: '200–400', cap: 'ครั้งเดียวต่อชุด' },
    { id: 'pass', label: 'รางวัล บัตรผ่านซีซัน (ฟรี/พรีเมียม)', coins: 'ตามตาราง PASS_REWARDS', cap: 'ครั้งเดียวต่อขั้นต่อซีซัน' },
    { id: 'raid', label: 'รางวัล ตีบอสเซิร์ฟเวอร์', coins: `กอง ${RAID_CONFIG.rewardPoolCoins} แบ่งตามส่วนร่วม`, cap: `สูงสุด ${RAID_CONFIG.maxRewardPerUser}/คน/รอบ` },
    { id: 'ugc', label: 'รางวัลประกวดผลงานสมาชิก', coins: '500/300/200 ตามอันดับ', cap: 'ครั้งเดียวต่อรอบ' },
    { id: 'season_end', label: 'รางวัลจบซีซัน', coins: '40–600 ตามเลเวล pass', cap: 'ครั้งเดียวต่อซีซัน' },
    { id: 'dismantle', label: 'ย่อยการ์ดใบซ้ำ', coins: 'ตามระดับและสภาพใบ', cap: 'ใบสุดท้ายของแบบนั้นย่อยไม่ได้' },
    { id: 'battle', label: 'รางวัลห้องต่อสู้การ์ด', coins: 'ชนะ 60 / เสมอ 30 / แพ้ 15', cap: 'เควส XP วันละ 3 ห้อง' }
  ]),
  sinks: Object.freeze([
    { id: 'pack', label: 'เปิดซองการ์ด', coins: CAT_CARDS_CONFIG.packCost },
    { id: 'drop', label: 'ดรอปเลือกหนึ่งจากสาม', coins: CAT_CARDS_CONFIG.dropCost },
    { id: 'cosmetics', label: 'ของตกแต่งคงที่ (กรอบ/พื้นหลัง/ฉายา)', coins: 'ตามแคตตาล็อก COSMETIC_SINKS' }
  ]),
  antiFarmRules: Object.freeze([
    'บัญชี Discord ใหม่เกินเกณฑ์รับเหรียญฟรี ตีบอส หรือส่ง-โหวตผลงานประกวดไม่ได้ (อายุขั้นต่ำแยกตามกิจกรรม)',
    'เหรียญฟรีทุกทางมีเพดานรายวัน/รายสัปดาห์: เช็กอินรายวัน เควส ตีบอส โหวต',
    'รางวัลทุกชนิดรับได้ครั้งเดียวต่อคนต่อรอบ/ซีซัน เคลมซ้ำไม่ได้',
    'ตีบอสมีเพดานรางวัลต่อคนและเพดานดาเมจต่อครั้ง กันบัญชีเดียวดูดกองรางวัล',
    'ไม่เปิดโอนเหรียญระหว่างผู้เล่น และเหรียญไม่มีมูลค่าเงินจริง เลยไม่มีแรงจูงใจปั๊มขาย'
  ])
});

// sink ของตกแต่ง: ราคาคงที่ รู้ของที่จะได้แน่นอน ไม่ใช่กล่องสุ่ม
// กรอบการ์ดดึงจากแคตตาล็อกเดียวกับ store (CARD_FRAMES) ราคาจึงไม่หลุดกัน
export const COSMETIC_SINKS = Object.freeze([
  ...CARD_FRAMES.map(f => ({ id: f.id, label: f.label, coins: f.coins })),
  { id: 'bg_market', label: 'พื้นหลังโปรไฟล์ตลาดเช้า', coins: 300 },
  { id: 'bg_sea', label: 'พื้นหลังโปรไฟล์ชายทะเล', coins: 300 },
  { id: 'title_night_owl', label: 'ฉายา「นกฮูกกลางคืน」', coins: 800 },
  { id: 'sticker_set_cats', label: 'ชุดสติกเกอร์แมวต้นฉบับ (ครบชุดแน่นอน)', coins: 400 }
]);
export const COSMETIC_BY_ID = Object.fromEntries(COSMETIC_SINKS.map(c => [c.id, c]));

/** วางแผนซื้อของตกแต่งด้วยเหรียญแสงดาว (pure: ชั้นบอทเป็นคนหักเหรียญจริงผ่าน store เดิม) */
export function planCosmeticPurchase({ coins, ownedCosmeticIds = [] } = {}, cosmeticId) {
  const item = COSMETIC_BY_ID[cosmeticId];
  if (!item) return { ok: false, reason: 'ไม่พบของตกแต่งนี้' };
  if ((ownedCosmeticIds || []).includes(item.id)) {
    return { ok: false, reason: `มี「${item.label}」อยู่แล้ว ซื้อซ้ำไม่ได้`, item };
  }
  const balance = cleanCount(coins);
  if (balance < item.coins) {
    return { ok: false, reason: `เหรียญแสงดาวไม่พอ (มี ${balance} ต้องใช้ ${item.coins})`, item };
  }
  return { ok: true, item, cost: item.coins, balanceAfter: balance - item.coins };
}

/** สุขภาพเศรษฐกิจอย่างง่าย: faucet ควรไม่ท่วม sink จนเหรียญเฟ้อ */
export function economyHealth({ faucetCoins = 0, sinkCoins = 0 } = {}) {
  const faucet = cleanCount(faucetCoins);
  const sink = cleanCount(sinkCoins);
  const ratio = sink > 0 ? faucet / sink : (faucet > 0 ? Infinity : 1);
  return {
    faucetCoins: faucet,
    sinkCoins: sink,
    faucetToSinkRatio: ratio === Infinity ? null : Math.round(ratio * 100) / 100,
    status: ratio <= 1.2 ? 'healthy' : ratio <= 2 ? 'watch' : 'inflating',
    note: ratio <= 1.2
      ? 'เหรียญไหลออกสมดุลกับไหลเข้า'
      : 'เหรียญไหลเข้ามากกว่าไหลออก ควรเพิ่ม sink ของตกแต่งหรือลด faucet รอบถัดไป'
  };
}

// ============================================================
// 7) ห้องต่อสู้การ์ด + บัฟสนาม + ตัวละคร AI ประจำห้อง
//    จัดสำรับ 3 ใบจากคลังตัวเอง สนามแต่ละแห่งหนุนการ์ดชุดของสนามนั้น
//    ผลตัดสินจากพลังการ์ดล้วน ไม่มีสุ่ม กรอบ/สีเป็นของตกแต่งไม่มีผลกับพลัง
//    ตัวละคร AI เป็นตัวละครต้นฉบับของลูมาดริฟต์ พูดเฉพาะเรื่องการ์ดในห้องนั้น
// ============================================================
export const BATTLE_CONFIG = Object.freeze({
  deckSize: 3,
  roomTtlMs: 30 * 60 * 1000,
  fieldBuffRatio: 0.3, // การ์ดชุดเดียวกับสนาม พลังเพิ่ม 30%
  rewards: Object.freeze({ win: 60, draw: 30, lose: 15 })
});

export const BATTLE_FIELDS = Object.freeze([
  { id: 'field_luma_city', setId: 'luma_city', label: 'ลานกลางเมืองลอยฟ้า',
    buffLabel: 'แสงเมืองหนุนการ์ดชุดเมืองลอยฟ้าพราวแสง' },
  { id: 'field_cloud_port', setId: 'cloud_port', label: 'ท่าเรือเมฆยามลมแรง',
    buffLabel: 'ลมท่าเรือหนุนการ์ดชุดท่าเรือเมฆ' },
  { id: 'field_star_bell', setId: 'star_bell', label: 'ยอดหอระฆังดาว',
    buffLabel: 'เสียงระฆังหนุนการ์ดชุดหอระฆังดาว' },
  { id: 'field_aurora_forest', setId: 'aurora_forest', label: 'ลานแสงเหนือกลางป่า',
    buffLabel: 'แสงเหนือหนุนการ์ดชุดป่าแสงเหนือ' }
]);
export const BATTLE_FIELD_BY_ID = Object.fromEntries(BATTLE_FIELDS.map(f => [f.id, f]));

// ตัวละคร AI ประจำห้อง: คนละตัวคนละสนาม นิสัยกับบทพูดของตัวเอง
// ชั้นบอทเอา persona นี้ไปประกอบคำสั่ง AI ได้ แต่บทพูดสำรองข้างล่างใช้ได้ทันที
// โดยไม่ต้องเรียก AI ภายนอก และพูดเฉพาะเรื่องการ์ด/ห้องต่อสู้เท่านั้น
export const AI_ROOM_PERSONAS = Object.freeze({
  field_luma_city: {
    character: 'พราว', role: 'นักเก็บแสงดาว เจ้าของห้องลานกลางเมือง',
    tone: 'ร่าเริง ชอบชมการ์ดสภาพกริบ พูดสั้น ๆ เป็นกันเอง',
    lines: {
      greeting: ['มาเลย ห้องนี้แสงเมืองแรงสุด การ์ดเมืองลอยฟ้าจะเปล่งประกายหน่อยนะ',
        'ขวดแสงพร้อมแล้ว จัดสำรับสามใบมาเลย'],
      win: ['แสงเมืองเข้าข้างเราวันนี้ ขอบคุณที่มาเล่นด้วยนะ'],
      lose: ['โอ้โห สำรับนี้แสงแรงกว่าเราเยอะเลย ยอมเลยรอบนี้'],
      draw: ['แสงเท่ากันเป๊ะ แบบนี้ต้องมีรอบแก้ตัวแล้ว']
    }
  },
  field_cloud_port: {
    character: 'ลมเหนือ', role: 'กัปตันเรือเมฆ เจ้าของห้องท่าเรือเมฆ',
    tone: 'เสียงดังมั่นใจ ชอบเปรียบการต่อสู้กับการแล่นเรือ',
    lines: {
      greeting: ['กางใบเลยกะลาสี ลมท่าเรือหนุนการ์ดท่าเรือเมฆเต็มที่',
        'เรือพร้อม ลมพร้อม สำรับของเจ้าพร้อมหรือยัง'],
      win: ['ลมส่งเราถึงฝั่งก่อน ไว้มาแล่นแข่งกันใหม่'],
      lose: ['เรือเจ้าฝ่าลมเก่งกว่าเราจริง ๆ รอบนี้ยอมให้'],
      draw: ['ถึงฝั่งพร้อมกันแบบนี้ หายากนะเนี่ย']
    }
  },
  field_star_bell: {
    character: 'อาริน', role: 'ผู้ดูแลหอระฆังดาว เจ้าของห้องยอดหอระฆัง',
    tone: 'นิ่ง สุภาพ พูดน้อยแต่ตรง ชอบอ้างเสียงระฆัง',
    lines: {
      greeting: ['ระฆังดังแล้ว การ์ดหอระฆังจะได้แรงหนุนจากเสียงก้อง',
        'ขึ้นมาบนยอดหอเลย สำรับสามใบของท่านพร้อมไหม'],
      win: ['เสียงระฆังวันนี้ก้องไปทางฝั่งเรา ขอบคุณที่ขึ้นมา'],
      lose: ['ระฆังเงียบไปเลยเมื่อเจอสำรับของท่าน ยอมรับผลครับ'],
      draw: ['เสียงก้องเท่ากันทั้งสองฝั่ง ไม่มีใครแพ้ใครชนะ']
    }
  },
  field_aurora_forest: {
    character: 'ผาไพร', role: 'ผู้เฝ้าป่าแสงเหนือ เจ้าของห้องลานแสงเหนือ',
    tone: 'เงียบขรึม พูดช้า ๆ เหมือนคนเฝ้าป่ามานาน',
    lines: {
      greeting: ['ป่าเปิดทางให้แล้ว แสงเหนือหนุนการ์ดป่าแสงเหนืออยู่',
        'เดินเข้ามาเงียบ ๆ แล้ววางสำรับของเจ้าลงเลย'],
      win: ['แสงเหนือเลือกฝั่งเราในคืนนี้ กลับมาอีกเมื่อป่าเรียก'],
      lose: ['ต้นแสงยังต้องยอมให้สำรับของเจ้า ป่าจำวันนี้ไว้แล้ว'],
      draw: ['แสงเหนือแบ่งให้เท่ากัน คืนนี้ไม่มีผู้ชนะ']
    }
  }
});

// บทพูดสำรองของตัวละครประจำห้อง เลือกแบบกำหนดตายตัวจาก seed ไม่สุ่ม
// บทพูดเป็นข้อความพร้อมโชว์ ชั้นบอทเคยแปะ object ตรง ๆ จนเห็น
// [object Object] ในห้องต่อสู้ ทุกทางโชว์บทพูดต้องผ่านตัวนี้ตัวเดียว
export function formatAiRoomLine(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  const line = String(value.line || '').trim();
  if (!line) return '';
  const character = String(value.character || '').trim();
  return character ? `${character}: ${line}` : line;
}

export function aiRoomLine(fieldId, event, seed = 0) {
  const persona = AI_ROOM_PERSONAS[fieldId];
  if (!persona) return null;
  const lines = persona.lines[event] || persona.lines.greeting;
  const index = Math.abs(Math.floor(Number(seed) || 0)) % lines.length;
  return { character: persona.character, role: persona.role, line: lines[index] };
}

// พลังการ์ดหนึ่งใบในสนาม: ตามระดับความหายาก บวกสภาพใบ หนุนเพิ่มถ้าตรงชุดสนาม
export function cardBattlePower(cardId, { fieldId = null, condition = 'standard' } = {}) {
  const cardDef = CARD_BY_ID[cardId];
  if (!cardDef) return { power: 0, buffed: false };
  const base = (RARITY_BY_ID[cardDef.rarity]?.points || 1) * 10
    + (CONDITION_BY_ID[condition]?.powerBonus ?? 1);
  const field = BATTLE_FIELD_BY_ID[fieldId];
  const buffed = Boolean(field && cardDef.set === field.setId);
  return {
    power: buffed ? Math.floor(base * (1 + BATTLE_CONFIG.fieldBuffRatio)) : base,
    basePower: base,
    buffed
  };
}

function cleanDeck(deckCardIds, collection) {
  const deck = [...new Set((Array.isArray(deckCardIds) ? deckCardIds : []).map(String))];
  if (deck.length !== BATTLE_CONFIG.deckSize) {
    return { ok: false, reason: `จัดสำรับให้ครบ ${BATTLE_CONFIG.deckSize} ใบก่อน (ห้ามซ้ำแบบ)` };
  }
  for (const cardId of deck) {
    if (!CARD_BY_ID[cardId]) return { ok: false, reason: `ไม่พบการ์ด ${cardId}` };
    if (collection && cleanCount(collection[cardId]) < 1) {
      return { ok: false, reason: `ยังไม่มีการ์ด「${CARD_BY_ID[cardId].name}」ในคลัง จัดลงสำรับไม่ได้` };
    }
  }
  return { ok: true, deck };
}

export function createBattleRoom({ id, hostId, fieldId, deckCardIds, collection = null, nowMs = Date.now() } = {}) {
  const field = BATTLE_FIELD_BY_ID[fieldId];
  if (!uid(id) || !uid(hostId)) return { ok: false, reason: 'ต้องใส่รหัสห้องและเจ้าของห้อง' };
  if (!field) return { ok: false, reason: 'ไม่พบสนามนี้' };
  const checked = cleanDeck(deckCardIds, collection);
  if (!checked.ok) return checked;
  return {
    ok: true,
    room: {
      id: uid(id),
      fieldId: field.id,
      fieldLabel: field.label,
      buffLabel: field.buffLabel,
      status: 'open', // open -> ready -> finished | expired
      createdAt: iso(nowMs),
      expiresAt: iso(nowMs + BATTLE_CONFIG.roomTtlMs),
      players: [{ userId: uid(hostId), deck: checked.deck, isAi: false }],
      result: null
    }
  };
}

export function joinBattleRoom(rawRoom, { userId, deckCardIds, collection = null, nowMs = Date.now() } = {}) {
  const room = clone(rawRoom);
  if (!room) return { ok: false, reason: 'ไม่พบห้องนี้' };
  if (room.status !== 'open') return { ok: false, reason: 'ห้องนี้ปิดรับผู้เล่นแล้ว', room };
  if (nowMs >= Date.parse(room.expiresAt)) {
    room.status = 'expired';
    return { ok: false, reason: 'ห้องหมดเวลาแล้ว เปิดห้องใหม่ได้เลย', room };
  }
  if (room.players.some(p => p.userId === uid(userId))) {
    return { ok: false, reason: 'อยู่ในห้องนี้อยู่แล้ว', room };
  }
  const checked = cleanDeck(deckCardIds, collection);
  if (!checked.ok) return { ...checked, room };
  room.players.push({ userId: uid(userId), deck: checked.deck, isAi: false });
  room.status = 'ready';
  return { ok: true, room };
}

// สำรับของตัวละคร AI: หยิบการ์ดชุดสนามก่อนตามระดับความยาก เรียงตายตัวไม่สุ่ม
// easy ใช้ใบธรรมดาเป็นหลัก normal ผสม hard ใช้ใบแรงสุดของชุดสนาม
export function aiDeckForField(fieldId, difficulty = 'normal') {
  const field = BATTLE_FIELD_BY_ID[fieldId];
  if (!field) return [];
  const rank = c => RARITY_BY_ID[c.rarity].points;
  const inSet = CAT_CARDS.filter(c => c.set === field.setId).sort((a, b) => rank(a) - rank(b));
  const others = CAT_CARDS.filter(c => c.theme === 'luma' && c.set !== field.setId)
    .sort((a, b) => rank(a) - rank(b));
  const pick = rows => [...new Set(rows.map(c => c.id))].slice(0, BATTLE_CONFIG.deckSize);
  if (difficulty === 'easy') return pick([...inSet.slice(0, 2), ...others.slice(0, 1)]);
  if (difficulty === 'hard') return pick([...inSet].reverse());
  return pick([inSet[0], inSet[Math.floor(inSet.length / 2)], inSet.at(-1)].filter(Boolean));
}

export function joinAiOpponent(rawRoom, { difficulty = 'normal', nowMs = Date.now() } = {}) {
  const room = clone(rawRoom);
  if (!room) return { ok: false, reason: 'ไม่พบห้องนี้' };
  if (room.status !== 'open') return { ok: false, reason: 'ห้องนี้ปิดรับผู้เล่นแล้ว', room };
  if (nowMs >= Date.parse(room.expiresAt)) {
    room.status = 'expired';
    return { ok: false, reason: 'ห้องหมดเวลาแล้ว เปิดห้องใหม่ได้เลย', room };
  }
  const persona = AI_ROOM_PERSONAS[room.fieldId];
  room.players.push({
    userId: `ai:${room.fieldId}`,
    deck: aiDeckForField(room.fieldId, difficulty),
    isAi: true,
    character: persona.character,
    difficulty
  });
  room.status = 'ready';
  return { ok: true, room, greeting: aiRoomLine(room.fieldId, 'greeting', room.id.length) };
}

// ตัดสินห้อง: จับคู่ใบตามลำดับสำรับ พลังสูงกว่าชนะรอบนั้น เสมอไม่ได้แต้ม
// copiesByUser: { userId: [{cardId, condition}] } ใส่สภาพใบที่ดีที่สุดของแบบนั้น
export function resolveBattle(rawRoom, { copiesByUser = {}, nowMs = Date.now() } = {}) {
  const room = clone(rawRoom);
  if (!room) return { ok: false, reason: 'ไม่พบห้องนี้' };
  if (room.status === 'finished') return { ok: false, reason: 'ห้องนี้ตัดสินไปแล้ว', room, alreadyFinished: true };
  if (room.status !== 'ready' || room.players.length !== 2) {
    return { ok: false, reason: 'ต้องมีผู้เล่นครบสองฝั่งก่อนเริ่มตัดสิน', room };
  }
  const [a, b] = room.players;
  const bestCondition = (userId, cardId) => {
    const rows = (copiesByUser[userId] || []).filter(c => c.cardId === cardId);
    if (!rows.length) return 'standard';
    return rows.sort((x, y) =>
      (CONDITION_BY_ID[y.condition]?.powerBonus ?? 0) - (CONDITION_BY_ID[x.condition]?.powerBonus ?? 0)
    )[0].condition;
  };
  const rounds = [];
  let scoreA = 0;
  let scoreB = 0;
  for (let i = 0; i < BATTLE_CONFIG.deckSize; i += 1) {
    const pa = cardBattlePower(a.deck[i], { fieldId: room.fieldId, condition: bestCondition(a.userId, a.deck[i]) });
    const pb = cardBattlePower(b.deck[i], { fieldId: room.fieldId, condition: bestCondition(b.userId, b.deck[i]) });
    const winner = pa.power > pb.power ? a.userId : pb.power > pa.power ? b.userId : null;
    if (winner === a.userId) scoreA += 1;
    if (winner === b.userId) scoreB += 1;
    rounds.push({
      round: i + 1,
      a: { cardId: a.deck[i], name: CARD_BY_ID[a.deck[i]].name, ...pa },
      b: { cardId: b.deck[i], name: CARD_BY_ID[b.deck[i]].name, ...pb },
      winnerId: winner
    });
  }
  const winnerId = scoreA > scoreB ? a.userId : scoreB > scoreA ? b.userId : null;
  const rewards = room.players.map(p => ({
    userId: p.userId,
    isAi: Boolean(p.isAi),
    coins: p.isAi ? 0
      : winnerId === null ? BATTLE_CONFIG.rewards.draw
        : p.userId === winnerId ? BATTLE_CONFIG.rewards.win : BATTLE_CONFIG.rewards.lose,
    // รหัสรางวัลคงที่ ชั้นบอทเอาไปมอบผ่าน store.grantReward กันจ่ายซ้ำ
    grantId: `battle:${room.id}:${p.userId}`
  }));
  const aiPlayer = room.players.find(p => p.isAi);
  const aiLine = aiPlayer
    ? aiRoomLine(room.fieldId, winnerId === null ? 'draw' : winnerId === aiPlayer.userId ? 'win' : 'lose', scoreA + scoreB)
    : null;
  room.status = 'finished';
  room.result = {
    winnerId, score: { [a.userId]: scoreA, [b.userId]: scoreB },
    rounds, rewards, aiLine, finishedAt: iso(nowMs)
  };
  return { ok: true, room, result: room.result };
}

export function battleRoomSummary(rawRoom, nowMs = Date.now()) {
  const room = clone(rawRoom);
  if (!room) return null;
  const persona = AI_ROOM_PERSONAS[room.fieldId];
  return {
    id: room.id,
    fieldId: room.fieldId,
    fieldLabel: room.fieldLabel,
    buffLabel: room.buffLabel,
    status: room.status === 'open' && nowMs >= Date.parse(room.expiresAt) ? 'expired' : room.status,
    expiresAt: room.expiresAt,
    hostCharacter: persona ? { character: persona.character, role: persona.role } : null,
    players: room.players.map(p => ({
      userId: p.userId, isAi: Boolean(p.isAi),
      character: p.character || null,
      deck: p.deck.map(cardId => ({
        cardId, name: CARD_BY_ID[cardId]?.name || cardId,
        ...cardBattlePower(cardId, { fieldId: room.fieldId })
      }))
    })),
    result: room.result
  };
}
