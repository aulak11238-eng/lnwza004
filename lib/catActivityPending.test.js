// รางวัล pending ของ CatActivity ต้องมอบจริงเข้า store การ์ดตัวเดียวกัน
// ไม่หาย (store พัง/แถวเก่า) ไม่จ่ายซ้ำ (id เดิม/เคลมซ้ำ)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createCatCardStore } from './catCards.js';
import { getCurrentSeason } from './catActivity.js';

const require = createRequire(import.meta.url);

test('pending rewards: แถวเก่า/แถวค้างมอบจริงครั้งเดียว เคลม pass ซ้ำไม่จ่ายซ้ำ', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-activity-pending-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, 'cat_activity.json');
  const season = getCurrentSeason();
  // แถวเก่าสมัยเหรียญจ่ายอย่างเดียว: paid=true แต่การ์ด/ฉายา/ตรายังไม่เคยได้
  fs.writeFileSync(statePath, JSON.stringify({
    passes: {
      uPass: {
        seasonId: season.id, xp: 2900, premium: false, premiumEntitlementId: '',
        claimedFreeLevels: [], claimedPremiumLevels: [], questCounts: {}, updatedAt: ''
      }
    },
    claimedSeasonEnds: {}, raids: {}, contests: {}, cosmetics: {},
    pendingRewards: [
      { id: 'pass:OLD:free:15:uLegacy', userId: 'uLegacy', kind: 'pass_reward', coins: 60, cardId: 'buaban', title: 'เพื่อนซี้เหมียว', badge: '🌿', paid: true, at: '2026-01-01T00:00:00.000Z' },
      { id: 'raid:old:uLegacy', userId: 'uLegacy', kind: 'raid_reward', coins: 100, paid: false, at: '2026-01-01T00:00:00.000Z' },
      { id: 'ugc:old:1:uLegacy', userId: 'uLegacy', kind: 'ugc_reward', coins: 500, title: 'ศิลปินอุ้งเท้าอันดับ 1', paid: true, at: '2026-01-01T00:00:00.000Z' }
    ]
  }));
  process.env.CAT_ACTIVITY_STATE_PATH = statePath;
  const CatActivity = require('../bot/XM_SYSTEM/CatActivity.js');

  const store = createCatCardStore({ dbPath: path.join(dir, 'cat_cards.db') });
  t.after(() => { try { store.close(); } catch {} });
  // เหรียญแถวเก่าจ่ายไปแล้ว 60+500 จำลองยอดเดิมไว้ก่อน flush
  store.addCoins('uLegacy', 560, { reason: 'legacy_paid' });

  CatActivity.init({ catCardStore: store });
  const flushed = await CatActivity.flushPendingRewards();
  assert.equal(flushed.stillPending, 0);
  const legacy = store.getPlayer('uLegacy');
  assert.equal(legacy.coins, 660); // 560 เดิม + raid ค้าง 100 เหรียญเก่าไม่จ่ายซ้ำ
  assert.equal(legacy.collection.buaban, 1); // การ์ดที่ค้างมอบจริง
  assert.deepEqual(
    store.getPlayerRewards('uLegacy').titles.map(x => x.title).sort(),
    ['ศิลปินอุ้งเท้าอันดับ 1', 'เพื่อนซี้เหมียว'].sort()
  );
  assert.deepEqual(store.getPlayerRewards('uLegacy').badges.map(x => x.badge), ['🌿']);
  // flush ซ้ำไม่มีอะไรเปลี่ยน
  await CatActivity.flushPendingRewards();
  assert.equal(store.getPlayer('uLegacy').coins, 660);
  assert.equal(store.getPlayer('uLegacy').collection.buaban, 1);

  // store พัง: รางวัลค้าง pending ไม่หาย พอ store กลับมามอบครั้งเดียว
  CatActivity.init({ catCardStore: { grantReward() { throw new Error('db down'); } } });
  const brokenRows = await CatActivity.recordRewards([{
    id: 'season_end:S0:uBroken', userId: 'uBroken', kind: 'season_end',
    coins: 40, title: null, badge: '🐾'
  }]);
  assert.equal(brokenRows[0].granted, false);
  CatActivity.init({ catCardStore: store });
  await CatActivity.flushPendingRewards();
  assert.equal(store.getPlayer('uBroken').coins, 40);
  assert.deepEqual(store.getPlayerRewards('uBroken').badges.map(x => x.badge), ['🐾']);
  const dupRows = await CatActivity.recordRewards([{
    id: 'season_end:S0:uBroken', userId: 'uBroken', kind: 'season_end',
    coins: 40, title: null, badge: '🐾'
  }]);
  assert.equal(dupRows[0].granted, true);
  assert.equal(store.getPlayer('uBroken').coins, 40);

  // เคลม battle pass จริงผ่าน Handle: เหรียญ+การ์ด+ฉายา+ตราเข้าบัญชีครบ
  const replies = [];
  const interaction = {
    isChatInputCommand: () => true,
    commandName: 'cat_pass',
    options: { getSubcommand: () => 'claim' },
    user: { id: 'uPass', createdTimestamp: Date.now() - 365 * 86400000 },
    reply: async payload => { replies.push(payload); return payload; }
  };
  await CatActivity.Handle(interaction);
  const passPlayer = store.getPlayer('uPass');
  assert.equal(passPlayer.coins, 1830); // ผลรวมเหรียญฟรีเลเวล 1-30
  assert.equal(passPlayer.collection.luma_thian, 1);
  assert.equal(passPlayer.collection.bell_sai, 1);
  assert.equal(passPlayer.collection.drift_sun, 1);
  assert.equal(store.getPlayerRewards('uPass').titles.length, 3);
  assert.equal(store.getPlayerRewards('uPass').badges.length, 3);
  assert.ok(String(replies[0].content).includes('เคลมรางวัล pass แล้ว'));

  // เคลมซ้ำ: ไม่มีรางวัลใหม่ ยอดและการ์ดเท่าเดิม
  await CatActivity.Handle(interaction);
  assert.equal(store.getPlayer('uPass').coins, 1830);
  assert.equal(store.getPlayer('uPass').collection.drift_sun, 1);
  assert.ok(String(replies[1].content).includes('ยังไม่มีรางวัลรอเคลม'));
});
