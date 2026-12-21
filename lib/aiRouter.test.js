import test from 'node:test';
import assert from 'node:assert/strict';
import { createAiRouter, resolveProviders, isMoneyDecisionRequest } from './aiRouter.js';
import { callDeepSeek, getAiConfig } from './ai.js';

const msgs = (text) => [{ role: 'user', content: text }];

function jsonRes(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: async () => body
  };
}

const openAiOk = (content, tokens = 42) =>
  jsonRes(200, { choices: [{ message: { content } }], usage: { total_tokens: tokens } });

test('429 จากเจ้าแรก สลับไปเจ้าถัดไปอัตโนมัติ', async () => {
  const calls = [];
  const router = createAiRouter({
    env: {
      AI_PROVIDER_ORDER: 'groq,openrouter',
      GROQ_API_KEY: 'test-groq',
      OPENROUTER_API_KEY: 'test-openrouter'
    },
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes('groq.com')) {
        return jsonRes(429, { error: { message: 'rate limited' } }, { 'retry-after': '30' });
      }
      return openAiOk('สวัสดีจาก OpenRouter');
    }
  });

  const out = await router.call(msgs('สวัสดี'));
  assert.equal(out.ok, true);
  assert.equal(out.provider, 'openrouter');
  assert.equal(out.content, 'สวัสดีจาก OpenRouter');
  assert.equal(out.tokensUsed, 42);
  assert.equal(calls.length, 2);
  assert.equal(out.attempts[0].provider, 'groq');
  assert.equal(out.attempts[0].status, 429);
});

test('circuit breaker: เจ้าที่ 429 ถูกพัก ไม่ถูกเรียกซ้ำจนกว่าจะหมด cooldown', async () => {
  let nowMs = 1_000_000;
  const calls = [];
  const router = createAiRouter({
    env: {
      AI_PROVIDER_ORDER: 'groq,openrouter',
      GROQ_API_KEY: 'test-groq',
      OPENROUTER_API_KEY: 'test-openrouter',
      AI_CIRCUIT_COOLDOWN_MS: '60000',
      AI_CACHE_TTL_MS: '0'
    },
    now: () => nowMs,
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes('groq.com')) return jsonRes(429, { error: { message: 'quota' } });
      return openAiOk('ok');
    }
  });

  await router.call(msgs('ครั้งแรก'));
  assert.equal(calls.filter(u => u.includes('groq')).length, 1);

  // ยังอยู่ใน cooldown -> ข้าม groq ไปเลย ไม่เสียเวลาเรียก
  const second = await router.call(msgs('ครั้งที่สอง'));
  assert.equal(second.ok, true);
  assert.equal(calls.filter(u => u.includes('groq')).length, 1);
  assert.equal(second.attempts[0].skipped, 'circuit_open');
  assert.equal(router.getStatus().providers.find(p => p.name === 'groq').circuitOpen, true);

  // หมด cooldown -> ลอง groq อีกครั้ง (half-open)
  nowMs += 61_000;
  await router.call(msgs('ครั้งที่สาม'));
  assert.equal(calls.filter(u => u.includes('groq')).length, 2);
});

test('circuit breaker เปิดหลังพังติดกันครบ threshold (5xx)', async () => {
  const calls = [];
  const router = createAiRouter({
    env: {
      AI_PROVIDER_ORDER: 'groq,openrouter',
      GROQ_API_KEY: 'test-groq',
      OPENROUTER_API_KEY: 'test-openrouter',
      AI_CIRCUIT_FAILURE_THRESHOLD: '2',
      AI_CACHE_TTL_MS: '0'
    },
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes('groq.com')) return jsonRes(500, { error: { message: 'boom' } });
      return openAiOk('ok');
    }
  });

  await router.call(msgs('a'));
  await router.call(msgs('b'));
  const third = await router.call(msgs('c'));
  assert.equal(calls.filter(u => u.includes('groq')).length, 2);
  assert.equal(third.attempts[0].skipped, 'circuit_open');
});

