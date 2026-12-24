// DiscordStoreV2 — ร้านค้าในแชท Discord ด้วย แผงปุ่มแบบใหม่ (เฟส 3 ส่วน C)
// คำสั่ง /store เปิดแคตตาล็อก (เห็นเฉพาะคนกด เห็นเฉพาะผู้กด) ตะกร้า/ของขวัญ/รหัสแนะนำ
// จ่าย PromptPay (QR + ส่งสลิป) หรือซองอั่งเปา TrueMoney แล้วส่งของ/ให้ยศอัตโนมัติ
//
// ตรรกะ/ชุดข้อมูลที่ส่ง อยู่ใน lib/discordStoreV2.js (ESM) ไฟล์นี้เป็นชั้น Discord (CJS)
// ข้อมูลร้าน/ออเดอร์/การตัดสินเงินใช้ระบบเดิมทั้งหมดแบบไม่แก้ไฟล์เดิม:
//   lib/store.js      createStoreManager (DB SQLite ตัวเดียวกับเว็บ, WAL)
//   lib/payments.js   buildPromptPayPayload / verifySlipViaApi
//   lib/voucher.js    redeemTrueMoneyVoucher (รับซองเข้าบัญชีร้านจริง)
//   lib/roleGuard.js  บล็อกยศสิทธิ์ผู้ดูแล (ผ่าน fulfillPaidOrder ใน lib)
//   lib/affiliate.js  กฎรหัสแนะนำ (ผ่าน checkReferralCode ใน lib)
//   lib/orderFinalize.js hook เดียวกับเว็บ เปิดโควตา AI/สิทธิ์แพ็กหลังจ่ายครบ
//     (กันเปิดซ้ำในตัว) — แพ็ก AI/แผนที่จ่ายในแชทต้องผ่านจุดนี้เสมอ
//   lib/slipImage.js  รับรูปสลิปจากไฟล์แนบ (/pay-slip) ถอด QR บนสลิปแล้ว
//     ส่งให้ระบบตรวจเงินเดิมตัดสิน ถอด QR ไม่ได้ = รอแอดมินตรวจรูปมือ
// บอทไม่ตัดสินยอดเงินเอง: ส่งของเฉพาะเมื่อระบบเดิมยืนยันออเดอร์ paid/delivered แล้ว
// กันส่งซ้ำด้วย สมุดบัญชี ใน bot/XM_DATA/discord_store_v2.db (ไฟล์ *.db อยู่ใน .gitignore)
const fs = require('fs');
const path = require('path');
const { SlashCommandBuilder, AttachmentBuilder, MessageFlags, PermissionFlagsBits } = require('discord.js');
const config = require('../config.js');
const { voucherNoPayoutMessage, voucherAmountMismatchMessage, voucherOrderSuccessMessage, mainGuildRoleLine } = require('../../lib/voucherMessages.cjs');
const { grantMainGuildRolesForOrder } = require('./mainGuildRole');

const ROOT_DIR = path.join(__dirname, '..', '..');
const BOT_DIR = path.join(__dirname, '..');
// เส้นทางสัมพัทธ์ยึดรากโปรเจกต์เหมือนเว็บและ CatCards ไม่ยึด cwd ของบอท
// ไม่งั้นร้านในแชทกับเว็บจะอ่านค่าตั้งค่าและฐานการ์ดคนละไฟล์เงียบ ๆ
const BOT_DATA_DIR = require('../dataDir.js').resolveDataDir();
const LEDGER_DB_PATH = path.join(BOT_DATA_DIR, 'discord_store_v2.db');
const EPHEMERAL = { flags: MessageFlags.Ephemeral };
const DISABLED_MESSAGE = '🛍️ ร้านในแชทปิดอยู่แป๊บหนึ่ง (โหลดร้านไม่สำเร็จ) อย่างอื่นของบอทยังใช้ได้ปกติ รอสักครู่แล้วลองกดอีกที จะลองโหลดใหม่ให้เอง';

// โหลด lib (ESM) แบบเดียวกับ CatCards / bot/index.js
let libsPromise = null;
let libsError = null;
let libsRetryAt = 0;
function loadLibs() {
    // โหลดพลาดชั่วคราวห้ามปิดร้านถาวร รอสิบห้าวินาทีแล้วลองใหม่เอง
    if (!libsPromise && Date.now() < libsRetryAt) return Promise.resolve(null);
    if (!libsPromise) {
        libsPromise = (async () => {
            const [v2, storeLib, payments, voucher, adminUpgrade, plans, aiQuotaLib, orderFinalize, slipImage, testModeLib, couponsLib, reviewsLib, aiSupportLib, discordSync, analyticsLib] = await Promise.all([
                import('../../lib/discordStoreV2.js'),
                import('../../lib/store.js'),
                import('../../lib/payments.js'),
                import('../../lib/voucher.js'),
                import('../../lib/adminUpgrade.js'),
                import('../../lib/plans.js'),
                import('../../lib/aiQuota.js'),
                import('../../lib/orderFinalize.js'),
                import('../../lib/slipImage.js'),
                import('../../lib/testMode.js'),
                import('../../lib/coupons.js'),
                import('../../lib/reviews.js'),
                import('../../lib/aiSupport.js'),
                import('../../lib/discordSync.js'),
                import('../../lib/analyticsOps.js')
            ]);
            // โฟลเดอร์ข้อมูลเดียวกับแผงโหมดจำลองและแผงขายยศเสมอ
            // เส้นทางสัมพัทธ์ยึดรากโปรเจกต์ ไม่ยึด cwd ของโปรเซส ไม่งั้น
            // ร้านในแชทกับแผงสาธารณะเปิด cat_cards.db คนละไฟล์ ปุ่มเฉพาะตัว
            // จะบอกไม่พบออเดอร์ และกดสร้างครั้งเดียวเกิดออเดอร์สองใบ
            const dataDir = testModeLib.resolveTestDataDir({
                configured: process.env.MEOVV_XM_DATA_DIR,
                baseDir: ROOT_DIR,
                fallbackDir: path.join(BOT_DIR, 'XM_DATA')
            });
            const store = storeLib.createStoreManager(ROOT_DIR, BOT_DIR, { dataDir });
            return {
                v2,
                dataDir,
                store,
                payments,
                voucher,
                slipImage,
                finalizer: orderFinalize.createOrderFinalizer({
                    db: store.db,
                    planManager: plans.createPlanManager(store.db),
                    aiQuota: aiQuotaLib.createAiQuotaManager(store.db)
                }),
                bans: adminUpgrade.createAdminUpgradeManager(store.db),
                // ตัวเลข funnel ฝั่ง Discord ฐานเดียวกับเว็บ แยกช่องกันตอนสรุป
                analytics: (() => { try { return analyticsLib.createAnalytics(store.db, { salt: process.env.SESSION_SECRET || '' }); } catch { return null; } })(),
                couponsLib,
                aiSupportLib,
                // รีวิวจริงจากตารางเดิม ถ้าเปิดไม่ได้แผงร้านยังต้องใช้ได้ (โชว์ว่าไม่มีรีวิว)
                reviews: (() => { try { return reviewsLib.createReviewManager(store.db); } catch { return null; } })(),
                reviewsLib,
                carts: v2.createCartStore(),
                ledger: createLedger(v2),
                testModeLib,
                discordSync,
                // ไฟล์เดียวกับออเดอร์จำลองฝั่งแผงสาธารณะเป๊ะ ๆ
                testStore: testModeLib.createTestModeStore({
                    dbPath: path.join(dataDir, 'cat_cards.db')
                })
            };
        })().catch(err => {
            libsError = err;
            libsPromise = null;
            libsRetryAt = Date.now() + 15000;
            console.error(`[DiscordStoreV2] ❌ ปิดร้านค้าในแชทชั่วคราว จะลองโหลดใหม่เองใน 15 วินาที: ${err.message}`);
            return null;
        });
    }
    return libsPromise;
}

// สมุดบัญชี กันส่งของ/ให้ยศซ้ำ เก็บลง SQLite แยกไฟล์ (gitignore *.db) ข้ามการรีสตาร์ทบอทได้
// ถ้าเปิด DB ไม่ได้ ใช้หน่วยความจำแทนและเตือนใน log (กันซ้ำได้เฉพาะรอบการรันนี้)
function createLedger(v2) {
    try {
        fs.mkdirSync(BOT_DATA_DIR, { recursive: true });
        const { DatabaseSync } = require('node:sqlite');
        const db = new DatabaseSync(LEDGER_DB_PATH);
        db.exec(`PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS fulfillment_ledger (
                key TEXT PRIMARY KEY,
                created_at TEXT NOT NULL
            );`);
        const hasStmt = db.prepare('SELECT key FROM fulfillment_ledger WHERE key = ?');
        const putStmt = db.prepare('INSERT OR IGNORE INTO fulfillment_ledger (key, created_at) VALUES (?, ?)');
        return {
            has: key => Boolean(hasStmt.get(String(key))),
            record: key => { putStmt.run(String(key), new Date().toISOString()); }
        };
    } catch (err) {
        console.error(`[DiscordStoreV2] ⚠️ เปิด ledger DB ไม่สำเร็จ ใช้หน่วยความจำแทน: ${err.message}`);
        return v2.createMemoryLedger();
    }
}

// ---------- คำสั่ง ----------
const commands = [
    new SlashCommandBuilder().setName('store')
        .setDescription('🛍️ เปิดร้านค้าในแชท เลือกสินค้าใส่ตะกร้า จ่าย PromptPay/TrueMoney')
        .addUserOption(o => o.setName('ของขวัญให้').setDescription('ซื้อเป็นของขวัญให้เพื่อน (ของ/ยศเข้าบัญชีเพื่อน)').setRequired(false))
        .addStringOption(o => o.setName('รหัสแนะนำ').setDescription('รหัสแนะนำของเพื่อน (ใช้รหัสตัวเองไม่ได้)').setRequired(false)),
    new SlashCommandBuilder().setName('pay-slip')
        .setDescription('🧾 แนบรูปสลิป PromptPay เพื่อจ่ายออเดอร์ร้านในแชท')
        .addStringOption(o => o.setName('เลขออเดอร์').setDescription('เลขออเดอร์จากหน้าจ่ายเงิน เช่น MV-XXXXXX').setRequired(true))
        .addAttachmentOption(o => o.setName('รูปสลิป').setDescription('รูปสลิปจากแอปธนาคาร (.png .jpg .webp ไม่เกิน 5 MB)').setRequired(true))
];

// ---------- ตัวช่วย ----------
const inFlightOrders = new Set(); // กันกดจ่ายออเดอร์เดิมซ้ำพร้อมกัน
const inFlightCheckouts = new Set(); // กันกดสร้างออเดอร์จากตะกร้าเดิมซ้ำพร้อมกัน
const paymentCooldown = new Map(); // userId -> เวลาส่งสลิป/ซองครั้งล่าสุด
const askCooldown = new Map(); // userId -> เวลาถาม AI ประจำร้านครั้งล่าสุด

function accentColor() {
    const hex = /^#[0-9a-fA-F]{6}$/.test(String(config.Color || '')) ? config.Color : '#e12d84';
    return parseInt(hex.slice(1), 16);
}

function webBaseUrl() {
    // ใช้ตัวกลางเดียวกับแผงอื่น: เอาเฉพาะโดเมนหลักของเว็บ
    // เดิมหยิบ WEB_URL ดิบ ๆ ถ้าค่ามีเส้นทางต่อท้ายหรือเป็นโดเมนหลังบ้าน
    // ลิงก์จ่ายบนเว็บจะเปิดเจอหน้าไม่พบหน้านี้ ทั้งที่ออเดอร์ปกติ
    const { publicWebBase } = require('../XM_EM/XM_HoMe');
    return publicWebBase();
}

