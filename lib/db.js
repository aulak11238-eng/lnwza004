import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function createAppDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'meovv.db');
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS stock_products (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'digital',
      price REAL NOT NULL DEFAULT 0,
      badge TEXT NOT NULL DEFAULT 'Stock',
      description TEXT NOT NULL DEFAULT '',
      image TEXT NOT NULL DEFAULT '',
      role_id TEXT NOT NULL DEFAULT '',
      unlimited INTEGER NOT NULL DEFAULT 0,
      items_json TEXT NOT NULL DEFAULT '[]',
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS web_orders (
      ref TEXT PRIMARY KEY,
      receipt_secret TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'stock',
      product_id TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'stock',
      role_id TEXT NOT NULL DEFAULT '',
      price REAL NOT NULL DEFAULT 0,
      original_price REAL NOT NULL DEFAULT 0,
      coupon_code TEXT NOT NULL DEFAULT '',
      discount_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      voucher_codes_json TEXT NOT NULL DEFAULT '[]',
      contact TEXT NOT NULL DEFAULT '',
      discord_user_id TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending_payment',
      auto_deliver_error TEXT NOT NULL DEFAULT '',
      delivered_item TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_web_orders_discord ON web_orders(discord_user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_web_orders_created ON web_orders(created_at);

    CREATE TABLE IF NOT EXISTS coupons (
      code TEXT PRIMARY KEY,
      discount_type TEXT NOT NULL DEFAULT 'percent',
      discount_value REAL NOT NULL DEFAULT 10,
      min_spend REAL NOT NULL DEFAULT 0,
      max_uses INTEGER NOT NULL DEFAULT 100,
      used_count INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guild_settings (
      guild_id TEXT PRIMARY KEY,
      welcome_enabled INTEGER NOT NULL DEFAULT 0,
      welcome_channel_id TEXT NOT NULL DEFAULT '',
      welcome_title TEXT NOT NULL DEFAULT 'ยินดีต้อนรับสู่เซิร์ฟเวอร์!',
      welcome_message TEXT NOT NULL DEFAULT 'สวัสดี {user} ยินดีต้อนรับสู่ {server} (สมาชิกคนที่ #{memberCount})',
      welcome_color TEXT NOT NULL DEFAULT '#e12d84',
      welcome_image TEXT NOT NULL DEFAULT '',
      auto_role_id TEXT NOT NULL DEFAULT '',
      ticket_category_id TEXT NOT NULL DEFAULT '',
      ticket_log_channel_id TEXT NOT NULL DEFAULT '',
      staff_role_id TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS discord_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL UNIQUE,
      opener_id TEXT NOT NULL,
      opener_tag TEXT NOT NULL DEFAULT '',
      topic TEXT NOT NULL DEFAULT 'ติดต่อสอบถาม',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      closed_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS discord_sessions (
      sid TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS used_slips (
      ref TEXT PRIMARY KEY,
      order_ref TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      bank TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  const orderCols = db.prepare('PRAGMA table_info(web_orders)').all().map(c => c.name);
  if (!orderCols.includes('items_json')) {
    db.exec("ALTER TABLE web_orders ADD COLUMN items_json TEXT NOT NULL DEFAULT '[]';");
  }
  if (!orderCols.includes('payment_method')) {
    db.exec("ALTER TABLE web_orders ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'voucher';");
  }

  return { db, dbPath };
}
