// TestMode — แผงควบคุมโหมดจำลองประจำเซิร์ฟเวอร์ (ปุ่มเป็นทางหลัก)
// เปิดแผงจากปุ่มบนแผงร้านยศ / ปุ่มในร้าน /store หรือคำสั่ง /โหมดจำลอง (ทางลัด)
// คำสั่งเก่า /test_mode ยังลงทะเบียนไว้เป็นตัวชี้ทาง กดแล้วตอบบอกชื่อใหม่
// พร้อมปุ่มเปิดแผง ไม่หายเงียบ คนที่จำชื่อเก่าไว้จะได้ไม่คิดว่าบอทพัง
// ทุกอย่างกดปุ่มทำได้: เปิด/ปิดโหมด เติมเหรียญจำลอง รับรายวัน เปิดซองจำลอง
// สร้างออเดอร์จำลอง ส่งสลิปจำลอง อนุมัติ/ปฏิเสธ — ไม่ต้องพิมพ์คำสั่ง
// ตรรกะและความปลอดภัยอยู่ใน lib/testMode.js ไฟล์นี้เป็นชั้น Discord อย่างเดียว
// เหรียญ/ออเดอร์จำลองแยกจากของจริงทั้งหมด อนุมัติสลิปจำลองไม่มอบยศ/ของจริง
const path = require('path');
const {
    SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder,
    ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle,
    MessageFlags, PermissionFlagsBits, UserSelectMenuBuilder
} = require('discord.js');

const ROOT_DIR = path.join(__dirname, '..', '..');
const BOT_DIR = path.join(__dirname, '..');
// กติการวมค่าตั้งค่ากลางตัวเดียวกับแผงหลักและเว็บ ค่าว่างไม่ทับค่าจริง
const guildSettingsMerge = require('../../lib/guildSettingsMerge.cjs');
const EPHEMERAL = { flags: MessageFlags.Ephemeral };
// ภาพหัวแผงลูกเต๋ากับรูปย่อแมวเคลื่อนไหวต้นฉบับจาก Google Noto
// Animated Emoji สัญญาอนุญาต CC BY 4.0 เครดิตอยู่ท้ายแผงหลัก
// และ docs/ASSET-REGISTRY.md ไม่ได้สร้างรูปเอง ไม่ได้แก้ไฟล์ต้นฉบับ
const SIMULATED_PANEL_IMAGE_URL =
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f3b2/512.gif';
const SIMULATED_PANEL_THUMBNAIL_URL =
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f431/512.gif';
const ANIMATED_EMOJI_CREDIT =
    'อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) สัญญาอนุญาต CC BY 4.0';
const DISABLED_MESSAGE = '🧪 แผงโหมดจำลองปิดอยู่แป๊บหนึ่ง (โหลดไม่สำเร็จ) อย่างอื่นของบอทยังใช้ได้ปกติ รอสักครู่แล้วลองกดอีกที จะลองโหลดใหม่ให้เอง';

let libsPromise = null;
let libsError = null;
let libsRetryAt = 0;
// ระบบพร้อมใช้แล้วหรือยัง ปุ่มที่ต้องเปิดฟอร์มตอบรับด้วยการเปิดฟอร์มเอง
// ตอบรับก่อนไม่ได้ ถ้าระบบยังโหลดไม่เสร็จแล้วรอโหลดก่อนเปิดฟอร์ม
// เกินสามวินาที Discord บอกโต้ตอบล้มเหลวทั้งที่กดครั้งที่สองใช้ได้
// ทางนั้นจึงเปิดฟอร์มทันทีแล้วตรวจใบตอนส่งฟอร์มแทน
let libsReadyValue = null;
function loadLibs() {
    // โหลดพลาดครั้งเดียว (ไฟล์ฐานข้อมูลล็อกชั่วคราว ฯลฯ) ห้ามปิดแผงถาวร
    // รอสิบห้าวินาทีแล้วลองใหม่เอง ไม่ต้องรีสตาร์ทบอท
    if (!libsPromise && Date.now() < libsRetryAt) return Promise.resolve(null);
    if (!libsPromise) {
        libsPromise = (async () => {
            const [testMode, storeLib, catCards, discordSync, panelDedupe, animatedEmoji] = await Promise.all([
                import('../../lib/testMode.js'),
                import('../../lib/store.js'),
                import('../../lib/catCards.js'),
                import('../../lib/discordSync.js'),
                import('../../lib/panelDedupe.js'),
                import('../../lib/animatedEmoji.js')
            ]);
            // ค่าตั้งค่าเซิร์ฟเวอร์ต้องอยู่โฟลเดอร์เดียวกับที่แผงขายยศอ่าน
            // (guild_settings.json) และร้านในแชทใช้ตัดสินโหมดจำลอง
            // เส้นทางสัมพัทธ์ยึดรากโปรเจกต์เสมอ ไม่ยึด cwd ของโปรเซส
            // ไม่งั้นบอทที่ fork ด้วย cwd = bot/ กับตัวที่เริ่มจากรากโปรเจกต์
            // จะเปิด cat_cards.db คนละไฟล์ กดครั้งเดียวเกิดออเดอร์สองใบ
            // และปุ่มเฉพาะตัวของอีกโปรเซสจะบอกไม่พบออเดอร์
            const dataDir = testMode.resolveTestDataDir({
                configured: process.env.MEOVV_XM_DATA_DIR,
                baseDir: ROOT_DIR,
                fallbackDir: path.join(BOT_DIR, 'XM_DATA')
            });
            // ตั้งค่า/รีเฟรชแผงร้านในห้องหน้าร้านสำเร็จ กวาดข้อความ
            // ออเดอร์จำลองซ้ำเก่าในห้องนั้นต่อเลยทุกครั้ง
            panelDedupe.setShopPanelSweepHook?.((channel, botId) =>
                sweepShopTestOrderDuplicates(
                    channel, channel?.client || { user: { id: botId } }));
            return {
                testMode,
                discordSync,
                panelDedupe,
                animatedEmoji,
                catCards,
                store: storeLib.createStoreManager(ROOT_DIR, BOT_DIR, { dataDir }),
                testStore: testMode.createTestModeStore({ dbPath: path.join(dataDir, 'cat_cards.db') })
            };
        })().catch(err => {
            libsError = err;
            libsPromise = null;
            libsRetryAt = Date.now() + 15000;
            console.error(`[TestMode] ❌ ปิดแผงโหมดจำลองชั่วคราว จะลองโหลดใหม่เองใน 15 วินาที: ${err.message}`);
            return null;
        });
    }
    return libsPromise.then(libs => {
        if (libs) libsReadyValue = libs;
        return libs;
    });
}

