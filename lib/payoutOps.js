// Payout operations: SLA, aging queue and public transparency.
//
// Round 5 P0: affiliate/creator payout was the most "ancient" system
// (2/10) because money sat in "pending" with no promised date and no
// visible queue. This module sits on top of createPayoutLedger()
// (lib/creatorOs.js) and adds:
//   - a published SLA per status (review / transfer confirmation)
//   - due dates + overdue flags per payout request
//   - an admin queue sorted by breach risk (oldest overdue first)
//   - a zero-backlog plan: exactly which requests block "pending = 0"
//   - public aggregate transparency (counts/amounts/ages only, never
//     creator identities or masked destinations)
//
// It never moves real money. Transfers still happen outside the system
// and are only attested via markPaidManual() in the ledger.

export const PAYOUT_SLA = Object.freeze({
  // ชั่วโมงทำการสูงสุดในแต่ละสถานะก่อนถือว่าเกิน SLA
  requested: 48, // เริ่มตรวจภายใน 2 วัน
  under_review: 72, // ตัดสินภายใน 3 วันหลังเริ่มตรวจ
  approved_pending_transfer: 72 // ยืนยันโอนภายนอกภายใน 3 วันหลังอนุมัติ
});

export const PAYOUT_SLA_TH = Object.freeze({
  headline: 'SLA การจ่ายเงินครีเอเตอร์และตัวแทน',
  lines: Object.freeze([
    'คำขอเบิกเริ่มตรวจภายใน 48 ชั่วโมง',
    'ตัดสินอนุมัติ/ปฏิเสธภายใน 72 ชั่วโมงหลังเริ่มตรวจ',
    'อนุมัติแล้วโอนภายนอกระบบและยืนยันภายใน 72 ชั่วโมง',
    'ยอดที่พ้นช่วงพักและครบขั้นต่ำเบิกได้ทันที ไม่ต้องรอรอบเดือน',
    'สถานะค้างจ่ายรวมเปิดเผยสาธารณะแบบไม่ระบุตัวตน อัปเดตทุกครั้งที่โหลดหน้า'
  ]),
  noteTh: 'ระบบไม่โอนเงินเอง การโอนทำภายนอกระบบโดยทีมงานและบันทึกยืนยันพร้อมเลขอ้างอิงปิดบังเท่านั้น'
});

const OPEN_STATUSES = ['requested', 'under_review', 'approved_pending_transfer'];
const HOUR_MS = 3_600_000;

