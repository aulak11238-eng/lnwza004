import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { summarizeRuntime } from './statusRuntime.ts';

// อาการจริง: แผงหลักใน Discord โชว์รุ่นบอทกับรหัสเครื่อง แต่หน้า
// /status โชว์แค่รุ่นเว็บ เทียบกันไม่ได้ว่ามีบอทตัวเก่าค้างอยู่ไหม

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('status: รุ่นเว็บกับบอทตรงกัน โชว์รหัสเครื่อง ไม่มีคำเตือน', () => {
  const out = summarizeRuntime({
    appVersion: '2.51.0',
    botVersion: '2.51.0',
    instanceId: 'abcd1234',
    versionMatch: true,
    botOnline: true
  });
  assert.equal(out.match, 'match');
  assert.equal(out.warningTh, '');
  assert.match(out.lineTh, /เว็บรุ่น 2\.51\.0/);
  assert.match(out.lineTh, /บอทรุ่น 2\.51\.0/);
  assert.match(out.lineTh, /เครื่อง abcd1234/);
  assert.match(out.lineTh, /รุ่นตรงกัน/);
});

test('status: รุ่นไม่ตรงกัน เตือนชัดพร้อมเลขรุ่นและรหัสเครื่อง', () => {
  const out = summarizeRuntime({
    appVersion: '2.51.0',
    botVersion: '2.50.0',
    instanceId: 'old12345',
    versionMatch: false,
    botOnline: true
  });
  assert.equal(out.match, 'mismatch');
  assert.match(out.warningTh, /รุ่นเว็บกับรุ่นบอทไม่ตรงกัน/);
  assert.match(out.warningTh, /เว็บรุ่น 2\.51\.0/);
  assert.match(out.warningTh, /บอทรุ่น 2\.50\.0/);
  assert.match(out.warningTh, /เครื่อง old12345/);
  assert.match(out.warningTh, /รีสตาร์ทบอท/);
});

test('status: บอทยังไม่รายงานรุ่น บอกตรง ๆ ไม่เดาว่าตรงหรือไม่ตรง', () => {
  const out = summarizeRuntime(
    { appVersion: '', botVersion: null, instanceId: null, versionMatch: null },
    '2.51.0'
  );
  assert.equal(out.webVersion, '2.51.0');
  assert.equal(out.botVersion, '');
  assert.equal(out.instanceId, '');
  assert.equal(out.match, 'unknown');
  assert.equal(out.warningTh, '');
  assert.match(out.lineTh, /บอทยังไม่รายงานรุ่น/);
  assert.match(out.lineTh, /ยังไม่มีรหัสเครื่อง/);
});

test('status: ธง versionMatch ขัดกับเลขรุ่น ให้เลขรุ่นที่โชว์ชนะ', () => {
  const out = summarizeRuntime({
    appVersion: '2.51.0',
    botVersion: '2.51.0',
    instanceId: 'abcd1234',
    versionMatch: false
  });
  assert.equal(out.match, 'match');
  assert.equal(out.warningTh, '');
});

test('status: /api/status ส่งรุ่นบอท รหัสเครื่อง และผลเทียบรุ่นออกมาด้วย', () => {
  const server = readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const endpoint = server.match(/app\.get\('\/api\/status'[\s\S]*?\n\}\);/)?.[0] || '';
  assert.match(endpoint, /runtime: \{/);
  assert.match(endpoint, /appVersion: APP_VERSION/);
  assert.match(endpoint, /botVersion/);
  assert.match(endpoint, /getRuntimeIdentity\(\)/);
  assert.match(endpoint, /instanceId: identity\.answeringInstanceId/);
  assert.match(endpoint, /ownInstanceId: identity\.ownInstanceId/);
  assert.match(endpoint, /versionMatch:/);

  const page = readFileSync(path.join(ROOT, 'src/pages/StatusPage.tsx'), 'utf8');
  assert.match(page, /statusJson\.runtime/);
  assert.match(page, /รุ่นเว็บ/);
  assert.match(page, /รุ่นบอทตัวที่ตอบ/);
  assert.match(page, /รหัสเครื่อง/);
  assert.match(page, /runtime\.warningTh/);
});

test('status: เจ้าของสิทธิ์ตอบปุ่มเป็นอีกเครื่อง เตือนชัดทั้งสองรหัส', () => {
  const out = summarizeRuntime({
    appVersion: '2.52.0',
    botVersion: '2.52.0',
    instanceId: 'aaaa1111',
    versionMatch: true,
    leaseOwner: false,
    leaseHolderInstanceId: 'bbbb2222',
    leaseHolderVersion: '2.52.0',
    answeringInstanceId: 'bbbb2222',
    ownInstanceId: 'aaaa1111',
    leaseFresh: true,
    botOnline: true
  });
  // รหัสที่โชว์คือตัวที่ตอบจริง ตัวเดียวกับแผงหลัก ไม่ใช่เครื่องเว็บนี้
  assert.equal(out.instanceId, 'bbbb2222');
  assert.equal(out.ownInstanceId, 'aaaa1111');
  assert.match(out.lineTh, /เครื่อง bbbb2222/);
  assert.match(out.warningTh, /ถือสิทธิ์ตอบปุ่มอยู่/);
  assert.match(out.warningTh, /เครื่อง bbbb2222/);
  assert.match(out.warningTh, /เครื่องบนหน้านี้คือ aaaa1111/);
  assert.match(out.warningTh, /คนละฐานข้อมูล/);
  assert.match(out.warningTh, /เปลี่ยนกุญแจบอท/);
  assert.doesNotMatch(out.warningTh, /ทดสอบ/);
});

test('status: เครื่องนี้ถือสิทธิ์เอง ไม่มีคำเตือนเรื่องบอทซ้อน', () => {
  const out = summarizeRuntime({
    appVersion: '2.52.0',
    botVersion: '2.52.0',
    instanceId: 'aaaa1111',
    versionMatch: true,
    leaseOwner: true,
    leaseHolderInstanceId: 'aaaa1111',
    leaseHolderVersion: '2.52.0',
    botOnline: true
  });
  assert.equal(out.warningTh, '');
});
