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

module.exports = {
  newOrderRef,
  topupRefForCode,
  isOrderRef,
  ORDER_REF_RE,
  orderPayPath,
  orderDueAmount,
  isPayableOrder
};
