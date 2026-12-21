// ชั้น API หน้าเว็บเกมการ์ดลูมาดริฟต์ (/activity) — ใช้ข้อมูลชุดเดียวกับบอทเป๊ะ
// การ์ด/เหรียญอยู่ใน SQLite store ตัวเดียวกับ bot/XM_SYSTEM/CatCards.js
// (WAL + BEGIN IMMEDIATE เปิดข้ามโปรเซสได้ เปิดซองบนเว็บกับใน Discord จึงไม่ชนกัน)
// ซีซัน/pass อ่านจาก lib/catActivity.js กับไฟล์สถานะ กิจกรรมต่อเนื่อง แบบอ่านอย่างเดียว
// ฝั่งเว็บไม่เขียนไฟล์นั้น เพราะบอทถือแคชในหน่วยความจำ เขียนทับกันแล้วข้อมูลจะหาย
// เคลมรางวัล pass/raid/UGC จึงยังทำผ่านคำสั่งบอทเหมือนเดิม
// เหรียญแสงดาวเป็นเหรียญเกมล้วน แยกจากเงินจริง ถอน/แลกไม่ได้ ไม่มีขายสุ่มด้วยเงินจริง
import {
  CARD_CONDITIONS, CARD_FRAMES, CARD_SETS, CAT_CARDS, CAT_CARDS_CONFIG, RARITIES,
  bangkokDateKey, cardsInPool, collectionSummary, dismantleValue, filterCollection, seasonOf
} from './catCards.js';
import {
  AI_ROOM_PERSONAS, BATTLE_CONFIG, BATTLE_FIELDS, cardBattlePower,
  getCurrentSeason, normalizePassState, passSummary
} from './catActivity.js';
import { cardArtMeta } from './lumaCardArt.js';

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
    // หน้าสถานะใช้ลองเปิด อ่าน และเขียนฐานการ์ดจริงก่อนบอกว่าปกติ
    // อ่านได้อย่างเดียวแต่เขียนไม่ได้ต้องบอกไม่ปกติ ไม่ใช่รอพังตอนกดรับเหรียญ
    healthCheck() {
      if (typeof store.healthCheck !== 'function') {
        return { ok: false, error: 'ตัวเก็บข้อมูลการ์ดตรวจสถานะจริงไม่ได้' };
      }
      return store.healthCheck({ write: true });
    },

    // สถานะรวมหน้าเกม: แคตตาล็อกจริง + คอลเลกชันผู้เล่น + ซีซัน/pass ปัจจุบัน
    getState(user, { nowMs = Date.now() } = {}) {
      const userId = String(user?.id || '');
      if (!DISCORD_ID.test(userId)) return { ok: false, error: 'ต้องเข้าสู่ระบบด้วย Discord ก่อนเล่น' };
      const { state, view, sets } = playerView(store, userId, nowMs);
      const season = getCurrentSeason(nowMs);
      const cardSeason = seasonOf(nowMs);
      const poolIds = new Set(cardsInPool(cardSeason.id).map(c => c.id));
      const tagsByCard = typeof store.listTags === 'function' ? store.listTags(userId) : {};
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
          pityLimit: CAT_CARDS_CONFIG.pityLimit,
          dropCost: CAT_CARDS_CONFIG.dropCost,
          dropChoices: CAT_CARDS_CONFIG.dropChoices,
          wishlistMax: CAT_CARDS_CONFIG.wishlistMax
        },
        conditions: CARD_CONDITIONS.map(c => ({ id: c.id, label: c.label })),
        frames: typeof store.listFrames === 'function'
          ? store.listFrames(userId)
          : CARD_FRAMES.map(f => ({ ...f, owned: false })),
        tagsByCard,
        battleFields: BATTLE_FIELDS.map(f => ({
          ...f,
          hostCharacter: AI_ROOM_PERSONAS[f.id]?.character || null,
          hostRole: AI_ROOM_PERSONAS[f.id]?.role || null
        })),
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
          image: cardArtMeta(c).image,
          artCode: cardArtMeta(c).code,
          typeLabel: cardArtMeta(c).typeLabel,
          count: state.collection[c.id] || 0,
          wishlist: state.wishlist.includes(c.id),
          inPool: poolIds.has(c.id),
          tags: tagsByCard[c.id] || [],
          dismantleCoins: dismantleValue(c.id)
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
        cards: result.cards.map(c => ({ ...c, image: cardArtMeta(c).image, artCode: cardArtMeta(c).code, typeLabel: cardArtMeta(c).typeLabel })),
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
    },

    // ดรอปเลือกหนึ่งจากสาม: เริ่มแล้วเห็นสามใบ เลือกใบเดียวเข้าคลัง
    // dropId จากหน้าเว็บกันกดซ้ำแบบเดียวกับ pullId ของซอง
    startDrop(user, { dropId, nowMs = Date.now() } = {}) {
      const userId = String(user?.id || '');
      if (!DISCORD_ID.test(userId)) return { ok: false, error: 'ต้องเข้าสู่ระบบด้วย Discord ก่อนเล่น' };
      const cleanDropId = PULL_ID.test(String(dropId || '')) ? String(dropId) : null;
      const result = store.startDrop(userId, { nowMs, dropId: cleanDropId });
      if (!result.ok) {
        return {
          ok: false, error: result.reason,
          ...(result.dropId ? { dropId: result.dropId, choices: result.choices.map(c => ({ ...c, image: cardArtMeta(c).image, artCode: cardArtMeta(c).code, typeLabel: cardArtMeta(c).typeLabel })), expiresAt: result.expiresAt } : {})
        };
      }
      return {
        ok: true, dropId: result.dropId, choices: result.choices.map(c => ({ ...c, image: cardArtMeta(c).image, artCode: cardArtMeta(c).code, typeLabel: cardArtMeta(c).typeLabel })), cost: result.cost,
        guaranteed: Boolean(result.guaranteed), pity: result.pity,
        balance: result.balance, pityRemaining: result.pityRemaining, expiresAt: result.expiresAt,
        player: playerView(store, userId, nowMs).view
      };
    },

    claimDrop(user, { dropId, cardId, nowMs = Date.now() } = {}) {
      const userId = String(user?.id || '');
      if (!DISCORD_ID.test(userId)) return { ok: false, error: 'ต้องเข้าสู่ระบบด้วย Discord ก่อนเล่น' };
      const result = store.claimDrop(userId, String(dropId || ''), String(cardId || ''), { nowMs });
      if (!result.ok) return { ok: false, error: result.reason };
      return {
        ok: true, dropId: result.dropId, card: { ...result.card, image: cardArtMeta(result.card).image, artCode: cardArtMeta(result.card).code, typeLabel: cardArtMeta(result.card).typeLabel },
        setBonuses: result.setBonuses, balance: result.balance,
        pity: result.pity, pityRemaining: result.pityRemaining,
        player: playerView(store, userId, nowMs).view
      };
    },

    // คลังรายใบ: เลขพิมพ์ สภาพ กรอบที่ใส่ + กรองตามแท็ก/ชุด/ระดับได้
    getCollection(user, { tag = null, setId = null, rarity = null, wishlistOnly = false, nowMs = Date.now() } = {}) {
      const userId = String(user?.id || '');
      if (!DISCORD_ID.test(userId)) return { ok: false, error: 'ต้องเข้าสู่ระบบด้วย Discord ก่อนเล่น' };
      const state = store.getPlayer(userId);
      const tagsByCard = store.listTags(userId);
      return {
        ok: true,
        cards: filterCollection(state, { tag, tagsByCard, setId, rarity, wishlistOnly }),
        copies: store.listCopies(userId, { nowMs }),
        tagsByCard,
        frames: store.listFrames(userId)
      };
    },

    dismantle(user, { cardId, count = 1, nowMs = Date.now() } = {}) {
      const userId = String(user?.id || '');
      if (!DISCORD_ID.test(userId)) return { ok: false, error: 'ต้องเข้าสู่ระบบด้วย Discord ก่อนเล่น' };
      const result = store.dismantle(userId, String(cardId || ''), count, { nowMs });
      if (!result.ok) return { ok: false, error: result.reason };
      return { ...result, player: playerView(store, userId, nowMs).view };
    },

    buyFrame(user, { frameId, nowMs = Date.now() } = {}) {
      const userId = String(user?.id || '');
      if (!DISCORD_ID.test(userId)) return { ok: false, error: 'ต้องเข้าสู่ระบบด้วย Discord ก่อนเล่น' };
      const result = store.buyFrame(userId, String(frameId || ''), { nowMs });
      if (!result.ok) return { ok: false, error: result.reason };
      return { ...result, frames: store.listFrames(userId), player: playerView(store, userId, nowMs).view };
    },

    equipFrame(user, { copyId, frameId = null, nowMs = Date.now() } = {}) {
      const userId = String(user?.id || '');
      if (!DISCORD_ID.test(userId)) return { ok: false, error: 'ต้องเข้าสู่ระบบด้วย Discord ก่อนเล่น' };
      const result = store.equipFrame(userId, copyId, frameId ? String(frameId) : null, { nowMs });
      if (!result.ok) return { ok: false, error: result.reason };
      return result;
    },

    // แท็กคลัง: action 'add' | 'remove'
    tagCard(user, { cardId, tag, action = 'add' } = {}) {
      const userId = String(user?.id || '');
      if (!DISCORD_ID.test(userId)) return { ok: false, error: 'ต้องเข้าสู่ระบบด้วย Discord ก่อนเล่น' };
      const result = action === 'remove'
        ? store.removeTag(userId, String(cardId || ''), tag)
        : store.addTag(userId, String(cardId || ''), tag);
      if (!result.ok) return { ok: false, error: result.reason };
      return { ...result, tagsByCard: store.listTags(userId) };
    },

    // ดูพลังสำรับในสนามก่อนเปิดห้องจริง (ห้องจริงตัดสินใน catActivity)
    battlePreview(user, { fieldId, deckCardIds = [] } = {}) {
      const userId = String(user?.id || '');
      if (!DISCORD_ID.test(userId)) return { ok: false, error: 'ต้องเข้าสู่ระบบด้วย Discord ก่อนเล่น' };
      const field = BATTLE_FIELDS.find(f => f.id === fieldId);
      if (!field) return { ok: false, error: 'ไม่พบสนามนี้' };
      const state = store.getPlayer(userId);
      const deck = [...new Set((Array.isArray(deckCardIds) ? deckCardIds : []).map(String))]
        .slice(0, BATTLE_CONFIG.deckSize)
        .map(cardId => ({
          cardId,
          owned: (state.collection[cardId] || 0) > 0,
          ...cardBattlePower(cardId, { fieldId })
        }));
      return {
        ok: true, field,
        hostCharacter: AI_ROOM_PERSONAS[field.id]?.character || null,
        deck, totalPower: deck.reduce((sum, c) => sum + c.power, 0)
      };
    }
  };
}
