import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createAppDatabase } from './db.js';
import {
  buildDailySalesEmbed,
  buildDailySalesSummary,
  buildOrderTimelineSteps,
  getBangkokDateKey
} from './dailyReport.js';
import { redeemXpTier, getUserAvailableXp, XP_COUPON_TIERS } from './xpRedeem.js';

test('buildDailySalesSummary computes Bangkok-day totals, pending slips, and top products', () => {
  const now = new Date('2026-12-20T05:00:00.000Z');
  const todayKey = getBangkokDateKey(now);
  const summary = buildDailySalesSummary([
    { title: 'VIP Pack', status: 'delivered', paidAmount: 199, createdAt: '2026-12-20T02:00:00.000Z' },
    { title: 'VIP Pack', status: 'paid', paidAmount: 199, autoDeliverError: 'timeout', createdAt: '2026-12-20T04:00:00.000Z' },
    { title: 'Other', status: 'pending_review', paidAmount: 50, createdAt: '2026-12-20T04:30:00.000Z' },
    { title: 'Old Order', status: 'delivered', paidAmount: 999, createdAt: '2026-12-18T00:00:00.000Z' }
  ], todayKey);

  assert.equal(summary.ordersToday, 3);
  assert.equal(summary.paidCount, 2);
  assert.equal(summary.revenueToday, 398);
  assert.equal(summary.pendingSlips, 1);
  assert.equal(summary.failedAuto, 1);
  assert.equal(summary.topProducts[0].title, 'VIP Pack');
  assert.equal(summary.topProducts[0].count, 2);

  const embed = buildDailySalesEmbed(summary);
  assert.ok(embed.title.includes(todayKey));
  assert.equal(embed.fields.length, 5);
});

test('buildOrderTimelineSteps reflects payment, queue, progress, and completion cleanly', () => {
  const t1 = buildOrderTimelineSteps({ status: 'pending_payment', serviceStatus: '' });
  assert.equal(t1.steps[1].active, true);
  assert.equal(t1.steps[4].done, false);

  const t2 = buildOrderTimelineSteps({ status: 'paid', serviceStatus: 'in_progress' });
  assert.equal(t2.steps[2].done, true);
  assert.equal(t2.steps[3].active, true);

  const t3 = buildOrderTimelineSteps({ status: 'delivered', serviceStatus: 'completed' });
  assert.equal(t3.steps[4].done, true);
});

test('redeemXpTier converts XP into a single-use coupon and decrements available balance', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-xp-'));
  try {
    const { db } = createAppDatabase(tmpDir);
    const uid = '123456789012345678';
    const now = new Date().toISOString();
    db.prepare('INSERT INTO guild_xp (guild_id, discord_user_id, username, xp, level, messages, last_xp_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('999888777666555444', uid, 'tester', 50, 2, 10, 0, now);
    db.prepare('INSERT INTO user_checkins (discord_user_id, streak, total_checkins, last_checkin_date, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(uid, 2, 2, '2026-12-20', now);

    const before = getUserAvailableXp(db, uid);
    assert.equal(before.availableXp, 80);

    const redeemed = redeemXpTier(db, uid, 'xp_10');
    assert.ok(redeemed.code.startsWith('XP-'));
    assert.equal(redeemed.availableXp, 50);

    const row = db.prepare('SELECT code, discount_value, max_uses FROM coupons WHERE code = ?').get(redeemed.code);
    assert.equal(row.discount_value, 10);
    assert.equal(row.max_uses, 1);

    const saved = db.prepare('SELECT code, source FROM user_saved_coupons WHERE discord_user_id = ? AND code = ?').get(uid, redeemed.code);
    assert.equal(saved.source, 'xp_redeem');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
