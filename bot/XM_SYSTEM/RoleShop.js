const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    EmbedBuilder,
    MessageFlags,
    PermissionFlagsBits
} = require('discord.js');
const { PAPIKACHII_VOUCHER } = require('papika-fetcher');
const config = require('../config.js');
const store = require('./XM_Store');
const { send } = require('./Shop');

// ค่าตั้งค่าเซิร์ฟเวอร์ต้องอ่านจากโฟลเดอร์เดียวกับแผงโหมดทดสอบเสมอ
// เส้นทางสัมพัทธ์ยึดรากโปรเจกต์ ไม่ยึด cwd ไม่งั้นแผงสาธารณะเห็นโหมด
// ทดสอบคนละค่ากับปุ่มเฉพาะตัว กติกาเดียวกับ resolveTestDataDir
const configuredDataDir = String(process.env.MEOVV_XM_DATA_DIR || '').trim();
const DATA_DIR = !configuredDataDir
    ? path.join(__dirname, '../XM_DATA')
    : path.isAbsolute(configuredDataDir)
        ? path.resolve(configuredDataDir)
        : path.resolve(__dirname, '../..', configuredDataDir);
const GUILD_SETTINGS_PATH = path.join(DATA_DIR, 'guild_settings.json');
const redeeming = new Set();
// ล็อกในโปรเซสตามผู้ซื้อ+เซิร์ฟ+ยศ กดพร้อมกันสองครั้งรอผลรอบเดียวกัน
// ส่วนกันซ้ำข้ามโปรเซส/หลังรีสตาร์ตอยู่ที่ออเดอร์ในฐานข้อมูล (guild_role_orders)
const buying = new Map();

function loadGuildSettings(guildId) {
    try {
        if (fs.existsSync(GUILD_SETTINGS_PATH)) {
            const all = JSON.parse(fs.readFileSync(GUILD_SETTINGS_PATH, 'utf8'));
            if (all && all[guildId]) return all[guildId];
        }
    } catch {}
    return {};
}

function maskPhone(phone) {
    const d = String(phone || '').replace(/\D/g, '');
    if (d.length !== 10) return 'ยังไม่ตั้งเบอร์';
    return `${d.slice(0, 3)}-xxx-${d.slice(6)}`;
}

function money(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
}

// ยอดกระเป๋ายศอยู่ใน SQLite (lib/guildWalletLedger.cjs) ปรับยอดพร้อมประวัติ
// ในธุรกรรมเดียว guild_balances.json เป็นแค่สำเนาอ่านอย่างเดียว
function getGuildBalance(guildId, userId) {
    return money(store.GetGuildBalance(guildId, userId));
}

function addGuildBalance(guildId, userId, amount, meta = {}) {
    return store.AddGuildBalance(guildId, userId, amount, meta);
}

function extractVoucherCode(text) {
    try {
        const url = new URL(String(text || '').trim());
        const code = url.searchParams.get('v');
        return url.protocol === 'https:' && url.hostname === 'gift.truemoney.com' && /^[A-Za-z0-9]{6,64}$/.test(code || '')
            ? code
            : null;
    } catch {
        return null;
    }
}

