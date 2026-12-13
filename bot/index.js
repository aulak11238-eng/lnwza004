const fs = require('fs');
const path = require('path');
const {
    Client,
    GatewayIntentBits,
    SlashCommandBuilder,
    ChannelType,
    PermissionFlagsBits,
    MessageFlags,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');
const config = require('./config.json');
const Shop = require('./XM_SYSTEM/Shop');
const Stock = require('./XM_SYSTEM/Stock');
const Wallet = require('./XM_SYSTEM/Wallet');
const Admin = require('./XM_SYSTEM/Admin');
const { HomePanel, resolveImageUrl } = require('./XM_EM/XM_HoMe');
const { GetApiBalance } = require('./XM_API/XM_Balance');
const { askDeepSeek } = require('./XM_API/AI_Client');

const BLUEPRINT_PATH = path.join(__dirname, 'XM_DATA', 'blueprint.json');
const GUILD_SETTINGS_PATH = path.join(__dirname, 'XM_DATA', 'guild_settings.json');

function loadStudioBlueprint() {
    try {
        if (fs.existsSync(BLUEPRINT_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8'));
            if (Array.isArray(parsed?.cats) && Array.isArray(parsed?.roles)) return parsed;
        }
    } catch {}
    return null;
}

function loadGuildSettings(guildId) {
    try {
        if (fs.existsSync(GUILD_SETTINGS_PATH)) {
            const all = JSON.parse(fs.readFileSync(GUILD_SETTINGS_PATH, 'utf8'));
            if (all && all[guildId]) return all[guildId];
        }
    } catch {}
    return {};
}

async function autoBuildFromBlueprint(guild, bp, onProgress = () => {}) {
    const roleMap = new Map();
    const totalRoles = (bp.roles || []).length;
    const totalCats = (bp.cats || []).length;
    const totalSteps = totalRoles + totalCats + 1;
    let step = 0;

    let createdRoles = 0;
    let createdCats = 0;
    let createdChannels = 0;

    for (const r of (bp.roles || [])) {
        step++;
        const perms = r.perm === 'admin'
            ? [PermissionFlagsBits.Administrator]
            : r.perm === 'staff'
                ? [PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ModerateMembers]
                : [];
        const colorNum = /^#[0-9a-fA-F]{6}$/.test(String(r.color || '')) ? parseInt(r.color.slice(1), 16) : 0xe12d84;
        const existing = guild.roles.cache.find(x => x.name === r.name);
        const created = existing || await guild.roles.create({
            name: r.name,
            color: colorNum,
            permissions: perms,
            hoist: r.perm !== 'member'
        });
        if (!existing) createdRoles++;
        roleMap.set(r.name, created);
        onProgress(step, totalSteps, `ยศ: ${r.name} ${existing ? '(มีอยู่แล้ว)' : '(สร้างใหม่)'}`);
    }

    const memberRole = guild.roles.cache.find(x => x.name.toLowerCase().includes('member')) || [...roleMap.values()].find(Boolean);
    const staffRole = [...roleMap.values()].find(x => x.permissions.has(PermissionFlagsBits.ManageMessages));

    for (const cat of (bp.cats || [])) {
        step++;
        const parent = await guild.channels.create({ name: cat.name, type: ChannelType.GuildCategory });
        createdCats++;
        onProgress(step, totalSteps, `หมวดหมู่: ${cat.name}`);
        for (const ch of (cat.chs || [])) {
            const ov = [];
            if (ch.access === 'member' && memberRole) {
                ov.push({ id: guild.id, deny: [PermissionFlagsBits.ViewChannel] }, { id: memberRole.id, allow: [PermissionFlagsBits.ViewChannel] });
            }
            if (ch.access === 'staff') {
                ov.push({ id: guild.id, deny: [PermissionFlagsBits.ViewChannel] });
                if (staffRole) ov.push({ id: staffRole.id, allow: [PermissionFlagsBits.ViewChannel] });
            }
            const createdCh = await guild.channels.create({
                name: ch.name,
                type: ch.type === 'voice' ? ChannelType.GuildVoice : ChannelType.GuildText,
                parent: parent.id,
                permissionOverwrites: ov
            });
            createdChannels++;
            if (ch.type !== 'voice' && ch.tag === 'verify') {
                await createdCh.send({
                    embeds: [new EmbedBuilder()
                        .setColor(bp.themeColor || '#e12d84')
                        .setTitle('🛡️ ยืนยันตัวตนเข้าเซิร์ฟเวอร์')
                        .setDescription('กดปุ่มด้านล่างเพื่อรับยศสมาชิกและเข้าใช้งานห้องต่างๆ ของเซิร์ฟเวอร์')],
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('meovv_verify').setLabel('✅ ยืนยันตัวตน').setStyle(ButtonStyle.Success)
                    )]
                }).catch(() => null);
            }
            if (ch.type !== 'voice' && ch.tag === 'ticket') {
                await createdCh.send({
                    embeds: [new EmbedBuilder()
                        .setColor(bp.themeColor || '#e12d84')
                        .setTitle('🎫 เปิด Ticket ติดต่อทีมงาน / แจ้งโอนเงิน')
                        .setDescription('กดปุ่มด้านล่างเพื่อสร้างห้องแชทส่วนตัวคุยกับแอดมินได้เลยครับ')],
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('meovv_ticket_open:ติดต่อสอบถาม').setLabel('🎫 เปิด Ticket').setStyle(ButtonStyle.Primary)
                    )]
                }).catch(() => null);
            }
        }
    }

    onProgress(totalSteps, totalSteps, `สร้างสำเร็จ (${createdCats} หมวด, ${createdChannels} ห้อง, ${createdRoles} ยศใหม่)`);
    return { createdCats, createdChannels, createdRoles };
}

