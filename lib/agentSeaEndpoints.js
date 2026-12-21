// agentSeaEndpoints.js — ต่อ endpoint ส่วน D (Agent/Voice/SEA) เข้า server เดิม
//
// วิธีเสียบใน server.js (ตัวประสานงานหลัก ทำ 2 บรรทัด ไม่ต้องแก้ไฟล์นี้):
//   import { registerAgentSeaEndpoints } from './lib/agentSeaEndpoints.js';
//   registerAgentSeaEndpoints(app, {
//     guardAdmin: (req, res, guildId) => requireAdminOrGuildManager(req, res, guildId),
//     router: aiRouter,
//     env: process.env
//   });
//
// ความปลอดภัย:
// - endpoint แอดมินอยู่ใต้ /api/admin/* เพื่อได้ CSRF Origin guard เดิมใน
//   server.js และต้องผ่าน guardAdmin ที่ฉีดเข้ามา ไม่มี guard = โยน error
//   ไม่ mount แบบไม่มีการป้องกัน (fail-closed)
// - ไม่มี endpoint ลงมือทำ Discord/เงินเลย: Janitor คืนแผน/ผลอนุมัติ
//   moderation คืนคำแนะนำ/คำสั่งอนุมัติ voice สรุปจากข้อความถอดเสียงเท่านั้น
//   (ไม่รับอัปโหลดไฟล์เสียงผ่านเว็บ กันเก็บเสียงลูกค้า) SEA คืนแคตตาล็อกแสดงผล
// - executor ฝั่งบอทเป็นผู้ลงมือจริงหลังตรวจซ้ำ ไม่ใช่เว็บ

import { auditGuildSnapshot, buildJanitorPlan, approveJanitorPlan } from './serverJanitor.js';
import { triageMessages, approveModerationAction, explainRecommendation } from './moderationCopilot.js';
import { resolveVoiceStatus, summarizeVoiceTranscript } from './voiceThai.js';
import { buildSeaCatalog, checkRegionEligibility } from './seaSku.js';

const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);

