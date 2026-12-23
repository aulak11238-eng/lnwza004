import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  voucherNoPayoutMessage,
  voucherFailMessage,
  voucherDuplicateMessage,
  voucherAmountMismatchMessage,
  voucherTopupSuccessMessage,
  voucherOrderSuccessMessage,
  mainGuildRoleLine
} = require('./voucherMessages.cjs');

const BANNED = /ทดสอบ|อย่างไร้รอยต่อ|ยกระดับ|ปลดล็อกประสบการณ์|ในยุคดิจิทัล/;

test('ข้อความรับซองครบทุกกรณีและไม่มีคำต้องห้าม', () => {
  const messages = [
    voucherNoPayoutMessage(),
    voucherNoPayoutMessage({ guild: true }),
    voucherFailMessage('VOUCHER_NOT_FOUND'),
    voucherFailMessage('CANNOT_GET_OWN_VOUCHER'),
    voucherDuplicateMessage({ amount: 100, balance: 250, ref: 'TOP-1' }),
    voucherAmountMismatchMessage({ amountReceived: 50, dueBefore: 199, stillDue: 149, orderRef: 'MV-1' }),
    voucherAmountMismatchMessage({ amountReceived: 300, dueBefore: 199, excess: 101, orderRef: 'MV-1' }),
    voucherTopupSuccessMessage({ amount: 100, balance: 250, ref: 'TOP-1' }),
    voucherOrderSuccessMessage({
      amount: 199, orderRef: 'MV-1', title: 'แพ็ก AI',
      entitlementLabel: 'แพ็ก AI 250,000 โทเคน/เดือน',
      whereUse: 'ใช้คำสั่ง /ai ใน Discord เซิร์ฟที่เลือกไว้',
      roleLines: [mainGuildRoleLine({ roleTitle: 'ลูกค้า VIP', guildName: 'meovv หลัก', confirmed: true })]
    })
  ];
  for (const message of messages) {
    assert.ok(message.length > 10, message);
    assert.doesNotMatch(message, BANNED, message);
  }
});

test('สำเร็จบอกเงินเข้าจริง สิทธิ์ออกแล้ว ใช้ตรงไหน ได้ยศอะไรในเซิร์ฟหลัก', () => {
  const message = voucherOrderSuccessMessage({
    amount: 199, orderRef: 'MV-9', title: 'แพ็ก AI',
    entitlementLabel: 'แพ็ก AI 250,000 โทเคน/เดือน',
    whereUse: 'ใช้คำสั่ง /ai ใน Discord เซิร์ฟที่เลือกไว้',
    roleLines: [mainGuildRoleLine({ roleTitle: 'ลูกค้า VIP', guildName: 'meovv หลัก', confirmed: true })]
  });
  assert.match(message, /เงินเข้าจริงแล้ว ฿199/);
  assert.match(message, /สิทธิ์ออกแล้ว/);
  assert.match(message, /\/ai/);
  assert.match(message, /ได้ยศ ลูกค้า VIP ในเซิร์ฟหลัก meovv หลัก แล้ว/);
});

test('ยอดขาดบอกขาดเท่าไหร่ ยอดเกินบอกเกินเท่าไหร่ รับซ้ำไม่เติมซ้ำ', () => {
  assert.match(
    voucherAmountMismatchMessage({ amountReceived: 50, dueBefore: 199, stillDue: 149, orderRef: 'MV-1' }),
    /ขาดอีก ฿149/
  );
  assert.match(
    voucherAmountMismatchMessage({ amountReceived: 300, dueBefore: 199, excess: 101, orderRef: 'MV-1' }),
    /เกินราคามา ฿101/
  );
  assert.match(voucherDuplicateMessage({ amount: 100 }), /ไม่ได้เติมเงินซ้ำ/);
  assert.match(voucherNoPayoutMessage(), /ซองของคุณยังไม่ถูกใช้/);
  assert.doesNotMatch(voucherFailMessage('VOUCHER_NOT_FOUND'), /VOUCHER_NOT_FOUND/);
});
