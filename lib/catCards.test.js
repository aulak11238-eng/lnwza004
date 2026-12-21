import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  RARITIES, CAT_CARDS, CARD_BY_ID, CARD_SETS, CAT_CARDS_CONFIG,
  createPlayerState, normalizePlayerState, addCoins, spendCoins, claimDaily,
  drawRarity, drawCard, openPack, computeSets, toggleWishlist,
  collectorScore, rankCollectors, createTradeOffer, confirmTradeOffer,
  cancelTradeOffer, executeTrade, seasonOf, cardsInPool, findCard,
  createCatCardStore, migrateCatCardsJsonToSqlite, resolveCatCardDataDir,
  CARD_CONDITIONS, CARD_FRAMES, rollCondition, dismantleValue, planDismantle,
  cleanTagName, filterCollection, wishlistHits, findWishlistMatches, drawDropChoices,
  MAIN_CARDS, LEGACY_CARDS, cardCode, pityRemainingOf, collectionSummary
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
    ['ธรรมดา', 'ไม่ธรรมดา', 'หายาก', 'ตำนาน', 'แสงชมพูเหนือเมือง']);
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
  const garden = CAT_CARDS.filter(c => c.set === 'luma_city');
  const almost = Object.fromEntries(garden.slice(0, -1).map(c => [c.id, 1]));
  let sets = computeSets(almost);
  const g = sets.find(s => s.setId === 'luma_city');
  assert.equal(g.complete, false);
  assert.deepEqual(g.missingIds, [garden[garden.length - 1].id]);

  // เปิดซองโดยบังคับ rng ให้ใบแรกเป็นพราวใต้ฟ้าชมพู (pink ใบแรกของพูลซีซันหน้าหนาว)
  // ซึ่งเป็นใบสุดท้ายที่ขาดของชุดเมืองลอยฟ้า → ต้องได้โบนัสครบชุดทันที
  const seq = [0.995, 0, 0, 0, 0, 0];
  let seqIdx = 0;
  const completing = openPack(
    { ...createPlayerState(), coins: 1000, collection: { ...almost } },
    { rng: () => seq[seqIdx++ % seq.length], nowMs: NOW }
  );
  assert.equal(completing.cards[0].id, 'luma_pink_sky');
  assert.deepEqual(completing.setBonuses.map(b => b.setId), ['luma_city']);
  assert.equal(completing.balance, 1000 - CAT_CARDS_CONFIG.packCost + 300);

  const full = Object.fromEntries(garden.map(c => [c.id, 1]));
  sets = computeSets(full);
  assert.equal(sets.find(s => s.setId === 'luma_city').complete, true);

  let state = { ...createPlayerState(), coins: 10000, collection: { ...full }, claimedSets: ['luma_city'] };
  const before = state.coins;
  const res = openPack(state, { rng: seededRng(3), nowMs: NOW });
  assert.equal(res.setBonuses.some(b => b.setId === 'luma_city'), false);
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


// ---------- SQLite store (node:sqlite) ----------
const execFileAsync = promisify(execFile);
const LIB_PATH = fileURLToPath(new URL('./catCards.js', import.meta.url));

