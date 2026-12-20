import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReviewStats, productFromStorePath } from './storeView.js';

test('parseReviewStats อ่านตัวเลขใต้ stats ตามที่ API ส่งจริง', () => {
  assert.deepEqual(
    parseReviewStats({ ok: true, reviews: [], stats: { totalReviews: 12, averageRating: 4.66 } }),
    { totalReviews: 12, averageRating: 4.7 }
  );
  // ยังไม่มีรีวิว ค่าเฉลี่ยต้องเป็น 0 ไม่ใช่ NaN หรือ null หลุดไปโชว์
  assert.deepEqual(
    parseReviewStats({ stats: { totalReviews: 0, averageRating: null } }),
    { totalReviews: 0, averageRating: 0 }
  );
  assert.deepEqual(parseReviewStats(null), { totalReviews: 0, averageRating: 0 });
});

test('productFromStorePath เจอสินค้าจากท้ายลิงก์ sitemap', () => {
  const products = [{ id: 'plan_pro_30d' }, { id: 'ai_ultra_1m' }];
  assert.equal(
    productFromStorePath('/store/%E0%B9%81%E0%B8%9E%E0%B9%87%E0%B8%81-pro-30-plan_pro_30d', products)?.id,
    'plan_pro_30d'
  );
  assert.equal(productFromStorePath('/store', products), null);
  assert.equal(productFromStorePath('/store/ไม่มีสินค้านี้', products), null);
  assert.equal(productFromStorePath('/ai', products), null);
});
