// เพดานรายการประวัติตัดเฉพาะใบปิดแล้ว ใบค้างจ่าย/รอตรวจ/เหลืองวดอยู่ครบ
// และใบจำลองแยกยอดจริงเสมอ ราคาใบจำลองไม่ใช่บาทที่จ่ายจริง
import test from 'node:test';
import assert from 'node:assert/strict';
import { isActiveOrderForHistory, mergeAdminOrders, testOrderForAdminList } from './adminOrderMerge.js';

const at = minute => new Date(Date.UTC(2026, 11, 22, 0, minute)).toISOString();

test('รวมประวัติเกินเพดาน ใบค้างเก่าสุดยังอยู่ ใบปิดแล้วตัดจากเก่าสุด', () => {
  const orders = [
    { ref: 'MV-OLD-PENDING', status: 'pending_payment', price: 99, paidAmount: 0, createdAt: at(0) },
    { ref: 'MV-OLD-REVIEW', status: 'pending_review', price: 99, paidAmount: 0, createdAt: at(1) },
    { ref: 'MV-OLD-DEPOSIT', status: 'paid', price: 200, paidAmount: 100, createdAt: at(2) },
    ...Array.from({ length: 10 }, (_, i) => ({
      ref: `MV-DONE-${i}`, status: 'delivered', price: 10, paidAmount: 10, createdAt: at(10 + i)
    }))
  ];
  const merged = mergeAdminOrders([orders], 5);
  assert.deepEqual(merged.map(o => o.ref), [
    'MV-DONE-9', 'MV-DONE-8', 'MV-OLD-DEPOSIT', 'MV-OLD-REVIEW', 'MV-OLD-PENDING'
  ]);
});

test('ใบค้างเยอะกว่าเพดานก็คืนครบ ไม่ตัดใบที่ต้องจ่ายต่อทิ้ง', () => {
  const orders = Array.from({ length: 8 }, (_, i) => ({
    ref: `MV-PENDING-${i}`, status: 'pending_payment', price: 10, paidAmount: 0, createdAt: at(i)
  }));
  assert.equal(mergeAdminOrders([orders], 3).length, 8);
  assert.equal(isActiveOrderForHistory({ status: 'paid', price: 100, paidAmount: 100 }), false);
  assert.equal(isActiveOrderForHistory({ status: 'cancelled', price: 100, paidAmount: 0 }), false);
});

test('ใบจำลองยอดจ่ายจริงเป็นศูนย์ทุกสถานะ ไม่นับเป็นบาทจริง', () => {
  for (const status of ['awaiting_slip', 'slip_submitted', 'delivered_test']) {
    const row = testOrderForAdminList({
      ref: 'TEST-UNIT01', buyer_id: '111111111111111111', item_title: 'ยศจำลอง',
      price: 49, status, created_at: at(0)
    });
    assert.equal(row.isTest, true);
    assert.equal(row.paidAmount, 0);
  }
});

test('ค้นใบจำลองเก่าเกินเพดานรายการล่าสุดต้องเจอจากฐานตรง ๆ', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { readExtraAdminOrders } = await import('./adminOrderMerge.js');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE test_orders (
      ref TEXT, guild_id TEXT, buyer_id TEXT, item_title TEXT, role_id TEXT,
      price REAL, status TEXT, slip_note TEXT, created_at TEXT, updated_at TEXT
    )`);
    const ins = db.prepare(`INSERT INTO test_orders
      (ref, guild_id, buyer_id, item_title, role_id, price, status, slip_note, created_at, updated_at)
      VALUES (?, '111111111111111111', '222222222222222222', 'ยศจำลอง', '', 59, ?, '', ?, ?)`);
    ins.run('TEST-OLD001', 'slip_submitted', at(0), at(0));
    for (let i = 0; i < 350; i += 1) {
      const created = new Date(Date.UTC(2026, 11, 22, 1, 0, i)).toISOString();
      ins.run(`TEST-NEW${String(i).padStart(4, '0')}`, 'delivered_test', created, created);
    }
    const { testOrders } = readExtraAdminOrders(db, 300, { query: 'TEST-OLD001' });
    const old = testOrders.find(o => o.ref === 'TEST-OLD001');
    assert.ok(old, 'ใบจำลองเก่าที่มีใบใหม่กว่าเกินเพดานต้องค้นเจอ');
    assert.equal(old.status, 'pending_review');
    // ปุ่มอนุมัติบนเว็บแอดมินตัดสินจากเลขอ้างอิงสลิปจำลอง ใบที่ส่งสลิปแล้วต้องมี
    assert.match(old.slipRef, /^TEST-SLIP-/);
    assert.equal(old.paidAmount, 0);
  } finally {
    db.close();
  }
});
