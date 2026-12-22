const fs = require('fs');
const path = require('path');
const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config.js');

// รูปในการ์ด Discord ต้องเป็นลิงก์เต็มที่เครื่องของ Discord โหลดได้เอง
// พาธสั้นอย่าง /meovv-cat.gif หรือโดเมนหลังบ้าน run.app โหลดไม่ผ่าน
// การ์ดเลยโชว์รูปพัง ทั้งที่ไฟล์อยู่บนเว็บเราจริง
const PUBLIC_WEB_BASE = 'https://meovvverse.ai.studio';
// รูปหัวแผงกับรูปย่อใช้รูปแจกฟรีที่ตรวจสิทธิ์แล้วจากทะเบียนกลาง
// ไม่วาดเองและไม่พึ่งไฟล์ไบนารีในชุดเผยแพร่
let freeImages = null;
try { freeImages = require('../../lib/freeImages.js'); } catch { freeImages = null; }
const PANEL_BANNER_PATH = '/banner/nebula.png?w=1200&h=400';
const PANEL_THUMBNAIL_PATH = '/banner/paw.png?w=512&h=512';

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

const panelBannerUrl = (env = process.env) => freeImages?.PANEL_BANNER_URL || publicWebBase(env) + PANEL_BANNER_PATH;
// รูปย่อแผงใช้อิโมจิแมวเคลื่อนไหวต้นฉบับจาก Google Noto Animated Emoji
// โหลดตรงจาก CDN ของ Google สัญญาอนุญาต CC BY 4.0 เราไม่ได้สร้างรูปเอง
// แหล่งที่มาและเครดิตดูที่ lib/animatedEmoji.js
const ANIMATED_CAT_EMOJI_URL = 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f431/512.gif';
const panelThumbnailUrl = () => ANIMATED_CAT_EMOJI_URL;
// อิโมจิตั๋วเคลื่อนไหวต้นฉบับจาก Google Noto Animated Emoji ชุดเดียวกัน
// ใช้เป็นรูปย่อแผงเปิดตั๋ว สัญญาอนุญาต CC BY 4.0 เครดิตอยู่ในทะเบียนรูป
const ANIMATED_TICKET_EMOJI_URL = 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f39f/512.gif';
const ticketPanelThumbnailUrl = () => ANIMATED_TICKET_EMOJI_URL;
// รูปใหญ่ประจำแผงแต่ละใบจากทะเบียนกลาง แผงตั๋วใช้ภาพโต๊ะช่วยเหลือ
// โหลดทะเบียนไม่ได้ตกไปรูปหัวแผงเดิม ไม่ปล่อยแผงไม่มีรูป
const panelImageUrl = (panel, env = process.env) =>
    freeImages?.panelImageUrl?.(panel, 1200, 400) || panelBannerUrl(env);
const ticketPanelImageUrl = (env = process.env) =>
    freeImages?.TICKET_PANEL_IMAGE_URL || panelImageUrl('ticket', env);

