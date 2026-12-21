import crypto from 'node:crypto';

export function computeFlashSalePrice(basePrice, flashSalePrice, flashSaleEndsAt, nowMs = Date.now()) {
  const base = Math.max(0, Number(basePrice) || 0);
  const sale = Math.max(0, Number(flashSalePrice) || 0);
  if (!sale || sale >= base) {
    return { active: false, effectivePrice: base, originalPrice: base, discountPercent: 0, endsAt: '' };
  }
  const endsStr = String(flashSaleEndsAt || '').trim();
  if (endsStr) {
    const endsMs = Date.parse(endsStr);
    if (!Number.isFinite(endsMs) || endsMs <= nowMs) {
      return { active: false, effectivePrice: base, originalPrice: base, discountPercent: 0, endsAt: endsStr };
    }
  }
  const discountPercent = base > 0 ? Math.max(1, Math.round(((base - sale) / base) * 100)) : 0;
  return {
    active: true,
    effectivePrice: Math.round(sale * 100) / 100,
    originalPrice: base,
    discountPercent,
    endsAt: endsStr
  };
}

export function isWarrantyActive(createdAt, warrantyDays, nowMs = Date.now()) {
  const days = Math.max(0, Math.floor(Number(warrantyDays) || 0));
  if (!days) return { eligible: false, expiresAt: '', remainingDays: 0 };
  const startMs = Date.parse(String(createdAt || ''));
  if (!Number.isFinite(startMs)) return { eligible: false, expiresAt: '', remainingDays: 0 };
  const expMs = startMs + days * 86400000;
  const remainingMs = expMs - nowMs;
  return {
    eligible: remainingMs > 0,
    expiresAt: new Date(expMs).toISOString(),
    remainingDays: remainingMs > 0 ? Math.ceil(remainingMs / 86400000) : 0
  };
}

export function computeServiceDepositAmount(totalPrice, plan = 'full') {
  const total = Math.max(0, Math.round((Number(totalPrice) || 0) * 100) / 100);
  if (plan !== 'deposit_50' || total < 2) {
    return { plan: 'full', fullPrice: total, initialCharge: total, remainingAfterDeposit: 0 };
  }
  const initialCharge = Math.max(1, Math.ceil(total * 0.5));
  const remainingAfterDeposit = Math.max(0, Math.round((total - initialCharge) * 100) / 100);
  return {
    plan: 'deposit_50',
    fullPrice: total,
    initialCharge,
    remainingAfterDeposit
  };
}

export function normalizeReferralCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 16);
}

export function generateReferralCode(discordUserId) {
  const cleanId = String(discordUserId || '').replace(/[^0-9]/g, '');
  const hash = crypto
    .createHash('sha256')
    .update(`meovv-ref:${cleanId || Date.now()}`)
    .digest('hex')
    .toUpperCase()
    .slice(0, 4);
  return `MV${cleanId.slice(-4) || '0000'}${hash}`;
}

export function computeReferralCommission(paidAmount, rateOrOpts = 0.05) {
  const opts = typeof rateOrOpts === 'object' && rateOrOpts !== null
    ? rateOrOpts
    : { rate: rateOrOpts };
  const rate = Math.max(0, Math.min(0.3, Number(opts.rate ?? 0.05)));
  const minOrder = Math.max(0, Number(opts.minOrder ?? 10));
  const maxPayout = Math.max(1, Number(opts.maxPayout ?? 250));
  const paid = Math.max(0, Number(paidAmount) || 0);
  if (paid < minOrder || rate <= 0) return 0;
  const reward = Math.floor(paid * rate * 100) / 100;
  return Math.min(maxPayout, Math.max(0.5, reward));
}

export const ARCADE_RANK_TIERS = [
  { id: 'rookie', label: 'มือใหม่ Arcade', minXp: 0, accent: 'zinc' },
  { id: 'hunter', label: 'นักสะสมโบนัส', minXp: 150, accent: 'sky' },
  { id: 'pro', label: 'เซียน Arcade', minXp: 500, accent: 'amber' },
  { id: 'legend', label: 'แชมป์ประจำร้าน', minXp: 1200, accent: 'rose' }
];

