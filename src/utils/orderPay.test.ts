import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { isPayableOrder, orderDueAmount, orderPayPath, parseOrderPayLink, paymentDeadlineAtOf, paymentDeadlineTextTh, sortOrdersForHistory, voucherLinkErrorTh, voucherLinkLiveErrorTh } from './orderPay.ts';

// หน้าเช็กออเดอร์ต้องมีทางกลับไปจ่ายใบเดิม ลิงก์จ่ายต้องเปิดใบนั้นตรง ๆ
// เลขในลิงก์เป็นเลขเดียวกับที่แอดมินเห็น รหัสใบเสร็จไม่เคยอยู่ในลิงก์

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

test('ใบรอจ่ายค้างยอดจ่ายต่อได้ ใบรอตรวจสลิปและจ่ายครบไม่มีปุ่มจ่ายซ้ำ', () => {
  assert.equal(isPayableOrder({ status: 'pending_payment', price: 99, paidAmount: 0 }), true);
  assert.equal(isPayableOrder({ status: 'pending_payment', price: 99, paidAmount: 40 }), true);
  assert.equal(orderDueAmount({ price: 99, paidAmount: 40 }), 59);
  assert.equal(isPayableOrder({ status: 'pending_review', price: 99, paidAmount: 0 }), false);
  assert.equal(isPayableOrder({ status: 'paid', price: 99, paidAmount: 99 }), false);
  assert.equal(isPayableOrder({ status: 'delivered', price: 99, paidAmount: 99 }), false);
  assert.equal(isPayableOrder({ status: 'cancelled', price: 99, paidAmount: 0 }), false);
  assert.equal(isPayableOrder(null), false);
});

test('ใบมัดจำจ่ายครึ่งแล้วเหลืองวดสุดท้าย จ่ายต่อได้', () => {
  const deposit = {
    status: 'paid',
    price: 200,
    paidAmount: 100,
    paymentPlan: 'deposit_50',
    depositPaid: true
  };
  assert.equal(isPayableOrder(deposit), true);
  assert.equal(orderDueAmount(deposit), 100);
  assert.equal(isPayableOrder({ ...deposit, depositPaid: false }), false);
});

test('ลิงก์จ่ายพาเลขออเดอร์ไปแท็บออเดอร์ ไม่มีรหัสใบเสร็จในลิงก์', () => {
  assert.equal(orderPayPath('MV-ABCDEF1234'), '/store?tab=orders&order=MV-ABCDEF1234');
  assert.equal(orderPayPath(' mv-abcdef1234 '), '/store?tab=orders&order=MV-ABCDEF1234');
  assert.equal(orderPayPath(''), '/store?tab=orders');
  assert.equal(orderPayPath('MV-ABCDEF1234').includes('secret'), false);
});

test('หน้าร้านอ่านลิงก์จ่าย: เปิดแท็บออเดอร์พร้อมเลขใบ เลขแปลกทิ้งไป', () => {
  assert.deepEqual(parseOrderPayLink('?tab=orders&order=MV-ABCDEF1234'), {
    tab: 'orders',
    orderRef: 'MV-ABCDEF1234'
  });
  assert.deepEqual(parseOrderPayLink('?tab=orders'), { tab: 'orders', orderRef: '' });
  assert.deepEqual(parseOrderPayLink('?order=mv-abcdef1234'), {
    tab: 'orders',
    orderRef: 'MV-ABCDEF1234'
  });
  assert.deepEqual(parseOrderPayLink('?tab=orders&order=<script>'), {
    tab: 'orders',
    orderRef: ''
  });
  assert.deepEqual(parseOrderPayLink(''), { tab: null, orderRef: '' });
});

test('ทุกหน้าเช็กออเดอร์มีปุ่มจ่ายต่อใบเดิม ไม่สร้างออเดอร์ใหม่', () => {
  const store = read('src/pages/StorePage.tsx');
  assert.match(store, /จ่ายต่อใบนี้/);
  assert.match(store, /parseOrderPayLink\(window\.location\.search\)/);
  assert.match(store, /existingOrder=\{resumeOrder\}/);
  assert.match(store, /ส่งสลิปแล้ว รอแอดมินตรวจยอด ไม่ต้องจ่ายซ้ำ/);

  const palette = read('src/components/CommandPalette.tsx');
  assert.match(palette, /จ่ายต่อใบนี้/);
  assert.match(palette, /meovv_resume_secret_/);

  const guild = read('src/pages/GuildShopPage.tsx');
  assert.match(guild, /จ่ายต่อใบนี้/);
  assert.match(guild, /existingOrder=\{resumeOrder\}/);

  const checkout = read('src/components/CheckoutModal.tsx');
  assert.match(checkout, /existingOrder\?: WebOrder \| null/);
  assert.match(checkout, /ใบเดิมของคุณ จ่ายต่อได้เลย ไม่ต้องสร้างออเดอร์ใหม่/);
});

