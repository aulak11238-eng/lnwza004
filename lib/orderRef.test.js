// เลขออเดอร์ต้องตรงกันสองฝั่ง ทุกทางสร้างออเดอร์ใช้เลขชุดเดียวกัน
// ลูกค้าเห็นเลขไหนใน Discord แอดมินค้นเลขนั้นเจอใบเดียวกัน
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  mergeAdminOrders,
  readExtraAdminOrders,
  readTestOrdersFromFile,
  testOrderForAdminList,
  walletOrderForAdminList,
  xmOrderForAdminList
} from './adminOrderMerge.js';

const require = createRequire(import.meta.url);
const { newOrderRef, topupRefForCode, isOrderRef, orderPayPath, orderDueAmount, isPayableOrder, paymentDeadlineAt, paymentDeadlineTextTh, voucherLinkErrorTh } = require('./orderRef.cjs');
const { DatabaseSync } = require('node:sqlite');

const GUILD = '111111111111111111';
const USER = '222222222222222222';
const ROLE = '333333333333333333';

test('เลขออเดอร์จริงรูปแบบเดียว MV- สิบตัว ไม่ซ้ำกัน', () => {
  const refs = new Set(Array.from({ length: 200 }, () => newOrderRef()));
  assert.equal(refs.size, 200);
  for (const ref of refs) {
    assert.match(ref, /^MV-[A-F0-9]{10}$/);
    assert.equal(isOrderRef(ref), true);
  }
});

test('เลขเติมเงินซองใบเดิมได้เลขเดิม ไม่โชว์รหัสซอง', () => {
  const a = topupRefForCode('VOUCHERCODE123');
  const b = topupRefForCode('VOUCHERCODE123');
  const c = topupRefForCode('VOUCHERCODE999');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^MV-T[A-F0-9]{9}$/);
  assert.equal(a.includes('VOUCHER'), false);
  assert.equal(topupRefForCode(''), '');
});

test('ใบยศกระเป๋าเซิร์ฟเข้าแอดมินเลขเดิม สถานะไทยเดิม', () => {
  const row = walletOrderForAdminList({
    ref: 'MV-ABCDEF1234', guild_id: GUILD, discord_user_id: USER, role_id: ROLE,
    role_title: 'VIP', price_satang: 5900, status: 'granted',
    created_at: '2026-12-22T01:00:00.000Z', updated_at: '2026-12-22T01:01:00.000Z'
  });
  assert.equal(row.ref, 'MV-ABCDEF1234');
  assert.equal(row.status, 'delivered');
  assert.equal(row.statusTh, 'ปิดแล้ว มอบยศแล้ว');
  assert.equal(row.isTest, false);
  assert.equal(row.price, 59);
});

test('ใบร้านปลายทางและใบจำลองเข้าแอดมินเลขเดิม ใบจำลองแยกยอดจริง', () => {
  const xm = xmOrderForAdminList(
    { ref: 'MV-0123456789', userId: USER, username: 'buyer', name: 'สินค้า', price: 99, status: 'success', createdAt: Date.parse('2026-12-22T02:00:00Z') },
    'success'
  );
  assert.equal(xm.ref, 'MV-0123456789');
  assert.equal(xm.status, 'delivered');
  assert.equal(xm.isTest, false);

  const sim = testOrderForAdminList({
    ref: 'TEST-ABC123', guild_id: GUILD, buyer_id: USER, item_title: 'ยศ VIP (จำลอง)',
    price: 59, status: 'delivered_test', created_at: '2026-12-22T03:00:00.000Z'
  });
  assert.equal(sim.ref, 'TEST-ABC123');
  assert.equal(sim.isTest, true);
  assert.equal(sim.paidAmount, 0);
});

test('รวมแอดมินเลขซ้ำเก็บใบเดียว เรียงใหม่สุดก่อน', () => {
  const web = [{ ref: 'MV-AAAAAAAAAA', createdAt: '2026-12-22T01:00:00Z', source: 'stock' }];
  const wallet = [
    { ref: 'MV-AAAAAAAAAA', createdAt: '2026-12-22T01:00:00Z', source: 'discord_wallet' },
    { ref: 'MV-BBBBBBBBBB', createdAt: '2026-12-22T04:00:00Z', source: 'discord_wallet' }
  ];
  const merged = mergeAdminOrders([web, wallet]);
  assert.deepEqual(merged.map(o => o.ref), ['MV-BBBBBBBBBB', 'MV-AAAAAAAAAA']);
  assert.equal(merged[1].source, 'stock');
});

