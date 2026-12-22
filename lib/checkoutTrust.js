// Checkout trust layer (round 5 P0).
//
// Slip payment used to be "upload slip -> maybe pending review". Leaders
// run a real checkout: a per-order QR session with expiry, four-layer
// slip verification (receiver account, amount, duplicate, time window),
// idempotency everywhere, reconciliation that proves totals match, and
// refund/dispute/subscription/tax-receipt records. This module adds that
// record layer on the existing SQLite DB. It never moves real money:
// refunds and renewals are recorded decisions; PromptPay cannot be
// auto-charged, so auto-renew means a renewal order + reminder, or a
// wallet debit only when the user consented and balance covers it.
import crypto from 'node:crypto';
import { checkSlipReceiver } from './payments.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

// กฎปัดเศษเงิน: สตางค์จำนวนเต็ม ครึ่งสตางค์ปัดขึ้น เผื่อคลาดเคลื่อนทศนิยมลอย
// เช่น 1.005 บาทคือ 101 สตางค์ ไม่ใช่ 100 จากเลขลอย 100.49999999999999
function satang(n) {
  const value = Number(n);
  if (!Number.isFinite(value)) return 0;
  const scaled = value * 100;
  return Math.round(scaled + (scaled >= 0 ? 1e-9 : -1e-9)) + 0;
}
function money(n) {
  return satang(n) / 100;
}
// ออเดอร์จำลองแยกจากยอดขายจริงเสมอ ธงที่บันทึกไว้หรือรหัสจ่ายติดป้าย TEST/จำลอง
// เกณฑ์เดียวกับ isTestOrder ใน lib/store.js ไม่เดาจากชื่อสินค้าหรือหมายเหตุลูกค้า
const TEST_LABEL_RE = /(^|[^A-Za-z])TEST([^A-Za-z]|$)|จำลอง|ทดสอบ/i;
function isSimulatedOrder(order) {
  if (!order || typeof order !== 'object') return false;
  if (order.isTest === true || Number(order.is_test) === 1) return true;
  if (TEST_LABEL_RE.test(String(order.paymentMethod || ''))) return true;
  if (TEST_LABEL_RE.test(String(order.testReason || ''))) return true;
  const codes = Array.isArray(order.voucherCodes) ? order.voucherCodes : [];
  return codes.some(code => TEST_LABEL_RE.test(String(code || '')));
}
function clean(v, max = 200) {
  return String(v ?? '').trim().slice(0, max);
}
function hashRef(ref) {
  return crypto.createHash('sha256').update(String(ref || '')).digest('hex');
}

/**
 * ตรวจสลิปสี่ชั้นแบบ pure function:
 * 1) บัญชีผู้รับตรงร้าน (เมื่อตั้ง SLIP_RECEIVER_NAME แล้วต้องมีชื่อในสลิป)
 * 2) ยอดตรงยอดค้างของออเดอร์ (ขาดไม่ได้ เกินได้แต่บันทึกส่วนเกิน)
 * 3) ไม่ซ้ำ (slip ref เคยใช้กับออเดอร์อื่น = ปฏิเสธทันที)
 * 4) เวลาโอนอยู่ในหน้าต่างที่สมเหตุสมผล (ไม่เก่ากว่า 7 วันก่อนสร้างออเดอร์
 *    ไม่เป็นอนาคตเกิน 5 นาที) ไม่มีเวลาโอน = ตรวจมือ ไม่ auto-approve
 * verdict: auto_approve | manual_review | reject
 */
