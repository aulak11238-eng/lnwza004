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

test('funnel ขายของแยกเว็บ/Discord ครบห้าขั้น ของจำลองแยกถัง กันนับซ้ำต่อใบ', () => {
  const analytics = createAnalytics(new DatabaseSync(':memory:'), { salt: 's' });
  const uid = '123456789012345678';
  analytics.record({ channel: 'web', step: 'view_product', actorId: uid, ref: 'plan_pro_30d' });
  analytics.record({ channel: 'web', step: 'add_cart', actorId: uid, ref: 'plan_pro_30d' });
  analytics.record({ channel: 'discord', step: 'view_product', actorId: uid });
  analytics.record({ channel: 'discord', step: 'add_cart', actorId: uid, ref: 'plan_pro_30d' });

  const webOrder = {
    ref: 'MV-WEB0000001', productId: 'plan_pro_30d', price: 149, paidAmount: 149,
    discordUserId: uid, status: 'delivered'
  };
  const discordOrder = {
    ref: 'MV-DIS0000001', productId: 'plan_pro_30d', price: 149, paidAmount: 149,
    discordUserId: uid, status: 'paid', note: 'discord-store-v2 guild:987654321098765432'
  };
  const simulatedOrder = {
    ref: 'TEST-SIM00001', productId: 'plan_pro_30d', price: 149, paidAmount: 149,
    discordUserId: uid, status: 'delivered', isTest: true
  };
  for (const step of ['order_created', 'paid', 'entitlement_granted']) {
    analytics.recordShopOrderStep(webOrder, step);
    analytics.recordShopOrderStep(discordOrder, step);
    analytics.recordShopOrderStep(simulatedOrder, step);
    // เรียกซ้ำจากอีกทาง/คิวหลังจ่าย ตัวเลขต้องไม่บวม
    assert.equal(analytics.recordShopOrderStep(webOrder, step).duplicate, true);
  }

  const funnel = analytics.shopFunnel({});
  const web = Object.fromEntries(funnel.real.web.steps.map(s => [s.step, s]));
  const discord = Object.fromEntries(funnel.real.discord.steps.map(s => [s.step, s]));
  for (const steps of [web, discord]) {
    assert.equal(steps.view_product.events, 1);
    assert.equal(steps.add_cart.events, 1);
    assert.equal(steps.order_created.events, 1);
    assert.equal(steps.paid.events, 1);
    assert.equal(steps.paid.valueThb, 149);
    assert.equal(steps.entitlement_granted.events, 1);
    assert.equal(steps.paid.conversionFromPrevPercent, 100);
  }
  // ใบจำลองไม่ปนยอดจริง อยู่ถังจำลองติดป้ายชัด
  const simWeb = Object.fromEntries(
    funnel.simulated.channels.web.steps.map(s => [s.step, s]));
  assert.equal(simWeb.paid.events, 1);
  assert.match(funnel.simulated.labelTh, /จำลอง/);
  assert.equal(analytics.summary({}).funnel.steps.find(s => s.step === 'paid').valueThb, 298);
  // ไม่เก็บรหัสผู้ใช้แบบอ่านได้ในผลสรุป
  assert.ok(!JSON.stringify(funnel).includes(uid));
});


test('ใส่ตะกร้าโดยไม่เปิดรายละเอียด ตัวเลขดูสินค้าไม่น้อยกว่าใส่ตะกร้า', () => {
  const analytics = createAnalytics(new DatabaseSync(':memory:'), { salt: 's' });
  analytics.recordShopJourneyStep({
    channel: 'web', step: 'add_cart', actorId: 'buyer-1', ref: 'plan_pro_250k'
  });
  analytics.recordShopJourneyStep({
    channel: 'web', step: 'add_cart', actorId: 'buyer-2', ref: 'plan_pro_250k'
  });
  // เหตุการณ์เก่าที่ขั้นก่อนหาย ตัวเลขที่โชว์ก็ไม่ย้อนขั้น
  analytics.record({ channel: 'discord', step: 'add_cart', actorId: 'buyer-3', ref: 'x' });
  const funnel = analytics.shopFunnel({});
  const web = Object.fromEntries(funnel.real.web.steps.map(s => [s.step, s]));
  assert.equal(web.add_cart.events, 2);
  assert.equal(web.view_product.events, 2);
  assert.ok(web.view_product.events >= web.add_cart.events);
  const discord = Object.fromEntries(funnel.real.discord.steps.map(s => [s.step, s]));
  assert.equal(discord.add_cart.rawEvents, 1);
  assert.equal(discord.view_product.rawEvents, 0);
  assert.equal(discord.view_product.events, 1);
  for (const channel of [funnel.real.web, funnel.real.discord]) {
    const events = channel.steps.map(s => s.events);
    assert.deepEqual(events, [...events].sort((a, b) => b - a));
  }
});
