// เทสต์จำลอง Discord สำหรับสายซิงก์: ข้อความออเดอร์ทดสอบในห้องสาธารณะ
// ต้องแก้เดิมทุกขั้น ปุ่มบนแผงสาธารณะต้องไม่แก้ทับแผง และแผงโหมดทดสอบ
// ต้องอัปเดตตัวเลขทันทีหลังส่งฟอร์ม ไม่ค้างเก่าจนกดกลับ
// ข้อมูลลงโฟลเดอร์ชั่วคราว ไม่ต่อ Discord จริง ไม่ใช้ token จริง
// รัน: node --test bot/discord-sync.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-discord-sync-'));
process.env.MEOVV_XM_DATA_DIR = TMP;

const originalLoad = Module._load;
Module._load = function (request, ...rest) {
    if (/(^|\/)config(\.js)?$/.test(request)) {
        return { Color: '#e12d84', Channel_Order_Admin: '' };
    }
    return originalLoad.call(this, request, ...rest);
};

const TestMode = require('./XM_SYSTEM/TestMode');
const DiscordStoreV2 = require('./XM_SYSTEM/DiscordStoreV2');
const RoleShop = require('./XM_SYSTEM/RoleShop');
const { MessageFlags, PermissionFlagsBits } = require('discord.js');

const GUILD = '111111111111111111';
const BUYER = '333333333333333333';
const ADMIN = '444444444444444444';
const CHANNEL_ID = '555555555555555555';
let messageSeq = 0;

// ห้องสาธารณะปลอม เก็บข้อความที่บอทโพสต์และแก้ไว้ตรวจ
function fakeChannel() {
    const messages = new Map();
    const channel = {
        id: CHANNEL_ID,
        guildId: GUILD,
        name: '🛍️・หน้าร้าน',
        sent: [],
        isTextBased: () => true,
        messages: {
            fetch: async id => messages.get(String(id)) || null
        },
        send: async payload => {
            const message = {
                id: String(700000000000000000n + BigInt(++messageSeq)),
                payload,
                edits: [],
                edit: async next => {
                    message.payload = next;
                    message.edits.push(next);
                    return message;
                }
            };
            messages.set(message.id, message);
            channel.sent.push(message);
            return message;
        }
    };
    return channel;
}

function fakeInteraction({ customId = '', userId = BUYER, channel, message = null, fields = {}, modal = false, id = '' }) {
    const calls = { reply: [], update: [], showModal: [] };
    const interaction = {
        id,
        guildId: GUILD,
        channel,
        message,
        customId,
        user: { id: userId, username: userId === ADMIN ? 'admin' : 'buyer', bot: false },
        guild: {
            id: GUILD,
            ownerId: ADMIN,
            members: {
                fetch: async id => ({ user: { id: String(id), username: 'member', bot: false } })
            }
        },
        memberPermissions: {
            has: perm => userId === ADMIN && perm === PermissionFlagsBits.Administrator
        },
        fields: { getTextInputValue: name => fields[name] || '' },
        isChatInputCommand: () => false,
        isButton: () => !modal,
        isModalSubmit: () => modal,
        isUserSelectMenu: () => false,
        isStringSelectMenu: () => false,
        reply: async payload => { calls.reply.push(payload); return payload; },
        update: async payload => { calls.update.push(payload); return payload; },
        showModal: async payload => { calls.showModal.push(payload); return payload; },
        client: { channels: { fetch: async () => channel } }
    };
    return { interaction, calls };
}

const payloadText = payload => JSON.stringify(payload, (key, value) =>
    (value && typeof value.toJSON === 'function' ? value.toJSON() : value));

test('ออเดอร์ทดสอบจากปุ่มแผงสาธารณะ: ไม่ทับแผง ข้อความห้องแก้เดิมทุกขั้นจนอนุมัติ', async () => {
    const libs = await TestMode.loadLibs();
    assert.ok(libs, 'โหลดระบบโหมดทดสอบต้องสำเร็จ');
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const channel = fakeChannel();
    const publicPanel = { id: '800000000000000001', flags: 0 };

    // กดสร้างออเดอร์จากปุ่มบนแผงสาธารณะ
    const created = fakeInteraction({
        customId: 'meovv_test_order', userId: BUYER, channel, message: publicPanel
    });
    await TestMode.Handle(created.interaction);
    assert.equal(created.calls.update.length, 0, 'ห้ามแก้ทับแผงสาธารณะเดิม');
    assert.equal(created.calls.reply.length, 1);
    assert.equal(channel.sent.length, 1, 'ต้องมีข้อความออเดอร์ในห้องหนึ่งใบ');
    const publicMessage = channel.sent[0];
    assert.match(publicMessage.payload.content, /รอส่งสลิปจำลอง/);
    const ref = publicMessage.payload.content.match(/TEST-[A-Z0-9]+/)[0];

    // ส่งสลิปจำลองผ่านฟอร์มที่เปิดจากข้อความสาธารณะ
    const slip = fakeInteraction({
        customId: `meovv_test_slip_modal:${ref}`, userId: BUYER, channel,
        message: publicPanel, modal: true, fields: { note: 'โอนจำลองแล้ว' }
    });
    await TestMode.Handle(slip.interaction);
    assert.equal(channel.sent.length, 1, 'ส่งสลิปแล้วห้ามโพสต์ใบใหม่');
    assert.equal(publicMessage.edits.length, 1);
    assert.match(publicMessage.payload.content, /ส่งสลิปจำลองแล้ว รอแอดมินตัดสิน/);
    assert.ok(!publicMessage.payload.content.includes('โอนจำลองแล้ว'), 'ข้อความสลิปต้องไม่โชว์ห้องสาธารณะ');

    // แอดมินกดอนุมัติจากปุ่มบนข้อความสาธารณะ
    const approve = fakeInteraction({
        customId: `meovv_test_decide:${ref}:approve`, userId: ADMIN, channel,
        message: { id: publicMessage.id, flags: 0 }
    });
    await TestMode.Handle(approve.interaction);
    assert.equal(approve.calls.update.length, 0, 'ห้ามแก้ทับข้อความสาธารณะด้วยแผงส่วนตัว');
    assert.equal(channel.sent.length, 1, 'อนุมัติแล้วห้ามโพสต์ใบใหม่');
    assert.equal(publicMessage.edits.length, 2);
    assert.match(publicMessage.payload.content, /อนุมัติแล้ว \(ทดสอบ ไม่มอบยศ\/ของจริง\)/);
    assert.ok(!publicMessage.payload.content.includes('รอส่งสลิปจำลอง'), 'สถานะเก่าต้องไม่ค้างในห้อง');
    assert.deepEqual(publicMessage.payload.components, [], 'ตัดสินแล้วปุ่มต้องหาย ไม่เหลือปุ่มกดซ้ำ');
});

