// อิโมจิเคลื่อนไหวจาก Google Noto Animated Emoji
// แหล่งที่มา: https://googlefonts.github.io/noto-emoji-animation/
// ไฟล์โหลดตรงจาก CDN ของ Google: https://fonts.gstatic.com/s/e/notoemoji/latest/<รหัส>/512.gif
// สัญญาอนุญาต: Creative Commons Attribution 4.0 International (CC BY 4.0)
// https://creativecommons.org/licenses/by/4.0/ — ใช้เชิงพาณิชย์ได้ ต้องให้เครดิต
// เราไม่ได้สร้างรูปเอง ไม่ได้แก้ไฟล์ ใช้ไฟล์ต้นฉบับจาก Google ตามเดิม
// เครดิตที่ต้องโชว์: "อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) CC BY 4.0"

export const ANIMATED_EMOJI_CREDIT =
  'อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) สัญญาอนุญาต CC BY 4.0';
export const ANIMATED_EMOJI_CREDIT_URL = 'https://creativecommons.org/licenses/by/4.0/';
export const ANIMATED_EMOJI_SOURCE_URL = 'https://googlefonts.github.io/noto-emoji-animation/';

const CDN = 'https://fonts.gstatic.com/s/e/notoemoji/latest';

// เฉพาะตัวที่ตรวจแล้วว่า Google มีไฟล์เคลื่อนไหวจริง (ตอบ 200)
// ตัวที่ไม่มีไฟล์เคลื่อนไหวจะไม่ใส่ไว้ กันรูปพัง
export const ANIMATED_EMOJI = Object.freeze([
  { id: 'cat', codepoint: '1f431', label: 'แมว', use: 'มาสคอตหลัก แผงหลัก' },
  { id: 'cat_heart', codepoint: '1f63b', label: 'แมวตาใจ', use: 'ต้อนรับสมาชิกใหม่' },
  { id: 'fire', codepoint: '1f525', label: 'ไฟ', use: 'ของขายดี โปรแรง' },
  { id: 'heart', codepoint: '1f496', label: 'หัวใจวิบวับ', use: 'ขอบคุณ รีวิวดี' },
  { id: 'party', codepoint: '1f389', label: 'ปาร์ตี้', use: 'เปิดร้าน สมาชิกใหม่' },
  { id: 'gift', codepoint: '1f381', label: 'ของขวัญ', use: 'แจกของ รางวัล' },
  { id: 'star', codepoint: '2b50', label: 'ดาว', use: 'เหรียญแสงดาว การ์ดหายาก' },
  { id: 'star_struck', codepoint: '1f929', label: 'ตาดาว', use: 'ได้การ์ดดี' },
  { id: 'money', codepoint: '1f4b8', label: 'เงินบิน', use: 'เติมเงิน ขายสำเร็จ' },
  { id: 'cart', codepoint: '1f6d2', label: 'ตะกร้า', use: 'ร้านค้า ตะกร้าสินค้า' },
  { id: 'ticket', codepoint: '1f39f', label: 'ตั๋ว', use: 'เปิดตั๋วติดต่อทีมงาน' },
  { id: 'sparkles', codepoint: '2728', label: 'ประกาย', use: 'ปุ่มวิธีเริ่มต้น ยืนยันตัวตน และเปิดซองการ์ด' },
  { id: 'robot', codepoint: '1f916', label: 'หุ่นยนต์', use: 'บอท meovv AI' },
  { id: 'rocket', codepoint: '1f680', label: 'จรวด', use: 'เริ่มใช้งาน อัปเกรด' },
  { id: 'crown', codepoint: '1f451', label: 'มงกุฎ', use: 'ยศพิเศษ สมาชิกวีไอพี' },
  { id: 'gem', codepoint: '1f48e', label: 'เพชร', use: 'แพ็กพรีเมียม' },
  { id: 'rainbow', codepoint: '1f308', label: 'รุ้ง', use: 'ตกแต่งประกาศ' },
  { id: 'boom', codepoint: '1f4a5', label: 'ระเบิด', use: 'ต่อสู้การ์ด' },
  { id: 'love_face', codepoint: '1f60d', label: 'หน้ารัก', use: 'ปฏิกิริยาในแชท' },
  { id: 'celebrate', codepoint: '1f973', label: 'ฉลอง', use: 'ครบรอบ ชนะกิจกรรม' },
  { id: 'glowing_star', codepoint: '1f31f', label: 'ดาวเรืองแสง', use: 'การันตีการ์ดดี' },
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

// ชื่อที่แนะนำให้ตั้งตอนอัปโหลดเข้าเซิร์ฟเวอร์ จะได้เรียกใช้ตรงกันทุกเซิร์ฟ
export function suggestedGuildEmojiName(id) {
  const item = animatedEmojiById(id);
  return item ? `meovv_${item.id}` : '';
}
