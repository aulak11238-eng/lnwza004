import crypto from 'node:crypto';
import { isSimulatedOrder } from './simulatedOrder.js';

// ไฟล์สำรองเดิมเก็บออเดอร์ไว้แต่ตอนกู้คืนไม่ได้นำออเดอร์กลับ และยอด
// กระเป๋าไม่ได้อยู่ในไฟล์เลย ย้ายเครื่องหรือฐานหายจึงกู้ยอดเดิมไม่ได้
// โมดูลนี้เติมสองส่วนนั้นแบบไม่เขียนทับของปัจจุบัน:
// - ออเดอร์: เพิ่มเฉพาะเลขที่ยังไม่มี ใบที่มีอยู่แล้วไม่ถูกไฟล์เก่าทับ
// - กระเป๋า: คืนยอดเฉพาะบัญชีที่ยังไม่มี หรือมียอดศูนย์และยังไม่มี
//   รายการเงินเดินเลย บัญชีที่ยอดเดินแล้วข้ามและรายงานว่าข้าม
//   กันยอดที่ใช้ไปแล้วฟื้นกลับมาใช้ซ้ำ และกันยอดปัจจุบันถอยลง
// ยอดเก็บเป็นสตางค์จำนวนเต็มแยกกระเป๋าร้านหลักกับกระเป๋าเซิร์ฟ
// ไม่รวมยอดข้ามหน่วยและไม่ปนยอดจำลองเข้ากับยอดจริง

const DISCORD_ID_RE = /^\d{15,22}$/;
const MAX_ROWS = 20000;

// ไฟล์สำรองห้ามมีเบอร์รับเงินและรหัสลับ แม้ไฟล์จะเข้ารหัสแล้วก็ตาม
// เบอร์รับเงินเจ้าของกรอกเองหลังกู้คืน คีย์สต็อกเติมกลับเอง ส่วนออเดอร์
// ที่กู้จะได้รหัสใบเสร็จใหม่ ไม่ใช้รหัสเดิมจากไฟล์ ตัดทั้งตอนส่งออกและ
// ตอนรับไฟล์เก่าเข้ามา ไฟล์รุ่นเก่าที่มีของพวกนี้จะไม่พากลับเข้าระบบ
// ป้ายจำลองต้องคำนวณก่อนตัดโค้ดซอง ไม่งั้นใบจำลองจะกลายเป็นใบจริง
const SECRET_KEY_RE = /wallet_?phone|receipt_?secret|voucher_?codes?|delivered_?item|api_?key|access_?token|refresh_?token|client_?secret|password|private_?key/i;

function scrubSecretKeys(value) {
  if (Array.isArray(value)) return value.map(scrubSecretKeys);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (SECRET_KEY_RE.test(key)) continue;
    out[key] = scrubSecretKeys(val);
  }
  return out;
}

export function sanitizeBackupSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return snapshot;
  const stockProducts = (Array.isArray(snapshot.stockProducts) ? snapshot.stockProducts : [])
    .map(prod => {
      if (!prod || typeof prod !== 'object') return prod;
      const clean = scrubSecretKeys(prod);
      const keyCount = Math.max(
        Array.isArray(prod.items)
          ? prod.items.filter(item => String(item || '').trim()).length
          : 0,
        Math.max(0, Number(prod.stockKeyCount) || 0)
      );
      // เหลือแค่จำนวนคีย์ไว้บอกเจ้าของว่าต้องเติมกลับกี่ชิ้น ตัวคีย์ไม่ลงไฟล์
      return { ...clean, items: [], stockKeyCount: keyCount, keysOmitted: keyCount > 0 };
    });
  const orders = (Array.isArray(snapshot.orders) ? snapshot.orders : [])
    .map(order => {
      if (!order || typeof order !== 'object') return order;
      const simulated = isSimulatedOrder(order);
      const clean = scrubSecretKeys(order);
      return {
        ...clean,
        voucherCodes: [],
        deliveredItem: null,
        isTest: simulated,
        testReason: simulated
          ? String(order.testReason || 'ออเดอร์จำลอง ไม่นับยอดขายจริง').slice(0, 200)
          : ''
      };
    });
  return {
    ...scrubSecretKeys({ ...snapshot, stockProducts: undefined, orders: undefined }),
    stockProducts,
    orders,
    coupons: scrubSecretKeys(Array.isArray(snapshot.coupons) ? snapshot.coupons : []),
    guildSettings: scrubSecretKeys(
      Array.isArray(snapshot.guildSettings) ? snapshot.guildSettings : []
    ),
    secretsOmitted: true
  };
}

