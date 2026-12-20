// Analytics + discovery (round 5 P0).
//
// Features were many but unmeasured: no funnel, no cohort, no way to know
// which channel (web/bot/AI/game/store) actually converts. This module
// records privacy-safe events (hashed actor, no raw Discord ID in public
// output), computes funnel + weekly cohort retention per channel, and
// builds SEO discovery assets (sitemap, robots, JSON-LD, share slugs)
// so public shop/creator/product pages can be found on Google.
import crypto from 'node:crypto';

export const ANALYTICS_CHANNELS = Object.freeze(['web', 'bot', 'ai', 'game', 'store']);
export const FUNNEL_STEPS = Object.freeze([
  'visit', 'view_product', 'add_cart', 'checkout_start', 'paid', 'delivered', 'repeat_purchase'
]);

function clean(v, max = 120) {
  return String(v ?? '').trim().slice(0, max);
}
export function hashActor(actorId, salt = '') {
  const id = clean(actorId, 80);
  if (!id) return 'anon';
  return crypto.createHash('sha256').update(`${salt}|${id}`).digest('hex').slice(0, 24);
}

export function createAnalytics(db, { now = Date.now, salt = '' } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createAnalytics ต้องได้รับ db (node:sqlite)');
  db.exec(`
    CREATE TABLE IF NOT EXISTS analytics_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel TEXT NOT NULL,
      step TEXT NOT NULL,
      actor_hash TEXT NOT NULL,
      ref TEXT NOT NULL DEFAULT '',
      value_satang INTEGER NOT NULL DEFAULT 0,
      at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_analytics_channel_step
      ON analytics_events(channel, step, at);
    CREATE INDEX IF NOT EXISTS idx_analytics_actor ON analytics_events(actor_hash, at);
  `);
  const iso = ms => new Date(ms).toISOString();

  function record({ channel = 'web', step = '', actorId = '', ref = '', valueThb = 0, at = '' } = {}) {
    const ch = ANALYTICS_CHANNELS.includes(channel) ? channel : 'web';
    const st = clean(step, 60);
    if (!st) return { ok: false, code: 'step_required', reasonTh: 'ต้องระบุขั้นเหตุการณ์' };
    const atIso = at && Number.isFinite(Date.parse(at)) ? new Date(Date.parse(at)).toISOString() : iso(now());
    db.prepare(`INSERT INTO analytics_events (channel, step, actor_hash, ref, value_satang, at)
      VALUES (?, ?, ?, ?, ?, ?)`)
      .run(ch, st, hashActor(actorId, salt), clean(ref, 80),
        Math.round((Number(valueThb) || 0) * 100), atIso);
    return { ok: true, channel: ch, step: st };
  }

  function funnel({ channel = '', sinceMs = 0 } = {}) {
    const rows = channel
      ? db.prepare('SELECT step, COUNT(*) AS events, COUNT(DISTINCT actor_hash) AS actors, SUM(value_satang) AS value_satang FROM analytics_events WHERE channel = ? AND at >= ? GROUP BY step')
        .all(channel, iso(sinceMs))
      : db.prepare('SELECT step, COUNT(*) AS events, COUNT(DISTINCT actor_hash) AS actors, SUM(value_satang) AS value_satang FROM analytics_events WHERE at >= ? GROUP BY step')
        .all(iso(sinceMs));
    const byStep = new Map(rows.map(r => [r.step, r]));
    let prevActors = null;
    const steps = FUNNEL_STEPS.map(step => {
      const row = byStep.get(step);
      const actors = Number(row?.actors || 0);
      const conversionFromPrev = prevActors === null || prevActors === 0
        ? null
        : Math.round((actors / prevActors) * 1000) / 10;
      prevActors = actors;
      return {
        step,
        events: Number(row?.events || 0),
        actors,
        valueThb: Number(row?.value_satang || 0) / 100,
        conversionFromPrevPercent: conversionFromPrev
      };
    });
    const extraSteps = rows
      .filter(r => !FUNNEL_STEPS.includes(r.step))
      .map(r => ({ step: r.step, events: r.events, actors: r.actors, valueThb: r.value_satang / 100 }));
    return { channel: channel || 'all', steps, extraSteps };
  }

  function funnelByChannel({ sinceMs = 0 } = {}) {
    return Object.fromEntries(ANALYTICS_CHANNELS.map(ch => [ch, funnel({ channel: ch, sinceMs })]));
  }

  /** Cohort รายสัปดาห์: ผู้ใช้ที่เห็นครั้งแรกสัปดาห์นั้น กลับมาในสัปดาห์ถัดไปกี่ % */
  function cohorts({ weeks = 8 } = {}) {
    const rows = db.prepare('SELECT actor_hash, MIN(at) AS first_at FROM analytics_events GROUP BY actor_hash').all();
    const all = db.prepare('SELECT actor_hash, at FROM analytics_events').all();
    const weekKey = ms => {
      const d = new Date(ms);
      const monday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
        - ((d.getUTCDay() + 6) % 7) * 86_400_000;
      return new Date(monday).toISOString().slice(0, 10);
    };
    const firstWeek = new Map(rows.map(r => [r.actor_hash, weekKey(Date.parse(r.first_at))]));
    const activeByActorWeek = new Set(all.map(r => `${r.actor_hash}|${weekKey(Date.parse(r.at))}`));
    const cohortMap = new Map();
    for (const [actor, wk] of firstWeek) {
      if (!cohortMap.has(wk)) cohortMap.set(wk, []);
      cohortMap.get(wk).push(actor);
    }
    return [...cohortMap.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, Math.max(1, Math.min(26, weeks)))
      .map(([week, actors]) => {
        const retention = [0, 1, 2, 4].map(offset => {
          const target = new Date(Date.parse(week) + offset * 7 * 86_400_000).toISOString().slice(0, 10);
          const back = actors.filter(a => activeByActorWeek.has(`${a}|${target}`)).length;
          return {
            weekOffset: offset,
            actors: back,
            percent: actors.length ? Math.round((back / actors.length) * 1000) / 10 : 0
          };
        });
        return { cohortWeek: week, actors: actors.length, retention };
      });
  }

  function summary({ sinceMs = 0 } = {}) {
    const total = db.prepare('SELECT COUNT(*) AS events, COUNT(DISTINCT actor_hash) AS actors FROM analytics_events WHERE at >= ?')
      .get(iso(sinceMs));
    return {
      events: Number(total?.events || 0),
      actors: Number(total?.actors || 0),
      funnel: funnel({ sinceMs }),
      byChannel: funnelByChannel({ sinceMs }),
      cohorts: cohorts({}),
      noteTh: 'ตัวเลขจากเหตุการณ์จริงในระบบ ผู้ใช้แสดงแบบ hash ไม่เปิด Discord ID'
    };
  }

  return { record, funnel, funnelByChannel, cohorts, summary };
}

