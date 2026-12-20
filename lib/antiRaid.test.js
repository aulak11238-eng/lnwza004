import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { catWarningMessage, createAntiRaid, hashContent } from './antiRaid.js';

const GUILD = '111111111111111111';
const HONEYPOT = '444444444444444444';
const GENERAL = '555555555555555555';
const USER = '666666666666666666';
const NOW = Date.parse('2026-12-21T03:00:00.000Z');

function freshAntiRaid() {
  let clock = NOW;
  const antiRaid = createAntiRaid(new DatabaseSync(':memory:'), { now: () => clock });
  return { antiRaid, tick: (ms) => { clock += ms; return clock; }, at: () => clock };
}

test('config: ตั้ง honeypot ต่อ guild ตรวจไอดีผิด', () => {
  const { antiRaid } = freshAntiRaid();
  assert.deepEqual(antiRaid.getConfig(GUILD).honeypotChannelIds, []);
  const set = antiRaid.setConfig({ guildId: GUILD, honeypotChannelIds: [HONEYPOT, HONEYPOT], alertThreshold: 3 });
  assert.equal(set.ok, true);
  assert.deepEqual(set.config.honeypotChannelIds, [HONEYPOT]);
  assert.equal(set.config.alertThreshold, 3);
  assert.equal(antiRaid.setConfig({ guildId: GUILD, honeypotChannelIds: ['ไม่ใช่ไอดี'] }).code, 'channel_id_invalid');
  assert.equal(antiRaid.setConfig({ honeypotChannelIds: [] }).code, 'guild_required');
});

test('honeypot: โพสต์ห้องล่อ = เสี่ยงสูง แนะนำ timeout/alert ไม่แบนเอง', () => {
  const { antiRaid } = freshAntiRaid();
  antiRaid.setConfig({ guildId: GUILD, honeypotChannelIds: [HONEYPOT] });
  const hit = antiRaid.evaluateMessage({
    guildId: GUILD, userId: USER, channelId: HONEYPOT,
    content: 'สวัสดีครับทุกคน', accountAgeDays: 400, nowMs: NOW
  });
  assert.ok(hit.signals.some(s => s.code === 'honeypot_post'));
  assert.ok(hit.riskScore >= 50);
  assert.ok(['timeout_recommended', 'alert_admin'].includes(hit.action));
  assert.equal(hit.autoExecutable, false);
  assert.equal(hit.banSuggested, false);
  assert.equal(hit.requiresApproval, true);
  assert.match(hit.warningMessageTh, /เมี้ยว/);

  // แอดมินทดสอบห้องเอง: ไม่เสนอโทษ
  const admin = antiRaid.evaluateMessage({
    guildId: GUILD, userId: USER, channelId: HONEYPOT,
    content: 'ทดสอบห้องล่อ', accountAgeDays: 400, isAdmin: true, nowMs: NOW
  });
  assert.equal(admin.action, 'watch');
  assert.equal(admin.requiresApproval, false);
});

test('message: บัญชีใหม่มาก + ลิงก์เชิญ/ของฟรี = alert_admin', () => {
  const { antiRaid } = freshAntiRaid();
  const raid = antiRaid.evaluateMessage({
    guildId: GUILD, userId: USER, channelId: GENERAL,
    content: 'แจก nitro ฟรี กดเลย https://example.com/free-nitro discord.gg/abc123',
    accountCreatedAtMs: NOW - 10 * 60000, nowMs: NOW
  });
  assert.equal(raid.action, 'alert_admin');
  assert.ok(raid.riskScore >= 75);
  assert.ok(raid.signals.some(s => s.code === 'new_account_invite'));
  assert.equal(raid.banSuggested, false);
  assert.match(raid.warningMessageTh, /อย่าเพิ่งกด/);

  const normal = antiRaid.evaluateMessage({
    guildId: GUILD, userId: USER, channelId: GENERAL,
    content: 'วันนี้แมวที่บ้านน่ารักมากเลยค่ะ', accountAgeDays: 900, nowMs: NOW
  });
  assert.equal(normal.action, 'none');
  assert.equal(normal.riskScore, 0);
  assert.equal(normal.warningMessageTh, '');
});

