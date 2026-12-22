// อิโมจิเคลื่อนไหวจาก Google Noto Animated Emoji
// แหล่งที่มา: https://googlefonts.github.io/noto-emoji-animation/
// ไฟล์โหลดตรงจาก CDN ของ Google: https://fonts.gstatic.com/s/e/notoemoji/latest/<รหัส>/512.gif
// สัญญาอนุญาต: Creative Commons Attribution 4.0 International (CC BY 4.0)
// https://creativecommons.org/licenses/by/4.0/ — ใช้เชิงพาณิชย์ได้ ต้องให้เครดิต
// เราไม่ได้สร้างรูปเอง ไม่ได้แก้ไฟล์ ใช้ไฟล์ต้นฉบับจาก Google ตามเดิม
// เครดิตที่ต้องโชว์: "อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) CC BY 4.0"
//
// ชุดร้านค้าใช้เฉพาะอิโมจิทั่วไปของ Google เช่น มงกุฎ เหรียญ ตะกร้า ของขวัญ
// ไม่ใช้โลโก้แบรนด์ ตัวละครมีลิขสิทธิ์ คนจริง หรือ K-pop ตามภาพตัวอย่างที่เห็นกันทั่วไป
// ขนาดไฟล์ตรวจจริง 22 ธันวาคม 2026 เทียบเพดานอิโมจิ Discord 256 KiB
// ทุกตัวบันทึกขนาดไฟล์รูปแบบที่เล็กกว่าระหว่าง gif กับ webp ไว้ครบแล้ว
// ตัวที่เล็กกว่าเพดานใส่ guildUpload: true อัปโหลดเข้า Discord ได้จริง
// ตอนอัปโหลดจริงลองไฟล์ GIF ก่อนเสมอ GIF เกินเพดานค่อยใช้ WebP
// และส่งเป็น data URI ชนิดไฟล์ตรงเนื้อจริง ดู animatedEmojiDataUri
// ตัวที่ทั้ง gif และ webp ใหญ่เกินเพดานใส่ guildUpload: false ใช้บนเว็บและรูปย่อแทน
// ตอนนี้มี 44 ตัว อัปโหลดได้ 31 ตัว เกินเพดานทั้งสองรูปแบบ 13 ตัว
// เหตุผลรายตัวอยู่ใน docs/ASSET-REGISTRY.md

import { panelImageUrl, panelImageCredit } from './freeImages.js';

export const ANIMATED_EMOJI_CREDIT =
  'อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) สัญญาอนุญาต CC BY 4.0';
export const ANIMATED_EMOJI_CREDIT_URL = 'https://creativecommons.org/licenses/by/4.0/';
export const ANIMATED_EMOJI_SOURCE_URL = 'https://googlefonts.github.io/noto-emoji-animation/';

// เพดานขนาดไฟล์อิโมจิกำหนดเองของ Discord: 256 KiB
export const DISCORD_EMOJI_MAX_BYTES = 262144;

const CDN = 'https://fonts.gstatic.com/s/e/notoemoji/latest';