test('ยกเลิกออเดอร์ทดสอบแก้ข้อความสาธารณะเดิมเป็นสถานะยกเลิก', async () => {
    const libs = await TestMode.loadLibs();
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const channel = fakeChannel();
    const created = fakeInteraction({
        customId: 'meovv_test_order', userId: BUYER, channel,
        message: { id: '800000000000000002', flags: 0 }
    });
    await TestMode.Handle(created.interaction);
    const publicMessage = channel.sent[0];
    const ref = publicMessage.payload.content.match(/TEST-[A-Z0-9]+/)[0];

    const cancel = fakeInteraction({
        customId: `meovv_test_cancel:${ref}`, userId: BUYER, channel,
        message: { id: publicMessage.id, flags: 0 }
    });
    await TestMode.Handle(cancel.interaction);
    assert.equal(channel.sent.length, 1);
    assert.match(publicMessage.payload.content, /ยกเลิกแล้ว \(ทดสอบ\)/);
    assert.deepEqual(publicMessage.payload.components, []);
});

test('เติมเหรียญผ่านฟอร์มแล้วแผงโหมดทดสอบเดิมอัปเดตตัวเลขทันที ไม่ค้างเก่า', async () => {
    const libs = await TestMode.loadLibs();
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const channel = fakeChannel();
    const before = libs.testStore.getTestBalance(GUILD, ADMIN);
    const grant = fakeInteraction({
        customId: `meovv_test_grant_modal:${ADMIN}`, userId: ADMIN, channel,
        message: { id: '800000000000000003', flags: MessageFlags.Ephemeral },
        modal: true, fields: { amount: '250' }
    });
    await TestMode.Handle(grant.interaction);
    assert.equal(grant.calls.reply.length, 0, 'ต้องแก้แผงเดิม ไม่ตอบใบใหม่ทิ้งแผงเก่าไว้');
    assert.equal(grant.calls.update.length, 1);
    const text = payloadText(grant.calls.update[0]);
    assert.ok(text.includes(`เหรียญทดสอบของคุณในเซิร์ฟนี้: **${before + 250}**`),
        'แผงเดิมต้องโชว์ยอดใหม่ทันที');
});

// bot/index.js โหลดแยกไม่ได้ (ล็อกอินตอนโหลด) จึงตรวจสายไฟจากซอร์สตรง ๆ
// กันจุดเรียกสำคัญหลุดหายตอนแก้รอบหน้า ตรรกะล้วนเทสต์ใน lib/discordSync.test.js
test('สายไฟบอท: ห้องแจ้งเตือนตั้งเองทุกทางเข้า แผงร้านบันทึกทุกห้อง ซิงก์ทุกแผง', () => {
    const src = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
    // ห้องแจ้งเตือนแอดมิน: เข้าเซิร์ฟเวอร์ เปิดเครื่อง ตั้งค่า ส่งแผงร้าน ยอดขายแรก
    for (const marker of [
        "ensureAdminAlertChannel(g, { reason: 'join' })",
        "ensureAdminAlertChannel(g, { reason: 'ready' })",
        "ensureAdminAlertChannel(guild, { reason: 'first-sale' })",
        "ensureAdminAlertChannel(guild, { reason: 'shop-panel' })",
        "msg.type === 'ensure_admin_alert_channel'",
        'planAdminAlertChannel'
    ]) assert.ok(src.includes(marker), marker);
    // แผงร้าน: บันทึกเลขห้องทุกครั้งที่ส่ง และรีเฟรชวนทุกห้องในแผน
    for (const marker of [
        'recordRoleShopPanelChannel(guildId, channel.id, result.messageId)',
        'planRoleShopPanelSync',
        'refreshedCount: panels.length',
        'panelChannelIds'
    ]) assert.ok(src.includes(marker), marker);
    // ชื่อซ้ำส่งให้เว็บพร้อมป้ายชื่อ ทั้ง inspect ปกติและตรวจสุขภาพ
    assert.ok((src.match(/labelDuplicateChannels/g) || []).length >= 2);
    assert.ok((src.match(/labelDuplicateRoles/g) || []).length >= 2);
    // เก็บกวาดห้องซ้ำตรวจซ้ำก่อนลบ มีข้อความคนหรืออ่านไม่ครบห้ามลบห้อง
    // เก็บห้องไว้แต่ลบเฉพาะแผงซ้ำของบอท ห้องตั๋วที่เปิดค้างไม่แตะเลย
    assert.ok(src.includes('if (!proven) return keepRoom();'));
    assert.ok(src.includes('if (evidence.hasHumanMessage || !evidence.historyKnown) {'));
    assert.ok(src.includes('removeBotPanelMessages(room, client.user.id'));
    assert.ok(src.includes("if (/^ticket-/i.test(String(room.name || ''))) return false;"));
    // ห้องจากแบบร่างชื่อแต่งต้องถูกนับเป็นห้องระบบเดิม ไม่สร้างห้องซ้อน
    assert.ok(src.includes('nameMatchesKey'));
    assert.ok(src.includes('plan?.panelCleanupIds'));
});