// พาธรูปของเว็บเราเอง แปลงเป็นลิงก์ที่ Discord โหลดได้จริงเสมอ
// คืน null เมื่อเป็นรูปของเว็บเราแต่ใช้ไม่ได้ ให้ชั้นแผงตกไปรูปสำรอง
// คืน undefined เมื่อไม่ใช่พาธที่รู้จัก ให้ผู้เรียกตัดสินต่อเอง
function localImageUrl(pathOnly, env) {
    const base = publicWebBase(env);
    const lower = pathOnly.toLowerCase();
    const legacy = freeImages?.legacyFreeImageUrl?.(lower, lower.includes('avatar') ? 512 : 1200, lower.includes('avatar') ? 512 : 400);
    if (legacy) return legacy;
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
            // ไฟล์อัปโหลดใช้พาธเดิมบนโดเมนสาธารณะ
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
    // ไม่มีไฟล์ตกไปรูปหัวแผงแจกฟรี ไม่โชว์กรอบพังบนแผง
    const root = path.resolve(__dirname, '../..');
    const candidates = [path.join(root, 'public', pathOnly), path.join(root, pathOnly.replace(/^\//, ''))];
    if (!candidates.some(file => { try { return fs.statSync(file).isFile(); } catch { return false; } })) {
        return panelBannerUrl(env);
    }
    return publicWebBase(env) + encodeURI(pathOnly) + (query ? `?${query}` : '');
}

// guild กับตัวหยิบอิโมจิเคลื่อนไหวส่งมาจากบอทหลัก ปุ่มเติมเงินและ
// เช็คเงินจะได้ขยับตามชุดอิโมจิร้านค้าที่อัปโหลดเข้าเซิร์ฟเวอร์แล้ว
// ไม่ส่งมาก็ใช้อิโมจิธรรมดาเดิม แผงยังใช้ได้เหมือนเดิมทุกทาง
function HomeRows(guild = null, emojiFor = null) {
    const btnEmoji = (kind, fallback) => (typeof emojiFor === 'function'
        ? emojiFor(guild, kind, fallback) : fallback);
    return [
        new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder().setCustomId('xm_home').setPlaceholder('🍏︲เลือกเมนู')
                .addOptions({ label: 'ค้นหาสินค้า', value: 'search', emoji: '🍏', description: 'ชื่อไทย / อังกฤษ / ลิ้งค์ Discord' })
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('xm_topup').setLabel('เติมเงิน').setEmoji(btnEmoji('money', '🧧')).setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId('xm_balance').setLabel('เช็กเงิน').setEmoji(btnEmoji('money', '👛')).setStyle(ButtonStyle.Secondary)
        )
    ];
}

// ภาพหัวที่เจ้าของตั้งเองต่างจากภาพตั้งต้นของระบบ คืนภาพเจ้าของ
// ตามเดิม ยังใช้ภาพตั้งต้นอยู่คืนค่าว่าง ผู้เรียกใช้ภาพเคลื่อนไหวแทน
// เดิมภาพตั้งต้นถูกนับเป็นภาพเจ้าของทุกครั้ง ภาพหัวร้านเลยนิ่งตลอด
const ANIMATED_SHOP_HEADER_URL =
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f6d2/512.gif';
const ANIMATED_EMOJI_CREDIT =
    'อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) สัญญาอนุญาต CC BY 4.0';
function ownerHomeImageUrl() {
    const configured = String(config.HomeImage || '').trim();
    const fallback = String(config.DEFAULT_BOT_CONFIG?.HomeImage || '').trim();
    if (!configured || (fallback && configured === fallback)) return '';
    return resolveImageUrl(configured) || '';
}

function HomePanel(guild = null, emojiFor = null) {
    const embed = new EmbedBuilder().setColor(config.Color || '#e12d84').setDescription([
        '─ ซื้อกรอบโปรไฟล์อัตโนมัติ 24 ชั่วโมง',
        '─ กดทำเองได้เลย ไม่ต้องรอแอดมิน',
        '─ จัดส่งสินค้าแบบลิงก์ของขวัญ Gift Link',
        '',
        '```ร้านไม่เข้ารหัสลูกค้ารอรับผ่านข้อความส่วนตัวได้เลย```',
        '**[🍏] ค้นหาสินค้า**',
        '─ ค้นหาด้วยชื่อ ไทย / อังกฤษ',
        '─ ค้นหาด้วยลิ้งค์ Discord'
    ].join('\n'));
    // เจ้าของตั้งภาพเองคงภาพเดิม ไม่ได้ตั้งใช้ตะกร้าเคลื่อนไหว
    // ต้นฉบับ Google Noto พร้อมเครดิตท้ายแผง
    embed.setImage(ownerHomeImageUrl() || ANIMATED_SHOP_HEADER_URL);
    embed.setThumbnail(panelThumbnailUrl());
    embed.setFooter({ text: ANIMATED_EMOJI_CREDIT });
    return { embeds: [embed], components: HomeRows(guild, emojiFor) };
}

const BalanceEmbed = (user, balance) => new EmbedBuilder().setColor(config.Color || '#e12d84')
    .setAuthor({ name: user.username, iconURL: user.displayAvatarURL() })
    .setDescription(`\`\`ยอดเงิน ${balance.toFixed(2)} บ.\`\``);

module.exports = { HomePanel, HomeRows, BalanceEmbed, resolveImageUrl, publicWebBase, panelBannerUrl, panelThumbnailUrl, panelImageUrl, ticketPanelImageUrl, ticketPanelThumbnailUrl, ownerHomeImageUrl, ANIMATED_SHOP_HEADER_URL, ANIMATED_EMOJI_CREDIT, ANIMATED_TICKET_EMOJI_URL, PANEL_BANNER_PATH, PANEL_THUMBNAIL_PATH };
