import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveProductImage } from './productMedia';

test('custom product images win over the banner pool', () => {
  assert.equal(resolveProductImage('x1', 'https://example.com/a.png', 'digital'), 'https://example.com/a.png');
});

test('same product always gets the same fallback banner', () => {
  const a = resolveProductImage('plan_pro_30d', '/banner/cosmos.svg', 'ai');
  const b = resolveProductImage('plan_pro_30d', '', 'ai');
  assert.equal(a, b);
});

test('different products do not all share one fallback image', () => {
  const ids = ['key_a', 'key_b', 'key_c', 'key_d', 'key_e', 'key_f', 'svc_a', 'svc_b'];
  const images = new Set(ids.map(id => resolveProductImage(id, '', 'digital')));
  assert.ok(images.size >= 3, `expected varied banners, got ${images.size}`);
});
