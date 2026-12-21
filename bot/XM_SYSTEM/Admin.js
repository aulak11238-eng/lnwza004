const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, UserSelectMenuBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } = require('discord.js');
const config = require('../config.js');
const store = require('./XM_Store');
const { send } = require('./Shop');

const ephemeral = MessageFlags.Ephemeral;
const isAdmin = id => [].concat(config.AdminID).map(String).includes(id);
const LABEL = { add: 'เติมเงิน', del: 'ลดเงิน', check: 'เช็คเงิน' };

const picker = mode => new ActionRowBuilder().addComponents(
    new UserSelectMenuBuilder().setCustomId(`adm_user:${mode}`).setPlaceholder(`︲เลือกลูกค้าเพื่อ${LABEL[mode]}︲`));

async function Handle(interaction) {
    const isCommand = interaction.isChatInputCommand() && interaction.commandName === 'add_point';
    const id = interaction.customId || '';
    if (!isCommand && !id.startsWith('adm_')) return;
    if (!isAdmin(interaction.user.id)) return interaction.reply({ content: '❌ คำสั่งสำหรับแอดมินเท่านั้น', flags: ephemeral });

    if (isCommand) {
        return interaction.reply({
            content: '``🍀`` ตั้งค่าการเงินลูกค้า',
            components: [picker('add'), new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('adm_mode:check').setLabel('เช็คยอดเงินลูกค้า').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('adm_mode:del').setLabel('ลดยอดเงินลูกค้า').setStyle(ButtonStyle.Danger))],
            flags: ephemeral
        });
    }
    const [kind, mode, target] = id.split(':');
    if (!LABEL[mode]) return interaction.reply({ content: 'เมนูนี้ใช้ไม่ได้แล้ว เปิดแผงจัดการเงินใหม่นะ', flags: ephemeral });
    if (kind === 'adm_mode') {
        const payload = { content: `เลือกสมาชิกเพื่อ${LABEL[mode]}`, components: [picker(mode)] };
        return interaction.message
            ? interaction.update(payload).catch(() => interaction.reply({ ...payload, flags: ephemeral }))
            : interaction.reply({ ...payload, flags: ephemeral });
    }
    if (kind === 'adm_user') {
        const userId = interaction.values[0];
        const member = await interaction.guild?.members.fetch(userId).catch(() => null);
        if (!member || member.user?.bot) {
            return interaction.reply({ content: 'สมาชิกที่เลือกไม่ได้อยู่ในเซิร์ฟเวอร์นี้ หรือเป็นบอท ทำรายการให้ไม่ได้', flags: ephemeral });
        }
        if (mode === 'check') return interaction.reply({ content: `\`👛\` <@${userId}> คงเหลือ ${store.GetBalance(userId).toFixed(2)} บาท`, flags: ephemeral });
        return interaction.showModal(new ModalBuilder().setCustomId(`adm_submit:${mode}:${userId}`).setTitle(`${LABEL[mode]}ลูกค้า`).addComponents(
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('amount').setLabel('จำนวนเงิน (เช่น 10.00)').setStyle(TextInputStyle.Short).setRequired(true))));
    }
    if (kind === 'adm_submit') {
        const member = /^\d{15,22}$/.test(String(target || ''))
            ? await interaction.guild?.members.fetch(target).catch(() => null) : null;
        if (!member || member.user?.bot) {
            return interaction.reply({ content: 'ไม่พบสมาชิกคนนี้ในเซิร์ฟเวอร์ ทำรายการให้ไม่ได้', flags: ephemeral });
        }
        await interaction.deferReply({ flags: ephemeral });
        const text = interaction.fields.getTextInputValue('amount').trim();
        const amount = Number(text);
        if (!/^\d+(\.\d{1,2})?$/.test(text) || !(amount > 0)) return interaction.editReply('```❌ กรุณาระบุตัวเลขที่มากกว่า 0```');
        // เลขรายการของ Discord เป็นเลขอ้างอิงประจำการกดยืนยันครั้งนี้
        // ส่งซ้ำ/กดซ้ำรายการเดิม ยอดไม่ขยับอีกและโชว์ผลเดิม
        const requestRef = `BOT-${interaction.id}`;
        const adjustKey = `admin-adjust:${requestRef}`;
        let nextBalance = 0;
        let duplicate = false;
        try {
            if (mode === 'add') {
                const credited = store.AddBalanceDetailed(target, amount, {
                    kind: 'admin_credit', ref: requestRef,
                    note: `แอดมินเพิ่มเงินผ่านบอท Discord (โดย ${interaction.user.username})`,
                    idempotencyKey: adjustKey
                });
                nextBalance = credited.resultBalance;
                duplicate = credited.duplicate;
                store.RecordWalletTx({
                    userId: target,
                    kind: 'admin_credit',
                    amount,
                    balanceAfter: nextBalance,
                    ref: requestRef,
                    note: `แอดมินเพิ่มเงินผ่านบอท Discord (โดย ${interaction.user.username})`,
                    idempotencyKey: adjustKey
                });
            } else {
                const debited = store.DeductBalanceDetailed(target, amount, {
                    kind: 'admin_debit', ref: requestRef,
                    note: `แอดมินหักเงินผ่านบอท Discord (โดย ${interaction.user.username})`,
                    idempotencyKey: adjustKey
                });
                if (!debited.ok) return interaction.editReply('```❌ ยอดเงินลูกค้าไม่พอให้ลด```');
                nextBalance = debited.resultBalance;
                duplicate = debited.duplicate;
                store.RecordWalletTx({
                    userId: target,
                    kind: 'admin_debit',
                    amount: -amount,
                    balanceAfter: nextBalance,
                    ref: requestRef,
                    note: `แอดมินหักเงินผ่านบอท Discord (โดย ${interaction.user.username})`,
                    idempotencyKey: adjustKey
                });
            }
        } catch (error) {
            if (error.code === 'WALLET_IDEMPOTENCY_CONFLICT') {
                return interaction.editReply('❌ เลขอ้างอิงนี้เคยใช้กับรายการปรับยอดอื่นแล้ว กรุณาเปิดแผงจัดการเงินใหม่');
            }
            throw error;
        }

        const embed = new EmbedBuilder().setColor(0x33CC66)
            .setTitle(duplicate
                ? 'รายการนี้บันทึกไปแล้ว [ ไม่ได้ปรับซ้ำ ]'
                : (mode === 'add' ? 'เติมเงินสำเร็จ [ ผ่านแอดมิน ]' : 'หักยอดเงินสำเร็จ [ โดยแอดมิน ]'))
            .setDescription(`**ผู้ใช้ :** <@${target}>\n**จำนวนเงิน :** \`\`${amount.toFixed(2)} บาท\`\`\n**ยอดเงินคงเหลือ :** \`\`${nextBalance.toFixed(2)} บาท\`\`\n**เลขอ้างอิง :** \`\`${requestRef}\`\``)
            .setTimestamp();
        await interaction.editReply({ embeds: [embed] });
        if (!duplicate) {
            const user = await interaction.client.users.fetch(target).catch(() => null);
            await user?.send({ embeds: [embed] }).catch(() => null);
            await send(interaction.client, config.Channel_Topup, { embeds: [embed] });
        }
    }
}

module.exports = { Handle, isAdmin };
