// Luma Drift Cards — เกมการ์ดลูมาดริฟต์ต้นฉบับในบอท Discord (เฟส 3)
// ตรรกะหลักทั้งหมดอยู่ใน lib/catCards.js (ESM, pure/testable) ไฟล์นี้เป็นชั้น Discord
// ข้อมูลเก็บใน SQLite ผ่าน createCatCardStore (bot/XM_DATA/cat_cards.db)
// ไฟล์ JSON เดิม (cat_cards.json) ถูก migrate ให้อัตโนมัติครั้งเดียวตอนเปิด store
// เหรียญแสงดาวเป็นเหรียญเกมล้วน แยกจากเงินจริง/Wallet ร้านค้า ซื้อซองด้วยเหรียญเกมเท่านั้น
// แลก/ถอนเป็นเงินจริงไม่ได้ และไม่มีการโอนเหรียญระหว่างผู้เล่น
// (store.transferCoins เป็นการโอนภายในระบบเท่านั้น ห้ามเปิดเป็นคำสั่งผู้เล่นเด็ดขาด)
const path = require('path');
const crypto = require('crypto');
const {
    SlashCommandBuilder, EmbedBuilder, ActionRowBuilder,
    ButtonBuilder, ButtonStyle, MessageFlags
} = require('discord.js');

// โฟลเดอร์ข้อมูลเดียวกับฝั่งเว็บ (server.js) เสมอ บอทถูก fork ด้วย
// cwd = bot/ ถ้า MEOVV_XM_DATA_DIR เป็นเส้นทางสัมพัทธ์แล้วตีความตาม cwd
// บอทกับเว็บจะเปิด cat_cards.db คนละไฟล์กัน จึงไม่คำนวณเส้นทางเองที่นี่
// ใช้ resolveCatCardDataDir ตัวเดียวกับเว็บ และอ่านค่าตั้งตอนเปิดฐานจริง
// ทุกครั้ง ไม่จำค่าตอนโหลดโมดูล สองฝั่งจะได้ไม่มีวันแยกไฟล์กันเพราะกติกาต่างกัน
const ROOT_DIR = path.resolve(__dirname, '../..');
const FALLBACK_DATA_DIR = path.join(__dirname, '../XM_DATA');
const EPHEMERAL = { flags: MessageFlags.Ephemeral };
// เปิดฐานไม่ได้ต้องบอกสาเหตุจริงสั้น ๆ ให้คนกดและเจ้าของเห็นเลย
// ไม่ใช่ข้อความทั่วไปที่เดาต่อไม่ได้ว่าพังตรงไหน
const shortCause = err => String(err?.message || err || 'ไม่ทราบสาเหตุ').slice(0, 300);
const disabledMessage = err => `✨ ระบบการ์ดลูมาดริฟต์ปิดชั่วคราว เพราะเปิดฐานข้อมูลการ์ดไม่สำเร็จ: ${shortCause(err)} ระบบอื่นของบอทยังใช้ได้ปกติ ระบบจะลองเปิดใหม่เองในไม่กี่วินาที รอสักครู่แล้วกดอีกครั้งได้เลย`;
// พังกลางทางหลังเปิดฐานได้แล้ว ไม่ใช่ฐานข้อมูลเปิดไม่สำเร็จ
// บอกแยกกัน เจ้าของจะได้ไม่ไปไล่แก้ไฟล์ฐานข้อมูลทั้งที่ต้นเหตุอยู่จุดอื่น
const errorMessage = err => `✨ ระบบการ์ดลูมาดริฟต์สะดุดชั่วคราว: ${shortCause(err)} รายการนี้ยังไม่สำเร็จและเหรียญไม่ถูกหัก ลองกดอีกครั้งได้เลย ระบบอื่นของบอทยังใช้ได้ปกติ`;

// โหลด lib (ESM) แบบเดียวกับที่ bot/index.js โหลด lib อื่น ๆ
// โหลดโมดูลพลาดชั่วคราวห้ามจำความล้มเหลวไว้ตลอดไป:
// ล้างตัวรอแล้วให้คำสั่งถัดไปลองโหลดใหม่เอง ไม่ต้องรีสตาร์ทบอท
const retryableImport = (load, label) => {
    let promise = null;
    let retryAt = 0;
    return () => {
        if (!promise && Date.now() < retryAt) {
            return Promise.reject(new Error(`${label} ยังโหลดไม่สำเร็จ กำลังรอรอบลองใหม่`));
        }
        if (!promise) {
            promise = load().catch(err => {
                promise = null;
                retryAt = Date.now() + 15000;
                throw err;
            });
        }
        return promise;
    };
};
const loadLib = retryableImport(() => import('../../lib/catCards.js'), 'ระบบการ์ด');
const loadActivity = retryableImport(() => import('../../lib/catActivity.js'), 'กิจกรรมซีซัน');
// แถวกลับคงที่ทุกแผงการ์ด: กลับแผงหลัก / เปิดซอง / ช่วยเหลือ
// cp:home ผูกเจ้าของแผงไว้ ชั้นบอทหลักตรวจเจ้าของก่อนเปิดแผงให้
// ปุ่มกลับต้องบอกปลายทางจริงและพาไปหน้านั้น แผงการ์ดกลับแผงการ์ดก่อน
// ไม่ข้ามไปแผงหลักเลย ส่วนแผงหลักมีปุ่มแยกชื่อตรงตัวอยู่ใบถัดไป
const backRow = (userId, { hideOpen = false } = {}) => new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`cp:open:${userId}:cat`).setLabel('กลับแผงการ์ด').setEmoji('⬅️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`cp:home:${userId}:`).setLabel('แผงหลัก').setEmoji('🏠').setStyle(ButtonStyle.Secondary),
    ...(hideOpen ? [] : [new ButtonBuilder().setCustomId(`cc_open:${userId}`).setLabel('เปิดซอง').setEmoji('✨').setStyle(ButtonStyle.Primary)]),
    new ButtonBuilder().setCustomId(`cc_drop:${userId}`).setLabel('ดรอปหนึ่งจากสาม').setEmoji('🌠').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`cc_battle:${userId}`).setLabel('ห้องต่อสู้').setEmoji('⚔️').setStyle(ButtonStyle.Secondary)
);

