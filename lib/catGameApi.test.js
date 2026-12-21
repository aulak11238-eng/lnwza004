import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatCardStore, CAT_CARDS, CAT_CARDS_CONFIG } from './catCards.js';
import { createCatGameApi, discordAccountCreatedAtMs } from './catGameApi.js';
import { getCurrentSeason } from './catActivity.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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

test('ดรอปเลือกหนึ่งจากสามผ่าน API เว็บ ใบที่เลือกเข้าคลังพร้อมเลขพิมพ์', () => {
  const { store, api } = makeApi();
  store.addCoins(OLD_USER.id, 300, { nowMs });
  const drop = api.startDrop(OLD_USER, { dropId: 'webdrop1', nowMs });
  assert.equal(drop.ok, true);
  assert.equal(drop.choices.length, 3);
  const claimed = api.claimDrop(OLD_USER, {
    dropId: 'webdrop1', cardId: drop.choices[0].id, nowMs
  });
  assert.equal(claimed.ok, true);
  assert.ok(claimed.card.printNo >= 1);
  assert.equal(claimed.player.total, 1);
  store.close();
});

test('คลังรายใบ แท็ก กรอบ และย่อยการ์ดผ่าน API เว็บ', () => {
  const { store, api } = makeApi();
  store.savePlayerState(OLD_USER.id, {
    coins: 1000, pity: 0, collection: { luma_prao: 2 },
    wishlist: ['luma_nara'], claimedSets: [], lastDailyKey: '',
    tradeDayKey: '', tradesToday: 0, packsOpened: 0, updatedAt: ''
  }, { nowMs });
  const tagged = api.tagCard(OLD_USER, { cardId: 'luma_prao', tag: 'ใบโปรด' });
  assert.equal(tagged.ok, true);
  const view = api.getCollection(OLD_USER, { tag: 'ใบโปรด', nowMs });
  assert.equal(view.cards.length, 1);
  assert.equal(view.copies.length, 2);
  const bought = api.buyFrame(OLD_USER, { frameId: 'frame_sky', nowMs });
  assert.equal(bought.ok, true);
  const equipped = api.equipFrame(OLD_USER, { copyId: view.copies[0].copyId, frameId: 'frame_sky', nowMs });
  assert.equal(equipped.copy.frame.id, 'frame_sky');
  const dismantled = api.dismantle(OLD_USER, { cardId: 'luma_prao', count: 1, nowMs });
  assert.equal(dismantled.ok, true);
  assert.ok(dismantled.gained > 0);
  const preview = api.battlePreview(OLD_USER, {
    fieldId: 'field_luma_city', deckCardIds: ['luma_prao']
  });
  assert.equal(preview.ok, true);
  assert.equal(preview.hostCharacter, 'พราว');
  assert.equal(preview.deck[0].buffed, true);
  const state = api.getState(OLD_USER, { nowMs });
  assert.equal(state.config.dropCost, CAT_CARDS_CONFIG.dropCost);
  assert.ok(state.battleFields.length >= 4);
  assert.ok(state.frames.some(f => f.id === 'frame_sky' && f.owned));
  store.close();
});

test('เหรียญเว็บกับ Discord อ่านเขียนไฟล์เดียวกัน ยอดเดินต่อเนื่องทั้งสองทาง', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-coins-shared-'));
  try {
    const dbPath = path.join(dir, 'cat_cards.db');
    const jsonPath = path.join(dir, 'cat_cards.json');
    // ฝั่งเว็บเปิด store ไฟล์นี้ ฝั่ง Discord เปิดไฟล์เดียวกันอีก handle
    const webStore = createCatCardStore({ dbPath, jsonPath });
    const api = createCatGameApi({ store: webStore, readActivityState: () => null });
    const discordStore = createCatCardStore({ dbPath, jsonPath });
    assert.equal(api.healthCheck().ok, true);

    // Discord รับเหรียญรายวัน เว็บเห็นยอดเดียวกันทันที
    const daily = discordStore.claimDaily(OLD_USER.id, { nowMs });
    assert.equal(daily.ok, true);
    assert.equal(api.getState(OLD_USER, { nowMs }).player.coins, daily.granted);

    // เว็บเปิดซอง Discord เห็นยอดคงเหลือและการ์ดชุดเดียวกัน
    const pack = api.openPack(OLD_USER, { pullId: 'shared-pull-0001', nowMs });
    assert.equal(pack.ok, true);
    const seenByDiscord = discordStore.getPlayer(OLD_USER.id);
    assert.equal(seenByDiscord.coins, pack.balance);
    assert.equal(
      Object.values(seenByDiscord.collection).reduce((sum, n) => sum + n, 0),
      CAT_CARDS_CONFIG.cardsPerPack
    );
    webStore.close();
    discordStore.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