function RoleShopPanel(guildId, overrideSettings = null) {
    const settings = overrideSettings || loadGuildSettings(guildId);
    const items = Array.isArray(settings.roleShopItems) ? settings.roleShopItems : [];
    const hasPhone = /^0[689]\d{8}$/.test(String(settings.walletPhone || '')) && settings.walletPhone !== '0800000000';
    const testMode = settings.testMode === true;
    const embedColor = /^#[0-9a-fA-F]{6}$/.test(String(settings.embedColor || '')) ? settings.embedColor : (config.Color || '#e12d84');

    const descLines = items.length
        ? items.map((it, idx) => {
            const dur = Number(it.durationDays || 0) > 0 ? ` · อายุ ${it.durationDays} วัน` : ' · ถาวร';
            const desc = it.description ? `\n　↳ ${it.description}` : '';
            return `**${idx + 1}. ${it.title}** — <@&${it.roleId}>\n　\`฿${Number(it.price || 0).toLocaleString('th-TH')}\`${dur}${desc}`;
        })
        : ['เจ้าของเซิร์ฟเวอร์ยังไม่ได้เพิ่มรายการยศที่ขาย'];

    const embed = new EmbedBuilder()
        .setColor(embedColor)
        .setAuthor({ name: 'AUTOMATIC ROLE STORE' })
        .setTitle('👑 ร้านค้ายศอัตโนมัติ (รับยศทันทีหลังชำระ)')
        .setDescription(descLines.join('\n'))
        .addFields(
            {
                name: 'ช่องทางชำระเงิน',
                value: hasPhone
                    ? `🟢 ซองอั่งเปา TrueMoney (\`${maskPhone(settings.walletPhone)}\`)`
                    : '⚠️ ร้านยังไม่เปิดขาย',
                inline: true
            },
            {
                name: 'จำนวนยศที่เปิดขาย',
                value: `\`${items.length} รายการ\``,
                inline: true
            }
        );
    if (!hasPhone) {
        embed.addFields({
            name: '⚙️ ร้านยังไม่เปิดขาย',
            value: testMode
                ? '🧪 เซิร์ฟเวอร์นี้เปิดโหมดทดสอบอยู่ กดปุ่ม **ทดสอบซื้อยศ** ด้านล่างได้เลย ใช้เครดิตทดสอบแยกจากเงินจริง ร้านปิดหรือยังไม่มีเบอร์ก็ทดสอบได้'
                : 'แอดมินกำลังตั้งค่าร้านอยู่ เปิดขายเมื่อไรปุ่มเลือกยศและเติมซองจะใช้ได้ทันที อยากลองวงซื้อก่อน แอดมินเปิดโหมดทดสอบจากแผงหลักของบอทได้ แล้วปุ่มทดสอบซื้อยศจะโผล่บนแผงนี้'
        });
    }
    if (testMode) {
        embed.addFields({
            name: '🧪 โหมดทดสอบ',
            value: 'เซิร์ฟเวอร์นี้อยู่ในโหมดทดสอบ ออเดอร์ทดสอบไม่โอนเงินจริง และอนุมัติแล้วก็ไม่มอบยศจริง'
        });
    }
    embed
        .setFooter({ text: 'เลือกยศด้านล่างหรือเติมซองอั่งเปาเพื่อรับยศอัตโนมัติ 24 ชม.' });

    const components = [];
    if (items.length && hasPhone) {
        components.push(
            new ActionRowBuilder().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId('meovv_roleshop_pick')
                    .setPlaceholder('เลือกยศที่ต้องการซื้อ')
                    .addOptions(items.slice(0, 25).map(it => ({
                        label: `${it.title} (${it.price}฿)`.slice(0, 100),
                        value: it.id,
                        description: (it.description || `รับยศทันทีหลังชำระ ${it.price} บาท`).slice(0, 100)
                    })))
            )
        );
    }

    components.push(
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('meovv_guild_topup')
                .setLabel('🧧 เติมซองอั่งเปา')
                .setStyle(ButtonStyle.Success)
                .setDisabled(!hasPhone),
            new ButtonBuilder()
                .setCustomId('meovv_guild_bal')
                .setLabel('👛 เช็กยอดเงินในเซิร์ฟ')
                .setStyle(ButtonStyle.Secondary),
            ...(testMode ? [
                new ButtonBuilder()
                    .setCustomId('meovv_test_role_buy')
                    .setLabel('👑 ทดสอบซื้อยศ (เครดิตทดสอบ)')
                    .setStyle(ButtonStyle.Primary),
                new ButtonBuilder()
                    .setCustomId('meovv_test_order')
                    .setLabel('🧪 สร้างออเดอร์ทดสอบ')
                    .setStyle(ButtonStyle.Secondary)
            ] : [])
        )
    );

    return { embeds: [embed], components };
}

