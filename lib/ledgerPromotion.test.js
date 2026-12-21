import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  buildPublicStatus,
  createLedgerPromotion,
  evaluatePromotion
} from './ledgerPromotion.js';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-21T12:00:00.000Z');

test('promotion requires clean streak and window, mismatch resets', () => {
  const runs = Array.from({ length: 8 }, (_, i) => ({
    at: new Date(NOW - (7 - i) * DAY).toISOString(),
    matched: 10, mismatched: 0, totalAbsDiffSatang: 0
  }));
  assert.equal(evaluatePromotion(runs, undefined, NOW).eligible, true);
  const broken = [...runs, {
    at: new Date(NOW).toISOString(), matched: 9, mismatched: 1, totalAbsDiffSatang: 500
  }];
  const verdict = evaluatePromotion(broken, undefined, NOW);
  assert.equal(verdict.eligible, false);
  assert.equal(verdict.cleanStreak, 0);
  assert.equal(evaluatePromotion(runs.slice(0, 3), undefined, NOW).eligible, false);
});

test('ledger mode promotes only when eligible and rolls back instantly', () => {
  let nowMs = NOW - 8 * DAY;
  const gate = createLedgerPromotion(new DatabaseSync(':memory:'), { now: () => nowMs });
  assert.equal(gate.getMode().mode, 'shadow');
  assert.equal(gate.setMode('primary', { decidedBy: 'owner' }).ok, false);
  for (let i = 0; i < 8; i++) {
    gate.recordShadowRun({ matched: 5, mismatched: 0, totalAbsDiffSatang: 0, at: new Date(nowMs).toISOString() });
    nowMs += DAY;
  }
  const promoted = gate.setMode('primary', { decidedBy: 'owner', reason: 'ยอดตรงครบสัปดาห์' });
  assert.equal(promoted.ok, true);
  assert.equal(gate.getMode().mode, 'primary');
  const back = gate.setMode('shadow', { decidedBy: 'owner', reason: 'ย้อนกลับโหมดเงา' });
  assert.equal(back.ok, true);
  assert.equal(gate.status().mode, 'shadow');
  assert.equal(gate.setMode('primary', { force: true }).ok, false);
});

test('public status reflects real signals and includes changelog', () => {
  const ok = buildPublicStatus({ dbOk: true, botRunning: true, aiConfigured: true, nowMs: NOW });
  assert.equal(ok.overall, 'operational');
  assert.ok(ok.changelog.length >= 3);
  const bad = buildPublicStatus({ dbOk: false, botRunning: false, aiConfigured: false, nowMs: NOW });
  assert.equal(bad.overall, 'outage');
  assert.equal(bad.components.find(c => c.id === 'ai').status, 'degraded');
  assert.match(bad.components.find(c => c.id === 'ledger').noteTh, /โหมดเงา/);
  const cause = buildPublicStatus({ dbOk: true, botRunning: false, botNoteTh: 'กุญแจบอทใช้ไม่ได้ เปลี่ยนในที่เก็บลับแล้วกดลองเชื่อมใหม่', aiConfigured: true, nowMs: NOW });
  assert.match(cause.components.find(c => c.id === 'bot').noteTh, /ที่เก็บลับ/);
});

test('commerce shadow cases summarize by domain and approve per domain only', () => {
  const gate = createLedgerPromotion(new DatabaseSync(':memory:'), { now: () => NOW });
  gate.recordCommerceRun({ results: [
    { domain: 'coupon_claim', clean: true, diffs: [], rust: { riskFlags: [] } },
    { domain: 'stock_check', clean: false, diffs: [{ field: 'ok', node: 'true', rust: 'false' }], rust: { riskFlags: [] } }
  ] }, { refs: ['MV-TEST1', 'MV-TEST2'] });
  const summary = gate.commerceSummary();
  assert.equal(summary.find(s => s.domain === 'coupon_claim').zeroDiff, true);
  assert.equal(summary.find(s => s.domain === 'stock_check').zeroDiff, false);
  assert.equal(gate.approveDomain('coupon_claim', { decidedBy: 'owner' }).ok, false);
  assert.equal(gate.status().commerceByDomain.length, 2);
});