function buildWelcomePayload(memberOrUser, guild, settings) {
    const template = String(settings.welcomeMessage || 'สวัสดี {user} ยินดีต้อนรับสู่ {server} (สมาชิกคนที่ #{memberCount})');
    const desc = template
        .replace(/\{user\}/gi, `<@${memberOrUser.id}>`)
        .replace(/\{username\}/gi, memberOrUser.username || 'สมาชิกใหม่')
        .replace(/\{server\}/gi, guild.name || 'Discord Server')
        .replace(/\{memberCount\}/gi, String(guild.memberCount || 1));

    const eb = new EmbedBuilder()
        .setColor(/^#[0-9a-fA-F]{6}$/.test(String(settings.welcomeColor || '')) ? settings.welcomeColor : (config.Color || '#e12d84'))
        .setTitle(String(settings.welcomeTitle || 'ยินดีต้อนรับสู่เซิร์ฟเวอร์!').slice(0, 200))
        .setDescription(desc.slice(0, 3800))
        .setTimestamp();

    const avatar = typeof memberOrUser.displayAvatarURL === 'function'
        ? memberOrUser.displayAvatarURL({ size: 256 })
        : null;
    if (avatar) eb.setThumbnail(avatar);
    const img = resolveImageUrl(settings.welcomeImage || config.HomeImage);
    if (img) eb.setImage(img);
    return { embeds: [eb] };
}

const token = (process.env.DISCORD_BOT_TOKEN || '').trim() || (config.TokenBot && !String(config.TokenBot).includes('ใส่โทเคน') ? String(config.TokenBot).trim() : '');
if (!token) {
    console.error('ไม่พบ DISCORD_BOT_TOKEN — กรุณาตั้งค่าใน Secrets / .env ก่อนเริ่มบอท');
    process.exit(1);
}

const commands = [
    new SlashCommandBuilder().setName('meovv').setDescription('เปิดเว็บ meovv Discord Studio, หน้าร้าน /store และเชิญบอท'),
    new SlashCommandBuilder().setName('gifts').setDescription('ส่งหน้าร้านกรอบโปรไฟล์ DeCoS ไปที่ห้อง')
        .addChannelOption(o => o.setName('ห้อง').setDescription('ห้องปลายทาง').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true)),
    new SlashCommandBuilder().setName('stock').setDescription('เปิดร้านค้าสต็อกดิจิทัล & ยศ VIP ในแชทนี้'),
    new SlashCommandBuilder().setName('ticket').setDescription('ส่งแผงปุ่มเปิด Ticket ติดต่อทีมงานไปยังห้องนี้ (แอดมิน)')
        .addStringOption(o => o.setName('หัวข้อ').setDescription('หัวข้อเริ่มต้นของ Ticket เช่น แจ้งโอน / สอบถาม').setRequired(false)),
    new SlashCommandBuilder().setName('ai').setDescription('ถามผู้ช่วยร้านค้าเรื่องสินค้าและจัดเซิร์ฟ Discord')
        .addStringOption(o => o.setName('คำถาม').setDescription('พิมพ์คำถามหรือแนวทางที่ต้องการ').setRequired(true)),
    new SlashCommandBuilder().setName('add_point').setDescription('จัดการเงินลูกค้า (แอดมิน)'),
    new SlashCommandBuilder().setName('check').setDescription('ตรวจสอบ (แอดมิน)')
        .addSubcommandGroup(g => g.setName('money').setDescription('เงิน')
            .addSubcommand(s => s.setName('api').setDescription('เช็คเงิน API คงเหลือ')))
].map(c => c.setDMPermission(false).toJSON());

