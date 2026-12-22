// Social proof สาธารณะ: ข้อความแจ้งออเดอร์สำเร็จ / เครดิตรีวิว แบบไม่เปิดเผยข้อมูลลูกค้า
//
// ของเดิมที่มีอยู่แล้ว (ไม่ทำซ้ำ):
// - lib/botManager.js notifyWebOrder / sendCustomerOrderDm = แจ้งห้องแอดมิน + DM ลูกค้า
//   (มี contact / discordUserId / deliveredItem — ใช้โพสต์สาธารณะไม่ได้)
// - lib/store.js createVerifiedReview / listStoreReviews = รีวิวเฉพาะผู้ซื้อจริง (ยังไม่มีเครดิตรีวิว)
// ไฟล์นี้เติมเฉพาะ helper สร้างข้อความ "สาธารณะ" ที่ซ่อนชื่อ/ยอด/เลขออเดอร์ และตรรกะเครดิตรีวิว (pure)

import { isSimulatedOrder } from './simulatedOrder.js';

export const DEFAULT_REVIEW_CREDIT_CONFIG = {
  enabled: true,
  creditThb: 5,
  minCommentLength: 12,
  maxCreditsPerMonth: 4, // ต่อผู้ใช้หนึ่งราย กันปั้มรีวิว
  maxCreditPerOrderThb: 10
};

function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