function bannerUrl() {
    // คืนเฉพาะภาพที่เจ้าของตั้งเองต่างจากภาพตั้งต้นของระบบ
    // ยังใช้ภาพตั้งต้นอยู่คืนค่าว่าง แผงร้านใช้ตะกร้าเคลื่อนไหว
    // ต้นฉบับ Google Noto แทน เดิมภาพตั้งต้นถูกนับเป็นภาพเจ้าของ
    // ทุกครั้ง ภาพหัวร้านในแชทเลยนิ่งทั้งที่ตัวประกอบแผงเตรียมไว้แล้ว
    const { ownerHomeImageUrl } = require('../XM_EM/XM_HoMe');
    return ownerHomeImageUrl();
}

function catalogProducts(libs) {
    return libs.v2.sellableProducts(libs.store.listPublicStock());
}

// ข้อความออเดอร์จำลองในห้องต้องตรงสถานะทุกขั้น ใช้ตัวซิงก์เดียวกับ
// แผงโหมดจำลอง แก้ข้อความเดิมเสมอ ไม่โพสต์ใบใหม่ทับ
async function syncTestOrderMessage(interaction, order) {
    try {
        const TestMode = require('./TestMode');
        const testLibs = await TestMode.loadLibs();
        if (!testLibs) return null;
        return await TestMode.syncPublicTestOrderMessage(
            testLibs, interaction, order, interaction.channel);
    } catch {
        return null;
    }
}

// อ่านใบล่าสุดจากฐานข้อมูลหลังซิงก์สาธารณะ ข้อความเฉพาะตัวในร้านแชท
// ต้องตรงสถานะจริงทุกขั้น สร้าง ส่งสลิป ตัดสิน ยกเลิก ไม่ใช้ภาพสถานะ
// ก่อนซิงก์ที่อีกทางอาจเปลี่ยนไปแล้วระหว่างรอ
function freshTestOrder(libs, order) {
    if (!order?.ref) return order;
    try {
        return libs?.testStore?.getTestOrder?.(order.ref) || order;
    } catch {
        return order;
    }
}

// ข้อความแผงแบบใหม่ไม่มี content เปล่า ตัวหนังสืออยู่ในคอมโพเนนต์
// ต้องอ่านทุกชั้น ไม่งั้นรับใบจากข้อความสาธารณะไม่เจอทั้งที่เห็นอยู่
function messageAllText(message) {
    const parts = [String(message?.content || '')];
    const walk = node => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) { node.forEach(walk); return; }
        const raw = typeof node.toJSON === 'function' ? node.toJSON() : node;
        if (!raw || typeof raw !== 'object') return;
        for (const key of ['content', 'title', 'description', 'custom_id', 'customId', 'label', 'value', 'name']) {
            if (typeof raw[key] === 'string') parts.push(raw[key]);
        }
        if (Array.isArray(raw.components)) walk(raw.components);
        if (Array.isArray(raw.fields)) walk(raw.fields);
        if (raw.accessory) walk(raw.accessory);
        if (raw.data && typeof raw.data === 'object') walk(raw.data);
    };
    walk(message?.embeds || []);
    walk(message?.components || []);
    return parts.join('\n');
}

// ใบอยู่บนข้อความสาธารณะแต่ไม่อยู่ในฐานเครื่องนี้ รับเข้าฐานก่อน
// ข้อความเฉพาะตัวจะได้ไม่บอกไม่พบทั้งที่สาธารณะเดินอยู่ตรงหน้า
function adoptOrderFromMessage(libs, interaction, ref) {
    try {
        const existing = libs.testStore.getTestOrder(ref);
        if (existing) return existing;
        const parsed = libs.discordSync?.parsePublicTestOrderText
            ? libs.discordSync.parsePublicTestOrderText(messageAllText(interaction?.message), ref)
            : null;
        if (!parsed || !parsed.buyerId) return null;
        return libs.testStore.adoptTestOrder({
            ...parsed,
            guildId: interaction.guildId,
            publicChannelId: interaction.channelId || interaction.channel?.id || '',
            publicMessageId: interaction.message?.id || ''
        });
    } catch {
        return null;
    }
}

async function syncedFreshTestOrder(libs, interaction, order) {
    if (order?.ref) await syncTestOrderMessage(interaction, order);
    return freshTestOrder(libs, order);
}

function testResultNote(out, fresh, okNote) {
    if (fresh && out?.order && fresh.status !== out.order.status) {
        return 'สถานะล่าสุดของออเดอร์จำลองใบนี้ตามด้านล่าง';
    }
    return out?.ok ? okNote : `❌ ${out?.reason || 'ทำรายการไม่สำเร็จ'}`;
}

// โฟลเดอร์สลิปส่วนตัวต้องเป็นโฟลเดอร์เดียวกับที่เว็บอ่าน ใช้โฟลเดอร์
// ข้อมูลที่แก้เส้นทางแล้วยึดรากโปรเจกต์ ไม่หยิบ MEOVV_XM_DATA_DIR ดิบ
// มาต่อท้าย เพราะค่าแบบสัมพัทธ์จะตีความตามโฟลเดอร์ทำงานของโปรเซส
// สลิปจะไปตกคนละโฟลเดอร์กับที่เว็บเสิร์ฟให้แอดมินดู
function resolvePrivateSlipsDir(libs) {
    const configured = String(process.env.MEOVV_PRIVATE_SLIPS_DIR || '')
        .trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    if (configured) {
        return path.isAbsolute(configured)
            ? path.resolve(configured)
            : path.resolve(ROOT_DIR, configured);
    }
    return path.join(libs?.dataDir || BOT_DATA_DIR, 'private-slips');
}

function guildTestModeOn(libs, guildId) {
    if (!guildId) return false;
    try {
        return libs.testModeLib.isTestModeOn(libs.store.getGuildSettings(guildId));
    } catch {
        return false;
    }
}

// คูปองที่ร้านตั้งใจโชว์สาธารณะเท่านั้น โค้ดที่ลูกค้ากรอกเองเช็กแยกในตะกร้า
// ไม่หยิบคูปองทุกใบในระบบมาโชว์ เพราะบางใบอาจเป็นโค้ดเฉพาะคน
function publicCouponSummaries(libs) {
    try {
        const shown = libs.store.listCoupons().filter(c => c.public === true || c.isPublic === true);
        return libs.couponsLib.summarizeCouponsForShop(shown);
    } catch {
        return [];
    }
}

function reviewSummaries(libs) {
    try {
        if (!libs.reviews) return { byProduct: [], overall: null };
        const reviews = libs.reviews.listPublicReviews({ limit: 50 });
        return {
            byProduct: libs.reviewsLib.summarizeReviewsByProduct(reviews),
            overall: libs.reviewsLib.summarizeReviewsOverall(reviews)
        };
    } catch {
        return { byProduct: [], overall: null };
    }
}

function catalogPayload(libs, interaction) {
    const session = libs.carts.get(interaction.guildId, interaction.user.id);
    const reviews = reviewSummaries(libs);
    return libs.v2.buildCatalogPayload({
        products: catalogProducts(libs),
        page: session.page,
        category: session.category,
        ownerId: interaction.user.id,
        cartCount: libs.carts.totalQty(session),
        bannerUrl: bannerUrl(),
        accentColor: accentColor(),
        testMode: guildTestModeOn(libs, interaction.guildId),
        coupons: publicCouponSummaries(libs),
        reviewSummaries: reviews.byProduct,
        reviewsOverall: reviews.overall
    });
}

async function cartPayload(libs, interaction) {
    const session = libs.carts.get(interaction.guildId, interaction.user.id);
    const products = catalogProducts(libs);
    const { subtotal } = libs.v2.resolveCartLines(session, products);
    let couponPreview = null;
    if (session.couponCode) {
        try {
            couponPreview = libs.store.previewCoupon({ code: session.couponCode, price: subtotal, guildId: '' });
        } catch {
            couponPreview = null;
        }
    }
    const guildCtx = await guildOptionsFor(interaction, libs, session.giftUserId || interaction.user.id);
    return libs.v2.buildCartPayload({
        session,
        products,
        ownerId: interaction.user.id,
        accentColor: accentColor(),
        couponPreview,
        coupons: publicCouponSummaries(libs),
        guildOptions: guildCtx.options,
        mainGuildId: guildCtx.mainGuildId,
        currentGuildId: guildCtx.currentGuildId
    });
}

function banMessage(libs, userId) {
    try {
        const ban = libs.bans.getStoreBan(userId);
        return ban ? `บัญชีนี้ถูกระงับการใช้ร้านชั่วคราว${ban.reason ? `: ${ban.reason}` : ''}` : '';
    } catch {
        return '';
    }
}

function walletPhone(libs) {
    return libs.store.sanitizeBotConfig(libs.store.readBotConfigRaw()).WalletPhone;
}

// ปลายทางเงินตามเจ้าของออเดอร์: ออเดอร์ยศเข้าเบอร์เจ้าของเซิร์ฟนั้นเท่านั้น
// เซิร์ฟไม่ตั้งเบอร์ = คืนว่างให้บล็อกการจ่าย ไม่หยิบเบอร์ร้านหลักมาแทน
function orderWalletPhone(libs, order) {
    if (order?.source === 'guild_role') {
        const guildId = String(order.guildId || order.items?.[0]?.guildId || '').trim();
        const gs = /^\d{15,22}$/.test(guildId) ? libs.store.getGuildSettings(guildId) : null;
        const phone = String(gs?.walletPhone || '').replace(/\D/g, '');
        return /^0[689]\d{8}$/.test(phone) && phone !== '0800000000' ? phone : '';
    }
    return walletPhone(libs);
}

function shopConfig(libs) {
    const cfg = libs.store.sanitizeBotConfig(libs.store.readBotConfigRaw());
    // ค่าจากสภาพแวดล้อมทับไฟล์เฉพาะตัวที่ตั้งไว้จริง
    return {
        ...cfg,
        MainGuildId: process.env.MEOVV_MAIN_GUILD_ID || cfg.MainGuildId || config.MainGuildId || '',
        Role_Customer_ID: process.env.MEOVV_ROLE_CUSTOMER_ID || cfg.Role_Customer_ID || config.Role_Customer_ID || '',
        Role_PlanPro_ID: process.env.MEOVV_ROLE_PLAN_PRO_ID || cfg.Role_PlanPro_ID || config.Role_PlanPro_ID || '',
        Role_PlanStudio_ID: process.env.MEOVV_ROLE_PLAN_STUDIO_ID || cfg.Role_PlanStudio_ID || config.Role_PlanStudio_ID || ''
    };
}

function mainGuildIdOf(libs) {
    const id = String(shopConfig(libs).MainGuildId || '').replace(/[^0-9]/g, '');
    return /^\d{15,22}$/.test(id) ? id : '';
}

// ตัวเลือกเซิร์ฟปลายทางในตะกร้า: เซิร์ฟหลักมาก่อน เซิร์ฟที่กดอยู่
// และทุกเซิร์ฟที่บอทอยู่และผู้รับสิทธิ์เป็นสมาชิกจริง เดิมดูแค่แคชสมาชิก
// แคชไม่ครบหลังบอทเริ่มใหม่ เซิร์ฟที่อยู่จริงเลยหายจากตัวเลือก ตอนนี้
// เจ้าของเซิร์ฟเห็นทันที ที่เหลือดึงสมาชิกจริงรายเซิร์ฟแบบขนานมีเพดานเวลา
async function guildOptionsFor(interaction, libs, recipientId = '') {
    const mainGuildId = mainGuildIdOf(libs);
    const currentGuildId = /^\d{15,22}$/.test(String(interaction.guildId || ''))
        ? String(interaction.guildId) : '';
    const recipient = String(recipientId || interaction.user.id || '');
    const guilds = [...(interaction.client?.guilds?.cache?.values() || [])];
    const memberChecks = await Promise.all(guilds.map(async guild => {
        if (guild.id === mainGuildId || guild.id === currentGuildId) return true;
        if (recipient && guild.ownerId === recipient) return true;
        if (guild.members?.cache?.has(recipient)
            || guild.members?.cache?.has(interaction.user.id)) return true;
        const fetchOne = id => Promise.race([
            guild.members.fetch(id).catch(() => null),
            new Promise(resolve => setTimeout(() => resolve(null), 2500))
        ]);
        const member = recipient ? await fetchOne(recipient) : null;
        if (member) return true;
        if (recipient && recipient !== interaction.user.id) {
            return Boolean(await fetchOne(interaction.user.id));
        }
        return false;
    }));
    const options = [];
    const seen = new Set();
    const push = (id, name) => {
        if (!/^\d{15,22}$/.test(String(id || '')) || seen.has(id)) return;
        seen.add(id);
        options.push({ id, name: name || '', isMain: id === mainGuildId, isCurrent: id === currentGuildId });
    };
    if (mainGuildId) {
        push(mainGuildId, interaction.client?.guilds?.cache?.get(mainGuildId)?.name || 'เซิร์ฟหลักของร้าน');
    }
    if (currentGuildId) push(currentGuildId, interaction.guild?.name || '');
    guilds.forEach((guild, index) => {
        if (memberChecks[index]) push(guild.id, guild.name || '');
    });
    return { options, mainGuildId, currentGuildId };
}

