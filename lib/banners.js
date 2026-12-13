import zlib from 'node:zlib';

export const BANNER_LIST = [
  { id: 'cosmos', name: 'จักรวาลนีออน', hint: 'ริบบิ้นแสง + พื้นกริด สีม่วง-น้ำเงิน-ชมพู' },
  { id: 'aurora', name: 'ออโรรา', hint: 'เส้นแสงพลิ้ว ใช้ได้ทั่วไป' },
  { id: 'grid', name: 'กริดนีออน', hint: 'ไซไฟ เหมาะร้านค้า/ออเดอร์' },
  { id: 'nebula', name: 'ดาวและเนบิวลา', hint: 'เหมาะอีเวนต์/เซิร์ฟเกม' },
  { id: 'paw', name: 'ลายอุ้งเท้า', hint: 'ลายประจำ meovv' },
  { id: 'glow', name: 'มินิมอลเรืองแสง', hint: 'เรียบ ให้ข้อความเด่น' }
];

const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function hash(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function vnoise(x, y, s) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, s);
  const b = hash(xi + 1, yi, s);
  const c = hash(xi, yi + 1, s);
  const d = hash(xi + 1, yi + 1, s);
  return mix(mix(a, b, sx), mix(c, d, sx), sy);
}

function fbm(x, y, s) {
  let t = 0;
  let amp = 0.5;
  for (let i = 0; i < 4; i++) {
    t += vnoise(x, y, s + i) * amp;
    x *= 2.03;
    y *= 2.03;
    amp *= 0.5;
  }
  return t;
}

const COL = {
  amber: [255, 194, 75],
  pink: [255, 110, 170],
  blue: [112, 140, 255],
  mint: [121, 226, 190],
  violet: [150, 100, 255],
  magenta: [255, 60, 190],
  gold: [255, 205, 110]
};

