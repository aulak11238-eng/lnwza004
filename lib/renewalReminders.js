// renewalReminders.js — เตือนก่อนแพ็กสมาชิกหมดอายุ และก่อนใบค้างจ่ายหมดเวลา
//
// เดิมมีเตือนเฉพาะยศมีกำหนดเวลา (guild_role_grants) แพ็ก Pro/Studio กับ
// ใบรอจ่าย 24 ชั่วโมงไม่มีใครทัก ลูกค้าลืมแล้วสิทธิ์ขาดช่วงหรือใบถูกยกเลิกเงียบ ๆ
// ไฟล์นี้เลือกว่าใครถึงรอบเตือน สร้างข้อความ+ปุ่ม และกันเตือนซ้ำด้วยตารางจอง
// การส่ง DM จริงเป็นหน้าที่ผู้เรียก (server.js -> botManager) ไฟล์นี้ไม่แตะ Discord
//
// กติกา:
// - แพ็ก: เตือนที่เหลือ 7 / 3 / 1 วัน รอบละครั้งต่อวันหมดอายุชุดนั้น
//   ต่ออายุแล้ววันหมดอายุขยับ รอบเตือนชุดใหม่เดินเอง ไม่ทักซ้ำของรอบเก่า
// - มีแพ็กเข้าคิวรอเริ่มต่อจากใบนี้อยู่แล้ว (สิทธิ์ไม่ขาดช่วง) ไม่ต้องทัก
// - ใบค้างจ่าย: เตือนก่อนเส้นตาย 12 ชั่วโมง และ 2 ชั่วโมง เฉพาะใบจริง
//   ที่ยังจ่ายต่อใบเดิมได้ ใบจำลอง/จ่ายบางส่วน/ส่งสลิปแล้วไม่มีเส้นตายนี้ ไม่ทัก
// - จองก่อนส่ง (claim) ส่งไม่สำเร็จปล่อยจอง รอบถัดไปทักแทนได้ ไม่หายเงียบ

import orderRefPkg from './orderRef.cjs';
import { getPlan } from './plans.js';
import { isSimulatedOrder } from './simulatedOrder.js';

const { isPayableOrder, orderDueAmount, orderPayPath, paymentDeadlineAt } = orderRefPkg;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const DISCORD_ID_RE = /^\d{15,22}$/;

export const PLAN_REMINDER_DAYS = Object.freeze([7, 3, 1]);
export const UNPAID_REMINDER_HOURS = Object.freeze([12, 2]);

const thWhen = ms => new Date(ms).toLocaleString('th-TH', {
  timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short'
});

function remainingTextTh(ms) {
  if (ms >= DAY_MS) return `อีก ${Math.max(1, Math.ceil(ms / DAY_MS))} วัน`;
  const hours = Math.max(1, Math.ceil(ms / HOUR_MS));
  return `อีก ${hours} ชั่วโมง`;
}

/** ลิงก์ต่ออายุปุ่มเดียว: หน้าร้านหยิบแพ็กเดิมเข้าหน้าจ่ายและเลือกเซิร์ฟเดิมให้ */
export function planRenewPath(plan, guildId) {
  const productId = String(plan?.productId || '').trim();
  const gid = String(guildId || '').trim();
  if (!productId) return '/store';
  const q = new URLSearchParams({ renew: productId });
  if (DISCORD_ID_RE.test(gid)) q.set('guild', gid);
  return `/store?${q.toString()}`;
}

/**
 * เลือกรอบเตือนแพ็กจากรายการสมาชิกทั้งหมดของผู้ใช้+เซิร์ฟชุดเดียวกัน
 * subs: [{ id, discordUserId, guildId, planId, status, startsAtMs, expiresAtMs }]
 * คืนรายการที่ถึงรอบเตือนตอนนี้ (ยังไม่เช็กกันซ้ำ ชั้นจองเป็นคนตัดสิน)
 */
