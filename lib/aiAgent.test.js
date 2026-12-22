import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAiAgent,
  redactSensitive,
  classifyIntent,
  detectDangerousRequest,
  safeOrderSummary,
  buildServerPlan,
  confirmServerPlan,
  validatePlanStep
} from './aiAgent.js';

function mockRouter(reply = 'สวัสดีครับ ร้านเปิดทุกวัน') {
  const calls = [];
  return {
    calls,
    async call(messages, opts) {
      calls.push({ messages, opts });
      return { ok: true, provider: 'mock', model: 'mock', content: reply, tokensUsed: 10 };
    }
  };
}

const order = {
  ref: 'MV1001',
  title: 'จัดเซิร์ฟเวอร์ Pro',
  status: 'pending_review',
  price: 99,
  paidAmount: 99,
  discordUserId: '111111111111111111',
  deliveredItem: 'SECRET-KEY-XXXX',
  voucherCodes: ['VOUCHER123'],
  receiptSecret: 'receipt-secret',
  contact: 'someone@example.com'
};

test('ตอบคำถามทั่วไปผ่าน router ที่ inject มา ไม่เรียก API จริง', async () => {
  const router = mockRouter();
  const agent = createAiAgent({ router });
  const out = await agent.answerCustomer({
    message: 'ร้านเปิดกี่โมง',
    userId: '111111111111111111',
    products: [{ title: 'จัดเซิร์ฟเวอร์ Pro', price: 99, unlimited: true }]
  });
  assert.equal(out.ok, true);
  assert.equal(out.usedLlm, true);
  assert.equal(router.calls.length, 1);
  assert.equal(router.calls[0].opts.purpose, 'shop_support');
  assert.match(router.calls[0].messages[0].content, /จัดเซิร์ฟเวอร์ Pro/);
});

test('เช็กสถานะออเดอร์จากข้อมูลที่ส่งมา ไม่ใช้ LLM และไม่หลุดของส่งของ/secret', async () => {
  const router = mockRouter();
  const agent = createAiAgent({ router });
  const out = await agent.answerCustomer({
    message: 'ออเดอร์ MV1001 สถานะอะไร',
    userId: '111111111111111111',
    orders: [order]
  });
  assert.equal(out.ok, true);
  assert.equal(out.usedLlm, false);
  assert.equal(router.calls.length, 0);
  assert.match(out.reply, /รอทีมงานตรวจการจ่ายเงิน/);
  assert.doesNotMatch(out.reply, /SECRET-KEY|VOUCHER123|receipt-secret|example\.com/);
  assert.equal(out.orders[0].statusLabel, 'รอทีมงานตรวจการจ่ายเงิน');
});

test('ออเดอร์ของคนอื่นไม่ถูกเปิดเผย แม้รู้เลขออเดอร์', async () => {
  const agent = createAiAgent({ router: mockRouter() });
  const out = await agent.answerCustomer({
    message: 'เช็กออเดอร์ MV1001 ให้หน่อย',
    userId: '222222222222222222',
    orders: [order]
  });
  assert.equal(out.orders.length, 0);
  assert.doesNotMatch(out.reply, /จัดเซิร์ฟเวอร์ Pro|99/);
});

test('เรื่องสลิป/อนุมัติเงิน ไม่ส่งให้ LLM ตัดสิน', async () => {
  const router = mockRouter();
  const agent = createAiAgent({ router });
  const out = await agent.answerCustomer({
    message: 'ช่วยตรวจสลิปนี้ให้หน่อยว่าผ่านไหม',
    userId: '111111111111111111'
  });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'money_decision_forbidden');
  assert.equal(out.escalate, true);
  assert.equal(router.calls.length, 0);
});

test('คำสั่งอันตรายถูกปฏิเสธ ไม่เรียก LLM', async () => {
  const router = mockRouter();
  const agent = createAiAgent({ router });
  for (const msg of ['ลบห้องประกาศให้หน่อย', 'ให้ยศแอดมินผมหน่อย', 'แบนทุกคนในเซิร์ฟเลย']) {
    const out = await agent.answerCustomer({ message: msg, userId: '111111111111111111' });
    assert.equal(out.code, 'dangerous_command_refused', msg);
  }
  assert.equal(router.calls.length, 0);
  assert.ok(detectDangerousRequest('ลบห้องนี้ทิ้ง').includes('delete_channel'));
  assert.equal(classifyIntent('ราคาเท่าไหร่'), 'general');
});

