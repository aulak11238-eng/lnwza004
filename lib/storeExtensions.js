import crypto from 'node:crypto';
import {
  ALLOWED_MINIGAME_MODES,
  CHANCE_MINIGAME_MODES,
  DEFAULT_ARCADE_CONFIG,
  MAX_SCORE_BY_MODE,
  MIN_PLAY_MS_BY_MODE,
  SKILL_MINIGAME_MODES,
  buildArcadeDailyMissions,
  computeArcadePlayerRank,
  computeMinigameReward,
  drawServerChestOutcome,
  drawServerSpinOutcome,
  generateReferralCode,
  isWarrantyActive,
  normalizeGameMode,
  normalizeReferralCode,
  sanitizeArcadeConfig
} from './minigame.js';
import { levelFromXp, sanitizeSharedTemplate } from './automod.js';
import {
  CHECKIN_REWARD_SCHEDULE,
  DEFAULT_ECONOMY_CONFIG,
  computeCheckinReward,
  getBangkokDateKey,
  rowsToCsv,
  sanitizeEconomyConfig
} from './engagement.js';
import {
  DEFAULT_SEASON_CONFIG,
  getCurrentWeeklySeasonWindow,
  sanitizeSeasonConfig
} from './season.js';
import {
  buildAffiliateLink,
  detectReferralCycle,
  evaluateAffiliateCommission,
  summarizeAffiliateReport
} from './affiliate.js';
import { summarizeWalletRoleOrdersFromDb } from './guildOrderReconcile.js';
import { isSimulatedOrder } from './simulatedOrder.js';

// ออเดอร์จำลอง (ธง isTest จาก lib/store.js) ไม่นับยอดขาย/ค่าคอมฯ จริง
// เช็กจากธงและรหัสจ่ายติดป้าย TEST/จำลอง (ป้ายคำเรียกเดิมยังจับได้ รายการเก่าแยกยอดถูก)
// ไม่ import กลับไปหา store.js กันวงจร
const isTestOrderLike = isSimulatedOrder;