export function computeArcadePlayerRank(totalPlays = 0, bestScore = 0) {
  const plays = Math.max(0, Math.floor(Number(totalPlays) || 0));
  const best = Math.max(0, Math.floor(Number(bestScore) || 0));
  const xp = plays * 25 + best;
  let currentIdx = 0;
  for (let i = 0; i < ARCADE_RANK_TIERS.length; i += 1) {
    if (xp >= ARCADE_RANK_TIERS[i].minXp) currentIdx = i;
  }
  const current = ARCADE_RANK_TIERS[currentIdx];
  const next = ARCADE_RANK_TIERS[currentIdx + 1] || null;
  const progressPct = next
    ? Math.min(100, Math.max(0, Math.round(((xp - current.minXp) / (next.minXp - current.minXp)) * 100)))
    : 100;
  return {
    id: current.id,
    label: current.label,
    accent: current.accent,
    xp,
    nextLabel: next ? next.label : null,
    nextXp: next ? next.minXp : null,
    progressPct
  };
}

export function buildArcadeDailyMissions({
  todayPlays = 0,
  todayBestSkillScore = 0,
  checkedInToday = false,
  todayModesPlayed = 0
} = {}) {
  const plays = Math.max(0, Math.floor(Number(todayPlays) || 0));
  const skill = Math.max(0, Math.floor(Number(todayBestSkillScore) || 0));
  const modes = Math.max(0, Math.floor(Number(todayModesPlayed) || 0));
  return [
    {
      id: 'play_3',
      title: 'วอร์มมือครบ 3 รอบวันนี้',
      current: Math.min(3, plays),
      target: 3,
      done: plays >= 3
    },
    {
      id: 'skill_220',
      title: 'ทำคะแนนเกมฝีมือ ≥ 220 แต้ม',
      current: Math.min(220, skill),
      target: 220,
      done: skill >= 220
    },
    {
      id: 'variety_2',
      title: 'ลองเล่นอย่างน้อย 2 โหมด',
      current: Math.min(2, modes),
      target: 2,
      done: modes >= 2
    },
    {
      id: 'checkin',
      title: 'เช็กอินรายวันรับโบนัส Wallet',
      current: checkedInToday ? 1 : 0,
      target: 1,
      done: Boolean(checkedInToday)
    }
  ];
}

export const ALLOWED_MINIGAME_MODES = [
  'star_catcher',
  'lucky_spin',
  'memory_match',
  'cyber_dash',
  'mystery_chest'
];

export const CHANCE_MINIGAME_MODES = ['lucky_spin', 'mystery_chest'];
export const SKILL_MINIGAME_MODES = ['star_catcher', 'memory_match', 'cyber_dash'];

export const MIN_PLAY_MS_BY_MODE = {
  star_catcher: 7000,
  cyber_dash: 6000,
  memory_match: 4000,
  lucky_spin: 0,
  mystery_chest: 0
};

export const MAX_SCORE_BY_MODE = {
  star_catcher: 1800,
  cyber_dash: 1600,
  memory_match: 950,
  lucky_spin: 260,
  mystery_chest: 260
};

export const DEFAULT_ARCADE_CONFIG = {
  enabled: true,
  dailyUserLimit: 5,
  dailyBudgetThb: 200,
  cooldownSeconds: 15,
  couponMinSpend: 40,
  couponMaxDiscount: 35,
  requireLoginForRewards: true
};

