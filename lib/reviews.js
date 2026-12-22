// รีวิวผู้ซื้อจริง + เครดิตรีวิว (ต่อยอด store_reviews เดิมใน lib/db.js / lib/store.js)
//
// ของเดิมที่มีอยู่แล้ว (ไม่ทำซ้ำ ไม่แก้พฤติกรรมเดิม):
// - lib/store.js createVerifiedReview / listStoreReviews: รีวิวออเดอร์ paid|delivered,
//   หนึ่งออเดอร์หนึ่งรีวิว (order_ref UNIQUE) แต่ยังไม่มีเครดิต แก้ไขไม่ได้ และโชว์ authorName/orderRef เต็ม
// - lib/socialProof.js evaluateReviewCredit / maskCustomerLabel / sanitizePublicText:
//   ตรรกะเครดิตและการซ่อนชื่อแบบ pure — โมดูลนี้เรียกใช้ ไม่เขียนซ้ำ
// โมดูลนี้เติมชั้นที่ขาด: บังคับ "ส่งของแล้วเท่านั้น" (delivered), กันรีวิวตัวเอง/ซ้ำ/สแปม,
// แก้ไขได้จำกัด, เครดิตกระเป๋าเว็บให้ครั้งเดียวต่อออเดอร์, ข้อมูลสาธารณะซ่อนลูกค้า,
// และสถิติคะแนนที่ไม่บิดเบือน (เฉลี่ยจากรีวิวที่เห็นทั้งหมด รวมดาวต่ำ ไม่ตัดทิ้ง)
//
// ตาราง: ใช้ store_reviews เดิม + เพิ่มคอลัมน์แบบ ensureColumn เหมือน lib/db.js
// (discord_user_id, product_id, status, edit_count, updated_at) และตารางแยก
// review_credit_ledger สำหรับกันจ่ายเครดิตซ้ำ — ไม่แตะ web_orders / wallet เอง
// การจ่ายเงินจริง ตัวประสานงานหลัก ทำผ่าน grantReviewCredit(orderRef, payoutFn) โดย payoutFn
// คือจุดที่เรียก adjustBotBalance + recordWalletTransaction(kind='review_credit') ของเดิม

import {
  evaluateReviewCredit,
  maskCustomerLabel,
  maskOrderRef,
  sanitizePublicText,
  sanitizeReviewCreditConfig
} from './socialProof.js';
import { bangkokDayKey } from './freeLibrary.js';
import { isSimulatedOrder } from './simulatedOrder.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DISCORD_ID_RE = /^\d{15,22}$/;

export const REVIEW_RULES = Object.freeze({
  minCommentLength: 4, // ตรงกับ createVerifiedReview เดิม
  maxCommentLength: 400,
  editWindowDays: 7,
  maxEdits: 2,
  maxReviewsPerDay: 5 // ต่อผู้ใช้ กันสแปมรีวิวหลายออเดอร์รวดเดียว
});

function reviewError(code, messageTh) {
  const err = new Error(messageTh);
  err.code = code;
  return err;
}

function cleanRating(rating) {
  const n = Number(rating);
  if (!Number.isInteger(n) || n < 1 || n > 5) {
    throw reviewError('invalid_rating', 'คะแนนรีวิวต้องเป็นจำนวนเต็ม 1–5 ดาว');
  }
  return n;
}