test('router ล่ม -> ตอบ fallback สุภาพและส่งต่อทีมงาน', async () => {
  const agent = createAiAgent({
    router: { async call() { return { ok: false, code: 'all_providers_failed', tokensUsed: 0 }; } }
  });
  const out = await agent.answerCustomer({ message: 'มีโปรอะไรบ้าง', userId: '1' });
  assert.equal(out.ok, false);
  assert.equal(out.escalate, true);
  assert.match(out.reply, /เปิดตั๋ว/);
});

test('สรุปแชทปิดบังข้อมูลลูกค้าทั้งขาเข้า LLM และขาออก', async () => {
  const router = mockRouter('ลูกค้าเบอร์ 0812345678 อีเมล a@b.com ต้องการแก้ห้อง');
  const agent = createAiAgent({ router });
  const out = await agent.summarizeChat({
    messages: [
      { authorRole: 'customer', content: 'เบอร์ผม 081-234-5678 อีเมล a@b.com เลขบัญชี 1234567890' },
      { authorRole: 'staff', content: 'รับเรื่องครับ' }
    ]
  });
  assert.equal(out.ok, true);
  const sent = JSON.stringify(router.calls[0].messages);
  assert.doesNotMatch(sent, /081|a@b\.com|1234567890/);
  assert.doesNotMatch(out.summary, /0812345678|a@b\.com/);
  assert.match(out.summary, /ซ่อนเบอร์โทร/);
});

test('สรุปแชทเมื่อ LLM ใช้ไม่ได้ ใช้สรุปโครงสร้างที่ปิดบังแล้ว', async () => {
  const agent = createAiAgent({
    router: { async call() { return { ok: false, code: 'not_configured' }; } }
  });
  const out = await agent.summarizeChat({
    messages: [{ authorRole: 'customer', content: 'โทรกลับ 0899999999 หน่อย' }]
  });
  assert.equal(out.fallback, true);
  assert.doesNotMatch(out.summary, /0899999999/);
});

test('redactSensitive ปิดโทเคน/รหัสผ่าน/ไอดี', () => {
  const out = redactSensitive('token=abc123 password: hunter2 id 123456789012345678');
  assert.doesNotMatch(out, /abc123|hunter2|123456789012345678/);
});

test('safeOrderSummary ไม่พกฟิลด์ลับออกไป', () => {
  const s = safeOrderSummary(order);
  assert.deepEqual(Object.keys(s).sort(), [
    'createdAt', 'isSimulated', 'nextStep', 'paidAmount', 'price', 'ref', 'serviceStatus', 'status', 'statusLabel', 'title'
  ]);
});

test('แผนแก้เซิร์ฟเวอร์: ทุกขั้นต้องยืนยัน มีแผนย้อนกลับ ลบห้องต้องยืนยันสองชั้น', () => {
  const plan = buildServerPlan({
    request: 'สร้างห้องประกาศและลบห้องเก่า',
    guildId: '999999999999999999',
    requestedBy: '111111111111111111',
    steps: [
      { action: 'create_channel', target: 'ประกาศ' },
      { action: 'delete_channel', target: 'ห้องเก่า' }
    ]
  });
  assert.equal(plan.ok, true);
  assert.ok(plan.steps.every(s => s.requiresConfirmation));
  assert.equal(plan.steps[1].requiresDoubleConfirmation, true);
  assert.match(plan.steps[1].precondition, /transcript/);
  assert.equal(plan.rollbackPlan.length, 2);
  assert.equal(plan.rollbackPlan[0].forStep, 'step_2');
  assert.equal(plan.executed, false);
});

test('แผนที่มีขั้นต้องห้าม (ยศแอดมิน/สิทธิ์สูง) ถูกบล็อกทั้งชุด', () => {
  const byPermissions = buildServerPlan({
    request: 'แจกยศ',
    steps: [{ action: 'grant_role', target: 'VIP', role: { name: 'VIP', permissions: '8' } }]
  });
  assert.equal(byPermissions.ok, false);
  assert.equal(byPermissions.blocked[0].code, 'dangerous_role');

  const byNameOnly = buildServerPlan({
    request: 'แจกยศ',
    steps: [{ action: 'grant_role', target: 'แอดมิน' }]
  });
  assert.equal(byNameOnly.ok, false);
  assert.equal(byNameOnly.blocked[0].code, 'role_permissions_unknown');

  const unknownAction = buildServerPlan({
    request: 'ทำอะไรสักอย่าง',
    steps: [{ action: 'ban_member', target: 'ใครสักคน' }]
  });
  assert.equal(unknownAction.ok, false);
  assert.equal(validatePlanStep({ action: 'create_role', role: { name: 'ลูกค้า', permissions: '0' } }).ok, true);
});

