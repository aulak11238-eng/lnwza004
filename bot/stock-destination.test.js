// ปลายทางเปิดสิทธิ์ของ /stock ต้องเป็นเซิร์ฟที่บันทึกในออเดอร์
// ไม่ใช่เซิร์ฟที่กดปุ่มจ่าย รัน: node --test bot/stock-destination.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { destinationGuildIdForStockOrder } = require('./XM_SYSTEM/Stock.js');

test('อ่านปลายทางจากช่อง guildId ของออเดอร์ก่อน', () => {
  assert.equal(destinationGuildIdForStockOrder({
    guildId: '777777777777777777',
    items: [{ guildId: '888888888888888888' }],
    note: 'เซิร์ฟเวอร์ที่จะเปิดสิทธิ์: 999999999999999999'
  }), '777777777777777777');
});

test('ไม่มีช่องหลัก อ่านจากรายการย่อยและป้ายในหมายเหตุ', () => {
  assert.equal(destinationGuildIdForStockOrder({
    items: [{}, { guildId: '888888888888888888' }]
  }), '888888888888888888');
  assert.equal(destinationGuildIdForStockOrder({
    note: 'ซื้อผ่านปุ่ม /stock เซิร์ฟเวอร์ที่จะเปิดสิทธิ์: 999999999999999999'
  }), '999999999999999999');
});

test('ออเดอร์ไม่ระบุปลายทางได้ค่าว่าง ไม่เดาเซิร์ฟที่กดแทน', () => {
  assert.equal(destinationGuildIdForStockOrder({}), '');
  assert.equal(destinationGuildIdForStockOrder({ guildId: 'ไม่ใช่รหัส', note: 'ซื้อผ่านปุ่ม' }), '');
});

test('โค้ดเปิดสิทธิ์และมอบยศไม่ส่งเซิร์ฟที่กดเป็นตัวสำรอง', () => {
  const src = fs.readFileSync(path.join(__dirname, 'XM_SYSTEM', 'Stock.js'), 'utf8');
  assert.ok(!src.includes("finalizeOrderEntitlements(paidOrder, { guildId: interaction.guildId"));
  assert.ok(src.includes('finalizeOrderEntitlements(paidOrder, { guildId: destinationGuildId })'));
});
