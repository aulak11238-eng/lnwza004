// ใช้ไฟล์ SVG ที่มีอยู่ในโปรเจกต์แล้ว (public/banner และ public/cards/luma)
// แยกโทนสี พื้นผิว และไอคอนตามประเภทสินค้า เพื่อให้มองปุ๊บแยกออกทันทีว่าขายอะไร
const STUDIO_BY_ID: Record<string, string> = {
  nitro_promo_pack: '/banner/cosmos.svg',
  studio_card_set: '/cards/luma/luma_pink_sky.svg',
  server_pro_bundle: '/banner/grid.svg'
};

const BANNER_POOL = [
  '/banner/cosmos.svg',
  '/banner/aurora.svg',
  '/banner/grid.svg',
  '/cards/luma/aurora_pha.svg',
  '/cards/luma/bell_midnight.svg',
  '/cards/luma/port_storm.svg',
  '/cards/luma/drift_rain_pink.svg',
  '/cards/luma/luma_first_light.svg'
];

export type ProductVisualKind = 'key' | 'ai-starter' | 'ai-credit' | 'ai-chat' | 'ai-pro' | 'server' | 'card-set';

export interface ProductVisualMeta {
  kind: ProductVisualKind;
  shortLabel: string;
  backdropClass: string;
  iconBgClass: string;
  accentTextClass: string;
  ringClass: string;
  specTag: string;
}

function stableHash(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function bannerForProduct(productId: string, category?: string): string {
  const key = `${category || ''}:${productId}`;
  return BANNER_POOL[stableHash(key) % BANNER_POOL.length];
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
    const k = productId.toLowerCase();
    if (/card|studio|banner|การ์ด/.test(k)) return '/cards/luma/luma_pink_sky.svg';
    if (/ultra|flagship|pro\b|premium/.test(k)) return '/cards/luma/aurora_pha.svg';
    if (/starter|basic|trial/.test(k)) return '/cards/luma/luma_first_light.svg';
    if (/credit|token|quota/.test(k)) return '/cards/luma/bell_midnight.svg';
    if (category === 'service') return '/banner/grid.svg';
    return bannerForProduct(productId, category);
  }
  return category === 'service' ? '/banner/grid.svg' : '/banner/cosmos.svg';
}

export function getProductVisualMeta(product: {
  id?: string;
  title?: string;
  category?: string;
}): ProductVisualMeta {
  const key = `${product.id || ''} ${product.title || ''}`.toLowerCase();
  const cat = product.category || 'digital';

  if (cat === 'ai') {
    if (/ultra|flagship|premium|pro\b|โปร/.test(key)) {
      return {
        kind: 'ai-pro',
        shortLabel: 'AI ระดับโปร',
        backdropClass: 'from-[#2a0f2e] via-[#1b102c] to-[#0b0b12]',
        iconBgClass: 'bg-pink-500/20 border-pink-400/35 text-pink-200',
        accentTextClass: 'text-pink-300',
        ringClass: 'ring-pink-400/20',
        specTag: 'AI'
      };
    }
    if (/starter|basic|เริ่มต้น|ทดลอง/.test(key)) {
      return {
        kind: 'ai-starter',
        shortLabel: 'AI เริ่มต้น',
        backdropClass: 'from-[#0d2824] via-[#101c20] to-[#0b0b12]',
        iconBgClass: 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200',
        accentTextClass: 'text-emerald-300',
        ringClass: 'ring-emerald-400/20',
        specTag: 'AI'
      };
    }
    if (/quota|credit|token|เครดิต|โควตา/.test(key)) {
      return {
        kind: 'ai-credit',
        shortLabel: 'โควตา AI',
        backdropClass: 'from-[#1a183a] via-[#121226] to-[#0b0b12]',
        iconBgClass: 'bg-violet-500/20 border-violet-400/35 text-violet-200',
        accentTextClass: 'text-violet-300',
        ringClass: 'ring-violet-400/20',
        specTag: 'AI'
      };
    }
    return {
      kind: 'ai-chat',
      shortLabel: 'AI ตอบแชท',
      backdropClass: 'from-[#281533] via-[#161326] to-[#0b0b12]',
      iconBgClass: 'bg-fuchsia-500/20 border-fuchsia-400/35 text-fuchsia-200',
      accentTextClass: 'text-fuchsia-300',
      ringClass: 'ring-fuchsia-400/20',
      specTag: 'AI'
    };
  }

  if (cat === 'service' || /server|จัดเซิร์ฟ|ตั้งค่า/.test(key)) {
    return {
      kind: 'server',
      shortLabel: 'จัดเซิร์ฟ',
      backdropClass: 'from-[#112038] via-[#111827] to-[#0b0b12]',
      iconBgClass: 'bg-indigo-500/20 border-indigo-400/35 text-indigo-200',
      accentTextClass: 'text-indigo-300',
      ringClass: 'ring-indigo-400/20',
      specTag: 'Discord'
    };
  }

  if (/card|studio|banner|การ์ด|แบนเนอร์|ประกาศ/.test(key)) {
    return {
      kind: 'card-set',
      shortLabel: 'ชุดการ์ด',
      backdropClass: 'from-[#2c1d12] via-[#1b1414] to-[#0b0b12]',
      iconBgClass: 'bg-amber-500/20 border-amber-400/35 text-amber-200',
      accentTextClass: 'text-amber-300',
      ringClass: 'ring-amber-400/20',
      specTag: 'Studio'
    };
  }

  return {
    kind: 'key',
    shortLabel: 'คีย์ดิจิทัล',
    backdropClass: 'from-[#0d2433] via-[#101824] to-[#0b0b12]',
    iconBgClass: 'bg-sky-500/20 border-sky-400/35 text-sky-200',
    accentTextClass: 'text-sky-300',
    ringClass: 'ring-sky-400/20',
    specTag: 'Key'
  };
}

