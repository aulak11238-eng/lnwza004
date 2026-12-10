import fs from 'fs';
import path from 'path';

export function listGifAssets(rootDir) {
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  return entries
    .filter(e => e.isFile() && /\.gif$/i.test(e.name) && !e.name.includes('..'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e, idx) => {
      const fullPath = path.resolve(rootDir, e.name);
      const stat = fs.statSync(fullPath);
      return {
        id: `gif_${idx + 1}`,
        name: e.name,
        label: `GIF ร้าน #${idx + 1}`,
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
