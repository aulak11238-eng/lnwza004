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

// ล็อกแผงตัวเดียวใช้ร่วมทุกไฟล์ในโปรเซสเดียวกัน เดิมชั้นบอทหลักกับชั้น
// ร้านยศต่างคนต่างสร้างล็อกของตัวเอง กดส่งแผงร้านพร้อมกันสองทางเลย
// ไม่เรียงคิวกันจริง โพสต์ซ้อนกันได้ทั้งที่มีล็อกอยู่แล้ว
export function sharedPanelLock() {
  if (!globalThis.__meovvPanelLock) {
    globalThis.__meovvPanelLock = createKeyedLock();
  }
  return globalThis.__meovvPanelLock;
}

// ---------- แยกแผงประจำของบอทออกจากข้อความอื่น ----------
// เดิมเทียบชื่อปุ่มแบบข้อความย่อยในเนื้อหา/การ์ดฝัง/ปุ่มรวมกัน ข้อความ
// ของบอทที่แค่พูดถึงชื่อปุ่ม หรือปุ่มส่วนตัวชื่อคล้ายกัน (cc_open:<รหัสคน>
// บนข้อความเปิดซองของสมาชิก) จะถูกนับเป็นแผงประจำ แล้วโดนแก้ทับหรือลบ
// ทิ้งไปด้วย ตอนนี้ดูเฉพาะรหัสปุ่มจริงในคอมโพเนนต์ของข้อความนั้น
// - เครื่องหมายลงท้ายด้วย : คือจับคู่แบบขึ้นต้น (cp_template:shop)
// - meovv_verify / meovv_ticket_open มีรุ่นต่อท้าย :<ยศ/หัวข้อ> ด้วย
// - ที่เหลือต้องตรงเป๊ะทั้งรหัสปุ่ม
const PREFIX_PANEL_MARKERS = new Set(['meovv_verify', 'meovv_ticket_open']);

export function panelCustomIds(message) {
  const ids = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const raw = typeof node.toJSON === 'function' && !node.customId && !node.custom_id
      ? node.toJSON()
      : node;
    const id = raw?.customId || raw?.custom_id || raw?.data?.custom_id || '';
    if (id) ids.push(String(id));
    if (Array.isArray(raw?.components)) walk(raw.components);
    if (raw?.accessory) walk(raw.accessory);
    // คอมโพเนนต์ของ discord.js เก็บลูกไว้ที่ .components เหมือนกัน
    if (raw !== node && Array.isArray(node.components)) walk(node.components);
  };
  walk(message?.components || []);
  return ids;
}

export function isBotPanelMessage(message, botUserId = '', markers = []) {
  if (!message?.id) return false;
  // ลบ/แก้ได้เฉพาะข้อความของบอทตัวนี้เอง ไม่รู้รหัสบอทก็ไม่แตะเลย
  if (!botUserId || String(message.author?.id || '') !== String(botUserId)) return false;
  const list = (Array.isArray(markers) ? markers : [markers])
    .map(m => String(m || '').trim())
    .filter(Boolean);
  if (!list.length) return false;
  const ids = panelCustomIds(message);
  return ids.some(id => list.some(marker => {
    if (marker.endsWith(':')) return id.startsWith(marker);
    if (id === marker) return true;
    return PREFIX_PANEL_MARKERS.has(marker) && id.startsWith(`${marker}:`);
  }));
}

/**
 * วางแผนวางแผงจากข้อความที่สแกนเจอในห้อง: ใบล่าสุดคือแผงหลักที่จะแก้
 * ให้เป็นปัจจุบัน ใบเก่ากว่าที่เป็นแผงชนิดเดียวกันของบอทเองคือตัวซ้ำ
 * ข้อความของคนและข้อความอื่นของบอทไม่เข้าแผนนี้เลย
 */
export function planPanelPost(messages, { botUserId = '', markers = [] } = {}) {
  const list = Array.isArray(messages)
    ? messages
    : [...(messages?.values ? messages.values() : [])];
  const panels = list
    .filter(m => isBotPanelMessage(m, botUserId, markers))
    .sort((a, b) => (Number(b.createdTimestamp) || 0) - (Number(a.createdTimestamp) || 0));
  const keeper = panels[0] || null;
  return {
    keeperId: keeper ? String(keeper.id) : '',
    duplicateIds: panels.slice(1).map(m => String(m.id)),
    panelCount: panels.length
  };
}

