// adminSafety.js — กฎความปลอดภัยแอดมินรอบสาม (pure logic + crypto สุ่มคีย์)
// ใช้ร่วมกันระหว่าง server.js / lib/store.js / lib/adminGuard.js เพื่อให้เกณฑ์เดียว
// ไม่เก็บ secret ใด ๆ และไม่ log ค่าที่ส่งเข้ามา

import crypto from 'node:crypto';
import { isSimulatedOrder } from './simulatedOrder.js';

// เกณฑ์สต็อกใกล้หมดค่าเดียว ใช้ร่วม overview / action queue / แจ้งเตือนสต็อก
export const LOW_STOCK_THRESHOLD = 2;

const num = v => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round2 = v => Math.round(num(v) * 100) / 100;

// ---------------------------------------------------------------------------
// 1. คีย์สต็อก: สุ่มยาวคาดเดาไม่ได้ + mask + คืนค่าเดิมเมื่อส่ง mask กลับมาแก้
// ---------------------------------------------------------------------------

// อักษรที่ไม่สับสน (ตัด 0/O/1/I/L) 32 ตัว = 5 บิต/ตัว, 16 ตัว = 80 บิตจาก crypto
const KEY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateStockKey(prefix = 'MEOVV') {
  const cleanPrefix = String(prefix || 'MEOVV').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'MEOVV';
  const bytes = crypto.randomBytes(16);
  const chars = [...bytes].map(b => KEY_ALPHABET[b % KEY_ALPHABET.length]);
  const groups = [0, 4, 8, 12].map(i => chars.slice(i, i + 4).join(''));
  return `${cleanPrefix}-${groups.join('-')}`;
}

export function generateStockKeys(count, { prefix = 'MEOVV', existing = [] } = {}) {
  const n = Math.max(0, Math.min(500, Math.floor(num(count))));
  const seen = new Set((Array.isArray(existing) ? existing : []).map(s => String(s)));
  const out = [];
  while (out.length < n) {
    const key = generateStockKey(prefix);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

export const MASK_CHAR = '•';

export function maskStockKey(key) {
  const s = String(key ?? '');
  if (!s) return '';
  if (s.length <= 4) return MASK_CHAR.repeat(4);
  return `${MASK_CHAR.repeat(8)}${s.slice(-4)}`;
}

export function isMaskedStockKey(value) {
  const s = String(value ?? '').trim();
  return s.startsWith(MASK_CHAR) && /^•+.{0,4}$/u.test(s);
}

// คืนสำเนาสินค้าที่คีย์ถูก mask แล้ว (API แอดมินค่าเริ่มต้น) ไม่แตะต้นฉบับ
export function maskStockProduct(product) {
  if (!product || typeof product !== 'object') return product;
  const items = Array.isArray(product.items) ? product.items : [];
  return {
    ...product,
    items: items.map(maskStockKey),
    itemsMasked: true,
    itemCount: items.length
  };
}

export function maskStockProducts(products) {
  return (Array.isArray(products) ? products : []).map(maskStockProduct);
}

// เมื่อฟอร์มแอดมินส่งรายการที่ยัง mask อยู่กลับมาบันทึก ต้องคืนคีย์จริงเดิม
// ห้ามบันทึกข้อความ mask ทับคีย์จริงเด็ดขาด ถ้า mask ไม่ตรงคีย์เดิมเลย = ปฏิเสธ
export function resolveMaskedStockItems(incoming, existing) {
  const incomingList = Array.isArray(incoming) ? incoming.map(s => String(s).trim()).filter(Boolean) : [];
  const existingList = Array.isArray(existing) ? existing.map(s => String(s)) : [];
  const byMask = new Map();
  for (const key of existingList) {
    const mask = maskStockKey(key);
    if (!byMask.has(mask)) byMask.set(mask, []);
    byMask.get(mask).push(key);
  }
  const items = [];
  for (const entry of incomingList) {
    if (!isMaskedStockKey(entry)) {
      items.push(entry);
      continue;
    }
    const queue = byMask.get(entry);
    if (!queue || !queue.length) {
      return {
        ok: false,
        items: [],
        error: 'เจอคีย์สต็อกที่ปิดบังไว้แต่ไม่ตรงกับสต็อกเดิม กดแสดงคีย์ (reveal) ก่อนแก้ หรือลบรายการนั้นออก'
      };
    }
    items.push(queue.shift());
  }
  return { ok: true, items, error: '' };
}

// ---------------------------------------------------------------------------
// เบอร์รับเงิน: ปิดบังใน API ที่ไม่ใช่เจ้าของ (โชว์ 3 ตัวแรก + 4 ตัวท้าย)
// ---------------------------------------------------------------------------

export function maskReceiverPhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length <= 7) return `${digits.slice(0, 2)}${MASK_CHAR.repeat(Math.max(2, digits.length - 4))}${digits.slice(-2)}`;
  return `${digits.slice(0, 3)}${MASK_CHAR.repeat(digits.length - 7)}${digits.slice(-4)}`;
}

