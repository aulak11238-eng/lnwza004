import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createStoreManager } from './store.js';

// เทสต์เงินจำลองทั้งหมด ใช้โฟลเดอร์ชั่วคราว ไม่แตะข้อมูลจริง
function makeDirs() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-wallet-test-'));
  const botDir = path.join(rootDir, 'bot');
  const dataDir = path.join(botDir, 'XM_DATA');
  fs.mkdirSync(dataDir, { recursive: true });
  return { rootDir, botDir, dataDir };
}

const UID = '111111111111111111';
const UID2 = '222222222222222222';

test('ย้ายยอด balance.json เดิมเข้า SQLite ไม่หาย ประวัติเก่าอยู่ครบ เปิดซ้ำไม่ย้ายซ้ำ', () => {
  const { rootDir, botDir, dataDir } = makeDirs();
  try {
    fs.writeFileSync(path.join(dataDir, 'balance.json'), JSON.stringify({
      [UID]: 250.75,
      [UID2]: 0,
      'junk-key': 999
    }));
    // ประวัติเก่าก่อนย้าย (ยังไม่มีคอลัมน์สตางค์/คีย์กันซ้ำ)
    const legacyDb = new DatabaseSync(path.join(dataDir, 'meovv.db'));
    legacyDb.exec(`CREATE TABLE wallet_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, discord_user_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'topup', amount REAL NOT NULL DEFAULT 0,
      balance_after REAL NOT NULL DEFAULT 0, ref TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`);
    legacyDb.prepare('INSERT INTO wallet_transactions (discord_user_id, kind, amount, balance_after, ref, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(UID, 'topup', 250.75, 250.75, 'OLDVOUCHER', 'เติมเงินรอบเก่า', '2026-12-01T00:00:00.000Z');
    legacyDb.close();

    const store = createStoreManager(rootDir, botDir);
    assert.equal(store.getUserBalance(UID), 250.75);
    assert.equal(store.getUserBalance(UID2), 0);
    assert.equal(store.getWalletStatus().migrated, true);
    assert.equal(store.getWalletStatus().accounts, 2);
    assert.equal(store.getWalletStatus().totalBalance, 250.75);

    const tx = store.listWalletTransactions(UID, 10);
    assert.ok(tx.some(t => t.kind === 'opening_balance' && t.amount === 250.75 && t.balanceAfter === 250.75));
    assert.ok(tx.some(t => t.ref === 'OLDVOUCHER'), 'ประวัติเก่าต้องไม่หาย');

    // ไฟล์เดิมถูกเก็บเป็นสำเนาก่อนย้าย และ balance.json ปัจจุบันเป็นสำเนาจาก SQLite
    const backup = JSON.parse(fs.readFileSync(path.join(dataDir, 'balance.json.pre-sqlite.bak'), 'utf8'));
    assert.equal(backup['junk-key'], 999);
    const mirror = JSON.parse(fs.readFileSync(path.join(dataDir, 'balance.json'), 'utf8'));
    assert.equal(mirror[UID], 250.75);
    assert.equal(mirror[UID2], 0);

    // เปิดร้านใหม่บนข้อมูลเดิม ยอดต้องเท่าเดิม ไม่บวกยอดเปิดซ้ำ
    const reopened = createStoreManager(rootDir, botDir);
    assert.equal(reopened.getUserBalance(UID), 250.75);
    assert.equal(
      reopened.listWalletTransactions(UID, 20).filter(t => t.kind === 'opening_balance').length,
      1
    );
    assert.equal(reopened.reconcileWallet().ok, true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ปรับยอดพร้อมประวัติแถวเดียว ยอดไม่พอไม่ขยับและไม่มีประวัติเพิ่ม', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    const out = store.adjustBotBalance(UID, 100.25);
    store.recordWalletTransaction({
      discordUserId: UID, kind: 'admin_credit', amount: 100.25,
      balanceAfter: out.balance, ref: 'ADMIN', note: 'แอดมินเติมให้'
    });
    const tx = store.listWalletTransactions(UID, 10);
    assert.equal(tx.length, 1, 'adjust + record ต้องเป็นประวัติแถวเดียว');
    assert.equal(tx[0].kind, 'admin_credit');
    assert.equal(tx[0].ref, 'ADMIN');
    assert.equal(tx[0].amount, 100.25);
    assert.equal(tx[0].balanceAfter, 100.25);

    assert.throws(() => store.adjustBotBalance(UID, -100.26), /ยอดเงินคงเหลือไม่พอ/);
    assert.equal(store.getUserBalance(UID), 100.25);
    assert.equal(store.listWalletTransactions(UID, 10).length, 1);
    assert.equal(store.reconcileWallet().ok, true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('เติมซองเดิมซ้ำไม่เข้าเงินสองรอบ คีย์ชนยอดอื่นหรือคนอื่นต้องปฏิเสธ', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    const first = store.recordWalletTopup(UID, 120, 'VOUCHER-ABC', 'เติมซองทดสอบจำลอง');
    assert.equal(first.balance, 120);
    const retry = store.recordWalletTopup(UID, 120, 'VOUCHER-ABC', 'เติมซองทดสอบจำลอง');
    assert.equal(retry.duplicate, true);
    assert.equal(retry.balance, 120);
    assert.equal(store.getUserBalance(UID), 120);
    assert.equal(store.listWalletTransactions(UID, 10).filter(t => t.kind === 'topup').length, 1);

    assert.throws(
      () => store.recordWalletTopup(UID, 121, 'VOUCHER-ABC'),
      err => err.code === 'WALLET_IDEMPOTENCY_CONFLICT'
    );
    assert.throws(
      () => store.recordWalletTopup(UID2, 120, 'VOUCHER-ABC'),
      err => err.code === 'WALLET_IDEMPOTENCY_CONFLICT'
    );
    assert.throws(() => store.recordWalletTopup(UID, -50, 'VOUCHER-NEG'), /มากกว่า 0/);
    assert.equal(store.getUserBalance(UID), 120);
    assert.equal(store.getUserBalance(UID2), 0);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('สร้างออเดอร์แพ็กด้วยคีย์เดิมได้ใบเดิม จ่ายกระเป๋าครั้งเดียว ประวัติตรงยอด', () => {
  const { rootDir, botDir, dataDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    const pack = store.listPublicStock().find(p => p.id === 'plan_pro_30d');
    assert.ok(pack, 'ต้องมีแพ็ก Pro ในแคตตาล็อก');
    store.recordWalletTopup(UID, pack.price + 10, 'VOUCHER-PACK');

    const input = {
      source: 'stock',
      productId: 'plan_pro_30d',
      contact: '@buyer',
      discordUserId: UID,
      verifiedDiscord: true,
      idempotencyKey: 'checkout-attempt-0001'
    };
    const first = store.createWebOrder(input);
    const retry = store.createWebOrder(input);
    assert.equal(retry.ref, first.ref);
    assert.equal(retry.receiptSecret, first.receiptSecret);
    assert.equal(retry.duplicate, true);
    assert.equal(store.readWebOrders().filter(o => o.ref === first.ref).length, 1);
    assert.equal(store.readWebOrders().length, 1, 'กดซ้ำต้องไม่เกิดออเดอร์ใบที่สอง');

    // คีย์เดิมแต่เปลี่ยนสินค้า = ชนกัน ปฏิเสธ
    assert.throws(
      () => store.createWebOrder({ ...input, productId: 'studio_card_set' }),
      err => err.code === 'IDEMPOTENCY_CONFLICT'
    );
    // คีย์สั้นเดาง่าย = ปฏิเสธ ไม่เงียบสร้าง
    assert.throws(
      () => store.createWebOrder({ ...input, idempotencyKey: 'short' }),
      err => err.code === 'IDEMPOTENCY_KEY_INVALID'
    );

    const paid = store.payOrderWithWallet(first.ref, UID);
    assert.equal(paid.balance, 10);
    assert.equal(store.getUserBalance(UID), 10);
    const purchases = store.listWalletTransactions(UID, 10).filter(t => t.kind === 'purchase');
    assert.equal(purchases.length, 1);
    assert.equal(purchases[0].ref, first.ref);
    assert.equal(purchases[0].amount, -first.price);

    // สำเนา balance.json ตรงกับ SQLite โค้ดรุ่นเก่าอ่านแล้วยอดถูก (ทางถอยรุ่น)
    const mirror = JSON.parse(fs.readFileSync(path.join(dataDir, 'balance.json'), 'utf8'));
    assert.equal(mirror[UID], 10);
    assert.equal(store.reconcileWallet().ok, true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ไม่ส่งคีย์กันซ้ำ พฤติกรรมเดิมยังสร้างสองใบได้ และออเดอร์ยศเซิร์ฟกันซ้ำได้', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    const a = store.createWebOrder({ source: 'stock', productId: 'studio_card_set', contact: '@a', discordUserId: UID });
    const b = store.createWebOrder({ source: 'stock', productId: 'studio_card_set', contact: '@a', discordUserId: UID });
    assert.notEqual(a.ref, b.ref);

    const guildId = '777777777777777777';
    const roleId = '888888888888888888';
    store.saveGuildSettings(guildId, {
      walletPhone: '0961112222',
      roleShopItems: [{ roleId, title: 'VIP Guild', price: 79, description: 'ยศ' }]
    });
    const guildInput = {
      guildId, roleId, contact: '@fan', discordUserId: UID,
      idempotencyKey: 'guild-checkout-0001'
    };
    const g1 = store.createGuildRoleOrder(guildInput);
    const g2 = store.createGuildRoleOrder(guildInput);
    assert.equal(g2.ref, g1.ref);
    assert.equal(g2.duplicate, true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('เครดิต TEST ยังแยกยอดทดสอบได้หลังย้าย SQLite', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    const credit = store.adjustBotBalance(UID, 200);
    store.recordWalletTransaction({
      discordUserId: UID, kind: 'admin_credit', amount: 200,
      balanceAfter: credit.balance, ref: 'ADMIN', note: '[TEST] เครดิตทดสอบจำลอง'
    });
    assert.equal(store.testCreditBalance(UID), 200);
    const order = store.createWebOrder({
      source: 'stock', productId: 'studio_card_set', contact: '@tester', discordUserId: UID
    });
    const paid = store.payOrderWithWallet(order.ref, UID);
    assert.equal(paid.testCreditUsed, order.price);
    assert.equal(store.getOrderRaw(order.ref).isTest, true);
    assert.equal(store.testCreditBalance(UID), Math.round((200 - order.price) * 100) / 100);
    assert.equal(store.reconcileWallet().ok, true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('balance.json เสีย รายการเงินหยุดแต่เว็บเปิดได้ แก้ไฟล์แล้วเดินต่อยอดเดิม', () => {
  const { rootDir, botDir, dataDir } = makeDirs();
  try {
    fs.writeFileSync(path.join(dataDir, 'balance.json'), '{broken json');
    const store = createStoreManager(rootDir, botDir);
    assert.throws(() => store.getUserBalance(UID), /balance\.json เสีย/);
    assert.ok(fs.readdirSync(dataDir).some(name => name.startsWith('balance.json.corrupt-')));

    fs.writeFileSync(path.join(dataDir, 'balance.json'), JSON.stringify({ [UID]: 77.5 }));
    assert.equal(store.getUserBalance(UID), 77.5);
    assert.equal(store.getWalletStatus().migrated, true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('บอท XM_Store ใช้ยอด SQLite เดียวกับเว็บ ไม่เขียนทับกัน', () => {
  const { rootDir, botDir, dataDir } = makeDirs();
  try {
    fs.writeFileSync(path.join(dataDir, 'balance.json'), JSON.stringify({ [UID]: 50 }));
    const script = `
      const store = require(${JSON.stringify(path.join(process.cwd(), 'bot/XM_SYSTEM/XM_Store.js'))});
      const uid = ${JSON.stringify(UID)};
      console.log('start', store.GetBalance(uid));
      const after = store.AddBalance(uid, 30);
      store.RecordWalletTx({ userId: uid, kind: 'topup', amount: 30, balanceAfter: after, ref: 'BOTVOUCHER', note: 'เติมผ่านบอทจำลอง' });
      console.log('deduct-ok', store.DeductBalance(uid, 80));
      console.log('deduct-poor', store.DeductBalance(uid, 1));
      console.log('end', store.GetBalance(uid));
    `;
    const out = execFileSync(process.execPath, ['-e', script], {
      env: { ...process.env, MEOVV_XM_DATA_DIR: dataDir },
      encoding: 'utf8'
    });
    assert.match(out, /start 50/);
    assert.match(out, /deduct-ok true/);
    assert.match(out, /deduct-poor false/);
    assert.match(out, /end 0/);

    const store = createStoreManager(rootDir, botDir);
    assert.equal(store.getUserBalance(UID), 0);
    const tx = store.listWalletTransactions(UID, 10);
    assert.equal(tx.filter(t => t.kind === 'topup' && t.ref === 'BOTVOUCHER').length, 1);
    assert.equal(tx.filter(t => t.kind === 'opening_balance').length, 1);
    assert.equal(store.reconcileWallet().ok, true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('กดซื้อซ้ำทาง Discord ที่ยืนยันตัวแล้วแต่ไม่มีคีย์ ได้ใบเดิม ไม่จองสต็อกซ้ำ', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    const input = {
      source: 'stock', productId: 'studio_card_set', contact: 'buyer',
      discordUserId: UID, verifiedDiscord: true, note: 'ซื้อผ่านปุ่มใน Discord'
    };
    const first = store.createWebOrder(input);
    const retry = store.createWebOrder(input);
    assert.equal(retry.ref, first.ref);
    assert.equal(retry.duplicate, true);
    assert.equal(store.readWebOrders().length, 1);

    // จ่ายใบแรกจบแล้ว ซื้อชิ้นเดิมรอบใหม่ได้ ไม่โดนตัวกันซ้ำระยะสั้นขวาง
    store.recordWalletTopup(UID, first.price + 5, 'VOUCHER-REBUY');
    store.payOrderWithWallet(first.ref, UID);
    const second = store.createWebOrder(input);
    assert.notEqual(second.ref, first.ref);
    assert.equal(second.duplicate, undefined);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ร้านยศกดซ้ำโดยไม่มีคีย์แต่ยืนยันตัวแล้ว ได้ใบเดิม', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    const guildId = '777777777777777777';
    const roleId = '888888888888888888';
    store.saveGuildSettings(guildId, {
      walletPhone: '0961112222',
      roleShopItems: [{ roleId, title: 'VIP Guild', price: 79, description: 'ยศ' }]
    });
    const input = { guildId, roleId, contact: 'fan', discordUserId: UID, verifiedDiscord: true };
    const first = store.createGuildRoleOrder(input);
    const retry = store.createGuildRoleOrder(input);
    assert.equal(retry.ref, first.ref);
    assert.equal(retry.duplicate, true);
    assert.equal(store.readWebOrders().length, 1);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('คีย์เดิมหลังออเดอร์ถูกยกเลิก สั่งใหม่ได้ใบใหม่ ไม่คืนใบที่จ่ายต่อไม่ได้', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    const input = {
      source: 'stock', productId: 'studio_card_set', contact: '@buyer',
      discordUserId: UID, verifiedDiscord: true, idempotencyKey: 'checkout-cancel-0001'
    };
    const first = store.createWebOrder(input);
    store.fulfillWebOrder(first.ref, 'cancelled');
    const retry = store.createWebOrder(input);
    assert.notEqual(retry.ref, first.ref);
    assert.equal(retry.status, 'pending_payment');
    assert.equal(retry.duplicate, undefined);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('เช็กอินขึ้นประวัติกระเป๋าหนึ่งบรรทัด แม้บันทึกประวัติจากอีกโปรเซส', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    const out = store.claimDailyCheckin(UID);
    assert.ok(out.rewardAmount > 0);
    let tx = store.listWalletTransactions(UID, 10);
    const checkins = tx.filter(t => t.kind === 'checkin');
    assert.equal(checkins.length, 1);
    assert.equal(checkins[0].amount, out.rewardAmount);
    assert.equal(checkins[0].balanceAfter, out.balance);
    assert.equal(checkins[0].kindLabelTh, 'โบนัสเช็กอินรายวัน');
    assert.match(checkins[0].ref, /^CHK-\d{4}-\d{2}-\d{2}$/);

    // ปรับยอดจากตัวจัดการหนึ่ง บันทึกประวัติจากอีกตัว (คนละโปรเซสในงานจริง)
    // ต้องติดป้ายลงแถวเดิม ไม่เหลือแถว wallet_credit เปล่าและไม่ซ้ำสองแถว
    const other = createStoreManager(rootDir, botDir);
    const credit = store.adjustBotBalance(UID, 3);
    other.recordWalletTransaction({
      discordUserId: UID, kind: 'checkin', amount: 3, balanceAfter: credit.balance,
      ref: 'CHK-CROSS', note: 'โบนัสเช็คอินรายวัน (ต่อเนื่องวันที่ 2)'
    });
    tx = store.listWalletTransactions(UID, 10);
    assert.equal(tx.filter(t => t.ref === 'CHK-CROSS').length, 1);
    assert.equal(tx.some(t => t.kind === 'wallet_credit'), false);
    assert.equal(store.reconcileWallet().ok, true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ตรวจคูปองคืนก้อน appliedCoupon ชุดเดียว ใช้ไม่ได้คืน null', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    store.upsertCoupon({ code: 'CART10', discountType: 'percent', discountValue: 10, minSpend: 0, maxUses: 50, active: true });
    const ok = store.previewCoupon({ code: ' cart10 ', price: 200 });
    assert.equal(ok.valid, true);
    assert.deepEqual(ok.appliedCoupon, {
      code: 'CART10', discountType: 'percent', discountValue: 10,
      minSpend: 0, maxDiscount: 0, originalPrice: 200,
      discountAmount: 20, finalPrice: 180
    });
    const bad = store.previewCoupon({ code: 'NOPE404', price: 200 });
    assert.equal(bad.valid, false);
    assert.equal(bad.appliedCoupon, null);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
