import test from 'node:test';
import assert from 'node:assert/strict';
import { registerAgentSeaEndpoints } from './agentSeaEndpoints.js';

function fakeApp() {
  const routes = new Map();
  return {
    routes,
    get(path, handler) { routes.set(`GET ${path}`, handler); },
    post(path, handler) { routes.set(`POST ${path}`, handler); }
  };
}

function fakeRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    setHeader(k, v) { this.headers[k] = v; },
    json(payload) { this.body = payload; return this; }
  };
}

const GUILD = '111111111111111111';
const snapshot = {
  guildId: GUILD,
  channels: [
    { id: '222222222222222222', name: 'หมวดหลัก', type: 'category' },
    { id: '333333333333333333', name: 'ห้องเก่า', type: 'text', parentId: '222222222222222222', topic: 'เก่า', lastActivityDaysAgo: 180 }
  ],
  roles: [{ id: GUILD, name: '@everyone', permissions: '0', memberCount: 10 }]
};

test('ไม่มี guardAdmin = โยน error ไม่ mount แบบไม่มีตัวตรวจสิทธิ์', () => {
  assert.throws(() => registerAgentSeaEndpoints(fakeApp(), {}), /guardAdmin/);
});

test('endpoint แอดมินอยู่ใต้ /api/admin และ guard ปฏิเสธแล้วไม่ทำงานต่อ', async () => {
  const app = fakeApp();
  const { routes } = registerAgentSeaEndpoints(app, {
    guardAdmin: () => ({ ok: false }),
    env: {}
  });
  assert.ok(routes.every(r => r.includes('/api/admin/') || r.includes('/api/sea/')));
  const handler = app.routes.get('POST /api/admin/agent/janitor/plan');
  const res = fakeRes();
  await handler({ body: { snapshot } }, res);
  assert.equal(res.body, null, 'guard ตอบ 401 เอง handler ต้องไม่ตอบทับ');
});

test('janitor plan/approve ผ่าน endpoint ไม่ลงมือทำเอง', async () => {
  const app = fakeApp();
  registerAgentSeaEndpoints(app, { guardAdmin: () => ({ ok: true }), env: {} });

  const planRes = fakeRes();
  await app.routes.get('POST /api/admin/agent/janitor/plan')(
    { body: { snapshot, requestedBy: '222222222222222222' } }, planRes
  );
  assert.equal(planRes.body.ok, true);
  assert.equal(planRes.body.executed, false);
  assert.ok(planRes.body.plan.planHash);

  const approveRes = fakeRes();
  await app.routes.get('POST /api/admin/agent/janitor/approve')(
    { body: { plan: planRes.body.plan, planHash: planRes.body.plan.planHash, approvedBy: '222222222222222222' } },
    approveRes
  );
  assert.equal(approveRes.body.ok, true);
  assert.equal(approveRes.body.executed, false);
});

test('voice status ไม่หลุดค่า key และ sea catalog เป็นสาธารณะแสดงผลอย่างเดียว', async () => {
  const app = fakeApp();
  registerAgentSeaEndpoints(app, {
    guardAdmin: () => ({ ok: true }),
    env: { VOICE_ENABLED: 'true', VOICE_STT_PROVIDER: 'groq_whisper', GROQ_API_KEY: 'secret-value-xyz' }
  });
  const voiceRes = fakeRes();
  await app.routes.get('GET /api/admin/agent/voice/status')({ query: {} }, voiceRes);
  assert.equal(voiceRes.body.voice.stt.ready, true);
  assert.ok(!JSON.stringify(voiceRes.body).includes('secret-value-xyz'));

  const catalogRes = fakeRes();
  await app.routes.get('GET /api/sea/catalog')({ query: { country: 'MY', lang: 'ms' } }, catalogRes);
  assert.equal(catalogRes.body.ok, true);
  assert.equal(catalogRes.body.catalog.language, 'ms');
  assert.equal(catalogRes.body.catalog.items.length, 2);

  const regionRes = fakeRes();
  await app.routes.get('POST /api/sea/region-check')(
    { body: { declaredCountry: 'US', billingCountry: 'TH' } }, regionRes
  );
  assert.equal(regionRes.body.ok, false);
  assert.equal(regionRes.body.region.code, 'region_mismatch');
});
