import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);

const { createWalletLedger, toSatang } = require('./walletLedger.cjs');
const { voucherFailMessage, voucherNoPayoutMessage, voucherDuplicateMessage } = require('./voucherMessages.cjs');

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
    return { ok: false, code: 'VOUCHER_REDEEM_FAILED', error: voucherFailMessage(statusMsg) };
  }
  const voucher = vData?.data?.voucher || {};
  const ownerName = vData?.data?.owner_profile?.full_name || 'ไม่ระบุชื่อ';
  const amount = Number(String(voucher.amount_baht ?? '').replace(/,/g, ''));
  const available = Number.parseInt(String(voucher.available ?? '0'), 10);
  if (!Number.isFinite(available) || available <= 0) {
    return { ok: false, code: 'VOUCHER_ALREADY_USED', error: `ซองจากคุณ ${normalizePayerName(ownerName)} ถูกรับไปหมดแล้ว จ่ายด้วยซองใบใหม่หรือพร้อมเพย์แทนได้เลย` };
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, code: 'VOUCHER_AMOUNT_INVALID', error: 'ยอดเงินในซองอ่านไม่ได้ ซองยังไม่ถูกใช้ ลองซองใบอื่นหรือจ่ายด้วยพร้อมเพย์แทนได้เลย' };
  }
  return { ok: true, ownerName, amount, available };
}

// ผู้ให้บริการรับซองตัวเดียวของร้าน: API รับซองที่เจ้าของกำหนด
// GET phone + giftLink + action=check เงินเข้าบัญชีเบอร์ที่ส่งไป
// เรียกจากเซิร์ฟเวอร์เท่านั้น เบอร์มาจากค่าตั้งร้าน/เซิร์ฟเจ้าของออเดอร์
// ลิงก์ซองสร้างใหม่จากรหัสที่ผ่านการตรวจ ไม่ส่งข้อความดิบของลูกค้าไป
// ห้ามบันทึก URL คำขอลง log เพราะในนั้นมีทั้งเบอร์รับเงินและลิงก์ซอง
export const VOUCHER_API_URL = 'https://foryou.xworms.xyz/api.php';

export function buildVoucherApiUrl(code, cleanPhone, { check = false } = {}) {
  const url = new URL(VOUCHER_API_URL);
  if (check) url.searchParams.set('action', 'check');
  url.searchParams.set('phone', cleanPhone);
  url.searchParams.set('giftLink', `https://gift.truemoney.com/campaign/?v=${code}`);
  return url.toString();
}

// รหัสซองคือกุญแจเงิน เก็บลงฐานเฉพาะแฮชของมัน ลิงก์ซองจริงไม่ถูกบันทึก
// และไม่ส่งกลับเบราว์เซอร์ คีย์กันซ้ำทุกชั้นใช้แฮชนี้แทนรหัสจริง
export function voucherClaimKey(code) {
  return crypto.createHash('sha256').update(`meovv-voucher:${String(code || '')}`).digest('hex');
}

function amountToSatang(value) {
  const num = Number(String(value ?? '').replace(/,/g, '').trim());
  if (!Number.isFinite(num) || num <= 0 || num > 1_000_000) return 0;
  const satang = Math.round(num * 100);
  // ยอดต้องลงตัวระดับสตางค์ ยอดทศนิยมเกิน 2 ตำแหน่งถือว่าอ่านผิด ไม่ปัดให้เอง
  if (Math.abs(num * 100 - satang) > 0.001) return 0;
  return satang;
}

function firstField(data, names) {
  for (const name of names) {
    const value = name.split('.').reduce((acc, key) => acc?.[key], data);
    if (value !== undefined && value !== null && String(value).trim() !== '') return value;
  }
  return undefined;
}

// ข้อความจากผู้ให้บริการโชว์ลูกค้าได้เฉพาะแบบตัดสั้นและไม่มีลิงก์/เบอร์/รหัสซองปน
function safeProviderMessage(raw, code, cleanPhone) {
  let msg = String(raw || '').replace(/https?:\/\/\S+/gi, '').trim();
  if (code) msg = msg.split(code).join('');
  if (cleanPhone) msg = msg.split(cleanPhone).join('');
  msg = msg.replace(/\b0\d{9}\b/g, '').replace(/\s+/g, ' ').trim().slice(0, 160);
  return msg;
}

