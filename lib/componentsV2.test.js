import test from 'node:test';
import assert from 'node:assert/strict';
import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import {
  toComponentsV2, countComponents, textCharsOf, IS_COMPONENTS_V2,
  installComponentsV2, isV2Message
} from './componentsV2.js';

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

test('รูปใช้ไม่ได้ตัดเฉพาะรูป ข้อความกับปุ่มยังครบ และแท็กหมู่ไม่ดังตาม', () => {
  const out = toComponentsV2({
    content: '<@&123456789012345678> @everyone',
    embeds: [{
      title: 'แผงเดิม',
      description: 'รายละเอียดยังอยู่',
      image: { url: '/cards/luma/share.png' },
      thumbnail: { url: 'https://example.com/art.svg' }
    }],
    components: [{
      type: 1,
      components: [{ type: 2, style: 1, label: 'กดต่อ', custom_id: 'go_btn' }]
    }]
  });
  assert.equal(out.flags & IS_COMPONENTS_V2, IS_COMPONENTS_V2);
  assert.equal(out.withComponents, true);
  assert.deepEqual(out.allowedMentions, { parse: ['users'] });
  assert.match(allText(out), /รายละเอียดยังอยู่/);
  assert.match(JSON.stringify(out), /go_btn/);
  assert.doesNotMatch(JSON.stringify(out), /share\.png|art\.svg|"type":12|"type":11/);

  const missingAttachment = toComponentsV2({
    embeds: [{ title: 'ไม่มีไฟล์', image: { url: 'attachment://banner.png' } }]
  });
  assert.doesNotMatch(JSON.stringify(missingAttachment), /attachment:\/\/banner\.png/);

  const withAttachment = toComponentsV2({
    embeds: [{ title: 'มีไฟล์', image: { url: 'attachment://banner.png' } }],
    files: [{ name: 'banner.png' }]
  });
  assert.match(JSON.stringify(withAttachment), /attachment:\/\/banner\.png/);
});

function fakeDiscordForInstall(calls) {
  const record = name => async function recorded(...args) {
    calls.push({ name, args, self: this });
    if (this?.failWith) throw this.failWith;
    return { id: `${name}-result`, args };
  };
  class TextChannel { async send(...args) { return record('channel.send').call(this, ...args); } }
  class User { async send(...args) { return record('user.send').call(this, ...args); } }
  class GuildMember { async send(...args) { return record('member.send').call(this, ...args); } }
  class UserManager { async send(...args) { return record('userManager.send').call(this, ...args); } }
  class Message {
    async edit(...args) { return record('message.edit').call(this, ...args); }
    async reply(...args) { return record('message.reply').call(this, ...args); }
  }
  class MessageManager {
    async edit(...args) { return record('messageManager.edit').call(this, ...args); }
  }
  class ButtonInteraction {
    async reply(...args) { return record('interaction.reply').call(this, ...args); }
    async editReply(...args) { return record('interaction.editReply').call(this, ...args); }
    async followUp(...args) { return record('interaction.followUp').call(this, ...args); }
    async update(...args) { return record('interaction.update').call(this, ...args); }
    async deleteReply(...args) { return record('interaction.deleteReply').call(this, ...args); }
  }
  class Webhook {
    async send(...args) { return record('webhook.send').call(this, ...args); }
    async editMessage(...args) { return record('webhook.editMessage').call(this, ...args); }
    async deleteMessage(...args) { return record('webhook.deleteMessage').call(this, ...args); }
  }
  class InteractionWebhook {
    async send(...args) { return record('interactionWebhook.send').call(this, ...args); }
    async editMessage(...args) { return record('interactionWebhook.editMessage').call(this, ...args); }
  }
  return {
    TextChannel, User, GuildMember, UserManager, Message, MessageManager,
    ButtonInteraction, Webhook, InteractionWebhook
  };
}

const panelPayload = () => ({
  embeds: [{ title: 'แผงทดสอบ', description: 'ข้อความเดิม' }],
  components: [{
    type: 1,
    components: [{ type: 2, style: 1, label: 'กด', custom_id: 'panel_btn' }]
  }]
});