/** ตัดข้อความให้ปลอดภัยสำหรับโพสต์สาธารณะ: ลบ mention, ลิงก์, markdown ที่ใช้หลอกตา */
export function sanitizePublicText(raw, maxLen = 120) {
  return String(raw || '')
    .replace(/<@[!&]?\d{15,22}>/g, '')
    .replace(/@everyone|@here/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[`*_~|>\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, Math.max(1, Math.floor(Number(maxLen) || 120)));
}

/** ซ่อนชื่อลูกค้า: เหลืออักษรแรก + *** หรือใช้เลขท้าย Discord ID แบบสมาชิก #1234 */
export function maskCustomerLabel({ displayName = '', discordUserId = '' } = {}) {
  const uid = String(discordUserId || '').trim();
  if (/^\d{15,22}$/.test(uid)) return `สมาชิก #${uid.slice(-4)}`;
  const name = sanitizePublicText(displayName, 40);
  if (!name) return 'ลูกค้าของร้าน';
  const first = Array.from(name)[0] || '';
  return `${first}***`;
}

/** แสดงยอดเป็นช่วงราคา ไม่เปิดเผยยอดจริง */
export function bucketAmountThb(amount) {
  const value = Math.max(0, Number(amount) || 0);
  if (value <= 0) return '';
  if (value < 100) return 'ต่ำกว่า ฿100';
  if (value < 300) return '฿100–299';
  if (value < 500) return '฿300–499';
  if (value < 1000) return '฿500–999';
  return '฿1,000 ขึ้นไป';
}

export function maskOrderRef(ref) {
  const clean = String(ref || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (clean.length < 4) return '';
  return `…${clean.slice(-4)}`;
}

function isSuccessfulOrder(order) {
  if (!order || order.refundedAt) return false;
  // ใบจำลองไม่โพสต์เป็นเครดิตร้าน และไม่รับเครดิตรีวิวที่เป็นเงินจริง
  if (isSimulatedOrder(order)) return false;
  const status = String(order.status || '').trim().toLowerCase();
  return status === 'paid' || status === 'delivered';
}

/**
 * สร้างข้อความแจ้งออเดอร์สำเร็จสำหรับห้องสาธารณะ (เช่น ห้องเครดิต/รีวิว)
 * คืน null ถ้าออเดอร์ยังไม่ชำระสำเร็จจริง — ห้ามโพสต์ออเดอร์ค้างจ่ายเป็นเครดิตร้าน
 * ไม่ใส่ contact / discordUserId เต็ม / deliveredItem / receiptSecret / ยอดจริง เด็ดขาด
 */
export function buildOrderSuccessMessage(order = {}, options = {}) {
  if (!isSuccessfulOrder(order)) return null;
  const customer = maskCustomerLabel({
    displayName: options.displayName || '',
    discordUserId: order.discordUserId || ''
  });
  const productTitle = sanitizePublicText(order.title || 'สินค้าในร้าน', 80) || 'สินค้าในร้าน';
  const amountBucket = bucketAmountThb(order.paidAmount || order.price);
  const maskedRef = maskOrderRef(order.ref);
  const delivered = String(order.status).toLowerCase() === 'delivered';
  const statusTh = delivered ? 'ส่งแล้ว' : 'จ่ายเงินแล้ว';

  const lines = [
    `✅ ออเดอร์สำเร็จ — ${customer}`,
    `สินค้า: ${productTitle}`,
    amountBucket ? `ช่วงราคา: ${amountBucket}` : '',
    `สถานะ: ${statusTh}${maskedRef ? ` · ออเดอร์ ${maskedRef}` : ''}`,
    'ขอบคุณที่อุดหนุน meovvverse ครับ'
  ].filter(Boolean);

  return {
    text: lines.join('\n'),
    embed: {
      title: '✅ ออเดอร์สำเร็จ',
      description: `${customer} สั่งซื้อ **${productTitle}** สำเร็จ`,
      fields: [
        ...(amountBucket ? [{ name: 'ช่วงราคา', value: amountBucket, inline: true }] : []),
        { name: 'สถานะ', value: statusTh, inline: true },
        ...(maskedRef ? [{ name: 'ออเดอร์', value: maskedRef, inline: true }] : [])
      ],
      footer: 'ข้อมูลลูกค้าถูกซ่อนเพื่อความเป็นส่วนตัว · meovvverse'
    }
  };
}

export function sanitizeReviewCreditConfig(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const d = DEFAULT_REVIEW_CREDIT_CONFIG;
  const clamp = (value, fallback, min, max) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  return {
    enabled: src.enabled !== false,
    creditThb: money(clamp(src.creditThb, d.creditThb, 0, 100)),
    minCommentLength: Math.floor(clamp(src.minCommentLength, d.minCommentLength, 4, 200)),
    maxCreditsPerMonth: Math.floor(clamp(src.maxCreditsPerMonth, d.maxCreditsPerMonth, 0, 31)),
    maxCreditPerOrderThb: money(clamp(src.maxCreditPerOrderThb, d.maxCreditPerOrderThb, 0, 100))
  };
}

/**
 * ประเมินเครดิตรีวิว (pure) — ให้เครดิตกระเป๋าเว็บสำหรับรีวิวจากผู้ซื้อจริง
 * ให้ทุกคะแนนดาวเท่ากัน (ไม่จ่ายเฉพาะรีวิว 5 ดาว เพื่อไม่บิดเบือนรีวิว)
 * review: { rating, comment } context: { alreadyRewarded, creditsThisMonth }
 */
export function evaluateReviewCredit(order = {}, review = {}, configInput = {}, context = {}) {
  const config = sanitizeReviewCreditConfig(configInput);
  const deny = (code, reasonTh) => ({ eligible: false, code, reasonTh, creditThb: 0, payoutType: 'wallet_credit' });
  if (!config.enabled || config.creditThb <= 0) return deny('disabled', 'เครดิตรีวิวปิดอยู่ตอนนี้');
  if (!isSuccessfulOrder(order)) return deny('not_paid', 'รีวิวรับเครดิตได้เฉพาะออเดอร์ที่จ่ายสำเร็จจริง');
  if (context.alreadyRewarded) return deny('already_rewarded', 'ออเดอร์นี้รับเครดิตรีวิวไปแล้ว');
  const comment = sanitizePublicText(review.comment, 400);
  if (comment.length < config.minCommentLength) {
    return deny('comment_too_short', `เขียนรีวิวอย่างน้อย ${config.minCommentLength} ตัวอักษรเพื่อรับเครดิต`);
  }
  const creditsThisMonth = Math.max(0, Math.floor(Number(context.creditsThisMonth) || 0));
  if (creditsThisMonth >= config.maxCreditsPerMonth) {
    return deny('monthly_cap', 'รับเครดิตรีวิวครบโควตาเดือนนี้แล้ว');
  }
  const rating = Math.min(5, Math.max(1, Math.round(Number(review.rating) || 5)));
  return {
    eligible: true,
    code: 'ok',
    reasonTh: 'รับเครดิตกระเป๋าเว็บจากรีวิวผู้ซื้อจริงได้',
    creditThb: money(Math.min(config.creditThb, config.maxCreditPerOrderThb)),
    rating,
    payoutType: 'wallet_credit'
  };
}

/** ข้อความขอบคุณรีวิวสำหรับห้องเครดิต — ซ่อนชื่อและไม่ใส่เลขออเดอร์เต็ม */
export function buildReviewCreditMessage(order = {}, review = {}, options = {}) {
  if (!isSuccessfulOrder(order)) return null;
  const customer = maskCustomerLabel({
    displayName: options.displayName || review.authorName || '',
    discordUserId: order.discordUserId || ''
  });
  const rating = Math.min(5, Math.max(1, Math.round(Number(review.rating) || 5)));
  const stars = '★'.repeat(rating) + '☆'.repeat(5 - rating);
  const comment = sanitizePublicText(review.comment, 200);
  const productTitle = sanitizePublicText(order.title || review.productTitle || 'สินค้าในร้าน', 80) || 'สินค้าในร้าน';
  const creditThb = money(Math.max(0, Number(options.creditThb) || 0));
  const lines = [
    `⭐ รีวิวจากผู้ซื้อจริง — ${customer} ${stars}`,
    `สินค้า: ${productTitle}`,
    comment ? `"${comment}"` : '',
    creditThb > 0 ? `ร้านมอบเครดิตกระเป๋าเว็บ ฿${creditThb} ขอบคุณสำหรับรีวิวตรงไปตรงมาครับ` : 'ขอบคุณสำหรับรีวิวครับ'
  ].filter(Boolean);
  return {
    text: lines.join('\n'),
    embed: {
      title: `⭐ รีวิวจากผู้ซื้อจริง ${stars}`,
      description: comment ? `"${comment}"` : `${customer} รีวิว ${productTitle}`,
      fields: [
        { name: 'ผู้รีวิว', value: customer, inline: true },
        { name: 'สินค้า', value: productTitle, inline: true },
        ...(creditThb > 0 ? [{ name: 'เครดิตขอบคุณ', value: `฿${creditThb} เข้ากระเป๋าเว็บ`, inline: true }] : [])
      ],
      footer: 'รีวิวจากออเดอร์ที่จ่ายสำเร็จจริง · meovvverse'
    }
  };
}