export function duePlanReminders(subs, nowMs = Date.now()) {
  const list = (Array.isArray(subs) ? subs : []).filter(s =>
    s && s.status === 'active' && DISCORD_ID_RE.test(String(s.discordUserId || ''))
    && Number.isFinite(Number(s.expiresAtMs)) && Number(s.expiresAtMs) > nowMs
    && Number(s.startsAtMs || 0) <= nowMs);
  const out = [];
  for (const sub of list) {
    const plan = getPlan(sub.planId);
    if (!plan || !plan.productId) continue;
    // มีแพ็กใบอื่นเริ่มก่อนหรือพอดีวันหมดของใบนี้และยาวกว่า = ต่อไว้แล้ว ไม่ทัก
    const covered = (Array.isArray(subs) ? subs : []).some(other =>
      other && other !== sub && other.status === 'active'
      && String(other.discordUserId) === String(sub.discordUserId)
      && String(other.guildId) === String(sub.guildId)
      && Number(other.startsAtMs) <= Number(sub.expiresAtMs)
      && Number(other.expiresAtMs) > Number(sub.expiresAtMs));
    if (covered) continue;
    const leftMs = Number(sub.expiresAtMs) - nowMs;
    // รอบที่ใกล้ที่สุดที่ถึงแล้ว: เหลือ 2 วัน = รอบ 3 วัน ไม่ยิงรอบ 7 ซ้ำตามหลัง
    const bucket = [...PLAN_REMINDER_DAYS].sort((a, b) => a - b)
      .find(days => leftMs <= days * DAY_MS);
    if (!bucket) continue;
    out.push({
      kind: 'plan',
      dedupeKey: `plan:${sub.id}:${sub.expiresAtMs}:${bucket}d`,
      discordUserId: String(sub.discordUserId),
      guildId: String(sub.guildId || ''),
      planId: plan.id,
      expiresAtMs: Number(sub.expiresAtMs),
      bucketDays: bucket,
      titleTh: `⏳ ${plan.nameTh} ใกล้หมดอายุ`,
      bodyTh: `${plan.nameTh} ของเซิร์ฟนี้หมดอายุ ${thWhen(Number(sub.expiresAtMs))} เวลาไทย (${remainingTextTh(leftMs)})\nกดปุ่มด้านล่างต่ออายุได้เลย สิทธิ์นับต่อจากวันหมดเดิม ไม่ขาดช่วงและไม่เสียวันที่เหลือ`,
      actionLabelTh: `ต่ออายุ ${plan.name} เลย`,
      actionPath: planRenewPath(plan, sub.guildId)
    });
  }
  return out;
}

/**
 * เลือกรอบเตือนใบค้างจ่ายจากออเดอร์รูปแบบ getOrderRaw
 * เฉพาะใบจริงที่จ่ายต่อใบเดิมได้และมีเส้นตายอัตโนมัติ
 */
export function dueUnpaidReminders(orders, nowMs = Date.now()) {
  const out = [];
  for (const order of Array.isArray(orders) ? orders : []) {
    if (!order || isSimulatedOrder(order) || !isPayableOrder(order)) continue;
    const uid = String(order.discordUserId || '').trim();
    if (!DISCORD_ID_RE.test(uid)) continue;
    const deadline = paymentDeadlineAt(order);
    const deadlineMs = Date.parse(deadline || '');
    if (!Number.isFinite(deadlineMs) || deadlineMs <= nowMs) continue;
    const leftMs = deadlineMs - nowMs;
    const bucket = [...UNPAID_REMINDER_HOURS].sort((a, b) => a - b)
      .find(hours => leftMs <= hours * HOUR_MS);
    if (!bucket) continue;
    const due = orderDueAmount(order);
    out.push({
      kind: 'unpaid_order',
      dedupeKey: `unpaid:${String(order.ref).toUpperCase()}:${deadlineMs}:${bucket}h`,
      discordUserId: uid,
      guildId: String(order.guildId || ''),
      orderRef: String(order.ref).toUpperCase(),
      expiresAtMs: deadlineMs,
      bucketHours: bucket,
      titleTh: '🧾 ออเดอร์นี้ยังรอจ่ายอยู่',
      bodyTh: `**${String(order.title || 'สินค้าในร้าน').slice(0, 120)}** ยอดค้าง ฿${due.toLocaleString('th-TH')}\nจ่ายต่อใบเดิมก่อน ${thWhen(deadlineMs)} เวลาไทย (${remainingTextTh(leftMs)}) หมดเวลาแล้วใบนี้จะถูกยกเลิกและคืนสต็อก/คูปองที่จองไว้ ต้องสั่งซื้อใหม่`,
      actionLabelTh: 'จ่ายต่อใบนี้',
      actionPath: orderPayPath(order.ref)
    });
  }
  return out;
}