test('แคชคำตอบสั้น: prompt เดิมซ้ำไม่เรียก API และไม่คิดโทเคน', async () => {
  let fetchCount = 0;
  const router = createAiRouter({
    env: { GROQ_API_KEY: 'test-groq' },
    fetchImpl: async () => {
      fetchCount += 1;
      return openAiOk('คำตอบเดิม', 99);
    }
  });

  const first = await router.call(msgs('ร้านเปิดกี่โมง'));
  const second = await router.call(msgs('ร้านเปิดกี่โมง'));
  assert.equal(first.ok, true);
  assert.equal(first.tokensUsed, 99);
  assert.equal(second.ok, true);
  assert.equal(second.cached, true);
  assert.equal(second.content, 'คำตอบเดิม');
  assert.equal(second.tokensUsed, 0);
  assert.equal(fetchCount, 1);
});

test('งบโทเคนต่อผู้ใช้หมด -> ปฏิเสธสุภาพ คืนเครดิต ไม่เรียก API', async () => {
  let fetchCount = 0;
  const refunds = [];
  const router = createAiRouter({
    env: { GROQ_API_KEY: 'test-groq', AI_USER_DAILY_TOKEN_BUDGET: '100', AI_CACHE_TTL_MS: '0' },
    fetchImpl: async () => {
      fetchCount += 1;
      return openAiOk('ok', 80);
    }
  });

  // ครั้งแรก: ประมาณการ (prompt+maxTokens 50) อยู่ในงบ 100 ใช้จริง 80
  const first = await router.call(msgs('hi'), { userId: 'u1', maxTokens: 50 });
  assert.equal(first.ok, true);

  // ครั้งที่สอง: เหลือ 20 ไม่พอจอง -> ปฏิเสธ + คืนเครดิตที่จ่ายล่วงหน้า
  const second = await router.call(msgs('hi again'), {
    userId: 'u1',
    maxTokens: 50,
    creditsReserved: 10,
    onRefund: (r) => refunds.push(r)
  });
  assert.equal(second.ok, false);
  assert.equal(second.code, 'budget_exhausted');
  assert.equal(second.tokensUsed, 0);
  assert.equal(second.refundCredits, 10);
  assert.equal(second.creditRefunded, true);
  assert.equal(refunds.length, 1);
  assert.equal(fetchCount, 1);

  // ผู้ใช้คนอื่นงบแยกกัน ยังใช้ได้
  const other = await router.call(msgs('hi'), { userId: 'u2', maxTokens: 50 });
  assert.equal(other.ok, true);
});

test('ไม่มี key เลย -> fallback ชัดเจน ไม่ crash และคืนเครดิต', async () => {
  const router = createAiRouter({
    env: { MEOVV_AI_TEXT_POLLINATIONS: '0', MEOVV_AI_TEXT_KILO: '0', MEOVV_AI_TEXT_OVH: '0' },
    fetchImpl: async () => { throw new Error('ไม่ควรถูกเรียก'); }
  });
  const out = await router.call(msgs('สวัสดี'), { creditsReserved: 5 });
  assert.equal(out.ok, false);
  assert.equal(out.fallback, true);
  assert.equal(out.code, 'not_configured');
  assert.match(out.reason, /ยังไม่ได้ตั้งค่า AI API key/);
  assert.equal(out.refundCredits, 5);
  assert.equal(router.getStatus().configured, false);
});

test('ทุกเจ้าพัง -> ปฏิเสธสุภาพ tokensUsed 0 คืนเครดิตครบ', async () => {
  const router = createAiRouter({
    env: { GROQ_API_KEY: 'test-groq', OPENROUTER_API_KEY: 'test-openrouter', AI_CACHE_TTL_MS: '0', MEOVV_AI_TEXT_POLLINATIONS: '0', MEOVV_AI_TEXT_KILO: '0', MEOVV_AI_TEXT_OVH: '0' },
    fetchImpl: async () => jsonRes(503, { error: { message: 'down' } })
  });
  const out = await router.call(msgs('สวัสดี'), { creditsReserved: 7 });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'all_providers_failed');
  assert.equal(out.tokensUsed, 0);
  assert.equal(out.refundCredits, 7);
  assert.equal(out.attempts.length, 2);
});

