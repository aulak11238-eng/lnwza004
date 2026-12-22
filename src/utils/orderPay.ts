// กลับไปจ่ายออเดอร์ใบเดิม: เกณฑ์เดียวกับ lib/orderRef.cjs ฝั่งเซิร์ฟเวอร์
// ลิงก์จ่ายพาเลขออเดอร์ไปหน้าเช็กออเดอร์ หน้าร้านอ่านแล้วเปิดใบนั้นให้เลย
// ไม่ใส่รหัสลับใบเสร็จลงลิงก์ คนเปิดต้องล็อกอินเจ้าของใบหรือกรอกรหัสเอง

export interface PayableOrderLike {
  ref?: string;
  source?: string;
  status?: string;
  price?: number;
  paidAmount?: number;
  paymentPlan?: string;
  depositPaid?: boolean;
  isTest?: boolean;
  payable?: boolean;
  testReason?: string;
  paymentMethod?: string;
  createdAt?: string;
  // เส้นตายจ่ายใบจริง เซิร์ฟเวอร์แนบมาให้ (paymentDeadlineAt) ช่องเดิม
  // expiresAt ในประวัติคือเส้นตายเดียวกัน ส่วนวันหมดอายุแพ็กอยู่ planInfo
  paymentDeadlineAt?: string;
  expiresAt?: string;
  slipRef?: string;
  slipImageUrl?: string;
}

export function orderDueAmount(order: PayableOrderLike | null | undefined): number {
  const due = Number(order?.price || 0) - Number(order?.paidAmount || 0);
  return Math.max(0, Math.round(due * 100) / 100);
}

// ใบที่โชว์ปุ่มจ่ายต่อ: รอจ่ายแล้วยังค้างยอด หรือจ่ายมัดจำแล้วเหลืองวดสุดท้าย
// รอตรวจสลิป จ่ายครบ ยกเลิก ไม่โชว์ปุ่มจ่ายซ้ำ
export function isPayableOrder(order: PayableOrderLike | null | undefined): boolean {
  if (!order || orderDueAmount(order) <= 0) return false;
  // ใบจำลองทุกช่องทางไม่มีปุ่มจ่ายเงินจริง ตัวกลางจุดเดียวคุมทุกหน้า
  // รวมใบเก่าที่ธง isTest หายแต่ป้ายเหตุผลหรือวิธีจ่ายบอกว่าจำลอง
  if (order.isTest === true || order.payable === false) return false;
  if (/(^|[^A-Za-z])TEST([^A-Za-z]|$)|จำลอง|ทดสอบ/i.test(`${order.testReason || ''} ${order.paymentMethod || ''}`)) return false;
  // ใบจำลองจาก Discord กับใบที่จ่ายจบจากต้นทางไม่มีปุ่มจ่ายต่อบนเว็บ
  // ประวัติรวมมาโชว์สถานะเฉย ๆ กันกดจ่ายเงินจริงผิดใบ
  if (['discord_test', 'discord_wallet', 'discord_xm'].includes(String(order.source || ''))) return false;
  if (order.status === 'pending_payment') return true;
  return order.status === 'paid' && order.paymentPlan === 'deposit_50' && Boolean(order.depositPaid);
}

export function orderPayPath(ref: string): string {
  const clean = String(ref || '').trim().toUpperCase();
  if (!clean) return '/store?tab=orders';
  return `/store?tab=orders&order=${encodeURIComponent(clean)}`;
}

// อ่านลิงก์จ่ายที่เปิดเข้ามา: แท็บออเดอร์กับเลขออเดอร์ที่ต้องเปิดให้
// เลขรูปแบบแปลกทิ้งไปเลย ไม่เอาไปค้นมั่ว
export function parseOrderPayLink(search: string): { tab: 'orders' | null; orderRef: string } {
  try {
    const params = new URLSearchParams(search || '');
    const rawRef = String(params.get('order') || '').trim().toUpperCase();
    const orderRef = /^[A-Z]{2,6}-[A-Z0-9-]{4,24}$/.test(rawRef) ? rawRef : '';
    const tab = params.get('tab') === 'orders' || orderRef ? 'orders' : null;
    return { tab, orderRef };
  } catch {
    return { tab: null, orderRef: '' };
  }
}