/** ตรวจข้อความรีวิว: สั้น/ยาวเกิน ลิงก์สแปม ตัวอักษรซ้ำรัว คำซ้ำรัว — คืนข้อความสะอาดสำหรับโชว์สาธารณะ */
export function validateReviewComment(rawComment) {
  const raw = String(rawComment || '');
  if (/https?:\/\/|www\./i.test(raw)) {
    throw reviewError('spam_link', 'รีวิวใส่ลิงก์ไม่ได้ครับ เขียนจากที่ใช้จริงได้เลย');
  }
  const comment = sanitizePublicText(raw, REVIEW_RULES.maxCommentLength);
  if (comment.length < REVIEW_RULES.minCommentLength) {
    throw reviewError('comment_too_short', `เขียนรีวิวอย่างน้อย ${REVIEW_RULES.minCommentLength} ตัวอักษรหน่อย`);
  }
  if (/(.)\1{9,}/u.test(comment.replace(/\s/g, ''))) {
    throw reviewError('spam_repeat', 'รีวิวดูเหมือนสแปม เขียนจากที่เจอจริงหน่อย');
  }
  const tokens = comment.split(/\s+/).filter(Boolean);
  if (tokens.length >= 6 && new Set(tokens).size <= 2) {
    throw reviewError('spam_repeat', 'รีวิวดูเหมือนสแปม เขียนจากที่เจอจริงหน่อย');
  }
  return comment;
}

function isDeliveredOrder(order) {
  return Boolean(order) && !order.refundedAt && String(order.status || '').trim().toLowerCase() === 'delivered';
}

function buyerIdOf(order) {
  return String(order?.giftDiscordId || order?.discordUserId || '').trim();
}

/**
 * ประเมินว่ารีวิวออเดอร์นี้ได้ไหม (pure — ใช้โชว์ปุ่ม/ข้อความใน UI ก่อนส่งจริง)
 * ctx: { actorDiscordUserId, receiptVerified, alreadyReviewed, ownerDiscordIds }
 * receiptVerified = ตัวประสานงานหลัก ตรวจ receiptSecret กับออเดอร์แล้ว (store เดิมมี safeMatchSecret)
 */
export function evaluateReviewEligibility(order, ctx = {}) {
  const deny = (code, reasonTh) => ({ eligible: false, code, reasonTh });
  if (!order || !String(order.ref || '').trim()) return deny('missing_order', 'ไม่พบออเดอร์นี้');
  if (order.refundedAt) return deny('order_refunded', 'ออเดอร์ที่คืนเงินแล้วรีวิวไม่ได้');
  // ใบจำลองไม่ใช่ผู้ซื้อจริง รีวิวสาธารณะต้องมาจากเงินจริงเท่านั้น
  if (isSimulatedOrder(order)) return deny('simulated_order', 'ออเดอร์จำลองรีวิวไม่ได้ รีวิวรับเฉพาะออเดอร์ที่จ่ายเงินจริง');
  if (!isDeliveredOrder(order)) {
    return deny('not_delivered', 'รีวิวได้เมื่อร้านส่งของแล้วเท่านั้น');
  }
  const actorId = String(ctx.actorDiscordUserId || '').trim();
  const buyerId = buyerIdOf(order);
  const owners = new Set((ctx.ownerDiscordIds || []).map(String));
  if (actorId && owners.has(actorId)) return deny('self_review', 'เจ้าของร้านรีวิวสินค้าตัวเองไม่ได้');
  const isBuyer = Boolean(actorId && buyerId && actorId === buyerId);
  if (!isBuyer && !ctx.receiptVerified) {
    return deny('not_buyer', 'รีวิวได้เฉพาะผู้ซื้อออเดอร์นี้ (ล็อกอินบัญชีที่สั่งซื้อหรือยืนยันรหัสใบเสร็จ)');
  }
  // ตัวแทนที่ได้ค่าคอมฯ จากออเดอร์นี้รีวิวเอง = ผลประโยชน์ทับซ้อน
  if (actorId && order.referrerDiscordId && actorId === String(order.referrerDiscordId) && !isBuyer) {
    return deny('self_review', 'ตัวแทนที่แนะนำออเดอร์นี้รีวิวแทนผู้ซื้อไม่ได้');
  }
  if (ctx.alreadyReviewed) return deny('duplicate_review', 'ออเดอร์นี้ส่งรีวิวไปแล้ว แก้ไขรีวิวเดิมได้ภายใน 7 วัน');
  return { eligible: true, code: 'ok', reasonTh: '' };
}

