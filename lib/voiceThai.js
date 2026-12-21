// voiceThai.js — Voice ไทยแบบ adapter: ถอดเสียง/สรุปประชุม/อ่านตอบ
// ใช้เฉพาะช่องทางฟรีจริงหรือรันในเครื่องตัวเอง (เฟส 4 ส่วน D)
//
// หลักการ "ฟรีได้จริง ไม่เรียกจ่ายเงิน":
// - ปิดเป็นค่าเริ่มต้น ต้องตั้ง VOICE_ENABLED=true เองเท่านั้น
// - allowlist เจ้า/โมเดลฟรีเท่านั้น: Groq Whisper (free tier, ใช้
//   GROQ_API_KEY เดิมของ aiRouter), Cloudflare Workers AI Whisper/MeloTTS
//   (free allocation, ใช้ token เดิม), Gemini (free tier, key เดิม),
//   whisper.cpp / Piper รันในเครื่อง (ไม่มีค่า API เลย)
// - โมเดล/เจ้าที่อยู่นอกรายชื่อที่อนุญาต = ปฏิเสธ ไม่หนีไปใช้เจ้าที่ต้องจ่าย
//   VOICE_ALLOW_PAID ไม่มีผล โมดูลนี้ไม่มีเส้นทางจ่ายเงินให้เปิด
// - โควตาฟรีหมด (429) = รายงานว่าใช้ไม่ได้ ไม่สลับไปคิดเงินเงียบ ๆ
// - ไม่ใส่ key ในโค้ด อ่านชื่อ env เท่านั้น สถานะที่คืนไม่รวมค่า key
// - ต้องยืนยันความยินยอมบันทึกเสียงก่อนถอดเสียงทุกครั้ง ไม่เก็บไฟล์เสียง
//   คืน deleteAfterTranscribe=true ให้ผู้เรียกทิ้งไฟล์ทันที
// - สรุป/ตอบคำถามใช้ aiRouter/aiAgent เดิม (เจ้าฟรีสลับอัตโนมัติอยู่แล้ว)
//   และปิดบังข้อมูลส่วนตัวก่อนเข้า LLM เสมอ

import { redactSensitive } from './aiAgent.js';

const clean = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const truthy = v => ['1', 'true', 'yes', 'on'].includes(clean(v, 10).toLowerCase());

export const VOICE_LANGUAGE = 'th';
export const MAX_AUDIO_SECONDS = 180;
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
export const MAX_TTS_CHARS = 600;

// เจ้าถอดเสียงที่อนุญาต: ฟรีหรือในเครื่องเท่านั้น
export const STT_PROVIDERS = Object.freeze({
  groq_whisper: Object.freeze({
    labelTh: 'Groq Whisper (โควตาฟรี ใช้ GROQ_API_KEY เดิม)',
    requiredEnv: Object.freeze(['GROQ_API_KEY']),
    defaultModel: 'whisper-large-v3-turbo',
    allowedModels: Object.freeze(['whisper-large-v3-turbo', 'whisper-large-v3', 'distil-whisper-large-v3-en']),
    kind: 'groq'
  }),
  cloudflare_whisper: Object.freeze({
    labelTh: 'Cloudflare Workers AI Whisper (โควตาฟรีรายวัน)',
    requiredEnv: Object.freeze(['CLOUDFLARE_AI_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']),
    defaultModel: '@cf/openai/whisper-large-v3-turbo',
    allowedModels: Object.freeze(['@cf/openai/whisper-large-v3-turbo', '@cf/openai/whisper']),
    kind: 'cloudflare'
  }),
  gemini: Object.freeze({
    labelTh: 'Gemini ถอดเสียง (free tier ใช้ GEMINI_API_KEY เดิม)',
    requiredEnv: Object.freeze(['GEMINI_API_KEY']),
    defaultModel: 'gemini-2.5-flash',
    allowedModels: Object.freeze(['gemini-2.5-flash', 'gemini-2.5-flash-lite']),
    kind: 'gemini'
  }),
  whisper_cpp_local: Object.freeze({
    labelTh: 'whisper.cpp รันในเครื่องตัวเอง (ไม่มีค่า API)',
    requiredEnv: Object.freeze(['VOICE_WHISPER_CPP_BIN', 'VOICE_WHISPER_CPP_MODEL']),
    defaultModel: 'local',
    allowedModels: Object.freeze(['local']),
    kind: 'local'
  })
});