// เฉพาะตัวที่ตรวจแล้วว่า Google มีไฟล์เคลื่อนไหวจริง (ตอบ 200)
// ตัวที่ Google ไม่มีไฟล์เคลื่อนไหวจะไม่ใส่ไว้ กันรูปพัง
// uploadFormat/uploadBytes คือรูปแบบที่เล็กกว่าและขนาดของไฟล์นั้น ตามที่ตรวจจริง
export const ANIMATED_EMOJI = Object.freeze([
  { id: 'cat', codepoint: '1f431', label: 'แมว', use: 'มาสคอตหลัก แผงหลัก', guildUpload: false, uploadFormat: 'webp', uploadBytes: 577926 },
  { id: 'cat_heart', codepoint: '1f63b', label: 'แมวตาใจ', use: 'ต้อนรับสมาชิกใหม่', guildUpload: false, uploadFormat: 'webp', uploadBytes: 740766 },
  { id: 'fire', codepoint: '1f525', label: 'ไฟ', use: 'ของขายดี โปรแรง', guildUpload: true, uploadFormat: 'webp', uploadBytes: 189752 },
  { id: 'heart', codepoint: '1f496', label: 'หัวใจวิบวับ', use: 'ขอบคุณ รีวิวดี', guildUpload: true, uploadFormat: 'webp', uploadBytes: 213154 },
  { id: 'party', codepoint: '1f389', label: 'ปาร์ตี้', use: 'เปิดร้าน สมาชิกใหม่', guildUpload: false, uploadFormat: 'webp', uploadBytes: 304340 },
  { id: 'gift', codepoint: '1f381', label: 'ของขวัญ', use: 'แจกของ รางวัล', guildUpload: false, uploadFormat: 'webp', uploadBytes: 571536 },
  { id: 'star', codepoint: '2b50', label: 'ดาว', use: 'เหรียญแสงดาว การ์ดหายาก', guildUpload: false, uploadFormat: 'gif', uploadBytes: 276736 },
  { id: 'star_struck', codepoint: '1f929', label: 'ตาดาว', use: 'ได้การ์ดดี', guildUpload: false, uploadFormat: 'webp', uploadBytes: 580418 },
  { id: 'money', codepoint: '1f4b8', label: 'เงินบิน', use: 'เติมเงิน ขายสำเร็จ', guildUpload: true, uploadFormat: 'webp', uploadBytes: 187132 },
  { id: 'coin', codepoint: '1fa99', label: 'เหรียญ', use: 'เหรียญในร้าน ยอดคงเหลือ', guildUpload: false, uploadFormat: 'webp', uploadBytes: 1002042 },
  { id: 'cart', codepoint: '1f6d2', label: 'ตะกร้า', use: 'ร้านค้า ตะกร้าสินค้า', guildUpload: false, uploadFormat: 'webp', uploadBytes: 511652 },
  { id: 'ticket', codepoint: '1f39f', label: 'ตั๋ว', use: 'เปิดตั๋วติดต่อทีมงาน', guildUpload: true, uploadFormat: 'webp', uploadBytes: 195412 },
  { id: 'sparkles', codepoint: '2728', label: 'ประกาย', use: 'ปุ่มวิธีเริ่มต้น ยืนยันตัวตน และเปิดซองการ์ด', guildUpload: true, uploadFormat: 'gif', uploadBytes: 158633 },
  { id: 'robot', codepoint: '1f916', label: 'หุ่นยนต์', use: 'บอท meovv AI', guildUpload: false, uploadFormat: 'webp', uploadBytes: 340568 },
  { id: 'rocket', codepoint: '1f680', label: 'จรวด', use: 'เริ่มใช้งาน อัปเกรด', guildUpload: true, uploadFormat: 'webp', uploadBytes: 185806 },
  { id: 'crown', codepoint: '1f451', label: 'มงกุฎ', use: 'ยศพิเศษ สมาชิกวีไอพี', guildUpload: false, uploadFormat: 'webp', uploadBytes: 530106 },
  { id: 'gem', codepoint: '1f48e', label: 'เพชร', use: 'แพ็กพรีเมียม', guildUpload: true, uploadFormat: 'webp', uploadBytes: 230366 },
  { id: 'rainbow', codepoint: '1f308', label: 'รุ้ง', use: 'ตกแต่งประกาศ', guildUpload: true, uploadFormat: 'webp', uploadBytes: 248736 },
  { id: 'boom', codepoint: '1f4a5', label: 'ระเบิด', use: 'ต่อสู้การ์ด', guildUpload: false, uploadFormat: 'webp', uploadBytes: 410202 },
  { id: 'love_face', codepoint: '1f60d', label: 'หน้ารัก', use: 'ปฏิกิริยาในแชท', guildUpload: false, uploadFormat: 'webp', uploadBytes: 443836 },
  { id: 'celebrate', codepoint: '1f973', label: 'ฉลอง', use: 'ครบรอบ ชนะกิจกรรม', guildUpload: false, uploadFormat: 'webp', uploadBytes: 534632 },
  { id: 'glowing_star', codepoint: '1f31f', label: 'ดาวเรืองแสง', use: 'การันตีการ์ดดี', guildUpload: true, uploadFormat: 'gif', uploadBytes: 148541 },
  // ชุดร้านค้าเพิ่ม 22 ธันวาคม 2026 ทุกตัวไฟล์เล็กกว่าเพดาน Discord
  { id: 'package', codepoint: '1f4e6', label: 'พัสดุ', use: 'ส่งของ สต็อกสินค้า', guildUpload: true, uploadFormat: 'webp', uploadBytes: 127532 },
  { id: 'check', codepoint: '2705', label: 'เครื่องหมายถูก', use: 'ชำระเงินสำเร็จ งานเสร็จ', guildUpload: true, uploadFormat: 'webp', uploadBytes: 90322 },
  { id: 'warning', codepoint: '26a0', label: 'คำเตือน', use: 'เรื่องสำคัญ สต็อกใกล้หมด', guildUpload: true, uploadFormat: 'webp', uploadBytes: 195836 },
  { id: 'bell', codepoint: '1f514', label: 'กระดิ่ง', use: 'แจ้งเตือนออเดอร์ใหม่', guildUpload: true, uploadFormat: 'webp', uploadBytes: 172580 },
  { id: 'lock', codepoint: '1f512', label: 'แม่กุญแจ', use: 'ความปลอดภัย ยศที่ยังไม่ปลด', guildUpload: true, uploadFormat: 'webp', uploadBytes: 217968 },
  { id: 'chart', codepoint: '1f4c8', label: 'กราฟขึ้น', use: 'ยอดขาย สถิติร้าน', guildUpload: true, uploadFormat: 'webp', uploadBytes: 109238 },
  { id: 'bulb', codepoint: '1f4a1', label: 'หลอดไฟ', use: 'ไอเดีย วิธีใช้ เคล็ดลับ', guildUpload: true, uploadFormat: 'webp', uploadBytes: 102938 },
  { id: 'dice', codepoint: '1f3b2', label: 'ลูกเต๋า', use: 'สุ่มรางวัล กิจกรรมสุ่ม', guildUpload: true, uploadFormat: 'webp', uploadBytes: 230848 },
  { id: 'alarm', codepoint: '23f0', label: 'นาฬิกาปลุก', use: 'ใกล้หมดเวลา โปรใกล้จบ', guildUpload: true, uploadFormat: 'webp', uploadBytes: 185270 },
  { id: 'thumbs', codepoint: '1f44d', label: 'ยกนิ้วโป้ง', use: 'ชอบ รับทราบ ขอบคุณ', guildUpload: true, uploadFormat: 'webp', uploadBytes: 159212 },
  { id: 'clap', codepoint: '1f44f', label: 'ปรบมือ', use: 'ชื่นชม ฉลองยอดขาย', guildUpload: true, uploadFormat: 'webp', uploadBytes: 163090 },
  { id: 'zap', codepoint: '26a1', label: 'สายฟ้า', use: 'ส่งไว เติมทันที โปรแฟลช', guildUpload: true, uploadFormat: 'gif', uploadBytes: 166316 },
  { id: 'hundred', codepoint: '1f4af', label: 'ร้อยเต็ม', use: 'คะแนนเต็ม การันตีคุณภาพ', guildUpload: true, uploadFormat: 'gif', uploadBytes: 168659 },
  { id: 'new', codepoint: '1f195', label: 'ป้ายใหม่', use: 'สินค้าใหม่ เพิ่งลงขาย', guildUpload: true, uploadFormat: 'webp', uploadBytes: 78298 },
  { id: 'free', codepoint: '1f193', label: 'ป้ายฟรี', use: 'ของฟรี แพ็กฟรี', guildUpload: true, uploadFormat: 'webp', uploadBytes: 64134 },
  { id: 'cool', codepoint: '1f192', label: 'ป้ายเท่', use: 'ของเท่ ระดับพิเศษ', guildUpload: true, uploadFormat: 'webp', uploadBytes: 82010 },
  { id: 'up', codepoint: '1f199', label: 'ป้ายอัป', use: 'อัปเกรด เลื่อนระดับ', guildUpload: true, uploadFormat: 'webp', uploadBytes: 64026 },
  { id: 'sos', codepoint: '1f198', label: 'ป้ายขอความช่วยเหลือ', use: 'ติดต่อทีมงานด่วน เรื่องเร่งด่วน', guildUpload: true, uploadFormat: 'webp', uploadBytes: 160736 },
  { id: 'x', codepoint: '274c', label: 'กากบาท', use: 'ยกเลิก ปิด ชำระเงินไม่ผ่าน', guildUpload: true, uploadFormat: 'gif', uploadBytes: 154604 },
  { id: 'exclaim', codepoint: '2757', label: 'เครื่องหมายตกใจ', use: 'เรื่องสำคัญ ต้องอ่าน', guildUpload: true, uploadFormat: 'webp', uploadBytes: 134694 },
  { id: 'eyes', codepoint: '1f440', label: 'ตา', use: 'กำลังดู กำลังตรวจสลิป', guildUpload: true, uploadFormat: 'webp', uploadBytes: 155162 },
  { id: 'pray', codepoint: '1f64f', label: 'พนมมือ', use: 'ขอบคุณ ขอความร่วมมือ', guildUpload: true, uploadFormat: 'webp', uploadBytes: 186580 },
].map((item) => Object.freeze(item)));