/**
 * สถิติคะแนนแบบไม่บิดเบือน (pure): เฉลี่ยจริงจากรีวิวที่เห็นทั้งหมด รวมดาวต่ำ
 * ไม่มีรีวิว = averageRating null (ไม่ใช่ 0 หรือ 5) และโชว์จำนวนควบคู่เสมอ
 * bayesianScore ใช้จัดอันดับสินค้าเท่านั้น (กันสินค้ารีวิวเดียว 5 ดาวแซงสินค้ารีวิวเยอะ)
 * ไม่ใช่ตัวเลขที่โชว์เป็นคะแนนเฉลี่ย
 */
export function computeReviewStats(ratings) {
  const list = (Array.isArray(ratings) ? ratings : [])
    .map(Number)
    .filter(n => Number.isInteger(n) && n >= 1 && n <= 5);
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of list) distribution[r] += 1;
  const count = list.length;
  const sum = list.reduce((a, b) => a + b, 0);
  const priorMean = 3.5;
  const priorWeight = 5;
  return {
    totalReviews: count,
    averageRating: count ? Math.round((sum / count) * 10) / 10 : null,
    distribution,
    percentRecommend: count ? Math.round(((distribution[4] + distribution[5]) / count) * 100) : null,
    bayesianScore: Math.round(((sum + priorMean * priorWeight) / (count + priorWeight)) * 100) / 100
  };
}

/** รูปแบบสาธารณะของรีวิวหนึ่งชิ้น — ไม่มี discord id / contact / เลขออเดอร์เต็มเด็ดขาด */
export function toPublicReview(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    authorLabel: maskCustomerLabel({
      displayName: row.author_name || '',
      discordUserId: row.discord_user_id || ''
    }),
    productId: String(row.product_id || ''),
    productTitle: sanitizePublicText(row.product_title || 'สินค้าในร้าน', 80) || 'สินค้าในร้าน',
    rating: Number(row.rating),
    comment: sanitizePublicText(row.comment, REVIEW_RULES.maxCommentLength),
    verifiedPurchase: true,
    edited: Number(row.edit_count || 0) > 0,
    orderRefMasked: maskOrderRef(row.order_ref),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at || row.created_at)
  };
}

