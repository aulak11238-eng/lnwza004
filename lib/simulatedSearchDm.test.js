// ใบจำลองเก่าต้องค้นเจอทุกแหล่ง และ DM หลังอนุมัติต้องมีใบเดียวทุกทาง
// เว็บเรียกสถานะจบว่า delivered ส่วน Discord เรียก approved_test /
// delivered_test เดิมตัวกัน DM ซ้ำของสองทางไม่รู้จักกันเลยทักสองใบ
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createStoreManager } from './store.js';
import { createTestModeStore } from './testMode.js';
import { readExtraAdminOrders } from './adminOrderMerge.js';

const GUILD = '111111111111111111';
const BUYER = '222222222222222222';

function makeStore() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-sim-search-'));
  const botDir = path.join(rootDir, 'bot');
  fs.mkdirSync(botDir, { recursive: true });
  // โฟลเดอร์ข้อมูลปัจจุบันแยกจากที่เดิมของบอท ใบเก่าอยู่ที่เดิม
  const store = createStoreManager(rootDir, botDir, {
    dataDir: path.join(rootDir, 'persist')
  });
  return { rootDir, botDir, store };
}

test('ใบจำลองเก่าในโฟลเดอร์เดิมค้นเจอทุกแบบคำค้น อนุมัติจากเว็บได้ กดซ้ำถูกปฏิเสธ ยอดขายจริงไม่ขยับ', () => {
  const { rootDir, botDir, store } = makeStore();
  try {
    store.saveGuildSettings(GUILD, { testMode: true });
    const legacyPath = path.join(botDir, 'XM_DATA', 'cat_cards.db');
    const testStore = createTestModeStore({ dbPath: legacyPath });
    const created = testStore.createTestOrder({
      guildId: GUILD, buyerId: BUYER, itemTitle: 'ยศจำลอง', price: 59,
      testModeOn: true, idempotencyKey: 'old-search-dm-1'
    });
    assert.equal(created.ok, true);
    const ref = created.order.ref;
    assert.equal(testStore.submitTestSlip({ ref, buyerId: BUYER, testModeOn: true }).ok, true);

    for (const q of [ref, ref.toLowerCase(), `\`${ref}\``, `#${ref}`, `TEST-SLIP-${ref}`]) {
      const found = store.searchAdminOrders(q).find(o => o.ref === ref);
      assert.ok(found, `ค้นด้วย ${q} ต้องเจอใบจำลองเก่า`);
      assert.equal(found.isTest, true);
      assert.equal(found.paidAmount, 0);
      assert.ok(
        store.listGuildOrders(GUILD, q).some(o => o.ref === ref),
        `หน้าเซิร์ฟค้นด้วย ${q} ต้องเจอใบเดียวกัน`
      );
    }
    assert.ok(store.findSimulatedOrderForAdmin(ref), 'เปิดใบตรง ๆ ต้องเจอ');

    const before = store.getAnalyticsSnapshot();
    const decided = store.decideSimulatedSlipForAdmin(ref, {
      approve: true, actorId: '333333333333333333'
    });
    assert.equal(decided.order.rawStatus, 'delivered_test');
    assert.equal(decided.realMoneyMoved, false);
    assert.throws(
      () => store.decideSimulatedSlipForAdmin(ref, { approve: true }),
      /ไปแล้ว|ซ้ำไม่ได้/
    );
    assert.throws(
      () => store.decideSimulatedSlipForAdmin(ref, { approve: false }),
      /ไปแล้ว|ซ้ำไม่ได้/
    );
    const after = store.getAnalyticsSnapshot();
    assert.equal(after.webRevenue, before.webRevenue, 'ยอดขายจริงต้องไม่ขยับ');
    assert.equal(after.totalOrders, before.totalOrders);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ใบจำลองรุ่นเก่าในฐานเว็บที่คอลัมน์ไม่ครบยังค้นเจอ', () => {
  const { rootDir, store } = makeStore();
  try {
    // ตารางรุ่นเก่ามาก ไม่มี created_at / updated_at / slip_note
    store.db.exec(`CREATE TABLE test_orders (
      ref TEXT, guild_id TEXT, buyer_id TEXT, item_title TEXT,
      price REAL, status TEXT
    )`);
    store.db.prepare(`INSERT INTO test_orders
      (ref, guild_id, buyer_id, item_title, price, status)
      VALUES ('TEST-LEGACY1', ?, ?, 'ยศจำลองเก่า', 49, 'slip_submitted')`)
      .run(GUILD, BUYER);
    const found = store.searchAdminOrders('TEST-LEGACY1')
      .find(o => o.ref === 'TEST-LEGACY1');
    assert.ok(found, 'ใบเก่าคอลัมน์ไม่ครบต้องไม่หายจากผลค้น');
    assert.equal(found.paidAmount, 0);
    assert.ok(store.listGuildOrders(GUILD, 'TEST-LEGACY1')
      .some(o => o.ref === 'TEST-LEGACY1'));
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ค้นเลขตรงใบเก่าเจอก่อนใบใหม่ที่เลขมีคำค้นปนอยู่เกินเพดาน', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE test_orders (
      ref TEXT, guild_id TEXT, buyer_id TEXT, item_title TEXT, role_id TEXT,
      price REAL, status TEXT, slip_note TEXT, created_at TEXT, updated_at TEXT
    )`);
    const ins = db.prepare(`INSERT INTO test_orders
      (ref, guild_id, buyer_id, item_title, role_id, price, status, slip_note, created_at, updated_at)
      VALUES (?, ?, ?, 'ยศจำลอง', '', 59, ?, '', ?, ?)`);
    const at = s => new Date(Date.UTC(2026, 11, 22, 0, 0, s)).toISOString();
    ins.run('TEST-OLDX', GUILD, BUYER, 'delivered_test', at(0), at(0));
    for (let i = 0; i < 350; i += 1) {
      const created = new Date(Date.UTC(2026, 11, 22, 1, 0, i)).toISOString();
      ins.run(`TEST-OLDX${i}`, GUILD, BUYER, 'delivered_test', created, created);
    }
    const { testOrders } = readExtraAdminOrders(db, 300, { query: 'TEST-OLDX' });
    assert.ok(testOrders.some(o => o.ref === 'TEST-OLDX'),
      'ใบเลขตรงเป๊ะต้องไม่โดนใบใหม่กว่าเกินเพดานดันตก');
  } finally {
    db.close();
  }
});

test('จอง DM อนุมัติร่วมกัน: เว็บส่งแล้ว Discord ส่งซ้ำไม่ได้ และกลับกัน', async () => {
  const { claimSimulatedDmNotice, releaseSimulatedDmNotice } =
    await import('./simulatedDmNotice.js');
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-sim-dm-'));
  try {
    const dbPath = path.join(rootDir, 'cat_cards.db');
    const web = claimSimulatedDmNotice(dbPath, {
      ref: 'TEST-DMWEB1', status: 'delivered', buyerId: BUYER
    });
    assert.equal(web.claimed, true);
    for (const status of ['approved_test', 'delivered_test', 'delivered']) {
      const again = claimSimulatedDmNotice(dbPath, {
        ref: 'TEST-DMWEB1', status, buyerId: BUYER
      });
      assert.equal(again.claimed, false, `สถานะ ${status} ต้องไม่ทักซ้ำ`);
      assert.equal(again.duplicate, true);
    }
    // ส่งพลาดจริงปล่อยจองได้ รอบหลังส่งแทนได้ ไม่ค้างถาวร
    assert.equal(releaseSimulatedDmNotice(dbPath, web), true);
    assert.equal(claimSimulatedDmNotice(dbPath, {
      ref: 'TEST-DMWEB1', status: 'approved_test', buyerId: BUYER
    }).claimed, true);
    // ใบอื่นยังทักได้ปกติ
    assert.equal(claimSimulatedDmNotice(dbPath, {
      ref: 'TEST-DMWEB2', status: 'delivered', buyerId: BUYER
    }).claimed, true);
    // ขั้นส่งสลิปเป็นคนละใบกับขั้นอนุมัติ
    assert.equal(claimSimulatedDmNotice(dbPath, {
      ref: 'TEST-DMWEB2', status: 'pending_review', buyerId: BUYER
    }).claimed, true);
    assert.equal(claimSimulatedDmNotice(dbPath, {
      ref: 'TEST-DMWEB2', status: 'slip_submitted', buyerId: BUYER
    }).claimed, false);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('ร้านจอง DM อนุมัติใบเดียวข้ามชื่อสถานะของเว็บกับ Discord', () => {
  const { rootDir, store } = makeStore();
  try {
    const first = store.claimSimulatedDmNotice({
      ref: 'TEST-DMSTORE1', status: 'delivered', buyerId: BUYER
    });
    assert.equal(first.claimed, true);
    assert.equal(store.claimSimulatedDmNotice({
      ref: 'TEST-DMSTORE1', status: 'approved_test', buyerId: BUYER
    }).claimed, false);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
