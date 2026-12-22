import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { PAPIKACHII_VOUCHER } = require('papika-fetcher');

const { createWalletLedger, toSatang } = require('./walletLedger.cjs');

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
    return { ok: false, error: statusMsg ? `ซองอั่งเปามีปัญหา: ${statusMsg}` : 'เช็กซองไม่สำเร็จ' };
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
    return { terminal: true, ok: false, error: errMsg === 'CANNOT_GET_OWN_VOUCHER' ? 'รับซองของตัวเองไม่ได้' : errMsg };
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

// เปิดแกนกระเป๋าหลักบนฐานเดียวกับเว็บ/บอท เพื่อจองซองและเช็กคีย์เติมเงินในฐานข้อมูล
// ไม่พึ่งไฟล์ topups.json หรือความจำในโปรเซสอีกต่อไป
function openWalletLedger(botDataDir) {
  fs.mkdirSync(botDataDir, { recursive: true });
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(botDataDir, 'meovv.db'));
  try {
    return { db, ledger: createWalletLedger({ db, dataDir: botDataDir }) };
  } catch (err) {
    try { db.close(); } catch {}
    throw err;
  }
}

// ซองที่รับสำเร็จไปแล้ว: เจ้าของเดิมกดซ้ำให้คืนยอดเดิมไปเติมต่อ/ปิดออเดอร์ต่อได้
// คนอื่นหรือออเดอร์อื่นหยิบซองใบเดิมมาใช้ ตอบว่าใช้แล้วอย่างเดียว ไม่บอกยอด
function redeemedClaimResult(claim, code, meta) {
  const ownerId = String(claim.discordUserId || '');
  const orderRef = String(claim.orderRef || '');
  if (meta.discordUserId && ownerId && String(meta.discordUserId) !== ownerId) {
    return { ok: false, status: 409, error: 'ซองอั่งเปานี้ใช้ไปแล้ว' };
  }
  if (meta.orderRef && orderRef && String(meta.orderRef) !== orderRef) {
    return { ok: false, status: 409, error: 'ซองอั่งเปานี้ใช้ไปแล้ว' };
  }
  if (!(claim.amount > 0)) {
    return { ok: false, status: 409, error: 'ซองอั่งเปานี้ใช้ไปแล้ว' };
  }
  return { ok: true, code, amount: claim.amount, payer: claim.payer || 'ไม่ระบุชื่อ', duplicate: true };
}