test('timeout เจ้าแรก สลับไปเจ้าถัดไป', async () => {
  const router = createAiRouter({
    env: {
      AI_PROVIDER_ORDER: 'groq,openrouter',
      GROQ_API_KEY: 'test-groq',
      OPENROUTER_API_KEY: 'test-openrouter',
      AI_CACHE_TTL_MS: '0'
    },
    fetchImpl: async (url, init) => {
      if (url.includes('groq.com')) {
        // ค้างจนกว่า AbortSignal จะตัด
        return new Promise((_, reject) => {
          init.signal.addEventListener('abort', () => reject(init.signal.reason));
        });
      }
      return openAiOk('รอดเพราะสลับเจ้า');
    }
  });
  const out = await router.call(msgs('สวัสดี'), { timeoutMs: 50 });
  assert.equal(out.ok, true);
  assert.equal(out.provider, 'openrouter');
  assert.match(out.attempts[0].reason, /timeout/);
});

test('Gemini ใช้รูปแบบ generateContent + x-goog-api-key และอ่าน usageMetadata', async () => {
  let seen = null;
  const router = createAiRouter({
    env: { GEMINI_API_KEY: 'test-gemini', GEMINI_MODEL: 'gemini-test' },
    fetchImpl: async (url, init) => {
      seen = { url, headers: init.headers, body: JSON.parse(init.body) };
      return jsonRes(200, {
        candidates: [{ content: { parts: [{ text: 'ตอบจาก Gemini' }] } }],
        usageMetadata: { totalTokenCount: 123 }
      });
    }
  });
  const out = await router.call([
    { role: 'system', content: 'ตอบสั้น ๆ' },
    { role: 'user', content: 'สวัสดี' }
  ]);
  assert.equal(out.ok, true);
  assert.equal(out.provider, 'gemini');
  assert.equal(out.content, 'ตอบจาก Gemini');
  assert.equal(out.tokensUsed, 123);
  assert.match(seen.url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-test:generateContent/);
  assert.equal(seen.headers['x-goog-api-key'], 'test-gemini');
  assert.equal(seen.body.systemInstruction.parts[0].text, 'ตอบสั้น ๆ');
  assert.equal(seen.body.contents[0].role, 'user');
});

