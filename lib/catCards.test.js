import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RARITIES, CAT_CARDS, CARD_BY_ID, CARD_SETS, CAT_CARDS_CONFIG,
  createPlayerState, normalizePlayerState, addCoins, spendCoins, claimDaily,
  drawRarity, drawCard, openPack, computeSets, toggleWishlist,
  collectorScore, rankCollectors, createTradeOffer, confirmTradeOffer,
  cancelTradeOffer, executeTrade, seasonOf, cardsInPool, findCard
} from './catCards.js';

// RNG แบบ deterministic (LCG) ให้เทสต์เรตไม่ flaky
function seededRng(seed = 123456789) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const NOW = Date.parse('2026-12-21T05:00:00.000Z'); // 12:00 เวลาไทย ซีซันหน้าหนาว
const OLD_ACCOUNT = NOW - 365 * 86400000;

test('แคตตาล็อก: การ์ดอย่างน้อย 24 แบบ ชื่อไทยไม่ซ้ำ ครบ 5 ระดับ ทุกชุดมีทางเก็บครบ', () => {
  assert.ok(CAT_CARDS.length >= 24);
  assert.equal(new Set(CAT_CARDS.map(c => c.id)).size, CAT_CARDS.length);
  assert.equal(new Set(CAT_CARDS.map(c => c.name)).size, CAT_CARDS.length);
  assert.deepEqual(RARITIES.map(r => r.label),
    ['ธรรมดา', 'ไม่ธรรมดา', 'หายาก', 'ตำนาน', 'แมวชมพูในตำนาน']);
  for (const r of RARITIES) {
    assert.ok(CAT_CARDS.some(c => c.rarity === r.id && !c.season), `ระดับ ${r.id} ต้องมีการ์ดออกได้ตลอดปี`);
  }
  for (const set of CARD_SETS) {
    assert.ok(CAT_CARDS.some(c => c.set === set.id), `ชุด ${set.id} ต้องมีการ์ด`);
  }
  for (const season of ['hot', 'rainy', 'cool']) {
    assert.ok(CAT_CARDS.some(c => c.season === season), `ซีซัน ${season} ต้องมีการ์ดประจำซีซัน`);
  }
});

test('เรตออกการ์ดรวม 100% และสุ่มจริงใกล้เรตที่ประกาศ', () => {
  assert.equal(RARITIES.reduce((sum, r) => sum + r.rate, 0), 100);
  const rng = seededRng();
  const counts = Object.fromEntries(RARITIES.map(r => [r.id, 0]));
  const N = 60000;
  for (let i = 0; i < N; i += 1) counts[drawRarity(rng, 0).rarity] += 1;
  for (const r of RARITIES) {
    const pct = (counts[r.id] / N) * 100;
    assert.ok(Math.abs(pct - r.rate) < 1.2, `${r.id} ออก ${pct.toFixed(2)}% แต่ประกาศ ${r.rate}%`);
  }
});

test('pity: ใบที่ 30 การันตีหายากขึ้นไป และรีเซ็ตเมื่อได้หายากขึ้นไป', () => {
  // rng คืน 0 ตลอด = ปกติจะได้ธรรมดา แต่เมื่อ pity เต็มต้องได้หายากขึ้นไป
  const forced = drawCard({ rng: () => 0, pity: CAT_CARDS_CONFIG.pityLimit - 1, nowMs: NOW });
  assert.equal(forced.pityTriggered, true);
  assert.ok(['rare', 'legendary', 'pink'].includes(forced.rarity));
  assert.equal(forced.nextPity, 0);

  // เปิดซองด้วย rng ที่ให้ธรรมดาตลอด: pity ต้องไต่ขึ้นและซองที่ครบ 30 ใบต้องมีการ์ดหายาก+
  let state = { ...createPlayerState(), coins: 100000 };
  let sawRarePlusAtPity = false;
  for (let pack = 0; pack < 10; pack += 1) {
    const res = openPack(state, { rng: () => 0, nowMs: NOW });
    assert.equal(res.ok, true);
    state = res.state;
    if (res.cards.some(c => c.pityTriggered)) {
      sawRarePlusAtPity = res.cards.some(c => ['rare', 'legendary', 'pink'].includes(c.rarity));
    }
  }
  assert.equal(sawRarePlusAtPity, true);
  assert.equal(state.pity, 0); // ใบที่ 30 ได้หายาก+ แล้วตัวนับรีเซ็ต
});