// แยกผลตอบกลับเป็นสามแบบเท่านั้น:
// ok = รับสำเร็จและยอดอ่านได้ชัด / terminal = ผู้ให้บริการปฏิเสธชัด ซองยังไม่ถูกใช้
// ambiguous = ไม่รู้ว่าเงินขยับหรือยัง ห้ามลองซ้ำ ห้ามปล่อยซอง ค้างให้แอดมินเช็กยอด
export function parseVoucherApiResponse(data, { code = '', cleanPhone = '' } = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ambiguous: true, error: 'ผู้ให้บริการรับซองตอบกลับอ่านไม่ได้' };
  }
  const success = data.success === true || data.status === 'success' || data.ok === true;
  const failed = data.success === false || data.ok === false
    || (typeof data.status === 'string' && data.status !== 'success');
  if (!success && failed) {
    const errCode = String(firstField(data, ['error', 'code', 'status']) || '').toUpperCase();
    if (errCode === 'NOT_FOUND' || errCode === 'INVALID_PHONE') {
      return {
        terminal: true,
        error: 'เบอร์รับเงินของร้านยังไม่ได้ลงทะเบียนกับผู้ให้บริการรับซอง แอดมินต้องลงทะเบียนเบอร์ก่อน ซองของคุณยังไม่ถูกใช้'
      };
    }
    const msg = safeProviderMessage(firstField(data, ['message', 'mes_err', 'error_message']), code, cleanPhone);
    return { terminal: true, error: msg || 'รับซองอั่งเปาไม่สำเร็จ ซองยังไม่ถูกใช้' };
  }
  if (!success) {
    return { ambiguous: true, error: 'ผู้ให้บริการรับซองตอบกลับไม่ชัด' };
  }
  const satangField = Number(String(firstField(data, [
    'amount_satang', 'amountSatang', 'total_satang', 'data.amount_satang', 'data.total_satang'
  ]) ?? '').replace(/,/g, ''));
  const satang = Number.isFinite(satangField) && satangField > 0
    ? Math.round(satangField)
    : amountToSatang(firstField(data, [
      'amount', 'amount_baht', 'received_amount', 'money', 'value',
      'total', 'totalAmount', 'total_amount', 'balance', 'received',
      'data.amount', 'data.amount_baht', 'data.received_amount',
      'data.total', 'data.balance',
      'data.voucher.amount_baht', 'data.voucher.amount'
    ]));
  // สำเร็จแต่ยอดในผลตอบกลับอ่านไม่ได้ คืนยอดศูนย์ให้ชั้นบนเทียบยอดเช็กก่อน/หลัง
  // ถ้ายังตัดสินยอดไม่ได้ ชั้นบนเก็บค้างให้แอดมิน ห้ามเดายอด ห้ามรับซ้ำ
  // ถ้าผลตอบกลับระบุเบอร์ปลายทาง ต้องตรงกับเบอร์ร้านที่ส่งไปเท่านั้น
  const receiver = String(firstField(data, [
    'phone', 'receiver_phone', 'receiver', 'mobile', 'data.phone', 'data.receiver_phone', 'data.mobile'
  ]) || '').replace(/\D/g, '');
  if (receiver.length >= 4 && cleanPhone && !receiver.endsWith(cleanPhone.slice(-4))) {
    return { ambiguous: true, error: 'ยอดซองเข้าบัญชีปลายทางไม่ตรงกับเบอร์ร้าน' };
  }
  const payerRaw = firstField(data, [
    'name_owner', 'owner_name', 'payer', 'sender_name', 'name',
    'data.name_owner', 'data.owner_name', 'data.owner_profile.full_name', 'data.payer'
  ]);
  return {
    ok: true,
    amount: satang / 100,
    payer: normalizePayerName(safeProviderMessage(payerRaw, code, cleanPhone) || 'ไม่ระบุชื่อ')
  };
}

