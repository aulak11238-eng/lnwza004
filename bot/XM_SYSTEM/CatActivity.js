// Meow Claw Cards — LiveOps ในบอท: Season / Battle Pass / Guild Raid / UGC Contest
// ตรรกะทั้งหมดอยู่ใน lib/catActivity.js (ESM, pure, deterministic ไม่มีสุ่มขาย)
// ไฟล์นี้เป็นชั้น Discord + เก็บสถานะ LiveOps ใน bot/XM_DATA/cat_activity.json (สร้างตอนใช้ครั้งแรก)
// รางวัลเหรียญอุ้งเท้า: บันทึกเป็น pending ledger เสมอ ถ้า parent ส่ง catCardStore เดียวกับ
// ระบบการ์ดเข้ามาทาง init({ catCardStore }) จะจ่ายเหรียญผ่าน store นั้นทันที (ref ตรวจย้อนได้)
// การ์ด/ฉายา/ตรารางวัลยังเป็น pending ให้ชั้นรวมระบบเป็นคนมอบ (store เดิมไม่มี API มอบการ์ด)
// เหรียญอุ้งเท้าแยกจากเงินจริง ถอนไม่ได้ ไม่มีคำสั่งโอนเหรียญระหว่างผู้เล่นในไฟล์นี้
const fs = require('fs');
const path = require('path');
const {
    SlashCommandBuilder, EmbedBuilder, MessageFlags, PermissionFlagsBits
} = require('discord.js');

const STATE_PATH = path.join(__dirname, '../XM_DATA', 'cat_activity.json');
const EPHEMERAL = { flags: MessageFlags.Ephemeral };

let libPromise = null;
const loadLib = () => {
    if (!libPromise) libPromise = import('../../lib/catActivity.js');
    return libPromise;
};

// store การ์ดตัวเดียวกับ CatCards.js (parent เป็นคนส่งเข้ามาตอนต่อสาย เพื่อกันจ่ายซ้ำหลาย store)
let catCardStore = null;
function init({ catCardStore: store } = {}) {
    if (store) catCardStore = store;
}

