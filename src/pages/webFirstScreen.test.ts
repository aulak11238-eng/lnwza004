import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// กันจุดที่เคยพังบนหน้าเว็บจริง: ตัวเลขโมเดลไม่ตรงตัวเลือก
// ฮีโร่มือถือยาวจนไม่เห็นสินค้า แท็บบอทโชว์ทุกส่วนยาวทั้งหน้า
// ส่วนลบห้อง/ยศเปิดค้าง และโครงรอโหลดเทาเต็มจอ

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

test('หัวหน้า AI ไม่บอก 0 โมเดลระหว่างโหลด และตัวเลขมาจากรายชื่อเดียวกับตัวเลือก', () => {
  const ai = read('src/pages/AiPage.tsx');
  assert.match(ai, /models\.length > 0\s*\n?\s*\? `\$\{models\.length\} โมเดล/);
  assert.match(ai, /กำลังโหลดรายชื่อโมเดล…/);
  assert.match(ai, /ยังไม่มีโมเดลพร้อมใช้ตอนนี้/);
  // ป้ายเทียบโมเดลโผล่เฉพาะตอนมีโมเดลพร้อมใช้ตัวเดียวจริง ๆ
  assert.match(ai, /availableModels\.length === 1/);
});

test('ฮีโร่หน้าร้านบนมือถือสั้นลง สินค้าใบแรกขึ้นจอแรก', () => {
  const store = read('src/pages/StorePage.tsx');
  assert.match(store, /relative pt-1 sm:pt-8 pb-4 sm:pb-7/);
  assert.match(store, /text-\[27px\] sm:text-\[48px\]/);
  assert.match(store, /line-clamp-2 sm:line-clamp-none/);
  assert.match(store, /aspect-\[16\/9\] sm:aspect-\[16\/10\]/);
});

test('ทุกส่วนในเมนูแอดมินมีกฎโชว์ทีละส่วนครบ ไม่มีส่วนไหนหลุดจนโชว์ทั้งหน้า', () => {
  const page = read('src/pages/BotAdminPage.tsx');
  const css = read('src/index.css');
  const navIds = [...page.matchAll(/\{ id: '(admin-[a-z-]+)', label:/g)].map(m => m[1]);
  assert.ok(navIds.length >= 20, `เมนูแอดมินเหลือน้อยผิดปกติ: ${navIds.length}`);
  for (const id of navIds) {
    assert.ok(
      css.includes(`[data-admin-focus-section="${id}"]`),
      `ส่วน ${id} ไม่มีกฎโชว์ทีละส่วน กดเมนูแล้วจะเห็นทุกส่วนยาวทั้งหน้า`
    );
  }
  assert.match(page, /const \[focusMode, setFocusMode\] = useState\(true\)/);
});

test('ส่วนลบห้องและยศพับไว้ก่อน กดเมนูถึงเปิด', () => {
  const page = read('src/pages/BotAdminPage.tsx');
  assert.match(page, /const \[cleanupOpen, setCleanupOpen\] = useState\(false\)/);
  assert.match(page, /<details\s*\n?\s*open=\{cleanupOpen\}/);
  assert.match(page, /if \(item\.id === 'admin-guild-cleanup'\) setCleanupOpen\(true\)/);
  assert.match(page, /ส่วนอันตราย/);
});

test('โครงรอโหลดไม่เทาเต็มจอและสั้นลง', () => {
  const app = read('src/App.tsx');
  assert.doesNotMatch(app, /h-40 rounded-3xl bg-white\/\[0\.06\] animate-pulse/);
  assert.match(app, /กำลังเปิดหน้านี้ให้…/);

  const css = read('src/index.css');
  assert.match(css, /\.skeleton-block \{[^}]*rgba\(225,45,132/);

  const skeleton = read('src/components/LoadingSkeleton.tsx');
  assert.match(skeleton, /Math\.min\(Math\.max\(rows, 1\), 2\)/);
  assert.doesNotMatch(skeleton, /skeleton-block h-11/);

  const store = read('src/pages/StorePage.tsx');
  assert.doesNotMatch(store, /skeleton-block aspect-\[4\/3\]/);
  assert.match(store, /n > 2 \? 'hidden sm:block'/);
});
