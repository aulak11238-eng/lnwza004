import packDigitalImg from '../assets/images/store_pack_digital_1797427962507.jpg';
import packCardsImg from '../assets/images/store_pack_cards_1797427961347.jpg';
import packServerImg from '../assets/images/store_pack_server_1797427962034.jpg';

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
