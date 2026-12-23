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

// --- API รับซอง foryou (เซิร์ฟเวอร์เท่านั้น) เช็กยอดก่อน/หลัง กันซ้ำ ไม่เก็บลิงก์ซอง ---
import {
  parseVoucherApiResponse,
  buildVoucherApiUrl,
  voucherClaimKey
} from './voucher.js';

test('parseVoucherApiResponse อ่านยอดบาทและแยกผลปฏิเสธชัดโดยไม่คืนลิงก์ซอง', () => {
  const ok = parseVoucherApiResponse({ success: true, amount: '120.50', name_owner: 'นาย มะลิ ใจดี' });
  assert.equal(ok.ok, true);
  assert.equal(ok.amount, 120.5);
  assert.equal(ok.payer, 'มะลิ');
  const bad = parseVoucherApiResponse(
    { success: false, error: 'VOUCHER_NOT_FOUND', message: 'ไม่พบซองอั่งเปานี้' },
    { code: 'AbC123xYz789', cleanPhone: FAKE_PHONE }
  );
  assert.equal(bad.terminal, true);
  assert.doesNotMatch(JSON.stringify(bad), /gift\.truemoney/);
  assert.doesNotMatch(JSON.stringify(bad), new RegExp(FAKE_PHONE));
});

test('buildVoucherApiUrl เช็กยอดใช้ action=check รับซองไม่ใส่ action เบอร์เจ้าของร้านเท่านั้น', () => {
  const check = new URL(buildVoucherApiUrl('AbC123xYz789', FAKE_PHONE, { check: true }));
  assert.equal(check.origin + check.pathname, 'https://foryou.xworms.xyz/api.php');
  assert.equal(check.searchParams.get('action'), 'check');
  assert.equal(check.searchParams.get('phone'), FAKE_PHONE);
  assert.equal(check.searchParams.get('giftLink'), 'https://gift.truemoney.com/campaign/?v=AbC123xYz789');
  const redeem = new URL(buildVoucherApiUrl('AbC123xYz789', FAKE_PHONE));
  assert.equal(redeem.searchParams.get('action'), null);
  assert.equal(redeem.searchParams.get('phone'), FAKE_PHONE);
});

test('รับซองจริงผ่าน API เช็กยอดก่อน รับซอง เช็กยอดหลัง ตามลำดับ', async (t) => {
  const dir = makeVoucherDir(t);
  const calls = [];
  const fetchImpl = async (url) => {
    const u = new URL(url);
    calls.push(u.searchParams.get('action'));
    const body = u.searchParams.get('action') === 'check'
      ? (calls.filter(a => a === 'check').length === 1
        ? { success: false, error: 'NOT_FOUND', message: 'ไม่พบข้อมูลเบอร์นี้ในระบบ' }
        : { success: true, total: 200 })
      : { success: true, amount: 200, name_owner: 'นางสาว มะลิ ใจดี' };
    return { ok: true, status: 200, json: async () => body };
  };
  const out = await redeemTrueMoneyVoucher(
    dir, voucherUrl('ForyouFlow123'), FAKE_PHONE,
    { source: 'web_wallet_topup', discordUserId: TOPUP_UID }, { fetchImpl }
  );
  assert.equal(out.ok, true);
  assert.equal(out.amount, 200);
  assert.deepEqual(calls, ['check', null, 'check']);
});

test('ซองใหม่เก็บเฉพาะแฮชในฐาน ไม่เก็บรหัสซองจริงหรือลิงก์ซอง', async (t) => {
  const dir = makeVoucherDir(t);
  const code = 'HashOnlyCode99';
  const deps = { redeemVoucher: async () => ({ ok: true, amount: 75, payer: 'มะลิ' }) };
  const out = await redeemTrueMoneyVoucher(
    dir, voucherUrl(code), FAKE_PHONE,
    { source: 'web_wallet_topup', discordUserId: TOPUP_UID }, deps
  );
  assert.equal(out.ok, true);
  assert.equal(out.code, voucherClaimKey(code));
  assert.doesNotMatch(out.code, new RegExp(code));
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'meovv.db'), { readOnly: true });
  const rows = db.prepare('SELECT code FROM truemoney_voucher_claims').all();
  db.close();
  assert.equal(rows.length, 1);
  assert.doesNotMatch(rows[0].code, new RegExp(code));
  if (fs.existsSync(path.join(dir, 'topups.json'))) {
    assert.doesNotMatch(fs.readFileSync(path.join(dir, 'topups.json'), 'utf8'), new RegExp(code));
  }
});

