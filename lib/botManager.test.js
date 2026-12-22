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
  process.env.DISCORD_BOT_TOKEN = 'test-token-not-real';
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
    [{ channelId: admin, guildId: '', target: 'alert' },
     { channelId: customer, guildId: '', target: 'shop' }]);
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
    [{ channelId: admin, guildId: guild, target: 'alert' },
     { channelId: customer, guildId: guild, target: 'shop' },
     { channelId: '', guildId: guild, target: 'shop' }]);
  // ตั้งไว้ห้องเดียว อีกห้องยังวางเป้าให้บอทตัดสินเซิร์ฟจากห้องที่ตั้งไว้
  assert.deepEqual(
    planWebOrderNotifyTargets({ adminChannelId: admin }),
    [{ channelId: admin, guildId: '', target: 'alert' },
     { channelId: '', guildId: '', target: 'shop' }]);
  // เซิร์ฟยังไม่มีห้องแจ้งเตือน บอทตั้งให้เองพร้อมห้องหน้าร้าน
  assert.deepEqual(
    planWebOrderNotifyTargets({ guildId: guild }),
    [{ channelId: '', guildId: guild, target: 'alert' },
     { channelId: '', guildId: guild, target: 'shop' }]);
});

test('โฮสต์เดิมตายแต่บอทลูกค้าง ตัวใหม่ปิดตัวเก่าก่อนเริ่ม ไม่แย่งตอบซ้ำ', async () => {
  const { spawn } = await import('node:child_process');
  const botDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-orphan-bot-'));
  // บอทตัวใหม่จำลอง: อยู่เฉย ๆ ไม่ตายเอง
  fs.writeFileSync(path.join(botDir, 'index.js'), 'setInterval(() => {}, 1000);\n');
  // บอทเก่าค้างจากโฮสต์เดิมที่ตายไปแล้ว
  const orphan = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'],
    { stdio: 'ignore' });
  const deadParent = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
  await new Promise(r => deadParent.on('exit', r));
  fs.writeFileSync(path.join(botDir, '.bot-instance.lock.json'), JSON.stringify({
    pid: deadParent.pid, childPid: orphan.pid,
    instanceId: 'old12345', version: '2.50.0', at: Date.now()
  }));
  process.env.DISCORD_BOT_TOKEN = 'test-token-not-real';
  const storeManager = { readBotConfigRaw: () => ({ TokenBot: '', ApiKey: '' }) };
  const bot = createBotManager(botDir, storeManager);
  try {
    assert.equal(bot.start('').ok, true);
    assert.ok(bot.runtime.instanceId);
    assert.notEqual(bot.runtime.instanceId, 'old12345');
    await waitFor(() => {
      try { process.kill(orphan.pid, 0); return false; } catch { return true; }
    });
    const lock = JSON.parse(
      fs.readFileSync(path.join(botDir, '.bot-instance.lock.json'), 'utf8'));
    assert.equal(lock.instanceId, bot.runtime.instanceId);
    assert.equal(lock.childPid, bot.runtime.pid);
  } finally {
    await bot.stop();
    try { orphan.kill('SIGKILL'); } catch {}
  }
});

test('สองโฮสต์ใช้ฐานเดียวกัน ตัวซ้ำเริ่มไม่ได้และรู้ว่าใครถือสิทธิ์ตอบปุ่ม', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  const makeManager = () => {
    const botDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-lease-bot-'));
    fs.writeFileSync(path.join(botDir, 'index.js'), 'setInterval(() => {}, 1000);\n');
    return createBotManager(botDir, {
      db,
      readBotConfigRaw: () => ({ TokenBot: '', ApiKey: '' })
    });
  };
  process.env.DISCORD_BOT_TOKEN = FAKE_TOKEN;
  const first = makeManager();
  const second = makeManager();
  try {
    assert.equal(first.start('').ok, true);
    assert.equal(first.runtime.lease.owner, true);
    assert.equal(first.runtime.lease.holderInstanceId, first.runtime.instanceId);

    const denied = second.start('');
    assert.equal(denied.ok, false);
    assert.equal(second.runtime.running, false);
    assert.equal(second.runtime.lease.owner, false);
    assert.equal(second.runtime.lease.holderInstanceId, first.runtime.instanceId);
    assert.match(denied.error, /ถือสิทธิ์ตอบปุ่มอยู่/);
    assert.match(denied.error, new RegExp(first.runtime.instanceId));

    // ตัวแรกปิดเรียบร้อยคืนสิทธิ์ ตัวที่สองรับช่วงต่อได้ทันที
    await first.stop();
    const started = second.start('');
    assert.equal(started.ok, true);
    assert.equal(second.runtime.lease.owner, true);
    assert.equal(second.runtime.lease.holderInstanceId, second.runtime.instanceId);
  } finally {
    await first.stop();
    await second.stop();
  }
});

test('รหัสเครื่องนิ่งตลอดอายุโฮสต์ ตัวแพ้สิทธิ์ลองซ้ำเลขไม่เปลี่ยน status ชี้ตัวที่ตอบ', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  const makeManager = () => {
    const botDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-stable-bot-'));
    fs.writeFileSync(path.join(botDir, 'index.js'), 'setInterval(() => {}, 1000);\n');
    return createBotManager(botDir, {
      db,
      readBotConfigRaw: () => ({ TokenBot: '', ApiKey: '' }),
      readXmJson: () => ({}),
      readWebOrders: () => []
    });
  };
  process.env.DISCORD_BOT_TOKEN = FAKE_TOKEN;
  const first = makeManager();
  const second = makeManager();
  try {
    assert.equal(first.start('').ok, true);
    const holderId = first.runtime.instanceId;
    // ตัวแพ้สิทธิ์ลองเริ่มซ้ำหลายรอบ รหัสเครื่องตัวเองต้องนิ่ง
    // เดิมสุ่มเลขใหม่ทุกครั้ง หน้า status เลยเปลี่ยนทุกโหลด
    assert.equal(second.start('').ok, false);
    const loserId = second.runtime.instanceId;
    assert.equal(second.start('').ok, false);
    assert.equal(second.runtime.instanceId, loserId);
    assert.notEqual(loserId, holderId);
    // ตัวตนที่โชว์ต้องชี้บอทตัวที่ตอบจริง คือเจ้าของสิทธิ์ ไม่ใช่เครื่องนี้
    const identity = second.getRuntimeIdentity();
    assert.equal(identity.ownInstanceId, loserId);
    assert.equal(identity.answeringInstanceId, holderId);
    assert.equal(identity.leaseOwner, false);
    assert.equal(identity.leaseFresh, true);
    const snap = second.getStatusSnapshot();
    assert.equal(snap.instanceId, holderId);
    assert.equal(snap.ownInstanceId, loserId);
    // ปิดแล้วเริ่มใหม่ในโฮสต์โปรเซสเดิม รหัสเครื่องยังเลขเดิม
    await first.stop();
    assert.equal(first.start('').ok, true);
    assert.equal(first.runtime.instanceId, holderId);
  } finally {
    await first.stop();
    await second.stop();
  }
});
