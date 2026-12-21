import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  buildAffiliateShopLink,
  buildPublicShopPage,
  createPublicShop,
  normalizeSlug,
  parseAffiliateRef,
  shopSharePath,
  validateAffiliatePurchase,
  validateSlug,
  groupProductsByCategory,
  categoryLabelTh,
  staticCacheControlForPath
} from './publicShop.js';

const OWNER = '111111111111111111';
const OTHER = '222222222222222222';
const BUYER = '333333333333333333';
const NOW = Date.parse('2026-12-21T10:00:00+07:00');

function freshShop() {
  return createPublicShop(new DatabaseSync(':memory:'));
}

test('validateSlug รับไทย/อังกฤษ ปฏิเสธสัญลักษณ์ คำสงวน และตัวเลขล้วน', () => {
  assert.equal(validateSlug('maew-shop').ok, true);
  assert.equal(validateSlug('ร้านแมวอ้วน').ok, true);
  assert.equal(validateSlug('ร้าน-แมว-2').ok, true);
  assert.equal(validateSlug('MaewShop').slug, 'maewshop');
  assert.equal(validateSlug('ab').ok, false);
  assert.equal(validateSlug('ร้าน แมว').ok, false);
  assert.equal(validateSlug('shop/../admin').ok, false);
  assert.equal(validateSlug('-maew-').ok, false);
  assert.equal(validateSlug('maew--shop').ok, false);
  assert.equal(validateSlug('admin').code, 'slug_reserved');
  assert.equal(validateSlug('12345').code, 'slug_numeric');
  assert.equal(validateSlug('ก'.repeat(41)).ok, false);
  assert.equal(normalizeSlug(' ร้าน แมว_อ้วน!! '), 'ร้าน-แมว-อ้วน');
  assert.equal(shopSharePath('ร้านแมว'), `/shop/${encodeURIComponent('ร้านแมว')}`);
  assert.equal(shopSharePath('admin'), '');
});

test('upsert/get/list โปรไฟล์ร้าน slug ซ้ำข้ามเจ้าของไม่ได้', () => {
  const shop = freshShop();
  const created = shop.upsertProfile({
    slug: 'maew-shop', ownerDiscordId: OWNER, displayName: 'ร้านแมว',
    tagline: 'ของทำมือ', avatarUrl: 'javascript:alert(1)', accentColor: 'red'
  }, { nowMs: NOW });
  assert.equal(created.slug, 'maew-shop');
  assert.equal(created.avatarUrl, ''); // URL ไม่ปลอดภัยถูกตัด
  assert.equal(created.accentColor, '#e12d84'); // สีไม่ถูกต้องใช้ค่าเริ่มต้น
  assert.equal(created.isPublic, true);

  const updated = shop.upsertProfile({
    slug: 'maew-shop', ownerDiscordId: OWNER, displayName: 'ร้านแมวอ้วน'
  }, { nowMs: NOW + 1000 });
  assert.equal(updated.displayName, 'ร้านแมวอ้วน');
  assert.equal(updated.createdAt, created.createdAt);

  assert.throws(
    () => shop.upsertProfile({ slug: 'maew-shop', ownerDiscordId: OTHER, displayName: 'ร้านปลอม' }),
    err => err.code === 'slug_taken'
  );
  assert.equal(shop.isSlugAvailable('maew-shop', OTHER).available, false);
  assert.equal(shop.isSlugAvailable('maew-shop', OWNER).available, true);
  assert.equal(shop.isSlugAvailable('new-shop').available, true);
  assert.equal(shop.getByOwner(OWNER).slug, 'maew-shop');
  assert.equal(shop.getProfile('ไม่มีร้านนี้'), null);

  shop.upsertProfile({ slug: 'hidden-shop', ownerDiscordId: OTHER, displayName: 'ร้านซ่อน', isPublic: false });
  assert.deepEqual(shop.listProfiles().map(p => p.slug), ['maew-shop']);
  assert.equal(shop.listProfiles({ publicOnly: false }).length, 2);
  assert.equal(shop.countPublicProfiles(), 1);
});

