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

const DISCORD_ID_RE = /^\d{15,22}$/;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
export const RUST_SHADOW_MAX_CASES = 200;
export const RUST_SHADOW_MAX_BALANCES = 5000;

/** บาท (ทศนิยมสองตำแหน่งแบบ Node) -> สตางค์จำนวนเต็ม ค่าใช้ไม่ได้คืน null */
export function bahtToSatang(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

/**
 * แปลงยอดกระเป๋า { discordUserId: บาท } เป็น snapshot ที่ Rust เทียบยอดรับ
 * ตัด ID ที่ไม่ใช่ Discord ID และยอดที่ใช้ไม่ได้ทิ้ง จำกัดจำนวนต่อรอบ
 */
export function buildBalanceSnapshot(balancesByUserId = {}, { limit = RUST_SHADOW_MAX_BALANCES } = {}) {
  const out = [];
  for (const [userId, baht] of Object.entries(balancesByUserId || {})) {
    if (out.length >= limit) break;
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
    const result = await post('/v1/shadow/compare', {
      source: String(source || 'node-balance').slice(0, 80),
      now_ms: now(),
      include_ledger_only: false,
      balances
    });
    if (result.ok && typeof recordRun === 'function') {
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
   * guild_wallet_set_balance / payment_target
   * observed คือผลที่ Node ตัดสินจริง { ok, amount_satang, secondary_satang, status }
   */
  async function compareCommerce(cases = []) {
    const list = (Array.isArray(cases) ? cases : []).slice(0, RUST_SHADOW_MAX_CASES);
    if (!list.length) {
      return { ok: false, skipped: true, reason: 'no_cases', mode: 'shadow', decidesMoney: false };
    }
    const result = await post('/v1/shadow/commerce', { cases: list });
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