test('message: ข้อความซ้ำข้ามห้องในเวลาสั้น + แท็กหมู่', () => {
  const { antiRaid, tick } = freshAntiRaid();
  const spam = 'โปรลับสุดคุ้ม ทักมาเลยตอนนี้';
  antiRaid.evaluateMessage({ guildId: GUILD, userId: USER, channelId: GENERAL, content: spam, accountAgeDays: 900, nowMs: NOW });
  const second = antiRaid.evaluateMessage({
    guildId: GUILD, userId: USER, channelId: '777777777777777777',
    content: spam, accountAgeDays: 900, nowMs: tick(30000)
  });
  assert.ok(second.signals.some(s => s.code === 'duplicate_other_channel'));
  const third = antiRaid.evaluateMessage({
    guildId: GUILD, userId: USER, channelId: '888888888888888888',
    content: spam, accountAgeDays: 900, nowMs: tick(30000)
  });
  assert.ok(third.signals.some(s => s.code === 'duplicate_across_channels'));

  const massPing = antiRaid.evaluateMessage({
    guildId: GUILD, userId: USER, channelId: GENERAL,
    content: '@everyone มาดูนี่เร็ว', mentionCount: 12, accountAgeDays: 900, nowMs: tick(30000)
  });
  assert.ok(massPing.signals.some(s => s.code === 'mass_ping'));
  assert.ok(massPing.riskScore >= 50);
});

test('join: บัญชีใหม่มากไม่มีรูป + เข้าเป็นกลุ่มก้อน', () => {
  const { antiRaid, tick } = freshAntiRaid();
  const fresh = antiRaid.evaluateJoin({
    guildId: GUILD, userId: USER, accountCreatedAtMs: NOW - 5 * 60000,
    hasAvatar: false, username: 'free-nitro-gift', nowMs: NOW
  });
  assert.ok(fresh.riskScore >= 75);
  assert.equal(fresh.action, 'alert_admin');
  assert.equal(fresh.banSuggested, false);

  const old = antiRaid.evaluateJoin({
    guildId: GUILD, userId: '999999999999999999', accountAgeDays: 1000,
    hasAvatar: true, username: 'catlover', nowMs: tick(1000)
  });
  assert.equal(old.action, 'none');

  // อีก 4 คนเข้าตามในหน้าต่างเดียวกัน = burst
  let burst;
  for (let i = 0; i < 4; i += 1) {
    burst = antiRaid.evaluateJoin({
      guildId: GUILD, userId: `10000000000000000${i}`, accountAgeDays: 1000,
      hasAvatar: true, username: `member${i}`, nowMs: tick(1000)
    });
  }
  assert.ok(burst.signals.some(s => s.code === 'join_burst'));
});

test('alert เชิงรุก: เกิน threshold คืน alert object ไม่ส่งเอง + analytics', () => {
  const { antiRaid, tick } = freshAntiRaid();
  antiRaid.setConfig({ guildId: GUILD, honeypotChannelIds: [HONEYPOT], alertThreshold: 3, windowMinutes: 10 });
  let last;
  for (let i = 0; i < 3; i += 1) {
    last = antiRaid.evaluateMessage({
      guildId: GUILD, userId: `20000000000000000${i}`, channelId: HONEYPOT,
      content: `spam ${i} https://example.com/x`, accountAgeDays: 0, nowMs: tick(1000)
    });
    if (i < 2) assert.equal(last.alert, null);
  }
  assert.ok(last.alert);
  assert.equal(last.alert.shouldAlert, true);
  assert.equal(last.alert.highRiskEvents, 3);
  assert.match(last.alert.messageTh, /ไม่แบนใครเอง/);
  assert.ok(last.alert.dedupeKey.startsWith(`antiraid:${GUILD}:`));
  assert.ok(last.alert.topSignals.some(s => s.code === 'honeypot_post'));

  const analytics = antiRaid.analytics({ guildId: GUILD });
  assert.equal(analytics.totalEvents, 3);
  assert.equal(analytics.honeypotHits, 3);
  assert.equal(analytics.uniqueUsers, 3);
  assert.ok(analytics.bySignal.honeypot_post === 3);
  assert.ok(analytics.maxRiskScore >= 50);
  assert.equal(analytics.topUsers.length, 3);
});

