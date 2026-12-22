// ประวัติออเดอร์ของบัญชีที่ล็อกอิน ต้องเห็นใบค้างจ่ายของตัวเองทุกทางสร้าง
// ไม่ใช่แค่ใบเว็บ และต้องไม่เห็นใบของบัญชีอื่นปนเข้ามา
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createStoreManager } from './store.js';
const requireNodeSqlite = () => createRequire(import.meta.url)('node:sqlite');
import { createTestModeStore } from './testMode.js';
import guildWalletPkg from './guildWalletLedger.cjs';
import orderRefPkg from './orderRef.cjs';

const { createGuildWalletLedger } = guildWalletPkg;
const { isPayableOrder } = orderRefPkg;
const GUILD = '100000000000000001';
const UID = '111111111111111111';
const UID2 = '222222222222222222';
const ROLE = '333333333333333333';

function makeTempStore() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-user-history-'));
  const botDir = path.join(rootDir, 'bot');
  fs.mkdirSync(botDir, { recursive: true });
  const store = createStoreManager(rootDir, botDir);
  return { rootDir, botDir, store, dataDir: path.join(botDir, 'XM_DATA') };
}

test('ประวัติรวมใบเว็บค้างจ่าย ใบกระเป๋าเซิร์ฟ ใบจำลอง และใบร้านปลายทางของบัญชีเดียว', (t) => {
  const { rootDir, store, dataDir } = makeTempStore();
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));

  const webPending = store.createWebOrder({
    source: 'stock', productId: 'server_pro_bundle',
    contact: '@buyer', discordUserId: UID, verifiedDiscord: true
  });
  assert.equal(webPending.status, 'pending_payment');
  store.createWebOrder({
    source: 'stock', productId: 'server_pro_bundle',
    contact: '@other', discordUserId: UID2, verifiedDiscord: true
  });

  const ledger = createGuildWalletLedger({ db: store.db, dataDir });
  ledger.applyDelta({ guildId: GUILD, userId: UID, deltaSatang: 50000, kind: 'topup', ref: 'TOP-1' });
  ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, roleId: ROLE, priceSatang: 5900,
    ref: 'MV-WALLET1', roleTitle: 'VIP'
  });
  ledger.applyDelta({ guildId: GUILD, userId: UID2, deltaSatang: 50000, kind: 'topup', ref: 'TOP-2' });
  ledger.claimRoleOrder({
    guildId: GUILD, userId: UID2, roleId: ROLE, priceSatang: 5900,
    ref: 'MV-WALLET2', roleTitle: 'VIP'
  });

  const testStore = createTestModeStore({ dbPath: path.join(dataDir, 'cat_cards.db') });
  const simulated = testStore.createTestOrder({
    guildId: GUILD, buyerId: UID, itemTitle: 'ยศจำลอง', roleId: ROLE,
    price: 49, testModeOn: true, idempotencyKey: 'history-sim-1'
  });
  assert.equal(simulated.ok, true);
  testStore.createTestOrder({
    guildId: GUILD, buyerId: UID2, itemTitle: 'ยศจำลองคนอื่น', roleId: ROLE,
    price: 49, testModeOn: true, idempotencyKey: 'history-sim-2'
  });

  fs.writeFileSync(path.join(dataDir, 'orders_pending.json'), JSON.stringify({
    a: { ref: 'MV-XM1', userId: UID, username: 'buyer', name: 'กรอบโปรไฟล์', price: 79, status: 'pending', createdAt: Date.now() },
    b: { ref: 'MV-XM2', userId: UID2, username: 'other', name: 'ของคนอื่น', price: 79, status: 'pending', createdAt: Date.now() }
  }));

  const history = store.listUserOrderHistory(UID);
  assert.equal(history.partial, false);
  const byRef = new Map(history.orders.map(o => [o.ref, o]));
  assert.ok(byRef.has(webPending.ref), 'ใบเว็บค้างจ่ายต้องอยู่ในประวัติ');
  assert.equal(byRef.get(webPending.ref).status, 'pending_payment');
  assert.equal(byRef.get(webPending.ref).isTest, false);
  assert.ok(byRef.has('MV-WALLET1'), 'ใบกระเป๋าเซิร์ฟต้องอยู่ในประวัติ');
  assert.equal(byRef.get('MV-WALLET1').status, 'paid');
  assert.ok(byRef.has(simulated.order.ref), 'ใบจำลองต้องอยู่ในประวัติ');
  assert.equal(byRef.get(simulated.order.ref).isTest, true);
  assert.equal(byRef.get(simulated.order.ref).status, 'pending_payment');
  assert.match(byRef.get(simulated.order.ref).statusTh, /จำลอง/);
  assert.ok(byRef.has('MV-XM1'), 'ใบร้านปลายทางต้องอยู่ในประวัติ');
  // ใบของบัญชีอื่นห้ามปนเข้ามาไม่ว่าแหล่งไหน
  for (const ref of ['MV-WALLET2', 'MV-XM2']) assert.equal(byRef.has(ref), false, ref);
  assert.equal(history.orders.some(o => o.title === 'ยศจำลองคนอื่น'), false);
  // ใบจำลองกับใบจ่ายจบจากต้นทางไม่มีปุ่มจ่ายต่อบนเว็บ
  assert.equal(isPayableOrder(byRef.get(simulated.order.ref)), false);
  assert.equal(isPayableOrder(byRef.get('MV-WALLET1')), false);
  assert.equal(isPayableOrder(byRef.get(webPending.ref)), true);
  // ตัวอ่านเดิมยังคืนรายการอย่างเดียวให้ผู้เรียกเก่าใช้ต่อได้
  assert.deepEqual(
    store.listUserWebOrders(UID).map(o => o.ref).sort(),
    history.orders.map(o => o.ref).sort()
  );
});

