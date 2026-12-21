const path = require('path');

// โฟลเดอร์ข้อมูลต้องเป็นโฟลเดอร์เดียวกันทุกโปรเซส เว็บทำงานที่รากโปรเจกต์
// บอทถูก fork ด้วยโฟลเดอร์ทำงานเป็น bot/ ถ้าค่าที่ตั้งไว้เป็นเส้นทางสัมพัทธ์
// แล้วปล่อยให้ตีความตามโฟลเดอร์ทำงาน สองโปรเซสจะเปิดฐานคนละไฟล์กันเงียบ ๆ
// ออเดอร์เลยเกิดสองใบ อีกฝั่งบอกไม่พบ เหรียญฝั่งหนึ่งใช้ได้อีกฝั่งพัง
// กติกากลาง: ถอดเครื่องหมายคำพูดที่ติดมาตอนวางค่า ค่าสัมพัทธ์ยึดรากโปรเจกต์เสมอ
// ไม่ได้ตั้งค่าใช้ bot/XM_DATA เดิม
const ROOT_DIR = path.resolve(__dirname, '..');
const FALLBACK_DIR = path.join(__dirname, 'XM_DATA');

function resolveDataDir(configured = process.env.MEOVV_XM_DATA_DIR) {
    const raw = String(configured ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    if (!raw) return FALLBACK_DIR;
    if (path.isAbsolute(raw)) return path.resolve(raw);
    return path.resolve(ROOT_DIR, raw);
}

module.exports = { resolveDataDir, ROOT_DIR, FALLBACK_DIR };
