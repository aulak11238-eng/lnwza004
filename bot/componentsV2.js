// แผงทุกใบออกเป็น Components V2 จากจุดเดียว
// แต่ละระบบยังประกอบ embed ของตัวเอง ตัวนี้แปลงเป็น Container +
// TextDisplay + MediaGallery + แถวปุ่มเดิมก่อนส่ง ปุ่ม เมนู รหัสปุ่ม
// และอิโมจิเดิมอยู่ครบ ข้อความคุยธรรมดาไม่มี embed/ปุ่ม ไม่แตะ
// รูปใช้เฉพาะลิงก์ที่แผงเดิมส่งมา ไม่สร้างรูปเองที่นี่
//
// ข้อสำคัญ: ธง IS_COMPONENTS_V2 ตั้งได้ตอนสร้างข้อความเท่านั้น
// ข้อความ embed เดิมแก้ทับให้เป็น V2 ไม่ได้ Discord ปฏิเสธเสมอ
// เดิมตัวนี้จับข้อผิดพลาดแล้วแก้แบบ embed ต่อเงียบ ๆ แผงเก่าเลยค้าง
// เป็นแบบเดิมตลอด ทั้งที่ระบบรายงานว่าแผงยังไม่ใช่ V2 ทุกครั้ง
// ตอนนี้แก้ข้อความเดิมที่ไม่ใช่ V2 จะส่งใบใหม่แล้วลบใบเก่าของบอทแทน
// ส่วนทางที่แทนใบไม่ได้ (ปุ่มบนข้อความเก่า) จะโยนข้อผิดพลาดออกไป
// ให้ผู้เรียกตอบใบใหม่เฉพาะคนกด ไม่ถอยไปส่ง embed เงียบ ๆ อีก
//
// ตอบรับแบบรอ (deferReply) ต้องติดธง V2 ตั้งแต่ใบรอเลย ผลลัพธ์ถึง
// แก้ใบรอใบเดิมได้ครั้งเดียวจบ เดิมใบรอไม่มีธง V2 แก้ทับด้วยแผง V2
// Discord ปฏิเสธก่อน แล้วค่อยส่งใบใหม่ตามหลังพร้อมลบใบรอ คนกดเลย
// เห็นโต้ตอบล้มเหลวทั้งที่ผลขึ้นตามมา

