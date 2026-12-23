const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const config = require('../config.js');
const store = require('./XM_Store');
const { send } = require('./Shop');
const { topupRefForCode } = require('../../lib/orderRef.cjs');
const { grantRolesInGuild } = require('./mainGuildRole');
const DATA_DIR = require('../dataDir.js').resolveDataDir();

function voucherCode(text) {
    try {
        const url = new URL(text.trim());
        const code = url.searchParams.get('v');
        return url.protocol === 'https:' && url.hostname === 'gift.truemoney.com' && /^[A-Za-z0-9]{6,64}$/.test(code || '') ? code : null;
    } catch { return null; }
}

async function Handle(interaction) {
    if (interaction.isButton() && interaction.customId === 'xm_topup') {
        return interaction.showModal(new ModalBuilder().setCustomId('xm_wallet').setTitle('🧧 เติมผ่านทรูมันนี่อั่งเปา').addComponents(
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('link').setLabel('[ 🧧 กรอกลิงก์ซองอั่งเปา ]')
                .setStyle(TextInputStyle.Short).setPlaceholder('https://gift.truemoney.com/campaign/?v=xxxx').setRequired(true))
        ));
    }
    if (!interaction.isModalSubmit() || interaction.customId !== 'xm_wallet') return;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const link = interaction.fields.getTextInputValue('link');
    const code = voucherCode(link);
    if (!code) return interaction.editReply('❌ กรอกลิงก์ซองอั่งเปาให้ถูกหน่อย');
    // ไม่มีเบอร์มือถือรับเงินของร้าน ปิดการรับซองเลย ห้ามส่งซองไปเบอร์ว่าง
    // เลขพร้อมเพย์บัตรประชาชน หรือเดาเบอร์แทนเจ้าของ เงินต้องเข้าบัญชีเจ้าของร้านเท่านั้น
    const walletPhone = String(config.WalletPhone || '').replace(/[^0-9]/g, '');
    if (!/^0[689]\d{8}$/.test(walletPhone) || walletPhone === '0800000000') {
        return interaction.editReply('❌ ร้านยังไม่ได้ตั้งเบอร์มือถือรับเงิน รับซองอั่งเปาปิดอยู่ ซองของคุณยังไม่ถูกใช้ ทักแอดมินก่อนเติมเงิน');
    }
    const userId = interaction.user.id;
    // รายการเก่าบันทึกคีย์ด้วยรหัสซองจริงไว้ ใช้คีย์เดิมต่อกันเติมซ้ำ
    // รายการใหม่ใช้แฮชจากตัวรับซองกลาง รหัสซองจริงไม่ลงประวัติเงินอีก
    const legacyTx = store.FindWalletTx(`topup:${code}`);

    // ตัวรับซองกลางตัวเดียวกับเว็บ: จองซองในฐานก่อนแตะผู้ให้บริการ
    // กดพร้อมกันเว็บ/Discord มีผู้ชนะคนเดียว ซองเดิมใช้ข้ามวัตถุประสงค์ไม่ได้
    let redeemed;
    try {
        const { redeemTrueMoneyVoucher } = await import('../../lib/voucher.js');
        redeemed = await redeemTrueMoneyVoucher(DATA_DIR, link, walletPhone, {
            source: 'discord_wallet_topup', discordUserId: userId
        });
    } catch (error) {
        console.error('Wallet voucher', error?.message || error);
        return interaction.editReply('⚠️ เช็กซองไม่ได้ กดเติมซองเดิมอีกทีหรือทักแอดมินพร้อมเวลาที่กดเติม');
    }
    if (!redeemed.ok) return interaction.editReply(`❌ ${redeemed.error}`);

    const amount = redeemed.amount;
    const payer = redeemed.payer || 'ไม่ระบุชื่อ';
    // คีย์กันเติมซ้ำใช้คีย์ซองเดียวกับเว็บ (แฮชของรหัสซอง) เติมเว็บแล้วมากด Discord
    // หรือกลับกัน ยอดเข้าแค่รอบเดียว รายการเก่าที่ใช้รหัสจริงคงคีย์เดิมไว้
    const idemCode = legacyTx ? code : redeemed.code;
    const topupRef = String(legacyTx?.ref || '').trim()
        || String(store.FindWalletTx(`topup:${redeemed.code}`)?.ref || '').trim()
        || topupRefForCode(idemCode);
    let credited;
    try {
        credited = store.AddBalanceDetailed(userId, amount, {
            kind: 'topup', ref: topupRef,
            note: 'เติมเงินด้วยซองอั่งเปาผ่านบอท Discord',
            idempotencyKey: `topup:${idemCode}`
        });
    } catch (error) {
        if (error.code === 'WALLET_IDEMPOTENCY_CONFLICT') {
            return interaction.editReply('❌ ซองนี้ใช้ไปแล้ว ไม่ได้เติมเงินซ้ำ');
        }
        console.error('Wallet topup credit', error?.message || error);
        return interaction.editReply('⚠️ รับซองไว้แล้วแต่เติมเข้ากระเป๋าไม่จบ กดเติมซองเดิมอีกทีหรือทักแอดมิน');
    }
    const balance = credited.currentBalance;
    const duplicate = Boolean(redeemed.duplicate && credited.duplicate);

    // ยศเติมเงินมอบในเซิร์ฟหลักของร้าน ไม่ใช่เซิร์ฟที่กดปุ่มมา
    // ไม่ได้ตั้งเซิร์ฟหลักไว้ ค่อยมอบในเซิร์ฟปัจจุบันแบบเดิม
    let roleLine = '';
    if (config.Role_Topup_ID) {
        const mainGuildId = String(config.MainGuildId || '').trim();
        if (/^\d{15,22}$/.test(mainGuildId)) {
            const out = await grantRolesInGuild(
                interaction.client, mainGuildId, userId,
                [{ roleId: config.Role_Topup_ID, title: 'เติมเงิน' }],
                `meovvverse topup ${topupRef}`
            ).catch(() => null);
            if (out?.granted.length || out?.already.length) {
                roleLine = `\n👑 ได้ยศเติมเงินในเซิร์ฟหลัก${out.guildName ? ` ${out.guildName}` : ''}แล้ว`;
            } else if (out?.pending.length || out?.blocked.length) {
                roleLine = `\n⏳ ยศเติมเงินในเซิร์ฟหลักยังมอบไม่ได้: ${(out.pending[0] || out.blocked[0]).reason}`;
            }
        } else {
            await interaction.member?.roles.add(config.Role_Topup_ID).catch(() => null);
        }
    }

    await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x33CC66)
        .setTitle(duplicate ? 'ซองนี้เติมเข้ากระเป๋าไปแล้ว [ ซองอั่งเปา ]' : 'คุณเติมเงินสำเร็จ [ ซองอั่งเปา ]')
        .setDescription(duplicate
            ? `เงินเข้าจริงตั้งแต่รอบก่อนแล้ว ไม่ได้เติมซ้ำ${roleLine}`
            : `เงินเข้าจริงแล้ว ใช้ซื้อของในร้านได้เลย${roleLine}`)
        .addFields(
            { name: '**คุณได้เติมเงิน**', value: `\`\`\` ${amount} THB \`\`\`` },
            { name: '**ยอดเงินคงเหลือ**', value: `\`\`\` ${balance} THB \`\`\`` },
            { name: '**เลขรายการเติมเงิน**', value: `\`${topupRef}\`` }
        )
        .setThumbnail(interaction.user.displayAvatarURL())] });

    if (!duplicate) {
        await send(interaction.client, config.Channel_Topup, { embeds: [new EmbedBuilder().setColor(0x33CC66).setTitle('เติมเงินสำเร็จ [ ซองอั่งเปา ]')
            .setDescription(`**คุณลูกค้า :** <@${userId}>\n**จำนวนเงิน :** \`\`${amount} บาท\`\`\n**ผ่านวอเลต :** \`\`ซองอั่งเปา\`\`\n**จ่ายโดย :** \`\`${payer}\`\`\n**เลขรายการเติมเงิน :** \`\`${topupRef}\`\``)
            .setThumbnail(interaction.user.displayAvatarURL()).setTimestamp()] });
    }
}

module.exports = { Handle, voucherCode };
