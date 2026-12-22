// เลขออเดอร์กลางตัวเดียว ทุกทางสร้างออเดอร์ใช้เลขชุดเดียวกัน
// ตะกร้าในแชท ซื้อสต็อก ซื้อยศ เติมเงิน ทั้ง Discord และเว็บ
// ลูกค้าเห็นเลขไหน แอดมินต้องค้นเจอเลขนั้นเป๊ะ ๆ ไม่แยกคำนำหน้าตามทางซื้อ
// เดิมแต่ละทางสุ่มเลขคนละแบบ (MV- / ROLE- / XM-) แอดมินเลยเทียบใบไม่ตรง
// ออเดอร์จำลองยังขึ้นต้น TEST- แยกจากยอดขายจริงเหมือนเดิม ไม่แตะตรงนั้น
// ใบเก่าที่ออกเลขแบบเดิมไปแล้วยังค้นและจัดการด้วยเลขเดิมได้ตามปกติ
const crypto = require('crypto');

// เลขออเดอร์จริงรูปแบบเดียวกับที่เว็บใช้อยู่ MV- ตามด้วยเลขฐานสิบหกสิบตัว
function newOrderRef() {
  return 'MV-' + crypto.randomBytes(5).toString('hex').toUpperCase();
}

// เลขรายการเติมเงิน ผูกกับซองใบเดิมแบบตายตัว กดซ้ำหรือเติมจากอีกฝั่ง
// ได้เลขเดิม ไม่เปิดเผยรหัสซองจริง และแยกจากเลขออเดอร์ซื้อของด้วยตัว T
function topupRefForCode(code) {
  const clean = String(code || '').trim();
  if (!clean) return '';
  const hash = crypto.createHash('sha256').update(`meovv-topup:${clean}`).digest('hex');
  return 'MV-T' + hash.slice(0, 9).toUpperCase();
}

const ORDER_REF_RE = /^MV-[A-Z0-9]{4,12}$/;

function isOrderRef(value) {
  return ORDER_REF_RE.test(String(value || '').trim().toUpperCase());
}

// ลิงก์กลับไปจ่ายออเดอร์ใบเดิมบนเว็บ ต้องพาเลขออเดอร์ไปด้วยเสมอ
// เดิมลิงก์มีแค่แท็บออเดอร์ หน้าร้านก็ไม่อ่านค่านั้น ลูกค้ากดจาก Discord
// เลยไปโผล่หน้ารวมสินค้า หาใบที่รอจ่ายไม่เจอและไม่มีปุ่มจ่ายต่อ
// เลขในลิงก์เป็นเลขเดียวกับที่แอดมินเห็น ไม่ใส่รหัสลับใบเสร็จลงลิงก์เด็ดขาด
// คนเปิดลิงก์ต้องล็อกอินเจ้าของใบหรือกรอกรหัสลับเองก่อนจ่าย
function orderPayPath(ref) {
  const clean = String(ref || '').trim().toUpperCase();
  if (!clean) return '/store?tab=orders';
  return `/store?tab=orders&order=${encodeURIComponent(clean)}`;
}

// ยอดที่ยังค้างจ่ายของใบนี้ ปัดสองตำแหน่งแบบเดียวกับชั้นจ่ายเงิน
function orderDueAmount(order) {
  const due = Number(order?.price || 0) - Number(order?.paidAmount || 0);
  return Math.max(0, Math.round(due * 100) / 100);
}

// ใบที่กลับไปจ่ายต่อได้: รอจ่ายแล้วยังมียอดค้าง หรือจ่ายมัดจำไปแล้ว
// เหลืองวดสุดท้าย ใบรอตรวจสลิป/จ่ายครบ/ยกเลิก ไม่ต้องโชว์ปุ่มจ่ายอีก
function isPayableOrder(order) {
  if (!order || orderDueAmount(order) <= 0) return false;
  // เกณฑ์เดียวกับหน้าเว็บทุกจุด ใบจำลองทุกแบบไม่มีปุ่มจ่ายเงินจริง
  // รวมใบเก่าที่ธงหายแต่ป้ายเหตุผลหรือวิธีจ่ายบอกว่าจำลอง
  if (order.isTest === true || Number(order.is_test) === 1 || order.payable === false) return false;
  if (/(^|[^A-Za-z])TEST([^A-Za-z]|$)|จำลอง|ทดสอบ/i
    .test(`${order.testReason || ''} ${order.paymentMethod || ''}`)) return false;
  // ใบจำลองจาก Discord กับใบที่จ่ายจบจากต้นทางไม่มีทางจ่ายต่อบนเว็บ
  // โชว์ปุ่มจ่ายจะพาไปจ่ายเงินจริงผิดใบ ประวัติรวมใบพวกนี้มาโชว์เฉย ๆ
  if (['discord_test', 'discord_wallet', 'discord_xm'].includes(String(order.source || ''))) return false;
  if (order.status === 'pending_payment') return true;
  return order.status === 'paid'
    && order.paymentPlan === 'deposit_50'
    && Boolean(order.depositPaid);
}

// เส้นตายจ่ายของใบจริงที่ยังไม่จ่ายเลยและยังไม่ส่งสลิป: นับจากเวลาสร้างใบ
// ครบกำหนดระบบกวาดใบเป็นยกเลิกและคืนสต็อก/คูปองที่จองไว้ (lib/store.js)
// ใบจำลอง ใบจ่ายบางส่วน ใบส่งสลิปแล้ว และใบจ่ายจบจากต้นทางไม่มีเส้นตายนี้
// ห้ามโชว์เส้นตายมั่วให้ใบพวกนั้น ลูกค้าจะรีบจ่ายผิดใบหรือเข้าใจผิดว่าถูกยกเลิก
const ORDER_PAYMENT_TTL_MS = 24 * 60 * 60 * 1000;

