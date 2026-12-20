import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { buildProofStats, collectProofStats, transparentPricing } from './proofStats.js';
import { createPublicShop } from './publicShop.js';

const NOW = Date.parse('2026-12-21T10:00:00+07:00');

test('buildProofStats นับเฉพาะออเดอร์จ่ายจริง ยอดจากเงินรับจริง', () => {
  const result = buildProofStats({
    orders: [
      { status: 'delivered', price: 149, paidAmount: 149 },
      { status: 'paid', price: 399, paidAmount: 200 }, // มัดจำ/ผ่อนจ่าย นับเงินรับจริง
      { status: 'pending_payment', price: 999, paidAmount: 0 },
      { status: 'delivered', price: 500, paidAmount: 500, refundedAt: '2026-12-20T00:00:00Z' },
      { status: 'cancelled', price: 100, paidAmount: 100 }
    ],
    guildCount: 3,
    shopCount: 2,
    reviews: [{ rating: 5 }, { rating: 4 }, { rating: 1, status: 'hidden' }, { rating: 9 }],
    products: [
      { id: 'a', availableCount: 2 },
      { id: 'b', unlimited: true },
      { id: 'c', availableCount: 0 },
      { id: 'd', items: ['KEY-1'] }
    ],
    now: NOW
  });
  assert.equal(result.stats.paidOrderCount.value, 2);
  assert.equal(result.stats.grossSalesThb.value, 349);
  assert.equal(result.stats.averageRating.value, 4.5);
  assert.equal(result.stats.reviewCount.value, 2);
  assert.equal(result.stats.configuredGuildCount.value, 3);
  assert.equal(result.stats.publicShopCount.value, 2);
  assert.equal(result.stats.sellableProductCount.value, 3);
  assert.ok(result.headline.every(s => s.show && s.value > 0));
  assert.equal(result.generatedAt, new Date(NOW).toISOString());
});

test('ตัวเลขศูนย์/null ถูกซ่อนจาก headline ไม่โชว์ศูนย์หลอก', () => {
  const result = buildProofStats({ orders: [], reviews: [], products: [], now: NOW });
  assert.equal(result.stats.paidOrderCount.value, 0);
  assert.equal(result.stats.paidOrderCount.show, false);
  assert.equal(result.stats.paidOrderCount.display, null);
  assert.equal(result.stats.averageRating.value, null);
  assert.equal(result.stats.averageRating.show, false);
  assert.deepEqual(result.headline, []);
  // มีบางตัวจริง บางตัวศูนย์ -> headline มีเฉพาะตัวจริง
  const partial = buildProofStats({ guildCount: 1, now: NOW });
  assert.deepEqual(partial.headline.map(s => s.key), ['configuredGuildCount']);
});

test('ราคาโปร่งใส Free ไม่ใช้บัตร Pro/Studio ต่อ 30 วัน ไม่มีค่าธรรมเนียมแอบแฝง', () => {
  const pricing = transparentPricing();
  const byId = Object.fromEntries(pricing.map(p => [p.id, p]));
  assert.equal(byId.free.priceThb, 0);
  assert.equal(byId.free.requiresCard, false);
  assert.match(byId.free.billingTh, /ไม่ต้องใช้บัตร/);
  assert.equal(byId.pro.priceThb, 149);
  assert.equal(byId.pro.durationDays, 30);
  assert.equal(byId.studio.priceThb, 399);
  assert.equal(byId.studio.durationDays, 30);
  for (const plan of pricing) {
    assert.equal(plan.hiddenFees, false);
    assert.equal(plan.autoRenew, false);
    assert.match(plan.hiddenFeesTh, /ไม่มีค่าธรรมเนียมแอบแฝง/);
  }
  assert.match(byId.pro.billingTh, /ไม่หักเงินอัตโนมัติ/);
});

