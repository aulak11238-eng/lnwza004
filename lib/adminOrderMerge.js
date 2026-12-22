// รวมออเดอร์ทุกทางให้แอดมินเห็นใบเดียวกับที่ลูกค้าเห็นใน Discord
// ออเดอร์ไม่ได้อยู่ตารางเดียว: ใบเว็บอยู่ web_orders ใบซื้อยศด้วยกระเป๋าเซิร์ฟ
// อยู่ guild_role_orders ใบร้านปลายทางอยู่ไฟล์ JSON ของบอท และใบจำลอง
// อยู่ test_orders เดิมหน้าแอดมินอ่านแค่ใบเว็บ ลูกค้าบอกเลขมาเลยค้นไม่เจอ
// ไฟล์นี้แปลงทุกใบเป็นรูปเดียวกับใบเว็บ เลขออเดอร์ใช้เลขเดิมเป๊ะ ไม่สร้างใหม่
// ใบจำลองติดธง isTest ไว้เสมอ แยกจากยอดขายจริงเหมือนเดิมทุกตัวเลข
import { walletRoleOrderToAdminOrder } from './guildOrderReconcile.js';

const money2 = value => Math.round((Number(value) || 0) * 100) / 100;

// สถานะใบยศกระเป๋าเซิร์ฟแปลงเป็นสถานะที่หน้าแอดมินรู้จัก
// คำไทยเดิมเก็บไว้ใน statusTh แอดมินเห็นคำเดียวกับแผงใน Discord
const WALLET_STATUS_MAP = {
  claimed: 'paid',
  granted: 'delivered',
  superseded: 'delivered',
  refunded: 'cancelled'
};

export function walletOrderForAdminList(order) {
  const base = walletRoleOrderToAdminOrder(order);
  if (!base) return null;
  return { ...base, rawStatus: base.status, status: WALLET_STATUS_MAP[base.status] || 'paid' };
}

// ใบร้านปลายทางใน Discord (ซื้อด้วยยอดกระเป๋าหลัก ส่งของจากปลายทาง)
export function xmOrderForAdminList(order, bucket = '') {
  if (!order?.ref) return null;
  const status = bucket === 'success' || order.status === 'success'
    ? 'delivered'
    : bucket === 'failed' || order.status === 'failed'
      ? 'cancelled'
      : 'pending_payment';
  const price = money2(order.price);
  const createdMs = Number(order.createdAt) || Date.parse(order.createdAt || '');
  return {
    ref: String(order.ref),
    source: 'discord_xm',
    channel: 'discord_xm',
    channelTh: 'ซื้อใน Discord ร้านปลายทาง',
    title: String(order.name || 'สินค้าร้านปลายทาง'),
    category: 'discord_xm',
    guildId: '',
    roleId: '',
    discordUserId: String(order.userId || order.discordUserId || ''),
    contact: String(order.username || ''),
    price,
    originalPrice: price,
    paidAmount: status === 'cancelled' ? 0 : price,
    status,
    rawStatus: String(order.status || bucket || ''),
    statusTh: status === 'delivered' ? 'ส่งแล้ว' : status === 'cancelled' ? 'ไม่สำเร็จ คืนเงินแล้ว' : 'กำลังทำรายการ',
    isTest: false,
    testReason: '',
    slipImageUrl: '',
    slipRef: '',
    slipBank: '',
    createdAt: Number.isFinite(createdMs) && createdMs > 0 ? new Date(createdMs).toISOString() : '',
    updatedAt: Number(order.updatedAt) > 0 ? new Date(Number(order.updatedAt)).toISOString() : ''
  };
}

const TEST_STATUS_MAP = {
  awaiting_slip: 'pending_payment',
  slip_submitted: 'pending_review',
  approved_test: 'delivered',
  delivered_test: 'delivered',
  rejected_test: 'cancelled',
  expired_test: 'cancelled',
  cancelled_test: 'cancelled'
};