function buildClient(withMembersIntent = true) {
    const intents = withMembersIntent
        ? [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers]
        : [GatewayIntentBits.Guilds];

    const client = new Client({ intents });

    function emitGuildsUpdate() {
        if (typeof process.send !== 'function' || !client.isReady()) return;
        process.send({
            type: 'guilds_update',
            guilds: [...client.guilds.cache.values()].map(g => ({ id: g.id, name: g.name }))
        });
    }

    client.once('ready', async () => {
        await client.application.commands.set(commands).catch(err => console.error('Register commands', err.message));
        console.log(`✅ ${client.user.tag} พร้อมใช้งาน${withMembersIntent ? ' (GuildMembers ON)' : ' (Standard Intents)'}`);
        if (typeof process.send === 'function') {
            process.send({
                type: 'ready',
                tag: client.user.tag,
                id: client.user.id,
                membersIntent: withMembersIntent,
                guilds: [...client.guilds.cache.values()].map(g => ({ id: g.id, name: g.name }))
            });
        }
        Shop.Reconcile(client);
        setInterval(() => Shop.Reconcile(client), 60000);
    });

    client.on('guildCreate', () => emitGuildsUpdate());
    client.on('guildDelete', () => emitGuildsUpdate());

    client.on('guildMemberAdd', async member => {
        try {
            const settings = loadGuildSettings(member.guild.id);
            if (settings.autoRoleId) {
                const role = member.guild.roles.cache.get(settings.autoRoleId) || await member.guild.roles.fetch(settings.autoRoleId).catch(() => null);
                if (role) await member.roles.add(role, 'meovv Auto Role').catch(() => null);
            }
            if (settings.welcomeEnabled && settings.welcomeChannelId) {
                const ch = await member.guild.channels.fetch(settings.welcomeChannelId).catch(() => null);
                if (ch && ch.isTextBased()) {
                    await ch.send(buildWelcomePayload(member.user, member.guild, settings)).catch(() => null);
                }
            }
        } catch {}
    });

    async function Commands(interaction) {
        if (!interaction.isChatInputCommand()) return;
        const flags = MessageFlags.Ephemeral;

        if (interaction.commandName === 'meovv') {
            const webUrl = (process.env.WEB_URL || '').trim().replace(/\/+$/, '');
            const embed = new EmbedBuilder()
                .setColor(config.Color || '#e12d84')
                .setTitle('✨ meovv — Discord Studio, Web Store & XM Bot')
                .setDescription('ออกแบบเซิร์ฟเวอร์ แต่งการ์ด เลือกซื้อกรอบโปรไฟล์ สต็อก VIP และสอบถามผู้ช่วยร้านค้าได้ครบในที่เดียว');
            const imgUrl = resolveImageUrl(config.HomeImage);
            if (imgUrl) embed.setImage(imgUrl);

            const row = new ActionRowBuilder();
            if (/^https?:\/\//i.test(webUrl)) {
                row.addComponents(
                    new ButtonBuilder().setLabel('Discord Studio').setEmoji('🎨').setStyle(ButtonStyle.Link).setURL(webUrl),
                    new ButtonBuilder().setLabel('หน้าร้าน /store').setEmoji('🛍️').setStyle(ButtonStyle.Link).setURL(`${webUrl}/store`),
                    new ButtonBuilder().setLabel('เชิญบอท').setEmoji('🤖').setStyle(ButtonStyle.Link).setURL(`${webUrl}/invite`)
                );
            }
            row.addComponents(new ButtonBuilder().setCustomId('xm_balance').setLabel('เช็คเงิน').setEmoji('👛').setStyle(ButtonStyle.Secondary));
            if ((Admin.isAdmin(interaction.user.id) || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) && row.components.length < 5) {
                row.addComponents(new ButtonBuilder().setCustomId('meovv_autobuild').setLabel('⚡ สร้างเซิร์ฟ').setStyle(ButtonStyle.Success));
            }
            return interaction.reply({ embeds: [embed], components: [row], flags });
        }

        if (interaction.commandName === 'stock') {
            return interaction.reply({ ...Stock.StockPanel(), flags });
        }

        if (interaction.commandName === 'ticket') {
            if (!Admin.isAdmin(interaction.user.id) && !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
                return interaction.reply({ content: '```❌ เฉพาะแอดมินเท่านั้น```', flags });
            }
            const topic = interaction.options.getString('หัวข้อ') || 'ติดต่อสอบถาม';
            await interaction.channel.send({
                embeds: [new EmbedBuilder()
                    .setColor(config.Color || '#e12d84')
                    .setTitle(`🎫 ${topic}`)
                    .setDescription('กดปุ่มด้านล่างเพื่อเปิดห้อง Ticket ส่วนตัวพูดคุยกับทีมงานได้ทันทีครับ')],
                components: [new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(`meovv_ticket_open:${topic.slice(0, 40)}`).setLabel('🎫 เปิด Ticket').setStyle(ButtonStyle.Primary)
                )]
            });
            return interaction.reply({ content: '✅ ส่งแผงเปิด Ticket แล้ว', flags });
        }

        if (interaction.commandName === 'ai') {
            await interaction.deferReply({ flags });
            const prompt = interaction.options.getString('คำถาม', true);
            const ans = await askDeepSeek(prompt);
            return interaction.editReply({
                embeds: [new EmbedBuilder()
                    .setColor(config.Color || '#e12d84')
                    .setTitle('💬 ผู้ช่วยร้านค้า meovv')
                    .setDescription(ans.content.slice(0, 3900))
                    .setFooter({ text: 'พร้อมช่วยแนะนำสินค้าและตั้งค่าเซิร์ฟเวอร์' })]
            });
        }

        if (!['gifts', 'check'].includes(interaction.commandName)) return;
        if (!Admin.isAdmin(interaction.user.id)) return interaction.reply({ content: '```❌ คำสั่งสำหรับแอดมินเท่านั้น```', flags });
        await interaction.deferReply({ flags });
        if (interaction.commandName === 'gifts') {
            const channel = interaction.options.getChannel('ห้อง');
            await channel.send(HomePanel());
            return interaction.editReply(`\`\`✅\`\` ส่งหน้าร้านไปที่ <#${channel.id}> แล้ว`);
        }
        const balance = await GetApiBalance();
        return interaction.editReply(balance === null ? '``❌`` เช็คยอดไม่ได้ ตรวจสอบ ApiKey' : `\`\`💰\`\` เงิน API คงเหลือ \`\`\`${balance}\`\`\` บาท`);
    }

    async function StudioActions(interaction) {
        if (!interaction.isButton()) return;
        const id = String(interaction.customId || '');

        if (id === 'meovv_verify') {
            const r = interaction.guild?.roles.cache.find(x => x.name.toLowerCase().includes('member'));
            if (r) await interaction.member.roles.add(r).catch(() => null);
            return interaction.reply({ content: '✅ ยืนยันตัวตนเรียบร้อย!', flags: MessageFlags.Ephemeral });
        }

        if (id.startsWith('meovv_selfrole:')) {
            const roleId = id.split(':')[1];
            const role = interaction.guild?.roles.cache.get(roleId) || await interaction.guild?.roles.fetch(roleId).catch(() => null);
            if (!role) return interaction.reply({ content: '❌ ไม่พบยศนี้ในเซิร์ฟเวอร์แล้ว', flags: MessageFlags.Ephemeral });
            const hasRole = interaction.member.roles.cache.has(role.id);
            try {
                if (hasRole) {
                    await interaction.member.roles.remove(role, 'meovv Self-Role Toggle');
                    return interaction.reply({ content: `♻️ ถอดยศ **${role.name}** ออกแล้ว`, flags: MessageFlags.Ephemeral });
                } else {
                    await interaction.member.roles.add(role, 'meovv Self-Role Toggle');
                    return interaction.reply({ content: `✅ รับยศ **${role.name}** เรียบร้อยแล้ว!`, flags: MessageFlags.Ephemeral });
                }
            } catch (err) {
                return interaction.reply({ content: `❌ บอทไม่สามารถจัดการยศ **${role.name}** ได้ (กรุณาย้ายยศของบอทให้อยู่สูงกว่ายศนี้)`, flags: MessageFlags.Ephemeral });
            }
        }

        if (id.startsWith('meovv_ticket_open')) {
            const topic = (id.split(':')[1] || 'ติดต่อสอบถาม').slice(0, 60);
            const guild = interaction.guild;
            if (!guild) return;
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const settings = loadGuildSettings(guild.id);
            const safeUser = String(interaction.user.username || 'user').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'user';
            const channelName = `ticket-${safeUser}-${interaction.user.id.slice(-4)}`;

            const existingCh = guild.channels.cache.find(c => c.name === channelName);
            if (existingCh) {
                return interaction.editReply(`คุณมีห้อง Ticket เปิดอยู่แล้ว: <#${existingCh.id}>`);
            }

            const overwrites = [
                { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
                { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
                { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] }
            ];
            if (settings.staffRoleId) {
                overwrites.push({ id: settings.staffRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
            }

            try {
                const ticketCh = await guild.channels.create({
                    name: channelName,
                    type: ChannelType.GuildText,
                    parent: settings.ticketCategoryId || undefined,
                    permissionOverwrites: overwrites
                });

                await ticketCh.send({
                    content: settings.staffRoleId ? `<@${interaction.user.id}> <@&${settings.staffRoleId}>` : `<@${interaction.user.id}>`,
                    embeds: [new EmbedBuilder()
                        .setColor(settings.welcomeColor || config.Color || '#e12d84')
                        .setTitle(`🎫 Ticket: ${topic}`)
                        .setDescription(`สวัสดี <@${interaction.user.id}>! พิมพ์รายละเอียดที่ต้องการแจ้งทีมงานได้เลยครับ\nเมื่อคุยเสร็จแล้วสามารถกดปุ่ม **🔒 ปิด Ticket** ด้านล่าง`)
                        .setTimestamp()],
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('meovv_ticket_close').setLabel('🔒 ปิด Ticket').setStyle(ButtonStyle.Danger)
                    )]
                });

                if (typeof process.send === 'function') {
                    process.send({
                        type: 'ticket_opened',
                        guildId: guild.id,
                        channelId: ticketCh.id,
                        openerId: interaction.user.id,
                        openerTag: interaction.user.tag || interaction.user.username,
                        topic
                    });
                }

                return interaction.editReply(`✅ เปิด Ticket เรียบร้อย: <#${ticketCh.id}>`);
            } catch (err) {
                return interaction.editReply(`❌ สร้างห้อง Ticket ไม่สำเร็จ: ${err.message}`);
            }
        }

        if (id === 'meovv_ticket_close') {
            await interaction.reply({ content: '🔒 กำลังบันทึกประวัติและปิดห้อง Ticket ภายใน 3 วินาที...' });
            const ch = interaction.channel;
            const settings = loadGuildSettings(interaction.guildId);
            if (typeof process.send === 'function') {
                process.send({ type: 'ticket_closed', channelId: ch.id });
            }
            if (settings.ticketLogChannelId) {
                const logCh = await interaction.guild.channels.fetch(settings.ticketLogChannelId).catch(() => null);
                if (logCh && logCh.isTextBased()) {
                    await logCh.send({
                        embeds: [new EmbedBuilder()
                            .setColor('#ef4444')
                            .setTitle('🔒 ปิด Ticket แล้ว')
                            .setDescription(`ห้อง: \`#${ch.name}\`\nปิดโดย: <@${interaction.user.id}>`)
                            .setTimestamp()]
                    }).catch(() => null);
                }
            }
            setTimeout(() => ch.delete('meovv Ticket Closed').catch(() => null), 3000);
            return;
        }

        if (id === 'meovv_autobuild') {
            if (!Admin.isAdmin(interaction.user.id) && !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
                return interaction.reply({ content: '```❌ เฉพาะแอดมินเท่านั้น```', flags: MessageFlags.Ephemeral });
            }
            const bp = loadStudioBlueprint();
            if (!bp) {
                return interaction.reply({ content: '```⚠️ ยังไม่มี Blueprint ที่ซิงค์ไว้ กด "ส่ง Blueprint ขึ้นบอทจริง" ในหน้า Server OS ก่อนครับ```', flags: MessageFlags.Ephemeral });
            }
            await interaction.reply({ content: `⚡ กำลังสร้าง ${bp.cats.length} หมวดหมู่ & ${bp.roles.length} ยศตาม Studio Blueprint...`, flags: MessageFlags.Ephemeral });
            await autoBuildFromBlueprint(interaction.guild, bp);
            return interaction.followUp({ content: '✅ สร้างหมวดหมู่ ห้อง และยศทั้งหมดเรียบร้อย!', flags: MessageFlags.Ephemeral });
        }
    }

    client.on('interactionCreate', async interaction => {
        try {
            for (const handle of [Commands, StudioActions, Admin.Handle, Wallet.Handle, Stock.Handle, Shop.Handle]) await handle(interaction);
        } catch (error) {
            console.error('Interaction', error);
            const payload = { content: '```❌ เกิดข้อผิดพลาด กรุณาลองใหม่```', flags: MessageFlags.Ephemeral };
            if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => null);
            else await interaction.reply(payload).catch(() => null);
        }
    });

    process.on('message', async msg => {
        if (!msg) return;
        const replyRpc = (ok, data = {}, error = '') => {
            if (msg.requestId && typeof process.send === 'function') {
                process.send({ type: 'rpc_result', requestId: msg.requestId, ok, ...data, error });
            }
        };

        if (!client.isReady()) {
            if (msg.requestId) replyRpc(false, {}, 'บอทยังเชื่อมต่อ Discord ไม่เสร็จ');
            return;
        }

        if (msg.type === 'inspect_guild') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const [chCol, roleCol] = await Promise.all([guild.channels.fetch(), guild.roles.fetch()]);
                const categories = [];
                const textChannels = [];
                const voiceChannels = [];
                for (const ch of chCol.values()) {
                    if (!ch) continue;
                    if (ch.type === ChannelType.GuildCategory) {
                        categories.push({ id: ch.id, name: ch.name, position: ch.rawPosition });
                    } else if (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement) {
                        textChannels.push({ id: ch.id, name: ch.name, parentId: ch.parentId || '', position: ch.rawPosition });
                    } else if (ch.type === ChannelType.GuildVoice) {
                        voiceChannels.push({ id: ch.id, name: ch.name, parentId: ch.parentId || '', position: ch.rawPosition });
                    }
                }
                const roles = [...roleCol.values()]
                    .filter(r => r && r.id !== guild.id && !r.managed)
                    .sort((a, b) => b.position - a.position)
                    .map(r => ({ id: r.id, name: r.name, color: r.hexColor }));
                categories.sort((a, b) => a.position - b.position);
                textChannels.sort((a, b) => a.position - b.position);
                voiceChannels.sort((a, b) => a.position - b.position);
                return replyRpc(true, { guildName: guild.name, categories, textChannels, voiceChannels, roles });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'inspect_guild_health') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch({ guild: msg.guildId, withCounts: true }).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const [chCol, roleCol] = await Promise.all([guild.channels.fetch(), guild.roles.fetch()]);
                const channels = [...chCol.values()]
                    .filter(Boolean)
                    .map(ch => ({
                        id: ch.id,
                        name: ch.name,
                        type: ch.type,
                        parent_id: ch.parentId || null,
                        position: ch.rawPosition ?? 0,
                        topic: ch.topic || ''
                    }));
                const roles = [...roleCol.values()]
                    .filter(Boolean)
                    .map(r => ({
                        id: r.id,
                        name: r.name,
                        color: r.color || 0,
                        position: r.position ?? 0,
                        managed: Boolean(r.managed),
                        mentionable: Boolean(r.mentionable),
                        permissions: r.permissions?.bitfield?.toString() || '0'
                    }));
                return replyRpc(true, {
                    guild: {
                        id: guild.id,
                        name: guild.name,
                        approximate_member_count: guild.approximateMemberCount || guild.memberCount || 0,
                        approximate_presence_count: guild.approximatePresenceCount || 0,
                        verification_level: guild.verificationLevel ?? 0,
                        explicit_content_filter: guild.explicitContentFilter ?? 0,
                        mfa_level: guild.mfaLevel ?? 0,
                        default_message_notifications: guild.defaultMessageNotifications ?? 0,
                        rules_channel_id: guild.rulesChannelId || null,
                        premium_subscription_count: guild.premiumSubscriptionCount || 0,
                        premium_tier: guild.premiumTier || 0,
                        features: Array.isArray(guild.features) ? guild.features : []
                    },
                    channels,
                    roles
                });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'backup_guild') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const [chCol, roleCol] = await Promise.all([guild.channels.fetch(), guild.roles.fetch()]);
                const allCh = [...chCol.values()].filter(Boolean).sort((a, b) => a.rawPosition - b.rawPosition);
                const catMap = new Map();
                const uncategorized = [];
                for (const ch of allCh) {
                    if (ch.type === ChannelType.GuildCategory) {
                        catMap.set(ch.id, { name: ch.name, chs: [] });
                    }
                }
                for (const ch of allCh) {
                    if (ch.type === ChannelType.GuildCategory) continue;
                    if (![ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice].includes(ch.type)) continue;
                    const everyoneOv = ch.permissionOverwrites.cache.get(guild.id);
                    const hidden = Boolean(everyoneOv && everyoneOv.deny.has(PermissionFlagsBits.ViewChannel));
                    const item = {
                        name: ch.name,
                        type: ch.type === ChannelType.GuildVoice ? 'voice' : 'text',
                        access: hidden ? (/staff|admin|mod|log/i.test(ch.name) ? 'staff' : 'member') : 'public',
                        ...(ch.name.includes('verify') || ch.name.includes('ยืนยัน') ? { tag: 'verify' } : ch.name.includes('ticket') ? { tag: 'ticket' } : {})
                    };
                    if (ch.parentId && catMap.has(ch.parentId)) catMap.get(ch.parentId).chs.push(item);
                    else uncategorized.push(item);
                }
                const cats = [...catMap.values()].filter(c => c.chs.length > 0).slice(0, 12);
                if (uncategorized.length && cats.length < 12) cats.unshift({ name: '📌 ห้องทั่วไป', chs: uncategorized.slice(0, 15) });
                const roles = [...roleCol.values()]
                    .filter(r => r && r.id !== guild.id && !r.managed)
                    .sort((a, b) => b.position - a.position)
                    .slice(0, 20)
                    .map(r => ({
                        name: r.name,
                        color: r.hexColor && r.hexColor !== '#000000' ? r.hexColor : '#e12d84',
                        perm: r.permissions.has(PermissionFlagsBits.Administrator)
                            ? 'admin'
                            : r.permissions.has(PermissionFlagsBits.ManageMessages)
                                ? 'staff'
                                : /vip|donator|supporter/i.test(r.name)
                                    ? 'vip'
                                    : 'member'
                    }));
                return replyRpc(true, {
                    blueprint: {
                        sourceGuildName: guild.name,
                        themeColor: roles[0]?.color || config.Color || '#e12d84',
                        cats,
                        roles
                    }
                });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'deploy_blueprint') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const summary = await autoBuildFromBlueprint(guild, msg.blueprint, (step, total, message) => {
                    if (msg.jobId && typeof process.send === 'function') {
                        process.send({ type: 'deploy_progress', jobId: msg.jobId, step, total, message });
                    }
                });
                return replyRpc(true, { summary, guildName: guild.name });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'send_welcome_test') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const settings = msg.settings || loadGuildSettings(guild.id);
                const chId = String(settings.welcomeChannelId || '').trim();
                if (!/^\d{15,22}$/.test(chId)) return replyRpc(false, {}, 'กรุณาเลือกห้องต้อนรับ (Welcome Channel) ก่อนทดสอบ');
                const ch = await guild.channels.fetch(chId).catch(() => null);
                if (!ch || !ch.isTextBased()) return replyRpc(false, {}, 'ไม่พบห้องต้อนรับในเซิร์ฟเวอร์');
                const testUser = msg.userId
                    ? await client.users.fetch(msg.userId).catch(() => client.user)
                    : client.user;
                await ch.send(buildWelcomePayload(testUser, guild, settings));
                return replyRpc(true, { channelName: ch.name });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'web_order_notify') {
            try {
                const ch = await client.channels.fetch(msg.channelId).catch(() => null);
                if (!ch || !ch.isTextBased()) return;
                const d = msg.embed || {};
                const fields = [
                    { name: 'เลขออเดอร์', value: `\`${d.ref || '-'}\``, inline: true },
                    { name: 'ยอดเงิน', value: `฿${d.paidAmount || 0} / ฿${d.price || 0}`, inline: true },
                    { name: 'สถานะ', value: String(d.status || '-'), inline: true },
                    { name: 'สินค้า', value: String(d.item || '-') },
                    { name: 'ผู้สั่ง (Discord)', value: d.discordUserId ? `${d.contact || '-'} (<@${d.discordUserId}>)` : String(d.contact || '-') }
                ];
                if (d.deliveredItem) {
                    fields.push({ name: 'ผลลัพธ์ / รหัสที่ส่งมอบ', value: `\`\`\`${String(d.deliveredItem).slice(0, 900)}\`\`\`` });
                }
                const embed = new EmbedBuilder()
                    .setColor(d.color || '#e12d84')
                    .setTitle(d.title || '🛍️ ออเดอร์ใหม่จากหน้าร้าน /store')
                    .addFields(fields)
                    .setTimestamp();
                await ch.send({ embeds: [embed] }).catch(() => null);
            } catch {}
            return;
        }

        if (msg.type === 'grant_role') {
            const { userId, roleId, reason } = msg;
            if (!/^\d{15,22}$/.test(String(userId || '')) || !/^\d{15,22}$/.test(String(roleId || ''))) return;
            for (const guild of client.guilds.cache.values()) {
                const role = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null);
                if (!role) continue;
                const member = await guild.members.fetch(userId).catch(() => null);
                if (!member) continue;
                try {
                    await member.roles.add(role, reason || 'meovv Web Store VIP');
                    console.log(`✅ มอบยศ ${role.name} (${roleId}) ให้ ${member.user.tag} (${userId}) สำเร็จ`);
                    await member.send(`✅ คุณได้รับยศ **${role.name}** ในเซิร์ฟเวอร์ **${guild.name}** จากคำสั่งซื้อหน้าร้าน /store แล้ว!`).catch(() => null);
                    return;
                } catch (err) {
                    console.error(`grant_role error (${guild.name}):`, err.message);
                }
            }
            console.warn(`⚠️ ไม่พบสมาชิก ${userId} หรือยศ ${roleId} ในเซิร์ฟเวอร์ที่บอทอยู่`);
            return;
        }

        if (msg.type === 'close_ticket') {
            try {
                const ch = await client.channels.fetch(msg.channelId).catch(() => null);
                if (!ch) return replyRpc(true, { deleted: false, note: 'Channel already removed' });
                const settings = loadGuildSettings(ch.guildId);
                if (settings.ticketLogChannelId) {
                    const logCh = await ch.guild.channels.fetch(settings.ticketLogChannelId).catch(() => null);
                    if (logCh && logCh.isTextBased()) {
                        await logCh.send({
                            embeds: [new EmbedBuilder()
                                .setColor('#ef4444')
                                .setTitle('🔒 ปิด Ticket จากแดชบอร์ดแล้ว')
                                .setDescription(`ห้อง: \`#${ch.name}\`\nดำเนินการโดย: ${String(msg.actorTag || 'แอดมินร้าน')}`)
                                .setTimestamp()]
                        }).catch(() => null);
                    }
                }
                await ch.send('🔒 ทีมงานปิด Ticket นี้จากแดชบอร์ดแล้ว ห้องจะถูกลบใน 3 วินาที...').catch(() => null);
                setTimeout(() => ch.delete('Closed from meovv Studio').catch(() => null), 3000);
                return replyRpc(true, { deleted: true });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'send_studio_embed') {
            try {
                const ch = await client.channels.fetch(msg.channelId).catch(() => null);
                if (!ch || !ch.isTextBased()) return replyRpc(false, {}, 'ไม่พบห้องแชทปลายทาง');
                const builtEmbeds = (Array.isArray(msg.embeds) ? msg.embeds : []).slice(0, 3).map(em => {
                    const eb = new EmbedBuilder().setColor(em.color || '#e12d84');
                    if (em.title) eb.setTitle(String(em.title).slice(0, 250));
                    if (em.description) eb.setDescription(String(em.description).slice(0, 3800));
                    if (Array.isArray(em.fields) && em.fields.length) {
                        eb.addFields(em.fields.slice(0, 10).map(f => ({
                            name: String(f.name || '-').slice(0, 250),
                            value: String(f.value || '-').slice(0, 1000)
                        })));
                    }
                    const img = resolveImageUrl(em.imageUrl);
                    if (img) eb.setImage(img);
                    if (em.footer) eb.setFooter({ text: String(em.footer).slice(0, 200) });
                    return eb;
                });
                if (!builtEmbeds.length) return replyRpc(false, {}, 'ไม่พบข้อมูลการ์ด Embed');

                const components = [];
                const btns = (Array.isArray(msg.buttons) ? msg.buttons : []).slice(0, 5);
                if (btns.length) {
                    const row = new ActionRowBuilder();
                    for (const b of btns) {
                        const label = String(b?.label || '').trim().slice(0, 75);
                        if (!label) continue;
                        if (b.action === 'verify') {
                            row.addComponents(new ButtonBuilder().setCustomId('meovv_verify').setLabel(label).setStyle(ButtonStyle.Success));
                        } else if (b.action === 'ticket') {
                            const topic = String(b.topic || 'ติดต่อสอบถาม').slice(0, 40);
                            row.addComponents(new ButtonBuilder().setCustomId(`meovv_ticket_open:${topic}`).setLabel(label).setStyle(ButtonStyle.Primary));
                        } else if (b.action === 'selfrole' && /^\d{15,22}$/.test(String(b.roleId || ''))) {
                            row.addComponents(new ButtonBuilder().setCustomId(`meovv_selfrole:${b.roleId}`).setLabel(label).setStyle(ButtonStyle.Secondary));
                        } else if (/^https?:\/\//i.test(String(b?.url || ''))) {
                            row.addComponents(new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(String(b.url)));
                        }
                    }
                    if (row.components.length) components.push(row);
                }

                await ch.send({ embeds: builtEmbeds, components });
                return replyRpc(true, { channelName: ch.name });
            } catch (err) {
                console.error('send_studio_embed', err.message);
                return replyRpc(false, {}, err.message);
            }
        }
    });

    return client;
}

(async () => {
    let client = buildClient(true);
    try {
        await client.login(token);
    } catch (err) {
        if (String(err?.message || '').toLowerCase().includes('disallowed intents')) {
            console.warn('⚠️ Server Members Intent ยังไม่ได้เปิดใน Discord Portal — กำลังสลับเป็น Standard Intents...');
            try { await client.destroy(); } catch {}
            client = buildClient(false);
            await client.login(token);
        } else {
            console.error('Discord login error:', err.message);
            process.exit(1);
        }
    }
})();
