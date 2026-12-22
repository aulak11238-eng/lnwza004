import type { WebOrder } from '../types';

export function isSimulatedReceiptOrder(order: Partial<WebOrder> | null | undefined): boolean {
  if (!order) return false;
  return Boolean(
    order.isTest || /^TEST-/i.test(String(order.ref || ''))
    || /^TEST-SLIP-/i.test(String(order.slipRef || ''))
    || String(order.status || '').endsWith('_test')
    || /(^|[^A-Za-z])TEST([^A-Za-z]|$)|จำลอง|ทดสอบ/i.test(String(order.testReason || ''))
    || /(^|[^A-Za-z])TEST([^A-Za-z]|$)|จำลอง|ทดสอบ/i.test(String(order.couponCode || ''))
  );
}

export function formatReceiptFilename(ref: string, simulated = false): string {
  const safe = String(ref || 'order').replace(/[^a-zA-Z0-9_-]/g, '');
  return `meovv-${simulated ? 'simulated-receipt' : 'receipt'}-${safe || 'order'}.png`;
}

export function downloadReceiptImage(order: WebOrder, deliveredText = ''): boolean {
  try {
    const canvas = document.createElement('canvas');
    const width = 720;
    const height = 480;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    // Carbon Studio backdrop
    ctx.fillStyle = '#07070b';
    ctx.fillRect(0, 0, width, height);

    const grad = ctx.createRadialGradient(580, 60, 20, 580, 60, 320);
    grad.addColorStop(0, 'rgba(225, 45, 132, 0.28)');
    grad.addColorStop(1, 'rgba(7, 7, 11, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Outer glass card frame
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(28, 28, width - 56, height - 56, 28);
    ctx.fill();
    ctx.stroke();

    // Header
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
    const simulated = isSimulatedReceiptOrder(order);
    ctx.fillText(simulated ? 'meovv · ใบจำลอง ไม่ใช่ใบเสร็จเงินจริง' : 'meovv · ใบเสร็จคำสั่งซื้อ', 56, 82);

    ctx.fillStyle = '#a1a1aa';
    ctx.font = '14px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
    const createdStr = order.createdAt
      ? new Date(order.createdAt).toLocaleString('th-TH')
      : new Date().toLocaleString('th-TH');
    ctx.fillText(`วันที่ออกใบเสร็จ: ${createdStr}`, 56, 110);

    // Status pill text
    const statusMap: Record<string, { label: string; color: string }> = {
      delivered: { label: 'ส่งแล้ว', color: '#34d399' },
      paid: { label: 'จ่ายแล้ว', color: '#34d399' },
      pending_review: { label: 'รับสลิปแล้ว · รอตรวจ', color: '#fbbf24' },
      pending_payment: { label: 'รอจ่ายเงิน', color: '#f4f4f5' }
    };
    const st = simulated
      ? { label: 'จำลอง ไม่นับยอดขายจริง', color: '#fbbf24' }
      : (statusMap[order.status] || { label: order.status, color: '#e4e4e7' });
    ctx.fillStyle = st.color;
    ctx.font = 'bold 16px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(st.label, width - 56, 82);
    ctx.textAlign = 'left';

    // Hairline divider
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(56, 134);
    ctx.lineTo(width - 56, 134);
    ctx.stroke();

    // Order Ref & Receipt Secret
    ctx.fillStyle = '#a1a1aa';
    ctx.font = '13px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
    ctx.fillText('เลขออเดอร์', 56, 170);
    ctx.fillText('รหัสใบเสร็จ (ใช้ค้นหาทีหลัง)', 360, 170);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px "JetBrains Mono", monospace';
    ctx.fillText(order.ref || '-', 56, 198);
    ctx.fillText(order.receiptSecret || '-', 360, 198);

    // Product title
    ctx.fillStyle = '#a1a1aa';
    ctx.font = '13px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
    ctx.fillText('รายการสินค้า / บริการ', 56, 246);

    ctx.fillStyle = '#f4f4f5';
    ctx.font = 'bold 18px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
    const safeTitle = String(order.title || 'สินค้า').slice(0, 48);
    ctx.fillText(safeTitle, 56, 274);

    if (order.couponCode && Number(order.discountAmount || 0) > 0) {
      ctx.fillStyle = '#34d399';
      ctx.font = '13px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
      ctx.fillText(`คูปอง ${order.couponCode} ลด ฿${order.discountAmount}`, 56, 300);
    }

    // Paid summary box
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.beginPath();
    ctx.roundRect(56, 326, width - 112, 76, 18);
    ctx.fill();

    ctx.fillStyle = '#a1a1aa';
    ctx.font = '13px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
    ctx.fillText(simulated ? 'ยอดเงินจริง (ใบจำลอง)' : 'ยอดสุทธิ', 78, 356);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px "JetBrains Mono", monospace';
    ctx.fillText(simulated ? '฿0 · ไม่ได้โอนเงินจริง' : `฿${Number(order.price || 0).toLocaleString('th-TH')}`, 78, 386);

    if (deliveredText) {
      ctx.fillStyle = '#6ee7b7';
      ctx.font = '12px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`ข้อมูลที่ได้รับ: ${String(deliveredText).replace(/\s+/g, ' ').slice(0, 32)}`, width - 78, 376);
      ctx.textAlign = 'left';
    }

    ctx.fillStyle = '#71717a';
    ctx.font = '12px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
    ctx.fillText(simulated ? 'ภาพนี้เป็นใบจำลองเท่านั้น ใช้เป็นหลักฐานการจ่ายเงินจริงไม่ได้' : 'เก็บภาพนี้ไว้เป็นหลักฐาน · ใช้เลขออเดอร์กับรหัสใบเสร็จเช็กสถานะที่เว็บได้', 56, 434);

    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = formatReceiptFilename(order.ref, simulated);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  } catch {
    return false;
  }
}
