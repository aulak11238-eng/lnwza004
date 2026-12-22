// simulatedOrder.js — ตัวตัดสินกลางว่าใบไหนคือออเดอร์จำลอง
// เกณฑ์เดียวกับ isTestOrder ใน lib/store.js ทุกทางรวมยอดต้องใช้ตัวนี้
// ธงที่บันทึกไว้ ป้ายวิธีจ่าย เหตุผลจำลอง รหัสจ่ายติดป้าย หรือเลขใบ TEST-
// ไม่เดาจากชื่อสินค้าหรือหมายเหตุลูกค้า ออเดอร์จริงจะได้ไม่ถูกตัดยอดทิ้งเงียบ ๆ
// คำเรียกเดิมยังจับได้ รายการเก่าก่อนเปลี่ยนคำแยกยอดถูกเหมือนเดิม

const SIMULATED_LABEL_RE = /(^|[^A-Za-z])TEST([^A-Za-z]|$)|จำลอง|ทดสอบ/i;

export function hasSimulatedLabel(value) {
  return SIMULATED_LABEL_RE.test(String(value ?? ''));
}

export function isSimulatedOrder(order) {
  if (!order || typeof order !== 'object') return false;
  if (order.isTest === true || order.test === true || order.testMode === true) return true;
  if (Number(order.is_test) === 1) return true;
  if (String(order.namespace || '').trim().toLowerCase() === 'test') return true;
  if (/^TEST-/i.test(String(order.ref || ''))) return true;
  // สลิปจำลอง สถานะวงจำลอง คูปองจำลอง และช่องทางจำลอง ล้วนไม่ใช่เงินจริง
  // ใบเก่าที่ธงหายแต่หลักฐานพวกนี้ยังอยู่ ต้องแยกออกจากยอดจริงเหมือนกัน
  if (/^TEST-SLIP-/i.test(String(order.slipRef ?? order.slip_ref ?? ''))) return true;
  const status = String(order.status || '').trim().toLowerCase();
  if (status.endsWith('_test') || status === 'awaiting_slip' || status === 'slip_submitted') return true;
  if (['discord_test', 'test', 'simulated'].includes(String(order.source || order.channel || '').trim().toLowerCase())) return true;
  if (hasSimulatedLabel(order.paymentMethod ?? order.payment_method)) return true;
  if (hasSimulatedLabel(order.testReason ?? order.test_reason)) return true;
  if (hasSimulatedLabel(order.couponCode ?? order.coupon_code)) return true;
  let codes = order.voucherCodes;
  if (!Array.isArray(codes)) {
    try { codes = JSON.parse(order.voucher_codes_json || '[]'); } catch { codes = []; }
  }
  return Array.isArray(codes) && codes.some(code => hasSimulatedLabel(code));
}
