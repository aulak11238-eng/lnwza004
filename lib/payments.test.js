import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPromptPayPayload, crc16Ccitt, parseEmvTlv, verifyThaiSlipQr, checkSlipReceiver } from './payments.js';

function makeSlipQr({ bank = '014', ref = 'SLIP20261211AABB', amount = '' } = {}) {
  const sub = `0006000001` + `01${String(bank.length).padStart(2, '0')}${bank}` + `02${String(ref.length).padStart(2, '0')}${ref}`;
  let payload = `00${String(sub.length).padStart(2, '0')}${sub}5102TH`;
  if (amount) {
    payload += `54${String(amount.length).padStart(2, '0')}${amount}`;
  }
  payload += '9104';
  return payload + crc16Ccitt(payload);
}

test('buildPromptPayPayload builds valid EMVCo TLV with CRC16', () => {
  const qr = buildPromptPayPayload('0812345678', 59);
  assert.ok(qr.includes('0066812345678'));
  assert.ok(qr.includes('540559.00'));
  const tlv = parseEmvTlv(qr);
  assert.equal(tlv['58'], 'TH');
  assert.equal(tlv['53'], '764');
  assert.equal(tlv['63'], crc16Ccitt(qr.slice(0, -4)));
});

test('buildPromptPayPayload rejects invalid target phone', () => {
  assert.throws(() => buildPromptPayPayload('123', 10));
});

test('verifyThaiSlipQr accepts valid Thai bank Mini-QR slip and parses bank + ref', () => {
  const sample = makeSlipQr({ bank: '004', ref: 'KBANK99887766', amount: '59.00' });
  const res = verifyThaiSlipQr(sample);
  assert.equal(res.ok, true);
  assert.equal(res.bankCode, '004');
  assert.equal(res.bankName, 'ธนาคารกสิกรไทย');
  assert.equal(res.ref, 'KBANK99887766');
  assert.equal(res.detectedAmount, 59);
});

test('verifyThaiSlipQr rejects tampered CRC16', () => {
  const sample = makeSlipQr({ ref: 'SCB12345678' });
  const tampered = sample.slice(0, -1) + (sample.endsWith('0') ? '1' : '0');
  const res = verifyThaiSlipQr(tampered);
  assert.equal(res.ok, false);
});

test('verifyThaiSlipQr rejects non-Mini-QR payload even with valid CRC', () => {
  const pp = buildPromptPayPayload('0812345678', 59);
  const res = verifyThaiSlipQr(pp);
  assert.equal(res.ok, false);
});

test('verifySlipViaApi returns unconfigured when no Slip API env keys are set', async () => {
  const { verifySlipViaApi } = await import('./payments.js');
  const prevKey = process.env.SLIPOK_API_KEY;
  const prevBranch = process.env.SLIPOK_BRANCH_ID;
  const prevEasy = process.env.EASYSLIP_TOKEN;
  delete process.env.SLIPOK_API_KEY;
  delete process.env.SLIPOK_BRANCH_ID;
  delete process.env.EASYSLIP_TOKEN;
  try {
    const out = await verifySlipViaApi('dummy', 50);
    assert.equal(out.configured, false);
    assert.equal(out.verified, false);
  } finally {
    if (prevKey !== undefined) process.env.SLIPOK_API_KEY = prevKey;
    if (prevBranch !== undefined) process.env.SLIPOK_BRANCH_ID = prevBranch;
    if (prevEasy !== undefined) process.env.EASYSLIP_TOKEN = prevEasy;
  }
});


test('checkSlipReceiver blocks slip paid to a different receiver', () => {
  assert.equal(checkSlipReceiver('นาย สมชาย ใจดี', 'สมชาย ใจดี').ok, true);
  assert.equal(checkSlipReceiver('นาย โจร หลอกโอน', 'สมชาย ใจดี').ok, false);
  assert.equal(checkSlipReceiver('', 'สมชาย ใจดี').ok, false);
  assert.equal(checkSlipReceiver('ใครก็ได้', '').configured, false);
});