function money(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function ageHours(payout, nowMs) {
  const since = Date.parse(payout.updatedAt || payout.createdAt || '');
  if (!Number.isFinite(since)) return 0;
  return Math.max(0, (nowMs - since) / HOUR_MS);
}

/** เติมข้อมูล SLA ให้คำขอเบิกหนึ่งรายการ (ไม่แก้ต้นฉบับ) */
export function payoutSlaView(payout, nowMs = Date.now()) {
  const status = String(payout?.status || '');
  const slaHours = PAYOUT_SLA[status] ?? null;
  const age = ageHours(payout || {}, nowMs);
  const sinceMs = Date.parse(payout?.updatedAt || payout?.createdAt || '');
  return {
    ...payout,
    slaHours,
    ageHours: Math.round(age * 10) / 10,
    dueAt: slaHours !== null && Number.isFinite(sinceMs)
      ? new Date(sinceMs + slaHours * HOUR_MS).toISOString()
      : null,
    overdue: slaHours !== null && age > slaHours,
    overdueHours: slaHours !== null ? Math.max(0, Math.round((age - slaHours) * 10) / 10) : 0,
    nextActionTh: status === 'requested'
      ? 'ทีมงานเริ่มตรวจคำขอ'
      : status === 'under_review'
        ? 'ทีมงานตัดสินอนุมัติหรือปฏิเสธพร้อมเหตุผล'
        : status === 'approved_pending_transfer'
          ? 'โอนภายนอกระบบแล้วยืนยันพร้อมเลขอ้างอิงปิดบัง'
          : ''
  };
}

/**
 * คิวงานแอดมินเรียงตามความเสี่ยงผิด SLA: เกินกำหนดนานสุดก่อน
 * แล้วตามยอดมากสุด รายการที่จบแล้วไม่เข้าคิว
 */
export function payoutAdminQueue(payouts = [], nowMs = Date.now()) {
  return (Array.isArray(payouts) ? payouts : [])
    .filter(p => OPEN_STATUSES.includes(String(p?.status || '')))
    .map(p => payoutSlaView(p, nowMs))
    .sort((a, b) => (b.overdueHours - a.overdueHours)
      || (Number(b.amountThb) || 0) - (Number(a.amountThb) || 0)
      || Date.parse(a.createdAt || 0) - Date.parse(b.createdAt || 0));
}

/**
 * แผนเคลียร์ค้างให้เป็นศูนย์: บอกตรง ๆ ว่าเหลือกี่รายการ ยอดเท่าไร
 * เกิน SLA กี่รายการ และขั้นต่อไปของแต่ละรายการคืออะไร
 * zeroBacklog = true เมื่อไม่มีคำขอเปิดค้างเลย
 */
export function payoutZeroBacklogPlan(payouts = [], nowMs = Date.now()) {
  const queue = payoutAdminQueue(payouts, nowMs);
  const byStatus = {};
  for (const status of OPEN_STATUSES) {
    const rows = queue.filter(p => p.status === status);
    byStatus[status] = {
      count: rows.length,
      amountThb: money(rows.reduce((s, p) => s + (Number(p.amountThb) || 0), 0)),
      overdueCount: rows.filter(p => p.overdue).length
    };
  }
  return {
    zeroBacklog: queue.length === 0,
    openCount: queue.length,
    openAmountThb: money(queue.reduce((s, p) => s + (Number(p.amountThb) || 0), 0)),
    overdueCount: queue.filter(p => p.overdue).length,
    oldestAgeHours: queue.length ? Math.max(...queue.map(p => p.ageHours)) : 0,
    byStatus,
    queue,
    sla: PAYOUT_SLA_TH,
    transfersRealMoney: false
  };
}

/**
 * ความโปร่งใสสาธารณะ: ตัวเลขรวมเท่านั้น ไม่มี creatorId ไม่มีปลายทาง
 * ใช้ประกาศบนเว็บว่าค้างจ่ายเท่าไร เกิน SLA หรือไม่ จ่ายแล้วเท่าไร
 */
export function payoutPublicTransparency(payouts = [], nowMs = Date.now()) {
  const rows = Array.isArray(payouts) ? payouts : [];
  const plan = payoutZeroBacklogPlan(rows, nowMs);
  const paid = rows.filter(p => p?.status === 'paid_manual_confirmed');
  const rejected = rows.filter(p => p?.status === 'rejected');
  const paidLast30d = paid.filter(p => {
    const at = Date.parse(p.paidManual?.at || p.updatedAt || '');
    return Number.isFinite(at) && nowMs - at <= 30 * 24 * HOUR_MS;
  });
  // เวลาเฉลี่ยจากขอเบิกถึงยืนยันโอน (ชั่วโมง) ของรายการที่จ่ายแล้ว
  const durations = paid
    .map(p => {
      const from = Date.parse(p.createdAt || '');
      const to = Date.parse(p.paidManual?.at || p.updatedAt || '');
      return Number.isFinite(from) && Number.isFinite(to) && to >= from ? (to - from) / HOUR_MS : null;
    })
    .filter(v => v !== null);
  return {
    sla: PAYOUT_SLA_TH,
    openCount: plan.openCount,
    openAmountThb: plan.openAmountThb,
    overdueCount: plan.overdueCount,
    oldestOpenAgeHours: plan.oldestAgeHours,
    zeroBacklog: plan.zeroBacklog,
    paidCount: paid.length,
    paidAmountThb: money(paid.reduce((s, p) => s + (Number(p.amountThb) || 0), 0)),
    paidLast30dCount: paidLast30d.length,
    paidLast30dAmountThb: money(paidLast30d.reduce((s, p) => s + (Number(p.amountThb) || 0), 0)),
    rejectedCount: rejected.length,
    avgHoursRequestToPaid: durations.length
      ? Math.round((durations.reduce((a, b) => a + b, 0) / durations.length) * 10) / 10
      : null,
    byStatus: plan.byStatus,
    updatedAt: new Date(nowMs).toISOString(),
    transfersRealMoney: false
  };
}
