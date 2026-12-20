import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  buildRobotsTxt,
  buildSitemap,
  createAnalytics,
  productJsonLd,
  resolvePublicBaseUrl,
  slugify
} from './analyticsOps.js';

test('funnel and cohort measure real events per channel without raw ids', () => {
  const analytics = createAnalytics(new DatabaseSync(':memory:'), { salt: 's' });
  const monday = '2026-12-14T03:00:00.000Z';
  const nextMonday = '2026-12-21T03:00:00.000Z';
  for (const actor of ['u1', 'u2', 'u3', 'u4']) {
    analytics.record({ channel: 'web', step: 'visit', actorId: actor, at: monday });
  }
  analytics.record({ channel: 'web', step: 'add_cart', actorId: 'u1', at: monday });
  analytics.record({ channel: 'web', step: 'add_cart', actorId: 'u2', at: monday });
  analytics.record({ channel: 'store', step: 'paid', actorId: 'u1', valueThb: 149, at: monday });
  analytics.record({ channel: 'ai', step: 'visit', actorId: 'u1', at: nextMonday });

  const summary = analytics.summary({});
  const visit = summary.funnel.steps.find(s => s.step === 'visit');
  const cart = summary.funnel.steps.find(s => s.step === 'add_cart');
  const paid = summary.funnel.steps.find(s => s.step === 'paid');
  assert.equal(visit.actors, 4);
  assert.equal(cart.actors, 2);
  assert.equal(paid.valueThb, 149);
  assert.equal(summary.byChannel.ai.steps.find(s => s.step === 'visit').actors, 1);
  assert.ok(!JSON.stringify(summary).includes('u1'));
  const cohort = summary.cohorts.find(c => c.actors === 4);
  assert.ok(cohort);
  assert.equal(cohort.retention.find(r => r.weekOffset === 1).actors, 1);
  assert.equal(analytics.record({ step: '' }).ok, false);
});

test('discovery assets: sitemap robots json-ld slug', () => {
  const sitemap = buildSitemap({
    products: [{ id: 'p1', title: 'แพ็ก AI & โปร' }],
    creators: [{ displayName: 'น้องแมว Creator' }]
  });
  assert.match(sitemap, /<urlset/);
  assert.match(sitemap, /meovvverse\.ai\.studio\/ai/);
  assert.match(sitemap, /\/store\//);
  assert.match(sitemap, /\/creator\//);
  assert.ok(!sitemap.includes('/admin'));
  const robots = buildRobotsTxt({});
  assert.match(robots, /Disallow: \/admin/);
  assert.match(robots, /Sitemap: https:\/\/meovvverse\.ai\.studio\/sitemap\.xml/);
  const ld = productJsonLd({ product: { id: 'p1', title: 'Pro', price: 149, availableCount: 3 } });
  assert.equal(ld['@type'], 'Product');
  assert.equal(ld.offers.priceCurrency, 'THB');
  assert.equal(ld.offers.price, '149.00');
  assert.equal(slugify('Hello World!'), 'hello-world');
});


test('โดเมนหลัก: run.app และ localhost ไม่หลุดเข้า sitemap robots JSON-LD', () => {
  const backend = 'https://meovvverse-879368777243.asia-east1.run.app';
  assert.equal(resolvePublicBaseUrl({ WEB_URL: backend }), 'https://meovvverse.ai.studio');
  assert.equal(resolvePublicBaseUrl({ PUBLIC_URL: 'https://shop.example.com/' }), 'https://shop.example.com');
  for (const text of [
    buildSitemap({ baseUrl: backend }),
    buildRobotsTxt({ baseUrl: backend }),
    JSON.stringify(productJsonLd({ baseUrl: backend, product: { id: 'p1', title: 'Pro', price: 149 } }))
  ]) {
    assert.ok(!text.includes('run.app'), text);
    assert.ok(text.includes('meovvverse.ai.studio'), text);
  }
});