const IS_COMPONENTS_V2 = 32768; // 1 << 15
// แบนเนอร์แฟนตาซีแสงเหนือดาวจากทะเบียนภาพฟรีมีสิทธิ์ lib/freeImages.js
// ภาพหลักคือแมวหน้ากาแล็กซี (catGalaxy โดย Kyrylo Zahorodniy
// สิทธิ์ Pexels License) ขนาด 1200×400 พอดีแถบหัวแผง GIF อิโมจิ
// Google Noto กว้าง 512 จุดภาพ ขยายเต็มแถบแล้วเบลอเป็นอิโมจิยักษ์
// แผงที่ยังส่งอิโมจิหรือภาพเมืองจริงเทาหม่นรุ่นก่อนเป็นภาพใหญ่
// จึงถูกสลับเป็นภาพประจำระบบนั้นที่ตัวแปลงกลาง อิโมจิไปรูปย่อเล็กแทน
const PANEL_BANNER_URL = 'https://images.pexels.com/photos/16383427/pexels-photo-16383427/free-photo-of-a-cat-in-front-of-galaxy-background.jpeg?auto=compress&cs=tinysrgb&w=1200&h=400&fit=crop';
let freeImages = null;
try { freeImages = require('../lib/freeImages.js'); } catch { freeImages = null; }
// ภาพหัวรุ่นก่อนที่เลิกใช้ เมืองจริงเทาหม่น แมวกรุงเทพฯ บอลลูนซีด
// ฟ้าชมพูซีด ป้ายนีออน เดิมไม่มี 30728872 (แมวกรุงเทพฯ) แผงต้อนรับ
// ยืนยัน ติดต่อ การ์ด และห้องใช้งานจึงค้างภาพกรุงเทพฯ ใบเดียวกัน
const RETIRED_BANNER_RE = /\/(?:32339581|30728872|26131289|4534134|2256259)\//;
// ชนิดแผงจากรหัสปุ่มจริง เรียงร้านยศก่อนโหมดจำลอง เพราะแผงร้านยศ
// ตอนเปิดโหมดจำลองมีปุ่มจำลองปนอยู่ ต้องได้ภาพร้านยศของตัวเอง
const PANEL_KIND_MARKERS = [
  ['roleshop', ['meovv_guild_bal', 'meovv_roleshop_pick', 'meovv_guild_topup', 'meovv_roleorder_admin']],
  ['cleanup', ['gc:']],
  ['testmode', ['meovv_test_']],
  ['antiraid', ['meovv_ar:', 'meovv_ar_log_channel']],
  ['template', ['cp_template:']],
  ['guide', ['cp_interest:']],
  ['welcome', ['meovv_welcome_info']],
  ['verify', ['meovv_verify']],
  ['ticket', ['meovv_ticket_open', 'meovv_ticket_select']],
  ['cards', ['cc_open', 'cc_daily', 'cc_coins']],
  ['shop_home', ['xm_home', 'xm_topup', 'xm_balance']],
  ['faq', ['meovv_faq_menu', 'meovv_faq:']],
  ['control', ['cp:home:', 'cp:open:', 'cp:act:', 'meovv_panel_main']]
];
function panelCustomIdsOf(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach(item => panelCustomIdsOf(item, out)); return out; }
  const raw = rawOf(node) || {};
  const id = raw.customId || raw.custom_id || raw.data?.custom_id || '';
  if (id) out.push(String(id));
  if (Array.isArray(raw.components)) panelCustomIdsOf(raw.components, out);
  if (raw.accessory) panelCustomIdsOf(raw.accessory, out);
  return out;
}
function panelKindFor(payload) {
  const ids = panelCustomIdsOf(payload?.components || []);
  // เครื่องหมายลงท้าย : หรือ _ จับคู่แบบขึ้นต้น ที่เหลือตรงเป๊ะหรือมี
  // ค่าต่อท้ายหลัง : เฉพาะปุ่มแผงจริง ปุ่มส่วนตัว cc_open:<รหัสคน>
  // ไม่ใช่แผงการ์ดประจำห้อง ต้องไม่โดนภาพหัวแผงแปะไป
  const matches = (id, marker) => {
    if (marker.endsWith(':') || marker.endsWith('_')) return id.startsWith(marker);
    if (id === marker) return true;
    if (id.startsWith(`${marker}:dup`) && /^\d+$/.test(id.slice(marker.length + 4))) return true;
    return (marker === 'meovv_verify' || marker === 'meovv_ticket_open')
      && id.startsWith(`${marker}:`);
  };
  for (const [kind, markers] of PANEL_KIND_MARKERS) {
    if (markers.some(marker => ids.some(id => matches(id, marker)))) {
      return kind;
    }
  }
  return '';
}
function panelBannerUrlFor(payload) {
  const kind = panelKindFor(payload);
  return kind
    ? freeImages?.panelImageUrl?.(kind, 1200, 400) || PANEL_BANNER_URL
    : PANEL_BANNER_URL;
}
// ภาพใหญ่ใบนี้ต้องสลับเป็นภาพประจำแผงไหม อิโมจิยักษ์ ภาพเลิกใช้ และ
// ภาพในทะเบียนที่ไม่ใช่ภาพประจำระบบนี้ (เช่นภาพกรุงเทพฯ หรือภาพหลัก
// ใบเดียวกันทุกแผง) ต้องสลับ ส่วนภาพนอกทะเบียนที่เจ้าของตั้งเองคงเดิม
function isWrongPanelBanner(url, kind) {
  const text = String(url || '');
  if (!text) return false;
  if (isNotoEmojiUrl(text) || RETIRED_BANNER_RE.test(text)) return true;
  const key = freeImages?.registeredFreeImageKey?.(text) || '';
  if (!key) return false;
  if ((freeImages?.RETIRED_PANEL_IMAGE_KEYS || []).includes(key)) return true;
  const wanted = kind ? freeImages?.PANEL_IMAGE_KEYS?.[kind] : '';
  return Boolean(wanted && key !== wanted);
}
// เครดิตภาพหัวจากทะเบียนเดียวกันกับภาพที่โชว์จริง ภาพเจ้าของนอก
// ทะเบียนไม่มีเครดิตให้แต่ง จึงคืนค่าว่าง
function panelBannerCreditFor(url, kind) {
  if (kind && url === panelBannerUrlForKind(kind)) {
    return freeImages?.panelImageCredit?.(kind) || '';
  }
  return freeImages?.panelImageCreditForUrl?.(url) || '';
}
function panelBannerUrlForKind(kind) {
  return freeImages?.panelImageUrl?.(kind, 1200, 400) || PANEL_BANNER_URL;
}
const NOTO_EMOJI_RE = /fonts\.gstatic\.com\/s\/e\/notoemoji\//i;
const isNotoEmojiUrl = url => NOTO_EMOJI_RE.test(String(url || ''));
const EPHEMERAL = 64;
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