const STYLES = {
  cosmos(u, v, a, W, H) {
    const hz = 0.6;
    let r = 0, g = 0, b = 0;
    if (v < hz) {
      const t = v / hz;
      r += 40 * (1 - t) + 60 * t * t;
      g += 22 * (1 - t) + 14 * t * t;
      b += 80 * (1 - t) + 110 * t * t;
      const bands = [
        [COL.violet, 0.0, 0.3],
        [COL.blue, 2.0, 0.38],
        [COL.magenta, 3.9, 0.46],
        [COL.gold, 5.2, 0.34]
      ];
      for (const [c, ph, cy] of bands) {
        const wave = cy + 0.1 * Math.sin(u * 6.5 + ph) + 0.05 * Math.sin(u * 14 + ph * 1.7) + (u - 0.5) * 0.08;
        const d = (v - wave) * 8;
        const k = (Math.exp(-d * d) * 0.38 + Math.exp(-d * d * 9) * 0.3) * (0.6 + 0.4 * Math.sin(u * 4 + ph)) * (c === COL.gold ? 0.7 : 1);
        r += c[0] * k;
        g += c[1] * k;
        b += c[2] * k;
      }
      const hg = Math.exp(-((hz - v) ** 2) * 120) * 0.7;
      r += COL.magenta[0] * hg;
      g += COL.magenta[1] * hg * 0.5;
      b += COL.magenta[2] * hg;
      const px = Math.floor(u * W);
      const py = Math.floor(v * H);
      if (hash(px >> 1, py >> 1, 11) > 0.9955) {
        const s = 150 + hash(px, py, 5) * 105;
        r += s;
        g += s;
        b += s;
      }
    } else {
      const t = (v - hz) / (1 - hz);
      const depth = 1 / (t + 0.04);
      const gx = (u - 0.5) * a * depth * 0.5;
      const lx = Math.abs(gx - Math.round(gx));
      const fy = depth * 0.8;
      const ly = Math.abs(fy - Math.round(fy));
      const w = Math.min(0.05, 0.012 + 0.03 * t);
      const line = Math.max(smooth(w, 0, lx), smooth(0.06, 0, ly) * 0.9) * Math.min(1, t * 3);
      r += COL.magenta[0] * line * 0.95;
      g += COL.magenta[1] * line * 0.6;
      b += COL.violet[2] * line * 0.95;
      const fl = (1 - t) * (1 - t);
      r += 110 * fl;
      g += 30 * fl;
      b += 150 * fl;
    }
    const hl = Math.exp(-((v - hz) ** 2) * 1400) * 0.7;
    r += 255 * hl;
    g += 170 * hl;
    b += 240 * hl;
    return [r, g, b];
  },

  aurora(u, v) {
    let r = 0, g = 0, b = 0;
    const bands = [
      [COL.amber, 0.0, 0.55],
      [COL.pink, 1.7, 0.7],
      [COL.blue, 3.1, 0.62]
    ];
    for (const [c, ph, cy] of bands) {
      const wave = cy + 0.14 * Math.sin(u * 5.2 + ph) + 0.07 * Math.sin(u * 11 + ph * 2.3) - u * 0.18;
      const d = (v - wave) * 6.5;
      const k = Math.exp(-d * d) * (0.55 + 0.45 * Math.sin(u * 3 + ph));
      r += c[0] * k;
      g += c[1] * k;
      b += c[2] * k;
    }
    return [r * 0.55, g * 0.55, b * 0.55];
  },

  grid(u, v, a) {
    const hz = 0.42;
    let r = 0, g = 0, b = 0;
    const sun = Math.exp(-(((u - 0.5) * a) ** 2 * 5 + (v - hz) ** 2 * 60)) * 0.9;
    r += COL.pink[0] * sun;
    g += COL.pink[1] * sun;
    b += COL.pink[2] * sun;
    if (v > hz) {
      const t = (v - hz) / (1 - hz);
      const depth = 1 / (t + 0.05);
      const gx = (u - 0.5) * a * depth * 0.55;
      const lx = Math.abs(gx - Math.round(gx));
      const ly = Math.abs(depth * 0.9 - Math.floor(depth * 0.9) - 0.5);
      const w = 0.035 + 0.02 * (1 - t);
      const line = Math.max(smooth(w, 0, lx), smooth(0.05, 0, Math.abs(ly - 0.5)) * 0.9);
      const fade = Math.min(1, t * 2.2) * 0.9;
      r += COL.blue[0] * line * fade;
      g += COL.blue[1] * line * fade;
      b += COL.blue[2] * line * fade;
      r += COL.violet[0] * 0.18 * (1 - t);
      g += COL.violet[1] * 0.1 * (1 - t);
      b += COL.violet[2] * 0.3 * (1 - t);
    } else {
      const k = smooth(0, hz, v) * 0.22;
      r += COL.violet[0] * k;
      g += COL.violet[1] * k * 0.6;
      b += COL.violet[2] * k;
    }
    const hl = Math.exp(-((v - hz) ** 2) * 900) * 0.9;
    r += 255 * hl;
    g += 190 * hl;
    b += 230 * hl;
    return [r, g, b];
  },

  nebula(u, v, a, W, H) {
    let r = 0, g = 0, b = 0;
    const n1 = fbm(u * a * 2.2, v * 2.2, 3);
    const n2 = fbm(u * a * 3.4 + 7, v * 3.4 + 3, 9);
    const m = smooth(0.35, 0.8, n1);
    const hue = n2;
    r += (COL.violet[0] * (1 - hue) + COL.magenta[0] * hue * 0.8) * m * 0.7;
    g += (COL.violet[1] * (1 - hue) + COL.magenta[1] * hue * 0.8) * m * 0.7;
    b += (COL.violet[2] * (1 - hue) + COL.magenta[2] * hue * 0.8) * m * 0.7;
    const m2 = smooth(0.4, 0.85, fbm(u * a * 1.6 + 20, v * 1.6 + 5, 21)) * Math.exp(-(((u - 0.2) * a) ** 2) * 0.5);
    r += COL.blue[0] * m2 * 0.5;
    g += COL.blue[1] * m2 * 0.5;
    b += COL.blue[2] * m2 * 0.6;

    const dx = (u - 0.74) * a;
    const dy = (v - 0.5) * 1.9;
    const rr = Math.hypot(dx, dy);
    const th = Math.atan2(dy, dx);
    const arms = 0.5 + 0.5 * Math.cos(2 * (th - 3.4 * Math.log(rr + 0.03)));
    const gal = Math.exp((-rr * rr) / 0.07) * (0.25 + 0.75 * arms * arms);
    const core = Math.exp((-rr * rr) / 0.0025);
    r += (190 * gal + 255 * core) * 0.85;
    g += (170 * gal + 235 * core) * 0.85;
    b += (255 * gal + 255 * core) * 0.85;

    const px = Math.floor(u * W);
    const py = Math.floor(v * H);
    const hs = hash(px >> 1, py >> 1, 7);
    if (hs > 0.9945) {
      const s = 140 + hash(px, py, 3) * 115;
      r += s;
      g += s;
      b += s;
    }
    return [r, g, b];
  },

  paw(u, v, a) {
    let r = 12, g = 8, b = 20;
    const k = 0.5 + 0.5 * Math.sin(u * 3.1 + 0.8);
    r += COL.pink[0] * 0.09 * k;
    g += COL.pink[1] * 0.02 * k;
    b += COL.pink[2] * 0.07 * k;
    r += COL.amber[0] * 0.08 * (1 - k);
    g += COL.amber[1] * 0.05 * (1 - k);
    b += COL.amber[2] * 0.01 * (1 - k);

    const cell = 0.2;
    const X = (u * a + v * 0.35) / cell;
    const Y = (v / cell) * 1.0;
    const ix = Math.floor(X + (Math.floor(Y) % 2) * 0.5);
    const iy = Math.floor(Y);
    const fx = X + (iy % 2) * 0.5 - ix - 0.5;
    const fy = Y - iy - 0.5;
    const ang = (((ix * 7 + iy * 13) % 5) - 2) * 0.22;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const x = fx * ca - fy * sa;
    const y = fx * sa + fy * ca;
    const pad = smooth(0.2, 0.17, Math.hypot(x * 1.05, (y - 0.1) * 1.25));
    const toes = [[-0.26, -0.12], [-0.09, -0.27], [0.09, -0.27], [0.26, -0.12]]
      .reduce((m, [tx, ty]) => Math.max(m, smooth(0.09, 0.07, Math.hypot(x - tx, (y - ty) * 1.15))), 0);
    const paw = Math.max(pad, toes) * (0.05 + 0.04 * k);
    return [r + 255 * paw, g + 220 * paw, b + 240 * paw];
  },

  glow(u, v, a) {
    const dx = (u - 0.86) * a;
    const dy = v - 0.15;
    const k = Math.exp(-(dx * dx + dy * dy) / 0.16);
    const k2 = Math.exp(-(((u - 0.05) * a) ** 2 + (v - 1.05) ** 2) / 0.1) * 0.45;
    return [
      COL.amber[0] * k + COL.pink[0] * k2,
      COL.amber[1] * k + COL.pink[1] * k2,
      COL.amber[2] * k + COL.pink[2] * k2
    ];
  }
};

