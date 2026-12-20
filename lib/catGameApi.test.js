import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatCardStore, CAT_CARDS, CAT_CARDS_CONFIG } from './catCards.js';
import { createCatGameApi, discordAccountCreatedAtMs } from './catGameApi.js';
import { getCurrentSeason } from './catActivity.js';

// บัญชีเก่าพอรับเหรียญฟรี (snowflake ปี 2020 โดยประมาณ)
const OLD_USER = { id: '700000000000000000', username: 'tester' };
// บัญชีเพิ่งสร้างวันนี้จาก snowflake
const nowMs = Date.parse('2026-12-21T03:00:00.000Z');
const freshId = String((BigInt(nowMs - 1420070400000) << 22n) | 1n);

function makeApi(activityState = null) {
  const store = createCatCardStore({ dbPath: ':memory:' });
  const api = createCatGameApi({ store, readActivityState: () => activityState });
  return { store, api };
}

test('snowflake แปลงเป็นเวลาสร้างบัญชีได้ตรงสูตร Discord', () => {
  assert.equal(discordAccountCreatedAtMs(freshId), nowMs);
  assert.equal(discordAccountCreatedAtMs('ไม่ใช่ไอดี'), null);
  assert.ok(discordAccountCreatedAtMs(OLD_USER.id) < nowMs - 365 * 86400000);
});

test('state คืนแคตตาล็อกจริงครบทุกใบ ตัวเลขตรง config เดิม', () => {
  const { api } = makeApi();
  const state = api.getState(OLD_USER, { nowMs });
  assert.equal(state.ok, true);
  assert.equal(state.cards.length, CAT_CARDS.length);
  assert.equal(state.config.packCost, CAT_CARDS_CONFIG.packCost);
  assert.equal(state.config.dailyCoins, CAT_CARDS_CONFIG.dailyCoins);
  assert.equal(state.player.coins, 0);
  assert.equal(state.player.dailyAvailable, true);
  assert.equal(state.season.id, getCurrentSeason(nowMs).id);
  assert.equal(state.pass, null); // ยังไม่มีข้อมูล pass ไม่แต่งตัวเลขขึ้นมา
});

test('ไม่ล็อกอินหรือไอดีผิดรูปแบบ เล่นไม่ได้', () => {
  const { api } = makeApi();
  assert.equal(api.getState(null, { nowMs }).ok, false);
  assert.equal(api.openPack({ id: '123' }, { nowMs }).ok, false);
  assert.equal(api.claimDaily(null, { nowMs }).ok, false);
});

test('รับเหรียญรายวันแล้วเปิดซองได้จริง เหรียญและการ์ดเข้าคอลเลกชัน', () => {
  const { api } = makeApi();
  const daily = api.claimDaily(OLD_USER, { nowMs });
  assert.equal(daily.ok, true);
  assert.equal(daily.granted, CAT_CARDS_CONFIG.dailyCoins);
  // รับซ้ำวันเดียวกันไม่ได้
  assert.equal(api.claimDaily(OLD_USER, { nowMs }).ok, false);

  const pack = api.openPack(OLD_USER, { pullId: 'test-pull-0001', nowMs });
  assert.equal(pack.ok, true);
  assert.equal(pack.cards.length, CAT_CARDS_CONFIG.cardsPerPack);
  assert.equal(pack.balance, CAT_CARDS_CONFIG.dailyCoins - CAT_CARDS_CONFIG.packCost + pack.setBonuses.reduce((s, b) => s + b.bonusCoins, 0));

  const state = api.getState(OLD_USER, { nowMs });
  assert.equal(state.player.total, CAT_CARDS_CONFIG.cardsPerPack);
  assert.equal(state.player.packsOpened, 1);
  assert.equal(state.player.dailyAvailable, false);
});

test('pullId เดิมเปิดซ้ำไม่ได้ เหรียญไม่ถูกหักสองรอบ', () => {
  const { api } = makeApi();
  api.claimDaily(OLD_USER, { nowMs });
  assert.equal(api.openPack(OLD_USER, { pullId: 'same-pull-0001', nowMs }).ok, true);
  const again = api.openPack(OLD_USER, { pullId: 'same-pull-0001', nowMs });
  assert.equal(again.ok, false);
  assert.equal(api.getState(OLD_USER, { nowMs }).player.packsOpened, 1);
});

test('เหรียญไม่พอเปิดซองไม่ได้ และบัญชีใหม่เกินไปรับเหรียญฟรีไม่ได้', () => {
  const { api } = makeApi();
  assert.equal(api.openPack(OLD_USER, { pullId: 'no-coins-0001', nowMs }).ok, false);
  const fresh = api.claimDaily({ id: freshId, username: 'new' }, { nowMs });
  assert.equal(fresh.ok, false);
  assert.match(fresh.error, /อายุอย่างน้อย/);
});

test('wishlist สลับเข้า-ออกได้ การ์ดไม่มีจริงถูกปฏิเสธ', () => {
  const { api } = makeApi();
  const added = api.toggleWishlist(OLD_USER, { cardId: 'mali', nowMs });
  assert.equal(added.ok, true);
  assert.equal(added.added, true);
  assert.deepEqual(api.getState(OLD_USER, { nowMs }).player.wishlist, ['mali']);
  assert.equal(api.toggleWishlist(OLD_USER, { cardId: 'mali', nowMs }).added, false);
  assert.equal(api.toggleWishlist(OLD_USER, { cardId: 'ไม่มีใบนี้', nowMs }).ok, false);
});

test('pass อ่านจากสถานะ LiveOps แบบอ่านอย่างเดียว ซีซันเก่าไม่ยกยอดมา', () => {
  const season = getCurrentSeason(nowMs);
  const { api } = makeApi({
    passes: { [OLD_USER.id]: { seasonId: season.id, xp: 250, premium: true, claimedFreeLevels: [1, 2] } }
  });
  const state = api.getState(OLD_USER, { nowMs });
  assert.equal(state.pass.level, 3);
  assert.equal(state.pass.premium, true);

  const { api: oldApi } = makeApi({
    passes: { [OLD_USER.id]: { seasonId: 'S1', xp: 2900, premium: true } }
  });
  assert.equal(oldApi.getState(OLD_USER, { nowMs }).pass.xp, 0);
});
