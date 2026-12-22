import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// กล่องจ่ายเงินเคยตัดเหนือจอ เพราะตัวกล่องอยู่ในหน้าใต้ main ที่แอนิเมชัน
// ค้าง transform ไว้ ตัว fixed เลยอิงกล่องหน้าแทนจอจริง เทสต์ชุดนี้ล็อกโครง
// ที่แก้ไว้: ย้ายกล่องออกไปติด body ตรง ๆ หัวกับท้ายอยู่นอกพื้นที่เลื่อน
// เนื้อหากลางเลื่อนในกล่องเอง และพื้นหลังถูกล็อกไม่ให้เลื่อนตาม

const here = path.dirname(fileURLToPath(import.meta.url));
const checkout = readFileSync(path.join(here, 'CheckoutModal.tsx'), 'utf8');
const cart = readFileSync(path.join(here, 'CartDrawer.tsx'), 'utf8');
const css = readFileSync(path.join(here, '..', 'index.css'), 'utf8');

test('กล่องจ่ายเงินกับตะกร้าติด body ตรง ๆ ไม่โดน transform ของหน้าดึงตำแหน่ง', () => {
  assert.match(checkout, /import \{ createPortal \} from 'react-dom';/);
  assert.match(checkout, /return createPortal\(/);
  assert.match(checkout, /document\.body\s*\n\s*\);/);
  assert.match(cart, /import \{ createPortal \} from 'react-dom';/);
  assert.match(cart, /return createPortal\(/);
  assert.match(cart, /document\.body\s*\n\s*\);/);
});

test('ชั้นคลุมกล่องจ่ายเต็มจอจริง อยู่กลางจอ และไม่ลากพื้นหลังเลื่อนตาม', () => {
  assert.match(css, /\.checkout-overlay \{[^}]*position: fixed;[^}]*inset: 0;[^}]*display: flex;[^}]*align-items: center;[^}]*justify-content: center;/);
  assert.match(css, /\.checkout-overlay \{[^}]*height: 100dvh;[^}]*overflow: hidden;[^}]*overscroll-behavior: contain;[^}]*touch-action: none;/);
  assert.match(css, /\.checkout-panel \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*max-height: 100%;[^}]*min-height: 0;[^}]*overflow: hidden;/);
});

test('หัวกล่องติดบน ปุ่มจ่ายติดล่าง เนื้อหากลางเลื่อนในกล่องเอง', () => {
  assert.match(css, /\.checkout-head,\s*\n\.checkout-foot \{[^}]*flex: 0 0 auto;/);
  assert.match(css, /\.checkout-scroll \{[^}]*flex: 1 1 auto;[^}]*min-height: 0;[^}]*overflow-y: auto;[^}]*overscroll-behavior: contain;[^}]*touch-action: pan-y;/);
  // ปุ่มจ่ายหลักอยู่นอกพื้นที่เลื่อน เนื้อหายาวแค่ไหนก็ยังเห็นปุ่มติดล่างกล่อง
  const scrollAt = checkout.indexOf('checkout-scroll flex-1');
  const footAt = checkout.indexOf('checkout-foot flex-none');
  assert.ok(scrollAt > -1 && footAt > scrollAt, 'ท้ายกล่องต้องมาหลังพื้นที่เลื่อน');
  assert.match(checkout, /<div className="checkout-foot flex-none">\{footerAction\}<\/div>/);
});

test('ตะกร้าใช้โครงเดียวกัน หัวกับท้ายติดจอ รายการกลางเลื่อนเอง', () => {
  assert.match(css, /\.cart-drawer-overlay \{[^}]*position: fixed;[^}]*inset: 0;[^}]*height: 100dvh;[^}]*overflow: hidden;[^}]*touch-action: none;/);
  assert.match(css, /\.cart-drawer-panel \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*height: 100dvh;[^}]*max-height: 100dvh;[^}]*min-height: 0;[^}]*overflow: hidden;/);
  assert.match(css, /\.cart-drawer-scroll \{[^}]*flex: 1 1 auto;[^}]*min-height: 0;[^}]*overflow-y: auto;[^}]*touch-action: pan-y;/);
});

test('เปิดกล่องแล้วล็อกพื้นหลัง ปิดชั้นสุดท้ายค่อยคืนค่าเดิม', () => {
  assert.match(cart, /document\.body\.style\.overflow = 'hidden';/);
  assert.match(cart, /document\.body\.style\.overscrollBehavior = 'none';/);
  assert.match(cart, /document\.documentElement\.style\.overflow = 'hidden';/);
  assert.match(cart, /overlayScrollLockCount === 0 && overlayScrollLockPrev/);
  assert.match(checkout, /useOverlayScrollLock\(open\);/);
  assert.match(cart, /useOverlayScrollLock\(cartDrawerOpen\);/);
});
