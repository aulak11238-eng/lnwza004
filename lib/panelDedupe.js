import {
  PANEL_IMAGE_KEYS, RETIRED_PANEL_IMAGE_KEYS, isRegisteredFreeImageUrl,
  legacyFreeImageUrl, panelImageCredit, panelImageUrl, registeredFreeImageKey
} from './freeImages.js';
import { toComponentsV2 } from './componentsV2.js';
import {
  planPublicTestOrderCleanup, publicTestOrderRefFromText
} from './discordSync.js';

// panelDedupe.js — กันโพสต์ซ้ำแผงประจำห้องและการ์ดต้อนรับ
// สาเหตุที่เจอจริง: กดส่งแผง/ตั้งค่าอัตโนมัติพร้อมกันสองทาง ทั้งสองทางสแกน
// ห้องพร้อมกัน ไม่เจอแผงเดิมทั้งคู่ แล้วโพสต์พร้อมกันสองใบเวลาเดียวกัน
// ตัวล็อกนี้เรียงงานกุญแจเดียวกัน (ห้อง + ชนิดแผง) ให้ทำทีละทาง ทางที่มา
// ทีหลังจะสแกนเห็นแผงของทางแรกแล้วแก้ข้อความเดิมแทน ไม่โพสต์ซ้อน

// ชนิดแผงต้องเป็นชื่อเดียวกันไม่ว่าทางไหนส่งมาก่อน: แผงตั๋วบางทางเริ่มด้วย
// ปุ่มเลือกหัวข้อ บางทางเริ่มด้วยปุ่มเปิดตั๋ว ถ้าใช้ตัวแรกเป็นกุญแจตรง ๆ
// สองทางจะได้กุญแจคนละดอก ล็อกไม่เรียงคิวกัน แล้วโพสต์ซ้อนกันได้
// แผงร้าน/ขายยศใบเดียวกันมีหลายปุ่ม บางทางเริ่มด้วยเมนูเลือกยศ บางทาง
// เริ่มด้วยปุ่มเติมซอง บางทางเริ่มด้วยปุ่มเช็กยอด ทุกทางต้องได้กุญแจดอก
// เดียวกันคือ meovv_guild_bal ไม่งั้นล็อกไม่เรียงคิวกันแล้วโพสต์ซ้อน
export const SHOP_PANEL_KIND = 'meovv_guild_bal';
export const SHOP_PANEL_MARKERS = Object.freeze([
  'meovv_guild_bal',
  'meovv_roleshop_pick',
  'meovv_guild_topup',
  'meovv_roleorder_admin'
]);

const PANEL_KIND_PRIORITY = [
  'meovv_welcome_info',
  'meovv_ticket_open',
  'meovv_ticket_select',
  'meovv_verify',
  ...SHOP_PANEL_MARKERS,
  'cc_open',
  'cp_template:',
  'cp_interest:'
];
const PANEL_KIND_CANONICAL = {
  meovv_ticket_select: 'meovv_ticket_open',
  meovv_roleshop_pick: SHOP_PANEL_KIND,
  meovv_guild_topup: SHOP_PANEL_KIND,
  meovv_roleorder_admin: SHOP_PANEL_KIND
};

export function panelKind(kind) {
  const list = (Array.isArray(kind) ? kind : [kind])
    .map(k => String(k || '').trim())
    .filter(Boolean);
  if (!list.length) return 'panel';
  // ปุ่มบางตัวมีค่าต่อท้ายหลังเครื่องหมาย : เช่น meovv_verify:<รหัสยศ>
  // ยังนับเป็นแผงชนิดเดียวกัน ไม่แยกกุญแจตามค่าต่อท้าย
  const picked = PANEL_KIND_PRIORITY.find(marker => list.some(k => (
    k === marker
    || (marker.endsWith(':') ? k.startsWith(marker) : k.startsWith(`${marker}:`))
  ))) || list[0];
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

// แผงใบเดียวกันรุ่นเก่า/ใหม่ปุ่มแรกอาจต่างกัน ถ้าผู้เรียกบอกเครื่องหมาย
// ของแผงร้านหรือแผงตั๋วมาแค่ตัวเดียว ให้ถือว่าทั้งชุดเป็นแผงชนิดเดียวกัน
// จะได้เจอแผงเดิมแม้รุ่นนั้นไม่มีปุ่มตัวที่ผู้เรียกนึกถึง
const PANEL_MARKER_GROUPS = [
  SHOP_PANEL_MARKERS,
  Object.freeze(['meovv_ticket_open', 'meovv_ticket_select'])
];

export function expandPanelMarkers(markers = []) {
  const list = (Array.isArray(markers) ? markers : [markers])
    .map(m => String(m || '').trim())
    .filter(Boolean);
  const expanded = new Set(list);
  for (const group of PANEL_MARKER_GROUPS) {
    if (list.some(marker => group.includes(marker))) {
      for (const marker of group) expanded.add(marker);
    }
  }
  return [...expanded];
}

export function isBotPanelMessage(message, botUserId = '', markers = []) {
  if (!message?.id) return false;
  // ลบ/แก้ได้เฉพาะข้อความของบอทตัวนี้เอง ไม่รู้รหัสบอทก็ไม่แตะเลย
  if (!botUserId || String(message.author?.id || '') !== String(botUserId)) return false;
  const list = expandPanelMarkers(markers);
  if (!list.length) return false;
  const ids = panelCustomIds(message);
  return ids.some(id => list.some(marker => {
    if (marker.endsWith(':') || marker.endsWith('_')) return id.startsWith(marker);
    if (id === marker) return true;
    // ปุ่มชนิดเดียวกันใบที่สองเป็นต้นไปมีเลขท้ายกันซ้ำ :dup2 (รุ่นเก่า :2)
    // ยังเป็นแผงชนิดเดียวกัน เดิมเทียบตรงเป๊ะอย่างเดียว แผงที่มีปุ่มซ้ำ
    // เลยหาไม่เจอ แล้วรอบหน้าส่งแผงใบใหม่ซ้อนอีกใบ
    if (id.startsWith(`${marker}:dup`) && /^\d+$/.test(id.slice(marker.length + 4))) return true;
    if (PREFIX_PANEL_MARKERS.has(marker) && id.startsWith(`${marker}:`)) return true;
    return /^\d{1,3}$/.test(id.slice(marker.length + 1))
      && id.startsWith(`${marker}:`);
  }));
}

// ---------- รหัสปุ่มซ้ำในข้อความเดียว ----------
// Discord ปฏิเสธทั้งข้อความถ้ามีรหัสปุ่มหรือเมนูเลือกซ้ำกัน ไม่ว่าซ้ำ
// ข้ามแถว ข้ามชนิด (ปุ่มชนเมนู) หรือซ้ำกับปุ่มข้างคำอธิบายในแผงรุ่นใหม่
// แผงหลายใบประกอบจากหลายทาง ปุ่มชนิดเดียวกันโผล่สองที่ได้ง่ายมาก
// ตัวนี้ไล่ทั้งข้อความก่อนส่งทุกครั้ง ใบแรกคงรหัสเดิม ใบซ้ำเติม :dup2
// ตัวรับปุ่มถอดเลขท้ายนี้ออกก่อนอ่านค่า ปุ่มทุกใบจึงทำงานเหมือนกัน
// ปุ่มลิงก์ห้ามมีรหัสปุ่ม และปุ่มธรรมดาห้ามพกลิงก์ สองอย่างนี้ Discord
// ปฏิเสธทั้งข้อความเหมือนกัน ตัดส่วนที่ผิดออกให้ตรงชนิดปุ่ม
export function uniqueComponentCustomIds(payload) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.components)) {
    return payload;
  }
  const used = new Set();
  const uniqueId = rawId => {
    const base = String(rawId || '').slice(0, 100);
    if (!base) return base;
    if (!used.has(base)) {
      used.add(base);
      return base;
    }
    for (let n = 2; n < 100; n += 1) {
      const suffix = `:dup${n}`;
      const candidate = `${base.slice(0, 100 - suffix.length)}${suffix}`;
      if (!used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
    }
    return base;
  };
  const walk = node => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== 'object') return node;
    // ตัวประกอบปุ่มของ discord.js แปลงเป็นข้อมูลดิบก่อน จะได้แก้รหัสได้
    const raw = typeof node.toJSON === 'function' ? node.toJSON() : node;
    if (!raw || typeof raw !== 'object') return raw;
    const out = { ...raw };
    const isButton = out.type === 2 || out.style !== undefined && (out.custom_id || out.customId || out.url);
    if (isButton && Number(out.style) === 5) {
      // ปุ่มลิงก์ใช้ลิงก์อย่างเดียว ไม่มีรหัสปุ่มให้กดกลับมาที่บอท
      delete out.custom_id;
      delete out.customId;
    } else {
      if (out.url && isButton) delete out.url;
      if (out.custom_id) out.custom_id = uniqueId(out.custom_id);
      if (out.customId) out.customId = uniqueId(out.customId);
    }
    if (Array.isArray(out.components)) out.components = out.components.map(walk);
    if (out.accessory) out.accessory = walk(out.accessory);
    return out;
  };
  return { ...payload, components: payload.components.map(walk) };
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