test('อ่านใบยศและใบจำลองจากฐานจริง ตารางไม่มีก็ไม่พัง', () => {
  const db = new DatabaseSync(':memory:');
  assert.deepEqual(readExtraAdminOrders(db), { walletOrders: [], testOrders: [] });
  db.exec(`
    CREATE TABLE guild_role_orders (
      id INTEGER PRIMARY KEY, guild_id TEXT, discord_user_id TEXT, item_id TEXT,
      role_id TEXT, price_satang INTEGER, ref TEXT, status TEXT,
      duration_days INTEGER, role_title TEXT, created_at TEXT, updated_at TEXT
    );
    CREATE TABLE test_orders (
      ref TEXT, guild_id TEXT, buyer_id TEXT, item_title TEXT, role_id TEXT,
      price REAL, status TEXT, created_at TEXT, updated_at TEXT
    );
  `);
  db.prepare('INSERT INTO guild_role_orders VALUES (1, ?, ?, ?, ?, 5900, ?, ?, 0, ?, ?, ?)')
    .run(GUILD, USER, 'vip', ROLE, 'MV-1111111111', 'granted', 'VIP',
      '2026-12-22T01:00:00Z', '2026-12-22T01:00:00Z');
  db.prepare('INSERT INTO test_orders VALUES (?, ?, ?, ?, ?, 59, ?, ?, ?)')
    .run('TEST-XYZ789', GUILD, USER, 'ยศจำลอง', ROLE, 'awaiting_slip',
      '2026-12-22T02:00:00Z', '2026-12-22T02:00:00Z');
  const { walletOrders, testOrders } = readExtraAdminOrders(db);
  assert.equal(walletOrders[0].ref, 'MV-1111111111');
  assert.equal(testOrders[0].ref, 'TEST-XYZ789');
  assert.equal(testOrders[0].isTest, true);
  db.close();
});

