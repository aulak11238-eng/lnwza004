// เทสต์จำลอง Discord สำหรับสายซิงก์: ข้อความออเดอร์จำลองในห้องสาธารณะ
// ต้องแก้เดิมทุกขั้น ปุ่มบนแผงสาธารณะต้องไม่แก้ทับแผง และแผงโหมดจำลอง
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

test('ออเดอร์จำลองจากปุ่มแผงสาธารณะ: ไม่ทับแผง ข้อความห้องแก้เดิมทุกขั้นจนอนุมัติ', async () => {
    const libs = await TestMode.loadLibs();
    assert.ok(libs, 'โหลดระบบโหมดจำลองต้องสำเร็จ');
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
    assert.match(publicMessage.payload.content, /อนุมัติแล้ว \(จำลอง ไม่มอบยศ\/ของจริง\)/);
    assert.ok(!publicMessage.payload.content.includes('รอส่งสลิปจำลอง'), 'สถานะเก่าต้องไม่ค้างในห้อง');
    assert.deepEqual(publicMessage.payload.components, [], 'ตัดสินแล้วปุ่มต้องหาย ไม่เหลือปุ่มกดซ้ำ');
});

test('ยกเลิกออเดอร์จำลองแก้ข้อความสาธารณะเดิมเป็นสถานะยกเลิก', async () => {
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
    assert.match(publicMessage.payload.content, /ยกเลิกแล้ว \(จำลอง\)/);
    assert.deepEqual(publicMessage.payload.components, []);
});