// ตรวจเซิร์ฟที่เลือกจากค่าจริงตอนกด ไม่เชื่อค่าจากเมนู/ตะกร้าเดิมอย่างเดียว
// บอทต้องอยู่ในเซิร์ฟนั้น และผู้รับสิทธิ์ต้องเป็นสมาชิก (ยกเว้นเซิร์ฟหลัก
// ที่โควตาเปิดรอได้และยศจะค้างบอกเหตุผลถ้ายังไม่ได้เข้าเซิร์ฟหลัก)
async function validateChosenGuild(interaction, libs, guildId, recipientId) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
        return { ok: false, error: 'รหัสเซิร์ฟเวอร์ต้องเป็นตัวเลข 15–22 หลัก เช็กอีกครั้งหน่อย' };
    }
    const guild = interaction.client?.guilds?.cache?.get(cleanId)
        || await interaction.client?.guilds?.fetch(cleanId).catch(() => null);
    if (!guild) {
        return { ok: false, error: 'บอทยังไม่อยู่ในเซิร์ฟนี้ เลยเปิดสิทธิ์ให้ไม่ได้ เชิญบอทเข้าเซิร์ฟนั้นก่อน หรือเลือกเซิร์ฟอื่นในตะกร้า' };
    }
    if (cleanId !== mainGuildIdOf(libs)) {
        const member = guild.members.cache.get(recipientId)
            || await guild.members.fetch(recipientId).catch(() => null);
        if (!member) {
            return { ok: false, error: 'ผู้รับสิทธิ์ยังไม่ได้อยู่ในเซิร์ฟที่เลือก เข้าเซิร์ฟนั้นก่อน หรือเลือกเซิร์ฟอื่นในตะกร้า' };
        }
    }
    return { ok: true, guild, name: guild.name || '' };
}

function statusPayload(libs, interaction, order, deliveryNote = '') {
    const targetGuildId = libs.v2.destinationGuildIdForOrder(order);
    return libs.v2.buildOrderStatusPayload({
        order,
        viewerId: interaction.user.id,
        accentColor: accentColor(),
        deliveryNote,
        targetGuildName: interaction.client?.guilds?.cache?.get(targetGuildId)?.name || '',
        mainGuildId: mainGuildIdOf(libs)
    });
}

// แก้ข้อความเดิมเป็นแผงปุ่มแบบใหม่ ต้องล้างข้อความและการ์ดฝังเดิมออก
// ไม่งั้น Discord ปฏิเสธทั้งข้อความ ปุ่มเลยเหมือนกดแล้วพัง
function toUpdatePayload(payload) {
    if (!payload || typeof payload !== 'object') return payload;
    return {
        ...payload,
        content: null,
        embeds: [],
        attachments: [],
        flags: ((Number(payload.flags) || 0) | 32768) & ~64
    };
}

const STALE_PANEL_NOTE = 'แผงเดิมแก้ไม่ได้ (อาจเป็นข้อความเก่า) เปิดแผงล่าสุดให้ใหม่ด้านล่างนี้ครับ กดต่อจากแผงใหม่ได้เลย';

function isEphemeralMessage(message) {
    if (!message) return false;
    const flags = message.flags;
    if (typeof flags?.has === 'function') return flags.has(MessageFlags.Ephemeral);
    return Boolean(Number(flags) & MessageFlags.Ephemeral);
}

// หัวใจของอาการกดแล้วหน้าไม่เปลี่ยน: ตอบรับ deferUpdate/deferReply ไปแล้ว
// เรียก update()/reply() ซ้ำไม่ได้ discord.js ปฏิเสธว่าตอบไปแล้วทันที
// ทุกการกดจึงตอบรับก่อนโหลดข้อมูล (กันหมดเวลา 3 วินาที) แล้วส่งผลลัพธ์
// ด้วย editReply แก้ข้อความเดิม ถ้าแก้เดิมไม่ได้ (ข้อความเก่าหาย/คนละใบ)
// ส่งข้อความส่วนตัวใหม่พร้อมปุ่มชุดล่าสุดและบอกสั้น ๆ ไม่เงียบ ไม่ทิ้งแผงค้าง
function installResponseRouting(interaction) {
    if (!interaction || interaction.__meovvStoreRouting) return;
    interaction.__meovvStoreRouting = true;
    const originalReply = typeof interaction.reply === 'function'
        ? interaction.reply.bind(interaction) : null;
    const originalUpdate = typeof interaction.update === 'function'
        ? interaction.update.bind(interaction) : null;
    const originalEditReply = typeof interaction.editReply === 'function'
        ? interaction.editReply.bind(interaction) : null;

    const freshPrivatePanel = async payload => {
        if (typeof interaction.followUp === 'function'
            && (interaction.deferred || interaction.replied)) {
            await interaction.followUp({ content: STALE_PANEL_NOTE, ...EPHEMERAL }).catch(() => null);
            return interaction.followUp(payload);
        }
        if (originalReply && !interaction.deferred && !interaction.replied) {
            return originalReply(payload);
        }
        throw new Error('ส่งแผงล่าสุดให้ไม่ได้');
    };
    const editOriginal = async payload => {
        const result = await originalEditReply(payload);
        interaction.__meovvStoreAnswered = true;
        return result;
    };
    if (originalEditReply) interaction.editReply = editOriginal;

    // แผงปุ่มแบบใหม่ทุกใบแก้ข้อความเดิมเมื่อทำได้ ไม่ว่าจะเรียก update หรือ reply มา
    const showPanel = async payload => {
        if ((interaction.deferred || interaction.replied) && originalEditReply) {
            try {
                return await editOriginal(toUpdatePayload(payload));
            } catch {
                return freshPrivatePanel(payload);
            }
        }
        if (originalUpdate) {
            try {
                const result = await originalUpdate(toUpdatePayload(payload));
                interaction.__meovvStoreAnswered = true;
                return result;
            } catch {
                return freshPrivatePanel(payload);
            }
        }
        return freshPrivatePanel(payload);
    };
    if (originalUpdate) interaction.update = showPanel;
    if (originalReply) {
        interaction.reply = async payload => {
            if (!interaction.deferred && !interaction.replied) return originalReply(payload);
            if (Number(payload?.flags) & 32768) return showPanel(payload);
            // ข้อความธรรมดาหลังตอบรับแบบรอคำตอบ (คำสั่ง/ส่งฟอร์ม) แก้ข้อความรอ
            // ให้เป็นคำตอบเลย ส่วนหลังตอบรับแบบแก้แผงเดิม ส่งตามหลังส่วนตัว
            // จะได้ไม่ลบแผงร้านทิ้งเหลือแค่ข้อความผิดพลาด
            if (interaction.__meovvStoreDeferredKind === 'reply'
                && !interaction.__meovvStoreAnswered && originalEditReply) {
                const { flags, ...rest } = (payload && typeof payload === 'object') ? payload : {};
                try {
                    return await editOriginal(
                        (payload && typeof payload === 'object') ? rest : payload);
                } catch {
                    return interaction.followUp(payload);
                }
            }
            return interaction.followUp(payload);
        };
    }
}

// ตอบรับทันทีที่รับการกด ก่อนโหลดระบบร้านหรืออ่านข้อมูลช้า ๆ
// ปุ่มบนข้อความส่วนตัว: ตอบรับแบบแก้เดิม แล้วแก้แผงเดิมให้เห็นหน้าใหม่
// ปุ่มบนข้อความสาธารณะ/คำสั่ง/ส่งฟอร์ม: ตอบรับส่วนตัว ไม่แก้ทับสาธารณะ
// ปุ่มที่ต้องเปิดฟอร์มตอบรับก่อนไม่ได้ เปิดฟอร์มคือการตอบรับในตัว
async function ackInteraction(interaction, kind) {
    installResponseRouting(interaction);
    if (interaction.deferred || interaction.replied) return;
    try {
        if (kind === 'update' && typeof interaction.deferUpdate === 'function') {
            interaction.__meovvStoreDeferredKind = 'update';
            await interaction.deferUpdate();
        } else if (typeof interaction.deferReply === 'function') {
            interaction.__meovvStoreDeferredKind = 'reply';
            await interaction.deferReply(EPHEMERAL);
        }
    } catch {
        // ตอบรับพลาด (หมดเวลา/ตอบไปแล้วจากทางอื่น) ปล่อยให้ขั้นส่งผลลัพธ์
        // ลองแก้เดิมหรือส่งส่วนตัวใหม่เอง ไม่กลืนเงียบทั้งแผง
        interaction.__meovvStoreDeferredKind = '';
    }
}

async function replyError(interaction, message) {
    installResponseRouting(interaction);
    const payload = { content: `❌ ${message}`, ...EPHEMERAL };
    try {
        return await interaction.reply(payload);
    } catch {
        if (typeof interaction.followUp === 'function'
            && (interaction.deferred || interaction.replied)) {
            return interaction.followUp(payload).catch(() => null);
        }
        return null;
    }
}

// แจ้งห้องแอดมินแบบ best-effort (ไม่ใส่ของที่ส่งมอบ/ข้อมูลลับ)
// ห้องแจ้งเตือนที่เซิร์ฟตั้งไว้เองชนะเสมอ ห้องรวมเก่าใช้เฉพาะเมื่อเซิร์ฟ
// ไม่ได้ตั้งไว้ เดิมหยิบห้องรวมอย่างเดียว ค่าเก่าชี้ห้องกฎกติกาออเดอร์
// จากร้านในแชทเลยลงห้องกฎแทนห้องแจ้งเตือนที่ตั้งไว้ทุกใบ
async function notifyAdmin(interaction, order, headline) {
    try {
        const guildId = String(
            libsCache?.v2?.destinationGuildIdForOrder?.(order)
            || interaction.guildId || interaction.guild?.id || '');
        let guildSettings = null;
        try {
            guildSettings = /^\d{15,22}$/.test(guildId)
                ? libsCache?.store.getGuildSettings(guildId) : null;
        } catch {}
        const globalChannelId = String(
            libsCache?.store.sanitizeBotConfig(libsCache.store.readBotConfigRaw()).Channel_Order_Admin
            || config.Channel_Order_Admin || ''
        ).replace(/[^0-9]/g, '');
        const channelId = libsCache?.v2?.resolveOrderNotifyChannelId
            ? libsCache.v2.resolveOrderNotifyChannelId({ guildSettings, globalChannelId })
            : globalChannelId;
        if (!/^\d{15,22}$/.test(channelId)) return;
        const channel = interaction.client.channels.cache.get(channelId)
            || await interaction.client.channels.fetch(channelId).catch(() => null);
        // ห้องปลายทางชื่อห้องกฎกติกาไม่ใช่ห้องแจ้งเตือน ไม่ส่งลงห้องนั้น
        // เงียบ ๆ ให้บันทึกเหตุผลไว้ แอดมินจะได้ตั้งห้องแจ้งเตือนให้ถูก
        const isRulesRoom = libsCache?.v2?.isRulesChannelName
            ? libsCache.v2.isRulesChannelName(channel?.name)
            : /กฎ|กติกา|ระเบียบ|\brules?\b/i.test(String(channel?.name || ''));
        if (channel && isRulesRoom) {
            console.warn(`[DiscordStoreV2] แจ้งออเดอร์ ${order.ref} ไม่ได้: ห้องปลายทางที่ตั้งไว้เป็นห้องกฎกติกา ตั้งห้องแจ้งเตือนประจำเซิร์ฟก่อน`);
            return;
        }
        if (channel?.isTextBased()) {
            await channel.send(`🛍️ **${headline}**\nออเดอร์ \`${order.ref}\` · ${order.title}\nยอด ฿${order.price} · จ่ายแล้ว ฿${order.paidAmount} · สถานะ ${order.status}\nผู้ซื้อ <@${order.discordUserId}>${order.giftDiscordId ? ` · ของขวัญให้ <@${order.giftDiscordId}>` : ''}`);
        }
    } catch {}
}
let libsCache = null;