test('เปิดซอง: หักเหรียญถูกต้อง ได้การ์ดครบจำนวน เหรียญไม่พอเปิดไม่ได้', () => {
  const poor = openPack({ ...createPlayerState(), coins: CAT_CARDS_CONFIG.packCost - 1 },
    { rng: seededRng(7), nowMs: NOW });
  assert.equal(poor.ok, false);
  assert.equal(poor.state.coins, CAT_CARDS_CONFIG.packCost - 1);

  const res = openPack({ ...createPlayerState(), coins: 1000 }, { rng: seededRng(7), nowMs: NOW });
  assert.equal(res.ok, true);
  assert.equal(res.cards.length, CAT_CARDS_CONFIG.cardsPerPack);
  assert.equal(res.balance, 1000 - CAT_CARDS_CONFIG.packCost + res.setBonuses.reduce((s, b) => s + b.bonusCoins, 0));
  assert.equal(Object.values(res.state.collection).reduce((s, n) => s + n, 0), CAT_CARDS_CONFIG.cardsPerPack);
  assert.ok(res.cards.every(c => CARD_BY_ID[c.id]));
});

test('การ์ดซีซันออกเฉพาะซีซันของตัวเอง', () => {
  assert.equal(seasonOf(Date.parse('2026-04-15T05:00:00.000Z')).id, 'hot');
  assert.equal(seasonOf(Date.parse('2026-08-15T05:00:00.000Z')).id, 'rainy');
  assert.equal(seasonOf(NOW).id, 'cool');
  const rng = seededRng(99);
  for (let i = 0; i < 3000; i += 1) {
    const { card } = drawCard({ rng, pity: 0, nowMs: NOW });
    assert.ok(!card.season || card.season === 'cool', `การ์ดนอกซีซันหลุดออกมา: ${card.id}`);
  }
  assert.ok(cardsInPool('cool').some(c => c.season === 'cool'));
});

test('เหรียญไม่ติดลบ: ใช้เกินยอดถูกปฏิเสธและยอดเดิมไม่เปลี่ยน', () => {
  const state = { ...createPlayerState(), coins: 50 };
  const res = spendCoins(state, 51);
  assert.equal(res.ok, false);
  assert.equal(res.state.coins, 50);
  assert.equal(spendCoins(state, -10).ok, false);
  assert.equal(addCoins(state, 0).ok, false);
  assert.equal(normalizePlayerState({ coins: -999 }).coins, 0);
  // เปิดซองซ้ำจนเหรียญหมดต้องหยุดที่ 0 ไม่ติดลบ
  let s = { ...createPlayerState(), coins: CAT_CARDS_CONFIG.packCost * 2 };
  for (let i = 0; i < 5; i += 1) s = openPack(s, { rng: seededRng(i + 1), nowMs: NOW }).state;
  assert.equal(s.coins, 0);
});

test('เหรียญฟรีรายวัน: วันละครั้ง บัญชีใหม่เกินไปรับไม่ได้', () => {
  const first = claimDaily(createPlayerState(), { nowMs: NOW, accountCreatedAtMs: OLD_ACCOUNT });
  assert.equal(first.ok, true);
  assert.equal(first.granted, CAT_CARDS_CONFIG.dailyCoins);
  const again = claimDaily(first.state, { nowMs: NOW + 3600000, accountCreatedAtMs: OLD_ACCOUNT });
  assert.equal(again.ok, false);
  assert.equal(again.state.coins, CAT_CARDS_CONFIG.dailyCoins);
  const tomorrow = claimDaily(first.state, { nowMs: NOW + 86400000, accountCreatedAtMs: OLD_ACCOUNT });
  assert.equal(tomorrow.ok, true);
  const newAccount = claimDaily(createPlayerState(),
    { nowMs: NOW, accountCreatedAtMs: NOW - 86400000 });
  assert.equal(newAccount.ok, false);
  assert.equal(newAccount.state.coins, 0);
});

