// เทสต์โฮสต์บอท: เริ่มรอบใหม่ล้างสาเหตุเดิม และบอทตายโดยไม่ส่ง
// สาเหตุมาทาง IPC ต้องหยิบบรรทัดสาเหตุจริงจาก stderr มาโชว์
// ไม่เหลือข้อความทั่วไปลอย ๆ และไม่หลุดกุญแจขึ้นสถานะ
// รัน: node --test lib/botManager.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBotManager, resolveBotDataDir, planWebOrderNotifyTargets } from './botManager.js';

const FAKE_TOKEN = `${'A'.repeat(24)}.${'B'.repeat(6)}.${'C'.repeat(30)}`;

function fakeBotManager() {
  const botDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-fake-bot-'));
  fs.writeFileSync(path.join(botDir, 'index.js'), `
    console.error("Error: Cannot find module './config.json'");
    console.error('Require stack:');
    console.error('- /fake/bot/index.js');
    console.error('กุญแจที่หลุดมา ${FAKE_TOKEN}');
    process.exit(1);
  `);
  process.env.DISCORD_BOT_TOKEN = 'กุญแจปลอมสำหรับเทสต์';
  const storeManager = { readBotConfigRaw: () => ({ TokenBot: '', ApiKey: '' }) };
  return createBotManager(botDir, storeManager);
}

async function waitFor(predicate, ms = 5000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > ms) throw new Error('รอสถานะบอทไม่ทัน');
    await new Promise(r => setTimeout(r, 20));
  }
}

test('บอทตายเงียบ โฮสต์โชว์สาเหตุจริงจาก stderr ตัดกุญแจออก', async () => {
  const bot = fakeBotManager();
  try {
    assert.equal(bot.start('').ok, true);
    await waitFor(() => !bot.runtime.running && bot.runtime.lastError);
    assert.match(bot.runtime.lastError, /Cannot find module '\.\/config\.json'/);
    assert.match(bot.runtime.lastError, /รหัสออก 1/);
    assert.doesNotMatch(bot.runtime.lastError, new RegExp(FAKE_TOKEN));
    assert.doesNotMatch(JSON.stringify(bot.runtime.logs), new RegExp(FAKE_TOKEN));
  } finally {
    await bot.stop();
  }
});

test('เริ่มรอบใหม่ล้างสาเหตุเดิมทิ้งก่อน ไม่ค้างโชว์สาเหตุรอบก่อน', async () => {
  const bot = fakeBotManager();
  try {
    bot.runtime.lastError = 'สาเหตุเก่าจากรอบก่อน';
    assert.equal(bot.start('').ok, true);
    assert.equal(bot.runtime.lastError, '');
    await waitFor(() => !bot.runtime.running && bot.runtime.lastError);
    assert.doesNotMatch(bot.runtime.lastError, /สาเหตุเก่า/);
    assert.match(bot.runtime.lastError, /Cannot find module/);
  } finally {
    await bot.stop();
  }
});

test('โฟลเดอร์ข้อมูลที่ส่งให้บอทคำนวณแบบเดียวกับเว็บและฝั่งบอท', () => {
  const botDir = path.join(os.tmpdir(), 'proj', 'bot');
  assert.equal(resolveBotDataDir('', botDir), path.join(botDir, 'XM_DATA'));
  assert.equal(resolveBotDataDir('data', botDir), path.join(os.tmpdir(), 'proj', 'data'));
  assert.equal(resolveBotDataDir(`"'data'"`, botDir), path.join(os.tmpdir(), 'proj', 'data'));
  assert.equal(resolveBotDataDir('`data', botDir), path.join(os.tmpdir(), 'proj', 'data'));
  assert.equal(resolveBotDataDir('/abs/data', botDir), '/abs/data');
});


test('ออเดอร์ค้างจ่ายแจ้งครบห้องแจ้งเตือนและห้องหน้าร้าน ไม่ซ้ำห้องเดียวกัน', () => {
  const admin = '111111111111111111';
  const customer = '222222222222222222';
  const guild = '333333333333333333';
  // ออเดอร์ร้านหลักตั้งห้องไว้ครบ ได้ทั้งสองห้อง
  assert.deepEqual(
    planWebOrderNotifyTargets({ adminChannelId: admin, customerChannelId: customer }),
    [{ channelId: admin, guildId: '', target: '' },
     { channelId: customer, guildId: '', target: '' }]);
  // สองห้องเป็นห้องเดียวกัน ส่งครั้งเดียว
  assert.equal(planWebOrderNotifyTargets(
    { adminChannelId: admin, customerChannelId: admin }).length, 1);
  // ไม่ได้ตั้งห้องเลย ส่งเป้าให้บอทหาห้องเองครบสองเป้า
  assert.deepEqual(planWebOrderNotifyTargets({}),
    [{ channelId: '', guildId: '', target: 'alert' },
     { channelId: '', guildId: '', target: 'shop' }]);
  // ออเดอร์ของเซิร์ฟ ห้องแจ้งเตือนเซิร์ฟตรงห้องหลัก ไม่ส่งซ้ำ
  // และยังได้เป้าห้องหน้าร้านของเซิร์ฟนั้น
  assert.deepEqual(
    planWebOrderNotifyTargets({
      adminChannelId: admin, customerChannelId: customer,
      guildId: guild, guildLogChannelId: admin
    }),
    [{ channelId: admin, guildId: guild, target: '' },
     { channelId: customer, guildId: guild, target: '' },
     { channelId: '', guildId: guild, target: 'shop' }]);
  // เซิร์ฟยังไม่มีห้องแจ้งเตือน บอทตั้งให้เองพร้อมห้องหน้าร้าน
  assert.deepEqual(
    planWebOrderNotifyTargets({ guildId: guild }),
    [{ channelId: '', guildId: guild, target: 'alert' },
     { channelId: '', guildId: guild, target: 'shop' }]);
});