function tmpStore(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-'));
  const dbPath = path.join(dir, 'cat_cards.db');
  const store = createCatCardStore({ dbPath, ...options });
  t.after(() => {
    try { store.close(); } catch { /* ปิดไปแล้ว */ }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, dbPath, store };
}

// รันงานในโปรเซสลูกจริงหลายตัวพร้อมกันบนไฟล์ DB เดียวกัน (พิสูจน์ race ข้ามโปรเซส)
// สคริปต์ลูก import lib จาก path จริง เปิด store ของตัวเอง แล้วพิมพ์ผลเป็น JSON บรรทัดเดียว
async function runWorkers(dir, dbPath, jobs) {
  const scriptPath = path.join(dir, 'worker.mjs');
  fs.writeFileSync(scriptPath, `
import { createCatCardStore } from ${JSON.stringify(LIB_PATH)};
const [dbPath, op, argJson] = process.argv.slice(2);
const arg = JSON.parse(argJson);
const store = createCatCardStore({ dbPath });
try {
  let result;
  if (op === 'openPack') result = store.openPack(arg.userId, { rng: () => 0, nowMs: arg.nowMs });
  else if (op === 'claimDaily') result = store.claimDaily(arg.userId, { nowMs: arg.nowMs, accountCreatedAtMs: arg.accountCreatedAtMs });
  else if (op === 'confirmTrade') result = store.confirmTrade(arg.tradeId, arg.actorId, {
    nowMs: arg.nowMs, fromAccountCreatedAtMs: arg.oldAccount, toAccountCreatedAtMs: arg.oldAccount
  });
  else if (op === 'transfer') result = store.transferCoins(arg.fromId, arg.toId, arg.amount, { nowMs: arg.nowMs });
  else if (op === 'grantReward') result = store.grantReward(arg);
  else throw new Error('unknown op ' + op);
  console.log(JSON.stringify({
    ok: result.ok, reason: result.reason || null,
    alreadyGranted: Boolean(result.alreadyGranted),
    balance: result.balance ?? null, executed: Boolean(result.executed),
    fromBalance: result.fromBalance ?? null, toBalance: result.toBalance ?? null
  }));
} finally {
  store.close();
}
`);
  const runs = jobs.map(job => execFileAsync(process.execPath,
    [scriptPath, dbPath, job.op, JSON.stringify(job.arg)], { timeout: 30000 })
    .then(({ stdout }) => JSON.parse(stdout.trim().split('\n').pop())));
  return Promise.all(runs);
}

test('SQLite store: WAL + busy_timeout เปิดอยู่ และข้อมูลอยู่ครบหลังปิด-เปิดใหม่', (t) => {
  const { dbPath, store } = tmpStore(t);
  assert.equal(store.db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
  assert.equal(store.db.prepare('PRAGMA busy_timeout').get().timeout, 5000);
  store.savePlayerState('u1', {
    ...createPlayerState(), coins: 321, pity: 7,
    collection: { mali: 2, galaxy_pink: 1 }, wishlist: ['pu'], claimedSets: ['garden'],
    lastDailyKey: '2026-12-21', packsOpened: 4
  }, { nowMs: NOW });
  store.close();

  const reopened = createCatCardStore({ dbPath });
  t.after(() => { try { reopened.close(); } catch { /* ปิดไปแล้ว */ } });
  const state = reopened.getPlayer('u1');
  assert.equal(state.coins, 321);
  assert.equal(state.pity, 7);
  assert.deepEqual(state.collection, { mali: 2, galaxy_pink: 1 });
  assert.deepEqual(state.wishlist, ['pu']);
  assert.deepEqual(state.claimedSets, ['garden']);
  assert.equal(state.packsOpened, 4);
  assert.deepEqual(reopened.getPlayer('ไม่มีตัวตน'), createPlayerState());
});

test('SQLite store: เปิดซอง/รายวัน/wishlist/อันดับ ใช้รูปผลลัพธ์เดิมและบันทึก ledger+ซีซัน', (t) => {
  const { store } = tmpStore(t);
  const daily = store.claimDaily('u1', { nowMs: NOW, accountCreatedAtMs: OLD_ACCOUNT });
  assert.equal(daily.ok, true);
  assert.equal(daily.balance, CAT_CARDS_CONFIG.dailyCoins);
  assert.equal(store.claimDaily('u1', { nowMs: NOW, accountCreatedAtMs: OLD_ACCOUNT }).ok, false);

  const pack = store.openPack('u1', { rng: seededRng(7), nowMs: NOW });
  assert.equal(pack.ok, true);
  assert.equal(pack.cards.length, CAT_CARDS_CONFIG.cardsPerPack);
  assert.ok(pack.pullId);
  assert.equal(store.getPull(pack.pullId).userId, 'u1');
  assert.deepEqual(store.getPull(pack.pullId).cardIds, pack.cards.map(c => c.id));
  const state = store.getPlayer('u1');
  assert.equal(state.coins, pack.balance);
  assert.equal(state.packsOpened, 1);
  assert.equal(totalCards(state), CAT_CARDS_CONFIG.cardsPerPack);

  const seasonRow = store.db.prepare(
    'SELECT * FROM cat_season_stats WHERE user_id = ?').get('u1');
  assert.equal(seasonRow.season_id, 'cool');
  assert.equal(seasonRow.packs_opened, 1);
  assert.equal(seasonRow.cards_drawn, CAT_CARDS_CONFIG.cardsPerPack);

  const ledgerRows = store.db.prepare(
    'SELECT reason, delta, balance_after FROM cat_coin_ledger WHERE user_id = ? ORDER BY id').all('u1');
  assert.deepEqual(ledgerRows.map(r => r.reason),
    ['daily', 'pack_cost', ...pack.setBonuses.map(() => 'set_bonus')]);
  assert.equal(ledgerRows[ledgerRows.length - 1].balance_after, pack.balance);

  const wish = store.toggleWishlist('u1', 'mali', { nowMs: NOW });
  assert.equal(wish.ok, true);
  assert.equal(wish.added, true);
  assert.deepEqual(store.getPlayer('u1').wishlist, ['mali']);
  assert.equal(store.toggleWishlist('u1', 'mali', { nowMs: NOW }).added, false);

  store.savePlayerState('u2', { ...createPlayerState(), collection: { galaxy_pink: 1 } }, { nowMs: NOW });
  assert.equal(store.rankCollectors(10)[0].userId, 'u2');
  // เหรียญไม่พอเปิดซอง: ปฏิเสธและยอดไม่เปลี่ยน
  const broke = store.openPack('u2', { rng: seededRng(1), nowMs: NOW });
  assert.equal(broke.ok, false);
  assert.equal(store.getPlayer('u2').coins, 0);
});

test('migration จาก JSON เดิม: ข้อมูลครบรวมการ์ดนอกแคตตาล็อก ไฟล์เดิมไม่ถูกแตะ ทำซ้ำไม่ทับ', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-migrate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const jsonPath = path.join(dir, 'cat_cards.json');
  const dbPath = path.join(dir, 'cat_cards.db');
  const legacy = {
    players: {
      '111': {
        coins: 456, pity: 12, collection: { mali: 3, pu: 1, card_from_future: 2 },
        wishlist: ['galaxy_pink', 'card_from_future'], claimedSets: ['garden', 'set_from_future'],
        lastDailyKey: '2026-12-20', tradeDayKey: '2026-12-21', tradesToday: 2,
        packsOpened: 9, updatedAt: '2026-12-21T00:00:00.000Z'
      },
      '222': { ...createPlayerState(), coins: 60, collection: { latte: 1 } }
    },
    trades: {
      t_old: {
        id: 't_old', fromId: '111', toId: '222', giveCardId: 'mali', wantCardId: 'latte',
        status: 'pending', confirmations: { from: true, to: false },
        createdAt: new Date(NOW).toISOString(),
        expiresAt: new Date(NOW + CAT_CARDS_CONFIG.tradeTtlMs).toISOString()
      },
      t_done: {
        id: 't_done', fromId: '222', toId: '111', giveCardId: 'latte', wantCardId: 'pu',
        status: 'executed', confirmations: { from: true, to: true },
        createdAt: new Date(NOW - 3600000).toISOString(),
        expiresAt: new Date(NOW - 2700000).toISOString(),
        executedAt: new Date(NOW - 3000000).toISOString()
      },
      t_broken: { id: 't_broken', status: 'pending' }
    },
    pulls: {
      pull_old: { userId: '111', cardIds: ['mali', 'pu', 'latte'], bestRarity: 'common', at: new Date(NOW).toISOString() }
    }
  };
  const rawBefore = JSON.stringify(legacy, null, 2);
  fs.writeFileSync(jsonPath, rawBefore);

  const report = migrateCatCardsJsonToSqlite({ dbPath, jsonPath });
  assert.equal(report.migrated, true);
  assert.equal(report.players, 2);
  assert.equal(report.trades, 2);
  assert.equal(report.tradesSkipped, 1);
  assert.equal(report.pulls, 1);
  assert.equal(report.unknownCardRows, 1);
  assert.equal(report.backupCreated, true);
  // ไฟล์เดิมและไฟล์สำรองเหมือนเดิมเป๊ะ ไม่ถูกลบ/แก้
  assert.equal(fs.readFileSync(jsonPath, 'utf8'), rawBefore);
  assert.equal(fs.readFileSync(`${jsonPath}.pre-sqlite.bak`, 'utf8'), rawBefore);

  const store = createCatCardStore({ dbPath });
  t.after(() => { try { store.close(); } catch { /* ปิดไปแล้ว */ } });
  const p1 = store.getPlayer('111');
  assert.equal(p1.coins, 456);
  assert.equal(p1.pity, 12);
  assert.deepEqual(p1.collection, { mali: 3, pu: 1 }); // นอกแคตตาล็อกถูกกรองจากมุมมองตรรกะ
  assert.deepEqual(p1.wishlist, ['galaxy_pink']);
  assert.deepEqual(p1.claimedSets, ['garden']);
  assert.equal(p1.tradesToday, 2);
  assert.equal(p1.packsOpened, 9);
  // แต่แถวนอกแคตตาล็อกยังอยู่ใน DB ครบ ไม่สูญข้อมูล
  assert.equal(store.db.prepare(
    "SELECT count FROM cat_collection WHERE user_id = '111' AND card_id = 'card_from_future'"
  ).get().count, 2);
  assert.equal(store.db.prepare(
    "SELECT COUNT(*) AS n FROM cat_wishlist WHERE user_id = '111'").get().n, 2);
  assert.equal(store.db.prepare(
    "SELECT COUNT(*) AS n FROM cat_claimed_sets WHERE user_id = '111'").get().n, 2);
  assert.equal(store.getTrade('t_old').confirmations.from, true);
  assert.equal(store.getTrade('t_done').status, 'executed');
  assert.deepEqual(store.getPull('pull_old').cardIds, ['mali', 'pu', 'latte']);
  assert.deepEqual(Object.keys(store.snapshot().players).sort(), ['111', '222']);

  // เปิดซองหลัง migration ต้องไม่ลบแถวการ์ดนอกแคตตาล็อกทิ้ง
  assert.equal(store.openPack('111', { rng: () => 0, nowMs: NOW }).ok, true);
  assert.equal(store.db.prepare(
    "SELECT count FROM cat_collection WHERE user_id = '111' AND card_id = 'card_from_future'"
  ).get().count, 2);

  // migrate ซ้ำ: ไม่ทำซ้ำและไม่เขียนทับยอดปัจจุบันใน DB
  const coinsNow = store.getPlayer('111').coins;
  const again = store.migrateFromJson(jsonPath);
  assert.equal(again.migrated, false);
  assert.equal(again.alreadyMigrated, true);
  assert.equal(again.changed, false);
  assert.equal(store.getPlayer('111').coins, coinsNow);

  // JSON เปลี่ยนหลัง migrate: รายงาน changed แต่ไม่นำเข้าทับ SQLite
  fs.writeFileSync(jsonPath, JSON.stringify({ players: { '999': { coins: 1 } }, trades: {}, pulls: {} }));
  const changed = store.migrateFromJson(jsonPath);
  assert.equal(changed.alreadyMigrated, true);
  assert.equal(changed.changed, true);
  assert.equal(store.getPlayer('999').coins, 0);
});

test('migration: เปิด store พร้อม jsonPath จะ migrate อัตโนมัติ และ JSON เสียต้องไม่ปิดทั้งระบบ', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-auto-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const jsonPath = path.join(dir, 'cat_cards.json');
  fs.writeFileSync(jsonPath, JSON.stringify({
    players: { u1: { ...createPlayerState(), coins: 99 } }, trades: {}, pulls: {}
  }));
  const store = createCatCardStore({ dbPath: path.join(dir, 'a.db'), jsonPath });
  t.after(() => { try { store.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(store.migrationReport.migrated, true);
  assert.equal(store.getPlayer('u1').coins, 99);

  const brokenPath = path.join(dir, 'broken.json');
  fs.writeFileSync(brokenPath, '{ไม่ใช่ json');
  const brokenStore = createCatCardStore({ dbPath: path.join(dir, 'b.db'), jsonPath: brokenPath });
  t.after(() => { try { brokenStore.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(brokenStore.migrationReport.broken, true);
  assert.match(brokenStore.migrationReport.reason, /JSON เกมการ์ดเดิมเสีย/);
  assert.equal(fs.readFileSync(brokenPath, 'utf8'), '{ไม่ใช่ json');
  assert.equal(fs.readFileSync(brokenStore.migrationReport.brokenBackupPath, 'utf8'), '{ไม่ใช่ json');
  brokenStore.close();
  // ไม่มีไฟล์ JSON เดิม = เริ่มใหม่ได้ ไม่ error
  const fresh = createCatCardStore({
    dbPath: path.join(dir, 'c.db'), jsonPath: path.join(dir, 'ไม่มีไฟล์.json')
  });
  t.after(() => { try { fresh.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(fresh.migrationReport.migrated, false);
});

test('เปิดฐานการ์ดบนเครื่องเผยแพร่: โฟลเดอร์ข้อมูลหายและไฟล์ JSON เดิมว่างเปล่าต้องเปิดได้', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-deploy-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // ชุดเผยแพร่ไม่มี bot/XM_DATA ติดมา (ข้อมูลจริงถูกกันไว้ใน .gitignore)
  const dataDir = path.join(dir, 'bot', 'XM_DATA');
  const fresh = createCatCardStore({
    dbPath: path.join(dataDir, 'cat_cards.db'),
    jsonPath: path.join(dataDir, 'cat_cards.json')
  });
  t.after(() => { try { fresh.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(fresh.getPlayer('u1').coins, 0);
  assert.equal(fs.existsSync(path.join(dataDir, 'cat_cards.db')), true);
  fresh.close();

  // ไฟล์ JSON เดิมว่างเปล่า/มีแต่ช่องว่าง = ไม่มีข้อมูลเดิม ไม่ใช่ไฟล์เสีย
  // เดิมเคสนี้ทำให้ /cat_coins ตอบฐานข้อมูลเปิดไม่สำเร็จซ้ำทุกครั้ง
  for (const [name, content] of [['empty', ''], ['space', '  \n']]) {
    const caseDir = path.join(dir, name);
    fs.mkdirSync(caseDir, { recursive: true });
    const jsonPath = path.join(caseDir, 'cat_cards.json');
    fs.writeFileSync(jsonPath, content);
    const store = createCatCardStore({
      dbPath: path.join(caseDir, 'cat_cards.db'), jsonPath
    });
    t.after(() => { try { store.close(); } catch { /* ปิดไปแล้ว */ } });
    assert.equal(store.migrationReport.migrated, false);
    assert.equal(store.getPlayer('u1').coins, 0);
    // ไฟล์เดิมไม่ถูกแก้หรือลบ
    assert.equal(fs.readFileSync(jsonPath, 'utf8'), content);
    store.close();
  }
});

test('เปิดฐานการ์ดพลาดต้องบอกเส้นทาง และแก้ไฟล์แล้วลองเปิดใหม่ได้ทันที', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-retry-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, 'cat_cards.db');
  const jsonPath = path.join(dir, 'cat_cards.json');
  fs.writeFileSync(jsonPath, '{เสียจริง');
  const brokenStore = createCatCardStore({ dbPath, jsonPath });
  t.after(() => { try { brokenStore.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(brokenStore.migrationReport.broken, true);
  assert.match(brokenStore.migrationReport.reason, /JSON เกมการ์ดเดิมเสีย/);
  brokenStore.close();
  // เจ้าของแก้ไฟล์แล้ว รอบใหม่ย้ายข้อมูลเข้าให้ ไม่ชนล็อกของตัวเอง
  fs.writeFileSync(jsonPath, JSON.stringify({
    players: { u1: { ...createPlayerState(), coins: 55 } }, trades: {}, pulls: {}
  }));
  const store = createCatCardStore({ dbPath, jsonPath });
  t.after(() => { try { store.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(store.getPlayer('u1').coins, 55);
  store.close();

  // โฟลเดอร์ข้อมูลเป็นไฟล์ธรรมดา เปิดไม่ได้ต้องบอกเส้นทางในข้อความ
  const fileDir = path.join(dir, 'XM_DATA');
  fs.writeFileSync(fileDir, 'ไม่ใช่โฟลเดอร์');
  assert.throws(
    () => createCatCardStore({ dbPath: path.join(fileDir, 'cat_cards.db') }),
    new RegExp(`สร้างโฟลเดอร์ข้อมูลการ์ดไม่ได้.*${fileDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
  );
});

test('ฐานการ์ดรุ่นเก่าขาดช่องใหม่: เติมช่องให้ ข้อมูลเดิมอยู่ครบ', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-old-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, 'cat_cards.db');
  const { DatabaseSync } = await import('node:sqlite');
  const old = new DatabaseSync(dbPath);
  old.exec(`
    CREATE TABLE cat_players (
      user_id TEXT PRIMARY KEY, coins INTEGER NOT NULL DEFAULT 0,
      pity INTEGER NOT NULL DEFAULT 0
    );
    INSERT INTO cat_players (user_id, coins, pity) VALUES ('u-old', 432, 5);
    CREATE TABLE cat_pulls (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL
    );
  `);
  old.close();

  const store = createCatCardStore({ dbPath });
  t.after(() => { try { store.close(); } catch { /* ปิดไปแล้ว */ } });
  const player = store.getPlayer('u-old');
  assert.equal(player.coins, 432);
  assert.equal(player.pity, 5);
  assert.equal(player.packsOpened, 0);
  store.close();
});

test('เส้นทางโฟลเดอร์ข้อมูลสัมพัทธ์ยึดรากโปรเจกต์ ไม่ยึด cwd ของโปรเซส', () => {
  const root = path.join(path.sep, 'srv', 'meovvverse');
  const fallbackDir = path.join(root, 'bot', 'XM_DATA');
  // ฝั่งเว็บ baseDir = รากโปรเจกต์ ฝั่งบอทก็ยึดรากเดียวกัน
  // ค่าสัมพัทธ์ตัวเดียวกันจึงได้โฟลเดอร์เดียวกันทั้งสองโปรเซส
  assert.equal(
    resolveCatCardDataDir({ configured: 'data', baseDir: root, fallbackDir }),
    path.join(root, 'data')
  );
  assert.equal(
    resolveCatCardDataDir({ configured: '  ', baseDir: root, fallbackDir }),
    fallbackDir
  );
  assert.equal(
    resolveCatCardDataDir({ configured: '', baseDir: root, fallbackDir }),
    fallbackDir
  );
  const absolute = path.join(path.sep, 'var', 'lib', 'meovv');
  assert.equal(
    resolveCatCardDataDir({ configured: absolute, baseDir: root, fallbackDir }),
    absolute
  );
});

test('ตารางเก่าขาดช่องทุกตาราง แถวซ้ำและค่า NULL: เปิดได้ ข้อมูลเดิมไม่หาย กดเหรียญและเปิดซองได้', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-partial-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, 'cat_cards.db');
  const { DatabaseSync } = await import('node:sqlite');
  const old = new DatabaseSync(dbPath);
  // ตารางรุ่นก่อนแบบขาดช่องที่ดัชนีและคำสั่งรุ่นนี้ใช้ ไม่มีคีย์หลัก
  // มีแถวซ้ำคีย์เดียวกันและค่า NULL ปนอยู่ เหมือนไฟล์บนเครื่องเผยแพร่ที่ค้างมานาน
  old.exec(`
    CREATE TABLE cat_meta (key TEXT);
    INSERT INTO cat_meta VALUES ('schema_version'), ('schema_version');
    CREATE TABLE cat_players (user_id TEXT, coins INTEGER, pity INTEGER);
    INSERT INTO cat_players VALUES ('u-old', 432, 5), ('u-old', 500, NULL), ('u-null', NULL, NULL);
    CREATE TABLE cat_collection (user_id TEXT, card_id TEXT, count INTEGER);
    INSERT INTO cat_collection VALUES ('u-old', 'mali', 2), ('u-old', 'mali', 3);
    CREATE TABLE cat_trades (id TEXT, from_id TEXT, to_id TEXT);
    CREATE TABLE cat_pulls (id TEXT, user_id TEXT);
    CREATE TABLE cat_season_stats (user_id TEXT, season_id TEXT);
    CREATE TABLE cat_coin_ledger (id INTEGER, user_id TEXT);
    CREATE TABLE cat_reward_grants (id TEXT, user_id TEXT);
    CREATE TABLE cat_titles (user_id TEXT, title TEXT);
    CREATE TABLE cat_badges (user_id TEXT, badge TEXT);
    CREATE TABLE cat_card_copies (copy_id INTEGER, user_id TEXT, card_id TEXT);
    CREATE TABLE cat_print_counters (card_id TEXT);
    CREATE TABLE cat_frames_owned (user_id TEXT, frame_id TEXT);
    CREATE TABLE cat_card_tags (user_id TEXT, card_id TEXT, tag TEXT);
    CREATE TABLE cat_drops (id TEXT, user_id TEXT, created_at TEXT, expires_at TEXT);
  `);
  old.close();

  const store = createCatCardStore({ dbPath });
  t.after(() => { try { store.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(store.healthCheck().ok, true);
  // ผู้เล่นซ้ำรวมเป็นแถวเดียว ยอดสูงสุดอยู่ครบ ไม่ปั้นเหรียญจากการบวก
  assert.equal(store.getPlayer('u-old').coins, 500);
  assert.equal(store.getPlayer('u-null').coins, 0);
  // จำนวนการ์ดซ้ำสองแถวบวกกันครบ ไม่หายไปกับแถวที่ถูกรวม
  assert.equal(store.db.prepare(
    "SELECT count FROM cat_collection WHERE user_id = 'u-old' AND card_id = 'mali'"
  ).get().count, 5);
  const daily = store.claimDaily('u-old', { nowMs: NOW, accountCreatedAtMs: OLD_ACCOUNT });
  assert.equal(daily.ok, true);
  assert.equal(daily.balance, 500 + CAT_CARDS_CONFIG.dailyCoins);
  const pack = store.openPack('u-old', { rng: () => 0, nowMs: NOW });
  assert.equal(pack.ok, true);
  store.close();
  // เปิดซ้ำรอบสองต้องผ่านเหมือนเดิม ไม่พังเพราะดัชนีที่เพิ่งสร้าง
  const again = createCatCardStore({ dbPath });
  t.after(() => { try { again.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(again.getPlayer('u-old').coins, pack.balance);
  again.close();
});

test('ไฟล์ JSON เดิมมี BOM เป็น null เป็น [] หรือเป็นโฟลเดอร์: เปิดฐานได้ ข้อมูลใน BOM ไม่หาย', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-jsonforms-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cases = [
    ['bom', '\uFEFF' + JSON.stringify({ players: { u1: { coins: 321 } }, trades: {}, pulls: {} }), 321],
    ['null', 'null', 0],
    ['empty-array', '[]', 0]
  ];
  for (const [name, content, coins] of cases) {
    const caseDir = path.join(dir, name);
    fs.mkdirSync(caseDir, { recursive: true });
    const jsonPath = path.join(caseDir, 'cat_cards.json');
    fs.writeFileSync(jsonPath, content);
    const store = createCatCardStore({ dbPath: path.join(caseDir, 'cat_cards.db'), jsonPath });
    t.after(() => { try { store.close(); } catch { /* ปิดไปแล้ว */ } });
    assert.equal(store.getPlayer('u1').coins, coins, name);
    assert.equal(fs.readFileSync(jsonPath, 'utf8'), content, `${name}: ไฟล์เดิมต้องไม่ถูกแตะ`);
    store.close();
  }
  const dirCase = path.join(dir, 'json-is-dir');
  fs.mkdirSync(path.join(dirCase, 'cat_cards.json'), { recursive: true });
  const store = createCatCardStore({
    dbPath: path.join(dirCase, 'cat_cards.db'),
    jsonPath: path.join(dirCase, 'cat_cards.json')
  });
  t.after(() => { try { store.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(store.getPlayer('u1').coins, 0);
  store.close();
});

test('ไฟล์ชื่อ cat_cards.db แต่เนื้อในไม่ใช่ SQLite: ย้ายเก็บสำรอง กู้ข้อมูล JSON ข้างใน ไม่ลบไฟล์เดิม', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-notsqlite-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // เนื้อในเป็น JSON ผู้เล่นเดิมที่วางชื่อไฟล์ผิด
  const jsonDbPath = path.join(dir, 'a', 'cat_cards.db');
  fs.mkdirSync(path.dirname(jsonDbPath), { recursive: true });
  const legacy = JSON.stringify({ players: { u1: { coins: 654 } }, trades: {}, pulls: {} });
  fs.writeFileSync(jsonDbPath, legacy);
  const recovered = createCatCardStore({ dbPath: jsonDbPath });
  t.after(() => { try { recovered.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(recovered.getPlayer('u1').coins, 654);
  assert.equal(recovered.openReport.recoveredPlayers, 1);
  assert.equal(fs.readFileSync(recovered.openReport.backupPath, 'utf8'), legacy);
  recovered.close();

  // เนื้อในเป็นหน้า error ของโฮสต์ ไม่มีข้อมูลผู้เล่น เปิดฐานใหม่ได้
  // ไฟล์เดิมย้ายเก็บไว้ให้ตรวจ ไม่ถูกลบหรือเขียนทับ
  const htmlDbPath = path.join(dir, 'b', 'cat_cards.db');
  fs.mkdirSync(path.dirname(htmlDbPath), { recursive: true });
  fs.writeFileSync(htmlDbPath, '<html>404</html>');
  const fresh = createCatCardStore({ dbPath: htmlDbPath });
  t.after(() => { try { fresh.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(fresh.getPlayer('u1').coins, 0);
  assert.equal(fresh.openReport.recoveredPlayers, 0);
  assert.equal(fs.readFileSync(fresh.openReport.backupPath, 'utf8'), '<html>404</html>');
  fresh.close();

  // โฟลเดอร์เปล่าชื่อเดียวกับไฟล์ฐานข้อมูล เอาออกแล้วเปิดได้
  const emptyDirDbPath = path.join(dir, 'c', 'cat_cards.db');
  fs.mkdirSync(emptyDirDbPath, { recursive: true });
  const fromDir = createCatCardStore({ dbPath: emptyDirDbPath });
  t.after(() => { try { fromDir.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(fromDir.healthCheck().ok, true);
  fromDir.close();

  // โฟลเดอร์ที่มีของข้างใน ไม่แตะต้อง บอกสาเหตุให้ชัด
  const fullDirDbPath = path.join(dir, 'd', 'cat_cards.db');
  fs.mkdirSync(fullDirDbPath, { recursive: true });
  fs.writeFileSync(path.join(fullDirDbPath, 'keep.txt'), 'ของเดิม');
  assert.throws(
    () => createCatCardStore({ dbPath: fullDirDbPath }),
    /เป็นโฟลเดอร์และมีไฟล์ข้างใน/
  );
  assert.equal(fs.readFileSync(path.join(fullDirDbPath, 'keep.txt'), 'utf8'), 'ของเดิม');
});

test('เส้นทางโฟลเดอร์ข้อมูลติดเครื่องหมายคำพูดมา ต้องถอดออกก่อนใช้', () => {
  const root = path.join(path.sep, 'srv', 'meovvverse');
  const fallbackDir = path.join(root, 'bot', 'XM_DATA');
  assert.equal(
    resolveCatCardDataDir({ configured: '"data"', baseDir: root, fallbackDir }),
    path.join(root, 'data')
  );
  assert.equal(
    resolveCatCardDataDir({ configured: " 'bot/XM_DATA' ", baseDir: root, fallbackDir }),
    path.join(root, 'bot', 'XM_DATA')
  );
});

test('เทรดผ่าน store: เสนอ-ยืนยันสองฝ่าย-แลก atomic และเทรดซ้ำ/การ์ดหายถูกปฏิเสธ', (t) => {
  const { store } = tmpStore(t);
  store.savePlayerState('111', { ...createPlayerState(), collection: { mali: 1 } }, { nowMs: NOW });
  store.savePlayerState('222', { ...createPlayerState(), collection: { pu: 1 } }, { nowMs: NOW });

  // เสนอเทรดการ์ดที่ตัวเองไม่มี ต้องถูกปฏิเสธตั้งแต่สร้าง
  assert.equal(store.createTrade({
    id: 'bad', fromId: '111', toId: '222', giveCardId: 'latte', wantCardId: 'pu', nowMs: NOW
  }).ok, false);

  const created = store.createTrade({
    id: 't1', fromId: '111', toId: '222', giveCardId: 'mali', wantCardId: 'pu', nowMs: NOW
  });
  assert.equal(created.ok, true);
  assert.equal(store.createTrade({
    id: 't1', fromId: '111', toId: '222', giveCardId: 'mali', wantCardId: 'pu', nowMs: NOW
  }).ok, false); // รหัสซ้ำ

  const waiting = store.confirmTrade('t1', '111', { nowMs: NOW });
  assert.equal(waiting.ok, true);
  assert.equal(waiting.waiting, true);
  assert.deepEqual(store.getPlayer('111').collection, { mali: 1 }); // ยังไม่แลก

  const done = store.confirmTrade('t1', '222', {
    nowMs: NOW, fromAccountCreatedAtMs: OLD_ACCOUNT, toAccountCreatedAtMs: OLD_ACCOUNT
  });
  assert.equal(done.ok, true);
  assert.equal(done.executed, true);
  assert.deepEqual(store.getPlayer('111').collection, { pu: 1 });
  assert.deepEqual(store.getPlayer('222').collection, { mali: 1 });
  assert.equal(store.getTrade('t1').status, 'executed');
  // ยืนยันซ้ำหลังแลกแล้วต้องไม่แลกซ้ำ
  assert.equal(store.confirmTrade('t1', '222', { nowMs: NOW }).ok, false);
  assert.deepEqual(store.getPlayer('111').collection, { pu: 1 });

  // การ์ดหายก่อนแลกจริง: ยืนยันครบแต่แลกไม่ได้ สถานะการ์ดทั้งสองฝ่ายไม่เปลี่ยน
  store.savePlayerState('111', { ...createPlayerState(), collection: { latte: 1 } }, { nowMs: NOW });
  store.savePlayerState('222', { ...createPlayerState(), collection: { sai: 1 } }, { nowMs: NOW });
  store.createTrade({ id: 't2', fromId: '111', toId: '222', giveCardId: 'latte', wantCardId: 'sai', nowMs: NOW });
  store.confirmTrade('t2', '111', { nowMs: NOW });
  store.savePlayerState('111', { ...createPlayerState(), collection: {} }, { nowMs: NOW }); // การ์ดหาย
  const failed = store.confirmTrade('t2', '222', {
    nowMs: NOW, fromAccountCreatedAtMs: OLD_ACCOUNT, toAccountCreatedAtMs: OLD_ACCOUNT
  });
  assert.equal(failed.ok, false);
  assert.deepEqual(store.getPlayer('222').collection, { sai: 1 });
  assert.equal(store.getTrade('t2').status, 'pending');
  assert.equal(store.cancelTrade('t2', '222', { nowMs: NOW }).ok, true);
  assert.equal(store.listTradesForUser('111', { nowMs: NOW }).length, 0);
});

test('rollback: pullId ซ้ำและ ledger พังกลาง transaction ต้องไม่เหลือร่องรอยครึ่งทาง', (t) => {
  const { store } = tmpStore(t);
  store.savePlayerState('u1', { ...createPlayerState(), coins: 1000 }, { nowMs: NOW });
  const first = store.openPack('u1', { rng: () => 0, nowMs: NOW, pullId: 'dup-pull' });
  assert.equal(first.ok, true);
  const afterFirst = store.getPlayer('u1');

  // pullId เดิมซ้ำ = ชน UNIQUE ตอนท้าย transaction หลังหักเหรียญ/เพิ่มการ์ดไปแล้ว
  // ต้อง rollback ทั้งก้อน: เหรียญ การ์ด packsOpened และ ledger เท่าเดิม
  const dup = store.openPack('u1', { rng: () => 0, nowMs: NOW, pullId: 'dup-pull' });
  assert.equal(dup.ok, false);
  assert.deepEqual(store.getPlayer('u1'), afterFirst);
  assert.equal(store.db.prepare(
    "SELECT COUNT(*) AS n FROM cat_coin_ledger WHERE reason = 'pack_cost'").get().n, 1);

  // บังคับให้การเขียน ledger พังกลางโอนเหรียญ (trigger RAISE ABORT)
  // ยอดทั้งสองฝ่ายต้องกลับไปเท่าเดิม ไม่หักฝ่ายเดียว
  store.savePlayerState('u2', { ...createPlayerState(), coins: 50 }, { nowMs: NOW });
  store.db.exec(`CREATE TRIGGER fail_ledger BEFORE INSERT ON cat_coin_ledger
    BEGIN SELECT RAISE(ABORT, 'forced failure'); END`);
  assert.throws(() => store.transferCoins('u1', 'u2', 100, { nowMs: NOW }), /forced failure/);
  assert.equal(store.getPlayer('u1').coins, afterFirst.coins);
  assert.equal(store.getPlayer('u2').coins, 50);
  store.db.exec('DROP TRIGGER fail_ledger');
  const moved = store.transferCoins('u1', 'u2', 100, { nowMs: NOW });
  assert.equal(moved.ok, true);
  assert.equal(moved.fromBalance, afterFirst.coins - 100);
  assert.equal(moved.toBalance, 150);
  // โอนเกินยอด/โอนให้ตัวเอง: ปฏิเสธ ยอดไม่ติดลบและไม่เปลี่ยน
  assert.equal(store.transferCoins('u2', 'u1', 99999, { nowMs: NOW }).ok, false);
  assert.equal(store.transferCoins('u2', 'u2', 1, { nowMs: NOW }).ok, false);
  assert.equal(store.getPlayer('u2').coins, 150);
});

test('เปิดซองพร้อมกันหลายโปรเซส: เหรียญพอ 3 ซอง ต้องสำเร็จพอดี 3 ยอดจบที่ 0 ไม่ติดลบ', async (t) => {
  const { dir, dbPath, store } = tmpStore(t);
  store.savePlayerState('u1', {
    ...createPlayerState(), coins: CAT_CARDS_CONFIG.packCost * 3,
    claimedSets: CARD_SETS.map(s => s.id) // ปิดโบนัสครบชุดให้ยอดคาดเดาได้เป๊ะ
  }, { nowMs: NOW });
  store.close();

  const jobs = Array.from({ length: 8 }, () => ({
    op: 'openPack', arg: { userId: 'u1', nowMs: NOW }
  }));
  const results = await runWorkers(dir, dbPath, jobs);
  assert.equal(results.filter(r => r.ok).length, 3);
  assert.equal(results.filter(r => !r.ok).length, 5);

  const check = createCatCardStore({ dbPath });
  t.after(() => { try { check.close(); } catch { /* ปิดไปแล้ว */ } });
  const state = check.getPlayer('u1');
  assert.equal(state.coins, 0);
  assert.equal(state.packsOpened, 3);
  assert.equal(totalCards(state), 3 * CAT_CARDS_CONFIG.cardsPerPack);
  assert.equal(check.db.prepare(
    "SELECT COUNT(*) AS n FROM cat_coin_ledger WHERE reason = 'pack_cost'").get().n, 3);
});

test('รับเหรียญรายวันพร้อมกันหลายโปรเซส: สำเร็จครั้งเดียวเท่านั้น', async (t) => {
  const { dir, dbPath, store } = tmpStore(t);
  store.close();
  const jobs = Array.from({ length: 6 }, () => ({
    op: 'claimDaily', arg: { userId: 'u1', nowMs: NOW, accountCreatedAtMs: OLD_ACCOUNT }
  }));
  const results = await runWorkers(dir, dbPath, jobs);
  assert.equal(results.filter(r => r.ok).length, 1);
  const check = createCatCardStore({ dbPath });
  t.after(() => { try { check.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(check.getPlayer('u1').coins, CAT_CARDS_CONFIG.dailyCoins);
});

test('โอนเหรียญพร้อมกันหลายโปรเซส: ยอดรวมคงที่ ไม่ติดลบ สำเร็จเท่าที่เงินพอ', async (t) => {
  const { dir, dbPath, store } = tmpStore(t);
  store.savePlayerState('sender', { ...createPlayerState(), coins: 100 }, { nowMs: NOW });
  store.savePlayerState('receiver', createPlayerState(), { nowMs: NOW });
  store.close();

  const jobs = Array.from({ length: 8 }, () => ({
    op: 'transfer', arg: { fromId: 'sender', toId: 'receiver', amount: 30, nowMs: NOW }
  }));
  const results = await runWorkers(dir, dbPath, jobs);
  assert.equal(results.filter(r => r.ok).length, 3); // 100 / 30 = 3 ครั้งพอดี

  const check = createCatCardStore({ dbPath });
  t.after(() => { try { check.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(check.getPlayer('sender').coins, 10);
  assert.equal(check.getPlayer('receiver').coins, 90);
  assert.equal(check.db.prepare(
    "SELECT COALESCE(SUM(delta), 0) AS s FROM cat_coin_ledger").get().s, 0);
});

test('เทรดพร้อมกันหลายโปรเซสแย่งการ์ดใบเดียวกัน: แลกสำเร็จรายการเดียว การ์ดไม่หายไม่ซ้ำ', async (t) => {
  const { dir, dbPath, store } = tmpStore(t);
  store.savePlayerState('111', { ...createPlayerState(), collection: { mali: 1 } }, { nowMs: NOW });
  store.savePlayerState('222', { ...createPlayerState(), collection: { pu: 1 } }, { nowMs: NOW });
  store.savePlayerState('333', { ...createPlayerState(), collection: { latte: 1 } }, { nowMs: NOW });
  // สองรายการเทรดแย่ง mali ใบเดียวของ 111 ผู้เสนอยืนยันทั้งคู่แล้ว
  store.createTrade({ id: 'race1', fromId: '111', toId: '222', giveCardId: 'mali', wantCardId: 'pu', nowMs: NOW });
  store.createTrade({ id: 'race2', fromId: '111', toId: '333', giveCardId: 'mali', wantCardId: 'latte', nowMs: NOW });
  store.confirmTrade('race1', '111', { nowMs: NOW });
  store.confirmTrade('race2', '111', { nowMs: NOW });
  store.close();

  const results = await runWorkers(dir, dbPath, [
    { op: 'confirmTrade', arg: { tradeId: 'race1', actorId: '222', nowMs: NOW, oldAccount: OLD_ACCOUNT } },
    { op: 'confirmTrade', arg: { tradeId: 'race2', actorId: '333', nowMs: NOW, oldAccount: OLD_ACCOUNT } }
  ]);
  assert.equal(results.filter(r => r.ok && r.executed).length, 1);
  assert.equal(results.filter(r => !r.ok).length, 1);

  const check = createCatCardStore({ dbPath });
  t.after(() => { try { check.close(); } catch { /* ปิดไปแล้ว */ } });
  const states = ['111', '222', '333'].map(id => check.getPlayer(id));
  const countOf = cardId => states.reduce((s, st) => s + (st.collection[cardId] || 0), 0);
  assert.equal(countOf('mali'), 1);
  assert.equal(countOf('pu'), 1);
  assert.equal(countOf('latte'), 1);
  assert.equal(states.reduce((s, st) => s + totalCards(st), 0), 3);
  const statuses = [check.getTrade('race1').status, check.getTrade('race2').status].sort();
  assert.deepEqual(statuses, ['executed', 'pending']);
});

test('grantReward: มอบเหรียญ+การ์ด+ฉายา+ตราจริงครั้งเดียว เรียกซ้ำ id เดิมไม่จ่ายซ้ำ', (t) => {
  const { store } = tmpStore(t);
  const reward = {
    id: 'pass:S1:free:30:u1', userId: 'u1', kind: 'pass_reward',
    coins: 90, cardId: 'songkran', title: 'ปรมาจารย์อุ้งเท้า', badge: '👑', nowMs: NOW
  };
  const first = store.grantReward(reward);
  assert.equal(first.ok, true);
  assert.equal(first.alreadyGranted, false);
  assert.equal(first.balance, 90);
  assert.equal(store.getPlayer('u1').collection.songkran, 1);

  const again = store.grantReward(reward);
  assert.equal(again.ok, true);
  assert.equal(again.alreadyGranted, true);
  const state = store.getPlayer('u1');
  assert.equal(state.coins, 90); // เหรียญไม่ซ้ำ
  assert.equal(state.collection.songkran, 1); // การ์ดไม่ซ้ำ
  const rewards = store.getPlayerRewards('u1');
  assert.deepEqual(rewards.titles.map(x => x.title), ['ปรมาจารย์อุ้งเท้า']);
  assert.deepEqual(rewards.badges.map(x => x.badge), ['👑']);
  assert.equal(rewards.grants.length, 1);

  // รางวัลคนละชิ้นให้ฉายาเดิม: ฉายาไม่ซ้ำ แต่เหรียญ/ตราใหม่มอบได้
  const second = store.grantReward({
    id: 'season_end:S1:u1', userId: 'u1', kind: 'season_end',
    coins: 600, title: 'ปรมาจารย์อุ้งเท้า', badge: '🏆', nowMs: NOW
  });
  assert.equal(second.alreadyGranted, false);
  assert.equal(store.getPlayer('u1').coins, 690);
  assert.equal(store.getPlayerRewards('u1').titles.length, 1);
  assert.deepEqual(store.getPlayerRewards('u1').badges.map(x => x.badge).sort(), ['🏆', '👑'].sort());

  assert.equal(store.grantReward({ id: 'x', userId: 'u1', cardId: 'ไม่มีการ์ดนี้' }).ok, false);
  assert.equal(store.grantReward({ userId: 'u1', coins: 10 }).ok, false);
  assert.equal(store.grantReward({ id: 'y', userId: 'u1' }).ok, false);
});

test('grantReward race ข้ามโปรเซส id เดียวกัน: มอบจริงครั้งเดียว ไม่หายไม่ซ้ำ', async (t) => {
  const { dir, dbPath, store } = tmpStore(t);
  store.close();
  const arg = {
    id: 'pass:S1:premium:30:u9', userId: 'u9', kind: 'pass_reward',
    coins: 180, cardId: 'mok', title: 'ตำนานหมอกยามเช้า', badge: '🌸', nowMs: NOW
  };
  const results = await runWorkers(dir, dbPath, [
    { op: 'grantReward', arg },
    { op: 'grantReward', arg },
    { op: 'grantReward', arg }
  ]);
  assert.equal(results.filter(r => r.ok && !r.alreadyGranted).length, 1);
  assert.equal(results.filter(r => r.ok && r.alreadyGranted).length, 2);

  const check = createCatCardStore({ dbPath });
  t.after(() => { try { check.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(check.getPlayer('u9').coins, 180);
  assert.equal(check.getPlayer('u9').collection.mok, 1);
  assert.equal(check.getPlayerRewards('u9').grants.length, 1);
  assert.deepEqual(check.getPlayerRewards('u9').titles.map(x => x.title), ['ตำนานหมอกยามเช้า']);
});


test('ธีมต้นฉบับ: ซองหลักไม่มีการ์ดชุดเดิม แต่ของสะสมเดิมยังอยู่ครบ', async () => {
  const { MAIN_CARDS, LEGACY_CARDS, cardsInPool, normalizePlayerState } = await import('./catCards.js');
  assert.ok(MAIN_CARDS.length >= 24);
  assert.ok(MAIN_CARDS.every(c => c.theme === 'luma' && c.character && c.palette.length));
  assert.ok(cardsInPool('cool').every(c => c.theme === 'luma'));
  assert.ok(LEGACY_CARDS.length >= 24 && LEGACY_CARDS.every(c => c.special));
  const kept = normalizePlayerState({ coins: 10, collection: { mali: 2, luma_prao: 1 }, wishlist: ['mali'] });
  assert.equal(kept.collection.mali, 2);
  assert.equal(kept.collection.luma_prao, 1);
  assert.deepEqual(kept.wishlist, ['mali']);
});

// ---------- ดรอปเลือกหนึ่งจากสาม / เลขพิมพ์ / สภาพ / กรอบ / แท็ก / ย่อย ----------
test('ดรอป: เห็นสามใบก่อนเลือก ใบที่เลือกเข้าคลังพร้อมเลขพิมพ์และสภาพ', () => {
  const store = createCatCardStore({ dbPath: ':memory:' });
  store.addCoins('u1', 500, { nowMs: NOW });
  const drop = store.startDrop('u1', { rng: seededRng(7), nowMs: NOW, dropId: 'drop-1' });
  assert.equal(drop.ok, true);
  assert.equal(drop.choices.length, 3);
  assert.equal(drop.balance, 500 - CAT_CARDS_CONFIG.dropCost);
  // มีดรอปค้าง เริ่มใหม่ไม่ได้และไม่หักเหรียญซ้ำ
  const again = store.startDrop('u1', { rng: seededRng(8), nowMs: NOW });
  assert.equal(again.ok, false);
  assert.equal(store.getPlayer('u1').coins, drop.balance);
  // เลือกใบที่ไม่ได้อยู่ในสามใบไม่ได้
  const notChoice = CAT_CARDS.find(c => !drop.choices.some(x => x.id === c.id));
  assert.equal(store.claimDrop('u1', 'drop-1', notChoice.id, { nowMs: NOW }).ok, false);
  const chosen = drop.choices[1];
  const claimed = store.claimDrop('u1', 'drop-1', chosen.id, { rng: seededRng(9), nowMs: NOW });
  assert.equal(claimed.ok, true);
  assert.equal(store.getPlayer('u1').collection[chosen.id], 1);
  assert.ok(claimed.card.printNo >= 1);
  assert.ok(CARD_CONDITIONS.some(c => c.id === claimed.card.condition));
  // เลือกซ้ำไม่ได้ การ์ดไม่เพิ่ม
  assert.equal(store.claimDrop('u1', 'drop-1', chosen.id, { nowMs: NOW }).ok, false);
  assert.equal(store.getPlayer('u1').collection[chosen.id], 1);
  store.close();
});

test('ดรอปหมดเวลาโดยไม่เลือก คืนเหรียญเต็มจำนวนครั้งเดียว', () => {
  const store = createCatCardStore({ dbPath: ':memory:' });
  store.addCoins('u1', 200, { nowMs: NOW });
  const drop = store.startDrop('u1', { rng: seededRng(3), nowMs: NOW, dropId: 'drop-x' });
  assert.equal(drop.ok, true);
  const later = NOW + CAT_CARDS_CONFIG.dropTtlMs + 1000;
  const claimed = store.claimDrop('u1', 'drop-x', drop.choices[0].id, { nowMs: later });
  assert.equal(claimed.ok, false);
  assert.equal(store.getPlayer('u1').coins, 200);
  store.prune(later + 1000);
  assert.equal(store.getPlayer('u1').coins, 200); // ไม่คืนซ้ำ
  store.close();
});

test('ของสะสมเดิมไม่หาย: ใบเก่าได้เลขพิมพ์ตอนเปิดคลัง จำนวนรวมเท่าเดิม', () => {
  const store = createCatCardStore({ dbPath: ':memory:' });
  store.savePlayerState('u1', {
    ...createPlayerState(), coins: 10,
    collection: { luma_prao: 2, mali: 1 }
  }, { nowMs: NOW });
  const copies = store.listCopies('u1', { nowMs: NOW });
  assert.equal(copies.length, 3);
  assert.equal(new Set(copies.map(c => `${c.cardId}#${c.printNo}`)).size, 3);
  assert.ok(copies.every(c => c.condition === 'standard'));
  assert.equal(store.getPlayer('u1').collection.luma_prao, 2);
  assert.equal(store.getPlayer('u1').collection.mali, 1);
  store.close();
});

test('เปิดซองได้เลขพิมพ์เรียงต่อกัน สภาพสุ่มตามเรตที่ประกาศ', () => {
  const store = createCatCardStore({ dbPath: ':memory:' });
  store.addCoins('u1', 1000, { nowMs: NOW });
  const pack = store.openPack('u1', { rng: seededRng(11), nowMs: NOW });
  assert.equal(pack.ok, true);
  for (const c of pack.cards) {
    assert.ok(c.printNo >= 1);
    assert.ok(CARD_CONDITIONS.some(x => x.id === c.condition));
  }
  assert.equal(store.listCopies('u1', { nowMs: NOW }).length, 3);
  assert.equal(rollCondition(() => 0), 'mint');
  assert.equal(rollCondition(() => 0.999), 'worn');
  store.close();
});

test('ย่อยการ์ด: ได้เหรียญตามระดับและสภาพ ใบสุดท้ายย่อยไม่ได้', () => {
  assert.ok(dismantleValue('luma_pink_sky', 'mint') > dismantleValue('luma_pink_sky', 'worn'));
  assert.ok(dismantleValue('luma_pink_sky') > dismantleValue('luma_prao'));
  const store = createCatCardStore({ dbPath: ':memory:' });
  store.savePlayerState('u1', {
    ...createPlayerState(), coins: 0, collection: { luma_prao: 3 }
  }, { nowMs: NOW });
  assert.equal(planDismantle(store.getPlayer('u1'), 'luma_prao', 3).ok, false);
  const res = store.dismantle('u1', 'luma_prao', 2, { nowMs: NOW });
  assert.equal(res.ok, true);
  assert.equal(res.ownedAfter, 1);
  assert.equal(res.balance, res.gained);
  assert.equal(store.listCopies('u1', { nowMs: NOW }).length, 1);
  assert.equal(store.dismantle('u1', 'luma_prao', 1, { nowMs: NOW }).ok, false);
  store.close();
});

test('กรอบและสี: ซื้อครั้งเดียว ใส่ถอดได้ ไม่ซื้อใส่ไม่ได้', () => {
  const store = createCatCardStore({ dbPath: ':memory:' });
  store.savePlayerState('u1', {
    ...createPlayerState(), coins: 1000, collection: { luma_prao: 1 }
  }, { nowMs: NOW });
  const [copy] = store.listCopies('u1', { nowMs: NOW });
  assert.equal(copy.frame.id, 'rarity_common'); // ขอบตามระดับก่อนซื้อกรอบ
  assert.equal(store.equipFrame('u1', copy.copyId, 'frame_gold', { nowMs: NOW }).ok, false);
  const bought = store.buyFrame('u1', 'frame_gold', { nowMs: NOW });
  assert.equal(bought.ok, true);
  assert.equal(bought.balance, 1000 - CARD_FRAMES.find(f => f.id === 'frame_gold').coins);
  assert.equal(store.buyFrame('u1', 'frame_gold', { nowMs: NOW }).ok, false);
  const equipped = store.equipFrame('u1', copy.copyId, 'frame_gold', { nowMs: NOW });
  assert.equal(equipped.ok, true);
  assert.equal(equipped.copy.frame.color, '#f59e0b');
  const removed = store.equipFrame('u1', copy.copyId, null, { nowMs: NOW });
  assert.equal(removed.copy.frame.id, 'rarity_common');
  assert.equal(store.listFrames('u1').find(f => f.id === 'frame_gold').owned, true);
  store.close();
});

test('แท็กคลัง: ติด เอาออก กรองตามแท็ก และเพดานต่อใบ', () => {
  const store = createCatCardStore({ dbPath: ':memory:' });
  store.savePlayerState('u1', {
    ...createPlayerState(), collection: { luma_prao: 1, luma_thian: 1 }
  }, { nowMs: NOW });
  assert.equal(cleanTagName('  ใบ   โปรด '), 'ใบ โปรด');
  assert.equal(store.addTag('u1', 'luma_prao', 'ใบโปรด').ok, true);
  assert.equal(store.addTag('u1', 'bell_arin', 'ใบโปรด').ok, false); // ยังไม่มีใบนี้
  const filtered = filterCollection(store.getPlayer('u1'), {
    tag: 'ใบโปรด', tagsByCard: store.listTags('u1')
  });
  assert.deepEqual(filtered.map(c => c.id), ['luma_prao']);
  for (let i = 0; i < CAT_CARDS_CONFIG.tagMaxPerCard; i += 1) {
    store.addTag('u1', 'luma_thian', `แท็ก${i}`);
  }
  assert.equal(store.addTag('u1', 'luma_thian', 'เกินเพดาน').ok, false);
  assert.equal(store.removeTag('u1', 'luma_prao', 'ใบโปรด').removed, true);
  assert.deepEqual(store.listTags('u1').luma_prao, undefined);
  store.close();
});

test('รายการอยากได้: เช็กใบที่โผล่และหาคู่เทรดที่ถือใบซ้ำตรง wishlist', () => {
  const me = { ...createPlayerState(), wishlist: ['luma_nara'], collection: { port_wind: 2 } };
  assert.deepEqual(wishlistHits(me, ['luma_prao', 'luma_nara']), ['luma_nara']);
  const matches = findWishlistMatches({
    me,
    other: { ...createPlayerState(), wishlist: ['port_wind'], collection: { luma_nara: 2 } },
    solo: { ...createPlayerState(), collection: { luma_nara: 1 } }
  }, 'me');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].userId, 'other');
  assert.equal(matches[0].mutual, true);
  const drawn = drawDropChoices(me, { rng: seededRng(5), nowMs: NOW });
  assert.equal(drawn.choices.length, 3);
  assert.ok(drawn.choices.every(c => typeof c.wishlist === 'boolean'));
});

test('เทรดย้ายใบจริง เลขพิมพ์ติดใบไปหาเจ้าของใหม่', () => {
  const store = createCatCardStore({ dbPath: ':memory:' });
  store.savePlayerState('a', { ...createPlayerState(), collection: { luma_prao: 1 } }, { nowMs: NOW });
  store.savePlayerState('b', { ...createPlayerState(), collection: { luma_thian: 1 } }, { nowMs: NOW });
  const before = store.listCopies('a', { nowMs: NOW })[0];
  const created = store.createTrade({
    id: 't1', fromId: 'a', toId: 'b', giveCardId: 'luma_prao', wantCardId: 'luma_thian', nowMs: NOW
  });
  assert.equal(created.ok, true);
  store.confirmTrade('t1', 'a', { nowMs: NOW });
  const done = store.confirmTrade('t1', 'b', { nowMs: NOW });
  assert.equal(done.executed, true);
  const moved = store.listCopies('b', { nowMs: NOW }).find(c => c.cardId === 'luma_prao');
  assert.equal(moved.printNo, before.printNo);
  assert.equal(moved.copyId, before.copyId);
  store.close();
});

test('รหัสประจำแบบการ์ดไม่ซ้ำทุกใบ ชุดพิเศษเดิมไม่เป็น LD-000 อีก', () => {
  const codes = CAT_CARDS.map(c => cardCode(c));
  assert.equal(new Set(codes).size, CAT_CARDS.length);
  assert.ok(!codes.includes('LD-000'));
  assert.match(cardCode(MAIN_CARDS[0]), /^LD-\d{3}$/);
  for (const legacy of LEGACY_CARDS) assert.match(cardCode(legacy), /^LD-S\d{2}$/);
  // ใบเดิมนอกแคตตาล็อกปัจจุบันได้รหัสของตัวเอง คงที่ทุกครั้งที่เรียก
  assert.equal(cardCode('card_from_future'), cardCode({ id: 'card_from_future' }));
  assert.notEqual(cardCode('card_from_future'), cardCode('another_old_card'));
  assert.match(cardCode('card_from_future'), /^LD-U[0-9A-Z]{6}$/);
});

test('ย้ายข้อมูลเดิม: คอลเลกชันชุดพิเศษเดิมและใบเก่านอกแคตตาล็อกอยู่ครบจำนวนเดิม', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-code-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const jsonPath = path.join(dir, 'cat_cards.json');
  fs.writeFileSync(jsonPath, JSON.stringify({
    players: {
      'u-legacy': {
        coins: 120, pity: 30,
        collection: { mali: 3, pu: 1, luma_prao: 2, card_from_future: 4 },
        wishlist: ['mali'], claimedSets: [], packsOpened: 9
      }
    },
    trades: {}, pulls: {}
  }));
  const store = createCatCardStore({ dbPath: path.join(dir, 'cat_cards.db'), jsonPath });
  t.after(() => { try { store.close(); } catch { /* ปิดไปแล้ว */ } });
  const player = store.getPlayer('u-legacy');
  assert.equal(player.collection.mali, 3);
  assert.equal(player.collection.pu, 1);
  assert.equal(player.collection.luma_prao, 2);
  // ใบเก่านอกแคตตาล็อกยังอยู่ในฐานครบ ไม่ถูกลบตอนย้ายข้อมูล
  assert.equal(store.db.prepare(
    "SELECT count FROM cat_collection WHERE user_id = 'u-legacy' AND card_id = 'card_from_future'"
  ).get().count, 4);
  // ตัวนับเดิมค้างที่ 30 แปลว่าอีก 1 ใบการันตี ไม่ใช่เหลือ 0 ใบ
  assert.equal(player.pity, CAT_CARDS_CONFIG.pityLimit - 1);
  assert.equal(collectionSummary(player).pityRemaining, 1);
  assert.equal(pityRemainingOf(30), 1);
  assert.equal(pityRemainingOf(0), CAT_CARDS_CONFIG.pityLimit);
  store.close();
});

test('ตัวนับการันตีดรอป: นับเฉพาะใบที่เลือกเก็บ เห็นใบหายากแต่ไม่เลือกไม่รีเซ็ต', () => {
  const store = createCatCardStore({ dbPath: ':memory:' });
  store.savePlayerState('u1', { ...createPlayerState(), coins: 1000, pity: 5 }, { nowMs: NOW });
  // ใบแรกที่เห็นเป็นระดับหายาก อีกสองใบธรรมดา (สุ่มระดับกับสุ่มใบสลับกัน)
  const rolls = [0.9, 0, 0, 0, 0, 0];
  const drop = store.startDrop('u1', { rng: () => rolls.shift() ?? 0, nowMs: NOW, dropId: 'drop-pity-1' });
  assert.equal(drop.ok, true);
  assert.equal(drop.pity, 5); // เห็นสามใบ ตัวนับยังไม่ขยับ
  assert.equal(store.getPlayer('u1').pity, 5);
  const rareChoice = drop.choices.find(c => ['rare', 'legendary', 'pink'].includes(c.rarity));
  const plainChoice = drop.choices.find(c => !['rare', 'legendary', 'pink'].includes(c.rarity));
  assert.ok(rareChoice && plainChoice, 'รอบนี้ต้องเห็นทั้งใบหายากขึ้นไปและใบธรรมดา');
  // เลือกใบธรรมดาเก็บ ตัวนับบวกหนึ่ง ใบหายากที่เห็นแต่ไม่ได้เก็บไม่รีเซ็ตให้
  const claimed = store.claimDrop('u1', 'drop-pity-1', plainChoice.id, { nowMs: NOW });
  assert.equal(claimed.ok, true);
  assert.equal(claimed.pity, 6);
  assert.equal(store.getPlayer('u1').pity, 6);
  store.close();
});

test('ตัวนับการันตีดรอป: หมดเวลาไม่เลือก คืนเหรียญและตัวนับไม่ขยับ ปั๊มฟรีไม่ได้', () => {
  const store = createCatCardStore({ dbPath: ':memory:' });
  store.savePlayerState('u1', { ...createPlayerState(), coins: 200, pity: 7 }, { nowMs: NOW });
  const drop = store.startDrop('u1', { rng: () => 0, nowMs: NOW, dropId: 'drop-pity-x' });
  assert.equal(drop.ok, true);
  const later = NOW + CAT_CARDS_CONFIG.dropTtlMs + 1000;
  assert.equal(store.claimDrop('u1', 'drop-pity-x', drop.choices[0].id, { nowMs: later }).ok, false);
  assert.equal(store.getPlayer('u1').coins, 200);
  assert.equal(store.getPlayer('u1').pity, 7);
  store.close();
});

test('ตัวนับการันตีเต็ม: ดรอปเห็นหายากขึ้นไปทุกใบ เลือกแล้วตัวนับเริ่มใหม่', () => {
  const store = createCatCardStore({ dbPath: ':memory:' });
  store.savePlayerState('u1', {
    ...createPlayerState(), coins: 200, pity: CAT_CARDS_CONFIG.pityLimit - 1
  }, { nowMs: NOW });
  const drop = store.startDrop('u1', { rng: () => 0, nowMs: NOW, dropId: 'drop-pity-full' });
  assert.equal(drop.ok, true);
  assert.equal(drop.guaranteed, true);
  assert.ok(drop.choices.every(c => ['rare', 'legendary', 'pink'].includes(c.rarity)));
  assert.ok(drop.choices.every(c => c.pityTriggered));
  const claimed = store.claimDrop('u1', 'drop-pity-full', drop.choices[0].id, { nowMs: NOW });
  assert.equal(claimed.ok, true);
  assert.equal(claimed.card.pityTriggered, true);
  assert.equal(claimed.pity, 0);
  assert.equal(claimed.pityRemaining, CAT_CARDS_CONFIG.pityLimit);
  store.close();
});

test('JSON เดิมเสียแต่ฐานมีผู้เล่นแล้ว: เปิดใช้ต่อได้ ไม่ปิดทั้งระบบ แก้ไฟล์แล้วย้ายคนที่ขาดเข้า', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-brokenjson-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, 'cat_cards.db');
  const jsonPath = path.join(dir, 'cat_cards.json');
  // ฐานตัวจริงมีผู้เล่นอยู่แล้วแบบฝั่งเว็บที่เปิดค้างใช้ได้ปกติ
  const live = createCatCardStore({ dbPath });
  live.savePlayerState('u-live', { ...createPlayerState(), coins: 777 }, { nowMs: NOW });
  live.close();
  // ไฟล์ JSON เก่าเสียค้างอยู่ บอทที่เพิ่งเริ่มใหม่ต้องไม่ปิดระบบการ์ดทั้งหมด
  fs.writeFileSync(jsonPath, '{เสียค้างจากรุ่นเก่า');
  const bot = createCatCardStore({ dbPath, jsonPath });
  t.after(() => { try { bot.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(bot.migrationReport.broken, true);
  assert.match(bot.migrationReport.reason, /เปิดใช้ฐานข้อมูลการ์ดต่อได้/);
  assert.equal(bot.getPlayer('u-live').coins, 777);
  assert.equal(fs.readFileSync(jsonPath, 'utf8'), '{เสียค้างจากรุ่นเก่า');
  // กดรับเหรียญและเปิดซองได้จริง ยอดเดินต่อเนื่อง
  const daily = bot.claimDaily('u-live', { nowMs: NOW, accountCreatedAtMs: OLD_ACCOUNT });
  assert.equal(daily.ok, true);
  assert.equal(daily.balance, 777 + CAT_CARDS_CONFIG.dailyCoins);
  const pack = bot.openPack('u-live', { rng: () => 0, nowMs: NOW });
  assert.equal(pack.ok, true);
  assert.equal(pack.balance, daily.balance - CAT_CARDS_CONFIG.packCost + pack.setBonuses.reduce((s, b) => s + b.bonusCoins, 0));
  bot.close();
  // เจ้าของแก้ไฟล์ JSON แล้วเปิดใหม่ ผู้เล่นที่ยังขาดย้ายเข้า คนเดิมไม่ถูกเขียนทับ
  fs.writeFileSync(jsonPath, JSON.stringify({
    players: {
      'u-live': { ...createPlayerState(), coins: 1 },
      'u-old': { ...createPlayerState(), coins: 55 }
    },
    trades: {}, pulls: {}
  }));
  const again = createCatCardStore({ dbPath, jsonPath });
  t.after(() => { try { again.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(again.getPlayer('u-live').coins, pack.balance);
  assert.equal(again.getPlayer('u-old').coins, 55);
  again.close();
});

test('ค่าตั้งโฟลเดอร์ติดเครื่องหมายคำพูดซ้อน ปิดไม่ครบ หรือ backtick ต้องได้โฟลเดอร์เดียวกัน', () => {
  const root = path.join(path.sep, 'srv', 'meovvverse');
  const fallbackDir = path.join(root, 'bot', 'XM_DATA');
  for (const configured of ['""data""', '"data', "data'", '`data`', ' " data " ', "'\"data\"'"]) {
    assert.equal(
      resolveCatCardDataDir({ configured, baseDir: root, fallbackDir }),
      path.join(root, 'data'),
      configured
    );
  }
});

test('สถานะต้องลองเขียนจริง: ไฟล์อ่านได้อย่างเดียว healthCheck แบบเขียนต้องบอกใช้ไม่ได้', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-readonly-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, 'cat_cards.db');
  const seed = createCatCardStore({ dbPath });
  seed.savePlayerState('u1', { ...createPlayerState(), coins: 10 }, { nowMs: NOW });
  seed.close();
  fs.chmodSync(dbPath, 0o444);
  t.after(() => { try { fs.chmodSync(dbPath, 0o644); } catch { /* ลบไปแล้ว */ } });
  const store = createCatCardStore({ dbPath });
  t.after(() => { try { store.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(store.healthCheck().ok, true);
  if (process.getuid?.() !== 0) {
    assert.throws(() => store.healthCheck({ write: true }), /เขียนไม่ได้/);
  }
  store.close();
});

test('ไฟล์ฐานถูกแทนที่ใต้ handle ที่เปิดค้าง: healthCheck ต้องบอกให้เปิดไฟล์ปัจจุบันใหม่', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-swapped-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, 'cat_cards.db');
  const store = createCatCardStore({ dbPath });
  t.after(() => { try { store.close(); } catch { /* ปิดไปแล้ว */ } });
  store.savePlayerState('u1', { ...createPlayerState(), coins: 10 }, { nowMs: NOW });
  assert.equal(store.healthCheck().ok, true);
  // กู้ข้อมูลทับไฟล์เดิมระหว่างโปรเซสนี้เปิดค้างอยู่
  const replacement = path.join(dir, 'replacement.db');
  const other = createCatCardStore({ dbPath: replacement });
  other.savePlayerState('u1', { ...createPlayerState(), coins: 999 }, { nowMs: NOW });
  other.close();
  fs.renameSync(replacement, dbPath);
  assert.throws(() => store.healthCheck(), /ถูกแทนที่ระหว่างเปิดค้างไว้/);
  // กู้ข้อมูลจริงต้องเอา wal/shm ของไฟล์เก่าออกด้วย ไม่งั้นมันทับไฟล์ใหม่
  for (const suffix of ['-wal', '-shm']) fs.rmSync(`${dbPath}${suffix}`, { force: true });
  store.close();
  const reopened = createCatCardStore({ dbPath });
  t.after(() => { try { reopened.close(); } catch { /* ปิดไปแล้ว */ } });
  assert.equal(reopened.getPlayer('u1').coins, 999);
  reopened.close();
});

test('สองโปรเซสเปิดไฟล์เดียวกัน: เช็ก รับเหรียญ เปิดซอง ยอดเดินต่อเนื่องไม่แยกไฟล์', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-twoproc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, 'cat_cards.db');
  const libUrl = new URL('./catCards.js', import.meta.url).href;
  const run = promisify(execFile);
  const child = action => run(process.execPath, ['--input-type=module', '-e', `
    import { createCatCardStore } from ${JSON.stringify(libUrl)};
    const store = createCatCardStore({ dbPath: ${JSON.stringify(dbPath)} });
    const action = ${JSON.stringify(action)};
    if (action === 'daily') {
      const r = store.claimDaily('u1', { nowMs: ${NOW}, accountCreatedAtMs: ${OLD_ACCOUNT} });
      console.log(JSON.stringify({ ok: r.ok, balance: r.balance }));
    } else if (action === 'pack') {
      const r = store.openPack('u1', { rng: () => 0, nowMs: ${NOW} });
      console.log(JSON.stringify({ ok: r.ok, balance: r.balance, cards: r.cards?.length }));
    } else {
      console.log(JSON.stringify({ coins: store.getPlayer('u1').coins, health: store.healthCheck({ write: true }) }));
    }
    store.close();
  `], { cwd: dir });
  // โปรเซสแรก (จำลองบอท cwd คนละที่) รับเหรียญ โปรเซสที่สอง (เว็บ) ต้องเห็นยอดเดียวกัน
  const daily = JSON.parse((await child('daily')).stdout);
  assert.equal(daily.ok, true);
  assert.equal(daily.balance, CAT_CARDS_CONFIG.dailyCoins);
  const seen = JSON.parse((await child('check')).stdout);
  assert.equal(seen.coins, CAT_CARDS_CONFIG.dailyCoins);
  assert.equal(seen.health.dbPath, dbPath);
  assert.equal(seen.health.writable, true);
  const pack = JSON.parse((await child('pack')).stdout);
  assert.equal(pack.ok, true);
  assert.equal(pack.cards, CAT_CARDS_CONFIG.cardsPerPack);
  const after = JSON.parse((await child('check')).stdout);
  assert.equal(after.coins, pack.balance);
});