test('เติมเหรียญผ่านฟอร์มแล้วแผงโหมดจำลองเดิมอัปเดตตัวเลขทันที ไม่ค้างเก่า', async () => {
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
    assert.ok(text.includes(`เหรียญจำลองของคุณในเซิร์ฟนี้: **${before + 250}**`),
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

test('กดสร้างออเดอร์จำลองซ้ำรัว ๆ ได้ออเดอร์และข้อความสาธารณะใบเดียว', async () => {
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
    // การ์ดต้อนรับซ้ำทั้งสมาชิกเข้าใหม่และปุ่มลองส่งบนเว็บ
    assert.ok(src.includes('recentWelcomeCards.has(welcomeKey)'));
    assert.ok(src.includes('recentWelcomeTests.get(testKey)'));
    // แผงร้านหลักกับแผงห้องต้อนรับปักหมุด ปักไม่ได้ไม่ทำให้วางแผงพัง
    assert.ok(src.includes('{ ...opts, pin: true }'));
    // แผงเก่าแบบ embed ถูกแทนด้วยใบ V2 ใหม่ ต้องปักหมุดใบปัจจุบัน
    // หรือใบที่เพิ่งส่ง ไม่ใช่ใบเก่าที่กำลังจะถูกลบ
    assert.ok(src.includes('pinPanelMessage(current)'));
    assert.ok(src.includes('pinPanelMessage(sent)'));
    assert.ok(src.includes('pinPanelMessage(message)'));
    assert.ok((src.match(/\{ pin: true \}/g) || []).length >= 2);
    // ห้องระบบอยู่ใต้หมวดหมู่ประจำ ห้องเดิมที่มีหมวดแล้วไม่ถูกย้าย
    assert.ok(src.includes('categoryForRoomKey'));
    assert.ok(src.includes('ensureSetupCategory'));
    // ห้องระบบที่พิสูจน์ได้ย้ายเข้าหมวดหลักชุดเดียว ห้องใต้หมวดชื่อเดียวกัน
    // คนละใบก็รวมได้ ห้องใต้หมวดที่เจ้าของตั้งเองคนละหน้าที่ไม่แตะ
    assert.ok(src.includes('provenRoom && (!oldParent || oldKey === categoryDef.id)'));
    // ลบห้อง/ยศจากเว็บและสร้างห้อง/ยศใช้งานมีบันทึกในห้องแจ้งเตือน
    assert.ok(src.includes('runCleanupDelete(guild, msg.items, actor, { auditHere: true, alertOnly: true })'));
    assert.ok(src.includes('createTestResourceInGuild(guild, kind, actor, { auditHere: true, alertOnly: true })'));
    // สร้างยศใช้งาน/ห้องใช้งานเรียงคิวและไม่ดึงสมาชิกทั้งเซิร์ฟจนหมดเวลา
    assert.ok(src.includes('testResourceLocks'));
    assert.ok(src.includes('buildCleanupSnapshot(guild, { countMembers: false })'));
    // รายการห้อง/ยศดึงสด พลาดอย่างหนึ่งใช้แคชล่าสุด ไม่ทิ้งทั้งชุด
    assert.ok(src.includes('guild.roles.fetch().catch(() => guild.roles.cache)'));
});

// อาการจริงรุ่น 2.26.0: ปุ่มบนข้อความสาธารณะเดินได้ แต่ปุ่มข้อความเฉพาะตัว
// (ร้านในแชท) บอกทำต่อไม่ได้ และแผงขายยศค้างเขียนว่าเปิดโหมดจำลองอยู่
// ต้นเหตุคือค่าตั้งค่าเซิร์ฟเวอร์แยกกันสามที่ ต้องเห็นชุดเดียวกันทุกสาย
test('ออเดอร์จำลองข้ามสาย: สาธารณะสร้าง เฉพาะตัวส่งสลิป/อนุมัติ/ยกเลิก แผงขายยศตรงสถานะ', async () => {
    const buyer = '666666666666666666';
    const channel = fakeChannel();
    const panel = { id: '800000000000000020', flags: 0 };
    const refreshCalls = [];
    TestMode.setRoleShopPanelRefresher(async (guild, settings) => {
        refreshCalls.push({ guildId: guild.id, testMode: settings.testMode });
    });
    try {
        // แอดมินเปิดโหมดจากแผงจำลอง แผงขายยศต้องเห็นสถานะเดียวกันทันที
        const on = fakeInteraction({ customId: 'meovv_test_on', userId: ADMIN, channel, message: panel });
        await TestMode.Handle(on.interaction);
        const panelOn = RoleShop.RoleShopPanel(GUILD);
        const panelOnIds = panelOn.components.flatMap(row => row.components.map(b => b.data.custom_id));
        assert.ok(panelOnIds.includes('meovv_test_order'), 'เปิดโหมดแล้วแผงขายยศต้องมีปุ่มออเดอร์จำลอง');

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
        assert.doesNotMatch(slipText, /ไม่พบออเดอร์|ยังไม่ได้เปิดโหมดจำลอง/);
        assert.match(publicMessage.payload.content, /ส่งสลิปจำลองแล้ว รอแอดมินตัดสิน/);

        // แอดมินคนละบัญชีกับผู้ซื้อกดอนุมัติจากข้อความเฉพาะตัวได้
        const approve = fakeInteraction({
            customId: `dsv2:test_approve:${buyer}:${ref}`, userId: ADMIN, channel, message: panel
        });
        await DiscordStoreV2.Handle(approve.interaction);
        const approveText = payloadText(approve.calls.reply[0] || approve.calls.update[0]);
        assert.match(approveText, /อนุมัติสลิปจำลองแล้ว/);
        assert.doesNotMatch(approveText, /ไม่พบออเดอร์|ยังไม่ได้เปิดโหมดจำลอง|ของคนอื่น/);
        assert.match(publicMessage.payload.content, /อนุมัติแล้ว \(จำลอง ไม่มอบยศ\/ของจริง\)/);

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
        assert.match(cancelText, /ยกเลิกออเดอร์จำลองแล้ว/);
        assert.doesNotMatch(cancelText, /ไม่พบออเดอร์|ยังไม่ได้เปิดโหมดจำลอง|ของคนอื่น/);
        assert.match(public2.payload.content, /ยกเลิกแล้ว \(จำลอง\)/);

        // ปิดโหมดแล้วแผงขายยศต้องเลิกเขียนว่าเปิดอยู่ และตัวรีเฟรชถูกเรียก
        const off = fakeInteraction({ customId: 'meovv_test_off', userId: ADMIN, channel, message: panel });
        await TestMode.Handle(off.interaction);
        const panelOff = RoleShop.RoleShopPanel(GUILD);
        const panelOffIds = panelOff.components.flatMap(row => row.components.map(b => b.data.custom_id));
        assert.ok(!panelOffIds.includes('meovv_test_order'), 'ปิดโหมดแล้วแผงขายยศต้องไม่มีปุ่มออเดอร์จำลอง');
        assert.doesNotMatch(JSON.stringify(panelOff.embeds[0].data), /อยู่ในโหมดจำลอง|เปิดโหมดจำลองอยู่/);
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
    assert.match(publicMessage.payload.content, /อนุมัติแล้ว \(จำลอง ไม่มอบยศ\/ของจริง\)/);

    for (const action of ['test_approve', 'test_reject', 'test_cancel']) {
        const press = fakeInteraction({
            customId: `dsv2:${action}:${buyer}:${ref}`, userId: ADMIN, channel, message: panel
        });
        await DiscordStoreV2.Handle(press.interaction);
        const text = payloadText(press.calls.reply[0] || press.calls.update[0]);
        assert.doesNotMatch(text, /ไม่พบออเดอร์/, action);
        assert.match(text, /อนุมัติแล้ว \(จำลอง ไม่มอบยศ\/ของจริง\)/, action);
    }
    assert.equal(channel.sent.length, 1, 'ทุกขั้นแก้ข้อความสาธารณะเดิมใบเดียว');
});

// ต้นเหตุที่จำลองซ้ำได้: MEOVV_XM_DATA_DIR เป็นเส้นทางสัมพัทธ์แล้วแต่ละ
// โปรเซสตีความตาม cwd ของตัวเอง (บอท fork ด้วย cwd = bot/ ตัวอื่นเริ่ม
// จากรากโปรเจกต์) เลยเปิด cat_cards.db คนละไฟล์ กดครั้งเดียวสองใบ
// และอีกโปรเซสบอกไม่พบออเดอร์ เทสต์นี้รันสองโปรเซสจริงคนละ cwd
test('สองโปรเซสคนละ cwd ค่าเส้นทางสัมพัทธ์ ใช้ฐานออเดอร์จำลองไฟล์เดียวกัน', () => {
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
                    guildId, buyerId, itemTitle: 'ยศ VIP (จำลอง)', price: 99,
                    testModeOn: true, idempotencyKey: 'interaction:two-process-1'
                });
                console.log(JSON.stringify({ ok: out.ok, duplicate: out.duplicate, ref: out.order?.ref }));
            } else {
                const settings = libs.store.getGuildSettings(guildId);
                const slip = libs.testStore.submitTestSlip({
                    ref: process.argv[3], buyerId, testModeOn: settings.testMode === true
                });
                const again = libs.testStore.createTestOrder({
                    guildId, buyerId, itemTitle: 'สินค้าจำลอง', price: 0,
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
    // การ์ดต้อนรับซ้ำเก็บไม่จำกัดอายุทั้งตอนตั้งค่า ลองส่ง และสมาชิกเข้าใหม่
    assert.ok((src.match(/sweepWelcomeCardDuplicates\(/g) || []).length >= 4);
    // ชั้นร้านยศใช้ล็อกแผงตัวเดียวกับชั้นหลัก
    const roleShopSrc = fs.readFileSync(path.join(__dirname, 'XM_SYSTEM', 'RoleShop.js'), 'utf8');
    assert.match(roleShopSrc, /sharedPanelLock\(\)\.run/);
    assert.match(roleShopSrc, /isBotPanelMessage\(m, botUserId, markers\)/);
});

// กดสร้างพร้อมกันสองทางจริง ๆ ไม่ใช่กดทีหลังอีกทางเสร็จแล้ว
test('กดสร้างออเดอร์จำลองพร้อมกันสองทาง ได้ใบเดียวและข้อความสาธารณะใบเดียว', async () => {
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
        guildId: GUILD, buyerId: buyer, itemTitle: 'ยศจำลอง', price: 10,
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
        guildId: GUILD, buyerId: buyer, itemTitle: 'ยศจำลอง', price: 10,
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
        guildId: GUILD, buyerId: buyer, itemTitle: 'ยศจำลอง', price: 10,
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
        guildId: GUILD, buyerId: buyer, itemTitle: 'ยศจำลอง', price: 10,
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
        ? /อนุมัติแล้ว \(จำลอง ไม่มอบยศ\/ของจริง\)/
        : /ยกเลิกแล้ว \(จำลอง\)/;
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

// อาการจริงรุ่น 2.31.0: กดถัดไป/ตะกร้า/ใส่ตะกร้า/รีวิวในร้านแชทแล้ว
// ข้อความไม่เปลี่ยน ต้นเหตุคือตอบรับ deferUpdate ก่อนแล้วเรียก update()
// ทีหลัง ซึ่ง discord.js จริงปฏิเสธว่าตอบไปแล้ว ตัวจำลองเดิมไม่มี
// deferUpdate เลยจับอาการนี้ไม่ได้ ตัวจำลองชุดนี้เลียนแบบ discord.js จริง:
// ตอบรับแล้ว update/reply ซ้ำต้องพัง แก้ข้อความเดิมใช้ editReply เท่านั้น
function realisticInteraction({ customId = '', userId = BUYER, channel, message = null, fields = {}, modal = false, id = '', editReplyFails = false }) {
    const calls = {
        deferUpdate: 0, deferReply: [], update: [], reply: [],
        editReply: [], followUp: [], showModal: []
    };
    const interaction = {
        id,
        guildId: GUILD,
        channel,
        channelId: CHANNEL_ID,
        message,
        customId,
        deferred: false,
        replied: false,
        user: { id: userId, username: userId === ADMIN ? 'admin' : 'buyer', bot: false },
        guild: {
            id: GUILD,
            ownerId: ADMIN,
            members: {
                fetch: async memberId => ({ user: { id: String(memberId), username: 'member', bot: false } })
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
        deferUpdate: async () => {
            if (interaction.deferred || interaction.replied) throw new Error('InteractionAlreadyReplied');
            interaction.deferred = true;
            calls.deferUpdate += 1;
        },
        deferReply: async payload => {
            if (interaction.deferred || interaction.replied) throw new Error('InteractionAlreadyReplied');
            interaction.deferred = true;
            calls.deferReply.push(payload);
        },
        update: async payload => {
            if (interaction.deferred || interaction.replied) throw new Error('InteractionAlreadyReplied');
            interaction.replied = true;
            calls.update.push(payload);
            return payload;
        },
        reply: async payload => {
            if (interaction.deferred || interaction.replied) throw new Error('InteractionAlreadyReplied');
            interaction.replied = true;
            calls.reply.push(payload);
            return payload;
        },
        editReply: async payload => {
            if (!interaction.deferred && !interaction.replied) throw new Error('InteractionNotReplied');
            if (editReplyFails) throw new Error('Unknown Message');
            interaction.replied = true;
            calls.editReply.push(payload);
            return payload;
        },
        followUp: async payload => {
            if (!interaction.deferred && !interaction.replied) throw new Error('InteractionNotReplied');
            calls.followUp.push(payload);
            return payload;
        },
        showModal: async payload => { calls.showModal.push(payload); return payload; },
        client: {
            channels: { fetch: async () => channel },
            users: { fetch: async memberId => ({ id: String(memberId), username: 'member', bot: false }) }
        }
    };
    return { interaction, calls };
}

test('ร้านแชทกดจริง: ถัดไป ใส่ตะกร้า ตะกร้า รีวิว ตอบรับทันทีแล้วหน้าเปลี่ยนทุกปุ่ม', async () => {
    const libs = await DiscordStoreV2.loadLibs();
    assert.ok(libs, 'โหลดระบบร้านต้องสำเร็จ');
    for (let i = 0; i < 12; i++) {
        libs.store.upsertStockProduct({
            id: `lane2_prod_${i}`, title: `สินค้าสายสอง ${i}`, category: 'digital',
            price: 10 + i, unlimited: true, items: []
        });
    }
    const buyer = '888888888888888888';
    const channel = fakeChannel();
    const ephemeralPanel = { id: '800000000000000090', flags: MessageFlags.Ephemeral };
    const press = async customId => {
        const made = realisticInteraction({ customId, userId: buyer, channel, message: ephemeralPanel });
        await DiscordStoreV2.Handle(made.interaction);
        return made.calls;
    };

    // กดถัดไปจากแผงเก่าสองใบติดกัน ต้องเดินจากหน้าปัจจุบันในที่เก็บจริง
    // ไม่ใช่เลขหน้าที่ฝังอยู่ในข้อความเก่าใบเดิม
    let calls = await press(`dsv2:page:${buyer}:next`);
    assert.equal(calls.deferUpdate, 1, 'ต้องตอบรับทันทีก่อนโหลดข้อมูล');
    assert.match(payloadText(calls.editReply[0]), /หน้า 2\//, 'กดถัดไปแล้วหน้าต้องเปลี่ยน');
    assert.equal(calls.followUp.length, 0, 'ห้ามมีข้อความผิดพลาดตามหลัง');
    calls = await press(`dsv2:page:${buyer}:next`);
    assert.match(payloadText(calls.editReply[0]), /หน้า 3\//, 'กดถัดไปจากแผงเก่าอีกใบต้องเดินต่อจากหน้าปัจจุบัน');
    // ปุ่มเก่าแบบเลขหน้า (แผงรุ่นก่อน) กดแล้วต้องไม่ย้อนไปเลขค้างในข้อความ
    calls = await press(`dsv2:page:${buyer}:1`);
    assert.match(payloadText(calls.editReply[0]), /หน้า 2\//, 'ปุ่มเก่าเลขหน้าต้องตีความเป็นทิศจากหน้าปัจจุบัน');

    // ใส่ตะกร้าจากแผงเก่า กดซ้ำต้องเห็นจำนวนล่าสุดจากตะกร้าจริง
    calls = await press(`dsv2:add:${buyer}:lane2_prod_0`);
    assert.match(payloadText(calls.editReply[0]), /ตะกร้า \(1\)/, 'ใส่ตะกร้าแล้วปุ่มตะกร้าต้องโชว์จำนวนใหม่');
    calls = await press(`dsv2:add:${buyer}:lane2_prod_0`);
    assert.match(payloadText(calls.editReply[0]), /ตะกร้า \(2\)/, 'กดใส่ซ้ำจากแผงเก่าต้องนับต่อจากตะกร้าจริง');

    calls = await press(`dsv2:cart:${buyer}:`);
    assert.match(payloadText(calls.editReply[0]), /ตะกร้าของคุณ/);
    assert.match(payloadText(calls.editReply[0]), /สินค้าสายสอง 0.*× 2/s, 'ตะกร้าต้องโชว์จำนวนล่าสุด');

    calls = await press(`dsv2:reviews:${buyer}:`);
    assert.match(payloadText(calls.editReply[0]), /รีวิวจากผู้ซื้อจริง/, 'กดรีวิวแล้วหน้าต้องเปลี่ยน');
    assert.equal(calls.followUp.length, 0);
});

test('ร้านแชท: แก้ข้อความเดิมไม่ได้ ต้องส่งข้อความส่วนตัวใหม่สถานะล่าสุดพร้อมบอกสั้น ๆ', async () => {
    const buyer = '888888888888888888';
    const channel = fakeChannel();
    const made = realisticInteraction({
        customId: `dsv2:cart:${buyer}:`, userId: buyer, channel,
        message: { id: '800000000000000091', flags: MessageFlags.Ephemeral },
        editReplyFails: true
    });
    await DiscordStoreV2.Handle(made.interaction);
    assert.equal(made.calls.deferUpdate, 1);
    assert.ok(made.calls.followUp.length >= 2, 'ต้องมีข้อความบอกสั้น ๆ และแผงใหม่ตามหลัง');
    assert.match(payloadText(made.calls.followUp[0]), /แผงเดิมแก้ไม่ได้/);
    const panel = payloadText(made.calls.followUp[made.calls.followUp.length - 1]);
    assert.match(panel, /ตะกร้าของคุณ/);
    assert.match(panel, /สินค้าสายสอง 0.*× 2/s, 'แผงใหม่ต้องเป็นสถานะล่าสุดจากตะกร้าจริง');
});

test('ร้านแชท: ปุ่มเก่าบนข้อความส่วนตัวสถานะค้าง อ่านสถานะปัจจุบัน ไม่เปิดฟอร์มค้าง', async () => {
    const libs = await DiscordStoreV2.loadLibs();
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const buyer = '999999999999999998';
    const created = libs.testStore.createTestOrder({
        guildId: GUILD, buyerId: buyer, itemTitle: 'สินค้าจำลองสายสอง',
        price: 59, testModeOn: true, idempotencyKey: 'lane2-stale-panel'
    });
    assert.ok(created.ok, created.reason);
    const ref = created.order.ref;
    libs.testStore.submitTestSlip({ ref, guildId: GUILD, buyerId: buyer, slipNote: 'จำลอง', testModeOn: true });
    const decided = libs.testStore.decideTestOrder({
        ref, guildId: GUILD, approve: true, actorId: ADMIN, testModeOn: true
    });
    assert.ok(decided.ok, decided.reason);

    const channel = fakeChannel();
    // แผงเก่ายังโชว์ปุ่มส่งสลิปจำลอง ทั้งที่ใบอนุมัติไปแล้ว
    const slipPress = realisticInteraction({
        customId: `dsv2:test_slip:${buyer}:${ref}`, userId: buyer, channel,
        message: { id: '800000000000000092', flags: MessageFlags.Ephemeral }
    });
    await DiscordStoreV2.Handle(slipPress.interaction);
    assert.equal(slipPress.calls.showModal.length, 0, 'สถานะปัจจุบันอนุมัติแล้ว ห้ามเปิดฟอร์มส่งสลิปค้าง');
    assert.match(payloadText(slipPress.calls.reply[0]), /อนุมัติแล้ว \(จำลอง ไม่มอบยศ\/ของจริง\)/);

    // กดอนุมัติซ้ำจากแผงเก่า ต้องแก้ข้อความเดิมเป็นสถานะล่าสุด ไม่เงียบ
    const approvePress = realisticInteraction({
        customId: `dsv2:test_approve:${buyer}:${ref}`, userId: ADMIN, channel,
        message: { id: '800000000000000093', flags: MessageFlags.Ephemeral }
    });
    await DiscordStoreV2.Handle(approvePress.interaction);
    assert.equal(approvePress.calls.deferUpdate, 1);
    assert.match(payloadText(approvePress.calls.editReply[0]), /อนุมัติแล้ว \(จำลอง ไม่มอบยศ\/ของจริง\)/);
});

test('ร้านแชท: ส่งฟอร์มแล้วตอบรับทันที แผงตะกร้าใหม่แทนข้อความรอ ไม่ค้างเงียบ', async () => {
    const buyer = '888888888888888887';
    const channel = fakeChannel();
    const made = realisticInteraction({
        customId: `dsv2:coupon_submit:${buyer}:`, userId: buyer, channel, modal: true,
        fields: { coupon_code: 'LANE2TEST' }
    });
    await DiscordStoreV2.Handle(made.interaction);
    assert.equal(made.calls.deferReply.length, 1, 'ส่งฟอร์มต้องตอบรับทันทีก่อนโหลดข้อมูล');
    assert.match(payloadText(made.calls.editReply[0]), /ตะกร้าของคุณ/);
});

test('แผงโหมดจำลองกดจริง: แผงส่วนตัวแก้เดิม แผงสาธารณะตอบส่วนตัว ไม่แก้ทับสาธารณะ', async () => {
    const libs = await TestMode.loadLibs();
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const channel = fakeChannel();

    const panelPress = realisticInteraction({
        customId: 'meovv_test_panel', userId: ADMIN, channel,
        message: { id: '800000000000000094', flags: MessageFlags.Ephemeral }
    });
    await TestMode.Handle(panelPress.interaction);
    assert.equal(panelPress.calls.deferUpdate, 1, 'ปุ่มแผงส่วนตัวต้องตอบรับทันที');
    assert.equal(panelPress.calls.editReply.length, 1, 'ต้องแก้แผงเดิมให้เห็นสถานะล่าสุด');
    assert.equal(panelPress.calls.update.length, 0, 'ตอบรับแล้วห้ามเรียก update ซ้ำ');

    const buyer = '999999999999999997';
    const orderPress = realisticInteraction({
        customId: 'meovv_test_order', userId: buyer, channel,
        message: { id: '800000000000000095', flags: 0 }
    });
    await TestMode.Handle(orderPress.interaction);
    assert.equal(orderPress.calls.deferReply.length, 1, 'ปุ่มสาธารณะต้องตอบรับส่วนตัวทันที');
    assert.equal(orderPress.calls.update.length, 0, 'ห้ามแก้ทับแผงสาธารณะ');
    assert.equal(orderPress.calls.editReply.length, 1, 'ผลลัพธ์ต้องมาทางข้อความส่วนตัว');
    assert.equal(channel.sent.length, 1, 'ข้อความออเดอร์สาธารณะต้องมีใบเดียว');
});

// อาการจริงสี่จุดจากกดจริง: ปุ่มการ์ดสามปุ่มรหัสซ้ำ ตั้งค่าค้างเจ็ดขั้น
// ห้องติดต่อทีมงาน/ห้องทีมงานซ้ำ และปุ่มถามตอบช้าจนหมดเวลา
// bot/index.js โหลดแยกไม่ได้ จึงตรวจสายไฟจากซอร์สตรง ๆ ร่วมกับ
// เทสต์ตรรกะใน lib ที่จำลองพฤติกรรมจริงไว้แล้ว
test('สายไฟบอท: ปุ่มซ้ำถอดเลขท้ายก่อนตัวรับ แผงทุกทางแยกเลขท้ายก่อนส่ง', () => {
    const src = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
    assert.match(src, /stripDuplicateButtonSuffix\(String\(interaction\.customId/);
    assert.match(src, /interaction\.customId = customId/);
    assert.match(src, /uniqueComponentCustomIds\(rawPayload\)/);
    assert.match(src, /uniqueComponentCustomIds\(\{ components \}\)/);
    // ปุ่มลิงก์ใช้ไม่ได้ถูกนับและบอกผู้ส่ง ไม่หายเงียบ
    assert.match(src, /droppedButtonsTh/);
    // ทุกทางตอบกลับแยกเลขท้ายปุ่มซ้ำก่อนส่ง ไม่ว่าแผงมาจากตัวจัดการตัวไหน
    assert.match(src, /ทุกทางตอบกลับแยกเลขท้ายปุ่มซ้ำก่อนส่งจริง/);
});

test('สายไฟบอท: ปุ่มถามตอบตอบรับทันที ไม่รอโหลดไฟล์คำตอบ', () => {
    const src = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
    const faqAt = src.indexOf("if (id.startsWith('meovv_faq:'))");
    const faqBlock = src.slice(faqAt, faqAt + 700);
    assert.ok(faqAt > 0);
    assert.match(faqBlock, /await ackFaqInteraction\(interaction\)/);
    assert.doesNotMatch(faqBlock, /await polishReady/);
    assert.match(faqBlock, /faqAnswerPayload\(interaction\.guildId, key\)/);
    assert.match(src, /FAQ_FALLBACK_ITEMS/);
    // เมนูถามตอบจากแผงหลักและปุ่มโควตา ตอบรับก่อนงานช้าเช่นกัน
    const supportFaqAt = src.indexOf("key === 'support.faq'");
    assert.match(src.slice(supportFaqAt, supportFaqAt + 400), /deferReply/);
    const quotaAt = src.indexOf("key === 'ai.quota'");
    const quotaBlock = src.slice(quotaAt, quotaAt + 700);
    assert.ok(quotaBlock.indexOf('defer') < quotaBlock.indexOf('callHostRpc'),
        'ต้องตอบรับก่อนถามโฮสต์เรื่องโควตา');
});

test('สายไฟบอท: ซ่อมสิทธิ์ห้องระบบไม่กลืนผล ขั้นติดสิทธิ์บอกห้องและทางแก้', () => {
    const src = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
    assert.match(src, /recordSetupRepairError\(room, blockedTh\)/);
    assert.match(src, /takeSetupRepairErrors\(guild\.id\)/);
    assert.match(src, /setupBlocked\[stepId\]/);
    assert.match(src, /Manage Channels/);
    // ห้องสาธารณะที่ถูกปิดสิทธิ์ไว้ก็ซ่อม ไม่ข้ามเพราะชื่อแบบห้อง
    assert.doesNotMatch(src, /if \(preProven && visibility !== 'public'\)/);
    assert.doesNotMatch(src, /if \(categoryDef\.visibility !== 'public'\) \{\s*await ensureBotCanUseRoom\(category/);
});

test('สายไฟบอท: ห้องซ้ำบอกห้องหลักที่เก็บไว้ ตั๋วส่วนตัวไม่เข้าแผนเก็บกวาด', () => {
    const src = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
    assert.match(src, /recordSetupDuplicateReport\(guild\.id, key, duplicateReport\)/);
    assert.match(src, /ห้องหลักที่เก็บไว้คือ/);
    assert.match(src, /takeSetupDuplicateReports\(guild\.id\)/);
    assert.match(src, /botCanSee: botCanSeeRoom\(c, client\.user\?\.\id/);
    // ห้องชื่อแต่งที่ซ้ำก็ถูกบอก ไม่ใช่เฉพาะชื่อมาตรฐานเป๊ะ
    assert.match(src, /setupRoomKeyFromDecoratedName\(channel\.name\)/);
});

// อาการจริง: ตั้งค่าค้างขั้นสิทธิ์ และห้องทีมงาน/ติดต่อทีมงานซ้ำสองห้อง
test('สายไฟบอท: วินิจฉัยสิทธิ์แยกสาเหตุ มีปุ่มเติมสิทธิ์ ไม่ขอผู้ดูแลสูงสุด', () => {
    const src = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
    // อ่านตัวบอทสดก่อนตัดสินสิทธิ์ ไม่ใช้แคชเก่าหลังเจ้าของเพิ่งเติมสิทธิ์
    assert.match(src, /guild\.members\.fetchMe\(\{ force: true \}\)/);
    assert.match(src, /diagnoseSetupPermissions/);
    assert.match(src, /setupFixComponents\(result, interaction\.guildId\)/);
    assert.match(src, /เติมสิทธิ์ให้บอท/);
    assert.match(src, /disable_guild_select=true/);
    // ลิงก์เชิญใช้ชุดสิทธิ์ขั้นต่ำเดิม ไม่ใช่ Administrator (permissions=8)
    assert.doesNotMatch(src, /oauth2\/authorize[^'"`]*permissions=8(?!\d)/);
    // แก้สิทธิ์รายห้องใช้ Manage Roles บอกเฉพาะตัวที่ขาดจริง
    assert.match(src, /guildState\.has\.ManageRoles/);
});

test('สายไฟบอท: แบบร่างผูกห้องระบบทุกชนิดรวมห้องทีมงาน ใช้ห้องเดิมก่อนสร้าง', () => {
    const src = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
    assert.match(src, /\['welcome', 'verify', 'shop', 'ticket', 'cards', 'staff', 'alerts', 'general'\]/);
    assert.match(src, /setupRoomKeyFromDecoratedName\(ch\.name \|\| ''\)/);
    assert.match(src, /sameSystemRoom/);
    // หลักฐานสิทธิ์แยกของบอทใช้พิสูจน์และซ่อมห้องชื่อแต่งที่ไม่มีแผง
    assert.match(src, /roomHasBotOverwrite\(c, client\.user\?\.\id \|\| ''\)/);
    assert.match(src, /hasBotOverwrite: evidence\.hasBotOverwrite/);
    // สร้างห้องไม่ล้มทั้งห้องเพราะสิทธิ์รายห้อง ลองใหม่แบบเหลือจำเป็น
    assert.match(src, /createSetupChannel\(guild, \{/);
});

// อาการจริง 2.40.0: มีสิทธิ์จัดการอิโมจิแต่ไม่มีสร้าง ช่องว่าง 0/50
// ก็อัปโหลดไม่ได้ และแผงเก่าในห้องซ้ำไม่รีเฟรชเพราะติดสิทธิ์รายห้อง
test('สายไฟบอท: อิโมจิต้องมีสิทธิ์สร้าง ไฟล์ตั๋วไม่เกินเพดาน ซ่อมห้องก่อนรีเฟรชแผง', () => {
    const src = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
    assert.match(src, /CreateGuildExpressions/);
    assert.match(src, /PermissionFlagsBits\.CreateGuildExpressions/);
    assert.match(src, /9897014324242/);
    // อัปโหลดอิโมจิตั๋ว GIF ต้นฉบับใหญ่เกิน 256 KiB ใช้ WebP เคลื่อนไหวแทน
    // ส่วนภาพหัวแผงตั๋วใช้ GIF ต้นฉบับตรง ๆ เพดานอิโมจิไม่เกี่ยวกับภาพหัว
    assert.match(src, /1f39f\/512\.webp/);
    assert.match(src, /ticket: 'https:\/\/fonts\.gstatic\.com\/s\/e\/notoemoji\/latest\/1f39f\/512\.gif'/);
    assert.match(src, /if \(!created\.animated\)/);
    assert.match(src, /ช่องอิโมจิเคลื่อนไหวยังว่าง/);
    // ห้องระบบและห้องซ้ำซ่อมสิทธิ์รายห้องก่อนอ่านประวัติและแก้แผง
    assert.match(src, /provenSystemRoom\(room\)\) await repairRoomAccess\(room\)/);
    assert.match(src, /const repair = await repairRoomAccess\(room\);/);
    assert.match(src, /room\.permissionsFor\(room\.guild\?\.members\?\.me \|\| botUserId\)/);
    // คู่มือใช้ภาพหัวหลอดไฟเคลื่อนไหวและรูปย่อแมวเคลื่อนไหว Google Noto
    assert.match(src, /bannerUrl: ANIMATED_HEADER_URLS\.guide,\s*thumbnailUrl: panelThumbnailUrl\(\)/);
});

// อาการจริง 2.49.0: ข้อความออเดอร์จำลองเก่าซ้ำในห้องหน้าร้าน ใบหนึ่ง
// ยกเลิกแล้วอีกใบยังค้างรอส่งสลิป เปิดแผงโหมดจำลองต้องกวาดใบซ้ำของ
// บอทเองทิ้ง แก้ใบหลักให้ตรงสถานะจริง และไม่แตะข้อความของสมาชิก
test('เปิดแผงโหมดจำลองกวาดข้อความออเดอร์จำลองซ้ำเก่า เหลือใบหลักใบเดียว', async () => {
    const libs = await TestMode.loadLibs();
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const BOT = '999999999999999999';
    const buyer = '161616161616161616';
    const created = libs.testStore.createTestOrder({
        guildId: GUILD, buyerId: buyer, itemTitle: 'ยศจำลอง', price: 10,
        testModeOn: true, idempotencyKey: 'interaction:sweep-panel-1'
    });
    const ref = created.order.ref;
    libs.testStore.cancelTestOrder({
        ref, guildId: GUILD, actorId: buyer, testModeOn: true
    });
    const cancelled = libs.testStore.getTestOrder(ref);

    const messages = new Map();
    const addMessage = ({ id, authorId, content, components = [], at }) => {
        const message = {
            id, author: { id: authorId, bot: authorId === BOT },
            content, components, createdTimestamp: at, deleted: false, edits: [],
            edit: async payload => {
                message.content = payload.content;
                message.components = payload.components;
                message.edits.push(payload);
                return message;
            },
            delete: async () => { message.deleted = true; messages.delete(id); return message; }
        };
        messages.set(id, message);
        return message;
    };
    const keeper = addMessage({
        id: '700000000000000101', authorId: BOT, at: 1000,
        content: libs.discordSync.buildPublicTestOrderText(cancelled)
    });
    // ใบซ้ำเก่าอยู่ลึกเกินห้าสิบข้อความล่าสุด ตัวค้นเดิมไม่เคยเจอใบนี้
    const stale = addMessage({
        id: '700000000000000102', authorId: BOT, at: 2000,
        content: libs.discordSync.buildPublicTestOrderText(
            { ...cancelled, status: 'awaiting_slip' }),
        components: [{ type: 1, components: [
            { type: 2, style: 1, custom_id: `meovv_test_slip:${ref}`, label: 'ส่งสลิปจำลอง' }
        ] }]
    });
    const human = addMessage({
        id: '700000000000000103', authorId: buyer, at: 3000,
        content: `ใบ ${ref} ยกเลิกแล้วใช่ไหมครับ`
    });
    for (let index = 0; index < 120; index += 1) {
        addMessage({
            id: String(700000000000001000n + BigInt(index)),
            authorId: buyer, at: 4000 + index, content: `คุยกัน ${index}`
        });
    }
    assert.equal(libs.testStore.setTestOrderPublicMessage(
        ref, CHANNEL_ID, keeper.id).ok, true);

    const ordered = () => [...messages.values()]
        .sort((a, b) => b.createdTimestamp - a.createdTimestamp);
    const channel = {
        id: CHANNEL_ID, guildId: GUILD, name: '🛍️・หน้าร้าน',
        client: { user: { id: BOT } },
        isTextBased: () => true,
        messages: {
            fetch: async arg => {
                if (typeof arg === 'string') return messages.get(arg) || null;
                const list = ordered();
                const start = arg?.before
                    ? list.findIndex(message => message.id === String(arg.before)) + 1 : 0;
                return new Map(list.slice(start, start + (arg?.limit || 100))
                    .map(message => [message.id, message]));
            }
        },
        send: async () => { throw new Error('เปิดแผงห้ามโพสต์ข้อความออเดอร์ใบใหม่'); }
    };
    const press = fakeInteraction({
        customId: 'meovv_test_panel', userId: ADMIN, channel,
        message: { id: '800000000000000101', flags: MessageFlags.Ephemeral }
    });
    press.interaction.client = {
        user: { id: BOT }, channels: { fetch: async () => channel }
    };
    await TestMode.Handle(press.interaction);
    // แผงโชว์ก่อน กวาดใบซ้ำทำเบื้องหลัง รอผลกวาดสั้น ๆ ก่อนตรวจ
    for (let i = 0; i < 50 && !stale.deleted; i += 1) {
        await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(stale.deleted, true, 'ใบรอสลิปซ้ำเก่าต้องถูกลบตอนเปิดแผง');
    assert.equal(keeper.deleted, false, 'ใบหลักที่ยกเลิกแล้วต้องอยู่ต่อ');
    assert.match(keeper.content, /ยกเลิกแล้ว \(จำลอง\)/);
    assert.equal(human.deleted, false, 'ข้อความของสมาชิกห้ามแตะเด็ดขาด');
    assert.equal(libs.testStore.getTestOrder(ref).publicMessageId, keeper.id);
});

// ยกเลิกออเดอร์ที่มีใบซ้ำค้างอยู่ ต้องแก้ใบหลักเป็นยกเลิกและลบใบรอสลิป
// ในรอบเดียวกัน ไม่เหลือสองสถานะในห้องหน้าร้าน
test('ยกเลิกออเดอร์จำลองกวาดใบซ้ำรอสลิปทิ้งในรอบเดียวกัน', async () => {
    const libs = await TestMode.loadLibs();
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const BOT = '999999999999999999';
    const buyer = '171717171717171717';
    const created = libs.testStore.createTestOrder({
        guildId: GUILD, buyerId: buyer, itemTitle: 'ยศจำลอง', price: 10,
        testModeOn: true, idempotencyKey: 'interaction:sweep-cancel-1'
    });
    const ref = created.order.ref;
    const messages = new Map();
    const addMessage = (id, at) => {
        const message = {
            id, author: { id: BOT, bot: true }, createdTimestamp: at,
            content: libs.discordSync.buildPublicTestOrderText(created.order),
            components: [{ type: 1, components: [
                { type: 2, style: 1, custom_id: `meovv_test_slip:${ref}`, label: 'ส่งสลิปจำลอง' },
                { type: 2, style: 2, custom_id: `meovv_test_cancel:${ref}`, label: 'ยกเลิกออเดอร์จำลอง' }
            ] }],
            deleted: false,
            edit: async payload => {
                message.content = payload.content;
                message.components = payload.components;
                return message;
            },
            delete: async () => { message.deleted = true; messages.delete(id); return message; }
        };
        messages.set(id, message);
        return message;
    };
    const keeper = addMessage('700000000000000201', 1000);
    const stale = addMessage('700000000000000202', 2000);
    assert.equal(libs.testStore.setTestOrderPublicMessage(
        ref, CHANNEL_ID, keeper.id).ok, true);
    const channel = {
        id: CHANNEL_ID, guildId: GUILD, name: '🛍️・หน้าร้าน',
        client: { user: { id: BOT } },
        isTextBased: () => true, sent: [],
        messages: {
            fetch: async arg => {
                if (typeof arg === 'string') return messages.get(arg) || null;
                return new Map([...messages.values()].map(message => [message.id, message]));
            }
        },
        send: async payload => { channel.sent.push(payload); throw new Error('ห้ามโพสต์ใบใหม่'); }
    };
    const cancel = fakeInteraction({
        customId: `meovv_test_cancel:${ref}`, userId: buyer, channel,
        message: { id: keeper.id, flags: 0 }
    });
    cancel.interaction.client = {
        user: { id: BOT }, channels: { fetch: async () => channel }
    };
    await TestMode.Handle(cancel.interaction);
    assert.match(keeper.content, /ยกเลิกแล้ว \(จำลอง\)/);
    assert.deepEqual(keeper.components, [], 'ยกเลิกแล้วปุ่มบนใบหลักต้องหาย');
    assert.equal(stale.deleted, true, 'ใบรอสลิปซ้ำต้องหายในรอบยกเลิกเดียวกัน');
    assert.equal(channel.sent.length, 0, 'ห้ามโพสต์ข้อความสาธารณะใบใหม่');
});

// อาการจริง: แผงจำลองนับยศ 0 ไม่ตรงเว็บกับแผงขายยศ เพราะอ่าน store
// ของตัวเอง บอทหลักฉีดตัวอ่านค่าจากโฮสต์เข้ามา แผงและจุดสร้างออเดอร์
// จำลอง/ซื้อยศจำลองต้องใช้ค่าชุดนั้น โหลดไม่ทันใช้ store เดิมเป็นสำรอง
test('ตัวอ่านค่าจากโฮสต์: แผงนับยศตรงเว็บ สร้างออเดอร์และซื้อยศใช้รายการจากโฮสต์', async () => {
    const libs = await TestMode.loadLibs();
    libs.store.saveGuildSettings(GUILD, { testMode: true, testModeBy: ADMIN });
    const storeItemCount = (libs.store.getGuildSettings(GUILD).roleShopItems || []).length;
    assert.notEqual(storeItemCount, 3, 'จำนวนใน store เดิมต้องต่างจากโฮสต์ เทสต์ถึงจะพิสูจน์ได้');
    const hostItems = [
        { title: 'ยศจากเว็บ', roleId: '222222222222222222', price: 59 },
        { title: 'ยศที่สอง', roleId: '222222222222222223', price: 99 },
        { title: 'ยศที่สาม', roleId: '222222222222222224', price: 129 }
    ];
    let providerCalls = 0;
    TestMode.setGuildSettingsProvider(async guildId => {
        providerCalls += 1;
        assert.equal(guildId, GUILD);
        return {
            testMode: true, testModeBy: ADMIN,
            roleShopItems: hostItems, walletPhone: '0800000001'
        };
    });
    try {
        const channel = fakeChannel();
        const panel = fakeInteraction({
            customId: 'meovv_test_panel', userId: ADMIN, channel,
            message: { id: '800000000000000201', flags: MessageFlags.Ephemeral }
        });
        await TestMode.Handle(panel.interaction);
        const panelText = payloadText(panel.calls.update[0] || panel.calls.reply[0]);
        assert.match(panelText, /รายการยศที่ขาย: \*\*3 รายการ\*\*/,
            'แผงจำลองต้องนับยศจากโฮสต์ ไม่ใช่ศูนย์จาก store ตัวเอง');
        assert.match(panelText, /เบอร์รับเงินร้านยศ: \*\*🟢 ตั้งแล้ว\*\*/);
        assert.ok(providerCalls >= 1);

        // สร้างออเดอร์จำลองหยิบรายการแรกจากโฮสต์ ไม่ใช่สินค้าจำลองทั่วไป
        const buyer = '181818181818181818';
        const orderChannel = fakeChannel();
        const created = fakeInteraction({
            customId: 'meovv_test_order', userId: buyer, channel: orderChannel,
            message: { id: '800000000000000202', flags: 0 },
            id: '900000000000000401'
        });
        await TestMode.Handle(created.interaction);
        assert.equal(orderChannel.sent.length, 1);
        assert.match(orderChannel.sent[0].payload.content, /ยศจากเว็บ \(จำลอง\)/);
        assert.match(orderChannel.sent[0].payload.content, /฿59/);
        const ref = orderChannel.sent[0].payload.content.match(/TEST-[A-Z0-9]+/)[0];
        libs.testStore.cancelTestOrder({
            ref, guildId: GUILD, actorId: buyer, testModeOn: true
        });

        // ซื้อยศจำลองใช้รายการและราคาจากโฮสต์เหมือนกัน
        const buy = fakeInteraction({
            customId: 'meovv_test_role_buy', userId: buyer, channel: orderChannel,
            message: { id: '800000000000000203', flags: MessageFlags.Ephemeral },
            id: '900000000000000402'
        });
        await TestMode.Handle(buy.interaction);
        const buyText = payloadText(buy.calls.update[0] || buy.calls.reply[0]);
        assert.match(buyText, /ยศจากเว็บ \(จำลอง\)/);
        assert.match(buyText, /หักเครดิตจำลอง \*\*59\*\*/);
    } finally {
        TestMode.setGuildSettingsProvider(null);
    }

    // โฮสต์โหลดพังหรือช้าเกินไป ใช้ store เดิมเป็นสำรอง แผงยังเปิดได้
    TestMode.setGuildSettingsProvider(async () => { throw new Error('โฮสต์ล่มจำลอง'); });
    try {
        const channel = fakeChannel();
        const panel = fakeInteraction({
            customId: 'meovv_test_panel', userId: ADMIN, channel,
            message: { id: '800000000000000204', flags: MessageFlags.Ephemeral }
        });
        await TestMode.Handle(panel.interaction);
        const panelText = payloadText(panel.calls.update[0] || panel.calls.reply[0]);
        assert.ok(panelText.includes(`รายการยศที่ขาย: **${storeItemCount} รายการ**`),
            'โหลดจากโฮสต์พังต้องถอยไป store เดิม ไม่ใช่แผงพัง');
    } finally {
        TestMode.setGuildSettingsProvider(null);
    }
});

// อาการจริงรุ่น 2.50.0: ออเดอร์จำลองมีเฉพาะข้อความหน้าร้าน
// ห้องแจ้งเตือนกับ DM ไม่มีเลย ตอนนี้สร้าง ส่งสลิป อนุมัติ ต้องครบ
// สามที่ ห้องแจ้งเตือนใบเดียวแก้เดิม DM ครั้งเดียวต่อสถานะ ไม่ซ้ำ
test('ออเดอร์จำลองแจ้งครบหน้าร้าน ห้องแจ้งเตือน และ DM ไม่โพสต์ซ้ำไม่ทักซ้ำ', async () => {
    const libs = await TestMode.loadLibs();
    const ALERT_ID = '666666666666666666';
    const BOT_ID = '777777777777777777';
    const buyer = '121212121212121212';
    libs.store.saveGuildSettings(GUILD, {
        testMode: true, testModeBy: ADMIN, paymentLogChannelId: ALERT_ID
    });
    try {
        const shopChannel = fakeChannel();
        const alertMessages = new Map();
        const alertChannel = {
            id: ALERT_ID,
            guildId: GUILD,
            name: '🔔・แจ้งเตือนระบบ',
            sent: [],
            isTextBased: () => true,
            messages: {
                fetch: async arg => (arg && typeof arg === 'object'
                    ? new Map(alertMessages)
                    : alertMessages.get(String(arg)) || null)
            },
            send: async payload => {
                const message = {
                    id: String(710000000000000000n + BigInt(alertChannel.sent.length + 1)),
                    author: { id: BOT_ID },
                    content: payload.content || '',
                    components: payload.components || [],
                    payload,
                    edits: [],
                    edit: async next => {
                        message.payload = next;
                        message.content = next.content || '';
                        message.components = next.components || [];
                        message.edits.push(next);
                        return message;
                    }
                };
                alertMessages.set(message.id, message);
                alertChannel.sent.push(message);
                return message;
            }
        };
        const dmMessages = new Map();
        const dmChannel = {
            id: '121212121212121213',
            sent: [],
            isTextBased: () => true,
            messages: {
                fetch: async arg => (arg && typeof arg === 'object'
                    ? new Map(dmMessages)
                    : dmMessages.get(String(arg)) || null)
            },
            send: async payload => {
                const message = {
                    id: String(720000000000000000n + BigInt(dmChannel.sent.length + 1)),
                    author: { id: BOT_ID },
                    content: payload.content || '',
                    payload
                };
                dmMessages.set(message.id, message);
                dmChannel.sent.push(message);
                return message;
            }
        };
        const buyerUser = {
            id: buyer, username: 'buyer', bot: false,
            createDM: async () => dmChannel,
            send: async payload => dmChannel.send(payload)
        };
        const client = {
            user: { id: BOT_ID },
            channels: {
                fetch: async id => (String(id) === ALERT_ID ? alertChannel : shopChannel)
            },
            users: { fetch: async () => buyerUser }
        };
        const press = async ({ customId, userId = buyer, modal = false, fields = {}, id = '' }) => {
            const made = realisticInteraction({
                customId, userId, channel: shopChannel,
                message: { id: '800000000000000301', flags: 0 },
                modal, fields, id
            });
            made.interaction.client = client;
            await TestMode.Handle(made.interaction);
            return made;
        };

        // สร้างออเดอร์จำลองจากปุ่มหน้าร้าน
        await press({ customId: 'meovv_test_order', id: '900000000000000501' });
        assert.equal(shopChannel.sent.length, 1, 'หน้าร้านต้องมีใบออเดอร์');
        const ref = shopChannel.sent[0].payload.content.match(/TEST-[A-Z0-9]+/)[0];
        assert.equal(alertChannel.sent.length, 1, 'ห้องแจ้งเตือนต้องได้ใบเดียวกัน');
        assert.match(alertChannel.sent[0].payload.content, new RegExp(ref));
        assert.match(alertChannel.sent[0].payload.content, /รอส่งสลิปจำลอง/);
        assert.equal(dmChannel.sent.length, 1, 'ผู้ซื้อต้องได้ DM ตอนสร้าง');
        assert.match(dmChannel.sent[0].payload.content, /รอส่งสลิปจำลอง/);

        // ซิงก์สถานะเดิมซ้ำ ไม่โพสต์ซ้ำ ไม่ทักซ้ำ
        const order = libs.testStore.getTestOrder(ref);
        await TestMode.notifyTestOrder(libs, { client, user: buyerUser }, order);
        assert.equal(alertChannel.sent.length, 1);
        assert.equal(alertChannel.sent[0].edits.length, 0);
        assert.equal(dmChannel.sent.length, 1);

        // ส่งสลิปจำลองผ่านฟอร์ม ห้องแจ้งเตือนแก้ใบเดิม DM สถานะใหม่
        await press({
            customId: `meovv_test_slip_modal:${ref}`, modal: true,
            fields: { note: 'โอนจำลองแล้ว' }, id: '900000000000000502'
        });
        assert.equal(alertChannel.sent.length, 1, 'ห้องแจ้งเตือนห้ามโพสต์ใบที่สอง');
        assert.equal(alertChannel.sent[0].edits.length, 1);
        assert.match(alertChannel.sent[0].payload.content, /รอแอดมินตัดสิน/);
        assert.equal(dmChannel.sent.length, 2);
        assert.match(dmChannel.sent[1].payload.content, /รอแอดมินตัดสิน/);

        // แอดมินอนุมัติจากปุ่ม ห้องแจ้งเตือนแก้ใบเดิม DM ผลอนุมัติ
        await press({
            customId: `meovv_test_decide:${ref}:approve`, userId: ADMIN,
            id: '900000000000000503'
        });
        assert.equal(alertChannel.sent.length, 1);
        assert.equal(alertChannel.sent[0].edits.length, 2);
        assert.match(alertChannel.sent[0].payload.content, /อนุมัติแล้ว/);
        assert.equal(dmChannel.sent.length, 3);
        assert.match(dmChannel.sent[2].payload.content, /อนุมัติแล้ว/);
        assert.match(shopChannel.sent[0].payload.content, /อนุมัติแล้ว/,
            'หน้าร้านต้องตรงสถานะเดียวกัน');
    } finally {
        libs.store.saveGuildSettings(GUILD, { paymentLogChannelId: '' });
    }
});

// อาการกดจริง 2.56.0: ภาพหัวแผงหลัก/ร้านค้านิ่ง ปุ่มแผงจำลองเก่า
// อิโมจิซ้ำ ต้นเหตุคือภาพตั้งต้นถูกนับเป็นภาพเจ้าของ ทางวางแผงหลาย
// ทางยังใช้ภาพนิ่ง และชื่อปุ่มทางรีเฟรชฝังอิโมจิธรรมดาไว้
test('สายไฟบอท: ภาพหัวทุกทางเคลื่อนไหว ภาพเจ้าของคงเดิม ชื่อปุ่มไม่ซ้ำ', () => {
    const src = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
    for (const kind of ['faq', 'antiraid', 'cleanup', 'template']) {
        assert.match(src, new RegExp(`${kind}: 'https://fonts\\.gstatic\\.com/s/e/notoemoji/latest/`), kind);
    }
    assert.match(src, /\.setImage\(ANIMATED_HEADER_URLS\.faq\)/);
    assert.match(src, /\.setImage\(ANIMATED_HEADER_URLS\.antiraid\)/);
    assert.match(src, /\.setImage\(ANIMATED_HEADER_URLS\.cleanup\)/);
    assert.match(src, /\.setImage\(ANIMATED_HEADER_URLS\.verify\)/);
    assert.match(src, /\.setImage\(ANIMATED_HEADER_URLS\.ticket\)/);
    assert.doesNotMatch(src, /\.setImage\(panelBannerUrl\(\)\)/);
    assert.doesNotMatch(src, /\.setImage\(panelImageUrl\('verify'\)\)/);
    assert.doesNotMatch(src, /\.setImage\(ticketPanelImageUrl\(\)\)/);
    // ชื่อปุ่มแผงจำลองทางรีเฟรชไม่ฝังอิโมจิธรรมดาอีก
    assert.doesNotMatch(src, /btn\('meovv_test_daily', '🎁/);
    assert.doesNotMatch(src, /btn\('meovv_test_pack', '🐾/);
    assert.match(src, /btn\('meovv_test_daily', 'รับเหรียญจำลองรายวัน'/);
    // ภาพเจ้าของตั้งเองคงเดิมทั้งหน้าร้าน ร้านในแชท และหน้า /meovv
    const home = fs.readFileSync(path.join(__dirname, 'XM_EM', 'XM_HoMe.js'), 'utf8');
    assert.match(home, /ownerHomeImageUrl\(\) \|\| ANIMATED_SHOP_HEADER_URL/);
    assert.match(home, /ownerPanelImageUrl/);
    const store = fs.readFileSync(path.join(__dirname, 'XM_SYSTEM', 'DiscordStoreV2.js'), 'utf8');
    assert.match(store, /return ownerHomeImageUrl\(\);/);
    assert.match(src, /ownerHomeImageUrl\(\) \|\| ANIMATED_HEADER_URLS\.main/);
    const stock = fs.readFileSync(path.join(__dirname, 'XM_SYSTEM', 'Stock.js'), 'utf8');
    assert.match(stock, /1f4e6\/512\.gif/);
    assert.match(stock, /CC BY 4\.0/);
});