// เรียงประวัติออเดอร์บนจอ: ใบค้างจ่ายจริงเห็นก่อน ไม่จมใต้ใบปิดแล้ว
// หรือใบจำลองที่ใหม่กว่าในกล่องเลื่อน ลำดับเดียวกับฝั่งเซิร์ฟเวอร์
// จ่ายต่อได้จริง > รอตรวจ/จ่ายแล้วรอส่งของ > จำลองที่ยังค้าง > ปิดแล้ว
export function sortOrdersForHistory<T extends PayableOrderLike>(orders: T[] = []): T[] {
  const rank = (order: T): number => {
    if (isPayableOrder(order)) return 0;
    const active = order.status === 'pending_payment' || order.status === 'pending_review'
      || (order.status === 'paid' && orderDueAmount(order) > 0);
    if (!order.isTest && active) return 1;
    if (order.isTest && active) return 2;
    return 3;
  };
  return [...(orders || [])].sort((a, b) =>
    rank(a) - rank(b)
    || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

// เส้นตายจ่ายใบจริงที่ยังไม่จ่ายเลย: เซิร์ฟเวอร์คิดจากเวลาสร้างใบ + 24 ชั่วโมง
// หน้าเว็บใช้ค่าที่เซิร์ฟเวอร์ส่งมาก่อน ไม่มีค่อยคิดจากเวลาสร้างใบด้วยเกณฑ์
// เดียวกัน ใบจำลอง/จ่ายบางส่วน/ส่งสลิปแล้วไม่มีเส้นตายนี้ ห้ามโชว์มั่ว
export const ORDER_PAYMENT_TTL_MS = 24 * 60 * 60 * 1000;

export function paymentDeadlineAtOf(order: PayableOrderLike | null | undefined): string {
  if (!order || order.status !== 'pending_payment' || order.isTest) return '';
  if (Number(order.paidAmount || 0) > 0 || order.slipRef || order.slipImageUrl) return '';
  if (!isPayableOrder(order)) return '';
  const fromServer = String(order.paymentDeadlineAt || order.expiresAt || '');
  if (Number.isFinite(Date.parse(fromServer))) return new Date(Date.parse(fromServer)).toISOString();
  const createdMs = Date.parse(String(order.createdAt || ''));
  if (!Number.isFinite(createdMs)) return '';
  return new Date(createdMs + ORDER_PAYMENT_TTL_MS).toISOString();
}

function formatRemainingTh(ms: number): string {
  const totalMinutes = Math.max(0, Math.ceil(ms / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours} ชั่วโมง ${minutes} นาที`;
  if (hours > 0) return `${hours} ชั่วโมง`;
  return `${Math.max(1, minutes)} นาที`;
}

// ประโยคเดียวทุกหน้า: วันเวลาไทย เหลือเท่าไร หมดเวลาแล้วเกิดอะไร
// ใบจ่ายบางส่วนไม่มีเส้นตายยกเลิกอัตโนมัติ บอกตรง ๆ ไม่ปล่อยให้เดา
export function paymentDeadlineTextTh(
  order: PayableOrderLike | null | undefined,
  nowMs: number = Date.now()
): string {
  const deadline = paymentDeadlineAtOf(order);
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

// ตรวจลิงก์ซองก่อนยิงไปเซิร์ฟเวอร์: ว่าง/ผิดรูปแบบเตือนใต้ช่องทันที
// ไม่เงียบ ไม่หักเงิน ซองยังไม่ถูกใช้ เกณฑ์เดียวกับฝั่งเซิร์ฟเวอร์เป๊ะ
export function voucherLinkErrorTh(value: string, actionTh = 'ยืนยัน'): string {
  const clean = String(value || '').trim();
  if (!clean) return `วางลิงก์ซองอั่งเปาก่อนกด${actionTh} ยังไม่ได้หักเงินและซองยังไม่ถูกใช้`;
  let code = '';
  try {
    const url = new URL(clean);
    if (url.protocol === 'https:' && url.hostname === 'gift.truemoney.com') {
      code = url.searchParams.get('v') || '';
    }
  } catch { /* ลิงก์อ่านไม่ออกถือว่าผิดรูปแบบ */ }
  if (!/^[A-Za-z0-9]{6,64}$/.test(code)) {
    return 'ลิงก์ซองอั่งเปาไม่ถูกต้อง วางลิงก์เต็มที่ขึ้นต้นด้วย https://gift.truemoney.com/campaign/?v=... ยังไม่ได้หักเงินและซองยังไม่ถูกใช้';
  }
  return '';
}

// เตือนใต้ช่องทันทีที่วางลิงก์มั่ว ไม่รอถึงตอนกดยืนยัน ช่องว่างยังไม่เตือน
// กำลังพิมพ์ลิงก์ถูกอยู่ (เป็นส่วนต้นของลิงก์จริงหรือรหัสยังสั้น) ไม่เตือนกลางทาง
const VOUCHER_LINK_PREFIX = 'https://gift.truemoney.com/campaign/?v=';
export function voucherLinkLiveErrorTh(value: string): string {
  const clean = String(value || '').trim();
  if (!clean) return '';
  if (VOUCHER_LINK_PREFIX.startsWith(clean)) return '';
  if (clean.startsWith(VOUCHER_LINK_PREFIX)) {
    const code = clean.slice(VOUCHER_LINK_PREFIX.length);
    if (/^[A-Za-z0-9]{0,5}$/.test(code)) return '';
  }
  return voucherLinkErrorTh(clean);
}