// ---------- สถานะ LiveOps (JSON ไฟล์เดียว เขียนแบบ atomic) ----------
let stateCache = null;
function loadState() {
    if (stateCache) return stateCache;
    try {
        stateCache = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    } catch {
        stateCache = {};
    }
    stateCache.passes ||= {};            // userId -> passState (lib)
    stateCache.claimedSeasonEnds ||= {}; // userId -> [seasonId]
    stateCache.raids ||= {};             // guildId -> raid (lib)
    stateCache.contests ||= {};          // guildId -> contest (lib)
    stateCache.pendingRewards ||= [];    // ledger รางวัลรอ/จ่ายแล้ว
    stateCache.cosmetics ||= {};         // userId -> [cosmeticId]
    return stateCache;
}
function saveState() {
    fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
    const tmp = `${STATE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(stateCache, null, 2));
    fs.renameSync(tmp, STATE_PATH);
}

// บันทึกรางวัลลง ledger ก่อนจ่ายเสมอ (กันจ่ายซ้ำถ้าโปรเซสตายกลางทาง)
function recordRewards(rewards) {
    const state = loadState();
    const recorded = [];
    for (const r of rewards) {
        if (state.pendingRewards.some(p => p.id === r.id)) continue; // idempotent ด้วย id คงที่
        const row = { paid: false, at: new Date().toISOString(), ...r };
        state.pendingRewards.push(row);
        recorded.push(row);
    }
    saveState();
    // จ่ายเหรียญผ่าน store การ์ดถ้าต่อสายไว้แล้ว การ์ด/ฉายายังคง pending
    if (catCardStore) {
        for (const row of recorded) {
            if (row.coins > 0) {
                const res = catCardStore.addCoins(row.userId, row.coins, { reason: row.kind, ref: row.id });
                if (res?.ok) row.paid = true;
            }
        }
        saveState();
    }
    return recorded;
}

function passStateFor(lib, userId) {
    const state = loadState();
    const season = lib.getCurrentSeason();
    const normalized = lib.normalizePassState(state.passes[userId], season.id);
    state.passes[userId] = normalized;
    return normalized;
}

function grantQuest(lib, userId, questId) {
    const state = loadState();
    const result = lib.grantQuestXp(passStateFor(lib, userId), questId);
    if (result.ok) {
        state.passes[userId] = result.state;
        saveState();
    }
    return result;
}

// ---------- hook ให้ระบบอื่นเรียก (ร้านเปิดพรีเมียม / เปิดซอง / รับรายวัน) ----------
async function unlockPremiumForUser(userId, entitlementId) {
    const lib = await loadLib();
    const state = loadState();
    const result = lib.unlockPremium(passStateFor(lib, userId), { entitlementId });
    if (result.ok) {
        state.passes[userId] = result.state;
        saveState();
    }
    return result;
}
async function grantQuestXpForUser(userId, questId) {
    const lib = await loadLib();
    return grantQuest(lib, userId, questId);
}

// ---------- คำสั่ง ----------
const commands = [
    new SlashCommandBuilder().setName('cat_season')
        .setDescription('🍂 ดูซีซันการ์ดแมวปัจจุบันและรางวัลจบซีซัน (รู้ผลล่วงหน้า ไม่สุ่ม)')
        .addSubcommand(s => s.setName('view').setDescription('ดูซีซันปัจจุบัน'))
        .addSubcommand(s => s.setName('claim_end').setDescription('เคลมรางวัลจบซีซันก่อนหน้า')),
    new SlashCommandBuilder().setName('cat_pass')
        .setDescription('🎟️ Battle Pass การ์ดแมว รางวัลระบุชัดทุกขั้น ไม่ขายสุ่ม')
        .addSubcommand(s => s.setName('view').setDescription('ดูเลเวล XP และรางวัลที่รอเคลม'))
        .addSubcommand(s => s.setName('claim').setDescription('เคลมรางวัล pass ทุกขั้นที่ถึงเลเวลแล้ว'))
        .addSubcommand(s => s.setName('checkin').setDescription('เช็กอินเควสประจำวัน รับ XP pass')),
    new SlashCommandBuilder().setName('cat_raid')
        .setDescription('⚔️ Guild Raid ตีบอสประจำเซิร์ฟเวอร์แบบ async คนละเวลาได้')
        .addSubcommand(s => s.setName('status').setDescription('ดู HP บอสและอันดับผู้ร่วมตี'))
        .addSubcommand(s => s.setName('attack').setDescription('ตีบอสหนึ่งครั้ง (คูลดาวน์ 4 ชม. สูงสุด 3 ครั้ง/วัน)'))
        .addSubcommand(s => s.setName('start').setDescription('[แอดมิน] เปิด raid บอสตัวใหม่ของเซิร์ฟเวอร์')
            .addStringOption(o => o.setName('บอส').setDescription('เลือกบอส').setRequired(true)
                .addChoices(
                    { name: '🐀 ราชาหนูท่อตลาดเช้า (HP 5000)', value: 'market_rat_king' },
                    { name: '🐦‍⬛ อีกายักษ์บนหลังคา (HP 8000)', value: 'rooftop_crow' },
                    { name: '🐟 ปลาดุกยักษ์ในคลอง (HP 12000)', value: 'canal_catfish' }
                )))
        .addSubcommand(s => s.setName('finalize').setDescription('[แอดมิน] ปิด raid และแจกรางวัลตามส่วนร่วม')),
    new SlashCommandBuilder().setName('cat_ugc')
        .setDescription('🎨 ประกวดการ์ดแมวต้นฉบับของผู้เล่น (แอดมินอนุมัติก่อนเผยแพร่)')
        .addSubcommand(s => s.setName('submit').setDescription('ส่งการ์ดต้นฉบับเข้าประกวด')
            .addStringOption(o => o.setName('ชื่อการ์ด').setDescription('ชื่อการ์ดต้นฉบับของคุณ').setRequired(true))
            .addAttachmentOption(o => o.setName('ภาพผลงาน').setDescription('ไฟล์ภาพผลงานต้นฉบับ').setRequired(true))
            .addBooleanOption(o => o.setName('ยืนยันต้นฉบับ').setDescription('ยืนยันว่าเป็นผลงานต้นฉบับ ไม่ลอก IP/K-pop ใคร').setRequired(true))
            .addStringOption(o => o.setName('คำอธิบาย').setDescription('เล่าแรงบันดาลใจสั้น ๆ').setRequired(false)))
        .addSubcommand(s => s.setName('list').setDescription('ดูผลงานที่ผ่านการอนุมัติและคะแนนโหวต'))
        .addSubcommand(s => s.setName('vote').setDescription('โหวตผลงานที่ชอบ (โหวตตัวเอง/ซ้ำไม่ได้)')
            .addStringOption(o => o.setName('รหัสผลงาน').setDescription('รหัสผลงานจาก /cat_ugc list').setRequired(true)))
        .addSubcommand(s => s.setName('start').setDescription('[แอดมิน] เปิดประกวดรอบใหม่ (ส่ง 7 วัน โหวตต่อ 7 วัน)')
            .addStringOption(o => o.setName('หัวข้อ').setDescription('หัวข้อประกวด เช่น แมวต้นฉบับในตลาดเช้า').setRequired(true)))
        .addSubcommand(s => s.setName('pending').setDescription('[แอดมิน] ดูผลงานรอตรวจพร้อม flag เบื้องต้น'))
        .addSubcommand(s => s.setName('review').setDescription('[แอดมิน] อนุมัติ/ปฏิเสธผลงาน')
            .addStringOption(o => o.setName('รหัสผลงาน').setDescription('รหัสผลงาน').setRequired(true))
            .addBooleanOption(o => o.setName('อนุมัติ').setDescription('true = อนุมัติเผยแพร่, false = ปฏิเสธ').setRequired(true)))
        .addSubcommand(s => s.setName('finalize').setDescription('[แอดมิน] ปิดประกวดและแจกรางวัลอันดับ 1–3'))
];
const COMMAND_NAMES = new Set(commands.map(c => c.name));

const isAdmin = interaction =>
    Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
const reply = (interaction, content) => interaction.reply({ content, ...EPHEMERAL });
const accountCreatedAtMs = interaction => interaction.user?.createdTimestamp || null;

async function handleSeason(lib, interaction) {
    const sub = interaction.options.getSubcommand();
    const season = lib.getCurrentSeason();
    if (sub === 'claim_end') {
        const state = loadState();
        const prev = lib.getSeasonByIndex(Math.max(0, season.index - 1));
        const pass = state.passes[interaction.user.id];
        const level = pass && pass.seasonId === prev.id ? lib.passLevelFromXp(pass.xp) : 1;
        const result = lib.claimSeasonEndReward({
            seasonId: prev.id, passLevel: level,
            claimedSeasonIds: state.claimedSeasonEnds[interaction.user.id] || []
        });
        if (!result.ok) return reply(interaction, `🍂 ${result.reason}`);
        state.claimedSeasonEnds[interaction.user.id] = result.claimedSeasonIds;
        saveState();
        recordRewards([{
            id: `season_end:${prev.id}:${interaction.user.id}`,
            userId: interaction.user.id, kind: 'season_end',
            coins: result.reward.coins, title: result.reward.title, badge: result.reward.badge
        }]);
        return reply(interaction,
            `🎉 เคลมรางวัลจบซีซัน ${prev.id} แล้ว: 🪙 ${result.reward.coins} เหรียญอุ้งเท้า`
            + (result.reward.title ? ` + ฉายา「${result.reward.title}」` : ''));
    }
    const embed = new EmbedBuilder()
        .setColor(0xec4899)
        .setTitle(`🍂 ซีซัน ${season.id} — ${season.themeLabel}`)
        .setDescription(`${season.themeDesc}\nสัปดาห์ที่ ${season.weekOfSeason}/${season.lengthWeeks} · จบ <t:${Math.floor(season.endsAtMs / 1000)}:R>`)
        .addFields({
            name: '🏆 รางวัลจบซีซัน (ตามเลเวล pass รู้ผลล่วงหน้า)',
            value: lib.SEASON_END_REWARDS.map(r =>
                `เลเวล ${r.minPassLevel}+ → 🪙 ${r.coins}${r.title ? ` + ฉายา「${r.title}」` : ''}`).join('\n')
        })
        .setFooter({ text: 'ซีซันยาว 7 สัปดาห์ · ไม่ขายสุ่ม · เหรียญอุ้งเท้าถอนเงินจริงไม่ได้' });
    return interaction.reply({ embeds: [embed], ...EPHEMERAL });
}

async function handlePass(lib, interaction) {
    const sub = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    if (sub === 'checkin') {
        const result = grantQuest(lib, userId, 'checkin');
        if (!result.ok) return reply(interaction, `🎟️ ${result.reason}`);
        return reply(interaction,
            `✅ เช็กอินแล้ว +${result.xpGained} XP · เลเวล pass ${result.levelAfter}`
            + (result.leveledUp ? ' 🎉 เลเวลอัป! ใช้ /cat_pass claim รับรางวัล' : ''));
    }
    if (sub === 'claim') {
        const state = loadState();
        const result = lib.claimPassRewards(passStateFor(lib, userId));
        state.passes[userId] = result.state;
        saveState();
        if (!result.granted.length) {
            return reply(interaction, `🎟️ ยังไม่มีรางวัลรอเคลม (เลเวล ${result.level}) ทำเควสเก็บ XP ต่อได้เลย`);
        }
        const seasonId = result.state.seasonId;
        recordRewards(result.granted.map(g => ({
            id: `pass:${seasonId}:${g.track}:${g.level}:${userId}`,
            userId, kind: 'pass_reward',
            coins: g.reward.coins || 0, cardId: g.reward.cardId || null,
            title: g.reward.title || null, badge: g.reward.badge || null
        })));
        const lines = result.granted.map(g =>
            `${g.track === 'premium' ? '✨ พรีเมียม' : '🐾 ฟรี'} เลเวล ${g.level}: ${lib.describeReward(g.reward)}`);
        return reply(interaction, `🎉 เคลมรางวัล pass แล้ว:\n${lines.join('\n')}`);
    }
    const summary = lib.passSummary(passStateFor(lib, userId));
    const nextRows = lib.PASS_REWARDS
        .filter(r => r.level > summary.level && r.level <= summary.level + 3)
        .map(r => `เลเวล ${r.level} (${r.xpRequired} XP): ฟรี ${lib.describeReward(r.free)} · พรีเมียม ${lib.describeReward(r.premium)}`);
    const embed = new EmbedBuilder()
        .setColor(0x38bdf8)
        .setTitle(`🎟️ Battle Pass ซีซัน ${summary.seasonId}${summary.premium ? ' ✨ พรีเมียม' : ''}`)
        .setDescription(
            `เลเวล **${summary.level}/${summary.maxLevel}** · XP ${summary.xp}`
            + (summary.xpToNextLevel ? ` · อีก ${summary.xpToNextLevel} XP ถึงเลเวลถัดไป` : ' · เลเวลสูงสุดแล้ว')
            + `\nรางวัลรอเคลม: ฟรี ${summary.unclaimedFree} ขั้น`
            + (summary.premium ? ` · พรีเมียม ${summary.unclaimedPremium} ขั้น` : ' · พรีเมียมยังไม่เปิด (ซื้อผ่านร้าน เนื้อหารางวัลรู้ครบก่อนซื้อ)'))
        .addFields({ name: 'ขั้นถัดไป', value: nextRows.join('\n') || 'ครบทุกขั้นแล้ว 🏆' })
        .setFooter({ text: 'รางวัลทุกขั้นระบุชัดล่วงหน้า ไม่มีการสุ่มขาย · XP จากเควสเท่านั้น' });
    return interaction.reply({ embeds: [embed], ...EPHEMERAL });
}

async function handleRaid(lib, interaction) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    if (!guildId) return reply(interaction, '⚔️ Guild Raid ใช้ในเซิร์ฟเวอร์เท่านั้น');
    const state = loadState();
    const raid = state.raids[guildId];

    if (sub === 'start') {
        if (!isAdmin(interaction)) return reply(interaction, '⚔️ เฉพาะแอดมิน (Manage Server) เปิด raid ได้');
        const check = lib.canStartRaid(raid ? [raid] : [], guildId);
        if (!check.ok) return reply(interaction, `⚔️ ${check.reason}`);
        const season = lib.getCurrentSeason();
        const created = lib.createRaid({
            id: `raid:${guildId}:${Date.now()}`,
            guildId, seasonId: season.id,
            bossId: interaction.options.getString('บอส', true)
        });
        if (!created.ok) return reply(interaction, `⚔️ ${created.reason}`);
        state.raids[guildId] = created.raid;
        saveState();
        return reply(interaction,
            `⚔️ เปิด raid แล้ว: **${created.raid.bossLabel}** HP ${created.raid.maxHp} · ปิด <t:${Math.floor(Date.parse(created.raid.endsAt) / 1000)}:R>\nสมาชิกใช้ /cat_raid attack ตีคนละเวลาได้เลย`);
    }
    if (!raid) return reply(interaction, '⚔️ เซิร์ฟเวอร์นี้ยังไม่มี raid แอดมินเปิดด้วย /cat_raid start');

    if (sub === 'status') {
        const s = lib.raidSummary(raid);
        const top = s.topContributors.map((c, i) => `${i + 1}. <@${c.userId}> ดาเมจ ${c.damage} (${c.hits} ครั้ง)`).join('\n');
        const embed = new EmbedBuilder()
            .setColor(0xf59e0b)
            .setTitle(`⚔️ ${s.bossLabel} — ${s.status}`)
            .setDescription(`HP **${s.hp}/${s.maxHp}** (${Math.round(s.hpRatio * 100)}%) · ผู้ร่วมตี ${s.participantCount} คน · ปิด <t:${Math.floor(Date.parse(s.endsAt) / 1000)}:R>`)
            .addFields({ name: 'อันดับผู้ร่วมตี', value: top || 'ยังไม่มีใครตี เปิดก่อนเลย!' })
            .setFooter({ text: 'ตีได้ทุก 4 ชม. สูงสุด 3 ครั้ง/วัน · รางวัลแบ่งตามส่วนร่วม' });
        return interaction.reply({ embeds: [embed], ...EPHEMERAL });
    }
    if (sub === 'attack') {
        const collection = catCardStore?.getPlayer(interaction.user.id)?.collection || {};
        const result = lib.attackRaid(raid, {
            userId: interaction.user.id,
            accountCreatedAtMs: accountCreatedAtMs(interaction),
            collection
        });
        state.raids[guildId] = result.raid;
        saveState();
        if (!result.ok) return reply(interaction, `⚔️ ${result.reason}`);
        const quest = grantQuest(lib, interaction.user.id, 'raid_hit');
        return reply(interaction,
            `💥 ตี **${result.raid.bossLabel}** ดาเมจ ${result.damage} · HP เหลือ ${result.hpRemaining}/${result.raid.maxHp}`
            + (quest.ok ? ` · +${quest.xpGained} XP pass` : '')
            + (result.defeated ? '\n🏆 บอสพ่ายแล้ว! แอดมินใช้ /cat_raid finalize แจกรางวัลตามส่วนร่วม' : ''));
    }
    if (sub === 'finalize') {
        if (!isAdmin(interaction)) return reply(interaction, '⚔️ เฉพาะแอดมินปิด raid ได้');
        const result = lib.finalizeRaid(raid);
        if (!result.ok) return reply(interaction, `⚔️ ${result.reason}`);
        state.raids[guildId] = result.raid;
        saveState();
        recordRewards(result.rewards.map(r => ({
            id: `raid:${result.raid.id}:${r.userId}`,
            userId: r.userId, kind: 'raid_reward', coins: r.coins
        })));
        const lines = result.rewards.map(r => `<@${r.userId}> ดาเมจ ${r.damage} → 🪙 ${r.coins}`);
        return reply(interaction,
            `🏁 ปิด raid (${result.status}) กองรางวัล ${result.poolCoins} เหรียญอุ้งเท้า:\n${lines.join('\n') || 'ไม่มีผู้ร่วมตี'}`);
    }
    return reply(interaction, '⚔️ คำสั่งย่อยไม่ถูกต้อง');
}

async function handleUgc(lib, interaction) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    if (!guildId) return reply(interaction, '🎨 ประกวด UGC ใช้ในเซิร์ฟเวอร์เท่านั้น');
    const state = loadState();
    let contest = state.contests[guildId];

    if (sub === 'start') {
        if (!isAdmin(interaction)) return reply(interaction, '🎨 เฉพาะแอดมินเปิดประกวดได้');
        if (contest && lib.contestPhase(contest) !== 'closed') {
            return reply(interaction, '🎨 มีประกวดรอบปัจจุบันยังไม่ปิด ปิดรอบเดิมก่อน');
        }
        const now = Date.now();
        const created = lib.createContest({
            id: `ugc:${guildId}:${now}`,
            seasonId: lib.getCurrentSeason(now).id,
            theme: interaction.options.getString('หัวข้อ', true),
            submitEndsAtMs: now + 7 * 86400000,
            voteEndsAtMs: now + 14 * 86400000,
            nowMs: now
        });
        if (!created.ok) return reply(interaction, `🎨 ${created.reason}`);
        state.contests[guildId] = created.contest;
        saveState();
        return reply(interaction,
            `🎨 เปิดประกวด「${created.contest.theme}」ส่งผลงาน 7 วัน โหวตต่อ 7 วัน\nผลงานต้นฉบับเท่านั้น ห้าม K-pop/IP ไม่มีสิทธิ์ แอดมินอนุมัติก่อนเผยแพร่`);
    }
    if (!contest) return reply(interaction, '🎨 เซิร์ฟเวอร์นี้ยังไม่มีประกวด แอดมินเปิดด้วย /cat_ugc start');

    if (sub === 'submit') {
        const attachment = interaction.options.getAttachment('ภาพผลงาน', true);
        const result = lib.submitUgcEntry(contest, {
            entryId: `e${contest.entries.length + 1}`,
            userId: interaction.user.id,
            title: interaction.options.getString('ชื่อการ์ด', true),
            description: interaction.options.getString('คำอธิบาย') || '',
            artRef: attachment.id,
            declaredOriginal: interaction.options.getBoolean('ยืนยันต้นฉบับ', true),
            accountCreatedAtMs: accountCreatedAtMs(interaction)
        });
        if (!result.ok) return reply(interaction, `🎨 ${result.reason}`);
        state.contests[guildId] = result.contest;
        saveState();
        grantQuest(lib, interaction.user.id, 'ugc_submit');
        return reply(interaction,
            `✅ ส่งผลงาน「${result.entry.title}」รหัส **${result.entry.id}** แล้ว รอแอดมินตรวจก่อนเผยแพร่`
            + (result.needsReview ? '\n⚠️ ระบบตรวจเบื้องต้นพบคำต้องสงสัย แอดมินจะตรวจต้นฉบับเป็นพิเศษ' : ''));
    }
    if (sub === 'list') {
        const phase = lib.contestPhase(contest);
        const ranking = lib.tallyContest(contest);
        const lines = ranking.map(r => `${r.rank}. **${r.title}** (รหัส ${r.entryId}) โดย <@${r.userId}> · ${r.votes} โหวต`);
        return reply(interaction,
            `🎨 ประกวด「${contest.theme}」ช่วง: ${phase}\n${lines.join('\n') || 'ยังไม่มีผลงานที่ผ่านการอนุมัติ'}`);
    }
    if (sub === 'vote') {
        const result = lib.voteUgcEntry(contest, {
            entryId: interaction.options.getString('รหัสผลงาน', true),
            voterId: interaction.user.id,
            accountCreatedAtMs: accountCreatedAtMs(interaction)
        });
        if (!result.ok) return reply(interaction, `🎨 ${result.reason}`);
        state.contests[guildId] = result.contest;
        saveState();
        const quest = grantQuest(lib, interaction.user.id, 'ugc_vote');
        return reply(interaction, `🗳️ โหวตแล้ว ผลงานนี้มี ${result.voteCount} โหวต` + (quest.ok ? ` · +${quest.xpGained} XP pass` : ''));
    }
    if (sub === 'pending') {
        if (!isAdmin(interaction)) return reply(interaction, '🎨 เฉพาะแอดมินดูผลงานรอตรวจได้');
        const pending = contest.entries.filter(e => e.status === 'pending');
        const lines = pending.map(e =>
            `**${e.id}**「${e.title}」โดย <@${e.userId}>`
            + (e.flags.length ? `\n  ⚠️ ${e.flags.map(f => f.label).join('; ')}` : '\n  ✅ ไม่พบคำต้องสงสัยเบื้องต้น'));
        return reply(interaction, `🎨 ผลงานรอตรวจ ${pending.length} ชิ้น:\n${lines.join('\n') || 'ไม่มี'}`);
    }
    if (sub === 'review') {
        if (!isAdmin(interaction)) return reply(interaction, '🎨 เฉพาะแอดมินตรวจผลงานได้');
        const result = lib.reviewUgcEntry(contest, {
            entryId: interaction.options.getString('รหัสผลงาน', true),
            adminId: interaction.user.id,
            approve: interaction.options.getBoolean('อนุมัติ', true)
        });
        if (!result.ok) return reply(interaction, `🎨 ${result.reason}`);
        state.contests[guildId] = result.contest;
        saveState();
        return reply(interaction, `🎨 ผลงาน ${result.entry.id}「${result.entry.title}」→ ${result.entry.status}`);
    }
    if (sub === 'finalize') {
        if (!isAdmin(interaction)) return reply(interaction, '🎨 เฉพาะแอดมินปิดประกวดได้');
        const result = lib.finalizeContest(contest);
        if (!result.ok) return reply(interaction, `🎨 ${result.reason}`);
        state.contests[guildId] = result.contest;
        saveState();
        recordRewards(result.rewards.map(r => ({
            id: `ugc:${result.contest.id}:${r.rank}:${r.userId}`,
            userId: r.userId, kind: 'ugc_reward', coins: r.coins, title: r.title
        })));
        const lines = result.ranking.map(r => `${r.rank}. **${r.title}** โดย <@${r.userId}> · ${r.votes} โหวต`);
        return reply(interaction, `🏁 ผลประกวด「${contest.theme}」:\n${lines.join('\n') || 'ไม่มีผลงานที่ผ่านการอนุมัติ'}`);
    }
    return reply(interaction, '🎨 คำสั่งย่อยไม่ถูกต้อง');
}

async function Handle(interaction) {
    if (!interaction.isChatInputCommand() || !COMMAND_NAMES.has(interaction.commandName)) return;
    try {
        const lib = await loadLib();
        if (interaction.commandName === 'cat_season') return await handleSeason(lib, interaction);
        if (interaction.commandName === 'cat_pass') return await handlePass(lib, interaction);
        if (interaction.commandName === 'cat_raid') return await handleRaid(lib, interaction);
        if (interaction.commandName === 'cat_ugc') return await handleUgc(lib, interaction);
    } catch (err) {
        console.error(`[CatActivity] ❌ ระบบ LiveOps ทำงานผิดพลาด (${interaction.commandName}): ${err.message}`);
        const payload = { content: '🐾 ระบบซีซัน/pass/raid/ประกวดปิดชั่วคราว ระบบอื่นของบอทยังใช้ได้ปกติ แจ้งแอดมินให้ตรวจ log นะ', ...EPHEMERAL };
        try {
            if (interaction.replied || interaction.deferred) return await interaction.followUp(payload);
            return await interaction.reply(payload);
        } catch {
            return undefined;
        }
    }
}

module.exports = { Handle, commands, init, unlockPremiumForUser, grantQuestXpForUser };