function assertV2Payload(payload) {
  assert.equal(payload.flags & IS_COMPONENTS_V2, IS_COMPONENTS_V2);
  assert.equal(payload.withComponents, true);
  assert.equal(payload.embeds, undefined);
  assert.equal(payload.content, undefined);
  assert.equal(payload.components[0].type, 17);
}

test('ตัวดักจุดส่งแปลงแผงเป็น V2 ทุกทางส่ง ตอบ แก้ และ webhook', async () => {
  const calls = [];
  const discord = fakeDiscordForInstall(calls);
  assert.equal(installComponentsV2(discord), true);
  assert.equal(installComponentsV2(discord), false, 'ติดตั้งซ้ำต้องไม่ครอบซ้ำ');

  await new discord.TextChannel().send(panelPayload());
  await new discord.User().send(panelPayload());
  await new discord.GuildMember().send(panelPayload());
  await new discord.UserManager().send('123456789012345678', panelPayload());
  await new discord.Webhook().send(panelPayload());
  await new discord.InteractionWebhook().send(panelPayload());

  const message = new discord.Message();
  message.flags = { bitfield: IS_COMPONENTS_V2 };
  await message.reply(panelPayload());
  await message.edit(panelPayload());

  const interaction = new discord.ButtonInteraction();
  interaction.message = { flags: IS_COMPONENTS_V2 };
  await interaction.reply(panelPayload());
  await interaction.followUp(panelPayload());
  await interaction.update(panelPayload());
  await interaction.editReply(panelPayload());

  const alreadyV2 = {
    flags: IS_COMPONENTS_V2,
    components: [{ type: 17, components: [{ type: 10, content: 'ใบเดิม' }] }]
  };
  await new discord.Webhook().send(alreadyV2);

  for (const call of calls) {
    const payload = call.name === 'userManager.send' ? call.args[1] : call.args[0];
    assertV2Payload(payload);
  }
  assert.equal(isV2Message({ flags: { bitfield: IS_COMPONENTS_V2 } }), true);
  assert.equal(isV2Message({ flags: 0 }), false);
});

test('แก้ข้อความ embed เดิมส่งใบ V2 ใหม่ ปักหมุดแทน แล้วลบใบเก่า', async () => {
  const calls = [];
  const discord = fakeDiscordForInstall(calls);
  installComponentsV2(discord);
  const sent = {
    id: '222222222222222222',
    pinned: false,
    pin: async reason => { sent.pinned = true; sent.pinReason = reason; }
  };
  const old = new discord.Message();
  old.id = '111111111111111111';
  old.flags = 0;
  old.pinned = true;
  old.deleted = false;
  old.channel = {
    send: async payload => {
      calls.push({ name: 'replacement.send', args: [payload] });
      return sent;
    }
  };
  old.delete = async () => { old.deleted = true; };

  const result = await old.edit(panelPayload());
  assert.equal(result, sent);
  assert.equal(sent.pinned, true);
  assert.equal(old.deleted, true);
  assert.equal(calls.some(call => call.name === 'message.edit'), false,
    'ห้ามลองแก้ใบ embed เดิมให้ Discord ปฏิเสธก่อน');
  assertV2Payload(calls.find(call => call.name === 'replacement.send').args[0]);

  const ephemeral = new discord.Message();
  ephemeral.flags = 64;
  ephemeral.channel = old.channel;
  await assert.rejects(
    ephemeral.edit(panelPayload()),
    err => err.code === 'MEOVV_PANEL_NOT_V2'
  );
});

