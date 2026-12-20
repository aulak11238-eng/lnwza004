import crypto from 'node:crypto';

export const XP_COUPON_TIERS = [
  { id: 'xp_10', xpCost: 30, discountType: 'fixed', discountValue: 10, minSpend: 50, labelTh: 'คูปองลด ฿10 (ขั้นต่ำ ฿50)', labelEn: '฿10 Off Coupon (min ฿50)' },
  { id: 'xp_25', xpCost: 60, discountType: 'fixed', discountValue: 25, minSpend: 120, labelTh: 'คูปองลด ฿25 (ขั้นต่ำ ฿120)', labelEn: '฿25 Off Coupon (min ฿120)' },
  { id: 'xp_pct10', xpCost: 80, discountType: 'percent', discountValue: 10, minSpend: 100, labelTh: 'คูปองลด 10% (ขั้นต่ำ ฿100)', labelEn: '10% Off Coupon (min ฿100)' }
];

export function generateXpCouponCode(prefix = 'XP') {
  const token = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${token}`;
}

export function getUserAvailableXp(db, discordUserId) {
  const uid = String(discordUserId || '').trim();
  if (!/^\d{15,22}$/.test(uid)) return { totalXp: 0, spentXp: 0, availableXp: 0 };

  let totalXp = 0;
  try {
    const guildRow = db
      .prepare('SELECT COALESCE(SUM(xp), 0) AS s FROM guild_xp WHERE discord_user_id = ?')
      .get(uid);
    totalXp += Number(guildRow?.s || 0);
  } catch {}

  try {
    const checkinRow = db
      .prepare('SELECT total_checkins FROM user_checkins WHERE discord_user_id = ?')
      .get(uid);
    totalXp += Number(checkinRow?.total_checkins || 0) * 15;
  } catch {}

  let spentXp = 0;
  try {
    const row = db
      .prepare('SELECT value FROM app_meta WHERE key = ?')
      .get(`xp_spent:${uid}`);
    spentXp = Number(row?.value || 0);
  } catch {}

  return {
    totalXp,
    spentXp,
    availableXp: Math.max(0, totalXp - spentXp)
  };
}

export function redeemXpTier(db, discordUserId, tierId) {
  const uid = String(discordUserId || '').trim();
  if (!/^\d{15,22}$/.test(uid)) {
    throw new Error('กรุณาเข้าสู่ระบบด้วย Discord ก่อนแลกคูปอง');
  }
  const tier = XP_COUPON_TIERS.find(t => t.id === tierId);
  if (!tier) {
    throw new Error('ไม่พบแพ็กเกจรางวัลที่เลือก');
  }
  const bal = getUserAvailableXp(db, uid);
  if (bal.availableXp < tier.xpCost) {
    throw new Error(`แต้มไม่พอ (มี ${bal.availableXp} XP ต้องใช้ ${tier.xpCost} XP)`);
  }

  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  const code = generateXpCouponCode('XP');

  db.prepare(
    `INSERT INTO coupons (code, discount_type, discount_value, min_spend, max_uses, used_count, active, expires_at, created_at)
     VALUES (?, ?, ?, ?, 1, 0, 1, ?, ?)`
  ).run(code, tier.discountType, tier.discountValue, tier.minSpend, expiresAt, now);

  try {
    db.prepare(
      `INSERT OR REPLACE INTO user_saved_coupons (discord_user_id, code, label, source, discount_value, created_at)
       VALUES (?, ?, ?, 'xp_redeem', ?, ?)`
    ).run(uid, code, tier.labelTh, tier.discountValue, now);
  } catch {}

  const nextSpent = bal.spentXp + tier.xpCost;
  db.prepare(
    'INSERT OR REPLACE INTO app_meta (key, value, updated_at) VALUES (?, ?, ?)'
  ).run(`xp_spent:${uid}`, String(nextSpent), now);

  return {
    code,
    tier,
    expiresAt,
    xpSpent: tier.xpCost,
    availableXp: bal.totalXp - nextSpent
  };
}
