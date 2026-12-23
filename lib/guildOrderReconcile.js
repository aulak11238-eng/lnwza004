// guildOrderReconcile.js — รวมออเดอร์ยศสองทางให้แอดมินเห็นใบเดียวกัน
//
// ออเดอร์ยศมีสองแหล่งในฐานเดียวกัน:
// - web_orders: ซื้อผ่านหน้าร้านประจำเซิร์ฟ จ่ายสลิป/ซอง รอแอดมินอนุมัติ
// - guild_role_orders: กดซื้อยศใน Discord หักกระเป๋าเซิร์ฟทันที มอบยศเลย
// เดิมแอดมินเว็บอ่านแค่ web_orders ใบที่ซื้อใน Discord เลยไม่โผล่
// รายได้กับจำนวนออเดอร์สำเร็จในสถิติเซิร์ฟก็ขาดใบพวกนี้ไปด้วย
// ไฟล์นี้แปลงใบกระเป๋าเซิร์ฟเป็นรูปเดียวกับใบเว็บ รวมเรียงตามเวลา
// และสรุปยอดให้สถิติใช้ โดยแยกใบจำลองออกจากยอดขายจริงเสมอ

import { isSimulatedOrder } from './simulatedOrder.js';
import { normalizeOrderSearchQuery } from './orderSearchQuery.js';

// คำสถานะชุดเดียวกับแผงร้านยศใน Discord (bot/XM_SYSTEM/RoleShop.js)
// แอดมินเห็นคำเดียวกันทั้งสองฝั่ง ไม่ต้องแปลเอง
export const WALLET_ROLE_ORDER_STATUS_TH = Object.freeze({
  claimed: 'ค้างอยู่ (หักเงินแล้ว ยังไม่ปิดใบ)',
  granted: 'ปิดแล้ว มอบยศแล้ว',
  refunded: 'คืนเงินแล้ว',
  superseded: 'ปิดเป็นประวัติ (มีใบใหม่แทน)'
});

export const WEB_ORDER_STATUS_TH = Object.freeze({
  pending_payment: 'รอจ่ายเงิน',
  pending_review: 'สลิปรอตรวจ',
  paid: 'จ่ายแล้ว',
  delivered: 'ส่งแล้ว',
  cancelled: 'ยกเลิกแล้ว',
  refunded: 'คืนเงินแล้ว'
});

export function guildOrderStatusTh(status) {
  const key = String(status || '');
  return WALLET_ROLE_ORDER_STATUS_TH[key] || WEB_ORDER_STATUS_TH[key] || 'ไม่ทราบสถานะ';
}

const money2 = value => Math.round((Number(value) || 0) * 100) / 100;

// ใบกระเป๋าเซิร์ฟหนึ่งใบ (รูปจาก guildWalletLedger หรือแถวดิบในฐาน)
// แปลงเป็นรูปออเดอร์ที่หน้าแอดมินใช้อยู่ ติดป้ายช่องทางไว้ชัด ๆ
// ใบพวกนี้จ่ายจบตั้งแต่กดซื้อ ไม่มีสลิปให้ตรวจ paidAmount จึงเท่าราคา
// ยกเว้นใบคืนเงินที่ยอดจ่ายจริงเป็นศูนย์
export function walletRoleOrderToAdminOrder(order) {
  if (!order) return null;
  const status = String(order.status || '');
  const price = money2(order.price ?? (Number(order.price_satang ?? order.priceSatang) || 0) / 100);
  return {
    ref: String(order.ref || ''),
    source: 'discord_wallet',
    channel: 'discord_wallet',
    channelTh: 'ซื้อใน Discord ด้วยกระเป๋าเซิร์ฟ',
    title: String(order.roleTitle || order.role_title || 'ยศประจำเซิร์ฟ'),
    category: 'guild_role',
    guildId: String(order.guildId || order.guild_id || ''),
    roleId: String(order.roleId || order.role_id || ''),
    discordUserId: String(order.discordUserId || order.discord_user_id || ''),
    contact: '',
    price,
    originalPrice: price,
    paidAmount: status === 'refunded' ? 0 : price,
    status,
    statusTh: guildOrderStatusTh(status),
    // กระเป๋าเซิร์ฟหักเงินจริงเสมอ โหมดจำลองไปทางออเดอร์จำลองแยกต่างหาก
    // ใบนี้จึงไม่ใช่ใบจำลอง และต้องนับเป็นยอดขายจริงเมื่อมอบยศแล้ว
    isTest: false,
    testReason: '',
    durationDays: Number(order.durationDays ?? order.duration_days) || 0,
    slipImageUrl: '',
    slipRef: '',
    slipBank: '',
    createdAt: String(order.createdAt || order.created_at || ''),
    updatedAt: String(order.updatedAt || order.updated_at || '')
  };
}