// ---------- ที่เก็บข้อมูล: SQLite store จาก lib/catCards.js ----------
// ทุกเมธอดของ store เป็น synchronous และวิ่งใน BEGIN IMMEDIATE transaction
// เปิดซอง/เทรด/รับเหรียญรายวันจึง atomic ข้ามโปรเซส ไม่ต้องมี mutex/JSON ในชั้นบอทอีก
// ถ้าเปิด store ไม่สำเร็จ (เช่น ไฟล์ JSON เดิมเสียจน migrate ไม่ได้) จะ log error ชัด ๆ
// แล้วปิดเฉพาะระบบการ์ด (คำสั่งการ์ดตอบว่าปิดชั่วคราว) บอททั้งตัวและระบบอื่นไม่พังตาม
// เปิดพลาดชั่วคราว (ฐานข้อมูลถูกล็อกจากอีกโปรเซสตอนย้ายข้อมูล ฯลฯ)
// ไม่ปิดระบบถาวร: รอห้าวินาทีแล้วลองเปิดใหม่เองทั้งเบื้องหลังและตอนมีคนกด
// log ไม่ท่วมเพราะลองใหม่ได้มากสุดทุกห้าวินาที
const STORE_RETRY_MS = 5000;
let store = null;
let storeError = null;
let storeRetryAt = 0;
let storeRetryTimer = null;
function scheduleStoreRetry() {
    if (storeRetryTimer) return;
    storeRetryTimer = setTimeout(() => {
        storeRetryTimer = null;
        loadLib().then(lib => { getStore(lib); }).catch(() => { scheduleStoreRetry(); });
    }, STORE_RETRY_MS);
    storeRetryTimer.unref?.();
}
function getStore(lib) {
    if (store) {
        // ลองอ่านฐานจริงก่อนใช้ทุกครั้ง ไฟล์ถูกย้าย/เสียกลางทาง
        // จะได้ปิดตัวเก่าแล้วลองเปิดใหม่ ไม่ค้างตอบพังทุกปุ่มจนรีสตาร์ท
        try {
            store.healthCheck();
            return store;
        } catch (err) {
            console.error(`[CatCards] ⚠️ ฐานข้อมูลการ์ดที่เปิดอยู่ใช้ต่อไม่ได้ จะลองเปิดใหม่: ${err.message}`);
            try { store.close(); } catch { /* ปิดไปแล้ว */ }
            store = null;
            storeError = null;
            storeRetryAt = 0;
        }
    }
    if (storeError && Date.now() < storeRetryAt) return null;
    // เส้นทางคำนวณใหม่ทุกครั้งที่ลองเปิด ด้วยกติกาตัวเดียวกับฝั่งเว็บ
    const dataDir = lib.resolveCatCardDataDir({
        configured: process.env.MEOVV_XM_DATA_DIR,
        baseDir: ROOT_DIR,
        fallbackDir: FALLBACK_DATA_DIR
    });
    try {
        store = lib.createCatCardStore({
            dbPath: path.join(dataDir, 'cat_cards.db'),
            jsonPath: path.join(dataDir, 'cat_cards.json')
        });
        // ลองเขียนจริงตั้งแต่ตอนเปิด ไฟล์อ่านได้อย่างเดียวจะได้รู้ทันที
        // ไม่ใช่เปิดผ่านแล้วไปพังตอนกดรับเหรียญทุกครั้ง
        const health = store.healthCheck({ write: true });
        console.error(`[CatCards] ✅ เปิดฐานข้อมูลการ์ดแล้ว: ${health.dbPath} ผู้เล่น ${health.players} คน`);
        if (store.openReport?.backupPath) {
            console.warn(`[CatCards] ⚠️ ไฟล์ cat_cards.db เดิมไม่ใช่ฐานข้อมูล SQLite ย้ายเก็บไว้ที่ ${store.openReport.backupPath} แล้วเปิดฐานใหม่ให้ กู้ข้อมูลผู้เล่นเดิมได้ ${store.openReport.recoveredPlayers || 0} คน ไฟล์เดิมยังอยู่ครบไม่ถูกลบ`);
        }
        const report = store.migrationReport;
        if (report?.migrated) {
            console.error(`[CatCards] ✅ Migrate ข้อมูลการ์ดจาก JSON เข้า SQLite แล้ว: ผู้เล่น ${report.players} คน, เทรด ${report.trades} รายการ, ผลเปิดซอง ${report.pulls} รายการ (สำรองไฟล์เดิมไว้ที่ cat_cards.json.pre-sqlite.bak)`);
        } else if (report?.broken) {
            console.warn(`[CatCards] ⚠️ ${report.reason}`);
        } else if (report?.changed) {
            console.warn('[CatCards] ⚠️ ไฟล์ cat_cards.json เปลี่ยนหลัง migrate ไปแล้ว จะไม่นำเข้าทับ — SQLite (cat_cards.db) คือข้อมูลตัวจริง');
        }
        storeError = null;
        storeRetryAt = 0;
    } catch (err) {
        try { store?.close(); } catch { /* ปิดไปแล้ว */ }
        storeError = err;
        store = null;
        storeRetryAt = Date.now() + STORE_RETRY_MS;
        console.error(`[CatCards] ❌ ปิดระบบการ์ดลูมาดริฟต์ชั่วคราว จะลองเปิดฐานข้อมูลใหม่เองใน 5 วินาที: ${err.message}`);
        console.error(`[CatCards] ระบบอื่นของบอทยังทำงานปกติ ข้อมูลเดิมไม่ถูกลบหรือเขียนทับ ถ้ายังเปิดไม่ได้ต่อเนื่องให้ตรวจโฟลเดอร์ข้อมูล ${dataDir} (ไฟล์ cat_cards.json และ cat_cards.db) ว่ามีอยู่และเขียนได้`);
        scheduleStoreRetry();
    }
    return store;
}

// ---------- คำสั่ง ----------
const commands = [
    new SlashCommandBuilder().setName('cat_pack')
        .setDescription('✨ เปิดซองการ์ดลูมาดริฟต์ Luma Drift Cards (ใช้เหรียญแสงดาวในเกมเท่านั้น)'),
    new SlashCommandBuilder().setName('cat_daily')
        .setDescription('🪙 รับเหรียญแสงดาวฟรีประจำวันสำหรับเปิดซองการ์ดลูมาดริฟต์'),
    new SlashCommandBuilder().setName('cat_coins')
        .setDescription('👛 เช็กเหรียญแสงดาว อัตราออกการ์ด และตัวนับการันตี'),
    new SlashCommandBuilder().setName('cat_collection')
        .setDescription('🗂️ ดูคอลเลกชันการ์ดลูมาดริฟต์และความคืบหน้าชุดการ์ด')
        .addUserOption(o => o.setName('สมาชิก').setDescription('ดูคอลเลกชันของสมาชิกคนอื่น (เว้นว่างเพื่อดูของตัวเอง)').setRequired(false)),
    new SlashCommandBuilder().setName('cat_wishlist')
        .setDescription('💖 รายการการ์ดลูมาดริฟต์ที่อยากได้')
        .addSubcommand(s => s.setName('list').setDescription('ดูรายการอยากได้ของตัวเอง'))
        .addSubcommand(s => s.setName('add').setDescription('เพิ่มการ์ดเข้ารายการอยากได้')
            .addStringOption(o => o.setName('การ์ด').setDescription('ชื่อไทยหรือรหัสการ์ด เช่น มะลิ หรือ mali').setRequired(true)))
        .addSubcommand(s => s.setName('remove').setDescription('เอาการ์ดออกจากรายการอยากได้')
            .addStringOption(o => o.setName('การ์ด').setDescription('ชื่อไทยหรือรหัสการ์ด').setRequired(true))),
    new SlashCommandBuilder().setName('cat_trade')
        .setDescription('🔄 เทรดการ์ดลูมาดริฟต์กับผู้เล่นอื่นแบบแลก 1 ต่อ 1 ยืนยันสองฝ่าย')
        .addSubcommand(s => s.setName('propose').setDescription('เสนอเทรดการ์ดกับสมาชิก')
            .addUserOption(o => o.setName('สมาชิก').setDescription('คู่เทรด').setRequired(true))
            .addStringOption(o => o.setName('การ์ดของฉัน').setDescription('ชื่อไทยหรือรหัสการ์ดที่คุณจะให้').setRequired(true))
            .addStringOption(o => o.setName('การ์ดที่ขอ').setDescription('ชื่อไทยหรือรหัสการ์ดที่ขอจากคู่เทรด').setRequired(true)))
        .addSubcommand(s => s.setName('confirm').setDescription('ยืนยันรายการเทรดด้วยรหัสเทรด')
            .addStringOption(o => o.setName('รหัสเทรด').setDescription('รหัสเทรดจากข้อความเสนอเทรด').setRequired(true)))
        .addSubcommand(s => s.setName('cancel').setDescription('ยกเลิกรายการเทรดด้วยรหัสเทรด')
            .addStringOption(o => o.setName('รหัสเทรด').setDescription('รหัสเทรดที่ต้องการยกเลิก').setRequired(true)))
        .addSubcommand(s => s.setName('list').setDescription('ดูรายการเทรดที่รออยู่ของคุณ')),
    new SlashCommandBuilder().setName('cat_top')
        .setDescription('🏆 อันดับนักสะสมการ์ดลูมาดริฟต์ Luma Drift Cards')
];
const COMMAND_NAMES = new Set(commands.map(c => c.name));

