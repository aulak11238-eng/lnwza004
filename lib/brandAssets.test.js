import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_VERSION } from './version.js';
import { GIF_PRESETS } from './gifs.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('รูปแบรนด์ แบนเนอร์ และ favicon เป็นภาพแจกฟรีภายนอก ไม่ใช่ SVG วาดเอง', () => {
  for (const file of ['index.html', 'src/components/AuthModal.tsx', 'lib/assets.js', 'server.js']) {
    assert.doesNotMatch(read(file), /assets\/aistudio/, file);
  }
  assert.match(read('index.html'), /images\.pexels\.com\/photos\/34216550/);
  assert.doesNotMatch(read('index.html'), /\/brand\/meovv-avatar\.svg|\/favicon\.svg/);
  assert.match(read('src/utils/brand.ts'), /lib\/freeImages\.js/);
});

// ไล่ไฟล์ต้นทางทั้งหมด หา path ภาพที่ชี้เข้าเว็บเราเอง
function sourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...sourceFiles(rel));
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(rel);
  }
  return out;
}

test('ทุก path ภาพใน src lib bot index.html server.js มีไฟล์รองรับจริง', () => {
  // ต้องสแกน bot ด้วย รูปหัวแผง Discord อยู่ในนั้น เคยหลุดเพราะไม่สแกน
  const files = [...sourceFiles('src'), ...sourceFiles('lib'), ...sourceFiles('bot'), 'index.html', 'server.js', 'public/manifest.webmanifest'];
  // ชื่อ GIF รุ่นเก่ามีเส้นทางส่งไปรูปแจกฟรี ไม่ต้องมีไฟล์ใน repo
  const generated = new Set([...GIF_PRESETS.map(p => `/${p.filename}`), '/meovv-aurora.gif', '/meovv-cyber.gif', '/meovv-vip.gif']); // ชื่อไฟล์รุ่นเก่ามีเส้นทางส่งไปรูปแจกฟรี
  const missing = [];

  for (const file of files) {
    const text = read(file).replace("'/favicon.ico', (_req, res) => res.redirect(302, PANEL_THUMBNAIL_URL)", ''); // ทางส่งต่อไอคอนเก่าไปรูปแจกฟรี ไม่ใช่ไฟล์ไบนารี
    // ภาพไบนารีชุดเดิมส่งขึ้น GitHub ไม่ได้ ห้ามมีจุดไหนอ้างถึงอีก
    // ยกเว้น /banner/<id>.png ซึ่งเป็นเส้นทางรุ่นเก่าส่งต่อไปรูปแจกฟรี
    // ไม่ใช่ไฟล์ไบนารีใน repo
    assert.doesNotMatch(
      text,
      /meovv-avatar\.png|meovv-cover\.gif|favicon\.ico/,
      `${file} ยังอ้างภาพไบนารีชุดเดิม`
    );
    const refs = new Set();
    for (const m of text.matchAll(/['"`](\/[A-Za-z0-9_./-]+\.(?:svg|png|gif|ico|jpg|jpeg|webp))['"`]/g)) refs.add(m[1]);
    for (const m of text.matchAll(/https:\/\/meovvverse\.ai\.studio(\/[A-Za-z0-9_./-]+\.(?:svg|png|gif|ico|jpg|jpeg|webp))/g)) refs.add(m[1]);
    for (const ref of refs) {
      if (generated.has(ref)) continue;
      if (ref === '/favicon.ico') continue; // เซิร์ฟเวอร์ส่งต่อไปรูปแจกฟรี
      if (/^\/banner\/[^/]+\.(?:svg|png)$/.test(ref)) continue; // เส้นทางรุ่นเก่าส่งต่อไปรูปแจกฟรี
      if (/^\/cards\/luma\/[^/]+\.(?:svg|png)$/.test(ref)) continue; // เส้นทางรูปการ์ดรุ่นเก่าส่งต่อไปรูปแจกฟรี
      if (ref.startsWith('/uploads/')) continue; // ไฟล์ผู้ใช้อัปโหลดตอนใช้งานจริง
      if (/^\/(?:brand|banner|cards\/luma)\//.test(ref)) continue; // พาธตั้งต้นรุ่นเก่าแปลงเป็นรูปแจกฟรีทุกทาง
      if (!fs.existsSync(path.join(ROOT, 'public', ref))) missing.push(`${file} -> ${ref}`);
    }
  }
  assert.deepEqual(missing, [], `path ภาพที่ไม่มีไฟล์ใน public:\n${missing.join('\n')}`);
});

test('เลขรุ่นในหน้าเว็บกับ manifest ตรงกับรุ่นแอป', () => {
  assert.match(read('index.html'), new RegExp(`meovv-version" content="${APP_VERSION.replace(/\./g, '\\.')}"`));
  const manifest = JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(manifest.version, APP_VERSION);
});

test('ตัว build กันโฟลเดอร์ไฟล์ส่วนตัวออกจาก dist', () => {
  const vite = read('vite.config.ts');
  assert.match(vite, /assets\/aistudio/);
  assert.match(vite, /rmSync/);
});
