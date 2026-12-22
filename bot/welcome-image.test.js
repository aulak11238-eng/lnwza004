// เทสต์รูปการ์ดต้อนรับ: ต้องเป็นลิงก์เต็มที่ Discord โหลดได้เสมอ
// เดิมพาธสั้นอย่าง /meovv-cat.gif พึ่ง WEB_URL อย่างเดียว ถ้า WEB_URL เป็น
// โดเมนหลังบ้าน run.app หรือไม่ได้ตั้ง รูปในการ์ดจะพังหรือไม่ขึ้นเลย
// รัน: node --test bot/welcome-image.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveImageUrl, publicWebBase, panelBannerUrl, panelThumbnailUrl } = require('./XM_EM/XM_HoMe');

test('พาธสั้นเติมโดเมนสาธารณะเป็นลิงก์เต็ม แม้ WEB_URL เป็นโดเมนหลังบ้าน', () => {
    const env = { WEB_URL: 'https://ais-dev-example.asia-east1.run.app' };
    assert.equal(resolveImageUrl('/meovv-cat.gif', env), 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f431/512.gif');
    assert.match(resolveImageUrl('/brand/meovv-cover.gif', {}), /^https:\/\/images\.pexels\.com\//);
    assert.equal(resolveImageUrl('meovv-cat.gif', {}), 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f431/512.gif');
    assert.equal(publicWebBase({ WEB_URL: 'http://localhost:3000' }), 'https://meovvverse.ai.studio');
    // ลิงก์เต็มโดเมนหลังบ้านที่เก็บไว้เดิม เปลี่ยนเป็นโดเมนสาธารณะพาธเดิม
    assert.equal(
        resolveImageUrl('https://ais-dev-example.asia-east1.run.app/uploads/welcome.png', {}),
        'https://meovvverse.ai.studio/uploads/welcome.png'
    );
});

test('โดเมนเว็บที่ตั้งเองใช้ตามนั้น ไม่บังคับโดเมนหลัก', () => {
    const env = { WEB_URL: 'https://shop.example.com/' };
    assert.equal(resolveImageUrl('/uploads/welcome.png', env), 'https://shop.example.com/uploads/welcome.png');
    assert.equal(
        resolveImageUrl('https://cdn.example.com/banner.jpg', env),
        'https://cdn.example.com/banner.jpg'
    );
    assert.equal(
        resolveImageUrl('//cdn.example.com/banner.webp', env),
        'https://cdn.example.com/banner.webp'
    );
});

test('ไฟล์ SVG รุ่นเก่าเปลี่ยนเป็นรูปแจกฟรีที่ Discord แสดงได้', () => {
    assert.match(resolveImageUrl('/brand/meovv-cover.svg', {}), /^https:\/\/images\.pexels\.com\//);
    assert.match(resolveImageUrl('/brand/meovv-avatar.svg', {}), /34216550/);
    assert.match(resolveImageUrl('/banner/nebula.svg', {}), /^https:\/\/images\.pexels\.com\//);
    // SVG จากที่อื่นแปลงให้ไม่ได้ คืนค่าว่างให้ชั้นการ์ดใช้ปกแบรนด์แทนรูปพัง
    assert.equal(resolveImageUrl('https://example.com/art.svg', {}), null);
});

test('รูปว่างหรือใช้ไม่ได้คืนค่าว่าง ไม่เดาลิงก์มั่วให้การ์ด', () => {
    assert.equal(resolveImageUrl('', {}), null);
    assert.equal(resolveImageUrl('รูป Emdeb', {}), null);
    assert.equal(resolveImageUrl('/not-an-image.txt', {}), null);
    assert.equal(resolveImageUrl(null, {}), null);
});

test('รูปสำรองหัวแผงเป็นแบนเนอร์เมืองลอยฟ้า รูปย่อเล็กเป็นอิโมจิเคลื่อนไหว', () => {
    // GIF อิโมจิ 512 จุดภาพขยายเต็มแถบหัวแผงแล้วเบลอ ภาพใหญ่จึงเป็น
    // แบนเนอร์ 1200×400 จากทะเบียนภาพฟรี อิโมจิอยู่รูปย่อเล็กแทน
    assert.match(panelBannerUrl(), /32339581/);
    assert.match(panelBannerUrl(), /w=1200&h=400/);
    assert.equal(panelThumbnailUrl(), 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f431/512.gif');
    assert.equal(panelThumbnailUrl('shop'), 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f6d2/512.gif');
    const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.match(server, /app\.get\('\/banner\/:id\.png'/);
});

// อาการจริง: รูปหลายแผงโหลดไม่ขึ้น การ์ด SVG และไฟล์ที่ไม่มีอยู่จริง
test('รูปการ์ดรุ่นเก่าเปลี่ยนเป็นรูปแจกฟรีประจำใบ', () => {
    assert.match(resolveImageUrl('/cards/luma/luma_prao.svg', {}), /^https:\/\/images\.pexels\.com\//);
    assert.match(resolveImageUrl('/cards/luma/back.png', {}), /^https:\/\/images\.pexels\.com\//);
    assert.match(resolveImageUrl('/brand/ไม่มีไฟล์นี้จริง.png', {}), /^https:\/\/images\.pexels\.com\//);
    assert.equal(resolveImageUrl('/uploads/welcome.png', {}),
        'https://meovvverse.ai.studio/uploads/welcome.png');
});

// อาการจริงรุ่น 2.33.0: รูปหัวแผงกับรูปย่อโหลดไม่ได้เกือบทุกแผง
// เพราะชี้ไปไฟล์แบรนด์ไบนารีที่เว็บจริงตอบ 404 ส่วนรูปแจกฟรีใช้ได้
test('ลิงก์รูปแบรนด์รุ่นเก่าทุกแบบตกไปรูปแจกฟรี ไม่มีลิงก์ตายเหลือ', () => {
    for (const dead of [
        '/brand/meovv-cover.gif', '/brand/meovv-cover.png', '/brand/meovv-cover.svg',
        'https://meovvverse.ai.studio/brand/meovv-cover.gif',
        'https://ais-dev-example.asia-east1.run.app/brand/meovv-cover.gif'
    ]) {
        assert.match(resolveImageUrl(dead, {}), /^https:\/\/images\.pexels\.com\//, dead);
    }
    for (const dead of [
        '/brand/meovv-avatar.png', '/brand/meovv-avatar.svg',
        'https://meovvverse.ai.studio/brand/meovv-avatar.png'
    ]) {
        assert.match(resolveImageUrl(dead, {}), /34216550/, dead);
    }
    // แบนเนอร์มาสคอตเป็น SVG วาดสดไม่ได้ ต้องตกไปแบบสำรอง ไม่ใช่ลิงก์ 404
    assert.match(resolveImageUrl('/banner/home-mascot.svg', {}), /^https:\/\/images\.pexels\.com\//);
    assert.match(resolveImageUrl('/banner/shop-mascot.png', {}), /^https:\/\/images\.pexels\.com\//);
    assert.match(resolveImageUrl('/cards/luma/shop-banner.svg', {}), /2256259/);
    assert.match(resolveImageUrl('/cards/luma/ไม่มีการ์ดนี้.svg', {}), /^https:\/\/(images\.pexels\.com|thumb\.wikimedia\.org)\//);
    // รูปจากที่อื่นที่เป็นไฟล์ภาพจริงยังใช้ตามเดิม
    assert.equal(resolveImageUrl('https://cdn.example.com/frame.gif', {}),
        'https://cdn.example.com/frame.gif');
});
