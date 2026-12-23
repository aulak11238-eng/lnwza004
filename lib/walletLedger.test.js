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
    const first = store.recordWalletTopup(UID, 120, 'VOUCHER-ABC', 'เติมซองจำลอง');
    assert.equal(first.balance, 120);
    const retry = store.recordWalletTopup(UID, 120, 'VOUCHER-ABC', 'เติมซองจำลอง');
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
      guildId: '333333333333333333',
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

test('เครดิต TEST ยังแยกยอดจำลองได้หลังย้าย SQLite', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    const credit = store.adjustBotBalance(UID, 200);
    store.recordWalletTransaction({
      discordUserId: UID, kind: 'admin_credit', amount: 200,
      balanceAfter: credit.balance, ref: 'ADMIN', note: '[TEST] เครดิตจำลอง'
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
      ref: 'CHK-CROSS', note: 'โบนัสเช็กอินรายวัน (ต่อเนื่องวันที่ 2)'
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

test('รายการเงินเก่าไม่มีคีย์ถูกเติมคีย์ตอนเปิดฐาน ซองเดิมและคืนเงินเดิมชนคีย์เดิม', () => {
  const { rootDir, botDir, dataDir } = makeDirs();
  try {
    fs.writeFileSync(path.join(dataDir, 'balance.json'), JSON.stringify({ [UID]: 300 }));
    const legacyDb = new DatabaseSync(path.join(dataDir, 'meovv.db'));
    legacyDb.exec(`CREATE TABLE wallet_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, discord_user_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'topup', amount REAL NOT NULL DEFAULT 0,
      balance_after REAL NOT NULL DEFAULT 0, ref TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`);
    const ins = legacyDb.prepare(
      'INSERT INTO wallet_transactions (discord_user_id, kind, amount, balance_after, ref, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    ins.run(UID, 'topup', 120, 120, 'OLDVOUCHER9', 'เติมซองรอบเก่า', '2026-12-01T00:00:00.000Z');
    ins.run(UID, 'purchase', -50, 70, 'MV-OLDORDER', 'หักออเดอร์รอบเก่า', '2026-12-01T01:00:00.000Z');
    ins.run(UID, 'refund', 50, 120, 'MV-OLDORDER', 'คืนเงินรอบเก่า', '2026-12-01T02:00:00.000Z');
    ins.run(UID, 'admin_credit', 30, 150, 'ADMIN', 'แอดมินเติมรอบเก่า', '2026-12-01T03:00:00.000Z');
    legacyDb.close();

    const store = createStoreManager(rootDir, botDir);
    const keys = store.db.prepare(
      'SELECT kind, idempotency_key FROM wallet_transactions ORDER BY id ASC'
    ).all().map(r => `${r.kind}:${r.idempotency_key}`);
    assert.ok(keys.includes('topup:topup:OLDVOUCHER9'));
    assert.ok(keys.some(k => k.startsWith('purchase:wallet-pay-legacy:MV-OLDORDER:')));
    assert.ok(keys.includes('refund:order-refund:MV-OLDORDER'));
    assert.ok(keys.some(k => k.startsWith('admin_credit:admin-adjust-legacy:')));

    // ซองเก่าเติมซ้ำไม่ได้แม้เปิดร้านใหม่ (รีสตาร์ต) ยอดไม่ขยับ
    const reopened = createStoreManager(rootDir, botDir);
    const retry = reopened.recordWalletTopup(UID, 120, 'OLDVOUCHER9');
    assert.equal(retry.duplicate, true);
    assert.equal(reopened.getUserBalance(UID), 300);
    assert.throws(() => reopened.recordWalletTopup(UID, 10, ''), /รหัสซอง/);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('แอดมินปรับยอดเลขอ้างอิงเดิมกดซ้ำยอดไม่ขยับ โชว์ผลเดิม เลขเดิมยอดต่างต้องปฏิเสธ', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    const meta = {
      kind: 'admin_credit', ref: 'ADJ-test-1001', note: 'ชดเชยลูกค้า',
      idempotencyKey: 'admin-adjust:ADJ-test-1001'
    };
    const first = store.adjustBotBalance(UID, 100, meta);
    assert.equal(first.duplicate, false);
    assert.equal(first.previous, 0);
    assert.equal(first.resultBalance, 100);

    // ยอดขยับจากรายการอื่นแล้ว กดรายการเดิมซ้ำต้องโชว์ผลเดิมและไม่เติมซ้ำ
    store.adjustBotBalance(UID, -40, { kind: 'purchase', ref: 'MV-SPEND', note: 'ใช้จ่ายจำลอง' });
    const retry = store.adjustBotBalance(UID, 100, meta);
    assert.equal(retry.duplicate, true);
    assert.equal(retry.previous, 0);
    assert.equal(retry.resultBalance, 100);
    assert.equal(retry.currentBalance, 60);
    assert.equal(store.getUserBalance(UID), 60);
    assert.equal(store.listWalletTransactions(UID, 10).filter(t => t.ref === 'ADJ-test-1001').length, 1);

    assert.throws(
      () => store.adjustBotBalance(UID, 101, meta),
      err => err.code === 'WALLET_IDEMPOTENCY_CONFLICT'
    );
    assert.equal(store.getUserBalance(UID), 60);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('คืนเงินออเดอร์กดซ้ำคืนผลเดิมยอดไม่ขยับ ออเดอร์เก่าคืนค้างไว้ไม่คืนซ้ำ', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    store.upsertStockProduct({
      id: 'refund_item', title: 'สินค้าคืนเงินจำลอง', category: 'service',
      price: 80, unlimited: true, description: 'เทสต์จำลอง'
    });
    store.adjustBotBalance(UID, 200);
    const order = store.createWebOrder({
      source: 'stock', productId: 'refund_item', contact: '@buyer', discordUserId: UID
    });
    store.payOrderWithWallet(order.ref, UID);
    assert.equal(store.getUserBalance(UID), 120);

    const refunded = store.refundOrderToWallet(order.ref, 'ลูกค้าขอคืน', { requestRef: 'RF-test-0001' });
    assert.equal(refunded.duplicate, false);
    assert.equal(refunded.refundAmount, 80);
    assert.equal(store.getUserBalance(UID), 200);

    const again = store.refundOrderToWallet(order.ref, 'กดซ้ำ', { requestRef: 'RF-test-0001' });
    assert.equal(again.duplicate, true);
    assert.equal(again.refundAmount, 80);
    assert.equal(store.getUserBalance(UID), 200);
    assert.equal(store.listWalletTransactions(UID, 20).filter(t => t.kind === 'refund').length, 1);
    const refundKey = store.db.prepare(
      "SELECT idempotency_key FROM wallet_transactions WHERE kind = 'refund' AND ref = ?"
    ).get(order.ref);
    assert.equal(refundKey.idempotency_key, `order-refund:${order.ref}`);

    // ออเดอร์เก่า: รุ่นก่อนคืนยอดเข้ากระเป๋าแล้วแต่เครื่องดับก่อนติดธงคืนเงิน
    const legacyOrder = store.createWebOrder({
      source: 'stock', productId: 'refund_item', contact: '@buyer', discordUserId: UID
    });
    store.payOrderWithWallet(legacyOrder.ref, UID);
    assert.equal(store.getUserBalance(UID), 120);
    store.adjustBotBalance(UID, 80, {
      kind: 'refund', ref: legacyOrder.ref, note: 'คืนเงินรอบเก่า (จำลองค้าง)'
    });
    assert.equal(store.getUserBalance(UID), 200);
    assert.equal(store.getOrderRaw(legacyOrder.ref).refundedAt, '');

    const recovered = store.refundOrderToWallet(legacyOrder.ref, 'แอดมินกดคืนซ้ำ');
    assert.equal(recovered.duplicate, true);
    assert.equal(recovered.refundAmount, 80);
    assert.equal(store.getUserBalance(UID), 200, 'ยอดที่คืนไปแล้วต้องไม่เข้าซ้ำ');
    assert.ok(store.getOrderRaw(legacyOrder.ref).refundedAt);
    assert.equal(store.getOrderRaw(legacyOrder.ref).status, 'cancelled');
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ออเดอร์เก่าหักค้างบางส่วน กดจ่ายต่อหักเฉพาะส่วนที่ขาดและแถวเดิมมีคีย์', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    store.upsertStockProduct({
      id: 'partial_item', title: 'สินค้าหักค้างจำลอง', category: 'service',
      price: 100, unlimited: true, description: 'เทสต์จำลอง'
    });
    store.adjustBotBalance(UID, 200);
    const order = store.createWebOrder({
      source: 'stock', productId: 'partial_item', contact: '@buyer', discordUserId: UID
    });
    // รุ่นเก่าหักไป 30 แล้วเครื่องดับก่อนปิดออเดอร์ ไม่มีคีย์กันซ้ำ
    store.adjustBotBalance(UID, -30, { kind: 'purchase', ref: order.ref, note: 'หักค้างจำลอง' });
    store.db.prepare(
      "UPDATE wallet_transactions SET idempotency_key = '' WHERE kind = 'purchase' AND ref = ?"
    ).run(order.ref);
    assert.equal(store.getUserBalance(UID), 170);

    const paid = store.payOrderWithWallet(order.ref, UID);
    assert.equal(paid.debitAmount, 70, 'หักเฉพาะส่วนที่ยังขาด');
    assert.equal(paid.order.paidAmount, 100);
    assert.equal(store.getUserBalance(UID), 100);
    const purchases = store.db.prepare(
      "SELECT amount_satang, idempotency_key FROM wallet_transactions WHERE kind = 'purchase' AND ref = ? ORDER BY id ASC"
    ).all(order.ref);
    assert.equal(purchases.length, 2);
    assert.ok(purchases[0].idempotency_key.startsWith(`wallet-pay-legacy:${order.ref}:`));
    assert.equal(purchases[1].idempotency_key, `wallet-pay:${order.ref}:0`);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ซองเดิมปิดออเดอร์ใบเดิมซ้ำยอดไม่เพิ่ม ใช้กับออเดอร์อื่นไม่ได้', () => {
  const { rootDir, botDir } = makeDirs();
  try {
    const store = createStoreManager(rootDir, botDir);
    store.upsertStockProduct({
      id: 'voucher_item', title: 'สินค้าซองจำลอง', category: 'service',
      price: 100, unlimited: true, description: 'เทสต์จำลอง'
    });
    const order = store.createWebOrder({
      source: 'stock', productId: 'voucher_item', contact: '@buyer', discordUserId: UID
    });
    const partial = store.recordVoucherOrderPayment(order.ref, 40, 'VOUCHER-ORDER-1', 'voucher');
    assert.equal(partial.paidAmount, 40);
    const retry = store.recordVoucherOrderPayment(order.ref, 40, 'VOUCHER-ORDER-1', 'voucher');
    assert.equal(retry.duplicate, true);
    assert.equal(retry.paidAmount, 40, 'ซองเดิมต้องไม่บวกยอดซ้ำ');

    const other = store.createWebOrder({
      source: 'stock', productId: 'voucher_item', contact: '@buyer', discordUserId: UID
    });
    assert.throws(
      () => store.recordVoucherOrderPayment(other.ref, 40, 'VOUCHER-ORDER-1', 'voucher'),
      /ใช้กับออเดอร์อื่น/
    );
    assert.equal(store.getOrderRaw(other.ref).paidAmount, 0);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('บอทจองซองและเติมกระเป๋าหลักด้วยคีย์เดียวกับเว็บ กดซ้ำไม่เข้าเงินสองรอบ', () => {
  const { rootDir, botDir, dataDir } = makeDirs();
  try {
    const script = `
      const store = require(${JSON.stringify(path.join(process.cwd(), 'bot/XM_SYSTEM/XM_Store.js'))});
      const uid = ${JSON.stringify(UID)};
      const code = 'BOTVOUCHER99';
      const claimed = store.ClaimVoucher({ code, source: 'discord_wallet_topup', discordUserId: uid });
      console.log('claim', claimed.state);
      const again = store.ClaimVoucher({ code, source: 'discord_wallet_topup', discordUserId: uid });
      console.log('claim-again', again.state);
      store.CompleteVoucherClaim({ code, amountSatang: 9000, payer: 'มะลิ', source: 'discord_wallet_topup', discordUserId: uid });
      const credited = store.AddBalanceDetailed(uid, 90, {
        kind: 'topup', ref: code, note: 'เติมซองผ่านบอทจำลอง', idempotencyKey: 'topup:' + code
      });
      console.log('credit', credited.duplicate, credited.currentBalance);
      const retry = store.AddBalanceDetailed(uid, 90, {
        kind: 'topup', ref: code, note: 'เติมซองผ่านบอทจำลอง', idempotencyKey: 'topup:' + code
      });
      console.log('retry', retry.duplicate, retry.currentBalance, retry.resultBalance);
      const adj = store.AddBalanceDetailed(uid, 10, {
        kind: 'admin_credit', ref: 'BOT-123456789', note: 'แอดมินเติมจำลอง',
        idempotencyKey: 'admin-adjust:BOT-123456789'
      });
      const adjRetry = store.AddBalanceDetailed(uid, 10, {
        kind: 'admin_credit', ref: 'BOT-123456789', note: 'แอดมินเติมจำลอง',
        idempotencyKey: 'admin-adjust:BOT-123456789'
      });
      console.log('admin', adj.duplicate, adjRetry.duplicate, store.GetBalance(uid));
    `;
    const out = execFileSync(process.execPath, ['-e', script], {
      env: { ...process.env, MEOVV_XM_DATA_DIR: dataDir },
      encoding: 'utf8'
    });
    assert.match(out, /claim claimed/);
    assert.match(out, /claim-again in_progress/);
    assert.match(out, /credit false 90/);
    assert.match(out, /retry true 90 90/);
    assert.match(out, /admin false true 100/);

    const store = createStoreManager(rootDir, botDir);
    assert.equal(store.getUserBalance(UID), 100);
    assert.equal(store.listWalletTransactions(UID, 10).filter(t => t.kind === 'topup').length, 1);
    assert.equal(store.reconcileWallet().ok, true);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('คีย์กันซ้ำยอดเท่ากันแต่คนละออเดอร์หรือชนิดรายการ ต้องชนกันไม่คืนผลสำเร็จหลอก', async () => {
  const { createWalletLedger, toSatang } = (await import('./walletLedger.cjs')).default;
  assert.equal(toSatang(1.005), 101);
  assert.equal(toSatang(-1.005), -101);
  const { rootDir, dataDir } = makeDirs();
  try {
    const db = new DatabaseSync(path.join(dataDir, 'meovv.db'));
    const wallet = createWalletLedger({ db, dataDir });
    wallet.applyDelta({ userId: UID, deltaSatang: 10000, kind: 'topup', ref: 'V1', idempotencyKey: 'topup:V1' });
    const paid = wallet.applyDelta({
      userId: UID, deltaSatang: -5000, kind: 'purchase', ref: 'MV-AAA', idempotencyKey: 'pay-key'
    });
    assert.equal(paid.balanceSatang, 5000);
    // กดซ้ำใบเดิมเป๊ะ คืนผลเดิมยอดไม่ขยับ
    const retry = wallet.applyDelta({
      userId: UID, deltaSatang: -5000, kind: 'purchase', ref: 'MV-AAA', idempotencyKey: 'pay-key'
    });
    assert.equal(retry.duplicate, true);
    assert.equal(wallet.getBalanceSatang(UID), 5000);
    // คีย์เดิมยอดเท่ากันแต่เป็นออเดอร์อีกใบ ต้องปฏิเสธ ไม่บอกว่าจ่ายแล้ว
    assert.throws(
      () => wallet.applyDelta({
        userId: UID, deltaSatang: -5000, kind: 'purchase', ref: 'MV-BBB', idempotencyKey: 'pay-key'
      }),
      err => err.code === 'WALLET_IDEMPOTENCY_CONFLICT'
    );
    assert.throws(
      () => wallet.applyDelta({
        userId: UID, deltaSatang: -5000, kind: 'admin_debit', ref: 'MV-AAA', idempotencyKey: 'pay-key'
      }),
      err => err.code === 'WALLET_IDEMPOTENCY_CONFLICT'
    );
    assert.equal(wallet.getBalanceSatang(UID), 5000);
    assert.equal(wallet.reconciliation().ok, true);
    db.close();
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('บันทึกประวัติเช็กอินซ้ำและข้ามตัวจัดการ ไม่เกิดแถวที่สอง ผลรวมตรงยอด', async () => {
  const { createWalletLedger } = (await import('./walletLedger.cjs')).default;
  const { rootDir, dataDir } = makeDirs();
  try {
    const db = new DatabaseSync(path.join(dataDir, 'meovv.db'));
    const walletA = createWalletLedger({ db, dataDir });
    const credit = walletA.applyDelta({ userId: UID, deltaSatang: 300 });
    // ตัวจัดการอีกตัวบนฐานเดียวกัน (คนละโปรเซสในงานจริง) บันทึกประวัติตามหลัง
    const walletB = createWalletLedger({ db, dataDir });
    const txId = walletB.recordTransaction({
      userId: UID, kind: 'checkin', amountSatang: 300,
      balanceAfterSatang: credit.balanceSatang, ref: 'CHK-2026-12-22',
      note: 'โบนัสเช็กอินรายวัน'
    });
    // บันทึกซ้ำเป๊ะอีกครั้ง ต้องคืนแถวเดิม ไม่เพิ่มแถวประวัติ
    const again = walletB.recordTransaction({
      userId: UID, kind: 'checkin', amountSatang: 300,
      balanceAfterSatang: credit.balanceSatang, ref: 'CHK-2026-12-22',
      note: 'โบนัสเช็กอินรายวัน'
    });
    assert.equal(again, txId);
    const tx = walletA.listTransactions(UID, 10);
    assert.equal(tx.length, 1);
    assert.equal(tx[0].kind, 'checkin');
    assert.equal(tx[0].kindLabelTh, 'โบนัสเช็กอินรายวัน');
    assert.equal(tx[0].amountSatang, 300);
    assert.equal(tx[0].balanceAfterSatang, 300);
    assert.equal(walletA.reconciliation().ok, true);
    db.close();
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('กระทบยอดเห็นประวัติลอยที่ไม่มีแถวบัญชีเป็นส่วนต่าง ไม่กลบเป็นยอดตรง', async () => {
  const { createWalletLedger } = (await import('./walletLedger.cjs')).default;
  const { rootDir, dataDir } = makeDirs();
  try {
    const db = new DatabaseSync(path.join(dataDir, 'meovv.db'));
    const wallet = createWalletLedger({ db, dataDir });
    wallet.applyDelta({ userId: UID, deltaSatang: 1000, kind: 'topup', ref: 'V9' });
    // ประวัติอย่างเดียวของอีกบัญชี ไม่มีแถวยอดรองรับ
    wallet.recordTransaction({
      userId: UID2, kind: 'checkin', amountSatang: 300, balanceAfterSatang: 300, ref: 'CHK-LOOSE'
    });
    const report = wallet.reconciliation();
    assert.equal(report.ok, false);
    const loose = report.accounts.find(a => a.discordUserId === UID2);
    assert.ok(loose);
    assert.equal(loose.balanceSatang, 0);
    assert.equal(loose.ledgerTotalSatang, 300);
    assert.equal(loose.diffSatang, -300);
    db.close();
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
