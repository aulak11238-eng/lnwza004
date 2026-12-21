// botStatus.js — สถานะบอทชุดเดียวใช้ทุกจุด (เว็บ สถานะสาธารณะ หลังบ้าน)
// เดิมแต่ละจุดตัดสินเอง: โปรเซสยังอยู่ก็โชว์ออนไลน์ ทั้งที่ยังล็อกอินไม่เสร็จ
// หรือค้างเงียบไปแล้ว ผู้ใช้เลยเห็นไม่ตรงกันและปุ่มใน Discord ไม่ตอบโดยไม่รู้เหตุ
// กติกาง่าย ๆ: ออนไลน์จริงต้องล็อกอินเสร็จ (มีชื่อบอท) และส่งสัญญาณชีพสด ๆ

export const BOT_HEARTBEAT_STALE_MS = 90 * 1000;
export const BOT_STARTING_SLOW_MS = 60 * 1000;

const timeMs = value => {
  if (!value) return null;
  const ms = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

// runtime คือของ lib/botManager.js: running, botTag, startedAt,
// lastHeartbeatAt, reconnectAt, reconnectAttempts, manualStop, lastError
export function deriveBotStatus(runtime = {}, { hasToken = true, nowMs = Date.now() } = {}) {
  const running = Boolean(runtime.running);
  const botTag = String(runtime.botTag || '');
  const heartbeatMs = timeMs(runtime.lastHeartbeatAt);
  const heartbeatAgeMs = heartbeatMs === null ? null : Math.max(0, nowMs - heartbeatMs);
  const startedMs = timeMs(runtime.startedAt);
  const startingAgeMs = startedMs === null ? null : Math.max(0, nowMs - startedMs);
  const reconnectMs = timeMs(runtime.reconnectAt);
  const lastError = String(runtime.lastError || '').slice(0, 300);
  const base = {
    online: false,
    running,
    botTag: botTag || null,
    heartbeatAt: runtime.lastHeartbeatAt || null,
    heartbeatAgeMs,
    reconnectAttempts: Number(runtime.reconnectAttempts) || 0,
    reconnectAt: runtime.reconnectAt || null,
    lastError
  };

  if (!hasToken) {
    return {
      ...base, state: 'no_token', labelTh: 'ยังไม่ได้ตั้งกุญแจบอท', canRetry: false,
      messageTh: 'บอทยังเริ่มไม่ได้ เพราะยังไม่ได้ใส่กุญแจบอทในที่เก็บลับของเซิร์ฟเวอร์ ใส่แล้วกดลองเชื่อมใหม่ได้เลย ปุ่มใน Discord จะยังไม่ตอบจนกว่าบอทจะออนไลน์'
    };
  }
  if (running && botTag && heartbeatAgeMs !== null && heartbeatAgeMs <= BOT_HEARTBEAT_STALE_MS) {
    return {
      ...base, state: 'online', online: true, labelTh: 'ออนไลน์', canRetry: false,
      messageTh: `บอทออนไลน์อยู่ (${botTag}) กดปุ่มใน Discord ได้เลย`
    };
  }
  if (running && botTag) {
    // ล็อกอินเคยเสร็จแต่สัญญาณชีพเงียบ: ถือว่าไม่ตอบแล้ว ไม่โชว์ออนไลน์หลอก ๆ
    return {
      ...base, state: 'stale', labelTh: 'บอทค้าง ไม่ตอบ', canRetry: true,
      messageTh: 'บอทเคยออนไลน์แต่เงียบไปพักหนึ่งแล้ว ปุ่มใน Discord อาจไม่ตอบ กดลองเชื่อมใหม่ได้เลย ระบบจะปิดตัวที่ค้างแล้วเชื่อมให้ใหม่'
    };
  }
  if (running) {
    const slow = startingAgeMs !== null && startingAgeMs > BOT_STARTING_SLOW_MS;
    return {
      ...base, state: 'starting', labelTh: slow ? 'เชื่อมต่อช้าผิดปกติ' : 'กำลังเชื่อมต่อ', canRetry: slow,
      messageTh: slow
        ? `บอทพยายามเชื่อมต่อนานผิดปกติและยังไม่พร้อม ปุ่มใน Discord จะยังไม่ตอบ${lastError ? ` สาเหตุล่าสุด: ${lastError}` : ''} กดลองเชื่อมใหม่ได้เลย`
        : 'บอทกำลังเชื่อมต่อ Discord รอสักครู่ ปุ่มใน Discord จะเริ่มตอบเมื่อสถานะเปลี่ยนเป็นออนไลน์'
    };
  }
  if (runtime.fatalError) {
    // สาเหตุที่ลองซ้ำเองไม่ช่วย เช่น กุญแจใช้ไม่ได้ บอกตรง ๆ รอคนแก้
    // ไม่วนเชื่อมเงียบ ๆ และไม่โชว์แค่คำว่าออฟไลน์ลอย ๆ
    return {
      ...base, state: 'fatal', labelTh: 'เชื่อมไม่ได้ ต้องแก้ก่อน', canRetry: true,
      messageTh: lastError || 'บอทเชื่อมไม่ได้และลองซ้ำเองไม่ช่วย ตรวจกุญแจบอทในที่เก็บลับของเซิร์ฟเวอร์แล้วกดลองเชื่อมใหม่ ปุ่มใน Discord จะยังไม่ตอบจนกว่าจะแก้'
    };
  }
  if (reconnectMs !== null && reconnectMs > nowMs) {
    const waitSec = Math.max(1, Math.ceil((reconnectMs - nowMs) / 1000));
    return {
      ...base, state: 'reconnecting', labelTh: 'รอเชื่อมใหม่อัตโนมัติ', canRetry: true,
      messageTh: `บอทหลุดการเชื่อมต่อ ระบบจะลองเชื่อมเองในอีกประมาณ ${waitSec} วินาที ระหว่างนี้ปุ่มใน Discord จะไม่ตอบ${lastError ? ` สาเหตุล่าสุด: ${lastError}` : ''} กดลองเชื่อมใหม่เพื่อเริ่มทันทีก็ได้`
    };
  }
  if (runtime.manualStop) {
    return {
      ...base, state: 'stopped', labelTh: 'ปิดอยู่', canRetry: true,
      messageTh: 'บอทถูกปิดอยู่ ปุ่มใน Discord จะไม่ตอบ กดลองเชื่อมใหม่หรือเปิดบอทเพื่อเริ่มอีกครั้ง'
    };
  }
  return {
    ...base, state: 'offline', labelTh: 'ออฟไลน์', canRetry: true,
    messageTh: lastError
      ? `บอทออฟไลน์ ปุ่มใน Discord จะไม่ตอบ สาเหตุล่าสุด: ${lastError} กดลองเชื่อมใหม่ได้เลย`
      : 'บอทออฟไลน์ ปุ่มใน Discord จะไม่ตอบ กดลองเชื่อมใหม่ได้เลย'
  };
}

// ข้อความสั้นสำหรับตอบกลับทันทีเมื่อสั่งงานผ่านเว็บแล้วบอทไม่พร้อม
// บอกชัดว่าเกิดอะไรและกดอะไรต่อ ไม่ปล่อยให้รอเงียบ ๆ
export function botNotReadyMessage(status) {
  if (!status || status.online) return '';
  return status.messageTh || 'บอทยังไม่พร้อม กดลองเชื่อมใหม่ในหน้าสถานะบอทก่อนนะ';
}
