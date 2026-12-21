// แผงทุกใบออกเป็น Components V2 จากจุดเดียว
// เดิมแต่ละระบบประกอบ embed ของตัวเองส่งตรงเข้า Discord แผงเลยหน้าตา
// คนละแบบและแก้ทีต้องไล่ทุกไฟล์ ตัวนี้แปลงข้อความที่มี embed หรือปุ่ม
// ให้เป็น Container + TextDisplay + MediaGallery + แถวปุ่มเดิมก่อนส่ง
// ปุ่ม เมนูเลือก อิโมจิเคลื่อนไหว และรหัสปุ่มเดิมอยู่ครบ กดต่อได้เหมือนเดิม
// ข้อความคุยธรรมดาที่ไม่มี embed และไม่มีปุ่ม ไม่แตะเลย
// รูปใช้เฉพาะลิงก์ที่แผงเดิมส่งมา ซึ่งเป็นภาพแจกฟรีสิทธิ์ชัดจากทะเบียน
// และอิโมจิเคลื่อนไหว Google Noto อยู่แล้ว ไม่สร้างรูปเองที่นี่

const IS_COMPONENTS_V2 = 32768;
const MAX_TEXT_CHARS = 4000;
const MAX_COMPONENTS = 40;

function rawOf(node) {
  if (!node || typeof node !== 'object') return node;
  if (typeof node.toJSON === 'function') {
    try { return node.toJSON(); } catch { return node; }
  }
  return node;
}

function textOf(value) {
  return String(value ?? '').trim();
}

function colorOf(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value & 0xffffff;
  const hex = String(value || '').replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(hex)) return parseInt(hex, 16);
  return undefined;
}

function mediaUrlOf(part) {
  const url = textOf(part?.url || part?.proxy_url || part?.proxyURL);
  return url || '';
}

// นับคอมโพเนนต์ทุกชั้นตามที่ Discord นับ รวมลูกใน Container และ Section
function countComponents(nodes) {
  let total = 0;
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    total += 1;
    if (Array.isArray(node.components)) node.components.forEach(walk);
    if (node.accessory) walk(node.accessory);
    if (Array.isArray(node.items)) total += node.items.length;
  };
  walk(nodes);
  return total;
}

function textCharsOf(nodes) {
  let total = 0;
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.type === 10) total += String(node.content || '').length;
    if (Array.isArray(node.components)) node.components.forEach(walk);
    if (node.accessory) walk(node.accessory);
  };
  walk(nodes);
  return total;
}

// ข้อความรวมเกินเพดาน ตัดจากก้อนยาวสุดก่อน หัวข้อกับปุ่มต้องอยู่ครบ
function fitTextBudget(containers) {
  let over = textCharsOf(containers) - MAX_TEXT_CHARS;
  if (over <= 0) return containers;
  const blocks = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.type === 10) blocks.push(node);
    if (Array.isArray(node.components)) node.components.forEach(walk);
  };
  walk(containers);
  blocks.sort((a, b) => String(b.content).length - String(a.content).length);
  for (const block of blocks) {
    if (over <= 0) break;
    const content = String(block.content || '');
    const keep = Math.max(40, content.length - over - 1);
    if (keep >= content.length) continue;
    block.content = `${content.slice(0, keep)}…`;
    over -= content.length - block.content.length;
  }
  return containers;
}

// คอมโพเนนต์เกินเพดาน ถอดเส้นคั่นกับรูปใหญ่ก่อน ปุ่มห้ามหาย
function fitComponentBudget(containers) {
  let guard = 0;
  while (countComponents(containers) > MAX_COMPONENTS && guard < 60) {
    guard += 1;
    let removed = false;
    for (const container of containers) {
      const children = container.components || [];
      const dropAt = children.findIndex(child => child.type === 14)
        ?? -1;
      const at = dropAt >= 0 ? dropAt : children.findIndex(child => child.type === 12);
      if (at >= 0) {
        children.splice(at, 1);
        removed = true;
        break;
      }
    }
    if (!removed) break;
  }
  return containers;
}

function embedToContainer(embed, { content = '', rows = [] } = {}) {
  const raw = rawOf(embed) || {};
  const children = [];
  const headingParts = [];
  if (content) headingParts.push(content);
  const authorName = textOf(raw.author?.name);
  if (authorName) headingParts.push(`-# ${authorName}`);
  const title = textOf(raw.title);
  if (title) {
    const linked = raw.url ? `[${title}](${raw.url})` : title;
    headingParts.push(`## ${linked}`);
  }
  const description = textOf(raw.description);
  const thumbnailUrl = mediaUrlOf(raw.thumbnail);
  const headText = headingParts.join('\n');
  if (thumbnailUrl && (headText || description)) {
    const texts = [];
    if (headText) texts.push({ type: 10, content: headText });
    if (description) texts.push({ type: 10, content: description });
    children.push({
      type: 9,
      components: texts.slice(0, 3),
      accessory: { type: 11, media: { url: thumbnailUrl } }
    });
  } else {
    if (headText) children.push({ type: 10, content: headText });
    if (description) children.push({ type: 10, content: description });
    if (thumbnailUrl) {
      children.push({
        type: 12,
        items: [{ media: { url: thumbnailUrl } }]
      });
    }
  }
  const imageUrl = mediaUrlOf(raw.image);
  if (imageUrl) {
    children.push({ type: 12, items: [{ media: { url: imageUrl } }] });
  }
  const fields = Array.isArray(raw.fields) ? raw.fields.filter(Boolean) : [];
  if (fields.length) {
    const lines = fields.map(field => {
      const name = textOf(field.name);
      const value = textOf(field.value) || '-';
      return name ? `**${name}**\n${value}` : value;
    });
    children.push({ type: 10, content: lines.join('\n\n') });
  }
  const footerText = textOf(raw.footer?.text);
  const stamp = raw.timestamp ? new Date(raw.timestamp) : null;
  const stampText = stamp && !Number.isNaN(stamp.getTime())
    ? `<t:${Math.floor(stamp.getTime() / 1000)}:f>`
    : '';
  if (footerText || stampText) {
    children.push({ type: 14, divider: true, spacing: 1 });
    children.push({
      type: 10,
      content: `-# ${[footerText, stampText].filter(Boolean).join(' · ')}`
    });
  }
  for (const row of rows) children.push(row);
  if (!children.length) children.push({ type: 10, content: ' ' });
  const container = { type: 17, components: children };
  const accent = colorOf(raw.color);
  if (accent !== undefined) container.accent_color = accent;
  return container;
}

