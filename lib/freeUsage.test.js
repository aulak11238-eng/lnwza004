import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createFreeUsageStore, hashActorId, openFreeUsageDatabase } from './freeUsage.js';
import { FREE_LIBRARY_ITEMS, createUsageState, recordUse as pureRecordUse } from './freeLibrary.js';

const DAY = 24 * 60 * 60 * 1000;
// 2026-12-21 10:00 เวลาไทย
const T0 = Date.parse('2026-12-21T10:00:00+07:00');
const ITEM = 'template:luxury_shop';
const ITEM2 = 'emoji_pack:cat_text';
const USER = '111111111111111111';
const USER2 = '222222222222222222';

function freshStore(options = {}) {
  const db = new DatabaseSync(':memory:');
  return { db, store: createFreeUsageStore(db, options) };
}

test('นับครั้งแรกของวัน ผู้ใช้เดิม+ของเดิม+วันเดิมไม่นับซ้ำ วันใหม่นับใหม่', () => {
  const { store } = freshStore();
  const first = store.recordUse({ itemId: ITEM, userId: USER, nowMs: T0 });
  assert.deepEqual(
    { counted: first.counted, reason: first.reason, total: first.totalForItem, today: first.todayForItem },
    { counted: true, reason: 'counted', total: 1, today: 1 }
  );
  const dup = store.recordUse({ itemId: ITEM, userId: USER, nowMs: T0 + 60_000 });
  assert.equal(dup.counted, false);
  assert.equal(dup.reason, 'already_counted_today');
  assert.equal(dup.totalForItem, 1);
  // ของชิ้นอื่นนับแยก และผู้ใช้คนอื่นนับเพิ่ม
  assert.equal(store.recordUse({ itemId: ITEM2, userId: USER, nowMs: T0 }).counted, true);
  assert.equal(store.recordUse({ itemId: ITEM, userId: USER2, nowMs: T0 }).totalForItem, 2);
  // ข้ามเที่ยงคืนเวลาไทย (23:30 -> 00:30 วันถัดไป) นับใหม่ได้
  const lateNight = Date.parse('2026-12-21T23:30:00+07:00');
  assert.equal(store.recordUse({ itemId: ITEM, userId: USER, nowMs: lateNight }).counted, false);
  const afterMidnight = Date.parse('2026-12-22T00:30:00+07:00');
  const nextDay = store.recordUse({ itemId: ITEM, userId: USER, nowMs: afterMidnight });
  assert.equal(nextDay.counted, true);
  assert.equal(nextDay.totalForItem, 3);
  assert.equal(nextDay.todayForItem, 1);
  assert.equal(nextDay.dayKey, '2026-12-22');
});

test('กันซ้ำระดับอุปกรณ์: ล็อกเอาต์/เปลี่ยนบัญชีเครื่องเดิมวันเดิมไม่นับซ้ำ', () => {
  const { store } = freshStore();
  assert.equal(store.recordUse({ itemId: ITEM, userId: USER, deviceId: 'device-abc', nowMs: T0 }).counted, true);
  // บัญชีอื่นแต่เครื่องเดิม
  assert.equal(store.recordUse({ itemId: ITEM, userId: USER2, deviceId: 'device-abc', nowMs: T0 }).counted, false);
  // ไม่ล็อกอินแต่เครื่องเดิม
  assert.equal(store.recordUse({ itemId: ITEM, deviceId: 'device-abc', nowMs: T0 }).counted, false);
  // บัญชีเดิมเครื่องใหม่ก็ไม่นับซ้ำ (userId เคยเห็นแล้ว)
  assert.equal(store.recordUse({ itemId: ITEM, userId: USER, deviceId: 'device-xyz', nowMs: T0 }).counted, false);
  // คนใหม่เครื่องใหม่นับได้
  assert.equal(store.recordUse({ itemId: ITEM, userId: USER2, deviceId: 'device-xyz', nowMs: T0 }).counted, true);
  assert.equal(store.getItemCount(ITEM), 2);
});

test('ของไม่มีจริง / ไม่มีตัวตน ไม่นับและไม่ throw', () => {
  const { store } = freshStore();
  assert.equal(store.recordUse({ itemId: 'template:ไม่มีจริง', userId: USER, nowMs: T0 }).reason, 'unknown_item');
  const noActor = store.recordUse({ itemId: ITEM, nowMs: T0 });
  assert.equal(noActor.counted, false);
  assert.equal(noActor.reason, 'missing_actor');
  assert.equal(store.getItemCount(ITEM), 0);
  assert.equal(store.getItemCount('ไม่มี'), 0);
});

test('ไม่เก็บข้อมูลส่วนตัว: ใน DB มีแต่ hash ไม่มี userId/deviceId ดิบ', () => {
  const { db, store } = freshStore({ salt: 'test-salt' });
  store.recordUse({ itemId: ITEM, userId: USER, deviceId: 'device-secret-123', nowMs: T0 });
  const seen = db.prepare('SELECT * FROM free_usage_seen').all();
  assert.equal(seen.length, 2);
  const dump = JSON.stringify([
    seen,
    db.prepare('SELECT * FROM free_usage_counts').all(),
    db.prepare('SELECT * FROM free_usage_daily').all()
  ]);
  assert.ok(!dump.includes(USER));
  assert.ok(!dump.includes('device-secret-123'));
  for (const row of seen) assert.match(row.actor_hash, /^[0-9a-f]{64}$/);
  // hash แยก namespace และเปลี่ยนตาม salt
  assert.notEqual(hashActorId('user', USER, 'a'), hashActorId('device', USER, 'a'));
  assert.notEqual(hashActorId('user', USER, 'a'), hashActorId('user', USER, 'b'));
  assert.equal(hashActorId('user', '', 'a'), '');
});

