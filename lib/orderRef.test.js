// เลขออเดอร์ต้องตรงกันสองฝั่ง ทุกทางสร้างออเดอร์ใช้เลขชุดเดียวกัน
// ลูกค้าเห็นเลขไหนใน Discord แอดมินค้นเลขนั้นเจอใบเดียวกัน
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  mergeAdminOrders,
  readExtraAdminOrders,
  testOrderForAdminList,
  walletOrderForAdminList,
  xmOrderForAdminList
} from './adminOrderMerge.js';

const require = createRequire(import.meta.url);
const { newOrderRef, topupRefForCode, isOrderRef } = require('./orderRef.cjs');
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
