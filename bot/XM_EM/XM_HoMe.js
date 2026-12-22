const fs = require('fs');
const path = require('path');
const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config.js');

// รูปในการ์ด Discord ต้องเป็นลิงก์เต็มที่เครื่องของ Discord โหลดได้เอง
// พาธสั้นอย่าง /meovv-cat.gif หรือโดเมนหลังบ้าน run.app โหลดไม่ผ่าน
// การ์ดเลยโชว์รูปพัง ทั้งที่ไฟล์อยู่บนเว็บเราจริง
const PUBLIC_WEB_BASE = 'https://meovvverse.ai.studio';
// ทะเบียนกลางใช้แยกภาพตั้งต้นของระบบออกจากภาพที่เจ้าของตั้งเอง
// ภาพใหญ่หัวแผงเป็นแบนเนอร์เมืองลอยฟ้าจากทะเบียนภาพฟรีมีสิทธิ์
// อิโมจิเคลื่อนไหว Google Noto อยู่เฉพาะรูปย่อเล็กกับปุ่ม ไม่สร้างรูปเอง
let freeImages = null;
try { freeImages = require('../../lib/freeImages.js'); } catch { freeImages = null; }
const PANEL_BANNER_PATH = '/banner/nebula.png?w=1200&h=400';
const PANEL_THUMBNAIL_PATH = '/banner/paw.png?w=512&h=512';
// อิโมจิเคลื่อนไหวประจำแผงต้นฉบับจาก Google Noto Animated Emoji
// ใช้เป็นรูปย่อเล็กข้างหัวข้อเท่านั้น ไฟล์ 512 จุดภาพขยายเต็มแถบ
// หัวแผงแล้วเบลอ สัญญาอนุญาต CC BY 4.0 เครดิตอยู่ท้ายแผง
const ANIMATED_HEADER_URLS = Object.freeze({
    main: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4c8/512.gif',
    control: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4c8/512.gif',
    shop: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f6d2/512.gif',
    shop_home: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f6d2/512.gif',
    role_shop: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f451/512.gif',
    roleshop: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f451/512.gif',
    simulated: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f3b2/512.gif',
    testmode: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f3b2/512.gif',
    verify: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f512/512.gif',
    ticket: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f39f/512.gif',
    cards: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.gif',
    welcome: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f496/512.gif',
    guide: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4a1/512.gif',
    faq: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4a1/512.gif',
    antiraid: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f512/512.gif',
    cleanup: 'https://fonts.gstatic.com/s/e/notoemoji/latest/274c/512.gif',
    template: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f680/512.gif',
    stock: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4e6/512.gif'
});
const animatedHeaderUrl = panel =>
    ANIMATED_HEADER_URLS[String(panel || '')] || ANIMATED_HEADER_URLS.main;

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

// แบนเนอร์หัวแผงจากทะเบียนภาพฟรีมีสิทธิ์ ธีมเมืองลอยฟ้า Luma Drift
// ขนาด 1200×400 คมพอดีแถบหัวแผง ทะเบียนโหลดไม่ได้ใช้ลิงก์ใบเดียวกัน
// ที่บันทึกไว้ตรงนี้ ไม่ตกไป GIF อิโมจิยักษ์เบลออีก
const FALLBACK_BANNER_URL = 'https://images.pexels.com/photos/32339581/pexels-photo-32339581/free-photo-of-dramatic-skyline-view-of-bangkok-cityscape.jpeg?auto=compress&cs=tinysrgb&w=1200&h=400&fit=crop';
const panelBannerUrl = panel =>
    freeImages?.panelImageUrl?.(String(panel || 'main'), 1200, 400) || FALLBACK_BANNER_URL;
// รูปย่อแผงใช้อิโมจิแมวเคลื่อนไหวต้นฉบับจาก Google Noto Animated Emoji
// โหลดตรงจาก CDN ของ Google สัญญาอนุญาต CC BY 4.0 เราไม่ได้สร้างรูปเอง
// แหล่งที่มาและเครดิตดูที่ lib/animatedEmoji.js
const ANIMATED_CAT_EMOJI_URL = 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f431/512.gif';
const panelThumbnailUrl = panel =>
    ANIMATED_HEADER_URLS[String(panel || '')] || ANIMATED_CAT_EMOJI_URL;