test('ใบค้างจ่ายเก่าไม่หายจากประวัติแม้มีใบใหม่กว่าเกินเพดานรายการล่าสุด', (t) => {
  const { rootDir, store } = makeTempStore();
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  const old = store.createWebOrder({
    source: 'stock', productId: 'server_pro_bundle',
    contact: '@buyer', discordUserId: UID, verifiedDiscord: true
  });
  // ดันเวลาใบค้างจ่ายไปเก่าสุด แล้วสร้างใบปิดแล้วอีก 65 ใบใหม่กว่า
  const base = Date.now() - 2 * 60 * 60 * 1000;
  store.db.prepare('UPDATE web_orders SET created_at = ? WHERE ref = ?')
    .run(new Date(base).toISOString(), old.ref);
  for (let i = 0; i < 65; i += 1) {
    const o = store.createWebOrder({
      source: 'stock', productId: 'server_pro_bundle',
      contact: '@buyer', discordUserId: UID, verifiedDiscord: false,
      idempotencyKey: `history-fill-${i}-key`
    });
    store.fulfillWebOrder(o.ref, 'cancelled');
    store.db.prepare('UPDATE web_orders SET created_at = ? WHERE ref = ?')
      .run(new Date(base + (i + 1) * 60000).toISOString(), o.ref);
  }
  const history = store.listUserOrderHistory(UID);
  const found = history.orders.find(o => o.ref === old.ref);
  assert.ok(found, 'ใบค้างจ่ายเก่าต้องยังอยู่ในประวัติ');
  assert.equal(found.status, 'pending_payment');
});

test('เปิดใบด้วยบัญชีเจ้าของเห็น ownerMatch เปิดด้วยรหัสลับอย่างเดียวไม่เห็น', (t) => {
  const { rootDir, store } = makeTempStore();
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  const order = store.createWebOrder({
    source: 'stock', productId: 'server_pro_bundle',
    contact: '@buyer', discordUserId: UID, verifiedDiscord: true
  });
  assert.equal(store.getPublicOrderByRef(order.ref, '', UID).ownerMatch, true);
  assert.equal(store.getPublicOrderByRef(order.ref, order.receiptSecret, '').ownerMatch, false);
  assert.equal(store.getPublicOrderByRef(order.ref, '', UID2).authorized, false);
});

test('ใบเว็บค้างจ่ายเก่าไม่ตกเพดานรวมเมื่อใบปิดแล้วช่องทางอื่นใหม่กว่าเกิน 200 ใบ', (t) => {
  const { rootDir, store, dataDir } = makeTempStore();
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  const old = store.createWebOrder({
    source: 'stock', productId: 'server_pro_bundle',
    contact: '@buyer', discordUserId: UID, verifiedDiscord: true
  });
  const base = Date.now() - 3 * 60 * 60 * 1000;
  store.db.prepare('UPDATE web_orders SET created_at = ? WHERE ref = ?')
    .run(new Date(base).toISOString(), old.ref);
  const success = {};
  for (let i = 0; i < 210; i += 1) {
    success[`k${i}`] = {
      ref: `MV-XMDONE${i}`, userId: UID, username: 'buyer', name: 'ของส่งแล้ว',
      price: 10, status: 'success', createdAt: base + (i + 1) * 60000
    };
  }
  fs.writeFileSync(path.join(dataDir, 'orders_success.json'), JSON.stringify(success));
  const history = store.listUserOrderHistory(UID);
  const found = history.orders.find(o => o.ref === old.ref);
  assert.ok(found, 'ใบค้างจ่ายจริงต้องไม่หายเพราะใบปิดแล้วเยอะกว่าเพดานรวม');
  assert.equal(found.status, 'pending_payment');
  assert.equal(isPayableOrder(found), true);
});

