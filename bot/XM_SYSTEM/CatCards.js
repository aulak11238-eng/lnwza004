// Meow Claw Cards — เกมการ์ดแมวต้นฉบับในบอท Discord (เฟส 3)
// ตรรกะหลักทั้งหมดอยู่ใน lib/catCards.js (ESM, pure/testable) ไฟล์นี้เป็นชั้น Discord + เก็บข้อมูล
// เหรียญอุ้งเท้าเป็นเหรียญเกมล้วน แยกจากเงินจริง/Wallet ร้านค้า ซื้อซองด้วยเหรียญเกมเท่านั้น
// แลก/ถอนเป็นเงินจริงไม่ได้ และไม่มีการโอนเหรียญระหว่างผู้เล่น
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
    SlashCommandBuilder, EmbedBuilder, ActionRowBuilder,
    ButtonBuilder, ButtonStyle, MessageFlags
} = require('discord.js');

const DB_PATH = path.join(__dirname, '../XM_DATA', 'cat_cards.json');
const EPHEMERAL = { flags: MessageFlags.Ephemeral };

// โหลด lib (ESM) แบบเดียวกับที่ bot/index.js โหลด lib อื่น ๆ
let libPromise = null;
const loadLib = () => {
    if (!libPromise) libPromise = import('../../lib/catCards.js');
    return libPromise;
};

// ---------- ที่เก็บข้อมูล: JSON ไฟล์เดียว เขียนแบบ atomic (tmp + rename) ตามแบบ XM_Store ----------
// ทุกการแก้ข้อมูลวิ่งผ่าน mutex ตัวเดียว (อ่าน-แก้-เขียนจบในคิว) เทรด/เปิดซองจึงไม่ชนกัน
// ไม่มีการ์ดหายหรือซ้ำจากคำสั่งที่กดพร้อมกัน (บอทรันโปรเซสเดียว)
let queue = Promise.resolve();
function withLock(fn) {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
}
function loadDb() {
    try {
        const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
        if (parsed && typeof parsed === 'object') {
            return {
                players: parsed.players && typeof parsed.players === 'object' ? parsed.players : {},
                trades: parsed.trades && typeof parsed.trades === 'object' ? parsed.trades : {},
                pulls: parsed.pulls && typeof parsed.pulls === 'object' ? parsed.pulls : {}
            };
        }
    } catch {}
    return { players: {}, trades: {}, pulls: {} };
}
function saveDb(db) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    fs.writeFileSync(DB_PATH + '.tmp', JSON.stringify(db, null, 2));
    fs.renameSync(DB_PATH + '.tmp', DB_PATH);
}
function pruneDb(db, nowMs) {
    for (const [id, offer] of Object.entries(db.trades)) {
        const age = nowMs - Date.parse(offer.createdAt || 0);
        if (offer.status !== 'pending' && age > 86400000) delete db.trades[id];
        else if (offer.status === 'pending' && Date.parse(offer.expiresAt || 0) <= nowMs) offer.status = 'expired';
    }
    const pullIds = Object.keys(db.pulls);
    if (pullIds.length > 200) {
        pullIds.sort((a, b) => Date.parse(db.pulls[a].at || 0) - Date.parse(db.pulls[b].at || 0));
        for (const id of pullIds.slice(0, pullIds.length - 200)) delete db.pulls[id];
    }
}

