// เทสต์โอนกระเป๋าเว็บเข้ากระเป๋าเซิร์ฟ ใช้โฟลเดอร์ชั่วคราว ไม่แตะข้อมูลจริง
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import bridgePkg from './walletBridge.cjs';
import walletPkg from './walletLedger.cjs';

const { createWalletBridge } = bridgePkg;
const { createWalletLedger } = walletPkg;
const GUILD = '100000000000000001';
const UID = '111111111111111111';

function setup(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-wallet-bridge-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const db = new DatabaseSync(path.join(dataDir, 'meovv.db'));
  const bridge = createWalletBridge({ db, dataDir });
  const web = createWalletLedger({ db, dataDir });
  web.applyDelta({ userId: UID, deltaSatang: 3900, kind: 'topup', ref: 'seed', idempotencyKey: 'seed:1' });
  return { dataDir, db, bridge };
}

test('โอนยอดเว็บ 39 บาทเข้ากระเป๋าเซิร์ฟ ยอดสองฝั่งขยับตรงกัน', (t) => {
  const { bridge } = setup(t);
  assert.deepEqual(
    (({ webBalance, guildBalance }) => ({ webBalance, guildBalance }))(bridge.balances({ guildId: GUILD, userId: UID })),
    { webBalance: 39, guildBalance: 0 }
  );
  const out = bridge.transferWebToGuild({
    guildId: GUILD, userId: UID, amountSatang: 3900, idempotencyKey: 'interaction:1'
  });
  assert.equal(out.duplicate, false);
  assert.equal(out.webBalance, 0);
  assert.equal(out.guildBalance, 39);
});

test('กดโอนซ้ำคีย์เดิม ไม่โอนรอบสอง', (t) => {
  const { bridge } = setup(t);
  bridge.transferWebToGuild({ guildId: GUILD, userId: UID, amountSatang: 1000, idempotencyKey: 'interaction:2' });
  const again = bridge.transferWebToGuild({ guildId: GUILD, userId: UID, amountSatang: 1000, idempotencyKey: 'interaction:2' });
  assert.equal(again.duplicate, true);
  assert.equal(again.webBalance, 29);
  assert.equal(again.guildBalance, 10);
});

test('ยอดเว็บไม่พอ โอนไม่ได้และยอดสองฝั่งไม่ขยับ', (t) => {
  const { bridge } = setup(t);
  assert.throws(
    () => bridge.transferWebToGuild({ guildId: GUILD, userId: UID, amountSatang: 4000, idempotencyKey: 'interaction:3' }),
    err => err.code === 'INSUFFICIENT_BALANCE'
  );
  const now = bridge.balances({ guildId: GUILD, userId: UID });
  assert.equal(now.webBalance, 39);
  assert.equal(now.guildBalance, 0);
});

test('จำนวนเงินหรือรหัสกันซ้ำไม่ถูกต้อง ไม่แตะยอด', (t) => {
  const { bridge } = setup(t);
  assert.throws(() => bridge.transferWebToGuild({ guildId: GUILD, userId: UID, amountSatang: 0, idempotencyKey: 'x' }));
  assert.throws(() => bridge.transferWebToGuild({ guildId: GUILD, userId: UID, amountSatang: 100 }));
  assert.throws(() => bridge.transferWebToGuild({ guildId: 'bad', userId: UID, amountSatang: 100, idempotencyKey: 'x' }));
  assert.equal(bridge.balances({ guildId: GUILD, userId: UID }).webBalance, 39);
});