const BY_ID = new Map(ANIMATED_EMOJI.map((item) => [item.id, item]));

export function animatedEmojiById(id) {
  return BY_ID.get(String(id || '')) || null;
}

// ลิงก์รูปเคลื่อนไหวต้นฉบับจาก Google ใช้ในเว็บและรูปย่อแผง Discord ได้เลย
export function animatedEmojiUrl(id, format = 'gif') {
  const item = animatedEmojiById(id);
  if (!item) return '';
  const ext = format === 'webp' ? 'webp' : 'gif';
  return `${CDN}/${item.codepoint}/512.${ext}`;
}

// อิโมจิเคลื่อนไหวประจำแผง ใช้ไฟล์ GIF ต้นฉบับจาก Google ตรง ๆ
// ไฟล์ต้นฉบับกว้าง 512 จุดภาพ วางขยายเต็มแถบหัวแผงแล้วเบลอเป็น
// อิโมจิยักษ์ จึงใช้เฉพาะรูปย่อเล็กข้างหัวข้อกับปุ่ม ส่วนภาพใหญ่หัวแผง
// เป็นแบนเนอร์เมืองลอยฟ้า 1200×400 จากทะเบียนภาพฟรีมีสิทธิ์แทน
// ทุกจุดที่ใช้ต้องโชว์เครดิต CC BY 4.0 กำกับไว้ในแผงเดียวกัน
export const PANEL_ANIMATED_IMAGES = Object.freeze({
  shop: 'cart',
  shop_home: 'cart',
  role_shop: 'crown',
  roleshop: 'crown',
  simulated: 'dice',
  testmode: 'dice',
  verify: 'lock',
  ticket: 'ticket',
  cards: 'sparkles',
  cat: 'sparkles',
  welcome: 'heart',
  guide: 'bulb',
  support: 'bulb',
  ai: 'robot',
  guard: 'warning',
  settings: 'rocket',
  stock: 'package',
  main: 'chart',
  control: 'chart',
  faq: 'exclaim',
  antiraid: 'warning',
  cleanup: 'x',
  template: 'rocket',
});

export function panelAnimatedImage(panel) {
  // แผงหลักและแผงชนิดใหม่ที่ยังไม่ลงตาราง ต้องมีแบนเนอร์เมืองลอยฟ้าเสมอ
  const known = PANEL_ANIMATED_IMAGES[String(panel || '')] ? String(panel) : 'main';
  const emojiId = PANEL_ANIMATED_IMAGES[known];
  const bannerUrl = panelImageUrl(known, 1200, 400);
  return Object.freeze({
    emojiId,
    // url คือภาพใหญ่หัวแผง เป็นแบนเนอร์เมืองลอยฟ้าจากทะเบียนภาพฟรี
    // ไม่ใช่ GIF อิโมจิอีก ผู้เรียกเดิมที่วาง url เต็มแถบจึงคมทันที
    url: bannerUrl,
    bannerUrl,
    // อิโมจิประจำแผงขยับในรูปย่อเล็กข้างหัวข้อ ขนาดนี้ไม่เบลอ
    thumbnailUrl: animatedEmojiUrl(emojiId, 'gif'),
    credit: `${ANIMATED_EMOJI_CREDIT} · ${panelImageCredit(known)}`,
  });
}

export function panelAnimatedImageUrl(panel) {
  return panelAnimatedImage(panel)?.url || '';
}

// ชุดร้านค้าที่อัปโหลดเข้าเซิร์ฟเวอร์ Discord ได้จริง ไฟล์ไม่เกินเพดานทุกตัว
// uploadUrl ชี้ไฟล์รูปแบบที่เล็กกว่าโดยตรง เอาไปอัปโหลดได้เลยไม่ต้องแก้ไฟล์
export const SHOP_ANIMATED_EMOJI = Object.freeze(
  ANIMATED_EMOJI
    .filter((item) => item.guildUpload)
    .map((item) => Object.freeze({
      id: item.id,
      guildName: `meovv_${item.id}`,
      uploadUrl: `${CDN}/${item.codepoint}/512.${item.uploadFormat}`,
      uploadFormat: item.uploadFormat,
      uploadBytes: item.uploadBytes,
      label: item.label,
      use: item.use,
    })),
);

