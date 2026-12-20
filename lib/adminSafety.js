// adminSafety.js — กฎความปลอดภัยแอดมินรอบสาม (pure logic + crypto สุ่มคีย์)
// ใช้ร่วมกันระหว่าง server.js / lib/store.js / lib/adminGuard.js เพื่อให้เกณฑ์เดียว
// ไม่เก็บ secret ใด ๆ และไม่ log ค่าที่ส่งเข้ามา

import crypto from 'node:crypto';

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
        error: 'พบคีย์สต็อกที่ถูกปิดบังแต่ไม่ตรงกับสต็อกเดิม กรุณากดแสดงคีย์ (reveal) ก่อนแก้ไข หรือลบรายการนั้นออก'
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
    return { ok: false, code: 'cancelled', reason: 'ออเดอร์นี้ถูกยกเลิกแล้ว ส่งมอบไม่ได้', remaining, slipCredit: 0 };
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
        ? `สลิปยังไม่ผ่านการตรวจสอบหรือยอดสลิป (฿${slipAmount}) ไม่ครบยอดที่ค้างชำระ (฿${remaining}) จึงส่งมอบไม่ได้ กรุณาตรวจสลิปให้ผ่านก่อน`
        : 'ออเดอร์นี้อยู่ระหว่างรอตรวจสลิปและยังไม่มีหลักฐานสลิปที่ยอดครบ จึงส่งมอบไม่ได้',
      remaining,
      slipCredit: 0
    };
  }

  return {
    ok: false,
    code: 'unpaid',
    reason: `ออเดอร์นี้ยังชำระไม่ครบ (จ่ายแล้ว ฿${paid} จาก ฿${price} ค้างอีก ฿${remaining}) จึงส่งมอบไม่ได้ กรุณาให้ลูกค้าชำระให้ครบก่อน`,
    remaining,
    slipCredit: 0
  };
}

// ---------------------------------------------------------------------------
// 3. Wallet adjust: amount != 0 + เหตุผล + confirm ชื่อผู้ใช้และยอดตรงกัน
// ---------------------------------------------------------------------------

// รองรับชื่อฟิลด์หลายแบบจาก frontend: amount|delta, confirmUsername|confirmUser,
// confirmAmount, หรือ confirmText ที่มีทั้งชื่อผู้ใช้และยอดอยู่ในข้อความเดียว
export function validateWalletAdjust(input = {}) {
  const userId = String(input.userId ?? input.discordUserId ?? '').trim();
  const amount = round2(input.amount ?? input.delta);
  const reason = String(input.reason ?? '').trim().slice(0, 200);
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
  if (reason.length < 3) errors.push('กรุณาระบุเหตุผลการปรับยอด (อย่างน้อย 3 ตัวอักษร)');

  // ยืนยันชื่อผู้ใช้: ต้องมีชื่อเป้าหมายและชื่อที่พิมพ์ยืนยันตรงกัน
  // (หรือ confirmText ต้องมีชื่อเป้าหมายอยู่) ไม่งั้นปฏิเสธฝั่งเซิร์ฟเวอร์
  const usernameConfirmed = Boolean(username) && (
    (confirmUsername && confirmUsername === username) ||
    (confirmText && confirmText.includes(username))
  );
  if (!username) errors.push('กรุณาระบุชื่อผู้ใช้เป้าหมายเพื่อยืนยันการปรับยอด');
  else if (!usernameConfirmed) errors.push('ชื่อผู้ใช้ที่พิมพ์ยืนยันไม่ตรงกับผู้ใช้เป้าหมาย กรุณาพิมพ์ชื่อผู้ใช้ให้ตรงกัน');

  // ยืนยันยอด: confirmAmount ต้องเท่ากับ amount เป๊ะ หรือ confirmText มีตัวเลขยอดตรง
  let amountConfirmed = false;
  if (confirmAmount !== null) amountConfirmed = confirmAmount === amount;
  else if (confirmText) {
    const numbersInText = confirmText.match(/-?\d+(?:\.\d+)?/g) || [];
    amountConfirmed = numbersInText.some(n => round2(n) === amount);
  }
  if (!amountConfirmed) errors.push('ยอดเงินที่พิมพ์ยืนยันไม่ตรงกับยอดที่จะปรับ กรุณายืนยันยอดให้ตรงกัน');

  return {
    ok: errors.length === 0,
    errors,
    error: errors[0] || '',
    userId,
    amount,
    reason,
    username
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

// รีเซ็ตโควตาต้องยืนยันด้วยการพิมพ์ Guild ID ให้ตรง (แยกจากอัปเกรดแพ็ก)
export function validateQuotaReset(input = {}) {
  const guildId = String(input.guildId ?? '').trim();
  const confirm = String(input.confirm ?? input.confirmGuildId ?? input.confirmText ?? '').trim();
  if (!/^\d{15,22}$/.test(guildId)) {
    return { ok: false, guildId, error: 'กรุณาระบุ Guild ID ตัวเลข 15–22 หลัก' };
  }
  if (confirm !== guildId) {
    return {
      ok: false,
      guildId,
      error: 'การรีเซ็ตโควตา AI ต้องยืนยันด้วยการพิมพ์ Guild ID ให้ตรงกันก่อน (รีเซ็ตแยกจากการอัปเกรดแพ็ก)'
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
    if (!order || !PAID_STATUSES.has(String(order.status || '').toLowerCase())) continue;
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