export async function redeemTrueMoneyVoucher(botDataDir, voucherUrl, walletPhone, meta = {}, deps = {}) {
  const code = extractVoucherCode(voucherUrl);
  if (!code) {
    return { ok: false, status: 400, code: 'VOUCHER_LINK_INVALID', error: 'ลิงก์ซองอั่งเปาไม่ถูกต้อง วางลิงก์เต็มที่ขึ้นต้นด้วย https://gift.truemoney.com/campaign/?v=... ยังไม่ได้หักเงินและซองยังไม่ถูกใช้' };
  }

  const cleanPhone = String(walletPhone || '').replace(/\D/g, '');
  if (!/^0\d{9}$/.test(cleanPhone) || cleanPhone === '0800000000') {
    return { ok: false, status: 400, error: 'แอดมินยังไม่ได้ตั้งค่าเบอร์ TrueMoney Wallet จริงใน Security & Bot' };
  }

  const topupsPath = path.join(botDataDir, 'topups.json');
  let db = null;
  let ledger = null;
  let claimed = null;
  try {
    ({ db, ledger } = openWalletLedger(botDataDir));

    // ข้อมูลรุ่นเก่า: ซองที่เคยรับไว้อยู่ใน topups.json หรือประวัติเติมกระเป๋า
    // ยกเข้าแถวจองในฐานก่อนตัดสิน จะได้กันซ้ำได้แม้ไฟล์เดิมหายในรอบหน้า
    if (!ledger.getVoucherClaim(code)) {
      const legacy = readTopups(topupsPath)[code];
      const legacyAmount = Number(legacy?.amount);
      if (legacy && legacyAmount > 0) {
        ledger.completeVoucherClaim({
          code,
          amountSatang: toSatang(legacyAmount),
          payer: legacy.payer || '',
          source: legacy.source || 'legacy_topups',
          orderRef: legacy.orderRef || '',
          discordUserId: legacy.discordUserId || legacy.userId || ''
        });
      } else {
        const tx = ledger.findByIdempotencyKey(`topup:${code}`);
        if (tx && tx.amount > 0) {
          ledger.completeVoucherClaim({
            code,
            amountSatang: tx.amountSatang,
            source: 'legacy_wallet_tx',
            discordUserId: tx.discordUserId
          });
        }
      }
    }

    claimed = ledger.claimVoucher({
      code,
      source: meta.source || 'web_store',
      orderRef: meta.orderRef || '',
      discordUserId: meta.discordUserId || ''
    });
    if (claimed.state === 'redeemed') return redeemedClaimResult(claimed.claim, code, meta);
    if (claimed.state === 'in_progress') {
      return { ok: false, status: 409, error: 'กำลังเช็กซองอั่งเปานี้อยู่ รอสักครู่' };
    }
    if (claimed.state === 'stuck') {
      return {
        ok: false, status: 409,
        error: 'ซองนี้ค้างตรวจจากรอบก่อน ทีมงานต้องเช็กยอดให้ก่อน ทักแอดมินพร้อมเวลาที่กดเติมหน่อย'
      };
    }

    let amount = 0;
    let payer = 'ไม่ระบุชื่อ';
    let redeemedOk = false;

    if (typeof deps.redeemVoucher === 'function') {
      // ทางเทสต์จำลองในเครื่องเท่านั้น ไม่แตะเงินจริง
      const fake = await deps.redeemVoucher(code, cleanPhone);
      if (!fake?.ok || !(Number(fake.amount) > 0)) {
        ledger.releaseVoucherClaim(code, { stuck: claimed.tookOver });
        return claimed.tookOver
          ? { ok: false, status: 409, error: 'ซองนี้ค้างตรวจจากรอบก่อน ทีมงานต้องเช็กยอดให้ก่อน ทักแอดมินพร้อมเวลาที่กดเติมหน่อย' }
          : { ok: false, status: 400, error: fake?.error || 'เติมเงินซองอั่งเปาไม่สำเร็จ' };
      }
      amount = Number(fake.amount);
      payer = fake.payer || payer;
      redeemedOk = true;
    } else {
      try {
        const direct = await verifyAndRedeemDirect(code, cleanPhone);
        if (direct.ok) {
          amount = direct.amount;
          payer = direct.payer;
          redeemedOk = true;
        } else if (direct.terminal) {
          ledger.releaseVoucherClaim(code, { stuck: claimed.tookOver });
          return claimed.tookOver
            ? { ok: false, status: 409, error: 'ซองนี้ค้างตรวจจากรอบก่อน ทีมงานต้องเช็กยอดให้ก่อน ทักแอดมินพร้อมเวลาที่กดเติมหน่อย' }
            : { ok: false, status: 400, error: direct.error };
        }
      } catch {
        // ขอตรงไม่ได้หรือเน็ตพัง ค่อยลองผ่าน papika-fetcher
      }

      if (!redeemedOk) {
        const res = await PAPIKACHII_VOUCHER(`https://gift.truemoney.com/campaign/?v=${code}`, cleanPhone);
        amount = Number(String(res?.amount ?? '').replace(/,/g, ''));
        if (res?.ok !== 'success' || !(amount > 0)) {
          ledger.releaseVoucherClaim(code, { stuck: claimed.tookOver });
          return claimed.tookOver
            ? { ok: false, status: 409, error: 'ซองนี้ค้างตรวจจากรอบก่อน ทีมงานต้องเช็กยอดให้ก่อน ทักแอดมินพร้อมเวลาที่กดเติมหน่อย' }
            : { ok: false, status: 400, error: res?.mes_err || 'เติมเงินซองอั่งเปาไม่สำเร็จ' };
        }
        payer = normalizePayerName(res.name_owner);
      }
    }

    // บันทึกยอดที่รับสำเร็จลงฐานก่อนคืนผล ขั้นเติมกระเป๋า/ปิดออเดอร์พังกลางทาง
    // กดซองเดิมซ้ำจะได้ยอดเดิมกลับไปทำต่อ ไม่ต้องรับซองจากผู้ให้บริการซ้ำ
    const completed = ledger.completeVoucherClaim({
      code,
      amountSatang: toSatang(amount),
      payer,
      source: meta.source || 'web_store',
      orderRef: meta.orderRef || '',
      discordUserId: meta.discordUserId || ''
    });
    if (completed.duplicate) return redeemedClaimResult(completed.claim, code, meta);

    // สำเนาไฟล์เดิมไว้ให้โค้ดรุ่นเก่าอ่าน ยอดจริงตัดสินจากฐานข้อมูล
    try {
      const updated = readTopups(topupsPath);
      updated[code] = {
        source: meta.source || 'web_store',
        orderRef: meta.orderRef || null,
        discordUserId: meta.discordUserId || null,
        amount,
        payer,
        at: new Date().toISOString()
      };
      writeAtomic(topupsPath, updated);
    } catch {}

    return { ok: true, code, amount, payer, duplicate: false };
  } catch (err) {
    if (ledger && claimed?.state === 'claimed') {
      try { ledger.releaseVoucherClaim(code, { stuck: claimed.tookOver }); } catch {}
    }
    return { ok: false, status: 502, error: `เช็กซองอั่งเปาไม่ได้: ${err.message}` };
  } finally {
    try { db?.close(); } catch {}
  }
}
