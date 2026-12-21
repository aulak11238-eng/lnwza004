import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  computeReviewStats,
  createReviewManager,
  evaluateReviewEligibility,
  validateReviewComment,
  summarizeReviewsByProduct,
  summarizeReviewsOverall
} from './reviews.js';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.parse('2026-12-21T10:00:00+07:00');
const BUYER = '111111111111111111';
const OTHER = '222222222222222222';
const OWNER = '999999999999999999';

function freshManager(options = {}) {
  return createReviewManager(new DatabaseSync(':memory:'), options);
}

function deliveredOrder(overrides = {}) {
  return {
    ref: 'MVV-ORDER-1001',
    productId: 'studio_card_set',
    title: 'เซ็ตการ์ดประกาศ 6 ห้อง',
    status: 'delivered',
    price: 69,
    paidAmount: 69,
    discordUserId: BUYER,
    contact: 'buyer-contact',
    ...overrides
  };
}

const GOOD_COMMENT = 'ส่งงานไวมาก การ์ดสวยตรงปก แก้ไขรอบแรกให้เรียบร้อยครับ';

test('รีวิวได้เฉพาะออเดอร์ที่ส่งของแล้วเท่านั้น (paid อย่างเดียวยังไม่ได้)', () => {
  const reviews = freshManager();
  for (const status of ['pending_payment', 'pending_review', 'paid', 'cancelled']) {
    assert.throws(
      () => reviews.createReview({
        order: deliveredOrder({ ref: `MVV-${status}`, status }),
        actorDiscordUserId: BUYER, rating: 5, comment: GOOD_COMMENT, nowMs: T0
      }),
      err => err.code === 'not_delivered',
      status
    );
  }
  assert.throws(
    () => reviews.createReview({
      order: deliveredOrder({ refundedAt: '2026-12-21T11:00:00+07:00' }),
      actorDiscordUserId: BUYER, rating: 5, comment: GOOD_COMMENT, nowMs: T0
    }),
    err => err.code === 'order_refunded'
  );
  const ok = reviews.createReview({
    order: deliveredOrder(), actorDiscordUserId: BUYER, rating: 5, comment: GOOD_COMMENT, nowMs: T0
  });
  assert.equal(ok.review.rating, 5);
  assert.equal(ok.review.verifiedPurchase, true);
});

test('หนึ่งออเดอร์หนึ่งรีวิว และเฉพาะผู้ซื้อ (หรือยืนยันใบเสร็จ) เท่านั้น', () => {
  const reviews = freshManager();
  reviews.createReview({ order: deliveredOrder(), actorDiscordUserId: BUYER, rating: 4, comment: GOOD_COMMENT, nowMs: T0 });
  assert.throws(
    () => reviews.createReview({
      order: deliveredOrder(), actorDiscordUserId: BUYER, rating: 5,
      comment: 'ขอแก้เป็นห้าดาวเลยครับ งานดีจริง', nowMs: T0 + DAY
    }),
    err => err.code === 'duplicate_review'
  );
  assert.throws(
    () => reviews.createReview({
      order: deliveredOrder({ ref: 'MVV-ORDER-1002' }), actorDiscordUserId: OTHER,
      rating: 5, comment: GOOD_COMMENT, nowMs: T0
    }),
    err => err.code === 'not_buyer'
  );
  // แขกที่ยืนยันรหัสใบเสร็จแล้วรีวิวได้ แต่เครดิตเข้าบัญชีผู้ซื้อในออเดอร์
  const guest = reviews.createReview({
    order: deliveredOrder({ ref: 'MVV-ORDER-1003' }), receiptVerified: true,
    rating: 5, comment: 'ได้รับของครบตามที่สั่ง บริการดีมากครับ', nowMs: T0
  });
  assert.equal(guest.credit.eligible, true);
});

test('กันรีวิวตัวเอง: เจ้าของร้านและตัวแทนที่ได้ค่าคอมฯ จากออเดอร์นั้น', () => {
  const reviews = freshManager({ ownerDiscordIds: [OWNER] });
  assert.throws(
    () => reviews.createReview({
      order: deliveredOrder({ discordUserId: OWNER }), actorDiscordUserId: OWNER,
      rating: 5, comment: GOOD_COMMENT, nowMs: T0
    }),
    err => err.code === 'self_review'
  );
  const eligibility = evaluateReviewEligibility(
    deliveredOrder({ referrerDiscordId: OTHER }),
    { actorDiscordUserId: OTHER, receiptVerified: true }
  );
  assert.equal(eligibility.eligible, false);
  assert.equal(eligibility.code, 'self_review');
});

