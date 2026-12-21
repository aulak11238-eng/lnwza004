// ตัวช่วยงานคลาวด์แบบร่าง: ตัดเวลาเมื่อค้าง แปลสาเหตุเป็นภาษาไทย
// กันกดซ้ำสร้างซ้ำ และทำรหัสแบบร่างคงที่จากเนื้อหาเดิม
// แยกเป็นไฟล์เล็กไม่พึ่ง Firebase จะได้เทสต์ตรง ๆ ได้

export class CloudTimeoutError extends Error {
  code = 'cloud/timeout';
  constructor(actionTh: string, timeoutMs: number) {
    super(`${actionTh}นานเกิน ${Math.round(timeoutMs / 1000)} วินาที เน็ตหรือคลาวด์ตอบช้า ลองกดอีกครั้งได้เลย แบบร่างในเครื่องยังอยู่`);
    this.name = 'CloudTimeoutError';
  }
}

// งานคลาวด์ต้องจบเสมอ สำเร็จหรือพัง ไม่ค้างให้ปุ่ม disabled เงียบ ๆ
export async function withCloudTimeout<T>(
  work: Promise<T>,
  timeoutMs: number,
  actionTh: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new CloudTimeoutError(actionTh, timeoutMs)), timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function errorCodeOf(err: unknown): string {
  const raw = err as { code?: unknown; message?: unknown } | null;
  const code = String(raw?.code || '');
  if (code) return code;
  // ข้อผิดพลาดจาก Firestore ฝั่งเราห่อเป็น JSON ใน message ดึงรหัสข้างในออกมา
  const message = String(raw?.message || err || '');
  const match = message.match(/"error"\s*:\s*"([^"]+)"/);
  return match ? match[1] : message;
}

// บอกสาเหตุเป็นภาษาไทยที่คนกดเข้าใจและรู้ว่าต้องทำอะไรต่อ
export function cloudErrorTh(err: unknown, actionTh: string): string {
  if (err instanceof CloudTimeoutError) return err.message;
  const code = errorCodeOf(err).toLowerCase();
  if (code.includes('popup-closed') || code.includes('cancelled-popup') || code.includes('user-cancelled')) {
    return `${actionTh}ไม่สำเร็จ หน้าต่างล็อกอิน Google ถูกปิดก่อนเชื่อมเสร็จ กดปุ่มคลาวด์แล้วล็อกอินให้จบอีกครั้งได้เลย`;
  }
  if (code.includes('popup-blocked')) {
    return `${actionTh}ไม่สำเร็จ เบราว์เซอร์บล็อกหน้าต่างล็อกอิน Google อนุญาตป๊อปอัปให้เว็บนี้แล้วกดอีกครั้ง`;
  }
  if (code.includes('unauthorized-domain') || code.includes('operation-not-allowed')) {
    return `${actionTh}ไม่สำเร็จ โดเมนเว็บนี้ยังไม่ได้รับอนุญาตให้ล็อกอินคลาวด์ ทีมงานต้องเพิ่มโดเมนในฝั่งคลาวด์ก่อน แบบร่างในเครื่องยังใช้ได้ปกติ`;
  }
  if (code.includes('permission-denied') || code.includes('insufficient-permission')) {
    return `${actionTh}ไม่สำเร็จ บัญชีคลาวด์นี้ไม่มีสิทธิ์เข้าถึงแบบร่างของตัวเอง ลองออกจากคลาวด์แล้วเชื่อมบัญชี Google เดิมอีกครั้ง`;
  }
  if (code.includes('not-signed-in') || code.includes('unauthenticated') || code.includes('user-token-expired')) {
    return `${actionTh}ไม่สำเร็จ เซสชันคลาวด์หมดหรือยังไม่ได้เชื่อมบัญชี กดปุ่มคลาวด์เพื่อเชื่อม Google ก่อน`;
  }
  if (code.includes('email-not-verified')) {
    return `${actionTh}ไม่สำเร็จ อีเมลบัญชี Google ยังไม่ยืนยัน ยืนยันอีเมลก่อนแล้วกดอีกครั้ง`;
  }
  if (code.includes('unavailable') || code.includes('network') || code.includes('failed to fetch') || code.includes('offline')) {
    return `${actionTh}ไม่สำเร็จ เน็ตหรือคลาวด์ติดต่อไม่ได้ตอนนี้ แบบร่างในเครื่องยังอยู่ เช็กเน็ตแล้วกดลองใหม่ได้เลย`;
  }
  if (code.includes('resource-exhausted') || code.includes('quota')) {
    return `${actionTh}ไม่สำเร็จ คลาวด์ชนเพดานการใช้งานชั่วคราว รอสักครู่แล้วกดลองใหม่ แบบร่างในเครื่องยังอยู่`;
  }
  if (code.includes('invalid-argument') || code.includes('data-loss')) {
    return `${actionTh}ไม่สำเร็จ ข้อมูลแบบร่างมีบางส่วนที่คลาวด์รับไม่ได้ ลองลดจำนวนห้อง/ยศแล้วบันทึกอีกครั้ง`;
  }
  return `${actionTh}ไม่สำเร็จ ลองกดอีกครั้ง ถ้ายังพังอยู่แบบร่างในเครื่องยังใช้ต่อได้ ไม่หายไปไหน`;
}

// รหัสคงที่จากชื่อ + เนื้อหา กดบันทึกซ้ำแบบเดิมได้รหัสเดิม
// ทั้งในเครื่องและบนคลาวด์จึงทับรายการเดิม ไม่เกิดแบบร่างซ้ำเป็นแถว
export function stableDraftId(name: string, payload: unknown): string {
  const text = `${String(name || '').trim()}\n${JSON.stringify(payload ?? null)}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  let hash2 = 0x01000193;
  for (let i = text.length - 1; i >= 0; i -= 1) {
    hash2 ^= text.charCodeAt(i);
    hash2 = Math.imul(hash2, 0x811c9dc5) >>> 0;
  }
  return `bp_${hash.toString(36)}${hash2.toString(36)}`;
}

// กดรัวระหว่างงานเดิมยังไม่จบ ใช้คำขอเดิมร่วมกัน ไม่ยิงซ้ำ
export function createInFlightGuard() {
  const running = new Map<string, Promise<unknown>>();
  return {
    run<T>(key: string, work: () => Promise<T>): Promise<T> {
      const existing = running.get(key);
      if (existing) return existing as Promise<T>;
      const promise = Promise.resolve()
        .then(work)
        .finally(() => {
          if (running.get(key) === promise) running.delete(key);
        });
      running.set(key, promise);
      return promise;
    },
    isRunning(key: string): boolean {
      return running.has(key);
    }
  };
}
