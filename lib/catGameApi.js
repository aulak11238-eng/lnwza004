// ชั้น API หน้าเว็บเกมการ์ดลูมาดริฟต์ (/activity) — ใช้ข้อมูลชุดเดียวกับบอทเป๊ะ
// การ์ด/เหรียญอยู่ใน SQLite store ตัวเดียวกับ bot/XM_SYSTEM/CatCards.js
// (WAL + BEGIN IMMEDIATE เปิดข้ามโปรเซสได้ เปิดซองบนเว็บกับใน Discord จึงไม่ชนกัน)
// ซีซัน/pass อ่านจาก lib/catActivity.js กับไฟล์สถานะ LiveOps แบบอ่านอย่างเดียว
// ฝั่งเว็บไม่เขียนไฟล์นั้น เพราะบอทถือแคชในหน่วยความจำ เขียนทับกันแล้วข้อมูลจะหาย
// เคลมรางวัล pass/raid/UGC จึงยังทำผ่านคำสั่งบอทเหมือนเดิม
// เหรียญแสงดาวเป็นเหรียญเกมล้วน แยกจากเงินจริง ถอน/แลกไม่ได้ ไม่มีขายสุ่มด้วยเงินจริง
import {
  CARD_SETS, CAT_CARDS, CAT_CARDS_CONFIG, RARITIES,
  bangkokDateKey, cardsInPool, collectionSummary, seasonOf
} from './catCards.js';
import { getCurrentSeason, normalizePassState, passSummary } from './catActivity.js';

const DISCORD_ID = /^\d{15,22}$/;
const PULL_ID = /^[A-Za-z0-9_-]{8,64}$/;

// อายุบัญชีจาก snowflake ตรงกับ user.createdTimestamp ฝั่งบอท
// ใช้เช็กเกณฑ์รับเหรียญฟรีรายวันตัวเดียวกัน ไม่ต้องเรียก Discord API เพิ่ม
export function discordAccountCreatedAtMs(userId) {
  if (!DISCORD_ID.test(String(userId || ''))) return null;
  return Number(BigInt(userId) >> 22n) + 1420070400000;
}

const hexColor = value => `#${Number(value || 0).toString(16).padStart(6, '0')}`;

function playerView(store, userId, nowMs) {
  const state = store.getPlayer(userId);
  const summary = collectionSummary(state, nowMs);
  return {
    state,
    view: {
      coins: summary.coins,
      pity: summary.pity,
      pityRemaining: summary.pityRemaining,
      packsOpened: summary.packsOpened,
      score: summary.score,
      unique: summary.unique,
      total: summary.total,
      setsComplete: summary.setsComplete,
      ownedInPool: summary.ownedInPool,
      poolTotal: summary.poolTotal,
      dailyAvailable: state.lastDailyKey !== bangkokDateKey(nowMs),
      wishlist: state.wishlist
    },
    sets: summary.sets
  };
}

