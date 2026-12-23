import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'crypto';
import { listGifAssets } from './assets.js';
import { productImageUrl, legacyFreeImageUrl } from './freeImages.js';
import { createAppDatabase } from './db.js';
import { computeCouponDiscount, isTestCoupon, normalizeCouponCode, validateCouponInput } from './coupons.js';

import { verifyThaiSlipQr, checkSlipReceiver, buildSimulatedSlipRef, isSimulatedSlipRef, SIMULATED_SLIP_BANK_LABEL } from './payments.js';
import { computeLoyaltyDiscount, computeLoyaltyProfile } from './loyalty.js';
import { computeFlashSalePrice, computeServiceDepositAmount } from './minigame.js';
import { computeBundleDiscount } from './bundle.js';
import { createStoreExtensions } from './storeExtensions.js';
import { isGuildReceiverPhone, PAYOUT_NOT_CONFIGURED_CODE } from './paymentTarget.js';
import { mergeGuildAdminOrders, readWalletRoleOrders } from './guildOrderReconcile.js';
import guildSettingsMergePkg from './guildSettingsMerge.cjs';
import walletLedgerPkg from './walletLedger.cjs';
import guildWalletLedgerPkg from './guildWalletLedger.cjs';
import walletBridgePkg from './walletBridge.cjs';
import orderRefPkg from './orderRef.cjs';
import { mergeAdminOrders, readExtraAdminOrders, readUserExtraOrders, sortUserHistoryOrders, testOrderForAdminList, xmOrderForAdminList } from './adminOrderMerge.js';
import { createTestModeStore } from './testMode.js';
import { hasSimulatedLabel, isSimulatedOrder } from './simulatedOrder.js';
import { normalizeOrderSearchQuery } from './orderSearchQuery.js';
import { assessDataPersistence } from './dataPersistence.js';
import {
  collectWalletSnapshot,
  restoreOrdersAndWallets,
  sanitizeBackupSnapshot,
  summarizeBackupSnapshot
} from './backupRestore.js';
import {
  claimSimulatedDmNotice as claimSimulatedDmNoticeInFile,
  releaseSimulatedDmNotice as releaseSimulatedDmNoticeInFile
} from './simulatedDmNotice.js';

const { newOrderRef, topupRefForCode, paymentDeadlineAt: orderPaymentDeadlineAt, ORDER_PAYMENT_TTL_MS } = orderRefPkg;

// สินค้าที่สิทธิ์ผูกกับเซิร์ฟเวอร์: ไม่รู้รหัสเซิร์ฟ = จ่ายแล้วเปิดโควตา/แพ็กไม่ได้
// ต้องบังคับระบุตั้งแต่สร้างออเดอร์ ห้ามปล่อยจ่ายแล้วค่อยค้างเงียบเป็น delivered
export const GUILD_ENTITLEMENT_PRODUCT_IDS = Object.freeze([
  'ai_starter_50k', 'ai_pro_250k', 'ai_ultra_1m', 'plan_pro_30d', 'plan_studio_30d'
]);
// ชุดใหญ่มีงานจัดเซิร์ฟ+การ์ดอยู่ในตัว แม้หมวดสินค้าจะเป็น ai ก็ต้องเข้าคิวงานบริการ
const SERVICE_PRODUCT_IDS = new Set(['studio_card_set', 'server_pro_bundle', 'ai_ultra_1m']);

const { createWalletLedger, toSatang } = walletLedgerPkg;
const { createGuildWalletLedger } = guildWalletLedgerPkg;
const { createWalletBridge } = walletBridgePkg;
import { planInfoForOrder, planProductCatalog, summarizeUserPlan } from './plans.js';
import {
  bangkokDateKey,
  canDeliverOrder,
  generateStockKeys,
  slipDecisionBlockReason,
  testSlipDecisionBlockReason,
  resolveMaskedStockItems
} from './adminSafety.js';

const DEFAULT_STOCK = [...planProductCatalog(),
  {
    id: 'nitro_promo_pack',
    title: 'ชุดโค้ดตกแต่งและเซ็ตโปรโมชันร้าน',
    category: 'digital',
    price: 39,
    badge: 'Digital Stock',
    description: 'จ่ายแล้วส่งโค้ดให้เลย • แถมคูปองต้อนรับกับคู่มือจัดหน้าร้าน • เหมาะกับเซิร์ฟเปิดใหม่ (โควตา AI ฟรี 5,000 โทเคน/เดือน)',
    image: productImageUrl('nitro_promo_pack'),
    roleId: '',
    unlimited: false,
    items: [],
    seedKeyCount: 3
  },
  {
    id: 'studio_card_set',
    title: 'เซ็ตการ์ดประกาศ 6 ห้อง พร้อมแบนเนอร์ร้าน 1200×400',
    category: 'service',
    price: 69,
    badge: 'Studio Set',
    description: 'ออกแบบการ์ด Embed ครบ 6 ห้อง + แบนเนอร์ 1200×400 + ปุ่มลิงก์สวยหรู • ส่งเข้า Webhook ให้พร้อมแก้ได้ 1 รอบ',
    image: productImageUrl('studio_card_set'),
    roleId: '',
    unlimited: true,
    items: []
  },
  {
    id: 'server_pro_bundle',
    title: 'จัดเซิร์ฟเวอร์ Pro + กันป่วน 5 ชั้น + บอท /meovv',
    category: 'service',
    price: 99,
    badge: 'Service',
    description: 'จัดหมวด-ห้อง-ยศสีอัตโนมัติ + Anti-Spam/Anti-Raid + Audit Log + Ticket + Safe Undo/Archive (แก้หรือซ่อนเก็บย้อนหลังได้)',
    image: productImageUrl('server_pro_bundle'),
    roleId: '',
    unlimited: true,
    items: []
  },
  {
    id: 'ai_starter_50k',
    title: 'แพ็ก AI ประจำเซิร์ฟ Starter (50,000 โทเคน/เดือน)',
    category: 'ai',
    price: 79,
    badge: 'AI Starter',
    description: 'เปิดใช้คำสั่ง /ai บน Discord ของเซิร์ฟ • โควตา 50,000 โทเคน/เดือน • สูงสุด 600 โทเคน/คำตอบ • รีเซ็ตอัตโนมัติทุก 30 วัน (ใส่รหัสเซิร์ฟในหมายเหตุ)',
    image: productImageUrl('ai_starter_50k'),
    roleId: '',
    unlimited: true,
    items: []
  },
  {
    id: 'ai_pro_250k',
    title: 'แพ็ก AI ประจำเซิร์ฟ Pro (250,000 โทเคน/เดือน)',
    category: 'ai',
    price: 199,
    badge: 'AI Pro',
    description: 'ใช้ได้ 250,000 โทเคนต่อเดือน • ตอบครั้งละไม่เกิน 900 โทเคน • ใช้ตอบลูกค้าและวางโครงห้อง (ใส่รหัสเซิร์ฟในหมายเหตุ)',
    image: productImageUrl('ai_pro_250k'),
    roleId: '',
    unlimited: true,
    items: []
  },
  {
    id: 'ai_ultra_1m',
    title: 'ชุดใหญ่: จัดเซิร์ฟ + การ์ดประกาศ + AI 1 ล้านโทเคน',
    category: 'ai',
    price: 499,
    badge: 'ชุดใหญ่สุด',
    description: 'ได้จัดเซิร์ฟแบบ Pro การ์ดประกาศ 6 ห้อง แบนเนอร์ขนาด 1200×400 ระบบกันป่วน และโควตา AI 1,000,000 โทเคนต่อเดือน ตอบครั้งละไม่เกิน 1,200 โทเคน ใช้ได้ 30 วัน',
    image: productImageUrl('ai_ultra_1m'),
    roleId: '',
    unlimited: true,
    items: []
  }
];

// ---------- ออเดอร์จำลอง ----------
// ออเดอร์ที่จ่ายด้วยเครดิตติดป้าย TEST หรือสร้างในโหมดจำลองของเซิร์ฟเวอร์
// ต้องไม่นับเป็นยอดขาย/ยอดซื้อสะสม/สถิติจริง แอดมินแยกดูได้จากธง isTest
// ป้ายจำลองนับเฉพาะคำว่า TEST เป็นคำแยก หรือคำว่าจำลองในป้ายเครดิต/รหัสจ่าย
// คำเรียกเดิมยังต้องจับได้ รายการเก่าที่บันทึกไว้ก่อนเปลี่ยนคำจะได้แยกยอดถูก
// ไม่เดาจากชื่อสินค้าหรือหมายเหตุลูกค้า เพื่อไม่ให้ออเดอร์จริงถูกตัดยอดทิ้งเงียบ ๆ
export const hasTestLabel = hasSimulatedLabel;

/** ออเดอร์นี้เป็นออเดอร์จำลองไหม ใช้ตัวตัดสินกลางตัวเดียวทุกทางรวมยอด */
export const isTestOrder = isSimulatedOrder;

// ออเดอร์รอจ่ายจองสต็อก/คูปองไว้ได้เท่านี้ เกินแล้วถือว่าหมดอายุ คืนของ/สิทธิ์
// ออเดอร์ที่จ่ายบางส่วนหรือส่งสลิปให้ตรวจแล้วไม่ถูกกวาด (เงินเริ่มเดินแล้ว)
export const ORDER_RESERVATION_TTL_MS = ORDER_PAYMENT_TTL_MS;
// ออเดอร์จำลองค้าง (รวมส่งสลิปจำลองรอตัดสิน) หมดอายุเร็วกว่าออเดอร์จริง
// เพราะไม่มีเงินจริงค้างอยู่ กวาดแล้วคืนสต็อก/สิทธิ์คูปองที่จองไว้ทันที
export const TEST_ORDER_TTL_MS = 2 * 60 * 60 * 1000;

