import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Trophy,
  Sparkles,
  Heart,
  Timer,
  Play,
  RotateCcw,
  Copy,
  Tag,
  X,
  CheckCircle2,
  Wallet
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { MinigameLeaderEntry, MinigameReward } from '../types';
import {
  clampPlayerPosition,
  createInitialCatchState,
  estimateRewardPreview,
  resolveCatchCollision,
  type CatchState,
  type FallingItem,
  type FallingKind
} from '../game/starCatcherRules';

interface StarCatcherGameProps {
  open: boolean;
  onClose: () => void;
  onApplyCoupon?: (code: string) => void;
  embedded?: boolean;
  onRewardEarned?: (reward: MinigameReward) => void;
}

interface FloatingParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

const ARENA_W = 540;
const ARENA_H = 380;
const PLAYER_Y = ARENA_H - 36;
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

export function StarCatcherGame({ open, onClose, onApplyCoupon, embedded = false, onRewardEarned }: StarCatcherGameProps) {
  const { auth, refreshWallet, addSavedCoupon, showToast } = useApp();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number>(0);
  const playTokenRef = useRef<string>('');
  const stateRef = useRef<CatchState>(createInitialCatchState(ARENA_W));
  const itemsRef = useRef<FallingItem[]>([]);
  const particlesRef = useRef<FloatingParticle[]>([]);
  const textsRef = useRef<FloatingText[]>([]);
  const keysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const pointerXRef = useRef<number | null>(null);
  const spawnAccumRef = useRef<number>(0);
  const prevHudSyncRef = useRef<number>(0);
  const submittedRef = useRef<boolean>(false);

  const [phase, setPhase] = useState<'idle' | 'playing' | 'submitting' | 'finished'>('idle');
  const [hud, setHud] = useState<CatchState>(() => createInitialCatchState(ARENA_W));
  const [reward, setReward] = useState<MinigameReward | null>(null);
  const [rewardError, setRewardError] = useState('');
  const [leaderboard, setLeaderboard] = useState<MinigameLeaderEntry[]>([]);

  const loadLeaderboard = useCallback(async () => {
    try {
      const res = await fetch('/api/minigame/leaderboard');
      const data = await res.json();
      if (data?.ok && Array.isArray(data.leaderboard)) {
        setLeaderboard(data.leaderboard);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (!open) {
      cancelAnimationFrame(rafRef.current);
      submittedRef.current = false;
      return;
    }
    loadLeaderboard();
    submittedRef.current = false;
    setPhase('idle');
    setReward(null);
    setRewardError('');
    stateRef.current = createInitialCatchState(ARENA_W);
    setHud(stateRef.current);
    itemsRef.current = [];
    particlesRef.current = [];
    textsRef.current = [];
  }, [open, loadLeaderboard]);

  const submitRoundResult = useCallback(
    async (finalState: CatchState) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setPhase('submitting');
      setRewardError('');
      try {
        const res = await fetch('/api/minigame/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            sessionKey: getOrCreateSessionKey(),
            gameMode: 'star_catcher',
            score: finalState.score,
            combo: finalState.bestCombo,
            playToken: playTokenRef.current || ''
          })
        });
        const data = await res.json();
        playTokenRef.current = '';
        if (!res.ok || !data.ok) {
          setRewardError(data?.error || 'ส่งผลคะแนนไม่สำเร็จ');
        } else {
          setReward(data.reward);
          if (Array.isArray(data.leaderboard)) setLeaderboard(data.leaderboard);
          if (onRewardEarned && data.reward) onRewardEarned(data.reward);
          if (data.reward?.walletCredited > 0) {
            await refreshWallet();
          }
          if (data.reward?.rewardCode) {
            addSavedCoupon({
              code: data.reward.rewardCode,
              label: data.reward.label || 'คูปองจากเกมเก็บดาว',
              source: 'arcade',
              discountValue: data.reward.rewardValue,
              minSpend: data.reward.minSpend,
              maxDiscount: data.reward.maxDiscount
            });
            showToast(`ได้รับโค้ดส่วนลด ${data.reward.rewardCode}`, 'success');
          } else {
            showToast(
              data.reward?.practiceOnly
                ? data.reward.label || `จบรอบ! ทำได้ ${finalState.score} คะแนน`
                : `จบรอบ! ทำได้ ${finalState.score} คะแนน`,
              'success'
            );
          }
        }
      } catch {
        setRewardError('ไม่สามารถเชื่อมต่อเพื่อรับรางวัลได้ในขณะนี้');
      } finally {
        setPhase('finished');
      }
    },
    [addSavedCoupon, onRewardEarned, refreshWallet, showToast]
  );

  const startRound = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    const init = createInitialCatchState(ARENA_W);
    stateRef.current = init;
    setHud(init);
    itemsRef.current = [];
    particlesRef.current = [];
    textsRef.current = [];
    spawnAccumRef.current = 0.25;
    pointerXRef.current = null;
    playTokenRef.current = '';
    submittedRef.current = false;
    setReward(null);
    setRewardError('');
    setPhase('playing');
    fetch('/api/minigame/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        sessionKey: getOrCreateSessionKey(),
        gameMode: 'star_catcher'
      })
    })
      .then(r => r.json())
      .then(d => {
        if (d?.ok && d.playToken) playTokenRef.current = String(d.playToken);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!open || phase !== 'playing') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        keysRef.current.left = true;
      }
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        keysRef.current.right = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keysRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keysRef.current.right = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      keysRef.current = { left: false, right: false };
    };
  }, [open, phase]);

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = ARENA_W * dpr;
    canvas.height = ARENA_H * dpr;

    let lastTs = performance.now();

    const spawnBurst = (x: number, y: number, color: string, count = 10) => {
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const speed = 55 + Math.random() * 140;
        particlesRef.current.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 20,
          life: 0.48,
          maxLife: 0.48,
          color,
          size: 2.5 + Math.random() * 2.5
        });
      }
    };

    const drawFrame = () => {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, ARENA_W, ARENA_H);

      // Night sky radial gradient background
      const bg = ctx.createRadialGradient(ARENA_W / 2, 40, 20, ARENA_W / 2, ARENA_H / 2, ARENA_W * 0.85);
      bg.addColorStop(0, '#1e1633');
      bg.addColorStop(0.55, '#0b0c14');
      bg.addColorStop(1, '#050507');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);

      // Subtle arena grid horizon
      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      ctx.lineWidth = 1;
      for (let gx = 45; gx < ARENA_W; gx += 45) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, ARENA_H);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(0, PLAYER_Y + 14);
      ctx.lineTo(ARENA_W, PLAYER_Y + 14);
      ctx.strokeStyle = 'rgba(244,114,182,0.18)';
      ctx.stroke();

      // Falling items
      for (const it of itemsRef.current) {
        if (!it.active) continue;
        ctx.save();
        ctx.translate(it.x, it.y);
        ctx.rotate(it.rot);

        if (it.kind === 'bomb') {
          ctx.fillStyle = '#ef4444';
          ctx.shadowColor = 'rgba(239,68,68,0.65)';
          ctx.shadowBlur = 12;
          ctx.beginPath();
          ctx.arc(0, 0, it.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fecaca';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 12px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('✕', 0, 0.5);
        } else if (it.kind === 'vip_gem') {
          ctx.fillStyle = '#38bdf8';
          ctx.shadowColor = 'rgba(56,189,248,0.75)';
          ctx.shadowBlur = 14;
          ctx.beginPath();
          ctx.moveTo(0, -it.radius);
          ctx.lineTo(it.radius * 0.85, 0);
          ctx.lineTo(0, it.radius);
          ctx.lineTo(-it.radius * 0.85, 0);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#e0f2fe';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        } else {
          // Star
          ctx.fillStyle = '#fbbf24';
          ctx.shadowColor = 'rgba(251,191,36,0.7)';
          ctx.shadowBlur = 12;
          ctx.beginPath();
          const spikes = 5;
          const outer = it.radius;
          const inner = it.radius * 0.48;
          for (let i = 0; i < spikes * 2; i++) {
            const r = i % 2 === 0 ? outer : inner;
            const a = (Math.PI * i) / spikes - Math.PI / 2;
            const sx = Math.cos(a) * r;
            const sy = Math.sin(a) * r;
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // Particles
      for (const p of particlesRef.current) {
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Basket / Catcher paddle
      const st = stateRef.current;
      const bw = st.playerW;
      const bh = 18;
      const bx = st.playerX - bw / 2;
      const by = PLAYER_Y - bh / 2;

      const basketGrad = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
      basketGrad.addColorStop(0, '#f472b6');
      basketGrad.addColorStop(0.5, '#ffffff');
      basketGrad.addColorStop(1, '#38bdf8');
      ctx.shadowColor = 'rgba(244,114,182,0.55)';
      ctx.shadowBlur = 14;
      ctx.fillStyle = basketGrad;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 9);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#09090b';
      ctx.font = '800 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('meovv', st.playerX, PLAYER_Y + 0.5);

      // Floating score text
      for (const t of textsRef.current) {
        ctx.globalAlpha = Math.max(0, Math.min(1, t.life / 0.65));
        ctx.fillStyle = t.color;
        ctx.font = '800 14px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(t.text, t.x, t.y);
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    };

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      if (phase === 'playing') {
        const st = stateRef.current;
        let nextX = st.playerX;
        const keyboardSpeed = 430;
        if (keysRef.current.left) nextX -= keyboardSpeed * dt;
        if (keysRef.current.right) nextX += keyboardSpeed * dt;
        if (pointerXRef.current !== null && !keysRef.current.left && !keysRef.current.right) {
          nextX += (pointerXRef.current - nextX) * Math.min(1, dt * 18);
        }
        st.playerX = clampPlayerPosition(nextX, st.playerW, ARENA_W);
        st.timeLeft = Math.max(0, st.timeLeft - dt);

        // Spawn logic (slightly ramps speed over time)
        spawnAccumRef.current -= dt;
        if (spawnAccumRef.current <= 0) {
          const progress = 1 - st.timeLeft / 25;
          spawnAccumRef.current = Math.max(0.24, 0.52 - progress * 0.22);
          const roll = Math.random();
          const kind: FallingKind = roll < 0.22 ? 'bomb' : roll < 0.4 ? 'vip_gem' : 'star';
          itemsRef.current.push({
            active: true,
            x: 24 + Math.random() * (ARENA_W - 48),
            y: -18,
            vx: (Math.random() - 0.5) * 40,
            vy: (185 + progress * 110) * (kind === 'vip_gem' ? 1.18 : 1),
            radius: kind === 'vip_gem' ? 12 : 14,
            kind,
            rot: Math.random() * Math.PI,
            vRot: (Math.random() - 0.5) * 3.5
          });
        }

        // Update items & collisions
        const halfW = st.playerW / 2 + 8;
        for (const it of itemsRef.current) {
          if (!it.active) continue;
          it.x += it.vx * dt;
          if (it.x < 16 || it.x > ARENA_W - 16) it.vx *= -1;
          it.y += it.vy * dt;
          it.rot += it.vRot * dt;

          const hitY = Math.abs(it.y - PLAYER_Y) <= 18 + it.radius * 0.65;
          const hitX = Math.abs(it.x - st.playerX) <= halfW + it.radius * 0.4;
          if (hitY && hitX) {
            it.active = false;
            const res = resolveCatchCollision(stateRef.current, it.kind);
            stateRef.current = res.nextState;
            if (res.hitBomb) {
              spawnBurst(it.x, PLAYER_Y, '#ef4444', 12);
              textsRef.current.push({ x: it.x, y: PLAYER_Y - 18, text: '-1 ♥', color: '#fca5a5', life: 0.7 });
            } else {
              const burstCol = it.kind === 'vip_gem' ? '#38bdf8' : '#fbbf24';
              spawnBurst(it.x, PLAYER_Y, burstCol, it.kind === 'vip_gem' ? 14 : 9);
              textsRef.current.push({
                x: it.x,
                y: PLAYER_Y - 18,
                text: `+${res.deltaScore}${stateRef.current.combo >= 5 ? ' 🔥' : ''}`,
                color: it.kind === 'vip_gem' ? '#7dd3fc' : '#fde68a',
                life: 0.65
              });
            }
          } else if (it.y > ARENA_H + 24) {
            it.active = false;
          }
        }
        itemsRef.current = itemsRef.current.filter(i => i.active);

        for (const p of particlesRef.current) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy += 240 * dt;
          p.life -= dt;
        }
        particlesRef.current = particlesRef.current.filter(p => p.life > 0);

        for (const t of textsRef.current) {
          t.y -= 42 * dt;
          t.life -= dt;
        }
        textsRef.current = textsRef.current.filter(t => t.life > 0);

        if (now - prevHudSyncRef.current > 80 || stateRef.current.timeLeft <= 0 || stateRef.current.lives <= 0) {
          prevHudSyncRef.current = now;
          setHud({ ...stateRef.current });
        }

        if (stateRef.current.timeLeft <= 0 || stateRef.current.lives <= 0) {
          drawFrame();
          void submitRoundResult({ ...stateRef.current });
          return;
        }
      }

      drawFrame();
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [open, phase, submitRoundResult]);

  if (!open) return null;

  const updatePointerX = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const relX = ((clientX - rect.left) / rect.width) * ARENA_W;
    pointerXRef.current = clampPlayerPosition(relX, stateRef.current.playerW, ARENA_W);
  };

  const previewReward = estimateRewardPreview(hud.score, hud.bestCombo);

  const handleCopyCoupon = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      showToast(`คัดลอกโค้ด ${code} แล้ว`, 'success');
    } catch {}
  };

  const bodyContent = (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: Interactive Game Arena */}
          <div className="lg:col-span-8 space-y-3">
            {/* Live HUD Bar */}
            <div className="grid grid-cols-4 gap-2 text-xs">
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3 py-2">
                <div className="text-[10px] text-zinc-400">คะแนน</div>
                <div className="font-mono font-extrabold text-base text-white tabular-nums">{hud.score}</div>
              </div>
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3 py-2">
                <div className="text-[10px] text-zinc-400">คอมโบ</div>
                <div className="font-mono font-extrabold text-base text-amber-300 tabular-nums">
                  {hud.combo}x <span className="text-[10px] text-zinc-400">(สูงสุด {hud.bestCombo})</span>
                </div>
              </div>
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3 py-2">
                <div className="text-[10px] text-zinc-400 flex items-center gap-1">
                  <Heart className="w-3 h-3 text-rose-400" />
                  <span>หัวใจ</span>
                </div>
                <div className="font-mono font-extrabold text-base text-rose-300 tabular-nums">
                  {'♥ '.repeat(hud.lives).trim() || '0'}
                </div>
              </div>
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3 py-2">
                <div className="text-[10px] text-zinc-400 flex items-center gap-1">
                  <Timer className="w-3 h-3 text-sky-300" />
                  <span>เวลา</span>
                </div>
                <div className="font-mono font-extrabold text-base text-sky-200 tabular-nums">
                  {Math.ceil(hud.timeLeft)}s
                </div>
              </div>
            </div>

            <div className="relative rounded-3xl overflow-hidden border border-white/15 bg-[#050507] aspect-[540/380]">
              <canvas
                ref={canvasRef}
                onPointerDown={e => {
                  if (phase === 'playing') updatePointerX(e.clientX);
                }}
                onPointerMove={e => {
                  if (phase === 'playing') updatePointerX(e.clientX);
                }}
                onTouchMove={e => {
                  if (phase === 'playing' && e.touches[0]) {
                    updatePointerX(e.touches[0].clientX);
                  }
                }}
                className="w-full h-full block touch-none select-none cursor-crosshair"
              />

              {phase === 'idle' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-black/75 space-y-4">
                  <div className="space-y-1.5 max-w-sm">
                    <div className="text-lg font-extrabold text-white">พร้อมลุ้นรางวัลส่วนลดสูงสุด 15%?</div>
                    <p className="text-xs text-zinc-300 leading-relaxed">
                      • ทำถึง 220 แต้ม รับคูปองลด 10% + เงินกระเป๋า ฿3
                      <br />
                      • ทำถึง 450 แต้ม รับคูปอง Jackpot ลด 15% + เงินกระเป๋า ฿5
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={startRound}
                    className="btn-glow-white px-7 py-3 rounded-full text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>เริ่มเล่นเลย (25 วินาที)</span>
                  </button>
                </div>
              )}

              {phase === 'submitting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 bg-black/80 text-xs text-white font-semibold">
                  กำลังบันทึกคะแนนและคำนวณรางวัล...
                </div>
              )}

              {phase === 'finished' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center bg-black/85 space-y-3.5">
                  <div className="space-y-1">
                    <div className="text-xs font-bold text-rose-300 uppercase">
                      {reward?.tier || previewReward.tierLabel}
                    </div>
                    <div className="text-2xl font-extrabold font-mono text-white">
                      {hud.score} แต้ม
                    </div>
                    <p className="text-xs text-zinc-300">
                      คอมโบสูงสุด {hud.bestCombo}x · ดาว {hud.starsCaught} · เพชร {hud.gemsCaught}
                    </p>
                  </div>

                  {rewardError ? (
                    <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 px-4 py-2.5 text-xs text-amber-200 max-w-sm">
                      {rewardError}
                    </div>
                  ) : reward ? (
                    <div className="w-full max-w-sm rounded-2xl bg-white/[0.06] border border-white/15 p-3.5 space-y-2.5 text-xs">
                      <div className="flex items-center justify-center gap-1.5 font-bold text-emerald-300">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{reward.label}</span>
                      </div>
                      {reward.rewardCode && (
                        <div className="flex items-center justify-between gap-2 rounded-xl bg-black/60 px-3 py-2 border border-white/10">
                          <span className="font-mono font-extrabold text-amber-200">{reward.rewardCode}</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCopyCoupon(reward.rewardCode!)}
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
                                  onClose();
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
                      {reward.walletCredited ? (
                        <div className="text-[11px] text-emerald-200 inline-flex items-center gap-1.5">
                          <Wallet className="w-3.5 h-3.5" />
                          <span>โอนเข้ากระเป๋า Discord แล้ว +฿{reward.walletCredited}</span>
                        </div>
                      ) : !auth?.authenticated && reward.walletCredit > 0 ? (
                        <div className="text-[11px] text-zinc-400">
                          * เข้าสู่ระบบ Discord เพื่อรับโบนัสเงินเข้ากระเป๋า ฿{reward.walletCredit} อัตโนมัติในรอบถัดไป
                        </div>
                      ) : null}
                      {typeof reward.remainingToday === 'number' && (
                        <div className="text-[10px] text-zinc-400">
                          สิทธิ์รับรางวัลเหลือวันนี้ {reward.remainingToday}/{reward.dailyUserLimit || 5} รอบ
                        </div>
                      )}
                    </div>
                  ) : null}

                  <button
                    type="button"
                    onClick={startRound}
                    className="btn-glow-white px-6 py-2.5 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>เล่นรอบใหม่</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right: Live Leaderboard + Reward Tier Guide */}
          <div className="lg:col-span-4 space-y-3">
            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold text-white">
                <span className="inline-flex items-center gap-1.5">
                  <Trophy className="w-4 h-4 text-amber-300" />
                  <span>อันดับผู้เล่นสูงสุด</span>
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
              <div className="font-bold text-white text-xs">ตารางรางวัลต่อรอบ</div>
              <div className="flex justify-between">
                <span>0–89 คะแนน</span>
                <span className="text-emerald-300 font-mono">+฿1</span>
              </div>
              <div className="flex justify-between">
                <span>90–219 คะแนน</span>
                <span className="text-emerald-300 font-mono">+฿2</span>
              </div>
              <div className="flex justify-between">
                <span>220–449 คะแนน</span>
                <span className="text-amber-300 font-mono">ลด 10% + ฿3</span>
              </div>
              <div className="flex justify-between">
                <span>450+ คะแนน (Jackpot)</span>
                <span className="text-rose-300 font-mono">ลด 15% + ฿5</span>
              </div>
              <div className="pt-1 border-t border-white/[0.08] text-[10px] text-zinc-400">
                ตอนนี้ในรอบของคุณ: <strong className="text-white">{previewReward.tierLabel}</strong>
              </div>
            </div>
          </div>
        </div>
  );

  if (embedded) {
    return bodyContent;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel-elevated w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-[28px] p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-white text-zinc-950 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-white leading-tight">
                meovv Star Catcher — เล่นเกมลุ้นโค้ดส่วนลด
              </h2>
              <p className="text-[11px] text-zinc-400">
                ขยับเมาส์ / แตะหน้าจอ หรือกดปุ่มซ้าย-ขวา เก็บดาวและเพชร หลบระเบิดสีแดง
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างมินิเกม"
            className="btn-glass w-9 h-9 rounded-full flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {bodyContent}
      </div>
    </div>
  );
}
