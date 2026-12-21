import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeBlueprint,
  analyzeGuild,
  analyzeSecurity,
  blueprintPromptSystemBlock,
  checkBlueprintMatchesPrompt,
  enforcePromptOnBlueprint,
  extractBlueprintRequests,
  extractStructure,
  normalizeDiscordGuildSnapshot
} from './analyze.js';

test('normalizeDiscordGuildSnapshot normalizes both REST and discord.js style fields', () => {
  const norm = normalizeDiscordGuildSnapshot({
    guild: {
      id: '100',
      name: 'Meovv Home',
      memberCount: 150,
      verificationLevel: 2,
      explicitContentFilter: 1,
      mfaLevel: 1,
      rulesChannelId: '201',
      features: ['COMMUNITY']
    },
    channels: [
      { id: '10', name: 'info', type: 4, rawPosition: 0 },
      { id: '201', name: 'rules', type: 0, parentId: '10', rawPosition: 0, topic: 'อ่านกฎ' }
    ],
    roles: [
      { id: '100', name: '@everyone', permissions: '0' },
      { id: '300', name: 'Admin', permissions: '8', color: 0xff0000, mentionable: false }
    ]
  });

  assert.equal(norm.guild.approximate_member_count, 150);
  assert.equal(norm.guild.verification_level, 2);
  assert.equal(norm.guild.rules_channel_id, '201');
  assert.equal(norm.channels[1].parent_id, '10');
  assert.equal(norm.roles[1].permissions, '8');
});

test('analyzeGuild and analyzeSecurity detect dangerous @everyone permissions', () => {
  const input = {
    guild: {
      id: '100',
      name: 'Risky Server',
      approximate_member_count: 120,
      verification_level: 0,
      explicit_content_filter: 0,
      mfa_level: 0
    },
    channels: [
      { id: 'c1', name: 'general', type: 0, parent_id: null, position: 0 },
      { id: 'c2', name: 'general', type: 0, parent_id: null, position: 1 },
      { id: 'c3', name: 'chat', type: 0, parent_id: null, position: 2 }
    ],
    roles: [
      { id: '100', name: '@everyone', permissions: String(8n | 131072n) }
    ]
  };

  const health = analyzeGuild(input);
  const sec = analyzeSecurity(input);

  assert.ok(health.score < 70);
  assert.equal(health.issues[0].level, 'critical');
  assert.equal(health.issues[0].id, 'everyone-perms');
  assert.ok(health.issues.some((i) => i.id === 'dup-names'));
  assert.ok(sec.items.some((i) => i.level === 'critical'));
});

test('extractStructure produces sorted categories and roles', () => {
  const tree = extractStructure({
    guild: { id: '1', name: 'Shop', features: [] },
    channels: [
      { id: 'cat2', name: 'Voice', type: 4, position: 2 },
      { id: 'cat1', name: 'Info', type: 4, position: 1 },
      { id: 'ch1', name: 'welcome', type: 0, parent_id: 'cat1', position: 0 },
      { id: 'ch2', name: 'lounge', type: 2, parent_id: 'cat2', position: 0 }
    ],
    roles: [
      { id: '1', name: '@everyone', permissions: '0', position: 0 },
      { id: '2', name: 'VIP', color: 0xffc24b, position: 2 }
    ]
  });

  assert.equal(tree.categories[0].name, 'Info');
  assert.equal(tree.categories[0].channels[0].kind, 'text');
  assert.equal(tree.categories[1].channels[0].kind, 'voice');
  assert.equal(tree.roles[0].color, '#ffc24b');
});

test('analyzeBlueprint scores complete blueprint high and flags missing rules/verify/logs', () => {
  const full = analyzeBlueprint({
    cats: [
      { name: 'ต้อนรับ', chs: [{ name: 'rules', type: 'text' }, { name: 'verify', type: 'text', tag: 'verify' }] },
      { name: 'ทีมงาน', chs: [{ name: 'admin-logs', type: 'text', access: 'staff' }] }
    ],
    roles: [{ name: 'Admin', perm: 'admin', color: '#ffc24b' }]
  });
  assert.equal(full.health.grade, 'A');
  assert.equal(full.security.grade, 'A');

  const bare = analyzeBlueprint({
    cats: [{ name: 'พูดคุย', chs: [{ name: 'chat', type: 'text' }] }],
    roles: []
  });
  assert.ok(bare.health.issues.some((i) => i.id === 'bp-rules'));
  assert.ok(bare.health.issues.some((i) => i.id === 'bp-verify'));
  assert.ok(bare.health.issues.some((i) => i.id === 'bp-logs'));
});

