export const THAI_BANKS = {
  '002': 'ธนาคารกรุงเทพ',
  '004': 'ธนาคารกสิกรไทย',
  '006': 'ธนาคารกรุงไทย',
  '011': 'ธนาคารทีทีบี',
  '014': 'ธนาคารไทยพาณิชย์',
  '025': 'ธนาคารกรุงศรีอยุธยา',
  '030': 'ธนาคารออมสิน',
  '069': 'ธนาคารเกียรตินาคินภัทร',
  '073': 'ธนาคารแลนด์ แอนด์ เฮ้าส์'
};

// สลิปจำลองของโหมดทดสอบ: เลขอ้างอิงขึ้นต้น TEST-SLIP- เสมอ
// ใช้เดินวงอนุมัติ/ปฏิเสธ/ส่งมอบจำลองเท่านั้น ตรวจกับธนาคารจริงไม่ได้
// และห้ามเอาไปบันทึกเป็นสลิปจริง (used_slips) เด็ดขาด
export const SIMULATED_SLIP_PREFIX = 'TEST-SLIP-';
export const SIMULATED_SLIP_BANK_LABEL = 'สลิปจำลอง (ทดสอบ ไม่ใช่เงินจริง)';

export function buildSimulatedSlipRef(orderRef) {
  const clean = String(orderRef || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
  return `${SIMULATED_SLIP_PREFIX}${clean || 'ORDER'}`;
}

export function isSimulatedSlipRef(value) {
  return String(value || '').trim().toUpperCase().startsWith(SIMULATED_SLIP_PREFIX);
}

export function crc16Ccitt(str) {
  let crc = 0xFFFF;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) ? (((crc << 1) ^ 0x1021) & 0xFFFF) : ((crc << 1) & 0xFFFF);
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function parseEmvTlv(raw) {
  const s = String(raw || '').trim();
  const map = {};
  let i = 0;
  while (i + 4 <= s.length) {
    const tag = s.slice(i, i + 2);
    const len = parseInt(s.slice(i + 2, i + 4), 10);
    if (!Number.isFinite(len) || len < 0 || i + 4 + len > s.length) break;
    map[tag] = s.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return map;
}

function tlv(tag, val) {
  const str = String(val ?? '');
  return `${tag}${String(str.length).padStart(2, '0')}${str}`;
}

export function buildPromptPayPayload(mobileOrId, amount = 0) {
  const cleanDigits = String(mobileOrId || '').replace(/\D/g, '');
  let target = '';
  let subTag = '01';
  if (/^0\d{9}$/.test(cleanDigits)) {
    target = '0066' + cleanDigits.slice(1);
    subTag = '01';
  } else if (/^\d{13}$/.test(cleanDigits)) {
    target = cleanDigits;
    subTag = '02';
  } else {
    throw new Error('เบอร์ PromptPay หรือเลขประจำตัวไม่ถูกต้อง');
  }

  const merchantAccount = tlv('00', 'A000000677010111') + tlv(subTag, target);
  const amt = Number(amount);
  const hasAmt = Number.isFinite(amt) && amt > 0;

  let body = '';
  body += tlv('00', '01');
  body += tlv('01', hasAmt ? '12' : '11');
  body += tlv('29', merchantAccount);
  body += tlv('53', '764');
  if (hasAmt) {
    body += tlv('54', amt.toFixed(2));
  }
  body += tlv('58', 'TH');
  body += '6304';
  const crc = crc16Ccitt(body);
  return body + crc;
}

export function verifyThaiSlipQr(rawQr) {
  const raw = String(rawQr || '').trim();
  if (isSimulatedSlipRef(raw)) {
    return { ok: false, simulated: true, error: 'สลิปจำลองใช้ตรวจกับธนาคารจริงไม่ได้ ใช้ได้เฉพาะวงทดสอบเท่านั้น' };
  }
  if (raw.length < 24 || raw.length > 512) {
    return { ok: false, error: 'รูปแบบข้อมูล QR สลิปไม่ถูกต้อง' };
  }
  const top = parseEmvTlv(raw);
  const crcGiven = String(top['91'] || top['63'] || '').toUpperCase();
  const crcCalc = crc16Ccitt(raw.slice(0, -4));
  if (!crcGiven || crcGiven.length !== 4 || crcGiven !== crcCalc) {
    return { ok: false, error: `ค่าตรวจสอบ CRC16 ไม่ตรงกัน (${crcGiven || '-'} ≠ ${crcCalc})` };
  }

  const sub = top['00'] ? parseEmvTlv(top['00']) : {};
  if (sub['00'] !== '000001' || !sub['02']) {
    return { ok: false, error: 'ไม่ใช่ QR ตรวจสอบสลิปธนาคารไทยมาตรฐาน (Mini-QR)' };
  }

  const ref = String(sub['02']).trim();
  if (!/^[A-Za-z0-9\-_]{6,64}$/.test(ref)) {
    return { ok: false, error: 'เลขอ้างอิงสลิปไม่อยู่ในรูปแบบที่รองรับ' };
  }

  const bankCode = String(sub['01'] || '').trim();
  const bankName = THAI_BANKS[bankCode] || (bankCode ? `รหัสธนาคาร ${bankCode}` : 'ธนาคารไทย');

  const amtRaw = Number(top['54']);
  const detectedAmount = Number.isFinite(amtRaw) && amtRaw > 0 ? Math.round(amtRaw * 100) / 100 : null;

  return {
    ok: true,
    ref,
    bankCode,
    bankName,
    detectedAmount
  };
}


export function normalizeReceiverName(name) {
  return String(name || '').toLowerCase().replace(/[\s._\-()]/g, '').replace(/^(นาย|นาง|นางสาว|mr|mrs|ms|miss)/, '');
}

// Returns { ok, configured, reason }. When SLIP_RECEIVER_NAME is set, an
// API-verified slip must name that receiver; paying your own account and
// submitting the real slip must not auto-deliver goods.
export function checkSlipReceiver(receiverName, expected = process.env.SLIP_RECEIVER_NAME || process.env.PROMPTPAY_RECEIVER_NAME || '') {
  const exp = normalizeReceiverName(expected);
  if (!exp) return { ok: true, configured: false, reason: 'receiver-check-not-configured' };
  const got = normalizeReceiverName(receiverName);
  if (!got) return { ok: false, configured: true, reason: 'slip-receiver-missing' };
  const ok = got.includes(exp) || exp.includes(got);
  return { ok, configured: true, reason: ok ? 'receiver-match' : 'receiver-mismatch' };
}

export async function verifySlipViaApi(rawQr, expectedAmount = 0, fetchImpl = fetch) {
  // สลิปจำลองไม่ยิง API ธนาคารเลย ไม่ว่าเครื่องจะมีกุญแจตรวจสลิปจริงหรือไม่
  if (isSimulatedSlipRef(rawQr)) {
    return { configured: false, verified: false, provider: 'test_simulated', simulated: true };
  }
  const slipOkKey = String(process.env.SLIPOK_API_KEY || '').trim();
  const slipOkBranch = String(process.env.SLIPOK_BRANCH_ID || '').trim();
  const easySlipToken = String(process.env.EASYSLIP_TOKEN || '').trim();

  if (slipOkKey && slipOkBranch) {
    try {
      const resp = await fetchImpl(`https://api.slipok.com/api/line/apikey/${encodeURIComponent(slipOkBranch)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-authorization': slipOkKey
        },
        body: JSON.stringify({
          data: String(rawQr || '').trim(),
          log: true,
          ...(expectedAmount > 0 ? { amount: Number(expectedAmount) } : {})
        }),
        signal: AbortSignal.timeout(10000)
      });
      const json = await resp.json().catch(() => null);
      const amt = Number(json?.data?.amount);
      if (resp.ok && json?.success && Number.isFinite(amt) && amt > 0) {
        return {
          configured: true,
          verified: true,
          provider: 'slipok',
          amount: Math.round(amt * 100) / 100,
          transRef: String(json?.data?.transRef || ''),
          receiverName: String(json?.data?.receiver?.displayName || json?.data?.receiver?.name || '')
        };
      }
      return {
        configured: true,
        verified: false,
        provider: 'slipok',
        error: String(json?.message || 'ไม่สามารถยืนยันยอดสลิปกับธนาคารได้')
      };
    } catch (err) {
      return { configured: true, verified: false, provider: 'slipok', error: err?.message || 'เชื่อมต่อ API ตรวจสลิปไม่สำเร็จ' };
    }
  }

  if (easySlipToken) {
    try {
      const url = `https://developer.easyslip.com/api/v1/verify?payload=${encodeURIComponent(String(rawQr || '').trim())}`;
      const resp = await fetchImpl(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${easySlipToken}` },
        signal: AbortSignal.timeout(10000)
      });
      const json = await resp.json().catch(() => null);
      const amt = Number(json?.data?.amount?.amount);
      if (resp.ok && json?.status === 200 && Number.isFinite(amt) && amt > 0) {
        return {
          configured: true,
          verified: true,
          provider: 'easyslip',
          amount: Math.round(amt * 100) / 100,
          transRef: String(json?.data?.transRef || ''),
          receiverName: String(json?.data?.receiver?.account?.name?.th || json?.data?.receiver?.account?.name?.en || '')
        };
      }
      return {
        configured: true,
        verified: false,
        provider: 'easyslip',
        error: String(json?.message || 'ไม่สามารถยืนยันยอดสลิปกับธนาคารได้')
      };
    } catch (err) {
      return { configured: true, verified: false, provider: 'easyslip', error: err?.message || 'เชื่อมต่อ API ตรวจสลิปไม่สำเร็จ' };
    }
  }

  return { configured: false, verified: false, provider: 'offline' };
}