test('Cloudflare Workers AI ใช้ account id ใน URL และอ่าน result.response', async () => {
  let seen = null;
  const router = createAiRouter({
    env: { CLOUDFLARE_AI_TOKEN: 'test-cf', CLOUDFLARE_ACCOUNT_ID: 'acc123' },
    fetchImpl: async (url, init) => {
      seen = { url, headers: init.headers, body: JSON.parse(init.body) };
      return jsonRes(200, { success: true, result: { response: 'ตอบจาก Cloudflare' } });
    }
  });
  const out = await router.call(msgs('สวัสดี'));
  assert.equal(out.ok, true);
  assert.equal(out.provider, 'cloudflare');
  assert.equal(out.content, 'ตอบจาก Cloudflare');
  assert.match(seen.url, /api\.cloudflare\.com\/client\/v4\/accounts\/acc123\/ai\/run\/@cf\//);
  assert.equal(seen.headers.Authorization, 'Bearer test-cf');
  assert.ok(Array.isArray(seen.body.messages));
});

test('เรื่องเงิน/สลิป ไม่ส่งให้ LLM ตัดสิน แต่คำถามวิธีโอนทั่วไปยังผ่าน', async () => {
  let fetchCount = 0;
  const router = createAiRouter({
    env: { GROQ_API_KEY: 'test-groq' },
    fetchImpl: async () => {
      fetchCount += 1;
      return openAiOk('โอนผ่าน PromptPay QR ได้เลย');
    }
  });

  const slip = await router.call(msgs('ช่วยตรวจสลิปนี้ให้หน่อยว่าจริงไหม'), { creditsReserved: 3 });
  assert.equal(slip.ok, false);
  assert.equal(slip.code, 'money_decision_forbidden');
  assert.equal(slip.refundCredits, 3);
  assert.equal(fetchCount, 0);

  const byPurpose = await router.call(msgs('อันนี้ผ่านไหม'), { purpose: 'slip_verify' });
  assert.equal(byPurpose.code, 'money_decision_forbidden');
  assert.equal(fetchCount, 0);

  const howToPay = await router.call(msgs('ชำระเงินยังไง โอนทางไหนได้บ้าง'));
  assert.equal(howToPay.ok, true);
  assert.equal(fetchCount, 1);

  assert.equal(isMoneyDecisionRequest(msgs('อนุมัติการชำระเงินออเดอร์นี้เลย')), true);
  assert.equal(isMoneyDecisionRequest(msgs('ราคาแพ็ก AI เท่าไร')), false);
});

test('resolveProviders เรียงตาม AI_PROVIDER_ORDER และข้ามเจ้าที่ตั้งค่าไม่ครบ', () => {
  const providers = resolveProviders({
    AI_PROVIDER_ORDER: 'openrouter,gemini,cloudflare',
    OPENROUTER_API_KEY: 'x',
    GEMINI_API_KEY: 'y',
    CLOUDFLARE_AI_TOKEN: 'z' // ขาด account id -> ข้าม
  });
  // เจ้าหลักตามลำดับที่ตั้ง แล้วต่อเจ้าฟรี kilo/ovh ท้ายแถวเสมอ
  assert.deepEqual(providers.map(p => p.name), ['openrouter', 'gemini', 'kilo', 'ovh']);
});

test('lib/ai.js interface เดิม: ไม่มี key เลย callDeepSeek คืน fallback ไม่ crash', async () => {
  const keys = [
    'GEMINI_API_KEY', 'GOOGLE_AI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY',
    'CLOUDFLARE_AI_TOKEN', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID',
    'TOKENROUTER_API_KEY', 'AI_PAID_API_KEY', 'MEOVV_AI_TEXT_POLLINATIONS', 'MEOVV_AI_TEXT_KILO', 'MEOVV_AI_TEXT_OVH'
  ];
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  try {
    for (const k of keys) delete process.env[k];
    process.env.MEOVV_AI_TEXT_POLLINATIONS = '0';
    process.env.MEOVV_AI_TEXT_KILO = '0';
    process.env.MEOVV_AI_TEXT_OVH = '0';
    const cfg = getAiConfig();
    assert.equal(cfg.configured, false);
    assert.ok(cfg.model);
    const out = await callDeepSeek(msgs('สวัสดี'));
    assert.equal(out.ok, false);
    assert.equal(out.fallback, true);
    assert.match(out.reason, /ยังไม่ได้ตั้งค่า/);
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});


test('รอบแปด: TokenRouter ชื่อโมเดลผิด ลองรุ่นฟรีตัวถัดไปจนตอบได้', async () => {
  const models = [];
  const router = createAiRouter({
    env: { TOKENROUTER_API_KEY: 'test-key', TOKENROUTER_MODEL: 'รุ่นที่ไม่มีจริง', AI_CACHE_TTL_MS: '0', MEOVV_AI_TEXT_POLLINATIONS: '0', MEOVV_AI_TEXT_KILO: '0', MEOVV_AI_TEXT_OVH: '0' },
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      models.push(body.model);
      if (models.length === 1) return jsonRes(404, { error: { message: 'model not found' } });
      return openAiOk('ตอบไทยได้แล้ว');
    }
  });
  const out = await router.call(msgs('สวัสดี'));
  assert.equal(out.ok, true);
  assert.equal(out.provider, 'tokenrouter');
  assert.equal(models[1], 'deepseek/deepseek-v4.1-flash-1214-free');
  assert.equal(out.attempts[0].code, 'provider_model');
});

test('รอบเก้า: กุญแจเจ้าหลักใช้ไม่ได้ ตกไปเจ้าฟรี Kilo ไม่ต้องใช้กุญแจ', async () => {
  const router = createAiRouter({
    env: { TOKENROUTER_API_KEY: 'test-key', AI_CACHE_TTL_MS: '0' },
    fetchImpl: async (url) => {
      if (String(url).includes('tokenrouter')) return jsonRes(401, { error: { message: 'bad key' } });
      assert.match(String(url), /ai-gateway\.kilo\.ai\/api\/v1\/chat\/completions/);
      return openAiOk('สวัสดีจากเจ้าฟรี');
    }
  });
  const out = await router.call(msgs('สวัสดี'), { providers: ['tokenrouter'] });
  assert.equal(out.ok, true);
  assert.equal(out.provider, 'kilo');
  assert.equal(out.attempts[0].code, 'provider_auth');
});

test('รอบเก้า: Kilo ชนเพดาน สลับโมเดลก่อน แล้วตกไป OVH', async () => {
  const seen = [];
  const router = createAiRouter({
    env: { AI_CACHE_TTL_MS: '0' },
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      seen.push(`${String(url).includes('kilo') ? 'kilo' : 'ovh'}:${body.model}`);
      if (String(url).includes('kilo')) return jsonRes(429, { error: { message: 'slow down' } });
      return openAiOk('ตอบจาก OVH');
    }
  });
  const out = await router.call(msgs('สวัสดี'));
  assert.equal(out.ok, true);
  assert.equal(out.provider, 'ovh');
  assert.deepEqual(seen.slice(0, 2), ['kilo:kilo-auto/free', 'kilo:nvidia/nemotron-3.5-lightning:free']);
});