// สรุปยอดจากตัวไฟล์เองเสมอ ไม่เชื่อตัวเลขสรุปที่ติดมากับไฟล์
// ยอดจริงกับยอดจำลองแยกกันเด็ดขาด กระเป๋าร้านหลักกับกระเป๋าเซิร์ฟก็แยก
export function summarizeBackupSnapshot(snapshot) {
  const orders = Array.isArray(snapshot?.orders) ? snapshot.orders : [];
  const paidOf = o => Number(o?.paidAmount) || Number(o?.price) || 0;
  const isPaid = o => o?.status === 'paid' || o?.status === 'delivered';
  const real = orders.filter(o => !isSimulatedOrder(o));
  const simulated = orders.filter(o => isSimulatedOrder(o));
  const sumSatang = rows => (Array.isArray(rows) ? rows : [])
    .reduce((sum, row) => sum + Math.max(0, Math.round(Number(row?.balanceSatang) || 0)), 0);
  const roundBaht = n => Math.round(n * 100) / 100;
  return {
    orderCount: orders.length,
    realOrderCount: real.length,
    simulatedOrderCount: simulated.length,
    realPaidOrders: real.filter(isPaid).length,
    realRevenue: roundBaht(real.filter(isPaid).reduce((s, o) => s + paidOf(o), 0)),
    simulatedPaidOrders: simulated.filter(isPaid).length,
    simulatedRevenue: roundBaht(simulated.filter(isPaid).reduce((s, o) => s + paidOf(o), 0)),
    walletAccountCount: Array.isArray(snapshot?.walletAccounts)
      ? snapshot.walletAccounts.length : 0,
    walletTotalSatang: sumSatang(snapshot?.walletAccounts),
    guildWalletAccountCount: Array.isArray(snapshot?.guildWalletAccounts)
      ? snapshot.guildWalletAccounts.length : 0,
    guildWalletTotalSatang: sumSatang(snapshot?.guildWalletAccounts),
    stockKeysOmitted: (Array.isArray(snapshot?.stockProducts) ? snapshot.stockProducts : [])
      .reduce((sum, p) => sum + Math.max(0, Number(p?.stockKeyCount) || 0), 0)
  };
}

function tableExists(db, name) {
  try {
    return Boolean(db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
    ).get(name));
  } catch {
    return false;
  }
}

function cleanSatang(value, fallbackThb) {
  const satang = Number(value);
  if (Number.isSafeInteger(satang) && satang >= 0) return satang;
  const thb = Number(fallbackThb);
  if (Number.isFinite(thb) && thb >= 0) return Math.round(thb * 100);
  return null;
}

export function collectWalletSnapshot(db) {
  const walletAccounts = tableExists(db, 'wallet_accounts')
    ? db.prepare(
      'SELECT discord_user_id, balance_satang FROM wallet_accounts ORDER BY discord_user_id'
    ).all().map(r => ({
      discordUserId: String(r.discord_user_id),
      balanceSatang: Math.max(0, Math.round(Number(r.balance_satang) || 0))
    }))
    : [];
  const guildWalletAccounts = tableExists(db, 'guild_wallet_accounts')
    ? db.prepare(
      'SELECT guild_id, discord_user_id, balance_satang FROM guild_wallet_accounts ORDER BY guild_id, discord_user_id'
    ).all().map(r => ({
      guildId: String(r.guild_id),
      discordUserId: String(r.discord_user_id),
      balanceSatang: Math.max(0, Math.round(Number(r.balance_satang) || 0))
    }))
    : [];
  return { walletAccounts, guildWalletAccounts };
}