const TEST_STATUS_TH = {
  awaiting_slip: 'รอสลิปจำลอง',
  slip_submitted: 'สลิปจำลองรอตรวจ',
  approved_test: 'อนุมัติสลิปจำลองแล้ว',
  delivered_test: 'เดินครบวงจำลองแล้ว',
  rejected_test: 'ปฏิเสธสลิปจำลองแล้ว',
  expired_test: 'ออเดอร์จำลองหมดเวลา',
  cancelled_test: 'ยกเลิกออเดอร์จำลองแล้ว'
};

// ใบจำลองจาก Discord โชว์เลข TEST- เดิมให้แอดมินค้นเจอ
// แต่ติดธงจำลองชัด ๆ ไม่นับเป็นยอดขายจริงและไม่มอบของจริง
export function testOrderForAdminList(order) {
  if (!order?.ref) return null;
  const rawStatus = String(order.status || '');
  const price = money2(order.price);
  return {
    ref: String(order.ref),
    source: 'discord_test',
    channel: 'discord_test',
    channelTh: 'ออเดอร์จำลองใน Discord',
    title: String(order.itemTitle || order.item_title || 'ออเดอร์จำลอง'),
    category: 'guild_role',
    guildId: String(order.guildId || order.guild_id || ''),
    roleId: String(order.roleId || order.role_id || ''),
    discordUserId: String(order.buyerId || order.buyer_id || ''),
    contact: '',
    price,
    originalPrice: price,
    paidAmount: 0,
    status: TEST_STATUS_MAP[rawStatus] || 'pending_payment',
    rawStatus,
    statusTh: TEST_STATUS_TH[rawStatus] || 'ออเดอร์จำลอง',
    isTest: true,
    testReason: 'สร้างในโหมดจำลอง ไม่โอนเงินจริงและไม่มอบของจริง',
    slipImageUrl: '',
    slipRef: '',
    slipBank: '',
    createdAt: String(order.createdAt || order.created_at || ''),
    updatedAt: String(order.updatedAt || order.updated_at || '')
  };
}

// รวมทุกทางเรียงใหม่สุดก่อน เลขซ้ำเก็บใบแรก (ใบเว็บมาก่อนเสมอ)
// เพราะใบเดียวกันอาจโผล่ทั้งตารางเว็บและสำเนาของบอท
export function mergeAdminOrders(groups = [], limit = 400) {
  const seen = new Set();
  const merged = [];
  for (const group of groups) {
    for (const order of group || []) {
      if (!order?.ref || seen.has(order.ref)) continue;
      seen.add(order.ref);
      merged.push(order);
    }
  }
  merged.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return merged.slice(0, Math.max(1, Math.round(Number(limit) || 400)));
}

function tableExists(db, name) {
  try {
    return Boolean(db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
    ).get(name));
  } catch {
    return false;
  }
}

// อ่านใบยศกระเป๋าเซิร์ฟทุกเซิร์ฟและใบจำลองจากฐานเดียวกับเว็บ
// ตารางยังไม่มี (บอทยังไม่เคยสร้าง) คืนรายการว่าง ไม่ทำให้หน้าแอดมินพัง
export function readExtraAdminOrders(db, limit = 200) {
  const capped = Math.min(300, Math.max(1, Math.round(Number(limit) || 200)));
  const walletOrders = [];
  const testOrders = [];
  if (!db || typeof db.prepare !== 'function') return { walletOrders, testOrders };
  try {
    if (tableExists(db, 'guild_role_orders')) {
      walletOrders.push(...db.prepare(
        'SELECT * FROM guild_role_orders ORDER BY created_at DESC, id DESC LIMIT ?'
      ).all(capped).map(walletOrderForAdminList).filter(Boolean));
    }
  } catch { /* อ่านไม่ได้ให้หน้าแอดมินโชว์ใบเว็บต่อ */ }
  try {
    if (tableExists(db, 'test_orders')) {
      testOrders.push(...db.prepare(
        'SELECT * FROM test_orders ORDER BY created_at DESC LIMIT ?'
      ).all(capped).map(testOrderForAdminList).filter(Boolean));
    }
  } catch { /* เหมือนด้านบน */ }
  return { walletOrders, testOrders };
}