// ตัวเลข funnel ฝั่ง Discord: ดูสินค้า ใส่ตะกร้า สร้างออเดอร์ จ่ายสำเร็จ ได้สิทธิ์
// บันทึกพลาดห้ามขวางการขาย ใบจำลองแยกถังใน analytics เอง
function recordFunnel(libs, event) {
    try {
        if (libs?.analytics?.recordShopJourneyStep) {
            libs.analytics.recordShopJourneyStep({ channel: 'discord', ...event });
        } else {
            libs?.analytics?.record({ channel: 'discord', ...event });
        }
    } catch {}
}
function recordOrderFunnel(libs, order, step) {
    try { libs?.analytics?.recordShopOrderStep(order, step, { channel: 'discord' }); } catch {}
}

// ส่งของ/ให้ยศหลังระบบเดิมยืนยันชำระแล้ว — hook ที่ระบบเดิมเรียกซ้ำได้ (ทำซ้ำได้ไม่ซ้ำซ้อน)
// ใช้ทั้งหลังจ่ายในแชท และตอนผู้ใช้กดเช็กสถานะ (ลองให้ยศ/ส่ง DM ที่ค้างซ้ำให้เอง)
async function onOrderPaid(libs, interaction, order) {
    // สิทธิ์ลงเซิร์ฟปลายทางที่บันทึกในออเดอร์เท่านั้น ไม่ใช้เซิร์ฟที่กดจ่าย/
    // กดเช็กสถานะแทน ใบผูกเซิร์ฟที่ยังไม่ระบุปลายทางไม่เปิดสิทธิ์เดาเอง
    const targetGuildId = libs.v2.destinationGuildIdForOrder(order);
    const needsTargetGuild = libs.v2.orderNeedsTargetGuild(order);
    const guild = targetGuildId
        ? (interaction.guild?.id === targetGuildId
            ? interaction.guild
            : interaction.client?.guilds?.cache?.get(targetGuildId)
                || await interaction.client?.guilds?.fetch(targetGuildId).catch(() => null))
        : null;
    // เปิดโควตา AI/สิทธิ์แพ็กผ่าน hook เดียวกับเว็บก่อนส่งของ/ให้ยศ
    // ทำซ้ำได้ไม่ซ้ำซ้อน: กดเช็กสถานะซ้ำไม่เปิดซ้ำ ไม่รีเซ็ตโทเคนที่ใช้ไป
    const entitlement = needsTargetGuild && !targetGuildId
        ? {
            grants: [], duplicates: [],
            pending: [{ kind: 'target_guild', reason: 'missing_target_guild' }],
            errors: ['ออเดอร์นี้ยังไม่ได้เลือกเซิร์ฟที่จะเปิดสิทธิ์ เลือกเซิร์ฟในหน้าจ่ายเงินก่อน สิทธิ์ถึงจะเปิดให้ถูกเซิร์ฟ']
        }
        : libs.finalizer.finalizeOrderEntitlements(order, { guildId: targetGuildId });
    if (['paid', 'delivered'].includes(order.status) && Number(order.price || 0) > 0
        && Number(order.paidAmount || 0) >= Number(order.price || 0) - 0.01 && !order.refundedAt) {
        recordOrderFunnel(libs, order, 'paid');
        if (order.status === 'delivered' || entitlement.grants.length > 0 || entitlement.duplicates.length > 0) {
            recordOrderFunnel(libs, order, 'entitlement_granted');
        }
    }
    if (entitlement.errors.length) {
        console.error(`[DiscordStoreV2] ออเดอร์ ${order.ref} เปิดสิทธิ์ไม่ครบ: ${entitlement.errors.join(' | ')}`);
    }
    const result = await libs.v2.fulfillPaidOrder({
        order,
        ledger: libs.ledger,
        guildId: targetGuildId,
        getRole: async roleId => {
            if (!guild) return null;
            return guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null);
        },
        grantRole: async (role, recipientId) => {
            const member = guild.members.cache.get(recipientId)
                || await guild.members.fetch(recipientId).catch(() => null);
            if (!member) throw new Error('ผู้รับไม่ได้อยู่ในเซิร์ฟที่จะเปิดสิทธิ์ เลยให้ยศไม่ได้');
            const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
            if (!me || Number(role.position) >= Number(me.roles.highest.position)) {
                throw new Error(`ยศ ${role.name} อยู่สูงกว่ายศบอท แอดมินต้องลากยศบอทขึ้นเหนือยศนี้ก่อน`);
            }
            if (!member.roles.cache.has(role.id)) {
                await member.roles.add(role, `meovv Discord Store ${order.ref}`);
            }
        },
        deliver: async ({ recipientId, deliveredItem, isGift }) => {
            const user = await interaction.client.users.fetch(recipientId);
            const giftLine = isGift
                ? `\n🎁 คุณได้ของขวัญจากร้าน meovv${order.giftMessage ? `: “${order.giftMessage}”` : ''}`
                : '';
            await user.send(`🎉 **ส่งออเดอร์ \`${order.ref}\` แล้ว**${giftLine}\n**${order.title}**\n\`\`\`\n${String(deliveredItem).slice(0, 1500)}\n\`\`\`\nขอบคุณที่อุดหนุนร้าน meovv ครับ`);
        }
    });
    if (result.blockedRoles.length) {
        console.warn(`[DiscordStoreV2] ⛔ บล็อกยศสิทธิ์สูงออเดอร์ ${order.ref}: ${result.blockedRoles.map(r => r.reason).join(' | ')}`);
    }
    result.targetGuildId = targetGuildId;
    result.targetGuildName = guild?.name || '';
    // ยศสินค้าแบบมีวันหมดอายุในเซิร์ฟปลายทาง บันทึกไว้ถอดยศเมื่อครบกำหนด
    if (targetGuildId && result.grantedRoles.length) {
        const recipientId = String(order.giftDiscordId || order.discordUserId || '');
        for (const roleId of result.grantedRoles) {
            const item = (Array.isArray(order.items) ? order.items : [])
                .find(i => String(i?.roleId || '') === roleId && Number(i?.durationDays) > 0);
            if (!item) continue;
            try {
                libs.store.recordRoleGrant({
                    guildId: targetGuildId, discordUserId: recipientId,
                    roleId, roleTitle: item.title || order.title,
                    orderRef: order.ref, durationDays: Number(item.durationDays)
                });
            } catch {}
        }
    }
    // ยศในเซิร์ฟหลักของร้าน: ลูกค้าทุกออเดอร์ + ยศแพ็ก
    // ยศสินค้าไปลงเซิร์ฟปลายทางด้านบนแล้ว ปลายทางไม่ใช่เซิร์ฟหลักจึงไม่มอบซ้ำที่นี่
    // มอบทันทีหลังจ่ายครบทุกช่องทาง กันมอบซ้ำด้วยเช็กยศที่มีอยู่ก่อน
    // ยศสิทธิ์ผู้ดูแล/สูงกว่าบอทถูกบล็อกและบอกเหตุผล ไม่มอบเงียบ
    result.mainGuildRole = null;
    result.mainGuildRoles = [];
    if (!order.isTest && ['paid', 'delivered'].includes(order.status)) {
        try {
            const recipientId = String(order.giftDiscordId || order.discordUserId || '');
            const cfg = shopConfig(libs);
            const out = await grantMainGuildRolesForOrder(
                interaction.client, cfg, order, recipientId,
                `meovvverse order ${order.ref}`,
                { includeProductRoles: !targetGuildId || targetGuildId === mainGuildIdOf(libs) }
            );
            for (const entry of out.entries || []) {
                const confirmed = out.granted.includes(entry.roleId) || out.already.includes(entry.roleId);
                const problem = [...out.pending, ...out.blocked].find(x => x.roleId === entry.roleId);
                result.mainGuildRoles.push({
                    roleId: entry.roleId, roleName: entry.title,
                    guildId: out.guildId, guildName: out.guildName,
                    confirmed, pending: !confirmed, reason: problem?.reason || ''
                });
                if (confirmed && entry.durationDays > 0) {
                    try {
                        libs.store.recordRoleGrant({
                            guildId: out.guildId, discordUserId: recipientId,
                            roleId: entry.roleId, roleTitle: entry.title,
                            orderRef: order.ref, durationDays: entry.durationDays
                        });
                    } catch {}
                }
            }
            result.mainGuildRole = result.mainGuildRoles[0] || null;
        } catch (err) {
            console.error(`[DiscordStoreV2] มอบยศเซิร์ฟหลักออเดอร์ ${order.ref} ไม่สำเร็จ: ${err.message}`);
            result.mainGuildRole = { confirmed: false, pending: true, roleName: 'ลูกค้า', guildName: '' };
        }
    }
    result.entitlement = entitlement;
    return result;
}

function fulfillmentNote(result) {
    const notes = [];
    const targetName = result?.targetGuildName || 'เซิร์ฟที่เลือกไว้';
    for (const grant of result?.entitlement?.grants || []) {
        if (grant.kind === 'plan') notes.push(`⭐ เปิดแพ็ก ${grant.planId} ให้เซิร์ฟ ${targetName} แล้ว${grant.expiresAt ? ` (ถึง ${String(grant.expiresAt).slice(0, 10)})` : ''}`);
        if (grant.kind === 'ai_pack') notes.push(`🤖 เปิดโควตา AI ประจำเซิร์ฟ ${targetName} แล้ว`);
    }
    for (const err of result?.entitlement?.errors || []) notes.push(`⏳ ${err}`);
    if (result?.grantedRoles?.length) notes.push(`👑 มอบยศของสินค้าในเซิร์ฟ ${targetName} ให้ผู้รับแล้ว`);
    for (const mainRole of result?.mainGuildRoles?.length ? result.mainGuildRoles : (result?.mainGuildRole ? [result.mainGuildRole] : [])) {
        notes.push(mainGuildRoleLine({
            roleTitle: mainRole.roleName,
            guildName: mainRole.guildName,
            confirmed: Boolean(mainRole.confirmed),
            pending: Boolean(mainRole.pending)
        }));
        if (mainRole.pending && mainRole.reason) notes.push(mainRole.reason);
    }
    for (const blocked of result?.blockedRoles || []) notes.push(`⛔ ไม่ได้ให้ยศ: ${blocked.reason}`);
    for (const pending of result?.pendingRoles || []) notes.push(`⏳ ยศยังให้ไม่ได้: ${pending.reason} (กดเช็กสถานะเพื่อลองใหม่)`);
    if (result?.deliveryError) notes.push('📩 ส่ง DM ของให้ผู้รับไม่ได้ (อาจปิด DM) ผู้รับกดเช็กสถานะออเดอร์เพื่อดูของได้');
    return notes.join('\n');
}

