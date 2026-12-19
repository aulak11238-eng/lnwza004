import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialCatchState,
  resolveCatchCollision,
  clampPlayerPosition,
  estimateRewardPreview
} from './starCatcherRules';

test('resolveCatchCollision increments combo multiplier and resets on bomb', () => {
  let state = createInitialCatchState(600);
  for (let i = 0; i < 5; i++) {
    state = resolveCatchCollision(state, 'star').nextState;
  }
  assert.equal(state.combo, 5);
  assert.equal(state.starsCaught, 5);

  const gem = resolveCatchCollision(state, 'vip_gem');
  assert.equal(gem.deltaScore, 60);
  assert.equal(gem.nextState.gemsCaught, 1);

  const bomb = resolveCatchCollision(gem.nextState, 'bomb');
  assert.equal(bomb.hitBomb, true);
  assert.equal(bomb.nextState.combo, 0);
  assert.equal(bomb.nextState.lives, 2);
});

test('clampPlayerPosition keeps basket strictly inside arena walls', () => {
  assert.equal(clampPlayerPosition(-100, 84, 500), 50);
  assert.equal(clampPlayerPosition(999, 84, 500), 450);
});

test('estimateRewardPreview matches backend reward thresholds', () => {
  assert.equal(estimateRewardPreview(460, 4).couponPercent, 15);
  assert.equal(estimateRewardPreview(240, 2).couponPercent, 10);
  assert.equal(estimateRewardPreview(100, 1).walletCredit, 2);
  assert.equal(estimateRewardPreview(15, 0).walletCredit, 1);
});