// ---------- ตัวช่วยแสดงผล ----------
const rarityOf = (lib, id) => lib.RARITY_BY_ID[id];
// รูปการ์ดวาดต้นฉบับอยู่บนเว็บหลัก แผง Discord ชี้ไปไฟล์เดียวกันกับหน้าเกม
// รูปแผง Discord ต้องอยู่โดเมนสาธารณะและเป็นไฟล์ภาพจริง Discord
// แสดง SVG ใน embed ไม่ได้ และโดเมนหลังบ้านโหลดรูปไม่ขึ้น
const artBase = () => {
    const raw = String(process.env.PUBLIC_URL || process.env.SITE_URL || process.env.WEB_URL || '').trim().replace(/\/+$/, '');
    try {
        const url = new URL(raw);
        if (url.protocol === 'https:' && !/\.run\.app$/i.test(url.hostname) && url.hostname !== 'localhost') return raw;
    } catch {}
    return 'https://meovvverse.ai.studio';
};
// รหัสประจำแบบตัวเดียวกับหน้าเว็บ ชุดพิเศษเดิมก็มีรหัสของตัวเอง ไม่เว้นว่าง
const cardCode = (lib, c) => lib.cardCode(c);
let freeImages = null;
try { freeImages = require('../../lib/freeImages.js'); } catch { freeImages = null; }
const cardArtUrl = (lib, c) => freeImages?.cardImageUrl
    ? freeImages.cardImageUrl(lib.MAIN_CARDS.some(x => x.id === c.id) ? c.id : 'back')
    : `${artBase()}/cards/luma/${lib.MAIN_CARDS.some(x => x.id === c.id) ? c.id : 'back'}.png`;
const cardBackUrl = () => freeImages?.CARD_BACK_URL || `${artBase()}/cards/luma/back.png`;
const cardShareUrl = () => freeImages?.CARD_SHARE_URL || `${artBase()}/cards/luma/share.png`;
const cardLine = (lib, c, extra = '') =>
    `${rarityOf(lib, c.rarity).emoji} **${c.name}** ${cardCode(lib, c)} · ${rarityOf(lib, c.rarity).label} · ชุด${lib.SET_BY_ID[c.set].label}${c.place ? ` · ${c.place}` : ''}${c.printNo ? ` · เลขพิมพ์ #${c.printNo}` : ''}${c.conditionLabel ? ` · สภาพ${c.conditionLabel}` : ''}${extra}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// เปิดซองแบบเห็นแสงก่อนเห็นการ์ด ใบสุดท้ายเปิดช้าสุดให้ลุ้น กดซ้ำได้ทันทีหลังจบ
async function revealPack(interaction, lib, user, result, pullId, viaUpdate = false) {
    const sealed = new EmbedBuilder().setColor(0x8b5cf6)
        .setTitle('✨ ซองแสงดาวกำลังเปิด…')
        .setDescription('แสงจากเมืองลอยฟ้ากำลังรวมตัวกัน\n▰▰▰▱▱')
        .setImage(cardBackUrl())
        .setFooter({ text: `อัตรา: ${lib.RARITIES.map(r => `${r.label} ${r.rate}%`).join(' · ')} · การันตีหายากขึ้นไปภายใน ${lib.CAT_CARDS_CONFIG.pityLimit} ใบ` });
    if (viaUpdate) await interaction.update({ embeds: [sealed], components: [] });
    else await interaction.reply({ embeds: [sealed], components: [], ...EPHEMERAL });
    for (let i = 1; i <= result.cards.length; i++) {
        await sleep(i === result.cards.length ? 900 : 550);
        const shown = result.cards.slice(0, i);
        const embed = new EmbedBuilder().setColor(rarityOf(lib, shown.at(-1).rarity).color)
            .setTitle(`✨ เปิดการ์ดใบที่ ${i}/${result.cards.length}`)
            .setDescription(shown.map(c => `${cardLine(lib, c)}${c.isNew ? ' ✨ **ใบใหม่!**' : ''}\n> ${c.flavor}`).join('\n') + (i < result.cards.length ? '\n\nใบต่อไปกำลังเปล่งแสง…' : ''))
            .setImage(cardArtUrl(lib, shown.at(-1)));
        await interaction.editReply({ embeds: [embed], components: [] }).catch(() => null);
    }
    await sleep(450);
    await interaction.editReply({ embeds: [packEmbed(lib, user, result)], components: packButtons(user.id, pullId) }).catch(() => null);
}

function packEmbed(lib, user, result) {
    const best = rarityOf(lib, result.bestRarity);
    const lines = result.cards.map(c =>
        `${cardLine(lib, c)}${c.isNew ? ' ✨ **ใบใหม่!**' : ''}${c.pityTriggered ? ' 🎯 **การันตีออกใบดี**' : ''}\n> ${c.flavor}${c.outfit ? `\n> ชุด: ${c.outfit}` : ''}`);
    const embed = new EmbedBuilder()
        .setColor(best.color)
        .setTitle(`✨ เปิดซอง Luma Drift Cards — ดีที่สุด: ${best.emoji} ${best.label}`)
        .setDescription(lines.join('\n'))
        .addFields(
            { name: '🪙 เหรียญแสงดาวคงเหลือ', value: `${result.balance}`, inline: true },
            { name: '🎯 การันตีหายากขึ้นไป', value: `อีก ${result.pityRemaining} ใบ`, inline: true },
            { name: '🍂 ซีซันปัจจุบัน', value: result.season.label, inline: true }
        )
        .setFooter({ text: `ซองละ ${result.cost} เหรียญแสงดาว · เหรียญเกมใช้เปิดซองเท่านั้น แลกเงินจริงไม่ได้` })
        .setTimestamp();
    if (result.setBonuses.length) {
        embed.addFields({
            name: '🎉 เก็บครบชุด!',
            value: result.setBonuses.map(b => `ชุด${b.label} ครบแล้ว รับโบนัส **+${b.bonusCoins}** เหรียญแสงดาว`).join('\n')
        });
    }
    const bestCard = [...result.cards].sort((a, b) =>
        rarityOf(lib, b.rarity).points - rarityOf(lib, a.rarity).points)[0];
    if (bestCard) embed.setImage(cardArtUrl(lib, bestCard));
    if (user?.displayAvatarURL) embed.setThumbnail(user.displayAvatarURL());
    return embed;
}

function packButtons(userId, pullId) {
    return [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`cc_open:${userId}`).setLabel('เปิดอีกซอง').setEmoji('✨').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`cc_coins:${userId}`).setLabel('เช็คเหรียญ').setEmoji('👛').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`cc_share:${userId}:${pullId}`).setLabel('แชร์ผลลงห้อง').setEmoji('📣').setStyle(ButtonStyle.Success)
    ), backRow(userId, { hideOpen: true })];
}

function coinsPayload(lib, userId, state, note = '') {
    const summary = lib.collectionSummary(state);
    const rates = lib.RARITIES.map(r => `${r.emoji} ${r.label} **${r.rate}%**`).join(' · ');
    const embed = new EmbedBuilder()
        .setColor(0xec4899)
        .setTitle('👛 เหรียญแสงดาว Luma Drift Cards')
        .setDescription([
            note,
            `🪙 คงเหลือ **${summary.coins}** เหรียญแสงดาว (ซองละ ${lib.CAT_CARDS_CONFIG.packCost} เหรียญ ได้ ${lib.CAT_CARDS_CONFIG.cardsPerPack} ใบ)`,
            `🎁 เหรียญฟรีรายวัน **${lib.CAT_CARDS_CONFIG.dailyCoins}** เหรียญ วันละครั้ง`,
            `🎯 การันตีหายากขึ้นไป: ไม่ได้ใบหายากขึ้นไปติดกัน **${summary.pity}** ใบ อีก **${summary.pityRemaining}** ใบที่ได้รับเข้าคลังการันตี (เปิดซองนับทุกใบ ดรอปนับเฉพาะใบที่เลือกเก็บ ได้หายากขึ้นไปตัวนับเริ่มใหม่)`,
            `🍂 ซีซันปัจจุบัน: **${summary.season.label}** · สะสมแล้ว ${summary.ownedInPool}/${summary.poolTotal} แบบในพูลซีซันนี้`,
            '',
            `**อัตราออกการ์ด:** ${rates}`,
            'เหรียญแสงดาวเป็นเหรียญในเกมเท่านั้น ซื้อด้วยเงินจริงไม่ได้ แลก/ถอนเป็นเงินจริงไม่ได้ และโอนให้กันไม่ได้'
        ].filter(Boolean).join('\n'))
        .setImage(cardShareUrl())
        .setTimestamp();
    return {
        embeds: [embed],
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`cc_daily:${userId}`).setLabel('รับเหรียญฟรีวันนี้').setEmoji('🎁').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`cc_open:${userId}`).setLabel('เปิดซอง').setEmoji('✨').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId(`cc_collection:${userId}`).setLabel('คอลเลกชัน').setEmoji('🗂️').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(`cc_top:${userId}`).setLabel('อันดับ').setEmoji('🏆').setStyle(ButtonStyle.Secondary)
        ), backRow(userId, { hideOpen: true })]
    };
}

