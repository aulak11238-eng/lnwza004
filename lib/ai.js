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
    const reportedTokens = Number(data?.usage?.total_tokens || 0);
    const promptChars = (messages || []).reduce((acc, m) => acc + String(m?.content || '').length, 0);
    const tokensUsed = reportedTokens > 0 ? reportedTokens : Math.max(10, Math.ceil((promptChars + String(content).length) / 3));
    return { ok: true, model, content: String(content).trim(), tokensUsed };
  } catch (err) {
    return { ok: false, fallback: true, reason: err.message };
  }
}

export function fallbackChatReply(question, stockList = []) {
  const q = String(question || '').toLowerCase();
  if (/สต็อก|stock|ซื้อ|สินค้า|ราคา|บริการ/.test(q)) {
    const lines = stockList.slice(0, 4).map(p => `• ${p.title} — ฿${p.price} (${p.unlimited ? 'พร้อมบริการ' : `เหลือ ${p.availableCount}`})`);
    return `${lines.join('\n') || 'เลือกดูสินค้าทั้งหมดได้ที่หน้า /store เลย'}\n\nกดสั่งผ่านหน้าเว็บ /store ชำระด้วยซองอั่งเปา, PromptPay QR หรือยอดกระเป๋าได้ทันที`;
  }
  if (/บอท|คำสั่ง|meovv|ai|จัดเซิร์ฟ/.test(q)) {
    return 'ใน Discord มี /meovv ไว้สร้างห้อง-ยศจากหน้าเว็บ และ /stock รับคีย์สินค้าหรือสั่งงานบริการได้ทันทีหลังโอน';
  }
  return 'สอบถามรายการสินค้าดิจิทัล บริการจัดเซิร์ฟ Discord Studio หรือวิธีโอน/สแกนสลิป ถามตรงนี้ได้เลย';
}

export function ensureVoiceChannelsWhenRequested(blueprint, promptText) {
  if (!blueprint || !Array.isArray(blueprint.cats) || !blueprint.cats.length) return blueprint;
  const q = String(promptText || '').toLowerCase();
  const wantsVoice = /เสียง|voice|vc\b|พูดคุย|ห้องคุยเสียง|ฟังเพลง|โทร|call|lounge|คุยเล่น|ไมค์|สตรีม|stream/.test(q);
  if (!wantsVoice) return blueprint;

  const numMatch = q.match(/(?:เสียง|voice|vc)\s*(\d+)\s*(?:ห้อง)?|(\d+)\s*(?:ห้องเสียง|ห้องพูดคุย|voice)/);
  const requestedCount = numMatch ? Math.max(1, Math.min(6, Number(numMatch[1] || numMatch[2]) || 2)) : 2;

  const existingVoiceCount = blueprint.cats.reduce(
    (sum, cat) => sum + (Array.isArray(cat.chs) ? cat.chs.filter(ch => ch?.type === 'voice').length : 0),
    0
  );
  if (existingVoiceCount >= requestedCount) return blueprint;

  const missing = requestedCount - existingVoiceCount;
  const nextCats = blueprint.cats.map(c => ({
    ...c,
    chs: Array.isArray(c.chs) ? [...c.chs] : []
  }));
  const voiceNames = [
    '🔊・ห้องพูดคุยเสียง 01',
    '🔊・ห้องพูดคุยเสียง 02',
    '🎵・ห้องฟังเพลง ʟᴏғɪ',
    '🎮・ห้องเล่นเกม ᴠᴏɪᴄᴇ',
    '🫧・ห้องชิลล์คุยเล่น',
    '📡・ห้องสตรีม / ดูจอ'
  ];
  let targetCat = nextCats.find(c => /voice|vc|lounge|comms|คุย|ชิล|เสียง|เพลง|ทั่วไป|community/i.test(c.name || ''));
  if (!targetCat) {
    targetCat = { name: '✦ ━━ 『 ᴠᴏɪᴄᴇ ʟᴏᴜɴɢᴇ 』 ━━ ✦', chs: [] };
    const insertIdx = Math.max(1, nextCats.length - 1);
    nextCats.splice(insertIdx, 0, targetCat);
  }
  for (let i = 0; i < missing; i += 1) {
    const label = voiceNames[(existingVoiceCount + i) % voiceNames.length];
    targetCat.chs.push({ name: label, type: 'voice', access: 'member' });
  }
  return { ...blueprint, cats: nextCats };
}

