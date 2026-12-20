export interface SavedRecentOrder {
  ref: string;
  receiptSecret: string;
  title: string;
  price: number;
  createdAt: string;
}

const RECENT_ORDERS_KEY = 'meovv_recent_orders_v1';

export function loadRecentOrderRefs(): SavedRecentOrder[] {
  try {
    const raw = localStorage.getItem(RECENT_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(x => x && typeof x.ref === 'string' && x.ref.trim())
      .slice(0, 15);
  } catch {
    return [];
  }
}

export function saveRecentOrderRef(entry: SavedRecentOrder): SavedRecentOrder[] {
  if (!entry?.ref) return loadRecentOrderRefs();
  const list = loadRecentOrderRefs().filter(x => x.ref !== entry.ref);
  const next = [
    {
      ref: entry.ref,
      receiptSecret: String(entry.receiptSecret || ''),
      title: String(entry.title || 'คำสั่งซื้อ').slice(0, 100),
      price: Number(entry.price || 0),
      createdAt: entry.createdAt || new Date().toISOString()
    },
    ...list
  ].slice(0, 15);
  try {
    localStorage.setItem(RECENT_ORDERS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function removeRecentOrderRef(ref: string): SavedRecentOrder[] {
  const next = loadRecentOrderRefs().filter(x => x.ref !== ref);
  try {
    localStorage.setItem(RECENT_ORDERS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function clearRecentOrderRefs(): void {
  try {
    localStorage.removeItem(RECENT_ORDERS_KEY);
  } catch {}
}