// เจ้าของร้าน (owner ที่ปลดล็อกแล้ว) เห็นเต็ม นอกนั้น mask เสมอ
export function receiverPhoneForViewer(phone, { isOwner = false } = {}) {
  return isOwner ? String(phone ?? '') : maskReceiverPhone(phone);
}

// ---------------------------------------------------------------------------
// 2. ล็อกส่งมอบออเดอร์: ต้องจ่ายครบก่อน mark delivered/paid
// ---------------------------------------------------------------------------

// คืน { ok, code, reason, remaining, slipCredit }
// - ออเดอร์ฟรี (ราคา 0) ส่งมอบได้
// - จ่ายครบ (paidAmount >= price) ส่งมอบได้ (รวมเครดิตกระเป๋าที่จ่ายครบ)
// - pending_review ที่มีสลิปยอดครบ = แอดมินอนุมัติสลิปด้วยการส่งมอบ
//   ให้เครดิตยอดสลิปเข้า paidAmount (slipCredit) แทนการเสกยอดจ่ายเอง
// - นอกนั้นปฏิเสธพร้อมเหตุผลภาษาไทย
export function canDeliverOrder(order) {
  if (!order || typeof order !== 'object') {
    return { ok: false, code: 'not_found', reason: 'ไม่พบออเดอร์นี้', remaining: 0, slipCredit: 0 };
  }
  const price = round2(order.price);
  const paid = round2(order.paidAmount);
  const remaining = Math.max(0, round2(price - paid));
  const status = String(order.status || '');

  if (status === 'cancelled') {
    return { ok: false, code: 'cancelled', reason: 'ออเดอร์นี้ถูกยกเลิกแล้ว ส่งของไม่ได้', remaining, slipCredit: 0 };
  }
  if (price <= 0) return { ok: true, code: 'free', reason: '', remaining: 0, slipCredit: 0 };
  if (paid + 0.005 >= price) return { ok: true, code: 'paid_in_full', reason: '', remaining: 0, slipCredit: 0 };

  if (status === 'pending_review') {
    const slipAmount = round2(order.slipAmount);
    const hasSlip = Boolean(String(order.slipRef || '').trim() || String(order.slipImageUrl || '').trim());
    if (hasSlip && slipAmount + 0.005 >= remaining) {
      return { ok: true, code: 'slip_approved', reason: '', remaining, slipCredit: slipAmount };
    }
    return {
      ok: false,
      code: 'slip_not_verified',
      reason: hasSlip
        ? `สลิปยังไม่ผ่านหรือยอดสลิป (฿${slipAmount}) ไม่ครบยอดค้าง (฿${remaining}) เลยส่งของไม่ได้ เช็กสลิปให้ผ่านก่อน`
        : 'ออเดอร์นี้อยู่ระหว่างรอตรวจสลิปและยังไม่มีหลักฐานสลิปที่ยอดครบ จึงส่งของไม่ได้',
      remaining,
      slipCredit: 0
    };
  }

  return {
    ok: false,
    code: 'unpaid',
    reason: `ออเดอร์นี้ยังจ่ายไม่ครบ (จ่ายแล้ว ฿${paid} จาก ฿${price} ค้างอีก ฿${remaining}) เลยส่งของไม่ได้ ให้ลูกค้าจ่ายให้ครบก่อน`,
    remaining,
    slipCredit: 0
  };
}