export function createRenewalReminders(db) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createRenewalReminders ต้องได้รับ db (node:sqlite)');
  db.exec(`
    CREATE TABLE IF NOT EXISTS renewal_reminder_log (
      dedupe_key TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      discord_user_id TEXT NOT NULL DEFAULT '',
      claimed_at TEXT NOT NULL,
      sent_at TEXT NOT NULL DEFAULT ''
    );
  `);

  // จองรอบเตือนก่อนส่ง สองรอบกวาดชนกันก็ทักครั้งเดียว
  function claim(reminder, nowMs = Date.now()) {
    const info = db.prepare(
      `INSERT OR IGNORE INTO renewal_reminder_log (dedupe_key, kind, discord_user_id, claimed_at)
       VALUES (?, ?, ?, ?)`
    ).run(reminder.dedupeKey, reminder.kind, reminder.discordUserId, new Date(nowMs).toISOString());
    return info.changes > 0;
  }

  function markSent(reminder, nowMs = Date.now()) {
    db.prepare('UPDATE renewal_reminder_log SET sent_at = ? WHERE dedupe_key = ?')
      .run(new Date(nowMs).toISOString(), reminder.dedupeKey);
  }

  // ส่งไม่สำเร็จ (บอทออฟไลน์/DM ปิด) ปล่อยจองให้รอบถัดไปลองใหม่
  function release(reminder) {
    db.prepare('DELETE FROM renewal_reminder_log WHERE dedupe_key = ? AND sent_at = ?')
      .run(reminder.dedupeKey, '');
  }

  /** แพ็กที่ใกล้หมดอายุจากตาราง plan_subscriptions (ไม่มีตาราง = ไม่มีเตือน ไม่พัง) */
  function listDuePlanReminders(nowMs = Date.now(), limit = 40) {
    let rows;
    try {
      rows = db.prepare(
        `SELECT * FROM plan_subscriptions
         WHERE status = 'active' AND expires_at > ? AND expires_at <= ?
         ORDER BY expires_at ASC LIMIT ?`
      ).all(
        new Date(nowMs).toISOString(),
        new Date(nowMs + Math.max(...PLAN_REMINDER_DAYS) * DAY_MS).toISOString(),
        Math.max(1, Math.min(200, limit))
      );
    } catch {
      return [];
    }
    if (!rows.length) return [];
    // ดึงใบเข้าคิวของเจ้าของชุดเดียวกันมาด้วย จะได้รู้ว่าต่อไว้แล้วหรือยัง
    const owners = [...new Set(rows.map(r => `${r.discord_user_id}|${r.guild_id}`))];
    const all = [];
    for (const key of owners) {
      const [uid, gid] = key.split('|');
      try {
        all.push(...db.prepare(
          "SELECT * FROM plan_subscriptions WHERE discord_user_id = ? AND guild_id = ? AND status = 'active'"
        ).all(uid, gid));
      } catch { /* ตารางหายกลางทาง ข้ามชุดนี้ */ }
    }
    const subs = all.map(r => ({
      id: Number(r.id),
      discordUserId: String(r.discord_user_id),
      guildId: String(r.guild_id),
      planId: String(r.plan_id),
      status: String(r.status),
      startsAtMs: Date.parse(r.starts_at),
      expiresAtMs: Date.parse(r.expires_at)
    }));
    return duePlanReminders(subs, nowMs).slice(0, limit);
  }

  /**
   * กวาดหนึ่งรอบ: จอง -> ส่งผ่าน send(reminder) คืน true เมื่อส่งออกจริง
   * ส่งพลาดปล่อยจองไว้ลองรอบหน้า คืนสรุปให้ผู้เรียกบันทึก log
   */
  async function runSweep({ orders = [], nowMs = Date.now(), send } = {}) {
    if (typeof send !== 'function') throw new Error('runSweep ต้องได้รับฟังก์ชันส่งข้อความ');
    const due = [...listDuePlanReminders(nowMs), ...dueUnpaidReminders(orders, nowMs)];
    const summary = { due: due.length, sent: 0, skippedDuplicate: 0, failed: 0 };
    for (const reminder of due) {
      if (!claim(reminder, nowMs)) { summary.skippedDuplicate += 1; continue; }
      let ok = false;
      try { ok = Boolean(await send(reminder)); } catch { ok = false; }
      if (ok) { markSent(reminder, nowMs); summary.sent += 1; }
      else { release(reminder); summary.failed += 1; }
    }
    return summary;
  }

  return { claim, markSent, release, listDuePlanReminders, runSweep };
}

/**
 * รายการกลางสำหรับหน้าเจ้าของและหน้าลูกค้า: แพ็กที่ยังใช้ได้หรือใกล้หมด
 * กับใบที่ยังจ่ายต่อใบเดิมได้ รวมใบจ่ายบางส่วน ต่างจากตัวเตือน DM ที่ตัด
 * ใบจ่ายบางส่วนออก รายการว่างก็คืนโครงครบ หน้าเว็บโชว์สถานะว่างได้เลย
 * subs รูปแบบ listSubscriptions: { id, discordUserId, guildId, planId,
 * status, startsAt, expiresAt } หรือ startsAtMs/expiresAtMs
 */