test('collectProofStats อ่านจาก db จริงครบทุกตาราง', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE guild_settings (guild_id TEXT PRIMARY KEY, updated_at TEXT NOT NULL DEFAULT '');
    CREATE TABLE store_reviews (id INTEGER PRIMARY KEY, order_ref TEXT, author_name TEXT, product_title TEXT, rating INTEGER, comment TEXT, created_at TEXT, status TEXT DEFAULT 'visible');
    CREATE TABLE stock_products (id TEXT PRIMARY KEY, unlimited INTEGER DEFAULT 0, items_json TEXT DEFAULT '[]');
    CREATE TABLE web_orders (ref TEXT PRIMARY KEY, status TEXT, price REAL, paid_amount REAL, refunded_at TEXT DEFAULT '');
    INSERT INTO guild_settings VALUES ('111111111111111111', ''), ('222222222222222222', '');
    INSERT INTO store_reviews (order_ref, author_name, product_title, rating, comment, created_at, status) VALUES
      ('A', 'ก', 'x', 5, 'ดี', '', 'visible'), ('B', 'ข', 'x', 3, 'ok', '', 'visible'), ('C', 'ค', 'x', 1, 'ซ่อน', '', 'hidden');
    INSERT INTO stock_products VALUES ('p1', 0, '["KEY-SECRET"]'), ('p2', 1, '[]'), ('p3', 0, '[]');
    INSERT INTO web_orders VALUES ('O1', 'delivered', 149, 149, ''), ('O2', 'pending_payment', 999, 0, ''), ('O3', 'paid', 100, 100, '2026-12-20');
  `);
  const shop = createPublicShop(db);
  shop.upsertProfile({ slug: 'maew-shop', ownerDiscordId: '111111111111111111', displayName: 'ร้านแมว' });
  shop.upsertProfile({ slug: 'hidden-shop', ownerDiscordId: '222222222222222222', displayName: 'ร้านซ่อน', isPublic: false });

  const result = collectProofStats(db, { nowMs: NOW });
  assert.equal(result.stats.paidOrderCount.value, 1);
  assert.equal(result.stats.grossSalesThb.value, 149);
  assert.equal(result.stats.averageRating.value, 4);
  assert.equal(result.stats.configuredGuildCount.value, 2);
  assert.equal(result.stats.publicShopCount.value, 1);
  assert.equal(result.stats.sellableProductCount.value, 2);
  assert.deepEqual(result.sources, {
    orders: 'web_orders', guilds: 'guild_settings', shops: 'shop_profiles',
    reviews: 'store_reviews', products: 'stock_products'
  });
  assert.ok(!JSON.stringify(result).includes('KEY-SECRET'));
});

test('collectProofStats ตารางไม่มีไม่พัง และรับ orders จาก parent ได้', () => {
  const emptyDb = new DatabaseSync(':memory:');
  const empty = collectProofStats(emptyDb, { nowMs: NOW });
  assert.deepEqual(empty.headline, []);
  assert.equal(empty.sources.guilds, null);
  assert.equal(empty.sources.orders, null);

  const withOrders = collectProofStats(emptyDb, {
    orders: [{ status: 'paid', price: 99, paidAmount: 99 }],
    nowMs: NOW
  });
  assert.equal(withOrders.stats.paidOrderCount.value, 1);
  assert.equal(withOrders.sources.orders, 'provided');

  // ตารางรุ่นเก่าไม่มีคอลัมน์ status/refunded_at ก็อ่านได้
  const legacyDb = new DatabaseSync(':memory:');
  legacyDb.exec(`
    CREATE TABLE store_reviews (id INTEGER PRIMARY KEY, rating INTEGER);
    CREATE TABLE web_orders (ref TEXT PRIMARY KEY, status TEXT, price REAL, paid_amount REAL);
    INSERT INTO store_reviews (rating) VALUES (5);
    INSERT INTO web_orders VALUES ('O1', 'delivered', 50, 50);
  `);
  const legacy = collectProofStats(legacyDb, { nowMs: NOW });
  assert.equal(legacy.stats.averageRating.value, 5);
  assert.equal(legacy.stats.grossSalesThb.value, 50);
});
