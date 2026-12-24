// เทสต์กันแผง/การ์ดต้อนรับซ้ำและเก็บกวาดตัวซ้ำเดิมของบอทเอง
// รัน: node --test lib/panelDedupe.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  panelKey,
  panelKind,
  isRecentWelcomeCard,
  planWelcomeCardCleanup,
  isBotPanelMessage,
  isBotTestOrderMessage,
  planPanelPost,
  planTestOrderMessageSweep,
  planWelcomeCardSweep,
  normalizePanelEditPayload,
  panelErrorTh,
  scanChannelMessages,
  setShopPanelSweepHook,
  sharedPanelLock,
  postPanelOnce,
  panelPermissionCheck,
  SHOP_PANEL_MARKERS,
  PANEL_PERMISSION_BITS
} from './panelDedupe.js';

const NOW = Date.parse('2026-12-21T20:00:00Z');
const BOT = '999999999999999999';
const USER = '333333333333333333';

const card = (id, at, userId = USER, authorId = BOT) => ({
  id,
  author: { id: authorId, bot: authorId === BOT },
  createdTimestamp: at,
  content: '',
  embeds: [{ description: `สวัสดี <@${userId}> ยินดีต้อนรับ` }]
});

test('แผงตั๋วสองทางที่เริ่มด้วยปุ่มคนละตัว ได้กุญแจล็อกดอกเดียวกัน', () => {
  assert.equal(
    panelKey('room1', ['meovv_ticket_select', 'meovv_ticket_open']),
    panelKey('room1', ['meovv_ticket_open', 'meovv_ticket_select'])
  );
  assert.equal(panelKind(['meovv_ticket_select']), 'meovv_ticket_open');
  // แผงต้อนรับที่มีปุ่มยืนยันรุ่นเก่าปนอยู่ ยังเป็นแผงต้อนรับ ไม่ชนแผงยืนยัน
  assert.equal(panelKind(['meovv_welcome_info', 'meovv_verify']), 'meovv_welcome_info');
  assert.notEqual(
    panelKey('room1', ['meovv_welcome_info', 'meovv_verify']),
    panelKey('room1', 'meovv_verify')
  );
});

test('การ์ดต้อนรับซ้ำสองใบ เก็บใบล่าสุด ลบใบเก่าของบอทเอง', () => {
  const plan = planWelcomeCardCleanup([
    card('111111111111111111', NOW - 60000),
    card('222222222222222222', NOW - 5000)
  ], { botUserId: BOT, userId: USER, nowMs: NOW });
  assert.equal(plan.keeperId, '222222222222222222');
  assert.deepEqual(plan.deleteIds, ['111111111111111111']);
  assert.equal(plan.cardCount, 2);
});

test('กดลองส่งการ์ดใบใหม่ ลบใบเก่าทุกใบของคนเดียวกัน เหลือใบที่เพิ่งส่ง', () => {
  const plan = planWelcomeCardCleanup([
    card('111111111111111111', NOW - 120000),
    card('222222222222222222', NOW - 1000)
  ], { botUserId: BOT, userId: USER, nowMs: NOW, keepNewest: true });
  // ชั้นบอทส่งใบใหม่ก่อนแล้วค่อยเก็บกวาด ใบล่าสุดคือใบใหม่ที่ต้องเก็บ
  assert.equal(plan.keeperId, '222222222222222222');
  assert.deepEqual(plan.deleteIds, ['111111111111111111']);
});

test('ไม่แตะข้อความคน การ์ดของสมาชิกคนอื่น การ์ดเก่า และข้อความธรรมดาของบอท', () => {
  const human = card('111111111111111111', NOW - 5000, USER, '555555555555555555');
  const otherUser = card('222222222222222222', NOW - 5000, '444444444444444444');
  const old = card('333333333333333333', NOW - 60 * 60000);
  const plainBotMessage = {
    id: '444444444444444444',
    author: { id: BOT, bot: true },
    createdTimestamp: NOW - 5000,
    content: `ยืนยันตัวตนแล้ว <@${USER}>`,
    embeds: []
  };
  const plan = planWelcomeCardCleanup(
    [human, otherUser, old, plainBotMessage],
    { botUserId: BOT, userId: USER, nowMs: NOW }
  );
  assert.equal(plan.cardCount, 0);
  assert.deepEqual(plan.deleteIds, []);
  assert.equal(isRecentWelcomeCard(plainBotMessage, { botUserId: BOT, userId: USER, nowMs: NOW }), false);
});

// อาการจริงรุ่น 2.27.0: การ์ดต้อนรับค้างสามใบ ใบเก่าสองใบรูปเทา
// เพราะเก็บกวาดเฉพาะใบในห้านาทีแรก กดลองส่งห่างกันเกินนั้นใบเก่าไม่หาย
test('เก็บกวาดการ์ดต้อนรับทั้งห้อง ใบเก่ารูปพังหาย เหลือใบล่าสุดของแต่ละคน', () => {
  const old = card('111111111111111111', NOW - 3 * 24 * 60 * 60000);
  const older = card('222222222222222222', NOW - 2 * 24 * 60 * 60000);
  const newest = card('333333333333333331', NOW - 60000);
  const otherUser = card('444444444444444441', NOW - 5000, '444444444444444444');
  const human = card('555555555555555551', NOW - 4000, USER, '555555555555555555');
  const orderEmbed = {
    id: '666666666666666661',
    author: { id: BOT, bot: true },
    createdTimestamp: NOW - 3000,
    content: '',
    embeds: [{ title: 'ออเดอร์ใหม่', description: `ลูกค้า <@${USER}> จ่ายแล้ว` }]
  };
  const plan = planWelcomeCardSweep(
    [old, older, newest, otherUser, human, orderEmbed],
    { botUserId: BOT }
  );
  assert.deepEqual(plan.deleteIds.sort(), ['111111111111111111', '222222222222222222']);
  assert.ok(plan.keeperIds.includes('333333333333333331'));
  assert.ok(plan.keeperIds.includes('444444444444444441'));
  // ระบุคนเดียว เก็บเฉพาะการ์ดของคนนั้น
  const oneUser = planWelcomeCardSweep([old, newest, otherUser], { botUserId: BOT, userId: USER });
  assert.deepEqual(oneUser.deleteIds, ['111111111111111111']);
  // ไม่รู้รหัสบอท ไม่ลบอะไรเลย
  assert.deepEqual(planWelcomeCardSweep([old, newest], {}).deleteIds, []);
});

const panelMsg = (id, at, customIds, authorId = BOT, content = '') => ({
  id,
  author: { id: authorId, bot: authorId === BOT },
  createdTimestamp: at,
  content,
  flags: 32768,
  embeds: [],
  components: [{ type: 1, components: customIds.map(custom_id => ({ type: 2, custom_id })) }]
});

test('แยกแผงประจำจากรหัสปุ่มจริง ไม่ชนปุ่มส่วนตัวและข้อความที่แค่พูดถึงชื่อปุ่ม', () => {
  // แผงยืนยันรุ่นต่อท้ายรหัสยศ และแผงตั๋วรุ่นต่อท้ายหัวข้อ นับเป็นแผงเดิม
  assert.equal(isBotPanelMessage(panelMsg('1', NOW, ['meovv_verify:123456789012345678']), BOT, 'meovv_verify'), true);
  assert.equal(isBotPanelMessage(panelMsg('2', NOW, ['meovv_ticket_open:ติดต่อสอบถาม']), BOT, ['meovv_ticket_open', 'meovv_ticket_select']), true);
  assert.equal(isBotPanelMessage(panelMsg('3', NOW, ['cp_template:shop']), BOT, 'cp_template:'), true);
  // ปุ่มเปิดซองส่วนตัวของสมาชิกไม่ใช่แผงประจำห้องการ์ด ห้ามแก้ทับ/ลบ
  assert.equal(isBotPanelMessage(panelMsg('4', NOW, [`cc_open:${USER}`]), BOT, 'cc_open'), false);
  assert.equal(isBotPanelMessage(panelMsg('5', NOW, ['cc_open']), BOT, 'cc_open'), true);
  // ข้อความบอทที่เนื้อหาพูดถึงชื่อปุ่ม แต่ไม่มีปุ่มนั้น ไม่ใช่แผง
  assert.equal(isBotPanelMessage(panelMsg('6', NOW, [], BOT, 'กด meovv_verify ได้เลย'), BOT, 'meovv_verify'), false);
  // แผงของคนอื่นหรือบอทตัวอื่น ไม่แตะ
  assert.equal(isBotPanelMessage(panelMsg('7', NOW, ['meovv_verify'], '555555555555555555'), BOT, 'meovv_verify'), false);
  // เมนูในคู่มือแบบคอมโพเนนต์รุ่นใหม่ซ้อนอยู่ในกล่อง ยังหาเจอ
  const guide = {
    id: '8', author: { id: BOT, bot: true }, createdTimestamp: NOW, content: '', embeds: [],
    components: [{ type: 17, components: [{ type: 1, components: [{ type: 3, custom_id: 'cp_interest:shop' }] }] }]
  };
  assert.equal(isBotPanelMessage(guide, BOT, 'cp_interest:'), true);
});