function restoreWalletAccounts(db, rows, exportedAt) {
  let restored = 0;
  let skipped = 0;
  if (!tableExists(db, 'wallet_accounts')) return { restored, skipped: rows.length };
  const now = new Date().toISOString();
  for (const row of rows.slice(0, MAX_ROWS)) {
    const userId = String(row?.discordUserId || row?.discord_user_id || '').trim();
    const satang = cleanSatang(row?.balanceSatang, row?.balance);
    if (!DISCORD_ID_RE.test(userId) || satang === null) { skipped++; continue; }
    try {
      const existing = db.prepare(
        'SELECT balance_satang FROM wallet_accounts WHERE discord_user_id = ?'
      ).get(userId);
      if (existing) {
        const txCount = tableExists(db, 'wallet_transactions')
          ? Number(db.prepare(
            'SELECT COUNT(*) AS cnt FROM wallet_transactions WHERE discord_user_id = ?'
          ).get(userId)?.cnt || 0)
          : 0;
        if (Number(existing.balance_satang) !== 0 || txCount > 0) { skipped++; continue; }
        db.prepare(
          'UPDATE wallet_accounts SET balance_satang = ?, version = version + 1, updated_at = ? WHERE discord_user_id = ? AND balance_satang = 0'
        ).run(satang, now, userId);
      } else {
        db.prepare(
          'INSERT INTO wallet_accounts (discord_user_id, balance_satang, version, created_at, updated_at) VALUES (?, ?, 0, ?, ?)'
        ).run(userId, satang, now, now);
      }
      if (satang > 0 && tableExists(db, 'wallet_transactions')) {
        const cols = db.prepare('PRAGMA table_info(wallet_transactions)').all().map(c => c.name);
        if (cols.includes('idempotency_key')) {
          db.prepare(`
            INSERT OR IGNORE INTO wallet_transactions
              (discord_user_id, kind, amount, balance_after, amount_satang, balance_after_satang, ref, note, idempotency_key, created_at)
            VALUES (?, 'backup_restore', ?, ?, ?, ?, '', 'กู้ยอดจากไฟล์สำรอง', ?, ?)
          `).run(userId, satang / 100, satang / 100, satang, satang,
            `backup-restore:${String(exportedAt || 'unknown').slice(0, 40)}:${userId}`, now);
        }
      }
      restored++;
    } catch {
      skipped++;
    }
  }
  return { restored, skipped };
}

function restoreGuildWalletAccounts(db, rows, exportedAt) {
  let restored = 0;
  let skipped = 0;
  if (!tableExists(db, 'guild_wallet_accounts')) return { restored, skipped: rows.length };
  const now = new Date().toISOString();
  for (const row of rows.slice(0, MAX_ROWS)) {
    const guildId = String(row?.guildId || row?.guild_id || '').trim();
    const userId = String(row?.discordUserId || row?.discord_user_id || '').trim();
    const satang = cleanSatang(row?.balanceSatang, row?.balance);
    if (!DISCORD_ID_RE.test(guildId) || !DISCORD_ID_RE.test(userId) || satang === null) {
      skipped++;
      continue;
    }
    try {
      const existing = db.prepare(
        'SELECT balance_satang FROM guild_wallet_accounts WHERE guild_id = ? AND discord_user_id = ?'
      ).get(guildId, userId);
      if (existing) {
        const txCount = tableExists(db, 'guild_wallet_transactions')
          ? Number(db.prepare(
            'SELECT COUNT(*) AS cnt FROM guild_wallet_transactions WHERE guild_id = ? AND discord_user_id = ?'
          ).get(guildId, userId)?.cnt || 0)
          : 0;
        if (Number(existing.balance_satang) !== 0 || txCount > 0) { skipped++; continue; }
        db.prepare(
          'UPDATE guild_wallet_accounts SET balance_satang = ?, version = version + 1, updated_at = ? WHERE guild_id = ? AND discord_user_id = ? AND balance_satang = 0'
        ).run(satang, now, guildId, userId);
      } else {
        db.prepare(
          'INSERT INTO guild_wallet_accounts (guild_id, discord_user_id, balance_satang, version, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)'
        ).run(guildId, userId, satang, now, now);
      }
      restored++;
    } catch {
      skipped++;
    }
  }
  return { restored, skipped };
}

