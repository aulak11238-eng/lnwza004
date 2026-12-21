import { useCallback, useEffect, useRef, useState } from 'react';
import {
  X,
  Trophy,
  RotateCcw,
  Copy,
  Tag,
  CheckCircle2,
  Wallet,
  Volume2,
  VolumeX,
  Disc3,
  Grid2x2,
  Zap,
  Gift,
  Star,
  Play,
  Heart,
  Timer,
  ArrowLeft,
  ArrowRight,
  Shield,
  Crown,
  KeyRound,
  Ticket,
  Coins,
  Cat,
  Target,
  Ban,
  Flame
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type {
  ArcadeConfig,
  ArcadeMode,
  ArcadeSeasonData,
  MinigameLeaderEntry,
  MinigameReward,
  PlayerArcadeProfile
} from '../types';
import {
  SPIN_SLICES,
  clampLane,
  computeDashSpeed,
  computeMemoryScore,
  computeSpinTargetAngle,
  createInitialDashState,
  createShuffledMemoryDeck,
  generateMysteryChests,
  resolveDashCollision,
  type ChestOutcome,
  type DashEntityKind,
  type DashState,
  type MemoryCard
} from '../game/arcadeRules';
import { StarCatcherGame } from './StarCatcherGame';
import { playArcadeSfx } from '../utils/soundFx';

interface ArcadeHubModalProps {
  open: boolean;
  onClose: () => void;
  onApplyCoupon?: (code: string) => void;
}

const SESSION_KEY_STORAGE = 'meovv_minigame_session_v1';

function getOrCreateSessionKey(): string {
  try {
    const existing = localStorage.getItem(SESSION_KEY_STORAGE);
    if (existing && existing.length >= 8) return existing;
    const generated = `mg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(SESSION_KEY_STORAGE, generated);
    return generated;
  } catch {
    return `mg_${Date.now().toString(36)}`;
  }
}

const GAME_MODES: { id: ArcadeMode; label: string; subtitle: string; icon: typeof Disc3 }[] = [
  { id: 'lucky_spin', label: 'วงล้อนำโชค', subtitle: 'หมุนลุ้นคูปองและเครดิตทันใจ', icon: Disc3 },
  { id: 'memory_match', label: 'จับคู่การ์ด', subtitle: 'ทายคู่ไอคอนให้ไวใน 60 วิ', icon: Grid2x2 },
  { id: 'cyber_dash', label: 'วิ่ง 3 เลน', subtitle: 'หลบสิ่งกีดขวางเก็บเหรียญคอมโบ', icon: Zap },
  { id: 'mystery_chest', label: 'เปิดหีบสมบัติ', subtitle: 'เสี่ยงทายหีบ 1 ใน 3 รับโชค', icon: Gift },
  { id: 'star_catcher', label: 'เก็บดาว', subtitle: 'เลื่อนตะกร้ารับดาวและเพชร', icon: Star }
];

function MemoryIcon({ pairId }: { pairId: string }) {
  switch (pairId) {
    case 'cat':
      return <Cat className="w-6 h-6" />;
    case 'crown':
      return <Crown className="w-6 h-6" />;
    case 'key':
      return <KeyRound className="w-6 h-6" />;
    case 'shield':
      return <Shield className="w-6 h-6" />;
    case 'ticket':
      return <Ticket className="w-6 h-6" />;
    default:
      return <Coins className="w-6 h-6" />;
  }
}

function RewardBanner({
  reward,
  rewardError,
  needsDiscordLogin,
  onApplyCoupon,
  onCopy,
  onCloseModal
}: {
  reward: MinigameReward | null;
  rewardError: string;
  needsDiscordLogin: boolean;
  onApplyCoupon?: (code: string) => void;
  onCopy: (code: string) => void;
  onCloseModal: () => void;
}) {
  if (!reward && !rewardError) return null;
  if (rewardError) {
    return (
      <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 px-4 py-2.5 text-xs text-amber-200">
        {rewardError}
      </div>
    );
  }
  if (!reward) return null;
  return (
    <div className="rounded-2xl bg-white/[0.06] border border-white/15 p-3.5 space-y-2.5 text-xs">
      <div className="flex items-center justify-center gap-1.5 font-bold text-emerald-300">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>{reward.label}</span>
      </div>
      {reward.rewardCode && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-black/60 px-3 py-2 border border-white/10">
          <span className="font-mono font-extrabold text-amber-200">{reward.rewardCode}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onCopy(reward.rewardCode!)}
              className="btn-glass px-2.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              <span>คัดลอก</span>
            </button>
            {onApplyCoupon && (
              <button
                type="button"
                onClick={() => {
                  onApplyCoupon(reward.rewardCode!);
                  onCloseModal();
                }}
                className="btn-glow-white px-2.5 py-1 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
              >
                <Tag className="w-3 h-3" />
                <span>ใช้โค้ดนี้</span>
              </button>
            )}
          </div>
        </div>
      )}
      {reward.practiceOnly ? (
        <div className="text-[11px] text-amber-200/90">
          * รอบนี้บันทึกคะแนนขึ้นตารางอันดับเรียบร้อยแล้ว (ไม่ได้หักโควตารางวัลจริง)
        </div>
      ) : reward.walletCredited ? (
        <div className="text-[11px] text-emerald-200 inline-flex items-center gap-1.5">
          <Wallet className="w-3.5 h-3.5" />
          <span>โอนเข้ากระเป๋า Discord แล้ว +฿{reward.walletCredited}</span>
        </div>
      ) : needsDiscordLogin && reward.walletCredit > 0 ? (
        <div className="text-[11px] text-zinc-400">
          * เข้าสู่ระบบ Discord เพื่อรับโบนัสเงินเข้ากระเป๋า ฿{reward.walletCredit} อัตโนมัติ
        </div>
      ) : null}
      {reward.rewardCode && (reward.minSpend || reward.maxDiscount) ? (
        <div className="text-[10px] text-zinc-400">
          เงื่อนไขโค้ด: {reward.minSpend ? `ขั้นต่ำ ฿${reward.minSpend}` : 'ไม่มีขั้นต่ำ'}
          {reward.maxDiscount ? ` · ลดสูงสุด ฿${reward.maxDiscount}` : ''} · อายุ 7 วัน
        </div>
      ) : null}
      {typeof reward.remainingToday === 'number' && !reward.practiceOnly && (
        <div className="text-[10px] text-zinc-400">
          สิทธิ์รับรางวัลเหลือวันนี้ {reward.remainingToday}/{reward.dailyUserLimit || 5} รอบ
        </div>
      )}
    </div>
  );
}

export function ArcadeHubModal({ open, onClose, onApplyCoupon }: ArcadeHubModalProps) {
  const { auth, refreshWallet, addSavedCoupon, openAuthModal, showToast } = useApp();
  const [activeMode, setActiveMode] = useState<ArcadeMode>('lucky_spin');
  const [muted, setMuted] = useState(false);

  const [arcadeConfig, setArcadeConfig] = useState<ArcadeConfig>({
    enabled: true,
    dailyUserLimit: 5,
    dailyBudgetThb: 200,
    cooldownSeconds: 15,
    couponMinSpend: 40,
    couponMaxDiscount: 35,
    requireLoginForRewards: true
  });
  const [leaderboard, setLeaderboard] = useState<MinigameLeaderEntry[]>([]);
  const [seasonData, setSeasonData] = useState<ArcadeSeasonData | null>(null);
  const [playerProfile, setPlayerProfile] = useState<PlayerArcadeProfile | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [reward, setReward] = useState<MinigameReward | null>(null);
  const [rewardError, setRewardError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const playTokenRef = useRef<string>('');

  // 1. Lucky Spin state
  const [wheelAngle, setWheelAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [spinResultLabel, setSpinResultLabel] = useState('');
  const spinTimerRef = useRef<number | null>(null);

  // 2. Memory Match state
  const [memPhase, setMemPhase] = useState<'idle' | 'playing' | 'done'>('idle');
  const [memCards, setMemCards] = useState<MemoryCard[]>(() => createShuffledMemoryDeck());
  const [memPicked, setMemPicked] = useState<number[]>([]);
  const [memMoves, setMemMoves] = useState(0);
  const [memMatches, setMemMatches] = useState(0);
  const [memTimeLeft, setMemTimeLeft] = useState(60);
  const [memScore, setMemScore] = useState(0);
  const memLockRef = useRef(false);
  const memSubmittedRef = useRef(false);

  // 3. Mystery Chest state
  const [chests, setChests] = useState<ChestOutcome[]>(() => generateMysteryChests());
  const [pickedChestId, setPickedChestId] = useState<number | null>(null);

  // 4. Cyber Dash (3-lane runner) state
  const dashCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dashRafRef = useRef<number>(0);
  const dashStateRef = useRef<DashState>(createInitialDashState());
  const dashEntRef = useRef<{ id: number; lane: 0 | 1 | 2; y: number; kind: DashEntityKind }[]>([]);
  const dashSpawnAccumRef = useRef(0);
  const dashSubmittedRef = useRef(false);
  const [dashPhase, setDashPhase] = useState<'idle' | 'playing' | 'done'>('idle');
  const [dashHud, setDashHud] = useState<DashState>(() => createInitialDashState());

  const loadLeaderboard = useCallback(async (mode: ArcadeMode) => {
    try {
      const res = await fetch(`/api/minigame/leaderboard?mode=${encodeURIComponent(mode)}`);
      const data = await res.json();
      if (data?.ok && Array.isArray(data.leaderboard)) {
        setLeaderboard(data.leaderboard);
      }
    } catch {}
  }, []);

  const loadArcadeConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/minigame/config');
      const data = await res.json();
      if (data?.ok && data.config) {
        setArcadeConfig(data.config);
      }
    } catch {}
  }, []);

  const loadPlayerProfile = useCallback(async () => {
    try {
      const sk = getOrCreateSessionKey();
      const [meRes, seaRes] = await Promise.all([
        fetch(`/api/minigame/me?sessionKey=${encodeURIComponent(sk)}`, { credentials: 'include' }),
        fetch(`/api/minigame/season?sessionKey=${encodeURIComponent(sk)}`, { credentials: 'include' })
      ]);
      const [data, seaData] = await Promise.all([
        meRes.json().catch(() => null),
        seaRes.json().catch(() => null)
      ]);
      if (data?.ok && data.profile) {
        setPlayerProfile(data.profile);
        setCooldownLeft(Number(data.profile.cooldownRemainingSec || 0));
      }
      if (seaData?.ok && seaData.season) {
        setSeasonData(seaData.season);
      }
    } catch {}
  }, []);

  const requestPlayToken = useCallback(async (mode: ArcadeMode): Promise<string> => {
    playTokenRef.current = '';
    try {
      const res = await fetch('/api/minigame/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          sessionKey: getOrCreateSessionKey(),
          gameMode: mode
        })
      });
      const data = await res.json();
      if (data?.ok && data.playToken) {
        playTokenRef.current = String(data.playToken);
        return playTokenRef.current;
      }
    } catch {}
    return '';
  }, []);

  const submitResult = useCallback(
    async (
      mode: ArcadeMode,
      score: number,
      combo: number,
      extras?: { chosenChestIndex?: number; deferDisplay?: boolean }
    ): Promise<MinigameReward | null> => {
      setSubmitting(true);
      setRewardError('');
      try {
        const res = await fetch('/api/minigame/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            sessionKey: getOrCreateSessionKey(),
            gameMode: mode,
            score,
            combo,
            playToken: playTokenRef.current || '',
            chosenChestIndex: extras?.chosenChestIndex ?? 0
          })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setRewardError(data?.error || 'ส่งผลคะแนนไม่สำเร็จ');
          return null;
        }
        playTokenRef.current = '';
        if (Array.isArray(data.leaderboard)) setLeaderboard(data.leaderboard);
        if (!extras?.deferDisplay) {
          setReward(data.reward);
          if (data.reward?.walletCredited > 0) {
            await refreshWallet();
          }
          if (data.reward?.rewardCode) {
            addSavedCoupon({
              code: data.reward.rewardCode,
              label: data.reward.label || 'คูปองจาก meovv Arcade',
              source: 'arcade',
              discountValue: data.reward.rewardValue,
              minSpend: data.reward.minSpend,
              maxDiscount: data.reward.maxDiscount
            });
            showToast(`ได้รับโค้ดส่วนลด ${data.reward.rewardCode}`, 'success');
          } else if (!data.reward?.practiceOnly) {
            showToast(data.reward?.label || 'รับรางวัลสำเร็จ!', 'success');
          }
          playArcadeSfx('win', muted);
          void loadPlayerProfile();
        }
        return data.reward as MinigameReward;
      } catch {
        setRewardError('ไม่สามารถเชื่อมต่อเพื่อรับรางวัลได้ในขณะนี้');
        return null;
      } finally {
        setSubmitting(false);
      }
    },
    [addSavedCoupon, loadPlayerProfile, muted, refreshWallet, showToast]
  );

  const resetCurrentStates = useCallback(() => {
    if (spinTimerRef.current) {
      window.clearTimeout(spinTimerRef.current);
      spinTimerRef.current = null;
    }
    cancelAnimationFrame(dashRafRef.current);
    setSpinning(false);
    setReward(null);
    setRewardError('');
    setSpinResultLabel('');
    setMemPhase('idle');
    setMemPicked([]);
    memLockRef.current = false;
    memSubmittedRef.current = false;
    setPickedChestId(null);
    setChests(generateMysteryChests());
    setDashPhase('idle');
    dashSubmittedRef.current = false;
    dashStateRef.current = createInitialDashState();
    setDashHud(dashStateRef.current);
    dashEntRef.current = [];
  }, []);

  useEffect(() => {
    if (!open) {
      resetCurrentStates();
      return;
    }
    loadArcadeConfig();
    void loadPlayerProfile();
    if (activeMode !== 'star_catcher') {
      loadLeaderboard(activeMode);
    }
  }, [open, activeMode, loadArcadeConfig, loadLeaderboard, loadPlayerProfile, resetCurrentStates]);

  useEffect(() => {
    if (!open || cooldownLeft <= 0) return;
    const t = window.setInterval(() => {
      setCooldownLeft(prev => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [open, cooldownLeft]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleCopyCoupon = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      showToast(`คัดลอกโค้ด ${code} แล้ว`, 'success');
    } catch {}
  };

  /* --- 1. Server-Authoritative Lucky Spin Handler --- */
  const handleSpinWheel = async () => {
    if (spinning || submitting) return;
    setReward(null);
    setRewardError('');
    setSpinResultLabel('');
    const result = await submitResult('lucky_spin', 0, 0, { deferDisplay: true });
    if (!result) return;
    void loadPlayerProfile();
    const serverIdx = typeof result.spinOutcome?.sliceIndex === 'number' ? result.spinOutcome.sliceIndex : 0;
    const slice = SPIN_SLICES[serverIdx] || SPIN_SLICES[0];
    const nextAngle = computeSpinTargetAngle(wheelAngle, serverIdx, SPIN_SLICES.length, 5);
    setSpinning(true);
    setWheelAngle(nextAngle);
    playArcadeSfx('tick', muted);

    spinTimerRef.current = window.setTimeout(async () => {
      setSpinning(false);
      setSpinResultLabel(result.spinOutcome?.label || slice.label);
      setReward(result);
      if (result.walletCredited && result.walletCredited > 0) {
        await refreshWallet();
      }
      void loadPlayerProfile();
      if (result.rewardCode) {
        addSavedCoupon({
          code: result.rewardCode,
          label: result.label || 'คูปองจากวงล้อนำโชค',
          source: 'arcade',
          discountValue: result.rewardValue,
          minSpend: result.minSpend,
          maxDiscount: result.maxDiscount
        });
        showToast(`ได้รับโค้ดส่วนลด ${result.rewardCode}`, 'success');
      } else if (!result.practiceOnly) {
        showToast(result.label || 'รับรางวัลสำเร็จ!', 'success');
      }
      playArcadeSfx('win', muted);
    }, 3900);
  };

  /* --- 2. Memory Match Handlers --- */
  const startMemoryGame = () => {
    setReward(null);
    setRewardError('');
    setMemCards(createShuffledMemoryDeck());
    setMemPicked([]);
    setMemMoves(0);
    setMemMatches(0);
    setMemTimeLeft(60);
    setMemScore(0);
    memLockRef.current = false;
    memSubmittedRef.current = false;
    setMemPhase('playing');
    playArcadeSfx('click', muted);
    void requestPlayToken('memory_match');
  };

  useEffect(() => {
    if (!open || activeMode !== 'memory_match' || memPhase !== 'playing') return;
    const timer = window.setInterval(() => {
      setMemTimeLeft(prev => {
        if (prev <= 1) {
          window.clearInterval(timer);
          setMemPhase('done');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, activeMode, memPhase]);

  useEffect(() => {
    if (open && activeMode === 'memory_match' && memPhase === 'done' && memTimeLeft === 0 && !reward && !submitting && !memSubmittedRef.current) {
      memSubmittedRef.current = true;
      const score = computeMemoryScore(memMatches, memMoves, 0);
      setMemScore(score);
      void submitResult('memory_match', score, memMatches);
    }
  }, [open, activeMode, memPhase, memTimeLeft, memMatches, memMoves, reward, submitting, submitResult]);

  const handleFlipCard = (uid: number) => {
    if (memPhase !== 'playing' || memLockRef.current) return;
    const card = memCards.find(c => c.uid === uid);
    if (!card || card.flipped || card.matched) return;

    playArcadeSfx('click', muted);
    const updated = memCards.map(c => (c.uid === uid ? { ...c, flipped: true } : c));
    setMemCards(updated);

    const nextPicked = [...memPicked, uid];
    setMemPicked(nextPicked);

    if (nextPicked.length === 2) {
      const [idA, idB] = nextPicked;
      const cardA = updated.find(c => c.uid === idA);
      const cardB = updated.find(c => c.uid === idB);
      const nextMoves = memMoves + 1;
      setMemMoves(nextMoves);

      if (cardA && cardB && cardA.pairId === cardB.pairId) {
        playArcadeSfx('match', muted);
        const nextMatches = memMatches + 1;
        setMemMatches(nextMatches);
        setMemCards(prev =>
          prev.map(c => (c.uid === idA || c.uid === idB ? { ...c, matched: true } : c))
        );
        setMemPicked([]);

        if (nextMatches === 6 && !memSubmittedRef.current) {
          memSubmittedRef.current = true;
          const finalScore = computeMemoryScore(6, nextMoves, memTimeLeft);
          setMemScore(finalScore);
          setMemPhase('done');
          void submitResult('memory_match', finalScore, Math.max(6, 14 - nextMoves));
        }
      } else {
        memLockRef.current = true;
        window.setTimeout(() => {
          setMemCards(prev =>
            prev.map(c => (c.uid === idA || c.uid === idB ? { ...c, flipped: false } : c))
          );
          setMemPicked([]);
          memLockRef.current = false;
        }, 550);
      }
    }
  };

  /* --- 3. Server-Authoritative Mystery Chest Handler --- */
  const handlePickChest = async (chestIdx: number) => {
    if (pickedChestId !== null || submitting) return;
    playArcadeSfx('coin', muted);
    const result = await submitResult('mystery_chest', 0, 0, { chosenChestIndex: chestIdx });
    if (!result) return;
    if (result.chestOutcome?.chests) {
      setChests(result.chestOutcome.chests);
      setPickedChestId(result.chestOutcome.chosenChestIndex);
    } else {
      setPickedChestId(chestIdx);
    }
  };

  const resetChests = () => {
    setPickedChestId(null);
    setReward(null);
    setRewardError('');
    setChests(generateMysteryChests());
  };

  /* --- 4. Cyber Dash Loop & Controls --- */
  const moveDashLane = useCallback((delta: -1 | 1) => {
    if (dashPhase !== 'playing') return;
    const next = clampLane(dashStateRef.current.lane + delta);
    if (next !== dashStateRef.current.lane) {
      dashStateRef.current = { ...dashStateRef.current, lane: next };
      setDashHud(dashStateRef.current);
      playArcadeSfx('click', muted);
    }
  }, [dashPhase, muted]);

  const startDashGame = useCallback(() => {
    cancelAnimationFrame(dashRafRef.current);
    setReward(null);
    setRewardError('');
    const init = createInitialDashState();
    dashStateRef.current = init;
    setDashHud(init);
    dashEntRef.current = [];
    dashSpawnAccumRef.current = 0;
    dashSubmittedRef.current = false;
    setDashPhase('playing');
    playArcadeSfx('click', muted);
    void requestPlayToken('cyber_dash');
  }, [muted, requestPlayToken]);

  useEffect(() => {
    if (!open || activeMode !== 'cyber_dash' || dashPhase !== 'playing') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        moveDashLane(-1);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        moveDashLane(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, activeMode, dashPhase, moveDashLane]);

  useEffect(() => {
    if (!open || activeMode !== 'cyber_dash') {
      cancelAnimationFrame(dashRafRef.current);
      return;
    }
    const canvas = dashCanvasRef.current;
    if (!canvas) return;
    const W = 420;
    const H = 300;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const laneWidth = W / 3;
    const playerY = H - 46;
    let lastTs = performance.now();
    let hudSyncAccum = 0;
    let entId = 1;

    const renderDash = () => {
      ctx.fillStyle = '#07080d';
      ctx.fillRect(0, 0, W, H);

      // 3-lane track lines
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 12]);
      ctx.lineDashOffset = -(dashStateRef.current.elapsedSec * 140) % 24;
      for (let i = 1; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(laneWidth * i, 0);
        ctx.lineTo(laneWidth * i, H);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Draw entities
      for (const ent of dashEntRef.current) {
        const cx = ent.lane * laneWidth + laneWidth / 2;
        const cy = ent.y;
        if (ent.kind === 'coin') {
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath();
          ctx.arc(cx, cy, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#78350f';
          ctx.font = 'bold 11px monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('฿', cx, cy + 1);
        } else if (ent.kind === 'gem') {
          ctx.fillStyle = '#38bdf8';
          ctx.beginPath();
          ctx.moveTo(cx, cy - 14);
          ctx.lineTo(cx + 12, cy);
          ctx.lineTo(cx, cy + 14);
          ctx.lineTo(cx - 12, cy);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.roundRect(cx - 26, cy - 10, 52, 20, 6);
          ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('หลบ', cx, cy + 1);
        }
      }

      // Draw player runner capsule
      const px = dashStateRef.current.lane * laneWidth + laneWidth / 2;
      ctx.fillStyle = '#f472b6';
      ctx.beginPath();
      ctx.roundRect(px - 22, playerY - 14, 44, 28, 14);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('MEOVV', px, playerY + 1);
    };

    if (dashPhase !== 'playing') {
      renderDash();
      return;
    }

    const tick = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      const cur = dashStateRef.current;
      const nextElapsed = cur.elapsedSec + dt;
      const nextLeft = Math.max(0, cur.timeLeft - dt);
      dashStateRef.current = { ...cur, elapsedSec: nextElapsed, timeLeft: nextLeft };

      const speed = computeDashSpeed(nextElapsed);
      dashSpawnAccumRef.current += dt;
      const spawnInterval = Math.max(0.36, 0.72 - nextElapsed * 0.01);
      if (dashSpawnAccumRef.current >= spawnInterval) {
        dashSpawnAccumRef.current = 0;
        const lane = Math.floor(Math.random() * 3) as 0 | 1 | 2;
        const r = Math.random();
        // Gentle opening 1.4s without spikes
        const kind: DashEntityKind =
          nextElapsed > 1.4 && r < 0.34 ? 'spike' : r > 0.85 ? 'gem' : 'coin';
        dashEntRef.current.push({ id: entId++, lane, y: -18, kind });
      }

      const remaining: typeof dashEntRef.current = [];
      for (const ent of dashEntRef.current) {
        ent.y += speed * dt;
        const hitPlayer =
          ent.lane === dashStateRef.current.lane && Math.abs(ent.y - playerY) < 22;
        if (hitPlayer) {
          const after = resolveDashCollision(dashStateRef.current, ent.kind);
          dashStateRef.current = after;
          setDashHud(after);
          if (ent.kind === 'spike') {
            playArcadeSfx('hurt', muted);
          } else {
            playArcadeSfx('coin', muted);
          }
        } else if (ent.y < H + 24) {
          remaining.push(ent);
        }
      }
      dashEntRef.current = remaining;

      hudSyncAccum += dt;
      if (hudSyncAccum >= 0.15) {
        hudSyncAccum = 0;
        setDashHud({ ...dashStateRef.current });
      }

      renderDash();

      if (dashStateRef.current.finished || dashStateRef.current.timeLeft <= 0) {
        const finalSt = { ...dashStateRef.current, finished: true };
        dashStateRef.current = finalSt;
        setDashHud(finalSt);
        setDashPhase('done');
        if (!dashSubmittedRef.current) {
          dashSubmittedRef.current = true;
          void submitResult('cyber_dash', finalSt.score, finalSt.bestCombo);
        }
        return;
      }

      dashRafRef.current = requestAnimationFrame(tick);
    };

    dashRafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(dashRafRef.current);
  }, [open, activeMode, dashPhase, muted, submitResult]);

  if (!open) return null;

  const activeMeta = GAME_MODES.find(m => m.id === activeMode) || GAME_MODES[0];

  // Build conic gradient string for SVG/CSS Lucky Spin wheel
  const sliceCount = SPIN_SLICES.length;
  const sliceDeg = 360 / sliceCount;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-3 sm:p-6 bg-black/80 overflow-y-auto"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-[#0e1017] border border-white/15 shadow-[0_28px_68px_rgba(0,0,0,0.75)] w-full max-w-5xl rounded-[28px] p-4 sm:p-6 space-y-4 mt-2 sm:mt-4 mb-6">
        {/* Header Bar */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold text-white">
              มินิเกมรับคูปองและเครดิตเข้ากระเป๋า
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">{activeMeta.subtitle}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMuted(v => !v)}
              aria-label={muted ? 'เปิดเสียงเอฟเฟกต์' : 'ปิดเสียงเอฟเฟกต์'}
              className="btn-glass w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-zinc-400" /> : <Volume2 className="w-4 h-4 text-white" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดหน้าต่างมินิเกม"
              className="btn-glass w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Upfront Login / Maintenance / Ban / Live Quota Banner */}
        {!arcadeConfig.enabled ? (
          <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span>ระบบมินิเกมปิดปรับปรุงชั่วคราวโดยแอดมิน กรุณากลับมาเล่นใหม่ภายหลังนะครับ</span>
          </div>
        ) : playerProfile?.banned ? (
          <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 px-4 py-2.5 text-xs text-rose-200 flex items-center gap-2">
            <Ban className="w-4 h-4 shrink-0" />
            <span>บัญชีนี้ถูกระงับสิทธิ์รับรางวัลชั่วคราว ({playerProfile.banReason || 'ติดต่อแอดมิน'}) — ยังเล่นเก็บอันดับได้ปกติ</span>
          </div>
        ) : !auth?.authenticated && arcadeConfig.requireLoginForRewards ? (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-400/30 px-4 py-2.5 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>โหมดจำลอง:</strong> เล่นได้เลย แต่ยังไม่มีเงินจริงเข้ากระเป๋าและไม่ได้คูปองจริง เข้าสู่ระบบ Discord ก่อนเล่นเพื่อรับเงินและคูปองส่วนลดข้ามเครื่อง
            </span>
            <button
              type="button"
              onClick={() => openAuthModal('เข้าสู่ระบบ Discord เพื่อรับรางวัลจาก meovv Arcade')}
              className="btn-glow-white px-3.5 py-1.5 rounded-full text-[11px] font-extrabold cursor-pointer shrink-0"
            >
              เข้าสู่ระบบ Discord
            </button>
          </div>
        ) : playerProfile ? (
          <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 font-bold text-white">
                <Flame className="w-3.5 h-3.5 text-amber-300" />
                <span>{playerProfile.rank.label}</span>
              </span>
              <span className="text-[11px] text-zinc-400 font-mono">
                Arcade Rank: {playerProfile.rank.xp} XP
                {playerProfile.rank.nextXp ? ` / ${playerProfile.rank.nextXp}` : ' (MAX)'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-mono tabular-nums">
              <span className={playerProfile.remainingToday > 0 ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
                สิทธิ์วันนี้ {playerProfile.remainingToday}/{playerProfile.dailyUserLimit} รอบ
              </span>
              {cooldownLeft > 0 && (
                <span className="text-sky-300 font-semibold">· รออีก {cooldownLeft} วิ</span>
              )}
            </div>
          </div>
        ) : null}

        {/* 5-Game Selector Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {GAME_MODES.map(mode => {
            const Icon = mode.icon;
            const active = activeMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => {
                  resetCurrentStates();
                  setActiveMode(mode.id);
                }}
                className={`px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-white text-zinc-950 shadow'
                    : 'bg-white/[0.06] border border-white/10 text-zinc-200 hover:bg-white/[0.12]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{mode.label}</span>
              </button>
            );
          })}
        </div>

        {/* Game Body */}
        {activeMode === 'star_catcher' ? (
          <StarCatcherGame
            open={open && activeMode === 'star_catcher'}
            embedded
            onClose={onClose}
            onApplyCoupon={onApplyCoupon}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Arena */}
            <div className="lg:col-span-8 space-y-3">
              {/* 1. LUCKY SPIN */}
              {activeMode === 'lucky_spin' && (
                <div className="rounded-3xl bg-[#07080d] border border-white/15 p-5 sm:p-6 flex flex-col items-center space-y-5">
                  <div className="relative flex items-center justify-center">
                    {/* Top Pointer */}
                    <div
                      aria-hidden="true"
                      className="absolute -top-3 z-20 w-0 h-0 border-l-[10px] border-r-[10px] border-t-[18px] border-l-transparent border-r-transparent border-t-white drop-shadow"
                    />
                    <div
                      className="w-64 h-64 sm:w-72 sm:h-72 rounded-full border-4 border-white/25 shadow-[0_0_40px_rgba(0,0,0,0.65)] overflow-hidden relative"
                      style={{
                        transform: `rotate(${wheelAngle}deg)`,
                        transition: spinning ? 'transform 3.8s cubic-bezier(0.16, 1, 0.3, 1)' : 'none'
                      }}
                    >
                      <svg viewBox="-100 -100 200 200" className="w-full h-full">
                        {SPIN_SLICES.map((slice, idx) => {
                          const startDeg = idx * sliceDeg - 90;
                          const endDeg = startDeg + sliceDeg;
                          const startRad = (startDeg * Math.PI) / 180;
                          const endRad = (endDeg * Math.PI) / 180;
                          const x1 = Math.cos(startRad) * 100;
                          const y1 = Math.sin(startRad) * 100;
                          const x2 = Math.cos(endRad) * 100;
                          const y2 = Math.sin(endRad) * 100;
                          const midRad = ((startDeg + sliceDeg / 2) * Math.PI) / 180;
                          const tx = Math.cos(midRad) * 62;
                          const ty = Math.sin(midRad) * 62;
                          return (
                            <g key={slice.id}>
                              <path
                                d={`M 0 0 L ${x1} ${y1} A 100 100 0 0 1 ${x2} ${y2} Z`}
                                fill={slice.color}
                                stroke="rgba(10,10,14,0.6)"
                                strokeWidth="1.5"
                              />
                              <text
                                x={tx}
                                y={ty}
                                fill="#ffffff"
                                fontSize="10"
                                fontWeight="800"
                                textAnchor="middle"
                                dominantBaseline="middle"
                                transform={`rotate(${startDeg + sliceDeg / 2 + 90}, ${tx}, ${ty})`}
                              >
                                {slice.shortLabel}
                              </text>
                            </g>
                          );
                        })}
                        <circle cx="0" cy="0" r="18" fill="#18181b" stroke="#ffffff" strokeWidth="3" />
                      </svg>
                    </div>
                  </div>

                  {spinResultLabel && (
                    <div className="text-sm font-extrabold text-amber-200 text-center">
                      ผลหมุนวงล้อ: {spinResultLabel}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={spinning || submitting || cooldownLeft > 0 || !arcadeConfig.enabled}
                    onClick={handleSpinWheel}
                    className="btn-glow-white px-7 py-3 rounded-full text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Disc3 className={`w-4 h-4 ${spinning ? 'animate-spin' : ''}`} />
                    <span>
                      {spinning
                        ? 'กำลังหมุนวงล้อ...'
                        : submitting
                          ? 'กำลังบันทึกรางวัล...'
                          : cooldownLeft > 0
                            ? `รออีก ${cooldownLeft} วิ`
                            : 'หมุนวงล้อเลย'}
                    </span>
                  </button>

                  <RewardBanner
                    reward={reward}
                    rewardError={rewardError}
                    needsDiscordLogin={!auth?.authenticated}
                    onApplyCoupon={onApplyCoupon}
                    onCopy={handleCopyCoupon}
                    onCloseModal={onClose}
                  />
                </div>
              )}

              {/* 2. MEMORY MATCH */}
              {activeMode === 'memory_match' && (
                <div className="rounded-3xl bg-[#07080d] border border-white/15 p-4 sm:p-5 space-y-4">
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3 py-2">
                      <div className="text-[10px] text-zinc-400">จับคู่แล้ว</div>
                      <div className="font-mono font-extrabold text-base text-white tabular-nums">{memMatches}/6</div>
                    </div>
                    <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3 py-2">
                      <div className="text-[10px] text-zinc-400">จำนวนครั้งเปิด</div>
                      <div className="font-mono font-extrabold text-base text-amber-200 tabular-nums">{memMoves}</div>
                    </div>
                    <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3 py-2">
                      <div className="text-[10px] text-zinc-400">เวลาเหลือ</div>
                      <div className="font-mono font-extrabold text-base text-sky-200 tabular-nums">{memTimeLeft}s</div>
                    </div>
                  </div>

                  {memPhase === 'idle' ? (
                    <div className="py-10 text-center space-y-3">
                      <div className="text-base font-extrabold text-white">
                        จับคู่การ์ด 6 คู่ให้เร็วและเปิดน้อยครั้งที่สุด
                      </div>
                      <p className="text-xs text-zinc-400 max-w-sm mx-auto">
                        จับคู่ครบไวและใช้จำนวนครั้งน้อย จะได้โบนัสคะแนนสูงถึงระดับแจ็กพอต ลด 15%
                      </p>
                      <button
                        type="button"
                        onClick={startMemoryGame}
                        className="btn-glow-white px-7 py-3 rounded-full text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        <span>เริ่มจับคู่การ์ด</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                      {memCards.map(card => {
                        const revealed = card.flipped || card.matched;
                        return (
                          <button
                            key={card.uid}
                            type="button"
                            disabled={memPhase !== 'playing' || revealed}
                            onClick={() => handleFlipCard(card.uid)}
                            className={`min-h-[76px] sm:min-h-[84px] rounded-2xl border flex flex-col items-center justify-center gap-1 p-2 transition-transform cursor-pointer ${
                              card.matched
                                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                                : revealed
                                  ? 'bg-white text-zinc-950 border-white scale-[0.98]'
                                  : 'bg-white/[0.06] border-white/15 text-zinc-300 hover:bg-white/[0.12]'
                            }`}
                          >
                            {revealed ? (
                              <>
                                <span style={{ color: card.matched ? undefined : card.accent }}>
                                  <MemoryIcon pairId={card.pairId} />
                                </span>
                                <span className="text-[11px] font-bold">{card.label}</span>
                              </>
                            ) : (
                              <span className="text-xs font-extrabold tracking-widest text-zinc-400">meovv</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {memPhase === 'done' && (
                    <div className="space-y-3 pt-1 text-center">
                      <div className="text-sm font-extrabold text-white">
                        จบรอบ! ทำได้ <span className="font-mono text-amber-300">{memScore}</span> แต้ม
                      </div>
                      <RewardBanner
                        reward={reward}
                        rewardError={rewardError}
                        needsDiscordLogin={!auth?.authenticated}
                        onApplyCoupon={onApplyCoupon}
                        onCopy={handleCopyCoupon}
                        onCloseModal={onClose}
                      />
                      <button
                        type="button"
                        onClick={startMemoryGame}
                        className="btn-glow-white px-6 py-2.5 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>เล่นรอบใหม่</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 3. CYBER DASH (3-LANE RUNNER) */}
              {activeMode === 'cyber_dash' && (
                <div className="rounded-3xl bg-[#07080d] border border-white/15 p-4 sm:p-5 space-y-3">
                  <div className="grid grid-cols-4 gap-2 text-xs">
                    <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3 py-2">
                      <div className="text-[10px] text-zinc-400">คะแนน</div>
                      <div className="font-mono font-extrabold text-base text-white tabular-nums">{dashHud.score}</div>
                    </div>
                    <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3 py-2">
                      <div className="text-[10px] text-zinc-400">คอมโบ</div>
                      <div className="font-mono font-extrabold text-base text-amber-300 tabular-nums">{dashHud.combo}x</div>
                    </div>
                    <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3 py-2">
                      <div className="text-[10px] text-zinc-400 inline-flex items-center gap-1">
                        <Heart className="w-3 h-3 text-rose-400" />
                        <span>หัวใจ</span>
                      </div>
                      <div className="font-mono font-extrabold text-base text-rose-300 tabular-nums">{dashHud.lives}</div>
                    </div>
                    <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3 py-2">
                      <div className="text-[10px] text-zinc-400 inline-flex items-center gap-1">
                        <Timer className="w-3 h-3 text-sky-300" />
                        <span>เวลา</span>
                      </div>
                      <div className="font-mono font-extrabold text-base text-sky-200 tabular-nums">
                        {Math.ceil(dashHud.timeLeft)}s
                      </div>
                    </div>
                  </div>

                  <div className="relative rounded-2xl overflow-hidden border border-white/15 bg-[#07080d] aspect-[420/300]">
                    <canvas
                      ref={dashCanvasRef}
                      onClick={e => {
                        if (dashPhase !== 'playing') return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const relX = e.clientX - rect.left;
                        const clickedLane = Math.min(2, Math.max(0, Math.floor((relX / rect.width) * 3))) as 0 | 1 | 2;
                        dashStateRef.current = { ...dashStateRef.current, lane: clickedLane };
                        setDashHud(dashStateRef.current);
                      }}
                      className="w-full h-full block touch-none select-none cursor-pointer"
                    />
                    {dashPhase === 'idle' && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center bg-black/80 space-y-3">
                        <div className="text-base font-extrabold text-white">วิ่งเก็บเหรียญ 3 เลน (32 วินาที)</div>
                        <p className="text-xs text-zinc-300 max-w-xs">
                          กดลูกศร ซ้าย/ขวา (A/D) หรือแตะปุ่มด้านล่างเพื่อย้ายเลน เก็บเหรียญและเพชร หลบแผงกั้นสีแดง
                        </p>
                        <button
                          type="button"
                          onClick={startDashGame}
                          className="btn-glow-white px-7 py-2.5 rounded-full text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current" />
                          <span>เริ่มวิ่งเลย</span>
                        </button>
                      </div>
                    )}
                    {dashPhase === 'done' && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center bg-black/85 space-y-3">
                        <div className="text-xl font-extrabold font-mono text-white">{dashHud.score} แต้ม</div>
                        <p className="text-xs text-zinc-300">คอมโบสูงสุด {dashHud.bestCombo}x</p>
                        <RewardBanner
                          reward={reward}
                          rewardError={rewardError}
                          needsDiscordLogin={!auth?.authenticated}
                          onApplyCoupon={onApplyCoupon}
                          onCopy={handleCopyCoupon}
                          onCloseModal={onClose}
                        />
                        <button
                          type="button"
                          onClick={startDashGame}
                          className="btn-glow-white px-6 py-2.5 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>วิ่งรอบใหม่</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Touch / Desktop Lane Switch Buttons */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={dashPhase !== 'playing'}
                      onClick={() => moveDashLane(-1)}
                      className="btn-glass h-11 rounded-2xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>ย้ายซ้าย</span>
                    </button>
                    <button
                      type="button"
                      disabled={dashPhase !== 'playing'}
                      onClick={() => moveDashLane(1)}
                      className="btn-glass h-11 rounded-2xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
                    >
                      <span>ย้ายขวา</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* 4. MYSTERY CHEST */}
              {activeMode === 'mystery_chest' && (
                <div className="rounded-3xl bg-[#07080d] border border-white/15 p-5 sm:p-6 space-y-5 text-center">
                  <div className="space-y-1">
                    <div className="text-base font-extrabold text-white">เลือกเปิดหีบสมบัติ 1 ใน 3 ใบ</div>
                    <p className="text-xs text-zinc-400">
                      ทุกหีบมีรางวัลแน่นอน ตั้งแต่เครดิต ฿1–฿2 ไปจนถึงโค้ดลด 10% + ฿2 (สุ่มโดยระบบกลาง)
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {chests.map((chest, idx) => {
                      const opened = pickedChestId !== null;
                      const isChosen = pickedChestId === chest.id;
                      const toneBorder =
                        chest.tone === 'gold'
                          ? 'border-amber-400/75 bg-[#231d11]'
                          : chest.tone === 'pink'
                            ? 'border-rose-400/75 bg-[#24131d]'
                            : 'border-sky-400/75 bg-[#101e29]';
                      return (
                        <button
                          key={chest.id}
                          type="button"
                          disabled={opened || submitting || cooldownLeft > 0 || !arcadeConfig.enabled}
                          onClick={() => handlePickChest(idx)}
                          className={`min-h-[132px] rounded-2xl border p-4 flex flex-col items-center justify-center gap-2 ${
                            opened
                              ? isChosen
                                ? `${toneBorder} ring-2 ring-white/25 cursor-default`
                                : 'border-white/10 bg-[#141720] text-zinc-400 cursor-default'
                              : cooldownLeft > 0 || !arcadeConfig.enabled
                                ? 'border-white/10 bg-[#141720] text-zinc-400 cursor-not-allowed'
                                : 'border-white/15 bg-[#171a24] hover:bg-[#202432] cursor-pointer'
                          }`}
                        >
                          <Gift className={`w-8 h-8 ${isChosen ? 'text-amber-300' : opened ? 'text-zinc-500' : 'text-white'}`} />
                          {opened ? (
                            <>
                              <div className={`text-xs font-extrabold ${isChosen ? 'text-white' : 'text-zinc-300'}`}>
                                {chest.tierLabel}
                              </div>
                              <div className={`text-[11px] font-mono font-bold ${isChosen ? 'text-amber-200' : 'text-zinc-400'}`}>
                                {chest.rewardBadge}
                              </div>
                              {isChosen && (
                                <span className="text-[10px] font-bold text-emerald-300">ใบที่คุณเลือก</span>
                              )}
                            </>
                          ) : (
                            <div className="text-xs font-bold text-white">หีบหมายเลข {idx + 1}</div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <RewardBanner
                    reward={reward}
                    rewardError={rewardError}
                    needsDiscordLogin={!auth?.authenticated}
                    onApplyCoupon={onApplyCoupon}
                    onCopy={handleCopyCoupon}
                    onCloseModal={onClose}
                  />

                  {pickedChestId !== null && (
                    <button
                      type="button"
                      onClick={resetChests}
                      className="btn-glow-white px-6 py-2.5 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>สับหีบเล่นอีกรอบ</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Right Sidebar: Weekly Season Podium, Daily Missions, Mode Leaderboard & Rewards Guide */}
            <div className="lg:col-span-4 space-y-3">
              {seasonData && (
                <div className="rounded-2xl bg-gradient-to-br from-[#1f1629] via-[#131521] to-[#101c28] border border-amber-400/25 p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-amber-200 inline-flex items-center gap-1.5">
                        <Crown className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        <span className="truncate">{seasonData.config.title}</span>
                      </div>
                      <div className="text-[10px] font-mono text-zinc-400 mt-0.5">
                        ซีซัน {seasonData.seasonKey}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-[11px]">
                    {seasonData.podium.length === 0 ? (
                      <div className="text-[11px] text-zinc-400 py-1">
                        ยังไม่มีคะแนนสัปดาห์นี้ — เริ่มเล่นเพื่อขึ้นแท่น #1 รับ {seasonData.config.firstPrizeLabel}
                      </div>
                    ) : (
                      seasonData.podium.map(entry => (
                        <div
                          key={entry.rank}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border ${
                            entry.rank === 1
                              ? 'bg-amber-500/15 border-amber-400/40'
                              : entry.rank === 2
                                ? 'bg-zinc-400/10 border-zinc-300/25'
                                : 'bg-orange-500/10 border-orange-400/25'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-bold text-white">
                              <span className="font-mono text-amber-300">#{entry.rank}</span>
                              <span className="truncate">{entry.isSelf ? `${entry.label} (คุณ)` : entry.label}</span>
                            </div>
                            <div className="text-[9px] text-zinc-300 truncate">{entry.prizeLabel}</div>
                          </div>
                          <span className="font-mono font-extrabold text-emerald-300 tabular-nums shrink-0">
                            {entry.totalScore}
                          </span>
                        </div>
                      ))
                    )}
                  </div>

                  {seasonData.myEntry && (
                    <div className="pt-1.5 border-t border-white/10 flex items-center justify-between text-[10px] font-mono text-zinc-300">
                      <span>อันดับของคุณ: #{seasonData.myEntry.rank}</span>
                      <span className="text-sky-300">{seasonData.myEntry.totalScore} แต้มรวม</span>
                    </div>
                  )}
                </div>
              )}

              {playerProfile && (
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-bold text-white">
                    <span className="inline-flex items-center gap-1.5">
                      <Target className="w-4 h-4 text-emerald-300" />
                      <span>ภารกิจประจำวัน</span>
                    </span>
                    <span className="text-[10px] font-mono text-zinc-400">
                      {playerProfile.missions.filter(m => m.done).length}/{playerProfile.missions.length}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-black/50 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-[width]"
                      style={{
                        width: `${Math.round(
                          (playerProfile.missions.filter(m => m.done).length / Math.max(1, playerProfile.missions.length)) * 100
                        )}%`
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    {playerProfile.missions.map(m => (
                      <div key={m.id} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className={`truncate ${m.done ? 'text-emerald-300 line-through' : 'text-zinc-200'}`}>
                          {m.done ? '✓ ' : ''}
                          {m.title}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-400 shrink-0 tabular-nums">
                          {m.current}/{m.target}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-white">
                  <span className="inline-flex items-center gap-1.5">
                    <Trophy className="w-4 h-4 text-amber-300" />
                    <span>อันดับคะแนนโหมดนี้</span>
                  </span>
                  <span className="text-[10px] text-zinc-400">Top 10</span>
                </div>
                {leaderboard.length === 0 ? (
                  <p className="text-[11px] text-zinc-400">ยังไม่มีสถิติ — เล่นรอบแรกเพื่อขึ้นอันดับ 1 เลย!</p>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {leaderboard.map(entry => (
                      <div
                        key={`${entry.rank}-${entry.label}-${entry.bestScore}`}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/35 border border-white/[0.07] text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-bold text-amber-300 w-5">#{entry.rank}</span>
                          <span className="text-white truncate">{entry.label}</span>
                        </div>
                        <span className="font-mono font-extrabold text-emerald-300 tabular-nums">
                          {entry.bestScore}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2 text-[11px] text-zinc-300">
                <div className="font-bold text-white text-xs">ตารางรางวัลและเงื่อนไข</div>
                <div className="flex justify-between">
                  <span>วงล้อ / เปิดหีบ (สุ่มระบบกลาง)</span>
                  <span className="text-sky-300 font-mono tabular-nums">฿1–฿2 / ลด 10%</span>
                </div>
                <div className="flex justify-between">
                  <span>เกมฝีมือ 0–89 แต้ม</span>
                  <span className="text-emerald-300 font-mono tabular-nums">+฿1</span>
                </div>
                <div className="flex justify-between">
                  <span>เกมฝีมือ 90–219 แต้ม</span>
                  <span className="text-emerald-300 font-mono tabular-nums">+฿2</span>
                </div>
                <div className="flex justify-between">
                  <span>เกมฝีมือ 220–449 แต้ม</span>
                  <span className="text-amber-300 font-mono tabular-nums">ลด 10% + ฿3</span>
                </div>
                <div className="flex justify-between">
                  <span>เกมฝีมือ 450+ (Jackpot)</span>
                  <span className="text-rose-300 font-mono tabular-nums">ลด 15% + ฿5</span>
                </div>
                <p className="pt-1 border-t border-white/[0.08] text-[10px] text-zinc-400">
                  * จำกัด {arcadeConfig.dailyUserLimit} รอบ/วัน · คูปองขั้นต่ำ ฿{arcadeConfig.couponMinSpend} ลดสูงสุด ฿{arcadeConfig.couponMaxDiscount} (เกมเสี่ยงทายสูงสุด ฿25)
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
