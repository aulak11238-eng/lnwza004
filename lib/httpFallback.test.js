import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalRedirectPath, classifyFallbackPath, isKnownClientPath, renderNotFoundHtml } from './httpFallback.js';

const SEO = ['bot-khai-khong-discord'];

test('หน้าเว็บจริงยังเปิดได้ทุกเส้น', () => {
  for (const p of ['/', '/store', '/ai', '/builder', '/studio', '/bot', '/invite', '/admin', '/status',
    '/store/', '/s/123456789012345678', '/shop/my-shop', '/bot-khai-khong-discord']) {
    assert.equal(classifyFallbackPath(p, SEO), 'page', p);
  }
  // ลิงก์สินค้าจาก sitemap ต้องไม่กลายเป็น 404
  assert.equal(classifyFallbackPath('/store/%E0%B9%81%E0%B8%9E%E0%B9%87%E0%B8%81-pro-plan_pro_30d', SEO), 'page');
  // ลิงก์ร้านชื่อไทย เบราว์เซอร์ส่งมาแบบเข้ารหัส %XX ต้องเปิดได้เหมือนชื่ออังกฤษ
  assert.equal(classifyFallbackPath('/shop/' + encodeURIComponent('ร้านแมว'), SEO), 'page');
  assert.equal(classifyFallbackPath('/shop/ร้านแมว', SEO), 'page');
  // รหัส % เสียต้องไม่พัง และยังเป็นหน้าไม่มีอยู่เหมือนเดิม
  assert.equal(classifyFallbackPath('/shop/%E0%A4%A', SEO), 'missing');
});

test('API ที่ไม่มีอยู่ต้องเป็น 404 แบบ JSON ไม่ใช่ HTML หน้าร้าน', () => {
  assert.equal(classifyFallbackPath('/api/nonexistent', SEO), 'api');
  assert.equal(classifyFallbackPath('/api/store/nonexistent', SEO), 'api');
  assert.equal(classifyFallbackPath('/api', SEO), 'api');
});

test('ไฟล์และหน้าที่ไม่มีอยู่แยกจากหน้าเว็บจริง', () => {
  assert.equal(classifyFallbackPath('/uploads/nope.png', SEO), 'file');
  assert.equal(classifyFallbackPath('/nope.gif', SEO), 'file');
  assert.equal(classifyFallbackPath('/manifest.webmanifest', SEO), 'file');
  assert.equal(classifyFallbackPath('/nonexistent-page', SEO), 'missing');
  assert.equal(classifyFallbackPath('/s/abc', SEO), 'missing');
  assert.equal(classifyFallbackPath('/shop/x', SEO), 'missing');
  assert.equal(classifyFallbackPath('/STORE', SEO), 'missing');
  assert.equal(isKnownClientPath('/store/extra/deep', SEO), false);
});

test('พิมพ์ลิงก์ตัวใหญ่หรือสแลชซ้ำ พาไปหน้าเดิมแทน 404', () => {
  assert.equal(canonicalRedirectPath('/STORE', SEO), '/store');
  assert.equal(canonicalRedirectPath('/Store/', SEO), '/store');
  assert.equal(canonicalRedirectPath('//ai', SEO), '/ai');
  assert.equal(canonicalRedirectPath('/BOT-KHAI-KHONG-DISCORD', SEO), '/bot-khai-khong-discord');
  // เส้นที่ถูกอยู่แล้วไม่ต้อง redirect และเส้นที่ไม่มีจริงไม่เดาให้
  assert.equal(canonicalRedirectPath('/store', SEO), null);
  assert.equal(canonicalRedirectPath('/nope', SEO), null);
  assert.equal(canonicalRedirectPath('/NOPE', SEO), null);
  // ชื่อร้านมีตัวพิมพ์ของตัวเอง ห้ามแปลงให้
  assert.equal(canonicalRedirectPath('/shop/My-Shop', SEO), null);
});

test('หน้า 404 เป็นภาษาไทย มีทางกลับ และไม่สะท้อน HTML จากลิงก์', () => {
  const html = renderNotFoundHtml('/<script>alert(1)</script>');
  assert.match(html, /ไม่พบหน้านี้/);
  assert.match(html, /href="\/store"/);
  assert.doesNotMatch(html, /<script>/);
});
