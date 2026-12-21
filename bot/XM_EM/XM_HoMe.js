const fs = require('fs');
const path = require('path');
const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config.js');

// รูปในการ์ด Discord ต้องเป็นลิงก์เต็มที่เครื่องของ Discord โหลดได้เอง
// พาธสั้นอย่าง /meovv-cat.gif หรือโดเมนหลังบ้าน run.app โหลดไม่ผ่าน
// การ์ดเลยโชว์รูปพัง ทั้งที่ไฟล์อยู่บนเว็บเราจริง
const PUBLIC_WEB_BASE = 'https://meovvverse.ai.studio';
// รูปหัวแผงกับรูปย่อใช้รูปที่เซิร์ฟเวอร์วาดเป็น PNG ให้ตอนขอเท่านั้น
// ไฟล์ภาพแบรนด์แบบไบนารีเคยหายจากชุดที่เผยแพร่จริง เว็บตอบ 404
// ทั้งที่ไฟล์ยังอยู่ในเครื่องพัฒนา แผงเกือบทุกใบเลยโชว์กรอบรูปพัง
// เส้นทางวาดสดไม่มีไฟล์ไบนารีให้หาย และ Discord แสดง PNG ได้เสมอ
const PANEL_BANNER_PATH = '/banner/nebula.png?w=1200&h=400';
const PANEL_THUMBNAIL_PATH = '/banner/paw.png?w=512&h=512';
// แบบแบนเนอร์ที่เซิร์ฟเวอร์วาดให้ได้จริง (ชุดเดียวกับ lib/banners.js)
// ชื่ออื่นอย่าง home-mascot/shop-mascot เป็นไฟล์ SVG บนเว็บ วาดสดไม่ได้
const BANNER_STYLES = new Set(['cosmos', 'aurora', 'grid', 'nebula', 'paw', 'glow']);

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

const panelBannerUrl = (env = process.env) => publicWebBase(env) + PANEL_BANNER_PATH;
const panelThumbnailUrl = (env = process.env) => publicWebBase(env) + PANEL_THUMBNAIL_PATH;

// พาธรูปของเว็บเราเอง แปลงเป็นลิงก์ที่ Discord โหลดได้จริงเสมอ
// คืน null เมื่อเป็นรูปของเว็บเราแต่ใช้ไม่ได้ ให้ชั้นแผงตกไปรูปสำรอง
// คืน undefined เมื่อไม่ใช่พาธที่รู้จัก ให้ผู้เรียกตัดสินต่อเอง
function localImageUrl(pathOnly, env) {
    const base = publicWebBase(env);
    const lower = pathOnly.toLowerCase();
    // ปกกับรูปย่อแบรนด์รุ่นเก่า ทุกนามสกุล ชี้ไปรูปวาดสดแทนไฟล์ไบนารี
    if (/^\/brand\/meovv-cover\.(?:svg|png|gif|jpe?g|webp)$/.test(lower)) return base + PANEL_BANNER_PATH;
    if (/^\/brand\/meovv-avatar\.(?:svg|png|gif|jpe?g|webp)$/.test(lower)) return base + PANEL_THUMBNAIL_PATH;
    // ไฟล์ภาพอื่นใต้ /brand เป็นไบนารีที่อาจหายจากชุดเผยแพร่แบบเดียวกัน
    if (/^\/brand\/[^/]+\.(?:png|gif|jpe?g|webp)$/.test(lower)) {
        return base + (lower.includes('avatar') ? PANEL_THUMBNAIL_PATH : PANEL_BANNER_PATH);
    }
    const banner = lower.match(/^\/banner\/([^/]+)\.(?:svg|png)$/);
    if (banner) {
        return `${base}/banner/${BANNER_STYLES.has(banner[1]) ? banner[1] : 'nebula'}.png`;
    }
    const card = lower.match(/^\/cards\/luma\/([^/]+)\.(?:svg|png)$/);
    if (card) {
        if (card[1] === 'shop-banner') return `${base}/banner/cosmos.png`;
        // มีไฟล์ SVG ต้นฉบับอยู่ แปลว่าเป็นการ์ดจริง เส้นทาง PNG วาดให้ได้
        // ไม่มีไฟล์คือรหัสการ์ดที่ไม่มีอยู่ ตกไปหลังการ์ดแทนกรอบพัง
        const svgFile = path.join(path.resolve(__dirname, '../..'), 'public', 'cards', 'luma', `${card[1]}.svg`);
        let known = /^[a-z0-9_-]+$/.test(card[1]) && (card[1] === 'back' || card[1] === 'share');
        if (!known && /^[a-z0-9_-]+$/.test(card[1])) { try { known = fs.statSync(svgFile).isFile(); } catch { known = false; } }
        return `${base}/cards/luma/${known ? card[1] : 'back'}.png`;
    }
    if (/\.svg$/i.test(lower)) return null;
    return undefined;
}

