export const TICKET_TOPIC_OPTIONS = [
  {
    value: 'แจ้งโอน / ตรวจสอบยอด',
    label: 'แจ้งโอน / ตรวจสอบยอด',
    description: 'สลิปค้างตรวจ ซองอั่งเปา หรือยอดเงินไม่เข้า',
    emoji: '💳'
  },
  {
    value: 'เคลมประกัน / เปลี่ยนคีย์',
    label: 'เคลมประกัน / เปลี่ยนคีย์',
    description: 'แจ้งปัญหาสินค้าในระยะประกันเพื่อเปลี่ยนหรือคืนเครดิต',
    emoji: '🛡️'
  },
  {
    value: 'สอบถาม / จ้างจัดเซิร์ฟ',
    label: 'สอบถาม / จ้างจัดเซิร์ฟ',
    description: 'สั่งจัดหมวดหมู่ห้อง การ์ดประกาศ หรือตั้งค่าระบบร้าน',
    emoji: '🎨'
  },
  {
    value: 'ติดต่อแอดมิน',
    label: 'ติดต่อแอดมิน',
    description: 'เรื่องอื่นๆ ที่ต้องการคุยกับทีมงานโดยตรง',
    emoji: '💬'
  }
];

export const FAQ_ITEMS = {
  buy: {
    title: '🛍️ วิธีสั่งซื้อสินค้า & รับคีย์อัตโนมัติ',
    body: '1. กดปุ่ม **เปิดร้าน** ในแผงหลัก หรือปุ่มในห้องหน้าร้าน\n2. เลือกสินค้าใส่ตะกร้า แล้วจ่ายด้วยซองอั่งเปาหรือ PromptPay\n3. ระบบส่งรหัส/ลิงก์เข้า DM และหน้าออเดอร์ให้อัตโนมัติทันทีหลังยืนยันยอดครับ'
  },
  topup: {
    title: '💳 วิธีเติมเงินเข้ากระเป๋า',
    body: '• กดปุ่ม **เติมซองอั่งเปา** บนแผงร้านในห้องหน้าร้าน\n• วางลิงก์ `https://gift.truemoney.com/campaign/?v=...`\n• ยอดเข้ากระเป๋าอัตโนมัติทันทีภายในไม่กี่วินาทีครับ'
  },
  warranty: {
    title: '🛡️ เงื่อนไขการรับประกันและเคลม',
    body: '• สินค้าที่มีระยะประกันสามารถเปิด Ticket เลือกหัวข้อ **เคลมประกัน / เปลี่ยนคีย์**\n• แนบเลขออเดอร์และหลักฐานปัญหาไว้ในห้องแชท\n• ทีมงานตรวจสอบและเปลี่ยนคีย์หรือคืนเครดิตเข้ากระเป๋าให้ไวที่สุดครับ'
  },
  contact: {
    title: '💬 ช่องทางติดต่อทีมงาน',
    body: '• กดเปิดห้อง **Ticket ส่วนตัว** จากแผงช่วยเหลือของเซิร์ฟเวอร์นี้\n• เก็บประวัติแชท (`.txt`) ส่งเข้า DM ให้หลังปิดห้องทุกครั้ง\n• ทีมงานพร้อมช่วยเหลือทุกวันครับ'
  }
};

export function toDiscordTimestamp(input, style = 'R') {
  if (!input) return '';
  const ms = typeof input === 'number' ? input : Date.parse(String(input));
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const unix = Math.floor(ms / 1000);
  const safeStyle = ['R', 'f', 'F', 'd', 'D', 't', 'T'].includes(style) ? style : 'R';
  return `<t:${unix}:${safeStyle}>`;
}

export function injectNativeCountdowns(text) {
  const raw = String(text || '');
  if (!raw) return '';
  return raw.replace(/\{\{\s*countdown:([^}]+)\s*\}\}/gi, (_m, iso) => {
    const ts = toDiscordTimestamp(String(iso || '').trim(), 'R');
    return ts || String(iso || '').trim();
  });
}

