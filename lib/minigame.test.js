import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFlashSalePrice,
  isWarrantyActive,
  computeServiceDepositAmount,
  computeReferralCommission,
  computeMinigameReward,
  generateReferralCode,
  normalizeGameMode,
  drawServerSpinOutcome,
  drawServerChestOutcome,
  sanitizeArcadeConfig,
  computeArcadePlayerRank,
  buildArcadeDailyMissions
} from './minigame.js';

test('computeFlashSalePrice applies active sale price and ignores expired sales', () => {
  const now = Date.parse('2026-12-17T10:00:00.000Z');
  const active = computeFlashSalePrice(100, 75, '2026-12-18T10:00:00.000Z', now);
  assert.equal(active.active, true);
  assert.equal(active.effectivePrice, 75);
  assert.equal(active.discountPercent, 25);

  const expired = computeFlashSalePrice(100, 75, '2026-12-16T10:00:00.000Z', now);
  assert.equal(expired.active, false);
  assert.equal(expired.effectivePrice, 100);
});

test('isWarrantyActive validates warranty window accurately', () => {
  const now = Date.parse('2026-12-17T10:00:00.000Z');
  const active = isWarrantyActive('2026-12-15T10:00:00.000Z', 7, now);
  assert.equal(active.eligible, true);
  assert.equal(active.remainingDays, 5);

  const expired = isWarrantyActive('2026-12-01T10:00:00.000Z', 7, now);
  assert.equal(expired.eligible, false);
});

test('computeServiceDepositAmount splits 50% deposit cleanly', () => {
  const dep = computeServiceDepositAmount(199, 'deposit_50');
  assert.equal(dep.initialCharge, 100);
  assert.equal(dep.remainingAfterDeposit, 99);
});

test('computeReferralCommission and generateReferralCode produce deterministic safe outputs', () => {
  const code = generateReferralCode('123456789012345678');
  assert.match(code, /^MV5678[A-Z0-9]{4}$/);
  assert.equal(computeReferralCommission(200), 10);
  assert.equal(computeReferralCommission(5), 0);
});

test('computeMinigameReward enforces skill vs chance caps cleanly across all 5 arcade modes', () => {
  const skillJackpot = computeMinigameReward(500, 10, 'star_catcher');
  assert.equal(skillJackpot.tier, 'jackpot');
  assert.equal(skillJackpot.rewardValue, 15);
  assert.equal(skillJackpot.walletCredit, 5);

  // Even high score on chance games cannot bypass gold cap (10% / ฿2 / max ฿25)
  const chanceCap = computeMinigameReward(999, 50, 'lucky_spin');
  assert.equal(chanceCap.tier, 'gold');
  assert.equal(chanceCap.rewardValue, 10);
  assert.equal(chanceCap.walletCredit, 2);
  assert.ok(chanceCap.maxDiscount <= 25);

  assert.equal(computeMinigameReward(250, 4, 'memory_match').tier, 'gold');
  assert.equal(computeMinigameReward(120, 2, 'cyber_dash').tier, 'silver');
  assert.equal(computeMinigameReward(20, 0, 'mystery_chest').tier, 'starter');
  assert.equal(normalizeGameMode('unknown_hack'), 'star_catcher');
});

test('server-authoritative RNG and arcade config sanitizer clamp safely', () => {
  const spin = drawServerSpinOutcome(0.05);
  assert.equal(spin.sliceIndex, 0);
  assert.ok(spin.slice.score > 0);

  const chest = drawServerChestOutcome(2, () => 0.4);
  assert.equal(chest.chests.length, 3);
  assert.equal(chest.chosenChestIndex, 2);
  assert.equal(chest.chosen.id, 2);

  const cfg = sanitizeArcadeConfig({ enabled: false, dailyUserLimit: 999, dailyBudgetThb: -10, couponMaxDiscount: 2 });
  assert.equal(cfg.enabled, false);
  assert.equal(cfg.dailyUserLimit, 50);
  assert.equal(cfg.dailyBudgetThb, 0);
  assert.equal(cfg.couponMaxDiscount, 5);
});

test('computeReferralCommission supports options object, rank tiers scale smoothly, and daily missions track progress', () => {
  assert.equal(computeReferralCommission(100, { rate: 0.1, minOrder: 50, maxPayout: 8 }), 8);
  assert.equal(computeReferralCommission(40, { rate: 0.1, minOrder: 50, maxPayout: 8 }), 0);

  const rookie = computeArcadePlayerRank(0, 0);
  assert.equal(rookie.id, 'rookie');
  assert.equal(rookie.nextXp, 150);

  const legend = computeArcadePlayerRank(40, 300);
  assert.equal(legend.id, 'legend');
  assert.equal(legend.progressPct, 100);

  const missions = buildArcadeDailyMissions({ todayPlays: 3, todayBestSkillScore: 250, checkedInToday: true, todayModesPlayed: 2 });
  assert.equal(missions.length, 4);
  assert.equal(missions.every(m => m.done), true);
});

