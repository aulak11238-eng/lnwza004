import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { PAPIKACHII_VOUCHER } = require('papika-fetcher');

const redeeming = new Set();

const TRUEMONEY_HEADERS = (code) => ({
  Accept: 'application/json',
  'Content-Type': 'application/json',
  'User-Agent':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  Referer: `https://gift.truemoney.com/campaign/?v=${code}`
});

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

export function normalizePayerName(rawName) {
  return String(rawName || 'ไม่ระบุชื่อ')
    .replace(/^(?:(?:Mrs|Miss|Ms|Mr|Dr)\.(?:\s*|$)|(?:Mrs|Miss|Ms|Mr|Dr)\s+|(?:นางสาว|นาย|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.)\s*)/i, '')
    .trim()
    .split(/\s+/)[0] || 'ไม่ระบุชื่อ';
}

export function parseVoucherVerifyResponse(vData) {
  const statusMsg = vData?.status?.message;
  if (statusMsg !== 'success') {
    return { ok: false, error: statusMsg ? `ข้อผิดพลาดซองอั่งเปา: ${statusMsg}` : 'ตรวจสอบซองไม่สำเร็จ' };
  }
  const voucher = vData?.data?.voucher || {};
  const ownerName = vData?.data?.owner_profile?.full_name || 'ไม่ระบุชื่อ';
  const amount = Number(String(voucher.amount_baht ?? '').replace(/,/g, ''));
  const available = Number.parseInt(String(voucher.available ?? '0'), 10);
  if (!Number.isFinite(available) || available <= 0) {
    return { ok: false, error: `ซองจากคุณ ${normalizePayerName(ownerName)} ถูกรับไปหมดแล้ว` };
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'ยอดเงินในซองไม่ถูกต้อง' };
  }
  return { ok: true, ownerName, amount, available };
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function verifyAndRedeemDirect(code, cleanPhone) {
  const headers = TRUEMONEY_HEADERS(code);
  const verifyUrl = `https://gift.truemoney.com/campaign/vouchers/${code}/verify?mobile=${cleanPhone}`;
  const verifyRes = await fetchJsonWithTimeout(verifyUrl, { method: 'GET', headers }, 10000);
  if (!verifyRes.ok || !verifyRes.data) {
    throw new Error(`verify HTTP ${verifyRes.status}`);
  }
  const parsed = parseVoucherVerifyResponse(verifyRes.data);
  if (!parsed.ok) {
    return { terminal: true, ok: false, error: parsed.error };
  }

  const redeemUrl = `https://gift.truemoney.com/campaign/vouchers/${code}/redeem`;
  const redeemRes = await fetchJsonWithTimeout(
    redeemUrl,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ mobile: cleanPhone, voucher_hash: code })
    },
    10000
  );
  if (redeemRes.ok && redeemRes.data?.status?.message === 'success') {
    const redeemAmt = Number(String(redeemRes.data?.data?.voucher?.amount_baht ?? parsed.amount).replace(/,/g, ''));
    return {
      ok: true,
      amount: Number.isFinite(redeemAmt) && redeemAmt > 0 ? redeemAmt : parsed.amount,
      payer: normalizePayerName(redeemRes.data?.data?.owner_profile?.full_name || parsed.ownerName)
    };
  }
  const errMsg = redeemRes.data?.status?.message;
  if (errMsg) {
    return { terminal: true, ok: false, error: errMsg === 'CANNOT_GET_OWN_VOUCHER' ? 'ไม่สามารถรับซองอั่งเปาของตัวเองได้' : errMsg };
  }
  throw new Error(`redeem HTTP ${redeemRes.status}`);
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
    let amount = 0;
    let payer = 'ไม่ระบุชื่อ';
    let redeemedOk = false;

    try {
      const direct = await verifyAndRedeemDirect(code, cleanPhone);
      if (direct.ok) {
        amount = direct.amount;
        payer = direct.payer;
        redeemedOk = true;
      } else if (direct.terminal) {
        return { ok: false, status: 400, error: direct.error };
      }
    } catch {
      // Fallback to papika-fetcher if direct request is blocked or fails at network layer
    }

    if (!redeemedOk) {
      const res = await PAPIKACHII_VOUCHER(`https://gift.truemoney.com/campaign/?v=${code}`, cleanPhone);
      amount = Number(String(res?.amount ?? '').replace(/,/g, ''));
      if (res?.ok !== 'success' || !(amount > 0)) {
        return { ok: false, status: 400, error: res?.mes_err || 'เติมเงินซองอั่งเปาไม่สำเร็จ' };
      }
      payer = normalizePayerName(res.name_owner);
    }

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
