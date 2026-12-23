// รวมออเดอร์ทุกทางให้แอดมินเห็นใบเดียวกับที่ลูกค้าเห็นใน Discord
// ออเดอร์ไม่ได้อยู่ตารางเดียว: ใบเว็บอยู่ web_orders ใบซื้อยศด้วยกระเป๋าเซิร์ฟ
// อยู่ guild_role_orders ใบร้านปลายทางอยู่ไฟล์ JSON ของบอท และใบจำลอง
// อยู่ test_orders เดิมหน้าแอดมินอ่านแค่ใบเว็บ ลูกค้าบอกเลขมาเลยค้นไม่เจอ
// ไฟล์นี้แปลงทุกใบเป็นรูปเดียวกับใบเว็บ เลขออเดอร์ใช้เลขเดิมเป๊ะ ไม่สร้างใหม่
// ใบจำลองติดธง isTest ไว้เสมอ แยกจากยอดขายจริงเหมือนเดิมทุกตัวเลข
//
// ใบจำลองไม่ได้อยู่ไฟล์เดียวกับใบเว็บ: แผงโหมดจำลองเก็บ test_orders ไว้ใน
// cat_cards.db โฟลเดอร์ข้อมูลเดียวกัน ส่วนใบเว็บกับใบยศกระเป๋าเซิร์ฟอยู่
// meovv.db เดิมตัวอ่านด้านล่างหา test_orders ใน meovv.db อย่างเดียว
// ตารางนั้นไม่มีอยู่จริง ใบจำลองเลยไม่เคยโผล่ในแอดมินสักใบ ต้องเปิด
// cat_cards.db อ่านเพิ่มด้วย ไม่งั้นค้นเลข TEST- ยังไงก็ไม่เจอ
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { walletRoleOrderToAdminOrder } from './guildOrderReconcile.js';
import { normalizeOrderSearchQuery } from './orderSearchQuery.js';

export { normalizeOrderSearchQuery };

const money2 = value => Math.round((Number(value) || 0) * 100) / 100;

// สถานะใบยศกระเป๋าเซิร์ฟแปลงเป็นสถานะที่หน้าแอดมินรู้จัก
// คำไทยเดิมเก็บไว้ใน statusTh แอดมินเห็นคำเดียวกับแผงใน Discord
const WALLET_STATUS_MAP = {
  claimed: 'paid',
  granted: 'delivered',
  superseded: 'delivered',
  refunded: 'cancelled'
};

export function walletOrderForAdminList(order) {
  const base = walletRoleOrderToAdminOrder(order);
  if (!base) return null;
  return { ...base, rawStatus: base.status, status: WALLET_STATUS_MAP[base.status] || 'paid' };
}

// ใบร้านปลายทางใน Discord (ซื้อด้วยยอดกระเป๋าหลัก ส่งของจากปลายทาง)
export function xmOrderForAdminList(order, bucket = '') {
  if (!order?.ref) return null;
  const status = bucket === 'success' || order.status === 'success'
    ? 'delivered'
    : bucket === 'failed' || order.status === 'failed'
      ? 'cancelled'
      : 'pending_payment';
  const price = money2(order.price);
  const createdMs = Number(order.createdAt) || Date.parse(order.createdAt || '');
  return {
    ref: String(order.ref),
    source: 'discord_xm',
    channel: 'discord_xm',
    channelTh: 'ซื้อใน Discord ร้านปลายทาง',
    title: String(order.name || 'สินค้าร้านปลายทาง'),
    category: 'discord_xm',
    guildId: '',
    roleId: '',
    discordUserId: String(order.userId || order.discordUserId || ''),
    contact: String(order.username || ''),
    price,
    originalPrice: price,
    paidAmount: status === 'cancelled' ? 0 : price,
    status,
    rawStatus: String(order.status || bucket || ''),
    statusTh: status === 'delivered' ? 'ส่งแล้ว' : status === 'cancelled' ? 'ไม่สำเร็จ คืนเงินแล้ว' : 'กำลังทำรายการ',
    isTest: false,
    testReason: '',
    slipImageUrl: '',
    slipRef: '',
    slipBank: '',
    createdAt: Number.isFinite(createdMs) && createdMs > 0 ? new Date(createdMs).toISOString() : '',
    updatedAt: Number(order.updatedAt) > 0 ? new Date(Number(order.updatedAt)).toISOString() : ''
  };
}

