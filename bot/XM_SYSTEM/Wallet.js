const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { PAPIKACHII_VOUCHER } = require('papika-fetcher');
const config = require('../config.js');
const store = require('./XM_Store');
const { send } = require('./Shop');

const redeeming = new Set();

function voucherCode(text) {
    try {
        const url = new URL(text.trim());
        const code = url.searchParams.get('v');
        return url.protocol === 'https:' && url.hostname === 'gift.truemoney.com' && /^[A-Za-z0-9]+$/.test(code || '') ? code : null;
    } catch { return null; }
}

async function Handle(interaction) {
    if (interaction.isButton() && interaction.customId === 'xm_topup') {
        return interaction.showModal(new ModalBuilder().setCustomId('xm_wallet').setTitle('🧧 เติมผ่านทรูมันนี่อั่งเปา').addComponents(
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('link').setLabel('[ 🧧 กรอกลิงค์ซองอั่งเปา ]')
                .setStyle(TextInputStyle.Short).setPlaceholder('https://gift.truemoney.com/campaign/?v=xxxx').setRequired(true))
        ));
    }
    if (!interaction.isModalSubmit() || interaction.customId !== 'xm_wallet') return;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const code = voucherCode(interaction.fields.getTextInputValue('link'));
    if (!code) return interaction.editReply('❌ กรุณากรอกลิงค์ซองอั่งเปาให้ถูกต้อง');
    // ไม่มีเบอร์รับเงินของร้าน ปิดการรับซองเลย ห้ามส่งซองไปเบอร์ว่าง
    // หรือเดาเบอร์แทนเจ้าของ เงินต้องไม่เข้าบัญชีผิดคน
    const walletPhone = String(config.WalletPhone || '').replace(/[^0-9]/g, '');
    if (!/^0\d{9}$/.test(walletPhone) && !/^\d{13}$/.test(walletPhone)) {
        return interaction.editReply('❌ ร้านยังไม่ได้ตั้งเบอร์รับเงิน ระบบรับซองอั่งเปาปิดอยู่ชั่วคราว ติดต่อแอดมินก่อนเติมเงิน');
    }
    if (redeeming.has(code) || store.read('topups')[code]) return interaction.editReply('❌ ซองนี้ถูกใช้หรือกำลังตรวจสอบอยู่');
    redeeming.add(code);
    try {
        const res = await PAPIKACHII_VOUCHER(`https://gift.truemoney.com/campaign/?v=${code}`, walletPhone);
        const amount = Number(String(res?.amount ?? '').replace(/,/g, ''));
        if (res?.ok !== 'success' || !(amount > 0)) return await interaction.editReply(`❌ ${res?.mes_err || 'เติมเงินไม่สำเร็จ'}`);

        const userId = interaction.user.id;
        const balance = store.AddBalance(userId, amount);
        store.set('topups', code, { userId, amount, at: new Date().toISOString() });
        store.RecordWalletTx({
            userId,
            kind: 'topup',
            amount,
            balanceAfter: balance,
            ref: code,
            note: 'เติมเงินด้วยซองอั่งเปาผ่านบอท Discord'
        });

        await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x33CC66).setTitle('คุณเติมเงินสำเร็จ [ ซองอั่งเปา ]')
            .addFields({ name: '**คุณได้เติมเงิน**', value: `\`\`\` ${amount} THB \`\`\`` }, { name: '**ยอดเงินคงเหลือ**', value: `\`\`\` ${balance} THB \`\`\`` })
            .setThumbnail(interaction.user.displayAvatarURL())] });
        if (config.Role_Topup_ID) await interaction.member?.roles.add(config.Role_Topup_ID).catch(() => null);

        const payer = String(res.name_owner || 'ไม่พบชื่อ').replace(/^(Mr|Mrs|Ms|Dr|นางสาว|นาย|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.)\s*/i, '').trim().split(' ')[0];
        await send(interaction.client, config.Channel_Topup, { embeds: [new EmbedBuilder().setColor(0x33CC66).setTitle('เติมเงินสำเร็จ [ ซองอั่งเปา ]')
            .setDescription(`**คุณลูกค้า :** <@${userId}>\n**จำนวนเงิน :** \`\`${amount} บาท\`\`\n**ผ่านวอเลต :** \`\`ซองอั่งเปา\`\`\n**ชำระโดย :** \`\`${payer}\`\``)
            .setThumbnail(interaction.user.displayAvatarURL()).setTimestamp()] });
    } catch (error) {
        console.error('Wallet', error);
        await interaction.editReply('⚠️ ตรวจสอบซองไม่ได้ กรุณาติดต่อแอดมินพร้อมลิงค์ซอง');
    } finally {
        redeeming.delete(code);
    }
}

module.exports = { Handle, voucherCode };