test('ใบจำลองค้างเก่าไม่ตกเพดานแหล่งจำลอง และยอดจำลองไม่ปนยอดจ่ายจริง', (t) => {
  const { rootDir, store, dataDir } = makeTempStore();
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  const ledger = createGuildWalletLedger({ db: store.db, dataDir });
  ledger.applyDelta({ guildId: GUILD, userId: UID, deltaSatang: 50000, kind: 'topup', ref: 'TOP-SIM' });
  ledger.claimRoleOrder({
    guildId: GUILD, userId: UID, roleId: ROLE, priceSatang: 5900,
    ref: 'MV-WALLETSIM', roleTitle: 'VIP'
  });
  const testStore = createTestModeStore({ dbPath: path.join(dataDir, 'cat_cards.db') });
  const oldSim = testStore.createTestOrder({
    guildId: GUILD, buyerId: UID, itemTitle: 'ยศจำลองค้างเก่า', roleId: ROLE,
    price: 49, testModeOn: true, idempotencyKey: 'history-sim-old'
  });
  assert.equal(oldSim.ok, true);
  const base = Date.now() - 90 * 60 * 1000;
  const { DatabaseSync } = requireNodeSqlite();
  const simDb = new DatabaseSync(path.join(dataDir, 'cat_cards.db'));
  simDb.prepare('UPDATE test_orders SET created_at = ? WHERE ref = ?')
    .run(new Date(base).toISOString(), oldSim.order.ref);
  for (let i = 0; i < 65; i += 1) {
    const made = testStore.createTestOrder({
      // เซิร์ฟต่างกันทุกใบ ใบจำลองเปิดอยู่ได้ใบเดียวต่อผู้ซื้อต่อเซิร์ฟ
      // ไม่งั้นระบบคืนใบค้างใบเดิมแทนการสร้างใบใหม่
      guildId: String(500000000000000000n + BigInt(i)), buyerId: UID,
      itemTitle: 'ยศจำลองปิดแล้ว', roleId: ROLE,
      price: 49, testModeOn: true, idempotencyKey: `history-sim-fill-${i}`
    });
    assert.equal(made.ok, true);
    simDb.prepare("UPDATE test_orders SET status = 'delivered_test', created_at = ? WHERE ref = ?")
      .run(new Date(base + (i + 1) * 60000).toISOString(), made.order.ref);
  }
  simDb.close();
  const history = store.listUserOrderHistory(UID);
  const found = history.orders.find(o => o.ref === oldSim.order.ref);
  assert.ok(found, 'ใบจำลองที่ยังค้างต้องไม่หายเพราะใบจำลองปิดแล้วเกินเพดาน');
  assert.equal(found.isTest, true);
  assert.equal(found.paidAmount, 0);
  // หน่วยเงินแยกชัด: ยอดจ่ายจริงนับเฉพาะใบไม่จำลอง (59 บาทจากกระเป๋าเซิร์ฟ)
  // ราคาใบจำลอง 49 เป็นยอดจำลอง ห้ามบวกเข้าฝั่งจริงไม่ว่าสถานะไหน
  const realPaid = history.orders.filter(o => !o.isTest)
    .reduce((sum, o) => sum + Number(o.paidAmount || 0), 0);
  assert.equal(realPaid, 59);
  assert.equal(history.orders.filter(o => o.isTest)
    .every(o => Number(o.paidAmount || 0) === 0), true);
});

test('ผู้รับของขวัญเห็นใบในประวัติแต่ไม่เห็นรหัสลับใบเสร็จของคนจ่าย', (t) => {
  const { rootDir, store } = makeTempStore();
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  const order = store.createWebOrder({
    source: 'stock', productId: 'server_pro_bundle',
    contact: '@buyer', discordUserId: UID, verifiedDiscord: true, giftDiscordId: UID2
  });
  const payer = store.listUserOrderHistory(UID).orders.find(o => o.ref === order.ref);
  const recipient = store.listUserOrderHistory(UID2).orders.find(o => o.ref === order.ref);
  assert.ok(payer && recipient, 'ทั้งคนจ่ายและผู้รับต้องเห็นใบของขวัญใบเดียวกัน');
  assert.equal(payer.receiptSecret, order.receiptSecret);
  assert.equal(recipient.receiptSecret, '', 'รหัสลับเป็นของคนจ่าย ผู้รับห้ามได้ไปจากประวัติ');
  // รหัสบัญชีใกล้เคียงหรือขึ้นต้นเหมือนกันห้ามจับคู่ปน
  assert.equal(store.listUserOrderHistory(`${UID}0`).orders.length, 0);
  assert.equal(store.listUserOrderHistory(UID.slice(0, 17)).orders.length, 0);
});