async function redeemToGuildPhone(guildId, user, voucherInput) {
    const settings = loadGuildSettings(guildId);
    const cleanPhone = String(settings.walletPhone || '').replace(/\D/g, '');
    if (!/^0[689]\d{8}$/.test(cleanPhone) || cleanPhone === '0800000000') {
        return { ok: false, error: '⚠️ ร้านยังไม่เปิดขาย เจ้าของเซิร์ฟเวอร์ยังไม่ได้ตั้งเบอร์รับเงิน' };
    }
    const code = extractVoucherCode(voucherInput);
    if (!code) {
        return { ok: false, error: '❌ ลิงก์ซองอั่งเปาไม่ถูกต้อง (ต้องเป็น https://gift.truemoney.com/campaign/?v=...)' };
    }
    // คีย์กันเติมซ้ำใช้แฮชของรหัสซอง ไม่เก็บรหัสซองจริงลงประวัติเงิน
    // เช็กก่อนเรียกผู้ให้บริการ ซองที่เคยเข้าเงินแล้วจะไม่ถูกส่งไปรับซ้ำ
    const topupKey = `guild-topup:${crypto.createHash('sha256').update(code).digest('hex')}`;
    if (redeeming.has(code) || store.read('topups')[code] || store.FindGuildWalletTx(topupKey)) {
        return { ok: false, error: '❌ ซองอั่งเปานี้ถูกใช้งานแล้วหรือกำลังตรวจสอบอยู่' };
    }

    redeeming.add(code);
    try {
        const res = await PAPIKACHII_VOUCHER(`https://gift.truemoney.com/campaign/?v=${code}`, cleanPhone);
        const amount = money(String(res?.amount ?? '').replace(/,/g, ''));
        if (res?.ok !== 'success' || !(amount > 0)) {
            return { ok: false, error: `❌ ${res?.mes_err || 'รับซองอั่งเปาไม่สำเร็จ'}` };
        }
        // เข้าเงินพร้อมประวัติในธุรกรรมเดียว คีย์เดิมซ้ำ = ไม่เข้าเงินรอบสอง
        // แม้เครื่องพังหลังเข้าเงินแต่ก่อนบันทึก topups ด้านล่าง
        const credited = addGuildBalance(guildId, user.id, amount, {
            kind: 'guild_topup',
            note: 'เติมเงินด้วยซองอั่งเปา TrueMoney เข้ากระเป๋ายศ',
            idempotencyKey: topupKey
        });
        if (credited.duplicate) {
            return { ok: false, error: '❌ ซองอั่งเปานี้ถูกใช้งานแล้วหรือกำลังตรวจสอบอยู่' };
        }
        const balance = credited.balance;
        store.set('topups', code, {
            source: 'guild_roleshop',
            guildId,
            userId: user.id,
            amount,
            at: new Date().toISOString()
        });
        const payer = String(res.name_owner || 'ไม่ระบุชื่อ')
            .replace(/^(Mr|Mrs|Ms|Dr|นางสาว|นาย|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.)\s*/i, '')
            .trim()
            .split(' ')[0];
        return { ok: true, amount, balance, payer, settings };
    } catch (err) {
        console.error('RoleShop voucher error:', err);
        return { ok: false, error: '⚠️ ตรวจสอบซองอั่งเปาไม่ได้ชั่วคราว กรุณาลองใหม่อีกครั้ง' };
    } finally {
        redeeming.delete(code);
    }
}

// ทุกทางซื้อยศ (ปุ่มยอดเงินและซองอั่งเปา) ผ่านตัวนี้ตัวเดียว
// กดพร้อมกันในโปรเซสเดียวกันรอผลรอบแรกแล้วคืนผลเดิม ไม่เริ่มรอบสอง
function grantGuildRoleOrder(interaction, item, settings) {
    const lockKey = `${interaction.guildId || interaction.guild?.id}:${interaction.user.id}:${item.roleId}`;
    const running = buying.get(lockKey);
    if (running) return running;
    const task = grantGuildRoleOrderOnce(interaction, item, settings)
        .finally(() => { if (buying.get(lockKey) === task) buying.delete(lockKey); });
    buying.set(lockKey, task);
    return task;
}