// แผงทุกใบเป็น Components V2 ธง 32768 ตั้งได้ตอนสร้างข้อความเท่านั้น
// ข้อความ embed เดิมแก้ทับเป็น V2 ไม่ได้ ต้องส่งใบใหม่แล้วลบใบเก่า
// ของบอทแทน เดิมแก้ทับแบบ embed ต่อเงียบ ๆ แผงเก่าเลยค้างแบบเดิม
export const MESSAGE_FLAG_IS_COMPONENTS_V2 = 32768;

function flagBitsOf(value) {
  if (Array.isArray(value)) {
    return value.reduce((sum, flag) => sum | flagBitsOf(flag), 0);
  }
  if (typeof value === 'bigint') return Number(value);
  if (value && typeof value === 'object') {
    return value.bitfield !== undefined ? flagBitsOf(value.bitfield) : 0;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function isComponentsV2Payload(payload) {
  return Boolean(payload && typeof payload === 'object'
    && (flagBitsOf(payload.flags) & MESSAGE_FLAG_IS_COMPONENTS_V2) !== 0);
}

export function isComponentsV2Message(message) {
  return (flagBitsOf(message?.flags?.bitfield ?? message?.flags)
    & MESSAGE_FLAG_IS_COMPONENTS_V2) !== 0;
}

// ชุดข้อมูลแก้แผงเป็น V2 เสมอ ไม่พึ่งตัวดักจุดส่งฝั่งบอทอย่างเดียว
// ไฟล์แนบเก่าล้างทิ้งถ้าแผงใหม่ไม่ได้แนบไฟล์มาด้วย
export function normalizePanelEditPayload(payload) {
  if (typeof payload === 'string') {
    return {
      ...toComponentsV2({ content: payload, components: [] }),
      attachments: []
    };
  }
  if (!payload || typeof payload !== 'object') return payload;
  const converted = toComponentsV2(payload);
  if (isComponentsV2Payload(converted)) {
    const { content, embeds, ...rest } = converted;
    return { ...rest, attachments: payload.attachments ?? [] };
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
  if (/custom_id|component.*duplicat|duplicat.*component/i.test(raw)) {
    return 'ปุ่มในแผงนี้รหัสซ้ำกัน Discord เลยไม่รับทั้งข้อความ กดวางแผงใหม่ จะแยกเลขท้ายปุ่มซ้ำให้เอง ถ้ายังไม่ได้ แจ้งทีมงานพร้อมบอกว่ากดปุ่มไหน';
  }
  if (code === 50035 || /invalid form body/i.test(raw)) {
    return 'รูปแบบแผงไม่ผ่านเงื่อนไขของ Discord รอบนี้ ลองกดอีกครั้ง ถ้ายังไม่ได้แจ้งทีมงานพร้อมบอกว่ากดปุ่มไหน';
  }
  if (/components v2|is_components_v2/i.test(raw)) {
    return 'แผงเดิมเป็นแบบเก่า แก้ทับไม่ได้ จะส่งแผงใหม่แทนให้ กดอีกทีได้เลย';
  }
  return raw ? `วางแผงไม่ได้: ${raw.slice(0, 160)}` : 'วางแผงไม่ได้รอบนี้ ลองกดอีกครั้ง';
}

// ---------- วางแผงใบเดียวประจำห้อง ----------
// ล็อกเรียงคิวช่วยเฉพาะในโปรเซสเดียวกัน บอทสองตัวพร้อมกันยังแข่งกันได้
// ตัวนี้จึงต้องทำครบสามชั้น: ตรวจสิทธิ์ก่อนสรุปว่าไม่มีแผงเดิม สแกนห้อง
// ก่อนส่ง และสแกนซ้ำหลังส่งแล้วลบใบซ้ำของบอทเองให้เหลือใบเดียว
// สแกนไม่ได้เพราะไม่มีสิทธิ์อ่านประวัติ ห้ามเดาว่าห้องว่างแล้วส่งใบใหม่
// ทับ เพราะแผงเดิมอาจอยู่ตรงนั้นแต่บอทมองไม่เห็น
export const PANEL_PERMISSION_BITS = Object.freeze({
  ViewChannel: 1024, // 1 << 10
  SendMessages: 2048, // 1 << 11
  ReadMessageHistory: 65536 // 1 << 16
});
const PANEL_PERMISSION_LABELS = {
  ViewChannel: 'เห็นห้อง',
  SendMessages: 'ส่งข้อความ',
  ReadMessageHistory: 'อ่านประวัติแชท'
};

// สิทธิ์ของบอทในห้องนี้พอวางแผงไหม เช็กไม่ได้คืน known=false
// ให้ผลสแกนห้องเป็นตัวตัดสินแทน ไม่สรุปเองว่าไม่มีสิทธิ์
export function panelPermissionCheck(channel, botUserId = '') {
  const botId = String(botUserId || channel?.client?.user?.id || '');
  // ส่งตัวสมาชิกบอทตรง ๆ ให้ discord.js คำนวณสิทธิ์รวมยศและสิทธิ์
  // รายห้องให้ครบ ส่งแค่รหัสจะใช้ได้เฉพาะตอนสมาชิกอยู่ในแคชเท่านั้น
  const member = channel?.guild?.members?.me
    || channel?.guild?.members?.cache?.get?.(botId)
    || botId;
  let permissions = null;
  try {
    permissions = typeof channel?.permissionsFor === 'function' && member
      ? channel.permissionsFor(member)
      : null;
  } catch {
    permissions = null;
  }
  if (!permissions || typeof permissions.has !== 'function') {
    return { known: false, ok: false, missing: [] };
  }
  const missing = [];
  for (const [name, bit] of Object.entries(PANEL_PERMISSION_BITS)) {
    // PermissionsBitField ของ discord.js รับเฉพาะบิตแบบ BigInt
    // ส่งเลขธรรมดาเข้าไปจะโยนข้อผิดพลาดทุกตัว เดิมจับข้อผิดพลาดแล้ว
    // ตีว่าไม่มีสิทธิ์ครบทั้งสามตัว ทั้งที่ยศบอทอนุญาตครบ แผงเก่าเลย
    // ไม่เคยถูกแก้และบอทตอบติดสิทธิ์รายห้องทุกครั้งที่กดตั้งค่า
    let has = false;
    let checked = false;
    for (const candidate of [BigInt(bit), bit, name]) {
      try {
        has = Boolean(permissions.has(candidate));
        checked = true;
        break;
      } catch {
        // ลองรูปแบบถัดไป เผื่อตัวตรวจของทางอื่นรับคนละแบบ
      }
    }
    if (!checked || !has) missing.push(PANEL_PERMISSION_LABELS[name]);
  }
  return { known: true, ok: missing.length === 0, missing };
}

export function isPanelPermissionError(err) {
  const code = Number(err?.code) || 0;
  const raw = String(err?.message || err || '');
  return code === 50001 || code === 50013
    || /missing access|missing permissions/i.test(raw);
}

// สแกนประวัติห้องแบบไล่หน้าไปเรื่อย ๆ จนหมดหรือครบเพดานหน้า
// เดิมตัวค้นข้อความออเดอร์อ่านแค่ห้าสิบข้อความล่าสุด ใบซ้ำเก่าที่อยู่
// ลึกกว่านั้นเลยไม่เคยถูกเจอและไม่เคยถูกลบ ค้างสถานะเก่าในห้องตลอด
// อ่านไม่ได้โยนความผิดพลาดออกไป ผู้เรียกจะได้ไม่เดาว่าห้องว่าง
export async function scanChannelMessages(channel, { maxPages = 10 } = {}) {
  if (!channel?.messages?.fetch) {
    const err = new Error('อ่านประวัติห้องนี้ไม่ได้');
    err.code = 50001;
    throw err;
  }
  const found = [];
  const seen = new Set();
  const collect = collection => {
    if (!collection) return 0;
    const values = typeof collection.values === 'function'
      ? [...collection.values()]
      : (Array.isArray(collection) ? collection : []);
    let added = 0;
    for (const message of values) {
      if (!message?.id || seen.has(String(message.id))) continue;
      seen.add(String(message.id));
      added += 1;
      found.push(message);
    }
    return added;
  };
  let before;
  const pages = Math.max(1, Math.min(50, Math.floor(Number(maxPages) || 10)));
  for (let page = 0; page < pages; page += 1) {
    const batch = await channel.messages.fetch({
      limit: 100, ...(before ? { before } : {})
    });
    if (!batch) {
      const err = new Error('อ่านประวัติห้องนี้ไม่ได้');
      err.code = 50001;
      throw err;
    }
    const added = collect(batch);
    const values = typeof batch.values === 'function' ? [...batch.values()] : [];
    const oldest = values.at(-1);
    const size = Number(batch.size ?? values.length) || 0;
    if (!oldest || size < 100 || added === 0) break;
    before = oldest.id;
  }
  if (typeof channel.messages.fetchPinned === 'function') {
    // ปักหมุดอ่านไม่ได้ไม่ทำให้สแกนหลักพัง ข้อความหลักยังเจอจากประวัติอยู่
    collect(await channel.messages.fetchPinned().catch(() => null));
  }
  return found;
}

// ข้อความออเดอร์จำลองสาธารณะของบอทตัวนี้เอง คืนเลขใบหรือค่าว่าง
// ดูจากรูปแบบข้อความที่ระบบโพสต์เองบวกปุ่มทำรายการของใบนั้น
// ข้อความของคนและข้อความบอทอื่นที่อ้างเลขใบเดียวกันไม่นับเด็ดขาด
export function botTestOrderRef(message, botUserId = '') {
  if (!message?.id || !botUserId
    || String(message.author?.id || '') !== String(botUserId)) return '';
  const text = [panelMessageText(message), ...panelCustomIds(message)].join('\n');
  return publicTestOrderRefFromText(text);
}

export function isBotTestOrderMessage(message, botUserId = '') {
  return Boolean(botTestOrderRef(message, botUserId));
}

/**
 * วางแผนกวาดข้อความออเดอร์จำลองซ้ำเก่าทั้งห้องหน้าร้าน
 * ออเดอร์ใบเดียวกันเหลือข้อความสาธารณะใบเดียว ใบหลักแก้ให้ตรงสถานะ
 * จริงในฐานข้อมูลก่อน แล้วใบซ้ำของบอทเองที่เหลือค่อยถูกลบ
 * ข้อความของสมาชิกไม่เข้าแผนเลย ไม่รู้รหัสบอทก็ไม่วางแผนลบอะไร
 */
export function planTestOrderMessageSweep(messages, {
  botUserId = '', orders = []
} = {}) {
  const list = Array.isArray(messages)
    ? messages
    : [...(messages?.values ? messages.values() : [])];
  const snapshots = list.map(message => ({
    id: message?.id,
    authorId: String(message?.author?.id || ''),
    createdTimestamp: Number(message?.createdTimestamp) || 0,
    text: [panelMessageText(message), ...panelCustomIds(message)].join('\n')
  }));
  return planPublicTestOrderCleanup(snapshots, { botUserId, orders });
}

// สแกนแผงชนิดเดียวกันของบอทเองในห้อง อ่านไม่ได้โยนความผิดพลาดออกไป
// ให้ผู้เรียกแยกได้ว่าเป็นเรื่องสิทธิ์หรือเรื่องอื่น ไม่คืนรายการว่างเงียบ ๆ
export async function scanBotPanels(channel, { botUserId = '', markers = [], maxPages = 5 } = {}) {
  const scanned = await scanChannelMessages(channel, { maxPages });
  return scanned
    .filter(message => isBotPanelMessage(message, botUserId, markers))
    .sort((a, b) => (Number(b.createdTimestamp) || 0) - (Number(a.createdTimestamp) || 0));
}

/**
 * วางแผงประจำห้องให้เหลือใบเดียว ใช้ร่วมกันทุกทางที่ส่งแผงชนิดเดียวกัน
 * เจอแผงเดิมของบอทเองแก้ใบล่าสุดและลบใบซ้ำของตัวเอง ไม่เจอและสแกน
 * ครบจริงค่อยส่งใบใหม่ ส่งแล้วสแกนซ้ำอีกรอบเผื่ออีกโปรเซสส่งแข่งกัน
 * แล้วลบใบซ้ำของบอทเองเหลือใบเดียว ข้อความของคนอื่นไม่แตะเลย
 */
// ตัวกวาดข้อความออเดอร์จำลองซ้ำในห้องหน้าร้าน ชั้นโหมดจำลองลงทะเบียน
// ไว้ให้ วาง/รีเฟรชแผงร้านสำเร็จเมื่อไร (ตั้งค่าทั้งหมด รีเฟรชแผง)
// กวาดใบซ้ำเก่าในห้องนั้นต่อเลย ไม่ต้องรอใครเปิดแผงโหมดจำลองก่อน
// กวาดพลาดไม่ทำให้การวางแผงพังไปด้วย
let shopPanelSweepHook = null;
export function setShopPanelSweepHook(fn) {
  shopPanelSweepHook = typeof fn === 'function' ? fn : null;
}

export function postPanelOnce({
  channel, botUserId = '', markers = [], payload,
  createIfMissing = true, lock = null
} = {}) {
  const botId = String(botUserId || channel?.client?.user?.id || '');
  const key = panelKey(channel?.id || '', markers);
  const run = async () => {
    const result = await postPanelOnceInner({
      channel, botUserId: botId, markers, payload, createIfMissing
    });
    const isShopPanel = expandPanelMarkers(markers)
      .some(marker => SHOP_PANEL_MARKERS.includes(marker));
    if (isShopPanel && shopPanelSweepHook && (result.posted || result.updated)) {
      const swept = await shopPanelSweepHook(channel, botId).catch(() => null);
      if (swept) result.testOrderDuplicatesRemoved = swept.removed || 0;
    }
    return result;
  };
  return (lock || sharedPanelLock()).run(key, run);
}

async function postPanelOnceInner({ channel, botUserId, markers, payload: rawPayload, createIfMissing }) {
  // แยกเลขท้ายปุ่มซ้ำก่อนส่งทุกทาง แผงใบเดียวมีปุ่มชนิดเดียวกันหลายใบ
  // หรือปุ่มชนเมนูเลือก ก็ส่งผ่านและกดได้ทุกใบ ไม่พังทั้งข้อความ
  // แปลงเป็น V2 ตรงนี้เลย ไม่รอตัวดักจุดส่ง จะได้รู้ก่อนแก้ว่าใบเดิม
  // เป็น V2 หรือยัง และส่งใบใหม่แทนใบเก่าได้ถูกทาง
  const payload = toComponentsV2(uniqueComponentCustomIds(rawPayload));
  const base = {
    posted: false, updated: false, removedDuplicates: 0,
    messageId: '', scanKnown: false, found: false, error: ''
  };
  if (!channel?.isTextBased?.() || !channel?.id) {
    return { ...base, error: 'ห้องปลายทางใช้วางแผงไม่ได้' };
  }
  if (!botUserId) return { ...base, error: 'ยังไม่รู้รหัสบอท วางแผงรอบนี้ไม่ได้' };

  // ตรวจสิทธิ์เห็นห้อง/ส่ง/อ่านประวัติก่อนอย่างอื่น ไม่มีสิทธิ์อ่านประวัติ
  // ก็สรุปไม่ได้ว่าไม่มีแผงเดิม ส่งใบใหม่ไปจะซ้อนกับใบที่มองไม่เห็น
  const permission = panelPermissionCheck(channel, botUserId);
  if (permission.known && !permission.ok) {
    return {
      ...base,
      error: `บอทยังไม่มีสิทธิ์${permission.missing.join(' / ')}ในห้องนี้ ให้สิทธิ์บอทเห็นห้อง ส่งข้อความ และอ่านประวัติแชทในห้องนี้ก่อน แล้วกดอีกครั้ง`
    };
  }

  const deleteOwnPanels = async messages => {
    let removed = 0;
    for (const message of messages) {
      if (!isBotPanelMessage(message, botUserId, markers)) continue;
      if (typeof message.delete !== 'function') continue;
      const deleted = await message.delete().then(() => true).catch(() => false);
      if (deleted) removed += 1;
    }
    return removed;
  };

  let existing;
  try {
    existing = await scanBotPanels(channel, { botUserId, markers });
  } catch (err) {
    // อ่านห้องไม่ได้ = ไม่รู้ว่ามีแผงเดิมไหม ห้ามส่งใบใหม่เดาเอา
    return { ...base, error: panelErrorTh(err) };
  }

  if (existing.length) {
    const [keeper, ...duplicates] = existing;
    // ใบเดิมยังไม่ใช่ V2 แก้ทับไม่ได้ตามกฎ Discord ไม่ต้องลองแก้ให้
    // พังก่อน ส่งใบใหม่ให้สำเร็จก่อนค่อยลบใบเก่าของบอททุกใบ
    const replaceExisting = async () => {
      let sent = null;
      try {
        sent = await channel.send(payload);
      } catch (err) {
        return {
          ...base, scanKnown: true, found: true,
          messageId: String(keeper.id), error: panelErrorTh(err)
        };
      }
      const removedDuplicates = await deleteOwnPanels(existing);
      return {
        ...base, posted: true, replaced: true, scanKnown: true, found: true,
        messageId: String(sent?.id || ''), removedDuplicates
      };
    };
    if (isComponentsV2Payload(payload) && !isComponentsV2Message(keeper)) {
      return replaceExisting();
    }
    let editError = null;
    const editedMessage = await keeper.edit(normalizePanelEditPayload(payload))
      .catch(err => { editError = err; return null; });
    if (!editError) {
      const editedId = String(editedMessage?.id || keeper.id);
      return {
        ...base, updated: true, scanKnown: true, found: true,
        ...(editedId !== String(keeper.id) ? { posted: true, replaced: true } : {}),
        messageId: editedId,
        removedDuplicates: await deleteOwnPanels(duplicates)
      };
    }
    // ไม่มีสิทธิ์แก้ก็ไม่มีสิทธิ์ส่งใบใหม่แทนเช่นกัน หยุดบอกเหตุผลตรง ๆ
    // ไม่ส่งซ้อนแล้วปล่อยใบเก่าค้างไว้สองใบ
    if (isPanelPermissionError(editError)) {
      return {
        ...base, scanKnown: true, found: true,
        messageId: String(keeper.id), error: panelErrorTh(editError)
      };
    }
    // แผงเก่าแก้ทับไม่ได้จริง ๆ ส่งใบใหม่แทน
    return replaceExisting();
  }

  if (!createIfMissing) return { ...base, scanKnown: true };

  let sent;
  try {
    sent = await channel.send(payload);
  } catch (err) {
    return { ...base, scanKnown: true, error: panelErrorTh(err) };
  }
  if (!sent?.id) {
    return { ...base, scanKnown: true, error: 'ส่งแผงแล้วไม่ได้เลขข้อความกลับมา กดวางแผงอีกครั้งได้เลย' };
  }

  // สแกนซ้ำหลังส่ง: อีกโปรเซสอาจส่งใบเดียวกันแข่งกันระหว่างที่เราส่ง
  // ล็อกในหน่วยความจำมองไม่เห็นกัน แต่ข้อความในห้องเห็นร่วมกัน
  // เหลือใบล่าสุดใบเดียว ใบซ้ำของบอทเองใบอื่นลบออก
  let rescanned = null;
  try {
    rescanned = await scanBotPanels(channel, { botUserId, markers });
  } catch {
    rescanned = null;
  }
  if (!rescanned) {
    return {
      ...base, posted: true, scanKnown: false, messageId: String(sent.id)
    };
  }
  const panels = [...rescanned];
  if (!panels.some(m => String(m.id) === String(sent.id))) {
    // ข้อความที่เพิ่งส่งอาจยังไม่โผล่ในประวัติที่ดึงมา นับรวมเอง
    // แต่เฉพาะเมื่อมันเป็นแผงของบอทตัวนี้จริงตามปุ่มบนข้อความ
    const sentView = {
      id: sent.id,
      author: sent.author || { id: botUserId },
      components: sent.components || payload?.components || [],
      createdTimestamp: sent.createdTimestamp || Date.now(),
      delete: typeof sent.delete === 'function' ? () => sent.delete() : undefined
    };
    if (isBotPanelMessage(sentView, botUserId, markers)) panels.push(sentView);
  }
  panels.sort(
    (a, b) => (Number(b.createdTimestamp) || 0) - (Number(a.createdTimestamp) || 0));
  const [keeper, ...duplicates] = panels;
  const removedDuplicates = keeper ? await deleteOwnPanels(duplicates) : 0;
  return {
    ...base,
    posted: String(keeper?.id || '') === String(sent.id),
    updated: Boolean(keeper) && String(keeper.id) !== String(sent.id),
    scanKnown: true,
    found: panels.length > 1,
    messageId: String(keeper?.id || sent.id),
    removedDuplicates
  };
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
 * keepNewest=false ลบทุกใบ เพราะกำลังจะส่งใบใหม่แทน (กดลองส่งการ์ด)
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
 * เดิมเก็บกวาดเฉพาะใบในห้านาทีแรก ใบเก่าเลยค้างสะสมทุกครั้งที่กดลองส่ง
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

// ---------- แผงเก่าในห้องระบบ: หาให้เจอ แก้ใบเดิมให้เป็นปัจจุบัน ----------
// เดิมตัววางแผงแก้เฉพาะแผงชนิดที่ทางนั้นกำลังวางอยู่ แผงชนิดอื่นที่ค้าง
// ในห้องระบบ (แผงลบห้อง/ยศ แผงโหมดจำลอง แผงกัน raid แผงหลักรุ่นเก่า)
// ไม่มีใครแตะเลย ข้อความคำว่าทดสอบกับรูปเบลอจากรุ่นก่อนจึงค้างอยู่
// ทั้งที่กดตั้งค่าทั้งหมดไปแล้ว ส่วนนี้จำแนกแผงของบอทเองทุกชนิดจาก
// รหัสปุ่มจริง ตรวจว่าเก่าตรงไหน แล้ววางแผนแก้ใบล่าสุดและลบใบซ้ำ
// ข้อความของคน ข้อความออเดอร์ และปุ่มส่วนตัวของสมาชิกไม่เข้าแผนนี้
export const SYSTEM_PANEL_KINDS = Object.freeze([
  Object.freeze({ kind: 'cleanup', labelTh: 'แผงลบห้อง/ยศ', markers: Object.freeze(['gc:']) }),
  Object.freeze({
    kind: 'testmode', labelTh: 'แผงโหมดจำลอง',
    markers: Object.freeze([
      'meovv_test_panel', 'meovv_test_on', 'meovv_test_off', 'meovv_test_daily',
      'meovv_test_pack', 'meovv_test_order', 'meovv_test_role_buy',
      'meovv_test_grant', 'meovv_test_approve', 'meovv_test_reject'
    ])
  }),
  Object.freeze({ kind: 'antiraid', labelTh: 'แผงกัน raid', markers: Object.freeze(['meovv_ar:', 'meovv_ar_log_channel']) }),
  Object.freeze({ kind: 'template', labelTh: 'แผงเลือกแบบเซิร์ฟเวอร์', markers: Object.freeze(['cp_template:']) }),
  Object.freeze({ kind: 'guide', labelTh: 'คู่มือเริ่มต้น', markers: Object.freeze(['cp_interest:']) }),
  Object.freeze({
    kind: 'control', labelTh: 'แผงหลัก',
    markers: Object.freeze(['cp:home:', 'cp:open:', 'cp:act:', 'meovv_panel_main'])
  }),
  Object.freeze({ kind: 'welcome', labelTh: 'แผงห้องต้อนรับ', markers: Object.freeze(['meovv_welcome_info']) }),
  Object.freeze({ kind: 'verify', labelTh: 'แผงยืนยันตัวตน', markers: Object.freeze(['meovv_verify']) }),
  Object.freeze({
    kind: 'ticket', labelTh: 'แผงเปิดตั๋ว',
    markers: Object.freeze(['meovv_ticket_open', 'meovv_ticket_select'])
  }),
  Object.freeze({ kind: 'roleshop', labelTh: 'แผงร้านยศ', markers: Object.freeze([...SHOP_PANEL_MARKERS]) }),
  Object.freeze({
    kind: 'cards', labelTh: 'แผงการ์ด',
    markers: Object.freeze(['cc_open', 'cc_daily', 'cc_coins'])
  }),
  Object.freeze({ kind: 'shop_home', labelTh: 'แผงหน้าร้าน', markers: Object.freeze(['xm_home', 'xm_topup', 'xm_balance']) }),
  Object.freeze({ kind: 'faq', labelTh: 'แผงคำถามที่พบบ่อย', markers: Object.freeze(['meovv_faq_menu', 'meovv_faq:']) })
]);

export const SYSTEM_PANEL_KIND_BY_ID = Object.freeze(
  Object.fromEntries(SYSTEM_PANEL_KINDS.map(item => [item.kind, item]))
);

// แผงใบนี้เป็นแผงระบบชนิดไหน ดูจากรหัสปุ่มจริงของบอทตัวนี้เท่านั้น
// ปุ่มส่วนตัวที่มีรหัสคนต่อท้าย (cc_open:<รหัสคน>) ไม่ใช่แผงประจำห้อง
export function classifyBotPanelMessage(message, botUserId = '') {
  if (!message?.id || !botUserId
    || String(message.author?.id || '') !== String(botUserId)) return '';
  // แผงร้านยศตอนเปิดโหมดจำลองมีปุ่ม meovv_test_* ปนอยู่ด้วย
  // เดิมจำแนกตามลำดับรายการแล้วตีเป็นแผงโหมดจำลอง ภาพหัวมงกุฎ
  // เลยถูกตัดสินว่ายังไม่ขยับทุกรอบ และรอบรีเฟรชประกอบแผงจำลอง
  // ไปแก้ทับแผงร้านยศ เจอเครื่องหมายร้านยศให้ตัดสินเป็นร้านยศก่อน
  if (isBotPanelMessage(message, botUserId, [...SHOP_PANEL_MARKERS])) {
    return 'roleshop';
  }
  for (const item of SYSTEM_PANEL_KINDS) {
    if (isBotPanelMessage(message, botUserId, [...item.markers])) return item.kind;
  }
  return '';
}

function panelEmbeds(message) {
  return (Array.isArray(message?.embeds) ? message.embeds : [])
    .map(embed => (embed && typeof embed.toJSON === 'function' ? embed.toJSON() : embed))
    .filter(embed => embed && typeof embed === 'object');
}

// ข้อความทั้งหมดที่สมาชิกเห็นบนแผง รวมข้อความในคอมโพเนนต์รุ่นใหม่
// ป้ายปุ่ม และตัวเลือกในเมนู จะได้เจอคำเก่าที่ซ่อนอยู่ในปุ่มด้วย
export function panelMessageText(message) {
  const parts = [String(message?.content || '')];
  for (const embed of panelEmbeds(message)) {
    parts.push(
      embed.author?.name || '', embed.title || '', embed.description || '',
      embed.footer?.text || '',
      ...(Array.isArray(embed.fields)
        ? embed.fields.flatMap(field => [field?.name || '', field?.value || '']) : [])
    );
  }
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const raw = typeof node.toJSON === 'function' && !node.customId && !node.custom_id
      ? node.toJSON() : node;
    if (!raw || typeof raw !== 'object') return;
    // คอมโพเนนต์ข้อความรุ่นใหม่เก็บเนื้อหาไว้ที่ content ปุ่มเก็บที่ label
    if (raw.type === 10 && raw.content) parts.push(String(raw.content));
    if (raw.label) parts.push(String(raw.label));
    if (raw.placeholder) parts.push(String(raw.placeholder));
    if (Array.isArray(raw.options)) {
      for (const option of raw.options) {
        parts.push(String(option?.label || ''), String(option?.description || ''));
      }
    }
    if (Array.isArray(raw.components)) walk(raw.components);
    if (raw.accessory) walk(raw.accessory);
    if (raw !== node && Array.isArray(node.components)) walk(node.components);
  };
  walk(message?.components || []);
  return parts.filter(Boolean).join('\n');
}

// รูปทุกใบที่โชว์บนแผง: รูปใหญ่ รูปย่อ รูปในแกลเลอรีคอมโพเนนต์ และไฟล์แนบ
export function panelMessageImages(message) {
  const urls = [];
  const push = value => {
    const url = String(value || '').trim();
    if (url && !urls.includes(url)) urls.push(url);
  };
  for (const embed of panelEmbeds(message)) {
    push(embed.image?.url || embed.image?.proxy_url);
    push(embed.thumbnail?.url || embed.thumbnail?.proxy_url);
    push(embed.author?.icon_url);
    push(embed.footer?.icon_url);
  }
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const raw = typeof node.toJSON === 'function' && !node.customId && !node.custom_id
      ? node.toJSON() : node;
    if (!raw || typeof raw !== 'object') return;
    push(raw.media?.url);
    if (Array.isArray(raw.items)) {
      for (const item of raw.items) push(item?.media?.url);
    }
    if (Array.isArray(raw.components)) walk(raw.components);
    if (raw.accessory) walk(raw.accessory);
    if (raw !== node && Array.isArray(node.components)) walk(node.components);
  };
  walk(message?.components || []);
  const attachments = message?.attachments;
  const attachmentList = Array.isArray(attachments)
    ? attachments
    : (attachments && typeof attachments.values === 'function'
      ? [...attachments.values()] : []);
  for (const attachment of attachmentList) {
    if (/^image\//i.test(String(attachment?.contentType || attachment?.content_type || ''))
      || /\.(png|jpe?g|gif|webp)$/i.test(String(attachment?.name || attachment?.url || ''))) {
      push(attachment?.url || attachment?.proxyURL || attachment?.proxy_url);
    }
  }
  return urls;
}

// แยกรูปใหญ่หัวแผงออกจากรูปย่อเล็ก ภาพใหญ่คือรูปใน embed กับ
// แกลเลอรีเต็มแถบ รูปย่อคือ thumbnail กับ accessory ข้างหัวข้อ
// GIF อิโมจิอยู่รูปย่อได้ไม่เบลอ แต่อยู่ภาพใหญ่แล้วเบลอเป็นอิโมจิยักษ์
export function panelMessageImageRoles(message) {
  const large = [];
  const small = [];
  const push = (list, value) => {
    const url = String(value || '').trim();
    if (url && !list.includes(url)) list.push(url);
  };
  for (const embed of panelEmbeds(message)) {
    push(large, embed.image?.url || embed.image?.proxy_url);
    push(small, embed.thumbnail?.url || embed.thumbnail?.proxy_url);
  }
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const raw = typeof node.toJSON === 'function' && !node.customId && !node.custom_id
      ? node.toJSON() : node;
    if (!raw || typeof raw !== 'object') return;
    if (raw.type === 12 && Array.isArray(raw.items)) {
      for (const item of raw.items) push(large, item?.media?.url);
    }
    if (raw.type === 11) push(small, raw.media?.url);
    if (Array.isArray(raw.components)) walk(raw.components);
    if (raw.accessory) walk(raw.accessory);
    if (raw !== node && Array.isArray(node.components)) walk(node.components);
  };
  walk(message?.components || []);
  return { large, small };
}

const NOTO_EMOJI_RE = /^https:\/\/fonts\.gstatic\.com\/s\/e\/notoemoji\//i;

// รูปบนแผงระบบต้องเป็นแบนเนอร์ชัดจากทะเบียนภาพแจกฟรี หรืออิโมจิ
// เคลื่อนไหว Google Noto ในรูปย่อเล็กเท่านั้น รูปอื่นถือว่าเก่า
// เสี่ยงเบลอหรือพัง ไม่สร้างรูปเองและไม่เดารูปแทนจากที่อื่น
// อิโมจิในภาพใหญ่แยกตัดสินที่ assessBotPanelStaleness ตามตำแหน่งรูป
export function assessPanelImage(url) {
  const text = String(url || '').trim();
  if (!text) return { stale: false, reason: '', reasonTh: '' };
  if (NOTO_EMOJI_RE.test(text)) return { stale: false, reason: '', reasonTh: '' };
  if (isRegisteredFreeImageUrl(text)) {
    const width = Number(text.match(/[?&]w=(\d+)/)?.[1]
      || text.match(/\/(\d+)px-/)?.[1] || 0);
    // รูปย่อเล็กใช้ได้ แต่รูปใหญ่ที่ขอมาแคบกว่า 800 จุดภาพจะเบลอบนแผง
    if (width && width < 512) {
      return { stale: true, reason: 'blurry_image', reasonTh: 'รูปบนแผงเล็กจนเบลอ' };
    }
    return { stale: false, reason: '', reasonTh: '' };
  }
  const mapped = legacyFreeImageUrl(text, 1200, 400);
  if (mapped && mapped !== text) {
    return { stale: true, reason: 'legacy_image', reasonTh: 'รูปบนแผงเป็นลิงก์รุ่นเก่า' };
  }
  if (/\.svg($|[?#])/i.test(text) || text.startsWith('/') || text.startsWith('attachment://')) {
    return { stale: true, reason: 'broken_image', reasonTh: 'รูปบนแผงแสดงใน Discord ไม่ได้หรือเป็นไฟล์แนบเก่า' };
  }
  const width = Number(text.match(/[?&](?:w|width)=(\d+)/)?.[1]
    || text.match(/\/(\d{2,3})\.(?:png|jpe?g|gif|webp)(?:$|[?#])/i)?.[1] || 0);
  if (width && width < 512) {
    return { stale: true, reason: 'blurry_image', reasonTh: 'รูปบนแผงเล็กจนเบลอ' };
  }
  return {
    stale: true,
    reason: 'unregistered_image',
    reasonTh: 'รูปบนแผงไม่ได้มาจากทะเบียนภาพแจกฟรี'
  };
}

// ปุ่มบนแผงใช้อิโมจิเคลื่อนไหวประจำเซิร์ฟเวอร์ตัวที่กำหนดอยู่ไหม
// ดูจากอิโมจิของปุ่มจริงในคอมโพเนนต์ ไม่เดาจากข้อความบนแผง
// อิโมจิเคลื่อนไหวชื่ออื่นไม่นับ แผงตั๋วต้องเป็น meovv_ticket และ
// ปุ่มประกายต้องเป็น meovv_sparkles ตัวที่อัปโหลดไว้จริงเท่านั้น
// exactId=true คือรหัสปุ่มต้องตรงเป๊ะ กันปุ่มส่วนตัวชื่อขึ้นต้นคล้ายกัน
function panelButtonList(message) {
  const list = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const raw = typeof node.toJSON === 'function' && !node.customId && !node.custom_id
      ? node.toJSON() : node;
    if (!raw || typeof raw !== 'object') return;
    const id = String(raw.customId || raw.custom_id || raw.data?.custom_id || '');
    if (id) {
      list.push({
        id,
        emoji: raw.emoji || node.emoji || raw.data?.emoji || null,
        label: String(raw.label || node.label || raw.data?.label || '')
      });
    }
    if (Array.isArray(raw.components)) walk(raw.components);
    if (raw.accessory) walk(raw.accessory);
    if (raw !== node && Array.isArray(node.components)) walk(node.components);
  };
  walk(message?.components || []);
  return list;
}

function panelButtonIdMatches(id, wantedId, exactId) {
  return exactId ? id === wantedId : id === wantedId || id.startsWith(`${wantedId}:`);
}

export function hasAnimatedPanelButton(message, {
  customId = '', emojiName = '', exactId = false
} = {}) {
  const wantedId = String(customId || '');
  const wantedEmoji = String(emojiName || '').toLowerCase();
  if (!wantedId || !wantedEmoji) return false;
  return panelButtonList(message).some(button =>
    panelButtonIdMatches(button.id, wantedId, exactId)
    && button.emoji?.id && button.emoji?.animated
    && String(button.emoji.name || '').toLowerCase() === wantedEmoji);
}

// แผงใบนี้มีปุ่มรหัสนี้อยู่จริงไหม ใช้แยกปุ่มยังนิ่งออกจากปุ่มที่แผง
// รุ่นนั้นไม่มีเลย แผงเก่าที่ไม่มีปุ่มร้านค้าจะได้ไม่ถูกตัดสินว่าเก่า
// เพราะปุ่มที่ตัวเองไม่เคยมี
export function hasPanelButton(message, { customId = '', exactId = false } = {}) {
  const wantedId = String(customId || '');
  if (!wantedId) return false;
  return panelButtonList(message)
    .some(button => panelButtonIdMatches(button.id, wantedId, exactId));
}

export function hasAnimatedTicketButton(message) {
  return hasAnimatedPanelButton(message, {
    customId: 'meovv_ticket_open', emojiName: 'meovv_ticket'
  });
}

// ปุ่มลิงก์บนแผง เช่น ปุ่มไปห้องยืนยันตัวตนในห้องต้อนรับ
// ข้อความบอกให้กดปุ่มไปห้องนั้น ปุ่มต้องมีจริงบนแผงใบเดียวกัน
export function panelLinkUrls(message) {
  const urls = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const raw = typeof node.toJSON === 'function' && !node.customId && !node.custom_id
      ? node.toJSON() : node;
    if (!raw || typeof raw !== 'object') return;
    const url = String(raw.url || node.url || '');
    if (url && (raw.type === 2 || Number(raw.style) === 5)) urls.push(url);
    if (Array.isArray(raw.components)) walk(raw.components);
    if (raw.accessory) walk(raw.accessory);
    if (raw !== node && Array.isArray(node.components)) walk(node.components);
  };
  walk(message?.components || []);
  return urls;
}

export function hasVerifyRoomLinkButton(message) {
  return panelLinkUrls(message).some(url =>
    /^https:\/\/(?:ptb\.|canary\.)?discord\.com\/channels\/\d{15,22}\/\d{15,22}/.test(url));
}

// แผงที่ใช้ปุ่มประกายเคลื่อนไหว: ต้อนรับ ยืนยันตัวตน และการ์ด
// เดิมตัวตรวจเช็กเฉพาะปุ่มตั๋ว แผงสามชนิดนี้ปุ่มยังเป็นอิโมจิยูนิโคดนิ่ง
// แต่รูปย่อขยับและรูปชัด เลยถูกมองว่าเป็นปัจจุบันและไม่เคยถูกรีเฟรช
const SPARKLES_BUTTON_BY_KIND = Object.freeze({
  welcome: Object.freeze({ customId: 'meovv_welcome_info', exactId: false }),
  verify: Object.freeze({ customId: 'meovv_verify', exactId: false }),
  cards: Object.freeze({ customId: 'cc_open', exactId: true })
});

// ปุ่มอิโมจิร้านค้าเคลื่อนไหวบนแผงประจำห้อง ชื่ออิโมจิในเซิร์ฟเวอร์
// เป็น meovv_<id> ตามทะเบียนชุดร้านค้า แผงเก่าปุ่มพวกนี้ยังเป็น
// อิโมจิยูนิโคดนิ่ง ต้องรีเฟรชใบเดิมให้หยิบตัวที่อัปโหลดไว้ไปใช้
// ตรวจเฉพาะปุ่มที่มีอยู่จริงบนแผงใบนั้น ปุ่มที่ไม่มีไม่นับว่าเก่า
const SHOP_BUTTONS_BY_KIND = Object.freeze({
  cards: Object.freeze([
    Object.freeze({ customId: 'cc_daily', emojiName: 'meovv_free', labelTh: 'รับเหรียญวันนี้' }),
    Object.freeze({ customId: 'cc_coins', emojiName: 'meovv_money', labelTh: 'เช็กเหรียญ' })
  ]),
  faq: Object.freeze([
    Object.freeze({ customId: 'meovv_faq:buy', emojiName: 'meovv_package', labelTh: 'วิธีสั่งซื้อ' }),
    Object.freeze({ customId: 'meovv_faq:topup', emojiName: 'meovv_money', labelTh: 'วิธีเติมเงิน' }),
    Object.freeze({ customId: 'meovv_faq:warranty', emojiName: 'meovv_lock', labelTh: 'เงื่อนไขประกัน' }),
    Object.freeze({ customId: 'meovv_faq:contact', emojiName: 'meovv_ticket', labelTh: 'ติดต่อทีมงาน' })
  ]),
  antiraid: Object.freeze([
    Object.freeze({ customId: 'meovv_ar:toggle_enabled', emojiName: 'meovv_lock', labelTh: 'ออโต้มอด' }),
    Object.freeze({ customId: 'meovv_ar:toggle_invite', emojiName: 'meovv_bell', labelTh: 'กันลิงก์เชิญ' }),
    Object.freeze({ customId: 'meovv_ar:toggle_spam', emojiName: 'meovv_warning', labelTh: 'กันสแปม' }),
    Object.freeze({ customId: 'meovv_ar:toggle_new_account', emojiName: 'meovv_eyes', labelTh: 'กันบัญชีใหม่' })
  ]),
  cleanup: Object.freeze([
    Object.freeze({ customId: 'gc:test_delete_channel', emojiName: 'meovv_x', labelTh: 'ลบห้องใช้งาน' }),
    Object.freeze({ customId: 'gc:test_delete_role', emojiName: 'meovv_warning', labelTh: 'ลบยศใช้งาน' })
  ]),
  shop_home: Object.freeze([
    Object.freeze({ customId: 'xm_topup', emojiName: 'meovv_money', labelTh: 'เติมเงิน' }),
    Object.freeze({ customId: 'xm_balance', emojiName: 'meovv_chart', labelTh: 'เช็กเงิน' })
  ])
});

// อิโมจิบนตัวเลือกเมนูทุกใบในแผง ใช้ตรวจตัวซ้ำกับปุ่มในแผงเดียวกัน
function panelSelectOptionEmojis(message) {
  const names = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const raw = typeof node.toJSON === 'function' && !node.customId && !node.custom_id
      ? node.toJSON() : node;
    if (!raw || typeof raw !== 'object') return;
    const options = raw.options || node.options || raw.data?.options;
    if (Array.isArray(options)) {
      for (const option of options) {
        const emoji = option?.emoji || option?.data?.emoji;
        if (emoji?.name) names.push(String(emoji.name));
        else if (typeof emoji === 'string') names.push(emoji);
      }
    }
    if (Array.isArray(raw.components)) walk(raw.components);
    if (raw.accessory) walk(raw.accessory);
    if (raw !== node && Array.isArray(node.components)) walk(node.components);
  };
  walk(message?.components || []);
  return names;
}

/**
 * แผงใบนี้เก่าตรงไหนบ้าง คืนชนิดแผง เหตุผล และรูปปัจจุบันที่ควรใช้แทน
 * แผงที่ข้อความปัจจุบันและรูปชัดจากทะเบียนแล้ว ไม่ต้องแก้ซ้ำ
 */
export function assessBotPanelStaleness(message, { botUserId = '', productCount = null, roleItemCount = null, forceKinds = [] } = {}) {
  const kind = classifyBotPanelMessage(message, botUserId);
  if (!kind) {
    return { kind: '', stale: false, reasons: [], reasonsTh: [], imageUrls: [] };
  }
  const reasons = [];
  const reasonsTh = [];
  const add = (reason, reasonTh) => {
    if (!reasons.includes(reason)) {
      reasons.push(reason);
      reasonsTh.push(reasonTh);
    }
  };
  // คำเก่าทุกแบบ ไม่ใช่แค่ทดสอบ เดิมแผงที่เขียนว่าทดลองหรือเดโม
  // ถูกมองว่าเป็นปัจจุบัน เลยไม่เคยถูกรีเฟรชสักรอบ
  // แผงรุ่นเก่าแบบ embed ต้องรีเฟรชเป็น Components V2 ทุกใบ
  // ธงข้อความอ่านได้ทั้งเลขตรงและตัวเก็บธงของ discord.js
  if (!isComponentsV2Message(message)) {
    add('not_components_v2', 'แผงยังเป็นแบบเก่า ไม่ใช่ Components V2');
  }
  // แผงต้อนรับบอกให้กดปุ่มไปห้องยืนยันตัวตน ปุ่มลิงก์ต้องมีจริง
  // เดิมบางทางวางแผงมีแค่ปุ่มวิธีเริ่มต้น ข้อความกับปุ่มเลยไม่ตรงกัน
  if (kind === 'welcome' && !hasVerifyRoomLinkButton(message)) {
    add('missing_verify_link', 'แผงต้อนรับยังไม่มีปุ่มไปห้องยืนยันตัวตน');
  }
  // แผงที่ประกาศจำนวนสินค้า/รายการยศไม่ตรงปัจจุบันคือแผงเก่า
  // เดิมตรวจแค่รูปกับอิโมจิ แผงเขียนสินค้า 204 ชิ้นทั้งที่ขายจริง 8 รายการ
  // เลยถูกมองว่าสดและไม่เคยถูกแก้ ตัวเลขบนแผงต้องตรงของจริงเสมอ
  const panelText = panelMessageText(message);
  const countChecks = [
    { pattern: /สินค้า\s*([\d,]+)\s*(?:ชิ้น|รายการ)/g, current: productCount, labelTh: 'สินค้า' },
    { pattern: /(?:รายการยศ(?:ที่ขาย)?|ยศที่ขาย|ยศขาย)\s*[:：]?\s*([\d,]+)\s*รายการ/g, current: roleItemCount, labelTh: 'รายการยศ' }
  ];
  for (const check of countChecks) {
    if (!Number.isFinite(Number(check.current)) || check.current === null) continue;
    for (const match of panelText.matchAll(check.pattern)) {
      const shown = Number(String(match[1]).replace(/,/g, ''));
      if (Number.isFinite(shown) && shown !== Number(check.current)) {
        add('stale_count',
          `แผงเขียน${check.labelTh} ${shown.toLocaleString('th-TH')} แต่ปัจจุบันมี ${Number(check.current).toLocaleString('th-TH')} ต้องแก้แผงให้ตรงของจริง`);
        break;
      }
    }
  }
  if ((Array.isArray(forceKinds) ? forceKinds : []).includes(kind)) {
    add('version_refresh', 'บอทเริ่มรอบใหม่ รีเฟรชแผงนี้ให้เป็นข้อความรุ่นปัจจุบัน');
  }
  const legacyWord = panelMessageText(message)
    .match(/ทดสอบ|ทดลอง|เดโม|(?<!จำ)ลองลบ|(?<!จำ)ลองสร้างใหม่|(?<!จำ)ลองใช้|(?<!จำ)ลองซื้อ/);
  if (legacyWord) {
    add('legacy_word', `ข้อความบนแผงยังมีคำว่า${legacyWord[0]}`);
  }
  const imageUrls = panelMessageImages(message);
  // แผงระบบทุกใบต้องมีรูป เดิมแผงเปิดตั๋วไม่มีรูปเลยถูกมองว่าปกติ
  // กดตั้งค่ากี่รอบก็ไม่มีใครเติมรูปให้
  if (!imageUrls.length) {
    add('missing_image', 'แผงยังไม่มีรูป');
  }
  for (const url of imageUrls) {
    const verdict = assessPanelImage(url);
    if (verdict.stale) add(verdict.reason, verdict.reasonTh);
  }
  // แผงเปิดตั๋วต้องมีอิโมจิตั๋วเคลื่อนไหว Google Noto เป็นรูปย่อ
  // มีแค่รูปใหญ่หรืออิโมจิธรรมดาในป้ายปุ่มถือว่ายังไม่ครบ
  if (kind === 'ticket'
    && !imageUrls.some(url => /notoemoji\/latest\/1f39f\//i.test(url))) {
    add('missing_animated_ticket', 'อิโมจิตั๋วบนแผงยังไม่ขยับ');
  }
  // ปุ่มเปิดตั๋วต้องใช้อิโมจิเคลื่อนไหวที่อัปโหลดเข้าเซิร์ฟเวอร์แล้ว
  // อิโมจิยูนิโคดบนปุ่มนิ่งเสมอ เดิมตรวจแค่รูปย่อ แผงที่รูปย่อขยับแต่
  // ปุ่มยังนิ่งเลยถูกมองว่าปัจจุบัน กดตั้งค่ากี่รอบปุ่มก็ไม่ขยับ
  if (kind === 'ticket' && !hasAnimatedTicketButton(message)) {
    add('still_ticket_button', 'อิโมจิปุ่มเปิดตั๋วยังไม่ขยับ');
  }
  // ปุ่มประกายบนแผงต้อนรับ ยืนยันตัวตน และการ์ด ต้องขยับเหมือนกัน
  // อัปโหลด meovv_sparkles เข้าเซิร์ฟเวอร์แล้วแต่แผงเก่ายังใช้อิโมจิ
  // ยูนิโคดนิ่ง ต้องรีเฟรชแผงเดิมให้หยิบอิโมจิประจำเซิร์ฟเวอร์ไปใช้
  const sparklesButton = SPARKLES_BUTTON_BY_KIND[kind];
  if (sparklesButton && !hasAnimatedPanelButton(message, {
    ...sparklesButton, emojiName: 'meovv_sparkles'
  })) {
    add('still_sparkles_button', 'อิโมจิประกายบนปุ่มแผงยังไม่ขยับ');
  }
  // ปุ่มร้านค้าบนแผงเก่ายังนิ่ง ทั้งที่อัปโหลดชุดอิโมจิเข้าเซิร์ฟเวอร์
  // แล้วตอนตั้งค่าทั้งหมด ต้องรีเฟรชแผงเดิม ปุ่มขยับครบแล้วไม่แก้ซ้ำ
  const stillShopButtons = (SHOP_BUTTONS_BY_KIND[kind] || [])
    .filter(button => hasPanelButton(message, { ...button, exactId: true })
      && !hasAnimatedPanelButton(message, { ...button, exactId: true }));
  if (stillShopButtons.length) {
    add('still_shop_button',
      `อิโมจิปุ่ม${stillShopButtons.map(button => button.labelTh).join(' / ')}บนแผงยังไม่ขยับ`);
  }
  // แผงระบบทุกชนิดยกเว้นแผงหลักใช้รูปย่ออิโมจิเคลื่อนไหว Google Noto
  // แผงเก่ารูปย่อเป็นภาพนิ่งหรือไม่มีรูปย่อ ต้องรีเฟรชให้ขยับเหมือนกัน
  // อิโมจิต้องอยู่รูปย่อเล็กเท่านั้น ภาพใหญ่หัวแผงเป็นแบนเนอร์เมือง
  // ลอยฟ้าจากทะเบียนภาพฟรี GIF อิโมจิ 512 จุดภาพขยายเต็มแถบเบลอ
  const imageRoles = panelMessageImageRoles(message);
  if (kind !== 'control' && kind !== 'ticket'
    && !imageRoles.small.some(url => NOTO_EMOJI_RE.test(url))) {
    add('missing_animated_thumbnail', 'อิโมจิเคลื่อนไหวบนแผงยังไม่มี');
  }
  // แผงหลักเก่ามีแค่รูปย่อ ไม่มีแบนเนอร์ภาพใหญ่ ต้องรีเฟรชเติมให้
  if (!imageRoles.large.length) {
    add('missing_banner', 'แผงยังไม่มีแบนเนอร์ภาพใหญ่หัวแผง');
  }
  // ภาพบอลลูนซีดรุ่นก่อนไม่ใช่เมืองลอยฟ้า แผงเก่าต้องรีเฟรชเปลี่ยนภาพ
  if (imageRoles.large.some(url => /26131289/.test(url))) {
    add('balloon_banner', 'ภาพหัวแผงยังเป็นบอลลูนซีด ไม่ใช่เมืองลอยฟ้า');
  }
  // ภาพหัวต้องตรงภาพแฟนตาซีแสงเหนือดาวประจำระบบนั้น แผงเก่าที่ค้าง
  // เมืองจริงเทาหม่น ฟ้าซีด หรือภาพประจำระบบอื่น ต้องรีเฟรชใบเดิมเอง
  // ไม่ค้างเพราะภาพเก่ายังอยู่ในทะเบียน ภาพเจ้าของตั้งเองนอกทะเบียน
  // ถูกตัดสินที่ assessPanelImage อยู่แล้ว ไม่ซ้ำเหตุผลตรงนี้
  const currentBannerKey = PANEL_IMAGE_KEYS[kind];
  if (currentBannerKey && imageRoles.large.some(url => {
    const key = registeredFreeImageKey(url);
    return key && (RETIRED_PANEL_IMAGE_KEYS.includes(key) || key !== currentBannerKey);
  })) {
    add('stale_banner', 'ภาพหัวแผงยังเป็นภาพเก่า ไม่ใช่ภาพแสงเหนือดาวประจำระบบนี้');
  }
  if (imageRoles.large.some(url => NOTO_EMOJI_RE.test(url))) {
    add('giant_emoji_header',
      'ภาพหัวแผงเป็นอิโมจิยักษ์เบลอ ต้องเปลี่ยนเป็นแบนเนอร์เมืองลอยฟ้า');
  }
  // เครดิตภาพหัว (ชื่อภาพ ผู้สร้าง สิทธิ์) ต้องอยู่ในแผงเดียวกัน เดิม
  // ตัวตรวจไม่เช็กเครดิต แผงภาพถูกแต่ไม่มีเครดิตเลยถูกมองว่าปัจจุบัน
  // และไม่เคยถูกรีเฟรชเติมเครดิตสักรอบ ภาพเจ้าของนอกทะเบียนไม่บังคับ
  const bannerCredit = currentBannerKey ? panelImageCredit(kind) : '';
  const showsSystemBanner = imageRoles.large.some(url =>
    registeredFreeImageKey(url) === currentBannerKey);
  if (bannerCredit && showsSystemBanner
    && !panelMessageText(message).includes(bannerCredit)) {
    add('missing_image_credit', 'แผงยังไม่มีเครดิตภาพหัว ชื่อภาพ ผู้สร้าง และสิทธิ์');
  }
  // ปุ่มที่ได้อิโมจิเคลื่อนไหวประจำเซิร์ฟเวอร์แล้ว แต่ชื่อปุ่มยังฝัง
  // อิโมจิธรรมดาไว้ข้างหน้า เห็นซ้ำสองตัวบนปุ่มเดียว แผงจำลองเก่า
  // เป็นแบบนี้ทั้งแผง ต้องรีเฟรชใบเดิมให้ชื่อปุ่มเหลือตัวขยับตัวเดียว
  // และอิโมจิตัวเดียวกันซ้ำบนปุ่มหรือตัวเลือกเมนูหลายใบในแผงเดียว
  // ก็ถือว่าเก่า แผงปัจจุบันแยกตัวกันทุกใบแล้ว
  const buttons = panelButtonList(message);
  const duplicateLabelButtons = buttons.filter(button =>
    button.emoji?.id && button.emoji?.animated
    && /^\s*(?:\p{Extended_Pictographic}|[▶⏹⏸◀⬅➡⬆⬇↩↪])/u.test(button.label || ''));
  const emojiNames = [
    ...buttons.map(button => button.emoji?.name),
    ...panelSelectOptionEmojis(message)
  ].map(name => String(name || '').trim()).filter(Boolean);
  const hasDuplicateEmoji = emojiNames.some(
    (name, index) => emojiNames.indexOf(name) !== index);
  if (duplicateLabelButtons.length || hasDuplicateEmoji) {
    add('duplicate_button_emoji', duplicateLabelButtons.length
      ? 'ชื่อปุ่มยังมีอิโมจิธรรมดาซ้ำกับตัวเคลื่อนไหว'
      : 'อิโมจิปุ่มหรือตัวเลือกเมนูซ้ำกันในแผงเดียว');
  }
  // คู่มือบอกให้กดปุ่มแผงหลักในห้องทีมงาน ปุ่มต้องอยู่บนคู่มือจริง
  // และหัวข้อต้องไม่ถูกตัดกลางประโยค คู่มือเก่าทั้งสองแบบต้องรีเฟรช
  if (kind === 'guide' && !hasPanelButton(message, {
    customId: 'meovv_panel_main', exactId: true
  })) {
    add('missing_guide_main_button', 'คู่มือยังไม่มีปุ่มแผงหลักตามที่คู่มือบอก');
  }
  if (kind === 'guide') {
    const titleLine = panelMessageText(message).split('\n')
      .find(line => line.includes('คู่มือเริ่มต้น')) || '';
    if (/…\s*$/.test(titleLine.trim())
      || (titleLine.includes('…') && !titleLine.includes(')'))) {
      add('truncated_guide_title', 'หัวข้อคู่มือถูกตัดจบกลางประโยค');
    }
  }
  // รูปย่อคู่มือต้องเป็นอิโมจิหลอดไฟเคลื่อนไหว Google Noto ประจำแผง
  // มีอิโมจิเคลื่อนไหวตัวอื่นค้างอยู่ก็ยังถือว่าเก่า ต้องรีเฟรชให้ตรงชุด
  if (kind === 'guide'
    && !imageRoles.small.some(url => /notoemoji\/latest\/1f4a1\//i.test(url))) {
    add('stale_guide_thumbnail', 'รูปย่อคู่มือเริ่มต้นเป็นรูปเก่า');
  }
  return {
    kind,
    labelTh: SYSTEM_PANEL_KIND_BY_ID[kind]?.labelTh || 'แผงระบบ',
    stale: reasons.length > 0,
    reasons,
    reasonsTh,
    imageUrls,
    // ภาพปัจจุบันประจำแผงเป็นแบนเนอร์เมืองลอยฟ้าจากทะเบียนภาพฟรี
    // อิโมจิเคลื่อนไหวอยู่รูปย่อเล็กกับปุ่ม ไม่ใช่ภาพใหญ่หัวแผงอีก
    currentImageUrl: panelImageUrl(kind, 1200, 400),
    currentImageCredit: panelImageCredit(kind)
  };
}

/**
 * วางแผนรีเฟรชแผงเก่าในห้องเดียว: แผงชนิดเดียวกันเก็บใบล่าสุดไว้แก้
 * ให้เป็นปัจจุบัน ใบเก่ากว่าเป็นตัวซ้ำของบอทเองให้ลบออก ข้อความของคน
 * และข้อความอื่นของบอทไม่เข้าแผนเลย
 */
export function planPanelRefresh(messages, { botUserId = '', productCount = null, roleItemCount = null, forceKinds = [] } = {}) {
  const list = Array.isArray(messages)
    ? messages
    : [...(messages?.values ? messages.values() : [])];
  const byKind = new Map();
  for (const message of list) {
    const assessed = assessBotPanelStaleness(message, { botUserId, productCount, roleItemCount, forceKinds });
    if (!assessed.kind) continue;
    const group = byKind.get(assessed.kind) || [];
    group.push({ message, assessed });
    byKind.set(assessed.kind, group);
  }
  const refresh = [];
  const duplicates = [];
  const fresh = [];
  for (const [kind, group] of byKind) {
    group.sort((a, b) => (Number(b.message.createdTimestamp) || 0)
      - (Number(a.message.createdTimestamp) || 0));
    const [keeper, ...older] = group;
    for (const duplicate of older) {
      duplicates.push({
        kind,
        labelTh: keeper.assessed.labelTh,
        messageId: String(duplicate.message.id),
        keeperId: String(keeper.message.id)
      });
    }
    const entry = {
      kind,
      labelTh: keeper.assessed.labelTh,
      messageId: String(keeper.message.id),
      markers: [...(SYSTEM_PANEL_KIND_BY_ID[kind]?.markers || [])],
      reasons: keeper.assessed.reasons,
      reasonsTh: keeper.assessed.reasonsTh,
      duplicateIds: older.map(item => String(item.message.id))
    };
    if (keeper.assessed.stale || older.length) refresh.push(entry);
    else fresh.push(entry);
  }
  return { refresh, duplicates, fresh, panelCount: [...byKind.values()].flat().length };
}
