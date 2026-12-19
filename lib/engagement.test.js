import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHECKIN_REWARD_SCHEDULE,
  computeCheckinReward,
  escapeCsvCell,
  formatFlashCountdown,
  getPreviousDateKey,
  matchAutoReply,
  rowsToCsv
} from './engagement.js';

test('computeCheckinReward starts streak at 1 and rewards consecutive days up to Day 7 jackpot', () => {
  const d1 = computeCheckinReward('', 0, '2026-12-10');
  assert.equal(d1.ok, true);
  assert.equal(d1.streak, 1);
  assert.equal(d1.rewardAmount, CHECKIN_REWARD_SCHEDULE[0]);

  const d2 = computeCheckinReward('2026-12-10', 1, '2026-12-11');
  assert.equal(d2.ok, true);
  assert.equal(d2.streak, 2);

  const d7 = computeCheckinReward('2026-12-15', 6, '2026-12-16');
  assert.equal(d7.ok, true);
  assert.equal(d7.streak, 7);
  assert.equal(d7.isMilestoneDay7, true);
  assert.equal(d7.rewardAmount, CHECKIN_REWARD_SCHEDULE[6]);
});

test('computeCheckinReward resets missed streak and blocks same-day duplicate check-in', () => {
  const sameDay = computeCheckinReward('2026-12-18', 4, '2026-12-18');
  assert.equal(sameDay.ok, false);
  assert.equal(sameDay.alreadyClaimed, true);

  const missed = computeCheckinReward('2026-12-15', 5, '2026-12-18');
  assert.equal(missed.ok, true);
  assert.equal(missed.streak, 1);
  assert.equal(missed.cycleDay, 1);
});

test('getPreviousDateKey handles month boundaries properly', () => {
  assert.equal(getPreviousDateKey('2026-03-01'), '2026-02-28');
  assert.equal(getPreviousDateKey('invalid'), '');
});

test('escapeCsvCell neutralizes spreadsheet formula injection and quotes commas cleanly', () => {
  assert.equal(escapeCsvCell('=cmd|calc'), "'=cmd|calc");
  assert.equal(escapeCsvCell('+SUM(A1)'), "'+SUM(A1)");
  assert.equal(escapeCsvCell('@evil'), "'@evil");
  assert.equal(escapeCsvCell('hello, "world"'), '"hello, ""world"""');

  const csv = rowsToCsv(['Ref', 'Note'], [['MV-1', '=1+1']], { bom: false });
  assert.equal(csv, "Ref,Note\nMV-1,'=1+1");
});

test('formatFlashCountdown formats future durations cleanly and handles expiry', () => {
  const now = Date.parse('2026-12-18T10:00:00Z');
  assert.equal(formatFlashCountdown('2026-12-18T09:59:00Z', now), 'หมดเวลา Flash Sale');
  assert.equal(formatFlashCountdown('2026-12-18T12:15:00Z', now), 'เหลือ 2ชม. 15น.');
  assert.equal(formatFlashCountdown('2026-12-18T10:05:09Z', now), 'เหลือ 5น. 09วิ.');
});

test('matchAutoReply supports exact and contains modes case-insensitively', () => {
  const rules = [
    { id: 1, triggerText: '!ราคา', matchMode: 'exact', responseText: 'เริ่มต้น 39 บาท' },
    { id: 2, triggerText: 'โอนเงิน', matchMode: 'contains', responseText: 'เบอร์พร้อมเพย์ 096-973-2390' }
  ];
  assert.equal(matchAutoReply('!ราคา', rules)?.id, 1);
  assert.equal(matchAutoReply('!ราคา เท่าไหร่', rules), null);
  assert.equal(matchAutoReply('อยากโอนเงินครับ', rules)?.id, 2);
});