function flagsOf(value) {
  if (Array.isArray(value)) {
    return value.reduce((sum, flag) => sum | flagsOf(flag), 0);
  }
  if (typeof value === 'bigint') return Number(value);
  if (value && typeof value === 'object') {
    if (value.bitfield !== undefined) return flagsOf(value.bitfield);
    return 0;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function messageFlagsOf(message) {
  return flagsOf(message?.flags?.bitfield ?? message?.flags);
}

function isV2Message(message) {
  return (messageFlagsOf(message) & IS_COMPONENTS_V2) !== 0;
}

// รูปใน MediaGallery/Thumbnail ต้องเป็นลิงก์ https หรือไฟล์แนบที่ส่ง
// มาด้วยกันจริง พาธสั้น ลิงก์ svg และ attachment:// ที่ไม่มีไฟล์
// ทำให้ Discord ปฏิเสธทั้งข้อความ เดิมเลยถอยไปส่ง embed แทน
// รูปใช้ไม่ได้ตัดเฉพาะรูป ข้อความกับปุ่มยังไปครบ
function mediaUrlOf(part, fileNames = null) {
  const url = textOf(part?.url || part?.proxy_url || part?.proxyURL);
  if (!url) return '';
  if (url.startsWith('attachment://')) {
    const name = url.slice('attachment://'.length);
    return fileNames && fileNames.has(name) ? url : '';
  }
  if (!/^https:\/\//i.test(url)) return '';
  try {
    if (/\.svg$/i.test(new URL(url).pathname)) return '';
  } catch {
    return '';
  }
  return url;
}

function fileNamesOf(payload) {
  const names = new Set();
  for (const file of Array.isArray(payload?.files) ? payload.files : []) {
    const name = textOf(file?.name || file?.attachment?.name);
    if (name) names.add(name);
  }
  return names;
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

function embedToContainer(embed, { content = '', rows = [], fileNames = null, bannerUrl = PANEL_BANNER_URL, panelKind = '' } = {}) {
  const raw = rawOf(embed) || {};
  const children = [];
  const headingParts = [];
  if (content) headingParts.push(content);
  const authorName = textOf(raw.author?.name);
  // ป้ายธีมเดียวกันทุกแผง เมืองลอยฟ้า Luma Drift อ่านแล้วรู้ว่าเป็น
  // ร้านเดียวกันทั้งเซิร์ฟ ไม่ใช่แผงคนละชุดแปะรวมกัน
  headingParts.push(authorName && /luma drift/i.test(authorName)
    ? `-# ${authorName}`
    : `-# LUMA DRIFT · เมืองลอยฟ้า${authorName ? ` · ${authorName}` : ''}`);
  const title = textOf(raw.title);
  if (title) {
    const linked = /^https:\/\//i.test(textOf(raw.url))
      ? `[${title}](${textOf(raw.url)})` : title;
    headingParts.push(`## ${linked}`);
  }
  const description = textOf(raw.description);
  const rawImageUrl = mediaUrlOf(raw.image, fileNames);
  // ภาพใหญ่เป็น GIF อิโมจิ แทนด้วยแบนเนอร์เมืองลอยฟ้า อิโมจิตัวนั้น
  // ย้ายไปเป็นรูปย่อเล็กข้างหัวข้อแทนถ้ายังไม่มีรูปย่อ ขยับเหมือนเดิม
  // แต่ไม่เบลอ ส่วนภาพใหญ่ของเจ้าของที่ตั้งเองคงตามเดิมทุกใบ
  const giantEmojiUrl = isNotoEmojiUrl(rawImageUrl) ? rawImageUrl : '';
  const thumbnailUrl = mediaUrlOf(raw.thumbnail, fileNames) || giantEmojiUrl;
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
  // แผงระบบที่รู้ชนิดจากรหัสปุ่ม ภาพใหญ่ต้องเป็นภาพแฟนตาซีแสงเหนือ
  // ประจำระบบนั้นคนละภาพ ไม่มีภาพเลยเติมให้ ภาพทะเบียนผิดแผงหรือ
  // ภาพกรุงเทพฯ เลิกใช้สลับให้ ส่วนภาพนอกทะเบียนของเจ้าของคงเดิม
  const imageUrl = isWrongPanelBanner(rawImageUrl, panelKind)
    ? bannerUrl
    : (rawImageUrl || (panelKind ? bannerUrl : ''));
  if (imageUrl) {
    children.push({ type: 12, items: [{ media: { url: imageUrl } }] });
  }
  const fields = Array.isArray(raw.fields) ? raw.fields.filter(Boolean) : [];
  if (fields.length && children.length) {
    children.push({ type: 14, divider: true, spacing: 1 });
  }
  if (fields.length) {
    const lines = fields.map(field => {
      const name = textOf(field.name);
      const value = textOf(field.value) || '-';
      return name ? `**${name}**\n${value}` : value;
    });
    children.push({ type: 10, content: lines.join('\n\n') });
  }
  let footerText = textOf(raw.footer?.text);
  // ภาพหัวจาก Google Noto ต้องมีเครดิตในแผงเดียวกันเสมอ
  // แผงที่ลืมใส่เครดิต ตัวแปลงเติมให้ ไม่ปล่อยหลุดไปทั้งที่ภาพขยับ
  const usesNoto = [rawImageUrl, thumbnailUrl].some(isNotoEmojiUrl);
  if (usesNoto && !/CC BY 4\.0/.test(footerText)) {
    footerText = [footerText,
      'อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) สัญญาอนุญาต CC BY 4.0']
      .filter(Boolean).join(' · ');
  }
  // เครดิตภาพหัว (ชื่อภาพ ผู้สร้าง สิทธิ์) จากทะเบียนเดียวกัน เดิมเติม
  // เฉพาะเครดิตอิโมจิ แผงทุกใบเลยไม่มีเครดิตภาพหัวทั้งที่เอกสารบอกว่ามี
  const bannerCredit = imageUrl ? panelBannerCreditFor(imageUrl, panelKind) : '';
  if (bannerCredit && !footerText.includes(bannerCredit)) {
    footerText = [footerText, bannerCredit].filter(Boolean).join(' · ');
  }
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

// แผงที่ประกอบเป็น Components V2 มาเองแล้วก็ต้องไม่วาง GIF อิโมจิ
// เป็นภาพใหญ่ในแกลเลอรี รูปย่อเล็ก (type 11) คงไว้ตามเดิม
// แก้เฉพาะโหนดธรรมดา โหนดแบบ builder ของ discord.js ไม่แตะ
function sanitizeV2Gallery(payload) {
  const panelKind = panelKindFor(payload);
  const bannerUrl = panelBannerUrlFor(payload);
  const seen = new WeakSet();
  let shownBannerUrl = '';
  const walk = node => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.type === 12 && Array.isArray(node.items)) {
      for (const item of node.items) {
        if (item?.media && isWrongPanelBanner(item.media.url, panelKind)) {
          item.media = { ...item.media, url: bannerUrl };
        }
        if (!shownBannerUrl && item?.media?.url) shownBannerUrl = String(item.media.url);
      }
      // สลับแล้วภาพซ้ำในแกลเลอรีเดียวกัน เหลือใบเดียว
      const urls = new Set();
      node.items = node.items.filter(item => {
        const url = String(item?.media?.url || '');
        if (!url || urls.has(url)) return !url;
        urls.add(url);
        return true;
      });
    }
    if (Array.isArray(node.components)) node.components.forEach(walk);
    if (node.accessory) walk(node.accessory);
  };
  walk(payload?.components || []);
  // เครดิตภาพหัวต้องอยู่ในแผงเดียวกัน แผง V2 สำเร็จรูปที่ลืมใส่
  // ตัวแปลงเติมให้ก่อนแถวปุ่มแรก ไม่เติมซ้ำถ้ามีอยู่แล้ว
  const credit = shownBannerUrl ? panelBannerCreditFor(shownBannerUrl, panelKind) : '';
  if (credit && !JSON.stringify(payload?.components || []).includes(credit)
    && countComponents(payload?.components || []) < MAX_COMPONENTS
    && textCharsOf(payload?.components || []) + credit.length + 3 <= MAX_TEXT_CHARS) {
    const container = (payload?.components || []).find(node => node?.type === 17
      && Array.isArray(node.components));
    if (container) {
      const rowAt = container.components.findIndex(node => node?.type === 1);
      const creditNode = { type: 10, content: `-# ${credit}` };
      if (rowAt >= 0) container.components.splice(rowAt, 0, creditNode);
      else container.components.push(creditNode);
    }
  }
  return payload;
}

function isAlreadyV2(payload) {
  return Boolean(payload && typeof payload === 'object'
    && (flagsOf(payload.flags) & IS_COMPONENTS_V2) !== 0);
}

// แปลงข้อความแผงให้เป็น Components V2 คืนข้อความเดิมถ้าไม่ควรแตะ
function toComponentsV2(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  if (isAlreadyV2(payload)) return sanitizeV2Gallery(payload);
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
  const fileNames = fileNamesOf(payload);
  const containers = [];
  if (embeds.length) {
    embeds.forEach((embed, index) => {
      containers.push(embedToContainer(embed, {
        content: index === 0 ? content : '',
        rows: index === embeds.length - 1 ? rows : [],
        fileNames,
        bannerUrl: panelBannerUrlFor(payload),
        panelKind: panelKindFor(payload)
      }));
    });
  } else {
    containers.push(embedToContainer(
      { color: 0xe12d84 },
      { content, rows, fileNames, bannerUrl: panelBannerUrlFor(payload), panelKind: panelKindFor(payload) }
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
    flags: flagsOf(payload.flags) | IS_COMPONENTS_V2,
    // webhook ต้องเปิด with_components ไม่งั้น Discord ทิ้งคอมโพเนนต์
    // ทางอื่น discord.js ไม่ใช้ค่านี้ ส่งติดไปทุกทางได้
    withComponents: true,
    // ข้อความใน embed เดิมแท็กใครไม่ดัง พอย้ายมาเป็น TextDisplay
    // ชื่อยศ/@everyone ในเนื้อหาเดิมต้องไม่กลายเป็นแท็กหมู่
    // แท็กสมาชิกคนเดียวยังดังเหมือนข้อความธรรมดาเดิม
    allowedMentions: payload.allowedMentions ?? { parse: ['users'] },
    components: containers.slice(0, 10)
  };
}

function notV2EditError() {
  const err = new Error(
    'แผงเดิมเป็นแบบเก่า แก้ทับเป็น Components V2 ไม่ได้ ต้องส่งใบใหม่แทน');
  err.code = 'MEOVV_PANEL_NOT_V2';
  return err;
}

const PATCHED = Symbol.for('meovv.componentsV2Patched');

function preparePayload(payload) {
  const converted = toComponentsV2(payload);
  if (converted === payload && isAlreadyV2(payload)
    && payload.withComponents === undefined) {
    return { ...payload, withComponents: true };
  }
  return converted;
}

// แก้ข้อความ V2 ด้วยข้อความธรรมดาตรง ๆ ไม่ได้ ต้องห่อเป็นกล่องข้อความ
function prepareEditPayload(payload, targetMessage) {
  if (typeof payload === 'string') {
    return isV2Message(targetMessage)
      ? toComponentsV2({ content: payload, components: [] })
      : payload;
  }
  const converted = preparePayload(payload);
  if (converted === payload && isV2Message(targetMessage)
    && payload && typeof payload === 'object'
    && ('content' in payload || 'embeds' in payload)) {
    return toComponentsV2({ ...payload, components: payload.components ?? [] });
  }
  return converted;
}

function isV2Payload(payload) {
  return isAlreadyV2(payload);
}

// บังคับชุดข้อมูลให้เป็น V2 สำหรับแก้ใบรอที่ติดธง V2 ไว้แล้ว
// ข้อความธรรมดาเปล่า ๆ ก็ต้องห่อเป็นกล่อง ไม่งั้น Discord ปฏิเสธ
// ธงเฉพาะคนกดถอดออกตอนแก้ ธงนั้นตั้งได้ตอนสร้างข้อความเท่านั้น
function forceV2EditPayload(payload) {
  const converted = typeof payload === 'string'
    ? toComponentsV2({ content: payload, components: [] })
    : preparePayload(payload);
  const forced = isV2Payload(converted)
    ? converted
    : toComponentsV2({ ...(converted || {}), components: converted?.components ?? [] });
  if (!forced || typeof forced !== 'object') return forced;
  return { ...forced, flags: flagsOf(forced.flags) & ~EPHEMERAL };
}

// ส่งใบใหม่แทนใบเก่าของบอท แล้วค่อยลบใบเก่า ส่งไม่ผ่านใบเก่ายังอยู่
async function replaceMessage(message, converted) {
  const channel = message?.channel;
  if (!channel || typeof channel.send !== 'function') throw notV2EditError();
  const { reply: _reply, forward: _forward, ...rest } = converted;
  const sent = await channel.send({
    ...rest,
    flags: flagsOf(rest.flags) & ~EPHEMERAL
  });
  if (message.pinned && typeof sent?.pin === 'function') {
    await sent.pin('meovv แผงประจำห้อง').catch(() => null);
  }
  if (typeof message.delete === 'function') {
    await message.delete().catch(() => null);
  }
  return sent;
}

// ดักจุดส่งของ discord.js ทุกทาง แผงจากทุกระบบเลยออกเป็น V2
// ไม่มีทางถอยไปส่ง embed อีก ส่ง V2 ไม่ผ่านคือโยนข้อผิดพลาดให้
// ผู้เรียกเห็นและแก้ที่ต้นเหตุ ไม่ใช่เงียบแล้วแผงค้างแบบเดิม
function installComponentsV2(discord) {
  if (!discord || discord[PATCHED]) return false;
  discord[PATCHED] = true;

  const wrap = (proto, method, handler) => {
    if (!proto || typeof proto[method] !== 'function') return;
    if (proto[method][PATCHED]) return;
    const original = proto[method];
    const patched = async function patchedSend(...args) {
      return handler.call(this, original, args);
    };
    patched[PATCHED] = true;
    proto[method] = patched;
  };

  // ส่งข้อความใหม่: แปลงแล้วส่งเลย
  const sendHandler = async function (original, [payload, ...args]) {
    return original.call(this, preparePayload(payload), ...args);
  };
  // ส่งโดยมีรหัสปลายทางนำหน้า เช่น messages.edit(id, payload)
  const sendSecondHandler = async function (original, [target, payload, ...args]) {
    return original.call(this, target, preparePayload(payload), ...args);
  };

  // แก้ข้อความเดิมของบอท: ใบเก่าไม่ใช่ V2 ส่งใบใหม่แทนแล้วลบใบเก่า
  // ข้อความเฉพาะคนกดแทนแบบนั้นไม่ได้ โยนออกไปให้ผู้เรียกตอบใบใหม่
  const messageEditHandler = async function (original, [payload, ...args]) {
    const converted = prepareEditPayload(payload, this);
    if (isV2Payload(converted) && !isV2Message(this)) {
      if (messageFlagsOf(this) & EPHEMERAL) throw notV2EditError();
      return replaceMessage(this, converted);
    }
    return original.call(this, converted, ...args);
  };

  // จำว่าตอบรับการกดนี้ไปแบบไหน editReply แก้ใบคำตอบของตัวเอง
  // ไม่ใช่แผงสาธารณะที่ปุ่มอยู่ เดิมตัดสินจากแผงที่กดมา แผงเก่าไม่ใช่
  // V2 เลยข้ามไปส่งใบใหม่ตามหลังทั้งที่ใบรอแก้ได้ ส่วน update แก้
  // ข้อความที่ปุ่มอยู่จริง ตัดสินจากข้อความนั้นเหมือนเดิม
  const answerState = new WeakMap();
  const deferReplyHandler = async function (original, [options, ...args]) {
    const opts = options && typeof options === 'object' ? { ...options } : {};
    const flags = flagsOf(opts.flags) | IS_COMPONENTS_V2
      | (opts.ephemeral ? EPHEMERAL : 0);
    delete opts.ephemeral;
    const result = await original.call(this, { ...opts, flags }, ...args);
    answerState.set(this, { kind: 'deferReply' });
    return result;
  };
  const deferUpdateHandler = async function (original, args) {
    const result = await original.call(this, ...args);
    answerState.set(this, { kind: 'deferUpdate' });
    return result;
  };
  const replyHandler = async function (original, [payload, ...args]) {
    const result = await original.call(this, preparePayload(payload), ...args);
    answerState.set(this, { kind: 'reply' });
    return result;
  };

  // กดปุ่มบนข้อความเก่าแล้วแก้ใบเดิมเป็น V2 ไม่ได้ ผลที่แก้เป็นของ
  // คนกดและอาจเป็นข้อมูลส่วนตัว จึงตอบแผง V2 ใบใหม่เฉพาะคนกดแทน
  // ไม่แก้แผงสาธารณะใบเดิมและไม่ถอยไปส่ง embed ผู้เรียกที่ defer
  // ไว้แล้วก็ไม่เงียบ ส่วนแผงประจำห้องตัววางแผงแทนใบให้เอง
  const interactionEditHandler = method => async function (original, [payload, ...args]) {
    const interaction = this?.interaction || this;
    const state = answerState.get(interaction);
    // ใบรอจาก deferReply ติดธง V2 ตั้งแต่ตอบรับ แก้ใบเดิมครั้งเดียวจบ
    // ไม่ต้องลองแก้ให้พังก่อนแล้วค่อยส่งใบใหม่ตามหลังอีก
    if (method === 'editReply' && state?.kind === 'deferReply') {
      const converted = forceV2EditPayload(payload);
      try {
        return await original.call(this, converted, ...args);
      } catch (err) {
        if (Number(err?.code) !== 50035) throw err;
        // ใบรอเกิดก่อนตัวนี้ทำงาน (โปรเซสเก่า) ส่งใบใหม่เฉพาะคนกดแทน
        const { message: _message, ...rest } = converted;
        const sent = await interaction.followUp({
          ...rest, flags: flagsOf(rest.flags) | EPHEMERAL, withComponents: true
        });
        await interaction.deleteReply?.().catch(() => null);
        return sent;
      }
    }
    const target = method === 'editReply' && this?.message
      ? this.message
      : (interaction?.message || null);
    const converted = prepareEditPayload(payload, target);
    const sendEphemeralReplacement = async (deleteOriginal = null) => {
      if (!isV2Payload(converted)) return null;
      const { message: _message, ...rest } = converted;
      const replacement = {
        ...rest,
        flags: flagsOf(rest.flags) | EPHEMERAL,
        withComponents: true
      };
      if ((interaction?.deferred || interaction?.replied)
        && typeof interaction.followUp === 'function') {
        const sent = await interaction.followUp(replacement);
        // ลบใบเดิมได้เฉพาะใบเฉพาะคนกด ใบสาธารณะที่ deferUpdate
        // ไว้หรือใบรอสาธารณะต้องอยู่ต่อ ห้ามลบตามไปด้วย
        if (deleteOriginal ?? Boolean(messageFlagsOf(target) & EPHEMERAL)) {
          await interaction.deleteReply?.().catch(() => null);
        }
        return sent;
      }
      if (!interaction?.deferred && !interaction?.replied
        && typeof interaction?.reply === 'function') {
        return interaction.reply(replacement);
      }
      return null;
    };
    // update แก้ข้อความที่ปุ่มอยู่ ใบเก่าไม่ใช่ V2 แทนด้วยใบเฉพาะคนกด
    // editReply หลัง deferUpdate ก็แก้ข้อความเดียวกัน เงื่อนไขเดียวกัน
    // ส่วน editReply ที่ไม่รู้ว่าตอบรับแบบไหน (ตอบรับก่อนตัวนี้ทำงาน)
    // แยกใบรอออกจากข้อความที่กดมาไม่ได้ ใช้ใบแทนเฉพาะคนกดปลอดภัยสุด
    const editsButtonMessage = method === 'update'
      || state?.kind === 'deferUpdate' || state?.kind === 'update'
      || (method === 'editReply' && !state);
    if (editsButtonMessage && isV2Payload(converted)
      && target && !isV2Message(target)) {
      const sent = await sendEphemeralReplacement();
      if (sent) return sent;
      throw notV2EditError();
    }
    const editPayload = converted && typeof converted === 'object'
      ? { ...converted, flags: flagsOf(converted.flags) & ~EPHEMERAL }
      : converted;
    try {
      const result = await original.call(this, editPayload, ...args);
      if (method === 'update') answerState.set(interaction, { kind: 'update' });
      return result;
    } catch (err) {
      // ใบตอบเดิมไม่ใช่ V2 และแก้ทับไม่ได้ ส่งใบใหม่เฉพาะคนกดแทน
      // ไม่ปล่อยผลลัพธ์หายเงียบหลังตอบรับไปแล้ว
      if (Number(err?.code) === 50035
        && (interaction?.deferred || interaction?.replied)) {
        const sent = await sendEphemeralReplacement(
          method === 'editReply' && Boolean(interaction?.ephemeral)).catch(() => null);
        if (sent) return sent;
      }
      throw err;
    }
  };

  // แก้ผ่านตัวจัดการข้อความ ไม่รู้ธงใบเดิมจนกว่าจะดึงมาดู ลองแก้ก่อน
  // Discord ปฏิเสธรูปแบบแล้วใบเดิมไม่ใช่ V2 ค่อยส่งใบใหม่แทน
  const managerEditHandler = async function (original, [messageId, payload, ...args]) {
    const converted = preparePayload(payload);
    try {
      return await original.call(this, messageId, converted, ...args);
    } catch (err) {
      if (Number(err?.code) !== 50035 || !isV2Payload(converted)) throw err;
      const old = typeof this?.fetch === 'function'
        ? await this.fetch(messageId).catch(() => null) : null;
      if (!old || isV2Message(old)) throw err;
      if (messageFlagsOf(old) & EPHEMERAL) throw err;
      if (!old.channel && this.channel) {
        try { old.channel = this.channel; } catch { /* อ่านอย่างเดียว */ }
      }
      return replaceMessage(old, converted);
    }
  };

  // แก้ข้อความ webhook เดิมที่ไม่ใช่ V2: ส่งใบใหม่ผ่าน webhook เดิม
  // แล้วลบใบเก่า ทาง interaction webhook แทนแบบนี้ไม่ได้ โยนออกไป
  const webhookEditHandler = replace => async function (original, [messageId, payload, ...args]) {
    const converted = preparePayload(payload);
    try {
      return await original.call(this, messageId, converted, ...args);
    } catch (err) {
      if (!replace || Number(err?.code) !== 50035 || !isV2Payload(converted)) {
        throw err;
      }
      const sent = await this.send({
        ...converted,
        flags: flagsOf(converted.flags) & ~EPHEMERAL
      });
      if (typeof this.deleteMessage === 'function') {
        await this.deleteMessage(messageId).catch(() => null);
      }
      return sent;
    }
  };

  for (const name of [
    'BaseGuildTextChannel', 'BaseGuildVoiceChannel',
    'TextChannel', 'DMChannel', 'ThreadChannel', 'NewsChannel',
    'VoiceChannel', 'StageChannel', 'User', 'GuildMember',
    'Webhook', 'WebhookClient', 'InteractionWebhook'
  ]) {
    wrap(discord[name]?.prototype, 'send', sendHandler);
  }
  wrap(discord.UserManager?.prototype, 'send', sendSecondHandler);
  wrap(discord.Message?.prototype, 'edit', messageEditHandler);
  wrap(discord.Message?.prototype, 'reply', sendHandler);
  wrap(discord.MessageManager?.prototype, 'edit', managerEditHandler);
  wrap(discord.InteractionResponse?.prototype, 'edit', interactionEditHandler('editReply'));
  wrap(discord.Webhook?.prototype, 'editMessage', webhookEditHandler(true));
  wrap(discord.WebhookClient?.prototype, 'editMessage', webhookEditHandler(true));
  wrap(discord.InteractionWebhook?.prototype, 'editMessage', webhookEditHandler(false));
  for (const name of [
    'CommandInteraction', 'ChatInputCommandInteraction',
    'ContextMenuCommandInteraction', 'ModalSubmitInteraction',
    'ButtonInteraction', 'StringSelectMenuInteraction',
    'UserSelectMenuInteraction', 'RoleSelectMenuInteraction',
    'ChannelSelectMenuInteraction', 'MentionableSelectMenuInteraction',
    'MessageComponentInteraction', 'AutocompleteInteraction'
  ]) {
    const proto = discord[name]?.prototype;
    wrap(proto, 'reply', replyHandler);
    wrap(proto, 'editReply', interactionEditHandler('editReply'));
    wrap(proto, 'followUp', sendHandler);
    wrap(proto, 'update', interactionEditHandler('update'));
    wrap(proto, 'deferReply', deferReplyHandler);
    wrap(proto, 'deferUpdate', deferUpdateHandler);
  }
  return true;
}

module.exports = {
  IS_COMPONENTS_V2,
  PANEL_BANNER_URL,
  toComponentsV2,
  installComponentsV2,
  countComponents,
  textCharsOf,
  isV2Message
};