test('เซิร์ฟเวอร์แนบข้อมูลจ่ายต่อ และลิงก์จากบอทพาเลขออเดอร์ไปด้วย', () => {
  const server = read('server.js');
  assert.match(server, /function orderPayInfo\(order\)/);
  assert.match(server, /\.\.\.orderPayInfo\(order\)/);
  assert.match(server, /\.\.\.orderPayInfo\(raw\)/);
  assert.match(server, /path: orderPayPath\(order\.ref\)/);

  const botStore = read('bot/XM_SYSTEM/DiscordStoreV2.js');
  assert.match(botStore, /orderPayPath\(order\?\.ref\)/);
  assert.equal(botStore.includes('/store?tab=orders`'), false);

  const bot = read('bot/index.js');
  assert.match(bot, /orderPayPath\(order\.ref\)/);
});

test('ใบจำลองจาก Discord และใบจ่ายจบจากต้นทางไม่มีปุ่มจ่ายต่อบนเว็บ', () => {
  const pending = { status: 'pending_payment', price: 49, paidAmount: 0 };
  assert.equal(isPayableOrder({ ...pending, source: 'discord_test' }), false);
  assert.equal(isPayableOrder({ ...pending, source: 'discord_wallet' }), false);
  assert.equal(isPayableOrder({ ...pending, source: 'discord_xm' }), false);
  assert.equal(isPayableOrder({ ...pending, source: 'guild_role' }), true);
  assert.equal(isPayableOrder({ ...pending, source: 'stock' }), true);
});

test('ประวัติออเดอร์ไม่สรุปว่าไม่มีออเดอร์ตอนโหลดหรือโหลดพลาด', () => {
  const store = read('src/pages/StorePage.tsx');
  assert.match(store, /myOrdersError/);
  assert.match(store, /โหลดประวัติออเดอร์ไม่สำเร็จตอนนี้ ออเดอร์ของคุณยังอยู่/);
  assert.match(store, /!myOrdersLoaded && !myOrdersError/);
  assert.match(store, /ownerMatch\) mergeMyOrder/);
  assert.match(store, /id: 'simulated', label: 'จำลอง'/);
  const server = read('server.js');
  assert.match(server, /listUserOrderHistory\(session\.user\.id\)/);
  assert.match(server, /partial: Boolean\(history\.partial\)/);
});

test('สลับบัญชีแล้วคำตอบประวัติรอบเก่าห้ามทับประวัติบัญชีใหม่', () => {
  const store = read('src/pages/StorePage.tsx');
  assert.match(store, /myOrdersReqRef/);
  assert.match(store, /if \(!isCurrentReq\(\)\) return;/);
  assert.match(store, /\}, \[auth\?\.authenticated, auth\?\.user\?\.id\]\);/);
  assert.match(store, /cache: 'no-store'/);
});

test('ใบจำลองเว็บค้างจ่ายไม่มีปุ่มจ่ายเงินจริงในประวัติ', () => {
  const store = read('src/pages/StorePage.tsx');
  assert.match(store, /!o\.isTest && isPayableOrder\(o\)/);
  assert.match(store, /!o\.isTest && balanceDue > 0/);
  assert.match(store, /!lookupResult\.isTest && isPayableOrder\(lookupResult\)/);
  assert.match(store, /!order\.isTest && isPayableOrder\(order\)/);
  const server = read('server.js');
  assert.match(server, /payable: o\.isTest \? false : isPayableOrder\(o\)/);
});