test('analyzeBlueprint: แบบร่างเปล่าไม่ได้เกรด A และคะแนนหักข้อแนะนำครบ', () => {
  const empty = analyzeBlueprint({});
  assert.equal(empty.health.score, 0);
  assert.equal(empty.health.grade, 'F');
  assert.equal(empty.security.score, 0);
  assert.ok(empty.health.issues.some((i) => i.id === 'bp-empty'));

  const bare = analyzeBlueprint({
    cats: [{ name: 'พูดคุย', chs: [{ name: 'chat', type: 'text' }] }],
    roles: []
  });
  // ห้องกฎ/ยืนยัน/บันทึกขาด 3 ข้อ อย่างน้อยต้องหักจาก 100 จริง
  assert.ok(bare.health.score <= 91, `score=${bare.health.score}`);
});


test('extractBlueprintRequests ดึงชื่อห้องที่พิมพ์จริง ไม่ใช่ชื่อที่เดาเอง', () => {
  const req = extractBlueprintRequests(
    'สร้างเซิร์ฟร้านเกม มีห้องประกาศ ห้องขายของ ห้องรีวิว ห้องเสียง 2 ห้อง ไม่เอาห้องกฎ สีม่วง'
  );
  assert.deepEqual(req.channels.map(c => c.name), ['ประกาศ', 'ขายของ', 'รีวิว']);
  assert.equal(req.voiceCount, 2);
  assert.deepEqual(req.forbidden, ['กฎ']);
  assert.equal(req.themeColor, '#8b5cf6');

  const named = extractBlueprintRequests(
    'ขอห้องชื่อ "ห้องลับของทีม" กับห้องคุยเรื่องแมว หมวดชื่อ โซนเพื่อน ยศชื่อ เพื่อนสนิท'
  );
  assert.deepEqual(named.channels.map(c => c.name), ['ห้องลับของทีม', 'คุยเรื่องแมว']);
  assert.deepEqual(named.categories, ['โซนเพื่อน']);
  assert.deepEqual(named.roles, ['เพื่อนสนิท']);

  const listed = extractBlueprintRequests('มีห้อง: ประกาศ, โปรโมชัน, เปิดตั๋ว และห้องเสียงชื่อ ห้องฟังเพลง');
  assert.deepEqual(listed.channels.map(c => c.name), ['ประกาศ', 'โปรโมชัน', 'เปิดตั๋ว', 'ห้องฟังเพลง']);
  assert.equal(listed.channels[3].type, 'voice');
});

test('enforcePromptOnBlueprint เติมห้องที่ขอด้วยคำเดิม ตัดห้องที่ไม่เอา และตรวจความตรง', () => {
  const prompt = 'มีห้องประกาศ ห้องขายของ ห้องเสียง 2 ห้อง ไม่เอาห้องกฎ สีม่วง';
  const fromModel = {
    themeColor: '#e12d84',
    cats: [{ name: 'ทั่วไป', chs: [{ name: '◈・กฎร้าน', type: 'text' }, { name: 'แชททั่วไป', type: 'text' }] }],
    roles: [{ name: 'Member', color: '#e12d84', perm: 'member' }]
  };
  assert.equal(checkBlueprintMatchesPrompt(fromModel, prompt).ok, false);
  const fixed = enforcePromptOnBlueprint(fromModel, prompt);
  const names = fixed.cats.flatMap(c => c.chs.map(ch => ch.name));
  assert.ok(names.includes('ประกาศ'));
  assert.ok(names.includes('ขายของ'));
  assert.ok(!names.some(n => n.includes('กฎ')));
  assert.equal(fixed.cats.flatMap(c => c.chs).filter(ch => ch.type === 'voice').length, 2);
  assert.equal(fixed.themeColor, '#8b5cf6');
  assert.equal(fixed.promptMatch.ok, true);
  // โครงเดิมไม่ถูกแก้ตามไปด้วย
  assert.equal(fromModel.cats[0].chs.length, 2);
});