export function evaluateSlipFourLayers({
  order = {},
  slip = {},
  apiVerification = null,
  duplicateOrderRef = '',
  nowMs = Date.now(),
  receiverNameEnv = undefined
} = {}) {
  const remaining = money(Math.max(0, (Number(order.price) || 0) - (Number(order.paidAmount) || 0)));
  const amount = money(apiVerification?.amount ?? slip.detectedAmount ?? slip.amount ?? 0);
  const checks = {};

  const receiver = checkSlipReceiver(apiVerification?.receiverName || slip.receiverName || '', receiverNameEnv);
  checks.receiver = {
    ok: receiver.ok,
    configured: receiver.configured,
    reason: receiver.reason,
    labelTh: receiver.configured
      ? (receiver.ok ? 'ชื่อผู้รับตรงบัญชีร้าน' : 'ชื่อผู้รับไม่ตรงบัญชีร้าน')
      : 'ยังไม่ได้ตั้งชื่อผู้รับร้าน ตรวจชั้นนี้ไม่ได้'
  };

  // เทียบเป็นสตางค์เป๊ะ ขาด 1 สตางค์คือขาด ห้ามเผื่อ tolerance จนอนุมัติอัตโนมัติ
  // ออเดอร์ไม่มียอดค้างแล้ว สลิปใบใหม่ต้องไม่ผ่านชั้นยอดไปอนุมัติซ้ำ
  const amountSatang = satang(amount);
  const remainingSatang = satang(remaining);
  checks.amount = {
    ok: remainingSatang > 0 && amountSatang >= remainingSatang,
    amountThb: amount,
    remainingThb: remaining,
    overpaidThb: Math.max(0, amountSatang - remainingSatang) / 100,
    labelTh: remainingSatang <= 0
      ? 'ออเดอร์นี้ไม่มียอดค้างจ่ายแล้ว'
      : amountSatang <= 0
        ? 'ไม่พบยอดเงินในสลิป'
        : amountSatang >= remainingSatang
          ? 'ยอดครบตามออเดอร์'
          : `ยอดขาด ฿${(remainingSatang - amountSatang) / 100}`
  };

  const dupOther = duplicateOrderRef && String(duplicateOrderRef) !== String(order.ref || '');
  checks.duplicate = {
    ok: !dupOther,
    duplicateOrderRef: dupOther ? String(duplicateOrderRef) : '',
    labelTh: dupOther ? 'สลิปนี้ถูกใช้กับออเดอร์อื่นแล้ว' : 'สลิปยังไม่เคยถูกใช้'
  };

  const slipTimeMs = Date.parse(slip.transferredAt || apiVerification?.transferredAt || '');
  const orderMs = Date.parse(order.createdAt || '');
  let timeOk = false;
  let timeLabel = 'ไม่มีเวลาโอนในสลิป ต้องตรวจมือ';
  if (Number.isFinite(slipTimeMs)) {
    if (slipTimeMs > nowMs + 5 * 60_000) {
      timeLabel = 'เวลาโอนเป็นอนาคตผิดปกติ';
    } else if (Number.isFinite(orderMs) && slipTimeMs < orderMs - 7 * DAY_MS) {
      timeLabel = 'สลิปเก่ากว่าออเดอร์เกิน 7 วัน';
    } else if (!Number.isFinite(orderMs) && slipTimeMs < nowMs - 7 * DAY_MS) {
      // ไม่มีวันสร้างออเดอร์ให้เทียบ สลิปเก่าเกิน 7 วันจากวันนี้ก็ห้ามผ่านอัตโนมัติ
      timeLabel = 'สลิปเก่าเกิน 7 วัน';
    } else {
      timeOk = true;
      timeLabel = 'เวลาโอนอยู่ในหน้าต่างที่ยอมรับ';
    }
  }
  checks.time = {
    ok: timeOk,
    transferredAt: Number.isFinite(slipTimeMs) ? new Date(slipTimeMs).toISOString() : null,
    labelTh: timeLabel
  };

  const apiVerified = Boolean(apiVerification?.configured && apiVerification?.verified);
  let verdict = 'manual_review';
  if (!checks.duplicate.ok || (checks.receiver.configured && !checks.receiver.ok)) {
    verdict = 'reject';
  } else if (apiVerified && checks.receiver.ok && checks.amount.ok && checks.time.ok) {
    verdict = 'auto_approve';
  }
  return {
    verdict,
    apiVerified,
    amountThb: amount,
    remainingThb: remaining,
    checks,
    summaryTh: verdict === 'auto_approve'
      ? 'สลิปผ่านสี่ชั้น อนุมัติอัตโนมัติได้'
      : verdict === 'reject'
        ? 'สลิปไม่ผ่านชั้นความปลอดภัย ปฏิเสธ'
        : 'สลิปต้องให้ทีมงานตรวจมือก่อนส่งของ'
  };
}

const MISMATCH_LABELS_TH = {
  paid_under_price: 'จ่ายแล้วแต่ยอดจ่ายน้อยกว่าราคา',
  delivered_unpaid: 'ส่งของแล้วแต่ยอดจ่ายไม่ครบ',
  slip_under_price: 'ยอดสลิปน้อยกว่าราคาและยอดจ่ายยังไม่ครบ',
  refunded_but_delivered: 'คืนเงินแล้วแต่สถานะยังส่งของแล้ว',
  cancelled_but_paid: 'ยกเลิกออเดอร์แล้วแต่ยังมีเงินจ่ายค้างอยู่ ไม่เห็นรายการคืนเงิน'
};

/** รายงานกระทบยอดจากออเดอร์จริง: ยอดที่ควรได้ vs จ่ายจริง vs คืนเงิน
 * ออเดอร์จำลองไม่ปนยอดขายจริง แยกยอดจำลองไว้ต่างหากให้แอดมินเห็น */
