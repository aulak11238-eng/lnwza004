// เทสต์ค่าตั้งค่าแผงจำลอง: โฮสต์ตอบว่างต้องไม่นับยศเป็นศูนย์
// รัน: node --test bot/testmode-settings.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.MEOVV_XM_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-testmode-'));
const TestMode = require('./XM_SYSTEM/TestMode.js');

const GUILD = '444444444444444444';
const ITEMS = [
  { id: 'vip1', roleId: '111111111111111111', title: 'VIP', price: 59 },
  { id: 'pro1', roleId: '222222222222222222', title: 'PRO', price: 99 },
  { id: 'max1', roleId: '333333333333333333', title: 'MAX', price: 199 }
];

test('โฮสต์ตอบรายการว่าง แผงจำลองยังเห็นรายการจริงจาก store เดิม', async () => {
  TestMode.setGuildSettingsProvider(async () => ({
    roleShopItems: [], walletPhone: '', testMode: true
  }));
  await TestMode.refreshGuildSettingsFromHost(GUILD);
  const libs = {
    store: {
      getGuildSettings: () => ({
        roleShopItems: ITEMS, walletPhone: '0812345678', testMode: true
      })
    }
  };
  const settings = TestMode.guildSettingsFor(libs, GUILD);
  assert.equal(settings.roleShopItems.length, 3);
  assert.equal(settings.walletPhone, '0812345678');
});

test('โฮสต์ตอบไม่ได้เลย ใช้ค่าจาก store เดิมครบ', async () => {
  TestMode.setGuildSettingsProvider(async () => { throw new Error('โฮสต์เงียบ'); });
  await TestMode.refreshGuildSettingsFromHost(GUILD);
  const libs = {
    store: { getGuildSettings: () => ({ roleShopItems: ITEMS, testMode: true }) }
  };
  assert.equal(TestMode.guildSettingsFor(libs, GUILD).roleShopItems.length, 3);
  TestMode.setGuildSettingsProvider(null);
});
