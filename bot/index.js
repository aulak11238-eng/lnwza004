const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, SlashCommandBuilder, ChannelType, PermissionFlagsBits, MessageFlags, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('./config.json');
const Shop = require('./XM_SYSTEM/Shop');
const Stock = require('./XM_SYSTEM/Stock');
const Wallet = require('./XM_SYSTEM/Wallet');
const Admin = require('./XM_SYSTEM/Admin');
const { HomePanel, resolveImageUrl } = require('./XM_EM/XM_HoMe');
const { GetApiBalance } = require('./XM_API/XM_Balance');
const { askDeepSeek } = require('./XM_API/AI_Client');

const BLUEPRINT_PATH = path.join(__dirname, 'XM_DATA', 'blueprint.json');

function loadStudioBlueprint() {
    try {
        if (fs.existsSync(BLUEPRINT_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8'));
            if (Array.isArray(parsed?.cats) && Array.isArray(parsed?.roles)) return parsed;
        }
    } catch {}
    return null;
}

async function autoBuildFromBlueprint(guild, bp) {
    const roleMap = new Map();
    for (const r of bp.roles) {
        const perms = r.perm === 'admin'
            ? [PermissionFlagsBits.Administrator]
            : r.perm === 'staff'
                ? [PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ModerateMembers]
                : [];
        const colorNum = /^#[0-9a-fA-F]{6}$/.test(String(r.color || '')) ? parseInt(r.color.slice(1), 16) : 0xe12d84;
        const created = guild.roles.cache.find(x => x.name === r.name) || await guild.roles.create({
            name: r.name,
            color: colorNum,
            permissions: perms,
            hoist: r.perm !== 'member'
        });
        roleMap.set(r.name, created);
    }
    const memberRole = guild.roles.cache.find(x => x.name.toLowerCase().includes('member')) || [...roleMap.values()].find(Boolean);
    const staffRole = [...roleMap.values()].find(x => x.permissions.has(PermissionFlagsBits.ManageMessages));
    for (const cat of bp.cats) {
        const parent = await guild.channels.create({ name: cat.name, type: ChannelType.GuildCategory });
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
            if (ch.type !== 'voice' && ch.tag === 'verify') {
                await createdCh.send({
                    embeds: [new EmbedBuilder().setColor(bp.themeColor || '#e12d84').setTitle('🛡️ ยืนยันตัวตนเข้าเซิร์ฟเวอร์')],
                    components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('meovv_verify').setLabel('✅ ยืนยันตัวตน').setStyle(ButtonStyle.Success))]
                }).catch(() => null);
            }
        }
    }
}

const token = (process.env.DISCORD_BOT_TOKEN || '').trim() || (config.TokenBot && !String(config.TokenBot).includes('ใส่โทเคน') ? String(config.TokenBot).trim() : '');
if (!token) {
    console.error('ไม่พบ DISCORD_BOT_TOKEN — กรุณาตั้งค่าใน Secrets / .env ก่อนเริ่มบอท');
    process.exit(1);
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const commands = [
    new SlashCommandBuilder().setName('meovv').setDescription('เปิดเว็บ meovv Discord Studio, หน้าร้าน /store และเชิญบอท'),
    new SlashCommandBuilder().setName('gifts').setDescription('ส่งหน้าร้านกรอบโปรไฟล์ DeCoS ไปที่ห้อง')
        .addChannelOption(o => o.setName('ห้อง').setDescription('ห้องปลายทาง').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true)),
    new SlashCommandBuilder().setName('stock').setDescription('เปิดร้านค้าสต็อกดิจิทัล & ยศ VIP ในแชทนี้'),
    new SlashCommandBuilder().setName('ai').setDescription('ถามผู้ช่วย AI DeepSeek (V4.1 Flash) เรื่องร้านค้าและ Discord')
        .addStringOption(o => o.setName('คำถาม').setDescription('พิมพ์คำถามหรือแนวทางที่ต้องการ').setRequired(true)),
    new SlashCommandBuilder().setName('add_point').setDescription('จัดการเงินลูกค้า (แอดมิน)'),
    new SlashCommandBuilder().setName('check').setDescription('ตรวจสอบ (แอดมิน)')
        .addSubcommandGroup(g => g.setName('money').setDescription('เงิน')
            .addSubcommand(s => s.setName('api').setDescription('เช็คเงิน API คงเหลือ')))
].map(c => c.setDMPermission(false).toJSON());

client.once('ready', async () => {
    await client.application.commands.set(commands).catch(err => console.error('Register commands', err.message));
    console.log(`✅ ${client.user.tag} พร้อมใช้งาน`);
    if (typeof process.send === 'function') {
        process.send({ type: 'ready', tag: client.user.tag, id: client.user.id });
    }
    Shop.Reconcile(client);
    setInterval(() => Shop.Reconcile(client), 60000);
});

async function Commands(interaction) {
    if (!interaction.isChatInputCommand()) return;
    const flags = MessageFlags.Ephemeral;

    if (interaction.commandName === 'meovv') {
        const webUrl = (process.env.WEB_URL || '').trim().replace(/\/+$/, '');
        const embed = new EmbedBuilder()
            .setColor(config.Color || '#e12d84')
            .setTitle('✨ meovv — Discord Studio, Web Store & XM Bot')
            .setDescription('ออกแบบเซิร์ฟเวอร์ แต่งการ์ด ซื้อกรอบโปรไฟล์ / สต็อกสินค้า และคุยกับ DeepSeek AI ได้ครบในระบบเดียว');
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

    if (interaction.commandName === 'ai') {
        await interaction.deferReply({ flags });
        const prompt = interaction.options.getString('คำถาม', true);
        const ans = await askDeepSeek(prompt);
        return interaction.editReply({
            embeds: [new EmbedBuilder()
                .setColor(config.Color || '#e12d84')
                .setTitle('🤖 DeepSeek V4.1 Flash — meovv Assistant')
                .setDescription(ans.content.slice(0, 3900))
                .setFooter({ text: ans.fallback ? 'Fallback Mode' : 'TokenRouter · deepseek/deepseek-v4.1-flash-1017-free' })]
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
    if (interaction.customId === 'meovv_verify') {
        const r = interaction.guild?.roles.cache.find(x => x.name.toLowerCase().includes('member'));
        if (r) await interaction.member.roles.add(r).catch(() => null);
        return interaction.reply({ content: '✅ ยืนยันตัวตนเรียบร้อย!', flags: MessageFlags.Ephemeral });
    }
    if (interaction.customId === 'meovv_autobuild') {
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
    if (!msg || !client.isReady()) return;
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
    if (msg.type === 'send_studio_embed') {
        try {
            const ch = await client.channels.fetch(msg.channelId).catch(() => null);
            if (!ch || !ch.isTextBased()) return;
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
            if (!builtEmbeds.length) return;
            const components = [];
            const validBtns = (Array.isArray(msg.buttons) ? msg.buttons : [])
                .filter(b => b?.label && /^https?:\/\//i.test(String(b.url || '')))
                .slice(0, 5);
            if (validBtns.length) {
                const row = new ActionRowBuilder();
                validBtns.forEach(b => row.addComponents(new ButtonBuilder().setLabel(String(b.label).slice(0, 75)).setStyle(ButtonStyle.Link).setURL(String(b.url))));
                components.push(row);
            }
            await ch.send({ embeds: builtEmbeds, components }).catch(err => console.error('send_studio_embed', err.message));
        } catch {}
    }
});

client.login(token);
