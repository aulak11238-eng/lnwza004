export function createRateLimiter({ windowMs = 60_000, max = 20, message = 'ส่งคำขอถี่เกินไป กรุณารอสักครู่' } = {}) {
  const buckets = new Map();

  setInterval(() => {
    const now = Date.now();
    for (const [key, entries] of buckets.entries()) {
      const fresh = entries.filter(t => now - t < windowMs);
      if (fresh.length) buckets.set(key, fresh);
      else buckets.delete(key);
    }
  }, Math.max(30_000, windowMs)).unref();

  return (req, res, next) => {
    const key = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const now = Date.now();
    const list = (buckets.get(key) || []).filter(t => now - t < windowMs);
    if (list.length >= max) {
      return res.status(429).json({ ok: false, error: message });
    }
    list.push(now);
    buckets.set(key, list);
    next();
  };
}
