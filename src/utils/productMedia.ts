// รูปสินค้าใช้ภาพแจกฟรีที่ตรวจสิทธิ์แล้วจากทะเบียนกลาง
// รูปเดิมที่ค้างในฐานข้อมูลแปลงเป็นภาพจริงชัด ๆ ไม่โชว์แบบจางหรือเบลอ
import { legacyFreeImageUrl, productImageUrl } from '../../lib/freeImages.js';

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

export function resolveProductImage(
  productId?: string,
  rawImage?: string,
  category?: string
): string {
  const raw = String(rawImage || '').trim();
  const legacy = legacyFreeImageUrl(raw, 1200, 675);
  if (legacy) return productId ? productImageUrl(productId, 1200, 675) : legacy;
  if (raw && (raw.startsWith('/uploads/') || /^https:\/\//i.test(raw))) return raw;
  if (productId) return productImageUrl(productId, 1200, 675);
  return productImageUrl(category === 'service' ? 'server_pro_bundle' : 'nitro_promo_pack', 1200, 675);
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