test('กดสร้างออเดอร์ทดสอบซ้ำรัว ๆ ได้ออเดอร์และข้อความสาธารณะใบเดียว', async () => {
    const libs = await TestMode.loadLibs();
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const channel = fakeChannel();
    const panel = { id: '800000000000000010', flags: 0 };
    const first = fakeInteraction({
        customId: 'meovv_test_order', userId: BUYER, channel, message: panel,
        id: '900000000000000001'
    });
    await TestMode.Handle(first.interaction);
    assert.equal(channel.sent.length, 1);
    const ref = channel.sent[0].payload.content.match(/TEST-[A-Z0-9]+/)[0];
    // interaction เดิมส่งซ้ำ และกดปุ่มรัวเป็น interaction ใหม่
    for (const id of ['900000000000000001', '900000000000000002']) {
        const again = fakeInteraction({
            customId: 'meovv_test_order', userId: BUYER, channel, message: panel, id
        });
        await TestMode.Handle(again.interaction);
        assert.equal(channel.sent.length, 1, 'ห้ามโพสต์ออเดอร์ใบที่สอง');
        assert.match(payloadText(again.calls.reply[0]), new RegExp(ref));
        assert.match(payloadText(again.calls.reply[0]), /ไม่สร้างใบซ้ำ/);
    }
    // ยกเลิกใบเดิมแล้วสร้างใหม่ได้
    const cancel = fakeInteraction({
        customId: `meovv_test_cancel:${ref}`, userId: BUYER, channel,
        message: { id: channel.sent[0].id, flags: 0 }
    });
    await TestMode.Handle(cancel.interaction);
    const fresh = fakeInteraction({
        customId: 'meovv_test_order', userId: BUYER, channel, message: panel,
        id: '900000000000000003'
    });
    await TestMode.Handle(fresh.interaction);
    assert.equal(channel.sent.length, 2, 'ยกเลิกแล้วสร้างใบใหม่ได้');
});

test('สายไฟบอท: กันซ้ำ ปักหมุดแผง หมวดหมู่ห้อง บันทึกลบเข้าห้องแจ้งเตือน', () => {
    const src = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
    // interaction เดิมทำครั้งเดียว ตัวที่ตอบแล้วหยุดวง handler
    assert.ok(src.includes('seenInteractionIds.has(interaction.id)'));
    assert.ok(src.includes('if (interaction.replied || interaction.deferred || modalShown) break;'));
    // การ์ดต้อนรับซ้ำทั้งสมาชิกเข้าใหม่และปุ่มทดสอบบนเว็บ
    assert.ok(src.includes('recentWelcomeCards.has(welcomeKey)'));
    assert.ok(src.includes('recentWelcomeTests.get(testKey)'));
    // แผงร้านหลักกับแผงห้องต้อนรับปักหมุด ปักไม่ได้ไม่ทำให้วางแผงพัง
    assert.ok(src.includes('{ ...opts, pin: true }'));
    assert.ok(src.includes('pinPanelMessage(keeper)'));
    assert.ok((src.match(/\{ pin: true \}/g) || []).length >= 2);
    // ห้องระบบอยู่ใต้หมวดหมู่ประจำ ห้องเดิมที่มีหมวดแล้วไม่ถูกย้าย
    assert.ok(src.includes('categoryForRoomKey'));
    assert.ok(src.includes('ensureSetupCategory'));
    assert.ok(src.includes('category && proven && !room.parentId'));
    // ลบห้อง/ยศจากเว็บและสร้างของทดสอบมีบันทึกในห้องแจ้งเตือน
    assert.ok(src.includes('runCleanupDelete(guild, msg.items, actor, { auditHere: true, alertOnly: true })'));
    assert.ok(src.includes('createTestResourceInGuild(guild, kind, actor, { auditHere: true, alertOnly: true })'));
    // สร้างยศ/ห้องทดสอบเรียงคิวและไม่ดึงสมาชิกทั้งเซิร์ฟจนหมดเวลา
    assert.ok(src.includes('testResourceLocks'));
    assert.ok(src.includes('buildCleanupSnapshot(guild, { countMembers: false })'));
    // รายการห้อง/ยศดึงสด พลาดอย่างหนึ่งใช้แคชล่าสุด ไม่ทิ้งทั้งชุด
    assert.ok(src.includes('guild.roles.fetch().catch(() => guild.roles.cache)'));
});