// กดอนุมัติ/ปฏิเสธสลิปซ้ำ: บอกผลเดิมตรง ๆ ว่าอนุมัติหรือปฏิเสธไปแล้ว
// ไม่ใช้ข้อความกว้างว่าตัดสินได้เฉพาะใบรอตรวจ คืน '' = ตัดสินต่อได้
// simulated=true คือวงสลิปจำลองบนเว็บ (ออเดอร์เว็บสถานะชุดเดียวกัน)
export function slipDecisionBlockReason(order, { approve = false, simulated = false } = {}) {
  const status = String(order?.status || '');
  const slipRef = String(order?.slipRef || order?.slip_ref || '').trim();
  const paymentMethod = String(order?.paymentMethod || order?.payment_method || '');
  const hasSlip = Boolean(slipRef || String(order?.slipImageUrl || '').trim());
  const verb = approve ? 'อนุมัติ' : 'ปฏิเสธ';

  if (simulated) {
    const simSlip = /^TEST-SLIP-/i.test(slipRef);
    if (status === 'pending_review' && simSlip) return '';
    if (status === 'pending_review') return 'ใบนี้เป็นสลิปจริง ไม่ใช่สลิปจำลอง ตัดสินแบบจำลองไม่ได้';
    if (status === 'delivered' || status === 'paid') {
      if (paymentMethod === 'test_slip_simulated_approved' || simSlip) {
        return approve
          ? 'อนุมัติสลิปจำลองไปแล้ว กดซ้ำไม่ได้'
          : 'อนุมัติสลิปจำลองไปแล้ว ปฏิเสธซ้ำไม่ได้';
      }
      return `ออเดอร์จำลองนี้ส่งจำลองไปแล้ว ${verb}สลิปจำลองซ้ำไม่ได้`;
    }
    if (status === 'pending_payment' && paymentMethod === 'test_slip_simulated_rejected') {
      return approve
        ? 'ปฏิเสธสลิปจำลองไปแล้ว ตอนนี้รอส่งสลิปจำลองใหม่'
        : 'ปฏิเสธสลิปจำลองไปแล้ว กดซ้ำไม่ได้ ตอนนี้รอส่งสลิปจำลองใหม่';
    }
    if (status === 'pending_payment') return `ยังไม่ได้ส่งสลิปจำลอง เลย${verb}ไม่ได้`;
    if (status === 'cancelled') return `ยกเลิกแล้ว ออเดอร์จำลองนี้${verb}สลิปจำลองไม่ได้`;
    return `ออเดอร์จำลองนี้ตัดสินสลิปจำลองต่อไม่ได้แล้ว`;
  }

  if (status === 'pending_review') return '';
  if (status === 'delivered') {
    if (!hasSlip) return `ออเดอร์นี้ส่งของไปแล้ว ${verb}สลิปไม่ได้`;
    return approve
      ? 'อนุมัติสลิปไปแล้ว ส่งของไปแล้ว กดซ้ำไม่ได้'
      : 'อนุมัติสลิปไปแล้ว ส่งของไปแล้ว ปฏิเสธซ้ำไม่ได้';
  }
  if (status === 'paid') {
    if (!hasSlip) return `ออเดอร์นี้จ่ายครบแล้ว รอส่งของ ${verb}สลิปไม่ได้`;
    return approve
      ? 'อนุมัติสลิปไปแล้ว รอส่งของ กดอนุมัติซ้ำไม่ได้'
      : 'อนุมัติสลิปไปแล้ว รอส่งของ ปฏิเสธซ้ำไม่ได้';
  }
  if (status === 'cancelled') {
    if (!hasSlip) return `ออเดอร์นี้ถูกยกเลิกไปแล้ว ${verb}สลิปไม่ได้`;
    return approve
      ? 'ปฏิเสธสลิปไปแล้ว ออเดอร์ถูกยกเลิกแล้ว อนุมัติซ้ำไม่ได้'
      : 'ปฏิเสธสลิปไปแล้ว กดซ้ำไม่ได้';
  }
  if (status === 'pending_payment') return `ยังไม่มีสลิปให้${verb} รอลูกค้าส่งสลิปก่อน`;
  return 'ออเดอร์นี้ตัดสินสลิปต่อไม่ได้แล้ว';
}