test('วางแผนวางแผง ใบล่าสุดเป็นหลัก ใบเก่าของบอทเองคือตัวซ้ำ', () => {
  const plan = planPanelPost([
    panelMsg('111111111111111111', NOW - 60000, ['meovv_verify']),
    panelMsg('222222222222222222', NOW - 5000, ['meovv_verify:123456789012345678']),
    panelMsg('333333333333333331', NOW - 1000, ['meovv_verify'], '555555555555555555')
  ], { botUserId: BOT, markers: 'meovv_verify' });
  assert.equal(plan.keeperId, '222222222222222222');
  assert.deepEqual(plan.duplicateIds, ['111111111111111111']);
});

test('ชุดข้อมูลแก้แผงเป็น Components V2 เสมอ ไม่พกเนื้อหา/การ์ดฝัง', () => {
  const fromEmbed = normalizePanelEditPayload({
    embeds: [{ title: 'ใหม่' }], components: []
  });
  assert.equal(fromEmbed.flags & 32768, 32768);
  assert.equal('content' in fromEmbed, false);
  assert.equal('embeds' in fromEmbed, false);
  assert.equal(fromEmbed.components[0].type, 17);
  assert.deepEqual(fromEmbed.attachments, []);

  const fromContent = normalizePanelEditPayload({
    content: 'สรุป',
    components: [{ type: 1, components: [{ type: 2, style: 1, label: 'ตกลง', custom_id: 'ok' }] }]
  });
  assert.equal(fromContent.flags & 32768, 32768);
  assert.equal('content' in fromContent, false);
  assert.match(JSON.stringify(fromContent), /สรุป/);

  const v2 = normalizePanelEditPayload({ flags: 32768, content: 'x', embeds: [{}], components: [{ type: 17 }] });
  assert.equal('content' in v2, false);
  assert.equal('embeds' in v2, false);
  assert.equal(v2.flags, 32768);
});

test('เหตุผลวางแผงไม่ได้บอกทางแก้เป็นภาษาคน และล็อกแผงใช้ร่วมตัวเดียวกัน', () => {
  assert.match(panelErrorTh({ code: 50013, message: 'Missing Permissions' }), /ไม่มีสิทธิ์เห็นห้อง/);
  assert.match(panelErrorTh({ code: 10008, message: 'Unknown Message' }), /ถูกลบไปแล้ว/);
  assert.equal(sharedPanelLock(), sharedPanelLock());
});

test('แผงร้านทุกทางได้กุญแจเดียวกัน ไม่ว่าปุ่มแรกจะเป็นตัวไหน', () => {
  const key = panelKey('room-shop', 'meovv_guild_bal');
  for (const marker of ['meovv_roleshop_pick', 'meovv_guild_topup', 'meovv_roleorder_admin']) {
    assert.equal(panelKind(marker), 'meovv_guild_bal', marker);
    assert.equal(panelKey('room-shop', marker), key, marker);
    assert.equal(panelKey('room-shop', [marker, 'meovv_guild_bal']), key, marker);
    assert.equal(panelKey('room-shop', ['meovv_guild_bal', marker]), key, marker);
  }
  assert.deepEqual([...SHOP_PANEL_MARKERS], [
    'meovv_guild_bal', 'meovv_roleshop_pick', 'meovv_guild_topup', 'meovv_roleorder_admin'
  ]);
  // แผงเดิมรุ่นที่ไม่มีปุ่มเช็กยอด ยังเจอว่าเป็นแผงร้านใบเดียวกัน
  assert.equal(isBotPanelMessage(panelMsg('1', NOW, ['meovv_roleshop_pick']), BOT, 'meovv_guild_bal'), true);
  assert.equal(isBotPanelMessage(panelMsg('2', NOW, ['meovv_guild_topup']), BOT, 'meovv_roleshop_pick'), true);
  // แผงชนิดอื่นไม่ชนกุญแจแผงร้าน
  assert.notEqual(panelKey('room-shop', 'meovv_verify'), key);
  assert.notEqual(panelKey('room-shop', 'cc_open'), key);
});

// ห้องปลอมสำหรับเทสต์วางแผง เก็บข้อความไว้ตรวจว่าเหลือกี่ใบ
function fakePanelChannel({ permissions = null, fetchError = null, onSend = null } = {}) {
  const messages = new Map();
  let seq = 0;
  const channel = {
    id: '555555555555555555',
    guildId: '111111111111111111',
    client: { user: { id: BOT } },
    sent: [],
    isTextBased: () => true,
    permissionsFor: permissions === null ? undefined : () => ({
      has: bit => permissions.has(Number(bit))
    }),
    messages: {
      fetch: async () => {
        if (fetchError) throw fetchError;
        return new Map([...messages.entries()].reverse());
      }
    },
    send: async payload => {
      if (onSend) await onSend(channel, messages);
      const message = {
        id: String(700000000000000000n + BigInt(++seq)),
        author: { id: BOT, bot: true },
        createdTimestamp: NOW + seq * 1000,
        payload,
        flags: payload.flags || 0,
        components: payload.components,
        edits: [],
        deleted: false,
        edit: async next => {
          message.payload = next;
          message.flags = next.flags || message.flags;
          message.components = next.components;
          message.edits.push(next);
          return message;
        },
        delete: async () => { message.deleted = true; messages.delete(message.id); return message; }
      };
      messages.set(message.id, message);
      channel.sent.push(message);
      return message;
    },
    addMessage(message) {
      messages.set(message.id, message);
      return message;
    },
    remaining() {
      return [...messages.values()];
    }
  };
  return channel;
}

const shopPayload = {
  embeds: [{ title: 'ร้านยศ' }],
  components: [{
    type: 1,
    components: [
      { type: 3, custom_id: 'meovv_roleshop_pick' },
      { type: 2, custom_id: 'meovv_guild_bal' }
    ]
  }]
};
const allPanelPermissions = () => new Set([
  PANEL_PERMISSION_BITS.ViewChannel,
  PANEL_PERMISSION_BITS.SendMessages,
  PANEL_PERMISSION_BITS.ReadMessageHistory
]);

test('ส่งแผงร้านครั้งแรกพร้อมกันสองทาง ปุ่มแรกต่างกัน เหลือแผงใบเดียว', async () => {
  const channel = fakePanelChannel({
    permissions: allPanelPermissions(),
    // ทางแรกส่งช้า ทางที่สองต้องรอคิวแล้วแก้ใบเดิม ไม่ส่งซ้อน
    onSend: () => new Promise(resolve => setTimeout(resolve, 60))
  });
  const [first, second] = await Promise.all([
    postPanelOnce({
      channel, botUserId: BOT, markers: ['meovv_roleshop_pick'], payload: shopPayload
    }),
    postPanelOnce({
      channel, botUserId: BOT, markers: ['meovv_guild_bal'], payload: shopPayload
    })
  ]);
  assert.equal(channel.sent.length, 1, 'ห้ามส่งแผงใบที่สอง');
  assert.equal(channel.remaining().length, 1);
  assert.equal(first.posted, true);
  assert.equal(second.updated, true);
  assert.equal(second.messageId, first.messageId);
});

