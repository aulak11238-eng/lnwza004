import test from 'node:test';
import assert from 'node:assert/strict';
import { exportDiscordEmbedJson, parseDiscordEmbedJson } from './embedJson';

test('parseDiscordEmbedJson parses Discohook embed payload with fields, image, footer, and buttons', () => {
  const json = JSON.stringify({
    username: 'meovv Shop',
    embeds: [
      {
        title: 'โปรโมชันร้าน',
        description: 'ลดพิเศษวันนี้',
        color: 14757252,
        footer: { text: 'meovv footer' },
        image: { url: 'https://example.com/banner.png' },
        fields: [{ name: 'ราคา', value: '39 บาท', inline: true }]
      }
    ],
    components: [
      {
        type: 1,
        components: [{ type: 2, style: 5, label: 'เปิดร้าน', url: 'https://example.com/store' }]
      }
    ]
  });

  const res = parseDiscordEmbedJson(json);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.botName, 'meovv Shop');
    assert.equal(res.data.title, 'โปรโมชันร้าน');
    assert.equal(res.data.color, '#e12d84');
    assert.equal(res.data.footer, 'meovv footer');
    assert.equal(res.data.imageUrl, 'https://example.com/banner.png');
    assert.equal(res.data.fields.length, 1);
    assert.equal(res.data.buttons.length, 1);
  }
});

test('exportDiscordEmbedJson round-trips cleanly back through parseDiscordEmbedJson', () => {
  const exported = exportDiscordEmbedJson({
    botName: 'CatBot',
    title: 'ประกาศสำคัญ',
    description: 'รายละเอียด',
    color: '#5865f2',
    footer: 'ท้ายการ์ด',
    imageUrl: '/banner/cosmos.png',
    fields: [{ name: 'หมวด', value: 'ทั่วไป', inline: true }],
    buttons: [{ label: 'กดดู', url: 'https://discord.com' }]
  });

  const back = parseDiscordEmbedJson(exported);
  assert.equal(back.ok, true);
  if (back.ok) {
    assert.equal(back.data.title, 'ประกาศสำคัญ');
    assert.equal(back.data.color, '#5865f2');
    assert.equal(back.data.buttons[0].label, 'กดดู');
  }
});

test('parseDiscordEmbedJson rejects invalid JSON strings safely', () => {
  const bad = parseDiscordEmbedJson('{not valid json');
  assert.equal(bad.ok, false);
});
