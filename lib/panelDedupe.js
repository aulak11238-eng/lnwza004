// panelDedupe.js — กันโพสต์ซ้ำแผงประจำห้องและการ์ดต้อนรับ
// สาเหตุที่เจอจริง: กดส่งแผง/ตั้งค่าอัตโนมัติพร้อมกันสองทาง ทั้งสองทางสแกน
// ห้องพร้อมกัน ไม่เจอแผงเดิมทั้งคู่ แล้วโพสต์พร้อมกันสองใบเวลาเดียวกัน
// ตัวล็อกนี้เรียงงานกุญแจเดียวกัน (ห้อง + ชนิดแผง) ให้ทำทีละทาง ทางที่มา
// ทีหลังจะสแกนเห็นแผงของทางแรกแล้วแก้ข้อความเดิมแทน ไม่โพสต์ซ้อน

// ชนิดแผงต้องเป็นชื่อเดียวกันไม่ว่าทางไหนส่งมาก่อน: แผงตั๋วบางทางเริ่มด้วย
// ปุ่มเลือกหัวข้อ บางทางเริ่มด้วยปุ่มเปิดตั๋ว ถ้าใช้ตัวแรกเป็นกุญแจตรง ๆ
// สองทางจะได้กุญแจคนละดอก ล็อกไม่เรียงคิวกัน แล้วโพสต์ซ้อนกันได้
const PANEL_KIND_PRIORITY = [
  'meovv_welcome_info',
  'meovv_ticket_open',
  'meovv_ticket_select',
  'meovv_verify',
  'meovv_guild_bal',
  'cc_open',
  'cp_template:',
  'cp_interest:'
];
const PANEL_KIND_CANONICAL = {
  meovv_ticket_select: 'meovv_ticket_open'
};

export function panelKind(kind) {
  const list = (Array.isArray(kind) ? kind : [kind])
    .map(k => String(k || '').trim())
    .filter(Boolean);
  if (!list.length) return 'panel';
  const picked = PANEL_KIND_PRIORITY.find(marker => list.includes(marker)) || list[0];
  return PANEL_KIND_CANONICAL[picked] || picked;
}

export function panelKey(channelId, kind) {
  const ch = String(channelId || '').trim();
  return `${ch}:${panelKind(kind)}`;
}

export function welcomeCardKey(guildId, userId) {
  return `welcome:${String(guildId || '')}:${String(userId || '')}`;
}

// ล็อกแบบเรียงคิวตามกุญแจ: งานกุญแจเดียวกันทำทีละงาน กุญแจต่างกันทำพร้อมกันได้
export function createKeyedLock() {
  const tails = new Map();
  return {
    run(key, fn) {
      const k = String(key || '');
      const previous = tails.get(k) || Promise.resolve();
      const task = previous.catch(() => null).then(() => fn());
      tails.set(k, task);
      task.finally(() => {
        if (tails.get(k) === task) tails.delete(k);
      }).catch(() => null);
      return task;
    },
    has(key) {
      return tails.has(String(key || ''));
    }
  };
}

// การ์ดต้อนรับใบเดิมในห้อง: การ์ดฝังของบอทเองที่ทักสมาชิกคนนี้เมื่อไม่นาน
// มานี้ ใช้เช็กข้ามโปรเซส (บอทสองตัวรับเหตุการณ์เข้าเซิร์ฟพร้อมกัน) เพราะ
// หน่วยความจำของแต่ละตัวไม่เห็นกัน แต่ข้อความในห้องเห็นร่วมกัน
// นับเฉพาะการ์ดฝังที่แท็กสมาชิกไว้ข้างใน ข้อความธรรมดาของบอทที่แท็กคนเดียวกัน
// (เช่น ตอบคำสั่ง) ไม่ใช่การ์ดต้อนรับ ห้ามนับและห้ามลบเด็ดขาด
export function isRecentWelcomeCard(message, { botUserId = '', userId = '', nowMs = Date.now(), windowMs = 5 * 60 * 1000 } = {}) {
  if (!message || !userId) return false;
  if (botUserId && String(message.author?.id || '') !== String(botUserId)) return false;
  if (!botUserId && !message.author?.bot) return false;
  const at = Number(message.createdTimestamp) || 0;
  if (!at || nowMs - at > windowMs || at - nowMs > 60 * 1000) return false;
  const embeds = Array.isArray(message.embeds) ? message.embeds : [];
  if (!embeds.length) return false;
  const haystack = JSON.stringify(
    embeds.map(e => (e && typeof e.toJSON === 'function' ? e.toJSON() : e))
  );
  return haystack.includes(`<@${userId}>`) || haystack.includes(`<@!${userId}>`);
}

/**
 * วางแผนเก็บกวาดการ์ดต้อนรับซ้ำของบอทเองในห้องเดียวกัน
 * keepNewest=true เก็บใบล่าสุดไว้ ลบใบเก่ากว่าทิ้ง (สมาชิกเข้าเซิร์ฟจริง)
 * keepNewest=false ลบทุกใบ เพราะกำลังจะส่งใบใหม่แทน (กดทดสอบการ์ด)
 * ข้อความของคนอื่น การ์ดของสมาชิกคนอื่น และการ์ดเก่าเกินช่วง ไม่แตะเลย
 */
export function planWelcomeCardCleanup(messages, {
  botUserId = '', userId = '', nowMs = Date.now(), windowMs = 5 * 60 * 1000, keepNewest = true
} = {}) {
  const list = Array.isArray(messages)
    ? messages
    : [...(messages?.values ? messages.values() : [])];
  const cards = list
    .filter(m => m?.id && isRecentWelcomeCard(m, { botUserId, userId, nowMs, windowMs }))
    .sort((a, b) => (Number(b.createdTimestamp) || 0) - (Number(a.createdTimestamp) || 0));
  const keeper = keepNewest ? (cards[0] || null) : null;
  const deleteIds = cards
    .filter(m => !keeper || String(m.id) !== String(keeper.id))
    .map(m => String(m.id));
  return {
    keeperId: keeper ? String(keeper.id) : '',
    deleteIds,
    cardCount: cards.length
  };
}