// อิโมจิเคลื่อนไหวแบบกำหนดเองใน Discord ใช้ได้เมื่ออัปโหลดเข้าเซิร์ฟเวอร์นั้นแล้ว
// ไนโตรเป็นสิทธิ์ของบัญชีผู้ใช้ บอทใช้อิโมจิไนโตรของผู้ใช้แทนไม่ได้
// ถ้าเซิร์ฟเวอร์มีอิโมจิชื่อเดียวกันอยู่แล้ว คืนรูปแบบ <a:ชื่อ:รหัส> ให้ใช้ในข้อความได้เลย
// ถ้าไม่มี คืนค่าว่าง แล้วผู้เรียกใช้รูปเคลื่อนไหวจาก animatedEmojiUrl แทน
// หาอิโมจิเคลื่อนไหวประจำเซิร์ฟเวอร์จากแคชหรือรายการที่ดึงมาสด
// รับได้ทั้งแคชของ discord.js (มี .values) แผนที่ และรายการธรรมดา
// คืนเฉพาะตัวที่เคลื่อนไหวจริงและมีรหัส ปุ่ม Discord ใช้ต่อได้ทันที
export function findGuildAnimatedEmoji(guildEmojis, name) {
  const wanted = String(name || '').trim().toLowerCase();
  if (!wanted || !guildEmojis) return null;
  const cache = guildEmojis.cache || guildEmojis;
  const list = typeof cache.values === 'function'
    ? [...cache.values()]
    : Array.isArray(cache) ? cache : [];
  const found = list.find(
    (emoji) => emoji && emoji.animated && String(emoji.name || '').toLowerCase() === wanted && emoji.id,
  );
  return found ? { id: String(found.id), name: String(found.name), animated: true } : null;
}

export function guildAnimatedEmoji(guildEmojis, name) {
  const found = findGuildAnimatedEmoji(guildEmojis, name);
  return found ? `<a:${found.name}:${found.id}>` : '';
}

// ลำดับไฟล์ที่จะลองอัปโหลดเข้า Discord: GIF ก่อนเสมอเพราะเป็นรูปแบบ
// เคลื่อนไหวที่ Discord รับชัวร์ GIF ใหญ่เกินเพดานค่อยตกไป WebP
// ต้นฉบับของ Google ตัวเดียวกัน ไม่แก้ไฟล์เองทั้งสองทาง
export function animatedEmojiUploadCandidates(id) {
  const item = animatedEmojiById(id);
  if (!item) return [];
  return [
    { format: 'gif', url: `${CDN}/${item.codepoint}/512.gif` },
    { format: 'webp', url: `${CDN}/${item.codepoint}/512.webp` },
  ];
}

// ตรวจจากเนื้อไฟล์จริงว่าเคลื่อนไหว ไม่เชื่อนามสกุลหรือชื่อไฟล์
// GIF นับเฟรมจากบล็อกควบคุมภาพ WebP ต้องมีก้อน ANIM กับเฟรม ANMF เกินหนึ่ง
// คืน 'gif' 'webp' หรือ '' ถ้าเป็นภาพนิ่งหรือไฟล์ไม่ใช่สองรูปแบบนี้
export function sniffAnimatedEmojiFormat(bytes) {
  if (!bytes || typeof bytes.length !== 'number' || bytes.length < 20) return '';
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  const head = buf.subarray(0, 12).toString('latin1');
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) {
    let frames = 0;
    for (let i = 0; i + 2 < buf.length; i += 1) {
      if (buf[i] === 0x21 && buf[i + 1] === 0xf9) frames += 1;
      if (frames > 1) return 'gif';
    }
    return '';
  }
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') {
    const text = buf.toString('latin1');
    const frames = text.split('ANMF').length - 1;
    return text.includes('ANIM') && frames > 1 ? 'webp' : '';
  }
  return '';
}

// ประกอบไฟล์อัปโหลดเป็น data URI ชนิดไฟล์ตรงเนื้อจริง
// ห้ามส่ง Buffer ดิบเข้า discord.js เพราะตัวแปลงของมันติดป้าย
// data:image/jpg ให้ทุกไฟล์ Discord เลยเก็บอิโมจิเป็นภาพนิ่งหรือไม่รับ
// นั่นคือต้นเหตุที่อัปโหลดแล้วปุ่มไม่ขยับและยืนยันไม่ได้มาตลอด
// ไฟล์นิ่งหรือรูปแบบอื่นคืนค่าว่าง ไม่พยายามอัปโหลดให้เสียช่อง
export function animatedEmojiDataUri(bytes) {
  const format = sniffAnimatedEmojiFormat(bytes);
  if (!format) return '';
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  return `data:image/${format};base64,${buf.toString('base64')}`;
}

// ชื่อที่แนะนำให้ตั้งตอนอัปโหลดเข้าเซิร์ฟเวอร์ จะได้เรียกใช้ตรงกันทุกเซิร์ฟ
export function suggestedGuildEmojiName(id) {
  const item = animatedEmojiById(id);
  return item ? `meovv_${item.id}` : '';
}

// ตัวหลักที่ปุ่มแผงหลักใช้จริง ช่องอิโมจิเหลือน้อยต้องได้ตัวพวกนี้ก่อน
export const SHOP_EMOJI_PRIORITY = Object.freeze(
  ['ticket', 'sparkles', 'money', 'package', 'check', 'free'],
);