const TEST_STATUS_MAP = {
  awaiting_slip: 'pending_payment',
  slip_submitted: 'pending_review',
  approved_test: 'delivered',
  delivered_test: 'delivered',
  rejected_test: 'cancelled',
  expired_test: 'cancelled',
  cancelled_test: 'cancelled'
};

const TEST_STATUS_TH = {
  awaiting_slip: 'รอสลิปจำลอง',
  slip_submitted: 'สลิปจำลองรอตรวจ',
  approved_test: 'อนุมัติสลิปจำลองแล้ว',
  delivered_test: 'เดินครบวงจำลองแล้ว',
  rejected_test: 'ปฏิเสธสลิปจำลองแล้ว',
  expired_test: 'ออเดอร์จำลองหมดเวลา',
  cancelled_test: 'ยกเลิกออเดอร์จำลองแล้ว'
};

// ใบจำลองจาก Discord โชว์เลข TEST- เดิมให้แอดมินค้นเจอ
// แต่ติดธงจำลองชัด ๆ ไม่นับเป็นยอดขายจริงและไม่มอบของจริง
export function testOrderForAdminList(order) {
  if (!order?.ref) return null;
  const rawStatus = String(order.status || '');
  const price = money2(order.price);
  return {
    ref: String(order.ref),
    source: 'discord_test',
    channel: 'discord_test',
    channelTh: 'ออเดอร์จำลองใน Discord',
    title: String(order.itemTitle || order.item_title || 'ออเดอร์จำลอง'),
    category: 'guild_role',
    guildId: String(order.guildId || order.guild_id || ''),
    roleId: String(order.roleId || order.role_id || ''),
    discordUserId: String(order.buyerId || order.buyer_id || ''),
    contact: '',
    price,
    originalPrice: price,
    paidAmount: 0,
    status: TEST_STATUS_MAP[rawStatus] || 'pending_payment',
    rawStatus,
    statusTh: TEST_STATUS_TH[rawStatus] || 'ออเดอร์จำลอง',
    isTest: true,
    testReason: 'สร้างในโหมดจำลอง ไม่โอนเงินจริงและไม่มอบของจริง',
    slipImageUrl: '',
    // ส่งสลิปจำลองแล้วต้องมีเลขอ้างอิงสลิปจำลองติดใบ ปุ่มอนุมัติบนเว็บ
    // แอดมินตัดสินจากค่านี้ เดิมเป็นค่าว่างตลอด ปุ่มเลยไม่เคยโผล่ให้ใบ Discord
    slipRef: ['slip_submitted', 'approved_test', 'delivered_test'].includes(rawStatus)
      ? `TEST-SLIP-${String(order.ref).trim().toUpperCase()}`
      : '',
    slipBank: ['slip_submitted', 'approved_test', 'delivered_test'].includes(rawStatus)
      ? 'สลิปจำลอง (ไม่ใช่เงินจริง)'
      : '',
    slipNote: String(order.slipNote || order.slip_note || ''),
    createdAt: String(order.createdAt || order.created_at || ''),
    updatedAt: String(order.updatedAt || order.updated_at || '')
  };
}

// ใบที่ยังค้างอยู่: รอจ่าย รอตรวจสลิป หรือจ่ายบางส่วนแล้วยังเหลืองวด
// ใบพวกนี้ห้ามตกเพดานรายการล่าสุดไม่ว่าเก่าแค่ไหน ลูกค้าต้องกลับมาจ่าย
// หรือตามสถานะใบเดิมได้เสมอ เพดานใช้ตัดเฉพาะใบที่ปิดแล้วเท่านั้น
export function isActiveOrderForHistory(order) {
  if (!order) return false;
  if (order.status === 'pending_payment' || order.status === 'pending_review') return true;
  return order.status === 'paid'
    && Number(order.price || 0) - Number(order.paidAmount || 0) > 0.004;
}

