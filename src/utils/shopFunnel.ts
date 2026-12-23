// ตัวเลข funnel ฝั่งเว็บ: ดูสินค้า / ใส่ตะกร้า เท่านั้น
// ขั้นสร้างออเดอร์ จ่ายสำเร็จ ได้สิทธิ์ เซิร์ฟเวอร์บันทึกเองจากออเดอร์จริง
// เก็บแค่รหัสเครื่องสุ่มในเครื่องนี้ ไม่เก็บชื่อ เบอร์ หรือข้อมูลส่วนตัวอื่น
// ส่งพลาดเงียบ ๆ ห้ามขวางการซื้อ

const DEVICE_KEY = 'meovv_funnel_device';

function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY) || '';
    if (!/^[a-z0-9-]{8,64}$/i.test(id)) {
      id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

export function recordShopFunnel(step: 'view_product' | 'add_cart', productId = ''): void {
  try {
    const body = JSON.stringify({
      step,
      ref: /^[A-Za-z0-9_-]{1,80}$/.test(productId) ? productId : '',
      deviceId: deviceId()
    });
    void fetch('/api/analytics/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body,
      keepalive: true
    }).catch(() => {});
  } catch {
    // นับตัวเลขไม่ได้ก็ซื้อต่อได้ปกติ
  }
}
