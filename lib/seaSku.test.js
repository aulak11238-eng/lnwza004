import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSeaCatalog, checkRegionEligibility, displayPrice, formatPrice,
  mapPremiumEntitlement, validateSkuMapping, t, PREMIUM_SKUS
} from './seaSku.js';
import { PLAN_CATALOG } from './plans.js';

test('SKU ทุกตัวชี้แพ็ก/productId/entitlement เดิมใน plans', () => {
  assert.equal(validateSkuMapping().ok, true);
  const catalog = buildSeaCatalog({ country: 'TH', language: 'th' });
  assert.equal(catalog.checkoutMode, 'direct_checkout');
  assert.equal(catalog.premiumAppsReady, false);
  const pro = catalog.items.find(i => i.planId === 'pro');
  assert.equal(pro.skuId, 'meovvverse.pro.30d');
  assert.equal(pro.price.currency, 'THB');
  assert.equal(pro.price.amount, PLAN_CATALOG.pro.priceThb);
  assert.deepEqual(pro.entitlements, { ...PLAN_CATALOG.pro.entitlements });
});

test('หลายภาษา th/en/ms/id/vi และชื่อแพ็กแปลครบ', () => {
  for (const lang of ['th', 'en', 'ms', 'id', 'vi']) {
    assert.ok(t('plan_pro_name', lang).length > 3, lang);
    assert.ok(t('price_estimate_note', lang).length > 10, lang);
  }
  assert.equal(buildSeaCatalog({ country: 'MY' }).language, 'ms');
  assert.equal(buildSeaCatalog({ country: 'ID' }).language, 'id');
  assert.equal(buildSeaCatalog({ country: 'VN' }).language, 'vi');
});

test('ราคาแปลงสกุลเงินต้องมีอัตรา+แหล่ง+เวลา ไม่งั้นแสดงบาทแทน', () => {
  const noFx = displayPrice({ priceThb: 149, currency: 'MYR', language: 'ms' });
  assert.equal(noFx.currency, 'THB');
  assert.match(noFx.noteTh, /ไม่เดาราคา/);

  const withFx = displayPrice({
    priceThb: 149, currency: 'MYR', language: 'ms',
    fxRates: { MYR: 0.13 }, fxAsOf: '2026-12-21', fxSource: 'อัตราอ้างอิงธนาคารกลาง'
  });
  assert.equal(withFx.currency, 'MYR');
  assert.equal(withFx.amount, 19.37);
  assert.equal(withFx.isEstimate, true);

  const idr = displayPrice({
    priceThb: 149, currency: 'IDR', language: 'id',
    fxRates: { IDR: 450 }, fxAsOf: '2026-12-21', fxSource: 'test'
  });
  assert.equal(idr.amount % 1000, 0);
  assert.ok(formatPrice(149, 'THB', 'th').length > 0);
  assert.ok(formatPrice(10, 'USD', 'en').includes('10'));
});

test('ตรวจภูมิภาคไม่มุด: ประเทศขัดกัน = หยุดให้ตรวจ ไม่แนะนำเลี่ยง', () => {
  const ok = checkRegionEligibility({ declaredCountry: 'TH', billingCountry: 'TH', ipCountry: 'TH', env: {} });
  assert.equal(ok.ok, true);
  assert.equal(ok.currency, 'THB');
  assert.equal(ok.checkoutMode, 'direct_checkout');

  const mismatch = checkRegionEligibility({ declaredCountry: 'US', billingCountry: 'TH', ipCountry: 'TH', env: {} });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, 'region_mismatch');
  assert.equal(mismatch.needsReview, true);
  assert.match(mismatch.reasonTh, /เปลี่ยนภูมิภาคเพื่อเลี่ยงข้อจำกัดไม่ได้|not supported/);
});

test('เมื่อไทยเปิด Premium Apps (env) SKU เดิมสลับโหมดได้ทันที', () => {
  const env = { PREMIUM_APPS_COUNTRIES: 'TH,MY' };
  const catalog = buildSeaCatalog({ country: 'TH', env });
  assert.equal(catalog.checkoutMode, 'premium_apps');
  assert.equal(catalog.premiumAppsReady, true);
  assert.deepEqual(catalog.items.map(i => i.skuId), PREMIUM_SKUS.map(s => s.skuId));
});

test('mapPremiumEntitlement ต้องมีสิทธิ์ Discord active จริงเท่านั้น', () => {
  const base = {
    skuId: 'meovvverse.pro.30d',
    discordEntitlementId: 'ent_123',
    entitlementStatus: 'active',
    discordUserId: '111111111111111111',
    guildId: '222222222222222222',
    expiresAt: new Date(Date.now() + 30 * 86400000).toISOString()
  };
  const ok = mapPremiumEntitlement(base);
  assert.equal(ok.ok, true);
  assert.equal(ok.planId, 'pro');
  assert.equal(ok.productId, 'plan_pro_30d');
  assert.deepEqual(ok.entitlements, { ...PLAN_CATALOG.pro.entitlements });

  assert.equal(mapPremiumEntitlement({ ...base, skuId: 'ไม่รู้จัก' }).code, 'unknown_sku');
  assert.equal(mapPremiumEntitlement({ ...base, discordEntitlementId: '' }).code, 'entitlement_id_required');
  assert.equal(mapPremiumEntitlement({ ...base, entitlementStatus: 'consumed' }).code, 'entitlement_not_active');
  assert.equal(
    mapPremiumEntitlement({ ...base, expiresAt: new Date(Date.now() - 1000).toISOString() }).code,
    'entitlement_expired'
  );
});