test('เก็บเหตุการณ์แบบ hash/สรุปสั้น ไม่เก็บเนื้อหาเต็ม + prune', () => {
  const { antiRaid } = freshAntiRaid();
  const secretText = 'ข้อความลับเฉพาะตัว xyzzy-12345';
  antiRaid.evaluateMessage({
    guildId: GUILD, userId: USER, channelId: GENERAL,
    content: secretText, accountAgeDays: 900, nowMs: NOW
  });
  const events = antiRaid.recentEvents({ guildId: GUILD });
  assert.equal(events.events.length, 1);
  assert.ok(!JSON.stringify(events).includes('xyzzy'));
  assert.match(events.events[0].summary, /^len=\d+ links=0/);
  assert.equal(hashContent('  Hello   World '), hashContent('hello world'));
  assert.equal(hashContent(''), '');

  assert.equal(antiRaid.pruneOldEvents({ olderThanDays: 1 }).deleted, 0);
});

test('catWarningMessage: น่ารักแต่ชัดตามระดับ', () => {
  assert.match(catWarningMessage('watch', ['บัญชีใหม่']), /จับตาดู/);
  assert.match(catWarningMessage('timeout_recommended', []), /พักการส่งข้อความ/);
  assert.match(catWarningMessage('alert_admin', []), /แอดมิน/);
  assert.equal(catWarningMessage('none'), '');
});

test('แท็กหมู่: สมาชิกธรรมดาไม่มีสิทธิ์ = ลบ+เตือน+log ทันที ไม่รอคะแนนถึง 80', () => {
  const { antiRaid } = freshAntiRaid();
  const hit = antiRaid.evaluateMessage({
    guildId: GUILD, userId: USER, channelId: GENERAL,
    content: '@everyone มาดูนี่เร็ว', accountAgeDays: 900, nowMs: NOW,
    mentionsEveryone: true, canMentionEveryone: false, isGuildOwner: false
  });
  assert.equal(hit.enforcement.deleteMessage, true);
  assert.equal(hit.enforcement.warn, true);
  assert.equal(hit.enforcement.log, true);
  assert.equal(hit.enforcement.alertAdmin, false);
  assert.match(hit.enforcement.reasonTh, /ไม่มีสิทธิ์/);
  assert.match(hit.warningMessageTh, /แท็ก @everyone\/@here ไม่ได้/);
  assert.ok(hit.signals.some(s => s.code === 'mass_ping_no_permission'));
  assert.equal(hit.banSuggested, false);

  // ไม่ส่ง mentionsEveryone มาเลยก็ยังจับจากเนื้อความได้ (ผู้เรียกเก่า)
  const legacy = antiRaid.evaluateMessage({
    guildId: GUILD, userId: '121212121212121212', channelId: GENERAL,
    content: '@here ใครอยู่บ้าง', accountAgeDays: 900, nowMs: NOW
  });
  assert.equal(legacy.enforcement.deleteMessage, true);
});