// สลิปจำลองในแชทอยู่ตารางแยก สถานะคนละชุดกับออเดอร์เว็บ
// คืน '' = ตัดสินต่อได้ นอกนั้นบอกผลเดิมตรง ๆ เหมือนกัน
export function testSlipDecisionBlockReason(statusInput, approve = false) {
  const status = String(statusInput || '');
  const verb = approve ? 'อนุมัติ' : 'ปฏิเสธ';
  switch (status) {
    case 'slip_submitted': return '';
    case 'approved_test':
      return approve
        ? 'อนุมัติสลิปจำลองไปแล้ว กดซ้ำไม่ได้'
        : 'อนุมัติสลิปจำลองไปแล้ว ปฏิเสธซ้ำไม่ได้';
    case 'delivered_test':
      return `อนุมัติและส่งจำลองไปแล้ว ${verb}ซ้ำไม่ได้`;
    case 'rejected_test':
      return approve
        ? 'ปฏิเสธสลิปจำลองไปแล้ว อนุมัติซ้ำไม่ได้'
        : 'ปฏิเสธสลิปจำลองไปแล้ว กดซ้ำไม่ได้';
    case 'awaiting_slip':
      return `ยังไม่ได้ส่งสลิปจำลอง เลย${verb}ไม่ได้`;
    case 'cancelled_test':
      return `ยกเลิกแล้ว ออเดอร์จำลองนี้${verb}สลิปจำลองไม่ได้`;
    case 'expired_test':
      return `ออเดอร์จำลองนี้หมดอายุแล้ว ${verb}สลิปจำลองไม่ได้`;
    default:
      return 'ออเดอร์จำลองนี้ตัดสินสลิปจำลองต่อไม่ได้แล้ว';
  }
}

// ---------------------------------------------------------------------------
// 3. Wallet adjust: amount != 0 + เหตุผล + confirm ชื่อผู้ใช้และยอดตรงกัน
//    + เลขอ้างอิงประจำรายการ กดยืนยันซ้ำ/เน็ตหลุดแล้วส่งใหม่ใช้เลขเดิม
//    ยอดจึงไม่ขยับซ้ำและโชว์ผลเดิม ส่วนรายการใหม่ต้องใช้เลขใหม่เสมอ
// ---------------------------------------------------------------------------

// รองรับชื่อฟิลด์หลายแบบจาก frontend: amount|delta, confirmUsername|confirmUser,
// confirmAmount, confirmText ที่มีทั้งชื่อผู้ใช้และยอดอยู่ในข้อความเดียว,
// requestRef|idempotencyKey|adjustRef เป็นเลขอ้างอิงกันกดซ้ำ
export function validateWalletAdjust(input = {}) {
  const userId = String(input.userId ?? input.discordUserId ?? '').trim();
  const amount = round2(input.amount ?? input.delta);
  const reason = String(input.reason ?? '').trim().slice(0, 200);
  const requestRef = String(input.requestRef ?? input.idempotencyKey ?? input.adjustRef ?? '').trim();
  const username = String(input.username ?? input.targetUsername ?? '').trim();
  const confirmUsername = String(input.confirmUsername ?? input.confirmUser ?? '').trim();
  const confirmText = String(input.confirmText ?? input.confirm ?? '').trim();
  const hasConfirmAmount = input.confirmAmount !== undefined && input.confirmAmount !== null && String(input.confirmAmount).trim() !== '';
  const confirmAmount = hasConfirmAmount ? round2(input.confirmAmount) : null;

  const errors = [];
  if (!/^\d{15,22}$/.test(userId)) errors.push('Discord User ID ต้องเป็นตัวเลข 15–22 หลัก');
  if (!Number.isFinite(Number(input.amount ?? input.delta)) || amount === 0) {
    errors.push('จำนวนเงินที่ปรับต้องไม่เป็น 0');
  } else if (Math.abs(amount) > 100000) {
    errors.push('จำนวนเงินที่ปรับต้องไม่เกิน ±100,000 บาท');
  }
  if (reason.length < 3) errors.push('ใส่เหตุผลปรับยอดหน่อย (อย่างน้อย 3 ตัวอักษร)');
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$/.test(requestRef)) {
    errors.push('รายการปรับยอดนี้ไม่มีเลขอ้างอิง กดยืนยันจากปุ่มปรับยอดอีกที');
  }

  // ยืนยันชื่อผู้ใช้: ต้องมีชื่อเป้าหมายและชื่อที่พิมพ์ยืนยันตรงกัน
  // (หรือ confirmText ต้องมีชื่อเป้าหมายอยู่) ไม่งั้นปฏิเสธฝั่งเซิร์ฟเวอร์
  const usernameConfirmed = Boolean(username) && (
    (confirmUsername && confirmUsername === username) ||
    (confirmText && confirmText.includes(username))
  );
  if (!username) errors.push('ใส่ชื่อผู้ใช้ที่จะปรับยอด ไว้ยืนยัน');
  else if (!usernameConfirmed) errors.push('ชื่อที่พิมพ์ยืนยันไม่ตรงกับผู้ใช้ที่จะปรับ พิมพ์ให้ตรงกันหน่อย');

  // ยืนยันยอด: confirmAmount ต้องเท่ากับ amount เป๊ะ หรือ confirmText มีตัวเลขยอดตรง
  let amountConfirmed = false;
  if (confirmAmount !== null) amountConfirmed = confirmAmount === amount;
  else if (confirmText) {
    const numbersInText = confirmText.match(/-?\d+(?:\.\d+)?/g) || [];
    amountConfirmed = numbersInText.some(n => round2(n) === amount);
  }
  if (!amountConfirmed) errors.push('ยอดที่พิมพ์ยืนยันไม่ตรงกับยอดที่จะปรับ ยืนยันยอดให้ตรงกันหน่อย');

  return {
    ok: errors.length === 0,
    errors,
    error: errors[0] || '',
    userId,
    amount,
    reason,
    username,
    requestRef
  };
}