// dataDir ชี้แยกได้สำหรับสายที่ต้องใช้โฟลเดอร์ข้อมูลเดียวกับตัวอื่นเป๊ะ ๆ
// (แผงโหมดจำลอง/ร้านในแชท/แผงขายยศต้องเห็นค่าตั้งค่าเซิร์ฟเวอร์ชุดเดียวกัน)
// ไม่ส่งมาใช้ botDir/XM_DATA เดิม ส่วน config.json ยังอยู่ใต้ botDir เหมือนเดิม
export function createStoreManager(rootDir, botDir, options = {}) {
  const botConfigPath = path.join(botDir, 'config.json');
  // เส้นทางสัมพัทธ์ยึดรากโปรเจกต์ ไม่ยึดโฟลเดอร์ทำงานของโปรเซส
  // เว็บกับบอททำงานคนละโฟลเดอร์กัน ถ้าตีความตามโฟลเดอร์ทำงาน
  // สองฝั่งจะเปิดฐานร้านคนละไฟล์กันเงียบ ๆ
  const dataDir = options.dataDir
    ? (path.isAbsolute(String(options.dataDir))
      ? path.resolve(String(options.dataDir))
      : path.resolve(rootDir, String(options.dataDir)))
    : path.join(botDir, 'XM_DATA');
  const stockPath = path.join(dataDir, 'stock.json');
  const webOrdersPath = path.join(dataDir, 'web_orders.json');
  const blueprintPath = path.join(dataDir, 'blueprint.json');
  const guildSettingsPath = path.join(dataDir, 'guild_settings.json');
  // ตัวจำผลกู้รายการยศจากออเดอร์เดิม ประกาศไว้ต้นทางเพราะตอนเปิดร้าน
  // มีการอ่านค่าตั้งค่าเซิร์ฟเวอร์ทันที ตัวกู้ต้องพร้อมใช้ตั้งแต่รอบแรก
  const roleShopEvidenceMiss = new Map();
  const roleShopRecovering = new Set();

  fs.mkdirSync(dataDir, { recursive: true });
  // จับไว้ก่อนเปิดฐานว่าไฟล์ฐานเดิมมีอยู่ไหม เผยแพร่เครื่องใหม่แล้ว
  // โฟลเดอร์ข้อมูลไม่ตามมา ฐานว่างจะถูกสร้างเงียบ ๆ หลังบ้านเห็นศูนย์
  // ตัวรายงานสุขภาพข้อมูลใช้ค่านี้แยกฐานใหม่จากฐานเดิมที่มีข้อมูลจริง
  const dbExistedBefore = fs.existsSync(path.join(dataDir, 'meovv.db'));
  const { db } = createAppDatabase(dataDir);

  // กระเป๋าเงินร้านหลัก: SQLite เป็นเจ้าของยอด balance.json เป็นสำเนาอ่านอย่างเดียว
  // ย้ายยอดครั้งแรกตอนเปิดร้าน ถ้าไฟล์เดิมเสียให้เว็บยังเปิดได้ แต่รายการเงินจะหยุด
  // จนกว่าแอดมินแก้ไฟล์ (migrateFromJsonIfNeeded ถูกเรียกซ้ำทุกครั้งที่แตะเงิน)
  const wallet = createWalletLedger({ db, dataDir });
  try { wallet.migrateFromJsonIfNeeded(); } catch {}

  // กระเป๋าเซิร์ฟอยู่ฐานเดียวกัน ใช้จ่ายออเดอร์ยศบนเว็บและโอนข้ามจากกระเป๋าเว็บ
  // ไม่ต้องรอเจ้าของเซิร์ฟตั้งเบอร์รับเงิน เบอร์ใช้รับซองกับสลิปเท่านั้น
  const guildWallet = createGuildWalletLedger({ db, dataDir });
  try { guildWallet.migrateFromJsonIfNeeded(); } catch {}
  const walletBridge = createWalletBridge({ db, dataDir });

  // คีย์กันสร้างออเดอร์ซ้ำจาก retry/กดซ้ำ เก็บเฉพาะแฮชของคีย์และลายนิ้วมือคำขอ
  db.exec(`
    CREATE TABLE IF NOT EXISTS order_creation_keys (
      key_hash TEXT PRIMARY KEY,
      order_ref TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // คีย์ต้องสุ่มยาวพอเดาไม่ได้ (ฝั่งลูกค้าสร้างต่อการกดสั่งซื้อหนึ่งครั้ง)
  // ทางเว็บ/ร้านยศบังคับส่งคีย์ที่ชั้น HTTP ส่วนทางใน Discord ที่ยืนยันตัวผู้ซื้อ
  // จาก interaction จริงแต่ไม่มีคีย์ ใช้ตัวกันซ้ำระยะสั้นด้านล่างแทน
  // ส่งคีย์มาแต่รูปแบบผิด = ปฏิเสธ ไม่เงียบสร้างซ้ำ
  function normalizeOrderIdempotencyKey(raw) {
    const key = String(raw || '').trim();
    if (!key) return '';
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(key)) {
      const err = new Error('รหัสกันสร้างออเดอร์ซ้ำไม่ถูก ลองสั่งซื้อใหม่หน่อย');
      err.code = 'IDEMPOTENCY_KEY_INVALID';
      throw err;
    }
    return key;
  }

  const sha256Hex = value => crypto.createHash('sha256').update(String(value)).digest('hex');

  // ใช้ในธุรกรรมสร้างออเดอร์เดียวกัน: คีย์เดิม+คำขอเดิมคืนออเดอร์เดิม
  // คีย์เดิมแต่คำขอต่างคือชนกัน ต้องแจ้ง ไม่สร้างใบใหม่เงียบ ๆ
  function findIdempotentOrder(scope, key, fingerprint) {
    if (!key) return null;
    const keyHash = sha256Hex(`${scope}:${key}`);
    const row = db.prepare('SELECT order_ref, fingerprint FROM order_creation_keys WHERE key_hash = ?').get(keyHash);
    if (!row) return null;
    if (row.fingerprint !== fingerprint) {
      const err = new Error('รหัสกันสร้างออเดอร์ซ้ำนี้เคยใช้กับออเดอร์อื่นแล้ว เริ่มสั่งซื้อใหม่หน่อย');
      err.code = 'IDEMPOTENCY_CONFLICT';
      throw err;
    }
    const order = getOrderRaw(row.order_ref);
    if (!order) {
      const err = new Error('ไม่เจอออเดอร์เดิมของรหัสกันสร้างซ้ำนี้ ทักแอดมินพร้อมเวลาที่สั่งซื้อหน่อย');
      err.code = 'IDEMPOTENCY_CONFLICT';
      throw err;
    }
    // ออเดอร์เดิมถูกยกเลิก/หมดอายุไปแล้ว สั่งใหม่ด้วยคีย์เดิมต้องได้ใบใหม่
    // ไม่คืนใบที่ยกเลิกแล้วให้ลูกค้าเอาไปจ่ายต่อไม่ได้
    if (order.status === 'cancelled') {
      db.prepare('DELETE FROM order_creation_keys WHERE key_hash = ?').run(keyHash);
      return null;
    }
    return { ...order, duplicate: true };
  }

  function saveIdempotentOrder(scope, key, fingerprint, orderRef) {
    if (!key) return;
    db.prepare('INSERT INTO order_creation_keys (key_hash, order_ref, fingerprint, created_at) VALUES (?, ?, ?, ?)')
      .run(sha256Hex(`${scope}:${key}`), orderRef, fingerprint, new Date().toISOString());
  }

  // ตัวกันซ้ำสำรองสำหรับผู้ซื้อที่ยืนยันตัวแล้ว
  // ปิดหน้าต่างแล้วสั่งสินค้าเดิมซ้ำขณะใบเดิมยังรอจ่าย = คืนใบเดิมเสมอ
  // ใบเดิมจ่ายแล้ว/ยกเลิกแล้ว/หมดอายุแล้ว ถึงซื้อรอบใหม่ได้
  // ใช้เฉพาะผู้ซื้อที่ยืนยันตัวแล้วเท่านั้น แขกที่พิมพ์รหัสคนอื่นเองใช้ทางนี้ไม่ได้
  // เพราะใบที่คืนไปมีรหัสลับใบเสร็จของเจ้าของใบติดไปด้วย
  const implicitKeyHash = (scope, fingerprint) => sha256Hex(`implicit:${scope}:${fingerprint}`);

  function findImplicitDuplicateOrder(scope, fingerprint, guildId = '') {
    const keyHash = implicitKeyHash(scope, fingerprint);
    const row = db.prepare('SELECT order_ref, created_at FROM order_creation_keys WHERE key_hash = ?').get(keyHash);
    if (!row) return null;
    const order = getOrderRaw(row.order_ref);
    if (!order || !['pending_payment', 'pending_review'].includes(order.status)) {
      db.prepare('DELETE FROM order_creation_keys WHERE key_hash = ?').run(keyHash);
      return null;
    }
    // สินค้าเดิมแต่เลือกเซิร์ฟปลายทางต่างจากใบเดิม คือออเดอร์คนละใบ
    // ห้ามคืนใบเดิมที่สิทธิ์จะลงผิดเซิร์ฟ ใบใหม่จะทับตัวชี้กันซ้ำเองตอนบันทึก
    const wantedGuild = /^\d{15,22}$/.test(String(guildId || '').trim()) ? String(guildId).trim() : '';
    if (wantedGuild && String(order.guildId || '').trim() !== wantedGuild) return null;
    return { ...order, duplicate: true };
  }

  function saveImplicitOrder(scope, fingerprint, orderRef) {
    db.prepare(`INSERT INTO order_creation_keys (key_hash, order_ref, fingerprint, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(key_hash) DO UPDATE SET order_ref = excluded.order_ref,
        fingerprint = excluded.fingerprint, created_at = excluded.created_at`)
      .run(implicitKeyHash(scope, fingerprint), orderRef, fingerprint, new Date().toISOString());
  }

  function writeAtomic(targetPath, data) {
    // เว็บกับบอทเขียนไฟล์สำเนาชุดเดียวกันจากคนละโปรเซส ชื่อไฟล์ชั่วคราว
    // ต้องไม่ซ้ำ ไม่งั้นเขียนชนกันจนไฟล์สำเนาเสีย ทุกแผงอ่านเป็นค่าว่าง
    const tmp = `${targetPath}.${process.pid}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, targetPath);
  }

  /* --- Initial JSON -> SQLite Migration --- */
  function migrateJsonToSqlite() {
    const stockCount = db.prepare('SELECT COUNT(*) AS cnt FROM stock_products').get()?.cnt || 0;
    if (stockCount === 0) {
      let seed = DEFAULT_STOCK;
      try {
        if (fs.existsSync(stockPath)) {
          const parsed = JSON.parse(fs.readFileSync(stockPath, 'utf8'));
          if (Array.isArray(parsed) && parsed.length) seed = parsed;
        }
      } catch {}
      const ins = db.prepare(`
        INSERT OR REPLACE INTO stock_products
          (id, title, category, price, badge, description, image, role_id, unlimited, items_json, sort_order, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const now = new Date().toISOString();
      // คีย์สต็อกตั้งต้นสุ่มด้วย crypto ตอนสร้างครั้งแรก ไม่ใช้เลขเรียงคาดเดาได้
      seed = seed.map(p => ({
        ...p,
        items: Array.isArray(p.items) && p.items.length
          ? p.items
          : (Number(p.seedKeyCount) > 0 ? generateStockKeys(Number(p.seedKeyCount)) : [])
      }));
      seed.forEach((p, idx) => {
        ins.run(
          String(p.id),
          String(p.title || 'สินค้า'),
          String(p.category || 'digital'),
          Number(p.price) || 0,
          String(p.badge || 'Stock'),
          String(p.description || ''),
          String(p.image || ''),
          String(p.roleId || ''),
          p.unlimited ? 1 : 0,
          JSON.stringify(Array.isArray(p.items) ? p.items : []),
          idx,
          now
        );
      });
      writeAtomic(stockPath, stockSnapshotOf(seed));
    }

    db.prepare('DELETE FROM stock_products WHERE id = ?').run('vip_role_30d');
    // รูปสินค้าตั้งต้นรุ่นเก่าเป็นไฟล์วาดเองหรือลิงก์ที่ไม่ได้บันทึกสิทธิ์
    // ย้ายเฉพาะสินค้าตั้งต้นที่ยังชี้รูปเดิม ไม่แตะรูปที่เจ้าของร้านอัปโหลดเอง
    const updImg = db.prepare(`UPDATE stock_products SET image = ?, updated_at = ?
      WHERE id = ? AND (image LIKE '/banner/%' OR image LIKE '/cards/luma/%'
        OR image LIKE '/brand/%' OR image LIKE '/file_%.gif'
        OR image LIKE 'https://images.unsplash.com/%' OR image = '')`);
    const nowIso = new Date().toISOString();
    let imgChanged = false;
    for (const product of DEFAULT_STOCK) {
      const res = updImg.run(productImageUrl(product.id), nowIso, product.id);
      if (res.changes > 0) imgChanged = true;
    }
    const studioSetRow = db.prepare('SELECT id FROM stock_products WHERE id = ?').get('studio_card_set');
    if (!studioSetRow) {
      const s = DEFAULT_STOCK.find(x => x.id === 'studio_card_set');
      if (s) {
        db.prepare(`
          INSERT OR IGNORE INTO stock_products
            (id, title, category, price, badge, description, image, role_id, unlimited, items_json, sort_order, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(s.id, s.title, s.category, s.price, s.badge, s.description, s.image, s.roleId, 1, '[]', 1, nowIso);
        imgChanged = true;
      }
    }
    const insMissing = db.prepare(`
      INSERT OR IGNORE INTO stock_products
        (id, title, category, price, badge, description, image, role_id, unlimited, items_json, sort_order, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    DEFAULT_STOCK.forEach((p, idx) => {
      if (['ai_starter_50k', 'ai_pro_250k', 'ai_ultra_1m', 'plan_pro_30d', 'plan_studio_30d'].includes(p.id)) {
        const r = insMissing.run(p.id, p.title, p.category, p.price, p.badge, p.description, p.image, p.roleId, p.unlimited ? 1 : 0, JSON.stringify(p.items || []), idx, nowIso);
        if (r.changes > 0) imgChanged = true;
      }
    });
    const upgradeFlag = db.prepare('SELECT value FROM app_meta WHERE key = ?').get('stock_ai_upgrade_v1');
    if (!upgradeFlag) {
      const updBase = db.prepare(`
        UPDATE stock_products
        SET title = ?, badge = ?, description = ?, sort_order = ?, updated_at = ?
        WHERE id = ?
      `);
      DEFAULT_STOCK.forEach((p, idx) => {
        if (['nitro_promo_pack', 'studio_card_set', 'server_pro_bundle'].includes(p.id)) {
          const r = updBase.run(p.title, p.badge, p.description, idx, nowIso, p.id);
          if (r.changes > 0) imgChanged = true;
        }
      });
      try {
        db.prepare('INSERT OR REPLACE INTO app_meta (key, value, updated_at) VALUES (?, ?, ?)').run('stock_ai_upgrade_v1', '1', nowIso);
      } catch {}
    }
    if (imgChanged) {
      try { writeAtomic(stockPath, stockSnapshotOf(db.prepare('SELECT * FROM stock_products ORDER BY sort_order ASC, updated_at DESC').all().map(mapStockRow))); } catch {}
    }
    const titleFix = db.prepare("UPDATE stock_products SET title = 'ชุดโค้ดตกแต่งและเซ็ตโปรโมชันร้าน' WHERE id = 'nitro_promo_pack' AND title LIKE '%&%'").run();
    if (titleFix.changes > 0) {
      try { writeAtomic(stockPath, stockSnapshotOf(db.prepare('SELECT * FROM stock_products ORDER BY sort_order ASC, updated_at DESC').all().map(mapStockRow))); } catch {}
    }

    const orderCount = db.prepare('SELECT COUNT(*) AS cnt FROM web_orders').get()?.cnt || 0;
    if (orderCount === 0 && fs.existsSync(webOrdersPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(webOrdersPath, 'utf8'));
        if (Array.isArray(parsed) && parsed.length) {
          const insOrd = db.prepare(`
            INSERT OR IGNORE INTO web_orders
              (ref, receipt_secret, source, product_id, title, category, role_id, price, original_price, coupon_code, discount_amount, paid_amount, voucher_codes_json, contact, discord_user_id, note, status, auto_deliver_error, delivered_item, items_json, payment_method, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          for (const o of parsed) {
            if (!o?.ref) continue;
            insOrd.run(
              String(o.ref),
              String(o.receiptSecret || crypto.randomBytes(16).toString('hex')),
              String(o.source || 'stock'),
              String(o.productId || ''),
              String(o.title || ''),
              String(o.category || 'stock'),
              String(o.roleId || ''),
              Number(o.price) || 0,
              Number(o.originalPrice ?? o.price) || 0,
              String(o.couponCode || ''),
              Number(o.discountAmount || 0),
              Number(o.paidAmount || 0),
              JSON.stringify(Array.isArray(o.voucherCodes) ? o.voucherCodes : []),
              String(o.contact || ''),
              String(o.discordUserId || ''),
              String(o.note || ''),
              String(o.status || 'pending_payment'),
              String(o.autoDeliverError || ''),
              o.deliveredItem == null ? null : String(o.deliveredItem),
              JSON.stringify(Array.isArray(o.items) ? o.items : []),
              String(o.paymentMethod || 'voucher'),
              String(o.createdAt || new Date().toISOString()),
              String(o.updatedAt || o.createdAt || new Date().toISOString())
            );
          }
        }
      } catch {}
    }
  }
  migrateJsonToSqlite();

  // ธงออเดอร์จำลอง: เพิ่มคอลัมน์แบบไม่แตะข้อมูลเดิม ออเดอร์เก่าเป็นยอดจริงทั้งหมด
  // จนกว่าแอดมินจะติดธงย้อนหลังเองด้วย markOrderAsTest
  try {
    const orderCols = db.prepare('PRAGMA table_info(web_orders)').all().map(c => c.name);
    if (!orderCols.includes('is_test')) db.exec('ALTER TABLE web_orders ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0');
    if (!orderCols.includes('test_reason')) db.exec("ALTER TABLE web_orders ADD COLUMN test_reason TEXT NOT NULL DEFAULT ''");
    const couponCols = db.prepare('PRAGMA table_info(coupons)').all().map(c => c.name);
    if (!couponCols.includes('is_test')) db.exec('ALTER TABLE coupons ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0');
  } catch {}

  // ไฟล์สำเนาสต็อก (stock.json) เหลือเฉพาะข้อมูลไม่ลับ: ไม่มีคีย์สินค้า (items)
  // เด็ดขาด ตัวอ่านที่เหลือมีแค่การย้ายตั้งต้นตอนฐานว่าง (อ่านชื่อ/ราคา/จำนวน)
  // ส่วนบอท /stock อ่านสต็อกจาก SQLite แหล่งเดียวกับเว็บแล้ว ไม่พึ่งไฟล์นี้
  // คีย์จริงอยู่ใน stock_products.items_json ในฐานข้อมูลเท่านั้น
  function stockSnapshotOf(products) {
    return (Array.isArray(products) ? products : []).map(p => ({
      id: p.id,
      title: p.title,
      category: p.category || 'digital',
      price: Number(p.price) || 0,
      effectivePrice: Number(p.effectivePrice ?? p.price) || 0,
      flashSaleActive: Boolean(p.flashSaleActive),
      flashSalePrice: Number(p.flashSalePrice || 0),
      flashSaleEndsAt: p.flashSaleEndsAt || '',
      discountPercent: Number(p.discountPercent || 0),
      warrantyDays: Number(p.warrantyDays || 0),
      badge: p.badge || 'Stock',
      description: p.description || '',
      image: p.image || '',
      roleId: p.roleId || '',
      unlimited: Boolean(p.unlimited),
      availableCount: p.unlimited
        ? 999
        : Math.max(0, Number(p.availableCount ?? (Array.isArray(p.items) ? p.items.length : 0)) || 0),
      reservedCount: Math.max(0, Number(p.reservedCount || 0)),
      restockSubscribersCount: Math.max(0, Number(p.restockSubscribersCount || 0))
    }));
  }

  function syncStockJsonMirror() {
    try {
      writeAtomic(stockPath, stockSnapshotOf(listAdminStock()));
    } catch {}
  }

  // เขียนสำเนาสต็อกใหม่ทันทีตอนเปิดร้าน ล้างคีย์ที่ไฟล์รุ่นเก่าเคยเขียนค้างไว้
  // แม้รอบนี้ไม่มีการเปลี่ยนสต็อกเลยก็ตาม
  syncStockJsonMirror();

  function syncOrdersJsonMirror() {
    try {
      writeAtomic(webOrdersPath, readWebOrders().slice(0, 200));
    } catch {}
  }

  // ค่าตั้งค่าเซิร์ฟเวอร์มีสองที่อ่าน: ฐานข้อมูล (แผงจำลอง เว็บ) กับไฟล์
  // สำเนา guild_settings.json (แผงขายยศ แผงหลักฝั่งบอท) เดิมไฟล์สำเนา
  // เขียนจากฐานอย่างเดียว ไม่มีทางไหลกลับเข้าฐาน เครื่องที่ฐานใหม่แต่ไฟล์
  // สำเนาเดิมยังอยู่ (ย้ายเครื่อง กู้ข้อมูลบางส่วน) สองฝั่งเลยเห็นคนละชุด:
  // แผงขายยศมี 3 รายการซื้อได้จริง แต่แผงจำลองบอกปิดอยู่และยศ 0 รายการ
  // พอบันทึกค่าอะไรจากฝั่งฐานครั้งเดียว สำเนาโดนเขียนทับจากฐานที่ว่าง
  // รายการยศหายทั้งชุด แผงหลักเลยบอกไม่มีของขายทั้งที่แผงเดิมยังโชว์อยู่
  // ทางแก้: เซิร์ฟที่ฐานยังไม่มีแถว ให้ยกค่าจากไฟล์สำเนาเข้าฐานก่อน
  // เซิร์ฟที่มีแถวแล้วแต่ช่องสำคัญยังว่าง (แถวเกิดจากการตั้งค่าอัตโนมัติ
  // ก่อนเจ้าของตั้งยศขาย) ให้เติมเฉพาะช่องว่างจากสำเนา ไม่ทับค่าที่มีแล้ว
  // เดิมข้ามแถวที่มีอยู่ไปเลย สลับโหมดจำลองครั้งเดียวสำเนาโดนเขียนทับ
  // จากฐานที่ว่าง รายการยศหายทั้งชุดทั้งที่แผงสาธารณะยังโชว์อยู่
  function importGuildSettingsMirror(onlyGuildId = '') {
    let map;
    try {
      map = JSON.parse(fs.readFileSync(guildSettingsPath, 'utf8'));
    } catch { return 0; }
    if (!map || typeof map !== 'object' || Array.isArray(map)) return 0;
    const cleanSnowflake = v => String(v ?? '').replace(/[^0-9]/g, '').slice(0, 24);
    const cleanColor = (v, fallback) => /^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v) : fallback;
    let imported = 0;
    for (const [rawId, raw] of Object.entries(map)) {
      const guildId = String(rawId || '').trim();
      if (!/^\d{15,22}$/.test(guildId)) continue;
      if (onlyGuildId && guildId !== onlyGuildId) continue;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const existing = db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?').get(guildId);
      const phone = String(raw.walletPhone || '').replace(/\D/g, '');
      if (existing) {
        // เติมเฉพาะช่องที่ฐานยังว่างจากสำเนา ค่าที่ฐานมีแล้วชนะเสมอ
        // สำเนาเก่าที่รายการว่างจึงลบรายการในฐานไม่ได้ และสำเนาที่มี
        // รายการจริงช่วยกู้แถวว่างที่เกิดก่อนตั้งยศขายได้
        const fills = [];
        const fill = (column, current, next) => {
          if (!String(current || '').trim() && String(next || '').trim()) {
            fills.push([column, next]);
          }
        };
        const mirrorItems = sanitizeRoleShopItems(raw.roleShopItems);
        // เจ้าของลบหมดเองแล้ว สำเนาเก่าห้ามเติมรายการกลับ
        // สำเนาที่บันทึกหลังเวลาลบและมีรายการ คือเพิ่มกลับมาทีหลัง
        const existingClearedMs = Date.parse(String(existing.role_shop_cleared_at || ''));
        const mirrorUpdatedMs = Date.parse(String(raw.updatedAt || ''));
        const mirrorNewerThanClear = Number.isFinite(existingClearedMs)
          && Number.isFinite(mirrorUpdatedMs) && mirrorUpdatedMs > existingClearedMs;
        const fillingItems = (!existing.role_shop_cleared_at || mirrorNewerThanClear)
          && !sanitizeRoleShopItems(existing.role_shop_json || '[]').length
          && mirrorItems.length;
        if (fillingItems) {
          fills.push(['role_shop_json', JSON.stringify(mirrorItems)]);
          if (existing.role_shop_cleared_at) fills.push(['role_shop_cleared_at', '']);
        } else if (!mirrorItems.length) {
          // สำเนามีทั้งรายการและเครื่องหมายลบพร้อมกันเป็นค่าค้างขัดกันเอง
          // เติมรายการแล้วห้ามเติมเครื่องหมายลบตาม ไม่งั้นรอบหน้าตัวกู้
          // จะเข้าใจว่าเจ้าของลบเองแล้วไม่ฟื้นรายการชุดนี้อีก
          fill('role_shop_cleared_at', existing.role_shop_cleared_at,
            String(raw.roleShopClearedAt || '').slice(0, 40));
        }
        fill('wallet_phone', existing.wallet_phone,
          /^0[689]\d{8}$/.test(phone) && phone !== '0800000000' ? phone : '');
        fill('welcome_channel_id', existing.welcome_channel_id, cleanSnowflake(raw.welcomeChannelId));
        fill('auto_role_id', existing.auto_role_id, cleanSnowflake(raw.autoRoleId));
        fill('ticket_category_id', existing.ticket_category_id, cleanSnowflake(raw.ticketCategoryId));
        fill('ticket_log_channel_id', existing.ticket_log_channel_id, cleanSnowflake(raw.ticketLogChannelId));
        fill('staff_role_id', existing.staff_role_id, cleanSnowflake(raw.staffRoleId));
        fill('payment_log_channel_id', existing.payment_log_channel_id, cleanSnowflake(raw.paymentLogChannelId));
        if (fills.length) {
          try {
            db.prepare(`UPDATE guild_settings SET ${fills.map(([c]) => `${c} = ?`).join(', ')} WHERE guild_id = ?`)
              .run(...fills.map(([, v]) => v), guildId);
            imported += 1;
          } catch {}
        }
        continue;
      }
      const img = String(raw.welcomeImage || '').trim();
      try {
        db.prepare(`
          INSERT OR IGNORE INTO guild_settings
            (guild_id, welcome_enabled, welcome_channel_id, welcome_title, welcome_message, welcome_color, welcome_image, auto_role_id, ticket_category_id, ticket_log_channel_id, staff_role_id, bot_nickname, bot_role_color, embed_color, wallet_phone, payment_log_channel_id, role_shop_json, automod_json, leveling_json, renewal_reminder_days, test_mode, test_mode_by, test_mode_at, role_shop_cleared_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          guildId,
          raw.welcomeEnabled ? 1 : 0,
          cleanSnowflake(raw.welcomeChannelId),
          String(raw.welcomeTitle || '').trim().slice(0, 120) || 'ยินดีต้อนรับสู่เซิร์ฟเวอร์!',
          String(raw.welcomeMessage || '').trim().slice(0, 600) || 'สวัสดี {user} ยินดีต้อนรับ!',
          cleanColor(raw.welcomeColor, '#e12d84'),
          /^\/uploads\/[a-zA-Z0-9_.-]+$/.test(img) || /^https?:\/\/.+/.test(img) || img.endsWith('.gif') ? img.slice(0, 500) : '',
          cleanSnowflake(raw.autoRoleId),
          cleanSnowflake(raw.ticketCategoryId),
          cleanSnowflake(raw.ticketLogChannelId),
          cleanSnowflake(raw.staffRoleId),
          String(raw.botNickname || '').replace(/[\r\n]/g, ' ').trim().slice(0, 32),
          cleanColor(raw.botRoleColor, ''),
          cleanColor(raw.embedColor, '#e12d84'),
          /^0[689]\d{8}$/.test(phone) && phone !== '0800000000' ? phone : '',
          cleanSnowflake(raw.paymentLogChannelId),
          JSON.stringify(sanitizeRoleShopItems(raw.roleShopItems)),
          JSON.stringify(sanitizeAutomodConfig(raw.automod)),
          JSON.stringify(sanitizeLevelingConfig(raw.leveling)),
          Math.min(14, Math.max(0, Math.round(Number(raw.renewalReminderDays ?? 3)))),
          raw.testMode === true ? 1 : 0,
          cleanSnowflake(raw.testModeBy),
          String(raw.testModeAt || '').slice(0, 40),
          sanitizeRoleShopItems(raw.roleShopItems).length
            ? '' : String(raw.roleShopClearedAt || '').slice(0, 40),
          String(raw.updatedAt || '') || new Date().toISOString()
        );
        imported += 1;
      } catch {}
    }
    return imported;
  }

  function syncGuildSettingsMirror(authoritativeGuildId = '') {
    try {
      const rows = db.prepare('SELECT * FROM guild_settings').all();
      const replyRows = db.prepare('SELECT * FROM guild_auto_replies ORDER BY id DESC').all();
      const replyByGuild = {};
      for (const rr of replyRows) {
        if (!replyByGuild[rr.guild_id]) replyByGuild[rr.guild_id] = [];
        replyByGuild[rr.guild_id].push({
          id: rr.id,
          triggerText: rr.trigger_text,
          matchMode: rr.match_mode === 'contains' ? 'contains' : 'exact',
          responseText: rr.response_text,
          useEmbed: Boolean(rr.use_embed)
        });
      }
      // สำเนาเดิมอาจมีเซิร์ฟหรือรายการยศที่ฐานชุดนี้ยังไม่มี (ย้ายเครื่อง
      // กู้ข้อมูลบางส่วน หรืออีกโปรเซสเพิ่งบันทึก) เขียนสำเนาทับทั้งไฟล์
      // จากฐานอย่างเดียวเคยล้างรายการจริงจนแผงหลักบอกไม่มีของขาย
      // ฐานชนะทุกช่องที่มีค่า ช่องว่างเติมจากสำเนา เซิร์ฟที่ฐานไม่มีแถว
      // เก็บของเดิมไว้ก่อน ไม่ลบเงียบ ๆ
      let prevMap = {};
      try {
        const parsed = JSON.parse(fs.readFileSync(guildSettingsPath, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) prevMap = parsed;
      } catch {}
      const map = {};
      for (const [gid, prev] of Object.entries(prevMap)) {
        if (prev && typeof prev === 'object' && !Array.isArray(prev)) map[gid] = prev;
      }
      for (const r of rows) {
        let current = mapGuildSettingsRow(r);
        const prev = map[r.guild_id] && typeof map[r.guild_id] === 'object' ? map[r.guild_id] : {};
        const merged = { ...prev, ...current };
        // ฐานว่างแต่สำเนามีรายการจริงและไม่มีเครื่องหมายลบเอง:
        // เขียนรายการกลับเข้าฐานเลย ไม่ใช่แค่เก็บไว้ในสำเนา เดิมเซิร์ฟ
        // ที่เพิ่งบันทึกเรื่องอื่น (สลับโหมดจำลอง ตั้งเบอร์) ถือว่าฐาน
        // คือคำตอบสุดท้าย สำเนาโดนเขียนทับเป็นว่าง รายการหายทั้งชุด
        // เจ้าของลบหมดเองจริงมีเครื่องหมายลบกำกับ ทางนี้ไม่ฟื้นให้
        const prevItems = sanitizeRoleShopItems(prev.roleShopItems);
        const prevNewerThanClear = current.roleShopClearedAt && prevItems.length
          && Date.parse(String(prev.updatedAt || '')) > Date.parse(current.roleShopClearedAt);
        if (!current.roleShopItems.length && prevItems.length
          && (!current.roleShopClearedAt || prevNewerThanClear)) {
          try {
            db.prepare(`UPDATE guild_settings
              SET role_shop_json = ?, role_shop_cleared_at = ''
              WHERE guild_id = ?`).run(JSON.stringify(prevItems), r.guild_id);
            current = { ...current, roleShopItems: prevItems, roleShopClearedAt: '' };
            merged.roleShopItems = prevItems;
            merged.roleShopClearedAt = '';
          } catch {
            merged.roleShopItems = prevItems;
          }
        }
        // เซิร์ฟที่เพิ่งบันทึกเองถือว่าฐานคือคำตอบสุดท้ายเรื่องเบอร์
        // เจ้าของล้างเบอร์เองจริง ของเก่าในสำเนาต้องไม่ฟื้นกลับมา
        if (r.guild_id !== authoritativeGuildId) {
          if (!current.walletPhone && prev.walletPhone) merged.walletPhone = prev.walletPhone;
        }
        map[r.guild_id] = {
          ...merged,
          autoReplies: replyByGuild[r.guild_id] || prev.autoReplies || []
        };
      }
      for (const [gid, replies] of Object.entries(replyByGuild)) {
        if (!map[gid]) {
          map[gid] = {
            ...getGuildSettings(gid),
            autoReplies: replies
          };
        }
      }
      writeAtomic(guildSettingsPath, map);
    } catch {}
  }

  // เปิดร้านทุกครั้ง: ยกค่าจากไฟล์สำเนาเข้าฐานเฉพาะเซิร์ฟที่ฐานยังไม่มี
  // แล้วเขียนสำเนากลับจากฐาน แผงขายยศ แผงหลัก และแผงจำลองจึงเห็น
  // รายการยศกับสถานะโหมดจำลองชุดเดียวกันตั้งแต่เริ่ม ไม่รอให้ใครบันทึกก่อน
  importGuildSettingsMirror();
  syncGuildSettingsMirror();

  /* --- จองสต็อก/คูปองแหล่งเดียว (เว็บ + บอท) ---
     สร้างออเดอร์ = จองของ/สิทธิ์ไว้ก่อน ยังไม่ตัดสต็อกและยังไม่เผาคูปอง
     จ่ายสำเร็จ (paid/delivered/มัดจำครบ) = เผาคูปองครั้งเดียว ส่งของแล้วตัดสต็อก
     ยกเลิก/หมดอายุ = คืนของ/สิทธิ์กลับไปขายต่อ
     ทุกการเปลี่ยนสถานะจองมีเงื่อนไข status เดิมใน SQL กดซ้ำ/แข่งกันก็ไม่เผา-คืนซ้ำ */
  function withImmediateTx(fn) {
    if (db.isTransaction) return fn();
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  }

  function reservedStockQty(productId, excludeOrderRef = '') {
    const row = db.prepare(
      "SELECT COALESCE(SUM(qty), 0) AS qty FROM stock_reservations WHERE product_id = ? AND status = 'reserved' AND order_ref != ?"
    ).get(String(productId || ''), String(excludeOrderRef || ''));
    return Number(row?.qty || 0);
  }

  function reservedCouponCount(code) {
    const clean = normalizeCouponCode(code);
    if (!clean) return 0;
    const row = db.prepare(
      "SELECT COUNT(*) AS cnt FROM coupon_reservations WHERE code = ? AND status = 'reserved'"
    ).get(clean);
    return Number(row?.cnt || 0);
  }

  function insertOrderReservations(orderRef, limitedStockQty, couponCode, nowIso) {
    const expiresAt = new Date(Date.parse(nowIso) + ORDER_RESERVATION_TTL_MS).toISOString();
    const insStock = db.prepare(
      "INSERT INTO stock_reservations (order_ref, product_id, qty, status, created_at, expires_at) VALUES (?, ?, ?, 'reserved', ?, ?)"
    );
    for (const [productId, qty] of limitedStockQty.entries()) {
      if (qty > 0) insStock.run(orderRef, productId, qty, nowIso, expiresAt);
    }
    // แถวคูปองมีทุกออเดอร์ใหม่ (code ว่าง = ไม่ได้ใช้คูปองจริง เช่นส่วนลด VIP/ชุด)
    // แยกออกจากออเดอร์รุ่นเก่าที่เผาคูปองไปแล้วตอนสร้าง จะได้ไม่เผา/คืนซ้ำตอนอัปเกรด
    db.prepare(
      "INSERT INTO coupon_reservations (order_ref, code, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?)"
    ).run(orderRef, couponCode || '', couponCode ? 'reserved' : 'none', nowIso, expiresAt);
  }

  // เผาคูปองเมื่อจ่ายสำเร็จเท่านั้น เรียกซ้ำได้ เผาจริงครั้งเดียว
  function burnCouponForOrder(orderRef) {
    const row = db.prepare('SELECT code, status FROM coupon_reservations WHERE order_ref = ?').get(String(orderRef || ''));
    if (!row || row.status !== 'reserved' || !row.code) return false;
    const upd = db.prepare(
      "UPDATE coupon_reservations SET status = 'burned' WHERE order_ref = ? AND status = 'reserved'"
    ).run(String(orderRef));
    if (!upd.changes) return false;
    db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE code = ?').run(row.code);
    return true;
  }

  // คืนการจองเมื่อยกเลิก/หมดอายุ/คืนเงินออเดอร์ที่ยังไม่ส่งของ เรียกซ้ำได้
  // legacyCouponRestore: ออเดอร์รุ่นเก่าเผาคูปองตั้งแต่สร้างและไม่มีแถวจอง
  // ยกเลิกตอนยังรอจ่ายจึงต้องคืน used_count ให้เหมือนพฤติกรรมเดิม
  function releaseOrderReservations(order, { legacyCouponRestore = false } = {}) {
    if (!order?.ref) return { stockReleased: 0, couponReleased: false };
    const stock = db.prepare(
      "UPDATE stock_reservations SET status = 'released' WHERE order_ref = ? AND status = 'reserved'"
    ).run(order.ref);
    const row = db.prepare('SELECT code, status FROM coupon_reservations WHERE order_ref = ?').get(order.ref);
    let couponReleased = false;
    if (row && row.status === 'reserved') {
      const upd = db.prepare(
        "UPDATE coupon_reservations SET status = 'released' WHERE order_ref = ? AND status = 'reserved'"
      ).run(order.ref);
      couponReleased = upd.changes > 0;
    } else if (!row && legacyCouponRestore && order.couponCode && !String(order.couponCode).startsWith('VIP_')) {
      const upd = db.prepare('UPDATE coupons SET used_count = MAX(0, used_count - 1) WHERE code = ?').run(order.couponCode);
      couponReleased = upd.changes > 0;
    }
    return { stockReleased: Number(stock.changes || 0), couponReleased };
  }

  function consumeStockReservation(orderRef, productId) {
    db.prepare(
      "UPDATE stock_reservations SET status = 'consumed' WHERE order_ref = ? AND product_id = ? AND status = 'reserved'"
    ).run(String(orderRef || ''), String(productId || ''));
  }

  function getOrderReservationState(orderRef) {
    const ref = String(orderRef || '').trim().toUpperCase();
    return {
      stock: db.prepare('SELECT product_id, qty, status, expires_at FROM stock_reservations WHERE order_ref = ?').all(ref)
        .map(r => ({ productId: r.product_id, qty: Number(r.qty), status: r.status, expiresAt: r.expires_at })),
      coupon: (() => {
        const r = db.prepare('SELECT code, status, expires_at FROM coupon_reservations WHERE order_ref = ?').get(ref);
        return r ? { code: r.code, status: r.status, expiresAt: r.expires_at } : null;
      })()
    };
  }

  // ปิดคูปองจำลองหลังใช้งานจบ: ปิดใช้งาน ถอดจากหน้าแรก และให้หมดอายุทันที
  // คูปองจริงปิดด้วยทางนี้ไม่ได้ กันเผลอปิดโปรโมชันจริง
  function closeTestCouponByCode(code, nowMs = Date.now()) {
    const clean = normalizeCouponCode(code);
    if (!clean) return false;
    const row = db.prepare('SELECT code, is_test FROM coupons WHERE code = ?').get(clean);
    if (!row || !isTestCoupon({ code: row.code, isTest: Number(row.is_test) === 1 })) return false;
    const upd = db.prepare(
      'UPDATE coupons SET active = 0, is_public = 0, expires_at = ? WHERE code = ?'
    ).run(new Date(nowMs).toISOString(), clean);
    return upd.changes > 0;
  }

  function closeTestCoupon(code, { nowMs = Date.now() } = {}) {
    return closeTestCouponByCode(code, nowMs) ? getCoupon(code) : null;
  }

  // คูปองจำลองที่เลยวันหมดอายุแล้ว ปิดและถอดจากหน้าแรกให้เอง
  // ไม่ต้องรอแอดมินมากดปิด และไม่เผาสิทธิ์ของใคร (used_count ไม่ขยับ)
  function expireTestCoupons({ nowMs = Date.now() } = {}) {
    const nowIso = new Date(nowMs).toISOString();
    const rows = db.prepare(`
      SELECT code FROM coupons
      WHERE (COALESCE(is_test, 0) = 1 OR substr(code, 1, 5) IN ('TEST-', 'TEST_'))
        AND COALESCE(expires_at, '') != '' AND expires_at <= ?
        AND (active = 1 OR is_public = 1)
    `).all(nowIso);
    const closed = [];
    for (const { code } of rows) {
      const upd = db.prepare(
        'UPDATE coupons SET active = 0, is_public = 0 WHERE code = ? AND (active = 1 OR is_public = 1)'
      ).run(code);
      if (upd.changes) closed.push(code);
    }
    return { closed, count: closed.length };
  }

  // กวาดออเดอร์รอจ่ายที่หมดอายุ: ยกเลิก + คืนสต็อก/คูปองที่จองไว้
  // ออเดอร์จริงไม่แตะใบจ่ายบางส่วน/ส่งสลิปจริงแล้ว ส่วนออเดอร์จำลองที่ยังไม่จ่าย
  // รวมใบส่งสลิปจำลองรอตัดสิน กวาดด้วยเวลาเฉพาะใบจำลอง เพราะไม่มีเงินจริงค้าง
  function expireStalePendingOrders({ nowMs = Date.now(), ttlMs = ORDER_RESERVATION_TTL_MS, testTtlMs = TEST_ORDER_TTL_MS } = {}) {
    const cutoff = new Date(nowMs - Math.max(0, Number(ttlMs) || 0)).toISOString();
    const testCutoff = new Date(nowMs - Math.max(0, Number(testTtlMs) || 0)).toISOString();
    const rows = db.prepare(`
      SELECT ref FROM web_orders
      WHERE COALESCE(paid_amount, 0) = 0 AND (
        (status = 'pending_payment'
          AND COALESCE(slip_ref, '') = '' AND COALESCE(slip_image_url, '') = ''
          AND created_at <= ?)
        OR ((COALESCE(is_test, 0) = 1 OR slip_ref LIKE 'TEST-SLIP-%')
          AND status IN ('pending_payment', 'pending_review')
          AND (COALESCE(slip_ref, '') = '' OR slip_ref LIKE 'TEST-SLIP-%')
          AND COALESCE(slip_image_url, '') = ''
          AND created_at <= ?)
      )
      ORDER BY created_at ASC LIMIT 200
    `).all(cutoff, testCutoff);
    const expired = [];
    const testExpired = [];
    for (const { ref } of rows) {
      const done = withImmediateTx(() => {
        const order = getOrderRaw(ref);
        if (!order || Number(order.paidAmount || 0) > 0) return false;
        const testStale = isTestOrder(order)
          && ['pending_payment', 'pending_review'].includes(order.status)
          && (!order.slipRef || isSimulatedSlipRef(order.slipRef))
          && !order.slipImageUrl
          && Date.parse(order.createdAt) <= nowMs - Math.max(0, Number(testTtlMs) || 0);
        const realStale = order.status === 'pending_payment' && !order.slipRef && !order.slipImageUrl
          && Date.parse(order.createdAt) <= nowMs - Math.max(0, Number(ttlMs) || 0);
        if (!testStale && !realStale) return false;
        const upd = db.prepare(
          "UPDATE web_orders SET status = 'cancelled', auto_deliver_error = ?, updated_at = ? WHERE ref = ? AND status IN ('pending_payment', 'pending_review')"
        ).run(
          testStale
            ? 'ออเดอร์จำลองหมดอายุ ระบบคืนสต็อกและคูปองที่จองไว้แล้ว'
            : 'ออเดอร์หมดอายุจ่ายเงิน ระบบคืนสต็อกและคูปองที่จองไว้แล้ว',
          new Date(nowMs).toISOString(), ref
        );
        if (!upd.changes) return false;
        releaseOrderReservations(order, { legacyCouponRestore: true });
        return testStale ? 'test' : 'real';
      });
      if (done) {
        expired.push(ref);
        if (done === 'test') testExpired.push(ref);
      }
    }
    if (expired.length) {
      syncStockJsonMirror();
      syncOrdersJsonMirror();
    }
    return { expired, testExpired, count: expired.length };
  }

  // กวาดแบบเงียบก่อนอ่าน/สร้างออเดอร์ ของที่จองค้างจะได้กลับมาขายเอง
  // ไม่ต้องรอ cron ภายนอก พังก็ไม่ทำให้หน้าร้านล่ม (รอบถัดไปกวาดใหม่)
  function sweepExpiredOrdersQuietly() {
    try { expireStalePendingOrders(); } catch {}
    try { expireTestCoupons(); } catch {}
  }

  function readBotConfigRaw() {
    try {
      return JSON.parse(fs.readFileSync(botConfigPath, 'utf8'));
    } catch {
      return {
        TokenBot: '',
        AdminID: [],
        WalletPhone: '',
        Channel_Order_Customer: '',
        Channel_Order_Admin: '',
        Channel_Topup: '',
        Role_Topup_ID: '',
        MainGuildId: '',
        Role_Customer_ID: '',
        Role_PlanPro_ID: '',
        Role_PlanStudio_ID: '',
        MainGuild_ID: '',
        Role_Customer_ID: '',
        ApiKey: '',
        ProfitPercent: 50,
        Color: '#e12d84',
        HomeImage: 'https://images.pexels.com/photos/16383427/pexels-photo-16383427/free-photo-of-a-cat-in-front-of-galaxy-background.jpeg?auto=compress&cs=tinysrgb&w=1200&h=400&fit=crop'
      };
    }
  }

  function sanitizeBotConfig(cfg) {
    return {
      AdminID: Array.isArray(cfg.AdminID) ? cfg.AdminID.map(String) : [],
      WalletPhone: String(cfg.WalletPhone || ''),
      Channel_Order_Customer: String(cfg.Channel_Order_Customer || ''),
      Channel_Order_Admin: String(cfg.Channel_Order_Admin || ''),
      Channel_Topup: String(cfg.Channel_Topup || ''),
      Role_Topup_ID: String(cfg.Role_Topup_ID || ''),
      MainGuildId: String(cfg.MainGuildId || '').replace(/[^0-9]/g, '').slice(0, 24),
      Role_Customer_ID: String(cfg.Role_Customer_ID || '').replace(/[^0-9]/g, '').slice(0, 24),
      Role_PlanPro_ID: String(cfg.Role_PlanPro_ID || '').replace(/[^0-9]/g, '').slice(0, 24),
      Role_PlanStudio_ID: String(cfg.Role_PlanStudio_ID || '').replace(/[^0-9]/g, '').slice(0, 24),
      MainGuild_ID: String(cfg.MainGuild_ID || ''),
      Role_Customer_ID: String(cfg.Role_Customer_ID || ''),
      ProfitPercent: Number.isFinite(Number(cfg.ProfitPercent)) ? Number(cfg.ProfitPercent) : 50,
      Color: /^#[0-9a-fA-F]{6}$/.test(String(cfg.Color || '')) ? String(cfg.Color) : '#e12d84',
      HomeImage: String(cfg.HomeImage || '')
    };
  }

  function saveBotConfig(patch) {
    const prev = readBotConfigRaw();
    const body = patch || {};
    const homeImgRaw = typeof body.HomeImage === 'string' ? body.HomeImage.trim() : prev.HomeImage;
    const allowedGifs = new Set(listGifAssets(rootDir).map(g => g.rawPath));
    const validHomeImg = !homeImgRaw || allowedGifs.has(homeImgRaw) || /^https?:\/\/.+/.test(homeImgRaw)
      ? homeImgRaw
      : prev.HomeImage;

    const adminIds = Array.isArray(body.AdminID)
      ? body.AdminID.map(x => String(x).trim()).filter(x => /^\d{15,22}$/.test(x))
      : typeof body.AdminID === 'string'
        ? body.AdminID.split(/[\s,]+/).map(x => x.trim()).filter(x => /^\d{15,22}$/.test(x))
        : prev.AdminID;

    const rawPhone = String(body.WalletPhone ?? prev.WalletPhone ?? '').replace(/[^0-9]/g, '');
    const validPhone = /^0\d{9}$/.test(rawPhone) || /^\d{13}$/.test(rawPhone)
      ? rawPhone
      : String(prev.WalletPhone || '').replace(/[^0-9]/g, '');

    const profitVal = Number(body.ProfitPercent);
    const next = {
      TokenBot: '',
      AdminID: adminIds,
      WalletPhone: validPhone,
      Channel_Order_Customer: String(body.Channel_Order_Customer ?? prev.Channel_Order_Customer ?? '').replace(/[^0-9]/g, '').slice(0, 24),
      Channel_Order_Admin: String(body.Channel_Order_Admin ?? prev.Channel_Order_Admin ?? '').replace(/[^0-9]/g, '').slice(0, 24),
      Channel_Topup: String(body.Channel_Topup ?? prev.Channel_Topup ?? '').replace(/[^0-9]/g, '').slice(0, 24),
      Role_Topup_ID: String(body.Role_Topup_ID ?? prev.Role_Topup_ID ?? '').replace(/[^0-9]/g, '').slice(0, 24),
      MainGuildId: String(body.MainGuildId ?? prev.MainGuildId ?? '').replace(/[^0-9]/g, '').slice(0, 24),
      Role_Customer_ID: String(body.Role_Customer_ID ?? prev.Role_Customer_ID ?? '').replace(/[^0-9]/g, '').slice(0, 24),
      Role_PlanPro_ID: String(body.Role_PlanPro_ID ?? prev.Role_PlanPro_ID ?? '').replace(/[^0-9]/g, '').slice(0, 24),
      Role_PlanStudio_ID: String(body.Role_PlanStudio_ID ?? prev.Role_PlanStudio_ID ?? '').replace(/[^0-9]/g, '').slice(0, 24),
      MainGuild_ID: String(body.MainGuild_ID ?? prev.MainGuild_ID ?? '').replace(/[^0-9]/g, '').slice(0, 24),
      Role_Customer_ID: String(body.Role_Customer_ID ?? prev.Role_Customer_ID ?? '').replace(/[^0-9]/g, '').slice(0, 24),
      ApiKey: '',
      ProfitPercent: Number.isFinite(profitVal) && profitVal >= 0 && profitVal <= 500 ? profitVal : Number(prev.ProfitPercent || 50),
      Color: /^#[0-9a-fA-F]{6}$/.test(String(body.Color || '')) ? String(body.Color) : (prev.Color || '#e12d84'),
      HomeImage: validHomeImg
    };

    writeAtomic(botConfigPath, next);
    return sanitizeBotConfig(next);
  }

  function readXmJson(name) {
    const safeName = String(name || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const target = path.resolve(dataDir, `${safeName}.json`);
    if (!target.startsWith(path.resolve(dataDir) + path.sep)) return {};
    if (!fs.existsSync(target)) return {};
    try {
      return JSON.parse(fs.readFileSync(target, 'utf8'));
    } catch {
      // ไฟล์เงินอ่านพังห้ามคืนค่าว่างแล้วเขียนทับ ยอดทุกคนจะหาย
      // เก็บสำเนาไฟล์เสียไว้ตรวจ แล้วหยุดรายการเงินทันที
      try { fs.copyFileSync(target, `${target}.corrupt-${Date.now()}`); } catch {}
      throw new Error(`ไฟล์ข้อมูล ${safeName}.json เสีย ระบบหยุดรายการเงินไว้ก่อนเพื่อกันยอดหาย แจ้งแอดมินให้กู้จากไฟล์สำรอง`);
    }
  }

  /* --- Digital Stock Management (SQLite + JSON Mirror for Bot /stock) --- */
  function mapStockRow(r) {
    let items = [];
    try { items = JSON.parse(r.items_json || '[]'); } catch {}
    const basePrice = Number(r.price) || 0;
    const flashSalePrice = Number(r.flash_sale_price || 0);
    const flashSaleEndsAt = r.flash_sale_ends_at || '';
    const flash = computeFlashSalePrice(basePrice, flashSalePrice, flashSaleEndsAt);
    return {
      id: r.id,
      title: r.title,
      category: r.category || 'digital',
      price: basePrice,
      effectivePrice: flash.effectivePrice,
      flashSaleActive: flash.active,
      flashSalePrice,
      flashSaleEndsAt,
      discountPercent: flash.discountPercent,
      warrantyDays: Number(r.warranty_days || 0),
      badge: r.badge || 'Stock',
      description: r.description || '',
      image: r.image || '',
      roleId: r.role_id || '',
      unlimited: Boolean(r.unlimited),
      items: Array.isArray(items) ? items : []
    };
  }

  function listAdminStock() {
    const rows = db.prepare('SELECT * FROM stock_products ORDER BY sort_order ASC, updated_at DESC').all();
    const waitRows = db.prepare("SELECT product_id, COUNT(*) AS cnt FROM restock_alerts WHERE notified_at = '' GROUP BY product_id").all();
    const waitMap = new Map(waitRows.map(w => [w.product_id, Number(w.cnt || 0)]));
    const reservedRows = db.prepare(
      "SELECT product_id, COALESCE(SUM(qty), 0) AS qty FROM stock_reservations WHERE status = 'reserved' GROUP BY product_id"
    ).all();
    const reservedMap = new Map(reservedRows.map(r => [r.product_id, Number(r.qty || 0)]));
    return rows.map(r => {
      const product = mapStockRow(r);
      const reservedCount = product.unlimited ? 0 : (reservedMap.get(r.id) || 0);
      return {
        ...product,
        reservedCount,
        availableCount: product.unlimited ? 999 : Math.max(0, product.items.length - reservedCount),
        restockSubscribersCount: waitMap.get(r.id) || 0
      };
    });
  }

  function listPublicStock() {
    sweepExpiredOrdersQuietly();
    return listAdminStock().map(p => ({
      id: p.id,
      title: p.title,
      category: p.category,
      price: p.effectivePrice,
      originalPrice: p.flashSaleActive ? p.price : p.effectivePrice,
      flashSaleActive: p.flashSaleActive,
      flashSaleEndsAt: p.flashSaleActive ? p.flashSaleEndsAt : '',
      discountPercent: p.discountPercent,
      warrantyDays: p.warrantyDays,
      badge: p.badge,
      description: p.description,
      image: p.image,
      roleId: p.roleId,
      unlimited: p.unlimited,
      availableCount: p.unlimited ? 999 : p.availableCount
    }));
  }

  function upsertStockProduct(input) {
    const id = String(input.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '') || ('stk_' + crypto.randomBytes(4).toString('hex'));
    const title = String(input.title || '').trim().slice(0, 120);
    const price = Number(input.price);
    if (!title || !Number.isFinite(price) || price < 0) {
      throw new Error('ใส่ชื่อสินค้ากับราคาให้ถูก');
    }
    const allowedGifs = new Set(listGifAssets(rootDir).map(g => g.rawPath));
    const imgRaw = String(input.image || '').trim();
    const image =
      (!imgRaw ||
        allowedGifs.has(imgRaw) ||
        /^\/uploads\/[a-zA-Z0-9._-]+$/.test(imgRaw) ||
        /^https?:\/\/.+/.test(imgRaw))
        ? imgRaw
        : '';
    const rawItems = Array.isArray(input.items)
      ? input.items.map(s => String(s).trim()).filter(Boolean)
      : typeof input.items === 'string'
        ? input.items.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
        : [];

    const existingRow = db.prepare('SELECT * FROM stock_products WHERE id = ?').get(id);
    const existingItems = existingRow ? mapStockRow(existingRow).items : [];
    // ฟอร์มแอดมินเห็นคีย์แบบ mask เป็นค่าเริ่มต้น ถ้าส่ง mask กลับมาต้องคืนคีย์จริงเดิม
    // ห้ามบันทึกข้อความ mask ทับคีย์จริง และ mask ที่ไม่ตรงสต็อกเดิมต้องปฏิเสธ
    const resolved = resolveMaskedStockItems(rawItems, existingItems);
    if (!resolved.ok) throw new Error(resolved.error);
    let items = [...new Set(resolved.items)];
    // เติมสต็อกด้วยคีย์สุ่มคาดเดาไม่ได้เมื่อแอดมินสั่ง generateCount
    const generateCount = Math.max(0, Math.min(500, Math.floor(Number(input.generateCount) || 0)));
    if (generateCount > 0) {
      items = [...items, ...generateStockKeys(generateCount, { existing: items })];
    }

    // ห้ามลดคีย์ต่ำกว่าจำนวนที่ออเดอร์รอจ่ายจองไว้ ไม่งั้นจ่ายแล้วไม่มีของส่ง
    if (existingRow && !input.unlimited) {
      const held = reservedStockQty(id);
      if (items.length < held) {
        throw new Error(`สินค้านี้มีออเดอร์รอจ่ายจองไว้ ${held} ชิ้น ลดสต็อกต่ำกว่านี้ไม่ได้จนกว่าออเดอร์จะจ่าย ยกเลิก หรือหมดอายุ`);
      }
    }

    const existing = existingRow;
    const minOrder = db.prepare('SELECT MIN(sort_order) AS min_ord FROM stock_products').get()?.min_ord;
    const sortOrder = existing ? existing.sort_order : (typeof minOrder === 'number' ? minOrder - 1 : 0);

    const flashSalePrice = Math.max(0, Math.round((Number(input.flashSalePrice) || 0) * 100) / 100);
    const flashSaleEndsAt = String(input.flashSaleEndsAt || '').trim().slice(0, 40);
    const warrantyDays = Math.min(365, Math.max(0, Math.round(Number(input.warrantyDays) || 0)));

    const record = {
      id,
      title,
      category: ['vip', 'digital', 'service'].includes(input.category) ? input.category : 'digital',
      price: Math.round(price * 100) / 100,
      flashSalePrice,
      flashSaleEndsAt,
      warrantyDays,
      badge: String(input.badge || (input.category === 'vip' ? 'VIP Role' : input.category === 'service' ? 'Service' : 'Digital Stock')).slice(0, 32),
      description: String(input.description || '').trim().slice(0, 300),
      image,
      roleId: String(input.roleId || '').replace(/[^0-9]/g, '').slice(0, 24),
      unlimited: Boolean(input.unlimited),
      items
    };

    db.prepare(`
      INSERT OR REPLACE INTO stock_products
        (id, title, category, price, flash_sale_price, flash_sale_ends_at, warranty_days, badge, description, image, role_id, unlimited, items_json, sort_order, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.id,
      record.title,
      record.category,
      record.price,
      record.flashSalePrice,
      record.flashSaleEndsAt,
      record.warrantyDays,
      record.badge,
      record.description,
      record.image,
      record.roleId,
      record.unlimited ? 1 : 0,
      JSON.stringify(record.items),
      sortOrder,
      new Date().toISOString()
    );

    syncStockJsonMirror();
    return record;
  }

  function deleteStockProduct(id) {
    if (reservedStockQty(id) > 0) {
      throw new Error('สินค้านี้มีออเดอร์รอจ่ายจองสต็อกไว้ ลบไม่ได้จนกว่าออเดอร์จะจ่าย ยกเลิก หรือหมดอายุ');
    }
    const info = db.prepare('DELETE FROM stock_products WHERE id = ?').run(String(id || ''));
    if (!info.changes) return false;
    syncStockJsonMirror();
    return true;
  }

  // เติมคีย์สุ่ม crypto เข้าสต็อกเดิม (ไม่เรียงลำดับ คาดเดาไม่ได้)
  function generateStockKeysForProduct(id, count) {
    const cleanId = String(id || '').trim();
    const row = db.prepare('SELECT * FROM stock_products WHERE id = ?').get(cleanId);
    if (!row) throw new Error('ไม่พบสินค้านี้ในสต็อก');
    const product = mapStockRow(row);
    if (product.unlimited) throw new Error('สินค้าแบบไม่จำกัดจำนวนไม่ต้องเติมคีย์สต็อก');
    const n = Math.max(1, Math.min(500, Math.floor(Number(count) || 0)));
    if (!Number.isFinite(Number(count)) || Number(count) < 1) {
      throw new Error('ใส่จำนวนคีย์ที่จะสร้าง (1–500)');
    }
    const generated = generateStockKeys(n, { existing: product.items });
    const items = [...product.items, ...generated];
    db.prepare('UPDATE stock_products SET items_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(items), new Date().toISOString(), cleanId);
    syncStockJsonMirror();
    return { product: { ...product, items }, generatedCount: generated.length };
  }

  /* --- Promo Coupons (Global + Per-Guild) --- */
  function mapCouponRow(r) {
    if (!r) return null;
    return {
      code: r.code,
      guildId: r.guild_id || '',
      discountType: r.discount_type,
      discountValue: Number(r.discount_value),
      minSpend: Number(r.min_spend),
      maxDiscount: Number(r.max_discount || 0),
      maxUses: Number(r.max_uses),
      usedCount: Number(r.used_count),
      reservedCount: reservedCouponCount(r.code),
      active: Boolean(r.active),
      public: Boolean(r.is_public),
      isTest: Number(r.is_test) === 1 || isTestCoupon({ code: r.code }),
      expiresAt: r.expires_at || '',
      createdAt: r.created_at
    };
  }

  function listCoupons(guildId = '') {
    // หน้าแรก/แผงร้านอ่านรายการนี้ คูปองจำลองหมดอายุต้องหายไปเองก่อนโชว์
    try { expireTestCoupons(); } catch {}
    const cleanGuild = String(guildId || '').trim();
    if (/^\d{15,22}$/.test(cleanGuild)) {
      return db.prepare('SELECT * FROM coupons WHERE guild_id = ? ORDER BY created_at DESC').all(cleanGuild).map(mapCouponRow);
    }
    return db.prepare("SELECT * FROM coupons WHERE guild_id = '' ORDER BY created_at DESC").all().map(mapCouponRow);
  }

  function getCoupon(code) {
    const clean = normalizeCouponCode(code);
    if (!clean) return null;
    return mapCouponRow(db.prepare('SELECT * FROM coupons WHERE code = ?').get(clean));
  }

  function upsertCoupon(input) {
    const clean = validateCouponInput(input);
    const guildId = /^\d{15,22}$/.test(String(input?.guildId || '').trim()) ? String(input.guildId).trim() : '';
    const existing = getCoupon(clean.code);
    if (existing && existing.guildId !== guildId) {
      throw new Error('รหัสคูปองนี้ใช้ในร้านอื่นแล้ว ตั้งรหัสใหม่หน่อย');
    }
    if (existing && clean.maxUses < existing.usedCount + existing.reservedCount) {
      throw new Error(`คูปองนี้ใช้ไปแล้ว ${existing.usedCount} สิทธิ์ และมีออเดอร์รอจ่ายจองไว้อีก ${existing.reservedCount} สิทธิ์ ตั้งจำนวนสิทธิ์ต่ำกว่านี้ไม่ได้`);
    }
    db.prepare(`
      INSERT OR REPLACE INTO coupons
        (code, guild_id, discount_type, discount_value, min_spend, max_discount, max_uses, used_count, active, expires_at, created_at, is_public, is_test)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      clean.code,
      guildId,
      clean.discountType,
      clean.discountValue,
      clean.minSpend,
      clean.maxDiscount,
      clean.maxUses,
      existing ? existing.usedCount : 0,
      clean.active ? 1 : 0,
      clean.expiresAt,
      existing ? existing.createdAt : new Date().toISOString(),
      clean.public ? 1 : 0,
      clean.isTest ? 1 : 0
    );
    return getCoupon(clean.code);
  }

  function deleteCoupon(code, guildId = null) {
    const cleanCode = normalizeCouponCode(code);
    if (reservedCouponCount(cleanCode) > 0) {
      throw new Error('คูปองนี้มีออเดอร์รอจ่ายจองสิทธิ์ไว้ ลบไม่ได้จนกว่าออเดอร์จะจ่าย ยกเลิก หรือหมดอายุ');
    }
    if (guildId !== null && /^\d{15,22}$/.test(String(guildId || '').trim())) {
      const info = db.prepare('DELETE FROM coupons WHERE code = ? AND guild_id = ?').run(cleanCode, String(guildId).trim());
      return info.changes > 0;
    }
    const info = db.prepare('DELETE FROM coupons WHERE code = ?').run(cleanCode);
    return info.changes > 0;
  }

  function previewCoupon({ code, price, guildId = '', isTest = false }) {
    sweepExpiredOrdersQuietly();
    const coupon = getCoupon(code);
    const targetGuild = /^\d{15,22}$/.test(String(guildId || '').trim()) ? String(guildId).trim() : '';
    let result;
    if (coupon && (coupon.guildId || '') !== targetGuild) {
      result = computeCouponDiscount({ price, coupon: null });
    } else if (coupon && isTestCoupon(coupon) && !isTest) {
      // คูปองจำลองหน้าแรกใช้ลดออเดอร์จริงไม่ได้ ต้องเป็นออเดอร์จำลองเท่านั้น
      // และแค่เช็ก/สร้างออเดอร์ยังไม่เผาสิทธิ์ จองไว้ก่อนเหมือนคูปองทั่วไป
      result = {
        ...computeCouponDiscount({ price, coupon: null }),
        reason: 'คูปองจำลองใช้ได้เฉพาะออเดอร์ในโหมดจำลองเท่านั้น'
      };
    } else {
      result = computeCouponDiscount({ price, coupon });
    }
    // ก้อนเดียวที่ตะกร้ากับหน้าชำระเงินใช้ร่วมกันได้เลย ไม่ต้องประกอบเองคนละแบบ
    // จนตัวเลขสองจอไม่ตรงกัน ใช้ไม่ได้ = null ชัด ๆ ไม่ค้างโค้ดเก่าไว้บนจอ
    return {
      ...result,
      appliedCoupon: result.valid ? {
        code: result.code,
        discountType: result.discountType,
        discountValue: result.discountValue,
        minSpend: result.minSpend,
        maxDiscount: result.maxDiscount,
        originalPrice: result.originalPrice,
        discountAmount: result.discountAmount,
        finalPrice: result.finalPrice
      } : null
    };
  }

  // แถวแพ็กสมาชิก (plan_subscriptions สร้างโดย lib/plans.js) อ่านอย่างเดียวจากที่นี่
  // ตารางอาจยังไม่ถูกสร้างในบางเทสต์/รอบเริ่มแรก ต้องไม่ทำให้ loyalty/ออเดอร์พัง
  function planSubscriptionRows(where, params) {
    try {
      const hasTable = db.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'plan_subscriptions'"
      ).get();
      if (!hasTable) return [];
      return db.prepare(`SELECT * FROM plan_subscriptions WHERE ${where}`).all(...params).map(r => ({
        id: Number(r.id),
        discordUserId: String(r.discord_user_id),
        guildId: String(r.guild_id),
        planId: String(r.plan_id),
        status: String(r.status),
        startsAt: String(r.starts_at),
        expiresAt: String(r.expires_at),
        startsAtMs: Date.parse(r.starts_at),
        expiresAtMs: Date.parse(r.expires_at),
        sourceOrderRef: String(r.source_order_ref)
      }));
    } catch {
      return [];
    }
  }

  function userPlanSummary(discordUserId, nowMs = Date.now()) {
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return summarizeUserPlan([], nowMs);
    return summarizeUserPlan(planSubscriptionRows('discord_user_id = ?', [cleanId]), nowMs);
  }

  function orderPlanInfo(order, nowMs = Date.now()) {
    if (!order?.ref) return null;
    const rows = planSubscriptionRows('source_order_ref = ?', [String(order.ref)]);
    return planInfoForOrder(order, rows[0] || null, nowMs);
  }

  function getUserLoyalty(discordUserId) {
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
      return { ...computeLoyaltyProfile(0), plan: summarizeUserPlan([]) };
    }
    // ยอดซื้อสะสมนับเฉพาะออเดอร์จริง ออเดอร์จำลองไม่ดันระดับสมาชิก
    // ใบเก่าธง is_test อาจหายแต่ป้ายวิธีจ่ายหรือเหตุผลยังบอกว่าจำลอง
    // กรองด้วยตัวตัดสินกลางตัวเดียวกับยอดขาย ไม่นับจากธงอย่างเดียว
    const loyaltyRows = db.prepare(`
      SELECT ref, status, slip_ref, coupon_code, price, paid_amount, is_test, test_reason, payment_method, voucher_codes_json
      FROM web_orders
      WHERE discord_user_id = ? AND guild_id = '' AND status IN ('paid', 'delivered')
    `).all(cleanId);
    const spent = loyaltyRows.reduce((sum, r) => {
      let voucherCodes = [];
      try { voucherCodes = JSON.parse(r.voucher_codes_json || '[]'); } catch {}
      const simulated = isTestOrder({
        ref: r.ref, status: r.status, slipRef: r.slip_ref, couponCode: r.coupon_code,
        isTest: Number(r.is_test) === 1,
        testReason: r.test_reason,
        paymentMethod: r.payment_method,
        voucherCodes
      });
      if (simulated) return sum;
      return sum + Number(r.paid_amount > 0 ? r.paid_amount : r.price || 0);
    }, 0);
    const profile = computeLoyaltyProfile(spent);
    // ซื้อแพ็ก Pro/Studio แล้วบัตรสมาชิกต้องโชว์ระดับแพ็ก + วันหมดอายุ
    // ไม่ใช่ค้างเป็นสมาชิกทั่วไป ส่วนลดใช้ตัวมากสุดระหว่างแพ็กกับ VIP ไม่บวกซ้อน
    const plan = userPlanSummary(cleanId);
    if (!plan.isPaid) return { ...profile, plan };
    return {
      ...profile,
      tier: plan.planId,
      label: plan.memberLabelTh,
      discountPercent: Math.max(profile.discountPercent, plan.storeDiscountPercent),
      plan,
      planExpiresAt: plan.expiresAt,
      planDaysLeft: plan.daysLeft
    };
  }

  /* --- Web Store Orders --- */
  function mapOrderRow(r) {
    if (!r) return null;
    let voucherCodes = [];
    let items = [];
    try { voucherCodes = JSON.parse(r.voucher_codes_json || '[]'); } catch {}
    try { items = JSON.parse(r.items_json || '[]'); } catch {}
    if (!Array.isArray(items) || !items.length) {
      if (r.product_id || r.title) {
        items = [{
          source: r.source || 'stock',
          productId: r.product_id || '',
          title: r.title || '',
          category: r.category || 'stock',
          price: Number(r.original_price ?? r.price) || 0,
          roleId: r.role_id || ''
        }];
      } else {
        items = [];
      }
    }
    return {
      ref: r.ref,
      receiptSecret: r.receipt_secret,
      source: r.source,
      productId: r.product_id,
      title: r.title,
      category: r.category,
      roleId: r.role_id || '',
      guildId: r.guild_id || (Array.isArray(items) && items[0]?.guildId ? String(items[0].guildId) : ''),
      items,
      paymentMethod: r.payment_method || 'voucher',
      price: Number(r.price),
      originalPrice: Number(r.original_price ?? r.price),
      couponCode: r.coupon_code || '',
      discountAmount: Number(r.discount_amount || 0),
      paidAmount: Number(r.paid_amount || 0),
      voucherCodes: Array.isArray(voucherCodes) ? voucherCodes : [],
      contact: r.contact,
      discordUserId: r.discord_user_id || '',
      giftDiscordId: r.gift_discord_id || '',
      giftMessage: r.gift_message || '',
      referralCode: r.referral_code || '',
      referrerDiscordId: r.referrer_discord_id || '',
      paymentPlan: r.payment_plan || 'full',
      // ธงหายแต่ป้ายยังอยู่ก็ยังเป็นใบจำลอง ทุกทางอ่านใบเว็บเห็นตรงกัน
      isTest: isTestOrder({
        ref: r.ref,
        status: r.status,
        slipRef: r.slip_ref,
        couponCode: r.coupon_code,
        isTest: Number(r.is_test) === 1,
        paymentMethod: r.payment_method,
        testReason: r.test_reason,
        voucherCodes
      }),
      testReason: r.test_reason || '',
      depositPaid: Boolean(r.deposit_paid),
      fullPrice: Number(r.full_price || r.price || 0),
      refundedAt: r.refunded_at || '',
      note: r.note || '',
      status: r.status,
      serviceStatus: r.service_status || '',
      slipImageUrl: r.slip_image_url || '',
      slipRef: r.slip_ref || '',
      slipBank: r.slip_bank || '',
      slipAmount: Number(r.slip_amount || 0),
      autoDeliverError: r.auto_deliver_error || '',
      deliveredItem: r.delivered_item ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    };
  }

  function readWebOrders() {
    return db.prepare('SELECT * FROM web_orders ORDER BY created_at DESC LIMIT 300').all().map(mapOrderRow);
  }

  // ใบจำลองจาก Discord อยู่ใน cat_cards.db โฟลเดอร์ข้อมูลเดียวกัน
  // ไม่ได้อยู่ใน meovv.db กับใบเว็บ ต้องชี้ไฟล์นั้นให้ตัวอ่านทุกครั้ง
  // ไม่งั้นแอดมินค้นเลข TEST- ไม่เจอ ทั้งที่ใบอยู่ในห้องหน้าร้าน
  const testOrdersDbPath = path.join(dataDir, 'cat_cards.db');
  // ใบเก่าอาจค้างในโฟลเดอร์เดิมของบอทก่อนย้ายโฟลเดอร์ข้อมูล
  // เดิมอ่านไฟล์ปัจจุบันไฟล์เดียว ย้ายโฟลเดอร์ครั้งเดียวใบเก่าทั้งหมด
  // ค้นไม่เจอทั้งที่ไฟล์เดิมยังอยู่ อ่านทุกไฟล์ที่เคยเป็นที่อยู่ของใบ
  // ไฟล์ปัจจุบันมาก่อน เลขซ้ำใช้ใบปัจจุบัน
  const testOrdersDbPaths = [...new Set([
    testOrdersDbPath,
    path.join(botDir, 'XM_DATA', 'cat_cards.db')
  ])];
  const readDiscordTestOrders = (limit = 200, guildId = '', query = '') =>
    readExtraAdminOrders(db, limit, {
      testDbPath: testOrdersDbPath, testDbPaths: testOrdersDbPaths, guildId, query
    }).testOrders;

  // รายการแอดมินรวมทุกทางสร้างออเดอร์ เลขเดียวกับที่ลูกค้าเห็นใน Discord
  // ใบเว็บมาก่อน ใบยศกระเป๋าเซิร์ฟ ใบร้านปลายทาง และใบจำลองตามมา
  // ใบจำลองติดธงแยกจากยอดขายจริงเหมือนเดิม ไม่ได้รวมยอดตรงนี้
  function listAdminOrders() {
    const { walletOrders, testOrders } = readExtraAdminOrders(db, 200, { testDbPath: testOrdersDbPath, testDbPaths: testOrdersDbPaths });
    const xmOrders = [
      ...Object.values(readXmJson('orders_pending')).map(o => xmOrderForAdminList(o, 'pending')),
      ...Object.values(readXmJson('orders_success')).map(o => xmOrderForAdminList(o, 'success')),
      ...Object.values(readXmJson('orders_failed')).map(o => xmOrderForAdminList(o, 'failed'))
    ].filter(Boolean);
    return mergeAdminOrders([readWebOrders(), walletOrders, xmOrders, testOrders], 400);
  }

  // ค้นแอดมินรวมจากฐานตรง ๆ ไม่พึ่งรายการที่จอโหลดค้างไว้ก่อนสร้างใบ
  // ใบจำลองเพิ่งสร้างใน Discord ค้นเลขในแอดมินรวมต้องเจอทันทีเหมือนหน้าเซิร์ฟ
  function searchAdminOrders(query = '') {
    const q = normalizeOrderSearchQuery(query);
    if (!q) return listAdminOrders();
    const like = `%${q.replace(/[%_\\]/g, '')}%`;
    const web = db.prepare(
      `SELECT * FROM web_orders
       WHERE lower(ref) LIKE ? OR lower(title) LIKE ? OR lower(contact) LIKE ?
          OR discord_user_id LIKE ? OR lower(COALESCE(slip_ref, '')) LIKE ?
       ORDER BY (lower(ref) = ?) DESC, created_at DESC LIMIT 100`
    ).all(like, like, like, like, like, q).map(mapOrderRow);
    // คำค้นต้องลงไปกรองในฐานของใบจำลอง/ใบกระเป๋าเซิร์ฟก่อนตัดเพดาน
    // เดิมดึงใบใหม่สุด 300 ใบแล้วกรองทีหลัง ใบจำลองเก่าเลยค้นไม่พบ
    const { walletOrders, testOrders } = readExtraAdminOrders(db, 300, { testDbPath: testOrdersDbPath, testDbPaths: testOrdersDbPaths, query: q });
    const xmOrders = [
      ...Object.values(readXmJson('orders_pending')).map(o => xmOrderForAdminList(o, 'pending')),
      ...Object.values(readXmJson('orders_success')).map(o => xmOrderForAdminList(o, 'success')),
      ...Object.values(readXmJson('orders_failed')).map(o => xmOrderForAdminList(o, 'failed'))
    ].filter(Boolean);
    const match = o => [o.ref, o.title, o.contact, o.discordUserId, o.slipRef]
      .some(v => String(v || '').toLowerCase().includes(q));
    return mergeAdminOrders([
      web,
      walletOrders.filter(match),
      xmOrders.filter(match),
      testOrders.filter(match)
    ], 200);
  }

  function getOrderRaw(ref) {
    const clean = String(ref || '').trim().toUpperCase();
    return mapOrderRow(db.prepare('SELECT * FROM web_orders WHERE ref = ?').get(clean));
  }

  function listGuildOrders(guildId, query = '') {
    const cleanGuild = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanGuild)) return [];
    // มีคำค้นให้กรองในฐานก่อนตัดเพดาน ใบจำลองเก่าของเซิร์ฟนี้ที่หลุด
    // รายการล่าสุด 100 ใบไปแล้วต้องค้นเลขเจอในหน้าเซิร์ฟเหมือนแอดมินรวม
    const q = normalizeOrderSearchQuery(query);
    const like = `%${q.replace(/[%_\\]/g, '')}%`;
    const rows = q
      ? db.prepare(
        `SELECT * FROM web_orders WHERE guild_id = ?
           AND (lower(ref) LIKE ? OR lower(title) LIKE ? OR lower(contact) LIKE ?
             OR discord_user_id LIKE ? OR lower(COALESCE(slip_ref, '')) LIKE ?)
         ORDER BY (lower(ref) = ?) DESC, created_at DESC LIMIT 100`
      ).all(cleanGuild, like, like, like, like, like, q)
      : db.prepare(
        'SELECT * FROM web_orders WHERE guild_id = ? ORDER BY created_at DESC LIMIT 100'
      ).all(cleanGuild);
    // รวมใบกดซื้อยศใน Discord ด้วยกระเป๋าเซิร์ฟเข้าด้วย แอดมินเห็นใบเดียว
    // กับที่ห้องแจ้งเตือนเห็น ไม่ใช่เห็นแค่ใบจากหน้าร้านแล้วนึกว่ายอดเป็นศูนย์
    // ใบจำลองของเซิร์ฟนี้ก็รวมมาด้วย ค้นเลข TEST- ในหน้าเซิร์ฟเจอใบเดียวกัน
    // ติดธง isTest และยอดจ่ายจริงเป็นศูนย์ แยกจากยอดขายจริงเหมือนเดิม
    const walletOrders = readWalletRoleOrders(db, cleanGuild, q ? 300 : 100, q);
    return mergeGuildAdminOrders(rows.map(mapOrderRow), [
      ...walletOrders,
      ...readDiscordTestOrders(q ? 300 : 100, cleanGuild, q)
    ]);
  }

  // ประวัติออเดอร์ของบัญชีที่ล็อกอิน รวมทุกทางสร้างใบของบัญชีนั้น
  // เดิมอ่านแค่ web_orders ใบซื้อยศด้วยกระเป๋าเซิร์ฟ ใบร้านปลายทาง
  // และใบจำลองใน Discord ไม่โผล่ในประวัติเลย ลูกค้าเปิดลิงก์ตรงเจอใบ
  // แต่หน้าประวัติบอกไม่มีออเดอร์ ใบที่ยังค้างอยู่ดึงครบทุกใบไม่ตัดเพดาน
  // ใบเก่าที่สร้างก่อนใบอื่นเยอะ ๆ จะได้ไม่หายจากประวัติตอนยังรอจ่าย
  // แหล่งไหนอ่านพลาดส่ง partial: true ให้หน้าเว็บเตือนโหลดไม่ครบ
  function listUserOrderHistory(discordUserId) {
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return { orders: [], partial: false };
    // เกณฑ์จ่ายต่อชุดเดียวกับหน้าเว็บและลิงก์จาก Discord เลขใบเดิมเป๊ะ
    // ใบจำลองติดธงจ่ายต่อไม่ได้เสมอ กันปุ่มจ่ายเงินจริงโผล่ผิดใบ
    const { isPayableOrder, orderDueAmount, orderPayPath } = orderRefPkg;
    const HISTORY_STATUS_TH = {
      pending_payment: 'รอจ่ายเงิน',
      pending_review: 'รอตรวจสลิป',
      paid: 'จ่ายแล้ว',
      delivered: 'ส่งของแล้ว',
      cancelled: 'ยกเลิกแล้ว'
    };
    const payFields = (order, isTest) => ({
      payable: isTest ? false : isPayableOrder(order),
      dueAmount: orderDueAmount(order),
      payPath: orderPayPath(order.ref),
      // เส้นตายจ่ายใบจริงเท่านั้น ใบจำลอง/จ่ายบางส่วน/ส่งสลิปแล้วเป็นค่าว่าง
      paymentDeadlineAt: isTest ? '' : orderPaymentDeadlineAt(order)
    });
    const activeRows = db.prepare(
      `SELECT * FROM web_orders
       WHERE (discord_user_id = ? OR gift_discord_id = ?)
         AND status IN ('pending_payment', 'pending_review', 'paid')
       ORDER BY created_at DESC`
    ).all(cleanId, cleanId);
    const recentRows = db.prepare(
      'SELECT * FROM web_orders WHERE discord_user_id = ? OR gift_discord_id = ? ORDER BY created_at DESC LIMIT 60'
    ).all(cleanId, cleanId);
    const webByRef = new Map();
    for (const row of [...activeRows, ...recentRows]) {
      if (row?.ref && !webByRef.has(row.ref)) webByRef.set(row.ref, row);
    }
    const webOrders = [...webByRef.values()].map(mapOrderRow).map(o => {
      const isTest = isTestOrder(o);
      return {
      ref: o.ref,
      // รหัสลับใบเสร็จเป็นของคนจ่ายเท่านั้น ผู้รับของขวัญเห็นใบในประวัติได้
      // แต่ห้ามได้รหัสลับกับข้อมูลสลิปของคนจ่ายติดไปด้วย
      receiptSecret: String(o.discordUserId || '') === cleanId ? o.receiptSecret : '',
      source: o.source,
      channel: 'web',
      channelTh: o.source === 'guild_role' ? 'ซื้อผ่านหน้าร้านประจำเซิร์ฟ' : 'ซื้อผ่านหน้าร้านเว็บ',
      title: o.title,
      category: o.category,
      guildId: o.guildId,
      items: o.items,
      paymentMethod: o.paymentMethod,
      price: o.price,
      fullPrice: o.fullPrice,
      paymentPlan: o.paymentPlan,
      depositPaid: o.depositPaid,
      originalPrice: o.originalPrice,
      couponCode: o.couponCode,
      discountAmount: o.discountAmount,
      paidAmount: o.paidAmount,
      giftDiscordId: o.giftDiscordId,
      giftMessage: o.giftMessage,
      refundedAt: o.refundedAt,
      isTest,
      testReason: o.testReason || '',
      planInfo: orderPlanInfo(o),
      status: o.status,
      statusTh: `${HISTORY_STATUS_TH[o.status] || o.status}${isTest ? ' (จำลอง)' : ''}`,
      ...payFields(o, isTest),
      serviceStatus: o.serviceStatus,
      autoDeliverError: o.autoDeliverError || '',
      slipBank: String(o.discordUserId || '') === cleanId ? o.slipBank : '',
      slipRef: String(o.discordUserId || '') === cleanId ? o.slipRef : '',
      delivered: o.status === 'delivered',
      deliveredItem: o.status === 'delivered' ? o.deliveredItem : null,
      createdAt: o.createdAt,
      // เส้นตายจ่ายของใบรอจ่ายจริง โชว์ในประวัติลูกค้าจะได้รู้ว่าต้อง
      // จ่ายต่อก่อนเมื่อไร ไม่ใช่กลับมาอีกวันแล้วใบหายเงียบ ช่องเดิม
      // expiresAt เก็บค่าเดียวกันไว้ให้หน้าเว็บรุ่นก่อนอ่านต่อได้
      expiresAt: isTest ? '' : orderPaymentDeadlineAt(o)
      };
    });
    let partial = false;
    let extraOrders = [];
    try {
      const extra = readUserExtraOrders(db, cleanId, { testDbPath: testOrdersDbPath, testDbPaths: testOrdersDbPaths, limit: 60 });
      partial = Boolean(extra.partial);
      extraOrders = [...extra.walletOrders, ...extra.testOrders];
    } catch {
      partial = true;
    }
    try {
      // ใบร้านปลายทางที่ยังทำรายการอยู่เอาให้ครบทุกใบ ส่วนใบปิดแล้ว
      // เอาใหม่สุดช่องละ 60 ใบพอ กันไฟล์สะสมใบเก่าเป็นพันใบดันใบค้างจ่าย
      // ใบอื่นตกเพดานรวมและทำให้ประวัติโหลดช้าโดยไม่จำเป็น
      const mineXm = bucket => Object.values(readXmJson(`orders_${bucket}`))
        .map(o => xmOrderForAdminList(o, bucket))
        .filter(o => o && String(o.discordUserId || '') === cleanId)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      extraOrders.push(
        ...mineXm('pending'),
        ...mineXm('success').slice(0, 60),
        ...mineXm('failed').slice(0, 60)
      );
    } catch {
      partial = true;
    }
    // ใบจากแหล่งอื่นปรับรูปให้หน้าเว็บใช้ชุดเดียวกับใบเว็บ
    // ไม่มีรหัสลับใบเสร็จและไม่มีของส่งมอบติดมา ปุ่มจ่ายต่อฝั่งเว็บ
    // กันใบพวกนี้ไว้แล้วเพราะจ่ายจบหรือเป็นใบจำลองตั้งแต่ต้นทาง
    const shapedExtra = extraOrders.map(o => ({
      ref: o.ref,
      receiptSecret: '',
      source: o.source,
      channel: o.channel || o.source,
      channelTh: o.channelTh || '',
      title: o.title,
      category: o.category,
      guildId: o.guildId || '',
      items: [],
      paymentMethod: '',
      price: o.price,
      fullPrice: o.price,
      paymentPlan: 'full',
      depositPaid: false,
      originalPrice: o.originalPrice ?? o.price,
      couponCode: '',
      discountAmount: 0,
      paidAmount: o.paidAmount || 0,
      giftDiscordId: '',
      giftMessage: '',
      refundedAt: '',
      isTest: Boolean(o.isTest),
      testReason: o.testReason || '',
      planInfo: null,
      status: o.status,
      statusTh: o.statusTh || '',
      ...payFields(o, Boolean(o.isTest)),
      serviceStatus: '',
      slipBank: '',
      slipRef: '',
      delivered: o.status === 'delivered',
      deliveredItem: null,
      createdAt: o.createdAt || '',
      expiresAt: ''
    }));
    // ใบค้างจ่ายจริงขึ้นก่อนใบปิดแล้วและใบจำลองเสมอ ลูกค้าเปิดประวัติ
    // ต้องเห็นใบที่ต้องจ่ายต่อพร้อมปุ่มทันที ไม่ต้องเลื่อนหาในกล่องรายการ
    return { orders: sortUserHistoryOrders(mergeAdminOrders([webOrders, shapedExtra], 200)), partial };
  }

  function listUserWebOrders(discordUserId) {
    return listUserOrderHistory(discordUserId).orders;
  }

  function createWebOrder(input) {
    sweepExpiredOrdersQuietly();
    const body = input || {};
    // แพ็กผูกเซิร์ฟไม่ระบุปลายทางต้องปฏิเสธก่อนตัวกันซ้ำ ไม่งั้นสั่งซ้ำแบบ
    // ไม่ระบุเซิร์ฟจะได้ใบเดิมกลับไปเงียบ ๆ ทั้งที่คำขอรอบนี้ไม่รู้ปลายทาง
    const requestedProductIds = Array.isArray(body.items) && body.items.length
      ? body.items.map(i => String(i?.productId || ''))
      : [String(body.productId || '')];
    if (requestedProductIds.some(id => GUILD_ENTITLEMENT_PRODUCT_IDS.includes(id))) {
      const noteGuild = String(body.note || '').match(/เซิร์ฟเวอร์ที่จะเปิดสิทธิ์:\s*(\d{15,22})\b/)
        || String(body.note || '').match(/(?:guild|เซิร์ฟ(?:เวอร์)?(?:\s*id)?)\s*[:#]\s*(\d{15,22})/i);
      const cleanGuild = /^\d{15,22}$/.test(String(body.guildId || '').replace(/\s+/g, ''))
        ? String(body.guildId).replace(/\s+/g, '')
        : (noteGuild ? noteGuild[1] : '');
      if (!cleanGuild) {
        const err = new Error('แพ็ก AI/แพ็กสมาชิกต้องระบุรหัสเซิร์ฟเวอร์ Discord ที่จะเปิดสิทธิ์ให้ก่อนสร้างออเดอร์ ไม่งั้นจ่ายแล้วเปิดโควตาให้ไม่ได้');
        err.code = 'GUILD_ID_REQUIRED';
        throw err;
      }
    }
    const key = normalizeOrderIdempotencyKey(body.idempotencyKey);
    const scope = `web:${String(body.discordUserId || '').trim() || 'guest'}`;
    const fingerprint = sha256Hex(JSON.stringify({
      items: Array.isArray(body.items) && body.items.length
        ? body.items.slice(0, 15).map(i => ({
          source: i?.source === 'decos' ? 'decos' : 'stock',
          productId: String(i?.productId || ''),
          decosName: String(i?.decosName || i?.title || '').trim(),
          decosPrice: i?.source === 'decos' ? Number(i?.decosPrice ?? i?.price) || 0 : 0
        }))
        : [{
          source: body.source === 'decos' ? 'decos' : 'stock',
          productId: String(body.productId || ''),
          decosName: String(body.decosName || '').trim(),
          decosPrice: body.source === 'decos' ? Number(body.decosPrice) || 0 : 0
        }],
      contact: String(body.contact || '').trim(),
      discordUserId: String(body.discordUserId || '').trim(),
      giftDiscordId: String(body.giftDiscordId || '').trim(),
      giftMessage: String(body.giftMessage || '').trim(),
      couponCode: normalizeCouponCode(body.couponCode),
      paymentPlan: String(body.paymentPlan || 'full'),
      referralCode: String(body.referralCode || '').trim(),
      guildId: String(body.guildId || '').replace(/\s+/g, ''),
      note: String(body.note || '').trim(),
      isTest: Boolean(body.isTest || body.testMode)
    }));
    // ไม่มีคีย์แต่ยืนยันตัวผู้ซื้อแล้ว (Discord interaction / session เว็บ)
    // ใช้ตัวกันซ้ำระยะสั้นแทน แขกไม่ยืนยันตัวต้องมีคีย์จากหน้าเว็บเท่านั้น
    const implicitDedupe = Boolean(body.verifiedDiscord)
      && /^\d{15,22}$/.test(String(body.discordUserId || '').trim());
    // ลายนิ้วมือกันซ้ำไม่เอาชื่อติดต่อ/หมายเหตุ เพราะหลังล็อกอินชื่อจะเปลี่ยนเอง
    const implicitFingerprint = sha256Hex(JSON.stringify({
      items: Array.isArray(body.items) && body.items.length
        ? body.items.slice(0, 15).map(i => String(i?.productId || '')).sort()
        : [String(body.productId || '')],
      discordUserId: String(body.discordUserId || '').trim(),
      giftDiscordId: String(body.giftDiscordId || '').trim(),
      couponCode: normalizeCouponCode(body.couponCode),
      paymentPlan: String(body.paymentPlan || 'full'),
      isTest: Boolean(body.isTest || body.testMode)
    }));
    const order = withImmediateTx(() => {
      const existing = findIdempotentOrder(scope, key, fingerprint)
        || (implicitDedupe ? findImplicitDuplicateOrder(scope, implicitFingerprint, body.guildId) : null);
      if (existing) return existing;
      const created = createWebOrderInner(body);
      saveIdempotentOrder(scope, key, fingerprint, created.ref);
      if (implicitDedupe) saveImplicitOrder(scope, implicitFingerprint, created.ref);
      return created;
    });
    syncOrdersJsonMirror();
    return order;
  }

  function createWebOrderInner({ productId, source, items: rawItems, contact, discordUserId, verifiedDiscord = false, note, guildId = '', decosName, decosPrice, serverVerifiedPrice = false, couponCode, giftDiscordId = '', giftMessage = '', referralCode = '', paymentPlan = 'full', isTest = false, testMode = false, testReason = '' }) {
    const cleanContact = String(contact || '').trim().slice(0, 80);
    if (!cleanContact) throw new Error('ใส่ชื่อ Discord หรือช่องทางติดต่อหน่อย');

    const rawId = String(discordUserId || '').trim();
    const cleanDiscordId = rawId ? rawId.replace(/\s+/g, '') : '';
    if (cleanDiscordId && !/^\d{15,22}$/.test(cleanDiscordId)) {
      throw new Error('Discord User ID ต้องเป็นตัวเลข 15–22 หลัก');
    }

    const cleanGiftId = String(giftDiscordId || '').replace(/\s+/g, '');
    if (cleanGiftId && !/^\d{15,22}$/.test(cleanGiftId)) {
      throw new Error('Discord User ID ของเพื่อน (Gift) ต้องเป็นตัวเลข 15–22 หลัก');
    }
    const cleanGiftMsg = String(giftMessage || '').trim().slice(0, 200);

    const inputItems = Array.isArray(rawItems) && rawItems.length
      ? rawItems.slice(0, 15)
      : [{ source, productId, decosName, decosPrice, serverVerifiedPrice }];

    const normalizedItems = [];
    const stockUseCounter = new Map();
    const limitedStockUse = new Map();
    let originalPrice = 0;

    for (const raw of inputItems) {
      const itemSource = raw?.source === 'decos' ? 'decos' : 'stock';
      if (itemSource === 'decos') {
        if (!raw?.serverVerifiedPrice) {
          throw new Error('เช็กราคากรอบโปรไฟล์จากเซิร์ฟไม่ได้ ลองสั่งซื้อใหม่หน่อย');
        }
        const title = String(raw.decosName || raw.title || '').trim().slice(0, 120);
        const price = Math.round(Number(raw.decosPrice ?? raw.price) * 100) / 100;
        const pid = String(raw.productId || '').trim().slice(0, 80);
        if (!title || !pid || !Number.isFinite(price) || price < 1 || price > 50000) {
          throw new Error('ข้อมูลสินค้า DeCoS ไม่ถูกต้อง');
        }
        normalizedItems.push({ source: 'decos', productId: pid, title, category: 'decos', price, roleId: '' });
        originalPrice += price;
      } else {
        const pid = String(raw?.productId || '').trim();
        const prod = mapStockRow(db.prepare('SELECT * FROM stock_products WHERE id = ?').get(pid) || {});
        if (!prod.id) throw new Error('ไม่พบสินค้าในคลัง');
        const nextCount = (stockUseCounter.get(prod.id) || 0) + 1;
        stockUseCounter.set(prod.id, nextCount);
        if (!prod.unlimited) {
          limitedStockUse.set(prod.id, nextCount);
          // นับเฉพาะของที่ยังไม่ถูกออเดอร์รอจ่ายอื่นจองไว้ กันขายเกินชิ้นสุดท้าย
          const available = (Array.isArray(prod.items) ? prod.items.length : 0) - reservedStockQty(prod.id);
          if (available < nextCount) {
            throw new Error(`สินค้า "${prod.title}" มีในสต็อกไม่เพียงพอ`);
          }
        }
        const unitPrice = prod.effectivePrice ?? prod.price;
        normalizedItems.push({
          source: 'stock',
          productId: prod.id,
          title: prod.title,
          category: prod.category,
          price: unitPrice,
          roleId: String(prod.roleId || ''),
          warrantyDays: prod.warrantyDays || 0
        });
        originalPrice += unitPrice;
      }
    }

    originalPrice = Math.round(originalPrice * 100) / 100;
    const hasDecos = normalizedItems.some(i => i.source === 'decos');
    const hasStock = normalizedItems.some(i => i.source === 'stock');
    const orderSource = hasDecos && !hasStock ? 'decos' : (hasDecos && hasStock ? 'cart' : 'stock');
    const primary = normalizedItems[0];
    const itemTitle = normalizedItems.length === 1
      ? primary.title
      : `${primary.title} (+${normalizedItems.length - 1} รายการ)`;
    const category = normalizedItems.length === 1 ? primary.category : (hasDecos ? 'decos' : 'stock');
    const roleId = normalizedItems.map(i => i.roleId).find(Boolean) || '';

    let netFullPrice = originalPrice;
    let appliedCoupon = '';
    let appliedRealCoupon = '';
    let discountAmount = 0;
    const cleanCoupon = normalizeCouponCode(couponCode);
    if (cleanCoupon) {
      const calc = previewCoupon({ code: cleanCoupon, price: originalPrice, guildId: '', isTest: Boolean(isTest || testMode) });
      if (!calc.valid) throw new Error(calc.reason);
      netFullPrice = calc.finalPrice;
      appliedCoupon = calc.code;
      appliedRealCoupon = calc.code;
      discountAmount = calc.discountAmount;
      // ยังไม่เผาคูปองตอนสร้างออเดอร์ จองสิทธิ์ไว้ก่อน เผาตอนจ่ายสำเร็จเท่านั้น
    } else if (originalPrice > 1) {
      const loyaltyDisc = verifiedDiscord && cleanDiscordId
        ? computeLoyaltyDiscount(originalPrice, getUserLoyalty(cleanDiscordId).totalSpent)
        : { applied: false, discountAmount: 0, finalPrice: originalPrice, code: '' };
      const bundleDisc = normalizedItems.length >= 2
        ? computeBundleDiscount(normalizedItems.map(i => i.price))
        : { applied: false, discountAmount: 0, finalPrice: originalPrice, code: '' };
      const chosen = bundleDisc.applied && bundleDisc.discountAmount >= (loyaltyDisc.discountAmount || 0)
        ? bundleDisc
        : loyaltyDisc;
      if (chosen.applied) {
        netFullPrice = chosen.finalPrice;
        appliedCoupon = chosen.code;
        discountAmount = chosen.discountAmount;
      }
    }

    // เซิร์ฟปลายทางของสิทธิ์: ช่อง guildId ตรง ๆ ก่อน รองลงมาคือหมายเหตุแบบ
    // "guild:<รหัส>" จากร้านในแชทเดิม ไม่เดาจากเลขลอย ๆ ในหมายเหตุ
    // (เลขนั้นอาจเป็นรหัสผู้ใช้/ผู้รับกรอบ เปิดโควตาให้ผิดเซิร์ฟเงียบ ๆ)
    const noteGuild = String(note || '').match(/เซิร์ฟเวอร์ที่จะเปิดสิทธิ์:\s*(\d{15,22})\b/)
      || String(note || '').match(/(?:guild|เซิร์ฟ(?:เวอร์)?(?:\s*id)?)\s*[:#]\s*(\d{15,22})/i);
    const cleanGuildId = /^\d{15,22}$/.test(String(guildId || '').replace(/\s+/g, ''))
      ? String(guildId).replace(/\s+/g, '')
      : (noteGuild ? noteGuild[1] : '');
    if (String(guildId || '').trim() && !cleanGuildId) {
      const err = new Error('รหัสเซิร์ฟเวอร์ Discord ต้องเป็นตัวเลข 15–22 หลัก เช็กอีกครั้งก่อนสร้างออเดอร์');
      err.code = 'GUILD_ID_INVALID';
      throw err;
    }
    if (normalizedItems.some(i => GUILD_ENTITLEMENT_PRODUCT_IDS.includes(i.productId)) && !cleanGuildId) {
      const err = new Error('แพ็ก AI/แพ็กสมาชิกต้องระบุรหัสเซิร์ฟเวอร์ Discord ที่จะเปิดสิทธิ์ให้ก่อนสร้างออเดอร์ ไม่งั้นจ่ายแล้วเปิดโควตาให้ไม่ได้');
      err.code = 'GUILD_ID_REQUIRED';
      throw err;
    }

    const hasService = normalizedItems.some(i => i.category === 'service' || SERVICE_PRODUCT_IDS.has(i.productId));
    const depositSpec = hasService
      ? computeServiceDepositAmount(netFullPrice, paymentPlan)
      : { plan: 'full', fullPrice: netFullPrice, initialCharge: netFullPrice, remainingAfterDeposit: 0 };

    const refLookup = referralCode ? ext.resolveReferrerByCode(referralCode, cleanDiscordId) : null;
    const now = new Date().toISOString();
    const order = {
      ref: newOrderRef(), // เลขกลางชุดเดียวทุกทางซื้อ Discord กับแอดมินเห็นเลขเดียวกัน
      receiptSecret: crypto.randomBytes(16).toString('hex'),
      source: orderSource,
      productId: primary.productId,
      title: itemTitle.slice(0, 120),
      category,
      roleId,
      guildId: cleanGuildId,
      items: normalizedItems,
      paymentMethod: 'voucher',
      price: depositSpec.initialCharge,
      fullPrice: depositSpec.fullPrice,
      paymentPlan: depositSpec.plan,
      isTest: Boolean(isTest || testMode),
      testReason: (isTest || testMode) ? String(testReason || 'สร้างในโหมดจำลอง').slice(0, 160) : '',
      depositPaid: 0,
      originalPrice,
      couponCode: appliedCoupon,
      discountAmount,
      paidAmount: 0,
      voucherCodes: [],
      contact: cleanContact,
      discordUserId: cleanDiscordId,
      giftDiscordId: cleanGiftId,
      giftMessage: cleanGiftMsg,
      referralCode: refLookup?.code || '',
      referrerDiscordId: refLookup?.discordUserId || '',
      refundedAt: '',
      note: String(note || '').trim().slice(0, 300),
      status: 'pending_payment',
      serviceStatus: hasService ? 'queued' : '',
      slipImageUrl: '',
      slipRef: '',
      slipBank: '',
      slipAmount: 0,
      autoDeliverError: '',
      deliveredItem: null,
      createdAt: now,
      updatedAt: now
    };

    db.prepare(`
      INSERT INTO web_orders
        (ref, receipt_secret, source, product_id, title, category, role_id, guild_id, price, original_price, coupon_code, discount_amount, paid_amount, voucher_codes_json, contact, discord_user_id, gift_discord_id, gift_message, referral_code, referrer_discord_id, payment_plan, is_test, test_reason, deposit_paid, full_price, refunded_at, note, status, service_status, auto_deliver_error, delivered_item, items_json, payment_method, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      order.ref,
      order.receiptSecret,
      order.source,
      order.productId,
      order.title,
      order.category,
      order.roleId,
      order.guildId,
      order.price,
      order.originalPrice,
      order.couponCode,
      order.discountAmount,
      0,
      '[]',
      order.contact,
      order.discordUserId,
      order.giftDiscordId,
      order.giftMessage,
      order.referralCode,
      order.referrerDiscordId,
      order.paymentPlan,
      order.isTest ? 1 : 0,
      order.testReason,
      0,
      order.fullPrice,
      '',
      order.note,
      order.status,
      order.serviceStatus,
      '',
      null,
      JSON.stringify(order.items),
      order.paymentMethod,
      now,
      now
    );

    insertOrderReservations(order.ref, limitedStockUse, appliedRealCoupon, now);
    return order;
  }

  function createGuildRoleOrder(input) {
    sweepExpiredOrdersQuietly();
    const body = input || {};
    const key = normalizeOrderIdempotencyKey(body.idempotencyKey);
    const scope = `guild:${String(body.guildId || '').trim()}:${String(body.discordUserId || '').trim() || 'guest'}`;
    const fingerprint = sha256Hex(JSON.stringify({
      guildId: String(body.guildId || '').trim(),
      roleId: String(body.roleId || '').trim(),
      contact: String(body.contact || '').trim(),
      discordUserId: String(body.discordUserId || '').trim(),
      couponCode: normalizeCouponCode(body.couponCode),
      note: String(body.note || '').trim()
    }));
    const implicitDedupe = Boolean(body.verifiedDiscord)
      && /^\d{15,22}$/.test(String(body.discordUserId || '').trim());
    const implicitFingerprint = sha256Hex(JSON.stringify({
      guildId: String(body.guildId || '').trim(),
      roleId: String(body.roleId || '').trim(),
      discordUserId: String(body.discordUserId || '').trim(),
      couponCode: normalizeCouponCode(body.couponCode)
    }));
    const order = withImmediateTx(() => {
      const existing = findIdempotentOrder(scope, key, fingerprint)
        || (implicitDedupe ? findImplicitDuplicateOrder(scope, implicitFingerprint) : null);
      if (existing) return existing;
      const created = createGuildRoleOrderInner(body);
      saveIdempotentOrder(scope, key, fingerprint, created.ref);
      if (implicitDedupe) saveImplicitOrder(scope, implicitFingerprint, created.ref);
      return created;
    });
    syncOrdersJsonMirror();
    return order;
  }

  function createGuildRoleOrderInner({ guildId, roleId, contact, discordUserId, note = '', couponCode = '' }) {
    const cleanGuildId = String(guildId || '').trim();
    const cleanRoleId = String(roleId || '').trim();
    if (!/^\d{15,22}$/.test(cleanGuildId) || !/^\d{15,22}$/.test(cleanRoleId)) {
      throw new Error('ข้อมูลเซิร์ฟเวอร์หรือยศไม่ถูกต้อง');
    }
    const cleanContact = String(contact || '').trim().slice(0, 80);
    if (!cleanContact) throw new Error('ใส่ชื่อ Discord หรือช่องทางติดต่อหน่อย');

    const rawId = String(discordUserId || '').trim();
    const cleanDiscordId = rawId ? rawId.replace(/\s+/g, '') : '';
    if (cleanDiscordId && !/^\d{15,22}$/.test(cleanDiscordId)) {
      throw new Error('Discord User ID ต้องเป็นตัวเลข 15–22 หลัก');
    }

    const gs = getGuildSettings(cleanGuildId);
    const roleItem = (gs.roleShopItems || []).find(r => String(r.roleId) === cleanRoleId);
    if (!roleItem || Number(roleItem.price) <= 0) {
      throw new Error('ไม่พบรายการยศนี้ในร้านค้าของเซิร์ฟเวอร์');
    }

    const originalPrice = Math.round(Number(roleItem.price) * 100) / 100;
    let finalPrice = originalPrice;
    let appliedCoupon = '';
    let discountAmount = 0;
    const cleanCoupon = normalizeCouponCode(couponCode);
    if (cleanCoupon) {
      const calc = previewCoupon({ code: cleanCoupon, price: originalPrice, guildId: cleanGuildId, isTest: Boolean(gs.testMode) });
      if (!calc.valid) throw new Error(calc.reason);
      finalPrice = calc.finalPrice;
      appliedCoupon = calc.code;
      discountAmount = calc.discountAmount;
      // จองสิทธิ์คูปองยศไว้ก่อน เผาตอนจ่ายสำเร็จเท่านั้นเหมือนร้านหลัก
    }

    // เซิร์ฟยังไม่ตั้งเบอร์รับเงิน: สลิปกับซองจ่ายไม่ได้ เพราะไม่มีบัญชี
    // ของเซิร์ฟให้เงินเข้า ห้ามชี้เงินไปบัญชีร้านหลักแทนเด็ดขาด
    // แต่เงินในกระเป๋าเซิร์ฟจ่ายได้เลย และเงินกระเป๋าเว็บโอนเข้ามาได้
    // สองยอดรวมกันพอจ่ายและรู้ตัวผู้ซื้อ ถึงสร้างใบให้จ่ายทางกระเป๋าได้
    // ยกเว้นโหมดจำลอง: สร้างใบเพื่อส่งสลิปจำลองได้เลย ไม่มีเงินจริง
    if (!gs.testMode && !isGuildReceiverPhone(gs.walletPhone)) {
      let payableByWallet = false;
      if (/^\d{15,22}$/.test(cleanDiscordId)) {
        try {
          const balances = getWalletBalances(cleanGuildId, cleanDiscordId);
          payableByWallet = balances.guildSatang + balances.webSatang >= toSatang(finalPrice);
        } catch {}
      }
      if (!payableByWallet) {
        const err = new Error('เซิร์ฟเวอร์นี้ยังไม่ได้ตั้งเบอร์รับเงินของตัวเอง จ่ายด้วยสลิปหรือซองอั่งเปาไม่ได้ตอนนี้ มีเงินในกระเป๋าเซิร์ฟหรือกระเป๋าเว็บพอจ่ายก็ซื้อได้เลย ส่วนเบอร์รับเงินเจ้าของเซิร์ฟต้องตั้งเอง');
        err.code = PAYOUT_NOT_CONFIGURED_CODE;
        throw err;
      }
    }

    const durationDays = Math.min(365, Math.max(0, Math.round(Number(roleItem.durationDays) || 0)));
    const now = new Date().toISOString();
    const items = [
      {
        source: 'guild_role',
        productId: cleanRoleId,
        guildId: cleanGuildId,
        title: roleItem.title,
        category: 'vip',
        price: originalPrice,
        roleId: cleanRoleId,
        durationDays
      }
    ];
    const order = {
      ref: newOrderRef(), // เลขกลางชุดเดียวทุกทางซื้อ Discord กับแอดมินเห็นเลขเดียวกัน
      receiptSecret: crypto.randomBytes(16).toString('hex'),
      source: 'guild_role',
      productId: cleanRoleId,
      title: `ยศ ${roleItem.title}`.slice(0, 120),
      category: 'vip',
      roleId: cleanRoleId,
      guildId: cleanGuildId,
      items,
      paymentMethod: 'voucher',
      isTest: Boolean(gs.testMode),
      testReason: gs.testMode ? 'เซิร์ฟเวอร์เปิดโหมดจำลองอยู่ตอนสร้างออเดอร์' : '',
      price: finalPrice,
      originalPrice,
      couponCode: appliedCoupon,
      discountAmount,
      paidAmount: 0,
      voucherCodes: [],
      contact: cleanContact,
      discordUserId: cleanDiscordId,
      note: String(note || `Guild:${cleanGuildId}`).trim().slice(0, 300),
      status: 'pending_payment',
      serviceStatus: '',
      slipImageUrl: '',
      slipRef: '',
      slipBank: '',
      slipAmount: 0,
      autoDeliverError: '',
      deliveredItem: null,
      createdAt: now,
      updatedAt: now
    };

    db.prepare(`
      INSERT INTO web_orders
        (ref, receipt_secret, source, product_id, title, category, role_id, guild_id, price, original_price, coupon_code, discount_amount, paid_amount, voucher_codes_json, contact, discord_user_id, note, status, service_status, auto_deliver_error, delivered_item, items_json, payment_method, is_test, test_reason, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      order.ref,
      order.receiptSecret,
      order.source,
      order.productId,
      order.title,
      order.category,
      order.roleId,
      cleanGuildId,
      order.price,
      order.originalPrice,
      order.couponCode,
      order.discountAmount,
      0,
      '[]',
      order.contact,
      order.discordUserId,
      order.note,
      order.status,
      '',
      '',
      null,
      JSON.stringify(order.items),
      order.paymentMethod,
      order.isTest ? 1 : 0,
      order.testReason,
      now,
      now
    );

    insertOrderReservations(order.ref, new Map(), appliedCoupon, now);
    return order;
  }

  function safeMatchSecret(a, b) {
    if (!a || !b) return false;
    const ba = Buffer.from(String(a));
    const bb = Buffer.from(String(b));
    return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
  }

  function getPublicOrderByRef(ref, secret = '', requesterDiscordId = '') {
    const o = getOrderRaw(ref);
    if (!o) return null;
    const ownerMatch = Boolean(requesterDiscordId && (
      (o.discordUserId && String(requesterDiscordId) === String(o.discordUserId)) ||
      (o.giftDiscordId && String(requesterDiscordId) === String(o.giftDiscordId))
    ));
    const secretMatch = safeMatchSecret(secret, o.receiptSecret);
    // ใบแขกที่ยังไม่ผูกบัญชี พิสูจน์รหัสใบเสร็จผ่านและล็อกอินอยู่
    // ผูกเข้าบัญชีนั้นเลย ประวัติจะเห็นใบนี้ข้ามเครื่อง ไม่ใช่เฉพาะ
    // เครื่องที่บันทึกเลขไว้ ใบที่มีเจ้าของแล้วห้ามแย่งผูกทับ
    let boundNow = false;
    if (secretMatch && requesterDiscordId && !o.discordUserId && !o.giftDiscordId) {
      try {
        const out = db.prepare(
          "UPDATE web_orders SET discord_user_id = ? WHERE ref = ? AND (discord_user_id IS NULL OR discord_user_id = '')"
        ).run(String(requesterDiscordId), o.ref);
        boundNow = Number(out?.changes || 0) > 0;
        if (boundNow) o.discordUserId = String(requesterDiscordId);
      } catch {}
    }
    const authorized = secretMatch || ownerMatch || boundNow;
    if (!authorized) {
      // รหัสออเดอร์สั้นอย่างเดียวห้ามหลุดข้อมูลลูกค้า/สินค้า/ยอด ต้องมี รหัสลับใบเสร็จ
      // หรือเป็นเจ้าของออเดอร์ที่ล็อกอิน Discord ตรงกันเท่านั้น
      return {
        ref: o.ref,
        authorized: false,
        status: o.status,
        createdAt: o.createdAt,
        delivered: o.status === 'delivered',
        deliveredItem: null,
        needsSecretForKey: o.status === 'delivered' && Boolean(o.deliveredItem)
      };
    }
    return {
      ref: o.ref,
      authorized: true,
      // เจ้าของใบตัวจริงที่ล็อกอินตรงกัน หน้าเว็บใช้รวมใบจากลิงก์ตรง
      // เข้าประวัติของบัญชีนี้ทันที คนเปิดด้วยรหัสลับอย่างเดียวไม่รวม
      ownerMatch: ownerMatch || boundNow,
      source: o.source,
      title: o.title,
      category: o.category,
      guildId: o.guildId,
      items: o.items,
      paymentMethod: o.paymentMethod,
      price: o.price,
      fullPrice: o.fullPrice,
      paymentPlan: o.paymentPlan,
      depositPaid: o.depositPaid,
      originalPrice: o.originalPrice,
      couponCode: o.couponCode,
      discountAmount: o.discountAmount,
      paidAmount: Number(o.paidAmount || 0),
      giftDiscordId: o.giftDiscordId,
      giftMessage: o.giftMessage,
      refundedAt: o.refundedAt,
      isTest: isTestOrder(o),
      planInfo: orderPlanInfo(o),
      status: o.status,
      serviceStatus: o.serviceStatus,
      slipBank: o.slipBank,
      slipRef: o.slipRef,
      createdAt: o.createdAt,
      // เส้นตายจ่ายใบจริง หน้าเช็กออเดอร์/จ่ายต่อโชว์วันเวลาและเวลาเหลือ
      paymentDeadlineAt: orderPaymentDeadlineAt(o),
      delivered: o.status === 'delivered',
      deliveredItem: authorized && o.status === 'delivered' ? o.deliveredItem : null,
      needsSecretForKey: o.status === 'delivered' && Boolean(o.deliveredItem) && !authorized
    };
  }

  function canAutoDeliverOrder(ref) {
    sweepExpiredOrdersQuietly();
    const order = getOrderRaw(ref);
    if (!order) return { ok: false, status: 404, error: 'ไม่พบออเดอร์นี้' };
    if (order.status === 'delivered' || order.status === 'cancelled') {
      return { ok: false, status: 400, error: 'ออเดอร์นี้ปิดไปแล้วหรือถูกยกเลิก' };
    }
    const items = Array.isArray(order.items) && order.items.length
      ? order.items
      : [{ source: order.source, productId: order.productId }];
    const stockNeeded = new Map();
    for (const it of items) {
      if (it.source !== 'decos' && it.source !== 'guild_role') {
        stockNeeded.set(it.productId, (stockNeeded.get(it.productId) || 0) + 1);
      }
    }
    for (const [pid, qty] of stockNeeded.entries()) {
      const row = db.prepare('SELECT * FROM stock_products WHERE id = ?').get(pid);
      if (!row) return { ok: false, status: 404, error: 'ไม่พบสินค้าในสต็อกแล้ว' };
      const prod = mapStockRow(row);
      // ของที่ออเดอร์นี้จองไว้เองนับเป็นของมัน ของที่ออเดอร์อื่นจองห้ามแตะ
      const availableForThis = (Array.isArray(prod.items) ? prod.items.length : 0) - reservedStockQty(pid, order.ref);
      if (!prod.unlimited && availableForThis < qty) {
        return { ok: false, status: 409, error: `สินค้า "${prod.title}" หมดสต็อกแล้ว (ยังไม่ได้ตัดเงิน)` };
      }
    }
    return { ok: true, order };
  }

  function deliverStockItemsForOrder(order) {
    const items = Array.isArray(order.items) && order.items.length
      ? order.items
      : [{ source: order.source, productId: order.productId, title: order.title, roleId: order.roleId }];
    const lines = [];
    const grantedRoles = [];
    let hasDecos = false;
    let stockChanged = false;

    // เช็กของจำกัดจำนวนให้ครบก่อนตัดชิ้นแรก ของไม่พอต้องหยุดทั้งใบ
    // ไม่ใช่รับเงินแล้วส่งของขาดเงียบ ๆ เหมือนเดิม
    const needed = new Map();
    for (const it of items) {
      if (it.source === 'decos' || it.source === 'guild_role') continue;
      needed.set(it.productId, (needed.get(it.productId) || 0) + 1);
    }
    for (const [pid, qty] of needed.entries()) {
      const row = db.prepare('SELECT * FROM stock_products WHERE id = ?').get(pid);
      if (!row) throw new Error('ไม่เจอสินค้าในสต็อกแล้ว ทักแอดมินก่อนจ่ายเงินนะ');
      const prod = mapStockRow(row);
      if (!prod.unlimited && (!Array.isArray(prod.items) || prod.items.length < qty)) {
        throw new Error(`สินค้า "${prod.title}" หมดสต็อกแล้ว (ยังไม่ได้ตัดเงิน)`);
      }
    }

    for (const it of items) {
      if (it.source === 'decos') {
        hasDecos = true;
        continue;
      }
      if (it.source === 'guild_role') {
        const effectiveRole = String(it.roleId || order.roleId || '').trim();
        if (effectiveRole) grantedRoles.push(effectiveRole);
        lines.push(`${it.title}: อนุมัติยศ (Role ${effectiveRole || '-'}) แล้ว`);
        continue;
      }
      const row = db.prepare('SELECT * FROM stock_products WHERE id = ?').get(it.productId);
      const prod = row ? mapStockRow(row) : null;
      const effectiveRole = prod?.roleId || it.roleId || '';
      if (effectiveRole) grantedRoles.push(String(effectiveRole));

      if (prod && !prod.unlimited && Array.isArray(prod.items) && prod.items.length > 0) {
        const key = prod.items.shift();
        db.prepare('UPDATE stock_products SET items_json = ?, updated_at = ? WHERE id = ?')
          .run(JSON.stringify(prod.items), new Date().toISOString(), prod.id);
        consumeStockReservation(order.ref, prod.id);
        stockChanged = true;
        lines.push(items.length > 1 ? `${prod.title}: ${key}` : key);
      } else if (prod?.unlimited) {
        lines.push(effectiveRole && order.discordUserId
          ? `${prod.title}: เปิดสิทธิ์ VIP (Role ${effectiveRole}) แล้ว`
          : `${prod.title}: เปิดสิทธิ์บริการสำเร็จ`);
      }
    }
    if (stockChanged) syncStockJsonMirror();

    return {
      hasDecos,
      nextStatus: hasDecos ? 'paid' : (lines.length ? 'delivered' : 'paid'),
      deliveredItem: lines.length ? lines.join('\n') : order.deliveredItem,
      roleId: grantedRoles[0] || order.roleId || '',
      grantedRoles
    };
  }

  function recordVoucherOrderPayment(ref, amount, code, method = 'voucher') {
    const updated = withImmediateTx(() => recordVoucherOrderPaymentInner(ref, amount, code, method));
    syncOrdersJsonMirror();
    if (updated && !updated.duplicate && (updated.status === 'paid' || updated.status === 'delivered')) {
      try { ext.applyReferralPayoutIfEligible(updated); } catch {}
    }
    return updated;
  }

  function recordVoucherOrderPaymentInner(ref, amount, code, method = 'voucher') {
    const order = getOrderRaw(ref);
    if (!order) throw new Error('ไม่พบออเดอร์นี้');
    // สลิปจำลองห้ามแปลงเป็นยอดจ่ายจริง และใบที่รอตัดสินสลิปจำลอง
    // ห้ามจ่ายจริงทับจนส่งของจริง/เผาคูปอง ต้องอนุมัติ ปฏิเสธ หรือปล่อยหมดอายุก่อน
    if (isSimulatedSlipRef(code) || isSimulatedSlipRef(order.slipRef)) {
      throw new Error('ออเดอร์นี้อยู่ในวงสลิปจำลอง จ่ายเงินจริงทับไม่ได้ อนุมัติหรือปฏิเสธสลิปจำลองก่อน');
    }
    // รหัสจ่ายเดิม (ซอง/สลิป) ปิดออเดอร์ใบเดิมซ้ำไม่ได้ คืนใบเดิมให้โชว์ผลเดิม
    // รหัส WALLET: ใช้ซ้ำทุกงวดมัดจำโดยตั้งใจ จึงไม่นับในตัวกันซ้ำนี้
    const payCode = String(code || '').trim();
    if (payCode && !payCode.startsWith('WALLET')) {
      const ownCodes = Array.isArray(order.voucherCodes) ? order.voucherCodes : [];
      if (ownCodes.includes(payCode)) return { ...order, duplicate: true };
      const others = db.prepare(
        "SELECT ref, voucher_codes_json FROM web_orders WHERE ref <> ? AND voucher_codes_json LIKE ?"
      ).all(order.ref, `%${payCode.replace(/[%_]/g, '')}%`);
      for (const row of others) {
        let codes = [];
        try { codes = JSON.parse(row.voucher_codes_json || '[]'); } catch {}
        if (Array.isArray(codes) && codes.includes(payCode)) {
          throw new Error('รหัสจ่ายนี้ใช้กับออเดอร์อื่นไปแล้ว ใช้ซ้ำไม่ได้');
        }
      }
    }
    if (order.status === 'delivered' || order.status === 'cancelled') {
      throw new Error('ออเดอร์นี้ปิดไปแล้วหรือถูกยกเลิก');
    }

    const nextPaid = Number(((Number(order.paidAmount) || 0) + Number(amount || 0)).toFixed(2));
    const voucherCodes = Array.isArray(order.voucherCodes) ? [...order.voucherCodes] : [];
    if (code) voucherCodes.push(code);
    let nextStatus = order.status;
    let deliveredItem = order.deliveredItem;
    let roleId = order.roleId;
    let nextPrice = Number(order.price || 0);
    let nextDepositPaid = order.depositPaid ? 1 : 0;

    if (order.paymentPlan === 'deposit_50' && !order.depositPaid && nextPaid >= Number(order.price || 0)) {
      nextDepositPaid = 1;
      if (Number(order.fullPrice || 0) > nextPaid) {
        nextPrice = Number(order.fullPrice);
        nextStatus = 'paid';
        deliveredItem = `จ่ายมัดจำ ฿${nextPaid} แล้ว (ค้างจ่ายงวดสุดท้าย ฿${Math.round((nextPrice - nextPaid) * 100) / 100})`;
      } else {
        const deliv = deliverStockItemsForOrder(order);
        nextStatus = deliv.nextStatus;
        deliveredItem = deliv.deliveredItem;
        roleId = deliv.roleId;
      }
    } else if (nextPaid >= nextPrice) {
      const deliv = deliverStockItemsForOrder(order);
      nextStatus = deliv.nextStatus;
      deliveredItem = deliv.deliveredItem;
      roleId = deliv.roleId;
    }

    const now = new Date().toISOString();
    const paidWithTestLabel = hasTestLabel(code) || hasTestLabel(method);
    const nextIsTest = isTestOrder(order) || paidWithTestLabel;
    const nextTestReason = order.testReason || (paidWithTestLabel ? 'จ่ายด้วยเครดิตจำลอง (ไม่มีเงินจริง)' : '');
    const upd = db.prepare(`
      UPDATE web_orders
      SET price = ?, deposit_paid = ?, paid_amount = ?, voucher_codes_json = ?, role_id = ?, status = ?, delivered_item = ?, payment_method = ?, is_test = ?, test_reason = ?, updated_at = ?
      WHERE ref = ? AND status NOT IN ('delivered', 'cancelled')
    `).run(nextPrice, nextDepositPaid, nextPaid, JSON.stringify(voucherCodes), roleId, nextStatus, deliveredItem, method, nextIsTest ? 1 : 0, nextTestReason, now, order.ref);
    if (upd.changes === 0) {
      throw new Error('ออเดอร์นี้จ่ายหรือทำรายการไปแล้ว');
    }

    // จ่ายสำเร็จ (ครบ หรือมัดจำครบจนเป็น paid) ถึงเผาคูปอง จ่ายบางส่วนยังแค่จองไว้
    if (nextStatus === 'paid' || nextStatus === 'delivered' || nextDepositPaid) {
      burnCouponForOrder(order.ref);
    }
    return getOrderRaw(order.ref);
  }

  // ประวัติตามหลังการปรับยอด: adjustBotBalance เขียนแถวประวัติพร้อมยอดไปแล้ว
  // ฟังก์ชันนี้เติม kind/ref/note ลงแถวเดิมเมื่อยอดตรงกัน ไม่สร้างแถวซ้ำ
  // ต้องหาแถวเดิมจากฐานข้อมูลตรง ๆ ไม่พึ่งความจำในโปรเซสอย่างเดียว เพราะ
  // ปรับยอดกับบันทึกประวัติอาจมาจากคนละโปรเซส (เว็บ/บอท) หรือมีรายการอื่น
  // แทรกกลาง ไม่งั้นแถวเช็กอินจะค้างเป็น wallet_credit ไม่มีโน้ต หรือซ้ำสองแถว
  function recordWalletTransaction({ discordUserId, kind = 'topup', amount = 0, balanceAfter = 0, ref = '', note = '', idempotencyKey = '' }) {
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return null;
    const amountSatang = toSatang(amount);
    const balanceAfterSatang = toSatang(balanceAfter);
    if (!idempotencyKey) {
      try {
        const generic = db.prepare(`
          SELECT id FROM wallet_transactions
          WHERE discord_user_id = ? AND amount_satang = ? AND balance_after_satang = ?
            AND kind IN ('wallet_credit', 'wallet_debit', 'adjust') AND COALESCE(ref, '') = ''
          ORDER BY id DESC LIMIT 1
        `).get(cleanId, amountSatang, balanceAfterSatang);
        if (generic) {
          db.prepare('UPDATE wallet_transactions SET kind = ?, ref = ?, note = ? WHERE id = ?')
            .run(String(kind || 'topup').slice(0, 24), String(ref || '').slice(0, 80),
              String(note || '').slice(0, 200), generic.id);
          return true;
        }
      } catch { /* ตารางยังไม่พร้อม ให้ทางเดิมด้านล่างตัดสิน */ }
    }
    wallet.recordTransaction({
      userId: cleanId,
      kind,
      amountSatang,
      balanceAfterSatang,
      ref,
      note,
      idempotencyKey
    });
    return true;
  }

  const WALLET_KIND_LABELS_TH = {
    checkin: 'โบนัสเช็กอินรายวัน',
    topup: 'เติมเงินเข้ากระเป๋า',
    purchase: 'จ่ายคำสั่งซื้อ',
    purchase_refund: 'คืนเงินคำสั่งซื้อ',
    refund: 'คืนเงินเข้ากระเป๋า',
    review_credit: 'เครดิตรีวิว',
    admin_credit: 'แอดมินเติมเครดิต',
    admin_debit: 'แอดมินหักเครดิต',
    opening_balance: 'ยอดยกมา',
    wallet_credit: 'เงินเข้ากระเป๋า',
    wallet_debit: 'เงินออกจากกระเป๋า',
    adjust: 'ปรับยอดกระเป๋า'
  };

  function listWalletTransactions(discordUserId, limit = 30) {
    return wallet.listTransactions(discordUserId, limit).map(tx => ({
      ...tx,
      kindLabelTh: WALLET_KIND_LABELS_TH[tx.kind] || 'รายการกระเป๋าเงิน'
    }));
  }

  function recordWalletTopup(discordUserId, amount, voucherCode = '', note = '') {
    const value = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(value) || value <= 0) throw new Error('จำนวนเงินเติมเข้ากระเป๋าต้องมากกว่า 0 บาท');
    const code = String(voucherCode || '').trim();
    if (!code) throw new Error('เติมเงินด้วยซองต้องมีรหัสซองไว้กันเติมซ้ำ');
    // เลขรายการเติมเงินเลขเดียวทั้งเว็บ Discord และประวัติแอดมิน
    // ซองใบเดิมได้เลขเดิมเสมอ ไม่โชว์รหัสซองจริงเป็นเลขอ้างอิงอีก
    // รายการเก่าที่บันทึกด้วยรหัสซองไว้แล้วใช้เลขเดิมของมันต่อ กันคีย์ชน
    const existingTx = wallet.findByIdempotencyKey(`topup:${code}`);
    const ref = String(existingTx?.ref || '').trim() || topupRefForCode(code);
    // รหัสซองเป็นคีย์กันเติมซ้ำในฐานข้อมูล กดพร้อมกันหรือรีสตาร์ตแล้วกดใหม่
    // ซองเดิมยอดเดิมจะไม่เข้าเงินสองรอบ คืนผลเดิมให้โชว์แทน
    const out = adjustBotBalance(discordUserId, value, {
      kind: 'topup',
      ref,
      note: note || 'เติมเงินด้วยซองอั่งเปา TrueMoney',
      idempotencyKey: `topup:${code}`
    });
    recordWalletTransaction({
      discordUserId,
      kind: 'topup',
      amount: value,
      balanceAfter: out.resultBalance,
      ref,
      note: note || 'เติมเงินด้วยซองอั่งเปา TrueMoney',
      idempotencyKey: `topup:${code}`
    });
    return { ...out, ref };
  }

  // ยอดเครดิตจำลองคงเหลือของผู้ใช้: เครดิตที่แอดมินเติมโดยติดป้าย TEST/จำลอง
  // ลบด้วยยอดที่เคยจ่ายออเดอร์จำลองไปแล้ว (รายการจ่ายติดป้าย TEST เช่นกัน)
  function testCreditBalance(discordUserId) {
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return 0;
    let rows = [];
    try {
      rows = db.prepare(
        'SELECT kind, amount, amount_satang, ref, note FROM wallet_transactions WHERE discord_user_id = ?'
      ).all(cleanId);
    } catch {
      return 0;
    }
    let balanceSatang = 0;
    for (const tx of rows) {
      if (!hasTestLabel(tx.kind) && !hasTestLabel(tx.ref) && !hasTestLabel(tx.note)) continue;
      balanceSatang += tx.amount_satang == null ? toSatang(tx.amount) : Number(tx.amount_satang);
    }
    return Math.max(0, balanceSatang) / 100;
  }

  // หักกระเป๋ากับปิดออเดอร์อยู่ในธุรกรรม SQLite เดียวกัน: พังกลางทางคือ
  // ไม่หักและออเดอร์ไม่ขยับ หรือหักแล้วออเดอร์ปิดครบ ไม่มีสถานะครึ่ง ๆ
  // คีย์กันซ้ำผูกออเดอร์+ยอดจ่ายสะสมก่อนจ่าย กดซ้ำ/retry ไม่หักสองรอบ
  // ออเดอร์ค้างจากรุ่นเก่า (หักแล้วแต่ยังไม่ปิด) ให้ตัวตามเก็บปิดก่อน ไม่หักซ้ำ
  function payOrderWithWallet(ref, discordUserId) {
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
      throw new Error('ล็อกอิน Discord ก่อนจ่ายด้วยยอดกระเป๋า');
    }
    const stuck = reconcileWalletOrders({ ref: String(ref || '').trim().toUpperCase() });
    if (stuck.closed.length) {
      const closedOrder = getOrderRaw(stuck.closed[0].ref);
      return {
        order: closedOrder,
        paid: stuck.closed[0].amount,
        balance: getUserBalance(cleanId),
        testCreditUsed: 0,
        reconciled: true
      };
    }
    const check = canAutoDeliverOrder(ref);
    if (!check.ok) throw new Error(check.error);
    const order = check.order;
    if (order.source === 'guild_role') {
      // ออเดอร์ยศหักกระเป๋าเซิร์ฟของเซิร์ฟนั้น ไม่แตะกระเป๋าเว็บ
      // เบอร์รับเงินไม่เกี่ยว มีเงินในกระเป๋าเซิร์ฟก็จ่ายได้เลย
      // ยอดเว็บที่ค้างอยู่โอนเข้ามาก่อนได้จากปุ่มโอนกระเป๋า
      const guildId = String(order.guildId || order.items?.[0]?.guildId || '').trim();
      if (!/^\d{15,22}$/.test(guildId)) throw new Error('ออเดอร์ยศใบนี้ไม่รู้ว่าเป็นของเซิร์ฟไหน แจ้งแอดมินหน่อย');
      const due = Math.max(0, Math.round((Number(order.price) - Number(order.paidAmount || 0)) * 100) / 100);
      if (due <= 0) throw new Error('ออเดอร์นี้จ่ายเงินครบแล้ว');
      const out = withImmediateTx(() => {
        const fresh = getOrderRaw(order.ref);
        if (!fresh || fresh.status === 'delivered' || fresh.status === 'cancelled') {
          throw new Error('ออเดอร์นี้ปิดไปแล้วหรือถูกยกเลิก');
        }
        const freshDue = Math.max(0, Math.round((Number(fresh.price) - Number(fresh.paidAmount || 0)) * 100) / 100);
        if (freshDue !== due) throw new Error('ยอดออเดอร์เปลี่ยนระหว่างจ่าย เช็กออเดอร์แล้วลองอีกที');
        let debit;
        try {
          debit = guildWallet.applyDelta({
            guildId,
            userId: cleanId,
            deltaSatang: -toSatang(due),
            kind: 'guild_wallet_pay',
            ref: order.ref,
            note: `จ่ายค่ายศจากกระเป๋าเซิร์ฟ: ${order.title}`,
            idempotencyKey: `guild-wallet-pay:${order.ref}:${toSatang(order.paidAmount || 0)}`
          });
        } catch (err) {
          if (err.code === 'INSUFFICIENT_BALANCE') {
            const balances = getWalletBalances(guildId, cleanId);
            throw new Error(
              `เงินในกระเป๋าเซิร์ฟนี้ไม่พอ (ต้องจ่าย ฿${due} คงเหลือ ฿${balances.guildBalance}) `
              + `กระเป๋าเว็บของคุณมี ฿${balances.webBalance} โอนเข้ากระเป๋าเซิร์ฟนี้ก่อนแล้วจ่ายอีกทีได้เลย`
            );
          }
          throw err;
        }
        const closed = recordVoucherOrderPaymentInner(order.ref, due, `GUILD-WALLET:${cleanId}`, 'guild_wallet');
        return {
          order: getOrderRaw(order.ref) || closed,
          paid: due,
          balance: debit.balance,
          guildBalance: debit.balance,
          webBalance: getUserBalance(cleanId),
          testCreditUsed: 0,
          duplicate: Boolean(debit.duplicate)
        };
      });
      syncOrdersJsonMirror();
      try { guildWallet.writeJsonMirror(); } catch {}
      return out;
    }
    const remaining = Math.max(0, Math.round((Number(order.price) - Number(order.paidAmount || 0)) * 100) / 100);
    if (remaining <= 0) throw new Error('ออเดอร์นี้จ่ายเงินครบแล้ว');

    // กระเป๋าใช้เครดิตจำลองก่อนเสมอ ถ้ายอดจ่ายแตะเครดิต TEST ออเดอร์นี้คือออเดอร์จำลอง
    // ไม่นับยอดขาย/ยอดซื้อสะสมจริง ส่วนที่เกินเครดิตจำลองก็ยังแยกไว้ให้แอดมินเห็นเหตุผล
    const testCredit = testCreditBalance(cleanId);
    const testCreditUsed = Math.min(remaining, testCredit);
    const payKey = `wallet-pay:${order.ref}:${toSatang(order.paidAmount || 0)}`;
    const out = withImmediateTx(() => {
      // อ่านออเดอร์ซ้ำในธุรกรรม กันสถานะเปลี่ยนระหว่างเช็กกับหักเงิน
      const fresh = getOrderRaw(order.ref);
      if (!fresh || fresh.status === 'delivered' || fresh.status === 'cancelled') {
        throw new Error('ออเดอร์นี้ปิดไปแล้วหรือถูกยกเลิก');
      }
      const freshRemaining = Math.max(0, Math.round((Number(fresh.price) - Number(fresh.paidAmount || 0)) * 100) / 100);
      if (freshRemaining !== remaining) {
        throw new Error('ยอดออเดอร์เปลี่ยนระหว่างจ่าย เช็กออเดอร์แล้วลองอีกที');
      }
      // ออเดอร์เก่าที่รุ่นก่อนหักค้างไว้บางส่วนแต่ยังไม่ปิดใบ: เติมคีย์ให้แถวหักเดิม
      // แล้วหักเฉพาะส่วนที่ยังขาด ไม่หักยอดเต็มซ้ำทับส่วนที่จ่ายไปแล้ว
      // นับเฉพาะรายการหักที่ยังไม่ถูกปิดใบ (มากกว่าจำนวนรหัส WALLET: ในออเดอร์)
      // งวดมัดจำที่ปิดสำเร็จแล้วจึงไม่ถูกนับเป็นยอดค้าง
      let debitAmount = remaining;
      try {
        const legacyRows = db.prepare(`
          SELECT id FROM wallet_transactions
          WHERE ref = ? AND discord_user_id = ? AND kind = 'purchase'
            AND COALESCE(idempotency_key, '') = ''
        `).all(order.ref, cleanId);
        for (const row of legacyRows) {
          try {
            db.prepare('UPDATE wallet_transactions SET idempotency_key = ? WHERE id = ?')
              .run(`wallet-pay-legacy:${order.ref}:${row.id}`, row.id);
          } catch {}
        }
        const walletCodeCount = (Array.isArray(fresh.voucherCodes) ? fresh.voucherCodes : [])
          .filter(code => String(code).startsWith('WALLET')).length;
        const purchaseCount = Number(db.prepare(
          "SELECT COUNT(*) AS cnt FROM wallet_transactions WHERE ref = ? AND discord_user_id = ? AND kind = 'purchase' AND COALESCE(amount_satang, 0) < 0"
        ).get(order.ref, cleanId)?.cnt || 0);
        if (purchaseCount > walletCodeCount) {
          // ข้ามรายการหักงวดที่ปิดใบสำเร็จไปแล้วตามลำดับเวลา เหลือเฉพาะยอดค้างจริง
          const moneyRows = db.prepare(`
            SELECT kind, amount_satang FROM wallet_transactions
            WHERE ref = ? AND discord_user_id = ? AND kind IN ('purchase', 'purchase_refund')
              AND amount_satang IS NOT NULL
            ORDER BY id ASC
          `).all(order.ref, cleanId);
          let closedSeen = 0;
          let netSatang = 0;
          for (const row of moneyRows) {
            if (row.kind === 'purchase' && closedSeen < walletCodeCount) { closedSeen++; continue; }
            netSatang += -Number(row.amount_satang || 0);
          }
          const alreadyDebitedSatang = Math.max(0, Math.min(toSatang(remaining), netSatang));
          debitAmount = (toSatang(remaining) - alreadyDebitedSatang) / 100;
        }
      } catch { /* อ่านประวัติเดิมไม่ได้ ให้คีย์หักเงินรอบนี้ตัดสินแทน */ }
      if (debitAmount <= 0) {
        const closed = recordVoucherOrderPaymentInner(
          order.ref, remaining, testCreditUsed > 0 ? `WALLET-TEST:${cleanId}` : `WALLET:${cleanId}`, 'wallet'
        );
        return { order: closed, paid: remaining, balance: getUserBalance(cleanId), testCreditUsed, reconciled: true };
      }
      const debit = adjustBotBalance(cleanId, -debitAmount, {
        kind: 'purchase',
        ref: order.ref,
        note: testCreditUsed > 0
          ? `จ่ายค่าสินค้า [ใช้เครดิตจำลอง ฿${testCreditUsed} ไม่มีเงินจริง]: ${order.title}`
          : `จ่ายค่าสินค้า: ${order.title}`,
        idempotencyKey: payKey
      });
      if (debit.duplicate) {
        // เคยหักยอดนี้ไปแล้วแต่ธุรกรรมเดิมปิดออเดอร์ไม่จบในรุ่นเก่า
        // ไม่หักซ้ำ ปิดออเดอร์ด้วยยอดที่หักไปแล้วแทน
        const closed = recordVoucherOrderPaymentInner(
          order.ref, remaining, testCreditUsed > 0 ? `WALLET-TEST:${cleanId}` : `WALLET:${cleanId}`, 'wallet'
        );
        return { order: closed, paid: remaining, debitAmount, balance: debit.balance, testCreditUsed, reconciled: true };
      }
      const nextOrder = recordVoucherOrderPaymentInner(
        order.ref, remaining, testCreditUsed > 0 ? `WALLET-TEST:${cleanId}` : `WALLET:${cleanId}`, 'wallet'
      );
      if (testCreditUsed > 0 && testCreditUsed < remaining) {
        db.prepare('UPDATE web_orders SET test_reason = ? WHERE ref = ?')
          .run(`จ่ายด้วยเครดิตจำลอง ฿${testCreditUsed} จากยอด ฿${remaining} ไม่มีเงินจริง จึงแยกออกจากยอดจริงทั้งใบ`, order.ref);
      }
      return { order: getOrderRaw(order.ref) || nextOrder, paid: remaining, debitAmount, balance: debit.balance, testCreditUsed };
    });
    // สำเนาไฟล์เขียนหลัง commit เท่านั้น ธุรกรรมถอยหลังแล้วไฟล์จะไม่เพี้ยนตาม
    syncStockJsonMirror();
    syncOrdersJsonMirror();
    try { wallet.writeJsonMirror(); } catch {}
    if (out.order && (out.order.status === 'paid' || out.order.status === 'delivered')) {
      try { ext.applyReferralPayoutIfEligible(out.order); } catch {}
    }
    return out;
  }

  // ตัวตามเก็บ (reconciler) ออเดอร์ที่หักกระเป๋าแล้วแต่ยังไม่ปิด
  // เกิดได้จากรุ่นเก่าที่หักกับปิดออเดอร์คนละธุรกรรมแล้วเครื่องพังกลางทาง
  // วิธีเก็บกวาด: รวมยอดหักสุทธิจากประวัติกระเป๋า (หักลบรายการคืนยอด)
  // ถ้าครบยอดที่ค้าง ให้ปิดออเดอร์ด้วยยอดนั้นเลย ไม่หักเงินเพิ่มเด็ดขาด
  // ปิดไม่ได้ (ของหมด ฯลฯ) = บันทึกเหตุผลลงออเดอร์ให้เห็น ไม่เงียบหาย
  // เรียกซ้ำได้ปลอดภัย ออเดอร์ที่ปิดแล้วจะไม่ถูกแตะอีก
  function reconcileWalletOrders({ ref = '', limit = 100 } = {}) {
    const cleanRef = String(ref || '').trim().toUpperCase();
    const rows = db.prepare(`
      SELECT o.ref, o.price, o.paid_amount, o.status, o.discord_user_id
      FROM web_orders o
      WHERE o.status IN ('pending_payment', 'pending_review', 'paid')
        AND o.source <> 'guild_role'
        ${cleanRef ? 'AND o.ref = ?' : ''}
        AND EXISTS (
          SELECT 1 FROM wallet_transactions t
          WHERE t.ref = o.ref AND t.kind = 'purchase' AND COALESCE(t.amount_satang, 0) < 0
        )
      ORDER BY o.created_at ASC
      LIMIT ?
    `).all(...(cleanRef ? [cleanRef] : []), Math.min(500, Math.max(1, Number(limit) || 100)));
    const closed = [];
    const flagged = [];
    for (const row of rows) {
      const remainingSatang = toSatang(row.price) - toSatang(row.paid_amount || 0);
      if (remainingSatang <= 0) continue;
      // ยอดหักสุทธิของผู้จ่ายรายนี้สำหรับออเดอร์ใบนี้ (หัก - คืน)
      const net = db.prepare(`
        SELECT discord_user_id,
               COALESCE(SUM(CASE WHEN kind = 'purchase' THEN -amount_satang
                                 WHEN kind = 'purchase_refund' THEN -amount_satang
                                 ELSE 0 END), 0) AS net_satang
        FROM wallet_transactions
        WHERE ref = ? AND kind IN ('purchase', 'purchase_refund') AND amount_satang IS NOT NULL
        GROUP BY discord_user_id
        ORDER BY net_satang DESC
      `).all(row.ref);
      const payer = net.find(n => Number(n.net_satang) >= remainingSatang);
      if (!payer) continue;
      // กันปิดผิดใบที่จ่ายงวดก่อนหน้าไปแล้ว (เช่น มัดจำ): รายการหักที่ปิดออเดอร์
      // สำเร็จจะมีรหัส WALLET: ใน voucher_codes ตามจำนวนครั้งที่จ่ายด้วยกระเป๋า
      // ค้างจริงคือมีรายการหักมากกว่าจำนวนรหัสนั้น
      const orderNow = getOrderRaw(row.ref);
      const walletCodeCount = (Array.isArray(orderNow?.voucherCodes) ? orderNow.voucherCodes : [])
        .filter(code => String(code).startsWith('WALLET')).length;
      const purchaseCount = Number(db.prepare(
        "SELECT COUNT(*) AS cnt FROM wallet_transactions WHERE ref = ? AND kind = 'purchase' AND COALESCE(amount_satang, 0) < 0"
      ).get(row.ref)?.cnt || 0);
      if (purchaseCount <= walletCodeCount) continue;
      const amount = remainingSatang / 100;
      try {
        const updated = withImmediateTx(() => {
          const order = getOrderRaw(row.ref);
          if (!order || order.status === 'delivered' || order.status === 'cancelled') return null;
          const stillRemaining = toSatang(order.price) - toSatang(order.paidAmount || 0);
          if (stillRemaining !== remainingSatang) return null;
          return recordVoucherOrderPaymentInner(
            order.ref, amount, `WALLET:${payer.discord_user_id}`, 'wallet'
          );
        });
        if (updated) {
          closed.push({ ref: row.ref, amount, status: updated.status, discordUserId: payer.discord_user_id });
        }
      } catch (err) {
        // ปิดเองไม่ได้ เช่น สต็อกหมดระหว่างค้าง: บันทึกให้เห็นบนออเดอร์
        // เงินที่หักไปแล้วยังอยู่ครบ แอดมินต้องส่งของหรือคืนเงินเอง
        const reason = `หักกระเป๋า ฿${amount} แล้วแต่ปิดออเดอร์อัตโนมัติไม่ได้: ${String(err.message || err).slice(0, 160)}`;
        try {
          db.prepare('UPDATE web_orders SET auto_deliver_error = ?, updated_at = ? WHERE ref = ?')
            .run(reason.slice(0, 240), new Date().toISOString(), row.ref);
        } catch {}
        flagged.push({ ref: row.ref, amount, reason });
      }
    }
    if (closed.length) {
      syncStockJsonMirror();
      syncOrdersJsonMirror();
      for (const item of closed) {
        try { ext.applyReferralPayoutIfEligible(getOrderRaw(item.ref)); } catch {}
      }
    }
    return { closed, flagged, checked: rows.length };
  }

  function sanitizeSlipImageUrl(rawUrl) {
    const clean = String(rawUrl || '').trim();
    // รูปแบบใหม่: private เสิร์ฟเฉพาะผู้มีสิทธิ์ (lib/slipStorage.js)
    // /uploads เดิมยังรับไว้เพื่อออเดอร์เก่า/เทสต์เดิม ชั้น server/bot ย้ายไฟล์เข้า private ก่อนผูกออเดอร์เสมอ
    return /^\/(api\/private\/slips|uploads)\/[A-Za-z0-9][A-Za-z0-9_-]{0,100}\.(png|jpe?g|webp|gif)$/i.test(clean)
      ? clean
      : '';
  }

  /* --- สลิปจำลองครบวง (โหมดจำลองเท่านั้น) ---
     สร้างออเดอร์จำลอง -> ส่งสลิปจำลอง -> แอดมินอนุมัติ/ปฏิเสธ -> ส่งจำลอง
     ไม่แตะเงินจริง ไม่บันทึก used_slips ไม่ตัดสต็อกจริง ไม่เผาคูปอง
     และไม่มอบยศ/สิทธิ์จริง สต็อกกับสิทธิ์คูปองที่จองไว้คืนกลับตอนจบวง
     ผู้เรียก (server/bot) ต้องตรวจว่าโหมดจำลองเปิดอยู่และส่ง testModeOn=true มา */
  function requireSimulatedTestGate(order, testModeOn) {
    if (testModeOn !== true) {
      throw new Error('ส่งสลิปจำลองได้เฉพาะตอนเปิดโหมดจำลองเท่านั้น');
    }
    if (!order) throw new Error('ไม่พบออเดอร์นี้');
    if (!isTestOrder(order)) {
      throw new Error('ออเดอร์นี้ไม่ใช่ออเดอร์จำลอง ส่งสลิปจำลองไม่ได้');
    }
  }

  function submitSimulatedTestSlip(ref, { testModeOn = false, nowMs = Date.now() } = {}) {
    sweepExpiredOrdersQuietly();
    const order = getOrderRaw(ref);
    requireSimulatedTestGate(order, testModeOn);
    if (order.status !== 'pending_payment') {
      throw new Error('ออเดอร์จำลองนี้ส่งสลิปจำลองไปแล้วหรือปิดไปแล้ว');
    }
    if (Number(order.paidAmount || 0) > 0 || (order.slipRef && !isSimulatedSlipRef(order.slipRef))) {
      throw new Error('ออเดอร์นี้มีเงินจริงหรือสลิปจริงค้างอยู่ ใช้วงสลิปจำลองไม่ได้');
    }
    const remaining = Math.max(0, Math.round((Number(order.price) - Number(order.paidAmount || 0)) * 100) / 100);
    const slipRef = buildSimulatedSlipRef(order.ref);
    const voucherCodes = (Array.isArray(order.voucherCodes) ? order.voucherCodes : [])
      .filter(code => !isSimulatedSlipRef(code));
    voucherCodes.push(slipRef);
    const upd = db.prepare(`
      UPDATE web_orders
      SET voucher_codes_json = ?, status = 'pending_review', payment_method = 'test_slip_simulated',
          slip_image_url = '', slip_ref = ?, slip_bank = ?, slip_amount = ?, updated_at = ?
      WHERE ref = ? AND status = 'pending_payment'
    `).run(
      JSON.stringify(voucherCodes), slipRef, SIMULATED_SLIP_BANK_LABEL,
      remaining, new Date(nowMs).toISOString(), order.ref
    );
    if (!upd.changes) throw new Error('ออเดอร์จำลองนี้ทำไปแล้ว');
    syncOrdersJsonMirror();
    return {
      order: getOrderRaw(order.ref),
      slip: { ref: slipRef, bankName: SIMULATED_SLIP_BANK_LABEL, simulated: true },
      amountReceived: 0,
      simulatedAmount: remaining,
      pendingReview: true,
      simulated: true,
      realMoneyMoved: false
    };
  }

  // อนุมัติ = ส่งมอบจำลองในขั้นเดียว คืนสต็อก/คูปองที่จองไว้ ไม่เผา ไม่ตัดของ
  // คูปองจำลองที่ใช้กับใบนี้ปิดและถอดจากหน้าแรกทันทีที่ใช้งานจบ
  function approveSimulatedTestSlipInner(order, nowMs = Date.now()) {
    releaseOrderReservations(order);
    const couponClosed = order.couponCode ? closeTestCouponByCode(order.couponCode, nowMs) : false;
    const deliveredItem = `ส่งจำลอง: ${order.title} — ไม่ได้ส่งคีย์ มอบยศ หรือเปิดสิทธิ์จริง`;
    db.prepare(`
      UPDATE web_orders
      SET status = 'delivered', delivered_item = ?, role_id = '',
          payment_method = 'test_slip_simulated_approved', auto_deliver_error = '', updated_at = ?
      WHERE ref = ?
    `).run(deliveredItem, new Date(nowMs).toISOString(), order.ref);
    return { order: getOrderRaw(order.ref), couponClosed };
  }

  // ปฏิเสธ = ถอดสลิปจำลองออก กลับไปรอส่งใหม่ สต็อก/คูปองยังจองไว้และยังไม่เผา
  // ปล่อยค้างไว้ก็หมดอายุเองแล้วคืนของ/สิทธิ์ตามรอบกวาด
  // ติดเครื่องหมายปฏิเสธไว้ในวิธีจ่าย กดปฏิเสธซ้ำจะได้บอกตรงว่าปฏิเสธไปแล้ว
  // ไม่ปนกับใบที่ยังไม่เคยส่งสลิปจำลอง และป้ายจำลองยังติดใบอยู่
  function rejectSimulatedTestSlipInner(order, nowMs = Date.now()) {
    const voucherCodes = (Array.isArray(order.voucherCodes) ? order.voucherCodes : [])
      .filter(code => !isSimulatedSlipRef(code));
    db.prepare(`
      UPDATE web_orders
      SET voucher_codes_json = ?, status = 'pending_payment', payment_method = 'test_slip_simulated_rejected',
          slip_image_url = '', slip_ref = '', slip_bank = '', slip_amount = 0, updated_at = ?
      WHERE ref = ?
    `).run(JSON.stringify(voucherCodes), new Date(nowMs).toISOString(), order.ref);
    return { order: getOrderRaw(order.ref), couponClosed: false };
  }

  function decideSimulatedTestSlip(ref, { approve = false, testModeOn = false, actorId = '', nowMs = Date.now() } = {}) {
    const out = withImmediateTx(() => {
      const order = getOrderRaw(ref);
      requireSimulatedTestGate(order, testModeOn);
      if (order.status !== 'pending_review' || !isSimulatedSlipRef(order.slipRef)) {
        throw new Error(slipDecisionBlockReason(order, { approve, simulated: true }));
      }
      return approve
        ? approveSimulatedTestSlipInner(order, nowMs)
        : rejectSimulatedTestSlipInner(order, nowMs);
    });
    syncStockJsonMirror();
    syncOrdersJsonMirror();
    return {
      ...out,
      simulated: true,
      simulatedDelivered: Boolean(approve),
      delivered: false,
      grantedEntitlement: false,
      grantedRole: false,
      realMoneyMoved: false,
      decidedBy: String(actorId || '')
    };
  }

  /* --- สลิปจำลองจากเว็บแอดมิน (ร้านหลักและหน้าเซิร์ฟ) ---
     ใบจำลองมีสองบ้าน: ใบเว็บอยู่ใน web_orders ส่วนใบ Discord อยู่ใน
     test_orders ของ cat_cards.db (ใบรุ่นเก่าอาจค้างในฐานเว็บ) ปุ่มบนเว็บ
     ต้องเดินได้ทั้งสองบ้านด้วยเลขใบเดียวกับที่ลูกค้าเห็น
     ส่งสลิปจำลองใหม่ต้องเปิดโหมดจำลองของเซิร์ฟเจ้าของใบก่อน ส่วนการ
     ตัดสินใบที่ส่งสลิปค้างไว้ทำได้แม้ปิดโหมดแล้ว เพราะเป็นงานเก็บใบเก่า
     ให้จบ ไม่มอบยศ/ของ/สิทธิ์จริงและยอดขายจริงไม่ขยับทั้งสองทาง
     กดตัดสินซ้ำถูกปฏิเสธจากสถานะในฐานตรง ๆ ผู้เรียกจึงทัก DM ได้
     เฉพาะรอบที่ตัดสินสำเร็จจริงครั้งเดียว */
  const discordTestStores = new Map();
  function openDiscordTestStore(dbPath = testOrdersDbPath) {
    const file = String(dbPath || testOrdersDbPath);
    if (discordTestStores.has(file)) return discordTestStores.get(file);
    if (!fs.existsSync(file)) return null;
    const opened = createTestModeStore({ dbPath: file });
    discordTestStores.set(file, opened);
    return opened;
  }

  function legacyTestOrderRow(ref) {
    try {
      const hasTable = db.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'test_orders'"
      ).get();
      if (!hasTable) return null;
      return db.prepare('SELECT * FROM test_orders WHERE ref = ?').get(ref) || null;
    } catch {
      return null;
    }
  }

  function discordTestOrderRaw(ref) {
    // ใบเก่าในโฟลเดอร์เดิมต้องเปิดตัดสินได้เหมือนใบปัจจุบัน
    // ไม่ใช่ค้นเจอแต่กดปุ่มแล้วบอกไม่พบใบ
    for (const file of testOrdersDbPaths) {
      const current = openDiscordTestStore(file)?.getTestOrder(ref) || null;
      if (current) return { raw: current, legacy: false, dbPath: file };
    }
    const legacy = legacyTestOrderRow(ref);
    return legacy ? { raw: legacy, legacy: true, dbPath: '' } : null;
  }

  function simulatedOrderGuildId(order) {
    return String(order?.guildId || order?.guild_id || order?.items?.[0]?.guildId || '').trim();
  }

  function assertSimulatedGuildScope(orderGuildId, guildId) {
    const scope = String(guildId || '').trim();
    if (scope && String(orderGuildId || '') !== scope) {
      throw new Error('ออเดอร์จำลองใบนี้ไม่ได้อยู่ในเซิร์ฟเวอร์นี้ จัดการจากเซิร์ฟเวอร์เจ้าของออเดอร์เท่านั้น');
    }
  }

  function simulatedAdminResult(shaped, raw, extra = {}) {
    return {
      order: shaped,
      simulated: true,
      delivered: false,
      grantedRole: false,
      grantedEntitlement: false,
      realMoneyMoved: false,
      // รูปใบสำหรับแจ้งห้อง/DM: ติดธงจำลองและยอดจ่ายจริงเป็นศูนย์เสมอ
      dmOrder: {
        ref: shaped.ref,
        title: shaped.title,
        price: shaped.price,
        paidAmount: 0,
        status: shaped.status,
        discordUserId: shaped.discordUserId || '',
        guildId: shaped.guildId || '',
        isTest: true,
        contact: shaped.contact || '',
        deliveredItem: String(raw?.deliveredNote || raw?.delivered_note || shaped.deliveredItem || ''),
        items: shaped.items || []
      },
      ...extra
    };
  }

  // หาใบจำลองตามเลขใบตรง ๆ ไม่พึ่งรายการล่าสุด ใบเก่าแค่ไหนก็เจอ
  // คืนรูปเดียวกับรายการแอดมิน หรือ null ถ้าไม่ใช่ใบจำลอง/ไม่พบ
  function findSimulatedOrderForAdmin(ref) {
    const cleanRef = String(ref || '').trim().toUpperCase();
    if (!cleanRef) return null;
    const web = getOrderRaw(cleanRef);
    if (web) return isTestOrder(web) ? { ...web, guildId: simulatedOrderGuildId(web) } : null;
    if (!/^TEST-/.test(cleanRef)) return null;
    const found = discordTestOrderRaw(cleanRef);
    return found ? testOrderForAdminList(found.raw) : null;
  }

  function requireSimulatedModeOnForSubmit(orderGuildId) {
    if (!/^\d{15,22}$/.test(String(orderGuildId || ''))) return;
    if (!getGuildSettings(orderGuildId).testMode) {
      throw new Error('เซิร์ฟเวอร์เจ้าของออเดอร์ยังไม่ได้เปิดโหมดจำลอง เปิดโหมดจำลองของเซิร์ฟนั้นก่อนส่งสลิปจำลอง');
    }
  }

  function legacyTestOrderTransition(ref, { action, approve = false, actorId = '', nowMs = Date.now() } = {}) {
    const row = legacyTestOrderRow(ref);
    if (!row) throw new Error('ไม่พบออเดอร์จำลองนี้');
    const columns = db.prepare('PRAGMA table_info(test_orders)').all().map(c => c.name);
    const setIfColumn = (sets, params, column, value) => {
      if (columns.includes(column)) { sets.push(`${column} = ?`); params.push(value); }
    };
    const deadline = row.expires_at
      ? Date.parse(row.expires_at)
      : Date.parse(row.created_at || '') + TEST_ORDER_TTL_MS;
    if (['awaiting_slip', 'slip_submitted'].includes(row.status)
      && Number.isFinite(deadline) && deadline <= nowMs) {
      const sets = ["status = 'expired_test'"];
      const params = [];
      setIfColumn(sets, params, 'updated_at', new Date(nowMs).toISOString());
      db.prepare(`UPDATE test_orders SET ${sets.join(', ')} WHERE ref = ? AND status = ?`)
        .run(...params, ref, row.status);
      throw new Error(action === 'decide'
        ? testSlipDecisionBlockReason('expired_test', approve)
        : 'ออเดอร์จำลองนี้หมดอายุแล้ว สร้างใบใหม่เพื่อลองใหม่');
    }
    if (action === 'submit') {
      if (row.status !== 'awaiting_slip') {
        throw new Error('ออเดอร์จำลองนี้ส่งสลิปจำลองไปแล้วหรือปิดไปแล้ว');
      }
      const sets = ["status = 'slip_submitted'"];
      const params = [];
      setIfColumn(sets, params, 'slip_note', 'สลิปจำลองส่งจากเว็บแอดมิน (ไม่ใช่เงินจริง)');
      setIfColumn(sets, params, 'updated_at', new Date(nowMs).toISOString());
      const upd = db.prepare(
        `UPDATE test_orders SET ${sets.join(', ')} WHERE ref = ? AND status = 'awaiting_slip'`
      ).run(...params, ref);
      if (!upd.changes) throw new Error('ออเดอร์จำลองนี้ส่งสลิปจำลองไปแล้วหรือปิดไปแล้ว');
      return legacyTestOrderRow(ref);
    }
    if (row.status !== 'slip_submitted') {
      throw new Error(testSlipDecisionBlockReason(row.status, approve));
    }
    const decidedStatus = approve ? 'approved_test' : 'rejected_test';
    const sets = ['status = ?'];
    const params = [decidedStatus];
    setIfColumn(sets, params, 'decided_by', String(actorId || ''));
    setIfColumn(sets, params, 'updated_at', new Date(nowMs).toISOString());
    const upd = db.prepare(
      `UPDATE test_orders SET ${sets.join(', ')} WHERE ref = ? AND status = 'slip_submitted'`
    ).run(...params, ref);
    if (!upd.changes) {
      throw new Error(testSlipDecisionBlockReason(legacyTestOrderRow(ref)?.status, approve));
    }
    if (approve) {
      const deliverSets = ["status = 'delivered_test'"];
      const deliverParams = [];
      setIfColumn(deliverSets, deliverParams, 'delivered_note',
        `ส่งจำลอง: ${row.item_title || 'ออเดอร์จำลอง'} — ไม่ได้มอบยศ/ของ/สิทธิ์จริง`);
      setIfColumn(deliverSets, deliverParams, 'updated_at', new Date(nowMs).toISOString());
      db.prepare(
        `UPDATE test_orders SET ${deliverSets.join(', ')} WHERE ref = ? AND status = 'approved_test'`
      ).run(...deliverParams, ref);
    }
    return legacyTestOrderRow(ref);
  }

  function submitSimulatedSlipForAdmin(ref, { actorId = '', guildId = '' } = {}) {
    const cleanRef = String(ref || '').trim().toUpperCase();
    const web = getOrderRaw(cleanRef);
    if (web) {
      if (!isTestOrder(web)) throw new Error('ออเดอร์นี้ไม่ใช่ออเดอร์จำลอง ส่งสลิปจำลองไม่ได้');
      const orderGuildId = simulatedOrderGuildId(web);
      assertSimulatedGuildScope(orderGuildId, guildId);
      requireSimulatedModeOnForSubmit(orderGuildId);
      const out = submitSimulatedTestSlip(cleanRef, { testModeOn: true });
      return simulatedAdminResult({ ...out.order, guildId: orderGuildId }, out.order, { decidedBy: String(actorId || '') });
    }
    const found = /^TEST-/.test(cleanRef) ? discordTestOrderRaw(cleanRef) : null;
    if (!found) throw new Error('ไม่พบออเดอร์จำลองนี้');
    const orderGuildId = simulatedOrderGuildId(found.raw);
    assertSimulatedGuildScope(orderGuildId, guildId);
    requireSimulatedModeOnForSubmit(orderGuildId);
    let raw;
    if (found.legacy) {
      raw = legacyTestOrderTransition(cleanRef, { action: 'submit', actorId });
    } else {
      const out = openDiscordTestStore(found.dbPath).submitTestSlip({
        ref: cleanRef,
        guildId: orderGuildId,
        buyerId: found.raw.buyerId,
        slipNote: 'สลิปจำลองส่งจากเว็บแอดมิน (ไม่ใช่เงินจริง)',
        testModeOn: true
      });
      if (!out.ok) throw new Error(out.reason || 'ส่งสลิปจำลองไม่สำเร็จ');
      raw = out.order;
    }
    return simulatedAdminResult(testOrderForAdminList(raw), raw, { decidedBy: String(actorId || '') });
  }

  function decideSimulatedSlipForAdmin(ref, { approve = false, actorId = '', guildId = '' } = {}) {
    const cleanRef = String(ref || '').trim().toUpperCase();
    const web = getOrderRaw(cleanRef);
    if (web) {
      if (!isTestOrder(web)) throw new Error('ออเดอร์นี้ไม่ใช่ออเดอร์จำลอง ตัดสินสลิปจำลองไม่ได้');
      const orderGuildId = simulatedOrderGuildId(web);
      assertSimulatedGuildScope(orderGuildId, guildId);
      const out = decideSimulatedTestSlip(cleanRef, {
        approve: Boolean(approve), testModeOn: true, actorId
      });
      return simulatedAdminResult(
        { ...out.order, guildId: orderGuildId }, out.order,
        { simulatedDelivered: Boolean(approve), decidedBy: String(actorId || '') }
      );
    }
    const found = /^TEST-/.test(cleanRef) ? discordTestOrderRaw(cleanRef) : null;
    if (!found) throw new Error('ไม่พบออเดอร์จำลองนี้');
    const orderGuildId = simulatedOrderGuildId(found.raw);
    assertSimulatedGuildScope(orderGuildId, guildId);
    let raw;
    let simulatedDeliveryPending = false;
    if (found.legacy) {
      raw = legacyTestOrderTransition(cleanRef, { action: 'decide', approve: Boolean(approve), actorId });
    } else {
      const testStore = openDiscordTestStore(found.dbPath);
      const out = testStore.decideTestOrder({
        ref: cleanRef, guildId: orderGuildId, approve: Boolean(approve),
        actorId: String(actorId || ''), testModeOn: true
      });
      if (!out.ok) throw new Error(out.reason || 'ตัดสินสลิปจำลองไม่สำเร็จ');
      raw = out.order;
      if (approve) {
        // ปุ่มเดียวบนเว็บต้องเดินครบวง: อนุมัติแล้วส่งจำลองต่อทันที
        const delivered = testStore.deliverTestOrder({
          ref: cleanRef, guildId: orderGuildId,
          actorId: String(actorId || ''), testModeOn: true
        });
        if (delivered.ok) raw = delivered.order;
        else simulatedDeliveryPending = true;
      }
    }
    return simulatedAdminResult(testOrderForAdminList(raw), raw, {
      simulatedDelivered: Boolean(approve) && raw.status === 'delivered_test',
      simulatedDeliveryPending,
      decidedBy: String(actorId || '')
    });
  }

  // จอง DM ออเดอร์จำลองลงไฟล์เดียวกับที่ Discord ใช้จอง
  // เว็บอนุมัติแล้วทักไปก่อน ทาง Discord จะเห็นจองนี้และไม่ทักซ้ำ
  // ชื่อสถานะสองทางต่างกัน ตัวจองกลางแปลงเป็นขั้นเดียวกันให้แล้ว
  function claimSimulatedDmNotice({ ref = '', status = '', buyerId = '' } = {}) {
    return claimSimulatedDmNoticeInFile(testOrdersDbPath, { ref, status, buyerId });
  }

  function releaseSimulatedDmNotice(claim = {}) {
    return releaseSimulatedDmNoticeInFile(testOrdersDbPath, claim);
  }

  function payOrderWithSlip(ref, rawQr, apiVerification = null, slipImageUrl = '', manualFallback = false) {
    if (isSimulatedSlipRef(rawQr)) {
      throw new Error('สลิปจำลองใช้ตรวจกับธนาคารจริงไม่ได้ ใช้ได้เฉพาะวงจำลองเท่านั้น');
    }
    const check = canAutoDeliverOrder(ref);
    if (isSimulatedSlipRef(check.order?.slipRef)) {
      throw new Error('ออเดอร์นี้รอตัดสินสลิปจำลองอยู่ ส่งสลิปจริงทับไม่ได้ อนุมัติหรือปฏิเสธสลิปจำลองก่อน');
    }
    if (!check.ok) throw new Error(check.error);
    const order = check.order;
    const cleanSlipUrl = sanitizeSlipImageUrl(slipImageUrl);
    const cleanQr = String(rawQr || '').trim();
    // ออเดอร์ยศเก่าที่สร้างไว้ก่อนเซิร์ฟถอดเบอร์ออก: ห้ามรับสลิปเข้าตรวจ
    // เพราะไม่มีบัญชีปลายทางของเซิร์ฟให้เทียบ โอนไปบัญชีอื่นแล้วอนุมัติคือเงินเข้าผิดบัญชี
    // ปฏิเสธก่อนบันทึกสลิป สลิปใบเดิมยังใช้ใหม่ได้เมื่อแอดมินตั้งเบอร์กลับ
    if (order.source === 'guild_role') {
      const slipGuildId = String(order.guildId || order.items?.[0]?.guildId || '').trim();
      const slipGs = /^\d{15,22}$/.test(slipGuildId) ? getGuildSettings(slipGuildId) : null;
      if (!isGuildReceiverPhone(slipGs?.walletPhone)) {
        const err = new Error('เซิร์ฟเวอร์นี้ยังไม่ได้ตั้งเบอร์รับเงินของตัวเอง เลยยังรับสลิปออเดอร์ร้านยศนี้ไม่ได้ อย่าโอนไปบัญชีอื่น แอดมินเซิร์ฟตั้งเบอร์รับเงินก่อน แล้วค่อยส่งสลิปใบนี้อีกครั้ง');
        err.code = PAYOUT_NOT_CONFIGURED_CODE;
        throw err;
      }
    }
    const remaining = Math.max(0, Math.round((Number(order.price) - Number(order.paidAmount || 0)) * 100) / 100);
    const now = new Date().toISOString();

    if (!cleanQr && manualFallback && cleanSlipUrl) {
      const manualRef = `MANUAL-${order.ref}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const voucherCodes = Array.isArray(order.voucherCodes) ? [...order.voucherCodes] : [];
      voucherCodes.push(`SLIP_IMG:${manualRef}`);
      const upd = db.prepare(`
        UPDATE web_orders
        SET voucher_codes_json = ?, status = 'pending_review', payment_method = 'promptpay_slip_manual',
            slip_image_url = ?, slip_ref = ?, slip_bank = ?, slip_amount = ?, updated_at = ?
        WHERE ref = ? AND status NOT IN ('delivered', 'cancelled')
      `).run(
        JSON.stringify(voucherCodes),
        cleanSlipUrl,
        manualRef,
        'รอตรวจรูปสลิป',
        remaining,
        now,
        order.ref
      );
      if (!upd.changes) throw new Error('ออเดอร์นี้ปิดไปแล้วหรือถูกยกเลิก ส่งสลิปทับไม่ได้');
      syncOrdersJsonMirror();
      return {
        order: getOrderRaw(order.ref),
        slip: { ref: manualRef, bankName: 'รอตรวจรูปสลิป', manual: true },
        amountReceived: remaining,
        pendingReview: true
      };
    }

    const parsed = verifyThaiSlipQr(cleanQr);
    if (!parsed.ok) throw new Error(parsed.error);

    const dup = db.prepare('SELECT order_ref FROM used_slips WHERE ref = ?').get(parsed.ref);
    if (dup) {
      throw new Error(`สลิปนี้ใช้ไปแล้ว (Ref: ${parsed.ref})`);
    }

    const receiverConfigured = checkSlipReceiver('').configured;
    if (apiVerification && apiVerification.configured && receiverConfigured) {
      if (!apiVerification.verified) {
        throw new Error(apiVerification.error || 'สลิปไม่ผ่านการยืนยันจากธนาคาร');
      }
      const receiverCheck = checkSlipReceiver(apiVerification.receiverName);
      if (!receiverCheck.ok) {
        throw new Error('ชื่อผู้รับเงินในสลิปไม่ตรงกับบัญชีร้าน โอนเข้าบัญชีร้านแล้วส่งสลิปใหม่หน่อย');
      }
      const verifiedAmt = Number(apiVerification.amount || 0);
      if (verifiedAmt + 0.01 < remaining) {
        throw new Error(`ยอดเงินในสลิป (฿${verifiedAmt}) น้อยกว่ายอดที่ต้องจ่าย (฿${remaining})`);
      }
      // เผาสลิป + ผูกสลิปกับใบ + ปิดออเดอร์ในธุรกรรมเดียว: ปิดใบพังกลางทาง
      // (ของหมด/ใบถูกยกเลิกระหว่างตรวจ) สลิปต้องไม่ไหม้ทิ้งจนใช้ซ้ำไม่ได้
      const nextOrder = withImmediateTx(() => {
        const fresh = getOrderRaw(order.ref);
        if (!fresh || fresh.status === 'delivered' || fresh.status === 'cancelled') {
          throw new Error('ออเดอร์นี้ปิดไปแล้วหรือถูกยกเลิก สลิปใบนี้ยังไม่ถูกใช้');
        }
        db.prepare('INSERT INTO used_slips (ref, order_ref, amount, bank, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(parsed.ref, order.ref, verifiedAmt, parsed.bankName, now);
        db.prepare(`
          UPDATE web_orders SET slip_image_url = ?, slip_ref = ?, slip_bank = ?, slip_amount = ? WHERE ref = ?
        `).run(cleanSlipUrl, parsed.ref, parsed.bankName, verifiedAmt, order.ref);
        return recordVoucherOrderPaymentInner(order.ref, verifiedAmt, `SLIP:${parsed.ref}`, 'promptpay_slip');
      });
      syncOrdersJsonMirror();
      if (nextOrder && !nextOrder.duplicate && (nextOrder.status === 'paid' || nextOrder.status === 'delivered')) {
        try { ext.applyReferralPayoutIfEligible(nextOrder); } catch {}
      }
      return { order: nextOrder, slip: parsed, amountReceived: verifiedAmt, pendingReview: false };
    }

    if (parsed.detectedAmount !== null && parsed.detectedAmount + 0.01 < remaining) {
      throw new Error(`ยอดเงินในสลิป (฿${parsed.detectedAmount}) น้อยกว่ายอดที่ต้องจ่าย (฿${remaining})`);
    }

    const recordedAmt = parsed.detectedAmount !== null ? parsed.detectedAmount : remaining;
    // เผาสลิปพร้อมผูกใบรอตรวจในธุรกรรมเดียว ใบปิดไปแล้วต้องไม่เผาสลิปทิ้ง
    withImmediateTx(() => {
      const fresh = getOrderRaw(order.ref);
      if (!fresh || fresh.status === 'delivered' || fresh.status === 'cancelled') {
        throw new Error('ออเดอร์นี้ปิดไปแล้วหรือถูกยกเลิก สลิปใบนี้ยังไม่ถูกใช้');
      }
      db.prepare('INSERT INTO used_slips (ref, order_ref, amount, bank, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(parsed.ref, order.ref, recordedAmt, parsed.bankName, now);
      const voucherCodes = Array.isArray(fresh.voucherCodes) ? [...fresh.voucherCodes] : [];
      voucherCodes.push(`SLIP:${parsed.ref} (${parsed.bankName})`);
      const upd = db.prepare(`
        UPDATE web_orders
        SET voucher_codes_json = ?, status = 'pending_review', payment_method = 'promptpay_slip_review',
            slip_image_url = ?, slip_ref = ?, slip_bank = ?, slip_amount = ?, updated_at = ?
        WHERE ref = ? AND status NOT IN ('delivered', 'cancelled')
      `).run(
        JSON.stringify(voucherCodes),
        cleanSlipUrl,
        parsed.ref,
        parsed.bankName,
        recordedAmt,
        now,
        order.ref
      );
      if (!upd.changes) throw new Error('ออเดอร์นี้ปิดไปแล้วหรือถูกยกเลิก สลิปใบนี้ยังไม่ถูกใช้');
    });

    syncOrdersJsonMirror();
    return {
      order: getOrderRaw(order.ref),
      slip: parsed,
      amountReceived: recordedAmt,
      pendingReview: true
    };
  }

  function fulfillWebOrder(ref, nextStatusInput, serviceStatusInput = '') {
    const updated = withImmediateTx(() => fulfillWebOrderInner(ref, nextStatusInput, serviceStatusInput));
    syncOrdersJsonMirror();
    if (updated && (updated.status === 'paid' || updated.status === 'delivered')) {
      try { ext.applyReferralPayoutIfEligible(updated); } catch {}
    }
    return updated;
  }

  function fulfillWebOrderInner(ref, nextStatusInput, serviceStatusInput = '') {
    const order = getOrderRaw(ref);
    if (!order) throw new Error('ไม่พบออเดอร์นี้');

    // ใบที่รอตัดสินสลิปจำลอง: ปุ่มอนุมัติ/ส่งมอบทั่วไปของแอดมินต้องจบแบบจำลอง
    // ไม่เสกยอดจ่าย ไม่ตัดสต็อกจริง ไม่เผาคูปอง ไม่มอบสิทธิ์จริง
    // กดกลับไปรอจ่าย = ปฏิเสธสลิปจำลอง ส่วนยกเลิกเดินทางเดิมที่คืนการจองอยู่แล้ว
    if (isSimulatedSlipRef(order.slipRef) && order.status === 'pending_review') {
      if (nextStatusInput === 'delivered' || nextStatusInput === 'paid') {
        return approveSimulatedTestSlipInner(order).order;
      }
      if (nextStatusInput === 'pending_payment') {
        return rejectSimulatedTestSlipInner(order).order;
      }
    }

    // อนุมัติสลิปจำลองไปแล้ว ปุ่มทั่วไปกดซ้ำ/กดย้อนเป็นรอจ่าย/ยกเลิกไม่ได้
    // บอกตรงว่าอนุมัติไปแล้ว ไม่เงียบสำเร็จซ้ำและไม่ถอยใบที่ส่งจำลองแล้ว
    if ((order.status === 'delivered' || order.status === 'paid')
      && (order.paymentMethod === 'test_slip_simulated_approved' || isSimulatedSlipRef(order.slipRef))
      && ['delivered', 'paid', 'pending_payment', 'pending_review', 'cancelled'].includes(nextStatusInput)) {
      throw new Error(slipDecisionBlockReason(order, {
        approve: nextStatusInput === 'delivered' || nextStatusInput === 'paid',
        simulated: true
      }));
    }
    // ปฏิเสธสลิปจำลองไปแล้ว กดส่งของทั่วไปทับไม่ได้ ต้องส่งสลิปจำลองใหม่ก่อน
    if (order.paymentMethod === 'test_slip_simulated_rejected'
      && (nextStatusInput === 'delivered' || nextStatusInput === 'paid')) {
      throw new Error(slipDecisionBlockReason(order, { approve: true, simulated: true }));
    }

    let deliveredItem = order.deliveredItem;
    let roleId = order.roleId;
    let paidAmount = Number(order.paidAmount || 0);

    const finalStatus = ['pending_payment', 'pending_review', 'paid', 'delivered', 'cancelled'].includes(nextStatusInput)
      ? nextStatusInput
      : order.status;

    // ล็อกส่งมอบ/ทำเครื่องหมายจ่ายแล้ว: ต้องจ่ายครบก่อน (ยกเว้นออเดอร์ฟรี
    // หรือสลิป pending_review ยอดครบที่แอดมินอนุมัติด้วยการส่งมอบ)
    // ห้ามเสก paidAmount ให้เต็มราคาเองเหมือนเดิม
    if ((finalStatus === 'delivered' || finalStatus === 'paid') && order.status !== finalStatus) {
      const guard = canDeliverOrder(order);
      if (!guard.ok) throw new Error(guard.reason);
      if (guard.slipCredit > 0) {
        paidAmount = Math.round((paidAmount + guard.slipCredit) * 100) / 100;
      }
    }

    if (nextStatusInput === 'delivered' && order.status !== 'delivered' && order.source !== 'decos') {
      const check = canAutoDeliverOrder(order.ref);
      if (!check.ok) throw new Error(check.error);
      const deliv = deliverStockItemsForOrder(order);
      deliveredItem = deliv.deliveredItem;
      roleId = deliv.roleId;
    }

    if (finalStatus === 'cancelled' && order.status !== 'cancelled') {
      // คืนสต็อก/คูปองที่จองไว้ คูปองที่เผาไปแล้วตอนจ่ายไม่คืน (คืนเงินเป็นอีกขั้นตอน)
      releaseOrderReservations(order, {
        legacyCouponRestore: order.status === 'pending_payment' || order.status === 'pending_review'
      });
    }
    if ((finalStatus === 'paid' || finalStatus === 'delivered') && order.status !== finalStatus) {
      // แอดมินอนุมัติสลิป/ทำเครื่องหมายจ่ายแล้ว = จ่ายสำเร็จ เผาคูปองตอนนี้
      burnCouponForOrder(order.ref);
    }

    let nextServiceStatus = order.serviceStatus || '';
    if (['queued', 'in_progress', 'completed'].includes(serviceStatusInput)) {
      nextServiceStatus = serviceStatusInput;
    } else if (finalStatus === 'delivered' && order.category === 'service' && nextServiceStatus !== 'completed') {
      nextServiceStatus = 'in_progress';
    }

    db.prepare(`
      UPDATE web_orders
      SET role_id = ?, paid_amount = ?, status = ?, service_status = ?, delivered_item = ?, updated_at = ?
      WHERE ref = ?
    `).run(roleId, paidAmount, finalStatus, nextServiceStatus, deliveredItem, new Date().toISOString(), order.ref);

    return getOrderRaw(order.ref);
  }

  function updateOrderServiceStatus(ref, serviceStatusInput) {
    const order = getOrderRaw(ref);
    if (!order) throw new Error('ไม่พบออเดอร์นี้');
    if (!['queued', 'in_progress', 'completed'].includes(serviceStatusInput)) {
      throw new Error('สถานะคิวงานไม่ถูกต้อง');
    }
    db.prepare('UPDATE web_orders SET service_status = ?, updated_at = ? WHERE ref = ?')
      .run(serviceStatusInput, new Date().toISOString(), order.ref);
    syncOrdersJsonMirror();
    return getOrderRaw(order.ref);
  }

  function deliverExternalWebOrder(ref, deliveredItem) {
    const updated = withImmediateTx(() => {
      const order = getOrderRaw(ref);
      if (!order) throw new Error('ไม่พบออเดอร์นี้');
      if (isSimulatedSlipRef(order.slipRef)) {
        throw new Error('ออเดอร์นี้อยู่ในวงสลิปจำลอง ส่งของจริงจากนอกคลังไม่ได้ อนุมัติสลิปจำลองส่งจำลองแทน');
      }
      if (order.status !== 'delivered') {
        const guard = canDeliverOrder(order);
        if (!guard.ok) throw new Error(guard.reason);
        burnCouponForOrder(order.ref);
        // ส่งของจากนอกคลัง คีย์ที่จองไว้ไม่ได้ถูกใช้ คืนกลับไปขายต่อ
        releaseOrderReservations(order);
      }
      db.prepare(`
        UPDATE web_orders
        SET status = 'delivered', delivered_item = ?, auto_deliver_error = '', updated_at = ?
        WHERE ref = ?
      `).run(String(deliveredItem || '').trim().slice(0, 1500), new Date().toISOString(), order.ref);
      return getOrderRaw(order.ref);
    });
    syncOrdersJsonMirror();
    return updated;
  }

  // ออเดอร์เก่าที่จ่ายแล้วแต่ไม่เคยระบุเซิร์ฟ (สิทธิ์ค้างเงียบ): เจ้าของใบแจ้ง
  // รหัสเซิร์ฟย้อนหลังได้ครั้งเดียว เปลี่ยนเซิร์ฟหลังเปิดสิทธิ์ไปแล้วไม่ได้
  function setOrderGuildId(ref, guildId) {
    const cleanGuild = String(guildId || '').replace(/\s+/g, '');
    if (!/^\d{15,22}$/.test(cleanGuild)) {
      const err = new Error('รหัสเซิร์ฟเวอร์ Discord ต้องเป็นตัวเลข 15–22 หลัก');
      err.code = 'GUILD_ID_INVALID';
      throw err;
    }
    const order = getOrderRaw(ref);
    if (!order) throw new Error('ไม่พบออเดอร์นี้');
    if (order.status === 'cancelled') throw new Error('ออเดอร์นี้ยกเลิกแล้ว ระบุเซิร์ฟย้อนหลังไม่ได้');
    const current = String(order.guildId || '').trim();
    if (current && current !== cleanGuild) {
      throw new Error('ออเดอร์นี้ระบุเซิร์ฟไว้แล้ว เปลี่ยนเซิร์ฟเองไม่ได้ แจ้งแอดมินพร้อมเลขออเดอร์หน่อย');
    }
    if (!current) {
      db.prepare('UPDATE web_orders SET guild_id = ?, updated_at = ? WHERE ref = ? AND COALESCE(guild_id, \'\') = \'\'')
        .run(cleanGuild, new Date().toISOString(), order.ref);
      syncOrdersJsonMirror();
    }
    return getOrderRaw(order.ref);
  }

  function markOrderAutoDeliverError(ref, errorMsg) {
    const clean = String(ref || '').trim().toUpperCase();
    db.prepare('UPDATE web_orders SET auto_deliver_error = ?, updated_at = ? WHERE ref = ?')
      .run(String(errorMsg || '').slice(0, 240), new Date().toISOString(), clean);
    syncOrdersJsonMirror();
    return getOrderRaw(clean);
  }

  function getUserBalance(userId) {
    const cleanId = String(userId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return 0;
    return wallet.getBalance(cleanId);
  }

  // ยอดสองกระเป๋าของผู้ใช้คนเดียว โชว์คู่กันเสมอจะได้ไม่เข้าใจว่าเงินหาย
  // กระเป๋าเว็บใช้จ่ายร้านหลัก กระเป๋าเซิร์ฟใช้จ่ายยศของเซิร์ฟนั้น
  function getWalletBalances(guildId, userId) {
    return walletBridge.balances({ guildId, userId });
  }

  function transferWebToGuildWallet({ guildId, userId, amount, idempotencyKey } = {}) {
    const value = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(value) || value <= 0) throw new Error('ใส่จำนวนเงินที่จะโอนให้ถูกหน่อย');
    return walletBridge.transferWebToGuild({
      guildId,
      userId,
      amountSatang: toSatang(value),
      idempotencyKey
    });
  }

  // ปรับยอดพร้อมเขียนประวัติในธุรกรรม SQLite เดียว meta ใช้ระบุชนิด/อ้างอิง/คีย์กันซ้ำ
  // ผู้เรียกเดิมที่ recordWalletTransaction ตามหลังยังใช้ได้ ประวัติจะไม่ซ้ำสองแถว
  function adjustBotBalance(userId, deltaInput, meta = {}) {
    const cleanId = String(userId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
      throw new Error('Discord User ID ต้องเป็นตัวเลข 15–22 หลัก');
    }
    const delta = Math.round(Number(deltaInput) * 100) / 100;
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 100000) {
      throw new Error('จำนวนเงินต้องไม่เป็น 0 และไม่เกิน ±100,000 บาท');
    }
    const out = wallet.applyDelta({
      userId: cleanId,
      deltaSatang: toSatang(delta),
      kind: meta.kind || '',
      ref: meta.ref || '',
      note: meta.note || '',
      idempotencyKey: meta.idempotencyKey || ''
    });
    return {
      userId: cleanId,
      previous: out.previous,
      balance: out.balance,
      resultBalance: out.resultBalance,
      currentBalance: out.currentBalance,
      duplicate: out.duplicate,
      txId: out.txId
    };
  }

  /* --- Per-Guild Settings (Welcome Card, Branding, Role Shop & Payment Phone) --- */
  function normalizeGuildWalletPhone(raw) {
    const clean = String(raw ?? '').replace(/\D/g, '');
    if (!clean) return '';
    if (!/^0[689]\d{8}$/.test(clean) || clean === '0800000000') {
      throw new Error('เบอร์รับเงิน TrueMoney / พร้อมเพย์ไม่ถูก (กรอกเบอร์มือถือไทย 10 หลัก เช่น 0961234567)');
    }
    return clean;
  }

  function sanitizeRoleShopItems(rawList) {
    let arr = rawList;
    if (typeof arr === 'string') {
      try { arr = JSON.parse(arr); } catch { arr = []; }
    }
    if (!Array.isArray(arr)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < arr.length && out.length < 25; i++) {
      const it = arr[i];
      if (!it || typeof it !== 'object') continue;
      const roleId = String(it.roleId ?? '').replace(/[^0-9]/g, '').slice(0, 24);
      const title = String(it.title ?? '').replace(/[\r\n]/g, ' ').trim().slice(0, 80);
      const price = Math.round((Number(it.price) || 0) * 100) / 100;
      const description = String(it.description ?? '').replace(/[\r\n]/g, ' ').trim().slice(0, 120);
      const durationDays = Math.min(365, Math.max(0, Math.round(Number(it.durationDays) || 0)));
      if (!/^\d{15,22}$/.test(roleId) || !title || !Number.isFinite(price) || price <= 0 || price > 100000) {
        continue;
      }
      let id = String(it.id || `role_${roleId.slice(-6)}_${i + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
      if (!id || seen.has(id)) id = `role_${roleId.slice(-6)}_${out.length + 1}`;
      seen.add(id);
      out.push({ id, roleId, title, price, description, durationDays });
    }
    return out;
  }

  function sanitizeAutomodConfig(raw) {
    let obj = raw;
    if (typeof obj === 'string') {
      try { obj = JSON.parse(obj); } catch { obj = {}; }
    }
    const o = obj && typeof obj === 'object' ? obj : {};
    const rawWords = Array.isArray(o.blockedWords)
      ? o.blockedWords
      : Array.isArray(o.badWords)
        ? o.badWords
        : [];
    return {
      enabled: Boolean(o.enabled),
      antiInvite: o.antiInvite !== undefined ? Boolean(o.antiInvite) : true,
      antiSpam: Boolean(o.antiSpam),
      antiMassPing: o.antiMassPing !== undefined ? Boolean(o.antiMassPing) : true,
      antiRaid: Boolean(o.antiRaid ?? o.antiRaidEnabled),
      minAccountAgeDays: Math.min(90, Math.max(0, Math.round(Number(o.minAccountAgeDays) || 0))),
      antiRaidAction: o.antiRaidAction === 'kick' ? 'kick' : 'log',
      logChannelId: String(o.logChannelId || '').replace(/[^0-9]/g, '').slice(0, 24),
      blockedWords: rawWords.map(w => String(w || '').trim().slice(0, 40)).filter(Boolean).slice(0, 40)
    };
  }

  function sanitizeLevelingConfig(raw) {
    let obj = raw;
    if (typeof obj === 'string') {
      try { obj = JSON.parse(obj); } catch { obj = {}; }
    }
    const o = obj && typeof obj === 'object' ? obj : {};
    const rewards = Array.isArray(o.roleRewards)
      ? o.roleRewards
          .map(r => ({
            level: Math.min(100, Math.max(1, Math.round(Number(r?.level) || 1))),
            roleId: String(r?.roleId || '').replace(/[^0-9]/g, '').slice(0, 24)
          }))
          .filter(r => /^\d{15,22}$/.test(r.roleId))
          .slice(0, 12)
      : [];
    return {
      enabled: Boolean(o.enabled),
      xpPerMessage: Math.min(50, Math.max(5, Math.round(Number(o.xpPerMessage) || 15))),
      cooldownSec: Math.min(300, Math.max(5, Math.round(Number(o.cooldownSec) || 45))),
      announceChannelId: String(o.announceChannelId || '').replace(/[^0-9]/g, '').slice(0, 24),
      roleRewards: rewards
    };
  }

  function mapGuildSettingsRow(r) {
    if (!r) return null;
    return {
      guildId: r.guild_id,
      welcomeEnabled: Boolean(r.welcome_enabled),
      welcomeChannelId: r.welcome_channel_id || '',
      welcomeTitle: r.welcome_title || 'ยินดีต้อนรับสู่เซิร์ฟเวอร์!',
      welcomeMessage: r.welcome_message || 'สวัสดี {user} ยินดีต้อนรับสู่ {server} (สมาชิกคนที่ #{memberCount})',
      welcomeColor: r.welcome_color || '#e12d84',
      welcomeImage: r.welcome_image || '',
      autoRoleId: r.auto_role_id || '',
      ticketCategoryId: r.ticket_category_id || '',
      ticketLogChannelId: r.ticket_log_channel_id || '',
      staffRoleId: r.staff_role_id || '',
      botNickname: r.bot_nickname || '',
      botRoleColor: r.bot_role_color || '',
      embedColor: r.embed_color || '#e12d84',
      walletPhone: r.wallet_phone || '',
      paymentLogChannelId: r.payment_log_channel_id || '',
      roleShopItems: sanitizeRoleShopItems(r.role_shop_json || '[]'),
      automod: sanitizeAutomodConfig(r.automod_json || '{}'),
      leveling: sanitizeLevelingConfig(r.leveling_json || '{}'),
      renewalReminderDays: Math.min(14, Math.max(0, Math.round(Number(r.renewal_reminder_days ?? 3)))),
      testMode: Boolean(r.test_mode),
      testModeBy: r.test_mode_by || '',
      testModeAt: r.test_mode_at || '',
      roleShopClearedAt: r.role_shop_cleared_at || '',
      updatedAt: r.updated_at
    };
  }

  // หลักฐานรายการยศจากออเดอร์เดิม: แผงเดิมโดนแก้เป็นว่างไปแล้ว
  // หรือฐานย้ายเครื่องมาเปล่า ออเดอร์ที่มอบยศไปจริงยังอยู่ครบ
  // อ่านทุกแหล่งที่มีในเครื่องนี้ ออเดอร์ยศใน Discord ออเดอร์จำลอง
  // (อยู่ cat_cards.db) ออเดอร์เว็บที่จ่ายแล้ว และบันทึกมอบยศมีอายุ
  // เจ้าของลบหมดเองหลังออเดอร์ใบล่าสุด ไม่กู้ทับการลบนั้น
  // จำผลรอบที่กู้ไม่ได้ไว้เฉพาะตอนหลักฐานชุดเดิมเป๊ะ ๆ หลักฐานใหม่
  // โผล่มาเมื่อไร (กู้ไฟล์กลับ ออเดอร์ใบใหม่) ต้องลองกู้ทันที ไม่รอเวลา
  function roleShopEvidenceFingerprint(guildId) {
    const parts = [];
    for (const table of ['guild_role_orders', 'web_orders', 'guild_role_grants', 'test_orders']) {
      try {
        const cols = tableColumns(db, table);
        if (!cols.includes('guild_id')) { parts.push(`${table}:none`); continue; }
        const row = db.prepare(
          `SELECT COUNT(*) AS n, COALESCE(MAX(created_at), '') AS last
           FROM ${table} WHERE guild_id = ?`).get(guildId);
        parts.push(`${table}:${row.n}:${row.last}`);
      } catch { parts.push(`${table}:err`); }
    }
    try {
      const stat = fs.statSync(path.join(dataDir, 'cat_cards.db'));
      parts.push(`cat:${stat.size}:${Math.floor(stat.mtimeMs)}`);
    } catch { parts.push('cat:none'); }
    return parts.join('|');
  }
  function tableColumns(dbHandle, table) {
    try {
      return dbHandle.prepare(`PRAGMA table_info(${table})`).all()
        .map(col => col.name);
    } catch { return []; }
  }
  function collectRoleShopOrderEvidence(guildId) {
    // ใบ claimed คือหักเงินกระเป๋าเซิร์ฟไปแล้วรอปิดใบ เป็นหลักฐาน
    // ว่าเคยขายเหมือนใบที่มอบยศจบแล้ว ใบคืนเงินไม่นับ
    const rows = [];
    const push = (row, fields) => {
      const atMs = Date.parse(String(row?.created_at || ''));
      rows.push({ ...fields, atMs: Number.isFinite(atMs) ? atMs : 0 });
    };
    try {
      const cols = tableColumns(db, 'guild_role_orders');
      if (cols.includes('role_id')) {
        const titleExpr = cols.includes('role_title') ? 'role_title' : `''`;
        const durExpr = cols.includes('duration_days') ? 'duration_days' : '0';
        const itemExpr = cols.includes('item_id') ? 'item_id' : `''`;
        for (const row of db.prepare(`
          SELECT ${itemExpr} AS item_id, role_id, ${titleExpr} AS role_title,
            price_satang, ${durExpr} AS duration_days, created_at
          FROM guild_role_orders
          WHERE guild_id = ? AND status IN ('granted', 'superseded', 'claimed')
          ORDER BY created_at ASC, id ASC LIMIT 500`).all(guildId)) {
          push(row, {
            itemId: row.item_id, roleId: row.role_id, title: row.role_title,
            price: (Number(row.price_satang) || 0) / 100,
            durationDays: row.duration_days
          });
        }
      }
    } catch {}
    try {
      const cols = tableColumns(db, 'web_orders');
      if (cols.includes('guild_id') && cols.includes('role_id')) {
        const priceExpr = cols.includes('original_price')
          ? 'CASE WHEN original_price > 0 THEN original_price ELSE price END'
          : 'price';
        for (const row of db.prepare(`
          SELECT product_id, role_id, title, ${priceExpr} AS price, created_at
          FROM web_orders
          WHERE guild_id = ? AND role_id != ''
            AND status IN ('paid', 'delivered')
          ORDER BY created_at ASC LIMIT 500`).all(guildId)) {
          push(row, {
            itemId: '', roleId: row.role_id, title: row.title,
            price: row.price, durationDays: 0
          });
        }
      }
    } catch {}
    try {
      for (const row of db.prepare(`
        SELECT role_id, role_title, duration_days, created_at
        FROM guild_role_grants WHERE guild_id = ?
        ORDER BY created_at ASC, id ASC LIMIT 500`).all(guildId)) {
        push(row, {
          itemId: '', roleId: row.role_id, title: row.role_title,
          price: 0, durationDays: row.duration_days
        });
      }
    } catch {}
    // ออเดอร์จำลองอยู่ cat_cards.db โฟลเดอร์ข้อมูลเดียวกัน เปิดอ่านอย่างเดียว
    // ใบที่อนุมัติ/ส่งมอบแล้วเท่านั้นที่เป็นหลักฐานว่ายศนั้นเคยเปิดขาย
    const readSimulated = dbHandle => {
      const cols = tableColumns(dbHandle, 'test_orders');
      if (!cols.includes('role_id')) return;
      for (const row of dbHandle.prepare(`
        SELECT role_id, item_title, price, created_at FROM test_orders
        WHERE guild_id = ? AND role_id != ''
          AND status IN ('approved_test', 'delivered_test')
        ORDER BY created_at ASC LIMIT 500`).all(guildId)) {
        push(row, {
          itemId: '', roleId: row.role_id, title: row.item_title,
          price: row.price, durationDays: 0
        });
      }
    };
    try { readSimulated(db); } catch {}
    try {
      const testDbPath = path.join(dataDir, 'cat_cards.db');
      if (fs.existsSync(testDbPath)) {
        const testDb = new DatabaseSync(testDbPath, { readOnly: true });
        try { readSimulated(testDb); } finally { testDb.close(); }
      }
    } catch {}
    return rows;
  }

  // รายการว่างแต่หลักฐานออเดอร์บอกว่าเคยขาย กู้กลับเข้าฐานและสำเนา
  // ทันทีที่อ่านค่า เว็บ แผงจำลอง แผงหลัก และแผงขายยศเห็นชุดเดียวกัน
  // ไม่ต้องรอใครกดแผงหรือบันทึกอะไรก่อน
  function recoverRoleShopItemsFromOrders(guildId, currentSettings) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return null;
    if (roleShopRecovering.has(cleanId)) return null;
    const current = currentSettings && typeof currentSettings === 'object'
      ? currentSettings : null;
    if (current && sanitizeRoleShopItems(current.roleShopItems).length) {
      return null;
    }
    const fingerprint = roleShopEvidenceFingerprint(cleanId);
    if (roleShopEvidenceMiss.get(cleanId) === fingerprint) return null;
    const { items, latestAtMs } = guildSettingsMergePkg
      .roleShopItemsFromEvidence(collectRoleShopOrderEvidence(cleanId));
    if (!items.length
      || !guildSettingsMergePkg.canRecoverFromEvidence(current || {}, latestAtMs)) {
      roleShopEvidenceMiss.set(cleanId, fingerprint);
      return null;
    }
    roleShopRecovering.add(cleanId);
    try {
      const saved = saveGuildSettings(cleanId, { roleShopItems: items });
      if (!sanitizeRoleShopItems(saved.roleShopItems).length) {
        roleShopEvidenceMiss.set(cleanId, fingerprint);
        return null;
      }
      roleShopEvidenceMiss.delete(cleanId);
      return saved;
    } catch {
      roleShopEvidenceMiss.set(cleanId, fingerprint);
      return null;
    } finally {
      roleShopRecovering.delete(cleanId);
    }
  }

  function getGuildSettings(guildId) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
      return {
        guildId: '',
        welcomeEnabled: false,
        welcomeChannelId: '',
        welcomeTitle: 'ยินดีต้อนรับสู่เซิร์ฟเวอร์!',
        welcomeMessage: 'สวัสดี {user} ยินดีต้อนรับสู่ {server} (สมาชิกคนที่ #{memberCount})',
        welcomeColor: '#e12d84',
        welcomeImage: '',
        autoRoleId: '',
        ticketCategoryId: '',
        ticketLogChannelId: '',
        staffRoleId: '',
        botNickname: '',
        botRoleColor: '',
        embedColor: '#e12d84',
        walletPhone: '',
        paymentLogChannelId: '',
        roleShopItems: [],
        automod: sanitizeAutomodConfig({}),
        leveling: sanitizeLevelingConfig({}),
        renewalReminderDays: 3,
        testMode: false,
        testModeBy: '',
        testModeAt: '',
        roleShopClearedAt: ''
      };
    }
    let row = db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?').get(cleanId);
    if (!row || !sanitizeRoleShopItems(row.role_shop_json || '[]').length) {
      // ไฟล์สำเนาอาจกลับมาหลังเปิดร้าน (กู้ข้อมูลระหว่างทาง) หรือแถวในฐาน
      // เกิดก่อนตั้งยศขายจนรายการว่าง ยก/เติมจากสำเนาก่อนตอบ ไม่งั้น
      // แผงจำลองกับเว็บเห็นยศ 0 ทั้งที่แผงขายยศมีรายการ และบันทึกครั้ง
      // ต่อไปจะเขียนสำเนาทับจนรายการหายจริง
      if (importGuildSettingsMirror(cleanId)) {
        row = db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?').get(cleanId);
        syncGuildSettingsMirror();
      }
    }
    if (!row || !sanitizeRoleShopItems(row.role_shop_json || '[]').length) {
      // สำเนาก็ว่างหรือไม่มี แต่แผงเดิมอาจโดนแก้เป็นว่างไปแล้ว
      // หลักฐานสุดท้ายคือออเดอร์เดิม กู้กลับก่อนตอบทุกครั้งที่อ่าน
      // เจ้าของลบหมดเองหลังออเดอร์ใบล่าสุด ตัวกู้จะไม่ฟื้นให้
      const recovered = recoverRoleShopItemsFromOrders(
        cleanId, row ? mapGuildSettingsRow(row) : { roleShopItems: [] });
      if (recovered) return recovered;
    }
    if (row) return mapGuildSettingsRow(row);
    return {
      guildId: cleanId,
      welcomeEnabled: false,
      welcomeChannelId: '',
      welcomeTitle: 'ยินดีต้อนรับสู่เซิร์ฟเวอร์!',
      welcomeMessage: 'สวัสดี {user} ยินดีต้อนรับสู่ {server} (สมาชิกคนที่ #{memberCount})',
      welcomeColor: '#e12d84',
      welcomeImage: '',
      autoRoleId: '',
      ticketCategoryId: '',
      ticketLogChannelId: '',
      staffRoleId: '',
      botNickname: '',
      botRoleColor: '',
      embedColor: '#e12d84',
      walletPhone: '',
      paymentLogChannelId: '',
      roleShopItems: [],
      automod: sanitizeAutomodConfig({}),
      leveling: sanitizeLevelingConfig({}),
      renewalReminderDays: 3,
      testMode: false,
      testModeBy: '',
      testModeAt: '',
      roleShopClearedAt: ''
    };
  }

  function saveGuildSettings(guildId, patch = {}) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) throw new Error('เลือกเซิร์ฟ Discord ให้ถูกหน่อย');
    const prev = getGuildSettings(cleanId);
    const cleanSnowflake = v => String(v ?? '').replace(/[^0-9]/g, '').slice(0, 24);
    const allowedGifs = new Set(listGifAssets(rootDir).map(g => g.rawPath));
    const imgRaw = typeof patch.welcomeImage === 'string' ? patch.welcomeImage.trim() : prev.welcomeImage;
    const isSafeUpload = /^\/uploads\/[a-zA-Z0-9_.-]+$/.test(imgRaw);
    const validImg = !imgRaw || allowedGifs.has(imgRaw) || isSafeUpload || /^https?:\/\/.+/.test(imgRaw)
      ? imgRaw
      : prev.welcomeImage;

    const nextBotNick = patch.botNickname !== undefined
      ? String(patch.botNickname ?? '').replace(/[\r\n]/g, ' ').trim().slice(0, 32)
      : prev.botNickname;
    let nextBotRoleColor = prev.botRoleColor;
    if (patch.botRoleColor !== undefined) {
      const rawRoleCol = String(patch.botRoleColor ?? '').trim();
      nextBotRoleColor = rawRoleCol === ''
        ? ''
        : /^#[0-9a-fA-F]{6}$/.test(rawRoleCol) ? rawRoleCol : prev.botRoleColor;
    }
    const nextEmbedColor = /^#[0-9a-fA-F]{6}$/.test(String(patch.embedColor || ''))
      ? String(patch.embedColor)
      : (prev.embedColor || '#e12d84');

    const nextWalletPhone = patch.walletPhone !== undefined
      ? normalizeGuildWalletPhone(patch.walletPhone)
      : prev.walletPhone;
    const nextPaymentLogChannelId = patch.paymentLogChannelId !== undefined
      ? cleanSnowflake(patch.paymentLogChannelId)
      : prev.paymentLogChannelId;
    // รายการว่างจากจอที่โหลดค่าเก่าไม่ครบ ห้ามล้างรายการจริงทั้งชุดเงียบ ๆ
    // เจ้าของลบยศขายหมดเองจริงต้องมีหลักฐานว่าเห็นชุดเดิมครบก่อนลบ
    // ธงล้างอย่างเดียวไม่พอ จอว่างค้างก็ส่งธงนั้นมาได้ (กติกากลางตัวเดียว)
    const guardedRoleShop = guildSettingsMergePkg.guardRoleShopItemsForSave(prev, patch);
    const nextRoleShopItems = guardedRoleShop.items;
    const nextAutomod = patch.automod !== undefined
      ? sanitizeAutomodConfig(patch.automod)
      : (prev.automod || sanitizeAutomodConfig({}));
    const nextLeveling = patch.leveling !== undefined
      ? sanitizeLevelingConfig(patch.leveling)
      : (prev.leveling || sanitizeLevelingConfig({}));
    // โหมดจำลอง: เปลี่ยนได้เฉพาะเมื่อ patch ระบุชัด บันทึกคนเปิด/เวลาด้วย
    // (ชั้นที่เรียกต้องตรวจสิทธิ์เจ้าของเซิร์ฟเวอร์/แอดมินมาก่อนเสมอ)
    const nextTestMode = patch.testMode !== undefined ? Boolean(patch.testMode) : prev.testMode;
    const testModeChanged = nextTestMode !== prev.testMode;
    const nextRenewalDays = patch.renewalReminderDays !== undefined
      ? Math.min(14, Math.max(0, Math.round(Number(patch.renewalReminderDays) || 0)))
      : (prev.renewalReminderDays ?? 3);

    const next = {
      guildId: cleanId,
      welcomeEnabled: patch.welcomeEnabled !== undefined ? Boolean(patch.welcomeEnabled) : prev.welcomeEnabled,
      welcomeChannelId: patch.welcomeChannelId !== undefined ? cleanSnowflake(patch.welcomeChannelId) : prev.welcomeChannelId,
      welcomeTitle: String(patch.welcomeTitle ?? prev.welcomeTitle).trim().slice(0, 120) || 'ยินดีต้อนรับสู่เซิร์ฟเวอร์!',
      welcomeMessage: String(patch.welcomeMessage ?? prev.welcomeMessage).trim().slice(0, 600) || 'สวัสดี {user} ยินดีต้อนรับ!',
      welcomeColor: /^#[0-9a-fA-F]{6}$/.test(String(patch.welcomeColor || '')) ? String(patch.welcomeColor) : prev.welcomeColor,
      welcomeImage: validImg,
      autoRoleId: patch.autoRoleId !== undefined ? cleanSnowflake(patch.autoRoleId) : prev.autoRoleId,
      ticketCategoryId: patch.ticketCategoryId !== undefined ? cleanSnowflake(patch.ticketCategoryId) : prev.ticketCategoryId,
      ticketLogChannelId: patch.ticketLogChannelId !== undefined ? cleanSnowflake(patch.ticketLogChannelId) : prev.ticketLogChannelId,
      staffRoleId: patch.staffRoleId !== undefined ? cleanSnowflake(patch.staffRoleId) : prev.staffRoleId,
      botNickname: nextBotNick,
      botRoleColor: nextBotRoleColor,
      embedColor: nextEmbedColor,
      walletPhone: nextWalletPhone,
      paymentLogChannelId: nextPaymentLogChannelId,
      roleShopItems: nextRoleShopItems,
      automod: nextAutomod,
      leveling: nextLeveling,
      renewalReminderDays: nextRenewalDays,
      testMode: nextTestMode,
      testModeBy: testModeChanged ? cleanSnowflake(patch.testModeBy) : (prev.testModeBy || ''),
      testModeAt: testModeChanged ? new Date().toISOString() : (prev.testModeAt || ''),
      // ลบหมดเองจริงจดเวลาไว้ แผงเดิมจะไม่ฟื้นรายการกลับมา
      // มีรายการกลับมาเมื่อไรเครื่องหมายนี้หมดความหมายทันที
      roleShopClearedAt: nextRoleShopItems.length
        ? ''
        : (guardedRoleShop.cleared
          ? new Date().toISOString()
          : (prev.roleShopClearedAt || '')),
      updatedAt: new Date().toISOString()
    };

    // อัปเดตแถวเดิมตรง ๆ ไม่ลบแล้วใส่ใหม่ ตัวกันในฐานข้อมูลจะได้เห็น
    // รายการเดิมก่อนเขียนทับและปฏิเสธรายการว่างที่ไม่มีเครื่องหมายลบ
    db.prepare(`
      INSERT INTO guild_settings
        (guild_id, welcome_enabled, welcome_channel_id, welcome_title, welcome_message, welcome_color, welcome_image, auto_role_id, ticket_category_id, ticket_log_channel_id, staff_role_id, bot_nickname, bot_role_color, embed_color, wallet_phone, payment_log_channel_id, role_shop_json, automod_json, leveling_json, renewal_reminder_days, test_mode, test_mode_by, test_mode_at, role_shop_cleared_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(guild_id) DO UPDATE SET
        welcome_enabled = excluded.welcome_enabled,
        welcome_channel_id = excluded.welcome_channel_id,
        welcome_title = excluded.welcome_title,
        welcome_message = excluded.welcome_message,
        welcome_color = excluded.welcome_color,
        welcome_image = excluded.welcome_image,
        auto_role_id = excluded.auto_role_id,
        ticket_category_id = excluded.ticket_category_id,
        ticket_log_channel_id = excluded.ticket_log_channel_id,
        staff_role_id = excluded.staff_role_id,
        bot_nickname = excluded.bot_nickname,
        bot_role_color = excluded.bot_role_color,
        embed_color = excluded.embed_color,
        wallet_phone = excluded.wallet_phone,
        payment_log_channel_id = excluded.payment_log_channel_id,
        role_shop_json = excluded.role_shop_json,
        automod_json = excluded.automod_json,
        leveling_json = excluded.leveling_json,
        renewal_reminder_days = excluded.renewal_reminder_days,
        test_mode = excluded.test_mode,
        test_mode_by = excluded.test_mode_by,
        test_mode_at = excluded.test_mode_at,
        role_shop_cleared_at = excluded.role_shop_cleared_at,
        updated_at = excluded.updated_at
    `).run(
      next.guildId,
      next.welcomeEnabled ? 1 : 0,
      next.welcomeChannelId,
      next.welcomeTitle,
      next.welcomeMessage,
      next.welcomeColor,
      next.welcomeImage,
      next.autoRoleId,
      next.ticketCategoryId,
      next.ticketLogChannelId,
      next.staffRoleId,
      next.botNickname,
      next.botRoleColor,
      next.embedColor,
      next.walletPhone,
      next.paymentLogChannelId,
      JSON.stringify(next.roleShopItems),
      JSON.stringify(next.automod),
      JSON.stringify(next.leveling),
      next.renewalReminderDays,
      next.testMode ? 1 : 0,
      next.testModeBy,
      next.testModeAt,
      next.roleShopClearedAt,
      next.updatedAt
    );

    syncGuildSettingsMirror(cleanId);
    return next;
  }

  // กู้รายการยศจากแผงเดิมที่วางอยู่ เขียนกลับทั้งฐานและไฟล์สำเนา
  // ฐานกับสำเนาว่างหมดแต่แผงยังโชว์รายการครบ (ย้ายเครื่อง ฐานเริ่มใหม่)
  // เจ้าของลบหมดเองหลังวางแผงมีเครื่องหมายลบใหม่กว่าแผง ไม่กู้ทับ
  // มีรายการอยู่แล้วไม่แตะ ชุดที่บันทึกจริงชนะแผงเก่าเสมอ
  function adoptRecoveredRoleShopItems(guildId, rawItems, panelTimestampMs = 0) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return null;
    const items = sanitizeRoleShopItems(rawItems);
    const current = getGuildSettings(cleanId);
    if (!items.length || current.roleShopItems.length) return current;
    if (!guildSettingsMergePkg.canRecoverFromPanel(current, panelTimestampMs)) {
      return current;
    }
    return saveGuildSettings(cleanId, { roleShopItems: items });
  }

  /* --- Discord Ticket Ledger & Transcripts --- */
  function listTickets(guildId = '') {
    const clean = String(guildId || '').trim();
    const rows = /^\d{15,22}$/.test(clean)
      ? db.prepare('SELECT * FROM discord_tickets WHERE guild_id = ? ORDER BY created_at DESC LIMIT 50').all(clean)
      : db.prepare('SELECT * FROM discord_tickets ORDER BY created_at DESC LIMIT 50').all();
    return rows.map(r => {
      let transcript = [];
      try { transcript = JSON.parse(r.transcript_json || '[]'); } catch {}
      return {
        id: r.id,
        guildId: r.guild_id,
        channelId: r.channel_id,
        openerId: r.opener_id,
        openerTag: r.opener_tag,
        topic: r.topic,
        status: r.status,
        closedBy: r.closed_by || '',
        messageCount: Array.isArray(transcript) ? transcript.length : 0,
        createdAt: r.created_at,
        closedAt: r.closed_at
      };
    });
  }

  function recordTicketOpen({ guildId, channelId, openerId, openerTag, topic }) {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR REPLACE INTO discord_tickets
        (guild_id, channel_id, opener_id, opener_tag, topic, status, created_at, closed_at, transcript_json, closed_by)
      VALUES (?, ?, ?, ?, ?, 'open', ?, '', '[]', '')
    `).run(
      String(guildId || ''),
      String(channelId || ''),
      String(openerId || ''),
      String(openerTag || '').slice(0, 80),
      String(topic || 'ติดต่อสอบถาม').slice(0, 100),
      now
    );
  }

  function getTicketByChannelId(channelId) {
    const row = db.prepare('SELECT * FROM discord_tickets WHERE channel_id = ?').get(String(channelId || ''));
    if (!row) return null;
    let transcript = [];
    try { transcript = JSON.parse(row.transcript_json || '[]'); } catch {}
    return {
      id: row.id,
      guildId: row.guild_id,
      channelId: row.channel_id,
      openerId: row.opener_id,
      openerTag: row.opener_tag,
      topic: row.topic,
      status: row.status,
      closedBy: row.closed_by || '',
      transcript: Array.isArray(transcript) ? transcript : [],
      createdAt: row.created_at,
      closedAt: row.closed_at
    };
  }

  function recordTicketClosed(channelId, opts = {}) {
    const transcript = Array.isArray(opts?.transcript)
      ? opts.transcript.slice(0, 120).map(m => ({
          authorTag: String(m?.authorTag || 'User').slice(0, 60),
          authorId: String(m?.authorId || '').slice(0, 32),
          isBot: Boolean(m?.isBot),
          content: String(m?.content || '').slice(0, 1000),
          attachments: Array.isArray(m?.attachments) ? m.attachments.slice(0, 4).map(String) : [],
          createdAt: String(m?.createdAt || '')
        }))
      : null;
    const closedBy = String(opts?.closedBy || '').slice(0, 80);
    if (transcript) {
      db.prepare(`
        UPDATE discord_tickets SET status = 'closed', closed_at = ?, transcript_json = ?, closed_by = ? WHERE channel_id = ?
      `).run(new Date().toISOString(), JSON.stringify(transcript), closedBy, String(channelId || ''));
    } else {
      db.prepare(`
        UPDATE discord_tickets SET status = 'closed', closed_at = ?, closed_by = COALESCE(NULLIF(?, ''), closed_by) WHERE channel_id = ?
      `).run(new Date().toISOString(), closedBy, String(channelId || ''));
    }
  }

  // --- เลิกทำปิด Ticket คืนจริง ---
  // หาแถวจากห้องเดิมหรือห้องก่อนหน้า (หลังสร้างห้องใหม่ channel_id เปลี่ยน)
  function getTicketForReopen(channelId) {
    const clean = String(channelId || '');
    const row = db.prepare(
      'SELECT channel_id FROM discord_tickets WHERE channel_id = ? OR prev_channel_id = ?'
    ).get(clean, clean);
    return row ? getTicketByChannelId(row.channel_id) : null;
  }

  // claim สิทธิ์เปิดใหม่แบบ atomic: ชนะคนเดียวเท่านั้นที่ได้สร้างห้องใหม่
  // คำขอแข่งกันตัวอื่นเห็น status='reopening' แล้วถูกปฏิเสธ ไม่สร้างห้องซ้ำ
  // claim ค้างเกิน 2 นาที (โปรเซสตายกลางทาง) ดึงสิทธิ์ใหม่ได้
  function claimTicketReopen(channelId, nowMs = Date.now()) {
    const ticket = getTicketForReopen(channelId);
    if (!ticket) return { ok: false, error: 'ไม่พบ Ticket นี้ในระบบ' };
    if (ticket.status === 'open') return { ok: true, alreadyOpen: true, ticket };
    const staleBefore = new Date(nowMs - 120000).toISOString();
    const info = db.prepare(`
      UPDATE discord_tickets SET status = 'reopening', reopen_claimed_at = ?
      WHERE channel_id = ? AND (status = 'closed'
        OR (status = 'reopening' AND reopen_claimed_at < ?))
    `).run(new Date(nowMs).toISOString(), ticket.channelId, staleBefore);
    if (info.changes !== 1) {
      return { ok: false, error: 'Ticket นี้กำลังถูกเปิดใหม่โดยคำขออื่นอยู่' };
    }
    return { ok: true, alreadyOpen: false, ticket: getTicketByChannelId(ticket.channelId) };
  }

  // เปิดใหม่สำเร็จ: ชี้แถวเดิมไปห้องใหม่ (หรือห้องเดิมถ้ายังไม่ถูกลบ) สถานะ open
  function completeTicketReopen(channelId, newChannelId) {
    const ticket = getTicketForReopen(channelId);
    if (!ticket) return null;
    const target = String(newChannelId || ticket.channelId);
    db.prepare(`
      UPDATE discord_tickets
      SET prev_channel_id = ?, channel_id = ?, status = 'open',
          closed_at = '', closed_by = '', reopen_claimed_at = ''
      WHERE channel_id = ?
    `).run(ticket.channelId === target ? '' : ticket.channelId, target, ticket.channelId);
    return getTicketByChannelId(target);
  }

  // เปิดใหม่ไม่สำเร็จ: คืนสถานะ closed เดิม ไม่ค้าง reopening
  function cancelTicketReopen(channelId) {
    const ticket = getTicketForReopen(channelId);
    if (!ticket) return;
    db.prepare(`
      UPDATE discord_tickets SET status = 'closed', reopen_claimed_at = ''
      WHERE channel_id = ? AND status = 'reopening'
    `).run(ticket.channelId);
  }

  function getRecentActivity(limit = 20) {
    const orders = db.prepare('SELECT ref, title, price, paid_amount, status, payment_method, contact, is_test, test_reason, slip_ref, coupon_code, voucher_codes_json, created_at, updated_at FROM web_orders ORDER BY updated_at DESC LIMIT ?').all(limit);
    const tickets = db.prepare('SELECT guild_id, channel_id, opener_tag, topic, status, created_at, closed_at FROM discord_tickets ORDER BY created_at DESC LIMIT ?').all(limit);
    const events = [];
    for (const o of orders) {
      events.push({
        kind: 'order',
        ts: o.updated_at || o.created_at,
        title: `ออเดอร์ ${o.ref} · ${o.title}`,
        detail: `${o.contact} · ฿${o.paid_amount || 0}/฿${o.price} (${o.payment_method || 'voucher'})${isTestOrder(o) ? ' · ออเดอร์จำลอง ไม่นับยอดขายจริง' : ''}`,
        isTest: isTestOrder(o),
        status: o.status
      });
    }
    for (const t of tickets) {
      events.push({
        kind: 'ticket',
        ts: t.closed_at || t.created_at,
        title: `Ticket ${t.topic || 'สอบถาม'}`,
        detail: `${t.opener_tag || '-'} · ห้อง ${t.channel_id}`,
        status: t.status
      });
    }
    events.sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')));
    return events.slice(0, limit);
  }

  /* --- Analytics & Revenue Snapshot --- */
  function getAnalyticsSnapshot() {
    const orders = readWebOrders();
    const balances = wallet.listBalances();
    const xmSuccess = Object.values(readXmJson('orders_success'));

    let webRevenue = 0;
    let couponSavings = 0;
    let paidCount = 0;
    let deliveredCount = 0;
    let pendingCount = 0;
    let decosOrders = 0;
    let stockOrders = 0;
    // ออเดอร์จำลองแยกออกจากยอดจริงทุกตัว แอดมินดูยอดจำลองแยกได้จาก testOrders
    // ใบจำลองฝั่งเว็บนับแยกไว้หักออกจากจำนวนใบเว็บ ใบจำลองจาก Discord
    // ไม่ได้อยู่ในรายการใบเว็บ หักรวมกันจะได้จำนวนใบจริงติดลบ
    let webTestTotalOrders = 0;
    let testTotalOrders = 0;
    let testPaidCount = 0;
    let testRevenue = 0;
    const productCounts = new Map();

    // กราฟ 7 วันตามเวลาไทย รวมวันนี้เป็นแท่งสุดท้ายเสมอ
    const dailyMap = new Map();
    for (let i = 6; i >= 0; i--) {
      const key = bangkokDateKey(Date.now() - i * 86400_000);
      dailyMap.set(key, { date: key, label: key.slice(5), revenue: 0, orders: 0 });
    }

    for (const o of orders) {
      if (isTestOrder(o)) {
        webTestTotalOrders++;
        testTotalOrders++;
        if (o.status === 'paid' || o.status === 'delivered') {
          testPaidCount++;
          testRevenue += Number(o.paidAmount) || Number(o.price) || 0;
        }
        continue;
      }
      if (o.source === 'decos') decosOrders++;
      else stockOrders++;

      if (o.status === 'paid' || o.status === 'delivered') {
        const amt = Number(o.paidAmount) || Number(o.price) || 0;
        webRevenue += amt;
        couponSavings += Number(o.discountAmount || 0);
        paidCount++;
        if (o.status === 'delivered') deliveredCount++;
        const createdMs = Date.parse(o.createdAt || '');
        const dayKey = Number.isFinite(createdMs) ? bangkokDateKey(createdMs) : '';
        if (dailyMap.has(dayKey)) {
          const slot = dailyMap.get(dayKey);
          slot.revenue = Math.round((slot.revenue + amt) * 100) / 100;
          slot.orders += 1;
        }
        const pKey = o.title || 'สินค้า';
        const cur = productCounts.get(pKey) || { title: pKey, count: 0, revenue: 0 };
        cur.count += 1;
        cur.revenue = Math.round((cur.revenue + amt) * 100) / 100;
        productCounts.set(pKey, cur);
      } else if (o.status === 'pending_payment' || o.status === 'pending_review') {
        pendingCount++;
      }
    }

    // ใบจำลองจาก Discord อยู่คนละไฟล์ นับเข้ากองจำลองเท่านั้น
    // ไม่แตะยอดขายจริง กราฟรายวัน หรือจำนวนใบจริงด้านบนเลย
    const countedTestRefs = new Set(orders.filter(isTestOrder).map(o => o.ref));
    for (const o of readDiscordTestOrders(300)) {
      if (countedTestRefs.has(o.ref)) continue;
      countedTestRefs.add(o.ref);
      testTotalOrders++;
      if (o.status === 'delivered') {
        testPaidCount++;
        testRevenue += Number(o.price) || 0;
      }
    }

    const pendingReviewCount = orders.filter(o => o.status === 'pending_review' && !isTestOrder(o)).length;
    const botWalletTotal = Object.values(balances).reduce((s, v) => s + (Number(v) || 0), 0);
    const openTicketsCount = db.prepare("SELECT COUNT(*) AS cnt FROM discord_tickets WHERE status = 'open'").get()?.cnt || 0;

    return {
      totalOrders: orders.length - webTestTotalOrders,
      testOrders: {
        totalOrders: testTotalOrders,
        paidCount: testPaidCount,
        revenue: Math.round(testRevenue * 100) / 100
      },
      paidCount,
      deliveredCount,
      pendingCount,
      pendingReviewCount,
      webRevenue: Math.round(webRevenue * 100) / 100,
      couponSavings: Math.round(couponSavings * 100) / 100,
      botWalletTotal: Math.round(botWalletTotal * 100) / 100,
      botUsersCount: Object.keys(balances).length,
      xmSuccessCount: xmSuccess.length,
      openTicketsCount,
      split: { stockOrders, decosOrders },
      topProducts: [...productCounts.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5),
      dailySeries: [...dailyMap.values()],
      chart: [...dailyMap.values()],
      today: (() => {
        const t = dailyMap.get(bangkokDateKey(Date.now())) || { date: bangkokDateKey(Date.now()), revenue: 0, orders: 0 };
        return { date: t.date, revenue: t.revenue, orders: t.orders };
      })(),
      todayRevenue: (dailyMap.get(bangkokDateKey(Date.now())) || { revenue: 0 }).revenue
    };
  }

  function getPublicStoreStats() {
    // นับเฉพาะใบจริง ใบเก่าธงหายแต่สลิป/คูปอง/ป้ายจำลองยังอยู่ก็ไม่นับ
    const completedOrders = db.prepare(
      "SELECT ref, status, slip_ref, coupon_code, is_test, test_reason, payment_method, voucher_codes_json FROM web_orders WHERE status IN ('paid', 'delivered')"
    ).all().filter(o => !isTestOrder(o)).length;
    const totalProducts = db.prepare('SELECT COUNT(*) AS cnt FROM stock_products').get()?.cnt || 0;
    const guildsConfigured = db.prepare('SELECT COUNT(*) AS cnt FROM guild_settings').get()?.cnt || 0;
    return {
      completedOrders: Number(completedOrders),
      totalProducts: Number(totalProducts),
      guildsConfigured: Number(guildsConfigured)
    };
  }

  // แอดมินติด/ถอดธงออเดอร์จำลองย้อนหลังได้ ไม่ลบข้อมูล แค่แยกออกจากยอดจริง
  function markOrderAsTest(ref, isTest = true, reason = '') {
    const order = getOrderRaw(ref);
    if (!order) throw new Error('ไม่พบออเดอร์นี้');
    const nextReason = isTest
      ? String(reason || order.testReason || 'แอดมินทำเครื่องหมายเป็นออเดอร์จำลอง').slice(0, 160)
      : '';
    db.prepare('UPDATE web_orders SET is_test = ?, test_reason = ?, updated_at = ? WHERE ref = ?')
      .run(isTest ? 1 : 0, nextReason, new Date().toISOString(), order.ref);
    syncOrdersJsonMirror();
    return getOrderRaw(order.ref);
  }

  // แอดมินแยกดูออเดอร์จริง/จำลอง: listOrdersByTestFlag(true) = เฉพาะจำลอง
  function listOrdersByTestFlag(isTest = true, limit = 100) {
    const safeLimit = Math.min(300, Math.max(1, Math.floor(Number(limit) || 100)));
    return readWebOrders().filter(o => isTestOrder(o) === Boolean(isTest)).slice(0, safeLimit);
  }

  function getTestOrderSummary() {
    const orders = readWebOrders();
    const test = orders.filter(isTestOrder);
    const paid = test.filter(o => o.status === 'paid' || o.status === 'delivered');
    // ใบจำลองจาก Discord รวมในกองจำลองด้วย ยอดจริงด้านล่างไม่ขยับ
    const seenRefs = new Set(test.map(o => o.ref));
    const discordTest = readDiscordTestOrders(300).filter(o => !seenRefs.has(o.ref));
    const discordPaid = discordTest.filter(o => o.status === 'delivered');
    return {
      totalOrders: test.length + discordTest.length,
      paidCount: paid.length + discordPaid.length,
      revenue: Math.round((
        paid.reduce((sum, o) => sum + (Number(o.paidAmount) || Number(o.price) || 0), 0)
        + discordPaid.reduce((sum, o) => sum + (Number(o.price) || 0), 0)
      ) * 100) / 100,
      realTotalOrders: orders.length - test.length
    };
  }

  // สุขภาพข้อมูลสำหรับหลังบ้านและบันทึกตอนเริ่มระบบ แยกฐานใหม่
  // ออกจากฐานเดิม และเตือนเมื่อโฟลเดอร์ข้อมูลยังอยู่ในตัวแอป
  // ไม่คืนเบอร์รับเงินหรือรหัสลับใด ๆ มีแค่จำนวนแถวกับคำเตือน
  function getDataHealth() {
    const countOf = table => {
      try {
        return Number(db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get()?.cnt || 0);
      } catch {
        return 0;
      }
    };
    return assessDataPersistence({
      appRootDir: rootDir,
      dataDir,
      configuredDir: options.configuredDataDir || '',
      dbExistedBefore,
      counts: {
        orders: countOf('web_orders'),
        walletAccounts: countOf('wallet_accounts'),
        guildWalletAccounts: countOf('guild_wallet_accounts'),
        guildSettings: countOf('guild_settings')
      }
    });
  }

  // สำเนาฐานรายวันในโฟลเดอร์ข้อมูลเอง กันไฟล์ฐานเสียหรือเขียนทับพลาด
  // เก็บเจ็ดชุดล่าสุด ไม่ลบไฟล์อื่นนอกแบบชื่อของตัวเอง
  // สำเนานี้ไม่แทนพื้นที่เก็บถาวร เครื่องหายทั้งเครื่องยังต้องกู้จาก
  // ไฟล์สำรองเข้ารหัสที่ดาวน์โหลดเก็บไว้นอกเครื่อง
  function createLocalDbSnapshotIfDue() {
    try {
      if (!dbExistedBefore || !getDataHealth().hasData) return null;
      const backupDir = path.join(dataDir, 'backups');
      fs.mkdirSync(backupDir, { recursive: true });
      const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const existing = fs.readdirSync(backupDir)
        .filter(name => /^meovv-\d{8}-\d{6}\.db$/.test(name))
        .sort();
      if (existing.some(name => name.startsWith(`meovv-${day}-`))) return null;
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 8)
        + '-' + new Date().toISOString().slice(11, 19).replace(/:/g, '');
      const target = path.join(backupDir, `meovv-${stamp}.db`);
      db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
      const all = fs.readdirSync(backupDir)
        .filter(name => /^meovv-\d{8}-\d{6}\.db$/.test(name))
        .sort();
      for (const old of all.slice(0, Math.max(0, all.length - 7))) {
        try { fs.unlinkSync(path.join(backupDir, old)); } catch {}
      }
      return target;
    } catch {
      return null;
    }
  }

  function exportBackupSnapshot() {
    const guildRows = db.prepare('SELECT * FROM guild_settings').all();
    // ไฟล์สำรองต้องเก็บออเดอร์ครบทุกใบ ไม่ตัดที่สามร้อยใบแบบรายการจอ
    const backupOrders = db.prepare('SELECT * FROM web_orders ORDER BY created_at DESC').all().map(mapOrderRow);
    const walletSnapshot = collectWalletSnapshot(db);
    // ตัดเบอร์รับเงิน คีย์สต็อก รหัสใบเสร็จ โค้ดซอง และของที่ส่งแล้ว
    // ออกจากไฟล์ทุกครั้ง แม้ไฟล์จะเข้ารหัสต่อก็ตาม เหลือจำนวนคีย์ไว้
    // บอกเจ้าของว่ากู้ลงเครื่องใหม่แล้วต้องเติมคีย์กลับกี่ชิ้น
    const clean = sanitizeBackupSnapshot({
      exportedAt: new Date().toISOString(),
      stockProducts: listAdminStock(),
      coupons: listCoupons(),
      orders: backupOrders,
      // ยอดกระเป๋าทั้งสองชุดเป็นสตางค์ แยกหน่วยกันชัด กู้คืนได้จริง
      walletAccounts: walletSnapshot.walletAccounts,
      guildWalletAccounts: walletSnapshot.guildWalletAccounts,
      guildSettings: guildRows.map(r => getGuildSettings(r.guild_id))
    });
    // ไฟล์สำรองเก็บทุกใบ แต่ยอดแยกจริง/จำลองชัด ห้ามรวมยอดจากไฟล์นี้ปนกัน
    const summary = summarizeBackupSnapshot(clean);
    return {
      ...clean,
      orderSalesSummary: {
        realPaidOrders: summary.realPaidOrders,
        realRevenue: summary.realRevenue,
        simulatedPaidOrders: summary.simulatedPaidOrders,
        simulatedRevenue: summary.simulatedRevenue
      }
    };
  }

  /* --- Server Blueprint --- */
  function readBlueprint() {
    try {
      if (fs.existsSync(blueprintPath)) {
        const parsed = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));
        if (Array.isArray(parsed?.cats) && Array.isArray(parsed?.roles)) return parsed;
      }
    } catch {}
    return null;
  }

  function saveBlueprint(input) {
    if (!Array.isArray(input?.cats) || !input.cats.length || !Array.isArray(input?.roles) || !input.roles.length) {
      throw new Error('โครง Blueprint ยังไม่ครบ');
    }
    const clean = {
      themeColor: /^#[0-9a-fA-F]{6}$/.test(String(input.themeColor || '')) ? String(input.themeColor) : '#e12d84',
      cats: input.cats.slice(0, 12).map(c => ({
        name: String(c.name || 'หมวดหมู่').slice(0, 60),
        chs: (Array.isArray(c.chs) ? c.chs : []).slice(0, 15).map(ch => ({
          name: String(ch.name || 'general').slice(0, 60),
          type: ch.type === 'voice' ? 'voice' : 'text',
          access: ['public', 'member', 'staff'].includes(ch.access) ? ch.access : 'member',
          ...(ch.tag ? { tag: String(ch.tag).slice(0, 20) } : {}),
          ...(ch.topic ? { topic: String(ch.topic).trim().slice(0, 200) } : {})
        }))
      })),
      roles: input.roles.slice(0, 20).map(r => ({
        name: String(r.name || 'Member').slice(0, 50),
        color: /^#[0-9a-fA-F]{6}$/.test(String(r.color || '')) ? String(r.color) : '#e12d84',
        perm: ['admin', 'staff', 'vip', 'member'].includes(r.perm) ? r.perm : 'member'
      })),
      updatedAt: new Date().toISOString()
    };
    writeAtomic(blueprintPath, clean);
    return clean;
  }

  function listStoreReviews(limit = 12) {
    const safeLimit = Math.min(30, Math.max(1, Number(limit) || 12));
    const rows = db.prepare(`
      SELECT id, order_ref, author_name, product_title, rating, comment, created_at
      FROM store_reviews
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `).all(safeLimit);
    const agg = db.prepare('SELECT COUNT(*) AS cnt, AVG(rating) AS avg_rating FROM store_reviews').get();
    return {
      reviews: rows.map(r => ({
        id: r.id,
        orderRef: r.order_ref,
        authorName: r.author_name,
        productTitle: r.product_title,
        rating: Number(r.rating || 5),
        comment: r.comment,
        createdAt: r.created_at
      })),
      totalReviews: Number(agg?.cnt || 0),
      averageRating: agg?.cnt ? Math.round(Number(agg.avg_rating || 0) * 10) / 10 : 0
    };
  }

  function createVerifiedReview({ orderRef, receiptSecret = '', discordUserId = '', authorName = '', rating = 5, comment = '' }) {
    const cleanRef = String(orderRef || '').trim().toUpperCase();
    const order = getOrderRaw(cleanRef);
    if (!order) throw new Error('ไม่พบเลขที่ออเดอร์นี้ในระบบ');
    if (order.status !== 'paid' && order.status !== 'delivered') {
      throw new Error('รีวิวได้เฉพาะออเดอร์ที่จ่ายเงินหรือรับของแล้ว');
    }
    const ownerMatch = Boolean(discordUserId && order.discordUserId && String(discordUserId) === String(order.discordUserId));
    const secretMatch = safeMatchSecret(receiptSecret, order.receiptSecret);
    if (!ownerMatch && !secretMatch) {
      throw new Error('ใส่รหัสใบเสร็จ หรือเข้าสู่ระบบบัญชีที่สั่งออเดอร์นี้');
    }
    const cleanComment = String(comment || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 400);
    if (cleanComment.length < 4) {
      throw new Error('เขียนรีวิวอย่างน้อย 4 ตัวอักษรหน่อย');
    }
    const numRating = Math.min(5, Math.max(1, Math.round(Number(rating) || 5)));
    const cleanAuthor = String(authorName || order.contact || 'ผู้ซื้อยืนยันตัวตน').trim().slice(0, 60) || 'ผู้ซื้อยืนยันตัวตน';
    const existing = db.prepare('SELECT id FROM store_reviews WHERE order_ref = ?').get(order.ref);
    if (existing) {
      throw new Error('ออเดอร์นี้ได้ส่งรีวิวไปแล้ว');
    }
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO store_reviews (order_ref, author_name, product_title, rating, comment, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(order.ref, cleanAuthor, String(order.title || 'สินค้าในร้าน').slice(0, 120), numRating, cleanComment, now);
    const created = db.prepare('SELECT * FROM store_reviews WHERE order_ref = ?').get(order.ref);
    return {
      id: created.id,
      orderRef: created.order_ref,
      authorName: created.author_name,
      productTitle: created.product_title,
      rating: Number(created.rating),
      comment: created.comment,
      createdAt: created.created_at
    };
  }

  /* --- Expiring Guild Role Grants --- */
  function recordRoleGrant({ guildId, discordUserId, roleId, roleTitle = '', orderRef = '', durationDays = 0 }) {
    const cleanGuild = String(guildId || '').trim();
    const cleanUser = String(discordUserId || '').trim();
    const cleanRole = String(roleId || '').trim();
    const days = Math.min(365, Math.max(0, Math.round(Number(durationDays) || 0)));
    if (!/^\d{15,22}$/.test(cleanGuild) || !/^\d{15,22}$/.test(cleanUser) || !/^\d{15,22}$/.test(cleanRole) || days <= 0) {
      return null;
    }
    const now = new Date();
    const cleanRef = String(orderRef || '').slice(0, 32);
    // เลขอ้างอิงเดิมบันทึกซ้ำไม่บวกวันซ้ำ คืนใบเดิม
    if (cleanRef) {
      const dup = db.prepare(`SELECT * FROM guild_role_grants WHERE order_ref = ? AND guild_id = ? AND discord_user_id = ? AND role_id = ? AND revoked_at = '' ORDER BY id DESC LIMIT 1`).get(cleanRef, cleanGuild, cleanUser, cleanRole);
      if (dup) return { id: Number(dup.id), guildId: cleanGuild, discordUserId: cleanUser, roleId: cleanRole, durationDays: days, expiresAt: dup.expires_at, duplicate: true };
    }
    // ต่ออายุบวกจากวันหมดอายุเดิมที่ยังไม่หมด เวลาที่เหลือไม่หาย
    // ใบเดิมที่สั้นกว่าถูกปิดทิ้ง กันรอบกวาดถอดยศก่อนเวลา
    const active = db.prepare(`
      SELECT * FROM guild_role_grants
      WHERE guild_id = ? AND discord_user_id = ? AND role_id = ? AND revoked_at = '' AND expires_at > ?
      ORDER BY expires_at DESC
    `).all(cleanGuild, cleanUser, cleanRole, now.toISOString());
    const base = active.length ? new Date(active[0].expires_at).getTime() : now.getTime();
    const expiresAt = new Date(base + days * 86400_000).toISOString();
    const info = db.prepare(`
      INSERT INTO guild_role_grants (guild_id, discord_user_id, role_id, role_title, order_ref, duration_days, expires_at, revoked_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, '', ?)
    `).run(cleanGuild, cleanUser, cleanRole, String(roleTitle || '').slice(0, 80), cleanRef, days, expiresAt, now.toISOString());
    for (const row of active) {
      db.prepare(`UPDATE guild_role_grants SET revoked_at = ? WHERE id = ?`).run(now.toISOString(), row.id);
    }
    return { id: Number(info.lastInsertRowid), guildId: cleanGuild, discordUserId: cleanUser, roleId: cleanRole, durationDays: days, expiresAt, renewed: active.length > 0 };
  }

  function listGuildRoleGrants(guildId) {
    const cleanGuild = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanGuild)) return [];
    const rows = db.prepare(`
      SELECT * FROM guild_role_grants WHERE guild_id = ? ORDER BY created_at DESC LIMIT 60
    `).all(cleanGuild);
    return rows.map(r => ({
      id: r.id,
      guildId: r.guild_id,
      discordUserId: r.discord_user_id,
      roleId: r.role_id,
      roleTitle: r.role_title,
      orderRef: r.order_ref,
      durationDays: Number(r.duration_days || 0),
      expiresAt: r.expires_at,
      revokedAt: r.revoked_at,
      createdAt: r.created_at
    }));
  }

  function listDueRoleGrants(nowIso = new Date().toISOString()) {
    const rows = db.prepare(`
      SELECT * FROM guild_role_grants
      WHERE revoked_at = '' AND expires_at != '' AND expires_at <= ?
      ORDER BY expires_at ASC
      LIMIT 25
    `).all(nowIso);
    return rows.map(r => ({
      id: r.id,
      guildId: r.guild_id,
      discordUserId: r.discord_user_id,
      roleId: r.role_id,
      roleTitle: r.role_title,
      orderRef: r.order_ref,
      durationDays: Number(r.duration_days || 0),
      expiresAt: r.expires_at
    }));
  }

  function markRoleGrantRevoked(id) {
    db.prepare('UPDATE guild_role_grants SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), Number(id));
  }

  function listDueRenewalReminders(nowMs = Date.now()) {
    const rows = db.prepare(`
      SELECT g.*, COALESCE(s.renewal_reminder_days, 3) AS reminder_days
      FROM guild_role_grants g
      LEFT JOIN guild_settings s ON s.guild_id = g.guild_id
      WHERE g.revoked_at = '' AND g.reminder_sent_at = '' AND g.expires_at != ''
      LIMIT 40
    `).all();
    const out = [];
    for (const r of rows) {
      const days = Math.max(0, Number(r.reminder_days ?? 3));
      if (!days) continue;
      const expMs = Date.parse(r.expires_at);
      if (!Number.isFinite(expMs) || expMs <= nowMs) continue;
      if (expMs - nowMs <= days * 86400_000) {
        out.push({
          id: r.id,
          guildId: r.guild_id,
          discordUserId: r.discord_user_id,
          roleId: r.role_id,
          roleTitle: r.role_title,
          orderRef: r.order_ref,
          expiresAt: r.expires_at,
          remainingDays: Math.max(1, Math.ceil((expMs - nowMs) / 86400_000))
        });
      }
    }
    return out;
  }

  function markRoleReminderSent(id) {
    db.prepare('UPDATE guild_role_grants SET reminder_sent_at = ? WHERE id = ?').run(new Date().toISOString(), Number(id));
  }

  const ext = createStoreExtensions({
    db,
    getOrderRaw,
    getGuildSettings,
    saveGuildSettings,
    listAdminStock,
    upsertStockProduct,
    listCoupons,
    upsertCoupon,
    readWebOrders,
    adjustBotBalance,
    recordWalletTransaction,
    getUserBalance,
    getWalletBalances,
    transferWebToGuildWallet,
    syncStockJsonMirror,
    syncOrdersJsonMirror,
    syncGuildSettingsMirror,
    releaseOrderReservations
  });

  // กู้คืนรวมชุดเดียว: สินค้า คูปอง ค่าตั้งค่าเซิร์ฟใช้ทางเดิม
  // ออเดอร์กับยอดกระเป๋าเติมแบบไม่เขียนทับของปัจจุบัน
  // เบอร์รับเงินในไฟล์สำรองรุ่นเก่าถูกตัดทิ้งก่อนกู้ ไม่ให้ไฟล์เก่า
  // เปลี่ยนเบอร์รับเงินของร้านเงียบ ๆ เจ้าของกรอกเองเท่านั้น
  function previewOrRestoreBackup(snapshot, apply = false) {
    if (!snapshot || typeof snapshot !== 'object') {
      throw new Error('ไฟล์สำรองไม่ถูกต้อง');
    }
    // ไฟล์เก่าที่มีเบอร์รับเงินหรือรหัสลับติดมา ตัดทิ้งก่อนกู้ทุกครั้ง
    // ไม่ให้ไฟล์เก่าเปลี่ยนเบอร์รับเงินหรือพาคีย์เดิมกลับเข้าระบบเงียบ ๆ
    const cleanSnapshot = sanitizeBackupSnapshot(snapshot);
    const base = ext.previewOrRestoreBackup(cleanSnapshot, apply);
    // สรุปจากตัวไฟล์หลังตัดรหัสลับ แยกยอดจริง/จำลองและกระเป๋าสองชุด
    // ให้เจ้าของเช็กก่อนกดยืนยัน ไม่เชื่อตัวเลขสรุปที่ติดมากับไฟล์
    const counts = summarizeBackupSnapshot(cleanSnapshot);
    if (!apply) {
      return { applied: false, summary: { ...base.summary, ...counts } };
    }
    const restored = restoreOrdersAndWallets(db, cleanSnapshot);
    try { wallet.writeJsonMirror(); } catch {}
    try {
      const map = guildWallet.listBalances();
      const mirrorPath = path.join(dataDir, 'guild_balances.json');
      fs.writeFileSync(`${mirrorPath}.tmp`, JSON.stringify(map, null, 2));
      fs.renameSync(`${mirrorPath}.tmp`, mirrorPath);
    } catch {}
    try { syncOrdersJsonMirror(); } catch {}
    try { syncGuildSettingsMirror(); } catch {}
    return {
      applied: true,
      summary: { ...base.summary, ...counts, ...restored }
    };
  }

  createLocalDbSnapshotIfDue();

  return {
    db,
    readBotConfigRaw,
    sanitizeBotConfig,
    saveBotConfig,
    readXmJson,
    listPublicStock,
    listAdminStock,
    upsertStockProduct,
    deleteStockProduct,
    generateStockKeysForProduct,
    listCoupons,
    getCoupon,
    upsertCoupon,
    deleteCoupon,
    previewCoupon,
    getUserLoyalty,
    readWebOrders,
    listAdminOrders,
    searchAdminOrders,
    getOrderRaw,
    listGuildOrders,
    listUserWebOrders,
    listUserOrderHistory,
    createWebOrder,
    createGuildRoleOrder,
    expireStalePendingOrders,
    getOrderReservationState,
    getPublicOrderByRef,
    canAutoDeliverOrder,
    recordVoucherOrderPayment,
    payOrderWithWallet,
    reconcileWalletOrders,
    payOrderWithSlip,
    submitSimulatedTestSlip,
    decideSimulatedTestSlip,
    findSimulatedOrderForAdmin,
    submitSimulatedSlipForAdmin,
    decideSimulatedSlipForAdmin,
    claimSimulatedDmNotice,
    releaseSimulatedDmNotice,
    closeTestCoupon,
    expireTestCoupons,
    fulfillWebOrder,
    updateOrderServiceStatus,
    deliverExternalWebOrder,
    setOrderGuildId,
    markOrderAutoDeliverError,
    getUserBalance,
    getWalletBalances,
    transferWebToGuildWallet,
    adjustBotBalance,
    recordWalletTopup,
    recordWalletTransaction,
    listWalletTransactions,
    getGuildSettings,
    saveGuildSettings,
    adoptRecoveredRoleShopItems,
    recoverRoleShopItemsFromOrders,
    listTickets,
    getTicketByChannelId,
    recordTicketOpen,
    recordTicketClosed,
    getTicketForReopen,
    claimTicketReopen,
    completeTicketReopen,
    cancelTicketReopen,
    getRecentActivity,
    getAnalyticsSnapshot,
    getPublicStoreStats,
    markOrderAsTest,
    listOrdersByTestFlag,
    getTestOrderSummary,
    testCreditBalance,
    getWalletStatus: () => wallet.status(),
    reconcileWallet: () => wallet.reconciliation(),
    userPlanSummary,
    orderPlanInfo,
    exportBackupSnapshot,
    getDataHealth,
    dataDir,
    readBlueprint,
    saveBlueprint,
    listStoreReviews,
    createVerifiedReview,
    recordRoleGrant,
    listGuildRoleGrants,
    listDueRoleGrants,
    markRoleGrantRevoked,
    listDueRenewalReminders,
    markRoleReminderSent,
    ...ext,
    // ตัวกู้คืนรวมต้องชนะตัวเดิมใน ext ที่กู้เฉพาะสินค้า คูปอง ค่าตั้งค่า
    previewOrRestoreBackup
  };
}
