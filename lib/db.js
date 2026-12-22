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
    PRAGMA busy_timeout = 5000;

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

    -- จองสต็อก/คูปองให้ออเดอร์ที่ยังไม่จ่าย (เว็บ+บอทใช้ตารางเดียวกัน)
    -- reserved = กันของ/สิทธิ์ไว้, consumed/burned = จ่ายสำเร็จแล้วใช้จริง,
    -- released = ยกเลิก/หมดอายุ คืนของ/สิทธิ์กลับไปขายต่อได้
    CREATE TABLE IF NOT EXISTS stock_reservations (
      order_ref TEXT NOT NULL,
      product_id TEXT NOT NULL,
      qty INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'reserved',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      PRIMARY KEY (order_ref, product_id)
    );
    CREATE INDEX IF NOT EXISTS idx_stock_res_product ON stock_reservations(product_id, status);
    CREATE INDEX IF NOT EXISTS idx_stock_res_expiry ON stock_reservations(status, expires_at);

    CREATE TABLE IF NOT EXISTS coupon_reservations (
      order_ref TEXT PRIMARY KEY,
      code TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'reserved',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_coupon_res_code ON coupon_reservations(code, status);
    CREATE INDEX IF NOT EXISTS idx_coupon_res_expiry ON coupon_reservations(status, expires_at);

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
      bot_nickname TEXT NOT NULL DEFAULT '',
      bot_role_color TEXT NOT NULL DEFAULT '',
      embed_color TEXT NOT NULL DEFAULT '#e12d84',
      wallet_phone TEXT NOT NULL DEFAULT '',
      payment_log_channel_id TEXT NOT NULL DEFAULT '',
      role_shop_json TEXT NOT NULL DEFAULT '[]',
      test_mode INTEGER NOT NULL DEFAULT 0,
      test_mode_by TEXT NOT NULL DEFAULT '',
      test_mode_at TEXT NOT NULL DEFAULT '',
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

    CREATE TABLE IF NOT EXISTS discord_oauth_states (
      state TEXT PRIMARY KEY,
      nonce_hash TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'login',
      return_to TEXT NOT NULL DEFAULT '/',
      redirect_uri TEXT NOT NULL DEFAULT '',
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS store_bans (
      discord_user_id TEXT PRIMARY KEY,
      reason TEXT NOT NULL DEFAULT '',
      banned_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS deploy_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      actor_tag TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_deploy_history_guild ON deploy_history(guild_id, created_at);

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guild_ai_quotas (
      guild_id TEXT PRIMARY KEY,
      plan_code TEXT NOT NULL DEFAULT 'free',
      plan_name TEXT NOT NULL DEFAULT 'AI ฟรี',
      monthly_token_limit INTEGER NOT NULL DEFAULT 5000,
      used_tokens INTEGER NOT NULL DEFAULT 0,
      max_output_tokens INTEGER NOT NULL DEFAULT 350,
      reset_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS used_slips (
      ref TEXT PRIMARY KEY,
      order_ref TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      bank TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      discord_user_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'topup',
      amount REAL NOT NULL DEFAULT 0,
      balance_after REAL NOT NULL DEFAULT 0,
      ref TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_wallet_tx_user ON wallet_transactions(discord_user_id, created_at);

    CREATE TABLE IF NOT EXISTS store_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_ref TEXT NOT NULL UNIQUE,
      author_name TEXT NOT NULL,
      product_title TEXT NOT NULL,
      rating INTEGER NOT NULL DEFAULT 5,
      comment TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_store_reviews_created ON store_reviews(created_at);

    CREATE TABLE IF NOT EXISTS guild_role_grants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      discord_user_id TEXT NOT NULL,
      role_id TEXT NOT NULL,
      role_title TEXT NOT NULL DEFAULT '',
      order_ref TEXT NOT NULL DEFAULT '',
      duration_days INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL DEFAULT '',
      revoked_at TEXT NOT NULL DEFAULT '',
      reminder_sent_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_role_grants_expiring ON guild_role_grants(revoked_at, expires_at);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id TEXT NOT NULL DEFAULT '',
      actor_tag TEXT NOT NULL DEFAULT '',
      actor_role TEXT NOT NULL DEFAULT 'owner',
      action TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff_members (
      discord_user_id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'support',
      permissions_json TEXT NOT NULL DEFAULT '[]',
      added_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS referrals (
      discord_user_id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      total_invites INTEGER NOT NULL DEFAULT 0,
      total_earned REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS warranty_claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_ref TEXT NOT NULL,
      discord_user_id TEXT NOT NULL DEFAULT '',
      product_id TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL,
      proof_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      replacement_key TEXT NOT NULL DEFAULT '',
      admin_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      resolved_at TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_warranty_order ON warranty_claims(order_ref);

    CREATE TABLE IF NOT EXISTS minigame_plays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      discord_user_id TEXT NOT NULL DEFAULT '',
      session_key TEXT NOT NULL,
      game_mode TEXT NOT NULL DEFAULT 'star_catcher',
      score INTEGER NOT NULL DEFAULT 0,
      combo INTEGER NOT NULL DEFAULT 0,
      reward_type TEXT NOT NULL DEFAULT 'xp',
      reward_value REAL NOT NULL DEFAULT 0,
      reward_code TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_minigame_user ON minigame_plays(discord_user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_minigame_session ON minigame_plays(session_key, created_at);

    CREATE TABLE IF NOT EXISTS community_templates (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'blueprint',
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      author_tag TEXT NOT NULL DEFAULT '',
      author_id TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      uses_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scheduled_embeds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      title TEXT NOT NULL,
      embeds_json TEXT NOT NULL DEFAULT '[]',
      buttons_json TEXT NOT NULL DEFAULT '[]',
      interval_hours INTEGER NOT NULL DEFAULT 24,
      next_run_at TEXT NOT NULL,
      last_sent_at TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guild_xp (
      guild_id TEXT NOT NULL,
      discord_user_id TEXT NOT NULL,
      username TEXT NOT NULL DEFAULT '',
      xp INTEGER NOT NULL DEFAULT 0,
      level INTEGER NOT NULL DEFAULT 0,
      messages INTEGER NOT NULL DEFAULT 0,
      last_xp_at INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (guild_id, discord_user_id)
    );

    CREATE TABLE IF NOT EXISTS guild_invites (
      guild_id TEXT NOT NULL,
      inviter_id TEXT NOT NULL,
      inviter_tag TEXT NOT NULL DEFAULT '',
      total_joins INTEGER NOT NULL DEFAULT 0,
      real_joins INTEGER NOT NULL DEFAULT 0,
      fake_leaves INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (guild_id, inviter_id)
    );

    CREATE TABLE IF NOT EXISTS guild_invite_members (
      guild_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      inviter_id TEXT NOT NULL,
      invite_code TEXT NOT NULL DEFAULT '',
      joined_at TEXT NOT NULL,
      PRIMARY KEY (guild_id, member_id)
    );

    CREATE TABLE IF NOT EXISTS user_checkins (
      discord_user_id TEXT PRIMARY KEY,
      streak INTEGER NOT NULL DEFAULT 0,
      total_checkins INTEGER NOT NULL DEFAULT 0,
      last_checkin_date TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS restock_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id TEXT NOT NULL,
      discord_user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      notified_at TEXT NOT NULL DEFAULT '',
      UNIQUE(product_id, discord_user_id)
    );

    CREATE TABLE IF NOT EXISTS guild_auto_replies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      trigger_text TEXT NOT NULL,
      match_mode TEXT NOT NULL DEFAULT 'exact',
      response_text TEXT NOT NULL,
      use_embed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_guild_auto_replies_guild ON guild_auto_replies(guild_id);

    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_saved_coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      discord_user_id TEXT NOT NULL,
      code TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'arcade',
      discount_value REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(discord_user_id, code)
    );

    CREATE INDEX IF NOT EXISTS idx_user_saved_coupons_uid ON user_saved_coupons(discord_user_id, created_at);

    CREATE TABLE IF NOT EXISTS minigame_play_tokens (
      nonce TEXT PRIMARY KEY,
      discord_user_id TEXT NOT NULL DEFAULT '',
      session_key TEXT NOT NULL,
      game_mode TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS arcade_bans (
      discord_user_id TEXT PRIMARY KEY,
      reason TEXT NOT NULL DEFAULT '',
      banned_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    -- สำเนาแถวก่อนลบ/ก่อนเปลี่ยนสถานะ สำหรับเลิกทำ (undo) คืนจริงฝั่งเซิร์ฟเวอร์
    -- kind: arcade_play (แถว minigame_plays ที่ลบ) | warranty_claim_reject
    -- restored_at ว่าง = ยังคืนได้, มีค่า = คืนไปแล้ว (กดซ้ำไม่คืนซ้ำ)
    CREATE TABLE IF NOT EXISTS admin_undo_archive (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      target_id TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      restored_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_admin_undo_target
      ON admin_undo_archive(kind, target_id, created_at);
  `);

  function ensureColumn(table, column, definition) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
    if (!cols.includes(column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
    }
  }

  ensureColumn('stock_products', 'flash_sale_price', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('stock_products', 'flash_sale_ends_at', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('stock_products', 'warranty_days', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn('coupons', 'guild_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('coupons', 'max_discount', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('coupons', 'is_public', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn('web_orders', 'items_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('web_orders', 'payment_method', "TEXT NOT NULL DEFAULT 'voucher'");
  ensureColumn('web_orders', 'guild_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('web_orders', 'slip_image_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('web_orders', 'slip_ref', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('web_orders', 'slip_bank', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('web_orders', 'slip_amount', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('web_orders', 'service_status', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('web_orders', 'gift_discord_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('web_orders', 'gift_message', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('web_orders', 'referral_code', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('web_orders', 'referrer_discord_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('web_orders', 'payment_plan', "TEXT NOT NULL DEFAULT 'full'");
  ensureColumn('web_orders', 'deposit_paid', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('web_orders', 'full_price', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('web_orders', 'refunded_at', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('guild_settings', 'bot_nickname', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guild_settings', 'bot_role_color', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guild_settings', 'embed_color', "TEXT NOT NULL DEFAULT '#e12d84'");
  ensureColumn('guild_settings', 'wallet_phone', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guild_settings', 'payment_log_channel_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guild_settings', 'role_shop_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('guild_settings', 'automod_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('guild_settings', 'leveling_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('guild_settings', 'renewal_reminder_days', 'INTEGER NOT NULL DEFAULT 3');
  // โหมดจำลองประจำเซิร์ฟเวอร์ (lib/testMode.js) ปิดเป็นค่าเริ่มต้นเสมอ
  ensureColumn('guild_settings', 'test_mode', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('guild_settings', 'test_mode_by', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('guild_settings', 'test_mode_at', "TEXT NOT NULL DEFAULT ''");
  // เจ้าของลบยศขายหมดเองเมื่อไร แยกจากฐานว่างเพราะย้ายเครื่อง
  // แผงเดิมที่วางอยู่จะได้ไม่ฟื้นรายการที่เจ้าของลบเองกลับมา
  ensureColumn('guild_settings', 'role_shop_cleared_at', "TEXT NOT NULL DEFAULT ''");

  // ชั้นสุดท้ายกันรายการยศหาย: แถวที่มีรายการจริงอยู่ ห้ามเขียนทับ
  // เป็นรายการว่างโดยไม่มีเครื่องหมายลบเองอันใหม่กำกับ ไม่ว่าโค้ดทาง
  // ไหนจะเป็นคนเขียน (เว็บส่งว่าง แผงรีเฟรช โฮสต์ตอบว่าง ไฟล์สำเนา
  // ฐานย้ายเครื่อง) เจ้าของลบหมดเองจริงเครื่องหมายลบต้องใหม่กว่าเดิม
  // เสมอ รายการจึงว่างได้เฉพาะการลบที่ตั้งใจจริงเท่านั้น
  db.exec(`
    DROP TRIGGER IF EXISTS guild_settings_role_shop_no_empty_overwrite;
    CREATE TRIGGER guild_settings_role_shop_no_empty_overwrite
    BEFORE UPDATE OF role_shop_json ON guild_settings
    WHEN length(trim(COALESCE(OLD.role_shop_json, ''))) > 2
      AND trim(COALESCE(NEW.role_shop_json, '')) IN ('', '[]', 'null')
      AND NOT (
        trim(COALESCE(NEW.role_shop_cleared_at, '')) != ''
        AND trim(COALESCE(NEW.role_shop_cleared_at, ''))
          > trim(COALESCE(OLD.role_shop_cleared_at, ''))
      )
    BEGIN
      SELECT RAISE(ABORT, 'รายการยศขายว่างทับรายการจริงไม่ได้');
    END;
  `);

  ensureColumn('discord_tickets', 'transcript_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('discord_tickets', 'closed_by', "TEXT NOT NULL DEFAULT ''");
  // undo ปิด Ticket: ห้องเดิมถูกลบแล้วสร้างห้องใหม่ channel_id จึงเปลี่ยน
  // prev_channel_id เก็บห้องเดิมไว้ให้กดเลิกทำซ้ำเจอแถวเดิม (ทำซ้ำได้ไม่ซ้ำซ้อน)
  // reopen_claimed_at ใช้ claim กันสองคำขอดึงสร้างห้องซ้ำพร้อมกัน
  ensureColumn('discord_tickets', 'prev_channel_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('discord_tickets', 'reopen_claimed_at', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('guild_role_grants', 'reminder_sent_at', "TEXT NOT NULL DEFAULT ''");

  try {
    const nowIso = new Date().toISOString();
    const setMeta = db.prepare('INSERT OR REPLACE INTO app_meta (key, value, updated_at) VALUES (?, ?, ?)');
    setMeta.run('schema_version', '2', nowIso);
    setMeta.run('app_version', '2.0.0', nowIso);
  } catch {}

  return { db, dbPath };
}