// ---------- คำสั่ง ----------
const commands = [
    new SlashCommandBuilder().setName('cat_pack')
        .setDescription('🐾 เปิดซองการ์ดแมว Meow Claw Cards (ใช้เหรียญอุ้งเท้าในเกมเท่านั้น)'),
    new SlashCommandBuilder().setName('cat_daily')
        .setDescription('🪙 รับเหรียญอุ้งเท้าฟรีประจำวันสำหรับเปิดซองการ์ดแมว'),
    new SlashCommandBuilder().setName('cat_coins')
        .setDescription('👛 เช็คเหรียญอุ้งเท้า อัตราออกการ์ด และตัวนับการันตี (pity)'),
    new SlashCommandBuilder().setName('cat_collection')
        .setDescription('🗂️ ดูคอลเลกชันการ์ดแมวและความคืบหน้าชุดการ์ด')
        .addUserOption(o => o.setName('สมาชิก').setDescription('ดูคอลเลกชันของสมาชิกคนอื่น (เว้นว่างเพื่อดูของตัวเอง)').setRequired(false)),
    new SlashCommandBuilder().setName('cat_wishlist')
        .setDescription('💖 จัดการ wishlist การ์ดแมวที่อยากได้')
        .addSubcommand(s => s.setName('list').setDescription('ดู wishlist ของตัวเอง'))
        .addSubcommand(s => s.setName('add').setDescription('เพิ่มการ์ดเข้า wishlist')
            .addStringOption(o => o.setName('การ์ด').setDescription('ชื่อไทยหรือรหัสการ์ด เช่น มะลิ หรือ mali').setRequired(true)))
        .addSubcommand(s => s.setName('remove').setDescription('เอาการ์ดออกจาก wishlist')
            .addStringOption(o => o.setName('การ์ด').setDescription('ชื่อไทยหรือรหัสการ์ด').setRequired(true))),
    new SlashCommandBuilder().setName('cat_trade')
        .setDescription('🔄 เทรดการ์ดแมวกับผู้เล่นอื่นแบบแลก 1 ต่อ 1 ยืนยันสองฝ่าย')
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
        .setDescription('🏆 อันดับนักสะสมการ์ดแมว Meow Claw Cards')
];
const COMMAND_NAMES = new Set(commands.map(c => c.name));

// ---------- ตัวช่วยแสดงผล ----------
const rarityOf = (lib, id) => lib.RARITY_BY_ID[id];
const cardLine = (lib, c, extra = '') =>
    `${rarityOf(lib, c.rarity).emoji} **${c.name}** · ${rarityOf(lib, c.rarity).label} · ชุด${lib.SET_BY_ID[c.set].label}${extra}`;

function packEmbed(lib, user, result) {
    const best = rarityOf(lib, result.bestRarity);
    const lines = result.cards.map(c =>
        `${cardLine(lib, c)}${c.isNew ? ' ✨ **ใบใหม่!**' : ''}${c.pityTriggered ? ' 🎯 **การันตี pity**' : ''}\n> ${c.flavor}`);
    const embed = new EmbedBuilder()
        .setColor(best.color)
        .setTitle(`🐾 เปิดซอง Meow Claw Cards — ดีที่สุด: ${best.emoji} ${best.label}`)
        .setDescription(lines.join('\n'))
        .addFields(
            { name: '🪙 เหรียญอุ้งเท้าคงเหลือ', value: `${result.balance}`, inline: true },
            { name: '🎯 การันตีหายากขึ้นไป', value: `อีก ${result.pityRemaining} ใบ`, inline: true },
            { name: '🍂 ซีซันปัจจุบัน', value: result.season.label, inline: true }
        )
        .setFooter({ text: `ซองละ ${result.cost} เหรียญอุ้งเท้า · เหรียญเกมใช้เปิดซองเท่านั้น แลกเงินจริงไม่ได้` })
        .setTimestamp();
    if (result.setBonuses.length) {
        embed.addFields({
            name: '🎉 เก็บครบชุด!',
            value: result.setBonuses.map(b => `ชุด${b.label} ครบแล้ว รับโบนัส **+${b.bonusCoins}** เหรียญอุ้งเท้า`).join('\n')
        });
    }
    if (user?.displayAvatarURL) embed.setThumbnail(user.displayAvatarURL());
    return embed;
}

function packButtons(userId, pullId) {
    return [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`cc_open:${userId}`).setLabel('เปิดอีกซอง').setEmoji('🐾').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`cc_coins:${userId}`).setLabel('เช็คเหรียญ').setEmoji('👛').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`cc_share:${userId}:${pullId}`).setLabel('แชร์ผลลงห้อง').setEmoji('📣').setStyle(ButtonStyle.Success)
    )];
}

