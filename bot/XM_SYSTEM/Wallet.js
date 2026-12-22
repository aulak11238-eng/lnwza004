const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { PAPIKACHII_VOUCHER } = require('papika-fetcher');
const config = require('../config.js');
const store = require('./XM_Store');
const { send } = require('./Shop');
const { topupRefForCode } = require('../../lib/orderRef.cjs');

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
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('link').setLabel('[ 🧧 กรอกลิงก์ซองอั่งเปา ]')
                .setStyle(TextInputStyle.Short).setPlaceholder('https://gift.truemoney.com/campaign/?v=xxxx').setRequired(true))
        ));
    }
    if (!interaction.isModalSubmit() || interaction.customId !== 'xm_wallet') return;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const code = voucherCode(interaction.fields.getTextInputValue('link'));
    if (!code) return interaction.editReply('❌ กรอกลิงก์ซองอั่งเปาให้ถูกหน่อย');
    // ไม่มีเบอร์รับเงินของร้าน ปิดการรับซองเลย ห้ามส่งซองไปเบอร์ว่าง
    // หรือเดาเบอร์แทนเจ้าของ เงินต้องไม่เข้าบัญชีผิดคน
    const walletPhone = String(config.WalletPhone || '').replace(/[^0-9]/g, '');
    if (!/^0\d{9}$/.test(walletPhone) && !/^\d{13}$/.test(walletPhone)) {
        return interaction.editReply('❌ ร้านยังไม่ได้ตั้งเบอร์รับเงิน รับซองอั่งเปาปิดอยู่ ทักแอดมินก่อนเติมเงิน');
    }
    const userId = interaction.user.id;
    // เลขรายการเติมเงินเลขเดียวทั้งลูกค้า ห้องแจ้งเตือน และประวัติแอดมิน
    // ซองใบเดิมได้เลขเดิม รายการเก่าที่มีเลขของมันอยู่แล้วใช้เลขเดิมต่อ
    const topupRef = String(store.FindWalletTx(`topup:${code}`)?.ref || '').trim() || topupRefForCode(code);
    // จองซองในฐานข้อมูลก่อนแตะผู้ให้บริการ กดพร้อมกันจากเว็บ/บอทมีผู้ชนะคนเดียว
    // ซองที่รับสำเร็จแล้วกดซ้ำจะได้ยอดเดิมกลับมาเติมต่อ ไม่รับซองซ้ำและไม่เข้าเงินสองรอบ
    let claimed;
    try {
        if (!store.GetVoucherClaim(code)) {
            const legacy = store.read('topups')[code];
            const legacyAmount = Number(legacy?.amount);
            if (legacy && legacyAmount > 0) {
                store.CompleteVoucherClaim({
                    code, amountSatang: Math.round(legacyAmount * 100),
                    payer: legacy.payer || '', source: legacy.source || 'legacy_topups',
                    orderRef: legacy.orderRef || '',
                    discordUserId: legacy.discordUserId || legacy.userId || ''
                });
            } else {
                const tx = store.FindWalletTx(`topup:${code}`);
                if (tx && tx.amount > 0) {
                    store.CompleteVoucherClaim({
                        code, amountSatang: tx.amountSatang,
                        source: 'legacy_wallet_tx', discordUserId: tx.discordUserId
                    });
                }
            }
        }
        claimed = store.ClaimVoucher({ code, source: 'discord_wallet_topup', discordUserId: userId });
    } catch (error) {
        console.error('Wallet claim', error);
        return interaction.editReply('⚠️ เช็กซองไม่ได้ ลองอีกทีหรือทักแอดมิน');
    }
    if (claimed.state === 'in_progress') {
        return interaction.editReply('⏳ กำลังเช็กซองนี้อยู่ รอสักครู่แล้วเช็กยอดกระเป๋า');
    }
    if (claimed.state === 'stuck') {
        return interaction.editReply('⚠️ ซองนี้ค้างตรวจจากรอบก่อน ทีมงานต้องเช็กยอดให้ก่อน ทักแอดมินพร้อมเวลาที่กดเติมหน่อย');
    }
    if (claimed.state === 'redeemed') {
        const ownerId = String(claimed.claim.discordUserId || '');
        if ((ownerId && ownerId !== userId) || claimed.claim.orderRef || !(claimed.claim.amount > 0)) {
            return interaction.editReply('❌ ซองนี้ใช้ไปแล้ว');
        }
        try {
            const credited = store.AddBalanceDetailed(userId, claimed.claim.amount, {
                kind: 'topup', ref: topupRef,
                note: 'เติมเงินด้วยซองอั่งเปาผ่านบอท Discord',
                idempotencyKey: `topup:${code}`
            });
            return interaction.editReply(
                `🧧 ซองนี้เติมเข้ากระเป๋าไปแล้ว ฿${claimed.claim.amount} ยอดคงเหลือ ฿${credited.currentBalance} ไม่ได้เติมซ้ำ\nเลขรายการเติมเงิน: \`${topupRef}\``
            );
        } catch (error) {
            if (error.code === 'WALLET_IDEMPOTENCY_CONFLICT') {
                return interaction.editReply('❌ ซองนี้ใช้ไปแล้ว');
            }
            console.error('Wallet topup retry', error);
            return interaction.editReply('⚠️ รับซองไว้แล้วแต่เติมเข้ากระเป๋าไม่จบ กดเติมซองเดิมอีกทีหรือทักแอดมิน');
        }
    }

    try {
        const res = await PAPIKACHII_VOUCHER(`https://gift.truemoney.com/campaign/?v=${code}`, walletPhone);
        const amount = Number(String(res?.amount ?? '').replace(/,/g, ''));
        if (res?.ok !== 'success' || !(amount > 0)) {
            store.ReleaseVoucherClaim(code, { stuck: claimed.tookOver });
            return await interaction.editReply(claimed.tookOver
                ? '⚠️ ซองนี้ค้างตรวจจากรอบก่อน ทีมงานต้องเช็กยอดให้ก่อน ทักแอดมินพร้อมเวลาที่กดเติมหน่อย'
                : `❌ ${res?.mes_err || 'เติมเงินไม่สำเร็จ'}`);
        }

        const payer = String(res.name_owner || 'ไม่พบชื่อ').replace(/^(Mr|Mrs|Ms|Dr|นางสาว|นาย|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.)\s*/i, '').trim().split(' ')[0];
        // บันทึกยอดที่รับสำเร็จลงฐานก่อนเติมกระเป๋า ขั้นเติมพังกลางทางกดซองเดิมเติมต่อได้
        store.CompleteVoucherClaim({
            code, amountSatang: Math.round(amount * 100), payer,
            source: 'discord_wallet_topup', discordUserId: userId
        });
        const credited = store.AddBalanceDetailed(userId, amount, {
            kind: 'topup', ref: topupRef,
            note: 'เติมเงินด้วยซองอั่งเปาผ่านบอท Discord',
            idempotencyKey: `topup:${code}`
        });
        const balance = credited.currentBalance;
        try { store.set('topups', code, { userId, discordUserId: userId, amount, payer, ref: topupRef, at: new Date().toISOString() }); } catch {}
        store.RecordWalletTx({
            userId,
            kind: 'topup',
            amount,
            balanceAfter: credited.resultBalance,
            ref: topupRef,
            note: 'เติมเงินด้วยซองอั่งเปาผ่านบอท Discord',
            idempotencyKey: `topup:${code}`
        });

        await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x33CC66).setTitle('คุณเติมเงินสำเร็จ [ ซองอั่งเปา ]')
            .addFields({ name: '**คุณได้เติมเงิน**', value: `\`\`\` ${amount} THB \`\`\`` }, { name: '**ยอดเงินคงเหลือ**', value: `\`\`\` ${balance} THB \`\`\`` }, { name: '**เลขรายการเติมเงิน**', value: `\`${topupRef}\`` })
            .setThumbnail(interaction.user.displayAvatarURL())] });
        if (config.Role_Topup_ID) await interaction.member?.roles.add(config.Role_Topup_ID).catch(() => null);

        await send(interaction.client, config.Channel_Topup, { embeds: [new EmbedBuilder().setColor(0x33CC66).setTitle('เติมเงินสำเร็จ [ ซองอั่งเปา ]')
            .setDescription(`**คุณลูกค้า :** <@${userId}>\n**จำนวนเงิน :** \`\`${amount} บาท\`\`\n**ผ่านวอเลต :** \`\`ซองอั่งเปา\`\`\n**จ่ายโดย :** \`\`${payer}\`\`\n**เลขรายการเติมเงิน :** \`\`${topupRef}\`\``)
            .setThumbnail(interaction.user.displayAvatarURL()).setTimestamp()] });
    } catch (error) {
        // รับซองสำเร็จและบันทึกยอดแล้วแต่ขั้นหลังพัง อย่าปล่อยการจองทิ้ง
        // กดซองเดิมซ้ำจะเติมต่อจากยอดที่บันทึกไว้
        try {
            if (store.GetVoucherClaim(code)?.status === 'claimed') {
                store.ReleaseVoucherClaim(code, { stuck: claimed.tookOver });
            }
        } catch {}
        console.error('Wallet', error);
        await interaction.editReply('⚠️ เช็กซองไม่ได้ กดเติมซองเดิมอีกทีหรือทักแอดมินพร้อมเวลาที่กดเติม');
    }
}

module.exports = { Handle, voucherCode };