export function reconcileOrders(orders = [], { fromMs = 0, toMs = Infinity } = {}) {
  const bounded = Number(fromMs) > 0 || Number.isFinite(toMs);
  const rows = (Array.isArray(orders) ? orders : []).filter(o => {
    const at = Date.parse(o?.createdAt || '');
    // ระบุช่วงเวลาแล้ว ออเดอร์ไม่มีวันสร้างห้ามหลุดเข้าทุกช่วงจนยอดรายช่วงเพี้ยน
    if (!Number.isFinite(at)) return !bounded;
    return at >= fromMs && at <= toMs;
  });
  const mismatches = [];
  let expectedSatang = 0;
  let paidSatang = 0;
  let refundedSatang = 0;
  let slipSatangTotal = 0;
  let simulatedOrderCount = 0;
  let simulatedPaidSatang = 0;
  for (const o of rows) {
    const priceSatang = Math.max(0, satang(o.price));
    const paidSatangRow = Math.max(0, satang(o.paidAmount));
    const status = String(o.status || '');
    if (isSimulatedOrder(o)) {
      simulatedOrderCount++;
      if (['paid', 'delivered'].includes(status)) simulatedPaidSatang += paidSatangRow;
      continue;
    }
    if (['paid', 'delivered'].includes(status)) {
      expectedSatang += priceSatang;
      paidSatang += paidSatangRow;
      if (paidSatangRow < priceSatang) {
        const kind = status === 'delivered' ? 'delivered_unpaid' : 'paid_under_price';
        mismatches.push({
          ref: o.ref, kind, labelTh: MISMATCH_LABELS_TH[kind],
          priceThb: priceSatang / 100, paidThb: paidSatangRow / 100
        });
      }
    }
    if (status === 'cancelled' && paidSatangRow > 0 && !o.refundedAt) {
      mismatches.push({
        ref: o.ref, kind: 'cancelled_but_paid', labelTh: MISMATCH_LABELS_TH.cancelled_but_paid,
        priceThb: priceSatang / 100, paidThb: paidSatangRow / 100
      });
    }
    if (o.slipRef && satang(o.slipAmount) > 0) {
      slipSatangTotal += satang(o.slipAmount);
      if (['paid', 'delivered'].includes(status)
        && satang(o.slipAmount) < priceSatang && paidSatangRow < priceSatang) {
        mismatches.push({
          ref: o.ref, kind: 'slip_under_price', labelTh: MISMATCH_LABELS_TH.slip_under_price,
          priceThb: priceSatang / 100, slipThb: satang(o.slipAmount) / 100
        });
      }
    }
    if (o.refundedAt) {
      // มีช่องยอดคืนเงินบันทึกไว้ ใช้ตามนั้นแม้เป็นศูนย์ ไม่เดาเป็นคืนเต็มจำนวน
      const hasRefundAmount = o.refundAmount !== undefined && o.refundAmount !== null && o.refundAmount !== '';
      refundedSatang += hasRefundAmount
        ? Math.max(0, satang(o.refundAmount))
        : (paidSatangRow || priceSatang);
      if (status === 'delivered') {
        mismatches.push({
          ref: o.ref, kind: 'refunded_but_delivered',
          labelTh: MISMATCH_LABELS_TH.refunded_but_delivered,
          priceThb: priceSatang / 100, paidThb: paidSatangRow / 100
        });
      }
    }
  }
  return {
    orderCount: rows.length - simulatedOrderCount,
    simulatedOrderCount,
    simulatedPaidThb: simulatedPaidSatang / 100,
    expectedThb: expectedSatang / 100,
    paidThb: paidSatang / 100,
    refundedThb: refundedSatang / 100,
    netThb: (paidSatang - refundedSatang) / 100,
    slipThb: slipSatangTotal / 100,
    mismatchCount: mismatches.length,
    mismatches: mismatches.slice(0, 100),
    matched: mismatches.length === 0,
    generatedAt: new Date().toISOString()
  };
}

/** แยก VAT 7% แบบราคารวมภาษีแล้ว (satang เป๊ะ ไม่ปัดเศษลอย) */
export function vatInclusiveBreakdown(totalThb, vatRatePercent = 7) {
  const totalSatang = satang(totalThb);
  const rate = Math.max(0, Number(vatRatePercent) || 0);
  const vatSatang = rate > 0 ? Math.round(totalSatang * rate / (100 + rate)) : 0;
  return {
    totalThb: totalSatang / 100,
    vatRatePercent: rate,
    vatThb: vatSatang / 100,
    netThb: (totalSatang - vatSatang) / 100
  };
}

