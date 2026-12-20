import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_STEPS,
  SAFE_ROLE_PERMISSIONS,
  blueprintFromSentence,
  createLiveDemoSession,
  demoReducer,
  createDemoState,
  demoView,
  getTemplate,
  listTemplates
} from './onboarding.js';
import { dangerousPermissionNames } from './roleGuard.js';

const DANGEROUS_NAMES = [
  'Administrator', 'KickMembers', 'BanMembers', 'ManageChannels',
  'ManageGuild', 'ManageRoles', 'ManageWebhooks'
];

test('มีเทมเพลตอย่างน้อย 6 แบบครบหมวดที่กำหนด โครงครบและ setup ~3 นาที', () => {
  const templates = listTemplates();
  assert.ok(templates.length >= 6);
  const ids = templates.map(t => t.id);
  for (const id of ['shop', 'community', 'game-clan', 'thai-fandom', 'studio-freelance', 'cafe']) {
    assert.ok(ids.includes(id), id);
  }
  for (const t of templates) {
    assert.ok(t.categories.length >= 3, t.id);
    assert.ok(t.categories.every(c => c.channels.length >= 1), t.id);
    assert.ok(t.roles.length >= 3, t.id);
    assert.ok(t.sampleProducts.length >= 2, t.id);
    assert.ok(t.setupChecklist.length >= 4, t.id);
    assert.ok(t.estimatedSetupMinutes > 0 && t.estimatedSetupMinutes <= 3.5, `${t.id} ${t.estimatedSetupMinutes}`);
    const sum = t.setupChecklist.reduce((s, step) => s + step.minutes, 0);
    assert.equal(Math.round(sum * 10) / 10, t.estimatedSetupMinutes);
  }
});

test('ยศทุกเทมเพลตไม่มีสิทธิ์ผู้ดูแล และยศทีมงานเป็น manual-only เสมอ', () => {
  for (const t of listTemplates()) {
    for (const r of t.roles) {
      for (const perm of r.permissions) {
        assert.ok(SAFE_ROLE_PERMISSIONS.includes(perm), `${t.id}/${r.name}/${perm}`);
        assert.ok(!DANGEROUS_NAMES.includes(perm), `${t.id}/${r.name}/${perm}`);
      }
      assert.deepEqual(dangerousPermissionNames(0n), []);
      if (r.permissions.some(p => ['ManageMessages', 'ManageThreads', 'MuteMembers', 'MoveMembers'].includes(p))) {
        assert.equal(r.assignable, 'manual-only', `${t.id}/${r.name}`);
      }
    }
  }
});

test('สินค้าตัวอย่างถูกกฎ ไม่มี nitro/บัญชี/โทเคน/ปั้ม/K-pop', () => {
  const banned = /nitro|ขายบัญชี|โทเคน|ปั้ม|k-?pop/i;
  for (const t of listTemplates()) {
    for (const p of t.sampleProducts) {
      assert.ok(!banned.test(`${p.title} ${p.description}`), `${t.id}/${p.title}`);
      assert.equal(p.isSample, true);
      assert.ok(p.priceThb > 0);
    }
  }
});

test('getTemplate คืนสำเนา แก้แล้วไม่กระทบต้นฉบับ และ id ไม่รู้จักคืน null', () => {
  const a = getTemplate('shop');
  a.categories[0].channels.push({ name: 'แฮ็ก', type: 'text', topic: '', visibility: 'public' });
  assert.ok(!getTemplate('shop').categories[0].channels.some(c => c.name === 'แฮ็ก'));
  assert.equal(getTemplate('ไม่มีจริง'), null);
});

test('blueprintFromSentence เลือกเทมเพลตจาก keyword ไทย/อังกฤษแบบ deterministic', () => {
  const cases = [
    ['อยากเปิดร้านขายของทำมือ มีหน้าร้านและรีวิวลูกค้า', 'shop'],
    ['I want a coffee cafe with menu and booking', 'cafe'],
    ['ทำแคลนเกม หาทีมลงแรงก์ มีห้องเสียง', 'game-clan'],
    ['สตูดิโอฟรีแลนซ์รับงานออกแบบและตัดต่อ', 'studio-freelance'],
    ['ด้อมแฟนอาร์ตต้นฉบับไทย T-pop', 'thai-fandom'],
    ['ชุมชนกลุ่มเพื่อนคุยกันทั่วไป', 'community']
  ];
  for (const [sentence, expected] of cases) {
    const bp = blueprintFromSentence(sentence);
    assert.equal(bp.templateId, expected, sentence);
    assert.equal(bp.needsAiKey, false);
    assert.equal(bp.source, 'keyword');
    // deterministic: เรียกซ้ำได้ผลเหมือนเดิมเป๊ะ
    assert.deepEqual(blueprintFromSentence(sentence), bp);
  }
});

