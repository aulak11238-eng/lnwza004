import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  MEOVV_AI_PERSONAS,
  MEOVV_AI_MODELS,
  MEOVV_AI_CATALOG_MODELS,
  MEOVV_AI_MODEL_GROUPS,
  MEOVV_AI_IMAGE_TOKEN_COST,
  buildChatMessages,
  buildMeovvAiCatalog,
  createMeovvAiService,
  meovvAiDayWindow,
  resolveMeovvIdentity,
  resolvePersona,
  resolveModel,
  personaForRoom
} from './meovvAi.js';
import { createAiRouter } from './aiRouter.js';

const USER = '111222333444555666';
const GUILD = '222333444555666777';

function fakeQuotaManager(remaining = 5000) {
  const state = { used: 5000 - remaining, limit: 5000 };
  const quota = () => ({
    guildId: GUILD,
    planCode: 'free',
    planName: 'Free Trial AI',
    monthlyTokenLimit: state.limit,
    usedTokens: state.used,
    remainingTokens: Math.max(0, state.limit - state.used),
    maxOutputTokens: 350,
    resetAt: '2027-01-20T00:00:00.000Z'
  });
  return {
    state,
    getQuota: quota,
    checkQuota: () => (quota().remainingTokens > 0
      ? { allowed: true, quota: quota() }
      : { allowed: false, quota: quota(), error: 'โควตาเต็ม' }),
    consumeTokens: (_guildId, tokens) => { state.used += tokens; return quota(); }
  };
}

test('meovv AI มี persona 8 แบบรวมตัวละครประจำห้อง โมเดลหลักครบ และแบรนด์ไม่เป็น Claude', () => {
  assert.equal(MEOVV_AI_PERSONAS.length, 8);
  assert.deepEqual(
    MEOVV_AI_PERSONAS.map(p => p.id),
    ['meovv', 'shop', 'studio', 'creator', 'cards', 'support', 'welcome', 'coder']
  );
  for (const persona of MEOVV_AI_PERSONAS) {
    assert.match(persona.systemPrompt, /meovv AI/);
    assert.match(persona.systemPrompt, /ห้ามแนะนำตัวหรืออ้างว่าเป็น Claude/);
  }
  assert.deepEqual(
    MEOVV_AI_MODELS.map(m => m.id),
    ['auto', 'gemini', 'llama', 'glm', 'deepseek']
  );
  assert.equal(resolvePersona('ไม่มีจริง').id, 'meovv');
  assert.equal(resolveModel('ไม่มีจริง').id, 'auto');
});

test('ตัวเลือก persona/model ในคำสั่ง /ai ของบอทตรงกับแกน lib/meovvAi.js', () => {
  const botSource = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bot', 'index.js'),
    'utf8'
  );
  for (const persona of MEOVV_AI_PERSONAS) {
    assert.ok(botSource.includes(`value: '${persona.id}'`), `bot ขาด persona ${persona.id}`);
  }
  for (const model of MEOVV_AI_MODELS) {
    assert.ok(botSource.includes(`value: '${model.id}'`), `bot ขาด model ${model.id}`);
  }
  for (const rpc of ['meovv_ai_chat', 'meovv_ai_image', 'meovv_ai_quota']) {
    assert.ok(botSource.includes(rpc), `bot ขาด RPC ${rpc}`);
  }
});

test('chat ใช้ identity Discord เดียวกัน จำ persona/บทสนทนา และหักโควตา guild', async () => {
  const calls = [];
  const quotaManager = fakeQuotaManager();
  const service = createMeovvAiService({
    quotaManager,
    callAi: async (messages, opts) => {
      calls.push({ messages, opts });
      return { ok: true, content: 'สวัสดีจาก meovv AI', model: 'gemini-2.5-flash', provider: 'gemini', tokensUsed: 120 };
    }
  });

  const first = await service.chat({
    discordUserId: USER, guildId: GUILD, prompt: 'ช่วยตั้งชื่อร้านหน่อย', persona: 'shop', model: 'gemini'
  });
  assert.equal(first.ok, true);
  assert.equal(first.persona.id, 'shop');
  assert.equal(first.model.actual, 'gemini-2.5-flash');
  assert.equal(calls[0].opts.userId, USER);
  assert.equal(calls[0].opts.guildId, GUILD);
  assert.deepEqual(calls[0].opts.providers, ['gemini', 'zai', 'groq']);
  assert.equal(calls[0].opts.cache, false);
  assert.match(calls[0].messages[0].content, /ที่ปรึกษาร้านค้า/);
  assert.equal(quotaManager.state.used, 120);
  assert.equal(first.quota.remainingTokens, 4880);

  // ไม่เลือก persona รอบถัดไป = ใช้ตัวล่าสุดของผู้ใช้คนเดิม + เห็นประวัติเดิม
  const second = await service.chat({ discordUserId: USER, guildId: GUILD, prompt: 'แล้วราคาเท่าไหร่ดี' });
  assert.equal(second.persona.id, 'shop');
  const history = calls[1].messages.map(m => m.content).join('\n');
  assert.match(history, /ช่วยตั้งชื่อร้านหน่อย/);
  assert.match(history, /สวัสดีจาก meovv AI/);

  // ผู้ใช้คนอื่นไม่เห็นความจำของคนแรก
  await service.chat({ discordUserId: '333444555666777888', guildId: GUILD, prompt: 'สวัสดี' });
  assert.equal(calls[2].messages.length, 2);
});

