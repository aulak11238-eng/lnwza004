import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditGuildSnapshot, buildJanitorPlan, approveJanitorPlan,
  applyJanitorPlan, rollbackJanitorPlan,
  FORBIDDEN_JANITOR_ACTIONS, JANITOR_PLAN_ACTIONS
} from './serverJanitor.js';

const GUILD = '111111111111111111';
const snapshot = {
  guildId: GUILD,
  channels: [
    { id: '222222222222222222', name: 'หมวดหลัก', type: 'category' },
    { id: '333333333333333333', name: 'ประกาศ', type: 'text', parentId: '222222222222222222', topic: '', slowmodeSeconds: 0, lastActivityDaysAgo: 1 },
    { id: '444444444444444444', name: 'general', type: 'text', parentId: '222222222222222222', topic: 'คุยทั่วไป', lastActivityDaysAgo: 0 },
    { id: '555555555555555555', name: 'general', type: 'text', parentId: '222222222222222222', topic: 'ซ้ำ', lastActivityDaysAgo: 0 },
    { id: '666666666666666666', name: 'ห้องเก่า', type: 'text', parentId: '222222222222222222', topic: 'เก่า', lastActivityDaysAgo: 180 },
    { id: '777777777777777777', name: 'ห้องกำพร้า', type: 'text', parentId: '999999999999999999', topic: 'x', lastActivityDaysAgo: 2 },
    { id: '888888888888888888', name: 'ticket-123', type: 'text', parentId: '222222222222222222', topic: '', lastActivityDaysAgo: 200, isTicket: true }
  ],
  roles: [
    { id: GUILD, name: '@everyone', permissions: '8', memberCount: 500 },
    { id: '121212121212121212', name: 'Admin', permissions: '8', memberCount: 50 },
    { id: '131313131313131313', name: 'Member', permissions: '0', memberCount: 400 }
  ]
};

test('audit เจอสิทธิ์อันตรายเป็น manualOnly และงานซ่อมเป็น autoFixable', () => {
  const audit = auditGuildSnapshot(snapshot);
  const codes = audit.findings.map(f => f.code);
  assert.ok(codes.includes('everyone_dangerous_permissions'));
  assert.ok(codes.includes('dangerous_role_wide_grant'));
  assert.ok(codes.includes('duplicate_channel_name'));
  assert.ok(codes.includes('stale_channel'));
  assert.ok(codes.includes('orphan_channel'));
  assert.ok(codes.includes('announcement_no_slowmode'));
  for (const f of audit.findings.filter(f => f.severity === 'high')) {
    assert.equal(f.autoFixable, false);
    assert.equal(f.manualOnly, true);
  }
  // ห้อง ticket เงียบนานต้องไม่ถูกเสนอเก็บถาวร
  assert.ok(!audit.findings.some(f => f.code === 'stale_channel' && f.targetName.startsWith('ticket-')));
});

test('แผน Janitor มีเฉพาะงานย้อนกลับได้ พร้อม diff และอนุมัติหนึ่งคลิกได้', () => {
  const { ok, empty, plan } = buildJanitorPlan(snapshot, { requestedBy: '222222222222222222' });
  assert.equal(ok, true);
  assert.equal(empty, false);
  assert.equal(plan.oneClickApprovable, true);
  assert.equal(plan.executed, false);
  assert.ok(plan.planHash);
  for (const step of plan.steps) {
    assert.ok(JANITOR_PLAN_ACTIONS.includes(step.action), step.action);
    assert.ok(!FORBIDDEN_JANITOR_ACTIONS.includes(step.action));
    assert.ok(step.diff && 'before' in step.diff && 'after' in step.diff);
    assert.ok(step.rollback);
  }
  assert.ok(!plan.steps.some(s => s.action === 'delete_channel' || s.action === 'grant_role'));
});

test('อนุมัติหนึ่งคลิก: แอดมิน + planHash ตรง + snapshot เดิม เท่านั้น', () => {
  const { plan } = buildJanitorPlan(snapshot);
  const approved = approveJanitorPlan(plan, {
    approvedBy: '222222222222222222', isAdmin: true,
    planHash: plan.planHash, currentSnapshot: snapshot
  });
  assert.equal(approved.ok, true);
  assert.equal(approved.executed, false);
  assert.ok(approved.executableSteps.length > 0);

  assert.equal(approveJanitorPlan(plan, { isAdmin: false, planHash: plan.planHash }).code, 'admin_required');
  assert.equal(approveJanitorPlan(plan, { isAdmin: true, planHash: 'ผิด' }).code, 'plan_hash_mismatch');

  const changed = structuredClone(snapshot);
  changed.channels[1].name = 'ประกาศใหม่';
  assert.equal(
    approveJanitorPlan(plan, { isAdmin: true, planHash: plan.planHash, currentSnapshot: changed }).code,
    'snapshot_changed'
  );
});

