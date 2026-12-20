import test from 'node:test';
import assert from 'node:assert/strict';
import {
  payoutAdminQueue,
  payoutPublicTransparency,
  payoutSlaView,
  payoutZeroBacklogPlan
} from './payoutOps.js';

const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const hoursAgo = h => new Date(NOW - h * 3_600_000).toISOString();

const payouts = [
  { id: 'p1', creatorId: '111', amountThb: 500, status: 'requested', createdAt: hoursAgo(100), updatedAt: hoursAgo(100) },
  { id: 'p2', creatorId: '222', amountThb: 900, status: 'approved_pending_transfer', createdAt: hoursAgo(200), updatedAt: hoursAgo(80) },
  { id: 'p3', creatorId: '333', amountThb: 200, status: 'under_review', createdAt: hoursAgo(10), updatedAt: hoursAgo(10) },
  { id: 'p4', creatorId: '444', amountThb: 300, status: 'paid_manual_confirmed', createdAt: hoursAgo(120), updatedAt: hoursAgo(24), paidManual: { at: hoursAgo(24) } },
  { id: 'p5', creatorId: '555', amountThb: 100, status: 'rejected', createdAt: hoursAgo(50), updatedAt: hoursAgo(40) }
];

test('SLA view flags overdue per status with due date and next action', () => {
  const view = payoutSlaView(payouts[0], NOW);
  assert.equal(view.slaHours, 48);
  assert.equal(view.overdue, true);
  assert.equal(view.overdueHours, 52);
  assert.ok(view.dueAt);
  assert.match(view.nextActionTh, /เริ่มตรวจ/);
  const fresh = payoutSlaView(payouts[2], NOW);
  assert.equal(fresh.overdue, false);
});

test('admin queue sorts most overdue first and excludes closed', () => {
  const queue = payoutAdminQueue(payouts, NOW);
  assert.deepEqual(queue.map(p => p.id), ['p1', 'p2', 'p3']);
});

test('zero backlog plan reports open totals and true zero state', () => {
  const plan = payoutZeroBacklogPlan(payouts, NOW);
  assert.equal(plan.zeroBacklog, false);
  assert.equal(plan.openCount, 3);
  assert.equal(plan.openAmountThb, 1600);
  assert.equal(plan.overdueCount, 2);
  assert.equal(plan.byStatus.requested.count, 1);
  const zero = payoutZeroBacklogPlan(payouts.filter(p => p.status === 'paid_manual_confirmed'), NOW);
  assert.equal(zero.zeroBacklog, true);
  assert.equal(zero.openAmountThb, 0);
});

test('public transparency aggregates without identities', () => {
  const pub = payoutPublicTransparency(payouts, NOW);
  assert.equal(pub.openCount, 3);
  assert.equal(pub.paidCount, 1);
  assert.equal(pub.paidLast30dAmountThb, 300);
  assert.equal(pub.avgHoursRequestToPaid, 96);
  const json = JSON.stringify(pub);
  assert.ok(!json.includes('111'));
  assert.ok(!json.includes('creatorId'));
  assert.equal(pub.transfersRealMoney, false);
  assert.ok(pub.sla.lines.length >= 4);
});