test('chat โควตาเต็ม/โมเดลพัง ไม่หักโควตาและตอบภาษาไทย', async () => {
  const full = createMeovvAiService({
    quotaManager: fakeQuotaManager(0),
    callAi: async () => { throw new Error('ไม่ควรถูกเรียก'); }
  });
  const blocked = await full.chat({ discordUserId: USER, guildId: GUILD, prompt: 'สวัสดี' });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'quota_exhausted');

  const quotaManager = fakeQuotaManager();
  const failing = createMeovvAiService({
    quotaManager,
    callAi: async () => ({ ok: false, code: 'all_providers_failed', reason: 'ทุกเจ้าพัง', tokensUsed: 0 })
  });
  const failed = await failing.chat({ discordUserId: USER, guildId: GUILD, prompt: 'สวัสดี' });
  assert.equal(failed.ok, false);
  assert.equal(quotaManager.state.used, 0);
});

test('image คืนข้อมูลไฟล์จริง หักโควตาเฉพาะเมื่อสำเร็จ และไม่ตั้งค่าแล้วบอกชัด', async () => {
  const quotaManager = fakeQuotaManager();
  const service = createMeovvAiService({
    quotaManager,
    callAi: async () => ({ ok: true, content: 'x', tokensUsed: 1 }),
    imageGenerator: async () => ({
      ok: true, model: 'img-1', imageBase64: Buffer.from('png-bytes').toString('base64'), mimeType: 'image/png'
    })
  });
  const made = await service.image({ discordUserId: USER, guildId: GUILD, prompt: 'แมวส้ม', persona: 'creator' });
  assert.equal(made.ok, true);
  assert.equal(Buffer.from(made.imageBase64, 'base64').toString(), 'png-bytes');
  assert.equal(quotaManager.state.used, MEOVV_AI_IMAGE_TOKEN_COST);

  const notConfigured = createMeovvAiService({
    quotaManager: fakeQuotaManager(),
    callAi: async () => ({ ok: true, content: 'x', tokensUsed: 1 }),
    // Pollinations ต้องเปิดเองหลังตรวจสิทธิ์โมเดล ค่าเริ่มต้นจึงไม่มี provider พร้อม
    env: { MEOVV_AI_IMAGE_POLLINATIONS: '0' }
  });
  const missing = await notConfigured.image({ discordUserId: USER, guildId: GUILD, prompt: 'แมวส้ม' });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'image_not_configured');
  assert.match(missing.error, /API สร้างรูปที่ตรวจสิทธิ์แล้ว/);

  const poorQuota = fakeQuotaManager(MEOVV_AI_IMAGE_TOKEN_COST - 1);
  const poor = createMeovvAiService({
    quotaManager: poorQuota,
    callAi: async () => ({ ok: true, content: 'x', tokensUsed: 1 }),
    imageGenerator: async () => { throw new Error('ไม่ควรถูกเรียก'); }
  });
  const denied = await poor.image({ discordUserId: USER, guildId: GUILD, prompt: 'แมวส้ม' });
  assert.equal(denied.code, 'quota_exhausted');
  assert.equal(poorQuota.state.used, 5000 - (MEOVV_AI_IMAGE_TOKEN_COST - 1));
});

test('quota คืนแคตตาล็อก persona/model และโควตา guild ชุดเดียวกับเว็บ', () => {
  const service = createMeovvAiService({
    quotaManager: fakeQuotaManager(4200),
    callAi: async () => ({ ok: true, content: 'x', tokensUsed: 1 })
  });
  const res = service.quota({ discordUserId: USER, guildId: GUILD });
  assert.equal(res.ok, true);
  assert.equal(res.personas.length, 8);
  assert.equal(res.models.length, 5);
  assert.equal(res.quota.remainingTokens, 4200);
  assert.equal(res.imageTokenCost, MEOVV_AI_IMAGE_TOKEN_COST);
});

// ================= เว็บ /api/meovv-ai/* =================

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]);
const guestA = { ip: '203.0.113.9', userAgent: 'TestBrowser/1.0', deviceId: 'device-a' };
const guestB = { ip: '203.0.113.9', userAgent: 'TestBrowser/1.0', deviceId: 'device-b' };
const memberCtx = { discordUserId: '123456789012345678', username: 'member1' };