// ---------------------------------------------------------------------------
// 4. โควตา AI ต่อเซิร์ฟเวอร์: normalize used/remaining/limit จากข้อมูลจริง
// ---------------------------------------------------------------------------

export function normalizeAiQuotaRow(row, guildName = '') {
  const r = row && typeof row === 'object' ? row : {};
  const limit = Math.max(0, Math.floor(num(r.limit ?? r.monthlyTokenLimit ?? r.quota ?? r.tokenLimit)));
  const used = Math.max(0, Math.floor(num(r.used ?? r.usedTokens ?? r.usage ?? r.tokensUsed)));
  const remaining = Math.max(0, limit - used);
  return {
    ...r,
    guildId: String(r.guildId ?? r.guild_id ?? ''),
    guildName: String(guildName || r.guildName || ''),
    planCode: String(r.planCode || ''),
    planName: String(r.planName || ''),
    used,
    remaining,
    limit,
    usedTokens: used,
    remainingTokens: remaining,
    monthlyTokenLimit: limit,
    ratio: limit > 0 ? used / limit : null,
    resetAt: String(r.resetAt || '')
  };
}

export function summarizeAiQuotas(rows) {
  const list = (Array.isArray(rows) ? rows : []).map(r => normalizeAiQuotaRow(r, r?.guildName));
  const used = list.reduce((s, q) => s + q.used, 0);
  const limit = list.reduce((s, q) => s + q.limit, 0);
  return {
    guildCount: list.length,
    used,
    limit,
    remaining: Math.max(0, limit - used),
    ratio: limit > 0 ? used / limit : null,
    quotas: list
  };
}

// รีเซ็ตโควตาต้องยืนยันด้วยการพิมพ์ รหัสเซิร์ฟเวอร์ ให้ตรง (แยกจากอัปเกรดแพ็ก)
export function validateQuotaReset(input = {}) {
  const guildId = String(input.guildId ?? '').trim();
  const confirm = String(input.confirm ?? input.confirmGuildId ?? input.confirmText ?? '').trim();
  if (!/^\d{15,22}$/.test(guildId)) {
    return { ok: false, guildId, error: 'ใส่รหัสเซิร์ฟเป็นตัวเลข 15–22 หลัก' };
  }
  if (confirm !== guildId) {
    return {
      ok: false,
      guildId,
      error: 'การรีเซ็ตโควตา AI ต้องยืนยันด้วยการพิมพ์รหัสเซิร์ฟเวอร์ให้ตรงกันก่อน (รีเซ็ตแยกจากการอัปเกรดแพ็ก)'
    };
  }
  return { ok: true, guildId, error: '' };
}

// ---------------------------------------------------------------------------
// 5. กราฟยอดขาย (เวลาไทย) รวมวันนี้เสมอ + เกณฑ์สต็อกใกล้หมด
// ---------------------------------------------------------------------------

export function bangkokDateKey(ms) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date(ms));
}

const PAID_STATUSES = new Set(['paid', 'processing', 'delivering', 'delivered', 'completed', 'complete', 'success']);

