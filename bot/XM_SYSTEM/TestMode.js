// TestMode — แผงควบคุมโหมดทดสอบประจำเซิร์ฟเวอร์ (ปุ่มเป็นทางหลัก)
// เปิดแผงจากปุ่มบนแผงร้านยศ / ปุ่มในร้าน /store หรือคำสั่ง /test_mode (ทางลัด)
// ทุกอย่างกดปุ่มทำได้: เปิด/ปิดโหมด เติมเหรียญทดสอบ รับรายวัน เปิดซองจำลอง
// สร้างออเดอร์ทดสอบ ส่งสลิปจำลอง อนุมัติ/ปฏิเสธ — ไม่ต้องพิมพ์คำสั่ง
// ตรรกะและความปลอดภัยอยู่ใน lib/testMode.js ไฟล์นี้เป็นชั้น Discord อย่างเดียว
// เหรียญ/ออเดอร์ทดสอบแยกจากของจริงทั้งหมด อนุมัติสลิปทดสอบไม่มอบยศ/ของจริง
const path = require('path');
const {
    SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder,
    ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle,
    MessageFlags, PermissionFlagsBits, UserSelectMenuBuilder
} = require('discord.js');

const ROOT_DIR = path.join(__dirname, '..', '..');
const BOT_DIR = path.join(__dirname, '..');
const EPHEMERAL = { flags: MessageFlags.Ephemeral };
const DISABLED_MESSAGE = '🧪 แผงโหมดทดสอบปิดชั่วคราว (โหลดระบบไม่สำเร็จ) ระบบอื่นของบอทยังใช้ได้ปกติ รอสักครู่แล้วลองกดอีกครั้ง ระบบจะลองโหลดใหม่ให้เอง';

let libsPromise = null;
let libsError = null;
let libsRetryAt = 0;
function loadLibs() {
    // โหลดพลาดครั้งเดียว (ไฟล์ฐานข้อมูลล็อกชั่วคราว ฯลฯ) ห้ามปิดแผงถาวร
    // รอสิบห้าวินาทีแล้วลองใหม่เอง ไม่ต้องรีสตาร์ทบอท
    if (!libsPromise && Date.now() < libsRetryAt) return Promise.resolve(null);
    if (!libsPromise) {
        libsPromise = (async () => {
            const [testMode, storeLib, catCards, discordSync] = await Promise.all([
                import('../../lib/testMode.js'),
                import('../../lib/store.js'),
                import('../../lib/catCards.js'),
                import('../../lib/discordSync.js')
            ]);
            // ค่าตั้งค่าเซิร์ฟเวอร์ต้องอยู่โฟลเดอร์เดียวกับที่แผงขายยศอ่าน
            // (guild_settings.json) และร้านในแชทใช้ตัดสินโหมดทดสอบ
            // เส้นทางสัมพัทธ์ยึดรากโปรเจกต์เสมอ ไม่ยึด cwd ของโปรเซส
            // ไม่งั้นบอทที่ fork ด้วย cwd = bot/ กับตัวที่เริ่มจากรากโปรเจกต์
            // จะเปิด cat_cards.db คนละไฟล์ กดครั้งเดียวเกิดออเดอร์สองใบ
            // และปุ่มเฉพาะตัวของอีกโปรเซสจะบอกไม่พบออเดอร์
            const dataDir = testMode.resolveTestDataDir({
                configured: process.env.MEOVV_XM_DATA_DIR,
                baseDir: ROOT_DIR,
                fallbackDir: path.join(BOT_DIR, 'XM_DATA')
            });
            return {
                testMode,
                discordSync,
                catCards,
                store: storeLib.createStoreManager(ROOT_DIR, BOT_DIR, { dataDir }),
                testStore: testMode.createTestModeStore({ dbPath: path.join(dataDir, 'cat_cards.db') })
            };
        })().catch(err => {
            libsError = err;
            libsPromise = null;
            libsRetryAt = Date.now() + 15000;
            console.error(`[TestMode] ❌ ปิดแผงโหมดทดสอบชั่วคราว จะลองโหลดใหม่เองใน 15 วินาที: ${err.message}`);
            return null;
        });
    }
    return libsPromise;
}

// ให้ RoleShop ใช้ store ตัวเดียวกันตอนบันทึกเบอร์รับเงินจากปุ่มตั้งค่า
async function getSharedStoreManager() {
    const libs = await loadLibs();
    return libs?.store || null;
}

// เปิด/ปิดโหมดแล้วแผงขายยศสาธารณะต้องแก้ตามทันที ไม่งั้นแผงเดิมค้างเขียนว่า
// เปิดโหมดอยู่ทั้งที่ปิดไปแล้ว ตัวบอทหลักลงทะเบียนตัวรีเฟรชแผงทุกห้องไว้ให้
// (ทะเบียนแผงอยู่ฝั่งบอทหลัก ไฟล์นี้ไม่รู้จักห้องทั้งหมดเอง)
let roleShopPanelRefresher = null;
function setRoleShopPanelRefresher(fn) {
    roleShopPanelRefresher = typeof fn === 'function' ? fn : null;
}
async function refreshRoleShopPanels(interaction, settings) {
    if (!roleShopPanelRefresher || !interaction?.guild) return;
    try {
        await roleShopPanelRefresher(interaction.guild, settings);
    } catch (err) {
        console.error(`[TestMode] รีเฟรชแผงขายยศหลังสลับโหมดทดสอบไม่สำเร็จ: ${err.message}`);
    }
}

const commands = [
    new SlashCommandBuilder().setName('test_mode')
        .setDescription('🧪 เปิดแผงควบคุมโหมดทดสอบของเซิร์ฟเวอร์นี้ (กดปุ่มทำได้ครบ)')
        .addSubcommand(s => s.setName('panel').setDescription('เปิดแผงควบคุมโหมดทดสอบ'))
        .addSubcommand(s => s.setName('on').setDescription('เปิดโหมดทดสอบ (เจ้าของเซิร์ฟเวอร์/แอดมิน)'))
        .addSubcommand(s => s.setName('off').setDescription('ปิดโหมดทดสอบ (เจ้าของเซิร์ฟเวอร์/แอดมิน)'))
        .addSubcommand(s => s.setName('give').setDescription('เติมเหรียญทดสอบให้สมาชิก (แอดมิน)')
            .addUserOption(o => o.setName('สมาชิก').setDescription('สมาชิกที่จะเติมเหรียญทดสอบให้').setRequired(true))
            .addIntegerOption(o => o.setName('จำนวน').setDescription('จำนวนเหรียญทดสอบ').setRequired(true).setMinValue(1).setMaxValue(100000)))
        .addSubcommand(s => s.setName('daily').setDescription('รับเหรียญทดสอบรายวัน (ไม่เช็กอายุบัญชี)'))
        .addSubcommand(s => s.setName('pack').setDescription('เปิดซองจำลองด้วยเหรียญทดสอบ การ์ดไม่เข้าคอลเลกชันจริง'))
        .addSubcommand(s => s.setName('order').setDescription('สร้างออเดอร์ทดสอบ ไม่โอนเงินจริง'))
        .addSubcommand(s => s.setName('slip').setDescription('ส่งสลิปจำลองให้ออเดอร์ทดสอบ')
            .addStringOption(o => o.setName('เลขออเดอร์').setDescription('เลขออเดอร์ทดสอบ เช่น TEST-ABC123').setRequired(true))
            .addStringOption(o => o.setName('ข้อความสลิป').setDescription('ข้อความสลิปจำลอง').setRequired(false)))
        .addSubcommand(s => s.setName('approve').setDescription('อนุมัติสลิปทดสอบ (แอดมิน ไม่มอบยศ/ของจริง)')
            .addStringOption(o => o.setName('เลขออเดอร์').setDescription('เลขออเดอร์ทดสอบ').setRequired(true)))
        .addSubcommand(s => s.setName('reject').setDescription('ปฏิเสธสลิปทดสอบ (แอดมิน)')
            .addStringOption(o => o.setName('เลขออเดอร์').setDescription('เลขออเดอร์ทดสอบ').setRequired(true)))
        .addSubcommand(s => s.setName('cancel').setDescription('ยกเลิกออเดอร์ทดสอบของตัวเอง')
            .addStringOption(o => o.setName('เลขออเดอร์').setDescription('เลขออเดอร์ทดสอบ').setRequired(true)))
];

