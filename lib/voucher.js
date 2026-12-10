import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { PAPIKACHII_VOUCHER } = require('papika-fetcher');

const redeeming = new Set();

export function extractVoucherCode(input) {
  try {
    const u = new URL(String(input || '').trim());
    if (u.protocol !== 'https:' || u.hostname !== 'gift.truemoney.com') return null;
    const code = u.searchParams.get('v') || '';
    return /^[A-Za-z0-9]{6,64}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

function readTopups(topupsPath) {
  try {
    if (fs.existsSync(topupsPath)) {
      const parsed = JSON.parse(fs.readFileSync(topupsPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return {};
}

function writeAtomic(targetPath, data) {
  fs.writeFileSync(targetPath + '.tmp', JSON.stringify(data, null, 2));
  fs.renameSync(targetPath + '.tmp', targetPath);
}

export async function redeemTrueMoneyVoucher(botDataDir, voucherUrl, walletPhone, meta = {}) {
  const code = extractVoucherCode(voucherUrl);
  if (!code) {
    return { ok: false, status: 400, error: 'ลิงก์ซองอั่งเปา TrueMoney ไม่ถูกต้อง (ต้องขึ้นต้นด้วย https://gift.truemoney.com/campaign/?v=...)' };
  }

  const cleanPhone = String(walletPhone || '').replace(/\D/g, '');
  if (!/^0\d{9}$/.test(cleanPhone) || cleanPhone === '0800000000') {
    return { ok: false, status: 400, error: 'แอดมินยังไม่ได้ตั้งค่าเบอร์ TrueMoney Wallet จริงใน Security & Bot' };
  }

  const topupsPath = path.join(botDataDir, 'topups.json');
  if (redeeming.has(code)) {
    return { ok: false, status: 409, error: 'กำลังตรวจสอบซองอั่งเปานี้อยู่ กรุณารอสักครู่' };
  }
  const existing = readTopups(topupsPath);
  if (existing[code]) {
    return { ok: false, status: 409, error: 'ซองอั่งเปานี้ถูกใช้งานแล้ว' };
  }

  redeeming.add(code);
  try {
    const res = await PAPIKACHII_VOUCHER(`https://gift.truemoney.com/campaign/?v=${code}`, cleanPhone);
    const amount = Number(String(res?.amount ?? '').replace(/,/g, ''));
    if (res?.ok !== 'success' || !(amount > 0)) {
      return { ok: false, status: 400, error: res?.mes_err || 'เติมเงินซองอั่งเปาไม่สำเร็จ' };
    }

    const payer = String(res.name_owner || 'ไม่ระบุชื่อ')
      .replace(/^(Mr|Mrs|Ms|Dr|นางสาว|นาย|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.)\s*/i, '')
      .trim()
      .split(' ')[0];

    const updated = readTopups(topupsPath);
    updated[code] = {
      source: meta.source || 'web_store',
      orderRef: meta.orderRef || null,
      amount,
      payer,
      at: new Date().toISOString()
    };
    writeAtomic(topupsPath, updated);

    return { ok: true, code, amount, payer };
  } catch (err) {
    return { ok: false, status: 502, error: `ไม่สามารถตรวจสอบซองอั่งเปาได้: ${err.message}` };
  } finally {
    redeeming.delete(code);
  }
}