async function grantGuildRoleOrderOnce(interaction, item, settings) {
    const guild = interaction.guild;
    const member = interaction.member;
    if (!guild || !member) return { ok: false, error: 'คำสั่งนี้ใช้ได้เฉพาะในเซิร์ฟเวอร์' };

    const role = guild.roles.cache.get(item.roleId) || await guild.roles.fetch(item.roleId).catch(() => null);
    if (!role) return { ok: false, error: '❌ ไม่พบยศนี้ในเซิร์ฟเวอร์แล้ว กรุณาแจ้งเจ้าของเซิร์ฟเวอร์' };

    // Never sell high-privilege roles, even from panels posted before this guard.
    const DANGEROUS = (1n << 3n) | (1n << 28n) | (1n << 4n) | (1n << 5n) | (1n << 2n) | (1n << 1n) | (1n << 29n);
    let roleBits = 0n;
    try { roleBits = BigInt(role.permissions?.bitfield ?? role.permissions ?? 0); } catch {}
    if (role.id === guild.id || role.managed || (roleBits & DANGEROUS) !== 0n) {
        return { ok: false, error: '❌ ยศนี้มีสิทธิ์ผู้ดูแล จึงขายผ่านร้านยศไม่ได้ (ยังไม่ได้หักเงิน)' };
    }

    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
    if (!me || me.roles.highest.position <= role.position) {
        return { ok: false, error: `❌ บอทไม่สามารถมอบยศ **${role.name}** ได้ เพราะยศของบอทอยู่ต่ำกว่า (กรุณาให้แอดมินลากยศบอทขึ้นเหนือยศที่ขาย)` };
    }

    // จองออเดอร์พร้อมหักเงินในฐานข้อมูล ผู้ซื้อ+เซิร์ฟ+ยศเดียวกันมีใบที่ยังเดินอยู่
    // ได้ใบเดียว กดพร้อมกันหรือกดซ้ำจึงหักครั้งเดียว ประวัติเงินแถวเดียว
    // เดิมสุ่มเลขอ้างอิงใหม่ทุกครั้ง คีย์กันซ้ำเลยไม่เคยชนกันสักรอบ
    const newRef = 'ROLE-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const claim = store.ClaimGuildRoleOrder(guild.id, interaction.user.id, {
        itemId: item.id,
        roleId: role.id,
        price: item.price,
        ref: newRef,
        note: `ซื้อยศ ${item.title}`,
        memberHasRole: member.roles.cache.has(role.id)
    });

    if (claim.action === 'already_has') {
        return { ok: false, error: `✅ คุณมียศ **${role.name}** อยู่แล้ว (ยังไม่ได้หักเงิน)` };
    }
    if (claim.action === 'insufficient') {
        return { ok: false, error: `❌ ยอดเงินในเซิร์ฟนี้ไม่พอ (ราคา **${item.price}฿** / คงเหลือ **${claim.balance.toFixed(2)}฿**)\nกดปุ่ม **🧧 เติมซองอั่งเปา** แล้วลองใหม่อีกครั้ง` };
    }
    if (claim.action === 'duplicate') {
        if (claim.granted) {
            // กดซ้ำหลังสำเร็จ คืนผลเดิมเลขอ้างอิงเดิม ไม่หักซ้ำ ไม่มอบซ้ำ
            return { ok: true, duplicate: true, role, ref: claim.order.ref, remain: claim.balance };
        }
        return { ok: false, error: `⏳ รายการซื้อยศ **${role.name}** กำลังดำเนินการอยู่ (Ref: \`${claim.order.ref}\`) ไม่ได้หักเงินซ้ำ รอสักครู่แล้วเช็กยศอีกครั้ง` };
    }

    // charged = เพิ่งหักรอบนี้, resume = ใบเดิมหักไปแล้วรอบก่อนตายก่อนมอบยศ
    const ref = claim.order.ref;
    const price = claim.order.price;
    try {
        await member.roles.add(role, `meovv Role Shop (${item.title})`);
    } catch (err) {
        // คืนเงินตามราคาบนใบเดิมพร้อมปิดใบ เรียกซ้ำก็คืนรอบเดียว
        try {
            store.RefundGuildRoleOrder(ref, `คืนเงินซื้อยศ ${item.title} มอบยศไม่สำเร็จ`);
        } catch (refundErr) {
            console.error('RoleShop refund error:', refundErr);
            return { ok: false, error: `❌ มอบยศไม่สำเร็จ และคืนเงินอัตโนมัติไม่ผ่าน แจ้งแอดมินพร้อม Ref: \`${ref}\` ได้เลย` };
        }
        return { ok: false, error: `❌ มอบยศไม่สำเร็จ (คืนเงินเข้ากระเป๋าเซิร์ฟให้แล้ว): ${err.message}` };
    }
    store.CompleteGuildRoleOrder(ref);
    const remain = getGuildBalance(guild.id, interaction.user.id);
    if (settings.paymentLogChannelId) {
        await send(interaction.client, settings.paymentLogChannelId, {
            embeds: [
                new EmbedBuilder()
                    .setColor(0x22c55e)
                    .setTitle('👑 ขายยศสำเร็จ')
                    .setDescription(`ลูกค้า: <@${interaction.user.id}>\nแพ็กเกจ: **${item.title}** (<@&${role.id}>)\nราคา: \`${price}฿\`\nRef: \`${ref}\``)
                    .setTimestamp()
            ]
        });
    }
    return { ok: true, duplicate: claim.action === 'resume', role, ref, remain };
}