test('แผนถูกแก้แทรกขั้นตอนต้องห้าม (ลบเซิร์ฟ/แบนหมู่/โอนเงิน) ถูกปฏิเสธตอนอนุมัติ', () => {
  const { plan } = buildJanitorPlan(snapshot);
  for (const evil of ['delete_guild', 'mass_ban', 'money_transfer', 'grant_role', 'delete_channel']) {
    const tampered = structuredClone(plan);
    tampered.steps[0].action = evil;
    const out = approveJanitorPlan(tampered, { isAdmin: true, planHash: tampered.planHash });
    assert.equal(out.ok, false, evil);
  }
  assert.ok(FORBIDDEN_JANITOR_ACTIONS.includes('transfer_ownership'));
});

test('apply ผ่าน executor mock หยุดเมื่อขั้นพลาด และ rollback เรียงย้อนกลับ', async () => {
  const { plan } = buildJanitorPlan(snapshot);
  const approval = approveJanitorPlan(plan, { isAdmin: true, planHash: plan.planHash });

  const done = [];
  const okOut = await applyJanitorPlan(approval, {
    executor: { async applyStep(step) { done.push(step.id); return { ok: true }; } }
  });
  assert.equal(okOut.ok, true);
  assert.equal(done.length, approval.executableSteps.length);
  assert.equal(okOut.rollbackPlan[0].forStep, done[done.length - 1]);

  let calls = 0;
  const failOut = await applyJanitorPlan(approval, {
    executor: {
      async applyStep() {
        calls += 1;
        return calls === 2 ? { ok: false, detail: 'ไม่มีสิทธิ์' } : { ok: true };
      }
    }
  });
  assert.equal(failOut.ok, false);
  assert.equal(failOut.code, 'step_failed');
  assert.equal(failOut.appliedSteps.length, 1);
  assert.equal(calls, 2, 'ต้องหยุด ไม่ทำขั้นที่เหลือ');

  const rolled = [];
  const rb = await rollbackJanitorPlan(okOut.appliedSteps, {
    executor: { async rollbackStep(step) { rolled.push(step.id); return { ok: true }; } }
  });
  assert.equal(rb.ok, true);
  assert.deepEqual(rolled, [...done].reverse());
});

test('เซิร์ฟเวอร์เรียบร้อย = แผนว่าง ไม่สร้างขั้นตอนมั่ว', () => {
  const cleanSnap = {
    guildId: GUILD,
    channels: [
      { id: '222222222222222222', name: 'หมวดหลัก', type: 'category' },
      { id: '333333333333333333', name: 'general', type: 'text', parentId: '222222222222222222', topic: 'คุยทั่วไป', lastActivityDaysAgo: 0 }
    ],
    roles: [{ id: GUILD, name: '@everyone', permissions: '0', memberCount: 10 }]
  };
  const out = buildJanitorPlan(cleanSnap);
  assert.equal(out.ok, true);
  assert.equal(out.empty, true);
  assert.equal(out.plan, null);
});

