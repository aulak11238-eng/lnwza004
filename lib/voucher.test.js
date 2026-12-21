import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractVoucherCode,
  normalizePayerName,
  parseVoucherVerifyResponse
} from './voucher.js';

test('extractVoucherCode validates gift.truemoney.com URLs strictly', () => {
  assert.equal(
    extractVoucherCode('https://gift.truemoney.com/campaign/?v=0193abcDEF123456'),
    '0193abcDEF123456'
  );
  assert.equal(extractVoucherCode('https://evil.example/?v=0193abcDEF123456'), null);
  assert.equal(extractVoucherCode('http://gift.truemoney.com/campaign/?v=0193abcDEF123456'), null);
  assert.equal(extractVoucherCode('not-a-url'), null);
});

test('normalizePayerName strips Thai/English honorifics and returns first name', () => {
  assert.equal(normalizePayerName('นาย สมชาย ใจดี'), 'สมชาย');
  assert.equal(normalizePayerName('Ms. Jane Doe'), 'Jane');
  assert.equal(normalizePayerName('Mrs Jane Doe'), 'Jane');
});

test('parseVoucherVerifyResponse detects valid, exhausted, and invalid vouchers', () => {
  const valid = parseVoucherVerifyResponse({
    status: { message: 'success' },
    data: {
      owner_profile: { full_name: 'นางสาว มะลิ ใจดี' },
      voucher: { amount_baht: '69.00', available: 1 }
    }
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.amount, 69);

  const empty = parseVoucherVerifyResponse({
    status: { message: 'success' },
    data: {
      owner_profile: { full_name: 'นาย ก้อง' },
      voucher: { amount_baht: '50.00', available: 0 }
    }
  });
  assert.equal(empty.ok, false);
  assert.match(empty.error, /หมดแล้ว/);

  const bad = parseVoucherVerifyResponse({ status: { message: 'VOUCHER_NOT_FOUND' } });
  assert.equal(bad.ok, false);
});

// เทสต์จองซองในฐานข้อมูล ใช้ผู้ให้บริการจำลองในเครื่อง ไม่แตะเงินจริง
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { redeemTrueMoneyVoucher } from './voucher.js';

const TOPUP_UID = '111111111111111111';
const OTHER_UID = '222222222222222222';
const FAKE_PHONE = '0961112222';
const voucherUrl = code => `https://gift.truemoney.com/campaign/?v=${code}`;

function makeVoucherDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-voucher-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('กดเติมซองพร้อมกันมีผู้ชนะคนเดียว รีสตาร์ตกดซ้ำได้ผลเดิม คนอื่นใช้ซ้ำไม่ได้', async (t) => {
  const dir = makeVoucherDir(t);
  const code = 'AbC123xYz789';
  let providerCalls = 0;
  const deps = {
    redeemVoucher: async () => {
      providerCalls++;
      await new Promise(resolve => setTimeout(resolve, 30));
      return { ok: true, amount: 120, payer: 'มะลิ' };
    }
  };
  const meta = { source: 'web_wallet_topup', discordUserId: TOPUP_UID };
  const [first, second] = await Promise.all([
    redeemTrueMoneyVoucher(dir, voucherUrl(code), FAKE_PHONE, meta, deps),
    redeemTrueMoneyVoucher(dir, voucherUrl(code), FAKE_PHONE, meta, deps)
  ]);
  const winners = [first, second].filter(r => r.ok && !r.duplicate);
  const losers = [first, second].filter(r => !r.ok);
  assert.equal(winners.length, 1, 'กดพร้อมกันต้องรับซองสำเร็จคนเดียว');
  assert.equal(winners[0].amount, 120);
  assert.equal(losers.length, 1);
  assert.equal(losers[0].status, 409);
  assert.equal(providerCalls, 1, 'ผู้ให้บริการต้องถูกเรียกครั้งเดียว');

  // รีสตาร์ต (เรียกใหม่ทั้งหมด) และไฟล์ topups.json หาย ซองเดิมยังคืนผลเดิมจากฐาน
  fs.rmSync(path.join(dir, 'topups.json'), { force: true });
  const again = await redeemTrueMoneyVoucher(dir, voucherUrl(code), FAKE_PHONE, meta, deps);
  assert.equal(again.ok, true);
  assert.equal(again.duplicate, true);
  assert.equal(again.amount, 120);
  assert.equal(providerCalls, 1, 'กดซ้ำหลังรีสตาร์ตต้องไม่รับซองจากผู้ให้บริการซ้ำ');

  const other = await redeemTrueMoneyVoucher(
    dir, voucherUrl(code), FAKE_PHONE,
    { source: 'web_wallet_topup', discordUserId: OTHER_UID }, deps
  );
  assert.equal(other.ok, false);
  assert.equal(other.status, 409);
  assert.equal(providerCalls, 1);
});

test('ซองเก่าใน topups.json และประวัติเติมเดิม ถูกยกเข้าฐานและใช้ซ้ำไม่ได้', async (t) => {
  const dir = makeVoucherDir(t);
  const legacyCode = 'LegacyCode123';
  fs.writeFileSync(path.join(dir, 'topups.json'), JSON.stringify({
    [legacyCode]: { source: 'web_wallet_topup', amount: 80, payer: 'ก้อง', discordUserId: TOPUP_UID }
  }));
  let providerCalls = 0;
  const deps = { redeemVoucher: async () => { providerCalls++; return { ok: true, amount: 999 }; } };

  const again = await redeemTrueMoneyVoucher(
    dir, voucherUrl(legacyCode), FAKE_PHONE,
    { source: 'web_wallet_topup', discordUserId: TOPUP_UID }, deps
  );
  assert.equal(again.ok, true);
  assert.equal(again.duplicate, true);
  assert.equal(again.amount, 80);
  assert.equal(providerCalls, 0);

  // ลบไฟล์เดิมทิ้ง แถวในฐานยังกันซ้ำให้คนอื่นอยู่
  fs.rmSync(path.join(dir, 'topups.json'), { force: true });
  const other = await redeemTrueMoneyVoucher(
    dir, voucherUrl(legacyCode), FAKE_PHONE,
    { source: 'web_wallet_topup', discordUserId: OTHER_UID }, deps
  );
  assert.equal(other.ok, false);
  assert.equal(providerCalls, 0);
});

test('ตรวจซองไม่ผ่านปล่อยการจองให้ลองใหม่ รายการค้างเกินเวลาตรวจต่อและค้างให้แอดมินตาม', async (t) => {
  const dir = makeVoucherDir(t);
  const code = 'RetryCode456';
  let calls = 0;
  const deps = {
    redeemVoucher: async () => {
      calls++;
      return calls === 1
        ? { ok: false, error: 'ซองถูกรับไปหมดแล้ว' }
        : { ok: true, amount: 50, payer: 'มะลิ' };
    }
  };
  const meta = { source: 'web_wallet_topup', discordUserId: TOPUP_UID };
  const failed = await redeemTrueMoneyVoucher(dir, voucherUrl(code), FAKE_PHONE, meta, deps);
  assert.equal(failed.ok, false);
  const retried = await redeemTrueMoneyVoucher(dir, voucherUrl(code), FAKE_PHONE, meta, deps);
  assert.equal(retried.ok, true);
  assert.equal(retried.amount, 50);

  // จำลองเครื่องดับกลางทาง: แถวจองค้างเก่าเกินเวลา รอบถัดไปรับช่วงตรวจ
  // ถ้าตรวจไม่ผ่านอีก เก็บเป็นรายการค้างให้แอดมิน ไม่วนให้ใครหยิบซ้ำ
  const stuckCode = 'StuckCode789';
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'meovv.db'));
  const old = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  db.prepare(`
    INSERT INTO truemoney_voucher_claims (code, status, source, discord_user_id, claimed_at, updated_at)
    VALUES (?, 'claimed', 'web_wallet_topup', ?, ?, ?)
  `).run(stuckCode, TOPUP_UID, old, old);
  db.close();
  const stuckDeps = { redeemVoucher: async () => ({ ok: false, error: 'ซองถูกรับไปหมดแล้ว' }) };
  const stuck = await redeemTrueMoneyVoucher(dir, voucherUrl(stuckCode), FAKE_PHONE, meta, stuckDeps);
  assert.equal(stuck.ok, false);
  assert.equal(stuck.status, 409);
  assert.match(stuck.error, /ค้างตรวจ/);
  const stuckAgain = await redeemTrueMoneyVoucher(dir, voucherUrl(stuckCode), FAKE_PHONE, meta, deps);
  assert.equal(stuckAgain.ok, false);
  assert.match(stuckAgain.error, /ค้างตรวจ/);
});