// อิโมจิตั๋วเคลื่อนไหวต้นฉบับจาก Google Noto Animated Emoji ชุดเดียวกัน
// ใช้เป็นรูปย่อแผงเปิดตั๋ว สัญญาอนุญาต CC BY 4.0 เครดิตอยู่ในทะเบียนรูป
const ANIMATED_TICKET_EMOJI_URL = 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f39f/512.gif';
const ticketPanelThumbnailUrl = () => ANIMATED_TICKET_EMOJI_URL;
// รูปใหญ่ประจำแผงแต่ละใบเป็นแบนเนอร์เมืองลอยฟ้าจากทะเบียนภาพฟรี
const panelImageUrl = panel => panelBannerUrl(panel);
const ticketPanelImageUrl = () => panelBannerUrl('ticket');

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
    // ไฟล์อื่นของเว็บเรา ตรวจว่ามีอยู่จริงก่อนประกอบลิงก์
    // ไม่มีไฟล์ตกไปแบนเนอร์เมืองลอยฟ้า ไม่โชว์กรอบพังบนแผง
    const root = path.resolve(__dirname, '../..');
    const candidates = [path.join(root, 'public', pathOnly), path.join(root, pathOnly.replace(/^\//, ''))];
    if (!candidates.some(file => { try { return fs.statSync(file).isFile(); } catch { return false; } })) {
        return panelBannerUrl();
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
            new ButtonBuilder().setCustomId('xm_balance').setLabel('เช็กเงิน').setEmoji(btnEmoji('chart', '📊')).setStyle(ButtonStyle.Secondary)
        )
    ];
}

// ภาพหัวที่เจ้าของตั้งเองจริงคืนตามเดิม ค่าตั้งต้นและค่าภาพเก่าของ
// ระบบคืนค่าว่าง ผู้เรียกใช้ภาพเคลื่อนไหวแทน เดิมค่าที่บันทึกไว้เป็น
// /file_....gif ไม่ตรงค่าตั้งต้นเป๊ะ เลยถูกนับเป็นภาพเจ้าของ แล้วตัว
// แปลงลิงก์เก่าชี้ไปภาพแมวกาแล็กซีนิ่ง ภาพหัวร้านจึงนิ่งทุกรอบรีเฟรช
const ANIMATED_SHOP_HEADER_URL = panelBannerUrl('shop');
const ANIMATED_EMOJI_CREDIT =
    'อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) สัญญาอนุญาต CC BY 4.0';
// พาธภาพชุดเก่าของระบบเอง ไม่ใช่ภาพที่เจ้าของอัปโหลด (/uploads/ คือของเจ้าของ)
const SYSTEM_IMAGE_PATH_RE =
    /^\/(?:file_[a-z0-9_-]+\.gif|meovv-[a-z-]+\.(?:jpe?g|gif|png|webp)|banner\/|brand\/|cards\/luma\/)/i;
function ownerPanelImageUrl(value, env = process.env) {
    const configured = String(value || '').trim();
    if (!configured || configured === 'รูป Emdeb') return '';
    let pathname = configured.split(/[?#]/)[0];
    try { pathname = new URL(configured).pathname; } catch { /* พาธสั้นใช้ตามเดิม */ }
    if (SYSTEM_IMAGE_PATH_RE.test(pathname)) return '';
    const resolved = resolveImageUrl(configured, env) || '';
    if (!resolved) return '';
    // แปลงแล้วได้ภาพนิ่งในทะเบียนกลาง แปลว่าเป็นภาพตั้งต้นของระบบ
    // ไม่ว่าลิงก์ที่บันทึกไว้จะต่างจากค่าตั้งต้นตรงตัวเลขท้ายลิงก์แค่ไหน
    if (freeImages?.isRegisteredFreeImageUrl?.(resolved)) return '';
    if (Object.values(ANIMATED_HEADER_URLS).includes(resolved)) return '';
    return resolved;
}
function ownerHomeImageUrl() {
    return ownerPanelImageUrl(config.HomeImage);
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
    // เจ้าของตั้งภาพเองคงภาพเดิม ไม่ได้ตั้งใช้แบนเนอร์เมืองลอยฟ้า
    // จากทะเบียนภาพฟรี รูปย่อเล็กเป็นตะกร้าเคลื่อนไหว Google Noto
    // พร้อมเครดิตท้ายแผง
    embed.setImage(ownerHomeImageUrl() || ANIMATED_SHOP_HEADER_URL);
    embed.setThumbnail(panelThumbnailUrl('shop'));
    embed.setFooter({ text: ANIMATED_EMOJI_CREDIT });
    return { embeds: [embed], components: HomeRows(guild, emojiFor) };
}

const BalanceEmbed = (user, balance) => new EmbedBuilder().setColor(config.Color || '#e12d84')
    .setAuthor({ name: user.username, iconURL: user.displayAvatarURL() })
    .setDescription(`\`\`ยอดเงิน ${balance.toFixed(2)} บ.\`\``);

module.exports = { HomePanel, HomeRows, BalanceEmbed, resolveImageUrl, publicWebBase, panelBannerUrl, panelThumbnailUrl, panelImageUrl, ticketPanelImageUrl, ticketPanelThumbnailUrl, ownerHomeImageUrl, ownerPanelImageUrl, animatedHeaderUrl, ANIMATED_HEADER_URLS, ANIMATED_SHOP_HEADER_URL, ANIMATED_EMOJI_CREDIT, ANIMATED_TICKET_EMOJI_URL, PANEL_BANNER_PATH, PANEL_THUMBNAIL_PATH };