export const TTS_PROVIDERS = Object.freeze({
  piper_local: Object.freeze({
    labelTh: 'Piper TTS รันในเครื่องตัวเอง (ไม่มีค่า API)',
    requiredEnv: Object.freeze(['VOICE_PIPER_BIN', 'VOICE_PIPER_MODEL']),
    defaultModel: 'local',
    allowedModels: Object.freeze(['local']),
    kind: 'local'
  }),
  cloudflare_melotts: Object.freeze({
    labelTh: 'Cloudflare Workers AI MeloTTS (โควตาฟรีรายวัน)',
    requiredEnv: Object.freeze(['CLOUDFLARE_AI_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']),
    defaultModel: '@cf/myshell-ai/melotts',
    allowedModels: Object.freeze(['@cf/myshell-ai/melotts']),
    kind: 'cloudflare'
  })
});

function resolveOne(env, providers, providerEnvName, modelEnvName) {
  const name = clean(env?.[providerEnvName], 60).toLowerCase();
  if (!name || name === 'disabled' || name === 'off') {
    return { configured: false, provider: '', model: '', missingEnv: [], reasonTh: `ยังไม่ได้ตั้ง ${providerEnvName}` };
  }
  const def = providers[name];
  if (!def) {
    return {
      configured: false, provider: name, model: '', missingEnv: [],
      reasonTh: `เจ้า "${name}" ไม่อยู่ใน allowlist ช่องทางฟรี ระบบไม่เรียกเจ้าจ่ายเงินให้`
    };
  }
  const model = clean(env?.[modelEnvName], 120) || def.defaultModel;
  if (!def.allowedModels.includes(model)) {
    return {
      configured: false, provider: name, model, missingEnv: [],
      reasonTh: `โมเดล "${model}" ไม่อยู่ใน allowlist โมเดลฟรีของ ${name} จึงไม่เรียกใช้ (กันเผลอใช้โมเดลคิดเงิน)`
    };
  }
  const missingEnv = def.requiredEnv.filter(key => !clean(env?.[key], 500));
  return {
    configured: missingEnv.length === 0,
    provider: name,
    labelTh: def.labelTh,
    model,
    kind: def.kind,
    missingEnv,
    reasonTh: missingEnv.length ? `ขาดตัวแปรแวดล้อม: ${missingEnv.join(', ')}` : ''
  };
}

/**
 * สถานะ voice จาก env อย่างเดียว ไม่คืนค่า key ใด ๆ
 * เปิดใช้เมื่อ VOICE_ENABLED=true และตั้งเจ้าที่อยู่ใน allowlist ครบเท่านั้น
 */
export function resolveVoiceStatus(env = process.env) {
  const enabled = truthy(env?.VOICE_ENABLED);
  const stt = resolveOne(env, STT_PROVIDERS, 'VOICE_STT_PROVIDER', 'VOICE_STT_MODEL');
  const tts = resolveOne(env, TTS_PROVIDERS, 'VOICE_TTS_PROVIDER', 'VOICE_TTS_MODEL');
  return {
    enabled,
    language: VOICE_LANGUAGE,
    freeOnly: true,
    paidCallsAllowed: false,
    stt: { ...stt, ready: enabled && stt.configured },
    tts: { ...tts, ready: enabled && tts.configured },
    ready: enabled && (stt.configured || tts.configured),
    noteTh: enabled
      ? 'ใช้เฉพาะโควตาฟรี/รันในเครื่อง โควตาหมดจะหยุดและแจ้ง ไม่สลับไปเจ้าจ่ายเงิน'
      : 'Voice ปิดอยู่ ตั้ง VOICE_ENABLED=true และ VOICE_STT_PROVIDER/VOICE_TTS_PROVIDER เป็นเจ้าใน allowlist ฟรีก่อน'
  };
}

