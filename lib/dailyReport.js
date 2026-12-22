import { isSimulatedOrder } from './simulatedOrder.js';

export function getBangkokDateKey(date = new Date()) {
  const bkk = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return bkk.toISOString().slice(0, 10);
}

export function buildDailySalesSummary(orders = [], dateKey = getBangkokDateKey()) {
  const list = Array.isArray(orders) ? orders : [];
  let ordersToday = 0;
  let paidCount = 0;
  let pendingSlips = 0;
  let failedAuto = 0;
  let revenueToday = 0;
  const productCounts = new Map();

  for (const o of list) {
    // ใบจำลองไม่ปนยอดขายจริง สลิปรอตรวจ และสินค้าขายดีในรายงานรายวัน
    if (isSimulatedOrder(o)) continue;
    if (o.status === 'pending_review') pendingSlips += 1;
    if (o.status === 'paid' && String(o.autoDeliverError || '').trim()) failedAuto += 1;
    if (!o.createdAt) continue;
    const d = new Date(o.createdAt);
    if (Number.isNaN(d.getTime())) continue;
    const oKey = getBangkokDateKey(d);
    if (oKey !== dateKey) continue;

    ordersToday += 1;
    if (o.status === 'paid' || o.status === 'delivered') {
      paidCount += 1;
      revenueToday += Number(o.paidAmount || o.price || 0);
      const label = String(o.title || 'สินค้า').slice(0, 48);
      productCounts.set(label, (productCounts.get(label) || 0) + 1);
    }
  }

  const topProducts = [...productCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([title, count]) => ({ title, count }));

  return {
    dateKey,
    ordersToday,
    paidCount,
    revenueToday: Math.round(revenueToday * 100) / 100,
    pendingSlips,
    failedAuto,
    topProducts
  };
}

export function buildDailySalesEmbed(summary) {
  const topLines = summary.topProducts.length
    ? summary.topProducts.map((p, idx) => `${idx + 1}. **${p.title}** (${p.count} ออเดอร์)`).join('\n')
    : 'ยังไม่มีรายการขายที่จ่ายแล้วในวันนี้';

  return {
    color: 0xe12d84,
    title: `📊 สรุปยอดขายประจำวัน (${summary.dateKey})`,
    fields: [
      { name: 'ยอดขายรวมวันนี้', value: `**฿${summary.revenueToday.toFixed(2)}**`, inline: true },
      { name: 'ออเดอร์ที่จ่ายแล้ว', value: `${summary.paidCount} / ${summary.ordersToday}`, inline: true },
      { name: 'สลิปรอตรวจ', value: `${summary.pendingSlips}`, inline: true },
      { name: 'ส่งออโต้พลาดค้างอยู่', value: `${summary.failedAuto}`, inline: true },
      { name: 'สินค้าขายดีวันนี้', value: topLines, inline: false }
    ],
    timestamp: new Date().toISOString()
  };
}

export function buildOrderTimelineSteps(order) {
  const status = String(order?.status || 'pending_payment');
  const serviceStatus = String(order?.serviceStatus || '');
  const isCancelled = status === 'cancelled' || status === 'refunded';

  const paidDone = ['pending_review', 'paid', 'delivered'].includes(status);
  const queuedDone = ['paid', 'delivered'].includes(status);
  const progressDone =
    status === 'delivered' ||
    serviceStatus === 'in_progress' ||
    serviceStatus === 'completed';
  const completeDone = status === 'delivered' || serviceStatus === 'completed';

  return {
    cancelled: isCancelled,
    steps: [
      { id: 'created', labelTh: 'รับคำสั่งซื้อ', labelEn: 'Order Created', done: true },
      { id: 'payment', labelTh: status === 'pending_review' ? 'รอแอดมินตรวจสลิป' : 'จ่ายเงิน', labelEn: status === 'pending_review' ? 'Slip Under Review' : 'Payment Verified', done: paidDone && status !== 'pending_review', active: status === 'pending_payment' || status === 'pending_review' },
      { id: 'queued', labelTh: 'เข้าคิวจัดส่ง', labelEn: 'Queued', done: queuedDone, active: queuedDone && !progressDone },
      { id: 'progress', labelTh: 'กำลังจัดส่ง', labelEn: 'In Progress', done: progressDone && completeDone, active: progressDone && !completeDone },
      { id: 'done', labelTh: 'เสร็จ', labelEn: 'Completed', done: completeDone, active: false }
    ]
  };
}