// --- Discovery: sitemap / robots / JSON-LD / slug แชร์ได้ ---
export const PUBLIC_BASE_URL = 'https://meovvverse.ai.studio';

// ลิงก์ที่ Google และลูกค้าเห็นต้องเป็นโดเมนหลักเสมอ
// APP_URL บนเครื่องจริงเป็นโดเมนหลังบ้าน run.app เอามาใส่ sitemap ไม่ได้
export function resolvePublicBaseUrl(env = process.env) {
  for (const key of ['PUBLIC_URL', 'SITE_URL', 'WEB_URL']) {
    const value = String(env?.[key] || '').trim().replace(/\/+$/, '');
    if (!/^https:\/\/[^\s/]+$/i.test(value)) continue;
    const host = value.replace(/^https:\/\//i, '').toLowerCase();
    if (host.endsWith('.run.app') || host === 'localhost' || host.startsWith('localhost:')) continue;
    return value;
  }
  return PUBLIC_BASE_URL;
}

function publicBase(baseUrl) {
  return resolvePublicBaseUrl({ PUBLIC_URL: baseUrl });
}

export function slugify(text, fallback = 'item') {
  const slug = String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ก-๙]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return slug || fallback;
}

function xmlEscape(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export function buildSitemap({ baseUrl = PUBLIC_BASE_URL, products = [], creators = [], nowMs = Date.now() } = {}) {
  const base = publicBase(baseUrl);
  const lastmod = new Date(nowMs).toISOString().slice(0, 10);
  const urls = [
    { loc: `${base}/`, priority: '1.0' },
    { loc: `${base}/store`, priority: '0.9' },
    { loc: `${base}/ai`, priority: '0.9' },
    { loc: `${base}/builder`, priority: '0.8' },
    { loc: `${base}/status`, priority: '0.5' },
    ...(Array.isArray(products) ? products : []).slice(0, 500).map(p => ({
      loc: `${base}/store/${encodeURIComponent(slugify(p.title || p.name, 'product'))}-${encodeURIComponent(String(p.id || p.productId || ''))}`,
      priority: '0.7'
    })),
    ...(Array.isArray(creators) ? creators : []).slice(0, 500).map(c => ({
      loc: `${base}/creator/${encodeURIComponent(slugify(c.displayName || c.name, 'creator'))}`,
      priority: '0.6'
    }))
  ];
  const body = urls.map(u =>
    `  <url><loc>${xmlEscape(u.loc)}</loc><lastmod>${lastmod}</lastmod><priority>${u.priority}</priority></url>`
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export function buildRobotsTxt({ baseUrl = PUBLIC_BASE_URL } = {}) {
  const base = publicBase(baseUrl);
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /auth/',
    `Sitemap: ${base}/sitemap.xml`,
    ''
  ].join('\n');
}

export function productJsonLd({ baseUrl = PUBLIC_BASE_URL, product = {} } = {}) {
  const base = publicBase(baseUrl);
  const price = Number(product.price) || 0;
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: clean(product.title || product.name, 160),
    description: clean(product.description || '', 500),
    url: `${base}/store/${slugify(product.title || product.name, 'product')}-${String(product.id || product.productId || '')}`,
    offers: {
      '@type': 'Offer',
      priceCurrency: 'THB',
      price: price.toFixed(2),
      availability: product.available === false || Number(product.availableCount) === 0
        ? 'https://schema.org/OutOfStock'
        : 'https://schema.org/InStock'
    }
  };
}

export function creatorJsonLd({ baseUrl = PUBLIC_BASE_URL, creator = {} } = {}) {
  const base = publicBase(baseUrl);
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: clean(creator.displayName || creator.name, 120),
    url: `${base}/creator/${slugify(creator.displayName || creator.name, 'creator')}`,
    description: clean(creator.bio || 'ครีเอเตอร์บน meovvverse', 500)
  };
}