// อาการจริงรุ่น 2.26.0: ปุ่มบนข้อความสาธารณะเดินได้ แต่ปุ่มข้อความเฉพาะตัว
// (ร้านในแชท) บอกทำต่อไม่ได้ และแผงขายยศค้างเขียนว่าเปิดโหมดทดสอบอยู่
// ต้นเหตุคือค่าตั้งค่าเซิร์ฟเวอร์แยกกันสามที่ ต้องเห็นชุดเดียวกันทุกสาย
test('ออเดอร์ทดสอบข้ามสาย: สาธารณะสร้าง เฉพาะตัวส่งสลิป/อนุมัติ/ยกเลิก แผงขายยศตรงสถานะ', async () => {
    const buyer = '666666666666666666';
    const channel = fakeChannel();
    const panel = { id: '800000000000000020', flags: 0 };
    const refreshCalls = [];
    TestMode.setRoleShopPanelRefresher(async (guild, settings) => {
        refreshCalls.push({ guildId: guild.id, testMode: settings.testMode });
    });
    try {
        // แอดมินเปิดโหมดจากแผงทดสอบ แผงขายยศต้องเห็นสถานะเดียวกันทันที
        const on = fakeInteraction({ customId: 'meovv_test_on', userId: ADMIN, channel, message: panel });
        await TestMode.Handle(on.interaction);
        const panelOn = RoleShop.RoleShopPanel(GUILD);
        const panelOnIds = panelOn.components.flatMap(row => row.components.map(b => b.data.custom_id));
        assert.ok(panelOnIds.includes('meovv_test_order'), 'เปิดโหมดแล้วแผงขายยศต้องมีปุ่มออเดอร์ทดสอบ');

        // สร้างออเดอร์จากปุ่มสาธารณะ แล้วส่งสลิปจากข้อความเฉพาะตัว
        const created = fakeInteraction({ customId: 'meovv_test_order', userId: buyer, channel, message: panel });
        await TestMode.Handle(created.interaction);
        const publicMessage = channel.sent[0];
        const ref = publicMessage.payload.content.match(/TEST-[A-Z0-9]+/)[0];
        const slip = fakeInteraction({
            customId: `dsv2:test_slip_submit:${buyer}:${ref}`, userId: buyer, channel,
            message: panel, modal: true, fields: { test_slip_note: 'โอนจำลองแล้ว' }
        });
        await DiscordStoreV2.Handle(slip.interaction);
        const slipText = payloadText(slip.calls.reply[0] || slip.calls.update[0]);
        assert.match(slipText, /รับสลิปจำลองแล้ว/);
        assert.doesNotMatch(slipText, /ไม่พบออเดอร์|ยังไม่ได้เปิดโหมดทดสอบ/);
        assert.match(publicMessage.payload.content, /ส่งสลิปจำลองแล้ว รอแอดมินตัดสิน/);

        // แอดมินคนละบัญชีกับผู้ซื้อกดอนุมัติจากข้อความเฉพาะตัวได้
        const approve = fakeInteraction({
            customId: `dsv2:test_approve:${buyer}:${ref}`, userId: ADMIN, channel, message: panel
        });
        await DiscordStoreV2.Handle(approve.interaction);
        const approveText = payloadText(approve.calls.reply[0] || approve.calls.update[0]);
        assert.match(approveText, /อนุมัติสลิปทดสอบแล้ว/);
        assert.doesNotMatch(approveText, /ไม่พบออเดอร์|ยังไม่ได้เปิดโหมดทดสอบ|ของคนอื่น/);
        assert.match(publicMessage.payload.content, /อนุมัติแล้ว \(ทดสอบ ไม่มอบยศ\/ของจริง\)/);

        // ใบใหม่ยกเลิกจากข้อความเฉพาะตัวโดยแอดมิน ข้อความสาธารณะแก้ตาม
        const created2 = fakeInteraction({ customId: 'meovv_test_order', userId: buyer, channel, message: panel });
        await TestMode.Handle(created2.interaction);
        const public2 = channel.sent[1];
        const ref2 = public2.payload.content.match(/TEST-[A-Z0-9]+/)[0];
        assert.notEqual(ref2, ref);
        const cancel = fakeInteraction({
            customId: `dsv2:test_cancel:${buyer}:${ref2}`, userId: ADMIN, channel, message: panel
        });
        await DiscordStoreV2.Handle(cancel.interaction);
        const cancelText = payloadText(cancel.calls.reply[0] || cancel.calls.update[0]);
        assert.match(cancelText, /ยกเลิกออเดอร์ทดสอบแล้ว/);
        assert.doesNotMatch(cancelText, /ไม่พบออเดอร์|ยังไม่ได้เปิดโหมดทดสอบ|ของคนอื่น/);
        assert.match(public2.payload.content, /ยกเลิกแล้ว \(ทดสอบ\)/);

        // ปิดโหมดแล้วแผงขายยศต้องเลิกเขียนว่าเปิดอยู่ และตัวรีเฟรชถูกเรียก
        const off = fakeInteraction({ customId: 'meovv_test_off', userId: ADMIN, channel, message: panel });
        await TestMode.Handle(off.interaction);
        const panelOff = RoleShop.RoleShopPanel(GUILD);
        const panelOffIds = panelOff.components.flatMap(row => row.components.map(b => b.data.custom_id));
        assert.ok(!panelOffIds.includes('meovv_test_order'), 'ปิดโหมดแล้วแผงขายยศต้องไม่มีปุ่มออเดอร์ทดสอบ');
        assert.doesNotMatch(JSON.stringify(panelOff.embeds[0].data), /อยู่ในโหมดทดสอบ|เปิดโหมดทดสอบอยู่/);
        assert.deepEqual(refreshCalls, [
            { guildId: GUILD, testMode: true },
            { guildId: GUILD, testMode: false }
        ], 'สลับโหมดทุกครั้งต้องรีเฟรชแผงขายยศสาธารณะ');
    } finally {
        TestMode.setRoleShopPanelRefresher(null);
    }
});


// อาการจริงรุ่น 2.27.0: สร้างครั้งเดียวเกิดสองใบ และข้อความเฉพาะตัว
// อนุมัติ/ยกเลิก/ปฏิเสธบอกไม่พบออเดอร์ ทั้งที่สาธารณะเปลี่ยนถูก
test('สร้างข้ามสายสาธารณะ/เฉพาะตัวติดกันได้ใบเดียว ข้อความเฉพาะตัวตรงสาธารณะทุกขั้น', async () => {
    const libs = await TestMode.loadLibs();
    libs.store.saveGuildSettings(GUILD, {
        testMode: true, testModeBy: ADMIN,
        roleShopItems: [{ id: 'vip1', title: 'VIP', roleId: '444444444444444444', price: 59 }]
    });
    const buyer = '777777777777777777';
    const channel = fakeChannel();
    const panel = { id: '800000000000000030', flags: 0 };

    // สร้างจากปุ่มสาธารณะ แล้วกดสร้างจากร้านในแชท (ข้อความเฉพาะตัว) ติดกัน
    const created = fakeInteraction({
        customId: 'meovv_test_order', userId: buyer, channel, message: panel,
        id: '900000000000000101'
    });
    await TestMode.Handle(created.interaction);
    assert.equal(channel.sent.length, 1);
    const publicMessage = channel.sent[0];
    const ref = publicMessage.payload.content.match(/TEST-[A-Z0-9]+/)[0];

    const again = fakeInteraction({
        customId: `dsv2:test_order:${buyer}:`, userId: buyer, channel, message: panel,
        id: '900000000000000102'
    });
    await DiscordStoreV2.Handle(again.interaction);
    const againText = payloadText(again.calls.reply[0] || again.calls.update[0]);
    assert.match(againText, new RegExp(ref), 'กดข้ามสายต้องได้ใบเดิม');
    assert.match(againText, /ไม่สร้างใบซ้ำ/);
    assert.equal(channel.sent.length, 1, 'ห้ามมีข้อความสาธารณะใบที่สอง');

    // ส่งสลิปจากเฉพาะตัว อนุมัติจากสาธารณะ แล้วกดอนุมัติ/ปฏิเสธ/ยกเลิก
    // จากเฉพาะตัวซ้ำ ต้องเห็นสถานะอนุมัติแล้วตรงสาธารณะ ไม่ใช่ไม่พบออเดอร์
    const slip = fakeInteraction({
        customId: `dsv2:test_slip_submit:${buyer}:${ref}`, userId: buyer, channel,
        message: panel, modal: true, fields: { test_slip_note: 'โอนจำลองแล้ว' }
    });
    await DiscordStoreV2.Handle(slip.interaction);
    assert.match(payloadText(slip.calls.reply[0]), /รับสลิปจำลองแล้ว/);
    assert.match(publicMessage.payload.content, /ส่งสลิปจำลองแล้ว รอแอดมินตัดสิน/);

    const approvePublic = fakeInteraction({
        customId: `meovv_test_decide:${ref}:approve`, userId: ADMIN, channel,
        message: { id: publicMessage.id, flags: 0 }
    });
    await TestMode.Handle(approvePublic.interaction);
    assert.match(publicMessage.payload.content, /อนุมัติแล้ว \(ทดสอบ ไม่มอบยศ\/ของจริง\)/);

    for (const action of ['test_approve', 'test_reject', 'test_cancel']) {
        const press = fakeInteraction({
            customId: `dsv2:${action}:${buyer}:${ref}`, userId: ADMIN, channel, message: panel
        });
        await DiscordStoreV2.Handle(press.interaction);
        const text = payloadText(press.calls.reply[0] || press.calls.update[0]);
        assert.doesNotMatch(text, /ไม่พบออเดอร์/, action);
        assert.match(text, /อนุมัติแล้ว \(ทดสอบ ไม่มอบยศ\/ของจริง\)/, action);
    }
    assert.equal(channel.sent.length, 1, 'ทุกขั้นแก้ข้อความสาธารณะเดิมใบเดียว');
});