test('ไม่มีสิทธิ์อ่านประวัติห้อง ไม่สรุปว่าไม่มีแผงเดิมและไม่ส่งใบใหม่', async () => {
  const missingRead = allPanelPermissions();
  missingRead.delete(PANEL_PERMISSION_BITS.ReadMessageHistory);
  const channel = fakePanelChannel({ permissions: missingRead });
  const out = await postPanelOnce({
    channel, botUserId: BOT, markers: SHOP_PANEL_MARKERS, payload: shopPayload
  });
  assert.equal(out.posted, false);
  assert.equal(channel.sent.length, 0, 'อ่านห้องไม่ได้ห้ามส่งเดา');
  assert.match(out.error, /อ่านประวัติแชท/);

  // สิทธิ์เช็กจากห้องไม่ได้ แต่ดึงประวัติแล้ว Discord บอกไม่มีสิทธิ์
  // ก็ต้องหยุดเหมือนกัน ไม่ตีความว่าห้องว่าง
  const denied = Object.assign(new Error('Missing Permissions'), { code: 50013 });
  const channel2 = fakePanelChannel({ fetchError: denied });
  const out2 = await postPanelOnce({
    channel: channel2, botUserId: BOT, markers: SHOP_PANEL_MARKERS, payload: shopPayload
  });
  assert.equal(out2.posted, false);
  assert.equal(out2.scanKnown, false);
  assert.equal(channel2.sent.length, 0);
  assert.match(out2.error, /ไม่มีสิทธิ์/);
});

test('ส่งแล้วสแกนซ้ำ เจอใบซ้ำจากอีกโปรเซส ลบของบอทเองเหลือใบเดียว ไม่แตะข้อความคน', async () => {
  let raced = false;
  const channel = fakePanelChannel({
    permissions: allPanelPermissions(),
    onSend: async (ch) => {
      if (raced) return;
      raced = true;
      // อีกโปรเซสส่งแผงใบเดียวกันแข่งกันระหว่างที่เรากำลังส่ง
      const other = {
        id: '800000000000000001',
        author: { id: BOT, bot: true },
        createdTimestamp: NOW + 5000,
        components: shopPayload.components,
        deleted: false,
        edit: async () => other,
        delete: async () => { other.deleted = true; return other; }
      };
      ch.addMessage(other);
      const human = {
        id: '800000000000000002',
        author: { id: USER, bot: false },
        createdTimestamp: NOW + 6000,
        components: shopPayload.components,
        deleted: false,
        delete: async () => { human.deleted = true; return human; }
      };
      ch.addMessage(human);
    }
  });
  const out = await postPanelOnce({
    channel, botUserId: BOT, markers: ['meovv_guild_topup'], payload: shopPayload
  });
  const remainingPanels = channel.remaining()
    .filter(m => isBotPanelMessage(m, BOT, SHOP_PANEL_MARKERS));
  assert.equal(remainingPanels.length, 1, 'แผงร้านของบอทต้องเหลือใบเดียว');
  assert.equal(out.removedDuplicates, 1);
  assert.equal(out.messageId, remainingPanels[0].id);
  const human = channel.remaining().find(m => m.id === '800000000000000002');
  assert.ok(human, 'ข้อความของคนต้องอยู่ครบ');
  assert.equal(human.deleted, false);
});

// อาการจริง: แผงใบเดียวมีปุ่มชนิดเดียวกันสามใบ ซ้ำข้ามแถวและชนเมนูเลือก
// Discord ปฏิเสธทั้งข้อความ ทุกปุ่มเลยพังพร้อมกัน
test('รหัสปุ่มซ้ำข้ามแถว ข้ามชนิด และปุ่มลิงก์ แยกเลขท้ายก่อนส่งทุกใบ', async () => {
  const { uniqueComponentCustomIds, panelCustomIds } = await import('./panelDedupe.js');
  const payload = {
    embeds: [{ title: 'การ์ด' }],
    components: [
      { type: 1, components: [
        { type: 2, style: 1, label: 'เปิดตั๋ว', custom_id: 'meovv_ticket_open:ติดต่อสอบถาม' },
        { type: 2, style: 1, label: 'เปิดตั๋วอีก', custom_id: 'meovv_ticket_open:ติดต่อสอบถาม' },
        { type: 2, style: 5, label: 'เว็บร้าน', url: 'https://example.com', custom_id: 'meovv_ticket_open:ติดต่อสอบถาม' }
      ] },
      { type: 1, components: [
        { type: 2, style: 1, label: 'เปิดตั๋วใบสาม', custom_id: 'meovv_ticket_open:ติดต่อสอบถาม' },
        { type: 3, custom_id: 'meovv_ticket_open:ติดต่อสอบถาม', options: [{ label: 'ก', value: 'a' }] }
      ] },
      { type: 17, components: [
        { type: 9, components: [{ type: 10, content: 'คำอธิบาย' }],
          accessory: { type: 2, style: 2, label: 'กลับ', custom_id: 'meovv_panel_back' } },
        { type: 1, components: [
          { type: 2, style: 2, label: 'กลับอีก', custom_id: 'meovv_panel_back', url: 'https://example.com' }
        ] }
      ] }
    ]
  };
  const out = uniqueComponentCustomIds(payload);
  const ids = panelCustomIds(out);
  assert.equal(new Set(ids).size, ids.length, `รหัสต้องไม่ซ้ำ: ${ids.join(',')}`);
  assert.ok(ids.every(id => id.length <= 100));
  // ปุ่มลิงก์ไม่มีรหัสปุ่ม ปุ่มธรรมดาไม่พกลิงก์
  const linkButton = out.components[0].components[2];
  assert.equal(linkButton.custom_id, undefined);
  assert.equal(linkButton.url, 'https://example.com');
  const backButton = out.components[2].components[1].components[0];
  assert.equal(backButton.url, undefined);
  // ต้นฉบับไม่ถูกแก้ตาม
  assert.equal(payload.components[0].components[1].custom_id, 'meovv_ticket_open:ติดต่อสอบถาม');

  // วางแผงจริงผ่านตัวกลาง ชุดข้อมูลที่ส่งออกต้องไม่มีรหัสซ้ำแล้ว
  const channel = fakePanelChannel({ permissions: allPanelPermissions() });
  const posted = await postPanelOnce({
    channel, botUserId: BOT, markers: ['meovv_ticket_open'], payload
  });
  assert.equal(posted.posted, true);
  const sentIds = panelCustomIds(channel.sent[0]);
  assert.equal(new Set(sentIds).size, sentIds.length);
});

test('แผงที่มีปุ่มเลขท้ายกันซ้ำ ยังหาเจอว่าเป็นแผงชนิดเดิม', () => {
  const message = panelMsg('111111111111111111', NOW, ['cc_open:dup2', 'cc_daily']);
  assert.equal(isBotPanelMessage(message, BOT, ['cc_open']), true);
  const legacy = panelMsg('222222222222222222', NOW, ['cc_open:2']);
  assert.equal(isBotPanelMessage(legacy, BOT, ['cc_open']), true);
  // ปุ่มส่วนตัวของสมาชิกยังไม่นับเป็นแผงประจำ
  const personal = panelMsg('333333333333333333', NOW, [`cc_open:${USER}`]);
  assert.equal(isBotPanelMessage(personal, BOT, ['cc_open']), false);
});