function isGuildManager(interaction) {
    return Boolean(
        (interaction.guild && interaction.guild.ownerId === interaction.user.id)
        || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
    );
}

const btn = (id, label, style = ButtonStyle.Secondary, disabled = false) =>
    new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
const backRow = () => new ActionRowBuilder().addComponents(
    btn('meovv_test_panel', '⬅️ กลับไปแผงทดสอบ', ButtonStyle.Primary)
);

// ---------- แผงหลัก: สถานะชัด ปุ่มครบ ----------
function panelPayload(libs, interaction, note = '') {
    const guildId = interaction.guildId;
    const settings = libs.store.getGuildSettings(guildId);
    const on = libs.testMode.isTestModeOn(settings);
    const manager = isGuildManager(interaction);
    const balance = libs.testStore.getTestBalance(guildId, interaction.user.id);
    const hasPhone = /^0[689]\d{8}$/.test(String(settings.walletPhone || ''))
        && settings.walletPhone !== '0800000000';
    const items = Array.isArray(settings.roleShopItems) ? settings.roleShopItems : [];

    const embed = new EmbedBuilder()
        .setColor(on ? 0x22c55e : 0x94a3b8)
        .setTitle('🧪 แผงควบคุมโหมดทดสอบ')
        .setDescription([
            note,
            `สถานะโหมดทดสอบ: **${on ? '🟢 เปิดอยู่' : '⚪ ปิดอยู่'}**${on && settings.testModeBy ? ` (เปิดโดย <@${settings.testModeBy}>)` : ''}`,
            `เหรียญทดสอบของคุณในเซิร์ฟนี้: **${balance}** เหรียญ (แยกจากเหรียญแสงดาวจริง แลกเงินจริงไม่ได้)`,
            `เบอร์รับเงินร้านยศ: **${hasPhone ? '🟢 ตั้งแล้ว' : '🔴 ยังไม่ตั้ง'}** · รายการยศที่ขาย: **${items.length} รายการ**`,
            on
                ? 'กดปุ่มด้านล่างทำได้เลย: ทดสอบซื้อยศด้วยเครดิตทดสอบ (ร้านปิดหรือกระเป๋าจริงเป็นศูนย์ก็ได้) รับเหรียญรายวัน เปิดซองจำลอง สร้างออเดอร์ทดสอบ'
                : manager
                    ? 'กด **เปิดโหมดทดสอบ** เพื่อเริ่มเทสต์ เหรียญ/ออเดอร์ทดสอบแยกจากของจริงทั้งหมด'
                    : 'โหมดทดสอบยังปิดอยู่ เจ้าของเซิร์ฟเวอร์หรือแอดมินกดเปิดให้ก่อนนะ',
            '-# ออเดอร์ทดสอบอนุมัติแล้วก็ไม่มอบยศ/ของจริง · ปิดโหมดเมื่อไรเหรียญทดสอบใช้ต่อไม่ได้ทันที'
        ].filter(Boolean).join('\n'))
        .setTimestamp();

    const rows = [
        new ActionRowBuilder().addComponents(
            btn(on ? 'meovv_test_off' : 'meovv_test_on',
                on ? '⏹️ ปิดโหมดทดสอบ' : '▶️ เปิดโหมดทดสอบ',
                on ? ButtonStyle.Danger : ButtonStyle.Success, !manager),
            btn('meovv_test_daily', '🎁 รับเหรียญทดสอบรายวัน', ButtonStyle.Primary, !on),
            btn('meovv_test_pack', '🐾 เปิดซองจำลอง', ButtonStyle.Primary, !on),
            btn('meovv_test_order', '🧾 สร้างออเดอร์ทดสอบ', ButtonStyle.Primary, !on)
        ),
        new ActionRowBuilder().addComponents(
            btn('meovv_test_role_buy', '👑 ทดสอบซื้อยศ (เครดิตทดสอบ)', ButtonStyle.Success, !on),
            btn('meovv_test_grant', '🪙 เติมเหรียญให้สมาชิก', ButtonStyle.Secondary, !on || !manager),
            btn('meovv_test_approve', '✅ อนุมัติสลิปทดสอบ', ButtonStyle.Success, !on || !manager),
            btn('meovv_test_reject', '✖️ ปฏิเสธสลิปทดสอบ', ButtonStyle.Danger, !on || !manager),
            btn('meovv_test_panel', '🔄 รีเฟรชสถานะ')
        )
    ];
    if (!hasPhone) {
        rows.push(new ActionRowBuilder().addComponents(
            btn('meovv_setup_phone', '⚙️ ตั้งเบอร์รับเงินร้านยศ', ButtonStyle.Primary, !manager)
        ));
    }
    rows.push(new ActionRowBuilder().addComponents(
        btn(`cp:home:${interaction.user.id}:`, '⬅️ กลับแผงหลัก')
    ));
    return { embeds: [embed], components: rows };
}

function notePayload(title, body, extraRows = []) {
    return {
        embeds: [new EmbedBuilder().setColor(0xe12d84).setTitle(title).setDescription(body).setTimestamp()],
        components: [...extraRows, backRow()]
    };
}

function orderActionRow(order, sync) {
    const actions = sync?.testOrderActions
        ? sync.testOrderActions(order.status)
        : (order.status === 'awaiting_slip' ? ['slip', 'cancel']
            : order.status === 'slip_submitted' ? ['approve', 'reject', 'cancel'] : []);
    const buttons = [];
    if (actions.includes('slip')) {
        buttons.push(btn(`meovv_test_slip:${order.ref}`, '🧾 ส่งสลิปจำลอง', ButtonStyle.Primary));
    }
    if (actions.includes('approve')) {
        buttons.push(btn(`meovv_test_decide:${order.ref}:approve`, '✅ อนุมัติ (แอดมิน)', ButtonStyle.Success));
    }
    if (actions.includes('reject')) {
        buttons.push(btn(`meovv_test_decide:${order.ref}:reject`, '✖️ ปฏิเสธ (แอดมิน)', ButtonStyle.Danger));
    }
    if (actions.includes('cancel')) {
        buttons.push(btn(`meovv_test_cancel:${order.ref}`, '🚫 ยกเลิกออเดอร์ทดสอบ', ButtonStyle.Secondary));
    }
    return buttons.length ? [new ActionRowBuilder().addComponents(...buttons)] : [];
}

function orderPayload(order, note = '', sync = null) {
    const statusText = sync?.testOrderStatusLabel
        ? sync.testOrderStatusLabel(order.status)
        : ({
            awaiting_slip: '⏳ รอส่งสลิปจำลอง',
            slip_submitted: '🧾 ส่งสลิปจำลองแล้ว รอแอดมินตัดสิน',
            approved_test: '✅ อนุมัติแล้ว (ทดสอบ ไม่มอบยศ/ของจริง)',
            rejected_test: '✖️ ปฏิเสธแล้ว (ทดสอบ)',
            cancelled_test: '🚫 ยกเลิกแล้ว (ทดสอบ)'
        }[order.status] || 'กำลังดำเนินการ (ทดสอบ)');
    return notePayload(
        `🧪 ออเดอร์ทดสอบ \`${order.ref}\``,
        [
            note,
            `**${order.itemTitle}**${order.price ? ` · ฿${order.price}` : ''}${order.roleId ? ` · ยศ <@&${order.roleId}> (ไม่มอบจริง)` : ''}`,
            `สถานะ: **${statusText}**`,
            order.slipNote ? `สลิปจำลอง: ${order.slipNote}` : '',
            '-# ไม่โอนเงินจริง ไม่ตัดสต็อก อนุมัติแล้วก็ไม่ส่งของ/ไม่ให้ยศ'
        ].filter(Boolean).join('\n'),
        orderActionRow(order, sync)
    );
}