// แก้ข้อความเดิมต้องล้างส่วนที่แผงใหม่ไม่มีทิ้งด้วย ไม่งั้นเนื้อหา/การ์ดฝัง
// ของแผงเก่าค้างปนกับปุ่มชุดใหม่ Discord ไม่ล้างให้เองถ้าไม่ส่งค่าว่างไป
// แผงแบบคอมโพเนนต์รุ่นใหม่ (ธง 32768) ส่งเนื้อหา/การ์ดฝังไปด้วยไม่ได้
// และแก้ทับข้อความธรรมดาไม่ได้ ชั้นบอทจะส่งใบใหม่แล้วลบใบเก่าแทน
export const MESSAGE_FLAG_IS_COMPONENTS_V2 = 32768;

export function isComponentsV2Payload(payload) {
  return Boolean(payload && typeof payload === 'object'
    && (Number(payload.flags) & MESSAGE_FLAG_IS_COMPONENTS_V2) !== 0);
}

export function normalizePanelEditPayload(payload) {
  if (typeof payload === 'string') {
    return { content: payload, embeds: [], components: [] };
  }
  if (!payload || typeof payload !== 'object') return payload;
  if (isComponentsV2Payload(payload)) {
    const { content, embeds, ...rest } = payload;
    return rest;
  }
  return {
    ...payload,
    content: payload.content ?? null,
    embeds: payload.embeds ?? [],
    components: payload.components ?? []
  };
}

// เหตุผลที่วางแผงไม่ได้ บอกเป็นภาษาคนพร้อมทางแก้ ไม่ปล่อยข้อความรวม
// ว่า "ทำรายการไม่สำเร็จ" ให้แอดมินเดาเองว่าติดตรงไหน
export function panelErrorTh(err) {
  const code = Number(err?.code) || 0;
  const raw = String(err?.message || err || '').trim();
  if (code === 50001 || code === 50013 || /missing access|missing permissions/i.test(raw)) {
    return 'บอทไม่มีสิทธิ์เห็นห้องหรือส่งข้อความในห้องนี้ ให้สิทธิ์บอทเห็นห้อง ส่งข้อความ ฝังการ์ด และอ่านประวัติแชทในห้องนี้ก่อน แล้วกดอีกครั้ง';
  }
  if (code === 10008 || /unknown message/i.test(raw)) {
    return 'แผงเดิมถูกลบไปแล้วระหว่างวางแผง กดวางแผงอีกครั้งได้เลย';
  }
  if (code === 50035 || /invalid form body/i.test(raw)) {
    return 'รูปแบบแผงไม่ผ่านเงื่อนไขของ Discord รอบนี้ ลองกดอีกครั้ง ถ้ายังไม่ได้แจ้งทีมงานพร้อมบอกว่ากดปุ่มไหน';
  }
  if (/components v2|is_components_v2/i.test(raw)) {
    return 'แผงเดิมเป็นแบบเก่าที่แก้ทับไม่ได้ ระบบจะส่งแผงใหม่แทนให้ กดอีกครั้งได้เลย';
  }
  return raw ? `วางแผงไม่ได้: ${raw.slice(0, 160)}` : 'วางแผงไม่ได้รอบนี้ ลองกดอีกครั้ง';
}

// ---------- การ์ดต้อนรับ ----------
// การ์ดต้อนรับของบอทเอง: การ์ดฝังที่แท็กสมาชิกไว้และมีถ้อยคำต้อนรับ
// ชัดเจน ข้อความอื่นของบอทที่แท็กคนเดียวกัน (ออเดอร์ ตอบคำสั่ง) ไม่ใช่
// การ์ดต้อนรับ ห้ามนับและห้ามลบเด็ดขาด
const WELCOME_CARD_TEXT_RE = /ยินดีต้อนรับ|สมาชิกคนที่|welcome/i;

function embedText(message) {
  const embeds = Array.isArray(message?.embeds) ? message.embeds : [];
  return embeds.map(e => {
    const raw = e && typeof e.toJSON === 'function' ? e.toJSON() : e;
    if (!raw || typeof raw !== 'object') return '';
    const fields = Array.isArray(raw.fields)
      ? raw.fields.map(f => `${f?.name || ''} ${f?.value || ''}`).join(' ')
      : '';
    return [
      raw.author?.name || '', raw.title || '', raw.description || '',
      raw.footer?.text || '', fields
    ].join(' ');
  }).join(' ');
}