// createCatGameApi({ store, readActivityState })
// - store: createCatCardStore ตัวเดียวกับบอท (ฉีดเข้ามาเพื่อเทสต์ด้วย :memory: ได้)
// - readActivityState: () => object จาก cat_activity.json หรือ null (อ่านอย่างเดียว)
export function createCatGameApi({ store, readActivityState = () => null } = {}) {
  if (!store) throw new Error('createCatGameApi ต้องมี store การ์ด');

  function passView(userId, seasonId) {
    let raw = null;
    try {
      raw = readActivityState()?.passes?.[userId] || null;
    } catch {
      raw = null;
    }
    if (!raw) return null;
    return passSummary(normalizePassState(raw, seasonId));
  }

  return {
    // สถานะรวมหน้าเกม: แคตตาล็อกจริง + คอลเลกชันผู้เล่น + ซีซัน/pass ปัจจุบัน
    getState(user, { nowMs = Date.now() } = {}) {
      const userId = String(user?.id || '');
      if (!DISCORD_ID.test(userId)) return { ok: false, error: 'ต้องเข้าสู่ระบบด้วย Discord ก่อนเล่น' };
      const { state, view, sets } = playerView(store, userId, nowMs);
      const season = getCurrentSeason(nowMs);
      const cardSeason = seasonOf(nowMs);
      const poolIds = new Set(cardsInPool(cardSeason.id).map(c => c.id));
      const rewards = typeof store.getPlayerRewards === 'function'
        ? store.getPlayerRewards(userId)
        : { titles: [], badges: [] };
      return {
        ok: true,
        user: { id: userId, username: String(user.username || '') },
        config: {
          packCost: CAT_CARDS_CONFIG.packCost,
          cardsPerPack: CAT_CARDS_CONFIG.cardsPerPack,
          dailyCoins: CAT_CARDS_CONFIG.dailyCoins,
          pityLimit: CAT_CARDS_CONFIG.pityLimit
        },
        rarities: RARITIES.map(r => ({
          id: r.id, label: r.label, rate: r.rate, emoji: r.emoji,
          points: r.points, color: hexColor(r.color)
        })),
        sets: sets.map(s => ({
          setId: s.setId, label: s.label, bonusCoins: s.bonusCoins,
          ownedCount: s.ownedCount, total: s.total, complete: s.complete, theme: s.theme, special: s.special
        })),
        cardSets: CARD_SETS.map(s => ({ id: s.id, label: s.label, bonusCoins: s.bonusCoins, theme: s.theme, special: Boolean(s.special) })),
        cards: CAT_CARDS.map(c => ({
          ...c,
          count: state.collection[c.id] || 0,
          wishlist: state.wishlist.includes(c.id),
          inPool: poolIds.has(c.id)
        })),
        player: view,
        season: {
          id: season.id,
          themeLabel: season.themeLabel,
          themeDesc: season.themeDesc,
          weekOfSeason: season.weekOfSeason,
          lengthWeeks: season.lengthWeeks,
          startsAtIso: season.startsAtIso,
          endsAtIso: season.endsAtIso,
          cardSeason
        },
        pass: passView(userId, season.id),
        titles: rewards.titles.map(t => t.title),
        badges: rewards.badges.map(b => b.badge)
      };
    },

    // เปิดซอง: pullId จากหน้าเว็บเป็นคีย์กันกดซ้ำ/เน็ตหลุดแล้วลองใหม่
    // ซองเดิมจะไม่ถูกหักเหรียญซ้ำ (store คืน ok:false พร้อมเหตุผล)
    openPack(user, { pullId, nowMs = Date.now() } = {}) {
      const userId = String(user?.id || '');
      if (!DISCORD_ID.test(userId)) return { ok: false, error: 'ต้องเข้าสู่ระบบด้วย Discord ก่อนเล่น' };
      const cleanPullId = PULL_ID.test(String(pullId || '')) ? String(pullId) : null;
      const result = store.openPack(userId, { nowMs, pullId: cleanPullId });
      if (!result.ok) return { ok: false, error: result.reason };
      return {
        ok: true,
        pullId: result.pullId,
        cards: result.cards,
        bestRarity: result.bestRarity,
        cost: result.cost,
        balance: result.balance,
        pity: result.pity,
        pityRemaining: result.pityRemaining,
        setBonuses: result.setBonuses,
        player: playerView(store, userId, nowMs).view
      };
    },

    claimDaily(user, { nowMs = Date.now() } = {}) {
      const userId = String(user?.id || '');
      if (!DISCORD_ID.test(userId)) return { ok: false, error: 'ต้องเข้าสู่ระบบด้วย Discord ก่อนเล่น' };
      const result = store.claimDaily(userId, {
        nowMs,
        accountCreatedAtMs: discordAccountCreatedAtMs(userId)
      });
      if (!result.ok) return { ok: false, error: result.reason };
      return {
        ok: true,
        granted: result.granted,
        balance: result.balance,
        player: playerView(store, userId, nowMs).view
      };
    },

    toggleWishlist(user, { cardId, nowMs = Date.now() } = {}) {
      const userId = String(user?.id || '');
      if (!DISCORD_ID.test(userId)) return { ok: false, error: 'ต้องเข้าสู่ระบบด้วย Discord ก่อนเล่น' };
      const result = store.toggleWishlist(userId, String(cardId || ''), { nowMs });
      if (!result.ok) return { ok: false, error: result.reason };
      return {
        ok: true,
        added: result.added,
        wishlist: result.wishlist,
        player: playerView(store, userId, nowMs).view
      };
    }
  };
}
