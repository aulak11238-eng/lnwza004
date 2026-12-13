import fs from 'fs';
import path from 'path';
import { GIF_PRESETS } from './gifs.js';

const PRESET_MAP = new Map(GIF_PRESETS.map((p, idx) => [p.filename, { ...p, order: idx }]));

export function listGifAssets(rootDir) {
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  const files = entries
    .filter(e => e.isFile() && /\.gif$/i.test(e.name) && !e.name.includes('..'))
    .sort((a, b) => {
      const pa = PRESET_MAP.get(a.name);
      const pb = PRESET_MAP.get(b.name);
      if (pa && pb) return pa.order - pb.order;
      if (pa) return -1;
      if (pb) return 1;
      return a.name.localeCompare(b.name);
    });

  let customIdx = 0;
  return files.map((e, idx) => {
    const fullPath = path.resolve(rootDir, e.name);
    const stat = fs.statSync(fullPath);
    const preset = PRESET_MAP.get(e.name);
    let label = preset?.label;
    let hint = preset?.hint || 'แบนเนอร์อนิเมชั่นร้าน';
    if (!label) {
      customIdx++;
      label = `ดาร์กแฟนตาซี #${customIdx}`;
      hint = 'แบนเนอร์ GIF ร้านค้า';
    }
    return {
      id: preset?.id || `gif_${idx + 1}`,
      name: e.name,
      label,
      hint,
      url: `/${encodeURIComponent(e.name)}`,
      rawPath: `/${e.name}`,
      sizeKb: Math.round((stat.size / 1024) * 10) / 10
    };
  });
}

export function resolveSafeGif(rootDir, filename) {
  if (!/\.gif$/i.test(filename || '')) return null;
  const match = listGifAssets(rootDir).find(g => g.name === filename);
  if (!match) return null;
  const resolved = path.resolve(rootDir, match.name);
  if (!resolved.startsWith(path.resolve(rootDir) + path.sep)) return null;
  return resolved;
}