test('ยังไม่ตั้งเบอร์รับเงิน ไม่เรียกผู้ให้บริการและไม่แตะซอง', async (t) => {
  const dir = makeVoucherDir(t);
  let calls = 0;
  const deps = { redeemVoucher: async () => { calls++; return { ok: true, amount: 10 }; } };
  for (const phone of ['', '0800000000', '1234567890123']) {
    const out = await redeemTrueMoneyVoucher(
      dir, voucherUrl('NoPhoneCode123'), phone,
      { source: 'web_wallet_topup', discordUserId: TOPUP_UID }, deps
    );
    assert.equal(out.ok, false);
    assert.match(out.error, /ยังไม่ได้ตั้ง|ลงทะเบียน|เบอร์/);
  }
  assert.equal(calls, 0);
});

// --- ผูกวัตถุประสงค์ซอง + ผลกำกวม ---

test('parseVoucherApiResponse: สำเร็จยอดชัดเท่านั้นถึงผ่าน ยอดอ่านไม่ได้ = กำกวม', () => {
  const ok = parseVoucherApiResponse(
    { success: true, amount: '149.00', name_owner: 'นาย สมชาย ใจดี' },
    { code: 'AbC123xYz789', cleanPhone: FAKE_PHONE }
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.amount, 149);
  assert.equal(ok.payer, 'สมชาย');

  const nested = parseVoucherApiResponse(
    { success: true, data: { amount_baht: 50.5 } }, { cleanPhone: FAKE_PHONE });
  assert.equal(nested.amount, 50.5);

  // สำเร็จแต่ไม่มียอด / ยอดทศนิยมเกินสตางค์ / ปลายทางไม่ตรง = ห้ามเดา
  assert.equal(parseVoucherApiResponse({ success: true }, { cleanPhone: FAKE_PHONE }).amount, 0);
  assert.equal(parseVoucherApiResponse({ success: true, amount: 10.999 }, { cleanPhone: FAKE_PHONE }).amount, 0);
  assert.equal(parseVoucherApiResponse(
    { success: true, amount: 100, phone: '0899999999' }, { cleanPhone: FAKE_PHONE }).ambiguous, true);
  assert.equal(parseVoucherApiResponse(null, {}).ambiguous, true);
  assert.equal(parseVoucherApiResponse({ hello: 1 }, {}).ambiguous, true);
});

test('parseVoucherApiResponse: ปฏิเสธชัด = terminal และข้อความไม่มีลิงก์/เบอร์/รหัสซองหลุด', () => {
  const notFound = parseVoucherApiResponse(
    { success: false, error: 'NOT_FOUND', message: 'ไม่พบข้อมูลเบอร์นี้ในระบบ' },
    { code: 'AbC123xYz789', cleanPhone: FAKE_PHONE });
  assert.equal(notFound.terminal, true);
  assert.match(notFound.error, /ลงทะเบียน/);

  const leak = parseVoucherApiResponse(
    { success: false, message: `ซอง https://gift.truemoney.com/campaign/?v=AbC123xYz789 เบอร์ ${FAKE_PHONE} ใช้ไม่ได้` },
    { code: 'AbC123xYz789', cleanPhone: FAKE_PHONE });
  assert.equal(leak.terminal, true);
  assert.ok(!leak.error.includes('AbC123xYz789'));
  assert.ok(!leak.error.includes(FAKE_PHONE));
  assert.ok(!leak.error.includes('http'));
});

