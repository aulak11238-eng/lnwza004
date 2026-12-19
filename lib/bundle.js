export const BUNDLE_MAX_DISCOUNT_THB = 250;

export function computeBundleDiscount(prices = []) {
  const cleanPrices = (Array.isArray(prices) ? prices : [])
    .map(p => Math.max(0, Number(p) || 0))
    .filter(p => p > 0);
  const itemCount = cleanPrices.length;
  const subtotal = Math.round(cleanPrices.reduce((s, p) => s + p, 0) * 100) / 100;

  let discountPercent = 0;
  if (itemCount >= 3) discountPercent = 12;
  else if (itemCount >= 2) discountPercent = 5;

  if (discountPercent === 0 || subtotal <= 1) {
    return { applied: false, code: '', discountPercent: 0, discountAmount: 0, finalPrice: subtotal };
  }

  const rawDiscount = Math.round(subtotal * (discountPercent / 100) * 100) / 100;
  const maxAllowed = Math.max(0, Math.round((subtotal - 1) * 100) / 100);
  const discountAmount = Math.min(maxAllowed, BUNDLE_MAX_DISCOUNT_THB, rawDiscount);
  const finalPrice = Math.max(1, Math.round((subtotal - discountAmount) * 100) / 100);

  return {
    applied: discountAmount > 0,
    code: discountPercent >= 12 ? 'BUNDLE12' : 'BUNDLE5',
    discountPercent,
    discountAmount,
    finalPrice
  };
}