export function hasBannerStyle(id) {
  return Object.prototype.hasOwnProperty.call(STYLES, String(id || ''));
}

export function renderBannerRgba(id, width, height) {
  const fn = STYLES[id] || STYLES.aurora;
  const w = Math.max(8, Math.min(1200, width | 0));
  const h = Math.max(8, Math.min(600, height | 0));
  const out = new Uint8ClampedArray(w * h * 4);
  const a = w / h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const v = (y + 0.5) / h;
      const c = fn(u, v, a, w, h);
      const vg = 1 - 0.38 * smooth(0.55, 1.25, Math.hypot((u - 0.5) * 1.5, (v - 0.5) * 1.9));
      const n = (hash(x, y, 1) - 0.5) * 3;
      const i = (y * w + x) * 4;
      out[i] = clamp(8 + c[0] * vg + n);
      out[i + 1] = clamp(8 + c[1] * vg + n);
      out[i + 2] = clamp(12 + c[2] * vg + n);
      out[i + 3] = 255;
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.allocUnsafe(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.concat([tag, data]);
  const crc = Buffer.allocUnsafe(4);
  crc.writeUInt32BE(crc32(crcBuf), 0);
  return Buffer.concat([len, tag, data, crc]);
}

export function encodeRgbaToPng(rgba, width, height) {
  const w = Math.max(1, width | 0);
  const h = Math.max(1, height | 0);
  const stride = w * 4;
  const raw = Buffer.allocUnsafe((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0 (None)
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }

  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

const PNG_CACHE = new Map();

export function renderBannerPng(id, width = 600, height = 200) {
  const cleanId = hasBannerStyle(id) ? id : 'aurora';
  const w = Math.max(8, Math.min(1200, width | 0));
  const h = Math.max(8, Math.min(600, height | 0));
  const key = `${cleanId}:${w}x${h}`;
  if (PNG_CACHE.has(key)) return PNG_CACHE.get(key);
  const rgba = renderBannerRgba(cleanId, w, h);
  const png = encodeRgbaToPng(rgba, w, h);
  if (PNG_CACHE.size >= 36) {
    const oldest = PNG_CACHE.keys().next().value;
    if (oldest) PNG_CACHE.delete(oldest);
  }
  PNG_CACHE.set(key, png);
  return png;
}
