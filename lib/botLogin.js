// botLogin.js — แยกสาเหตุบอทล็อกอิน Discord ไม่สำเร็จให้ชัด
// เดิมทุกความพลาดที่ไม่ใช่ค้างถูกนับเป็นเรื่องแก้เองไม่ได้ โฮสต์เลยหยุด
// ลองเชื่อมตลอดไปทั้งที่บางครั้งแค่เน็ตสะดุด ส่วนที่ค้างก็ไม่บอกสาเหตุ
// ขึ้นสถานะ ผู้ใช้เห็นแค่วนรอเชื่อมโดยไม่รู้ว่าติดอะไร
// กติกา: กุญแจใช้ไม่ได้กับสิทธิ์อ่านข้อมูลที่ยังไม่เปิดสวิตช์ ลองซ้ำเอง
// ไม่ช่วย ต้องรอคนแก้ก่อน ที่เหลือถือว่าชั่วคราว ลองใหม่แบบเว้นระยะ

// กุญแจที่วางในที่เก็บลับมักติดเครื่องหมายคำพูด คำนำหน้า Bot หรือบรรทัดใหม่
// มาด้วย ค่าเดิมใช้ล็อกอินไม่ได้ทั้งที่กุญแจจริงถูก ล้างเฉพาะส่วนเกินพวกนี้
// ไม่เดา ไม่เติม และไม่เก็บค่าไว้ที่ไหน
export function cleanBotToken(raw) {
  let value = String(raw || '').trim();
  if (!value || value.includes('ใส่โทเคน')) return '';
  value = value.replace(/^["']+|["']+$/g, '').trim();
  value = value.replace(/^bot\s+/i, '').trim();
  value = value.replace(/\s+/g, '');
  return value;
}

export function classifyBotLoginError(err) {
  const message = String(err?.message || err || '');
  const lower = message.toLowerCase();
  const code = String(err?.code || '');

  if (/disallowed intents|privileged intent/.test(lower) || code === '4014') {
    return {
      kind: 'intents', fatal: false,
      messageTh: 'Discord ยังไม่เปิดสวิตช์สิทธิ์อ่านสมาชิกและข้อความให้บอทตัวนี้ ระบบสลับไปโหมดพื้นฐานให้ปุ่มและคำสั่งใช้ได้ก่อน เปิดสวิตช์ Server Members กับ Message Content ในหน้า Bot ของ Discord Developer Portal แล้วกดลองเชื่อมใหม่เพื่อใช้ครบทุกอย่าง'
    };
  }
  if (/ค้างเกิน|timed?\s?out|timeout/.test(lower)) {
    return {
      kind: 'timeout', fatal: false,
      messageTh: 'เชื่อมต่อ Discord ค้างนานผิดปกติ (อาจมีบอทอีกตัวใช้กุญแจเดียวกันอยู่ หรือ Discord จำกัดการล็อกอินชั่วคราว) ระบบเว้นระยะแล้วลองใหม่ให้เอง ปุ่มใน Discord จะยังไม่ตอบจนกว่าจะเชื่อมติด'
    };
  }
  if (/invalid token|token.*invalid|incorrect login|an invalid token was provided|tokeninvalid/.test(lower) || code === 'TokenInvalid' || code === '401') {
    return {
      kind: 'token', fatal: true,
      messageTh: 'กุญแจบอทใช้ไม่ได้ Discord ปฏิเสธการล็อกอิน เปลี่ยนกุญแจใหม่ในที่เก็บลับของเซิร์ฟเวอร์ (ชื่อ DISCORD_BOT_TOKEN) แล้วกดลองเชื่อมใหม่ ห้ามวางกุญแจในแชตหรือไฟล์ ปุ่มใน Discord จะยังไม่ตอบจนกว่าจะแก้'
    };
  }
  if (/429|rate limit|1015|too many requests/.test(lower) || code === '429') {
    return {
      kind: 'rate_limit', fatal: false,
      messageTh: 'Discord จำกัดการล็อกอินชั่วคราวเพราะลองเชื่อมถี่เกินไป ระบบเว้นระยะยาวขึ้นแล้วลองใหม่ให้เอง อย่ากดลองเชื่อมรัว ๆ จะยิ่งช้า ปุ่มใน Discord จะยังไม่ตอบจนกว่าจะเชื่อมติด'
    };
  }
  if (/econnreset|econnrefused|enotfound|eai_again|fetch failed|socket|network|websocket|gateway|502|503|504/.test(lower)) {
    return {
      kind: 'network', fatal: false,
      messageTh: `เชื่อมต่อ Discord ไม่สำเร็จชั่วคราว (${message.slice(0, 120)}) ระบบเว้นระยะแล้วลองใหม่ให้เอง ปุ่มใน Discord จะยังไม่ตอบจนกว่าจะเชื่อมติด`
    };
  }
  return {
    kind: 'unknown', fatal: false,
    messageTh: `บอทล็อกอินไม่สำเร็จ (${message.slice(0, 160) || 'ไม่ทราบสาเหตุ'}) ระบบเว้นระยะแล้วลองใหม่ให้เอง ถ้ายังไม่ติดให้ตรวจกุญแจในที่เก็บลับแล้วกดลองเชื่อมใหม่`
  };
}

// ระยะรอเชื่อมใหม่: เริ่ม 3 วิ โตขึ้นเรื่อย ๆ แต่ไม่เกิน 60 วิ
// เดิมโตถึง 5 นาที ผู้ใช้รอเงียบจนคิดว่าระบบหยุดทำงาน
export function botReconnectDelayMs(attempts) {
  const n = Math.max(1, Number(attempts) || 1);
  return Math.min(60000, 3000 * Math.pow(2, n - 1));
}

// ตัดรหัสลับออกจากข้อความพังก่อนโชว์บนสถานะ/บันทึก รูปแบบต้องตรงกับ
// sanitizeErrorText ใน bot/fatal.js (ฝั่งบอทเป็น CommonJS โหลดตัวนี้
// แบบซิงก์ก่อนพังไม่ได้ จึงมีสำเนาเล็ก ๆ ไว้ที่นั่น)
export function sanitizeBotErrorText(raw) {
  return String(raw ?? '')
    .replace(/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{20,}/g, '[ตัดกุญแจออก]')
    .replace(/\b(Bot|Bearer)\s+\S+/gi, '$1 [ตัดกุญแจออก]')
    .replace(/\b(token|api[-_ ]?key|secret|password)\s*[:=]\s*\S+/gi, '$1=[ตัดออก]')
    .replace(/[A-Za-z0-9_-]{40,}/g, '[ตัดออก]')
    .replace(/\s+/g, ' ')
    .trim();
}

// บอทตายโดยไม่ส่งสาเหตุมาทาง IPC (เช่น ไฟล์ระบบหาย ตายก่อนติดตั้ง
// ตัวดักพัง) หยิบบรรทัด stderr ที่บอกสาเหตุจริงมาโชว์แทนข้อความ
// ทั่วไปลอย ๆ ข้ามบรรทัดกองซ้อน/ตัวชี้ตำแหน่งที่อ่านไม่รู้เรื่อง
export function botStderrCause(lines) {
  const list = (Array.isArray(lines) ? lines : []).map(l => sanitizeBotErrorText(l)).filter(Boolean);
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const line = list[i];
    if (/^(at\s|node:|Require stack:|- |\^|throw err)/.test(line)) continue;
    if (/error|cannot find|ไม่พบ|หยุดทำงาน|failed/i.test(line)) return line.slice(0, 240);
  }
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (!/^(at\s|node:|Require stack:|- |\^|throw err)/.test(list[i])) return list[i].slice(0, 240);
  }
  return '';
}