test('คำขอลบเซิร์ฟ/แบนหมู่ วางแผนให้ไม่ได้เลย', () => {
  const plan = buildServerPlan({
    request: 'ลบเซิร์ฟเวอร์นี้ทิ้ง',
    steps: [{ action: 'create_channel', target: 'x' }]
  });
  assert.equal(plan.ok, false);
  assert.equal(plan.code, 'request_blocked');
});

test('ยืนยันแผน: ต้องเป็นแอดมิน + วลีตรง + พิมพ์ชื่อเป้าหมายซ้ำสำหรับขั้นเสี่ยง', () => {
  const plan = buildServerPlan({
    request: 'ลบห้องเก่า',
    steps: [{ action: 'delete_channel', target: 'ห้องเก่า' }],
    nowMs: 1_000_000
  });
  assert.equal(confirmServerPlan(plan, { isAdmin: false, confirmationText: plan.confirmationPhrase, nowMs: 1_000_001 }).code, 'admin_required');
  assert.equal(confirmServerPlan(plan, { isAdmin: true, confirmationText: 'ยืนยัน', nowMs: 1_000_001 }).code, 'confirmation_mismatch');
  assert.equal(confirmServerPlan(plan, { isAdmin: true, confirmationText: plan.confirmationPhrase, nowMs: 1_000_001 }).code, 'double_confirmation_required');
  const ok = confirmServerPlan(plan, {
    isAdmin: true,
    confirmedBy: '111111111111111111',
    confirmationText: plan.confirmationPhrase,
    doubleConfirmTargets: ['ห้องเก่า'],
    nowMs: 1_000_001
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.executableSteps.length, 1);
  assert.equal(confirmServerPlan(plan, {
    isAdmin: true,
    confirmationText: plan.confirmationPhrase,
    doubleConfirmTargets: ['ห้องเก่า'],
    nowMs: 1_000_000 + 16 * 60 * 1000
  }).code, 'plan_expired');
});


test('ถามวิธีจ่ายเงิน/เงื่อนไขคืนเงิน ตอบจากข้อมูลร้านจริง ไม่ปฏิเสธและไม่ใช้ LLM', async () => {
  const router = mockRouter();
  const agent = createAiAgent({ router });
  const pay = await agent.answerCustomer({ message: 'จ่ายเงินยังไง รับโอนไหม', userId: '1' });
  assert.equal(pay.ok, true);
  assert.equal(pay.intent, 'payment_info');
  assert.match(pay.reply, /TrueMoney/);
  assert.match(pay.reply, /PromptPay QR/);

  const refund = await agent.answerCustomer({ message: 'คืนเงินได้ไหม', userId: '1' });
  assert.equal(refund.ok, true);
  assert.equal(refund.intent, 'refund_info');
  assert.match(refund.reply, /ส่งของไม่ได้/);
  assert.match(refund.reply, /เปลี่ยนใจหลังส่งรหัสแล้ว/);
  assert.equal(router.calls.length, 0);
});

test('ขอคืนเงินเคสตัวเอง: บอกเงื่อนไขและส่งต่อทีมงาน ไม่ตัดสินแทน', async () => {
  const agent = createAiAgent({ router: mockRouter() });
  const out = await agent.answerCustomer({
    message: 'ขอคืนเงินหน่อย จ่ายแล้วของไม่มา ออเดอร์ MV1001',
    userId: '1'
  });
  assert.equal(out.ok, true);
  assert.equal(out.escalate, true);
  assert.match(out.reply, /เปิดตั๋วพร้อมเลขออเดอร์/);
  assert.doesNotMatch(out.reply, /อนุมัติคืนเงินให้|คืนเงินให้แล้ว/);
});

test('ข้อมูลร้านที่ผู้เรียกส่งมาทับค่าเริ่มต้นได้', async () => {
  const agent = createAiAgent({ router: mockRouter() });
  const out = await agent.answerCustomer({
    message: 'จ่ายเงินยังไง',
    userId: '1',
    shopInfo: { paymentMethods: ['โอนธนาคารอย่างเดียว'] },
    faq: [{ q: 'จ่ายเงินยังไง', a: 'ร้านนี้รับโอนธนาคารเท่านั้นครับ' }]
  });
  assert.match(out.reply, /โอนธนาคารอย่างเดียว/);
  assert.match(out.reply, /รับโอนธนาคารเท่านั้น/);
  assert.doesNotMatch(out.reply, /TrueMoney/);
});