function mockRouter({ failModels = [] } = {}) {
  const calls = [];
  return {
    calls,
    call: async (messages, opts) => {
      calls.push({ messages, opts });
      const requested = Object.values(opts.modelByProvider || {})[0] || '';
      if (failModels.some(m => requested.includes(m))) {
        return { ok: false, code: 'all_providers_failed', reason: 'เจ้าหลักล่ม', tokensUsed: 0 };
      }
      return {
        ok: true,
        provider: (opts.providers || opts.providerOrder || [])[0],
        model: requested || 'auto-model',
        content: `ตอบจาก ${requested || 'auto'}`,
        tokensUsed: 42
      };
    }
  };
}

function makeWebService({ env = {}, router = mockRouter(), fetchImpl, now } = {}) {
  const db = new DatabaseSync(':memory:');
  const service = createMeovvAiService({ db, router, env, fetchImpl, now, salt: 'test-salt' });
  return { db, service, router };
}

test('catalog เว็บ: โมเดล 24 รายการ 5 กลุ่ม map provider จริง สถานะจาก env ไม่เปิด key', () => {
  const catalog = buildMeovvAiCatalog({ GEMINI_API_KEY: 'secret-value-xyz' });
  // โชว์เฉพาะโมเดลที่ใช้ได้จริง: มีแค่ GEMINI_API_KEY จึงเห็นเฉพาะตัวที่
  // เจ้าหลักหรือตัวสำรองเป็น gemini ไม่โชว์ครบ 24 ตัวหลอกผู้ใช้
  assert.equal(MEOVV_AI_CATALOG_MODELS.length, 24);
  assert.equal(catalog.allModelsCount, 24);
  assert.ok(catalog.models.length > 0 && catalog.models.length < 24);
  assert.equal(catalog.hiddenModelCount, 24 - catalog.models.length);
  assert.ok(catalog.models.every(m => m.available));
  assert.equal(catalog.groups.reduce((sum, g) => sum + g.models.length, 0), catalog.models.length);
  assert.equal(catalog.defaultModelId, 'thai-gemini-flash');
  assert.deepEqual(catalog.configuredProviders, ['gemini', 'kilo', 'ovh']);
  assert.match(catalog.appVersion, /^\d+\.\d+\.\d+$/);
  assert.ok(catalog.missingEnv.includes('GROQ_API_KEY'));
  const ids = new Set();
  for (const model of catalog.models) {
    assert.ok(!ids.has(model.id), model.id);
    ids.add(model.id);
    assert.equal(model.providerOrder[0], model.provider, model.id);
    assert.ok(model.providerModel.length > 2, model.id);
    assert.ok(model.requiresEnv.length >= 1, model.id);
    assert.ok(!model.label.toLowerCase().includes('claude'));
  }
  assert.equal(catalog.models.find(m => m.id === 'thai-gemini-flash').status, 'ready');
  // เจ้าหลัก Groq ยังไม่ตั้งแต่ตัวสำรอง Gemini พร้อม
  assert.equal(catalog.models.find(m => m.id === 'speed-gpt-oss-20b').status, 'fallback_only');
  // ไม่มีกุญแจเลยก็ยังแชทได้ผ่านเจ้าฟรีสำรอง kilo/ovh ทุกตัวเป็น fallback_only
  const none = buildMeovvAiCatalog({});
  assert.equal(none.models.length, 24);
  assert.equal(none.chatReady, true);
  assert.ok(none.models.every(m => m.status === 'fallback_only'));
  assert.deepEqual(none.configuredProviders, ['kilo', 'ovh']);
  assert.ok(!JSON.stringify(catalog).includes('secret-value-xyz'));
});

test('commercialGate: ปิดขายโมเดลตัวกลางจนกว่ายืนยัน env flag', () => {
  const closed = buildMeovvAiCatalog({ TOKENROUTER_API_KEY: 'x' });
  assert.equal(closed.commercialGate.resaleAllowed, false);
  assert.equal(closed.commercialGate.status, 'pending_verification');
  assert.deepEqual(closed.commercialGate.providers, ['bansos', 'sorahost', 'tokenrouter']);
  const tokenrouter = closed.models.find(m => m.provider === 'tokenrouter');
  assert.equal(tokenrouter.commercial.intermediary, true);
  assert.equal(tokenrouter.sellable, false);
  const open = buildMeovvAiCatalog({ TOKENROUTER_API_KEY: 'x', MEOVV_AI_COMMERCIAL_RESALE_CONFIRMED: '1' });
  assert.equal(open.commercialGate.resaleAllowed, true);
  assert.equal(open.models.find(m => m.provider === 'tokenrouter').sellable, true);
});

