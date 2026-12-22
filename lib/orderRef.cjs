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

module.exports = { newOrderRef, topupRefForCode, isOrderRef, ORDER_REF_RE };
