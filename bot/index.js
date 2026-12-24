// ตัวดักพังระดับโปรเซสต้องมาก่อนโหลดโมดูลอื่นทุกตัว ถ้าไฟล์ระบบ
// หายบนเครื่องเผยแพร่ บอทจะได้บอกสาเหตุให้โฮสต์ก่อนตาย ไม่เงียบ exit 1
const reportFatal = require('./fatal.js').installFatalHandlers();
const fs = require('fs');
const path = require('path');
const {
    Client,
    GatewayIntentBits,
    SlashCommandBuilder,
    ChannelType,
    PermissionFlagsBits,
    MessageFlags,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    ChannelSelectMenuBuilder,
    RoleSelectMenuBuilder,
    AttachmentBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    AuditLogEvent
} = require('discord.js');
// แผงทุกใบออกเป็น Components V2 จากจุดส่งเดียว ปุ่มเดิมอยู่ครบ
require('./componentsV2.js').installComponentsV2(require('discord.js'));
const config = require('./config.js');
const Shop = require('./XM_SYSTEM/Shop');
const Stock = require('./XM_SYSTEM/Stock');
const Wallet = require('./XM_SYSTEM/Wallet');
const Admin = require('./XM_SYSTEM/Admin');
const RoleShop = require('./XM_SYSTEM/RoleShop');
const CatCards = require('./XM_SYSTEM/CatCards');
const DiscordStoreV2 = require('./XM_SYSTEM/DiscordStoreV2');
const TestMode = require('./XM_SYSTEM/TestMode');
const { resolveWebOrderGuild } = require('./webOrderNotify.js');
const { armInteractionWatchdog } = require('../lib/interactionWatchdog.cjs');
const { startSetupJob } = require('../lib/setupBackground.cjs');
const CatActivity = require('./XM_SYSTEM/CatActivity');
const { createUniqueCustomId, studioButtonCustomId, stripDuplicateButtonSuffix } = require('./studioCardButtons.js');
const { resolveImageUrl, publicWebBase, panelBannerUrl, panelThumbnailUrl, panelImageUrl, ticketPanelImageUrl, ticketPanelThumbnailUrl, ownerHomeImageUrl, ownerPanelImageUrl, HomePanel } = require('./XM_EM/XM_HoMe');
const { GetApiBalance } = require('./XM_API/XM_Balance');
// meovv AI: บอทไม่เรียกโมเดลเองและไม่ถือ API key — ส่ง host RPC
// meovv_ai_chat / meovv_ai_image / meovv_ai_quota ไปให้โฮสต์ (lib/botManager.js)
// ใช้แกนเดียวกับเว็บ (lib/meovvAi.js + aiRouter + โควตา guild) identity คือ
// Discord user id เดียวกับเว็บ ตัวเลือก persona/model ด้านล่างต้องตรงกับ
// MEOVV_AI_PERSONAS / MEOVV_AI_MODELS ใน lib/meovvAi.js (มีเทสต์คุมไว้)

// โฟลเดอร์ข้อมูลเดียวกับระบบอื่นทั้งหมด ถ้าโฮสต์ชี้ไปดิสก์ถาวร
// ค่าตั้งเซิร์ฟเวอร์ต้องอยู่ที่นั่นด้วย ไม่ใช่แยกไปโฟลเดอร์ชั่วคราว
const XM_DATA_DIR = require('./dataDir.js').resolveDataDir();
// ตัวตนบอทตัวนี้: เลขรุ่นจากโค้ดชุดที่รันจริง รหัสเครื่องประจำรอบเริ่ม
// โชว์ในแผงหลักและส่งให้โฮสต์โชว์บนเว็บ กดจริงแล้วพิสูจน์ได้ว่าตัวไหนตอบ
const botInstance = require('../lib/botInstance.cjs');
const BOT_VERSION = botInstance.readAppVersion(path.join(__dirname, '..'));
const BOT_INSTANCE_ID = String(process.env.MEOVV_BOT_INSTANCE_ID || '').trim()
    || botInstance.newBotInstanceId();
const guildSettingsMerge = require('../lib/guildSettingsMerge.cjs');

// โฮสต์ปิดหรือโดนปิด บอทลูกต้องตายตามทันที เดิมไม่มีตัวดักเลย
// เซิร์ฟเวอร์โดนปิดตอนเผยแพร่รุ่นใหม่ บอทเก่าเลยค้างออนไลน์แย่งตอบ
// ปุ่มกับบอทตัวใหม่ แผงเลยเห็นค่าคนละชุดทั้งที่โค้ดบนเว็บเป็นรุ่นใหม่
let botShuttingDown = false;
function shutdownBot(reason) {
    if (botShuttingDown) return;
    botShuttingDown = true;
    console.log(`[bot] ปิดตัว รุ่น ${BOT_VERSION} เครื่อง ${BOT_INSTANCE_ID}: ${reason}`);
    setTimeout(() => process.exit(0), 300).unref?.();
    process.exitCode = 0;
}
if (typeof process.send === 'function') {
    process.on('disconnect', () => shutdownBot('โฮสต์หายไปแล้ว'));
}
process.on('SIGTERM', () => shutdownBot('ได้รับสัญญาณปิดจากโฮสต์'));
process.on('SIGINT', () => shutdownBot('ได้รับสัญญาณปิด'));
// สิทธิ์ตอบปุ่มเป็นของบอทตัวเดียวในฐานกลาง เสียสิทธิ์เมื่อไร
// หยุดตอบปุ่มทันทีและปิดตัวเอง ไม่แย่งตอบซ้ำกับตัวที่รับช่วงต่อ
// เช็กจากฐานชุดเดียวกับร้านในโฟลเดอร์ข้อมูล อ่านอย่างเดียว
// ฐานอ่านไม่ได้หรือยังไม่มีแถวสิทธิ์ ไม่ตัดสินว่าต้องตาย ใช้ไฟล์ล็อก
// ข้างโค้ดเป็นตัวสำรองสำหรับเครื่องเดียวกันเหมือนเดิม
let botLeaseLost = false;
let botLeaseCheckedAtMs = 0;
const botLease = require('../lib/botLease.cjs');
function checkBotLease() {
    if (botLeaseLost) return;
    botLeaseCheckedAtMs = Date.now();
    let holder = null;
    try {
        const { DatabaseSync } = require('node:sqlite');
        const dbPath = path.join(XM_DATA_DIR, 'meovv.db');
        if (fs.existsSync(dbPath)) {
            const leaseDb = new DatabaseSync(dbPath, { readOnly: true });
            try { holder = botLease.readBotLease(leaseDb); }
            finally { leaseDb.close(); }
        }
    } catch { holder = null; }
    if (holder && holder.instanceId !== BOT_INSTANCE_ID
        && holder.leaseUntilMs > Date.now()) {
        botLeaseLost = true;
        shutdownBot(`เสียสิทธิ์ตอบปุ่มให้บอทอีกตัวแล้ว (รุ่น ${holder.version || 'ไม่ทราบ'} เครื่อง ${holder.instanceId})`);
        return;
    }
    // ไฟล์ล็อกเครื่องเดียวกันชี้บอทลูกตัวอื่นที่ยังมีชีวิตอยู่ แปลว่า
    // ตัวนี้คือรอบก่อนที่ค้างอยู่ รหัสเครื่องของโฮสต์คงเดิมตลอดอายุ
    // โฮสต์ จึงต้องแยกตัวค้างด้วยเลขโปรเซสลูก ไม่ใช่รหัสเครื่อง
    try {
        const lock = JSON.parse(fs.readFileSync(
            path.join(__dirname, '.bot-instance.lock.json'), 'utf8'));
        const fresh = Date.now() - Number(lock.at || 0) < 90000;
        const lockChildPid = Number(lock.childPid) || 0;
        let lockChildAlive = false;
        if (lockChildPid && lockChildPid !== process.pid) {
            try { process.kill(lockChildPid, 0); lockChildAlive = true; } catch {}
        }
        if (fresh && lockChildAlive) {
            botLeaseLost = true;
            shutdownBot('มีบอทตัวใหม่ถือล็อกเครื่องนี้แล้ว');
            return;
        }
        if (holder) return;
        if (fresh && lock.instanceId && lock.instanceId !== BOT_INSTANCE_ID) {
            botLeaseLost = true;
            shutdownBot('มีบอทตัวใหม่ถือล็อกเครื่องนี้แล้ว');
        }
    } catch {}
}
const BOT_LEASE_MANAGED = Boolean(String(process.env.MEOVV_BOT_INSTANCE_ID || '').trim());
if (BOT_LEASE_MANAGED) {
    const lockTimer = setInterval(checkBotLease, 10000);
    lockTimer.unref?.();
}
// เช็กสิทธิ์สดก่อนตอบปุ่ม หน่วงไม่เกินสองวินาที ตัวเก่าที่เพิ่งเสีย
// สิทธิ์ให้รอบเผยแพร่ใหม่จะได้ไม่ตอบปุ่มซ้ำระหว่างรอรอบเช็กสิบวินาที
function botLeaseStillMine() {
    if (botLeaseLost) return false;
    if (!BOT_LEASE_MANAGED) return true;
    if (Date.now() - botLeaseCheckedAtMs >= 2000) checkBotLease();
    return !botLeaseLost;
}
const BLUEPRINT_PATH = path.join(XM_DATA_DIR, 'blueprint.json');
const GUILD_SETTINGS_PATH = path.join(XM_DATA_DIR, 'guild_settings.json');
const pendingHostRpc = new Map();
const autoModSpamTracker = new Map();
const autoReplyCooldown = new Map();
const guildInvitesCache = new Map();
// กันการ์ดต้อนรับซ้ำเมื่อเหตุการณ์สมาชิกเข้าเซิร์ฟเวอร์ถูกส่งซ้ำ
// คีย์ผูกเวลาเข้าจริง สมาชิกออกแล้วเข้าใหม่ภายหลังยังได้การ์ดใบใหม่
const recentWelcomeCards = new Map();
const recentWelcomeTests = new Map();

let automodApi = null;
let engagementApi = null;
let polishApi = null;
let controlPanelApi = null;
let autoSetupApi = null;
import('../lib/automod.js').then(m => { automodApi = m; }).catch(() => {});
import('../lib/engagement.js').then(m => { engagementApi = m; }).catch(() => {});
const polishReady = import('../lib/discordPolish.js').then(m => { polishApi = m; return m; }).catch(() => null);
const controlPanelReady = import('../lib/controlPanel.js').then(m => { controlPanelApi = m; return m; }).catch(() => null);
const autoSetupReady = import('../lib/autoSetup.js').then(m => { autoSetupApi = m; return m; }).catch(() => null);
let deliveryRoomApi = null;
const deliveryRoomReady = import('../lib/deliveryRoom.js').then(m => { deliveryRoomApi = m; return m; }).catch(() => null);
let onboardingApi = null;
const onboardingReady = import('../lib/onboarding.js').then(m => { onboardingApi = m; return m; }).catch(() => null);
let storeV2Api = null;
const storeV2Ready = import('../lib/discordStoreV2.js').then(m => { storeV2Api = m; return m; }).catch(() => null);
let discordSyncApi = null;
const discordSyncReady = import('../lib/discordSync.js').then(m => { discordSyncApi = m; return m; }).catch(() => null);
let guildCleanupApi = null;
const guildCleanupReady = import('../lib/guildCleanup.js')
    .then(m => { guildCleanupApi = m; return m; }).catch(() => null);
let bannersApi = null;
const bannersReady = import('../lib/banners.js').then(m => { bannersApi = m; return m; }).catch(() => null);
// ทะเบียนอิโมจิร้านค้าเคลื่อนไหว (lib/animatedEmoji.js) โหลดแบบเดียวกับ
// โมดูล lib ตัวอื่น โหลดไม่สำเร็จบอทใช้รายการสำรอง ticket/sparkles ต่อ
let animatedEmojiApi = null;
const animatedEmojiReady = import('../lib/animatedEmoji.js')
    .then(m => { animatedEmojiApi = m; return m; }).catch(() => null);
// กันแผง/การ์ดซ้ำ: ล็อกเรียงคิวตามห้อง+ชนิดแผง (lib/panelDedupe.js)
let panelDedupeApi = null;
let panelLock = null;
const panelDedupeReady = import('../lib/panelDedupe.js')
    .then(m => { panelDedupeApi = m; panelLock = m.sharedPanelLock(); return m; })
    .catch(() => null);
async function withPanelLock(key, fn) {
    await panelDedupeReady;
    if (panelLock) return panelLock.run(key, fn);
    return fn();
}

// ตัวตรวจยศอันตราย (เฟส 0 ส่วน B): บอทต้องไม่แจกยศสิทธิ์ผู้ดูแลอัตโนมัติ
// โหลด helper จาก lib/roleGuard.js ถ้าโหลดไม่สำเร็จให้ใช้มาสก์สำรองด้านล่าง
// แบบ fail-closed (บล็อกไว้ก่อน) ห้ามปล่อยผ่านเพราะ helper หาย
let roleGuardApi = null;
const roleGuardReady = import('../lib/roleGuard.js')
    .then(m => { roleGuardApi = m; return m; })
    .catch(() => null);
const FALLBACK_DANGEROUS_MASK = 805306430n; // Admin|ManageRoles|ManageChannels|ManageGuild|Ban|Kick|ManageWebhooks

async function checkGrantableRole(role, guildId = '') {
    await roleGuardReady;
    if (roleGuardApi) return roleGuardApi.assertGrantableRole(role, { guildId });
    if (!role) return { ok: false, dangerousPermissions: [], reason: 'ไม่พบยศนี้ในเซิร์ฟเวอร์แล้ว' };
    if (guildId && String(role.id) === String(guildId)) {
        return { ok: false, dangerousPermissions: [], reason: 'ห้ามแจกยศ @everyone อัตโนมัติ' };
    }
    if (role.managed) return { ok: false, dangerousPermissions: [], reason: 'ยศนี้เป็นยศที่ระบบ/บอทอื่นจัดการ แจกเองไม่ได้' };
    let bits = 0n;
    try { bits = BigInt(role.permissions?.bitfield ?? 0); } catch { bits = 0n; }
    if ((bits & FALLBACK_DANGEROUS_MASK) !== 0n) {
        return { ok: false, dangerousPermissions: [], reason: `ยศ "${role.name}" มีสิทธิ์ระดับผู้ดูแล ห้ามแจก/ขายอัตโนมัติเด็ดขาด` };
    }
    return { ok: true, dangerousPermissions: [], reason: '' };
}

// หายศ Staff สำหรับให้สิทธิ์เห็นห้อง Ticket:
// ใช้ staffRoleId ที่ตั้งไว้ก่อน ถ้าไม่ได้ตั้ง/ยศหายไปแล้ว ให้หายศชื่อแนว
// staff/mod/ทีมงาน ที่มีสิทธิ์ ManageMessages (ไม่ใช่ @everyone/ยศบอท)
function resolveStaffRole(guild, settings = {}) {
    if (!guild) return null;
    const configuredId = String(settings.staffRoleId || '').trim();
    if (/^\d{15,22}$/.test(configuredId)) {
        const configured = guild.roles.cache.get(configuredId);
        if (configured && configured.id !== guild.id) return configured;
    }
    const candidates = [...guild.roles.cache.values()]
        .filter(r => r.id !== guild.id && !r.managed
            && r.permissions.has(PermissionFlagsBits.ManageMessages)
            && /staff|mod|admin|ทีมงาน|ผู้ดูแล/i.test(r.name))
        .sort((a, b) => b.position - a.position);
    return candidates[0] || null;
}

function buildTicketOverwrites(guild, userId, botUserId, settings = {}) {
    const overwrites = [
        { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: userId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
        { id: botUserId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.AttachFiles] }
    ];
    const staffRole = resolveStaffRole(guild, settings);
    if (staffRole) {
        overwrites.push({ id: staffRole.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
    }
    return { overwrites, staffRole };
}

// กรองรายการร้านยศให้เหลือเฉพาะยศที่ขายได้จริง เกณฑ์เดียวกับตอนซื้อ:
// ยศยังมีอยู่ ไม่ใช่ยศสิทธิ์ผู้ดูแล และยศบอทอยู่สูงกว่ายศที่จะมอบ
// ไม่งั้นแผงหลักนับว่าพร้อมขาย แต่ลูกค้าจ่ายแล้วบอทมอบยศไม่ได้
// คืน { safeItems, blockedItems } โดย blockedItems มีเหตุผลกำกับ
async function partitionRoleShopItems(guild, items) {
    const safeItems = [];
    const blockedItems = [];
    // ดึงยศจาก Discord ไม่สำเร็จชั่วคราวคือยังตรวจไม่ได้ ไม่ใช่ขายไม่ได้
    // แยกจากยศหายจริง สิทธิ์สูงเกิน และลำดับยศต่ำกว่า ไม่งั้นแผงหลัก
    // หักคะแนนพร้อมใช้ทั้งที่ของขายยังอยู่ครบ
    const unknownItems = [];
    const me = guild?.members?.me
        || await guild?.members?.fetchMe?.().catch(() => null);
    const botHighest = Number(me?.roles?.highest?.position);
    for (const item of (Array.isArray(items) ? items : [])) {
        const roleId = String(item?.roleId || '').trim();
        let role = null;
        let fetchFailed = false;
        if (/^\d{15,22}$/.test(roleId)) {
            role = guild.roles.cache.get(roleId) || null;
            if (!role) {
                try {
                    role = await guild.roles.fetch(roleId);
                } catch (err) {
                    // รหัสยศไม่รู้จักคือยศหายจริง แบบอื่นคือดึงไม่สำเร็จชั่วคราว
                    if (Number(err?.code) !== 10011) fetchFailed = true;
                }
            }
        }
        if (!role) {
            if (fetchFailed) {
                unknownItems.push({ item, reason: 'ยังตรวจยศนี้กับ Discord ไม่ได้ตอนนี้ กดรีเฟรชอีกครั้ง' });
            } else {
                blockedItems.push({ item, reason: 'ไม่พบยศนี้ในเซิร์ฟเวอร์' });
            }
            continue;
        }
        const guard = await checkGrantableRole(role, guild.id);
        if (!guard.ok) blockedItems.push({ item, reason: guard.reason });
        else if (Number.isFinite(botHighest) && Number(role.position) >= botHighest) {
            blockedItems.push({ item, reason: 'ยศนี้อยู่สูงกว่ายศบอท บอทมอบให้ลูกค้าไม่ได้ ลากยศบอทขึ้นเหนือยศที่ขายก่อน' });
        } else safeItems.push(item);
    }
    return { safeItems, blockedItems, unknownItems };
}

// ชุดค่าที่ส่งเข้าแผงร้านยศ: ใบขายได้อยู่ในเมนู ใบติดเงื่อนไขยังอยู่
// บนแผงครบพร้อมราคาเดิมและเหตุผล หลักฐานกู้คืนจึงไม่หายตอนรีเฟรช
// เดิมทุกทางส่งเฉพาะใบขายได้ แผงเลยโชว์ศูนย์และหลักฐานหายทั้งชุด
function roleShopPanelSettings(settings, partitioned) {
    const safeItems = partitioned?.safeItems || [];
    const blockedItems = partitioned?.blockedItems || [];
    return {
        ...(settings || {}),
        roleShopItems: safeItems,
        roleShopBlockedItems: blockedItems.map(b => ({
            ...(b.item || {}), title: b.item?.title || '', reason: b.reason
        })),
        roleShopItemsBlockedOnly:
            safeItems.length === 0 && blockedItems.length > 0
    };
}

function callHostRpc(type, payload = {}, timeoutMs = 8000) {
    if (typeof process.send !== 'function') {
        return Promise.resolve({ ok: false, error: 'ไม่ได้รันบอทผ่านระบบเว็บโฮสต์' });
    }
    const requestId = `host_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    return new Promise(resolve => {
        const timer = setTimeout(() => {
            pendingHostRpc.delete(requestId);
            resolve({ ok: false, error: 'หมดเวลารอตอบกลับจากฐานข้อมูลเว็บ' });
        }, timeoutMs);
        pendingHostRpc.set(requestId, { resolve, timer });
        try {
            process.send({ type, requestId, ...payload });
        } catch (err) {
            clearTimeout(timer);
            pendingHostRpc.delete(requestId);
            resolve({ ok: false, error: err.message });
        }
    });
}

// ตัวละคร AI ประจำห้องตามชื่อ/หัวข้อห้อง ผู้ใช้เลือกเองเมื่อไรใช้ที่เลือก
function roomPersona(interaction, chosen = '') {
    if (chosen) return chosen;
    // หัวข้อห้องรุ่นใหม่เป็นภาษาไทยล้วน ยังรองรับเครื่องหมายเก่าในห้องเดิม
    const text = `${interaction.channel?.name || ''} ${interaction.channel?.topic || ''}`.toLowerCase();
    const marker = text.match(/meovv:auto:(shop|cards|ticket|welcome|verify)\b/);
    if (marker) return { shop: 'shop', cards: 'cards', ticket: 'support', welcome: 'welcome', verify: 'welcome' }[marker[1]];
    if (/ยืนยันตัวตน|verify/.test(text)) return 'welcome';
    if (/การ์ดลูมาดริฟต์|เปิดซองการ์ด|สะสมการ์ด|ลูมาดริฟต์/.test(text)) return 'cards';
    if (/ติดต่อทีมงาน|ขอความช่วยเหลือ|เปิดห้องคุยส่วนตัว|ตั๋ว|ticket|support/.test(text)) return 'support';
    if (/หน้าร้าน|ร้านเกม|ร้านค้า|เปิดร้าน|ซื้อของ/.test(text)) return 'shop';
    if (/ต้อนรับ|welcome|ทักสมาชิกใหม่/.test(text)) return 'welcome';
    return '';
}

// --- meovv AI (/ai) ตัวช่วยแสดงผล ---
function meovvAiQuotaFooter(quota) {
    if (!quota) return 'meovv AI • บัญชี Discord เดียวกับเว็บ';
    return `แพ็ก ${quota.planName} • คงเหลือ ${Number(quota.remainingTokens || 0).toLocaleString()} / ${Number(quota.monthlyTokenLimit || 0).toLocaleString()} โทเคน`;
}

function meovvAiErrorEmbed(guildId, res, fallbackTitle = 'meovv AI ใช้ไม่ได้ตอนนี้') {
    const quotaFull = res?.code === 'quota_exhausted';
    return new EmbedBuilder()
        .setColor(0xef4444)
        .setTitle(quotaFull ? 'โควตา meovv AI ประจำเซิร์ฟเวอร์เต็มแล้ว' : `🐱 ${fallbackTitle}`)
        .setDescription(String(res?.error || 'ลองใหม่ในอีกสักครู่').slice(0, 3900))
        .setFooter({ text: meovvAiQuotaFooter(res?.quota) });
}

// แปลงผลสร้างรูปจากโฮสต์เป็นไฟล์แนบจริง: base64 แนบตรง ๆ ส่วน url โหลดมา
// แนบเป็นไฟล์ก่อน (ลิงก์ต้นทางหมดอายุได้) โหลดไม่สำเร็จค่อยฝังลิงก์ใน embed
async function meovvAiImageAttachment(res) {
    const ext = /jpe?g/i.test(String(res?.mimeType || '')) ? 'jpg'
        : /webp/i.test(String(res?.mimeType || '')) ? 'webp' : 'png';
    if (res?.imageBase64) {
        const buffer = Buffer.from(String(res.imageBase64), 'base64');
        if (buffer.length > 0 && buffer.length <= 24 * 1024 * 1024) {
            return { file: new AttachmentBuilder(buffer, { name: `meovv-ai.${ext}` }), imageRef: `attachment://meovv-ai.${ext}` };
        }
        return null;
    }
    const url = String(res?.imageUrl || '').trim();
    if (!/^https:\/\//i.test(url)) return null;
    try {
        const fetched = await fetch(url, { signal: AbortSignal.timeout(20000) });
        const contentType = String(fetched.headers.get('content-type') || '');
        if (fetched.ok && /^image\//i.test(contentType)) {
            const buffer = Buffer.from(await fetched.arrayBuffer());
            if (buffer.length > 0 && buffer.length <= 24 * 1024 * 1024) {
                const urlExt = /jpe?g/i.test(contentType) ? 'jpg' : /webp/i.test(contentType) ? 'webp' : 'png';
                return { file: new AttachmentBuilder(buffer, { name: `meovv-ai.${urlExt}` }), imageRef: `attachment://meovv-ai.${urlExt}` };
            }
        }
    } catch {}
    return { file: null, imageRef: url };
}

function loadStudioBlueprint() {
    try {
        if (fs.existsSync(BLUEPRINT_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8'));
            if (Array.isArray(parsed?.cats) && Array.isArray(parsed?.roles)) return parsed;
        }
    } catch {}
    return null;
}

// ค่าที่โฮสต์ยังไม่มีช่องเก็บ (แบบเซิร์ฟเวอร์ปัจจุบัน ยศลูกค้า) เก็บฝั่งบอทเอง
// ไม่งั้นตั้งค่าเสร็จแล้วแผงหลักบอกแบบไม่ตรง และกดตั้งค่าซ้ำสร้างยศซ้ำ
const BOT_LOCAL_SETTINGS_PATH = path.join(XM_DATA_DIR, 'bot_local_settings.json');
function loadBotLocalSettings(guildId) {
    try {
        const all = JSON.parse(fs.readFileSync(BOT_LOCAL_SETTINGS_PATH, 'utf8'));
        return (all && all[guildId]) || {};
    } catch { return {}; }
}
function saveBotLocalSettings(guildId, patch) {
    try {
        let all = {};
        try { all = JSON.parse(fs.readFileSync(BOT_LOCAL_SETTINGS_PATH, 'utf8')) || {}; } catch {}
        const next = { ...(all[guildId] || {}) };
        for (const [key, value] of Object.entries(patch || {})) {
            if (value === undefined) delete next[key];
            else next[key] = value;
        }
        all[guildId] = next;
        fs.writeFileSync(`${BOT_LOCAL_SETTINGS_PATH}.tmp`, JSON.stringify(all, null, 2));
        fs.renameSync(`${BOT_LOCAL_SETTINGS_PATH}.tmp`, BOT_LOCAL_SETTINGS_PATH);
    } catch {}
}

// ค่าเฉพาะฝั่งบอท (แบบเซิร์ฟเวอร์ ห้องที่ตัวติดตั้งสร้าง ทะเบียนแผง)
// เติมเฉพาะช่องที่ค่าหลักยังว่าง ห้ามทับรายการยศขาย โหมดจำลอง
// และเบอร์รับเงินเด็ดขาด ค่าเก่าค้างในไฟล์นี้เคยทับชุดจริงจนแผงหลัก
// บอกไม่มีของขายทั้งที่เว็บกับแผงขายยศเห็นรายการครบ
const BOT_LOCAL_FILL_KEYS = [
    'setupTemplateId', 'customerRoleId', 'adminAlertChannelId',
    'setupRoomIds', 'setupCategoryIds', 'panelRegistry', 'roleShopPanels',
    'autoRoleId', 'staffRoleId', 'welcomeChannelId', 'ticketCategoryId',
    'paymentLogChannelId', 'ticketLogChannelId'
];
function mergeBotLocalSettings(base, guildId) {
    const local = loadBotLocalSettings(guildId);
    const merged = { ...(base || {}) };
    for (const key of BOT_LOCAL_FILL_KEYS) {
        const current = merged[key];
        const empty = current === undefined || current === null || current === ''
            || (Array.isArray(current) && current.length === 0)
            || (current && typeof current === 'object' && !Array.isArray(current)
                && Object.keys(current).length === 0);
        if (empty && local[key] !== undefined) merged[key] = local[key];
    }
    return merged;
}

function loadGuildSettings(guildId) {
    try {
        if (fs.existsSync(GUILD_SETTINGS_PATH)) {
            const all = JSON.parse(fs.readFileSync(GUILD_SETTINGS_PATH, 'utf8'));
            if (all && all[guildId]) return mergeBotLocalSettings(all[guildId], guildId);
        }
    } catch {}
    return mergeBotLocalSettings({}, guildId);
}

// เขียนค่าชุดเดียวจากโฮสต์ลงไฟล์สำเนาให้แผงที่อ่านไฟล์ตรง ๆ
// (แผงขายยศ) เห็นตรงกันทันที ไม่รอใครบันทึกครั้งต่อไป
// เก็บเซิร์ฟอื่นกับคำตอบอัตโนมัติเดิมไว้ครบ เขียนไฟล์ชั่วคราวชื่อไม่ซ้ำ
// กันสองโปรเซสเขียนชนกันจนไฟล์สำเนาเสียแล้วทุกแผงอ่านเป็นค่าว่าง
function writeGuildSettingsMirrorEntry(guildId, settings) {
    try {
        let all = {};
        try {
            const parsed = JSON.parse(fs.readFileSync(GUILD_SETTINGS_PATH, 'utf8'));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) all = parsed;
        } catch {}
        const prev = all[guildId] && typeof all[guildId] === 'object' ? all[guildId] : {};
        // ค่าว่างห้ามเขียนทับรายการจริงในสำเนา โฮสต์ตอบว่างรอบเดียว
        // เคยล้างสำเนาจนแผงขายยศกับแผงหลักเห็นศูนย์พร้อมกัน
        const merged = guildSettingsMerge.mergeGuildSettings(settings, prev);
        all[guildId] = { ...merged, autoReplies: prev.autoReplies || [] };
        const tmp = `${GUILD_SETTINGS_PATH}.${process.pid}.${Date.now().toString(36)}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(all, null, 2));
        fs.renameSync(tmp, GUILD_SETTINGS_PATH);
    } catch {}
}

// ค่าตั้งค่าเซิร์ฟเวอร์ชุดเดียว: ถามฐานเว็บก่อนเสมอ ไฟล์สำเนาเป็นตัวสำรอง
// ตอนโฮสต์ตอบไม่ได้เท่านั้น สองฝั่งเห็นไม่ตรงกันเมื่อไรซ่อมทันที:
// โฮสต์มีรายการแต่สำเนาว่าง เขียนสำเนาให้ตรง โฮสต์ว่างแต่สำเนามีรายการจริง
// ยกรายการเข้าฐานเว็บเลย แผงหลัก แผงจำลอง แผงขายยศ และเว็บ
// จะได้เห็นชุดเดียวกันจริง ไม่ใช่แค่รอบนี้รอบเดียว
async function loadGuildSettingsFresh(guildId) {
    const mirror = loadGuildSettings(guildId);
    try {
        const rpc = await callHostRpc('get_guild_settings_ipc', { guildId }, 2000);
        if (rpc?.ok && rpc.settings && typeof rpc.settings === 'object') {
            // รวมด้วยกติกากลาง: ค่าว่างจากโฮสต์ไม่ทับรายการจริงในสำเนา
            let merged = guildSettingsMerge.mergeGuildSettings(rpc.settings, mirror);
            const hostItems = guildSettingsMerge.roleShopItemsOf(rpc.settings);
            if (!hostItems.length && merged.roleShopItems.length) {
                // ฐานเว็บว่างแต่สำเนามีของจริง ยกกลับเข้าฐานเว็บเลย
                // เว็บจะได้เห็นชุดเดียวกับแผง ไม่ใช่เห็นว่างอยู่ฝั่งเดียว
                const patch = { roleShopItems: merged.roleShopItems };
                if (!rpc.settings.walletPhone && merged.walletPhone) {
                    patch.walletPhone = merged.walletPhone;
                }
                const saved = await callHostRpc(
                    'save_guild_settings_ipc', { guildId, patch }, 2000).catch(() => null);
                if (saved?.ok && saved.settings) {
                    merged = guildSettingsMerge.mergeGuildSettings(saved.settings, merged);
                }
            }
            writeGuildSettingsMirrorEntry(guildId, merged);
            return mergeBotLocalSettings(merged, guildId);
        }
    } catch {}
    // โฮสต์ตอบไม่ได้ ใช้สำเนาชุดล่าสุด แผงยังเห็นรายการเดิมครบ
    return mirror;
}

// บันทึกรายการที่กู้ได้กลับทุกที่: ฐานเว็บผ่านโฮสต์ และไฟล์สำเนา
// โฮสต์ตอบไม่ได้ก็ยังเขียนสำเนาไว้ก่อน แผงรอบนี้เห็นรายการทันที
async function adoptRoleShopItems(guildId, settings, items) {
    const next = { ...(settings || {}), roleShopItems: items, roleShopClearedAt: '' };
    try {
        const saved = await callHostRpc(
            'save_guild_settings_ipc', { guildId, patch: { roleShopItems: items } }, 2000);
        if (saved?.ok && saved.settings) {
            const merged = guildSettingsMerge.mergeGuildSettings(saved.settings, next);
            writeGuildSettingsMirrorEntry(guildId, merged);
            return mergeBotLocalSettings(merged, guildId);
        }
    } catch {}
    writeGuildSettingsMirrorEntry(guildId, next);
    return mergeBotLocalSettings(next, guildId);
}

// กู้รายการยศขายเมื่อชุดที่บันทึกว่างและเจ้าของไม่ได้ลบหมดเอง
// หลักฐานบนแผงโดนแก้เป็นว่างหมดแล้วก็ยังกู้ได้ตามลำดับ: ออเดอร์
// จำลอง/ออเดอร์จริงเดิมจับคู่ยศจริงในเซิร์ฟ ยศชื่อตรงชุดเริ่มต้น
// และสุดท้ายสร้างชุดเริ่มต้น 3 ใบสิทธิ์ปลอดภัยให้เอง ไม่บังคับ
// เจ้าของตั้งใหม่ createMissing=false คือจับคู่ยศที่มีอยู่เท่านั้น
// ไม่สร้างยศใหม่ (ทางที่คนกดไม่ใช่แอดมิน) คืน { settings, recovered,
// createdRoleTitles, errors } รายการที่กู้ได้บันทึกกลับฐาน+สำเนาทันที
const roleShopRecoveryLocks = new Map();
function ensureRoleShopItemsRecovered(guild, settings, { createMissing = true } = {}) {
    const key = String(guild?.id || '');
    const previous = roleShopRecoveryLocks.get(key) || Promise.resolve();
    const run = previous.catch(() => null)
        .then(() => ensureRoleShopItemsRecoveredInner(guild, settings, { createMissing }));
    roleShopRecoveryLocks.set(key, run);
    run.finally(() => {
        if (roleShopRecoveryLocks.get(key) === run) roleShopRecoveryLocks.delete(key);
    }).catch(() => null);
    return run;
}
async function ensureRoleShopItemsRecoveredInner(guild, settings, { createMissing = true } = {}) {
    const current = settings && typeof settings === 'object' ? settings : {};
    const idle = { settings: current, recovered: 0, createdRoleTitles: [], errors: [] };
    if (!guild?.id || guildSettingsMerge.roleShopItemsOf(current).length) return idle;
    if (String(current.roleShopClearedAt || '').trim()) return idle;
    await autoSetupReady;
    if (!autoSetupApi?.planRoleShopRecovery) return idle;
    // อ่านยศสดก่อนตัดสิน ยศที่เพิ่งสร้างหรือเพิ่งลบต้องเห็นตามจริง
    await guild.roles.fetch().catch(() => null);
    const me = guild.members?.me
        || await guild.members?.fetchMe?.().catch(() => null);
    const plan = autoSetupApi.planRoleShopRecovery({
        items: [],
        clearedAt: current.roleShopClearedAt || '',
        guildId: guild.id,
        orders: RoleShop.loadRoleShopOrderEvidence
            ? RoleShop.loadRoleShopOrderEvidence(guild.id) : [],
        guildRoles: [...guild.roles.cache.values()].map(role => ({
            id: String(role.id || ''),
            name: String(role.name || ''),
            managed: Boolean(role.managed),
            dangerous: (role.permissions?.bitfield !== undefined
                && (BigInt(role.permissions.bitfield) & FALLBACK_DANGEROUS_MASK) !== 0n),
            position: Number(role.position)
        })),
        botHighestPosition: Number.isFinite(Number(me?.roles?.highest?.position))
            ? Number(me.roles.highest.position) : null
    });
    if (plan.action !== 'recover') return idle;
    const createdRoleIds = {};
    const createdRoleTitles = [];
    const errors = [];
    if (createMissing) {
        for (const create of plan.createRoles) {
            try {
                // ยศที่สร้างให้เองสิทธิ์ว่างเสมอ ไม่มีสิทธิ์ผู้ดูแล
                const role = await guild.roles.create({
                    name: create.title,
                    permissions: [],
                    reason: 'meovv กู้รายการยศขายชุดเริ่มต้นให้เอง'
                });
                createdRoleIds[create.title] = role.id;
                createdRoleTitles.push(create.title);
            } catch (err) {
                errors.push(`สร้างยศ ${create.title} ให้เองไม่ได้: ${String(err?.message || err).slice(0, 160)} เจ้าของเติมสิทธิ์จัดการยศให้บอทแล้วกดตั้งค่าทั้งหมดอีกครั้ง`);
            }
        }
    }
    const items = autoSetupApi.roleShopRecoveryItems(plan, createdRoleIds);
    if (!items.length) return { ...idle, errors };
    const adopted = await adoptRoleShopItems(guild.id, current, items)
        .catch(() => ({ ...current, roleShopItems: items, roleShopClearedAt: '' }));
    console.log(`[roleShop] กู้รายการยศ ${items.length} รายการจาก${plan.source === 'order' ? 'ออเดอร์เดิม' : plan.source === 'existing_role' ? 'ยศชื่อตรงชุดเริ่มต้นในเซิร์ฟ' : 'ชุดเริ่มต้น'} เซิร์ฟ ${guild.id} รุ่น ${BOT_VERSION} เครื่อง ${BOT_INSTANCE_ID}`);
    return { settings: adopted, recovered: items.length, createdRoleTitles, errors };
}


// ---------- แผงประจำห้อง: ใช้ของเดิม อัปเดตเดิม เก็บกวาดตัวซ้ำของบอทเอง ----------
// หัวข้อห้องเป็นภาษาไทยล้วน ไม่เขียนรหัสระบบให้สมาชิกเห็น ตัวตนห้องเก็บจาก
// รหัสห้องใน bot_local_settings.json (สมาชิกไม่เห็น) บวกชื่อห้องมาตรฐาน
function cleanRoomTopic(topic = '', fallback = '') {
    if (onboardingApi?.cleanSetupRoomTopic) return onboardingApi.cleanSetupRoomTopic(topic, fallback);
    const cleaned = String(topic || '')
        .replace(/[·•|/-]?\s*meovv:auto:[a-z][a-z0-9_-]*/gi, '')
        .replace(/\s{2,}/g, ' ')
        .replace(/[·•|/-]\s*$/, '')
        .trim();
    return (cleaned || String(fallback || '').trim()).slice(0, 200);
}

function panelMessageMatches(message, botUserId, markers) {
    // ดูเฉพาะรหัสปุ่มจริงในคอมโพเนนต์ ข้อความของบอทที่แค่พูดถึงชื่อปุ่ม
    // หรือปุ่มส่วนตัวชื่อคล้ายกัน จะได้ไม่ถูกนับเป็นแผงประจำแล้วโดนลบ
    if (panelDedupeApi?.isBotPanelMessage) {
        return panelDedupeApi.isBotPanelMessage(message, botUserId, markers);
    }
    if (!message?.id || !botUserId
        || String(message.author?.id || '') !== String(botUserId)) return false;
    const ids = [];
    const walk = node => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) { node.forEach(walk); return; }
        const id = node.customId || node.custom_id || node.data?.custom_id || '';
        if (id) ids.push(String(id));
        if (Array.isArray(node.components)) walk(node.components);
        if (node.accessory) walk(node.accessory);
    };
    walk(message.components || []);
    const list = Array.isArray(markers) ? markers : [markers];
    return ids.some(id => list.some(marker => marker && (marker.endsWith(':')
        ? id.startsWith(marker)
        : id === marker
            || ((marker === 'meovv_verify' || marker === 'meovv_ticket_open')
                && id.startsWith(`${marker}:`)))));
}

// สแกนประวัติห้องหลายหน้า + ข้อความปักหมุด แผงเก่าที่อยู่ลึกเกิน 100 ข้อความ
// จะได้ไม่ถูกมองว่าไม่มีแล้วโพสต์ซ้ำอีกอัน
async function scanPanelMessages(channel, botUserId, markers) {
    const list = Array.isArray(markers) ? markers : [markers];
    if (!channel?.messages?.fetch) return null;
    const found = [];
    const seen = new Set();
    const collect = collection => {
        if (!collection) return 0;
        let added = 0;
        for (const message of collection.values()) {
            if (seen.has(message.id)) continue;
            seen.add(message.id);
            added++;
            if (panelMessageMatches(message, botUserId, list)) found.push(message);
        }
        return added;
    };
    let before;
    let readAny = false;
    for (let page = 0; page < 5; page++) {
        const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
        if (!batch) break;
        readAny = true;
        const added = collect(batch);
        const oldest = [...batch.values()].at(-1);
        if (!oldest || batch.size < 100 || added === 0) break;
        before = oldest.id;
    }
    if (typeof channel.messages.fetchPinned === 'function') {
        collect(await channel.messages.fetchPinned().catch(() => null));
    }
    if (!readAny && !found.length) return null;
    // ใหม่สุดก่อน: ใช้ตัวล่าสุดเป็นแผงหลัก ตัวเก่ากว่าเป็นตัวซ้ำ
    return found.sort((a, b) => (b.createdTimestamp || 0) - (a.createdTimestamp || 0));
}


// รูปการ์ดประกาศจาก /studio: แบนเนอร์สำเร็จรูปชี้ไปรูปแจกฟรีที่ตรวจสิทธิ์แล้ว
// ดาวน์โหลดมาตรวจเป็นไฟล์ภาพจริงแล้วแนบไปกับข้อความเสมอ
// ตรวจชนิดจากเนื้อไฟล์และขนาดก่อนแนบ รูปใช้ไม่ได้ส่งข้อความอย่างเดียว
// พร้อมบอกเหตุผลภาษาคน ไม่ปล่อยการ์ดเงียบ ๆ โดยไม่มีรูปและไม่มีคำอธิบาย
async function resolveStudioEmbedImage(rawUrl, index = 0) {
    const raw = String(rawUrl || '').trim();
    if (!raw) return { file: null, imageRef: '', fallbackTh: '' };
    await Promise.all([discordSyncReady, bannersReady]);
    const fallbackTh = discordSyncApi?.STUDIO_IMAGE_FALLBACK_TH
        || 'รูปแบนเนอร์ใช้ไม่ได้รอบนี้ ข้อความประกาศยังส่งครบตามเดิม';
    if (!discordSyncApi) return { file: null, imageRef: '', fallbackTh };
    const classified = discordSyncApi.classifyStudioImage(raw);
    const attach = buffer => {
        const checked = discordSyncApi.validateStudioImageBuffer(buffer);
        if (!checked.ok) return { file: null, imageRef: '', fallbackTh };
        const name = `meovv-banner-${index + 1}.${checked.ext}`;
        return {
            file: new AttachmentBuilder(buffer, { name }),
            imageRef: `attachment://${name}`,
            fallbackTh: ''
        };
    };
    try {
        if (classified.kind === 'local-file') {
            const publicDir = path.join(__dirname, '..', 'public');
            const filePath = path.resolve(publicDir, `.${classified.localPath}`);
            if (!filePath.startsWith(`${publicDir}${path.sep}`)) {
                return { file: null, imageRef: '', fallbackTh };
            }
            const stat = await fs.promises.stat(filePath).catch(() => null);
            if (!stat?.isFile() || stat.size > discordSyncApi.MAX_STUDIO_IMAGE_BYTES) {
                return { file: null, imageRef: '', fallbackTh };
            }
            return attach(await fs.promises.readFile(filePath));
        }
        if (classified.kind === 'data-url') {
            return attach(Buffer.from(classified.base64, 'base64'));
        }
        if (classified.kind === 'remote') {
            const fetched = await fetch(classified.url, { signal: AbortSignal.timeout(10000) });
            const contentType = String(fetched.headers.get('content-type') || '');
            const declaredSize = Number(fetched.headers.get('content-length') || 0);
            if (!fetched.ok || !/^image\//i.test(contentType)
                || declaredSize > discordSyncApi.MAX_STUDIO_IMAGE_BYTES) {
                return { file: null, imageRef: '', fallbackTh };
            }
            return attach(Buffer.from(await fetched.arrayBuffer()));
        }
    } catch {
        return { file: null, imageRef: '', fallbackTh };
    }
    return { file: null, imageRef: '', fallbackTh };
}

// ปักหมุดแผงประจำห้องให้สมาชิกหาเจอเสมอ ปักไม่ได้ (ไม่มีสิทธิ์จัดการ
// ข้อความ หรือหมุดเต็ม 50 อัน) ไม่ทำให้การวางแผงพัง แผงยังใช้ได้ตามเดิม
async function pinPanelMessage(message) {
    if (!message || message.pinned || typeof message.pin !== 'function') {
        return Boolean(message?.pinned);
    }
    return message.pin('meovv แผงประจำห้อง').then(() => true).catch(() => false);
}

// การ์ดแผงปัจจุบันทุกใบใช้รูปชัดจากทะเบียนภาพแจกฟรีและอิโมจิแมว
// เคลื่อนไหว Google Noto ที่มีอยู่แล้ว ไม่สร้างรูปเอง แผงเก่าที่ถูกแก้
// ทับจึงไม่ค้างรูปเบลอหรือลิงก์รูปที่แสดงไม่ได้จากรุ่นก่อน
// ภาพหัวแผงเคลื่อนไหวต้นฉบับจาก Google Noto Animated Emoji
// สัญญาอนุญาต CC BY 4.0 เครดิตอยู่ท้ายแผงและ docs/ASSET-REGISTRY.md
// ไม่ได้สร้างรูปเอง ภาพหัวขยับจริงทุกแผง ไม่ใช่แค่รูปย่อแมว
const ANIMATED_HEADER_URLS = {
    verify: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f512/512.gif',
    ticket: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f39f/512.gif',
    cards: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.gif',
    welcome: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f496/512.gif',
    shop: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f6d2/512.gif',
    role_shop: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f451/512.gif',
    simulated: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f3b2/512.gif',
    guide: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4a1/512.gif',
    main: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4c8/512.gif',
    faq: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2757/512.gif',
    antiraid: 'https://fonts.gstatic.com/s/e/notoemoji/latest/26a0/512.gif',
    cleanup: 'https://fonts.gstatic.com/s/e/notoemoji/latest/274c/512.gif',
    template: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f680/512.gif'
};
const ANIMATED_EMOJI_CREDIT_TH =
    'อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) สัญญาอนุญาต CC BY 4.0';

function currentPanelEmbed(title, description, color = 0xe12d84) {
    // รูปใหญ่ตรงงานของแผงนั้นจากทะเบียนภาพแจกฟรี แผงตั๋วใช้ภาพ
    // โต๊ะช่วยเหลือกับอิโมจิตั๋วเคลื่อนไหว Google Noto แผงอื่นใช้
    // อิโมจิแมวเคลื่อนไหวตัวเดิม ชื่อแผงไม่เข้ากลุ่มไหนใช้ปกหลัก
    const name = String(title || '');
    const kind = /ติดต่อทีมงาน|เปิด Ticket/.test(name) ? 'ticket'
        : /แผงกัน raid|ออโต้มอด/.test(name) ? 'antiraid'
        : /ลบห้อง|ลบยศ/.test(name) ? 'cleanup'
        : /คำถามที่พบบ่อย/.test(name) ? 'faq'
        : /ตั้งค่าเซิร์ฟเวอร์ให้แล้ว|เลือกแบบเซิร์ฟเวอร์/.test(name) ? 'template'
        : /ยืนยันตัวตน/.test(name) ? 'verify'
        : /การ์ดลูมาดริฟต์/.test(name) ? 'cards'
        : /โหมดจำลอง/.test(name) ? 'simulated'
        : /ร้านค้ายศ|ร้านยศ/.test(name) ? 'role_shop'
        : /หน้าร้าน|ร้านค้า/.test(name) ? 'shop'
        : /คู่มือเริ่มต้น/.test(name) ? 'guide'
        : /ยินดีต้อนรับ|ต้อนรับ/.test(name) ? 'welcome' : '';
    return new EmbedBuilder()
        .setColor(color)
        .setTitle(title)
        .setDescription(description)
        // ภาพหัวเคลื่อนไหวประจำแผงทุกใบ แผงไม่เข้ากลุ่มใช้ภาพหลักเคลื่อนไหว
        // เดิมภาพหัวเป็นภาพนิ่ง รูปย่อแมวขยับอย่างเดียว คนเลยยืนยันไม่ได้
        .setImage(ANIMATED_HEADER_URLS[kind] || ANIMATED_HEADER_URLS.main)
        .setThumbnail(kind === 'ticket' ? ticketPanelThumbnailUrl() : panelThumbnailUrl())
        .setFooter({ text: ANIMATED_EMOJI_CREDIT_TH });
}

// แผงห้องต้อนรับประกอบที่เดียวทุกทาง ข้อความกับปุ่มจะได้ตรงกัน
// รู้ห้องยืนยันตัวตนต้องมีปุ่มลิงก์ไปห้องนั้นจริง ไม่รู้ห้องข้อความ
// ต้องไม่บอกให้กดปุ่มที่ไม่มี เดิมทางรีเฟรชกับแบบร่างวางแผงมีแค่
// ปุ่มวิธีเริ่มต้น แต่ข้อความบอกให้กดปุ่มไปห้องยืนยันตัวตน
function welcomePanelPayload(guild, { welcomeEnabled = true, verifyRoomId = '', color } = {}) {
    const hasVerifyLink = /^\d{15,22}$/.test(String(verifyRoomId || ''))
        && /^\d{15,22}$/.test(String(guild?.id || ''));
    const welcomeText = onboardingApi?.welcomePanelText
        ? onboardingApi.welcomePanelText({
            guildName: guild?.name || '', welcomeEnabled, hasVerifyLink
        })
        : {
            title: `👋 ยินดีต้อนรับสู่ ${guild?.name || 'เซิร์ฟเวอร์ของเรา'}`.slice(0, 240),
            description: hasVerifyLink
                ? 'สมาชิกใหม่กดปุ่มไปห้องยืนยันตัวตนด้านล่าง รับยศแล้วเข้าห้องอื่นได้เลย'
                : 'สมาชิกใหม่ไปห้องยืนยันตัวตนก่อน รับยศแล้วเข้าห้องอื่นได้เลย'
        };
    const buttons = [];
    if (hasVerifyLink) {
        buttons.push(new ButtonBuilder()
            .setLabel('ไปห้องยืนยันตัวตน').setEmoji('🛡️').setStyle(ButtonStyle.Link)
            .setURL(`https://discord.com/channels/${guild.id}/${verifyRoomId}`));
    }
    buttons.push(new ButtonBuilder()
        .setCustomId('meovv_welcome_info').setLabel('วิธีเริ่มต้น')
        .setEmoji(animatedButtonEmoji(guild, 'sparkles', '👋'))
        .setStyle(ButtonStyle.Primary));
    return {
        embeds: [currentPanelEmbed(welcomeText.title, welcomeText.description, color)],
        components: [new ActionRowBuilder().addComponents(...buttons)]
    };
}

// วางแผงแบบไม่ซ้อน: เจอแผงเดิมของบอทแก้ข้อความเดิมให้เป็นปัจจุบัน
// และลบแผงซ้ำที่เป็นของบอทเองทิ้ง ไม่แตะข้อความของคนอื่นเด็ดขาด
async function postOrUpdatePanelMessage(channel, botUserId, markers, rawPayload, options = {}) {
    if (!channel?.isTextBased?.()) return { posted: false, updated: false, removedDuplicates: 0, messageId: '', scanKnown: false, found: false, pinned: false };
    // กุญแจห้อง + ชนิดแผง: กดส่งพร้อมกันกี่ทางก็เรียงคิวทำทีละทาง
    // ทางหลังสแกนเห็นแผงของทางแรกแล้วแก้ใบเดิม ไม่โพสต์ซ้อนเวลาเดียวกัน
    await Promise.all([panelDedupeReady, animatedEmojiReady]);
    // แคชอิโมจิว่างทั้งที่เซิร์ฟเวอร์มีตัวเคลื่อนไหวอยู่แล้ว (บอทเพิ่ง
    // ขึ้นหรือตัวอื่นอัปโหลดไว้) ดึงรายการจริงก่อนวางแผง ไม่งั้นปุ่ม
    // ค้างอิโมจิธรรมดาทั้งที่สรุปบอกมีอยู่แล้วครบทุกตัว
    if (channel.guild?.emojis?.fetch
        && !(channel.guild.emojis.cache?.size > 0)) {
        await channel.guild.emojis.fetch().catch(() => null);
    }
    // ปุ่มที่ใช้ิโมจิร้านค้าเปลี่ยนเป็นตัวเคลื่อนไหวที่อัปโหลดเข้า
    // เซิร์ฟเวอร์แล้ว แผงประกอบจากโมดูลไหนก็ขยับเหมือนกันทุกทาง
    if (animatedEmojiApi?.applyGuildShopEmojiToPayload && channel.guild?.emojis) {
        animatedEmojiApi.applyGuildShopEmojiToPayload(rawPayload, channel.guild.emojis);
    }
    // ปุ่มชนิดเดียวกันหลายใบหรือปุ่มชนเมนูเลือกในแผงใบเดียว
    // แยกเลขท้ายก่อนส่งทุกทาง Discord จะได้ไม่ปฏิเสธทั้งข้อความ
    const payload = panelDedupeApi?.uniqueComponentCustomIds
        ? panelDedupeApi.uniqueComponentCustomIds(rawPayload)
        : rawPayload;
    // ส่งเครื่องหมายครบชุดให้ตัวทำกุญแจ แผงตั๋วที่เริ่มด้วยปุ่มเลือกหัวข้อ
    // กับที่เริ่มด้วยปุ่มเปิดตั๋วจะได้กุญแจดอกเดียวกัน เรียงคิวกันจริง
    const key = panelDedupeApi
        ? panelDedupeApi.panelKey(channel.id, markers)
        : `${channel.id}:${(Array.isArray(markers) ? markers[0] : markers) || 'panel'}`;
    if (panelDedupeApi?.postPanelOnce) {
        // ตัวกลางเดียวกับทุกทาง ตรวจสิทธิ์ก่อนสรุปไม่มีแผงเดิม ส่งแล้ว
        // สแกนซ้ำลบใบซ้ำของบอทเองเหลือใบเดียว ข้ามโปรเซสก็กันได้
        const result = await panelDedupeApi.postPanelOnce({
            channel, botUserId, markers, payload,
            createIfMissing: options.createIfMissing !== false
        });
        const guildId = String(channel.guildId || channel.guild?.id || '');
        if (guildId && result.messageId) {
            const registry = { ...(loadBotLocalSettings(guildId).panelRegistry || {}) };
            if (registry[key] !== result.messageId) {
                registry[key] = result.messageId;
                saveBotLocalSettings(guildId, { panelRegistry: registry });
            }
        }
        let pinned = false;
        if (options.pin && result.messageId && channel.messages?.fetch) {
            const message = await channel.messages.fetch(result.messageId).catch(() => null);
            pinned = await pinPanelMessage(message);
        }
        return { ...result, pinned };
    }
    return withPanelLock(key, () => postOrUpdatePanelMessageOnce(channel, botUserId, markers, payload, options));
}

async function postOrUpdatePanelMessageOnce(channel, botUserId, markers, payload, { createIfMissing = true, pin = false } = {}) {
    await panelDedupeReady;
    const registryKey = panelDedupeApi
        ? panelDedupeApi.panelKey(channel.id, markers)
        : `${channel.id}:${(Array.isArray(markers) ? markers[0] : markers) || 'panel'}`;
    const guildId = String(channel.guildId || channel.guild?.id || '');
    const rememberPanel = messageId => {
        if (!guildId || !messageId) return;
        const registry = { ...(loadBotLocalSettings(guildId).panelRegistry || {}) };
        if (registry[registryKey] === messageId) return;
        registry[registryKey] = messageId;
        saveBotLocalSettings(guildId, { panelRegistry: registry });
    };
    const editPayload = panelDedupeApi?.normalizePanelEditPayload
        ? panelDedupeApi.normalizePanelEditPayload(payload)
        : payload;
    const errorTh = err => panelDedupeApi?.panelErrorTh
        ? panelDedupeApi.panelErrorTh(err)
        : `วางแผงไม่ได้: ${String(err?.message || err || '').slice(0, 160)}`;
    const deleteOwnPanels = async messages => {
        let removed = 0;
        for (const message of messages) {
            // ลบเฉพาะแผงชนิดเดียวกันของบอทตัวนี้เองเท่านั้น
            if (!panelMessageMatches(message, botUserId, markers)) continue;
            const deleted = await message.delete().then(() => true).catch(() => false);
            if (deleted) removed++;
        }
        return removed;
    };
    const existing = await scanPanelMessages(channel, botUserId, markers);
    if (existing?.length) {
        const [keeper, ...duplicates] = existing;
        // ใบเก่าไม่ใช่ V2 ตัวแก้จะส่งใบใหม่แทนและคืนข้อความใบใหม่มา
        // ต้องจำเลขใบใหม่ ไม่ใช่เลขใบเก่าที่ถูกลบไปแล้ว
        const editedMessage = await keeper.edit(editPayload).catch(() => null);
        if (editedMessage) {
            const current = editedMessage.id ? editedMessage : keeper;
            const replaced = String(current.id) !== String(keeper.id);
            const removedDuplicates = await deleteOwnPanels(duplicates);
            rememberPanel(current.id);
            const pinned = pin ? await pinPanelMessage(current) : Boolean(current.pinned);
            return { posted: replaced, updated: true, ...(replaced ? { replaced: true } : {}), removedDuplicates, messageId: current.id, scanKnown: true, found: true, pinned, error: '' };
        }
        // แก้ใบเดิมไม่ได้ (แผงเก่าเป็นคอมโพเนนต์คนละแบบ หรือสิทธิ์ห้องเปลี่ยน)
        // เดิมหยุดเงียบ ๆ แผงซ้ำเลยค้างอยู่ครบ ตอนนี้ส่งใบใหม่ให้สำเร็จก่อน
        // แล้วค่อยลบใบเก่าของบอทเองทุกใบ ส่งใบใหม่ไม่ได้ก็ไม่ลบของเดิมทิ้ง
        let sent = null;
        let sendError = null;
        try {
            sent = await channel.send(payload);
        } catch (err) {
            sendError = err;
        }
        if (!sent) {
            return { posted: false, updated: false, removedDuplicates: 0, messageId: keeper.id, scanKnown: true, found: true, pinned: Boolean(keeper.pinned), error: errorTh(sendError) };
        }
        const removedDuplicates = await deleteOwnPanels(existing);
        rememberPanel(sent.id || '');
        const pinned = pin ? await pinPanelMessage(sent) : false;
        return { posted: true, updated: false, replaced: true, removedDuplicates, messageId: sent.id || '', scanKnown: true, found: true, pinned, error: '' };
    }
    // สแกนประวัติไม่ได้ (ไม่มีสิทธิ์อ่าน) แต่เคยจำแผงใบเดิมไว้ ลองแก้ใบนั้นก่อน
    // จะได้ไม่โพสต์ใบใหม่ซ้ำเพียงเพราะอ่านประวัติห้องไม่ได้รอบนี้
    if (existing === null && guildId) {
        const registry = loadBotLocalSettings(guildId).panelRegistry || {};
        // ทะเบียนรุ่นเก่าอาจเก็บกุญแจตามปุ่มตัวแรกของแผงตั๋วไว้คนละชื่อ
        const legacyKeys = (Array.isArray(markers) ? markers : [markers])
            .map(marker => `${channel.id}:${marker}`);
        const knownId = registry[registryKey]
            || legacyKeys.map(k => registry[k]).find(Boolean);
        if (knownId && channel.messages?.fetch) {
            const known = await channel.messages.fetch(knownId).catch(() => null);
            if (known && panelMessageMatches(known, botUserId, markers)) {
                const editedMessage = await known.edit(editPayload).catch(() => null);
                if (editedMessage) {
                    const current = editedMessage.id ? editedMessage : known;
                    const replaced = String(current.id) !== String(known.id);
                    rememberPanel(current.id);
                    const pinned = pin ? await pinPanelMessage(current) : Boolean(current.pinned);
                    return { posted: replaced, updated: true, ...(replaced ? { replaced: true } : {}), removedDuplicates: 0, messageId: current.id, scanKnown: false, found: true, pinned, error: '' };
                }
            }
        }
    }
    // โหมดรีเฟรชอย่างเดียว: ไม่มีแผงเดิมก็ไม่สร้างแผงใหม่ซ้ำให้รกห้อง
    // scanKnown=false คืออ่านประวัติไม่ได้ ห้ามสรุปว่าแผงหายไปแล้ว
    if (!createIfMissing) return { posted: false, updated: false, removedDuplicates: 0, messageId: '', scanKnown: existing !== null, found: false, pinned: false, error: '' };
    let sent = null;
    try {
        sent = await channel.send(payload);
    } catch (err) {
        // ไม่โยนขึ้นไปพังทั้งงานตั้งค่า คืนเหตุผลภาษาคนให้ผู้เรียกบอกแอดมิน
        // และทำขั้นอื่นต่อได้ แผงอื่นจะไม่พลอยไม่ได้วางไปด้วย
        return { posted: false, updated: false, removedDuplicates: 0, messageId: '', scanKnown: existing !== null, found: false, pinned: false, error: errorTh(err) };
    }
    rememberPanel(sent?.id || '');
    const pinned = pin ? await pinPanelMessage(sent) : false;
    return { posted: true, updated: false, removedDuplicates: 0, messageId: sent?.id || '', scanKnown: existing !== null, found: false, pinned, error: '' };
}

// อ่านประวัติห้องหลายหน้า ใช้เก็บกวาดการ์ดต้อนรับใบเก่าที่อยู่ลึกกว่า
// ข้อความล่าสุดห้าสิบใบ อ่านไม่ได้คืน null ไม่เดาว่าห้องว่าง
async function fetchRecentChannelMessages(channel, maxPages = 5) {
    if (!channel?.messages?.fetch) return null;
    const found = [];
    const seen = new Set();
    let before;
    let readAny = false;
    for (let page = 0; page < maxPages; page++) {
        const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
        if (!batch) break;
        readAny = true;
        for (const message of batch.values()) {
            if (seen.has(message.id)) continue;
            seen.add(message.id);
            found.push(message);
        }
        const oldest = [...batch.values()].at(-1);
        if (!oldest || batch.size < 100) break;
        before = oldest.id;
    }
    return readAny ? found : null;
}

// เก็บกวาดการ์ดต้อนรับซ้ำของบอทเองในห้องต้อนรับ สมาชิกแต่ละคนเหลือ
// ใบล่าสุดใบเดียว ใบเก่ารูปเทา/รูปพังถูกลบไม่จำกัดอายุ ข้อความของคน
// และข้อความอื่นของบอทไม่แตะ ใส่ userId คือเก็บเฉพาะของสมาชิกคนนั้น
async function sweepWelcomeCardDuplicates(channel, botUserId, userId = '') {
    await panelDedupeReady;
    if (!channel?.isTextBased?.() || !panelDedupeApi?.planWelcomeCardSweep) return 0;
    const messages = await fetchRecentChannelMessages(channel, 5);
    if (!messages) return 0;
    const plan = panelDedupeApi.planWelcomeCardSweep(messages, { botUserId, userId });
    const byId = new Map(messages.map(m => [String(m.id), m]));
    let removed = 0;
    for (const duplicateId of plan.deleteIds) {
        const duplicate = byId.get(duplicateId);
        if (duplicate && await duplicate.delete().then(() => true).catch(() => false)) removed++;
    }
    return removed;
}

// ลบแผงประจำของบอทเองออกจากห้องซ้ำที่ต้องเก็บห้องไว้ (มีข้อความสมาชิกอยู่
// หรืออ่านประวัติไม่ครบ) ห้องกับข้อความของคนอยู่ครบ แผงชนิดเดียวกันเหลือ
// ที่ห้องหลักที่เดียว สมาชิกจะไม่กดแผงในห้องซ้ำแล้วงง
async function removeBotPanelMessages(channel, botUserId, markers) {
    if (!channel?.isTextBased?.() || !markers?.length) return 0;
    await panelDedupeReady;
    const key = panelDedupeApi
        ? panelDedupeApi.panelKey(channel.id, markers)
        : `${channel.id}:${markers[0]}`;
    return withPanelLock(key, async () => {
        const existing = await scanPanelMessages(channel, botUserId, markers);
        if (!existing?.length) return 0;
        let removed = 0;
        for (const message of existing) {
            const deleted = await message.delete().then(() => true).catch(() => false);
            if (deleted) removed++;
        }
        return removed;
    });
}

// ห้องสมาชิก/ทีมงานปิด @everyone ไว้ ถ้าไม่ให้สิทธิ์บอทตัวเองแยกไว้ด้วย
// บอทจะเห็นห้องที่ตัวเองสร้างไม่ได้ อ่านประวัติไม่ได้ วางแผงไม่ได้ และ
// เก็บกวาดห้องซ้ำไม่ได้ ทั้งที่สิทธิ์รวมของบอทมีจัดการห้องอยู่แล้ว
// (สิทธิ์รวมไม่ข้ามการปิดเห็นห้องรายห้อง มีแต่ผู้ดูแลสูงสุดที่ข้ามได้
// ซึ่งบอทไม่ได้ขอสิทธิ์นั้นไว้)
function botRoomOverwrite(botUserId) {
    if (!botUserId) return null;
    return {
        id: botUserId,
        allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.EmbedLinks,
            PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.ManageMessages
        ]
    };
}

// ซ่อมสิทธิ์บอทในห้องระบบเดิมที่สร้างไว้ก่อนมีสิทธิ์แยกนี้ ใช้เฉพาะห้อง
// ที่พิสูจน์ได้ว่าเป็นห้องระบบหรือห้องหลักที่ตัวติดตั้งรับมาใช้ต่อ
// ซ่อมไม่ได้ต้องคืนเหตุผลภาษาคนพร้อมชื่อห้องและทางแก้ เดิมคืนแค่
// จริง/เท็จแล้วผู้เรียกทิ้งผลไป ขั้นตั้งค่าเลยค้างเป็นตัวเลขรวม
// โดยไม่มีใครรู้ว่าติดสิทธิ์ห้องไหน กดตั้งค่าซ้ำกี่รอบก็ไม่จบ
const setupRepairErrors = new Map();
function recordSetupRepairError(room, errorTh) {
    const guildId = String(room?.guildId || room?.guild?.id || '');
    if (!guildId || !room?.id) return;
    const key = `${guildId}:${room.id}`;
    if (errorTh) setupRepairErrors.set(key, { labelTh: `สิทธิ์ห้อง ${room.name || ''}`.trim(), error: errorTh });
    else setupRepairErrors.delete(key);
}
// รายงานห้องซ้ำจากตัวติดตั้ง: ห้องหลักที่เก็บไว้ ห้องที่ลบไป และ
// ห้องที่ยังเก็บไว้พร้อมเหตุผล เก็บไว้ให้ข้อความสรุปผลตั้งค่าบอกเจ้าของ
const setupDuplicateReports = new Map();
function recordSetupDuplicateReport(guildId, key, report) {
    if (!guildId || !key) return;
    setupDuplicateReports.set(`${guildId}:${key}`, report);
}
function takeSetupDuplicateReports(guildId) {
    const kept = [];
    const removed = [];
    for (const [mapKey, report] of setupDuplicateReports) {
        if (!mapKey.startsWith(`${guildId}:`)) continue;
        setupDuplicateReports.delete(mapKey);
        kept.push(...(report.kept || []));
        removed.push(...(report.removed || []));
    }
    return { kept, removed };
}

// ยศทุกใบที่บอทถืออยู่ รวมยศประจำตัวบอทที่ระบบสร้างให้ เผื่อแคช
// สมาชิกยังไม่มีตัวบอท สิทธิ์ที่ยศเหล่านี้ได้รับอนุญาตในห้องใช้ได้จริง
function botRoleIdsForRoom(room, botUserId) {
    const guildId = String(room?.guildId || room?.guild?.id || '');
    const ids = new Set();
    const me = room?.guild?.members?.me || null;
    for (const roleId of me?.roles?.cache?.keys?.() || []) ids.add(String(roleId));
    for (const role of room?.guild?.roles?.cache?.values?.() || []) {
        if (role?.managed && String(role.tags?.botId || '') === String(botUserId)) {
            ids.add(String(role.id));
        }
    }
    ids.delete(guildId);
    return ids;
}

// สิทธิ์รายห้องที่ตัวบอทหรือยศบอทได้รับอนุญาต รวมกันครบตามที่ต้องใช้
// ไหม การปิดสิทธิ์แยกของตัวบอทชนะทุกอย่าง ส่วนการอนุญาตของยศบอท
// ชนะการปิดของ @everyone ตามกฎ Discord เดิมดูเฉพาะรายการของตัวบอท
// ห้องที่ยศบอทอนุญาตครบเลยถูกสรุปว่าใช้ไม่ได้และต้องซ่อมทุกครั้ง
function roomOverwritesAllowBot(room, botUserId, flags) {
    const cache = room?.permissionOverwrites?.cache;
    if (!cache?.get) return false;
    const botEntry = cache.get(botUserId);
    if (flags.some(flag => botEntry?.deny?.has(flag))) return false;
    return flags.every(flag => botEntry?.allow?.has(flag)
        || [...botRoleIdsForRoom(room, botUserId)]
            .some(roleId => cache.get(roleId)?.allow?.has(flag)));
}

// บอทเห็นห้องนี้จริงไหม จากสิทธิ์ที่ใช้ได้จริงในห้องนั้น
// ไม่รู้ให้คืน null จะได้ไม่ตัดสินห้องซ้ำจากข้อมูลที่ไม่มี
function botCanSeeRoom(room, botUserId) {
    if (!room || !botUserId) return null;
    try {
        const effective = typeof room.permissionsFor === 'function'
            ? room.permissionsFor(room.guild?.members?.me || botUserId) : null;
        if (effective?.has) {
            return Boolean(effective.has(PermissionFlagsBits.ViewChannel)
                && effective.has(PermissionFlagsBits.ReadMessageHistory));
        }
    } catch {
        return null;
    }
    const cache = room.permissionOverwrites?.cache;
    if (!cache) return null;
    const botEntry = cache.get(botUserId);
    if (botEntry?.deny?.has(PermissionFlagsBits.ViewChannel)
        || botEntry?.deny?.has(PermissionFlagsBits.ReadMessageHistory)) return false;
    if (roomOverwritesAllowBot(room, botUserId, [PermissionFlagsBits.ViewChannel])) {
        return true;
    }
    const guildId = String(room.guildId || room.guild?.id || '');
    const everyone = guildId ? cache.get(guildId) : null;
    if (everyone?.deny?.has(PermissionFlagsBits.ViewChannel)) return false;
    return true;
}

// ห้องนี้คือห้องระบบชนิดไหน รวมชื่อไทย ชื่อแต่ง และชื่ออังกฤษรุ่นเก่า
// เดิมหลายจุดถามตัวจำชื่อไทยอย่างเดียว ห้อง contact-team / staff /
// system-alerts เลยไม่ถูกสแกนหลักฐาน ไม่เข้าแผนเก็บกวาด และตอนตรวจ
// ซ้ำก่อนลบก็พิสูจน์ไม่ได้ ทั้งที่แผนชั้นแรกตัดสินให้ลบได้แล้ว
function systemRoomKeyForChannel(channel) {
    if (!channel || /^ticket-/i.test(String(channel.name || ''))) return '';
    const marker = String(channel.topic || '').match(/meovv:auto:([a-z][a-z0-9_-]*)/i);
    if (marker) return marker[1].toLowerCase();
    return (onboardingApi?.setupRoomKeyFromChannel
        ? onboardingApi.setupRoomKeyFromChannel(channel) : '')
        || (autoSetupApi?.setupRoomKeyFromDecoratedName
            ? autoSetupApi.setupRoomKeyFromDecoratedName(channel.name || '') : '');
}

function takeSetupRepairErrors(guildId) {
    const out = [];
    const seen = new Set();
    for (const [key, value] of setupRepairErrors) {
        if (!key.startsWith(`${guildId}:`)) continue;
        setupRepairErrors.delete(key);
        const dedupe = `${value.labelTh}|${value.error}`;
        if (!seen.has(dedupe)) {
            seen.add(dedupe);
            out.push(value);
        }
    }
    return out;
}

// สิทธิ์รวมของบอทในเซิร์ฟนี้เป็นรายชื่อ ใช้ตัดสินว่าขาดตัวไหนจริง
// และขอสิทธิ์รายห้องได้เฉพาะตัวที่บอทมี Discord ปฏิเสธทั้งก้อน
// ถ้าขอสิทธิ์ที่บอทไม่มีปนไปด้วยตัวเดียว
const SETUP_PERMISSION_FLAGS = [
    ['ManageChannels', PermissionFlagsBits.ManageChannels, 'จัดการห้อง (Manage Channels)'],
    ['ManageRoles', PermissionFlagsBits.ManageRoles, 'จัดการยศ (Manage Roles)'],
    ['ViewChannel', PermissionFlagsBits.ViewChannel, 'เห็นห้อง (View Channel)'],
    ['SendMessages', PermissionFlagsBits.SendMessages, 'ส่งข้อความ (Send Messages)'],
    ['ReadMessageHistory', PermissionFlagsBits.ReadMessageHistory, 'อ่านประวัติแชท (Read Message History)'],
    ['EmbedLinks', PermissionFlagsBits.EmbedLinks, 'ฝังการ์ด (Embed Links)'],
    ['AttachFiles', PermissionFlagsBits.AttachFiles, 'แนบไฟล์ (Attach Files)'],
    ['ManageMessages', PermissionFlagsBits.ManageMessages, 'จัดการข้อความ (Manage Messages)'],
    ['ModerateMembers', PermissionFlagsBits.ModerateMembers, 'ดูแลสมาชิก (Moderate Members)'],
    ['ManageGuildExpressions', PermissionFlagsBits.ManageGuildExpressions, 'จัดการอิโมจิ (Manage Expressions)'],
    ['CreateGuildExpressions', PermissionFlagsBits.CreateGuildExpressions, 'สร้างการแสดงความรู้สึก (Create Expressions)'],
    ['Administrator', PermissionFlagsBits.Administrator, 'ผู้ดูแลสูงสุด (Administrator)']
];
function botGuildPermissionState(guild, meOverride = null) {
    const me = meOverride || guild?.members?.me || null;
    const has = {};
    for (const [name, flag] of SETUP_PERMISSION_FLAGS) {
        has[name] = Boolean(me?.permissions?.has?.(flag));
    }
    return { me, has, known: Boolean(me?.permissions) };
}
// อ่านตัวบอทและยศสดจาก Discord ก่อนตัดสินสิทธิ์ เจ้าของเพิ่งเติมสิทธิ์
// ผ่านลิงก์เชิญหรือแก้ยศบอทแล้วกดตั้งค่าทันที ค่าในแคชเก่าอาจยังบอกว่า
// ขาดจัดการห้องและจัดการยศทั้งที่ครบแล้ว เดิมหลายทางอ่านแคชตรง ๆ
// ข้อความเตือนเดิมเลยค้างทุกครั้งที่กด
// อิโมจิเคลื่อนไหวประจำเซิร์ฟเวอร์จากไฟล์ต้นฉบับ Google Noto
// ปุ่ม Discord ใช้อิโมจิยูนิโคดแล้วนิ่งเสมอ ต้องอัปโหลดเข้าเซิร์ฟเวอร์
// เป็นอิโมจิเคลื่อนไหวก่อนปุ่มถึงขยับได้ ไม่สร้างหรือแก้ไฟล์เอง
// อัปโหลดไม่ได้ (ไม่มีสิทธิ์จัดการอิโมจิหรือช่องอิโมจิเต็ม) คืนค่าว่าง
// ผู้เรียกตกไปอิโมจิธรรมดากับรูปย่อเคลื่อนไหวเดิม แผงยังใช้ได้ตามเดิม
const ANIMATED_EMOJI_FILES = {
    // ไฟล์ GIF ต้นฉบับของตั๋วใหญ่เกินเพดานอิโมจิ Discord 256 KiB
    // ใช้ไฟล์ WebP เคลื่อนไหวต้นฉบับจาก Google ชุดเดียวกันแทน
    // ขนาดเล็กกว่าเพดานและยังขยับ ไม่สร้างหรือแก้รูปเอง
    ticket: { name: 'meovv_ticket', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f39f/512.webp' },
    sparkles: { name: 'meovv_sparkles', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.gif' }
};
// เพดานไฟล์อิโมจิของ Discord 256 KiB ทะเบียนร้านค้าคัดไฟล์เล็กสุดไว้แล้ว
// ตัวไหนเกินเพดานจะไม่พยายามอัปโหลดเลย กัน Discord ปฏิเสธกลางชุด
const SHOP_EMOJI_MAX_BYTES = 262144;
// ตัวหลักที่ปุ่มแผงหลักใช้จริง ช่องอิโมจิเหลือน้อยต้องได้ตัวพวกนี้ก่อน
// ตัวรองหยุดไว้ก่อนเมื่อช่องหมด ไม่แย่งช่องของตัวหลัก
const SHOP_EMOJI_PRIORITY = ['ticket', 'sparkles', 'money', 'package', 'check', 'free'];

function normalizeShopEmojiEntry(entry) {
    const id = String(entry?.id || '').trim().toLowerCase();
    const url = String(entry?.uploadUrl || entry?.url || '').trim();
    if (!/^[a-z0-9_]{1,32}$/.test(id) || !/^https:\/\//i.test(url)) return null;
    const uploadBytes = Number(entry?.uploadBytes) || 0;
    if (uploadBytes > SHOP_EMOJI_MAX_BYTES) return null;
    const guildName = String(entry?.guildName || entry?.name || '').trim().toLowerCase();
    return {
        id,
        name: /^[a-z0-9_]{2,32}$/.test(guildName) ? guildName : `meovv_${id}`,
        url,
        uploadBytes,
        label: String(entry?.label || id)
    };
}

// ทะเบียนหลักคือ SHOP_ANIMATED_EMOJI ใน lib/animatedEmoji.js
// โหลดทะเบียนไม่สำเร็จหรือทะเบียนว่าง ใช้รายการเดิม ticket/sparkles
// แทน แผงหลักยังได้ปุ่มขยับสองตัวสำคัญ ไม่พังทั้งงานเพราะทะเบียนหาย
function shopEmojiRegistry() {
    const list = animatedEmojiApi?.SHOP_ANIMATED_EMOJI;
    if (Array.isArray(list) && list.length) {
        const seen = new Set();
        const entries = [];
        for (const raw of list) {
            const entry = normalizeShopEmojiEntry(raw);
            if (!entry || seen.has(entry.id)) continue;
            seen.add(entry.id);
            entries.push(entry);
        }
        if (entries.length) return { entries, loaded: true };
    }
    return {
        entries: Object.entries(ANIMATED_EMOJI_FILES)
            .map(([id, def]) => ({ id, name: def.name, url: def.url, uploadBytes: 0 })),
        loaded: false
    };
}

function findGuildAnimatedEmojiByName(guild, name) {
    if (!guild?.emojis?.cache || !name) return null;
    return [...guild.emojis.cache.values()]
        .find(e => e?.animated
            && String(e.name || '').toLowerCase() === String(name).toLowerCase()) || null;
}

// ตัวนิ่งชื่อเดียวกับทะเบียนร้านค้า เกิดจากรอบอัปโหลดเก่าที่ไฟล์ถูก
// เก็บเป็นภาพนิ่ง ชื่อตรงแต่ปุ่มไม่ขยับ ต้องแทนด้วยตัวเคลื่อนไหว
function findGuildStaticShopEmojiByName(guild, name) {
    if (!guild?.emojis?.cache || !name) return [];
    return [...guild.emojis.cache.values()]
        .filter(e => e && !e.animated
            && String(e.name || '').toLowerCase() === String(name).toLowerCase());
}

// เก็บตัวนิ่งชื่อเดิมออกหลังพิสูจน์แล้วว่ามีตัวเคลื่อนไหวชื่อเดียวกัน
// ใช้แทนได้จริง แตะเฉพาะชื่อทะเบียน meovv_* ของร้านเราเอง ไม่แตะ
// อิโมจิของคนอื่น ลบไม่ได้ก็นับไว้บอกเจ้าของ ไม่ทำให้งานตั้งค่าพัง
async function repairStaticShopEmojiDuplicates(guild, entries) {
    const out = { repairedStatic: 0, repairFailedStatic: 0 };
    if (!guild?.emojis?.cache || !Array.isArray(entries)) return out;
    for (const entry of entries) {
        if (!findGuildAnimatedEmojiByName(guild, entry.name)) continue;
        for (const stale of findGuildStaticShopEmojiByName(guild, entry.name)) {
            if (typeof stale.delete !== 'function') {
                out.repairFailedStatic++;
                continue;
            }
            const deleted = await stale.delete(
                'meovv แทนอิโมจินิ่งชื่อเดิมด้วยตัวเคลื่อนไหว Google Noto')
                .then(() => true).catch(() => false);
            if (deleted) out.repairedStatic++;
            else out.repairFailedStatic++;
        }
    }
    return out;
}

// อัปโหลดอิโมจิเคลื่อนไหวหนึ่งตัว คืนสถานะละเอียดให้ตัวอัปโหลดทั้งชุด
// นับผลแยกได้: มีอยู่แล้ว / อัปโหลดใหม่ / ไม่มีสิทธิ์ / ช่องเต็ม / พัง
// opts ใช้ตอนอัปโหลดทั้งชุด: ดึงรายการอิโมจิและตรวจสิทธิ์ครั้งเดียวพอ
// ไม่ต้องถาม Discord ซ้ำทุกตัวจนชนเพดานการเรียก
async function ensureGuildAnimatedEmojiDetailed(guild, kind = 'ticket', opts = {}) {
    if (!guild?.emojis) return { emoji: null, status: 'failed' };
    await animatedEmojiReady;
    const def = shopEmojiRegistry().entries.find(entry => entry.id === kind);
    if (!def) return { emoji: null, status: 'failed' };
    let existing = findGuildAnimatedEmojiByName(guild, def.name);
    if (existing) return { emoji: existing, status: 'existing' };
    if (!opts.skipFetch && guild.emojis.fetch) {
        await guild.emojis.fetch().catch(() => null);
        existing = findGuildAnimatedEmojiByName(guild, def.name);
        if (existing) return { emoji: existing, status: 'existing' };
    }
    let canCreate = opts.canCreate;
    if (canCreate === undefined) {
        const state = await refreshBotPermissionState(guild).catch(() => null);
        // อัปโหลดอิโมจิใหม่ต้องมีสิทธิ์สร้างการแสดงความรู้สึก
        // มีแค่จัดการอิโมจิ ช่องอิโมจิว่างก็อัปโหลดไม่ได้ตามที่กดจริงเจอ
        canCreate = Boolean(state?.me?.permissions?.has?.(
            PermissionFlagsBits.CreateGuildExpressions));
    }
    if (!canCreate || typeof guild.emojis.create !== 'function') {
        return { emoji: null, status: 'no_permission' };
    }
    const fail = (status, reasonTh) => {
        // เดิมพลาดเงียบทุกตัว เจ้าของเห็นแค่อัปโหลดเพิ่ม 0 ตัว
        // ไม่รู้ว่าติดสิทธิ์ ช่องเต็ม หรือโหลดไฟล์ไม่ได้ ตอนนี้จดไว้ทุกตัว
        console.warn(`[shop-emoji] ${def.name} ${status}: ${reasonTh}`);
        return { emoji: null, status, reasonTh: `${def.label || def.id}: ${reasonTh}` };
    };
    try {
        // ลอง GIF ก่อน WebP เสมอ GIF เป็นรูปแบบเคลื่อนไหวที่ Discord
        // รับชัวร์ ตัวที่ GIF เกินเพดานค่อยใช้ WebP ต้นฉบับตัวเดียวกัน
        const candidates = animatedEmojiApi?.animatedEmojiUploadCandidates
            ? animatedEmojiApi.animatedEmojiUploadCandidates(def.id)
            : [{ format: def.url.endsWith('.webp') ? 'webp' : 'gif', url: def.url }];
        // ลองทีละรูปแบบไฟล์จนกว่าจะได้ตัวเคลื่อนไหวจริง รูปแบบแรก
        // ถูก Discord เก็บเป็นภาพนิ่งก็ลบเฉพาะตัวที่เพิ่งสร้างแล้วลอง
        // รูปแบบถัดไป ไม่จบตัวนั้นทันทีแบบเดิม
        let lastStaticError = '';
        for (const candidate of candidates) {
            let attachment = '';
            let lastFetchError = '';
            for (let attempt = 0; attempt < 2 && !attachment; attempt++) {
                try {
                    const res = await fetch(candidate.url, { signal: AbortSignal.timeout(15000) });
                    if (!res.ok) {
                        lastFetchError = `Google ตอบ ${res.status}`;
                        continue;
                    }
                    const got = Buffer.from(await res.arrayBuffer());
                    if (!got.length || got.length > SHOP_EMOJI_MAX_BYTES) {
                        lastFetchError = `ไฟล์ ${candidate.format} ขนาด ${got.length} ไบต์ เกินเพดาน Discord`;
                        break;
                    }
                    // ส่งเป็น data URI ชนิดไฟล์ตรงเนื้อจริง ห้ามส่ง Buffer ดิบ
                    // discord.js ติดป้าย image/jpg ให้ Buffer ทุกก้อน
                    // Discord เลยเก็บเป็นภาพนิ่ง ปุ่มไม่ขยับมาตลอด
                    attachment = animatedEmojiApi?.animatedEmojiDataUri
                        ? animatedEmojiApi.animatedEmojiDataUri(got)
                        : `data:image/${candidate.format};base64,${got.toString('base64')}`;
                    if (!attachment) {
                        lastFetchError = `ไฟล์ ${candidate.format} จาก Google ไม่เคลื่อนไหว`;
                        break;
                    }
                } catch (err) {
                    lastFetchError = String(err?.message || err || 'โหลดไฟล์ไม่ได้').slice(0, 120);
                }
            }
            if (!attachment) {
                lastStaticError = `โหลดไฟล์ต้นฉบับจาก Google ไม่ได้ (${lastFetchError})`;
                continue;
            }
            let created = null;
            try {
                created = await guild.emojis.create({
                    attachment,
                    name: def.name,
                    reason: 'meovv อิโมจิเคลื่อนไหว Google Noto CC BY 4.0'
                });
            } catch (err) {
                // 30008 คือช่องอิโมจิเต็มตามที่ Discord ตอบจริง
                const full = Number(err?.code) === 30008
                    || /maximum number of emojis/i.test(String(err?.message || ''));
                if (full) return fail('full', 'ช่องอิโมจิเคลื่อนไหวของเซิร์ฟเวอร์เต็ม');
                const code = Number(err?.code) || 0;
                return fail('failed', code === 50013
                    ? 'Discord ปฏิเสธเพราะสิทธิ์ไม่พอ (50013) เจ้าของเปิดสิทธิ์สร้างการแสดงความรู้สึกให้ยศบอท'
                    : `Discord ปฏิเสธ${code ? ` รหัส ${code}` : ''} ${String(err?.message || '').slice(0, 100)}`.trim());
            }
            if (!created) {
                lastStaticError = 'Discord ไม่ได้สร้างอิโมจิให้';
                continue;
            }
            if (!created.animated) {
                // Discord รับไฟล์แต่เก็บเป็นภาพนิ่ง ลบเฉพาะตัวที่เพิ่ง
                // สร้างใบนี้แล้วลองรูปแบบไฟล์ถัดไป ไม่แตะตัวเดิมของใคร
                if (typeof created.delete === 'function') {
                    await created.delete('meovv อิโมจิที่อัปโหลดไม่เคลื่อนไหว').catch(() => null);
                }
                lastStaticError = `Discord เก็บไฟล์ ${candidate.format} เป็นภาพนิ่ง ลบตัวที่เพิ่งสร้างออกแล้ว`;
                continue;
            }
            return { emoji: created, status: 'uploaded' };
        }
        return fail('failed', lastStaticError || 'อัปโหลดอิโมจิเคลื่อนไหวไม่ได้');
    } catch (err) {
        return fail('failed', String(err?.message || err || 'อัปโหลดไม่ได้').slice(0, 120));
    }
}

async function ensureGuildAnimatedEmoji(guild, kind = 'ticket') {
    const result = await ensureGuildAnimatedEmojiDetailed(guild, kind)
        .catch(() => ({ emoji: null }));
    return result.emoji || null;
}

function shopEmojiSummaryTh(summary) {
    if (animatedEmojiApi?.shopEmojiSummaryTh) {
        return animatedEmojiApi.shopEmojiSummaryTh(summary);
    }
    const parts = [
        `อัปโหลดใหม่ ${summary.uploaded} ตัว`,
        `มีอยู่แล้ว ${summary.existing} ตัว`
    ];
    if (summary.skippedFull) {
        parts.push(`ข้าม ${summary.skippedFull} ตัวเพราะช่องอิโมจิเคลื่อนไหวเต็ม`);
    }
    if (summary.skippedNoPermission) {
        parts.push(`ข้าม ${summary.skippedNoPermission} ตัวเพราะบอทยังไม่มีสิทธิ์สร้างการแสดงความรู้สึก`);
    }
    if (summary.skippedFailed) {
        parts.push(`อัปโหลดไม่สำเร็จ ${summary.skippedFailed} ตัว`);
    }
    if (summary.repairedStatic) {
        parts.push(`แทนตัวนิ่งชื่อเดิม ${summary.repairedStatic} ตัว`);
    }
    if (summary.repairFailedStatic) {
        parts.push(`ลบตัวนิ่งชื่อเดิมไม่ได้ ${summary.repairFailedStatic} ตัว`);
    }
    let text = `อิโมจิร้านค้าเคลื่อนไหวจาก Google Noto (CC BY 4.0): ${parts.join(' ')}`;
    if (!summary.registryLoaded) {
        text += ' ทะเบียนอิโมจิร้านค้าโหลดไม่สำเร็จ รอบนี้เตรียมตัวหลัก ticket กับ sparkles ให้ก่อน';
    }
    if (summary.firstFailureTh) {
        text += ` ตัวแรกที่พลาด: ${summary.firstFailureTh}`;
    }
    if (summary.skippedNoPermission) {
        text += ' เจ้าของเติมสิทธิ์ให้ยศบอทแล้วกดตั้งค่าทั้งหมดอีกครั้ง ปุ่มยังใช้อิโมจิธรรมดาไปก่อน';
    } else if (summary.skippedFull) {
        text += ' เจ้าของลบอิโมจิเคลื่อนไหวที่ไม่ได้ใช้ในตั้งค่าเซิร์ฟเวอร์ > อิโมจิ แล้วกดตั้งค่าทั้งหมดอีกครั้ง ตัวที่ข้ามจะตามมาเอง';
    } else if (summary.skippedFailed) {
        text += ' กดตั้งค่าทั้งหมดอีกครั้งได้ ปุ่มตัวที่ยังไม่มีใช้อิโมจิธรรมดาไปก่อน';
    }
    return text;
}

// อัปโหลดชุดอิโมจิร้านค้าทั้งชุดเข้าเซิร์ฟเวอร์ตอนตั้งค่าทั้งหมดและตอน
// สร้างจากแบบร่าง ข้ามตัวที่มีอยู่แล้ว อัปโหลดเรียงทีละตัวกันชนเพดาน
// Discord ตัวหลักมาก่อนเสมอ ช่องเหลือไม่พอตัวรองหยุดไว้ก่อน
// อิโมจิพังตัวเดียวหรือทั้งชุดต้องไม่ทำให้งานตั้งค่าทั้งงานพังตาม
const shopEmojiSetLocks = new Map();
function ensureGuildShopEmojiSet(guild) {
    const empty = {
        total: 0, uploaded: 0, existing: 0, skippedFull: 0,
        skippedNoPermission: 0, skippedFailed: 0,
        repairedStatic: 0, repairFailedStatic: 0, repairBlockedNoManage: 0,
        fetchFailed: false,
        registryLoaded: false, textTh: ''
    };
    if (!guild?.emojis) return Promise.resolve(empty);
    const lockKey = String(guild.id || '');
    if (lockKey && shopEmojiSetLocks.has(lockKey)) {
        return shopEmojiSetLocks.get(lockKey);
    }
    const run = ensureGuildShopEmojiSetInner(guild).catch(() => ({
        ...empty,
        skippedFailed: 1,
        textTh: 'อิโมจิร้านค้าเคลื่อนไหว: อัปโหลดรอบนี้ไม่สำเร็จ กดตั้งค่าทั้งหมดอีกครั้งได้ ปุ่มยังใช้อิโมจิธรรมดาไปก่อน'
    }));
    if (lockKey) {
        shopEmojiSetLocks.set(lockKey, run);
        run.finally(() => {
            if (shopEmojiSetLocks.get(lockKey) === run) shopEmojiSetLocks.delete(lockKey);
        }).catch(() => null);
    }
    return run;
}

async function ensureGuildShopEmojiSetInner(guild) {
    await animatedEmojiReady;
    const registry = shopEmojiRegistry();
    // ตัวหลักตามลำดับที่ปุ่มแผงใช้จริงก่อน ตัวรองตามลำดับในทะเบียน
    const ordered = [
        ...SHOP_EMOJI_PRIORITY
            .map(id => registry.entries.find(entry => entry.id === id))
            .filter(Boolean),
        ...registry.entries.filter(entry => !SHOP_EMOJI_PRIORITY.includes(entry.id))
    ];
    const summary = {
        total: ordered.length, uploaded: 0, existing: 0, skippedFull: 0,
        skippedNoPermission: 0, skippedFailed: 0,
        repairedStatic: 0, repairFailedStatic: 0, repairBlockedNoManage: 0,
        fetchFailed: false,
        registryLoaded: registry.loaded, textTh: ''
    };
    if (guild.emojis.fetch) {
        // ดึงรายการสดพลาดต้องบอกในสรุป ไม่ใช้แคชเดิมเงียบ ๆ
        const fetched = await guild.emojis.fetch().catch(() => null);
        if (!fetched) summary.fetchFailed = true;
    }
    const missing = ordered.filter(entry => !findGuildAnimatedEmojiByName(guild, entry.name));
    summary.existing = ordered.length - missing.length;
    if (!missing.length) {
        // มีตัวเคลื่อนไหวครบแล้วก็ยังต้องเก็บตัวนิ่งชื่อเดิมที่ค้างอยู่
        // เดิมจบงานตรงนี้เลย สรุปบอกมีอยู่แล้ว 31 ตัว แต่ตัวนิ่งชื่อซ้ำ
        // ยังอยู่ในเซิร์ฟเวอร์และหยิบใช้ผิดตัวได้
        const repaired = await repairStaticShopEmojiDuplicates(guild, ordered);
        summary.repairedStatic = repaired.repairedStatic;
        summary.repairFailedStatic = repaired.repairFailedStatic;
        if (repaired.repairFailedStatic) {
            const permState = await refreshBotPermissionState(guild).catch(() => null);
            const canManage = Boolean(permState?.me?.permissions?.has?.(
                PermissionFlagsBits.ManageGuildExpressions));
            if (!canManage) summary.repairBlockedNoManage = repaired.repairFailedStatic;
        }
        summary.textTh = shopEmojiSummaryTh(summary);
        return summary;
    }
    const state = await refreshBotPermissionState(guild).catch(() => null);
    const canCreate = Boolean(state?.me?.permissions?.has?.(
        PermissionFlagsBits.CreateGuildExpressions));
    const canManage = Boolean(state?.me?.permissions?.has?.(
        PermissionFlagsBits.ManageGuildExpressions));
    if (!canCreate || typeof guild.emojis.create !== 'function') {
        summary.skippedNoPermission = missing.length;
        summary.textTh = shopEmojiSummaryTh(summary);
        return summary;
    }
    // ช่องอิโมจิเคลื่อนไหวที่เหลือจริง นับจากอิโมจิเคลื่อนไหวทุกตัวในเซิร์ฟ
    // เพดานตามระดับบูสต์ 50/100/150/250 ตัว แยกจากอิโมจิภาพนิ่ง
    const animatedLimit = [50, 100, 150, 250][Number(guild.premiumTier) || 0] || 50;
    const animatedCount = [...(guild.emojis.cache?.values() || [])]
        .filter(emoji => emoji?.animated).length;
    const slotsLeft = Math.max(0, animatedLimit - animatedCount);
    // แผนอัปโหลดจากทะเบียนกลาง ตัวหลักก่อน ช่องไม่พอข้ามตัวรองไว้
    const plan = animatedEmojiApi?.planShopEmojiUpload
        ? animatedEmojiApi.planShopEmojiUpload(
            registry.entries.map(entry => ({ id: entry.id, guildName: entry.name })),
            [...(guild.emojis.cache?.values() || [])]
                .filter(emoji => emoji?.animated).map(emoji => emoji.name),
            {
                canCreate: true, canManage, slotsLeft,
                staticNames: [...(guild.emojis.cache?.values() || [])]
                    .filter(emoji => emoji && !emoji.animated)
                    .map(emoji => emoji.name)
            })
        : null;
    const toUpload = plan
        ? plan.toUpload.map(item => missing.find(entry => entry.id === item.id)).filter(Boolean)
        : missing.slice(0, slotsLeft);
    summary.skippedFull = plan ? plan.skippedFull : missing.length - toUpload.length;
    for (const entry of toUpload) {
        // เรียงทีละตัว ไม่ยิงพร้อมกันทั้งชุดกันชนเพดาน Discord
        const result = await ensureGuildAnimatedEmojiDetailed(guild, entry.id, {
            skipFetch: true, canCreate: true
        }).catch(() => ({ emoji: null, status: 'failed' }));
        if (result.status === 'uploaded') {
            summary.uploaded++;
        } else if (result.status === 'existing') {
            summary.existing++;
        } else if (result.status === 'full') {
            summary.skippedFull++;
            if (!summary.firstFailureTh && result.reasonTh) summary.firstFailureTh = result.reasonTh;
            break;
        } else if (result.status === 'no_permission') {
            summary.skippedNoPermission++;
        } else {
            summary.skippedFailed++;
            if (!summary.firstFailureTh && result.reasonTh) summary.firstFailureTh = result.reasonTh;
        }
    }
    // ดึงรายการล่าสุดเข้าแคช แผงที่วางต่อจากนี้จะได้หยิบตัวที่เพิ่ง
    // อัปโหลดไปใช้บนปุ่มทันที ไม่ต้องรอแคชอัปเดตเอง
    if (summary.uploaded && guild.emojis.fetch) {
        await guild.emojis.fetch().catch(() => null);
    }
    // อัปโหลดตัวเคลื่อนไหวแทนชื่อเดิมสำเร็จแล้ว เก็บตัวนิ่งออกให้จบ
    const repaired = await repairStaticShopEmojiDuplicates(guild, ordered);
    summary.repairedStatic = repaired.repairedStatic;
    summary.repairFailedStatic = repaired.repairFailedStatic;
    if (!canManage && repaired.repairFailedStatic) {
        summary.repairBlockedNoManage = repaired.repairFailedStatic;
    }
    summary.textTh = shopEmojiSummaryTh(summary);
    return summary;
}

function guildAnimatedEmojiRef(guild, kind = 'ticket') {
    // ชื่อในเซิร์ฟเวอร์เป็น meovv_<id> เสมอตามทะเบียน ประกอบปุ่มได้เลย
    // แม้ทะเบียนยังโหลดไม่เสร็จ ไม่ต้องรอโหลดก่อนวาดแผง
    const def = shopEmojiRegistry().entries.find(entry => entry.id === kind);
    const found = findGuildAnimatedEmojiByName(guild, def?.name || `meovv_${kind}`);
    return found ? { id: found.id, name: found.name, animated: true } : null;
}
function animatedButtonEmoji(guild, kind, fallback) {
    return guildAnimatedEmojiRef(guild, kind) || fallback;
}
function ticketOpenButton(guild, label = 'เปิดตั๋ว', style = ButtonStyle.Primary) {
    const animated = guildAnimatedEmojiRef(guild, 'ticket');
    return new ButtonBuilder()
        .setCustomId('meovv_ticket_open:ติดต่อสอบถาม')
        .setLabel(label)
        .setEmoji(animated || '🎫')
        .setStyle(style);
}

async function refreshBotPermissionState(guild) {
    if (!guild?.members?.fetchMe) return botGuildPermissionState(guild);
    const [me] = await Promise.all([
        guild.members.fetchMe({ force: true }).catch(() => null),
        guild.roles?.fetch ? guild.roles.fetch().catch(() => null) : null
    ]);
    return botGuildPermissionState(guild, me || guild.members.me || null);
}
const permissionLabelsTh = names => names
    .map(name => SETUP_PERMISSION_FLAGS.find(([n]) => n === name)?.[2] || name)
    .join(' / ');

// ห้องนี้มีสิทธิ์แยกของบอทที่ตัวสร้างห้องใส่ไว้เองไหม ใช้เป็นหลักฐาน
// ห้องระบบชื่อแต่งที่ไม่มีแผง เช่น ห้องทีมงานจากแบบร่าง
function roomHasBotOverwrite(room, botUserId) {
    const entry = room?.permissionOverwrites?.cache?.get(botUserId);
    if (!entry?.allow?.has) return false;
    return entry.allow.has(PermissionFlagsBits.ViewChannel)
        && entry.allow.has(PermissionFlagsBits.SendMessages)
        && entry.allow.has(PermissionFlagsBits.ReadMessageHistory);
}


// สร้างห้องพร้อมสิทธิ์รายห้องแบบไม่ล้มทั้งห้อง: ตัดสิทธิ์ที่บอทไม่มี
// ออกก่อน (Discord ปฏิเสธทั้งก้อนถ้ามีตัวที่บอทไม่มีปน) ถ้ายังสร้าง
// ไม่ได้เพราะยศที่ใส่สิทธิ์ให้อยู่สูงกว่ายศบอท ลองใหม่เหลือเฉพาะ
// ปิด @everyone กับสิทธิ์บอท ห้องและแผงเดินต่อได้ แล้วบอกเจ้าของ
// ให้ลากยศบอทขึ้น ขั้นเดียวไม่ขวางทั้งงาน
async function createSetupChannel(guild, options) {
    const state = botGuildPermissionState(guild);
    const flagName = flag => SETUP_PERMISSION_FLAGS.find(([, f]) => f === flag)?.[0] || '';
    const canGrant = flag => {
        const name = flagName(flag);
        return !name || !state.known || state.has[name];
    };
    const filterOverwrites = list => (list || []).map(ow => ({
        ...ow,
        ...(ow.allow ? { allow: ow.allow.filter(canGrant) } : {}),
        ...(ow.deny ? { deny: ow.deny.filter(canGrant) } : {})
    })).filter(ow => (ow.allow?.length || ow.deny?.length));
    const overwrites = filterOverwrites(options.permissionOverwrites);
    try {
        return await guild.channels.create({ ...options, permissionOverwrites: overwrites });
    } catch (err) {
        const minimal = overwrites.filter(ow =>
            String(ow.id) === String(guild.id) || String(ow.id) === String(guild.client?.user?.id || ''));
        if (minimal.length === overwrites.length) throw err;
        const channel = await guild.channels.create({ ...options, permissionOverwrites: minimal });
        recordSetupRepairError(channel,
            `ห้อง ${channel.name} สร้างให้แล้ว แต่ใส่สิทธิ์เห็นห้องให้ยศสมาชิก/ทีมงานไม่ได้ ส่วนใหญ่เพราะยศเหล่านั้นอยู่สูงกว่ายศบอท เจ้าของเปิดตั้งค่าเซิร์ฟเวอร์ > ยศ ลากยศบอทขึ้นไปเหนือยศสมาชิก ลูกค้า และทีมงาน แล้วกดตั้งค่าทั้งหมดอีกครั้ง ใช้ห้องเดิม ไม่สร้างซ้ำ`);
        return channel;
    }
}

async function ensureBotCanUseRoom(room, botUserId) {
    const roomName = String(room?.name || 'ห้องระบบ');
    const needed = [
        ['ViewChannel', PermissionFlagsBits.ViewChannel],
        ['SendMessages', PermissionFlagsBits.SendMessages],
        ['ReadMessageHistory', PermissionFlagsBits.ReadMessageHistory],
        ['EmbedLinks', PermissionFlagsBits.EmbedLinks]
    ];
    let guildState = botGuildPermissionState(room?.guild);
    // แก้สิทธิ์รายห้อง Discord ใช้สิทธิ์จัดการยศ (Manage Roles)
    // ไม่ใช่จัดการห้องอย่างเดียว บอกเฉพาะตัวที่ขาดจริง เดิมบอกขาด
    // ทั้งคู่ทุกครั้ง เจ้าของเติมตัวเดียวแล้วข้อความเดิมยังค้างอยู่
    const blockedThFor = (extraMissing = []) => {
        const missing = [...new Set([
            ...(guildState.known && !guildState.has.ManageRoles ? ['ManageRoles'] : []),
            ...extraMissing
        ])];
        if (missing.length) {
            return `ห้อง ${roomName} บอทยังใช้สิทธิ์เห็นห้อง / ส่งข้อความ / อ่านประวัติแชท / ฝังการ์ดไม่ได้ และเติมสิทธิ์รายห้องให้ตัวเองไม่ได้เพราะบอทขาดสิทธิ์${permissionLabelsTh(missing)} เจ้าของกดปุ่มเติมสิทธิ์ให้บอทในข้อความสรุปตั้งค่า หรือเปิดสิทธิ์เหล่านี้ให้ยศบอท หรือเพิ่มสิทธิ์เห็นห้อง / ส่งข้อความ / อ่านประวัติแชท / ฝังการ์ดให้บอทในห้อง ${roomName} เอง แล้วกดตั้งค่าทั้งหมดอีกครั้ง ใช้ห้องเดิม ไม่สร้างซ้ำ`;
        }
        return `ห้อง ${roomName} สิทธิ์รวมของบอทครบ แต่ Discord ไม่ให้บอทแก้สิทธิ์รายห้องนี้ ส่วนใหญ่เพราะยศบอทอยู่ต่ำกว่ายศที่คุมห้องนี้อยู่ เจ้าของเปิดตั้งค่าเซิร์ฟเวอร์ > ยศ ลากยศบอทขึ้นไปเหนือยศสมาชิก ลูกค้า และทีมงาน หรือเพิ่มสิทธิ์เห็นห้อง / ส่งข้อความ / อ่านประวัติแชท / ฝังการ์ดให้บอทในห้อง ${roomName} เอง แล้วกดตั้งค่าทั้งหมดอีกครั้ง ใช้ห้องเดิม ไม่สร้างซ้ำ`;
    };
    if (!botUserId) {
        const blockedTh = blockedThFor();
        recordSetupRepairError(room, blockedTh);
        return { ok: false, errorTh: blockedTh };
    }
    // สิทธิ์ที่ใช้ได้จริงในห้องนี้ครบแล้ว ไม่ต้องเติมสิทธิ์รายห้องเพิ่ม
    // ห้องสาธารณะที่บอทเห็นและโพสต์ได้อยู่แล้วจะไม่ถูกแตะสิทธิ์เลย
    // เช็กว่าใช้ห้องได้ก่อนตัดสินว่าต้องซ่อม ห้องที่ใช้ได้อยู่แล้วไม่ต้อง
    // พึ่งตัวแก้สิทธิ์รายห้องเลย เดิมห้องแบบนั้นก็ถูกตอบว่าติดสิทธิ์
    const effectiveNow = () => {
        try {
            if (typeof room.permissionsFor !== 'function') return null;
            // ส่งตัวสมาชิกบอทตรง ๆ แคชสมาชิกอาจยังไม่มีบอท
            // ส่งแค่รหัสแล้วอ่านสิทธิ์ไม่ได้ เลยเคยสรุปผิดว่าใช้ห้องได้
            return room.permissionsFor(room.guild?.members?.me || botUserId);
        } catch {
            return null;
        }
    };
    let effective = effectiveNow();
    if (effective?.has && needed.every(([, flag]) => effective.has(flag))) {
        recordSetupRepairError(room, '');
        return { ok: true, errorTh: '' };
    }
    const current = room.permissionOverwrites?.cache?.get(botUserId);
    if (roomOverwritesAllowBot(room, botUserId, needed.map(([, flag]) => flag))) {
        recordSetupRepairError(room, '');
        return { ok: true, errorTh: '' };
    }
    // ไม่มีข้อมูลสิทธิ์ที่ใช้ได้จริงและห้องไม่ได้ปิด @everyone ไว้
    // ถือว่าใช้ได้ ไม่ไปเติมสิทธิ์ทับห้องสาธารณะของเจ้าของโดยไม่จำเป็น
    const guildId = String(room.guildId || room.guild?.id || '');
    const everyone = guildId ? room.permissionOverwrites?.cache?.get(guildId) : null;
    if (!effective && !current && !everyone?.deny?.has(PermissionFlagsBits.ViewChannel)) {
        recordSetupRepairError(room, '');
        return { ok: true, errorTh: '' };
    }
    if (!room?.permissionOverwrites?.edit) {
        const blockedTh = blockedThFor();
        recordSetupRepairError(room, blockedTh);
        return { ok: false, errorTh: blockedTh };
    }
    // ขอเฉพาะสิทธิ์ที่บอทมีจริงในเซิร์ฟนี้ ตัวที่บอทไม่มีปนไปตัวเดียว
    // Discord ปฏิเสธทั้งก้อน สิทธิ์หลักที่ขอได้เลยไม่ได้ไปด้วย
    const tryRepair = async state => {
        const grantable = needed.filter(([name]) => !state.known || state.has[name]);
        const droppedNow = needed.filter(([name]) => state.known && !state.has[name])
            .map(([name]) => name);
        let done = false;
        if (grantable.length) {
            const patch = Object.fromEntries(grantable.map(([name]) => [name, true]));
            done = await room.permissionOverwrites.edit(botUserId, patch,
                { reason: 'meovv บอทต้องเห็นและวางแผงในห้องระบบของตัวเอง' })
                .then(() => true).catch(() => false);
        }
        return { repaired: done, dropped: droppedNow };
    };
    let { repaired, dropped } = await tryRepair(guildState);
    if (!repaired || dropped.length) {
        // พลาดแล้วอ่านสิทธิ์สดอีกครั้งก่อนสรุปว่าขาด เจ้าของอาจเพิ่ง
        // เติมสิทธิ์ให้ยศบอท แคชเก่าบอกขาดทั้งที่ตอนนี้ครบแล้ว
        const fresh = await refreshBotPermissionState(room.guild).catch(() => null);
        if (fresh?.known) {
            guildState = fresh;
            ({ repaired, dropped } = await tryRepair(guildState));
        }
    }
    // แก้สิทธิ์รายห้องแล้วต้องเห็นผลจริงในห้องนั้นก่อนบอกว่าผ่าน
    // Discord ตอบแก้สำเร็จแต่สิทธิ์ที่ใช้ได้จริงยังขาด ให้บอกเจ้าของตรง ๆ
    const after = effectiveNow();
    const stillMissing = after?.has
        ? needed.filter(([, flag]) => !after.has(flag)).map(([name]) => name)
        : [];
    const ok = repaired && !dropped.length && !stillMissing.length;
    const blockedTh = ok ? '' : blockedThFor([...dropped, ...stillMissing]);
    recordSetupRepairError(room, blockedTh);
    return { ok, errorTh: blockedTh };
}

// ---------- แท็กดิบ <@ตัวเลข> ในข้อความห้องการ์ด ----------
// หัวข้อการ์ด/ข้อความฝัง Discord ไม่แสดงชื่อให้ เห็นเป็นตัวเลขยาว ๆ
// แปลงเป็น @ชื่อจริงก่อนส่ง ส่วนข้อความธรรมดาที่ตั้งใจเรียกคนเก็บแท็กไว้
// พร้อม allowedMentions ให้ Discord แสดงชื่อและแจ้งเตือนได้
async function fixMentionPayloadForGuild(guild, payload, seedNames = {}) {
    await storeV2Ready;
    const text = typeof payload === 'string'
        ? payload
        : JSON.stringify({
            content: payload?.content || '',
            embeds: (payload?.embeds || []).map(e => (e && typeof e.toJSON === 'function' ? e.toJSON() : e)),
            // แผงปุ่มแบบใหม่ข้อความอยู่ใน components ไม่สแกนตรงนี้แท็กดิบหลุด
            components: payload?.components || []
        });
    const ids = storeV2Api?.rawMentionUserIds
        ? storeV2Api.rawMentionUserIds(text)
        : [...new Set([...text.matchAll(/<@!?(\d{15,22})>/g)].map(m => m[1]))];
    if (!ids.length) return payload;
    const nameById = { ...seedNames };
    for (const id of ids.slice(0, 25)) {
        if (nameById[id]) continue;
        const member = guild?.members?.cache?.get(id)
            || await guild?.members?.fetch(id).catch(() => null);
        const user = member?.user || guild?.client?.users?.cache?.get(id)
            || await guild?.client?.users?.fetch(id).catch(() => null);
        const name = member?.displayName || user?.globalName || user?.username || '';
        if (name) nameById[id] = name;
    }
    if (typeof payload === 'string') {
        return storeV2Api?.replaceRawUserMentions
            ? storeV2Api.replaceRawUserMentions(payload, nameById)
            : payload.replace(/<@!?(\d{15,22})>/g, (whole, id) => `@${nameById[id] || 'สมาชิก'}`);
    }
    if (storeV2Api?.fixMentionPayload) return storeV2Api.fixMentionPayload(payload, nameById);
    return payload;
}

const mentionSafeChannels = new WeakSet();
function ensureChannelMentionSafe(channel) {
    if (!channel || typeof channel.send !== 'function' || mentionSafeChannels.has(channel)) return;
    mentionSafeChannels.add(channel);
    const originalSend = channel.send.bind(channel);
    channel.send = async payload => originalSend(
        await fixMentionPayloadForGuild(channel.guild, payload)
    );
}

// ครอบการตอบกลับซ้อนกันได้หลายชั้น แต่ละชั้นแปลงชุดข้อมูลก่อนส่งจริง
// ชั้นแยกเลขท้ายปุ่มซ้ำใช้กับทุกปุ่ม ชั้นแปลงแท็กใช้เฉพาะห้องการ์ด
function wrapInteractionReplies(interaction, transform) {
    if (!interaction) return;
    for (const method of ['reply', 'update', 'editReply', 'followUp']) {
        if (typeof interaction[method] !== 'function') continue;
        const original = interaction[method].bind(interaction);
        interaction[method] = async payload => {
            // ตัวแปลงพังต้องไม่ทำให้คำตอบหายจน Discord บอกโต้ตอบ
            // ล้มเหลว ส่งชุดข้อมูลเดิมต่อ ผลลัพธ์ถึงมือคนกดก่อน
            let next = payload;
            try {
                next = await transform(payload);
            } catch (err) {
                console.warn(`แปลงชุดข้อมูลตอบกลับไม่สำเร็จ ส่งแบบเดิมต่อ: ${err.message}`);
            }
            return original(next);
        };
    }
}

// หมวดหลักชุดเดียวใช้ร่วมกันทั้งตัวสร้างเซิร์ฟจากแบบร่างและปุ่มตั้งค่า
// ทั้งหมด ใช้หมวดเดิมที่บันทึกไว้หรือชื่อมาตรฐานก่อนเสมอ สร้างใหม่เฉพาะ
// เมื่อยังไม่มี คืน { category, created } ตัวสร้างแบบร่างจะได้จดเฉพาะ
// หมวดที่สร้างจริงลงประวัติย้อนกลับ ไม่จดหมวดเดิมของเจ้าของ
const unifiedSetupCategoryLocks = new Map();
function ensureUnifiedSetupCategory(guild, categoryDef, memberRole, staffRole, botUserId = '') {
    const lockKey = `${guild?.id || ''}:${categoryDef?.id || ''}`;
    const previous = unifiedSetupCategoryLocks.get(lockKey) || Promise.resolve();
    const run = previous.catch(() => null)
        .then(() => ensureUnifiedSetupCategoryInner(
            guild, categoryDef, memberRole, staffRole, botUserId));
    unifiedSetupCategoryLocks.set(lockKey, run);
    run.finally(() => {
        if (unifiedSetupCategoryLocks.get(lockKey) === run) {
            unifiedSetupCategoryLocks.delete(lockKey);
        }
    }).catch(() => null);
    return run;
}
async function ensureUnifiedSetupCategoryInner(guild, categoryDef, memberRole, staffRole, botUserId = '') {
    if (!guild || !categoryDef) return { category: null, created: false };
    const storedId = loadBotLocalSettings(guild.id).setupCategoryIds?.[categoryDef.id];
    let category = storedId ? guild.channels.cache.get(storedId) : null;
    if (!category || category.type !== ChannelType.GuildCategory) {
        category = guild.channels.cache.find(c =>
            c.type === ChannelType.GuildCategory && c.name === categoryDef.name) || null;
    }
    let created = false;
    if (!category) {
        const botOv = categoryDef.visibility === 'public'
            ? null : botRoomOverwrite(botUserId);
        const overwrites = categoryDef.visibility === 'staff'
            ? [{ id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
                ...(staffRole ? [{ id: staffRole.id, allow: [PermissionFlagsBits.ViewChannel] }] : []),
                ...(botOv ? [botOv] : [])]
            : categoryDef.visibility === 'member'
                ? [{ id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
                    ...(memberRole ? [{ id: memberRole.id, allow: [PermissionFlagsBits.ViewChannel] }] : []),
                    ...(staffRole ? [{ id: staffRole.id, allow: [PermissionFlagsBits.ViewChannel] }] : []),
                    ...(botOv ? [botOv] : [])]
                : [];
        category = await createSetupChannel(guild, {
            name: categoryDef.name,
            type: ChannelType.GuildCategory,
            permissionOverwrites: overwrites,
            reason: 'meovv หมวดหมู่ห้องชุดเดียว'
        }).catch(() => null);
        if (!category) return { category: null, created: false };
        created = true;
    }
    // หมวดเดิมปิด @everyone แต่ไม่มีสิทธิ์บอทแยกไว้ สร้างห้องใต้หมวด
    // หรือวางแผงจะพังสิทธิ์ทั้งที่สิทธิ์รวมของบอทครบ ซ่อมเฉพาะหมวดหลัก
    await ensureBotCanUseRoom(category, botUserId);
    saveBotLocalSettings(guild.id, {
        setupCategoryIds: {
            ...loadBotLocalSettings(guild.id).setupCategoryIds,
            [categoryDef.id]: category.id
        }
    });
    return { category, created };
}

async function autoBuildFromBlueprint(guild, bp, onProgress = () => {}) {
    // เตรียมอิโมจิเคลื่อนไหวประจำเซิร์ฟเวอร์ก่อนวางแผงทุกใบ ทางนี้เดิม
    // ไม่เคยเตรียมเลย แผงจากแบบร่างจึงได้ปุ่มนิ่งแม้เซิร์ฟเวอร์มีตัวขยับ
    // อัปโหลดชุดอิโมจิร้านค้าเคลื่อนไหวทั้งชุดก่อนวางแผงทุกใบ
    // อิโมจิพังไม่ทำให้งานสร้างแบบร่างพัง สรุปผลแนบไปกับผลลัพธ์
    const shopEmoji = await ensureGuildShopEmojiSet(guild).catch(() => null);
    const roleMap = new Map();
    const totalRoles = (bp.roles || []).length;
    const totalCats = (bp.cats || []).length;
    const totalSteps = totalRoles + totalCats + 1;
    let step = 0;

    let createdRoles = 0;
    let createdCats = 0;
    let createdChannels = 0;
    const createdItems = [];
    const panelErrors = [];

    for (const r of (bp.roles || [])) {
        step++;
        const perms = r.perm === 'admin'
            ? [PermissionFlagsBits.Administrator]
            : r.perm === 'staff'
                ? [PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ModerateMembers]
                : [];
        const colorNum = /^#[0-9a-fA-F]{6}$/.test(String(r.color || '')) ? parseInt(r.color.slice(1), 16) : 0xe12d84;
        const existing = guild.roles.cache.find(x => x.name === r.name);
        // บอทสร้างยศที่มีสิทธิ์เกินตัวเองไม่ได้ ยศผู้ดูแลในแบบร่างหรือ
        // ยศทีมงานตอนบอทขาดสิทธิ์ดูแลสมาชิก เดิมทั้งงานสร้างแบบร่างพัง
        // ตอนนี้สร้างยศด้วยเฉพาะสิทธิ์ที่บอทมี แล้วบอกเจ้าของตัวที่ขาด
        const guildState = botGuildPermissionState(guild);
        const flagName = flag => SETUP_PERMISSION_FLAGS.find(([, f]) => f === flag)?.[0] || '';
        const grantablePerms = perms.filter(flag => {
            const name = flagName(flag);
            return !name || !guildState.known || guildState.has[name];
        });
        const droppedPerms = perms.filter(flag => !grantablePerms.includes(flag));
        if (!existing && droppedPerms.length) {
            panelErrors.push(`ยศ ${r.name} สร้างให้แล้วแต่ใส่สิทธิ์${droppedPerms.map(flag => permissionLabelsTh([flagName(flag)].filter(Boolean)) || 'ผู้ดูแลสูงสุด (Administrator)').join(' / ')}ให้ไม่ได้ เพราะบอทไม่มีสิทธิ์นั้นเอง เจ้าของเปิดสิทธิ์ให้ยศนี้เองในตั้งค่าเซิร์ฟเวอร์ > ยศ ถ้าต้องการ`);
        }
        const created = existing || await guild.roles.create({
            name: r.name,
            color: colorNum,
            permissions: grantablePerms,
            hoist: r.perm !== 'member'
        });
        if (!existing) {
            createdRoles++;
            createdItems.push({ id: created.id, kind: 'role', name: created.name, parentId: null });
        }
        roleMap.set(r.name, created);
        onProgress(step, totalSteps, `ยศ: ${r.name} ${existing ? '(มีอยู่แล้ว)' : '(สร้างใหม่)'}`);
    }

    const guildSettingsForRoles = loadGuildSettings(guild.id);
    const memberRole = guild.roles.cache.get(guildSettingsForRoles.autoRoleId || '')
        || guild.roles.cache.find(x => x.name === 'สมาชิก' && !x.managed)
        || guild.roles.cache.find(x => x.name.toLowerCase().includes('member'))
        || [...roleMap.values()].find(Boolean);
    const staffRole = guild.roles.cache.get(guildSettingsForRoles.staffRoleId || '')
        || [...roleMap.values()].find(x => x.permissions.has(PermissionFlagsBits.ManageMessages));

    const botUserId = guild.client?.user?.id || guild.members?.me?.id || '';
    // แผงต้อนรับวางหลังสร้างห้องครบ จะได้รู้ห้องยืนยันตัวตนจริงและ
    // ใส่ปุ่มลิงก์ไปห้องนั้นได้ ไม่ว่าห้องต้อนรับมาก่อนห้องยืนยันหรือไม่
    const blueprintWelcomeRooms = [];
    let blueprintVerifyRoomId = loadBotLocalSettings(guild.id).setupRoomIds?.verify || '';
    await autoSetupReady;
    for (const cat of (bp.cats || [])) {
        step++;
        // หมวดแบบร่างที่ทำหน้าที่เดียวกับหมวดหลัก (WELCOME/SHOP/STAFF
        // หรือชื่อไทยใกล้กัน) รวมเข้าหมวดหลักชุดเดียวกับปุ่มตั้งค่า
        // ทั้งหมด ไม่สร้างหมวดซ้ำเชิงหน้าที่อีก หมวดชื่อเดิมสร้างเฉพาะ
        // เมื่อมีห้องแต่งเองที่ต้องใช้หมวดนั้นจริง และสร้างตอนใช้เท่านั้น
        // ห้องเดิมใช้ต่อครบทุกห้องจะไม่เหลือหมวดเปล่าเกิดใหม่
        const catPlan = autoSetupApi?.planBlueprintCategory
            ? autoSetupApi.planBlueprintCategory(cat)
            : { categoryId: '', needsBlueprintCategory: true };
        const unifiedParents = new Map();
        let blueprintParent = null;
        let blueprintParentResolved = false;
        const ensureBlueprintParent = async () => {
            if (blueprintParentResolved) return blueprintParent;
            blueprintParentResolved = true;
            blueprintParent = guild.channels.cache.find(c =>
                c.type === ChannelType.GuildCategory && c.name === cat.name) || null;
            if (!blueprintParent) {
                blueprintParent = await guild.channels.create({
                    name: cat.name, type: ChannelType.GuildCategory
                });
                createdCats++;
                createdItems.push({
                    id: blueprintParent.id, kind: 'category',
                    name: blueprintParent.name, parentId: null
                });
            }
            return blueprintParent;
        };
        const parentForChannel = async ch => {
            const targetId = autoSetupApi?.blueprintRoomCategoryId
                ? autoSetupApi.blueprintRoomCategoryId(ch, catPlan) : '';
            const def = targetId ? autoSetupApi?.SETUP_CATEGORIES?.[targetId] : null;
            if (def) {
                if (!unifiedParents.has(targetId)) {
                    const out = await ensureUnifiedSetupCategory(
                        guild, def, memberRole, staffRole, botUserId).catch(() => null);
                    if (out?.created && out.category) {
                        createdCats++;
                        createdItems.push({
                            id: out.category.id, kind: 'category',
                            name: out.category.name, parentId: null
                        });
                    }
                    unifiedParents.set(targetId, out?.category || null);
                }
                if (unifiedParents.get(targetId)) return unifiedParents.get(targetId);
            }
            return ensureBlueprintParent();
        };
        const catLabel = catPlan.categoryId
            ? autoSetupApi.SETUP_CATEGORIES[catPlan.categoryId].name : cat.name;
        onProgress(step, totalSteps, `หมวดหมู่: ${catLabel}`);
        for (const ch of (cat.chs || [])) {
            const ov = [];
            if (ch.access === 'member' && memberRole) {
                ov.push({ id: guild.id, deny: [PermissionFlagsBits.ViewChannel] }, { id: memberRole.id, allow: [PermissionFlagsBits.ViewChannel] });
            }
            if (ch.access === 'staff') {
                ov.push({ id: guild.id, deny: [PermissionFlagsBits.ViewChannel] });
                if (staffRole) ov.push({ id: staffRole.id, allow: [PermissionFlagsBits.ViewChannel] });
            }
            const botOv = ov.length ? botRoomOverwrite(botUserId) : null;
            if (botOv) ov.push(botOv);
            const wantType = ch.type === 'voice' ? ChannelType.GuildVoice : ChannelType.GuildText;
            // ห้องระบบทุกชนิดที่ตัวติดตั้งสร้างและบันทึกเลขห้องไว้แล้ว
            // ใช้ห้องเดิมนั้นต่อ ไม่สร้างห้องชื่อแต่งซ้อนอีกห้อง เดิมผูก
            // เฉพาะยืนยันตัวตน/ติดต่อทีมงาน/ต้อนรับ ห้องทีมงานจากแบบร่าง
            // เลยกลายเป็นห้องที่สองและไม่เคยถูกบันทึกเลขห้องไว้เก็บกวาด
            // แบบร่างที่เจ้าของแต่งเองอาจไม่มี tag ติดมา ใช้แกนชื่อห้อง
            // ตัดสินแทน ชื่อยาวกว่าห้องระบบไม่นับ เป็นห้องของเจ้าของเอง
            await autoSetupReady;
            const decoratedKey = ch.type === 'voice' ? ''
                : (autoSetupApi?.setupRoomKeyFromDecoratedName
                    ? autoSetupApi.setupRoomKeyFromDecoratedName(ch.name || '') : '');
            const systemKey = ch.type === 'voice' ? ''
                : ['welcome', 'verify', 'shop', 'ticket', 'cards', 'staff', 'alerts', 'general']
                    .includes(ch.tag) ? ch.tag
                    : decoratedKey || (/ต้อนรับ|welcome/i.test(ch.name || '') ? 'welcome' : '');
            const storedSystemId = systemKey
                ? loadBotLocalSettings(guild.id).setupRoomIds?.[systemKey] : '';
            const storedSystemRoom = storedSystemId
                ? guild.channels.cache.get(storedSystemId) : null;
            // ไม่มีเลขห้องบันทึกไว้ แต่มีห้องระบบชนิดเดียวกันอยู่แล้ว
            // (ชื่อมาตรฐานหรือชื่อแต่งแกนตรง) ใช้ห้องนั้นต่อเลย
            // ไม่สร้างห้องชื่อแต่งซ้อนเป็นห้องที่สอง
            const sameSystemRoom = systemKey && ch.type !== 'voice'
                ? [...guild.channels.cache.values()].find(c => c.type === wantType
                    && !/^ticket-/i.test(String(c.name || ''))
                    && autoSetupApi?.setupRoomKeyFromDecoratedName
                    && autoSetupApi.setupRoomKeyFromDecoratedName(c.name || '') === systemKey)
                : null;
            let createdCh = (storedSystemRoom && storedSystemRoom.type === wantType
                ? storedSystemRoom : null)
                || guild.channels.cache.find(c => c.type === wantType && c.name === ch.name)
                || sameSystemRoom;
            const topic = ch.type === 'voice' ? '' : cleanRoomTopic(ch.topic || '');
            if (!createdCh) {
                const parent = await parentForChannel(ch);
                createdCh = await guild.channels.create({
                    name: ch.name,
                    type: wantType,
                    ...(parent ? { parent: parent.id } : {}),
                    permissionOverwrites: ov,
                    ...(topic ? { topic } : {})
                });
                createdChannels++;
                createdItems.push({
                    id: createdCh.id, kind: 'channel', name: createdCh.name,
                    parentId: parent?.id || null
                });
            } else {
                if (topic && /meovv:auto:/i.test(String(createdCh.topic || ''))) {
                    // หัวข้อห้องเดิมโชว์รหัสระบบอยู่ ทำความสะอาดเป็นภาษาไทยให้เลย
                    await createdCh.setTopic(cleanRoomTopic(createdCh.topic, topic), 'meovv หัวข้อห้องภาษาไทย').catch(() => null);
                }
                // ห้องเดิมค้างอยู่ใต้หมวดชื่อเดียวกันคนละชื่อ (WELCOME
                // คู่หมวดเริ่มต้นใช้งาน) ย้ายเข้าหมวดหลักให้โครงเหลือชุด
                // เดียว ห้องอยู่ใต้หมวดที่เจ้าของตั้งชื่อเองคนละหน้าที่
                // ไม่ย้าย ห้องระบบที่ลอยไม่มีหมวดจัดเข้าหมวดหลักให้เลย
                const targetId = autoSetupApi?.blueprintRoomCategoryId
                    ? autoSetupApi.blueprintRoomCategoryId(ch, catPlan) : '';
                const currentParent = createdCh.parentId
                    ? guild.channels.cache.get(createdCh.parentId) : null;
                const currentKey = currentParent && autoSetupApi?.setupCategoryKeyFromName
                    ? autoSetupApi.setupCategoryKeyFromName(currentParent.name) : '';
                if (targetId && createdCh.setParent
                    && ((!currentParent && systemKey) || currentKey === targetId)) {
                    const parent = await parentForChannel(ch).catch(() => null);
                    if (parent && String(createdCh.parentId || '') !== String(parent.id)) {
                        const moved = await createdCh.setParent(parent.id, {
                            lockPermissions: false,
                            reason: 'meovv รวมห้องเข้าหมวดหลักชุดเดียว'
                        }).then(() => true).catch(() => false);
                        if (!moved) {
                            panelErrors.push(
                                `ห้อง #${createdCh.name} ย้ายเข้าหมวด ${parent.name} ไม่ได้ `
                                + 'บอทอาจขาดสิทธิ์จัดการห้อง เจ้าของเติมสิทธิ์แล้วกดสร้างอีกครั้ง '
                                + 'ใช้ห้องเดิม ไม่สร้างซ้ำ');
                        }
                    }
                }
            }
            // ห้องเดิมจากแบบร่างที่ปิด @everyone ไว้ บอทต้องเห็นห้องก่อนวางแผง
            // ซ่อมไม่ได้บอกชื่อห้องกับทางแก้ ไม่ปล่อยแผงพังเงียบ ๆ
            if (ch.type !== 'voice' && ov.length) {
                const repair = await ensureBotCanUseRoom(createdCh, botUserId);
                if (!repair.ok) {
                    panelErrors.push(repair.errorTh);
                    // รายงานทางนี้แล้ว ไม่ค้างไปโผล่ในสรุปตั้งค่ารอบหน้า
                    recordSetupRepairError(createdCh, '');
                }
            }
            if (ch.type !== 'voice' && ch.tag === 'verify') {
                const verifyPanel = await postOrUpdatePanelMessage(createdCh, botUserId, 'meovv_verify', {
                    embeds: [new EmbedBuilder()
                        .setColor(bp.themeColor || '#e12d84')
                        .setTitle('🛡️ ยืนยันตัวตนเข้าเซิร์ฟเวอร์')
                        .setDescription('กดปุ่มด้านล่างเพื่อรับยศสมาชิกและเข้าใช้งานห้องต่างๆ ของเซิร์ฟเวอร์')
                        .setImage(ANIMATED_HEADER_URLS.verify)
                        .setThumbnail(panelThumbnailUrl())
                        .setFooter({ text: ANIMATED_EMOJI_CREDIT_TH })],
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('meovv_verify').setLabel('ยืนยันตัวตน').setEmoji(animatedButtonEmoji(guild, 'sparkles', '✅')).setStyle(ButtonStyle.Success)
                    )]
                }, { pin: true }).catch(() => null);
                if (verifyPanel?.error) panelErrors.push(`แผงยืนยันตัวตนในห้อง #${createdCh.name}: ${verifyPanel.error}`);
            }
            if (ch.type !== 'voice' && ch.tag === 'ticket') {
                const ticketPanel = await postOrUpdatePanelMessage(createdCh, botUserId, 'meovv_ticket_open', {
                    embeds: [new EmbedBuilder()
                        .setColor(bp.themeColor || '#e12d84')
                        .setTitle('🎫 เปิด Ticket ติดต่อทีมงาน / แจ้งโอนเงิน')
                        .setDescription('กดปุ่มด้านล่างเพื่อสร้างห้องแชทส่วนตัวคุยกับแอดมินได้เลยครับ')
                        .setImage(ANIMATED_HEADER_URLS.ticket)
                        .setThumbnail(ticketPanelThumbnailUrl())
                        .setFooter({ text: ANIMATED_EMOJI_CREDIT_TH })],
                    components: [new ActionRowBuilder().addComponents(
                        ticketOpenButton(guild, 'เปิด Ticket')
                    )]
                }, { pin: true }).catch(() => null);
                if (ticketPanel?.error) panelErrors.push(`แผงเปิดตั๋วในห้อง #${createdCh.name}: ${ticketPanel.error}`);
            }
            if (ch.type !== 'voice' && (ch.tag === 'verify' || systemKey === 'verify')) {
                blueprintVerifyRoomId = createdCh.id;
            }
            // ห้องต้อนรับต้องไม่ว่างเปล่า แม้ข้อความทักอัตโนมัติจะปิดอยู่
            // เก็บไว้ก่อน วางแผงหลังรู้ห้องยืนยันตัวตนครบแล้วด้านล่าง
            if (ch.type !== 'voice' && ch.tag !== 'verify' && /ต้อนรับ|welcome/i.test(ch.name || '')) {
                blueprintWelcomeRooms.push(createdCh);
            }
            // บันทึกเลขห้องระบบจากแบบร่างไว้ ตัวติดตั้งรอบหน้าจะใช้ห้องนี้ต่อ
            // และเก็บกวาดห้องมาตรฐานที่ซ้ำกันให้เอง ไม่สร้างห้องที่สามซ้อน
            if (systemKey && createdCh) {
                saveBotLocalSettings(guild.id, {
                    setupRoomIds: {
                        ...loadBotLocalSettings(guild.id).setupRoomIds,
                        [systemKey]: createdCh.id
                    }
                });
            }
        }
    }

    await onboardingReady;
    for (const welcomeRoom of blueprintWelcomeRooms) {
        const welcomePanel = await postOrUpdatePanelMessage(
            welcomeRoom, botUserId, ['meovv_welcome_info', 'meovv_verify'],
            welcomePanelPayload(guild, {
                welcomeEnabled: Boolean(loadGuildSettings(guild.id).welcomeEnabled),
                verifyRoomId: blueprintVerifyRoomId,
                color: bp.themeColor || 0xe12d84
            }),
            { pin: true }).catch(() => null);
        if (welcomePanel?.error) {
            panelErrors.push(`แผงห้องต้อนรับในห้อง #${welcomeRoom.name}: ${welcomePanel.error}`);
        }
    }

    onProgress(totalSteps, totalSteps, (panelErrors.length
        ? `สร้างห้องและยศแล้ว แต่แผงยังวางไม่ได้ ${panelErrors.length} ใบ: ${panelErrors.join(' / ')}`
        : `สร้างสำเร็จ (${createdCats} หมวด, ${createdChannels} ห้อง, ${createdRoles} ยศใหม่)`)
        + (shopEmoji?.textTh ? `\n${shopEmoji.textTh}` : ''));
    return {
        createdCats, createdChannels, createdRoles, createdItems, panelErrors,
        shopEmoji, shopEmojiSummary: shopEmoji?.textTh || ''
    };
}

function buildWelcomePayload(memberOrUser, guild, settings) {
    const template = String(settings.welcomeMessage || 'สวัสดี {user} ยินดีต้อนรับสู่ {server} (สมาชิกคนที่ #{memberCount})');
    let desc = template
        .replace(/\{user\}/gi, `<@${memberOrUser.id}>`)
        .replace(/\{username\}/gi, memberOrUser.username || 'สมาชิกใหม่')
        .replace(/\{server\}/gi, guild.name || 'Discord Server')
        .replace(/\{memberCount\}/gi, String(guild.memberCount || 1));
    // ข้อความที่แอดมินแต่งเองอาจไม่มี {user} การ์ดต้องทักสมาชิกคนนั้นให้เห็น
    // และระบบกันการ์ดซ้ำใช้ชื่อที่แท็กในการ์ดแยกใบของแต่ละคนออกจากกัน
    if (!desc.includes(`<@${memberOrUser.id}>`)) {
        desc = `สวัสดี <@${memberOrUser.id}> ${desc}`.trim();
    }

    const fields = [
        { name: '👥 สมาชิกทั้งหมด', value: `\`${Number(guild.memberCount || 1).toLocaleString('en-US')} คน\``, inline: true }
    ];
    if (memberOrUser.createdTimestamp && polishApi?.toDiscordTimestamp) {
        fields.push({ name: '📅 สร้างบัญชีเมื่อ', value: polishApi.toDiscordTimestamp(memberOrUser.createdTimestamp, 'R'), inline: true });
    }
    if (settings.autoRoleId && /^\d{15,22}$/.test(String(settings.autoRoleId))) {
        fields.push({ name: '🏷️ ยศต้อนรับ', value: `<@&${settings.autoRoleId}>`, inline: true });
    }

    const eb = new EmbedBuilder()
        .setColor(/^#[0-9a-fA-F]{6}$/.test(String(settings.welcomeColor || '')) ? settings.welcomeColor : (config.Color || '#e12d84'))
        .setAuthor({ name: `ยินดีต้อนรับสู่ ${guild.name || 'Discord Server'}`.slice(0, 120) })
        .setTitle(String(settings.welcomeTitle || 'ยินดีต้อนรับสมาชิกใหม่!').slice(0, 200))
        .setDescription(desc.slice(0, 3800))
        .addFields(fields)
        .setFooter({ text: `สมาชิกคนที่ #${guild.memberCount || 1} · ขอให้สนุกกับคอมมูนิตี้ครับ` })
        .setTimestamp();

    const avatar = typeof memberOrUser.displayAvatarURL === 'function'
        ? memberOrUser.displayAvatarURL({ size: 256 })
        : null;
    if (avatar) eb.setThumbnail(avatar);
    // ภาพเจ้าของตั้งเองจริงใช้ตามเดิม ค่าตั้งต้นและค่าภาพเก่าของระบบ
    // ใช้หัวใจเคลื่อนไหวต้นฉบับ Google Noto พร้อมเครดิตท้ายการ์ด
    // เดิมค่าภาพเก่าแปลงเป็นภาพแมวกาแล็กซีนิ่ง การ์ดเลยนิ่งทุกใบ
    const ownerWelcomeImage = ownerPanelImageUrl(settings.welcomeImage)
        || ownerHomeImageUrl();
    eb.setImage(ownerWelcomeImage || ANIMATED_HEADER_URLS.welcome);
    if (!ownerWelcomeImage) {
        eb.setFooter({
            text: `สมาชิกคนที่ #${guild.memberCount || 1} · ขอให้สนุกกับคอมมูนิตี้ครับ · ${ANIMATED_EMOJI_CREDIT_TH}`
        });
    }
    return { embeds: [eb] };
}

function getGuildEmbedColor(guildId) {
    const s = guildId ? loadGuildSettings(guildId) : {};
    return /^#[0-9a-fA-F]{6}$/.test(String(s.embedColor || '')) ? s.embedColor : (config.Color || '#e12d84');
}

// ชุดข้อความถามตอบตัวเดียว แผงหลักกดครั้งเดียวเห็นหัวข้อเลย
function faqMenuPayload(guildOrId) {
    // รับตัวเซิร์ฟเวอร์เพื่อหยิบอิโมจิร้านค้าเคลื่อนไหวบนปุ่ม
    // ส่งมาแค่รหัสเซิร์ฟเวอร์ก็ยังใช้ได้ ปุ่มตกไปอิโมจิธรรมดาแทน
    const guild = guildOrId && typeof guildOrId === 'object' ? guildOrId : null;
    const guildId = guild ? guild.id : guildOrId;
    return {
        embeds: [new EmbedBuilder()
            .setColor(getGuildEmbedColor(guildId))
            .setTitle('📘 คำถามที่พบบ่อย')
            .setDescription('กดเลือกหัวข้อที่ต้องการดูคำตอบได้เลยครับ — ข้อความนี้เห็นเฉพาะคุณคนเดียวไม่รกแชท')
            .setImage(ANIMATED_HEADER_URLS.faq)
            .setThumbnail(panelThumbnailUrl())
            .setFooter({ text: ANIMATED_EMOJI_CREDIT_TH })],
        components: [
            new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('meovv_faq:buy').setLabel('วิธีสั่งซื้อ').setEmoji(animatedButtonEmoji(guild, 'package', '🛍️')).setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('meovv_faq:topup').setLabel('วิธีเติมเงิน').setEmoji(animatedButtonEmoji(guild, 'money', '💳')).setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('meovv_faq:warranty').setLabel('เงื่อนไขประกัน').setEmoji(animatedButtonEmoji(guild, 'lock', '🛡️')).setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('meovv_faq:contact').setLabel('ติดต่อทีมงาน').setEmoji(animatedButtonEmoji(guild, 'ticket', '💬')).setStyle(ButtonStyle.Secondary)
            ),
            new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('meovv_panel_back').setLabel('กลับแผงหลัก').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
            )
        ]
    };
}

// คำตอบถามตอบสำรองในตัว ใช้เมื่อไฟล์คำตอบหลักยังโหลดไม่เสร็จ
// เดิมปุ่มคำตอบรอโหลดไฟล์ก่อนตอบรับ กดตอนบอทเพิ่งเริ่มหรือไฟล์ช้า
// ปุ่มเลยหมดเวลาทั้งที่คำตอบเป็นข้อความคงที่ ไม่ต้องรออะไรเลย
const FAQ_FALLBACK_ITEMS = {
    buy: {
        title: '🛍️ วิธีสั่งซื้อสินค้า & รับคีย์อัตโนมัติ',
        body: '1. กดปุ่ม **เปิดร้าน** ในแผงหลัก หรือปุ่มในห้องหน้าร้าน\n2. เลือกสินค้าใส่ตะกร้า แล้วจ่ายด้วยซองอั่งเปาหรือ PromptPay\n3. รหัส/ลิงก์จะเข้า DM กับหน้าออเดอร์เองทันทีหลังยืนยันยอดครับ'
    },
    topup: {
        title: '💳 วิธีเติมเงินเข้ากระเป๋า',
        body: '• กดปุ่ม **เติมซองอั่งเปา** บนแผงร้านในห้องหน้าร้าน\n• วางลิงก์ `https://gift.truemoney.com/campaign/?v=...`\n• ยอดเข้ากระเป๋าอัตโนมัติทันทีภายในไม่กี่วินาทีครับ'
    },
    warranty: {
        title: '🛡️ เงื่อนไขการรับประกันและเคลม',
        body: '• สินค้าที่มีประกัน เปิด Ticket เลือกหัวข้อ **เคลมประกัน / เปลี่ยนคีย์** ได้\n• แนบเลขออเดอร์และหลักฐานปัญหาไว้ในห้องแชท\n• ทีมงานเช็กแล้วเปลี่ยนคีย์หรือคืนเครดิตเข้ากระเป๋าให้ไว ๆ ครับ'
    },
    contact: {
        title: '💬 ช่องทางติดต่อทีมงาน',
        body: '• กดเปิดห้อง **Ticket ส่วนตัว** จากแผงช่วยเหลือของเซิร์ฟเวอร์นี้\n• เก็บประวัติแชท (`.txt`) ส่งเข้า DM ให้หลังปิดห้องทุกครั้ง\n• ทีมงานพร้อมช่วยเหลือทุกวันครับ'
    }
};

function faqAnswerPayload(guildId, key) {
    const item = polishApi?.FAQ_ITEMS?.[key] || FAQ_FALLBACK_ITEMS[key];
    if (!item) return null;
    return {
        embeds: [new EmbedBuilder()
            .setColor(getGuildEmbedColor(guildId))
            .setTitle(item.title)
            .setDescription(item.body)],
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('meovv_faq_menu').setLabel('กลับคำถามที่พบบ่อย').setEmoji('⬅️').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId('meovv_panel_back').setLabel('กลับแผงหลัก').setStyle(ButtonStyle.Secondary)
        )]
    };
}

// ตอบรับปุ่มถามตอบทันทีก่อนประกอบคำตอบ คนกดเห็นสถานะเปลี่ยนทันที
// มีข้อความเดิมให้แก้ข้อความเดิม ไม่มีก็ตอบเฉพาะคนกด แล้วค่อยใส่คำตอบ
async function ackFaqInteraction(interaction) {
    if (interaction.deferred || interaction.replied) return;
    if (interaction.message?.embeds?.length) {
        await interaction.deferUpdate();
    } else {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    }
}

// ยืนยันตัวตนตัวเดียวใช้ทั้งแผงยืนยันและปุ่มลองกดในแผงหลัก
// กดครั้งเดียวตรวจและมอบยศเลย ไม่ส่งปุ่มกลางทางให้กดซ้ำ
async function verifyMember(interaction, targetRoleId = '') {
    const configuredRoleId = loadGuildSettings(interaction.guildId).autoRoleId || '';
    const wantedRoleId = /^\d{15,22}$/.test(String(targetRoleId || '')) ? targetRoleId : configuredRoleId;
    const role = /^\d{15,22}$/.test(String(wantedRoleId || ''))
        ? (interaction.guild?.roles.cache.get(wantedRoleId)
            || await interaction.guild?.roles.fetch(wantedRoleId).catch(() => null))
        : null;
    if (!role) {
        return interaction.reply({
            content: 'ยังไม่ได้ตั้งยศสมาชิกสำหรับยืนยันตัวตน หรือยศที่ตั้งไว้หายไปแล้ว แจ้งแอดมินเซิร์ฟเวอร์ให้ตั้งค่าใหม่ก่อนนะ',
            flags: MessageFlags.Ephemeral
        });
    }
    if (interaction.member?.roles?.cache?.has(role.id)) {
        return interaction.reply({
            content: `✅ คุณยืนยันตัวตนแล้ว มียศ **${role.name}** อยู่แล้ว ไม่ต้องกดซ้ำ`,
            flags: MessageFlags.Ephemeral
        });
    }
    const guard = await checkGrantableRole(role, interaction.guild.id);
    if (!guard.ok) {
        console.warn(`⛔ บล็อก Verify Role: ${guard.reason}`);
        return interaction.reply({
            content: '⛔ ยศยืนยันตัวตนที่ตั้งไว้เป็นยศแอดมิน เลยไม่แจกให้เอง แจ้งแอดมินเซิร์ฟให้เปลี่ยนยศยืนยันตัวตนหน่อย',
            flags: MessageFlags.Ephemeral
        });
    }
    try {
        await interaction.member.roles.add(role, 'meovv Verify');
    } catch {
        return interaction.reply({
            content: `ยืนยันตัวตนไม่สำเร็จ บอทมอบยศ **${role.name}** ให้ไม่ได้ ย้ายยศบอทให้สูงกว่ายศนี้แล้วกดใหม่ หรือแจ้งแอดมิน`,
            flags: MessageFlags.Ephemeral
        });
    }
    return interaction.reply({
        content: `✅ ยืนยันตัวตนแล้ว! ได้ยศ **${role.name}** แล้ว`,
        flags: MessageFlags.Ephemeral
    });
}

async function applyGuildBranding(guild, settings = {}) {
    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
    if (!me) throw new Error('บอทไม่พบข้อมูลสมาชิกของตัวเองในเซิร์ฟเวอร์นี้');

    const result = {
        nicknameApplied: false,
        nicknameValue: '',
        nicknameError: '',
        roleColorApplied: false,
        roleColorValue: '',
        roleColorNote: ''
    };

    if (settings.botNickname !== undefined) {
        const cleanNick = String(settings.botNickname || '').trim().slice(0, 32);
        try {
            await me.setNickname(cleanNick || null, 'meovv Studio per-server branding');
            result.nicknameApplied = true;
            result.nicknameValue = cleanNick;
        } catch (err) {
            result.nicknameError = err?.message || 'ไม่มีสิทธิ์เปลี่ยนชื่อเล่นบอท (Change Nickname)';
        }
    }

    if (settings.botRoleColor !== undefined) {
        const hex = String(settings.botRoleColor || '').trim();
        try {
            if (!hex) {
                const themeRole = me.roles.cache.find(r => r.name === 'meovv Theme');
                if (themeRole && themeRole.editable) {
                    await me.roles.remove(themeRole, 'Clear meovv Theme color').catch(() => null);
                }
                result.roleColorApplied = true;
                result.roleColorValue = '';
                result.roleColorNote = 'รีเซ็ตสียศธีมกลับเป็นค่าเริ่มต้นแล้ว';
            } else if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
                const colorInt = parseInt(hex.slice(1), 16);
                const editableBotRole = [...me.roles.cache.values()]
                    .filter(r => r.id !== guild.id && r.editable && r.name !== 'meovv Theme')
                    .sort((a, b) => b.position - a.position)[0];

                if (editableBotRole && editableBotRole.position >= me.roles.highest.position) {
                    await editableBotRole.setColor(colorInt, 'meovv Studio bot role color');
                    result.roleColorApplied = true;
                    result.roleColorValue = hex;
                    result.roleColorNote = `อัปเดตสียศ ${editableBotRole.name} เป็น ${hex} แล้ว`;
                } else {
                    let themeRole = guild.roles.cache.find(r => r.name === 'meovv Theme') || null;
                    if (themeRole) {
                        if (!themeRole.editable) throw new Error('ยศ meovv Theme อยู่สูงกว่ายศบอท ย้ายยศบอทขึ้นเหนือกว่าหน่อย');
                        await themeRole.setColor(colorInt, 'meovv Studio bot role color');
                    } else {
                        if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
                            throw new Error('บอทไม่มีสิทธิ์ Manage Roles สำหรับตั้งสียศ');
                        }
                        themeRole = await guild.roles.create({
                            name: 'meovv Theme',
                            color: colorInt,
                            hoist: false,
                            permissions: [],
                            reason: 'meovv Studio per-server bot color'
                        });
                    }
                    if (!me.roles.cache.has(themeRole.id)) {
                        await me.roles.add(themeRole, 'Apply meovv Theme color');
                    }
                    result.roleColorApplied = true;
                    result.roleColorValue = hex;
                    const highest = me.roles.highest;
                    if (highest && highest.id !== themeRole.id && highest.color !== 0) {
                        result.roleColorNote = `ตั้งสียศ meovv Theme (${hex}) แล้ว — หากชื่อบอทยังแสดงสีเดิม ให้ตั้งสีของยศ "${highest.name}" ด้านบนเป็น Default (ไม่มีสี)`;
                    } else {
                        result.roleColorNote = `อัปเดตสียศบอทเฉพาะเซิร์ฟนี้เป็น ${hex} แล้ว`;
                    }
                }
            }
        } catch (err) {
            result.roleColorNote = err?.message || 'ตั้งสียศบอทไม่สำเร็จ';
        }
    }

    return result;
}

// กุญแจสองแหล่ง: ที่เก็บลับของเซิร์ฟเวอร์มาก่อน ไฟล์ตั้งค่าเดิมเป็นตัวสำรอง
// ล้างเครื่องหมายคำพูด คำนำหน้า และช่องว่างที่ติดมาตอนวางค่า ไม่งั้นกุญแจ
// ที่ถูกจริงก็ล็อกอินไม่ได้ ตัวหลักใช้ไม่ได้และตัวสำรองเป็นคนละค่า จะลอง
// ตัวสำรองให้ครั้งเดียวก่อนยอมแพ้ ไม่ตายเงียบทั้งที่ยังมีกุญแจที่ใช้ได้
function cleanTokenValue(raw) {
    let value = String(raw || '').trim();
    if (!value || value.includes('ใส่โทเคน')) return '';
    value = value.replace(/^["']+|["']+$/g, '').trim();
    value = value.replace(/^bot\s+/i, '').trim();
    return value.replace(/\s+/g, '');
}
const tokenCandidates = [
    cleanTokenValue(process.env.DISCORD_BOT_TOKEN),
    cleanTokenValue(config.TokenBot)
].filter((value, index, list) => value && list.indexOf(value) === index);
let token = tokenCandidates[0] || '';
if (!token) {
    // ไม่มีกุญแจเลย ลองซ้ำเองไม่ช่วย บอกโฮสต์แบบ fatal ให้หยุดวน
    // แล้วโชว์ทางแก้ แทนตายเงียบ exit 1 วนเชื่อมใหม่ไม่รู้จบ
    reportFatal(new Error('ไม่พบ DISCORD_BOT_TOKEN ในที่เก็บลับ'));
    // reportFatal ปิดโปรเซสให้ใน 300 มิลลิวินาที ระหว่างนี้ห้ามเดินต่อ
    // ไปสร้างคำสั่ง/ล็อกอินด้วยกุญแจว่าง
    return;
}

const commands = [
    new SlashCommandBuilder().setName('meovv').setDescription('เปิดเว็บ meovv Discord Studio, หน้าร้าน /store และเชิญบอท'),
    new SlashCommandBuilder().setName('stock').setDescription('ดูสต็อกร้านหลักของ meovv (ใช้ร่วมทุกเซิร์ฟเวอร์ ไม่ใช่สต็อกเฉพาะเซิร์ฟนี้)'),
    new SlashCommandBuilder().setName('role_shop').setDescription('ส่งแผงร้านขายยศอัตโนมัติของเซิร์ฟเวอร์นี้ไปยังห้องแชท (แอดมิน)'),
    new SlashCommandBuilder().setName('setup_shop').setDescription('ตั้งค่าหรือเปลี่ยนเบอร์รับเงิน TrueMoney ของเซิร์ฟเวอร์นี้ (แอดมิน)')
        .addStringOption(o => o.setName('เบอร์รับเงิน').setDescription('เบอร์ TrueMoney Wallet 10 หลัก เช่น 0961234567 (เว้นว่างเพื่อดูค่าปัจจุบัน)').setRequired(false))
        .addChannelOption(o => o.setName('ห้องแจ้งเตือน').setDescription('ห้องสำหรับแจ้งเตือนเมื่อมีคนเติมเงินหรือซื้อยศ').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(false)),
    new SlashCommandBuilder().setName('antiraid').setDescription('เปิดแผงตั้งค่ากัน raid / ออโต้มอด กดเลือกได้เลย (แอดมิน)'),
    new SlashCommandBuilder().setName('ticket').setDescription('ส่งแผงปุ่มเปิด Ticket ติดต่อทีมงานไปยังห้องนี้ (แอดมิน)')
        .addStringOption(o => o.setName('หัวข้อ').setDescription('หัวข้อเริ่มต้นของ Ticket เช่น แจ้งโอน / สอบถาม').setRequired(false)),
    new SlashCommandBuilder().setName('close').setDescription('ปิด Ticket ปัจจุบัน บันทึกประวัติแชท (.txt) และลบห้องทันที'),
    new SlashCommandBuilder().setName('rank').setDescription('ดูเลเวลและ XP สะสมของคุณในเซิร์ฟเวอร์นี้')
        .addUserOption(o => o.setName('สมาชิก').setDescription('เลือกสมาชิกที่ต้องการดูอันดับ (เว้นว่างเพื่อดูของตัวเอง)').setRequired(false)),
    new SlashCommandBuilder().setName('leaderboard').setDescription('ดูอันดับเลเวลและ XP สูงสุดของเซิร์ฟเวอร์นี้'),
    new SlashCommandBuilder().setName('ai').setDescription('meovv AI — คุย สร้างรูป และดูโควตา (บัญชีเดียวกับเว็บ)')
        .addSubcommand(s => s.setName('chat').setDescription('คุยกับ meovv AI เลือก persona และโมเดลได้')
            .addStringOption(o => o.setName('คำถาม').setDescription('พิมพ์คำถามหรือสิ่งที่อยากให้ช่วย').setRequired(true).setMaxLength(2000))
            .addStringOption(o => o.setName('persona').setDescription('เลือกบุคลิก meovv AI (เว้นว่าง = ตัวล่าสุดของคุณ)').setRequired(false)
                .addChoices(
                    { name: '🐱 เมี๊ยว — ผู้ช่วยหลัก', value: 'meovv' },
                    { name: '🛍️ ที่ปรึกษาร้านค้า', value: 'shop' },
                    { name: '🏗️ สถาปนิกเซิร์ฟเวอร์', value: 'studio' },
                    { name: '🎬 ครีเอเตอร์ T-pop / GL / BL', value: 'creator' },
                    { name: '🌠 พราว — ประจำห้องการ์ด', value: 'cards' },
                    { name: '💬 ประจำห้องช่วยเหลือ', value: 'support' },
                    { name: '👋 ประจำห้องต้อนรับ', value: 'welcome' },
                    { name: '💻 โปรแกรมเมอร์คู่คิด', value: 'coder' }
                ))
            .addStringOption(o => o.setName('model').setDescription('เลือกโมเดลหลัก (เว้นว่าง = อัตโนมัติ)').setRequired(false)
                .addChoices(
                    { name: 'อัตโนมัติ (เร็ว/ฟรีก่อน)', value: 'auto' },
                    { name: 'Gemini 2.5 Flash', value: 'gemini' },
                    { name: 'Llama 3.3 70B', value: 'llama' },
                    { name: 'GLM 4.7 Flash', value: 'glm' },
                    { name: 'DeepSeek Flash', value: 'deepseek' }
                )))
        .addSubcommand(s => s.setName('image').setDescription('ให้ meovv AI สร้างรูปแล้วแนบไฟล์ให้เลย')
            .addStringOption(o => o.setName('คำอธิบายรูป').setDescription('บรรยายรูปที่อยากได้ เช่น แมวส้มใส่หมวกชาวนา สไตล์พิกเซล').setRequired(true).setMaxLength(1000))
            .addStringOption(o => o.setName('persona').setDescription('เลือกบุคลิก meovv AI (เว้นว่าง = ตัวล่าสุดของคุณ)').setRequired(false)
                .addChoices(
                    { name: '🐱 เมี๊ยว — ผู้ช่วยหลัก', value: 'meovv' },
                    { name: '🛍️ ที่ปรึกษาร้านค้า', value: 'shop' },
                    { name: '🏗️ สถาปนิกเซิร์ฟเวอร์', value: 'studio' },
                    { name: '🎬 ครีเอเตอร์ T-pop / GL / BL', value: 'creator' },
                    { name: '🌠 พราว — ประจำห้องการ์ด', value: 'cards' },
                    { name: '💬 ประจำห้องช่วยเหลือ', value: 'support' },
                    { name: '👋 ประจำห้องต้อนรับ', value: 'welcome' },
                    { name: '💻 โปรแกรมเมอร์คู่คิด', value: 'coder' }
                )))
        .addSubcommand(s => s.setName('quota').setDescription('ดูโควตา meovv AI คงเหลือของเซิร์ฟเวอร์นี้')),
    new SlashCommandBuilder().setName('support').setDescription('ถามซัพพอร์ตร้าน ตอบจากฐานความรู้ ไม่มั่นใจส่งต่อทีมงาน')
        .addStringOption(o => o.setName('คำถาม').setDescription('พิมพ์คำถาม เช่น จ่ายเงินช่องทางไหนได้บ้าง').setRequired(true).setMaxLength(1000)),
    ...CatCards.commands,
    ...DiscordStoreV2.commands,
    ...TestMode.commands,
    ...CatActivity.commands,
    new SlashCommandBuilder().setName('add_point').setDescription('จัดการเงินลูกค้า (แอดมิน)'),
    new SlashCommandBuilder().setName('check').setDescription('เช็ก (แอดมิน)')
        .addSubcommandGroup(g => g.setName('money').setDescription('เงิน')
            .addSubcommand(s => s.setName('api').setDescription('เช็กเงิน API คงเหลือ')))
].map(c => c.setDMPermission(false).toJSON());

async function captureAndDeleteTicketChannel(ch, actorTag = 'ทีมงาน', openerIdHint = '', expectedGuildId = '') {
    if (!ch || !ch.guild) {
        return { ok: false, deleted: false, deleteError: 'ไม่พบห้อง Ticket', transcript: [], transcriptCount: 0, closedBy: actorTag };
    }
    // กัน cross-guild: ถ้าระบุ guild มาต้องตรงกับห้องจริงเสมอ
    if (expectedGuildId && String(ch.guildId || '') !== String(expectedGuildId)) {
        return { ok: false, deleted: false, deleteError: 'ห้องนี้ไม่ได้อยู่ในเซิร์ฟเวอร์ที่เลือก', transcript: [], transcriptCount: 0, closedBy: actorTag };
    }
    const settings = loadGuildSettings(ch.guildId);
    // ปฏิเสธห้องที่ไม่ใช่ Ticket (กันสั่งปิด/ลบห้องทั่วไปผ่านเส้นทาง ticket)
    await roleGuardReady;
    const isTicket = roleGuardApi
        ? roleGuardApi.isTicketChannel(ch, settings)
        : (String(ch.name || '').startsWith('ticket-')
            || Boolean(settings.ticketCategoryId && ch.parentId === settings.ticketCategoryId));
    if (!isTicket) {
        return { ok: false, deleted: false, deleteError: 'ห้องนี้ไม่ใช่ห้อง Ticket เลยปิด/ลบผ่านระบบ Ticket ไม่ได้', transcript: [], transcriptCount: 0, closedBy: actorTag };
    }
    const transcript = [];
    let openerId = String(openerIdHint || '').trim();

    try {
        const fetched = await ch.messages.fetch({ limit: 100 }).catch(() => null);
        if (fetched && fetched.size > 0) {
            const ordered = [...fetched.values()].reverse();
            for (const m of ordered) {
                if (!openerId && !m.author?.bot && m.author?.id) {
                    openerId = m.author.id;
                }
                if (!openerId && m.author?.bot) {
                    const match = String(m.content || '').match(/<@!?(\d{15,22})>/);
                    if (match) openerId = match[1];
                }
                transcript.push({
                    authorTag: m.author?.tag || m.author?.username || 'User',
                    authorId: m.author?.id || '',
                    isBot: Boolean(m.author?.bot),
                    content: String(m.content || (m.embeds?.length ? `[Embed: ${m.embeds[0].title || 'ข้อความ'}]` : '')).slice(0, 1000),
                    attachments: m.attachments ? [...m.attachments.values()].map(a => a.url).slice(0, 4) : [],
                    createdAt: m.createdAt ? m.createdAt.toISOString() : new Date().toISOString()
                });
            }
        }
    } catch {}

    if (!openerId && ch.permissionOverwrites?.cache) {
        for (const ow of ch.permissionOverwrites.cache.values()) {
            if (ow.id !== ch.guild.id && ow.id !== ch.client.user.id && ow.id !== settings.staffRoleId && ow.type === 1) {
                openerId = ow.id;
                break;
            }
        }
    }

    const lines = transcript.map(t => {
        const ts = t.createdAt ? t.createdAt.replace('T', ' ').slice(0, 19) : '-';
        const att = t.attachments?.length ? ` [ไฟล์แนบ: ${t.attachments.join(', ')}]` : '';
        return `[${ts}] ${t.authorTag}: ${t.content || '(ไม่มีข้อความ)'}${att}`;
    });
    const txtContent = `meovv Ticket Transcript — #${ch.name} (${ch.id})\nServer: ${ch.guild.name}\nClosed By: ${actorTag}\nTotal Messages: ${transcript.length}\n${'='.repeat(50)}\n${lines.join('\n') || '(ไม่มีข้อความในห้อง)'}`;
    const txtAttachment = new AttachmentBuilder(Buffer.from(txtContent, 'utf8'), { name: `transcript-${ch.name}.txt` });

    const durationLabel = polishApi?.formatTicketDuration
        ? polishApi.formatTicketDuration(ch.createdTimestamp, Date.now())
        : '-';
    if (settings.ticketLogChannelId) {
        const logCh = await ch.guild.channels.fetch(settings.ticketLogChannelId).catch(() => null);
        if (logCh && logCh.isTextBased()) {
            const fields = [
                { name: 'ห้องแชท', value: `\`#${ch.name}\``, inline: true },
                { name: 'ปิดโดย', value: `**${actorTag}**`, inline: true },
                { name: 'จำนวนข้อความ', value: `\`${transcript.length} ข้อความ\``, inline: true },
                { name: 'ระยะเวลาที่เปิด', value: durationLabel, inline: true }
            ];
            if (openerId) {
                fields.push({ name: 'ผู้เปิดตั๋ว', value: `<@${openerId}>`, inline: true });
            }
            await logCh.send({
                embeds: [new EmbedBuilder()
                    .setColor('#ef4444')
                    .setAuthor({ name: 'TICKET SUMMARY LOG' })
                    .setTitle('🔒 ปิด Ticket และบันทึกประวัติแชทแล้ว')
                    .addFields(fields)
                    .setFooter({ text: 'แนบไฟล์บันทึกแชทฉบับเต็ม (.txt) ไว้ด้านล่างแล้ว' })
                    .setTimestamp()],
                files: [txtAttachment]
            }).catch(() => null);
        }
    }

    if (/^\d{15,22}$/.test(openerId)) {
        const opener = await ch.client.users.fetch(openerId).catch(() => null);
        if (opener) {
            const dmAttachment = new AttachmentBuilder(Buffer.from(txtContent, 'utf8'), { name: `transcript-${ch.name}.txt` });
            await opener.send({
                embeds: [new EmbedBuilder()
                    .setColor(getGuildEmbedColor(ch.guildId))
                    .setTitle(`📄 ประวัติ Ticket #${ch.name} (${ch.guild.name})`)
                    .setDescription(`**${actorTag}** ปิดห้อง Ticket ของคุณแล้ว\nแนบไฟล์บันทึกแชททั้งหมด (${transcript.length} ข้อความ) ไว้ด้านล่างครับ`)
                    .setTimestamp()],
                files: [dmAttachment]
            }).catch(() => null);
        }
    }

    if (typeof process.send === 'function') {
        process.send({
            type: 'ticket_closed',
            channelId: ch.id,
            closedBy: actorTag,
            transcript
        });
    }

    await ch.send(`🔒 บันทึกประวัติแชท (${transcript.length} ข้อความ) แล้ว ห้องจะลบเองใน 1.5 วินาที...`).catch(() => null);
    await new Promise(resolve => setTimeout(resolve, 1500));

    try {
        await ch.delete(`meovv Ticket Closed by ${actorTag}`);
        return {
            ok: true,
            deleted: true,
            closedBy: actorTag,
            transcriptCount: transcript.length,
            transcript
        };
    } catch (err) {
        console.error('Ticket channel delete failed:', err?.message);
        return {
            ok: true,
            deleted: false,
            deleteError: err?.message || 'บอทไม่มีสิทธิ์ Manage Channels สำหรับลบห้องนี้',
            closedBy: actorTag,
            transcriptCount: transcript.length,
            transcript
        };
    }
}

async function syncGuildInvites(guild) {
    try {
        const invites = await guild.invites.fetch();
        const m = new Map();
        for (const inv of invites.values()) {
            m.set(inv.code, {
                uses: inv.uses || 0,
                inviterId: inv.inviter?.id || '',
                inviterTag: inv.inviter?.tag || inv.inviter?.username || ''
            });
        }
        guildInvitesCache.set(guild.id, m);
        return m;
    } catch {
        return guildInvitesCache.get(guild.id) || new Map();
    }
}

function buildClient(withMembersIntent = true) {
    // ต้องมี intent อิโมจิประจำเซิร์ฟเวอร์ด้วย ไม่งั้นอิโมจิเคลื่อนไหว
    // ที่อัปโหลดระหว่างบอทออนไลน์ (หรืออีกโปรเซสอัปโหลดให้) จะไม่เข้า
    // แคชเลย ปุ่มแผงเลยตกไปอิโมจิยูนิโคดนิ่งทั้งที่เซิร์ฟเวอร์มีตัวขยับแล้ว
    const intents = withMembersIntent
        ? [
            GatewayIntentBits.Guilds,
            GatewayIntentBits.GuildMembers,
            GatewayIntentBits.GuildMessages,
            GatewayIntentBits.MessageContent,
            GatewayIntentBits.GuildInvites,
            GatewayIntentBits.GuildEmojisAndStickers
        ]
        : [
            GatewayIntentBits.Guilds,
            GatewayIntentBits.GuildMessages,
            GatewayIntentBits.GuildInvites,
            GatewayIntentBits.GuildEmojisAndStickers
        ];

    const client = new Client({ intents });

    function emitGuildsUpdate() {
        if (typeof process.send !== 'function' || !client.isReady()) return;
        process.send({
            type: 'guilds_update',
            guilds: [...client.guilds.cache.values()].map(g => ({ id: g.id, name: g.name }))
        });
    }

    // สัญญาณชีพให้โฮสต์รู้ว่าออนไลน์จริง ไม่ใช่โปรเซสยังอยู่แต่ค้างเงียบ
    const heartbeatTimer = setInterval(() => {
        if (typeof process.send !== 'function' || !client.isReady()) return;
        try {
            process.send({
                type: 'heartbeat', tag: client.user?.tag || '', id: client.user?.id || '',
                version: BOT_VERSION, instanceId: BOT_INSTANCE_ID
            });
        } catch {}
    }, 15000);
    heartbeatTimer.unref?.();
    client.on('shardDisconnect', () => {
        if (typeof process.send === 'function') {
            try { process.send({ type: 'gateway_state', state: 'disconnected' }); } catch {}
        }
    });
    client.on('shardResume', () => {
        if (typeof process.send === 'function') {
            try { process.send({ type: 'gateway_state', state: 'resumed' }); } catch {}
        }
    });
    // ข้อผิดพลาดของตัวเชื่อมต่อต้องไม่ทำให้โปรเซสตายเงียบ ๆ โดยไม่มีบันทึก
    client.on('error', err => console.error('[discord]', err?.message || err));
    client.on('shardError', err => console.error('[discord shard]', err?.message || err));

    client.once('ready', async () => {
        await client.application.commands.set(commands).catch(err => console.error('Register commands', err.message));
        console.log(`✅ ${client.user.tag} พร้อมใช้งาน รุ่น ${BOT_VERSION} เครื่อง ${BOT_INSTANCE_ID}${withMembersIntent ? ' (Full Intents: Members, Messages, Invites)' : ' (Standard Intents)'}`);
        if (withMembersIntent) {
            for (const g of client.guilds.cache.values()) {
                syncGuildInvites(g).catch(() => null);
            }
        }
        if (typeof process.send === 'function') {
            process.send({
                type: 'ready',
                tag: client.user.tag,
                id: client.user.id,
                version: BOT_VERSION,
                instanceId: BOT_INSTANCE_ID,
                membersIntent: withMembersIntent,
                guilds: [...client.guilds.cache.values()].map(g => ({ id: g.id, name: g.name }))
            });
        }
        Shop.Reconcile(client);
        setInterval(() => Shop.Reconcile(client), 60000);
        // เซิร์ฟที่ตั้งค่าไว้แล้วหรือเปิดขายอยู่ แต่ห้องแจ้งเตือนหาย/ยังไม่มี
        // ตั้งกลับให้เองตอนบอทกลับมาออนไลน์ ไม่รอแอดมินพิมพ์คำสั่ง
        for (const g of client.guilds.cache.values()) {
            const gs = loadGuildSettings(g.id);
            if (gs.setupTemplateId || gs.paymentLogChannelId || gs.walletPhone
                || (Array.isArray(gs.roleShopItems) && gs.roleShopItems.length)) {
                ensureAdminAlertChannel(g, { reason: 'ready' })
                    .catch(err => console.error('[adminAlert]', g.id, err.message));
            }
        }
        // กู้รายการยศทุกเซิร์ฟทันทีที่บอทพร้อม ไม่รอใครกดแผงก่อน
        // ฐานกับสำเนาว่างแต่แผงเดิมหรือออเดอร์เดิมยังอยู่ รายการต้อง
        // กลับมาเองครบ เว็บ แผงจำลอง แผงหลัก และแผงขายยศเห็นตรงกัน
        // กู้ได้แล้วรีเฟรชแผงขายยศที่โดนแก้เป็นว่างให้กลับมามีรายการ
        void (async () => {
            for (const g of client.guilds.cache.values()) {
                try {
                    const before = guildSettingsMerge
                        .roleShopItemsOf(loadGuildSettings(g.id)).length;
                    const settings = await loadGuildSettingsForPanel(g, '', true);
                    const items = guildSettingsMerge
                        .roleShopItemsOf(settings).length;
                    if (items && !before) {
                        console.log(`[roleShop] กู้รายการยศ ${items} รายการกลับเองตอนบอทพร้อม เซิร์ฟ ${g.id} รุ่น ${BOT_VERSION} เครื่อง ${BOT_INSTANCE_ID}`);
                        await refreshRoleShopPanel(g, settings).catch(() => null);
                    }
                } catch (err) {
                    console.error('[roleShop] กู้รายการยศตอนบอทพร้อมไม่สำเร็จ', g.id, err.message);
                }
            }
        })();

        // หลังเผยแพร่หรือบอทเริ่มรอบใหม่ แผงร้านต้องเป็นปัจจุบันเอง
        // ไม่รอใครกดตั้งค่าทั้งหมด แผงเก่าตัวเลขไม่ตรงสินค้าจริงถูกแก้ใบเดิม
        void (async () => {
            let productCount = null;
            try {
                const stats = await callHostRpc('get_store_stats_ipc', {}, 5000);
                if (stats?.ok && Number.isFinite(Number(stats.productCount))) {
                    productCount = Number(stats.productCount);
                }
            } catch {}
            for (const g of client.guilds.cache.values()) {
                try {
                    const gs = loadGuildSettings(g.id);
                    const configured = gs.setupTemplateId || gs.paymentLogChannelId
                        || gs.walletPhone
                        || (Array.isArray(gs.roleShopItems) && gs.roleShopItems.length);
                    if (!configured) continue;
                    const result = await refreshStaleSystemPanels(g, {
                        settings: gs,
                        productCount,
                        forceKinds: ['shop_home', 'roleshop', 'control', 'testmode']
                    });
                    if (result?.refreshed?.length) {
                        console.log(`[panelRefresh] เซิร์ฟ ${g.id} รีเฟรชแผงหลังบอทเริ่ม ${result.refreshed.length} ใบ รุ่น ${BOT_VERSION}`);
                    }
                    for (const err of result?.errors || []) {
                        console.error('[panelRefresh]', g.id, err);
                    }
                } catch (err) {
                    console.error('[panelRefresh] รีเฟรชแผงหลังบอทเริ่มไม่สำเร็จ', g.id, err.message);
                }
            }
        })();

        // Throttled Server Stats Channel Counters (updates only existing named counter channels)
        const refreshStatsChannels = async () => {
            try {
                let totalOrders = 0;
                const ordRpc = await callHostRpc('get_store_stats_ipc', {}, 5000);
                if (ordRpc?.ok) totalOrders = Number(ordRpc.completedOrders || 0);
                for (const g of client.guilds.cache.values()) {
                    const me = g.members.me || await g.members.fetchMe().catch(() => null);
                    if (!me?.permissions?.has(PermissionFlagsBits.ManageChannels)) continue;
                    const memberName = polishApi?.formatStatsChannelName
                        ? polishApi.formatStatsChannelName('members', g.memberCount || 0)
                        : `👥 สมาชิก: ${Number(g.memberCount || 0).toLocaleString('en-US')}`;
                    const orderName = polishApi?.formatStatsChannelName
                        ? polishApi.formatStatsChannelName('orders', totalOrders)
                        : `🛒 ออเดอร์: ${Number(totalOrders).toLocaleString('en-US')}`;
                    for (const ch of g.channels.cache.values()) {
                        if (!ch || ch.type !== ChannelType.GuildVoice) continue;
                        if (ch.name.startsWith('👥 สมาชิก:') && ch.name !== memberName) {
                            await ch.setName(memberName, 'meovv Auto Stats').catch(() => null);
                        } else if (ch.name.startsWith('🛒 ออเดอร์:') && ch.name !== orderName) {
                            await ch.setName(orderName, 'meovv Auto Stats').catch(() => null);
                        }
                    }
                }
            } catch {}
        };
        setTimeout(() => refreshStatsChannels(), 15000);
        setInterval(() => refreshStatsChannels(), 10 * 60 * 1000);
    });

    client.on('guildCreate', g => {
        emitGuildsUpdate();
        if (withMembersIntent) syncGuildInvites(g).catch(() => null);
        autoSetupGuild(g).catch(err => {
            console.error('[autoSetup]', g.id, err.message);
            return ensureAdminAlertChannel(g, { reason: 'join' })
                .catch(alertErr => console.error('[adminAlert]', g.id, alertErr.message));
        });
    });
    client.on('guildDelete', () => emitGuildsUpdate());
    client.on('inviteCreate', inv => {
        if (!inv?.guild) return;
        const m = guildInvitesCache.get(inv.guild.id) || new Map();
        m.set(inv.code, { uses: inv.uses || 0, inviterId: inv.inviter?.id || '', inviterTag: inv.inviter?.tag || inv.inviter?.username || '' });
        guildInvitesCache.set(inv.guild.id, m);
    });
    client.on('inviteDelete', inv => {
        if (!inv?.guild) return;
        guildInvitesCache.get(inv.guild.id)?.delete(inv.code);
    });

    client.on('guildMemberAdd', async member => {
        try {
            const settings = loadGuildSettings(member.guild.id);
            // กัน raid: ประเมินอย่างเดียว ไม่เตะ/แบนเอง แจ้งทีมงานเมื่อเสี่ยงสูง
            try {
                const rpc = await callHostRpc('antiraid_ipc', {
                    kind: 'join', guildId: member.guild.id, userId: member.id,
                    accountCreatedAtMs: member.user.createdTimestamp,
                    username: member.user.username, hasAvatar: Boolean(member.user.avatar),
                    isBot: member.user.bot
                }, 4000);
                const r = rpc?.result;
                if (rpc?.ok && r && (r.action === 'alert_admin' || r.alert?.shouldAlert)) {
                    const logId = settings.automod?.logChannelId;
                    if (logId) {
                        const logCh = await member.guild.channels.fetch(logId).catch(() => null);
                        if (logCh?.isTextBased()) {
                            await logCh.send(`🐱 **meovv กัน raid** สมาชิกใหม่ <@${member.id}> คะแนนเสี่ยง ${r.riskScore}/100\n${(r.reasonsTh || []).join('\n')}\nยังไม่เตะหรือแบนเอง ทีมงานตรวจก่อนนะ`).catch(() => null);
                        }
                    }
                }
            } catch {}

            // Anti-Raid Account Age Check
            if ((settings.automod?.antiRaid || settings.automod?.antiRaidEnabled) && automodApi) {
                const raidCheck = automodApi.checkAntiRaidMember(member.user.createdTimestamp, {
                    ...settings.automod,
                    antiRaid: Boolean(settings.automod.antiRaid ?? settings.automod.antiRaidEnabled)
                });
                if (raidCheck.flagged) {
                    if (settings.automod.logChannelId) {
                        const logCh = await member.guild.channels.fetch(settings.automod.logChannelId).catch(() => null);
                        if (logCh && logCh.isTextBased()) {
                            const createdRel = polishApi?.toDiscordTimestamp
                                ? polishApi.toDiscordTimestamp(member.user.createdTimestamp, 'R')
                                : `${raidCheck.ageDays} วันที่แล้ว`;
                            await logCh.send({
                                embeds: [new EmbedBuilder()
                                    .setColor(0xf43f5e)
                                    .setAuthor({ name: 'SECURITY LOG · ระดับสูง' })
                                    .setTitle('🛡️ Anti-Raid ตรวจพบบัญชีสร้างใหม่ผิดปกติ')
                                    .addFields(
                                        { name: 'สมาชิก', value: `<@${member.id}> (${member.user.tag})`, inline: true },
                                        { name: 'อายุบัญชี', value: `**${raidCheck.ageDays} วัน** (${createdRel})`, inline: true },
                                        { name: 'จัดการยังไง', value: `**${settings.automod.antiRaidAction === 'kick' ? 'เตะออกอัตโนมัติ' : 'แจ้งทีมงานให้เช็ก'}**`, inline: false }
                                    )
                                    .setTimestamp()]
                            }).catch(() => null);
                        }
                    }
                    if (settings.automod.antiRaidAction === 'kick') {
                        await member.send(`🛡️ บัญชีของคุณเพิ่งสร้างใหม่ (${raidCheck.ageDays} วัน) เลยยังไม่ผ่านเงื่อนไข Anti-Raid ของเซิร์ฟเวอร์ **${member.guild.name}**`).catch(() => null);
                        await member.kick('meovv Anti-Raid Minimum Account Age').catch(() => null);
                        return;
                    }
                }
            }

            // Invite Tracker Attribution
            if (withMembersIntent) {
                try {
                    const prev = guildInvitesCache.get(member.guild.id) || new Map();
                    const fresh = await member.guild.invites.fetch().catch(() => null);
                    if (fresh) {
                        let used = null;
                        for (const inv of fresh.values()) {
                            const old = prev.get(inv.code);
                            if (old && inv.uses > old.uses) {
                                used = inv;
                                break;
                            }
                        }
                        const nextMap = new Map();
                        for (const inv of fresh.values()) {
                            nextMap.set(inv.code, { uses: inv.uses || 0, inviterId: inv.inviter?.id || '', inviterTag: inv.inviter?.tag || '' });
                        }
                        guildInvitesCache.set(member.guild.id, nextMap);
                        if (used?.inviter?.id && typeof process.send === 'function') {
                            process.send({
                                type: 'record_invite_ipc',
                                guildId: member.guild.id,
                                memberId: member.id,
                                inviterId: used.inviter.id,
                                inviterTag: used.inviter.tag || used.inviter.username || '',
                                inviteCode: used.code
                            });
                        }
                    }
                } catch {}
            }

            // ไม่แจกยศสมาชิกตอนเข้าเซิร์ฟเวอร์ สมาชิกต้องกดปุ่มยืนยันตัวตนเองก่อน
            if (settings.welcomeEnabled && settings.welcomeChannelId) {
                // กุญแจเซิร์ฟ+สมาชิกอย่างเดียว ไม่ผูกเวลาเข้า (เหตุการณ์ซ้ำอาจพก
                // เวลาต่างกันนิดเดียวจนเคยได้การ์ดสองใบเวลาเดียวกัน) เรียงคิว
                // ต่อคน และเช็กการ์ดใบล่าสุดในห้องเผื่อบอทอีกตัวโพสต์ไปก่อน
                await panelDedupeReady;
                const welcomeKey = panelDedupeApi
                    ? panelDedupeApi.welcomeCardKey(member.guild.id, member.id)
                    : `welcome:${member.guild.id}:${member.id}`;
                await withPanelLock(welcomeKey, async () => {
                    const now = Date.now();
                    for (const [key, at] of recentWelcomeCards) {
                        if (now - at > 10 * 60 * 1000) recentWelcomeCards.delete(key);
                    }
                    if (recentWelcomeCards.has(welcomeKey)) return;
                    const ch = await member.guild.channels.fetch(settings.welcomeChannelId).catch(() => null);
                    if (!ch || !ch.isTextBased()) return;
                    const recent = await ch.messages.fetch({ limit: 100 }).catch(() => null);
                    // เจอการ์ดใบล่าสุดของบอทที่ทักคนนี้เมื่อไม่นานมานี้
                    // ไม่ส่งใบใหม่ซ้อน และเก็บใบซ้ำให้เหลือใบล่าสุดใบเดียว
                    // การ์ดใบเก่าจากการเข้าเซิร์ฟครั้งก่อนไม่ขวางใบใหม่
                    const cleanup = recent && panelDedupeApi?.planWelcomeCardCleanup
                        ? panelDedupeApi.planWelcomeCardCleanup([...recent.values()], {
                            botUserId: client.user?.id || '', userId: member.id, nowMs: now
                        })
                        : { keeperId: '', deleteIds: [], cardCount: 0 };
                    recentWelcomeCards.set(welcomeKey, now);
                    if (cleanup.cardCount > 0) {
                        for (const duplicateId of cleanup.deleteIds) {
                            const duplicate = recent.get(duplicateId);
                            if (duplicate) await duplicate.delete().catch(() => null);
                        }
                        return;
                    }
                    const sent = await ch.send(buildWelcomePayload(member.user, member.guild, settings)).catch(() => null);
                    if (sent) {
                        // ส่งใบใหม่แล้วเก็บการ์ดใบเก่าของคนเดียวกันออก
                        // รวมใบรูปพังจากรุ่นก่อน เหลือใบที่เพิ่งส่งใบเดียว
                        await sweepWelcomeCardDuplicates(ch, client.user?.id || '', member.id)
                            .catch(() => 0);
                    }
                });
            }
        } catch {}
    });

    client.on('guildMemberRemove', member => {
        if (typeof process.send === 'function' && member?.guild?.id && member?.id) {
            process.send({ type: 'record_invite_leave_ipc', guildId: member.guild.id, memberId: member.id });
        }
        try {
            const settings = loadGuildSettings(member.guild.id);
            const logId = String(settings.automod?.logChannelId || '').trim();
            if (/^\d{15,22}$/.test(logId)) {
                member.guild.channels.fetch(logId).then(logCh => {
                    if (logCh && logCh.isTextBased()) {
                        logCh.send({
                            embeds: [new EmbedBuilder()
                                .setColor(0x94a3b8)
                                .setTitle('👋 สมาชิกออกจากเซิร์ฟเวอร์')
                                .setDescription(`<@${member.id}> (${member.user?.tag || member.id})`)
                                .setTimestamp()]
                        }).catch(() => null);
                    }
                }).catch(() => null);
            }
        } catch {}
    });

    client.on('messageDelete', async msg => {
        try {
            if (!msg?.guild || msg.author?.bot) return;
            const settings = loadGuildSettings(msg.guild.id);
            const logId = String(settings.automod?.logChannelId || '').trim();
            if (!/^\d{15,22}$/.test(logId)) return;
            const logCh = await msg.guild.channels.fetch(logId).catch(() => null);
            if (!logCh || !logCh.isTextBased()) return;
            const content = String(msg.content || '(ไม่มีข้อความ/เป็นรูปหรือไฟล์)').slice(0, 400);
            await logCh.send({
                embeds: [new EmbedBuilder()
                    .setColor(0xf97316)
                    .setTitle('🗑️ ลบข้อความ')
                    .addFields(
                        { name: 'ผู้ส่ง', value: msg.author ? `<@${msg.author.id}>` : 'ไม่ทราบ', inline: true },
                        { name: 'ห้อง', value: `<#${msg.channelId}>`, inline: true },
                        { name: 'เนื้อหา', value: `\`\`\`${content.replace(/```/g, "'''")}\`\`\`` }
                    )
                    .setTimestamp()]
            }).catch(() => null);
        } catch {}
    });

    client.on('messageUpdate', async (oldMsg, newMsg) => {
        try {
            if (!newMsg?.guild || newMsg.author?.bot) return;
            if (!oldMsg?.content || oldMsg.content === newMsg.content) return;
            const settings = loadGuildSettings(newMsg.guild.id);
            const logId = String(settings.automod?.logChannelId || '').trim();
            if (!/^\d{15,22}$/.test(logId)) return;
            const logCh = await newMsg.guild.channels.fetch(logId).catch(() => null);
            if (!logCh || !logCh.isTextBased()) return;
            await logCh.send({
                embeds: [new EmbedBuilder()
                    .setColor(0x38bdf8)
                    .setTitle('✏️ แก้ไขข้อความ')
                    .addFields(
                        { name: 'ผู้ส่ง', value: `<@${newMsg.author.id}>`, inline: true },
                        { name: 'ห้อง', value: `<#${newMsg.channelId}>`, inline: true },
                        { name: 'เดิม', value: `\`\`\`${String(oldMsg.content).slice(0, 260).replace(/```/g, "'''")}\`\`\`` },
                        { name: 'ใหม่', value: `\`\`\`${String(newMsg.content || '').slice(0, 260).replace(/```/g, "'''")}\`\`\`` }
                    )
                    .setTimestamp()]
            }).catch(() => null);
        } catch {}
    });

    client.on('guildMemberUpdate', async (oldMember, newMember) => {
        try {
            if (!newMember?.guild || newMember.user?.bot) return;
            const oldRoles = oldMember?.roles?.cache;
            const newRoles = newMember?.roles?.cache;
            if (!oldRoles || !newRoles) return;
            const added = [...newRoles.values()].filter(r => !oldRoles.has(r.id) && r.id !== newMember.guild.id);
            const removed = [...oldRoles.values()].filter(r => !newRoles.has(r.id) && r.id !== newMember.guild.id);
            if (!added.length && !removed.length) return;
            const settings = loadGuildSettings(newMember.guild.id);
            const logId = String(settings.automod?.logChannelId || '').trim();
            if (!/^\d{15,22}$/.test(logId)) return;
            const logCh = await newMember.guild.channels.fetch(logId).catch(() => null);
            if (!logCh || !logCh.isTextBased()) return;
            const dedupeKey = `${newMember.guild.id}:${newMember.id}:${added.map(r => r.id).join(',')}:${removed.map(r => r.id).join(',')}`;
            if (Date.now() - (recentRoleLogs.get(dedupeKey) || 0) < 10000) return;
            recentRoleLogs.set(dedupeKey, Date.now());
            if (recentRoleLogs.size > 500) recentRoleLogs.clear();
            const fields = [{ name: 'สมาชิก', value: `<@${newMember.id}>`, inline: true }];
            if (added.length) fields.push({ name: 'เพิ่มยศ', value: added.map(r => `<@&${r.id}>`).join(' ').slice(0, 500), inline: false });
            if (removed.length) fields.push({ name: 'ถอดยศ', value: removed.map(r => `<@&${r.id}>`).join(' ').slice(0, 500), inline: false });
            await logCh.send({
                embeds: [new EmbedBuilder()
                    .setColor(0xa855f7)
                    .setTitle('🏷️ เปลี่ยนแปลงยศสมาชิก')
                    .addFields(fields)
                    .setTimestamp()]
            }).catch(() => null);
        } catch {}
    });

    client.on('messageCreate', async msg => {
        try {
            if (!msg.guild || msg.author.bot) return;
            const settings = loadGuildSettings(msg.guild.id);
            const isStaff = Admin.isAdmin(msg.author.id)
                || msg.member?.permissions?.has(PermissionFlagsBits.Administrator)
                || msg.member?.permissions?.has(PermissionFlagsBits.ManageMessages);
            const isGuildOwner = msg.guild.ownerId === msg.author.id;
            // สิทธิ์แท็กหมู่ดูที่ห้องนี้เลย เพราะยศอาจมีสิทธิ์แต่ห้องปิดไว้
            const channelPerms = msg.member ? msg.channel.permissionsFor?.(msg.member) : null;
            const canMentionEveryone = Boolean(
                (channelPerms || msg.member?.permissions)
                    ?.has(PermissionFlagsBits.MentionEveryone)
            );
            const mentionsEveryone = Boolean(msg.mentions?.everyone);

            // กัน scam/honeypot/แท็กหมู่: antiRaid ตัดสิน enforcement ให้ชัด
            // (แท็กหมู่ไม่มีสิทธิ์ = ลบ+เตือน+log) ส่วนคะแนนเสี่ยงสูงมากก็ลบเหมือนเดิม
            // ไม่แบนหรือเตะใครเองทั้งสองทาง
            if (!isStaff && !isGuildOwner) {
                try {
                    const rpc = await callHostRpc('antiraid_ipc', {
                        kind: 'message', guildId: msg.guild.id, userId: msg.author.id,
                        channelId: msg.channelId, content: msg.content,
                        accountCreatedAtMs: msg.author.createdTimestamp,
                        username: msg.author.username, hasAvatar: Boolean(msg.author.avatar),
                        mentionCount: msg.mentions?.users?.size || 0,
                        mentionsEveryone, canMentionEveryone, isGuildOwner,
                        isAdmin: isStaff
                    }, 4000);
                    const r = rpc?.result;
                    const enforcement = r?.enforcement || {};
                    if (rpc?.ok && r && (enforcement.deleteMessage || r.riskScore >= 80)) {
                        await msg.delete().catch(() => null);
                        if (enforcement.warn || r.riskScore >= 80) {
                            const warnText = r.warningMessageTh
                                || `ข้อความนี้ดูเหมือนหลอกลวง ลบไว้ก่อนนะ`;
                            const warn = await msg.channel.send(`<@${msg.author.id}> ${warnText}`).catch(() => null);
                            if (warn) setTimeout(() => warn.delete().catch(() => null), 6000);
                        }
                        const logId = settings.automod?.logChannelId;
                        if (logId && (enforcement.log || r.riskScore >= 80)) {
                            const logCh = await msg.guild.channels.fetch(logId).catch(() => null);
                            if (logCh?.isTextBased()) {
                                const head = enforcement.deleteMessage
                                    ? '🐱 **meovv กันแท็กหมู่**'
                                    : '🐱 **meovv กัน scam**';
                                const detail = enforcement.reasonTh
                                    ? `${enforcement.reasonTh}\n${(r.reasonsTh || []).join('\n')}`
                                    : (r.reasonsTh || []).join('\n');
                                await logCh.send(`${head} <@${msg.author.id}> ใน <#${msg.channelId}> คะแนนเสี่ยง ${r.riskScore}/100\n${detail}\nลบข้อความและเตือนแล้ว ไม่ได้แบนหรือเตะ`).catch(() => null);
                            }
                        }
                        return;
                    }
                    // มีสิทธิ์แท็กหมู่ตามยศ: ไม่ลบ ไม่เตือน แค่บันทึกให้ทีมงานเห็น
                    if (rpc?.ok && r && enforcement.log && settings.automod?.logChannelId) {
                        const logCh = await msg.guild.channels.fetch(settings.automod.logChannelId).catch(() => null);
                        if (logCh?.isTextBased()) {
                            await logCh.send(`🐱 **meovv แท็กหมู่ตามสิทธิ์** <@${msg.author.id}> ใน <#${msg.channelId}>\n${enforcement.reasonTh || ''}`).catch(() => null);
                        }
                    }
                } catch {}
            }

            // Auto-Mod Check
            if (settings.automod?.enabled && !isStaff && automodApi) {
                const nowMs = Date.now();
                const spamKey = `${msg.guild.id}:${msg.author.id}`;
                const recent = (autoModSpamTracker.get(spamKey) || []).filter(ts => nowMs - ts <= 10000);
                // ส่งบริบทแท็กหมู่ไปด้วย กฎแท็กหมู่ใน automod เป็นชั้นสำรอง
                // เผื่อชั้น antiRaid ข้างบนพลาด (เช่น โฮสต์ตอบไม่ทัน)
                const modRes = automodApi.checkAutoModMessage(msg.content, settings.automod, recent, nowMs, {
                    mentionsEveryone, canMentionEveryone, isGuildOwner, isStaff
                });
                recent.push(nowMs);
                autoModSpamTracker.set(spamKey, recent.slice(-12));
                if (modRes.violation) {
                    await msg.delete().catch(() => null);
                    const warn = await msg.channel.send(`🛡️ <@${msg.author.id}> ข้อความถูกลบโดย Auto-Mod (${modRes.reason})`).catch(() => null);
                    if (warn) setTimeout(() => warn.delete().catch(() => null), 4500);
                    if (settings.automod.logChannelId) {
                        const logCh = await msg.guild.channels.fetch(settings.automod.logChannelId).catch(() => null);
                        if (logCh && logCh.isTextBased()) {
                            const meta = polishApi?.buildModLogMeta
                                ? polishApi.buildModLogMeta(modRes.reason)
                                : { color: 0xef4444, level: 'ปานกลาง', title: '🛡️ Auto-Mod ลบข้อความอัตโนมัติ' };
                            const snippet = polishApi?.sanitizeMessageSnippet
                                ? polishApi.sanitizeMessageSnippet(msg.content)
                                : String(msg.content || '').slice(0, 160);
                            await logCh.send({
                                embeds: [new EmbedBuilder()
                                    .setColor(meta.color)
                                    .setAuthor({ name: `MOD LOG · ระดับ${meta.level}` })
                                    .setTitle(meta.title)
                                    .addFields(
                                        { name: 'ผู้ส่ง', value: `<@${msg.author.id}>`, inline: true },
                                        { name: 'ห้อง', value: `<#${msg.channelId}>`, inline: true },
                                        { name: 'กฎที่ตรวจพบ', value: `**${modRes.reason}**`, inline: false },
                                        { name: 'ข้อความที่ลบ', value: `\`\`\`${snippet}\`\`\``, inline: false }
                                    )
                                    .setTimestamp()]
                            }).catch(() => null);
                        }
                    }
                    return;
                }
            }

            // XP & Leveling Check
            if (settings.leveling?.enabled) {
                const rpc = await callHostRpc('award_xp_ipc', {
                    guildId: msg.guild.id,
                    discordUserId: msg.author.id,
                    username: msg.author.tag || msg.author.username,
                    xpGain: Number(settings.leveling.xpPerMessage) || 15,
                    cooldownSec: Number(settings.leveling.cooldownSec) || 45
                }, 4000);
                const r = rpc?.result;
                if (rpc?.ok && r?.awarded && r?.levelUp) {
                    const roleRewards = Array.isArray(settings.leveling.roleRewards) ? settings.leveling.roleRewards : [];
                    const grantedRoleNames = [];
                    for (const rr of roleRewards) {
                        if (Number(rr.level) <= r.level && /^\d{15,22}$/.test(String(rr.roleId || ''))) {
                            const roleObj = msg.guild.roles.cache.get(rr.roleId) || await msg.guild.roles.fetch(rr.roleId).catch(() => null);
                            if (roleObj && msg.member && !msg.member.roles.cache.has(roleObj.id)) {
                                const guard = await checkGrantableRole(roleObj, msg.guild.id);
                                if (!guard.ok) {
                                    console.warn(`⛔ บล็อก XP Reward Role: ${guard.reason}`);
                                    continue;
                                }
                                const added = await msg.member.roles.add(roleObj, `meovv Level ${r.level} Reward`).catch(() => null);
                                if (added) grantedRoleNames.push(roleObj.name);
                            }
                        }
                    }
                    const announceChId = settings.leveling.announceChannelId || msg.channelId;
                    const targetCh = announceChId === msg.channelId
                        ? msg.channel
                        : await msg.guild.channels.fetch(announceChId).catch(() => msg.channel);
                    if (targetCh && targetCh.isTextBased()) {
                        await targetCh.send({
                            embeds: [new EmbedBuilder()
                                .setColor(getGuildEmbedColor(msg.guild.id))
                                .setTitle(`🎉 Level Up! ${msg.author.username} ขึ้นเลเวล ${r.level}`)
                                .setDescription(`<@${msg.author.id}> สะสม **${r.xp} XP** แล้ว!${grantedRoleNames.length ? `\n🎖️ ได้ยศรางวัล: **${grantedRoleNames.join(', ')}**` : ''}`)
                                .setTimestamp()]
                        }).catch(() => null);
                    }
                }
            }

            // Custom Guild Auto-Replies
            if (Array.isArray(settings.autoReplies) && settings.autoReplies.length && engagementApi?.matchAutoReply) {
                const matched = engagementApi.matchAutoReply(msg.content, settings.autoReplies);
                if (matched) {
                    const cdKey = `${msg.guild.id}:${msg.channelId}:${matched.id || matched.triggerText}`;
                    const lastHit = autoReplyCooldown.get(cdKey) || 0;
                    if (Date.now() - lastHit > 6000) {
                        autoReplyCooldown.set(cdKey, Date.now());
                        const replyBody = String(matched.responseText || '')
                            .replace(/\{user\}/gi, `<@${msg.author.id}>`)
                            .replace(/\{server\}/gi, msg.guild.name || 'Server')
                            .slice(0, 1800);
                        if (matched.useEmbed) {
                            await msg.reply({
                                embeds: [new EmbedBuilder()
                                    .setColor(getGuildEmbedColor(msg.guild.id))
                                    .setDescription(replyBody)],
                                allowedMentions: { repliedUser: false }
                            }).catch(() => null);
                        } else {
                            await msg.reply({
                                content: replyBody,
                                allowedMentions: { repliedUser: false }
                            }).catch(() => null);
                        }
                    }
                }
            }
        } catch {}
    });

    // บันทึกการกระทำแอดมินลงห้องแจ้งเตือน ใครกดอะไรเมื่อไร จะได้ย้อนดูได้
    // ไม่ใส่เบอร์รับเงิน/ข้อมูลลับลงบันทึกเด็ดขาด
    async function logAdminAction(guild, actor, text) {
        try {
            if (!guild) return;
            const settings = loadGuildSettings(guild.id);
            const logId = [settings.automod?.logChannelId, settings.paymentLogChannelId, settings.ticketLogChannelId]
                .find(id => /^\d{15,22}$/.test(String(id || '')) && guild.channels.cache.get(String(id)));
            const ch = logId
                ? await guild.channels.fetch(logId).catch(() => null)
                : (await ensureAdminAlertChannel(guild, { reason: 'admin-action' }).catch(() => null))?.channel;
            if (ch?.isTextBased()) {
                const who = actor?.id ? `<@${actor.id}> ` : '';
                const full = `🧾 **บันทึกแอดมิน** ${who}${text}`;
                for (let i = 0; i < full.length; i += 1900) {
                    await ch.send({ content: full.slice(i, i + 1900), allowedMentions: { parse: [] } }).catch(() => null);
                }
            }
        } catch {}
    }
    const recentRoleLogs = new Map();

    // แผงควบคุมเป็นทางหลัก คำสั่ง slash เป็นแค่ทางลัดเปิดแผงเดียวกัน
    // ทุกแผงมีปุ่มกลับไปแผงหลัก สถานะปัจจุบันโชว์ในแผงเสมอ ไม่ทำงานเงียบ ๆ
    function canManageGuildPanel(interaction) {
        return Admin.isAdmin(interaction.user.id)
            || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
            || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    }

    // ---------- ลบห้อง/ยศแบบดูก่อนลบ (กติกาเดียวกับเว็บ lib/guildCleanup.js) ----------
    // ปุ่มชุดนี้เฉพาะเจ้าของเซิร์ฟเวอร์หรือคนมีสิทธิ์ผู้ดูแล/จัดการเซิร์ฟเวอร์
    // ในเซิร์ฟนี้จริง เป็นแอดมินร้านอย่างเดียวไม่พอ
    let guildCleanupService = null;
    const cleanupPreviewItems = new Map(); // previewId -> รายการที่คนนั้นขอดูไว้
    const cleanupInFlight = new Set();
    async function cleanupApi() {
        await guildCleanupReady;
        if (guildCleanupApi && !guildCleanupService) {
            guildCleanupService = guildCleanupApi.createGuildCleanupService();
        }
        return guildCleanupApi;
    }
    function canDeleteGuildItems(interaction) {
        if (!interaction.guild) return false;
        return interaction.guild.ownerId === interaction.user.id
            || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
            || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    }
    async function actorCanDeleteInGuild(guild, actorId) {
        if (!guild || !/^\d{15,22}$/.test(String(actorId || ''))) return false;
        if (guild.ownerId === String(actorId)) return true;
        const member = guild.members.cache.get(String(actorId))
            || await guild.members.fetch(String(actorId)).catch(() => null);
        return Boolean(member && (member.permissions.has(PermissionFlagsBits.Administrator)
            || member.permissions.has(PermissionFlagsBits.ManageGuild)));
    }

    async function buildCleanupSnapshot(guild, { countMembers = true, evidenceIds = [] } = {}) {
        const [chCol, roleCol] = await Promise.all([
            guild.channels.fetch().catch(() => guild.channels.cache),
            guild.roles.fetch().catch(() => guild.roles.cache)
        ]);
        // นับคนถือยศให้ตรงก่อนบอกผลกระทบ นับไม่ได้ให้บอกว่าไม่รู้จำนวน
        // งานที่ไม่ต้องรู้จำนวนคน (สร้างห้อง/ยศใช้งาน เปิดแผง) ข้ามขั้นนี้เลย
        // ดึงสมาชิกทั้งเซิร์ฟเวอร์ทุกครั้งคือสาเหตุที่กดแล้วค้างจนหมดเวลา
        let membersKnown = countMembers
            && guild.members.cache.size >= (guild.memberCount || 0);
        if (countMembers && !membersKnown) {
            membersKnown = await Promise.race([
                guild.members.fetch()
                    .then(col => col.size >= (guild.memberCount || 0))
                    .catch(() => false),
                new Promise(resolve => setTimeout(() => resolve(false), 8000))
            ]);
        }
        const botMember = (await refreshBotPermissionState(guild)).me;
        const roleIds = new Set([...roleCol.values()].filter(Boolean).map(r => r.id));
        // สแกนข้อความคนเฉพาะห้องที่เลือกจะลบ ไม่สแกนทุกห้องในเซิร์ฟ
        // อ่านประวัติไม่ได้ถือว่าไม่รู้ว่ามีข้อความคนไหม ตัวตัดสินจะ
        // เตือนและให้ยืนยันสองชั้น ไม่ลบเงียบ ๆ จากรายการรวม
        const evidenceById = new Map();
        for (const id of [...new Set((evidenceIds || []).map(String))].slice(0, 50)) {
            const room = guild.channels.cache.get(id);
            if (!room?.isTextBased?.() || !room.messages?.fetch) continue;
            const seen = new Set();
            let humanCount = 0;
            let historyKnown = false;
            const pinned = await room.messages.fetchPinned?.().catch(() => null);
            if (pinned) {
                for (const message of pinned.values()) {
                    if (!message.author?.bot && !seen.has(String(message.id))) {
                        seen.add(String(message.id));
                        humanCount++;
                    }
                }
            }
            const batch = await room.messages.fetch({ limit: 100 }).catch(() => null);
            if (batch) {
                for (const message of batch.values()) {
                    if (!message.author?.bot && !seen.has(String(message.id))) {
                        seen.add(String(message.id));
                        humanCount++;
                    }
                }
                historyKnown = batch.size < 100;
            }
            evidenceById.set(id, {
                hasHumanMessage: humanCount > 0,
                humanMessageCount: humanCount,
                historyKnown,
                scanned: batch?.size || 0
            });
        }
        return {
            guildId: guild.id,
            guildName: guild.name,
            ownerId: guild.ownerId || '',
            systemChannelId: guild.systemChannelId || '',
            rulesChannelId: guild.rulesChannelId || '',
            publicUpdatesChannelId: guild.publicUpdatesChannelId || '',
            afkChannelId: guild.afkChannelId || '',
            bot: {
                id: client.user?.id || '',
                highestRolePosition: botMember?.roles?.highest?.position ?? null,
                roleIds: botMember ? [...botMember.roles.cache.keys()] : [],
                permissions: botMember?.permissions?.bitfield?.toString() ?? null
            },
            channels: [...chCol.values()].filter(Boolean).map(ch => ({
                id: ch.id,
                name: ch.name,
                type: ch.type,
                parentId: ch.parentId || '',
                topic: ch.topic || '',
                position: ch.rawPosition ?? 0,
                overwriteRoleIds: ch.permissionOverwrites?.cache
                    ? [...ch.permissionOverwrites.cache.keys()].filter(id => roleIds.has(id))
                    : [],
                hasBotOverwrite: roomHasBotOverwrite(ch, client.user?.id || ''),
                ...(evidenceById.get(ch.id) || {})
            })),
            roles: [...roleCol.values()].filter(Boolean).map(r => ({
                id: r.id,
                name: r.name,
                position: r.position,
                permissions: r.permissions.bitfield.toString(),
                managed: Boolean(r.managed),
                memberCount: membersKnown ? r.members.size : null,
                color: r.hexColor,
                mentionable: Boolean(r.mentionable)
            })),
            settings: loadGuildSettings(guild.id),
            setupRoomIds: loadBotLocalSettings(guild.id).setupRoomIds || {},
            setupCategoryIds: loadBotLocalSettings(guild.id).setupCategoryIds || {}
        };
    }

    async function deleteCleanupItemInGuild(guild, item, actorTag) {
        const reason = `meovv ลบห้อง/ยศโดย ${actorTag || 'แอดมินเซิร์ฟเวอร์'}`;
        if (item.kind === 'role') {
            const role = guild.roles.cache.get(item.id)
                || await guild.roles.fetch(item.id).catch(() => null);
            if (!role) {
                const err = new Error('Unknown Role');
                err.code = 10011;
                throw err;
            }
            await role.delete(reason);
            return;
        }
        const channel = guild.channels.cache.get(item.id)
            || await guild.channels.fetch(item.id).catch(() => null);
        if (!channel) {
            const err = new Error('Unknown Channel');
            err.code = 10003;
            throw err;
        }
        await channel.delete(reason);
    }

    // เปลี่ยนชื่อเก่าเป็นชื่อใช้งานจริง พร้อมอัปเดตหัวข้อเก่าในรอบเดียวกัน
    // ห้องชื่อปัจจุบันแล้วแต่หัวข้อยังเป็นคำเก่าก็แก้เฉพาะหัวข้อ ไม่แตะข้อความ
    async function renameCleanupItemInGuild(guild, item) {
        const reason = 'meovv เปลี่ยนชื่อเก่าเป็นชื่อใช้งานจริง';
        if (item.kind === 'role') {
            const role = guild.roles.cache.get(item.id)
                || await guild.roles.fetch(item.id).catch(() => null);
            if (!role) { const err = new Error('Unknown Role'); err.code = 10011; throw err; }
            if (role.name !== item.toName) await role.setName(item.toName, reason);
            return;
        }
        const channel = guild.channels.cache.get(item.id)
            || await guild.channels.fetch(item.id).catch(() => null);
        if (!channel) { const err = new Error('Unknown Channel'); err.code = 10003; throw err; }
        if (channel.name !== item.toName) await channel.setName(item.toName, reason);
        if (item.toTopic && channel.setTopic
            && String(channel.topic || '') !== item.toTopic) {
            await channel.setTopic(item.toTopic, reason);
        }
    }

    // บันทึกสองที่: audit log บนเว็บกับห้องแจ้งเตือนแอดมินในเซิร์ฟ
    // ลบจากเว็บ เว็บบันทึก audit เองแล้ว บอทส่งเข้าห้องแจ้งเตือนอย่างเดียว
    // จะได้ไม่บันทึกซ้ำสองแถว แต่ทีมงานใน Discord เห็นทุกครั้งที่ลบ
    async function auditCleanupFromBot(guild, actor, entry, { alertOnly = false } = {}) {
        if (!alertOnly) {
            await callHostRpc('guild_cleanup_audit_ipc', {
                guildId: guild.id,
                actorId: actor?.id || '',
                actorTag: actor?.tag || '',
                action: entry.action,
                summary: entry.summary
            }, 5000).catch(() => null);
        }
        await logAdminAction(guild, actor?.id ? { id: actor.id } : null, entry.summary).catch(() => null);
    }

    // ลบจากเว็บ (เว็บตรวจ preview/ยืนยันมาแล้ว) หรือย้อนกลับของที่สร้าง
    // บอทยังตรวจสิทธิ์คนสั่ง สิทธิ์บอท และของห้ามลบจากสภาพล่าสุดเอง
    async function runCleanupDelete(guild, items, actor, { auditHere = false, alertOnly = false } = {}) {
        const api = await cleanupApi();
        if (!api) return { ok: false, error: 'ตัวลบห้อง/ยศยังโหลดไม่เสร็จ ลองใหม่' };
        const snapshot = await buildCleanupSnapshot(guild, {
            evidenceIds: (items || []).map(item => item?.id)
        });
        const service = api.createGuildCleanupService();
        const preview = service.preview(snapshot, items, { actorId: actor?.id || '' });
        if (!preview.ok) return preview;
        return api.executeCleanup({
            service,
            snapshot,
            items,
            actor: actor ? { ...actor, canManageGuild: true } : null,
            confirmation: {
                previewId: preview.previewId,
                confirmCode: preview.confirmCode,
                doubleConfirmed: true,
                confirmMembers: true,
                confirmHumanMessages: true
            },
            deleteItem: item => deleteCleanupItemInGuild(guild, item, actor?.tag),
            audit: auditHere ? entry => auditCleanupFromBot(guild, actor, entry, { alertOnly }) : null
        });
    }

    // สร้างห้องใช้งาน/ยศใช้งานเรียงคิวต่อเซิร์ฟเวอร์และชนิด กดพร้อมกันจากเว็บ
    // กับปุ่มใน Discord ก็สร้างได้ชิ้นเดียว อีกทางใช้ของเดิมที่เพิ่งสร้าง
    const testResourceLocks = new Map();
    function createTestResourceInGuild(guild, kind, actor, options = {}) {
        const lockKey = `${guild?.id || ''}:${kind === 'role' ? 'role' : 'channel'}`;
        const previous = testResourceLocks.get(lockKey) || Promise.resolve();
        const run = previous.catch(() => null)
            .then(() => createTestResourceInGuildInner(guild, kind, actor, options));
        testResourceLocks.set(lockKey, run);
        run.finally(() => {
            if (testResourceLocks.get(lockKey) === run) testResourceLocks.delete(lockKey);
        }).catch(() => null);
        return run;
    }
    async function createTestResourceInGuildInner(guild, kind, actor, { auditHere = false, alertOnly = false } = {}) {
        const api = await cleanupApi();
        if (!api) return { ok: false, error: 'ตัวลบห้อง/ยศยังโหลดไม่เสร็จ ลองใหม่' };
        const snapshot = await buildCleanupSnapshot(guild, { countMembers: false });
        return api.ensureTestResource({
            snapshot,
            kind,
            actor: actor ? { ...actor, canManageGuild: true } : null,
            renameItem: item => renameCleanupItemInGuild(guild, item),
            createItem: async (item) => {
                const reason = `meovv สร้างห้อง/ยศใช้งานโดย ${actor?.tag || 'แอดมินเซิร์ฟเวอร์'}`;
                if (item.kind === 'role') {
                    const role = await guild.roles.create({
                        name: item.name, permissions: [], mentionable: false, reason
                    });
                    return { id: role.id, name: role.name };
                }
                const channel = await guild.channels.create({
                    name: item.name, type: ChannelType.GuildText, topic: item.topic, reason
                });
                return { id: channel.id, name: channel.name };
            },
            audit: auditHere ? entry => auditCleanupFromBot(guild, actor, entry, { alertOnly }) : null
        });
    }

    // เปลี่ยนชื่อห้อง/ยศชื่อเก่าที่พิสูจน์ได้ว่าเป็นของระบบให้เป็นชื่อใช้งาน
    // เรียกตอนตั้งค่าทั้งหมด ตอนวางแผง และตอนสร้างห้อง/ยศใช้งาน
    // ไม่มีชื่อเก่าในแคชก็จบเลย ไม่ดึงข้อมูลเพิ่มให้ช้า
    // หลักฐานเพิ่มจากชั้นบอท: บันทึกการสร้างว่าบอทเป็นคนสร้าง และประวัติห้อง
    // ห้อง/ยศที่คนสร้างเองพิสูจน์ไม่ได้ ไม่แตะเลย เปลี่ยนชื่อไม่ลบข้อความ
    // หรือคนถือยศ และไม่บันทึกแอดมินจากตรงนี้กันวงวนกับห้องแจ้งเตือน
    const legacyRenameLocks = new Map();
    function renameLegacySystemNames(guild) {
        const lockKey = String(guild?.id || '');
        if (!lockKey) return Promise.resolve({ renamed: [], skipped: [], errors: [] });
        const previous = legacyRenameLocks.get(lockKey) || Promise.resolve();
        const run = previous.catch(() => null)
            .then(() => renameLegacySystemNamesInner(guild));
        legacyRenameLocks.set(lockKey, run);
        run.finally(() => {
            if (legacyRenameLocks.get(lockKey) === run) legacyRenameLocks.delete(lockKey);
        }).catch(() => null);
        return run;
    }
    async function renameLegacySystemNamesInner(guild) {
        const empty = { renamed: [], skipped: [], errors: [] };
        const api = await cleanupApi();
        if (!api?.planLegacyNameRenames || !guild?.channels?.cache) return empty;
        // ชื่อเก่าแต่งไว้แบบไหนก็ต้องเจอ เดิมเช็กเฉพาะชื่อเป๊ะเดิม
        // ห้องชื่อมีคำว่าทดสอบแบบอื่นเลยไม่เคยถูกเปลี่ยนชื่อสักรอบ
        const hasLegacy = [...guild.channels.cache.values()]
            .some(c => String(c.name || '').includes('ทดสอบ')
                || String(c.topic || '') === (api.LEGACY_TEST_CHANNEL_TOPIC || ''))
            || [...guild.roles.cache.values()]
                .some(r => String(r.name || '').includes('ทดสอบ'));
        if (!hasLegacy) return empty;
        const snapshot = await buildCleanupSnapshot(guild, { countMembers: false });
        // ประวัติห้องชื่อเก่า: มีแผง/ข้อความของบอทไหม มีข้อความคนไหม
        for (const entry of snapshot.channels) {
            if (!String(entry.name || '').includes('ทดสอบ')) continue;
            const room = guild.channels.cache.get(entry.id);
            if (!room?.isTextBased?.()) continue;
            const evidence = await setupRoomEvidence(room, []).catch(() => null);
            if (evidence) {
                entry.hasBotPanel = evidence.hasBotPanel;
                entry.hasHumanMessage = evidence.hasHumanMessage;
                entry.historyKnown = evidence.historyKnown;
                entry.scanned = evidence.scanned;
            }
        }
        // บันทึกการสร้างของ Discord: บอทเป็นคนสร้างชิ้นนั้นเองไหม
        // อ่านบันทึกไม่ได้ (ไม่มีสิทธิ์ดูบันทึก) ก็ใช้หลักฐานอื่นต่อ ไม่พังทั้งงาน
        if (typeof guild.fetchAuditLogs === 'function') {
            for (const [type, list] of [
                [AuditLogEvent.ChannelCreate, snapshot.channels],
                [AuditLogEvent.RoleCreate, snapshot.roles]
            ]) {
                const logs = await guild.fetchAuditLogs({ type, limit: 100 }).catch(() => null);
                if (!logs?.entries) continue;
                for (const entry of logs.entries.values()) {
                    if (String(entry.executorId || '') !== String(client.user?.id || '')) continue;
                    const target = list.find(item => String(item.id) === String(entry.targetId || ''));
                    if (target) target.createdByBot = true;
                }
            }
        }
        const plan = api.planLegacyNameRenames(snapshot);
        const out = await api.executeLegacyNameRenames(plan, {
            renameItem: item => renameCleanupItemInGuild(guild, item)
        });
        const lineOf = item => item.kind === 'role'
            ? `ยศ <@&${item.id}> เปลี่ยนชื่อเป็น "${item.toName}" แล้ว คนถือยศอยู่ครบ`
            : `ห้อง <#${item.id}> เปลี่ยนชื่อเป็น "${item.toName}" แล้ว ข้อความในห้องอยู่ครบ`;
        return {
            renamed: out.renamed.map(lineOf),
            skipped: out.skipped.map(item =>
                `${item.kind === 'role' ? 'ยศ' : 'ห้อง'} "${item.name}" เก็บชื่อเดิมไว้: ${item.reasonTh}`),
            errors: out.errors.map(item =>
                `${item.kind === 'role' ? 'ยศ' : 'ห้อง'} "${item.fromName}" เปลี่ยนชื่อไม่ได้: ${item.error}`)
        };
    }

    async function cleanupPanelPayload(interaction) {
        const api = await cleanupApi();
        const guild = interaction.guild;
        const snapshot = await buildCleanupSnapshot(guild, { countMembers: false });
        const testRoom = api?.findTestResource(snapshot, 'channel');
        const testRole = api?.findTestResource(snapshot, 'role');
        const roomCount = snapshot.channels.filter(c => c.type !== ChannelType.GuildCategory).length;
        const embed = new EmbedBuilder()
            .setColor(getGuildEmbedColor(guild.id))
            .setTitle('🗑️ ลบห้อง / ลบยศ')
            .setDescription([
                'เลือกห้องหรือยศจากเมนูด้านล่าง จะบอกก่อนว่าของชิ้นนั้นใช้อยู่ตรงไหน ลบแล้วอะไรหาย ค่อยกดยืนยัน',
                '',
                `ตอนนี้มีห้อง ${roomCount} ห้อง ยศ ${snapshot.roles.length} ยศ`,
                `ห้องใช้งาน: ${testRoom ? `<#${testRoom.id}> มีอยู่แล้ว` : 'ยังไม่มี กดสร้างด้านล่างได้เลย'}`,
                `ยศใช้งาน: ${testRole ? `<@&${testRole.id}> มีอยู่แล้ว` : 'ยังไม่มี กดสร้างด้านล่างได้เลย'}`,
                '',
                'ลบไม่ได้เด็ดขาด: ห้องสุดท้าย, @everyone, ยศผู้ดูแล, ยศจัดการเซิร์ฟเวอร์, ยศสูงกว่าหรือเท่ายศบอท และยศของบอทเอง',
                'ห้องระบบสำคัญจะเตือนแรงและให้ยืนยันสองชั้น ยศมีคนถืออยู่จะบอกจำนวนคนก่อนลบ'
            ].join('\n'))
            .setFooter({ text: `เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินที่จัดการเซิร์ฟเวอร์นี้ได้ · ${ANIMATED_EMOJI_CREDIT_TH}` })
            .setImage(ANIMATED_HEADER_URLS.cleanup)
            .setThumbnail(panelThumbnailUrl());
        return {
            embeds: [embed],
            components: [
                new ActionRowBuilder().addComponents(
                    new ChannelSelectMenuBuilder()
                        .setCustomId('gc:pick_channel')
                        .setPlaceholder('เลือกห้องหรือหมวดหมู่ที่จะลบ...')
                        .setChannelTypes(
                            ChannelType.GuildText, ChannelType.GuildAnnouncement,
                            ChannelType.GuildVoice, ChannelType.GuildStageVoice,
                            ChannelType.GuildForum, ChannelType.GuildCategory
                        )
                ),
                new ActionRowBuilder().addComponents(
                    new RoleSelectMenuBuilder()
                        .setCustomId('gc:pick_role')
                        .setPlaceholder('เลือกยศที่จะลบ...')
                ),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('gc:test_create_channel').setLabel('สร้างห้องใช้งาน').setEmoji('🧪').setStyle(ButtonStyle.Success),
                    new ButtonBuilder().setCustomId('gc:test_create_role').setLabel('สร้างยศใช้งาน').setEmoji('🧪').setStyle(ButtonStyle.Success),
                    new ButtonBuilder().setCustomId('gc:test_delete_channel').setLabel('ลบห้องใช้งาน').setEmoji(animatedButtonEmoji(guild, 'x', '🗑️')).setStyle(ButtonStyle.Danger),
                    new ButtonBuilder().setCustomId('gc:test_delete_role').setLabel('ลบยศใช้งาน').setEmoji(animatedButtonEmoji(guild, 'x', '🗑️')).setStyle(ButtonStyle.Danger)
                ),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('gc:open').setLabel('รีเฟรช').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder().setCustomId('meovv_panel_back').setLabel('กลับแผงหลัก').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
                )
            ]
        };
    }

    function cleanupPreviewPayload(interaction, api, preview) {
        const lines = api.buildPreviewLines(preview);
        const embed = new EmbedBuilder()
            .setColor(preview.blockedCount && !preview.deletableCount ? 0xef4444 : 0xf59e0b)
            .setTitle(preview.deletableCount ? 'ดูก่อนลบจริง' : 'รายการนี้ลบไม่ได้')
            .setDescription(lines.join('\n').slice(0, 3900))
            .setFooter({ text: 'รายการนี้หมดอายุใน 5 นาที คนที่ขอดูเป็นคนกดยืนยันเอง' });
        const buttons = [];
        if (preview.deletableCount) {
            const label = preview.requiresMemberAck
                ? `ยืนยันลบ (${preview.memberAckText})`.slice(0, 80)
                : preview.requiresDoubleConfirm ? 'เข้าใจแล้ว ไปยืนยันชั้นสุดท้าย' : 'ยืนยันลบ';
            buttons.push(new ButtonBuilder()
                .setCustomId(api.cleanupButtonId('confirm', preview))
                .setLabel(label)
                .setStyle(ButtonStyle.Danger));
        }
        buttons.push(new ButtonBuilder()
            .setCustomId('gc:cancel').setLabel('ยกเลิก กลับไปเลือกใหม่').setStyle(ButtonStyle.Secondary));
        return { embeds: [embed], components: [new ActionRowBuilder().addComponents(...buttons)] };
    }

    async function showCleanupPreview(interaction, items) {
        const api = await cleanupApi();
        if (!api) {
            return interaction.reply({ content: 'ตัวลบห้อง/ยศยังโหลดไม่เสร็จ ลองใหม่', flags: MessageFlags.Ephemeral });
        }
        const snapshot = await buildCleanupSnapshot(interaction.guild, {
            evidenceIds: (items || []).map(item => item?.id)
        });
        const preview = api && guildCleanupService.preview(snapshot, items, { actorId: interaction.user.id });
        if (!preview.ok) {
            return interaction.reply({ content: preview.error, flags: MessageFlags.Ephemeral });
        }
        cleanupPreviewItems.set(preview.previewId, {
            guildId: interaction.guildId,
            actorId: interaction.user.id,
            items,
            requiresDoubleConfirm: preview.requiresDoubleConfirm,
            requiresMemberAck: preview.requiresMemberAck,
            memberAckText: preview.memberAckText,
            requiresHumanAck: preview.requiresHumanAck,
            humanAckText: preview.humanAckText,
            names: preview.items.filter(i => i.exists).map(i => i.name)
        });
        if (cleanupPreviewItems.size > 200) {
            cleanupPreviewItems.delete(cleanupPreviewItems.keys().next().value);
        }
        const payload = cleanupPreviewPayload(interaction, api, preview);
        return interaction.message
            ? interaction.update(payload)
            : interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    }

    async function handleCleanupInteraction(interaction) {
        const api = await cleanupApi();
        const parsed = api?.parseCleanupButton(interaction.customId);
        if (!parsed) return false;
        if (!canDeleteGuildItems(interaction)) {
            await interaction.reply({
                content: 'ลบห้องหรือยศได้เฉพาะเจ้าของเซิร์ฟเวอร์หรือคนที่มีสิทธิ์ผู้ดูแล/จัดการเซิร์ฟเวอร์ในเซิร์ฟนี้',
                flags: MessageFlags.Ephemeral
            });
            return true;
        }
        const guild = interaction.guild;
        const actor = {
            id: interaction.user.id,
            tag: interaction.user.tag || interaction.user.username,
            canManageGuild: true
        };

        if (parsed.action === 'open' || parsed.action === 'cancel' || parsed.action === 'back') {
            const payload = await cleanupPanelPayload(interaction);
            if (interaction.message) await interaction.update(payload);
            else await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
            return true;
        }

        if (parsed.action === 'pick_channel' || parsed.action === 'pick_role') {
            const pickedId = String(interaction.values?.[0] || '');
            if (!/^\d{15,22}$/.test(pickedId)) {
                await interaction.reply({ content: 'เลือกไม่ถูกต้อง ลองเลือกอีกครั้ง', flags: MessageFlags.Ephemeral });
                return true;
            }
            let kind = parsed.action === 'pick_role' ? 'role' : 'channel';
            if (kind === 'channel') {
                const channel = guild.channels.cache.get(pickedId)
                    || await guild.channels.fetch(pickedId).catch(() => null);
                if (channel?.type === ChannelType.GuildCategory) kind = 'category';
            }
            await showCleanupPreview(interaction, [{ kind, id: pickedId }]);
            return true;
        }

        if (parsed.action === 'test_create_channel' || parsed.action === 'test_create_role') {
            const kind = parsed.action.endsWith('role') ? 'role' : 'channel';
            await interaction.deferUpdate();
            const out = await createTestResourceInGuild(guild, kind, actor, { auditHere: true });
            const payload = await cleanupPanelPayload(interaction);
            const note = !out.ok ? `❌ ${out.error}`
                : out.created
                    ? (kind === 'role' ? `✅ สร้างยศใช้งาน <@&${out.resource.id}> แล้ว ลบจากปุ่มด้านล่างได้เลย` : `✅ สร้างห้องใช้งาน <#${out.resource.id}> แล้ว ลบจากปุ่มด้านล่างได้เลย`)
                    : out.renamed
                        ? (kind === 'role' ? `เปลี่ยนชื่อยศเก่าเป็นยศใช้งาน <@&${out.resource.id}> ให้แล้ว คนถือยศอยู่ครบ ไม่สร้างซ้ำ` : `เปลี่ยนชื่อห้องเก่าเป็นห้องใช้งาน <#${out.resource.id}> ให้แล้ว ข้อความในห้องอยู่ครบ ไม่สร้างซ้ำ`)
                        : (kind === 'role' ? `ยศใช้งาน <@&${out.resource.id}> มีอยู่แล้ว ไม่สร้างซ้ำ` : `ห้องใช้งาน <#${out.resource.id}> มีอยู่แล้ว ไม่สร้างซ้ำ`);
            payload.embeds[0].setDescription(`${note}\n\n${payload.embeds[0].data.description}`);
            await interaction.editReply(payload);
            return true;
        }

        if (parsed.action === 'test_delete_channel' || parsed.action === 'test_delete_role') {
            const kind = parsed.action.endsWith('role') ? 'role' : 'channel';
            const snapshot = await buildCleanupSnapshot(guild, { countMembers: false });
            const found = api.findTestResource(snapshot, kind);
            if (!found) {
                const payload = await cleanupPanelPayload(interaction);
                payload.embeds[0].setDescription(
                    `${kind === 'role' ? 'ยศใช้งาน' : 'ห้องใช้งาน'}ไม่มีอยู่แล้ว กดสร้างใหม่ด้านล่างได้เลย\n\n${payload.embeds[0].data.description}`);
                if (interaction.message) await interaction.update(payload);
                else await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
                return true;
            }
            await showCleanupPreview(interaction, [{ kind: found.kind, id: found.id }]);
            return true;
        }

        if (parsed.action === 'confirm' || parsed.action === 'confirm2') {
            const stored = cleanupPreviewItems.get(parsed.previewId);
            if (!stored || stored.guildId !== interaction.guildId || stored.actorId !== interaction.user.id) {
                await interaction.reply({
                    content: 'รายการนี้หมดอายุหรือเป็นของคนอื่น กดเลือกห้องหรือยศใหม่',
                    flags: MessageFlags.Ephemeral
                });
                return true;
            }
            // ชั้นแรกของของสำคัญ: เตือนซ้ำให้เห็นชัดก่อนกดชั้นสุดท้าย
            if (parsed.action === 'confirm' && stored.requiresDoubleConfirm) {
                const embed = new EmbedBuilder()
                    .setColor(0xef4444)
                    .setTitle('⚠️ ยืนยันชั้นสุดท้าย')
                    .setDescription([
                        `กำลังจะลบ: ${stored.names.join(', ')}`,
                        stored.memberAckText ? `ยศมีคนใช้อยู่: ${stored.memberAckText} ลบแล้วยศหายจากตัวทุกคนทันที` : '',
                        stored.humanAckText ? `ข้อความของสมาชิก: ${stored.humanAckText} ลบแล้วกู้คืนไม่ได้` : '',
                        'ห้องระบบสำคัญลบแล้วระบบที่ผูกไว้จะหยุดทำงานจนกว่าจะตั้งห้องใหม่แทน ข้อความในห้องกู้คืนไม่ได้',
                        'แน่ใจจริง ๆ ค่อยกดปุ่มแดงด้านล่าง'
                    ].filter(Boolean).join('\n'));
                await interaction.update({
                    embeds: [embed],
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId(api.cleanupButtonId('confirm2', parsed))
                            .setLabel('ยืนยันลบจริง ๆ')
                            .setStyle(ButtonStyle.Danger),
                        new ButtonBuilder()
                            .setCustomId('gc:cancel').setLabel('ยกเลิก').setStyle(ButtonStyle.Secondary)
                    )]
                });
                return true;
            }
            const lockKey = `${interaction.guildId}:${parsed.previewId}`;
            if (cleanupInFlight.has(lockKey)) {
                await interaction.reply({ content: 'กำลังลบอยู่ รอสักครู่', flags: MessageFlags.Ephemeral });
                return true;
            }
            cleanupInFlight.add(lockKey);
            try {
                await interaction.deferUpdate();
                const snapshot = await buildCleanupSnapshot(guild, {
                    evidenceIds: (stored.items || []).map(item => item?.id)
                });
                const result = await api.executeCleanup({
                    service: guildCleanupService,
                    snapshot,
                    items: stored.items,
                    actor,
                    confirmation: {
                        previewId: parsed.previewId,
                        confirmCode: parsed.confirmCode,
                        doubleConfirmed: parsed.action === 'confirm2' || !stored.requiresDoubleConfirm,
                        confirmMembers: true,
                        confirmHumanMessages: true
                    },
                    deleteItem: item => deleteCleanupItemInGuild(guild, item, actor.tag),
                    audit: entry => auditCleanupFromBot(guild, actor, entry)
                });
                const lines = !result.ok
                    ? [`❌ ${result.error}`]
                    : [
                        ...result.deleted.map(d => d.kind === 'role' ? `✅ ลบยศ "${d.name}" แล้ว` : `✅ ลบห้อง #${d.name} แล้ว`),
                        ...result.alreadyGone.map(d => `${d.kind === 'role' ? `ยศ "${d.name}"` : `ห้อง #${d.name}`} ไม่มีอยู่แล้ว ไม่ต้องลบซ้ำ`),
                        ...result.skipped.map(d => `⛔ ข้าม "${d.name}": ${d.reason}`),
                        ...result.errors.map(d => `❌ ลบ "${d.name}" ไม่สำเร็จ: ${d.error}`)
                    ];
                const embed = new EmbedBuilder()
                    .setColor(result.ok && !result.errors.length ? 0x22c55e : 0xef4444)
                    .setTitle('ผลการลบ')
                    .setDescription(lines.join('\n').slice(0, 3900) || 'ไม่มีรายการที่ลบ');
                await interaction.editReply({
                    embeds: [embed],
                    components: [
                        new ActionRowBuilder().addComponents(
                            new ButtonBuilder().setCustomId('gc:open').setLabel('ลบอย่างอื่นต่อ').setEmoji('🗑️').setStyle(ButtonStyle.Primary),
                            new ButtonBuilder().setCustomId('gc:test_create_channel').setLabel('สร้างห้องใช้งาน').setEmoji('🧪').setStyle(ButtonStyle.Success),
                            new ButtonBuilder().setCustomId('gc:test_create_role').setLabel('สร้างยศใช้งาน').setEmoji('🧪').setStyle(ButtonStyle.Success)
                        ),
                        new ActionRowBuilder().addComponents(
                            new ButtonBuilder().setCustomId('meovv_panel_back').setLabel('กลับแผงหลัก').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
                        )
                    ]
                }).catch(() => null);
            } finally {
                cleanupInFlight.delete(lockKey);
            }
            return true;
        }
        return true;
    }


    // หาห้องระบบจากรหัสที่บอทบันทึกไว้ เครื่องหมายเก่าในหัวข้อ หรือชื่อห้องมาตรฐาน
    // รองรับทั้งห้องรุ่นเก่า (หัวข้อมีรหัสระบบ) และรุ่นใหม่ (หัวข้อไทยล้วน)
    function findSetupRoom(guild, key) {
        if (!guild?.channels?.cache) return null;
        const storedId = loadBotLocalSettings(guild.id).setupRoomIds?.[key];
        if (storedId && guild.channels.cache.get(storedId)) return guild.channels.cache.get(storedId);
        const byMarker = guild.channels.cache.find(c => String(c.topic || '').includes(`meovv:auto:${key}`));
        if (byMarker) return byMarker;
        if (onboardingApi?.setupRoomKeyFromChannel) {
            return guild.channels.cache.find(c => onboardingApi.setupRoomKeyFromChannel(c) === key) || null;
        }
        return null;
    }

    // ห้องแจ้งเตือนแอดมินตั้งให้เอง: บอทเข้าเซิร์ฟเวอร์ กดตั้งค่า หรือจะส่ง
    // ยอดขายครั้งแรกแล้วไม่มีห้อง ใช้ห้องเดิมก่อนเสมอ ไม่สร้างซ้ำ ไม่ต้องพิมพ์
    // คำสั่ง ห้องที่แอดมินเลือกเองไว้แล้วใช้ห้องนั้นต่อ ไม่ย้าย ไม่ทับค่าเดิม
    // เติมเฉพาะช่องที่ยังว่างหรือชี้ไปห้องที่หายไปแล้ว
    const adminAlertLocks = new Map();
    function ensureAdminAlertChannel(guild, { reason = '' } = {}) {
        const lockKey = String(guild?.id || '');
        const previous = adminAlertLocks.get(lockKey) || Promise.resolve();
        const run = previous.catch(() => null)
            .then(() => ensureAdminAlertChannelInner(guild, reason));
        adminAlertLocks.set(lockKey, run);
        run.finally(() => {
            if (adminAlertLocks.get(lockKey) === run) adminAlertLocks.delete(lockKey);
        }).catch(() => null);
        return run;
    }
    function channelSnapshotForPlan(guild) {
        return [...guild.channels.cache.values()].map(c => {
            const everyone = c.permissionOverwrites?.cache?.get(guild.id);
            return {
                id: c.id, name: c.name, topic: c.topic || '', type: c.type,
                parentId: c.parentId || '', position: c.rawPosition,
                isPrivate: Boolean(everyone?.deny?.has(PermissionFlagsBits.ViewChannel))
            };
        });
    }
    async function ensureAdminAlertChannelInner(guild, reason = '') {
        if (!guild?.channels?.cache) throw new Error('ไม่พบเซิร์ฟเวอร์สำหรับตั้งห้องแจ้งเตือน');
        await discordSyncReady;
        const settings = loadGuildSettings(guild.id);
        const local = loadBotLocalSettings(guild.id);
        const snapshot = channelSnapshotForPlan(guild);
        const roomDef = discordSyncApi?.ADMIN_ALERT_ROOM
            || { key: 'alerts', name: '🔔・แจ้งเตือนระบบ', topic: 'ออเดอร์ เหตุการณ์ และกัน raid' };
        const plan = discordSyncApi?.planAdminAlertChannel
            ? discordSyncApi.planAdminAlertChannel({
                settings,
                storedAlertId: local.setupRoomIds?.alerts || local.adminAlertChannelId || '',
                channels: snapshot
            })
            : { action: 'create', channelId: '', source: 'create', isSystemRoom: true, patch: {} };
        let channel = plan.action === 'reuse' ? guild.channels.cache.get(plan.channelId) : null;
        let created = false;
        let patch = plan.patch || {};
        if (!channel) {
            const staffRole = resolveStaffRole(guild, settings);
            const memberRole = guild.roles.cache.get(settings.autoRoleId) || staffRole;
            if (staffRole) {
                channel = await ensureSetupRoom(guild, {
                    key: 'alerts', name: roomDef.name, visibility: 'staff', topic: roomDef.topic
                }, memberRole, staffRole);
            } else {
                channel = await guild.channels.create({
                    name: roomDef.name, type: ChannelType.GuildText, topic: roomDef.topic,
                    permissionOverwrites: [
                        { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
                        { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }
                    ],
                    reason: 'meovv ห้องแจ้งเตือนแอดมินอัตโนมัติ'
                });
            }
            created = !snapshot.some(c => String(c.id) === String(channel.id));
            patch = discordSyncApi?.adminAlertSettingsPatch
                ? discordSyncApi.adminAlertSettingsPatch(settings, channel.id, snapshot)
                : { paymentLogChannelId: channel.id, ticketLogChannelId: channel.id };
        }
        // ห้องระบบของเราเองต้องเห็นเฉพาะทีมงาน ยอดขายห้ามหลุดห้องสาธารณะ
        // ห้องที่แอดมินเลือกเองไม่แตะสิทธิ์ของเขา
        if ((plan.isSystemRoom || created) && channel.permissionOverwrites?.edit) {
            const everyone = channel.permissionOverwrites.cache?.get(guild.id);
            if (!everyone?.deny?.has(PermissionFlagsBits.ViewChannel)) {
                await channel.permissionOverwrites.edit(guild.id, { ViewChannel: false },
                    { reason: 'meovv ห้องแจ้งเตือนเห็นเฉพาะทีมงาน' }).catch(() => null);
            }
            const staffRole = resolveStaffRole(guild, settings);
            if (staffRole && !channel.permissionOverwrites.cache?.get(staffRole.id)?.allow?.has(PermissionFlagsBits.ViewChannel)) {
                await channel.permissionOverwrites.edit(staffRole.id,
                    { ViewChannel: true, SendMessages: true, ReadMessageHistory: true },
                    { reason: 'meovv ทีมงานเห็นห้องแจ้งเตือน' }).catch(() => null);
            }
        }
        const localPatch = { adminAlertChannelId: channel.id };
        if (plan.isSystemRoom || created) {
            localPatch.setupRoomIds = { ...loadBotLocalSettings(guild.id).setupRoomIds, alerts: channel.id };
        }
        saveBotLocalSettings(guild.id, localPatch);
        let saved = true;
        if (Object.keys(patch).length) {
            const rpc = await callHostRpc('save_guild_settings_ipc', { guildId: guild.id, patch });
            saved = Boolean(rpc?.ok);
            if (saved) {
                // เว็บเก็บค่าให้แล้ว ล้างค่า fallback ฝั่งบอท กันทับค่าที่แอดมินแก้ทีหลัง
                saveBotLocalSettings(guild.id, { paymentLogChannelId: undefined, ticketLogChannelId: undefined });
            } else {
                // โฮสต์ตอบไม่ได้ เก็บเลขห้องไว้ฝั่งบอทก่อน ยอดขายจะได้มีที่ลง
                const fallback = {};
                if (patch.paymentLogChannelId) fallback.paymentLogChannelId = patch.paymentLogChannelId;
                if (patch.ticketLogChannelId) fallback.ticketLogChannelId = patch.ticketLogChannelId;
                if (Object.keys(fallback).length) saveBotLocalSettings(guild.id, fallback);
            }
        }
        return {
            ok: true, channel, channelId: channel.id, channelName: channel.name,
            created, source: created ? 'created' : plan.source, reason, patch, saved
        };
    }

    // ผลสแกนหาแผงร้านยศนอกห้องหน้าร้านจำไว้สั้น ๆ กดรีเฟรชแผงหลัก
    // รัว ๆ จะได้ไม่ไล่อ่านประวัติทุกห้องซ้ำทุกครั้งจนแผงตอบช้า
    const shopPanelScanCache = new Map();
    async function controlPanelPayload(interaction, systemId = '') {
        await Promise.all([controlPanelReady, onboardingReady]);
        // ชุดเดียวกับแผงขายยศและเว็บ โฮสต์ว่างหรือตอบไม่ได้ก็ยังเห็น
        // รายการเดิมจากสำเนาหรือแผงที่วางอยู่ ไม่ตัดสินจากค่าว่างรอบเดียว
        let settings = await loadGuildSettingsForPanel(interaction.guild);
        const webUrl = publicWebBase();
        // สถานะยืนยันตัวตนต้องตรงแผงจริง: หาห้องที่หัวข้อมีเครื่องหมายตัวติดตั้ง
        // หรือชื่อห้องยืนยันตัวตน แล้วดูว่ามีแผงปุ่ม meovv_verify วางอยู่ไหม
        let verifyPanelPosted;
        let verifyRoleId = '';
        let shopPanelPosted;
        // แผงขายยศที่เจอจริงไม่ว่าห้องไหน เก็บไว้ใช้กู้รายการต่อ
        // เดิมแผงห้องอื่นใช้แค่บอกว่าวางแล้ว ไม่ได้อ่านรายการจากใบนั้น
        let shopPanelMessage = null;
        let ticketPanelPosted;
        let controlPanelPosted;
        // ห้องมีอยู่จริงแต่สแกนไม่ได้ คือบอทขาดสิทธิ์ในห้องนั้น
        // แยกเป็นขั้นติดสิทธิ์พร้อมชื่อห้องและทางแก้ ไม่นับเป็นขั้นค้าง
        // ธรรมดาที่กดตั้งค่าทั้งหมดแล้วจบ ไม่งั้นตัวเลขค้างไม่เคยลด
        const setupBlocked = {};
        try {
            const guild = interaction.guild;
            const roomByKey = key => findSetupRoom(guild, key);
            const scanPanel = async (room, marker, stepId) => {
                if (!room?.messages?.fetch) return undefined;
                const found = await scanPanelMessages(room, client.user.id, marker);
                if (!found) {
                    if (stepId) {
                        setupBlocked[stepId] = `ห้อง ${room.name} บอทเห็นห้องหรืออ่านประวัติแชทไม่ได้ ขาดสิทธิ์เห็นห้อง / ส่งข้อความ / อ่านประวัติแชทในห้องนี้ เจ้าของกดตั้งค่าทั้งหมด ข้อความสรุปจะมีปุ่มเติมสิทธิ์ให้บอทถ้าสิทธิ์ขาดจริง หรือเพิ่มสิทธิ์สามอย่างนี้ให้บอทในห้อง ${room.name} เอง แล้วกดตั้งค่าทั้งหมดอีกครั้ง`;
                    }
                    return undefined;
                }
                return found[0] || null;
            };
            const verifyRoom = roomByKey('verify')
                || guild?.channels?.cache?.find(c => /ยืนยันตัวตน|verify/i.test(c.name || ''));
            const [verifyMsg, shopMsg, ticketMsg, staffMsg] = await Promise.all([
                scanPanel(verifyRoom, 'meovv_verify', 'verify_panel'),
                scanPanel(roomByKey('shop'), 'meovv_guild_bal', 'shop_panel'),
                scanPanel(roomByKey('ticket'), 'meovv_ticket_open', 'ticket_panel'),
                // แผงเลือกแบบเซิร์ฟเวอร์ไม่ใช่แผงหลัก ขั้นนี้เสร็จเมื่อคู่มือ
                // ในห้องทีมงานมีปุ่มแผงหลักจริงตามที่คู่มือบอก
                scanPanel(roomByKey('staff'), 'meovv_panel_main', 'control_panel')
            ]);
            if (verifyMsg !== undefined) {
                verifyPanelPosted = Boolean(verifyMsg);
                const match = verifyMsg && JSON.stringify(verifyMsg.components || []).match(/meovv_verify:(\d{15,22})/);
                if (match) verifyRoleId = match[1];
            }
            if (shopMsg !== undefined) shopPanelPosted = Boolean(shopMsg);
            if (shopMsg) shopPanelMessage = shopMsg;
            if (shopPanelPosted !== true) {
                // แผงขายยศวางห้องไหนก็คือวางแล้ว ไม่ใช่เฉพาะห้องหน้าร้าน
                // ของตัวติดตั้ง ไล่ห้องในทะเบียนแผงก่อน ยังไม่เจอค่อยไล่
                // ห้องข้อความที่เหลือทุกห้อง แผงรุ่นเก่าก่อนมีทะเบียนหรือ
                // แอดมินย้ายห้องเองจะได้ไม่โดนบอกว่ายังไม่วางทั้งที่ลูกค้า
                // เห็นแผงอยู่ตรงหน้า เจอห้องไหนบันทึกเข้าทะเบียนไว้เลย
                // รอบหน้าและตอนซิงก์แผงจะได้แก้ใบนั้นตรงห้อง
                const shopMarkers = ['meovv_guild_bal', 'meovv_roleshop_pick', 'meovv_guild_topup'];
                const scannedIds = new Set([roomByKey('shop')?.id].filter(Boolean));
                const registry = loadRoleShopPanelRegistry(interaction.guildId);
                let foundRoom = null;
                let foundMessage = null;
                // ทะเบียนรู้ห้องกับเลขข้อความแผงอยู่แล้ว ดึงใบนั้นตรง ๆ
                // ก่อน ไม่ต้องไล่อ่านประวัติห้องเป็นร้อยข้อความทุกครั้ง
                for (const entry of registry) {
                    const room = guild?.channels?.cache?.get(entry.channelId);
                    if (!room?.messages?.fetch || !entry.messageId) continue;
                    const message = await room.messages.fetch(entry.messageId)
                        .catch(() => null);
                    if (message && panelMessageMatches(message, client.user.id, shopMarkers)) {
                        foundRoom = room;
                        foundMessage = message;
                        break;
                    }
                }
                const scanCached = shopPanelScanCache.get(interaction.guildId);
                if (!foundRoom && scanCached
                    && Date.now() - scanCached.at < 2 * 60 * 1000) {
                    // ผลจำว่าไม่เจอแผงก็ต้องตัดสินว่ายังไม่วาง ไม่ปล่อย
                    // เป็นไม่ทราบสถานะ แผงหลักจะได้บอกขั้นวางแผงร้าน
                    // ค้างชัด ๆ แทนตัวเลขพร้อมใช้ขาดหนึ่งโดยไม่มีงานค้าง
                    shopPanelPosted = Boolean(scanCached.posted);
                } else if (!foundRoom) {
                    const registryRooms = registry
                        .map(entry => guild?.channels?.cache?.get(entry.channelId))
                        .filter(room => room?.messages?.fetch && !scannedIds.has(room.id));
                    registryRooms.forEach(room => scannedIds.add(room.id));
                    const otherRooms = [...(guild?.channels?.cache?.values() || [])]
                        .filter(room => room?.messages?.fetch && room.isTextBased?.()
                            && room.type !== ChannelType.GuildCategory
                            && !scannedIds.has(room.id))
                        .slice(0, 60);
                    let fallbackReadable = false;
                    for (const rooms of [registryRooms, otherRooms]) {
                        for (let i = 0; i < rooms.length && !foundRoom; i += 12) {
                            const batch = rooms.slice(i, i + 12);
                            const results = await Promise.all(batch.map(room =>
                                scanPanelMessages(room, client.user.id, shopMarkers)
                                    .catch(() => null)));
                            if (results.some(found => Array.isArray(found))) {
                                fallbackReadable = true;
                            }
                            const hit = results.findIndex(found => found?.length);
                            if (hit >= 0) {
                                foundRoom = batch[hit];
                                foundMessage = results[hit][0];
                            }
                        }
                        if (foundRoom) break;
                    }
                    // อ่านห้องได้จริงแต่ไม่เจอแผงสักห้อง คือยังไม่วางแผง
                    // ต้องตัดสินแบบนั้น ไม่ปล่อยเป็นไม่ทราบสถานะ ส่วนรอบ
                    // ที่อ่านไม่ได้เลยห้ามจำผลว่าไม่เจอ ไม่งั้นสิทธิ์กลับมา
                    // แล้วผลจำเก่ายังกันการสแกนรอบหน้าไปอีกสองนาที
                    if (foundRoom || fallbackReadable) {
                        shopPanelScanCache.set(interaction.guildId, {
                            at: Date.now(), posted: Boolean(foundRoom)
                        });
                        if (!foundRoom) shopPanelPosted = false;
                    }
                }
                if (foundRoom) {
                    shopPanelPosted = true;
                    shopPanelMessage = foundMessage || shopPanelMessage;
                    delete setupBlocked.shop_panel;
                    await recordRoleShopPanelChannel(
                        interaction.guildId, foundRoom.id, foundMessage?.id || '')
                        .catch(() => null);
                }
            }
            if (ticketMsg !== undefined) ticketPanelPosted = Boolean(ticketMsg);
            if (staffMsg !== undefined) controlPanelPosted = Boolean(staffMsg);
            // ค่าชุดล่าสุดรายการยศว่าง แต่แผงขายยศที่วางอยู่โชว์รายการครบ
            // กู้รายการจากแผงใบนั้นเข้าชุดค่าก่อนตัดสินสถานะ แผงหลักจะได้
            // ไม่บอกไม่มีของขายสวนกับแผงที่ลูกค้าเห็นอยู่ตรงหน้า
            if (!guildSettingsMerge.roleShopItemsOf(settings).length) {
                const panelMsg = shopPanelMessage || shopMsg || null;
                let panelItems = panelMsg
                    ? guildSettingsMerge.parseRoleShopPanelMessage(panelMsg) : [];
                if (!panelItems.length && panelMsg
                    && guildSettingsMerge.canSeedFromPanelEvidence(
                        settings,
                        panelMsg.editedTimestamp || panelMsg.createdTimestamp || 0)) {
                    // บรรทัดรายการหายแต่เมนูหรือจำนวนรายการยังอยู่บนแผง
                    // ตั้งรายการเดิมคู่ยศจริง แผงหลักจะได้ไม่ค้างบอกไม่มี
                    // ของขายทั้งที่หลักฐานว่าเคยขายยังอยู่ตรงหน้า
                    const evidence = guildSettingsMerge
                        .parseRoleShopPanelEvidence(panelMsg);
                    const guildRoles = [...guild.roles.cache.values()].map(role => ({
                        id: String(role.id || ''),
                        name: String(role.name || ''),
                        managed: Boolean(role.managed),
                        dangerous: (role.permissions?.bitfield !== undefined
                            && (BigInt(role.permissions.bitfield)
                                & FALLBACK_DANGEROUS_MASK) !== 0n)
                    }));
                    panelItems = guildSettingsMerge
                        .seedRoleShopItemsFromPanelEvidence(evidence, guildRoles);
                }
                if (panelItems.length
                    && guildSettingsMerge.canRecoverFromPanel(
                        settings, panelMsg.editedTimestamp || panelMsg.createdTimestamp || 0)) {
                    settings = await adoptRoleShopItems(
                        interaction.guildId, settings, panelItems).catch(() => settings);
                }
                // แผงห้องหน้าร้านว่างหรือไม่มีแผงห้องนั้น แต่แผงใบอื่น
                // ในทะเบียนหรือห้องอื่นยังโชว์รายการอยู่ ไล่กู้ทุกห้อง
                // ก่อนตัดสิน แผงหลักจะได้ไม่ค้างพร้อมใช้เจ็ดจากแปด
                // ทั้งที่หลักฐานรายการยังวางอยู่ห้องอื่น
                if (!guildSettingsMerge.roleShopItemsOf(settings).length && guild
                    && shopPanelPosted === true) {
                    settings = await recoverRoleShopItemsFromPanel(
                        guild, settings, true).catch(() => settings);
                    if (guildSettingsMerge.roleShopItemsOf(settings).length) {
                        shopPanelPosted = true;
                    }
                }
            }
        } catch {}
        // หลักฐานบนแผงว่างหมดแล้วยังไม่มีรายการ และเจ้าของไม่ได้ลบ
        // หมดเอง กู้เองจากออเดอร์เดิมหรือยศชื่อตรงชุดเริ่มต้น
        // แอดมินกดรีเฟรชสร้างยศชุดเริ่มต้นที่ขาดให้ด้วย สมาชิกทั่วไป
        // จับคู่ยศที่มีอยู่เท่านั้น ไม่สร้างยศใหม่แทนเจ้าของ
        // กู้ได้แล้วรีเฟรชแผงร้านยศให้เมนูเลือกยศกลับมาพร้อมกัน
        // แผงหลักจะได้ไม่บอกพร้อมครบทั้งที่แผงร้านยังว่างอยู่
        try {
            if (interaction.guild
                && !guildSettingsMerge.roleShopItemsOf(settings).length
                && !String(settings.roleShopClearedAt || '').trim()) {
                const recovery = await ensureRoleShopItemsRecovered(
                    interaction.guild, settings,
                    { createMissing: canManageGuildPanel(interaction) });
                if (recovery?.recovered) {
                    settings = recovery.settings;
                    const refreshed = await refreshRoleShopPanel(
                        interaction.guild, settings).catch(() => null);
                    if (refreshed?.refreshed) shopPanelPosted = true;
                }
            }
        } catch {}
        // งานค้างจริงจากโฮสต์: ตั๋วเปิดอยู่ สลิปรอตรวจ ออเดอร์จ่ายแล้วยังไม่ส่ง
        let pendingTasks = [];
        let hostAnswered = false;
        try {
            // ถามครั้งเดียวงบสั้น ๆ เดิมถามซ้ำรวมรอถึงสิบวินาทีก่อน
            // แผงหลักจะอัปเดต คนกดเห็นวงหมุนนานจนคิดว่าบอทไม่ตอบ
            // โฮสต์ไม่ตอบรอบนี้สถานะซัพพอร์ตกับ AI เป็นไม่ทราบตามจริง
            // กดรีเฟรชรอบหน้าค่อยตัดสินใหม่ ไม่เดาว่าพร้อมใช้
            const rpc = await callHostRpc('pending_tasks_ipc', { guildId: interaction.guildId }, 2500);
            if (rpc?.ok && Array.isArray(rpc.tasks)) { pendingTasks = rpc.tasks; hostAnswered = true; }
        } catch {}
        // สถานะการ์ดบนแผงต้องมาจากการลองเปิดฐานจริง ไม่ใช่ตั้งค่าห้องอย่างเดียว
        const cardDbStatus = await CatCards.getCardDbStatus().catch(() => ({ ready: false }));
        // สถานะร้านนับยศที่ขายได้จริงในเซิร์ฟนี้ ยศที่ถูกลบหรือสิทธิ์สูงเกิน
        // ถูกตัดออกจากแผงขายอยู่แล้ว แผงหลักต้องไม่นับพวกนั้นเป็นของขาย
        // ตรวจไม่ได้เลยปล่อยว่าง ให้ตัวตัดสินใช้จำนวนที่บันทึกไว้แทน
        let roleShopItemCount;
        let blockedRoleShopItemCount = 0;
        let unknownRoleShopItemCount = 0;
        let roleShopBlockedReasons = [];
        try {
            if (interaction.guild && Array.isArray(settings.roleShopItems)) {
                const partitioned = await partitionRoleShopItems(
                    interaction.guild, settings.roleShopItems);
                roleShopItemCount = partitioned.safeItems.length;
                blockedRoleShopItemCount = partitioned.blockedItems.length;
                unknownRoleShopItemCount = partitioned.unknownItems?.length || 0;
                roleShopBlockedReasons = partitioned.blockedItems
                    .map(b => `${b.item?.title || 'ยศที่ตั้งไว้'}: ${b.reason}`);
            }
        } catch {}
        // จำนวนสินค้าจริงจากแคตตาล็อกโฮสต์ แยกจากจำนวนยศขาย
        // แผงร้านตัวเลขไม่ตรงปัจจุบันนับว่าแผงเก่า ร้านยังไม่พร้อมใช้
        let catalogProductCount = null;
        try {
            const stats = await callHostRpc('get_store_stats_ipc', {}, 2500);
            if (stats?.ok && Number.isFinite(Number(stats.productCount))) {
                catalogProductCount = Number(stats.productCount);
            }
        } catch {}
        let shopPanelStale = false;
        try {
            await panelDedupeReady;
            if (shopPanelMessage && panelDedupeApi?.assessBotPanelStaleness) {
                shopPanelStale = panelDedupeApi.assessBotPanelStaleness(shopPanelMessage, {
                    botUserId: client.user?.id || '',
                    productCount: catalogProductCount,
                    roleItemCount: roleShopItemCount
                        ?? guildSettingsMerge.roleShopItemsOf(settings).length
                }).stale;
            }
        } catch {}
        const guardLogChannel = settings.automod?.logChannelId
            ? interaction.guild?.channels?.cache?.get(settings.automod.logChannelId) : null;
        const guardLogChannelReady = settings.automod?.logChannelId
            ? Boolean(guardLogChannel && interaction.guild?.members?.me
                && guardLogChannel.permissionsFor?.(interaction.guild.members.me)
                    ?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]))
            : undefined;
        const opts = {
            guildName: interaction.guild?.name || '', ownerId: interaction.user.id,
            settings, extras: {
                productCount: catalogProductCount
                    ?? roleShopItemCount
                    ?? (Array.isArray(settings.roleShopItems) ? settings.roleShopItems.length : 0),
                shopPanelStale,
                settingsReady: Boolean(settings.setupTemplateId || shopPanelPosted || ticketPanelPosted || controlPanelPosted),
                roleShopItemCount, blockedRoleShopItemCount, unknownRoleShopItemCount, roleShopBlockedReasons,
                verifyPanelPosted, verifyRoleId, shopPanelPosted, ticketPanelPosted,
                controlPanelPosted, setupBlocked, pendingTasks, catDbReady: cardDbStatus.ready,
                // หลักฐานตรวจจริง ไม่เดาพร้อมใช้: ยศ/หมวด/ห้องแจ้งเตือน
                // ต้องมีอยู่จริงในเซิร์ฟ ซัพพอร์ต/AI พร้อมเมื่อโฮสต์ตอบ
                // คำถามงานค้างกลับมาได้จริงรอบนี้
                verifyRoleExists: verifyRoleId
                    ? Boolean(interaction.guild?.roles?.cache?.get(verifyRoleId)) : undefined,
                ticketCategoryExists: settings.ticketCategoryId
                    ? Boolean(interaction.guild?.channels?.cache?.get(settings.ticketCategoryId)) : undefined,
                staffRoleExists: settings.staffRoleId
                    ? Boolean(interaction.guild?.roles?.cache?.get(settings.staffRoleId)) : undefined,
                guardLogChannelReady,
                supportReady: hostAnswered ? true : undefined,
                aiReady: hostAnswered ? true : undefined,
                // ตัวที่ตอบแผงนี้คือรุ่นไหนเครื่องไหน เห็นตรงบนแผงเลย
                botVersion: BOT_VERSION,
                botInstanceId: BOT_INSTANCE_ID
            },
            isAdmin: canManageGuildPanel(interaction),
            webUrl,
            // ภาพหัวแผงหลักเคลื่อนไหวต้นฉบับ Google Noto เครดิตท้ายแผง
            bannerUrl: ANIMATED_HEADER_URLS.main,
            thumbnailUrl: panelThumbnailUrl()
        };
        return systemId && controlPanelApi
            ? controlPanelApi.buildSystemPanelPayload({ systemId, ...opts })
            : controlPanelApi?.buildControlPanelPayload(opts);
    }

    async function updateControlPanel(interaction, systemId = '') {
        // ตอบรับทันทีก่อนสร้างข้อมูลแผง การสแกนแผงสี่ห้องกับถามงานค้าง
        // จากโฮสต์ใช้เวลาเกินสามวินาทีได้ เดิมสร้างเสร็จค่อยตอบ ปุ่มเลย
        // หมดเวลาหลายปุ่มทั้งที่งานข้างในทำได้
        if (!interaction.deferred && !interaction.replied) {
            await interaction.deferUpdate().catch(() => null);
        }
        let payload = null;
        try {
            payload = await controlPanelPayload(interaction, systemId);
            const updatePayload = controlPanelApi.panelUpdatePayload(payload);
            return interaction.deferred
                ? await interaction.editReply(updatePayload)
                : await interaction.update(updatePayload);
        } catch (err) {
            // กดจากแผงเก่าแบบ embed แก้ใบเดิมเป็น V2 ไม่ได้ ส่งแผงใหม่
            // เฉพาะคนกดแทน ไม่ทิ้งให้เจอแค่ข้อความว่าเปิดไม่ได้
            if (payload && (interaction.deferred || interaction.replied)) {
                const sent = await interaction.followUp(
                    controlPanelApi.panelReplyPayload(payload)).catch(() => null);
                if (sent) return sent;
            }
            console.error(`[ControlPanel] เปิดแผง ${systemId || 'หลัก'} ไม่สำเร็จ: ${err.message}`);
            const fallback = {
                content: 'เปิดแผงนี้ไม่ได้ตอนนี้ กดปุ่มกลับแผงหลักแล้วลองใหม่ได้เลย',
                components: [new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(`cp:home:${interaction.user.id}:`)
                        .setLabel('กลับแผงหลัก').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
                )],
                flags: MessageFlags.Ephemeral
            };
            if (interaction.deferred || interaction.replied) {
                return interaction.followUp(fallback).catch(() => null);
            }
            return interaction.reply(fallback).catch(() => null);
        }
    }

    
// รูปการ์ดประกาศจาก /studio: แบนเนอร์สำเร็จรูปชี้ไปรูปแจกฟรีที่ตรวจสิทธิ์แล้ว
// ดาวน์โหลดมาตรวจเป็นไฟล์ภาพจริงแล้วแนบไปกับข้อความเสมอ
// ตรวจชนิดจากเนื้อไฟล์และขนาดก่อนแนบ รูปใช้ไม่ได้ส่งข้อความอย่างเดียว
// พร้อมบอกเหตุผลภาษาคน ไม่ปล่อยการ์ดเงียบ ๆ โดยไม่มีรูปและไม่มีคำอธิบาย
async function resolveStudioEmbedImage(rawUrl, index = 0) {
    const raw = String(rawUrl || '').trim();
    if (!raw) return { file: null, imageRef: '', fallbackTh: '' };
    await Promise.all([discordSyncReady, bannersReady]);
    const fallbackTh = discordSyncApi?.STUDIO_IMAGE_FALLBACK_TH
        || 'รูปแบนเนอร์ใช้ไม่ได้รอบนี้ ข้อความประกาศยังส่งครบตามเดิม';
    if (!discordSyncApi) return { file: null, imageRef: '', fallbackTh };
    const classified = discordSyncApi.classifyStudioImage(raw);
    const attach = buffer => {
        const checked = discordSyncApi.validateStudioImageBuffer(buffer);
        if (!checked.ok) return { file: null, imageRef: '', fallbackTh };
        const name = `meovv-banner-${index + 1}.${checked.ext}`;
        return {
            file: new AttachmentBuilder(buffer, { name }),
            imageRef: `attachment://${name}`,
            fallbackTh: ''
        };
    };
    try {
        if (classified.kind === 'local-file') {
            const publicDir = path.join(__dirname, '..', 'public');
            const filePath = path.resolve(publicDir, `.${classified.localPath}`);
            if (!filePath.startsWith(`${publicDir}${path.sep}`)) {
                return { file: null, imageRef: '', fallbackTh };
            }
            const stat = await fs.promises.stat(filePath).catch(() => null);
            if (!stat?.isFile() || stat.size > discordSyncApi.MAX_STUDIO_IMAGE_BYTES) {
                return { file: null, imageRef: '', fallbackTh };
            }
            return attach(await fs.promises.readFile(filePath));
        }
        if (classified.kind === 'data-url') {
            return attach(Buffer.from(classified.base64, 'base64'));
        }
        if (classified.kind === 'remote') {
            const fetched = await fetch(classified.url, { signal: AbortSignal.timeout(10000) });
            const contentType = String(fetched.headers.get('content-type') || '');
            const declaredSize = Number(fetched.headers.get('content-length') || 0);
            if (!fetched.ok || !/^image\//i.test(contentType)
                || declaredSize > discordSyncApi.MAX_STUDIO_IMAGE_BYTES) {
                return { file: null, imageRef: '', fallbackTh };
            }
            return attach(Buffer.from(await fetched.arrayBuffer()));
        }
    } catch {
        return { file: null, imageRef: '', fallbackTh };
    }
    return { file: null, imageRef: '', fallbackTh };
}

// วางแผงแบบไม่ซ้อน: เจอแผงเดิมของบอทแก้ข้อความเดิมให้เป็นปัจจุบันเสมอ
    // และลบแผงซ้ำของบอทเองทิ้ง คืน true เมื่อโพสต์ใหม่จริง
    async function postPanelIfMissing(channel, marker, payload, opts = {}) {
        // วางแผงเมื่อไร เปลี่ยนชื่อห้อง/ยศชื่อเก่าที่พิสูจน์ได้ว่าเป็นของ
        // ระบบให้ก่อนเลย ไม่มีชื่อเก่าก็ผ่านทันทีไม่ช้า
        const renamedLegacy = channel?.guild
            ? await renameLegacySystemNames(channel.guild).catch(() => null)
            : null;
        // คืนผลเต็ม ผู้เรียกจะได้รู้ว่าโพสต์ใหม่ แก้ใบเดิม ลบตัวซ้ำไปกี่ใบ
        // หรือวางไม่ได้เพราะอะไร ไม่ใช่รู้แค่จริง/เท็จแล้วเดาต่อเอง
        const result = await postOrUpdatePanelMessage(channel, client.user.id, marker, payload, opts);
        return renamedLegacy?.renamed?.length
            ? { ...result, renamedLegacy: renamedLegacy.renamed }
            : result;
    }

    // ข้อความสรุปผลตั้งค่าทั้งเซิร์ฟ: ขั้นที่พังบอกชื่อขั้นกับเหตุผลตรง ๆ
    // ขั้นอื่นที่ทำสำเร็จแล้วไม่ต้องทำซ้ำ แก้ต้นเหตุแล้วกดปุ่มเดิมอีกครั้ง
    function setupResultTh(result, doneText) {
        // ขั้นที่พังจากสิทธิ์เดียวกันรวมเป็นงานเจ้าของงานเดียว ไม่นับ
        // ผลพวงแยกเป็นเก้าขั้นทั้งที่ต้องแก้เรื่องเดียว
        const rawErrors = Array.isArray(result?.errors) ? result.errors : [];
        const errors = autoSetupApi?.groupSetupErrors
            ? autoSetupApi.groupSetupErrors(rawErrors) : rawErrors;
        const kept = Array.isArray(result?.keptDuplicates) ? result.keptDuplicates : [];
        const removed = Array.isArray(result?.removedDuplicates) ? result.removedDuplicates : [];
        const renamedLegacy = Array.isArray(result?.renamedLegacy) ? result.renamedLegacy : [];
        const renamedText = renamedLegacy.length
            ? `\nเปลี่ยนชื่อเก่าเป็นชื่อใช้งานจริงแล้ว:\n${renamedLegacy.map(line => `• ${line}`).join('\n')}`
            : '';
        // บอกห้องหลักที่เก็บไว้ทุกครั้ง เจ้าของจะได้รู้ว่าสมาชิกต้องกด
        // แผงห้องไหน และห้องซ้ำแต่ละห้องเก็บไว้เพราะอะไร ไม่ใช่ตัวเลขรวม
        const removedText = removed.length
            ? `\nเก็บกวาดห้องซ้ำที่สร้างเองและว่างจริงแล้ว:\n${removed.map(line => `• ${line}`).join('\n')}`
            : '';
        const refreshedPanels = Array.isArray(result?.refreshedPanels) ? result.refreshedPanels : [];
        const refreshedText = refreshedPanels.length
            ? `\nรีเฟรชแผงเก่าให้เป็นปัจจุบันแล้ว:\n${refreshedPanels.map(line => `• ${line}`).join('\n')}`
            : '';
        const keptText = kept.length
            ? `\nชื่อซ้ำที่ยังเก็บไว้ให้เจ้าของตัดสิน:\n${kept.map(line => `• ${line}`).join('\n')}\nห้องที่มีข้อความของสมาชิกกับยศที่มีคนถืออยู่ ไม่ลบเองเด็ดขาด เจ้าของเลือกได้: เก็บไว้ทั้งคู่แล้วเปลี่ยนชื่อห้องซ้ำให้ต่างกัน หรือลบห้องซ้ำจากปุ่มลบห้องในแผงหลักและยืนยันเอง (ข้อความในห้องนั้นหายถาวร) ยศซ้ำให้ย้ายคนถือไปยศหลักก่อน ตรวจครบแล้วค่อยลบยศซ้ำจากปุ่มลบยศ`
            : '';
        const shopEmojiText = result?.shopEmojiSummary
            ? `\n${result.shopEmojiSummary}` : '';
        if (!errors.length) return `${doneText}${shopEmojiText}${renamedText}${refreshedText}${removedText}${keptText}`;
        const lines = errors.map(e => `• ${e.labelTh}: ${e.error}`);
        return `⚠️ ตั้งค่าให้แล้วเกือบครบ เหลือขั้นที่ยังทำไม่ได้ ${errors.length} ขั้น\n${lines.join('\n')}\nแก้ตามที่บอกแล้วกดปุ่มเดิมอีกครั้ง ใช้ห้องกับแผงเดิม ไม่สร้างซ้ำ${shopEmojiText}${renamedText}${refreshedText}${removedText}${keptText}`;
    }

    // ปุ่มแก้สิทธิ์ใต้ข้อความสรุปตั้งค่า: ขาดสิทธิ์จริงมีปุ่มเติมสิทธิ์
    // (ลิงก์เชิญขอเฉพาะสิทธิ์ที่ต้องใช้ ไม่ขอผู้ดูแลสูงสุด) ยศบอทอยู่ต่ำ
    // มีปุ่มเปิดเซิร์ฟเวอร์ไปลากยศ เจ้าของไม่ต้องเดาว่ากดตรงไหนต่อ
    function setupFixComponents(result, guildId) {
        const fix = result?.permissionFix || {};
        const buttons = [];
        if (fix.needsInviteButton && fix.inviteUrl) {
            buttons.push(new ButtonBuilder().setLabel('เติมสิทธิ์ให้บอท')
                .setEmoji('🔑').setStyle(ButtonStyle.Link).setURL(fix.inviteUrl));
        }
        if (fix.hierarchyBlocked?.length && guildId) {
            buttons.push(new ButtonBuilder().setLabel('เปิดเซิร์ฟเวอร์ไปลากยศบอท')
                .setEmoji('🏷️').setStyle(ButtonStyle.Link)
                .setURL(`https://discord.com/channels/${guildId}`));
        }
        return buttons.length ? [new ActionRowBuilder().addComponents(...buttons)] : [];
    }

    // ทะเบียนแผงร้านยศ: ส่งแผงไปห้องไหนบันทึกเลขห้อง+เลขข้อความไว้ทุกครั้ง
    // เวลาซิงก์จากเว็บจะได้แก้แผงเดิมครบทุกห้อง ไม่ใช่แค่ห้องหน้าร้าน
    function loadRoleShopPanelRegistry(guildId) {
        const raw = loadBotLocalSettings(guildId).roleShopPanels || [];
        if (discordSyncApi?.normalizeRoleShopPanelRegistry) {
            return discordSyncApi.normalizeRoleShopPanelRegistry(raw);
        }
        return (Array.isArray(raw) ? raw : []).filter(e => /^\d{15,22}$/.test(String(e?.channelId || '')));
    }
    async function recordRoleShopPanelChannel(guildId, channelId, messageId) {
        await discordSyncReady;
        const next = discordSyncApi?.recordRoleShopPanel
            ? discordSyncApi.recordRoleShopPanel(loadRoleShopPanelRegistry(guildId), { channelId, messageId })
            : loadRoleShopPanelRegistry(guildId);
        saveBotLocalSettings(guildId, { roleShopPanels: next });
        return next;
    }
    async function forgetRoleShopPanelChannel(guildId, channelId) {
        await discordSyncReady;
        const next = discordSyncApi?.forgetRoleShopPanel
            ? discordSyncApi.forgetRoleShopPanel(loadRoleShopPanelRegistry(guildId), channelId)
            : loadRoleShopPanelRegistry(guildId).filter(e => e.channelId !== String(channelId));
        saveBotLocalSettings(guildId, { roleShopPanels: next });
        return next;
    }

    // แผงร้านยศ: ใช้แผงเดิม อัปเดตเดิม เก็บกวาดตัวซ้ำ และบอกสถานะว่างให้ชัด
    // เครื่องหมายแผงต้องตรง custom_id จริง (meovv_guild_bal) ไม่ใช่ชื่อเล่นระบบ
    async function postOrUpdateRoleShopPanel(channel, guildId, settings = {}, opts = {}) {
        await storeV2Ready;
        // ชุดที่ส่งมาว่างและชุดที่บันทึกก็ว่าง แต่แผงเดิมในห้องนี้ยังโชว์
        // รายการครบ กู้รายการจากแผงเดิมเขียนกลับฐานก่อนแก้แผงเป็นว่าง
        // ไม่งั้นหลักฐานชุดสุดท้ายหายและรายการยศขายหายจริงทั้งระบบ
        // กรณีกรองยศขายไม่ได้ออกหมด ชุดที่บันทึกยังมีรายการ จึงไม่เข้าทางนี้
        if (!Array.isArray(settings.roleShopItems) || !settings.roleShopItems.length) {
            const savedItems = loadGuildSettings(guildId)?.roleShopItems;
            if ((!Array.isArray(savedItems) || !savedItems.length)
                && settings.roleShopItemsBlockedOnly !== true
                && RoleShop.recoverRoleShopItemsFromChannel) {
                const recovered = await RoleShop
                    .recoverRoleShopItemsFromChannel(channel, guildId, settings)
                    .catch(() => null);
                const recoveredItems = Array.isArray(recovered?.roleShopItems)
                    ? recovered.roleShopItems : [];
                if (recoveredItems.length && channel?.guild) {
                    const partitioned = await partitionRoleShopItems(
                        channel.guild, recoveredItems);
                    settings = roleShopPanelSettings(
                        { ...settings, ...recovered }, partitioned);
                }
            }
        }
        // ผู้เรียกกรองยศขายไม่ได้ออกจนเหลือศูนย์ หรือส่งค่าว่างมา
        // อ่านชุดเต็มล่าสุดมาตรวจเองก่อนวางแผง รายการที่ติดเงื่อนไข
        // โชว์ชื่อกับเหตุผลบนแผง เมนูหายเฉพาะเมื่อขายไม่ได้จริงทุกใบ
        // และแผงบอกทางแก้ชัด ไม่หายเงียบเหมือนเดิม
        if (!guildSettingsMerge.roleShopItemsOf(settings).length
            && settings.roleShopItemsBlockedOnly !== true && channel?.guild) {
            const fresh = await loadGuildSettingsForPanel(channel.guild, guildId, true)
                .catch(() => null);
            const freshItems = fresh ? guildSettingsMerge.roleShopItemsOf(fresh) : [];
            if (freshItems.length) {
                const partitioned = await partitionRoleShopItems(channel.guild, freshItems);
                settings = roleShopPanelSettings(
                    guildSettingsMerge.mergeGuildSettings(settings, fresh),
                    partitioned);
            }
        }
        const items = Array.isArray(settings.roleShopItems) ? settings.roleShopItems : [];
        const hasPhone = /^0[689]\d{8}$/.test(String(settings.walletPhone || ''))
            && settings.walletPhone !== '0800000000';
        let payload = RoleShop.RoleShopPanel(guildId, settings);
        if (storeV2Api?.fixRoleShopPanelPayload) {
            payload = storeV2Api.fixRoleShopPanelPayload(payload, {
                items, hasPhone, testMode: settings.testMode === true,
                blockedItems: settings.roleShopBlockedItems || []
            });
        }
        // รูปแผงร้านใช้รูปชัดจากทะเบียนภาพแจกฟรีเสมอ แผงเก่ารูปเบลอ
        // หรือลิงก์รูปเดิมที่แสดงไม่ได้จะถูกแทนตอนแก้ข้อความเดิม
        if (payload && Array.isArray(payload.embeds) && payload.embeds[0]) {
            const first = payload.embeds[0];
            const plain = typeof first.toJSON === 'function' ? first.toJSON() : { ...first };
            plain.image = { url: ANIMATED_HEADER_URLS.role_shop };
            plain.thumbnail = { url: panelThumbnailUrl() };
            payload = { ...payload, embeds: [plain, ...payload.embeds.slice(1)] };
        }
        // แผงร้านหลักปักหมุดไว้เสมอ สมาชิกเลื่อนหาเจอแม้ห้องคุยกันเยอะ
        const result = await postOrUpdatePanelMessage(
            channel, client.user.id,
            ['meovv_guild_bal', 'meovv_roleshop_pick', 'meovv_guild_topup'],
            payload,
            { ...opts, pin: true }
        );
        // บันทึกทุกห้องที่แผงไปอยู่จริง ส่วนแผงที่แอดมินลบไปเองแล้ว
        // (สแกนครบและไม่เจอ) ถอดออกจากทะเบียน จะได้ไม่สร้างกลับเองตอนซิงก์
        if ((result.posted || result.updated) && channel?.id) {
            // แผงเพิ่งวางหรือแก้ใบเดิม ผลสแกนเก่าที่บอกไม่เจอแผง
            // ต้องไม่ค้างกันแผงหลักรอบถัดไปจนยังบอก 7/8 อยู่
            shopPanelScanCache.delete(guildId);
            await recordRoleShopPanelChannel(guildId, channel.id, result.messageId);
        } else if (opts.createIfMissing === false && result.scanKnown && !result.found && channel?.id) {
            await forgetRoleShopPanelChannel(guildId, channel.id);
        }
        const withChannel = { ...result, channelId: channel?.id || '', channelName: channel?.name || '' };
        return opts.returnResult ? withChannel : result.posted;
    }

    // ฐานกับไฟล์สำเนาว่างหมดแต่แผงขายยศยังวางอยู่มีรายการครบ
    // (ย้ายเครื่อง ฐานเริ่มใหม่ หรือบอทเก่าค้างคนละฐาน) อ่านรายการ
    // จากข้อความแผงเดิมกลับเข้าฐานและสำเนา แผงหลักกับแผงจำลอง
    // จะได้เห็นชุดเดียวกับแผงขายยศ ไม่บอกไม่มีของขายสวนกันอีก
    // เจ้าของลบหมดเองหลังวางแผงมีเครื่องหมายกำกับ ไม่กู้ทับการลบนั้น
    const roleShopRecoveryCache = new Map();
    async function scanRoleShopPanelItems(channel) {
        if (!channel?.messages?.fetch) return null;
        const markers = ['meovv_roleshop_pick', 'meovv_guild_bal', 'meovv_guild_topup'];
        // อ่านลึกเท่าตัวแก้แผงประจำห้อง เดิมอ่านแค่ 50 ข้อความล่าสุด
        // แผงจมลึกในห้องหน้าร้านเลยไม่เจอ แล้วตัวรีเฟรชแก้แผงใบนั้น
        // เป็นว่าง หลักฐานชุดสุดท้ายหาย รายการค้างศูนย์ซ้ำทุกรุ่น
        const { candidates, readAny } = await guildSettingsMerge
            .fetchPanelCandidateMessages(channel, message =>
                panelMessageMatches(message, client.user.id, markers));
        for (const message of candidates) {
            const items = guildSettingsMerge.parseRoleShopPanelMessage(message);
            if (items.length) {
                return {
                    items,
                    channelId: channel.id,
                    messageId: message.id,
                    timestampMs: message.editedTimestamp || message.createdTimestamp || 0
                };
            }
        }
        // บรรทัดรายการโดนแก้เป็นว่างไปแล้ว แต่เมนูเลือกยศหรือช่อง
        // จำนวนรายการยังเหลือบนแผงเดิม ส่งหลักฐานนั้นกลับไปตั้ง
        // รายการเดิมคู่ยศจริง เดิมทางนี้อ่านแค่บรรทัดรายการ แผงหลัก
        // กับแผงจำลองเลยค้างศูนย์ทั้งที่เมนูเดิมยังเป็นหลักฐานอยู่
        for (const message of candidates) {
            const evidence = guildSettingsMerge.parseRoleShopPanelEvidence(message);
            if (evidence.options.length || evidence.declaredCount > 0) {
                return {
                    items: [],
                    evidence,
                    channelId: channel.id,
                    messageId: message.id,
                    timestampMs: message.editedTimestamp || message.createdTimestamp || 0
                };
            }
        }
        // อ่านห้องได้จริงแต่ไม่มีแผงหลักฐาน บอกผู้เรียกแยกจากอ่านไม่ได้
        // ผลว่างจากรอบที่อ่านไม่ได้ห้ามจำไว้กันการกู้รอบหน้า
        return readAny ? { items: [], evidence: null, readAny: true } : null;
    }

    async function recoverRoleShopItemsFromPanel(guild, settings, force = false) {
        if (!guild || guildSettingsMerge.roleShopItemsOf(settings).length) return settings;
        const cached = roleShopRecoveryCache.get(guild.id);
        if (!force && cached && Date.now() - cached.at < 5 * 60 * 1000) return settings;
        const registryEntries = loadRoleShopPanelRegistry(guild.id);
        const registryRooms = registryEntries
            .map(entry => guild.channels.cache.get(entry.channelId))
            .filter(Boolean);
        const shopRoom = findSetupRoom(guild, 'shop');
        const ordered = [];
        const seenIds = new Set();
        const pushRoom = room => {
            if (room?.messages?.fetch && room.isTextBased?.()
                && room.type !== ChannelType.GuildCategory && !seenIds.has(room.id)) {
                seenIds.add(room.id);
                ordered.push(room);
            }
        };
        registryRooms.forEach(pushRoom);
        pushRoom(shopRoom);
        [...guild.channels.cache.values()]
            .filter(room => !/กฎ|กติกา|ระเบียบ|\brules?\b/i.test(room.name || '')
                && /หน้าร้าน|ร้านเกม|ร้านค้า|ร้านยศ|shop|store/i.test(room.name || ''))
            .forEach(pushRoom);
        [...guild.channels.cache.values()].slice(0, 60).forEach(pushRoom);
        let found = null;
        // ทะเบียนรู้เลขข้อความแผงอยู่แล้ว ดึงใบนั้นตรง ๆ ก่อนไล่ประวัติ
        // แผงจมลึกเกินเพดานสแกนในห้องคุยเยอะก็ยังเจอหลักฐานใบเดิม
        for (const entry of registryEntries) {
            if (found || !entry.messageId) continue;
            const room = guild.channels.cache.get(entry.channelId);
            if (!room?.messages?.fetch) continue;
            const message = await room.messages.fetch(entry.messageId)
                .catch(() => null);
            if (!message || !panelMessageMatches(message, client.user.id,
                ['meovv_roleshop_pick', 'meovv_guild_bal', 'meovv_guild_topup'])) {
                continue;
            }
            const items = guildSettingsMerge.parseRoleShopPanelMessage(message);
            const evidence = items.length ? null
                : guildSettingsMerge.parseRoleShopPanelEvidence(message);
            if (items.length || evidence?.options?.length
                || evidence?.declaredCount > 0) {
                found = {
                    items,
                    evidence,
                    channelId: room.id,
                    messageId: message.id,
                    timestampMs: message.editedTimestamp
                        || message.createdTimestamp || 0
                };
            }
        }
        let scannedKnownRoom = Boolean(found);
        let scannedAllRooms = ordered.length > 0;
        const knownRoomIds = new Set([
            ...registryRooms.map(room => room.id),
            ...(shopRoom ? [shopRoom.id] : [])
        ]);
        for (let i = 0; i < ordered.length && !found; i += 12) {
            const batchRooms = ordered.slice(i, i + 12);
            const results = await Promise.all(
                batchRooms.map(room => scanRoleShopPanelItems(room).catch(() => null)));
            results.forEach((result, index) => {
                if (result?.readAny || result?.items?.length || result?.evidence) {
                    if (knownRoomIds.has(batchRooms[index].id)) scannedKnownRoom = true;
                } else {
                    scannedAllRooms = false;
                }
            });
            found = results.find(result => result?.items?.length)
                || results.find(result => result?.evidence) || null;
        }
        // จำผลว่างเฉพาะรอบที่อ่านห้องแผงจริงหรืออ่านครบทุกห้อง
        // บอทเพิ่งขึ้นห้องยังเข้าแคชไม่ครบหรืออ่านประวัติไม่ได้
        // ผลว่างรอบนั้นห้ามกันการกู้รอบหน้าไปอีกห้านาที
        if (found || scannedKnownRoom || scannedAllRooms) {
            roleShopRecoveryCache.set(guild.id, { at: Date.now(), found: Boolean(found) });
        }
        if (!found) return settings;
        if (!found.items.length && found.evidence) {
            // หลักฐานเมนู/จำนวนบนแผงที่แก้หลังเครื่องหมายลบเก่า
            // คือรายการกลับมาขายอีกจริง กู้ได้กติกาเดียวกับบรรทัด
            // รายการ เซิร์ฟใหม่แผงว่างล้วนไม่มีหลักฐานนี้ ไม่เดาให้
            // เจ้าของลบหลังวางแผง ตัวตรวจเวลาข้างล่างปฏิเสธเอง
            if (!guildSettingsMerge.canSeedFromPanelEvidence(
                settings, found.timestampMs)) return settings;
            const guildRoles = [...guild.roles.cache.values()].map(role => ({
                id: String(role.id || ''),
                name: String(role.name || ''),
                managed: Boolean(role.managed),
                dangerous: (role.permissions?.bitfield !== undefined
                    && (BigInt(role.permissions.bitfield) & FALLBACK_DANGEROUS_MASK) !== 0n)
            }));
            found = {
                ...found,
                items: guildSettingsMerge.seedRoleShopItemsFromPanelEvidence(
                    found.evidence, guildRoles)
            };
            if (!found.items.length) return settings;
        }
        if (!guildSettingsMerge.canRecoverFromPanel(settings, found.timestampMs)) {
            return settings;
        }
        await recordRoleShopPanelChannel(guild.id, found.channelId, found.messageId)
            .catch(() => null);
        console.log(`[roleShop] กู้รายการยศ ${found.items.length} รายการจากแผงเดิม เซิร์ฟ ${guild.id} รุ่น ${BOT_VERSION} เครื่อง ${BOT_INSTANCE_ID}`);
        return adoptRoleShopItems(guild.id, settings, found.items);
    }

    // ค่าตั้งค่าชุดเดียวสำหรับแผง: โฮสต์ สำเนา และแผงเดิมที่วางอยู่
    async function loadGuildSettingsForPanel(guild, guildId = '', forceRecovery = false) {
        const settings = await loadGuildSettingsFresh(guild?.id || guildId || '');
        if (!guild) return settings;
        return recoverRoleShopItemsFromPanel(guild, settings, forceRecovery)
            .catch(() => settings);
    }

    // รีเฟรชแผงร้านยศทุกแผงหลังบันทึกบนเว็บหรือสลับโหมดจำลอง:
    // ห้องหน้าร้านของตัวติดตั้ง ทุกห้องในทะเบียน ห้องชื่อแนวร้าน
    // และห้องข้อความที่เหลือทุกห้อง แผงวางห้องไหนต้องแก้ตามทุกห้อง
    // ไม่งั้นแผงห้องนั้นค้างสถานะโหมดจำลองกับรายการยศชุดเก่า
    // เจอแผงเดิมแก้ข้อความเดิม ไม่เจอแผงก็ไม่สร้างแผงใหม่เอง
    async function refreshRoleShopPanel(guild, settings = {}) {
        await discordSyncReady;
        // ค่าที่ส่งมารายการว่างแต่ค่าชุดเดียวจากโฮสต์/สำเนามีรายการจริง
        // ห้ามรีเฟรชแผงสาธารณะเป็น 0 รายการ สลับโหมดจำลองอย่างเดียว
        // ต้องไม่ทำให้ยศขายหายจากแผง
        if (!Array.isArray(settings.roleShopItems) || settings.roleShopItems.length === 0) {
            // ค่าที่ส่งมาว่างไม่ใช่คำสั่งล้างแผง กู้ชุดเดิมจากโฮสต์ สำเนา
            // หรือแผงที่วางอยู่ก่อนเสมอ เจ้าของลบหมดเองมีเครื่องหมายกำกับ
            // ในค่าชุดสด ตัวกู้จะไม่ฟื้นรายการทับการลบนั้น
            const fresh = await loadGuildSettingsForPanel(guild, '', true);
            if (Array.isArray(fresh.roleShopItems) && fresh.roleShopItems.length) {
                settings = guildSettingsMerge.mergeGuildSettings(
                    { ...settings, roleShopItems: fresh.roleShopItems }, fresh);
            } else if (fresh.roleShopClearedAt) {
                settings = { ...settings, roleShopClearedAt: fresh.roleShopClearedAt };
            }
        }
        // รีเฟรชแผงแล้วรายการยังว่างและเจ้าของไม่ได้ลบหมดเอง กู้เอง
        // จากออเดอร์เดิม ยศชื่อตรงชุดเริ่มต้น หรือสร้างชุดเริ่มต้นให้
        // แผงที่รีเฟรชรอบนี้เลยมีเมนูเลือกยศกลับมาทันที ไม่ค้างศูนย์
        if (!guildSettingsMerge.roleShopItemsOf(settings).length
            && !String(settings.roleShopClearedAt || '').trim()) {
            const recovery = await ensureRoleShopItemsRecovered(guild, settings)
                .catch(() => null);
            if (recovery?.recovered) settings = recovery.settings;
        }
        const storedShopId = loadBotLocalSettings(guild.id).setupRoomIds?.shop || '';
        const registry = loadRoleShopPanelRegistry(guild.id);
        const channels = [...guild.channels.cache.values()]
            .filter(ch => ch?.isTextBased?.() && ch.type !== ChannelType.GuildCategory)
            .map(ch => ({ id: ch.id, name: ch.name, type: ch.type }));
        // ห้องในทะเบียนที่ถูกลบไปแล้ว ถอดออก ไม่ค้างให้ซิงก์พลาดทุกครั้ง
        for (const entry of registry) {
            if (!guild.channels.cache.get(entry.channelId)) {
                await forgetRoleShopPanelChannel(guild.id, entry.channelId);
            }
        }
        const plan = discordSyncApi?.planRoleShopPanelSync
            ? discordSyncApi.planRoleShopPanelSync({ registry, storedShopId, channels })
            : channels
                .filter(ch => ch.id === storedShopId || (!/กฎ|กติกา|ระเบียบ|\brules?\b/i.test(ch.name || '') && /หน้าร้าน|ร้านเกม|ร้านค้า|ร้านยศ|shop|store/i.test(ch.name || '')))
                .map(ch => ({ channelId: ch.id, channelName: ch.name, source: 'fallback' }));
        const plannedIds = new Set(plan.map(target => target.channelId));
        const targets = [...plan, ...channels
            .filter(ch => !plannedIds.has(ch.id))
            .slice(0, Math.max(0, 60 - plan.length))
            .map(ch => ({ channelId: ch.id, channelName: ch.name, source: 'any-room' }))];
        const { safeItems, blockedItems } = await partitionRoleShopItems(guild, settings.roleShopItems);
        const panels = [];
        for (let i = 0; i < targets.length; i += 6) {
            const batch = targets.slice(i, i + 6);
            const results = await Promise.all(batch.map(async target => {
                const channel = guild.channels.cache.get(target.channelId);
                if (!channel?.isTextBased?.()) return null;
                const result = await postOrUpdateRoleShopPanel(
                    channel, guild.id,
                    roleShopPanelSettings(settings, { safeItems, blockedItems }),
                    { createIfMissing: false, returnResult: true }
                ).catch(() => null);
                return result?.updated
                    ? {
                        channelId: channel.id,
                        channelName: channel.name,
                        messageId: result.messageId,
                        removedDuplicates: result.removedDuplicates,
                        source: target.source
                    }
                    : null;
            }));
            panels.push(...results.filter(Boolean));
        }
        return {
            refreshed: panels.length > 0,
            refreshedCount: panels.length,
            panels,
            panelChannelIds: loadRoleShopPanelRegistry(guild.id).map(e => e.channelId),
            channelId: panels[0]?.channelId || '',
            channelName: panels[0]?.channelName || '',
            messageId: panels[0]?.messageId || '',
            removedDuplicates: panels.reduce((sum, p) => sum + (p.removedDuplicates || 0), 0),
            blockedRoleShopItems: blockedItems.length
        };
    }

    // สลับโหมดจำลองจากแผงใน Discord ก็ต้องรีเฟรชแผงขายยศทุกห้องเหมือน
    // บันทึกจากเว็บ ไม่งั้นแผงสาธารณะค้างเขียนว่าเปิดโหมดอยู่ทั้งที่ปิดแล้ว
    TestMode.setRoleShopPanelRefresher((guild, settings) => refreshRoleShopPanel(guild, settings));
    // แผงจำลองอ่านค่าชุดเดียวกับเว็บและแผงหลักผ่านตัวอ่านนี้
    // ไม่นับยศจาก store ของตัวเองจนเห็นศูนย์ทั้งที่เว็บมีรายการอยู่
    TestMode.setGuildSettingsProvider?.(guildId =>
        loadGuildSettingsForPanel(client.guilds.cache.get(guildId), guildId));

    // ห้องซ้ำที่ระบบสร้างเอง: ลบได้เฉพาะเมื่อว่างหรือมีแต่ข้อความของบอท
    // มีข้อความของคนอยู่เก็บห้องไว้ แค่ตัดรหัสระบบออกจากหัวข้อให้อ่านรู้เรื่อง
    // หลักฐานประจำห้องซ้ำ: มีแผงของบอทไหม มีข้อความคนไหม อ่านประวัติ
    // ครบไหม อ่านไม่ครบถือว่าพิสูจน์ไม่ได้ว่าห้องว่าง ห้ามลบเด็ดขาด
    async function setupRoomEvidence(room, panelMarkers = []) {
        if (!room?.messages?.fetch) {
            return {
                hasBotPanel: false, hasHumanMessage: true, humanMessageCount: null,
                historyKnown: false, scanned: 0, hasRoleShopItems: null,
                hasBotOverwrite: roomHasBotOverwrite(room, client.user?.id || '')
            };
        }
        // ไล่ประวัติทีละหน้า เจอข้อความคนแล้วยังค้นแผงต่อจนครบ
        // แผงอาจอยู่เก่ากว่าข้อความคน หยุดก่อนจะตัดสินว่าไม่มีแผงผิด
        let before;
        let scanned = 0;
        let hasBotPanel = false;
        let hasBotMessage = false;
        let hasHumanMessage = false;
        let sawRoleShopPanel = false;
        let hasRoleShopItems = false;
        let humanMessageCount = 0;
        const inspectRoleShopPanel = message => {
            if (!panelMarkers.includes('meovv_roleshop_pick')) return;
            if (!panelMessageMatches(message, client.user.id, ['meovv_roleshop_pick', 'meovv_guild_bal', 'meovv_guild_topup'])) return;
            sawRoleShopPanel = true;
            try {
                if (guildSettingsMerge.parseRoleShopPanelMessage(message).length) hasRoleShopItems = true;
            } catch {}
        };
        const countedHumanIds = new Set();
        let reachedEnd = false;
        const pinned = await room.messages.fetchPinned?.().catch(() => null);
        if (pinned) {
            for (const message of pinned.values()) {
                // ข้อความปักหมุดของสมาชิกก็นับเป็นข้อความคน เดิมดูเฉพาะ
                // ข้อความบอท ห้องที่มีแต่หมุดของคนเลยรายงานเหตุผลผิด
                if (!message.author?.bot && !countedHumanIds.has(String(message.id))) {
                    countedHumanIds.add(String(message.id));
                    humanMessageCount++;
                    hasHumanMessage = true;
                }
                if (String(message.author?.id || '') === String(client.user.id)) {
                    hasBotMessage = true;
                    if (panelMarkers.length && panelMessageMatches(message, client.user.id, panelMarkers)) {
                        hasBotPanel = true;
                    }
                    inspectRoleShopPanel(message);
                }
            }
        }
        for (let page = 0; page < 5; page++) {
            const batch = await room.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
            if (!batch) break;
            const messages = [...batch.values()];
            for (const message of messages) {
                scanned++;
                if (!message.author?.bot) {
                    hasHumanMessage = true;
                    if (!countedHumanIds.has(String(message.id))) {
                        countedHumanIds.add(String(message.id));
                        humanMessageCount++;
                    }
                }
                if (String(message.author?.id || '') === String(client.user.id)) {
                    hasBotMessage = true;
                    if (panelMarkers.length && panelMessageMatches(message, client.user.id, panelMarkers)) {
                        hasBotPanel = true;
                    }
                    inspectRoleShopPanel(message);
                }
            }
            if (batch.size < 100) { reachedEnd = true; break; }
            before = messages.at(-1)?.id;
            if (!before) break;
        }
        return {
            // ห้องที่ไม่มีแผงประจำ (แจ้งเตือน/พูดคุย) ใช้ข้อความของบอทเอง
            // เป็นหลักฐานแทน ร่วมกับชื่อ+หัวข้อมาตรฐานเป๊ะในชั้นวางแผน
            hasBotPanel: panelMarkers.length ? hasBotPanel : hasBotMessage,
            // สิทธิ์แยกของบอทที่ตัวสร้างห้องใส่ไว้เอง พิสูจน์ห้องชื่อแต่ง
            // ที่ไม่มีแผงอย่างห้องทีมงานจากแบบร่างได้
            hasBotOverwrite: roomHasBotOverwrite(room, client.user.id),
            hasHumanMessage,
            humanMessageCount,
            // อ่านถึงต้นประวัติแล้วคือรู้ประวัติครบ ไม่ว่าจะมีข้อความคน
            // หรือไม่ เดิมห้องมีข้อความคนถูกตีว่าอ่านประวัติไม่ครบเสมอ
            // หลักฐานสิทธิ์แยกของบอทเลยพิสูจน์ห้องระบบไม่ได้ แผงซ้ำของ
            // บอทในห้องนั้นไม่ถูกลบ และห้องซ้ำค้างโดยไม่มีเหตุผลชัด
            // ชั้นวางแผนยังเก็บห้องที่มีข้อความคนไว้เสมอ ไม่ลบห้องทิ้ง
            historyKnown: reachedEnd,
            scanned,
            // เจอแผงขายยศและอ่านรายการได้คือมีของจริง เจอแผงแต่อ่านครบ
            // แล้วไม่มีรายการคือแผงเปล่า อ่านไม่ครบและยังไม่เจอรายการ
            // คงค่าไม่รู้ไว้ ตัววางแผนจะได้ไม่ลบหลักฐานชุดสุดท้าย
            hasRoleShopItems: hasRoleShopItems ? true
                : (sawRoleShopPanel && reachedEnd ? false : null)
        };
    }

    // ห้องซ้ำที่ระบบสร้างเอง: ลบห้องได้เฉพาะเมื่อพิสูจน์ได้และว่างจริง
    // มีข้อความของคนอยู่หรืออ่านประวัติไม่ครบ เก็บห้องไว้ทั้งห้อง
    // แต่ลบแผงซ้ำของบอทในห้องนั้นออก แผงประจำมีที่ห้องหลักที่เดียว
    // ห้องตั๋วส่วนตัวที่เปิดค้างอยู่ไม่แตะเลยทั้งห้องและแผง
    // ตรวจซ้ำตรงนี้อีกชั้นก่อนลบเสมอ ไม่เชื่อแผนอย่างเดียว
    async function cleanupDuplicateSetupRoom(room, { key = '', standardNames = [], standardTopics = [], storedId = '' } = {}) {
        if (!room) return false;
        const keepRoom = async () => {
            if (/meovv:auto:/i.test(String(room.topic || '')) && room.setTopic) {
                await room.setTopic(cleanRoomTopic(room.topic, `ห้อง ${room.name}`), 'meovv หัวข้อห้องภาษาไทย').catch(() => null);
            }
            return false;
        };
        if (storedId && String(room.id) === String(storedId)) return keepRoom();
        if (/^ticket-/i.test(String(room.name || ''))) return false;
        await Promise.all([discordSyncReady, onboardingReady, panelDedupeReady]);
        const standard = discordSyncApi?.SETUP_ROOM_STANDARD?.[key] || null;
        const names = standardNames.length ? standardNames : [...(standard?.names || [])];
        const topics = standardTopics.length ? standardTopics : [...(standard?.topics || [])];
        const evidence = await setupRoomEvidence(room, standard?.panelMarkers || []);
        const proven = discordSyncApi?.isProvenDuplicateSetupRoom
            ? discordSyncApi.isProvenDuplicateSetupRoom(
                {
                    id: room.id, name: room.name, topic: room.topic || '',
                    hasBotPanel: evidence.hasBotPanel,
                    hasBotOverwrite: evidence.hasBotOverwrite,
                    hasHumanMessage: evidence.hasHumanMessage,
                    historyKnown: evidence.historyKnown,
                    scanned: evidence.scanned,
                    nameMatchesKey: systemRoomKeyForChannel(room) === key
                },
                { key, standardNames: names, standardTopics: topics })
            : new RegExp(`meovv:auto:${key}\\b`, 'i').test(String(room.topic || ''));
        if (!proven) return keepRoom();
        if (evidence.hasHumanMessage || !evidence.historyKnown) {
            await removeBotPanelMessages(room, client.user.id, [...(standard?.panelMarkers || [])])
                .catch(() => 0);
            return keepRoom();
        }
        return room.delete('meovv เก็บกวาดห้องซ้ำที่ระบบสร้างเอง').then(() => true).catch(() => false);
    }

    // เก็บกวาดห้องระบบซ้ำทุกชนิดในคราวเดียว รวมห้องที่แบบปัจจุบันไม่ได้
    // สร้างตอนเริ่ม (เช่น ห้องตั๋ว/การ์ดของแบบชุมชน) เดิมห้องกลุ่มนี้ไม่มี
    // ใครตัดสินเลยค้างเป็นสองห้องตลอด ห้องหลักตัดสินด้วยกฎคงที่ใน
    // lib/guildCleanup.js ห้องว่างที่พิสูจน์ได้ลบ ห้องมีข้อความคนเก็บห้อง
    // ลบเฉพาะแผงซ้ำ ห้องพิสูจน์ไม่ได้ไม่แตะ ตั๋วส่วนตัวไม่เข้าแผน
    // protectIds คือห้องที่เพิ่งวางแผงไป ห้ามลบหรือถอดแผงในรอบเดียวกัน
    async function sweepDuplicateSetupRooms(guild, { keys = null, protectIds = [] } = {}) {
        const empty = { removed: [], kept: [] };
        await Promise.all([guildCleanupReady, discordSyncReady, autoSetupReady, onboardingReady]);
        if (!guildCleanupApi?.planDuplicateSetupRoomSweep || !guild?.channels?.cache) return empty;
        const wantedKeys = Array.isArray(keys) && keys.length ? new Set(keys) : null;
        const protectedIds = new Set(protectIds.map(String));
        const storedRoomIds = loadBotLocalSettings(guild.id).setupRoomIds || {};
        const channels = [];
        for (const c of guild.channels.cache.values()) {
            if (c.type !== ChannelType.GuildText && c.type !== ChannelType.GuildAnnouncement) continue;
            if (/^ticket-/i.test(String(c.name || ''))) continue;
            const key = systemRoomKeyForChannel(c);
            const base = {
                id: c.id, name: c.name, type: c.type, topic: c.topic || '',
                parentId: c.parentId || '', position: c.rawPosition ?? 0,
                hasBotOverwrite: roomHasBotOverwrite(c, client.user?.id || ''),
                botCanSee: botCanSeeRoom(c, client.user?.id || '')
            };
            if (key && (!wantedKeys || wantedKeys.has(key)) && c.isTextBased?.()) {
                const markers = discordSyncApi?.SETUP_ROOM_STANDARD?.[key]?.panelMarkers || [];
                channels.push({ ...base, ...(await setupRoomEvidence(c, [...markers])) });
            } else {
                channels.push(base);
            }
        }
        const plan = guildCleanupApi.planDuplicateSetupRoomSweep({
            guildId: guild.id,
            bot: { id: client.user?.id || '' },
            channels,
            setupRoomIds: storedRoomIds
        });
        const removed = [];
        const kept = [];
        const seenKept = new Set();
        const pushKept = (id, line) => {
            if (seenKept.has(String(id))) return;
            seenKept.add(String(id));
            kept.push(line);
        };
        for (const action of plan.actions) {
            if (wantedKeys && !wantedKeys.has(action.key)) continue;
            const room = guild.channels.cache.get(action.id);
            const keeperMention = action.keeperId ? `<#${action.keeperId}>` : '';
            if (!room) continue;
            if (protectedIds.has(String(action.id))) {
                pushKept(action.id,
                    `<#${action.id}> เป็นห้องที่เพิ่งวางแผงไป เก็บไว้ก่อน ห้องหลักที่เก็บไว้คือ ${keeperMention}`);
                continue;
            }
            const standard = discordSyncApi?.SETUP_ROOM_STANDARD?.[action.key] || null;
            if (action.action === 'delete_room') {
                // ตรวจซ้ำอีกชั้นก่อนลบจริง ไม่เชื่อแผนอย่างเดียว
                const deleted = await cleanupDuplicateSetupRoom(room, {
                    key: action.key,
                    standardNames: [...(standard?.names || [])],
                    standardTopics: [...(standard?.topics || [])],
                    storedId: storedRoomIds[action.key] || ''
                }).catch(() => false);
                if (deleted) {
                    removed.push(
                        `ห้อง ${action.name} เป็นห้องซ้ำที่สร้างเองและว่างจริง ลบแล้ว ห้องหลักที่เก็บไว้คือ ${keeperMention}`);
                } else {
                    pushKept(action.id,
                        `<#${action.id}> เก็บห้องไว้ ลบเฉพาะแผงซ้ำของบอท ห้องหลักที่เก็บไว้คือ ${keeperMention}`);
                }
            } else if (action.action === 'delete_panel_only') {
                await removeBotPanelMessages(room, client.user.id, [...(standard?.panelMarkers || [])])
                    .catch(() => 0);
                pushKept(action.id,
                    `<#${action.id}> ${action.reasonTh} ห้องหลักที่เก็บไว้คือ ${keeperMention}`);
            } else {
                pushKept(action.id,
                    `<#${action.id}> ${action.reasonTh} ห้องหลักที่เก็บไว้คือ ${keeperMention}`);
            }
        }
        // หมวดซ้ำเชิงหน้าที่ที่ว่างแล้ว (WELCOME คู่หมวดเริ่มต้นใช้งาน
        // เป็นต้น) ลบต่อในรอบเดียวกัน ยังมีห้องอยู่ข้างในเก็บไว้พร้อม
        // เหตุผลรายหมวด ไม่ย้ายหรือลบห้องของสมาชิกเอง
        if (guildCleanupApi?.planDuplicateSetupCategorySweep) {
            const categoryPlan = guildCleanupApi.planDuplicateSetupCategorySweep({
                guildId: guild.id,
                bot: { id: client.user?.id || '' },
                channels: [...guild.channels.cache.values()].map(c => ({
                    id: c.id, name: c.name, type: c.type,
                    parentId: c.parentId || '', topic: c.topic || ''
                })),
                setupCategoryIds: loadBotLocalSettings(guild.id).setupCategoryIds || {}
            });
            for (const action of categoryPlan.actions) {
                const category = guild.channels.cache.get(action.id);
                if (!category) continue;
                if (action.action !== 'delete_category') {
                    pushKept(action.id, action.reasonTh);
                    continue;
                }
                // เช็กว่างซ้ำตรงนี้อีกชั้นก่อนลบ ไม่เชื่อแผนอย่างเดียว
                const stillHasChildren = [...guild.channels.cache.values()]
                    .some(c => String(c.parentId || '') === String(action.id));
                if (stillHasChildren) {
                    pushKept(action.id,
                        `หมวด "${action.name}" ยังมีห้องอยู่ข้างใน เก็บไว้ก่อน `
                        + 'ไม่ย้ายหรือลบห้องของสมาชิกเอง');
                    continue;
                }
                const deleted = await category.delete(
                    'meovv ลบหมวดซ้ำเชิงหน้าที่ที่ว่างแล้ว')
                    .then(() => true).catch(() => false);
                if (deleted) {
                    removed.push(
                        `หมวด "${action.name}" ทำหน้าที่เดียวกับหมวดหลัก `
                        + `"${action.keeperName}" และว่างแล้ว ลบหมวดซ้ำแล้ว`);
                } else {
                    pushKept(action.id,
                        `หมวด "${action.name}" ว่างแล้วแต่ลบไม่ได้ บอทอาจขาดสิทธิ์`
                        + 'จัดการห้อง เจ้าของเติมสิทธิ์แล้วกดตั้งค่าทั้งหมดอีกครั้ง');
                }
            }
        }
        return { removed, kept };
    }

    // แผงปัจจุบันของแต่ละชนิด ใช้รีเฟรชแผงเก่าในห้องระบบโดยแก้ข้อความ
    // เดิม รูปชัดจากทะเบียนภาพแจกฟรีทุกใบ ไม่สร้างรูปเอง
    async function currentSystemPanelPayload(kind, guild, context = {}) {
        // แผงรีเฟรชต้องหยิบอิโมจิเคลื่อนไหวจากเซิร์ฟเวอร์จริงก่อนประกอบ
        // ปุ่ม เดิมอ่านแคชอย่างเดียว แคชไม่มีตัวที่อัปโหลดไว้ (บอทเพิ่ง
        // เริ่ม อีกโปรเซสอัปโหลด หรือเจ้าของอัปโหลดเอง) ปุ่มเลยนิ่งต่อ
        // ทั้งที่แผงถูกตัดสินว่าเก่าเพราะปุ่มไม่ขยับและกำลังจะรีเฟรช
        if (kind === 'ticket') {
            await ensureGuildAnimatedEmoji(guild, 'ticket').catch(() => null);
        } else if (kind === 'welcome' || kind === 'verify') {
            await ensureGuildAnimatedEmoji(guild, 'sparkles').catch(() => null);
        } else if (kind === 'cards' || kind === 'faq' || kind === 'antiraid' || kind === 'cleanup' || kind === 'shop_home' || kind === 'testmode' || kind === 'guide' || kind === 'roleshop') {
            // แผงพวกนี้ใช้ปุ่มอิโมจิร้านค้าหลายตัว เตรียมทั้งชุดก่อนประกอบ
            // แผงเก่าที่ปุ่มยังนิ่งรีเฟรชแล้วปุ่มขยับทันทีในรอบเดียวกัน
            await ensureGuildShopEmojiSet(guild).catch(() => null);
        }
        // แผงจำลอง/คู่มือ/ร้านยศต้องอ่านค่าชุดเดียวกับเว็บและแผงหลัก
        // เดิมอ่านสำเนาในเครื่องอย่างเดียว สำเนาว่างรอบเดียวแผงจำลอง
        // รีเฟรชแล้วรายการยศจาก 3 เหลือ 0 ทั้งที่เว็บยังมีครบ
        let settings = context.settings
            || (['testmode', 'guide', 'roleshop'].includes(kind)
                ? await loadGuildSettingsForPanel(guild).catch(() => loadGuildSettings(guild.id))
                : loadGuildSettings(guild.id));
        // ค่าที่ผู้เรียกส่งมารายการยศว่าง แต่ชุดล่าสุดมีรายการจริง
        // รวมด้วยกติกากลางก่อนประกอบแผง รีเฟรชต้องไม่ทำรายการหาย
        if (['testmode', 'guide', 'roleshop'].includes(kind)
            && !guildSettingsMerge.roleShopItemsOf(settings).length) {
            const fresh = await loadGuildSettingsForPanel(guild, '', true)
                .catch(() => null);
            if (fresh && guildSettingsMerge.roleShopItemsOf(fresh).length) {
                settings = guildSettingsMerge.mergeGuildSettings(settings, fresh);
            }
        }
        const ownerInteraction = {
            guild,
            guildId: guild.id,
            user: { id: guild.ownerId || '' },
            memberPermissions: { has: () => true }
        };
        switch (kind) {
            case 'cleanup':
                return cleanupPanelPayload(ownerInteraction);
            case 'testmode': {
                const on = settings.testMode === true;
                const hasPhone = /^0[689]\d{8}$/.test(String(settings.walletPhone || ''))
                    && settings.walletPhone !== '0800000000';
                const btn = (id, label, style = ButtonStyle.Secondary, disabled = false) =>
                    new ButtonBuilder().setCustomId(id).setLabel(label)
                        .setStyle(style).setDisabled(disabled);
                return {
                    embeds: [currentPanelEmbed(
                        '🧪 แผงควบคุมโหมดจำลอง',
                        [
                            `สถานะโหมดจำลอง: **${on ? '🟢 เปิดอยู่' : '⚪ ปิดอยู่'}**`,
                            // รายการยศชุดเดียวกับแผงขายยศจริง อ่านค่าตั้งค่า
                            // ชุดเดียวกัน ไม่แยกนับจากที่เก็บคนละแห่ง
                            `เบอร์รับเงินร้านยศ: **${hasPhone ? '🟢 ตั้งแล้ว' : '🔴 ยังไม่ตั้ง'}** · รายการยศที่ขาย: **${guildSettingsMerge.roleShopItemsOf(settings).length} รายการ**`,
                            on
                                ? 'กดปุ่มด้านล่างใช้ได้เลย เหรียญและออเดอร์จำลองแยกจากของจริงทั้งหมด อนุมัติแล้วก็ไม่มอบยศหรือของจริง'
                                : 'โหมดจำลองปิดอยู่ เจ้าของเซิร์ฟเวอร์หรือแอดมินกดเปิดโหมดจำลองเพื่อเริ่มใช้',
                            '-# ปิดโหมดเมื่อไร เหรียญจำลองใช้ต่อไม่ได้ทันที'
                        ].join('\n'),
                        on ? 0x22c55e : 0x94a3b8
                    )],
                    components: [
                        new ActionRowBuilder().addComponents(
                            btn(on ? 'meovv_test_off' : 'meovv_test_on',
                                on ? 'ปิดโหมดจำลอง' : 'เปิดโหมดจำลอง',
                                on ? ButtonStyle.Danger : ButtonStyle.Success),
                            btn('meovv_test_daily', 'รับเหรียญจำลองรายวัน', ButtonStyle.Primary, !on),
                            btn('meovv_test_pack', 'เปิดซองจำลอง', ButtonStyle.Primary, !on),
                            btn('meovv_test_order', 'สร้างออเดอร์จำลอง', ButtonStyle.Primary, !on)
                        ),
                        new ActionRowBuilder().addComponents(
                            btn('meovv_test_role_buy', 'ซื้อยศจำลอง (เครดิตจำลอง)', ButtonStyle.Success, !on),
                            btn('meovv_test_panel', 'รีเฟรชสถานะ')
                        ),
                        // แถวผู้จัดการต้องอยู่ครบหลังรีเฟรช ตัวรับปุ่มตรวจสิทธิ์เอง
                        new ActionRowBuilder().addComponents(
                            btn('meovv_test_grant', 'เติมเหรียญให้สมาชิก', ButtonStyle.Secondary, !on),
                            btn('meovv_test_approve', 'อนุมัติสลิปจำลอง', ButtonStyle.Success, !on),
                            btn('meovv_test_reject', 'ปฏิเสธสลิปจำลอง', ButtonStyle.Danger, !on)
                        )
                    ]
                };
            }
            case 'antiraid':
                return antiRaidPanelPayload(guild.id, settings.automod);
            case 'control':
                return controlPanelPayload(ownerInteraction);
            case 'welcome': {
                await onboardingReady;
                // รีเฟรชต้องไม่ถอดปุ่มไปห้องยืนยันตัวตนออก เดิมทางนี้
                // ประกอบแผงเองมีแค่ปุ่มวิธีเริ่มต้น ปุ่มลิงก์เลยหายทุกครั้ง
                const verifyRoom = context.rooms?.verify
                    || findSetupRoom(guild, 'verify');
                return welcomePanelPayload(guild, {
                    welcomeEnabled: Boolean(settings.welcomeEnabled),
                    verifyRoomId: verifyRoom?.id || ''
                });
            }
            case 'verify':
                return {
                    embeds: [currentPanelEmbed('🛡️ ยืนยันตัวตน', 'กดปุ่มเดียว รับยศสมาชิกและเข้าห้องต่าง ๆ ได้เลย')],
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId(context.memberRole ? `meovv_verify:${context.memberRole.id}` : 'meovv_verify')
                            .setLabel('ยืนยันตัวตน').setEmoji(animatedButtonEmoji(guild, 'sparkles', '✅')).setStyle(ButtonStyle.Success)
                    )]
                };
            case 'ticket':
                return {
                    embeds: [currentPanelEmbed('🎫 ติดต่อทีมงาน', 'กดปุ่มเดียว เปิดห้องคุยส่วนตัวกับทีมงาน')],
                    components: [new ActionRowBuilder().addComponents(
                        ticketOpenButton(guild)
                    )]
                };
            case 'cards':
                return {
                    embeds: [currentPanelEmbed('🐾 การ์ดลูมาดริฟต์', 'กดปุ่มเปิดซอง รับเหรียญ และสะสมการ์ดต้นฉบับ')],
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('cc_open').setLabel('เปิดซอง').setEmoji(animatedButtonEmoji(guild, 'sparkles', '🐾')).setStyle(ButtonStyle.Primary),
                        new ButtonBuilder().setCustomId('cc_daily').setLabel('รับเหรียญวันนี้').setEmoji(animatedButtonEmoji(guild, 'free', '🎁')).setStyle(ButtonStyle.Success),
                        new ButtonBuilder().setCustomId('cc_coins').setLabel('เช็กเหรียญ').setEmoji(animatedButtonEmoji(guild, 'money', '👛')).setStyle(ButtonStyle.Secondary)
                    )]
                };
            case 'template': {
                await autoSetupReady;
                const tpl = context.template
                    || autoSetupApi?.SETUP_TEMPLATES?.[settings.setupTemplateId]
                    || autoSetupApi?.SETUP_TEMPLATES?.shop;
                if (!tpl || !autoSetupApi) return null;
                return {
                    embeds: [currentPanelEmbed(
                        '⚡ ตั้งค่าเซิร์ฟเวอร์ให้แล้ว',
                        `ห้อง ยศ แผง และกัน raid พร้อมใช้ กดปุ่มอย่างเดียว คู่มือเริ่มต้นอยู่ในห้องทีมงาน\nแบบปัจจุบัน: **${tpl.labelTh}**`
                    )],
                    components: [new ActionRowBuilder().addComponents(
                        ...Object.values(autoSetupApi.SETUP_TEMPLATES).map(t => new ButtonBuilder()
                            .setCustomId(`cp_template:${t.id}`).setLabel(`ใช้แบบ${t.labelTh}`)
                            .setEmoji(t.emoji)
                            .setStyle(t.id === tpl.id ? ButtonStyle.Success : ButtonStyle.Secondary))
                    )]
                };
            }
            case 'guide': {
                await Promise.all([controlPanelReady, autoSetupReady]);
                if (!controlPanelApi?.buildStarterGuidePayload || !autoSetupApi?.buildStarterGuide) return null;
                const tpl = context.template
                    || autoSetupApi.SETUP_TEMPLATES[settings.setupTemplateId]
                    || autoSetupApi.SETUP_TEMPLATES.shop;
                return controlPanelApi.buildStarterGuidePayload({
                    guide: autoSetupApi.buildStarterGuide(tpl.id, { guildName: guild.name }),
                    interestPacks: autoSetupApi.INTEREST_PACKS || [],
                    bannerUrl: ANIMATED_HEADER_URLS.guide,
                    thumbnailUrl: panelThumbnailUrl()
                });
            }
            case 'shop_home': {
                if (!HomePanel) return null;
                // HomePanel คงภาพเจ้าของตั้งเองไว้ และใช้ตะกร้า
                // เคลื่อนไหวเมื่อยังเป็นภาพตั้งต้น ไม่ทับภาพเจ้าของที่นี่
                return HomePanel(guild, animatedButtonEmoji);
            }
            case 'faq':
                return faqMenuPayload(guild);
            default:
                return null;
        }
    }

    // รีเฟรชแผงเก่าอัตโนมัติในห้องระบบทุกห้องหลัก: หาแผงของบอทเองที่
    // ข้อความยังมีคำว่าทดสอบ รูปเบลอ รูปพัง หรือมีแผงซ้ำ แล้วแก้ข้อความ
    // เดิมให้เป็นแผงปัจจุบัน ลบเฉพาะแผงซ้ำของบอท ข้อความของสมาชิกและ
    // ห้องตั๋วส่วนตัวไม่แตะ เดิมไม่มีขั้นนี้ แผงชนิดที่ทางตั้งค่าไม่ได้วาง
    // ในรอบนั้นจึงค้างเป็นของเก่าตลอด กดตั้งค่ากี่รอบก็ไม่หาย
    async function refreshStaleSystemPanels(guild, context = {}) {
        const empty = { refreshed: [], removedDuplicates: 0, errors: [] };
        await panelDedupeReady;
        if (!guild?.channels?.cache || !panelDedupeApi?.planPanelRefresh) return empty;
        const roomsById = new Map();
        for (const room of Object.values(context.rooms || {})) {
            if (room?.id && room.isTextBased?.()) roomsById.set(String(room.id), room);
        }
        for (const room of guild.channels.cache.values()) {
            if (!room?.isTextBased?.()) continue;
            if (room.type !== ChannelType.GuildText
                && room.type !== ChannelType.GuildAnnouncement) continue;
            if (/^ticket-/i.test(String(room.name || ''))) continue;
            // สแกนทุกห้องข้อความ ไม่ใช่เฉพาะห้องชื่อระบบหรือห้องหลัก
            // แผงของบอทที่แอดมินวางไว้ห้องอื่นและห้องซ้ำที่เก็บไว้รอเจ้าของ
            // ตัดสิน ต้องได้รีเฟรชเป็นปัจจุบันเหมือนกันทุกห้อง ตัวจำแนกแตะ
            // เฉพาะแผงระบบของบอทตัวเอง ข้อความของสมาชิกไม่เข้าแผนเลย
            // ห้องตั๋วส่วนตัวข้ามไปแล้วด้านบน
            roomsById.set(String(room.id), room);
        }
        const refreshed = [];
        const errors = [];
        let removedDuplicates = 0;
        const botUserId = client.user?.id || '';
        const localSettings = loadBotLocalSettings(guild.id);
        const setupRoomIds = new Set(Object.values(localSettings.setupRoomIds || {}).map(String));
        const panelRoomIds = new Set(Object.keys(localSettings.panelRegistry || {})
            .map(key => String(key).split(':')[0]));
        // ซ่อมสิทธิ์รายห้องเฉพาะห้องที่พิสูจน์ได้ว่าเป็นห้องระบบ
        // ห้องส่วนตัวของคนอื่นบอทไม่เปิดสิทธิ์ให้ตัวเองเข้าไปอ่าน
        const provenSystemRoom = room => Boolean(systemRoomKeyForChannel(room))
            || setupRoomIds.has(String(room.id))
            || panelRoomIds.has(String(room.id))
            || roomHasBotOverwrite(room, botUserId);
        const repairRoomAccess = async room => {
            const parent = room.parentId
                ? guild.channels.cache.get(room.parentId) : null;
            if (parent?.permissionOverwrites?.edit) {
                await ensureBotCanUseRoom(parent, botUserId).catch(() => null);
            }
            return ensureBotCanUseRoom(room, botUserId).catch(() => null);
        };
        for (const room of roomsById.values()) {
            // ห้องระบบและห้องซ้ำของระบบซ่อมสิทธิ์รายห้องก่อนอ่านประวัติ
            // เดิมขั้นนี้ซ่อมเฉพาะห้องหลัก แผงเก่าในห้องอื่นเลยไม่รีเฟรช
            if (provenSystemRoom(room)) await repairRoomAccess(room);
            const recent = await fetchRecentChannelMessages(room, 5).catch(() => null);
            if (!recent) {
                // ห้องระบบหรือห้องหลักที่อ่านไม่ได้ต้องบอกเจ้าของ ไม่เงียบ
                // แล้วสรุปว่ารีเฟรชครบ ห้องทั่วไปที่บอทไม่ได้เข้าไม่ต้องเตือน
                const isSystemRoom = provenSystemRoom(room)
                    || /ห้องใช้งาน|ห้องทดสอบ/.test(String(room.name || ''));
                if (isSystemRoom) {
                    errors.push(`ห้อง #${room.name} บอทอ่านประวัติแชทไม่ได้ เลยตรวจแผงเก่าในห้องนี้ไม่ได้ เจ้าของเพิ่มสิทธิ์เห็นห้องและอ่านประวัติแชทให้บอทในห้องนี้ แล้วกดตั้งค่าทั้งหมดอีกครั้ง`);
                }
                continue;
            }
            // แผงประจำห้องมักปักหมุดไว้และอาจเก่ากว่าประวัติที่ดึงมา
            // รวมข้อความปักหมุดเข้าชุดสแกนเสมอ จะได้เจอแผงเก่าใบนั้น
            const byId = new Map(recent.map(m => [String(m.id), m]));
            const pinned = room.messages?.fetchPinned
                ? await room.messages.fetchPinned().catch(() => null) : null;
            if (pinned) {
                for (const message of pinned.values()) {
                    if (!byId.has(String(message.id))) byId.set(String(message.id), message);
                }
            }
            const messages = [...byId.values()];
            const plan = panelDedupeApi.planPanelRefresh(messages, {
                botUserId: client.user?.id || '',
                productCount: context.productCount ?? null,
                roleItemCount: context.roleItemCount
                    ?? guildSettingsMerge.roleShopItemsOf(context.settings || loadGuildSettings(guild.id)).length,
                forceKinds: context.forceKinds || []
            });
            for (const item of plan.refresh) {
                try {
                    const refreshOnce = async () => {
                        if (item.kind === 'roleshop') {
                            const partitioned = await partitionRoleShopItems(
                                guild, context.settings?.roleShopItems);
                            return postOrUpdateRoleShopPanel(
                                room, guild.id,
                                roleShopPanelSettings(context.settings || {}, partitioned),
                                { createIfMissing: false, returnResult: true }
                            );
                        }
                        const payload = await currentSystemPanelPayload(item.kind, guild, context);
                        if (!payload) return null;
                        return postOrUpdatePanelMessage(
                            room, client.user.id, item.markers, payload,
                            // คู่มือปักหมุดไว้ รอบตั้งค่าหน้าจะได้หาเจอและ
                            // ตรวจรูปหัวได้เสมอ ไม่จมหายไปกับแชทห้องทีมงาน
                            { createIfMissing: false, pin: item.kind === 'guide' }
                        );
                    };
                    let result = await refreshOnce();
                    if (!result) continue;
                    if (result?.error) {
                        // แก้แผงพลาดเพราะสิทธิ์รายห้อง ซ่อมแล้วลองอีกครั้ง
                        // แผงของบอทอยู่ในห้องนี้แล้ว จึงไม่ใช่ห้องส่วนตัวของคนอื่น
                        const repair = await repairRoomAccess(room);
                        if (repair?.ok) result = await refreshOnce();
                    }
                    if (result?.error) {
                        errors.push(`${item.labelTh}ในห้อง #${room.name}: ${result.error}`);
                        continue;
                    }
                    if (result?.updated || result?.posted || result?.removedDuplicates) {
                        removedDuplicates += Number(result.removedDuplicates) || 0;
                        refreshed.push(
                            `${item.labelTh}ในห้อง <#${room.id}> แก้ข้อความเดิมให้เป็นปัจจุบันแล้ว`
                            + (item.reasonsTh.length ? ` (${item.reasonsTh.join(' / ')})` : '')
                            + (result.removedDuplicates
                                ? ` และลบแผงซ้ำของบอท ${result.removedDuplicates} ใบ` : ''));
                    }
                } catch (err) {
                    errors.push(`${item.labelTh}ในห้อง #${room.name}: ${String(err?.message || err).slice(0, 160)}`);
                }
            }
        }
        return { refreshed, removedDuplicates, errors };
    }

    // สร้างห้องตามแผนตัวติดตั้งแบบไม่ซ้ำ: ใช้ห้องเดิมก่อนเสมอ หัวข้อไทยล้วน
    // ตัวตนห้องเก็บจากรหัสห้องที่บันทึกไว้เอง ไม่โชว์รหัสระบบให้สมาชิกเห็น
    // ล็อกต่อเซิร์ฟเวอร์+ห้อง กันกดตั้งค่าพร้อมกันสองทางแล้วสร้างห้องซ้ำ
    const ensureSetupRoomLocks = new Map();
    function ensureSetupRoom(guild, roomDef, memberRole, staffRole) {
        const lockKey = `${guild?.id || ''}:${roomDef?.key || ''}`;
        const previous = ensureSetupRoomLocks.get(lockKey) || Promise.resolve();
        const run = previous
            .catch(() => null)
            .then(() => ensureSetupRoomInner(guild, roomDef, memberRole, staffRole));
        ensureSetupRoomLocks.set(lockKey, run);
        run.finally(() => {
            if (ensureSetupRoomLocks.get(lockKey) === run) ensureSetupRoomLocks.delete(lockKey);
        }).catch(() => null);
        return run;
    }

    // หมวดหลักชุดเดียวตัวเดียวกับตัวสร้างเซิร์ฟจากแบบร่าง
    // ไม่สร้างหมวดซ้ำเชิงหน้าที่จากสองทางอีก
    async function ensureSetupCategory(guild, categoryDef, memberRole, staffRole) {
        const out = await ensureUnifiedSetupCategory(
            guild, categoryDef, memberRole, staffRole, client.user?.id || '');
        return out?.category || null;
    }

    async function ensureSetupRoomInner(guild, { key, name, visibility, topic, type = 'text' }, memberRole, staffRole) {
        await Promise.all([onboardingReady, discordSyncReady, autoSetupReady, panelDedupeReady]);
        // ทางตั้งค่าทุกทาง (ตั้งค่าทั้งหมด ปลดล็อกแพ็ก ห้องแจ้งเตือน)
        // เปลี่ยนชื่อเก่าที่พิสูจน์ได้ว่าเป็นของระบบก่อนเสมอ
        await renameLegacySystemNames(guild).catch(() => null);
        const wantType = type === 'voice' ? ChannelType.GuildVoice : ChannelType.GuildText;
        const storedIds = loadBotLocalSettings(guild.id).setupRoomIds || {};
        const standard = discordSyncApi?.SETUP_ROOM_STANDARD?.[key] || null;
        const standardNames = [...new Set([name, ...(standard?.names || [])].filter(Boolean))];
        const standardTopics = [...new Set([cleanRoomTopic(topic || ''), ...(standard?.topics || [])].filter(Boolean))];
        // เก็บหลักฐานเฉพาะห้องที่อาจเป็นห้องระบบนี้ จะได้ไม่สแกนทุกห้องในเซิร์ฟ
        // รวมห้องจากแบบร่างชื่อแต่งอย่าง ˚ʚ・ติดต่อทีมงาน-ᴛɪᴄᴋᴇᴛ ด้วย
        // ไม่งั้นตัวติดตั้งมองไม่เห็นห้องเดิมแล้วสร้างห้องมาตรฐานซ้อนอีกห้อง
        // ห้องตั๋วส่วนตัวที่เปิดค้างอยู่ไม่นับเป็นห้องวางแผง ไม่สแกน ไม่แตะ
        const channels = [];
        for (const c of guild.channels.cache.values()) {
            const nameMatchesKey = systemRoomKeyForChannel(c) === key;
            const base = {
                id: c.id, name: c.name, topic: c.topic || '', type: c.type,
                nameMatchesKey,
                isOpenTicketRoom: /^ticket-/i.test(String(c.name || '')),
                hasBotOverwrite: roomHasBotOverwrite(c, client.user?.id || '')
            };
            const candidate = !base.isOpenTicketRoom && (String(c.id) === String(storedIds[key] || '')
                || standardNames.includes(c.name)
                || nameMatchesKey
                || new RegExp(`meovv:auto:${key}\\b`, 'i').test(String(c.topic || '')));
            if (candidate && type !== 'voice' && c.isTextBased?.()) {
                // ห้องระบบเดิมที่บอทไม่มีสิทธิ์เห็นห้อง อ่านหลักฐานไม่ได้เลย
                // เลยพิสูจน์ห้องซ้ำไม่ได้และวางแผงไม่ได้ ซ่อมสิทธิ์บอทก่อน
                // เฉพาะห้องที่หลักฐานภายนอกชัดว่าเป็นห้องระบบ (รหัสที่บันทึก
                // ไว้ เครื่องหมายเก่า หรือชื่อ+หัวข้อมาตรฐานตรงเป๊ะ) ห้องที่
                // คนสร้างเองชื่อคล้ายกันไม่แตะสิทธิ์ของเขา
                // ชื่อคล้ายอย่างเดียวไม่ใช่หลักฐาน ห้องที่คนสร้างเองชื่อ
                // คล้ายห้องระบบห้ามไปแก้สิทธิ์ของเขา ต้องมีรหัสที่บันทึก
                // เครื่องหมายเก่า หรือชื่อและหัวข้อมาตรฐานตรงเป๊ะเท่านั้น
                // ห้องชื่อแต่งที่มีสิทธิ์แยกของบอทอยู่แล้ว ตัวสร้างห้อง
                // ใส่สิทธิ์นั้นไว้เอง ซ่อมสิทธิ์ต่อได้เลย เดิมห้องกลุ่มนี้
                // ไม่เคยถูกซ่อม บอทเห็นห้องไม่ได้ อ่านหลักฐานไม่ได้
                // เลยค้างเป็นห้องซ้ำสองห้องตลอดทั้งที่สิทธิ์รวมครบ
                const preProven = String(c.id) === String(storedIds[key] || '')
                    || new RegExp(`meovv:auto:${key}\\b`, 'i').test(String(c.topic || ''))
                    || (standardNames.includes(c.name)
                        && standardTopics.includes(String(c.topic || '').trim()))
                    || (nameMatchesKey && roomHasBotOverwrite(c, client.user?.id || ''));
                // ห้องสาธารณะตามแบบก็ซ่อมด้วย ถ้าห้องจริงถูกปิดสิทธิ์ไว้
                // บอทเห็นห้องไม่ได้เหมือนกัน ตัวซ่อมจะไม่แตะห้องที่บอท
                // ใช้ได้อยู่แล้ว จึงไม่ไปทับสิทธิ์ห้องสาธารณะโดยไม่จำเป็น
                if (preProven) {
                    await ensureBotCanUseRoom(c, client.user?.id || '');
                }
                channels.push({
                    ...base,
                    ...(await setupRoomEvidence(c, standard?.panelMarkers || [])),
                    botCanSee: botCanSeeRoom(c, client.user?.id || '')
                });
            } else {
                channels.push(base);
            }
        }
        // แผนใหม่พิสูจน์ห้องซ้ำรุ่นหัวข้อไทยล้วนได้ด้วยชื่อ+หัวข้อมาตรฐาน
        // บวกแผงของบอทในห้อง ส่วนแผนเดิมยังใช้เป็นทางสำรอง
        const plan = discordSyncApi?.planDuplicateSetupRoomCleanup
            ? discordSyncApi.planDuplicateSetupRoomCleanup(channels, {
                key, name, storedId: storedIds[key] || '', standardNames, standardTopics, type
            })
            : null;
        const legacyPlan = onboardingApi?.planSetupRoomReuse
            ? onboardingApi.planSetupRoomReuse(channels, { key, name, storedId: storedIds[key] || '', type })
            : { keeperId: '', duplicateIds: [] };
        const keeperId = plan?.keeperId || legacyPlan.keeperId || '';
        let room = keeperId ? guild.channels.cache.get(keeperId) : null;
        if (room && room.type !== wantType) room = null;
        if (!room && !onboardingApi && !discordSyncApi) {
            room = guild.channels.cache.find(c => c.type === wantType && String(c.topic || '').includes(`meovv:auto:${key}`))
                || guild.channels.cache.find(c => c.type === wantType && c.name === name);
        }
        // เก็บกวาดเฉพาะห้องซ้ำที่พิสูจน์ได้ว่าระบบสร้างเองและว่างจริง
        // ห้องที่มีข้อความคนเก็บห้องไว้ ลบเฉพาะแผงซ้ำของบอทในห้องนั้น
        // ห้องที่พิสูจน์ไม่ได้หรือตั๋วที่เปิดค้างอยู่ ไม่แตะข้อมูลใครเลย
        const deleteIds = new Set([
            ...(plan?.deleteIds || []),
            ...(plan?.panelCleanupIds || []),
            ...(legacyPlan.duplicateIds || [])
        ]);
        if (room) deleteIds.delete(room.id);
        if (storedIds[key]) deleteIds.delete(String(storedIds[key]));
        // จดรายงานห้องซ้ำไว้บอกเจ้าของ: ห้องหลักคือห้องไหน ห้องไหน
        // ลบไปแล้ว ห้องไหนยังเก็บไว้เพราะอะไร ห้องตั๋วส่วนตัวไม่เข้าแผนนี้
        const duplicateReport = { kept: [], removed: [] };
        const keeperMention = room ? `<#${room.id}>` : '';
        for (const keptRoom of plan?.keepIds || []) {
            duplicateReport.kept.push(
                `<#${keptRoom.id}> ${keptRoom.reasonTh}${keeperMention ? ` ห้องหลักที่เก็บไว้คือ ${keeperMention}` : ''}`);
        }
        for (const duplicateId of deleteIds) {
            const duplicateRoom = guild.channels.cache.get(duplicateId);
            const deleted = await cleanupDuplicateSetupRoom(duplicateRoom, {
                key, standardNames, standardTopics, storedId: storedIds[key] || ''
            });
            if (deleted) {
                duplicateReport.removed.push(
                    `ห้อง ${duplicateRoom?.name || duplicateId} เป็นห้องซ้ำที่สร้างเองและว่างจริง ลบแล้ว ห้องหลักที่เก็บไว้คือ ${keeperMention}`);
            } else if (duplicateRoom
                && !(plan?.keepIds || []).some(keptRoom => String(keptRoom.id) === String(duplicateId))) {
                duplicateReport.kept.push((plan?.deleteIds || []).includes(String(duplicateId))
                    ? `<#${duplicateId}> เป็นห้องซ้ำที่ลบได้แต่ลบไม่สำเร็จ บอทอาจขาดสิทธิ์จัดการห้อง (Manage Channels) เจ้าของกดปุ่มเติมสิทธิ์ให้บอทในข้อความสรุปนี้แล้วกดตั้งค่าทั้งหมดอีกครั้ง ห้องหลักที่เก็บไว้คือ ${keeperMention}`
                    : `<#${duplicateId}> เก็บห้องไว้ ลบเฉพาะแผงซ้ำของบอท ห้องหลักที่เก็บไว้คือ ${keeperMention}`);
            }
        }
        recordSetupDuplicateReport(guild.id, key, duplicateReport);
        const cleanTopic = type === 'voice' ? '' : cleanRoomTopic(topic || '');
        const categoryDef = autoSetupApi?.categoryForRoomKey?.(key) || null;
        const category = categoryDef
            ? await ensureSetupCategory(guild, categoryDef, memberRole, staffRole).catch(() => null)
            : null;
        if (!room) {
            const botOv = visibility === 'public'
                ? null : botRoomOverwrite(client.user?.id || '');
            const overwrites = visibility === 'staff'
                ? [{ id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
                    ...(staffRole ? [{ id: staffRole.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }] : []),
                    ...(botOv ? [botOv] : [])]
                : visibility === 'member'
                    ? [{ id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
                        ...(memberRole ? [{ id: memberRole.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }] : []),
                        ...(staffRole ? [{ id: staffRole.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }] : []),
                        ...(botOv ? [botOv] : [])]
                    : [];
            room = await createSetupChannel(guild, {
                name, type: wantType,
                ...(cleanTopic ? { topic: cleanTopic } : {}),
                ...(category ? { parent: category.id } : {}),
                permissionOverwrites: overwrites, reason: 'meovv ตั้งค่าอัตโนมัติ'
            });
        } else if (cleanTopic && room.setTopic) {
            // ทำความสะอาดหัวข้อเฉพาะห้องระบบ/ห้องที่หัวข้อยังว่าง
            // ห้องที่คนสร้างเองและตั้งหัวข้อไว้แล้ว ไม่ไปทับหัวข้อของเขา
            const proven = onboardingApi?.isProvenSystemSetupRoom
                ? onboardingApi.isProvenSystemSetupRoom(room, key, storedIds[key] || '')
                : /meovv:auto:/i.test(String(room.topic || ''));
            const nextTopic = cleanRoomTopic(room.topic || '', cleanTopic);
            if ((proven || !String(room.topic || '').trim()) && nextTopic !== String(room.topic || '')) {
                await room.setTopic(nextTopic, 'meovv หัวข้อห้องภาษาไทย').catch(() => null);
            }
        }
        // ห้องระบบเดิมที่ลอยไม่มีหมวด หรือค้างอยู่ใต้หมวดชื่อเดียวกัน
        // คนละชื่อจากแบบร่าง (WELCOME/SHOP/STAFF) ย้ายเข้าหมวดหลัก
        // ชุดเดียวให้ ห้องอยู่ใต้หมวดที่เจ้าของตั้งชื่อเองคนละหน้าที่
        // หรือพิสูจน์ไม่ได้ว่าเป็นห้องระบบ ไม่แตะหมวดของเขา
        if (category && room.setParent
            && String(room.parentId || '') !== String(category.id)) {
            const provenRoom = onboardingApi?.isProvenSystemSetupRoom
                ? onboardingApi.isProvenSystemSetupRoom(room, key, storedIds[key] || '')
                : /meovv:auto:/i.test(String(room.topic || ''));
            const oldParent = room.parentId
                ? guild.channels.cache.get(room.parentId) : null;
            const oldKey = oldParent && autoSetupApi?.setupCategoryKeyFromName
                ? autoSetupApi.setupCategoryKeyFromName(oldParent.name) : '';
            if (provenRoom && (!oldParent || oldKey === categoryDef.id)) {
                const moved = await room.setParent(category.id, {
                    lockPermissions: false,
                    reason: 'meovv รวมห้องระบบเข้าหมวดหลักชุดเดียว'
                }).then(() => true).catch(() => false);
                if (moved && oldParent && oldKey === categoryDef.id) {
                    // หมวดชื่อเดียวกันใบเดิมว่างแล้ว ลบหมวดซ้ำทิ้งและ
                    // รายงานให้เจ้าของเห็น ยังมีห้องอื่นอยู่เก็บไว้พร้อม
                    // เหตุผล ไม่ย้ายหรือลบห้องของสมาชิกเอง
                    const remaining = [...guild.channels.cache.values()]
                        .filter(c => String(c.parentId || '') === String(oldParent.id)
                            && String(c.id) !== String(room.id));
                    if (!remaining.length && oldParent.delete) {
                        const removedCat = await oldParent.delete(
                            'meovv ลบหมวดซ้ำเชิงหน้าที่ที่ว่างแล้ว')
                            .then(() => true).catch(() => false);
                        duplicateReport.removed.push(removedCat
                            ? `หมวด "${oldParent.name}" ทำหน้าที่เดียวกับหมวดหลัก "${category.name}" และว่างแล้ว ลบหมวดซ้ำแล้ว ห้องหลักที่เก็บไว้คือ <#${room.id}>`
                            : `หมวด "${oldParent.name}" ว่างแล้วแต่ลบไม่ได้ บอทอาจขาดสิทธิ์จัดการห้อง เจ้าของเติมสิทธิ์แล้วกดตั้งค่าทั้งหมดอีกครั้ง`);
                        recordSetupDuplicateReport(guild.id, key, duplicateReport);
                    } else if (remaining.length) {
                        duplicateReport.kept.push(
                            `หมวด "${oldParent.name}" ทำหน้าที่เดียวกับหมวดหลัก "${category.name}" `
                            + `แต่ยังมีห้องอยู่ข้างใน ${remaining.length} ห้อง เก็บไว้ก่อน `
                            + 'ไม่ย้ายหรือลบห้องของสมาชิกเอง เจ้าของย้ายห้องที่อยากเก็บ'
                            + 'เข้าหมวดหลักแล้วกดตั้งค่าทั้งหมดอีกครั้ง');
                        recordSetupDuplicateReport(guild.id, key, duplicateReport);
                    }
                } else if (!moved) {
                    duplicateReport.kept.push(
                        `<#${room.id}> ย้ายเข้าหมวดหลัก "${category.name}" ไม่ได้ `
                        + 'บอทอาจขาดสิทธิ์จัดการห้อง เจ้าของเติมสิทธิ์แล้วกดตั้งค่าทั้งหมดอีกครั้ง ใช้ห้องเดิม ไม่สร้างซ้ำ');
                    recordSetupDuplicateReport(guild.id, key, duplicateReport);
                }
            }
        }
        // ห้องหลักที่รับมาใช้ต่อ บอทต้องวางแผงและอ่านประวัติได้จริง
        // ห้องสาธารณะที่ถูกปิดสิทธิ์ไว้ก็ซ่อม ตัวซ่อมไม่แตะห้องที่ใช้ได้แล้ว
        if (type !== 'voice') {
            await ensureBotCanUseRoom(room, client.user?.id || '');
            // ห้องที่รอบก่อนสร้างแบบเหลือสิทธิ์จำเป็น (ยศอยู่สูงกว่าบอท)
            // รอบนี้เจ้าของลากยศบอทขึ้นแล้ว ต้องเติมสิทธิ์เห็นห้องให้
            // ยศสมาชิก/ทีมงานกลับเข้าไปเอง ไม่ค้างปิดห้องใส่สมาชิกตลอด
            const roleOverwrites = visibility === 'staff'
                ? [[staffRole, 'ทีมงาน']]
                : visibility === 'member'
                    ? [[memberRole, 'สมาชิก'], [staffRole, 'ทีมงาน']] : [];
            for (const [role, roleLabel] of roleOverwrites) {
                if (!role?.id || !room.permissionOverwrites?.edit) continue;
                const entry = room.permissionOverwrites.cache?.get(role.id);
                if (entry?.allow?.has(PermissionFlagsBits.ViewChannel)) continue;
                const added = await room.permissionOverwrites.edit(role.id,
                    { ViewChannel: true, SendMessages: true },
                    { reason: 'meovv ยศระบบเห็นห้องของตัวเอง' })
                    .then(() => true).catch(() => false);
                if (!added) {
                    recordSetupRepairError(room,
                        `ห้อง ${room.name} ใส่สิทธิ์เห็นห้องให้ยศ${roleLabel} (${role.name}) ไม่ได้ ส่วนใหญ่เพราะยศนี้อยู่สูงกว่ายศบอท เจ้าของเปิดตั้งค่าเซิร์ฟเวอร์ > ยศ ลากยศบอทขึ้นไปเหนือยศ ${role.name} แล้วกดตั้งค่าทั้งหมดอีกครั้ง ใช้ห้องเดิม ไม่สร้างซ้ำ`);
                }
            }
        }
        saveBotLocalSettings(guild.id, {
            setupRoomIds: { ...loadBotLocalSettings(guild.id).setupRoomIds, [key]: room.id }
        });
        return room;
    }

    const autoSetupLocks = new Map();
    function autoSetupGuild(guild, templateId = '') {
        const key = String(guild?.id || '');
        // กดซ้ำระหว่างรอบเดิมยังวิ่ง ให้เข้าคิววิ่งรอบใหม่หลังรอบเดิมจบ
        // เดิมคืนผลรอบเดิมที่วินิจฉัยก่อนเจ้าของเติมสิทธิ์ เตือนเดิมเลย
        // กลับมาทั้งก้อนทั้งที่สิทธิ์ครบแล้ว
        const previous = autoSetupLocks.get(key) || Promise.resolve();
        const run = previous.catch(() => null)
            .then(() => autoSetupGuildInner(guild, templateId));
        autoSetupLocks.set(key, run);
        run.finally(() => {
            if (autoSetupLocks.get(key) === run) autoSetupLocks.delete(key);
        }).catch(() => null);
        return run;
    }
    async function autoSetupGuildInner(guild, templateId = '') {
        await Promise.all([controlPanelReady, autoSetupReady]);
        if (!guild || !autoSetupApi) throw new Error('ระบบตั้งค่าอัตโนมัติยังโหลดไม่เสร็จ');
        // อ่านค่าชุดเดียวกับแผงหลักก่อนวางแผงทุกใบ โฮสต์ ไฟล์สำเนา
        // และแผงขายยศเดิมที่วางอยู่ เดิมอ่านไฟล์สำเนาอย่างเดียว
        // เครื่องใหม่สำเนาว่างเลยวางแผงร้านว่างและรีเฟรชแผงเก่า
        // ทุกห้องเป็นว่างตาม ทั้งที่แผงเดิมยังโชว์รายการครบ
        // หลักฐานชุดสุดท้ายหายตอนกดตั้งค่าทั้งหมดนี่เอง
        const freshSettings = await loadGuildSettingsForPanel(guild, '', true)
            .catch(() => null);
        const settings = freshSettings
            ? guildSettingsMerge.mergeGuildSettings(
                freshSettings, loadGuildSettings(guild.id))
            : loadGuildSettings(guild.id);
        // ไม่ระบุแบบ = ใช้แบบปัจจุบันของเซิร์ฟเวอร์ ไม่เด้งกลับไปร้านค้าเอง
        const tpl = autoSetupApi.SETUP_TEMPLATES[templateId]
            || autoSetupApi.SETUP_TEMPLATES[settings.setupTemplateId]
            || autoSetupApi.SETUP_TEMPLATES.shop;
        const firstSetup = !settings.setupTemplateId;
        // อ่านตัวบอทสดก่อนตัดสินสิทธิ์ เจ้าของเพิ่งเติมสิทธิ์หรือลากยศ
        // แล้วกดตั้งค่าทันที ค่าในแคชเก่าอาจยังบอกว่าขาดอยู่ทั้งที่ครบแล้ว
        // ห้องและสิทธิ์รายห้องอ่านสดด้วย แคชห้องเก่าตัดสินแผงผิดได้
        // และล้างขั้นซ่อมสิทธิ์จากรอบก่อน ไม่รายงานของเก่าเป็นปัจจุบัน
        for (const key of [...setupRepairErrors.keys()]) {
            if (key.startsWith(`${guild.id}:`)) setupRepairErrors.delete(key);
        }
        const [freshBotState, , shopEmoji] = await Promise.all([
            refreshBotPermissionState(guild),
            guild.channels.fetch().catch(() => null),
            // อัปโหลดชุดอิโมจิร้านค้าเคลื่อนไหวทั้งชุดก่อนวางแผง
            // พังเพราะอิโมจิอย่างเดียวงานตั้งค่าที่เหลือทำต่อครบ
            ensureGuildShopEmojiSet(guild).catch(() => null)
        ]);
        const ticketEmoji = guildAnimatedEmojiRef(guild, 'ticket');
        const me = freshBotState.me;
        // แยกประตูสิทธิ์ตามขั้น: ขาดสิทธิ์สร้างยศอย่างเดียวไม่ล้มทั้งงาน
        // ห้องและแผงเดิมที่ทำได้ทำต่อ ขั้นที่ขาดสิทธิ์จดไว้บอกเจ้าของ
        // เดิมโยนทิ้งทั้งงาน ตัวเลขขั้นค้างเลยค้างเจ็ดขั้นเทียม
        const errors = [];
        const step = async (labelTh, fn) => {
            try {
                return await fn();
            } catch (err) {
                errors.push({
                    labelTh,
                    error: panelDedupeApi?.panelErrorTh
                        ? panelDedupeApi.panelErrorTh(err)
                        : String(err?.message || err || 'ทำไม่ได้รอบนี้').slice(0, 200)
                });
                return null;
            }
        };
        const panelStep = async (labelTh, fn) => step(labelTh, async () => {
            const result = await fn();
            if (result?.error) throw new Error(result.error);
            return result;
        });
        // วินิจฉัยแยกสาเหตุ: ขาดสิทธิ์จริงตัวไหน หรือสิทธิ์ครบแต่ยศบอท
        // อยู่ต่ำกว่ายศเดิม ขั้นที่ทำได้ทำต่อทุกขั้น ไม่ล้มทั้งงาน
        const guildState = freshBotState;
        const botBits = me?.permissions?.bitfield ?? 0n;
        const targetRolesForDiag = [
            [settings.autoRoleId, tpl.memberRole], [settings.customerRoleId, tpl.customerRole],
            [settings.staffRoleId, tpl.staffRole]
        ].map(([id, name]) => guild.roles.cache.get(id)
            || guild.roles.cache.find(r => r.name === name && !r.managed))
            .filter(Boolean)
            .map(r => ({ id: r.id, name: r.name, position: r.position }));
        const permissionDiag = autoSetupApi.diagnoseSetupPermissions
            ? autoSetupApi.diagnoseSetupPermissions({
                botBits,
                botHighestPosition: me?.roles?.highest?.position ?? null,
                targetRoles: targetRolesForDiag
            })
            : { missing: [], hierarchyBlocked: [], needsInviteButton: false, fixTh: '' };
        if (permissionDiag.missing.length) {
            errors.push({
                labelTh: 'สิทธิ์บอทที่เจ้าของต้องเติม',
                error: `${permissionDiag.fixTh.split('\n')[0]} ขั้นที่ทำได้ระบบทำต่อให้แล้ว ห้องและแผงเดิมยังใช้ต่อได้`
            });
        }
        if (permissionDiag.hierarchyBlocked.length) {
            errors.push({
                labelTh: 'ยศบอทอยู่ต่ำกว่ายศระบบ',
                error: permissionDiag.fixTh.split('\n').find(line => line.includes('ลากยศบอท')) || permissionDiag.fixTh
            });
        }
        // สรุปชุดอิโมจิร้านค้าบอกจำนวนที่อัปโหลด มีอยู่แล้ว และที่ข้าม
        // เพราะช่องเต็มหรือไม่มีสิทธิ์ไว้ในข้อความตั้งค่าแล้ว เหลือกรณีเดียว
        // ที่ต้องเตือนแยก: มีสิทธิ์ ช่องยังว่าง แต่ตั๋วยังอัปโหลดไม่ได้
        if (!ticketEmoji && freshBotState.has?.CreateGuildExpressions
            && !shopEmoji?.skippedFull && !shopEmoji?.skippedNoPermission) {
            const animatedCount = [...(guild.emojis.cache?.values() || [])]
                .filter(emoji => emoji?.animated).length;
            const animatedLimit = [50, 100, 150, 250][Number(guild.premiumTier) || 0] || 50;
            errors.push({
                labelTh: 'อิโมจิตั๋วเคลื่อนไหว',
                error: `บอทมีสิทธิ์สร้างการแสดงความรู้สึกแล้ว แต่ยังอัปโหลดอิโมจิตั๋วเคลื่อนไหวจาก Google Noto ไม่ได้ ช่องอิโมจิเคลื่อนไหวยังว่าง ${animatedCount}/${animatedLimit} ไม่ได้เต็ม เจ้าของกดตั้งค่าทั้งหมดอีกครั้ง ถ้ายังไม่ได้ให้ตรวจว่ายศบอทมีสิทธิ์สร้างการแสดงความรู้สึกจริง`
            });
        }
        // ชื่อเก่าของห้อง/ยศระบบเปลี่ยนเป็นชื่อใช้งานจริงก่อนตั้งค่าต่อ
        // ของที่พิสูจน์ไม่ได้ว่าเป็นของระบบเก็บไว้และบอกเหตุผลในสรุป
        const legacyRename = await step('เปลี่ยนชื่อห้อง/ยศชื่อเก่า',
            () => renameLegacySystemNames(guild)) || { renamed: [], skipped: [], errors: [] };
        for (const line of legacyRename.errors) {
            errors.push({ labelTh: 'เปลี่ยนชื่อเก่า', error: line });
        }
        const findRole = (id, name) => guild.roles.cache.get(id) || guild.roles.cache.find(r => r.name === name && !r.managed);
        let createdCount = 0;
        const makeRole = async (id, name, color, perms) => {
            const found = findRole(id, name);
            if (found) return found;
            // สร้างยศด้วยเฉพาะสิทธิ์ที่บอทมีจริง บอทขาดสิทธิ์ดูแลสมาชิก
            // ตัวเดียว เดิมยศทีมงานสร้างไม่ได้ทั้งยศ ห้องทีมงานเลยไม่มี
            // ยศให้สิทธิ์เห็นห้อง ขั้นอื่นพังตามเป็นลูกโซ่
            const flagName = flag => SETUP_PERMISSION_FLAGS.find(([, f]) => f === flag)?.[0] || '';
            const grantable = perms.filter(flag => {
                const permName = flagName(flag);
                return !permName || !guildState.known || guildState.has[permName];
            });
            const dropped = perms.filter(flag => !grantable.includes(flag));
            const made = await step(`ยศ ${name}`, () =>
                guild.roles.create({ name, color, permissions: grantable, reason: 'meovv ตั้งค่าอัตโนมัติ' }));
            if (made) {
                createdCount++;
                if (dropped.length) {
                    errors.push({
                        labelTh: `สิทธิ์ของยศ ${name}`,
                        error: `สร้างยศ ${name} ให้แล้ว แต่ใส่สิทธิ์${permissionLabelsTh(dropped.map(flagName).filter(Boolean))}ให้ยศนี้ไม่ได้เพราะบอทไม่มีสิทธิ์นั้นเอง เจ้าของกดปุ่มเติมสิทธิ์ให้บอท แล้วกดตั้งค่าทั้งหมดอีกครั้ง หรือเปิดสิทธิ์นั้นให้ยศ ${name} เอง`
                    });
                }
            }
            return made;
        };
        const memberRole = await makeRole(settings.autoRoleId, tpl.memberRole, 0x94a3b8, []);
        const customerRole = await makeRole(settings.customerRoleId, tpl.customerRole, 0x22c55e, []);
        const staffRole = await makeRole(settings.staffRoleId, tpl.staffRole, 0xf59e0b,
            [PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ModerateMembers]);
        // ยศชื่อซ้ำกับยศระบบ รายงานให้เจ้าของตัดสินเสมอ เดิมหยิบใบแรก
        // ในแคชแล้วเงียบ ยศสมาชิกซ้ำอีกใบเลยไม่เคยโผล่ในสรุปตั้งค่า
        // ระบบไม่ลบยศที่มีคนถือเอง เจ้าของย้ายคนไปใบหลักก่อนค่อยลบ
        const duplicateRoleLines = [];
        {
            const systemRoles = [
                [memberRole, 'ยศสมาชิกที่แจกตอนยืนยันตัวตน'],
                [customerRole, 'ยศลูกค้า'],
                [staffRole, 'ยศทีมงาน']
            ].filter(([role]) => role?.id);
            const dupGroups = systemRoles.map(([role, label]) => ({
                role, label,
                duplicates: [...guild.roles.cache.values()]
                    .filter(r => r && !r.managed && r.name === role.name
                        && String(r.id) !== String(role.id))
            })).filter(group => group.duplicates.length);
            if (dupGroups.length) {
                let membersKnown = guild.members.cache.size >= (guild.memberCount || 0);
                if (!membersKnown) {
                    membersKnown = await Promise.race([
                        guild.members.fetch()
                            .then(col => col.size >= (guild.memberCount || 0))
                            .catch(() => false),
                        new Promise(resolve => setTimeout(() => resolve(false), 8000))
                    ]);
                }
                const holderText = role => membersKnown
                    ? `คนถือ ${role.members?.size ?? 0} คน`
                    : 'ยังนับคนถือไม่ได้';
                for (const { role, label, duplicates } of dupGroups) {
                    for (const dup of duplicates) {
                        duplicateRoleLines.push(
                            `ยศ "${role.name}" ซ้ำกัน: ใบหลัก <@&${role.id}> (${label}, ${holderText(role)}) `
                            + `ใบซ้ำ <@&${dup.id}> (${holderText(dup)}) ไม่ลบยศที่มีคนถือเอง `
                            + 'ถ้าจะรวมเป็นใบเดียว เจ้าของย้ายคนถือใบซ้ำไปใบหลักก่อน ตรวจครบแล้วค่อยลบใบซ้ำจากปุ่มลบยศในแผงหลัก');
                    }
                }
            }
        }
        const rooms = {};
        // ห้องแจ้งเตือนที่แอดมินเลือกเองไว้แล้วใช้ห้องนั้นเลย ไม่สร้างห้องใหม่ซ้ำ
        await discordSyncReady;
        const alertPlan = discordSyncApi?.planAdminAlertChannel
            ? discordSyncApi.planAdminAlertChannel({
                settings,
                storedAlertId: loadBotLocalSettings(guild.id).setupRoomIds?.alerts || '',
                channels: channelSnapshotForPlan(guild)
            })
            : null;
        if (alertPlan?.action === 'reuse' && !alertPlan.isSystemRoom) {
            rooms.alerts = guild.channels.cache.get(alertPlan.channelId);
        }
        // ชุมชนเริ่มเล็ก สร้างเฉพาะห้องพื้นฐาน ห้องที่เหลือปลดล็อกตามความสนใจทีหลัง
        const starterKeys = autoSetupApi.STARTER_ROOM_KEYS?.[tpl.id] || tpl.rooms.map(r => r[0]);
        for (const [key, name, visibility, topic] of tpl.rooms.filter(([k]) => starterKeys.includes(k) && !rooms[k])) {
            const before = guild.channels.cache.size;
            const room = await step(`ห้อง ${name}`, () =>
                ensureSetupRoom(guild, { key, name, visibility, topic }, memberRole, staffRole));
            if (room) rooms[key] = room;
            if (guild.channels.cache.size > before) createdCount++;
        }
        let ticketCategory = guild.channels.cache.get(settings.ticketCategoryId);
        if (!ticketCategory || ticketCategory.type !== ChannelType.GuildCategory) {
            ticketCategory = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name === '🎫・ห้องตั๋ว')
                || await step('หมวดห้องตั๋ว', () => createSetupChannel(guild, {
                    name: '🎫・ห้องตั๋ว', type: ChannelType.GuildCategory,
                    permissionOverwrites: [
                        { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
                        ...(staffRole ? [{ id: staffRole.id, allow: [PermissionFlagsBits.ViewChannel] }] : []),
                        ...(botRoomOverwrite(client.user?.id || '') ? [botRoomOverwrite(client.user?.id || '')] : [])
                    ],
                    reason: 'meovv ตั้งค่าอัตโนมัติ'
                }));
        }
        if (ticketCategory) await ensureBotCanUseRoom(ticketCategory, client.user?.id || '');
        const patch = {
            setupTemplateId: tpl.id, customerRoleId: customerRole?.id || settings.customerRoleId || '',
            autoRoleId: memberRole?.id || settings.autoRoleId || '', staffRoleId: staffRole?.id || settings.staffRoleId || '',
            welcomeChannelId: rooms.welcome?.id || settings.welcomeChannelId || '',
            // ครั้งแรกเปิดข้อความต้อนรับให้เลย ครั้งต่อไปเคารพที่แอดมินตั้งไว้
            // ปิดอยู่ห้องต้อนรับก็ยังมีข้อความพื้นฐาน ไม่ว่างเปล่า
            welcomeEnabled: settings.welcomeChannelId ? Boolean(settings.welcomeEnabled) : true,
            ticketCategoryId: ticketCategory?.id || settings.ticketCategoryId || '',
            // เติมเฉพาะช่องที่ว่างหรือชี้ไปห้องที่หาย ห้องที่แอดมินเลือกเองคงเดิม
            ticketLogChannelId: guild.channels.cache.get(String(settings.ticketLogChannelId || ''))
                ? settings.ticketLogChannelId : (rooms.alerts?.id || ''),
            paymentLogChannelId: guild.channels.cache.get(String(settings.paymentLogChannelId || ''))
                ? settings.paymentLogChannelId : (rooms.alerts?.id || ''),
            automod: { ...(settings.automod || {}), enabled: true, antiInvite: true, antiSpam: true, antiRaid: true, minAccountAgeDays: 1, antiRaidAction: 'log',
                logChannelId: guild.channels.cache.get(String(settings.automod?.logChannelId || ''))
                    ? settings.automod.logChannelId : (rooms.alerts?.id || '') }
        };
        const rpc = await callHostRpc('save_guild_settings_ipc', { guildId: guild.id, patch });
        if (!rpc?.ok) {
            // บันทึกค่าไม่ผ่านไม่ควรขวางการวางแผง แผงใช้ค่าชุดเดียวกันนี้
            // วางได้เลย จดขั้นที่พังไว้บอกแอดมิน และเก็บค่าจำเป็นไว้ฝั่งบอท
            // ชั่วคราว ปุ่มยืนยัน/ตั๋วจะได้ใช้ยศและห้องที่เพิ่งตั้งให้ถูก
            errors.push({
                labelTh: 'บันทึกค่าตั้งค่า',
                error: rpc?.error || 'บันทึกค่าตั้งค่าอัตโนมัติไม่สำเร็จ กดตั้งค่าอีกครั้งเพื่อบันทึกซ้ำ'
            });
            saveBotLocalSettings(guild.id, {
                setupTemplateId: tpl.id, customerRoleId: customerRole?.id || undefined,
                autoRoleId: memberRole?.id || undefined, staffRoleId: staffRole?.id || undefined,
                welcomeChannelId: patch.welcomeChannelId || undefined,
                ticketCategoryId: patch.ticketCategoryId || undefined,
                adminAlertChannelId: rooms.alerts?.id || undefined
            });
        } else {
            saveBotLocalSettings(guild.id, {
                setupTemplateId: tpl.id, customerRoleId: customerRole?.id || undefined,
                adminAlertChannelId: rooms.alerts?.id || undefined,
                paymentLogChannelId: undefined, ticketLogChannelId: undefined,
                autoRoleId: undefined, staffRoleId: undefined, welcomeChannelId: undefined
            });
        }
        // โฮสต์ตอบรายการยศว่างรอบเดียวห้ามทับชุดเดิมที่มีรายการจริง
        // รวมด้วยกติกากลางก่อนวางแผงและรีเฟรชแผงเก่าทุกห้อง
        let nextSettings = rpc?.settings
            ? guildSettingsMerge.mergeGuildSettings(rpc.settings, { ...settings, ...patch })
            : { ...settings, ...patch };
        // ผลตั้งค่าทั้งหมดลงสำเนาฝั่งบอททันที หมวดตั๋ว ยศทีมงาน และ
        // กัน raid ที่เพิ่งเปิดให้เองต้องอยู่ครบในชุดที่แผงหลักอ่าน
        // โฮสต์ตอบค่าว่างหรือบันทึกไม่ผ่านรอบเดียว แผงหลักจะไม่ถอย
        // จากพร้อมใช้ครบแปดเหลือหกทั้งที่ห้องและแผงวางครบแล้ว
        writeGuildSettingsMirrorEntry(guild.id, nextSettings);
        // กดตั้งค่าทั้งหมดแล้วรายการยศขายยังว่างและเจ้าของไม่ได้ลบ
        // หมดเอง กู้เองก่อนวางแผงร้าน: ออเดอร์เดิม ยศชื่อตรงชุด
        // เริ่มต้น หรือสร้างชุดเริ่มต้น 3 ใบสิทธิ์ปลอดภัยให้เลย
        // แผงร้านรอบนี้มีเมนูเลือกยศทันที ไม่บังคับเจ้าของตั้งใหม่
        if (!guildSettingsMerge.roleShopItemsOf(nextSettings).length
            && !String(nextSettings.roleShopClearedAt || '').trim()) {
            const recovery = await step('กู้รายการยศขาย', () =>
                ensureRoleShopItemsRecovered(guild, nextSettings));
            if (recovery?.recovered) {
                nextSettings = guildSettingsMerge.mergeGuildSettings(
                    recovery.settings, nextSettings);
                createdCount += recovery.createdRoleTitles.length;
            }
            for (const line of recovery?.errors || []) {
                errors.push({ labelTh: 'กู้รายการยศขาย', error: line });
            }
        }
        // แบบชุมชนไม่มีห้องหน้าร้านในชุดเริ่มต้น แต่มีของขายตั้งไว้จริง
        // หรือเคยปลดล็อกห้องหน้าร้านของระบบแล้ว ร้านเปิดใช้อยู่
        // ต้องใช้ห้องเดิมหรือสร้างห้องหน้าร้านแล้ววางแผงร้านในรอบนี้เลย
        // เดิมข้ามห้องนี้ตลอด กดตั้งค่าทั้งหมดกี่รอบแผงร้านก็ไม่ถูกวาง
        // แผงหลักค้างรอตั้งค่า 7/8 ทั้งที่รายการยศกลับครบแล้ว
        if (!rooms.shop && autoSetupApi.shouldPlaceShopPanelOnSetup?.({
            templateId: tpl.id,
            roleShopItemCount: guildSettingsMerge.roleShopItemsOf(nextSettings).length,
            hasStoredShopRoom: Boolean(
                loadBotLocalSettings(guild.id).setupRoomIds?.shop
                && guild.channels.cache.get(
                    loadBotLocalSettings(guild.id).setupRoomIds.shop))
        })) {
            const shopRoomDef = autoSetupApi.INTEREST_PACK_BY_ID?.shop?.rooms?.[0]
                || ['shop', '🛍️・หน้าร้าน', 'member', 'กดปุ่มเปิดร้านและซื้อของ', 'text'];
            const [key, name, visibility, topic, type] = shopRoomDef;
            const before = guild.channels.cache.size;
            const room = await step(`ห้อง ${name}`, () =>
                ensureSetupRoom(guild, { key, name, visibility, topic, type },
                    memberRole, staffRole));
            if (room) rooms.shop = room;
            if (guild.channels.cache.size > before) createdCount++;
        }
        if (rooms.welcome) {
            await onboardingReady;
            const welcomeEnabled = settings.welcomeChannelId ? Boolean(settings.welcomeEnabled) : true;
            // แผงยืนยันตัวตนมีที่ห้องยืนยันตัวตนที่เดียว ห้องต้อนรับมี
            // ปุ่มลิงก์ไปห้องนั้นกับปุ่มวิธีเริ่มต้น แผงเก่าที่มีปุ่มยืนยัน
            // ในห้องนี้จะถูกแทนเป็นแผงต้อนรับและตัวซ้ำถูกลบ
            const postedWelcome = await panelStep('แผงห้องต้อนรับ', () =>
                postPanelIfMissing(rooms.welcome, ['meovv_welcome_info', 'meovv_verify'],
                    welcomePanelPayload(guild, {
                        welcomeEnabled,
                        verifyRoomId: rooms.verify?.id || ''
                    }),
                    { pin: true }));
            if (postedWelcome?.posted) createdCount++;
            // การ์ดต้อนรับซ้ำใบเก่ารูปเทา/รูปพัง เก็บกวาดตอนตั้งค่าเลย
            // สมาชิกแต่ละคนเหลือใบล่าสุดใบเดียว ข้อความคนไม่แตะ
            await step('เก็บการ์ดต้อนรับซ้ำ', () =>
                sweepWelcomeCardDuplicates(rooms.welcome, client.user.id));
        }
        if (rooms.verify) await panelStep('แผงยืนยันตัวตน', () =>
            postPanelIfMissing(rooms.verify, 'meovv_verify', {
                embeds: [currentPanelEmbed('🛡️ ยืนยันตัวตน', 'กดปุ่มเดียว รับยศสมาชิกและเข้าห้องต่าง ๆ ได้เลย')],
                components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(memberRole ? `meovv_verify:${memberRole.id}` : 'meovv_verify').setLabel('ยืนยันตัวตน').setEmoji(animatedButtonEmoji(guild, 'sparkles', '✅')).setStyle(ButtonStyle.Success))]
            }, { pin: true }));
        if (rooms.shop) {
            await panelStep('แผงร้าน', async () => {
                const partitioned = await partitionRoleShopItems(guild, nextSettings.roleShopItems);
                return postOrUpdateRoleShopPanel(rooms.shop, guild.id, roleShopPanelSettings(nextSettings, partitioned), { returnResult: true });
            });
        }
        if (rooms.ticket) await panelStep('แผงเปิดตั๋ว', () =>
            postPanelIfMissing(rooms.ticket, ['meovv_ticket_open', 'meovv_ticket_select'], {
                embeds: [currentPanelEmbed('🎫 ติดต่อทีมงาน', 'กดปุ่มเดียว เปิดห้องคุยส่วนตัวกับทีมงาน')],
                components: [new ActionRowBuilder().addComponents(ticketOpenButton(guild))]
            }, { pin: true }));
        if (rooms.cards) await panelStep('แผงการ์ด', () =>
            postPanelIfMissing(rooms.cards, 'cc_open', {
                embeds: [currentPanelEmbed('🐾 การ์ดลูมาดริฟต์', 'กดปุ่มเปิดซอง รับเหรียญ และสะสมการ์ดต้นฉบับ')],
                components: [new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('cc_open').setLabel('เปิดซอง').setEmoji(animatedButtonEmoji(guild, 'sparkles', '🐾')).setStyle(ButtonStyle.Primary),
                    new ButtonBuilder().setCustomId('cc_daily').setLabel('รับเหรียญวันนี้').setEmoji(animatedButtonEmoji(guild, 'free', '🎁')).setStyle(ButtonStyle.Success),
                    new ButtonBuilder().setCustomId('cc_coins').setLabel('เช็กเหรียญ').setEmoji(animatedButtonEmoji(guild, 'money', '👛')).setStyle(ButtonStyle.Secondary)
                )]
            }));
        const owner = await guild.fetchOwner().catch(() => null);
        const summary = `⚡ **meovv ตั้งค่าให้แล้ว (${tpl.labelTh})**\nห้อง ยศ แผง และกัน raid พร้อมใช้ กดปุ่มอย่างเดียว คู่มือเริ่มต้นอยู่ในห้องทีมงาน\nเหลือเจ้าของทำเอง: กรอกเบอร์รับเงินเมื่อพร้อมขายจริง และกดให้ยศ **${staffRole?.name || tpl.staffRole}** กับคนที่ไว้ใจเอง`;
        const templateRow = new ActionRowBuilder().addComponents(
            ...Object.values(autoSetupApi.SETUP_TEMPLATES).map(t => new ButtonBuilder()
                .setCustomId(`cp_template:${t.id}`).setLabel(`ใช้แบบ${t.labelTh}`).setEmoji(t.emoji)
                .setStyle(t.id === tpl.id ? ButtonStyle.Success : ButtonStyle.Secondary))
        );
        if (rooms.staff) await panelStep('แผงเลือกแบบเซิร์ฟเวอร์', () =>
            postPanelIfMissing(rooms.staff, 'cp_template:', {
                embeds: [currentPanelEmbed('⚡ ตั้งค่าเซิร์ฟเวอร์ให้แล้ว', summary)],
                components: [templateRow]
            }));
        // คู่มือเริ่มต้นถาวรในห้องทีมงาน พร้อมเมนูปลดล็อกห้องตามความสนใจ
        if (controlPanelApi?.buildStarterGuidePayload && autoSetupApi.buildStarterGuide) {
            const webUrl = publicWebBase();
            const guidePayload = controlPanelApi.buildStarterGuidePayload({
                guide: autoSetupApi.buildStarterGuide(tpl.id, { guildName: guild.name }),
                interestPacks: autoSetupApi.INTEREST_PACKS || [],
                bannerUrl: ANIMATED_HEADER_URLS.guide,
                thumbnailUrl: panelThumbnailUrl()
            });
            if (rooms.staff) await panelStep('คู่มือเริ่มต้น', () =>
                postPanelIfMissing(rooms.staff, 'cp_interest:', guidePayload, { pin: true }));
        }
        // สิทธิ์ห้อง/หมวดที่ซ่อมเองไม่ได้ รวมเข้าขั้นที่ยังทำไม่ได้
        // พร้อมชื่อห้องและทางแก้ ไม่ปล่อยให้ขั้นค้างเป็นตัวเลขลอย ๆ
        for (const repairError of takeSetupRepairErrors(guild.id)) {
            if (!errors.some(e => e.labelTh === repairError.labelTh && e.error === repairError.error)) {
                errors.push(repairError);
            }
        }
        if (owner && firstSetup && !errors.length) await owner.send(`${summary}\nเซิร์ฟเวอร์: **${guild.name}**`).catch(() => null);
        // ห้องระบบชื่อซ้ำที่ยังเหลือหลังเก็บกวาด บอกตรง ๆ ไม่เงียบ
        // ห้องที่มีข้อความคนหรือพิสูจน์ไม่ได้จะไม่ถูกลบเองเด็ดขาด
        // ใช้รายงานจากตัวติดตั้งที่รู้เหตุผลรายห้องและห้องหลักที่เก็บไว้
        // เดิมสแกนชื่อมาตรฐานเป๊ะอย่างเดียว ห้องชื่อแต่งที่ซ้ำเลยไม่ถูกบอก
        // เก็บกวาดห้องซ้ำทุกชนิดอีกรอบ รวมห้องที่แบบนี้ไม่ได้สร้างตอนเริ่ม
        // ห้องหลักที่เพิ่งวางแผงไปปกป้องไว้ ไม่ลบหรือถอดแผงในรอบเดียวกัน
        const sweepOut = await step('เก็บกวาดห้องซ้ำ',
            () => sweepDuplicateSetupRooms(guild, {
                protectIds: Object.values(rooms).filter(Boolean).map(room => room.id)
            })) || { removed: [], kept: [] };
        // แผงเก่าชนิดที่รอบตั้งค่าไม่ได้วางเอง (ลบห้อง/ยศ โหมดจำลอง
        // กัน raid แผงหลัก) รีเฟรชใบเดิมให้เป็นปัจจุบันในรอบเดียวกัน
        const panelRefresh = await step('รีเฟรชแผงเก่า', () =>
            refreshStaleSystemPanels(guild, {
                rooms, settings: nextSettings, memberRole, template: tpl
            })) || { refreshed: [], removedDuplicates: 0, errors: [] };
        for (const line of panelRefresh.errors || []) {
            errors.push({ labelTh: 'รีเฟรชแผงเก่า', error: line });
        }
        // ขั้นซ่อมสิทธิ์ที่เกิดระหว่างเก็บกวาดและรีเฟรชแผง ต้องเข้าผลรอบนี้
        for (const repairError of takeSetupRepairErrors(guild.id)) {
            if (!errors.some(e => e.labelTh === repairError.labelTh && e.error === repairError.error)) {
                errors.push(repairError);
            }
        }
        const duplicateReports = takeSetupDuplicateReports(guild.id);
        const keptDuplicates = [...duplicateReports.kept];
        const removedDuplicates = [...duplicateReports.removed];
        for (const line of sweepOut.removed) {
            if (!removedDuplicates.includes(line)) removedDuplicates.push(line);
        }
        for (const line of sweepOut.kept) {
            const mention = line.match(/<#\d+>/)?.[0] || '';
            if (!mention || !keptDuplicates.some(existing => existing.includes(mention))) {
                keptDuplicates.push(line);
            }
        }
        for (const line of legacyRename.skipped) {
            if (!keptDuplicates.includes(line)) keptDuplicates.push(line);
        }
        for (const line of duplicateRoleLines) {
            if (!keptDuplicates.includes(line)) keptDuplicates.push(line);
        }
        for (const [key, room] of Object.entries(rooms)) {
            if (!room) continue;
            const standard = discordSyncApi?.SETUP_ROOM_STANDARD?.[key];
            if (!standard) continue;
            for (const channel of guild.channels.cache.values()) {
                if (String(channel.id) === String(room.id)) continue;
                if (channel.type !== ChannelType.GuildText) continue;
                if (/^ticket-/i.test(String(channel.name || ''))) continue;
                const decoratedKey = autoSetupApi?.setupRoomKeyFromDecoratedName
                    ? autoSetupApi.setupRoomKeyFromDecoratedName(channel.name) : '';
                if ((standard.names.includes(channel.name) || decoratedKey === key)
                    && !keptDuplicates.some(line => line.includes(`<#${channel.id}>`))) {
                    keptDuplicates.push(`<#${channel.id}> เก็บไว้เพราะพิสูจน์ไม่ได้ว่าเป็นห้องระบบหรือมีข้อความของสมาชิกอยู่ ห้องหลักที่เก็บไว้คือ <#${room.id}>`);
                }
            }
        }
        // ปุ่มเติมสิทธิ์: ลิงก์เชิญขอเฉพาะสิทธิ์ที่ต้องใช้ ไม่ขอผู้ดูแล
        // สูงสุด เลือกเซิร์ฟนี้ไว้ให้เลย เจ้าของกดอนุญาตแล้วกดตั้งค่าซ้ำ
        await roleGuardReady;
        const invitePermissions = roleGuardApi?.BOT_INVITE_PERMISSIONS || '9897014324242';
        const permissionFix = {
            missing: permissionDiag.missing,
            hierarchyBlocked: permissionDiag.hierarchyBlocked,
            // ปุ่มเติมสิทธิ์โผล่เฉพาะเมื่อพิสูจน์แล้วว่าขาดสิทธิ์รวมจริง
            // ข้อความรายห้องที่พูดถึงปุ่มนี้ไม่ทำให้ปุ่มโผล่เองอีก
            needsInviteButton: permissionDiag.needsInviteButton
                || Boolean(autoSetupApi?.guildLevelMissingPermissions
                    && autoSetupApi.guildLevelMissingPermissions(errors).length),
            inviteUrl: client.user?.id
                ? `https://discord.com/oauth2/authorize?client_id=${client.user.id}&permissions=${invitePermissions}&scope=bot%20applications.commands&guild_id=${guild.id}&disable_guild_select=true`
                : ''
        };
        return { template: tpl, rooms, memberRole, customerRole, staffRole, settings: nextSettings, createdCount, firstSetup, errors, keptDuplicates, removedDuplicates, renamedLegacy: legacyRename.renamed, refreshedPanels: panelRefresh.refreshed || [], permissionFix, shopEmoji, shopEmojiSummary: shopEmoji?.textTh || '' };
    }

    // ตั้งค่าทั้งหมด/เปลี่ยนแบบ/รีเฟรชแผง: ตอบรับทันที วิ่งเบื้องหลัง
    // แจ้งผลเมื่อเสร็จทั้งข้อความเฉพาะคนกดและห้องบันทึกแอดมิน
    // พร้อมบันทึกผลรอบล่าสุดไว้ในเครื่อง โทเคนปุ่มหมดอายุระหว่างงาน
    // ผลก็ไม่หาย และงานไม่หยุดกลางทางเพราะส่งข้อความไม่ได้
    async function startGuildSetup(interaction, { templateId = '', logLabel, doneText } = {}) {
        const guild = interaction.guild;
        const recordResult = (ok, summary) => {
            try {
                saveBotLocalSettings(interaction.guildId, {
                    lastSetupResult: { at: Date.now(), ok, summary: String(summary).slice(0, 3500) }
                });
            } catch {}
        };
        await startSetupJob({
            ack: () => interaction.deferUpdate(),
            notifyStarted: () => interaction.followUp({
                content: '⏳ เริ่มตั้งค่าให้แล้ว กำลังทำเบื้องหลัง เสร็จแล้วจะแจ้งผลที่นี่และห้องบันทึกแอดมิน ไม่ต้องกดซ้ำ',
                flags: MessageFlags.Ephemeral
            }),
            run: () => autoSetupGuild(guild, templateId),
            onDone: async result => {
                const summary = setupResultTh(result, doneText(result));
                recordResult(!(result.errors || []).length, summary);
                await logAdminAction(guild, interaction.user, `${logLabel(result)}\n${summary}`);
                await interaction.followUp({
                    content: summary,
                    components: setupFixComponents(result, interaction.guildId),
                    flags: MessageFlags.Ephemeral
                }).catch(() => null);
            },
            onError: async err => {
                const summary = `❌ ตั้งค่าไม่สำเร็จ: ${panelDedupeApi?.panelErrorTh ? panelDedupeApi.panelErrorTh(err) : err.message} กดปุ่มเดิมอีกครั้งได้ ใช้ห้องกับแผงเดิม ไม่สร้างซ้ำ`;
                recordResult(false, summary);
                await logAdminAction(guild, interaction.user, summary);
                await interaction.followUp({
                    content: summary,
                    flags: MessageFlags.Ephemeral
                }).catch(() => null);
            }
        });
        return true;
    }

    async function handleControlPanel(interaction) {
        const id = String(interaction.customId || '');
        if (id.startsWith('cp_template:') && !id.startsWith('cp_template_confirm:')) {
            if (!canManageGuildPanel(interaction)) return interaction.reply({ content: 'เฉพาะแอดมินเซิร์ฟเวอร์เท่านั้น', flags: MessageFlags.Ephemeral });
            const tplId = id.split(':')[1];
            const current = loadGuildSettings(interaction.guildId).setupTemplateId || '';
            if (current === tplId) {
                // ใช้แบบเดิมอยู่แล้วก็ต้องรีเฟรชแผงเก่าทุกห้องให้เป็นปัจจุบัน
                // เดิมตอบว่าใช้แบบนี้อยู่แล้วแล้วหยุด แผงต้อนรับ ยืนยันตัวตน
                // หน้าร้าน การ์ด ติดต่อทีมงาน และคู่มือเลยค้างของเก่าตลอด
                return startGuildSetup(interaction, {
                    templateId: tplId,
                    logLabel: result => `กดใช้แบบ${result.template.labelTh}เดิม รีเฟรชแผงเก่าทุกห้อง`,
                    doneText: result => `✅ เซิร์ฟเวอร์ใช้แบบ${result.template.labelTh}อยู่แล้ว รีเฟรชแผงเก่าทุกห้องให้เป็นปัจจุบันแล้ว ไม่ได้สร้างอะไรซ้ำ`
                });
            }
            return interaction.reply({
                content: 'เปลี่ยนแบบเซิร์ฟเวอร์จะสร้างห้อง/แผงของแบบใหม่เพิ่ม ของเดิมไม่ถูกลบ ยืนยันไหม',
                components: [new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(`cp_template_confirm:${tplId}`).setLabel('ยืนยันเปลี่ยนแบบ').setStyle(ButtonStyle.Danger)
                )],
                flags: MessageFlags.Ephemeral
            });
        }
        if (id.startsWith('cp_template_confirm:')) {
            if (!canManageGuildPanel(interaction)) return interaction.reply({ content: 'เฉพาะแอดมินเซิร์ฟเวอร์เท่านั้น', flags: MessageFlags.Ephemeral });
            return startGuildSetup(interaction, {
                templateId: id.split(':')[1],
                logLabel: result => `เปลี่ยนแบบเซิร์ฟเวอร์เป็นแบบ${result.template.labelTh} (ไม่ลบห้อง/ยศเดิม)`,
                doneText: result => `✅ ตั้งค่าแบบ${result.template.labelTh}ให้แล้ว ห้องและแผงพร้อมใช้ ไม่สร้างของซ้ำ`
            });
        }
        if (id.startsWith('cp_interest:')) {
            // เมนูปลดล็อกห้องตามความสนใจในคู่มือเริ่มต้น เฉพาะแอดมินกดเลือก
            if (!canManageGuildPanel(interaction)) return interaction.reply({ content: 'เฉพาะแอดมินเซิร์ฟเวอร์เท่านั้น', flags: MessageFlags.Ephemeral });
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            await Promise.all([controlPanelReady, autoSetupReady]);
            const settings = loadGuildSettings(interaction.guildId);
            const memberRole = interaction.guild.roles.cache.get(settings.autoRoleId);
            const staffRole = interaction.guild.roles.cache.get(settings.staffRoleId);
            if (!memberRole || !staffRole) return interaction.editReply('ยังไม่มียศสมาชิก/ทีมงาน กดปุ่มตั้งค่าทั้งหมดในแผงหลักก่อนนะ');
            const plan = autoSetupApi.planInterestUnlock(id.split(':')[1], interaction.values || [], {});
            const made = [];
            const panelErrors = [];
            for (const roomDef of plan.create) {
                const room = await ensureSetupRoom(interaction.guild, roomDef, memberRole, staffRole);
                made.push(`<#${room.id}>`);
                let panelResult = null;
                if (roomDef.key === 'shop') {
                    const partitioned = await partitionRoleShopItems(interaction.guild, settings.roleShopItems);
                    panelResult = await postOrUpdateRoleShopPanel(room, interaction.guildId,
                        roleShopPanelSettings(settings, partitioned), { returnResult: true });
                } else if (roomDef.key === 'ticket') {
                    await ensureGuildAnimatedEmoji(interaction.guild, 'ticket').catch(() => null);
                    panelResult = await postPanelIfMissing(room, ['meovv_ticket_open', 'meovv_ticket_select'], {
                        embeds: [currentPanelEmbed('🎫 ติดต่อทีมงาน', 'กดปุ่มเดียว เปิดห้องคุยส่วนตัวกับทีมงาน')],
                        components: [new ActionRowBuilder().addComponents(ticketOpenButton(interaction.guild))]
                    }, { pin: true });
                } else if (roomDef.key === 'cards') {
                    await ensureGuildShopEmojiSet(interaction.guild).catch(() => null);
                    panelResult = await postPanelIfMissing(room, 'cc_open', {
                        embeds: [currentPanelEmbed('🐾 การ์ดลูมาดริฟต์', 'กดปุ่มเปิดซอง รับเหรียญ และสะสมการ์ดต้นฉบับ')],
                        components: [new ActionRowBuilder().addComponents(
                            new ButtonBuilder().setCustomId('cc_open').setLabel('เปิดซอง').setEmoji(animatedButtonEmoji(interaction.guild, 'sparkles', '🐾')).setStyle(ButtonStyle.Primary),
                            new ButtonBuilder().setCustomId('cc_daily').setLabel('รับเหรียญวันนี้').setEmoji(animatedButtonEmoji(interaction.guild, 'free', '🎁')).setStyle(ButtonStyle.Success),
                            new ButtonBuilder().setCustomId('cc_coins').setLabel('เช็กเหรียญ').setEmoji(animatedButtonEmoji(interaction.guild, 'money', '👛')).setStyle(ButtonStyle.Secondary)
                        )]
                    });
                }
                if (panelResult?.error) panelErrors.push(`<#${room.id}> ${panelResult.error}`);
            }
            if (made.length) {
                await logAdminAction(interaction.guild, interaction.user, `ปลดล็อกห้องเพิ่ม: ${made.join(' ')}`);
            }
            // ห้องซ้ำที่เจอระหว่างปลดล็อก บอกห้องหลักและเหตุผลตรงนี้เลย
            const duplicateReports = takeSetupDuplicateReports(interaction.guildId);
            const duplicateText = [...duplicateReports.removed, ...duplicateReports.kept].length
                ? `\n${[...duplicateReports.removed, ...duplicateReports.kept].map(line => `• ${line}`).join('\n')}`
                : '';
            const repairText = takeSetupRepairErrors(interaction.guildId)
                .map(e => `\n• ${e.labelTh}: ${e.error}`).join('');
            if (panelErrors.length) {
                return interaction.editReply(`⚠️ ปลดล็อกห้องให้แล้ว: ${made.join(' ')} แต่แผงประจำห้องยังวางไม่ได้\n${panelErrors.join('\n')}\nแก้แล้วกดปุ่มวางแผงในแผงหลักอีกครั้ง ห้องเดิมใช้ต่อไม่สร้างซ้ำ${duplicateText}${repairText}`);
            }
            return interaction.editReply((made.length
                ? `✅ ปลดล็อกให้แล้ว: ${made.join(' ')} วางแผงประจำห้องให้แล้ว สมาชิกที่มียศเข้าห้องได้เลย`
                : 'หมวดที่เลือกมีห้องอยู่แล้ว ไม่ได้สร้างซ้ำ') + duplicateText + repairText);
        }
        if (!id.startsWith('cp:')) return false;
        // บอทเพิ่งเริ่ม ตัวแผงหลักอาจยังโหลดไม่เสร็จ รอให้เสร็จก่อน
        // ไม่งั้นปุ่มดี ๆ จะตกไปข้อความว่าปุ่มนี้ใช้ไม่ได้แล้ว
        if (!controlPanelApi) await controlPanelReady;
        if (!controlPanelApi) return false;
        if (!controlPanelApi.isOwnerAction(id, interaction.user.id)) {
            await interaction.reply({ content: 'แผงนี้เป็นของคนอื่น กดเปิดแผงของตัวเองจากปุ่มแผงหลักนะ', flags: MessageFlags.Ephemeral });
            return true;
        }
        const intent = controlPanelApi.parseIntent(id);
        if (!intent) {
            // ปุ่มแผงรุ่นเก่าที่ระบบไม่รู้จักแล้ว ตอบพร้อมปุ่มกลับเสมอ
            // เดิมกลืนเงียบ Discord เลยโชว์ว่ากดแล้วหมดเวลา
            await interaction.reply({
                content: 'ปุ่มนี้เป็นแผงรุ่นเก่า ใช้ต่อไม่ได้แล้ว กดกลับแผงหลักเพื่อใช้ปุ่มรุ่นปัจจุบันได้เลย',
                components: [new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(`cp:home:${interaction.user.id}:`)
                        .setLabel('กลับแผงหลัก').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
                )],
                flags: MessageFlags.Ephemeral
            }).catch(() => null);
            return true;
        }
        const adminSystems = new Set(['verify', 'guard', 'settings']);
        if ((intent.kind === 'setup' || adminSystems.has(intent.systemId)) && !canManageGuildPanel(interaction)) {
            await interaction.reply({ content: 'เฉพาะแอดมินเซิร์ฟเวอร์เท่านั้น', flags: MessageFlags.Ephemeral });
            return true;
        }
        if (intent.kind === 'home' || intent.kind === 'refresh') {
            await updateControlPanel(interaction, intent.systemId || '');
            return true;
        }
        if (intent.kind === 'open') {
            await updateControlPanel(interaction, intent.systemId);
            return true;
        }
        if (intent.kind === 'pick') {
            // เมนูเลือกหมวดบนแผงหลัก ค่าต้องเป็นระบบจริงและผ่านสิทธิ์แอดมินก่อน
            const systemId = String(interaction.values?.[0] || '');
            if (!controlPanelApi.SYSTEM_BY_ID[systemId]) {
                await interaction.reply({
                    content: 'เมนูนี้เป็นแผงรุ่นเก่า ใช้ต่อไม่ได้แล้ว กดกลับแผงหลักเพื่อใช้เมนูรุ่นปัจจุบันได้เลย',
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId(`cp:home:${interaction.user.id}:`)
                            .setLabel('กลับแผงหลัก').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
                    )],
                    flags: MessageFlags.Ephemeral
                }).catch(() => null);
                return true;
            }
            if (adminSystems.has(systemId) && !canManageGuildPanel(interaction)) {
                await interaction.reply({ content: 'เฉพาะแอดมินเซิร์ฟเวอร์เท่านั้น', flags: MessageFlags.Ephemeral });
                return true;
            }
            await updateControlPanel(interaction, systemId);
            return true;
        }
        if (intent.kind === 'setup') {
            return startGuildSetup(interaction, {
                logLabel: result => `กดตั้งค่าทั้งหมด (แบบ${result.template.labelTh})`,
                doneText: result => {
                    const phone = String(loadGuildSettings(interaction.guildId).walletPhone || '').replace(/\D/g, '');
                    const hasPhone = /^0[689]\d{8}$/.test(phone) && phone !== '0800000000';
                    return `✅ ตั้งค่าแบบ${result.template.labelTh}ให้ครบแล้ว${hasPhone ? '' : ' เหลือเจ้าของกรอกเบอร์รับเงินตอนพร้อมขายจริง'} และให้ยศทีมงานกับคนที่ไว้ใจเอง`;
                }
            });
        }
        const key = `${intent.systemId}.${intent.actionId}`;
        const actionDef = (controlPanelApi.SYSTEM_ACTIONS[intent.systemId] || []).find(a => a.id === intent.actionId);
        if (actionDef?.adminOnly && !canManageGuildPanel(interaction)) {
            await interaction.reply({ content: 'ปุ่มนี้สำหรับแอดมินเซิร์ฟเวอร์เท่านั้น', flags: MessageFlags.Ephemeral });
            return true;
        }
        const replyPanel = async systemId => updateControlPanel(interaction, systemId);
        if (key.startsWith('settings.template_')) {
            const tplId = key.replace('settings.template_', '');
            const current = loadGuildSettings(interaction.guildId).setupTemplateId || '';
            if (current === tplId) {
                // แบบเดิมก็รีเฟรชแผงเก่าทุกห้องเหมือนปุ่มเลือกแบบในห้องทีมงาน
                await startGuildSetup(interaction, {
                    templateId: tplId,
                    logLabel: result => `กดใช้แบบ${result.template.labelTh}เดิม รีเฟรชแผงเก่าทุกห้อง`,
                    doneText: result => `✅ เซิร์ฟเวอร์ใช้แบบ${result.template.labelTh}อยู่แล้ว รีเฟรชแผงเก่าทุกห้องให้เป็นปัจจุบันแล้ว ไม่ได้สร้างอะไรซ้ำ`
                });
            } else {
                await interaction.reply({
                    content: 'เปลี่ยนแบบเซิร์ฟเวอร์จะสร้างห้อง/แผงของแบบใหม่เพิ่ม ของเดิมไม่ถูกลบ ยืนยันไหม',
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId(`cp_template_confirm:${tplId}`).setLabel('ยืนยันเปลี่ยนแบบ').setStyle(ButtonStyle.Danger)
                    )],
                    flags: MessageFlags.Ephemeral
                });
            }
        } else if (key === 'settings.auto_setup') {
            await startGuildSetup(interaction, {
                logLabel: result => `กดตั้งค่าทั้งหมด (แบบ${result.template.labelTh})`,
                doneText: result => `✅ ตั้งค่าทั้งหมดแบบ${result.template.labelTh}ให้แล้ว`
            });
        } else if (key.startsWith('guard.preset_') || key === 'guard.turn_off') {
            // ตอบรับก่อนบันทึกค่าและวาดแผงใหม่ งานช้าทั้งสองอย่าง
            await interaction.deferUpdate();
            const preset = key.split('_').pop();
            const settings = loadGuildSettings(interaction.guildId);
            const patch = key === 'guard.turn_off'
                ? { automod: { ...(settings.automod || {}), enabled: false, antiInvite: false, antiSpam: false, antiRaid: false } }
                : { automod: { ...(settings.automod || {}), ...controlPanelApi.guardPresetPatch(preset, settings.automod?.logChannelId)?.automod } };
            const saved = await callHostRpc('save_guild_settings_ipc', { guildId: interaction.guildId, patch });
            if (!saved?.ok) {
                return interaction.followUp({ content: `บันทึกไม่สำเร็จ: ${saved?.error || 'ลองกดอีกครั้ง'}`, flags: MessageFlags.Ephemeral });
            }
            await logAdminAction(interaction.guild, interaction.user,
                key === 'guard.turn_off' ? 'ปิดกัน raid/สแปมทั้งหมด' : `ตั้งกัน raid แบบ${preset}`);
            await replyPanel('guard');
        } else if (key === 'shop.post_panel' || key === 'verify.post_panel' || key === 'ticket.post_panel') {
            // วางเฉพาะแผงที่กด ไม่วิ่งตั้งค่าทั้งเซิร์ฟ เดิมปุ่มวางแผงทุกปุ่ม
            // เรียกตัวตั้งค่าทั้งชุด ขั้นอื่นพังขั้นเดียวแผงที่กดเลยไม่ได้วาง
            // และเห็นแค่ข้อความรวมว่าทำรายการไม่สำเร็จ
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const panelSettings = loadGuildSettings(interaction.guildId);
            let result = null;
            let targetChannel = interaction.channel;
            let panelLabelTh = '';
            // วางแผงเมื่อไร เปลี่ยนชื่อเก่าที่พิสูจน์ได้ว่าเป็นของระบบก่อน
            const legacyRename = await renameLegacySystemNames(interaction.guild)
                .catch(() => ({ renamed: [], skipped: [], errors: [] }));
            try {
                if (key === 'shop.post_panel') {
                    panelLabelTh = 'แผงร้าน';
                    await ensureGuildShopEmojiSet(interaction.guild).catch(() => null);
                    const { safeItems, blockedItems } = await partitionRoleShopItems(
                        interaction.guild, panelSettings.roleShopItems);
                    result = await postOrUpdateRoleShopPanel(
                        targetChannel, interaction.guildId,
                        roleShopPanelSettings(panelSettings, { safeItems, blockedItems }),
                        { returnResult: true });
                    if (blockedItems.length && !result.error) {
                        result = { ...result, noteTh: `มีรายการรอเจ้าของแก้ก่อนขาย ${blockedItems.length} รายการ ดูเหตุผลบนแผงร้านยศ` };
                    }
                    await ensureAdminAlertChannel(interaction.guild, { reason: 'shop-panel' }).catch(() => null);
                } else if (key === 'ticket.post_panel') {
                    panelLabelTh = 'แผงเปิดตั๋ว';
                    await ensureGuildAnimatedEmoji(interaction.guild, 'ticket').catch(() => null);
                    result = await postPanelIfMissing(targetChannel,
                        ['meovv_ticket_open', 'meovv_ticket_select'], {
                            embeds: [new EmbedBuilder().setColor(0xe12d84)
                                .setTitle('🎫 ติดต่อทีมงาน')
                                .setDescription('กดปุ่มเดียว เปิดห้องคุยส่วนตัวกับทีมงาน')
                                .setImage(ANIMATED_HEADER_URLS.ticket)
                                .setThumbnail(ticketPanelThumbnailUrl())
                                .setFooter({ text: ANIMATED_EMOJI_CREDIT_TH })],
                            components: [new ActionRowBuilder().addComponents(
                                ticketOpenButton(interaction.guild))]
                        }, { pin: true });
                } else {
                    panelLabelTh = 'แผงยืนยันตัวตน';
                    const roleId = String(panelSettings.autoRoleId || '');
                    const role = /^\d{15,22}$/.test(roleId)
                        ? (interaction.guild.roles.cache.get(roleId)
                            || await interaction.guild.roles.fetch(roleId).catch(() => null))
                        : null;
                    if (!role) {
                        return interaction.editReply('ยังไม่ได้เลือกยศสมาชิกสำหรับยืนยันตัวตน กดปุ่มเลือกยศสมาชิกในแผงยืนยันตัวตนก่อน แล้วค่อยกดวางแผงอีกครั้ง');
                    }
                    const guard = await checkGrantableRole(role, interaction.guildId);
                    if (!guard.ok) {
                        return interaction.editReply(`ยศ **${role.name}** มีสิทธิ์ระดับผู้ดูแล ใช้แจกตอนยืนยันตัวตนไม่ได้ เลือกยศสมาชิกธรรมดาก่อนนะ`);
                    }
                    // มีห้องยืนยันตัวตนของระบบอยู่แล้ววางที่นั่น กดจากห้องนั้น
                    // เองก็วางห้องเดิม ไม่มีห้องระบบค่อยวางห้องที่กดอยู่
                    await ensureGuildShopEmojiSet(interaction.guild).catch(() => null);
                    targetChannel = findSetupRoom(interaction.guild, 'verify') || interaction.channel;
                    result = await postPanelIfMissing(targetChannel, 'meovv_verify', {
                        embeds: [new EmbedBuilder().setColor(0xe12d84)
                            .setTitle('🛡️ ยืนยันตัวตน')
                            .setDescription('กดปุ่มเดียว รับยศสมาชิกและเข้าห้องต่าง ๆ ได้เลย')
                            .setImage(ANIMATED_HEADER_URLS.verify)
                            .setThumbnail(panelThumbnailUrl())
                            .setFooter({ text: ANIMATED_EMOJI_CREDIT_TH })],
                        components: [new ActionRowBuilder().addComponents(
                            new ButtonBuilder().setCustomId(`meovv_verify:${role.id}`)
                                .setLabel('ยืนยันตัวตน').setEmoji(animatedButtonEmoji(interaction.guild, 'sparkles', '✅')).setStyle(ButtonStyle.Success))]
                    }, { pin: true });
                }
            } catch (err) {
                return interaction.editReply(`❌ ${panelDedupeApi?.panelErrorTh ? panelDedupeApi.panelErrorTh(err) : err.message}`);
            }
            if (result?.error) return interaction.editReply(`❌ ${result.error}`);
            const whereTh = targetChannel?.id ? `ในห้อง <#${targetChannel.id}>` : 'ในห้องนี้';
            const doneTh = result?.posted
                ? `✅ วาง${panelLabelTh}${whereTh}ให้แล้ว`
                : `✅ อัปเดต${panelLabelTh}เดิม${whereTh}ให้แล้ว ไม่ได้โพสต์ซ้อน`;
            const removedTh = result?.removedDuplicates
                ? ` และลบแผงซ้ำของบอทออก ${result.removedDuplicates} ใบ` : '';
            const noteTh = result?.noteTh ? `\n${result.noteTh}` : '';
            // วางแผงเสร็จแล้วเก็บกวาดห้องซ้ำชนิดเดียวกัน ห้องที่เพิ่งวางแผง
            // ปกป้องไว้ ห้องมีข้อความคนเก็บห้องลบเฉพาะแผงซ้ำ
            const sweepKey = key === 'shop.post_panel' ? 'shop'
                : key === 'ticket.post_panel' ? 'ticket' : 'verify';
            const sweepOut = await sweepDuplicateSetupRooms(interaction.guild, {
                keys: [sweepKey],
                protectIds: targetChannel?.id ? [targetChannel.id] : []
            }).catch(() => ({ removed: [], kept: [] }));
            const renameLines = [...legacyRename.renamed, ...(result?.renamedLegacy || [])];
            const extraLines = [...new Set([
                ...renameLines, ...legacyRename.skipped, ...legacyRename.errors,
                ...sweepOut.removed, ...sweepOut.kept
            ])];
            const extraTh = extraLines.length
                ? `\n${extraLines.map(line => `• ${line}`).join('\n')}` : '';
            await interaction.editReply(`${doneTh}${removedTh}${noteTh}${extraTh}`);
        } else if (key === 'shop.set_phone' || key === 'settings.money') {
            await interaction.showModal(new ModalBuilder().setCustomId('cp_modal:phone').setTitle('ตั้งเบอร์รับเงิน')
                .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
                    .setCustomId('phone').setLabel('เบอร์รับเงินซองอั่งเปา').setStyle(TextInputStyle.Short).setRequired(true))));
        } else if (key === 'support.ask' || key === 'ai.chat' || key === 'ai.image') {
            const mode = key === 'ai.image' ? 'image' : key === 'ai.chat' ? 'chat' : 'support';
            await interaction.showModal(new ModalBuilder().setCustomId(`cp_modal:${mode}`).setTitle(mode === 'image' ? 'สร้างรูป' : 'ถาม meovv')
                .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
                    .setCustomId('text').setLabel(mode === 'image' ? 'อยากได้รูปอะไร' : 'พิมพ์คำถาม').setStyle(TextInputStyle.Paragraph).setRequired(true))));
        } else if (key === 'ticket.open_ticket' || key === 'support.open_ticket') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            try {
                const { channel, existing } = await openTicketChannel(interaction, 'ติดต่อสอบถาม');
                await interaction.editReply(existing
                    ? `คุณมีห้อง Ticket เปิดอยู่แล้ว: <#${channel.id}> ไม่ได้สร้างห้องซ้ำ`
                    : `✅ เปิด Ticket แล้ว: <#${channel.id}>`);
            } catch (err) {
                await interaction.editReply(`❌ สร้างห้อง Ticket ไม่สำเร็จ: ${err.message} ลองกดอีกครั้ง ถ้ายังไม่ได้แจ้งแอดมินเซิร์ฟเวอร์นะ`);
            }
        } else if (key.startsWith('cat.')) {
            const map = { 'cat.open_pack': 'cc_open', 'cat.daily': 'cc_daily', 'cat.coins': 'cc_coins', 'cat.collection': 'cc_collection', 'cat.top': 'cc_top', 'cat.drop': 'cc_drop', 'cat.battle': 'cc_battle' };
            await CatCards.runAction(interaction, map[key]);
        } else if (key === 'shop.open_catalog') {
            await DiscordStoreV2.openCatalog(interaction);
        } else if (key === 'shop.my_balance') {
            await RoleShop.showGuildBalance(interaction);
        } else if (key === 'shop.manage_items') {
            await interaction.reply({ content: 'จัดการสินค้า สต็อก และคูปองที่หน้าแอดมินเว็บ กดปุ่มด้านล่างได้เลย', components: [new ActionRowBuilder().addComponents(
                new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('เปิดหน้าแอดมินร้าน').setURL(`${publicWebBase()}/admin`))], flags: MessageFlags.Ephemeral });
        } else if (key === 'verify.pick_role' || key === 'ticket.pick_staff_role' || key === 'settings.roles') {
            const kind = key === 'verify.pick_role' ? 'verify_role' : key === 'ticket.pick_staff_role' ? 'staff_role' : 'welcome_role';
            await interaction.reply({ content: 'เลือกยศจากเมนูด้านล่าง บันทึกให้ทันที', components: [new ActionRowBuilder().addComponents(
                new RoleSelectMenuBuilder().setCustomId(`cp_pick:${kind}`).setPlaceholder('เลือกยศ').setMinValues(1).setMaxValues(1))], flags: MessageFlags.Ephemeral });
        } else if (key === 'settings.welcome') {
            await interaction.reply({ content: 'เลือกห้องต้อนรับสมาชิกใหม่จากเมนูด้านล่าง', components: [new ActionRowBuilder().addComponents(
                new ChannelSelectMenuBuilder().setCustomId('cp_pick:welcome_channel').setPlaceholder('เลือกห้องต้อนรับ')
                    .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
                    .setMinValues(1).setMaxValues(1))], flags: MessageFlags.Ephemeral });
        } else if (key === 'verify.test_verify') {
            await verifyMember(interaction);
        } else if (key === 'support.faq') {
            // ตอบรับทันทีก่อนประกอบเมนูถามตอบ กดแล้วเห็นเมนูเลย
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            await interaction.editReply(faqMenuPayload(interaction.guild));
        } else if (key === 'ai.quota') {
            // ตอบรับก่อนถามโฮสต์เรื่องโควตา เดิมรอคำตอบก่อนตอบรับ
            // โฮสต์ช้าเกินสามวินาทีปุ่มเลยหมดเวลาทั้งที่เช็กได้
            const fromQuotaMessage = String(interaction.message?.content || '').includes('โควตา meovv AI');
            if (fromQuotaMessage) await interaction.deferUpdate();
            else await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const res = await callHostRpc('meovv_ai_quota', {
                discordUserId: interaction.user.id, guildId: interaction.guildId || ''
            }).catch(() => null);
            const q = res?.quota;
            const text = res?.ok && q
                ? `📊 โควตา meovv AI (แพ็ก ${q.planName || '-'})\nใช้ไป ${Number(q.usedTokens || 0).toLocaleString()} โทเคน · คงเหลือ **${Number(q.remainingTokens || 0).toLocaleString()} / ${Number(q.monthlyTokenLimit || 0).toLocaleString()}** โทเคน`
                    + (res.imageTokenCost ? `\nสร้างรูปใช้ ${Number(res.imageTokenCost).toLocaleString()} โทเคน/รูป` : '')
                    + (q.resetAt ? `\nรีเซ็ต <t:${Math.floor(Date.parse(q.resetAt) / 1000)}:D>` : '')
                : res?.ok
                    ? 'เซิร์ฟเวอร์นี้ยังไม่ได้ผูกโควตา meovv AI แอดมินเปิดแพ็กให้ก่อนนะ'
                    : 'เช็กโควตาไม่สำเร็จ ลองกดรีเฟรชอีกครั้ง';
            const payload = {
                content: text,
                components: [new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(`cp:act:${interaction.user.id}:ai.quota`).setLabel('รีเฟรชโควตา').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder().setCustomId(`cp:home:${interaction.user.id}:`).setLabel('กลับแผงหลัก').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
                )],
                flags: MessageFlags.Ephemeral
            };
            // กดรีเฟรชจากข้อความโควตาเดิม = แก้ข้อความเดิม ไม่สร้างแผงซ้อน
            await interaction.editReply({ content: text, components: payload.components });
        } else if (key === 'settings.test_mode') {
            await TestMode.showPanel(interaction);
        } else {
            await replyPanel(intent.systemId);
        }
        return true;
    }

    function antiRaidPanelPayload(guildId, automodInput) {
        const guild = client.guilds.cache.get(guildId) || null;
        const am = automodInput && typeof automodInput === 'object' ? automodInput : {};
        const state = (on) => on ? '✅ เปิด' : '⏸️ ปิด';
        const minDays = Math.max(0, Math.floor(Number(am.minAccountAgeDays) || 0));
        const kickNew = am.antiRaidAction === 'kick';
        const logId = String(am.logChannelId || '').trim();
        const toggleBtn = (action, label, on, emojiKind, fallback) => new ButtonBuilder()
            .setCustomId(`meovv_ar:${action}`)
            .setLabel(`${label}: ${on ? 'เปิด' : 'ปิด'}`)
            .setEmoji(animatedButtonEmoji(guild, emojiKind, fallback))
            .setStyle(on ? ButtonStyle.Success : ButtonStyle.Secondary);
        return {
            embeds: [new EmbedBuilder()
                .setColor(getGuildEmbedColor(guildId))
                .setTitle('🛡️ แผงกัน raid / ออโต้มอด')
                .setDescription([
                    '• **กันแท็กหมู่ @everyone/@here:** ✅ เปิดตลอด — คนไม่มีสิทธิ์แท็กหมู่โดนลบข้อความ + เตือน + บันทึก log เจ้าของเซิร์ฟเวอร์ ทีมงาน และคนมีสิทธิ์ตามยศไม่โดน',
                    `• **ออโต้มอด (กฎอื่น + ชั้นสำรองกันแท็กหมู่):** ${state(Boolean(am.enabled))}`,
                    `• **กันลิงก์เชิญเซิร์ฟอื่น:** ${state(Boolean(am.antiInvite))}`,
                    `• **กันสแปมข้อความถี่:** ${state(Boolean(am.antiSpam))}`,
                    `• **กันบัญชีใหม่:** ${state(Boolean(am.antiRaid))} เกณฑ์อายุบัญชีขั้นต่ำ **${minDays} วัน** เจอแล้ว${kickNew ? '**เตะออกอัตโนมัติ**' : '**แจ้งทีมงานอย่างเดียว ไม่เตะเอง**'}`,
                    `• **ห้อง log:** ${/^\d{15,22}$/.test(logId) ? `<#${logId}>` : 'ยังไม่ได้ตั้ง — ตั้งไว้จะเห็นทุกครั้งที่บอทลบข้อความ'}`,
                    '',
                    'กดปุ่มด้านล่างเพื่อเปลี่ยนค่าได้เลย บันทึกทันทีทุกครั้งที่กด'
                ].join('\n'))
                .setImage(ANIMATED_HEADER_URLS.antiraid)
                .setThumbnail(panelThumbnailUrl())
                .setFooter({ text: ANIMATED_EMOJI_CREDIT_TH })],
            components: [
                new ActionRowBuilder().addComponents(
                    toggleBtn('toggle_enabled', 'ออโต้มอด', Boolean(am.enabled), 'lock', '🛡️'),
                    toggleBtn('toggle_invite', 'กันลิงก์เชิญ', Boolean(am.antiInvite), 'bell', '🔔'),
                    toggleBtn('toggle_spam', 'กันสแปม', Boolean(am.antiSpam), 'warning', '⚠️'),
                    toggleBtn('toggle_new_account', 'กันบัญชีใหม่', Boolean(am.antiRaid), 'eyes', '👀')
                ),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('meovv_ar:cycle_age')
                        .setLabel(`เกณฑ์อายุบัญชี: ${minDays} วัน (กดเปลี่ยน)`)
                        .setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder().setCustomId('meovv_ar:toggle_action')
                        .setLabel(kickNew ? 'ระดับเข้ม: เตะบัญชีใหม่ออก' : 'ระดับเข้ม: แจ้งทีมงานอย่างเดียว')
                        .setStyle(kickNew ? ButtonStyle.Danger : ButtonStyle.Secondary),
                    new ButtonBuilder().setCustomId('meovv_ar:clear_log')
                        .setLabel('ล้างห้อง log')
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(!/^\d{15,22}$/.test(logId))
                ),
                new ActionRowBuilder().addComponents(
                    new ChannelSelectMenuBuilder()
                        .setCustomId('meovv_ar_log_channel')
                        .setPlaceholder('เลือกห้อง log สำหรับแจ้งเตือนกัน raid…')
                        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
                ),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('meovv_ar:refresh').setLabel('รีเฟรชสถานะ').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder().setCustomId('meovv_panel_back').setLabel('กลับแผงหลัก').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
                )
            ]
        };
    }

    // บันทึกค่าออโต้มอดทั้งก้อน (โฮสต์แทนที่ทั้งอ็อบเจกต์) แล้วคืนค่าล่าสุดจากโฮสต์
    async function saveAutomodFromPanel(interaction, mutate) {
        const current = loadGuildSettings(interaction.guildId).automod || {};
        const next = { ...current };
        mutate(next);
        const rpc = await callHostRpc('save_guild_settings_ipc', {
            guildId: interaction.guildId, patch: { automod: next }
        });
        if (!rpc?.ok) throw new Error(rpc?.error || 'บันทึกตั้งค่าไม่สำเร็จ');
        return rpc.settings?.automod || next;
    }

    async function Commands(interaction) {
        if (!interaction.isChatInputCommand()) return;
        const flags = MessageFlags.Ephemeral;

        if (interaction.commandName === 'meovv') {
            const webUrl = publicWebBase();
            const guildColor = getGuildEmbedColor(interaction.guildId);
            const embed = new EmbedBuilder()
                .setColor(guildColor)
                .setTitle('✨ meovv — Discord Studio & Web Store')
                .setDescription('จัดห้องกับยศ ทำการ์ดประกาศ ขายของในเซิร์ฟ และตั้งค่าบอท กดปุ่มทำได้เลย\n\nปุ่มเชิญบอทขอสิทธิ์เท่าที่ใช้ทำงาน ไม่ขอสิทธิ์ผู้ดูแลสูงสุดและไม่ขอแบนสมาชิก');
            embed.setImage(ownerHomeImageUrl() || ANIMATED_HEADER_URLS.main);
            embed.setThumbnail(panelThumbnailUrl());
            embed.setFooter({ text: ANIMATED_EMOJI_CREDIT_TH });

            const row = new ActionRowBuilder();
            if (/^https?:\/\//i.test(webUrl)) {
                row.addComponents(
                    new ButtonBuilder().setLabel('Discord Studio').setEmoji('🎨').setStyle(ButtonStyle.Link).setURL(webUrl),
                    new ButtonBuilder().setLabel('หน้าร้าน /store').setEmoji('🛍️').setStyle(ButtonStyle.Link).setURL(`${webUrl}/store`),
                    new ButtonBuilder().setLabel('เชิญบอท').setEmoji('🤖').setStyle(ButtonStyle.Link).setURL(`${webUrl}/invite`)
                );
            }
            row.addComponents(new ButtonBuilder().setCustomId('xm_balance').setLabel('เช็กเงิน').setEmoji(animatedButtonEmoji(interaction.guild, 'money', '👛')).setStyle(ButtonStyle.Secondary));
            if (row.components.length < 5) {
                row.addComponents(new ButtonBuilder().setCustomId('meovv_faq_menu').setLabel('ถาม-ตอบ').setEmoji(animatedButtonEmoji(interaction.guild, 'bulb', '📘')).setStyle(ButtonStyle.Secondary));
            }
            const rows = [row];
            if (canManageGuildPanel(interaction)) {
                rows.push(new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('meovv_panel_main').setLabel('แผงควบคุม').setEmoji(animatedButtonEmoji(interaction.guild, 'chart', '🎛️')).setStyle(ButtonStyle.Primary),
                    new ButtonBuilder().setCustomId('meovv_ar:open').setLabel('กัน raid / ออโต้มอด').setEmoji(animatedButtonEmoji(interaction.guild, 'lock', '🛡️')).setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder().setCustomId('gc:open').setLabel('ลบห้อง/ยศ').setEmoji(animatedButtonEmoji(interaction.guild, 'x', '🗑️')).setStyle(ButtonStyle.Secondary)
                ));
            }
            return interaction.reply({ embeds: [embed], components: rows, flags });
        }

        // ทางลัดเปิดแผงกัน raid (ทางหลักคือปุ่มในแผงควบคุม)
        if (interaction.commandName === 'antiraid') {
            if (!canManageGuildPanel(interaction)) {
                return interaction.reply({ content: '```❌ เฉพาะแอดมินหรือผู้มีสิทธิ์ Manage Server เท่านั้น```', flags });
            }
            const settings = loadGuildSettings(interaction.guildId);
            return interaction.reply({ ...antiRaidPanelPayload(interaction.guildId, settings.automod), flags });
        }

        if (interaction.commandName === 'stock') {
            await interaction.deferReply({ flags });
            await storeV2Ready;
            let payload = await Stock.StockPanel(getGuildEmbedColor(interaction.guildId));
            if (storeV2Api?.fixStockPanelPayload) {
                payload = storeV2Api.fixStockPanelPayload(payload, { guildName: interaction.guild?.name || '' });
            }
            return interaction.editReply(payload);
        }

        if (interaction.commandName === 'role_shop') {
            const canManage = Admin.isAdmin(interaction.user.id)
                || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
                || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
            if (!canManage) {
                return interaction.reply({ content: '```❌ เฉพาะแอดมินหรือผู้มีสิทธิ์ Manage Server เท่านั้น```', flags });
            }
            await interaction.deferReply({ flags });
            const shopSettings = loadGuildSettings(interaction.guildId);
            const { safeItems, blockedItems } = await partitionRoleShopItems(interaction.guild, shopSettings.roleShopItems);
            await postOrUpdateRoleShopPanel(interaction.channel, interaction.guildId, roleShopPanelSettings(shopSettings, { safeItems, blockedItems }));
            await ensureAdminAlertChannel(interaction.guild, { reason: 'shop-panel' }).catch(() => null);
            return interaction.editReply({
                content: blockedItems.length
                    ? `✅ วางแผงขายยศแล้ว (มีแผงเดิมจะอัปเดตแผงเดิม ไม่โพสต์ซ้อน) รายการตั้งไว้ครบ ${safeItems.length + blockedItems.length} รายการ กดซื้อได้ ${safeItems.length} ใบ รอเจ้าของแก้ ${blockedItems.length} ใบ ดูเหตุผลใต้ชื่อยศบนแผง`
                    : safeItems.length
                        ? '✅ วางแผงขายยศของเซิร์ฟเวอร์นี้แล้ว มีแผงเดิมอยู่จะอัปเดตแผงเดิม ไม่โพสต์ซ้อน'
                        : '✅ วางแผงขายยศแล้ว แต่ตอนนี้ยังไม่มียศเปิดขาย (0 รายการ) แผงจะบอกสถานะว่างและปิดปุ่มเติมซองไว้ก่อน เพิ่มรายการยศแล้วกดวางแผงอีกครั้งได้เลย',
                flags
            });
        }

        if (interaction.commandName === 'setup_shop') {
            const canManage = Admin.isAdmin(interaction.user.id)
                || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
                || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
            if (!canManage) {
                return interaction.reply({ content: '```❌ เฉพาะแอดมินหรือผู้มีสิทธิ์ Manage Server เท่านั้น```', flags });
            }
            const phoneInp = interaction.options.getString('เบอร์รับเงิน');
            const logCh = interaction.options.getChannel('ห้องแจ้งเตือน');
            if (!phoneInp && !logCh) {
                const cur = loadGuildSettings(interaction.guildId);
                const webUrl = publicWebBase();
                const setupLink = /^https?:\/\//i.test(webUrl) ? `\n• ตั้งค่ารายการยศ & ปรับแต่งเพิ่มได้ที่: ${webUrl}/?view=security&autostart=1` : '';
                return interaction.reply({
                    content: `⚙️ **ตั้งค่าร้านขายยศของเซิร์ฟนี้**\n• เบอร์รับเงินปัจจุบัน: \`${RoleShop.maskPhone(cur.walletPhone)}\`\n• ห้องแจ้งเตือนออเดอร์: ${cur.paymentLogChannelId ? `<#${cur.paymentLogChannelId}>` : 'ยังไม่ได้ตั้ง'}\n• รายการยศที่เปิดขาย: **${Array.isArray(cur.roleShopItems) ? cur.roleShopItems.length : 0} รายการ**\n\n💡 เปลี่ยนเบอร์รับเงินได้จากปุ่มตั้งค่าในแผงหลัก หรือกดปุ่มด้านล่างส่งแผงขายยศเข้าห้องนี้${setupLink}`,
                    flags
                });
            }
            await interaction.deferReply({ flags });
            const patch = {};
            if (phoneInp !== null) patch.walletPhone = phoneInp;
            if (logCh) patch.paymentLogChannelId = logCh.id;
            const rpc = await callHostRpc('save_guild_settings_ipc', { guildId: interaction.guildId, patch });
            if (!rpc.ok) return interaction.editReply(`❌ ${rpc.error || 'บันทึกตั้งค่าไม่สำเร็จ'}`);
            let s = rpc.settings || {};
            if (!s.paymentLogChannelId) {
                const alert = await ensureAdminAlertChannel(interaction.guild, { reason: 'shop-setup' }).catch(() => null);
                if (alert?.channelId) s = { ...s, paymentLogChannelId: alert.channelId };
            }
            return interaction.editReply(`✅ บันทึกตั้งค่าร้านขายยศประจำเซิร์ฟนี้แล้ว!\n• เบอร์รับเงินซองอั่งเปา: \`${RoleShop.maskPhone(s.walletPhone)}\`\n• ห้องแจ้งเตือน: ${s.paymentLogChannelId ? `<#${s.paymentLogChannelId}>` : 'ไม่ได้ตั้ง'}\n\nกดปุ่มในแผงหลักเพื่อวางแผงขายยศ หรือไปเพิ่มรายการยศบนหน้าเว็บ Studio ได้ทันที`);
        }

        if (interaction.commandName === 'ticket') {
            if (!Admin.isAdmin(interaction.user.id) && !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
                return interaction.reply({ content: '```❌ เฉพาะแอดมินเท่านั้น```', flags });
            }
            const topic = interaction.options.getString('หัวข้อ') || 'ติดต่อสอบถาม';
            const ticketOptions = polishApi?.TICKET_TOPIC_OPTIONS || [
                { value: 'แจ้งโอน / เช็กยอด', label: 'แจ้งโอน / เช็กยอด', description: 'สลิปค้างตรวจ ซองอั่งเปา หรือยอดเงินไม่เข้า', emoji: '💳' },
                { value: 'เคลมประกัน / เปลี่ยนคีย์', label: 'เคลมประกัน / เปลี่ยนคีย์', description: 'แจ้งปัญหาสินค้าในระยะประกัน', emoji: '🛡️' },
                { value: 'สอบถาม / จ้างจัดเซิร์ฟ', label: 'สอบถาม / จ้างจัดเซิร์ฟ', description: 'สั่งจัดหมวดหมู่ห้อง หรือตั้งค่าระบบร้าน', emoji: '🎨' },
                { value: 'ติดต่อแอดมิน', label: 'ติดต่อแอดมิน', description: 'คุยกับทีมงานโดยตรง', emoji: '💬' }
            ];
            await discordSyncReady;
            const ticketStandardNames = discordSyncApi?.SETUP_ROOM_STANDARD?.ticket?.names || [];
            if (ticketStandardNames.includes(interaction.channel?.name)
                && !loadBotLocalSettings(interaction.guildId).setupRoomIds?.ticket) {
                saveBotLocalSettings(interaction.guildId, {
                    setupRoomIds: {
                        ...loadBotLocalSettings(interaction.guildId).setupRoomIds,
                        ticket: interaction.channelId
                    }
                });
            }
            await ensureGuildAnimatedEmoji(interaction.guild, 'ticket').catch(() => null);
            const ticketPanelResult = await postPanelIfMissing(interaction.channel, ['meovv_ticket_select', 'meovv_ticket_open'], {
                embeds: [new EmbedBuilder()
                    .setColor(getGuildEmbedColor(interaction.guildId))
                    .setAuthor({ name: 'SUPPORT DESK · PRIVATE TICKET' })
                    .setTitle(`🎫 ${topic}`)
                    .setImage(ANIMATED_HEADER_URLS.ticket)
                    .setThumbnail(ticketPanelThumbnailUrl())
                    .setDescription('เลือกหัวข้อด้านล่าง เปิดห้อง **Ticket ส่วนตัว** คุยกับทีมงานได้เลยครับ\nปิดห้องแล้ว ประวัติแชท (`.txt`) จะส่งให้ทาง DM เอง')
                    .setFooter({ text: `เปิดทีละ 1 ห้องต่อ 1 หัวข้อนะ ทีมงานจะได้ดูแลไว ๆ · ${ANIMATED_EMOJI_CREDIT_TH}` })],
                components: [new ActionRowBuilder().addComponents(
                    new StringSelectMenuBuilder()
                        .setCustomId('meovv_ticket_select')
                        .setPlaceholder('เลือกหัวข้อที่ต้องการติดต่อทีมงาน...')
                        .addOptions(ticketOptions.map(o => ({
                            label: o.label,
                            value: o.value,
                            description: o.description,
                            emoji: o.emoji
                        })))
                ), new ActionRowBuilder().addComponents(
                    ticketOpenButton(interaction.guild)
                )]
            }, { pin: true });
            if (ticketPanelResult?.error) {
                return interaction.reply({ content: `❌ ${ticketPanelResult.error}`, flags });
            }
            return interaction.reply({ content: '✅ วางแผงเปิด Ticket พร้อมเมนูเลือกหัวข้อแล้ว (มีแผงเดิมอยู่จะอัปเดตแผงเดิม ไม่โพสต์ซ้อน)', flags });
        }

        if (interaction.commandName === 'close') {
            const ch = interaction.channel;
            const settings = loadGuildSettings(interaction.guildId);
            const isTicketChannel = Boolean(ch && (ch.name?.startsWith('ticket-') || (settings.ticketCategoryId && ch.parentId === settings.ticketCategoryId)));
            if (!isTicketChannel) {
                return interaction.reply({ content: '❌ คำสั่ง `/close` ใช้ได้เฉพาะภายในห้อง Ticket เท่านั้น', flags });
            }
            const staffRole = resolveStaffRole(interaction.guild, settings);
            const isStaff = canManageGuildPanel(interaction)
                || (staffRole && interaction.member?.roles?.cache?.has(staffRole.id));
            const isOpener = Boolean(ch.permissionOverwrites?.cache?.get(interaction.user.id));
            if (!isStaff && !isOpener) {
                return interaction.reply({ content: 'ปิดตั๋วได้เฉพาะผู้เปิดตั๋วหรือทีมงานเท่านั้น', flags });
            }
            return interaction.reply({
                content: 'ปิดตั๋วแล้วห้องนี้จะลบ ประวัติแชทส่งเป็นไฟล์ให้ผู้เปิดทาง DM ยืนยันปิดไหม',
                components: [new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('meovv_ticket_close_confirm').setLabel('ยืนยันปิดตั๋ว').setStyle(ButtonStyle.Danger)
                )],
                flags
            });
        }

        if (interaction.commandName === 'rank') {
            await interaction.deferReply({ flags });
            const target = interaction.options.getUser('สมาชิก') || interaction.user;
            const rpc = await callHostRpc('get_xp_rank_ipc', { guildId: interaction.guildId, discordUserId: target.id });
            if (!rpc.ok) return interaction.editReply('❌ ดึงข้อมูลเลเวลไม่ได้ตอนนี้');
            const me = rpc.me;
            const eb = new EmbedBuilder()
                .setColor(getGuildEmbedColor(interaction.guildId))
                .setTitle(`📊 อันดับเลเวลของ ${target.username}`)
                .setThumbnail(target.displayAvatarURL({ size: 256 }))
                .setDescription(me
                    ? `• อันดับในเซิร์ฟ: **#${me.rank}**\n• เลเวลปัจจุบัน: **Level ${me.level}**\n• XP สะสม: **${me.xp} XP**\n• ข้อความที่ส่ง: **${me.messages} ข้อความ**`
                    : 'ยังไม่มีข้อมูล XP ในเซิร์ฟเวอร์นี้ (ลองพิมพ์พูดคุยในห้องแชทเพื่อสะสม XP!)');
            return interaction.editReply({ embeds: [eb] });
        }

        if (interaction.commandName === 'leaderboard') {
            await interaction.deferReply({ flags });
            const rpc = await callHostRpc('get_xp_rank_ipc', { guildId: interaction.guildId, discordUserId: interaction.user.id });
            if (!rpc.ok) return interaction.editReply('❌ ดึงอันดับเซิร์ฟไม่ได้');
            const rows = (rpc.leaderboard || []).map(r => `**#${r.rank}** <@${r.discordUserId}> — Lv.${r.level} (${r.xp} XP)`);
            const eb = new EmbedBuilder()
                .setColor(getGuildEmbedColor(interaction.guildId))
                .setTitle(`🏆 ตารางอันดับ XP เซิร์ฟ ${interaction.guild?.name || ''}`)
                .setDescription(rows.length ? rows.join('\n') : 'ยังไม่มีสมาชิกติดอันดับ XP ในเซิร์ฟเวอร์นี้');
            return interaction.editReply({ embeds: [eb] });
        }

        if (interaction.commandName === 'support') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const question = interaction.options.getString('คำถาม') || '';
            const res = await callHostRpc('ai_support_ipc', {
                guildId: interaction.guildId || '', userId: interaction.user.id, question
            }, 30000).catch(() => null);
            const r = res?.result;
            if (!res?.ok || !r) return interaction.editReply('🐱 ตอนนี้ซัพพอร์ตตอบไม่ได้ ทีมงานจะช่วยดูให้นะ');
            return interaction.editReply({
                embeds: [new EmbedBuilder()
                    .setColor(getGuildEmbedColor(interaction.guildId))
                    .setTitle(r.handoff ? '🐱 ส่งต่อทีมงานแล้ว' : '🐱 ซัพพอร์ตร้าน')
                    .setDescription(String(r.answer || r.messageTh || 'ทีมงานจะช่วยตอบให้นะ').slice(0, 3500))]
            });
        }

        if (interaction.commandName === 'ai') {
            await interaction.deferReply({ flags });
            const sub = interaction.options.getSubcommand();
            // identity เดียวกับเว็บ: Discord user id + guild สำหรับโควตา
            const identity = {
                discordUserId: interaction.user.id,
                guildId: interaction.guildId || '',
                channelId: interaction.channelId || ''
            };

            if (sub === 'quota') {
                const res = await callHostRpc('meovv_ai_quota', identity, 8000).catch(() => null);
                if (!res?.ok) return interaction.editReply({ embeds: [meovvAiErrorEmbed(interaction.guildId, res, 'ดูโควตา meovv AI ไม่ได้')] });
                const q = res.quota;
                const personaLine = res.persona ? `${res.persona.emoji} persona ล่าสุดของคุณ: **${res.persona.label}**` : '';
                const resetLine = q?.resetAt ? `\n• รีเซ็ตโควตา: <t:${Math.floor(Date.parse(q.resetAt) / 1000)}:D>` : '';
                return interaction.editReply({
                    embeds: [new EmbedBuilder()
                        .setColor(getGuildEmbedColor(interaction.guildId))
                        .setTitle('🐱 โควตา meovv AI')
                        .setDescription((q
                            ? `• แพ็ก: **${q.planName}**\n• ใช้ไป: **${Number(q.usedTokens || 0).toLocaleString()}** โทเคน\n• คงเหลือ: **${Number(q.remainingTokens || 0).toLocaleString()} / ${Number(q.monthlyTokenLimit || 0).toLocaleString()}** โทเคน${resetLine}\n• สร้างรูป: **${Number(res.imageTokenCost || 0).toLocaleString()}** โทเคน/รูป\n${personaLine}`
                            : `เซิร์ฟเวอร์นี้ยังไม่ได้ผูกโควตา meovv AI\n${personaLine}`).slice(0, 3900))
                        .setFooter({ text: 'กดปุ่มคุย/สร้างรูปในแผงหลักได้เลย · บัญชีเดียวกับเว็บ' })]
                });
            }

            if (sub === 'image') {
                const prompt = interaction.options.getString('คำอธิบายรูป', true);
                const persona = roomPersona(interaction, interaction.options.getString('persona') || '');
                const res = await callHostRpc('meovv_ai_image', { ...identity, prompt, persona }, 120000).catch(() => null);
                if (!res?.ok) return interaction.editReply({ embeds: [meovvAiErrorEmbed(interaction.guildId, res, 'สร้างรูปไม่สำเร็จ')] });
                const attachment = await meovvAiImageAttachment(res);
                if (!attachment) {
                    return interaction.editReply({ embeds: [meovvAiErrorEmbed(interaction.guildId, { error: 'สร้างรูปสำเร็จแต่ไฟล์ใหญ่เกินส่งเข้า Discord ลองสร้างใหม่', quota: res.quota }, 'ส่งรูปไม่สำเร็จ')] });
                }
                const embed = new EmbedBuilder()
                    .setColor(getGuildEmbedColor(interaction.guildId))
                    .setTitle(`🎨 meovv AI สร้างรูปให้แล้ว`)
                    .setDescription(String(prompt).slice(0, 500))
                    .setImage(attachment.imageRef)
                    .setFooter({ text: `${res.persona?.emoji || '🐱'} ${res.persona?.label || 'meovv AI'} • ${meovvAiQuotaFooter(res.quota)}` });
                return interaction.editReply({
                    embeds: [embed],
                    ...(attachment.file ? { files: [attachment.file] } : {})
                });
            }

            // sub === 'chat'
            const prompt = interaction.options.getString('คำถาม', true);
            const persona = roomPersona(interaction, interaction.options.getString('persona') || '');
            const model = interaction.options.getString('model') || '';
            const res = await callHostRpc('meovv_ai_chat', { ...identity, prompt, persona, model }, 90000).catch(() => null);
            if (!res?.ok) return interaction.editReply({ embeds: [meovvAiErrorEmbed(interaction.guildId, res)] });
            const modelLabel = res.model?.actual || res.model?.label || '';
            return interaction.editReply({
                embeds: [new EmbedBuilder()
                    .setColor(getGuildEmbedColor(interaction.guildId))
                    .setTitle(`${res.persona?.emoji || '🐱'} meovv AI — ${res.persona?.label || 'ผู้ช่วยหลัก'}`)
                    .setDescription(String(res.content || '').slice(0, 3900))
                    .setFooter({ text: `${modelLabel ? `โมเดล ${modelLabel} • ` : ''}${meovvAiQuotaFooter(res.quota)}`.slice(0, 2048) })]
            });
        }

        if (interaction.commandName !== 'check') return;
        if (!Admin.isAdmin(interaction.user.id)) return interaction.reply({ content: '```❌ คำสั่งสำหรับแอดมินเท่านั้น```', flags });
        await interaction.deferReply({ flags });
        const balance = await GetApiBalance();
        return interaction.editReply(balance === null ? '``❌`` เช็กยอดไม่ได้ เช็ก ApiKey หน่อย' : `\`\`💰\`\` เงิน API คงเหลือ \`\`\`${balance}\`\`\` บาท`);
    }


    // เปิดห้องตั๋วทางเดียวทั้งปุ่มและเมนูเลือกหัวข้อ: ล็อกตามเซิร์ฟ+ผู้ใช้
    // กดรัวพร้อมกันก็ได้ห้องเดียว ทางหลังเห็นห้องที่ทางแรกเพิ่งสร้าง
    // เช็กห้องเดิมจากสิทธิ์ประจำห้องด้วย ไม่พึ่งชื่อห้องอย่างเดียว
    async function openTicketChannel(interaction, topic) {
        const guild = interaction.guild;
        const lockKey = `ticket:${guild.id}:${interaction.user.id}`;
        return withPanelLock(lockKey, async () => {
            const settings = loadGuildSettings(guild.id);
            const safeUser = String(interaction.user.username || 'user').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'user';
            const channelName = `ticket-${safeUser}-${interaction.user.id.slice(-4)}`;
            // ดึงรายการห้องล่าสุดก่อนตัดสิน กันห้องที่เพิ่งสร้างแต่แคชยังไม่เห็น
            await guild.channels.fetch().catch(() => null);
            const existingCh = guild.channels.cache.find(c => c.name === channelName
                || (String(c.name || '').startsWith('ticket-')
                    && c.permissionOverwrites?.cache?.has(interaction.user.id)));
            if (existingCh) return { channel: existingCh, existing: true };
            const { overwrites, staffRole } = buildTicketOverwrites(guild, interaction.user.id, client.user.id, settings);
            const ticketCh = await guild.channels.create({
                name: channelName,
                type: ChannelType.GuildText,
                parent: (guild.channels.cache.get(settings.ticketCategoryId)?.type === ChannelType.GuildCategory ? settings.ticketCategoryId : undefined),
                permissionOverwrites: overwrites
            });
            await ticketCh.send({
                content: staffRole ? `<@${interaction.user.id}> <@&${staffRole.id}>` : `<@${interaction.user.id}>`,
                embeds: [new EmbedBuilder()
                    .setColor(settings.welcomeColor || config.Color || '#e12d84')
                    .setAuthor({ name: 'SUPPORT TICKET' })
                    .setTitle(`🎫 ${topic}`)
                    .setDescription(`สวัสดี <@${interaction.user.id}>! แจ้งรายละเอียดเรื่อง **${topic}** ได้เลยครับ\nเมื่อคุยเสร็จแล้วกดปุ่ม **🔒 ปิด Ticket** ด้านล่าง`)
                    .setTimestamp()],
                components: [new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('meovv_ticket_close').setLabel('🔒 ปิด Ticket').setStyle(ButtonStyle.Danger)
                )]
            });
            if (typeof process.send === 'function') {
                process.send({
                    type: 'ticket_opened',
                    guildId: guild.id,
                    channelId: ticketCh.id,
                    openerId: interaction.user.id,
                    openerTag: interaction.user.tag || interaction.user.username,
                    topic
                });
            }
            return { channel: ticketCh, existing: false };
        });
    }

    async function StudioActions(interaction) {
        // ปุ่มวิธีเริ่มต้นในห้องต้อนรับ: บอกทางไปยืนยันตัวตนแบบเห็นเฉพาะคนกด
        if (interaction.isButton() && interaction.customId === 'meovv_welcome_info') {
            const verifyRoom = findSetupRoom(interaction.guild, 'verify');
            const settings = loadGuildSettings(interaction.guildId);
            return interaction.reply({
                content: [
                    `👋 ยินดีต้อนรับสู่ **${interaction.guild?.name || 'เซิร์ฟเวอร์ของเรา'}**`,
                    verifyRoom
                        ? `1. ไปห้อง <#${verifyRoom.id}> แล้วกดปุ่มยืนยันตัวตน รับยศสมาชิก`
                        : '1. ไปห้องยืนยันตัวตนแล้วกดปุ่มยืนยันตัวตน รับยศสมาชิก',
                    '2. ยืนยันแล้วเข้าห้องหน้าร้าน ห้องการ์ด และห้องติดต่อทีมงานได้เลย',
                    settings.welcomeEnabled
                        ? '3. สมาชิกใหม่จะมีข้อความทักอัตโนมัติในห้องต้อนรับ'
                        : '3. ตอนนี้ข้อความทักอัตโนมัติปิดอยู่ แอดมินเปิดได้จากแผงหลักเมื่อพร้อม',
                    'ติดตรงไหนเปิดตั๋วคุยกับทีมงานได้เลย ไม่ต้องพิมพ์คำสั่ง'
                ].join('\n'),
                flags: MessageFlags.Ephemeral
            });
        }
        // ปุ่มส่งแผงร้านยศจากขั้นตั้งเบอร์: วางผ่านตัววางแผงกลางของบอท
        // จะได้ใช้แผงเดิม เก็บกวาดตัวซ้ำ และบอกสถานะยศว่างให้ชัด
        if (interaction.isButton() && interaction.customId === 'meovv_setup_send_panel') {
            const canManage = Admin.isAdmin(interaction.user.id)
                || interaction.guild?.ownerId === interaction.user.id
                || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
                || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
            if (!canManage) {
                return interaction.reply({ content: '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น', flags: MessageFlags.Ephemeral });
            }
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const shopSettings = loadGuildSettings(interaction.guildId);
            const { safeItems, blockedItems } = await partitionRoleShopItems(interaction.guild, shopSettings.roleShopItems);
            const posted = await postOrUpdateRoleShopPanel(
                interaction.channel, interaction.guildId, roleShopPanelSettings(shopSettings, { safeItems, blockedItems })
            );
            await ensureAdminAlertChannel(interaction.guild, { reason: 'shop-panel' }).catch(() => null);
            return interaction.editReply({
                content: [
                    posted ? '✅ วางแผงร้านยศเข้าห้องนี้แล้ว' : '✅ อัปเดตแผงร้านยศเดิมในห้องนี้แล้ว ไม่ได้โพสต์ซ้อน และเก็บกวาดแผงซ้ำของบอทให้แล้ว',
                    safeItems.length || blockedItems.length ? '' : 'ตอนนี้ยังไม่มียศเปิดขาย (0 รายการ) แผงบอกสถานะว่างและปิดปุ่มเติมซองไว้ก่อน เพิ่มรายการยศแล้วกดวางแผงอีกครั้งได้เลย',
                    blockedItems.length ? `รายการรอเจ้าของแก้ก่อนขาย ${blockedItems.length} ใบ ดูเหตุผลใต้ชื่อยศบนแผง รายการเดิมไม่หาย` : ''
                ].filter(Boolean).join('\n'),
                flags: MessageFlags.Ephemeral
            });
        }
        if (interaction.isModalSubmit() && String(interaction.customId || '').startsWith('cp_modal:')) {
            const mode = interaction.customId.split(':')[1];
            if (mode === 'phone') {
                if (!canManageGuildPanel(interaction)) return interaction.reply({ content: 'เฉพาะแอดมินเซิร์ฟเวอร์เท่านั้น', flags: MessageFlags.Ephemeral });
                const phone = interaction.fields.getTextInputValue('phone').replace(/\D/g, '');
                if (!/^0[689]\d{8}$/.test(phone)) return interaction.reply({ content: 'เบอร์ไม่ถูกต้อง กรอกเบอร์มือถือไทย 10 หลัก', flags: MessageFlags.Ephemeral });
                const rpc = await callHostRpc('save_guild_settings_ipc', { guildId: interaction.guildId, patch: { walletPhone: phone } });
                if (rpc?.ok) await logAdminAction(interaction.guild, interaction.user, 'ตั้ง/เปลี่ยนเบอร์รับเงินของร้าน');
                return interaction.reply({ content: rpc?.ok ? '✅ บันทึกเบอร์รับเงินแล้ว ร้านขายจริงได้เลย' : `❌ ${rpc?.error || 'บันทึกไม่สำเร็จ'}`, flags: MessageFlags.Ephemeral });
            }
            const text = interaction.fields.getTextInputValue('text').slice(0, 1000);
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            if (mode === 'support') {
                const res = await callHostRpc('ai_support_ipc', {
                    guildId: interaction.guildId || '', userId: interaction.user.id, question: text
                }, 30000).catch(() => null);
                const r = res?.result;
                if (!res?.ok || !r) return interaction.editReply('🐱 ตอนนี้ซัพพอร์ตตอบไม่ได้ กดเปิดตั๋วคุยกับทีมงานได้เลย');
                return interaction.editReply({
                    embeds: [new EmbedBuilder()
                        .setColor(getGuildEmbedColor(interaction.guildId))
                        .setTitle(r.handoff ? '🐱 ส่งต่อทีมงานแล้ว' : '🐱 ซัพพอร์ตร้าน')
                        .setDescription(String(r.answer || r.messageTh || 'ทีมงานจะช่วยตอบให้นะ').slice(0, 3500))],
                    components: [new ActionRowBuilder().addComponents(
                        ticketOpenButton(interaction.guild, 'คุยกับทีมงาน', ButtonStyle.Secondary),
                        new ButtonBuilder().setCustomId(`cp:home:${interaction.user.id}:`).setLabel('กลับแผงหลัก').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
                    )]
                });
            }
            const rpc = await callHostRpc(mode === 'image' ? 'meovv_ai_image' : 'meovv_ai_chat', {
                discordUserId: interaction.user.id, guildId: interaction.guildId || '', channelId: interaction.channelId || '', prompt: text,
                persona: roomPersona(interaction)
            }, mode === 'image' ? 120000 : 60000);
            if (mode === 'image' && rpc?.ok) {
                const attachment = await meovvAiImageAttachment(rpc);
                if (attachment) {
                    return interaction.editReply({
                        embeds: [new EmbedBuilder().setColor(getGuildEmbedColor(interaction.guildId))
                            .setTitle('🎨 meovv AI สร้างรูปให้แล้ว')
                            .setDescription(text.slice(0, 500))
                            .setImage(attachment.imageRef)
                            .setFooter({ text: meovvAiQuotaFooter(rpc.quota) })],
                        ...(attachment.file ? { files: [attachment.file] } : {})
                    });
                }
            }
            return interaction.editReply(rpc?.ok ? String(rpc.content || rpc.text || rpc.answer || 'ทำเสร็จแล้ว').slice(0, 1900)
                : `ตอนนี้ตอบไม่ได้: ${rpc?.error || 'ลองใหม่'}`);
        }
        if (interaction.isButton() && String(interaction.customId || '').startsWith('delivery:')) {
            await deliveryRoomReady;
            const parsed = deliveryRoomApi?.parseDeliveryButton(interaction.customId);
            if (!parsed) return interaction.reply({ content: 'ปุ่มนี้ใช้ไม่ได้แล้ว เปิดแผงหลักแล้วกดขอความช่วยเหลือได้เลย', flags: MessageFlags.Ephemeral });
            if (parsed.action === 'help') {
                const settings = loadGuildSettings(interaction.guildId);
                const staffRole = resolveStaffRole(interaction.guild, settings);
                await interaction.channel?.send({
                    content: `${staffRole ? `<@&${staffRole.id}> ` : ''}<@${interaction.user.id}> ขอความช่วยเหลือเรื่องออเดอร์ **${parsed.orderRef}** ในห้องส่งของนี้ครับ`
                }).catch(() => null);
                return interaction.reply({ content: 'แจ้งทีมงานให้แล้ว รอในห้องนี้ได้เลยครับ', flags: MessageFlags.Ephemeral });
            }
            // ปิดห้อง: เฉพาะเจ้าของห้องหรือทีมงาน และต้องยืนยันก่อนลบจริง
            const isStaff = canManageGuildPanel(interaction);
            const isRoomCustomer = Boolean(interaction.channel?.permissionOverwrites?.cache?.get(interaction.user.id));
            if (!isStaff && !isRoomCustomer) {
                return interaction.reply({ content: 'ปิดห้องส่งของได้เฉพาะเจ้าของออเดอร์หรือทีมงาน', flags: MessageFlags.Ephemeral });
            }
            const topic = String(interaction.channel?.topic || '');
            if (!topic.includes(`meovv:delivery:${parsed.orderRef}`)) {
                return interaction.reply({ content: 'ห้องนี้ไม่ใช่ห้องส่งของของออเดอร์นั้น ปิดให้ไม่ได้', flags: MessageFlags.Ephemeral });
            }
            if (!parsed.confirmed) {
                return interaction.reply({
                    content: 'ปิดห้องแล้วประวัติการส่งของในห้องนี้จะหายไป ดูของที่ซื้อบนเว็บได้ตลอด ยืนยันปิดห้องไหม',
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId(`delivery:close:${parsed.orderRef}:confirm`).setLabel('ยืนยันปิดห้อง').setStyle(ButtonStyle.Danger)
                    )],
                    flags: MessageFlags.Ephemeral
                });
            }
            await interaction.reply({ content: 'กำลังปิดห้องส่งของครับ', flags: MessageFlags.Ephemeral }).catch(() => null);
            await interaction.channel?.delete('meovv ปิดห้องส่งของตามคำขอลูกค้า').catch(() => null);
            return;
        }
        if (String(interaction.customId || '').startsWith('gc:')) {
            if (await handleCleanupInteraction(interaction)) return;
        }
        if ((interaction.isRoleSelectMenu() || interaction.isChannelSelectMenu())
            && String(interaction.customId || '').startsWith('cp_pick:')) {
            if (!canManageGuildPanel(interaction)) {
                return interaction.reply({ content: 'เมนูนี้สำหรับแอดมินเซิร์ฟเวอร์เท่านั้น', flags: MessageFlags.Ephemeral });
            }
            const kind = String(interaction.customId).split(':')[1];
            const picked = interaction.values?.[0] || '';
            if (!/^\d{15,22}$/.test(picked)) {
                return interaction.reply({ content: 'เลือกไม่ถูกต้อง ลองเลือกอีกครั้ง', flags: MessageFlags.Ephemeral });
            }
            // ยศสมาชิก/ทีมงานต้องไม่ใช่ยศสิทธิ์ผู้ดูแล ตรวจตอนกดจริง
            if (kind !== 'welcome_channel') {
                const role = interaction.guild?.roles.cache.get(picked)
                    || await interaction.guild?.roles.fetch(picked).catch(() => null);
                if (!role) return interaction.reply({ content: 'ไม่พบยศนี้ในเซิร์ฟเวอร์แล้ว', flags: MessageFlags.Ephemeral });
                if (kind === 'staff_role' && (role.id === interaction.guildId || role.managed)) {
                    return interaction.reply({ content: 'ยศทีมงานต้องเป็นยศธรรมดาของเซิร์ฟเวอร์ ไม่ใช่ @everyone หรือยศที่ระบบจัดการ', flags: MessageFlags.Ephemeral });
                }
                if (kind !== 'staff_role') {
                    const guard = await checkGrantableRole(role, interaction.guildId);
                    if (!guard.ok) {
                        return interaction.reply({ content: `ยศ **${role.name}** มีสิทธิ์ระดับผู้ดูแล ใช้เป็นยศสมาชิกที่แจกอัตโนมัติไม่ได้ เลือกยศธรรมดาแทน`, flags: MessageFlags.Ephemeral });
                    }
                }
            }
            const patch = kind === 'verify_role' || kind === 'welcome_role' ? { autoRoleId: picked }
                : kind === 'staff_role' ? { staffRoleId: picked }
                : { welcomeChannelId: picked, welcomeEnabled: true };
            const saved = await callHostRpc('save_guild_settings_ipc', { guildId: interaction.guildId, patch });
            if (!saved?.ok) {
                return interaction.reply({ content: `บันทึกไม่สำเร็จ: ${saved?.error || 'ลองใหม่'}`, flags: MessageFlags.Ephemeral });
            }
            await logAdminAction(interaction.guild, interaction.user,
                kind === 'welcome_channel' ? `ตั้งห้องต้อนรับเป็น <#${picked}>`
                    : kind === 'staff_role' ? `ตั้งยศทีมงานเป็น <@&${picked}>`
                    : `ตั้งยศสมาชิก (ยืนยันตัวตน) เป็น <@&${picked}>`);
            return interaction.update({
                content: kind === 'welcome_channel' ? `✅ ตั้งห้องต้อนรับเป็น <#${picked}> และเปิดข้อความต้อนรับแล้ว`
                    : kind === 'staff_role' ? `✅ ตั้งยศทีมงานเป็น <@&${picked}> แล้ว ห้องตั๋วใหม่ทีมงานยศนี้เห็น`
                    : `✅ ตั้งยศสมาชิกเป็น <@&${picked}> แล้ว แผงยืนยันตัวตนจะแจกยศนี้`,
                components: []
            });
        }
        if ((interaction.isButton() || interaction.isStringSelectMenu())
            && (String(interaction.customId || '').startsWith('cp:')
                || String(interaction.customId || '').startsWith('cp_template')
                || String(interaction.customId || '').startsWith('cp_interest:'))) {
            await handleControlPanel(interaction);
            return;
        }
        if (interaction.isChannelSelectMenu() && interaction.customId === 'meovv_ar_log_channel') {
            if (!canManageGuildPanel(interaction)) {
                return interaction.reply({ content: '```❌ เฉพาะแอดมินหรือผู้มีสิทธิ์ Manage Server เท่านั้น```', flags: MessageFlags.Ephemeral });
            }
            const channelId = String(interaction.values?.[0] || '');
            try {
                const automod = await saveAutomodFromPanel(interaction, (next) => {
                    next.logChannelId = channelId;
                });
                return interaction.update(antiRaidPanelPayload(interaction.guildId, automod));
            } catch (err) {
                return interaction.reply({ content: `❌ ${err.message}`, flags: MessageFlags.Ephemeral });
            }
        }

        if (interaction.isStringSelectMenu() && interaction.customId === 'meovv_ticket_select') {
            const topic = String(interaction.values?.[0] || 'ติดต่อสอบถาม').slice(0, 60);
            if (!interaction.guild) return;
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            try {
                const { channel, existing } = await openTicketChannel(interaction, topic);
                return interaction.editReply(existing
                    ? `คุณมีห้อง Ticket เปิดอยู่แล้ว: <#${channel.id}> ไม่ได้สร้างห้องซ้ำ`
                    : `✅ เปิด Ticket หัวข้อ **${topic}** แล้ว: <#${channel.id}>`);
            } catch (err) {
                return interaction.editReply(`❌ สร้างห้อง Ticket ไม่สำเร็จ: ${err.message} ลองกดอีกครั้ง ถ้ายังไม่ได้แจ้งแอดมินเซิร์ฟเวอร์นะ`);
            }
        }

        if (!interaction.isButton()) return;
        const id = String(interaction.customId || '');

        if (id === 'meovv_panel_main') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const mainPayload = controlPanelApi.panelReplyPayload(await controlPanelPayload(interaction));
            // แก้ข้อความที่ตอบรับไว้แล้วตั้งธงเฉพาะตัวซ้ำไม่ได้ ตัดออกก่อนส่ง
            return interaction.editReply({ ...mainPayload, flags: (Number(mainPayload.flags) || 0) & ~MessageFlags.Ephemeral });
        }

        if (id === 'meovv_panel_back') {
            return updateControlPanel(interaction);
        }

        if (id.startsWith('meovv_ar:')) {
            if (!canManageGuildPanel(interaction)) {
                return interaction.reply({ content: '```❌ เฉพาะแอดมินหรือผู้มีสิทธิ์ Manage Server เท่านั้น```', flags: MessageFlags.Ephemeral });
            }
            const action = id.slice('meovv_ar:'.length);
            if (action === 'open') {
                const settings = loadGuildSettings(interaction.guildId);
                const payload = antiRaidPanelPayload(interaction.guildId, settings.automod);
                // เปิดจากแผงหลัก/หน้า /meovv ให้สลับข้อความเดิม ไม่เปิดข้อความใหม่ซ้อน
                return interaction.message
                    ? interaction.update(payload)
                    : interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
            }
            if (action === 'refresh') {
                const settings = loadGuildSettings(interaction.guildId);
                return interaction.update(antiRaidPanelPayload(interaction.guildId, settings.automod));
            }
            if (action === 'toggle_action_confirm') {
                try {
                    const automod = await saveAutomodFromPanel(interaction, next => { next.antiRaidAction = 'kick'; });
                    await logAdminAction(interaction.guild, interaction.user, 'เปิดระดับเข้ม: เตะบัญชีใหม่ออกอัตโนมัติ');
                    return interaction.update(antiRaidPanelPayload(interaction.guildId, automod));
                } catch (err) {
                    return interaction.reply({ content: `บันทึกไม่สำเร็จ: ${err.message}`, flags: MessageFlags.Ephemeral });
                }
            }
            if (action === 'toggle_action'
                && loadGuildSettings(interaction.guildId).automod?.antiRaidAction !== 'kick') {
                return interaction.reply({
                    content: 'ระดับเข้มจะเตะบัญชีที่อายุน้อยกว่าเกณฑ์ออกจากเซิร์ฟเวอร์อัตโนมัติ ยืนยันเปิดไหม (ปิดกลับได้จากปุ่มเดิม)',
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('meovv_ar:toggle_action_confirm').setLabel('ยืนยันเปิดระดับเข้ม').setStyle(ButtonStyle.Danger)
                    )],
                    flags: MessageFlags.Ephemeral
                });
            }
            const ageSteps = [0, 3, 7, 14, 30];
            const mutate = {
                toggle_enabled: (next) => { next.enabled = !next.enabled; },
                toggle_invite: (next) => { next.antiInvite = !next.antiInvite; },
                toggle_spam: (next) => { next.antiSpam = !next.antiSpam; },
                toggle_new_account: (next) => { next.antiRaid = !next.antiRaid; },
                cycle_age: (next) => {
                    const cur = Math.max(0, Math.floor(Number(next.minAccountAgeDays) || 0));
                    next.minAccountAgeDays = ageSteps.find(step => step > cur) ?? ageSteps[0];
                    if (next.minAccountAgeDays > 0) next.antiRaid = true;
                },
                toggle_action: (next) => {
                    next.antiRaidAction = next.antiRaidAction === 'kick' ? 'log' : 'kick';
                },
                clear_log: (next) => { next.logChannelId = ''; }
            }[action];
            if (!mutate) return;
            try {
                const automod = await saveAutomodFromPanel(interaction, mutate);
                await logAdminAction(interaction.guild, interaction.user, `แก้ค่ากัน raid (${action})`);
                return interaction.update(antiRaidPanelPayload(interaction.guildId, automod));
            } catch (err) {
                return interaction.reply({ content: `บันทึกไม่สำเร็จ: ${err.message}`, flags: MessageFlags.Ephemeral });
            }
        }

        if (id === 'meovv_faq_menu') {
            // ตอบรับก่อนประกอบเมนู กดแล้วเห็นสถานะเปลี่ยนทันที
            await ackFaqInteraction(interaction);
            return interaction.editReply({ content: null, ...faqMenuPayload(interaction.guild) });
        }

        if (id.startsWith('meovv_faq:')) {
            // ตอบรับทันที ไม่รอโหลดไฟล์คำตอบ คำตอบสำรองในตัวใช้ได้เลย
            await ackFaqInteraction(interaction);
            const key = id.split(':')[1];
            const answerPayload = faqAnswerPayload(interaction.guildId, key);
            if (!answerPayload) {
                return interaction.editReply({ content: 'ไม่พบหัวข้อคำถามนี้ กดกลับคำถามที่พบบ่อยแล้วเลือกใหม่ได้เลย', embeds: [], components: [] });
            }
            return interaction.editReply({ content: null, ...answerPayload });
        }

        if (id.startsWith('meovv_order_approve:') || id.startsWith('meovv_order_reject:')
            || id.startsWith('meovv_order_reject_confirm:')) {
            const isStaff = Admin.isAdmin(interaction.user.id)
                || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
                || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
            if (!isStaff) {
                return interaction.reply({ content: 'เฉพาะแอดมินเซิร์ฟเวอร์เท่านั้นที่อนุมัติหรือปฏิเสธสลิปได้', flags: MessageFlags.Ephemeral });
            }
            const isApprove = id.startsWith('meovv_order_approve:');
            const ref = id.split(':')[1] || '';
            if (id.startsWith('meovv_order_reject:')) {
                return interaction.reply({
                    content: `ปฏิเสธสลิปออเดอร์ \`${ref}\` จะยกเลิกออเดอร์นี้ ยืนยันไหม`,
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId(`meovv_order_reject_confirm:${ref}`).setLabel('ยืนยันปฏิเสธสลิป').setStyle(ButtonStyle.Danger)
                    )],
                    flags: MessageFlags.Ephemeral
                });
            }
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const rpc = await callHostRpc('order_slip_action_ipc', {
                ref,
                action: isApprove ? 'approve' : 'reject',
                actorTag: interaction.user.tag || interaction.user.username
            });
            if (!rpc.ok) {
                return interaction.editReply(`❌ ${rpc.error || 'อัปเดตออเดอร์ไม่สำเร็จ'}`);
            }
            const actorLabel = interaction.user.tag || interaction.user.username;
            const prevEmbed = interaction.message?.embeds?.[0];
            if (prevEmbed) {
                const statusLabel = isApprove ? 'อนุมัติและส่งแล้ว' : 'ปฏิเสธสลิปแล้ว';
                const fields = (prevEmbed.fields || []).map(f =>
                    f.name === 'สถานะ' ? { ...f, value: statusLabel } : f);
                const updatedEmbed = EmbedBuilder.from(prevEmbed)
                    .setColor(isApprove ? 0x22c55e : 0xef4444)
                    .setFields(fields)
                    .setFooter({ text: `${statusLabel} โดย ${actorLabel}` });
                await interaction.message.edit({ embeds: [updatedEmbed], components: [] }).catch(() => null);
            }
            await logAdminAction(interaction.guild, interaction.user,
                `${isApprove ? 'อนุมัติ' : 'ปฏิเสธ'}สลิปออเดอร์ ${ref}`);
            return interaction.editReply(
                isApprove
                    ? `✅ อนุมัติสลิปแล้ว ส่งออเดอร์ \`${ref}\` ให้แล้ว!`
                    : `❌ ปฏิเสธสลิปและยกเลิกออเดอร์ \`${ref}\` แล้ว`
            );
        }

        if (id === 'meovv_verify' || id.startsWith('meovv_verify:')) {
            return verifyMember(interaction, id.includes(':') ? id.split(':')[1] : '');
        }

        if (id.startsWith('meovv_selfrole:')) {
            const roleId = id.split(':')[1];
            const role = interaction.guild?.roles.cache.get(roleId) || await interaction.guild?.roles.fetch(roleId).catch(() => null);
            if (!role) return interaction.reply({ content: '❌ ไม่พบยศนี้ในเซิร์ฟเวอร์แล้ว', flags: MessageFlags.Ephemeral });
            const hasRole = interaction.member.roles.cache.has(role.id);
            // ตรวจตอนกดจริงเสมอ: ยศสิทธิ์ผู้ดูแลห้ามรับเองเด็ดขาด
            // (ถอดออกยังทำได้ เพื่อให้คนที่เคยได้ไปถอดคืนได้)
            if (!hasRole) {
                const guard = await checkGrantableRole(role, interaction.guild.id);
                if (!guard.ok) {
                    console.warn(`⛔ บล็อก Self-Role: ${guard.reason}`);
                    return interaction.reply({
                        content: `⛔ ยศ **${role.name}** มีสิทธิ์ระดับผู้ดูแล เลยรับเองผ่านปุ่มนี้ไม่ได้`,
                        flags: MessageFlags.Ephemeral
                    });
                }
            }
            try {
                if (hasRole) {
                    await interaction.member.roles.remove(role, 'meovv Self-Role Toggle');
                    return interaction.reply({ content: `♻️ ถอดยศ **${role.name}** ออกแล้ว`, flags: MessageFlags.Ephemeral });
                } else {
                    await interaction.member.roles.add(role, 'meovv Self-Role Toggle');
                    return interaction.reply({ content: `✅ รับยศ **${role.name}** แล้ว!`, flags: MessageFlags.Ephemeral });
                }
            } catch (err) {
                return interaction.reply({ content: `❌ บอทจัดการยศ **${role.name}** ไม่ได้ (ย้ายยศบอทให้สูงกว่ายศนี้หน่อย)`, flags: MessageFlags.Ephemeral });
            }
        }

        if (id.startsWith('meovv_ticket_open')) {
            const topic = (id.split(':')[1] || 'ติดต่อสอบถาม').slice(0, 60);
            if (!interaction.guild) return;
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            try {
                const { channel, existing } = await openTicketChannel(interaction, topic);
                return interaction.editReply(existing
                    ? `คุณมีห้อง Ticket เปิดอยู่แล้ว: <#${channel.id}> ไม่ได้สร้างห้องซ้ำ`
                    : `✅ เปิด Ticket แล้ว: <#${channel.id}>`);
            } catch (err) {
                return interaction.editReply(`❌ สร้างห้อง Ticket ไม่สำเร็จ: ${err.message} ลองกดอีกครั้ง ถ้ายังไม่ได้แจ้งแอดมินเซิร์ฟเวอร์นะ`);
            }
        }

        if (id === 'meovv_ticket_close' || id === 'meovv_ticket_close_confirm') {
            const settings = loadGuildSettings(interaction.guildId);
            const staffRole = resolveStaffRole(interaction.guild, settings);
            const isStaff = canManageGuildPanel(interaction)
                || (staffRole && interaction.member?.roles?.cache?.has(staffRole.id));
            const isOpener = Boolean(interaction.channel?.permissionOverwrites?.cache?.get(interaction.user.id));
            if (!isStaff && !isOpener) {
                return interaction.reply({ content: 'ปิดตั๋วได้เฉพาะผู้เปิดตั๋วหรือทีมงานเท่านั้น', flags: MessageFlags.Ephemeral });
            }
            if (id === 'meovv_ticket_close') {
                return interaction.reply({
                    content: 'ปิดตั๋วแล้วห้องนี้จะลบ ประวัติแชทส่งเป็นไฟล์ให้ผู้เปิดทาง DM ยืนยันปิดไหม',
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('meovv_ticket_close_confirm').setLabel('ยืนยันปิดตั๋ว').setStyle(ButtonStyle.Danger)
                    )],
                    flags: MessageFlags.Ephemeral
                });
            }
            await interaction.reply({ content: '🔒 กำลังบันทึกประวัติแชท (.txt) และลบห้อง Ticket...' });
            const res = await captureAndDeleteTicketChannel(interaction.channel, interaction.user.tag || interaction.user.username, '', interaction.guildId);
            if (!res.deleted) {
                await interaction.followUp({ content: `⚠️ บันทึกประวัติแชทแล้ว แต่ลบห้องไม่สำเร็จ: ${res.deleteError || 'ให้สิทธิ์ Manage Channels กับบอทหน่อย'}`, flags: MessageFlags.Ephemeral }).catch(() => null);
            }
            return;
        }

        if (id === 'meovv_autobuild' || id === 'meovv_autobuild_confirm') {
            if (!Admin.isAdmin(interaction.user.id) && !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
                return interaction.reply({ content: 'เฉพาะแอดมินเท่านั้น', flags: MessageFlags.Ephemeral });
            }
            const bp = loadStudioBlueprint();
            if (!bp) {
                return interaction.reply({ content: 'ยังไม่มี Blueprint ที่ซิงค์ไว้ กด "ส่ง Blueprint ขึ้นบอทจริง" ในหน้า Server OS ก่อนครับ', flags: MessageFlags.Ephemeral });
            }
            if (id === 'meovv_autobuild') {
                return interaction.reply({
                    content: `จะสร้าง ${bp.cats.length} หมวดหมู่และ ${bp.roles.length} ยศตาม Studio Blueprint ของเดิมไม่ถูกลบ ยืนยันไหม`,
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('meovv_autobuild_confirm').setLabel('ยืนยันสร้างเซิร์ฟเวอร์').setStyle(ButtonStyle.Danger)
                    )],
                    flags: MessageFlags.Ephemeral
                });
            }
            await interaction.reply({ content: `⚡ กำลังสร้าง ${bp.cats.length} หมวดหมู่ & ${bp.roles.length} ยศตาม Studio Blueprint...`, flags: MessageFlags.Ephemeral });
            const built = await autoBuildFromBlueprint(interaction.guild, bp);
            await logAdminAction(interaction.guild, interaction.user, 'สร้างเซิร์ฟเวอร์จาก Studio Blueprint');
            return interaction.followUp({
                content: (built.panelErrors?.length
                    ? `⚠️ สร้างหมวดหมู่ ห้อง และยศแล้ว แต่แผงยังวางไม่ได้\n${built.panelErrors.join('\n')}`
                    : '✅ สร้างหมวดหมู่ ห้อง และยศทั้งหมดแล้ว!')
                    + (built.shopEmojiSummary ? `\n${built.shopEmojiSummary}` : ''),
                flags: MessageFlags.Ephemeral
            });
        }
    }

    // interaction เดียวกันถูกส่งซ้ำ (เชื่อมต่อซ้ำ/บอทรับสองทาง) ทำครั้งเดียวพอ
    const seenInteractionIds = new Map();
    const emojiFetchKicked = new Set();
    client.on('interactionCreate', async interaction => {
        // เสียสิทธิ์ตอบปุ่มให้ตัวอื่นแล้ว ไม่ตอบซ้ำเด็ดขาด
        // ตัวที่ถือสิทธิ์จะเป็นคนตอบปุ่มนี้เอง เช็กสดก่อนตอบทุกครั้ง
        // แบบหน่วงสองวินาที ไม่รอรอบเช็กพื้นหลังอย่างเดียว
        if (!botLeaseStillMine()) return;
        try {
            if (interaction.id) {
                const now = Date.now();
                for (const [id, at] of seenInteractionIds) {
                    if (now - at > 10 * 60 * 1000) seenInteractionIds.delete(id);
                }
                if (seenInteractionIds.has(interaction.id)) return;
                seenInteractionIds.set(interaction.id, now);
            }
            // ปุ่มชนิดเดียวกันใบที่สองเป็นต้นไปมีเลขท้ายกันซ้ำติดมา
            // ถอดออกก่อนตัวรับทุกตัวอ่านค่า ปุ่มทุกใบทำงานเหมือนใบแรก
            // เดิมตัวรับที่เทียบรหัสตรงเป๊ะหรืออ่านค่าหลังเครื่องหมายคั่น
            // จะอ่านเลขท้ายเป็นค่าจริงแล้วปุ่มใบซ้ำพังเงียบ ๆ
            const customId = stripDuplicateButtonSuffix(String(interaction.customId || ''));
            if (customId !== String(interaction.customId || '')) {
                try { interaction.customId = customId; } catch {}
            }
            // ทุกทางตอบกลับแยกเลขท้ายปุ่มซ้ำก่อนส่งจริง ไม่ว่าแผงนั้น
            // ประกอบจากตัวจัดการตัวไหน ปุ่มชนิดเดียวกันหลายใบในข้อความ
            // เดียวจะไม่ทำให้ Discord ปฏิเสธทั้งข้อความอีก
            wrapInteractionReplies(interaction, async payload => {
                await panelDedupeReady;
                return panelDedupeApi?.uniqueComponentCustomIds
                    ? panelDedupeApi.uniqueComponentCustomIds(payload)
                    : payload;
            });
            // ปุ่มอิโมจิร้านค้าในคำตอบทุกทางใช้ตัวเคลื่อนไหวประจำ
            // เซิร์ฟเวอร์ที่อัปโหลดแล้ว ไม่ค้างอิโมจิธรรมดานิ่ง ๆ
            wrapInteractionReplies(interaction, async payload => {
                await animatedEmojiReady;
                // แคชอิโมจิว่างดึงเบื้องหลังครั้งเดียว ไม่รอในทางตอบปุ่ม
                // เดิมรอ fetch ไม่มีเพดานเวลา ปุ่มตอบช้าเกินสามวินาที
                // เป็นครั้งคราวทั้งที่งานหลักเสร็จแล้ว ใช้แคชที่มีก่อน
                if (interaction.guild?.emojis?.fetch
                    && !(interaction.guild.emojis.cache?.size > 0)
                    && !emojiFetchKicked.has(interaction.guild.id)) {
                    emojiFetchKicked.add(interaction.guild.id);
                    interaction.guild.emojis.fetch()
                        .catch(() => null)
                        .finally(() => emojiFetchKicked.delete(interaction.guild.id));
                }
                if (animatedEmojiApi?.applyGuildShopEmojiToPayload
                    && interaction.guild?.emojis && payload && typeof payload === 'object') {
                    animatedEmojiApi.applyGuildShopEmojiToPayload(payload, interaction.guild.emojis);
                }
                return payload;
            });
            // กดผ่านแผงหลักรหัสเป็น cp:act:...:cat.top ไม่ใช่ cc_ ตัวแปลง
            // แท็กเลยไม่เคยทำงานทางที่คนกดจริง ขยายให้ครอบทุกทางที่โชว์
            // ชื่อสมาชิกในการ์ดและร้าน ส่วนข้อความตั้งใจเรียกคนยังแท็กได้
            const isCardInteraction = String(interaction.commandName || '').startsWith('cat_')
                || customId.startsWith('cc_')
                || /:cat\./.test(customId)
                || customId.startsWith('dsv2:');
            if (isCardInteraction) {
                // ข้อความห้องการ์ดห้ามโชว์แท็กดิบ <@ตัวเลข> แปลงเป็นชื่อจริงก่อนส่ง
                ensureChannelMentionSafe(interaction.channel);
                wrapInteractionReplies(interaction, payload => fixMentionPayloadForGuild(
                    interaction.guild, payload,
                    interaction.user?.id ? { [interaction.user.id]: interaction.member?.displayName || interaction.user.globalName || interaction.user.username } : {}
                ));
            }
            if (customId === 'xm_stock_pick') {
                // รายละเอียดสินค้าจาก /stock ต้องบอกว่าเป็นสต็อกร้านหลักเช่นกัน
                wrapInteractionReplies(interaction, async payload => {
                    await storeV2Ready;
                    return storeV2Api?.fixStockPanelPayload && payload && typeof payload === 'object'
                        ? storeV2Api.fixStockPanelPayload(payload, { guildName: interaction.guild?.name || '' })
                        : payload;
                });
            }
            // เปิดหน้าต่างกรอกข้อมูลนับว่าตอบแล้ว จะได้ไม่ตอบซ้ำทับ
            let modalShown = false;
            if (typeof interaction.showModal === 'function') {
                const originalShowModal = interaction.showModal.bind(interaction);
                interaction.showModal = async modal => {
                    modalShown = true;
                    return originalShowModal(modal);
                };
            }
            // ตัวเฝ้าตอบปุ่ม: ตัวจัดการช้าเกิน 2 วินาทีตอบรับให้ก่อน
            // คนกดไม่เห็นโต้ตอบล้มเหลว คำตอบจริงตามมาถูกส่งต่อให้เอง
            const disarmWatchdog = armInteractionWatchdog(interaction, { modalShown: () => modalShown });
            const handlers = [Commands, StudioActions, Admin.Handle, Wallet.Handle, RoleShop.Handle, Stock.Handle, Shop.Handle, CatCards.Handle, DiscordStoreV2.Handle, TestMode.Handle, CatActivity.Handle]
                // ปุ่มส่งแผงร้านยศจัดการใน StudioActions แล้ว ไม่ให้ชั้นร้านยศเดิมวางซ้ำ/ทับข้อความสถานะว่าง
                .filter(handle => !(customId === 'meovv_setup_send_panel' && handle === RoleShop.Handle));
            for (const handle of handlers) {
                try {
                    await handle(interaction);
                } catch (handlerError) {
                    // ตัวจัดการตัวเดียวพังต้องไม่ทำให้ปุ่มระบบอื่นตายตาม
                    // โดยเฉพาะปุ่มการ์ดที่อยู่ท้ายสาย บันทึกไว้แล้วไปต่อ
                    // ถ้าตอบไปแล้วหรือเปิดหน้าต่างกรอกแล้วหยุดตามเดิม
                    console.error('Interaction handler', handlerError);
                    if (interaction.replied || interaction.deferred || modalShown) break;
                    continue;
                }
                // ตัวที่รับงานตอบไปแล้วหยุดเลย ไม่ให้ตัวถัดไปทำซ้ำอีกชั้น
                if (interaction.replied || interaction.deferred || modalShown) break;
            }
            // ไม่มีตัวไหนรับปุ่ม/เมนูนี้เลย ต้องตอบชัด ๆ ไม่ปล่อยให้กดแล้วเงียบ
            // (แผงเก่าจากรุ่นก่อน หรือปุ่มที่ระบบถอดออกไปแล้ว)
            if (!interaction.replied && !interaction.deferred && !modalShown
                && (interaction.isButton?.() || interaction.isStringSelectMenu?.()
                    || interaction.isChannelSelectMenu?.() || interaction.isRoleSelectMenu?.()
                    || interaction.isUserSelectMenu?.() || interaction.isModalSubmit?.()
                    || interaction.isChatInputCommand?.())) {
                await interaction.reply({
                    content: 'ปุ่มนี้ใช้ไม่ได้แล้ว อาจเป็นแผงเก่า ลองกดปุ่มรีเฟรชหรือเปิดแผงหลักใหม่ ถ้ายังไม่ได้แจ้งแอดมินเซิร์ฟเวอร์นะ',
                    flags: MessageFlags.Ephemeral
                }).catch(() => null);
            }
            disarmWatchdog();
        } catch (error) {
            console.error('Interaction', error);
            const payload = { content: 'ทำรายการนี้ไม่สำเร็จ ลองกดอีกครั้ง ถ้ายังไม่ได้แจ้งแอดมินเซิร์ฟเวอร์พร้อมบอกว่ากดปุ่มไหนนะ', flags: MessageFlags.Ephemeral };
            if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => null);
            else await interaction.reply(payload).catch(() => null);
        }
    });

    process.on('message', async msg => {
        if (!msg) return;
        if (msg.type === 'host_rpc_result' && msg.requestId) {
            const waiter = pendingHostRpc.get(msg.requestId);
            if (waiter) {
                clearTimeout(waiter.timer);
                pendingHostRpc.delete(msg.requestId);
                waiter.resolve(msg);
            }
            return;
        }
        const replyRpc = (ok, data = {}, error = '') => {
            if (msg.requestId && typeof process.send === 'function') {
                process.send({ type: 'rpc_result', requestId: msg.requestId, ok, ...data, error });
            }
        };

        if (!client.isReady()) {
            if (msg.requestId) replyRpc(false, {}, 'บอทยังเชื่อมต่อ Discord ไม่เสร็จ');
            return;
        }

        if (msg.type === 'delivery_room_action') {
            try {
                await deliveryRoomReady;
                if (!deliveryRoomApi) return replyRpc(false, {}, 'ระบบห้องส่งของยังโหลดไม่เสร็จ');
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'บอทเข้าเซิร์ฟเวอร์นี้ไม่ได้ เปิดห้องส่งของไม่สำเร็จ');
                const order = msg.order || {};
                const webUrl = publicWebBase();
                const room = await deliveryRoomApi.ensureDeliveryRoom({
                    guild, order, botUserId: client.user.id,
                    staffRoleId: msg.staffRoleId || '', categoryId: msg.categoryId || '',
                    ordersUrl: webUrl ? `${webUrl}${require('../lib/orderRef.cjs').orderPayPath(order.ref)}` : ''
                });
                if (msg.action === 'key_send') {
                    const message = deliveryRoomApi.buildKeyMessage(order);
                    if (!message) return replyRpc(false, { defer: true }, 'ของยังไม่พร้อมส่ง รอรอบหน้า');
                    await room.channel.send(message);
                    return replyRpc(true, { channelId: room.channelId, created: room.created, sent: true });
                }
                return replyRpc(true, { channelId: room.channelId, created: room.created, roomName: room.roomName });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'inspect_guild') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const [chCol, roleCol] = await Promise.all([
                    guild.channels.fetch().catch(() => guild.channels.cache),
                    guild.roles.fetch().catch(() => guild.roles.cache)
                ]);
                const categories = [];
                const textChannels = [];
                const voiceChannels = [];
                for (const ch of chCol.values()) {
                    if (!ch) continue;
                    if (ch.type === ChannelType.GuildCategory) {
                        categories.push({ id: ch.id, name: ch.name, position: ch.rawPosition });
                    } else if (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement) {
                        textChannels.push({ id: ch.id, name: ch.name, parentId: ch.parentId || '', position: ch.rawPosition });
                    } else if (ch.type === ChannelType.GuildVoice) {
                        voiceChannels.push({ id: ch.id, name: ch.name, parentId: ch.parentId || '', position: ch.rawPosition });
                    }
                }
                await Promise.all([roleGuardReady, discordSyncReady]);
                const roles = [...roleCol.values()]
                    .filter(r => r && r.id !== guild.id && !r.managed)
                    .sort((a, b) => b.position - a.position)
                    .map(r => {
                        const dangerousPermissions = roleGuardApi
                            ? roleGuardApi.dangerousPermissionNames(r)
                            : ((r.permissions.bitfield & FALLBACK_DANGEROUS_MASK) !== 0n ? ['Administrator'] : []);
                        return {
                            id: r.id,
                            name: r.name,
                            position: r.position,
                            color: r.hexColor,
                            permissions: r.permissions.bitfield.toString(),
                            dangerous: dangerousPermissions.length > 0,
                            dangerousPermissions
                        };
                    });
                categories.sort((a, b) => a.position - b.position);
                textChannels.sort((a, b) => a.position - b.position);
                voiceChannels.sort((a, b) => a.position - b.position);
                // ชื่อซ้ำแยกด้วยป้ายหมวด/ตำแหน่ง/รหัสสั้น ชื่อจริงไม่เปลี่ยน
                const labeled = discordSyncApi?.labelDuplicateChannels
                    ? discordSyncApi.labelDuplicateChannels([...categories, ...textChannels, ...voiceChannels])
                    : [...categories, ...textChannels, ...voiceChannels];
                const labeledRoles = discordSyncApi?.labelDuplicateRoles
                    ? discordSyncApi.labelDuplicateRoles(roles) : roles;
                return replyRpc(true, {
                    guildName: guild.name,
                    fetchedAt: new Date().toISOString(),
                    categories: labeled.slice(0, categories.length),
                    textChannels: labeled.slice(categories.length, categories.length + textChannels.length),
                    voiceChannels: labeled.slice(categories.length + textChannels.length),
                    roles: labeledRoles
                });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'inspect_guild_health') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch({ guild: msg.guildId, withCounts: true }).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const [chCol, roleCol] = await Promise.all([
                    guild.channels.fetch().catch(() => guild.channels.cache),
                    guild.roles.fetch().catch(() => guild.roles.cache)
                ]);
                await Promise.all([discordSyncReady, panelDedupeReady, onboardingReady, autoSetupReady]);
                const rawChannels = [...chCol.values()]
                    .filter(Boolean)
                    .map(ch => ({
                        id: ch.id,
                        name: ch.name,
                        type: ch.type,
                        parent_id: ch.parentId || null,
                        parentId: ch.parentId || '',
                        position: ch.rawPosition ?? 0,
                        topic: ch.topic || ''
                    }));
                const channels = discordSyncApi?.labelDuplicateChannels
                    ? discordSyncApi.labelDuplicateChannels(rawChannels) : rawChannels;
                // นับคนถือยศให้ตรง แคชสมาชิกไม่ครบให้ดึงจริงก่อน เดิมคืน
                // ค่าว่างทันที ผลตรวจสุขภาพเลยไม่บอกจำนวนคนถือยศซ้ำ
                if (guild.members.cache.size < (guild.memberCount || 0)) {
                    await Promise.race([
                        guild.members.fetch().catch(() => null),
                        new Promise(resolve => setTimeout(resolve, 8000))
                    ]);
                }
                const rawRoles = [...roleCol.values()]
                    .filter(Boolean)
                    .map(r => ({
                        id: r.id,
                        name: r.name,
                        color: r.color || 0,
                        position: r.position ?? 0,
                        managed: Boolean(r.managed),
                        mentionable: Boolean(r.mentionable),
                        permissions: r.permissions?.bitfield?.toString() || '0',
                        memberCount: guild.members.cache.size >= (guild.memberCount || 0)
                            ? r.members.size : null
                    }));
                const roles = discordSyncApi?.labelDuplicateRoles
                    ? discordSyncApi.labelDuplicateRoles(rawRoles) : rawRoles;
                // สแกนแผงเก่าในห้องระบบให้ผลตรวจสุขภาพเตือนครบ เดิมส่งแค่
                // ห้องกับยศ แผงคำว่าทดสอบ รูปเบลอ สิทธิ์บอทขาด เบอร์รับเงิน
                // ไม่ตั้ง และโหมดจำลองเปิดค้าง เลยไม่เคยโผล่ในผลตรวจ
                const guildSettings = loadGuildSettings(guild.id);
                const setupRoomIds = loadBotLocalSettings(guild.id).setupRoomIds || {};
                const storedRoomIds = new Set(Object.values(setupRoomIds).map(String));
                const panelRooms = [...chCol.values()].filter(ch => ch?.isTextBased?.()
                    && (ch.type === ChannelType.GuildText
                        || ch.type === ChannelType.GuildAnnouncement)
                    && !/^ticket-/i.test(String(ch.name || ''))
                    && (systemRoomKeyForChannel(ch)
                        || /ห้องใช้งาน|ห้องทดสอบ/.test(String(ch.name || ''))
                        || storedRoomIds.has(String(ch.id))));
                const panels = [];
                const scanPanels = Promise.all(panelRooms.map(async room => {
                    const messages = await fetchRecentChannelMessages(room, 3).catch(() => null);
                    if (!messages || !panelDedupeApi?.planPanelRefresh) return;
                    const plan = panelDedupeApi.planPanelRefresh(messages, {
                        botUserId: client.user?.id || ''
                    });
                    for (const item of [...plan.refresh, ...plan.fresh]) {
                        panels.push({
                            channelId: room.id,
                            channelName: room.name,
                            kind: item.kind,
                            labelTh: item.labelTh,
                            stale: item.reasons.length > 0,
                            reasonsTh: item.reasonsTh,
                            duplicateCount: item.duplicateIds.length
                        });
                    }
                })).catch(() => null);
                await Promise.race([
                    scanPanels,
                    new Promise(resolve => setTimeout(resolve, 6000))
                ]);
                const botMember = (await refreshBotPermissionState(guild)).me;
                return replyRpc(true, {
                    guild: {
                        id: guild.id,
                        name: guild.name,
                        approximate_member_count: guild.approximateMemberCount || guild.memberCount || 0,
                        approximate_presence_count: guild.approximatePresenceCount || 0,
                        verification_level: guild.verificationLevel ?? 0,
                        explicit_content_filter: guild.explicitContentFilter ?? 0,
                        mfa_level: guild.mfaLevel ?? 0,
                        default_message_notifications: guild.defaultMessageNotifications ?? 0,
                        rules_channel_id: guild.rulesChannelId || null,
                        premium_subscription_count: guild.premiumSubscriptionCount || 0,
                        premium_tier: guild.premiumTier || 0,
                        features: Array.isArray(guild.features) ? guild.features : []
                    },
                    channels,
                    roles,
                    healthExtras: true,
                    // ส่งเฉพาะสถานะตั้งเบอร์แล้วหรือยัง ไม่ส่งตัวเลขเบอร์
                    settings: {
                        walletPhoneSet: /^0[689]\d{8}$/.test(String(guildSettings.walletPhone || ''))
                            && guildSettings.walletPhone !== '0800000000',
                        testMode: guildSettings.testMode === true,
                        autoRoleId: guildSettings.autoRoleId || '',
                        staffRoleId: guildSettings.staffRoleId || ''
                    },
                    bot: {
                        id: client.user?.id || '',
                        permissions: botMember?.permissions?.bitfield?.toString() ?? null,
                        highestRolePosition: botMember?.roles?.highest?.position ?? null
                    },
                    panels,
                    setupRoomIds
                });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'backup_guild') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const [chCol, roleCol] = await Promise.all([
                    guild.channels.fetch().catch(() => guild.channels.cache),
                    guild.roles.fetch().catch(() => guild.roles.cache)
                ]);
                const allCh = [...chCol.values()].filter(Boolean).sort((a, b) => a.rawPosition - b.rawPosition);
                const catMap = new Map();
                const uncategorized = [];
                for (const ch of allCh) {
                    if (ch.type === ChannelType.GuildCategory) {
                        catMap.set(ch.id, { name: ch.name, chs: [] });
                    }
                }
                for (const ch of allCh) {
                    if (ch.type === ChannelType.GuildCategory) continue;
                    if (![ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice].includes(ch.type)) continue;
                    const everyoneOv = ch.permissionOverwrites.cache.get(guild.id);
                    const hidden = Boolean(everyoneOv && everyoneOv.deny.has(PermissionFlagsBits.ViewChannel));
                    const item = {
                        name: ch.name,
                        type: ch.type === 'GuildVoice' || ch.type === ChannelType.GuildVoice ? 'voice' : 'text',
                        access: hidden ? (/staff|admin|mod|log/i.test(ch.name) ? 'staff' : 'member') : 'public',
                        ...(ch.topic ? { topic: String(ch.topic).slice(0, 200) } : {}),
                        ...(ch.name.includes('verify') || ch.name.includes('ยืนยัน') ? { tag: 'verify' } : ch.name.includes('ticket') ? { tag: 'ticket' } : {})
                    };
                    if (ch.parentId && catMap.has(ch.parentId)) catMap.get(ch.parentId).chs.push(item);
                    else uncategorized.push(item);
                }
                const cats = [...catMap.values()].filter(c => c.chs.length > 0).slice(0, 12);
                if (uncategorized.length && cats.length < 12) cats.unshift({ name: '📌 ห้องทั่วไป', chs: uncategorized.slice(0, 15) });
                const roles = [...roleCol.values()]
                    .filter(r => r && r.id !== guild.id && !r.managed)
                    .sort((a, b) => b.position - a.position)
                    .slice(0, 20)
                    .map(r => ({
                        name: r.name,
                        color: r.hexColor && r.hexColor !== '#000000' ? r.hexColor : '#e12d84',
                        perm: r.permissions.has(PermissionFlagsBits.Administrator)
                            ? 'admin'
                            : r.permissions.has(PermissionFlagsBits.ManageMessages)
                                ? 'staff'
                                : /vip|donator|supporter/i.test(r.name)
                                    ? 'vip'
                                    : 'member'
                    }));
                return replyRpc(true, {
                    blueprint: {
                        sourceGuildName: guild.name,
                        themeColor: roles[0]?.color || config.Color || '#e12d84',
                        cats,
                        roles
                    }
                });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'deploy_blueprint') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const summary = await autoBuildFromBlueprint(guild, msg.blueprint, (step, total, message) => {
                    if (msg.jobId && typeof process.send === 'function') {
                        process.send({ type: 'deploy_progress', jobId: msg.jobId, step, total, message });
                    }
                });
                return replyRpc(true, { summary, guildName: guild.name });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'guild_cleanup_snapshot') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'บอทไม่ได้อยู่ในเซิร์ฟเวอร์นี้');
                return replyRpc(true, {
                    snapshot: await buildCleanupSnapshot(guild, {
                        evidenceIds: (Array.isArray(msg.items) ? msg.items : [])
                            .map(item => item?.id)
                    })
                });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'guild_cleanup_delete') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'บอทไม่ได้อยู่ในเซิร์ฟเวอร์นี้');
                // เว็บตรวจ preview กับรหัสยืนยันมาแล้ว บอทตรวจซ้ำว่าคนสั่ง
                // ดูแลเซิร์ฟนี้จริง ไม่เชื่อชื่อที่ส่งมาอย่างเดียว
                if (!await actorCanDeleteInGuild(guild, msg.actorId)) {
                    return replyRpc(false, {}, 'คนสั่งลบไม่ได้ดูแลเซิร์ฟเวอร์นี้จริง ลบให้ไม่ได้');
                }
                const actor = { id: String(msg.actorId), tag: String(msg.actorTag || '') };
                // ลบจากเว็บต้องมีบันทึกในห้องแจ้งเตือนด้วย ไม่ใช่รู้แค่บนเว็บ
                const result = await runCleanupDelete(guild, msg.items, actor, { auditHere: true, alertOnly: true });
                if (!result.ok) return replyRpc(false, {}, result.error || 'ลบไม่สำเร็จ');
                return replyRpc(true, result);
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'guild_cleanup_test_resource') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'บอทไม่ได้อยู่ในเซิร์ฟเวอร์นี้');
                if (!await actorCanDeleteInGuild(guild, msg.actorId)) {
                    return replyRpc(false, {}, 'เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินที่จัดการเซิร์ฟเวอร์นี้ได้เท่านั้น');
                }
                const api = await cleanupApi();
                if (!api) return replyRpc(false, {}, 'ตัวลบห้อง/ยศยังโหลดไม่เสร็จ ลองใหม่');
                const kind = msg.kind === 'role' ? 'role' : 'channel';
                if (msg.action === 'status') {
                    const snapshot = await buildCleanupSnapshot(guild, { countMembers: false });
                    const resource = api.findTestResource(snapshot, kind);
                    return replyRpc(true, { exists: Boolean(resource), resource });
                }
                const actor = { id: String(msg.actorId), tag: String(msg.actorTag || '') };
                const out = await createTestResourceInGuild(guild, kind, actor, { auditHere: true, alertOnly: true });
                if (!out.ok) return replyRpc(false, {}, out.error || 'สร้างห้อง/ยศใช้งานไม่สำเร็จ');
                return replyRpc(true, out);
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'delete_guild_items') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const mode = msg.mode === 'archive' ? 'archive' : 'delete';
                const items = Array.isArray(msg.items) ? msg.items : [];

                // โหมดลบ (ย้อนกลับของที่ระบบสร้าง): ใช้ตัวตรวจชุดเดียวกับ
                // แผงลบห้อง/ยศ ของห้ามลบถูกข้าม ห้องสุดท้ายไม่ถูกลบ
                // ของหายไปแล้วตอบว่าหายไปแล้ว กดซ้ำไม่พัง
                if (mode === 'delete') {
                    const result = await runCleanupDelete(guild, items, null, { auditHere: true, alertOnly: true });
                    if (!result.ok) return replyRpc(false, {}, result.error || 'ลบไม่สำเร็จ');
                    return replyRpc(true, { mode, archived: [], ...result });
                }

                // โหมดซ่อนเก็บ: ย้ายห้องเข้าหมวดเก็บของเก่าและปิดไม่ให้
                // สมาชิกทั่วไปเห็น ไม่ลบอะไรทิ้ง ยศซ่อนเก็บไม่ได้
                await guild.channels.fetch().catch(() => null);
                await guild.roles.fetch().catch(() => null);
                const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
                const archived = [];
                const skipped = [];
                const errors = [];
                const channelItems = items.filter(x => x && x.kind === 'channel' && /^\d{15,22}$/.test(String(x.id || '')));
                const categoryItems = items.filter(x => x && x.kind === 'category' && /^\d{15,22}$/.test(String(x.id || '')));
                const roleItems = items.filter(x => x && x.kind === 'role' && /^\d{15,22}$/.test(String(x.id || '')));

                let archiveCategory = null;
                if (channelItems.length > 0) {
                    archiveCategory = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name === '📦-archive') || null;
                    if (!archiveCategory) {
                        archiveCategory = await guild.channels.create({
                            name: '📦-archive',
                            type: ChannelType.GuildCategory,
                            permissionOverwrites: [
                                { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
                                ...(botMember ? [{ id: botMember.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels] }] : [])
                            ]
                        });
                    }
                }

                for (const item of channelItems) {
                    const ch = guild.channels.cache.get(String(item.id));
                    if (!ch) {
                        skipped.push({ id: String(item.id), kind: 'channel', name: item.name || '', reason: 'ไม่พบห้องแล้ว' });
                        continue;
                    }
                    try {
                        await ch.setParent(archiveCategory.id, { lockPermissions: false });
                        await ch.permissionOverwrites.edit(guild.id, { ViewChannel: false }).catch(() => null);
                        archived.push({ id: ch.id, kind: 'channel', name: ch.name });
                    } catch (err) {
                        errors.push({ id: ch.id, kind: 'channel', name: ch.name, error: err.message });
                    }
                }

                for (const item of categoryItems) {
                    const cat = guild.channels.cache.get(String(item.id));
                    if (!cat || cat.type !== ChannelType.GuildCategory) {
                        skipped.push({ id: String(item.id), kind: 'category', name: item.name || '', reason: 'ไม่พบหมวดหมู่แล้ว' });
                        continue;
                    }
                    if (cat.name === '📦-archive') {
                        skipped.push({ id: cat.id, kind: 'category', name: cat.name, reason: 'ข้ามหมวดหมู่เก็บของเก่า' });
                        continue;
                    }
                    try {
                        await cat.permissionOverwrites.edit(guild.id, { ViewChannel: false }).catch(() => null);
                        archived.push({ id: cat.id, kind: 'category', name: cat.name });
                    } catch (err) {
                        errors.push({ id: cat.id, kind: 'category', name: cat.name, error: err.message });
                    }
                }

                for (const item of roleItems) {
                    const role = guild.roles.cache.get(String(item.id));
                    skipped.push({
                        id: String(item.id), kind: 'role', name: role?.name || item.name || '',
                        reason: role ? 'ยศซ่อนเก็บไม่ได้ เลือกโหมดลบแทน' : 'ไม่พบยศแล้ว'
                    });
                }

                if (archived.length) {
                    await logAdminAction(guild, null,
                        `ซ่อนเก็บห้อง/หมวดหมู่: ${archived.map(a => a.kind === 'category' ? `หมวด "${a.name}"` : `#${a.name}`).join(', ')}`)
                        .catch(() => null);
                }
                return replyRpc(true, {
                    mode,
                    archiveCategoryId: archiveCategory?.id || null,
                    deleted: [],
                    archived,
                    alreadyGone: [],
                    skipped,
                    errors
                });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }
        if (msg.type === 'search_guild_members') {
            try {
                const query = String(msg.query || '').trim();
                if (!query) return replyRpc(true, { members: [] });
                const targetGuilds = msg.guildId
                    ? [client.guilds.cache.get(String(msg.guildId))].filter(Boolean)
                    : [...client.guilds.cache.values()].slice(0, 3);
                const map = new Map();
                for (const g of targetGuilds) {
                    let fetched = null;
                    if (/^\d{15,22}$/.test(query)) {
                        const m = await g.members.fetch(query).catch(() => null);
                        if (m) fetched = [m];
                    } else {
                        const col = await g.members.fetch({ query, limit: 8 }).catch(() => null);
                        if (col) fetched = [...col.values()];
                    }
                    for (const m of (fetched || [])) {
                        if (m.user?.bot) continue;
                        if (!map.has(m.id)) {
                            map.set(m.id, {
                                discordUserId: m.id,
                                username: m.user.username || '',
                                displayName: m.displayName || m.user.globalName || m.user.username || '',
                                avatarUrl: typeof m.user.displayAvatarURL === 'function' ? m.user.displayAvatarURL({ size: 64 }) : '',
                                guildName: g.name
                            });
                        }
                    }
                }
                return replyRpc(true, { members: [...map.values()].slice(0, 12) });
            } catch (err) {
                return replyRpc(false, { members: [] }, err.message);
            }
        }

        if (msg.type === 'apply_guild_branding') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const branding = await applyGuildBranding(guild, msg.settings || {});
                return replyRpc(true, { branding });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'send_welcome_test') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const settings = msg.settings || loadGuildSettings(guild.id);
                const chId = String(settings.welcomeChannelId || '').trim();
                if (!/^\d{15,22}$/.test(chId)) return replyRpc(false, {}, 'เลือกห้องต้อนรับ (Welcome Channel) ก่อนลองส่ง');
                const ch = await guild.channels.fetch(chId).catch(() => null);
                if (!ch || !ch.isTextBased()) return replyRpc(false, {}, 'ไม่พบห้องต้อนรับในเซิร์ฟเวอร์');
                // กดลองส่งรัว ๆ หรือเว็บส่งคำขอซ้ำ ได้การ์ดใบเดียว
                // ตั้งใจลองส่งอีกครั้งรอเกินห้าวินาทีค่อยกดใหม่
                // เรียงคิวด้วยกุญแจเดียวกับการ์ดสมาชิกเข้าเซิร์ฟ สองทาง
                // จะได้ไม่ส่งการ์ดทักคนเดียวกันซ้อนกันเวลาเดียวกัน
                const testKey = `${guild.id}:${msg.userId || ''}:${chId}`;
                await panelDedupeReady;
                const lockKey = panelDedupeApi
                    ? panelDedupeApi.welcomeCardKey(guild.id, msg.userId || client.user?.id || '')
                    : `welcome:${guild.id}:${msg.userId || ''}`;
                const outcome = await withPanelLock(lockKey, async () => {
                    const now = Date.now();
                    for (const [key, at] of recentWelcomeTests) {
                        if (now - at > 60000) recentWelcomeTests.delete(key);
                    }
                    if (now - (recentWelcomeTests.get(testKey) || 0) < 5000) {
                        return { duplicate: true, removedDuplicates: 0 };
                    }
                    recentWelcomeTests.set(testKey, now);
                    const testUser = msg.userId
                        ? await client.users.fetch(msg.userId).catch(() => client.user)
                        : client.user;
                    try {
                        await ch.send(buildWelcomePayload(testUser, guild, settings));
                    } catch (err) {
                        recentWelcomeTests.delete(testKey);
                        throw err;
                    }
                    // ส่งใบใหม่แล้วเก็บกวาดการ์ดใบเก่าของบอทที่ทักคนเดียวกัน
                    // ในห้องนี้ทิ้งไม่จำกัดอายุ เดิมเก็บเฉพาะใบในห้านาทีแรก
                    // กดลองส่งห่างกันเกินนั้นใบเก่ารูปเทาเลยค้างสะสมสามใบ
                    const removedDuplicates = await sweepWelcomeCardDuplicates(
                        ch, client.user?.id || '', testUser.id).catch(() => 0);
                    return { duplicate: false, removedDuplicates };
                });
                return replyRpc(true, {
                    channelName: ch.name,
                    ...(outcome.duplicate ? { duplicate: true } : {}),
                    removedDuplicates: outcome.removedDuplicates
                });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'web_order_notify') {
            // เรียงคิวต่อเลขออเดอร์และชนิดห้อง ข้อความที่มาพร้อมกันจะได้
            // ไม่แข่งกันค้นใบเดิมแล้วโพสต์ซ้ำสองใบในห้องเดียวกัน
            const notifyKey = `web-order:${msg.embed?.ref || ''}:${msg.target || msg.channelId || ''}`;
            await withPanelLock(notifyKey, async () => {
            try {
                const targetLabel = msg.target === 'shop' ? 'ห้องหน้าร้าน' : 'ห้องแจ้งเตือน';
                const canSend = room => Boolean(room?.isTextBased?.()
                    && room.permissionsFor?.(client.user)?.has(PermissionFlagsBits.SendMessages) !== false);
                let ch = msg.channelId
                    ? await client.channels.fetch(msg.channelId).catch(() => null)
                    : null;
                // ห้องกฎกติกาไม่ใช่ห้องแจ้งเตือนและไม่ใช่ห้องหน้าร้าน
                // ค่าห้องรวมเก่าชี้ห้องนั้นอยู่ก็ห้ามลงออเดอร์ไปห้องกฎ
                // ถือว่าใช้ไม่ได้ แล้วไปหาห้องที่เซิร์ฟตั้งไว้แทนเสมอ
                if (ch && /กฎ|กติกา|ระเบียบ|\brules?\b/i.test(String(ch.name || ''))) {
                    console.warn(`แจ้งออเดอร์ ${msg.embed?.ref || '-'}: ห้อง${targetLabel}ที่ตั้งไว้เป็นห้องกฎกติกา หาห้องแจ้งเตือนที่เซิร์ฟตั้งไว้แทน`);
                    ch = null;
                }
                if (ch && !canSend(ch)) {
                    console.warn(`แจ้งออเดอร์ ${msg.embed?.ref || '-'}: ห้อง${targetLabel}ที่ตั้งไว้ใช้ไม่ได้ (ห้องหายหรือบอทส่งข้อความไม่ได้) หาห้องสำรองในเซิร์ฟที่ตัดสินได้แทน`);
                    ch = null;
                }
                // ออเดอร์ร้านหลักไม่มีเซิร์ฟติดมา บอทอยู่หลายเซิร์ฟต้อง
                // ตัดสินจากหลักฐานจริง ห้องที่ตั้งไว้ เซิร์ฟเจ้าของร้าน
                // หรือแผงขายยศพร้อมห้องแจ้งเตือนของระบบ ตัดสินไม่ได้
                // ไม่ส่งและบันทึกเหตุผล ไม่เดาจนข้อมูลหลุดผิดเซิร์ฟ
                let notifyGuildId = /^\d{15,22}$/.test(String(msg.guildId || ''))
                    ? String(msg.guildId) : '';
                let resolveReason = notifyGuildId ? 'เซิร์ฟเจ้าของออเดอร์' : '';
                if (!ch && !notifyGuildId) {
                    const adminChannelId = String(msg.adminChannelId || config.Channel_Order_Admin || '');
                    const customerChannelId = String(msg.customerChannelId || config.Channel_Order_Customer || '');
                    const shopAdminIds = new Set([].concat(config.AdminID || []).map(String));
                    const candidates = [...client.guilds.cache.values()].map(guild => {
                        const settings = loadGuildSettings(guild.id);
                        const local = loadBotLocalSettings(guild.id);
                        const roomHere = id => {
                            const room = /^\d{15,22}$/.test(String(id || ''))
                                ? guild.channels.cache.get(String(id)) : null;
                            return Boolean(room?.isTextBased?.());
                        };
                        return {
                            guildId: guild.id,
                            ownerIsShopAdmin: shopAdminIds.has(String(guild.ownerId || '')),
                            hasRoleShopPanel: loadRoleShopPanelRegistry(guild.id)
                                .some(entry => roomHere(entry.channelId)),
                            hasAlertRoom: roomHere(local.setupRoomIds?.alerts)
                                || roomHere(local.adminAlertChannelId)
                                || roomHere(settings.adminAlertChannelId)
                                || roomHere(settings.paymentLogChannelId),
                            hasShopRoom: Boolean(findSetupRoom(guild, 'shop')?.isTextBased?.()),
                            hasPaymentLog: roomHere(settings.paymentLogChannelId),
                            adminChannelHere: roomHere(adminChannelId),
                            customerChannelHere: roomHere(customerChannelId)
                        };
                    });
                    const resolved = resolveWebOrderGuild({ target: msg.target || '', candidates });
                    notifyGuildId = resolved.guildId;
                    resolveReason = resolved.reason;
                    if (!notifyGuildId) {
                        console.warn(`แจ้งออเดอร์ ${msg.embed?.ref || '-'} ไป${targetLabel}ไม่ได้: ${resolved.reason} ตั้งห้องแจ้งเตือนกับห้องหน้าร้านในแอดมินให้ชัดก่อน`);
                        return;
                    }
                }
                // ห้องที่ตั้งไว้ใช้ได้ใช้ห้องนั้นเลยแม้อยู่คนละเซิร์ฟกับ
                // เจ้าของออเดอร์ (ห้องร้านหลัก) ไม่แทนด้วยห้องเซิร์ฟลูกค้า
                // ห้องว่างหรือใช้ไม่ได้ค่อยหาห้องชนิดเดียวกันในเซิร์ฟที่ตัดสิน
                if (!ch && notifyGuildId) {
                    const guild = client.guilds.cache.get(notifyGuildId)
                        || await client.guilds.fetch(notifyGuildId).catch(() => null);
                    if (!guild) {
                        console.warn(`แจ้งออเดอร์ ${msg.embed?.ref || '-'} ไป${targetLabel}ไม่ได้: บอทเข้าเซิร์ฟปลายทางไม่ได้ (${resolveReason})`);
                        return;
                    }
                    if (msg.target === 'shop') {
                        ch = [findSetupRoom(guild, 'shop'),
                            ...loadRoleShopPanelRegistry(guild.id)
                                .map(entry => guild.channels.cache.get(entry.channelId)),
                            guild.channels.cache.find(room => room?.isTextBased?.()
                                && !/กฎ|กติกา|ระเบียบ|\brules?\b/i.test(room.name || '')
                                && /หน้าร้าน|ร้านยศ|ร้านค้า|shop|store/i.test(room.name || ''))]
                            .find(room => canSend(room)) || null;
                    } else {
                        const settings = loadGuildSettings(guild.id);
                        const local = loadBotLocalSettings(guild.id);
                        ch = [local.setupRoomIds?.alerts, local.adminAlertChannelId,
                            settings.adminAlertChannelId, settings.paymentLogChannelId]
                            .map(id => (/^\d{15,22}$/.test(String(id || ''))
                                ? guild.channels.cache.get(String(id)) : null))
                            .find(room => canSend(room)) || null;
                        if (!ch) {
                            const alert = await ensureAdminAlertChannel(guild, { reason: 'first-sale' })
                                .catch(err => {
                                    console.warn(`แจ้งออเดอร์ ${msg.embed?.ref || '-'}: ตั้งห้องแจ้งเตือนให้เองไม่สำเร็จ ${err.message}`);
                                    return null;
                                });
                            if (alert?.channel && canSend(alert.channel)) ch = alert.channel;
                        }
                    }
                    if (ch) {
                        console.log(`แจ้งออเดอร์ ${msg.embed?.ref || '-'} ไป${targetLabel}: ใช้เซิร์ฟจาก${resolveReason}`);
                    }
                }
                if (!ch || !canSend(ch)) {
                    console.warn(`แจ้งออเดอร์ ${msg.embed?.ref || '-'} ไป${targetLabel}ไม่ได้: ไม่พบห้องปลายทางที่ใช้ได้ในเซิร์ฟที่ตัดสิน (${resolveReason || 'ไม่รู้เซิร์ฟ'})`);
                    return;
                }
                const d = msg.embed || {};
                const statusTh = {
                    pending_payment: 'รอจ่ายเงิน',
                    pending_review: 'ส่งสลิปแล้ว รอตรวจยอด',
                    paid: 'จ่ายเงินแล้ว',
                    delivered: 'ส่งของแล้ว',
                    cancelled: 'ยกเลิกแล้ว'
                }[d.status] || String(d.status || '-');
                const fields = [
                    { name: 'เลขออเดอร์', value: `\`${d.ref || '-'}\``, inline: true },
                    { name: 'ยอดเงิน', value: `฿${d.paidAmount || 0} / ฿${d.price || 0}`, inline: true },
                    { name: 'สถานะ', value: statusTh, inline: true },
                    { name: 'สินค้า', value: String(d.item || '-') },
                    { name: 'ผู้สั่ง (Discord)', value: d.discordUserId ? `${d.contact || '-'} (<@${d.discordUserId}>)` : String(d.contact || '-') }
                ];
                if (d.paymentDeadlineText) {
                    fields.push({ name: 'เส้นตายจ่าย', value: String(d.paymentDeadlineText).slice(0, 1000) });
                }
                if (d.status === 'pending_payment' && /^https:\/\//.test(String(d.payUrl || ''))) {
                    fields.push({ name: 'จ่ายต่อใบเดิม', value: String(d.payUrl) });
                }
                if (d.deliveredItem) {
                    fields.push({ name: 'การส่งของ', value: 'ส่งของให้ลูกค้าทาง DM/หน้าออเดอร์แล้ว (ไม่แสดงของในห้องนี้)' });
                }
                const embed = new EmbedBuilder()
                    .setColor(d.color || '#e12d84')
                    .setTitle(d.title || '🛍️ ออเดอร์ใหม่จากหน้าร้าน /store')
                    .addFields(fields)
                    .setTimestamp();
                const components = [];
                if (d.status === 'pending_payment' && /^https:\/\//.test(String(d.payUrl || ''))) {
                    components.push(new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setLabel('จ่ายต่อใบนี้')
                            .setEmoji(animatedButtonEmoji(ch.guild, 'money', '💸'))
                            .setStyle(ButtonStyle.Link)
                            .setURL(String(d.payUrl))
                    ));
                }
                if (d.status === 'pending_review' && /^MV-[A-Z0-9]{4,12}$/.test(String(d.ref || ''))) {
                    components.push(
                        new ActionRowBuilder().addComponents(
                            new ButtonBuilder()
                                .setCustomId(`meovv_order_approve:${d.ref}`)
                                .setLabel('อนุมัติและส่งของ')
                                .setEmoji(animatedButtonEmoji(ch.guild, 'check', '✅'))
                                .setStyle(ButtonStyle.Success),
                            new ButtonBuilder()
                                .setCustomId(`meovv_order_reject:${d.ref}`)
                                .setLabel('ปฏิเสธสลิป')
                                .setEmoji(animatedButtonEmoji(ch.guild, 'x', '❌'))
                                .setStyle(ButtonStyle.Danger)
                        )
                    );
                }
                const payload = { embeds: [embed], components };
                const refText = String(d.ref || '');
                let existing = null;
                if (refText) {
                    // แผงแบบใหม่ข้อความอยู่ในคอมโพเนนต์ ไม่ใช่ embeds
                    // เดิมค้น embeds อย่างเดียวหาใบเดิมไม่เจอ โพสต์ซ้ำทุกอัปเดต
                    const recent = await ch.messages.fetch({ limit: 50 }).catch(() => null);
                    existing = recent && [...recent.values()].find(m => {
                        if (m.author?.id !== client.user.id) return false;
                        const text = `${m.content || ''}\n${JSON.stringify(m.embeds || [])}\n${JSON.stringify(m.components || [])}`;
                        return text.includes(refText) && /ออเดอร์/.test(text);
                    });
                }
                if (existing) await existing.edit(payload).catch(() => ch.send(payload));
                else await ch.send(payload);
            } catch (err) {
                console.error(`แจ้งออเดอร์ ${msg.embed?.ref || '-'} เข้าห้อง Discord ไม่สำเร็จ: ${err.message}`);
            }
            });
            return;
        }

        if (msg.type === 'grant_role') {
            const { userId, roleId, guildId, reason } = msg;
            if (!/^\d{15,22}$/.test(String(userId || '')) || !/^\d{15,22}$/.test(String(roleId || ''))) return;
            // ห้ามแจกยศสิทธิ์ผู้ดูแล และห้ามเดา guild ข้ามเซิร์ฟ:
            // ถ้าระบุ guild ใช้ guild นั้นเท่านั้น ถ้าไม่ระบุ (ออเดอร์ร้านหลัก)
            // ยอมเฉพาะเมื่อยศนี้มีอยู่เซิร์ฟเดียวเท่านั้น เจอหลายเซิร์ฟ = ปฏิเสธ
            let guild = null;
            if (/^\d{15,22}$/.test(String(guildId || ''))) {
                guild = client.guilds.cache.get(String(guildId)) || await client.guilds.fetch(String(guildId)).catch(() => null);
            } else {
                const matches = [...client.guilds.cache.values()].filter(g => g.roles.cache.has(roleId));
                if (matches.length !== 1) {
                    console.warn(`⛔ บล็อก grant_role: ไม่ระบุ guild และยศ ${roleId} พบใน ${matches.length} เซิร์ฟ`);
                    return;
                }
                guild = matches[0];
            }
            if (guild) {
                const role = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null);
                const member = role ? await guild.members.fetch(userId).catch(() => null) : null;
                if (role && member) {
                    const guard = await checkGrantableRole(role, guild.id);
                    if (!guard.ok) {
                        console.warn(`⛔ บล็อก grant_role: ${guard.reason}`);
                        return;
                    }
                    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
                    if (!me || Number(role.position) >= Number(me.roles.highest.position)) {
                        console.warn(`⛔ บล็อก grant_role: ยศ ${role.name} อยู่สูงกว่ายศบอท แอดมินต้องลากยศบอทขึ้นเหนือยศนี้ก่อน`);
                        return;
                    }
                    if (member.roles.cache.has(role.id)) return;
                    try {
                        await member.roles.add(role, reason || 'meovv Web Store VIP');
                        console.log(`✅ มอบยศ ${role.name} (${roleId}) ให้ ${member.user.tag} (${userId}) สำเร็จ`);
                        await member.send(`✅ คุณได้ยศ **${role.name}** ในเซิร์ฟเวอร์ **${guild.name}** จากคำสั่งซื้อหน้าร้าน /store แล้ว!`).catch(() => null);
                        return;
                    } catch (err) {
                        console.error(`grant_role error (${guild.name}):`, err.message);
                    }
                }
            }
            console.warn(`⚠️ ไม่พบสมาชิก ${userId} หรือยศ ${roleId} ในเซิร์ฟเวอร์ที่ระบุ`);
            return;
        }

        if (msg.type === 'close_ticket') {
            try {
                // ต้องระบุ guild เสมอ และห้องต้องอยู่ใน guild นั้นจริง (กัน cross-guild)
                if (!/^\d{15,22}$/.test(String(msg.guildId || ''))) {
                    return replyRpc(false, {}, 'บอกเซิร์ฟของ Ticket ก่อนปิดห้อง');
                }
                const ch = await client.channels.fetch(msg.channelId).catch(() => null);
                if (!ch) return replyRpc(false, {}, 'ไม่พบห้อง Ticket นี้ (ปฏิเสธ Ticket ที่ไม่รู้จัก)');
                if (String(ch.guildId || '') !== String(msg.guildId)) {
                    return replyRpc(false, {}, 'ห้องนี้ไม่ได้อยู่ในเซิร์ฟเวอร์ที่เลือก');
                }
                const actorTag = String(msg.actorTag || 'แอดมินร้าน');
                const res = await captureAndDeleteTicketChannel(ch, actorTag, '', msg.guildId);
                if (!res.ok) return replyRpc(false, {}, res.deleteError || 'ปิด Ticket ไม่สำเร็จ');
                return replyRpc(true, res);
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'reopen_ticket') {
            try {
                // เลิกทำปิด Ticket: ต้องระบุ guild และห้องเดิม/ผู้เปิดต้องตรงเซิร์ฟนั้น
                if (!/^\d{15,22}$/.test(String(msg.guildId || ''))) {
                    return replyRpc(false, {}, 'บอกเซิร์ฟของ Ticket ก่อนเปิดห้องใหม่');
                }
                const guild = client.guilds.cache.get(String(msg.guildId))
                    || await client.guilds.fetch(String(msg.guildId)).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'บอทไม่ได้อยู่ในเซิร์ฟเวอร์นี้');
                const settings = loadGuildSettings(guild.id);
                const topic = String(msg.topic || 'ติดต่อสอบถาม').slice(0, 60);
                const openerId = /^\d{15,22}$/.test(String(msg.openerId || '')) ? String(msg.openerId) : '';
                const actorTag = String(msg.actorTag || 'แอดมินร้าน');
                const tail = Array.isArray(msg.transcriptTail) ? msg.transcriptTail.slice(-20) : [];
                const summary = tail.length
                    ? `\n\n**สรุปแชทเดิมก่อนปิด:**\n${tail.map(l => `> ${String(l).slice(0, 200)}`).join('\n')}`.slice(0, 1800)
                    : '';
                const reopenPayload = {
                    content: openerId ? `<@${openerId}>` : undefined,
                    embeds: [new EmbedBuilder()
                        .setColor(settings.welcomeColor || config.Color || '#e12d84')
                        .setAuthor({ name: 'SUPPORT TICKET — เปิดกลับ' })
                        .setTitle(`🎫 ${topic}`)
                        .setDescription(`Ticket นี้ถูกเปิดกลับโดย **${actorTag}** (เลิกทำปิด Ticket) คุยต่อในห้องนี้ได้เลยครับ${summary}`)
                        .setTimestamp()],
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('meovv_ticket_close').setLabel('🔒 ปิด Ticket').setStyle(ButtonStyle.Danger)
                    )]
                };
                // ห้องเดิมยังอยู่ (ปิดแบบ localOnly/ลบไม่สำเร็จ) ใช้ห้องเดิมเลย
                const existing = await client.channels.fetch(msg.channelId).catch(() => null);
                if (existing && String(existing.guildId || '') === String(msg.guildId) && existing.isTextBased()) {
                    await existing.send(reopenPayload).catch(() => null);
                    return replyRpc(true, { channelId: existing.id, recreated: false });
                }
                if (existing && String(existing.guildId || '') !== String(msg.guildId)) {
                    return replyRpc(false, {}, 'ห้องนี้ไม่ได้อยู่ในเซิร์ฟเวอร์ที่เลือก');
                }
                // ห้องเดิมถูกลบไปแล้ว สร้างห้องใหม่สิทธิ์เดิมให้ผู้เปิด+ทีมงาน
                const safeUser = String(msg.openerTag || 'user').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'user';
                const channelName = `ticket-${safeUser}-${(openerId || String(msg.channelId)).slice(-4)}`;
                const { overwrites, staffRole } = openerId
                    ? buildTicketOverwrites(guild, openerId, client.user.id, settings)
                    : { overwrites: [
                        { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
                        { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] }
                    ], staffRole: null };
                const ticketCh = await guild.channels.create({
                    name: channelName,
                    type: ChannelType.GuildText,
                    parent: (guild.channels.cache.get(settings.ticketCategoryId)?.type === ChannelType.GuildCategory ? settings.ticketCategoryId : undefined),
                    permissionOverwrites: overwrites
                });
                if (staffRole) reopenPayload.content = `${reopenPayload.content || ''} <@&${staffRole.id}>`.trim();
                await ticketCh.send(reopenPayload).catch(() => null);
                return replyRpc(true, { channelId: ticketCh.id, recreated: true });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'send_customer_dm') {
            try {
                const uid = String(msg.userId || '').trim();
                if (!/^\d{15,22}$/.test(uid)) return;
                const user = await client.users.fetch(uid).catch(() => null);
                if (!user) return;
                const d = msg.embed || {};
                const embed = new EmbedBuilder()
                    .setColor(d.color || config.Color || '#e12d84')
                    .setTitle(String(d.title || 'ใบเสร็จคำสั่งซื้อ meovv').slice(0, 240))
                    .setDescription(String(d.description || 'คำสั่งซื้อของคุณได้รับการยืนยันแล้ว').slice(0, 3500))
                    .addFields(
                        { name: 'เลขออเดอร์', value: `\`${d.ref || '-'}\``, inline: true },
                        { name: 'สถานะ', value: String(d.statusLabel || 'ทำแล้ว'), inline: true },
                        { name: 'ยอดจ่าย', value: `฿${d.paidAmount || d.price || 0}`, inline: true }
                    )
                    .setTimestamp();
                if (d.deliveredItem) {
                    embed.addFields({ name: 'สินค้า / รหัสที่ได้รับ', value: `\`\`\`${String(d.deliveredItem).slice(0, 900)}\`\`\`` });
                }
                // ปุ่มเดียวใน DM: จ่ายต่อใบเดิม / ต่ออายุแพ็ก / ต่ออายุยศ แล้วแต่ข้อความ
                const dmActionUrl = /^https:\/\//.test(String(d.actionUrl || d.payUrl || ''))
                    ? String(d.actionUrl || d.payUrl) : '';
                const dmActionLabel = String(d.actionLabel || 'จ่ายต่อใบนี้').slice(0, 80);
                const dmComponents = dmActionUrl
                    ? [new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setLabel(dmActionLabel)
                            .setStyle(ButtonStyle.Link)
                            .setURL(dmActionUrl)
                    )]
                    : [];
                if (d.paymentDeadlineText) {
                    embed.addFields({ name: 'เส้นตายจ่าย', value: String(d.paymentDeadlineText).slice(0, 1000) });
                }
                if (dmComponents.length) {
                    embed.addFields({ name: dmActionLabel, value: dmActionUrl });
                }
                await user.send({ embeds: [embed], components: dmComponents }).catch(() => null);
            } catch {}
            return;
        }

        if (msg.type === 'revoke_role') {
            const { userId, roleId, guildId, reason } = msg;
            if (!/^\d{15,22}$/.test(String(userId || '')) || !/^\d{15,22}$/.test(String(roleId || ''))) return;
            try {
                const guild = guildId ? (client.guilds.cache.get(String(guildId)) || await client.guilds.fetch(String(guildId)).catch(() => null)) : null;
                if (!guild) return;
                const role = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null);
                const member = await guild.members.fetch(userId).catch(() => null);
                if (role && member && member.roles.cache.has(role.id)) {
                    await member.roles.remove(role, reason || 'VIP Role Expired').catch(() => null);
                    await member.send(`⏳ ยศ **${role.name}** ในเซิร์ฟ **${guild.name}** หมดอายุแล้ว เข้าไปต่ออายุที่หน้าร้านของเซิร์ฟได้เลยครับ`).catch(() => null);
                }
            } catch (err) {
                console.error('revoke_role error:', err.message);
            }
            return;
        }

        if (msg.type === 'send_studio_embed') {
            try {
                const ch = await client.channels.fetch(msg.channelId).catch(() => null);
                if (!ch || !ch.isTextBased()) return replyRpc(false, {}, 'ไม่พบห้องแชทปลายทาง');
                // โพสต์จากเว็บ/ตั้งเวลาต้องระบุ guild และห้องต้องอยู่ใน guild นั้น
                // (กัน cross-guild) ยกเว้นข้อความภายในระบบที่ host ส่งเอง
                if (!msg.internalTrusted && !/^\d{15,22}$/.test(String(msg.guildId || ''))) {
                    return replyRpc(false, {}, 'เลือกเซิร์ฟปลายทางก่อนโพสต์การ์ด');
                }
                if (msg.guildId && String(ch.guildId || '') !== String(msg.guildId)) {
                    return replyRpc(false, {}, 'ห้องแชทนี้ไม่ได้อยู่ในเซิร์ฟเวอร์ที่เลือก');
                }
                // แบนเนอร์แนบเป็นไฟล์ภาพจริงไปกับข้อความ Discord ถึงจะแสดง
                // รูปใช้ไม่ได้ก็ยังส่งข้อความครบ พร้อมบอกเหตุผลในการ์ด
                const embedFiles = [];
                let imageAttached = false;
                let imageFallbackTh = '';
                const builtEmbeds = [];
                const rawEmbeds = (Array.isArray(msg.embeds) ? msg.embeds : []).slice(0, 3);
                for (let i = 0; i < rawEmbeds.length; i++) {
                    const em = rawEmbeds[i];
                    const fmt = t => (polishApi?.injectNativeCountdowns ? polishApi.injectNativeCountdowns(t) : String(t || ''));
                    const eb = new EmbedBuilder().setColor(em.color || '#e12d84');
                    if (em.title) eb.setTitle(fmt(em.title).slice(0, 250));
                    const image = await resolveStudioEmbedImage(em.imageUrl, i);
                    const description = [
                        em.description ? fmt(em.description) : '',
                        image.fallbackTh ? `-# ${image.fallbackTh}` : ''
                    ].filter(Boolean).join('\n');
                    if (description) eb.setDescription(description.slice(0, 3800));
                    if (Array.isArray(em.fields) && em.fields.length) {
                        eb.addFields(em.fields.slice(0, 10).map(f => ({
                            name: fmt(f.name || '-').slice(0, 250),
                            value: fmt(f.value || '-').slice(0, 1000)
                        })));
                    }
                    if (image.file && image.imageRef) {
                        embedFiles.push(image.file);
                        eb.setImage(image.imageRef);
                        imageAttached = true;
                    }
                    if (image.fallbackTh) imageFallbackTh = image.fallbackTh;
                    if (em.footer) eb.setFooter({ text: String(em.footer).slice(0, 200) });
                    builtEmbeds.push(eb);
                }
                if (!builtEmbeds.length) return replyRpc(false, {}, 'ไม่พบข้อมูลการ์ด Embed');

                let components = [];
                const btns = (Array.isArray(msg.buttons) ? msg.buttons : []).slice(0, 5);
                // ปุ่มที่ใช้ไม่ได้ถูกตัดออกและนับไว้บอกผู้ส่ง ไม่หายเงียบ ๆ
                // ปุ่มลิงก์ไม่มีลิงก์หรือปุ่มรับยศไม่มียศ ส่งไปก็กดไม่ได้
                let droppedButtons = 0;
                if (btns.length) {
                    const row = new ActionRowBuilder();
                    const uniqueCustomId = createUniqueCustomId();
                    for (const b of btns) {
                        const label = String(b?.label || '').trim().slice(0, 75);
                        if (!label) { droppedButtons++; continue; }
                        if (b.action === 'verify' || b.action === 'selfrole') {
                            // ปุ่มแจกยศ: ยศต้องอยู่ใน guild นี้และไม่ใช่ยศสิทธิ์ผู้ดูแล
                            // ถ้าไม่ผ่านให้ตัดปุ่มทิ้งตั้งแต่ก่อนโพสต์ (และยังตรวจซ้ำตอนกด)
                            const roleId = String(b.roleId || '').trim();
                            if (b.action === 'selfrole' && !/^\d{15,22}$/.test(roleId)) { droppedButtons++; continue; }
                            if (/^\d{15,22}$/.test(roleId)) {
                                const role = ch.guild?.roles.cache.get(roleId)
                                    || await ch.guild?.roles.fetch(roleId).catch(() => null);
                                if (!role) { droppedButtons++; continue; }
                                const guard = await checkGrantableRole(role, ch.guildId);
                                if (!guard.ok) {
                                    console.warn(`⛔ ตัดปุ่มแจกยศอันตรายออกจาก Embed: ${guard.reason}`);
                                    droppedButtons++;
                                    continue;
                                }
                            }
                            const cid = studioButtonCustomId(b, uniqueCustomId);
                            if (cid) {
                                row.addComponents(new ButtonBuilder().setCustomId(cid).setLabel(label)
                                    .setStyle(b.action === 'verify' ? ButtonStyle.Success : ButtonStyle.Secondary));
                            } else {
                                droppedButtons++;
                            }
                        } else if (b.action === 'ticket') {
                            const cid = studioButtonCustomId(b, uniqueCustomId);
                            row.addComponents(new ButtonBuilder().setCustomId(cid).setLabel(label).setStyle(ButtonStyle.Primary));
                        } else if (/^https?:\/\//i.test(String(b?.url || ''))) {
                            // ปุ่มลิงก์ไม่มีรหัสปุ่ม ซ้ำกี่ใบก็ไม่ชนกัน
                            row.addComponents(new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(String(b.url)));
                        } else {
                            droppedButtons++;
                        }
                    }
                    if (row.components.length) components.push(row);
                }
                // ชั้นสุดท้ายก่อนส่ง: แยกเลขท้ายรหัสซ้ำทั้งข้อความอีกครั้ง
                // เผื่อปุ่มจากทางอื่นปนเข้ามาในแถวเดียวกัน
                await panelDedupeReady;
                if (panelDedupeApi?.uniqueComponentCustomIds) {
                    components = panelDedupeApi.uniqueComponentCustomIds({ components }).components;
                }
                const droppedButtonsTh = droppedButtons
                    ? `มีปุ่มใช้ไม่ได้โดนตัดออก ${droppedButtons} ปุ่ม เช็กลิงก์หรือยศของปุ่มในการ์ดแล้วส่งใหม่ได้`
                    : '';

                const cleanEditId = String(msg.editMessageId || '').replace(/[^0-9]/g, '');
                if (/^\d{15,22}$/.test(cleanEditId)) {
                    const existingMsg = await ch.messages.fetch(cleanEditId).catch(() => null);
                    if (!existingMsg) return replyRpc(false, {}, 'ไม่พบข้อความเดิมในห้องนี้ (อาจถูกลบไปแล้ว)');
                    // attachments ว่าง = ทิ้งไฟล์แนบเดิม ไฟล์แบนเนอร์ใหม่แทนที่
                    const edited = await existingMsg.edit({
                        embeds: builtEmbeds, components, files: embedFiles, attachments: []
                    });
                    return replyRpc(true, {
                        channelName: ch.name, messageId: edited.id, edited: true,
                        imageAttached, imageFallbackTh, droppedButtons, droppedButtonsTh
                    });
                }

                const sent = await ch.send({ embeds: builtEmbeds, components, files: embedFiles });
                return replyRpc(true, {
                    channelName: ch.name, messageId: sent.id, edited: false,
                    imageAttached, imageFallbackTh, droppedButtons, droppedButtonsTh
                });
            } catch (err) {
                console.error('send_studio_embed', err.message);
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'ensure_admin_alert_channel') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const alert = await ensureAdminAlertChannel(guild, { reason: String(msg.reason || 'host') });
                return replyRpc(true, {
                    channelId: alert.channelId, channelName: alert.channelName,
                    created: alert.created, source: alert.source, saved: alert.saved
                });
            } catch (err) {
                console.error('ensure_admin_alert_channel', err.message);
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'send_role_shop_panel') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const ch = await guild.channels.fetch(msg.channelId).catch(() => null);
                if (!ch || !ch.isTextBased()) return replyRpc(false, {}, 'ไม่พบห้องแชทปลายทางในเซิร์ฟเวอร์นี้');
                // ตัดยศสิทธิ์ผู้ดูแลออกจากแผงขายก่อนโพสต์เสมอ
                const settings = msg.settings || loadGuildSettings(guild.id);
                const { safeItems, blockedItems } = await partitionRoleShopItems(guild, settings.roleShopItems);
                if (blockedItems.length) {
                    console.warn(`⛔ ตัดยศอันตรายออกจากแผงร้านยศ ${blockedItems.length} รายการ: ${blockedItems.map(b => b.reason).join(' | ')}`);
                }
                const panel = await postOrUpdateRoleShopPanel(ch, guild.id, roleShopPanelSettings(settings, { safeItems, blockedItems }), { returnResult: true });
                // ส่งแผงร้านครั้งแรกต้องมีห้องแจ้งเตือนยอดขายพร้อมเลย ไม่รอขายก่อน
                const alert = await ensureAdminAlertChannel(guild, { reason: 'shop-panel' }).catch(() => null);
                return replyRpc(true, {
                    channelId: ch.id, channelName: ch.name, messageId: panel.messageId,
                    panelChannelIds: loadRoleShopPanelRegistry(guild.id).map(e => e.channelId),
                    adminAlertChannelId: alert?.channelId || '',
                    blockedRoleShopItems: blockedItems.length
                });
            } catch (err) {
                console.error('send_role_shop_panel', err.message);
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'refresh_role_shop_panel') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                // ใช้ค่าที่เว็บเพิ่งบันทึกส่งมา แผงจะได้ตรงยศชุดใหม่ทันที
                const settings = msg.settings || loadGuildSettings(guild.id);
                const result = await refreshRoleShopPanel(guild, settings);
                return replyRpc(true, result);
            } catch (err) {
                console.error('refresh_role_shop_panel', err.message);
                return replyRpc(false, {}, err.message);
            }
        }
    });

    return client;
}

// ล็อกอินค้างต้องไม่เงียบตลอดไป: เกิน 45 วินาทีถือว่าพัง ปิดตัวเชื่อม
// ทิ้งจริง (ไม่ปล่อยเว็บซ็อกเก็ตค้างแย่งล็อกอินรอบถัดไป) แล้วบอกสาเหตุ
// ให้โฮสต์ทุกครั้ง สถานะบนเว็บจะได้โชว์ว่าติดอะไร ไม่วนรอเงียบ ๆ
// กุญแจใช้ไม่ได้อย่างเดียวที่หยุดวน รอคนแก้ในที่เก็บลับก่อนกดลองใหม่
function loginWithTimeout(client, ms = 45000) {
    return Promise.race([
        client.login(token),
        new Promise((_, reject) => {
            const timer = setTimeout(() => reject(new Error('เชื่อมต่อ Discord ค้างเกิน 45 วินาที')), ms);
            timer.unref?.();
        })
    ]);
}

async function reportLoginFailure(err, client) {
    let classified = null;
    try {
        const mod = await import('../lib/botLogin.js');
        classified = mod.classifyBotLoginError(err);
    } catch {}
    if (!classified) {
        classified = {
            kind: 'unknown', fatal: false,
            messageTh: `บอทล็อกอินไม่สำเร็จ (${String(err?.message || err).slice(0, 160)}) จะลองใหม่ให้เอง`
        };
    }
    console.error('Discord login error:', String(err?.message || err));
    if (typeof process.send === 'function') {
        try {
            process.send({
                type: 'login_failed',
                kind: classified.kind,
                fatal: classified.fatal,
                messageTh: classified.messageTh
            });
        } catch {}
    }
    try { await client?.destroy(); } catch {}
    // รหัสออก 2 = ลองซ้ำเองไม่ช่วย โฮสต์หยุดวนรอคนแก้
    // รหัสออก 1 = ชั่วคราว โฮสต์เว้นระยะแล้วเชื่อมใหม่เอง
    setTimeout(() => process.exit(classified.fatal ? 2 : 1), 300);
}

async function classifyLoginError(err) {
    try {
        const mod = await import('../lib/botLogin.js');
        return mod.classifyBotLoginError(err);
    } catch {
        return { kind: 'unknown', fatal: false, messageTh: '' };
    }
}

async function tryLoginOnce() {
    let client = buildClient(true);
    try {
        await loginWithTimeout(client);
        return { client };
    } catch (err) {
        const classified = await classifyLoginError(err);
        if (classified.kind !== 'intents') return { client, err, classified };
        console.warn('⚠️ สวิตช์สิทธิ์อ่านสมาชิก/ข้อความยังไม่เปิดใน Discord Developer Portal — สลับเป็นโหมดพื้นฐาน ปุ่มและคำสั่งใช้ได้ก่อน...');
        try { await client.destroy(); } catch {}
        client = buildClient(false);
        try {
            await loginWithTimeout(client);
            console.warn('เชื่อมต่อโหมดพื้นฐานสำเร็จ เปิดสวิตช์ Server Members กับ Message Content ใน Discord Developer Portal แล้วกดลองเชื่อมใหม่เพื่อใช้ครบทุกอย่าง');
            return { client };
        } catch (retryErr) {
            return { client, err: retryErr, classified: await classifyLoginError(retryErr) };
        }
    }
}

(async () => {
    for (let index = 0; index < tokenCandidates.length; index += 1) {
        token = tokenCandidates[index];
        const result = await tryLoginOnce();
        if (!result.err) return;
        const hasFallback = index + 1 < tokenCandidates.length;
        if (result.classified?.kind === 'token' && hasFallback) {
            console.warn('กุญแจตัวหลักใช้ไม่ได้ ลองกุญแจสำรองจากไฟล์ตั้งค่าเดิมให้ครั้งเดียว ถ้าติดให้ย้ายค่านั้นไปไว้ในที่เก็บลับแทน');
            try { await result.client?.destroy(); } catch {}
            continue;
        }
        await reportLoginFailure(result.err, result.client);
        return;
    }
})();