test('หัวข้อห้องโชว์รหัสระบบถูกเสนอทำความสะอาด ห้องระบบซ้ำเป็นงานให้ตัวติดตั้งเก็บกวาด', () => {
  const snap = {
    guildId: GUILD,
    channels: [
      { id: '222222222222222222', name: 'หมวดหลัก', type: 'category' },
      { id: '333333333333333333', name: '👋・ต้อนรับ', type: 'text', parentId: '222222222222222222', topic: 'ทักสมาชิกใหม่และบอกทางยืนยันตัวตน · meovv:auto:welcome' },
      { id: '444444444444444444', name: '🎫・ติดต่อทีมงาน', type: 'text', parentId: '222222222222222222', topic: 'กดปุ่มเปิดห้องคุยส่วนตัว · meovv:auto:ticket' },
      { id: '555555555555555555', name: '🎫・ขอความช่วยเหลือ', type: 'text', parentId: '222222222222222222', topic: 'กดปุ่มเปิดห้องคุยกับทีมดูแล · meovv:auto:ticket' }
    ],
    roles: [{ id: GUILD, name: '@everyone', permissions: '0', memberCount: 10 }]
  };
  const audit = auditGuildSnapshot(snap);
  const marker = audit.findings.filter(f => f.code === 'visible_auto_marker');
  assert.equal(marker.length, 3);
  // ห้องต้อนรับไม่มีตัวซ้ำ ทำความสะอาดได้ ห้องติดต่อทีมงานซ้ำกันอยู่
  // เครื่องหมายคือหลักฐานพิสูจน์ห้องระบบ ห้ามลบก่อนตัวติดตั้งตัดสิน
  assert.equal(marker.find(f => f.targetName.includes('ต้อนรับ')).autoFixable, true);
  assert.ok(marker.filter(f => f.targetName.includes('ติดต่อ') || f.targetName.includes('ขอความช่วยเหลือ'))
    .every(f => !f.autoFixable && f.manualOnly && /ตั้งค่าทั้งหมด/.test(f.detailTh)));
  assert.ok(marker.every(f => !f.suggestedTopic.includes('meovv:auto')));
  assert.equal(marker.find(f => f.targetName.includes('ต้อนรับ')).suggestedTopic,
    'ทักสมาชิกใหม่และบอกทางยืนยันตัวตน');
  const dup = audit.findings.filter(f => f.code === 'duplicate_auto_room');
  assert.equal(dup.length, 1);
  assert.equal(dup[0].manualOnly, true);
  assert.match(dup[0].detailTh, /ห้องที่มีข้อความของคนอยู่จะไม่ถูกลบ/);
  // แผนหนึ่งคลิกมีเฉพาะแก้หัวข้อ ไม่มีลบห้อง
  const { plan } = buildJanitorPlan(snap);
  assert.equal(plan.steps.length, 1, 'แผนหนึ่งคลิกทำความสะอาดเฉพาะห้องที่ไม่มีตัวซ้ำ');
  assert.ok(plan.steps.every(step => step.action === 'set_channel_topic'));
  assert.ok(plan.steps.every(step => !String(step.diff.after).includes('meovv:auto')));
});

test('ชื่อห้อง/ยศซ้ำแยกด้วยป้ายชื่อ แผนไม่เปลี่ยนชื่อจริงให้', () => {
  const snap = {
    guildId: GUILD,
    channels: [
      { id: '222222222222222222', name: 'หมวดหลัก', type: 'category', position: 0 },
      { id: '333333333333333333', name: 'หน้าร้าน', type: 'text', parentId: '222222222222222222', topic: 'ร้านหนึ่ง', position: 1 },
      { id: '444444444444444444', name: 'หน้าร้าน', type: 'text', parentId: '222222222222222222', topic: 'ร้านสอง', position: 2 }
    ],
    roles: [
      { id: GUILD, name: '@everyone', permissions: '0', memberCount: 10, position: 0 },
      { id: '121212121212121212', name: 'VIP', permissions: '0', memberCount: 3, position: 9 },
      { id: '131313131313131313', name: 'VIP', permissions: '0', memberCount: 5, position: 4 }
    ]
  };
  const audit = auditGuildSnapshot(snap);
  const dupChannels = audit.findings.filter(f => f.code === 'duplicate_channel_name');
  assert.equal(dupChannels.length, 2);
  assert.ok(dupChannels.every(f => f.targetName === 'หน้าร้าน' && !f.autoFixable && f.manualOnly));
  assert.match(dupChannels[0].targetLabel, /หมวด หมวดหลัก · ตำแหน่ง 1 · #3333/);
  assert.match(dupChannels[1].targetLabel, /ตำแหน่ง 2 · #4444/);
  const dupRoles = audit.findings.filter(f => f.code === 'duplicate_role_name');
  assert.equal(dupRoles.length, 2);
  assert.match(dupRoles[0].targetLabel, /^VIP · ตำแหน่ง 9 · #1212$/);
  assert.match(dupRoles[1].targetLabel, /^VIP · ตำแหน่ง 4 · #1313$/);
  const { plan } = buildJanitorPlan(snap);
  assert.ok(!plan || !plan.steps.some(step => step.action === 'rename_channel'),
    'แผนหนึ่งคลิกต้องไม่มีขั้นเปลี่ยนชื่อห้องจริง');
});
