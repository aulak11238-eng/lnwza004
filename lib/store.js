import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { listGifAssets } from './assets.js';
import { createAppDatabase } from './db.js';
import { computeCouponDiscount, normalizeCouponCode, validateCouponInput } from './coupons.js';

import { verifyThaiSlipQr } from './payments.js';

const DEFAULT_STOCK = [
  {
    id: 'vip_role_30d',
    title: 'ยศ VIP ประจำเซิร์ฟเวอร์ (30 วัน)',
    category: 'vip',
    price: 59,
    badge: 'VIP Role',
    description: 'ปลดล็อกห้อง VIP + สีชื่อพิเศษ + สิทธิ์ส่ง GIF/สติ๊กเกอร์ (รับยศเข้าไอดีทันที)',
    image: 'https://images.unsplash.com/photo-1563089145-599997674d42?auto=format&fit=crop&w=800&q=80',
    roleId: '',
    unlimited: true,
    items: []
  },
  {
    id: 'nitro_promo_pack',
    title: 'ชุดโค้ดตกแต่ง & เซ็ตโปรโมชันร้าน',
    category: 'digital',
    price: 39,
    badge: 'Digital Stock',
    description: 'ส่งมอบรหัส/ลิงก์สินค้าในสต็อกทันทีหลังยืนยันยอดเงิน',
    image: 'https://images.unsplash.com/photo-1580484144342-caee18aff064?auto=format&fit=crop&w=800&q=80',
    roleId: '',
    unlimited: false,
    items: ['MEOVV-STARTER-001', 'MEOVV-STARTER-002', 'MEOVV-STARTER-003']
  },
  {
    id: 'server_pro_bundle',
    title: 'บริการจัดเซิร์ฟเวอร์ + บอท /meovv Pro',
    category: 'service',
    price: 99,
    badge: 'Service',
    description: 'จัดหมวดหมู่ ห้องแชท/เสียง ยศสี และติดตั้งระบบป้องกัน 5 ชั้นครบชุด',
    image: 'https://images.unsplash.com/photo-1757689153309-2b58698403d8?auto=format&fit=crop&w=800&q=80',
    roleId: '',
    unlimited: true,
    items: []
  }
];

