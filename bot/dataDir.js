const path = require('path');

// โฟลเดอร์ข้อมูลต้องเป็นโฟลเดอร์เดียวกันทุกโปรเซส เว็บทำงานที่รากโปรเจกต์
// บอทถูก fork ด้วยโฟลเดอร์ทำงานเป็น bot/ ถ้าค่าที่ตั้งไว้เป็นเส้นทางสัมพัทธ์
// แล้วปล่อยให้ตีความตามโฟลเดอร์ทำงาน สองโปรเซสจะเปิดฐานคนละไฟล์กันเงียบ ๆ
// ออเดอร์เลยเกิดสองใบ อีกฝั่งบอกไม่พบ เหรียญฝั่งหนึ่งใช้ได้อีกฝั่งพัง
// กติกากลางตัวเดียวกับ resolveCatCardDataDir ฝั่งเว็บเป๊ะ ๆ:
// ถอดเครื่องหมายคำพูดที่ติดมาตอนวางค่า (ซ้อนกันหรือปิดไม่ครบก็ถอด)
// ค่าสัมพัทธ์ยึดรากโปรเจกต์เสมอ ไม่ได้ตั้งค่าใช้ bot/XM_DATA เดิม
const ROOT_DIR = path.resolve(__dirname, '..');
const FALLBACK_DIR = path.join(__dirname, 'XM_DATA');

function stripQuotes(value) {
    let raw = String(value ?? '').trim();
    for (let i = 0; i < 4; i += 1) {
        const unquoted = raw.replace(/^(['"`])(.*)\1$/, '$2').trim();
        if (unquoted === raw) break;
        raw = unquoted;
    }
    return raw.replace(/^['"`]+/, '').replace(/['"`]+$/, '').trim();
}

function resolveDataDir(configured = process.env.MEOVV_XM_DATA_DIR) {
    const raw = stripQuotes(configured);
    if (!raw) return FALLBACK_DIR;
    if (path.isAbsolute(raw)) return path.resolve(raw);
    return path.resolve(ROOT_DIR, raw);
}

// เส้นทางไฟล์เดี่ยวจากค่าตั้งค่า (เช่นไฟล์สถานะกิจกรรม) กติกาเดียวกัน
// ค่าสัมพัทธ์ยึดรากโปรเจกต์ ไม่ยึดโฟลเดอร์ทำงานของโปรเซสที่เปิดอยู่
function resolveDataFile(configured, fallbackPath) {
    const raw = stripQuotes(configured);
    if (!raw) return fallbackPath;
    if (path.isAbsolute(raw)) return path.resolve(raw);
    return path.resolve(ROOT_DIR, raw);
}

module.exports = { resolveDataDir, resolveDataFile, stripQuotes, ROOT_DIR, FALLBACK_DIR };
