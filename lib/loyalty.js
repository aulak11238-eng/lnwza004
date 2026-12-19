export const LOYALTY_TIERS = [
  { id: 'member', label: 'สมาชิกทั่วไป', minSpend: 0, discountPercent: 0 },
  { id: 'silver', label: 'Silver VIP', minSpend: 300, discountPercent: 3 },
  { id: 'gold', label: 'Gold VIP', minSpend: 1000, discountPercent: 5 },
  { id: 'diamond', label: 'Diamond VIP', minSpend: 3000, discountPercent: 8 }
];

export function computeLoyaltyProfile(rawSpent) {
  const totalSpent = Math.max(0, Math.round((Number(rawSpent) || 0) * 100) / 100);
  let activeIdx = 0;
  for (let i = LOYALTY_TIERS.length - 1; i >= 0; i--) {
    if (totalSpent >= LOYALTY_TIERS[i].minSpend) {
      activeIdx = i;
      break;
    }
  }
  const current = LOYALTY_TIERS[activeIdx];
  const next = LOYALTY_TIERS[activeIdx + 1] || null;
  const remainingToNext = next ? Math.max(0, Math.round((next.minSpend - totalSpent) * 100) / 100) : 0;
  const span = next ? next.minSpend - current.minSpend : 1;
  const progressPercent = next
    ? Math.min(100, Math.max(0, Math.round(((totalSpent - current.minSpend) / span) * 100)))
    : 100;

  return {
    tier: current.id,
    label: current.label,
    discountPercent: current.discountPercent,
    totalSpent,
    nextTier: next ? next.label : null,
    nextThreshold: next ? next.minSpend : null,
    remainingToNext,
    progressPercent
  };
}

export function computeLoyaltyDiscount(price, totalSpent) {
  const originalPrice = Math.max(0, Math.round((Number(price) || 0) * 100) / 100);
  const profile = computeLoyaltyProfile(totalSpent);
  if (originalPrice <= 0 || profile.discountPercent <= 0) {
    return {
      applied: false,
      profile,
      code: '',
      discountAmount: 0,
      finalPrice: originalPrice
    };
  }
  let discountAmount = Math.round(((originalPrice * profile.discountPercent) / 100) * 100) / 100;
  const maxAllowed = originalPrice > 1 ? Math.round((originalPrice - 1) * 100) / 100 : originalPrice;
  if (discountAmount > maxAllowed) discountAmount = maxAllowed;
  const finalPrice = Math.max(0, Math.round((originalPrice - discountAmount) * 100) / 100);
  return {
    applied: discountAmount > 0,
    profile,
    code: `VIP_${profile.tier.toUpperCase()}`,
    discountAmount,
    finalPrice
  };
}

export function parseBulkStockItems(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .flatMap(line => {
      const trimmed = line.trim();
      if (!trimmed) return [];
      // Support simple CSV first-column or comma-separated keys when no spaces exist
      if (trimmed.includes(',') && !trimmed.includes('://')) {
        return trimmed
          .split(',')
          .map(part => part.trim().replace(/^["']|["']$/g, ''))
          .filter(Boolean);
      }
      return [trimmed.replace(/^["']|["']$/g, '')];
    })
    .filter(Boolean);

  const seen = new Set();
  const unique = [];
  for (const item of lines) {
    if (!seen.has(item)) {
      seen.add(item);
      unique.push(item);
    }
  }
  return unique;
}
