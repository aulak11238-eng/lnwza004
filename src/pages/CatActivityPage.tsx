import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CARD_BACK_URL, CARD_SHARE_URL, cardImageUrl } from '../../lib/freeImages.js';
import { Coins, Gift, Heart, Layers, Loader2, PackageOpen, Sparkles, Trophy } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AnimatedEmoji, AnimatedEmojiCredit } from '../components/AnimatedEmoji';
import {
  clearPendingPullId,
  getOrCreatePendingPullId,
  isAlreadyRecordedPull,
  revealDelayMs
} from '../utils/packOpen';

// หน้าเกมการ์ดลูมาดริฟต์ Luma Drift Cards (/activity)
// ตัวเลขทุกตัวมาจาก /api/activity/state ซึ่งอ่าน store เดียวกับคำสั่งบอท
// หน้านี้ไม่คำนวณเหรียญ/อัตราออกเอง เปิดซอง-รับรายวัน- wishlist ยิง API จริงทุกครั้ง
// เหรียญแสงดาวเป็นเหรียญเกมล้วน แยกจากเงินจริง ถอน/แลกไม่ได้

interface Rarity {
  id: string;
  label: string;
  rate: number;
  emoji: string;
  points: number;
  color: string;
}

interface CatCard {
  id: string;
  name: string;
  rarity: string;
  set: string;
  season: string | null;
  flavor: string;
  character?: string;
  role?: string;
  outfit?: string;
  place?: string;
  palette?: string[];
  image?: string;
  artCode?: string;
  typeLabel?: string;
  printNo?: number;
  conditionLabel?: string;
  special?: boolean;
  count: number;
  wishlist: boolean;
  inPool: boolean;
}

interface GameState {
  ok: boolean;
  user: { id: string; username: string };
  config: { packCost: number; cardsPerPack: number; dailyCoins: number; pityLimit: number };
  rarities: Rarity[];
  sets: Array<{ setId: string; label: string; bonusCoins: number; ownedCount: number; total: number; complete: boolean }>;
  cards: CatCard[];
  player: {
    coins: number;
    pity: number;
    pityRemaining: number;
    packsOpened: number;
    score: number;
    unique: number;
    total: number;
    setsComplete: number;
    ownedInPool: number;
    poolTotal: number;
    dailyAvailable: boolean;
    wishlist: string[];
  };
  season: {
    id: string;
    themeLabel: string;
    themeDesc: string;
    weekOfSeason: number;
    lengthWeeks: number;
    endsAtIso: string;
    cardSeason: { id: string; label: string };
  };
  pass: {
    level: number;
    maxLevel: number;
    xp: number;
    xpToNextLevel: number;
    premium: boolean;
    unclaimedFree: number;
    unclaimedPremium: number;
  } | null;
  titles: string[];
  badges: string[];
}

interface DrawnCard extends Omit<CatCard, 'count' | 'wishlist' | 'inPool'> {
  isNew: boolean;
  pityTriggered: boolean;
}

type Filter = 'all' | 'owned' | 'missing' | 'wishlist';

async function postJson(path: string, body: Record<string, unknown>) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง');
  return json;
}

