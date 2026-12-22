// rustShadow.js — ตัวเชื่อมโหมดเงา Node -> Rust core (ปิดเป็นค่าเริ่มต้น)
//
// หน้าที่เดียวคือส่งผลตัดสินฝั่ง Node ไปเทียบกับ Rust แล้วเก็บรายงาน
// ไม่ตัดเงิน ไม่เปิดสิทธิ์ ไม่แก้ยอด และไม่มีทางทำให้ธุรกรรมหลักพัง:
// ทุกฟังก์ชันคืนผลเสมอ ไม่ throw และหมดเวลาเร็ว เงาพัง = ข้ามรอบนั้น
//
// เปิดใช้ต้องตั้งครบสามอย่างใน env ของเครื่อง/ที่เก็บลับเท่านั้น:
// - MEOVV_RUST_SHADOW=1 (สวิตช์หลัก ไม่ตั้ง = ปิดสนิท ไม่เรียกเครือข่ายเลย)
// - MEOVV_CORE_AUTH_TOKEN (shared secret เดียวกับฝั่ง Rust ห้ามใส่ในโค้ด/แชต)
// - MEOVV_RUST_CORE_URL ไม่ตั้งใช้ http://127.0.0.1:8787
//   รับเฉพาะ loopback เท่านั้น โทเคนต้องไม่หลุดออกนอกเครื่องเด็ดขาด
//
// ย้อนกลับ: เอา MEOVV_RUST_SHADOW ออกหรือตั้งเป็น 0 พฤติกรรมร้านเดิมไม่เปลี่ยน
// เพราะไฟล์นี้ยังไม่มีใครเรียกจาก server.js / lib/store.js ในรอบนี้

import { isSimulatedOrder } from './simulatedOrder.js';

const DISCORD_ID_RE = /^\d{15,22}$/;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
export const RUST_SHADOW_MAX_CASES = 200;
export const RUST_SHADOW_MAX_BALANCES = 5000;

/** บาท (ทศนิยมสองตำแหน่งแบบ Node) -> สตางค์จำนวนเต็ม ค่าใช้ไม่ได้คืน null */
export function bahtToSatang(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  // กฎเดียวกับฝั่งเงิน Node: ครึ่งสตางค์ปัดขึ้น เผื่อคลาดเคลื่อนทศนิยมลอย
  // 1.005 บาทคือ 101 สตางค์ ไม่งั้นเงาจะรายงานต่างเทียม 1 สตางค์
  const scaled = n * 100;
  const satang = Math.round(scaled + (scaled >= 0 ? 1e-9 : -1e-9)) + 0;
  return Number.isSafeInteger(satang) ? satang : null;
}

const KNOWN_DOMAINS = new Set([
  'wallet_adjust', 'wallet_pay_order', 'order_payment', 'refund_order',
  'coupon_claim', 'stock_check', 'stock_delivery', 'pack_gate',
  'wallet_ledger_delta', 'wallet_reconciliation', 'coupon_reservation',
  'order_create_idempotency', 'guild_role_order', 'role_grant_create',
  'role_grant_due', 'price_discount_choice', 'service_deposit',
  'order_expire_gate', 'card_pack_gate', 'guild_wallet_delta',
  'guild_wallet_set_balance', 'payment_target',
  'simulated_order', 'entitlement_simulated_gate'
]);

/**
 * เคสเงาคูปองจากผลตัดสิน Node จริง (computeCouponDiscount/previewCoupon)
 * ใช้ไม่ได้ส่งแค่ ok=false เพราะฝั่ง Rust คืนยอดศูนย์ตอนปฏิเสธ
 * ส่วน Node คืนยอดจ่ายเต็มราคา ส่งยอดไปด้วยจะต่างเทียมทุกเคสที่ปฏิเสธ
 */
