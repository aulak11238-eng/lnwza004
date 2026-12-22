// เทสต์ตัดสินเซิร์ฟออเดอร์ร้านหลัก บอทอยู่หลายเซิร์ฟต้องไม่เดา
// รัน: node --test bot/webOrderNotify.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveWebOrderGuild } = require('./webOrderNotify.js');

const G = n => String(100000000000000000n + BigInt(n));
const guild = (n, evidence = {}) => ({ guildId: G(n), ...evidence });

test('ห้องที่ตั้งไว้ชี้เซิร์ฟเจ้าของร้าน แม้บอทอยู่หลายเซิร์ฟ', () => {
  const candidates = [
    guild(1, { hasRoleShopPanel: true, hasAlertRoom: true }),
    guild(2, { adminChannelHere: true, customerChannelHere: true }),
    guild(3, { hasRoleShopPanel: true, hasAlertRoom: true })
  ];
  assert.equal(resolveWebOrderGuild({ target: 'alert', candidates }).guildId, G(2));
  assert.equal(resolveWebOrderGuild({ target: 'shop', candidates }).guildId, G(2));
});

test('ตั้งไว้ห้องเดียว อีกเป้าใช้เซิร์ฟเดียวกัน', () => {
  const candidates = [
    guild(1, { hasRoleShopPanel: true, hasAlertRoom: true }),
    guild(2, { adminChannelHere: true })
  ];
  const shop = resolveWebOrderGuild({ target: 'shop', candidates });
  assert.equal(shop.guildId, G(2));
  assert.match(shop.reason, /ห้องแจ้งเตือนที่ตั้งไว้/);
});

test('ไม่มีห้องตั้งไว้ ใช้เซิร์ฟเจ้าของร้านที่มีแผงขายยศและห้องแจ้งเตือน', () => {
  const candidates = [
    guild(1, { hasRoleShopPanel: true, hasAlertRoom: true }),
    guild(2, { ownerIsShopAdmin: true, hasRoleShopPanel: true, hasAlertRoom: true }),
    guild(3, { hasRoleShopPanel: true, hasAlertRoom: true })
  ];
  const out = resolveWebOrderGuild({ target: 'alert', candidates });
  assert.equal(out.guildId, G(2));
  assert.match(out.reason, /เซิร์ฟเจ้าของร้าน/);
});

test('เซิร์ฟลูกค้าหลายเซิร์ฟมีแผงและห้องแจ้งเตือนเหมือนกัน ไม่เดา', () => {
  const candidates = [
    guild(1, { hasRoleShopPanel: true, hasAlertRoom: true }),
    guild(2, { hasRoleShopPanel: true, hasAlertRoom: true })
  ];
  const out = resolveWebOrderGuild({ target: 'shop', candidates });
  assert.equal(out.guildId, '');
  assert.equal(out.ambiguous, 2);
  assert.match(out.reason, /เจอ 2 เซิร์ฟ/);
});

test('เจ้าของร้านมีสองเซิร์ฟหลักฐานเท่ากัน ไม่เดา', () => {
  const candidates = [
    guild(1, { ownerIsShopAdmin: true, hasRoleShopPanel: true, hasAlertRoom: true }),
    guild(2, { ownerIsShopAdmin: true, hasRoleShopPanel: true, hasAlertRoom: true })
  ];
  assert.equal(resolveWebOrderGuild({ target: 'alert', candidates }).guildId, '');
});

test('แผงขายยศพร้อมห้องแจ้งเตือนเซิร์ฟเดียว ใช้เซิร์ฟนั้น', () => {
  const candidates = [
    guild(1, { hasShopRoom: true }),
    guild(2, { hasRoleShopPanel: true, hasAlertRoom: true })
  ];
  assert.equal(resolveWebOrderGuild({ target: 'alert', candidates }).guildId, G(2));
});

test('บอทอยู่เซิร์ฟเดียวใช้เซิร์ฟนั้น ไม่มีเซิร์ฟเลยบอกเหตุผล', () => {
  assert.equal(resolveWebOrderGuild({ target: 'alert', candidates: [guild(1)] }).guildId, G(1));
  const none = resolveWebOrderGuild({ target: 'alert', candidates: [] });
  assert.equal(none.guildId, '');
  assert.match(none.reason, /ไม่ได้อยู่เซิร์ฟไหน/);
});
