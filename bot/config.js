// ตัวโหลดค่าตั้งบอทกลาง — ไฟล์ bot/config.json ไม่ได้อยู่ใน git
// (อยู่ใน .gitignore เพราะเคยมีกุญแจปนอยู่) เครื่องที่เผยแพร่จึงอาจ
// ไม่มีไฟล์นี้เลย เดิมทุกโมดูล require('./config.json') ตรง ๆ บอทเลย
// ตาย MODULE_NOT_FOUND ทันทีที่เริ่ม (exit 1) ก่อนได้บอกสาเหตุให้โฮสต์
// ตัวนี้อ่านไฟล์ถ้ามี ไม่มีหรือไฟล์เสียก็ใช้ค่าเริ่มต้นปลอดภัยแทน
// ค่าจากที่เก็บลับ/ตัวแปรสภาพแวดล้อมมาก่อนไฟล์เสมอ
const fs = require('fs');
const path = require('path');

const DEFAULT_BOT_CONFIG = Object.freeze({
    TokenBot: '',
    AdminID: [],
    // ว่าง = ปิดการรับซองอั่งเปา ห้ามเดาเบอร์รับเงินแทนเจ้าของเด็ดขาด
    WalletPhone: '',
    Channel_Order_Customer: '',
    Channel_Order_Admin: '',
    Channel_Topup: '',
    Role_Topup_ID: '',
    MainGuildId: '',
    Role_Customer_ID: '',
    Role_PlanPro_ID: '',
    Role_PlanStudio_ID: '',
    // เซิร์ฟหลักของร้านกับยศลูกค้าที่ได้หลังซื้อของจริง ว่าง = ยังไม่มอบยศเซิร์ฟหลัก
    MainGuild_ID: '',
    Role_Customer_ID: '',
    ApiKey: '',
    ProfitPercent: 50,
    Color: '#e12d84',
    HomeImage: 'https://images.pexels.com/photos/16383427/pexels-photo-16383427/free-photo-of-a-cat-in-front-of-galaxy-background.jpeg?auto=compress&cs=tinysrgb&w=1200&h=400&fit=crop'
});

function cleanId(raw) {
    const value = String(raw ?? '').replace(/[^0-9]/g, '').slice(0, 24);
    return /^\d{15,24}$/.test(value) ? value : '';
}

function cleanAdminIds(raw) {
    const list = Array.isArray(raw) ? raw : String(raw ?? '').split(/[\s,]+/);
    return [...new Set(list.map(cleanId).filter(Boolean))];
}

function cleanWalletPhone(raw) {
    const digits = String(raw ?? '').replace(/[^0-9]/g, '');
    return /^0\d{9}$/.test(digits) || /^\d{13}$/.test(digits) ? digits : '';
}

function sanitizeBotConfig(raw = {}) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const profit = Number(src.ProfitPercent);
    return {
        TokenBot: String(src.TokenBot || '').trim(),
        AdminID: cleanAdminIds(src.AdminID),
        WalletPhone: cleanWalletPhone(src.WalletPhone),
        Channel_Order_Customer: cleanId(src.Channel_Order_Customer),
        Channel_Order_Admin: cleanId(src.Channel_Order_Admin),
        Channel_Topup: cleanId(src.Channel_Topup),
        Role_Topup_ID: cleanId(src.Role_Topup_ID),
        MainGuildId: cleanId(src.MainGuildId),
        Role_Customer_ID: cleanId(src.Role_Customer_ID),
        Role_PlanPro_ID: cleanId(src.Role_PlanPro_ID),
        Role_PlanStudio_ID: cleanId(src.Role_PlanStudio_ID),
        MainGuild_ID: cleanId(src.MainGuild_ID),
        Role_Customer_ID: cleanId(src.Role_Customer_ID),
        ApiKey: String(src.ApiKey || '').trim(),
        ProfitPercent: Number.isFinite(profit) && profit >= 0 && profit <= 500
            ? profit
            : DEFAULT_BOT_CONFIG.ProfitPercent,
        Color: /^#[0-9a-fA-F]{6}$/.test(String(src.Color || ''))
            ? String(src.Color)
            : DEFAULT_BOT_CONFIG.Color,
        HomeImage: typeof src.HomeImage === 'string' && src.HomeImage.trim()
            ? src.HomeImage.trim()
            : DEFAULT_BOT_CONFIG.HomeImage
    };
}

// ค่าจากสภาพแวดล้อมทับไฟล์เฉพาะตัวที่ตั้งไว้จริง ตัวที่ไม่ได้ตั้ง
// ไม่ไปล้างค่าจากไฟล์ทิ้ง
function envOverrides(env = {}) {
    const out = {};
    const set = (key, value) => {
        if (value !== undefined && String(value).trim() !== '') out[key] = value;
    };
    set('TokenBot', env.DISCORD_BOT_TOKEN);
    set('ApiKey', env.XM_API_KEY);
    set('AdminID', env.ADMIN_DISCORD_IDS);
    set('WalletPhone', env.MEOVV_WALLET_PHONE);
    set('Channel_Order_Customer', env.MEOVV_CHANNEL_ORDER_CUSTOMER);
    set('Channel_Order_Admin', env.MEOVV_CHANNEL_ORDER_ADMIN);
    set('Channel_Topup', env.MEOVV_CHANNEL_TOPUP);
    set('Role_Topup_ID', env.MEOVV_ROLE_TOPUP_ID);
    set('MainGuildId', env.MEOVV_MAIN_GUILD_ID);
    set('Role_Customer_ID', env.MEOVV_ROLE_CUSTOMER_ID);
    set('Role_PlanPro_ID', env.MEOVV_ROLE_PLAN_PRO_ID);
    set('Role_PlanStudio_ID', env.MEOVV_ROLE_PLAN_STUDIO_ID);
    set('MainGuild_ID', env.MEOVV_MAIN_GUILD_ID);
    set('Role_Customer_ID', env.MEOVV_ROLE_CUSTOMER_ID);
    set('ProfitPercent', env.MEOVV_PROFIT_PERCENT);
    set('Color', env.MEOVV_EMBED_COLOR);
    set('HomeImage', env.MEOVV_HOME_IMAGE);
    return out;
}

function loadBotConfig({ configPath = path.join(__dirname, 'config.json'), env = process.env } = {}) {
    let fromFile = {};
    try {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        if (parsed && typeof parsed === 'object') fromFile = parsed;
    } catch {
        // ไม่มีไฟล์หรือไฟล์เสีย ใช้ค่าเริ่มต้นปลอดภัย บอทต้องเริ่มได้
        // ฝั่งเว็บ (lib/store.js saveBotConfig) เขียนไฟล์นี้ให้เองเมื่อ
        // แอดมินบันทึกค่า แล้วรีสตาร์ตบอทให้อ่านค่าใหม่
        fromFile = {};
    }
    return sanitizeBotConfig({ ...DEFAULT_BOT_CONFIG, ...fromFile, ...envOverrides(env) });
}

module.exports = loadBotConfig();
module.exports.loadBotConfig = loadBotConfig;
module.exports.sanitizeBotConfig = sanitizeBotConfig;
module.exports.DEFAULT_BOT_CONFIG = DEFAULT_BOT_CONFIG;