function coinsPayload(lib, userId, state, note = '') {
    const summary = lib.collectionSummary(state);
    const rates = lib.RARITIES.map(r => `${r.emoji} ${r.label} **${r.rate}%**`).join(' · ');
    const embed = new EmbedBuilder()
        .setColor(0xec4899)
        .setTitle('👛 เหรียญอุ้งเท้า Meow Claw Cards')
        .setDescription([
            note,
            `🪙 คงเหลือ **${summary.coins}** เหรียญอุ้งเท้า (ซองละ ${lib.CAT_CARDS_CONFIG.packCost} เหรียญ ได้ ${lib.CAT_CARDS_CONFIG.cardsPerPack} ใบ)`,
            `🎁 เหรียญฟรีรายวัน **${lib.CAT_CARDS_CONFIG.dailyCoins}** เหรียญ วันละครั้ง`,
            `🎯 การันตีระดับหายากขึ้นไปภายในอีก **${summary.pityRemaining}** ใบ (เปิดครบ ${lib.CAT_CARDS_CONFIG.pityLimit} ใบโดยไม่ได้หายากขึ้นไป)`,
            `🍂 ซีซันปัจจุบัน: **${summary.season.label}** · สะสมแล้ว ${summary.ownedInPool}/${summary.poolTotal} แบบในพูลซีซันนี้`,
            '',
            `**อัตราออกการ์ด:** ${rates}`,
            'เหรียญอุ้งเท้าเป็นเหรียญในเกมเท่านั้น ซื้อด้วยเงินจริงไม่ได้ แลก/ถอนเป็นเงินจริงไม่ได้ และโอนให้กันไม่ได้'
        ].filter(Boolean).join('\n'))
        .setTimestamp();
    return {
        embeds: [embed],
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`cc_daily:${userId}`).setLabel('รับเหรียญฟรีวันนี้').setEmoji('🎁').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`cc_open:${userId}`).setLabel('เปิดซอง').setEmoji('🐾').setStyle(ButtonStyle.Primary)
        )]
    };
}

