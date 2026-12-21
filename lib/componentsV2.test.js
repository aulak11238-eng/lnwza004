import test from 'node:test';
import assert from 'node:assert/strict';
import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { toComponentsV2, countComponents, textCharsOf, IS_COMPONENTS_V2 } from './componentsV2.js';

function allText(payload) {
  const parts = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.type === 10) parts.push(node.content);
    if (Array.isArray(node.components)) walk(node.components);
    if (node.accessory) walk(node.accessory);
  };
  walk(payload.components);
  return parts.join('\n');
}

test('แผง embed กับปุ่มกลายเป็น Container ธง V2 ปุ่มเดิมอยู่ครบ', () => {
  const embed = new EmbedBuilder()
    .setColor(0xe12d84)
    .setTitle('🎫 ติดต่อทีมงาน')
    .setDescription('กดปุ่มเดียว เปิดห้องคุยส่วนตัวกับทีมงาน')
    .setImage('https://images.pexels.com/photos/1/example.jpeg?w=1200')
    .setThumbnail('https://fonts.gstatic.com/s/e/notoemoji/latest/1f39f/512.gif')
    .addFields({ name: 'เวลาตอบ', value: 'ในวันทำการ', inline: true })
    .setFooter({ text: 'meovvverse' });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('meovv_ticket_open')
      .setLabel('เปิดตั๋ว')
      .setStyle(ButtonStyle.Primary)
      .setEmoji({ id: '123456789012345678', name: 'meovv_ticket', animated: true })
  );
  const out = toComponentsV2({ embeds: [embed], components: [row] });
  assert.equal(out.flags & IS_COMPONENTS_V2, IS_COMPONENTS_V2);
  assert.equal(out.embeds, undefined);
  assert.equal(out.content, undefined);
  assert.equal(out.components[0].type, 17);
  assert.equal(out.components[0].accent_color, 0xe12d84);
  const text = allText(out);
  assert.match(text, /ติดต่อทีมงาน/);
  assert.match(text, /เวลาตอบ/);
  assert.match(text, /meovvverse/);
  const flat = JSON.stringify(out);
  assert.match(flat, /meovv_ticket_open/);
  assert.match(flat, /meovv_ticket/);
  assert.match(flat, /"type":12/);
  assert.match(flat, /"type":11/);
  assert.ok(countComponents(out.components) <= 40);
  assert.ok(textCharsOf(out.components) <= 4000);
});

test('ข้อความคุยธรรมดาไม่ถูกแตะ โพลไม่ถูกแตะ แผง V2 เดิมไม่แปลงซ้ำ', () => {
  const plain = { content: 'สวัสดีครับ' };
  assert.equal(toComponentsV2(plain), plain);
  const poll = { poll: { question: { text: 'เอาไหม' } }, embeds: [{ title: 'x' }] };
  assert.equal(toComponentsV2(poll), poll);
  const v2 = { flags: IS_COMPONENTS_V2, components: [{ type: 10, content: 'เดิม' }] };
  assert.equal(toComponentsV2(v2), v2);
});

test('ปุ่มล้วนกับข้อความสั้นก็เป็นแผง V2 และธงเฉพาะตัวไม่หาย', () => {
  const out = toComponentsV2({
    content: 'เลือกได้เลย',
    flags: 64,
    components: [{
      type: 1,
      components: [{ type: 2, style: 1, label: 'ตกลง', custom_id: 'ok_btn' }]
    }]
  });
  assert.equal(out.flags, 64 | IS_COMPONENTS_V2);
  assert.match(allText(out), /เลือกได้เลย/);
  assert.match(JSON.stringify(out), /ok_btn/);
});

test('ข้อความยาวเกินเพดานถูกตัดให้อยู่ใน 4000 ตัวอักษร หัวข้อยังอยู่', () => {
  const out = toComponentsV2({
    embeds: [{
      title: 'หัวข้อสำคัญ',
      description: 'ก'.repeat(3900),
      fields: [{ name: 'รายละเอียด', value: 'ข'.repeat(900) }]
    }],
    components: [{
      type: 1,
      components: [{ type: 2, style: 1, label: 'กดต่อ', custom_id: 'go_btn' }]
    }]
  });
  assert.ok(textCharsOf(out.components) <= 4000);
  assert.match(allText(out), /หัวข้อสำคัญ/);
  assert.match(JSON.stringify(out), /go_btn/);
});

test('หลาย embed กลายเป็นหลาย Container แถวปุ่มอยู่ใบสุดท้าย', () => {
  const out = toComponentsV2({
    content: 'แจ้งเตือนออเดอร์',
    embeds: [
      { title: 'ใบแรก', color: '#e12d84' },
      { title: 'ใบสอง', description: 'รายละเอียด' }
    ],
    components: [{
      type: 1,
      components: [{ type: 2, style: 5, label: 'เปิดเว็บ', url: 'https://meovvverse.ai.studio' }]
    }]
  });
  assert.equal(out.components.length, 2);
  assert.match(allText(out), /แจ้งเตือนออเดอร์/);
  assert.match(JSON.stringify(out.components[1]), /เปิดเว็บ/);
  assert.equal(out.components[0].accent_color, 0xe12d84);
});