export function createStoreManager(rootDir, botDir) {
  const botConfigPath = path.join(botDir, 'config.json');
  const dataDir = path.join(botDir, 'XM_DATA');
  const stockPath = path.join(dataDir, 'stock.json');
  const webOrdersPath = path.join(dataDir, 'web_orders.json');
  const blueprintPath = path.join(dataDir, 'blueprint.json');
  const guildSettingsPath = path.join(dataDir, 'guild_settings.json');

  fs.mkdirSync(dataDir, { recursive: true });
  const { db } = createAppDatabase(dataDir);

  function writeAtomic(targetPath, data) {
    fs.writeFileSync(targetPath + '.tmp', JSON.stringify(data, null, 2));
    fs.renameSync(targetPath + '.tmp', targetPath);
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
      writeAtomic(stockPath, seed);
    }

    const legacyImageMap = {
      vip_role_30d: 'https://images.unsplash.com/photo-1563089145-599997674d42?auto=format&fit=crop&w=800&q=80',
      nitro_promo_pack: 'https://images.unsplash.com/photo-1580484144342-caee18aff064?auto=format&fit=crop&w=800&q=80',
      server_pro_bundle: 'https://images.unsplash.com/photo-1757689153309-2b58698403d8?auto=format&fit=crop&w=800&q=80'
    };
    const updImg = db.prepare('UPDATE stock_products SET image = ?, updated_at = ? WHERE id = ? AND image LIKE \'/file_%.gif\'');
    const nowIso = new Date().toISOString();
    let imgChanged = false;
    for (const [id, newUrl] of Object.entries(legacyImageMap)) {
      const res = updImg.run(newUrl, nowIso, id);
      if (res.changes > 0) imgChanged = true;
    }
    if (imgChanged) {
      try { writeAtomic(stockPath, db.prepare('SELECT * FROM stock_products ORDER BY sort_order ASC, updated_at DESC').all().map(mapStockRow)); } catch {}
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
              String(o.receiptSecret || crypto.randomBytes(8).toString('hex')),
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

  function syncStockJsonMirror() {
    try {
      writeAtomic(stockPath, listAdminStock());
    } catch {}
  }

  function syncOrdersJsonMirror() {
    try {
      writeAtomic(webOrdersPath, readWebOrders().slice(0, 200));
    } catch {}
  }

  function syncGuildSettingsMirror() {
    try {
      const rows = db.prepare('SELECT * FROM guild_settings').all();
      const map = {};
      for (const r of rows) {
        map[r.guild_id] = mapGuildSettingsRow(r);
      }
      writeAtomic(guildSettingsPath, map);
    } catch {}
  }

  function readBotConfigRaw() {
    try {
      return JSON.parse(fs.readFileSync(botConfigPath, 'utf8'));
    } catch {
      return {
        TokenBot: '',
        AdminID: [],
        WalletPhone: '0800000000',
        Channel_Order_Customer: '',
        Channel_Order_Admin: '',
        Channel_Topup: '',
        Role_Topup_ID: '',
        ApiKey: '',
        ProfitPercent: 50,
        Color: '#e12d84',
        HomeImage: '/meovv-cat.gif'
      };
    }
  }

  function sanitizeBotConfig(cfg) {
    return {
      AdminID: Array.isArray(cfg.AdminID) ? cfg.AdminID.map(String) : [],
      WalletPhone: String(cfg.WalletPhone || '0800000000'),
      Channel_Order_Customer: String(cfg.Channel_Order_Customer || ''),
      Channel_Order_Admin: String(cfg.Channel_Order_Admin || ''),
      Channel_Topup: String(cfg.Channel_Topup || ''),
      Role_Topup_ID: String(cfg.Role_Topup_ID || ''),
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

    const rawPhone = String(body.WalletPhone ?? prev.WalletPhone ?? '0800000000').replace(/[^0-9]/g, '');
    const validPhone = /^0\d{9}$/.test(rawPhone) || /^\d{13}$/.test(rawPhone)
      ? rawPhone
      : (String(prev.WalletPhone || '').replace(/[^0-9]/g, '') || '0800000000');

    const profitVal = Number(body.ProfitPercent);
    const next = {
      TokenBot: '',
      AdminID: adminIds,
      WalletPhone: validPhone,
      Channel_Order_Customer: String(body.Channel_Order_Customer ?? prev.Channel_Order_Customer ?? '').replace(/[^0-9]/g, '').slice(0, 24),
      Channel_Order_Admin: String(body.Channel_Order_Admin ?? prev.Channel_Order_Admin ?? '').replace(/[^0-9]/g, '').slice(0, 24),
      Channel_Topup: String(body.Channel_Topup ?? prev.Channel_Topup ?? '').replace(/[^0-9]/g, '').slice(0, 24),
      Role_Topup_ID: String(body.Role_Topup_ID ?? prev.Role_Topup_ID ?? '').replace(/[^0-9]/g, '').slice(0, 24),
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
    try {
      if (!fs.existsSync(target)) return {};
      return JSON.parse(fs.readFileSync(target, 'utf8'));
    } catch {
      return {};
    }
  }

  /* --- Digital Stock Management (SQLite + JSON Mirror for Bot /stock) --- */
  function mapStockRow(r) {
    let items = [];
    try { items = JSON.parse(r.items_json || '[]'); } catch {}
    return {
      id: r.id,
      title: r.title,
      category: r.category || 'digital',
      price: Number(r.price) || 0,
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
    return rows.map(mapStockRow);
  }

  function listPublicStock() {
    return listAdminStock().map(p => ({
      id: p.id,
      title: p.title,
      category: p.category,
      price: p.price,
      badge: p.badge,
      description: p.description,
      image: p.image,
      roleId: p.roleId,
      unlimited: p.unlimited,
      availableCount: p.unlimited ? 999 : p.items.length
    }));
  }

  function upsertStockProduct(input) {
    const id = String(input.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '') || ('stk_' + crypto.randomBytes(4).toString('hex'));
    const title = String(input.title || '').trim().slice(0, 120);
    const price = Number(input.price);
    if (!title || !Number.isFinite(price) || price < 0) {
      throw new Error('กรุณาระบุชื่อสินค้าและราคาที่ถูกต้อง');
    }
    const allowedGifs = new Set(listGifAssets(rootDir).map(g => g.rawPath));
    const imgRaw = String(input.image || '').trim();
    const image = (!imgRaw || allowedGifs.has(imgRaw) || /^https?:\/\/.+/.test(imgRaw)) ? imgRaw : '';
    const items = Array.isArray(input.items)
      ? input.items.map(s => String(s).trim()).filter(Boolean)
      : typeof input.items === 'string'
        ? input.items.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
        : [];

    const existing = db.prepare('SELECT sort_order FROM stock_products WHERE id = ?').get(id);
    const minOrder = db.prepare('SELECT MIN(sort_order) AS min_ord FROM stock_products').get()?.min_ord;
    const sortOrder = existing ? existing.sort_order : (typeof minOrder === 'number' ? minOrder - 1 : 0);

    const record = {
      id,
      title,
      category: ['vip', 'digital', 'service'].includes(input.category) ? input.category : 'digital',
      price: Math.round(price * 100) / 100,
      badge: String(input.badge || (input.category === 'vip' ? 'VIP Role' : input.category === 'service' ? 'Service' : 'Digital Stock')).slice(0, 32),
      description: String(input.description || '').trim().slice(0, 300),
      image,
      roleId: String(input.roleId || '').replace(/[^0-9]/g, '').slice(0, 24),
      unlimited: Boolean(input.unlimited),
      items
    };

    db.prepare(`
      INSERT OR REPLACE INTO stock_products
        (id, title, category, price, badge, description, image, role_id, unlimited, items_json, sort_order, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.id,
      record.title,
      record.category,
      record.price,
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
    const info = db.prepare('DELETE FROM stock_products WHERE id = ?').run(String(id || ''));
    if (!info.changes) return false;
    syncStockJsonMirror();
    return true;
  }

  /* --- Promo Coupons --- */
  function mapCouponRow(r) {
    if (!r) return null;
    return {
      code: r.code,
      discountType: r.discount_type,
      discountValue: Number(r.discount_value),
      minSpend: Number(r.min_spend),
      maxUses: Number(r.max_uses),
      usedCount: Number(r.used_count),
      active: Boolean(r.active),
      expiresAt: r.expires_at || '',
      createdAt: r.created_at
    };
  }

  function listCoupons() {
    return db.prepare('SELECT * FROM coupons ORDER BY created_at DESC').all().map(mapCouponRow);
  }

  function getCoupon(code) {
    const clean = normalizeCouponCode(code);
    if (!clean) return null;
    return mapCouponRow(db.prepare('SELECT * FROM coupons WHERE code = ?').get(clean));
  }

  function upsertCoupon(input) {
    const clean = validateCouponInput(input);
    const existing = getCoupon(clean.code);
    db.prepare(`
      INSERT OR REPLACE INTO coupons
        (code, discount_type, discount_value, min_spend, max_uses, used_count, active, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      clean.code,
      clean.discountType,
      clean.discountValue,
      clean.minSpend,
      clean.maxUses,
      existing ? existing.usedCount : 0,
      clean.active ? 1 : 0,
      clean.expiresAt,
      existing ? existing.createdAt : new Date().toISOString()
    );
    return getCoupon(clean.code);
  }

  function deleteCoupon(code) {
    const info = db.prepare('DELETE FROM coupons WHERE code = ?').run(normalizeCouponCode(code));
    return info.changes > 0;
  }

  function previewCoupon({ code, price }) {
    const coupon = getCoupon(code);
    return computeCouponDiscount({ price, coupon });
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
      note: r.note || '',
      status: r.status,
      autoDeliverError: r.auto_deliver_error || '',
      deliveredItem: r.delivered_item ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    };
  }

  function readWebOrders() {
    return db.prepare('SELECT * FROM web_orders ORDER BY created_at DESC LIMIT 300').all().map(mapOrderRow);
  }

  function getOrderRaw(ref) {
    const clean = String(ref || '').trim().toUpperCase();
    return mapOrderRow(db.prepare('SELECT * FROM web_orders WHERE ref = ?').get(clean));
  }

  function listUserWebOrders(discordUserId) {
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return [];
    const rows = db.prepare(
      'SELECT * FROM web_orders WHERE discord_user_id = ? ORDER BY created_at DESC LIMIT 60'
    ).all(cleanId);
    return rows.map(mapOrderRow).map(o => ({
      ref: o.ref,
      receiptSecret: o.receiptSecret,
      source: o.source,
      title: o.title,
      category: o.category,
      items: o.items,
      paymentMethod: o.paymentMethod,
      price: o.price,
      originalPrice: o.originalPrice,
      couponCode: o.couponCode,
      discountAmount: o.discountAmount,
      paidAmount: o.paidAmount,
      status: o.status,
      delivered: o.status === 'delivered',
      deliveredItem: o.status === 'delivered' ? o.deliveredItem : null,
      createdAt: o.createdAt
    }));
  }

  function createWebOrder({ productId, source, items: rawItems, contact, discordUserId, note, decosName, decosPrice, couponCode }) {
    const cleanContact = String(contact || '').trim().slice(0, 80);
    if (!cleanContact) throw new Error('กรุณาระบุชื่อ Discord หรือช่องทางติดต่อ');

    const rawId = String(discordUserId || '').trim();
    const cleanDiscordId = rawId ? rawId.replace(/\s+/g, '') : '';
    if (cleanDiscordId && !/^\d{15,22}$/.test(cleanDiscordId)) {
      throw new Error('Discord User ID ต้องเป็นตัวเลข 15–22 หลัก');
    }

    const inputItems = Array.isArray(rawItems) && rawItems.length
      ? rawItems.slice(0, 15)
      : [{ source, productId, decosName, decosPrice }];

    const normalizedItems = [];
    const stockUseCounter = new Map();
    let originalPrice = 0;

    for (const raw of inputItems) {
      const itemSource = raw?.source === 'decos' ? 'decos' : 'stock';
      if (itemSource === 'decos') {
        const title = String(raw.decosName || raw.title || '').trim().slice(0, 120);
        const price = Math.round(Number(raw.decosPrice ?? raw.price) * 100) / 100;
        const pid = String(raw.productId || '').trim().slice(0, 80);
        if (!title || !pid || !Number.isFinite(price) || price <= 0 || price > 50000) {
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
        if (!prod.unlimited && (!Array.isArray(prod.items) || prod.items.length < nextCount)) {
          throw new Error(`สินค้า "${prod.title}" มีในสต็อกไม่เพียงพอ`);
        }
        normalizedItems.push({
          source: 'stock',
          productId: prod.id,
          title: prod.title,
          category: prod.category,
          price: prod.price,
          roleId: String(prod.roleId || '')
        });
        originalPrice += prod.price;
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

    let finalPrice = originalPrice;
    let appliedCoupon = '';
    let discountAmount = 0;
    const cleanCoupon = normalizeCouponCode(couponCode);
    if (cleanCoupon) {
      const calc = previewCoupon({ code: cleanCoupon, price: originalPrice });
      if (!calc.valid) throw new Error(calc.reason);
      finalPrice = calc.finalPrice;
      appliedCoupon = calc.code;
      discountAmount = calc.discountAmount;
      db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE code = ?').run(appliedCoupon);
    }

    const now = new Date().toISOString();
    const order = {
      ref: 'MV-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      receiptSecret: crypto.randomBytes(8).toString('hex'),
      source: orderSource,
      productId: primary.productId,
      title: itemTitle.slice(0, 120),
      category,
      roleId,
      items: normalizedItems,
      paymentMethod: 'voucher',
      price: finalPrice,
      originalPrice,
      couponCode: appliedCoupon,
      discountAmount,
      paidAmount: 0,
      voucherCodes: [],
      contact: cleanContact,
      discordUserId: cleanDiscordId,
      note: String(note || '').trim().slice(0, 300),
      status: 'pending_payment',
      autoDeliverError: '',
      deliveredItem: null,
      createdAt: now,
      updatedAt: now
    };

    db.prepare(`
      INSERT INTO web_orders
        (ref, receipt_secret, source, product_id, title, category, role_id, price, original_price, coupon_code, discount_amount, paid_amount, voucher_codes_json, contact, discord_user_id, note, status, auto_deliver_error, delivered_item, items_json, payment_method, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      order.ref,
      order.receiptSecret,
      order.source,
      order.productId,
      order.title,
      order.category,
      order.roleId,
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
      null,
      JSON.stringify(order.items),
      order.paymentMethod,
      now,
      now
    );

    syncOrdersJsonMirror();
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
    const ownerMatch = Boolean(requesterDiscordId && o.discordUserId && String(requesterDiscordId) === String(o.discordUserId));
    const authorized = safeMatchSecret(secret, o.receiptSecret) || ownerMatch;
    return {
      ref: o.ref,
      source: o.source,
      title: o.title,
      category: o.category,
      items: o.items,
      paymentMethod: o.paymentMethod,
      price: o.price,
      originalPrice: o.originalPrice,
      couponCode: o.couponCode,
      discountAmount: o.discountAmount,
      paidAmount: Number(o.paidAmount || 0),
      status: o.status,
      createdAt: o.createdAt,
      delivered: o.status === 'delivered',
      deliveredItem: authorized && o.status === 'delivered' ? o.deliveredItem : null,
      needsSecretForKey: o.status === 'delivered' && Boolean(o.deliveredItem) && !authorized
    };
  }

  function canAutoDeliverOrder(ref) {
    const order = getOrderRaw(ref);
    if (!order) return { ok: false, status: 404, error: 'ไม่พบออเดอร์นี้' };
    if (order.status === 'delivered' || order.status === 'cancelled') {
      return { ok: false, status: 400, error: 'ออเดอร์นี้ดำเนินการเสร็จสิ้นหรือถูกยกเลิกแล้ว' };
    }
    const items = Array.isArray(order.items) && order.items.length
      ? order.items
      : [{ source: order.source, productId: order.productId }];
    const stockNeeded = new Map();
    for (const it of items) {
      if (it.source !== 'decos') {
        stockNeeded.set(it.productId, (stockNeeded.get(it.productId) || 0) + 1);
      }
    }
    for (const [pid, qty] of stockNeeded.entries()) {
      const row = db.prepare('SELECT * FROM stock_products WHERE id = ?').get(pid);
      if (!row) return { ok: false, status: 404, error: 'ไม่พบสินค้าในสต็อกแล้ว' };
      const prod = mapStockRow(row);
      if (!prod.unlimited && (!Array.isArray(prod.items) || prod.items.length < qty)) {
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

    for (const it of items) {
      if (it.source === 'decos') {
        hasDecos = true;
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
        stockChanged = true;
        lines.push(items.length > 1 ? `${prod.title}: ${key}` : key);
      } else if (prod?.unlimited) {
        lines.push(effectiveRole && order.discordUserId
          ? `${prod.title}: เปิดสิทธิ์ VIP (Role ${effectiveRole}) อัตโนมัติแล้ว`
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
    const order = getOrderRaw(ref);
    if (!order) throw new Error('ไม่พบออเดอร์นี้');

    const nextPaid = Number(((Number(order.paidAmount) || 0) + Number(amount || 0)).toFixed(2));
    const voucherCodes = Array.isArray(order.voucherCodes) ? [...order.voucherCodes] : [];
    if (code) voucherCodes.push(code);
    let nextStatus = order.status;
    let deliveredItem = order.deliveredItem;
    let roleId = order.roleId;

    if (nextPaid >= order.price) {
      const deliv = deliverStockItemsForOrder(order);
      nextStatus = deliv.nextStatus;
      deliveredItem = deliv.deliveredItem;
      roleId = deliv.roleId;
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE web_orders
      SET paid_amount = ?, voucher_codes_json = ?, role_id = ?, status = ?, delivered_item = ?, payment_method = ?, updated_at = ?
      WHERE ref = ?
    `).run(nextPaid, JSON.stringify(voucherCodes), roleId, nextStatus, deliveredItem, method, now, order.ref);

    syncOrdersJsonMirror();
    return getOrderRaw(order.ref);
  }

  function payOrderWithWallet(ref, discordUserId) {
    const check = canAutoDeliverOrder(ref);
    if (!check.ok) throw new Error(check.error);
    const order = check.order;
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
      throw new Error('กรุณาเข้าสู่ระบบ Discord ก่อนชำระด้วยยอดกระเป๋า');
    }
    const remaining = Math.max(0, Math.round((Number(order.price) - Number(order.paidAmount || 0)) * 100) / 100);
    if (remaining <= 0) throw new Error('ออเดอร์นี้ชำระเงินครบแล้ว');

    const wallet = adjustBotBalance(cleanId, -remaining);
    try {
      const nextOrder = recordVoucherOrderPayment(order.ref, remaining, `WALLET:${cleanId}`, 'wallet');
      return { order: nextOrder, paid: remaining, balance: wallet.balance };
    } catch (err) {
      adjustBotBalance(cleanId, remaining);
      throw err;
    }
  }

  function payOrderWithSlip(ref, rawQr) {
    const check = canAutoDeliverOrder(ref);
    if (!check.ok) throw new Error(check.error);
    const order = check.order;
    const parsed = verifyThaiSlipQr(rawQr);
    if (!parsed.ok) throw new Error(parsed.error);

    const dup = db.prepare('SELECT order_ref FROM used_slips WHERE ref = ?').get(parsed.ref);
    if (dup) {
      throw new Error(`สลิปนี้ถูกใช้งานแล้ว (Ref: ${parsed.ref})`);
    }

    const remaining = Math.max(0, Math.round((Number(order.price) - Number(order.paidAmount || 0)) * 100) / 100);
    if (parsed.detectedAmount !== null && parsed.detectedAmount + 0.01 < remaining) {
      throw new Error(`ยอดเงินในสลิป (฿${parsed.detectedAmount}) น้อยกว่ายอดที่ต้องชำระ (฿${remaining})`);
    }

    const creditAmount = parsed.detectedAmount !== null ? parsed.detectedAmount : remaining;
    db.prepare('INSERT INTO used_slips (ref, order_ref, amount, bank, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(parsed.ref, order.ref, creditAmount, parsed.bankName, new Date().toISOString());

    const nextOrder = recordVoucherOrderPayment(order.ref, creditAmount, `SLIP:${parsed.ref}`, 'promptpay_slip');
    return { order: nextOrder, slip: parsed, amountReceived: creditAmount };
  }

  function fulfillWebOrder(ref, nextStatusInput) {
    const order = getOrderRaw(ref);
    if (!order) throw new Error('ไม่พบออเดอร์นี้');

    let deliveredItem = order.deliveredItem;
    let roleId = order.roleId;

    if (nextStatusInput === 'delivered' && order.status !== 'delivered' && order.source !== 'decos') {
      const check = canAutoDeliverOrder(order.ref);
      if (!check.ok) throw new Error(check.error);
      const deliv = deliverStockItemsForOrder(order);
      deliveredItem = deliv.deliveredItem;
      roleId = deliv.roleId;
    }

    const finalStatus = ['pending_payment', 'paid', 'delivered', 'cancelled'].includes(nextStatusInput)
      ? nextStatusInput
      : order.status;

    if (finalStatus === 'cancelled' && order.status === 'pending_payment' && order.couponCode) {
      db.prepare('UPDATE coupons SET used_count = MAX(0, used_count - 1) WHERE code = ?').run(order.couponCode);
    }

    db.prepare(`
      UPDATE web_orders
      SET role_id = ?, status = ?, delivered_item = ?, updated_at = ?
      WHERE ref = ?
    `).run(roleId, finalStatus, deliveredItem, new Date().toISOString(), order.ref);

    syncOrdersJsonMirror();
    return getOrderRaw(order.ref);
  }

  function deliverExternalWebOrder(ref, deliveredItem) {
    const order = getOrderRaw(ref);
    if (!order) throw new Error('ไม่พบออเดอร์นี้');
    db.prepare(`
      UPDATE web_orders
      SET status = 'delivered', delivered_item = ?, auto_deliver_error = '', updated_at = ?
      WHERE ref = ?
    `).run(String(deliveredItem || '').trim().slice(0, 1500), new Date().toISOString(), order.ref);
    syncOrdersJsonMirror();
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
    const balances = readXmJson('balance');
    return Math.round((Number(balances[cleanId]) || 0) * 100) / 100;
  }

  function adjustBotBalance(userId, deltaInput) {
    const cleanId = String(userId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
      throw new Error('Discord User ID ต้องเป็นตัวเลข 15–22 หลัก');
    }
    const delta = Math.round(Number(deltaInput) * 100) / 100;
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 100000) {
      throw new Error('จำนวนเงินต้องไม่เป็น 0 และไม่เกิน ±100,000 บาท');
    }
    const balancePath = path.join(dataDir, 'balance.json');
    const balances = readXmJson('balance');
    const previous = Math.round((Number(balances[cleanId]) || 0) * 100) / 100;
    const next = Math.round((previous + delta) * 100) / 100;
    if (next < 0) {
      throw new Error(`ยอดเงินคงเหลือไม่พอให้หัก (ปัจจุบันมี ฿${previous})`);
    }
    balances[cleanId] = next;
    writeAtomic(balancePath, balances);
    return { userId: cleanId, previous, balance: next };
  }

  /* --- Per-Guild Settings (Welcome Card + Ticket Support Config) --- */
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
      updatedAt: r.updated_at
    };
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
        staffRoleId: ''
      };
    }
    const row = db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?').get(cleanId);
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
      staffRoleId: ''
    };
  }

  function saveGuildSettings(guildId, patch = {}) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) throw new Error('กรุณาเลือกเซิร์ฟเวอร์ Discord ที่ถูกต้อง');
    const prev = getGuildSettings(cleanId);
    const cleanSnowflake = v => String(v ?? '').replace(/[^0-9]/g, '').slice(0, 24);
    const allowedGifs = new Set(listGifAssets(rootDir).map(g => g.rawPath));
    const imgRaw = typeof patch.welcomeImage === 'string' ? patch.welcomeImage.trim() : prev.welcomeImage;
    const validImg = !imgRaw || allowedGifs.has(imgRaw) || /^https?:\/\/.+/.test(imgRaw) ? imgRaw : prev.welcomeImage;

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
      updatedAt: new Date().toISOString()
    };

    db.prepare(`
      INSERT OR REPLACE INTO guild_settings
        (guild_id, welcome_enabled, welcome_channel_id, welcome_title, welcome_message, welcome_color, welcome_image, auto_role_id, ticket_category_id, ticket_log_channel_id, staff_role_id, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      next.updatedAt
    );

    syncGuildSettingsMirror();
    return next;
  }

  /* --- Discord Ticket Ledger --- */
  function listTickets(guildId = '') {
    const clean = String(guildId || '').trim();
    const rows = /^\d{15,22}$/.test(clean)
      ? db.prepare('SELECT * FROM discord_tickets WHERE guild_id = ? ORDER BY created_at DESC LIMIT 50').all(clean)
      : db.prepare('SELECT * FROM discord_tickets ORDER BY created_at DESC LIMIT 50').all();
    return rows.map(r => ({
      id: r.id,
      guildId: r.guild_id,
      channelId: r.channel_id,
      openerId: r.opener_id,
      openerTag: r.opener_tag,
      topic: r.topic,
      status: r.status,
      createdAt: r.created_at,
      closedAt: r.closed_at
    }));
  }

  function recordTicketOpen({ guildId, channelId, openerId, openerTag, topic }) {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR REPLACE INTO discord_tickets
        (guild_id, channel_id, opener_id, opener_tag, topic, status, created_at, closed_at)
      VALUES (?, ?, ?, ?, ?, 'open', ?, '')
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
    return {
      id: row.id,
      guildId: row.guild_id,
      channelId: row.channel_id,
      openerId: row.opener_id,
      openerTag: row.opener_tag,
      topic: row.topic,
      status: row.status,
      createdAt: row.created_at,
      closedAt: row.closed_at
    };
  }

  function recordTicketClosed(channelId) {
    db.prepare(`
      UPDATE discord_tickets SET status = 'closed', closed_at = ? WHERE channel_id = ?
    `).run(new Date().toISOString(), String(channelId || ''));
  }

  function getRecentActivity(limit = 20) {
    const orders = db.prepare('SELECT ref, title, price, paid_amount, status, payment_method, contact, created_at, updated_at FROM web_orders ORDER BY updated_at DESC LIMIT ?').all(limit);
    const tickets = db.prepare('SELECT guild_id, channel_id, opener_tag, topic, status, created_at, closed_at FROM discord_tickets ORDER BY created_at DESC LIMIT ?').all(limit);
    const events = [];
    for (const o of orders) {
      events.push({
        kind: 'order',
        ts: o.updated_at || o.created_at,
        title: `ออเดอร์ ${o.ref} · ${o.title}`,
        detail: `${o.contact} · ฿${o.paid_amount || 0}/฿${o.price} (${o.payment_method || 'voucher'})`,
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
    const balances = readXmJson('balance');
    const xmSuccess = Object.values(readXmJson('orders_success'));

    let webRevenue = 0;
    let couponSavings = 0;
    let paidCount = 0;
    let deliveredCount = 0;
    let pendingCount = 0;
    let decosOrders = 0;
    let stockOrders = 0;
    const productCounts = new Map();

    // Build last 7 days map
    const dailyMap = new Map();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400_000);
      const key = d.toISOString().slice(0, 10);
      dailyMap.set(key, { date: key, label: key.slice(5), revenue: 0, orders: 0 });
    }

    for (const o of orders) {
      if (o.source === 'decos') decosOrders++;
      else stockOrders++;

      if (o.status === 'paid' || o.status === 'delivered') {
        const amt = Number(o.paidAmount) || Number(o.price) || 0;
        webRevenue += amt;
        couponSavings += Number(o.discountAmount || 0);
        paidCount++;
        if (o.status === 'delivered') deliveredCount++;
        const dayKey = String(o.createdAt || '').slice(0, 10);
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
      } else if (o.status === 'pending_payment') {
        pendingCount++;
      }
    }

    const botWalletTotal = Object.values(balances).reduce((s, v) => s + (Number(v) || 0), 0);
    const openTicketsCount = db.prepare("SELECT COUNT(*) AS cnt FROM discord_tickets WHERE status = 'open'").get()?.cnt || 0;

    return {
      totalOrders: orders.length,
      paidCount,
      deliveredCount,
      pendingCount,
      webRevenue: Math.round(webRevenue * 100) / 100,
      couponSavings: Math.round(couponSavings * 100) / 100,
      botWalletTotal: Math.round(botWalletTotal * 100) / 100,
      botUsersCount: Object.keys(balances).length,
      xmSuccessCount: xmSuccess.length,
      openTicketsCount,
      split: { stockOrders, decosOrders },
      topProducts: [...productCounts.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5),
      dailySeries: [...dailyMap.values()]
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
      throw new Error('โครงสร้าง Blueprint ไม่ครบถ้วน');
    }
    const clean = {
      themeColor: /^#[0-9a-fA-F]{6}$/.test(String(input.themeColor || '')) ? String(input.themeColor) : '#e12d84',
      cats: input.cats.slice(0, 12).map(c => ({
        name: String(c.name || 'หมวดหมู่').slice(0, 60),
        chs: (Array.isArray(c.chs) ? c.chs : []).slice(0, 15).map(ch => ({
          name: String(ch.name || 'general').slice(0, 60),
          type: ch.type === 'voice' ? 'voice' : 'text',
          access: ['public', 'member', 'staff'].includes(ch.access) ? ch.access : 'member',
          ...(ch.tag ? { tag: String(ch.tag).slice(0, 20) } : {})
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
    listCoupons,
    getCoupon,
    upsertCoupon,
    deleteCoupon,
    previewCoupon,
    readWebOrders,
    getOrderRaw,
    listUserWebOrders,
    createWebOrder,
    getPublicOrderByRef,
    canAutoDeliverOrder,
    recordVoucherOrderPayment,
    payOrderWithWallet,
    payOrderWithSlip,
    fulfillWebOrder,
    deliverExternalWebOrder,
    markOrderAutoDeliverError,
    getUserBalance,
    adjustBotBalance,
    getGuildSettings,
    saveGuildSettings,
    listTickets,
    getTicketByChannelId,
    recordTicketOpen,
    recordTicketClosed,
    getRecentActivity,
    getAnalyticsSnapshot,
    readBlueprint,
    saveBlueprint
  };
}
