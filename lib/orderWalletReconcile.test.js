// เทสต์หักกระเป๋า+ปิดออเดอร์ธุรกรรมเดียว ตัวตามเก็บออเดอร์ค้าง และไฟล์สำเนาสต็อกไม่มีคีย์
// ใช้โฟลเดอร์ชั่วคราวทั้งหมด ไม่แตะข้อมูลจริง ไม่จ่ายเงินจริง
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStoreManager } from './store.js';

const UID = '111111111111111111';

function makeTempStore(t) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-reconcile-test-'));
  const botDir = path.join(rootDir, 'bot');
  fs.mkdirSync(botDir, { recursive: true });
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  return { rootDir, botDir, store: createStoreManager(rootDir, botDir) };
}

function makeKeyProduct(store, id, price, keys) {
  store.upsertStockProduct({
    id, title: `สินค้าทดสอบ ${id}`, category: 'digital', price,
    unlimited: false, items: keys, description: 'เทสต์จำลอง'
  });
}

test('ไฟล์สำเนาสต็อก stock.json ไม่มีคีย์สินค้า เหลือเฉพาะข้อมูลไม่ลับและจำนวนคงเหลือ', (t) => {
  const { rootDir, botDir, store } = makeTempStore(t);
  const secretKey = 'SECRET-KEY-DO-NOT-LEAK-12345';
  makeKeyProduct(store, 'snap_item', 50, [secretKey, 'SECOND-KEY-67890']);

  const stockPath = path.join(botDir, 'XM_DATA', 'stock.json');
  const raw = fs.readFileSync(stockPath, 'utf8');
  assert.equal(raw.includes(secretKey), false);
  assert.equal(raw.includes('SECOND-KEY-67890'), false);
  const snapshot = JSON.parse(raw);
  const row = snapshot.find(p => p.id === 'snap_item');
  assert.ok(row, 'ต้องมีสินค้าในไฟล์สำเนา');
  assert.equal(row.items, undefined);
  assert.equal(row.title, 'สินค้าทดสอบ snap_item');
  assert.equal(row.price, 50);
  assert.equal(row.availableCount, 2);

  // ไฟล์สำเนารุ่นเก่าที่มีคีย์ค้างอยู่ เปิดร้านใหม่ต้องเขียนทับล้างคีย์ออกทันที
  fs.writeFileSync(stockPath, JSON.stringify([{ id: 'snap_item', items: [secretKey] }]));
  createStoreManager(rootDir, botDir);
  assert.equal(fs.readFileSync(stockPath, 'utf8').includes(secretKey), false);

  // คีย์จริงยังอยู่ในฐานข้อมูล ขายได้ปกติ
  store.adjustBotBalance(UID, 100);
  const order = store.createWebOrder({ source: 'stock', productId: 'snap_item', contact: '@buyer', discordUserId: UID });
  const paid = store.payOrderWithWallet(order.ref, UID);
  assert.equal(paid.order.status, 'delivered');
  assert.equal(paid.order.deliveredItem, secretKey);
  assert.equal(fs.readFileSync(stockPath, 'utf8').includes('SECOND-KEY-67890'), false);
});

