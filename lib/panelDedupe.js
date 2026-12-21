// panelDedupe.js — กันโพสต์ซ้ำแผงประจำห้องและการ์ดต้อนรับ
// สาเหตุที่เจอจริง: กดส่งแผง/ตั้งค่าอัตโนมัติพร้อมกันสองทาง ทั้งสองทางสแกน
// ห้องพร้อมกัน ไม่เจอแผงเดิมทั้งคู่ แล้วโพสต์พร้อมกันสองใบเวลาเดียวกัน
// ตัวล็อกนี้เรียงงานกุญแจเดียวกัน (ห้อง + ชนิดแผง) ให้ทำทีละทาง ทางที่มา
// ทีหลังจะสแกนเห็นแผงของทางแรกแล้วแก้ข้อความเดิมแทน ไม่โพสต์ซ้อน

export function panelKey(channelId, kind) {
  const ch = String(channelId || '').trim();
  const k = (Array.isArray(kind) ? kind[0] : kind) || 'panel';
  return `${ch}:${String(k).trim() || 'panel'}`;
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

// การ์ดต้อนรับใบเดิมในห้อง: ข้อความของบอทเองที่ทักสมาชิกคนนี้เมื่อไม่นานมานี้
// ใช้เช็กข้ามโปรเซส (บอทสองตัวรับเหตุการณ์เข้าเซิร์ฟพร้อมกัน) เพราะหน่วยความจำ
// ของแต่ละตัวไม่เห็นกัน แต่ข้อความในห้องเห็นร่วมกัน
export function isRecentWelcomeCard(message, { botUserId = '', userId = '', nowMs = Date.now(), windowMs = 5 * 60 * 1000 } = {}) {
  if (!message || !userId) return false;
  if (botUserId && String(message.author?.id || '') !== String(botUserId)) return false;
  if (!botUserId && !message.author?.bot) return false;
  const at = Number(message.createdTimestamp) || 0;
  if (!at || nowMs - at > windowMs || at - nowMs > 60 * 1000) return false;
  const haystack = JSON.stringify({
    content: message.content || '',
    embeds: (message.embeds || []).map(e => (e && typeof e.toJSON === 'function' ? e.toJSON() : e))
  });
  return haystack.includes(`<@${userId}>`);
}
