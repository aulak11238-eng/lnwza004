import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SEASON_CONFIG,
  formatRemainingCountdown,
  getCurrentWeeklySeasonWindow,
  sanitizeSeasonConfig
} from './season.js';

test('getCurrentWeeklySeasonWindow returns a valid 7-day Bangkok Monday-to-Monday season window', () => {
  const sampleMs = Date.parse('2026-12-19T08:00:00.000Z'); // Saturday in BKK
  const win = getCurrentWeeklySeasonWindow(sampleMs);
  assert.match(win.seasonKey, /^\d{4}-W\d{2}$/);
  const spanMs = Date.parse(win.endsAtIso) - Date.parse(win.startedAtIso);
  assert.equal(spanMs, 7 * 86400_000);
  assert.ok(win.remainingMs > 0 && win.remainingMs <= 7 * 86400_000);
});

test('sanitizeSeasonConfig falls back to defaults and clamps lengths safely', () => {
  const cfg = sanitizeSeasonConfig({ title: '  ', firstPrizeLabel: 'A'.repeat(120) });
  assert.equal(cfg.title, DEFAULT_SEASON_CONFIG.title);
  assert.equal(cfg.firstPrizeLabel.length, 70);
});

test('formatRemainingCountdown formats multi-day, intra-day, and ended timestamps cleanly', () => {
  const now = Date.parse('2026-12-19T00:00:00.000Z');
  assert.equal(formatRemainingCountdown('2026-12-21T02:05:00.000Z', now), '2 วัน 2 ชม. 5 น.');
  assert.equal(formatRemainingCountdown('2026-12-19T01:02:03.000Z', now), '01:02:03');
  assert.equal(formatRemainingCountdown('2026-12-18T23:59:59.000Z', now), 'จบช่วงเวลาแล้ว');
});
