import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPIN_SLICES,
  clampLane,
  computeDashSpeed,
  computeMemoryScore,
  computeSpinTargetAngle,
  createInitialDashState,
  createShuffledMemoryDeck,
  generateMysteryChests,
  pickSpinSliceIndex,
  resolveDashCollision
} from './arcadeRules';

test('pickSpinSliceIndex and computeSpinTargetAngle produce valid slice and forward rotation', () => {
  const idx0 = pickSpinSliceIndex(0);
  const idxLast = pickSpinSliceIndex(0.99);
  assert.equal(idx0, 0);
  assert.ok(idxLast >= 0 && idxLast < SPIN_SLICES.length);

  const angle = computeSpinTargetAngle(45, 2, 6, 4);
  assert.ok(angle > 45 + 4 * 360 - 1);
  // Slice 2 center is 2*60+30 = 150 deg, so wheel stops at 360-150 = 210 deg mod 360
  assert.equal(Math.round(angle % 360), 210);
});

test('createShuffledMemoryDeck creates 6 pairs (12 cards) and computeMemoryScore rewards speed & accuracy', () => {
  const deck = createShuffledMemoryDeck(() => 0.42);
  assert.equal(deck.length, 12);
  const counts = new Map<string, number>();
  for (const c of deck) {
    counts.set(c.pairId, (counts.get(c.pairId) || 0) + 1);
  }
  assert.equal(counts.size, 6);
  for (const n of counts.values()) assert.equal(n, 2);

  assert.ok(computeMemoryScore(6, 7, 25) >= 450);
  assert.equal(computeMemoryScore(0, 0, 30), 0);
});

test('Cyber Dash lane clamping, speed curve, and collision rules behave accurately', () => {
  assert.equal(clampLane(-1), 0);
  assert.equal(clampLane(1), 1);
  assert.equal(clampLane(5), 2);
  assert.ok(computeDashSpeed(20) > computeDashSpeed(0));

  let st = createInitialDashState();
  st = resolveDashCollision(st, 'coin');
  st = resolveDashCollision(st, 'gem');
  assert.equal(st.combo, 2);
  assert.ok(st.score >= 93);

  st = resolveDashCollision(st, 'spike');
  assert.equal(st.lives, 2);
  assert.equal(st.combo, 0);

  st = resolveDashCollision(st, 'spike');
  st = resolveDashCollision(st, 'spike');
  assert.equal(st.lives, 0);
  assert.equal(st.finished, true);
});

test('generateMysteryChests always deals 3 unique chest rewards', () => {
  const chests = generateMysteryChests(() => 0.7);
  assert.equal(chests.length, 3);
  const scores = chests.map(c => c.score).sort((a, b) => a - b);
  assert.deepEqual(scores, [50, 130, 250]);
});