function tradeEmbed(lib, offer, statusLine) {
    const give = lib.CARD_BY_ID[offer.giveCardId];
    const want = lib.CARD_BY_ID[offer.wantCardId];
    const mark = ok => (ok ? '✅ ยืนยันแล้ว' : '⏳ รอยืนยัน');
    return new EmbedBuilder()
        .setColor(offer.status === 'executed' ? 0x22c55e : offer.status === 'pending' ? 0xf59e0b : 0x94a3b8)
        .setTitle(`🔄 เทรดการ์ดลูมาดริฟต์ \`${offer.id}\``)
        .setDescription([
            `<@${offer.fromId}> ให้: ${cardLine(lib, give)}`,
            `<@${offer.toId}> ให้: ${cardLine(lib, want)}`,
            '',
            `${mark(offer.confirmations.from)} <@${offer.fromId}> · ${mark(offer.confirmations.to)} <@${offer.toId}>`,
            statusLine || 'ทั้งสองฝ่ายต้องกดยืนยัน การ์ดจึงจะสลับมือ (แลก 1 ต่อ 1 เท่านั้น)',
            `หมดอายุ <t:${Math.floor(Date.parse(offer.expiresAt) / 1000)}:R>`
        ].join('\n'))
        .setTimestamp();
}
const tradeButtons = offerId => [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`cc_trade_confirm:${offerId}`).setLabel('ยืนยันเทรด').setEmoji('✅').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`cc_trade_cancel:${offerId}`).setLabel('ยกเลิก').setEmoji('✖️').setStyle(ButtonStyle.Danger)
)];

// ---------- การกระทำหลัก (ทุกตัววิ่งผ่าน store transaction เดียว) ----------
const openCooldown = new Map();
const sharedPulls = new Set();

function doOpenPack(store, user) {
    const nowMs = Date.now();
    const last = openCooldown.get(user.id) || 0;
    if (nowMs - last < 1200) return { error: 'แสงยังรวมตัวไม่เสร็จ รอแป๊บเดียวแล้วกดเปิดอีกซองได้เลย ✨' };
    openCooldown.set(user.id, nowMs);
    const result = store.openPack(user.id, { nowMs });
    if (!result.ok) {
        return { error: `❌ ${result.reason}\nกดปุ่มด้านล่างเพื่อรับเหรียญฟรีประจำวัน หรือเช็คเหรียญก่อน`, state: result.state };
    }
    return { result, pullId: result.pullId };
}

function doClaimDaily(store, user) {
    return store.claimDaily(user.id, { nowMs: Date.now(), accountCreatedAtMs: user.createdTimestamp });
}

function readPlayer(store, userId) {
    return store.getPlayer(userId);
}

// ยืนยันเทรด: ถ้าครบสองฝ่าย store จะแลกทันทีใน transaction เดียว
// ตรวจเจ้าของการ์ด/โควตา/อายุบัญชีซ้ำ ณ วินาทีแลก
async function doConfirmTrade(store, client, actor, tradeId) {
    const peek = store.getTrade(tradeId);
    if (!peek) return { error: 'ไม่พบรายการเทรดนี้ (อาจหมดอายุหรือถูกปิดไปแล้ว)' };
    if (actor.id !== peek.fromId && actor.id !== peek.toId) {
        return { error: 'เฉพาะคู่เทรดเท่านั้นที่ยืนยันได้', notParty: true };
    }
    const [fromUser, toUser] = await Promise.all([
        client.users.fetch(peek.fromId).catch(() => null),
        client.users.fetch(peek.toId).catch(() => null)
    ]);
    const outcome = store.confirmTrade(tradeId, actor.id, {
        nowMs: Date.now(),
        fromAccountCreatedAtMs: fromUser?.createdTimestamp ?? null,
        toAccountCreatedAtMs: toUser?.createdTimestamp ?? null
    });
    if (outcome.ok && outcome.executed) return { offer: outcome.offer, executed: true };
    if (outcome.ok && outcome.waiting) return { offer: outcome.offer, waiting: true };
    if (!outcome.offer) return { error: outcome.reason || 'ไม่พบรายการเทรดนี้แล้ว' };
    // ยืนยันครบสองฝ่ายแล้วแต่แลกไม่ได้ (การ์ดหาย/โควตาเต็ม/บัญชีใหม่) = เทรดไม่สำเร็จ
    const bothConfirmed = outcome.offer.confirmations?.from && outcome.offer.confirmations?.to;
    return {
        error: bothConfirmed && outcome.offer.status === 'pending'
            ? `❌ เทรดไม่สำเร็จ: ${outcome.reason}`
            : `❌ ${outcome.reason}`,
        offer: outcome.offer
    };
}

function doCancelTrade(store, actor, tradeId) {
    const outcome = store.cancelTrade(tradeId, actor.id, { nowMs: Date.now() });
    if (!outcome.offer) return { error: outcome.reason || 'ไม่พบรายการเทรดนี้แล้ว' };
    if (!outcome.ok) {
        return {
            error: `❌ ${outcome.reason}`,
            offer: outcome.offer,
            notParty: actor.id !== outcome.offer.fromId && actor.id !== outcome.offer.toId
        };
    }
    return { offer: outcome.offer, cancelled: true };
}