export function fallbackBlueprint(promptText) {
  const q = String(promptText || '').toLowerCase();
  const isGaming = /เกม|แคลน|valorant|rov|minecraft/.test(q);
  const isComm = /คุย|ชิล|คอมมู|เพื่อน|เพลง/.test(q);
  const themeColor = /ทอง|gold/.test(q) ? '#f0b232' : /ฟ้า|cyan|น้ำเงิน/.test(q) ? '#38bdf8' : '#e12d84';
  if (isGaming) {
    return ensureVoiceChannelsWhenRequested({
      themeColor,
      cats: [
        {
          name: '【 ʜᴇᴀᴅǫᴜᴀʀᴛᴇʀs 】',
          chs: [
            { name: '▸・ยืนยันตัวตน-ᴠᴇʀɪғʏ', type: 'text', access: 'public', tag: 'verify', topic: 'กดยืนยันตัวตนเพื่อเข้าสู่ห้องหาตี้และลงซ้อมวอร์' },
            { name: '▸・ประกาศแคลน-sᴄʀɪᴍs', type: 'text', access: 'member', topic: 'ตารางซ้อมวอร์และข่าวสารภายในทีม' }
          ]
        },
        {
          name: '【 ʟғɢ & ᴄᴏᴍᴍs 】',
          chs: [
            { name: '▸・แชททั่วไป', type: 'text', access: 'member' },
            { name: '▸・หาเพื่อนลงแรงค์', type: 'text', access: 'member', topic: 'แจ้ง Rank, Role และจำนวนสมาชิกที่ขาด' },
            { name: '▸・ติดต่อหัวหน้าตี้', type: 'text', access: 'member', tag: 'ticket' },
            { name: '🔊・Squad Alpha 5v5', type: 'voice', access: 'member' },
            { name: '🔊・Squad Bravo 5v5', type: 'voice', access: 'member' }
          ]
        },
        {
          name: '【 ᴏғғɪᴄᴇʀs 】',
          chs: [{ name: '▸・admin-logs', type: 'text', access: 'staff' }]
        }
      ],
      roles: [
        { name: '[ Leader ]', color: '#ef4444', perm: 'admin' },
        { name: '[ Officer / Coach ]', color: '#38bdf8', perm: 'staff' },
        { name: '[ Main Roster ]', color: '#fbbf24', perm: 'vip' },
        { name: '[ Clan Member ]', color: themeColor, perm: 'member' }
      ]
    }, promptText);
  }
  if (isComm) {
    return ensureVoiceChannelsWhenRequested({
      themeColor,
      cats: [
        {
          name: '♡ · 「 ᴡᴇʟᴄᴏᴍᴇ & ʀᴜʟᴇs 」 · ♡',
          chs: [
            { name: '˚ʚ・กฎระเบียบห้องคุย', type: 'text', access: 'public', topic: 'อยู่ร่วมกันอย่างสุภาพและเป็นกันเอง' },
            { name: '˚ʚ・ยืนยันตัวตน-ᴠᴇʀɪғʏ', type: 'text', access: 'public', tag: 'verify' },
            { name: '˚ʚ・แนะนำตัวเพื่อนใหม่', type: 'text', access: 'member' }
          ]
        },
        {
          name: '♡ · 「 ᴄʜɪʟʟ ʟᴏᴜɴɢᴇ 」 · ♡',
          chs: [
            { name: '˚ʚ・คุยเล่นทั่วไป', type: 'text', access: 'member' },
            { name: '˚ʚ・ติดต่อทีมงาน-ᴛɪᴄᴋᴇᴛ', type: 'text', access: 'member', tag: 'ticket' },
            { name: '🫧・ห้องนั่งชิล 01', type: 'voice', access: 'member' },
            { name: '🫧・ห้องฟังเพลง ʟᴏғɪ', type: 'voice', access: 'member' }
          ]
        },
        {
          name: '♡ · 「 sᴛᴀғғ ᴅᴇsᴋ 」 · ♡',
          chs: [{ name: '˚ʚ・admin-logs', type: 'text', access: 'staff' }]
        }
      ],
      roles: [
        { name: '♡・Owner', color: '#fb7185', perm: 'admin' },
        { name: '♡・Moderator', color: '#38bdf8', perm: 'staff' },
        { name: '♡・VIP Regular', color: '#fcd34d', perm: 'vip' },
        { name: '♡・Member', color: themeColor, perm: 'member' }
      ]
    }, promptText);
  }
  return ensureVoiceChannelsWhenRequested({
    themeColor,
    cats: [
      {
        name: '✦ ━━ 『 ɪɴғᴏ & ᴠᴇʀɪғʏ 』 ━━ ✦',
        chs: [
          { name: '◈・กฎร้านและรับประกัน', type: 'text', access: 'public', topic: 'เงื่อนไขการรับประกันและการสั่งซื้อ' },
          { name: '◈・ยืนยันตัวตน-ᴠᴇʀɪғʏ', type: 'text', access: 'public', tag: 'verify' }
        ]
      },
      {
        name: '✦ ━━ 『 sᴛᴏʀᴇғʀᴏɴᴛ & ᴛɪᴄᴋᴇᴛ 』 ━━ ✦',
        chs: [
          { name: '◈・รายการสินค้าทั้งหมด', type: 'text', access: 'member', topic: 'อัปเดตราคาและแพ็กเกจพร้อมส่ง' },
          { name: '◈・เปิดตั๋วสั่งซื้อ-ᴛɪᴄᴋᴇᴛ', type: 'text', access: 'member', tag: 'ticket', topic: 'กดเปิด Ticket เพื่อสั่งซื้อ แจ้งโอน หรือแจ้งเคลม' },
          { name: '◈・รีวิวเครดิตร้าน', type: 'text', access: 'member' }
        ]
      },
      {
        name: '✦ ━━ 『 sᴛᴀғғ ʜǫ 』 ━━ ✦',
        chs: [
          { name: '◈・แจ้งเตือนออเดอร์', type: 'text', access: 'staff' },
          { name: '◈・admin-logs', type: 'text', access: 'staff' }
        ]
      }
    ],
    roles: [
      { name: '✦・Owner', color: '#fbbf24', perm: 'admin' },
      { name: '✦・Staff', color: '#38bdf8', perm: 'staff' },
      { name: '✦・VIP Customer', color: '#e12d84', perm: 'vip' },
      { name: '✦・Member', color: themeColor, perm: 'member' }
    ]
  }, promptText);
}
