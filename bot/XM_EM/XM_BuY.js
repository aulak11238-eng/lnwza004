const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config.json');
const { absolute } = require('../XM_API/XM_Client');
const { salePrice } = require('../XM_API/XM_GetProduct');

const clean = s => String(s ?? '-').replace(/`/g, '').slice(0, 100);
const base = () => new EmbedBuilder().setColor(config.Color || '#e12d84');

function SearchResult(query, products) {
    const options = products.slice(0, 24).map(p => {
        return {
            label: `:: ${p.name_th || p.name} (${p.type_label})`.slice(0, 100),
            description: `╰ ราคาขาย ${salePrice(p.price).toFixed(2)} บาท`.slice(0, 100),
            value: String(p.id),
            emoji: '🎁'
        };
    });
    options.push({ label: ':: เริ่มต้นเลือกเมนูใหม่', description: '╰ รีเซ็ตแถบตัวเลือกใหม่', value: 'reset', emoji: '🔄' });
    return {
        embeds: [base().setDescription(`### ผลลัพท์ค้นหาสินค้า⭒₊⊹\n**ค้นหาด้วยชื่อ \`\`${clean(query)}\`\`**\n\`\`\` พบสินค้า ${products.length} รายการ \`\`\``)],
        components: [new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder().setCustomId('xm_pick').setPlaceholder('เลือกสินค้าที่ต้องการ ୨୧').addOptions(options)
        )]
    };
}

function ProductView(p) {
    const price = salePrice(p.price);
    const embed = base().setDescription([
        '### ⸺ รายละเอียดกรอบของขวัญ Discord',
        `**สินค้า : ${p.name_th || p.name}**`,
        `**ประเภท** : \`\`${clean(p.type_label)}\`\``,
        `**คอลเลกชั่น** : \`\`${clean(p.collection_name)}\`\``,
        `**ราคาขาย** : \`\`${price.toFixed(2)} บาท\`\``
    ].join('\n'));
    const picture = absolute(p.motion_url || p.image_url);
    const hasBanner = typeof p.banner === 'string' && /^https?:\/\//i.test(p.banner);
    if (hasBanner) {
        if (picture) embed.setThumbnail(picture);
        embed.setImage(p.banner);
    } else if (picture) {
        embed.setImage(picture);
    }
    return {
        embeds: [embed],
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`xm_buy:${price}:${p.id}`).setLabel('ซื้อสินค้า').setEmoji('🎁').setStyle(ButtonStyle.Success)
        )]
    };
}

function StatusEmbed(o) {
    const [title, head, state] = {
        success: ['UPDATE SUCCESS', 'สำเร็จ 1 รายการ', o.dmFailed ? 'ส่ง DM ไม่ได้ ติดต่อแอดมิน' : 'จัดส่งให้ทางแชทแล้ว'],
        failed: ['ORDER FAILED', 'ไม่สำเร็จ 1 รายการ', 'คืนเงินแล้ว'],
        stale: ['ORDER CHECKING', 'รอผู้ให้บริการนานผิดปกติ', 'ทีมงานกำลังตรวจให้ ไม่ต้องสั่งซ้ำ']
    }[o.status] || ['Status Working...', 'กำลังส่ง 1 รายการ', 'กำลังดำเนินการ'];
    const embed = base().setDescription([
        `### \`\`${title}\`\``,
        `**ผู้สั่งซื้อ** : \`\`${clean(o.username)}\`\``,
        '',
        `สินค้า : ${o.name}`,
        `-# ประเภท : \`\`${clean(o.typeLabel)}\`\``,
        `-# คอลเลกชั่น : \`\`${clean(o.collection)}\`\``,
        '',
        `**${head}**`,
        `-# ${o.name} \`\`${state}\`\``,
        `︲${o.ref}`
    ].join('\n'));
    if (o.image) embed.setThumbnail(absolute(o.image));
    if (o.banner) embed.setImage(o.banner);
    return embed;
}

const AdminOrderEmbed = (o, balance, apiBalance) => base().setDescription([
    o.status === 'success' ? '## คำสั่งซื้อกรอบโปรไฟล์ของลูกค้า!' : '## คำสั่งซื้อไม่สำเร็จ (คืนเงินแล้ว)',
    `**ผู้ใช้ :** <@${o.userId}>`,
    `**สินค้า :** \`\`${clean(o.name)}\`\` (${o.typeLabel} / ${o.collection})`,
    `**ราคาที่ขาย :** \`\`${o.price} บาท\`\``,
    `**ต้นทุน :** \`\`${o.cost} บาท\`\``,
    `**Order Ref :** \`\`${o.apiId || o.ref}\`\``,
    o.gifts ? `**ลิงค์ของขวัญ :** ${o.gifts.map(g => `||${g}||`).join(' ')}` : `**สาเหตุ :** ${clean(o.reason)}`,
    `**สถานะ :** ${o.status !== 'success' ? '❌ ไม่สำเร็จ' : o.dmFailed ? '⚠️ ส่ง DM ไม่ได้ กรุณาส่งลิงค์ให้ลูกค้า' : '✔️จัดส่งสินค้าให้ทางข้อความแล้ว'}`,
    `**ยอดเงินลูกค้าคงเหลือ :** \`\`${balance.toFixed(2)} บาท\`\``,
    `**ยอดเงิน API คงเหลือ :** \`\`${apiBalance ?? 'เช็คไม่ได้'}\`\``
].join('\n'));

module.exports = { SearchResult, ProductView, StatusEmbed, AdminOrderEmbed };