// ข้อความออเดอร์ทดสอบในห้องสาธารณะ: ใบเดียวประจำออเดอร์ แก้ข้อความเดิม
// ทุกขั้น (สร้าง/ส่งสลิป/อนุมัติ/ปฏิเสธ/ยกเลิก) สถานะเก่าจะได้ไม่ค้างในห้อง
function publicOrderPayload(libs, order) {
    const sync = libs?.discordSync;
    const content = sync?.buildPublicTestOrderText
        ? sync.buildPublicTestOrderText(order)
        : `🧪 ออเดอร์ทดสอบ \`${order.ref}\` · ${order.itemTitle}`;
    return {
        content,
        components: orderActionRow(order, sync),
        allowedMentions: /^\d{15,22}$/.test(String(order.buyerId || ''))
            ? { users: [String(order.buyerId)] }
            : { parse: [] }
    };
}

const publicSyncLocks = new Map();
function syncPublicTestOrderMessage(libs, interaction, order, fallbackChannel = null) {
    // กดสร้างพร้อมกันสองทางต้องโพสต์ข้อความสาธารณะใบเดียว:
    // เรียงคิวต่อเลขอ้างอิง ทางที่มาทีหลังอ่านสถานะล่าสุดก่อนตัดสินใจ
    const lockKey = String(order?.ref || '');
    if (!lockKey) return Promise.resolve({ ok: false });
    const previous = publicSyncLocks.get(lockKey) || Promise.resolve();
    const run = previous.catch(() => null)
        .then(() => syncPublicTestOrderMessageInner(libs, interaction, order, fallbackChannel));
    publicSyncLocks.set(lockKey, run);
    run.finally(() => {
        if (publicSyncLocks.get(lockKey) === run) publicSyncLocks.delete(lockKey);
    }).catch(() => null);
    return run;
}

// อ่านใบล่าสุดจากฐานข้อมูลเสมอ ข้อความเฉพาะตัวที่ตอบกลับต้องตรงสถานะ
// จริงหลังซิงก์สาธารณะ ไม่ใช่ภาพสถานะก่อนซิงก์ที่อีกทางอาจเปลี่ยนไปแล้ว
function freshTestOrder(libs, order) {
    if (!order?.ref) return order;
    try {
        return libs?.testStore?.getTestOrder?.(order.ref) || order;
    } catch {
        return order;
    }
}

// ซิงก์ข้อความสาธารณะก่อน แล้วอ่านใบล่าสุดมาทำข้อความเฉพาะตัวทุกขั้น
// สร้าง ส่งสลิป ตัดสิน ยกเลิก ใช้ทางเดียวกันหมด สถานะเฉพาะตัวจะได้
// ตรงสาธารณะเสมอแม้มีอีกทางเปลี่ยนสถานะระหว่างซิงก์
async function syncedFreshOrder(libs, interaction, order) {
    if (order?.ref) {
        await syncPublicTestOrderMessage(libs, interaction, order, interaction.channel);
    }
    return freshTestOrder(libs, order);
}

// ข้อความบอกผลต้องไม่ขัดสถานะจริง ถ้าสถานะขยับไประหว่างซิงก์ให้บอก
// สถานะล่าสุดแทนข้อความเดิมที่สร้างจากภาพสถานะก่อนซิงก์
function resultNote(libs, out, fresh, okNote) {
    if (fresh && out?.order && fresh.status !== out.order.status) {
        const label = libs?.discordSync?.testOrderStatusLabel
            ? libs.discordSync.testOrderStatusLabel(fresh.status)
            : fresh.status;
        return `สถานะล่าสุดของออเดอร์ทดสอบใบนี้คือ ${label}`;
    }
    return out?.ok ? okNote : `❌ ${out?.reason || 'ทำรายการไม่สำเร็จ'}`;
}

// ดึงข้อความ/ห้องเดิมไม่ได้มีสองแบบที่ต้องแยกให้ขาด: หายไปจริง (โพสต์
// แทนได้) กับไม่มีสิทธิ์เห็น (ห้ามโพสต์แทน เพราะใบเดิมอาจอยู่ตรงนั้น
// แต่บอทมองไม่เห็น โพสต์แทนคือใบซ้ำทันที) แบบอื่นที่ไม่รู้สาเหตุก็ห้าม
// โพสต์แทนเช่นกัน เพราะแยกไม่ได้ว่าใบเดิมหายหรือแค่ดึงพลาดชั่วคราว
function classifyDiscordFetchError(err) {
    const code = Number(err?.code) || 0;
    const raw = String(err?.message || err || '');
    if (code === 10008 || code === 10003 || /unknown message|unknown channel/i.test(raw)) {
        return 'missing';
    }
    if (code === 50001 || code === 50013 || /missing access|missing permissions/i.test(raw)) {
        return 'permission';
    }
    return 'unknown';
}

// ลบได้เฉพาะข้อความของบอทตัวนี้เอง ข้อความที่เราเพิ่งส่งเองแต่ผู้เขียน
// ในข้อมูลที่ Discord คืนมาไม่ใช่บอทตัวนี้ ห้ามแตะ
function isOwnBotMessage(message, client, channel) {
    const botId = String(client?.user?.id || channel?.client?.user?.id || '');
    const authorId = String(message?.author?.id || '');
    if (!authorId) return true; // เราเป็นคนส่งใบนี้เองเมื่อครู่
    return Boolean(botId) && authorId === botId;
}

// ค้นข้อความสาธารณะเลขใบเดียวกันในห้อง: บอทอีกเครื่องอาจโพสต์ใบนี้
// ไปแล้วแต่ฐานข้อมูลเครื่องนี้ไม่รู้ เจอแล้วใช้ใบนั้น ไม่โพสต์ใบที่สอง
async function findPublicOrderMessages(channel, ref, client) {
    if (!channel?.messages?.fetch || !ref) return [];
    let fetched = null;
    try {
        fetched = await channel.messages.fetch({ limit: 50 });
    } catch {
        return [];
    }
    const list = typeof fetched?.values === 'function'
        ? [...fetched.values()]
        : (Array.isArray(fetched) ? fetched : []);
    return list
        .filter(message => String(message?.content || '').includes(ref)
            && isOwnBotMessage(message, client, channel))
        .sort((a, b) => {
            try { return BigInt(a.id) < BigInt(b.id) ? -1 : 1; } catch { return 0; }
        });
}