export function CatActivityPage() {
  const { openAuthModal, showToast } = useApp();
  const [state, setState] = useState<GameState | null>(null);
  const [loading, setLoading] = useState(true);
  const [needLogin, setNeedLogin] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [drawn, setDrawn] = useState<DrawnCard[]>([]);
  const [revealed, setRevealed] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [expandedCard, setExpandedCard] = useState<CatCard | null>(null);
  // เปิดจากใน Discord (Activity) จะมี frame_id ติดมากับ URL
  const inDiscord = useMemo(
    () => new URLSearchParams(window.location.search).has('frame_id'),
    []
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/activity/state', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (res.status === 401) {
        setNeedLogin(true);
        setState(null);
        return;
      }
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'โหลดเกมไม่สำเร็จ');
      setNeedLogin(false);
      setState(json as GameState);
    } catch (err) {
      // โหลดซ้ำหลังเปิดซองแล้วพัง ต้องไม่ล้างผลซองที่เพิ่งเปิดทิ้ง
      setState(prev => {
        if (!prev) setError(err instanceof Error ? err.message : 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
        return prev;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const rarityById = useMemo(
    () => Object.fromEntries((state?.rarities || []).map(r => [r.id, r])),
    [state]
  );
  const setLabel = useMemo(
    () => Object.fromEntries((state?.sets || []).map(s => [s.setId, s.label])),
    [state]
  );
  const visibleCards = useMemo(() => {
    const cards = state?.cards || [];
    if (filter === 'owned') return cards.filter(c => c.count > 0);
    if (filter === 'missing') return cards.filter(c => c.count === 0);
    if (filter === 'wishlist') return cards.filter(c => c.wishlist);
    return cards;
  }, [state, filter]);

  const busyRef = useRef('');
  const revealTimersRef = useRef<number[]>([]);
  useEffect(() => () => {
    revealTimersRef.current.forEach(timer => window.clearTimeout(timer));
  }, []);

  const run = async (key: string, fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = key;
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ทำรายการไม่สำเร็จ', 'error');
    } finally {
      busyRef.current = '';
      setBusy('');
    }
  };

  const claimDaily = () => run('daily', async () => {
    const out = await postJson('/api/activity/daily', {});
    showToast(`รับเหรียญแสงดาว ${out.granted} เหรียญแล้ว`, 'success');
    await load();
  });

  const openPack = () => run('pack', async () => {
    const userId = state?.user.id || '';
    // รหัสซองเดิมจนกว่าเซิร์ฟเวอร์จะตอบ เน็ตหลุดแล้วกดใหม่จึงไม่หักเหรียญซ้ำ
    const pullId = getOrCreatePendingPullId(localStorage, userId, () =>
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `pull-${Date.now()}-${Math.floor(Math.random() * 1e9)}`
    );
    let out;
    try {
      out = await postJson('/api/activity/pack', { pullId });
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (isAlreadyRecordedPull(message)) {
        // ซองรอบก่อนบันทึกไปแล้วแต่คำตอบหายกลางทาง โชว์ยอดล่าสุดแทนการเปิดซ้ำ
        clearPendingPullId(localStorage, userId);
        showToast('ซองก่อนหน้านี้บันทึกไปแล้ว อัปเดตการ์ดและเหรียญล่าสุดให้แล้ว', 'info');
        await load();
        return;
      }
      throw err;
    }
    clearPendingPullId(localStorage, userId);
    const cards = out.cards as DrawnCard[];
    // โหลดและถอดรหัสรูปการ์ดให้เสร็จก่อนเริ่มเฉลย ใบที่เฉลยแล้วจะได้
    // ชัดทันที ไม่เบลอค้างรอรูป มีเพดานเวลากันเน็ตช้าทำให้ค้างทั้งซอง
    await Promise.race([
      Promise.all(cards.map(card => {
        if (!card.image) return Promise.resolve();
        const preload = new Image();
        preload.src = card.image;
        return preload.decode().catch(() => undefined);
      })),
      new Promise(resolve => window.setTimeout(resolve, 1200))
    ]);
    revealTimersRef.current.forEach(timer => window.clearTimeout(timer));
    revealTimersRef.current = [];
    setDrawn(cards);
    setRevealed(0);
    cards.forEach((_, i) => {
      revealTimersRef.current.push(
        window.setTimeout(() => setRevealed(i + 1), revealDelayMs(i, cards.length))
      );
    });
    const bonus = (out.setBonuses || [])
      .map((b: { label: string; bonusCoins: number }) => `เก็บครบชุด${b.label} +${b.bonusCoins} เหรียญ`)
      .join(' · ');
    showToast(bonus || 'เปิดซองแล้ว ดูการ์ดที่ได้ด้านล่างเลย', 'success');
    await load();
  });

  const toggleWishlist = (card: CatCard) => run(`wish-${card.id}`, async () => {
    const out = await postJson('/api/activity/wishlist', { cardId: card.id });
    showToast(out.added ? `ใส่「${card.name}」เข้า wishlist แล้ว` : `เอา「${card.name}」ออกจาก wishlist แล้ว`, 'info');
    await load();
  });

  if (loading && !state) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-16 text-center text-zinc-400">
        <Loader2 className="mx-auto h-8 w-8 animate-spin text-pink-300" />
        <p className="mt-3 text-sm">กำลังโหลดเกมการ์ดลูมาดริฟต์…</p>
      </div>
    );
  }

  if (needLogin) {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-16 text-center">
        <img src={CARD_SHARE_URL} alt="การ์ดลูมาดริฟต์ เมืองลอยฟ้าเก็บแสงดาว" width={1200} height={630} fetchPriority="high" decoding="async" className="mx-auto w-full max-w-lg rounded-3xl border border-pink-300/25" />
        <div className="mx-auto -mt-10 flex max-w-sm items-end justify-center gap-3 px-4">
          <img src={cardImageUrl('luma_prao')} alt="พราว นักเก็บแสงดาว" width={600} height={840} decoding="async" className="w-24 -rotate-6 rounded-xl shadow-2xl" />
          <img src={cardImageUrl('luma_pink_sky')} alt="พราวใต้ฟ้าชมพู" width={600} height={840} decoding="async" className="z-10 w-28 rounded-xl shadow-2xl" />
          <img src={cardImageUrl('port_legend')} alt="เรือตำนานแห่งท่าเมฆ" width={600} height={840} decoding="async" className="w-24 rotate-6 rounded-xl shadow-2xl" />
        </div>
        <h1 className="mt-4 text-2xl font-extrabold text-white">เกมการ์ดลูมาดริฟต์ Luma Drift Cards</h1>
        <p className="mt-2 text-sm leading-6 text-zinc-400">
          เข้าสู่ระบบด้วย Discord ก่อน แล้วเหรียญ การ์ด และคอลเลกชันจะตรงกับที่เล่นผ่านคำสั่งบอทเป๊ะ
          {inDiscord && ' ถ้าเปิดจากใน Discord แล้วยังไม่เห็นชื่อตัวเอง ให้เปิดหน้านี้ในเบราว์เซอร์แล้วล็อกอินหนึ่งรอบก่อน'}
        </p>
        <div className="mx-auto mt-6 max-w-lg rounded-3xl border border-white/10 bg-white/[0.04] p-5 text-left">
          <h2 className="text-base font-extrabold text-white">เล่นยังไง</h2>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-6 text-zinc-300">
            <li>รับเหรียญแสงดาวฟรีทุกวัน แล้วใช้เหรียญเปิดซองการ์ด</li>
            <li>สะสมการ์ดให้ครบชุดเพื่อรับเหรียญโบนัส ใบที่อยากได้กดใส่รายการที่อยากได้ไว้ก่อน</li>
            <li>ตัวนับการันตีนับเฉพาะใบที่ได้รับเข้าคลัง เปิดซองนับครบทุกใบ ดรอปนับเฉพาะใบที่เลือกเก็บ ไม่ได้ระดับหายากขึ้นไปติดกัน 29 ใบ ใบถัดไปการันตีหายากขึ้นไป ได้หายากขึ้นไปเมื่อไรตัวนับเริ่มใหม่</li>
          </ol>
          <h3 className="mt-4 text-base font-extrabold text-white">อัตราออกการ์ด</h3>
          <ul className="mt-2 space-y-1 text-sm text-zinc-300">
            <li>ธรรมดา 60% · ไม่ธรรมดา 25% · หายาก 10%</li>
            <li>ตำนาน 4% · แสงชมพูเหนือเมือง 1%</li>
          </ul>
          <p className="mt-3 text-xs leading-5 text-zinc-500">
            เหรียญแสงดาวเป็นเหรียญในเกมเท่านั้น แลกหรือถอนเป็นเงินจริงไม่ได้
            <AnimatedEmojiCredit className="mt-1" />
            การ์ดและเหรียญผูกกับบัญชี Discord เดียวกับที่เล่นผ่านคำสั่งบอท
          </p>
        </div>
        <button
          type="button"
          onClick={() => openAuthModal('เข้าสู่ระบบ Discord เพื่อเล่นเกมการ์ดลูมาดริฟต์')}
          className="mt-6 rounded-full bg-pink-500 px-6 py-2.5 text-sm font-bold text-white hover:bg-pink-400 cursor-pointer"
        >
          เข้าสู่ระบบด้วย Discord
        </button>
      </div>
    );
  }

  if (error || !state) {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-16 text-center">
        <Sparkles className="mx-auto h-12 w-12 text-zinc-500" />
        <p className="mt-4 text-sm text-zinc-300">{error || 'โหลดเกมไม่สำเร็จ'}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-5 rounded-full border border-white/15 px-5 py-2 text-sm font-semibold text-zinc-200 hover:bg-white/10 cursor-pointer"
        >
          ลองโหลดใหม่
        </button>
      </div>
    );
  }

  const { player, config, season, pass } = state;
  const seasonEnds = new Date(season.endsAtIso).toLocaleDateString('th-TH', {
    day: 'numeric', month: 'long', year: 'numeric'
  });

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 md:py-10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white">
            <AnimatedEmoji id="cat_heart" size={36} />
            เกมการ์ดลูมาดริฟต์
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            ซีซัน {season.id} · {season.themeLabel} — {season.themeDesc}
            <span className="text-zinc-500"> · สัปดาห์ที่ {season.weekOfSeason}/{season.lengthWeeks} จบ {seasonEnds}</span>
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            การ์ดประจำช่วงนี้: ฤดู{season.cardSeason.label} · สะสมแล้ว {player.ownedInPool}/{player.poolTotal} แบบในพูลปัจจุบัน
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-amber-300/30 bg-amber-300/10 px-4 py-2 text-sm font-bold text-amber-200">
          <AnimatedEmoji id="glowing_star" size={26} />
          {player.coins.toLocaleString('th-TH')} เหรียญแสงดาว
        </div>
      </div>

      {(state.titles.length > 0 || state.badges.length > 0) && (
        <p className="mt-3 text-xs text-zinc-400">
          {state.badges.join(' ')} {state.titles.join(' · ')}
        </p>
      )}

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'คะแนนนักสะสม', value: player.score.toLocaleString('th-TH') },
          { label: 'การ์ดที่มี', value: `${player.unique} แบบ · ${player.total} ใบ` },
          { label: 'เปิดซองไปแล้ว', value: `${player.packsOpened} ซอง` },
          { label: 'ไม่ได้หายากขึ้นไปติดกัน', value: `${player.pity} ใบ · อีก ${player.pityRemaining} ใบการันตี` }
        ].map(item => (
          <div key={item.label} className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
            <p className="text-[11px] text-zinc-500">{item.label}</p>
            <p className="mt-0.5 text-base font-bold text-white">{item.value}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-3xl border border-pink-300/25 bg-pink-400/[0.07] p-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold text-white">เล่นเลย ไม่ต้องสร้างเด็คก่อน</p>
          <p className="text-xs text-zinc-400">รับเหรียญฟรี เปิดซอง สะสมให้ครบชุด ตัวเลขสำคัญอยู่ตำแหน่งเดิมทุกใบ แตะการ์ดเพื่อขยายดู</p>
        </div>
        <button
          type="button"
          disabled={Boolean(busy) || (!player.dailyAvailable && player.coins < config.packCost)}
          onClick={player.dailyAvailable ? claimDaily : openPack}
          className="rounded-full bg-pink-500 px-6 py-3 text-sm font-extrabold text-white hover:bg-pink-400 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-zinc-500 cursor-pointer"
        >
          {player.dailyAvailable ? `เล่นเลย รับเหรียญฟรี +${config.dailyCoins}` : player.coins >= config.packCost ? `เล่นเลย เปิดซอง ${config.packCost} เหรียญ` : 'เหรียญยังไม่พอ รอรับฟรีพรุ่งนี้'}
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={Boolean(busy) || !player.dailyAvailable}
          onClick={claimDaily}
          className="inline-flex items-center gap-2 rounded-full bg-emerald-500 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-zinc-500 cursor-pointer"
        >
          <Gift className="h-4 w-4" />
          {player.dailyAvailable
            ? `รับเหรียญฟรีวันนี้ +${config.dailyCoins}`
            : 'วันนี้รับเหรียญฟรีไปแล้ว'}
        </button>
        <button
          type="button"
          disabled={Boolean(busy) || player.coins < config.packCost}
          onClick={openPack}
          className="inline-flex items-center gap-2 rounded-full bg-pink-500 px-5 py-2.5 text-sm font-bold text-white hover:bg-pink-400 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-zinc-500 cursor-pointer"
        >
          {busy === 'pack' ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageOpen className="h-4 w-4" />}
          เปิดซอง {config.cardsPerPack} ใบ · {config.packCost} เหรียญ
        </button>
        {player.coins < config.packCost && (
          <span className="self-center text-xs text-zinc-500">
            เหรียญยังไม่พอเปิดซอง รับเหรียญฟรีรายวันก่อนได้เลย
          </span>
        )}
      </div>

      {drawn.length > 0 && (
        <section className="mt-6 rounded-3xl border border-pink-300/25 bg-pink-400/[0.06] p-4">
          <h2 className="flex items-center gap-2 text-base font-bold text-white">
            <Sparkles className="h-4 w-4 text-pink-300" /> ซองล่าสุดที่เปิด
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {drawn.map((card, i) => {
              const rarity = rarityById[card.rarity];
              return (
                <div
                  key={`${card.id}-${i}`}
                  className="animate-[lumaReveal_.7s_ease_both] rounded-2xl border bg-black/30 p-4 shadow-[0_0_32px_rgba(236,72,153,.25)]"
                  style={{ borderColor: i < revealed ? (rarity?.color || 'rgba(255,255,255,0.15)') : 'rgba(255,255,255,0.15)', animationDelay: `${i * 280}ms`, background: card.palette?.length ? `linear-gradient(160deg, ${card.palette[0]}33, ${card.palette[1] || card.palette[0]}22 55%, rgba(0,0,0,.35))` : undefined }}
                >
                  <p className="text-xs" style={{ color: i < revealed ? rarity?.color : undefined }}>
                    {i < revealed
                      ? `${rarity?.emoji || ''} ${rarity?.label || ''}${card.isNew ? ' · ใบใหม่!' : ''}${card.pityTriggered ? ' · การันตี' : ''}`
                      : 'กำลังเฉลย…'}
                  </p>
                  <div className="relative mt-3 overflow-hidden rounded-xl">
                    <img
                      src={i < revealed ? (card.image || CARD_BACK_URL) : CARD_BACK_URL}
                      alt={i < revealed ? card.name : 'การ์ดกำลังเปล่งแสง'}
                      width={600}
                      height={840}
                      decoding="async"
                      onError={e => { if (!e.currentTarget.src.endsWith(CARD_BACK_URL)) e.currentTarget.src = CARD_BACK_URL; }}
                      className={`aspect-[5/7] w-full object-cover transition-[transform,filter] duration-700 ${i < revealed ? 'scale-100 blur-none brightness-100' : 'scale-110 blur-md brightness-150'}`}
                    />
                    {i >= revealed && <span className="absolute inset-0 grid place-items-center text-sm font-extrabold text-white drop-shadow">แสงกำลังรวมตัว…</span>}
                  </div>
                  {i < revealed ? (
                    <>
                      <p className="mt-2 text-[11px] text-zinc-400">{card.artCode} · {card.typeLabel || card.role}{card.printNo ? ` · เลขพิมพ์ #${card.printNo}` : ''}{card.conditionLabel ? ` · สภาพ${card.conditionLabel}` : ''}</p>
                      <p className="mt-2 font-bold text-white">{card.name}</p>
                      <p className="mt-1 text-xs leading-5 text-zinc-300">{card.flavor}</p>
                      {(card.outfit || card.place) && <p className="mt-1 text-[11px] text-zinc-400">{[card.outfit, card.place].filter(Boolean).join(' · ')}</p>}
                    </>
                  ) : (
                    <p className="mt-2 text-sm font-bold text-zinc-400">ใบที่ {i + 1} ยังไม่เฉลย</p>
                  )}
                </div>
              );
            })}
          </div>
          <button type="button" disabled={Boolean(busy) || player.coins < config.packCost} onClick={openPack} className="mt-4 inline-flex items-center gap-2 rounded-full bg-pink-500 px-5 py-2.5 text-sm font-bold text-white hover:bg-pink-400 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-zinc-500 cursor-pointer">
            <PackageOpen className="h-4 w-4" /> เปิดอีกซองทันที · {config.packCost} เหรียญ
          </button>
          <style>{`@keyframes lumaReveal{from{opacity:0;transform:translateY(18px) rotateY(70deg) scale(.94)}to{opacity:1;transform:none}}`}</style>
        </section>
      )}

      <section className="mt-6 rounded-3xl border border-white/10 bg-white/[0.04] p-4">
        <h2 className="flex items-center gap-2 text-base font-bold text-white">
          <Trophy className="h-4 w-4 text-amber-300" /> Battle Pass ซีซันนี้
        </h2>
        {pass ? (
          <p className="mt-2 text-sm leading-6 text-zinc-300">
            เลเวล {pass.level}/{pass.maxLevel} · XP {pass.xp}
            {pass.xpToNextLevel > 0 && ` · อีก ${pass.xpToNextLevel} XP ขึ้นเลเวลถัดไป`}
            {pass.premium ? ' · พรีเมียมเปิดอยู่' : ' · สายฟรี'}
            {(pass.unclaimedFree + pass.unclaimedPremium) > 0
              && ` · มีรางวัลรอเคลม ${pass.unclaimedFree + pass.unclaimedPremium} ขั้น ใช้คำสั่ง /cat_pass ใน Discord`}
          </p>
        ) : (
          <p className="mt-2 text-sm leading-6 text-zinc-400">
            ยังไม่มีข้อมูล pass ของซีซันนี้ ทำเควสผ่านคำสั่งบอทใน Discord
            (เช็กอิน ตีบอส โหวตผลงาน) แล้ว XP จะมาโชว์ตรงนี้
          </p>
        )}
      </section>

      <section className="mt-6">
        <h2 className="flex items-center gap-2 text-base font-bold text-white">
          <Layers className="h-4 w-4 text-sky-300" /> ชุดการ์ด
          <span className="text-xs font-normal text-zinc-500">เก็บครบรับโบนัสเหรียญครั้งเดียวต่อชุด</span>
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {state.sets.map(set => (
            <div key={set.setId} className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-white">{set.label}</p>
                <p className="text-xs text-zinc-400">{set.ownedCount}/{set.total}</p>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-pink-400"
                  style={{ width: `${set.total ? (set.ownedCount / set.total) * 100 : 0}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-zinc-500">
                {set.complete ? 'ครบชุดแล้ว' : `ครบชุดรับ +${set.bonusCoins} เหรียญ`}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-white">คอลเลกชันของฉัน</h2>
          <div className="flex gap-1.5">
            {([
              ['all', 'ทั้งหมด'],
              ['owned', 'มีแล้ว'],
              ['missing', 'ยังไม่มี'],
              ['wishlist', 'wishlist']
            ] as Array<[Filter, string]>).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                className={`rounded-full px-3 py-1 text-xs font-semibold cursor-pointer ${
                  filter === value
                    ? 'bg-white text-zinc-950'
                    : 'border border-white/15 text-zinc-300 hover:bg-white/10'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {visibleCards.length === 0 ? (
          <p className="mt-4 text-sm text-zinc-500">ยังไม่มีการ์ดในหมวดนี้ เปิดซองแรกกันเลย</p>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
            {visibleCards.map(card => {
              const rarity = rarityById[card.rarity];
              const owned = card.count > 0;
              return (
                <article
                  key={card.id}
                  className={`rounded-2xl border bg-white/[0.04] p-4 ${owned ? '' : 'opacity-55'}`}
                  style={{ borderColor: owned ? rarity?.color : 'rgba(255,255,255,0.1)' }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[11px] font-semibold" style={{ color: rarity?.color }}>
                      {rarity?.emoji} {rarity?.label}
                    </p>
                    <button
                      type="button"
                      aria-label={card.wishlist ? `เอา ${card.name} ออกจาก wishlist` : `ใส่ ${card.name} เข้า wishlist`}
                      disabled={Boolean(busy)}
                      onClick={() => toggleWishlist(card)}
                      className="cursor-pointer text-zinc-500 hover:text-pink-300 disabled:opacity-50"
                    >
                      <Heart className={`h-4 w-4 ${card.wishlist ? 'fill-pink-400 text-pink-400' : ''}`} />
                    </button>
                  </div>
                  <button
                    type="button"
                    onMouseEnter={() => { if (owned && card.image) { const preload = new Image(); preload.src = card.image; } }}
                    onFocus={() => { if (owned && card.image) { const preload = new Image(); preload.src = card.image; } }}
                    onClick={() => owned && setExpandedCard(card)}
                    aria-label={owned ? `ขยายการ์ด ${card.name}` : 'การ์ดที่ยังไม่มี'}
                    className="img-fallback-bg relative mb-3 block w-full overflow-hidden rounded-xl cursor-pointer"
                  >
                    <img
                      src={owned ? (card.image || CARD_BACK_URL) : CARD_BACK_URL}
                      alt={owned ? card.name : 'การ์ดที่ยังไม่มี'}
                      width={600}
                      height={840}
                      loading="lazy"
                      decoding="async"
                      onError={e => { if (!e.currentTarget.src.endsWith(CARD_BACK_URL)) e.currentTarget.src = CARD_BACK_URL; }}
                      className={`aspect-[5/7] w-full object-cover ${owned ? '' : 'opacity-45 grayscale'}`}
                    />
                    <span className="card-rarity-badge" style={{ background: rarity?.color || '#3f3f46' }}>
                      {rarity?.label}
                    </span>
                    <span className="absolute right-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-extrabold tabular-nums text-amber-200">
                      {rarity?.points ?? 0} แต้ม
                    </span>
                  </button>
                  <p className="mb-1 text-[11px] text-zinc-500">{card.artCode} · {card.typeLabel || card.role || 'การ์ดต้นฉบับ'}</p>
                  <h3 className="mt-1 text-base font-bold leading-5 text-white">
                    {owned ? card.name : '???'}
                  </h3>
                  <p className="mt-1 min-h-8 text-xs leading-4 text-zinc-400">
                    {owned ? card.flavor : 'ยังไม่เคยได้ใบนี้'}
                  </p>
                  <p className="mt-2 text-[11px] text-zinc-500">
                    ชุด{setLabel[card.set] || card.set}
                    {card.season ? ' · การ์ดประจำฤดู' : ''}
                    {!card.inPool && ' · ตอนนี้ไม่อยู่ในพูล'}
                    {owned && ` · มี ${card.count} ใบ`}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {expandedCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`การ์ด ${expandedCard.name}`}
          onClick={() => setExpandedCard(null)}
        >
          <div className="w-full max-w-sm" onClick={e => e.stopPropagation()}>
            <div className="img-fallback-bg relative overflow-hidden rounded-3xl">
              <img
                src={expandedCard.image || CARD_BACK_URL}
                alt={expandedCard.name}
                width={600}
                height={840}
                decoding="async"
                fetchPriority="high"
                onError={e => { if (!e.currentTarget.src.endsWith(CARD_BACK_URL)) e.currentTarget.src = CARD_BACK_URL; }}
                className="aspect-[5/7] w-full object-cover"
              />
              <span className="card-rarity-badge" style={{ background: rarityById[expandedCard.rarity]?.color || '#3f3f46' }}>
                {rarityById[expandedCard.rarity]?.label}
              </span>
              <span className="absolute right-3 top-3 rounded-full bg-black/70 px-2.5 py-1 text-xs font-extrabold tabular-nums text-amber-200">
                {rarityById[expandedCard.rarity]?.points ?? 0} แต้ม
              </span>
            </div>
            <p className="mt-3 text-center text-sm font-bold text-white">
              {expandedCard.name} · {expandedCard.artCode} · มี {expandedCard.count} ใบ
            </p>
            <p className="mt-1 text-center text-xs leading-5 text-zinc-400">{expandedCard.flavor}</p>
            <button
              type="button"
              onClick={() => setExpandedCard(null)}
              className="mx-auto mt-4 block rounded-full bg-white px-6 py-2 text-sm font-bold text-zinc-950 cursor-pointer"
            >
              ปิด
            </button>
          </div>
        </div>
      )}

      <footer className="mt-10 border-t border-white/10 pt-4 text-xs leading-6 text-zinc-500">
        <p>
          อัตราออกการ์ด:{' '}
          {state.rarities.map(r => `${r.label} ${r.rate}%`).join(' · ')}
          {' '}· ตัวนับการันตีนับเฉพาะใบที่ได้รับเข้าคลัง เปิดซองนับครบทุกใบ ดรอปนับเฉพาะใบที่เลือกเก็บ
          ไม่ได้ระดับหายากขึ้นไปติดกัน {config.pityLimit - 1} ใบ ใบถัดไป (ใบที่ {config.pityLimit}) การันตีหายากขึ้นไป
          ได้หายากขึ้นไปเมื่อไรตัวนับเริ่มใหม่ทันที
        </p>
        <p>
          เหรียญแสงดาวเป็นเหรียญในเกมอย่างเดียว แยกจากเงินจริงและกระเป๋าร้านค้า
          ถอนหรือแลกเป็นเงินจริงไม่ได้ และไม่มีการขายซองด้วยเงินจริง
          เล่นสลับกับคำสั่งบอทใน Discord ได้ ข้อมูลชุดเดียวกัน
        </p>
      </footer>
    </div>
  );
}