test('ตรวจดาวและข้อความ: ดาวต้องเต็ม 1-5, กันลิงก์/ตัวซ้ำรัว/คำซ้ำ/ก๊อปข้อความเดิม', () => {
  const reviews = freshManager();
  for (const rating of [0, 6, 3.5, 'ห้า']) {
    assert.throws(
      () => reviews.createReview({ order: deliveredOrder(), actorDiscordUserId: BUYER, rating, comment: GOOD_COMMENT, nowMs: T0 }),
      err => err.code === 'invalid_rating',
      String(rating)
    );
  }
  assert.throws(() => validateReviewComment('ดีมาก https://example.com/spam'), err => err.code === 'spam_link');
  assert.throws(() => validateReviewComment('ดีีีีีีีีีีีีีีีีีีี'), err => err.code === 'spam_repeat');
  assert.throws(() => validateReviewComment('ดี ดี ดี ดี ดี ดี ดี'), err => err.code === 'spam_repeat');
  assert.throws(() => validateReviewComment('ดี'), err => err.code === 'comment_too_short');
  // mention / markdown ถูกตัดทิ้งก่อนโชว์สาธารณะ
  assert.equal(validateReviewComment('<@123456789012345678> งานดีมากครับ **แนะนำ**'), 'งานดีมากครับ แนะนำ');

  reviews.createReview({ order: deliveredOrder(), actorDiscordUserId: BUYER, rating: 5, comment: GOOD_COMMENT, nowMs: T0 });
  assert.throws(
    () => reviews.createReview({
      order: deliveredOrder({ ref: 'MVV-ORDER-1004' }), actorDiscordUserId: BUYER,
      rating: 5, comment: GOOD_COMMENT, nowMs: T0 + DAY
    }),
    err => err.code === 'duplicate_comment'
  );
});

test('เครดิตรีวิวให้ครั้งเดียวต่อออเดอร์ จ่ายจริงผ่าน payoutFn และจ่ายซ้ำไม่ได้', () => {
  const reviews = freshManager();
  const { credit } = reviews.createReview({
    order: deliveredOrder(), actorDiscordUserId: BUYER, rating: 2,
    comment: 'ของใช้ได้แต่ส่งช้ากว่าที่แจ้งไว้หนึ่งวันครับ', nowMs: T0
  });
  // ดาวต่ำก็ได้เครดิตเท่ากัน ไม่บิดเบือนให้รีวิวเกินจริง
  assert.equal(credit.eligible, true);
  assert.equal(credit.amountThb, 5);
  assert.equal(credit.status, 'pending');

  const payouts = [];
  const granted = reviews.grantReviewCredit('MVV-ORDER-1001', p => payouts.push(p), T0 + DAY);
  assert.equal(granted.granted, true);
  assert.deepEqual(payouts, [{ discordUserId: BUYER, amountThb: 5, orderRef: 'MVV-ORDER-1001' }]);
  const again = reviews.grantReviewCredit('MVV-ORDER-1001', p => payouts.push(p), T0 + DAY);
  assert.equal(again.granted, false);
  assert.equal(again.code, 'already_paid');
  assert.equal(payouts.length, 1);
});

test('จ่ายเครดิตพลาดกลางทาง: สถานะกลับเป็น pending ลองใหม่ได้ ไม่หายไม่ซ้ำ', () => {
  const reviews = freshManager();
  reviews.createReview({ order: deliveredOrder(), actorDiscordUserId: BUYER, rating: 5, comment: GOOD_COMMENT, nowMs: T0 });
  assert.throws(
    () => reviews.grantReviewCredit('MVV-ORDER-1001', () => { throw new Error('wallet down'); }, T0),
    /wallet down/
  );
  let paid = 0;
  const retry = reviews.grantReviewCredit('MVV-ORDER-1001', () => { paid += 1; }, T0);
  assert.equal(retry.granted, true);
  assert.equal(paid, 1);
  assert.equal(reviews.grantReviewCredit('MVV-ไม่มีเครดิต', () => {}, T0).code, 'no_credit');
});

