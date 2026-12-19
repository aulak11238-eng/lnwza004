let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export type SfxKind = 'click' | 'coin' | 'match' | 'hurt' | 'win' | 'tick';

export function playArcadeSfx(kind: SfxKind, muted = false): void {
  if (muted) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  const tone = (freq: number, dur: number, type: OscillatorType, delay = 0, vol = 0.08) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + delay);
    gain.gain.setValueAtTime(vol, now + delay);
    gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + delay);
    osc.stop(now + delay + dur + 0.02);
  };

  try {
    if (kind === 'click') {
      tone(520, 0.06, 'sine', 0, 0.05);
    } else if (kind === 'tick') {
      tone(760, 0.035, 'triangle', 0, 0.04);
    } else if (kind === 'coin') {
      tone(740, 0.07, 'sine', 0, 0.07);
      tone(1040, 0.1, 'sine', 0.05, 0.07);
    } else if (kind === 'match') {
      tone(523.25, 0.09, 'triangle', 0, 0.08);
      tone(659.25, 0.09, 'triangle', 0.07, 0.08);
      tone(783.99, 0.13, 'triangle', 0.14, 0.08);
    } else if (kind === 'hurt') {
      tone(180, 0.14, 'sawtooth', 0, 0.08);
      tone(120, 0.16, 'sawtooth', 0.07, 0.07);
    } else if (kind === 'win') {
      tone(523.25, 0.1, 'triangle', 0, 0.09);
      tone(659.25, 0.1, 'triangle', 0.09, 0.09);
      tone(783.99, 0.1, 'triangle', 0.18, 0.09);
      tone(1046.5, 0.24, 'triangle', 0.27, 0.1);
    }
  } catch {
    // ignore browser audio restriction errors
  }
}