test('overhead: system prompt สั้น ประวัติล่าสุดและความจำถูกจำกัด', () => {
  for (const persona of MEOVV_AI_PERSONAS) {
    assert.ok(persona.systemPrompt.length < 360, `${persona.id}: ${persona.systemPrompt.length}`);
    assert.match(persona.systemPrompt, /ห้ามแนะนำตัวหรืออ้างว่าเป็น Claude/);
  }
  const history = Array.from({ length: 30 }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user',
    content: `ข้อความ ${i} ${'ก'.repeat(3000)}`
  }));
  const memories = Array.from({ length: 20 }, (_, i) => ({ content: `จำ ${i} ${'ข'.repeat(500)}` }));
  const messages = buildChatMessages({ persona: resolvePersona('coder'), memories, history, message: 'ถามต่อ' });
  assert.equal(messages.length, 1 + 8 + 1);
  assert.ok(messages[0].content.length < 1500, `system ${messages[0].content.length}`);
  for (const msg of messages.slice(1, -1)) assert.ok(msg.content.length <= 1600);
});

test('identity เว็บ: Discord เป็น discord:<id> แขกเป็น hash ไม่เก็บค่าดิบใน SQLite', async () => {
  const a1 = resolveMeovvIdentity(guestA, 'salt');
  assert.match(a1.identity, /^guest:[0-9a-f]{64}$/);
  assert.equal(a1.identity, resolveMeovvIdentity(guestA, 'salt').identity);
  assert.notEqual(a1.identity, resolveMeovvIdentity(guestB, 'salt').identity);
  assert.equal(resolveMeovvIdentity(memberCtx).identity, 'discord:123456789012345678');

  const { db, service } = makeWebService();
  const out = await service.chatWeb({ ...guestA, message: 'สวัสดี' });
  assert.equal(out.status, 200);
  const dump = JSON.stringify(db.prepare('SELECT * FROM meovv_ai_conversations').all())
    + JSON.stringify(db.prepare('SELECT * FROM meovv_ai_usage').all());
  assert.match(dump, /guest:[0-9a-f]{64}/);
  assert.ok(!dump.includes('203.0.113.9'));
  assert.ok(!dump.includes('device-a'));
  assert.ok(!dump.includes('TestBrowser'));
});

test('โควตาแขก/สมาชิก: นับเฉพาะสำเร็จ แสดง used/limit/remaining/resetAt', async () => {
  const { service } = makeWebService({
    router: mockRouter({ failModels: ['gemini-2.5-pro'] }),
    env: { MEOVV_AI_GUEST_DAILY_CHAT_LIMIT: '2', MEOVV_AI_MEMBER_DAILY_CHAT_LIMIT: '5' }
  });
  const fail = await service.chatWeb({ ...guestA, message: 'โจทย์ยาก', modelId: 'deep-gemini-pro' });
  assert.equal(fail.status, 502);
  assert.equal(fail.body.quota.chat.used, 0);

  const ok1 = await service.chatWeb({ ...guestA, message: 'สวัสดี' });
  assert.equal(ok1.status, 200);
  assert.equal(ok1.body.quota.chat.used, 1);
  assert.equal(ok1.body.quota.chat.limit, 2);
  assert.equal(ok1.body.quota.chat.remaining, 1);
  assert.equal(ok1.body.quota.used, 1);
  assert.ok(Date.parse(ok1.body.quota.chat.resetAt) > Date.now());

  await service.chatWeb({ ...guestA, message: 'อีกครั้ง', conversationId: ok1.body.conversationId });
  assert.equal((await service.chatWeb({ ...guestA, message: 'เกินโควตา' })).status, 429);

  const memberOut = await service.chatWeb({ ...memberCtx, message: 'สวัสดีสมาชิก' });
  assert.equal(memberOut.status, 200);
  assert.equal(memberOut.body.quota.chat.limit, 5);
  assert.equal(service.me(memberCtx).body.identity, 'discord:123456789012345678');
  assert.equal(service.me(guestA).body.identity, 'guest');
});

test('แชทเทียบ 2 โมเดล: สำเร็จทั้งคู่นับ 2 ขาหนึ่งพังนับ 1 mapping ตรง aiRouter', async () => {
  const { service, router } = makeWebService({ env: { MEOVV_AI_GUEST_DAILY_CHAT_LIMIT: '10' } });
  const out = await service.chatWeb({
    ...guestA, message: 'เทียบหน่อย',
    modelId: 'thai-gemini-flash', compareModelId: 'speed-glm-flash'
  });
  assert.equal(out.status, 200);
  assert.equal(out.body.results.length, 2);
  assert.equal(out.body.compare.modelId, 'speed-glm-flash');
  assert.equal(out.body.quota.chat.used, 2);
  assert.deepEqual(router.calls[0].opts.providers, ['gemini', 'zai', 'groq']);
  assert.deepEqual(router.calls[0].opts.modelByProvider, { gemini: 'gemini-2.5-flash' });
  assert.deepEqual(router.calls[1].opts.modelByProvider, { zai: 'glm-4.7-flash' });

  const partial = makeWebService({
    router: mockRouter({ failModels: ['gemini-2.5-pro'] }),
    env: { MEOVV_AI_GUEST_DAILY_CHAT_LIMIT: '10' }
  });
  const out2 = await partial.service.chatWeb({
    ...guestA, message: 'เทียบอีก',
    modelId: 'thai-gemini-flash', compareModelId: 'deep-gemini-pro'
  });
  assert.equal(out2.status, 200);
  assert.equal(out2.body.results[1].ok, false);
  assert.equal(out2.body.quota.chat.used, 1);

  const tight = makeWebService({ env: { MEOVV_AI_GUEST_DAILY_CHAT_LIMIT: '1' } });
  const out3 = await tight.service.chatWeb({
    ...guestA, message: 'เทียบ', modelId: 'thai-gemini-flash', compareModelId: 'speed-glm-flash'
  });
  assert.equal(out3.status, 429);
  assert.equal(tight.router.calls.length, 0);
  assert.equal((await service.chatWeb({
    ...guestA, message: 'x', modelId: 'thai-gemini-flash', compareModelId: 'thai-gemini-flash'
  })).status, 400);
});

