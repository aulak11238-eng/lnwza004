import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// แผงนี้เป็นไฟล์ JSX นำเข้าตรง ๆ ใน node ไม่ได้
// เทสต์ชุดนี้จึงตรวจจากซอร์สว่าปุ่ม ปลายทาง และตัวกันพลาดยังอยู่ครบ
// ส่วนชนิดข้อมูลให้ tsc ตรวจแยกต่างหาก

const here = path.dirname(fileURLToPath(import.meta.url));
const panel = readFileSync(path.join(here, 'GuildCleanupPanel.tsx'), 'utf8');
const adminPage = readFileSync(path.join(here, '..', 'pages', 'BotAdminPage.tsx'), 'utf8');

test('panel calls the cleanup endpoints', () => {
  for (const endpoint of [
    '/api/bot/guild-cleanup/preview',
    '/api/bot/guild-cleanup',
    '/api/bot/guild-cleanup/test-resource'
  ]) {
    assert.ok(panel.includes(endpoint), `missing ${endpoint}`);
  }
});

test('delete payload carries exact confirm text and impact acknowledgement', () => {
  assert.match(panel, /confirmName: typedConfirm/);
  assert.match(panel, /previewId: target\.previewId/);
  assert.match(panel, /doubleConfirmed: acknowledged/);
  assert.match(panel, /confirmMembers: acknowledged/);
  assert.match(panel, /typed === confirmText/);
});

test('every action guards against double submit while busy', () => {
  const guards = panel.match(/if \(busyRef\.current/g) || [];
  assert.ok(guards.length >= 4, `expected busy guards in all handlers, got ${guards.length}`);
  assert.match(panel, /disabled=\{!canDelete\}/);
});

test('admin and above-bot roles are blocked with a reason', () => {
  assert.match(panel, /ยศนี้มีสิทธิ์ผู้ดูแล/);
  assert.match(panel, /อยู่สูงกว่ายศของบอท/);
  assert.match(panel, /@everyone/);
  assert.match(panel, /ปุ่มลบยังกดไม่ได้/);
});

test('important channels get a strong warning before delete', () => {
  assert.match(panel, /ห้องนี้เป็นห้องสำคัญของเซิร์ฟ/);
  assert.match(panel, /looksLikeSystemChannel/);
  assert.match(panel, /ใช้อยู่ตรงไหนบ้าง/);
});

test('missing backend endpoint is explained instead of a raw failure', () => {
  assert.match(panel, /status === 404/);
  assert.match(panel, /เซิร์ฟเวอร์ยังไม่มีระบบ/);
  assert.match(panel, /ยังไม่มีอะไรถูกลบหรือสร้าง/);
});

test('test resource, delete and recreate live on the same panel', () => {
  assert.match(panel, /สร้าง\$\{kindWord\}ใช้งาน/);
  assert.match(panel, /ตรวจผลกระทบก่อนลบ/);
  assert.match(panel, /action: 'create'/);
  assert.match(panel, /สร้างใหม่/);
});

test('working, success and error states are all shown', () => {
  assert.match(panel, /tone: 'working'/);
  assert.match(panel, /tone: 'success'/);
  assert.match(panel, /tone: 'error'/);
  assert.match(panel, /aria-live="polite"/);
});

test('BotAdminPage mounts the panel with existing guild resources', () => {
  assert.match(adminPage, /import \{ GuildCleanupPanel \}/);
  assert.match(adminPage, /id="admin-guild-cleanup"/);
  assert.match(adminPage, /channels=\{resources\.textChannels\}/);
  assert.match(adminPage, /roles=\{resources\.roles\}/);
  assert.match(adminPage, /label: 'ลบห้องและยศ'/);
});
