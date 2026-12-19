export interface SpinSlice {
  id: string;
  label: string;
  shortLabel: string;
  score: number;
  combo: number;
  color: string;
  weight: number;
}

export const SPIN_SLICES: SpinSlice[] = [
  { id: 'gold_jackpot', label: 'โบนัสพิเศษ ลด 10% + ฿2', shortLabel: '10% + ฿2', score: 250, combo: 6, color: '#f59e0b', weight: 10 },
  { id: 'starter_a', label: 'เครดิตปลอบใจ ฿1', shortLabel: '฿1', score: 40, combo: 1, color: '#475569', weight: 28 },
  { id: 'silver_a', label: 'เครดิตกระเป๋า ฿2', shortLabel: '฿2', score: 130, combo: 3, color: '#0ea5e9', weight: 22 },
  { id: 'gold_a', label: 'คูปองลด 10% + ฿1', shortLabel: 'ลด 10%', score: 220, combo: 5, color: '#e12d84', weight: 10 },
  { id: 'starter_b', label: 'เครดิตนำโชค ฿1', shortLabel: '฿1 พิเศษ', score: 65, combo: 2, color: '#10b981', weight: 20 },
  { id: 'silver_b', label: 'เครดิตโบนัส ฿2', shortLabel: '฿2 โบนัส', score: 145, combo: 4, color: '#6366f1', weight: 10 }
];

export function pickSpinSliceIndex(rand = Math.random()): number {
  const totalWeight = SPIN_SLICES.reduce((sum, s) => sum + s.weight, 0);
  const clamped = Math.max(0, Math.min(0.999999, rand)) * totalWeight;
  let acc = 0;
  for (let i = 0; i < SPIN_SLICES.length; i++) {
    acc += SPIN_SLICES[i].weight;
    if (clamped < acc) return i;
  }
  return 0;
}

export function computeSpinTargetAngle(
  currentAngleDeg: number,
  sliceIndex: number,
  totalSlices = SPIN_SLICES.length,
  extraTurns = 5
): number {
  const safeCount = Math.max(1, totalSlices);
  const step = 360 / safeCount;
  const normalizedIdx = ((sliceIndex % safeCount) + safeCount) % safeCount;
  // Pointer is at top (0 deg). Center of slice i is at i * step + step / 2.
  const desiredMod = (360 - (normalizedIdx * step + step / 2) + 360) % 360;
  const currentMod = ((currentAngleDeg % 360) + 360) % 360;
  const deltaMod = (desiredMod - currentMod + 360) % 360;
  return currentAngleDeg + extraTurns * 360 + deltaMod;
}

export interface MemorySymbol {
  pairId: string;
  label: string;
  badge: string;
  accent: string;
}

export const MEMORY_SYMBOLS: MemorySymbol[] = [
  { pairId: 'cat', label: 'แมวเหมียว', badge: 'MEOVV', accent: '#f472b6' },
  { pairId: 'crown', label: 'มงกุฎวีไอพี', badge: 'VIP', accent: '#fbbf24' },
  { pairId: 'key', label: 'คีย์ดิจิทัล', badge: 'KEY', accent: '#38bdf8' },
  { pairId: 'shield', label: 'โล่กันเรด', badge: 'GUARD', accent: '#34d399' },
  { pairId: 'ticket', label: 'ตั๋วสั่งซื้อ', badge: 'TICKET', accent: '#a78bfa' },
  { pairId: 'coin', label: 'โบนัสกระเป๋า', badge: 'COIN', accent: '#fb923c' }
];

export interface MemoryCard {
  uid: number;
  pairId: string;
  label: string;
  badge: string;
  accent: string;
  flipped: boolean;
  matched: boolean;
}

export function createShuffledMemoryDeck(rng = Math.random): MemoryCard[] {
  const raw: Omit<MemoryCard, 'uid'>[] = [];
  for (const sym of MEMORY_SYMBOLS) {
    raw.push({ ...sym, flipped: false, matched: false });
    raw.push({ ...sym, flipped: false, matched: false });
  }
  for (let i = raw.length - 1; i > 0; i--) {
    const j = Math.floor(Math.max(0, Math.min(0.999999, rng())) * (i + 1));
    const tmp = raw[i];
    raw[i] = raw[j];
    raw[j] = tmp;
  }
  return raw.map((card, uid) => ({ ...card, uid }));
}

export function computeMemoryScore(matchedPairs: number, movesUsed: number, secondsLeft: number): number {
  const pairs = Math.max(0, Math.floor(matchedPairs));
  if (pairs === 0) return 0;
  const moves = Math.max(pairs, Math.floor(movesUsed));
  const timeBonus = Math.max(0, Math.floor(secondsLeft)) * 6;
  const accuracyBonus = Math.max(0, (14 - moves) * 24);
  return pairs * 35 + timeBonus + accuracyBonus;
}

export type DashEntityKind = 'coin' | 'gem' | 'spike';

export interface DashState {
  lane: 0 | 1 | 2;
  lives: number;
  score: number;
  combo: number;
  bestCombo: number;
  timeLeft: number;
  elapsedSec: number;
  finished: boolean;
}

export function clampLane(nextLane: number): 0 | 1 | 2 {
  if (nextLane <= 0) return 0;
  if (nextLane >= 2) return 2;
  return 1;
}

export function createInitialDashState(): DashState {
  return {
    lane: 1,
    lives: 3,
    score: 0,
    combo: 0,
    bestCombo: 0,
    timeLeft: 32,
    elapsedSec: 0,
    finished: false
  };
}

export function computeDashSpeed(elapsedSec: number): number {
  return Math.min(430, 220 + Math.max(0, elapsedSec) * 6.2);
}

export function resolveDashCollision(prev: DashState, kind: DashEntityKind): DashState {
  if (prev.finished) return prev;
  if (kind === 'spike') {
    const nextLives = Math.max(0, prev.lives - 1);
    return {
      ...prev,
      lives: nextLives,
      combo: 0,
      finished: nextLives <= 0
    };
  }
  const nextCombo = prev.combo + 1;
  const multiplier = 1 + Math.min(4, Math.floor(nextCombo / 3)) * 0.5;
  const basePts = kind === 'gem' ? 65 : 28;
  return {
    ...prev,
    score: prev.score + Math.round(basePts * multiplier),
    combo: nextCombo,
    bestCombo: Math.max(prev.bestCombo, nextCombo)
  };
}

export interface ChestOutcome {
  id: number;
  tierLabel: string;
  rewardBadge: string;
  score: number;
  combo: number;
  tone: 'gold' | 'pink' | 'sky';
}

const CHEST_POOL: Omit<ChestOutcome, 'id'>[] = [
  { tierLabel: 'หีบทองคำนำโชค', rewardBadge: 'โค้ดลด 10% + ฿2', score: 250, combo: 6, tone: 'gold' },
  { tierLabel: 'หีบชมพูพรีเมียม', rewardBadge: 'เครดิตกระเป๋า ฿2', score: 130, combo: 3, tone: 'pink' },
  { tierLabel: 'หีบโบนัสเริ่มต้น', rewardBadge: 'เครดิตกระเป๋า ฿1', score: 50, combo: 1, tone: 'sky' }
];

export function generateMysteryChests(rng = Math.random): ChestOutcome[] {
  const pool = [...CHEST_POOL];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.max(0, Math.min(0.999999, rng())) * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.map((item, id) => ({ ...item, id }));
}
