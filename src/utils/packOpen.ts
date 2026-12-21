// เปิดซองการ์ดฝั่งหน้าเว็บ: กันกดซ้ำ กันเน็ตหลุดแล้วหักเหรียญสองรอบ
// รหัสซอง (pullId) สร้างครั้งเดียวและเก็บไว้จนเซิร์ฟเวอร์ตอบสำเร็จ
// ถ้าเน็ตหลุดกลางทาง กดลองใหม่จะใช้รหัสเดิม เซิร์ฟเวอร์จึงไม่เปิดซองซ้ำ

export interface PullIdStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PULL_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export function pendingPullKey(userId: string): string {
  const clean = String(userId || '').replace(/[^0-9A-Za-z_-]/g, '');
  return `meovv_luma_pending_pull_${clean || 'guest'}`;
}

/** เอารหัสซองที่ค้างอยู่ หรือสร้างใหม่แล้วเก็บไว้ก่อนยิงคำขอ */
export function getOrCreatePendingPullId(
  storage: PullIdStorage,
  userId: string,
  createId: () => string
): string {
  const key = pendingPullKey(userId);
  try {
    const saved = storage.getItem(key) || '';
    if (PULL_ID_PATTERN.test(saved)) return saved;
  } catch {}
  const fresh = createId();
  try {
    storage.setItem(key, fresh);
  } catch {}
  return fresh;
}

/** เซิร์ฟเวอร์ตอบแล้ว (สำเร็จ หรือบอกว่ารหัสนี้บันทึกไปแล้ว) ค่อยล้างรหัสค้าง */
export function clearPendingPullId(storage: PullIdStorage, userId: string): void {
  try {
    storage.removeItem(pendingPullKey(userId));
  } catch {}
}

/** คำตอบแบบนี้แปลว่าซองถูกบันทึกไปแล้วรอบก่อน ไม่ใช่เปิดไม่สำเร็จ */
export function isAlreadyRecordedPull(errorText: string): boolean {
  return /ถูกบันทึกไปแล้ว|กันเปิดซ้ำ/.test(String(errorText || ''));
}

/** จังหวะเฉลยทีละใบ ใบสุดท้ายรอนานสุด ให้ลุ้นก่อนเห็นใบดีที่สุด */
export function revealDelayMs(index: number, total: number): number {
  const safeIndex = Math.max(0, index);
  const isLast = total > 0 && safeIndex === total - 1;
  return 650 + safeIndex * 620 + (isLast && total > 1 ? 450 : 0);
}