// รวมทุกทางเรียงใหม่สุดก่อน เลขซ้ำเก็บใบแรก (ใบเว็บมาก่อนเสมอ)
// เพราะใบเดียวกันอาจโผล่ทั้งตารางเว็บและสำเนาของบอท
// เดิมตัดท้ายตามเพดานตรง ๆ ใบค้างจ่ายเก่าเลยหายจากประวัติเมื่อมีใบปิดแล้ว
// ใหม่กว่าเกินเพดาน ทั้งที่ต้นทางดึงใบค้างมาครบแล้ว ตอนนี้ใบค้างอยู่ครบทุกใบ
// แล้วเติมใบปิดแล้วใหม่สุดจนเต็มเพดาน ใบค้างเยอะกว่าเพดานก็คืนครบตามจริง
export function mergeAdminOrders(groups = [], limit = 400) {
  const seen = new Set();
  const merged = [];
  for (const group of groups) {
    for (const order of group || []) {
      if (!order?.ref || seen.has(order.ref)) continue;
      seen.add(order.ref);
      merged.push(order);
    }
  }
  merged.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const cap = Math.max(1, Math.round(Number(limit) || 400));
  if (merged.length <= cap) return merged;
  const active = merged.filter(isActiveOrderForHistory);
  const closed = merged.filter(order => !isActiveOrderForHistory(order));
  const keep = new Set([...active, ...closed.slice(0, Math.max(0, cap - active.length))]
    .map(order => order.ref));
  return merged.filter(order => keep.has(order.ref));
}