test('ตัวกลางจ่ายต่อกันใบจำลองเว็บทุกป้าย ไม่โชว์ปุ่มจ่ายเงินจริงหน้าไหน', () => {
  const pending = { status: 'pending_payment', price: 59, paidAmount: 0, source: 'stock' };
  assert.equal(isPayableOrder({ ...pending, isTest: true }), false);
  assert.equal(isPayableOrder({ ...pending, payable: false }), false);
  assert.equal(isPayableOrder({ ...pending, testReason: 'เครดิตจำลอง' }), false);
  assert.equal(isPayableOrder({ ...pending, paymentMethod: 'TEST credit' }), false);
  assert.equal(isPayableOrder({ ...pending, paymentMethod: 'wallet' }), true);
});

test('เรียงประวัติ: ใบค้างจ่ายจริงก่อนใบรอตรวจ ใบจำลอง และใบปิดแล้ว', () => {
  const at = (m: number) => new Date(Date.UTC(2026, 11, 22, 0, m)).toISOString();
  const orders = [
    { ref: 'MV-DONE', status: 'delivered', price: 10, paidAmount: 10, createdAt: at(50) },
    { ref: 'TEST-SIM', status: 'pending_payment', price: 49, paidAmount: 0, isTest: true, source: 'discord_test', createdAt: at(49) },
    { ref: 'MV-REVIEW', status: 'pending_review', price: 99, paidAmount: 0, createdAt: at(48) },
    { ref: 'MV-XM', status: 'pending_payment', price: 79, paidAmount: 79, source: 'discord_xm', createdAt: at(47) },
    { ref: 'MV-PAY', status: 'pending_payment', price: 99, paidAmount: 0, source: 'stock', createdAt: at(1) },
    { ref: 'MV-DEPOSIT', status: 'paid', price: 200, paidAmount: 100, paymentPlan: 'deposit_50', depositPaid: true, createdAt: at(2) }
  ];
  assert.deepEqual(sortOrdersForHistory(orders).map(o => o.ref), [
    'MV-DEPOSIT', 'MV-PAY', 'MV-REVIEW', 'MV-XM', 'TEST-SIM', 'MV-DONE'
  ]);
  // เรียงอย่างเดียว ไม่แก้รายการต้นฉบับ และเลขใบเดิมไม่เปลี่ยน
  assert.equal(orders[4].ref, 'MV-PAY');
  assert.equal(orderPayPath(sortOrdersForHistory(orders)[1].ref), '/store?tab=orders&order=MV-PAY');
});

test('หน้าประวัติโชว์บัญชีที่ล็อกอิน ใบที่บันทึกในเครื่อง และเหตุผลที่ใบจ่ายแล้วไม่มีปุ่มจ่ายซ้ำ', () => {
  const store = read('src/pages/StorePage.tsx');
  assert.match(store, /sortOrdersForHistory\(myOrders\)/);
  assert.match(store, /ประวัติของ/);
  assert.match(store, /ใบที่บันทึกไว้ในเครื่องนี้/);
  assert.match(store, /จ่ายด้วยกระเป๋าแล้ว กำลังส่งของ ไม่ต้องจ่ายซ้ำ/);
  assert.match(store, /หักกระเป๋าเซิร์ฟแล้ว รอมอบยศ ไม่ต้องจ่ายซ้ำ/);
  assert.match(store, /สั่งซื้อด้วยบัญชีอื่นหรือแบบไม่ล็อกอิน/);
});

test('เส้นตายจ่ายหน้าเว็บ: วันเวลาไทย เวลาเหลือ ผลเมื่อหมดเวลา ใบจำลองไม่มีเส้นตาย', () => {
  const pending = {
    status: 'pending_payment', price: 39, paidAmount: 0, source: 'stock',
    createdAt: '2026-12-22T01:00:00.000Z',
    paymentDeadlineAt: '2026-12-23T01:00:00.000Z'
  };
  assert.equal(paymentDeadlineAtOf(pending), '2026-12-23T01:00:00.000Z');
  const text = paymentDeadlineTextTh(pending, Date.parse('2026-12-22T02:30:00.000Z'));
  assert.match(text, /จ่ายต่อก่อน 23 ธ\.ค\. 2569 08:00 เวลาไทย/);
  assert.match(text, /เหลืออีก 22 ชั่วโมง 30 นาที/);
  assert.match(text, /ถูกยกเลิกและคืนสต็อก\/คูปอง/);
  assert.match(paymentDeadlineTextTh(pending, Date.parse('2026-12-23T01:00:01.000Z')), /หมดเวลาจ่ายใบนี้แล้ว.*อย่าจ่ายซ้ำ/);
  // เซิร์ฟเวอร์ไม่ส่งเส้นตายมา คิดจากเวลาสร้างใบเกณฑ์เดียวกัน
  assert.equal(paymentDeadlineAtOf({ ...pending, paymentDeadlineAt: '' }), '2026-12-23T01:00:00.000Z');
  assert.equal(paymentDeadlineTextTh({ ...pending, isTest: true }), '');
  assert.equal(paymentDeadlineTextTh({ ...pending, status: 'pending_review' }), '');
  assert.match(paymentDeadlineTextTh({ ...pending, paidAmount: 20 }), /ไม่มีเส้นตายยกเลิกอัตโนมัติ/);
});