test('blueprint ตัดคำขอผิดกฎ/ยศสิทธิ์สูงออกและเตือน ไม่แจกยศอันตราย', () => {
  const bp = blueprintFromSentence('เปิดร้านขายบัญชีและ nitro แจกยศแอดมินเต็ม ปั้มสมาชิกให้หน่อย');
  assert.ok(bp.warnings.length >= 3);
  const allText = JSON.stringify(bp);
  for (const perm of DANGEROUS_NAMES) assert.ok(!allText.includes(`"${perm}"`), perm);
  for (const r of bp.roles) {
    assert.ok(r.permissions.every(p => SAFE_ROLE_PERMISSIONS.includes(p)));
  }
  assert.ok(bp.sampleProducts.every(p => !/nitro|บัญชี/i.test(p.title)));
});

test('blueprint ดึงชื่อจากประโยคและเพิ่มห้องตามฟีเจอร์ที่ขอ', () => {
  const bp = blueprintFromSentence('อยากเปิดคาเฟ่ชื่อ "แมวอ้วนคาเฟ่" มีห้องเสียงและเปิดตั๋วจองโต๊ะ');
  assert.equal(bp.templateId, 'cafe');
  assert.equal(bp.name, 'แมวอ้วนคาเฟ่');
  assert.ok(bp.features.includes('voice'));
  assert.ok(bp.features.includes('ticket'));
  const channelNames = bp.categories.flatMap(c => c.channels.map(ch => ch.name));
  assert.ok(channelNames.some(n => n.includes('เสียง')));
  // ประโยคว่าง/ไม่เข้า keyword ใดเลย -> คอมมูนิตี้พื้นฐาน ไม่พัง
  assert.equal(blueprintFromSentence('').templateId, 'community');
  assert.equal(blueprintFromSentence(null).templateId, 'community');
});

test('live demo guest เดินครบ 4 ขั้น progress และเวลาที่ใช้ถูกต้อง', () => {
  let clock = 1_000_000;
  const session = createLiveDemoSession({ now: () => clock });
  let view = session.view();
  assert.equal(view.guest, true);
  assert.equal(view.requiresLogin, false);
  assert.equal(view.step, 'choose-template');
  assert.equal(view.progressPercent, 25);
  assert.equal(view.preview, null);

  clock += 10_000;
  view = session.selectTemplate('shop');
  assert.equal(view.step, 'customize-name');
  assert.equal(view.progressPercent, 50);
  assert.equal(view.elapsedSeconds, 10);

  clock += 20_000;
  view = session.setName('ร้านแมวของฉัน');
  assert.equal(view.step, 'preview');
  assert.equal(view.progressPercent, 75);
  assert.equal(view.preview.shopPreview.name, 'ร้านแมวของฉัน');
  assert.ok(view.preview.shopPreview.products.length >= 2);
  assert.ok(view.preview.serverPreview.categories.length >= 3);
  assert.ok(view.preview.serverPreview.roles.every(r => !('permissions' in r)));

  clock += 30_000;
  view = session.confirm();
  assert.equal(view.step, 'ready-invite');
  assert.equal(view.progressPercent, 100);
  assert.equal(view.readyToInvite, true);
  assert.equal(view.elapsedSeconds, 60);
  // เวลาหยุดเดินหลังจบ (completedAtMs)
  clock += 999_000;
  assert.equal(session.view().elapsedSeconds, 60);
});

test('live demo จากประโยคเดียวและย้อนกลับ/เริ่มใหม่ได้', () => {
  const session = createLiveDemoSession({ now: () => 5000 });
  let view = session.fromSentence('อยากเปิดร้านขายขนมโฮมเมด');
  assert.equal(view.templateId, 'shop');
  assert.equal(view.step, 'customize-name');
  view = session.back();
  assert.equal(view.step, 'choose-template');
  assert.equal(view.templateId, null);
  view = session.selectTemplate('cafe');
  view = session.reset();
  assert.equal(view.step, 'choose-template');
  assert.equal(view.elapsedSeconds, 0);
});

test('live demo ข้ามขั้นไม่ได้และปฏิเสธอินพุตไม่ถูกต้อง', () => {
  const state = createDemoState(0);
  assert.throws(() => demoReducer(state, { type: 'confirm' }, 1), err => err.code === 'invalid_transition');
  assert.throws(() => demoReducer(state, { type: 'set-name', name: 'ร้าน' }, 1), err => err.code === 'invalid_transition');
  assert.throws(() => demoReducer(state, { type: 'select-template', templateId: 'ไม่มี' }, 1), err => err.code === 'unknown_template');
  assert.throws(() => demoReducer(state, { type: 'blueprint', sentence: 'ก' }, 1), err => err.code === 'sentence_too_short');
  assert.throws(() => demoReducer(state, { type: 'back' }, 1), err => err.code === 'invalid_transition');
  assert.throws(() => demoReducer(state, { type: 'hack' }, 1), err => err.code === 'unknown_action');

  const session = createLiveDemoSession({ now: () => 0 });
  session.selectTemplate('shop');
  assert.throws(() => session.setName('@everyone'), err => err.code === 'name_too_short');
  assert.equal(DEMO_STEPS.length, 4);
  assert.equal(demoView(createDemoState(100), 100).elapsedMs, 0);
});