function samplePageInput(overrides = {}) {
  return {
    profile: {
      slug: 'maew-shop', ownerDiscordId: OWNER, guildId: '999999999999999999',
      displayName: 'ร้านแมว', tagline: 'ของทำมือ', isPublic: true,
      publicCouponCode: 'WELCOME10', affiliateEnabled: true, affiliateRatePercent: 7
    },
    products: [
      { id: 'p1', title: 'สินค้า A', price: 100, availableCount: 5, items: ['KEY-SECRET-1'], dropEndsAt: new Date(NOW + 3600_000).toISOString() },
      { id: 'p2', title: 'สินค้า B', price: 200, unlimited: true, availableCount: 999, dropEndsAt: new Date(NOW - 1000).toISOString() },
      { id: 'p3', title: 'สินค้า C หมดสต็อก', price: 50, availableCount: 0, dropEndsAt: new Date(NOW + 3600_000).toISOString() }
    ],
    orders: [
      { ref: 'MV1', status: 'delivered', productId: 'p1', discordUserId: BUYER, contact: '@secret', deliveredItem: 'KEY-SECRET-1', receiptSecret: 'shh' },
      { ref: 'MV2', status: 'paid', productId: 'p1', discordUserId: BUYER },
      { ref: 'MV3', status: 'pending_payment', productId: 'p2', discordUserId: BUYER },
      { ref: 'MV4', status: 'delivered', productId: 'p2', refundedAt: '2026-12-20T00:00:00Z', discordUserId: BUYER },
      { ref: 'MV5', status: 'paid', items: [{ productId: 'p2' }], discordUserId: BUYER }
    ],
    reviews: [
      { authorName: 'สมชาย', productTitle: 'สินค้า A', rating: 5, comment: 'ดีมากครับ', createdAt: '2026-12-20T00:00:00Z', discordUserId: BUYER },
      { authorName: 'สมหญิง', productTitle: 'สินค้า B', rating: 3, comment: 'พอใช้ได้', createdAt: '2026-12-19T00:00:00Z' },
      { authorName: 'คนซ่อน', productTitle: 'สินค้า B', rating: 1, comment: 'รีวิวที่ถูกซ่อน', status: 'hidden' }
    ],
    coupons: [
      { code: 'PUBLIC5', public: true, active: true, discountType: 'percent', discountValue: 5, minSpend: 100, maxUses: 10, usedCount: 2 },
      { code: 'SECRET50', public: false, active: true, discountType: 'percent', discountValue: 50 },
      { code: 'EXPIRED', public: true, active: true, discountType: 'fixed', discountValue: 20, expiresAt: new Date(NOW - 1000).toISOString() },
      { code: 'FULL', public: true, active: true, discountType: 'fixed', discountValue: 20, maxUses: 3, usedCount: 3 }
    ],
    baseUrl: 'https://meovvverse.example',
    now: NOW,
    ...overrides
  };
}

test('buildPublicShopPage ขายดี/live drop/รีวิว/คูปอง จากข้อมูลจริงเท่านั้น', () => {
  const page = buildPublicShopPage(samplePageInput());
  assert.equal(page.sharePath, '/shop/maew-shop');
  assert.equal(page.shareUrl, 'https://meovvverse.example/shop/maew-shop');
  // ขายดี: p1 = 2 (delivered+paid), p2 = 1 (pending/refunded ไม่นับ)
  assert.deepEqual(page.bestSellers.map(p => [p.id, p.soldCount]), [['p1', 2], ['p2', 1]]);
  // live drop: เฉพาะ drop ยังไม่หมดและมีสต็อก (p2 หมดเวลา, p3 หมดสต็อก)
  assert.deepEqual(page.liveDrops.map(p => p.id), ['p1']);
  assert.equal(page.liveDrops[0].msLeft, 3600_000);
  // รีวิวเฉลี่ยจากรีวิว visible จริง (5+3)/2 ไม่รวมที่ซ่อน
  assert.equal(page.reviews.averageRating, 4);
  assert.equal(page.reviews.reviewCount, 2);
  // คูปองสาธารณะเท่านั้น + โค้ดต้อนรับจากโปรไฟล์โดยไม่แต่งมูลค่า
  assert.deepEqual(page.publicCoupons.map(c => c.code), ['PUBLIC5', 'WELCOME10']);
  assert.equal(page.publicCoupons[1].discountValue, null);
  // สินค้า unlimited ไม่โชว์สต็อกแต่ง
  assert.equal(page.products.find(p => p.id === 'p2').stockLeft, null);
});

