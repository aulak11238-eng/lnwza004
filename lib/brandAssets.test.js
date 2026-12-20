import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_VERSION } from './version.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('รูปแบรนด์อยู่ใน public/brand และทุกจุดชี้มาที่เดียวกัน', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'public/brand/meovv-avatar.png')));
  assert.ok(fs.existsSync(path.join(ROOT, 'public/brand/meovv-cover.gif')));
  for (const file of ['index.html', 'src/components/AuthModal.tsx', 'lib/assets.js', 'server.js']) {
    assert.doesNotMatch(read(file), /assets\/aistudio/, file);
  }
  assert.match(read('index.html'), /\/brand\/meovv-avatar\.png/);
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