// ต้นเหตุที่จำลองซ้ำได้: MEOVV_XM_DATA_DIR เป็นเส้นทางสัมพัทธ์แล้วแต่ละ
// โปรเซสตีความตาม cwd ของตัวเอง (บอท fork ด้วย cwd = bot/ ตัวอื่นเริ่ม
// จากรากโปรเจกต์) เลยเปิด cat_cards.db คนละไฟล์ กดครั้งเดียวสองใบ
// และอีกโปรเซสบอกไม่พบออเดอร์ เทสต์นี้รันสองโปรเซสจริงคนละ cwd
test('สองโปรเซสคนละ cwd ค่าเส้นทางสัมพัทธ์ ใช้ฐานออเดอร์ทดสอบไฟล์เดียวกัน', () => {
    const { execFileSync } = require('node:child_process');
    const repoRoot = path.join(__dirname, '..');
    const sharedDir = path.join(TMP, 'shared-data');
    const cwdA = path.join(TMP, 'cwd-a');
    const cwdB = path.join(TMP, 'cwd-b');
    fs.mkdirSync(cwdA, { recursive: true });
    fs.mkdirSync(cwdB, { recursive: true });
    const scriptPath = path.join(TMP, 'two-process.cjs');
    fs.writeFileSync(scriptPath, `
        const TestMode = require(${JSON.stringify(path.join(repoRoot, 'bot', 'XM_SYSTEM', 'TestMode'))});
        (async () => {
            const libs = await TestMode.loadLibs();
            if (!libs) { console.log(JSON.stringify({ error: 'load failed' })); return; }
            const guildId = '${GUILD}', buyerId = '${BUYER}';
            const mode = process.argv[2];
            if (mode === 'create') {
                libs.store.saveGuildSettings(guildId, { testMode: true });
                const out = libs.testStore.createTestOrder({
                    guildId, buyerId, itemTitle: 'ยศ VIP (ทดสอบ)', price: 99,
                    testModeOn: true, idempotencyKey: 'interaction:two-process-1'
                });
                console.log(JSON.stringify({ ok: out.ok, duplicate: out.duplicate, ref: out.order?.ref }));
            } else {
                const settings = libs.store.getGuildSettings(guildId);
                const slip = libs.testStore.submitTestSlip({
                    ref: process.argv[3], buyerId, testModeOn: settings.testMode === true
                });
                const again = libs.testStore.createTestOrder({
                    guildId, buyerId, itemTitle: 'สินค้าทดสอบ', price: 0,
                    testModeOn: settings.testMode === true,
                    idempotencyKey: 'interaction:two-process-1'
                });
                console.log(JSON.stringify({
                    testModeSeen: settings.testMode === true,
                    slipOk: slip.ok, slipReason: slip.reason || '',
                    againDuplicate: again.duplicate, againRef: again.order?.ref
                }));
            }
        })();
    `);
    // ค่าสัมพัทธ์ที่ยึดรากโปรเจกต์แล้วชี้ไปโฟลเดอร์ชั่วคราวของเทสต์
    const env = {
        ...process.env,
        MEOVV_XM_DATA_DIR: path.relative(repoRoot, sharedDir)
    };
    const run = (cwd, args) => JSON.parse(execFileSync(
        process.execPath, [scriptPath, ...args], { cwd, env, encoding: 'utf8' }).trim().split('\n').pop());
    const created = run(cwdA, ['create']);
    assert.equal(created.ok, true);
    assert.equal(created.duplicate, false);
    const other = run(cwdB, ['decide', created.ref]);
    assert.equal(other.testModeSeen, true, 'อีกโปรเซสต้องเห็นค่าตั้งค่าเซิร์ฟเวอร์ชุดเดียวกัน');
    assert.equal(other.slipOk, true, other.slipReason);
    assert.equal(other.againDuplicate, true, 'interaction เดิมข้ามโปรเซสต้องได้ใบเดิม');
    assert.equal(other.againRef, created.ref);
    assert.equal(fs.existsSync(path.join(sharedDir, 'cat_cards.db')), true);
});