test('ชุดการ์ด: คำนวณความครบและจ่ายโบนัสครั้งเดียว', () => {
  const garden = CAT_CARDS.filter(c => c.set === 'garden');
  const almost = Object.fromEntries(garden.slice(0, -1).map(c => [c.id, 1]));
  let sets = computeSets(almost);
  const g = sets.find(s => s.setId === 'garden');
  assert.equal(g.complete, false);
  assert.deepEqual(g.missingIds, [garden[garden.length - 1].id]);

  // เปิดซองโดยบังคับ rng ให้ใบแรกเป็นราชินีสวนชมพู (pink ใบแรกของพูลซีซันหน้าหนาว)
  // ซึ่งเป็นใบสุดท้ายที่ขาดของชุดสวนหลังบ้าน → ต้องได้โบนัสครบชุดทันที
  const seq = [0.995, 0, 0, 0, 0, 0];
  let seqIdx = 0;
  const completing = openPack(
    { ...createPlayerState(), coins: 1000, collection: { ...almost } },
    { rng: () => seq[seqIdx++ % seq.length], nowMs: NOW }
  );
  assert.equal(completing.cards[0].id, 'suan_queen');
  assert.deepEqual(completing.setBonuses.map(b => b.setId), ['garden']);
  assert.equal(completing.balance, 1000 - CAT_CARDS_CONFIG.packCost + 200);

  const full = Object.fromEntries(garden.map(c => [c.id, 1]));
  sets = computeSets(full);
  assert.equal(sets.find(s => s.setId === 'garden').complete, true);

  let state = { ...createPlayerState(), coins: 10000, collection: { ...full }, claimedSets: ['garden'] };
  const before = state.coins;
  const res = openPack(state, { rng: seededRng(3), nowMs: NOW });
  assert.equal(res.setBonuses.some(b => b.setId === 'garden'), false);
  assert.ok(res.balance <= before - CAT_CARDS_CONFIG.packCost
    + res.setBonuses.reduce((s, b) => s + b.bonusCoins, 0));
});

test('wishlist: เพิ่ม/ถอด/เต็ม และการ์ดไม่มีจริง', () => {
  let res = toggleWishlist(createPlayerState(), 'mali');
  assert.equal(res.ok, true);
  assert.equal(res.added, true);
  res = toggleWishlist(res.state, 'mali');
  assert.equal(res.added, false);
  assert.equal(toggleWishlist(createPlayerState(), 'ไม่มีการ์ดนี้').ok, false);
  let state = createPlayerState();
  for (const c of CAT_CARDS.slice(0, CAT_CARDS_CONFIG.wishlistMax)) {
    state = toggleWishlist(state, c.id).state;
  }
  assert.equal(toggleWishlist(state, CAT_CARDS[CAT_CARDS_CONFIG.wishlistMax].id).ok, false);
});

function tradeFixture() {
  const from = { ...createPlayerState(), collection: { mali: 2, latte: 1 } };
  const to = { ...createPlayerState(), collection: { pu: 1 } };
  const { offer } = createTradeOffer({
    id: 't1', fromId: '111', toId: '222', giveCardId: 'mali', wantCardId: 'pu', nowMs: NOW
  });
  return { from, to, offer };
}
const totalCards = s => Object.values(s.collection).reduce((sum, n) => sum + n, 0);