export function createStoreExtensions({ db, getOrderRaw, getGuildSettings, saveGuildSettings, listAdminStock, upsertStockProduct, listCoupons, upsertCoupon, readWebOrders, adjustBotBalance, recordWalletTransaction, getUserBalance, syncStockJsonMirror, syncOrdersJsonMirror, syncGuildSettingsMirror, releaseOrderReservations }) {
  // Ensure legacy GAME-% coupons always have a safe max discount cap (fixes historical uncapped rows)
  try {
    db.prepare(`
      UPDATE coupons
      SET max_discount = 35
      WHERE code LIKE 'GAME-%' AND guild_id = '' AND (max_discount <= 0 OR max_discount > 500)
    `).run();
  } catch {
    // ignore if coupons table isn't initialized in minimal unit test mocks
  }

  /* --- บันทึกการทำงานและสิทธิ์ทีมงาน --- */
  function recordAuditLog({ actorId = '', actorTag = '', actorRole = 'owner', action, targetType = '', targetId = '', summary = '' }) {
    db.prepare(`
      INSERT INTO audit_logs (actor_id, actor_tag, actor_role, action, target_type, target_id, summary, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      String(actorId || '').slice(0, 40),
      String(actorTag || 'System').slice(0, 80),
      String(actorRole || 'owner').slice(0, 24),
      String(action || 'update').slice(0, 60),
      String(targetType || '').slice(0, 40),
      String(targetId || '').slice(0, 80),
      String(summary || '').slice(0, 300),
      new Date().toISOString()
    );
  }

  function listAuditLogs(limit = 50) {
    const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
    return db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?').all(safeLimit).map(r => ({
      id: r.id,
      actorId: r.actor_id,
      actorTag: r.actor_tag,
      actorRole: r.actor_role,
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      summary: r.summary,
      createdAt: r.created_at
    }));
  }

  function mapStaffRow(r) {
    if (!r) return null;
    let permissions = [];
    try { permissions = JSON.parse(r.permissions_json || '[]'); } catch {}
    return {
      discordUserId: r.discord_user_id,
      displayName: r.display_name || '',
      role: r.role || 'support',
      permissions: Array.isArray(permissions) ? permissions : [],
      addedBy: r.added_by || '',
      createdAt: r.created_at
    };
  }

  function getStaffRecord(discordUserId) {
    const clean = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(clean)) return null;
    return mapStaffRow(db.prepare('SELECT * FROM staff_members WHERE discord_user_id = ?').get(clean));
  }

  function listStaffMembers() {
    return db.prepare('SELECT * FROM staff_members ORDER BY created_at DESC').all().map(mapStaffRow);
  }

  function upsertStaffMember({ discordUserId, displayName = '', role = 'support', permissions = [], addedBy = '' }) {
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) throw new Error('Discord User ID ต้องเป็นตัวเลข 15–22 หลัก');
    const cleanRole = ['manager', 'cashier', 'support'].includes(role) ? role : 'support';
    const defaultPerms = cleanRole === 'manager'
      ? ['orders', 'stock', 'coupons', 'tickets', 'claims']
      : cleanRole === 'cashier'
        ? ['orders', 'claims']
        : ['tickets', 'claims'];
    const allowedPerms = ['orders', 'stock', 'coupons', 'tickets', 'claims', 'refunds'];
    const cleanPerms = Array.isArray(permissions) && permissions.length
      ? permissions.filter(p => allowedPerms.includes(p))
      : defaultPerms;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR REPLACE INTO staff_members (discord_user_id, display_name, role, permissions_json, added_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      cleanId,
      String(displayName || '').trim().slice(0, 60) || `Staff ${cleanId.slice(-4)}`,
      cleanRole,
      JSON.stringify(cleanPerms),
      String(addedBy || '').slice(0, 60),
      now
    );
    return getStaffRecord(cleanId);
  }

  function deleteStaffMember(discordUserId) {
    const cleanId = String(discordUserId || '').trim();
    const info = db.prepare('DELETE FROM staff_members WHERE discord_user_id = ?').run(cleanId);
    return info.changes > 0;
  }

  /* --- คืนเงินเข้ากระเป๋า กดปุ่มครั้งเดียวจบ --- */
  // คืนยอด + ปิดออเดอร์ + ดึงค่าคอมฯ คืน อยู่ในธุรกรรมเดียว
  // คีย์กันซ้ำผูกเลขออเดอร์ กดพร้อมกัน/กดซ้ำ/เครื่องดับกลางทาง ยอดคืนเข้าแค่รอบเดียว
  // ออเดอร์เก่าที่รุ่นก่อนคืนยอดไปแล้วแต่ยังไม่ติดธงคืนเงิน จะเห็นจากประวัติและไม่คืนซ้ำ
  let refundSavepointSeq = 0;
  function runRefundTx(fn) {
    if (db.isTransaction) {
      const name = `refund_sp_${++refundSavepointSeq}`;
      db.exec(`SAVEPOINT ${name}`);
      try {
        const out = fn();
        db.exec(`RELEASE ${name}`);
        return out;
      } catch (err) {
        try { db.exec(`ROLLBACK TO ${name}`); db.exec(`RELEASE ${name}`); } catch {}
        throw err;
      }
    }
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

  function refundOrderToWallet(ref, reason = 'คืนเงินตามคำขอ', options = {}) {
    const requestRef = String(options?.requestRef || '').trim().slice(0, 80);
    const out = runRefundTx(() => {
      const order = getOrderRaw(ref);
      if (!order) throw new Error('ไม่พบออเดอร์นี้');
      const targetUserId = String(order.discordUserId || '').trim();
      const refundKey = `order-refund:${order.ref}`;
      const existingTx = (() => {
        try {
          return db.prepare(
            'SELECT id, discord_user_id, amount, amount_satang, balance_after, balance_after_satang, created_at FROM wallet_transactions WHERE idempotency_key = ?'
          ).get(refundKey) || null;
        } catch { return null; }
      })();
      const txAmount = tx => tx
        ? (tx.amount_satang == null ? Number(tx.amount || 0) : Number(tx.amount_satang) / 100)
        : 0;

      if (order.refundedAt) {
        // กดซ้ำหลังคืนสำเร็จ โชว์ผลเดิม ยอดไม่ขยับอีก
        return {
          order,
          refundAmount: Math.round(Math.max(0, Number(order.paidAmount) || Number(order.price) || 0) * 100) / 100 || txAmount(existingTx),
          balance: getUserBalance ? getUserBalance(targetUserId) : txAmount({ amount: existingTx?.balance_after }),
          duplicate: true,
          requestRef
        };
      }
      if (order.status !== 'paid' && order.status !== 'delivered') {
        throw new Error('คืนเงินได้เฉพาะออเดอร์ที่จ่ายเงินแล้วเท่านั้น');
      }
      if (!/^\d{15,22}$/.test(targetUserId)) {
        throw new Error('ออเดอร์นี้ไม่มีบัญชี Discord ผู้สั่งสำหรับรับยอดเงินคืน');
      }
      const refundAmt = Math.round(Math.max(0, Number(order.paidAmount) || Number(order.price) || 0) * 100) / 100;
      if (refundAmt <= 0) throw new Error('ไม่มียอดจ่ายเงินสำหรับคืน');

      // ประวัติคืนเงินรุ่นเก่าไม่มีคีย์และธงคืนเงินยังไม่ติด (เครื่องดับกลางทาง)
      // รวมยอดที่คืนไปแล้วก่อน เหลือเท่าไรค่อยคืนเพิ่มเท่านั้น
      let alreadyRefundedSatang = 0;
      let legacyRefundTx = null;
      try {
        const rows = db.prepare(`
          SELECT id, amount, amount_satang, created_at FROM wallet_transactions
          WHERE kind = 'refund' AND ref = ? AND discord_user_id = ?
          ORDER BY id ASC
        `).all(order.ref, targetUserId);
        for (const row of rows) {
          alreadyRefundedSatang += row.amount_satang == null
            ? Math.round(Number(row.amount || 0) * 100)
            : Number(row.amount_satang || 0);
          if (!legacyRefundTx) legacyRefundTx = row;
        }
      } catch {}
      const refundSatang = Math.round(refundAmt * 100);
      const remainingSatang = Math.max(0, refundSatang - Math.max(0, alreadyRefundedSatang));

      let wallet = null;
      if (remainingSatang > 0) {
        const creditAmt = remainingSatang / 100;
        const note = isTestOrderLike(order)
          ? `คืนเงินออเดอร์จำลอง (ไม่มีเงินจริง) ${order.ref}: ${String(reason || '').slice(0, 80)}`
          : `คืนเงินออเดอร์ ${order.ref}: ${String(reason || '').slice(0, 80)}`;
        wallet = adjustBotBalance(targetUserId, creditAmt, {
          kind: 'refund', ref: order.ref, note, idempotencyKey: refundKey
        });
        recordWalletTransaction({
          discordUserId: targetUserId,
          kind: 'refund',
          amount: creditAmt,
          balanceAfter: wallet.resultBalance,
          ref: order.ref,
          note,
          idempotencyKey: refundKey
        });
      } else if (legacyRefundTx) {
        // เติมคีย์ให้แถวคืนเงินเดิม รอบหน้าจะชนคีย์นี้ตรง ๆ
        try {
          db.prepare("UPDATE wallet_transactions SET idempotency_key = ? WHERE id = ? AND COALESCE(idempotency_key, '') = ''")
            .run(refundKey, legacyRefundTx.id);
        } catch {}
      }

      const now = new Date().toISOString();
      const upd = db.prepare(`
        UPDATE web_orders SET status = 'cancelled', refunded_at = ?, updated_at = ?
        WHERE ref = ? AND COALESCE(refunded_at, '') = ''
      `).run(legacyRefundTx?.created_at || now, now, order.ref);
      if (upd.changes === 0) throw new Error('ออเดอร์นี้คืนเงินเข้ากระเป๋าไปแล้ว');
      // คืนสต็อกที่จองค้างของออเดอร์จ่ายแล้วแต่ยังไม่ส่งของ คูปองเผาไปแล้วไม่คืน
      try { releaseOrderReservations?.(order); } catch {}
      const clawback = clawbackReferralCommission(order);
      return {
        order: getOrderRaw(order.ref),
        refundAmount: refundAmt,
        balance: wallet ? wallet.balance : (getUserBalance ? getUserBalance(targetUserId) : 0),
        referralClawback: clawback,
        duplicate: remainingSatang <= 0,
        requestRef
      };
    });
    syncOrdersJsonMirror();
    return out;
  }

  function clawbackReferralCommission(order) {
    const referrerId = String(order?.referrerDiscordId || '').trim();
    if (!/^\d{15,22}$/.test(referrerId) || !order?.ref) return null;
    let paid = 0;
    let alreadyClawed = 0;
    try {
      paid = Number(db.prepare(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM wallet_transactions WHERE kind = 'referral' AND ref = ? AND discord_user_id = ?"
      ).get(order.ref, referrerId)?.total || 0);
      alreadyClawed = Math.abs(Number(db.prepare(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM wallet_transactions WHERE kind IN ('referral_clawback', 'referral_clawback_pending') AND ref = ? AND discord_user_id = ?"
      ).get(order.ref, referrerId)?.total || 0));
    } catch {
      return null;
    }
    const amount = Math.round((paid - alreadyClawed) * 100) / 100;
    if (amount <= 0) return null;
    try {
      db.prepare('UPDATE referrals SET total_invites = MAX(0, total_invites - 1), total_earned = MAX(0, ROUND(total_earned - ?, 2)) WHERE discord_user_id = ?')
        .run(amount, referrerId);
    } catch {}
    try {
      const clawbackKey = `referral-clawback:${order.ref}`;
      const wallet = adjustBotBalance(referrerId, -amount, {
        kind: 'referral_clawback', ref: order.ref,
        note: `ดึงค่าคอมฯ คืนเพราะออเดอร์ ${order.ref} ถูกคืนเงิน`,
        idempotencyKey: clawbackKey
      });
      recordWalletTransaction({
        discordUserId: referrerId,
        kind: 'referral_clawback',
        amount: -amount,
        balanceAfter: wallet.resultBalance,
        ref: order.ref,
        note: `ดึงค่าคอมฯ คืนเพราะออเดอร์ ${order.ref} ถูกคืนเงิน`,
        idempotencyKey: clawbackKey
      });
      return { referrerDiscordId: referrerId, amount, pending: false, balance: wallet.balance };
    } catch {
      // ตัวแทนใช้เครดิตไปแล้วและยอดไม่พอหัก: บันทึกเป็นยอดรอหัก ไม่ให้การคืนเงินลูกค้าล้ม
      // (ขั้นต่อไปควรมีสมุดหนี้ หักจากค่าคอมฯ รอบถัดไปอัตโนมัติ — ดู docs/AUTOMATED-SALES.md)
      recordWalletTransaction({
        discordUserId: referrerId,
        kind: 'referral_clawback_pending',
        amount: -amount,
        balanceAfter: 0,
        ref: order.ref,
        note: `รอหักค่าคอมฯ คืน ฿${amount} จากออเดอร์ ${order.ref} (ยอดกระเป๋าไม่พอหักทันที)`,
        idempotencyKey: `referral-clawback-pending:${order.ref}`
      });
      return { referrerDiscordId: referrerId, amount, pending: true };
    }
  }

  /* --- Referrals / Affiliate ตัวแทน (ตรรกะ pure ใน lib/affiliate.js) --- */
  function getOrCreateReferralProfile(discordUserId) {
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) throw new Error('ล็อกอิน Discord ก่อนสร้างลิงก์ชวนเพื่อน');
    const row = db.prepare('SELECT * FROM referrals WHERE discord_user_id = ?').get(cleanId);
    if (row) {
      return {
        discordUserId: row.discord_user_id,
        code: row.code,
        link: buildAffiliateLink('', row.code),
        totalInvites: Number(row.total_invites || 0),
        totalEarned: Number(row.total_earned || 0),
        createdAt: row.created_at
      };
    }
    const code = generateReferralCode(cleanId);
    const now = new Date().toISOString();
    db.prepare('INSERT INTO referrals (discord_user_id, code, total_invites, total_earned, created_at) VALUES (?, ?, 0, 0, ?)').run(cleanId, code, now);
    return { discordUserId: cleanId, code, link: buildAffiliateLink('', code), totalInvites: 0, totalEarned: 0, createdAt: now };
  }

  // คู่แนะนำที่เคยเกิดจริงจากออเดอร์ ใช้กันวงจร A→B→…→A
  function listReferralEdges(limit = 2000) {
    try {
      return db.prepare(`
        SELECT DISTINCT referrer_discord_id AS referrerId, discord_user_id AS buyerId
        FROM web_orders
        WHERE referrer_discord_id != '' AND discord_user_id != ''
        LIMIT ?
      `).all(Math.min(10000, Math.max(1, Math.floor(Number(limit) || 2000))));
    } catch {
      return [];
    }
  }

  function resolveReferrerByCode(rawCode, buyerDiscordId = '') {
    const clean = normalizeReferralCode(rawCode);
    if (!clean) return null;
    const row = db.prepare('SELECT * FROM referrals WHERE code = ?').get(clean);
    if (!row) return null;
    if (buyerDiscordId && String(row.discord_user_id) === String(buyerDiscordId)) {
      return null; // Block self-referral
    }
    if (buyerDiscordId && detectReferralCycle(listReferralEdges(), row.discord_user_id, String(buyerDiscordId))) {
      return null; // Block referral cycle A→B→…→A
    }
    return { discordUserId: row.discord_user_id, code: row.code };
  }

  function applyReferralPayoutIfEligible(order) {
    if (!order || !order.referrerDiscordId || order.refundedAt) return null;
    // ออเดอร์จำลองไม่จ่ายค่าคอมฯ ตัวแทนจริง
    if (isTestOrderLike(order)) return null;
    const econ = getEconomyConfig();
    if (!econ.referralEnabled) return null;

    const sumReferral = (where, params) => {
      try {
        return Number(db.prepare(
          `SELECT COALESCE(SUM(wt.amount), 0) AS total FROM wallet_transactions wt ${where}`
        ).get(...params)?.total || 0);
      } catch {
        return 0;
      }
    };
    const bangkokToday = getBangkokDateKey();
    const dayStartIso = new Date(`${bangkokToday}T00:00:00+07:00`).toISOString();
    const monthStartIso = new Date(`${bangkokToday.slice(0, 7)}-01T00:00:00+07:00`).toISOString();
    const referrerId = String(order.referrerDiscordId);
    const buyerId = String(order.discordUserId || '');

    const evaluation = evaluateAffiliateCommission(
      order,
      {
        enabled: econ.referralEnabled,
        ratePercent: econ.referralRatePercent,
        minOrderThb: econ.referralMinOrder,
        maxPerOrderThb: econ.referralMaxPayout
        // เพดานรายวัน/รายเดือน/ต่อผู้ซื้อใช้ค่าเริ่มต้นใน lib/affiliate.js
      },
      {
        referrerId,
        buyerId,
        edges: listReferralEdges(),
        // ออเดอร์ผ่อนจ่าย: จ่ายเฉพาะส่วนต่าง ไม่จ่ายซ้ำและไม่ตกหล่นงวดสุดท้าย
        alreadyPaidCommissionThb: sumReferral(
          "WHERE wt.kind = 'referral' AND wt.ref = ? AND wt.discord_user_id = ?",
          [order.ref, referrerId]
        ),
        earnedTodayThb: sumReferral(
          "WHERE wt.kind = 'referral' AND wt.discord_user_id = ? AND wt.created_at >= ?",
          [referrerId, dayStartIso]
        ),
        earnedThisMonthThb: sumReferral(
          "WHERE wt.kind = 'referral' AND wt.discord_user_id = ? AND wt.created_at >= ?",
          [referrerId, monthStartIso]
        ),
        earnedFromBuyerThisMonthThb: buyerId
          ? sumReferral(
              `JOIN web_orders o ON o.ref = wt.ref
               WHERE wt.kind = 'referral' AND wt.discord_user_id = ? AND o.discord_user_id = ? AND wt.created_at >= ?`,
              [referrerId, buyerId, monthStartIso]
            )
          : 0
      }
    );
    if (!evaluation.eligible || evaluation.commissionThb <= 0) return null;

    const commission = evaluation.commissionThb;
    const isFirstPayoutForOrder = !(evaluation.alreadyPaidCommissionThb > 0);
    const wallet = adjustBotBalance(referrerId, commission);
    recordWalletTransaction({
      discordUserId: referrerId,
      kind: 'referral',
      amount: commission,
      balanceAfter: wallet.balance,
      ref: order.ref,
      note: `ค่าคอมฯ ตัวแทนจากออเดอร์ ${order.ref}${evaluation.cappedBy.length ? ' (ติดเพดาน)' : ''}`
    });
    db.prepare(`
      UPDATE referrals
      SET total_invites = total_invites + ?, total_earned = ROUND(total_earned + ?, 2)
      WHERE discord_user_id = ?
    `).run(isFirstPayoutForOrder ? 1 : 0, commission, referrerId);
    return {
      referrerDiscordId: referrerId,
      commission,
      balance: wallet.balance,
      cappedBy: evaluation.cappedBy,
      payoutType: evaluation.payoutType
    };
  }

  // รายงานยอดตัวแทนจาก wallet_transactions เดิม (ไม่เปิดเผยตัวตนผู้ซื้อเต็ม)
  function getAffiliateReport(discordUserId) {
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) throw new Error('ล็อกอิน Discord ก่อนดูรายงานตัวแทน');
    const profile = getOrCreateReferralProfile(cleanId);
    let rows = [];
    try {
      rows = db.prepare(`
        SELECT wt.ref AS ref, wt.kind AS kind, wt.amount AS amount, wt.created_at AS created_at,
               o.discord_user_id AS buyer_id, o.paid_amount AS paid_amount, COALESCE(o.is_test, 0) AS is_test
        FROM wallet_transactions wt
        LEFT JOIN web_orders o ON o.ref = wt.ref
        WHERE wt.discord_user_id = ? AND wt.kind IN ('referral', 'referral_clawback', 'referral_clawback_pending')
        ORDER BY wt.id DESC
        LIMIT 200
      `).all(cleanId);
    } catch {
      rows = [];
    }
    // รวมค่าคอมฯ หลายงวดของออเดอร์เดียวกันเป็นรายการเดียว กันนับยอดขาย/ออเดอร์ซ้ำ
    const byRef = new Map();
    for (const r of rows) {
      if (Number(r.is_test) === 1) continue;
      const key = `${r.kind === 'referral' ? 'earn' : 'claw'}:${r.ref}`;
      const existing = byRef.get(key);
      if (existing) {
        existing.commissionThb = Math.round((existing.commissionThb + Math.abs(Number(r.amount || 0))) * 100) / 100;
        if (r.created_at < existing.createdAt) existing.createdAt = r.created_at;
        existing.clawbackPending = existing.clawbackPending || r.kind === 'referral_clawback_pending';
      } else {
        byRef.set(key, {
          orderRef: r.ref,
          buyerId: r.buyer_id || '',
          paidAmountThb: Number(r.paid_amount || 0),
          commissionThb: Math.abs(Number(r.amount || 0)),
          status: r.kind === 'referral' ? 'pending' : 'clawed_back',
          clawbackPending: r.kind === 'referral_clawback_pending',
          createdAt: r.created_at
        });
      }
    }
    const entries = [...byRef.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const report = summarizeAffiliateReport(entries);
    return {
      profile,
      report,
      clawbackPendingThb: Math.round(entries
        .filter(e => e.clawbackPending)
        .reduce((sum, e) => sum + e.commissionThb, 0) * 100) / 100,
      recentEntries: entries.slice(0, 20).map(e => ({
        orderRef: e.orderRef,
        buyerLabel: e.buyerId ? `สมาชิก #${String(e.buyerId).slice(-4)}` : 'ลูกค้าของร้าน',
        paidAmountThb: e.paidAmountThb,
        commissionThb: e.commissionThb,
        status: e.status,
        createdAt: e.createdAt
      }))
    };
  }

  /* --- Warranty Claims --- */
  function mapClaimRow(r) {
    if (!r) return null;
    return {
      id: r.id,
      orderRef: r.order_ref,
      discordUserId: r.discord_user_id,
      productId: r.product_id,
      reason: r.reason,
      proofUrl: r.proof_url,
      status: r.status,
      replacementKey: r.replacement_key,
      adminNote: r.admin_note,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at
    };
  }

  function listWarrantyClaims({ orderRef = '', discordUserId = '', all = false } = {}) {
    if (all) {
      return db.prepare('SELECT * FROM warranty_claims ORDER BY id DESC LIMIT 100').all().map(mapClaimRow);
    }
    if (orderRef) {
      return db.prepare('SELECT * FROM warranty_claims WHERE order_ref = ? ORDER BY id DESC').all(String(orderRef).toUpperCase()).map(mapClaimRow);
    }
    if (discordUserId) {
      return db.prepare('SELECT * FROM warranty_claims WHERE discord_user_id = ? ORDER BY id DESC LIMIT 30').all(String(discordUserId)).map(mapClaimRow);
    }
    return [];
  }

  function submitWarrantyClaim({ orderRef, receiptSecret = '', discordUserId = '', reason = '', proofUrl = '' }) {
    const order = getOrderRaw(orderRef);
    if (!order) throw new Error('ไม่พบเลขที่ออเดอร์นี้');
    if (order.status !== 'delivered') throw new Error('เคลมได้เฉพาะออเดอร์ที่ส่งแล้วเท่านั้น');
    const ownerMatch = Boolean(discordUserId && order.discordUserId && String(discordUserId) === String(order.discordUserId));
    const secA = Buffer.from(String(receiptSecret || ''));
    const secB = Buffer.from(String(order.receiptSecret || ''));
    const secretMatch = secA.length > 0 && secA.length === secB.length && crypto.timingSafeEqual(secA, secB);
    if (!ownerMatch && !secretMatch) throw new Error('ล็อกอินบัญชีที่สั่งซื้อ หรือกรอกรหัสใบเสร็จให้ถูก');

    const prodRow = order.productId ? db.prepare('SELECT warranty_days FROM stock_products WHERE id = ?').get(order.productId) : null;
    const warrantyDays = Number(prodRow?.warranty_days || 0);
    if (warrantyDays > 0) {
      const w = isWarrantyActive(order.createdAt, warrantyDays);
      if (!w.eligible) throw new Error(`สินค้าหมดระยะเวลารับประกัน (${warrantyDays} วัน) แล้ว`);
    }

    const openExisting = db.prepare("SELECT id FROM warranty_claims WHERE order_ref = ? AND status = 'open'").get(order.ref);
    if (openExisting) throw new Error('ออเดอร์นี้มีคำขอเคลมรออยู่แล้ว');

    const cleanReason = String(reason || '').trim().slice(0, 300);
    if (cleanReason.length < 4) throw new Error('เขียนเหตุผลเคลมอย่างน้อย 4 ตัวอักษรหน่อย');
    // รูปหลักฐานเก็บ private เสิร์ฟเฉพาะผู้มีสิทธิ์ (lib/claimProofStorage.js)
    // /uploads เดิมยังรับไว้เพื่อเคลมเก่า/เทสต์เดิม ชั้น server ย้ายไฟล์เข้า private ก่อนผูกเคลมเสมอ
    const cleanProof = /^\/(api\/private\/claim-proofs|uploads)\/[A-Za-z0-9][A-Za-z0-9_-]{0,100}\.(png|jpe?g|webp|gif)$/i.test(String(proofUrl || ''))
      ? String(proofUrl)
      : '';
    const now = new Date().toISOString();
    const info = db.prepare(`
      INSERT INTO warranty_claims (order_ref, discord_user_id, product_id, reason, proof_url, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'open', ?)
    `).run(order.ref, order.discordUserId || discordUserId || '', order.productId || '', cleanReason, cleanProof, now);
    return mapClaimRow(db.prepare('SELECT * FROM warranty_claims WHERE id = ?').get(info.lastInsertRowid));
  }

  function resolveWarrantyClaim({ claimId, action = 'approve_auto', replacementKey = '', adminNote = '' }) {
    const claim = mapClaimRow(db.prepare('SELECT * FROM warranty_claims WHERE id = ?').get(Number(claimId)));
    if (!claim) throw new Error('ไม่พบคำขอเคลมนี้');
    if (claim.status !== 'open') {
      throw new Error(claim.status === 'replaced'
        ? 'เปลี่ยนคีย์ทดแทนให้แล้ว กดซ้ำไม่ได้'
        : claim.status === 'rejected'
          ? (action === 'reject' ? 'ปฏิเสธคำขอเคลมไปแล้ว กดซ้ำไม่ได้' : 'ปฏิเสธคำขอเคลมไปแล้ว อนุมัติซ้ำไม่ได้')
          : 'คำขอเคลมนี้ปิดงานไปแล้ว');
    }
    const order = getOrderRaw(claim.orderRef);
    const now = new Date().toISOString();

    if (action === 'reject') {
      // เก็บสำเนาก่อนปฏิเสธไว้ให้เลิกทำคืนเป็น open ได้จริงฝั่งเซิร์ฟเวอร์
      withImmediateTx(() => {
        archiveForUndo('warranty_claim_reject', claim.id, {
          status: claim.status, adminNote: claim.adminNote, resolvedAt: claim.resolvedAt
        });
        db.prepare("UPDATE warranty_claims SET status = 'rejected', admin_note = ?, resolved_at = ? WHERE id = ? AND status = 'open'")
          .run(String(adminNote || 'ไม่เข้าเงื่อนไขการรับประกัน').slice(0, 200), now, claim.id);
      });
      return { claim: mapClaimRow(db.prepare('SELECT * FROM warranty_claims WHERE id = ?').get(claim.id)), order };
    }

    let finalKey = String(replacementKey || '').trim();
    if (!finalKey && claim.productId) {
      const prodRow = db.prepare('SELECT * FROM stock_products WHERE id = ?').get(claim.productId);
      if (prodRow) {
        let items = [];
        try { items = JSON.parse(prodRow.items_json || '[]'); } catch {}
        // คีย์ที่ออเดอร์รอจ่ายจองไว้ห้ามหยิบไปเคลม ไม่งั้นออเดอร์นั้นจ่ายแล้วไม่มีของ
        let heldForOrders = 0;
        try {
          heldForOrders = Number(db.prepare(
            "SELECT COALESCE(SUM(qty), 0) AS qty FROM stock_reservations WHERE product_id = ? AND status = 'reserved'"
          ).get(claim.productId)?.qty || 0);
        } catch {}
        if (Array.isArray(items) && items.length > heldForOrders) {
          finalKey = String(items.shift());
          db.prepare('UPDATE stock_products SET items_json = ?, updated_at = ? WHERE id = ?')
            .run(JSON.stringify(items), now, prodRow.id);
          syncStockJsonMirror();
        }
      }
    }
    if (!finalKey) {
      throw new Error('ไม่มีคีย์ในคลังเคลมให้เอง ใส่รหัสทดแทนเองหน่อย');
    }

    db.prepare("UPDATE warranty_claims SET status = 'replaced', replacement_key = ?, admin_note = ?, resolved_at = ? WHERE id = ?")
      .run(finalKey.slice(0, 500), String(adminNote || 'เปลี่ยนสินค้าทดแทนแล้ว').slice(0, 200), now, claim.id);

    if (order) {
      const updatedDelivered = `${order.deliveredItem ? `${order.deliveredItem}\n` : ''}[เคลมทดแทน] ${finalKey}`;
      db.prepare('UPDATE web_orders SET delivered_item = ?, updated_at = ? WHERE ref = ?')
        .run(updatedDelivered.slice(0, 1500), now, order.ref);
      syncOrdersJsonMirror();
    }
    return {
      claim: mapClaimRow(db.prepare('SELECT * FROM warranty_claims WHERE id = ?').get(claim.id)),
      order: order ? getOrderRaw(order.ref) : null
    };
  }

  /* --- Arcade Config & Admin Monitoring --- */
  function getArcadeConfig() {
    const row = db.prepare("SELECT value_json FROM site_settings WHERE key = 'arcade_config'").get();
    if (!row?.value_json) return { ...DEFAULT_ARCADE_CONFIG };
    try {
      return sanitizeArcadeConfig(JSON.parse(row.value_json));
    } catch {
      return { ...DEFAULT_ARCADE_CONFIG };
    }
  }

  function saveArcadeConfig(input = {}) {
    const clean = sanitizeArcadeConfig(input);
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO site_settings (key, value_json, updated_at)
      VALUES ('arcade_config', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
    `).run(JSON.stringify(clean), now);
    return clean;
  }

  function getEconomyConfig() {
    const row = db.prepare("SELECT value_json FROM site_settings WHERE key = 'economy_config'").get();
    if (!row?.value_json) return { ...DEFAULT_ECONOMY_CONFIG, checkinSchedule: [...CHECKIN_REWARD_SCHEDULE] };
    try {
      return sanitizeEconomyConfig(JSON.parse(row.value_json));
    } catch {
      return { ...DEFAULT_ECONOMY_CONFIG, checkinSchedule: [...CHECKIN_REWARD_SCHEDULE] };
    }
  }

  function saveEconomyConfig(input = {}) {
    const clean = sanitizeEconomyConfig(input);
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO site_settings (key, value_json, updated_at)
      VALUES ('economy_config', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
    `).run(JSON.stringify(clean), now);
    return clean;
  }

  /* --- Weekly Arcade Season & Top 3 Podium --- */
  function getSeasonConfig() {
    const row = db.prepare("SELECT value_json FROM site_settings WHERE key = 'arcade_season_config'").get();
    if (!row?.value_json) return { ...DEFAULT_SEASON_CONFIG };
    try {
      return sanitizeSeasonConfig(JSON.parse(row.value_json));
    } catch {
      return { ...DEFAULT_SEASON_CONFIG };
    }
  }

  function saveSeasonConfig(input = {}) {
    const clean = sanitizeSeasonConfig(input);
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO site_settings (key, value_json, updated_at)
      VALUES ('arcade_season_config', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
    `).run(JSON.stringify(clean), now);
    return clean;
  }

  function getWeeklyArcadeSeason({ discordUserId = '', sessionKey = '' } = {}) {
    const cfg = getSeasonConfig();
    const win = getCurrentWeeklySeasonWindow();
    const cleanUid = /^\d{15,22}$/.test(String(discordUserId || '')) ? String(discordUserId) : '';
    const cleanKey = cleanUid || String(sessionKey || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);

    const rows = db.prepare(`
      SELECT
        COALESCE(NULLIF(discord_user_id, ''), session_key) AS player_id,
        MAX(discord_user_id) AS discord_user_id,
        SUM(score) AS total_score,
        MAX(score) AS best_score,
        COUNT(*) AS plays
      FROM minigame_plays
      WHERE created_at >= ? AND created_at < ?
      GROUP BY player_id
      ORDER BY total_score DESC, best_score DESC
      LIMIT 10
    `).all(win.startedAtIso, win.endsAtIso);

    const prizes = [cfg.firstPrizeLabel, cfg.secondPrizeLabel, cfg.thirdPrizeLabel];
    const leaderboard = rows.map((r, idx) => ({
      rank: idx + 1,
      label: r.discord_user_id ? `สมาชิก #${String(r.discord_user_id).slice(-4)}` : 'ผู้เล่นทั่วไป',
      isSelf: Boolean(
        (cleanUid && r.discord_user_id === cleanUid) ||
        (!cleanUid && cleanKey && r.player_id === cleanKey)
      ),
      totalScore: Number(r.total_score || 0),
      bestScore: Number(r.best_score || 0),
      plays: Number(r.plays || 0),
      prizeLabel: idx < 3 ? prizes[idx] : ''
    }));

    let myEntry = leaderboard.find(item => item.isSelf) || null;
    if (!myEntry && cleanKey) {
      const myRow = db.prepare(`
        SELECT SUM(score) AS total_score, MAX(score) AS best_score, COUNT(*) AS plays
        FROM minigame_plays
        WHERE ((discord_user_id = ? AND discord_user_id != '') OR session_key = ?)
          AND created_at >= ? AND created_at < ?
      `).get(cleanUid, cleanKey, win.startedAtIso, win.endsAtIso);
      if (Number(myRow?.plays || 0) > 0) {
        const higherCnt = db.prepare(`
          SELECT COUNT(*) AS cnt FROM (
            SELECT COALESCE(NULLIF(discord_user_id, ''), session_key) AS pid, SUM(score) AS ts
            FROM minigame_plays
            WHERE created_at >= ? AND created_at < ?
            GROUP BY pid
            HAVING ts > ?
          )
        `).get(win.startedAtIso, win.endsAtIso, Number(myRow.total_score || 0))?.cnt || 0;
        myEntry = {
          rank: Number(higherCnt) + 1,
          label: cleanUid ? `สมาชิก #${cleanUid.slice(-4)}` : 'คุณ',
          isSelf: true,
          totalScore: Number(myRow.total_score || 0),
          bestScore: Number(myRow.best_score || 0),
          plays: Number(myRow.plays || 0),
          prizeLabel: ''
        };
      }
    }

    return {
      seasonKey: win.seasonKey,
      startedAtIso: win.startedAtIso,
      endsAtIso: win.endsAtIso,
      config: cfg,
      podium: leaderboard.slice(0, 3),
      leaderboard,
      myEntry
    };
  }

  /* --- Arcade Ban List & Moderation --- */
  function getArcadeBan(discordUserId) {
    const cleanUid = /^\d{15,22}$/.test(String(discordUserId || '')) ? String(discordUserId) : '';
    if (!cleanUid) return null;
    const row = db.prepare('SELECT * FROM arcade_bans WHERE discord_user_id = ?').get(cleanUid);
    if (!row) return null;
    return {
      discordUserId: row.discord_user_id,
      reason: row.reason || '',
      bannedBy: row.banned_by || '',
      createdAt: row.created_at
    };
  }

  function listArcadeBans() {
    return db.prepare('SELECT * FROM arcade_bans ORDER BY created_at DESC LIMIT 100').all().map(r => ({
      discordUserId: r.discord_user_id,
      reason: r.reason || '',
      bannedBy: r.banned_by || '',
      createdAt: r.created_at
    }));
  }

  function upsertArcadeBan({ discordUserId, reason = '', bannedBy = '' }) {
    const cleanUid = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanUid)) {
      throw new Error('ใส่ Discord User ID ให้ถูก (ตัวเลข 15–22 หลัก)');
    }
    const cleanReason = String(reason || '').trim().slice(0, 160) || 'พบพฤติกรรมการรับรางวัลผิดปกติ';
    const cleanBy = String(bannedBy || '').trim().slice(0, 64);
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO arcade_bans (discord_user_id, reason, banned_by, created_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(discord_user_id) DO UPDATE SET reason = excluded.reason, banned_by = excluded.banned_by, created_at = excluded.created_at
    `).run(cleanUid, cleanReason, cleanBy, now);
    return getArcadeBan(cleanUid);
  }

  function removeArcadeBan(discordUserId) {
    const cleanUid = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanUid)) return false;
    const info = db.prepare('DELETE FROM arcade_bans WHERE discord_user_id = ?').run(cleanUid);
    return info.changes > 0;
  }

  // --- เลิกทำ (undo) คืนจริง: เก็บสำเนาแถวก่อนลบ/เปลี่ยนสถานะไว้ใน
  // admin_undo_archive แล้วคืนแถวเดิมเป๊ะ (id เดิม) ไม่ใช่แค่คืนบนหน้าจอ ---
  function withImmediateTx(fn) {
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
  function archiveForUndo(kind, targetId, payload) {
    const id = `${kind}:${targetId}:${crypto.randomBytes(6).toString('hex')}`;
    db.prepare(`INSERT INTO admin_undo_archive (id, kind, target_id, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?)`)
      .run(id, kind, String(targetId), JSON.stringify(payload || {}), new Date().toISOString());
    return id;
  }
  function latestUndoArchive(kind, targetId) {
    return db.prepare(`SELECT * FROM admin_undo_archive
      WHERE kind = ? AND target_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`)
      .get(kind, String(targetId)) || null;
  }

  function deleteArcadePlay(playId) {
    const id = Math.floor(Number(playId) || 0);
    if (id <= 0) return false;
    return withImmediateTx(() => {
      const row = db.prepare('SELECT * FROM minigame_plays WHERE id = ?').get(id);
      if (!row) return false;
      archiveForUndo('arcade_play', id, row);
      return db.prepare('DELETE FROM minigame_plays WHERE id = ?').run(id).changes > 0;
    });
  }

  // คืนรายการคะแนนที่ลบไป กลับเป็นแถวเดิม id เดิมทุกคอลัมน์
  // กดซ้ำหลังคืนแล้ว = alreadyRestored ไม่สร้างแถวซ้ำ
  function restoreArcadePlay(playId) {
    const id = Math.floor(Number(playId) || 0);
    if (id <= 0) return { ok: false, error: 'รหัสรายการคะแนนไม่ถูกต้อง' };
    return withImmediateTx(() => {
      const existing = db.prepare('SELECT id FROM minigame_plays WHERE id = ?').get(id);
      const archive = latestUndoArchive('arcade_play', id);
      if (existing) {
        return archive?.restored_at
          ? { ok: true, restored: false, alreadyRestored: true }
          : { ok: false, error: 'รายการคะแนนนี้ยังอยู่ ไม่ได้ถูกลบ' };
      }
      if (!archive || archive.restored_at) {
        return { ok: false, error: 'ไม่พบสำเนารายการคะแนนนี้สำหรับคืนค่า' };
      }
      let row = {};
      try { row = JSON.parse(archive.payload_json || '{}'); } catch {}
      db.prepare(`INSERT INTO minigame_plays
        (id, discord_user_id, session_key, game_mode, score, combo, reward_type, reward_value, reward_code, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, row.discord_user_id || '', row.session_key || '', row.game_mode || 'star_catcher',
          Number(row.score || 0), Number(row.combo || 0), row.reward_type || 'xp',
          Number(row.reward_value || 0), row.reward_code || '', row.created_at || new Date().toISOString());
      db.prepare('UPDATE admin_undo_archive SET restored_at = ? WHERE id = ?')
        .run(new Date().toISOString(), archive.id);
      return { ok: true, restored: true, alreadyRestored: false };
    });
  }

  // คืนคำขอเคลมที่ปฏิเสธไป กลับเป็น open ให้ตรวจใหม่ได้จริง
  // เฉพาะการปฏิเสธล่าสุดที่ยังไม่เคยคืน และสถานะยังเป็น rejected เท่านั้น
  function reopenRejectedWarrantyClaim(claimId) {
    const id = Math.floor(Number(claimId) || 0);
    if (id <= 0) return { ok: false, error: 'รหัสคำขอเคลมไม่ถูกต้อง' };
    return withImmediateTx(() => {
      const claim = mapClaimRow(db.prepare('SELECT * FROM warranty_claims WHERE id = ?').get(id));
      if (!claim) return { ok: false, error: 'ไม่พบคำขอเคลมนี้' };
      const archive = latestUndoArchive('warranty_claim_reject', id);
      if (claim.status === 'open' && archive?.restored_at) {
        return { ok: true, restored: false, alreadyRestored: true, claim };
      }
      if (claim.status !== 'rejected') {
        return { ok: false, error: `คำขอเคลมนี้สถานะ ${claim.status} คืนจากการปฏิเสธไม่ได้` };
      }
      if (!archive || archive.restored_at) {
        return { ok: false, error: 'ไม่พบประวัติการปฏิเสธสำหรับคืนค่า' };
      }
      db.prepare("UPDATE warranty_claims SET status = 'open', admin_note = '', resolved_at = '' WHERE id = ? AND status = 'rejected'")
        .run(id);
      db.prepare('UPDATE admin_undo_archive SET restored_at = ? WHERE id = ?')
        .run(new Date().toISOString(), archive.id);
      return {
        ok: true, restored: true, alreadyRestored: false,
        claim: mapClaimRow(db.prepare('SELECT * FROM warranty_claims WHERE id = ?').get(id))
      };
    });
  }

  /* --- Cross-Device Saved Coupons Wallet --- */
  function evaluateCouponLiveStatus(code, nowMs = Date.now()) {
    const cleanCode = String(code || '').trim().toUpperCase();
    const row = db.prepare('SELECT * FROM coupons WHERE code = ? AND guild_id = \'\'').get(cleanCode);
    if (!row) {
      return {
        exists: false,
        valid: false,
        status: 'missing',
        reason: 'ไม่พบคูปองนี้ในระบบ',
        discountType: 'percent',
        discountValue: 0,
        minSpend: 0,
        maxDiscount: 0,
        expiresAt: ''
      };
    }
    const expired = Boolean(row.expires_at && Date.parse(row.expires_at) < nowMs);
    let reservedCount = 0;
    try {
      reservedCount = Number(db.prepare(
        "SELECT COUNT(*) AS cnt FROM coupon_reservations WHERE code = ? AND status = 'reserved'"
      ).get(cleanCode)?.cnt || 0);
    } catch {}
    const exhausted = Number(row.used_count || 0) + reservedCount >= Number(row.max_uses || 1);
    const inactive = !row.active;
    let status = 'active';
    let reason = '';
    if (exhausted) {
      status = 'used';
      reason = 'ใช้สิทธิ์ครบแล้ว';
    } else if (expired) {
      status = 'expired';
      reason = 'หมดอายุแล้ว';
    } else if (inactive) {
      status = 'inactive';
      reason = 'ปิดใช้งานชั่วคราว';
    }
    return {
      exists: true,
      valid: status === 'active',
      status,
      reason,
      discountType: row.discount_type || 'percent',
      discountValue: Number(row.discount_value || 0),
      minSpend: Number(row.min_spend || 0),
      maxDiscount: Number(row.max_discount || 0),
      expiresAt: row.expires_at || ''
    };
  }

  function listUserSavedCoupons(discordUserId) {
    const cleanUid = /^\d{15,22}$/.test(String(discordUserId || '')) ? String(discordUserId) : '';
    if (!cleanUid) return [];
    const rows = db.prepare(`
      SELECT code, label, source, discount_value, created_at
      FROM user_saved_coupons
      WHERE discord_user_id = ?
      ORDER BY created_at DESC
      LIMIT 30
    `).all(cleanUid);
    const nowMs = Date.now();
    return rows.map(r => {
      const live = evaluateCouponLiveStatus(r.code, nowMs);
      return {
        code: r.code,
        label: r.label || '',
        source: r.source || 'arcade',
        discountValue: live.exists ? live.discountValue : Number(r.discount_value || 0),
        discountType: live.discountType,
        minSpend: live.minSpend,
        maxDiscount: live.maxDiscount,
        expiresAt: live.expiresAt,
        status: live.status,
        valid: live.valid,
        statusReason: live.reason,
        createdAt: r.created_at
      };
    });
  }

  function saveUserCoupon(discordUserId, input = {}) {
    const cleanUid = /^\d{15,22}$/.test(String(discordUserId || '')) ? String(discordUserId) : '';
    const cleanCode = String(input.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
    if (!cleanUid || cleanCode.length < 3) return null;
    const label = String(input.label || '').trim().slice(0, 120);
    const source = ['arcade', 'checkin', 'promo'].includes(input.source) ? input.source : 'promo';
    const discountValue = Math.max(0, Number(input.discountValue) || 0);
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO user_saved_coupons (discord_user_id, code, label, source, discount_value, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(discord_user_id, code) DO UPDATE SET
        label = CASE WHEN excluded.label != '' THEN excluded.label ELSE user_saved_coupons.label END,
        discount_value = CASE WHEN excluded.discount_value > 0 THEN excluded.discount_value ELSE user_saved_coupons.discount_value END
    `).run(cleanUid, cleanCode, label, source, discountValue, now);
    // Keep table lean per user (latest 30)
    db.prepare(`
      DELETE FROM user_saved_coupons
      WHERE discord_user_id = ? AND id NOT IN (
        SELECT id FROM user_saved_coupons WHERE discord_user_id = ? ORDER BY created_at DESC LIMIT 30
      )
    `).run(cleanUid, cleanUid);
    return listUserSavedCoupons(cleanUid);
  }

  function removeUserSavedCoupon(discordUserId, code) {
    const cleanUid = /^\d{15,22}$/.test(String(discordUserId || '')) ? String(discordUserId) : '';
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanUid || !cleanCode) return false;
    const info = db.prepare('DELETE FROM user_saved_coupons WHERE discord_user_id = ? AND code = ?').run(cleanUid, cleanCode);
    return info.changes > 0;
  }

  function cleanupUserDeadCoupons(discordUserId) {
    const cleanUid = /^\d{15,22}$/.test(String(discordUserId || '')) ? String(discordUserId) : '';
    if (!cleanUid) return { removedCount: 0, coupons: [] };
    const list = listUserSavedCoupons(cleanUid);
    const deadCodes = list.filter(c => !c.valid).map(c => c.code);
    if (!deadCodes.length) return { removedCount: 0, coupons: list };
    const delStmt = db.prepare('DELETE FROM user_saved_coupons WHERE discord_user_id = ? AND code = ?');
    let removedCount = 0;
    for (const code of deadCodes) {
      const info = delStmt.run(cleanUid, code);
      if (info.changes > 0) removedCount += 1;
    }
    return { removedCount, coupons: listUserSavedCoupons(cleanUid) };
  }

  function enrichCouponCodesStatus(codes = []) {
    const nowMs = Date.now();
    const out = {};
    const list = Array.isArray(codes) ? codes.slice(0, 20) : [];
    for (const raw of list) {
      const cleanCode = String(raw || '').trim().toUpperCase();
      if (!cleanCode) continue;
      out[cleanCode] = evaluateCouponLiveStatus(cleanCode, nowMs);
    }
    return out;
  }

  /* --- Minigame Arcade & Server-Authoritative Rewards --- */
  function cryptoRandomFloat() {
    return crypto.randomInt(0, 1_000_000) / 1_000_000;
  }

  function issueMinigamePlayToken({ discordUserId = '', sessionKey = '', gameMode = 'star_catcher' }) {
    const cleanUid = /^\d{15,22}$/.test(String(discordUserId || '')) ? String(discordUserId) : '';
    const cleanKey = cleanUid || String(sessionKey || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!cleanKey) throw new Error('ยืนยันเซสชันผู้เล่นไม่ได้');
    const normalizedMode = normalizeGameMode(gameMode);
    const nowMs = Date.now();
    // Clean expired tokens older than 1 hour
    db.prepare('DELETE FROM minigame_play_tokens WHERE started_at < ?').run(nowMs - 3600_000);
    const nonce = crypto.randomBytes(16).toString('hex');
    db.prepare(`
      INSERT INTO minigame_play_tokens (nonce, discord_user_id, session_key, game_mode, started_at, used)
      VALUES (?, ?, ?, ?, ?, 0)
    `).run(nonce, cleanUid, cleanKey, normalizedMode, nowMs);
    return { playToken: nonce, gameMode: normalizedMode, startedAt: nowMs };
  }

  function getTodayArcadeSpendThb() {
    const sinceDay = new Date(Date.now() - 86400_000).toISOString();
    const row = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) AS total
      FROM wallet_transactions
      WHERE kind = 'minigame' AND amount > 0 AND created_at >= ?
    `).get(sinceDay);
    return Math.round(Number(row?.total || 0) * 100) / 100;
  }

  function completeMinigamePlay({
    discordUserId = '',
    sessionKey = '',
    gameMode = 'star_catcher',
    score = 0,
    combo = 0,
    playToken = '',
    chosenChestIndex = 0
  }) {
    const cfg = getArcadeConfig();
    if (!cfg.enabled) {
      throw new Error('มินิเกมปิดปรับปรุงอยู่ แวะมาเล่นใหม่ทีหลังนะ');
    }

    const cleanUid = /^\d{15,22}$/.test(String(discordUserId || '')) ? String(discordUserId) : '';
    const cleanKey = cleanUid || String(sessionKey || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!cleanKey) throw new Error('ยืนยันเซสชันผู้เล่นไม่ได้');

    const normalizedMode = normalizeGameMode(gameMode);
    const isChance = CHANCE_MINIGAME_MODES.includes(normalizedMode);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // Server-authoritative cooldown check
    const latest = db.prepare(`
      SELECT created_at FROM minigame_plays
      WHERE (discord_user_id = ? AND discord_user_id != '') OR session_key = ?
      ORDER BY id DESC LIMIT 1
    `).get(cleanUid, cleanKey);
    if (latest) {
      const elapsedSec = (nowMs - Date.parse(latest.created_at)) / 1000;
      if (Number.isFinite(elapsedSec) && elapsedSec < cfg.cooldownSeconds) {
        throw new Error(`รอสักครู่ (${Math.ceil(cfg.cooldownSeconds - elapsedSec)} วิ) ก่อนเล่นรอบถัดไป`);
      }
    }

    // For chance modes, server ALWAYS draws the outcome using crypto.randomInt (ignores client score/combo!)
    let effectiveScore = 0;
    let effectiveCombo = 0;
    let spinOutcome = null;
    let chestOutcome = null;

    if (normalizedMode === 'lucky_spin') {
      spinOutcome = drawServerSpinOutcome(cryptoRandomFloat());
      effectiveScore = spinOutcome.slice.score;
      effectiveCombo = spinOutcome.slice.combo;
    } else if (normalizedMode === 'mystery_chest') {
      chestOutcome = drawServerChestOutcome(chosenChestIndex, cryptoRandomFloat);
      effectiveScore = chestOutcome.chosen.score;
      effectiveCombo = chestOutcome.chosen.combo;
    } else {
      // Skill mode: verify signed one-time play token & minimum elapsed time if provided (or reject forged instant submits)
      const cleanToken = String(playToken || '').trim().toLowerCase();
      if (!/^[a-f0-9]{32}$/.test(cleanToken)) {
        throw new Error('เซสชันรอบเล่นไม่ถูก กดเริ่มเกมใหม่หน่อย');
      }
      const tokenRow = db.prepare('SELECT * FROM minigame_play_tokens WHERE nonce = ?').get(cleanToken);
      if (!tokenRow || tokenRow.used) {
        throw new Error('รอบนี้บันทึกไปแล้ว กดเริ่มรอบใหม่หน่อย');
      }
      if (tokenRow.game_mode !== normalizedMode || tokenRow.session_key !== cleanKey) {
        throw new Error('ข้อมูลรอบเล่นไม่ตรงกับบัญชีหรือโหมดที่เลือก');
      }
      const minMs = MIN_PLAY_MS_BY_MODE[normalizedMode] || 4000;
      const elapsedMs = nowMs - Number(tokenRow.started_at || 0);
      if (elapsedMs < minMs) {
        throw new Error('จบรอบไวไป เล่นให้ครบเวลาจริงถึงจะได้รางวัล');
      }
      // Mark token used atomically
      const consumed = db.prepare('UPDATE minigame_play_tokens SET used = 1 WHERE nonce = ? AND used = 0').run(cleanToken);
      if (consumed.changes === 0) {
        throw new Error('รอบนี้ใช้ไปแล้ว');
      }
      const maxScore = MAX_SCORE_BY_MODE[normalizedMode] || 1800;
      effectiveScore = Math.max(0, Math.min(maxScore, Math.floor(Number(score) || 0)));
      effectiveCombo = Math.max(0, Math.min(200, Math.floor(Number(combo) || 0)));
    }

    const sinceDay = new Date(nowMs - 86400_000).toISOString();
    const todayPlays = db.prepare(`
      SELECT COUNT(*) AS cnt FROM minigame_plays
      WHERE ((discord_user_id = ? AND discord_user_id != '') OR session_key = ?) AND created_at >= ?
    `).get(cleanUid, cleanKey, sinceDay)?.cnt || 0;

    const reward = computeMinigameReward(effectiveScore, effectiveCombo, normalizedMode, cfg);
    const activeBan = cleanUid ? getArcadeBan(cleanUid) : null;
    const guestBlocked = cfg.requireLoginForRewards && !cleanUid;
    const userLimitReached = todayPlays >= cfg.dailyUserLimit;
    const todayBudgetSpent = getTodayArcadeSpendThb();
    const budgetExhausted = todayBudgetSpent >= cfg.dailyBudgetThb;

    let rewardCode = '';
    let walletCredited = 0;
    let walletAfter = null;
    let practiceOnly = false;
    let practiceReason = '';

    if (activeBan) {
      practiceOnly = true;
      practiceReason = `บัญชีนี้โดนระงับสิทธิ์รับรางวัลอยู่ (${activeBan.reason || 'ติดต่อแอดมิน'})`;
    } else if (guestBlocked) {
      practiceOnly = true;
      practiceReason = 'โหมดจำลอง — เล่นได้เลยแต่ไม่มีเงินจริงเข้ากระเป๋าและไม่ได้คูปองจริง เข้าสู่ระบบ Discord เพื่อรับเงินและคูปองส่วนลด';
    } else if (userLimitReached) {
      practiceOnly = true;
      practiceReason = `วันนี้รับรางวัลครบโควตา ${cfg.dailyUserLimit} รอบแล้ว (ยังเล่นเก็บอันดับได้ต่อ!)`;
    } else if (budgetExhausted) {
      practiceOnly = true;
      practiceReason = 'งบแจกเครดิตและคูปองรวมวันนี้เต็มแล้ว พรุ่งนี้กลับมาเล่นใหม่นะครับ!';
    } else {
      // Grant capped coupon (with minSpend & bounded maxDiscount!)
      if (reward.rewardType === 'coupon') {
        rewardCode = `GAME-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const expiresAt = new Date(nowMs + 7 * 86400_000).toISOString();
        const rawMaxDisc = Number(reward.maxDiscount || cfg.couponMaxDiscount || 35);
        const safeMaxDisc = Math.max(
          5,
          Math.min(isChance ? 25 : 500, Number.isFinite(rawMaxDisc) && rawMaxDisc > 0 ? rawMaxDisc : 35)
        );
        upsertCoupon({
          code: rewardCode,
          discountType: 'percent',
          discountValue: reward.rewardValue,
          minSpend: Math.max(0, Number(reward.minSpend || cfg.couponMinSpend || 0)),
          maxDiscount: safeMaxDisc,
          maxUses: 1,
          active: true,
          expiresAt
        });
        if (cleanUid) {
          saveUserCoupon(cleanUid, {
            code: rewardCode,
            label: reward.label,
            source: 'arcade',
            discountValue: reward.rewardValue
          });
        }
      }

      if (cleanUid && reward.walletCredit > 0) {
        const maxSingleCredit = isChance ? 2 : 5;
        const remainingBudget = Math.max(0, Math.round((cfg.dailyBudgetThb - todayBudgetSpent) * 100) / 100);
        const creditAmount = Math.min(maxSingleCredit, reward.walletCredit, remainingBudget);
        if (creditAmount > 0) {
          const wallet = adjustBotBalance(cleanUid, creditAmount);
          walletCredited = creditAmount;
          walletAfter = wallet.balance;
        }
      }
    }

    // บันทึกรอบเล่นไว้ทำอันดับและให้แอดมินตรวจ ถ้าบันทึกพังให้ถอนเครดิตกระเป๋าคืน
    try {
      db.prepare(`
        INSERT INTO minigame_plays (discord_user_id, session_key, game_mode, score, combo, reward_type, reward_value, reward_code, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        cleanUid,
        cleanKey,
        normalizedMode,
        effectiveScore,
        effectiveCombo,
        practiceOnly ? 'practice' : reward.rewardType,
        practiceOnly ? 0 : reward.rewardValue,
        rewardCode,
        nowIso
      );
    } catch (err) {
      if (cleanUid && walletCredited > 0) {
        try {
          adjustBotBalance(cleanUid, -walletCredited);
        } catch {
          // ถอนเครดิตคืนพังก็ข้ามไป แจ้งสาเหตุเดิมที่ทำให้รอบเล่นพัง
        }
      }
      throw err;
    }

    if (cleanUid && walletCredited > 0) {
      recordWalletTransaction({
        discordUserId: cleanUid,
        kind: 'minigame',
        amount: walletCredited,
        balanceAfter: walletAfter ?? 0,
        ref: rewardCode || `PLAY-${nowMs.toString(36).toUpperCase()}`,
        note: `รางวัลมินิเกม meovv Arcade [${normalizedMode}] (${effectiveScore} แต้ม)`
      });
    }

    return {
      ...reward,
      label: practiceOnly ? practiceReason : reward.label,
      rewardType: practiceOnly ? 'xp' : reward.rewardType,
      rewardCode,
      scoreAwarded: effectiveScore,
      walletCredit: practiceOnly ? 0 : walletCredited,
      walletCredited,
      walletAfter,
      remainingToday: practiceOnly && guestBlocked ? cfg.dailyUserLimit : Math.max(0, cfg.dailyUserLimit - (todayPlays + (practiceOnly ? 0 : 1))),
      dailyUserLimit: cfg.dailyUserLimit,
      needsDiscordLoginForWallet: !cleanUid,
      practiceOnly,
      practiceReason,
      isChanceMode: isChance,
      spinOutcome: spinOutcome ? { sliceIndex: spinOutcome.sliceIndex, label: spinOutcome.slice.label } : null,
      chestOutcome: chestOutcome ? { chosenChestIndex: chestOutcome.chosenChestIndex, chests: chestOutcome.chests } : null
    };
  }

  function getAdminArcadeOverview() {
    const cfg = getArcadeConfig();
    const sinceDay = new Date(Date.now() - 86400_000).toISOString();
    const statsRow = db.prepare(`
      SELECT
        COUNT(*) AS total_plays,
        COUNT(DISTINCT COALESCE(NULLIF(discord_user_id, ''), session_key)) AS unique_players,
        SUM(CASE WHEN reward_code LIKE 'GAME-%' THEN 1 ELSE 0 END) AS coupons_issued,
        SUM(CASE WHEN reward_type = 'practice' THEN 1 ELSE 0 END) AS practice_plays
      FROM minigame_plays
      WHERE created_at >= ?
    `).get(sinceDay);
    const totalWalletCredited = getTodayArcadeSpendThb();
    const gameCouponCount = db.prepare("SELECT COUNT(*) AS cnt FROM coupons WHERE code LIKE 'GAME-%' AND guild_id = ''").get()?.cnt || 0;
    const recentPlays = db.prepare(`
      SELECT id, discord_user_id, game_mode, score, combo, reward_type, reward_value, reward_code, created_at
      FROM minigame_plays
      ORDER BY id DESC
      LIMIT 25
    `).all().map(r => ({
      id: r.id,
      discordUserId: r.discord_user_id || '',
      playerLabel: r.discord_user_id ? `...${r.discord_user_id.slice(-4)}` : 'ผู้เล่นทั่วไป',
      gameMode: r.game_mode,
      score: Number(r.score || 0),
      combo: Number(r.combo || 0),
      rewardType: r.reward_type,
      rewardValue: Number(r.reward_value || 0),
      rewardCode: r.reward_code || '',
      createdAt: r.created_at
    }));

    return {
      config: cfg,
      todayStats: {
        totalPlays: Number(statsRow?.total_plays || 0),
        uniquePlayers: Number(statsRow?.unique_players || 0),
        couponsIssued: Number(statsRow?.coupons_issued || 0),
        practicePlays: Number(statsRow?.practice_plays || 0),
        totalWalletCredited,
        budgetRemaining: Math.max(0, Math.round((cfg.dailyBudgetThb - totalWalletCredited) * 100) / 100)
      },
      gameCouponCount: Number(gameCouponCount),
      recentPlays,
      bans: listArcadeBans()
    };
  }

  function getPlayerArcadeProfile({ discordUserId = '', sessionKey = '' } = {}) {
    const cfg = getArcadeConfig();
    const cleanUid = /^\d{15,22}$/.test(String(discordUserId || '')) ? String(discordUserId) : '';
    const cleanKey = cleanUid || String(sessionKey || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    const nowMs = Date.now();
    const sinceDay = new Date(nowMs - 86400_000).toISOString();
    const activeBan = cleanUid ? getArcadeBan(cleanUid) : null;

    let todayPlays = 0;
    let todayModesPlayed = 0;
    let todayBestSkillScore = 0;
    let totalPlays = 0;
    let bestScore = 0;
    let cooldownRemainingSec = 0;

    if (cleanKey) {
      const todayRow = db.prepare(`
        SELECT COUNT(*) AS cnt, COUNT(DISTINCT game_mode) AS modes
        FROM minigame_plays
        WHERE ((discord_user_id = ? AND discord_user_id != '') OR session_key = ?) AND created_at >= ?
      `).get(cleanUid, cleanKey, sinceDay);
      todayPlays = Number(todayRow?.cnt || 0);
      todayModesPlayed = Number(todayRow?.modes || 0);

      const skillPlaceholders = SKILL_MINIGAME_MODES.map(() => '?').join(',');
      const skillRow = db.prepare(`
        SELECT COALESCE(MAX(score), 0) AS best
        FROM minigame_plays
        WHERE ((discord_user_id = ? AND discord_user_id != '') OR session_key = ?)
          AND created_at >= ?
          AND game_mode IN (${skillPlaceholders})
      `).get(cleanUid, cleanKey, sinceDay, ...SKILL_MINIGAME_MODES);
      todayBestSkillScore = Number(skillRow?.best || 0);

      const allRow = db.prepare(`
        SELECT COUNT(*) AS total, COALESCE(MAX(score), 0) AS best
        FROM minigame_plays
        WHERE (discord_user_id = ? AND discord_user_id != '') OR session_key = ?
      `).get(cleanUid, cleanKey);
      totalPlays = Number(allRow?.total || 0);
      bestScore = Number(allRow?.best || 0);

      const latest = db.prepare(`
        SELECT created_at FROM minigame_plays
        WHERE (discord_user_id = ? AND discord_user_id != '') OR session_key = ?
        ORDER BY id DESC LIMIT 1
      `).get(cleanUid, cleanKey);
      if (latest?.created_at) {
        const elapsedSec = (nowMs - Date.parse(latest.created_at)) / 1000;
        if (Number.isFinite(elapsedSec) && elapsedSec < cfg.cooldownSeconds) {
          cooldownRemainingSec = Math.max(0, Math.ceil(cfg.cooldownSeconds - elapsedSec));
        }
      }
    }

    const checkedInToday = cleanUid ? Boolean(getUserCheckinStatus(cleanUid)?.claimedToday) : false;
    const rank = computeArcadePlayerRank(totalPlays, bestScore);
    const missions = buildArcadeDailyMissions({
      todayPlays,
      todayBestSkillScore,
      checkedInToday,
      todayModesPlayed
    });
    const remainingToday = Math.max(0, cfg.dailyUserLimit - todayPlays);

    return {
      authenticated: Boolean(cleanUid),
      todayPlays,
      remainingToday,
      dailyUserLimit: cfg.dailyUserLimit,
      cooldownSeconds: cfg.cooldownSeconds,
      cooldownRemainingSec,
      banned: Boolean(activeBan),
      banReason: activeBan?.reason || '',
      totalPlays,
      bestScore,
      rank,
      missions,
      checkedInToday
    };
  }

  function exportArcadePlaysCsv(limit = 500) {
    const safeLimit = Math.min(2000, Math.max(10, Math.floor(Number(limit) || 500)));
    const rows = db.prepare(`
      SELECT id, discord_user_id, session_key, game_mode, score, combo, reward_type, reward_value, reward_code, created_at
      FROM minigame_plays
      ORDER BY id DESC
      LIMIT ?
    `).all(safeLimit);
    return rowsToCsv(
      ['Play ID', 'Discord ID', 'Game Mode', 'Score', 'Combo', 'Reward Type', 'Reward Value', 'Coupon Code', 'Played At'],
      rows.map(r => [
        r.id,
        r.discord_user_id || 'GUEST',
        r.game_mode,
        r.score,
        r.combo,
        r.reward_type,
        r.reward_value,
        r.reward_code || '',
        r.created_at
      ])
    );
  }

  function cleanupExpiredGameCoupons() {
    const nowIso = new Date().toISOString();
    const rows = db.prepare(`
      SELECT code FROM coupons
      WHERE code LIKE 'GAME-%' AND guild_id = ''
        AND (used_count >= max_uses OR active = 0 OR (expires_at != '' AND expires_at < ?))
        AND NOT EXISTS (SELECT 1 FROM coupon_reservations cr WHERE cr.code = coupons.code AND cr.status = 'reserved')
    `).all(nowIso);
    if (!rows.length) return { deletedCount: 0 };
    const delCoupon = db.prepare('DELETE FROM coupons WHERE code = ?');
    const delSaved = db.prepare('DELETE FROM user_saved_coupons WHERE code = ?');
    let deletedCount = 0;
    for (const r of rows) {
      const info = delCoupon.run(r.code);
      if (info.changes > 0) {
        deletedCount += 1;
        delSaved.run(r.code);
      }
    }
    return { deletedCount };
  }

  function listMinigameLeaderboard(mode = '') {
    const cleanMode = String(mode || '').trim().toLowerCase();
    const filterMode = ALLOWED_MINIGAME_MODES.includes(cleanMode) ? cleanMode : '';
    const highScores = filterMode
      ? db.prepare(`
          SELECT discord_user_id, game_mode, MAX(score) AS best_score, MAX(combo) AS best_combo, COUNT(*) AS plays
          FROM minigame_plays
          WHERE score > 0 AND game_mode = ?
          GROUP BY COALESCE(NULLIF(discord_user_id, ''), session_key)
          ORDER BY best_score DESC
          LIMIT 10
        `).all(filterMode)
      : db.prepare(`
          SELECT discord_user_id, MAX(game_mode) AS game_mode, MAX(score) AS best_score, MAX(combo) AS best_combo, COUNT(*) AS plays
          FROM minigame_plays
          WHERE score > 0
          GROUP BY COALESCE(NULLIF(discord_user_id, ''), session_key)
          ORDER BY best_score DESC
          LIMIT 10
        `).all();
    return highScores.map((r, idx) => ({
      rank: idx + 1,
      discordUserId: r.discord_user_id || '',
      label: r.discord_user_id ? `สมาชิก ...${r.discord_user_id.slice(-4)}` : 'ผู้เล่นทั่วไป',
      bestScore: Number(r.best_score || 0),
      bestCombo: Number(r.best_combo || 0),
      plays: Number(r.plays || 0),
      gameMode: r.game_mode || filterMode || 'star_catcher'
    }));
  }

  /* --- Community Template Marketplace --- */
  function listCommunityTemplates(kind = '', { viewerUserId = '', viewerIsAdmin = false } = {}) {
    const cleanViewer = String(viewerUserId || '').trim();
    const rows = kind
      ? db.prepare('SELECT * FROM community_templates WHERE kind = ? ORDER BY uses_count DESC, created_at DESC LIMIT 40').all(kind)
      : db.prepare('SELECT * FROM community_templates ORDER BY uses_count DESC, created_at DESC LIMIT 40').all();
    return rows.map(r => {
      let payload = {};
      try { payload = JSON.parse(r.payload_json || '{}'); } catch {}
      const authorId = String(r.author_id || '').trim();
      const canDelete = Boolean(viewerIsAdmin || (cleanViewer && authorId && authorId === cleanViewer));
      return {
        id: r.id,
        kind: r.kind,
        title: r.title,
        description: r.description,
        authorTag: r.author_tag,
        payload,
        usesCount: Number(r.uses_count || 0),
        createdAt: r.created_at,
        canDelete
      };
    });
  }

  function publishCommunityTemplate({ kind = 'blueprint', title, description = '', authorTag = 'Community Creator', authorId = '', payload }) {
    const cleanKind = kind === 'card' ? 'card' : 'blueprint';
    const cleanTitle = String(title || '').trim().slice(0, 80);
    if (cleanTitle.length < 2) throw new Error('ตั้งชื่อเทมเพลตอย่างน้อย 2 ตัวอักษร');
    const cleanPayload = sanitizeSharedTemplate(cleanKind, payload);
    const payloadJson = JSON.stringify(cleanPayload);
    const cleanAuthorId = String(authorId || '').slice(0, 32);
    // กดแชร์ซ้ำหรือเน็ตค้างแล้วกดใหม่ ชื่อกับเนื้อหาเดิมเป๊ะคืนรายการเดิม
    // ไม่สร้างเทมเพลตซ้ำเป็นแถวให้คลังรก
    const existing = db.prepare(
      'SELECT * FROM community_templates WHERE kind = ? AND title = ? AND payload_json = ? ORDER BY created_at ASC LIMIT 1'
    ).get(cleanKind, cleanTitle, payloadJson);
    if (existing) {
      return {
        id: existing.id,
        kind: existing.kind,
        title: existing.title,
        description: existing.description,
        authorTag: existing.author_tag,
        payload: cleanPayload,
        usesCount: Number(existing.uses_count || 0),
        createdAt: existing.created_at,
        canDelete: Boolean(cleanAuthorId && existing.author_id === cleanAuthorId),
        duplicate: true
      };
    }
    const id = 'tpl_' + crypto.randomBytes(5).toString('hex');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO community_templates (id, kind, title, description, author_tag, author_id, payload_json, uses_count, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      id,
      cleanKind,
      cleanTitle,
      String(description || '').trim().slice(0, 200),
      String(authorTag || 'Community').trim().slice(0, 60),
      cleanAuthorId,
      payloadJson,
      now
    );
    return {
      id,
      kind: cleanKind,
      title: cleanTitle,
      description,
      authorTag,
      payload: cleanPayload,
      usesCount: 0,
      createdAt: now,
      canDelete: Boolean(cleanAuthorId)
    };
  }

  function deleteCommunityTemplate(id, { actorId = '', isOwner = false } = {}) {
    const cleanId = String(id || '').trim();
    if (!cleanId) return { ok: false, status: 400, error: 'รหัสเทมเพลตไม่ถูกต้อง' };
    const row = db.prepare('SELECT id, author_id, title FROM community_templates WHERE id = ?').get(cleanId);
    if (!row) return { ok: false, status: 404, error: 'ไม่พบเทมเพลตนี้' };
    const cleanActor = String(actorId || '').trim();
    const ownerId = String(row.author_id || '').trim();
    if (!isOwner && (!cleanActor || !ownerId || ownerId !== cleanActor)) {
      return { ok: false, status: 403, error: 'คุณลบได้เฉพาะเทมเพลตที่ตัวเองแชร์เท่านั้น' };
    }
    db.prepare('DELETE FROM community_templates WHERE id = ?').run(cleanId);
    return { ok: true, id: cleanId, title: row.title || '' };
  }

  function incrementTemplateUse(id) {
    const out = db.prepare('UPDATE community_templates SET uses_count = uses_count + 1 WHERE id = ?').run(String(id || ''));
    return Number(out.changes || 0) > 0;
  }

  /* --- Scheduled Embeds --- */
  function listScheduledEmbeds(guildId) {
    const clean = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(clean)) return [];
    return db.prepare('SELECT * FROM scheduled_embeds WHERE guild_id = ? ORDER BY id DESC LIMIT 30').all(clean).map(r => {
      let embeds = [];
      let buttons = [];
      try { embeds = JSON.parse(r.embeds_json || '[]'); } catch {}
      try { buttons = JSON.parse(r.buttons_json || '[]'); } catch {}
      return {
        id: r.id,
        guildId: r.guild_id,
        channelId: r.channel_id,
        title: r.title,
        embeds,
        buttons,
        intervalHours: Number(r.interval_hours || 24),
        nextRunAt: r.next_run_at,
        lastSentAt: r.last_sent_at,
        active: Boolean(r.active),
        createdBy: r.created_by,
        createdAt: r.created_at
      };
    });
  }

  function createScheduledEmbed({ guildId, channelId, title, embeds, buttons = [], intervalHours = 24, createdBy = '' }) {
    const cleanGuild = String(guildId || '').trim();
    const cleanCh = String(channelId || '').trim();
    if (!/^\d{15,22}$/.test(cleanGuild) || !/^\d{15,22}$/.test(cleanCh)) {
      throw new Error('เลือกเซิร์ฟกับห้องแชทให้ถูกหน่อย');
    }
    // กรองปุ่มตั้งแต่ตอนบันทึก: อนุญาตเฉพาะ action ที่รู้จัก
    // ปุ่มแจกยศ (selfrole) ต้องมี Role ID รูปแบบถูกต้อง ส่วนยศอันตราย
    // จะถูกตัดฝั่งบอทตอนโพสต์และบล็อกซ้ำตอนกด (roleGuard)
    const cleanButtons = (Array.isArray(buttons) ? buttons : [])
      .slice(0, 5)
      .filter(b => {
        if (!b || !String(b.label || '').trim()) return false;
        if (b.action === 'selfrole') return /^\d{15,22}$/.test(String(b.roleId || '').trim());
        if (b.action === 'verify') return !b.roleId || /^\d{15,22}$/.test(String(b.roleId).trim());
        if (b.action === 'ticket') return true;
        return /^https?:\/\//i.test(String(b.url || ''));
      })
      .map(b => ({
        label: String(b.label).trim().slice(0, 75),
        action: ['selfrole', 'verify', 'ticket'].includes(b.action) ? b.action : 'link',
        ...(b.roleId ? { roleId: String(b.roleId).trim() } : {}),
        ...(b.topic ? { topic: String(b.topic).slice(0, 40) } : {}),
        ...(b.url ? { url: String(b.url).slice(0, 500) } : {})
      }));
    const hours = Math.min(720, Math.max(1, Math.round(Number(intervalHours) || 24)));
    const now = Date.now();
    const nextRunAt = new Date(now + hours * 3600_000).toISOString();
    const info = db.prepare(`
      INSERT INTO scheduled_embeds (guild_id, channel_id, title, embeds_json, buttons_json, interval_hours, next_run_at, active, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      cleanGuild,
      cleanCh,
      String(title || embeds?.[0]?.title || 'ประกาศตั้งเวลา').slice(0, 80),
      JSON.stringify(Array.isArray(embeds) ? embeds.slice(0, 3) : []),
      JSON.stringify(cleanButtons),
      hours,
      nextRunAt,
      String(createdBy || '').slice(0, 60),
      new Date(now).toISOString()
    );
    return db.prepare('SELECT * FROM scheduled_embeds WHERE id = ?').get(info.lastInsertRowid);
  }

  function deleteScheduledEmbed(id, guildId) {
    const info = db.prepare('DELETE FROM scheduled_embeds WHERE id = ? AND guild_id = ?').run(Number(id), String(guildId || ''));
    return info.changes > 0;
  }

  function listDueScheduledEmbeds(nowIso = new Date().toISOString()) {
    return db.prepare('SELECT * FROM scheduled_embeds WHERE active = 1 AND next_run_at <= ? ORDER BY next_run_at ASC LIMIT 10').all(nowIso).map(r => {
      let embeds = [];
      let buttons = [];
      try { embeds = JSON.parse(r.embeds_json || '[]'); } catch {}
      try { buttons = JSON.parse(r.buttons_json || '[]'); } catch {}
      return {
        id: r.id,
        guildId: r.guild_id,
        channelId: r.channel_id,
        title: r.title,
        embeds,
        buttons,
        intervalHours: Number(r.interval_hours || 24)
      };
    });
  }

  function markScheduledEmbedSent(id, intervalHours) {
    const now = Date.now();
    const nextRun = new Date(now + Math.max(1, Number(intervalHours) || 24) * 3600_000).toISOString();
    db.prepare('UPDATE scheduled_embeds SET last_sent_at = ?, next_run_at = ? WHERE id = ?')
      .run(new Date(now).toISOString(), nextRun, Number(id));
  }

  /* --- Guild XP & Invite Tracker --- */
  function awardGuildMessageXp({ guildId, discordUserId, username = '', xpGain = 15, cooldownSec = 45 }) {
    const cleanGuild = String(guildId || '').trim();
    const cleanUid = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanGuild) || !/^\d{15,22}$/.test(cleanUid)) return null;
    const nowMs = Date.now();
    const cur = db.prepare('SELECT * FROM guild_xp WHERE guild_id = ? AND discord_user_id = ?').get(cleanGuild, cleanUid);
    if (cur && nowMs - Number(cur.last_xp_at || 0) < cooldownSec * 1000) {
      return { awarded: false, levelUp: false, ...levelFromXp(cur.xp) };
    }
    const prevLevel = cur ? Number(cur.level || 0) : 0;
    const nextXp = (cur ? Number(cur.xp || 0) : 0) + Math.max(1, Math.min(100, Number(xpGain) || 15));
    const stats = levelFromXp(nextXp);
    const nextMsgs = (cur ? Number(cur.messages || 0) : 0) + 1;
    db.prepare(`
      INSERT OR REPLACE INTO guild_xp (guild_id, discord_user_id, username, xp, level, messages, last_xp_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(cleanGuild, cleanUid, String(username || cur?.username || '').slice(0, 60), stats.xp, stats.level, nextMsgs, nowMs, new Date(nowMs).toISOString());
    return {
      awarded: true,
      levelUp: stats.level > prevLevel,
      ...stats,
      messages: nextMsgs
    };
  }

  function listGuildXpLeaderboard(guildId, limit = 15) {
    const cleanGuild = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanGuild)) return [];
    return db.prepare('SELECT * FROM guild_xp WHERE guild_id = ? ORDER BY xp DESC LIMIT ?').all(cleanGuild, Math.min(50, limit)).map((r, i) => ({
      rank: i + 1,
      discordUserId: r.discord_user_id,
      username: r.username || `User ${r.discord_user_id.slice(-4)}`,
      xp: Number(r.xp || 0),
      level: Number(r.level || 0),
      messages: Number(r.messages || 0)
    }));
  }

  function recordGuildInviteJoin({ guildId, memberId, inviterId, inviterTag = '', inviteCode = '' }) {
    const cleanGuild = String(guildId || '').trim();
    const cleanMem = String(memberId || '').trim();
    const cleanInv = String(inviterId || '').trim();
    if (!/^\d{15,22}$/.test(cleanGuild) || !/^\d{15,22}$/.test(cleanMem) || !/^\d{15,22}$/.test(cleanInv)) return null;
    if (cleanMem === cleanInv) return null;
    const now = new Date().toISOString();
    db.prepare('INSERT OR REPLACE INTO guild_invite_members (guild_id, member_id, inviter_id, invite_code, joined_at) VALUES (?, ?, ?, ?, ?)')
      .run(cleanGuild, cleanMem, cleanInv, String(inviteCode || '').slice(0, 32), now);
    const cur = db.prepare('SELECT * FROM guild_invites WHERE guild_id = ? AND inviter_id = ?').get(cleanGuild, cleanInv);
    const total = (cur ? Number(cur.total_joins || 0) : 0) + 1;
    const real = (cur ? Number(cur.real_joins || 0) : 0) + 1;
    const fake = cur ? Number(cur.fake_leaves || 0) : 0;
    db.prepare(`
      INSERT OR REPLACE INTO guild_invites (guild_id, inviter_id, inviter_tag, total_joins, real_joins, fake_leaves, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(cleanGuild, cleanInv, String(inviterTag || cur?.inviter_tag || '').slice(0, 60), total, real, fake, now);
    return { inviterId: cleanInv, totalJoins: total, realJoins: real, fakeLeaves: fake };
  }

  function recordGuildInviteLeave(guildId, memberId) {
    const cleanGuild = String(guildId || '').trim();
    const cleanMem = String(memberId || '').trim();
    const row = db.prepare('SELECT inviter_id FROM guild_invite_members WHERE guild_id = ? AND member_id = ?').get(cleanGuild, cleanMem);
    if (!row?.inviter_id) return;
    db.prepare('UPDATE guild_invites SET real_joins = MAX(0, real_joins - 1), fake_leaves = fake_leaves + 1, updated_at = ? WHERE guild_id = ? AND inviter_id = ?')
      .run(new Date().toISOString(), cleanGuild, row.inviter_id);
  }

  function listGuildInvites(guildId, limit = 15) {
    const cleanGuild = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanGuild)) return [];
    return db.prepare('SELECT * FROM guild_invites WHERE guild_id = ? ORDER BY real_joins DESC, total_joins DESC LIMIT ?').all(cleanGuild, limit).map((r, i) => ({
      rank: i + 1,
      inviterId: r.inviter_id,
      inviterTag: r.inviter_tag || `User ${r.inviter_id.slice(-4)}`,
      totalJoins: Number(r.total_joins || 0),
      realJoins: Number(r.real_joins || 0),
      fakeLeaves: Number(r.fake_leaves || 0)
    }));
  }

  /* --- Guild Analytics & Backup Restore --- */
  function getGuildAnalytics(guildId) {
    const cleanGuild = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanGuild)) return null;
    const orders = db.prepare('SELECT * FROM web_orders WHERE guild_id = ? ORDER BY created_at DESC LIMIT 300').all(cleanGuild);
    let revenue = 0;
    let paidOrders = 0;
    let testTotalOrders = 0;
    let testPaidOrders = 0;
    let testRevenue = 0;
    const roleCounts = new Map();
    for (const o of orders) {
      if (isTestOrderLike(o)) {
        testTotalOrders += 1;
        if ((o.status === 'paid' || o.status === 'delivered') && !o.refunded_at) {
          testPaidOrders += 1;
          testRevenue += Number(o.paid_amount) || Number(o.price) || 0;
        }
        continue;
      }
      if ((o.status === 'paid' || o.status === 'delivered') && !o.refunded_at) {
        const amt = Number(o.paid_amount) || Number(o.price) || 0;
        revenue += amt;
        paidOrders += 1;
        const k = o.title || 'ยศ VIP';
        const prev = roleCounts.get(k) || { title: k, count: 0, revenue: 0 };
        prev.count += 1;
        prev.revenue = Math.round((prev.revenue + amt) * 100) / 100;
        roleCounts.set(k, prev);
      }
    }
    // ใบกดซื้อยศใน Discord ด้วยกระเป๋าเซิร์ฟเป็นยอดขายจริงของเซิร์ฟนี้
    // เดิมสถิติอ่านแค่ใบหน้าร้าน รายได้เลยเป็นศูนย์ทั้งที่ขายไปแล้วใน Discord
    // นับเฉพาะใบมอบยศแล้ว ใบค้างกับใบคืนเงินแยกยอดไว้ใน walletOrders
    // ใบจำลองไม่เดินมาทางกระเป๋าเซิร์ฟ จึงไม่ปนยอดจริง
    const walletSummary = summarizeWalletRoleOrdersFromDb(db, cleanGuild);
    revenue += walletSummary.revenue;
    paidOrders += walletSummary.paidOrders;
    const openTickets = db.prepare("SELECT COUNT(*) AS cnt FROM discord_tickets WHERE guild_id = ? AND status = 'open'").get(cleanGuild)?.cnt || 0;
    const closedTickets = db.prepare("SELECT COUNT(*) AS cnt FROM discord_tickets WHERE guild_id = ? AND status = 'closed'").get(cleanGuild)?.cnt || 0;
    const activeGrants = db.prepare("SELECT COUNT(*) AS cnt FROM guild_role_grants WHERE guild_id = ? AND revoked_at = ''").get(cleanGuild)?.cnt || 0;
    return {
      guildId: cleanGuild,
      totalOrders: orders.length - testTotalOrders + walletSummary.totalOrders,
      paidOrders,
      revenue: Math.round(revenue * 100) / 100,
      walletOrders: walletSummary,
      testOrders: {
        totalOrders: testTotalOrders,
        paidOrders: testPaidOrders,
        revenue: Math.round(testRevenue * 100) / 100
      },
      openTickets: Number(openTickets),
      closedTickets: Number(closedTickets),
      activeGrants: Number(activeGrants),
      topRoles: [...roleCounts.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5)
    };
  }

  function previewOrRestoreBackup(snapshot, apply = false) {
    if (!snapshot || typeof snapshot !== 'object') {
      throw new Error('ไฟล์สำรองไม่ถูกต้อง');
    }
    const stockProducts = Array.isArray(snapshot.stockProducts) ? snapshot.stockProducts : [];
    const coupons = Array.isArray(snapshot.coupons) ? snapshot.coupons : [];
    const guildSettings = Array.isArray(snapshot.guildSettings) ? snapshot.guildSettings : [];
    const summary = {
      stockCount: stockProducts.length,
      couponCount: coupons.length,
      guildSettingsCount: guildSettings.length,
      existingStockCount: listAdminStock().length,
      existingCouponCount: listCoupons().length
    };
    if (!apply) {
      return { applied: false, summary };
    }
    let restoredStock = 0;
    let restoredCoupons = 0;
    let restoredGuilds = 0;
    // ไฟล์สำรองไม่มีตัวคีย์สต็อก กู้ทับเครื่องเดิมต้องเก็บคีย์ปัจจุบันไว้
    // ไม่งั้นกดกู้คืนหรือเลิกทำทีเดียวคีย์ทั้งร้านหาย เครื่องใหม่จะได้
    // สินค้าเปล่าไว้เติมคีย์เองตามจำนวนที่สรุปไฟล์บอก
    const existingStock = new Map(listAdminStock().map(p => [String(p.id), p]));
    for (const prod of stockProducts.slice(0, 100)) {
      try {
        const existing = existingStock.get(String(prod?.id || ''));
        const incomingItems = Array.isArray(prod?.items)
          ? prod.items.filter(item => String(item || '').trim())
          : [];
        upsertStockProduct({
          ...prod,
          items: incomingItems.length ? incomingItems : (existing?.items || [])
        });
        restoredStock++;
      } catch {}
    }
    for (const cp of coupons.slice(0, 100)) {
      try {
        upsertCoupon(cp);
        restoredCoupons++;
      } catch {}
    }
    for (const gs of guildSettings.slice(0, 100)) {
      try {
        if (gs?.guildId) {
          saveGuildSettings(gs.guildId, gs);
          restoredGuilds++;
        }
      } catch {}
    }
    return {
      applied: true,
      summary: { ...summary, restoredStock, restoredCoupons, restoredGuilds }
    };
  }

  /* --- Daily Check-in & Streak Bonus --- */
  function getUserCheckinStatus(discordUserId) {
    const econ = getEconomyConfig();
    const schedule = econ.checkinSchedule;
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
      return {
        authenticated: false,
        enabled: econ.checkinEnabled,
        streak: 0,
        totalCheckins: 0,
        lastCheckinDate: '',
        claimedToday: false,
        nextReward: econ.checkinEnabled ? schedule[0] : 0,
        nextCycleDay: 1,
        schedule
      };
    }
    const row = db.prepare('SELECT * FROM user_checkins WHERE discord_user_id = ?').get(cleanId);
    const todayKey = getBangkokDateKey();
    const prevDate = row?.last_checkin_date || '';
    const prevStreak = Number(row?.streak || 0);
    const totalCheckins = Number(row?.total_checkins || 0);
    const preview = computeCheckinReward(prevDate, prevStreak, todayKey, schedule);
    const claimedToday = Boolean(prevDate && prevDate === todayKey);
    return {
      authenticated: true,
      enabled: econ.checkinEnabled,
      streak: prevStreak,
      totalCheckins,
      lastCheckinDate: prevDate,
      claimedToday,
      nextReward: claimedToday || !econ.checkinEnabled ? 0 : preview.rewardAmount,
      nextCycleDay: claimedToday ? ((Math.max(1, prevStreak) - 1) % 7) + 1 : preview.cycleDay,
      schedule
    };
  }

  function claimDailyCheckin(discordUserId) {
    const econ = getEconomyConfig();
    if (!econ.checkinEnabled) {
      throw new Error('เช็กอินรายวันปิดปรับปรุงอยู่');
    }
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
      throw new Error('ล็อกอิน Discord ก่อนกดเช็กอินรายวัน');
    }
    const row = db.prepare('SELECT * FROM user_checkins WHERE discord_user_id = ?').get(cleanId);
    const todayKey = getBangkokDateKey();
    const res = computeCheckinReward(row?.last_checkin_date || '', Number(row?.streak || 0), todayKey, econ.checkinSchedule);
    if (!res.ok) {
      throw new Error(res.error || 'วันนี้คุณเช็กอินไปแล้ว');
    }
    const now = new Date().toISOString();
    const nextTotal = Number(row?.total_checkins || 0) + 1;
    db.prepare(`
      INSERT OR REPLACE INTO user_checkins (discord_user_id, streak, total_checkins, last_checkin_date, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(cleanId, res.streak, nextTotal, todayKey, now);

    const wallet = adjustBotBalance(cleanId, res.rewardAmount);
    recordWalletTransaction({
      discordUserId: cleanId,
      kind: 'checkin',
      amount: res.rewardAmount,
      balanceAfter: wallet.balance,
      ref: `CHK-${todayKey}`,
      note: `โบนัสเช็กอินรายวัน (ต่อเนื่องวันที่ ${res.streak})`
    });

    return {
      ...getUserCheckinStatus(cleanId),
      rewardAmount: res.rewardAmount,
      isMilestoneDay7: Boolean(res.isMilestoneDay7),
      balance: wallet.balance
    };
  }

  /* --- Sitewide Announcement & Maintenance Config --- */
  // คูปองต้อนรับที่แบนเนอร์หน้าแรกโฆษณา: ลด 15% ตามตัวโค้ด WELCOME15
  // สร้างให้ครั้งเดียวเมื่อร้านโฆษณาโค้ดนี้อยู่แต่ยังไม่มีคูปองจริง ลูกค้าจะได้ใช้ได้ตามที่เห็น
  // เงื่อนไขตรงโฆษณา: ลด 15% ไม่มีขั้นต่ำ ไม่จำกัดส่วนลดสูงสุด จำกัดรวม 1,000 สิทธิ์
  // (เผาสิทธิ์ตอนจ่ายสำเร็จเท่านั้นเหมือนคูปองอื่น) แอดมินลบ/ปิดทีหลังจะไม่ถูกสร้างกลับเอง
  const WELCOME15_CODE = 'WELCOME15';
  const WELCOME15_SEED_KEY = 'welcome15_seeded_v1';

  function readRawSiteConfig() {
    const row = db.prepare("SELECT value_json FROM site_settings WHERE key = 'storefront'").get();
    let parsed = {};
    if (row?.value_json) {
      try { parsed = JSON.parse(row.value_json); } catch {}
    }
    return {
      announcement: String(parsed.announcement || '').trim(),
      announcementUrl: String(parsed.announcementUrl || '').trim(),
      promoCouponCode: String(parsed.promoCouponCode || '').trim().toUpperCase(),
      maintenanceMode: Boolean(parsed.maintenanceMode),
      maintenanceMessage: String(parsed.maintenanceMessage || 'ร้านปิดปรับปรุงอยู่แป๊บหนึ่ง เช็กออเดอร์เดิมได้เหมือนเดิม'),
      showDecos: Boolean(parsed.showDecos),
      eventActive: Boolean(parsed.eventActive),
      eventTitle: String(parsed.eventTitle || '').trim(),
      eventEndsAt: String(parsed.eventEndsAt || '').trim(),
      eventCouponCode: String(parsed.eventCouponCode || '').trim().toUpperCase()
    };
  }

  function mainShopCoupon(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) return null;
    try {
      return listCoupons().find(c => c.code === clean && !c.guildId) || null;
    } catch {
      return null;
    }
  }

  // คูปองที่โฆษณาต้องใช้ได้จริงตอนนี้: เปิดอยู่ ไม่หมดอายุ สิทธิ์ยังเหลือ (รวมที่จองค้าง)
  function advertisedCouponUsable(code, nowMs = Date.now()) {
    const coupon = mainShopCoupon(code);
    if (!coupon || !coupon.active) return null;
    if (coupon.expiresAt && Date.parse(coupon.expiresAt) < nowMs) return null;
    if (Number(coupon.usedCount || 0) + Number(coupon.reservedCount || 0) >= Number(coupon.maxUses || 0)) return null;
    return coupon;
  }

  function configAdvertisesWelcome15(config) {
    if (config.promoCouponCode === WELCOME15_CODE) return true;
    if (config.eventActive && config.eventCouponCode === WELCOME15_CODE) return true;
    return /\bWELCOME15\b/i.test(`${config.announcement} ${config.eventTitle}`);
  }

  function ensureAdvertisedWelcomeCoupon(config) {
    if (!configAdvertisesWelcome15(config)) return;
    try {
      const seeded = db.prepare('SELECT key FROM site_settings WHERE key = ?').get(WELCOME15_SEED_KEY);
      if (seeded) return;
      if (!mainShopCoupon(WELCOME15_CODE)) {
        upsertCoupon({
          code: WELCOME15_CODE,
          discountType: 'percent',
          discountValue: 15,
          minSpend: 0,
          maxDiscount: 0,
          maxUses: 1000,
          active: true,
          public: true
        });
      }
      // มีคูปองของร้านอยู่แล้วก็จดไว้ว่าเคยตรวจ จะได้ไม่ทับเงื่อนไขที่แอดมินตั้งเอง
      db.prepare('INSERT OR REPLACE INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)')
        .run(WELCOME15_SEED_KEY, JSON.stringify({ seededAt: new Date().toISOString() }), new Date().toISOString());
    } catch {}
  }

  function publicCouponTerms(coupon) {
    if (!coupon) return null;
    return {
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: Number(coupon.discountValue || 0),
      minSpend: Number(coupon.minSpend || 0),
      maxDiscount: Number(coupon.maxDiscount || 0),
      expiresAt: coupon.expiresAt || ''
    };
  }

  // ฝั่งแอดมินเห็นค่าที่ตั้งไว้ตามจริง ฝั่งสาธารณะเห็นเฉพาะโค้ดที่ใช้ได้จริงตอนนี้
  // โค้ดหมดสิทธิ์/ถูกลบ/ปิดอยู่ ปุ่มเก็บโค้ดบนแบนเนอร์ต้องหายเอง ไม่โฆษณาเกินจริง
  function getSiteConfig(options = {}) {
    const config = readRawSiteConfig();
    ensureAdvertisedWelcomeCoupon(config);
    if (!options?.public) return config;
    const promoCoupon = advertisedCouponUsable(config.promoCouponCode);
    const eventCoupon = config.eventActive ? advertisedCouponUsable(config.eventCouponCode) : null;
    const welcomeUsable = advertisedCouponUsable(WELCOME15_CODE);
    return {
      ...config,
      // ข้อความประกาศที่อ้าง WELCOME15 แต่โค้ดใช้ไม่ได้แล้ว ต้องไม่โชว์ต่อ
      announcement: /\bWELCOME15\b/i.test(config.announcement) && !welcomeUsable ? '' : config.announcement,
      eventTitle: /\bWELCOME15\b/i.test(config.eventTitle) && !welcomeUsable ? '' : config.eventTitle,
      promoCouponCode: promoCoupon ? config.promoCouponCode : '',
      promoCoupon: publicCouponTerms(promoCoupon),
      eventCouponCode: eventCoupon ? config.eventCouponCode : '',
      eventCoupon: publicCouponTerms(eventCoupon)
    };
  }

  function saveSiteConfig(patch = {}) {
    const prev = readRawSiteConfig();
    const rawUrl = patch.announcementUrl !== undefined ? String(patch.announcementUrl || '').trim() : prev.announcementUrl;
    const safeUrl = !rawUrl || /^https?:\/\/.+/.test(rawUrl) || rawUrl.startsWith('/') ? rawUrl.slice(0, 200) : prev.announcementUrl;
    const rawEventEnd = patch.eventEndsAt !== undefined ? String(patch.eventEndsAt || '').trim() : prev.eventEndsAt;
    const safeEventEnd = rawEventEnd && Number.isFinite(Date.parse(rawEventEnd)) ? new Date(Date.parse(rawEventEnd)).toISOString() : '';
    const next = {
      announcement: patch.announcement !== undefined ? String(patch.announcement || '').trim().slice(0, 180) : prev.announcement,
      announcementUrl: safeUrl,
      promoCouponCode: patch.promoCouponCode !== undefined
        ? String(patch.promoCouponCode || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24)
        : prev.promoCouponCode,
      maintenanceMode: patch.maintenanceMode !== undefined ? Boolean(patch.maintenanceMode) : prev.maintenanceMode,
      maintenanceMessage: patch.maintenanceMessage !== undefined
        ? String(patch.maintenanceMessage || '').trim().slice(0, 240)
        : prev.maintenanceMessage,
      showDecos: patch.showDecos !== undefined ? Boolean(patch.showDecos) : prev.showDecos,
      eventActive: patch.eventActive !== undefined ? Boolean(patch.eventActive) : prev.eventActive,
      eventTitle: patch.eventTitle !== undefined ? String(patch.eventTitle || '').trim().slice(0, 120) : prev.eventTitle,
      eventEndsAt: safeEventEnd,
      eventCouponCode: patch.eventCouponCode !== undefined
        ? String(patch.eventCouponCode || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24)
        : prev.eventCouponCode
    };
    // ตั้งโค้ดโฆษณาใหม่ต้องมีคูปองจริงรองรับก่อน (WELCOME15 ระบบสร้างให้ตามโฆษณา 15%)
    // กันแบนเนอร์โชว์โค้ดที่ใช้ไม่ได้ตั้งแต่ต้น ค่าเดิมที่หมดสิทธิ์ทีหลังหน้าเว็บสาธารณะซ่อนให้เอง
    ensureAdvertisedWelcomeCoupon(next);
    for (const [field, label] of [['promoCouponCode', 'โค้ดโปรโมชั่นหน้าร้าน'], ['eventCouponCode', 'โค้ดคูปองอีเวนต์']]) {
      const code = next[field];
      if (code && code !== prev[field] && !mainShopCoupon(code)) {
        throw new Error(`${label} ${code} ยังไม่มีคูปองจริงในร้าน สร้างคูปองโค้ดนี้ก่อน แล้วค่อยเอาไปโฆษณาบนแบนเนอร์`);
      }
    }
    db.prepare(`
      INSERT OR REPLACE INTO site_settings (key, value_json, updated_at) VALUES ('storefront', ?, ?)
    `).run(JSON.stringify(next), new Date().toISOString());
    return next;
  }

  /* --- User Active VIP Roles Across Guilds --- */
  function listUserRoleGrants(discordUserId) {
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return [];
    const nowMs = Date.now();
    return db.prepare(`
      SELECT * FROM guild_role_grants
      WHERE discord_user_id = ? AND revoked_at = ''
      ORDER BY created_at DESC LIMIT 30
    `).all(cleanId).map(r => {
      const expMs = r.expires_at ? Date.parse(r.expires_at) : NaN;
      const daysLeft = Number.isFinite(expMs) ? Math.max(0, Math.ceil((expMs - nowMs) / 86400_000)) : null;
      return {
        id: r.id,
        guildId: r.guild_id,
        discordUserId: r.discord_user_id,
        roleId: r.role_id,
        roleTitle: r.role_title,
        orderRef: r.order_ref,
        durationDays: Number(r.duration_days || 0),
        expiresAt: r.expires_at,
        daysLeft,
        revokedAt: r.revoked_at,
        createdAt: r.created_at
      };
    });
  }

  /* --- Back-in-Stock Restock Alerts --- */
  function listUserRestockAlerts(discordUserId) {
    const cleanId = String(discordUserId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return [];
    return db.prepare("SELECT product_id FROM restock_alerts WHERE discord_user_id = ? AND notified_at = ''")
      .all(cleanId)
      .map(r => r.product_id);
  }

  function getRestockAlertCounts() {
    const rows = db.prepare("SELECT product_id, COUNT(*) AS cnt FROM restock_alerts WHERE notified_at = '' GROUP BY product_id").all();
    const map = {};
    for (const r of rows) {
      map[r.product_id] = Number(r.cnt || 0);
    }
    return map;
  }

  function toggleRestockAlert(productId, discordUserId) {
    const cleanUid = String(discordUserId || '').trim();
    const cleanPid = String(productId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (!/^\d{15,22}$/.test(cleanUid)) throw new Error('ล็อกอิน Discord ก่อนเปิดแจ้งเตือนสต็อก');
    if (!cleanPid) throw new Error('ไม่พบรหัสสินค้า');

    const existing = db.prepare("SELECT id FROM restock_alerts WHERE product_id = ? AND discord_user_id = ? AND notified_at = ''").get(cleanPid, cleanUid);
    if (existing) {
      db.prepare('DELETE FROM restock_alerts WHERE id = ?').run(existing.id);
      return { subscribed: false, productId: cleanPid };
    }
    db.prepare(`
      INSERT OR REPLACE INTO restock_alerts (product_id, discord_user_id, created_at, notified_at)
      VALUES (?, ?, ?, '')
    `).run(cleanPid, cleanUid, new Date().toISOString());
    return { subscribed: true, productId: cleanPid };
  }

  function consumeRestockSubscribers(productId) {
    const cleanPid = String(productId || '').trim();
    if (!cleanPid) return [];
    const rows = db.prepare("SELECT id, discord_user_id FROM restock_alerts WHERE product_id = ? AND notified_at = ''").all(cleanPid);
    if (!rows.length) return [];
    const now = new Date().toISOString();
    db.prepare("UPDATE restock_alerts SET notified_at = ? WHERE product_id = ? AND notified_at = ''").run(now, cleanPid);
    return rows.map(r => r.discord_user_id);
  }

  /* --- Guild Custom Auto-Replies --- */
  function mapAutoReplyRow(r) {
    return {
      id: r.id,
      guildId: r.guild_id,
      triggerText: r.trigger_text,
      matchMode: r.match_mode === 'contains' ? 'contains' : 'exact',
      responseText: r.response_text,
      useEmbed: Boolean(r.use_embed),
      createdAt: r.created_at
    };
  }

  function listGuildAutoReplies(guildId) {
    const cleanGuild = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanGuild)) return [];
    return db.prepare('SELECT * FROM guild_auto_replies WHERE guild_id = ? ORDER BY id DESC LIMIT 40')
      .all(cleanGuild)
      .map(mapAutoReplyRow);
  }

  function createGuildAutoReply(guildId, input = {}) {
    const cleanGuild = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanGuild)) throw new Error('รหัสเซิร์ฟเวอร์ไม่ถูกต้อง');
    const triggerText = String(input.triggerText || '').trim().slice(0, 60);
    const responseText = String(input.responseText || '').trim().slice(0, 1200);
    if (!triggerText || !responseText) {
      throw new Error('ใส่คำสั่ง/คีย์เวิร์ด กับข้อความตอบกลับหน่อย');
    }
    const existingCount = db.prepare('SELECT COUNT(*) AS cnt FROM guild_auto_replies WHERE guild_id = ?').get(cleanGuild)?.cnt || 0;
    if (existingCount >= 30) throw new Error('ตั้งค่าคำสั่งตอบกลับอัตโนมัติได้สูงสุด 30 รายการต่อเซิร์ฟเวอร์');
    const matchMode = input.matchMode === 'contains' ? 'contains' : 'exact';
    const useEmbed = input.useEmbed ? 1 : 0;
    const now = new Date().toISOString();
    const info = db.prepare(`
      INSERT INTO guild_auto_replies (guild_id, trigger_text, match_mode, response_text, use_embed, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(cleanGuild, triggerText, matchMode, responseText, useEmbed, now);
    if (typeof syncGuildSettingsMirror === 'function') syncGuildSettingsMirror();
    return mapAutoReplyRow(db.prepare('SELECT * FROM guild_auto_replies WHERE id = ?').get(info.lastInsertRowid));
  }

  function deleteGuildAutoReply(guildId, id) {
    const cleanGuild = String(guildId || '').trim();
    const info = db.prepare('DELETE FROM guild_auto_replies WHERE id = ? AND guild_id = ?').run(Number(id), cleanGuild);
    if (info.changes > 0 && typeof syncGuildSettingsMirror === 'function') syncGuildSettingsMirror();
    return info.changes > 0;
  }

  return {
    recordAuditLog,
    listAuditLogs,
    getStaffRecord,
    listStaffMembers,
    upsertStaffMember,
    deleteStaffMember,
    refundOrderToWallet,
    getOrCreateReferralProfile,
    resolveReferrerByCode,
    applyReferralPayoutIfEligible,
    getAffiliateReport,
    listWarrantyClaims,
    submitWarrantyClaim,
    resolveWarrantyClaim,
    getArcadeConfig,
    saveArcadeConfig,
    getEconomyConfig,
    saveEconomyConfig,
    getSeasonConfig,
    saveSeasonConfig,
    getWeeklyArcadeSeason,
    getArcadeBan,
    listArcadeBans,
    upsertArcadeBan,
    removeArcadeBan,
    deleteArcadePlay,
    restoreArcadePlay,
    reopenRejectedWarrantyClaim,
    getPlayerArcadeProfile,
    exportArcadePlaysCsv,
    issueMinigamePlayToken,
    completeMinigamePlay,
    getAdminArcadeOverview,
    cleanupExpiredGameCoupons,
    listMinigameLeaderboard,
    listUserSavedCoupons,
    saveUserCoupon,
    removeUserSavedCoupon,
    cleanupUserDeadCoupons,
    enrichCouponCodesStatus,
    listCommunityTemplates,
    publishCommunityTemplate,
    deleteCommunityTemplate,
    incrementTemplateUse,
    listScheduledEmbeds,
    createScheduledEmbed,
    deleteScheduledEmbed,
    listDueScheduledEmbeds,
    markScheduledEmbedSent,
    awardGuildMessageXp,
    listGuildXpLeaderboard,
    recordGuildInviteJoin,
    recordGuildInviteLeave,
    listGuildInvites,
    getGuildAnalytics,
    previewOrRestoreBackup,
    getUserCheckinStatus,
    claimDailyCheckin,
    getSiteConfig,
    saveSiteConfig,
    listUserRoleGrants,
    listUserRestockAlerts,
    getRestockAlertCounts,
    toggleRestockAlert,
    consumeRestockSubscribers,
    listGuildAutoReplies,
    createGuildAutoReply,
    deleteGuildAutoReply
  };
}
