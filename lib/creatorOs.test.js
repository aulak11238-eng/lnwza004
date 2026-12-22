import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAffiliateClawbackPlan,
  buildAffiliateDisclosureTh,
  buildGiveawayTermsTh,
  containsRawFinancialDigits,
  createPayoutLedger,
  createSubmissionRoom,
  creatorOsOverview,
  evaluateAdvancedAffiliate,
  evaluateGiveawayCompliance,
  getCreatorTemplate,
  listCreatorTemplates,
  planAffiliateClawback,
  renderCreatorTemplate,
  validateAffiliateCopy,
  validateCreatorTemplateCatalog
} from './creatorOs.js';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.parse('2026-12-21T00:00:00+07:00');
const REFERRER = '911111111111111111';
const BUYER = '922222222222222222';
const THIRD = '933333333333333333';

const ALL_ATTESTATIONS = {
  ownWork: true, noArtistImage: true, noKpopIp: true, creditComplete: true, noPersonalData: true
};

function setupRoom() {
  let nowMs = T0;
  let seq = 0;
  const room = createSubmissionRoom({ now: () => nowMs, idGen: p => `${p}_${++seq}` });
  return { room, advance: ms => { nowMs += ms; } };
}

function submitWork(room, extra = {}) {
  const out = room.submit({
    authorId: 'creator1',
    authorName: 'ครีเอเตอร์หนึ่ง',
    title: 'เทมเพลตห้องแฟนด้อมของฉัน',
    description: 'โครงห้องต้นฉบับสำหรับด้อมไทย',
    kind: 'template',
    category: 'tpop',
    license: 'own',
    attestations: ALL_ATTESTATIONS,
    ...extra
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  return out.submission;
}

function setupLedger(config = {}) {
  let nowMs = T0;
  let seq = 0;
  const ledger = createPayoutLedger({ now: () => nowMs, idGen: p => `${p}_${++seq}`, config });
  return { ledger, advance: ms => { nowMs += ms; }, setNow: v => { nowMs = v; } };
}

function registerCreator(ledger, creatorId = 'creator1', extra = {}) {
  const out = ledger.registerPayee({
    creatorId,
    method: 'promptpay_manual',
    maskedLabel: 'พร้อมเพย์ •••1234',
    displayName: 'ครีเอเตอร์หนึ่ง',
    consentPdpa: true,
    ageConfirmed18: true,
    ...extra
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  return out.payee;
}

// --- 1) เทมเพลตแฟนด้อมไทยต้นฉบับ ---

test('แคตตาล็อกเทมเพลต: ต้นฉบับครบทุกหมวด T-pop/GL/BL ไม่มี K-pop/IP/ลิงก์', () => {
  assert.deepEqual(validateCreatorTemplateCatalog(), []);
  const all = listCreatorTemplates();
  assert.ok(all.length >= 8);
  for (const cat of ['tpop', 'gl', 'bl', 'fanwork']) {
    assert.ok(listCreatorTemplates(cat).length >= 1, cat);
  }
  for (const t of all) {
    assert.equal(t.license, 'original');
    assert.ok(t.ipNoticeTh.includes('เจ้าของสิทธิ์'));
  }
});

test('render เทมเพลต: เติมชื่อด้อมได้ ตัด mention หมู่/ลิงก์ และปฏิเสธชื่อสาย K-pop', () => {
  const ok = renderCreatorTemplate('gl-series-watch-club', {
    fandomName: 'ด้อมสายฝน', eventName: 'ดูตอนจบพร้อมกัน'
  });
  assert.equal(ok.ok, true);
  assert.ok(ok.template.announcementTh.includes('ด้อมสายฝน'));
  assert.ok(ok.template.channels.length >= 4);
  assert.ok(ok.template.roles.every(r => r.permissions === 'none'));

  const injected = renderCreatorTemplate('tpop-comeback-party', {
    fandomName: '@everyone https://evil.example.com ด้อมดี'
  });
  assert.equal(injected.ok, true);
  assert.ok(!injected.template.announcementTh.includes('@everyone'));
  assert.ok(!injected.template.announcementTh.includes('evil.example.com'));

  const kpop = renderCreatorTemplate('tpop-comeback-party', { fandomName: 'k-pop club' });
  assert.equal(kpop.ok, false);
  assert.equal(kpop.code, 'content_violation');

  assert.equal(renderCreatorTemplate('ไม่มีจริง').code, 'not_found');
  assert.ok(getCreatorTemplate('bl-fanfic-workshop'));
});

// --- 2) ห้องฝากผลงานอนุมัติ ---

test('ห้องฝากผลงาน: checklist ไม่ครบ/เนื้อหาผิดกฎ ส่งไม่ได้', () => {
  const { room } = setupRoom();
  const missing = room.submit({
    authorId: 'creator1', title: 'งานของฉัน', license: 'own',
    attestations: { ownWork: true }
  });
  assert.equal(missing.code, 'attestation_incomplete');
  assert.ok(missing.missing.includes('noKpopIp'));

  const kpop = room.submit({
    authorId: 'creator1', title: 'เทมเพลต k-pop', license: 'own', attestations: ALL_ATTESTATIONS
  });
  assert.equal(kpop.code, 'content_violation');

  const noLicense = room.submit({
    authorId: 'creator1', title: 'งานของฉัน', attestations: ALL_ATTESTATIONS
  });
  assert.equal(noLicense.code, 'content_violation');
});

test('ห้องฝากผลงาน: อนุมัติตัวเองไม่ได้ งานรับรายได้ต้องอนุมัติสองชั้นคนละคน', () => {
  const { room } = setupRoom();
  const sub = submitWork(room, { payoutEligibleRequested: true });
  assert.equal(sub.status, 'pending');
  // ยังไม่ผ่านอนุมัติ คนอื่นมองไม่เห็น
  assert.equal(room.getSubmission(sub.id, { viewerId: 'คนอื่น' }).ok, false);
  assert.equal(room.listPublic().length, 0);

  assert.equal(room.moderate(sub.id, { moderatorId: 'creator1', decision: 'approve' }).code, 'self_moderation_forbidden');

  const first = room.moderate(sub.id, { moderatorId: 'mod1', decision: 'approve' });
  assert.equal(first.submission.status, 'pending_second_review');
  assert.equal(room.moderate(sub.id, { moderatorId: 'mod1', decision: 'approve' }).code, 'duplicate_approval');

  const second = room.moderate(sub.id, { moderatorId: 'mod2', decision: 'approve' });
  assert.equal(second.submission.status, 'approved');
  assert.match(room.moderate(sub.id, { moderatorId: 'mod1', decision: 'approve' }).reasonTh, /อนุมัติผลงานนี้ไปแล้ว.*กดซ้ำไม่ได้/);
  assert.match(room.moderate(sub.id, { moderatorId: 'mod1', decision: 'reject', reason: 'x' }).reasonTh, /อนุมัติผลงานนี้ไปแล้ว.*ตัดสินซ้ำไม่ได้/);
  assert.equal(room.listPublic().length, 1);
  assert.equal(room.listPublic()[0].creditLine, 'ผลงานโดย ครีเอเตอร์หนึ่ง');
  assert.ok(second.submission.auditTrail.length >= 3);
});

test('ห้องฝากผลงาน: ขอแก้ไขแล้วส่งใหม่ revision เพิ่ม และอุทธรณ์ได้ครั้งเดียว', () => {
  const { room } = setupRoom();
  const sub = submitWork(room);
  assert.equal(room.moderate(sub.id, { moderatorId: 'mod1', decision: 'request_changes' }).code, 'reason_required');
  const changes = room.moderate(sub.id, { moderatorId: 'mod1', decision: 'request_changes', reason: 'เพิ่มเครดิตให้ชัด' });
  assert.equal(changes.submission.status, 'needs_changes');

  assert.equal(room.resubmit(sub.id, { authorId: 'คนอื่น' }).code, 'not_author');
  const revised = room.resubmit(sub.id, { authorId: 'creator1', description: 'โครงห้องต้นฉบับ พร้อมเครดิตครบ' });
  assert.equal(revised.submission.status, 'pending');
  assert.equal(revised.submission.revision, 2);

  room.moderate(sub.id, { moderatorId: 'mod1', decision: 'reject', reason: 'สิทธิ์ยังไม่ชัด' });
  assert.equal(room.appeal(sub.id, { authorId: 'creator1', note: '' }).code, 'appeal_note_required');
  const appealed = room.appeal(sub.id, { authorId: 'creator1', note: 'แนบหลักฐานสิทธิ์แล้ว' });
  assert.equal(appealed.submission.status, 'pending');
  room.moderate(sub.id, { moderatorId: 'mod1', decision: 'reject', reason: 'ยังไม่ผ่าน' });
  assert.equal(room.appeal(sub.id, { authorId: 'creator1', note: 'ขออีกครั้ง' }).code, 'appeal_already_used');
});

test('ห้องฝากผลงาน: กันส่งซ้ำ/เกินโควตารายวัน คิวตรวจบอกงานเกิน SLA และ export/import ได้', () => {
  const { room, advance } = setupRoom();
  const sub = submitWork(room, { url: 'https://example.com/work1' });
  assert.equal(room.submit({
    authorId: 'creator2', title: 'งานอื่น', license: 'own',
    url: 'https://example.com/work1', attestations: ALL_ATTESTATIONS
  }).code, 'duplicate_submission');

  submitWork(room, { title: 'งานชิ้นที่สอง' });
  submitWork(room, { title: 'งานชิ้นที่สาม' });
  assert.equal(room.submit({
    authorId: 'creator1', title: 'งานชิ้นที่สี่', license: 'own', attestations: ALL_ATTESTATIONS
  }).code, 'daily_limit');

  advance(4 * DAY);
  const queue = room.listQueue();
  assert.equal(queue.length, 3);
  assert.ok(queue.every(q => q.overdue));
  assert.equal(room.stats().overdueCount, 3);

  const { room: room2 } = setupRoom();
  assert.equal(room2.importState(room.exportState()).submissions, 3);
  assert.equal(room2.getSubmission(sub.id, { viewerId: 'creator1' }).ok, true);
});

// --- 3) Payout ค้างจ่าย/อนุมัติ ---

test('payout: ไม่เก็บเลขการเงินดิบ ไม่ยินยอม PDPA/ไม่ยืนยันอายุ เบิกไม่ได้', () => {
  const { ledger } = setupLedger();
  assert.equal(containsRawFinancialDigits('081-234-5678'), true);
  assert.equal(containsRawFinancialDigits('พร้อมเพย์ •••5678'), false);
  assert.equal(ledger.registerPayee({
    creatorId: 'c1', method: 'promptpay_manual', maskedLabel: '0812345678',
    consentPdpa: true, ageConfirmed18: true
  }).code, 'raw_financial_data_forbidden');
  assert.equal(ledger.registerPayee({
    creatorId: 'c1', method: 'wallet_credit', consentPdpa: false, ageConfirmed18: true
  }).code, 'pdpa_consent_required');

  registerCreator(ledger, 'minor1', { ageConfirmed18: false });
  ledger.creditEarnings({ creatorId: 'minor1', amountThb: 500, availableAt: new Date(T0).toISOString() });
  assert.equal(ledger.summary('minor1').canRequest, false);
  assert.equal(ledger.requestPayout({ creatorId: 'minor1', amountThb: 200 }).code, 'payout_blocked');
});

test('payout: พักยอดก่อนเบิก จองยอด อนุมัติไม่เท่ากับโอน ยืนยันโอนภายนอกด้วยมือเท่านั้น', () => {
  const { ledger, advance } = setupLedger({ holdDays: 7, minRequestThb: 100 });
  registerCreator(ledger);
  const credited = ledger.creditEarnings({
    creatorId: 'creator1', amountThb: 1_000, source: 'affiliate', sourceRef: 'MV-1',
    idempotencyKey: 'earn-mv-1'
  });
  assert.equal(credited.ok, true);
  // เครดิตซ้ำด้วยคีย์เดิมไม่เบิ้ลยอด
  assert.equal(ledger.creditEarnings({
    creatorId: 'creator1', amountThb: 1_000, source: 'affiliate', idempotencyKey: 'earn-mv-1'
  }).duplicate, true);
  assert.equal(ledger.summary('creator1').pendingHoldThb, 1_000);
  assert.equal(ledger.requestPayout({ creatorId: 'creator1', amountThb: 500 }).code, 'insufficient_available');

  advance(7 * DAY);
  assert.equal(ledger.summary('creator1').availableThb, 1_000);
  assert.equal(ledger.requestPayout({ creatorId: 'creator1', amountThb: 50 }).code, 'below_min_request');
  const requested = ledger.requestPayout({ creatorId: 'creator1', amountThb: 600, idempotencyKey: 'req-1' });
  assert.equal(requested.ok, true);
  assert.equal(requested.payout.transfersRealMoney, false);
  assert.equal(ledger.requestPayout({ creatorId: 'creator1', amountThb: 600, idempotencyKey: 'req-1' }).duplicate, true);
  assert.equal(ledger.summary('creator1').reservedThb, 600);
  assert.equal(ledger.summary('creator1').availableThb, 400);

  const payoutId = requested.payout.id;
  assert.equal(ledger.reviewPayout(payoutId, { reviewerId: 'creator1', decision: 'approve' }).code, 'self_review_forbidden');
  assert.equal(ledger.markPaidManual(payoutId, {
    reviewerId: 'admin1', attestedTransferredOutsideSystem: true
  }).code, 'not_approved');

  const approved = ledger.reviewPayout(payoutId, { reviewerId: 'admin1', decision: 'approve' });
  assert.equal(approved.payout.status, 'approved_pending_transfer');
  assert.match(ledger.reviewPayout(payoutId, { reviewerId: 'admin1', decision: 'approve' }).reasonTh, /อนุมัติคำขอเบิกไปแล้ว.*กดซ้ำไม่ได้/);
  assert.match(ledger.reviewPayout(payoutId, { reviewerId: 'admin1', decision: 'reject', reason: 'x' }).reasonTh, /อนุมัติคำขอเบิกไปแล้ว.*ตัดสินซ้ำไม่ได้/);
  assert.equal(ledger.summary('creator1').paidManualThb, 0); // อนุมัติแล้วยังไม่ถือว่าจ่าย

  assert.equal(ledger.markPaidManual(payoutId, { reviewerId: 'admin1' }).code, 'attestation_required');
  assert.equal(ledger.markPaidManual(payoutId, {
    reviewerId: 'admin1', externalRefMasked: 'โอนเข้า 1234567890',
    attestedTransferredOutsideSystem: true
  }).code, 'raw_financial_data_forbidden');
  const paid = ledger.markPaidManual(payoutId, {
    reviewerId: 'admin1', externalRefMasked: 'สลิป •••7890',
    attestedTransferredOutsideSystem: true
  });
  assert.equal(paid.payout.status, 'paid_manual_confirmed');
  assert.equal(ledger.summary('creator1').paidManualThb, 600);
});

test('payout: ปฏิเสธ/ยกเลิกคืนยอดจอง เพดานรายเดือนคุมอยู่', () => {
  const { ledger } = setupLedger({ holdDays: 0, minRequestThb: 100, maxPerMonthThb: 1_000 });
  registerCreator(ledger);
  ledger.creditEarnings({ creatorId: 'creator1', amountThb: 2_000 });
  const first = ledger.requestPayout({ creatorId: 'creator1', amountThb: 800 }).payout;
  assert.equal(ledger.requestPayout({ creatorId: 'creator1', amountThb: 300 }).code, 'monthly_cap_exceeded');

  ledger.reviewPayout(first.id, { reviewerId: 'admin1', decision: 'reject', reason: 'เอกสารไม่ครบ' });
  assert.match(
    ledger.reviewPayout(first.id, { reviewerId: 'admin1', decision: 'reject', reason: 'เอกสารไม่ครบ' }).reasonTh,
    /ปฏิเสธคำขอเบิกไปแล้ว.*กดซ้ำไม่ได้/);
  assert.equal(ledger.summary('creator1').availableThb, 2_000);
  assert.equal(ledger.summary('creator1').reservedThb, 0);

  const second = ledger.requestPayout({ creatorId: 'creator1', amountThb: 500 }).payout;
  assert.equal(ledger.cancelPayout(second.id, { creatorId: 'คนอื่น' }).code, 'not_owner');
  assert.equal(ledger.cancelPayout(second.id, { creatorId: 'creator1' }).payout.status, 'cancelled');
  assert.equal(ledger.summary('creator1').availableThb, 2_000);
});

test('payout clawback: หักยอดพร้อมใช้/ยอดจองก่อน ส่วนจ่ายแล้วเป็นหนี้หักรอบถัดไป', () => {
  const { ledger } = setupLedger({ holdDays: 0, minRequestThb: 100 });
  registerCreator(ledger);
  ledger.creditEarnings({ creatorId: 'creator1', amountThb: 1_000, sourceRef: 'MV-9' });
  const payout = ledger.requestPayout({ creatorId: 'creator1', amountThb: 600 }).payout;
  ledger.reviewPayout(payout.id, { reviewerId: 'admin1', decision: 'approve' });

  // ดึงคืน 700: พร้อมใช้ 400 + ยอดจอง 300 -> คำขอเหลือ 300 และถอยไปตรวจใหม่
  const claw = ledger.clawback({
    creatorId: 'creator1', amountThb: 700, sourceRef: 'MV-9',
    reason: 'ออเดอร์คืนเงิน', idempotencyKey: 'claw-mv-9'
  });
  assert.equal(claw.fromAvailableThb, 400);
  assert.equal(claw.fromReservedThb, 300);
  assert.equal(claw.toDebtThb, 0);
  const after = ledger.listPayouts({ creatorId: 'creator1' })[0];
  assert.equal(after.amountThb, 300);
  assert.equal(after.status, 'under_review');
  // เรียกซ้ำคีย์เดิมไม่หักซ้ำ
  assert.equal(ledger.clawback({
    creatorId: 'creator1', amountThb: 700, idempotencyKey: 'claw-mv-9'
  }).duplicate, true);

  // จ่ายยอดที่เหลือแล้ว clawback เกินยอดคงเหลือ -> เป็นหนี้
  ledger.reviewPayout(payout.id, { reviewerId: 'admin1', decision: 'approve' });
  ledger.markPaidManual(payout.id, { reviewerId: 'admin1', attestedTransferredOutsideSystem: true });
  const claw2 = ledger.clawback({ creatorId: 'creator1', amountThb: 200, idempotencyKey: 'claw-2' });
  assert.equal(claw2.toDebtThb, 200);
  assert.equal(ledger.summary('creator1').debtThb, 200);

  // รายได้รอบถัดไปถูกหักหนี้อัตโนมัติเมื่อพร้อมใช้
  const credited = ledger.creditEarnings({ creatorId: 'creator1', amountThb: 500 });
  assert.equal(credited.debtOffsetThb, 200);
  assert.equal(ledger.summary('creator1').debtThb, 0);
  assert.equal(ledger.summary('creator1').availableThb, 300);

  // export/import คงยอดเดิม
  const { ledger: ledger2 } = setupLedger({ holdDays: 0 });
  ledger2.importState(ledger.exportState());
  assert.equal(ledger2.summary('creator1').paidManualThb, 300);
  assert.equal(ledger2.summary('creator1').availableThb, 300);
});

// --- 4) Affiliate ขั้นสูง ---

function paidOrder(extra = {}) {
  return {
    ref: 'MV-AFF1', status: 'delivered', category: 'service',
    paidAmount: 1_000, discordUserId: BUYER, referrerDiscordId: REFERRER,
    ...extra
  };
}

test('affiliate ขั้นสูง: อัตราใช้พื้นแพ็ก/tier และกฎเดิมกันซื้อตัวเอง/วงจรยังทำงาน', () => {
  const studio = evaluateAdvancedAffiliate({ order: paidOrder(), planId: 'studio' });
  assert.equal(studio.eligible, true);
  assert.equal(studio.ratePercent, 10); // พื้นแพ็ก Studio
  assert.equal(studio.commissionThb, 100);
  assert.equal(studio.previewOnly, true);

  const gold = evaluateAdvancedAffiliate({
    order: paidOrder(), planId: 'free', stats: { paidOrders: 30, grossSalesThb: 10_000 }
  });
  assert.equal(gold.tierId, 'gold');
  assert.equal(gold.ratePercent, 10);

  const selfBuy = evaluateAdvancedAffiliate({
    order: paidOrder({ discordUserId: REFERRER }), planId: 'studio'
  });
  assert.equal(selfBuy.eligible, false);
  assert.equal(selfBuy.code, 'self_referral');

  const cycle = evaluateAdvancedAffiliate({
    order: paidOrder(),
    context: { edges: [{ referrerId: BUYER, buyerId: THIRD }, { referrerId: THIRD, buyerId: REFERRER }] }
  });
  assert.equal(cycle.code, 'referral_cycle');
});

test('affiliate ขั้นสูง: เพดานตลอดชีพ/แคมเปญ และพักจ่ายเมื่อสัญญาณทุจริตสูง', () => {
  const lifetimeCapped = evaluateAdvancedAffiliate({
    order: paidOrder(), planId: 'studio',
    context: { earnedFromBuyerLifetimeThb: 980 },
    configInput: { maxPerBuyerLifetimeThb: 1_000 }
  });
  assert.equal(lifetimeCapped.commissionThb, 20);
  assert.ok(lifetimeCapped.cappedBy.includes('buyer_lifetime_cap'));

  const lifetimeFull = evaluateAdvancedAffiliate({
    order: paidOrder(),
    context: { earnedFromBuyerLifetimeThb: 1_000 },
    configInput: { maxPerBuyerLifetimeThb: 1_000 }
  });
  assert.equal(lifetimeFull.eligible, false);
  assert.equal(lifetimeFull.code, 'buyer_lifetime_cap');

  const campaignFull = evaluateAdvancedAffiliate({
    order: paidOrder(),
    context: { earnedFromCampaignThb: 500 },
    configInput: { maxPerCampaignThb: 500 }
  });
  assert.equal(campaignFull.code, 'campaign_cap');

  const held = evaluateAdvancedAffiliate({
    order: paidOrder(), planId: 'studio',
    signals: { sameDeviceHash: true }
  });
  assert.equal(held.eligible, false);
  assert.equal(held.code, 'fraud_hold');
  assert.equal(held.holdForReview, true);
  assert.equal(held.heldCommissionThb, 100);
  assert.equal(held.commissionThb, 0);
});

test('affiliate clawback: คืนเงินบางส่วนดึงคืนตามสัดส่วน และหักเข้า ledger แบบ idempotent', () => {
  const plan = planAffiliateClawback({
    entries: [
      { id: 'e1', orderRef: 'MV-1', creatorId: 'creator1', commissionThb: 100, status: 'available' },
      { id: 'e2', orderRef: 'MV-2', creatorId: 'creator1', commissionThb: 50, status: 'available' },
      { id: 'e3', orderRef: 'MV-1', creatorId: 'creator1', commissionThb: 40, status: 'withdrawn', alreadyClawedThb: 10 }
    ],
    orderRef: 'MV-1', refundAmountThb: 500, paidAmountThb: 1_000, refundRef: 'RF-1'
  });
  assert.equal(plan.refundRatio, 0.5);
  assert.equal(plan.items.length, 2);
  assert.equal(plan.items[0].amountThb, 50);
  assert.equal(plan.items[0].action, 'reduce_available');
  assert.equal(plan.items[1].amountThb, 20);
  assert.equal(plan.items[1].action, 'create_debt');
  assert.equal(plan.totalThb, 70);

  const { ledger } = setupLedger({ holdDays: 0 });
  registerCreator(ledger);
  ledger.creditEarnings({ creatorId: 'creator1', amountThb: 100 });
  const applied = applyAffiliateClawbackPlan(ledger, plan);
  assert.equal(applied.ok, true);
  assert.equal(ledger.summary('creator1').availableThb, 30);
  // ใช้แผนเดิมซ้ำไม่หักซ้ำ
  applyAffiliateClawbackPlan(ledger, plan);
  assert.equal(ledger.summary('creator1').availableThb, 30);
});

test('affiliate copy: เตือนคำอ้างเกินจริง อ้างทางการ และลิงก์ไม่มีคำเปิดเผย', () => {
  assert.equal(validateAffiliateCopy(buildAffiliateDisclosureTh({})).ok, true);
  const bad = validateAffiliateCopy('การันตีรายได้ ช่องทางทางการของศิลปิน กดเลย https://example.com/?ref=ABC123');
  assert.equal(bad.ok, false);
  const codes = bad.flags.map(f => f.code);
  assert.ok(codes.includes('guaranteed_income_claim'));
  assert.ok(codes.includes('fake_official_claim'));
  assert.ok(codes.includes('missing_disclosure'));
});

// --- 5) Giveaway Compliance Kit ---

function goodCampaign(extra = {}) {
  return {
    title: 'แจกการ์ดแฟนอาร์ตต้นฉบับประจำสัปดาห์',
    prize: { type: 'item', label: 'การ์ดแฟนอาร์ตต้นฉบับ 1 ชุด', valueThb: 300 },
    startsAt: new Date(T0).toISOString(),
    endsAt: new Date(T0 + 7 * DAY).toISOString(),
    announceResultsAt: new Date(T0 + 8 * DAY).toISOString(),
    claimWindowDays: 7,
    minAge: 13,
    regions: ['ประเทศไทย'],
    entryMethod: 'button',
    isRandomDraw: true,
    randomMethod: 'verifiable_seed',
    seedCommitmentHash: 'abc123hash',
    purchaseRequired: false,
    organizer: { name: 'ทีมด้อมสายฝน', contact: 'ห้องช่วยเหลือในเซิร์ฟเวอร์' },
    termsText: 'เงื่อนไขฉบับเต็มตามที่ประกาศ',
    pdpa: { collectsPersonalData: false },
    documents: { prizeProof: true },
    ...extra
  };
}

test('compliance: แคมเปญครบเงื่อนไขเปิดได้ พร้อมคำเตือนว่าไม่ใช่คำปรึกษากฎหมาย', () => {
  const out = evaluateGiveawayCompliance(goodCampaign(), { nowMs: T0 });
  assert.equal(out.canLaunch, true, JSON.stringify(out.checks));
  assert.equal(out.counts.block, 0);
  assert.ok(out.disclaimerTh.includes('ไม่ใช่คำปรึกษากฎหมาย'));
  assert.ok(out.checklist.some(c => c.id === 'pdpa'));
});

test('compliance: บล็อกซื้อเพื่อลุ้นสุ่มที่ยังไม่ตรวจใบอนุญาต ชวนเพื่อน รางวัลต้องห้าม และ PDPA ไม่มีคำยินยอม', () => {
  const purchase = evaluateGiveawayCompliance(goodCampaign({ purchaseRequired: true }), { nowMs: T0 });
  assert.equal(purchase.canLaunch, false);
  assert.ok(purchase.checks.some(c => c.code === 'purchase_random_permit_unchecked' && c.severity === 'block'));

  const permitChecked = evaluateGiveawayCompliance(goodCampaign({
    purchaseRequired: true, documents: { prizeProof: true, permitChecked: true }
  }), { nowMs: T0 });
  assert.equal(permitChecked.canLaunch, true);
  assert.ok(permitChecked.checks.some(c => c.code === 'purchase_random_permit_checked' && c.severity === 'warn'));

  const invite = evaluateGiveawayCompliance(goodCampaign({ entryMethod: 'invite' }), { nowMs: T0 });
  assert.ok(invite.checks.some(c => c.code === 'entry_method_forbidden' && c.severity === 'block'));

  const blockedPrize = evaluateGiveawayCompliance(goodCampaign({
    prize: { type: 'item', label: 'แจกบัญชีพรีเมียม', valueThb: 500 }
  }), { nowMs: T0 });
  assert.ok(blockedPrize.checks.some(c => c.code === 'prize_blocked_category'));

  const pdpa = evaluateGiveawayCompliance(goodCampaign({
    pdpa: { collectsPersonalData: true }
  }), { nowMs: T0 });
  assert.ok(pdpa.checks.some(c => c.code === 'pdpa_consent_missing' && c.severity === 'block'));
});

test('compliance: เตือนอายุ/พื้นที่/สุ่มตรวจซ้ำไม่ได้/เอกสาร และร่างเงื่อนไขภาษาไทย', () => {
  const risky = evaluateGiveawayCompliance(goodCampaign({
    minAge: 13,
    regions: ['ประเทศไทย', 'ต่างประเทศ'],
    randomMethod: 'manual',
    prize: { type: 'cash', label: 'เงินรางวัล', valueThb: 5_000, isCash: true },
    organizer: { name: '', contact: '' },
    termsText: '',
    pdpa: { collectsPersonalData: true, purpose: 'จัดส่งรางวัล', consentText: 'ยินยอม', retentionDays: 900 }
  }), { nowMs: T0 });
  const codes = risky.checks.map(c => c.code);
  assert.ok(codes.includes('cash_prize_review'));
  assert.ok(codes.includes('minor_high_value_prize'));
  assert.ok(codes.includes('region_outside_thailand'));
  assert.ok(codes.includes('random_method_not_verifiable'));
  assert.ok(codes.includes('organizer_missing'));
  assert.ok(codes.includes('terms_missing'));
  assert.ok(codes.includes('pdpa_retention_long'));
  assert.equal(risky.requiresManualReview, true);
  assert.ok(risky.score < 100);

  const underage = evaluateGiveawayCompliance(goodCampaign({ minAge: 10 }), { nowMs: T0 });
  assert.ok(underage.checks.some(c => c.code === 'min_age_below_platform' && c.severity === 'block'));

  const terms = buildGiveawayTermsTh(goodCampaign());
  assert.ok(terms.includes('เงื่อนไขกิจกรรม'));
  assert.ok(terms.includes('ไม่ต้องซื้อสินค้าเพื่อเข้าร่วม'));
  assert.ok(terms.includes('ไม่ใช่คำปรึกษากฎหมาย'));
});

test('creatorOsOverview: รวมเทมเพลต สิทธิ์แพ็ก payout ไม่โอนจริง และ compliance checklist', () => {
  const overview = creatorOsOverview({ planId: 'pro' });
  assert.equal(overview.plan.id, 'pro');
  assert.equal(overview.plan.affiliateRateFloorPercent, 7);
  assert.ok(overview.templates.total >= 8);
  assert.equal(overview.payout.transfersRealMoney, false);
  assert.equal(overview.submissionRoom.payoutEligibleNeedsTwoApprovals, true);
  assert.ok(overview.giveawayCompliance.checklist.length >= 6);
  assert.ok(overview.disclaimerTh.includes('ไม่ใช่คำปรึกษากฎหมาย'));
});