test('หักกระเป๋ากับปิดออเดอร์ธุรกรรมเดียว: ปิดออเดอร์พังกลางทางยอดไม่ถูกหักค้าง', (t) => {
  const { store } = makeTempStore(t);
  makeKeyProduct(store, 'atomic_item', 50, ['ATOMIC-KEY-1']);
  store.adjustBotBalance(UID, 100);
  const order = store.createWebOrder({ source: 'stock', productId: 'atomic_item', contact: '@buyer', discordUserId: UID });

  // จำลองเครื่อง/ฐานข้อมูลพังตอนปิดออเดอร์หลังหักเงินในธุรกรรมเดียวกัน
  store.db.exec(`
    CREATE TRIGGER fail_order_close BEFORE UPDATE ON web_orders
    WHEN NEW.status = 'delivered'
    BEGIN SELECT RAISE(ABORT, 'จำลองพังกลางทาง'); END;
  `);
  assert.throws(() => store.payOrderWithWallet(order.ref, UID), /จำลองพังกลางทาง/);
  // ถอยทั้งธุรกรรม: ยอดเท่าเดิม ออเดอร์ยังรอจ่าย ไม่มีประวัติหักค้าง
  assert.equal(store.getUserBalance(UID), 100);
  assert.equal(store.getOrderRaw(order.ref).status, 'pending_payment');
  assert.equal(store.listWalletTransactions(UID).filter(tx => tx.kind === 'purchase').length, 0);

  store.db.exec('DROP TRIGGER fail_order_close');
  const paid = store.payOrderWithWallet(order.ref, UID);
  assert.equal(paid.order.status, 'delivered');
  assert.equal(store.getUserBalance(UID), 50);
  // กดจ่ายซ้ำหักซ้ำไม่ได้
  assert.throws(() => store.payOrderWithWallet(order.ref, UID), /ดำเนินการเสร็จสิ้น/);
  assert.equal(store.getUserBalance(UID), 50);
  assert.equal(store.listWalletTransactions(UID).filter(tx => tx.kind === 'purchase').length, 1);
});

test('ตัวตามเก็บปิดออเดอร์ที่หักแล้วแต่ค้าง โดยไม่หักซ้ำ และทำซ้ำได้ปลอดภัย', (t) => {
  const { store } = makeTempStore(t);
  makeKeyProduct(store, 'stuck_item', 50, ['STUCK-KEY-1']);
  store.adjustBotBalance(UID, 100);
  const order = store.createWebOrder({ source: 'stock', productId: 'stuck_item', contact: '@buyer', discordUserId: UID });

  // จำลองรุ่นเก่า: หักกระเป๋าไปแล้วแต่เครื่องพังก่อนปิดออเดอร์
  store.adjustBotBalance(UID, -50, { kind: 'purchase', ref: order.ref, note: 'ชำระค่าสินค้า (จำลองค้าง)' });
  assert.equal(store.getUserBalance(UID), 50);
  assert.equal(store.getOrderRaw(order.ref).status, 'pending_payment');

  const out = store.reconcileWalletOrders();
  assert.equal(out.closed.length, 1);
  assert.equal(out.closed[0].ref, order.ref);
  assert.equal(out.closed[0].amount, 50);
  assert.equal(out.closed[0].status, 'delivered');
  const closedOrder = store.getOrderRaw(order.ref);
  assert.equal(closedOrder.status, 'delivered');
  assert.equal(closedOrder.deliveredItem, 'STUCK-KEY-1');
  assert.equal(closedOrder.paidAmount, 50);
  // ไม่หักซ้ำ: ยอดเท่าเดิม ประวัติหักมีแถวเดียว
  assert.equal(store.getUserBalance(UID), 50);
  assert.equal(store.listWalletTransactions(UID).filter(tx => tx.kind === 'purchase').length, 1);

  // รอบถัดไปไม่มีอะไรให้เก็บอีก
  const again = store.reconcileWalletOrders();
  assert.equal(again.closed.length, 0);
  assert.equal(store.getUserBalance(UID), 50);
});

test('ลูกค้ากดจ่ายซ้ำบนออเดอร์ค้าง ระบบปิดให้จากยอดที่หักแล้ว ไม่หักรอบสอง', (t) => {
  const { store } = makeTempStore(t);
  makeKeyProduct(store, 'retry_item', 40, ['RETRY-KEY-1']);
  store.adjustBotBalance(UID, 100);
  const order = store.createWebOrder({ source: 'stock', productId: 'retry_item', contact: '@buyer', discordUserId: UID });
  store.adjustBotBalance(UID, -40, { kind: 'purchase', ref: order.ref, note: 'ชำระค่าสินค้า (จำลองค้าง)' });

  const paid = store.payOrderWithWallet(order.ref, UID);
  assert.equal(paid.reconciled, true);
  assert.equal(paid.order.status, 'delivered');
  assert.equal(store.getUserBalance(UID), 60);
  assert.equal(store.listWalletTransactions(UID).filter(tx => tx.kind === 'purchase').length, 1);
});

