// deliveryRoom.js — ห้องส่งมอบ Discord ส่วนตัวต่อออเดอร์
// จ่ายครบแล้วเปิดห้องที่เห็นกันเฉพาะลูกค้าเจ้าของออเดอร์ ทีมงาน และบอท
// คีย์/ของส่งในห้องนี้เท่านั้น ไม่ส่งในห้องสาธารณะ และไม่เก็บคีย์ลงคิวงาน
// ห้องผูกกับเลขออเดอร์ด้วยเครื่องหมายในหัวข้อห้อง เปิดซ้ำกี่ครั้งก็ได้ห้องเดิม
// ไฟล์นี้ไม่แตะเงิน ไม่ตัดสินว่าจ่ายจริงไหม คนเรียกต้องเช็กออเดอร์จ่ายครบก่อน

import { extractGuildIdFromOrder } from './aiQuota.js';

const DISCORD_ID_RE = /^\d{15,22}$/;
// ค่าบิตสิทธิ์ตาม Discord (ตรงกับ PermissionFlagsBits ของ discord.js)
const PERM = Object.freeze({
  ManageChannels: 16n,
  ViewChannel: 1024n,
  SendMessages: 2048n,
  EmbedLinks: 16384n,
  AttachFiles: 32768n,
  ReadMessageHistory: 65536n
});
const GUILD_TEXT = 0;

export const deliveryMarker = orderRef => `meovv:delivery:${String(orderRef || '').trim()}`;