export function buildRenewalCenter({ subscriptions = [], orders = [], nowMs = Date.now(), viewerDiscordId = '' } = {}) {
  const viewer = String(viewerDiscordId || '').trim();
  const plans = (Array.isArray(subscriptions) ? subscriptions : [])
    .filter(sub => sub && (!viewer || String(sub.discordUserId || sub.discord_user_id || '') === viewer))
    .map(sub => {
      const plan = getPlan(sub.planId || sub.plan_id);
      const expiresAtMs = Number(sub.expiresAtMs) || Date.parse(sub.expiresAt || sub.expires_at || '');
      const startsAtMs = Number(sub.startsAtMs) || Date.parse(sub.startsAt || sub.starts_at || '');
      const guildId = String(sub.guildId || sub.guild_id || '');
      const active = String(sub.status || 'active') === 'active' && expiresAtMs > nowMs;
      return {
        id: sub.id ?? `${sub.planId || sub.plan_id}:${guildId}:${expiresAtMs}`,
        discordUserId: String(sub.discordUserId || sub.discord_user_id || ''),
        guildId,
        guildIdTail: guildId.slice(-4),
        planId: String(sub.planId || sub.plan_id || ''),
        planNameTh: plan?.nameTh || String(sub.planId || sub.plan_id || 'แพ็กสมาชิก'),
        status: active ? 'active' : String(sub.status || 'expired'),
        startsAt: Number.isFinite(startsAtMs) ? new Date(startsAtMs).toISOString() : '',
        expiresAt: Number.isFinite(expiresAtMs) ? new Date(expiresAtMs).toISOString() : '',
        daysLeft: Number.isFinite(expiresAtMs) ? Math.ceil((expiresAtMs - nowMs) / DAY_MS) : null,
        expiringSoon: active && expiresAtMs - nowMs <= 7 * DAY_MS,
        renewPath: plan ? planRenewPath(plan, guildId) : '/store',
        renewLabelTh: plan ? `ต่ออายุ ${plan.name} เลย` : 'ต่ออายุแพ็กเดิม'
      };
    })
    .filter(row => row.expiresAt)
    .sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt));
  const unpaidOrders = (Array.isArray(orders) ? orders : [])
    .filter(order => order && isPayableOrder(order)
      && (!viewer || String(order.discordUserId || '') === viewer))
    .map(order => {
      const simulated = isSimulatedOrder(order);
      const deadline = paymentDeadlineAt(order);
      return {
        ref: String(order.ref || '').toUpperCase(),
        title: String(order.title || 'สินค้าในร้าน').slice(0, 120),
        discordUserId: String(order.discordUserId || ''),
        guildId: String(order.guildId || ''),
        guildIdTail: String(order.guildId || '').slice(-4),
        price: Number(order.price || 0),
        paidAmount: Number(order.paidAmount || 0),
        dueAmount: orderDueAmount(order),
        status: String(order.status || ''),
        simulated,
        labelTh: simulated ? 'จำลอง ไม่ใช่เงินจริง' : '',
        deadlineAt: deadline || '',
        payPath: simulated ? '' : orderPayPath(order.ref),
        payLabelTh: simulated ? 'ใบจำลอง จ่ายเงินจริงไม่ได้' : 'จ่ายใบเดิม'
      };
    })
    .sort((a, b) => (Date.parse(a.deadlineAt || '') || Infinity) - (Date.parse(b.deadlineAt || '') || Infinity));
  return {
    plans,
    unpaidOrders,
    counts: {
      plans: plans.length,
      expiringSoon: plans.filter(row => row.expiringSoon).length,
      unpaidOrders: unpaidOrders.filter(row => !row.simulated).length,
      simulatedUnpaidOrders: unpaidOrders.filter(row => row.simulated).length
    },
    emptyTh: {
      plans: 'ยังไม่มีแพ็กที่ต้องต่ออายุ ซื้อแพ็กแล้วรายการจะมาอยู่ตรงนี้ พร้อมปุ่มต่ออายุแพ็กเดิม',
      unpaidOrders: 'ยังไม่มีใบค้างจ่าย สร้างออเดอร์แล้วยังไม่จ่าย ใบนั้นจะมาอยู่ตรงนี้พร้อมปุ่มจ่ายใบเดิม'
    }
  };
}
