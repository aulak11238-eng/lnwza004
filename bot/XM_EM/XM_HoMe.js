const fs = require('fs');
const path = require('path');
const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config.js');

// รูปในการ์ด Discord ต้องเป็นลิงก์เต็มที่เครื่องของ Discord โหลดได้เอง
// พาธสั้นอย่าง /meovv-cat.gif หรือโดเมนหลังบ้าน run.app โหลดไม่ผ่าน
// การ์ดเลยโชว์รูปพัง ทั้งที่ไฟล์อยู่บนเว็บเราจริง
const PUBLIC_WEB_BASE = 'https://meovvverse.ai.studio';
// ไฟล์แบรนด์ต้นฉบับเป็น SVG ซึ่ง Discord ไม่แสดงในการ์ดฝัง
// ใช้ไฟล์ภาพคู่กันที่เว็บเสิร์ฟอยู่แล้วแทน ชื่อเดียวกันต่างแค่นามสกุล
const SVG_TO_IMAGE = {
    '/brand/meovv-cover.svg': '/brand/meovv-cover.gif',
    '/brand/meovv-avatar.svg': '/brand/meovv-avatar.png'
};

function publicWebBase(env = process.env) {
    for (const key of ['PUBLIC_URL', 'SITE_URL', 'WEB_URL']) {
        const value = String(env?.[key] || '').trim().replace(/\/+$/, '');
        if (!/^https?:\/\/[^/\s]+$/i.test(value)) continue;
        const host = value.replace(/^https?:\/\//i, '').toLowerCase();
        // โดเมนหลังบ้าน/เครื่องพัฒนา Discord โหลดรูปจากตรงนั้นไม่ได้
        // ใช้โดเมนหลักของเว็บแทน ไฟล์รูปชุดเดียวกันเสิร์ฟอยู่ที่นั่น
        if (host.endsWith('.run.app') || host === 'localhost' || host.startsWith('localhost:')) continue;
        return value;
    }
    return PUBLIC_WEB_BASE;
}

function resolveImageUrl(img, env = process.env) {
    if (!img || typeof img !== 'string') return null;
    const trimmed = img.trim();
    if (!trimmed || trimmed === 'รูป Emdeb') return null;
    // ลิงก์เต็มอยู่แล้วใช้ตามเดิม ยกเว้นไฟล์ SVG ที่ Discord แสดงไม่ได้
    if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('//')) {
        const full = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
        let parsed;
        try { parsed = new URL(full); } catch { return null; }
        if (/\.svg$/i.test(parsed.pathname)) {
            const mapped = SVG_TO_IMAGE[parsed.pathname.toLowerCase()];
            if (mapped) return publicWebBase(env) + mapped;
            const banner = parsed.pathname.match(/^\/banner\/([a-z0-9_-]+)\.svg$/i);
            if (banner) return `${publicWebBase(env)}/banner/${banner[1].toLowerCase()}.png`;
            const card = parsed.pathname.match(/^\/cards\/luma\/([a-z0-9_-]+)\.svg$/i);
            if (card) return `${publicWebBase(env)}/cards/luma/${card[1].toLowerCase()}.png`;
            return null;
        }
        // ลิงก์เต็มที่ชี้โดเมนหลังบ้าน/เครื่องพัฒนา Discord โหลดไม่ได้
        // ไฟล์เดียวกันอยู่บนโดเมนหลัก ใช้พาธเดิมกับโดเมนสาธารณะแทน
        const host = parsed.hostname.toLowerCase();
        if (host.endsWith('.run.app') || host === 'localhost') {
            if (!/\.(png|jpe?g|gif|webp)$/i.test(parsed.pathname)) return null;
            return publicWebBase(env) + encodeURI(parsed.pathname) + parsed.search;
        }
        return full;
    }
    // พาธสั้นบนเว็บเรา เติมโดเมนสาธารณะให้เป็นลิงก์เต็ม
    const rawPath = trimmed.startsWith('/') ? trimmed : `/${trimmed.replace(/^\.?\//, '')}`;
    const [pathOnly, query = ''] = rawPath.split('?', 2);
    if (/\.svg$/i.test(pathOnly)) {
        const mapped = SVG_TO_IMAGE[pathOnly.toLowerCase()];
        if (mapped) return publicWebBase(env) + mapped;
        const banner = pathOnly.match(/^\/banner\/([a-z0-9_-]+)\.svg$/i);
        if (banner) return `${publicWebBase(env)}/banner/${banner[1].toLowerCase()}.png`;
        const card = pathOnly.match(/^\/cards\/luma\/([a-z0-9_-]+)\.svg$/i);
        if (card) return `${publicWebBase(env)}/cards/luma/${card[1].toLowerCase()}.png`;
        return null;
    }
    if (!/\.(png|jpe?g|gif|webp)$/i.test(pathOnly)) return null;
    // ไฟล์บนเว็บเราไม่มีอยู่จริง ห้ามประกอบลิงก์ไปหารูปพัง ตกไปรูปแบรนด์
    // สำรองที่เสิร์ฟอยู่จริง เส้นทางวาดรูปสด (/banner, /cards/luma .png)
    // ไม่มีไฟล์นิ่งให้ตรวจ ข้ามการตรวจไฟล์ให้
    // ไฟล์อัปโหลดตอนใช้งานจริงไม่ได้อยู่ในชุดโค้ด ตรวจไฟล์เฉพาะพาธ
    // ภาพนิ่งของเว็บเราเอง ไม่ไปตัดสินไฟล์อัปโหลดว่าไม่มีอยู่
    const dynamic = /^\/(banner|cards\/luma)\/[a-z0-9_-]+\.png$/i.test(pathOnly)
        || pathOnly.startsWith('/uploads/');
    if (!dynamic) {
        const root = path.resolve(__dirname, '../..');
        const candidates = [path.join(root, 'public', pathOnly), path.join(root, pathOnly.replace(/^\//, ''))];
        if (!candidates.some(file => { try { return fs.statSync(file).isFile(); } catch { return false; } })) {
            return `${publicWebBase(env)}/brand/meovv-cover.gif`;
        }
    }
    return publicWebBase(env) + encodeURI(pathOnly) + (query ? `?${query}` : '');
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

module.exports = { HomePanel, HomeRows, BalanceEmbed, resolveImageUrl, publicWebBase };