test('ซองเติมกระเป๋าแล้วเอาไปจ่ายออเดอร์ซ้ำไม่ได้ และกลับกัน', async (t) => {
  const dir = makeVoucherDir(t);
  const deps = { redeemVoucher: async () => ({ ok: true, amount: 100, payer: 'มะลิ' }) };

  const topup = await redeemTrueMoneyVoucher(dir, voucherUrl('CrossUse1234'), FAKE_PHONE,
    { source: 'web_wallet_topup', discordUserId: TOPUP_UID }, deps);
  assert.equal(topup.ok, true);
  const payOrder = await redeemTrueMoneyVoucher(dir, voucherUrl('CrossUse1234'), FAKE_PHONE,
    { source: 'web_store', orderRef: 'ORDER-1', discordUserId: TOPUP_UID }, deps);
  assert.equal(payOrder.ok, false);
  assert.equal(payOrder.status, 409);

  const orderPay = await redeemTrueMoneyVoucher(dir, voucherUrl('CrossUse5678'), FAKE_PHONE,
    { source: 'web_store', orderRef: 'ORDER-2', discordUserId: TOPUP_UID }, deps);
  assert.equal(orderPay.ok, true);
  const topupAfter = await redeemTrueMoneyVoucher(dir, voucherUrl('CrossUse5678'), FAKE_PHONE,
    { source: 'web_wallet_topup', discordUserId: TOPUP_UID }, deps);
  assert.equal(topupAfter.ok, false);
  // ออเดอร์ใบเดิมกดซ้ำทำต่อได้ ออเดอร์อื่นไม่ได้
  const sameOrder = await redeemTrueMoneyVoucher(dir, voucherUrl('CrossUse5678'), FAKE_PHONE,
    { source: 'web_store', orderRef: 'ORDER-2', discordUserId: TOPUP_UID }, deps);
  assert.equal(sameOrder.ok, true);
  assert.equal(sameOrder.duplicate, true);
  const otherOrder = await redeemTrueMoneyVoucher(dir, voucherUrl('CrossUse5678'), FAKE_PHONE,
    { source: 'web_store', orderRef: 'ORDER-3', discordUserId: TOPUP_UID }, deps);
  assert.equal(otherOrder.ok, false);

  // กระเป๋าเซิร์ฟผูกเซิร์ฟนั้น คนเดิมเซิร์ฟอื่นใช้ซ้ำไม่ได้
  const guildTopup = await redeemTrueMoneyVoucher(dir, voucherUrl('GuildUse1234'), FAKE_PHONE,
    { source: 'guild_roleshop', guildId: '111111111111111111', discordUserId: TOPUP_UID }, deps);
  assert.equal(guildTopup.ok, true);
  const otherGuild = await redeemTrueMoneyVoucher(dir, voucherUrl('GuildUse1234'), FAKE_PHONE,
    { source: 'guild_roleshop', guildId: '222222222222222222', discordUserId: TOPUP_UID }, deps);
  assert.equal(otherGuild.ok, false);
  const webAfterGuild = await redeemTrueMoneyVoucher(dir, voucherUrl('GuildUse1234'), FAKE_PHONE,
    { source: 'web_wallet_topup', discordUserId: TOPUP_UID }, deps);
  assert.equal(webAfterGuild.ok, false);
});

test('ผลกำกวมจากผู้ให้บริการค้างรายการ ไม่เรียกซ้ำและไม่ปล่อยซอง', async (t) => {
  const dir = makeVoucherDir(t);
  let calls = 0;
  const deps = {
    fetchImpl: async () => {
      calls++;
      return { ok: true, json: async () => ({ success: true }) };
    }
  };
  const meta = { source: 'web_wallet_topup', discordUserId: TOPUP_UID };
  const first = await redeemTrueMoneyVoucher(dir, voucherUrl('AmbigCode123'), FAKE_PHONE, meta, deps);
  assert.equal(first.ok, false);
  assert.equal(first.code, 'VOUCHER_STUCK');
  const second = await redeemTrueMoneyVoucher(dir, voucherUrl('AmbigCode123'), FAKE_PHONE, meta, deps);
  assert.equal(second.ok, false);
  assert.equal(calls, 3, 'เช็กก่อน รับซอง เช็กหลัง รอบเดียว กดซ้ำห้ามเรียกผู้ให้บริการอีก');
});

test('ผู้ให้บริการปฏิเสธชัดปล่อยซองให้ลองใหม่ได้', async (t) => {
  const dir = makeVoucherDir(t);
  let redeemCalls = 0;
  const deps = {
    fetchImpl: async (url) => {
      if (new URL(url).searchParams.get('action') === 'check') {
        return { ok: true, json: async () => ({ success: false, error: 'NOT_FOUND', message: 'ไม่พบข้อมูลเบอร์นี้ในระบบ' }) };
      }
      redeemCalls++;
      return redeemCalls === 1
        ? { ok: true, json: async () => ({ success: false, error: 'VOUCHER_USED', message: 'ซองถูกรับไปหมดแล้ว' }) }
        : { ok: true, json: async () => ({ success: true, amount: 80, name_owner: 'มะลิ' }) };
    }
  };
  const meta = { source: 'web_wallet_topup', discordUserId: TOPUP_UID };
  const failed = await redeemTrueMoneyVoucher(dir, voucherUrl('RetryApi1234'), FAKE_PHONE, meta, deps);
  assert.equal(failed.ok, false);
  const retried = await redeemTrueMoneyVoucher(dir, voucherUrl('RetryApi1234'), FAKE_PHONE, meta, deps);
  assert.equal(retried.ok, true);
  assert.equal(retried.amount, 80);
});
