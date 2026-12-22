// proofStats.js — ตัวเลขพิสูจน์จากข้อมูลจริง + ราคาโปร่งใส (รอบหก ส่วน A)

import { listPlans } from './plans.js';
import { isSimulatedOrder } from './simulatedOrder.js';

function money(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(Math.max(0, n) * 100) / 100 : 0;
}

function toMs(now) {
  if (now instanceof Date) return now.getTime();
  if (typeof now === 'number' && Number.isFinite(now)) return now;
  const parsed = Date.parse(String(now || ''));
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

function isPaidOrder(order) {
  if (!order || order.refundedAt) return false;
  // ใบจำลองไม่ใช่ยอดขายที่จ่ายจริง ห้ามขึ้นตัวเลขสาธารณะ
  if (isSimulatedOrder(order)) return false;
  const status = String(order.status || '').trim().toLowerCase();
  return status === 'paid' || status === 'delivered';
}

function paidAmountOf(order) {
  // paidAmount คือเงินที่รับจริง (รวมกรณีมัดจำ/ผ่อนจ่าย) ใช้ก่อนเสมอเมื่อมีค่า
  if (order.paidAmount !== undefined && order.paidAmount !== null && Number(order.paidAmount) > 0) {
    return money(order.paidAmount);
  }
  // ออเดอร์เก่าที่ไม่มี paidAmount: ใช้ราคาสุทธิของออเดอร์
  return money(order.price);
}

function ratingOf(review) {
  const rating = Number(review?.rating);
  return Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null;
}

function isSellableProduct(product) {
  if (!product) return false;
  if (product.unlimited) return true;
  if (Number.isFinite(Number(product.availableCount))) return Number(product.availableCount) > 0;
  if (Array.isArray(product.items)) return product.items.length > 0;
  if (Number.isFinite(Number(product.stock))) return Number(product.stock) > 0;
  return false;
}

function stat(key, labelTh, value, display) {
  const show = value !== null && Number(value) > 0;
  return { key, labelTh, value, display: show ? display : null, show };
}

/**
 * ราคาโปร่งใสจากแคตตาล็อกแพ็กจริง (ค่าเริ่มต้น lib/plans.js)
 * ระบุชัด: Free ไม่ใช้บัตร / Pro-Studio ซื้อเป็นครั้ง ๆ ต่อ 30 วัน /
 * ไม่มีค่าธรรมเนียมแอบแฝงจาก meovvverse ราคาที่เห็นคือยอดที่จ่ายสำหรับแพ็ก
 */
export function transparentPricing(plans) {
  const catalog = Array.isArray(plans) && plans.length ? plans : listPlans();
  return catalog.map(plan => {
    const priceThb = money(plan.priceThb ?? plan.price);
    const durationDays = Math.max(0, Math.floor(Number(plan.durationDays) || 0));
    const isFree = priceThb <= 0;
    return {
      id: String(plan.id || ''),
      name: String(plan.name || ''),
      nameTh: String(plan.nameTh || plan.name || ''),
      priceThb,
      durationDays,
      billingTh: isFree
        ? 'ฟรีตลอด ไม่ต้องใช้บัตรเครดิต/เดบิต'
        : `฿${priceThb.toLocaleString('en-US')} ต่อ ${durationDays} วัน ซื้อเป็นครั้ง ๆ ไม่หักเงินอัตโนมัติ`,
      requiresCard: false,
      autoRenew: false,
      hiddenFees: false,
      hiddenFeesTh: 'ไม่มีค่าธรรมเนียมแอบแฝงจาก meovvverse — ราคาที่เห็นคือยอดที่จ่ายสำหรับแพ็กนี้',
      description: String(plan.description || '')
    };
  });
}

/**
 * ตัวเลขพิสูจน์จากข้อมูลจริง (pure)
 * input: { orders, guildCount, shopCount, reviews, products, plans, now }
 * - orders: store.readWebOrders() / แถว web_orders ที่ map แล้ว
 * - guildCount: จำนวนเซิร์ฟเวอร์ที่ตั้งค่าแล้ว (guild_settings)
 * - shopCount: จำนวนร้านสาธารณะ (shop_profiles ที่ public)
 * - reviews: รีวิวจริง (store_reviews / listPublicReviews)
 * - products: store.listPublicStock()
 * คืน { stats, headline, pricing, disclaimerTh, generatedAt }
 * headline มีเฉพาะตัวเลขที่ show=true เท่านั้น (ศูนย์/null ถูกซ่อน)
 */
export function buildProofStats({
  orders = [],
  guildCount = 0,
  shopCount = 0,
  reviews = [],
  products = [],
  plans,
  now
} = {}) {
  const nowMs = toMs(now);
  const paidOrders = (Array.isArray(orders) ? orders : []).filter(isPaidOrder);
  const paidOrderCount = paidOrders.length;
  const grossSalesThb = money(paidOrders.reduce((sum, order) => sum + paidAmountOf(order), 0));

  const ratings = (Array.isArray(reviews) ? reviews : [])
    .filter(r => !r?.status || String(r.status).toLowerCase() === 'visible')
    .map(ratingOf)
    .filter(r => r !== null);
  const reviewCount = ratings.length;
  const averageRating = reviewCount
    ? Math.round((ratings.reduce((sum, r) => sum + r, 0) / reviewCount) * 10) / 10
    : null;

  const configuredGuildCount = Math.max(0, Math.floor(Number(guildCount) || 0));
  const publicShopCount = Math.max(0, Math.floor(Number(shopCount) || 0));
  const sellableProductCount = (Array.isArray(products) ? products : []).filter(isSellableProduct).length;

  const stats = {
    paidOrderCount: stat('paidOrderCount', 'ออเดอร์ที่จ่ายสำเร็จ', paidOrderCount, `${paidOrderCount.toLocaleString('en-US')} ออเดอร์`),
    grossSalesThb: stat('grossSalesThb', 'ยอดขายที่จ่ายจริง', grossSalesThb, `฿${grossSalesThb.toLocaleString('en-US')}`),
    averageRating: stat(
      'averageRating',
      'คะแนนรีวิวเฉลี่ยจากผู้ซื้อจริง',
      averageRating,
      averageRating === null ? null : `${averageRating}/5 จาก ${reviewCount.toLocaleString('en-US')} รีวิว`
    ),
    reviewCount: stat('reviewCount', 'รีวิวจากผู้ซื้อจริง', reviewCount, `${reviewCount.toLocaleString('en-US')} รีวิว`),
    configuredGuildCount: stat('configuredGuildCount', 'เซิร์ฟเวอร์ที่ตั้งค่าแล้ว', configuredGuildCount, `${configuredGuildCount.toLocaleString('en-US')} เซิร์ฟเวอร์`),
    publicShopCount: stat('publicShopCount', 'ร้านสาธารณะ', publicShopCount, `${publicShopCount.toLocaleString('en-US')} ร้าน`),
    sellableProductCount: stat('sellableProductCount', 'สินค้าพร้อมขาย', sellableProductCount, `${sellableProductCount.toLocaleString('en-US')} รายการ`)
  };

  return {
    stats,
    // headline โชว์เฉพาะตัวเลขจริงที่มากกว่า 0 — ว่างได้ถ้ายังไม่มีผลงาน ไม่แต่งตัวเลขเติม
    headline: Object.values(stats).filter(s => s.show),
    pricing: transparentPricing(plans),
    disclaimerTh:
      'ตัวเลขทั้งหมดมาจากข้อมูลจริงของระบบ ณ เวลาที่แสดง นับเฉพาะออเดอร์ที่จ่ายสำเร็จและไม่ถูกคืนเงิน ' +
      'คะแนนรีวิวเฉลี่ยจากรีวิวผู้ซื้อจริงทั้งหมด ตัวเลขที่เป็นศูนย์จะไม่ถูกแสดงเป็นผลงาน',
    generatedAt: new Date(nowMs).toISOString()
  };
}

// ---------- อ่านจาก db จริง (กันตาราง/คอลัมน์ไม่มีแล้วพัง) ----------

function tableExists(db, table) {
  try {
    const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
    return Boolean(row);
  } catch {
    return false;
  }
}

function tableColumns(db, table) {
  try {
    return db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  } catch {
    return [];
  }
}

function countRows(db, sql) {
  try {
    const row = db.prepare(sql).get();
    return Math.max(0, Math.floor(Number(row?.cnt) || 0));
  } catch {
    return 0;
  }
}

/**
 * เก็บตัวเลขพิสูจน์จาก db จริงของแอป
 * ใช้ตาราง guild_settings / store_reviews / stock_products / shop_profiles / web_orders
 * ตารางไหนยังไม่มีให้ข้าม (ค่า 0 และ sources เป็น null) ไม่ throw
 * options.orders: ถ้า parent มี store.readWebOrders() อยู่แล้ว ส่งเข้ามาใช้แทนการอ่าน web_orders เอง
 * คืนผลแบบ buildProofStats + sources บอกว่าแต่ละตัวเลขมาจากตารางไหน
 */
export function collectProofStats(db, { orders, plans, nowMs = Date.now() } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('collectProofStats ต้องได้รับ db (node:sqlite)');
  const sources = {
    orders: null,
    guilds: null,
    shops: null,
    reviews: null,
    products: null
  };

  let orderList = Array.isArray(orders) ? orders : null;
  if (orderList) {
    sources.orders = 'provided';
  } else if (tableExists(db, 'web_orders')) {
    const cols = tableColumns(db, 'web_orders');
    const refundedSelect = cols.includes('refunded_at') ? 'refunded_at' : "'' AS refunded_at";
    const testSelect = cols.includes('is_test') ? 'is_test' : '0 AS is_test';
    const reasonSelect = cols.includes('test_reason') ? 'test_reason' : "'' AS test_reason";
    const methodSelect = cols.includes('payment_method') ? 'payment_method' : "'' AS payment_method";
    const refSelect = cols.includes('ref') ? 'ref' : "'' AS ref";
    const slipSelect = cols.includes('slip_ref') ? 'slip_ref' : "'' AS slip_ref";
    const couponSelect = cols.includes('coupon_code') ? 'coupon_code' : "'' AS coupon_code";
    const voucherSelect = cols.includes('voucher_codes_json') ? 'voucher_codes_json' : "'[]' AS voucher_codes_json";
    try {
      orderList = db
        .prepare(`SELECT ${refSelect}, status, price, paid_amount, ${refundedSelect}, ${testSelect}, ${reasonSelect}, ${methodSelect}, ${slipSelect}, ${couponSelect}, ${voucherSelect} FROM web_orders`)
        .all()
        .map(row => ({
          ref: row.ref || '',
          slipRef: row.slip_ref || '',
          couponCode: row.coupon_code || '',
          voucher_codes_json: row.voucher_codes_json || '[]',
          status: row.status,
          price: Number(row.price) || 0,
          paidAmount: Number(row.paid_amount) || 0,
          refundedAt: row.refunded_at || '',
          isTest: Number(row.is_test) === 1,
          testReason: row.test_reason || '',
          paymentMethod: row.payment_method || ''
        }));
      sources.orders = 'web_orders';
    } catch {
      orderList = [];
    }
  } else {
    orderList = [];
  }

  let guildCount = 0;
  if (tableExists(db, 'guild_settings')) {
    guildCount = countRows(db, 'SELECT COUNT(*) AS cnt FROM guild_settings');
    sources.guilds = 'guild_settings';
  }

  let shopCount = 0;
  if (tableExists(db, 'shop_profiles')) {
    const cols = tableColumns(db, 'shop_profiles');
    shopCount = cols.includes('is_public')
      ? countRows(db, 'SELECT COUNT(*) AS cnt FROM shop_profiles WHERE is_public = 1')
      : countRows(db, 'SELECT COUNT(*) AS cnt FROM shop_profiles');
    sources.shops = 'shop_profiles';
  }

  let reviews = [];
  if (tableExists(db, 'store_reviews')) {
    const cols = tableColumns(db, 'store_reviews');
    try {
      const rows = cols.includes('status')
        ? db.prepare("SELECT rating FROM store_reviews WHERE status = 'visible'").all()
        : db.prepare('SELECT rating FROM store_reviews').all();
      reviews = rows.map(row => ({ rating: Number(row.rating) }));
      sources.reviews = 'store_reviews';
    } catch {
      reviews = [];
    }
  }

  let products = [];
  if (tableExists(db, 'stock_products')) {
    try {
      // อ่านเฉพาะข้อมูลนับสต็อก ไม่ดึงคีย์สต็อกออกไปไหน (items_json ใช้แค่นับจำนวน)
      const rows = db.prepare('SELECT id, unlimited, items_json FROM stock_products').all();
      // ของที่ออเดอร์รอจ่ายจองไว้ไม่นับเป็นพร้อมขาย
      const held = new Map();
      if (tableExists(db, 'stock_reservations')) {
        for (const r of db.prepare(
          "SELECT product_id, COALESCE(SUM(qty), 0) AS qty FROM stock_reservations WHERE status = 'reserved' GROUP BY product_id"
        ).all()) held.set(r.product_id, Number(r.qty || 0));
      }
      products = rows.map(row => {
        let itemCount = 0;
        try {
          const parsed = JSON.parse(row.items_json || '[]');
          itemCount = Array.isArray(parsed) ? parsed.length : 0;
        } catch {}
        return {
          unlimited: Number(row.unlimited) === 1,
          availableCount: Math.max(0, itemCount - (held.get(row.id) || 0))
        };
      });
      sources.products = 'stock_products';
    } catch {
      products = [];
    }
  }

  return {
    ...buildProofStats({
      orders: orderList,
      guildCount,
      shopCount,
      reviews,
      products,
      plans,
      now: nowMs
    }),
    sources
  };
}
