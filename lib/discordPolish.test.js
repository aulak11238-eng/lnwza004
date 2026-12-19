import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FAQ_ITEMS,
  TICKET_TOPIC_OPTIONS,
  buildModLogMeta,
  formatStatsChannelName,
  formatStockStatusBadge,
  formatTicketDuration,
  formatWeeklyChampionEmbed,
  injectNativeCountdowns,
  sanitizeMessageSnippet,
  toDiscordTimestamp
} from './discordPolish.js';

test('toDiscordTimestamp and injectNativeCountdowns convert ISO markers into native Discord tags', () => {
  const iso = '2026-12-20T17:00:00.000Z';
  const expectedUnix = Math.floor(Date.parse(iso) / 1000);
  assert.equal(toDiscordTimestamp(iso, 'R'), `<t:${expectedUnix}:R>`);
  assert.equal(toDiscordTimestamp('bad-date', 'R'), '');
  assert.equal(
    injectNativeCountdowns(`หมดเขต {{countdown:${iso}}} รีบเก็บเลย!`),
    `หมดเขต <t:${expectedUnix}:R> รีบเก็บเลย!`
  );
});

test('formatStockStatusBadge accurately classifies unlimited, in-stock, low-stock, and out-of-stock', () => {
  assert.match(formatStockStatusBadge({ unlimited: true }), /พร้อมบริการ/);
  assert.match(formatStockStatusBadge({ items: [] }), /หมดชั่วคราว/);
  assert.match(formatStockStatusBadge({ items: ['a', 'b'] }), /ใกล้หมด/);
  assert.match(formatStockStatusBadge({ items: ['1', '2', '3', '4', '5'] }), /พร้อมส่ง/);
});

test('buildModLogMeta classifies raid, spam, link, and generic violations with distinct colors', () => {
  assert.equal(buildModLogMeta('Anti-Raid บัญชีสร้างใหม่').color, 0xf43f5e);
  assert.equal(buildModLogMeta('ส่งข้อความสแปมถี่เกินไป').color, 0xf97316);
  assert.equal(buildModLogMeta('ส่งลิงก์ invite ต้องห้าม').color, 0xf59e0b);
});

test('formatTicketDuration formats minutes and hours cleanly', () => {
  const base = 1_700_000_000_000;
  assert.equal(formatTicketDuration(base, base + 20_000), 'น้อยกว่า 1 นาที');
  assert.equal(formatTicketDuration(base, base + 5 * 60_000), '5 นาที');
  assert.equal(formatTicketDuration(base, base + 75 * 60_000), '1 ชม. 15 นาที');
});

test('formatWeeklyChampionEmbed skips empty podium and renders Top 3 embed cleanly', () => {
  assert.equal(formatWeeklyChampionEmbed({ podium: [] }), null);
  const emb = formatWeeklyChampionEmbed({
    seasonKey: '2026-W51',
    endsAtIso: '2026-12-20T17:00:00.000Z',
    config: { title: 'ศึกสัปดาห์ meovv' },
    podium: [{ rank: 1, label: 'สมาชิก #1234', totalScore: 999, prizeLabel: 'ลด 20%' }]
  });
  assert.equal(emb.title, '👑 ศึกสัปดาห์ meovv');
  assert.match(emb.description, /🥇 \*\*สมาชิก #1234\*\*/);
  assert.match(emb.description, /<t:\d+:R>/);
});

test('stats counter names, snippet sanitizer, ticket topics, and FAQ items stay safe', () => {
  assert.equal(formatStatsChannelName('members', 1234), '👥 สมาชิก: 1,234');
  assert.equal(formatStatsChannelName('orders', 42), '🛒 ออเดอร์: 42');
  assert.equal(sanitizeMessageSnippet('hello @everyone ```hi```'), 'hello everyone hi');
  assert.equal(TICKET_TOPIC_OPTIONS.length, 4);
  assert.ok(FAQ_ITEMS.buy && FAQ_ITEMS.topup && FAQ_ITEMS.warranty && FAQ_ITEMS.contact);
});
