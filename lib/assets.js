import fs from 'fs';
import path from 'path';
import { GIF_PRESETS } from './gifs.js';

const PRESET_MAP = new Map(GIF_PRESETS.map((p, idx) => [p.filename, { ...p, order: idx }]));
const FEATURED_COVER_GIF = '/assets/aistudio/d136e6b3a8e7bcd_file_00000000ef908207b2428467213abc1f_speed_0.75_9d967264.gif';

export function listGifAssets(rootDir) {
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  const files = entries
    .filter(e => e.isFile() && /\.gif$/i.test(e.name) && !e.name.includes('..') && PRESET_MAP.has(e.name))
    .sort((a, b) => PRESET_MAP.get(a.name).order - PRESET_MAP.get(b.name).order);

  const list = files.map((e, idx) => {
    const fullPath = path.resolve(rootDir, e.name);
    const stat = fs.statSync(fullPath);
    const preset = PRESET_MAP.get(e.name);
    return {
      id: preset?.id || `gif_${idx + 1}`,
      name: e.name,
      label: preset?.label || e.name.replace(/\.gif$/i, ''),
      hint: preset?.hint || 'แบนเนอร์อนิเมชั่นร้าน',
      url: `/${encodeURIComponent(e.name)}`,
      rawPath: `/${e.name}`,
      sizeKb: Math.round((stat.size / 1024) * 10) / 10
    };
  });

  const coverPath = path.join(rootDir, 'public', FEATURED_COVER_GIF);
  if (fs.existsSync(coverPath)) {
    const stat = fs.statSync(coverPath);
    list.unshift({
      id: 'meovv-white-cat',
      name: path.basename(FEATURED_COVER_GIF),
      label: 'ปกแมวขาว meovv',
      hint: 'ภาพปกอนิเมชั่นประจำเว็บไซต์',
      url: FEATURED_COVER_GIF,
      rawPath: FEATURED_COVER_GIF,
      sizeKb: Math.round((stat.size / 1024) * 10) / 10
    });
  }

  return list;
}

export function resolveSafeGif(rootDir, filename) {
  if (!/\.gif$/i.test(filename || '')) return null;
  const match = listGifAssets(rootDir).find(g => g.name === filename && PRESET_MAP.has(g.name));
  if (!match) return null;
  const resolved = path.resolve(rootDir, match.name);
  if (!resolved.startsWith(path.resolve(rootDir) + path.sep)) return null;
  return resolved;
}
