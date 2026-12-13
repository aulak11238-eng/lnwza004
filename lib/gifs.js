import fs from 'node:fs';
import path from 'node:path';

export const GIF_PRESETS = [
  {
    id: 'meovv-cat',
    filename: 'meovv-cat.gif',
    label: 'มาสคอต meovv',
    hint: 'โลโก้แมวขยับตา + ประกายทอง-ชมพู'
  },
  {
    id: 'meovv-aurora',
    filename: 'meovv-aurora.gif',
    label: 'แสงเหนือทอง-ชมพู',
    hint: 'ริบบิ้นแสงออบซิเดียน โทนหลักร้าน'
  },
  {
    id: 'meovv-cyber',
    filename: 'meovv-cyber.gif',
    label: 'กริดไซเบอร์',
    hint: 'เส้นกริดนีออน + คลื่นแสงฟ้าม่วง'
  },
  {
    id: 'meovv-vip',
    filename: 'meovv-vip.gif',
    label: 'VIP ชิมเมอร์ทอง',
    hint: 'แสงพาดทองหรูหราสำหรับหน้าร้าน'
  }
];

const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function hash(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/**
 * Builds a 256-entry RGB palette (768 bytes):
 * - index 0..215: 6x6x6 RGB cube
 * - index 216..255: curated meovv dark obsidian, amber, pink, cyan, violet shades
 */
function buildPalette() {
  const pal = new Uint8Array(256 * 3);
  let idx = 0;
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        pal[idx * 3] = Math.round(r * 51);
        pal[idx * 3 + 1] = Math.round(g * 51);
        pal[idx * 3 + 2] = Math.round(b * 51);
        idx++;
      }
    }
  }
  const extra = [
    [6, 6, 10], [10, 10, 16], [14, 14, 22], [18, 16, 26], [24, 20, 34],
    [32, 24, 42], [44, 30, 52],
    [42, 30, 18], [68, 46, 24], [98, 66, 32], [136, 92, 42], [184, 130, 54],
    [255, 194, 75], [255, 214, 122], [230, 152, 42], [168, 108, 28],
    [42, 18, 32], [72, 28, 52], [112, 42, 78], [168, 64, 112],
    [255, 143, 171], [255, 180, 202], [225, 45, 132], [156, 28, 92],
    [22, 34, 58], [36, 72, 124], [56, 189, 248], [125, 211, 252],
    [52, 26, 86], [98, 52, 160], [168, 85, 247], [192, 132, 252],
    [248, 244, 250]
  ];
  for (let i = 0; i < extra.length && idx < 256; i++) {
    pal[idx * 3] = extra[i][0];
    pal[idx * 3 + 1] = extra[i][1];
    pal[idx * 3 + 2] = extra[i][2];
    idx++;
  }
  while (idx < 256) {
    pal[idx * 3] = 8;
    pal[idx * 3 + 1] = 8;
    pal[idx * 3 + 2] = 12;
    idx++;
  }
  return pal;
}

const PALETTE = buildPalette();

const BAYER4 = [
  [-0.46875, 0.03125, -0.34375, 0.15625],
  [0.28125, -0.21875, 0.40625, -0.09375],
  [-0.28125, 0.21875, -0.40625, 0.09375],
  [0.46875, -0.03125, 0.34375, -0.15625]
];