test('รอบเก้า: เจ้าหลักปฏิเสธกุญแจ ตัวสำรองล้มเหตุอื่น ยังบอกชื่อตัวแปรที่ต้องตรวจ', async () => {
  const router = createAiRouter({
    env: { TOKENROUTER_API_KEY: 'test-key', AI_CACHE_TTL_MS: '0' },
    fetchImpl: async (url) => {
      if (String(url).includes('tokenrouter')) return jsonRes(401, { error: { message: 'bad key' } });
      return jsonRes(503, { error: { message: 'down' } });
    }
  });
  const out = await router.call(msgs('สวัสดี'), { providers: ['tokenrouter'] });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'provider_auth');
  assert.doesNotMatch(out.reason, /TOKENROUTER_API_KEY|ลองแล้ว/);
  assert.match(out.adminReason, /TOKENROUTER_API_KEY/);
  assert.match(out.adminReason, /ลองแล้ว: tokenrouter, kilo, ovh/);
  assert.ok(out.attempts.length >= 3);
  assert.equal(out.tokensUsed, 0);
});

test('รอบเก้า: Pollinations ปิดเป็นค่าเริ่มต้น เปิดเองเท่านั้น', () => {
  assert.ok(!resolveProviders({}).some(p => p.name === 'pollinations'));
  assert.ok(resolveProviders({ MEOVV_AI_TEXT_POLLINATIONS: 'on' }).some(p => p.name === 'pollinations'));
  assert.deepEqual(resolveProviders({}).map(p => p.name), ['kilo', 'ovh']);
});

test('รอบแปด: ทุกเจ้าปฏิเสธกุญแจ บอกสาเหตุชัดและชื่อตัวแปรที่ต้องตรวจ', async () => {
  const router = createAiRouter({
    env: { TOKENROUTER_API_KEY: 'test-key', AI_CACHE_TTL_MS: '0', MEOVV_AI_TEXT_POLLINATIONS: '0', MEOVV_AI_TEXT_KILO: '0', MEOVV_AI_TEXT_OVH: '0' },
    fetchImpl: async () => jsonRes(403, { error: { message: 'forbidden' } })
  });
  const out = await router.call(msgs('สวัสดี'));
  assert.equal(out.ok, false);
  assert.equal(out.code, 'provider_auth');
  assert.doesNotMatch(out.reason, /TOKENROUTER_API_KEY/);
  assert.match(out.adminReason, /TOKENROUTER_API_KEY/);
  assert.equal(out.tokensUsed, 0);
});