// วางแผนอัปโหลดทั้งชุดจากข้อมูลจริงของเซิร์ฟเวอร์
// entries: รายการจาก SHOP_ANIMATED_EMOJI (มี id กับ guildName)
// existingNames: ชื่ออิโมจิเคลื่อนไหวที่มีอยู่ในเซิร์ฟเวอร์แล้ว
// canCreate: บอทมีสิทธิ์สร้างการแสดงความรู้สึกไหม ใช้ตอนอัปโหลดตัวใหม่
// canManage: บอทมีสิทธิ์จัดการการแสดงความรู้สึกไหม ใช้ตอนลบตัวนิ่งชื่อเดิม
//   ที่บอทไม่ได้สร้างเอง ไม่ส่งมาแปลว่ายังไม่รู้ ไม่เดาว่าขาดสิทธิ์
// slotsLeft: ช่องอิโมจิเคลื่อนไหวที่ยังว่าง
// คืนตัวที่จะอัปโหลดเรียงตัวหลักก่อน กับจำนวนที่ข้ามเพราะเหตุอะไร
// แยกเหตุขาดสิทธิ์สร้างออกจากขาดสิทธิ์จัดการ เจ้าของจะได้เติมถูกตัว
export function planShopEmojiUpload(entries, existingNames, { canCreate = false, canManage, slotsLeft = 0, staticNames = [] } = {}) {
  const list = Array.isArray(entries) ? entries.filter((entry) => entry && entry.id) : [];
  const existing = new Set(
    [...(existingNames || [])].map((name) => String(name || '').trim().toLowerCase()).filter(Boolean),
  );
  const ordered = [
    ...SHOP_EMOJI_PRIORITY.map((id) => list.find((entry) => entry.id === id)).filter(Boolean),
    ...list.filter((entry) => !SHOP_EMOJI_PRIORITY.includes(entry.id)),
  ];
  const missing = ordered.filter(
    (entry) => !existing.has(String(entry.guildName || `meovv_${entry.id}`).toLowerCase()),
  );
  // ชื่อเดียวกันแต่เป็นภาพนิ่งไม่นับว่ามีอยู่แล้ว ตัวพวกนี้ต้องอัปโหลด
  // ตัวเคลื่อนไหวทับชื่อเดิมก่อน พิสูจน์ว่าขยับจริงแล้วค่อยลบตัวนิ่งทิ้ง
  const staticSet = new Set(
    [...(staticNames || [])].map((name) => String(name || '').trim().toLowerCase()).filter(Boolean),
  );
  const staticToReplace = missing
    .filter((entry) => staticSet.has(String(entry.guildName || `meovv_${entry.id}`).toLowerCase()))
    .map((entry) => entry.id);
  const plan = {
    total: ordered.length,
    existing: ordered.length - missing.length,
    toUpload: [],
    staticToReplace,
    // ตัวนิ่งชื่อเดิมที่เก็บออกไม่ได้เพราะขาดสิทธิ์จัดการโดยเฉพาะ
    // อัปโหลดตัวเคลื่อนไหวทับยังทำได้ด้วยสิทธิ์สร้าง เหลือแค่เก็บตัวนิ่ง
    staticBlockedNoManage: canManage === false ? staticToReplace.length : 0,
    canCreate: Boolean(canCreate),
    canManage: canManage === undefined ? null : Boolean(canManage),
    skippedFull: 0,
    skippedNoPermission: 0,
  };
  if (!missing.length) return plan;
  if (!canCreate) {
    plan.skippedNoPermission = missing.length;
    return plan;
  }
  const slots = Math.max(0, Math.floor(Number(slotsLeft) || 0));
  plan.toUpload = missing.slice(0, slots);
  plan.skippedFull = missing.length - plan.toUpload.length;
  return plan;
}

// ข้อความสรุปผลอัปโหลดให้เจ้าของเซิร์ฟเวอร์อ่านรู้เรื่องในบรรทัดเดียว
export function shopEmojiSummaryTh(summary = {}) {
  const parts = [
    `อัปโหลดใหม่ ${Number(summary.uploaded) || 0} ตัว`,
    `มีอยู่แล้ว ${Number(summary.existing) || 0} ตัว`,
  ];
  if (summary.skippedFull) {
    parts.push(`ข้าม ${summary.skippedFull} ตัวเพราะช่องอิโมจิเคลื่อนไหวเต็ม`);
  }
  if (summary.skippedNoPermission) {
    parts.push(`ข้าม ${summary.skippedNoPermission} ตัวเพราะบอทยังไม่มีสิทธิ์สร้างการแสดงความรู้สึก`);
  }
  if (summary.skippedFailed) {
    parts.push(`อัปโหลดไม่สำเร็จ ${summary.skippedFailed} ตัว`);
  }
  if (summary.repairedStatic) {
    parts.push(`แทนตัวนิ่งชื่อเดิม ${summary.repairedStatic} ตัว`);
  }
  if (summary.repairBlockedNoManage) {
    parts.push(`ลบตัวนิ่งชื่อเดิมไม่ได้ ${summary.repairBlockedNoManage} ตัวเพราะบอทยังไม่มีสิทธิ์จัดการการแสดงความรู้สึก`);
  }
  if (summary.repairFailedStatic) {
    parts.push(`ลบตัวนิ่งชื่อเดิมไม่ได้ ${summary.repairFailedStatic} ตัว`);
  }
  let text = `อิโมจิร้านค้าเคลื่อนไหวจาก Google Noto (CC BY 4.0): ${parts.join(' ')}`;
  if (summary.fetchFailed) {
    text += ' ดึงรายการอิโมจิจาก Discord ไม่สำเร็จ รอบนี้ใช้รายการในแคชเดิม ตัวเลขอาจไม่ตรงของจริง กดตั้งค่าทั้งหมดอีกครั้งเพื่อเช็กสด';
  }
  if (summary.registryLoaded === false) {
    text += ' ทะเบียนอิโมจิร้านค้าโหลดไม่สำเร็จ รอบนี้เตรียมตัวหลัก ticket กับ sparkles ให้ก่อน';
  }
  if (summary.firstFailureTh) {
    text += ` ตัวแรกที่พลาด: ${summary.firstFailureTh}`;
  }
  if (summary.skippedNoPermission) {
    text += ' เจ้าของเติมสิทธิ์สร้างการแสดงความรู้สึกให้ยศบอทแล้วกดตั้งค่าทั้งหมดอีกครั้ง ปุ่มยังใช้อิโมจิธรรมดาไปก่อน';
  } else if (summary.repairBlockedNoManage) {
    text += ' เจ้าของเติมสิทธิ์จัดการการแสดงความรู้สึกให้ยศบอทแล้วกดตั้งค่าทั้งหมดอีกครั้ง ตัวเคลื่อนไหวพร้อมใช้แล้ว เหลือแค่เก็บตัวนิ่งชื่อเดิมออก';
  } else if (summary.skippedFull) {
    text += ' เจ้าของลบอิโมจิเคลื่อนไหวที่ไม่ได้ใช้ในตั้งค่าเซิร์ฟเวอร์ > อิโมจิ แล้วกดตั้งค่าทั้งหมดอีกครั้ง ตัวที่ข้ามจะตามมาเอง';
  } else if (summary.repairFailedStatic) {
    text += ' เจ้าของเปิดสิทธิ์จัดการการแสดงความรู้สึกให้ยศบอทแล้วกดตั้งค่าทั้งหมดอีกครั้ง ตัวเคลื่อนไหวพร้อมใช้แล้ว เหลือแค่เก็บตัวนิ่งชื่อเดิมออก';
  } else if (summary.skippedFailed) {
    text += ' กดตั้งค่าทั้งหมดอีกครั้งได้ ปุ่มตัวที่ยังไม่มีใช้อิโมจิธรรมดาไปก่อน';
  }
  return text;
}