// series รายวันย้อนหลัง N วัน (รวมวันนี้เป็นแท่งสุดท้ายเสมอ แม้ยอดเป็น 0)
export function buildSalesChart(orders, { nowMs = Date.now(), days = 7 } = {}) {
  const safeDays = Math.max(1, Math.min(31, Math.floor(num(days)) || 7));
  const series = [];
  const byKey = new Map();
  for (let i = safeDays - 1; i >= 0; i--) {
    const key = bangkokDateKey(nowMs - i * 86400000);
    const slot = { date: key, label: key.slice(5), revenue: 0, orders: 0 };
    series.push(slot);
    byKey.set(key, slot);
  }
  for (const order of Array.isArray(orders) ? orders : []) {
    if (!order || isSimulatedOrder(order)) continue;
    if (!PAID_STATUSES.has(String(order.status || '').toLowerCase())) continue;
    const t = Date.parse(order.createdAt ?? order.created_at ?? '');
    if (!Number.isFinite(t)) continue;
    const slot = byKey.get(bangkokDateKey(t));
    if (!slot) continue;
    slot.revenue = round2(slot.revenue + num(order.paidAmount ?? order.total ?? order.amount ?? order.price));
    slot.orders += 1;
  }
  const today = series[series.length - 1];
  return {
    series,
    today: { date: today.date, revenue: today.revenue, orders: today.orders }
  };
}

export function stockQuantityOf(product) {
  if (!product || typeof product !== 'object') return null;
  if (product.unlimited === true) return null;
  const raw = product.stock ?? product.quantity ?? product.remaining
    ?? (Array.isArray(product.items) ? product.items.length : undefined);
  if (raw === null || raw === undefined || num(raw) < 0) return null;
  return Math.floor(num(raw));
}

export function isLowStock(product, threshold = LOW_STOCK_THRESHOLD) {
  const qty = stockQuantityOf(product);
  return qty !== null && qty <= Math.max(0, Math.floor(num(threshold)));
}

// ---------------------------------------------------------------------------
// 6. เซสชัน: fingerprint แทน token เต็ม + ตัวตนผู้ทำ audit จาก session จริง
// ---------------------------------------------------------------------------

export function sessionFingerprint(value) {
  const s = String(value ?? '');
  if (!s) return '';
  return crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
}

// ชื่อผู้ทำใน audit ต้องมาจากบัญชีจริงใน session ไม่ใช่ค่าตายตัว
export function actorAuditIdentity(actor, sessionUser = null) {
  const a = actor && typeof actor === 'object' ? actor : {};
  const user = sessionUser && typeof sessionUser === 'object' ? sessionUser : (a.user || null);
  const actorId = String(a.actorId || user?.id || '');
  const actorTag = String(
    a.actorUsername || user?.username || a.actorTag || user?.global_name || actorId || 'unknown'
  );
  return {
    actorId,
    actorTag,
    actorRole: String(a.role || (a.isOwner ? 'owner' : 'guest'))
  };
}

// ---------------------------------------------------------------------------
// 7. ไฟล์สำรองแอดมินเข้ารหัสด้วยรหัสผ่านที่แอดมินตั้งตอนดาวน์โหลด
// ---------------------------------------------------------------------------
//
// ไฟล์สำรองเดิมเป็น JSON เปล่า ข้างในมีคีย์สต็อกจริง ออเดอร์ และตั้งค่าเซิร์ฟ
// ใครได้ไฟล์ไปก็อ่านได้หมด ทางที่เลือกคือเข้ารหัสทั้งไฟล์แทนการตัดคีย์ออก
// เพราะตัดคีย์แล้วกู้คืนกลับมาไม่ครบ ส่วนเข้ารหัสยังคืนข้อมูลได้เป๊ะเหมือนเดิม
//
// - AES-256-GCM + scrypt (เกลือสุ่มทุกไฟล์) รหัสผ่านไม่ถูกเก็บไว้ที่ไหนเลย
//   ลืมรหัสผ่าน = เปิดไฟล์ไม่ได้จริง ไม่มีกุญแจสำรองฝั่งเซิร์ฟเวอร์
// - ไฟล์เก่าแบบ JSON เปล่ายังกู้คืนได้ผ่าน unwrapBackupSnapshot (legacy)
//   แต่ไฟล์ที่ดาวน์โหลดใหม่ต้องเข้ารหัสเสมอ ชั้น server/UI เป็นคนบังคับ
// - ค่าพารามิเตอร์ในไฟล์ถูกตรวจขอบเขตก่อนถอด กันไฟล์ปลอมสั่ง scrypt
//   หนักจนเครื่องค้าง และตัวไฟล์ที่ถูกแก้แม้แต่ตัวเดียวจะถอดไม่ผ่าน

