import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bucketAmountThb,
  buildOrderSuccessMessage,
  buildReviewCreditMessage,
  evaluateReviewCredit,
  maskCustomerLabel,
  maskOrderRef,
  sanitizePublicText
} from './socialProof.js';

const BUYER = '922222222222222222';

function deliveredOrder(overrides = {}) {
  return {
    ref: 'MV-SECRET99',
    status: 'delivered',
    title: 'แพ็กเกจ Pro',
    price: 149,
    paidAmount: 149,
    contact: '@private_contact',
    discordUserId: BUYER,
    deliveredItem: 'KEY-PRIVATE-1234',
    receiptSecret: 'receipt-secret-value',
    refundedAt: '',
    ...overrides
  };
}

test('masking helpers hide customer identity and exact amounts', () => {
  assert.equal(maskCustomerLabel({ discordUserId: BUYER }), 'สมาชิก #2222');
  assert.equal(maskCustomerLabel({ displayName: 'สมชาย' }), 'ส***');
  assert.equal(maskCustomerLabel({}), 'ลูกค้าของร้าน');
  assert.equal(bucketAmountThb(50), 'ต่ำกว่า ฿100');
  assert.equal(bucketAmountThb(149), '฿100–299');
  assert.equal(bucketAmountThb(399), '฿300–499');
  assert.equal(bucketAmountThb(5000), '฿1,000 ขึ้นไป');
  assert.equal(bucketAmountThb(0), '');
  assert.equal(maskOrderRef('MV-SECRET99'), '…ET99');
});

test('sanitizePublicText strips mentions, links and markdown tricks', () => {
  const clean = sanitizePublicText('@everyone ดู https://evil.example.com <@922222222222222222> **โปร**');
  assert.ok(!clean.includes('@everyone'));
  assert.ok(!clean.includes('evil.example.com'));
  assert.ok(!clean.includes('922222222222222222'));
  assert.ok(!clean.includes('*'));
});

test('buildOrderSuccessMessage posts only truly paid orders without private data', () => {
  const msg = buildOrderSuccessMessage(deliveredOrder());
  assert.ok(msg);
  assert.ok(msg.text.includes('สมาชิก #2222'));
  assert.ok(msg.text.includes('แพ็กเกจ Pro'));
  assert.ok(msg.text.includes('฿100–299')); // ช่วงราคา ไม่ใช่ยอดจริง 149
  for (const secret of ['@private_contact', BUYER, 'KEY-PRIVATE-1234', 'receipt-secret-value', 'MV-SECRET99', '149']) {
    assert.ok(!msg.text.includes(secret), secret);
    assert.ok(!JSON.stringify(msg.embed).includes(secret), secret);
  }

  for (const status of ['pending_payment', 'pending_review', 'cancelled']) {
    assert.equal(buildOrderSuccessMessage(deliveredOrder({ status })), null, status);
  }
  assert.equal(buildOrderSuccessMessage(deliveredOrder({ refundedAt: '2026-12-21T00:00:00.000Z' })), null);
});

test('evaluateReviewCredit rewards honest verified reviews at any star rating', () => {
  const review = { rating: 3, comment: 'ใช้งานได้ดีแต่ตั้งค่าครั้งแรกยากนิดหน่อย' };
  const ok = evaluateReviewCredit(deliveredOrder(), review);
  assert.equal(ok.eligible, true);
  assert.equal(ok.creditThb, 5);
  assert.equal(ok.payoutType, 'wallet_credit');
  // 1 ดาวก็ได้เครดิตเท่ากัน ไม่บิดเบือนให้รีวิวแต่ด้านบวก
  assert.equal(evaluateReviewCredit(deliveredOrder(), { ...review, rating: 1 }).creditThb, 5);

  assert.equal(evaluateReviewCredit(deliveredOrder({ status: 'pending_payment' }), review).code, 'not_paid');
  assert.equal(evaluateReviewCredit(deliveredOrder(), review, {}, { alreadyRewarded: true }).code, 'already_rewarded');
  assert.equal(evaluateReviewCredit(deliveredOrder(), { rating: 5, comment: 'ดี' }).code, 'comment_too_short');
  assert.equal(evaluateReviewCredit(deliveredOrder(), review, {}, { creditsThisMonth: 4 }).code, 'monthly_cap');
});

test('buildReviewCreditMessage hides identity and discloses the credit', () => {
  const msg = buildReviewCreditMessage(
    deliveredOrder(),
    { rating: 5, comment: 'ส่งไวมาก @everyone https://spam.example.com', authorName: 'สมชาย' },
    { creditThb: 5 }
  );
  assert.ok(msg);
  assert.ok(msg.text.includes('สมาชิก #2222'));
  assert.ok(msg.text.includes('★★★★★'));
  assert.ok(msg.text.includes('เครดิตกระเป๋าเว็บ ฿5'));
  assert.ok(!msg.text.includes('@everyone'));
  assert.ok(!msg.text.includes('spam.example.com'));
  assert.ok(!msg.text.includes(BUYER));
  assert.equal(buildReviewCreditMessage(deliveredOrder({ status: 'pending_payment' }), { rating: 5, comment: 'ดีมากครับผม' }), null);
});