test('ownership: บทสนทนา/ความจำของคนอื่นเป็น 404 เจ้าของลบได้', async () => {
  const { service } = makeWebService();
  const chat = await service.chatWeb({ ...guestA, message: 'เรื่องของฉัน' });
  const conversationId = chat.body.conversationId;
  assert.equal(service.getConversation({ ...guestB, conversationId }).status, 404);
  assert.equal(service.deleteConversation({ ...guestB, conversationId }).status, 404);
  // รหัสบทสนทนาของคนอื่นหรือรหัสเก่าตอนเป็นแขก: เริ่มใหม่ให้ ไม่รั่วประวัติเดิม
  const restarted = await service.chatWeb({ ...guestB, message: 'แอบต่อ', conversationId });
  assert.equal(restarted.status, 200);
  assert.notEqual(restarted.body.conversationId, conversationId);

  const added = service.addMemory({ ...guestA, content: 'ชอบแมวส้ม' });
  assert.equal(added.status, 201);
  assert.equal(service.deleteMemory({ ...guestB, memoryId: added.body.memory.id }).status, 404);
  assert.equal(service.memories(guestB).body.memories.length, 0);
  assert.equal(service.deleteMemory({ ...guestA, memoryId: added.body.memory.id }).status, 200);
  assert.equal(service.deleteConversation({ ...guestA, conversationId }).status, 200);
  assert.equal(service.getConversation({ ...guestA, conversationId }).status, 404);
});

test('ความจำเว็บ: เฉพาะสั่งจำ/บันทึกเอง ไม่จำอัตโนมัติ ฉีดเข้า prompt แบบจำกัด', async () => {
  const { service, router } = makeWebService();
  await service.chatWeb({ ...guestA, message: 'ฉันชื่อมะลิ ชอบกาแฟ' });
  assert.equal(service.memories(guestA).body.memories.length, 0);

  const remembered = await service.chatWeb({ ...guestA, message: 'จำไว้ว่า ชอบกาแฟไม่หวาน' });
  assert.equal(remembered.status, 200);
  assert.equal(remembered.body.memorySaved.content, 'ชอบกาแฟไม่หวาน');
  assert.equal(remembered.body.quota.chat.used, 1);
  assert.equal(service.memories(guestA).body.memories.length, 1);

  await service.chatWeb({ ...guestA, message: 'แนะนำเครื่องดื่มหน่อย' });
  const system = router.calls.at(-1).messages[0].content;
  assert.ok(system.includes('ชอบกาแฟไม่หวาน'));
  assert.ok(system.length < 800);
});

test('image gate เว็บ: ไม่มี provider พร้อมตอบ 503 ชัด ไม่หักโควตา', async () => {
  const { service } = makeWebService({ env: { MEOVV_AI_IMAGE_POLLINATIONS: '0' } });
  const out = await service.imageWeb({ ...guestA, prompt: 'แมวส้มใส่หมวกชาวนา' });
  assert.equal(out.status, 503);
  assert.equal(out.body.code, 'image_not_configured');
  assert.equal(out.body.quota.image.used, 0);
  assert.equal(out.body.imageProviders.every(p => !p.ready), true);
});

test('image เว็บ: Pollinations เปิดเองแล้วคืนภาพ raster จริง SVG ไม่นับสำเร็จ', async () => {
  const urls = [];
  const { service } = makeWebService({
    env: { MEOVV_AI_IMAGE_POLLINATIONS: 'on' },
    fetchImpl: async (url) => {
      urls.push(url);
      return { ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => PNG_BYTES };
    }
  });
  const out = await service.imageWeb({ ...guestA, prompt: 'แมวส้มใส่หมวกชาวนา สไตล์พิกเซล', width: 9999 });
  assert.equal(out.status, 200);
  assert.equal(out.body.provider, 'pollinations');
  assert.ok(out.body.dataUrl.startsWith('data:image/png;base64,'));
  assert.equal(out.body.imageUrl, out.body.dataUrl);
  assert.equal(out.body.width, 1024);
  assert.equal(out.body.quota.image.used, 1);
  assert.ok(urls[0].startsWith('https://image.pollinations.ai/prompt/'));

  const svgService = makeWebService({
    env: { MEOVV_AI_IMAGE_POLLINATIONS: 'on' },
    fetchImpl: async () => ({
      ok: true, status: 200,
      headers: { get: () => 'image/svg+xml' },
      arrayBuffer: async () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
    })
  }).service;
  const svgOut = await svgService.imageWeb({ ...guestA, prompt: 'วาดแมว' });
  assert.equal(svgOut.status, 502);
  assert.equal(svgOut.body.quota.image.used, 0);

  assert.equal((await service.imageWeb({ ...guestA, prompt: 'ก' })).status, 400);
  assert.equal((await service.imageWeb({ ...guestA, prompt: 'nude child picture' })).status, 400);
});