function isGuildManager(interaction) {
    return Boolean(
        (interaction.guild && interaction.guild.ownerId === interaction.user.id)
        || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
        || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
    );
}

async function Handle(interaction) {
    const id = String(interaction.customId || '');
    const guildId = interaction.guildId;
    if (!guildId) return;

    // ปุ่มตั้งเบอร์รับเงินบนแผง: พาแอดมินตั้งค่าทีละขั้น ไม่ต้องพิมพ์คำสั่ง
    if (interaction.isButton() && id === 'meovv_setup_phone') {
        if (!isGuildManager(interaction)) {
            return interaction.reply({
                content: '⚙️ เบอร์รับเงินตั้งได้เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินของเซิร์ฟนี้ — แจ้งแอดมินให้กดปุ่มนี้บนแผงร้านยศได้เลย',
                flags: MessageFlags.Ephemeral
            });
        }
        return interaction.showModal(
            new ModalBuilder()
                .setCustomId('meovv_setup_phone_modal')
                .setTitle('⚙️ ขั้นที่ 1/2 ตั้งเบอร์รับเงินร้านยศ')
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('phone')
                            .setLabel('เบอร์ TrueMoney Wallet 10 หลักของเซิร์ฟนี้')
                            .setStyle(TextInputStyle.Short)
                            .setPlaceholder('เช่น 09xxxxxxxx (เงินซองอั่งเปาจะเข้าบัญชีนี้)')
                            .setRequired(true)
                            .setMaxLength(13)
                    )
                )
        );
    }

    if (interaction.isModalSubmit() && id === 'meovv_setup_phone_modal') {
        if (!isGuildManager(interaction)) {
            return interaction.reply({ content: '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น', flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const phone = String(interaction.fields.getTextInputValue('phone') || '').replace(/\D/g, '');
        try {
            const storeManager = await require('./TestMode').getSharedStoreManager();
            if (!storeManager) throw new Error('ระบบบันทึกตั้งค่าไม่พร้อม ลองใหม่อีกครั้ง');
            const saved = storeManager.saveGuildSettings(guildId, { walletPhone: phone });
            const items = Array.isArray(saved.roleShopItems) ? saved.roleShopItems : [];
            return interaction.editReply({
                content: [
                    `✅ **ขั้นที่ 1 เสร็จแล้ว** บันทึกเบอร์รับเงิน \`${maskPhone(saved.walletPhone)}\` ให้เซิร์ฟนี้แล้ว`,
                    items.length
                        ? `**ขั้นที่ 2:** กดปุ่มด้านล่างส่งแผงร้านยศใหม่เข้าห้องนี้ ปุ่มเลือกยศและเติมซองจะเปิดใช้ทันที`
                        : '**ขั้นที่ 2:** ยังไม่มีรายการยศที่ขาย ไปเพิ่มยศและราคาที่หน้าเว็บ Studio หัวข้อร้านขายยศก่อน แล้วกดปุ่มด้านล่างส่งแผงใหม่'
                ].join('\n'),
                components: [new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('meovv_setup_send_panel')
                        .setLabel('👑 ส่งแผงร้านยศใหม่เข้าห้องนี้').setStyle(ButtonStyle.Success),
                    new ButtonBuilder().setCustomId('meovv_test_panel')
                        .setLabel('🧪 กลับไปแผงโหมดทดสอบ').setStyle(ButtonStyle.Secondary)
                )]
            });
        } catch (err) {
            return interaction.editReply(`❌ ${err.message}\nกดปุ่ม **⚙️ ตั้งเบอร์รับเงิน** บนแผงร้านยศเพื่อลองใหม่ได้เลย`);
        }
    }

    if (interaction.isButton() && id === 'meovv_setup_send_panel') {
        if (!isGuildManager(interaction)) {
            return interaction.reply({ content: '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น', flags: MessageFlags.Ephemeral });
        }
        const settings = loadGuildSettings(guildId);
        const posted = await postOrUpdatePanel(interaction.channel, guildId, settings);
        return interaction.reply({
            content: posted ? '✅ วางแผงร้านยศเข้าห้องนี้แล้ว' : '✅ อัปเดตแผงร้านยศเดิมในห้องนี้แล้ว ไม่ได้โพสต์ซ้อน',
            flags: MessageFlags.Ephemeral
        });
    }

    if (interaction.isStringSelectMenu() && id === 'meovv_roleshop_pick') {
        const settings = loadGuildSettings(guildId);
        const item = (settings.roleShopItems || []).find(x => x.id === interaction.values[0]);
        if (!item) return interaction.reply({ content: '❌ ไม่พบรายการยศนี้แล้ว', flags: MessageFlags.Ephemeral });

        const bal = getGuildBalance(guildId, interaction.user.id);
        const embedColor = /^#[0-9a-fA-F]{6}$/.test(String(settings.embedColor || '')) ? settings.embedColor : (config.Color || '#e12d84');
        const embed = new EmbedBuilder()
            .setColor(embedColor)
            .setTitle(`👑 ${item.title}`)
            .setDescription(`${item.description || 'รับยศอัตโนมัติทันทีหลังชำระเงิน'}\n\n**ยศที่จะได้รับ:** <@&${item.roleId}>\n**ราคา:** \`${item.price} บาท\`\n**ยอดเงินของคุณในเซิร์ฟนี้:** \`${bal.toFixed(2)} บาท\``);

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`meovv_roleshop_buy:${item.id}`)
                .setLabel(`💳 ซื้อด้วยยอดเงิน (${item.price}฿)`)
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId(`meovv_roleshop_voucher:${item.id}`)
                .setLabel('🧧 จ่ายด้วยซองอั่งเปาทันที')
                .setStyle(ButtonStyle.Primary)
        );
        return interaction.reply({ embeds: [embed], components: [row], flags: MessageFlags.Ephemeral });
    }

    if (interaction.isButton() && id === 'meovv_guild_bal') {
        const bal = getGuildBalance(guildId, interaction.user.id);
        return interaction.reply({
            content: `👛 ยอดเงินของคุณในเซิร์ฟเวอร์ **${interaction.guild?.name || 'นี้'}**: \`${bal.toFixed(2)} บาท\``,
            flags: MessageFlags.Ephemeral
        });
    }

    if (interaction.isButton() && id === 'meovv_guild_topup') {
        return interaction.showModal(
            new ModalBuilder()
                .setCustomId('meovv_guild_topup_modal')
                .setTitle('🧧 เติมเงินซองอั่งเปา (เข้าเซิร์ฟนี้)')
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('link')
                            .setLabel('วางลิงก์ซองอั่งเปา TrueMoney')
                            .setStyle(TextInputStyle.Short)
                            .setPlaceholder('https://gift.truemoney.com/campaign/?v=...')
                            .setRequired(true)
                    )
                )
        );
    }

    if (interaction.isButton() && id.startsWith('meovv_roleshop_voucher:')) {
        const itemId = id.slice('meovv_roleshop_voucher:'.length);
        return interaction.showModal(
            new ModalBuilder()
                .setCustomId(`meovv_roleshop_voucher_modal:${itemId}`)
                .setTitle('🧧 ชำระด้วยซองอั่งเปา & รับยศทันที')
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('link')
                            .setLabel('วางลิงก์ซองอั่งเปา TrueMoney')
                            .setStyle(TextInputStyle.Short)
                            .setPlaceholder('https://gift.truemoney.com/campaign/?v=...')
                            .setRequired(true)
                    )
                )
        );
    }

    if (interaction.isModalSubmit() && id === 'meovv_guild_topup_modal') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const link = interaction.fields.getTextInputValue('link');
        const res = await redeemToGuildPhone(guildId, interaction.user, link);
        if (!res.ok) return interaction.editReply(res.error);

        if (res.settings.paymentLogChannelId) {
            await send(interaction.client, res.settings.paymentLogChannelId, {
                embeds: [
                    new EmbedBuilder()
                        .setColor(0x22c55e)
                        .setTitle('🧧 เติมเงินเข้าเซิร์ฟเวอร์สำเร็จ')
                        .setDescription(`ลูกค้า: <@${interaction.user.id}>\nจำนวนเงิน: \`${res.amount}฿\`\nผู้โอน: \`${res.payer}\``)
                        .setTimestamp()
                ]
            });
        }
        return interaction.editReply(`✅ เติมเงินสำเร็จ **+${res.amount} บาท** (เข้าเบอร์ \`${maskPhone(res.settings.walletPhone)}\`)\nยอดคงเหลือในเซิร์ฟนี้: **${res.balance.toFixed(2)} บาท**`);
    }

    if (interaction.isModalSubmit() && id.startsWith('meovv_roleshop_voucher_modal:')) {
        const itemId = id.slice('meovv_roleshop_voucher_modal:'.length);
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const link = interaction.fields.getTextInputValue('link');
        const res = await redeemToGuildPhone(guildId, interaction.user, link);
        if (!res.ok) return interaction.editReply(res.error);

        const item = (res.settings.roleShopItems || []).find(x => x.id === itemId);
        if (!item) {
            return interaction.editReply(`✅ รับซองอั่งเปา **+${res.amount} บาท** เข้ากระเป๋าเซิร์ฟแล้ว แต่ไม่พบแพ็กเกจยศนี้แล้ว (ยอดคงเหลือ ${res.balance.toFixed(2)} บาท)`);
        }
        const orderOut = await grantGuildRoleOrder(interaction, item, res.settings);
        if (!orderOut.ok) {
            return interaction.editReply(`✅ รับซองอั่งเปา **+${res.amount} บาท** เข้ากระเป๋าเซิร์ฟแล้ว (คงเหลือ ${res.balance.toFixed(2)} บาท)\n${orderOut.error}`);
        }
        if (orderOut.duplicate) {
            return interaction.editReply(`✅ รับซองอั่งเปา **+${res.amount} บาท** เข้ากระเป๋าเซิร์ฟแล้ว รายการซื้อยศเดิมทำสำเร็จไปแล้ว ไม่หักเงินซ้ำ <@&${orderOut.role.id}>\nRef: \`${orderOut.ref}\` · ยอดคงเหลือในเซิร์ฟนี้: \`${orderOut.remain.toFixed(2)} บาท\``);
        }
        return interaction.editReply(`✅ รับซองอั่งเปา **+${res.amount} บาท** และมอบยศ <@&${orderOut.role.id}> สำเร็จ!\nRef: \`${orderOut.ref}\` · ยอดคงเหลือในเซิร์ฟนี้: \`${orderOut.remain.toFixed(2)} บาท\``);
    }

    if (interaction.isButton() && id.startsWith('meovv_roleshop_buy:')) {
        const itemId = id.slice('meovv_roleshop_buy:'.length);
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const settings = loadGuildSettings(guildId);
        const item = (settings.roleShopItems || []).find(x => x.id === itemId);
        if (!item) return interaction.editReply('❌ ไม่พบรายการยศนี้แล้ว');
        // ตัวกันกดซ้ำอยู่ใน grantGuildRoleOrder ใช้ร่วมกับทางจ่ายซองอั่งเปา
        const out = await grantGuildRoleOrder(interaction, item, settings);
        if (!out.ok) return interaction.editReply(out.error);
        if (out.duplicate) {
            return interaction.editReply(`✅ รายการเดิมทำสำเร็จแล้ว ไม่หักเงินซ้ำ ได้รับยศ <@&${out.role.id}> เรียบร้อยแล้ว\nRef: \`${out.ref}\` · ยอดคงเหลือในเซิร์ฟนี้: \`${out.remain.toFixed(2)} บาท\``);
        }
        return interaction.editReply(`✅ ซื้อ **${item.title}** สำเร็จ! ได้รับยศ <@&${out.role.id}> เรียบร้อยแล้ว\nRef: \`${out.ref}\` · ยอดคงเหลือในเซิร์ฟนี้: \`${out.remain.toFixed(2)} บาท\``);
    }
}