function nearestPaletteIndex(r, g, b, x = 0, y = 0) {
  const dither = BAYER4[y & 3][x & 3] * 20;
  const dr0 = clamp(r + dither);
  const dg0 = clamp(g + dither);
  const db0 = clamp(b + dither);
  const qr = Math.round(dr0 / 51);
  const qg = Math.round(dg0 / 51);
  const qb = Math.round(db0 / 51);
  let bestIdx = qr * 36 + qg * 6 + qb;
  let br = PALETTE[bestIdx * 3] - dr0;
  let bg = PALETTE[bestIdx * 3 + 1] - dg0;
  let bb = PALETTE[bestIdx * 3 + 2] - db0;
  let bestDist = br * br + bg * bg + bb * bb;

  for (let i = 216; i < 249; i++) {
    const dr = PALETTE[i * 3] - dr0;
    const dg = PALETTE[i * 3 + 1] - dg0;
    const db = PALETTE[i * 3 + 2] - db0;
    const d = dr * dr + dg * dg + db * db;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Standard LZW GIF compressor (minCodeSize = 8, dynamic 9..12-bit code width).
 */
function lzwCompress(indices) {
  const minCodeSize = 8;
  const clearCode = 256;
  const eoiCode = 257;
  const bytes = [];
  let bitBuf = 0;
  let bitCount = 0;

  let codeSize = 9;
  let nextCode = 258;
  let maxCode = 512;

  // Int32Array flat hash table for (prefix << 8 | suffix) -> code
  const HASH_SIZE = 8192;
  const keys = new Int32Array(HASH_SIZE).fill(-1);
  const vals = new Int16Array(HASH_SIZE);

  const resetTable = () => {
    keys.fill(-1);
    codeSize = 9;
    nextCode = 258;
    maxCode = 512;
  };

  const writeCode = (code) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  writeCode(clearCode);
  if (!indices.length) {
    writeCode(eoiCode);
    if (bitCount > 0) bytes.push(bitBuf & 0xff);
    return { minCodeSize, bytes };
  }

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    let slot = ((prefix * 7919) ^ (k * 104729)) & (HASH_SIZE - 1);
    let found = -1;
    while (keys[slot] !== -1) {
      if (keys[slot] === key) {
        found = vals[slot];
        break;
      }
      slot = (slot + 1) & (HASH_SIZE - 1);
    }

    if (found !== -1) {
      prefix = found;
    } else {
      writeCode(prefix);
      if (nextCode < 4096) {
        keys[slot] = key;
        vals[slot] = nextCode;
        if (nextCode === maxCode && codeSize < 12) {
          codeSize++;
          maxCode <<= 1;
        }
        nextCode++;
      } else {
        writeCode(clearCode);
        resetTable();
      }
      prefix = k;
    }
  }

  writeCode(prefix);
  writeCode(eoiCode);
  if (bitCount > 0) bytes.push(bitBuf & 0xff);
  return { minCodeSize, bytes };
}

export function encodeFramesToGif89a(frames, width, height, delayCs = 8) {
  const out = [];
  const pb = (...a) => a.forEach((v) => out.push(v & 0xff));
  const pw = (v) => pb(v & 0xff, (v >> 8) & 0xff);

  // GIF89a Header + Logical Screen Descriptor (Global Color Table, 256 colors)
  pb(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);
  pw(width);
  pw(height);
  pb(0xf7, 0x00, 0x00);
  for (let i = 0; i < PALETTE.length; i++) out.push(PALETTE[i]);

  // NETSCAPE2.0 infinite loop extension
  pb(0x21, 0xff, 0x0b);
  for (const ch of 'NETSCAPE2.0') pb(ch.charCodeAt(0));
  pb(0x03, 0x01, 0x00, 0x00, 0x00);

  for (const idxFrame of frames) {
    // Graphic Control Extension: disposal=none (0x04), delay
    pb(0x21, 0xf9, 0x04, 0x04);
    pw(delayCs);
    pb(0x00, 0x00);

    // Image Descriptor
    pb(0x2c);
    pw(0);
    pw(0);
    pw(width);
    pw(height);
    pb(0x00);

    const { minCodeSize, bytes } = lzwCompress(idxFrame);
    pb(minCodeSize);
    for (let i = 0; i < bytes.length; i += 255) {
      const slice = bytes.slice(i, i + 255);
      pb(slice.length);
      for (let j = 0; j < slice.length; j++) out.push(slice[j]);
    }
    pb(0x00); // Block terminator
  }

  pb(0x3b); // Trailer
  return Buffer.from(out);
}

function pointInTri(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function renderCatFrame(u, v, a, t, W, H) {
  const phase = t * Math.PI * 2;
  let r = 8;
  let g = 8;
  let b = 14;

  // Ambient obsidian + subtle moving warm amber & pink aura
  const auraX = 0.5 + 0.14 * Math.sin(phase);
  const dxA = (u - auraX) * a;
  const dyA = v - 0.52;
  const aura = Math.exp(-(dxA * dxA + dyA * dyA) / 0.42);
  r += 255 * aura * 0.14 + 255 * (1 - u) * 0.04;
  g += 170 * aura * 0.1;
  b += 220 * aura * 0.12 + 40 * u * 0.08;

  // Subtle horizon sweep wave at bottom
  const wv = 0.84 + 0.04 * Math.sin(u * 8 + phase);
  const wd = (v - wv) * 14;
  const wk = Math.exp(-wd * wd) * 0.5;
  r += 255 * wk * 0.85;
  g += 140 * wk * 0.55;
  b += 170 * wk * 0.7;

  // Twinkling sparkles around the mascot
  const px = Math.floor(u * W);
  const py = Math.floor(v * H);
  const starHash = hash(px >> 2, py >> 2, 17);
  if (starHash > 0.988) {
    const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(phase + starHash * 40));
    const sx = ((px >> 2) * 4 + 2) / W;
    const sy = ((py >> 2) * 4 + 2) / H;
    const dStar = Math.hypot((u - sx) * a, v - sy) * 38;
    const glow = Math.exp(-dStar * dStar) * twinkle;
    if (starHash > 0.994) {
      r += 255 * glow;
      g += 194 * glow;
      b += 90 * glow;
    } else {
      r += 255 * glow;
      g += 145 * glow;
      b += 180 * glow;
    }
  }

  // Animated meovv cat head centered at (0.5, 0.52) with subtle float & blink
  const bob = 0.025 * Math.sin(phase);
  const cx = 0.5;
  const cy = 0.53 + bob;
  const lx = (u - cx) * a; // aspect-corrected space
  const ly = v - cy;

  const earWiggle = 0.03 * Math.sin(phase * 2);
  const leftEarOuter = pointInTri(lx, ly, -0.34, 0.02, -0.33 + earWiggle, -0.44, -0.05, -0.21);
  const rightEarOuter = pointInTri(lx, ly, 0.34, 0.02, 0.33 - earWiggle, -0.44, 0.05, -0.21);
  const leftEarInner = pointInTri(lx, ly, -0.28, -0.05, -0.28 + earWiggle * 0.7, -0.33, -0.11, -0.19);
  const rightEarInner = pointInTri(lx, ly, 0.28, -0.05, 0.28 - earWiggle * 0.7, -0.33, 0.11, -0.19);

  const headDist = (lx / 0.36) ** 2 + (ly / 0.30) ** 2;
  const inHead = headDist <= 1.0;

  if (leftEarOuter || rightEarOuter || inHead) {
    // Amber fur with soft top-lit gradient
    const shade = 0.92 + 0.08 * (1 - (ly + 0.3) / 0.6);
    r = 255 * shade;
    g = 194 * shade;
    b = 75 * shade;
  }
  if ((leftEarInner || rightEarInner) && !inHead) {
    r = 255;
    g = 143;
    b = 171;
  }

  if (inHead) {
    // Eye blink around t in [0.78..0.88]
    const blinkAmt = Math.exp(-(((t - 0.83) / 0.045) ** 2));
    const eyeRy = Math.max(0.012, 0.068 * (1 - 0.86 * blinkAmt));
    const eyeLx = (lx + 0.13) / 0.052;
    const eyeRx = (lx - 0.13) / 0.052;
    const eyeY = (ly - 0.01) / eyeRy;

    if (eyeLx * eyeLx + eyeY * eyeY <= 1.0 || eyeRx * eyeRx + eyeY * eyeY <= 1.0) {
      r = 18;
      g = 14;
      b = 26;
      // Eye catchlight when open
      if (blinkAmt < 0.45) {
        const hlL = Math.hypot(lx + 0.115, ly + 0.02);
        const hlR = Math.hypot(lx - 0.145, ly + 0.02);
        if (hlL < 0.02 || hlR < 0.02) {
          r = 255;
          g = 255;
          b = 255;
        }
      }
    }

    // Pink nose triangle
    if (pointInTri(lx, ly, -0.036, 0.075, 0.036, 0.075, 0, 0.115)) {
      r = 255;
      g = 132;
      b = 166;
    }

    // Subtle rosy cheeks
    const cheekL = Math.exp(-((((lx + 0.21) / 0.06) ** 2) + (((ly - 0.08) / 0.035) ** 2)));
    const cheekR = Math.exp(-((((lx - 0.21) / 0.06) ** 2) + (((ly - 0.08) / 0.035) ** 2)));
    const cheek = Math.max(cheekL, cheekR) * 0.42;
    r = r * (1 - cheek) + 255 * cheek;
    g = g * (1 - cheek) + 125 * cheek;
    b = b * (1 - cheek) + 165 * cheek;
  }

  // Cute cat whiskers (left & right)
  const whiskL1 = Math.abs(ly - 0.02 - (lx + 0.36) * 0.14) < 0.012 && lx < -0.27 && lx > -0.49;
  const whiskL2 = Math.abs(ly - 0.11 + (lx + 0.36) * 0.14) < 0.012 && lx < -0.27 && lx > -0.49;
  const whiskR1 = Math.abs(ly - 0.02 + (lx - 0.36) * 0.14) < 0.012 && lx > 0.27 && lx < 0.49;
  const whiskR2 = Math.abs(ly - 0.11 - (lx - 0.36) * 0.14) < 0.012 && lx > 0.27 && lx < 0.49;
  if (whiskL1 || whiskL2 || whiskR1 || whiskR2) {
    r = 247;
    g = 239;
    b = 230;
  }

  // Sleek subtle border shimmer
  const edge = Math.min(u, 1 - u, v, 1 - v);
  if (edge < 0.022) {
    const shimmer = 0.45 + 0.55 * Math.sin(u * 10 - phase);
    r += 255 * 0.28 * shimmer;
    g += 180 * 0.22 * shimmer;
    b += 140 * 0.2 * shimmer;
  }

  return [r, g, b];
}

function renderAuroraFrame(u, v, a, t, W, H) {
  const phase = t * Math.PI * 2;
  let r = 7;
  let g = 7;
  let b = 12;

  const bands = [
    [[255, 194, 75], 0.0, 0.46, 0.13],
    [[255, 143, 171], 1.9, 0.58, 0.11],
    [[192, 132, 252], 3.7, 0.42, 0.09]
  ];
  for (const [col, ph, cy, amp] of bands) {
    const wave = cy + amp * Math.sin(u * 5.2 + ph + phase) + 0.05 * Math.cos(u * 11 - phase * 2 + ph);
    const d = (v - wave) * 7.2;
    const k = Math.exp(-d * d) * (0.55 + 0.45 * Math.sin(u * 3.5 + phase + ph));
    r += col[0] * k * 0.58;
    g += col[1] * k * 0.58;
    b += col[2] * k * 0.58;
  }

  // Drifting star motes
  const driftU = (u - t * 0.15 + 1) % 1;
  const px = Math.floor(driftU * W);
  const py = Math.floor(v * H);
  const sh = hash(px >> 2, py >> 2, 23);
  if (sh > 0.991) {
    const pulse = 0.4 + 0.6 * Math.sin(phase + sh * 30);
    r += 255 * pulse * 0.6;
    g += 220 * pulse * 0.55;
    b += 240 * pulse * 0.6;
  }
  return [r, g, b];
}

function renderCyberFrame(u, v, a, t) {
  const phase = t * Math.PI * 2;
  const hz = 0.44;
  let r = 6;
  let g = 8;
  let b = 14;

  // Sweeping cyber horizon glow
  const sweepX = (t * 1.4 - 0.2);
  const sweep = Math.exp(-(((u - sweepX) * 3.2) ** 2)) * 0.35;
  const sun = Math.exp(-((((u - 0.5) * a) ** 2) * 4.5 + ((v - hz) ** 2) * 52)) * 0.85;
  r += 255 * sun * 0.85 + 56 * sweep;
  g += 130 * sun * 0.55 + 189 * sweep;
  b += 190 * sun * 0.9 + 248 * sweep;

  if (v > hz) {
    const depthT = (v - hz) / (1 - hz);
    const depth = 1 / (depthT + 0.055);
    const gx = (u - 0.5) * a * depth * 0.52;
    const lx = Math.abs(gx - Math.round(gx));
    const fy = depth * 0.85 - t * 2.0; // animated forward scroll!
    const ly = Math.abs(fy - Math.round(fy));
    const w = 0.032 + 0.018 * (1 - depthT);
    const line = Math.max(smooth(w, 0, lx), smooth(0.055, 0, ly) * 0.9);
    const fade = Math.min(1, depthT * 2.4) * 0.88;
    r += 56 * line * fade + 168 * line * fade * 0.35;
    g += 189 * line * fade + 85 * line * fade * 0.35;
    b += 248 * line * fade + 247 * line * fade * 0.4;
  } else {
    const sky = smooth(0, hz, v) * 0.25;
    r += 140 * sky * 0.4;
    g += 90 * sky * 0.4;
    b += 240 * sky * 0.65;
  }

  const hl = Math.exp(-(((v - hz) ** 2) * 1100)) * 0.85;
  r += 180 * hl;
  g += 235 * hl;
  b += 255 * hl;
  return [r, g, b];
}

function renderVipFrame(u, v, a, t, W, H) {
  const phase = t * Math.PI * 2;
  let r = 8;
  let g = 7;
  let b = 12;

  // Dual diagonal silk ribbons (warm gold + rose blossom)
  const wave1 = 0.5 + 0.14 * Math.sin(u * 4.5 + phase) - (u - 0.5) * 0.28;
  const wave2 = 0.5 - 0.14 * Math.cos(u * 3.8 - phase) + (u - 0.5) * 0.24;
  const ribbon1 = Math.exp(-(((v - wave1) * 7.5) ** 2));
  const ribbon2 = Math.exp(-(((v - wave2) * 8.0) ** 2));
  r += 255 * ribbon1 * 0.42 + 255 * ribbon2 * 0.36;
  g += 194 * ribbon1 * 0.32 + 125 * ribbon2 * 0.18;
  b += 75 * ribbon1 * 0.14 + 175 * ribbon2 * 0.28;

  // Diagonal luxury light sweep
  const diag = u * 0.8 + v * 0.36;
  const bandPos = ((t * 1.45) % 1.45) - 0.2;
  const sheen = Math.exp(-(((diag - bandPos) / 0.09) ** 2)) * 0.52;
  r += 255 * sheen;
  g += 210 * sheen;
  b += 130 * sheen;

  // Concentric pulsing diamond rings
  const rx = (u - 0.5) * a;
  const ry = v - 0.5;
  const radius = Math.abs(rx) + Math.abs(ry);
  const ringR1 = 0.22 + 0.04 * Math.sin(phase);
  const ringR2 = 0.36 - 0.03 * Math.sin(phase);
  const ring1 = Math.exp(-(((radius - ringR1) / 0.016) ** 2)) * 0.72;
  const ring2 = Math.exp(-(((radius - ringR2) / 0.014) ** 2)) * 0.38;
  r += 255 * ring1 + 255 * ring2;
  g += 198 * ring1 + 145 * ring2;
  b += 92 * ring1 + 185 * ring2;

  // Gold & rose dust sparkles
  const px = Math.floor(u * W);
  const py = Math.floor(v * H);
  const sh = hash(px >> 2, py >> 2, 31);
  if (sh > 0.988) {
    const tw = 0.25 + 0.75 * Math.max(0, Math.sin(phase * 2 + sh * 50));
    r += 255 * tw * 0.88;
    g += 214 * tw * 0.75;
    b += 120 * tw * 0.45;
  }
  return [r, g, b];
}

const RENDERERS = {
  'meovv-cat': renderCatFrame,
  'meovv-aurora': renderAuroraFrame,
  'meovv-cyber': renderCyberFrame,
  'meovv-vip': renderVipFrame
};

const GIF_CACHE = new Map();

export function hasGifPreset(id) {
  return Object.prototype.hasOwnProperty.call(RENDERERS, String(id || ''));
}

export function renderPresetGif(id, width = 360, height = 120, frameCount = 14) {
  const cleanId = hasGifPreset(id) ? String(id) : 'meovv-cat';
  const w = Math.max(48, Math.min(480, width | 0));
  const h = Math.max(24, Math.min(200, height | 0));
  const fCnt = Math.max(6, Math.min(24, frameCount | 0));
  const key = `${cleanId}:${w}x${h}:${fCnt}`;
  if (GIF_CACHE.has(key)) return GIF_CACHE.get(key);

  const fn = RENDERERS[cleanId];
  const a = w / h;
  const frames = [];

  for (let f = 0; f < fCnt; f++) {
    const t = f / fCnt;
    const idxFrame = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h;
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        const c = fn(u, v, a, t, w, h);
        const vg = 1 - 0.28 * smooth(0.6, 1.25, Math.hypot((u - 0.5) * 1.45, (v - 0.5) * 1.85));
        const r = clamp(c[0] * vg);
        const g = clamp(c[1] * vg);
        const b = clamp(c[2] * vg);
        idxFrame[y * w + x] = nearestPaletteIndex(r, g, b, x, y);
      }
    }
    frames.push(idxFrame);
  }

  const gif = encodeFramesToGif89a(frames, w, h, 8);
  if (GIF_CACHE.size >= 16) {
    const oldest = GIF_CACHE.keys().next().value;
    if (oldest) GIF_CACHE.delete(oldest);
  }
  GIF_CACHE.set(key, gif);
  return gif;
}

export function ensureCuratedGifAssets(rootDir, force = false) {
  for (const preset of GIF_PRESETS) {
    const target = path.join(rootDir, preset.filename);
    if (force || !fs.existsSync(target)) {
      const buf = renderPresetGif(preset.id, 360, 120, 14);
      fs.writeFileSync(target, buf);
    }
  }
}