test('image เว็บ: Cloudflare Workers AI เมื่อตั้ง env ใช้ก่อน Pollinations', async () => {
  const calls = [];
  const { service } = makeWebService({
    env: { CLOUDFLARE_AI_TOKEN: 'cf-secret', CLOUDFLARE_ACCOUNT_ID: 'acct1' },
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true, status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ result: { image: PNG_BYTES.toString('base64') } })
      };
    }
  });
  const out = await service.imageWeb({ ...memberCtx, prompt: 'ภูเขาตอนเช้า' });
  assert.equal(out.status, 200);
  assert.equal(out.body.provider, 'cloudflare');
  assert.equal(out.body.model, '@cf/black-forest-labs/flux-1-schnell');
  assert.ok(calls[0].url.includes('/accounts/acct1/ai/run/@cf/black-forest-labs/flux-1-schnell'));
  assert.ok(!JSON.stringify(out.body).includes('cf-secret'));
});

test('aiRouter: providerOrder + modelByProvider เรียกโมเดลจริงและแยกแคชต่อโมเดล', async () => {
  const calls = [];
  const router = createAiRouter({
    env: { GROQ_API_KEY: 'g', OPENROUTER_API_KEY: 'o', AI_PROVIDER_ORDER: 'groq,openrouter' },
    fetchImpl: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return {
        ok: true, status: 200,
        headers: { get: () => null },
        json: async () => ({ choices: [{ message: { content: 'ok' } }], usage: { total_tokens: 5 } })
      };
    }
  });
  const messages = [{ role: 'user', content: 'สวัสดี' }];
  const first = await router.call(messages, {
    providerOrder: ['openrouter', 'groq'],
    modelByProvider: { openrouter: 'qwen/qwen3-coder' }
  });
  assert.equal(first.provider, 'openrouter');
  assert.equal(first.model, 'qwen/qwen3-coder');
  assert.equal(calls[0].body.model, 'qwen/qwen3-coder');

  const second = await router.call(messages, {
    providerOrder: ['groq', 'openrouter'],
    modelByProvider: { groq: 'openai/gpt-oss-20b' }
  });
  assert.equal(second.provider, 'groq');
  assert.equal(calls.length, 2);
  await router.call(messages, {
    providerOrder: ['groq', 'openrouter'],
    modelByProvider: { groq: 'openai/gpt-oss-20b' }
  });
  assert.equal(calls.length, 2);
});

test('โควตารายวันแชร์เว็บ↔บอท identity เดียวกัน และวันตัดเที่ยงคืนไทย', async () => {
  const { service } = makeWebService();
  const out = await service.chat({
    discordUserId: memberCtx.discordUserId, guildId: '987654321098765432',
    prompt: 'สวัสดี', persona: 'shop', model: 'gemini'
  });
  assert.equal(out.ok, true);
  assert.equal(out.dailyQuota.chat.used, 1);
  assert.equal(service.me(memberCtx).body.quota.chat.used, 1);
  assert.equal(service.quota({ discordUserId: memberCtx.discordUserId }).catalogModelCount, 24);

  const window = meovvAiDayWindow(Date.UTC(2026, 11, 20, 17, 30));
  assert.equal(window.dayKey, '2026-12-21');
  assert.equal(window.resetAt, '2026-12-21T17:00:00.000Z');
  assert.equal(MEOVV_AI_MODEL_GROUPS.length, 5);
});

test('validation เว็บ: persona/model ไม่รู้จักและข้อความยาวเกินเป็น 400 ไม่หักโควตา', async () => {
  const { service, router } = makeWebService();
  assert.equal((await service.chatWeb({ ...guestA, message: 'hi', personaId: 'nope' })).status, 400);
  assert.equal((await service.chatWeb({ ...guestA, message: 'hi', modelId: 'nope' })).status, 400);
  assert.equal((await service.chatWeb({ ...guestA, message: 'ก'.repeat(4001) })).status, 400);
  assert.equal(router.calls.length, 0);
  assert.equal(service.me(guestA).body.quota.chat.used, 0);
});