export function registerAgentSeaEndpoints(app, { guardAdmin, router = null, env = process.env } = {}) {
  if (!app || typeof app.get !== 'function' || typeof app.post !== 'function') {
    throw new Error('registerAgentSeaEndpoints ต้องได้รับ express app');
  }
  if (typeof guardAdmin !== 'function') {
    throw new Error('registerAgentSeaEndpoints ต้องได้รับ guardAdmin (fail-closed ไม่ mount endpoint แอดมินแบบไม่มีตัวตรวจสิทธิ์)');
  }

  // guardAdmin คืน { ok } แบบ requireAdminOrGuildManager เดิม (ตอบ 401 เองแล้ว)
  const requireAdmin = (req, res, guildId = '') => {
    const verdict = guardAdmin(req, res, guildId);
    return Boolean(verdict?.ok);
  };

  // --- Server Janitor: ตรวจ + วางแผน (ไม่ลงมือ) ---
  app.post('/api/admin/agent/janitor/plan', (req, res) => {
    const snapshot = req.body?.snapshot || {};
    if (!requireAdmin(req, res, clean(snapshot.guildId, 30))) return;
    const result = buildJanitorPlan(snapshot, {
      requestedBy: clean(req.body?.requestedBy, 30)
    });
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ok: true, empty: result.empty, audit: result.audit, plan: result.plan, executed: false });
  });

  app.post('/api/admin/agent/janitor/audit', (req, res) => {
    const snapshot = req.body?.snapshot || {};
    if (!requireAdmin(req, res, clean(snapshot.guildId, 30))) return;
    return res.json({ ok: true, audit: auditGuildSnapshot(snapshot) });
  });

  // --- Server Janitor: อนุมัติหนึ่งคลิก (คืนขั้นตอนให้บอท ไม่ทำเอง) ---
  app.post('/api/admin/agent/janitor/approve', (req, res) => {
    const plan = req.body?.plan || null;
    if (!requireAdmin(req, res, clean(plan?.guildId, 30))) return;
    const approval = approveJanitorPlan(plan, {
      approvedBy: clean(req.body?.approvedBy, 30),
      isAdmin: true, // ผ่าน guardAdmin ข้างบนแล้ว
      planHash: clean(req.body?.planHash, 64),
      currentSnapshot: req.body?.currentSnapshot || null
    });
    if (!approval.ok) return res.status(400).json(approval);
    return res.json(approval);
  });

  // --- Moderation copilot: คัดกรอง/เสนออย่างเดียว ---
  app.post('/api/admin/agent/moderation/triage', async (req, res) => {
    if (!requireAdmin(req, res, clean(req.body?.guildId, 30))) return;
    const result = triageMessages(Array.isArray(req.body?.messages) ? req.body.messages : []);
    let explanation = null;
    if (req.body?.explainFirst && result.queue.length) {
      explanation = await explainRecommendation(result.queue[0], {
        router, guildId: clean(req.body?.guildId, 30)
      });
    }
    return res.json({ ok: true, ...result, explanation });
  });

  // --- Moderation copilot: แอดมินอนุมัติ (ban/kick อนุมัติที่นี่ไม่ได้) ---
  app.post('/api/admin/agent/moderation/approve', (req, res) => {
    if (!requireAdmin(req, res, clean(req.body?.guildId, 30))) return;
    const approval = approveModerationAction(req.body?.recommendation || {}, {
      approvedBy: clean(req.body?.approvedBy, 30),
      isAdmin: true,
      action: clean(req.body?.action, 40),
      timeoutMinutes: req.body?.timeoutMinutes,
      targetUserId: clean(req.body?.targetUserId, 30),
      targetIsAdmin: Boolean(req.body?.targetIsAdmin),
      targetIsBot: Boolean(req.body?.targetIsBot),
      messageId: clean(req.body?.messageId, 30)
    });
    if (!approval.ok) return res.status(400).json(approval);
    return res.json(approval);
  });

  // --- Voice: สถานะ env (ไม่มีค่า key) + สรุปบทถอดเสียง ---
  app.get('/api/admin/agent/voice/status', (req, res) => {
    if (!requireAdmin(req, res, '')) return;
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, voice: resolveVoiceStatus(env) });
  });

  app.post('/api/admin/agent/voice/summarize', async (req, res) => {
    if (!requireAdmin(req, res, clean(req.body?.guildId, 30))) return;
    const result = await summarizeVoiceTranscript({
      transcript: clean(req.body?.transcript, 12000),
      router,
      guildId: clean(req.body?.guildId, 30),
      topic: clean(req.body?.topic, 120)
    });
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
  });

  // --- SEA: แคตตาล็อกสาธารณะ (แสดงผลอย่างเดียว ไม่ขาย ไม่เปิดสิทธิ์) ---
  app.get('/api/sea/catalog', (req, res) => {
    const catalog = buildSeaCatalog({
      language: clean(req.query?.lang, 10),
      country: clean(req.query?.country, 4) || 'TH',
      currency: clean(req.query?.currency, 8),
      env
    });
    return res.json({ ok: true, catalog });
  });

  // --- SEA: ตรวจภูมิภาค (ไม่เก็บข้อมูล ไม่ขาย ไม่แนะนำวิธีมุด) ---
  app.post('/api/sea/region-check', (req, res) => {
    const result = checkRegionEligibility({
      declaredCountry: clean(req.body?.declaredCountry, 4),
      billingCountry: clean(req.body?.billingCountry, 4),
      ipCountry: clean(req.body?.ipCountry, 4),
      env
    });
    return res.json({ ok: result.ok, region: result });
  });

  return {
    routes: [
      'POST /api/admin/agent/janitor/plan',
      'POST /api/admin/agent/janitor/audit',
      'POST /api/admin/agent/janitor/approve',
      'POST /api/admin/agent/moderation/triage',
      'POST /api/admin/agent/moderation/approve',
      'GET /api/admin/agent/voice/status',
      'POST /api/admin/agent/voice/summarize',
      'GET /api/sea/catalog',
      'POST /api/sea/region-check'
    ]
  };
}