// ชื่อห้อง Discord ใช้ตัวเล็กและขีดกลาง เลขออเดอร์อย่าง MV-20261221-AB12 กลายเป็น mv-20261221-ab12
export function deliveryRoomName(orderRef) {
  const slug = String(orderRef || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return `📦・ส่งมอบ-${slug || 'order'}`.slice(0, 100);
}

export function deliveryCustomerId(order) {
  const gift = String(order?.giftDiscordId || '').trim();
  if (DISCORD_ID_RE.test(gift)) return gift;
  const buyer = String(order?.discordUserId || '').trim();
  return DISCORD_ID_RE.test(buyer) ? buyer : '';
}

// แบบห้องที่จะสร้าง: ปิดไม่ให้คนทั่วไปเห็น เปิดให้ลูกค้า ทีมงาน และบอท
export function buildDeliveryRoomSpec({ order, guildId, botUserId = '', staffRoleId = '', categoryId = '' } = {}) {
  const ref = String(order?.ref || '').trim();
  if (!ref) throw new Error('เปิดห้องส่งมอบไม่ได้ ไม่รู้เลขออเดอร์');
  const customerId = deliveryCustomerId(order);
  if (!customerId) throw new Error(`ออเดอร์ ${ref} ยังไม่มีไอดี Discord ของลูกค้า เปิดห้องส่งมอบไม่ได้`);
  if (!DISCORD_ID_RE.test(String(guildId || ''))) throw new Error(`ออเดอร์ ${ref} ยังไม่รู้ว่าจะเปิดห้องในเซิร์ฟเวอร์ไหน`);

  const overwrites = [
    { id: String(guildId), deny: [PERM.ViewChannel] },
    { id: customerId, allow: [PERM.ViewChannel, PERM.SendMessages, PERM.ReadMessageHistory, PERM.AttachFiles] }
  ];
  if (DISCORD_ID_RE.test(String(botUserId || ''))) {
    overwrites.push({
      id: String(botUserId),
      allow: [PERM.ViewChannel, PERM.SendMessages, PERM.ReadMessageHistory, PERM.ManageChannels, PERM.AttachFiles, PERM.EmbedLinks]
    });
  }
  if (DISCORD_ID_RE.test(String(staffRoleId || '')) && String(staffRoleId) !== String(guildId)) {
    overwrites.push({ id: String(staffRoleId), allow: [PERM.ViewChannel, PERM.SendMessages, PERM.ReadMessageHistory] });
  }
  const spec = {
    name: deliveryRoomName(ref),
    type: GUILD_TEXT,
    topic: `ห้องส่งมอบออเดอร์ ${ref} · ${deliveryMarker(ref)}`,
    permissionOverwrites: overwrites,
    reason: `meovv ส่งมอบออเดอร์ ${ref}`
  };
  if (DISCORD_ID_RE.test(String(categoryId || ''))) spec.parent = String(categoryId);
  return spec;
}

// ปุ่มใต้ข้อความในห้องส่งมอบ กดแล้วบอทฝั่งหลักรับไปทำต่อ
// custom_id: delivery:help:<เลขออเดอร์> / delivery:close:<เลขออเดอร์>
export function buildDeliveryButtons(orderRef, { ordersUrl = '' } = {}) {
  const ref = String(orderRef || '').trim();
  const buttons = [
    { type: 2, style: 1, label: 'ขอความช่วยเหลือ', custom_id: `delivery:help:${ref}`.slice(0, 100) },
    { type: 2, style: 2, label: 'ปิดห้องนี้', custom_id: `delivery:close:${ref}`.slice(0, 100) }
  ];
  if (/^https:\/\//.test(String(ordersUrl || ''))) {
    buttons.push({ type: 2, style: 5, label: 'ดูออเดอร์ของฉัน', url: String(ordersUrl) });
  }
  return [{ type: 1, components: buttons }];
}

export function parseDeliveryButton(customId) {
  const m = String(customId || '').match(/^delivery:(help|close):(.+?)(:confirm)?$/);
  return m ? { action: m[1], orderRef: m[2], confirmed: Boolean(m[3]) } : null;
}

// ข้อความเปิดห้อง ไม่ใส่คีย์ในข้อความนี้ คีย์ตามมาในข้อความแยกตอนของพร้อม
export function buildDeliveryWelcome(order, { ordersUrl = '' } = {}) {
  const ref = String(order?.ref || '').trim();
  const title = String(order?.title || '').trim();
  const customerId = deliveryCustomerId(order);
  const lines = [
    customerId ? `สวัสดีครับ <@${customerId}> ห้องนี้เป็นห้องส่งมอบของคุณคนเดียว คนอื่นมองไม่เห็นครับ` : 'ห้องนี้เป็นห้องส่งมอบส่วนตัวครับ',
    '',
    `ออเดอร์ **${ref}**${title ? ` · ${title}` : ''}`,
    'ของที่ซื้อจะส่งให้ในห้องนี้ครับ เก็บไว้ดูย้อนหลังได้ตลอด',
    'ถ้าของยังไม่มา เปิดไม่ได้ หรือมีอะไรติดขัด กดปุ่มขอความช่วยเหลือด้านล่างได้เลย ทีมงานจะเข้ามาดูให้ในห้องนี้ครับ'
  ];
  return { content: lines.join('\n'), components: buildDeliveryButtons(ref, { ordersUrl }) };
}

// โชว์คีย์แบบปิดบางส่วนไว้ใช้ตอนต้องอ้างถึงคีย์นอกห้องส่งมอบ
export function maskDeliveredKey(key) {
  const text = String(key || '').trim();
  if (text.length <= 6) return text ? '••••••' : '';
  return `${text.slice(0, 4)}••••${text.slice(-2)}`;
}

// ข้อความส่งคีย์ ใช้เฉพาะในห้องส่งมอบส่วนตัวเท่านั้น
export function buildKeyMessage(order) {
  const ref = String(order?.ref || '').trim();
  const item = String(order?.deliveredItem || '').trim();
  if (!item) return null;
  return {
    content: [
      `ของออเดอร์ **${ref}** มาแล้วครับ`,
      '```',
      item.slice(0, 1500),
      '```',
      'เก็บไว้ดี ๆ นะครับ อย่าส่งต่อให้ใคร ถ้าใช้ไม่ได้กดปุ่มขอความช่วยเหลือในห้องนี้ได้เลย'
    ].join('\n'),
    components: buildDeliveryButtons(ref)
  };
}

function findExistingRoom(guild, orderRef) {
  const marker = deliveryMarker(orderRef);
  const name = deliveryRoomName(orderRef);
  const cache = guild?.channels?.cache;
  if (!cache || typeof cache.find !== 'function') return null;
  return cache.find(c => c.type === GUILD_TEXT && String(c.topic || '').includes(marker))
    || cache.find(c => c.type === GUILD_TEXT && c.name === name)
    || null;
}

// เปิดห้องให้ออเดอร์ มีห้องเดิมอยู่แล้วใช้ห้องเดิม ไม่เปิดซ้ำ
// guild คืออ็อบเจ็กต์เซิร์ฟเวอร์ของ discord.js (หรือตัวปลอมหน้าตาเดียวกันตอนเทสต์)
export async function ensureDeliveryRoom({ guild, order, botUserId = '', staffRoleId = '', categoryId = '', ordersUrl = '' } = {}) {
  if (!guild?.channels?.create) throw new Error('เปิดห้องส่งมอบไม่ได้ บอทยังไม่ได้เชื่อมเซิร์ฟเวอร์');
  const ref = String(order?.ref || '').trim();
  const existing = findExistingRoom(guild, ref);
  if (existing) return { channel: existing, channelId: existing.id, created: false, roomName: existing.name };
  const spec = buildDeliveryRoomSpec({ order, guildId: guild.id, botUserId, staffRoleId, categoryId });
  const channel = await guild.channels.create(spec);
  try {
    const sent = await channel.send(buildDeliveryWelcome(order, { ordersUrl }));
    if (sent?.pin) await sent.pin().catch(() => {});
  } catch {
    // ห้องเปิดได้แต่ข้อความแรกส่งไม่ผ่าน ไม่ต้องล้มทั้งงาน ลูกค้ายังเข้าห้องได้
  }
  return { channel, channelId: channel.id, created: true, roomName: channel.name };
}

function resolveGuildId(order, job, fallbackGuildId) {
  const fromPayload = String(job?.payload?.guildId || '').trim();
  if (DISCORD_ID_RE.test(fromPayload)) return fromPayload;
  const fromOrder = extractGuildIdFromOrder(order || {});
  if (DISCORD_ID_RE.test(fromOrder)) return fromOrder;
  const fallback = String(fallbackGuildId || '').trim();
  return DISCORD_ID_RE.test(fallback) ? fallback : '';
}

// ตัวทำงานชิ้น delivery_room ให้คิวหลังจ่ายเรียก
// getOrder(ref) คืนออเดอร์ล่าสุด, getGuild(guildId) คืนเซิร์ฟเวอร์ของบอท
// ผลลัพธ์ที่คืนเข้าคิวมีแค่เลขห้อง ไม่มีคีย์หรือข้อมูลลับ
export function createDeliveryRoomHandler({ getOrder, getGuild, botUserId = '', staffRoleId = '', categoryId = '', ordersUrl = '', fallbackGuildId = '' } = {}) {
  if (typeof getOrder !== 'function' || typeof getGuild !== 'function') {
    throw new Error('createDeliveryRoomHandler ต้องได้รับ getOrder และ getGuild');
  }
  return async job => {
    const order = await getOrder(job.orderRef);
    if (!order) throw new Error(`ไม่พบออเดอร์ ${job.orderRef} เปิดห้องส่งมอบไม่ได้`);
    const guildId = resolveGuildId(order, job, fallbackGuildId);
    if (!guildId) throw new Error(`ออเดอร์ ${job.orderRef} ยังไม่รู้เซิร์ฟเวอร์ที่จะเปิดห้องส่งมอบ`);
    const guild = await getGuild(guildId);
    if (!guild) throw new Error(`บอทเข้าเซิร์ฟเวอร์ ${guildId} ไม่ได้ เปิดห้องส่งมอบออเดอร์ ${job.orderRef} ไม่สำเร็จ`);
    const room = await ensureDeliveryRoom({ guild, order, botUserId, staffRoleId, categoryId, ordersUrl });
    return { channelId: room.channelId, created: room.created, roomName: room.roomName, guildId };
  };
}

// ตัวทำงานชิ้น key_send: ส่งคีย์เข้าห้องส่งมอบของออเดอร์นั้น
// ของยังไม่พร้อมให้เลื่อนไปรอรอบหน้า ไม่นับว่าพัง และไม่เก็บคีย์ลงผลลัพธ์ในคิว
export function createKeySendHandler({ getOrder, getGuild, botUserId = '', staffRoleId = '', categoryId = '', fallbackGuildId = '', retryAfterMs = 5 * 60_000 } = {}) {
  if (typeof getOrder !== 'function' || typeof getGuild !== 'function') {
    throw new Error('createKeySendHandler ต้องได้รับ getOrder และ getGuild');
  }
  return async job => {
    const order = await getOrder(job.orderRef);
    if (!order) throw new Error(`ไม่พบออเดอร์ ${job.orderRef} ส่งคีย์ไม่ได้`);
    const message = buildKeyMessage(order);
    if (!message) return { defer: true, retryAfterMs, reason: 'ของยังไม่พร้อมส่ง รอรอบหน้า' };
    const guildId = resolveGuildId(order, job, fallbackGuildId);
    if (!guildId) throw new Error(`ออเดอร์ ${job.orderRef} ยังไม่รู้เซิร์ฟเวอร์ที่จะส่งคีย์`);
    const guild = await getGuild(guildId);
    if (!guild) throw new Error(`บอทเข้าเซิร์ฟเวอร์ ${guildId} ไม่ได้ ส่งคีย์ออเดอร์ ${job.orderRef} ไม่สำเร็จ`);
    const room = await ensureDeliveryRoom({ guild, order, botUserId, staffRoleId, categoryId });
    await room.channel.send(message);
    return { sent: true, channelId: room.channelId, keyMasked: maskDeliveredKey(order.deliveredItem) };
  };
}