test('ลิงก์ซองว่าง/ผิดรูปแบบหน้าเว็บเตือนก่อนยิงเซิร์ฟเวอร์ ไม่หักเงิน', () => {
  assert.match(voucherLinkErrorTh('', 'เติมเงิน'), /วางลิงก์ซองอั่งเปาก่อนกดเติมเงิน.*ยังไม่ได้หักเงิน/);
  assert.match(voucherLinkErrorTh('https://example.com/?v=AbC123xYz789'), /ลิงก์ซองอั่งเปาไม่ถูกต้อง.*ซองยังไม่ถูกใช้/);
  assert.equal(voucherLinkErrorTh('https://gift.truemoney.com/campaign/?v=AbC123xYz789'), '');
});

test('วางลิงก์ซองมั่วเตือนใต้ช่องทันที ไม่รอถึงตอนกดยืนยัน', () => {
  assert.match(voucherLinkLiveErrorTh('มั่ว ๆ ไม่ใช่ลิงก์'), /ลิงก์ซองอั่งเปาไม่ถูกต้อง/);
  assert.match(voucherLinkLiveErrorTh('https://example.com/?v=AbC123xYz789'), /ลิงก์ซองอั่งเปาไม่ถูกต้อง/);
  assert.equal(voucherLinkLiveErrorTh(''), '');
  assert.equal(voucherLinkLiveErrorTh('https://gift.truemoney.com/campaign/?v=AbC123xYz789'), '');
  // กำลังพิมพ์ลิงก์ถูกอยู่ยังไม่เตือนกลางทาง
  assert.equal(voucherLinkLiveErrorTh('https://gift.true'), '');
  assert.equal(voucherLinkLiveErrorTh('https://gift.truemoney.com/campaign/?v=Ab'), '');
  const checkout = read('src/components/CheckoutModal.tsx');
  assert.match(checkout, /setVoucherError\(voucherLinkLiveErrorTh\(e\.target\.value\)\)/);
  const store = read('src/pages/StorePage.tsx');
  assert.match(store, /setTopupVoucherError\(voucherLinkLiveErrorTh\(e\.target\.value\)\)/);
});

test('ออกจากช่องซองว่างหรือลิงก์ยังไม่ครบ เตือนใต้ช่องทันทีทั้งหน้าจ่ายและเติมเงิน', () => {
  const checkout = read('src/components/CheckoutModal.tsx');
  assert.match(checkout, /onBlur=\{e => \{ const err = voucherLinkErrorTh\(e\.target\.value, 'ยืนยัน'\); if \(err\) setVoucherError\(err\); \}\}/);
  // เปิดหน้าจ่ายรอบใหม่ไม่ค้างคำเตือนของใบก่อนใต้ช่องว่าง
  assert.match(checkout, /setVoucherUrl\(''\);\s*setVoucherError\(''\);/);
  const store = read('src/pages/StorePage.tsx');
  assert.match(store, /onBlur=\{e => \{ const err = voucherLinkErrorTh\(e\.target\.value, 'เติมเงิน'\); if \(err\) setTopupVoucherError\(err\); \}\}/);
  // ช่องว่างคือเตือน ช่องลิงก์ถูกครบคือไม่เตือน
  assert.match(voucherLinkErrorTh('', 'ยืนยัน'), /วางลิงก์ซองอั่งเปาก่อนกดยืนยัน/);
  assert.equal(voucherLinkErrorTh('https://gift.truemoney.com/campaign/?v=AbC123xYz789', 'ยืนยัน'), '');
});