export function welcomeCardUserId(message, { botUserId = '' } = {}) {
  if (!botUserId || String(message.author?.id || '') !== String(botUserId)) return '';
  const text = embedText(message);
  if (!text || !WELCOME_CARD_TEXT_RE.test(text)) return '';
  const mention = text.match(/<@!?(\d{15,22})>/);
  return mention ? mention[1] : '';
}

export function isWelcomeCardMessage(message, { botUserId = '', userId = '' } = {}) {
  const cardUserId = welcomeCardUserId(message, { botUserId });
  if (!cardUserId) return false;
  return !userId || cardUserId === String(userId);
}

// การ์ดต้อนรับใบเดิมในห้องเมื่อไม่นานมานี้ ใช้เช็กข้ามโปรเซส (บอทสองตัว
// รับเหตุการณ์เข้าเซิร์ฟพร้อมกัน) เพราะหน่วยความจำของแต่ละตัวไม่เห็นกัน
// แต่ข้อความในห้องเห็นร่วมกัน
export function isRecentWelcomeCard(message, { botUserId = '', userId = '', nowMs = Date.now(), windowMs = 5 * 60 * 1000 } = {}) {
  if (!message || !userId) return false;
  if (!isWelcomeCardMessage(message, { botUserId, userId })) return false;
  const at = Number(message.createdTimestamp) || 0;
  if (!at || nowMs - at > windowMs || at - nowMs > 60 * 1000) return false;
  return true;
}

/**
 * วางแผนเก็บกวาดการ์ดต้อนรับซ้ำของบอทเองในห้องเดียวกัน
 * keepNewest=true เก็บใบล่าสุดไว้ ลบใบเก่ากว่าทิ้ง (สมาชิกเข้าเซิร์ฟจริง)
 * keepNewest=false ลบทุกใบ เพราะกำลังจะส่งใบใหม่แทน (กดทดสอบการ์ด)
 * windowMs ใส่ null คือไม่จำกัดอายุ ใช้เก็บใบเก่ารูปพังที่ค้างมานาน
 * ข้อความของคนอื่นและการ์ดของสมาชิกคนอื่น ไม่แตะเลย
 */
export function planWelcomeCardCleanup(messages, {
  botUserId = '', userId = '', nowMs = Date.now(), windowMs = 5 * 60 * 1000, keepNewest = true
} = {}) {
  const list = Array.isArray(messages)
    ? messages
    : [...(messages?.values ? messages.values() : [])];
  const noAgeLimit = windowMs === null || windowMs === Infinity;
  const cards = list
    .filter(m => m?.id && (noAgeLimit
      ? isWelcomeCardMessage(m, { botUserId, userId })
      : isRecentWelcomeCard(m, { botUserId, userId, nowMs, windowMs })))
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

/**
 * เก็บกวาดการ์ดต้อนรับซ้ำทั้งห้อง: สมาชิกแต่ละคนเหลือใบล่าสุดใบเดียว
 * ใบเก่ากว่าของบอทเอง (รวมใบรูปเทา/รูปพังจากรุ่นก่อน) ถูกลบ ไม่จำกัดอายุ
 * เดิมเก็บกวาดเฉพาะใบในห้านาทีแรก ใบเก่าเลยค้างสะสมทุกครั้งที่กดทดสอบ
 * ห่างกันเกินห้านาที ข้อความของคนและข้อความอื่นของบอทไม่แตะเลย
 * ใส่ userId คือเก็บเฉพาะการ์ดของสมาชิกคนนั้น
 */
export function planWelcomeCardSweep(messages, { botUserId = '', userId = '' } = {}) {
  const list = Array.isArray(messages)
    ? messages
    : [...(messages?.values ? messages.values() : [])];
  const byUser = new Map();
  for (const message of list) {
    if (!message?.id) continue;
    const cardUserId = welcomeCardUserId(message, { botUserId });
    if (!cardUserId) continue;
    if (userId && cardUserId !== String(userId)) continue;
    const group = byUser.get(cardUserId) || [];
    group.push(message);
    byUser.set(cardUserId, group);
  }
  const keeperIds = [];
  const deleteIds = [];
  let cardCount = 0;
  for (const group of byUser.values()) {
    group.sort((a, b) => (Number(b.createdTimestamp) || 0) - (Number(a.createdTimestamp) || 0));
    cardCount += group.length;
    keeperIds.push(String(group[0].id));
    for (const duplicate of group.slice(1)) deleteIds.push(String(duplicate.id));
  }
  return { keeperIds, deleteIds, cardCount, userCount: byUser.size };
}
