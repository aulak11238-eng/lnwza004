// แยกให้ชัดว่าลิงก์ไหนเป็นหน้าเว็บจริง ลิงก์ไหนตาย
// เดิมทุกเส้นทางที่ไม่มีอยู่ตอบ 200 เป็นหน้าร้านหมด ลิงก์เสียเลยดูเหมือนใช้ได้
// และฝั่งเว็บที่เรียก API ผิดเส้นจะได้ HTML กลับไปแทน JSON

const CLIENT_PAGES = new Set([
  '/',
  '/store',
  '/ai',
  '/builder',
  '/studio',
  '/bot',
  '/invite',
  '/admin',
  '/status',
  '/activity'
]);

export function isKnownClientPath(pathname, seoSlugs = []) {
  let clean = String(pathname || '/').replace(/\/+$/, '') || '/';
  // ชื่อร้านภาษาไทยมาถึงเซิร์ฟเวอร์แบบเข้ารหัส %XX (req.path ไม่ถอดให้)
  // ถอดก่อนเทียบ ไม่งั้นลิงก์ร้านชื่อไทยทุกอันกลายเป็น 404
  try { clean = decodeURIComponent(clean); } catch { /* รหัสเสีย ใช้ค่าเดิมเทียบต่อ */ }
  if (CLIENT_PAGES.has(clean)) return true;
  // ลิงก์สินค้าใน sitemap: /store/<ชื่อสินค้า>-<รหัสสินค้า>
  if (/^\/store\/[^/]+$/.test(clean)) return true;
  // ร้านประจำเซิร์ฟเวอร์กับหน้าร้านสาธารณะ
  if (/^\/s\/\d{15,22}$/.test(clean)) return true;
  if (/^\/shop\/[a-z0-9\u0E00-\u0E7F][a-z0-9\u0E00-\u0E7F-]{1,63}$/i.test(clean)) return true;
  return seoSlugs.some(slug => clean === `/${slug}`);
}

// คนพิมพ์ลิงก์เองมักพลาดตัวพิมพ์ใหญ่หรือสแลชซ้ำ เช่น /STORE หรือ //ai
// ถ้าแปลงเป็นตัวเล็กแล้วเป็นหน้าจริง ให้พาไปหน้านั้นแทนการตอบ 404
// เส้นที่ไม่มีอยู่จริงคืน null เหมือนเดิม ไม่เดาให้
export function canonicalRedirectPath(pathname, seoSlugs = []) {
  const raw = String(pathname || '/');
  const squashed = raw.replace(/\/{2,}/g, '/');
  const lowered = squashed.toLowerCase().replace(/\/+$/, '') || '/';
  if (lowered === raw) return null;
  // ชื่อสินค้า ชื่อร้าน และไอดีเซิร์ฟเวอร์มีตัวพิมพ์ของตัวเอง ห้ามแตะ
  // แปลงเฉพาะหน้าที่ชื่อเป็นคำอังกฤษล้วนกับหน้า SEO
  if (CLIENT_PAGES.has(lowered) || seoSlugs.some(slug => lowered === `/${slug}`)) {
    return lowered;
  }
  return null;
}

// คืน 'api' (ตอบ JSON 404), 'file' (ไฟล์ไม่มีอยู่ ตอบ 404 เปล่า),
// 'page' (หน้าเว็บจริง เสิร์ฟตัวแอป) หรือ 'missing' (หน้าไม่มีอยู่ ตอบหน้า 404)
export function classifyFallbackPath(pathname, seoSlugs = []) {
  const clean = String(pathname || '/');
  if (clean === '/api' || clean.startsWith('/api/')) return 'api';
  if (isKnownClientPath(clean, seoSlugs)) return 'page';
  const last = clean.split('/').pop() || '';
  if (/\.[a-z0-9]{1,16}$/i.test(last)) return 'file';
  return 'missing';
}

export function renderNotFoundHtml(pathname = '') {
  const shown = String(pathname || '').replace(/[<>&"']/g, '').slice(0, 120);
  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>ไม่พบหน้านี้ | meovv</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0c0a0f; color: #f4f4f5; font-family: system-ui, sans-serif; }
  main { max-width: 26rem; padding: 2rem 1.5rem; text-align: center; }
  h1 { font-size: 1.4rem; margin: 0 0 .5rem; }
  p { color: #a1a1aa; line-height: 1.7; margin: 0 0 1.25rem; word-break: break-all; }
  a { display: inline-block; margin: 0 .25rem; padding: .55rem 1.1rem; border-radius: 999px; border: 1px solid rgba(255,255,255,.2); color: #fff; text-decoration: none; font-weight: 600; }
</style>
</head>
<body>
<main>
  <h1>ไม่พบหน้านี้</h1>
  <p>ลิงก์ ${shown ? `<b>${shown}</b> ` : ''}ไม่มีอยู่หรือถูกย้ายไปแล้ว ลองกลับไปหน้าร้านหรือหน้าแรกดูนะ</p>
  <a href="/store">ไปหน้าร้าน</a>
  <a href="/">หน้าแรก</a>
</main>
</body>
</html>`;
}