async function sendCheckout(interaction, libs, order, { replacePanel = false } = {}) {
    let walletBalance = null;
    try { walletBalance = libs.store.getUserBalance(interaction.user.id); } catch {}
    const plan = libs.v2.planCheckout({ order, walletPhone: orderWalletPhone(libs, order), walletBalance });
    let promptPayPayload = '';
    let qrFile = null;
    if (plan.configured && plan.amountDue > 0 && plan.guildGateOk !== false) {
        try {
            promptPayPayload = libs.payments.buildPromptPayPayload(orderWalletPhone(libs, order), plan.amountDue);
            const QRCode = require('qrcode');
            const buffer = await QRCode.toBuffer(promptPayPayload, { width: 320, margin: 2 });
            qrFile = new AttachmentBuilder(buffer, { name: 'promptpay-qr.png' });
        } catch (err) {
            console.error(`[DiscordStoreV2] สร้าง QR ไม่สำเร็จ: ${err.message}`);
        }
    }
    const base = webBaseUrl();
    const guildCtx = await guildOptionsFor(
        interaction, libs, order?.giftDiscordId || order?.discordUserId || interaction.user.id);
    const payload = libs.v2.buildCheckoutPayload({
        order,
        plan,
        ownerId: interaction.user.id,
        promptPayPayload,
        qrImageUrl: qrFile ? 'attachment://promptpay-qr.png' : '',
        // ลิงก์จ่ายบนเว็บพาเลขออเดอร์ไปด้วย เปิดแล้วเจอใบนี้พร้อมปุ่มจ่ายต่อเลย
        // ไม่ใส่รหัสลับใบเสร็จในลิงก์ คนกดต้องล็อกอินเจ้าของใบก่อนจ่าย
        webOrderUrl: base ? `${base}${require('../../lib/orderRef.cjs').orderPayPath(order?.ref)}` : '',
        accentColor: accentColor(),
        testMode: guildTestModeOn(libs, interaction.guildId),
        guildOptions: guildCtx.options,
        mainGuildId: guildCtx.mainGuildId,
        currentGuildId: guildCtx.currentGuildId,
        targetGuildName: interaction.client?.guilds?.cache?.get(plan.targetGuildId)?.name || ''
    });
    const message = { ...payload, ...(qrFile ? { files: [qrFile] } : {}) };
    // กดสร้างออเดอร์จากตะกร้า: แก้แผงตะกร้าเดิมเป็นหน้าจ่ายเงินเลย
    // จ่ายบางส่วนแล้วส่งหน้าจ่ายเงินตามหลังข้อความสถานะ: ใบใหม่ส่วนตัว
    if (replacePanel) return interaction.reply(message);
    if (interaction.deferred || interaction.replied) return interaction.followUp(message);
    return interaction.reply(message);
}

// จ่ายเงินหนึ่งครั้ง: ตรวจเจ้าของ/แบน/สต็อกก่อนแตะเงินเสมอ แล้วให้ระบบเดิมตัดสิน
async function handlePaymentSubmit(interaction, libs, ref, kind) {
    const userId = interaction.user.id;
    const now = Date.now();
    if (now - (paymentCooldown.get(userId) || 0) < 5000) {
        return replyError(interaction, 'ส่งถี่เกินไป รอ 5 วินาทีแล้วลองใหม่');
    }
    paymentCooldown.set(userId, now);
    if (inFlightOrders.has(ref)) return replyError(interaction, 'ออเดอร์นี้กำลังตรวจการจ่ายอยู่ รอสักครู่');
    inFlightOrders.add(ref);
    try {
        await ackInteraction(interaction, 'reply');
        const check = libs.store.canAutoDeliverOrder(ref);
        if (!check.ok) return interaction.editReply(`❌ ${check.error}`);
        const order = check.order;
        if (String(order.discordUserId) !== userId) {
            return interaction.editReply('❌ ออเดอร์นี้ไม่ใช่ของคุณ จ่ายแทนกันไม่ได้');
        }
        const banned = banMessage(libs, userId);
        if (banned) return interaction.editReply(`❌ ${banned}`);
        // สินค้าผูกเซิร์ฟแต่ใบยังไม่ระบุปลายทาง ห้ามแตะเงินทุกช่องทาง
        // ส่งหน้าจ่ายเงินที่มีตัวเลือกเซิร์ฟกลับไปให้เลือกก่อน
        const guildGate = libs.v2.validateOrderTargetGuild(order);
        if (!guildGate.ok) {
            await interaction.editReply(`❌ ${guildGate.error}`);
            return sendCheckout(interaction, libs, order);
        }
        const remaining = Math.max(0, Math.round((Number(order.price) - Number(order.paidAmount || 0)) * 100) / 100);

        let paidOrder = null;
        let pendingReview = false;
        let voucherPaid = null;
        if (kind === 'wallet') {
            // หักกระเป๋าเว็บจ่ายใบนี้ ไม่ต้องมีเบอร์รับเงินของร้าน
            // ยอดไม่พอตัวหักเงินโยนกลับมาเอง ไม่หักครึ่งเดียว
            const result = libs.store.payOrderWithWallet(ref, userId);
            paidOrder = result.order;
        } else if (kind === 'slip') {
            const rawQr = String(interaction.fields.getTextInputValue('slip_qr') || '').trim();
            if (!rawQr) return interaction.editReply('❌ วางข้อความ QR บนสลิป หรือแนบรูปสลิปบนเว็บร้านแทน');
            const apiCheck = await libs.payments.verifySlipViaApi(rawQr, remaining);
            const result = libs.store.payOrderWithSlip(ref, rawQr, apiCheck, '', false);
            paidOrder = result.order;
            pendingReview = Boolean(result.pendingReview);
        } else {
            const voucherUrl = String(interaction.fields.getTextInputValue('voucher_url') || '').trim();
            const phone = String(orderWalletPhone(libs, order) || '').replace(/\D/g, '');
            if (!/^0\d{9}$/.test(phone) || phone === '0800000000') {
                return interaction.editReply(`❌ ${voucherNoPayoutMessage({ guild: order.source === 'guild_role' })}`);
            }
            const redeemed = await libs.voucher.redeemTrueMoneyVoucher(
                libs.dataDir || BOT_DATA_DIR, voucherUrl, phone,
                { source: 'discord_store_v2', orderRef: ref, discordUserId: userId }
            );
            if (!redeemed.ok) return interaction.editReply(`❌ ${redeemed.error}`);
            voucherPaid = { amount: redeemed.amount, dueBefore: remaining, duplicate: Boolean(redeemed.duplicate) };
            paidOrder = libs.store.recordVoucherOrderPayment(ref, redeemed.amount, redeemed.code, 'voucher');
        }

        return finishPayment(interaction, libs, paidOrder, pendingReview, userId, voucherPaid);
    } catch (err) {
        const message = `❌ ${err.message || 'จ่ายเงินไม่สำเร็จ ลองใหม่หน่อย'}`;
        if (interaction.deferred || interaction.replied) return interaction.editReply(message).catch(() => interaction.followUp({ content: message, ...EPHEMERAL }).catch(() => null));
        return replyError(interaction, err.message || 'จ่ายเงินไม่สำเร็จ');
    } finally {
        inFlightOrders.delete(ref);
    }
}

// ปิดงานหลังระบบเดิมตัดสินการชำระแล้ว ใช้ร่วมกันทุกช่องทางจ่ายในแชท
// (ข้อความ QR / รูปสลิป / ซองอั่งเปา) จ่ายครบจึง finalize เปิดสิทธิ์+ส่งของ
async function finishPayment(interaction, libs, paidOrder, pendingReview, userId, voucherPaid = null) {
    if (pendingReview) {
        await notifyAdmin(interaction, paidOrder, 'รับสลิปจากร้านในแชท (รอตรวจยอด)');
        return interaction.reply(statusPayload(libs, interaction, paidOrder,
            '🧾 รับสลิปแล้ว ยังยืนยันยอดกับธนาคารเองไม่ได้ เลยรอแอดมินตรวจก่อนส่งของ (ยังไม่ส่งของตอนนี้)'));
    }
    const stillDue = Math.max(0, Math.round((Number(paidOrder.price) - Number(paidOrder.paidAmount || 0)) * 100) / 100);
    if (stillDue > 0 && !['paid', 'delivered'].includes(paidOrder.status)) {
        await notifyAdmin(interaction, paidOrder, 'รับจ่ายบางส่วนจากร้านในแชท');
        await interaction.reply(statusPayload(libs, interaction, paidOrder,
            voucherPaid
                ? voucherAmountMismatchMessage({
                    amountReceived: voucherPaid.amount, dueBefore: voucherPaid.dueBefore,
                    stillDue, orderRef: paidOrder.ref
                })
                : `เงินเข้าจริงแล้วบางส่วน ยังค้างอีก ฿${stillDue} จ่ายเพิ่มด้านล่างได้เลย จ่ายครบเมื่อไหร่ สิทธิ์กับยศออกให้ทันที`));
        return sendCheckout(interaction, libs, paidOrder);
    }
    const fulfillment = await onOrderPaid(libs, interaction, paidOrder);
    await notifyAdmin(interaction, paidOrder, 'จ่ายสำเร็จจากร้านในแชท');
    const excess = voucherPaid
        ? Math.max(0, Math.round((Number(voucherPaid.amount || 0) - Number(voucherPaid.dueBefore || 0)) * 100) / 100)
        : 0;
    const successNote = voucherPaid
        ? voucherOrderSuccessMessage({
            amount: voucherPaid.amount,
            orderRef: paidOrder.ref,
            title: paidOrder.title,
            excess,
            entitlementLabel: (fulfillment.entitlement?.grants || []).length ? 'แพ็กหรือโควตาที่ซื้อ' : '',
            whereUse: paidOrder.deliveredItem
                ? `ของที่ซื้ออยู่ในข้อความนี้และส่งเข้า DM ให้แล้ว สิทธิ์ประจำเซิร์ฟใช้ในเซิร์ฟ ${fulfillment.targetGuildName || 'ที่เลือกไว้'} ได้เลย`
                : `สิทธิ์ใช้ในเซิร์ฟ ${fulfillment.targetGuildName || 'ที่เลือกไว้'} ได้เลย เช็กของที่ซื้อซ้ำได้จากปุ่มรีเฟรชสถานะ`,
            roleLines: [fulfillmentNote(fulfillment)],
            entitlementErrors: fulfillment.entitlement?.errors || [],
            duplicate: voucherPaid.duplicate
        })
        : fulfillmentNote(fulfillment);
    return interaction.reply(statusPayload(libs, interaction, paidOrder, successNote));
}