export function buildCouponShadowCase({ price, coupon, result, nowMs = Date.now(), targetGuildId = '' } = {}) {
  if (!result || typeof result !== 'object') return null;
  const priceSatang = bahtToSatang(price);
  if (priceSatang === null) return null;
  let couponInput = null;
  if (coupon && typeof coupon === 'object') {
    const isFixed = coupon.discountType === 'fixed';
    const expiresMs = coupon.expiresAt ? Date.parse(coupon.expiresAt) : NaN;
    couponInput = {
      percent_x100: isFixed ? null : bahtToSatang(coupon.discountValue),
      fixed_satang: isFixed ? bahtToSatang(coupon.discountValue) : null,
      min_spend_satang: Math.max(0, bahtToSatang(coupon.minSpend) || 0),
      max_discount_satang: Math.max(0, bahtToSatang(coupon.maxDiscount) || 0),
      max_uses: Number.isFinite(Number(coupon.maxUses)) ? Math.floor(Number(coupon.maxUses)) : 0,
      used_count: Math.max(0, Math.floor(Number(coupon.usedCount) || 0)),
      reserved_count: Math.max(0, Math.floor(Number(coupon.reservedCount) || 0)),
      used_count_after: null,
      active: Boolean(coupon.active),
      expires_at_ms: Number.isFinite(expiresMs) ? expiresMs : null,
      coupon_guild_id: String(coupon.guildId || ''),
      target_guild_id: String(targetGuildId || '')
    };
  }
  return {
    domain: 'coupon_claim',
    ref: String(coupon?.code || '').slice(0, 80),
    input: { price_satang: Math.max(0, priceSatang), coupon: couponInput, now_ms: nowMs },
    observed: result.valid
      ? {
          ok: true,
          amount_satang: bahtToSatang(result.discountAmount),
          secondary_satang: bahtToSatang(result.finalPrice)
        }
      : { ok: false }
  };
}

/**
 * เคสเงาปรับยอดกระเป๋าจากผล applyDelta จริง
 * amount คือยอดคงเหลือหลังรายการ secondary คือยอดก่อนรายการ ตรง wallet_ledger_delta
 */
export function buildWalletLedgerShadowCase({
  userId, balanceBeforeSatang, deltaSatang, outcome, existing = null
} = {}) {
  if (!outcome || typeof outcome !== 'object') return null;
  const balance = Math.floor(Number(balanceBeforeSatang) || 0);
  const delta = Math.floor(Number(deltaSatang) || 0);
  const input = {
    user_id: String(userId || ''),
    balance_satang: balance,
    delta_satang: delta,
    existing_same_user: Boolean(existing?.sameUser),
    existing_delta_satang: existing ? Math.floor(Number(existing.deltaSatang) || 0) : null,
    existing_balance_after_satang: existing ? Math.floor(Number(existing.balanceAfterSatang) || 0) : 0
  };
  let observed;
  if (outcome.duplicate) {
    observed = {
      ok: true,
      amount_satang: Math.floor(Number(outcome.currentBalanceSatang) || 0),
      secondary_satang: Math.floor(Number(outcome.previousSatang) || 0),
      status: 'duplicate'
    };
  } else if (outcome.code === 'WALLET_IDEMPOTENCY_CONFLICT') {
    observed = { ok: false };
  } else if (outcome.ok === false || outcome.code === 'INSUFFICIENT_BALANCE') {
    observed = { ok: false, secondary_satang: Math.max(0, balance) };
  } else {
    observed = {
      ok: true,
      amount_satang: Math.floor(Number(outcome.balanceAfterSatang ?? outcome.balanceSatang) || 0),
      secondary_satang: Math.floor(Number(outcome.previousSatang) || 0),
      status: 'applied'
    };
  }
  return { domain: 'wallet_ledger_delta', ref: String(userId || '').slice(0, 80), input, observed };
}