function guardAudio({ audioBytes, durationSeconds, consentConfirmed }) {
  if (!consentConfirmed) {
    return { ok: false, code: 'consent_required', reason: 'ต้องได้รับความยินยอมจากผู้ร่วมสนทนาก่อนบันทึก/ถอดเสียงทุกครั้ง' };
  }
  const size = audioBytes?.byteLength ?? audioBytes?.length ?? 0;
  if (!size) return { ok: false, code: 'empty_audio', reason: 'ไม่มีไฟล์เสียงให้ถอด' };
  if (size > MAX_AUDIO_BYTES) {
    return { ok: false, code: 'audio_too_large', reason: `ไฟล์เสียงใหญ่เกิน ${Math.floor(MAX_AUDIO_BYTES / 1024 / 1024)} MB แบ่งเป็นช่วงสั้น ๆ ก่อน` };
  }
  const seconds = Number(durationSeconds) || 0;
  if (seconds > MAX_AUDIO_SECONDS) {
    return { ok: false, code: 'audio_too_long', reason: `ถอดเสียงได้ครั้งละไม่เกิน ${MAX_AUDIO_SECONDS} วินาที (กันโควตาฟรีหมดเร็ว) แบ่งช่วงก่อน` };
  }
  return { ok: true, size };
}

function toBase64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

/**
 * ถอดเสียงไทยผ่านเจ้าฟรีที่ตั้งไว้ fetchImpl ฉีดได้สำหรับเทสต์
 * เจ้า local (whisper.cpp) ต้องฉีด localRunner({bin, model, audioBytes, language})
 * โมดูลนี้ไม่ spawn process เอง
 */
export async function transcribeThai({
  audioBytes, mimeType = 'audio/ogg', durationSeconds = 0,
  consentConfirmed = false, env = process.env, fetchImpl, localRunner
} = {}) {
  const status = resolveVoiceStatus(env);
  if (!status.stt.ready) {
    return { ok: false, code: 'voice_not_configured', reason: status.stt.reasonTh || status.noteTh, status };
  }
  const guard = guardAudio({ audioBytes, durationSeconds, consentConfirmed });
  if (!guard.ok) return guard;

  const doFetch = fetchImpl || ((...args) => fetch(...args));
  const { provider, model, kind } = status.stt;
  try {
    let text = '';
    if (kind === 'local') {
      if (typeof localRunner !== 'function') {
        return {
          ok: false, code: 'local_runner_required',
          reason: 'whisper.cpp ต้องให้ฝั่งเซิร์ฟเวอร์ฉีด localRunner เข้ามา โมดูลนี้ไม่รัน process เอง'
        };
      }
      const out = await localRunner({
        bin: clean(env.VOICE_WHISPER_CPP_BIN, 300),
        modelPath: clean(env.VOICE_WHISPER_CPP_MODEL, 300),
        audioBytes, mimeType, language: VOICE_LANGUAGE
      });
      text = clean(out?.text, 20000);
    } else if (kind === 'groq') {
      const form = new FormData();
      form.append('file', new Blob([audioBytes], { type: mimeType }), 'voice.ogg');
      form.append('model', model);
      form.append('language', VOICE_LANGUAGE);
      form.append('response_format', 'json');
      const res = await doFetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${clean(env.GROQ_API_KEY, 500)}` },
        body: form,
        signal: AbortSignal.timeout(60000)
      });
      if (res.status === 429) return quotaExhausted(provider);
      const data = await res.json().catch(() => null);
      if (!res.ok) return providerFailed(provider, res.status);
      text = clean(data?.text, 20000);
    } else if (kind === 'cloudflare') {
      const accountId = clean(env.CLOUDFLARE_ACCOUNT_ID, 100);
      const res = await doFetch(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${clean(env.CLOUDFLARE_AI_TOKEN, 500)}`
          },
          body: JSON.stringify({ audio: toBase64(audioBytes), language: VOICE_LANGUAGE }),
          signal: AbortSignal.timeout(60000)
        }
      );
      if (res.status === 429) return quotaExhausted(provider);
      const data = await res.json().catch(() => null);
      if (!res.ok) return providerFailed(provider, res.status);
      text = clean(data?.result?.text, 20000);
    } else if (kind === 'gemini') {
      const res = await doFetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': clean(env.GEMINI_API_KEY, 500) },
          body: JSON.stringify({
            contents: [{
              role: 'user',
              parts: [
                { text: 'ถอดเสียงภาษาไทยนี้เป็นข้อความอย่างเดียว ไม่ต้องสรุป ไม่ต้องเติมคำ' },
                { inlineData: { mimeType, data: toBase64(audioBytes) } }
              ]
            }]
          }),
          signal: AbortSignal.timeout(60000)
        }
      );
      if (res.status === 429) return quotaExhausted(provider);
      const data = await res.json().catch(() => null);
      if (!res.ok) return providerFailed(provider, res.status);
      const parts = data?.candidates?.[0]?.content?.parts;
      text = clean(Array.isArray(parts) ? parts.map(p => p?.text || '').join('') : '', 20000);
    }
    if (!text) return { ok: false, code: 'empty_transcript', reason: 'ถอดเสียงแล้วไม่ได้ข้อความ ลองพูดใกล้ไมค์และลดเสียงรบกวน' };
    return {
      ok: true, provider, model, language: VOICE_LANGUAGE,
      transcript: text,
      transcriptRedacted: redactSensitive(text),
      storeAudio: false,
      deleteAfterTranscribe: true
    };
  } catch (err) {
    return { ok: false, code: 'voice_provider_error', reason: `เรียกเจ้าถอดเสียงไม่สำเร็จ: ${clean(err?.message || err, 200)}` };
  }
}