// อ่านใบกระเป๋าเซิร์ฟของเซิร์ฟนี้จากฐานเดียวกับเว็บ
// ตารางอาจยังไม่มีถ้าบอทยังไม่เคยเปิดกระเป๋าเซิร์ฟเลย คืนรายการว่างแทนการพัง
export function readWalletRoleOrders(db, guildId, limit = 100, query = '') {
  const cleanGuild = String(guildId || '').trim();
  if (!db || typeof db.prepare !== 'function' || !/^\d{15,22}$/.test(cleanGuild)) return [];
  const capped = Math.min(300, Math.max(1, Math.round(Number(limit) || 100)));
  try {
    const table = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'guild_role_orders'"
    ).get();
    if (!table) return [];
    // มีคำค้นกรองในฐานก่อนตัดเพดาน ใบเก่าเกินรายการล่าสุดต้องค้นเจอ
    const q = normalizeOrderSearchQuery(query);
    if (q) {
      const like = `%${q.replace(/[%_\\]/g, '')}%`;
      const columns = db.prepare('PRAGMA table_info(guild_role_orders)')
        .all().map(c => c.name);
      const titleClause = columns.includes('role_title')
        ? " OR lower(COALESCE(role_title, '')) LIKE ?" : '';
      const params = [cleanGuild, like, like];
      if (titleClause) params.push(like);
      params.push(q, capped);
      return db.prepare(
        `SELECT * FROM guild_role_orders WHERE guild_id = ?
           AND (lower(ref) LIKE ? OR discord_user_id LIKE ?${titleClause})
         ORDER BY (lower(ref) = ?) DESC, created_at DESC, id DESC LIMIT ?`
      ).all(...params).map(walletRoleOrderToAdminOrder);
    }
    return db.prepare(
      'SELECT * FROM guild_role_orders WHERE guild_id = ? ORDER BY created_at DESC, id DESC LIMIT ?'
    ).all(cleanGuild, capped).map(walletRoleOrderToAdminOrder);
  } catch {
    return [];
  }
}

// รวมใบเว็บกับใบกระเป๋าเซิร์ฟเรียงใหม่สุดก่อน เลขอ้างอิงซ้ำกันเก็บใบเดียว
// ใบเว็บติดสถานะไทยและป้ายจำลองให้ครบ แอดมินแยกยอดจริงกับจำลองได้จากแถวเลย
export function mergeGuildAdminOrders(webOrders = [], walletOrders = []) {
  const seen = new Set();
  const merged = [];
  for (const order of [...(webOrders || []), ...(walletOrders || [])]) {
    if (!order?.ref || seen.has(order.ref)) continue;
    seen.add(order.ref);
    merged.push({
      ...order,
      channel: order.channel || (order.source === 'discord_wallet' ? 'discord_wallet' : 'web'),
      channelTh: order.channelTh
        || (order.source === 'discord_wallet' ? 'ซื้อใน Discord ด้วยกระเป๋าเซิร์ฟ' : 'ซื้อผ่านหน้าร้านประจำเซิร์ฟ'),
      statusTh: order.statusTh || guildOrderStatusTh(order.status)
    });
  }
  return merged.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

// สรุปจากฐานตรง ๆ ด้วยผลรวมตามสถานะ ไม่ตัดตามจำนวนใบที่ดึงมาโชว์
// เซิร์ฟขายเกินสามร้อยใบรายได้ก็ยังครบ ตารางยังไม่มีคืนยอดศูนย์
export function summarizeWalletRoleOrdersFromDb(db, guildId) {
  const cleanGuild = String(guildId || '').trim();
  if (!db || typeof db.prepare !== 'function' || !/^\d{15,22}$/.test(cleanGuild)) {
    return summarizeWalletRoleOrders([]);
  }
  try {
    const table = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'guild_role_orders'"
    ).get();
    if (!table) return summarizeWalletRoleOrders([]);
    const rows = db.prepare(`
      SELECT status, COUNT(*) AS cnt, COALESCE(SUM(price_satang), 0) AS total_satang
      FROM guild_role_orders
      WHERE guild_id = ?
      GROUP BY status
    `).all(cleanGuild);
    const summary = summarizeWalletRoleOrders([]);
    for (const row of rows) {
      const count = Number(row.cnt) || 0;
      const amount = money2((Number(row.total_satang) || 0) / 100);
      summary.totalOrders += count;
      if (row.status === 'granted' || row.status === 'superseded') {
        summary.paidOrders += count;
        summary.revenue = money2(summary.revenue + amount);
      } else if (row.status === 'claimed') {
        summary.pendingOrders += count;
        summary.pendingAmount = money2(summary.pendingAmount + amount);
      } else if (row.status === 'refunded') {
        summary.refundedOrders += count;
        summary.refundedAmount = money2(summary.refundedAmount + amount);
      }
    }
    return summary;
  } catch {
    return summarizeWalletRoleOrders([]);
  }
}

// สรุปใบกระเป๋าเซิร์ฟสำหรับสถิติรายได้
// นับเป็นยอดขายจริงเฉพาะใบมอบยศแล้ว รวมใบเก่าที่ถูกใบใหม่แทน
// เพราะใบเก่าเคยขายและมอบยศไปจริง การต่ออายุเป็นใบใหม่แยกยอดของมันเอง
// ใบค้างหักเงินแล้วแต่ยังไม่มอบยศ แยกยอดค้างไว้ ไม่นับรายได้จนกว่าจะปิดใบ
// ใบคืนเงินไม่นับรายได้ แยกยอดคืนให้เห็นต่างหาก
export function summarizeWalletRoleOrders(walletOrders = []) {
  const summary = {
    totalOrders: 0,
    paidOrders: 0,
    revenue: 0,
    pendingOrders: 0,
    pendingAmount: 0,
    refundedOrders: 0,
    refundedAmount: 0
  };
  for (const order of walletOrders || []) {
    if (!order || isSimulatedOrder(order)) continue;
    const price = money2(order.price);
    summary.totalOrders += 1;
    if (order.status === 'granted' || order.status === 'superseded') {
      summary.paidOrders += 1;
      summary.revenue = money2(summary.revenue + price);
    } else if (order.status === 'claimed') {
      summary.pendingOrders += 1;
      summary.pendingAmount = money2(summary.pendingAmount + price);
    } else if (order.status === 'refunded') {
      summary.refundedOrders += 1;
      summary.refundedAmount = money2(summary.refundedAmount + price);
    }
  }
  return summary;
}