// ปุ่มชนิดไหนควรใช้อิโมจิร้านค้าตัวไหน จับคู่จากรหัสปุ่ม
// แผงที่ประกอบจากโมดูลอื่นใส่แค่อิโมจิธรรมดาไว้ ตัวแปลงด้านล่าง
// จะเปลี่ยนเป็นตัวเคลื่อนไหวประจำเซิร์ฟเวอร์ให้เองตอนส่งทุกทาง
export const BUTTON_SHOP_EMOJI = Object.freeze({
  meovv_ticket_open: 'ticket',
  meovv_verify: 'sparkles',
  meovv_welcome_info: 'sparkles',
  'meovv_faq:buy': 'package',
  'meovv_faq:topup': 'money',
  'meovv_faq:warranty': 'lock',
  'meovv_faq:contact': 'ticket',
  meovv_faq_menu: 'bulb',
  meovv_panel_main: 'chart',
  'meovv_ar:open': 'lock',
  cc_open: 'sparkles',
  cc_daily: 'free',
  cc_coins: 'money',
  cc_drop: 'glowing_star',
  cc_trade_confirm: 'check',
  cc_trade_cancel: 'x',
  xm_buy: 'package',
  xm_topup: 'money',
  xm_balance: 'chart',
  xm_wallet: 'gem',
  meovv_guild_bal: 'chart',
  meovv_guild_topup: 'money',
  meovv_guild_xfer: 'rocket',
  meovv_roleshop_pick: 'gem',
  meovv_roleshop_buy: 'gem',
  meovv_roleshop_voucher: 'money',
  meovv_setup_send_panel: 'package',
  meovv_setup_phone: 'money',
  // แผงโหมดจำลอง เดิมปุ่มฝังอิโมจิธรรมดาในชื่อทุกใบ ตัวเคลื่อนไหว
  // มีครบในเซิร์ฟเวอร์แล้วแต่ไม่มีตารางจับคู่ ปุ่มเลยนิ่งทั้งแผง
  meovv_test_panel: 'dice',
  meovv_test_on: 'zap',
  meovv_test_off: 'x',
  meovv_test_daily: 'free',
  meovv_test_pack: 'sparkles',
  meovv_test_order: 'package',
  meovv_test_role_buy: 'gem',
  meovv_test_role_buy_new: 'cool',
  meovv_test_grant: 'money',
  meovv_test_grant_user: 'money',
  meovv_test_approve: 'check',
  meovv_test_reject: 'x',
  meovv_test_slip: 'eyes',
  meovv_test_cancel: 'x',
  // ออเดอร์ยศค้างฝั่งแอดมิน
  meovv_roleorder_admin: 'eyes',
  meovv_roleorder_pick: 'package',
  meovv_roleorder_find: 'bulb',
  meovv_roleorder_refresh: 'rocket',
  meovv_roleorder_close: 'check',
  meovv_roleorder_refund: 'money',
  'gc:test_delete_channel': 'x',
  'gc:test_delete_role': 'warning',
});

// ร้านในแชทใช้รหัสปุ่ม dsv2:<งาน>:<เจ้าของ>:<ค่า> จับคู่จากชื่องาน
// ใช้เฉพาะตัวที่อัปโหลดเข้าเซิร์ฟเวอร์ได้จริงในชุดร้านค้าเท่านั้น
export const DSV2_ACTION_EMOJI = Object.freeze({
  add: 'package',
  category: 'bulb',
  pick: 'package',
  page: 'eyes',
  cart: 'chart',
  coupon: 'ticket',
  coupon_clear: 'x',
  reviews: 'heart',
  ask_ai: 'sparkles',
  myref: 'pray',
  ref: 'pray',
  gift: 'free',
  gift_clear: 'x',
  remove: 'x',
  clear: 'x',
  back: 'rocket',
  checkout: 'money',
  wallet_pay: 'money',
  slip: 'eyes',
  voucher: 'zap',
  status: 'chart',
  help: 'ticket',
  setup_guide: 'bulb',
  test_order: 'dice',
  test_panel: 'dice',
  test_slip: 'eyes',
  test_approve: 'check',
  test_reject: 'x',
  test_cancel: 'x',
});

// แผงหลักใช้รหัสปุ่ม cp:<คำสั่ง>:<เจ้าของ>:<ค่า> ไม่ใช่ชื่อระบบตรง ๆ
// เดิมตารางจับคู่ไม่มี cp: เลย อัปโหลดอิโมจิครบ 31 ตัวแล้วปุ่มแผงหลัก
// ก็ยังเป็นอิโมจิธรรมดานิ่ง ๆ ทุกปุ่ม จับคู่จากระบบและปุ่มย่อยตรงนี้
// ใช้เฉพาะตัวที่อัปโหลดเข้าเซิร์ฟเวอร์ได้จริงในชุดร้านค้าเท่านั้น
export const CP_SYSTEM_EMOJI = Object.freeze({
  shop: 'package',
  verify: 'sparkles',
  ticket: 'ticket',
  cat: 'glowing_star',
  support: 'bulb',
  ai: 'rainbow',
  guard: 'lock',
  settings: 'zap',
});

