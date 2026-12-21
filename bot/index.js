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
    AttachmentBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle
} = require('discord.js');
const config = require('./config.json');
const Shop = require('./XM_SYSTEM/Shop');
const Stock = require('./XM_SYSTEM/Stock');
const Wallet = require('./XM_SYSTEM/Wallet');
const Admin = require('./XM_SYSTEM/Admin');
const RoleShop = require('./XM_SYSTEM/RoleShop');
const CatCards = require('./XM_SYSTEM/CatCards');
const DiscordStoreV2 = require('./XM_SYSTEM/DiscordStoreV2');
const TestMode = require('./XM_SYSTEM/TestMode');
const CatActivity = require('./XM_SYSTEM/CatActivity');
const { HomePanel, resolveImageUrl } = require('./XM_EM/XM_HoMe');
const { GetApiBalance } = require('./XM_API/XM_Balance');
// meovv AI: บอทไม่เรียกโมเดลเองและไม่ถือ API key — ส่ง host RPC
// meovv_ai_chat / meovv_ai_image / meovv_ai_quota ไปให้โฮสต์ (lib/botManager.js)
// ใช้แกนเดียวกับเว็บ (lib/meovvAi.js + aiRouter + โควตา guild) identity คือ
// Discord user id เดียวกับเว็บ ตัวเลือก persona/model ด้านล่างต้องตรงกับ
// MEOVV_AI_PERSONAS / MEOVV_AI_MODELS ใน lib/meovvAi.js (มีเทสต์คุมไว้)

const BLUEPRINT_PATH = path.join(__dirname, 'XM_DATA', 'blueprint.json');
const GUILD_SETTINGS_PATH = path.join(__dirname, 'XM_DATA', 'guild_settings.json');
const pendingHostRpc = new Map();
const autoModSpamTracker = new Map();
const autoReplyCooldown = new Map();
const guildInvitesCache = new Map();

let automodApi = null;
let engagementApi = null;
let polishApi = null;
let controlPanelApi = null;
let autoSetupApi = null;
import('../lib/automod.js').then(m => { automodApi = m; }).catch(() => {});
import('../lib/engagement.js').then(m => { engagementApi = m; }).catch(() => {});
import('../lib/discordPolish.js').then(m => { polishApi = m; }).catch(() => {});
const controlPanelReady = import('../lib/controlPanel.js').then(m => { controlPanelApi = m; return m; }).catch(() => null);
const autoSetupReady = import('../lib/autoSetup.js').then(m => { autoSetupApi = m; return m; }).catch(() => null);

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

// กรองรายการร้านยศให้เหลือเฉพาะยศที่ขายได้ (ไม่ใช่ยศสิทธิ์ผู้ดูแล)
// คืน { safeItems, blockedItems } โดย blockedItems มีเหตุผลกำกับ
async function partitionRoleShopItems(guild, items) {
    const safeItems = [];
    const blockedItems = [];
    for (const item of (Array.isArray(items) ? items : [])) {
        const roleId = String(item?.roleId || '').trim();
        const role = /^\d{15,22}$/.test(roleId)
            ? (guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null))
            : null;
        if (!role) {
            blockedItems.push({ item, reason: 'ไม่พบยศนี้ในเซิร์ฟเวอร์' });
            continue;
        }
        const guard = await checkGrantableRole(role, guild.id);
        if (!guard.ok) blockedItems.push({ item, reason: guard.reason });
        else safeItems.push(item);
    }
    return { safeItems, blockedItems };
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

// --- meovv AI (/ai) ตัวช่วยแสดงผล ---
function meovvAiQuotaFooter(quota) {
    if (!quota) return 'meovv AI • บัญชี Discord เดียวกับเว็บ';
    return `แพ็ก ${quota.planName} • คงเหลือ ${Number(quota.remainingTokens || 0).toLocaleString()} / ${Number(quota.monthlyTokenLimit || 0).toLocaleString()} โทเคน`;
}

function meovvAiErrorEmbed(guildId, res, fallbackTitle = 'meovv AI ใช้ไม่ได้ชั่วคราว') {
    const quotaFull = res?.code === 'quota_exhausted';
    return new EmbedBuilder()
        .setColor(0xef4444)
        .setTitle(quotaFull ? 'โควตา meovv AI ประจำเซิร์ฟเวอร์เต็มแล้ว' : `🐱 ${fallbackTitle}`)
        .setDescription(String(res?.error || 'ลองใหม่อีกครั้งในอีกสักครู่').slice(0, 3900))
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

function loadGuildSettings(guildId) {
    try {
        if (fs.existsSync(GUILD_SETTINGS_PATH)) {
            const all = JSON.parse(fs.readFileSync(GUILD_SETTINGS_PATH, 'utf8'));
            if (all && all[guildId]) return all[guildId];
        }
    } catch {}
    return {};
}

async function autoBuildFromBlueprint(guild, bp, onProgress = () => {}) {
    const roleMap = new Map();
    const totalRoles = (bp.roles || []).length;
    const totalCats = (bp.cats || []).length;
    const totalSteps = totalRoles + totalCats + 1;
    let step = 0;

    let createdRoles = 0;
    let createdCats = 0;
    let createdChannels = 0;
    const createdItems = [];

    for (const r of (bp.roles || [])) {
        step++;
        const perms = r.perm === 'admin'
            ? [PermissionFlagsBits.Administrator]
            : r.perm === 'staff'
                ? [PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ModerateMembers]
                : [];
        const colorNum = /^#[0-9a-fA-F]{6}$/.test(String(r.color || '')) ? parseInt(r.color.slice(1), 16) : 0xe12d84;
        const existing = guild.roles.cache.find(x => x.name === r.name);
        const created = existing || await guild.roles.create({
            name: r.name,
            color: colorNum,
            permissions: perms,
            hoist: r.perm !== 'member'
        });
        if (!existing) {
            createdRoles++;
            createdItems.push({ id: created.id, kind: 'role', name: created.name, parentId: null });
        }
        roleMap.set(r.name, created);
        onProgress(step, totalSteps, `ยศ: ${r.name} ${existing ? '(มีอยู่แล้ว)' : '(สร้างใหม่)'}`);
    }

    const memberRole = guild.roles.cache.find(x => x.name.toLowerCase().includes('member')) || [...roleMap.values()].find(Boolean);
    const staffRole = [...roleMap.values()].find(x => x.permissions.has(PermissionFlagsBits.ManageMessages));

    for (const cat of (bp.cats || [])) {
        step++;
        const parent = await guild.channels.create({ name: cat.name, type: ChannelType.GuildCategory });
        createdCats++;
        createdItems.push({ id: parent.id, kind: 'category', name: parent.name, parentId: null });
        onProgress(step, totalSteps, `หมวดหมู่: ${cat.name}`);
        for (const ch of (cat.chs || [])) {
            const ov = [];
            if (ch.access === 'member' && memberRole) {
                ov.push({ id: guild.id, deny: [PermissionFlagsBits.ViewChannel] }, { id: memberRole.id, allow: [PermissionFlagsBits.ViewChannel] });
            }
            if (ch.access === 'staff') {
                ov.push({ id: guild.id, deny: [PermissionFlagsBits.ViewChannel] });
                if (staffRole) ov.push({ id: staffRole.id, allow: [PermissionFlagsBits.ViewChannel] });
            }
            const createdCh = await guild.channels.create({
                name: ch.name,
                type: ch.type === 'voice' ? ChannelType.GuildVoice : ChannelType.GuildText,
                parent: parent.id,
                permissionOverwrites: ov,
                ...(ch.type !== 'voice' && ch.topic ? { topic: String(ch.topic).slice(0, 200) } : {})
            });
            createdChannels++;
            createdItems.push({ id: createdCh.id, kind: 'channel', name: createdCh.name, parentId: parent.id });
            if (ch.type !== 'voice' && ch.tag === 'verify') {
                await createdCh.send({
                    embeds: [new EmbedBuilder()
                        .setColor(bp.themeColor || '#e12d84')
                        .setTitle('🛡️ ยืนยันตัวตนเข้าเซิร์ฟเวอร์')
                        .setDescription('กดปุ่มด้านล่างเพื่อรับยศสมาชิกและเข้าใช้งานห้องต่างๆ ของเซิร์ฟเวอร์')],
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('meovv_verify').setLabel('✅ ยืนยันตัวตน').setStyle(ButtonStyle.Success)
                    )]
                }).catch(() => null);
            }
            if (ch.type !== 'voice' && ch.tag === 'ticket') {
                await createdCh.send({
                    embeds: [new EmbedBuilder()
                        .setColor(bp.themeColor || '#e12d84')
                        .setTitle('🎫 เปิด Ticket ติดต่อทีมงาน / แจ้งโอนเงิน')
                        .setDescription('กดปุ่มด้านล่างเพื่อสร้างห้องแชทส่วนตัวคุยกับแอดมินได้เลยครับ')],
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('meovv_ticket_open:ติดต่อสอบถาม').setLabel('🎫 เปิด Ticket').setStyle(ButtonStyle.Primary)
                    )]
                }).catch(() => null);
            }
        }
    }

    onProgress(totalSteps, totalSteps, `สร้างสำเร็จ (${createdCats} หมวด, ${createdChannels} ห้อง, ${createdRoles} ยศใหม่)`);
    return { createdCats, createdChannels, createdRoles, createdItems };
}