function quotaExhausted(provider) {
  return {
    ok: false, code: 'free_quota_exhausted', provider,
    reason: 'โควตาฟรีของเจ้าถอดเสียงหมดชั่วคราว ระบบไม่สลับไปเจ้าจ่ายเงินให้ รอโควตารีเซ็ตหรือเปลี่ยนเป็น whisper.cpp ในเครื่อง'
  };
}

function providerFailed(provider, status) {
  return { ok: false, code: 'voice_provider_failed', provider, status, reason: `เจ้าถอดเสียงตอบกลับผิดพลาด (HTTP ${status})` };
}

/**
 * อ่านข้อความไทยเป็นเสียงผ่านเจ้าฟรี/ในเครื่อง
 * คืน audioBytes ให้ผู้เรียกส่งต่อ ไม่เก็บไฟล์ไว้ในโมดูล
 */
export async function synthesizeThai({
  text = '', env = process.env, fetchImpl, localRunner
} = {}) {
  const status = resolveVoiceStatus(env);
  if (!status.tts.ready) {
    return { ok: false, code: 'voice_not_configured', reason: status.tts.reasonTh || status.noteTh, status };
  }
  const spoken = redactSensitive(clean(text, MAX_TTS_CHARS));
  if (!spoken) return { ok: false, code: 'empty_text', reason: 'ไม่มีข้อความให้อ่านออกเสียง' };
  const { provider, model, kind } = status.tts;
  try {
    if (kind === 'local') {
      if (typeof localRunner !== 'function') {
        return {
          ok: false, code: 'local_runner_required',
          reason: 'Piper ต้องให้ฝั่งเซิร์ฟเวอร์ฉีด localRunner เข้ามา โมดูลนี้ไม่รัน process เอง'
        };
      }
      const out = await localRunner({
        bin: clean(env.VOICE_PIPER_BIN, 300),
        modelPath: clean(env.VOICE_PIPER_MODEL, 300),
        text: spoken, language: VOICE_LANGUAGE
      });
      if (!out?.audioBytes) return { ok: false, code: 'empty_audio_out', reason: 'Piper ไม่ได้คืนไฟล์เสียง' };
      return { ok: true, provider, model, audioBytes: out.audioBytes, mimeType: out.mimeType || 'audio/wav' };
    }
    const doFetch = fetchImpl || ((...args) => fetch(...args));
    const accountId = clean(env.CLOUDFLARE_ACCOUNT_ID, 100);
    const res = await doFetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${clean(env.CLOUDFLARE_AI_TOKEN, 500)}`
        },
        body: JSON.stringify({ prompt: spoken, lang: VOICE_LANGUAGE }),
        signal: AbortSignal.timeout(60000)
      }
    );
    if (res.status === 429) return quotaExhausted(provider);
    const data = await res.json().catch(() => null);
    if (!res.ok) return providerFailed(provider, res.status);
    const audioBase64 = clean(data?.result?.audio, 5000000);
    if (!audioBase64) return { ok: false, code: 'empty_audio_out', reason: 'เจ้าอ่านเสียงไม่ได้คืนไฟล์เสียง' };
    return {
      ok: true, provider, model,
      audioBytes: Buffer.from(audioBase64, 'base64'),
      mimeType: 'audio/mpeg'
    };
  } catch (err) {
    return { ok: false, code: 'voice_provider_error', reason: `เรียกเจ้าอ่านเสียงไม่สำเร็จ: ${clean(err?.message || err, 200)}` };
  }
}

/**
 * สรุปบทถอดเสียงประชุมภาษาไทยผ่าน aiRouter เดิม (เจ้าฟรี)
 * ปิดบังข้อมูลส่วนตัวก่อนเข้า LLM และหลังออก router ใช้ไม่ได้ =
 * สรุปเชิงโครงสร้างจากข้อความที่ปิดบังแล้ว ไม่เดาเนื้อหา
 */
export async function summarizeVoiceTranscript({ transcript = '', router, userId = '', guildId = '', topic = '' } = {}) {
  const safe = redactSensitive(clean(transcript, 12000));
  if (!safe) return { ok: false, code: 'empty_transcript', summary: 'ไม่มีบทถอดเสียงให้สรุป' };
  if (router && typeof router.call === 'function') {
    const result = await router.call(
      [
        {
          role: 'system',
          content: 'สรุปประชุมภาษาไทยจากบทถอดเสียง: ประเด็นหลัก สิ่งที่ตกลงกัน งานที่ต้องทำต่อพร้อมผู้รับผิดชอบถ้าระบุไว้ และเรื่องที่ยังค้าง ห้ามใส่เบอร์โทร อีเมล เลขบัญชี หรือข้อมูลส่วนตัว และห้ามตัดสินเรื่องเงิน/สลิปแทนระบบ'
        },
        { role: 'user', content: `${topic ? `หัวข้อ: ${redactSensitive(clean(topic, 120))}\n` : ''}บทถอดเสียง:\n${safe}` }
      ],
      { purpose: 'voice_summary', userId: clean(userId, 30), guildId: clean(guildId, 30), maxTokens: 700, cache: false }
    ).catch(() => null);
    if (result?.ok && clean(result.content)) {
      return {
        ok: true, usedLlm: true, provider: result.provider || '',
        summary: redactSensitive(clean(result.content, 3000))
      };
    }
  }
  const lines = safe.split(/\n+/).map(l => l.trim()).filter(Boolean);
  return {
    ok: true, usedLlm: false, fallback: true,
    summary: [
      'สรุปอัตโนมัติ (AI ใช้ไม่ได้ชั่วคราว):',
      ...lines.slice(0, 5).map(l => `- ${l.slice(0, 200)}`),
      lines.length > 5 ? `- …และอีก ${lines.length - 5} บรรทัด อ่านบทถอดเสียงเต็มก่อนตัดสินใจ` : ''
    ].filter(Boolean).join('\n')
  };
}