/**
 * เคสเงาใบจำลองแยกยอดจริงจากตัวตัดสินกลาง isSimulatedOrder
 * observed คิดแบบ lib/proofStats.js: ใบจริงจ่ายแล้วนับยอดจริง
 * ใบจำลองยอดจริงเป็นศูนย์ ยอดจำลองแยกไป secondary เสมอ
 */
export function buildSimulatedOrderShadowCase(order) {
  if (!order || typeof order !== 'object') return null;
  let codes = order.voucherCodes;
  if (!Array.isArray(codes)) {
    try { codes = JSON.parse(order.voucher_codes_json || '[]'); } catch { codes = []; }
  }
  const paidSatang = bahtToSatang(order.paidAmount) ?? 0;
  const priceSatang = bahtToSatang(order.price) ?? 0;
  const input = {
    is_test: order.isTest === true,
    test_flag: order.test === true,
    test_mode: order.testMode === true,
    is_test_int: Number(order.is_test) === 1 ? 1 : 0,
    order_ref: String(order.ref || ''),
    payment_method: String(order.paymentMethod ?? order.payment_method ?? ''),
    test_reason: String(order.testReason ?? order.test_reason ?? ''),
    voucher_codes: (Array.isArray(codes) ? codes : []).map(code => String(code ?? '')),
    order_status: String(order.status || ''),
    refunded: Boolean(order.refundedAt),
    paid_satang: paidSatang,
    price_satang: priceSatang
  };
  const simulated = isSimulatedOrder(order);
  const status = String(order.status || '').trim().toLowerCase();
  const paid = status === 'paid' || status === 'delivered';
  const base = paidSatang > 0 ? paidSatang : Math.max(0, priceSatang);
  const counted = !simulated && paid && !order.refundedAt;
  return {
    domain: 'simulated_order',
    ref: String(order.ref || '').slice(0, 80),
    input,
    observed: {
      ok: counted,
      amount_satang: counted ? base : 0,
      secondary_satang: simulated && paid && !order.refundedAt ? base : 0,
      status: simulated ? 'simulated' : 'real'
    }
  };
}

/** เคสเงากระทบยอดกระเป๋าหนึ่งบัญชีจาก walletLedger.reconciliation() */
export function buildWalletReconciliationShadowCase(account) {
  if (!account || typeof account !== 'object') return null;
  const balanceSatang = Number.isSafeInteger(account.balanceSatang)
    ? account.balanceSatang : bahtToSatang(account.balance);
  const ledgerSatang = Number.isSafeInteger(account.ledgerTotalSatang)
    ? account.ledgerTotalSatang : bahtToSatang(account.ledgerTotal);
  if (balanceSatang === null || ledgerSatang === null) return null;
  const diffSatang = balanceSatang - ledgerSatang;
  return {
    domain: 'wallet_reconciliation',
    ref: String(account.discordUserId || '').slice(0, 80),
    input: { balance_satang: balanceSatang, ledger_total_satang: ledgerSatang },
    observed: {
      ok: diffSatang === 0,
      amount_satang: diffSatang,
      secondary_satang: ledgerSatang,
      status: diffSatang === 0 ? 'ok' : 'diff'
    }
  };
}

/**
 * แปลงยอดกระเป๋า { discordUserId: บาท } เป็น snapshot ที่ Rust เทียบยอดรับ
 * ตัด ID ที่ไม่ใช่ Discord ID และยอดที่ใช้ไม่ได้ทิ้ง จำกัดจำนวนต่อรอบ
 */
export function buildBalanceSnapshot(balancesByUserId = {}, { limit = RUST_SHADOW_MAX_BALANCES } = {}) {
  const out = [];
  const safeLimit = Number.isFinite(Number(limit))
    ? Math.min(RUST_SHADOW_MAX_BALANCES, Math.max(0, Math.floor(Number(limit))))
    : RUST_SHADOW_MAX_BALANCES;
  for (const [userId, baht] of Object.entries(balancesByUserId || {})) {
    if (out.length >= safeLimit) break;
    const cleanId = String(userId || '').trim();
    if (!DISCORD_ID_RE.test(cleanId)) continue;
    const satang = bahtToSatang(baht);
    if (satang === null) continue;
    out.push({ account_id: `wallet:${cleanId}`, balance_satang: satang });
  }
  return out;
}

