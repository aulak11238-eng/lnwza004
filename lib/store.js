import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { listGifAssets } from './assets.js';

const DEFAULT_STOCK = [
  {
    id: 'vip_role_30d',
    title: 'ยศ VIP ประจำเซิร์ฟเวอร์ (30 วัน)',
    category: 'vip',
    price: 59,
    badge: 'VIP Role',
    description: 'ปลดล็อกห้อง VIP + สีชื่อพิเศษ + สิทธิ์ส่ง GIF/สติ๊กเกอร์ (รับสิทธิ์ผ่านบอทอัตโนมัติ)',
    image: '/file_000000002e048211a5d7d52644cd252e.gif',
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
    image: '/file_000000008a2c8207b512b73f538aeb85.gif',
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
    image: '/file_00000000b1048211ba932ea0ac9361f6.gif',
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

  fs.mkdirSync(dataDir, { recursive: true });

  function writeAtomic(targetPath, data) {
    fs.writeFileSync(targetPath + '.tmp', JSON.stringify(data, null, 2));
    fs.renameSync(targetPath + '.tmp', targetPath);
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
        HomeImage: '/file_000000002e048211a5d7d52644cd252e.gif'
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

    const profitVal = Number(body.ProfitPercent);
    const next = {
      TokenBot: '',
      AdminID: adminIds,
      WalletPhone: String(body.WalletPhone ?? prev.WalletPhone ?? '0800000000').replace(/[^0-9]/g, '').slice(0, 12) || '0800000000',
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

  /* --- Digital Stock Management --- */
  function readStockRaw() {
    try {
      if (fs.existsSync(stockPath)) {
        const parsed = JSON.parse(fs.readFileSync(stockPath, 'utf8'));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    writeAtomic(stockPath, DEFAULT_STOCK);
    return JSON.parse(JSON.stringify(DEFAULT_STOCK));
  }

  function listPublicStock() {
    return readStockRaw().map(p => ({
      id: p.id,
      title: p.title,
      category: p.category || 'digital',
      price: Number(p.price) || 0,
      badge: p.badge || 'Stock',
      description: p.description || '',
      image: p.image || '',
      roleId: p.roleId || '',
      unlimited: Boolean(p.unlimited),
      availableCount: p.unlimited ? 999 : (Array.isArray(p.items) ? p.items.length : 0)
    }));
  }

  function listAdminStock() {
    return readStockRaw();
  }

  function upsertStockProduct(input) {
    const list = readStockRaw();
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
    const idx = list.findIndex(x => x.id === id);
    if (idx >= 0) list[idx] = record;
    else list.unshift(record);
    writeAtomic(stockPath, list);
    return record;
  }

  function deleteStockProduct(id) {
    const list = readStockRaw();
    const next = list.filter(x => x.id !== id);
    if (next.length === list.length) return false;
    writeAtomic(stockPath, next);
    return true;
  }

  /* --- Web Store Orders --- */
  function readWebOrders() {
    try {
      if (fs.existsSync(webOrdersPath)) {
        const parsed = JSON.parse(fs.readFileSync(webOrdersPath, 'utf8'));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  }

  function createWebOrder({ productId, source, contact, discordUserId, note, decosName, decosPrice }) {
    const cleanContact = String(contact || '').trim().slice(0, 80);
    if (!cleanContact) throw new Error('กรุณาระบุชื่อ Discord หรือช่องทางติดต่อ');

    const rawId = String(discordUserId || '').trim();
    const cleanDiscordId = rawId ? rawId.replace(/\s+/g, '') : '';
    if (cleanDiscordId && !/^\d{15,22}$/.test(cleanDiscordId)) {
      throw new Error('Discord User ID ต้องเป็นตัวเลข 15–22 หลัก');
    }

    let itemTitle = '';
    let price = 0;
    let category = source === 'decos' ? 'decos' : 'stock';
    let roleId = '';

    if (source === 'decos') {
      itemTitle = String(decosName || '').trim().slice(0, 120);
      price = Math.round(Number(decosPrice) * 100) / 100;
      if (!itemTitle || !String(productId || '').trim() || !Number.isFinite(price) || price <= 0 || price > 50000) {
        throw new Error('ข้อมูลสินค้า DeCoS ไม่ถูกต้อง');
      }
    } else {
      const prod = readStockRaw().find(x => x.id === productId);
      if (!prod) throw new Error('ไม่พบสินค้าในคลัง');
      if (!prod.unlimited && (!Array.isArray(prod.items) || prod.items.length === 0)) {
        throw new Error('สินค้านี้หมดสต็อกชั่วคราว');
      }
      itemTitle = prod.title;
      price = prod.price;
      category = prod.category;
      roleId = String(prod.roleId || '');
    }

    const order = {
      ref: 'MV-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      receiptSecret: crypto.randomBytes(8).toString('hex'),
      source: source === 'decos' ? 'decos' : 'stock',
      productId: String(productId || '').trim().slice(0, 80),
      title: itemTitle,
      category,
      roleId,
      price,
      paidAmount: 0,
      voucherCodes: [],
      contact: cleanContact,
      discordUserId: cleanDiscordId,
      note: String(note || '').trim().slice(0, 300),
      status: 'pending_payment',
      deliveredItem: null,
      createdAt: new Date().toISOString()
    };

    const orders = readWebOrders();
    orders.unshift(order);
    if (orders.length > 200) orders.length = 200;
    writeAtomic(webOrdersPath, orders);
    return order;
  }

  function safeMatchSecret(a, b) {
    if (!a || !b) return false;
    const ba = Buffer.from(String(a));
    const bb = Buffer.from(String(b));
    return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
  }

  function getPublicOrderByRef(ref, secret = '') {
    const clean = String(ref || '').trim().toUpperCase();
    const o = readWebOrders().find(x => x.ref === clean);
    if (!o) return null;
    const authorized = safeMatchSecret(secret, o.receiptSecret);
    return {
      ref: o.ref,
      title: o.title,
      category: o.category,
      price: o.price,
      paidAmount: Number(o.paidAmount || 0),
      status: o.status,
      createdAt: o.createdAt,
      delivered: o.status === 'delivered',
      deliveredItem: authorized && o.status === 'delivered' ? o.deliveredItem : null,
      needsSecretForKey: o.status === 'delivered' && Boolean(o.deliveredItem) && !authorized
    };
  }

  function canAutoDeliverOrder(ref) {
    const clean = String(ref || '').trim().toUpperCase();
    const order = readWebOrders().find(x => x.ref === clean);
    if (!order) return { ok: false, status: 404, error: 'ไม่พบออเดอร์นี้' };
    if (order.status === 'delivered' || order.status === 'cancelled') {
      return { ok: false, status: 400, error: 'ออเดอร์นี้ดำเนินการเสร็จสิ้นหรือถูกยกเลิกแล้ว' };
    }
    if (order.source === 'stock') {
      const prod = readStockRaw().find(x => x.id === order.productId);
      if (!prod) return { ok: false, status: 404, error: 'ไม่พบสินค้าในสต็อกแล้ว' };
      if (!prod.unlimited && (!Array.isArray(prod.items) || prod.items.length === 0)) {
        return { ok: false, status: 409, error: 'สินค้านี้หมดสต็อกแล้ว (ยังไม่ได้ตัดเงินซองอั่งเปา)' };
      }
    }
    return { ok: true, order };
  }

  function recordVoucherOrderPayment(ref, amount, code) {
    const clean = String(ref || '').trim().toUpperCase();
    const orders = readWebOrders();
    const order = orders.find(x => x.ref === clean);
    if (!order) throw new Error('ไม่พบออเดอร์นี้');

    order.paidAmount = Number(((Number(order.paidAmount) || 0) + Number(amount || 0)).toFixed(2));
    order.voucherCodes = Array.isArray(order.voucherCodes) ? order.voucherCodes : [];
    if (code) order.voucherCodes.push(code);
    order.updatedAt = new Date().toISOString();

    if (order.paidAmount >= order.price) {
      if (order.source === 'stock') {
        const list = readStockRaw();
        const prod = list.find(x => x.id === order.productId);
        if (prod?.roleId) order.roleId = String(prod.roleId);
        if (prod && !prod.unlimited && Array.isArray(prod.items) && prod.items.length > 0) {
          order.deliveredItem = prod.items.shift();
          writeAtomic(stockPath, list);
          order.status = 'delivered';
        } else if (prod?.unlimited) {
          order.deliveredItem = order.roleId && order.discordUserId
            ? `เปิดสิทธิ์ VIP และส่งคำสั่งมอบยศอัตโนมัติ (Role ID: ${order.roleId}) แล้ว`
            : 'เปิดสิทธิ์ VIP / บริการสำเร็จ — ทีมงานจะแจ้งยืนยันทาง Discord';
          order.status = 'delivered';
        } else {
          order.status = 'paid';
        }
      } else {
        order.status = 'paid';
      }
    }

    writeAtomic(webOrdersPath, orders);
    return order;
  }

  function fulfillWebOrder(ref, nextStatus) {
    const clean = String(ref || '').trim().toUpperCase();
    const orders = readWebOrders();
    const order = orders.find(x => x.ref === clean);
    if (!order) throw new Error('ไม่พบออเดอร์นี้');

    if (nextStatus === 'delivered' && order.status !== 'delivered' && order.source === 'stock') {
      const list = readStockRaw();
      const prod = list.find(x => x.id === order.productId);
      if (prod?.roleId) order.roleId = String(prod.roleId);
      if (prod && !prod.unlimited) {
        if (!Array.isArray(prod.items) || prod.items.length === 0) {
          throw new Error('สินค้าในสต็อกหมด ไม่สามารถตัดสต็อกอัตโนมัติได้');
        }
        order.deliveredItem = prod.items.shift();
        writeAtomic(stockPath, list);
      } else if (prod?.unlimited) {
        order.deliveredItem = order.roleId && order.discordUserId
          ? `เปิดสิทธิ์ VIP และส่งคำสั่งมอบยศอัตโนมัติ (Role ID: ${order.roleId}) แล้ว`
          : 'ดำเนินการเปิดสิทธิ์/ส่งมอบบริการเรียบร้อย';
      }
    }

    order.status = ['pending_payment', 'paid', 'delivered', 'cancelled'].includes(nextStatus)
      ? nextStatus
      : order.status;
    order.updatedAt = new Date().toISOString();
    writeAtomic(webOrdersPath, orders);
    return order;
  }

  function deliverExternalWebOrder(ref, deliveredItem) {
    const clean = String(ref || '').trim().toUpperCase();
    const orders = readWebOrders();
    const order = orders.find(x => x.ref === clean);
    if (!order) throw new Error('ไม่พบออเดอร์นี้');
    order.status = 'delivered';
    order.deliveredItem = String(deliveredItem || '').trim().slice(0, 1000);
    order.updatedAt = new Date().toISOString();
    writeAtomic(webOrdersPath, orders);
    return order;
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
    readBotConfigRaw,
    sanitizeBotConfig,
    saveBotConfig,
    readXmJson,
    listPublicStock,
    listAdminStock,
    upsertStockProduct,
    deleteStockProduct,
    readWebOrders,
    createWebOrder,
    getPublicOrderByRef,
    canAutoDeliverOrder,
    recordVoucherOrderPayment,
    fulfillWebOrder,
    deliverExternalWebOrder,
    adjustBotBalance,
    readBlueprint,
    saveBlueprint
  };
}