test('ใบจำลองอยู่ cat_cards.db คนละไฟล์กับฐานเว็บ แอดมินต้องอ่านไฟล์นั้นด้วย', () => {
  // ต้นเหตุค้นไม่เจอ: ตัวอ่านเดิมหา test_orders ในฐานเว็บอย่างเดียว
  // แต่แผงโหมดจำลองเขียนลง cat_cards.db ตารางในฐานเว็บไม่มีอยู่จริง
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-admin-test-orders-'));
  try {
    const testDbPath = path.join(dir, 'cat_cards.db');
    const testDb = new DatabaseSync(testDbPath);
    testDb.exec(`CREATE TABLE test_orders (
      ref TEXT, guild_id TEXT, buyer_id TEXT, item_title TEXT, role_id TEXT,
      price REAL, status TEXT, created_at TEXT, updated_at TEXT
    );`);
    testDb.prepare('INSERT INTO test_orders VALUES (?, ?, ?, ?, ?, 59, ?, ?, ?)')
      .run('TEST-CATDB1', GUILD, USER, 'ยศจำลอง', ROLE, 'delivered_test',
        '2026-12-22T03:00:00Z', '2026-12-22T03:01:00Z');
    testDb.prepare('INSERT INTO test_orders VALUES (?, ?, ?, ?, ?, 59, ?, ?, ?)')
      .run('TEST-OTHER1', '999999999999999999', USER, 'ยศจำลอง', ROLE, 'awaiting_slip',
        '2026-12-22T03:02:00Z', '2026-12-22T03:02:00Z');
    testDb.close();

    const webDb = new DatabaseSync(':memory:');
    const { testOrders } = readExtraAdminOrders(webDb, 200, { testDbPath });
    assert.deepEqual(testOrders.map(o => o.ref), ['TEST-OTHER1', 'TEST-CATDB1']);
    assert.equal(testOrders[1].isTest, true);
    assert.equal(testOrders[1].paidAmount, 0);
    assert.equal(testOrders[1].statusTh, 'เดินครบวงจำลองแล้ว');
    // หน้าเซิร์ฟอ่านเฉพาะใบของเซิร์ฟนั้น
    assert.deepEqual(
      readTestOrdersFromFile(testDbPath, { guildId: GUILD }).map(o => o.ref),
      ['TEST-CATDB1']);
    // ไฟล์ยังไม่มีก็คืนรายการว่าง ไม่สร้างไฟล์ทิ้งและไม่พัง
    const missing = path.join(dir, 'ยังไม่มี.db');
    assert.deepEqual(readTestOrdersFromFile(missing), []);
    assert.equal(fs.existsSync(missing), false);
    webDb.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ลิงก์จ่ายพาเลขออเดอร์ใบเดิมไปหน้าเช็กออเดอร์ ไม่มีรหัสใบเสร็จในลิงก์', () => {
  assert.equal(orderPayPath('MV-ABCDEF1234'), '/store?tab=orders&order=MV-ABCDEF1234');
  assert.equal(orderPayPath(''), '/store?tab=orders');
  assert.equal(orderPayPath('MV-ABCDEF1234').includes('secret'), false);
});

test('ใบรอจ่ายและใบมัดจำเหลืองวดสุดท้ายจ่ายต่อได้ ใบอื่นไม่โชว์ปุ่มจ่ายซ้ำ', () => {
  assert.equal(isPayableOrder({ status: 'pending_payment', price: 59, paidAmount: 0 }), true);
  assert.equal(orderDueAmount({ price: 59.5, paidAmount: 20 }), 39.5);
  assert.equal(isPayableOrder({
    status: 'paid', price: 200, paidAmount: 100,
    paymentPlan: 'deposit_50', depositPaid: true
  }), true);
  assert.equal(isPayableOrder({ status: 'pending_review', price: 59, paidAmount: 0 }), false);
  assert.equal(isPayableOrder({ status: 'delivered', price: 59, paidAmount: 59 }), false);
  assert.equal(isPayableOrder({ status: 'cancelled', price: 59, paidAmount: 0 }), false);
});

test('ใบจำลองทุกแบบไม่มีปุ่มจ่ายเงินจริง เกณฑ์เซิร์ฟเวอร์ตรงหน้าเว็บ', () => {
  const base = { status: 'pending_payment', price: 59, paidAmount: 0 };
  assert.equal(isPayableOrder({ ...base, isTest: true }), false);
  assert.equal(isPayableOrder({ ...base, is_test: 1 }), false);
  assert.equal(isPayableOrder({ ...base, testReason: 'เซิร์ฟเวอร์เปิดโหมดจำลองอยู่' }), false);
  assert.equal(isPayableOrder({ ...base, paymentMethod: 'เครดิตจำลอง' }), false);
  assert.equal(isPayableOrder({ ...base, source: 'discord_test' }), false);
  assert.equal(isPayableOrder(base), true);
});

test('เส้นตายจ่ายใบจริงนับ 24 ชั่วโมงจากสร้างใบ ใบจำลอง/จ่ายบางส่วน/ส่งสลิปแล้วไม่มีเส้นตายมั่ว', () => {
  const createdAt = '2026-12-22T01:00:00.000Z';
  const pending = { status: 'pending_payment', price: 39, paidAmount: 0, createdAt, source: 'stock' };
  assert.equal(paymentDeadlineAt(pending), '2026-12-23T01:00:00.000Z');
  const text = paymentDeadlineTextTh(pending, Date.parse('2026-12-22T02:30:00.000Z'));
  assert.match(text, /จ่ายต่อก่อน 23 ธ\.ค\. 2569 08:00 เวลาไทย/);
  assert.match(text, /เหลืออีก 22 ชั่วโมง 30 นาที/);
  assert.match(text, /ถูกยกเลิกและคืนสต็อก\/คูปอง/);
  assert.match(paymentDeadlineTextTh(pending, Date.parse('2026-12-23T02:00:00.000Z')), /หมดเวลาจ่ายใบนี้แล้ว/);
  assert.equal(paymentDeadlineAt({ ...pending, isTest: true }), '');
  assert.equal(paymentDeadlineAt({ ...pending, testReason: 'เครดิตจำลอง' }), '');
  assert.equal(paymentDeadlineAt({ ...pending, source: 'discord_test' }), '');
  assert.equal(paymentDeadlineAt({ ...pending, slipRef: 'SLIP-1' }), '');
  assert.equal(paymentDeadlineAt({ ...pending, status: 'pending_review' }), '');
  const partial = { ...pending, paidAmount: 20 };
  assert.equal(paymentDeadlineAt(partial), '');
  assert.match(paymentDeadlineTextTh(partial), /จ่ายบางส่วนแล้ว ไม่มีเส้นตายยกเลิกอัตโนมัติ/);
  assert.equal(orderDueAmount(partial), 19);
});

test('ลิงก์ซองว่าง/ผิดรูปแบบเตือนชัดว่าไม่หักเงิน ลิงก์ถูกผ่าน', () => {
  assert.match(voucherLinkErrorTh('', 'เติมเงิน'), /วางลิงก์ซองอั่งเปาก่อนกดเติมเงิน.*ยังไม่ได้หักเงิน/);
  assert.match(voucherLinkErrorTh('   ', 'ยืนยัน'), /ก่อนกดยืนยัน/);
  assert.match(voucherLinkErrorTh('ไม่ใช่ลิงก์'), /ลิงก์ซองอั่งเปาไม่ถูกต้อง.*ซองยังไม่ถูกใช้/);
  assert.match(voucherLinkErrorTh('https://evil.example/campaign/?v=AbC123xYz789'), /ไม่ถูกต้อง/);
  assert.match(voucherLinkErrorTh('http://gift.truemoney.com/campaign/?v=AbC123xYz789'), /ไม่ถูกต้อง/);
  assert.match(voucherLinkErrorTh('https://gift.truemoney.com/campaign/?v=สั้น'), /ไม่ถูกต้อง/);
  assert.equal(voucherLinkErrorTh('https://gift.truemoney.com/campaign/?v=AbC123xYz789'), '');
});
