import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveVoiceStatus, transcribeThai, synthesizeThai, summarizeVoiceTranscript
} from './voiceThai.js';

const groqEnv = {
  VOICE_ENABLED: 'true',
  VOICE_STT_PROVIDER: 'groq_whisper',
  GROQ_API_KEY: 'test-key-not-real'
};
const audio = new Uint8Array([1, 2, 3, 4]);

test('ค่าเริ่มต้นปิดอยู่ และสถานะไม่หลุดค่า key', () => {
  const off = resolveVoiceStatus({});
  assert.equal(off.enabled, false);
  assert.equal(off.ready, false);
  assert.equal(off.paidCallsAllowed, false);

  const on = resolveVoiceStatus(groqEnv);
  assert.equal(on.stt.ready, true);
  assert.ok(!JSON.stringify(on).includes('test-key-not-real'));
});

test('เจ้าจ่ายเงิน/โมเดลนอก allowlist ถูกปฏิเสธ ไม่ fallback ไปคิดเงิน', () => {
  const paid = resolveVoiceStatus({
    VOICE_ENABLED: 'true', VOICE_STT_PROVIDER: 'openai_paid', OPENAI_API_KEY: 'x'
  });
  assert.equal(paid.stt.ready, false);
  assert.match(paid.stt.reasonTh, /allowlist/);

  const badModel = resolveVoiceStatus({ ...groqEnv, VOICE_STT_MODEL: 'โมเดลคิดเงิน' });
  assert.equal(badModel.stt.ready, false);
  assert.match(badModel.stt.reasonTh, /allowlist/);

  const missing = resolveVoiceStatus({ VOICE_ENABLED: 'true', VOICE_STT_PROVIDER: 'groq_whisper' });
  assert.deepEqual(missing.stt.missingEnv, ['GROQ_API_KEY']);
});

test('ถอดเสียงต้องมีความยินยอมก่อน และใช้ fetch mock ไม่เรียกจริง', async () => {
  const noConsent = await transcribeThai({ audioBytes: audio, env: groqEnv });
  assert.equal(noConsent.code, 'consent_required');

  let calledUrl = '';
  const fetchImpl = async (url) => {
    calledUrl = String(url);
    return { ok: true, status: 200, async json() { return { text: 'สวัสดีครับ ประชุมเริ่มแล้ว' }; } };
  };
  const out = await transcribeThai({
    audioBytes: audio, durationSeconds: 30, consentConfirmed: true,
    env: groqEnv, fetchImpl
  });
  assert.equal(out.ok, true);
  assert.equal(out.language, 'th');
  assert.match(out.transcript, /ประชุมเริ่มแล้ว/);
  assert.equal(out.storeAudio, false);
  assert.equal(out.deleteAfterTranscribe, true);
  assert.match(calledUrl, /groq\.com/);
});

test('โควตาฟรีหมด (429) = หยุดและแจ้ง ไม่สลับเจ้าจ่าย', async () => {
  const fetchImpl = async () => ({ ok: false, status: 429, async json() { return {}; } });
  const out = await transcribeThai({
    audioBytes: audio, durationSeconds: 10, consentConfirmed: true,
    env: groqEnv, fetchImpl
  });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'free_quota_exhausted');
});

test('Piper ในเครื่องต้องฉีด localRunner และปิดบังข้อมูลก่อนอ่านออกเสียง', async () => {
  const env = {
    VOICE_ENABLED: 'true', VOICE_TTS_PROVIDER: 'piper_local',
    VOICE_PIPER_BIN: '/usr/bin/piper', VOICE_PIPER_MODEL: '/models/th.onnx'
  };
  const noRunner = await synthesizeThai({ text: 'สวัสดี', env });
  assert.equal(noRunner.code, 'local_runner_required');

  let spoken = '';
  const out = await synthesizeThai({
    text: 'โทรกลับเบอร์ 0812345678 นะครับ', env,
    localRunner: async ({ text }) => { spoken = text; return { audioBytes: new Uint8Array([9]) }; }
  });
  assert.equal(out.ok, true);
  assert.ok(!spoken.includes('0812345678'));
});

test('สรุปประชุม: router mock ปิดบังข้อมูล, ไม่มี router ใช้ fallback เชิงโครงสร้าง', async () => {
  const router = {
    async call(messages) {
      assert.ok(!JSON.stringify(messages).includes('0812345678'));
      return { ok: true, provider: 'mock', content: 'ตกลงเปิดร้านวันจันทร์' };
    }
  };
  const out = await summarizeVoiceTranscript({
    transcript: 'เบอร์ 0812345678 ตกลงเปิดร้านวันจันทร์', router
  });
  assert.equal(out.usedLlm, true);
  assert.match(out.summary, /วันจันทร์/);

  const fallback = await summarizeVoiceTranscript({ transcript: 'บรรทัดหนึ่ง\nบรรทัดสอง' });
  assert.equal(fallback.usedLlm, false);
  assert.match(fallback.summary, /บรรทัดหนึ่ง/);
});