function restoreOrders(db, rows) {
  let restored = 0;
  let skipped = 0;
  if (!tableExists(db, 'web_orders')) return { restored, skipped: rows.length };
  const cols = new Set(db.prepare('PRAGMA table_info(web_orders)').all().map(c => c.name));
  const now = new Date().toISOString();
  for (const o of rows.slice(0, MAX_ROWS)) {
    const ref = String(o?.ref || '').trim().toUpperCase().slice(0, 64);
    if (!ref) { skipped++; continue; }
    const values = {
      ref,
      receipt_secret: String(o.receiptSecret || '') || crypto.randomBytes(16).toString('hex'),
      source: String(o.source || 'stock').slice(0, 40),
      product_id: String(o.productId || '').slice(0, 80),
      title: String(o.title || '').slice(0, 200),
      category: String(o.category || 'stock').slice(0, 40),
      role_id: String(o.roleId || '').slice(0, 32),
      price: Number(o.price) || 0,
      original_price: Number(o.originalPrice ?? o.price) || 0,
      coupon_code: String(o.couponCode || '').slice(0, 40),
      discount_amount: Number(o.discountAmount) || 0,
      paid_amount: Number(o.paidAmount) || 0,
      voucher_codes_json: JSON.stringify(Array.isArray(o.voucherCodes) ? o.voucherCodes : []),
      contact: String(o.contact || '').slice(0, 200),
      discord_user_id: String(o.discordUserId || '').slice(0, 32),
      note: String(o.note || '').slice(0, 500),
      status: String(o.status || 'pending_payment').slice(0, 40),
      auto_deliver_error: String(o.autoDeliverError || '').slice(0, 500),
      delivered_item: o.deliveredItem == null ? null : String(o.deliveredItem),
      items_json: JSON.stringify(Array.isArray(o.items) ? o.items : []),
      payment_method: String(o.paymentMethod || 'voucher').slice(0, 40),
      guild_id: String(o.guildId || '').slice(0, 32),
      slip_image_url: String(o.slipImageUrl || '').slice(0, 500),
      slip_ref: String(o.slipRef || '').slice(0, 120),
      slip_bank: String(o.slipBank || '').slice(0, 80),
      slip_amount: Number(o.slipAmount) || 0,
      service_status: String(o.serviceStatus || '').slice(0, 40),
      gift_discord_id: String(o.giftDiscordId || '').slice(0, 32),
      gift_message: String(o.giftMessage || '').slice(0, 500),
      referral_code: String(o.referralCode || '').slice(0, 40),
      referrer_discord_id: String(o.referrerDiscordId || '').slice(0, 32),
      payment_plan: String(o.paymentPlan || 'full').slice(0, 40),
      deposit_paid: o.depositPaid ? 1 : 0,
      full_price: Number(o.fullPrice) || 0,
      refunded_at: String(o.refundedAt || '').slice(0, 40),
      is_test: o.isTest ? 1 : 0,
      test_reason: String(o.testReason || '').slice(0, 200),
      created_at: String(o.createdAt || now).slice(0, 40),
      updated_at: String(o.updatedAt || o.createdAt || now).slice(0, 40)
    };
    const names = Object.keys(values).filter(name => cols.has(name));
    try {
      const info = db.prepare(
        `INSERT OR IGNORE INTO web_orders (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`
      ).run(...names.map(name => values[name]));
      if (Number(info.changes) > 0) restored++;
      else skipped++;
    } catch {
      skipped++;
    }
  }
  return { restored, skipped };
}

export function restoreOrdersAndWallets(db, rawSnapshot) {
  const snapshot = sanitizeBackupSnapshot(rawSnapshot) || {};
  const orders = Array.isArray(snapshot.orders) ? snapshot.orders : [];
  const walletAccounts = Array.isArray(snapshot?.walletAccounts) ? snapshot.walletAccounts : [];
  const guildWalletAccounts = Array.isArray(snapshot?.guildWalletAccounts)
    ? snapshot.guildWalletAccounts
    : [];
  const exportedAt = String(snapshot?.exportedAt || '');
  const orderOut = restoreOrders(db, orders);
  const walletOut = restoreWalletAccounts(db, walletAccounts, exportedAt);
  const guildOut = restoreGuildWalletAccounts(db, guildWalletAccounts, exportedAt);
  return {
    restoredOrders: orderOut.restored,
    skippedOrders: orderOut.skipped,
    restoredWalletAccounts: walletOut.restored,
    skippedWalletAccounts: walletOut.skipped,
    restoredGuildWalletAccounts: guildOut.restored,
    skippedGuildWalletAccounts: guildOut.skipped
  };
}
