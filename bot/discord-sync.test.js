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
