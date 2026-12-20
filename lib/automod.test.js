import test from 'node:test';
import assert from 'node:assert/strict';
import {
  levelFromXp,
  checkAutoModMessage,
  checkAntiRaidMember,
  sanitizeSharedTemplate
} from './automod.js';

test('levelFromXp computes accurate levels and progress', () => {
  const lvl0 = levelFromXp(50);
  assert.equal(lvl0.level, 0);
  assert.equal(lvl0.progressPercent, 50);

  const lvl1 = levelFromXp(100);
  assert.equal(lvl1.level, 1);
  assert.equal(lvl1.currentLevelXp, 0);
});

test('checkAutoModMessage detects invite links, blocked words, and spam bursts', () => {
  const cfg = { enabled: true, antiInvite: true, antiSpam: true, blockedWords: ['scam'] };
  assert.equal(checkAutoModMessage('join discord.gg/fake', cfg).rule, 'anti_invite');
  assert.equal(checkAutoModMessage('free SCAM coin', cfg).rule, 'bad_word');
  const now = 100000;
  assert.equal(checkAutoModMessage('hello', cfg, [99000, 99200, 99400, 99600, 99800], now).rule, 'anti_spam');
  assert.equal(checkAutoModMessage('hello world', cfg, [99000], now).violation, false);
});

test('checkAntiRaidMember flags newly created Discord accounts', () => {
  const now = Date.parse('2026-12-17T10:00:00.000Z');
  const oneDayOld = now - 86400000;
  assert.equal(checkAntiRaidMember(oneDayOld, { enabled: true, antiRaid: true, minAccountAgeDays: 7 }, now).flagged, true);
  assert.equal(checkAntiRaidMember(now - 10 * 86400000, { enabled: true, antiRaid: true, minAccountAgeDays: 7 }, now).flagged, false);
});

test('sanitizeSharedTemplate strips sensitive roleIds when sharing cards publicly', () => {
  const cleaned = sanitizeSharedTemplate('card', {
    accent: '#e12d84',
    embeds: [{ title: 'Shop', description: 'Hi', color: '#e12d84' }],
    buttons: [{ label: 'รับยศ', action: 'selfrole', roleId: '123456789012345678' }]
  });
  assert.equal(cleaned.buttons[0].roleId, '');
});

test('กฎแท็กหมู่ชั้นสำรอง: ไม่มีสิทธิ์โดน เจ้าของ/ทีมงาน/คนมีสิทธิ์ไม่โดน', () => {
  const cfg = { enabled: true, antiInvite: true, antiSpam: true, blockedWords: [] };
  const noPerm = { mentionsEveryone: true, canMentionEveryone: false, isGuildOwner: false, isStaff: false };
  const hit = checkAutoModMessage('@everyone มาดูนี่', cfg, [], Date.now(), noPerm);
  assert.equal(hit.violation, true);
  assert.equal(hit.rule, 'mass_ping');

  for (const ctx of [
    { ...noPerm, canMentionEveryone: true },
    { ...noPerm, isGuildOwner: true },
    { ...noPerm, isStaff: true },
    { ...noPerm, mentionsEveryone: false }
  ]) {
    assert.equal(checkAutoModMessage('@everyone ประกาศ', cfg, [], Date.now(), ctx).violation, false);
  }

  // ปิดกฎนี้ได้ และ automod ปิดอยู่ก็ไม่ทำงาน
  assert.equal(checkAutoModMessage('@everyone x', { ...cfg, antiMassPing: false }, [], Date.now(), noPerm).violation, false);
  assert.equal(checkAutoModMessage('@everyone x', { ...cfg, enabled: false }, [], Date.now(), noPerm).violation, false);

  // ไม่ส่ง context มา: เช็กจากเนื้อความเฉพาะเมื่อเปิด antiMassPing ชัด ๆ
  assert.equal(checkAutoModMessage('@here ใครอยู่บ้าง', cfg).violation, false);
  assert.equal(checkAutoModMessage('@here ใครอยู่บ้าง', { ...cfg, antiMassPing: true }).rule, 'mass_ping');
  assert.equal(checkAutoModMessage('สวัสดีทุกคน', { ...cfg, antiMassPing: true }).violation, false);
});