function isAlreadyV2(payload) {
  return Boolean(payload && typeof payload === 'object'
    && (Number(payload.flags) & IS_COMPONENTS_V2) !== 0);
}

// แปลงข้อความแผงให้เป็น Components V2 คืนข้อความเดิมถ้าไม่ควรแตะ
function toComponentsV2(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  if (isAlreadyV2(payload)) return payload;
  // โพลกับสติกเกอร์อยู่ร่วมกับ Components V2 ไม่ได้ ปล่อยแบบเดิม
  if (payload.poll || payload.stickers?.length) return payload;
  const embeds = Array.isArray(payload.embeds) ? payload.embeds.filter(Boolean) : [];
  const rows = (Array.isArray(payload.components) ? payload.components : [])
    .map(row => rawOf(row))
    .filter(row => row && typeof row === 'object');
  const content = textOf(payload.content);
  // ข้อความที่ตั้งใจล้างแผงเดิม (embeds/components ว่างแต่มีข้อความ)
  // ก็ต้องแปลง ไม่งั้นแก้ทับแผง V2 ไม่ได้ Discord ปฏิเสธข้อความธรรมดา
  const clearsPanel = 'embeds' in payload || 'components' in payload;
  if (!embeds.length && !rows.length && !clearsPanel) return payload;
  // มีแต่ปุ่มล้วนไม่มีข้อความ ไม่มี embed ก็ยังเป็นแผง ต้องแปลงเหมือนกัน
  const containers = [];
  if (embeds.length) {
    embeds.forEach((embed, index) => {
      containers.push(embedToContainer(embed, {
        content: index === 0 ? content : '',
        rows: index === embeds.length - 1 ? rows : []
      }));
    });
  } else {
    containers.push(embedToContainer(
      { color: 0xe12d84 },
      { content, rows }
    ));
  }
  fitTextBudget(containers);
  fitComponentBudget(containers);
  const {
    content: _content, embeds: _embeds, components: _components,
    stickers: _stickers, poll: _poll, ...rest
  } = payload;
  return {
    ...rest,
    flags: (Number(payload.flags) || 0) | IS_COMPONENTS_V2,
    components: containers.slice(0, 10)
  };
}

const PATCHED = Symbol.for('meovv.componentsV2Patched');

// ดักจุดส่งของ discord.js ทุกทาง แผงจากทุกระบบเลยออกเป็น V2
// โดยไม่ต้องแก้โค้ดประกอบแผงทีละไฟล์ ส่งไม่ผ่านเพราะรูปแบบผิด
// ลองส่งแบบเดิมหนึ่งครั้ง แผงต้องถึงมือสมาชิกก่อนเรื่องหน้าตา
function installComponentsV2(discord) {
  if (!discord || discord[PATCHED]) return false;
  discord[PATCHED] = true;
  const wrap = (proto, method) => {
    if (!proto || typeof proto[method] !== 'function') return;
    if (proto[method][PATCHED]) return;
    const original = proto[method];
    const patched = async function patchedSend(payload, ...args) {
      const converted = toComponentsV2(payload);
      if (converted === payload) return original.call(this, payload, ...args);
      try {
        return await original.call(this, converted, ...args);
      } catch (err) {
        if (Number(err?.code) !== 50035) throw err;
        console.warn(`แผง Components V2 ส่งไม่ผ่าน ส่งแบบเดิมแทน: ${String(err?.message || err).slice(0, 160)}`);
        return original.call(this, payload, ...args);
      }
    };
    patched[PATCHED] = true;
    proto[method] = patched;
  };
  for (const name of [
    'TextChannel', 'DMChannel', 'ThreadChannel', 'NewsChannel',
    'VoiceChannel', 'StageChannel', 'User', 'WebhookClient'
  ]) {
    wrap(discord[name]?.prototype, 'send');
  }
  wrap(discord.Message?.prototype, 'edit');
  wrap(discord.Message?.prototype, 'reply');
  wrap(discord.InteractionResponse?.prototype, 'edit');
  wrap(discord.WebhookClient?.prototype, 'edit');
  for (const name of [
    'CommandInteraction', 'ChatInputCommandInteraction',
    'ContextMenuCommandInteraction', 'ModalSubmitInteraction',
    'ButtonInteraction', 'StringSelectMenuInteraction',
    'UserSelectMenuInteraction', 'RoleSelectMenuInteraction',
    'ChannelSelectMenuInteraction', 'MentionableSelectMenuInteraction',
    'MessageComponentInteraction', 'AutocompleteInteraction'
  ]) {
    const proto = discord[name]?.prototype;
    wrap(proto, 'reply');
    wrap(proto, 'editReply');
    wrap(proto, 'followUp');
    wrap(proto, 'update');
  }
  return true;
}

module.exports = {
  IS_COMPONENTS_V2,
  toComponentsV2,
  installComponentsV2,
  countComponents,
  textCharsOf
};