// เทสต์เท่านั้น: แกล้งว่าระบบยังโหลดไม่เสร็จตอนกดปุ่มเปิดฟอร์ม
function __setLibsReadyForTest(value) {
    libsReadyValue = value || null;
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

// ค่าตั้งค่าเซิร์ฟเวอร์ชุดเดียวกับเว็บและแผงขายยศ: บอทหลักฉีดตัวอ่าน
// จากโฮสต์เข้ามาให้ แผงจำลองจะได้ไม่นับยศเป็นศูนย์ทั้งที่เว็บมีรายการอยู่
// เพราะเดิมไฟล์นี้อ่าน store ของตัวเองอย่างเดียว ตัวอ่านคืนค่าตรง ๆ หรือ
// คืนคำสัญญาก็ได้ ค่าที่ได้แคชไว้สั้น ๆ โหลดไม่ทันหรือโหลดพังใช้ store
// เดิมเป็นสำรอง แผงยังเปิดได้เสมอไม่ค้างรอโฮสต์
const GUILD_SETTINGS_CACHE_MS = 5000;
// โชว์แผงก่อน รอโฮสต์แค่ช่วงสั้น ๆ พอให้ค่าชุดเดียวมาทันรอบปกติ
// เดิมรอถึง 9 วินาทีก่อนโชว์แผง โฮสต์ช้าเพราะสแกนห้องกู้รายการ
// หรือ RPC หมดเวลา คนกดเห็นวงหมุนนานแล้วแผงยังโชว์ศูนย์จากค่า
// สำรอง และไม่มีใครแก้แผงตามหลังโฮสต์ตอบครบ รายการเลยค้างศูนย์
// ตอนนี้โชว์ชุดที่ดีที่สุดที่มีก่อน โฮสต์ตอบทีหลังแล้วตัวเลขต่าง
// ค่อยแก้แผงใบเดิมตามให้เอง งานหนักทั้งหมดทำหลังตอบรับปุ่ม
const GUILD_SETTINGS_WAIT_MS = 1500;
let guildSettingsProvider = null;
const guildSettingsCache = new Map();
function setGuildSettingsProvider(fn) {
    guildSettingsProvider = typeof fn === 'function' ? fn : null;
    guildSettingsCache.clear();
}
function unwrapGuildSettings(value) {
    if (!value || typeof value !== 'object') return null;
    if (value.settings && typeof value.settings === 'object'
        && value.roleShopItems === undefined && value.testMode === undefined) {
        return value.settings;
    }
    return value;
}
function refreshGuildSettingsFromHost(guildId, waitMs = GUILD_SETTINGS_WAIT_MS) {
    const id = String(guildId || '');
    if (!guildSettingsProvider || !id) return Promise.resolve(null);
    const cached = guildSettingsCache.get(id);
    if (cached?.pending) {
        return Promise.race([
            cached.pending,
            new Promise(resolve => setTimeout(() => resolve(null), waitMs))
        ]);
    }
    // ค่าที่เพิ่งอ่านมาสด ๆ ใช้ต่อเลย ไม่สั่งโฮสต์สแกนห้องกู้รายการ
    // ใหม่ทุกครั้งที่กดรีเฟรช เดิมแคชมีไว้แต่ไม่เคยใช้ตัดสินตรงนี้
    // กดรัว ๆ เลยกลายเป็นงานสแกนซ้อนกันและแผงตอบช้าทุกครั้ง
    if (cached?.settings && Date.now() - cached.at <= GUILD_SETTINGS_CACHE_MS) {
        return Promise.resolve(cached.settings);
    }
    let result;
    try {
        result = guildSettingsProvider(id);
    } catch (err) {
        console.error(`[TestMode] อ่านค่าตั้งค่าเซิร์ฟเวอร์จากโฮสต์ไม่สำเร็จ: ${err.message}`);
        return Promise.resolve(null);
    }
    if (!result || typeof result.then !== 'function') {
        const settings = unwrapGuildSettings(result);
        if (settings) guildSettingsCache.set(id, { settings, at: Date.now() });
        return Promise.resolve(settings);
    }
    const pending = result.then(value => {
        const raw = unwrapGuildSettings(value);
        // คำตอบว่างรอบเดียวห้ามลบรายการที่รู้อยู่แล้วออกจากแคช
        const settings = raw
            ? guildSettingsMerge.mergeGuildSettings(
                raw, guildSettingsCache.get(id)?.settings || {})
            : null;
        // คำตอบว่างหรือโหลดพังห้ามลบค่าดีล่าสุดที่เคยเห็น แผงต้องโชว์
        // ชุดเดิมต่อ ไม่ตกไปศูนย์เพราะโฮสต์สะดุดรอบเดียว
        if (settings) guildSettingsCache.set(id, { settings, at: Date.now() });
        else if (guildSettingsCache.get(id)?.pending) {
            const prev = guildSettingsCache.get(id);
            guildSettingsCache.set(id, { settings: prev.settings || null, at: prev.at || 0 });
        }
        return settings || guildSettingsCache.get(id)?.settings || null;
    }).catch(err => {
        console.error(`[TestMode] อ่านค่าตั้งค่าเซิร์ฟเวอร์จากโฮสต์ไม่สำเร็จ: ${err.message}`);
        const prev = guildSettingsCache.get(id);
        if (prev) guildSettingsCache.set(id, { settings: prev.settings || null, at: prev.at || 0 });
        return prev?.settings || null;
    });
    guildSettingsCache.set(id, {
        settings: cached?.settings || null, at: cached?.at || 0, pending
    });
    return Promise.race([
        pending,
        new Promise(resolve => setTimeout(() => resolve(null), waitMs))
    ]);
}
// ค่าที่ใช้จริงทุกจุดในไฟล์นี้: รวมค่าจากโฮสต์กับ store เดิมด้วย
// กติกากลาง ค่าว่างจากโฮสต์ (รายการยศว่าง เบอร์ว่าง) ห้ามทับค่าจริง
// ใน store เดิม เดิมกระจายทับตรง ๆ โฮสต์ตอบว่างครั้งเดียวแผงจำลอง
// นับยศเป็นศูนย์ทั้งที่แผงขายยศกับเว็บเห็นรายการครบ
function guildSettingsFor(libs, guildId) {
    const id = String(guildId || '');
    const fallback = libs?.store?.getGuildSettings
        ? libs.store.getGuildSettings(id) : {};
    if (!guildSettingsProvider || !id) return fallback || {};
    const cached = guildSettingsCache.get(id);
    if (!cached?.settings || Date.now() - cached.at > GUILD_SETTINGS_CACHE_MS) {
        void refreshGuildSettingsFromHost(id);
    }
    const host = guildSettingsCache.get(id)?.settings;
    if (!host) return fallback || {};
    return guildSettingsMerge.mergeGuildSettings(host, fallback || {});
}
async function refreshRoleShopPanels(interaction, settings) {
    if (!roleShopPanelRefresher || !interaction?.guild) return;
    try {
        await roleShopPanelRefresher(interaction.guild, settings);
    } catch (err) {
        console.error(`[TestMode] รีเฟรชแผงขายยศหลังสลับโหมดจำลองไม่สำเร็จ: ${err.message}`);
    }
}

const SIMULATED_COMMAND_NAME = 'โหมดจำลอง';
const LEGACY_COMMAND_NAME = 'test_mode';
// ชื่อคำสั่งย่อยภาษาไทยคือชื่อหลัก ชื่ออังกฤษเดิมยังรับได้เผื่อ Discord
// ส่งคำสั่งเก่าที่ค้างแคชมา จะได้ไม่พังเงียบ
const SUBCOMMAND_ALIASES = {
    'เปิดแผง': 'panel', panel: 'panel',
    'เปิด': 'on', on: 'on',
    'ปิด': 'off', off: 'off',
    'เติมเหรียญ': 'give', give: 'give',
    'รายวัน': 'daily', daily: 'daily',
    'เปิดซอง': 'pack', pack: 'pack',
    'ออเดอร์': 'order', order: 'order',
    'ส่งสลิป': 'slip', slip: 'slip',
    'อนุมัติ': 'approve', approve: 'approve',
    'ปฏิเสธ': 'reject', reject: 'reject',
    'ยกเลิก': 'cancel', cancel: 'cancel'
};

const commands = [
    new SlashCommandBuilder().setName(SIMULATED_COMMAND_NAME)
        .setDescription('🧪 เปิดแผงควบคุมโหมดจำลองของเซิร์ฟเวอร์นี้ (กดปุ่มทำได้ครบ)')
        .addSubcommand(s => s.setName('เปิดแผง').setDescription('เปิดแผงควบคุมโหมดจำลอง'))
        .addSubcommand(s => s.setName('เปิด').setDescription('เปิดโหมดจำลอง (เจ้าของเซิร์ฟเวอร์/แอดมิน)'))
        .addSubcommand(s => s.setName('ปิด').setDescription('ปิดโหมดจำลอง (เจ้าของเซิร์ฟเวอร์/แอดมิน)'))
        .addSubcommand(s => s.setName('เติมเหรียญ').setDescription('เติมเหรียญจำลองให้สมาชิก (แอดมิน)')
            .addUserOption(o => o.setName('สมาชิก').setDescription('สมาชิกที่จะเติมเหรียญจำลองให้').setRequired(true))
            .addIntegerOption(o => o.setName('จำนวน').setDescription('จำนวนเหรียญจำลอง').setRequired(true).setMinValue(1).setMaxValue(100000)))
        .addSubcommand(s => s.setName('รายวัน').setDescription('รับเหรียญจำลองรายวัน (ไม่เช็กอายุบัญชี)'))
        .addSubcommand(s => s.setName('เปิดซอง').setDescription('เปิดซองจำลองด้วยเหรียญจำลอง การ์ดไม่เข้าคอลเลกชันจริง'))
        .addSubcommand(s => s.setName('ออเดอร์').setDescription('สร้างออเดอร์จำลอง ไม่โอนเงินจริง'))
        .addSubcommand(s => s.setName('ส่งสลิป').setDescription('ส่งสลิปจำลองให้ออเดอร์จำลอง')
            .addStringOption(o => o.setName('เลขออเดอร์').setDescription('เลขออเดอร์จำลอง เช่น TEST-ABC123').setRequired(true))
            .addStringOption(o => o.setName('ข้อความสลิป').setDescription('ข้อความสลิปจำลอง').setRequired(false)))
        .addSubcommand(s => s.setName('อนุมัติ').setDescription('อนุมัติสลิปจำลอง (แอดมิน ไม่มอบยศ/ของจริง)')
            .addStringOption(o => o.setName('เลขออเดอร์').setDescription('เลขออเดอร์จำลอง').setRequired(true)))
        .addSubcommand(s => s.setName('ปฏิเสธ').setDescription('ปฏิเสธสลิปจำลอง (แอดมิน)')
            .addStringOption(o => o.setName('เลขออเดอร์').setDescription('เลขออเดอร์จำลอง').setRequired(true)))
        .addSubcommand(s => s.setName('ยกเลิก').setDescription('ยกเลิกออเดอร์จำลองของตัวเอง')
            .addStringOption(o => o.setName('เลขออเดอร์').setDescription('เลขออเดอร์จำลอง').setRequired(true))),
    // ตัวชี้ทางจากชื่อเก่า: กดแล้วบอกชื่อใหม่พร้อมปุ่มเปิดแผงทันที
    // ไม่ทำงานแทนเงียบ ๆ และไม่หายไปเฉย ๆ
    new SlashCommandBuilder().setName(LEGACY_COMMAND_NAME)
        .setDescription('ย้ายไปคำสั่ง /โหมดจำลอง แล้ว กดคำสั่งนี้เพื่อเปิดแผงโหมดจำลอง')
        .addSubcommand(s => s.setName('panel').setDescription('ย้ายไป /โหมดจำลอง เปิดแผง แล้ว'))
];

function isGuildManager(interaction) {
    return Boolean(
        (interaction.guild && interaction.guild.ownerId === interaction.user.id)
        || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
    );
}

// ปุ่มทุกใบมีอิโมจิสำรองติดตัวตั้งแต่ประกอบ เซิร์ฟเวอร์มีอิโมจิกำหนดเอง
// เคลื่อนไหวตัวแปลงจะเปลี่ยนให้ตอนส่ง เซิร์ฟเวอร์ยังไม่มีปุ่มก็ไม่เปล่า
const BUTTON_FALLBACK_EMOJI = [
    ['meovv_test_decide:', null], // แยกอนุมัติ/ปฏิเสธจากค่าท้ายรหัส
    ['meovv_test_slip', '👀'], ['meovv_test_cancel', '✖️'],
    ['meovv_test_off', '⏹️'], ['meovv_test_on', '▶️'],
    ['meovv_test_daily', '🎁'], ['meovv_test_pack', '✨'],
    ['meovv_test_order', '🧾'], ['meovv_test_role_buy', '👑'],
    ['meovv_test_grant', '🪙'], ['meovv_test_approve', '✅'],
    ['meovv_test_reject', '✖️'], ['meovv_test_panel', '🔄'],
    ['meovv_setup_phone', '💳'], ['cp:home:', '⬅️']
];
function fallbackEmojiFor(id) {
    const text = String(id || '');
    if (text.startsWith('meovv_test_decide:')) {
        return text.endsWith(':reject') ? '✖️' : '✅';
    }
    const hit = BUTTON_FALLBACK_EMOJI.find(([prefix, emoji]) =>
        emoji && (text === prefix || text.startsWith(prefix)));
    return hit ? hit[1] : '';
}
const btn = (id, label, style = ButtonStyle.Secondary, disabled = false) => {
    const button = new ButtonBuilder().setCustomId(id).setLabel(label)
        .setStyle(style).setDisabled(disabled);
    const emoji = fallbackEmojiFor(id);
    if (emoji) button.setEmoji(emoji);
    return button;
};
const backRow = () => new ActionRowBuilder().addComponents(
    btn('meovv_test_panel', 'กลับไปแผงจำลอง', ButtonStyle.Primary)
);

// ---------- แผงหลัก: สถานะชัด ปุ่มครบ ----------
function panelPayload(libs, interaction, note = '') {
    const guildId = interaction.guildId;
    const settings = guildSettingsFor(libs, guildId);
    const on = libs.testMode.isTestModeOn(settings);
    const manager = isGuildManager(interaction);
    const balance = libs.testStore.getTestBalance(guildId, interaction.user.id);
    const hasPhone = /^0[689]\d{8}$/.test(String(settings.walletPhone || ''))
        && settings.walletPhone !== '0800000000';
    // นับเฉพาะรายการยศที่ขายได้จริงชุดเดียวกับแผงขายยศและแผงหลัก
    // รายการค้างที่ใช้ไม่ได้ห้ามทำให้ตัวเลขนับเกินของจริง
    const items = guildSettingsMerge.roleShopItemsOf(settings);

    const embed = new EmbedBuilder()
        .setColor(on ? 0x22c55e : 0x94a3b8)
        .setTitle('🧪 แผงควบคุมโหมดจำลอง')
        .setDescription([
            note,
            `สถานะโหมดจำลอง: **${on ? '🟢 เปิดอยู่' : '⚪ ปิดอยู่'}**${on && settings.testModeBy ? ` (เปิดโดย <@${settings.testModeBy}>)` : ''}`,
            `เหรียญจำลองของคุณในเซิร์ฟนี้: **${balance}** เหรียญ (แยกจากเหรียญแสงดาวจริง แลกเงินจริงไม่ได้)`,
            `เบอร์รับเงินร้านยศ: **${hasPhone ? '🟢 ตั้งแล้ว' : '🔴 ยังไม่ตั้ง'}** · รายการยศที่ขาย: **${items.length} รายการ**`,
            on
                ? 'กดปุ่มด้านล่างทำได้เลย: ซื้อยศจำลองด้วยเครดิตจำลอง (ร้านปิดหรือกระเป๋าจริงเป็นศูนย์ก็ได้) รับเหรียญรายวัน เปิดซองจำลอง สร้างออเดอร์จำลอง'
                : manager
                    ? 'กด **เปิดโหมดจำลอง** เพื่อเริ่มใช้ เหรียญ/ออเดอร์จำลองแยกจากของจริงทั้งหมด'
                    : 'โหมดจำลองยังปิดอยู่ เจ้าของเซิร์ฟเวอร์หรือแอดมินกดเปิดให้ก่อนนะ',
            '-# ออเดอร์จำลองอนุมัติแล้วก็ไม่มอบยศ/ของจริง · ปิดโหมดเมื่อไรเหรียญจำลองใช้ต่อไม่ได้ทันที'
        ].filter(Boolean).join('\n'))
        .setImage(SIMULATED_PANEL_IMAGE_URL)
        .setThumbnail(SIMULATED_PANEL_THUMBNAIL_URL)
        .setFooter({ text: ANIMATED_EMOJI_CREDIT })
        .setTimestamp();

    const rows = [
        new ActionRowBuilder().addComponents(
            btn(on ? 'meovv_test_off' : 'meovv_test_on',
                on ? 'ปิดโหมดจำลอง' : 'เปิดโหมดจำลอง',
                on ? ButtonStyle.Danger : ButtonStyle.Success, !manager),
            btn('meovv_test_daily', 'รับเหรียญจำลองรายวัน', ButtonStyle.Primary, !on),
            btn('meovv_test_pack', 'เปิดซองจำลอง', ButtonStyle.Primary, !on),
            btn('meovv_test_order', 'สร้างออเดอร์จำลอง', ButtonStyle.Primary, !on)
        ),
        new ActionRowBuilder().addComponents(
            btn('meovv_test_role_buy', 'ซื้อยศจำลอง (เครดิตจำลอง)', ButtonStyle.Success, !on),
            btn('meovv_test_grant', 'เติมเหรียญให้สมาชิก', ButtonStyle.Secondary, !on || !manager),
            btn('meovv_test_approve', 'อนุมัติสลิปจำลอง', ButtonStyle.Success, !on || !manager),
            btn('meovv_test_reject', 'ปฏิเสธสลิปจำลอง', ButtonStyle.Danger, !on || !manager),
            btn('meovv_test_panel', 'รีเฟรชสถานะ')
        )
    ];
    if (!hasPhone) {
        rows.push(new ActionRowBuilder().addComponents(
            btn('meovv_setup_phone', 'ตั้งเบอร์รับเงินร้านยศ', ButtonStyle.Primary, !manager)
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
        buttons.push(btn(`meovv_test_slip:${order.ref}`, 'ส่งสลิปจำลอง', ButtonStyle.Primary));
    }
    if (actions.includes('approve')) {
        buttons.push(btn(`meovv_test_decide:${order.ref}:approve`, 'อนุมัติ (แอดมิน)', ButtonStyle.Success));
    }
    if (actions.includes('reject')) {
        buttons.push(btn(`meovv_test_decide:${order.ref}:reject`, 'ปฏิเสธ (แอดมิน)', ButtonStyle.Danger));
    }
    if (actions.includes('cancel')) {
        buttons.push(btn(`meovv_test_cancel:${order.ref}`, 'ยกเลิกออเดอร์จำลอง', ButtonStyle.Secondary));
    }
    return buttons.length ? [new ActionRowBuilder().addComponents(...buttons)] : [];
}

function orderPayload(order, note = '', sync = null) {
    const statusText = sync?.testOrderStatusLabel
        ? sync.testOrderStatusLabel(order.status)
        : ({
            awaiting_slip: '⏳ รอส่งสลิปจำลอง',
            slip_submitted: '🧾 ส่งสลิปจำลองแล้ว รอแอดมินตัดสิน',
            approved_test: '✅ อนุมัติแล้ว (จำลอง ไม่มอบยศ/ของจริง)',
            rejected_test: '✖️ ปฏิเสธแล้ว (จำลอง)',
            cancelled_test: '🚫 ยกเลิกแล้ว (จำลอง)'
        }[order.status] || 'กำลังทำอยู่ (จำลอง)');
    return notePayload(
        `🧪 ออเดอร์จำลอง \`${order.ref}\``,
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

// ข้อความออเดอร์จำลองในห้องสาธารณะ: ใบเดียวประจำออเดอร์ แก้ข้อความเดิม
// ทุกขั้น (สร้าง/ส่งสลิป/อนุมัติ/ปฏิเสธ/ยกเลิก) สถานะเก่าจะได้ไม่ค้างในห้อง
function publicOrderPayload(libs, order, guild = null) {
    const sync = libs?.discordSync;
    const content = sync?.buildPublicTestOrderText
        ? sync.buildPublicTestOrderText(order)
        : `🧪 ออเดอร์จำลอง \`${order.ref}\` · ${order.itemTitle}`;
    const payload = {
        content,
        components: orderActionRow(order, sync),
        allowedMentions: /^\d{15,22}$/.test(String(order.buyerId || ''))
            ? { users: [String(order.buyerId)] }
            : { parse: [] }
    };
    // ปุ่มอนุมัติ/ปฏิเสธใบสาธารณะต้องใช้อิโมจิกำหนดเองเคลื่อนไหว
    // ประจำเซิร์ฟเวอร์ เดิมทางส่งตรงไม่ผ่านตัวแปลง ปุ่มเลยไม่มีอิโมจิ
    // กำหนดเองทั้งที่ตารางจับคู่มีครบแล้ว
    if (guild?.emojis && libs?.animatedEmoji?.applyGuildShopEmojiToPayload) {
        libs.animatedEmoji.applyGuildShopEmojiToPayload(payload, guild.emojis);
    }
    return payload;
}

// แคชอิโมจิว่างทั้งที่เซิร์ฟเวอร์อัปโหลดไว้แล้ว ดึงรายการจริงก่อนประกอบ
async function preparePublicOrderPayload(libs, order, guild = null) {
    if (guild?.emojis?.fetch && !(guild.emojis.cache?.size > 0)) {
        await guild.emojis.fetch().catch(() => null);
    }
    return publicOrderPayload(libs, order, guild);
}

const publicSyncLocks = new Map();
// เรียงคิวต่อเลขอ้างอิง ตัวซิงก์สถานะกับตัวกวาดใบซ้ำใช้คิวเดียวกัน
// จะได้ไม่แก้/ลบข้อความใบเดียวกันชนกันตอนกดพร้อมกันหลายทาง
function syncPublicTestOrderMessageLock(ref, fn) {
    const lockKey = String(ref || '');
    if (!lockKey) return Promise.resolve({ ok: false });
    const previous = publicSyncLocks.get(lockKey) || Promise.resolve();
    const run = previous.catch(() => null).then(fn);
    publicSyncLocks.set(lockKey, run);
    run.finally(() => {
        if (publicSyncLocks.get(lockKey) === run) publicSyncLocks.delete(lockKey);
    }).catch(() => null);
    return run;
}
function syncPublicTestOrderMessage(libs, interaction, order, fallbackChannel = null) {
    // กดสร้างพร้อมกันสองทางต้องโพสต์ข้อความสาธารณะใบเดียว:
    // ทางที่มาทีหลังอ่านสถานะล่าสุดก่อนตัดสินใจ
    if (!order?.ref) return Promise.resolve({ ok: false });
    return syncPublicTestOrderMessageLock(order.ref, () =>
        syncPublicTestOrderMessageInner(libs, interaction, order, fallbackChannel))
        .then(async result => {
            // หน้าร้านซิงก์แล้วแจ้งห้องแจ้งเตือนกับ DM ต่อทุกครั้ง
            // สร้าง ส่งสลิป ตัดสิน ยกเลิก ใช้ทางเดียวกันหมด ตัวแจ้ง
            // กันซ้ำต่อสถานะเอง หน้าร้านซิงก์พลาดก็ยังแจ้งอีกสองที่
            await notifyTestOrder(libs, interaction, result?.order || order)
                .catch(() => null);
            return result;
        });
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
        return `สถานะล่าสุดของออเดอร์จำลองใบนี้คือ ${label}`;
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

// ข้อความแผงแบบใหม่ไม่มี content เปล่า ข้อความอยู่ในคอมโพเนนต์
// เดิมค้นเฉพาะ content เลยหาใบเดิมไม่เจอ โพสต์ซ้ำใบที่สองทุกครั้ง
// ที่ฐานข้อมูลยังไม่รู้เลขข้อความ ต้องอ่านข้อความทุกชั้นของข้อความ
function messageAllText(message) {
    const parts = [String(message?.content || '')];
    const walk = node => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) { node.forEach(walk); return; }
        const raw = typeof node.toJSON === 'function' ? node.toJSON() : node;
        if (!raw || typeof raw !== 'object') return;
        for (const key of ['content', 'title', 'description', 'custom_id', 'customId', 'label', 'value', 'name']) {
            if (typeof raw[key] === 'string') parts.push(raw[key]);
        }
        if (Array.isArray(raw.components)) walk(raw.components);
        if (Array.isArray(raw.fields)) walk(raw.fields);
        if (raw.accessory) walk(raw.accessory);
        if (raw.data && typeof raw.data === 'object') walk(raw.data);
    };
    walk(message?.embeds || []);
    walk(message?.components || []);
    return parts.join('\n');
}

function botIdOf(client, channel) {
    return String(client?.user?.id || channel?.client?.user?.id || '');
}

// ข้อความที่สแกนเจอในห้องจะลบได้ต้องพิสูจน์ว่าเป็นของบอทตัวนี้เอง
// ผู้เขียนไม่ชัดหรือเป็นคนอื่น ห้ามแตะเด็ดขาด ต่างจากใบที่เพิ่งส่งเอง
function isScannedOwnBotMessage(message, client, channel) {
    const botId = botIdOf(client, channel);
    return Boolean(botId) && String(message?.author?.id || '') === botId;
}

// สแกนประวัติห้องแบบไล่หน้า เดิมอ่านแค่ห้าสิบข้อความล่าสุด ใบซ้ำเก่า
// ที่อยู่ลึกกว่านั้นเลยไม่เคยเจอและค้างสถานะเก่าในห้องหน้าร้านตลอด
// อ่านไม่ได้โยนออกไปให้ผู้เรียกตัดสิน ไม่คืนรายการว่างให้เดาว่าห้องว่าง
async function scanChannelMessages(libs, channel, maxPages = 10) {
    if (libs?.panelDedupe?.scanChannelMessages) {
        return libs.panelDedupe.scanChannelMessages(channel, { maxPages });
    }
    if (!channel?.messages?.fetch) {
        const err = new Error('อ่านประวัติห้องนี้ไม่ได้');
        err.code = 50001;
        throw err;
    }
    const found = [];
    const seen = new Set();
    let before;
    for (let page = 0; page < maxPages; page += 1) {
        const batch = await channel.messages.fetch({
            limit: 100, ...(before ? { before } : {})
        });
        if (!batch) {
            const err = new Error('อ่านประวัติห้องนี้ไม่ได้');
            err.code = 50001;
            throw err;
        }
        const values = typeof batch.values === 'function'
            ? [...batch.values()] : (Array.isArray(batch) ? batch : []);
        let added = 0;
        for (const message of values) {
            if (!message?.id || seen.has(String(message.id))) continue;
            seen.add(String(message.id));
            added += 1;
            found.push(message);
        }
        const oldest = values.at(-1);
        if (!oldest || values.length < 100 || added === 0) break;
        before = oldest.id;
    }
    return found;
}

// เลขใบจากข้อความออเดอร์จำลองรูปแบบที่ระบบโพสต์เองเท่านั้น
// ข้อความที่แค่พูดถึงเลขใบไม่นับ จะได้ไม่ลบข้อความอื่นของบอทหรือของคน
function scannedTestOrderRef(libs, message, client, channel) {
    const botId = botIdOf(client, channel);
    if (!botId || String(message?.author?.id || '') !== botId) return '';
    if (libs?.panelDedupe?.botTestOrderRef) {
        return libs.panelDedupe.botTestOrderRef(message, botId);
    }
    const text = messageAllText(message);
    const ref = text.match(/ออเดอร์จำลอง\s*`(TEST-[A-Z0-9]+)`/)?.[1] || '';
    if (!ref) return '';
    const hasStatusLine = text.split('\n').some(line => line.trim().startsWith('สถานะ:'));
    return hasStatusLine || text.includes(`meovv_test_slip:${ref}`)
        || text.includes(`meovv_test_cancel:${ref}`)
        || text.includes(`meovv_test_decide:${ref}:`) ? ref : '';
}

// ค้นข้อความสาธารณะเลขใบเดียวกันในห้อง: บอทอีกเครื่องอาจโพสต์ใบนี้
// ไปแล้วแต่ฐานข้อมูลเครื่องนี้ไม่รู้ เจอแล้วใช้ใบนั้น ไม่โพสต์ใบที่สอง
// ไล่หน้าค้นจนลึกพอ ใบซ้ำเก่าเกินห้าสิบข้อความล่าสุดก็เจอ
async function findPublicOrderMessages(channel, ref, client, libs = null) {
    if (!channel?.messages?.fetch || !ref) return [];
    let list;
    try {
        list = await scanChannelMessages(libs, channel, 10);
    } catch {
        return [];
    }
    return list
        .filter(message => scannedTestOrderRef(libs, message, client, channel) === ref)
        .sort((a, b) => {
            try { return BigInt(a.id) < BigInt(b.id) ? -1 : 1; } catch { return 0; }
        });
}

// ลบใบซ้ำของบอทเองตามรายการที่วางแผนไว้ ตรวจผู้เขียนซ้ำก่อนลบทุกใบ
async function deleteOwnDuplicateMessages(messages, client, channel) {
    let removed = 0;
    for (const message of messages) {
        if (!isScannedOwnBotMessage(message, client, channel)) continue;
        if (typeof message.delete !== 'function') continue;
        const deleted = await message.delete().then(() => true).catch(() => false);
        if (deleted) removed += 1;
    }
    return removed;
}

// หลังแก้ใบหลักให้ตรงสถานะจริงแล้ว กวาดใบซ้ำเลขใบเดียวกันในห้องทิ้ง
// เดิมทางแก้ข้อความเดิมไม่เคยลบใบซ้ำ ใบหนึ่งยกเลิกแล้วอีกใบเลยยังค้าง
// รอส่งสลิปอยู่ สแกนพลาดก็ไม่ทำให้การซิงก์หลักพัง รอบหน้าเก็บต่อได้
async function cleanupDuplicateOrderMessages(libs, client, channel, order, keeperId) {
    try {
        const messages = await scanChannelMessages(libs, channel, 5);
        const byId = new Map(messages.map(message => [String(message.id), message]));
        const plan = libs?.panelDedupe?.planTestOrderMessageSweep
            ? libs.panelDedupe.planTestOrderMessageSweep(messages, {
                botUserId: botIdOf(client, channel), orders: [order]
            })
            : null;
        const group = plan?.groups?.find(item => item.ref === order.ref);
        const deleteIds = (group?.deleteIds || [])
            .filter(id => String(id) !== String(keeperId));
        return await deleteOwnDuplicateMessages(
            deleteIds.map(id => byId.get(String(id))).filter(Boolean), client, channel);
    } catch (err) {
        // อ่านประวัติไม่ได้เพราะสิทธิ์/ห้องหาย ตัวซิงก์หลักตัดสินไปแล้ว
        // ไม่ต้องบ่นซ้ำทุกขั้น รอบเปิดแผง/ตั้งค่าจะกวาดให้อีกครั้ง
        if (classifyDiscordFetchError(err) === 'unknown') {
            console.error(`[TestMode] กวาดข้อความออเดอร์จำลองซ้ำไม่สำเร็จ: ${err.message}`);
        }
        return 0;
    }
}

// แจ้งออเดอร์จำลองอีกสองที่ ห้องแจ้งเตือนของเซิร์ฟและ DM ผู้ซื้อ
// เดิมมีเฉพาะข้อความหน้าร้าน แอดมินไม่เห็นใบที่รอตัดสินในห้องแจ้งเตือน
// และผู้ซื้อไม่รู้สถานะเปลี่ยน ห้องแจ้งเตือนใช้ใบเดียวแก้เดิมทุกสถานะ
// DM ส่งครั้งเดียวต่อสถานะ ทั้งสองทางค้นใบเดิมก่อนส่ง ไม่โพสต์ซ้ำ
// ไม่ทักซ้ำ ส่งไม่ได้บันทึกเหตุผลไว้ ไม่เงียบ
const testOrderNotifyLocks = new Map();
const testOrderAlertDone = new Set();
const testOrderDmDone = new Set();
const testOrderNotifyLogged = new Set();

function testOrderStatusText(libs, order) {
    return libs?.discordSync?.testOrderStatusLabel
        ? libs.discordSync.testOrderStatusLabel(order.status)
        : order.status;
}

function alertOrderPayload(libs, order, guild = null) {
    const base = publicOrderPayload(libs, order, guild);
    return {
        ...base,
        content: `${base.content}\n-# ห้องแจ้งเตือนออเดอร์จำลอง กดปุ่มตัดสินจากใบนี้ได้เลย`
    };
}

function dmOrderPayload(libs, order) {
    return {
        content: [
            `🧪 **ออเดอร์จำลอง \`${order.ref}\`**`,
            `**${order.itemTitle}**${order.price ? ` · ฿${order.price}` : ''}`,
            `สถานะ: **${testOrderStatusText(libs, order)}**`,
            '-# ออเดอร์จำลอง ไม่โอนเงินจริง ไม่มอบยศ/ของจริง เดินขั้นต่อไปจากปุ่มในห้องหน้าร้านหรือแผงโหมดจำลอง'
        ].join('\n'),
        allowedMentions: { parse: [] }
    };
}

function logTestOrderNotifyOnce(key, message) {
    if (testOrderNotifyLogged.has(key)) return;
    testOrderNotifyLogged.add(key);
    console.warn(message);
}

async function notifyTestOrderAlert(libs, client, order) {
    const doneKey = `${order.ref}:${order.status}`;
    if (testOrderAlertDone.has(doneKey)) return 'duplicate';
    const settings = guildSettingsFor(libs, order.guildId);
    const candidates = [settings.paymentLogChannelId,
        settings.adminAlertChannelId, settings.setupRoomIds?.alerts]
        .map(id => String(id || '').trim())
        .filter(id => /^\d{15,22}$/.test(id));
    const channelId = candidates.find(id => id !== String(order.publicChannelId || ''));
    if (!channelId) {
        if (candidates.length) {
            // ห้องแจ้งเตือนคือห้องหน้าร้านห้องเดียวกัน ใบหน้าร้านคือใบแจ้งแล้ว
            testOrderAlertDone.add(doneKey);
            return 'same-room';
        }
        logTestOrderNotifyOnce(`alert-none:${doneKey}`,
            `[TestMode] แจ้งออเดอร์จำลอง ${order.ref} เข้าห้องแจ้งเตือนไม่ได้: เซิร์ฟนี้ยังไม่ได้ตั้งห้องแจ้งเตือน`);
        return 'no-channel';
    }
    let channel = null;
    try {
        channel = client?.channels?.fetch
            ? await client.channels.fetch(channelId) : null;
    } catch (err) {
        logTestOrderNotifyOnce(`alert-fetch:${doneKey}`,
            `[TestMode] แจ้งออเดอร์จำลอง ${order.ref} เข้าห้องแจ้งเตือนไม่ได้: เปิดห้องที่ตั้งไว้ไม่สำเร็จ (${err.message})`);
        return 'unavailable';
    }
    if (!channel?.isTextBased?.() || String(channel.guildId || '') !== String(order.guildId)) {
        logTestOrderNotifyOnce(`alert-wrong:${doneKey}`,
            `[TestMode] แจ้งออเดอร์จำลอง ${order.ref} เข้าห้องแจ้งเตือนไม่ได้: ห้องที่ตั้งไว้ไม่อยู่ในเซิร์ฟเจ้าของออเดอร์หรือส่งข้อความไม่ได้`);
        return 'unavailable';
    }
    // ค้นใบเดิมในห้องก่อน อ่านประวัติไม่ได้ห้ามโพสต์แทน ใบเดิมอาจอยู่
    // ตรงนั้นแต่บอทมองไม่เห็น โพสต์แทนคือใบซ้ำทันที
    let existing = null;
    try {
        const messages = await scanChannelMessages(libs, channel, 5);
        existing = messages.find(message =>
            scannedTestOrderRef(libs, message, client, channel) === order.ref) || null;
    } catch (err) {
        logTestOrderNotifyOnce(`alert-scan:${doneKey}`,
            `[TestMode] แจ้งออเดอร์จำลอง ${order.ref} เข้าห้องแจ้งเตือนไม่ได้: อ่านประวัติห้องไม่ได้ (${err.message}) ไม่โพสต์แทนกันใบซ้ำ`);
        return 'unavailable';
    }
    testOrderAlertDone.add(doneKey);
    try {
        if (channel.guild?.emojis?.fetch && !(channel.guild.emojis.cache?.size > 0)) {
            await channel.guild.emojis.fetch().catch(() => null);
        }
        if (existing && typeof existing.edit === 'function') {
            await existing.edit(alertOrderPayload(libs, order, channel.guild));
            return 'edited';
        }
        await channel.send(alertOrderPayload(libs, order, channel.guild));
        return 'sent';
    } catch (err) {
        testOrderAlertDone.delete(doneKey);
        console.warn(`[TestMode] แจ้งออเดอร์จำลอง ${order.ref} เข้าห้องแจ้งเตือนไม่สำเร็จ: ${err.message}`);
        return 'failed';
    }
}

// DM ใบเดียวต่อสถานะ ตัวกันซ้ำเดิมอยู่แค่ในหน่วยความจำกับค้นประวัติ
// ก่อนส่ง บอทเริ่มใหม่หน่วยความจำหาย สองโปรเซสค้นพร้อมกันก่อนใครส่ง
// ก็ทักซ้ำสองใบ ตอนนี้จองสิทธิ์ส่งลงฐานข้อมูลไฟล์เดียวกับออเดอร์จำลอง
// ก่อนส่งจริง ตัวที่จองไม่ได้รอผลของตัวที่จอง ไม่ส่งแข่งกัน
// ค้น DM เดิมก่อนจองเหมือนเดิม เจอแล้วบันทึกว่าส่งแล้วลงฐานด้วย
// รอบหลังค้นประวัติไม่เจอเพราะใบอยู่ลึกเกินที่ค้น ก็ยังไม่ทักซ้ำ
// ส่งแล้วค้นซ้ำอีกครั้ง เผื่อบอทอีกเครื่องคนละฐานข้อมูลส่งใบเดียวกัน
// ตัดหน้า เก็บใบแรกสุดไว้ ลบใบซ้ำของบอทเองที่เหลือทิ้ง
const dmNoticeDbs = new Map();
function dmNoticeDb(libs) {
    const dbPath = String(libs?.testStore?.dbPath || '');
    if (!dbPath || dbPath === ':memory:' || dbPath.startsWith('file:')) return null;
    if (dmNoticeDbs.has(dbPath)) return dmNoticeDbs.get(dbPath);
    try {
        const { DatabaseSync } = require('node:sqlite');
        const db = new DatabaseSync(dbPath);
        db.exec('PRAGMA busy_timeout = 5000;');
        try { db.exec('PRAGMA journal_mode = WAL;'); } catch { /* ใช้โหมดเดิมต่อได้ */ }
        db.exec(`CREATE TABLE IF NOT EXISTS test_order_dm_notices (
            ref TEXT NOT NULL,
            status TEXT NOT NULL,
            buyer_id TEXT NOT NULL DEFAULT '',
            state TEXT NOT NULL DEFAULT 'sending',
            claim_id TEXT NOT NULL DEFAULT '',
            message_id TEXT NOT NULL DEFAULT '',
            claimed_at INTEGER NOT NULL DEFAULT 0,
            sent_at INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (ref, status)
        )`);
        dmNoticeDbs.set(dbPath, db);
        return db;
    } catch (err) {
        logTestOrderNotifyOnce(`dm-db:${dbPath}`,
            `[TestMode] เปิดฐานข้อมูลกัน DM ซ้ำไม่สำเร็จ จะกันซ้ำด้วยประวัติ DM อย่างเดียวรอบนี้: ${err.message}`);
        return null;
    }
}

// ชื่อสถานะเว็บกับ Discord ต่างกันแต่คือขั้นเดียวกัน เว็บเรียกสถานะจบ
// delivered ส่วนที่นี่เรียก approved_test / delivered_test เดิมตัวจอง
// เช็กชื่อเดียวเป๊ะ เว็บทักไปก่อนแล้วที่นี่ไม่เห็น เลยทักใบที่สองตาม
// แปลงเป็นชื่อขั้นกลางชุดเดียวกับ lib/simulatedDmNotice.js ทุกทาง
const DM_STATUS_GROUPS = {
    awaiting: ['awaiting', 'awaiting_slip', 'pending_payment'],
    slip_submitted: ['slip_submitted', 'pending_review'],
    approved: ['approved', 'approved_test', 'delivered_test', 'delivered', 'paid'],
    rejected: ['rejected', 'rejected_test'],
    cancelled: ['cancelled', 'cancelled_test'],
    expired: ['expired', 'expired_test']
};
const DM_STATUS_TO_GROUP = {};
for (const [group, names] of Object.entries(DM_STATUS_GROUPS)) {
    for (const name of names) DM_STATUS_TO_GROUP[name] = group;
}
function dmNoticeStatus(status) {
    const clean = String(status || '').trim().toLowerCase();
    return DM_STATUS_TO_GROUP[clean] || clean;
}
function dmNoticeEquivalents(status) {
    const group = dmNoticeStatus(status);
    return DM_STATUS_GROUPS[group] || [group].filter(Boolean);
}

function dmNoticeRow(db, order) {
    if (!db) return null;
    try {
        const equivalents = dmNoticeEquivalents(order.status);
        const marks = equivalents.map(() => '?').join(', ');
        const rows = db.prepare(
            `SELECT status, state, claim_id, message_id, claimed_at
             FROM test_order_dm_notices WHERE ref = ? AND status IN (${marks})`
        ).all(order.ref, ...equivalents);
        // แถวส่งแล้วของชื่อสถานะไหนก็ตามคือทักไปแล้ว ห้ามทักซ้ำ
        return rows.find(row => row.state === 'sent') || rows[0] || null;
    } catch {
        return null;
    }
}

function recordDmNoticeSent(db, order, messageId = '') {
    if (!db) return;
    try {
        db.prepare(`INSERT INTO test_order_dm_notices
            (ref, status, buyer_id, state, claim_id, message_id, claimed_at, sent_at)
            VALUES (?, ?, ?, 'sent', 'history', ?, ?, ?)
            ON CONFLICT(ref, status) DO UPDATE SET
                state = 'sent', message_id = excluded.message_id,
                sent_at = excluded.sent_at`)
            .run(order.ref, dmNoticeStatus(order.status),
                String(order.buyerId || ''),
                String(messageId || ''), Date.now(), Date.now());
    } catch { /* บันทึกไม่ได้ยังกันซ้ำด้วยประวัติ DM รอบหน้าได้ */ }
}

const DM_STATUS_LABEL_FALLBACK = {
    awaiting_slip: '⏳ รอส่งสลิปจำลอง',
    slip_submitted: '🧾 ส่งสลิปจำลองแล้ว รอแอดมินตัดสิน',
    approved_test: '✅ อนุมัติแล้ว (จำลอง ไม่มอบยศ/ของจริง)',
    rejected_test: '✖️ ปฏิเสธแล้ว (จำลอง)',
    cancelled_test: '🚫 ยกเลิกแล้ว (จำลอง)',
    delivered_test: '📦 ส่งจำลองแล้ว (ไม่มอบยศ/ของจริง)',
    expired_test: '⌛ หมดอายุแล้ว (จำลอง)'
};

function isDmOrderMessage(libs, message, client, channel, order) {
    if (!isScannedOwnBotMessage(message, client, channel)) return false;
    const text = messageAllText(message);
    // DM จากเว็บเป็นใบฝังคนละรูปแบบ ไม่มีหัวออเดอร์จำลองแบบที่นี่
    // แต่มีเลขใบกับคำสถานะจำลองของขั้นเดียวกัน เจอแล้วถือว่าทักแล้ว
    if (!text.includes(`ออเดอร์จำลอง \`${order.ref}\``)) {
        if (!text.includes(order.ref)) return false;
        const group = dmNoticeStatus(order.status);
        if (group === 'approved') {
            return /อนุมัติสลิปจำลอง|ส่งจำลองแล้ว/.test(text);
        }
        if (group === 'slip_submitted') {
            return /ส่งสลิปจำลองแล้ว/.test(text);
        }
        return false;
    }
    const labels = new Set([
        testOrderStatusText(libs, order),
        DM_STATUS_LABEL_FALLBACK[order.status]
    ].filter(Boolean));
    return [...labels].some(label => text.includes(`สถานะ: **${label}**`));
}

// ค้น DM เดิมใบเดียวกัน เจอใบแรกหยุดค้นได้เลยไม่ต้องไล่ทั้งประวัติ
// ค้นหลังส่งต้องเก็บทุกใบที่ซ้ำ จึงไล่ต่อจนครบหน้าที่กำหนด
async function findDmOrderMessages(libs, dmChannel, client, order,
    { maxPages = 5, stopAtFirst = false } = {}) {
    const matches = [];
    if (!dmChannel?.messages?.fetch) return matches;
    let before;
    for (let page = 0; page < maxPages; page += 1) {
        const batch = await dmChannel.messages.fetch({
            limit: 100, ...(before ? { before } : {})
        });
        if (!batch) throw new Error('อ่านประวัติ DM ไม่ได้');
        const values = typeof batch.values === 'function'
            ? [...batch.values()] : (Array.isArray(batch) ? batch : []);
        for (const message of values) {
            if (isDmOrderMessage(libs, message, client, dmChannel, order)) {
                matches.push(message);
                if (stopAtFirst) return matches;
            }
        }
        const oldest = values.at(-1);
        if (!oldest || values.length < 100) break;
        before = oldest.id;
    }
    return matches;
}

async function notifyTestOrderDm(libs, interaction, client, order, options = {}) {
    const doneKey = `${order.ref}:${dmNoticeStatus(order.status)}`;
    if (testOrderDmDone.has(doneKey)) return 'duplicate';
    if (!/^\d{15,22}$/.test(String(order.buyerId || ''))) return 'no-buyer';
    let user = interaction?.user?.id === String(order.buyerId)
        && (typeof interaction.user.send === 'function'
            || typeof interaction.user.createDM === 'function')
        ? interaction.user : null;
    if (!user && client?.users?.fetch) {
        user = await client.users.fetch(order.buyerId).catch(() => null);
    }
    if (!user || (typeof user.send !== 'function' && typeof user.createDM !== 'function')) {
        logTestOrderNotifyOnce(`dm-none:${doneKey}`,
            `[TestMode] ทัก DM ออเดอร์จำลอง ${order.ref} ไม่ได้: หาผู้ซื้อไม่เจอ`);
        return 'unavailable';
    }
    let dmChannel = null;
    if (typeof user.createDM === 'function') {
        dmChannel = await user.createDM().catch(() => null);
    }
    const db = dmNoticeDb(libs);
    // บันทึกว่าส่งแล้วอยู่ในฐาน บอทเริ่มใหม่ก็ไม่ทักซ้ำแม้ค้นประวัติไม่เจอ
    if (dmNoticeRow(db, order)?.state === 'sent') {
        testOrderDmDone.add(doneKey);
        return 'duplicate';
    }
    // ค้น DM เดิมสถานะเดียวกันก่อนส่ง เจอแล้วบันทึกกันซ้ำลงฐานทันที
    const scanHistory = async stopAtFirst => {
        if (!dmChannel?.messages?.fetch) return [];
        return findDmOrderMessages(libs, dmChannel, client, order,
            { maxPages: 5, stopAtFirst });
    };
    try {
        const already = await scanHistory(true);
        if (already.length) {
            recordDmNoticeSent(db, order, already[0].id);
            testOrderDmDone.add(doneKey);
            return 'duplicate';
        }
    } catch {
        // อ่านประวัติ DM ไม่ได้ ยังส่งได้ ตัวจองในฐานกันสองทางส่งแข่งกันอยู่
    }
    // จองสิทธิ์ส่งในฐานก่อนส่งจริง สองทางเรียกพร้อมกันตัวเดียวได้ส่ง
    // อีกตัวรอผล ถ้าตัวแรกส่งสำเร็จตัวหลังไม่ส่งซ้ำ ถ้าตัวแรกพลาด
    // หรือค้างนานเกินกำหนด ตัวหลังรับช่วงส่งแทนได้ ไม่หายเงียบ
    const claimId = `dm:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
    if (db) {
        const waitMs = Number(options.claimWaitMs ?? 20000);
        const pollMs = Math.max(10, Number(options.claimPollMs ?? 250));
        const staleMs = Number(options.staleClaimMs ?? 90000);
        const deadline = Date.now() + waitMs;
        let claimed = false;
        while (!claimed) {
            const row = dmNoticeRow(db, order);
            if (!row) {
                try {
                    const inserted = db.prepare(`INSERT INTO test_order_dm_notices
                        (ref, status, buyer_id, state, claim_id, claimed_at)
                        VALUES (?, ?, ?, 'sending', ?, ?)
                        ON CONFLICT(ref, status) DO NOTHING`)
                        .run(order.ref, dmNoticeStatus(order.status),
                            String(order.buyerId || ''), claimId, Date.now());
                    claimed = Number(inserted.changes) > 0;
                } catch {
                    claimed = true; // ฐานสะดุดรอบนี้ ส่งต่อดีกว่าผู้ซื้อไม่รู้สถานะ
                }
                if (claimed) break;
            } else if (row.state === 'sent') {
                testOrderDmDone.add(doneKey);
                return 'duplicate';
            } else if (row.state === 'failed'
                || Date.now() - Number(row.claimed_at || 0) > staleMs) {
                // ตัวก่อนอาจส่งไปแล้วแต่ตายก่อนบันทึก ค้น DM ก่อนรับช่วงต่อ
                try {
                    const already = await scanHistory(true);
                    if (already.length) {
                        recordDmNoticeSent(db, order, already[0].id);
                        testOrderDmDone.add(doneKey);
                        return 'duplicate';
                    }
                } catch { /* ค้นไม่ได้ รับช่วงต่อตามตัวจองที่ค้างอยู่ */ }
                try {
                    const taken = db.prepare(`UPDATE test_order_dm_notices
                        SET state = 'sending', claim_id = ?, claimed_at = ?,
                            buyer_id = ?, message_id = ''
                        WHERE ref = ? AND status = ? AND claim_id = ?
                            AND claimed_at = ?`)
                        .run(claimId, Date.now(), String(order.buyerId || ''),
                            order.ref, row.status || dmNoticeStatus(order.status),
                            row.claim_id, row.claimed_at);
                    claimed = Number(taken.changes) > 0;
                } catch {
                    claimed = true;
                }
                if (claimed) break;
            }
            if (Date.now() >= deadline) {
                logTestOrderNotifyOnce(`dm-in-progress:${doneKey}`,
                    `[TestMode] DM ออเดอร์จำลอง ${order.ref} อีกทางกำลังส่งอยู่ ไม่ส่งซ้ำแข่งกัน`);
                return 'duplicate';
            }
            await new Promise(resolve => setTimeout(resolve, pollMs));
        }
    }
    testOrderDmDone.add(doneKey);
    let sentMessage = null;
    try {
        if (dmChannel && typeof dmChannel.send === 'function') {
            sentMessage = await dmChannel.send(dmOrderPayload(libs, order));
        } else {
            sentMessage = await user.send(dmOrderPayload(libs, order));
        }
    } catch (err) {
        testOrderDmDone.delete(doneKey);
        if (db) {
            try {
                db.prepare(`UPDATE test_order_dm_notices SET state = 'failed'
                    WHERE ref = ? AND claim_id = ?`)
                    .run(order.ref, claimId);
            } catch { /* รอบหน้าตัวจองค้างจะถูกรับช่วงต่อเอง */ }
        }
        console.warn(`[TestMode] ทัก DM ออเดอร์จำลอง ${order.ref} ไม่สำเร็จ: ${err.message} ผู้ซื้ออาจปิด DM ไว้`);
        return 'failed';
    }
    if (db) {
        try {
            db.prepare(`UPDATE test_order_dm_notices
                SET state = 'sent', message_id = ?, sent_at = ?
                WHERE ref = ? AND claim_id = ?`)
                .run(String(sentMessage?.id || ''), Date.now(),
                    order.ref, claimId);
        } catch { /* ประวัติ DM ยังกันซ้ำรอบหน้าได้ */ }
    }
    // บอทอีกเครื่องคนละฐานข้อมูลอาจส่งใบเดียวกันตัดหน้า ตัวจองในฐาน
    // เครื่องนี้มองไม่เห็น ค้นหลังส่งแล้วเหลือใบแรกสุดใบเดียว
    try {
        const matches = await scanHistory(false);
        if (matches.length > 1) {
            const sorted = [...matches].sort((a, b) => {
                try { return BigInt(a.id) < BigInt(b.id) ? -1 : 1; } catch { return 0; }
            });
            const keeper = sorted[0];
            let ownDeleted = false;
            for (const extra of sorted.slice(1)) {
                if (!isScannedOwnBotMessage(extra, client, dmChannel)) continue;
                if (typeof extra.delete !== 'function') continue;
                const deleted = await extra.delete()
                    .then(() => true).catch(() => false);
                if (deleted && String(extra.id) === String(sentMessage?.id || '')) {
                    ownDeleted = true;
                }
            }
            if (ownDeleted) {
                recordDmNoticeSent(db, order, keeper.id);
                return 'duplicate';
            }
        }
    } catch { /* ค้นหลังส่งไม่ได้ ใบที่ส่งไปแล้วยังอยู่ครบ */ }
    return 'sent';
}

// เทสต์เท่านั้น: ล้างตัวกันซ้ำในหน่วยความจำ แกล้งบอทเริ่มใหม่
function __resetNotifyMemoryForTest() {
    testOrderAlertDone.clear();
    testOrderDmDone.clear();
    testOrderNotifyLogged.clear();
}

// แจ้งครบสองที่ เรียงคิวต่อใบ สถานะขยับระหว่างแจ้งอ่านใบล่าสุดก่อน
function notifyTestOrder(libs, interactionOrClient, order) {
    if (!libs || !order?.ref) return Promise.resolve({ alert: 'skipped', dm: 'skipped' });
    const previous = testOrderNotifyLocks.get(order.ref) || Promise.resolve();
    const run = previous.catch(() => null).then(async () => {
        const fresh = freshTestOrder(libs, order);
        if (!fresh?.ref || !fresh.guildId) return { alert: 'skipped', dm: 'skipped' };
        const interaction = interactionOrClient?.user ? interactionOrClient : null;
        const client = interaction?.client || interactionOrClient;
        const alert = await notifyTestOrderAlert(libs, client, fresh)
            .catch(err => {
                console.warn(`[TestMode] แจ้งออเดอร์จำลอง ${fresh.ref} เข้าห้องแจ้งเตือนไม่สำเร็จ: ${err.message}`);
                return 'failed';
            });
        const dm = await notifyTestOrderDm(libs, interaction, client, fresh)
            .catch(err => {
                console.warn(`[TestMode] ทัก DM ออเดอร์จำลอง ${fresh.ref} ไม่สำเร็จ: ${err.message}`);
                return 'failed';
            });
        return { alert, dm };
    });
    testOrderNotifyLocks.set(order.ref, run);
    run.finally(() => {
        if (testOrderNotifyLocks.get(order.ref) === run) {
            testOrderNotifyLocks.delete(order.ref);
        }
    }).catch(() => null);
    return run;
}

const sweepLocks = new Map();
function withChannelSweepLock(channelId, fn) {
    const key = String(channelId || '');
    const previous = sweepLocks.get(key) || Promise.resolve();
    const run = previous.catch(() => null).then(fn);
    sweepLocks.set(key, run);
    run.finally(() => {
        if (sweepLocks.get(key) === run) sweepLocks.delete(key);
    }).catch(() => null);
    return run;
}

// ใบหลักต้องแก้ไหม: สถานะบนข้อความไม่ตรงฐานข้อมูล หรือปุ่มทำรายการ
// ไม่ตรงสถานะ (ใบปิดแล้วยังมีปุ่มส่งสลิปค้าง ใบเปิดอยู่ปุ่มหาย)
function keeperNeedsEdit(libs, group, keeperMessage, order) {
    if (group.needsEdit) return true;
    const text = messageAllText(keeperMessage);
    const actions = libs?.discordSync?.testOrderActions
        ? libs.discordSync.testOrderActions(order.status) : [];
    const hasSlipButton = text.includes(`meovv_test_slip:${order.ref}`);
    const hasCancelButton = text.includes(`meovv_test_cancel:${order.ref}`);
    const hasDecideButton = text.includes(`meovv_test_decide:${order.ref}:`);
    return hasSlipButton !== actions.includes('slip')
        || hasCancelButton !== actions.includes('cancel')
        || hasDecideButton !== (actions.includes('approve') || actions.includes('reject'));
}

/**
 * กวาดข้อความออเดอร์จำลองซ้ำเก่าทั้งห้องหน้าร้าน
 * เรียกตอนเปิดแผงโหมดจำลอง ตอนตั้งค่า และตอนรีเฟรชแผงร้าน
 * ออเดอร์ใบเดียวกันเหลือข้อความสาธารณะใบเดียว ใบหลักแก้ให้ตรงสถานะ
 * จริงก่อน แล้วใบซ้ำของบอทเองที่เหลือค่อยถูกลบ แก้ใบหลักไม่สำเร็จ
 * ไม่ลบใบซ้ำต่อ ข้อความของสมาชิกไม่แตะเลยสักใบ
 */
function sweepPublicTestOrderDuplicates(libs, clientOrInteraction, channel, options = {}) {
    if (!channel?.id) return Promise.resolve({ ok: false, removed: 0, groups: 0 });
    return withChannelSweepLock(channel.id, () =>
        sweepPublicTestOrderDuplicatesInner(libs, clientOrInteraction, channel, options));
}

async function sweepPublicTestOrderDuplicatesInner(libs, clientOrInteraction, channel, { maxPages = 10 } = {}) {
    const client = clientOrInteraction?.client || clientOrInteraction;
    const result = {
        ok: false, scanned: 0, groups: 0, edited: 0, removed: 0, failed: 0
    };
    try {
        if (!libs?.testStore || !channel?.isTextBased?.() || !channel.guildId) return result;
        if (!botIdOf(client, channel)) return result;
        // ใบค้างเกินเวลาปิดเป็นหมดอายุก่อน ใบหลักจะได้แก้เป็นสถานะจบ
        // ไม่ค้างรอสลิปทั้งที่ไม่มีใครเดินขั้นต่อได้แล้ว
        let expiredRefs = [];
        try {
            expiredRefs = libs.testStore.expireStaleTestOrders?.()?.expired || [];
        } catch { /* กวาดต่อได้ */ }
        const messages = await scanChannelMessages(libs, channel, maxPages);
        result.scanned = messages.length;
        const orders = libs.testStore.listTestOrdersForGuild
            ? libs.testStore.listTestOrdersForGuild(channel.guildId)
            : [];
        const plan = libs.panelDedupe?.planTestOrderMessageSweep
            ? libs.panelDedupe.planTestOrderMessageSweep(messages, {
                botUserId: botIdOf(client, channel), orders
            })
            : { groups: [] };
        const byId = new Map(messages.map(message => [String(message.id), message]));
        result.groups = plan.groups.length;
        for (const group of plan.groups) {
            // เรียงคิวกับตัวซิงก์สถานะของใบเดียวกัน จะได้ไม่แก้ชนกัน
            // ระหว่างกวาดกับกดส่งสลิป/ยกเลิกพร้อมกัน
            const outcome = await syncPublicTestOrderMessageLock(group.ref, async () => {
                const keeper = byId.get(group.keeperId);
                if (!keeper || !isScannedOwnBotMessage(keeper, client, channel)) {
                    return { failed: true };
                }
                const order = freshTestOrder(libs, { ref: group.ref });
                const known = order?.ref === group.ref && order?.guildId
                    && String(order.guildId) === String(channel.guildId) ? order : null;
                if (known) {
                    if (keeperNeedsEdit(libs, group, keeper, known)) {
                        if (typeof keeper.edit !== 'function') return { failed: true };
                        const edited = await keeper.edit(await preparePublicOrderPayload(libs, known, channel.guild))
                            .then(() => true).catch(() => false);
                        if (!edited) return { failed: true };
                        result.edited += 1;
                    }
                    // ฐานข้อมูลต้องชี้ใบหลักที่เก็บไว้จริงก่อนลบใบซ้ำ
                    // ไม่งั้นรอบซิงก์หน้าไปแก้ใบที่หายแล้วโพสต์ซ้อนกลับมา
                    if (String(known.publicMessageId || '') !== group.keeperId
                        || String(known.publicChannelId || '') !== String(channel.id)) {
                        const repointed = libs.testStore.repointTestOrderPublicMessage
                            ? libs.testStore.repointTestOrderPublicMessage(
                                group.ref, channel.id, group.keeperId,
                                { expectedMessageId: known.publicMessageId || '' })
                            : { ok: false };
                        if (!repointed.ok) return { failed: true };
                    }
                }
                const removed = await deleteOwnDuplicateMessages(
                    group.deleteIds.map(id => byId.get(String(id))).filter(Boolean),
                    client, channel);
                return { removed };
            });
            if (outcome?.failed) result.failed += 1;
            result.removed += outcome?.removed || 0;
        }
        // ใบที่เพิ่งหมดอายุรอบนี้แจ้งห้องแจ้งเตือนกับ DM ด้วย
        // ใบเก่าที่หมดไปก่อนไม่แจ้งย้อนหลังกันทักรัวตอนเปิดแผง
        for (const ref of expiredRefs) {
            await notifyTestOrder(libs, client, { ref }).catch(() => null);
        }
        result.ok = result.failed === 0;
        return result;
    } catch (err) {
        console.error(`[TestMode] กวาดข้อความออเดอร์จำลองซ้ำในห้องไม่สำเร็จ: ${err.message}`);
        return result;
    }
}

// ทางลัดให้ตัวตั้งค่า/รีเฟรชแผงร้านฝั่งบอทหลักเรียกกวาดห้องหน้าร้าน
// โหลดระบบเอง ไม่ต้องส่ง libs มา กวาดพลาดก็ไม่ทำให้งานตั้งค่าพัง
async function sweepShopTestOrderDuplicates(channel, client) {
    try {
        const libs = await loadLibs();
        if (!libs) return { ok: false, removed: 0, groups: 0 };
        return await sweepPublicTestOrderDuplicates(libs, client, channel);
    } catch (err) {
        console.error(`[TestMode] กวาดข้อความออเดอร์จำลองซ้ำในห้องหน้าร้านไม่สำเร็จ: ${err.message}`);
        return { ok: false, removed: 0, groups: 0 };
    }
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
                            await existing.edit(await preparePublicOrderPayload(libs, order, channel.guild));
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
                            // ใบหลักตรงสถานะจริงแล้ว กวาดใบซ้ำเก่าเลขใบ
                            // เดียวกันทิ้งทุกสถานะ ไม่ให้ใบรอสลิปค้างคู่
                            // กับใบที่ยกเลิก/ตัดสินไปแล้วอีก
                            const removedDuplicates = await cleanupDuplicateOrderMessages(
                                libs, client, channel, after, existing.id);
                            return {
                                ok: true, edited: true, removedDuplicates,
                                channelId: channel.id, messageId: existing.id,
                                order: freshTestOrder(libs, after)
                            };
                        }
                        order = after;
                    }
                    if (!messageGone) {
                        const after = freshTestOrder(libs, order);
                        const removedDuplicates = await cleanupDuplicateOrderMessages(
                            libs, client, channel, after, existing.id);
                        return {
                            ok: true, edited: true, removedDuplicates,
                            channelId: channel.id, messageId: existing.id,
                            order: freshTestOrder(libs, after)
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
                const alreadyPosted = await findPublicOrderMessages(channel, order.ref, client, libs);
                if (alreadyPosted.length) {
                    order = freshTestOrder(libs, order);
                    // ใบหลักคือใบที่สถานะตรงฐานข้อมูลก่อน ไม่มีค่อยใบแรกสุด
                    // ไม่เก็บใบรอสลิปเก่าไว้แล้วลบใบที่สถานะเดินไปแล้วทิ้ง
                    const plan = libs.panelDedupe?.planTestOrderMessageSweep
                        ? libs.panelDedupe.planTestOrderMessageSweep(alreadyPosted, {
                            botUserId: botIdOf(client, channel), orders: [order]
                        }) : null;
                    const group = plan?.groups?.find(item => item.ref === order.ref);
                    const keeper = alreadyPosted.find(
                        message => String(message.id) === String(group?.keeperId || ''))
                        || alreadyPosted[0];
                    // แก้ใบหลักให้ตรงสถานะจริงก่อน แก้ไม่ได้ห้ามลบใบอื่น
                    // ไม่งั้นอาจเหลือใบสถานะเก่าเป็นใบเดียวในห้อง
                    let editError = null;
                    if (typeof keeper.edit === 'function') {
                        await keeper.edit(await preparePublicOrderPayload(libs, order, channel.guild))
                            .catch(err => { editError = err; });
                    }
                    if (editError) {
                        return {
                            ok: false,
                            reason: classifyDiscordFetchError(editError),
                            order: freshTestOrder(libs, order)
                        };
                    }
                    // บันทึกใบหลักลงฐานข้อมูลก่อนลบใบซ้ำ บันทึกไม่ได้
                    // (อีกทางกำลังโพสต์อยู่) ปล่อยใบซ้ำไว้ให้รอบกวาดเก็บ
                    const current = freshTestOrder(libs, order);
                    let recorded = String(current.publicMessageId || '') === String(keeper.id);
                    if (!recorded && libs.testStore.repointTestOrderPublicMessage) {
                        recorded = libs.testStore.repointTestOrderPublicMessage(
                            order.ref, channel.id, keeper.id,
                            { expectedMessageId: current.publicMessageId || '' }).ok;
                    }
                    let removedDuplicates = 0;
                    if (recorded) {
                        removedDuplicates = await deleteOwnDuplicateMessages(
                            alreadyPosted.filter(
                                message => String(message.id) !== String(keeper.id)),
                            client, channel);
                    }
                    return {
                        ok: true, edited: true, adopted: true, removedDuplicates,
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
                sent = await channel.send(await preparePublicOrderPayload(libs, order, channel.guild));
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
                // เป็นใบจริง แก้ใบนั้นให้ตรงสถานะและย้ายเลขหลักไปใบนั้น
                // ก่อน แล้วค่อยลบใบที่เพิ่งส่งของตัวเองทิ้ง ไม่เหลือสองใบ
                const posted = await findPublicOrderMessages(channel, order.ref, client, libs);
                const earlier = posted.find(message => String(message.id) !== String(sent.id)
                    && (() => { try { return BigInt(message.id) < BigInt(sent.id); } catch { return false; } })());
                if (earlier) {
                    const adoptedOrder = freshTestOrder(libs, order);
                    let editError = null;
                    if (typeof earlier.edit === 'function') {
                        await earlier.edit(await preparePublicOrderPayload(libs, adoptedOrder, channel.guild))
                            .catch(err => { editError = err; });
                    }
                    const adoptClaimId = `claim:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
                    const adoptClaim = libs.testStore.claimTestOrderPublicMessage(
                        order.ref, channel.id, adoptClaimId, { replaceMessageId: sent.id });
                    let recorded = false;
                    if (adoptClaim.ok) {
                        recorded = libs.testStore.finishTestOrderPublicMessage(
                            order.ref, adoptClaimId, channel.id, earlier.id).ok;
                    }
                    let removedDuplicates = 0;
                    if (!editError && recorded) {
                        if (isOwnBotMessage(sent, client, channel)
                            && typeof sent.delete === 'function') {
                            const deleted = await sent.delete()
                                .then(() => true).catch(() => false);
                            if (deleted) removedDuplicates += 1;
                        }
                        removedDuplicates += await cleanupDuplicateOrderMessages(
                            libs, client, channel,
                            freshTestOrder(libs, adoptedOrder), earlier.id);
                    }
                    return {
                        ok: !editError, edited: true, adopted: true, removedDuplicates,
                        channelId: channel.id, messageId: earlier.id,
                        order: freshTestOrder(libs, adoptedOrder)
                    };
                }
                let after = freshTestOrder(libs, finished.order || order);
                if (after.status !== shownStatus && typeof sent.edit === 'function') {
                    // สถานะขยับระหว่างส่ง แก้ใบที่เพิ่งโพสต์ให้ตรงทันที
                    await sent.edit(await preparePublicOrderPayload(libs, after, channel.guild)).catch(() => null);
                    after = freshTestOrder(libs, after);
                }
                // ใบที่เพิ่งโพสต์เป็นใบหลัก กวาดใบซ้ำเก่าเลขเดียวกันทิ้ง
                const removedDuplicates = await cleanupDuplicateOrderMessages(
                    libs, client, channel, after, sent.id);
                return {
                    ok: true, edited: false, removedDuplicates,
                    channelId: channel.id, messageId: sent.id,
                    order: freshTestOrder(libs, after)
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
        console.error(`[TestMode] อัปเดตข้อความออเดอร์จำลองในห้องไม่สำเร็จ: ${err.message}`);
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

function isComponentsV2Message(message) {
    if (!message) return false;
    const flags = message.flags;
    if (typeof flags?.has === 'function') {
        return flags.has(MessageFlags.IsComponentsV2);
    }
    return Boolean(Number(flags) & MessageFlags.IsComponentsV2);
}

// แก้ทับใบเดิมได้เฉพาะใบเฉพาะคนกดที่เป็น Components V2 แล้วเท่านั้น
// ใบเฉพาะคนกดแบบเก่าจากรุ่นก่อนแก้ทับด้วยแผง V2 ไม่ได้ Discord
// ปฏิเสธ คนกดเห็นโต้ตอบล้มเหลวครั้งแรก กดครั้งที่สองถึงเห็นสถานะ
// ใบแบบนั้นตอบใบใหม่เฉพาะคนกดแทนตั้งแต่ครั้งแรกเลย ไม่ลองแก้ให้พังก่อน
function canEditInPlace(message) {
    return isEphemeralMessage(message) && isComponentsV2Message(message);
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
            // ใบรอติดธง V2 ตั้งแต่ตอบรับ ผลซื้อยศจำลองถึงแก้ใบเดิม
            // ได้ครั้งเดียว ไม่พังก่อนแล้วส่งใบใหม่ตามหลังอีก
            await interaction.deferReply({
                flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
            });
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
            ? libs.discordSync.parsePublicTestOrderText(messageAllText(interaction?.message), ref)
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

// สร้างออเดอร์จำลองจากรายการยศแรกของเซิร์ฟ (ไม่มีก็ใช้สินค้าจำลองทั่วไป)
function createTestOrderFor(libs, interaction) {
    const settings = guildSettingsFor(libs, interaction.guildId);
    const item = (settings.roleShopItems || [])[0];
    return libs.testStore.createTestOrder({
        guildId: interaction.guildId,
        buyerId: interaction.user.id,
        itemTitle: item ? `${item.title} (จำลอง)` : 'สินค้าจำลอง',
        roleId: item?.roleId || '',
        price: item?.price || 0,
        testModeOn: libs.testMode.isTestModeOn(settings),
        // คีย์ประจำการกดครั้งนี้ กดซ้ำหรือบอทรับซ้ำก็ได้ออเดอร์ใบเดิม
        idempotencyKey: interaction.id ? `interaction:${interaction.id}` : ''
    });
}

// ลองซื้อยศ: ใช้รายการยศแรกของเซิร์ฟ ไม่มีรายการก็ใช้ยศจำลอง
// ไม่สนเบอร์รับเงิน/สถานะเปิดร้าน/ยอดกระเป๋าจริง เครดิตจำลองแยกต่างหาก
function buyTestRoleFor(libs, interaction, roundKey = '') {
    const settings = guildSettingsFor(libs, interaction.guildId);
    const item = (settings.roleShopItems || [])[0];
    return libs.testStore.buyTestRole({
        guildId: interaction.guildId,
        buyerId: interaction.user.id,
        itemTitle: item ? `${item.title} (จำลอง)` : 'ยศจำลอง',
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

// ฟอร์มสลิปกับฟอร์มตัดสินใช้ตัวเดียวกันทั้งทางปกติและทางเปิดทันที
// ตอนระบบยังโหลดไม่เสร็จ จะได้ไม่หลุดกันคนละฟอร์ม
function slipModalFor(ref) {
    return modal(`meovv_test_slip_modal:${ref}`, `🧾 ส่งสลิปจำลอง ${ref}`, [
        { id: 'note', label: 'ข้อความสลิปจำลอง', placeholder: 'เช่น โอนจำลองยอดตามออเดอร์ (ไม่โอนจริง)', paragraph: true, maxLength: 300 }
    ]);
}

function decideModalFor(decision) {
    return modal(
        `meovv_test_decide_modal:${decision}`,
        decision === 'approve' ? '✅ อนุมัติสลิปจำลอง' : '✖️ ปฏิเสธสลิปจำลอง',
        [{ id: 'ref', label: 'เลขออเดอร์จำลอง', placeholder: 'เช่น TEST-ABC123', maxLength: 16 }]
    );
}

// ---------- การกระทำร่วม (ปุ่มและคำสั่งทางลัดใช้ตัวเดียวกัน) ----------
// โชว์แผงจำลองเร็ว: รอโฮสต์ช่วงสั้น ๆ แล้วโชว์ชุดที่ดีที่สุดที่มี
// กวาดใบซ้ำในห้องทำเบื้องหลัง ไม่ขวางแผง เดิมกวาดประวัติห้องถึง
// สิบหน้าก่อนโชว์ทุกครั้ง กดรีเฟรชเลยเหมือน Discord ไม่ตอบสนอง
// โฮสต์ตอบหลังแผงขึ้นแล้วและตัวเลขต่างจากที่โชว์ แก้แผงใบเดิม
// ตามให้เอง รายการยศจะไม่ค้างศูนย์เพราะโฮสต์ตอบช้ารอบเดียว
async function replySimulatedPanel(interaction, libs, reply, note = '') {
    const guildId = interaction.guildId;
    const shownSettings = () => guildSettingsFor(libs, guildId);
    const hostWait = refreshGuildSettingsFromHost(guildId);
    await hostWait;
    const shown = shownSettings();
    const shownItems = guildSettingsMerge.roleShopItemsOf(shown).length;
    const shownOn = libs.testMode.isTestModeOn(shown);
    const result = await reply(panelPayload(libs, interaction, note));
    void sweepPublicTestOrderDuplicates(libs, interaction, interaction.channel)
        .catch(() => null);
    const pending = guildSettingsCache.get(String(guildId))?.pending;
    if (pending) {
        void pending.then(() => {
            const fresh = shownSettings();
            const freshItems = guildSettingsMerge.roleShopItemsOf(fresh).length;
            const freshOn = libs.testMode.isTestModeOn(fresh);
            if (freshItems === shownItems && freshOn === shownOn) return null;
            if (typeof interaction.editReply !== 'function') return null;
            return interaction.editReply(panelPayload(libs, interaction, note))
                .catch(() => null);
        }).catch(() => null);
    }
    return result;
}

function setMode(libs, interaction, on) {
    if (!isGuildManager(interaction)) {
        return { error: '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินของเซิร์ฟนี้เท่านั้นที่เปิด/ปิดโหมดจำลองได้' };
    }
    const settings = libs.store.saveGuildSettings(interaction.guildId, {
        testMode: on, testModeBy: interaction.user.id
    });
    return { settings };
}

async function handleAction(interaction, libs, action, arg = '') {
    const guildId = interaction.guildId;
    const settings = guildSettingsFor(libs, guildId);
    const on = libs.testMode.isTestModeOn(settings);
    const manager = isGuildManager(interaction);
    const reply = payload => (interaction.isButton?.() && isEphemeralMessage(interaction.message)
        ? interaction.update(payload).catch(() => interaction.reply({ ...payload, ...EPHEMERAL }))
        : interaction.reply({ ...payload, ...EPHEMERAL }));

    switch (action) {
        case 'panel':
            // เปิดแผง/กดรีเฟรชสถานะ โชว์แผงเร็วและแก้ตามเมื่อโฮสต์
            // ตอบช้า กวาดใบซ้ำทำเบื้องหลัง ไม่ขวางคนกดอีก
            return replySimulatedPanel(interaction, libs, reply);
        case 'on':
        case 'off': {
            const out = setMode(libs, interaction, action === 'on');
            if (out.error) return reply(notePayload('🧪 โหมดจำลอง', out.error));
            // ชุดที่เพิ่งบันทึกคือสถานะล่าสุด ใส่แคชไว้เลยแผงโชว์โหมด
            // กับรายการยศชุดเดียวกันทันที ไม่รอโฮสต์และไม่สวนทางกัน
            // รายการยศในชุดนี้ผ่านตัวกันค่าว่างมาแล้ว สลับโหมดอย่าง
            // เดียวจึงล้างรายการจริงไม่ได้
            guildSettingsCache.set(String(guildId), {
                settings: guildSettingsMerge.mergeGuildSettings(
                    out.settings,
                    guildSettingsCache.get(String(guildId))?.settings || {}),
                at: Date.now()
            });
            const note = action === 'on'
                ? '🟢 เปิดโหมดจำลองแล้ว เหรียญ/ออเดอร์จำลองแยกจากของจริง กดปุ่มด้านล่างเริ่มใช้ได้เลย'
                : '⚪ ปิดโหมดจำลองแล้ว เหรียญจำลองที่เหลือใช้ต่อไม่ได้จนกว่าจะเปิดอีกครั้ง';
            const result = await reply(panelPayload(libs, interaction, note));
            // แผงขายยศสาธารณะแก้ตามเบื้องหลัง สแกนหลายห้องไม่ขวาง
            // คำตอบของคนกด แผงเดิมจะตรงสถานะใหม่ในรอบเดียวกันนี้
            void refreshRoleShopPanels(interaction, out.settings)
                .catch(() => null);
            void sweepPublicTestOrderDuplicates(
                libs, interaction, interaction.channel).catch(() => null);
            return result;
        }
        case 'daily': {
            const out = libs.testStore.claimTestDaily({ guildId, userId: interaction.user.id, testModeOn: on });
            return reply(panelPayload(libs, interaction, out.ok
                ? `🎁 รับเหรียญจำลองแล้ว **+${out.granted}** (ไม่เช็กอายุบัญชี) คงเหลือ **${out.balance}**`
                : `❌ ${out.reason}`));
        }
        case 'pack': {
            const out = libs.testStore.openTestPack({ guildId, userId: interaction.user.id, testModeOn: on });
            if (!out.ok) return reply(panelPayload(libs, interaction, `❌ ${out.reason}`));
            const lines = out.cards.map(c => {
                const rarity = libs.catCards.RARITY_BY_ID[c.rarity];
                return `${rarity.emoji} **${c.name}** · ${rarity.label}${c.pityTriggered ? ' 🎯 การันตี' : ''}`;
            });
            return reply(notePayload('🧪 เปิดซองจำลอง (เหรียญจำลอง)',
                `${lines.join('\n')}\n\nใช้เหรียญจำลอง ${out.cost} คงเหลือ **${out.balance}**\n-# การ์ดชุดนี้ไม่เข้าคอลเลกชันจริง และเหรียญแสงดาวจริงไม่ขยับ`));
        }
        case 'order': {
            // รายการยศจากโฮสต์ชุดเดียวกับเว็บก่อนสร้างออเดอร์จำลอง
            await refreshGuildSettingsFromHost(guildId);
            const out = createTestOrderFor(libs, interaction);
            if (!out.ok) return reply(panelPayload(libs, interaction, `❌ ${out.reason}`));
            const fresh = await syncedFreshOrder(libs, interaction, out.order);
            return reply(orderPayload(fresh,
                resultNote(libs, out, fresh, out.duplicate
                    ? 'มีออเดอร์จำลองใบนี้อยู่แล้ว ไม่สร้างใบซ้ำ กดปุ่มด้านล่างเดินขั้นต่อไปได้เลย'
                    : 'สร้างออเดอร์จำลองแล้ว กดปุ่มส่งสลิปจำลองเพื่อเดินขั้นต่อไป'),
                libs.discordSync));
        }
        case 'role_buy': {
            // รายการยศจากโฮสต์ชุดเดียวกับเว็บก่อนซื้อยศจำลอง
            await refreshGuildSettingsFromHost(guildId);
            // กดรัวปุ่มเดิมได้ใบเดิมหักครั้งเดียว ปุ่มรอบใหม่ในผลลัพธ์ถึงจะเริ่มรอบใหม่
            const out = buyTestRoleFor(libs, interaction, arg === 'new' ? String(interaction.id || '') : '');
            if (!out.ok) return reply(panelPayload(libs, interaction, `❌ ${out.reason}`));
            // ใบนี้มีข้อความสาธารณะอยู่แล้ว แก้ใบเดิมเป็นสถานะส่งจำลอง
            // และกวาดใบซ้ำ ไม่ปล่อยใบรอสลิปเก่าค้างไว้ ใบที่ไม่มีข้อความ
            // สาธารณะไม่โพสต์ใหม่ให้รกห้อง ผลลัพธ์เฉพาะตัวพอแล้ว
            const order = out.order?.publicMessageId
                ? await syncedFreshOrder(libs, interaction, out.order)
                : freshTestOrder(libs, out.order);
            // ซื้อยศจำลองไม่มีข้อความหน้าร้านก็ต้องแจ้งห้องแจ้งเตือน
            // กับ DM ครบ ตัวแจ้งกันซ้ำต่อสถานะ กดซ้ำไม่ทักซ้ำ
            await notifyTestOrder(libs, interaction, order).catch(() => null);
            return reply(notePayload(
                out.duplicate ? '👑 ซื้อยศจำลอง (ใบเดิม)' : '👑 ซื้อยศจำลองสำเร็จ',
                [
                    out.duplicate
                        ? 'กดซ้ำติดกัน ใช้ใบเดิมให้ ไม่หักเครดิตจำลองซ้ำ'
                        : 'เดินวงซื้อยศครบแล้ว: หักเครดิตจำลองและจำลองมอบยศให้แล้ว',
                    `**${order.itemTitle}**${order.roleId ? ` · ยศ <@&${order.roleId}> (จำลอง ไม่ได้ให้ยศจริง)` : ' · ยศจำลอง ไม่ได้ให้ยศจริง'}`,
                    `เลขออเดอร์จำลอง \`${order.ref}\` · หักเครดิตจำลอง **${out.cost}**${out.credited ? ` (เติมเครดิตจำลองให้ก่อน ${out.credited} เพราะยอดเดิมไม่พอ)` : ''} · คงเหลือ **${out.balance}**`,
                    '-# เงินจริง กระเป๋าจริง และยศจริงไม่ขยับเลยสักอย่าง'
                ].join('\n'),
                [new ActionRowBuilder().addComponents(
                    btn('meovv_test_role_buy_new', 'ซื้อจำลองรอบใหม่', ButtonStyle.Primary)
                )]
            ));
        }
        case 'grant_modal': {
            if (!manager) return reply(notePayload('🧪 เติมเหรียญจำลอง', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'));
            if (!on) return reply(notePayload('🧪 เติมเหรียญจำลอง', 'โหมดจำลองยังปิดอยู่ เปิดโหมดก่อนนะ'));
            const payload = notePayload('🧪 เติมเหรียญจำลอง', 'เลือกสมาชิกที่จะเติมเหรียญจำลองให้จากเมนูด้านล่าง',
                [new ActionRowBuilder().addComponents(
                    new UserSelectMenuBuilder().setCustomId('meovv_test_grant_user')
                        .setPlaceholder('เลือกสมาชิกในเซิร์ฟเวอร์นี้').setMinValues(1).setMaxValues(1)
                )]);
            return interaction.reply({ ...payload, ...EPHEMERAL });
        }
        case 'approve_modal':
        case 'reject_modal':
            if (!manager) return reply(notePayload('🧪 ตัดสินสลิปจำลอง', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'));
            return interaction.showModal(
                decideModalFor(action === 'approve_modal' ? 'approve' : 'reject'));
        case 'slip_modal': {
            // ตรวจใบก่อนเปิดฟอร์ม: ต้องเป็นใบของเซิร์ฟนี้และของผู้กดเอง
            // ไม่เปิดฟอร์มให้กรอกแล้วค่อยบอกตอนส่งว่าใช้ไม่ได้
            const target = adoptOrderFromMessage(libs, interaction, arg);
            if (!target) return reply(notePayload('🧪 ส่งสลิปจำลอง', '❌ ไม่พบออเดอร์จำลองนี้'));
            if (String(target.guildId) !== String(guildId)) {
                return reply(notePayload('🧪 ส่งสลิปจำลอง', '❌ ออเดอร์จำลองใบนี้ไม่ได้อยู่ในเซิร์ฟเวอร์นี้ กดจากเซิร์ฟเวอร์เจ้าของออเดอร์เท่านั้น'));
            }
            if (String(target.buyerId) !== String(interaction.user.id)) {
                return reply(notePayload('🧪 ส่งสลิปจำลอง', '❌ ออเดอร์จำลองนี้ไม่ใช่ของคุณ ส่งสลิปแทนกันไม่ได้'));
            }
            // แผงเก่าสถานะค้าง: ใบเดินไปขั้นอื่นแล้วโชว์สถานะล่าสุดแทนเปิดฟอร์ม
            // และซิงก์ข้อความสาธารณะใบหลักพร้อมกวาดใบซ้ำเก่าไปด้วยเลย
            if (target.status !== 'awaiting_slip') {
                const fresh = await syncedFreshOrder(libs, interaction, target);
                return reply(orderPayload(fresh,
                    'สถานะล่าสุดของออเดอร์จำลองใบนี้ตามด้านล่าง', libs.discordSync));
            }
            return interaction.showModal(slipModalFor(arg));
        }
        case 'decide': {
            const [ref, decision] = arg.split(':');
            if (!manager) return reply(notePayload('🧪 ตัดสินสลิปจำลอง', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'));
            adoptOrderFromMessage(libs, interaction, ref);
            const out = libs.testStore.decideTestOrder({
                ref, guildId, approve: decision === 'approve',
                actorId: interaction.user.id, testModeOn: on
            });
            if (!out.ok && !out.order) return reply(notePayload('🧪 ตัดสินสลิปจำลอง', `❌ ${out.reason}`));
            const fresh = await syncedFreshOrder(libs, interaction, out.order);
            return reply(orderPayload(fresh,
                resultNote(libs, out, fresh, decision === 'approve'
                    ? '✅ อนุมัติสลิปจำลองแล้ว เดินครบวง — ไม่ได้มอบยศ/ของจริงตามกติกาโหมดจำลอง'
                    : '✖️ ปฏิเสธสลิปจำลองแล้ว ไม่มีการมอบอะไรทั้งสิ้น'),
                libs.discordSync));
        }
        case 'cancel': {
            adoptOrderFromMessage(libs, interaction, arg);
            const out = libs.testStore.cancelTestOrder({
                ref: arg, guildId, actorId: interaction.user.id,
                isManager: manager, testModeOn: on
            });
            if (!out.ok && !out.order) return reply(notePayload('🧪 ยกเลิกออเดอร์จำลอง', `❌ ${out.reason}`));
            const fresh = await syncedFreshOrder(libs, interaction, out.order);
            return reply(orderPayload(fresh,
                resultNote(libs, out, fresh,
                    '🚫 ยกเลิกออเดอร์จำลองแล้ว ไม่มีการโอนเงินหรือมอบอะไรทั้งสิ้น'),
                libs.discordSync));
        }
        default:
            return undefined;
    }
}

async function Handle(interaction) {
    const isCommand = interaction.isChatInputCommand?.()
        && [SIMULATED_COMMAND_NAME, LEGACY_COMMAND_NAME].includes(interaction.commandName);
    const customId = String(interaction.customId || '');
    const isButton = interaction.isButton?.() && customId.startsWith('meovv_test_');
    const isModal = interaction.isModalSubmit?.() && customId.startsWith('meovv_test_');
    const isUserSelect = interaction.isUserSelectMenu?.() && customId === 'meovv_test_grant_user';
    if (!isCommand && !isButton && !isModal && !isUserSelect) return;
    if (isCommand && interaction.commandName === LEGACY_COMMAND_NAME) {
        return interaction.reply({
            content: '🧪 คำสั่งนี้เปลี่ยนชื่อเป็น **/โหมดจำลอง** แล้ว กดปุ่มด้านล่างเปิดแผงโหมดจำลองได้เลย ไม่ต้องพิมพ์คำสั่ง',
            components: [new ActionRowBuilder().addComponents(
                btn('meovv_test_panel', 'เปิดแผงโหมดจำลอง', ButtonStyle.Primary)
            )],
            ...EPHEMERAL
        }).catch(() => null);
    }
    installResponseRouting(interaction);
    if (!interaction.guildId) {
        return interaction.reply({ content: '🧪 โหมดจำลองใช้ได้เฉพาะในเซิร์ฟเวอร์ Discord เท่านั้น', ...EPHEMERAL }).catch(() => null);
    }
    // ปุ่มเปิดฟอร์มตอนระบบยังโหลดไม่เสร็จ เปิดฟอร์มทันทีไม่รอโหลด
    // ตอบรับก่อนแล้วเปิดฟอร์มไม่ได้ รอโหลดเกินสามวินาทีคือโต้ตอบ
    // ล้มเหลวครั้งแรก กดครั้งที่สองระบบพร้อมแล้วถึงเข้า ใบตรวจครบ
    // ตอนส่งฟอร์มอยู่แล้ว (เจ้าของใบ เซิร์ฟ สถานะ) ไม่หลุดกติกา
    if (isButton && !libsReadyValue) {
        if (customId.startsWith('meovv_test_slip:')) {
            void loadLibs();
            return interaction.showModal(
                slipModalFor(customId.slice('meovv_test_slip:'.length)))
                .catch(() => null);
        }
        if (customId === 'meovv_test_approve' || customId === 'meovv_test_reject') {
            if (!isGuildManager(interaction)) {
                return interaction.reply({
                    ...notePayload('🧪 ตัดสินสลิปจำลอง', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'),
                    ...EPHEMERAL
                }).catch(() => null);
            }
            void loadLibs();
            return interaction.showModal(decideModalFor(
                customId === 'meovv_test_approve' ? 'approve' : 'reject'))
                .catch(() => null);
        }
    }
    // ตอบรับทันทีก่อนโหลดระบบ/ซิงก์ข้อความสาธารณะ ยกเว้นปุ่มและเมนูที่
    // ต้องเปิดฟอร์ม เพราะตอบรับก่อนแล้วเปิดฟอร์มไม่ได้
    const opensModal = isUserSelect
        || ['meovv_test_grant', 'meovv_test_approve', 'meovv_test_reject'].includes(customId)
        || customId.startsWith('meovv_test_slip:');
    if (!opensModal) {
        // ส่งสลิปจากใบเฉพาะคนกดแบบเก่า (ไม่มีธง V2) ตอบรับเป็นใบรอ
        // เฉพาะคนกดติดธง V2 แทนการแก้ทับใบเดิมที่ Discord ปฏิเสธ
        // จนโต้ตอบล้มเหลวครั้งแรก ใบที่เป็น V2 แล้วแก้เดิมเหมือนเดิม
        // ฟอร์มอื่นกับปุ่มแผงส่วนตัวยังแก้แผงเดิมตามเดิม
        const isSlipSubmit = isModal
            && customId.startsWith('meovv_test_slip_modal:');
        const editInPlace = (isButton || isModal) && (isSlipSubmit
            ? canEditInPlace(interaction.message)
            : isEphemeralMessage(interaction.message));
        await ackInteraction(interaction, editInPlace ? 'update' : 'reply');
    }
    const libs = await loadLibs();
    if (!libs) return interaction.reply({ content: DISABLED_MESSAGE, ...EPHEMERAL }).catch(() => null);

    try {
        if (isUserSelect) {
            if (!isGuildManager(interaction)) {
                return interaction.reply({ ...notePayload('🧪 เติมเหรียญจำลอง', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'), ...EPHEMERAL });
            }
            const targetId = String(interaction.values?.[0] || '');
            const member = await interaction.guild?.members.fetch(targetId).catch(() => null);
            if (!member || member.user?.bot) {
                return interaction.reply({ ...notePayload('🧪 เติมเหรียญจำลอง', 'สมาชิกที่เลือกไม่ได้อยู่ในเซิร์ฟเวอร์นี้ หรือเป็นบอท เติมให้ไม่ได้'), ...EPHEMERAL });
            }
            return interaction.showModal(modal(`meovv_test_grant_modal:${targetId}`, '🪙 เติมเหรียญจำลองให้สมาชิก', [
                { id: 'amount', label: `จำนวนเหรียญจำลองให้ ${member.user.username}`.slice(0, 45), placeholder: 'เช่น 600', maxLength: 6 }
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
            const settings = guildSettingsFor(libs, interaction.guildId);
            const on = libs.testMode.isTestModeOn(settings);
            // ผลส่งสลิปจากใบเก่าแบบไม่มีธง V2 ลงใบรอเฉพาะคนกดที่
            // ตอบรับไว้ ไม่แก้ทับใบเดิม ฟอร์มอื่นแก้แผงเดิมตามเดิม
            const isSlipSubmit = customId.startsWith('meovv_test_slip_modal:');
            const reply = payload => ((isSlipSubmit
                ? canEditInPlace(interaction.message)
                : isEphemeralMessage(interaction.message))
                && typeof interaction.update === 'function'
                ? interaction.update(payload).catch(() => interaction.reply({ ...payload, ...EPHEMERAL }))
                : interaction.reply({ ...payload, ...EPHEMERAL }));
            if (customId.startsWith('meovv_test_grant_modal')) {
                if (!isGuildManager(interaction)) return reply(notePayload('🧪 เติมเหรียญจำลอง', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'));
                const targetId = String(customId.split(':')[1] || '');
                const member = /^\d{15,22}$/.test(targetId)
                    ? await interaction.guild?.members.fetch(targetId).catch(() => null) : null;
                if (!member || member.user?.bot) {
                    return reply(notePayload('🧪 เติมเหรียญจำลอง', 'ไม่พบสมาชิกคนนี้ในเซิร์ฟเวอร์ เติมให้ไม่ได้ เลือกสมาชิกจากเมนูอีกครั้งนะ'));
                }
                const amount = Number(String(interaction.fields.getTextInputValue('amount') || '').replace(/\D/g, ''));
                const out = libs.testStore.grantTestCoins({
                    guildId: interaction.guildId, userId: targetId, amount,
                    actorId: interaction.user.id, testModeOn: on
                });
                return reply(panelPayload(libs, interaction, out.ok
                    ? `🪙 เติมเหรียญจำลองให้ <@${targetId}> แล้ว **+${out.granted}** คงเหลือ **${out.balance}**`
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
                if (!isGuildManager(interaction)) return reply(notePayload('🧪 ตัดสินสลิปจำลอง', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'));
                const decision = customId.slice('meovv_test_decide_modal:'.length);
                const out = libs.testStore.decideTestOrder({
                    ref: interaction.fields.getTextInputValue('ref'),
                    guildId: interaction.guildId,
                    approve: decision === 'approve', actorId: interaction.user.id, testModeOn: on
                });
                if (!out.ok && !out.order) return reply(notePayload('🧪 ตัดสินสลิปจำลอง', `❌ ${out.reason}`));
                const fresh = await syncedFreshOrder(libs, interaction, out.order);
                return reply(orderPayload(fresh,
                    resultNote(libs, out, fresh, decision === 'approve'
                        ? '✅ อนุมัติสลิปจำลองแล้ว — ไม่ได้มอบยศ/ของจริง'
                        : '✖️ ปฏิเสธสลิปจำลองแล้ว'),
                    libs.discordSync));
            }
            return undefined;
        }

        // คำสั่งทางลัด: ทุกตัวพาไปแผง/การกระทำเดียวกับปุ่ม
        const sub = SUBCOMMAND_ALIASES[interaction.options.getSubcommand()] || '';
        if (sub === 'panel' || !sub) return handleAction(interaction, libs, 'panel');
        if (['on', 'off', 'daily', 'pack', 'order'].includes(sub)) return handleAction(interaction, libs, sub);
        const settings = guildSettingsFor(libs, interaction.guildId);
        const on = libs.testMode.isTestModeOn(settings);
        if (sub === 'give') {
            if (!isGuildManager(interaction)) {
                return interaction.reply({ ...notePayload('🧪 เติมเหรียญจำลอง', '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น'), ...EPHEMERAL });
            }
            const target = interaction.options.getUser('สมาชิก', true);
            const targetMember = await interaction.guild?.members.fetch(target.id).catch(() => null);
            if (!targetMember || target.bot) {
                return interaction.reply({ ...notePayload('🧪 เติมเหรียญจำลอง', 'สมาชิกที่เลือกไม่ได้อยู่ในเซิร์ฟเวอร์นี้ หรือเป็นบอท เติมให้ไม่ได้'), ...EPHEMERAL });
            }
            const out = libs.testStore.grantTestCoins({
                guildId: interaction.guildId, userId: target.id,
                amount: interaction.options.getInteger('จำนวน', true),
                actorId: interaction.user.id, testModeOn: on
            });
            return interaction.reply({
                ...panelPayload(libs, interaction, out.ok
                    ? `🪙 เติมเหรียญจำลองให้ <@${target.id}> แล้ว **+${out.granted}** คงเหลือ **${out.balance}**`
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

// แผงหลักกดโหมดจำลองครั้งเดียวเห็นแผงเลย ไม่ส่งปุ่มกลางทางให้กดซ้ำ
async function showPanel(interaction) {
    await ackInteraction(interaction, 'reply');
    const libs = await loadLibs();
    if (!libs) return interaction.reply({ content: DISABLED_MESSAGE, ...EPHEMERAL }).catch(() => null);
    // โชว์แผงเร็วแบบเดียวกับปุ่มรีเฟรช โฮสต์ตอบช้าแก้แผงตามให้เอง
    // กวาดใบซ้ำทำเบื้องหลัง ไม่ขวางแผงจากแผงหลักอีก
    return replySimulatedPanel(interaction, libs,
        payload => interaction.reply({ ...payload, ...EPHEMERAL }));
}

// อุ่นระบบตั้งแต่บอทเริ่ม ปุ่มเปิดฟอร์มตอบรับด้วยการเปิดฟอร์มเอง
// ตอบรับก่อนไม่ได้ ระบบจึงต้องพร้อมก่อนการกดครั้งแรกหลังรีสตาร์ท
void loadLibs();

module.exports = { Handle, commands, SIMULATED_COMMAND_NAME, LEGACY_COMMAND_NAME, SUBCOMMAND_ALIASES, panelPayload, showPanel, adoptOrderFromMessage, orderPayload, publicOrderPayload, syncPublicTestOrderMessage, notifyTestOrder, notifyTestOrderDm, sweepPublicTestOrderDuplicates, sweepShopTestOrderDuplicates, classifyDiscordFetchError, freshTestOrder, isEphemeralMessage, isComponentsV2Message, canEditInPlace, loadLibs, getSharedStoreManager, isGuildManager, setRoleShopPanelRefresher, setGuildSettingsProvider, refreshGuildSettingsFromHost, guildSettingsFor, messageAllText, findPublicOrderMessages, __setLibsReadyForTest, __resetNotifyMemoryForTest };
