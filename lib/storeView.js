// ตัวช่วยเล็ก ๆ ของหน้าร้าน แยกไว้ให้เทสต์ได้โดยไม่ต้องเปิดหน้าเว็บ

// /api/store/reviews ส่งตัวเลขไว้ใต้ stats ไม่ใช่ชั้นบนสุด
// เดิมหน้าร้านอ่านชั้นบนสุด คะแนนรีวิวเลยเป็นศูนย์ตลอดแม้มีรีวิวจริง
export function parseReviewStats(data) {
  const stats = data?.stats && typeof data.stats === 'object' ? data.stats : data || {};
  const totalReviews = Math.max(0, Math.floor(Number(stats.totalReviews) || 0));
  const rawAverage = Number(stats.averageRating);
  const averageRating = totalReviews > 0 && Number.isFinite(rawAverage)
    ? Math.round(rawAverage * 10) / 10
    : 0;
  return { totalReviews, averageRating };
}

// ลิงก์สินค้าจาก sitemap เป็น /store/<ชื่อสินค้า>-<รหัสสินค้า>
// หาสินค้าที่รหัสตรงท้ายลิงก์ เพื่อเปิดรายละเอียดตัวนั้นให้เลย
export function productFromStorePath(pathname, products = []) {
  const clean = String(pathname || '').replace(/\/+$/, '');
  const match = clean.match(/^\/store\/(.+)$/);
  if (!match) return null;
  let slug = match[1];
  try {
    slug = decodeURIComponent(slug);
  } catch {
    // ลิงก์เข้ารหัสพัง ใช้ค่าดิบเทียบต่อ
  }
  const list = Array.isArray(products) ? products : [];
  return list.find(p => p && String(p.id) && (slug === String(p.id) || slug.endsWith(`-${p.id}`))) || null;
}
