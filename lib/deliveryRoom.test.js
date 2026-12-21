import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createPostPayQueue } from './postPayQueue.js';
import {
  deliveryRoomName,
  buildDeliveryRoomSpec,
  buildDeliveryWelcome,
  buildKeyMessage,
  maskDeliveredKey,
  parseDeliveryButton,
  ensureDeliveryRoom,
  createDeliveryRoomHandler,
  createKeySendHandler
} from './deliveryRoom.js';

const GUILD = '111111111111111111';
const CUSTOMER = '222222222222222222';
const BOT = '333333333333333333';
const STAFF = '444444444444444444';
const order = {
  ref: 'MV-20261221-AB12',
  title: 'แพ็กโปร 30 วัน',
  status: 'delivered',
  discordUserId: CUSTOMER,
  guildId: GUILD,
  deliveredItem: 'KEY-SECRET-9999'
};

function fakeGuild() {
  const channels = [];
  return {
    id: GUILD,
    created: channels,
    channels: {
      cache: { find: fn => channels.find(fn) || null },
      create: async spec => {
        const channel = {
          id: `ch-${channels.length + 1}`,
          name: spec.name,
          type: spec.type,
          topic: spec.topic,
          spec,
          sent: [],
          send: async msg => { channel.sent.push(msg); return { pin: async () => {} }; }
        };
        channels.push(channel);
        return channel;
      }
    }
  };
}

test('ห้องส่งมอบปิดไม่ให้คนทั่วไปเห็น เปิดเฉพาะลูกค้า ทีมงาน และบอท', () => {
  assert.equal(deliveryRoomName('MV-20261221-AB12'), '📦・ส่งมอบ-mv-20261221-ab12');
  const spec = buildDeliveryRoomSpec({ order, guildId: GUILD, botUserId: BOT, staffRoleId: STAFF });
  const everyone = spec.permissionOverwrites.find(o => o.id === GUILD);
  assert.deepEqual(everyone.deny, [1024n], '@everyone ต้องมองไม่เห็นห้อง');
  const customer = spec.permissionOverwrites.find(o => o.id === CUSTOMER);
  assert.ok(customer.allow.includes(1024n) && customer.allow.includes(2048n));
  assert.ok(spec.permissionOverwrites.some(o => o.id === STAFF));
  assert.match(spec.topic, /meovv:delivery:MV-20261221-AB12/);
  assert.throws(() => buildDeliveryRoomSpec({ order: { ref: 'MV-X' }, guildId: GUILD }), /ไอดี Discord/);
});

test('เปิดห้องซ้ำได้ห้องเดิม ข้อความเปิดห้องมีปุ่มขอความช่วยเหลือและไม่มีคีย์', async () => {
  const guild = fakeGuild();
  const first = await ensureDeliveryRoom({ guild, order, botUserId: BOT, staffRoleId: STAFF });
  const second = await ensureDeliveryRoom({ guild, order, botUserId: BOT, staffRoleId: STAFF });
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(second.channelId, first.channelId);
  assert.equal(guild.created.length, 1);
  const welcome = guild.created[0].sent[0];
  assert.ok(!welcome.content.includes('KEY-SECRET-9999'), 'ข้อความเปิดห้องห้ามมีคีย์');
  const buttons = welcome.components[0].components;
  assert.equal(buttons[0].label, 'ขอความช่วยเหลือ');
  assert.deepEqual(parseDeliveryButton(buttons[0].custom_id), { action: 'help', orderRef: order.ref, confirmed: false });
  assert.equal(parseDeliveryButton('panel:home'), null);
  assert.deepEqual(parseDeliveryButton(`delivery:close:${order.ref}:confirm`), { action: 'close', orderRef: order.ref, confirmed: true });
});

test('คีย์ส่งเข้าห้องส่วนตัวเท่านั้น ผลลัพธ์ในคิวไม่มีคีย์เต็ม ของไม่พร้อมให้รอ', async () => {
  const guild = fakeGuild();
  const db = new DatabaseSync(':memory:');
  const q = createPostPayQueue(db, { retryDelaysMs: [1_000] });
  q.enqueue(order.ref, ['delivery_room', 'key_send'], { guildId: GUILD });
  const deps = { getOrder: async () => order, getGuild: async () => guild, botUserId: BOT, staffRoleId: STAFF };
  const summary = await q.runDue({
    delivery_room: createDeliveryRoomHandler(deps),
    key_send: createKeySendHandler(deps)
  });
  assert.equal(summary.done, 2);
  assert.equal(guild.created.length, 1, 'สองชิ้นงานใช้ห้องเดียวกัน');
  const keyMsg = guild.created[0].sent.find(m => m.content.includes('KEY-SECRET-9999'));
  assert.ok(keyMsg, 'คีย์ต้องอยู่ในห้องส่งมอบ');
  const stored = JSON.stringify(q.listForOrder(order.ref));
  assert.ok(!stored.includes('KEY-SECRET-9999'), 'คิวงานห้ามเก็บคีย์เต็ม');
  assert.equal(maskDeliveredKey('KEY-SECRET-9999'), 'KEY-••••99');
  assert.equal(buildKeyMessage({ ref: 'MV-X', deliveredItem: '' }), null);

  const waiting = createKeySendHandler({ ...deps, getOrder: async () => ({ ...order, deliveredItem: '' }) });
  const deferred = await waiting({ orderRef: order.ref, payload: { guildId: GUILD } });
  assert.equal(deferred.defer, true);
});

test('หาเซิร์ฟเวอร์หรือออเดอร์ไม่เจอ งานพังพร้อมเหตุผลให้คิวลองซ้ำเอง', async () => {
  const noGuild = createDeliveryRoomHandler({
    getOrder: async () => ({ ...order, guildId: '' }),
    getGuild: async () => null
  });
  await assert.rejects(() => noGuild({ orderRef: order.ref, payload: null }), /ยังไม่รู้เซิร์ฟเวอร์/);
  const noOrder = createDeliveryRoomHandler({ getOrder: async () => null, getGuild: async () => fakeGuild() });
  await assert.rejects(() => noOrder({ orderRef: 'MV-GONE', payload: null }), /ไม่พบออเดอร์/);
  const welcome = buildDeliveryWelcome(order, { ordersUrl: 'https://example.com/store?tab=orders' });
  assert.equal(welcome.components[0].components.at(-1).style, 5);
});