test('buildPublicShopPage ไม่เปิดข้อมูลลูกค้า/คีย์สต็อก/เจ้าของร้าน', () => {
  const page = buildPublicShopPage(samplePageInput());
  const serialized = JSON.stringify(page);
  for (const secret of ['KEY-SECRET-1', '@secret', BUYER, OWNER, '999999999999999999', 'shh', 'SECRET50', 'สมชาย']) {
    assert.ok(!serialized.includes(secret), secret);
  }
});

test('buildPublicShopPage ร้านซ่อน/ไม่มีร้านคืน null และไม่มีรีวิวเฉลี่ยเป็น null', () => {
  assert.equal(buildPublicShopPage({ profile: null }), null);
  assert.equal(buildPublicShopPage(samplePageInput({ profile: { slug: 'maew-shop', displayName: 'ร้าน', isPublic: false } })), null);
  const page = buildPublicShopPage(samplePageInput({ reviews: [], orders: [] }));
  assert.equal(page.reviews.averageRating, null);
  assert.equal(page.reviews.reviewCount, 0);
  assert.deepEqual(page.bestSellers, []);
});

test('affiliate ลิงก์ ?ref= สร้าง/อ่านได้ และกันซื้อตัวเอง', () => {
  const link = buildAffiliateShopLink({ slug: 'maew-shop', refCode: 'mv1234abcd', baseUrl: 'https://meovvverse.example' });
  assert.equal(link, 'https://meovvverse.example/shop/maew-shop?ref=MV1234ABCD');
  assert.equal(parseAffiliateRef(link), 'MV1234ABCD');
  assert.equal(parseAffiliateRef('/shop/maew-shop?ref=bad!'), '');
  assert.equal(buildAffiliateShopLink({ slug: 'maew-shop', refCode: 'x' }), '');
  assert.equal(buildAffiliateShopLink({ slug: 'maew-shop', refCode: 'MV1234ABCD', baseUrl: 'javascript:alert(1)' }), '');

  const base = { refCode: 'MV1234ABCD', buyerDiscordId: BUYER, affiliateDiscordId: OTHER, shopOwnerDiscordId: OWNER };
  assert.equal(validateAffiliatePurchase(base).eligible, true);
  assert.equal(validateAffiliatePurchase({ ...base, buyerDiscordId: OTHER }).code, 'self_purchase');
  assert.equal(validateAffiliatePurchase({ ...base, buyerDiscordId: OWNER }).code, 'owner_purchase');
  assert.equal(validateAffiliatePurchase({ ...base, affiliateDiscordId: OWNER }).code, 'owner_affiliate');
  assert.equal(validateAffiliatePurchase({ ...base, affiliateEnabled: false }).code, 'affiliate_disabled');
  assert.equal(validateAffiliatePurchase({ ...base, buyerDiscordId: '' }).code, 'missing_buyer');
});

test('หน้าร้านจัดกลุ่มตามหมวด และสรุปรีวิวแยกตามสินค้า', () => {
  const page = buildPublicShopPage(samplePageInput({
    products: [
      { id: 'p1', title: 'สินค้า A', category: 'digital', price: 100, availableCount: 5 },
      { id: 'p2', title: 'สินค้า B', category: 'service', price: 200, unlimited: true },
      { id: 'p3', title: 'สินค้า C', category: 'digital', price: 50, availableCount: 0 },
      { id: 'p4', title: 'สินค้า D', price: 30, availableCount: 2 }
    ],
    reviews: [
      { productId: 'p1', authorName: 'ก', productTitle: 'สินค้า A', rating: 5, comment: 'ดีมากครับ', createdAt: '2026-12-20T00:00:00Z' },
      { productId: 'p1', authorName: 'ข', productTitle: 'สินค้า A', rating: 3, comment: 'พอใช้ได้', createdAt: '2026-12-19T00:00:00Z' }
    ]
  }));
  assert.deepEqual(
    page.categories.map(c => [c.category, c.labelTh, c.count, c.inStockCount]),
    [['digital', 'สินค้าดิจิทัล', 2, 1], ['service', 'บริการ', 1, 1], ['other', 'อื่น ๆ', 1, 1]]
  );
  assert.deepEqual(page.categories[0].products.map(p => p.id), ['p1', 'p3']);
  const p1 = page.products.find(p => p.id === 'p1');
  assert.equal(p1.reviewSummary.averageRating, 4);
  assert.equal(p1.reviewSummary.totalReviews, 2);
  assert.equal(page.products.find(p => p.id === 'p2').reviewSummary.averageRating, null);
  assert.equal(categoryLabelTh('ai'), 'AI และเครดิต');
  assert.deepEqual(groupProductsByCategory([]), []);
});

