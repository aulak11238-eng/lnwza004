export type FallingKind = 'star' | 'vip_gem' | 'bomb';

export interface FallingItem {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  kind: FallingKind;
  rot: number;
  vRot: number;
}

export interface CatchState {
  score: number;
  combo: number;
  bestCombo: number;
  lives: number;
  timeLeft: number;
  playerX: number;
  playerW: number;
  starsCaught: number;
  gemsCaught: number;
}

export function createInitialCatchState(arenaWidth: number): CatchState {
  return {
    score: 0,
    combo: 0,
    bestCombo: 0,
    lives: 3,
    timeLeft: 25,
    playerX: Math.max(40, arenaWidth / 2),
    playerW: 84,
    starsCaught: 0,
    gemsCaught: 0
  };
}

export function resolveCatchCollision(
  state: CatchState,
  kind: FallingKind
): { nextState: CatchState; deltaScore: number; hitBomb: boolean } {
  if (kind === 'bomb') {
    const nextLives = Math.max(0, state.lives - 1);
    return {
      nextState: {
        ...state,
        lives: nextLives,
        combo: 0
      },
      deltaScore: 0,
      hitBomb: true
    };
  }
  const nextCombo = state.combo + 1;
  const multiplier = Math.min(3, 1 + Math.floor(nextCombo / 5) * 0.5);
  const basePoints = kind === 'vip_gem' ? 40 : 15;
  const deltaScore = Math.round(basePoints * multiplier);
  return {
    nextState: {
      ...state,
      score: state.score + deltaScore,
      combo: nextCombo,
      bestCombo: Math.max(state.bestCombo, nextCombo),
      starsCaught: kind === 'star' ? state.starsCaught + 1 : state.starsCaught,
      gemsCaught: kind === 'vip_gem' ? state.gemsCaught + 1 : state.gemsCaught
    },
    deltaScore,
    hitBomb: false
  };
}

export function clampPlayerPosition(x: number, playerWidth: number, arenaWidth: number): number {
  const half = playerWidth / 2 + 8;
  return Math.max(half, Math.min(Math.max(half, arenaWidth - half), x));
}

export function estimateRewardPreview(score: number, bestCombo: number) {
  if (score >= 450 || (score >= 350 && bestCombo >= 12)) {
    return { tierLabel: 'Jackpot · ส่วนลด 15% + ฿5', couponPercent: 15, walletCredit: 5 };
  }
  if (score >= 220) {
    return { tierLabel: 'Gold · ส่วนลด 10% + ฿3', couponPercent: 10, walletCredit: 3 };
  }
  if (score >= 90) {
    return { tierLabel: 'Silver · เครดิตกระเป๋า ฿2', couponPercent: 0, walletCredit: 2 };
  }
  return { tierLabel: 'Starter · เครดิตกระเป๋า ฿1', couponPercent: 0, walletCredit: 1 };
}