test('ตัวตามเก็บไม่ปิดงวดมัดจำที่จ่ายงวดแรกแล้ว และไม่แตะออเดอร์ที่คืนยอดไปแล้ว', (t) => {
  const { store } = makeTempStore(t);
  store.upsertStockProduct({
    id: 'deposit_svc', title: 'บริการมัดจำทดสอบ', category: 'service',
    price: 100, unlimited: true, description: 'เทสต์จำลอง'
  });
  store.adjustBotBalance(UID, 200);
  const depositOrder = store.createWebOrder({
    source: 'stock', productId: 'deposit_svc', contact: '@buyer',
    discordUserId: UID, paymentPlan: 'deposit_50'
  });
  const afterDeposit = store.payOrderWithWallet(depositOrder.ref, UID);
  assert.equal(afterDeposit.order.status, 'paid');
  assert.equal(afterDeposit.order.paidAmount, 50);

  // งวดแรกปิดสำเร็จแล้ว ตัวตามเก็บต้องไม่ปิดงวดสุดท้ายฟรี ๆ
  const out = store.reconcileWalletOrders();
  assert.equal(out.closed.length, 0);
  assert.equal(store.getOrderRaw(depositOrder.ref).paidAmount, 50);
  assert.equal(store.getUserBalance(UID), 150);

  const afterFull = store.payOrderWithWallet(depositOrder.ref, UID);
  assert.equal(afterFull.order.status, 'delivered');
  assert.equal(store.getUserBalance(UID), 100);

  // ออเดอร์ที่หักแล้วคืนยอดไปแล้ว (รุ่นเก่าจ่ายไม่สำเร็จ) ต้องไม่ถูกปิด
  makeKeyProduct(store, 'refunded_item', 30, ['REFUNDED-KEY-1']);
  const refundedOrder = store.createWebOrder({ source: 'stock', productId: 'refunded_item', contact: '@buyer', discordUserId: UID });
  store.adjustBotBalance(UID, -30, { kind: 'purchase', ref: refundedOrder.ref, note: 'หักจำลอง' });
  store.adjustBotBalance(UID, 30, { kind: 'purchase_refund', ref: refundedOrder.ref, note: 'คืนยอดจำลอง' });
  const out2 = store.reconcileWalletOrders();
  assert.equal(out2.closed.length, 0);
  assert.equal(store.getOrderRaw(refundedOrder.ref).status, 'pending_payment');
});

test('ตัวตามเก็บปิดเองไม่ได้ (สต็อกหมด) บันทึกเหตุผลบนออเดอร์ให้เห็น ไม่เงียบหาย', (t) => {
  const { store } = makeTempStore(t);
  makeKeyProduct(store, 'gone_item', 50, ['GONE-KEY-1']);
  store.adjustBotBalance(UID, 100);
  const order = store.createWebOrder({ source: 'stock', productId: 'gone_item', contact: '@buyer', discordUserId: UID });
  store.adjustBotBalance(UID, -50, { kind: 'purchase', ref: order.ref, note: 'ชำระค่าสินค้า (จำลองค้าง)' });
  // สต็อกหายไประหว่างออเดอร์ค้าง
  store.db.prepare("UPDATE stock_products SET items_json = '[]' WHERE id = 'gone_item'").run();

  const out = store.reconcileWalletOrders();
  assert.equal(out.closed.length, 0);
  assert.equal(out.flagged.length, 1);
  assert.equal(out.flagged[0].ref, order.ref);
  const flaggedOrder = store.getOrderRaw(order.ref);
  assert.equal(flaggedOrder.status, 'pending_payment');
  assert.match(flaggedOrder.autoDeliverError, /หักกระเป๋า ฿50 แล้วแต่ปิดออเดอร์อัตโนมัติไม่ได้/);
  // เงินที่หักไปแล้วยังอยู่ครบ ไม่หักเพิ่ม ไม่คืนเองเงียบ ๆ แอดมินต้องจัดการต่อ
  assert.equal(store.getUserBalance(UID), 50);
});
