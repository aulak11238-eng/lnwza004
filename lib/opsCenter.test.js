import test from 'node:test';
import assert from 'node:assert/strict';
import {
  abTestResults,
  aiProviderDashboard,
  assignAbVariant,
  buildExceptionCenter,
  gameEconomyReport,
  safeCsv,
  validateCitations,
  validateMemoryContent
} from './opsCenter.js';

test('exception center aggregates and sorts critical first', () => {
  const center = buildExceptionCenter({
    payoutPlan: { overdueCount: 2, openCount: 3, openAmountThb: 1500, oldestAgeHours: 100 },
    reconciliation: { mismatches: [{ ref: 'MV-1', kind: 'delivered_unpaid', priceThb: 100, paidThb: 0 }] },
    refundCases: [{ kind: 'dispute', status: 'escalated', amountThb: 149, reason: 'ไม่ได้รับของ', orderRef: 'MV-2' }],
    orders: [{ ref: 'MV-3', status: 'pending_review', createdAt: '2026-12-19T00:00:00.000Z' }],
    aiProviders: [{ name: 'gemini', circuitOpen: true }],
    lowStock: [{ id: 'p1', title: 'Pro', availableCount: 1 }],
    nowMs: Date.parse('2026-12-21T12:00:00.000Z')
  });
  assert.equal(center.counts.critical, 3);
  assert.equal(center.items[0].severity, 'critical');
  assert.match(center.alertTh, /วิกฤต/);
  const cleanCenter = buildExceptionCenter({ aiProviders: [{ name: 'gemini' }] });
  assert.equal(cleanCenter.counts.total, 0);
  const noAi = buildExceptionCenter({});
  assert.ok(noAi.items.some(i => i.kind === 'ai_not_configured'));
});

test('safe csv blocks formula injection', () => {
  const csv = safeCsv([{ a: '=HYPERLINK("x")', b: 'ปกติ' }], ['a', 'b']);
  assert.match(csv, /"'=HYPERLINK/);
  assert.match(csv, /"ปกติ"/);
});

test('ai dashboard, citation validation, memory guard', () => {
  const dash = aiProviderDashboard({
    routerStatus: { configured: true, providers: [{ name: 'gemini', model: 'm', circuitOpen: false }] },
    attempts: [
      { provider: 'gemini', ok: true, tokensUsed: 100, ms: 500 },
      { provider: 'gemini', ok: false, tokensUsed: 0, ms: 1500 }
    ]
  });
  assert.equal(dash.providers[0].successRatePercent, 50);
  assert.equal(dash.providers[0].avgMs, 1000);

  const okCite = validateCitations('ตอบพร้อมแหล่ง [1]', [{ title: 'ข่าว', url: 'https://example.com/a' }]);
  assert.equal(okCite.ok, true);
  const badCite = validateCitations('อ้างมั่ว [3]', [{ title: 'ข่าว', url: 'https://example.com/a' }]);
  assert.equal(badCite.ok, false);
  assert.deepEqual(badCite.invalidCitations, [3]);
  assert.equal(validateCitations('x', [{ title: 'ปลอม', url: 'javascript:alert(1)' }]).validSources.length, 0);

  assert.equal(validateMemoryContent('ชอบแมวขาว').ok, true);
  assert.equal(validateMemoryContent('api_key=abc123').ok, false);
});

test('live ops economy and deterministic A/B', () => {
  const eco = gameEconomyReport([
    { delta: 100, reason: 'daily' },
    { delta: 50, reason: 'raid' },
    { delta: -120, reason: 'pack_cost' }
  ]);
  assert.equal(eco.faucetCoins, 150);
  assert.equal(eco.sinkCoins, 120);
  assert.equal(eco.sinkFaucetRatio, 0.8);
  assert.match(eco.healthTh, /ปลอดภัย/);
  assert.equal(assignAbVariant('exp1', 'user1'), assignAbVariant('exp1', 'user1'));
  const rows = [
    ...Array.from({ length: 40 }, (_, i) => ({ variant: 'A', converted: i < 4 })),
    ...Array.from({ length: 40 }, (_, i) => ({ variant: 'B', converted: i < 12 }))
  ];
  const results = abTestResults(rows);
  assert.equal(results.winner, 'B');
  assert.equal(abTestResults(rows.slice(0, 10)).winner, null);
});