// วางแผงร้านยศแบบไม่ซ้อน: ใช้ล็อกตัวเดียวกับชั้นบอทหลัก กดส่งพร้อมกัน
// สองทางจะได้เรียงคิวกันจริง เจอแผงเดิมของบอทตัวนี้แก้ใบล่าสุดและลบ
// ใบซ้ำของตัวเองทิ้ง แก้ใบเดิมไม่ได้ส่งใบใหม่ก่อนแล้วค่อยลบใบเก่า
// คืน true เมื่อโพสต์ใหม่จริง
let panelDedupePromise = null;
function loadPanelDedupe() {
    if (!panelDedupePromise) {
        panelDedupePromise = import('../../lib/panelDedupe.js').catch(() => null);
    }
    return panelDedupePromise;
}

async function postOrUpdatePanel(channel, guildId, settings = null) {
    if (!channel?.isTextBased?.()) return false;
    const dedupe = await loadPanelDedupe();
    const run = () => postOrUpdatePanelOnce(channel, guildId, settings, dedupe);
    return dedupe ? dedupe.sharedPanelLock().run(`${channel.id}:meovv_guild_bal`, run) : run();
}

async function postOrUpdatePanelOnce(channel, guildId, settings = null, dedupe = null) {
    const payload = RoleShopPanel(guildId, settings);
    const botUserId = channel.client?.user?.id || '';
    const markers = ['meovv_guild_bal', 'meovv_roleshop_pick', 'meovv_guild_topup'];
    const recent = await channel.messages.fetch({ limit: 100 }).catch(() => null);
    const found = recent
        ? [...recent.values()]
            .filter(m => dedupe
                ? dedupe.isBotPanelMessage(m, botUserId, markers)
                : String(m.author?.id || '') === String(botUserId))
            .sort((a, b) => (b.createdTimestamp || 0) - (a.createdTimestamp || 0))
        : [];
    if (found.length) {
        const [keeper, ...duplicates] = found;
        const editPayload = dedupe?.normalizePanelEditPayload
            ? dedupe.normalizePanelEditPayload(payload)
            : { content: null, ...payload };
        const edited = await keeper.edit(editPayload).then(() => true).catch(() => false);
        if (edited) {
            for (const duplicate of duplicates) {
                await duplicate.delete().catch(() => null);
            }
            return false;
        }
        // แก้ใบเดิมไม่ได้ ส่งใบใหม่ให้สำเร็จก่อนแล้วค่อยลบใบเก่าของบอทเอง
        await channel.send(payload);
        for (const old of found) {
            await old.delete().catch(() => null);
        }
        return true;
    }
    await channel.send(payload);
    return true;
}

module.exports = {
    RoleShopPanel,
    postOrUpdatePanel,
    Handle,
    getGuildBalance,
    maskPhone
};
