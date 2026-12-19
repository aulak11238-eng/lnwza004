export interface BundleTier {
  minItems: number;
  discountPercent: number;
  label: string;
}

export const BUNDLE_TIERS: BundleTier[] = [
  { minItems: 2, discountPercent: 5, label: 'ลด 5%' },
  { minItems: 3, discountPercent: 12, label: 'ลด 12%' }
];

export const BUNDLE_MAX_DISCOUNT_THB = 250;

export interface BundleSummary {
  itemCount: number;
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  finalTotal: number;
  nextTierHint: string;
  progressPercent: number;
}

export function computeBundleSummary(prices: number[]): BundleSummary {
  const cleanPrices = prices.map(p => Math.max(0, Number(p) || 0)).filter(p => p > 0);
  const itemCount = cleanPrices.length;
  const subtotal = Math.round(cleanPrices.reduce((s, p) => s + p, 0) * 100) / 100;

  let discountPercent = 0;
  for (const tier of BUNDLE_TIERS) {
    if (itemCount >= tier.minItems) discountPercent = tier.discountPercent;
  }

  const rawDiscount = Math.round(subtotal * (discountPercent / 100) * 100) / 100;
  const discountAmount = Math.min(subtotal, BUNDLE_MAX_DISCOUNT_THB, rawDiscount);
  const finalTotal = Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100);

  let nextTierHint = 'เลือกครบ 3 ชิ้น ลด 12%';
  if (itemCount === 0) nextTierHint = 'เลือก 2 ชิ้นขึ้นไปเพื่อรับส่วนลดเซ็ตอัตโนมัติ';
  else if (itemCount === 1) nextTierHint = 'เพิ่มอีก 1 ชิ้น ลดเพิ่มเป็น 5%';
  else if (itemCount === 2) nextTierHint = 'เพิ่มอีก 1 ชิ้น ลดเพิ่มเป็น 12%';
  else nextTierHint = `ได้ส่วนลดเซ็ต ${discountPercent}% แล้ว (สูงสุด ฿${BUNDLE_MAX_DISCOUNT_THB})`;

  const progressPercent = Math.min(100, Math.round((itemCount / 3) * 100));

  return {
    itemCount,
    subtotal,
    discountPercent,
    discountAmount,
    finalTotal,
    nextTierHint,
    progressPercent
  };
}