export const BACKUP_ENCRYPTION_FORMAT = 'meovv-encrypted-backup';
export const BACKUP_ENCRYPTION_VERSION = 1;
export const BACKUP_PASSWORD_MIN_LENGTH = 12;
export const BACKUP_PASSWORD_MAX_LENGTH = 256;
// เพดานข้อมูลก่อนเข้ารหัส (ไบต์) กันไฟล์ใหญ่ผิดปกติจนหน่วยความจำบวม
export const BACKUP_MAX_PLAINTEXT_BYTES = 18 * 1024 * 1024;

const BACKUP_KDF = { name: 'scrypt', N: 65536, r: 8, p: 1, keyLength: 32 };
const BACKUP_CIPHER = 'aes-256-gcm';

function backupError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

export function validateBackupPassword(password, confirmPassword) {
  const pw = String(password ?? '');
  if (pw.length < BACKUP_PASSWORD_MIN_LENGTH) {
    return {
      ok: false,
      error: `รหัสผ่านไฟล์สำรองต้องยาวอย่างน้อย ${BACKUP_PASSWORD_MIN_LENGTH} ตัวอักษร`
    };
  }
  if (pw.length > BACKUP_PASSWORD_MAX_LENGTH) {
    return {
      ok: false,
      error: `รหัสผ่านไฟล์สำรองต้องยาวไม่เกิน ${BACKUP_PASSWORD_MAX_LENGTH} ตัวอักษร`
    };
  }
  if (confirmPassword !== undefined && String(confirmPassword ?? '') !== pw) {
    return { ok: false, error: 'รหัสผ่านไฟล์สำรองที่พิมพ์สองครั้งไม่ตรงกัน' };
  }
  return { ok: true, error: '' };
}

function backupAad(createdAt) {
  return Buffer.from(`${BACKUP_ENCRYPTION_FORMAT}.v${BACKUP_ENCRYPTION_VERSION}.${createdAt}`, 'utf8');
}

function deriveBackupKey(password, salt, { N, r, p, keyLength }) {
  return crypto.scryptSync(String(password), salt, keyLength, {
    N, r, p,
    // scrypt ใช้หน่วยความจำราว 128*N*r ไบต์ เผื่อเพดานไว้ให้พอแต่ไม่เปิดกว้าง
    maxmem: 128 * N * r + 32 * 1024 * 1024
  });
}

/**
 * เข้ารหัส snapshot สำรอง คืน envelope JSON ที่ดาวน์โหลดเก็บได้เลย
 * ข้างนอกเห็นแค่รูปแบบ/เวลา/พารามิเตอร์ถอด ไม่มีชื่อสินค้า ยอด หรือคีย์ใด ๆ
 */
export function encryptBackupSnapshot(snapshot, password, { nowMs = Date.now() } = {}) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw backupError('backup_snapshot_invalid', 'ข้อมูลสำรองไม่ถูกต้อง เข้ารหัสไม่ได้');
  }
  const check = validateBackupPassword(password);
  if (!check.ok) throw backupError('backup_password_weak', check.error);
  const plaintext = Buffer.from(JSON.stringify(snapshot), 'utf8');
  if (plaintext.length > BACKUP_MAX_PLAINTEXT_BYTES) {
    throw backupError('backup_too_large', 'ข้อมูลสำรองใหญ่เกินเพดานที่เข้ารหัสได้ แจ้งแอดมินหน่อย');
  }
  const createdAt = new Date(nowMs).toISOString();
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveBackupKey(password, salt, BACKUP_KDF);
  try {
    const cipher = crypto.createCipheriv(BACKUP_CIPHER, key, iv);
    cipher.setAAD(backupAad(createdAt));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return {
      format: BACKUP_ENCRYPTION_FORMAT,
      version: BACKUP_ENCRYPTION_VERSION,
      createdAt,
      kdf: { ...BACKUP_KDF, salt: salt.toString('base64') },
      cipher: { name: BACKUP_CIPHER, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') },
      ciphertext: ciphertext.toString('base64')
    };
  } finally {
    key.fill(0);
  }
}

export function isEncryptedBackup(value) {
  return Boolean(
    value && typeof value === 'object' && !Array.isArray(value)
    && value.format === BACKUP_ENCRYPTION_FORMAT
  );
}