// /pay-slip: รับรูปสลิปจากไฟล์แนบ Discord ถอด QR บนสลิปแล้วให้ระบบเดิมตัดสิน
// ถอด QR ไม่ได้ไม่ตัดสินเงินเอง: เก็บรูปลงโฟลเดอร์ private เดียวกับเว็บ
// (นอก public เสิร์ฟเฉพาะแอดมิน/เจ้าของออเดอร์) แล้วรอแอดมินตรวจมือ
async function handleSlipImageSubmit(interaction, libs) {
    const userId = interaction.user.id;
    const ref = String(interaction.options.getString('เลขออเดอร์') || '').trim();
    const attachment = interaction.options.getAttachment('รูปสลิป');
    const now = Date.now();
    if (now - (paymentCooldown.get(userId) || 0) < 5000) {
        return replyError(interaction, 'ส่งถี่เกินไป รอ 5 วินาทีแล้วลองใหม่');
    }
    paymentCooldown.set(userId, now);
    if (!ref || !attachment) return replyError(interaction, 'ใส่เลขออเดอร์แล้วแนบรูปสลิปหน่อย');
    if (inFlightOrders.has(ref)) return replyError(interaction, 'ออเดอร์นี้กำลังตรวจการจ่ายอยู่ รอสักครู่');
    inFlightOrders.add(ref);
    let savedPath = '';
    try {
        await ackInteraction(interaction, 'reply');
        const check = libs.store.canAutoDeliverOrder(ref);
        if (!check.ok) return interaction.editReply(`❌ ${check.error}`);
        const order = check.order;
        if (String(order.discordUserId) !== userId) {
            return interaction.editReply('❌ ออเดอร์นี้ไม่ใช่ของคุณ จ่ายแทนกันไม่ได้');
        }
        const banned = banMessage(libs, userId);
        if (banned) return interaction.editReply(`❌ ${banned}`);
        // สินค้าผูกเซิร์ฟแต่ใบยังไม่ระบุปลายทาง ห้ามแตะเงินทุกช่องทาง
        // ส่งหน้าจ่ายเงินที่มีตัวเลือกเซิร์ฟกลับไปให้เลือกก่อน
        const guildGate = libs.v2.validateOrderTargetGuild(order);
        if (!guildGate.ok) {
            await interaction.editReply(`❌ ${guildGate.error}`);
            return sendCheckout(interaction, libs, order);
        }
        const remaining = Math.max(0, Math.round((Number(order.price) - Number(order.paidAmount || 0)) * 100) / 100);

        // ตรวจชนิด/ขนาด/ไฟล์จริงก่อนแตะเงิน (lib/slipImage.js)
        const downloaded = await libs.slipImage.downloadSlipImage({
            name: attachment.name,
            contentType: attachment.contentType,
            size: attachment.size,
            url: attachment.url,
            proxyURL: attachment.proxyURL
        });
        const privateSlipsDir = resolvePrivateSlipsDir(libs);
        fs.mkdirSync(privateSlipsDir, { recursive: true });
        const filename = `slip_${Date.now()}_${require('crypto').randomBytes(16).toString('hex')}.${downloaded.ext}`;
        savedPath = path.join(privateSlipsDir, filename);
        fs.writeFileSync(savedPath, downloaded.buffer, { flag: 'wx', mode: 0o600 });
        const slipImageUrl = `/api/private/slips/${filename}`;

        const { rawQr } = await libs.slipImage.extractSlipQr({
            buffer: downloaded.buffer,
            type: downloaded.type,
            proxyURL: attachment.proxyURL
        });
        let result;
        if (rawQr) {
            const apiCheck = await libs.payments.verifySlipViaApi(rawQr, remaining);
            result = libs.store.payOrderWithSlip(ref, rawQr, apiCheck, slipImageUrl, false);
        } else {
            // อ่าน QR จากรูปไม่ได้: ไม่เดายอด ส่งรูปให้แอดมินตรวจมือเหมือนเว็บ
            result = libs.store.payOrderWithSlip(ref, '', null, slipImageUrl, true);
        }
        savedPath = ''; // รูปถูกผูกกับออเดอร์แล้ว ไม่ลบ
        return finishPayment(interaction, libs, result.order, Boolean(result.pendingReview), userId);
    } catch (err) {
        if (savedPath) { try { fs.unlinkSync(savedPath); } catch {} }
        const message = `❌ ${err.message || 'ตรวจรูปสลิปไม่สำเร็จ ลองใหม่หน่อย'}`;
        if (interaction.deferred || interaction.replied) return interaction.editReply(message).catch(() => interaction.followUp({ content: message, ...EPHEMERAL }).catch(() => null));
        return replyError(interaction, err.message || 'ตรวจรูปสลิปไม่สำเร็จ');
    } finally {
        inFlightOrders.delete(ref);
    }
}

// แผงหลักกดเปิดร้านครั้งเดียวต้องเห็นแคตตาล็อกเลย ไม่ส่งปุ่มกลางทาง
// ให้กดซ้ำอีกครั้ง ทางนี้ใช้ชุดข้อมูลเดียวกับคำสั่งร้านในแชททุกอย่าง
async function openCatalog(interaction) {
    // ตอบรับส่วนตัวก่อนโหลดระบบร้าน โหลดเย็นครั้งแรกจะได้ไม่หมดเวลา Discord
    // แผงหลักสาธารณะต้องไม่ถูกแก้ทับเป็นแคตตาล็อกส่วนตัว
    await ackInteraction(interaction, 'reply');
    const libs = await loadLibs();
    libsCache = libs;
    if (!libs) return replyError(interaction, DISABLED_MESSAGE);
    const banned = banMessage(libs, interaction.user.id);
    if (banned) return replyError(interaction, banned);
    recordFunnel(libs, { step: 'view_product', actorId: interaction.user.id });
    // ทางเรียกอื่นตอบรับแบบแก้แผงสาธารณะไปก่อนแล้ว ห้ามแก้ทับแผงนั้น
    // ส่งแคตตาล็อกเป็นข้อความส่วนตัวใหม่แทน
    if ((interaction.deferred || interaction.replied)
        && interaction.__meovvStoreDeferredKind !== 'reply'
        && !isEphemeralMessage(interaction.message)
        && typeof interaction.followUp === 'function') {
        return interaction.followUp(catalogPayload(libs, interaction));
    }
    return interaction.reply(catalogPayload(libs, interaction));
}

// เลือกเซิร์ฟปลายทางลงตะกร้า ตรวจเจ้าของตะกร้าจาก custom_id มาก่อนแล้ว
// ตรงนี้ตรวจเซิร์ฟ/ผู้รับจากค่าจริงอีกชั้นก่อนบันทึก
async function applyTargetGuildToCart(interaction, libs, chosenGuildId) {
    const guildId = interaction.guildId || '';
    const userId = interaction.user.id;
    const session = libs.carts.get(guildId, userId);
    const chosen = await validateChosenGuild(
        interaction, libs, chosenGuildId, session.giftUserId || userId);
    if (!chosen.ok) return replyError(interaction, chosen.error);
    libs.carts.setTargetGuild(guildId, userId, String(chosenGuildId).trim(), chosen.name);
    return interaction.update(await cartPayload(libs, interaction));
}

// ใบเก่าที่ยังไม่ระบุปลายทาง เลือกเซิร์ฟในหน้าจ่ายเงินแล้วบันทึกใบนั้นเลย
// ระบุไปแล้วเปลี่ยนเองไม่ได้ กันสลับปลายทางหลังสร้างออเดอร์เงียบ ๆ
async function applyTargetGuildToOrder(interaction, libs, ref, chosenGuildId) {
    const userId = interaction.user.id;
    const order = libs.store.getOrderRaw(ref);
    if (!order) return replyError(interaction, 'ไม่พบออเดอร์นี้');
    if (String(order.discordUserId) !== userId) {
        return replyError(interaction, 'ออเดอร์นี้ไม่ใช่ของคุณ เลือกเซิร์ฟแทนกันไม่ได้');
    }
    if (['paid', 'delivered', 'cancelled'].includes(String(order.status || ''))) {
        return interaction.reply(statusPayload(libs, interaction, order,
            'สถานะล่าสุดของออเดอร์ใบนี้ตามด้านบน'));
    }
    const existing = libs.v2.destinationGuildIdForOrder(order);
    if (existing && existing !== String(chosenGuildId).trim()) {
        return replyError(interaction, 'ออเดอร์นี้ระบุเซิร์ฟไว้แล้ว เปลี่ยนเซิร์ฟเองไม่ได้ แจ้งแอดมินพร้อมเลขออเดอร์หน่อย');
    }
    const chosen = await validateChosenGuild(
        interaction, libs, chosenGuildId, order.giftDiscordId || userId);
    if (!chosen.ok) return replyError(interaction, chosen.error);
    const updated = libs.store.setOrderGuildId(ref, String(chosenGuildId).trim());
    return sendCheckout(interaction, libs, updated, { replacePanel: true });
}

