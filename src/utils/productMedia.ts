// ภาพสินค้าใช้ SVG ใน public/banner ไฟล์ภาพไบนารีส่งขึ้น GitHub ไม่ได้ เคยหายบนเว็บจริงมาแล้ว
// สินค้าที่ไม่มีรูปของตัวเองต้องไม่ใช้ภาพเดียวกันหมด เลือกจากคลังภาพตามรหัสสินค้า
// แบบคงที่ สินค้าตัวเดิมได้ภาพเดิมทุกครั้ง แต่สินค้าคนละตัวภาพต่างกัน
const BANNER_POOL = [
  '/banner/cosmos.svg',
  '/banner/aurora.svg',
  '/banner/grid.svg',
  '/banner/nebula.svg',
  '/banner/glow.svg',
  '/banner/paw.svg'
];

const STUDIO_BY_ID: Record<string, string> = {
  nitro_promo_pack: '/banner/cosmos.svg',
  studio_card_set: '/banner/aurora.svg',
  server_pro_bundle: '/banner/grid.svg'
};

function bannerForProduct(productId: string, category?: string): string {
  let hash = 0;
  const key = `${category || ''}:${productId}`;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return BANNER_POOL[hash % BANNER_POOL.length];
}

export function resolveProductImage(
  productId?: string,
  rawImage?: string,
  category?: string
): string {
  if (rawImage && !rawImage.startsWith('/banner/')) {
    return rawImage;
  }
  if (productId && STUDIO_BY_ID[productId]) {
    return STUDIO_BY_ID[productId];
  }
  if (productId) {
    return bannerForProduct(productId, category);
  }
  return category === 'service' ? '/banner/grid.svg' : '/banner/cosmos.svg';
}