test('เครดิตมีเพดานรายเดือนและข้อความสั้นเกินไม่ได้เครดิต (แต่รีวิวยังลงได้)', () => {
  const reviews = freshManager({ creditConfig: { maxCreditsPerMonth: 2 } });
  const comments = [
    'ออเดอร์แรกส่งไว งานเรียบร้อยดีมากครับ',
    'ออเดอร์ที่สองก็ยังประทับใจเหมือนเดิมครับ',
    'ออเดอร์ที่สามคุณภาพคงที่ แนะนำเลยครับ'
  ];
  const results = comments.map((comment, i) => reviews.createReview({
    order: deliveredOrder({ ref: `MVV-CAP-${i}` }), actorDiscordUserId: BUYER,
    rating: 5, comment, nowMs: T0 + i * DAY
  }));
  assert.equal(results[0].credit.eligible, true);
  assert.equal(results[1].credit.eligible, true);
  assert.equal(results[2].credit.eligible, false);
  assert.equal(results[2].credit.code, 'monthly_cap');

  const short = freshManager().createReview({
    order: deliveredOrder(), actorDiscordUserId: BUYER, rating: 5, comment: 'ดีมาก', nowMs: T0
  });
  assert.equal(short.credit.eligible, false);
  assert.equal(short.credit.code, 'comment_too_short');
});

test('แก้ไขรีวิวได้จำกัด: เจ้าของเท่านั้น ภายใน 7 วัน สูงสุด 2 ครั้ง เครดิตไม่ซ้ำ', () => {
  const reviews = freshManager();
  const order = deliveredOrder();
  reviews.createReview({ order, actorDiscordUserId: BUYER, rating: 3, comment: GOOD_COMMENT, nowMs: T0 });
  reviews.grantReviewCredit(order.ref, () => {}, T0);

  assert.throws(
    () => reviews.editReview({ order, actorDiscordUserId: OTHER, rating: 5, nowMs: T0 + DAY }),
    err => err.code === 'not_author'
  );
  const edited = reviews.editReview({
    order, actorDiscordUserId: BUYER, rating: 5,
    comment: 'อัปเดตหลังใช้งานจริงหนึ่งสัปดาห์ ดีกว่าที่คิดครับ', nowMs: T0 + 2 * DAY
  });
  assert.equal(edited.review.rating, 5);
  assert.equal(edited.review.edited, true);
  assert.equal(edited.credit.code, 'already_rewarded');
  reviews.editReview({ order, actorDiscordUserId: BUYER, rating: 4, nowMs: T0 + 3 * DAY });
  assert.throws(
    () => reviews.editReview({ order, actorDiscordUserId: BUYER, rating: 5, nowMs: T0 + 4 * DAY }),
    err => err.code === 'edit_limit'
  );

  const reviews2 = freshManager();
  reviews2.createReview({ order, actorDiscordUserId: BUYER, rating: 5, comment: GOOD_COMMENT, nowMs: T0 });
  assert.throws(
    () => reviews2.editReview({ order, actorDiscordUserId: BUYER, rating: 1, nowMs: T0 + 8 * DAY }),
    err => err.code === 'edit_window_closed'
  );
});

test('ข้อมูลสาธารณะซ่อนลูกค้า: ไม่มี discord id / contact / เลขออเดอร์เต็ม', () => {
  const reviews = freshManager();
  reviews.createReview({
    order: deliveredOrder(), actorDiscordUserId: BUYER, authorName: 'ชื่อจริงลูกค้า',
    rating: 5, comment: GOOD_COMMENT, nowMs: T0
  });
  const [pub] = reviews.listPublicReviews();
  assert.equal(pub.authorLabel, `สมาชิก #${BUYER.slice(-4)}`);
  assert.equal(pub.orderRefMasked, '…1001');
  const serialized = JSON.stringify(pub);
  assert.ok(!serialized.includes(BUYER));
  assert.ok(!serialized.includes('buyer-contact'));
  assert.ok(!serialized.includes('MVV-ORDER-1001'));
  assert.ok(!serialized.includes('ชื่อจริงลูกค้า'));
});

test('สถิติไม่บิดเบือน: เฉลี่ยรวมดาวต่ำ ไม่มีรีวิว = null รีวิวที่ซ่อนไม่นับ', () => {
  assert.deepEqual(computeReviewStats([]), {
    totalReviews: 0,
    averageRating: null,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    percentRecommend: null,
    bayesianScore: 3.5
  });
  const stats = computeReviewStats([5, 5, 1, 4]);
  assert.equal(stats.averageRating, 3.8);
  assert.equal(stats.distribution[1], 1);
  assert.equal(stats.percentRecommend, 75);

  const reviews = freshManager();
  reviews.createReview({ order: deliveredOrder(), actorDiscordUserId: BUYER, rating: 1, comment: 'ไม่ประทับใจเลยครับ ส่งช้ามากจริงๆ', nowMs: T0 });
  reviews.createReview({
    order: deliveredOrder({ ref: 'MVV-ORDER-1005', productId: 'server_pro_bundle' }),
    actorDiscordUserId: BUYER, rating: 5, comment: 'เซ็ตเซิร์ฟให้ครบ จบงานไวมากครับ', nowMs: T0
  });
  assert.equal(reviews.getReviewStats().averageRating, 3);
  assert.equal(reviews.getReviewStats({ productId: 'studio_card_set' }).averageRating, 1);
  reviews.setReviewVisibility('MVV-ORDER-1001', false);
  assert.equal(reviews.getReviewStats().totalReviews, 1);
  assert.equal(reviews.listPublicReviews().length, 1);
  reviews.setReviewVisibility('MVV-ORDER-1001', true);
  assert.equal(reviews.getReviewStats().totalReviews, 2);
});

