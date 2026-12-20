import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeBlueprint,
  analyzeGuild,
  analyzeSecurity,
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