// อาการจริงรุ่น 2.27.0: กดส่งแผงยืนยัน/ตั๋ว/เทมเพลต/ร้านใหม่พังข้อความ
// ทำรายการไม่สำเร็จ การ์ดต้อนรับค้างสามใบ แผงยืนยันสองใบ ห้องติดต่อ
// ทีมงานสองห้อง ต้นเหตุรวมคือปุ่มวางแผงวิ่งตั้งค่าทั้งเซิร์ฟ ขั้นเดียวพัง
// พังทั้งงาน ห้องสมาชิก/ทีมงานไม่ได้ให้สิทธิ์บอทตัวเอง แก้แผงเดิมไม่ได้
// หยุดเงียบ และการ์ดซ้ำเก็บเฉพาะใบในห้านาทีแรก
test('สายไฟบอท: วางแผงตรงห้องที่กด แยกความพังทีละขั้น สิทธิ์บอทในห้องระบบ', () => {
    const src = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
    // ปุ่มวางแผงวางเฉพาะแผงนั้น ไม่เรียกตัวตั้งค่าทั้งเซิร์ฟอีก
    const postPanelAt = src.indexOf("key === 'shop.post_panel'");
    const postPanelBlock = src.slice(postPanelAt, postPanelAt + 6000);
    assert.ok(postPanelAt > 0);
    assert.doesNotMatch(postPanelBlock, /await autoSetupGuild\(interaction\.guild\);/);
    assert.match(postPanelBlock, /postOrUpdateRoleShopPanel\(/);
    assert.match(postPanelBlock, /postPanelIfMissing\(targetChannel,/);
    assert.match(postPanelBlock, /findSetupRoom\(interaction\.guild, 'verify'\)/);
    // ตั้งค่าทั้งเซิร์ฟแยกความพังทีละขั้นและรายงานขั้นที่พังเป็นภาษาคน
    assert.match(src, /const panelStep = async/);
    assert.match(src, /setupResultTh\(result,/);
    assert.match(src, /panelStep\('แผงยืนยันตัวตน'/);
    assert.match(src, /panelStep\('แผงเปิดตั๋ว'/);
    assert.match(src, /panelStep\('แผงเลือกแบบเซิร์ฟเวอร์'/);
    // ห้องสมาชิก/ทีมงานให้สิทธิ์บอทตัวเอง และซ่อมห้องระบบเดิมก่อนสแกน
    assert.match(src, /function botRoomOverwrite\(botUserId\)/);
    assert.match(src, /ensureBotCanUseRoom\(c, client\.user\?\.id/);
    assert.match(src, /ensureBotCanUseRoom\(room, client\.user\?\.id/);
    // แก้แผงเดิมไม่ได้ ส่งใบใหม่ก่อนแล้วค่อยลบใบเก่า ไม่หยุดเงียบ
    assert.match(src, /replaced: true/);
    assert.match(src, /normalizePanelEditPayload\(payload\)/);
    // แยกแผงจากรหัสปุ่มจริง ไม่เทียบข้อความย่อยในเนื้อหา
    assert.match(src, /isBotPanelMessage\(message, botUserId, markers\)/);
    assert.doesNotMatch(src, /haystack\.includes\(marker\)/);
    // การ์ดต้อนรับซ้ำเก็บไม่จำกัดอายุทั้งตอนตั้งค่า ทดสอบ และสมาชิกเข้าใหม่
    assert.ok((src.match(/sweepWelcomeCardDuplicates\(/g) || []).length >= 4);
    // ชั้นร้านยศใช้ล็อกแผงตัวเดียวกับชั้นหลัก
    const roleShopSrc = fs.readFileSync(path.join(__dirname, 'XM_SYSTEM', 'RoleShop.js'), 'utf8');
    assert.match(roleShopSrc, /sharedPanelLock\(\)\.run/);
    assert.match(roleShopSrc, /isBotPanelMessage\(m, botUserId, markers\)/);
});

// กดสร้างพร้อมกันสองทางจริง ๆ ไม่ใช่กดทีหลังอีกทางเสร็จแล้ว
test('กดสร้างออเดอร์ทดสอบพร้อมกันสองทาง ได้ใบเดียวและข้อความสาธารณะใบเดียว', async () => {
    const libs = await TestMode.loadLibs();
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const buyer = '888888888888888888';
    const channel = fakeChannel();
    const panel = { id: '800000000000000040', flags: 0 };
    const publicPress = fakeInteraction({
        customId: 'meovv_test_order', userId: buyer, channel, message: panel,
        id: '900000000000000201'
    });
    const shopPress = fakeInteraction({
        customId: `dsv2:test_order:${buyer}:`, userId: buyer, channel, message: panel,
        id: '900000000000000202'
    });
    await Promise.all([
        TestMode.Handle(publicPress.interaction),
        DiscordStoreV2.Handle(shopPress.interaction)
    ]);
    assert.equal(channel.sent.length, 1, 'ข้อความสาธารณะต้องมีใบเดียว');
    const ref = channel.sent[0].payload.content.match(/TEST-[A-Z0-9]+/)[0];
    const publicText = payloadText(publicPress.calls.reply[0] || publicPress.calls.update[0]);
    const shopText = payloadText(shopPress.calls.reply[0] || shopPress.calls.update[0]);
    assert.match(publicText, new RegExp(ref));
    assert.match(shopText, new RegExp(ref), 'สองทางต้องเห็นออเดอร์ใบเดียวกัน');
    assert.equal(libs.testStore.getTestOrder(ref).buyerId, buyer);
});

test('ดึงข้อความเดิมไม่ได้เพราะไม่มีสิทธิ์ ไม่โพสต์แทนและไม่ถอยไปห้องอื่น หายจริงค่อยโพสต์แทน', async () => {
    const libs = await TestMode.loadLibs();
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const buyer = '121212121212121212';
    const created = libs.testStore.createTestOrder({
        guildId: GUILD, buyerId: buyer, itemTitle: 'ยศทดสอบ', price: 10,
        testModeOn: true, idempotencyKey: 'interaction:permission-sync-1'
    });
    const ref = created.order.ref;
    const storedMessageId = '700000000000000901';
    assert.equal(libs.testStore.setTestOrderPublicMessage(
        ref, CHANNEL_ID, storedMessageId).ok, true);

    const deniedChannel = fakeChannel();
    deniedChannel.messages.fetch = async () => {
        throw Object.assign(new Error('Missing Permissions'), { code: 50013 });
    };
    const otherChannel = fakeChannel();
    otherChannel.id = '666666666666666661';
    const denied = await TestMode.syncPublicTestOrderMessage(libs, {
        channel: otherChannel,
        client: {
            user: { id: '999999999999999999' },
            channels: { fetch: async () => deniedChannel }
        }
    }, libs.testStore.getTestOrder(ref), otherChannel);
    assert.equal(denied.ok, false);
    assert.equal(denied.reason, 'permission');
    assert.equal(deniedChannel.sent.length, 0, 'ไม่มีสิทธิ์เห็นใบเดิมห้ามโพสต์แทน');
    assert.equal(otherChannel.sent.length, 0, 'ห้ามถอยไปโพสต์ห้องที่กดแทนห้องประจำออเดอร์');
    assert.equal(libs.testStore.getTestOrder(ref).publicMessageId, storedMessageId);

    // ดึงห้องประจำออเดอร์ไม่ได้เลย ก็ห้ามถอยไปห้องอื่นเช่นกัน
    const noRoom = await TestMode.syncPublicTestOrderMessage(libs, {
        channel: otherChannel,
        client: {
            user: { id: '999999999999999999' },
            channels: {
                fetch: async () => {
                    throw Object.assign(new Error('Missing Access'), { code: 50001 });
                }
            }
        }
    }, libs.testStore.getTestOrder(ref), otherChannel);
    assert.equal(noRoom.ok, false);
    assert.equal(noRoom.reason, 'permission');
    assert.equal(otherChannel.sent.length, 0);

    // ข้อความเดิมหายไปจริง (Unknown Message) ค่อยโพสต์ใบใหม่แทนในห้องเดิม
    const goneChannel = fakeChannel();
    goneChannel.messages.fetch = async () => {
        throw Object.assign(new Error('Unknown Message'), { code: 10008 });
    };
    const recreated = await TestMode.syncPublicTestOrderMessage(libs, {
        channel: otherChannel,
        client: {
            user: { id: '999999999999999999' },
            channels: { fetch: async () => goneChannel }
        }
    }, libs.testStore.getTestOrder(ref), otherChannel);
    assert.equal(recreated.ok, true);
    assert.equal(goneChannel.sent.length, 1);
    assert.equal(otherChannel.sent.length, 0);
    assert.equal(libs.testStore.getTestOrder(ref).publicMessageId, goneChannel.sent[0].id);
    libs.testStore.cancelTestOrder({
        ref, guildId: GUILD, actorId: buyer, testModeOn: true
    });
});

test('โพสต์สาธารณะสำเร็จแต่บันทึกเลขข้อความพลาด ลบใบลอยของบอทเองแล้วใช้ใบที่บันทึกได้', async () => {
    const libs = await TestMode.loadLibs();
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const buyer = '131313131313131313';
    const created = libs.testStore.createTestOrder({
        guildId: GUILD, buyerId: buyer, itemTitle: 'ยศทดสอบ', price: 10,
        testModeOn: true, idempotencyKey: 'interaction:record-fail-1'
    });
    const ref = created.order.ref;
    const botId = '999999999999999999';
    const sentMessages = [];
    let seq = 0;
    const channel = {
        id: CHANNEL_ID,
        guildId: GUILD,
        isTextBased: () => true,
        messages: { fetch: async id => sentMessages.find(m => m.id === String(id)) || null },
        send: async payload => {
            const message = {
                id: String(700000000000001000n + BigInt(++seq)),
                author: { id: botId, bot: true },
                payload,
                deleted: false,
                edit: async next => { message.payload = next; return message; },
                delete: async () => { message.deleted = true; return message; }
            };
            sentMessages.push(message);
            return message;
        }
    };
    const originalFinish = libs.testStore.finishTestOrderPublicMessage;
    let finishCalls = 0;
    libs.testStore.finishTestOrderPublicMessage = (...args) => {
        finishCalls += 1;
        if (finishCalls === 1) return { ok: false, reason: 'บันทึกพลาดจำลอง' };
        return originalFinish(...args);
    };
    try {
        const out = await TestMode.syncPublicTestOrderMessage(libs, {
            channel,
            client: { user: { id: botId }, channels: { fetch: async () => channel } }
        }, created.order, channel);
        assert.equal(out.ok, true);
    } finally {
        libs.testStore.finishTestOrderPublicMessage = originalFinish;
    }
    assert.equal(sentMessages.length, 2, 'รอบแรกบันทึกพลาด รอบหลังโพสต์ใหม่');
    assert.equal(sentMessages[0].deleted, true, 'ใบลอยของบอทเองต้องถูกลบ');
    assert.equal(sentMessages[1].deleted, false);
    assert.equal(libs.testStore.getTestOrder(ref).publicMessageId, sentMessages[1].id);
    libs.testStore.cancelTestOrder({
        ref, guildId: GUILD, actorId: buyer, testModeOn: true
    });
});

test('อีกทางกำลังโพสต์ข้อความสาธารณะอยู่ รอจนใบนั้นลงฐานข้อมูลแล้วแก้ใบเดิม', async () => {
    const libs = await TestMode.loadLibs();
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const buyer = '141414141414141414';
    const created = libs.testStore.createTestOrder({
        guildId: GUILD, buyerId: buyer, itemTitle: 'ยศทดสอบ', price: 10,
        testModeOn: true, idempotencyKey: 'interaction:claim-wait-1'
    });
    const ref = created.order.ref;
    const channel = fakeChannel();
    const publicMessage = await channel.send({ content: 'กำลังโพสต์', components: [] });
    const claimId = `claim:${Date.now()}:waiter1`;
    assert.equal(libs.testStore.claimTestOrderPublicMessage(
        ref, channel.id, claimId).ok, true);
    // เจ้าของเครื่องหมายจองใช้เวลาสองวินาที เดิมทางนี้รอแค่ราววินาทีเดียว
    // แล้วยอมแพ้ ข้อความสาธารณะเลยค้างสถานะเก่า
    setTimeout(() => {
        libs.testStore.finishTestOrderPublicMessage(
            ref, claimId, channel.id, publicMessage.id);
    }, 2000);
    const out = await TestMode.syncPublicTestOrderMessage(libs, {
        channel,
        client: {
            user: { id: '999999999999999999' },
            channels: { fetch: async () => channel }
        }
    }, created.order, channel);
    assert.equal(out.ok, true);
    assert.equal(out.edited, true);
    assert.equal(channel.sent.length, 1, 'ห้ามโพสต์ใบที่สองระหว่างรอ');
    assert.match(publicMessage.payload.content, /รอส่งสลิปจำลอง/);
    libs.testStore.cancelTestOrder({
        ref, guildId: GUILD, actorId: buyer, testModeOn: true
    });
});

test('กดตัดสินและยกเลิกจากเซิร์ฟอื่นไม่ได้ สถานะใบเดิมไม่ขยับ', async () => {
    const libs = await TestMode.loadLibs();
    const otherGuild = '222222222222222222';
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    libs.store.saveGuildSettings(otherGuild, { testMode: true, testModeBy: ADMIN });
    const buyer = '151515151515151515';
    const channel = fakeChannel();
    const panel = { id: '800000000000000050', flags: 0 };
    const created = fakeInteraction({
        customId: 'meovv_test_order', userId: buyer, channel, message: panel,
        id: '900000000000000301'
    });
    await TestMode.Handle(created.interaction);
    const ref = channel.sent[0].payload.content.match(/TEST-[A-Z0-9]+/)[0];
    const slip = fakeInteraction({
        customId: `meovv_test_slip_modal:${ref}`, userId: buyer, channel,
        message: panel, modal: true, fields: { note: 'สลิปจำลอง' }
    });
    await TestMode.Handle(slip.interaction);
    assert.equal(libs.testStore.getTestOrder(ref).status, 'slip_submitted');

    const crossDecide = fakeInteraction({
        customId: `meovv_test_decide:${ref}:approve`, userId: ADMIN, channel, message: panel
    });
    crossDecide.interaction.guildId = otherGuild;
    crossDecide.interaction.guild.id = otherGuild;
    await TestMode.Handle(crossDecide.interaction);
    assert.match(payloadText(crossDecide.calls.reply[0]), /ไม่ได้อยู่ในเซิร์ฟเวอร์นี้/);
    assert.equal(libs.testStore.getTestOrder(ref).status, 'slip_submitted');

    const crossCancel = fakeInteraction({
        customId: `dsv2:test_cancel:${buyer}:${ref}`, userId: ADMIN, channel, message: panel
    });
    crossCancel.interaction.guildId = otherGuild;
    crossCancel.interaction.guild.id = otherGuild;
    await DiscordStoreV2.Handle(crossCancel.interaction);
    assert.match(payloadText(crossCancel.calls.reply[0]), /ไม่ได้อยู่ในเซิร์ฟเวอร์นี้/);
    assert.equal(libs.testStore.getTestOrder(ref).status, 'slip_submitted');
    assert.equal(channel.sent.length, 1);

    libs.testStore.cancelTestOrder({
        ref, guildId: GUILD, actorId: buyer, testModeOn: true
    });
});

test('อนุมัติแข่งยกเลิกพร้อมกัน ข้อความเฉพาะตัวทั้งสองทางและสาธารณะตรงสถานะจริงใบเดียว', async () => {
    const libs = await TestMode.loadLibs();
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const buyer = '161616161616161616';
    const channel = fakeChannel();
    const panel = { id: '800000000000000060', flags: 0 };
    const created = libs.testStore.createTestOrder({
        guildId: GUILD, buyerId: buyer, itemTitle: 'ยศทดสอบ', price: 10,
        testModeOn: true, idempotencyKey: 'interaction:race-decide-cancel-1'
    });
    const ref = created.order.ref;
    await TestMode.syncPublicTestOrderMessage(libs, {
        channel,
        client: {
            user: { id: '999999999999999999' },
            channels: { fetch: async () => channel }
        }
    }, created.order, channel);
    libs.testStore.submitTestSlip({
        ref, guildId: GUILD, buyerId: buyer, slipNote: 'สลิปจำลอง',
        testModeOn: true
    });
    const publicMessage = channel.sent[0];
    const approve = fakeInteraction({
        customId: `meovv_test_decide:${ref}:approve`, userId: ADMIN, channel,
        message: { id: publicMessage.id, flags: 0 }
    });
    const cancel = fakeInteraction({
        customId: `dsv2:test_cancel:${buyer}:${ref}`, userId: buyer, channel, message: panel
    });
    await Promise.all([
        TestMode.Handle(approve.interaction),
        DiscordStoreV2.Handle(cancel.interaction)
    ]);
    const final = libs.testStore.getTestOrder(ref);
    assert.ok(['approved_test', 'cancelled_test'].includes(final.status), final.status);
    const label = final.status === 'approved_test'
        ? /อนุมัติแล้ว \(ทดสอบ ไม่มอบยศ\/ของจริง\)/
        : /ยกเลิกแล้ว \(ทดสอบ\)/;
    assert.match(publicMessage.payload.content, label, 'สาธารณะต้องตรงสถานะจริง');
    assert.match(payloadText(approve.calls.reply[0] || approve.calls.update[0]), label,
        'ข้อความเฉพาะตัวฝั่งอนุมัติต้องตรงสถานะจริง');
    assert.match(payloadText(cancel.calls.reply[0] || cancel.calls.update[0]), label,
        'ข้อความเฉพาะตัวฝั่งยกเลิกต้องตรงสถานะจริง');
    assert.equal(channel.sent.length, 1, 'ข้อความสาธารณะต้องมีใบเดียว');
});

test('โฟลเดอร์สลิปส่วนตัวใช้โฟลเดอร์ข้อมูลที่แก้เส้นทางแล้ว ไม่หยิบค่าดิบจาก env', async () => {
    const libs = await DiscordStoreV2.loadLibs();
    assert.ok(libs?.dataDir, 'ต้องมีโฟลเดอร์ข้อมูลที่แก้เส้นทางแล้ว');
    const beforeXm = process.env.MEOVV_XM_DATA_DIR;
    const beforePrivate = process.env.MEOVV_PRIVATE_SLIPS_DIR;
    try {
        delete process.env.MEOVV_PRIVATE_SLIPS_DIR;
        // ค่าดิบเปลี่ยนเป็นแบบสัมพัทธ์หลังโหลด โฟลเดอร์สลิปต้องยังเป็น
        // โฟลเดอร์เดียวกับที่ระบบใช้จริง ไม่ย้ายตามโฟลเดอร์ทำงาน
        process.env.MEOVV_XM_DATA_DIR = 'relative-data-dir';
        assert.equal(
            DiscordStoreV2.resolvePrivateSlipsDir(libs),
            path.join(libs.dataDir, 'private-slips'));
        process.env.MEOVV_PRIVATE_SLIPS_DIR = 'relative-slips';
        assert.equal(
            DiscordStoreV2.resolvePrivateSlipsDir(libs),
            path.join(__dirname, '..', 'relative-slips'));
    } finally {
        if (beforeXm === undefined) delete process.env.MEOVV_XM_DATA_DIR;
        else process.env.MEOVV_XM_DATA_DIR = beforeXm;
        if (beforePrivate === undefined) delete process.env.MEOVV_PRIVATE_SLIPS_DIR;
        else process.env.MEOVV_PRIVATE_SLIPS_DIR = beforePrivate;
    }
});