test('รอบแปด: คำตอบอยู่ในช่อง reasoning ก็อ่านได้', async () => {
  const router = createAiRouter({
    env: { TOKENROUTER_API_KEY: 'test-key', AI_CACHE_TTL_MS: '0', MEOVV_AI_TEXT_POLLINATIONS: '0', MEOVV_AI_TEXT_KILO: '0', MEOVV_AI_TEXT_OVH: '0' },
    fetchImpl: async () => jsonRes(200, {
      choices: [{ message: { content: '', reasoning_content: 'คำตอบจริงอยู่ตรงนี้' } }],
      usage: { total_tokens: 9 }
    })
  });
  const out = await router.call(msgs('สวัสดี'));
  assert.equal(out.ok, true);
  assert.equal(out.content, 'คำตอบจริงอยู่ตรงนี้');
});

// อาการจริง: คุย meovv AI ตอบไม่ได้ งบเวลารวมชนหน้าต่าง Discord
test('งบเวลารวมที่ผู้เรียกกำหนดคุมทุกโมเดลสำรองของเจ้าเดียวกัน', async () => {
  let calls = 0;
  const router = createAiRouter({
    env: { KILO_API_KEY: 'test-key' },
    fetchImpl: async (url, init) => {
      calls += 1;
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 5000);
        init.signal.addEventListener('abort', () => { clearTimeout(timer); reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); });
      });
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ช้าไป' } }] }) };
    }
  });
  const started = Date.now();
  const out = await router.call(msgs('สวัสดี'), { timeoutMs: 60, totalTimeoutMs: 90 });
  assert.ok(Date.now() - started < 1000, 'ต้องจบในงบรวม ไม่ไล่ลองจนทะลุหน้าต่างรอ');
  assert.equal(out.ok, false);
  assert.ok(calls >= 1);
});


test('providerOrder เจ้าหลักปฏิเสธกุญแจ 401 ตกไป kilo สำรองในคำขอเดียว', async () => {
  const calls = [];
  const router = createAiRouter({
    env: {
      // แม้ AI_PROVIDER_ORDER ระบุเจ้าเดียว ตัวสำรองฟรีก็ต้องต่อท้ายแถว
      AI_PROVIDER_ORDER: 'tokenrouter',
      TOKENROUTER_API_KEY: 'test-key',
      AI_CACHE_TTL_MS: '0'
    },
    fetchImpl: async (url) => {
      calls.push(String(url));
      if (String(url).includes('tokenrouter')) {
        return jsonRes(401, { error: { message: 'bad key' } });
      }
      assert.match(String(url), /ai-gateway\.kilo\.ai/);
      return openAiOk('ตอบจากตัวสำรองฟรี');
    }
  });
  const out = await router.call(msgs('สวัสดีรอบแรก'), {
    providerOrder: ['tokenrouter', 'zai', 'gemini'],
    creditsReserved: 5
  });
  assert.equal(out.ok, true);
  assert.equal(out.provider, 'kilo');
  assert.equal(out.content, 'ตอบจากตัวสำรองฟรี');
  assert.equal(calls.length, 2);
  assert.equal(out.attempts[0].provider, 'tokenrouter');
  assert.equal(out.attempts[0].code, 'provider_auth');
  assert.equal(out.refundCredits, 0);
});

test('providerOrder ทุกเจ้าล้ม โทเคน 0 คืนเครดิต และงบผู้ใช้ไม่ถูกตัด', async () => {
  const refunds = [];
  const router = createAiRouter({
    env: { TOKENROUTER_API_KEY: 'test-key', AI_CACHE_TTL_MS: '0' },
    fetchImpl: async (url) => {
      if (String(url).includes('tokenrouter')) {
        return jsonRes(401, { error: { message: 'bad key' } });
      }
      return jsonRes(503, { error: { message: 'down' } });
    }
  });
  const out = await router.call(msgs('สวัสดี'), {
    providerOrder: ['tokenrouter', 'zai', 'gemini'],
    userId: 'quota-user',
    creditsReserved: 9,
    onRefund: (r) => refunds.push(r)
  });
  assert.equal(out.ok, false);
  assert.equal(out.tokensUsed, 0);
  assert.equal(out.refundCredits, 9);
  assert.equal(out.creditRefunded, true);
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].refundCredits, 9);
  // ลองครบทั้งเจ้าหลักและตัวสำรองฟรี แต่ไม่มีการตัดงบโทเคนของผู้ใช้
  assert.deepEqual(
    [...new Set(out.attempts.map(a => a.provider))],
    ['tokenrouter', 'kilo', 'ovh']
  );
  const budget = router._state.budgets.get('user:quota-user');
  assert.equal(budget.used, 0);
  assert.equal(budget.reserved, 0);
});