export function formatStockStatusBadge(product = {}) {
  if (product.unlimited) return '🟢 พร้อมบริการ';
  const count = Array.isArray(product.items)
    ? product.items.length
    : Math.max(0, Number(product.availableCount ?? 0));
  if (count <= 0) return '🔴 หมดชั่วคราว';
  if (count <= 3) return `🟡 ใกล้หมด (เหลือ ${count})`;
  return `🟢 พร้อมส่ง (${count} ชิ้น)`;
}

export function buildModLogMeta(reason = '') {
  const text = String(reason || '').toLowerCase();
  if (text.includes('raid') || text.includes('บัญชีสร้างใหม่') || text.includes('kick')) {
    return { color: 0xf43f5e, level: 'สูง', title: '🛡️ Anti-Raid แจ้งเตือนความปลอดภัย' };
  }
  if (text.includes('spam') || text.includes('สแปม') || text.includes('ถี่')) {
    return { color: 0xf97316, level: 'ปานกลาง', title: '🛡️ Auto-Mod ตรวจพบการสแปม' };
  }
  if (text.includes('link') || text.includes('invite') || text.includes('ลิงก์')) {
    return { color: 0xf59e0b, level: 'เฝ้าระวัง', title: '🛡️ Auto-Mod บล็อกลิงก์ต้องห้าม' };
  }
  return { color: 0xef4444, level: 'ปานกลาง', title: '🛡️ Auto-Mod ลบข้อความอัตโนมัติ' };
}

export function formatTicketDuration(startedAtMs, closedAtMs = Date.now()) {
  const start = Number(startedAtMs);
  const end = Number(closedAtMs);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 'น้อยกว่า 1 นาที';
  const totalMin = Math.floor((end - start) / 60000);
  if (totalMin < 1) return 'น้อยกว่า 1 นาที';
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours > 0) return mins > 0 ? `${hours} ชม. ${mins} นาที` : `${hours} ชม.`;
  return `${mins} นาที`;
}

export function formatWeeklyChampionEmbed(season) {
  if (!season || !Array.isArray(season.podium) || season.podium.length === 0) return null;
  const medals = ['🥇', '🥈', '🥉'];
  const lines = season.podium.slice(0, 3).map((entry, idx) => {
    const medal = medals[idx] || `#${idx + 1}`;
    const score = Number(entry.totalScore || 0).toLocaleString('th-TH');
    const prize = entry.prizeLabel ? `\n　└ ของรางวัล: ${entry.prizeLabel}` : '';
    return `${medal} **${entry.label || 'ผู้เล่น'}** — \`${score} แต้ม\`${prize}`;
  });
  const endTs = toDiscordTimestamp(season.endsAtIso, 'R');
  return {
    color: 0xfbbf24,
    title: `👑 ${season.config?.title || 'สรุปแชมป์ประจำสัปดาห์ meovv Arcade'}`,
    description: [
      `ซีซัน: **${season.seasonKey || '-'}**${endTs ? ` · รีเซ็ต ${endTs}` : ''}`,
      '',
      ...lines
    ].join('\n'),
    footer: 'ประกาศอัตโนมัติประจำสัปดาห์จาก meovv Arcade'
  };
}

export function formatStatsChannelName(kind, value) {
  const num = Math.max(0, Math.floor(Number(value) || 0)).toLocaleString('en-US');
  if (kind === 'members') return `👥 สมาชิก: ${num}`;
  if (kind === 'orders') return `🛒 ออเดอร์: ${num}`;
  if (kind === 'online') return `🟢 ออนไลน์: ${num}`;
  return `📊 สถิติ: ${num}`;
}

export function sanitizeMessageSnippet(content = '', maxLen = 180) {
  const clean = String(content || '').replace(/[`@]/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return '(ไม่มีข้อความตัวอักษร)';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}