export const CP_ACTION_EMOJI = Object.freeze({
  'shop.open_catalog': 'package',
  'shop.my_balance': 'money',
  'shop.post_panel': 'new',
  'shop.set_phone': 'bell',
  'shop.manage_items': 'gem',
  'verify.post_panel': 'sparkles',
  'verify.pick_role': 'check',
  'verify.test_verify': 'eyes',
  'ticket.open_ticket': 'ticket',
  'ticket.post_panel': 'new',
  'ticket.pick_staff_role': 'thumbs',
  'cat.open_pack': 'sparkles',
  'cat.daily': 'free',
  'cat.coins': 'chart',
  'cat.collection': 'gem',
  'cat.top': 'glowing_star',
  'cat.drop': 'dice',
  'cat.battle': 'fire',
  'support.ask': 'bulb',
  'support.faq': 'exclaim',
  'support.open_ticket': 'ticket',
  'ai.chat': 'pray',
  'ai.image': 'rainbow',
  'ai.quota': 'chart',
  'guard.preset_normal': 'lock',
  'guard.preset_light': 'check',
  'guard.preset_strict': 'warning',
  'guard.turn_off': 'x',
  'settings.auto_setup': 'zap',
  'settings.welcome': 'heart',
  'settings.roles': 'check',
  'settings.money': 'bell',
  'settings.test_mode': 'warning',
  'settings.template_shop': 'new',
  'settings.template_community': 'clap',
  'settings.template_game': 'dice',
});

function shopEmojiIdForControlPanelButton(customId) {
  const parts = String(customId || '').split(':');
  if (parts.length < 3 || parts[0] !== 'cp') return '';
  const action = parts[1];
  const arg = String(parts[3] || '');
  if (action === 'home') return 'rocket';
  if (action === 'setup') return 'zap';
  if (action === 'refresh') return 'eyes';
  if (action === 'open') return CP_SYSTEM_EMOJI[arg] || '';
  if (action === 'act') {
    return CP_ACTION_EMOJI[arg] || CP_SYSTEM_EMOJI[arg.split('.')[0]] || '';
  }
  return '';
}

function shopEmojiIdForButton(customId) {
  // ปุ่มซ้ำในข้อความเดียวมีเลขท้าย :dup2 ติดมา ถอดออกก่อนจับคู่
  const id = String(customId || '').replace(/:dup\d+$/, '');
  if (!id) return '';
  const controlPanelEmoji = shopEmojiIdForControlPanelButton(id);
  if (controlPanelEmoji) return controlPanelEmoji;
  if (id.startsWith('dsv2:')) {
    return DSV2_ACTION_EMOJI[id.split(':')[1]] || '';
  }
  // ปุ่มตัดสินสลิปจำลองแยกอนุมัติกับปฏิเสธจากค่าท้ายรหัส
  if (id.startsWith('meovv_test_decide:')) {
    return id.endsWith(':reject') ? 'x' : 'check';
  }
  for (const [prefix, emojiId] of Object.entries(BUTTON_SHOP_EMOJI)) {
    if (id === prefix || id.startsWith(`${prefix}:`)) return emojiId;
  }
  return '';
}

// ตัวเลือกในเมนูเลือกไม่มีช่องอิโมจิของเมนูเอง ต้องใส่ให้ตัวเลือกทีละใบ
// เมนูเลือกยศกับเมนูเลือกออเดอร์ค้างใช้ตัวเดียวกันทุกใบ เมนูหมวดกับ
// เมนูเลือกสินค้าเร็วในร้านแชทก็เช่นกัน แผงหลักแยกตามชื่อระบบเดิม
function shopEmojiIdForSelectOption(customId, option) {
  const id = String(customId || '').replace(/:dup\d+$/, '');
  if (id.startsWith('cp:pick:')) {
    return CP_SYSTEM_EMOJI[String(option?.value || option?.data?.value || '')] || '';
  }
  if (id.startsWith('dsv2:')) {
    const action = id.split(':')[1];
    if (action === 'category' || action === 'pick') return DSV2_ACTION_EMOJI[action];
    return '';
  }
  if (id === 'meovv_roleshop_pick' || id === 'meovv_roleorder_pick') {
    return BUTTON_SHOP_EMOJI[id];
  }
  return '';
}

// ตัวเลือกในเมนูเดียวกันใช้อิโมจิขยับคนละตัวตามลำดับ ไม่ซ้ำกันทั้งเมนู
const SELECT_OPTION_EMOJI_ROTATION = Object.freeze(
  ['gem', 'glowing_star', 'heart', 'fire', 'rainbow', 'rocket', 'free', 'check']);
function shopEmojiIdForSelectOptionAt(customId, option, index = 0) {
  const id = String(customId || '').replace(/:dup\d+$/, '');
  if (id === 'meovv_roleshop_pick' || id === 'meovv_roleorder_pick'
    || (id.startsWith('dsv2:') && id.split(':')[1] === 'pick')) {
    return SELECT_OPTION_EMOJI_ROTATION[
      Math.abs(Math.floor(Number(index) || 0)) % SELECT_OPTION_EMOJI_ROTATION.length];
  }
  return shopEmojiIdForSelectOption(customId, option);
}

// ชื่อปุ่มรุ่นเก่าฝังอิโมจิธรรมดาไว้หน้าชื่อ พอใส่ตัวเคลื่อนไหว
// ประจำเซิร์ฟเวอร์ให้อีกตัวเลยเห็นอิโมจิซ้ำสองตัวบนปุ่มเดียว
// ถอดตัวธรรมดาหน้าชื่อออกเฉพาะปุ่มที่จับคู่และใส่ตัวขยับได้จริง
// เซิร์ฟเวอร์ยังไม่มีตัวขยับ ชื่อเดิมยังอยู่ครบ ไม่หายไปเฉย ๆ
const LEADING_LABEL_EMOJI_RE =
  /^\s*(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}\uFE0F?)*|[▶⏹⏸◀⬅➡⬆⬇↩↪🔄]\uFE0F?)\s*(?:[·|︲\-–—:：]\s*)?/u;

export function stripButtonLabelEmoji(label) {
  const text = String(label || '');
  const stripped = text.replace(LEADING_LABEL_EMOJI_RE, '').trim();
  return stripped || text.trim();
}

function stripNodeLabelEmoji(node) {
  if (!node || typeof node !== 'object') return;
  const current = typeof node.label === 'string'
    ? node.label
    : (typeof node.data?.label === 'string' ? node.data.label : '');
  if (!current) return;
  const next = stripButtonLabelEmoji(current);
  if (next === current) return;
  if (typeof node.setLabel === 'function') node.setLabel(next);
  else if (typeof node.label === 'string') node.label = next;
  else if (node.data && typeof node.data === 'object') node.data.label = next;
}