function resolveImageUrl(img, env = process.env) {
    if (!img || typeof img !== 'string') return null;
    const trimmed = img.trim();
    if (!trimmed || trimmed === 'รูป Emdeb') return null;
    // ลิงก์เต็มอยู่แล้วใช้ตามเดิม ยกเว้นรูปของเว็บเราเองที่ต้องแปลงก่อน
    if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('//')) {
        const full = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
        let parsed;
        try { parsed = new URL(full); } catch { return null; }
        const host = parsed.hostname.toLowerCase();
        const ours = host === 'meovvverse.ai.studio' || host.endsWith('.run.app') || host === 'localhost';
        if (ours) {
            const mapped = localImageUrl(parsed.pathname, env);
            if (mapped !== undefined) return mapped;
            if (!/\.(png|jpe?g|gif|webp)$/i.test(parsed.pathname)) return null;
            // ไฟล์อัปโหลดกับ GIF ที่เซิร์ฟเวอร์วาดเอง ใช้พาธเดิมบนโดเมนสาธารณะ
            return publicWebBase(env) + encodeURI(parsed.pathname) + parsed.search;
        }
        // รูปจากที่อื่น Discord แสดง SVG ไม่ได้ แปลงแทนเจ้าของไฟล์ไม่ได้
        if (/\.svg$/i.test(parsed.pathname)) {
            const mapped = localImageUrl(parsed.pathname, env);
            return mapped === undefined ? null : mapped;
        }
        if (!/\.(png|jpe?g|gif|webp)$/i.test(parsed.pathname)) return null;
        return full;
    }
    // พาธสั้นบนเว็บเรา เติมโดเมนสาธารณะให้เป็นลิงก์เต็ม
    const rawPath = trimmed.startsWith('/') ? trimmed : `/${trimmed.replace(/^\.?\//, '')}`;
    const [pathOnly, query = ''] = rawPath.split('?', 2);
    const mapped = localImageUrl(pathOnly, env);
    if (mapped !== undefined) return mapped;
    if (!/\.(png|jpe?g|gif|webp)$/i.test(pathOnly)) return null;
    // ไฟล์อัปโหลดตอนใช้งานจริงไม่ได้อยู่ในชุดโค้ด ปล่อยผ่านตามพาธเดิม
    if (pathOnly.startsWith('/uploads/')) {
        return publicWebBase(env) + encodeURI(pathOnly) + (query ? `?${query}` : '');
    }
    // ไฟล์นิ่งอื่นของเว็บเรา ตรวจว่ามีอยู่จริงก่อนประกอบลิงก์
    // ไม่มีไฟล์ตกไปรูปหัวแผงวาดสด ไม่โชว์กรอบพังบนแผง
    const root = path.resolve(__dirname, '../..');
    const candidates = [path.join(root, 'public', pathOnly), path.join(root, pathOnly.replace(/^\//, ''))];
    if (!candidates.some(file => { try { return fs.statSync(file).isFile(); } catch { return false; } })) {
        return panelBannerUrl(env);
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
    embed.setImage(resolveImageUrl(config.HomeImage) || panelBannerUrl());
    return { embeds: [embed], components: HomeRows() };
}

const BalanceEmbed = (user, balance) => new EmbedBuilder().setColor(config.Color || '#e12d84')
    .setAuthor({ name: user.username, iconURL: user.displayAvatarURL() })
    .setDescription(`\`\`ยอดเงิน ${balance.toFixed(2)} บ.\`\``);

module.exports = { HomePanel, HomeRows, BalanceEmbed, resolveImageUrl, publicWebBase, panelBannerUrl, panelThumbnailUrl, PANEL_BANNER_PATH, PANEL_THUMBNAIL_PATH };