// อาการจริง: แผงเก่าในห้องทีมงานมีคำว่าทดสอบและรูปเบลอ แต่ไม่มีตัวไหน
// รีเฟรชให้ เพราะแผงชนิดนั้นไม่ใช่แผงที่ทางตั้งค่าวางในรอบนั้น
test('แผงเก่าคำว่าทดสอบรูปเบลอ วางแผนแก้ใบล่าสุดและลบใบซ้ำของบอท', async () => {
  const { assessBotPanelStaleness, planPanelRefresh } = await import('./panelDedupe.js');
  const oldPanel = {
    ...panelMsg('111111111111111111', NOW - 60000, ['gc:open', 'gc:test_create_channel']),
    embeds: [{
      title: 'ลบห้องทดสอบ',
      image: { url: 'https://example.com/old-banner.jpg?w=128' }
    }]
  };
  const assessed = assessBotPanelStaleness(oldPanel, { botUserId: BOT });
  assert.equal(assessed.kind, 'cleanup');
  assert.equal(assessed.stale, true);
  assert.ok(assessed.reasons.includes('legacy_word'));
  assert.ok(assessed.reasons.includes('blurry_image'));
  assert.doesNotMatch(assessed.currentImageUrl, /notoemoji/);
  assert.match(assessed.currentImageUrl, /(w=1200&h=400|\/1280px-)/);

  const olderDuplicate = {
    ...panelMsg('222222222222222222', NOW - 120000, ['gc:open']),
    embeds: [{ title: 'แผงเก่ากว่า' }]
  };
  const humanMessage = {
    ...panelMsg('333333333333333333', NOW, ['gc:open'], USER),
    content: 'ห้องทดสอบของพวกเรา'
  };
  const plan = planPanelRefresh([olderDuplicate, humanMessage, oldPanel], { botUserId: BOT });
  assert.equal(plan.refresh.length, 1);
  assert.equal(plan.refresh[0].messageId, '111111111111111111');
  assert.deepEqual(plan.refresh[0].duplicateIds, ['222222222222222222']);
  assert.equal(plan.panelCount, 2);
});

test('แผงปัจจุบันรูปชัดจากทะเบียนแจกฟรี ไม่ต้องรีเฟรชซ้ำ', async () => {
  const { assessBotPanelStaleness, planPanelRefresh } = await import('./panelDedupe.js');
  const { panelImageUrl, panelImageCredit } = await import('./freeImages.js');
  const fresh = {
    ...panelMsg('111111111111111111', NOW, ['meovv_test_panel', 'meovv_test_off']),
    embeds: [{
      title: 'แผงควบคุมโหมดจำลอง',
      footer: { text: panelImageCredit('testmode') },
      image: { url: panelImageUrl('testmode') },
      thumbnail: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f3b2/512.gif' }
    }]
  };
  const assessed = assessBotPanelStaleness(fresh, { botUserId: BOT });
  assert.equal(assessed.kind, 'testmode');
  assert.equal(assessed.stale, false);
  const plan = planPanelRefresh([fresh], { botUserId: BOT });
  assert.equal(plan.refresh.length, 0);
  // แผงใบเดียวกันแต่ยังเป็น embed เก่าไม่มีธง Components V2 ต้องรีเฟรช
  const legacyEmbed = { ...fresh, flags: 0 };
  const legacyAssessed = assessBotPanelStaleness(legacyEmbed, { botUserId: BOT });
  assert.equal(legacyAssessed.stale, true);
  assert.ok(legacyAssessed.reasons.includes('not_components_v2'));
  assert.equal(plan.fresh.length, 1);
});

