const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, MessageFlags } = require('discord.js');
const config = require('../config.js');
const store = require('./XM_Store');
const { CreateOrder, SubmitOrder, CheckOrder } = require('./XM_Order');
const { SearchProducts, GetProduct, salePrice } = require('../XM_API/XM_GetProduct');
const { GetApiBalance } = require('../XM_API/XM_Balance');
const EM = require('../XM_EM/Emded');

const ephemeral = MessageFlags.Ephemeral;
const buying = new Set();

const send = async (client, channelId, payload) => {
    if (!channelId) return null;
    const channel = await client.channels.fetch(channelId).catch(() => null);
    // ห้องกฎกติกาไม่ใช่ห้องแจ้งเตือนออเดอร์ ค่าห้องรวมเก่าชี้ห้องนั้น
    // อยู่ก็ห้ามลงออเดอร์ไปห้องกฎ บันทึกเหตุผลแทนการส่งผิดห้องเงียบ ๆ
    if (channel && /กฎ|กติกา|ระเบียบ|\brules?\b/i.test(String(channel.name || ''))) {
        console.warn('แจ้งออเดอร์ไม่ได้: ห้องปลายทางที่ตั้งไว้เป็นห้องกฎกติกา ตั้งห้องแจ้งเตือนให้ถูกก่อน');
        return null;
    }
    return channel?.send({ ...payload, allowedMentions: { parse: [] } }).catch(e => (console.error('ส่งห้องไม่ได้', e.message), null));
};

async function Deliver(client, order) {
    const user = await client.users.fetch(order.userId).catch(() => null);
    const text = order.status === 'success'
        ? `\`🎁\` **${order.name}**\n${order.gifts.join('\n')}\n︲${order.ref}`
        : `\`❌\` สั่งซื้อ **${order.name}** ไม่สำเร็จ คืนเงิน ${order.price} บาทแล้ว\n︲${order.ref}`;
    const dm = await user?.send(text).catch(() => null);
    if (!dm) {
        order.dmFailed = true;
        store.set(order.status === 'success' ? 'orders_success' : 'orders_failed', order.ref, order);
    }
    if (order.channelId && order.messageId) {
        const channel = await client.channels.fetch(order.channelId).catch(() => null);
        const edited = await channel?.messages.edit(order.messageId, { embeds: [EM.StatusEmbed(order)] }).catch(() => null);
        // ข้อความสถานะใบเก่าแบบ embed แก้เป็น V2 ตรง ๆ ไม่ได้ ตัวแก้
        // ส่งใบใหม่แทนและลบใบเก่า ต้องจำเลขใบใหม่ไว้แก้ครั้งต่อไป
        if (edited?.id && String(edited.id) !== String(order.messageId)) {
            order.messageId = edited.id;
            store.set(order.status === 'success' ? 'orders_success' : 'orders_failed', order.ref, order);
        }
    }
    await send(client, config.Channel_Order_Admin, {
        embeds: [EM.AdminOrderEmbed(order, store.GetBalance(order.userId), await GetApiBalance())]
    });
}

async function Buy(interaction) {
    const [, shownPrice, ...rest] = interaction.customId.split(':');
    const userId = interaction.user.id;
    await interaction.deferReply({ flags: ephemeral });
    if (buying.has(userId)) return interaction.editReply('```⏳ มีรายการกำลังทำอยู่ รอสักครู่```');
    buying.add(userId);
    try {
        const product = await GetProduct(rest.join(':'));
        if (!product.available || !(Number(product.price) > 0)) return await interaction.editReply('```❌ สินค้านี้ยังไม่เปิดขาย```');
        const price = salePrice(product.price);
        if (price !== Number(shownPrice)) return await interaction.editReply({ content: '```⚠️ ราคาเปลี่ยน เช็กแล้วกดซื้ออีกที```', ...EM.ProductView(product) });

        const order = CreateOrder({ userId, username: interaction.user.username, product, price });
        if (!order) return await interaction.editReply(`\`\`\`❌ ยอดเงินไม่พอ (ราคา ${price} บาท / มี ${store.GetBalance(userId).toFixed(2)} บาท)\`\`\``);

        await interaction.editReply('```⏳ กำลังทำอยู่ รอรับลิงก์ทาง DM ได้เลย (เปิดรับข้อความส่วนตัวไว้ด้วยนะ)```');
        const message = await send(interaction.client, config.Channel_Order_Customer, { embeds: [EM.StatusEmbed(order)] });
        if (message) {
            Object.assign(order, { channelId: message.channelId, messageId: message.id });
            store.set('orders_pending', order.ref, order);
        }
        const done = await SubmitOrder(order);
        if (done) {
            await Deliver(interaction.client, done);
            // ข้อความเฉพาะตัวต้องตรงผลสุดท้าย ไม่ค้าง "กำลังทำอยู่"
            // ทั้งที่ข้อความสาธารณะเปลี่ยนเป็นสำเร็จ/ไม่สำเร็จไปแล้ว
            await interaction.editReply(done.status === 'success'
                ? `\`\`\`✅ สั่งซื้อสำเร็จ เลขออเดอร์ ${done.ref} ตรวจของที่ส่งทาง DM ได้เลย\`\`\``
                : `\`\`\`❌ สั่งซื้อไม่สำเร็จ คืนเงิน ${done.price} บาทแล้ว เลขออเดอร์ ${done.ref}\`\`\``
            ).catch(() => null);
        }
    } finally {
        buying.delete(userId);
    }
}