// ---------- Handle ----------
async function handleInteraction(interaction, forcedAction = '') {
    const isCommand = !forcedAction && interaction.isChatInputCommand() && COMMAND_NAMES.has(interaction.commandName);
    const isButton = Boolean(forcedAction) || (interaction.isButton() && String(interaction.customId || '').startsWith('cc_'));
    if (!isCommand && !isButton) return;
    const lib = await loadLib();
    const store = getStore(lib);
    const user = interaction.user;
    if (!store) return interaction.reply({ content: disabledMessage(storeError), components: [backRow(user.id)], ...EPHEMERAL });

    // ----- ปุ่ม -----
    if (isButton) {
        const parts = forcedAction ? [forcedAction, interaction.user.id] : String(interaction.customId).split(':');
        const action = parts[0];

        if (action === 'cc_trade_confirm' || action === 'cc_trade_cancel') {
            const tradeId = parts[1] || '';
            const outcome = action === 'cc_trade_confirm'
                ? await doConfirmTrade(store, interaction.client, user, tradeId)
                : doCancelTrade(store, user, tradeId);
            if (outcome.notParty || !outcome.offer) {
                return interaction.reply({ content: outcome.error || 'ทำรายการไม่ได้', ...EPHEMERAL });
            }
            const statusLine = outcome.executed
                ? '🎉 เทรดสำเร็จ! การ์ดสลับมือเรียบร้อยแล้ว'
                : outcome.cancelled
                    ? '✖️ ยกเลิกรายการเทรดแล้ว การ์ดยังอยู่กับเจ้าของเดิม'
                    : outcome.error
                        ? outcome.error
                        : 'ยืนยันแล้วหนึ่งฝ่าย รออีกฝ่ายกดยืนยัน';
            const payload = {
                embeds: [tradeEmbed(lib, outcome.offer, statusLine)],
                components: outcome.offer.status === 'pending' ? tradeButtons(tradeId) : []
            };
            // ปุ่มอยู่บนข้อความสาธารณะของเทรด → อัปเดตข้อความเดิมให้เห็นทั้งห้อง
            if (interaction.message && !interaction.message.flags?.has(MessageFlags.Ephemeral)) {
                return interaction.update(payload).catch(() =>
                    interaction.reply({ ...payload, ...EPHEMERAL }));
            }
            return interaction.reply({ ...payload, ...EPHEMERAL });
        }

        // ปุ่มส่วนตัว: เฉพาะเจ้าของผลเท่านั้นที่กดได้
        const ownerId = parts[1] || '';
        if (ownerId && ownerId !== user.id) {
            return interaction.reply({ content: 'ปุ่มนี้เป็นของเจ้าของซองเท่านั้น กดปุ่มเปิดซองในห้องการ์ดเพื่อเปิดของตัวเองได้เลย ✨', ...EPHEMERAL });
        }
        // ปุ่มบนแผงสาธารณะของห้อง (ไม่มีเจ้าของผูกไว้) ต้องตอบเฉพาะคนกด
        // ห้าม update ทับแผงสาธารณะ ไม่งั้นแผงห้องหายกลายเป็นผลของคนเดียว
        const onEphemeral = !forcedAction && (Boolean(ownerId) || Boolean(interaction.message?.flags?.has(MessageFlags.Ephemeral)));
        // กดจากแผงส่วนตัวให้แก้ข้อความเดิม ปุ่มกลับจะได้พากลับจากใบเดิม
        // ไม่สร้างแผงซ้อนทับกันจนคนกดงงว่าใบไหนคือใบปัจจุบัน
        const respond = payload => (onEphemeral
            ? interaction.update(payload).catch(() => interaction.reply({ ...payload, ...EPHEMERAL }))
            : interaction.reply({ ...payload, ...EPHEMERAL }));
        if (action === 'cc_open') {
            const outcome = doOpenPack(store, user);
            if (outcome.error) {
                const payload = outcome.state
                    ? coinsPayload(lib, user.id, outcome.state, outcome.error)
                    : { content: outcome.error, components: [backRow(user.id)] };
                if (onEphemeral) return interaction.update(payload).catch(() => interaction.reply({ ...payload, ...EPHEMERAL }));
                return interaction.reply({ ...payload, ...EPHEMERAL });
            }
            return revealPack(interaction, lib, user, outcome.result, outcome.pullId, onEphemeral);
        }
        if (action === 'cc_coins') {
            const state = readPlayer(store, user.id);
            return respond(coinsPayload(lib, user.id, state));
        }
        if (action === 'cc_daily') {
            const result = doClaimDaily(store, user);
            const note = result.ok
                ? `🎁 รับเหรียญฟรีวันนี้แล้ว **+${result.granted}** เหรียญแสงดาว!`
                : `❌ ${result.reason}`;
            const payload = coinsPayload(lib, user.id, result.state, note);
            if (onEphemeral) return interaction.update(payload)
                .catch(() => interaction.reply({ ...payload, ...EPHEMERAL }));
            return interaction.reply({ ...payload, ...EPHEMERAL });
        }
        if (action === 'cc_collection') {
            const state = readPlayer(store, user.id);
            const summary = lib.collectionSummary(state);
            const entries = Object.entries(state.collection)
                .filter(([id, n]) => lib.CARD_BY_ID[id] && Number(n) > 0);
            const unique = entries.length;
            const total = entries.reduce((sum, [, n]) => sum + Number(n), 0);
            const owned = entries
                .map(([id, n]) => `${cardLine(lib, lib.CARD_BY_ID[id])}${n > 1 ? ` ×${n}` : ''}`);
            const listText = owned.join('\n');
            const shownText = listText.slice(0, 3200);
            const embed = new EmbedBuilder().setColor(0xec4899)
                .setTitle(`🗂️ คอลเลกชันการ์ดลูมาดริฟต์ของ ${user.username}`)
                .setDescription([
                    `สะสม **${unique}** แบบ · รวม **${total}** ใบ · คะแนน **${summary.score}** · ครบชุด **${summary.setsComplete}** ชุด`,
                    `ซีซัน${summary.season.label}: เก็บได้ ${summary.ownedInPool}/${summary.poolTotal} แบบในพูล`,
                    '',
                    shownText || 'ยังไม่มีการ์ดเลย กดปุ่มเปิดซองได้เลย',
                    listText.length > shownText.length ? `…รายการยาว แสดงบางส่วนจากทั้งหมด ${unique} แบบ` : ''
                ].filter(Boolean).join('\n').slice(0, 4000))
                .setImage((() => {
                    const bestOwned = Object.keys(state.collection)
                        .filter(id => lib.CARD_BY_ID[id])
                        .sort((a, b) => rarityOf(lib, lib.CARD_BY_ID[b].rarity).points - rarityOf(lib, lib.CARD_BY_ID[a].rarity).points)[0];
                    return bestOwned ? cardArtUrl(lib, lib.CARD_BY_ID[bestOwned]) : cardShareUrl();
                })())
                .setTimestamp();
            return respond({ embeds: [embed], components: [backRow(user.id)] });
        }
        if (action === 'cc_top') {
            const ranked = store.rankCollectors(10);
            const medals = ['🥇', '🥈', '🥉'];
            const lines = ranked.length
                ? ranked.map((r, i) => `${medals[i] || `**#${i + 1}**`} <@${r.userId}> — **${r.score}** คะแนน · ${r.unique} แบบ · ${r.total} ใบ`).join('\n')
                : 'ยังไม่มีนักสะสมเลย เปิดซองแรกแล้วขึ้นอันดับกัน';
            return respond({ embeds: [new EmbedBuilder().setColor(0xf59e0b).setTitle('🏆 อันดับนักสะสม Luma Drift Cards').setDescription(lines).setTimestamp()], components: [backRow(user.id)] });
        }
        if (action === 'cc_drop') {
            const result = store.startDrop(user.id, { nowMs: Date.now() });
            if (!result.ok && !(result.dropId && Array.isArray(result.choices))) {
                const state = readPlayer(store, user.id);
                return interaction.reply({ ...coinsPayload(lib, user.id, state, `❌ ${result.reason}`), ...EPHEMERAL });
            }
            const embed = new EmbedBuilder().setColor(0x8b5cf6)
                .setTitle('🌠 ดรอปแสงดาว เลือกเก็บหนึ่งใบ')
                .setDescription([
                    result.choices.map((c, i) => `**ใบที่ ${i + 1}** ${cardLine(lib, c)}`).join('\n'),
                    '',
                    `${result.cost ? `ใช้ ${result.cost} เหรียญแสงดาวแล้ว ` : 'ดรอปเดิมยังค้างอยู่ '}เลือกภายใน 10 นาที ไม่เลือกคืนเหรียญเต็มจำนวน ตัวนับการันตีนับเฉพาะใบที่เลือกเก็บ${result.guaranteed ? ' รอบนี้การันตีหายากขึ้นไปทุกใบที่เห็น' : ''}`
                ].join('\n')).setImage(cardArtUrl(lib, result.choices[0])).setTimestamp();
            const row = new ActionRowBuilder().addComponents(
                ...result.choices.map((c, i) => new ButtonBuilder()
                    .setCustomId(`cc_drop_claim:${user.id}:${result.dropId}:${c.id}`)
                    .setLabel(`เก็บใบที่ ${i + 1}`).setEmoji('🌠').setStyle(ButtonStyle.Primary))
            );
            return respond({ embeds: [embed], components: [row, backRow(user.id)] });
        }
        if (action === 'cc_drop_claim') {
            const dropId = parts[2] || '';
            const cardId = parts[3] || '';
            const result = store.claimDrop(user.id, dropId, cardId, { nowMs: Date.now() });
            if (!result.ok) return interaction.reply({ content: `❌ ${result.reason}`, components: [backRow(user.id)], ...EPHEMERAL });
            const embed = new EmbedBuilder().setColor(rarityOf(lib, result.card.rarity).color)
                .setTitle('🌠 เก็บการ์ดจากดรอปแล้ว')
                .setDescription(`${cardLine(lib, result.card)}${result.card.pityTriggered ? ' 🎯 **ใบการันตี**' : ''}\nเหรียญคงเหลือ **${result.balance}** · การันตีหายากขึ้นไปอีก **${result.pityRemaining}** ใบที่ได้รับเข้าคลัง`)
                .setImage(cardArtUrl(lib, result.card))
                .setTimestamp();
            return interaction.update({ embeds: [embed], components: [backRow(user.id)] })
                .catch(() => interaction.reply({ embeds: [embed], components: [backRow(user.id)], ...EPHEMERAL }));
        }
        if (action === 'cc_battle') {
            const activity = await loadActivity();
            const state = readPlayer(store, user.id);
            const owned = Object.keys(state.collection || {}).filter(id => lib.CARD_BY_ID[id]);
            const deck = owned
                .sort((a, b) => lib.RARITY_BY_ID[lib.CARD_BY_ID[b].rarity].points - lib.RARITY_BY_ID[lib.CARD_BY_ID[a].rarity].points)
                .slice(0, 3);
            if (deck.length < 3) {
                return interaction.reply({
                    content: `ห้องต่อสู้ต้องมีการ์ดอย่างน้อย 3 แบบ ตอนนี้มี ${deck.length} แบบ เปิดซองหรือดรอปก่อนนะ`,
                    components: [backRow(user.id)], ...EPHEMERAL
                });
            }
            const field = activity.BATTLE_FIELDS[Math.floor(Math.random() * activity.BATTLE_FIELDS.length)];
            const roomId = `b${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
            const created = activity.createBattleRoom({ id: roomId, hostId: user.id, fieldId: field.id, deckCardIds: deck, collection: state.collection });
            if (!created.ok) return interaction.reply({ content: `❌ ${created.reason}`, components: [backRow(user.id)], ...EPHEMERAL });
            const joined = activity.joinAiOpponent(created.room, { difficulty: 'normal' });
            if (!joined.ok) return interaction.reply({ content: `❌ ${joined.reason}`, components: [backRow(user.id)], ...EPHEMERAL });
            const copies = typeof store.listCopies === 'function' ? store.listCopies(user.id) : [];
            const resolved = activity.resolveBattle(joined.room, { copiesByUser: { [user.id]: copies } });
            if (!resolved.ok) return interaction.reply({ content: `❌ ${resolved.reason}`, components: [backRow(user.id)], ...EPHEMERAL });
            const reward = resolved.result.rewards.find(r => r.userId === user.id);
            let granted = null;
            if (reward && reward.coins > 0 && typeof store.grantReward === 'function') {
                granted = store.grantReward({ id: reward.grantId, userId: user.id, kind: 'battle', coins: reward.coins });
            }
            const persona = activity.AI_ROOM_PERSONAS[field.id];
            const lines = resolved.result.rounds.map(r =>
                `รอบ ${r.round}: **${r.a.name}** พลัง ${r.a.power} ปะทะ **${r.b.name}** พลัง ${r.b.power} ${r.winnerId === user.id ? '✅ ชนะรอบนี้' : r.winnerId ? '❌ แพ้รอบนี้' : 'เสมอ'}`);
            const embed = new EmbedBuilder().setColor(0x6366f1)
                .setTitle(`⚔️ ห้องต่อสู้ ${field.label}`)
                .setDescription([
                    activity.formatAiRoomLine ? activity.formatAiRoomLine(joined.greeting) : (joined.greeting?.line || ''),
                    field.buffLabel, '', ...lines, '',
                    resolved.result.winnerId === user.id ? '🎉 ชนะห้องนี้!' : resolved.result.winnerId ? 'แพ้ห้องนี้ ลองจัดสำรับใหม่ได้เลย' : 'เสมอทั้งห้อง',
                    reward ? `รางวัล **+${reward.coins}** เหรียญแสงดาว${granted && granted.alreadyGranted ? ' (มอบไปแล้ว ไม่จ่ายซ้ำ)' : ''}` : '',
                    activity.formatAiRoomLine ? activity.formatAiRoomLine(resolved.result.aiLine) : (resolved.result.aiLine?.line || '')
                ].filter(Boolean).join('\n')).setTimestamp();
            return respond({ embeds: [embed], components: [backRow(user.id)] });
        }
        if (action === 'cc_share') {
            const pullId = parts[2] || '';
            const shareKey = `${pullId}:${interaction.channelId || ''}`;
            if (sharedPulls.has(shareKey)) {
                return interaction.reply({ content: '📣 แชร์ผลซองนี้ลงห้องนี้ไปแล้ว ไม่ได้โพสต์ซ้ำ', components: [backRow(user.id)], ...EPHEMERAL });
            }
            const pull = store.getPull(pullId);
            if (!pull || pull.userId !== user.id) {
                return interaction.reply({ content: 'ไม่พบผลการเปิดซองนี้แล้ว (อาจเก่าเกินไป) เปิดซองใหม่แล้วแชร์อีกครั้งนะ', components: [backRow(user.id)], ...EPHEMERAL });
            }
            if (!interaction.channel?.send) {
                return interaction.reply({ content: 'ห้องนี้โพสต์ข้อความสาธารณะไม่ได้', components: [backRow(user.id)], ...EPHEMERAL });
            }
            const best = rarityOf(lib, pull.bestRarity);
            const embed = new EmbedBuilder()
                .setColor(best.color)
                .setTitle(`📣 <@${user.id}> เปิดซอง Luma Drift Cards ได้ ${best.emoji} ${best.label}!`)
                .setDescription(pull.cardIds.filter(id => lib.CARD_BY_ID[id]).map(id => cardLine(lib, lib.CARD_BY_ID[id])).join('\n'))
                .setFooter({ text: 'กดปุ่มเปิดซองในห้องการ์ดได้เลย · เหรียญแสงดาวเป็นเหรียญในเกม แลกเงินจริงไม่ได้' })
                .setTimestamp();
            const shareBest = pull.cardIds.filter(id => lib.CARD_BY_ID[id])
                .sort((a, b) => rarityOf(lib, lib.CARD_BY_ID[b].rarity).points - rarityOf(lib, lib.CARD_BY_ID[a].rarity).points)[0];
            if (shareBest) embed.setImage(cardArtUrl(lib, lib.CARD_BY_ID[shareBest]));
            if (user.displayAvatarURL) embed.setThumbnail(user.displayAvatarURL());
            await interaction.channel.send({ content: `<@${user.id}>`, embeds: [embed] });
            sharedPulls.add(shareKey);
            if (sharedPulls.size > 1000) sharedPulls.clear();
            return interaction.reply({ content: '📣 แชร์ผลลงห้องเรียบร้อยแล้ว!', components: [backRow(user.id)], ...EPHEMERAL });
        }
        // ปุ่มการ์ดรุ่นเก่าที่ระบบนี้ไม่รู้จักแล้ว ตอบพร้อมปุ่มกลับเสมอ
        // เดิมเงียบหายไปเลย Discord เลยโชว์ว่ากดแล้วหมดเวลา
        return interaction.reply({
            content: 'ปุ่มนี้เป็นแผงการ์ดรุ่นเก่า ใช้ต่อไม่ได้แล้ว กดกลับแผงการ์ดเพื่อใช้ปุ่มรุ่นปัจจุบันได้เลย',
            components: [backRow(user.id)], ...EPHEMERAL
        });
    }

    // ----- คำสั่ง -----
    const name = interaction.commandName;

    if (name === 'cat_pack') {
        const outcome = doOpenPack(store, user);
        if (outcome.error) {
            const payload = outcome.state
                ? coinsPayload(lib, user.id, outcome.state, outcome.error)
                : { content: outcome.error, components: [backRow(user.id)] };
            return interaction.reply({ ...payload, ...EPHEMERAL });
        }
        return revealPack(interaction, lib, user, outcome.result, outcome.pullId, false);
    }

    if (name === 'cat_daily') {
        const result = doClaimDaily(store, user);
        const note = result.ok
            ? `🎁 รับเหรียญฟรีวันนี้แล้ว **+${result.granted}** เหรียญแสงดาว!`
            : `❌ ${result.reason}`;
        return interaction.reply({ ...coinsPayload(lib, user.id, result.state, note), ...EPHEMERAL });
    }

    if (name === 'cat_coins') {
        const state = readPlayer(store, user.id);
        return interaction.reply({ ...coinsPayload(lib, user.id, state), ...EPHEMERAL });
    }

    if (name === 'cat_collection') {
        const target = interaction.options.getUser('สมาชิก') || user;
        const state = readPlayer(store, target.id);
        const summary = lib.collectionSummary(state);
        const owned = Object.entries(state.collection)
            .filter(([id, n]) => lib.CARD_BY_ID[id] && Number(n) > 0)
            .map(([id, n]) => ({ card: lib.CARD_BY_ID[id], n }))
            .sort((a, b) => lib.RARITIES.findIndex(r => r.id === b.card.rarity)
                - lib.RARITIES.findIndex(r => r.id === a.card.rarity));
        const ownedLines = owned.length
            ? owned.map(({ card, n }) => `${cardLine(lib, card)} (\`${card.id}\`)${n > 1 ? ` ×${n}` : ''}`).join('\n')
            : 'ยังไม่มีการ์ดเลย กดปุ่มรับเหรียญวันนี้แล้วเปิดซองแรกได้เลย ✨';
        const setLines = summary.sets.map(s =>
            `${s.complete ? '🎉' : '▫️'} ชุด${s.label} **${s.ownedCount}/${s.total}**${s.complete ? ' ครบแล้ว!' : ` (โบนัสครบชุด +${s.bonusCoins} เหรียญ)`}`).join('\n');
        const rewards = typeof store.getPlayerRewards === 'function'
            ? store.getPlayerRewards(target.id) : { titles: [], badges: [] };
        const rewardLines = [
            rewards.badges.length ? `ตรา/เหรียญรางวัล: ${rewards.badges.map(b => b.badge).join(' ')}` : '',
            rewards.titles.length ? `ฉายา: ${rewards.titles.map(t => `「${t.title}」`).join(' ')}` : ''
        ].filter(Boolean).join('\n');
        const embed = new EmbedBuilder()
            .setColor(0xec4899)
            .setTitle(`🗂️ คอลเลกชันการ์ดลูมาดริฟต์ของ ${target.username}`)
            .setDescription([
                `สะสม **${owned.length}** แบบ · รวม **${owned.reduce((sum, x) => sum + Number(x.n), 0)}** ใบ · คะแนนนักสะสม **${summary.score}** · ครบชุด **${summary.setsComplete}** ชุด`,
                `ซีซัน${summary.season.label}: เก็บได้ ${summary.ownedInPool}/${summary.poolTotal} แบบในพูล`,
                '',
                ownedLines.slice(0, 2500),
                rewardLines,
                '',
                '**ความคืบหน้าชุดการ์ด**',
                setLines
            ].join('\n').slice(0, 4000))
            .setFooter({ text: 'ชื่อในวงเล็บคือรหัสการ์ด ใช้กับ /cat_wishlist และ /cat_trade ได้' })
            .setTimestamp();
        if (target.displayAvatarURL) embed.setThumbnail(target.displayAvatarURL());
        return interaction.reply({ embeds: [embed], components: [backRow(user.id)], ...EPHEMERAL });
    }

    if (name === 'cat_wishlist') {
        const sub = interaction.options.getSubcommand();
        if (sub === 'list') {
            const state = readPlayer(store, user.id);
            const lines = state.wishlist.length
                ? state.wishlist.map(id => {
                    const c = lib.CARD_BY_ID[id];
                    return `${cardLine(lib, c)} (\`${c.id}\`)${state.collection[id] ? ' ✅ มีแล้ว' : ''}`;
                }).join('\n')
                : 'รายการอยากได้ยังว่าง เพิ่มการ์ดที่อยากได้จากเมนูรายการอยากได้ 💖';
            return interaction.reply({
                embeds: [new EmbedBuilder().setColor(0xec4899)
                    .setTitle('💖 การ์ดลูมาดริฟต์ที่อยากได้').setDescription(lines)],
                components: [backRow(user.id)], ...EPHEMERAL
            });
        }
        const found = lib.findCard(interaction.options.getString('การ์ด', true));
        if (!found) {
            return interaction.reply({ content: '❌ ไม่พบการ์ดนี้ ลองเช็กชื่อไทยหรือรหัสการ์ดจากคอลเลกชันของคุณ', components: [backRow(user.id)], ...EPHEMERAL });
        }
        // เช็กก่อนสลับแบบ synchronous ติดกัน ไม่มี await คั่น จึงไม่มีคำสั่งอื่นแทรกกลาง
        // store.toggleWishlist เองก็ atomic ใน transaction เดียว
        const outcome = (() => {
            const has = readPlayer(store, user.id).wishlist.includes(found.id);
            if ((sub === 'add' && has) || (sub === 'remove' && !has)) {
                return { error: sub === 'add' ? 'การ์ดนี้อยู่ในรายการอยากได้แล้ว' : 'การ์ดนี้ไม่ได้อยู่ในรายการอยากได้' };
            }
            const result = store.toggleWishlist(user.id, found.id);
            if (!result.ok) return { error: `❌ ${result.reason}` };
            return { added: result.added, wishlist: result.wishlist };
        })();
        if (outcome.error) return interaction.reply({ content: outcome.error, components: [backRow(user.id)], ...EPHEMERAL });
        return interaction.reply({
            content: outcome.added
                ? `💖 เพิ่ม ${cardLine(lib, found)} เข้า wishlist แล้ว (${outcome.wishlist.length}/${lib.CAT_CARDS_CONFIG.wishlistMax})`
                : `🗑️ เอา ${cardLine(lib, found)} ออกจาก wishlist แล้ว`,
            components: [backRow(user.id)], ...EPHEMERAL
        });
    }

    if (name === 'cat_trade') {
        const sub = interaction.options.getSubcommand();
        if (sub === 'list') {
            const mine = store.listTradesForUser(user.id);
            const lines = mine.length
                ? mine.map(o => `\`${o.id}\` <@${o.fromId}> ⇄ <@${o.toId}>: **${lib.CARD_BY_ID[o.giveCardId].name}** ⇄ **${lib.CARD_BY_ID[o.wantCardId].name}** (ยืนยัน: ${o.confirmations.from ? '✅' : '⏳'}/${o.confirmations.to ? '✅' : '⏳'})`).join('\n')
                : 'ไม่มีรายการเทรดที่รออยู่ เสนอเทรดกับเพื่อนได้จากเมนูเทรดการ์ด 🔄';
            return interaction.reply({
                embeds: [new EmbedBuilder().setColor(0xf59e0b)
                    .setTitle('🔄 รายการเทรดที่รออยู่ของคุณ').setDescription(lines)],
                components: [backRow(user.id)], ...EPHEMERAL
            });
        }
        if (sub === 'confirm' || sub === 'cancel') {
            const tradeId = interaction.options.getString('รหัสเทรด', true).trim();
            const outcome = sub === 'confirm'
                ? await doConfirmTrade(store, interaction.client, user, tradeId)
                : doCancelTrade(store, user, tradeId);
            if (!outcome.offer) return interaction.reply({ content: outcome.error, components: [backRow(user.id)], ...EPHEMERAL });
            const statusLine = outcome.executed
                ? '🎉 เทรดสำเร็จ! การ์ดสลับมือเรียบร้อยแล้ว'
                : outcome.cancelled
                    ? '✖️ ยกเลิกรายการเทรดแล้ว'
                    : outcome.error || 'ยืนยันแล้ว รออีกฝ่ายกดยืนยัน (ปุ่มอยู่บนข้อความเสนอเทรดในห้อง)';
            return interaction.reply({
                embeds: [tradeEmbed(lib, outcome.offer, statusLine)],
                components: outcome.offer.status === 'pending' ? [...tradeButtons(tradeId), backRow(user.id)] : [backRow(user.id)],
                ...EPHEMERAL
            });
        }
        // propose
        const target = interaction.options.getUser('สมาชิก', true);
        if (target.bot) return interaction.reply({ content: '❌ เทรดกับบอทไม่ได้', components: [backRow(user.id)], ...EPHEMERAL });
        if (target.id === user.id) return interaction.reply({ content: '❌ เทรดกับตัวเองไม่ได้', components: [backRow(user.id)], ...EPHEMERAL });
        const give = lib.findCard(interaction.options.getString('การ์ดของฉัน', true));
        const want = lib.findCard(interaction.options.getString('การ์ดที่ขอ', true));
        if (!give || !want) {
            return interaction.reply({ content: '❌ ไม่พบการ์ดที่ระบุ ลองเช็กชื่อไทยหรือรหัสการ์ดจากคอลเลกชันของคุณ', components: [backRow(user.id)], ...EPHEMERAL });
        }
        // เช็กเจ้าของการ์ดเพื่อข้อความเดิม แล้วสร้างเทรดผ่าน store แบบ synchronous ติดกัน
        // store.createTrade ตรวจซ้ำใน transaction เดียว ข้ามโปรเซสก็ปลอดภัย
        const outcome = (() => {
            if (!readPlayer(store, user.id).collection[give.id]) return { error: `❌ คุณไม่มีการ์ด **${give.name}**` };
            if (!readPlayer(store, target.id).collection[want.id]) return { error: `❌ <@${target.id}> ไม่มีการ์ด **${want.name}**` };
            const created = store.createTrade({
                id: crypto.randomBytes(4).toString('hex'),
                fromId: user.id, toId: target.id,
                giveCardId: give.id, wantCardId: want.id, nowMs: Date.now()
            });
            if (!created.ok) return { error: `❌ ${created.reason}` };
            return { offer: created.offer };
        })();
        if (outcome.error) return interaction.reply({ content: outcome.error, components: [backRow(user.id)], ...EPHEMERAL });
        // โพสต์สาธารณะให้คู่เทรดเห็นและกดยืนยัน ทั้งสองฝ่ายต้องกดเอง
        let posted = false;
        if (interaction.channel?.send) {
            posted = await interaction.channel.send({
                content: `<@${target.id}> มีคนเสนอเทรดการ์ดลูมาดริฟต์กับคุณ! ✨`,
                embeds: [tradeEmbed(lib, outcome.offer)],
                components: tradeButtons(outcome.offer.id)
            }).then(() => true).catch(() => false);
        }
        return interaction.reply({
            content: posted
                ? `🔄 เสนอเทรดแล้ว รหัสเทรด \`${outcome.offer.id}\` — ทั้งคุณและ <@${target.id}> ต้องกดปุ่มยืนยันบนข้อความในห้อง การ์ดจึงจะสลับมือ`
                : `🔄 สร้างรายการเทรดแล้ว รหัสเทรด \`${outcome.offer.id}\` แต่โพสต์ลงห้องไม่ได้ ให้คู่เทรดกดปุ่มยืนยันบนข้อความเทรด`,
            components: [backRow(user.id)], ...EPHEMERAL
        });
    }

    if (name === 'cat_top') {
        const ranked = store.rankCollectors(10);
        const medals = ['🥇', '🥈', '🥉'];
        const lines = ranked.length
            ? ranked.map((r, i) => `${medals[i] || `**#${i + 1}**`} <@${r.userId}> — **${r.score}** คะแนน · ${r.unique} แบบ · ${r.total} ใบ · ครบ ${r.setsComplete} ชุด`).join('\n')
            : 'ยังไม่มีนักสะสมเลย เปิดซองแรกด้วย `/cat_pack` แล้วขึ้นอันดับกัน ✨';
        // อันดับเป็นข้อมูลสาธารณะ โพสต์ให้เห็นทั้งห้อง
        return interaction.reply({
            embeds: [new EmbedBuilder().setColor(0xf59e0b)
                .setTitle('🏆 อันดับนักสะสม Luma Drift Cards')
                .setDescription(lines)
                .setFooter({ text: 'คะแนนจากความหายากของการ์ดและชุดที่เก็บครบ · /cat_pack เปิดซองของคุณ' })
                .setTimestamp()]
        });
    }
}

// ตัวห่อชั้นนอก: error ใด ๆ ในระบบการ์ด (โหลด lib ไม่ได้, store พังกลางทาง)
// ต้องไม่ทำให้บอททั้งตัวหรือ handler ระบบอื่นพังตาม — log ชัด ๆ แล้วตอบผู้ใช้แบบ เห็นเฉพาะคนกด
async function Handle(interaction) {
    const isCommand = interaction.isChatInputCommand() && COMMAND_NAMES.has(interaction.commandName);
    const isButton = interaction.isButton() && String(interaction.customId || '').startsWith('cc_');
    if (!isCommand && !isButton) return;
    try {
        return await handleInteraction(interaction);
    } catch (err) {
        console.error(`[CatCards] ❌ ระบบการ์ดลูมาดริฟต์ทำงานผิดพลาด (${interaction.commandName || interaction.customId || 'button'}): ${err.stack || err.message}`);
        // เปิดฐานไม่ได้เลยกับพังกลางทางเป็นคนละเรื่อง บอกผู้ใช้แยกกัน
        const payload = { content: store ? errorMessage(err) : disabledMessage(storeError || err), ...EPHEMERAL };
        try {
            if (interaction.replied || interaction.deferred) return await interaction.followUp(payload);
            return await interaction.reply(payload);
        } catch {
            return undefined; // ตอบกลับไม่ได้ก็ไม่ให้ล้มบอท
        }
    }
}

// store ตัวเดียวกันทั้งระบบการ์ด: CatActivity เรียกตัวนี้เพื่อมอบรางวัล
// battle pass/ซีซัน/raid/UGC เข้า DB เดียวกับคอลเลกชัน (ห้ามเปิด store แยก
// ไม่งั้นรางวัลกับคอลเลกชันอยู่คนละฐานและกันจ่ายซ้ำข้ามกันไม่ได้)
// เปิดไม่สำเร็จคืน null ให้ผู้เรียกค้างรางวัลเป็น pending ไว้ retry ไม่ใช่ทิ้ง
async function getSharedStore() {
    const lib = await loadLib();
    return getStore(lib);
}

// สถานะจริงสำหรับแผงหลัก: ลองเปิด อ่าน และเขียนฐานจริงก่อนบอกว่าพร้อมใช้
// เปิดไม่ได้คืน ready:false พร้อมสาเหตุจริง ไม่โยน error ออกไปทำแผงพัง
// dbPath แนบไปด้วย เจ้าของเทียบกับฝั่งเว็บได้เลยว่าเปิดไฟล์เดียวกันไหม
async function getCardDbStatus() {
    try {
        const shared = await getSharedStore();
        if (!shared) {
            return {
                ready: false,
                noteTh: `ฐานข้อมูลการ์ดเปิดไม่สำเร็จ: ${shortCause(storeError)} ระบบจะลองเปิดใหม่เองใน 5 วินาที`
            };
        }
        const health = shared.healthCheck({ write: true });
        return {
            ready: true,
            noteTh: 'เปิดซองและรับเหรียญรายวันได้เลย',
            players: health.players,
            dbPath: health.dbPath
        };
    } catch (err) {
        // ตัวที่เปิดค้างใช้ต่อไม่ได้ ทิ้งแคชให้รอบถัดไปลองเปิดไฟล์ปัจจุบันใหม่
        try { store?.close(); } catch { /* ปิดไปแล้ว */ }
        store = null;
        storeError = err;
        storeRetryAt = 0;
        scheduleStoreRetry();
        return { ready: false, noteTh: `ฐานข้อมูลการ์ดใช้ไม่ได้: ${shortCause(err)} ระบบจะลองเปิดใหม่เอง` };
    }
}

// อุ่นเครื่องตั้งแต่บอทเริ่ม: โหลด lib และเปิดฐานไว้ก่อนมีคนกด
// ปุ่มแรกหลังเริ่มบอทจึงไม่ต้องรอโหลดโมดูล ซ่อมตารางเก่า และย้ายข้อมูล
// จนเกินเวลาตอบของ Discord เปิดพลาดก็มีตัวลองใหม่เบื้องหลังคอยเปิดให้เอง
loadLib().then(lib => { getStore(lib); }).catch(err => {
    console.error(`[CatCards] ❌ โหลดระบบการ์ดตอนเริ่มบอทไม่สำเร็จ จะลองใหม่เอง: ${err.message}`);
    scheduleStoreRetry();
});

// แผงหลักกดปุ่มการ์ดครั้งเดียวทำเลย ไม่ส่งปุ่มกลางทางให้กดซ้ำ
async function runAction(interaction, action) {
    try {
        return await handleInteraction(interaction, action);
    } catch (err) {
        console.error(`[CatCards] ❌ ระบบการ์ดลูมาดริฟต์ทำงานผิดพลาด (${action}): ${err.stack || err.message}`);
        const payload = { content: store ? errorMessage(err) : disabledMessage(storeError || err), ...EPHEMERAL };
        if (interaction.replied || interaction.deferred) return interaction.followUp(payload).catch(() => null);
        return interaction.reply(payload).catch(() => null);
    }
}

module.exports = {
    Handle, commands, getSharedStore, getCardDbStatus, runAction,
    // เทสต์จำลอง: แกล้งว่าเปิดฐานข้อมูลพลาดและครบเวลารอแล้ว
    // คำสั่งถัดไปต้องลองเปิดใหม่เอง ไม่ปิดระบบค้างจนรีสตาร์ท
    __simulateStoreFailureForTest() {
        store = null;
        storeError = new Error('จำลองฐานข้อมูลล็อกชั่วคราว');
        storeRetryAt = 0;
    }
};