function buildWelcomePayload(memberOrUser, guild, settings) {
    const template = String(settings.welcomeMessage || 'สวัสดี {user} ยินดีต้อนรับสู่ {server} (สมาชิกคนที่ #{memberCount})');
    const desc = template
        .replace(/\{user\}/gi, `<@${memberOrUser.id}>`)
        .replace(/\{username\}/gi, memberOrUser.username || 'สมาชิกใหม่')
        .replace(/\{server\}/gi, guild.name || 'Discord Server')
        .replace(/\{memberCount\}/gi, String(guild.memberCount || 1));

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
    const img = resolveImageUrl(settings.welcomeImage || config.HomeImage);
    if (img) eb.setImage(img);
    return { embeds: [eb] };
}

function getGuildEmbedColor(guildId) {
    const s = guildId ? loadGuildSettings(guildId) : {};
    return /^#[0-9a-fA-F]{6}$/.test(String(s.embedColor || '')) ? s.embedColor : (config.Color || '#e12d84');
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
                        if (!themeRole.editable) throw new Error('ยศ meovv Theme อยู่สูงกว่ายศของบอท กรุณาย้ายยศบอทขึ้นเหนือกว่า');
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

const token = (process.env.DISCORD_BOT_TOKEN || '').trim() || (config.TokenBot && !String(config.TokenBot).includes('ใส่โทเคน') ? String(config.TokenBot).trim() : '');
if (!token) {
    console.error('ไม่พบ DISCORD_BOT_TOKEN — กรุณาตั้งค่าใน Secrets / .env ก่อนเริ่มบอท');
    process.exit(1);
}

const commands = [
    new SlashCommandBuilder().setName('meovv').setDescription('เปิดเว็บ meovv Discord Studio, หน้าร้าน /store และเชิญบอท'),
    new SlashCommandBuilder().setName('stock').setDescription('เปิดคลังสต็อกดิจิทัล & บริการ Discord ในแชทนี้'),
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
    new SlashCommandBuilder().setName('check').setDescription('ตรวจสอบ (แอดมิน)')
        .addSubcommandGroup(g => g.setName('money').setDescription('เงิน')
            .addSubcommand(s => s.setName('api').setDescription('เช็คเงิน API คงเหลือ')))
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
        return { ok: false, deleted: false, deleteError: 'ห้องนี้ไม่ใช่ห้อง Ticket จึงปิด/ลบผ่านระบบ Ticket ไม่ได้', transcript: [], transcriptCount: 0, closedBy: actorTag };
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
                    .setDescription(`ห้อง Ticket ของคุณถูกปิดเรียบร้อยโดย **${actorTag}**\nแนบไฟล์บันทึกแชททั้งหมด (${transcript.length} ข้อความ) ไว้ด้านล่างแล้วครับ`)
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

    await ch.send(`🔒 บันทึกประวัติแชท (${transcript.length} ข้อความ) เรียบร้อยแล้ว — ห้องจะถูกลบอัตโนมัติใน 1.5 วินาที...`).catch(() => null);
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
    const intents = withMembersIntent
        ? [
            GatewayIntentBits.Guilds,
            GatewayIntentBits.GuildMembers,
            GatewayIntentBits.GuildMessages,
            GatewayIntentBits.MessageContent,
            GatewayIntentBits.GuildInvites
        ]
        : [GatewayIntentBits.Guilds];

    const client = new Client({ intents });

    function emitGuildsUpdate() {
        if (typeof process.send !== 'function' || !client.isReady()) return;
        process.send({
            type: 'guilds_update',
            guilds: [...client.guilds.cache.values()].map(g => ({ id: g.id, name: g.name }))
        });
    }

    client.once('ready', async () => {
        await client.application.commands.set(commands).catch(err => console.error('Register commands', err.message));
        console.log(`✅ ${client.user.tag} พร้อมใช้งาน${withMembersIntent ? ' (Full Intents: Members, Messages, Invites)' : ' (Standard Intents)'}`);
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
                membersIntent: withMembersIntent,
                guilds: [...client.guilds.cache.values()].map(g => ({ id: g.id, name: g.name }))
            });
        }
        Shop.Reconcile(client);
        setInterval(() => Shop.Reconcile(client), 60000);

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
        autoSetupGuild(g, 'shop').catch(err => console.error('[autoSetup]', g.id, err.message));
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
                                        { name: 'การดำเนินการ', value: `**${settings.automod.antiRaidAction === 'kick' ? 'เตะออกอัตโนมัติ' : 'แจ้งเตือนให้ทีมงานตรวจสอบ'}**`, inline: false }
                                    )
                                    .setTimestamp()]
                            }).catch(() => null);
                        }
                    }
                    if (settings.automod.antiRaidAction === 'kick') {
                        await member.send(`🛡️ บัญชีของคุณเพิ่งสร้างใหม่ (${raidCheck.ageDays} วัน) จึงยังไม่ผ่านเงื่อนไข Anti-Raid ของเซิร์ฟเวอร์ **${member.guild.name}**`).catch(() => null);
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
                const ch = await member.guild.channels.fetch(settings.welcomeChannelId).catch(() => null);
                if (ch && ch.isTextBased()) {
                    await ch.send(buildWelcomePayload(member.user, member.guild, settings)).catch(() => null);
                }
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
                                .setDescription(`<@${msg.author.id}> สะสม **${r.xp} XP** แล้ว!${grantedRoleNames.length ? `\n🎖️ ได้รับยศรางวัล: **${grantedRoleNames.join(', ')}**` : ''}`)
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

    // แผงควบคุมเป็นทางหลัก คำสั่ง slash เป็นแค่ทางลัดเปิดแผงเดียวกัน
    // ทุกแผงมีปุ่มกลับไปแผงหลัก สถานะปัจจุบันโชว์ในแผงเสมอ ไม่ทำงานเงียบ ๆ
    function canManageGuildPanel(interaction) {
        return Admin.isAdmin(interaction.user.id)
            || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
            || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    }


    async function controlPanelPayload(interaction, systemId = '') {
        await controlPanelReady;
        const settings = loadGuildSettings(interaction.guildId);
        const opts = {
            guildName: interaction.guild?.name || '', ownerId: interaction.user.id,
            settings, extras: { productCount: Array.isArray(settings.roleShopItems) ? settings.roleShopItems.length : 0 },
            isAdmin: canManageGuildPanel(interaction),
            webUrl: /^https:\/\//i.test(process.env.WEB_URL || '') ? process.env.WEB_URL : ''
        };
        return systemId && controlPanelApi
            ? controlPanelApi.buildSystemPanelPayload({ systemId, ...opts })
            : controlPanelApi?.buildControlPanelPayload(opts);
    }

    async function updateControlPanel(interaction, systemId = '') {
        const payload = await controlPanelPayload(interaction, systemId);
        return interaction.update(controlPanelApi.panelUpdatePayload(payload));
    }

    async function postPanelIfMissing(channel, marker, payload) {
        if (!channel?.isTextBased()) return false;
        const recent = await channel.messages.fetch({ limit: 30 }).catch(() => null);
        const found = recent && [...recent.values()].some(m => m.author?.id === client.user.id
            && JSON.stringify(m.components || []).includes(marker));
        if (found) return false;
        await channel.send(payload);
        return true;
    }

    async function autoSetupGuild(guild, templateId = 'shop') {
        await Promise.all([controlPanelReady, autoSetupReady]);
        if (!guild || !autoSetupApi) throw new Error('ระบบตั้งค่าอัตโนมัติยังโหลดไม่เสร็จ');
        const tpl = autoSetupApi.SETUP_TEMPLATES[templateId] || autoSetupApi.SETUP_TEMPLATES.shop;
        const settings = loadGuildSettings(guild.id);
        const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
        if (!me?.permissions?.has(PermissionFlagsBits.ManageChannels) || !me.permissions.has(PermissionFlagsBits.ManageRoles)) {
            throw new Error('บอทไม่มีสิทธิ์สร้างห้องหรือยศ เจ้าของต้องให้สิทธิ์ Manage Channels และ Manage Roles แล้วกดลองใหม่');
        }
        const findRole = (id, name) => guild.roles.cache.get(id) || guild.roles.cache.find(r => r.name === name && !r.managed);
        const makeRole = async (id, name, color, perms) => findRole(id, name) || guild.roles.create({ name, color, permissions: perms, reason: 'meovv ตั้งค่าอัตโนมัติ' });
        const memberRole = await makeRole(settings.autoRoleId, tpl.memberRole, 0x94a3b8, []);
        const customerRole = await makeRole('', tpl.customerRole, 0x22c55e, []);
        const staffRole = await makeRole(settings.staffRoleId, tpl.staffRole, 0xf59e0b,
            [PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ModerateMembers]);
        const rooms = {};
        for (const [key, name, visibility, topic] of tpl.rooms) {
            const marker = `meovv:auto:${key}`;
            let room = guild.channels.cache.find(c => c.type === ChannelType.GuildText && String(c.topic || '').includes(marker))
                || guild.channels.cache.find(c => c.type === ChannelType.GuildText && c.name === name);
            if (!room) {
                const overwrites = visibility === 'staff'
                    ? [{ id: guild.id, deny: [PermissionFlagsBits.ViewChannel] }, { id: staffRole.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }]
                    : visibility === 'member'
                        ? [{ id: guild.id, deny: [PermissionFlagsBits.ViewChannel] }, { id: memberRole.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }, { id: staffRole.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }]
                        : [];
                room = await guild.channels.create({ name, type: ChannelType.GuildText, topic: `${topic} · ${marker}`, permissionOverwrites: overwrites, reason: 'meovv ตั้งค่าอัตโนมัติ' });
            }
            rooms[key] = room;
        }
        let ticketCategory = guild.channels.cache.get(settings.ticketCategoryId);
        if (!ticketCategory || ticketCategory.type !== ChannelType.GuildCategory) {
            ticketCategory = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name === '🎫・ห้องตั๋ว')
                || await guild.channels.create({ name: '🎫・ห้องตั๋ว', type: ChannelType.GuildCategory, reason: 'meovv ตั้งค่าอัตโนมัติ' });
        }
        const patch = {
            autoRoleId: memberRole.id, staffRoleId: staffRole.id,
            welcomeChannelId: rooms.welcome.id, welcomeEnabled: true,
            ticketCategoryId: ticketCategory.id, ticketLogChannelId: rooms.alerts.id,
            paymentLogChannelId: rooms.alerts.id,
            automod: { ...(settings.automod || {}), enabled: true, antiInvite: true, antiSpam: true, antiRaid: true, minAccountAgeDays: 1, antiRaidAction: 'log', logChannelId: rooms.alerts.id }
        };
        const rpc = await callHostRpc('save_guild_settings_ipc', { guildId: guild.id, patch });
        if (!rpc?.ok) throw new Error(rpc?.error || 'บันทึกค่าตั้งค่าอัตโนมัติไม่สำเร็จ');
        const nextSettings = rpc.settings || { ...settings, ...patch };
        await postPanelIfMissing(rooms.verify, 'meovv_verify', {
            embeds: [new EmbedBuilder().setColor(0xe12d84).setTitle('🛡️ ยืนยันตัวตน').setDescription('กดปุ่มเดียว รับยศสมาชิกและเข้าห้องต่าง ๆ ได้เลย')],
            components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`meovv_verify:${memberRole.id}`).setLabel('ยืนยันตัวตน').setEmoji('✅').setStyle(ButtonStyle.Success))]
        });
        if (rooms.shop) {
            const { safeItems } = await partitionRoleShopItems(guild, nextSettings.roleShopItems);
            await postPanelIfMissing(rooms.shop, 'role_shop', RoleShop.RoleShopPanel(guild.id, { ...nextSettings, roleShopItems: safeItems }));
        }
        await postPanelIfMissing(rooms.ticket, 'meovv_ticket_open', {
            embeds: [new EmbedBuilder().setColor(0xe12d84).setTitle('🎫 ติดต่อทีมงาน').setDescription('กดปุ่มเดียว เปิดห้องคุยส่วนตัวกับทีมงาน')],
            components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('meovv_ticket_open:ติดต่อสอบถาม').setLabel('เปิดตั๋ว').setEmoji('🎫').setStyle(ButtonStyle.Primary))]
        });
        if (rooms.cards) await postPanelIfMissing(rooms.cards, 'cc_open', {
            embeds: [new EmbedBuilder().setColor(0xe12d84).setTitle('🐾 การ์ดลูมาดริฟต์').setDescription('กดปุ่มเปิดซอง รับเหรียญ และสะสมการ์ดต้นฉบับ')],
            components: [new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('cc_open').setLabel('เปิดซอง').setEmoji('🐾').setStyle(ButtonStyle.Primary),
                new ButtonBuilder().setCustomId('cc_daily').setLabel('รับเหรียญวันนี้').setEmoji('🎁').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('cc_coins').setLabel('เช็กเหรียญ').setEmoji('👛').setStyle(ButtonStyle.Secondary)
            )]
        });
        const owner = await guild.fetchOwner().catch(() => null);
        const summary = `⚡ **meovv ตั้งค่าให้แล้ว (${tpl.labelTh})**\nห้อง ยศ แผงยืนยันตัวตน ร้าน ตั๋ว การ์ด และกัน raid พร้อมใช้ กดปุ่มอย่างเดียว\nเหลือเจ้าของทำเอง: กรอกเบอร์รับเงินเมื่อพร้อมขายจริง และกดให้ยศ **${staffRole.name}** กับคนที่ไว้ใจเอง`;
        const templateRow = new ActionRowBuilder().addComponents(
            ...Object.values(autoSetupApi.SETUP_TEMPLATES).map(t => new ButtonBuilder()
                .setCustomId(`cp_template:${t.id}`).setLabel(`ใช้แบบ${t.labelTh}`).setEmoji(t.emoji)
                .setStyle(t.id === tpl.id ? ButtonStyle.Success : ButtonStyle.Secondary))
        );
        await postPanelIfMissing(rooms.staff, 'cp_template:', { content: summary, components: [templateRow] });
        if (owner) await owner.send(`${summary}\nเซิร์ฟเวอร์: **${guild.name}**`).catch(() => null);
        return { template: tpl, rooms, memberRole, customerRole, staffRole, settings: nextSettings };
    }

    async function handleControlPanel(interaction) {
        const id = String(interaction.customId || '');
        if (id.startsWith('cp_template:')) {
            if (!canManageGuildPanel(interaction)) return interaction.reply({ content: 'เฉพาะแอดมินเซิร์ฟเวอร์เท่านั้น', flags: MessageFlags.Ephemeral });
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const result = await autoSetupGuild(interaction.guild, id.split(':')[1]);
            return interaction.editReply(`✅ ตั้งค่าแบบ${result.template.labelTh}ให้แล้ว ห้องและแผงพร้อมใช้ ไม่สร้างของซ้ำ`);
        }
        if (!id.startsWith('cp:') || !controlPanelApi) return false;
        if (!controlPanelApi.isOwnerAction(id, interaction.user.id)) {
            await interaction.reply({ content: 'แผงนี้เป็นของคนอื่น กดเปิดแผงของตัวเองจากปุ่มแผงหลักนะ', flags: MessageFlags.Ephemeral });
            return true;
        }
        const intent = controlPanelApi.parseIntent(id);
        if (!intent) return true;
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
        if (intent.kind === 'setup') {
            await interaction.deferUpdate();
            const result = await autoSetupGuild(interaction.guild, 'shop');
            await interaction.followUp({ content: `✅ ตั้งค่าทั้งหมดแบบ${result.template.labelTh}ให้แล้ว เหลือกรอกเบอร์รับเงินกับให้ยศทีมงานเอง`, flags: MessageFlags.Ephemeral });
            return true;
        }
        const key = `${intent.systemId}.${intent.actionId}`;
        const replyPanel = async systemId => updateControlPanel(interaction, systemId);
        if (key === 'settings.auto_setup') {
            await interaction.deferUpdate();
            await autoSetupGuild(interaction.guild, 'shop');
            await interaction.followUp({ content: '✅ ตั้งค่าทั้งหมดให้แล้ว', flags: MessageFlags.Ephemeral });
        } else if (key.startsWith('guard.preset_') || key === 'guard.turn_off') {
            const preset = key.split('_').pop();
            const settings = loadGuildSettings(interaction.guildId);
            const patch = key === 'guard.turn_off'
                ? { automod: { ...(settings.automod || {}), enabled: false, antiRaid: false } }
                : { automod: { ...(settings.automod || {}), ...controlPanelApi.guardPresetPatch(preset, settings.automod?.logChannelId)?.automod } };
            await callHostRpc('save_guild_settings_ipc', { guildId: interaction.guildId, patch });
            await replyPanel('guard');
        } else if (key === 'shop.post_panel' || key === 'verify.post_panel' || key === 'ticket.post_panel') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            await autoSetupGuild(interaction.guild, 'shop');
            await interaction.editReply('✅ วางแผงที่ขาดให้แล้ว ไม่สร้างห้องหรือแผงซ้ำ');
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
            await interaction.reply({ content: 'กดปุ่มเปิดตั๋วด้านล่างได้เลย', components: [new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('meovv_ticket_open:ติดต่อสอบถาม').setLabel('เปิดตั๋ว').setEmoji('🎫').setStyle(ButtonStyle.Primary))], flags: MessageFlags.Ephemeral });
        } else if (key.startsWith('cat.')) {
            const map = { 'cat.open_pack': 'cc_open', 'cat.daily': 'cc_daily', 'cat.coins': 'cc_coins', 'cat.collection': 'cc_collection', 'cat.top': 'cc_top' };
            await interaction.reply({ content: 'กดปุ่มการ์ดด้านล่างได้เลย', components: [new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`${map[key]}:${interaction.user.id}`).setLabel('ทำต่อ').setEmoji('🐾').setStyle(ButtonStyle.Primary))], flags: MessageFlags.Ephemeral });
        } else if (key === 'shop.open_catalog' || key === 'shop.my_balance') {
            await interaction.reply({ content: 'กดปุ่มร้านด้านล่างได้เลย', components: [new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(key === 'shop.my_balance' ? 'meovv_guild_bal' : 'meovv_test_panel').setLabel(key === 'shop.my_balance' ? 'เช็กเงิน' : 'เปิดร้าน').setStyle(ButtonStyle.Primary))], flags: MessageFlags.Ephemeral });
        } else {
            await replyPanel(intent.systemId);
        }
        return true;
    }

    function mainPanelPayload(guildId) {
        return {
            embeds: [new EmbedBuilder()
                .setColor(getGuildEmbedColor(guildId))
                .setTitle('🐱 แผงควบคุม meovv')
                .setDescription('กดเลือกได้เลย ไม่ต้องพิมพ์คำสั่งค่ะ')],
            components: [new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('meovv_ar:open').setLabel('กัน raid / ออโต้มอด').setEmoji('🛡️').setStyle(ButtonStyle.Primary),
                new ButtonBuilder().setCustomId('meovv_faq_menu').setLabel('ถาม-ตอบ').setEmoji('📘').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('xm_balance').setLabel('เช็คเงิน').setEmoji('👛').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('meovv_autobuild').setLabel('สร้างเซิร์ฟ').setEmoji('⚡').setStyle(ButtonStyle.Success)
            )]
        };
    }

    function antiRaidPanelPayload(guildId, automodInput) {
        const am = automodInput && typeof automodInput === 'object' ? automodInput : {};
        const state = (on) => on ? '✅ เปิด' : '⏸️ ปิด';
        const minDays = Math.max(0, Math.floor(Number(am.minAccountAgeDays) || 0));
        const kickNew = am.antiRaidAction === 'kick';
        const logId = String(am.logChannelId || '').trim();
        const toggleBtn = (action, label, on) => new ButtonBuilder()
            .setCustomId(`meovv_ar:${action}`)
            .setLabel(`${label}: ${on ? 'เปิด' : 'ปิด'}`)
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
                ].join('\n'))],
            components: [
                new ActionRowBuilder().addComponents(
                    toggleBtn('toggle_enabled', 'ออโต้มอด', Boolean(am.enabled)),
                    toggleBtn('toggle_invite', 'กันลิงก์เชิญ', Boolean(am.antiInvite)),
                    toggleBtn('toggle_spam', 'กันสแปม', Boolean(am.antiSpam)),
                    toggleBtn('toggle_new_account', 'กันบัญชีใหม่', Boolean(am.antiRaid))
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
            const webUrl = (process.env.WEB_URL || '').trim().replace(/\/+$/, '');
            const guildColor = getGuildEmbedColor(interaction.guildId);
            const embed = new EmbedBuilder()
                .setColor(guildColor)
                .setTitle('✨ meovv — Discord Studio & Web Store')
                .setDescription('ออกแบบโครงสร้างเซิร์ฟเวอร์ การ์ดประกาศ แบนเนอร์ คลังสินค้าดิจิทัล และตั้งค่าบอทเฉพาะเซิร์ฟเวอร์ได้ในที่เดียว');
            const imgUrl = resolveImageUrl(config.HomeImage);
            if (imgUrl) embed.setImage(imgUrl);

            const row = new ActionRowBuilder();
            if (/^https?:\/\//i.test(webUrl)) {
                row.addComponents(
                    new ButtonBuilder().setLabel('Discord Studio').setEmoji('🎨').setStyle(ButtonStyle.Link).setURL(webUrl),
                    new ButtonBuilder().setLabel('หน้าร้าน /store').setEmoji('🛍️').setStyle(ButtonStyle.Link).setURL(`${webUrl}/store`),
                    new ButtonBuilder().setLabel('เชิญบอท').setEmoji('🤖').setStyle(ButtonStyle.Link).setURL(`${webUrl}/invite`)
                );
            }
            row.addComponents(new ButtonBuilder().setCustomId('xm_balance').setLabel('เช็คเงิน').setEmoji('👛').setStyle(ButtonStyle.Secondary));
            if (row.components.length < 5) {
                row.addComponents(new ButtonBuilder().setCustomId('meovv_faq_menu').setLabel('ถาม-ตอบ').setEmoji('📘').setStyle(ButtonStyle.Secondary));
            }
            const rows = [row];
            if (canManageGuildPanel(interaction)) {
                rows.push(new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('meovv_panel_main').setLabel('แผงควบคุม').setEmoji('🎛️').setStyle(ButtonStyle.Primary),
                    new ButtonBuilder().setCustomId('meovv_ar:open').setLabel('กัน raid / ออโต้มอด').setEmoji('🛡️').setStyle(ButtonStyle.Secondary)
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
            return interaction.reply({ ...Stock.StockPanel(getGuildEmbedColor(interaction.guildId)), flags });
        }

        if (interaction.commandName === 'role_shop') {
            const canManage = Admin.isAdmin(interaction.user.id)
                || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
                || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
            if (!canManage) {
                return interaction.reply({ content: '```❌ เฉพาะแอดมินหรือผู้มีสิทธิ์ Manage Server เท่านั้น```', flags });
            }
            const shopSettings = loadGuildSettings(interaction.guildId);
            const { safeItems, blockedItems } = await partitionRoleShopItems(interaction.guild, shopSettings.roleShopItems);
            await interaction.channel.send(RoleShop.RoleShopPanel(interaction.guildId, { ...shopSettings, roleShopItems: safeItems }));
            return interaction.reply({
                content: blockedItems.length
                    ? `✅ ส่งแผงขายยศแล้ว แต่ตัดยศสิทธิ์ผู้ดูแลออก ${blockedItems.length} รายการ (ห้ามขายยศแอดมินเด็ดขาด)`
                    : '✅ ส่งแผงขายยศอัตโนมัติของเซิร์ฟเวอร์นี้เข้าห้องแชทแล้ว!',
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
                const webUrl = (process.env.WEB_URL || '').trim().replace(/\/+$/, '');
                const setupLink = /^https?:\/\//i.test(webUrl) ? `\n• ตั้งค่ารายการยศ & ปรับแต่งเพิ่มได้ที่: ${webUrl}/?view=security&autostart=1` : '';
                return interaction.reply({
                    content: `⚙️ **ตั้งค่าร้านขายยศของเซิร์ฟนี้**\n• เบอร์รับเงินปัจจุบัน: \`${RoleShop.maskPhone(cur.walletPhone)}\`\n• ห้องแจ้งเตือนออเดอร์: ${cur.paymentLogChannelId ? `<#${cur.paymentLogChannelId}>` : 'ยังไม่ได้ตั้ง'}\n• รายการยศที่เปิดขาย: **${Array.isArray(cur.roleShopItems) ? cur.roleShopItems.length : 0} รายการ**\n\n💡 เปลี่ยนเบอร์รับเงินได้ทันทีด้วย \`/setup_shop เบอร์รับเงิน:09xxxxxxxx\` หรือใช้คำสั่ง \`/role_shop\` เพื่อส่งแผงขายยศ${setupLink}`,
                    flags
                });
            }
            await interaction.deferReply({ flags });
            const patch = {};
            if (phoneInp !== null) patch.walletPhone = phoneInp;
            if (logCh) patch.paymentLogChannelId = logCh.id;
            const rpc = await callHostRpc('save_guild_settings_ipc', { guildId: interaction.guildId, patch });
            if (!rpc.ok) return interaction.editReply(`❌ ${rpc.error || 'บันทึกตั้งค่าไม่สำเร็จ'}`);
            const s = rpc.settings || {};
            return interaction.editReply(`✅ บันทึกตั้งค่าร้านขายยศประจำเซิร์ฟนี้แล้ว!\n• เบอร์รับเงินซองอั่งเปา: \`${RoleShop.maskPhone(s.walletPhone)}\`\n• ห้องแจ้งเตือน: ${s.paymentLogChannelId ? `<#${s.paymentLogChannelId}>` : 'ไม่ได้ตั้ง'}\n\nพิมพ์ \`/role_shop\` เพื่อส่งแผงขายยศ หรือไปเพิ่มรายการยศบนหน้าเว็บ Studio ได้ทันที`);
        }

        if (interaction.commandName === 'ticket') {
            if (!Admin.isAdmin(interaction.user.id) && !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
                return interaction.reply({ content: '```❌ เฉพาะแอดมินเท่านั้น```', flags });
            }
            const topic = interaction.options.getString('หัวข้อ') || 'ติดต่อสอบถาม';
            const ticketOptions = polishApi?.TICKET_TOPIC_OPTIONS || [
                { value: 'แจ้งโอน / ตรวจสอบยอด', label: 'แจ้งโอน / ตรวจสอบยอด', description: 'สลิปค้างตรวจ ซองอั่งเปา หรือยอดเงินไม่เข้า', emoji: '💳' },
                { value: 'เคลมประกัน / เปลี่ยนคีย์', label: 'เคลมประกัน / เปลี่ยนคีย์', description: 'แจ้งปัญหาสินค้าในระยะประกัน', emoji: '🛡️' },
                { value: 'สอบถาม / จ้างจัดเซิร์ฟ', label: 'สอบถาม / จ้างจัดเซิร์ฟ', description: 'สั่งจัดหมวดหมู่ห้อง หรือตั้งค่าระบบร้าน', emoji: '🎨' },
                { value: 'ติดต่อแอดมิน', label: 'ติดต่อแอดมิน', description: 'คุยกับทีมงานโดยตรง', emoji: '💬' }
            ];
            await interaction.channel.send({
                embeds: [new EmbedBuilder()
                    .setColor(getGuildEmbedColor(interaction.guildId))
                    .setAuthor({ name: 'SUPPORT DESK · PRIVATE TICKET' })
                    .setTitle(`🎫 ${topic}`)
                    .setDescription('เลือกหัวข้อด้านล่างเพื่อเปิดห้อง **Ticket ส่วนตัว** พูดคุยกับทีมงานได้เลยครับ\nหลังปิดห้องระบบจะบันทึกประวัติแชท (`.txt`) ส่งให้ทาง DM อัตโนมัติ')
                    .setFooter({ text: 'กรุณาเปิดครั้งละ 1 ห้องต่อ 1 หัวข้อเพื่อให้ทีมงานดูแลได้ไวที่สุด' })],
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
                )]
            });
            return interaction.reply({ content: '✅ ส่งแผงเปิด Ticket พร้อมเมนูเลือกหัวข้อแล้ว', flags });
        }

        if (interaction.commandName === 'close') {
            const ch = interaction.channel;
            const settings = loadGuildSettings(interaction.guildId);
            const isTicketChannel = Boolean(ch && (ch.name?.startsWith('ticket-') || (settings.ticketCategoryId && ch.parentId === settings.ticketCategoryId)));
            if (!isTicketChannel) {
                return interaction.reply({ content: '❌ คำสั่ง `/close` ใช้ได้เฉพาะภายในห้อง Ticket เท่านั้น', flags });
            }
            await interaction.reply({ content: '🔒 กำลังบันทึกประวัติแชทและปิดห้อง Ticket...' });
            const res = await captureAndDeleteTicketChannel(ch, interaction.user.tag || interaction.user.username, '', interaction.guildId);
            if (!res.deleted) {
                return interaction.followUp({ content: `⚠️ บันทึกแชทแล้ว แต่ลบห้องไม่สำเร็จ: ${res.deleteError || 'กรุณาให้สิทธิ์ Manage Channels แก่บอท'}`, flags }).catch(() => null);
            }
            return;
        }

        if (interaction.commandName === 'rank') {
            await interaction.deferReply({ flags });
            const target = interaction.options.getUser('สมาชิก') || interaction.user;
            const rpc = await callHostRpc('get_xp_rank_ipc', { guildId: interaction.guildId, discordUserId: target.id });
            if (!rpc.ok) return interaction.editReply('❌ ยังไม่สามารถดึงข้อมูลเลเวลได้ในขณะนี้');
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
            if (!rpc.ok) return interaction.editReply('❌ ยังไม่สามารถดึงอันดับเซิร์ฟเวอร์ได้');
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
            const conf = typeof r.confidence === 'number' ? `\n\nความมั่นใจ ${Math.round(r.confidence * 100)}%` : '';
            const cites = Array.isArray(r.citations) && r.citations.length
                ? `\nแหล่งอ้างอิง: ${r.citations.map(c => c.title || c.sourceType).join(', ')}` : '';
            return interaction.editReply({
                embeds: [new EmbedBuilder()
                    .setColor(getGuildEmbedColor(interaction.guildId))
                    .setTitle(r.handoff ? '🐱 ส่งต่อทีมงานแล้ว' : '🐱 ซัพพอร์ตร้าน')
                    .setDescription(`${String(r.answer || r.messageTh || 'ทีมงานจะช่วยตอบให้นะ').slice(0, 3500)}${conf}${cites}`)]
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
                        .setFooter({ text: 'ใช้ /ai chat คุย • /ai image สร้างรูป • บัญชีเดียวกับเว็บ' })]
                });
            }

            if (sub === 'image') {
                const prompt = interaction.options.getString('คำอธิบายรูป', true);
                const persona = interaction.options.getString('persona') || '';
                const res = await callHostRpc('meovv_ai_image', { ...identity, prompt, persona }, 120000).catch(() => null);
                if (!res?.ok) return interaction.editReply({ embeds: [meovvAiErrorEmbed(interaction.guildId, res, 'สร้างรูปไม่สำเร็จ')] });
                const attachment = await meovvAiImageAttachment(res);
                if (!attachment) {
                    return interaction.editReply({ embeds: [meovvAiErrorEmbed(interaction.guildId, { error: 'สร้างรูปสำเร็จแต่ไฟล์ใหญ่เกินส่งเข้า Discord ลองสร้างใหม่อีกครั้ง', quota: res.quota }, 'ส่งรูปไม่สำเร็จ')] });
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
            const persona = interaction.options.getString('persona') || '';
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
        return interaction.editReply(balance === null ? '``❌`` เช็คยอดไม่ได้ ตรวจสอบ ApiKey' : `\`\`💰\`\` เงิน API คงเหลือ \`\`\`${balance}\`\`\` บาท`);
    }

    async function StudioActions(interaction) {
        if (interaction.isModalSubmit() && String(interaction.customId || '').startsWith('cp_modal:')) {
            const mode = interaction.customId.split(':')[1];
            if (mode === 'phone') {
                if (!canManageGuildPanel(interaction)) return interaction.reply({ content: 'เฉพาะแอดมินเซิร์ฟเวอร์เท่านั้น', flags: MessageFlags.Ephemeral });
                const phone = interaction.fields.getTextInputValue('phone').replace(/\D/g, '');
                if (!/^0[689]\d{8}$/.test(phone)) return interaction.reply({ content: 'เบอร์ไม่ถูกต้อง กรอกเบอร์มือถือไทย 10 หลัก', flags: MessageFlags.Ephemeral });
                const rpc = await callHostRpc('save_guild_settings_ipc', { guildId: interaction.guildId, patch: { walletPhone: phone } });
                return interaction.reply({ content: rpc?.ok ? '✅ บันทึกเบอร์รับเงินแล้ว ร้านขายจริงได้เลย' : `❌ ${rpc?.error || 'บันทึกไม่สำเร็จ'}`, flags: MessageFlags.Ephemeral });
            }
            const text = interaction.fields.getTextInputValue('text').slice(0, 1000);
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const rpc = await callHostRpc(mode === 'image' ? 'meovv_ai_image' : 'meovv_ai_chat', {
                discordUserId: interaction.user.id, guildId: interaction.guildId || '', channelId: interaction.channelId || '', prompt: text
            }, 60000);
            return interaction.editReply(rpc?.ok ? String(rpc.content || rpc.text || rpc.answer || 'ทำเสร็จแล้ว เปิดหน้า meovv AI เพื่อดูผลเต็มได้เลย').slice(0, 1900)
                : `ตอนนี้ตอบไม่ได้: ${rpc?.error || 'ลองใหม่อีกครั้ง'}`);
        }
        if (interaction.isButton() && (String(interaction.customId || '').startsWith('cp:') || String(interaction.customId || '').startsWith('cp_template:'))) {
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
            const guild = interaction.guild;
            if (!guild) return;
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const settings = loadGuildSettings(guild.id);
            const safeUser = String(interaction.user.username || 'user').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'user';
            const channelName = `ticket-${safeUser}-${interaction.user.id.slice(-4)}`;
            const existingCh = guild.channels.cache.find(c => c.name === channelName);
            if (existingCh) {
                return interaction.editReply(`คุณมีห้อง Ticket เปิดอยู่แล้ว: <#${existingCh.id}>`);
            }
            // Staff ต้องเห็นห้องเสมอ: ใช้ staffRoleId ที่ตั้งไว้ หรือหายศ Staff/Mod อัตโนมัติ
            const { overwrites, staffRole } = buildTicketOverwrites(guild, interaction.user.id, client.user.id, settings);
            try {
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
                return interaction.editReply(`✅ เปิด Ticket หัวข้อ **${topic}** เรียบร้อย: <#${ticketCh.id}>`);
            } catch (err) {
                return interaction.editReply(`❌ สร้างห้อง Ticket ไม่สำเร็จ: ${err.message}`);
            }
        }

        if (!interaction.isButton()) return;
        const id = String(interaction.customId || '');

        if (id === 'meovv_panel_main') {
            return interaction.reply(controlPanelApi.panelReplyPayload(await controlPanelPayload(interaction)));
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
                return interaction.update(antiRaidPanelPayload(interaction.guildId, automod));
            } catch (err) {
                return interaction.reply({ content: `❌ ${err.message}`, flags: MessageFlags.Ephemeral });
            }
        }

        if (id === 'meovv_faq_menu') {
            const faqRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('meovv_faq:buy').setLabel('วิธีสั่งซื้อ').setEmoji('🛍️').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('meovv_faq:topup').setLabel('วิธีเติมเงิน').setEmoji('💳').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('meovv_faq:warranty').setLabel('เงื่อนไขประกัน').setEmoji('🛡️').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('meovv_faq:contact').setLabel('ติดต่อทีมงาน').setEmoji('💬').setStyle(ButtonStyle.Secondary)
            );
            return interaction.reply({
                embeds: [new EmbedBuilder()
                    .setColor(getGuildEmbedColor(interaction.guildId))
                    .setTitle('📘 คำถามที่พบบ่อย (FAQ)')
                    .setDescription('กดเลือกหัวข้อที่ต้องการดูคำตอบได้เลยครับ — ข้อความนี้เห็นเฉพาะคุณคนเดียวไม่รกแชท')],
                components: [faqRow, new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('meovv_panel_back').setLabel('กลับแผงหลัก').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
                )],
                flags: MessageFlags.Ephemeral
            });
        }

        if (id.startsWith('meovv_faq:')) {
            const key = id.split(':')[1];
            const item = polishApi?.FAQ_ITEMS?.[key];
            if (!item) return interaction.reply({ content: 'ไม่พบหัวข้อคำถามนี้', flags: MessageFlags.Ephemeral });
            return interaction.reply({
                embeds: [new EmbedBuilder()
                    .setColor(getGuildEmbedColor(interaction.guildId))
                    .setTitle(item.title)
                    .setDescription(item.body)],
                flags: MessageFlags.Ephemeral
            });
        }

        if (id.startsWith('meovv_order_approve:') || id.startsWith('meovv_order_reject:')) {
            const isStaff = Admin.isAdmin(interaction.user.id)
                || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
            if (!isStaff) {
                return interaction.reply({ content: '```❌ เฉพาะแอดมินเท่านั้นที่อนุมัติหรือปฏิเสธสลิปได้```', flags: MessageFlags.Ephemeral });
            }
            const isApprove = id.startsWith('meovv_order_approve:');
            const ref = id.split(':')[1] || '';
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
                const updatedEmbed = EmbedBuilder.from(prevEmbed)
                    .setColor(isApprove ? 0x22c55e : 0xef4444)
                    .setFooter({ text: `${isApprove ? 'อนุมัติและส่งมอบแล้ว' : 'ปฏิเสธสลิปแล้ว'} โดย ${actorLabel}` });
                await interaction.message.edit({ embeds: [updatedEmbed], components: [] }).catch(() => null);
            }
            return interaction.editReply(
                isApprove
                    ? `✅ อนุมัติสลิปและส่งมอบออเดอร์ \`${ref}\` เรียบร้อยแล้ว!`
                    : `❌ ปฏิเสธสลิปและยกเลิกออเดอร์ \`${ref}\` แล้ว`
            );
        }

        if (id === 'meovv_verify' || id.startsWith('meovv_verify:')) {
            const targetRoleId = id.includes(':') ? id.split(':')[1] : '';
            const configuredRoleId = loadGuildSettings(interaction.guildId).autoRoleId || '';
            const wantedRoleId = /^\d{15,22}$/.test(String(targetRoleId || '')) ? targetRoleId : configuredRoleId;
            const r = /^\d{15,22}$/.test(String(wantedRoleId || ''))
                ? (interaction.guild?.roles.cache.get(wantedRoleId) || await interaction.guild?.roles.fetch(wantedRoleId).catch(() => null))
                : null;
            if (!r) {
                return interaction.reply({
                    content: 'ยังไม่ได้ตั้งยศสมาชิกสำหรับยืนยันตัวตน หรือยศที่ตั้งไว้หายไปแล้ว แจ้งแอดมินเซิร์ฟเวอร์ให้ตั้งค่าใหม่ก่อนนะ',
                    flags: MessageFlags.Ephemeral
                });
            }
            if (r) {
                const guard = await checkGrantableRole(r, interaction.guild.id);
                if (!guard.ok) {
                    console.warn(`⛔ บล็อก Verify Role: ${guard.reason}`);
                    return interaction.reply({
                        content: '⛔ ยศยืนยันตัวตนที่ตั้งไว้มีสิทธิ์ระดับผู้ดูแล ระบบจึงไม่แจกให้อัตโนมัติ กรุณาแจ้งแอดมินเซิร์ฟเวอร์ให้เปลี่ยนยศยืนยันตัวตน',
                        flags: MessageFlags.Ephemeral
                    });
                }
                await interaction.member.roles.add(r, 'meovv Verify').catch(() => null);
            }
            return interaction.reply({
                content: r ? `✅ ยืนยันตัวตนเรียบร้อย! ได้รับยศ **${r.name}** แล้ว` : '✅ ยืนยันตัวตนเรียบร้อย!',
                flags: MessageFlags.Ephemeral
            });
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
                        content: `⛔ ยศ **${role.name}** มีสิทธิ์ระดับผู้ดูแล จึงรับเองผ่านปุ่มนี้ไม่ได้`,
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
                    return interaction.reply({ content: `✅ รับยศ **${role.name}** เรียบร้อยแล้ว!`, flags: MessageFlags.Ephemeral });
                }
            } catch (err) {
                return interaction.reply({ content: `❌ บอทไม่สามารถจัดการยศ **${role.name}** ได้ (กรุณาย้ายยศของบอทให้อยู่สูงกว่ายศนี้)`, flags: MessageFlags.Ephemeral });
            }
        }

        if (id.startsWith('meovv_ticket_open')) {
            const topic = (id.split(':')[1] || 'ติดต่อสอบถาม').slice(0, 60);
            const guild = interaction.guild;
            if (!guild) return;
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const settings = loadGuildSettings(guild.id);
            const safeUser = String(interaction.user.username || 'user').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'user';
            const channelName = `ticket-${safeUser}-${interaction.user.id.slice(-4)}`;

            const existingCh = guild.channels.cache.find(c => c.name === channelName);
            if (existingCh) {
                return interaction.editReply(`คุณมีห้อง Ticket เปิดอยู่แล้ว: <#${existingCh.id}>`);
            }

            // Staff ต้องเห็นห้องเสมอ: ใช้ staffRoleId ที่ตั้งไว้ หรือหายศ Staff/Mod อัตโนมัติ
            const { overwrites, staffRole } = buildTicketOverwrites(guild, interaction.user.id, client.user.id, settings);

            try {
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
                        .setTitle(`🎫 Ticket: ${topic}`)
                        .setDescription(`สวัสดี <@${interaction.user.id}>! พิมพ์รายละเอียดที่ต้องการแจ้งทีมงานได้เลยครับ\nเมื่อคุยเสร็จแล้วสามารถกดปุ่ม **🔒 ปิด Ticket** ด้านล่าง`)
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

                return interaction.editReply(`✅ เปิด Ticket เรียบร้อย: <#${ticketCh.id}>`);
            } catch (err) {
                return interaction.editReply(`❌ สร้างห้อง Ticket ไม่สำเร็จ: ${err.message}`);
            }
        }

        if (id === 'meovv_ticket_close') {
            await interaction.reply({ content: '🔒 กำลังบันทึกประวัติแชท (.txt) และลบห้อง Ticket...' });
            const res = await captureAndDeleteTicketChannel(interaction.channel, interaction.user.tag || interaction.user.username, interaction.user.id, interaction.guildId);
            if (!res.deleted) {
                await interaction.followUp({ content: `⚠️ บันทึกประวัติแชทแล้ว แต่ลบห้องไม่สำเร็จ: ${res.deleteError || 'กรุณาให้สิทธิ์ Manage Channels แก่บอท'}`, flags: MessageFlags.Ephemeral }).catch(() => null);
            }
            return;
        }

        if (id === 'meovv_autobuild') {
            if (!Admin.isAdmin(interaction.user.id) && !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
                return interaction.reply({ content: '```❌ เฉพาะแอดมินเท่านั้น```', flags: MessageFlags.Ephemeral });
            }
            const bp = loadStudioBlueprint();
            if (!bp) {
                return interaction.reply({ content: '```⚠️ ยังไม่มี Blueprint ที่ซิงค์ไว้ กด "ส่ง Blueprint ขึ้นบอทจริง" ในหน้า Server OS ก่อนครับ```', flags: MessageFlags.Ephemeral });
            }
            await interaction.reply({ content: `⚡ กำลังสร้าง ${bp.cats.length} หมวดหมู่ & ${bp.roles.length} ยศตาม Studio Blueprint...`, flags: MessageFlags.Ephemeral });
            await autoBuildFromBlueprint(interaction.guild, bp);
            return interaction.followUp({ content: '✅ สร้างหมวดหมู่ ห้อง และยศทั้งหมดเรียบร้อย!', flags: MessageFlags.Ephemeral });
        }
    }

    client.on('interactionCreate', async interaction => {
        try {
            for (const handle of [Commands, StudioActions, Admin.Handle, Wallet.Handle, RoleShop.Handle, Stock.Handle, Shop.Handle, CatCards.Handle, DiscordStoreV2.Handle, TestMode.Handle, CatActivity.Handle]) await handle(interaction);
        } catch (error) {
            console.error('Interaction', error);
            const payload = { content: '```❌ เกิดข้อผิดพลาด กรุณาลองใหม่```', flags: MessageFlags.Ephemeral };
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

        if (msg.type === 'inspect_guild') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const [chCol, roleCol] = await Promise.all([guild.channels.fetch(), guild.roles.fetch()]);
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
                await roleGuardReady;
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
                            color: r.hexColor,
                            permissions: r.permissions.bitfield.toString(),
                            dangerous: dangerousPermissions.length > 0,
                            dangerousPermissions
                        };
                    });
                categories.sort((a, b) => a.position - b.position);
                textChannels.sort((a, b) => a.position - b.position);
                voiceChannels.sort((a, b) => a.position - b.position);
                return replyRpc(true, { guildName: guild.name, categories, textChannels, voiceChannels, roles });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'inspect_guild_health') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch({ guild: msg.guildId, withCounts: true }).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const [chCol, roleCol] = await Promise.all([guild.channels.fetch(), guild.roles.fetch()]);
                const channels = [...chCol.values()]
                    .filter(Boolean)
                    .map(ch => ({
                        id: ch.id,
                        name: ch.name,
                        type: ch.type,
                        parent_id: ch.parentId || null,
                        position: ch.rawPosition ?? 0,
                        topic: ch.topic || ''
                    }));
                const roles = [...roleCol.values()]
                    .filter(Boolean)
                    .map(r => ({
                        id: r.id,
                        name: r.name,
                        color: r.color || 0,
                        position: r.position ?? 0,
                        managed: Boolean(r.managed),
                        mentionable: Boolean(r.mentionable),
                        permissions: r.permissions?.bitfield?.toString() || '0'
                    }));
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
                    roles
                });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'backup_guild') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                const [chCol, roleCol] = await Promise.all([guild.channels.fetch(), guild.roles.fetch()]);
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

        if (msg.type === 'delete_guild_items') {
            try {
                const guild = client.guilds.cache.get(msg.guildId) || await client.guilds.fetch(msg.guildId).catch(() => null);
                if (!guild) return replyRpc(false, {}, 'ไม่พบเซิร์ฟเวอร์นี้ในบอท');
                await guild.channels.fetch().catch(() => null);
                await guild.roles.fetch().catch(() => null);
                const mode = msg.mode === 'archive' ? 'archive' : 'delete';
                const items = Array.isArray(msg.items) ? msg.items : [];
                const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
                const botHighestPos = botMember?.roles?.highest?.position ?? 0;

                const deleted = [];
                const archived = [];
                const skipped = [];
                const errors = [];

                const channelItems = items.filter(x => x && x.kind === 'channel' && /^\d{15,22}$/.test(String(x.id || '')));
                const categoryItems = items.filter(x => x && x.kind === 'category' && /^\d{15,22}$/.test(String(x.id || '')));
                const roleItems = items.filter(x => x && x.kind === 'role' && /^\d{15,22}$/.test(String(x.id || '')));

                let archiveCategory = null;
                if (mode === 'archive' && channelItems.length > 0) {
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
                    const nonCategoryCount = guild.channels.cache.filter(c => c.type !== ChannelType.GuildCategory).size;
                    if (mode === 'delete' && nonCategoryCount <= 1) {
                        skipped.push({ id: ch.id, kind: 'channel', name: ch.name, reason: 'ไม่ลบห้องสุดท้ายของเซิร์ฟเวอร์' });
                        continue;
                    }
                    try {
                        if (mode === 'archive' && archiveCategory) {
                            await ch.setParent(archiveCategory.id, { lockPermissions: false });
                            await ch.permissionOverwrites.edit(guild.id, { ViewChannel: false }).catch(() => null);
                            archived.push({ id: ch.id, kind: 'channel', name: ch.name });
                        } else {
                            await ch.delete('meovv Server Builder Safe Undo');
                            deleted.push({ id: ch.id, kind: 'channel', name: ch.name });
                        }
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
                        skipped.push({ id: cat.id, kind: 'category', name: cat.name, reason: 'ข้ามหมวดหมู่ Archive' });
                        continue;
                    }
                    const hasChildren = guild.channels.cache.some(c => c.parentId === cat.id);
                    try {
                        if (mode === 'archive') {
                            await cat.permissionOverwrites.edit(guild.id, { ViewChannel: false }).catch(() => null);
                            archived.push({ id: cat.id, kind: 'category', name: cat.name });
                        } else if (hasChildren) {
                            skipped.push({ id: cat.id, kind: 'category', name: cat.name, reason: 'ยังมีห้องค้างอยู่ในหมวดนี้' });
                        } else {
                            await cat.delete('meovv Server Builder Safe Undo');
                            deleted.push({ id: cat.id, kind: 'category', name: cat.name });
                        }
                    } catch (err) {
                        errors.push({ id: cat.id, kind: 'category', name: cat.name, error: err.message });
                    }
                }

                for (const item of roleItems) {
                    const role = guild.roles.cache.get(String(item.id));
                    if (!role) {
                        skipped.push({ id: String(item.id), kind: 'role', name: item.name || '', reason: 'ไม่พบยศแล้ว' });
                        continue;
                    }
                    if (role.id === guild.id) {
                        skipped.push({ id: role.id, kind: 'role', name: role.name, reason: 'ห้ามลบยศ @everyone' });
                        continue;
                    }
                    if (role.managed) {
                        skipped.push({ id: role.id, kind: 'role', name: role.name, reason: 'เป็นยศที่ระบบ/บอทจัดการ' });
                        continue;
                    }
                    if (role.position >= botHighestPos) {
                        skipped.push({ id: role.id, kind: 'role', name: role.name, reason: 'ยศอยู่สูงกว่าหรือเท่ากับยศบอท' });
                        continue;
                    }
                    try {
                        if (mode === 'archive') {
                            skipped.push({ id: role.id, kind: 'role', name: role.name, reason: 'ยศไม่สามารถย้ายเข้า Archive ได้ (เลือกโหมดลบทิ้งแทน)' });
                        } else {
                            await role.delete('meovv Server Builder Safe Undo');
                            deleted.push({ id: role.id, kind: 'role', name: role.name });
                        }
                    } catch (err) {
                        errors.push({ id: role.id, kind: 'role', name: role.name, error: err.message });
                    }
                }

                return replyRpc(true, {
                    mode,
                    archiveCategoryId: archiveCategory?.id || null,
                    deleted,
                    archived,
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
                if (!/^\d{15,22}$/.test(chId)) return replyRpc(false, {}, 'กรุณาเลือกห้องต้อนรับ (Welcome Channel) ก่อนทดสอบ');
                const ch = await guild.channels.fetch(chId).catch(() => null);
                if (!ch || !ch.isTextBased()) return replyRpc(false, {}, 'ไม่พบห้องต้อนรับในเซิร์ฟเวอร์');
                const testUser = msg.userId
                    ? await client.users.fetch(msg.userId).catch(() => client.user)
                    : client.user;
                await ch.send(buildWelcomePayload(testUser, guild, settings));
                return replyRpc(true, { channelName: ch.name });
            } catch (err) {
                return replyRpc(false, {}, err.message);
            }
        }

        if (msg.type === 'web_order_notify') {
            try {
                const ch = await client.channels.fetch(msg.channelId).catch(() => null);
                if (!ch || !ch.isTextBased()) return;
                const d = msg.embed || {};
                const fields = [
                    { name: 'เลขออเดอร์', value: `\`${d.ref || '-'}\``, inline: true },
                    { name: 'ยอดเงิน', value: `฿${d.paidAmount || 0} / ฿${d.price || 0}`, inline: true },
                    { name: 'สถานะ', value: String(d.status || '-'), inline: true },
                    { name: 'สินค้า', value: String(d.item || '-') },
                    { name: 'ผู้สั่ง (Discord)', value: d.discordUserId ? `${d.contact || '-'} (<@${d.discordUserId}>)` : String(d.contact || '-') }
                ];
                if (d.deliveredItem) {
                    fields.push({ name: 'ผลลัพธ์ / รหัสที่ส่งมอบ', value: `\`\`\`${String(d.deliveredItem).slice(0, 900)}\`\`\`` });
                }
                const embed = new EmbedBuilder()
                    .setColor(d.color || '#e12d84')
                    .setTitle(d.title || '🛍️ ออเดอร์ใหม่จากหน้าร้าน /store')
                    .addFields(fields)
                    .setTimestamp();
                const components = [];
                if (d.status === 'pending_review' && /^MV-[A-Z0-9]{4,12}$/.test(String(d.ref || ''))) {
                    components.push(
                        new ActionRowBuilder().addComponents(
                            new ButtonBuilder()
                                .setCustomId(`meovv_order_approve:${d.ref}`)
                                .setLabel('อนุมัติและส่งของ')
                                .setEmoji('✅')
                                .setStyle(ButtonStyle.Success),
                            new ButtonBuilder()
                                .setCustomId(`meovv_order_reject:${d.ref}`)
                                .setLabel('ปฏิเสธสลิป')
                                .setEmoji('❌')
                                .setStyle(ButtonStyle.Danger)
                        )
                    );
                }
                await ch.send({ embeds: [embed], components }).catch(() => null);
            } catch {}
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
                    try {
                        await member.roles.add(role, reason || 'meovv Web Store VIP');
                        console.log(`✅ มอบยศ ${role.name} (${roleId}) ให้ ${member.user.tag} (${userId}) สำเร็จ`);
                        await member.send(`✅ คุณได้รับยศ **${role.name}** ในเซิร์ฟเวอร์ **${guild.name}** จากคำสั่งซื้อหน้าร้าน /store แล้ว!`).catch(() => null);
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
                    return replyRpc(false, {}, 'ต้องระบุเซิร์ฟเวอร์ของ Ticket ก่อนปิดห้อง');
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
                    return replyRpc(false, {}, 'ต้องระบุเซิร์ฟเวอร์ของ Ticket ก่อนเปิดห้องใหม่');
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
                        { name: 'สถานะ', value: String(d.statusLabel || 'ดำเนินการแล้ว'), inline: true },
                        { name: 'ยอดชำระ', value: `฿${d.paidAmount || d.price || 0}`, inline: true }
                    )
                    .setTimestamp();
                if (d.deliveredItem) {
                    embed.addFields({ name: 'สินค้า / รหัสที่ได้รับ', value: `\`\`\`${String(d.deliveredItem).slice(0, 900)}\`\`\`` });
                }
                await user.send({ embeds: [embed] }).catch(() => null);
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
                    await member.send(`⏳ ยศ **${role.name}** ในเซิร์ฟเวอร์ **${guild.name}** ครบกำหนดอายุแล้ว สามารถเข้าไปต่ออายุได้ที่หน้าร้านของเซิร์ฟเวอร์ครับ`).catch(() => null);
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
                    return replyRpc(false, {}, 'ต้องระบุเซิร์ฟเวอร์ปลายทางก่อนโพสต์การ์ด');
                }
                if (msg.guildId && String(ch.guildId || '') !== String(msg.guildId)) {
                    return replyRpc(false, {}, 'ห้องแชทนี้ไม่ได้อยู่ในเซิร์ฟเวอร์ที่เลือก');
                }
                const builtEmbeds = (Array.isArray(msg.embeds) ? msg.embeds : []).slice(0, 3).map(em => {
                    const fmt = t => (polishApi?.injectNativeCountdowns ? polishApi.injectNativeCountdowns(t) : String(t || ''));
                    const eb = new EmbedBuilder().setColor(em.color || '#e12d84');
                    if (em.title) eb.setTitle(fmt(em.title).slice(0, 250));
                    if (em.description) eb.setDescription(fmt(em.description).slice(0, 3800));
                    if (Array.isArray(em.fields) && em.fields.length) {
                        eb.addFields(em.fields.slice(0, 10).map(f => ({
                            name: fmt(f.name || '-').slice(0, 250),
                            value: fmt(f.value || '-').slice(0, 1000)
                        })));
                    }
                    const img = resolveImageUrl(em.imageUrl);
                    if (img) eb.setImage(img);
                    if (em.footer) eb.setFooter({ text: String(em.footer).slice(0, 200) });
                    return eb;
                });
                if (!builtEmbeds.length) return replyRpc(false, {}, 'ไม่พบข้อมูลการ์ด Embed');

                const components = [];
                const btns = (Array.isArray(msg.buttons) ? msg.buttons : []).slice(0, 5);
                if (btns.length) {
                    const row = new ActionRowBuilder();
                    for (const b of btns) {
                        const label = String(b?.label || '').trim().slice(0, 75);
                        if (!label) continue;
                        if (b.action === 'verify' || b.action === 'selfrole') {
                            // ปุ่มแจกยศ: ยศต้องอยู่ใน guild นี้และไม่ใช่ยศสิทธิ์ผู้ดูแล
                            // ถ้าไม่ผ่านให้ตัดปุ่มทิ้งตั้งแต่ก่อนโพสต์ (และยังตรวจซ้ำตอนกด)
                            const roleId = String(b.roleId || '').trim();
                            if (b.action === 'selfrole' && !/^\d{15,22}$/.test(roleId)) continue;
                            if (/^\d{15,22}$/.test(roleId)) {
                                const role = ch.guild?.roles.cache.get(roleId)
                                    || await ch.guild?.roles.fetch(roleId).catch(() => null);
                                if (!role) continue;
                                const guard = await checkGrantableRole(role, ch.guildId);
                                if (!guard.ok) {
                                    console.warn(`⛔ ตัดปุ่มแจกยศอันตรายออกจาก Embed: ${guard.reason}`);
                                    continue;
                                }
                            }
                            if (b.action === 'verify') {
                                const cid = /^\d{15,22}$/.test(roleId) ? `meovv_verify:${roleId}` : 'meovv_verify';
                                row.addComponents(new ButtonBuilder().setCustomId(cid).setLabel(label).setStyle(ButtonStyle.Success));
                            } else {
                                row.addComponents(new ButtonBuilder().setCustomId(`meovv_selfrole:${roleId}`).setLabel(label).setStyle(ButtonStyle.Secondary));
                            }
                        } else if (b.action === 'ticket') {
                            const topic = String(b.topic || 'ติดต่อสอบถาม').slice(0, 40);
                            row.addComponents(new ButtonBuilder().setCustomId(`meovv_ticket_open:${topic}`).setLabel(label).setStyle(ButtonStyle.Primary));
                        } else if (/^https?:\/\//i.test(String(b?.url || ''))) {
                            row.addComponents(new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(String(b.url)));
                        }
                    }
                    if (row.components.length) components.push(row);
                }

                const cleanEditId = String(msg.editMessageId || '').replace(/[^0-9]/g, '');
                if (/^\d{15,22}$/.test(cleanEditId)) {
                    const existingMsg = await ch.messages.fetch(cleanEditId).catch(() => null);
                    if (!existingMsg) return replyRpc(false, {}, 'ไม่พบข้อความเดิมในห้องนี้ (อาจถูกลบไปแล้ว)');
                    const edited = await existingMsg.edit({ embeds: builtEmbeds, components });
                    return replyRpc(true, { channelName: ch.name, messageId: edited.id, edited: true });
                }

                const sent = await ch.send({ embeds: builtEmbeds, components });
                return replyRpc(true, { channelName: ch.name, messageId: sent.id, edited: false });
            } catch (err) {
                console.error('send_studio_embed', err.message);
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
                await ch.send(RoleShop.RoleShopPanel(guild.id, { ...settings, roleShopItems: safeItems }));
                return replyRpc(true, { channelName: ch.name, blockedRoleShopItems: blockedItems.length });
            } catch (err) {
                console.error('send_role_shop_panel', err.message);
                return replyRpc(false, {}, err.message);
            }
        }
    });

    return client;
}

(async () => {
    let client = buildClient(true);
    try {
        await client.login(token);
    } catch (err) {
        if (String(err?.message || '').toLowerCase().includes('disallowed intents')) {
            console.warn('⚠️ Server Members Intent ยังไม่ได้เปิดใน Discord Portal — กำลังสลับเป็น Standard Intents...');
            try { await client.destroy(); } catch {}
            client = buildClient(false);
            await client.login(token);
        } else {
            console.error('Discord login error:', err.message);
            process.exit(1);
        }
    }
})();