test('เข้ากับตาราง store_reviews เดิม: รีวิวเก่าจาก createVerifiedReview ยังอ่าน/นับได้', () => {
  const db = new DatabaseSync(':memory:');
  // schema เดิมจาก lib/db.js เป๊ะ ๆ ไม่มีคอลัมน์ใหม่
  db.exec(`
    CREATE TABLE store_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_ref TEXT NOT NULL UNIQUE,
      author_name TEXT NOT NULL,
      product_title TEXT NOT NULL,
      rating INTEGER NOT NULL DEFAULT 5,
      comment TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    INSERT INTO store_reviews (order_ref, author_name, product_title, rating, comment, created_at)
    VALUES ('MVV-OLD-1', 'ลูกค้าเก่า', 'สินค้าเดิม', 4, 'รีวิวจากระบบเดิมครับ', '2026-12-01T00:00:00.000Z');
  `);
  const reviews = createReviewManager(db);
  const stats = reviews.getReviewStats();
  assert.equal(stats.totalReviews, 1);
  assert.equal(stats.averageRating, 4);
  const [pub] = reviews.listPublicReviews();
  assert.equal(pub.authorLabel, 'ล***');
  // รีวิวใหม่ลงตารางเดียวกันได้
  reviews.createReview({ order: deliveredOrder(), actorDiscordUserId: BUYER, rating: 5, comment: GOOD_COMMENT, nowMs: T0 });
  assert.equal(reviews.getReviewStats().totalReviews, 2);
});

test('summarizeReviewsByProduct: สรุปสั้นแยกตามสินค้า รวมดาวต่ำ ไม่เปิดตัวตนลูกค้า', () => {
  const reviews = [
    { productId: 'a', productTitle: 'สินค้า A', rating: 5, comment: 'ดีมากครับ', authorLabel: 'ลูกค้า ก***', createdAt: '2026-12-20T00:00:00Z', status: 'visible' },
    { productId: 'a', productTitle: 'สินค้า A', rating: 1, comment: 'ช้าไปหน่อย', authorName: 'ชื่อเต็มลูกค้า', discord_user_id: BUYER, order_ref: 'MV-SECRET', createdAt: '2026-12-21T00:00:00Z', status: 'visible' },
    { productId: 'b', productTitle: 'สินค้า B', rating: 4, comment: 'ใช้ดี', authorLabel: 'ลูกค้า ข***', createdAt: '2026-12-19T00:00:00Z', status: 'visible' },
    { productId: 'b', productTitle: 'สินค้า B', rating: 5, comment: 'ซ่อนอยู่', status: 'hidden' },
    { productId: 'b', productTitle: 'สินค้า B', rating: 9, comment: 'คะแนนเพี้ยน' }
  ];
  const summaries = summarizeReviewsByProduct(reviews);
  assert.equal(summaries.length, 2);
  const a = summaries.find(x => x.productId === 'a');
  assert.equal(a.totalReviews, 2);
  assert.equal(a.averageRating, 3); // (5+1)/2 รวมดาวต่ำตามจริง
  assert.match(a.labelTh, /⭐ 3 จาก 2 รีวิว/);
  assert.equal(a.latest[0].comment, 'ช้าไปหน่อย');
  const text = JSON.stringify(summaries);
  assert.equal(text.includes(BUYER), false);
  assert.equal(text.includes('MV-SECRET'), false);
  assert.equal(text.includes('ชื่อเต็มลูกค้า'), false);

  const overall = summarizeReviewsOverall(reviews);
  assert.equal(overall.totalReviews, 3);
  assert.equal(summarizeReviewsOverall([]).averageRating, null);
  assert.match(summarizeReviewsOverall([]).labelTh, /ยังไม่มีรีวิว/);
});