export function createCheckoutTrust(db, { now = Date.now } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createCheckoutTrust ต้องได้รับ db (node:sqlite)');
  db.exec(`
    CREATE TABLE IF NOT EXISTS checkout_sessions (
      id TEXT PRIMARY KEY,
      order_ref TEXT NOT NULL,
      amount_satang INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      idempotency_key TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_checkout_idem
      ON checkout_sessions(idempotency_key) WHERE idempotency_key <> '';
    CREATE INDEX IF NOT EXISTS idx_checkout_order ON checkout_sessions(order_ref, status);
    CREATE TABLE IF NOT EXISTS slip_checks (
      id TEXT PRIMARY KEY,
      slip_ref_hash TEXT NOT NULL UNIQUE,
      order_ref TEXT NOT NULL,
      verdict TEXT NOT NULL,
      amount_satang INTEGER NOT NULL DEFAULT 0,
      checks_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS refund_cases (
      id TEXT PRIMARY KEY,
      order_ref TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'refund',
      requested_by TEXT NOT NULL DEFAULT '',
      amount_satang INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      decision_by TEXT NOT NULL DEFAULT '',
      decision_note TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_refund_idem
      ON refund_cases(idempotency_key) WHERE idempotency_key <> '';
    CREATE TABLE IF NOT EXISTS subscription_lifecycle (
      discord_user_id TEXT NOT NULL,
      guild_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      auto_renew INTEGER NOT NULL DEFAULT 0,
      renew_mode TEXT NOT NULL DEFAULT 'promptpay_manual',
      cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
      cancelled_at TEXT NOT NULL DEFAULT '',
      dunning_stage INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (discord_user_id, guild_id, plan_id)
    );
    CREATE TABLE IF NOT EXISTS tax_receipts (
      id TEXT PRIMARY KEY,
      order_ref TEXT NOT NULL UNIQUE,
      receipt_no TEXT NOT NULL UNIQUE,
      total_satang INTEGER NOT NULL,
      vat_satang INTEGER NOT NULL,
      net_satang INTEGER NOT NULL,
      is_tax_invoice INTEGER NOT NULL DEFAULT 0,
      issued_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tax_receipt_seq (
      month_key TEXT PRIMARY KEY,
      seq INTEGER NOT NULL DEFAULT 0
    );
  `);
  const iso = ms => new Date(ms).toISOString();
  const fail = (code, reasonTh) => ({ ok: false, code, reasonTh });

  /** เปิด checkout session เฉพาะออเดอร์: ยอดล็อกตามยอดค้าง หมดอายุ 30 นาที */
  function openCheckoutSession({ order, idempotencyKey = '', ttlMinutes = 30 } = {}) {
    if (!order?.ref) return fail('order_required', 'ต้องใส่ออเดอร์ก่อนเปิด checkout');
    const key = clean(idempotencyKey, 120);
    const remainingSatang = Math.max(0, satang(order.price) - satang(order.paidAmount));
    const ttl = Number.isFinite(Number(ttlMinutes)) ? Math.max(5, Math.min(120, Number(ttlMinutes))) : 30;
    if (key) {
      const existing = db.prepare('SELECT * FROM checkout_sessions WHERE idempotency_key = ?').get(key);
      if (existing) {
        // คีย์เดิมแต่คนละออเดอร์คือชนกัน ห้ามคืน session ของออเดอร์อื่นไปใช้จ่าย
        if (existing.order_ref !== String(order.ref)) {
          return fail('idempotency_conflict', 'รหัสกันทำซ้ำนี้เคยใช้กับออเดอร์อื่นแล้ว สร้างรายการใหม่หน่อย');
        }
        const stillOpen = existing.status === 'open' && Date.parse(existing.expires_at) > now();
        if (stillOpen && Number(existing.amount_satang) === remainingSatang && remainingSatang > 0) {
          return { ok: true, duplicate: true, session: mapSession(existing) };
        }
        if (remainingSatang <= 0) return fail('nothing_to_pay', 'ออเดอร์นี้ไม่มียอดค้างจ่าย');
        // session เดิมหมดอายุ ปิดไปแล้ว หรือยอดค้างเปลี่ยนเพราะจ่ายบางส่วน
        // เปิดใบเดิมใหม่ด้วยยอดค้างล่าสุด ไม่คืนใบหมดอายุ/ยอดเก่าให้ลูกค้าจ่ายผิดยอด
        const nowMs = now();
        db.prepare(`UPDATE checkout_sessions
          SET amount_satang = ?, status = 'open', expires_at = ?, updated_at = ?
          WHERE id = ?`)
          .run(remainingSatang, iso(nowMs + ttl * 60_000), iso(nowMs), existing.id);
        return {
          ok: true, duplicate: false, reopened: true,
          session: mapSession(db.prepare('SELECT * FROM checkout_sessions WHERE id = ?').get(existing.id))
        };
      }
    }
    const remaining = remainingSatang / 100;
    if (remaining <= 0) return fail('nothing_to_pay', 'ออเดอร์นี้ไม่มียอดค้างจ่าย');
    const nowMs = now();
    const session = {
      id: `cs_${crypto.randomBytes(9).toString('hex')}`,
      orderRef: String(order.ref),
      amountThb: remaining,
      status: 'open',
      statusTh: 'รอจ่ายเงิน',
      expiresAt: iso(nowMs + ttl * 60_000),
      createdAt: iso(nowMs)
    };
    db.prepare(`INSERT INTO checkout_sessions
      (id, order_ref, amount_satang, status, idempotency_key, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, 'open', ?, ?, ?, ?)`)
      .run(session.id, session.orderRef, satang(remaining), key, session.expiresAt, session.createdAt, session.createdAt);
    return { ok: true, duplicate: false, session };
  }
  const SESSION_STATUS_TH = {
    open: 'รอจ่ายเงิน', paid: 'จ่ายแล้ว', expired: 'หมดเวลาจ่าย', cancelled: 'ยกเลิกแล้ว'
  };
  function mapSession(r) {
    return r ? {
      id: r.id, orderRef: r.order_ref, amountThb: r.amount_satang / 100,
      status: r.status, statusTh: SESSION_STATUS_TH[r.status] || 'ไม่ทราบสถานะ',
      expiresAt: r.expires_at, createdAt: r.created_at
    } : null;
  }
  function getCheckoutSession(id) {
    const row = db.prepare('SELECT * FROM checkout_sessions WHERE id = ?').get(clean(id, 80));
    if (!row) return null;
    const session = mapSession(row);
    session.expired = session.status === 'open' && Date.parse(session.expiresAt) <= now();
    return session;
  }
  function closeCheckoutSession(id, status = 'paid') {
    if (!['paid', 'expired', 'cancelled'].includes(status)) return fail('invalid_status', 'สถานะ checkout ไม่ถูกต้อง');
    const info = db.prepare("UPDATE checkout_sessions SET status = ?, updated_at = ? WHERE id = ? AND status = 'open'")
      .run(status, iso(now()), clean(id, 80));
    return { ok: info.changes > 0, session: getCheckoutSession(id) };
  }

  /** บันทึกผลตรวจสลิปสี่ชั้นแบบ ทำซ้ำได้ไม่ซ้ำซ้อน ต่อ slip ref (เก็บ hash เท่านั้น) */
  function recordSlipCheck({ order, slip, apiVerification = null, duplicateOrderRef = '' } = {}) {
    const ref = clean(slip?.ref, 80);
    if (!ref || !order?.ref) return fail('slip_required', 'ต้องมีเลขอ้างอิงสลิปและออเดอร์');
    const refHash = hashRef(ref);
    const existing = db.prepare('SELECT * FROM slip_checks WHERE slip_ref_hash = ?').get(refHash);
    if (existing) {
      const sameOrder = existing.order_ref === String(order.ref);
      return {
        ok: true,
        duplicate: true,
        sameOrder,
        verdict: sameOrder ? existing.verdict : 'reject',
        checks: JSON.parse(existing.checks_json || '{}'),
        summaryTh: sameOrder ? 'สลิปนี้ตรวจไปแล้วสำหรับออเดอร์นี้' : 'สลิปนี้ถูกใช้กับออเดอร์อื่นแล้ว'
      };
    }
    const result = evaluateSlipFourLayers({
      order, slip, apiVerification,
      duplicateOrderRef: duplicateOrderRef || '',
      nowMs: now()
    });
    db.prepare(`INSERT INTO slip_checks
      (id, slip_ref_hash, order_ref, verdict, amount_satang, checks_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(`slip_${crypto.randomBytes(8).toString('hex')}`, refHash, String(order.ref),
        result.verdict, satang(result.amountThb), JSON.stringify(result.checks), iso(now()));
    return { ok: true, duplicate: false, ...result };
  }

  /** เปิดเคสคืนเงิน/ข้อพิพาท ยอดไม่เกินที่จ่ายจริง บันทึกอย่างเดียวไม่โอนเงิน */
  function openRefundCase({ order, kind = 'refund', requestedBy = '', amountThb = 0, reason = '', idempotencyKey = '' } = {}) {
    if (!order?.ref) return fail('order_required', 'ต้องใส่ออเดอร์');
    if (!['refund', 'dispute'].includes(kind)) return fail('invalid_kind', 'ชนิดเคสต้องเป็น refund หรือ dispute');
    const key = clean(idempotencyKey, 120);
    const paidSatang = Math.max(0, satang(order.paidAmount));
    const amountSatang = satang(amountThb) !== 0 ? satang(amountThb) : paidSatang;
    if (key) {
      const existing = db.prepare('SELECT * FROM refund_cases WHERE idempotency_key = ?').get(key);
      if (existing) {
        // คีย์เดิมแต่คนละออเดอร์ ชนิดเคส หรือยอด คือชนกัน ไม่คืนเคสของคนอื่น
        if (existing.order_ref !== String(order.ref) || existing.kind !== kind
          || Number(existing.amount_satang) !== amountSatang) {
          return fail('idempotency_conflict', 'รหัสกันทำซ้ำนี้เคยใช้กับเคสคืนเงินอื่นแล้ว สร้างรายการใหม่หน่อย');
        }
        return { ok: true, duplicate: true, case: mapCase(existing) };
      }
    }
    const paid = paidSatang / 100;
    const amount = amountSatang / 100;
    if (amountSatang <= 0) return fail('invalid_amount', 'ยอดขอคืนต้องมากกว่า 0');
    if (amountSatang > paidSatang) return fail('above_paid', `ขอคืนเกินยอดที่จ่ายจริง ฿${paid} ไม่ได้`);
    // เคสที่ยังเปิดอยู่หรืออนุมัติรอโอนของออเดอร์เดียวกันนับรวมกัน
    // เปิดหลายเคสใบละเต็มจำนวนแล้วอนุมัติทุกใบ จะคืนเกินยอดที่จ่ายจริง
    const held = db.prepare(`SELECT COALESCE(SUM(amount_satang), 0) AS total FROM refund_cases
      WHERE order_ref = ? AND status IN ('open', 'escalated', 'approved_pending_transfer')`)
      .get(String(order.ref));
    const heldSatang = Number(held?.total || 0);
    if (heldSatang + amountSatang > paidSatang) {
      return fail('above_paid',
        `ออเดอร์นี้มีเคสคืนเงินค้างอยู่ ฿${heldSatang / 100} ขอคืนเพิ่มเกินยอดที่จ่ายจริง ฿${paid} ไม่ได้`);
    }
    if (!clean(reason, 500)) return fail('reason_required', 'ระบุเหตุผลขอคืนเงิน/ข้อพิพาท');
    const nowIso = iso(now());
    const row = {
      id: `case_${crypto.randomBytes(8).toString('hex')}`,
      order_ref: String(order.ref), kind,
      requested_by: clean(requestedBy, 40),
      amount_satang: satang(amount),
      reason: clean(reason, 500),
      status: 'open', decision_by: '', decision_note: '',
      idempotency_key: key, created_at: nowIso, updated_at: nowIso
    };
    db.prepare(`INSERT INTO refund_cases
      (id, order_ref, kind, requested_by, amount_satang, reason, status, decision_by, decision_note, idempotency_key, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, '', '', ?, ?, ?)`)
      .run(row.id, row.order_ref, row.kind, row.requested_by, row.amount_satang, row.reason,
        row.status, row.idempotency_key, row.created_at, row.updated_at);
    return { ok: true, duplicate: false, case: mapCase(row), transfersRealMoney: false };
  }
  const CASE_STATUS_TH = {
    open: 'รอทีมงานตรวจ', escalated: 'ส่งต่อให้เจ้าของร้านตัดสิน',
    approved_pending_transfer: 'อนุมัติคืนเงินแล้ว รอโอนคืน', rejected: 'ไม่อนุมัติคืนเงิน'
  };
  function mapCase(r) {
    return r ? {
      id: r.id, orderRef: r.order_ref, kind: r.kind,
      kindTh: r.kind === 'dispute' ? 'ข้อพิพาท' : 'ขอคืนเงิน',
      requestedBy: r.requested_by,
      amountThb: r.amount_satang / 100, reason: r.reason, status: r.status,
      statusTh: CASE_STATUS_TH[r.status] || 'ไม่ทราบสถานะ',
      decisionBy: r.decision_by, decisionNote: r.decision_note,
      createdAt: r.created_at, updatedAt: r.updated_at, transfersRealMoney: false
    } : null;
  }
  function decideRefundCase(id, { decisionBy = '', decision = '', note = '' } = {}) {
    if (!['approve', 'reject', 'escalate'].includes(decision)) {
      return fail('invalid_decision', 'decision ต้องเป็น approve, reject หรือ escalate');
    }
    const status = decision === 'approve' ? 'approved_pending_transfer'
      : decision === 'reject' ? 'rejected' : 'escalated';
    const info = db.prepare(`UPDATE refund_cases
      SET status = ?, decision_by = ?, decision_note = ?, updated_at = ?
      WHERE id = ? AND status IN ('open', 'escalated')`)
      .run(status, clean(decisionBy, 40), clean(note, 500), iso(now()), clean(id, 80));
    if (!info.changes) {
      const existing = db.prepare('SELECT status FROM refund_cases WHERE id = ?').get(clean(id, 80));
      if (!existing) return fail('not_found', 'ไม่พบเคสคืนเงินนี้');
      if (existing.status === 'approved_pending_transfer') {
        return fail('already_approved', decision === 'approve'
          ? 'อนุมัติคืนเงินไปแล้ว รอโอนคืน กดซ้ำไม่ได้'
          : 'อนุมัติคืนเงินไปแล้ว รอโอนคืน ตัดสินซ้ำไม่ได้');
      }
      if (existing.status === 'rejected') {
        return fail('already_rejected', decision === 'reject'
          ? 'ปฏิเสธคืนเงินไปแล้ว กดซ้ำไม่ได้'
          : 'ปฏิเสธคืนเงินไปแล้ว ตัดสินซ้ำไม่ได้');
      }
      return fail('not_decidable', `เคสนี้${CASE_STATUS_TH[existing.status] || 'ตัดสินต่อไม่ได้แล้ว'}`);
    }
    return {
      ok: true,
      case: mapCase(db.prepare('SELECT * FROM refund_cases WHERE id = ?').get(clean(id, 80))),
      transfersRealMoney: false,
      noteTh: decision === 'approve'
        ? 'อนุมัติคืนเงินแล้ว ทีมงานโอนภายนอกระบบและบันทึกยืนยันแยกต่างหาก'
        : ''
    };
  }
  function listRefundCases({ status = '', limit = 100 } = {}) {
    const safeLimit = Math.min(500, Math.max(1, Math.floor(Number(limit)) || 100));
    const rows = status
      ? db.prepare('SELECT * FROM refund_cases WHERE status = ? ORDER BY created_at DESC LIMIT ?').all(status, safeLimit)
      : db.prepare('SELECT * FROM refund_cases ORDER BY created_at DESC LIMIT ?').all(safeLimit);
    return rows.map(mapCase);
  }

  /** ตั้งค่าต่ออายุอัตโนมัติ/ยกเลิกสมาชิก PromptPay หักอัตโนมัติไม่ได้ บอกตรง ๆ */
  function setSubscriptionLifecycle({
    discordUserId = '', guildId = '', planId = '',
    autoRenew = null, renewMode = '', cancelAtPeriodEnd = null, cancelNow = false
  } = {}) {
    const uid = clean(discordUserId, 30);
    const gid = clean(guildId, 30);
    const pid = clean(planId, 30);
    if (!uid || !gid || !pid) return fail('identity_required', 'ต้องระบุผู้ใช้ เซิร์ฟเวอร์ และแพ็ก');
    const existing = db.prepare(
      'SELECT * FROM subscription_lifecycle WHERE discord_user_id = ? AND guild_id = ? AND plan_id = ?'
    ).get(uid, gid, pid);
    const mode = ['promptpay_manual', 'wallet_auto'].includes(renewMode)
      ? renewMode
      : (existing?.renew_mode || 'promptpay_manual');
    const next = {
      auto_renew: autoRenew === null ? (existing?.auto_renew || 0) : (autoRenew ? 1 : 0),
      renew_mode: mode,
      cancel_at_period_end: cancelAtPeriodEnd === null
        ? (existing?.cancel_at_period_end || 0)
        : (cancelAtPeriodEnd ? 1 : 0),
      cancelled_at: cancelNow ? iso(now()) : (existing?.cancelled_at || '')
    };
    if (next.cancel_at_period_end) next.auto_renew = 0;
    db.prepare(`INSERT INTO subscription_lifecycle
      (discord_user_id, guild_id, plan_id, auto_renew, renew_mode, cancel_at_period_end, cancelled_at, dunning_stage, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
      ON CONFLICT(discord_user_id, guild_id, plan_id) DO UPDATE SET
        auto_renew = excluded.auto_renew, renew_mode = excluded.renew_mode,
        cancel_at_period_end = excluded.cancel_at_period_end,
        cancelled_at = excluded.cancelled_at, updated_at = excluded.updated_at`)
      .run(uid, gid, pid, next.auto_renew, next.renew_mode, next.cancel_at_period_end,
        next.cancelled_at, iso(now()));
    return { ok: true, lifecycle: getSubscriptionLifecycle(uid, gid, pid) };
  }
  function getSubscriptionLifecycle(discordUserId, guildId, planId) {
    const r = db.prepare(
      'SELECT * FROM subscription_lifecycle WHERE discord_user_id = ? AND guild_id = ? AND plan_id = ?'
    ).get(clean(discordUserId, 30), clean(guildId, 30), clean(planId, 30));
    if (!r) return null;
    return {
      discordUserId: r.discord_user_id, guildId: r.guild_id, planId: r.plan_id,
      autoRenew: Boolean(r.auto_renew), renewMode: r.renew_mode,
      cancelAtPeriodEnd: Boolean(r.cancel_at_period_end),
      cancelledAt: r.cancelled_at || null,
      dunningStage: r.dunning_stage,
      noteTh: r.renew_mode === 'wallet_auto'
        ? 'ต่ออายุหักกระเป๋าเว็บเมื่อยอดพอและยังยินยอมอยู่ ยอดไม่พอจะแจ้งเตือนไม่หักเกิน'
        : 'PromptPay หักอัตโนมัติไม่ได้ ระบบสร้างออเดอร์ต่ออายุและแจ้งเตือนให้จ่ายก่อนหมดอายุ',
      updatedAt: r.updated_at
    };
  }
  /** วางแผนต่ออายุ: คืน action ที่ปลอดภัย ไม่หักเงินเองในฟังก์ชันนี้ */
  function planRenewal({ lifecycle = null, walletBalanceThb = 0, priceThb = 0 } = {}) {
    if (!lifecycle || lifecycle.cancelledAt || lifecycle.cancelAtPeriodEnd || !lifecycle.autoRenew) {
      return { action: 'none', reasonTh: 'ไม่ได้เปิดต่ออายุอัตโนมัติหรือยกเลิกไว้แล้ว' };
    }
    if (!(satang(priceThb) > 0)) {
      return { action: 'none', reasonTh: 'ราคาแพ็กไม่ถูกต้อง ยังต่ออายุไม่ได้' };
    }
    if (lifecycle.renewMode === 'wallet_auto') {
      // ยอดพอเป๊ะถึงหักได้ ขาด 1 สตางค์ต้องแจ้งเติม ไม่สั่งหักเกินยอดที่มี
      return satang(walletBalanceThb) >= satang(priceThb)
        ? { action: 'wallet_debit', amountThb: money(priceThb), reasonTh: 'ยอดกระเป๋าพอ หักต่ออายุได้ตามที่ยินยอม' }
        : { action: 'dunning', reasonTh: 'ยอดกระเป๋าไม่พอ แจ้งเตือนเติมเงิน ไม่หักเกินยอด' };
    }
    return { action: 'create_renewal_order', amountThb: money(priceThb), reasonTh: 'สร้างออเดอร์ต่ออายุให้จ่าย PromptPay/สลิปตามปกติ' };
  }

  /** ออกใบเสร็จ/ใบกำกับภาษีอย่างย่อ ทำซ้ำได้ไม่ซ้ำซ้อน ต่อออเดอร์ เลขรันรายเดือน */
  function issueTaxReceipt({ order, sellerVatRegistered = false } = {}) {
    if (!order?.ref) return fail('order_required', 'ต้องใส่ออเดอร์');
    const existing = db.prepare('SELECT * FROM tax_receipts WHERE order_ref = ?').get(String(order.ref));
    if (existing) return { ok: true, duplicate: true, receipt: mapReceipt(existing) };
    // ออเดอร์ยังไม่จ่าย ยกเลิก หรือคืนเงินแล้ว ออกใบเสร็จไม่ได้แม้มีตัวเลขยอดค้างในใบ
    if (order.status && !['paid', 'delivered'].includes(String(order.status))) {
      return fail('not_paid', 'ออเดอร์นี้ยังจ่ายไม่สำเร็จ ออกใบเสร็จไม่ได้');
    }
    if (order.refundedAt) return fail('refunded', 'ออเดอร์นี้คืนเงินแล้ว ออกใบเสร็จไม่ได้');
    const total = money(order.paidAmount || order.price);
    if (total <= 0) return fail('nothing_paid', 'ออเดอร์ยังไม่มียอดจ่าย ออกใบเสร็จไม่ได้');
    const breakdown = vatInclusiveBreakdown(total, sellerVatRegistered ? 7 : 0);
    const nowMs = now();
    // เลขรันรายเดือนตามเวลาไทย ไม่ใช่ UTC ต้นเดือนเช้ามืดไทยต้องไม่ตกไปเดือนก่อน
    const bangkok = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit'
    }).formatToParts(new Date(nowMs));
    const monthKey = `${bangkok.find(x => x.type === 'year').value}${bangkok.find(x => x.type === 'month').value}`;
    db.exec('BEGIN IMMEDIATE');
    try {
      const raced = db.prepare('SELECT * FROM tax_receipts WHERE order_ref = ?').get(String(order.ref));
      if (raced) {
        db.exec('COMMIT');
        return { ok: true, duplicate: true, receipt: mapReceipt(raced) };
      }
      db.prepare(`INSERT INTO tax_receipt_seq (month_key, seq) VALUES (?, 1)
        ON CONFLICT(month_key) DO UPDATE SET seq = seq + 1`).run(monthKey);
      const seq = db.prepare('SELECT seq FROM tax_receipt_seq WHERE month_key = ?').get(monthKey).seq;
      const receiptNo = `MV-${monthKey}-${String(seq).padStart(4, '0')}`;
      const id = `rcpt_${crypto.randomBytes(8).toString('hex')}`;
      db.prepare(`INSERT INTO tax_receipts
        (id, order_ref, receipt_no, total_satang, vat_satang, net_satang, is_tax_invoice, issued_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, String(order.ref), receiptNo, satang(breakdown.totalThb),
          satang(breakdown.vatThb), satang(breakdown.netThb),
          sellerVatRegistered ? 1 : 0, iso(nowMs));
      db.exec('COMMIT');
      return {
        ok: true,
        duplicate: false,
        receipt: mapReceipt(db.prepare('SELECT * FROM tax_receipts WHERE id = ?').get(id))
      };
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  }
  function mapReceipt(r) {
    return r ? {
      id: r.id, orderRef: r.order_ref, receiptNo: r.receipt_no,
      totalThb: r.total_satang / 100, vatThb: r.vat_satang / 100,
      netThb: r.net_satang / 100,
      isTaxInvoice: Boolean(r.is_tax_invoice),
      labelTh: r.is_tax_invoice ? 'ใบกำกับภาษีอย่างย่อ (ราคารวม VAT 7% แล้ว)' : 'ใบเสร็จรับเงิน (ผู้ขายยังไม่จด VAT)',
      issuedAt: r.issued_at
    } : null;
  }

  return {
    openCheckoutSession, getCheckoutSession, closeCheckoutSession,
    recordSlipCheck,
    openRefundCase, decideRefundCase, listRefundCases,
    setSubscriptionLifecycle, getSubscriptionLifecycle, planRenewal,
    issueTaxReceipt,
    reconcile: orders => reconcileOrders(orders)
  };
}

// ---------- สถานะจริงของสายตะกร้า/ชำระเงิน/การ์ดสมาชิก ----------
// สถานะพื้นฐานรู้แค่ฐานข้อมูลตอบไหม บอทออนไลน์ไหม เลยเคยบอกว่าปกติ
// ทั้งที่ไฟล์ตะกร้าหายหลังเผยแพร่ หรือเบอร์รับเงินยังไม่ตั้งจนจ่ายไม่ได้
// ตัวนี้รับผลตรวจจริงจากเซิร์ฟเวอร์แล้วทับเฉพาะจุดที่แย่กว่าเดิม
// จุดที่ตรวจผ่านจะไม่ไปลบคำเตือนเดิมทิ้ง และภาพรวมคิดใหม่จากทุกจุดเสมอ
const HEALTH_RANK = { operational: 0, degraded: 1, outage: 2 };

export function mergeRealHealthChecks(baseStatus, checks = []) {
  const base = baseStatus && typeof baseStatus === 'object' ? baseStatus : {};
  const components = (Array.isArray(base.components) ? base.components : [])
    .map(c => ({ ...c }));
  const byId = new Map(components.map(c => [c.id, c]));
  for (const check of Array.isArray(checks) ? checks : []) {
    if (!check?.id) continue;
    const status = HEALTH_RANK[check.status] !== undefined
      ? check.status
      : (check.ok === false ? 'degraded' : 'operational');
    const existing = byId.get(check.id);
    if (!existing) {
      const added = {
        id: String(check.id),
        labelTh: String(check.labelTh || check.id),
        status,
        noteTh: String(check.noteTh || (status === 'operational' ? 'ทำงานปกติ' : 'มีปัญหาบางส่วน'))
      };
      components.push(added);
      byId.set(added.id, added);
      continue;
    }
    if ((HEALTH_RANK[status] ?? 0) > (HEALTH_RANK[existing.status] ?? 0)) {
      existing.status = status;
      if (check.noteTh) existing.noteTh = String(check.noteTh);
    }
  }
  const overall = components.some(c => c.status === 'outage')
    ? 'outage'
    : components.some(c => c.status === 'degraded') ? 'degraded' : 'operational';
  return {
    ...base,
    overall,
    overallTh: overall === 'operational' ? 'ทุกระบบทำงานปกติ'
      : overall === 'degraded' ? 'บางระบบทำงานได้จำกัด' : 'มีระบบขัดข้อง',
    components
  };
}