test('กดปุ่มบนข้อความเก่าแล้วตอบแผง V2 ใบใหม่เฉพาะคนกด ไม่ถอยเป็น embed', async () => {
  const calls = [];
  const discord = fakeDiscordForInstall(calls);
  installComponentsV2(discord);

  const interaction = new discord.ButtonInteraction();
  interaction.message = { flags: 0 };
  const replied = await interaction.update(panelPayload());
  assert.equal(replied.id, 'interaction.reply-result');
  assert.equal(calls.some(call => call.name === 'interaction.update'), false);
  const replyPayload = calls.find(call => call.name === 'interaction.reply').args[0];
  assertV2Payload(replyPayload);
  assert.equal(replyPayload.flags & 64, 64, 'ใบแทนต้องเห็นเฉพาะคนกด');

  calls.length = 0;
  const deferred = new discord.ButtonInteraction();
  deferred.message = { flags: 0 };
  deferred.deferred = true;
  const followed = await deferred.editReply(panelPayload());
  assert.equal(followed.id, 'interaction.followUp-result');
  assert.equal(calls.some(call => call.name === 'interaction.editReply'), false);
  assert.equal(calls.some(call => call.name === 'interaction.deleteReply'), false,
    'แผงสาธารณะใบเดิมต้องไม่ถูกลบ');
  assertV2Payload(calls.find(call => call.name === 'interaction.followUp').args[0]);

  calls.length = 0;
  const ephemeral = new discord.ButtonInteraction();
  ephemeral.message = { flags: 64 };
  ephemeral.deferred = true;
  ephemeral.ephemeral = true;
  await ephemeral.editReply(panelPayload());
  assert.ok(calls.some(call => call.name === 'interaction.followUp'));
  assert.ok(calls.some(call => call.name === 'interaction.deleteReply'),
    'ใบเฉพาะคนกดใบเก่าต้องถูกลบหลังใบใหม่ไปถึงแล้ว');
});

test('แก้ผ่านตัวจัดการข้อความและ webhook ใบเก่าไม่ใช่ V2 ส่งใบใหม่แทน', async () => {
  const calls = [];
  const discord = fakeDiscordForInstall(calls);
  installComponentsV2(discord);

  const manager = new discord.MessageManager();
  manager.failWith = Object.assign(new Error('Invalid Form Body'), { code: 50035 });
  const old = {
    id: '111111111111111111',
    flags: 0,
    deleted: false,
    channel: {
      send: async payload => {
        calls.push({ name: 'manager.replacement', args: [payload] });
        return { id: '222222222222222222' };
      }
    },
    delete: async () => { old.deleted = true; }
  };
  manager.fetch = async id => {
    assert.equal(id, old.id);
    return old;
  };
  const managerResult = await manager.edit(old.id, panelPayload());
  assert.equal(managerResult.id, '222222222222222222');
  assert.equal(old.deleted, true);
  assertV2Payload(calls.find(call => call.name === 'manager.replacement').args[0]);

  const webhook = new discord.Webhook();
  webhook.failWith = Object.assign(new Error('Invalid Form Body'), { code: 50035 });
  // ตัวดักเรียก send ของ webhook ตัวเดียวกันเพื่อส่งใบแทน จึงปลดตัวพัง
  // เฉพาะตอนส่ง ส่วน editMessage ยังพังแบบ Discord ปฏิเสธรูปแบบเดิม
  const originalSend = webhook.send.bind(webhook);
  webhook.send = async payload => {
    webhook.failWith = null;
    return originalSend(payload);
  };
  const webhookResult = await webhook.editMessage('333333333333333333', panelPayload());
  assert.equal(webhookResult.id, 'webhook.send-result');
  const webhookSend = calls.find(call => call.name === 'webhook.send');
  assertV2Payload(webhookSend.args[0]);
  assert.ok(calls.some(call => call.name === 'webhook.deleteMessage'
    && call.args[0] === '333333333333333333'));
});

test('ส่ง V2 ไม่ผ่านโยนข้อผิดพลาดเดิม ไม่ลองส่ง embed ซ้ำ', async () => {
  const calls = [];
  const discord = fakeDiscordForInstall(calls);
  installComponentsV2(discord);
  const channel = new discord.TextChannel();
  channel.failWith = Object.assign(new Error('Invalid Form Body'), { code: 50035 });
  await assert.rejects(channel.send(panelPayload()), err => err.code === 50035);
  assert.equal(calls.length, 1);
  assertV2Payload(calls[0].args[0]);
});