test('เบอร์รับเงินหน้าร้านสาธารณะ: ปิดบางส่วนเสมอ ไม่มีเบอร์เต็ม และไม่หยิบเบอร์ร้านหลักมาแทน', async () => {
  const { maskPublicWalletPhone, publicGuildWalletInfo } = await import('./publicShop.js');
  assert.equal(maskPublicWalletPhone('0961234567'), '096•••4567');
  assert.equal(maskPublicWalletPhone(''), '');
  assert.equal(maskPublicWalletPhone(null), '');

  const set = publicGuildWalletInfo('0961234567');
  assert.equal(set.configured, true);
  assert.equal(set.walletPhoneMasked, '096•••4567');
  assert.ok(!JSON.stringify(set).includes('0961234567'), 'ผลลัพธ์สาธารณะต้องไม่มีเบอร์เต็ม');

  // เซิร์ฟเวอร์ยังไม่ตั้งเบอร์เฉพาะของตัวเอง: สถานะต้องบอกตรง ๆ ไม่โชว์เบอร์อื่นแทน
  const unset = publicGuildWalletInfo('');
  assert.equal(unset.configured, false);
  assert.equal(unset.walletPhoneMasked, '');
  assert.match(unset.labelTh, /ยังไม่ได้ตั้งเบอร์รับเงินเฉพาะเซิร์ฟเวอร์/);
});

test('ขายดีหน้าร้านสาธารณะไม่นับออเดอร์จำลอง', () => {
  const page = buildPublicShopPage({
    profile: { slug: 'maew-shop', displayName: 'ร้านแมว', isPublic: true },
    products: [{ id: 'p1', title: 'สินค้า A', price: 39, availableCount: 3 }],
    orders: [
      { status: 'delivered', productId: 'p1', isTest: true },
      { status: 'paid', productId: 'p1', is_test: 1 }
    ],
    now: NOW
  });
  assert.deepEqual(page.bestSellers, []);
});

test('แคชไฟล์เว็บ: หน้าแรกตรวจรุ่นใหม่ทุกครั้ง ไฟล์ชิ้นย่อยเก็บยาวได้', () => {
  assert.equal(staticCacheControlForPath('/'), 'no-cache');
  assert.equal(staticCacheControlForPath('/index.html'), 'no-cache');
  assert.equal(staticCacheControlForPath('/srv/app/dist/index.html'), 'no-cache');
  assert.equal(
    staticCacheControlForPath('/assets/CartDrawer-AbC123.js'),
    'public, max-age=31536000, immutable'
  );
  assert.equal(
    staticCacheControlForPath('/srv/app/dist/assets/CheckoutModal-XyZ789.js'),
    'public, max-age=31536000, immutable'
  );
  assert.equal(staticCacheControlForPath('/favicon.svg'), 'public, max-age=3600');
  assert.equal(staticCacheControlForPath('/manifest.webmanifest'), 'public, max-age=3600');
});

test('หน้าร้านสาธารณะไม่มีเบอร์รับเงินเต็มหรือรหัสลับใบเสร็จติดไป', async () => {
  const { publicGuildWalletInfo } = await import('./publicShop.js');
  const info = publicGuildWalletInfo('0961234567');
  assert.equal(JSON.stringify(info).includes('0961234567'), false);
  assert.match(info.noteTh, /เบอร์เต็มไม่แสดงบนหน้าเว็บ/);

  const page = buildPublicShopPage({
    profile: { slug: 'maew-shop', displayName: 'ร้านแมว', isPublic: true },
    products: [{ id: 'p1', title: 'สินค้า A', price: 39, availableCount: 3 }],
    orders: [{
      status: 'delivered', productId: 'p1',
      receiptSecret: 'secret-receipt-value', contact: '0961234567'
    }],
    now: NOW
  });
  const text = JSON.stringify(page);
  assert.equal(text.includes('secret-receipt-value'), false);
  assert.equal(text.includes('0961234567'), false);
});