async function voucherApiRequest(code, cleanPhone, fetchImpl, { check = false } = {}) {
  const res = await fetchImpl(buildVoucherApiUrl(code, cleanPhone, { check }), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
    redirect: 'error'
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) return null;
  return parseVoucherApiResponse(data, { code, cleanPhone });
}

// เช็กยอดก่อน รับซองเข้ากระเป๋าเจ้าของร้าน เช็กยอดหลัง
// เช็กยอดไม่ได้ไม่ขวางการรับซอง ยอดตัดสินจากผลรับซองก่อน
// ผลรับซองไม่มียอด ค่อยใช้ยอดเช็กก่อนหรือส่วนต่างยอดรวมหลังรับ
// ตัดสินยอดไม่ได้เลย = ambiguous ค้างให้แอดมินเช็ก ห้ามเดา ห้ามรับซ้ำ
async function redeemViaVoucherApi(code, cleanPhone, fetchImpl) {
  let before = null;
  try {
    const checked = await voucherApiRequest(code, cleanPhone, fetchImpl, { check: true });
    if (checked?.ok) before = checked.amount;
  } catch { /* เช็กก่อนไม่ได้ รับซองต่อ */ }

  let redeemed;
  try {
    redeemed = await voucherApiRequest(code, cleanPhone, fetchImpl);
  } catch {
    // เน็ตขาด/หมดเวลาหลังส่งคำขอไปแล้ว เงินอาจเข้าบัญชีร้านไปแล้ว
    return { ambiguous: true, error: 'เชื่อมต่อผู้ให้บริการรับซองไม่ได้' };
  }
  if (!redeemed) return { ambiguous: true, error: 'ผู้ให้บริการรับซองตอบกลับไม่สมบูรณ์' };
  if (!redeemed.ok) return redeemed;

  let after = null;
  try {
    const checked = await voucherApiRequest(code, cleanPhone, fetchImpl, { check: true });
    if (checked?.ok) after = checked.amount;
  } catch { /* เช็กหลังไม่ได้ ใช้ยอดจากผลรับซอง */ }

  let amount = redeemed.amount;
  if (!(amount > 0) && before > 0) amount = before;
  if (!(amount > 0) && before !== null && after !== null && after > before) amount = after - before;
  // ยอดรวมหลังรับเพิ่มขึ้นน้อยกว่ายอดที่แจ้ง แปลว่าเงินเข้าจริงน้อยกว่าที่แจ้ง
  // เข้าเงินตามยอดจริงที่น้อยกว่าเท่านั้น ไม่เติมเกินเงินที่เข้ากระเป๋าเจ้าของร้าน
  if (amount > 0 && before !== null && after !== null && after > before && after - before < amount) {
    amount = after - before;
  }
  if (!(amount > 0)) return { ambiguous: true, error: 'รับซองสำเร็จแต่ยอดเงินอ่านไม่ได้' };
  return { ok: true, amount: Math.round(amount * 100) / 100, payer: redeemed.payer };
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

// ผูกซองกับวัตถุประสงค์เดียวตลอดชีวิตซอง: ออเดอร์ใบนั้น / กระเป๋าเซิร์ฟนั้น /
// กระเป๋าเว็บของคนนั้น ซองที่เติมกระเป๋าแล้วเอาไปจ่ายออเดอร์ซ้ำไม่ได้
// และซองที่จ่ายออเดอร์แล้วเอาไปเติมกระเป๋าซ้ำไม่ได้ คืนยอดเดิมให้เฉพาะ
// การกดซ้ำเพื่อทำขั้นเดิมต่อให้จบ (เติมต่อ/ปิดออเดอร์ใบเดิม)
export function voucherBinding(meta = {}) {
  if (meta.orderRef) return String(meta.orderRef).slice(0, 40);
  if (meta.guildId) return `guild:${String(meta.guildId).replace(/[^0-9]/g, '')}`.slice(0, 40);
  return '';
}

function redeemedClaimResult(claim, code, meta) {
  const ownerId = String(claim.discordUserId || '');
  const claimBinding = String(claim.orderRef || '');
  const binding = voucherBinding(meta);
  const used = { ok: false, status: 409, code: 'VOUCHER_ALREADY_USED', error: voucherDuplicateMessage() };
  if (!(claim.amount > 0)) return used;
  if (claimBinding !== binding) return used;
  if (!binding) {
    // เติมกระเป๋าเว็บ: ต้องเป็นเจ้าของเดิมเท่านั้น ไม่มีเจ้าของบันทึกไว้ = ใช้ซ้ำไม่ได้
    if (!ownerId || String(meta.discordUserId || '') !== ownerId) return used;
  } else if (ownerId && meta.discordUserId && String(meta.discordUserId) !== ownerId) {
    return used;
  }
  return { ok: true, code, amount: claim.amount, payer: claim.payer || 'ไม่ระบุชื่อ', duplicate: true };
}

export async function redeemTrueMoneyVoucher(botDataDir, voucherUrl, walletPhone, meta = {}, deps = {}) {
  const code = extractVoucherCode(voucherUrl);
  if (!code) {
    return { ok: false, status: 400, code: 'VOUCHER_LINK_INVALID', error: 'ลิงก์ซองอั่งเปาไม่ถูกต้อง วางลิงก์เต็มที่ขึ้นต้นด้วย https://gift.truemoney.com/campaign/?v=... ยังไม่ได้หักเงินและซองยังไม่ถูกใช้' };
  }

  const cleanPhone = String(walletPhone || '').replace(/\D/g, '');
  if (!/^0[689]\d{8}$/.test(cleanPhone) || cleanPhone === '0800000000') {
    return { ok: false, status: 400, code: 'PAYOUT_NOT_CONFIGURED', error: voucherNoPayoutMessage({ guild: meta.guild === true }) };
  }

  const topupsPath = path.join(botDataDir, 'topups.json');
  let db = null;
  let ledger = null;
  let claimed = null;
  let claimKey = voucherClaimKey(code);
  try {
    ({ db, ledger } = openWalletLedger(botDataDir));

    // ข้อมูลรุ่นเก่า: ซองที่เคยรับไว้อยู่ใน topups.json หรือประวัติเติมกระเป๋า
    // ยกเข้าแถวจองในฐานก่อนตัดสิน จะได้กันซ้ำได้แม้ไฟล์เดิมหายในรอบหน้า
    // แถวเก่าใช้รหัสจริงเป็นคีย์อยู่แล้วคงคีย์เดิมไว้กันเติมซ้ำ ส่วนซองใหม่
    // เก็บเฉพาะแฮชของรหัสซอง ลิงก์ซองจริงไม่ลงฐานและไม่หลุดไปเบราว์เซอร์
    claimKey = ledger.getVoucherClaim(code) ? code : voucherClaimKey(code);
    if (!ledger.getVoucherClaim(code)) {
      const legacy = readTopups(topupsPath)[code];
      const legacyAmount = Number(legacy?.amount);
      if (legacy && legacyAmount > 0) {
        claimKey = code;
        ledger.completeVoucherClaim({
          code,
          amountSatang: toSatang(legacyAmount),
          payer: legacy.payer || '',
          source: legacy.source || 'legacy_topups',
          orderRef: legacy.orderRef || (legacy.guildId ? `guild:${String(legacy.guildId).replace(/[^0-9]/g, '')}` : ''),
          discordUserId: legacy.discordUserId || legacy.userId || ''
        });
      } else {
        const tx = ledger.findByIdempotencyKey(`topup:${code}`);
        if (tx && tx.amount > 0) {
          claimKey = code;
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
      code: claimKey,
      source: meta.source || 'web_store',
      orderRef: voucherBinding(meta),
      discordUserId: meta.discordUserId || ''
    });
    if (claimed.state === 'redeemed') return redeemedClaimResult(claimed.claim, claimKey, meta);
    if (claimed.state === 'in_progress') {
      return { ok: false, status: 409, code: 'VOUCHER_IN_PROGRESS', error: 'กำลังเช็กซองใบนี้อยู่ รอสักครู่แล้วเช็กยอดอีกที ไม่ต้องวางซองซ้ำตอนนี้' };
    }
    if (claimed.state === 'stuck') {
      return {
        ok: false, status: 409, code: 'VOUCHER_STUCK',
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
        ledger.releaseVoucherClaim(claimKey, { stuck: claimed.tookOver });
        return claimed.tookOver
          ? { ok: false, status: 409, code: 'VOUCHER_STUCK', error: 'ซองนี้ค้างตรวจจากรอบก่อน ทีมงานต้องเช็กยอดให้ก่อน ทักแอดมินพร้อมเวลาที่กดจ่ายหน่อย' }
          : { ok: false, status: 400, code: 'VOUCHER_REDEEM_FAILED', error: voucherFailMessage(fake?.error) };
      }
      amount = Number(fake.amount);
      payer = fake.payer || payer;
      redeemedOk = true;
    } else {
      const result = await redeemViaVoucherApi(code, cleanPhone, deps.fetchImpl || fetch);
      if (result.ok) {
        amount = result.amount;
        payer = result.payer;
        redeemedOk = true;
      } else if (result.ambiguous) {
        // ไม่รู้ว่าเงินเข้าบัญชีร้านหรือยัง ห้ามปล่อยซองให้ลองซ้ำเอง
        // ค้างรายการไว้ให้แอดมินเช็กยอดก่อนเติม/ปิดออเดอร์ให้
        ledger.releaseVoucherClaim(claimKey, { stuck: true });
        return {
          ok: false, status: 409, code: 'VOUCHER_STUCK',
          error: 'รับซองค้างตรวจ ทีมงานต้องเช็กยอดให้ก่อน อย่าวางซองใบเดิมซ้ำ ทักแอดมินพร้อมเวลาที่กดหน่อย'
        };
      } else {
        ledger.releaseVoucherClaim(claimKey, { stuck: claimed.tookOver });
        return claimed.tookOver
          ? { ok: false, status: 409, code: 'VOUCHER_STUCK', error: 'ซองนี้ค้างตรวจจากรอบก่อน ทีมงานต้องเช็กยอดให้ก่อน ทักแอดมินพร้อมเวลาที่กดจ่ายหน่อย' }
          : { ok: false, status: 400, code: 'VOUCHER_REDEEM_FAILED', error: voucherFailMessage(result.error) };
      }
    }

    // บันทึกยอดที่รับสำเร็จลงฐานก่อนคืนผล ขั้นเติมกระเป๋า/ปิดออเดอร์พังกลางทาง
    // กดซองเดิมซ้ำจะได้ยอดเดิมกลับไปทำต่อ ไม่ต้องรับซองจากผู้ให้บริการซ้ำ
    const completed = ledger.completeVoucherClaim({
      code: claimKey,
      amountSatang: toSatang(amount),
      payer,
      source: meta.source || 'web_store',
      orderRef: voucherBinding(meta),
      discordUserId: meta.discordUserId || ''
    });
    if (completed.duplicate) return redeemedClaimResult(completed.claim, claimKey, meta);

    return { ok: true, code: claimKey, amount, payer, duplicate: false };
  } catch (err) {
    if (ledger && claimed?.state === 'claimed') {
      // พังหลังจองซองโดยไม่รู้ว่าแตะผู้ให้บริการหรือยัง เก็บค้างให้แอดมินเช็ก
      // ไม่ปล่อยซองกลับไปให้ใครหยิบซ้ำจนยอดซ้ำหรือยอดหาย
      try { ledger.releaseVoucherClaim(claimKey, { stuck: true }); } catch {}
    }
    return { ok: false, status: 502, code: 'VOUCHER_CHECK_FAILED', error: 'เช็กซองอั่งเปาไม่ได้ตอนนี้ ซองอาจยังไม่ถูกใช้ รอสักครู่แล้วลองซองใบเดิมอีกที ถ้ายอดเข้าหรือซองใช้ไปแล้ว ระบบจะบอกตรง ๆ ไม่เติมซ้ำ' };
  } finally {
    try { db?.close(); } catch {}
  }
}
