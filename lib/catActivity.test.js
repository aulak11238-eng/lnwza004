import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CARD_BY_ID, CARD_FRAMES } from './catCards.js';
import {
  SEASON_LENGTH_WEEKS, isValidSeasonLengthWeeks, getCurrentSeason, getSeasonByIndex,
  seasonEndReward, claimSeasonEndReward,
  PASS_MAX_LEVEL, PASS_REWARDS, PASS_QUESTS, createPassState, grantQuestXp,
  unlockPremium, claimPassRewards, passLevelFromXp, passSummary, describeReward,
  RAID_CONFIG, createRaid, canStartRaid, attackRaid, finalizeRaid, computeRaidPower,
  UGC_CONFIG, screenUgcText, createContest, submitUgcEntry, reviewUgcEntry,
  voteUgcEntry, tallyContest, finalizeContest, contestPhase,
  activityReadiness, buildActivityState, buildLaunchActivityCallback, ACTIVITY_ROUTES,
  PAW_ECONOMY, COSMETIC_SINKS, planCosmeticPurchase, economyHealth,
  BATTLE_FIELDS, BATTLE_CONFIG, AI_ROOM_PERSONAS, aiRoomLine, cardBattlePower,
  createBattleRoom, joinBattleRoom, joinAiOpponent, aiDeckForField,
  resolveBattle, battleRoomSummary
} from './catActivity.js';

const DAY = 86400000;
const NOW = Date.parse('2026-12-21T05:00:00.000Z'); // 12:00 เวลาไทย
const OLD = NOW - 365 * DAY;
const NEW_ACC = NOW - 1 * DAY;

// ---------- Season ----------
test('season: ยาว 6–8 สัปดาห์ เริ่มวันจันทร์เวลาไทย ซีซันต่อเนื่องไม่ซ้อนกัน', () => {
  assert.ok(isValidSeasonLengthWeeks(SEASON_LENGTH_WEEKS));
  assert.equal(isValidSeasonLengthWeeks(5), false);
  assert.equal(isValidSeasonLengthWeeks(9), false);
  const s = getCurrentSeason(NOW);
  assert.equal(s.status, 'active');
  assert.ok(s.weekOfSeason >= 1 && s.weekOfSeason <= SEASON_LENGTH_WEEKS);
  assert.ok(s.startsAtMs <= NOW && NOW < s.endsAtMs);
  assert.equal(s.endsAtMs - s.startsAtMs, SEASON_LENGTH_WEEKS * 7 * DAY);
  // เริ่ม 00:00 เวลาไทย = 17:00 UTC ของวันก่อน
  assert.equal(new Date(s.startsAtMs).getUTCHours(), 17);
  const next = getSeasonByIndex(s.index + 1);
  assert.equal(next.startsAtMs, s.endsAtMs);
  assert.notEqual(next.id, s.id);
  // deterministic: เวลาเดียวกันได้ซีซันเดียวกันเสมอ
  assert.deepEqual(getCurrentSeason(NOW), getCurrentSeason(NOW));
});

test('season: รางวัลจบซีซันคงที่ตามเลเวล เคลมก่อนจบ/เคลมซ้ำไม่ได้', () => {
  assert.equal(seasonEndReward(30).coins, 600);
  assert.equal(seasonEndReward(12).coins, 250);
  assert.equal(seasonEndReward(1).coins, 40);
  const s = getCurrentSeason(NOW);
  const early = claimSeasonEndReward({ seasonId: s.id, passLevel: 30, claimedSeasonIds: [], nowMs: NOW });
  assert.equal(early.ok, false);
  const after = s.endsAtMs + 1000;
  const claim = claimSeasonEndReward({ seasonId: s.id, passLevel: 21, claimedSeasonIds: [], nowMs: after });
  assert.equal(claim.ok, true);
  assert.equal(claim.reward.coins, 400);
  const again = claimSeasonEndReward({
    seasonId: s.id, passLevel: 21, claimedSeasonIds: claim.claimedSeasonIds, nowMs: after
  });
  assert.equal(again.ok, false);
  assert.equal(again.alreadyClaimed, true);
});