test('แท็กหมู่: เจ้าของเซิร์ฟเวอร์และทีมงานไม่แตะเลย', () => {
  const { antiRaid } = freshAntiRaid();
  for (const extra of [{ isGuildOwner: true }, { isAdmin: true }, { isBot: true }]) {
    const hit = antiRaid.evaluateMessage({
      guildId: GUILD, userId: USER, channelId: GENERAL,
      content: '@everyone ประกาศจากทีมงาน', accountAgeDays: 900, nowMs: NOW,
      mentionsEveryone: true, canMentionEveryone: false, ...extra
    });
    assert.equal(hit.enforcement.deleteMessage, false);
    assert.equal(hit.enforcement.warn, false);
    assert.equal(hit.enforcement.log, false);
    assert.equal(hit.warningMessageTh, '');
    assert.equal(hit.riskScore, 0);
    assert.equal(hit.action, 'none');
  }
});

test('แท็กหมู่: มีสิทธิ์ตามยศแต่ไม่ใช่ทีมงาน = ไม่ลบ ไม่เตือน บันทึก log อย่างเดียว', () => {
  const { antiRaid } = freshAntiRaid();
  const hit = antiRaid.evaluateMessage({
    guildId: GUILD, userId: USER, channelId: GENERAL,
    content: '@everyone กิจกรรมเริ่มแล้วค่ะ', accountAgeDays: 900, nowMs: NOW,
    mentionsEveryone: true, canMentionEveryone: true, isGuildOwner: false
  });
  assert.equal(hit.enforcement.deleteMessage, false);
  assert.equal(hit.enforcement.warn, false);
  assert.equal(hit.enforcement.log, true);
  assert.match(hit.enforcement.reasonTh, /มีสิทธิ์แท็กหมู่ตามยศ/);
  assert.equal(hit.warningMessageTh, '');
  assert.equal(hit.riskScore, 0);
  assert.equal(hit.action, 'none');
});

test('แท็กหมู่: ซ้ำใน 10 นาทีหรือบัญชีใหม่ = เข้มขึ้น แจ้งทีมงาน', () => {
  const { antiRaid, tick } = freshAntiRaid();
  const base = {
    guildId: GUILD, userId: USER, channelId: GENERAL,
    content: '@everyone อีกรอบ', accountAgeDays: 900,
    mentionsEveryone: true, canMentionEveryone: false
  };
  const first = antiRaid.evaluateMessage({ ...base, nowMs: NOW });
  assert.equal(first.enforcement.alertAdmin, false);
  const second = antiRaid.evaluateMessage({ ...base, nowMs: tick(60000) });
  assert.equal(second.enforcement.deleteMessage, true);
  assert.equal(second.enforcement.alertAdmin, true);
  assert.ok(second.signals.some(s => s.code === 'mass_ping_repeat'));
  assert.ok(second.riskScore > first.riskScore);
  assert.match(second.warningMessageTh, /แจ้งพี่ทีมงาน/);

  const fresh = antiRaid.evaluateMessage({
    guildId: GUILD, userId: '343434343434343434', channelId: GENERAL,
    content: '@everyone สวัสดี', accountCreatedAtMs: NOW - 3600000, nowMs: NOW,
    mentionsEveryone: true, canMentionEveryone: false
  });
  assert.equal(fresh.enforcement.deleteMessage, true);
  assert.equal(fresh.enforcement.alertAdmin, true);
  assert.ok(fresh.signals.some(s => s.code === 'mass_ping_new_account'));
});

test('ข้อความปกติไม่โดน enforcement แท็กหมู่', () => {
  const { antiRaid } = freshAntiRaid();
  const normal = antiRaid.evaluateMessage({
    guildId: GUILD, userId: USER, channelId: GENERAL,
    content: 'วันนี้แมวที่บ้านน่ารักมากเลยค่ะ', accountAgeDays: 900, nowMs: NOW,
    mentionsEveryone: false, canMentionEveryone: false, isGuildOwner: false
  });
  assert.deepEqual(normal.enforcement, {
    deleteMessage: false, warn: false, log: false, alertAdmin: false, reasonTh: ''
  });
  assert.equal(normal.action, 'none');
});