export function createReviewManager(db, options = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createReviewManager ต้องได้รับ db (node:sqlite)');
  const creditConfig = sanitizeReviewCreditConfig(options.creditConfig || {});
  const ownerDiscordIds = (options.ownerDiscordIds || []).map(String);

  // สร้างตารางให้ตรง schema เดิมถ้ายังไม่มี (prod มีจาก lib/db.js อยู่แล้ว) แล้วเติมคอลัมน์ที่ขาด
  db.exec(`
    CREATE TABLE IF NOT EXISTS store_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_ref TEXT NOT NULL UNIQUE,
      author_name TEXT NOT NULL,
      product_title TEXT NOT NULL,
      rating INTEGER NOT NULL DEFAULT 5,
      comment TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS review_credit_ledger (
      order_ref TEXT PRIMARY KEY,
      discord_user_id TEXT NOT NULL,
      amount_thb REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      paid_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_review_credit_user ON review_credit_ledger(discord_user_id, created_at);
  `);
  const cols = db.prepare('PRAGMA table_info(store_reviews)').all().map(c => c.name);
  const ensure = (column, definition) => {
    if (!cols.includes(column)) db.exec(`ALTER TABLE store_reviews ADD COLUMN ${column} ${definition};`);
  };
  ensure('discord_user_id', "TEXT NOT NULL DEFAULT ''");
  ensure('product_id', "TEXT NOT NULL DEFAULT ''");
  ensure('status', "TEXT NOT NULL DEFAULT 'visible'");
  ensure('edit_count', 'INTEGER NOT NULL DEFAULT 0');
  ensure('updated_at', "TEXT NOT NULL DEFAULT ''");
  db.exec('CREATE INDEX IF NOT EXISTS idx_store_reviews_product ON store_reviews(product_id, status, created_at)');

  function rowByOrder(orderRef) {
    return db.prepare('SELECT * FROM store_reviews WHERE order_ref = ?').get(String(orderRef || '').trim()) || null;
  }

  function creditsThisMonth(discordUserId, nowMs) {
    const monthStart = `${bangkokDayKey(nowMs).slice(0, 7)}-01T00:00:00+07:00`;
    const row = db
      .prepare('SELECT COUNT(*) AS cnt FROM review_credit_ledger WHERE discord_user_id = ? AND created_at >= ?')
      .get(String(discordUserId), new Date(monthStart).toISOString());
    return Number(row?.cnt || 0);
  }

  function reviewsToday(discordUserId, nowMs) {
    const dayStart = new Date(`${bangkokDayKey(nowMs)}T00:00:00+07:00`).toISOString();
    const row = db
      .prepare('SELECT COUNT(*) AS cnt FROM store_reviews WHERE discord_user_id = ? AND created_at >= ?')
      .get(String(discordUserId), dayStart);
    return Number(row?.cnt || 0);
  }

  /**
   * ประเมิน + จองเครดิตรีวิว (ครั้งเดียวต่อออเดอร์) — ไม่จ่ายเงินเอง
   * คืน { eligible, code, amountThb, status: 'pending'|'paid'|'none' }
   * ตัวประสานงานหลัก จ่ายจริงผ่าน grantReviewCredit(orderRef, payoutFn)
   * เครดิตเท่ากันทุกดาว (evaluateReviewCredit เดิม) จึงไม่จูงใจให้รีวิวเกินจริง
   */
  function reserveReviewCredit(order, review, discordUserId, nowMs) {
    const uid = String(discordUserId || '').trim();
    if (!DISCORD_ID_RE.test(uid)) {
      return { eligible: false, code: 'missing_user', amountThb: 0, status: 'none' };
    }
    const existing = db.prepare('SELECT * FROM review_credit_ledger WHERE order_ref = ?').get(String(order.ref));
    if (existing) {
      return { eligible: false, code: 'already_rewarded', amountThb: Number(existing.amount_thb || 0), status: String(existing.status) };
    }
    const evaluation = evaluateReviewCredit(order, review, creditConfig, {
      alreadyRewarded: false,
      creditsThisMonth: creditsThisMonth(uid, nowMs)
    });
    if (!evaluation.eligible) return { eligible: false, code: evaluation.code, amountThb: 0, status: 'none' };
    const info = db
      .prepare(
        `INSERT OR IGNORE INTO review_credit_ledger (order_ref, discord_user_id, amount_thb, status, created_at)
         VALUES (?, ?, ?, 'pending', ?)`
      )
      .run(String(order.ref), uid, evaluation.creditThb, new Date(nowMs).toISOString());
    if (info.changes === 0) return { eligible: false, code: 'already_rewarded', amountThb: 0, status: 'pending' };
    return { eligible: true, code: 'ok', amountThb: evaluation.creditThb, status: 'pending' };
  }

  /**
   * สร้างรีวิวจากออเดอร์ที่ส่งของแล้ว
   * input: { order, actorDiscordUserId, receiptVerified, authorName, rating, comment, nowMs }
   * คืน { review (สาธารณะ), credit }
   */
  function createReview({ order, actorDiscordUserId = '', receiptVerified = false, authorName = '', rating, comment, nowMs = Date.now() } = {}) {
    const cleanRatingValue = cleanRating(rating);
    const cleanComment = validateReviewComment(comment);
    const existing = order?.ref ? rowByOrder(order.ref) : null;
    const eligibility = evaluateReviewEligibility(order, {
      actorDiscordUserId,
      receiptVerified,
      alreadyReviewed: Boolean(existing),
      ownerDiscordIds
    });
    if (!eligibility.eligible) throw reviewError(eligibility.code, eligibility.reasonTh);

    const buyerId = buyerIdOf(order);
    const authorId = DISCORD_ID_RE.test(String(actorDiscordUserId || '').trim())
      ? String(actorDiscordUserId).trim()
      : buyerId;
    if (authorId && reviewsToday(authorId, nowMs) >= REVIEW_RULES.maxReviewsPerDay) {
      throw reviewError('rate_limited', 'ส่งรีวิวครบโควตาวันนี้แล้ว พรุ่งนี้ค่อยรีวิวต่อนะครับ');
    }
    // กันก๊อปข้อความเดิมเป๊ะไปรีวิวออเดอร์อื่น (ปั้มเครดิต)
    if (authorId) {
      const dup = db
        .prepare('SELECT id FROM store_reviews WHERE discord_user_id = ? AND comment = ? LIMIT 1')
        .get(authorId, cleanComment);
      if (dup) throw reviewError('duplicate_comment', 'ข้อความนี้เคยใช้รีวิวไปแล้ว เขียนจากออเดอร์นี้ได้เลย');
    }

    const nowIso = new Date(nowMs).toISOString();
    const cleanAuthor = sanitizePublicText(authorName, 60);
    let row;
    db.exec('BEGIN IMMEDIATE');
    try {
      const info = db
        .prepare(
          `INSERT INTO store_reviews
             (order_ref, author_name, product_title, rating, comment, created_at, discord_user_id, product_id, status, edit_count, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'visible', 0, ?)`
        )
        .run(
          String(order.ref),
          cleanAuthor,
          sanitizePublicText(order.title || 'สินค้าในร้าน', 120) || 'สินค้าในร้าน',
          cleanRatingValue,
          cleanComment,
          nowIso,
          authorId || '',
          String(order.productId || '').slice(0, 80),
          nowIso
        );
      row = db.prepare('SELECT * FROM store_reviews WHERE id = ?').get(Number(info.lastInsertRowid));
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      if (String(err?.message || '').includes('UNIQUE')) {
        throw reviewError('duplicate_review', 'ออเดอร์นี้ส่งรีวิวไปแล้ว แก้ไขรีวิวเดิมได้ภายใน 7 วัน');
      }
      throw err;
    }

    const credit = reserveReviewCredit(
      order,
      { rating: cleanRatingValue, comment: cleanComment },
      authorId,
      nowMs
    );
    return { review: toPublicReview(row), credit };
  }

  /**
   * แก้ไขรีวิวของตัวเอง: ภายใน 7 วัน สูงสุด 2 ครั้ง เฉพาะเจ้าของรีวิว
   * แก้แล้วไม่เกิดเครดิตรอบสอง — ถ้าเดิมยังไม่เคยได้เครดิต (เช่นข้อความสั้นไป) และแก้จนเข้าเกณฑ์
   * จะจองเครดิตให้ครั้งเดียวตามกติกาเดิม
   */
  function editReview({ order, actorDiscordUserId = '', rating, comment, nowMs = Date.now() } = {}) {
    const row = order?.ref ? rowByOrder(order.ref) : null;
    if (!row) throw reviewError('review_not_found', 'ไม่พบรีวิวของออเดอร์นี้');
    if (row.status === 'hidden') throw reviewError('review_hidden', 'รีวิวนี้ถูกซ่อนโดยผู้ดูแล แก้ไขไม่ได้');
    const actorId = String(actorDiscordUserId || '').trim();
    if (!actorId || actorId !== String(row.discord_user_id || '')) {
      throw reviewError('not_author', 'แก้ไขได้เฉพาะรีวิวของตัวเองเท่านั้น');
    }
    if (Number(row.edit_count || 0) >= REVIEW_RULES.maxEdits) {
      throw reviewError('edit_limit', `แก้ไขรีวิวได้สูงสุด ${REVIEW_RULES.maxEdits} ครั้ง`);
    }
    if (nowMs - Date.parse(row.created_at) > REVIEW_RULES.editWindowDays * DAY_MS) {
      throw reviewError('edit_window_closed', `แก้ไขรีวิวได้ภายใน ${REVIEW_RULES.editWindowDays} วันหลังส่งรีวิว`);
    }
    const nextRating = rating === undefined ? Number(row.rating) : cleanRating(rating);
    const nextComment = comment === undefined ? String(row.comment) : validateReviewComment(comment);
    const nowIso = new Date(nowMs).toISOString();
    db.prepare('UPDATE store_reviews SET rating = ?, comment = ?, edit_count = edit_count + 1, updated_at = ? WHERE id = ?')
      .run(nextRating, nextComment, nowIso, row.id);
    const updated = db.prepare('SELECT * FROM store_reviews WHERE id = ?').get(row.id);
    const credit = reserveReviewCredit(order, { rating: nextRating, comment: nextComment }, actorId, nowMs);
    return { review: toPublicReview(updated), credit };
  }

  /**
   * จ่ายเครดิตที่จองไว้จริง — กันจ่ายซ้ำแบบ atomic: ชิงสิทธิ์ pending -> paid ก่อน
   * payoutFn({ discordUserId, amountThb, orderRef }) คือจุดจ่ายเข้ากระเป๋าเว็บของ ตัวประสานงานหลัก
   * ถ้า payoutFn โยน error จะคืนสถานะเป็น pending ให้ลองใหม่ได้ ไม่หายและไม่จ่ายซ้ำ
   */
  function grantReviewCredit(orderRef, payoutFn, nowMs = Date.now()) {
    const ref = String(orderRef || '').trim();
    const ledger = db.prepare('SELECT * FROM review_credit_ledger WHERE order_ref = ?').get(ref);
    if (!ledger) return { granted: false, code: 'no_credit', amountThb: 0 };
    if (ledger.status === 'paid') return { granted: false, code: 'already_paid', amountThb: Number(ledger.amount_thb || 0) };
    const claim = db
      .prepare("UPDATE review_credit_ledger SET status = 'paid', paid_at = ? WHERE order_ref = ? AND status = 'pending'")
      .run(new Date(nowMs).toISOString(), ref);
    if (claim.changes === 0) return { granted: false, code: 'already_paid', amountThb: Number(ledger.amount_thb || 0) };
    try {
      if (typeof payoutFn === 'function') {
        payoutFn({
          discordUserId: String(ledger.discord_user_id),
          amountThb: Number(ledger.amount_thb || 0),
          orderRef: ref
        });
      }
    } catch (err) {
      db.prepare("UPDATE review_credit_ledger SET status = 'pending', paid_at = '' WHERE order_ref = ?").run(ref);
      throw err;
    }
    return { granted: true, code: 'ok', amountThb: Number(ledger.amount_thb || 0), discordUserId: String(ledger.discord_user_id) };
  }

  /** ซ่อน/เลิกซ่อนรีวิวโดยผู้ดูแล — รีวิวที่ซ่อนไม่นับในสถิติและไม่โชว์สาธารณะ */
  function setReviewVisibility(orderRef, visible) {
    const info = db
      .prepare('UPDATE store_reviews SET status = ? WHERE order_ref = ?')
      .run(visible ? 'visible' : 'hidden', String(orderRef || '').trim());
    return info.changes > 0;
  }

  function listPublicReviews({ productId = '', limit = 12, offset = 0 } = {}) {
    const safeLimit = Math.min(50, Math.max(1, Math.floor(Number(limit) || 12)));
    const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
    const rows = productId
      ? db.prepare(
          `SELECT * FROM store_reviews WHERE status = 'visible' AND product_id = ?
           ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
        ).all(String(productId), safeLimit, safeOffset)
      : db.prepare(
          `SELECT * FROM store_reviews WHERE status = 'visible'
           ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
        ).all(safeLimit, safeOffset);
    return rows.map(toPublicReview);
  }

  function getReviewStats({ productId = '' } = {}) {
    const rows = productId
      ? db.prepare("SELECT rating FROM store_reviews WHERE status = 'visible' AND product_id = ?").all(String(productId))
      : db.prepare("SELECT rating FROM store_reviews WHERE status = 'visible'").all();
    return computeReviewStats(rows.map(r => r.rating));
  }

  function getReviewByOrder(orderRef) {
    const row = rowByOrder(orderRef);
    return row ? toPublicReview(row) : null;
  }

  return {
    createReview,
    editReview,
    grantReviewCredit,
    setReviewVisibility,
    listPublicReviews,
    getReviewStats,
    getReviewByOrder,
    creditConfig
  };
}