// เรียงประวัติของลูกค้า: ใบค้างจ่ายจริงต้องเห็นก่อนเสมอ
// เดิมเรียงใหม่สุดอย่างเดียว ใบค้างจ่ายเก่าเลยจมท้ายกล่องเลื่อนในหน้าประวัติ
// ลูกค้าเห็นแต่ใบปิดแล้วกับใบจำลองใหม่กว่า แล้วนึกว่าใบค้างจ่ายหาย ไม่มีปุ่มจ่ายต่อ
// ลำดับ: จ่ายต่อได้จริง > รอตรวจ/จ่ายแล้วรอส่งของ > จำลองที่ยังค้าง > ปิดแล้ว
// ในกลุ่มเดียวกันใหม่สุดก่อนเหมือนเดิม เลขออเดอร์ไม่เปลี่ยน
export function sortUserHistoryOrders(orders = []) {
  const rank = order => {
    const due = Number(order?.price || 0) - Number(order?.paidAmount || 0);
    const fromPaidSource = ['discord_test', 'discord_wallet', 'discord_xm']
      .includes(String(order?.source || ''));
    if (!order?.isTest && !fromPaidSource && due > 0.004
      && (order.status === 'pending_payment'
        || (order.status === 'paid' && order.paymentPlan === 'deposit_50' && order.depositPaid))) {
      return 0;
    }
    if (!order?.isTest && isActiveOrderForHistory(order)) return 1;
    if (order?.isTest && isActiveOrderForHistory(order)) return 2;
    return 3;
  };
  return [...(orders || [])].sort((a, b) =>
    rank(a) - rank(b)
    || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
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

function readTestOrderRows(db, capped, guildId = '', buyerId = '', activeOnly = false, query = '') {
  if (!db || typeof db.prepare !== 'function' || !tableExists(db, 'test_orders')) return [];
  const cleanGuild = String(guildId || '').trim();
  const cleanBuyer = String(buyerId || '').trim();
  let columns = [];
  try {
    columns = db.prepare('PRAGMA table_info(test_orders)').all().map(c => c.name);
  } catch { columns = []; }
  const has = column => columns.includes(column);
  const where = [];
  const params = [];
  // ตารางรุ่นเก่าคอลัมน์ไม่ครบ เดิมอ้างคอลัมน์ที่ไม่มีแล้วคำสั่งพังทั้งชุด
  // ใบเก่าเลยหายเงียบจากผลค้น ตอนนี้เช็กคอลัมน์ก่อนใช้ทุกจุด
  // ขอเฉพาะเซิร์ฟแต่ตารางไม่มีคอลัมน์เซิร์ฟ พิสูจน์เจ้าของใบไม่ได้
  // ต้องไม่โชว์ข้ามเซิร์ฟ ส่วนแอดมินรวมยังค้นเจอตามปกติ
  if (/^\d{15,22}$/.test(cleanGuild)) {
    if (!has('guild_id')) return [];
    where.push('guild_id = ?'); params.push(cleanGuild);
  }
  if (/^\d{15,22}$/.test(cleanBuyer)) {
    if (!has('buyer_id')) return [];
    where.push('buyer_id = ?'); params.push(cleanBuyer);
  }
  // มีคำค้นให้กรองในฐานตรง ๆ ก่อนตัดเพดาน เดิมดึงใบใหม่สุดตามเพดาน
  // แล้วค่อยกรองในหน่วยความจำ ใบจำลองเก่าที่มีใบใหม่กว่าเกินเพดาน
  // เลยค้นไม่เจอทั้งที่ใบยังอยู่ในฐาน
  const cleanQuery = normalizeOrderSearchQuery(query);
  const orderParams = [];
  let orderBy = has('created_at') ? 'created_at DESC, rowid DESC' : 'rowid DESC';
  if (cleanQuery) {
    const searchable = ['ref', 'item_title', 'buyer_id', 'guild_id', 'slip_note']
      .filter(has);
    if (searchable.length) {
      const like = `%${cleanQuery.replace(/[%_\\]/g, '')}%`;
      where.push(`(${searchable.map(column => `lower(COALESCE(${column}, '')) LIKE ?`).join(' OR ')})`);
      for (const _column of searchable) params.push(like);
    }
    // เลขตรงเป๊ะมาก่อนใบใหม่ที่เลขมีคำค้นปนอยู่ ไม่งั้นค้นเลขใบเก่า
    // แล้วยังโดนใบใหม่กว่าเกินเพดานดันตก ทั้งที่กรองในฐานแล้ว
    if (has('ref')) {
      orderBy = `(lower(ref) = ?) DESC, (lower(ref) LIKE ?) DESC, ${orderBy}`;
      orderParams.push(cleanQuery, `${cleanQuery.replace(/[%_\\]/g, '')}%`);
    }
  }
  // ใบจำลองที่ยังค้าง (รอสลิปจำลองหรือรอตัดสิน) ดึงครบไม่ตัดเพดาน
  // ไม่งั้นใบเก่าหายจากประวัติเมื่อมีใบจำลองปิดแล้วใหม่กว่าเกินเพดาน
  if (activeOnly && has('status')) {
    where.push("status IN ('awaiting_slip', 'slip_submitted')");
  }
  const rows = activeOnly
    ? db.prepare(
      `SELECT * FROM test_orders${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
       ORDER BY ${orderBy}`
    ).all(...params, ...orderParams)
    : db.prepare(
      `SELECT * FROM test_orders${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
       ORDER BY ${orderBy} LIMIT ?`
    ).all(...params, ...orderParams, capped);
  return rows.map(testOrderForAdminList).filter(Boolean);
}

// อ่านใบจำลองจากไฟล์ cat_cards.db ที่แผงโหมดจำลองเขียนจริง
// เปิดแบบอ่านอย่างเดียว ไม่สร้างไฟล์ใหม่ทิ้งไว้ถ้ายังไม่มี และไม่แตะข้อมูล
// ไฟล์หาย เสีย หรือถูกล็อกอยู่ คืนรายการว่างให้หน้าแอดมินโชว์ใบอื่นต่อ
export function readTestOrdersFromFile(dbPath, { limit = 200, guildId = '', query = '' } = {}) {
  const capped = Math.min(300, Math.max(1, Math.round(Number(limit) || 200)));
  const file = String(dbPath || '').trim();
  if (!file) return [];
  let db = null;
  try {
    if (!fs.existsSync(file)) return [];
    try {
      db = new DatabaseSync(file, { readOnly: true });
    } catch {
      // ไฟล์โหมด WAL ที่ตัวเขียนยังเปิดอยู่ เปิดอ่านอย่างเดียวอาจพัง
      // เพราะไม่มีไฟล์ดัชนีร่วมให้อ่าน เดิมคืนรายการว่าง ใบเก่าเลย
      // ค้นไม่เจอทั้งที่อยู่ในไฟล์ เปิดแบบปกติแทนเฉพาะไฟล์ที่มีอยู่แล้ว
      db = new DatabaseSync(file);
    }
    db.exec('PRAGMA busy_timeout = 2000;');
    return readTestOrderRows(db, capped, guildId, '', false, query);
  } catch {
    return [];
  } finally {
    try { db?.close(); } catch { /* ปิดไปแล้ว */ }
  }
}

// อ่านใบยศกระเป๋าเซิร์ฟทุกเซิร์ฟและใบจำลองให้แอดมิน
// ใบยศอยู่ในฐานเดียวกับเว็บ ส่วนใบจำลองอยู่ใน cat_cards.db คนละไฟล์
// ส่ง testDbPath มาด้วยเสมอ ไม่งั้นใบจำลองจะไม่โผล่ (ต้นเหตุเดิม)
// ตารางยังไม่มี (บอทยังไม่เคยสร้าง) คืนรายการว่าง ไม่ทำให้หน้าแอดมินพัง
export function readExtraAdminOrders(db, limit = 200, { testDbPath = '', testDbPaths = [], guildId = '', query = '' } = {}) {
  const capped = Math.min(300, Math.max(1, Math.round(Number(limit) || 200)));
  const walletOrders = [];
  const testOrders = [];
  const seenTestRefs = new Set();
  const pushTest = order => {
    if (!order?.ref || seenTestRefs.has(order.ref)) return;
    seenTestRefs.add(order.ref);
    testOrders.push(order);
  };
  if (db && typeof db.prepare === 'function') {
    try {
      if (tableExists(db, 'guild_role_orders')) {
        // คำค้นกรองในฐานก่อนตัดเพดานเหมือนใบจำลอง ใบเก่าเกินเพดานต้องเจอ
        const cleanQuery = normalizeOrderSearchQuery(query);
        if (cleanQuery) {
          const like = `%${cleanQuery.replace(/[%_\\]/g, '')}%`;
          walletOrders.push(...db.prepare(
            `SELECT * FROM guild_role_orders
             WHERE lower(ref) LIKE ? OR discord_user_id LIKE ? OR guild_id LIKE ?
             ORDER BY (lower(ref) = ?) DESC, created_at DESC, id DESC LIMIT ?`
          ).all(like, like, like, cleanQuery, capped).map(walletOrderForAdminList).filter(Boolean));
        } else {
          walletOrders.push(...db.prepare(
            'SELECT * FROM guild_role_orders ORDER BY created_at DESC, id DESC LIMIT ?'
          ).all(capped).map(walletOrderForAdminList).filter(Boolean));
        }
      }
    } catch { /* อ่านไม่ได้ให้หน้าแอดมินโชว์ใบเว็บต่อ */ }
    try {
      // ใบจำลองรุ่นเก่าอาจค้างในฐานเว็บ ถ้ามีก็หยิบมาด้วย เลขซ้ำเก็บใบเดียว
      readTestOrderRows(db, capped, guildId, '', false, query).forEach(pushTest);
    } catch { /* เหมือนด้านบน */ }
  }
  // ใบเก่าอาจอยู่ไฟล์โฟลเดอร์เดิมก่อนย้ายโฟลเดอร์ข้อมูล อ่านทุกไฟล์
  // ที่ผู้เรียกชี้มา เลขซ้ำเก็บใบจากไฟล์ปัจจุบันก่อน
  const testFiles = [...new Set([testDbPath, ...(testDbPaths || [])]
    .map(file => String(file || '').trim()).filter(Boolean))];
  for (const file of testFiles) {
    readTestOrdersFromFile(file, { limit: capped, guildId, query }).forEach(pushTest);
  }
  testOrders.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return { walletOrders, testOrders: testOrders.slice(0, capped) };
}

// ใบของบัญชีเดียวจากแหล่งนอกตารางเว็บ สำหรับประวัติออเดอร์ของลูกค้า
// เดิมประวัติอ่านแค่ web_orders ใบซื้อยศด้วยกระเป๋าเซิร์ฟใน Discord กับ
// ใบจำลองเลยไม่โผล่ ทั้งที่ลูกค้าเห็นเลขใบใน Discord อยู่แล้ว
// กรองด้วยรหัสบัญชีในคำสั่งฐานข้อมูลตรง ๆ ไม่ดึงใบของคนอื่นมาแล้วค่อยกรอง
// แหล่งไหนอ่านพลาดคืน partial: true ให้หน้าเว็บเตือนว่าโหลดไม่ครบ
// แทนการบอกว่าบัญชีนี้ไม่มีออเดอร์ทั้งที่ใบจริงอาจอยู่แหล่งที่อ่านพลาด
export function readUserExtraOrders(db, discordUserId, { testDbPath = '', testDbPaths = [], limit = 60 } = {}) {
  const cleanId = String(discordUserId || '').trim();
  const capped = Math.min(300, Math.max(1, Math.round(Number(limit) || 60)));
  const out = { walletOrders: [], testOrders: [], partial: false };
  if (!/^\d{15,22}$/.test(cleanId)) return out;
  const seenTestRefs = new Set();
  const pushTest = order => {
    if (!order?.ref || seenTestRefs.has(order.ref)) return;
    seenTestRefs.add(order.ref);
    out.testOrders.push(order);
  };
  if (db && typeof db.prepare === 'function') {
    try {
      if (tableExists(db, 'guild_role_orders')) {
        // ใบกระเป๋าเซิร์ฟที่หักเงินแล้วแต่ยังไม่มอบยศ (claimed) ดึงครบทุกใบ
        // ส่วนใบปิดแล้วเอาเฉพาะใหม่สุดตามเพดาน เลขซ้ำรวมกันทีหลัง
        const rows = [
          ...db.prepare(
            `SELECT * FROM guild_role_orders
             WHERE discord_user_id = ? AND status = 'claimed'
             ORDER BY created_at DESC, id DESC`
          ).all(cleanId),
          ...db.prepare(
            `SELECT * FROM guild_role_orders WHERE discord_user_id = ?
             ORDER BY created_at DESC, id DESC LIMIT ?`
          ).all(cleanId, capped)
        ];
        const seenWallet = new Set();
        for (const row of rows) {
          const shaped = walletOrderForAdminList(row);
          if (!shaped?.ref || seenWallet.has(shaped.ref)) continue;
          seenWallet.add(shaped.ref);
          out.walletOrders.push(shaped);
        }
      }
    } catch { out.partial = true; }
    try {
      readTestOrderRows(db, capped, '', cleanId, true).forEach(pushTest);
      readTestOrderRows(db, capped, '', cleanId).forEach(pushTest);
    } catch { out.partial = true; }
  }
  const testFiles = [...new Set([testDbPath, ...(testDbPaths || [])]
    .map(file => String(file || '').trim()).filter(Boolean))];
  for (const file of testFiles) {
    if (!fs.existsSync(file)) continue;
    let testDb = null;
    try {
      try {
        testDb = new DatabaseSync(file, { readOnly: true });
      } catch {
        testDb = new DatabaseSync(file);
      }
      testDb.exec('PRAGMA busy_timeout = 2000;');
      readTestOrderRows(testDb, capped, '', cleanId, true).forEach(pushTest);
      readTestOrderRows(testDb, capped, '', cleanId).forEach(pushTest);
    } catch {
      out.partial = true;
    } finally {
      try { testDb?.close(); } catch { /* ปิดไปแล้ว */ }
    }
  }
  out.testOrders.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  // ตัดเฉพาะใบจำลองปิดแล้วตามเพดาน ใบค้างอยู่ครบเสมอเหมือนใบจริง
  const activeTest = out.testOrders.filter(isActiveOrderForHistory);
  const closedTest = out.testOrders.filter(order => !isActiveOrderForHistory(order));
  const keepTest = new Set([...activeTest,
    ...closedTest.slice(0, Math.max(0, capped - activeTest.length))].map(order => order.ref));
  out.testOrders = out.testOrders.filter(order => keepTest.has(order.ref));
  return out;
}