// อาการจริงหลัง 2.38.0: แผงเก่าคำว่าทดลอง แผงเปิดตั๋วไม่มีรูป และ
// อิโมจิตั๋วไม่ขยับ ถูกมองว่าเป็นปัจจุบัน กดตั้งค่ากี่รอบก็ไม่รีเฟรช
test('แผงเก่าคำว่าทดลอง ไม่มีรูป อิโมจิตั๋วไม่ขยับ ต้องรีเฟรชทุกใบ', async () => {
  const { assessBotPanelStaleness } = await import('./panelDedupe.js');
  const { TICKET_PANEL_IMAGE_URL, panelImageCredit } = await import('./freeImages.js');
  const legacyWord = {
    ...panelMsg('111111111111111111', NOW, ['meovv_ticket_open:ติดต่อสอบถาม']),
    embeds: [{ title: 'ทดลองเปิดตั๋ว', image: { url: TICKET_PANEL_IMAGE_URL },
      thumbnail: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f39f/512.gif' } }]
  };
  const wordAssessed = assessBotPanelStaleness(legacyWord, { botUserId: BOT });
  assert.equal(wordAssessed.stale, true);
  assert.ok(wordAssessed.reasons.includes('legacy_word'));

  const noImage = {
    ...panelMsg('222222222222222222', NOW, ['meovv_ticket_open:ติดต่อสอบถาม']),
    embeds: [{ title: 'ติดต่อทีมงาน', description: 'กดปุ่มเดียว เปิดห้องคุยส่วนตัวกับทีมงาน' }]
  };
  const noImageAssessed = assessBotPanelStaleness(noImage, { botUserId: BOT });
  assert.equal(noImageAssessed.stale, true);
  assert.ok(noImageAssessed.reasons.includes('missing_image'));
  assert.ok(noImageAssessed.reasons.includes('missing_animated_ticket'));

  const stillTicket = {
    ...panelMsg('333333333333333333', NOW, ['meovv_ticket_open:ติดต่อสอบถาม']),
    embeds: [{ title: 'ติดต่อทีมงาน', image: { url: TICKET_PANEL_IMAGE_URL } }]
  };
  const stillAssessed = assessBotPanelStaleness(stillTicket, { botUserId: BOT });
  assert.equal(stillAssessed.stale, true);
  assert.ok(stillAssessed.reasons.includes('missing_animated_ticket'));

  const freshTicket = {
    ...panelMsg('444444444444444444', NOW, ['meovv_ticket_open:ติดต่อสอบถาม']),
    components: [{ type: 1, components: [{
      type: 2, custom_id: 'meovv_ticket_open:ติดต่อสอบถาม', label: 'เปิดตั๋ว',
      emoji: { id: '123456789012345678', name: 'meovv_ticket', animated: true }
    }] }],
    embeds: [{ title: 'ติดต่อทีมงาน', description: 'เหรียญจำลองใช้ต่อไม่ได้เมื่อปิดโหมด',
      footer: { text: panelImageCredit('ticket') },
      image: { url: TICKET_PANEL_IMAGE_URL },
      thumbnail: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f39f/512.gif' } }]
  };
  assert.equal(assessBotPanelStaleness(freshTicket, { botUserId: BOT }).stale, false);

  // รูปย่อขยับแต่ปุ่มยังเป็นอิโมจิยูนิโคดนิ่ง ต้องรีเฟรชให้ปุ่มขยับ
  const stillButton = {
    ...freshTicket,
    id: '555555555555555555',
    components: [{ type: 1, components: [{
      type: 2, custom_id: 'meovv_ticket_open:ติดต่อสอบถาม', label: 'เปิดตั๋ว',
      emoji: { name: '🎫' }
    }] }]
  };
  const stillButtonAssessed = assessBotPanelStaleness(stillButton, { botUserId: BOT });
  assert.equal(stillButtonAssessed.stale, true);
  assert.ok(stillButtonAssessed.reasons.includes('still_ticket_button'));

  // คู่มือรูปหัวเก่าและไม่มีอิโมจิเคลื่อนไหว ต้องรีเฟรช
  const { GUIDE_PANEL_IMAGE_URL } = await import('./freeImages.js');
  const oldGuide = {
    ...panelMsg('666666666666666666', NOW, ['cp_interest:shop']),
    components: [{ type: 17, components: [
      { type: 12, items: [{ media: { url: 'https://meovvverse.ai.studio/banner/old.png' } }] },
      { type: 1, components: [{ type: 3, custom_id: 'cp_interest:shop' }] }
    ] }]
  };
  const guideAssessed = assessBotPanelStaleness(oldGuide, { botUserId: BOT });
  assert.equal(guideAssessed.kind, 'guide');
  assert.equal(guideAssessed.stale, true);
  assert.ok(guideAssessed.reasons.includes('legacy_image'));
  assert.ok(guideAssessed.reasons.includes('missing_guide_main_button'));
  assert.ok(guideAssessed.reasons.includes('missing_animated_thumbnail'));
  const freshGuide = {
    ...oldGuide,
    id: '777777777777777777',
    components: [{ type: 17, components: [
      { type: 12, items: [{ media: { url: GUIDE_PANEL_IMAGE_URL } }] },
      { type: 9, components: [{ type: 10, content: 'คู่มือเริ่มต้น — กลุ่มเพื่อน (แบบร้านค้า)' },
        { type: 10, content: panelImageCredit('guide') }],
        accessory: { type: 11, media: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4a1/512.gif' } } },
      { type: 1, components: [{ type: 2, custom_id: 'meovv_panel_main', label: 'เปิดแผงหลัก' }] },
      { type: 1, components: [{ type: 3, custom_id: 'cp_interest:shop' }] }
    ] }]
  };
  assert.equal(assessBotPanelStaleness(freshGuide, { botUserId: BOT }).stale, false);
});

// อาการจริงรุ่น 2.41.0: อัปโหลด meovv_sparkles เข้าเซิร์ฟเวอร์แล้ว
// แต่แผงต้อนรับ ยืนยันตัวตน และการ์ดปุ่มยังนิ่ง ตัวตรวจเดิมเช็กเฉพาะ
// ปุ่มตั๋ว แผงสามชนิดนี้รูปชัดรูปย่อขยับเลยถูกมองว่าปัจจุบันตลอด
test('แผงปุ่มประกายยังนิ่ง ต้องรีเฟรช ขยับแล้วไม่ต้องแก้ซ้ำ', async () => {
  const { assessBotPanelStaleness, planPanelRefresh } = await import('./panelDedupe.js');
  const { panelImageUrl, panelImageCredit, GUIDE_PANEL_IMAGE_URL } = await import('./freeImages.js');
  const headerById = {
    meovv_welcome_info: '1f496', meovv_verify: '1f512', cc_open: '2728'
  };
  const kindById = { meovv_welcome_info: 'welcome', meovv_verify: 'verify', cc_open: 'cards' };
  const panelWith = (id, customId, emoji) => ({
    ...panelMsg(id, NOW, [customId]),
    embeds: [{
      title: 'แผงปัจจุบัน',
      footer: { text: panelImageCredit(kindById[customId.split(':')[0]]) },
      image: { url: panelImageUrl(kindById[customId.split(':')[0]]) },
      thumbnail: { url: `https://fonts.gstatic.com/s/e/notoemoji/latest/${headerById[customId.split(':')[0]]}/512.gif` }
    }],
    components: [{ type: 1, components: [{ type: 2, custom_id: customId, emoji }] }]
  });
  const sparkles = { id: '123456789012345678', name: 'meovv_sparkles', animated: true };
  const cases = [
    ['welcome', 'meovv_welcome_info', { name: '👋' }],
    ['verify', 'meovv_verify:123456789012345678', { name: '✅' }],
    ['cards', 'cc_open', { name: '🐾' }]
  ];
  for (const [kind, customId, stillEmoji] of cases) {
    const still = panelWith('111111111111111111', customId, stillEmoji);
    const assessed = assessBotPanelStaleness(still, { botUserId: BOT });
    assert.equal(assessed.kind, kind, kind);
    assert.equal(assessed.stale, true, kind);
    assert.ok(assessed.reasons.includes('still_sparkles_button'), kind);
    assert.equal(planPanelRefresh([still], { botUserId: BOT }).refresh.length, 1, kind);
    const fresh = panelWith('222222222222222222', customId, sparkles);
    if (kind === 'welcome') {
      fresh.components[0].components.push({
        type: 2,
        style: 5,
        label: 'ไปห้องยืนยันตัวตน',
        url: 'https://discord.com/channels/123456789012345678/234567890123456789'
      });
    }
    assert.equal(assessBotPanelStaleness(fresh, { botUserId: BOT }).stale, false, kind);
  }
  // อิโมจิเคลื่อนไหวชื่ออื่นบนปุ่มตั๋วไม่นับ ต้องเป็น meovv_ticket ตรงตัว
  const wrongTicket = {
    ...panelMsg('333333333333333333', NOW, ['meovv_ticket_open:ติดต่อสอบถาม']),
    embeds: [{
      title: 'ติดต่อทีมงาน',
      image: { url: panelImageUrl('ticket') },
      thumbnail: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f39f/512.gif' }
    }],
    components: [{ type: 1, components: [{
      type: 2, custom_id: 'meovv_ticket_open:ติดต่อสอบถาม',
      emoji: { id: '123456789012345678', name: 'meovv_sparkles', animated: true }
    }] }]
  };
  assert.ok(assessBotPanelStaleness(wrongTicket, { botUserId: BOT })
    .reasons.includes('still_ticket_button'));
  // คู่มือรูปหัวปัจจุบันแต่รูปย่อเป็นอิโมจิตัวอื่น ยังต้องรีเฟรช
  const guideWrongThumb = {
    ...panelMsg('444444444444444444', NOW, ['cp_interest:shop']),
    components: [{ type: 17, components: [
      { type: 12, items: [{ media: { url: GUIDE_PANEL_IMAGE_URL } }] },
      { type: 9, components: [{ type: 10, content: 'คู่มือเริ่มต้น — กลุ่มเพื่อน (แบบร้านค้า)' }],
        accessory: { type: 11, media: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.gif' } } },
      { type: 1, components: [{ type: 2, custom_id: 'meovv_panel_main', label: 'เปิดแผงหลัก' }] },
      { type: 1, components: [{ type: 3, custom_id: 'cp_interest:shop' }] }
    ] }]
  };
  const guideAssessed = assessBotPanelStaleness(guideWrongThumb, { botUserId: BOT });
  assert.equal(guideAssessed.stale, true);
  assert.ok(guideAssessed.reasons.includes('stale_guide_thumbnail'));
  assert.ok(!guideAssessed.reasons.includes('giant_emoji_header'));
  assert.ok(!guideAssessed.reasons.includes('missing_guide_main_button'));
});

// อาการจริง 2.41.0: ยศบอทอนุญาตเห็นห้อง ส่งข้อความ และอ่านประวัติ
// ครบ แต่บอทตอบติดสิทธิ์รายห้องทุกครั้ง แผงเก่าเลยไม่ถูกแก้สักห้อง
// ต้นเหตุคือ PermissionsBitField ของ discord.js รับเฉพาะบิต BigInt
// ส่งเลขธรรมดาเข้าไปโยนข้อผิดพลาด ตัวตรวจจับแล้วตีว่าไม่มีสิทธิ์
// ตัวปลอมในเทสต์ชุดนี้เลียนแบบพฤติกรรมนั้นตรง ๆ ไม่รับเลขธรรมดา
test('สิทธิ์ครบแบบ discord.js จริง ไม่สรุปว่าติดสิทธิ์และแก้แผงเดิมได้', async () => {
  const held = new Set([
    BigInt(PANEL_PERMISSION_BITS.ViewChannel),
    BigInt(PANEL_PERMISSION_BITS.SendMessages),
    BigInt(PANEL_PERMISSION_BITS.ReadMessageHistory)
  ]);
  const strictPermissions = {
    has(bit) {
      if (typeof bit !== 'bigint') {
        throw new Error(`Invalid bitfield flag or number: ${bit}.`);
      }
      return held.has(bit);
    }
  };
  const channel = fakePanelChannel({ permissions: allPanelPermissions() });
  channel.permissionsFor = () => strictPermissions;
  assert.deepEqual(panelPermissionCheck(channel, BOT),
    { known: true, ok: true, missing: [] });

  // แผงเดิมในห้องต้องถูกแก้ข้อความเดิม ไม่หยุดที่ข้อความติดสิทธิ์
  const keeper = {
    ...panelMsg('111111111111111111', NOW, ['meovv_ticket_open:ติดต่อสอบถาม']),
    edits: [],
    edit: async next => { keeper.edits.push(next); return keeper; },
    delete: async () => keeper
  };
  channel.addMessage(keeper);
  const out = await postPanelOnce({
    channel,
    botUserId: BOT,
    markers: ['meovv_ticket_open', 'meovv_ticket_select'],
    payload: {
      embeds: [{ title: 'ติดต่อทีมงาน' }],
      components: [{ type: 1, components: [{
        type: 2, custom_id: 'meovv_ticket_open:ติดต่อสอบถาม', label: 'เปิดตั๋ว'
      }] }]
    },
    createIfMissing: false
  });
  assert.equal(out.error, '');
  assert.equal(out.updated, true);
  assert.equal(out.messageId, keeper.id);
  assert.equal(keeper.edits.length, 1);
  assert.equal(channel.sent.length, 0, 'แก้แผงเดิม ไม่ส่งใบใหม่ซ้อน');

  // ขาดจริงตัวเดียวบอกเฉพาะตัวนั้น ไม่เหมาว่าขาดครบทั้งสามตัว
  held.delete(BigInt(PANEL_PERMISSION_BITS.ReadMessageHistory));
  assert.deepEqual(panelPermissionCheck(channel, BOT),
    { known: true, ok: false, missing: ['อ่านประวัติแชท'] });
});

// ชุดอิโมจิร้านค้าเคลื่อนไหวอัปโหลดเข้าเซิร์ฟเวอร์แล้ว แต่แผงเก่า
// ปุ่มร้านค้ายังเป็นอิโมจิยูนิโคดนิ่ง ต้องรีเฟรชใบเดิม ขยับครบแล้ว
// ไม่แก้ซ้ำ และแผงที่ไม่มีปุ่มร้านค้าตัวนั้นไม่ถูกตัดสินว่าเก่าเพราะมัน
test('แผงปุ่มร้านค้ายังนิ่ง ต้องรีเฟรช ขยับครบไม่แก้ซ้ำ', async () => {
  const { assessBotPanelStaleness, planPanelRefresh } = await import('./panelDedupe.js');
  const { panelImageUrl, panelImageCredit } = await import('./freeImages.js');
  const animated = name => ({ id: '123456789012345678', name, animated: true });
  const headerFor = buttons => {
    const ids = buttons.map(b => b.custom_id).join(' ');
    const code = ids.includes('cc_open') ? '2728'
      : ids.includes('xm_topup') ? '1f6d2'
      : ids.includes('meovv_faq:') ? '1f4a1'
      : ids.includes('meovv_ar:') ? '1f512'
      : ids.includes('gc:') ? '274c' : '1f431';
    const kind = ids.includes('cc_open') ? 'cards'
      : ids.includes('xm_topup') ? 'shop_home'
      : ids.includes('meovv_faq:') ? 'faq'
      : ids.includes('meovv_ar:') ? 'antiraid'
      : ids.includes('gc:') ? 'cleanup' : 'main';
    return [{
      title: 'แผงปัจจุบัน',
      footer: { text: panelImageCredit(kind) },
      image: { url: panelImageUrl(kind) },
      thumbnail: { url: `https://fonts.gstatic.com/s/e/notoemoji/latest/${code}/512.gif` }
    }];
  };
  const panelWith = (id, buttons) => ({
    ...panelMsg(id, NOW, buttons.map(b => b.custom_id)),
    embeds: headerFor(buttons),
    components: [{ type: 1, components: buttons.map(b => ({ type: 2, ...b })) }]
  });
  const cases = [
    ['cards', [
      { custom_id: 'cc_open', emoji: animated('meovv_sparkles') },
      { custom_id: 'cc_daily', emoji: { name: '🎁' } },
      { custom_id: 'cc_coins', emoji: { name: '👛' } }
    ], [
      { custom_id: 'cc_open', emoji: animated('meovv_sparkles') },
      { custom_id: 'cc_daily', emoji: animated('meovv_free') },
      { custom_id: 'cc_coins', emoji: animated('meovv_money') }
    ]],
    ['faq', [
      { custom_id: 'meovv_faq:buy', emoji: { name: '🛍️' } },
      { custom_id: 'meovv_faq:topup', emoji: { name: '💳' } },
      { custom_id: 'meovv_faq:warranty', emoji: { name: '🛡️' } },
      { custom_id: 'meovv_faq:contact', emoji: { name: '💬' } }
    ], [
      { custom_id: 'meovv_faq:buy', emoji: animated('meovv_package') },
      { custom_id: 'meovv_faq:topup', emoji: animated('meovv_money') },
      { custom_id: 'meovv_faq:warranty', emoji: animated('meovv_lock') },
      { custom_id: 'meovv_faq:contact', emoji: animated('meovv_ticket') }
    ]],
    ['antiraid', [
      { custom_id: 'meovv_ar:toggle_enabled' },
      { custom_id: 'meovv_ar:toggle_invite' },
      { custom_id: 'meovv_ar:toggle_spam' },
      { custom_id: 'meovv_ar:toggle_new_account' }
    ], [
      { custom_id: 'meovv_ar:toggle_enabled', emoji: animated('meovv_lock') },
      { custom_id: 'meovv_ar:toggle_invite', emoji: animated('meovv_bell') },
      { custom_id: 'meovv_ar:toggle_spam', emoji: animated('meovv_warning') },
      { custom_id: 'meovv_ar:toggle_new_account', emoji: animated('meovv_eyes') }
    ]],
    ['cleanup', [
      { custom_id: 'gc:test_delete_channel' },
      { custom_id: 'gc:test_delete_role' }
    ], [
      { custom_id: 'gc:test_delete_channel', emoji: animated('meovv_x') },
      { custom_id: 'gc:test_delete_role', emoji: animated('meovv_warning') }
    ]],
    ['shop_home', [
      { custom_id: 'xm_topup', emoji: { name: '🧧' } },
      { custom_id: 'xm_balance', emoji: { name: '👛' } }
    ], [
      { custom_id: 'xm_topup', emoji: animated('meovv_money') },
      { custom_id: 'xm_balance', emoji: animated('meovv_chart') }
    ]]
  ];
  for (const [kind, stillButtons, freshButtons] of cases) {
    const still = panelWith('111111111111111111', stillButtons);
    const assessed = assessBotPanelStaleness(still, { botUserId: BOT });
    assert.equal(assessed.kind, kind, kind);
    assert.equal(assessed.stale, true, kind);
    assert.ok(assessed.reasons.includes('still_shop_button'), kind);
    assert.equal(planPanelRefresh([still], { botUserId: BOT }).refresh.length, 1, kind);
    const fresh = panelWith('222222222222222222', freshButtons);
    assert.equal(assessBotPanelStaleness(fresh, { botUserId: BOT }).stale, false, kind);
  }
  // อิโมจิเคลื่อนไหวชื่ออื่นบนปุ่มร้านค้าไม่นับ ต้องตรงตัวตามทะเบียน
  const wrongName = panelWith('333333333333333333', [
    { custom_id: 'cc_open', emoji: animated('meovv_sparkles') },
    { custom_id: 'cc_daily', emoji: animated('meovv_money') },
    { custom_id: 'cc_coins', emoji: animated('meovv_money') }
  ]);
  assert.ok(assessBotPanelStaleness(wrongName, { botUserId: BOT })
    .reasons.includes('still_shop_button'));
  // แผงการ์ดรุ่นที่มีแค่ปุ่มเปิดซองขยับแล้ว ไม่เก่าเพราะปุ่มที่ไม่มี
  const openOnly = panelWith('444444444444444444', [
    { custom_id: 'cc_open', emoji: animated('meovv_sparkles') }
  ]);
  assert.equal(assessBotPanelStaleness(openOnly, { botUserId: BOT }).stale, false);
});

test('วางแผงทับใบ embed เก่า ส่งใบ V2 ใหม่ก่อนแล้วลบใบเก่า ไม่ลองแก้ทับ', async () => {
  const channel = fakePanelChannel({ permissions: allPanelPermissions() });
  const old = {
    id: '111111111111111111',
    author: { id: BOT, bot: true },
    createdTimestamp: NOW - 60000,
    flags: 0,
    embeds: [{ title: 'ร้านยศแบบเก่า' }],
    components: shopPayload.components,
    editCalls: 0,
    deleted: false,
    edit: async () => {
      old.editCalls += 1;
      throw Object.assign(new Error('Invalid Form Body'), { code: 50035 });
    },
    delete: async () => { old.deleted = true; return old; }
  };
  channel.addMessage(old);

  const out = await postPanelOnce({
    channel, botUserId: BOT, markers: SHOP_PANEL_MARKERS, payload: shopPayload
  });
  assert.equal(out.error, '');
  assert.equal(out.posted, true);
  assert.equal(out.replaced, true);
  assert.notEqual(out.messageId, old.id);
  assert.equal(old.editCalls, 0, 'ธง V2 ตั้งตอนแก้ข้อความเดิมไม่ได้ ห้ามลองแก้ใบเก่า');
  assert.equal(old.deleted, true);
  assert.equal(channel.sent.length, 1);
  assert.equal(channel.sent[0].payload.flags & 32768, 32768);
  assert.equal(channel.sent[0].payload.embeds, undefined);
  assert.equal(channel.sent[0].payload.components[0].type, 17);
});

test('แผงต้อนรับไม่มีปุ่มไปห้องยืนยันถือว่าเก่า มีปุ่มลิงก์จริงไม่รีเฟรชซ้ำ', async () => {
  const { assessBotPanelStaleness, hasVerifyRoomLinkButton } = await import('./panelDedupe.js');
  const { panelImageUrl, panelImageCredit } = await import('./freeImages.js');
  const base = {
    ...panelMsg('111111111111111111', NOW, ['meovv_welcome_info']),
    embeds: [{
      title: 'ยินดีต้อนรับ',
      footer: { text: panelImageCredit('welcome') },
      image: { url: panelImageUrl('welcome') },
      thumbnail: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f496/512.gif' }
    }],
    components: [{ type: 1, components: [{
      type: 2,
      custom_id: 'meovv_welcome_info',
      label: 'วิธีเริ่มต้น',
      emoji: { id: '123456789012345678', name: 'meovv_sparkles', animated: true }
    }] }]
  };
  const missing = assessBotPanelStaleness(base, { botUserId: BOT });
  assert.equal(missing.kind, 'welcome');
  assert.deepEqual(missing.reasons, ['missing_verify_link']);
  assert.equal(hasVerifyRoomLinkButton(base), false);

  const fresh = {
    ...base,
    id: '222222222222222222',
    components: [{ type: 1, components: [
      {
        type: 2,
        style: 5,
        label: 'ไปห้องยืนยันตัวตน',
        url: 'https://discord.com/channels/123456789012345678/234567890123456789'
      },
      ...base.components[0].components
    ] }]
  };
  assert.equal(hasVerifyRoomLinkButton(fresh), true);
  assert.equal(assessBotPanelStaleness(fresh, { botUserId: BOT }).stale, false);
});

// อาการจริง: ข้อความออเดอร์จำลองซ้ำเก่าค้างในห้องหน้าร้าน ใบหนึ่งยกเลิก
// แล้วอีกใบยังรอสลิป ตัวกวาดต้องเจอทั้งใบธรรมดาและใบคอมโพเนนต์รุ่นใหม่
// เก็บใบหลักตามฐานข้อมูล และไม่แตะข้อความของสมาชิกเลย
test('กวาดข้อความออเดอร์จำลองซ้ำ: เจอใบคอมโพเนนต์รุ่นใหม่ เก็บใบหลัก ไม่แตะข้อความคน', () => {
  const ref = 'TEST-ABC123';
  const keeper = {
    id: '700000000000000001',
    author: { id: BOT, bot: true },
    createdTimestamp: NOW - 60000,
    content: '',
    components: [{ type: 17, components: [
      { type: 10, content: `🧪 **ออเดอร์จำลอง \`${ref}\`**\n**ยศพิเศษ (จำลอง)** · ฿99\nสถานะ: **🚫 ยกเลิกแล้ว (จำลอง)**` }
    ] }]
  };
  const stale = {
    id: '700000000000000002',
    author: { id: BOT, bot: true },
    createdTimestamp: NOW - 30000,
    content: `🧪 **ออเดอร์จำลอง \`${ref}\`**\n**ยศพิเศษ (จำลอง)** · ฿99\nสถานะ: **⏳ รอส่งสลิปจำลอง**`,
    components: [{ type: 1, components: [
      { type: 2, style: 1, custom_id: `meovv_test_slip:${ref}`, label: 'ส่งสลิปจำลอง' }
    ] }]
  };
  const human = { ...stale, id: '700000000000000003', author: { id: USER, bot: false } };
  assert.equal(isBotTestOrderMessage(keeper, BOT), true);
  assert.equal(isBotTestOrderMessage(human, BOT), false);
  const plan = planTestOrderMessageSweep([stale, human, keeper], {
    botUserId: BOT,
    orders: [{ ref, status: 'cancelled_test', publicMessageId: keeper.id }]
  });
  assert.equal(plan.groups.length, 1);
  assert.equal(plan.groups[0].keeperId, keeper.id);
  assert.deepEqual(plan.groups[0].deleteIds, [stale.id]);
});

// เดิมค้นแค่ห้าสิบข้อความล่าสุด ใบซ้ำเก่าที่อยู่ลึกกว่านั้นไม่เคยเจอ
// ตัวสแกนต้องไล่หน้าต่อจนเจอใบเก่า ไม่หยุดที่หน้าแรก
test('สแกนประวัติห้องไล่หน้าต่อ เจอข้อความเก่าเกินหนึ่งร้อยใบล่าสุด', async () => {
  const all = Array.from({ length: 150 }, (_, index) => ({
    id: String(700000000000000000n + BigInt(150 - index)),
    author: { id: USER, bot: false },
    content: `ข้อความที่ ${index}`
  }));
  const channel = {
    id: '555555555555555555',
    messages: {
      fetch: async ({ limit = 100, before = '' } = {}) => {
        const start = before
          ? all.findIndex(message => message.id === String(before)) + 1 : 0;
        return new Map(all.slice(start, start + limit)
          .map(message => [message.id, message]));
      }
    }
  };
  const scanned = await scanChannelMessages(channel, { maxPages: 5 });
  assert.equal(scanned.length, 150);
  assert.equal(scanned.at(-1).id, all.at(-1).id);
});

// ตั้งค่า/รีเฟรชแผงร้านสำเร็จต้องกวาดข้อความออเดอร์จำลองซ้ำเก่าในห้อง
// หน้าร้านต่อเลย แผงชนิดอื่นไม่เรียกตัวกวาด และกวาดพลาดแผงยังวางสำเร็จ
test('วางแผงร้านสำเร็จเรียกตัวกวาดใบซ้ำเก่า แผงอื่นไม่เรียก', async () => {
  const calls = [];
  setShopPanelSweepHook(async (channel, botId) => {
    calls.push({ channelId: channel.id, botId });
    return { removed: 2 };
  });
  try {
    const shopChannel = fakePanelChannel({ permissions: allPanelPermissions() });
    const posted = await postPanelOnce({
      channel: shopChannel, botUserId: BOT,
      markers: ['meovv_roleshop_pick'], payload: shopPayload
    });
    assert.equal(posted.posted, true);
    assert.equal(posted.testOrderDuplicatesRemoved, 2);
    assert.deepEqual(calls, [{ channelId: shopChannel.id, botId: BOT }]);

    const verifyChannel = fakePanelChannel({ permissions: allPanelPermissions() });
    await postPanelOnce({
      channel: verifyChannel, botUserId: BOT, markers: ['meovv_verify'],
      payload: { content: 'ยืนยันตัวตน', components: [{ type: 1, components: [
        { type: 2, style: 1, custom_id: 'meovv_verify', label: 'ยืนยัน' }
      ] }] }
    });
    assert.equal(calls.length, 1, 'แผงยืนยันตัวตนไม่ต้องกวาดห้องหน้าร้าน');
  } finally {
    setShopPanelSweepHook(null);
  }
});

// อาการเดิม: ภาพหัวแผงเป็น GIF อิโมจิขยายเต็มแถบเบลอเป็นอิโมจิยักษ์
// แผงแบบนั้นต้องถูกตัดสินว่าเก่าและเข้าแผนรีเฟรช ส่วนแผงแบนเนอร์
// เมืองลอยฟ้ากับรูปย่อเล็กขยับถือว่าปัจจุบัน ไม่รีเฟรชซ้ำ
test('แผงภาพหัวอิโมจิยักษ์ต้องรีเฟรช แผงแบนเนอร์เมืองลอยฟ้าไม่ต้อง', async () => {
  const { assessBotPanelStaleness, planPanelRefresh } = await import('./panelDedupe.js');
  const { panelImageUrl } = await import('./freeImages.js');
  const cases = [
    ['control', 'cp:home:123456789012345678:', '1f4c8'],
    ['faq', 'meovv_faq:buy', '2757'],
    ['antiraid', 'meovv_ar:open', '26a0'],
    ['cleanup', 'gc:open', '274c'],
    ['template', 'cp_template:shop', '1f680'],
  ];
  for (const [kind, customId, headerCode] of cases) {
    const thumb = `https://fonts.gstatic.com/s/e/notoemoji/latest/${headerCode}/512.gif`;
    const old = {
      id: '111111111111111111', author: { id: BOT }, flags: 32768,
      createdTimestamp: NOW,
      embeds: [{ image: { url: thumb }, thumbnail: { url: thumb } }],
      components: [{ type: 1, components: [{ type: 2, custom_id: customId, label: 'เปิด' }] }],
    };
    const assessed = assessBotPanelStaleness(old, { botUserId: BOT });
    assert.equal(assessed.kind, kind, kind);
    assert.equal(assessed.stale, true, kind);
    assert.ok(assessed.reasons.includes('giant_emoji_header'), kind);
    assert.equal(planPanelRefresh([old], { botUserId: BOT }).refresh.length, 1, kind);
    const fresh = {
      ...old,
      embeds: [{ image: { url: panelImageUrl(kind) }, thumbnail: { url: thumb } }],
    };
    assert.ok(!assessBotPanelStaleness(fresh, { botUserId: BOT })
      .reasons.includes('giant_emoji_header'), kind);
  }
});

test('ปุ่มอิโมจิเคลื่อนไหวแต่ชื่อฝังอิโมจิธรรมดา ถือว่าเก่าต้องรีเฟรช', async () => {
  const { assessBotPanelStaleness } = await import('./panelDedupe.js');
  const msg = {
    id: '222222222222222222', author: { id: BOT }, flags: 32768,
    createdTimestamp: NOW,
    embeds: [{
      image: { url: 'https://images.pexels.com/photos/4534134/pexels-photo-4534134.jpeg?auto=compress&cs=tinysrgb&w=1200&h=400&fit=crop' },
      thumbnail: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f3b2/512.gif' },
    }],
    components: [{ type: 1, components: [
      { type: 2, custom_id: 'meovv_test_daily', label: '🎁 รับเหรียญจำลองรายวัน',
        emoji: { id: '123456789012345678', name: 'meovv_free', animated: true } },
      { type: 2, custom_id: 'meovv_test_panel', label: 'รีเฟรชสถานะ',
        emoji: { id: '123456789012345679', name: 'meovv_dice', animated: true } },
    ] }],
  };
  const assessed = assessBotPanelStaleness(msg, { botUserId: BOT });
  assert.equal(assessed.kind, 'testmode');
  assert.equal(assessed.stale, true);
  assert.ok(assessed.reasons.includes('duplicate_button_emoji'));
  const clean = structuredClone(msg);
  clean.components[0].components[0].label = 'รับเหรียญจำลองรายวัน';
  assert.ok(!assessBotPanelStaleness(clean, { botUserId: BOT })
    .reasons.includes('duplicate_button_emoji'));
});

// รุ่น 2.58.5: แผงภาพหัวถูกแต่ไม่มีเครดิตภาพหัว เดิมถูกมองว่าปัจจุบัน
// เลยไม่เคยรีเฟรชเติมเครดิต ส่วนแผงค้างภาพแมวกรุงเทพฯ ต้องเก่าเสมอ
test('2.58.5 แผงไม่มีเครดิตภาพหัวหรือค้างภาพกรุงเทพฯ ต้องรีเฟรชเอง', async () => {
  const { assessBotPanelStaleness, planPanelRefresh } = await import('./panelDedupe.js');
  const { panelImageUrl, panelImageCredit } = await import('./freeImages.js');
  const bangkokCat = 'https://images.pexels.com/photos/30728872/pexels-photo-30728872/free-photo-of-street-cat-walking-at-night-in-bangkok.jpeg?auto=compress&cs=tinysrgb&w=1200&h=400&fit=crop';
  const cases = [
    ['welcome', 'meovv_welcome_info', '1f496'],
    ['verify', 'meovv_verify', '1f512'],
    ['ticket', 'meovv_ticket_open', '1f39f'],
    ['cards', 'cc_open', '2728'],
    ['cleanup', 'gc:open', '274c']
  ];
  for (const [kind, customId, code] of cases) {
    const thumb = `https://fonts.gstatic.com/s/e/notoemoji/latest/${code}/512.gif`;
    const sparkles = { id: '123456789012345678', name: 'meovv_sparkles', animated: true };
    const buttons = [{ type: 2, custom_id: customId, label: 'เปิด',
      emoji: kind === 'ticket'
        ? { id: '123456789012345679', name: 'meovv_ticket', animated: true }
        : sparkles }];
    if (kind === 'welcome') {
      buttons.push({ type: 2, style: 5, label: 'ไปห้องยืนยันตัวตน',
        url: 'https://discord.com/channels/123456789012345678/234567890123456789' });
    }
    const base = {
      id: '111111111111111111', author: { id: BOT }, flags: 32768,
      createdTimestamp: NOW,
      components: [{ type: 1, components: buttons }]
    };
    const bangkok = { ...base, embeds: [{ image: { url: bangkokCat }, thumbnail: { url: thumb } }] };
    const bangkokAssessed = assessBotPanelStaleness(bangkok, { botUserId: BOT });
    assert.equal(bangkokAssessed.kind, kind, kind);
    assert.ok(bangkokAssessed.reasons.includes('stale_banner'), `${kind} ${bangkokAssessed.reasons}`);
    assert.equal(planPanelRefresh([bangkok], { botUserId: BOT }).refresh.length, 1, kind);

    const noCredit = { ...base, embeds: [{ image: { url: panelImageUrl(kind) }, thumbnail: { url: thumb } }] };
    const noCreditAssessed = assessBotPanelStaleness(noCredit, { botUserId: BOT });
    assert.ok(noCreditAssessed.reasons.includes('missing_image_credit'),
      `${kind} ${noCreditAssessed.reasons}`);
    assert.equal(noCreditAssessed.currentImageCredit, panelImageCredit(kind), kind);

    const fresh = { ...base, embeds: [{
      image: { url: panelImageUrl(kind) }, thumbnail: { url: thumb },
      footer: { text: panelImageCredit(kind) }
    }] };
    assert.ok(!assessBotPanelStaleness(fresh, { botUserId: BOT })
      .reasons.includes('missing_image_credit'), kind);
  }
});


// อาการจริง 2.58.10: แผงร้านเขียนสินค้า 204 ชิ้นทั้งที่ขายจริง 8 รายการ
// ตัวตรวจเดิมดูแค่รูปกับอิโมจิ แผงเลยถูกมองว่าสดและไม่เคยถูกแก้
test('แผงตัวเลขสินค้าไม่ตรงปัจจุบันต้องรีเฟรช และบังคับรีเฟรชตามชนิดได้', async () => {
  const { assessBotPanelStaleness, planPanelRefresh } = await import('./panelDedupe.js');
  const { panelImageUrl, panelImageCredit } = await import('./freeImages.js');
  const staleCountPanel = {
    ...panelMsg('444444444444444444', NOW, ['xm_topup', 'xm_balance']),
    embeds: [{
      title: 'หน้าร้าน',
      description: 'สินค้า 204 ชิ้น แก้ล่าสุดก่อนเผยแพร่',
      footer: { text: panelImageCredit('shop_home') },
      image: { url: panelImageUrl('shop_home') },
      thumbnail: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f6d2/512.gif' }
    }]
  };
  const assessed = assessBotPanelStaleness(staleCountPanel, {
    botUserId: BOT, productCount: 8
  });
  assert.equal(assessed.kind, 'shop_home');
  assert.equal(assessed.stale, true);
  assert.ok(assessed.reasons.includes('stale_count'));
  assert.match(assessed.reasonsTh.join(' '), /204/);
  assert.match(assessed.reasonsTh.join(' '), /ปัจจุบันมี 8/);
  const plan = planPanelRefresh([staleCountPanel], { botUserId: BOT, productCount: 8 });
  assert.equal(plan.refresh.length, 1);
  const forced = assessBotPanelStaleness(staleCountPanel, {
    botUserId: BOT, productCount: 204, forceKinds: ['shop_home']
  });
  assert.ok(forced.reasons.includes('version_refresh'));
});
