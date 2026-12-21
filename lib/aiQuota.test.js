import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createAppDatabase } from './db.js';
import { createAiQuotaManager, extractGuildIdFromOrder, resolvePlanFromProductId } from './aiQuota.js';

test('aiQuota defaults to Free 5K tier, enforces cap, resets after 30 days, and upgrades cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-aiq-'));
  try {
    const { db } = createAppDatabase(tmpDir);
    const qm = createAiQuotaManager(db);
    const gid = '111222333444555666';
    const t0 = Date.parse('2026-12-01T00:00:00.000Z');

    const initial = qm.getQuota(gid, t0);
    assert.equal(initial.planCode, 'free');
    assert.equal(initial.monthlyTokenLimit, 5000);
    assert.equal(qm.checkQuota(gid, t0).allowed, true);

    const afterConsume = qm.consumeTokens(gid, 5200, t0);
    assert.equal(afterConsume.remainingTokens, 0);
    assert.equal(qm.checkQuota(gid, t0).allowed, false);

    // After 31 days -> auto reset
    const afterReset = qm.getQuota(gid, t0 + 31 * 86400 * 1000);
    assert.equal(afterReset.usedTokens, 0);
    assert.equal(afterReset.remainingTokens, 5000);

    // Upgrade to Ultra 1M
    const ultraPlan = resolvePlanFromProductId('ai_ultra_1m');
    assert.ok(ultraPlan);
    const upgraded = qm.activatePlan(gid, 'ai_ultra_1m', t0);
    assert.equal(upgraded.planCode, 'ultra');
    assert.equal(upgraded.monthlyTokenLimit, 1_000_000);
    assert.equal(upgraded.maxOutputTokens, 1200);
    assert.equal(qm.listGuildQuotas().length, 1);

    // Refund tokens (AI router ทุกเจ้าพังหลังจองเครดิต) ไม่ต่ำกว่า 0
    qm.consumeTokens(gid, 300, t0);
    assert.equal(qm.refundTokens(gid, 120, t0).usedTokens, 180);
    assert.equal(qm.refundTokens(gid, 9999, t0).usedTokens, 0);
    assert.equal(qm.refundTokens('ไม่ใช่ guild id', 10, t0), null);

    // Extract รหัสเซิร์ฟเวอร์ from order note
    assert.equal(extractGuildIdFromOrder({ note: 'ใส่เซิร์ฟ 111222333444555666 ให้ด้วยครับ' }), gid);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