test('เร่งด่วนรอบห้า: มี key เจ้าเดียว TokenRouter catalog โชว์เฉพาะใช้ได้และแชทเริ่มต้น fallback ตอบได้', async () => {
  const catalog = buildMeovvAiCatalog({ TOKENROUTER_API_KEY: 'x' });
  assert.ok(catalog.models.length >= 1 && catalog.models.length < 24);
  assert.ok(catalog.models.every(m => m.available));
  assert.equal(catalog.defaultModelId, 'code-deepseek-tokenrouter');
  assert.deepEqual(catalog.configuredProviders, ['tokenrouter', 'kilo', 'ovh']);
  assert.ok(catalog.missingEnv.includes('GEMINI_API_KEY'));
  assert.ok(!JSON.stringify(catalog).includes('TOKENROUTER_API_KEY=x'));

  // router จริง + mock fetch: โมเดลหลักเริ่มต้นคือ Gemini ที่ไม่ตั้งค่า
  // ต้อง fallback ไป TokenRouter เจ้าเดียวที่มี key แล้วตอบไทยได้
  const { createAiRouter } = await import('./aiRouter.js');
  const router = createAiRouter({
    env: { TOKENROUTER_API_KEY: 'test-key' },
    fetchImpl: async (url, init) => {
      assert.match(String(url), /tokenrouter/);
      const body = JSON.parse(init.body);
      assert.ok(body.model.length > 2);
      return {
        ok: true, status: 200,
        headers: { get: () => null },
        json: async () => ({
          choices: [{ message: { content: 'สวัสดีครับ ตอบได้จริงแล้ว' } }],
          usage: { total_tokens: 33 }
        })
      };
    }
  });
  const { service } = makeWebService({ router, env: { TOKENROUTER_API_KEY: 'test-key' } });
  const out = await service.chatWeb({ ...guestA, message: 'สวัสดี ตอบสั้น ๆ' });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  assert.equal(out.body.provider, 'tokenrouter');
  assert.match(out.body.reply, /ตอบได้จริง/);
  assert.equal(out.body.quota.chat.used, 1);
});

test('เร่งด่วนรอบห้า: prompt รูปแมวขาวแปลงอังกฤษ ตัวเอกชัด ห้ามคน และเจ้าฟรีติดป้ายลายน้ำ', async () => {
  const { enhanceImagePrompt, meovvAiImageProviders, createEnvImageGenerator } =
    await import('./meovvAi.js');
  const enhanced = enhanceImagePrompt('แมวขาวน่ารักใส่ผ้ากันเปื้อน ยืนหน้าร้านค้าออนไลน์สไตล์พาสเทล');
  assert.match(enhanced, /white cat/);
  assert.match(enhanced, /only main subject/);
  assert.match(enhanced, /no people, no woman/);
  assert.match(enhanced, /no watermark/);
  const providers = meovvAiImageProviders({});
  assert.equal(providers.find(p => p.id === 'pollinations').watermarkPossible, true);
  assert.match(providers.find(p => p.id === 'pollinations').label, /ลายน้ำ/);
  assert.equal(providers.find(p => p.id === 'pollinations').ready, false);

  // mock pollinations ล้มครั้งแรก สำเร็จครั้งสอง และ URL ต้องมี white cat
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(64, 1)
  ]);
  let calls = 0;
  const gen = createEnvImageGenerator({ MEOVV_AI_IMAGE_POLLINATIONS: 'on' }, async (url) => {
    calls++;
    assert.match(decodeURIComponent(String(url)), /white cat/);
    if (calls === 1) return { ok: false, status: 502, headers: { get: () => '' } };
    return {
      ok: true, status: 200,
      headers: { get: () => 'image/png' },
      arrayBuffer: async () => png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength)
    };
  });
  const out = await gen({ prompt: 'แมวขาวน่ารัก' });
  assert.equal(out.ok, true);
  assert.equal(calls, 2);
  assert.equal(out.watermarkPossible, true);
  assert.match(out.watermarkNoteTh, /ลายน้ำ/);
});


test('รอบแปด: รูปแมวตัวเอกอยู่กลางภาพ หัวและหูเห็นครบ ไม่โดนตัดขอบ', async () => {
  const { enhanceImagePrompt } = await import('./meovvAi.js');
  const enhanced = enhanceImagePrompt('แมวขาวน่ารักนั่งยิ้ม พื้นหลังชมพูอ่อน');
  assert.match(enhanced, /centered in the frame/);
  assert.match(enhanced, /whole head and ears fully visible/);
  assert.match(enhanced, /nothing cropped/);
});

