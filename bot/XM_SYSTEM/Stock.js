const fs = require('fs');
const path = require('path');
const { ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } = require('discord.js');
const config = require('../config.json');
const store = require('./XM_Store');
const { send } = require('./Shop');

const STOCK_FILE = path.join(__dirname, '../XM_DATA/stock.json');
const buying = new Set();

function readStock() {
    try {
        if (fs.existsSync(STOCK_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(STOCK_FILE, 'utf8'));
            if (Array.isArray(parsed)) return parsed;
        }
    } catch {}
    return [];
}

function writeStock(list) {
    fs.writeFileSync(STOCK_FILE + '.tmp', JSON.stringify(list, null, 2));
    fs.renameSync(STOCK_FILE + '.tmp', STOCK_FILE);
}

function StockPanel() {
    const items = readStock();
    const embed = new EmbedBuilder()
        .setColor(config.Color || '#e12d84')
        .setTitle('📦 ร้านค้าสต็อกดิจิทัล & ยศ VIP (อัตโนมัติ 24 ชม.)')
        .setDescription(items.length
            ? items.map(p => `• **${p.title}** — \`${p.price}฿\` (${p.unlimited ? 'พร้อมส่ง' : `เหลือ ${Array.isArray(p.items) ? p.items.length : 0} ชิ้น`})`).join('\n')
            : 'ยังไม่มีสินค้าในสต็อก กรุณาเพิ่มผ่านหน้า Studio');

    const row = items.length ? new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId('xm_stock_pick')
            .setPlaceholder('เลือกสินค้าที่ต้องการสั่งซื้อ')
            .addOptions(items.slice(0, 25).map(p => ({
                label: `${p.title} (${p.price}฿)`.slice(0, 100),
                value: p.id,
                description: (p.unlimited ? 'พร้อมบริการ' : `คงเหลือ ${Array.isArray(p.items) ? p.items.length : 0} ชิ้น`).slice(0, 100)
            })))
    ) : null;

    return { embeds: [embed], components: row ? [row] : [] };
}

async function Handle(interaction) {
    const id = interaction.customId || '';
    if (interaction.isStringSelectMenu() && id === 'xm_stock_pick') {
        const prod = readStock().find(x => x.id === interaction.values[0]);
        if (!prod) return interaction.reply({ content: '❌ ไม่พบสินค้านี้แล้ว', flags: MessageFlags.Ephemeral });
        const count = prod.unlimited ? 'พร้อมให้บริการ' : `${Array.isArray(prod.items) ? prod.items.length : 0} ชิ้น`;
        const embed = new EmbedBuilder()
            .setColor(config.Color || '#e12d84')
            .setTitle(prod.title)
            .setDescription(`${prod.description || '-'}\n\n**ราคา:** \`${prod.price} บาท\`\n**สถานะ:** \`${count}\``);
        const btn = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`xm_stock_buy:${prod.id}`).setLabel(`ซื้อทันที (${prod.price}฿)`).setStyle(ButtonStyle.Success)
        );
        return interaction.reply({ embeds: [embed], components: [btn], flags: MessageFlags.Ephemeral });
    }

    if (interaction.isButton() && id.startsWith('xm_stock_buy:')) {
        const prodId = id.slice('xm_stock_buy:'.length);
        const userId = interaction.user.id;
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (buying.has(userId)) return interaction.editReply('⏳ กำลังทำรายการอยู่ กรุณารอสักครู่');
        buying.add(userId);
        try {
            const list = readStock();
            const prod = list.find(x => x.id === prodId);
            if (!prod) return await interaction.editReply('❌ ไม่พบสินค้านี้แล้ว');
            if (!prod.unlimited && (!Array.isArray(prod.items) || prod.items.length === 0)) {
                return await interaction.editReply('❌ สินค้านี้หมดสต็อกชั่วคราว');
            }
            const bal = store.GetBalance(userId);
            if (!store.DeductBalance(userId, prod.price)) {
                return await interaction.editReply(`❌ ยอดเงินไม่พอ (ราคา ${prod.price} บาท / คงเหลือ ${bal.toFixed(2)} บาท)`);
            }

            let delivered = 'เปิดสิทธิ์ / รับบริการเรียบร้อย (ติดต่อทีมงานหากต้องการเพิ่มเติม)';
            if (!prod.unlimited) {
                delivered = prod.items.shift();
                writeStock(list);
            } else if (prod.roleId && interaction.member?.roles) {
                await interaction.member.roles.add(prod.roleId).catch(() => null);
                delivered = `มอบยศ <@&${prod.roleId}> ให้บัญชีของคุณเรียบร้อย`;
            }

            const ref = 'STK-' + Date.now().toString(36).toUpperCase();
            store.set('orders_success', ref, {
                ref,
                userId,
                username: interaction.user.username,
                name: prod.title,
                price: prod.price,
                status: 'success',
                createdAt: Date.now()
            });

            await interaction.editReply(`✅ สั่งซื้อ **${prod.title}** สำเร็จ!\n**รหัส/ผลลัพธ์:** \`\`\`${delivered}\`\`\`\n(คงเหลือ ${store.GetBalance(userId).toFixed(2)} บาท)`);
            await interaction.user.send(`🎁 **${prod.title}** (Ref: ${ref})\n\`\`\`${delivered}\`\`\``).catch(() => null);
            await send(interaction.client, config.Channel_Order_Admin, {
                embeds: [new EmbedBuilder().setColor(0x22c55e).setTitle('🛒 ขายสินค้าสต็อกสำเร็จ').setDescription(`ลูกค้า: <@${userId}>\nสินค้า: **${prod.title}**\nราคา: \`${prod.price}฿\`\nRef: \`${ref}\``).setTimestamp()]
            });
        } finally {
            buying.delete(userId);
        }
    }
}

module.exports = { StockPanel, Handle };