function tradeEmbed(lib, offer, statusLine) {
    const give = lib.CARD_BY_ID[offer.giveCardId];
    const want = lib.CARD_BY_ID[offer.wantCardId];
    const mark = ok => (ok ? '✅ ยืนยันแล้ว' : '⏳ รอยืนยัน');
    return new EmbedBuilder()
        .setColor(offer.status === 'executed' ? 0x22c55e : offer.status === 'pending' ? 0xf59e0b : 0x94a3b8)
        .setTitle(`🔄 เทรดการ์ดแมว \`${offer.id}\``)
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

// ---------- การกระทำหลัก (ทุกตัวแก้ข้อมูลใต้ lock เดียวกัน) ----------
const openCooldown = new Map();

async function doOpenPack(lib, user) {
    const nowMs = Date.now();
    const last = openCooldown.get(user.id) || 0;
    if (nowMs - last < 2000) return { error: 'เปิดซองเร็วเกินไป รอ 2 วินาทีนะ 🐾' };
    openCooldown.set(user.id, nowMs);
    return withLock(() => {
        const db = loadDb();
        pruneDb(db, nowMs);
        const state = lib.normalizePlayerState(db.players[user.id]);
        const result = lib.openPack(state, { nowMs });
        if (!result.ok) {
            return { error: `❌ ${result.reason}\nกดปุ่มด้านล่างเพื่อรับเหรียญฟรีประจำวัน หรือเช็คเหรียญก่อน`, state };
        }
        db.players[user.id] = result.state;
        const pullId = crypto.randomBytes(6).toString('hex');
        db.pulls[pullId] = {
            userId: user.id,
            cardIds: result.cards.map(c => c.id),
            bestRarity: result.bestRarity,
            at: new Date(nowMs).toISOString()
        };
        saveDb(db);
        return { result, pullId };
    });
}

async function doClaimDaily(lib, user) {
    const nowMs = Date.now();
    return withLock(() => {
        const db = loadDb();
        pruneDb(db, nowMs);
        const state = lib.normalizePlayerState(db.players[user.id]);
        const result = lib.claimDaily(state, { nowMs, accountCreatedAtMs: user.createdTimestamp });
        if (result.ok) {
            db.players[user.id] = result.state;
            saveDb(db);
        }
        return result;
    });
}

async function readPlayer(lib, userId) {
    return withLock(() => {
        const db = loadDb();
        return lib.normalizePlayerState(db.players[userId]);
    });
}

// ยืนยันเทรด: ถ้าครบสองฝ่ายจะแลกทันทีใต้ lock เดียว ตรวจเจ้าของการ์ดซ้ำ ณ วินาทีแลก
async function doConfirmTrade(lib, client, actor, tradeId) {
    const peek = await withLock(() => loadDb().trades[tradeId] || null);
    if (!peek) return { error: 'ไม่พบรายการเทรดนี้ (อาจหมดอายุหรือถูกปิดไปแล้ว)' };
    if (actor.id !== peek.fromId && actor.id !== peek.toId) {
        return { error: 'เฉพาะคู่เทรดเท่านั้นที่ยืนยันได้', notParty: true };
    }
    const [fromUser, toUser] = await Promise.all([
        client.users.fetch(peek.fromId).catch(() => null),
        client.users.fetch(peek.toId).catch(() => null)
    ]);
    const nowMs = Date.now();
    return withLock(() => {
        const db = loadDb();
        pruneDb(db, nowMs);
        const offer = db.trades[tradeId];
        if (!offer) return { error: 'ไม่พบรายการเทรดนี้แล้ว' };
        const confirmed = lib.confirmTradeOffer(offer, actor.id, nowMs);
        if (!confirmed.ok) {
            if (confirmed.offer) { db.trades[tradeId] = confirmed.offer; saveDb(db); }
            return { error: `❌ ${confirmed.reason}`, offer: confirmed.offer || offer };
        }
        if (!confirmed.bothConfirmed) {
            db.trades[tradeId] = confirmed.offer;
            saveDb(db);
            return { offer: confirmed.offer, waiting: true };
        }
        const executed = lib.executeTrade(
            lib.normalizePlayerState(db.players[offer.fromId]),
            lib.normalizePlayerState(db.players[offer.toId]),
            confirmed.offer,
            {
                nowMs,
                fromAccountCreatedAtMs: fromUser?.createdTimestamp ?? null,
                toAccountCreatedAtMs: toUser?.createdTimestamp ?? null
            }
        );
        db.trades[tradeId] = executed.offer;
        if (executed.ok) {
            db.players[offer.fromId] = executed.fromState;
            db.players[offer.toId] = executed.toState;
        }
        saveDb(db);
        return executed.ok
            ? { offer: executed.offer, executed: true }
            : { error: `❌ เทรดไม่สำเร็จ: ${executed.reason}`, offer: executed.offer };
    });
}

async function doCancelTrade(lib, actor, tradeId) {
    const nowMs = Date.now();
    return withLock(() => {
        const db = loadDb();
        pruneDb(db, nowMs);
        const offer = db.trades[tradeId];
        if (!offer) return { error: 'ไม่พบรายการเทรดนี้แล้ว' };
        const cancelled = lib.cancelTradeOffer(offer, actor.id);
        if (!cancelled.ok) return { error: `❌ ${cancelled.reason}`, offer, notParty: actor.id !== offer.fromId && actor.id !== offer.toId };
        db.trades[tradeId] = cancelled.offer;
        saveDb(db);
        return { offer: cancelled.offer, cancelled: true };
    });
}

// ---------- Handle ----------
async function Handle(interaction) {
    const isCommand = interaction.isChatInputCommand() && COMMAND_NAMES.has(interaction.commandName);
    const isButton = interaction.isButton() && String(interaction.customId || '').startsWith('cc_');
    if (!isCommand && !isButton) return;
    const lib = await loadLib();
    const user = interaction.user;

    // ----- ปุ่ม -----
    if (isButton) {
        const parts = String(interaction.customId).split(':');
        const action = parts[0];

        if (action === 'cc_trade_confirm' || action === 'cc_trade_cancel') {
            const tradeId = parts[1] || '';
            const outcome = action === 'cc_trade_confirm'
                ? await doConfirmTrade(lib, interaction.client, user, tradeId)
                : await doCancelTrade(lib, user, tradeId);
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
        if (ownerId !== user.id) {
            return interaction.reply({ content: 'ปุ่มนี้เป็นของเจ้าของซองเท่านั้น ใช้คำสั่ง `/cat_pack` เปิดของตัวเองได้เลย 🐾', ...EPHEMERAL });
        }
        if (action === 'cc_open') {
            const outcome = await doOpenPack(lib, user);
            if (outcome.error) {
                const payload = outcome.state
                    ? coinsPayload(lib, user.id, outcome.state, outcome.error)
                    : { content: outcome.error, components: [] };
                return interaction.update(payload).catch(() => interaction.reply({ ...payload, ...EPHEMERAL }));
            }
            return interaction.update({
                embeds: [packEmbed(lib, user, outcome.result)],
                components: packButtons(user.id, outcome.pullId)
            }).catch(() => interaction.reply({
                embeds: [packEmbed(lib, user, outcome.result)],
                components: packButtons(user.id, outcome.pullId), ...EPHEMERAL
            }));
        }
        if (action === 'cc_coins') {
            const state = await readPlayer(lib, user.id);
            return interaction.reply({ ...coinsPayload(lib, user.id, state), ...EPHEMERAL });
        }
        if (action === 'cc_daily') {
            const result = await doClaimDaily(lib, user);
            const note = result.ok
                ? `🎁 รับเหรียญฟรีวันนี้แล้ว **+${result.granted}** เหรียญอุ้งเท้า!`
                : `❌ ${result.reason}`;
            return interaction.update(coinsPayload(lib, user.id, result.state, note))
                .catch(() => interaction.reply({ ...coinsPayload(lib, user.id, result.state, note), ...EPHEMERAL }));
        }
        if (action === 'cc_share') {
            const pullId = parts[2] || '';
            const pull = await withLock(() => loadDb().pulls[pullId] || null);
            if (!pull || pull.userId !== user.id) {
                return interaction.reply({ content: 'ไม่พบผลการเปิดซองนี้แล้ว (อาจเก่าเกินไป) เปิดซองใหม่แล้วแชร์อีกครั้งนะ', ...EPHEMERAL });
            }
            if (!interaction.channel?.send) {
                return interaction.reply({ content: 'ห้องนี้โพสต์ข้อความสาธารณะไม่ได้', ...EPHEMERAL });
            }
            const best = rarityOf(lib, pull.bestRarity);
            const embed = new EmbedBuilder()
                .setColor(best.color)
                .setTitle(`📣 <@${user.id}> เปิดซอง Meow Claw Cards ได้ ${best.emoji} ${best.label}!`)
                .setDescription(pull.cardIds.map(id => cardLine(lib, lib.CARD_BY_ID[id])).join('\n'))
                .setFooter({ text: 'เปิดซองของคุณด้วย /cat_pack · เหรียญอุ้งเท้าเป็นเหรียญในเกม แลกเงินจริงไม่ได้' })
                .setTimestamp();
            if (user.displayAvatarURL) embed.setThumbnail(user.displayAvatarURL());
            await interaction.channel.send({ content: `<@${user.id}>`, embeds: [embed] });
            return interaction.reply({ content: '📣 แชร์ผลลงห้องเรียบร้อยแล้ว!', ...EPHEMERAL });
        }
        return;
    }

    // ----- คำสั่ง -----
    const name = interaction.commandName;

    if (name === 'cat_pack') {
        const outcome = await doOpenPack(lib, user);
        if (outcome.error) {
            const payload = outcome.state
                ? coinsPayload(lib, user.id, outcome.state, outcome.error)
                : { content: outcome.error };
            return interaction.reply({ ...payload, ...EPHEMERAL });
        }
        return interaction.reply({
            embeds: [packEmbed(lib, user, outcome.result)],
            components: packButtons(user.id, outcome.pullId), ...EPHEMERAL
        });
    }

    if (name === 'cat_daily') {
        const result = await doClaimDaily(lib, user);
        const note = result.ok
            ? `🎁 รับเหรียญฟรีวันนี้แล้ว **+${result.granted}** เหรียญอุ้งเท้า!`
            : `❌ ${result.reason}`;
        return interaction.reply({ ...coinsPayload(lib, user.id, result.state, note), ...EPHEMERAL });
    }

    if (name === 'cat_coins') {
        const state = await readPlayer(lib, user.id);
        return interaction.reply({ ...coinsPayload(lib, user.id, state), ...EPHEMERAL });
    }

    if (name === 'cat_collection') {
        const target = interaction.options.getUser('สมาชิก') || user;
        const state = await readPlayer(lib, target.id);
        const summary = lib.collectionSummary(state);
        const owned = Object.entries(state.collection)
            .map(([id, n]) => ({ card: lib.CARD_BY_ID[id], n }))
            .sort((a, b) => lib.RARITIES.findIndex(r => r.id === b.card.rarity)
                - lib.RARITIES.findIndex(r => r.id === a.card.rarity));
        const ownedLines = owned.length
            ? owned.map(({ card, n }) => `${cardLine(lib, card)} (\`${card.id}\`)${n > 1 ? ` ×${n}` : ''}`).join('\n')
            : 'ยังไม่มีการ์ดเลย รับเหรียญฟรีด้วย `/cat_daily` แล้วเปิดซองแรกด้วย `/cat_pack` 🐾';
        const setLines = summary.sets.map(s =>
            `${s.complete ? '🎉' : '▫️'} ชุด${s.label} **${s.ownedCount}/${s.total}**${s.complete ? ' ครบแล้ว!' : ` (โบนัสครบชุด +${s.bonusCoins} เหรียญ)`}`).join('\n');
        const embed = new EmbedBuilder()
            .setColor(0xec4899)
            .setTitle(`🗂️ คอลเลกชันการ์ดแมวของ ${target.username}`)
            .setDescription([
                `สะสม **${summary.unique}** แบบ · รวม **${summary.total}** ใบ · คะแนนนักสะสม **${summary.score}** · ครบชุด **${summary.setsComplete}** ชุด`,
                `ซีซัน${summary.season.label}: เก็บได้ ${summary.ownedInPool}/${summary.poolTotal} แบบในพูล`,
                '',
                ownedLines.slice(0, 2500),
                '',
                '**ความคืบหน้าชุดการ์ด**',
                setLines
            ].join('\n').slice(0, 4000))
            .setFooter({ text: 'ชื่อในวงเล็บคือรหัสการ์ด ใช้กับ /cat_wishlist และ /cat_trade ได้' })
            .setTimestamp();
        if (target.displayAvatarURL) embed.setThumbnail(target.displayAvatarURL());
        return interaction.reply({ embeds: [embed], ...EPHEMERAL });
    }

    if (name === 'cat_wishlist') {
        const sub = interaction.options.getSubcommand();
        if (sub === 'list') {
            const state = await readPlayer(lib, user.id);
            const lines = state.wishlist.length
                ? state.wishlist.map(id => {
                    const c = lib.CARD_BY_ID[id];
                    return `${cardLine(lib, c)} (\`${c.id}\`)${state.collection[id] ? ' ✅ มีแล้ว' : ''}`;
                }).join('\n')
                : 'wishlist ว่างอยู่ เพิ่มการ์ดที่อยากได้ด้วย `/cat_wishlist add` 💖';
            return interaction.reply({
                embeds: [new EmbedBuilder().setColor(0xec4899)
                    .setTitle('💖 Wishlist การ์ดแมวของคุณ').setDescription(lines)],
                ...EPHEMERAL
            });
        }
        const found = lib.findCard(interaction.options.getString('การ์ด', true));
        if (!found) {
            return interaction.reply({ content: '❌ ไม่พบการ์ดนี้ ลองพิมพ์ชื่อไทยหรือรหัสการ์ดจาก `/cat_collection`', ...EPHEMERAL });
        }
        const outcome = await withLock(() => {
            const db = loadDb();
            const state = lib.normalizePlayerState(db.players[user.id]);
            const has = state.wishlist.includes(found.id);
            if ((sub === 'add' && has) || (sub === 'remove' && !has)) {
                return { error: sub === 'add' ? 'การ์ดนี้อยู่ใน wishlist แล้ว' : 'การ์ดนี้ไม่ได้อยู่ใน wishlist' };
            }
            const result = lib.toggleWishlist(state, found.id);
            if (!result.ok) return { error: `❌ ${result.reason}` };
            db.players[user.id] = result.state;
            saveDb(db);
            return { added: result.added, wishlist: result.wishlist };
        });
        if (outcome.error) return interaction.reply({ content: outcome.error, ...EPHEMERAL });
        return interaction.reply({
            content: outcome.added
                ? `💖 เพิ่ม ${cardLine(lib, found)} เข้า wishlist แล้ว (${outcome.wishlist.length}/${lib.CAT_CARDS_CONFIG.wishlistMax})`
                : `🗑️ เอา ${cardLine(lib, found)} ออกจาก wishlist แล้ว`,
            ...EPHEMERAL
        });
    }

    if (name === 'cat_trade') {
        const sub = interaction.options.getSubcommand();
        if (sub === 'list') {
            const mine = await withLock(() => {
                const db = loadDb();
                pruneDb(db, Date.now());
                saveDb(db);
                return Object.values(db.trades)
                    .filter(o => o.status === 'pending' && (o.fromId === user.id || o.toId === user.id));
            });
            const lines = mine.length
                ? mine.map(o => `\`${o.id}\` <@${o.fromId}> ⇄ <@${o.toId}>: **${lib.CARD_BY_ID[o.giveCardId].name}** ⇄ **${lib.CARD_BY_ID[o.wantCardId].name}** (ยืนยัน: ${o.confirmations.from ? '✅' : '⏳'}/${o.confirmations.to ? '✅' : '⏳'})`).join('\n')
                : 'ไม่มีรายการเทรดที่รออยู่ เสนอเทรดด้วย `/cat_trade propose` 🔄';
            return interaction.reply({
                embeds: [new EmbedBuilder().setColor(0xf59e0b)
                    .setTitle('🔄 รายการเทรดที่รออยู่ของคุณ').setDescription(lines)],
                ...EPHEMERAL
            });
        }
        if (sub === 'confirm' || sub === 'cancel') {
            const tradeId = interaction.options.getString('รหัสเทรด', true).trim();
            const outcome = sub === 'confirm'
                ? await doConfirmTrade(lib, interaction.client, user, tradeId)
                : await doCancelTrade(lib, user, tradeId);
            if (!outcome.offer) return interaction.reply({ content: outcome.error, ...EPHEMERAL });
            const statusLine = outcome.executed
                ? '🎉 เทรดสำเร็จ! การ์ดสลับมือเรียบร้อยแล้ว'
                : outcome.cancelled
                    ? '✖️ ยกเลิกรายการเทรดแล้ว'
                    : outcome.error || 'ยืนยันแล้ว รออีกฝ่ายกดยืนยัน (ปุ่มอยู่บนข้อความเสนอเทรดในห้อง)';
            return interaction.reply({
                embeds: [tradeEmbed(lib, outcome.offer, statusLine)],
                components: outcome.offer.status === 'pending' ? tradeButtons(tradeId) : [],
                ...EPHEMERAL
            });
        }
        // propose
        const target = interaction.options.getUser('สมาชิก', true);
        if (target.bot) return interaction.reply({ content: '❌ เทรดกับบอทไม่ได้', ...EPHEMERAL });
        if (target.id === user.id) return interaction.reply({ content: '❌ เทรดกับตัวเองไม่ได้', ...EPHEMERAL });
        const give = lib.findCard(interaction.options.getString('การ์ดของฉัน', true));
        const want = lib.findCard(interaction.options.getString('การ์ดที่ขอ', true));
        if (!give || !want) {
            return interaction.reply({ content: '❌ ไม่พบการ์ดที่ระบุ ลองพิมพ์ชื่อไทยหรือรหัสการ์ดจาก `/cat_collection`', ...EPHEMERAL });
        }
        const nowMs = Date.now();
        const outcome = await withLock(() => {
            const db = loadDb();
            pruneDb(db, nowMs);
            const fromState = lib.normalizePlayerState(db.players[user.id]);
            const toState = lib.normalizePlayerState(db.players[target.id]);
            if (!fromState.collection[give.id]) return { error: `❌ คุณไม่มีการ์ด **${give.name}**` };
            if (!toState.collection[want.id]) return { error: `❌ <@${target.id}> ไม่มีการ์ด **${want.name}**` };
            const created = lib.createTradeOffer({
                id: crypto.randomBytes(4).toString('hex'),
                fromId: user.id, toId: target.id,
                giveCardId: give.id, wantCardId: want.id, nowMs
            });
            if (!created.ok) return { error: `❌ ${created.reason}` };
            db.trades[created.offer.id] = created.offer;
            saveDb(db);
            return { offer: created.offer };
        });
        if (outcome.error) return interaction.reply({ content: outcome.error, ...EPHEMERAL });
        // โพสต์สาธารณะให้คู่เทรดเห็นและกดยืนยัน ทั้งสองฝ่ายต้องกดเอง
        let posted = false;
        if (interaction.channel?.send) {
            posted = await interaction.channel.send({
                content: `<@${target.id}> มีคนเสนอเทรดการ์ดแมวกับคุณ! 🐾`,
                embeds: [tradeEmbed(lib, outcome.offer)],
                components: tradeButtons(outcome.offer.id)
            }).then(() => true).catch(() => false);
        }
        return interaction.reply({
            content: posted
                ? `🔄 เสนอเทรดแล้ว รหัสเทรด \`${outcome.offer.id}\` — ทั้งคุณและ <@${target.id}> ต้องกดปุ่มยืนยันบนข้อความในห้อง การ์ดจึงจะสลับมือ`
                : `🔄 สร้างรายการเทรดแล้ว รหัสเทรด \`${outcome.offer.id}\` แต่โพสต์ลงห้องไม่ได้ ให้คู่เทรดยืนยันด้วย \`/cat_trade confirm\``,
            ...EPHEMERAL
        });
    }

    if (name === 'cat_top') {
        const ranked = await withLock(() => lib.rankCollectors(loadDb().players, 10));
        const medals = ['🥇', '🥈', '🥉'];
        const lines = ranked.length
            ? ranked.map((r, i) => `${medals[i] || `**#${i + 1}**`} <@${r.userId}> — **${r.score}** คะแนน · ${r.unique} แบบ · ${r.total} ใบ · ครบ ${r.setsComplete} ชุด`).join('\n')
            : 'ยังไม่มีนักสะสมเลย เปิดซองแรกด้วย `/cat_pack` แล้วขึ้นอันดับกัน 🐾';
        // อันดับเป็นข้อมูลสาธารณะ โพสต์ให้เห็นทั้งห้อง
        return interaction.reply({
            embeds: [new EmbedBuilder().setColor(0xf59e0b)
                .setTitle('🏆 อันดับนักสะสม Meow Claw Cards')
                .setDescription(lines)
                .setFooter({ text: 'คะแนนจากความหายากของการ์ดและชุดที่เก็บครบ · /cat_pack เปิดซองของคุณ' })
                .setTimestamp()]
        });
    }
}

module.exports = { Handle, commands };