test('เทรด: ต้องยืนยันสองฝ่าย แลกแล้วการ์ดไม่หายไม่ซ้ำ เทรดซ้ำไม่ได้', () => {
  const { from, to, offer } = tradeFixture();
  // ยังไม่ยืนยันเลย
  assert.equal(executeTrade(from, to, offer, { nowMs: NOW }).ok, false);
  // ยืนยันฝ่ายเดียว
  const oneSide = confirmTradeOffer(offer, '111', NOW).offer;
  const blocked = executeTrade(from, to, oneSide, { nowMs: NOW });
  assert.equal(blocked.ok, false);
  assert.deepEqual(blocked.fromState.collection, from.collection);
  assert.deepEqual(blocked.toState.collection, to.collection);
  // คนนอกยืนยันแทนไม่ได้
  assert.equal(confirmTradeOffer(offer, '999', NOW).ok, false);
  // ยืนยันครบสองฝ่ายแล้วแลก
  const both = confirmTradeOffer(oneSide, '222', NOW);
  assert.equal(both.bothConfirmed, true);
  const done = executeTrade(from, to, both.offer, {
    nowMs: NOW, fromAccountCreatedAtMs: OLD_ACCOUNT, toAccountCreatedAtMs: OLD_ACCOUNT
  });
  assert.equal(done.ok, true);
  assert.equal(done.offer.status, 'executed');
  assert.equal(done.fromState.collection.mali, 1);
  assert.equal(done.fromState.collection.pu, 1);
  assert.equal(done.toState.collection.pu, undefined);
  assert.equal(done.toState.collection.mali, 1);
  assert.equal(totalCards(done.fromState) + totalCards(done.toState),
    totalCards(from) + totalCards(to));
  // ใช้ offer เดิมซ้ำต้องไม่เกิดการแลกซ้ำ
  const replay = executeTrade(done.fromState, done.toState, done.offer, { nowMs: NOW });
  assert.equal(replay.ok, false);
  assert.deepEqual(replay.fromState.collection, done.fromState.collection);
});

test('เทรด: การ์ดหายก่อนเทรดจริง/หมดอายุ/ยกเลิก/บัญชีใหม่/โควตารายวัน ถูกปฏิเสธโดยสถานะไม่เปลี่ยน', () => {
  const { from, to, offer } = tradeFixture();
  const both = confirmTradeOffer(confirmTradeOffer(offer, '111', NOW).offer, '222', NOW).offer;

  const vanished = executeTrade({ ...from, collection: {} }, to, both, { nowMs: NOW });
  assert.equal(vanished.ok, false);
  assert.deepEqual(vanished.toState.collection, to.collection);

  const expired = executeTrade(from, to, both, { nowMs: NOW + CAT_CARDS_CONFIG.tradeTtlMs + 1 });
  assert.equal(expired.ok, false);
  assert.equal(expired.offer.status, 'expired');

  const cancelled = cancelTradeOffer(offer, '222').offer;
  assert.equal(executeTrade(from, to, cancelled, { nowMs: NOW }).ok, false);
  assert.equal(cancelTradeOffer(offer, '999').ok, false);

  const newAccount = executeTrade(from, to, both, {
    nowMs: NOW, fromAccountCreatedAtMs: OLD_ACCOUNT, toAccountCreatedAtMs: NOW - 86400000
  });
  assert.equal(newAccount.ok, false);

  const capped = { ...from, tradeDayKey: '2026-12-21', tradesToday: CAT_CARDS_CONFIG.tradeDailyLimit };
  assert.equal(executeTrade(capped, to, both, { nowMs: NOW }).ok, false);

  assert.equal(createTradeOffer({
    id: 'x', fromId: '1', toId: '1', giveCardId: 'mali', wantCardId: 'pu', nowMs: NOW
  }).ok, false);
});

test('อันดับนักสะสมและค้นการ์ดจากชื่อไทย', () => {
  const rich = { ...createPlayerState(), collection: { galaxy_pink: 1, mali: 3 } };
  const poor = { ...createPlayerState(), collection: { mali: 1 } };
  assert.ok(collectorScore(rich).score > collectorScore(poor).score);
  const ranked = rankCollectors({ a: poor, b: rich, c: createPlayerState() });
  assert.deepEqual(ranked.map(r => r.userId), ['b', 'a']);
  assert.equal(findCard('มะลิ').id, 'mali');
  assert.equal(findCard('galaxy_pink').name, 'กาแล็กซีชมพู');
  assert.equal(findCard('ไม่มีอยู่จริง'), null);
});
