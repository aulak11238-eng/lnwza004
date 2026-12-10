const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config.json');

function resolveImageUrl(img) {
    if (!img || typeof img !== 'string') return null;
    const trimmed = img.trim();
    if (!trimmed || trimmed === 'รูป Emdeb') return null;
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    const base = (process.env.WEB_URL || '').trim().replace(/\/+$/, '');
    if (base && trimmed.startsWith('/')) return base + trimmed;
    return null;
}

function HomeRows() {
    return [
        new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder().setCustomId('xm_home').setPlaceholder('🍏︲เลือกเมนู')
                .addOptions({ label: 'ค้นหาสินค้า', value: 'search', emoji: '🍏', description: 'ชื่อไทย / อังกฤษ / ลิ้งค์ Discord' })
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('xm_topup').setLabel('เติมเงิน').setEmoji('🧧').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId('xm_balance').setLabel('เช็คเงิน').setEmoji('👛').setStyle(ButtonStyle.Secondary)
        )
    ];
}

function HomePanel() {
    const embed = new EmbedBuilder().setColor(config.Color || '#e12d84').setDescription([
        '─ ซื้อกรอบโปรไฟล์อัตโนมัติ 24 ชั่วโมง',
        '─ สามารถบริการตัวเองได้ตามที่ต้องการ',
        '─ จัดส่งสินค้าแบบลิงค์ของขวัญ Gift Link',
        '',
        '```ร้านไม่เข้ารหัสลูกค้ารอรับผ่านข้อความส่วนตัวได้เลย```',
        '**[🍏] ค้นหาสินค้า**',
        '─ ค้นหาด้วยชื่อ ไทย / อังกฤษ',
        '─ ค้นหาด้วยลิ้งค์ Discord'
    ].join('\n'));
    const imgUrl = resolveImageUrl(config.HomeImage);
    if (imgUrl) embed.setImage(imgUrl);
    return { embeds: [embed], components: HomeRows() };
}

const BalanceEmbed = (user, balance) => new EmbedBuilder().setColor(config.Color || '#e12d84')
    .setAuthor({ name: user.username, iconURL: user.displayAvatarURL() })
    .setDescription(`\`\`ยอดเงิน ${balance.toFixed(2)} บ.\`\``);

module.exports = { HomePanel, HomeRows, BalanceEmbed, resolveImageUrl };