function parseConfig(env) {
  const enabled = ['1', 'true', 'on'].includes(String(env.MEOVV_RUST_SHADOW || '').trim().toLowerCase());
  const token = String(env.MEOVV_CORE_AUTH_TOKEN || '');
  const rawUrl = String(env.MEOVV_RUST_CORE_URL || 'http://127.0.0.1:8787').trim();
  let origin = '';
  let urlOk = false;
  try {
    const url = new URL(rawUrl);
    // โทเคนภายในต้องอยู่บนเครื่องเดียวกันเท่านั้น ไม่ส่งออกเครือข่ายไม่ว่ากรณีใด
    urlOk = url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
    origin = urlOk ? url.origin : '';
  } catch {
    urlOk = false;
  }
  return { enabled, hasToken: token.length >= 16, token, origin, urlOk };
}

/**
 * สร้างตัวเชื่อมเงา recordRun (ถ้าส่งมา) คือ ledgerPromotion.recordShadowRun
 * ใช้บันทึกรอบเทียบยอดเข้าเกณฑ์เลื่อนขั้นเดิม ผลเทียบพฤติกรรมไม่ปนเข้าเกณฑ์เงิน
 */
export function createRustShadow({
  env = process.env,
  fetchImpl = globalThis.fetch,
  recordRun = null,
  recordCommerce = null,
  timeoutMs = 1500,
  now = Date.now
} = {}) {
  const config = parseConfig(env || {});

  function status() {
    return {
      enabled: config.enabled,
      configured: config.enabled && config.hasToken && config.urlOk,
      hasToken: config.hasToken,
      urlOk: config.urlOk,
      // โชว์เฉพาะ origin loopback ไม่มีโทเคนหรือข้อมูลผู้ใช้
      origin: config.origin,
      mode: 'shadow',
      decidesMoney: false
    };
  }

  function skippedReason() {
    if (!config.enabled) return 'disabled';
    if (!config.urlOk) return 'url_not_loopback';
    if (!config.hasToken) return 'missing_token';
    if (typeof fetchImpl !== 'function') return 'fetch_unavailable';
    return '';
  }

  async function post(path, payload) {
    const reason = skippedReason();
    if (reason) return { ok: false, skipped: true, reason, mode: 'shadow', decidesMoney: false };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(100, Number(timeoutMs) || 1500));
    try {
      const res = await fetchImpl(`${config.origin}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${config.token}`
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body || body.ok !== true) {
        return {
          ok: false, skipped: false, reason: `http_${res.status}`,
          mode: 'shadow', decidesMoney: false
        };
      }
      return { ...body, skipped: false, decidesMoney: false };
    } catch (err) {
      // Rust ล่ม/ช้า/ไม่มีตัวตน: เงาข้ามรอบนี้ ธุรกรรมหลักเดินต่อเหมือนไม่มีเงา
      return {
        ok: false, skipped: false,
        reason: err?.name === 'AbortError' ? 'timeout' : 'unreachable',
        mode: 'shadow', decidesMoney: false
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /** เทียบยอดกระเป๋าทั้ง snapshot กับ ledger Rust บันทึกรอบลงเกณฑ์เลื่อนขั้นถ้ามี */
  async function compareBalances(balancesByUserId, { source = 'node-balance' } = {}) {
    const balances = buildBalanceSnapshot(balancesByUserId);
    // ไม่มีบัญชีให้เทียบคือไม่มีหลักฐาน ห้ามบันทึกรอบว่างเป็นรอบสะอาด
    // ไม่งั้นเกณฑ์เลื่อนขั้นจะนับรอบที่ไม่ได้เทียบอะไรเลยเป็นผลต่างศูนย์
    if (!balances.length) {
      return { ok: false, skipped: true, reason: 'no_balances', mode: 'shadow', decidesMoney: false };
    }
    const result = await post('/v1/shadow/compare', {
      source: String(source || 'node-balance').slice(0, 80),
      now_ms: now(),
      include_ledger_only: false,
      balances
    });
    if (result.ok && Number(result.matched || 0) + Number(result.mismatched || 0) > 0
      && typeof recordRun === 'function') {
      try {
        recordRun({
          source: 'rust-shadow',
          matched: Number(result.matched || 0),
          mismatched: Number(result.mismatched || 0),
          totalAbsDiffSatang: Number(result.totalAbsDiffSatang || 0)
        });
      } catch {
        // บันทึกรอบพลาดไม่ทำให้ผลเทียบหาย และไม่กระทบเงินจริง
      }
    }
    return result;
  }

  /**
   * เทียบพฤติกรรมรายเคส: [{ domain, input, observed }]
   * domain: wallet_adjust / wallet_pay_order / order_payment / refund_order /
   * coupon_claim / stock_check / stock_delivery / pack_gate /
   * wallet_ledger_delta / wallet_reconciliation / coupon_reservation /
   * order_create_idempotency / guild_role_order / role_grant_create /
   * role_grant_due / price_discount_choice / service_deposit /
   * order_expire_gate / card_pack_gate / guild_wallet_delta /
   * guild_wallet_set_balance / payment_target / simulated_order /
   * entitlement_simulated_gate
   * observed คือผลที่ Node ตัดสินจริง { ok, amount_satang, secondary_satang, status }
   */
  async function compareCommerce(cases = []) {
    const rawList = (Array.isArray(cases) ? cases : []).slice(0, RUST_SHADOW_MAX_CASES);
    // สายเทียบที่ Rust ไม่รู้จักจะถูกนับเป็นผลต่างทั้งที่ Node ไม่ได้ตัดสินผิด
    // ตัดออกก่อนส่งและรายงานจำนวนที่ตัด ไม่กลบเงียบ
    const list = [];
    let droppedInvalidCases = 0;
    for (const item of rawList) {
      if (!item || !KNOWN_DOMAINS.has(String(item.domain || ''))
        || !item.input || typeof item.input !== 'object'
        || !item.observed || typeof item.observed !== 'object') {
        droppedInvalidCases++;
        continue;
      }
      const observed = { ...item.observed };
      for (const field of ['amount_satang', 'secondary_satang']) {
        if (observed[field] !== undefined && observed[field] !== null) {
          const value = Number(observed[field]);
          // สตางค์ต้องเป็นจำนวนเต็ม ค่าทศนิยมฝั่ง Rust อ่านเป็นไม่มีค่าแล้วเทียบเพี้ยน
          if (Number.isFinite(value)) observed[field] = Math.round(value);
          else delete observed[field];
        }
      }
      list.push({ ...item, observed });
    }
    if (!list.length) {
      return {
        ok: false, skipped: true,
        reason: rawList.length ? 'invalid_cases' : 'no_cases',
        droppedInvalidCases, mode: 'shadow', decidesMoney: false
      };
    }
    const result = await post('/v1/shadow/commerce', { cases: list });
    if (droppedInvalidCases) result.droppedInvalidCases = droppedInvalidCases;
    if (result.ok && typeof recordCommerce === 'function') {
      try {
        recordCommerce(result, { refs: list.map(c => String(c?.ref || '').slice(0, 80)) });
      } catch {
        // บันทึกเคสเงาพลาดไม่กระทบธุรกรรมหลักและไม่เปลี่ยนผลเทียบ
      }
    }
    return result;
  }

  return { status, compareBalances, compareCommerce };
}
