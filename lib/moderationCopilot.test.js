import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeMessage, triageMessages, approveModerationAction,
  explainRecommendation, MAX_TIMEOUT_MINUTES
} from './moderationCopilot.js';

const settings = { enabled: true, antiInvite: true, antiSpam: true, antiRaid: true, minAccountAgeDays: 7, blockedWords: [] };
const USER = '111111111111111111';

test('ข้อความปกติไม่ถูกเสนอโทษ และ copilot ลงมือเองไม่ได้เสมอ', () => {
  const out = analyzeMessage({ content: 'สวัสดีครับ วันนี้ร้านเปิดไหม', authorId: USER, settings });
  assert.equal(out.action, 'none');
  assert.equal(out.autoExecutable, false);
  assert.equal(out.banKickSuggested, false);
});

test('สแกมแจก Nitro + ลิงก์เชิญ = escalate ให้แอดมิน ไม่เสนอแบนเอง', () => {
  const out = analyzeMessage({
    content: 'แจก nitro ฟรี เข้ามาเลย discord.gg/abc123',
    authorId: USER, settings, authorAccountAgeDays: 0
  });
  assert.equal(out.action, 'escalate_admin');
  assert.equal(out.autoExecutable, false);
  assert.equal(out.banKickSuggested, false);
  assert.ok(out.reasonsTh.length >= 2);
});

test('ข้อมูลส่วนตัวในแชทถูกปิดบังในหลักฐาน', () => {
  const out = analyzeMessage({ content: 'เบอร์ผม 0812345678 โทรกลับหน่อย', authorId: USER, settings });
  assert.ok(!out.evidenceRedacted.includes('0812345678'));
  assert.ok(out.signals.some(s => s.code === 'personal_data_leak'));
});

test('แอดมิน/บอทเป็นผู้ส่ง = ไม่เสนอโทษ ส่งให้คนตรวจกันเอง', () => {
  const out = analyzeMessage({
    content: '@everyone ประกาศสำคัญ', authorId: USER, settings, isAuthorAdmin: true
  });
  assert.equal(out.action, 'escalate_admin');
});

test('อนุมัติได้เฉพาะ warn/delete/timeout ไม่เกินเพดาน เป้าเดียว', () => {
  const rec = { action: 'timeout', suggestedTimeoutMinutes: 10, authorId: USER, reasonsTh: ['สแปม'] };
  const ok = approveModerationAction(rec, { isAdmin: true, approvedBy: '222222222222222222' });
  assert.equal(ok.ok, true);
  assert.equal(ok.instruction.timeoutMinutes, 10);
  assert.equal(ok.executed, false);

  assert.equal(approveModerationAction(rec, { isAdmin: false }).code, 'admin_required');
  assert.equal(
    approveModerationAction(rec, { isAdmin: true, action: 'ban', targetUserId: USER }).code,
    'ban_kick_manual_only'
  );
  assert.equal(
    approveModerationAction(rec, { isAdmin: true, action: 'mass_ban', targetUserId: USER }).code,
    'ban_kick_manual_only'
  );
  assert.equal(
    approveModerationAction(rec, { isAdmin: true, timeoutMinutes: MAX_TIMEOUT_MINUTES + 1 }).code,
    'timeout_out_of_range'
  );
  assert.equal(
    approveModerationAction(rec, { isAdmin: true, targetIsAdmin: true }).code,
    'protected_target'
  );
  assert.equal(
    approveModerationAction({ action: 'delete_message' }, { isAdmin: true }).code,
    'message_required'
  );
});

test('triage เรียงเรื่องด่วนก่อนและสรุปจำนวน', () => {
  const out = triageMessages([
    { content: 'สวัสดี', authorId: USER, settings },
    { content: 'แจก nitro ฟรี discord.gg/x', authorId: USER, settings, authorAccountAgeDays: 0 },
    { content: '@everyone @everyone', authorId: USER, settings }
  ]);
  assert.equal(out.total, 3);
  assert.equal(out.queue[0].action, 'escalate_admin');
  assert.equal(out.autoExecutable, false);
});

test('อธิบายเหตุผล: ไม่มี router ใช้ deterministic, มี router ปิดบังซ้ำขาออก', async () => {
  const rec = analyzeMessage({ content: 'เบอร์ 0812345678 แจก nitro ฟรี', authorId: USER, settings });
  const fallback = await explainRecommendation(rec, {});
  assert.equal(fallback.usedLlm, false);
  assert.ok(!fallback.explanationTh.includes('0812345678'));

  const router = {
    async call() { return { ok: true, provider: 'mock', content: 'ผู้ใช้เบอร์ 0812345678 ส่งสแกม' }; }
  };
  const explained = await explainRecommendation(rec, { router });
  assert.equal(explained.usedLlm, true);
  assert.ok(!explained.explanationTh.includes('0812345678'));
});