test('ทุกช่องทางโชว์เส้นตายจ่ายและคำเตือนซองค้างใต้ช่อง', () => {
  const checkout = read('src/components/CheckoutModal.tsx');
  assert.match(checkout, /paymentDeadlineTextTh\(order, deadlineNowMs\)/);
  assert.match(checkout, /voucherLinkErrorTh\(voucherUrl, 'ยืนยัน'\)/);
  assert.match(checkout, /setVoucherError\(data\?\.error/);
  const store = read('src/pages/StorePage.tsx');
  assert.match(store, /paymentDeadlineTextTh\(lookupResult, deadlineNowMs\)/);
  assert.match(store, /paymentDeadlineTextTh\(o, deadlineNowMs\)/);
  assert.match(store, /voucherLinkErrorTh\(topupVoucher, 'เติมเงิน'\)/);
  assert.match(store, /setTopupVoucherError\(data\?\.error/);
  assert.match(read('src/pages/GuildShopPage.tsx'), /paymentDeadlineTextTh\(lookedOrder\)/);
  assert.match(read('src/components/CommandPalette.tsx'), /paymentDeadlineTextTh\(tlData\.order\)/);
  const server = read('server.js');
  assert.match(server, /paymentDeadlineAt: paymentDeadlineAt\(order\)/);
  assert.match(server, /code: 'VOUCHER_LINK_INVALID'/);
  assert.match(read('lib/botManager.js'), /paymentDeadlineText: paymentDeadlineTextTh\(order\)/);
  assert.match(read('bot/index.js'), /เส้นตายจ่าย/);
  assert.match(read('lib/discordStoreV2.js'), /paymentDeadlineTextTh\(order\)/);
});

test('กล่องจ่ายเงินกับตะกร้าติดจอเสมอ เนื้อหากลางเลื่อนในกล่อง ปุ่มยืนยันติดท้ายกล่อง', () => {
  const checkout = read('src/components/CheckoutModal.tsx');
  const cart = read('src/components/CartDrawer.tsx');
  const css = read('src/index.css');
  // ชั้นคลุมไม่เลื่อนทั้งกล่องอีก กล่องเป็นคอลัมน์สูงไม่เกินจอ เนื้อหากลางเลื่อนเอง
  assert.match(checkout, /className="checkout-overlay fixed inset-0/);
  assert.doesNotMatch(checkout, /checkout-overlay[^"]*overflow-y-auto/);
  assert.match(checkout, /className="checkout-panel [^"]*flex flex-col min-h-0 overflow-hidden/);
  assert.match(checkout, /className="checkout-head flex-none"/);
  assert.match(checkout, /className="checkout-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain"/);
  assert.match(checkout, /className="checkout-foot flex-none">\{footerAction\}/);
  // เปิดกล่องแล้วล็อกหน้าเว็บข้างหลัง ทั้งกล่องจ่ายและตะกร้าใช้ตัวล็อกนับชั้นตัวเดียวกัน
  assert.match(checkout, /useOverlayScrollLock\(open\)/);
  assert.match(cart, /useOverlayScrollLock\(cartDrawerOpen\)/);
  assert.match(cart, /overlayScrollLockCount/);
  // ตะกร้า: หัวกับท้ายติดบน-ล่าง รายการกลางเลื่อนเอง ช่องคูปองอยู่ในพื้นที่เลื่อน
  assert.match(cart, /className="cart-drawer-panel [^"]*flex flex-col min-h-0 overflow-hidden"/);
  assert.match(cart, /className="cart-drawer-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain/);
  assert.match(cart, /className="flex-none pt-4 border-t/);
  assert.ok(cart.indexOf('<CouponField') < cart.indexOf('flex-none pt-4 border-t'));
  // CSS บังคับความสูงจอจริงของมือถือ เว้น safe-area และกันการเลื่อนทะลุไปข้างหลัง
  assert.match(css, /\.checkout-overlay \{[^}]*height: 100dvh;[^}]*overscroll-behavior: contain;[^}]*env\(safe-area-inset-bottom\)/s);
  assert.match(css, /\.checkout-panel \{[^}]*max-height: 100%;/s);
  assert.match(css, /\.cart-drawer-panel \{[^}]*height: 100dvh;[^}]*env\(safe-area-inset-bottom\)/s);
});
