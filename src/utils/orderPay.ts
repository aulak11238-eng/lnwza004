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