// เปลี่ยนอิโมจิบนปุ่มในข้อความที่จะส่ง ให้เป็นตัวเคลื่อนไหวประจำ
// เซิร์ฟเวอร์ที่อัปโหลดไว้แล้ว เดินทุกชั้นของคอมโพเนนต์รวมแบบ V2
// เซิร์ฟเวอร์ยังไม่มีตัวนั้นก็ปล่อยอิโมจิเดิมไว้ ไม่ทำให้แผงพัง
// อิโมจิซ้ำในแผงเดียวกัน: ปุ่มกับตัวเลือกเมนูใช้ตัวเดียวกันไม่ได้
// เดิมแผงหลักปุ่มตั้งค่ากับปุ่มเข้าระบบตั้งค่าเป็นสายฟ้าทั้งคู่
// เมนูเลือกหมวดก็ซ้ำกับปุ่มเข้าระบบทุกใบ ตัวที่มาทีหลังจึงได้
// ตัวเคลื่อนไหวสำรองที่ยังว่างในเซิร์ฟเวอร์แทน ไม่มีตัวว่างเหลือ
// ถอดอิโมจิใบนั้นออก ชื่อปุ่มยังอ่านรู้เรื่อง ไม่โชว์ตัวซ้ำ
const EMOJI_FALLBACK_ROTATION = Object.freeze([
  'glowing_star', 'heart', 'fire', 'rainbow', 'rocket', 'free', 'check',
  'gem', 'bell', 'bulb', 'chart', 'clap', 'thumbs', 'new', 'cool', 'up',
  'hundred', 'alarm', 'dice', 'lock', 'warning', 'exclaim', 'pray', 'sos',
  'sparkles', 'ticket', 'package', 'money', 'x',
]);

export function applyGuildShopEmojiToPayload(payload, guildEmojis) {
  if (!payload || typeof payload !== 'object' || !guildEmojis) return payload;
  const seen = new WeakSet();
  const usedEmojiNames = new Set();
  const claimAlternative = () => {
    for (const id of EMOJI_FALLBACK_ROTATION) {
      if (usedEmojiNames.has(`meovv_${id}`)) continue;
      const found = findGuildAnimatedEmoji(guildEmojis, `meovv_${id}`);
      if (found) {
        usedEmojiNames.add(found.name);
        return found;
      }
    }
    return null;
  };
  // คืนอิโมจิที่จะใส่ คืน null คือคงของเดิม คืน false คือถอดออก
  const resolveEmoji = (preferredId, current) => {
    const currentName = typeof current === 'string'
      ? current : String(current?.name || '');
    if (preferredId) {
      const found = findGuildAnimatedEmoji(guildEmojis, `meovv_${preferredId}`);
      if (found && !usedEmojiNames.has(found.name)) {
        usedEmojiNames.add(found.name);
        return found;
      }
      if (found) return claimAlternative() || false;
    }
    if (currentName) {
      if (!usedEmojiNames.has(currentName)) {
        usedEmojiNames.add(currentName);
        return null;
      }
      return claimAlternative() || false;
    }
    return null;
  };
  const setNodeEmoji = (node, emoji) => {
    if (emoji === null) {
      // แผงเก่ามีอิโมจิกำหนดเองอยู่แล้ว ถอดอิโมจิธรรมดาหน้าชื่อออก
      // ไม่งั้นเห็นอิโมจิซ้ำสองตัวบนปุ่มเดียว
      if (currentEmojiOf(node)) stripNodeLabelEmoji(node);
      return;
    }
    if (typeof node.setEmoji === 'function') {
      try { node.setEmoji(emoji || null); } catch { /* ถอดไม่ได้ปล่อยเดิม */ }
      if (emoji) stripNodeLabelEmoji(node);
      return;
    }
    if (emoji) {
      if (node.data && typeof node.data === 'object' && !('emoji' in node)) {
        node.data.emoji = emoji;
      } else node.emoji = emoji;
      stripNodeLabelEmoji(node);
    } else {
      delete node.emoji;
      if (node.data && typeof node.data === 'object') delete node.data.emoji;
    }
  };
  const currentEmojiOf = node => node.emoji ?? node.data?.emoji;
  const walk = (node) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    const customId = node.custom_id || node.customId || node.data?.custom_id || node.data?.customId;
    // เมนูเลือกไม่มีช่องอิโมจิของตัวเอง อิโมจิอยู่บนตัวเลือกทีละใบ
    // เดิมตัวแปลงใส่อิโมจิให้ตัวเมนูด้วย Discord ปฏิเสธรูปแบบได้
    const isSelect = [3, 5, 6, 7, 8].includes(node.type ?? node.data?.type)
      || Array.isArray(node.options) || Array.isArray(node.data?.options);
    const isButton = (node.type ?? node.data?.type) === 2 || Boolean(customId);
    if (!isSelect && isButton) {
      setNodeEmoji(node, resolveEmoji(
        shopEmojiIdForButton(customId), currentEmojiOf(node)));
    }
    // ปุ่มข้างคำอธิบายในแผงหลักอยู่ใน accessory ไม่ใช่ components
    // เดิมตัวแปลงเดินไม่ถึง ปุ่มเข้าใช้งานทุกระบบเลยนิ่งสนิท
    if (node.accessory) walk(node.accessory);
    if (node.data?.accessory) walk(node.data.accessory);
    // ตัวเลือกในเมนูเลือกทุกชุด ตัวเลือกใบเดียวกันซ้ำกับปุ่มหรือ
    // ตัวเลือกใบอื่นในแผงเดียวกันไม่ได้เช่นกัน
    const options = node.options || node.data?.options;
    if (Array.isArray(options)) {
      options.forEach((option, optionIndex) => {
        if (!option || typeof option !== 'object') return;
        setNodeEmoji(option, resolveEmoji(
          shopEmojiIdForSelectOptionAt(customId, option, optionIndex),
          currentEmojiOf(option)));
      });
    }
    const children = node.components || node.data?.components;
    if (Array.isArray(children)) children.forEach(walk);
  };
  walk(payload);
  if (Array.isArray(payload.components)) payload.components.forEach(walk);
  return payload;
}