// ---------- Battle Pass deterministic ----------
test('pass: ตารางรางวัลครบทุกขั้น การ์ดรางวัลมีอยู่จริง ไม่มีสุ่ม', () => {
  assert.equal(PASS_REWARDS.length, PASS_MAX_LEVEL);
  for (const row of PASS_REWARDS) {
    assert.equal(row.xpRequired, (row.level - 1) * 100);
    for (const track of ['free', 'premium']) {
      assert.ok(row[track].coins > 0);
      if (row[track].cardId) assert.ok(CARD_BY_ID[row[track].cardId], row[track].cardId);
      assert.ok(describeReward(row[track]).length > 0);
    }
  }
  // ไฟล์ lib ต้องไม่มีการสุ่มเลย (deterministic ล้วน)
  const src = fs.readFileSync(new URL('./catActivity.js', import.meta.url), 'utf8');
  assert.equal(/Math\.random\s*\(/.test(src), false);
});

test('pass: XP เควสคงที่ มีเพดานรายวัน เลเวลคำนวณตรง', () => {
  let state = createPassState('S8');
  const r1 = grantQuestXp(state, 'checkin', { nowMs: NOW });
  assert.equal(r1.ok, true);
  assert.equal(r1.xpGained, PASS_QUESTS.checkin.xp);
  state = r1.state;
  const r2 = grantQuestXp(state, 'checkin', { nowMs: NOW + 3600000 });
  assert.equal(r2.ok, false); // เช็กอินวันละครั้ง
  assert.equal(r2.capped, true);
  const r3 = grantQuestXp(state, 'checkin', { nowMs: NOW + DAY });
  assert.equal(r3.ok, true); // วันถัดไปทำได้
  assert.equal(passLevelFromXp(0), 1);
  assert.equal(passLevelFromXp(100), 2);
  assert.equal(passLevelFromXp(99999), PASS_MAX_LEVEL);
  assert.equal(grantQuestXp(state, 'ไม่มีเควสนี้', { nowMs: NOW }).ok, false);
});

test('pass: เคลมรางวัลฟรี idempotent พรีเมียมซื้อทีหลังเคลมย้อนหลังได้ครบ', () => {
  let state = createPassState('S8');
  state.xp = 450; // เลเวล 5
  const free = claimPassRewards(state, { nowMs: NOW });
  assert.equal(free.level, 5);
  assert.equal(free.granted.length, 5);
  assert.ok(free.granted.every(g => g.track === 'free'));
  const again = claimPassRewards(free.state, { nowMs: NOW });
  assert.equal(again.granted.length, 0); // เคลมซ้ำไม่ได้ของเพิ่ม

  // ไม่มี entitlement เปิดพรีเมียมไม่ได้
  assert.equal(unlockPremium(free.state, {}).ok, false);
  const unlocked = unlockPremium(free.state, { entitlementId: 'ent_test_1' });
  assert.equal(unlocked.ok, true);
  const premium = claimPassRewards(unlocked.state, { nowMs: NOW });
  assert.equal(premium.granted.length, 5); // ย้อนหลังครบ 5 ขั้น
  assert.ok(premium.granted.every(g => g.track === 'premium'));
  // ผลลัพธ์ deterministic: ทำซ้ำจากสถานะเดิมได้ของชุดเดิมเป๊ะ
  assert.deepEqual(claimPassRewards(unlocked.state, { nowMs: NOW }).granted, premium.granted);
  const summary = passSummary(premium.state);
  assert.equal(summary.unclaimedFree, 0);
  assert.equal(summary.unclaimedPremium, 0);
});

// ---------- Guild Raid async ----------
test('raid: ตีคนละเวลาได้ คูลดาวน์/เพดานรายวัน/อายุบัญชี กันฟาร์ม', () => {
  const { raid } = createRaid({ id: 'r1', guildId: 'g1', seasonId: 'S8', bossId: 'market_rat_king', nowMs: NOW });
  assert.equal(canStartRaid([raid], 'g1', NOW).ok, false); // มี raid เปิดอยู่แล้ว
  assert.equal(canStartRaid([raid], 'g2', NOW).ok, true);

  const young = attackRaid(raid, { userId: 'u_young', accountCreatedAtMs: NEW_ACC, nowMs: NOW });
  assert.equal(young.ok, false);

  const hit1 = attackRaid(raid, { userId: 'u1', accountCreatedAtMs: OLD, collection: {}, nowMs: NOW });
  assert.equal(hit1.ok, true);
  assert.equal(hit1.damage, RAID_CONFIG.baseDamage); // ไม่มีคอลเลกชัน = ดาเมจฐานคงที่
  const tooSoon = attackRaid(hit1.raid, { userId: 'u1', accountCreatedAtMs: OLD, nowMs: NOW + 3600000 });
  assert.equal(tooSoon.ok, false); // ติดคูลดาวน์ 4 ชม.
  // อีกคนตีเวลาเดียวกันได้ (async ไม่ต้องรอคิว)
  const other = attackRaid(hit1.raid, { userId: 'u2', accountCreatedAtMs: OLD, nowMs: NOW + 3600000 });
  assert.equal(other.ok, true);

  // เพดานรายวัน: ตีครบ 3 ครั้งในวันเดียว (เว้นคูลดาวน์ครบ) ครั้งที่ 4 ถูกปฏิเสธ
  let r = raid;
  const t0 = NOW - 6 * 3600000; // 06:00 เวลาไทย ตี 3 ครั้งเว้นคูลดาวน์ยังอยู่ในวันเดียวกัน
  for (let i = 0; i < RAID_CONFIG.maxHitsPerDay; i++) {
    const hit = attackRaid(r, { userId: 'u3', accountCreatedAtMs: OLD, nowMs: t0 + i * RAID_CONFIG.cooldownMs });
    assert.equal(hit.ok, true, `ครั้งที่ ${i + 1}`);
    r = hit.raid;
  }
  const fourth = attackRaid(r, {
    userId: 'u3', accountCreatedAtMs: OLD, nowMs: t0 + RAID_CONFIG.maxHitsPerDay * RAID_CONFIG.cooldownMs
  });
  assert.equal(fourth.ok, false);
});

test('raid: พลังจากคอลเลกชันมีเพดาน HP หมดปิดทันที รางวัลตามส่วนร่วมไม่จ่ายซ้ำ', () => {
  assert.equal(computeRaidPower({}), 0);
  assert.ok(computeRaidPower({ galaxy_pink: 99, cafe_pink: 99 }) <= RAID_CONFIG.maxPowerBonus);

  const { raid } = createRaid({ id: 'r2', guildId: 'g1', seasonId: 'S8', bossId: 'market_rat_king', nowMs: NOW });
  raid.hp = 100; // ใกล้ตาย
  const a = attackRaid(raid, { userId: 'u1', accountCreatedAtMs: OLD, collection: { mali: 3 }, nowMs: NOW });
  assert.equal(a.ok, true);
  const b = attackRaid(a.raid, { userId: 'u2', accountCreatedAtMs: OLD, collection: { galaxy_pink: 3 }, nowMs: NOW });
  assert.equal(b.defeated, true);
  assert.equal(b.raid.hp, 0);
  assert.equal(attackRaid(b.raid, { userId: 'u3', accountCreatedAtMs: OLD, nowMs: NOW }).ok, false);

  const fin = finalizeRaid(b.raid, { nowMs: NOW });
  assert.equal(fin.ok, true);
  assert.equal(fin.poolCoins, RAID_CONFIG.rewardPoolCoins);
  assert.equal(fin.rewards.length, 2);
  for (const reward of fin.rewards) {
    assert.ok(reward.coins >= RAID_CONFIG.minParticipationCoins);
    assert.ok(reward.coins <= RAID_CONFIG.maxRewardPerUser);
  }
  // คนตีแรงกว่าได้ไม่น้อยกว่า และทำซ้ำได้ผลเดิม
  const byUser = Object.fromEntries(fin.rewards.map(r => [r.userId, r.coins]));
  assert.ok(byUser.u2 >= byUser.u1);
  assert.equal(finalizeRaid(fin.raid, { nowMs: NOW }).alreadyIssued, true);
});

test('raid: หมดเวลาแล้วยังไม่ชนะ ปิดเป็น expired รางวัลกองลดลง', () => {
  const { raid } = createRaid({ id: 'r3', guildId: 'g1', seasonId: 'S8', bossId: 'rooftop_crow', nowMs: NOW });
  const hit = attackRaid(raid, { userId: 'u1', accountCreatedAtMs: OLD, nowMs: NOW });
  const later = NOW + (RAID_CONFIG.durationDays + 1) * DAY;
  assert.equal(attackRaid(hit.raid, { userId: 'u2', accountCreatedAtMs: OLD, nowMs: later }).ok, false);
  const fin = finalizeRaid(hit.raid, { nowMs: later });
  assert.equal(fin.ok, true);
  assert.equal(fin.status, 'expired');
  assert.equal(fin.poolCoins, Math.floor(RAID_CONFIG.rewardPoolCoins * RAID_CONFIG.timeoutPoolRatio));
  // raid ที่ยังเปิดอยู่ปิดก่อนเวลาไม่ได้
  assert.equal(finalizeRaid(hit.raid, { nowMs: NOW }).ok, false);
});

// ---------- UGC Contest ----------
function makeContest() {
  const { contest } = createContest({
    id: 'c1', seasonId: 'S8', theme: 'แมวต้นฉบับในตลาดเช้า',
    submitEndsAtMs: NOW + 7 * DAY, voteEndsAtMs: NOW + 14 * DAY, nowMs: NOW
  });
  return contest;
}

test('ugc: ตรวจคำ K-pop/IP/สายเทาเบื้องต้น', () => {
  assert.equal(screenUgcText('แมวตลาดเช้าต้นฉบับ', 'วาดเองทุกเส้น').length, 0);
  assert.ok(screenUgcText('แมววง K-POP', '').some(f => f.category === 'kpop'));
  assert.ok(screenUgcText('แฟนอาร์ตตัวละครจากอนิเมะเรื่องดัง', '').some(f => f.category === 'ip'));
  const hard = screenUgcText('ขายบัญชีพร้อม Nitro', '');
  assert.ok(hard.some(f => f.severity === 'hard'));
});

test('ugc: ส่งต้องยืนยันต้นฉบับ รออนุมัติแอดมินก่อนเผยแพร่/โหวต', () => {
  let contest = makeContest();
  const noDeclare = submitUgcEntry(contest, {
    entryId: 'e1', userId: 'artist1', title: 'แมวตลาด', artRef: 'att_1',
    declaredOriginal: false, accountCreatedAtMs: OLD, nowMs: NOW
  });
  assert.equal(noDeclare.ok, false);

  const submitted = submitUgcEntry(contest, {
    entryId: 'e1', userId: 'artist1', title: 'แมวตลาดเช้า', description: 'ต้นฉบับวาดเอง',
    artRef: 'att_1', declaredOriginal: true, accountCreatedAtMs: OLD, nowMs: NOW
  });
  assert.equal(submitted.ok, true);
  assert.equal(submitted.entry.status, 'pending');
  contest = submitted.contest;

  // ส่งซ้ำรอบเดียวกันไม่ได้
  assert.equal(submitUgcEntry(contest, {
    entryId: 'e2', userId: 'artist1', title: 'อีกใบ', artRef: 'att_2',
    declaredOriginal: true, accountCreatedAtMs: OLD, nowMs: NOW
  }).ok, false);

  // ยังไม่อนุมัติ โหวตไม่ได้แม้ถึงช่วงโหวต / อนุมัติผลงานตัวเองไม่ได้
  assert.equal(reviewUgcEntry(contest, { entryId: 'e1', adminId: 'artist1', approve: true }).ok, false);
  const approved = reviewUgcEntry(contest, { entryId: 'e1', adminId: 'admin1', approve: true, nowMs: NOW });
  assert.equal(approved.ok, true);
  assert.equal(approved.entry.status, 'approved');
  contest = approved.contest;
  assert.match(reviewUgcEntry(contest, { entryId: 'e1', adminId: 'admin1', approve: true }).reason, /อนุมัติผลงานนี้ไปแล้ว.*กดซ้ำไม่ได้/);
  assert.match(reviewUgcEntry(contest, { entryId: 'e1', adminId: 'admin1', approve: false }).reason, /อนุมัติผลงานนี้ไปแล้ว.*ปฏิเสธซ้ำไม่ได้/);

  // flag สายเทา: ส่งได้แต่แอดมินอนุมัติไม่ได้เลย
  const gray = submitUgcEntry(contest, {
    entryId: 'e9', userId: 'bad1', title: 'ขายบัญชีแมว', artRef: 'att_9',
    declaredOriginal: true, accountCreatedAtMs: OLD, nowMs: NOW
  });
  assert.equal(gray.ok, true);
  assert.equal(reviewUgcEntry(gray.contest, { entryId: 'e9', adminId: 'admin1', approve: true }).ok, false);
  const grayRejected = reviewUgcEntry(gray.contest, { entryId: 'e9', adminId: 'admin1', approve: false });
  assert.equal(grayRejected.ok, true);
  assert.match(reviewUgcEntry(grayRejected.contest, { entryId: 'e9', adminId: 'admin1', approve: false }).reason, /ปฏิเสธผลงานนี้ไปแล้ว.*กดซ้ำไม่ได้/);
});

test('ugc: โหวตกันตัวเอง/ซ้ำ/บัญชีใหม่ จัดอันดับและรางวัลคงที่ ไม่จ่ายซ้ำ', () => {
  let contest = makeContest();
  for (const [entryId, userId, title] of [['e1', 'artist1', 'แมวตลาด'], ['e2', 'artist2', 'แมวคาเฟ่']]) {
    const s = submitUgcEntry(contest, {
      entryId, userId, title, artRef: `att_${entryId}`,
      declaredOriginal: true, accountCreatedAtMs: OLD, nowMs: NOW
    });
    contest = reviewUgcEntry(s.contest, { entryId, adminId: 'admin1', approve: true, nowMs: NOW }).contest;
  }
  const voteTime = NOW + 8 * DAY;
  assert.equal(contestPhase(contest, voteTime), 'voting');
  assert.equal(voteUgcEntry(contest, { entryId: 'e1', voterId: 'artist1', accountCreatedAtMs: OLD, nowMs: voteTime }).ok, false);
  assert.equal(voteUgcEntry(contest, { entryId: 'e1', voterId: 'v_new', accountCreatedAtMs: voteTime - DAY, nowMs: voteTime }).ok, false);
  const v1 = voteUgcEntry(contest, { entryId: 'e1', voterId: 'v1', accountCreatedAtMs: OLD, nowMs: voteTime });
  assert.equal(v1.ok, true);
  assert.equal(voteUgcEntry(v1.contest, { entryId: 'e1', voterId: 'v1', accountCreatedAtMs: OLD, nowMs: voteTime }).ok, false);
  contest = voteUgcEntry(v1.contest, { entryId: 'e1', voterId: 'v2', accountCreatedAtMs: OLD, nowMs: voteTime }).contest;
  contest = voteUgcEntry(contest, { entryId: 'e2', voterId: 'v1', accountCreatedAtMs: OLD, nowMs: voteTime }).contest;

  const ranking = tallyContest(contest);
  assert.deepEqual(ranking.map(r => [r.rank, r.entryId, r.votes]), [[1, 'e1', 2], [2, 'e2', 1]]);

  assert.equal(finalizeContest(contest, { nowMs: voteTime }).ok, false); // ยังไม่ปิดโหวต
  const fin = finalizeContest(contest, { nowMs: NOW + 15 * DAY });
  assert.equal(fin.ok, true);
  assert.deepEqual(fin.rewards.map(r => [r.rank, r.userId, r.coins]),
    [[1, 'artist1', UGC_CONFIG.winnerRewards[0].coins], [2, 'artist2', UGC_CONFIG.winnerRewards[1].coins]]);
  assert.equal(finalizeContest(fin.contest, { nowMs: NOW + 15 * DAY }).alreadyIssued, true);
});

// ---------- Activity + เศรษฐกิจ ----------
test('activity: readiness บอกชัดว่ายังไม่พร้อมถ้าไม่ตั้งค่า Portal และไม่คืน secret', () => {
  const notReady = activityReadiness({});
  assert.equal(notReady.ready, false);
  assert.ok(notReady.missing.length > 0);
  const ready = activityReadiness({
    clientIdConfigured: true, urlMappingConfigured: true,
    redirectUriConfigured: true, entryPointConfigured: true
  });
  assert.equal(ready.ready, true);
  assert.deepEqual(buildLaunchActivityCallback(), { type: 12, data: {} });
  assert.ok(ACTIVITY_ROUTES.every(r => r.auth === 'discord-session-cookie'));
  assert.deepEqual(ACTIVITY_ROUTES.map(r => `${r.method} ${r.path}`), [
    'GET /api/activity/state',
    'POST /api/activity/pack',
    'POST /api/activity/daily',
    'POST /api/activity/wishlist'
  ]);

  const state = buildActivityState({ userId: 'u1', passState: createPassState('S8'), nowMs: NOW });
  assert.equal(state.ok, true);
  assert.equal(state.activity.ready, false); // ไม่ตั้งค่า = ไม่อ้างว่าใช้ได้จริง
  assert.equal(state.economy.withdrawable, false);
  assert.equal(state.pass.rewardsTable.length, PASS_MAX_LEVEL);
  assert.doesNotThrow(() => JSON.stringify(state));
});

test('เศรษฐกิจ: เหรียญแสงดาวถอนไม่ได้ sink ราคาคงที่ ซื้อซ้ำ/เหรียญไม่พอไม่ได้', () => {
  assert.equal(PAW_ECONOMY.withdrawable, false);
  assert.equal(PAW_ECONOMY.convertibleToWallet, false);
  assert.equal(PAW_ECONOMY.transferableBetweenPlayers, false);
  assert.equal(PAW_ECONOMY.realMoneyValue, 0);
  assert.ok(PAW_ECONOMY.faucets.length >= 5 && PAW_ECONOMY.sinks.length >= 2);
  const item = COSMETIC_SINKS[0];
  const plan = planCosmeticPurchase({ coins: item.coins + 100 }, item.id);
  assert.equal(plan.ok, true);
  assert.equal(plan.balanceAfter, 100);
  assert.equal(planCosmeticPurchase({ coins: 99999, ownedCosmeticIds: [item.id] }, item.id).ok, false);
  assert.equal(planCosmeticPurchase({ coins: 1 }, item.id).ok, false);
  assert.equal(economyHealth({ faucetCoins: 1000, sinkCoins: 1000 }).status, 'healthy');
  assert.equal(economyHealth({ faucetCoins: 5000, sinkCoins: 1000 }).status, 'inflating');
});

// ---------- ห้องต่อสู้ บัฟสนาม ตัวละคร AI ประจำห้อง ----------
test('บัฟสนาม: การ์ดชุดเดียวกับสนามพลังเพิ่ม สภาพกริบแรงกว่าใบมีรอย', () => {
  const inField = cardBattlePower('luma_nara', { fieldId: 'field_luma_city' });
  const offField = cardBattlePower('luma_nara', { fieldId: 'field_cloud_port' });
  assert.equal(inField.buffed, true);
  assert.ok(inField.power > offField.power);
  assert.ok(
    cardBattlePower('luma_nara', { condition: 'mint' }).power
    > cardBattlePower('luma_nara', { condition: 'worn' }).power
  );
});

test('ห้องต่อสู้กับตัวละคร AI ประจำห้อง ตัดสินตายตัว รางวัลมีรหัสกันจ่ายซ้ำ', () => {
  const collection = { luma_prao: 1, luma_thian: 1, luma_nara: 1 };
  const created = createBattleRoom({
    id: 'room1', hostId: 'u1', fieldId: 'field_luma_city',
    deckCardIds: ['luma_prao', 'luma_thian', 'luma_nara'], collection, nowMs: NOW
  });
  assert.equal(created.ok, true);
  const joined = joinAiOpponent(created.room, { difficulty: 'easy', nowMs: NOW });
  assert.equal(joined.ok, true);
  assert.equal(joined.greeting.character, 'พราว');
  const resolved = resolveBattle(joined.room, { nowMs: NOW });
  assert.equal(resolved.ok, true);
  assert.equal(resolved.result.rounds.length, BATTLE_CONFIG.deckSize);
  const mine = resolved.result.rewards.find(r => r.userId === 'u1');
  assert.ok([BATTLE_CONFIG.rewards.win, BATTLE_CONFIG.rewards.draw, BATTLE_CONFIG.rewards.lose].includes(mine.coins));
  assert.equal(mine.grantId, 'battle:room1:u1');
  assert.equal(resolved.result.rewards.find(r => r.isAi).coins, 0);
  assert.ok(resolved.result.aiLine.line.length > 0);
  assert.equal(resolveBattle(resolved.room, { nowMs: NOW }).ok, false);
  const summary = battleRoomSummary(resolved.room, NOW);
  assert.equal(summary.hostCharacter.character, 'พราว');
  assert.equal(summary.status, 'finished');
});

test('ห้องต่อสู้สองคน: สำรับต้องถือจริง ห้องหมดเวลาเข้าไม่ได้', () => {
  const created = createBattleRoom({
    id: 'room2', hostId: 'u1', fieldId: 'field_cloud_port',
    deckCardIds: ['port_wind', 'port_maliwan', 'port_kirin'],
    collection: { port_wind: 1, port_maliwan: 1, port_kirin: 1 }, nowMs: NOW
  });
  assert.equal(created.ok, true);
  const noCard = joinBattleRoom(created.room, {
    userId: 'u2', deckCardIds: ['bell_arin', 'bell_sai', 'bell_echo'],
    collection: { bell_arin: 1 }, nowMs: NOW
  });
  assert.equal(noCard.ok, false);
  const late = joinBattleRoom(created.room, {
    userId: 'u2', deckCardIds: ['bell_arin', 'bell_sai', 'bell_echo'],
    collection: { bell_arin: 1, bell_sai: 1, bell_echo: 1 },
    nowMs: NOW + BATTLE_CONFIG.roomTtlMs + 1
  });
  assert.equal(late.ok, false);
  assert.equal(late.room.status, 'expired');
});

test('ตัวละคร AI แยกตามห้อง คนละตัวคนละบทพูด สำรับ AI ตรงชุดสนาม', () => {
  const characters = BATTLE_FIELDS.map(f => AI_ROOM_PERSONAS[f.id].character);
  assert.equal(new Set(characters).size, BATTLE_FIELDS.length);
  for (const field of BATTLE_FIELDS) {
    const deck = aiDeckForField(field.id, 'hard');
    assert.equal(deck.length, BATTLE_CONFIG.deckSize);
    assert.ok(deck.every(id => CARD_BY_ID[id].set === field.setId));
    assert.ok(aiRoomLine(field.id, 'greeting', 0).line.length > 0);
  }
});

test('เควสและกรอบในแคตตาล็อกของตกแต่งตรงกับระบบการ์ดจริง', () => {
  for (const id of ['drop_claim', 'dismantle', 'battle_done']) {
    assert.ok(PASS_QUESTS[id], `ขาดเควส ${id}`);
  }
  for (const frame of CARD_FRAMES) {
    const sink = COSMETIC_SINKS.find(c => c.id === frame.id);
    assert.ok(sink, `ขาดกรอบ ${frame.id} ใน COSMETIC_SINKS`);
    assert.equal(sink.coins, frame.coins);
  }
  assert.ok(PAW_ECONOMY.faucets.some(f => f.id === 'dismantle'));
  assert.ok(PAW_ECONOMY.sinks.some(s => s.id === 'drop'));
});

// อาการจริง: ห้องต่อสู้โชว์ [object Object] สองจุดในข้อความเดียว
test('บทพูดห้องต่อสู้แปลงเป็นข้อความพร้อมโชว์ ไม่หลุด object', async () => {
  const { formatAiRoomLine } = await import('./catActivity.js');
  for (const field of BATTLE_FIELDS) {
    const line = aiRoomLine(field.id, 'greeting', 1);
    const shown = formatAiRoomLine(line);
    assert.ok(shown.includes(line.line));
    assert.ok(!shown.includes('[object Object]'));
  }
  assert.equal(formatAiRoomLine(null), '');
  assert.equal(formatAiRoomLine('ข้อความตรง'), 'ข้อความตรง');
});
