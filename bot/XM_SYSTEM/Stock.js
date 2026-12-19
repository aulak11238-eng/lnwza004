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

function stockStatusBadge(p) {
    if (p.unlimited) return '🟢 พร้อมบริการ';
    const count = Array.isArray(p.items) ? p.items.length : 0;
    if (count <= 0) return '🔴 หมดชั่วคราว';
    if (count <= 3) return `🟡 ใกล้หมด (${count})`;
    return `🟢 พร้อมส่ง (${count})`;
}

function StockPanel(customColor) {
    const items = readStock();
    const available = items.filter(p => p.unlimited || (Array.isArray(p.items) && p.items.length > 0)).length;
    const embed = new EmbedBuilder()
        .setColor(/^#[0-9a-fA-F]{6}$/.test(String(customColor || '')) ? customColor : (config.Color || '#e12d84'))
        .setAuthor({ name: 'meovv STORE · AUTOMATIC DELIVERY' })
        .setTitle('📦 คลังสต็อกดิจิทัล & บริการ Discord')
        .setDescription(items.length
            ? items.map((p, idx) => {
                const badge = stockStatusBadge(p);
                const warranty = Number(p.warrantyDays || 0) > 0 ? ` · 🛡️ ประกัน ${p.warrantyDays} วัน` : '';
                return `**${idx + 1}. ${p.title}**\n　\`฿${Number(p.price || 0).toLocaleString('th-TH')}\` · ${badge}${warranty}`;
            }).join('\n')
            : 'ยังไม่มีสินค้าในสต็อก กรุณาเพิ่มผ่านหน้า Studio')
        .setFooter({ text: `สินค้าพร้อมส่ง ${available}/${items.length} รายการ · ส่งมอบอัตโนมัติ 24 ชม.` });

    const row = items.length ? new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId('xm_stock_pick')
            .setPlaceholder('เลือกสินค้าเพื่อดูรายละเอียดและสั่งซื้อ...')
            .addOptions(items.slice(0, 25).map(p => ({
                label: `${p.title} — ฿${Number(p.price || 0).toLocaleString('th-TH')}`.slice(0, 100),
                value: p.id,
                description: `${stockStatusBadge(p)}${Number(p.warrantyDays || 0) > 0 ? ` · ประกัน ${p.warrantyDays} วัน` : ''}`.slice(0, 100)
            })))
    ) : null;

    return { embeds: [embed], components: row ? [row] : [] };
}

async function Handle(interaction) {
    const id = interaction.customId || '';
    if (interaction.isStringSelectMenu() && id === 'xm_stock_pick') {
        const prod = readStock().find(x => x.id === interaction.values[0]);
        if (!prod) return interaction.reply({ content: '❌ ไม่พบสินค้านี้แล้ว', flags: MessageFlags.Ephemeral });
        const badge = stockStatusBadge(prod);
        const outOfStock = !prod.unlimited && (!Array.isArray(prod.items) || prod.items.length === 0);
        const fields = [
            { name: 'ราคา', value: `\`฿${Number(prod.price || 0).toLocaleString('th-TH')}\``, inline: true },
            { name: 'สถานะสต็อก', value: badge, inline: true }
        ];
        if (Number(prod.warrantyDays || 0) > 0) {
            fields.push({ name: 'การรับประกัน', value: `🛡️ ${prod.warrantyDays} วัน`, inline: true });
        }
        const embed = new EmbedBuilder()
            .setColor(outOfStock ? '#ef4444' : (config.Color || '#e12d84'))
            .setTitle(prod.title)
            .setDescription(prod.description || 'ส่งมอบอัตโนมัติทันทีหลังยืนยันยอด')
            .addFields(fields);
        const btn = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`xm_stock_buy:${prod.id}`)
                .setLabel(outOfStock ? 'สินค้าหมดชั่วคราว' : `ซื้อทันที (฿${Number(prod.price || 0).toLocaleString('th-TH')})`)
                .setStyle(outOfStock ? ButtonStyle.Secondary : ButtonStyle.Success)
                .setDisabled(outOfStock)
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
                embeds: [new EmbedBuilder()
                    .setColor(0x22c55e)
                    .setAuthor({ name: 'ADMIN ORDER LOG' })
                    .setTitle('🛒 ขายสินค้าสต็อกสำเร็จ')
                    .addFields(
                        { name: 'ลูกค้า', value: `<@${userId}>`, inline: true },
                        { name: 'ราคา', value: `\`฿${Number(prod.price || 0).toLocaleString('th-TH')}\``, inline: true },
                        { name: 'อ้างอิง', value: `\`${ref}\``, inline: true },
                        { name: 'สินค้า', value: `**${prod.title}**`, inline: false }
                    )
                    .setFooter({ text: `คงเหลือในสต็อก: ${prod.unlimited ? 'ไม่จำกัด' : `${Array.isArray(prod.items) ? prod.items.length : 0} ชิ้น`}` })
                    .setTimestamp()]
            });
        } finally {
            buying.delete(userId);
        }
    }
}

module.exports = { StockPanel, Handle };