function decodeBase64Field(value, { minBytes, maxBytes }) {
  const s = String(value ?? '');
  if (!s || s.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return null;
  const buf = Buffer.from(s, 'base64');
  if (buf.length < minBytes || buf.length > maxBytes) return null;
  // กัน base64 ที่ถอดได้แต่เขียนไม่ตรงรูปแบบ (ตัวอักษรเกิน/ช่องว่างแฝง)
  if (buf.toString('base64') !== s) return null;
  return buf;
}

/**
 * ถอดไฟล์สำรองที่เข้ารหัส รหัสผ่านผิดหรือไฟล์ถูกแก้จะได้ error เดียวกัน
 * ไม่บอกใบ้ว่าผิดตรงไหน และไม่คืนข้อมูลบางส่วนเด็ดขาด
 */
export function decryptBackupSnapshot(envelope, password) {
  if (!isEncryptedBackup(envelope)) {
    throw backupError('backup_format_invalid', 'ไฟล์สำรองนี้ไม่ใช่ไฟล์ที่เข้ารหัสของระบบ');
  }
  if (!String(password ?? '')) {
    throw backupError('backup_password_required', 'ไฟล์สำรองนี้เข้ารหัสไว้ ใส่รหัสผ่านที่ตั้งไว้ตอนดาวน์โหลด');
  }
  const fail = () => backupError(
    'backup_decrypt_failed',
    'เปิดไฟล์สำรองไม่ได้ รหัสผ่านอาจผิดหรือไฟล์โดนแก้ เช็กรหัสผ่านแล้วใช้ไฟล์ต้นฉบับ'
  );
  const { version, createdAt, kdf, cipher } = envelope;
  if (version !== BACKUP_ENCRYPTION_VERSION || !Number.isFinite(Date.parse(String(createdAt || '')))) throw fail();
  // พารามิเตอร์จากไฟล์ต้องอยู่ในขอบเขตที่เราออกเองเท่านั้น
  const N = Number(kdf?.N);
  const r = Number(kdf?.r);
  const p = Number(kdf?.p);
  const keyLength = Number(kdf?.keyLength);
  const kdfOk = kdf?.name === 'scrypt'
    && Number.isInteger(N) && N >= 16384 && N <= 262144 && (N & (N - 1)) === 0
    && r === 8 && (p === 1 || p === 2) && keyLength === 32;
  if (!kdfOk || cipher?.name !== BACKUP_CIPHER) throw fail();
  const salt = decodeBase64Field(kdf.salt, { minBytes: 16, maxBytes: 32 });
  const iv = decodeBase64Field(cipher.iv, { minBytes: 12, maxBytes: 12 });
  const tag = decodeBase64Field(cipher.tag, { minBytes: 16, maxBytes: 16 });
  const ciphertext = decodeBase64Field(envelope.ciphertext, {
    minBytes: 2,
    maxBytes: BACKUP_MAX_PLAINTEXT_BYTES
  });
  if (!salt || !iv || !tag || !ciphertext) throw fail();

  const key = deriveBackupKey(password, salt, { N, r, p, keyLength });
  try {
    const decipher = crypto.createDecipheriv(BACKUP_CIPHER, key, iv);
    decipher.setAAD(backupAad(String(createdAt)));
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const snapshot = JSON.parse(plaintext.toString('utf8'));
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) throw fail();
    return snapshot;
  } catch (err) {
    if (err?.code === 'backup_decrypt_failed') throw err;
    throw fail();
  } finally {
    key.fill(0);
  }
}

const LEGACY_SNAPSHOT_KEYS = ['stockProducts', 'coupons', 'guildSettings', 'orders', 'exportedAt'];

/**
 * จุดเดียวที่ชั้นกู้คืนควรเรียก: ไฟล์เข้ารหัสต้องมีรหัสผ่านถึงจะเปิด
 * ไฟล์เก่า JSON เปล่ายังอ่านได้ (legacy: true) เพื่อไม่ให้ไฟล์สำรองเดิมใช้ไม่ได้
 * คืน { snapshot, encrypted, legacy }
 */
export function unwrapBackupSnapshot(input, password) {
  if (isEncryptedBackup(input)) {
    return { snapshot: decryptBackupSnapshot(input, password), encrypted: true, legacy: false };
  }
  const looksLegacy = Boolean(
    input && typeof input === 'object' && !Array.isArray(input)
    && LEGACY_SNAPSHOT_KEYS.some(k => k in input)
  );
  if (looksLegacy) return { snapshot: input, encrypted: false, legacy: true };
  throw backupError('backup_format_invalid', 'ไฟล์สำรองไม่ถูกต้อง');
}

export function encryptedBackupFilename(nowMs = Date.now()) {
  return `meovv-backup-${new Date(nowMs).toISOString().slice(0, 10)}.encrypted.json`;
}