export function sanitizeArcadeConfig(input = {}) {
  const num = (val, fallback, min, max, integer = true) => {
    const parsed = Number(val);
    if (!Number.isFinite(parsed)) return fallback;
    const clamped = Math.min(max, Math.max(min, parsed));
    return integer ? Math.floor(clamped) : Math.round(clamped * 100) / 100;
  };
  return {
    enabled: input.enabled !== false,
    dailyUserLimit: num(input.dailyUserLimit, DEFAULT_ARCADE_CONFIG.dailyUserLimit, 1, 50),
    dailyBudgetThb: num(input.dailyBudgetThb, DEFAULT_ARCADE_CONFIG.dailyBudgetThb, 0, 50000, false),
    cooldownSeconds: num(input.cooldownSeconds, DEFAULT_ARCADE_CONFIG.cooldownSeconds, 3, 300),
    couponMinSpend: num(input.couponMinSpend, DEFAULT_ARCADE_CONFIG.couponMinSpend, 0, 5000, false),
    couponMaxDiscount: num(input.couponMaxDiscount, DEFAULT_ARCADE_CONFIG.couponMaxDiscount, 5, 500, false),
    requireLoginForRewards: input.requireLoginForRewards !== false
  };
}

export function normalizeGameMode(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  return ALLOWED_MINIGAME_MODES.includes(clean) ? clean : 'star_catcher';
}

export const SERVER_SPIN_SLICES = [
  { id: 'gold_jackpot', label: 'โบนัสพิเศษ ลด 10% + ฿2', shortLabel: '10% + ฿2', score: 250, combo: 6, color: '#f59e0b', weight: 10 },
  { id: 'starter_a', label: 'เครดิตปลอบใจ ฿1', shortLabel: '฿1', score: 40, combo: 1, color: '#475569', weight: 28 },
  { id: 'silver_a', label: 'เครดิตกระเป๋า ฿2', shortLabel: '฿2', score: 130, combo: 3, color: '#0ea5e9', weight: 22 },
  { id: 'gold_a', label: 'คูปองลด 10% + ฿1', shortLabel: 'ลด 10%', score: 220, combo: 5, color: '#e12d84', weight: 10 },
  { id: 'starter_b', label: 'เครดิตนำโชค ฿1', shortLabel: '฿1 พิเศษ', score: 65, combo: 2, color: '#10b981', weight: 20 },
  { id: 'silver_b', label: 'เครดิตโบนัส ฿2', shortLabel: '฿2 โบนัส', score: 145, combo: 4, color: '#6366f1', weight: 10 }
];

export const SERVER_CHEST_POOL = [
  { tierLabel: 'หีบทองคำนำโชค', rewardBadge: 'โค้ดลด 10% + ฿2', score: 250, combo: 6, tone: 'gold', weight: 20 },
  { tierLabel: 'หีบชมพูพรีเมียม', rewardBadge: 'เครดิตกระเป๋า ฿2', score: 130, combo: 3, tone: 'pink', weight: 35 },
  { tierLabel: 'หีบโบนัสเริ่มต้น', rewardBadge: 'เครดิตกระเป๋า ฿1', score: 50, combo: 1, tone: 'sky', weight: 45 }
];

export function drawServerSpinOutcome(randomFloat = Math.random()) {
  const totalWeight = SERVER_SPIN_SLICES.reduce((sum, s) => sum + s.weight, 0);
  const clamped = Math.max(0, Math.min(0.999999, Number(randomFloat) || 0)) * totalWeight;
  let acc = 0;
  for (let i = 0; i < SERVER_SPIN_SLICES.length; i++) {
    acc += SERVER_SPIN_SLICES[i].weight;
    if (clamped < acc) {
      return { sliceIndex: i, slice: SERVER_SPIN_SLICES[i] };
    }
  }
  return { sliceIndex: 0, slice: SERVER_SPIN_SLICES[0] };
}