test('ตัวละครประจำห้องรองรับหัวข้อไทยใหม่และเครื่องหมายเก่า ห้องเดิมไม่พัง', () => {
  // หัวข้อรุ่นใหม่ภาษาไทยล้วน ไม่มีรหัสระบบให้สมาชิกเห็น
  assert.equal(personaForRoom({ channelName: '👋・ต้อนรับ', channelTopic: 'ทักสมาชิกใหม่และบอกทางยืนยันตัวตน' }), 'welcome');
  assert.equal(personaForRoom({ channelName: '🛡️・ยืนยันตัวตน', channelTopic: 'กดปุ่มเดียวรับยศสมาชิก' }), 'welcome');
  assert.equal(personaForRoom({ channelName: '🐾・การ์ดลูมาดริฟต์', channelTopic: 'เปิดซองและสะสมการ์ดต้นฉบับ' }), 'cards');
  assert.equal(personaForRoom({ channelName: '🎫・ติดต่อทีมงาน', channelTopic: 'กดปุ่มเปิดห้องคุยส่วนตัว' }), 'support');
  assert.equal(personaForRoom({ channelName: '🛍️・หน้าร้าน', channelTopic: 'กดปุ่มเปิดร้านและซื้อของ' }), 'shop');
  assert.equal(personaForRoom({ channelName: '🔒・ห้องทีมงาน', channelTopic: 'แผงหลักและคุยงานภายใน' }), '');
  // ห้องเก่าที่ยังมีเครื่องหมายในหัวข้อต้องระบุตัวได้เหมือนเดิม
  assert.equal(personaForRoom({ channelName: 'ห้องเก่า', channelTopic: 'อะไรก็ได้ · meovv:auto:cards' }), 'cards');
  assert.equal(personaForRoom({ channelName: 'ห้องเก่า', channelTopic: 'อะไรก็ได้ · meovv:auto:welcome' }), 'welcome');
  assert.equal(personaForRoom({ channelName: 'ห้องเก่า', channelTopic: 'อะไรก็ได้ · meovv:auto:ticket' }), 'support');
});


test('ห้องช่วยเหลือมีข้อมูลร้านเรื่องจ่ายเงิน/คืนเงินแนบไปกับคำสั่งโมเดล', () => {
  const support = MEOVV_AI_PERSONAS.find(p => p.id === 'support');
  const msgs = buildChatMessages({ persona: support, message: 'คืนเงินได้ไหม' });
  assert.match(msgs[0].content, /TrueMoney/);
  assert.match(msgs[0].content, /เงื่อนไขคืนเงิน/);
  assert.match(msgs[0].content, /อนุมัติคืนเงินเองไม่ได้/);

  const main = MEOVV_AI_PERSONAS.find(p => p.id === 'meovv');
  assert.match(
    buildChatMessages({ persona: main, message: 'จ่ายเงินยังไง' })[0].content,
    /PromptPay QR/
  );
  assert.doesNotMatch(
    buildChatMessages({ persona: main, message: 'สวัสดี วันนี้อากาศดีไหม' })[0].content,
    /TrueMoney/
  );
});

test('รูปแมวชมพูหน้าร้าน: pink cat อยู่ช่วงต้น คำสั่งเดิมอยู่ครบ สีอื่นแปลได้', async () => {
  const { enhanceImagePrompt } = await import('./meovvAi.js');
  const prompt = 'แมวชมพูหน้าร้าน';
  const enhanced = enhanceImagePrompt(prompt);
  assert.ok(enhanced.startsWith('pink cat'), enhanced);
  assert.ok(enhanced.indexOf('pink cat') < 30, enhanced);
  assert.match(enhanced, /in front of a small shop/);
  assert.ok(enhanced.includes(prompt), 'คำสั่งเดิมของผู้ใช้ต้องอยู่ครบ');
  assert.doesNotMatch(enhanced, /catชมพู/);

  const blueDog = enhanceImagePrompt('หมาสีน้ำเงินตัวเล็กนั่งในบ้าน พื้นหลังเหลืองอ่อน');
  assert.ok(blueDog.startsWith('blue dog'), blueDog);
  assert.match(blueDog, /light yellow/);
  assert.ok(blueDog.includes('หมาสีน้ำเงินตัวเล็กนั่งในบ้าน'));

  // สั่งคนไว้เองต้องไม่มีคำสั่งห้ามคนมาขัด
  const woman = enhanceImagePrompt('ผู้หญิงเสื้อแดงยืนในสวน');
  assert.match(woman, /woman/);
  assert.match(woman, /red/);
  assert.doesNotMatch(woman, /no people/);
});

test('แชทเว็บทุกเจ้าล้ม ไม่หักโควตารายวัน', async () => {
  const failingRouter = {
    calls: [],
    call: async (messages, opts) => {
      failingRouter.calls.push({ messages, opts });
      return {
        ok: false,
        code: 'provider_auth',
        reason: 'ตอนนี้ AI ตอบไม่ได้ชั่วคราว ไม่มีการหักโควตา',
        tokensUsed: 0,
        attempts: [{ provider: 'tokenrouter', status: 401, code: 'provider_auth' }]
      };
    }
  };
  const { service } = makeWebService({ router: failingRouter });
  const out = await service.chatWeb({ ...guestA, message: 'สวัสดีรอบแรก' });
  assert.equal(out.status, 502);
  assert.equal(out.body.quota.chat.used, 0);
  assert.equal(service.me(guestA).body.quota.chat.used, 0);
});