test('blueprintPromptSystemBlock สั่งโมเดลใช้ชื่อที่พิมพ์เป๊ะ ๆ', () => {
  const block = blueprintPromptSystemBlock('มีห้องขายของ ไม่เอาห้องกฎ');
  assert.match(block, /"ขายของ"/);
  assert.match(block, /ห้ามมีสิ่งเหล่านี้เด็ดขาด: "กฎ"/);
  assert.match(block, /ห้ามเปลี่ยน แปล ย่อ/);
});


// อาการจริง: ผลตรวจสุขภาพไม่เตือนจุดพังที่เจ้าของเห็นอยู่เลย เพราะ
// snapshot เดิมมีแค่ห้องกับยศ และตัวตรวจเทียบแค่ชื่อห้องเป๊ะซ้ำกัน
test('ตรวจสุขภาพเตือนครบ ห้องซ้ำ ยศซ้ำ ชื่อเก่า แผงเก่า สิทธิ์ เบอร์ โหมดจำลอง', () => {
  const health = analyzeGuild({
    guild: {
      id: '100000000000000001', name: 'เซิร์ฟใช้งาน',
      approximate_member_count: 20, verification_level: 1,
      explicit_content_filter: 1, mfa_level: 1,
      rules_channel_id: '200000000000000001'
    },
    channels: [
      { id: '200000000000000001', name: '🎫・ติดต่อทีมงาน', type: 0, topic: 'กดปุ่มเปิดห้องคุยส่วนตัว' },
      { id: '200000000000000002', name: '🎫・contact-team', type: 0, topic: '' },
      { id: '200000000000000003', name: '🔒・ห้องทีมงาน', type: 0, topic: 'แผงหลักและคุยงานภายใน' },
      { id: '200000000000000004', name: '🔒・staff', type: 0, topic: '' },
      { id: '200000000000000005', name: '🔔・แจ้งเตือนระบบ', type: 0, topic: 'ออเดอร์ เหตุการณ์ และกัน raid' },
      { id: '200000000000000006', name: '🔔・system-alerts', type: 0, topic: '' },
      { id: '200000000000000007', name: '🧪・ห้องทดสอบ', type: 0, topic: '' },
      { id: '200000000000000008', name: 'ticket-123456', type: 0, topic: '' }
    ],
    roles: [
      { id: '100000000000000001', name: '@everyone', permissions: '0', position: 0 },
      { id: '300000000000000001', name: 'สมาชิก', permissions: '0', position: 2, memberCount: 10 },
      { id: '300000000000000002', name: 'สมาชิก', permissions: '0', position: 1, memberCount: 3 },
      { id: '300000000000000003', name: '🧪 ยศทดสอบ', permissions: '0', position: 1, memberCount: 0 }
    ],
    healthExtras: true,
    settings: { walletPhoneSet: false, testMode: true },
    bot: { id: '400000000000000001', permissions: '1024', highestRolePosition: 5 },
    panels: [{
      channelId: '200000000000000003', channelName: '🔒・ห้องทีมงาน',
      kind: 'cleanup', labelTh: 'แผงลบห้อง/ยศ', stale: true,
      reasonsTh: ['ข้อความบนแผงยังมีคำว่าทดสอบ', 'รูปบนแผงเล็กจนเบลอ'],
      duplicateCount: 1
    }]
  });
  const ids = health.issues.map(issue => issue.id);
  for (const id of [
    'dup-system-room-ticket', 'dup-system-room-staff', 'dup-system-room-alerts',
    'dup-role-names', 'legacy-test-names', 'stale-panels',
    'bot-permissions-missing', 'wallet-phone-missing', 'test-mode-on'
  ]) {
    assert.ok(ids.includes(id), `ต้องเตือน ${id}`);
  }
  assert.match(health.issues.find(i => i.id === 'bot-permissions-missing').detail,
    /สร้างการแสดงความรู้สึก \(Create Expressions\)/);
  // ทุกจุดบอกวิธีแก้แบบกดปุ่ม ไม่ปล่อยให้เจ้าของเดาเอง
  for (const issue of health.issues.filter(i => i.id.startsWith('dup-system')
    || ['stale-panels', 'bot-permissions-missing', 'wallet-phone-missing', 'test-mode-on'].includes(i.id))) {
    assert.match(issue.fix, /กดปุ่ม/);
    assert.ok(issue.action);
  }
});
