const DEFAULT_BASE_URL = 'https://api.tokenrouter.com/v1';
const DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash-1017-free';

function resolveCompletionsUrl(rawBase) {
  const clean = String(rawBase || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(clean)) return clean;
  if (/\/v1$/i.test(clean)) return `${clean}/chat/completions`;
  return `${clean}/v1/chat/completions`;
}

export function getAiConfig() {
  const apiKey = (process.env.TOKENROUTER_API_KEY || '').trim();
  const baseUrl = resolveCompletionsUrl(process.env.TOKENROUTER_BASE_URL || DEFAULT_BASE_URL);
  const model = (process.env.TOKENROUTER_MODEL || DEFAULT_MODEL).trim();
  return { configured: Boolean(apiKey), apiKey, baseUrl, model };
}

export async function callDeepSeek(messages, { temperature = 0.6, maxTokens = 700, timeoutMs = 15000 } = {}) {
  const { configured, apiKey, baseUrl, model } = getAiConfig();
  if (!configured) {
    return { ok: false, fallback: true, reason: 'ยังไม่ได้ตั้งค่า TOKENROUTER_API_KEY' };
  }
  try {
    const res = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens
      }),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const data = await res.json().catch(() => null);
    const content = data?.choices?.[0]?.message?.content;
    if (!res.ok || !content) {
      return {
        ok: false,
        fallback: true,
        reason: data?.error?.message || `TokenRouter HTTP ${res.status}`
      };
    }
    return { ok: true, model, content: String(content).trim() };
  } catch (err) {
    return { ok: false, fallback: true, reason: err.message };
  }
}

export function fallbackChatReply(question, stockList = []) {
  const q = String(question || '').toLowerCase();
  if (/สต็อก|stock|vip|ซื้อ|สินค้า|ราคา/.test(q)) {
    const lines = stockList.slice(0, 4).map(p => `• ${p.title} — ฿${p.price} (${p.unlimited ? 'พร้อมบริการ' : `เหลือ ${p.availableCount} ชิ้น`})`);
    return `รายการสินค้าของร้านตอนนี้ครับ:\n${lines.join('\n') || '• ดูรายการทั้งหมดได้ที่หน้า /store'}\n\nสามารถสั่งซื้อผ่านหน้าเว็บ /store หรือคำสั่ง /gifts ใน Discord ได้เลยครับ`;
  }
  if (/บอท|คำสั่ง|meovv|gifts|ai/.test(q)) {
    return 'บอทรองรับคำสั่ง /meovv (เปิด Studio & สร้างเซิร์ฟ), /gifts (ร้านกรอบโปรไฟล์ 24 ชม.), /stock (ซื้อสินค้าสต็อก/ยศ VIP) และ /ai (ถาม DeepSeek ใน Discord) ครับ';
  }
  return 'ระบบ AI ออนไลน์อยู่ในโหมด Fallback ชั่วคราว (ตั้งค่า TOKENROUTER_API_KEY เพื่อเปิดใช้งาน DeepSeek V4.1 Flash เต็มรูปแบบ) — คุณยังสามารถใช้งานสร้างเซิร์ฟ แต่งการ์ด และสั่งซื้อสินค้าใน /store ได้ครบทุกฟีเจอร์ครับ';
}

export function fallbackBlueprint(promptText) {
  const q = String(promptText || '').toLowerCase();
  const isGaming = /เกม|แคลน|valorant|rov|minecraft/.test(q);
  const isComm = /คุย|ชิล|คอมมู|เพื่อน|เพลง/.test(q);
  const themeColor = /ทอง|gold/.test(q) ? '#f0b232' : /ฟ้า|cyan|น้ำเงิน/.test(q) ? '#38bdf8' : '#e12d84';
  if (isGaming) {
    return {
      themeColor,
      cats: [
        { name: '🎮 หน้าหลัก & ยืนยันตัวตน', chs: [{ name: 'ยืนยันตัวตน', type: 'text', access: 'public', tag: 'verify' }, { name: 'ประกาศแคลน', type: 'text', access: 'member' }] },
        { name: '💬 พูดคุย & หาตี้', chs: [{ name: 'แชททั่วไป', type: 'text', access: 'member' }, { name: 'หาเพื่อนลงแรงค์', type: 'text', access: 'member' }, { name: 'ห้องตี้ 1', type: 'voice', access: 'member' }, { name: 'ห้องตี้ 2', type: 'voice', access: 'member' }] },
        { name: '🛡️ ทีมงาน', chs: [{ name: 'admin-logs', type: 'text', access: 'staff' }] }
      ],
      roles: [
        { name: '👑 Leader', color: '#ef4444', perm: 'admin' },
        { name: '🛡️ Staff', color: '#38bdf8', perm: 'staff' },
        { name: '🎮 Member', color: themeColor, perm: 'member' }
      ]
    };
  }
  if (isComm) {
    return {
      themeColor,
      cats: [
        { name: '🌸 ยินดีต้อนรับ', chs: [{ name: 'ยืนยันตัวตน', type: 'text', access: 'public', tag: 'verify' }, { name: 'แนะนำตัว', type: 'text', access: 'member' }] },
        { name: '☕ นั่งคุย & ฟังเพลง', chs: [{ name: 'คุยเล่น', type: 'text', access: 'member' }, { name: 'ห้องนั่งชิล', type: 'voice', access: 'member' }, { name: 'ห้องฟังเพลง', type: 'voice', access: 'member' }] },
        { name: '🛡️ ดูแลระบบ', chs: [{ name: 'admin-logs', type: 'text', access: 'staff' }] }
      ],
      roles: [
        { name: '👑 Owner', color: '#ef4444', perm: 'admin' },
        { name: '🌸 VIP', color: '#f59e0b', perm: 'vip' },
        { name: '✨ Member', color: themeColor, perm: 'member' }
      ]
    };
  }
  return {
    themeColor,
    cats: [
      { name: '📌 ข้อมูลร้าน & ยืนยันตัวตน', chs: [{ name: 'ยืนยันตัวตน', type: 'text', access: 'public', tag: 'verify' }, { name: 'กฎร้านค้า', type: 'text', access: 'public' }] },
      { name: '🛍️ สินค้า & ออเดอร์', chs: [{ name: 'หน้าร้าน-gifts', type: 'text', access: 'member' }, { name: 'เปิดตั๋วสั่งซื้อ', type: 'text', access: 'member', tag: 'ticket' }, { name: 'รีวิวลูกค้า', type: 'text', access: 'member' }] },
      { name: '🛡️ หลังบ้านแอดมิน', chs: [{ name: 'แจ้งเตือนเติมเงิน', type: 'text', access: 'staff' }, { name: 'admin-logs', type: 'text', access: 'staff' }] }
    ],
    roles: [
      { name: '👑 Owner', color: '#ef4444', perm: 'admin' },
      { name: '💎 VIP Customer', color: '#f59e0b', perm: 'vip' },
      { name: '🛍️ Member', color: themeColor, perm: 'member' }
    ]
  };
}