test('persistent ข้ามการเปิดไฟล์ใหม่ (รีสตาร์ทเซิร์ฟเวอร์ยอดไม่หาย กันซ้ำยังทำงาน)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'free-usage-'));
  const file = path.join(dir, 'free-usage.db');
  try {
    const first = openFreeUsageDatabase(file, { salt: 's1' });
    first.store.recordUse({ itemId: ITEM, userId: USER, nowMs: T0 });
    first.store.recordUse({ itemId: ITEM, userId: USER2, nowMs: T0 });
    first.db.close();

    const second = openFreeUsageDatabase(file, { salt: 's1' });
    assert.equal(second.store.getItemCount(ITEM), 2);
    assert.equal(second.store.recordUse({ itemId: ITEM, userId: USER, nowMs: T0 + 1000 }).counted, false);
    assert.equal(second.store.recordUse({ itemId: ITEM, userId: USER, nowMs: T0 + DAY }).counted, true);
    second.db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('usageSummary / getCounts / dailySeries รูปแบบเดียวกับของเดิม + ยอดวันนี้', () => {
  const { store } = freshStore();
  store.recordUse({ itemId: ITEM, userId: USER, nowMs: T0 - DAY });
  store.recordUse({ itemId: ITEM, userId: USER, nowMs: T0 });
  store.recordUse({ itemId: ITEM, userId: USER2, nowMs: T0 });
  store.recordUse({ itemId: ITEM2, userId: USER, nowMs: T0 });

  assert.deepEqual(store.getCounts(), { [ITEM]: 3, [ITEM2]: 1 });
  const summary = store.usageSummary({ nowMs: T0 });
  assert.equal(summary[0].itemId, ITEM);
  assert.equal(summary[0].uses, 3);
  assert.equal(summary[0].todayUses, 2);
  assert.ok(summary[0].title);
  const all = store.usageSummary({ includeZero: true, nowMs: T0 });
  assert.equal(all.length, FREE_LIBRARY_ITEMS.length);
  assert.ok(all.some(i => i.uses === 0));

  const series = store.dailySeries({ itemId: ITEM, days: 3, nowMs: T0 });
  assert.deepEqual(series.map(s => s.uses), [0, 1, 2]);
  assert.equal(series[2].dayKey, '2026-12-21');
  const totalSeries = store.dailySeries({ days: 2, nowMs: T0 });
  assert.deepEqual(totalSeries.map(s => s.uses), [1, 3]);
});

test('migrateFromState: นำเข้ายอด pure เดิมแบบ MAX เรียกซ้ำไม่บวกซ้ำ ไม่ลดยอดเซิร์ฟเวอร์', () => {
  const { store } = freshStore();
  let state = createUsageState();
  state = pureRecordUse(state, { itemId: ITEM, userId: USER, nowMs: T0 }).state;
  state = pureRecordUse(state, { itemId: ITEM, userId: USER2, nowMs: T0 }).state;
  state = pureRecordUse(state, { itemId: ITEM2, userId: USER, nowMs: T0 }).state;

  const first = store.migrateFromState(state, T0);
  assert.equal(first.counts[ITEM], 2);
  assert.equal(first.counts[ITEM2], 1);
  const again = store.migrateFromState(state, T0);
  assert.equal(again.counts[ITEM], 2);
  // เซิร์ฟเวอร์นับต่อจากยอดที่ย้ายมา และ state เก่าไม่ฉุดยอดลง
  store.recordUse({ itemId: ITEM, userId: '333333333333333333', nowMs: T0 });
  assert.equal(store.migrateFromState(state, T0).counts[ITEM], 3);
  // state ขยะไม่พัง
  assert.equal(store.migrateFromState(null, T0).importedItems, 0);
  assert.equal(store.migrateFromState({ counts: { 'ของปลอม': 99 } }, T0).counts['ของปลอม'], undefined);
});

test('pruneSeen กวาดรอยเก่าเกินกำหนด ยอดรวมไม่หาย', () => {
  const { db, store } = freshStore({ keepSeenDays: 2 });
  store.recordUse({ itemId: ITEM, userId: USER, nowMs: T0 });
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM free_usage_seen').get().c, 1);
  // อีก 5 วันต่อมา recordUse จะกวาดรอยวันเก่าทิ้งเอง
  store.recordUse({ itemId: ITEM2, userId: USER, nowMs: T0 + 5 * DAY });
  const days = db.prepare('SELECT DISTINCT day_key FROM free_usage_seen').all().map(r => r.day_key);
  assert.deepEqual(days, ['2026-12-26']);
  assert.equal(store.getItemCount(ITEM), 1);
  assert.equal(store.pruneSeen(T0 + 10 * DAY) >= 1, true);
});