async function Handle(interaction) {
    const id = interaction.customId;
    if (interaction.isStringSelectMenu() && id === 'xm_home') {
        await interaction.showModal(new ModalBuilder().setCustomId('xm_search').setTitle('ค้นหาสินค้า').addComponents(
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('q').setLabel('ชื่อไทย / อังกฤษ / ลิ้งค์ Discord')
                .setStyle(TextInputStyle.Short).setMaxLength(200).setRequired(true))
        ));
        return interaction.message.edit({ components: EM.HomeRows() }).catch(() => null);
    }
    if (interaction.isModalSubmit() && id === 'xm_search') {
        await interaction.deferReply({ flags: ephemeral });
        const q = interaction.fields.getTextInputValue('q').trim();
        const products = await SearchProducts(q);
        return interaction.editReply(products.length ? EM.SearchResult(q, products) : '❌ ไม่พบสินค้า');
    }
    if (interaction.isStringSelectMenu() && id === 'xm_pick') {
        await interaction.deferUpdate();
        if (interaction.values[0] === 'reset') return interaction.editReply({ components: interaction.message.components });
        return interaction.followUp({ ...EM.ProductView(await GetProduct(interaction.values[0])), flags: ephemeral });
    }
    if (interaction.isButton() && id.startsWith('xm_buy:')) return Buy(interaction);
    if (interaction.isButton() && id === 'xm_balance') {
        return interaction.reply({ embeds: [EM.BalanceEmbed(interaction.user, store.GetBalance(interaction.user.id))], flags: ephemeral });
    }
}

let running = false;
async function Reconcile(bot) {
    if (running) return;
    running = true;
    try {
        for (const order of Object.values(store.read('orders_pending'))) {
            if (Date.now() - order.createdAt < 90000) continue;
            const done = await CheckOrder(order);
            if (done) { await Deliver(bot, done); continue; }
            // ค้างเกิน 15 นาที: บอกสถานะจริงบนข้อความสาธารณะครั้งเดียว
            // และแจ้งห้องแอดมิน ไม่ปล่อยให้ค้าง "กำลังทำอยู่" โดยไม่มีใครรู้
            if (Date.now() - order.createdAt > 15 * 60 * 1000 && !order.staleNotified) {
                order.staleNotified = true;
                store.set('orders_pending', order.ref, order);
                if (order.channelId && order.messageId) {
                    const channel = await bot.channels.fetch(order.channelId).catch(() => null);
                    const edited = await channel?.messages.edit(order.messageId, {
                        embeds: [EM.StatusEmbed({ ...order, status: 'stale' })]
                    }).catch(() => null);
                    if (edited?.id && String(edited.id) !== String(order.messageId)) {
                        order.messageId = edited.id;
                        store.set('orders_pending', order.ref, order);
                    }
                }
                await send(bot, config.Channel_Order_Admin, {
                    content: `⏳ ออเดอร์ \`${order.ref}\` ค้างรอปลายทางเกิน 15 นาที ลูกค้า <@${order.discordUserId || order.userId}> ทีมงานตรวจให้หน่อย`
                });
            }
        }
    } catch (error) {
        console.error('Reconcile', error);
    } finally {
        running = false;
    }
}

module.exports = { Handle, Reconcile, send };