// ---------- สรุปสั้นแยกตามสินค้าสำหรับแผงร้าน ----------
// รับรีวิวรูปแบบสาธารณะ (listPublicReviews / toPublicReview) หรือแถวดิบก็ได้
// นับเฉพาะรีวิวที่เห็นได้และคะแนนถูกต้อง รวมดาวต่ำตามจริง ไม่มีรีวิว = averageRating null
// ไม่ส่ง discord id / เลขออเดอร์ / ชื่อเต็มออกไป ชื่อผู้รีวิวใช้แบบซ่อนแล้วเท่านั้น
export function reviewSummaryLabel(summary) {
  if (!summary || !summary.totalReviews) return 'ยังไม่มีรีวิวจากผู้ซื้อจริง';
  return `⭐ ${summary.averageRating} จาก ${summary.totalReviews} รีวิว`;
}

export function summarizeReviewsByProduct(reviews, { latestPerProduct = 1 } = {}) {
  const groups = new Map();
  for (const review of Array.isArray(reviews) ? reviews : []) {
    if (!review || typeof review !== 'object') continue;
    if (review.status && String(review.status).toLowerCase() !== 'visible') continue;
    const rating = Number(review.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) continue;
    const productId = String(review.productId || review.product_id || '').trim();
    const productTitle = sanitizePublicText(review.productTitle || review.product_title, 80);
    const key = productId || `title:${productTitle}`;
    if (!productId && !productTitle) continue;
    if (!groups.has(key)) {
      groups.set(key, { productId, productTitle: productTitle || 'สินค้าในร้าน', ratings: [], items: [] });
    }
    const group = groups.get(key);
    if (!group.productTitle && productTitle) group.productTitle = productTitle;
    group.ratings.push(rating);
    group.items.push({
      rating,
      comment: sanitizePublicText(review.comment, 200),
      authorLabel: sanitizePublicText(review.authorLabel, 40)
        || maskCustomerLabel({ displayName: review.authorName || review.author_name || '' }),
      createdAt: String(review.createdAt || review.created_at || '')
    });
  }
  const latestCap = Math.max(0, Math.min(5, Math.floor(Number(latestPerProduct) || 0)));
  return [...groups.values()]
    .map(group => {
      const stats = computeReviewStats(group.ratings);
      const latest = [...group.items]
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .slice(0, latestCap);
      const summary = {
        productId: group.productId,
        productTitle: group.productTitle,
        totalReviews: stats.totalReviews,
        averageRating: stats.averageRating,
        percentRecommend: stats.percentRecommend,
        latest
      };
      summary.labelTh = reviewSummaryLabel(summary);
      return summary;
    })
    .sort((a, b) => b.totalReviews - a.totalReviews || a.productTitle.localeCompare(b.productTitle, 'th'));
}

// สรุปรวมทั้งร้านจากรีวิวชุดเดียวกัน ใช้โชว์หัวแผงร้าน (ไม่มีรีวิว = null ไม่แต่งคะแนน)
export function summarizeReviewsOverall(reviews) {
  const ratings = (Array.isArray(reviews) ? reviews : [])
    .filter(r => r && (!r.status || String(r.status).toLowerCase() === 'visible'))
    .map(r => Number(r.rating));
  const stats = computeReviewStats(ratings);
  return {
    totalReviews: stats.totalReviews,
    averageRating: stats.averageRating,
    percentRecommend: stats.percentRecommend,
    labelTh: reviewSummaryLabel(stats)
  };
}
