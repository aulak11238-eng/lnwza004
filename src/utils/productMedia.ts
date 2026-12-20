// ภาพสินค้าใช้ SVG ใน public/banner ไฟล์ภาพไบนารีส่งขึ้น GitHub ไม่ได้ เคยหายบนเว็บจริงมาแล้ว
const packDigitalImg = '/banner/cosmos.svg';
const packCardsImg = '/banner/aurora.svg';
const packServerImg = '/banner/grid.svg';

const STUDIO_BY_ID: Record<string, string> = {
  nitro_promo_pack: packDigitalImg,
  studio_card_set: packCardsImg,
  server_pro_bundle: packServerImg
};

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
  if (category === 'service') {
    return packServerImg;
  }
  return packDigitalImg;
}
