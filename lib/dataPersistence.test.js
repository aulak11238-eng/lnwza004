import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { assessDataPersistence, assertPersistentDataDir } from './dataPersistence.js';

const APP_ROOT = path.resolve('/srv/meovvverse');

test('ไม่ได้ตั้งโฟลเดอร์ข้อมูล ข้อมูลอยู่ในตัวแอป เสี่ยงหายตอนเผยแพร่เครื่องใหม่', () => {
  const out = assessDataPersistence({
    appRootDir: APP_ROOT,
    dataDir: path.join(APP_ROOT, 'bot', 'XM_DATA'),
    configuredDir: '',
    dbExistedBefore: false,
    counts: { orders: 0, walletAccounts: 0, guildWalletAccounts: 0, guildSettings: 0 }
  });
  assert.equal(out.freshDatabase, true);
  assert.equal(out.insideAppDir, true);
  assert.equal(out.persistentDirConfigured, false);
  assert.ok(out.warnings.some(w => w.includes('MEOVV_XM_DATA_DIR')));
});

test('ตั้งโฟลเดอร์ข้อมูลนอกตัวแอปและมีข้อมูลเดิม ไม่เตือนเรื่องฐานใหม่', () => {
  const out = assessDataPersistence({
    appRootDir: APP_ROOT,
    dataDir: path.resolve('/var/lib/meovvverse/data'),
    configuredDir: '/var/lib/meovvverse/data',
    dbExistedBefore: true,
    counts: { orders: 12, walletAccounts: 3, guildWalletAccounts: 1, guildSettings: 2 }
  });
  assert.equal(out.freshDatabase, false);
  assert.equal(out.insideAppDir, false);
  assert.equal(out.persistentDirConfigured, true);
  assert.deepEqual(out.warnings, []);
});

test('โหมดบังคับข้อมูลถาวรต้องหยุดเริ่มระบบถ้าโฟลเดอร์ข้อมูลยังอยู่ในตัวแอป', () => {
  assert.throws(() => assertPersistentDataDir({
    appRootDir: APP_ROOT,
    dataDir: path.join(APP_ROOT, 'bot', 'XM_DATA'),
    configuredDir: '',
    requirePersistent: true
  }), /MEOVV_XM_DATA_DIR/);

  assert.doesNotThrow(() => assertPersistentDataDir({
    appRootDir: APP_ROOT,
    dataDir: path.resolve('/var/lib/meovvverse/data'),
    configuredDir: '/var/lib/meovvverse/data',
    requirePersistent: true
  }));

  assert.doesNotThrow(() => assertPersistentDataDir({
    appRootDir: APP_ROOT,
    dataDir: path.join(APP_ROOT, 'bot', 'XM_DATA'),
    configuredDir: '',
    requirePersistent: false
  }));
});


test('คำเตือนข้อมูลบอกขั้นเจ้าของเชื่อมพื้นที่เก็บถาวรเอง ไม่แต่งยอดเก่า', () => {
  const health = assessDataPersistence({
    appRootDir: APP_ROOT,
    dataDir: path.join(APP_ROOT, 'bot', 'XM_DATA'),
    configuredDir: '',
    dbExistedBefore: false,
    counts: {}
  });
  assert.equal(health.freshDatabase, true);
  const steps = health.ownerStepsTh.join('\n');
  assert.match(steps, /พื้นที่เก็บถาวร/);
  assert.match(steps, /MEOVV_XM_DATA_DIR/);
  assert.match(steps, /MEOVV_REQUIRE_PERSISTENT_DATA=1/);
  assert.match(steps, /ไม่แต่งตัวเลขเดิม/);
  assert.equal(steps.includes(APP_ROOT), false);
});