// ---------- Handle ----------
async function Handle(interaction) {
    const isStoreCommand = interaction.isChatInputCommand?.() && ['store', 'pay-slip'].includes(interaction.commandName);
    const customId = interaction.customId || '';
    const isStoreComponent = customId.startsWith('dsv2:');
    if (!isStoreCommand && !isStoreComponent) return;

    // ตอบรับทันทีก่อนโหลดระบบร้านทุกทาง รวมส่งฟอร์มที่ต้องรอซิงก์ข้อความ
    // สาธารณะ ยกเว้นปุ่มที่ต้องเปิดฟอร์ม เพราะตอบรับก่อนแล้วเปิดฟอร์มไม่ได้
    // ปุ่มบนข้อความส่วนตัวแก้แผงเดิม ปุ่มบนสาธารณะ/คำสั่ง/ฟอร์มตอบส่วนตัว
    const modalOpeningActions = ['ref', 'coupon', 'ask_ai', 'slip', 'voucher', 'test_slip', 'target_guild_manual', 'order_guild_manual'];
    const actionName = customId.split(':')[1] || '';
    installResponseRouting(interaction);
    if (!modalOpeningActions.includes(actionName)) {
        const editInPlace = isStoreComponent && !interaction.isModalSubmit?.()
            && isEphemeralMessage(interaction.message);
        await ackInteraction(interaction, editInPlace ? 'update' : 'reply');
    }

    const libs = await loadLibs();
    libsCache = libs;
    if (!libs) return replyError(interaction, DISABLED_MESSAGE);
    const { v2, carts } = libs;
    const userId = interaction.user.id;
    const guildId = interaction.guildId || '';

    try {
        if (isStoreCommand && interaction.commandName === 'pay-slip') {
            return handleSlipImageSubmit(interaction, libs);
        }
        if (isStoreCommand) {
            const banned = banMessage(libs, userId);
            if (banned) return replyError(interaction, banned);
            const giftUser = interaction.options.getUser('ของขวัญให้');
            if (giftUser) {
                const giftCheck = v2.validateGift({ buyerId: userId, giftUserId: giftUser.id, giftIsBot: giftUser.bot });
                if (!giftCheck.ok) return replyError(interaction, giftCheck.error);
                carts.setGift(guildId, userId, giftUser.id);
            }
            const referral = interaction.options.getString('รหัสแนะนำ');
            if (referral) {
                const refCheck = v2.checkReferralCode({
                    code: referral, buyerId: userId,
                    resolveReferrer: (code, buyer) => libs.store.resolveReferrerByCode(code, buyer)
                });
                if (!refCheck.ok) return replyError(interaction, refCheck.error);
                carts.setReferral(guildId, userId, refCheck.code);
            }
            return interaction.reply(catalogPayload(libs, interaction));
        }

        // ปุ่ม/เมนู/modal ทุกอันผูกเจ้าของไว้ใน custom_id คนอื่นกดแทนไม่ได้
        // ยกเว้นปุ่มตัดสิน/ยกเลิกออเดอร์จำลอง: ปุ่มผูกชื่อผู้ซื้อไว้ แต่คนกด
        // จริงคือแอดมินที่ไม่ได้ซื้อเอง เหมือนปุ่มบนข้อความสาธารณะที่ไม่มี
        // ตัวล็อกเจ้าของ ข้างในยังตรวจสิทธิ์แอดมินและเจ้าของใบซ้ำอีกชั้น
        const parsed = v2.parseCustomId(customId);
        if (!parsed) return replyError(interaction, 'ปุ่มนี้เป็นแผงร้านรุ่นเก่า ใช้ต่อไม่ได้ กดปุ่มเปิดร้านในแผงหลักเพื่อเปิดแผงล่าสุด');
        const { action, arg } = parsed;
        const testDecisionAction = ['test_approve', 'test_reject', 'test_cancel'].includes(action);
        if (parsed.ownerId !== userId && !testDecisionAction) {
            return replyError(interaction, 'ปุ่มนี้เป็นตะกร้า/ออเดอร์ของคนอื่น กดแทนกันไม่ได้ กดปุ่มเปิดร้านในแผงหลักเพื่อเปิดร้านของคุณเอง');
        }

        if (interaction.isModalSubmit()) {
            if (action === 'slip_submit') return handlePaymentSubmit(interaction, libs, arg, 'slip');
            if (action === 'voucher_submit') return handlePaymentSubmit(interaction, libs, arg, 'voucher');
            if (action === 'test_slip_submit') {
                adoptOrderFromMessage(libs, interaction, arg);
                const out = libs.testStore.submitTestSlip({
                    ref: arg, guildId, buyerId: userId,
                    slipNote: interaction.fields.getTextInputValue('test_slip_note'),
                    testModeOn: guildTestModeOn(libs, guildId)
                });
                if (!out.ok && !out.order) return replyError(interaction, out.reason);
                const fresh = await syncedFreshTestOrder(libs, interaction, out.order);
                return interaction.reply(libs.v2.buildTestOrderPayload({
                    order: fresh, ownerId: userId, accentColor: accentColor(),
                    note: testResultNote(out, fresh,
                        '🧾 รับสลิปจำลองแล้ว แอดมินกดปุ่มอนุมัติ/ปฏิเสธด้านล่างได้เลย')
                }));
            }
            if (action === 'coupon_submit') {
                const code = libs.couponsLib.normalizeCouponCode(
                    interaction.fields.getTextInputValue('coupon_code') || ''
                );
                if (code.length < 3) return replyError(interaction, 'รหัสคูปองไม่ถูกต้อง ลองเช็กตัวอักษรอีกครั้ง');
                const session = carts.get(guildId, userId);
                const { subtotal } = v2.resolveCartLines(session, catalogProducts(libs));
                if (subtotal > 0) {
                    const preview = libs.store.previewCoupon({ code, price: subtotal, guildId: '' });
                    if (!preview.valid) return replyError(interaction, `คูปองนี้ใช้ไม่ได้: ${preview.reason}`);
                }
                carts.setCoupon(guildId, userId, code);
                return interaction.reply(await cartPayload(libs, interaction));
            }
            if (action === 'ask_submit') {
                if (Date.now() - (askCooldown.get(userId) || 0) < 3000) {
                    return replyError(interaction, 'ถามถี่ไปนิด รอ 3 วินาทีแล้วถามใหม่ได้เลย');
                }
                askCooldown.set(userId, Date.now());
                const question = String(interaction.fields.getTextInputValue('shop_question') || '').trim();
                if (!question) return replyError(interaction, 'พิมพ์คำถามก่อนนะ เช่น ราคาเท่าไหร่ เหลือกี่ชิ้น');
                const reviews = reviewSummaries(libs);
                const result = libs.aiSupportLib.answerShopQuestion({
                    question,
                    products: catalogProducts(libs),
                    coupons: publicCouponSummaries(libs),
                    reviewSummaries: reviews.byProduct
                });
                return interaction.reply(v2.buildAiAnswerPayload({
                    question,
                    answer: result.answer,
                    handoff: result.handoff,
                    messageTh: result.messageTh,
                    ownerId: userId,
                    accentColor: accentColor()
                }));
            }
            if (action === 'target_guild_submit') {
                const chosenId = String(interaction.fields.getTextInputValue('target_guild_id') || '')
                    .replace(/\s+/g, '');
                return applyTargetGuildToCart(interaction, libs, chosenId);
            }
            if (action === 'order_guild_submit') {
                const chosenId = String(interaction.fields.getTextInputValue('target_guild_id') || '')
                    .replace(/\s+/g, '');
                return applyTargetGuildToOrder(interaction, libs, arg, chosenId);
            }
            if (action === 'ref_submit') {
                const code = String(interaction.fields.getTextInputValue('referral_code') || '').trim();
                const refCheck = v2.checkReferralCode({
                    code, buyerId: userId,
                    resolveReferrer: (c, buyer) => libs.store.resolveReferrerByCode(c, buyer)
                });
                if (!refCheck.ok) return replyError(interaction, refCheck.error);
                carts.setReferral(guildId, userId, refCheck.code);
                return interaction.reply(await cartPayload(libs, interaction));
            }
            return replyError(interaction, 'ฟอร์มนี้เป็นแผงร้านรุ่นเก่า ใช้ต่อไม่ได้ กดปุ่มเปิดร้านในแผงหลักเพื่อเปิดแผงล่าสุด');
        }

        if (interaction.isUserSelectMenu() && action === 'gift') {
            const giftId = interaction.values?.[0] || '';
            const giftUser = await interaction.client.users.fetch(giftId).catch(() => null);
            const giftCheck = v2.validateGift({ buyerId: userId, giftUserId: giftId, giftIsBot: Boolean(giftUser?.bot) });
            if (!giftCheck.ok) return replyError(interaction, giftCheck.error);
            carts.setGift(guildId, userId, giftCheck.giftUserId);
            return interaction.update(await cartPayload(libs, interaction));
        }

        if (interaction.isStringSelectMenu() && action === 'category') {
            carts.setCategory(guildId, userId, interaction.values?.[0] || 'all');
            return interaction.update(catalogPayload(libs, interaction));
        }

        if (interaction.isStringSelectMenu() && action === 'target_guild') {
            return applyTargetGuildToCart(interaction, libs, interaction.values?.[0] || '');
        }

        if (interaction.isStringSelectMenu() && action === 'order_guild') {
            return applyTargetGuildToOrder(interaction, libs, arg, interaction.values?.[0] || '');
        }

        if (interaction.isStringSelectMenu() && action === 'pick') {
            const productId = interaction.values?.[0] || '';
            return addToCart(interaction, libs, productId);
        }

        if (!interaction.isButton()) return replyError(interaction, 'ปุ่มนี้เป็นแผงร้านรุ่นเก่า ใช้ต่อไม่ได้ กดปุ่มเปิดร้านในแผงหลักเพื่อเปิดแผงล่าสุด');

        switch (action) {
            case 'page': {
                // เดินจากหน้าปัจจุบันในที่เก็บจริง ไม่ใช้เลขหน้าที่ฝังในแผงเก่า
                const session = carts.get(guildId, userId);
                const { products: visible } = v2.filterProductsByCategory(
                    catalogProducts(libs), session.category);
                const { pageCount } = v2.paginateCatalog(visible, session.page);
                carts.setPage(guildId, userId,
                    v2.resolveCatalogPageArg(arg, session.page, pageCount));
                return interaction.update(catalogPayload(libs, interaction));
            }
            case 'add':
                return addToCart(interaction, libs, arg);
            case 'cart':
                return interaction.update(await cartPayload(libs, interaction));
            case 'back':
                return interaction.update(catalogPayload(libs, interaction));
            case 'remove':
                carts.remove(guildId, userId, arg);
                return interaction.update(await cartPayload(libs, interaction));
            case 'clear':
                carts.clear(guildId, userId);
                return interaction.update(await cartPayload(libs, interaction));
            case 'gift_clear':
                carts.setGift(guildId, userId, '');
                return interaction.update(await cartPayload(libs, interaction));
            case 'ref':
                return interaction.showModal(v2.buildReferralModal({ ownerId: userId }));
            case 'coupon':
                return interaction.showModal(v2.buildCouponModal({ ownerId: userId }));
            case 'coupon_clear':
                carts.setCoupon(guildId, userId, '');
                return interaction.update(await cartPayload(libs, interaction));
            case 'reviews': {
                const reviews = reviewSummaries(libs);
                return interaction.update(v2.buildReviewsPayload({
                    reviewSummaries: reviews.byProduct,
                    reviewsOverall: reviews.overall,
                    ownerId: userId,
                    accentColor: accentColor()
                }));
            }
            case 'ask_ai':
                return interaction.showModal(v2.buildAskAiModal({ ownerId: userId }));
            case 'target_guild_manual':
                return interaction.showModal(v2.buildTargetGuildModal({ ownerId: userId }));
            case 'order_guild_manual': {
                const order = libs.store.getOrderRaw(arg);
                if (!order) return replyError(interaction, 'ไม่พบออเดอร์นี้');
                if (String(order.discordUserId) !== userId) {
                    return replyError(interaction, 'ออเดอร์นี้ไม่ใช่ของคุณ เลือกเซิร์ฟแทนกันไม่ได้');
                }
                if (v2.validateOrderTargetGuild(order).ok) {
                    return sendCheckout(interaction, libs, order, { replacePanel: true });
                }
                return interaction.showModal(v2.buildTargetGuildModal({ ownerId: userId, ref: arg }));
            }
            case 'wallet_pay':
                return handlePaymentSubmit(interaction, libs, arg, 'wallet');
            case 'slip':
            case 'voucher': {
                // ปุ่มเก่าบนแผงจ่ายเงินเดิม: อ่านออเดอร์ปัจจุบันก่อนเปิดฟอร์ม
                // จ่ายครบ/ยกเลิกไปแล้วโชว์สถานะล่าสุด ไม่เปิดฟอร์มค้างให้กรอกฟรี
                const order = libs.store.getOrderRaw(arg);
                if (!order) return replyError(interaction, 'ไม่พบออเดอร์นี้');
                if (String(order.discordUserId) !== userId) {
                    return replyError(interaction, 'ออเดอร์นี้ไม่ใช่ของคุณ จ่ายแทนกันไม่ได้');
                }
                if (['paid', 'delivered', 'cancelled'].includes(String(order.status || ''))) {
                    return interaction.reply(statusPayload(libs, interaction, order,
                        'สถานะล่าสุดของออเดอร์ใบนี้ตามด้านบน ไม่ต้องจ่ายซ้ำ'));
                }
                if (!v2.validateOrderTargetGuild(order).ok) {
                    return sendCheckout(interaction, libs, order, { replacePanel: true });
                }
                return interaction.showModal(action === 'slip'
                    ? v2.buildSlipModal({ ownerId: userId, ref: arg })
                    : v2.buildVoucherModal({ ownerId: userId, ref: arg }));
            }
            case 'setup_guide':
                return interaction.update(libs.v2.buildNoticePayload({
                    title: '⚙️ ตั้งเบอร์รับเงินทีละขั้น',
                    body: libs.v2.WALLET_SETUP_GUIDE,
                    ownerId: userId,
                    accentColor: accentColor()
                })).catch(() => interaction.reply(libs.v2.buildNoticePayload({
                    title: '⚙️ ตั้งเบอร์รับเงินทีละขั้น',
                    body: libs.v2.WALLET_SETUP_GUIDE,
                    ownerId: userId,
                    accentColor: accentColor()
                })));
            case 'test_panel': {
                if (!guildTestModeOn(libs, guildId)) {
                    return replyError(interaction, 'โหมดจำลองปิดอยู่ แอดมินเปิดจากแผงหลักก่อนนะ');
                }
                const TestMode = require('./TestMode');
                const testLibs = await TestMode.loadLibs();
                if (!testLibs) return replyError(interaction, 'แผงโหมดจำลองปิดอยู่แป๊บหนึ่ง');
                return interaction.reply({ ...TestMode.panelPayload(testLibs, interaction), ...EPHEMERAL });
            }
            case 'test_order': {
                const product = catalogProducts(libs).find(p => p.inStock) || catalogProducts(libs)[0];
                const out = libs.testStore.createTestOrder({
                    guildId, buyerId: userId,
                    itemTitle: product ? `${product.title} (จำลอง)` : 'สินค้าจำลอง',
                    roleId: product?.roleId || '',
                    price: product?.price || 0,
                    testModeOn: guildTestModeOn(libs, guildId),
                    idempotencyKey: interaction.id ? `interaction:${interaction.id}` : ''
                });
                if (!out.ok) return replyError(interaction, out.reason);
                const fresh = await syncedFreshTestOrder(libs, interaction, out.order);
                const orderNote = testResultNote(out, fresh, out.duplicate
                    ? 'มีออเดอร์จำลองใบนี้อยู่แล้ว ไม่สร้างใบซ้ำ กดปุ่มด้านล่างเดินขั้นต่อไปได้เลย'
                    : 'สร้างออเดอร์จำลองแล้ว กดปุ่มส่งสลิปจำลองเพื่อเดินขั้นต่อไป');
                return interaction.update(libs.v2.buildTestOrderPayload({
                    order: fresh, ownerId: userId, accentColor: accentColor(),
                    note: orderNote
                })).catch(() => interaction.reply(libs.v2.buildTestOrderPayload({
                    order: freshTestOrder(libs, fresh), ownerId: userId,
                    accentColor: accentColor(), note: orderNote
                })));
            }
            case 'test_slip': {
                // ตรวจใบก่อนเปิดฟอร์ม ต้องเป็นใบของเซิร์ฟนี้และของผู้กดเอง
                const target = adoptOrderFromMessage(libs, interaction, arg);
                if (!target) return replyError(interaction, 'ไม่พบออเดอร์จำลองนี้');
                if (String(target.guildId) !== String(guildId)) {
                    return replyError(interaction, 'ออเดอร์จำลองใบนี้ไม่ได้อยู่ในเซิร์ฟเวอร์นี้ กดจากเซิร์ฟเวอร์เจ้าของออเดอร์เท่านั้น');
                }
                if (String(target.buyerId) !== String(userId)) {
                    return replyError(interaction, 'ออเดอร์จำลองนี้ไม่ใช่ของคุณ ส่งสลิปแทนกันไม่ได้');
                }
                // แผงเก่าสถานะค้าง: ใบเดินไปขั้นอื่นแล้วโชว์สถานะล่าสุดแทนเปิดฟอร์ม
                if (target.status !== 'awaiting_slip') {
                    return interaction.reply(libs.v2.buildTestOrderPayload({
                        order: freshTestOrder(libs, target), ownerId: userId,
                        accentColor: accentColor(),
                        note: 'สถานะล่าสุดของออเดอร์จำลองใบนี้ตามด้านล่าง'
                    }));
                }
                return interaction.showModal(libs.v2.buildTestSlipModal({ ownerId: userId, ref: arg }));
            }
            case 'test_cancel': {
                adoptOrderFromMessage(libs, interaction, arg);
                const manager = (interaction.guild && interaction.guild.ownerId === userId)
                    || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
                const out = libs.testStore.cancelTestOrder({
                    ref: arg, guildId, actorId: userId, isManager: Boolean(manager),
                    testModeOn: guildTestModeOn(libs, guildId)
                });
                if (!out.ok && !out.order) return replyError(interaction, out.reason);
                const fresh = await syncedFreshTestOrder(libs, interaction, out.order);
                const cancelNote = testResultNote(out, fresh, '🚫 ยกเลิกออเดอร์จำลองแล้ว');
                return interaction.update(libs.v2.buildTestOrderPayload({
                    order: fresh, ownerId: userId, accentColor: accentColor(),
                    note: cancelNote
                })).catch(() => interaction.reply(libs.v2.buildTestOrderPayload({
                    order: freshTestOrder(libs, fresh), ownerId: userId,
                    accentColor: accentColor(), note: cancelNote
                })));
            }
            case 'test_approve':
            case 'test_reject': {
                const manager = (interaction.guild && interaction.guild.ownerId === userId)
                    || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
                if (!manager) return replyError(interaction, 'เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้นที่ตัดสินสลิปจำลองได้');
                adoptOrderFromMessage(libs, interaction, arg);
                const out = libs.testStore.decideTestOrder({
                    ref: arg, guildId, approve: action === 'test_approve', actorId: userId,
                    testModeOn: guildTestModeOn(libs, guildId)
                });
                if (!out.ok && !out.order) return replyError(interaction, out.reason);
                const fresh = await syncedFreshTestOrder(libs, interaction, out.order);
                const decideNote = testResultNote(out, fresh,
                    action === 'test_approve'
                        ? '✅ อนุมัติสลิปจำลองแล้ว เดินครบวง — ไม่ได้มอบยศ/ของจริง'
                        : '✖️ ปฏิเสธสลิปจำลองแล้ว');
                return interaction.update(libs.v2.buildTestOrderPayload({
                    order: fresh, ownerId: userId, accentColor: accentColor(),
                    note: decideNote
                })).catch(() => interaction.reply(libs.v2.buildTestOrderPayload({
                    order: freshTestOrder(libs, fresh), ownerId: userId,
                    accentColor: accentColor(), note: decideNote
                })));
            }
            case 'myref': {
                const profile = libs.store.getOrCreateReferralProfile(userId);
                const base = webBaseUrl();
                const link = base ? `${base}${profile.link}` : profile.link;
                return interaction.reply(v2.buildNoticePayload({
                    title: '🤝 รหัสแนะนำของคุณ',
                    body: `รหัสของคุณคือ \`${profile.code}\`\nลิงก์ชวนเพื่อน: ${link}\nเพื่อนใส่รหัสนี้ตอนซื้อ (ในร้านแชทหรือบนเว็บ) คุณได้ค่าคอมมิชชันเป็นเครดิตกระเป๋าเว็บหลังออเดอร์จ่ายสำเร็จ\n-# ใช้รหัสตัวเอง/วงจรแนะนำกันเองไม่ได้ · ชวนแล้ว ${profile.totalInvites} คน · ได้สะสม ฿${profile.totalEarned}`,
                    ownerId: userId,
                    accentColor: accentColor()
                }));
            }
            case 'checkout': {
                const checkoutKey = `${guildId || 'dm'}:${userId}`;
                if (inFlightCheckouts.has(checkoutKey)) {
                    return replyError(interaction, 'กำลังสร้างออเดอร์จากตะกร้านี้อยู่ รอสักครู่ ไม่ต้องกดซ้ำ');
                }
                inFlightCheckouts.add(checkoutKey);
                try {
                    const banned = banMessage(libs, userId);
                    if (banned) return replyError(interaction, banned);
                    const session = carts.get(guildId, userId);
                    const products = catalogProducts(libs);
                    const stockCheck = v2.validateCartStock(session, products);
                    if (!stockCheck.ok) return replyError(interaction, stockCheck.error);
                    // สินค้าผูกเซิร์ฟต้องเลือกปลายทางก่อนสร้างออเดอร์ทุกครั้ง
                    // ค่าเริ่มต้นเซิร์ฟหลักโชว์ในตะกร้าแล้ว เปลี่ยนได้ก่อนกดจ่าย
                    const guildCtx = await guildOptionsFor(interaction, libs, session.giftUserId || userId);
                    const guildCheck = v2.validateCartTargetGuild({
                        session, products,
                        guildOptions: guildCtx.options,
                        mainGuildId: guildCtx.mainGuildId,
                        currentGuildId: guildCtx.currentGuildId
                    });
                    if (!guildCheck.ok) return interaction.update(await cartPayload(libs, interaction));
                    if (guildCheck.needsTargetGuild) {
                        const chosen = await validateChosenGuild(
                            interaction, libs, guildCheck.targetGuildId,
                            session.giftUserId || userId);
                        if (!chosen.ok) return replyError(interaction, chosen.error);
                    }
                    if (session.couponCode) {
                        const preview = libs.store.previewCoupon({
                            code: session.couponCode, price: stockCheck.subtotal, guildId: ''
                        });
                        if (!preview.valid) {
                            carts.setCoupon(guildId, userId, '');
                            return replyError(interaction, `คูปองใช้ไม่ได้แล้ว: ${preview.reason} (เอาคูปองออกจากตะกร้าให้แล้ว กดสร้างออเดอร์อีกครั้งได้)`);
                        }
                    }
                    const giftCheck = v2.validateGift({ buyerId: userId, giftUserId: session.giftUserId });
                    if (!giftCheck.ok) return replyError(interaction, giftCheck.error);
                    if (session.referralCode) {
                        const refCheck = v2.checkReferralCode({
                            code: session.referralCode, buyerId: userId,
                            resolveReferrer: (c, buyer) => libs.store.resolveReferrerByCode(c, buyer)
                        });
                        if (!refCheck.ok) {
                            carts.setReferral(guildId, userId, '');
                            return replyError(interaction, `${refCheck.error} (เอารหัสออกจากตะกร้าให้แล้ว กดสร้างออเดอร์อีกครั้งได้)`);
                        }
                    }
                    const order = libs.store.createWebOrder(v2.buildOrderInputFromCart({
                        session,
                        buyerId: userId,
                        buyerName: interaction.user.username,
                        guildId,
                        targetGuildId: guildCheck.needsTargetGuild ? guildCheck.targetGuildId : '',
                        needsTargetGuild: guildCheck.needsTargetGuild,
                        // กดซ้ำ/ส่งซ้ำจาก interaction เดิมคืนใบเดิม ไม่สร้างใบซ้ำ
                        idempotencyKey: interaction.id ? `dsv2-${interaction.id}` : ''
                    }));
                    if (guildCheck.needsTargetGuild
                        && String(order.guildId || '') !== guildCheck.targetGuildId) {
                        return replyError(interaction, 'มีออเดอร์เดิมที่รอจ่ายอยู่แต่ระบุเซิร์ฟไว้ต่างจากที่เลือก เลยไม่สร้างใบซ้ำและไม่ให้จ่ายใบนั้นแทน แจ้งแอดมินพร้อมเลขออเดอร์หน่อย');
                    }
                    carts.clear(guildId, userId);
                    if (!order.duplicate) recordOrderFunnel(libs, order, 'order_created');
                    void notifyAdmin(interaction, order, 'ออเดอร์ใหม่จากร้านในแชท (รอจ่าย)');
                    return await sendCheckout(interaction, libs, order, { replacePanel: true });
                } finally {
                    inFlightCheckouts.delete(checkoutKey);
                }
            }
            case 'status': {
                const order = libs.store.getOrderRaw(arg);
                if (!order) return replyError(interaction, 'ไม่พบออเดอร์นี้');
                const recipientId = v2.recipientIdForOrder(order);
                if (userId !== String(order.discordUserId) && userId !== recipientId) {
                    return replyError(interaction, 'ออเดอร์นี้ไม่ใช่ของคุณ ดูสถานะแทนกันไม่ได้');
                }
                let note = '';
                if (v2.isPaymentConfirmed(order)) {
                    // ลองส่งของ/ให้ยศที่ค้างซ้ำ (ทำซ้ำได้ไม่ซ้ำซ้อน ไม่ส่งซ้ำของที่สำเร็จแล้ว)
                    note = fulfillmentNote(await onOrderPaid(libs, interaction, order));
                }
                const payload = statusPayload(libs, interaction, order, note);
                return interaction.update(payload).catch(() => interaction.reply(payload));
            }
            case 'help': {
                const order = libs.store.getOrderRaw(arg);
                if (!order || (userId !== String(order.discordUserId) && userId !== v2.recipientIdForOrder(order))) return replyError(interaction, 'ออเดอร์นี้ไม่ใช่ของคุณ');
                const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
                return interaction.reply({ content: `จ่ายแล้วสิทธิ์ไม่มา คีย์หาย หรือยอดไม่เข้า กดเปิดตั๋วได้เลย ทีมงานเห็นเลขออเดอร์ \`${order.ref}\` จากข้อความนี้`, components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('meovv_ticket_open:ออเดอร์มีปัญหา').setLabel('คุยกับทีมงาน').setEmoji('🎫').setStyle(ButtonStyle.Primary))], ...EPHEMERAL });
            }
            default:
                return replyError(interaction, 'ปุ่มนี้เป็นแผงร้านรุ่นเก่า ใช้ต่อไม่ได้ กดปุ่มเปิดร้านในแผงหลักเพื่อเปิดแผงล่าสุด');
        }
    } catch (err) {
        console.error(`[DiscordStoreV2] ${err.message}`);
        return replyError(interaction, 'สะดุดนิดหน่อย กดอีกที ถ้ายังไม่ได้เปิดตั๋วคุยกับทีมงานได้เลย');
    }
}

async function addToCart(interaction, libs, productId) {
    const product = catalogProducts(libs).find(p => p.id === productId);
    if (!product) return replyError(interaction, 'ไม่พบสินค้านี้แล้ว (ร้านอาจถอดออก)');
    if (!product.inStock) return replyError(interaction, `สินค้า “${product.title}” ของหมดอยู่`);
    const added = libs.carts.add(interaction.guildId || '', interaction.user.id, product.id, product);
    if (!added.ok) return replyError(interaction, added.error);
    recordFunnel(libs, { step: 'add_cart', actorId: interaction.user.id, ref: product.id });
    return interaction.update(catalogPayload(libs, interaction));
}

// อุ่นระบบร้านตั้งแต่บอทเริ่ม ปุ่มเปิดฟอร์มตอบรับด้วยการเปิดฟอร์มเอง
// ตอบรับก่อนไม่ได้ ระบบจึงต้องพร้อมก่อนการกดครั้งแรกหลังรีสตาร์ท
void loadLibs();

module.exports = { Handle, commands, onOrderPaid, loadLibs, resolvePrivateSlipsDir, freshTestOrder, openCatalog };