async function syncPublicTestOrderMessageInner(libs, interaction, order, fallbackChannel = null) {
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    try {
        if (!libs || !order?.ref) return { ok: false };
        const client = interaction?.client || interaction;
        // อีกโปรเซสอาจกำลังโพสต์ใบเดียวกันอยู่ รอให้เลขข้อความจริงลง
        // ฐานข้อมูลแล้วแก้ใบนั้นแทน เดิมรอรวมแค่ราววินาทีเดียว เจ้าของ
        // เครื่องหมายจองส่งช้ากว่านั้นนิดเดียว ทางนี้ก็ยอมแพ้แล้วข้อความ
        // สาธารณะค้างสถานะเก่า รอได้นานกว่านั้นแต่ไม่รอไม่รู้จบ
        const deadline = Date.now() + 15000;
        let waitMs = 400;
        for (let attempt = 0; attempt < 60; attempt += 1) {
            order = freshTestOrder(libs, order);
            const sync = libs.discordSync;
            const plan = sync?.planPublicTestOrderSync
                ? sync.planPublicTestOrderSync({ order })
                : {
                    action: /^\d{15,22}$/.test(String(order.publicMessageId || '')) ? 'edit' : 'create',
                    channelId: order.publicChannelId || '',
                    messageId: /^\d{15,22}$/.test(String(order.publicMessageId || ''))
                        ? order.publicMessageId : ''
                };

            // มีห้องประจำออเดอร์บันทึกไว้แล้วต้องใช้ห้องนั้นเท่านั้น
            // ดึงห้องเดิมไม่ได้ห้ามถอยไปโพสต์ห้องที่กดแทน ไม่งั้นออเดอร์
            // ใบเดียวจะมีข้อความสาธารณะสองห้อง สถานะแยกกันคนละทาง
            let channel = null;
            if (plan.channelId) {
                let channelError = null;
                if (client?.channels?.fetch) {
                    channel = await client.channels.fetch(plan.channelId)
                        .catch(err => { channelError = err; return null; });
                }
                if (!channel) {
                    const sameRoom = [fallbackChannel, interaction?.channel]
                        .find(c => c && String(c.id) === String(plan.channelId));
                    if (!sameRoom) {
                        return {
                            ok: false,
                            reason: channelError ? classifyDiscordFetchError(channelError) : 'missing',
                            order: freshTestOrder(libs, order)
                        };
                    }
                    channel = sameRoom;
                }
            } else {
                channel = fallbackChannel || interaction?.channel || null;
            }
            if (!channel?.isTextBased?.() || !channel.guildId) {
                return { ok: false, order: freshTestOrder(libs, order) };
            }
            if (order.guildId && String(channel.guildId) !== String(order.guildId)) {
                return { ok: false, reason: 'wrong_guild', order: freshTestOrder(libs, order) };
            }

            let replaceMessageId = '';
            if (plan.action === 'edit' && plan.messageId && channel.messages?.fetch) {
                let existing = null;
                let fetchError = null;
                try {
                    existing = await channel.messages.fetch(plan.messageId);
                } catch (err) {
                    fetchError = err;
                }
                if (fetchError && classifyDiscordFetchError(fetchError) !== 'missing') {
                    // ไม่มีสิทธิ์เห็นข้อความเดิมหรือดึงพลาดแบบไม่รู้สาเหตุ
                    // ห้ามตีความว่าหายแล้วโพสต์ใบใหม่แทนเด็ดขาด
                    return {
                        ok: false,
                        reason: classifyDiscordFetchError(fetchError),
                        order: freshTestOrder(libs, order)
                    };
                }
                if (existing) {
                    let messageGone = false;
                    for (let editAttempt = 0; editAttempt < 3; editAttempt += 1) {
                        order = freshTestOrder(libs, order);
                        const shownStatus = order.status;
                        try {
                            await existing.edit(publicOrderPayload(libs, order));
                        } catch (err) {
                            if (classifyDiscordFetchError(err) === 'missing') {
                                messageGone = true;
                                break;
                            }
                            return {
                                ok: false,
                                reason: classifyDiscordFetchError(err),
                                order: freshTestOrder(libs, order)
                            };
                        }
                        const after = freshTestOrder(libs, order);
                        // ระหว่างแก้ อีกทางเปลี่ยนสถานะไปแล้ว แก้ซ้ำให้ตรง
                        // สถานะจริง ไม่ปล่อยสถานะเก่าค้างบนข้อความสาธารณะ
                        if (after.status === shownStatus) {
                            return {
                                ok: true, edited: true,
                                channelId: channel.id, messageId: existing.id, order: after
                            };
                        }
                        order = after;
                    }
                    if (!messageGone) {
                        return {
                            ok: true, edited: true,
                            channelId: channel.id, messageId: existing.id,
                            order: freshTestOrder(libs, order)
                        };
                    }
                    replaceMessageId = plan.messageId;
                } else {
                    // ดึงแล้วไม่เจอข้อความเดิมจริง ๆ ค่อยจองโพสต์แทนเลขเดิม
                    replaceMessageId = plan.messageId;
                }
            }

            // อีกเครื่องโพสต์ใบเลขเดียวกันไว้แล้ว ใช้ใบนั้นเลย
            if (!replaceMessageId) {
                const alreadyPosted = await findPublicOrderMessages(channel, order.ref, client);
                if (alreadyPosted.length) {
                    const keeper = alreadyPosted[0];
                    const claimId = `claim:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
                    const claim = libs.testStore.claimTestOrderPublicMessage(
                        order.ref, channel.id, claimId, {});
                    if (claim.ok) {
                        libs.testStore.finishTestOrderPublicMessage(
                            order.ref, claimId, channel.id, keeper.id);
                    }
                    order = freshTestOrder(libs, order);
                    if (typeof keeper.edit === 'function') {
                        await keeper.edit(publicOrderPayload(libs, order)).catch(() => null);
                    }
                    return {
                        ok: true, edited: true, adopted: true,
                        channelId: channel.id, messageId: keeper.id,
                        order: freshTestOrder(libs, order)
                    };
                }
            }

            // ยังไม่มีข้อความสาธารณะหรือใบเดิมหายไปจริง: จองสิทธิ์โพสต์
            // ในฐานข้อมูลก่อนส่ง โปรเซสที่จองไม่ได้แปลว่าอีกทางกำลังโพสต์
            // รอแล้ววนไปแก้ใบนั้นแทนการโพสต์ใบที่สอง
            const claimId = `claim:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
            const claim = libs.testStore.claimTestOrderPublicMessage(
                order.ref, channel.id, claimId, { replaceMessageId });
            if (!claim.ok) {
                const recorded = /^\d{15,22}$/.test(
                    String(claim.order?.publicMessageId || ''));
                if ((claim.pending || recorded) && Date.now() < deadline) {
                    await sleep(waitMs);
                    waitMs = Math.min(waitMs + 200, 1000);
                    continue;
                }
                return {
                    ok: false, pending: Boolean(claim.pending),
                    order: freshTestOrder(libs, claim.order || order)
                };
            }

            let sent = null;
            try {
                order = freshTestOrder(libs, order);
                const shownStatus = order.status;
                sent = await channel.send(publicOrderPayload(libs, order));
                if (!sent?.id) throw new Error('โพสต์ข้อความสาธารณะแล้วไม่ได้เลขข้อความกลับมา');
                const finished = libs.testStore.finishTestOrderPublicMessage(
                    order.ref, claimId, channel.id, sent.id);
                if (!finished.ok) {
                    // โพสต์สำเร็จแต่บันทึกเลขข้อความไม่ผ่าน ใบที่เพิ่งส่ง
                    // กลายเป็นใบลอยที่ไม่มีใครแก้สถานะให้ ถ้าเป็นของบอท
                    // ตัวนี้เองให้ลบทิ้ง แล้ววนไปใช้ใบที่บันทึกไว้จริง
                    const after = freshTestOrder(libs, order);
                    if (String(after.publicMessageId || '') !== String(sent.id)
                        && isOwnBotMessage(sent, client, channel)
                        && typeof sent.delete === 'function') {
                        await sent.delete().catch(() => null);
                    }
                    libs.testStore.releaseTestOrderPublicMessage(order.ref, claimId);
                    if (Date.now() < deadline) {
                        await sleep(waitMs);
                        waitMs = Math.min(waitMs + 200, 1000);
                        order = after;
                        continue;
                    }
                    return { ok: false, order: after };
                }
                // อีกเครื่องโพสต์ใบเดียวกันตัดหน้าเสี้ยววินาที ใบแรกสุด
                // เป็นใบจริง ลบใบที่เพิ่งส่งของตัวเองทิ้ง ไม่เหลือสองใบ
                const posted = await findPublicOrderMessages(channel, order.ref, client);
                const earlier = posted.find(message => String(message.id) !== String(sent.id)
                    && (() => { try { return BigInt(message.id) < BigInt(sent.id); } catch { return false; } })());
                if (earlier) {
                    if (isOwnBotMessage(sent, client, channel) && typeof sent.delete === 'function') {
                        await sent.delete().catch(() => null);
                    }
                    const adoptClaimId = `claim:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
                    const adoptClaim = libs.testStore.claimTestOrderPublicMessage(
                        order.ref, channel.id, adoptClaimId, { replaceMessageId: sent.id });
                    if (adoptClaim.ok) {
                        libs.testStore.finishTestOrderPublicMessage(
                            order.ref, adoptClaimId, channel.id, earlier.id);
                    }
                    const adoptedOrder = freshTestOrder(libs, order);
                    if (typeof earlier.edit === 'function') {
                        await earlier.edit(publicOrderPayload(libs, adoptedOrder)).catch(() => null);
                    }
                    return {
                        ok: true, edited: true, adopted: true,
                        channelId: channel.id, messageId: earlier.id, order: adoptedOrder
                    };
                }
                let after = freshTestOrder(libs, finished.order || order);
                if (after.status !== shownStatus && typeof sent.edit === 'function') {
                    // สถานะขยับระหว่างส่ง แก้ใบที่เพิ่งโพสต์ให้ตรงทันที
                    await sent.edit(publicOrderPayload(libs, after)).catch(() => null);
                    after = freshTestOrder(libs, after);
                }
                return {
                    ok: true, edited: false,
                    channelId: channel.id, messageId: sent.id, order: after
                };
            } catch (err) {
                // ส่งไม่สำเร็จคืนเครื่องหมายจอง รอบถัดไปโพสต์แทนได้ทันที
                // ส่วนใบที่ส่งสำเร็จแต่บันทึกพลาดจัดการด้านบนแล้ว ไม่มาถึงตรงนี้
                if (!sent?.id) {
                    libs.testStore.releaseTestOrderPublicMessage(order.ref, claimId);
                }
                throw err;
            }
        }
        return { ok: false, pending: true, order: freshTestOrder(libs, order) };
    } catch (err) {
        console.error(`[TestMode] อัปเดตข้อความออเดอร์ทดสอบในห้องไม่สำเร็จ: ${err.message}`);
        return { ok: false, error: err.message, order: freshTestOrder(libs, order) };
    }
}

// ข้อความที่กดปุ่มมาเป็นข้อความสาธารณะหรือข้อความส่วนตัว
// ปุ่มบนแผงสาธารณะห้ามแก้ทับแผงเดิม ต้องตอบแบบส่วนตัวแยกต่างหาก
function isEphemeralMessage(message) {
    if (!message) return false;
    const flags = message.flags;
    if (typeof flags?.has === 'function') return flags.has(MessageFlags.Ephemeral);
    return Boolean(Number(flags) & MessageFlags.Ephemeral);
}

const STALE_PANEL_NOTE = 'แผงเดิมแก้ไม่ได้ (อาจเป็นข้อความเก่า) เปิดแผงล่าสุดให้ใหม่ด้านล่างนี้ครับ กดต่อจากแผงใหม่ได้เลย';

// ทุกการกดตอบรับทันทีก่อนโหลดระบบหรือซิงก์ข้อความสาธารณะ กันหมดเวลา
// 3 วินาทีแล้วแผงค้างสถานะเก่า ตอบรับไปแล้วเรียก update()/reply() ซ้ำ
// ไม่ได้ discord.js ปฏิเสธว่าตอบไปแล้ว ผลลัพธ์จึงแก้ข้อความเดิมด้วย
// editReply แก้เดิมไม่ได้ค่อยส่งข้อความส่วนตัวใหม่พร้อมปุ่มล่าสุด
function installResponseRouting(interaction) {
    if (!interaction || interaction.__meovvTestRouting) return;
    interaction.__meovvTestRouting = true;
    const originalReply = typeof interaction.reply === 'function'
        ? interaction.reply.bind(interaction) : null;
    const originalUpdate = typeof interaction.update === 'function'
        ? interaction.update.bind(interaction) : null;
    const originalEditReply = typeof interaction.editReply === 'function'
        ? interaction.editReply.bind(interaction) : null;

    const freshPrivate = async payload => {
        if (typeof interaction.followUp === 'function'
            && (interaction.deferred || interaction.replied)) {
            await interaction.followUp({ content: STALE_PANEL_NOTE, ...EPHEMERAL }).catch(() => null);
            return interaction.followUp({ ...payload, ...EPHEMERAL });
        }
        if (originalReply && !interaction.deferred && !interaction.replied) {
            return originalReply({ ...payload, ...EPHEMERAL });
        }
        throw new Error('ส่งแผงล่าสุดให้ไม่ได้');
    };
    const editOriginal = async payload => {
        const { flags, ...rest } = (payload && typeof payload === 'object') ? payload : {};
        const result = await originalEditReply(
            (payload && typeof payload === 'object') ? rest : payload);
        interaction.__meovvTestAnswered = true;
        return result;
    };
    if (originalEditReply) interaction.editReply = editOriginal;

    const showPanel = async payload => {
        if ((interaction.deferred || interaction.replied) && originalEditReply) {
            try {
                return await editOriginal(payload);
            } catch {
                return freshPrivate(payload);
            }
        }
        if (originalUpdate) {
            try {
                const result = await originalUpdate(payload);
                interaction.__meovvTestAnswered = true;
                return result;
            } catch {
                return freshPrivate(payload);
            }
        }
        return freshPrivate(payload);
    };
    if (originalUpdate) interaction.update = showPanel;
    if (originalReply) {
        interaction.reply = async payload => {
            if (!interaction.deferred && !interaction.replied) return originalReply(payload);
            if (interaction.__meovvTestDeferredKind === 'reply'
                && !interaction.__meovvTestAnswered && originalEditReply) {
                try {
                    return await editOriginal(payload);
                } catch {
                    return interaction.followUp(payload);
                }
            }
            return interaction.followUp(payload);
        };
    }
}

async function ackInteraction(interaction, kind) {
    installResponseRouting(interaction);
    if (interaction.deferred || interaction.replied) return;
    try {
        if (kind === 'update' && typeof interaction.deferUpdate === 'function') {
            interaction.__meovvTestDeferredKind = 'update';
            await interaction.deferUpdate();
        } else if (typeof interaction.deferReply === 'function') {
            interaction.__meovvTestDeferredKind = 'reply';
            await interaction.deferReply(EPHEMERAL);
        }
    } catch {
        interaction.__meovvTestDeferredKind = '';
    }
}

// ใบไม่อยู่ในฐานเครื่องนี้แต่อยู่บนข้อความสาธารณะที่กดมา รับเข้าฐาน
// ก่อนทำขั้นต่อไป ข้อความเฉพาะตัวจะได้ไม่บอกไม่พบทั้งที่ใบอยู่ตรงหน้า
function adoptOrderFromMessage(libs, interaction, ref) {
    try {
        if (libs.testStore.getTestOrder(ref)) return libs.testStore.getTestOrder(ref);
        const parsed = libs.discordSync?.parsePublicTestOrderText
            ? libs.discordSync.parsePublicTestOrderText(interaction?.message?.content || '', ref)
            : null;
        if (!parsed || !parsed.buyerId) return null;
        return libs.testStore.adoptTestOrder({
            ...parsed,
            guildId: interaction.guildId,
            publicChannelId: interaction.channelId || interaction.channel?.id || '',
            publicMessageId: interaction.message?.id || ''
        });
    } catch {
        return null;
    }
}

// สร้างออเดอร์ทดสอบจากรายการยศแรกของเซิร์ฟ (ไม่มีก็ใช้สินค้าทดสอบทั่วไป)
function createTestOrderFor(libs, interaction) {
    const settings = libs.store.getGuildSettings(interaction.guildId);
    const item = (settings.roleShopItems || [])[0];
    return libs.testStore.createTestOrder({
        guildId: interaction.guildId,
        buyerId: interaction.user.id,
        itemTitle: item ? `${item.title} (ทดสอบ)` : 'สินค้าทดสอบ',
        roleId: item?.roleId || '',
        price: item?.price || 0,
        testModeOn: libs.testMode.isTestModeOn(settings),
        // คีย์ประจำการกดครั้งนี้ กดซ้ำหรือบอทรับซ้ำก็ได้ออเดอร์ใบเดิม
        idempotencyKey: interaction.id ? `interaction:${interaction.id}` : ''
    });
}

// ทดสอบซื้อยศ: ใช้รายการยศแรกของเซิร์ฟ ไม่มีรายการก็ใช้ยศจำลอง
// ไม่สนเบอร์รับเงิน/สถานะเปิดร้าน/ยอดกระเป๋าจริง เครดิตทดสอบแยกต่างหาก
function buyTestRoleFor(libs, interaction, roundKey = '') {
    const settings = libs.store.getGuildSettings(interaction.guildId);
    const item = (settings.roleShopItems || [])[0];
    return libs.testStore.buyTestRole({
        guildId: interaction.guildId,
        buyerId: interaction.user.id,
        itemTitle: item ? `${item.title} (ทดสอบ)` : 'ยศทดสอบ (จำลอง)',
        roleId: item?.roleId || '',
        price: item?.price || 0,
        testModeOn: libs.testMode.isTestModeOn(settings),
        idempotencyKey: interaction.id ? `interaction:${interaction.id}` : '',
        roundKey
    });
}

function modal(id, title, fields) {
    return new ModalBuilder().setCustomId(id).setTitle(title).addComponents(
        ...fields.map(f => new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId(f.id).setLabel(f.label)
                .setStyle(f.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
                .setPlaceholder(f.placeholder || '').setRequired(f.required !== false)
                .setMaxLength(f.maxLength || 200)
        ))
    );
}

// ---------- การกระทำร่วม (ปุ่มและคำสั่งทางลัดใช้ตัวเดียวกัน) ----------
function setMode(libs, interaction, on) {
    if (!isGuildManager(interaction)) {
        return { error: '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินของเซิร์ฟนี้เท่านั้นที่เปิด/ปิดโหมดทดสอบได้' };
    }
    const settings = libs.store.saveGuildSettings(interaction.guildId, {
        testMode: on, testModeBy: interaction.user.id
    });
    return { settings };
}

async function handleAction(interaction, libs, action, arg = '') {
    const guildId = interaction.guildId;
    const settings = libs.store.getGuildSettings(guildId);
    const on = libs.testMode.isTestModeOn(settings);
    const manager = isGuildManager(interaction);
    const reply = payload => (interaction.isButton?.() && isEphemeralMessage(interaction.message)
        ? interaction.update(payload).catch(() => interaction.reply({ ...payload, ...EPHEMERAL }))
        : interaction.reply({ ...payload, ...EPHEMERAL }));

    switch (action) {
        case 'panel':
            return reply(panelPayload(libs, interaction));
        case 'on':
        case 'off': {
            const out = setMode(libs, interaction, action === 'on');
            if (out.error) return reply(notePayload('🧪 โหมดทดสอบ', out.error));
            // แผงขายยศสาธารณะต้องตรงสถานะใหม่ทันที ไม่ค้างป้ายโหมดเก่า
            await refreshRoleShopPanels(interaction, out.settings);
            return reply(panelPayload(libs, interaction,
                action === 'on'
                    ? '🟢 เปิดโหมดทดสอบแล้ว เหรียญ/ออเดอร์ทดสอบแยกจากของจริง กดปุ่มด้านล่างเริ่มเทสต์ได้เลย'
                    : '⚪ ปิดโหมดทดสอบแล้ว เหรียญทดสอบที่เหลือใช้ต่อไม่ได้จนกว่าจะเปิดอีกครั้ง'));
        }
        case 'daily': {
            const out = libs.testStore.claimTestDaily({ guildId, userId: interaction.user.id, testModeOn: on });
            return reply(panelPayload(libs, interaction, out.ok
                ? `🎁 รับเหรียญทดสอบแล้ว **+${out.granted}** (ไม่เช็กอายุบัญชี) คงเหลือ **${out.balance}**`
                : `❌ ${out.reason}`));
        }
        case 'pack': {
            const out = libs.testStore.openTestPack({ guildId, userId: interaction.user.id, testModeOn: on });
            if (!out.ok) return reply(panelPayload(libs, interaction, `❌ ${out.reason}`));
            const lines = out.cards.map(c => {
                const rarity = libs.catCards.RARITY_BY_ID[c.rarity];
                return `${rarity.emoji} **${c.name}** · ${rarity.label}${c.pityTriggered ? ' 🎯 การันตี' : ''}`;
            });
            return reply(notePayload('🧪 เปิดซองจำลอง (เหรียญทดสอบ)',
                `${lines.join('\n')}\n\nใช้เหรียญทดสอบ ${out.cost} คงเหลือ **${out.balance}**\n-# การ์ดชุดนี้ไม่เข้าคอลเลกชันจริง และเหรียญแสงดาวจริงไม่ขยับ`));
        }
        case 'order': {
            const out = createTestOrderFor(libs, interaction);
            if (!out.ok) return reply(panelPayload(libs, interaction, `❌ ${out.reason}`));
            const fresh = await syncedFreshOrder(libs, interaction, out.order);
            return reply(orderPayload(fresh,
                resultNote(libs, out, fresh, out.duplicate
                    ? 'มีออเดอร์ทดสอบใบนี้อยู่แล้ว ไม่สร้างใบซ้ำ กดปุ่มด้านล่างเดินขั้นต่อไปได้เลย'
                    : 'สร้างออเดอร์ทดสอบแล้ว กดปุ่มส่งสลิปจำลองเพื่อเดินขั้นต่อไป'),
                libs.discordSync));
        }
        case 'role_buy': {
            // กดรัวปุ่มเดิมได้ใบเดิมหักครั้งเดียว ปุ่มรอบใหม่ในผลลัพธ์ถึงจะเริ่มรอบใหม่
            const out = buyTestRoleFor(libs, interaction, arg === 'new' ? String(interaction.id || '') : '');
            if (!out.ok) return reply(panelPayload(libs, interaction, `❌ ${out.reason}`));
            const order = out.order;
            return reply(notePayload(
                out.duplicate ? '👑 ทดสอบซื้อยศ (ใบเดิม)' : '👑 ทดสอบซื้อยศสำเร็จ (จำลอง)',
                [
                    out.duplicate
                        ? 'กดซ้ำติดกัน ระบบใช้ใบเดิมให้ ไม่หักเครดิตทดสอบซ้ำ'
                        : 'เดินวงซื้อยศครบแล้ว: หักเครดิตทดสอบและจำลองมอบยศให้เรียบร้อย',
                    `**${order.itemTitle}**${order.roleId ? ` · ยศ <@&${order.roleId}> (จำลอง ไม่ได้ให้ยศจริง)` : ' · ยศจำลอง ไม่ได้ให้ยศจริง'}`,
                    `เลขทดสอบ \`${order.ref}\` · หักเครดิตทดสอบ **${out.cost}**${out.credited ? ` (เติมเครดิตทดสอบให้ก่อน ${out.credited} เพราะยอดเดิมไม่พอ)` : ''} · คงเหลือ **${out.balance}**`,
                    '-# เงินจริง กระเป๋าจริง และยศจริงไม่ขยับเลยสักอย่าง'
                ].join('\n'),
                [new ActionRowBuilder().addComponents(
                    btn('meovv_test_role_buy_new', '🔁 ทดสอบซื้อรอบใหม่', ButtonStyle.Primary)
                )]
            ));
        }
        case 'grant_modal': {
            if (!manager) return reply(notePayload('🧪 เติมเหรียญทดสอบ', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'));
            if (!on) return reply(notePayload('🧪 เติมเหรียญทดสอบ', 'โหมดทดสอบยังปิดอยู่ เปิดโหมดก่อนนะ'));
            const payload = notePayload('🧪 เติมเหรียญทดสอบ', 'เลือกสมาชิกที่จะเติมเหรียญทดสอบให้จากเมนูด้านล่าง',
                [new ActionRowBuilder().addComponents(
                    new UserSelectMenuBuilder().setCustomId('meovv_test_grant_user')
                        .setPlaceholder('เลือกสมาชิกในเซิร์ฟเวอร์นี้').setMinValues(1).setMaxValues(1)
                )]);
            return interaction.reply({ ...payload, ...EPHEMERAL });
        }
        case 'approve_modal':
        case 'reject_modal':
            if (!manager) return reply(notePayload('🧪 ตัดสินสลิปทดสอบ', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'));
            return interaction.showModal(modal(
                `meovv_test_decide_modal:${action === 'approve_modal' ? 'approve' : 'reject'}`,
                action === 'approve_modal' ? '✅ อนุมัติสลิปทดสอบ' : '✖️ ปฏิเสธสลิปทดสอบ',
                [{ id: 'ref', label: 'เลขออเดอร์ทดสอบ', placeholder: 'เช่น TEST-ABC123', maxLength: 16 }]
            ));
        case 'slip_modal': {
            // ตรวจใบก่อนเปิดฟอร์ม: ต้องเป็นใบของเซิร์ฟนี้และของผู้กดเอง
            // ไม่เปิดฟอร์มให้กรอกแล้วค่อยบอกตอนส่งว่าใช้ไม่ได้
            const target = adoptOrderFromMessage(libs, interaction, arg);
            if (!target) return reply(notePayload('🧪 ส่งสลิปจำลอง', '❌ ไม่พบออเดอร์ทดสอบนี้'));
            if (String(target.guildId) !== String(guildId)) {
                return reply(notePayload('🧪 ส่งสลิปจำลอง', '❌ ออเดอร์ทดสอบใบนี้ไม่ได้อยู่ในเซิร์ฟเวอร์นี้ กดจากเซิร์ฟเวอร์เจ้าของออเดอร์เท่านั้น'));
            }
            if (String(target.buyerId) !== String(interaction.user.id)) {
                return reply(notePayload('🧪 ส่งสลิปจำลอง', '❌ ออเดอร์ทดสอบนี้ไม่ใช่ของคุณ ส่งสลิปแทนกันไม่ได้'));
            }
            // แผงเก่าสถานะค้าง: ใบเดินไปขั้นอื่นแล้วโชว์สถานะล่าสุดแทนเปิดฟอร์ม
            if (target.status !== 'awaiting_slip') {
                return reply(orderPayload(freshTestOrder(libs, target),
                    'สถานะล่าสุดของออเดอร์ทดสอบใบนี้ตามด้านล่าง', libs.discordSync));
            }
            return interaction.showModal(modal(`meovv_test_slip_modal:${arg}`, `🧾 ส่งสลิปจำลอง ${arg}`, [
                { id: 'note', label: 'ข้อความสลิปจำลอง', placeholder: 'เช่น โอนจำลองยอดตามออเดอร์ (ไม่โอนจริง)', paragraph: true, maxLength: 300 }
            ]));
        }
        case 'decide': {
            const [ref, decision] = arg.split(':');
            if (!manager) return reply(notePayload('🧪 ตัดสินสลิปทดสอบ', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'));
            adoptOrderFromMessage(libs, interaction, ref);
            const out = libs.testStore.decideTestOrder({
                ref, guildId, approve: decision === 'approve',
                actorId: interaction.user.id, testModeOn: on
            });
            if (!out.ok && !out.order) return reply(notePayload('🧪 ตัดสินสลิปทดสอบ', `❌ ${out.reason}`));
            const fresh = await syncedFreshOrder(libs, interaction, out.order);
            return reply(orderPayload(fresh,
                resultNote(libs, out, fresh, decision === 'approve'
                    ? '✅ อนุมัติสลิปทดสอบแล้ว เดินครบวง — ไม่ได้มอบยศ/ของจริงตามกติกาโหมดทดสอบ'
                    : '✖️ ปฏิเสธสลิปทดสอบแล้ว ไม่มีการมอบอะไรทั้งสิ้น'),
                libs.discordSync));
        }
        case 'cancel': {
            adoptOrderFromMessage(libs, interaction, arg);
            const out = libs.testStore.cancelTestOrder({
                ref: arg, guildId, actorId: interaction.user.id,
                isManager: manager, testModeOn: on
            });
            if (!out.ok && !out.order) return reply(notePayload('🧪 ยกเลิกออเดอร์ทดสอบ', `❌ ${out.reason}`));
            const fresh = await syncedFreshOrder(libs, interaction, out.order);
            return reply(orderPayload(fresh,
                resultNote(libs, out, fresh,
                    '🚫 ยกเลิกออเดอร์ทดสอบแล้ว ไม่มีการโอนเงินหรือมอบอะไรทั้งสิ้น'),
                libs.discordSync));
        }
        default:
            return undefined;
    }
}

async function Handle(interaction) {
    const isCommand = interaction.isChatInputCommand?.() && interaction.commandName === 'test_mode';
    const customId = String(interaction.customId || '');
    const isButton = interaction.isButton?.() && customId.startsWith('meovv_test_');
    const isModal = interaction.isModalSubmit?.() && customId.startsWith('meovv_test_');
    const isUserSelect = interaction.isUserSelectMenu?.() && customId === 'meovv_test_grant_user';
    if (!isCommand && !isButton && !isModal && !isUserSelect) return;
    installResponseRouting(interaction);
    if (!interaction.guildId) {
        return interaction.reply({ content: '🧪 โหมดทดสอบใช้ได้เฉพาะในเซิร์ฟเวอร์ Discord เท่านั้น', ...EPHEMERAL }).catch(() => null);
    }
    // ตอบรับทันทีก่อนโหลดระบบ/ซิงก์ข้อความสาธารณะ ยกเว้นปุ่มและเมนูที่
    // ต้องเปิดฟอร์ม เพราะตอบรับก่อนแล้วเปิดฟอร์มไม่ได้
    const opensModal = isUserSelect
        || ['meovv_test_grant', 'meovv_test_approve', 'meovv_test_reject'].includes(customId)
        || customId.startsWith('meovv_test_slip:');
    if (!opensModal) {
        const editInPlace = (isButton || isModal) && isEphemeralMessage(interaction.message);
        await ackInteraction(interaction, editInPlace ? 'update' : 'reply');
    }
    const libs = await loadLibs();
    if (!libs) return interaction.reply({ content: DISABLED_MESSAGE, ...EPHEMERAL }).catch(() => null);

    try {
        if (isUserSelect) {
            if (!isGuildManager(interaction)) {
                return interaction.reply({ ...notePayload('🧪 เติมเหรียญทดสอบ', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'), ...EPHEMERAL });
            }
            const targetId = String(interaction.values?.[0] || '');
            const member = await interaction.guild?.members.fetch(targetId).catch(() => null);
            if (!member || member.user?.bot) {
                return interaction.reply({ ...notePayload('🧪 เติมเหรียญทดสอบ', 'สมาชิกที่เลือกไม่ได้อยู่ในเซิร์ฟเวอร์นี้ หรือเป็นบอท เติมให้ไม่ได้'), ...EPHEMERAL });
            }
            return interaction.showModal(modal(`meovv_test_grant_modal:${targetId}`, '🪙 เติมเหรียญทดสอบให้สมาชิก', [
                { id: 'amount', label: `จำนวนเหรียญทดสอบให้ ${member.user.username}`.slice(0, 45), placeholder: 'เช่น 600', maxLength: 6 }
            ]));
        }
        if (isButton) {
            const map = {
                meovv_test_panel: 'panel', meovv_test_on: 'on', meovv_test_off: 'off',
                meovv_test_daily: 'daily', meovv_test_pack: 'pack', meovv_test_order: 'order',
                meovv_test_role_buy: 'role_buy',
                meovv_test_grant: 'grant_modal', meovv_test_approve: 'approve_modal',
                meovv_test_reject: 'reject_modal'
            };
            if (map[customId]) return handleAction(interaction, libs, map[customId]);
            if (customId === 'meovv_test_role_buy_new') {
                return handleAction(interaction, libs, 'role_buy', 'new');
            }
            if (customId.startsWith('meovv_test_slip:')) {
                return handleAction(interaction, libs, 'slip_modal', customId.slice('meovv_test_slip:'.length));
            }
            if (customId.startsWith('meovv_test_decide:')) {
                return handleAction(interaction, libs, 'decide', customId.slice('meovv_test_decide:'.length));
            }
            if (customId.startsWith('meovv_test_cancel:')) {
                return handleAction(interaction, libs, 'cancel', customId.slice('meovv_test_cancel:'.length));
            }
            return undefined;
        }

        if (isModal) {
            const settings = libs.store.getGuildSettings(interaction.guildId);
            const on = libs.testMode.isTestModeOn(settings);
            const reply = payload => (isEphemeralMessage(interaction.message) && typeof interaction.update === 'function'
                ? interaction.update(payload).catch(() => interaction.reply({ ...payload, ...EPHEMERAL }))
                : interaction.reply({ ...payload, ...EPHEMERAL }));
            if (customId.startsWith('meovv_test_grant_modal')) {
                if (!isGuildManager(interaction)) return reply(notePayload('🧪 เติมเหรียญทดสอบ', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'));
                const targetId = String(customId.split(':')[1] || '');
                const member = /^\d{15,22}$/.test(targetId)
                    ? await interaction.guild?.members.fetch(targetId).catch(() => null) : null;
                if (!member || member.user?.bot) {
                    return reply(notePayload('🧪 เติมเหรียญทดสอบ', 'ไม่พบสมาชิกคนนี้ในเซิร์ฟเวอร์ เติมให้ไม่ได้ เลือกสมาชิกจากเมนูอีกครั้งนะ'));
                }
                const amount = Number(String(interaction.fields.getTextInputValue('amount') || '').replace(/\D/g, ''));
                const out = libs.testStore.grantTestCoins({
                    guildId: interaction.guildId, userId: targetId, amount,
                    actorId: interaction.user.id, testModeOn: on
                });
                return reply(panelPayload(libs, interaction, out.ok
                    ? `🪙 เติมเหรียญทดสอบให้ <@${targetId}> แล้ว **+${out.granted}** คงเหลือ **${out.balance}**`
                    : `❌ ${out.reason}`));
            }
            if (customId.startsWith('meovv_test_slip_modal:')) {
                const ref = customId.slice('meovv_test_slip_modal:'.length);
                adoptOrderFromMessage(libs, interaction, ref);
                const out = libs.testStore.submitTestSlip({
                    ref, guildId: interaction.guildId, buyerId: interaction.user.id,
                    slipNote: interaction.fields.getTextInputValue('note'), testModeOn: on
                });
                if (!out.ok && !out.order) return reply(notePayload('🧪 ส่งสลิปจำลอง', `❌ ${out.reason}`));
                const fresh = await syncedFreshOrder(libs, interaction, out.order);
                return reply(orderPayload(fresh,
                    resultNote(libs, out, fresh,
                        '🧾 รับสลิปจำลองแล้ว แอดมินกดปุ่มอนุมัติ/ปฏิเสธด้านล่างได้เลย'),
                    libs.discordSync));
            }
            if (customId.startsWith('meovv_test_decide_modal:')) {
                if (!isGuildManager(interaction)) return reply(notePayload('🧪 ตัดสินสลิปทดสอบ', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'));
                const decision = customId.slice('meovv_test_decide_modal:'.length);
                const out = libs.testStore.decideTestOrder({
                    ref: interaction.fields.getTextInputValue('ref'),
                    guildId: interaction.guildId,
                    approve: decision === 'approve', actorId: interaction.user.id, testModeOn: on
                });
                if (!out.ok && !out.order) return reply(notePayload('🧪 ตัดสินสลิปทดสอบ', `❌ ${out.reason}`));
                const fresh = await syncedFreshOrder(libs, interaction, out.order);
                return reply(orderPayload(fresh,
                    resultNote(libs, out, fresh, decision === 'approve'
                        ? '✅ อนุมัติสลิปทดสอบแล้ว — ไม่ได้มอบยศ/ของจริง'
                        : '✖️ ปฏิเสธสลิปทดสอบแล้ว'),
                    libs.discordSync));
            }
            return undefined;
        }

        // คำสั่งทางลัด: ทุกตัวพาไปแผง/การกระทำเดียวกับปุ่ม
        const sub = interaction.options.getSubcommand();
        if (sub === 'panel' || !sub) return handleAction(interaction, libs, 'panel');
        if (['on', 'off', 'daily', 'pack', 'order'].includes(sub)) return handleAction(interaction, libs, sub);
        const settings = libs.store.getGuildSettings(interaction.guildId);
        const on = libs.testMode.isTestModeOn(settings);
        if (sub === 'give') {
            if (!isGuildManager(interaction)) {
                return interaction.reply({ ...notePayload('🧪 เติมเหรียญทดสอบ', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'), ...EPHEMERAL });
            }
            const target = interaction.options.getUser('สมาชิก', true);
            const targetMember = await interaction.guild?.members.fetch(target.id).catch(() => null);
            if (!targetMember || target.bot) {
                return interaction.reply({ ...notePayload('🧪 เติมเหรียญทดสอบ', 'สมาชิกที่เลือกไม่ได้อยู่ในเซิร์ฟเวอร์นี้ หรือเป็นบอท เติมให้ไม่ได้'), ...EPHEMERAL });
            }
            const out = libs.testStore.grantTestCoins({
                guildId: interaction.guildId, userId: target.id,
                amount: interaction.options.getInteger('จำนวน', true),
                actorId: interaction.user.id, testModeOn: on
            });
            return interaction.reply({
                ...panelPayload(libs, interaction, out.ok
                    ? `🪙 เติมเหรียญทดสอบให้ <@${target.id}> แล้ว **+${out.granted}** คงเหลือ **${out.balance}**`
                    : `❌ ${out.reason}`),
                ...EPHEMERAL
            });
        }
        if (sub === 'slip') {
            const out = libs.testStore.submitTestSlip({
                ref: interaction.options.getString('เลขออเดอร์', true),
                guildId: interaction.guildId,
                buyerId: interaction.user.id,
                slipNote: interaction.options.getString('ข้อความสลิป') || '',
                testModeOn: on
            });
            const fresh = out.order
                ? await syncedFreshOrder(libs, interaction, out.order)
                : null;
            return interaction.reply({
                ...(fresh
                    ? orderPayload(fresh,
                        resultNote(libs, out, fresh, '🧾 รับสลิปจำลองแล้ว'),
                        libs.discordSync)
                    : notePayload('🧪 ส่งสลิปจำลอง', `❌ ${out.reason}`)),
                ...EPHEMERAL
            });
        }
        if (sub === 'approve' || sub === 'reject') {
            return handleAction(interaction, libs, 'decide',
                `${interaction.options.getString('เลขออเดอร์', true)}:${sub}`);
        }
        if (sub === 'cancel') {
            return handleAction(interaction, libs, 'cancel',
                interaction.options.getString('เลขออเดอร์', true));
        }
        return undefined;
    } catch (err) {
        console.error(`[TestMode] ❌ ${err.message}`);
        const payload = { content: DISABLED_MESSAGE, ...EPHEMERAL };
        try {
            return await interaction.reply(payload);
        } catch {
            if (interaction.replied || interaction.deferred) {
                return await interaction.followUp(payload).catch(() => undefined);
            }
            return undefined;
        }
    }
}

// แผงหลักกดโหมดทดสอบครั้งเดียวเห็นแผงเลย ไม่ส่งปุ่มกลางทางให้กดซ้ำ
async function showPanel(interaction) {
    await ackInteraction(interaction, 'reply');
    const libs = await loadLibs();
    if (!libs) return interaction.reply({ content: DISABLED_MESSAGE, ...EPHEMERAL }).catch(() => null);
    return interaction.reply({ ...panelPayload(libs, interaction), ...EPHEMERAL });
}

// อุ่นระบบตั้งแต่บอทเริ่ม ปุ่มเปิดฟอร์มตอบรับด้วยการเปิดฟอร์มเอง
// ตอบรับก่อนไม่ได้ ระบบจึงต้องพร้อมก่อนการกดครั้งแรกหลังรีสตาร์ท
void loadLibs();

module.exports = { Handle, commands, panelPayload, showPanel, adoptOrderFromMessage, orderPayload, publicOrderPayload, syncPublicTestOrderMessage, classifyDiscordFetchError, freshTestOrder, isEphemeralMessage, loadLibs, getSharedStoreManager, isGuildManager, setRoleShopPanelRefresher };