export function drawServerChestOutcome(chosenIndex = 0, rng = Math.random) {
  const safeChosen = Math.max(0, Math.min(2, Math.floor(Number(chosenIndex) || 0)));
  // Shuffle all 3 unique chest tiers server-side so player's choice genuinely determines what they reveal
  const pool = [...SERVER_CHEST_POOL];
  for (let i = pool.length - 1; i > 0; i--) {
    const r = Math.max(0, Math.min(0.999999, Number(rng()) || 0));
    const j = Math.floor(r * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  const chests = pool.map((item, id) => ({
    id,
    tierLabel: item.tierLabel,
    rewardBadge: item.rewardBadge,
    score: item.score,
    combo: item.combo,
    tone: item.tone
  }));
  return {
    chosenChestIndex: safeChosen,
    chosen: chests[safeChosen],
    chests
  };
}

const STARTER_LABEL_BY_MODE = {
  star_catcher: 'เก็บดาวฝึกฝีมือ · ปลอบใจ ฿1',
  lucky_spin: 'หมุนวงล้อนำโชค · ปลอบใจ ฿1',
  memory_match: 'จับคู่การ์ดฝึกสมอง · ปลอบใจ ฿1',
  cyber_dash: 'วิ่งเก็บเหรียญ 3 เลน · ปลอบใจ ฿1',
  mystery_chest: 'เปิดหีบสมบัติ · ปลอบใจ ฿1'
};

export function computeMinigameReward(scoreInput, comboInput = 0, mode = 'star_catcher', configOverride = null) {
  const gameMode = normalizeGameMode(mode);
  const cfg = configOverride ? sanitizeArcadeConfig(configOverride) : DEFAULT_ARCADE_CONFIG;
  const maxScore = MAX_SCORE_BY_MODE[gameMode] || 1800;
  const score = Math.max(0, Math.min(maxScore, Math.floor(Number(scoreInput) || 0)));
  const combo = Math.max(0, Math.min(200, Math.floor(Number(comboInput) || 0)));
  const isChance = CHANCE_MINIGAME_MODES.includes(gameMode);

  // Skill games reward effort with full Jackpot (15% + ฿5). Chance games cap at 10% + ฿2 to keep economy fair.
  if (!isChance && (score >= 450 || (score >= 350 && combo >= 12))) {
    const capNote = cfg.couponMaxDiscount > 0 ? ` สูงสุด ฿${cfg.couponMaxDiscount}` : '';
    return {
      tier: 'jackpot',
      gameMode,
      label: `รางวัลแจ็กพอต · โค้ดลด 15%${capNote} + เครดิต ฿5`,
      rewardType: 'coupon',
      rewardValue: 15,
      walletCredit: 5,
      xpBonus: 80,
      minSpend: cfg.couponMinSpend,
      maxDiscount: cfg.couponMaxDiscount
    };
  }
  if (score >= 220) {
    const maxCap = isChance ? Math.min(25, cfg.couponMaxDiscount) : cfg.couponMaxDiscount;
    const minSp = isChance ? Math.max(30, cfg.couponMinSpend) : cfg.couponMinSpend;
    const walletCredit = isChance ? 2 : 3;
    const capNote = maxCap > 0 ? ` สูงสุด ฿${maxCap}` : '';
    return {
      tier: 'gold',
      gameMode,
      label: `รางวัลระดับทอง · โค้ดลด 10%${capNote} + เครดิต ฿${walletCredit}`,
      rewardType: 'coupon',
      rewardValue: 10,
      walletCredit,
      xpBonus: isChance ? 30 : 45,
      minSpend: minSp,
      maxDiscount: maxCap
    };
  }
  if (score >= 90) {
    return {
      tier: 'silver',
      gameMode,
      label: 'รางวัลสำเร็จ · เครดิตกระเป๋า ฿2',
      rewardType: 'wallet',
      rewardValue: 2,
      walletCredit: 2,
      xpBonus: 25,
      minSpend: 0,
      maxDiscount: 0
    };
  }
  return {
    tier: 'starter',
    gameMode,
    label: STARTER_LABEL_BY_MODE[gameMode] || 'รางวัลเข้าร่วม · ฿1',
    rewardType: 'wallet',
    rewardValue: 1,
    walletCredit: 1,
    xpBonus: 10,
    minSpend: 0,
    maxDiscount: 0
  };
}