test('ปิด kilo/ovh ด้วย env แล้วไม่ต่อท้ายแถวให้', async () => {
  const router = createAiRouter({
    env: {
      TOKENROUTER_API_KEY: 'test-key',
      AI_CACHE_TTL_MS: '0',
      MEOVV_AI_TEXT_KILO: '0',
      MEOVV_AI_TEXT_OVH: 'off'
    },
    fetchImpl: async () => jsonRes(401, { error: { message: 'bad key' } })
  });
  const out = await router.call(msgs('สวัสดี'), {
    providerOrder: ['tokenrouter', 'zai', 'gemini']
  });
  assert.equal(out.ok, false);
  assert.equal(out.tokensUsed, 0);
  assert.deepEqual(out.attempts.map(a => a.provider), ['tokenrouter']);
});

function delayRes(ms, response) {
  return async (_url, init) => {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, ms);
      init.signal.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      });
    });
    return response;
  };
}

test('งบรวมสั้นกว่าเวลารายเจ้าเป็นเพดานจริง เจ้าหลักค้างแล้วตัวสำรองยังตอบทันหน้าต่างรอ', async () => {
  const calls = [];
  const router = createAiRouter({
    env: { TOKENROUTER_API_KEY: 'test-key', AI_CACHE_TTL_MS: '0' },
    fetchImpl: async (url, init) => {
      calls.push(String(url));
      if (String(url).includes('tokenrouter')) {
        return delayRes(5000, openAiOk('ช้าเกินหน้าต่างรอ'))(url, init);
      }
      return openAiOk('ตัวสำรองตอบทัน');
    }
  });
  const started = Date.now();
  // เวลารายเจ้า 5 วิ แต่งบรวม 600 มิลลิวินาทีต้องคุมอยู่ ไม่ใช่ถูกบังคับขึ้นไปเท่ารายเจ้า
  const out = await router.call(msgs('สวัสดีรอบแรก'), {
    providerOrder: ['tokenrouter'],
    timeoutMs: 5000,
    totalTimeoutMs: 600
  });
  assert.ok(Date.now() - started < 1500, 'ต้องจบในงบรวมที่ผู้เรียกกำหนด');
  assert.equal(out.ok, true);
  assert.equal(out.provider, 'kilo');
  assert.equal(out.content, 'ตัวสำรองตอบทัน');
});

test('เจ้าหลักลองหลายรุ่นจนช้า ต้องเหลือเวลาให้ตัวสำรองท้ายแถวได้ลองจริง', async () => {
  const calls = [];
  const router = createAiRouter({
    env: { TOKENROUTER_API_KEY: 'test-key', AI_CACHE_TTL_MS: '0' },
    fetchImpl: async (url, init) => {
      calls.push(String(url));
      if (String(url).includes('tokenrouter')) {
        // แต่ละรุ่นชนเพดานช้า ๆ ไล่ลองสามรุ่นกินงบเกือบหมดถ้าไม่กันเวลาไว้
        return delayRes(150, jsonRes(429, { error: { message: 'slow down' } }))(url, init);
      }
      return openAiOk('สำรองท้ายแถวได้ลอง');
    }
  });
  const started = Date.now();
  const out = await router.call(msgs('สวัสดี'), {
    providerOrder: ['tokenrouter'],
    timeoutMs: 200,
    totalTimeoutMs: 700
  });
  assert.ok(Date.now() - started < 1500);
  assert.equal(out.ok, true);
  assert.equal(out.provider, 'kilo');
  assert.ok(calls.some(u => u.includes('kilo')), 'ตัวสำรองต้องถูกเรียกจริง ไม่ใช่แค่ต่อชื่อท้ายแถว');
});