function paymentDeadlineAt(order) {
  if (!order || order.status !== 'pending_payment') return '';
  if (Number(order.paidAmount || 0) > 0) return '';
  if (String(order.slipRef || '').trim() || String(order.slipImageUrl || '').trim()) return '';
  if (order.isTest === true || Number(order.is_test) === 1 || order.payable === false) return '';
  if (/(^|[^A-Za-z])TEST([^A-Za-z]|$)|จำลอง|ทดสอบ/i
    .test(`${order.testReason || ''} ${order.paymentMethod || ''}`)) return '';
  if (['discord_test', 'discord_wallet', 'discord_xm'].includes(String(order.source || ''))) return '';
  const createdMs = Date.parse(String(order.createdAt || order.created_at || ''));
  if (!Number.isFinite(createdMs)) return '';
  return new Date(createdMs + ORDER_PAYMENT_TTL_MS).toISOString();
}

function formatRemainingTh(ms) {
  const totalMinutes = Math.max(0, Math.ceil(ms / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours} ชั่วโมง ${minutes} นาที`;
  if (hours > 0) return `${hours} ชั่วโมง`;
  return `${Math.max(1, minutes)} นาที`;
}

// ประโยคเส้นตายชุดเดียวใช้ทั้งเว็บและ Discord: วันเวลาไทย เหลือเท่าไร
// และหมดเวลาแล้วเกิดอะไร ใบไม่มีเส้นตายอัตโนมัติแต่ยังค้างจ่ายเพราะจ่าย
// บางส่วนไปแล้ว บอกตรง ๆ ว่าไม่มีเส้นตายยกเลิกเอง ไม่ปล่อยให้เดา
function paymentDeadlineTextTh(order, nowMs = Date.now()) {
  const deadline = paymentDeadlineAt(order)
    || (order?.status === 'pending_payment' && !order?.isTest
      && !/(^|[^A-Za-z])TEST([^A-Za-z]|$)|จำลอง|ทดสอบ/i
        .test(`${order?.testReason || ''} ${order?.paymentMethod || ''}`)
      && Number.isFinite(Date.parse(String(order?.paymentDeadlineAt || '')))
      ? String(order.paymentDeadlineAt) : '');
  if (deadline) {
    const deadlineMs = Date.parse(deadline);
    const when = new Date(deadlineMs).toLocaleString('th-TH', {
      timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short'
    });
    if (deadlineMs <= nowMs) {
      return `หมดเวลาจ่ายใบนี้แล้ว (${when} เวลาไทย) ใบนี้จะถูกยกเลิกและคืนสต็อก/คูปองที่จองไว้ ถ้าจ่ายไปแล้วทักทีมงานพร้อมเลขออเดอร์ อย่าจ่ายซ้ำ`;
    }
    return `จ่ายต่อก่อน ${when} เวลาไทย (เหลืออีก ${formatRemainingTh(deadlineMs - nowMs)}) หมดเวลาแล้วใบนี้จะถูกยกเลิกและคืนสต็อก/คูปองที่จองไว้ ต้องสั่งซื้อใหม่`;
  }
  if (isPayableOrder(order) && Number(order?.paidAmount || 0) > 0) {
    return 'ใบนี้จ่ายบางส่วนแล้ว ไม่มีเส้นตายยกเลิกอัตโนมัติ จ่ายยอดที่เหลือต่อใบเดิมได้เลย';
  }
  return '';
}

// ตรวจรูปแบบลิงก์ซองก่อนแตะเงินทุกทาง: ว่างหรือผิดรูปแบบต้องเตือนชัดทันที
// ไม่เงียบ ไม่หักเงิน ไม่สร้างรายการ และซองยังไม่ถูกใช้ เกณฑ์เดียวกับ
// extractVoucherCode ใน lib/voucher.js (https โฮสต์จริง รหัส 6-64 ตัว)
function voucherLinkErrorTh(value, actionTh = 'ยืนยัน') {
  const clean = String(value || '').trim();
  if (!clean) return `วางลิงก์ซองอั่งเปาก่อนกด${actionTh} ยังไม่ได้หักเงินและซองยังไม่ถูกใช้`;
  let code = '';
  try {
    const url = new URL(clean);
    if (url.protocol === 'https:' && url.hostname === 'gift.truemoney.com') {
      code = url.searchParams.get('v') || '';
    }
  } catch {}
  if (!/^[A-Za-z0-9]{6,64}$/.test(code)) {
    return 'ลิงก์ซองอั่งเปาไม่ถูกต้อง วางลิงก์เต็มที่ขึ้นต้นด้วย https://gift.truemoney.com/campaign/?v=... ยังไม่ได้หักเงินและซองยังไม่ถูกใช้';
  }
  return '';
}

module.exports = {
  newOrderRef,
  topupRefForCode,
  isOrderRef,
  ORDER_REF_RE,
  orderPayPath,
  orderDueAmount,
  isPayableOrder,
  ORDER_PAYMENT_TTL_MS,
  paymentDeadlineAt,
  paymentDeadlineTextTh,
  voucherLinkErrorTh
};
