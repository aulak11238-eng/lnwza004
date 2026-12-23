const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    EmbedBuilder,
    MessageFlags,
    PermissionFlagsBits
} = require('discord.js');
const { grantMainGuildRolesForOrder } = require('./mainGuildRole');
const config = require('../config.js');
const store = require('./XM_Store');
const { send } = require('./Shop');
const { newOrderRef, topupRefForCode } = require('../../lib/orderRef.cjs');
const { voucherNoPayoutMessage, voucherFailMessage, voucherDuplicateMessage, voucherAmountMismatchMessage, mainGuildRoleLine } = require('../../lib/voucherMessages.cjs');
const { panelThumbnailUrl } = require('../XM_EM/XM_HoMe');
// ภาพหัวแผงมงกุฎเคลื่อนไหวต้นฉบับจาก Google Noto Animated Emoji
// ไฟล์ใหญ่เกินเพดานอัปโหลดอิโมจิ แต่วางเป็นภาพหัวแผง GIF ได้
// สัญญาอนุญาต CC BY 4.0 เครดิตอยู่ท้ายแผงและ docs/ASSET-REGISTRY.md
const ROLE_SHOP_PANEL_IMAGE_URL =
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f451/512.gif';
const ANIMATED_EMOJI_CREDIT =
    'อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) สัญญาอนุญาต CC BY 4.0';

// ค่าตั้งค่าเซิร์ฟเวอร์ต้องอ่านจากโฟลเดอร์เดียวกับแผงโหมดจำลองเสมอ
// เส้นทางสัมพัทธ์ยึดรากโปรเจกต์ ไม่ยึด cwd ไม่งั้นแผงสาธารณะเห็นค่าโหมดจำลอง
// คนละค่ากับปุ่มเฉพาะตัว กติกาเดียวกับ resolveTestDataDir
const DATA_DIR = require('../dataDir.js').resolveDataDir();
const GUILD_SETTINGS_PATH = path.join(DATA_DIR, 'guild_settings.json');
const guildSettingsMerge = require('../../lib/guildSettingsMerge.cjs');
// ล็อกในโปรเซสตามผู้ซื้อ+เซิร์ฟ+ยศ กดพร้อมกันสองครั้งรอผลรอบเดียวกัน
// ส่วนกันซ้ำข้ามโปรเซส/หลังรีสตาร์ตอยู่ที่ออเดอร์ในฐานข้อมูล (guild_role_orders)
const buying = new Map();

// ค่าตั้งค่าชุดเดียวกับเว็บ: อ่านฐานเว็บรวมกับไฟล์สำเนาด้วยกติกากลาง
// เดิมอ่านไฟล์สำเนาอย่างเดียว สำเนาว่างรอบเดียวแผงขายยศก็โชว์ศูนย์
// และเมนูเลือกยศบอกไม่พบรายการ ทั้งที่เว็บกับแผงหลักเห็นครบ
let settingsDb = null;
function loadGuildSettingsFromDb(guildId) {
    try {
        if (!settingsDb) {
            const { DatabaseSync } = require('node:sqlite');
            settingsDb = new DatabaseSync(path.join(DATA_DIR, 'meovv.db'),
                { readOnly: true });
        }
        let row;
        try {
            row = settingsDb.prepare(
                'SELECT wallet_phone, payment_log_channel_id, role_shop_json, embed_color, test_mode, role_shop_cleared_at, updated_at FROM guild_settings WHERE guild_id = ?'
            ).get(String(guildId || ''));
        } catch {
            // ฐานเก่ายังไม่มีช่องเครื่องหมายลบ อ่านช่องเดิมต่อได้
            row = settingsDb.prepare(
                'SELECT wallet_phone, payment_log_channel_id, role_shop_json, embed_color, test_mode FROM guild_settings WHERE guild_id = ?'
            ).get(String(guildId || ''));
        }
        if (!row) return null;
        return {
            walletPhone: row.wallet_phone || '',
            paymentLogChannelId: row.payment_log_channel_id || '',
            roleShopItems: guildSettingsMerge.validRoleShopItems(row.role_shop_json || '[]'),
            embedColor: row.embed_color || '',
            testMode: Boolean(row.test_mode),
            roleShopClearedAt: row.role_shop_cleared_at || '',
            // เวลาบันทึกใช้ตัดสินชุดไหนใหม่กว่าตอนฐานกับสำเนาแยกเครื่อง
            updatedAt: row.updated_at || ''
        };
    } catch {
        settingsDb = null;
        return null;
    }
}

function loadGuildSettings(guildId) {
    let mirror = {};
    try {
        if (fs.existsSync(GUILD_SETTINGS_PATH)) {
            const all = JSON.parse(fs.readFileSync(GUILD_SETTINGS_PATH, 'utf8'));
            if (all && all[guildId]) mirror = all[guildId];
        }
    } catch {}
    const fromDb = loadGuildSettingsFromDb(guildId);
    if (!fromDb) return mirror;
    return guildSettingsMerge.mergeGuildSettings(fromDb, mirror);
}

function maskPhone(phone) {
    const d = String(phone || '').replace(/\D/g, '');
    if (d.length !== 10) return 'ยังไม่ตั้งเบอร์';
    return `${d.slice(0, 3)}-xxx-${d.slice(6)}`;
}

function money(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
}

// อายุยศจากรายการขาย 0 = ถาวร เกินปีตัดที่ 365 วันแบบเดียวกับฝั่งเว็บ
function durationDaysOf(item) {
    return Math.min(365, Math.max(0, Math.round(Number(item?.durationDays) || 0)));
}

// วันหมดอายุโชว์เป็นเวลาของคนอ่านเอง (<t:...>) ไม่ต้องแปลงโซนเวลาให้
function expiryText(expiresAt) {
    const ms = Date.parse(expiresAt || '');
    if (!Number.isFinite(ms)) return '';
    const sec = Math.floor(ms / 1000);
    return `หมดอายุ <t:${sec}:f> (<t:${sec}:R>)`;
}

// บันทึกวันหมดอายุตามออเดอร์ที่จ่ายจริง เรียกซ้ำด้วยเลขอ้างอิงเดิม
// ได้ใบเดิม ไม่บวกวันซ้ำ ยศถาวรคืน null
function recordGrantForOrder(order) {
    if (!order || !(Number(order.durationDays) > 0)) return null;
    return store.RecordTimedRoleGrant({
        guildId: order.guildId,
        userId: order.discordUserId,
        roleId: order.roleId,
        roleTitle: order.roleTitle || '',
        orderRef: order.ref,
        durationDays: order.durationDays
    });
}

// ยอดกระเป๋ายศอยู่ใน SQLite (lib/guildWalletLedger.cjs) ปรับยอดพร้อมประวัติ
// ในธุรกรรมเดียว guild_balances.json เป็นแค่สำเนาอ่านอย่างเดียว
function getGuildBalance(guildId, userId) {
    return money(store.GetGuildBalance(guildId, userId));
}

function addGuildBalance(guildId, userId, amount, meta = {}) {
    return store.AddGuildBalance(guildId, userId, amount, meta);
}

function extractVoucherCode(text) {
    try {
        const url = new URL(String(text || '').trim());
        const code = url.searchParams.get('v');
        return url.protocol === 'https:' && url.hostname === 'gift.truemoney.com' && /^[A-Za-z0-9]{6,64}$/.test(code || '')
            ? code
            : null;
    } catch {
        return null;
    }
}

function RoleShopPanel(guildId, overrideSettings = null) {
    // ค่าที่ส่งมารายการว่าง แต่ชุดที่บันทึกไว้มีรายการจริงและเจ้าของ
    // ไม่ได้ลบเอง ใช้ชุดที่บันทึกแทน ห้ามวางแผงว่างทับแผงเดิมจน
    // หลักฐานรายการชุดสุดท้ายหายไปพร้อมกัน ผู้เรียกที่กรองยศขาย
    // ไม่ได้ออกหมดจริงต้องบอกชัดด้วย roleShopItemsBlockedOnly
    // ลบหมดเองจริงมีเครื่องหมายลบกำกับ ค่าว่างนั้นเคารพตามเดิม
    const settings = !overrideSettings
        ? loadGuildSettings(guildId)
        : overrideSettings.roleShopItemsBlockedOnly === true
            ? overrideSettings
            : guildSettingsMerge.mergeGuildSettings(
                overrideSettings, loadGuildSettings(guildId));
    // รายการที่ขายได้จริงอยู่ในเมนูเลือกยศ รายการติดเงื่อนไขยังโชว์
    // ครบทุกใบพร้อมเหตุผลและราคาเดิมบนแผง เดิมใบติดเงื่อนไขถูกตัด
    // ออกจากข้อความแผงตอนรีเฟรช หลักฐานชุดสุดท้ายเลยหายตามไปด้วย
    // ฐานว่างรอบถัดไปจึงกู้กลับไม่ได้และค้างศูนย์ตลอด
    const items = guildSettingsMerge.validRoleShopItems(settings.roleShopItems);
    const blockedItems = (Array.isArray(settings.roleShopBlockedItems)
        ? settings.roleShopBlockedItems : [])
        .map(b => ({
            ...b,
            title: String(b?.title || 'ยศที่ตั้งไว้').slice(0, 80),
            roleId: String(b?.roleId || '').replace(/[^0-9]/g, ''),
            price: Number(b?.price) || 0,
            durationDays: Number(b?.durationDays) || 0,
            description: String(b?.description || '').slice(0, 120),
            reason: String(b?.reason || 'ขายไม่ได้ตอนนี้').slice(0, 200)
        }));
    const configured = items.length + blockedItems.length;
    const hasPhone = /^0[689]\d{8}$/.test(String(settings.walletPhone || '')) && settings.walletPhone !== '0800000000';
    const testMode = settings.testMode === true;
    const embedColor = /^#[0-9a-fA-F]{6}$/.test(String(settings.embedColor || '')) ? settings.embedColor : (config.Color || '#e12d84');

    const itemLine = (it, idx, blockedReason = '') => {
        const dur = Number(it.durationDays || 0) > 0 ? ` · อายุ ${it.durationDays} วัน` : ' · ถาวร';
        const desc = it.description ? `\n　↳ ${it.description}` : '';
        const blocked = blockedReason ? `\n　⚠️ รอเจ้าของแก้ก่อนขาย: ${blockedReason}` : '';
        const mention = /^\d{15,22}$/.test(it.roleId) ? ` — <@&${it.roleId}>` : '';
        return `**${idx + 1}. ${it.title}**${mention}\n　\`฿${Number(it.price || 0).toLocaleString('th-TH')}\`${dur}${desc}${blocked}`;
    };
    const descLines = configured
        ? [
            'เมืองลอยฟ้า Luma Drift เปิดร้านยศประจำเกาะ เลือกยศที่ชอบแล้วรับทันทีหลังจ่าย',
            ...items.map((it, idx) => itemLine(it, idx)),
            ...blockedItems.map((it, idx) => itemLine(it, items.length + idx, it.reason))
        ]
        : ['เจ้าของเซิร์ฟเวอร์ยังไม่ได้เพิ่มรายการยศที่ขาย'];

    const embed = new EmbedBuilder()
        .setColor(embedColor)
        .setAuthor({ name: 'LUMA DRIFT · เมืองลอยฟ้า' })
        .setTitle('👑 ร้านค้ายศอัตโนมัติ (รับยศทันทีหลังจ่าย)')
        .setDescription(descLines.join('\n'))
        .addFields(
            {
                name: 'ช่องทางจ่ายเงิน',
                value: hasPhone
                    ? `🟢 ซองอั่งเปา TrueMoney (\`${maskPhone(settings.walletPhone)}\`) และยอดเงินในเซิร์ฟ`
                    : items.length
                        ? '👛 ยอดเงินในเซิร์ฟนี้ เติมซองรอเจ้าของตั้งเบอร์รับเงิน'
                        : configured
                            ? 'รายการตั้งไว้ครบแล้ว แต่ยังขายไม่ได้ตอนนี้ ดูเหตุผลใต้ชื่อยศแต่ละใบ'
                            : 'ยังไม่มียศเปิดขาย',
                inline: true
            },
            {
                // ตัวเลขแรกคือรายการที่ตั้งไว้ทั้งหมด ใช้เป็นหลักฐานกู้คืน
                // แยกชัดว่ากดซื้อได้จริงกี่ใบ รอเจ้าของแก้กี่ใบ
                name: 'จำนวนยศที่เปิดขาย',
                value: `\`${configured} รายการ\` · กดซื้อได้ ${items.length} ใบ`
                    + (blockedItems.length ? ` · รอเจ้าของแก้ ${blockedItems.length} ใบ` : ''),
                inline: true
            }
        );
    if (!hasPhone && items.length) {
        // เบอร์รับเงินเป็นงานเจ้าของ ใช้รับซองอย่างเดียว ไม่กั้นการซื้อ
        // ด้วยยอดเงินในเซิร์ฟที่มีอยู่แล้ว
        embed.addFields({
            name: '👛 ซื้อด้วยยอดเงินในเซิร์ฟได้เลย',
            value: testMode
                ? 'เลือกยศด้านล่างจ่ายจากยอดเงินในเซิร์ฟได้ หรือกดปุ่ม **ซื้อยศจำลอง** ใช้เครดิตจำลองแยกจากเงินจริง ปุ่มเติมซองจะเปิดเมื่อเจ้าของตั้งเบอร์รับเงิน'
                : 'เลือกยศด้านล่างแล้วจ่ายจากยอดเงินในเซิร์ฟนี้ได้เลย ยอดยังไม่พอ กดปุ่ม **โอนจากกระเป๋าเว็บ** เอาเงินที่ค้างฝั่งเว็บเข้ามาได้ ปุ่มเติมซองจะเปิดเมื่อเจ้าของตั้งเบอร์รับเงิน'
        });
    }
    if (blockedItems.length && !items.length) {
        embed.addFields({
            name: '⚠️ เมนูเลือกยศยังไม่เปิด เพราะขายไม่ได้จริงทุกใบ',
            value: 'แก้ตามเหตุผลใต้ชื่อยศแต่ละใบแล้วกดรีเฟรชแผง เมนูเลือกยศจะกลับมาเอง รายการเดิมไม่หายและไม่ต้องตั้งใหม่'
        });
    }
    if (testMode) {
        embed.addFields({
            name: '🎲 โหมดจำลอง',
            value: 'เซิร์ฟเวอร์นี้อยู่ในโหมดจำลอง ออเดอร์จำลองไม่โอนเงินจริง และอนุมัติแล้วก็ไม่มอบยศจริง'
        });
    }
    embed
        .setImage(ROLE_SHOP_PANEL_IMAGE_URL)
        .setThumbnail(panelThumbnailUrl())
        .setFooter({
            text: (!configured
                ? 'ยังไม่มียศเปิดขาย แอดมินเพิ่มยศขายเมื่อไร แผงนี้จะอัปเดตให้เลือกซื้อได้'
                : !items.length
                    ? 'รายการตั้งไว้ครบแล้วแต่ยังขายไม่ได้ ดูเหตุผลใต้ชื่อยศ เจ้าของแก้แล้วเมนูเลือกยศกลับมาเอง'
                    : hasPhone
                        ? 'เลือกยศด้านล่างหรือเติมซองอั่งเปาเพื่อรับยศอัตโนมัติ 24 ชม. ยศมีอายุซื้อซ้ำคือต่ออายุ บวกวันจากวันหมดอายุเดิม'
                        : 'เลือกยศซื้อด้วยยอดเงินในเซิร์ฟได้เลย เติมซองรอเจ้าของตั้งเบอร์รับเงินก่อน ยศมีอายุซื้อซ้ำคือต่ออายุ บวกวันจากวันหมดอายุเดิม')
                + ` · ${ANIMATED_EMOJI_CREDIT}`
        });

    const components = [];
    if (items.length) {
        components.push(
            new ActionRowBuilder().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId('meovv_roleshop_pick')
                    .setPlaceholder('เลือกยศที่ต้องการซื้อ')
                    .addOptions(items.slice(0, 25).map(it => ({
                        label: `${it.title} (${it.price}฿)`.slice(0, 100),
                        value: it.id,
                        description: (it.description || `รับยศทันทีหลังจ่าย ${it.price} บาท`).slice(0, 100)
                    })))
            )
        );
    }

    components.push(
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('meovv_guild_topup')
                .setLabel('เติมซองอั่งเปา')
                .setEmoji('🧧')
                .setStyle(ButtonStyle.Success)
                .setDisabled(!hasPhone || !configured),
            new ButtonBuilder()
                .setCustomId('meovv_guild_bal')
                .setLabel('เช็กยอดเงิน')
                .setEmoji('📈')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('meovv_guild_xfer')
                .setLabel('โอนจากกระเป๋าเว็บ')
                .setEmoji('🚀')
                .setStyle(ButtonStyle.Primary),
            ...(testMode ? [
                new ButtonBuilder()
                    .setCustomId('meovv_test_role_buy')
                    .setLabel('ซื้อยศจำลอง (เครดิตจำลอง)')
                    .setEmoji('💎')
                    .setStyle(ButtonStyle.Primary),
                new ButtonBuilder()
                    .setCustomId('meovv_test_order')
                    .setLabel('สร้างออเดอร์จำลอง')
                    .setEmoji('🎲')
                    .setStyle(ButtonStyle.Secondary)
            ] : [])
        )
    );
    // แอดมินปิดหรือคืนเงินออเดอร์ยศที่ค้างจากปุ่มนี้เลย ไม่ต้องพิมพ์คำสั่ง
    // คนทั่วไปกดแล้วระบบบอกว่าเฉพาะแอดมิน ไม่เห็นรายการของใคร
    components.push(
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('meovv_roleorder_admin')
                .setLabel('แอดมิน: ออเดอร์ยศค้าง')
                .setEmoji('👀')
                .setStyle(ButtonStyle.Secondary)
        )
    );

    return { embeds: [embed], components };
}

async function redeemToGuildPhone(guildId, user, voucherInput) {
    const settings = loadGuildSettings(guildId);
    const cleanPhone = String(settings.walletPhone || '').replace(/\D/g, '');
    if (!/^0[689]\d{8}$/.test(cleanPhone) || cleanPhone === '0800000000') {
        return { ok: false, error: '⚠️ เติมซองยังไม่เปิด เจ้าของเซิร์ฟเวอร์ยังไม่ได้ตั้งเบอร์รับเงิน ซองของคุณยังไม่ถูกใช้ ยอดเงินในเซิร์ฟที่มีอยู่ซื้อยศได้ตามปกติ' };
    }
    const code = extractVoucherCode(voucherInput);
    if (!code) {
        return { ok: false, error: '❌ ลิงก์ซองอั่งเปาไม่ถูกต้อง (ต้องเป็น https://gift.truemoney.com/campaign/?v=...) ซองยังไม่ถูกใช้' };
    }
    // ตัวรับซองกลางตัวเดียวกับเว็บ/กระเป๋า: จองซองในฐานก่อนแตะผู้ให้บริการ
    // ผูกซองกับเซิร์ฟนี้+ผู้ใช้คนนี้ ซองเดิมเอาไปเติมกระเป๋าเว็บหรือจ่ายออเดอร์ซ้ำไม่ได้
    // เงินเข้าบัญชีเบอร์เจ้าของเซิร์ฟนี้เท่านั้น ไม่ไหลไปเบอร์ร้านหลัก
    let redeemed;
    try {
        const { redeemTrueMoneyVoucher } = await import('../../lib/voucher.js');
        redeemed = await redeemTrueMoneyVoucher(DATA_DIR, voucherInput, cleanPhone, {
            source: 'guild_roleshop', guildId, discordUserId: user.id, guild: true
        });
    } catch (err) {
        console.error('RoleShop voucher error:', err?.message || err);
        return { ok: false, error: '⚠️ เช็กซองอั่งเปาไม่ได้ตอนนี้ กดซองเดิมอีกทีหรือทักแอดมินพร้อมเวลาที่กด' };
    }
    if (!redeemed.ok) return { ok: false, error: `❌ ${redeemed.error}` };

    const amount = money(redeemed.amount);
    // คีย์กันเติมซ้ำใช้แฮชของรหัสซอง ไม่เก็บรหัสซองจริงลงประวัติเงิน
    const topupKey = `guild-topup:${crypto.createHash('sha256').update(code).digest('hex')}`;
    const topupRef = String(store.FindGuildWalletTx(topupKey)?.ref || '').trim() || topupRefForCode(code);
    try {
        const credited = addGuildBalance(guildId, user.id, amount, {
            kind: 'guild_topup',
            ref: topupRef,
            note: 'เติมเงินด้วยซองอั่งเปา TrueMoney เข้ากระเป๋ายศ',
            idempotencyKey: topupKey
        });
        if (credited.duplicate && redeemed.duplicate) {
            return { ok: false, error: '❌ ซองอั่งเปานี้ใช้ไปแล้ว ไม่ได้เติมเงินซ้ำ' };
        }
        return {
            ok: true, amount, balance: credited.balance,
            payer: redeemed.payer || 'ไม่ระบุชื่อ', settings, ref: topupRef,
            duplicate: Boolean(redeemed.duplicate)
        };
    } catch (err) {
        if (err.code === 'WALLET_IDEMPOTENCY_CONFLICT' || err.code === 'GUILD_WALLET_IDEMPOTENCY_CONFLICT') {
            return { ok: false, error: '❌ ซองอั่งเปานี้ใช้ไปแล้ว ไม่ได้เติมเงินซ้ำ' };
        }
        console.error('RoleShop guild credit error:', err?.message || err);
        return { ok: false, error: '⚠️ รับซองไว้แล้วแต่เติมเข้ากระเป๋าเซิร์ฟไม่จบ กดซองเดิมอีกทีหรือทักแอดมิน' };
    }
}


// ซื้อยศเซิร์ฟไหนก็ได้ยศลูกค้าในเซิร์ฟหลักของร้านด้วย มอบทันทีหลังจ่ายสำเร็จ
// มียศอยู่แล้วไม่มอบซ้ำ ยศสูงกว่าบอท/สิทธิ์ผู้ดูแลถูกบล็อกและบอกเหตุผลตรง ๆ
async function grantMainGuildCustomerRole(interaction) {
    try {
        const out = await grantMainGuildRolesForOrder(
            interaction.client, config,
            { source: 'guild_role', title: 'ซื้อยศ', items: [] },
            interaction.user.id, 'meovvverse guild role purchase'
        );
        if (!out.entries?.length) return '';
        const entry = out.entries[0];
        if (out.granted.includes(entry.roleId) || out.already.includes(entry.roleId)) {
            return `\n👑 ${mainGuildRoleLine({ roleTitle: entry.title, guildName: out.guildName, confirmed: true })}`;
        }
        const problem = out.pending[0] || out.blocked[0];
        return problem ? `\n⏳ ${mainGuildRoleLine({ roleTitle: entry.title, guildName: out.guildName, pending: true })} (${problem.reason})` : '';
    } catch {
        return '';
    }
}

// ทุกทางซื้อยศ (ปุ่มยอดเงินและซองอั่งเปา) ผ่านตัวนี้ตัวเดียว
// กดพร้อมกันในโปรเซสเดียวกันรอผลรอบแรกแล้วคืนผลเดิม ไม่เริ่มรอบสอง
function grantGuildRoleOrder(interaction, item, settings) {
    const lockKey = `${interaction.guildId || interaction.guild?.id}:${interaction.user.id}:${item.roleId}`;
    const running = buying.get(lockKey);
    if (running) return running;
    const task = grantGuildRoleOrderOnce(interaction, item, settings)
        .finally(() => { if (buying.get(lockKey) === task) buying.delete(lockKey); });
    buying.set(lockKey, task);
    return task;
}

async function grantGuildRoleOrderOnce(interaction, item, settings) {
    const guild = interaction.guild;
    const member = interaction.member;
    if (!guild || !member) return { ok: false, error: 'คำสั่งนี้ใช้ได้เฉพาะในเซิร์ฟเวอร์' };

    const role = guild.roles.cache.get(item.roleId) || await guild.roles.fetch(item.roleId).catch(() => null);
    if (!role) return { ok: false, error: '❌ ไม่เจอยศนี้ในเซิร์ฟแล้ว แจ้งเจ้าของเซิร์ฟหน่อย' };

    const guard = await checkGrantableRole(guild, role);
    if (!guard.ok) return { ok: false, error: guard.error };

    // จองออเดอร์พร้อมหักเงินในฐานข้อมูล ผู้ซื้อ+เซิร์ฟ+ยศเดียวกันมีใบที่ยังเดินอยู่
    // ได้ใบเดียว กดพร้อมกันหรือกดซ้ำจึงหักครั้งเดียว ประวัติเงินแถวเดียว
    // เดิมสุ่มเลขอ้างอิงใหม่ทุกครั้ง คีย์กันซ้ำเลยไม่เคยชนกันสักรอบ
    // เลขกลางชุดเดียวกับหน้าร้านประจำเซิร์ฟและหน้าแอดมิน ไม่แยกเลขตามทางซื้อ
    const newRef = newOrderRef();
    const durationDays = durationDaysOf(item);
    const claim = store.ClaimGuildRoleOrder(guild.id, interaction.user.id, {
        itemId: item.id,
        roleId: role.id,
        price: item.price,
        ref: newRef,
        note: durationDays > 0 ? `ซื้อยศ ${item.title} อายุ ${durationDays} วัน` : `ซื้อยศ ${item.title}`,
        memberHasRole: member.roles.cache.has(role.id),
        durationDays,
        roleTitle: item.title,
        // ยศมีอายุมียศอยู่แล้วซื้อซ้ำได้ เป็นการต่ออายุจากวันเดิม
        renewTimed: durationDays > 0
    });

    if (claim.action === 'already_has') {
        return { ok: false, error: `✅ คุณมียศ **${role.name}** อยู่แล้ว ยศนี้เป็นแบบถาวร ไม่ต้องซื้อซ้ำ (ยังไม่ได้หักเงิน)` };
    }
    if (claim.action === 'insufficient') {
        const hasPhone = /^0[689]\d{8}$/.test(String(settings?.walletPhone || ''))
            && settings.walletPhone !== '0800000000';
        return {
            ok: false,
            error: `❌ ยอดเงินในเซิร์ฟนี้ไม่พอ (ราคา **${item.price}฿** / คงเหลือ **${claim.balance.toFixed(2)}฿**)\n`
                + (hasPhone
                    ? 'กดปุ่ม **🧧 เติมซองอั่งเปา** หรือ **↪️ โอนจากกระเป๋าเว็บ** บนแผงร้านยศ แล้วลองใหม่'
                    : 'เติมซองยังไม่เปิด รอเจ้าของตั้งเบอร์รับเงินก่อน แต่กดปุ่ม **↪️ โอนจากกระเป๋าเว็บ** บนแผงร้านยศ เอาเงินฝั่งเว็บเข้ามาซื้อได้เลย')
        };
    }
    if (claim.action === 'duplicate') {
        if (claim.granted) {
            // กดซ้ำหลังสำเร็จ คืนผลเดิมเลขอ้างอิงเดิม ไม่หักซ้ำ ไม่มอบซ้ำ
            // รอบก่อนอาจตายหลังมอบยศแต่ก่อนบันทึกวันหมดอายุ เติมให้ตรงนี้
            // เลขอ้างอิงเดิมบันทึกซ้ำไม่บวกวันซ้ำ
            let grant = null;
            try { grant = recordGrantForOrder(claim.order); } catch (err) {
                console.error('RoleShop record grant error:', err);
            }
            return {
                ok: true, duplicate: true, role, ref: claim.order.ref, remain: claim.balance,
                expiresAt: grant?.grant?.expiresAt || '', renewed: Boolean(grant?.renewed)
            };
        }
        return { ok: false, error: `⏳ รายการซื้อยศ **${role.name}** กำลังทำอยู่ (เลขออเดอร์: \`${claim.order.ref}\`) ไม่ได้หักเงินซ้ำ รอสักครู่แล้วเช็กยศอีกที` };
    }

    // charged = เพิ่งหักรอบนี้, resume = ใบเดิมหักไปแล้วรอบก่อนตายก่อนมอบยศ
    const ref = claim.order.ref;
    const price = claim.order.price;
    try {
        await member.roles.add(role, `meovv Role Shop (${item.title})`);
    } catch (err) {
        // คืนเงินตามราคาบนใบเดิมพร้อมปิดใบ เรียกซ้ำก็คืนรอบเดียว
        try {
            store.RefundGuildRoleOrder(ref, `คืนเงินซื้อยศ ${item.title} มอบยศไม่สำเร็จ`);
        } catch (refundErr) {
            console.error('RoleShop refund error:', refundErr);
            return { ok: false, error: `❌ มอบยศไม่สำเร็จ และคืนเงินอัตโนมัติไม่ผ่าน แจ้งแอดมินพร้อม เลขออเดอร์: \`${ref}\` ได้เลย` };
        }
        return { ok: false, error: `❌ มอบยศไม่สำเร็จ (คืนเงินเข้ากระเป๋าเซิร์ฟให้แล้ว): ${err.message}` };
    }
    // บันทึกวันหมดอายุก่อนปิดใบ พังตรงนี้ใบยังค้างอยู่ แอดมินกดปิดจาก
    // ปุ่มออเดอร์ยศค้างได้ ยศอยู่กับตัวแล้วและเงินหักไปแล้ว ไม่คืนเงินเอง
    let grant = null;
    try {
        grant = recordGrantForOrder(claim.order);
    } catch (err) {
        console.error('RoleShop record grant error:', err);
        return { ok: false, error: `⏳ มอบยศ **${role.name}** ให้แล้ว แต่บันทึกวันหมดอายุไม่สำเร็จ แจ้งแอดมินพร้อม เลขออเดอร์: \`${ref}\` ให้กดปิดออเดอร์ค้างให้ได้เลย (ไม่ต้องจ่ายซ้ำ)` };
    }
    store.CompleteGuildRoleOrder(ref);
    const remain = getGuildBalance(guild.id, interaction.user.id);
    if (settings.paymentLogChannelId) {
        await send(interaction.client, settings.paymentLogChannelId, {
            embeds: [
                new EmbedBuilder()
                    .setColor(0x22c55e)
                    .setTitle('👑 ขายยศสำเร็จ')
                    .setDescription(`ลูกค้า: <@${interaction.user.id}>\nแพ็กเกจ: **${item.title}** (<@&${role.id}>)\nราคา: \`${price}฿\`${grant?.grant?.expiresAt ? `\n${grant.renewed ? 'ต่ออายุถึง' : 'อายุถึง'}: ${expiryText(grant.grant.expiresAt)}` : ''}\nเลขออเดอร์: \`${ref}\``)
                    .setTimestamp()
            ]
        });
    }
    return {
        ok: true, duplicate: claim.action === 'resume', role, ref, remain,
        expiresAt: grant?.grant?.expiresAt || '', renewed: Boolean(grant?.renewed)
    };
}

// ยศสิทธิ์ผู้ดูแลขาย/มอบผ่านร้านไม่ได้ แม้แผงเก่าจะยังค้างอยู่
// และยศบอทต้องอยู่เหนือยศที่จะมอบ ไม่งั้น Discord ไม่ยอม
async function checkGrantableRole(guild, role) {
    const DANGEROUS = (1n << 3n) | (1n << 28n) | (1n << 4n) | (1n << 5n) | (1n << 2n) | (1n << 1n) | (1n << 29n);
    let roleBits = 0n;
    try { roleBits = BigInt(role.permissions?.bitfield ?? role.permissions ?? 0); } catch {}
    if (role.id === guild.id || role.managed || (roleBits & DANGEROUS) !== 0n) {
        return { ok: false, error: '❌ ยศนี้มีสิทธิ์ผู้ดูแล เลยขายผ่านร้านยศไม่ได้ (ยังไม่ได้หักเงิน)' };
    }
    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
    if (!me || me.roles.highest.position <= role.position) {
        return { ok: false, error: `❌ บอทให้ยศ **${role.name}** ไม่ได้ เพราะยศบอทอยู่ต่ำกว่า (ให้แอดมินลากยศบอทขึ้นเหนือยศที่ขายหน่อย)` };
    }
    return { ok: true };
}

// แอดมินกดปิด/คืนเงินใบเดียวกันพร้อมกัน รอผลรอบเดียวกัน
// ชั้นฐานข้อมูลกันคืนเงินซ้ำอีกชั้นอยู่แล้ว
const resolving = new Map();
function resolveOnce(ref, fn) {
    const running = resolving.get(ref);
    if (running) return running;
    const task = fn().finally(() => { if (resolving.get(ref) === task) resolving.delete(ref); });
    resolving.set(ref, task);
    return task;
}

const ORDER_STATUS_TH = {
    claimed: 'ค้างอยู่ (หักเงินแล้ว ยังไม่ปิดใบ)',
    granted: 'ปิดแล้ว มอบยศแล้ว',
    refunded: 'คืนเงินแล้ว',
    superseded: 'ปิดเป็นประวัติ (มีใบใหม่แทน)'
};

function orderLine(order) {
    const createdSec = Math.floor(Date.parse(order.createdAt || '') / 1000);
    const age = Number.isFinite(createdSec) ? ` · สั่งเมื่อ <t:${createdSec}:R>` : '';
    const dur = order.durationDays > 0 ? ` · อายุ ${order.durationDays} วัน` : ' · ถาวร';
    return `\`${order.ref}\` — <@${order.discordUserId}> · <@&${order.roleId}>${order.roleTitle ? ` (${order.roleTitle})` : ''} · ${order.price}฿${dur}${age}`;
}

function adminPendingPayload(guildId) {
    const pending = store.ListPendingGuildRoleOrders(guildId, 25);
    const lines = pending.length
        ? pending.map(orderLine)
        : ['ตอนนี้ไม่มีออเดอร์ยศค้างในเซิร์ฟนี้'];
    const components = [];
    if (pending.length) {
        components.push(new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId('meovv_roleorder_pick')
                .setPlaceholder('เลือกออเดอร์ค้างที่จะปิดหรือคืนเงิน')
                .addOptions(pending.map(order => ({
                    label: `${order.ref} · ${order.price}฿`.slice(0, 100),
                    value: order.ref,
                    description: `${order.roleTitle || 'ยศ'} · ผู้ซื้อ ${order.discordUserId}`.slice(0, 100)
                })))
        ));
    }
    components.push(new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('meovv_roleorder_find')
            .setLabel('ค้นด้วยเลขอ้างอิง')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId('meovv_roleorder_refresh')
            .setLabel('รีเฟรชรายการ')
            .setStyle(ButtonStyle.Secondary)
    ));
    return {
        content: `🛠 **ออเดอร์ยศค้างของเซิร์ฟนี้** (${pending.length} ใบ)\n${lines.join('\n')}\n\nเลือกใบด้านล่างเพื่อปิดออเดอร์ (มอบยศ+บันทึกวันหมดอายุ) หรือคืนเงินเข้ากระเป๋าเซิร์ฟของผู้ซื้อ กดซ้ำไม่คืนเงินซ้ำ`,
        components
    };
}

function adminOrderDetailPayload(order) {
    const components = [];
    if (order.status === 'claimed') {
        components.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`meovv_roleorder_close:${order.ref}`)
                .setLabel('ปิดออเดอร์ มอบยศให้เลย')
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId(`meovv_roleorder_refund:${order.ref}`)
                .setLabel(`คืนเงิน ${order.price}฿ เข้ากระเป๋าเซิร์ฟ`)
                .setStyle(ButtonStyle.Danger)
        ));
    }
    components.push(new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('meovv_roleorder_refresh')
            .setLabel('กลับไปรายการออเดอร์ค้าง')
            .setStyle(ButtonStyle.Secondary)
    ));
    return {
        content: `🛠 **ออเดอร์ยศ**\n${orderLine(order)}\nสถานะ: **${ORDER_STATUS_TH[order.status] || order.status}**${order.status === 'claimed' ? '\n\nปิดออเดอร์ = มอบยศให้ผู้ซื้อและบันทึกวันหมดอายุตามใบนี้\nคืนเงิน = คืนเข้ากระเป๋าเซิร์ฟของผู้ซื้อเต็มจำนวนตามใบ กดซ้ำไม่คืนซ้ำ' : '\nใบนี้จบแล้ว ทำรายการซ้ำไม่ได้'}`,
        components
    };
}

// หาใบเฉพาะของเซิร์ฟนี้ แอดมินเซิร์ฟอื่นเอาเลขอ้างอิงมาปิด/คืนเงินไม่ได้
function findOrderInGuild(guildId, ref) {
    const order = store.FindGuildRoleOrderByRef(String(ref || '').trim().toUpperCase());
    return order && order.guildId === guildId ? order : null;
}

async function dmBuyer(interaction, userId, content) {
    const user = await interaction.client.users.fetch(userId).catch(() => null);
    if (user) await user.send(content).catch(() => null);
}

async function closePendingRoleOrder(interaction, ref) {
    const guild = interaction.guild;
    const order = findOrderInGuild(guild.id, ref);
    if (!order) return { ok: false, error: `❌ ไม่พบออเดอร์ยศ \`${ref}\` ในเซิร์ฟนี้ เช็กเลขอ้างอิงอีกครั้ง` };
    if (order.status === 'granted') {
        let grant = null;
        try { grant = recordGrantForOrder(order); } catch {}
        return { ok: true, duplicate: true, order, expiresAt: grant?.grant?.expiresAt || '' };
    }
    if (order.status !== 'claimed') {
        return { ok: false, error: `ℹ️ ออเดอร์ \`${order.ref}\` ${ORDER_STATUS_TH[order.status] || order.status} ทำรายการซ้ำไม่ได้` };
    }
    const role = guild.roles.cache.get(order.roleId) || await guild.roles.fetch(order.roleId).catch(() => null);
    if (!role) return { ok: false, error: `❌ ไม่พบยศของออเดอร์ \`${order.ref}\` ในเซิร์ฟเวอร์แล้ว ปิดใบไม่ได้ กดคืนเงินให้ผู้ซื้อแทนได้เลย` };
    const guard = await checkGrantableRole(guild, role);
    if (!guard.ok) return { ok: false, error: guard.error };
    const member = await guild.members.fetch(order.discordUserId).catch(() => null);
    if (!member) return { ok: false, error: `❌ ผู้ซื้อออเดอร์ \`${order.ref}\` ไม่ได้อยู่ในเซิร์ฟเวอร์แล้ว มอบยศไม่ได้ กดคืนเงินเข้ากระเป๋าเซิร์ฟให้แทนได้เลย` };
    try {
        await member.roles.add(role, `meovv Role Shop แอดมินปิดออเดอร์ค้าง (${order.ref})`);
    } catch (err) {
        return { ok: false, error: `❌ มอบยศไม่สำเร็จ ออเดอร์ \`${order.ref}\` ยังค้างอยู่: ${err.message}` };
    }
    let grant = null;
    try {
        grant = recordGrantForOrder(order);
    } catch (err) {
        console.error('RoleShop admin close record grant error:', err);
        return { ok: false, error: `⏳ มอบยศให้แล้ว แต่บันทึกวันหมดอายุของออเดอร์ \`${order.ref}\` ไม่สำเร็จ ลองกดปิดอีกครั้งได้เลย ไม่หักเงินซ้ำ` };
    }
    const done = store.CompleteGuildRoleOrder(order.ref);
    if (!done.ok && !done.duplicate) {
        return { ok: false, error: `⏳ มอบยศให้แล้ว แต่ปิดออเดอร์ \`${order.ref}\` ไม่สำเร็จ (${done.reason || 'สถานะเปลี่ยนไปแล้ว'}) เช็กสถานะใบนี้อีกครั้งก่อนทำอะไรต่อ` };
    }
    const expiryLine = grant?.grant?.expiresAt ? `\n⏳ ${expiryText(grant.grant.expiresAt)}` : '';
    await dmBuyer(interaction, order.discordUserId,
        `✅ แอดมินปิดออเดอร์ยศให้แล้ว ได้ยศ **${role.name}** ในเซิร์ฟเวอร์ **${guild.name}**${expiryLine}\nเลขออเดอร์: \`${order.ref}\``);
    return { ok: true, duplicate: Boolean(done.duplicate), order: done.order || order, expiresAt: grant?.grant?.expiresAt || '' };
}

async function refundPendingRoleOrder(interaction, ref) {
    const guild = interaction.guild;
    const order = findOrderInGuild(guild.id, ref);
    if (!order) return { ok: false, error: `❌ ไม่พบออเดอร์ยศ \`${ref}\` ในเซิร์ฟนี้ เช็กเลขอ้างอิงอีกครั้ง` };
    if (order.status === 'refunded') {
        return { ok: true, duplicate: true, order, balance: getGuildBalance(guild.id, order.discordUserId) };
    }
    if (order.status !== 'claimed') {
        return { ok: false, error: `ℹ️ ออเดอร์ \`${order.ref}\` ${ORDER_STATUS_TH[order.status] || order.status} คืนเงินทางนี้ไม่ได้` };
    }
    const out = store.RefundGuildRoleOrder(order.ref, `แอดมินคืนเงินออเดอร์ยศค้าง (โดย ${interaction.user.id})`);
    if (!out.ok) return { ok: false, error: `❌ คืนเงินออเดอร์ \`${order.ref}\` ไม่สำเร็จ: ${out.reason || 'ลองใหม่'}` };
    if (!out.duplicate) {
        await dmBuyer(interaction, order.discordUserId,
            `↩️ แอดมินคืนเงินออเดอร์ยศ **${order.roleTitle || order.ref}** ในเซิร์ฟเวอร์ **${guild.name}** เข้ากระเป๋าเซิร์ฟให้แล้ว **${order.price} บาท**\nเลขออเดอร์: \`${order.ref}\` · ยอดคงเหลือในเซิร์ฟนี้: \`${out.balance.toFixed(2)} บาท\``);
    }
    return { ok: true, duplicate: Boolean(out.duplicate), order: out.order || order, balance: out.balance };
}

function isGuildManager(interaction) {
    return Boolean(
        (interaction.guild && interaction.guild.ownerId === interaction.user.id)
        || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
        || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
    );
}

async function Handle(interaction) {
    const id = String(interaction.customId || '');
    const guildId = interaction.guildId;
    if (!guildId) return;

    // แอดมินปิดหรือคืนเงินออเดอร์ยศค้างด้วยเลขอ้างอิง กดจากแผงร้านยศ
    // ทุกปุ่มเช็กสิทธิ์แอดมินของเซิร์ฟนี้ก่อนเสมอ
    if (id.startsWith('meovv_roleorder_')) {
        if (!isGuildManager(interaction)) {
            return interaction.reply({
                content: '🛠 ออเดอร์ยศค้างจัดการได้เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินของเซิร์ฟนี้',
                flags: MessageFlags.Ephemeral
            });
        }
        if (interaction.isButton() && id === 'meovv_roleorder_admin') {
            return interaction.reply({ ...adminPendingPayload(guildId), flags: MessageFlags.Ephemeral });
        }
        if (interaction.isButton() && id === 'meovv_roleorder_refresh') {
            return interaction.update(adminPendingPayload(guildId));
        }
        if (interaction.isStringSelectMenu() && id === 'meovv_roleorder_pick') {
            const order = findOrderInGuild(guildId, interaction.values[0]);
            if (!order) return interaction.update(adminPendingPayload(guildId));
            return interaction.update(adminOrderDetailPayload(order));
        }
        if (interaction.isButton() && id === 'meovv_roleorder_find') {
            return interaction.showModal(
                new ModalBuilder()
                    .setCustomId('meovv_roleorder_find_modal')
                    .setTitle('🛠 ค้นออเดอร์ยศด้วยเลขอ้างอิง')
                    .addComponents(
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('ref')
                                .setLabel('เลขออเดอร์ เช่น MV-XXXXXXXXXX')
                                .setStyle(TextInputStyle.Short)
                                .setRequired(true)
                                .setMaxLength(80)
                        )
                    )
            );
        }
        if (interaction.isModalSubmit() && id === 'meovv_roleorder_find_modal') {
            const ref = String(interaction.fields.getTextInputValue('ref') || '').trim().toUpperCase();
            const order = findOrderInGuild(guildId, ref);
            if (!order) {
                return interaction.reply({
                    content: `❌ ไม่พบออเดอร์ยศ \`${ref}\` ในเซิร์ฟนี้ เช็กเลขอ้างอิงอีกครั้ง`,
                    flags: MessageFlags.Ephemeral
                });
            }
            return interaction.reply({ ...adminOrderDetailPayload(order), flags: MessageFlags.Ephemeral });
        }
        if (interaction.isButton() && (id.startsWith('meovv_roleorder_close:') || id.startsWith('meovv_roleorder_refund:'))) {
            const closing = id.startsWith('meovv_roleorder_close:');
            const ref = id.slice(id.indexOf(':') + 1);
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const out = await resolveOnce(ref, () => (closing
                ? closePendingRoleOrder(interaction, ref)
                : refundPendingRoleOrder(interaction, ref)));
            if (!out.ok) return interaction.editReply(out.error);
            const backRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('meovv_roleorder_refresh')
                    .setLabel('ดูรายการออเดอร์ค้างต่อ')
                    .setStyle(ButtonStyle.Secondary)
            );
            if (closing) {
                const expiryLine = out.expiresAt ? `\n⏳ ${expiryText(out.expiresAt)}` : '';
                return interaction.editReply({
                    content: out.duplicate
                        ? `✅ ออเดอร์ \`${out.order.ref}\` ปิดไปก่อนแล้ว ไม่ได้ทำซ้ำ${expiryLine}`
                        : `✅ ปิดออเดอร์ \`${out.order.ref}\` แล้ว มอบยศ <@&${out.order.roleId}> ให้ <@${out.order.discordUserId}> แล้ว${expiryLine}`,
                    components: [backRow]
                });
            }
            return interaction.editReply({
                content: out.duplicate
                    ? `↩️ ออเดอร์ \`${out.order.ref}\` คืนเงินไปก่อนแล้ว ไม่ได้คืนซ้ำ ยอดผู้ซื้อในเซิร์ฟนี้ \`${out.balance.toFixed(2)} บาท\``
                    : `↩️ คืนเงินออเดอร์ \`${out.order.ref}\` ให้ <@${out.order.discordUserId}> แล้ว **${out.order.price} บาท** เข้ากระเป๋าเซิร์ฟ ยอดคงเหลือของผู้ซื้อ \`${out.balance.toFixed(2)} บาท\``,
                components: [backRow]
            });
        }
        return;
    }

    // ปุ่มตั้งเบอร์รับเงินบนแผง: พาแอดมินตั้งค่าทีละขั้น ไม่ต้องพิมพ์คำสั่ง
    if (interaction.isButton() && id === 'meovv_setup_phone') {
        if (!isGuildManager(interaction)) {
            return interaction.reply({
                content: '⚙️ เบอร์รับเงินตั้งได้เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินของเซิร์ฟนี้ — แจ้งแอดมินให้กดปุ่มนี้บนแผงร้านยศได้เลย',
                flags: MessageFlags.Ephemeral
            });
        }
        return interaction.showModal(
            new ModalBuilder()
                .setCustomId('meovv_setup_phone_modal')
                .setTitle('⚙️ ขั้นที่ 1/2 ตั้งเบอร์รับเงินร้านยศ')
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('phone')
                            .setLabel('เบอร์ TrueMoney Wallet 10 หลักของเซิร์ฟนี้')
                            .setStyle(TextInputStyle.Short)
                            .setPlaceholder('เช่น 09xxxxxxxx (เงินซองอั่งเปาจะเข้าบัญชีนี้)')
                            .setRequired(true)
                            .setMaxLength(13)
                    )
                )
        );
    }

    if (interaction.isModalSubmit() && id === 'meovv_setup_phone_modal') {
        if (!isGuildManager(interaction)) {
            return interaction.reply({ content: '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น', flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const phone = String(interaction.fields.getTextInputValue('phone') || '').replace(/\D/g, '');
        try {
            const storeManager = await require('./TestMode').getSharedStoreManager();
            if (!storeManager) throw new Error('บันทึกตั้งค่าไม่พร้อม ลองใหม่');
            const saved = storeManager.saveGuildSettings(guildId, { walletPhone: phone });
            const items = Array.isArray(saved.roleShopItems) ? saved.roleShopItems : [];
            return interaction.editReply({
                content: [
                    `✅ **ขั้นที่ 1 เสร็จแล้ว** บันทึกเบอร์รับเงิน \`${maskPhone(saved.walletPhone)}\` ให้เซิร์ฟนี้แล้ว`,
                    items.length
                        ? `**ขั้นที่ 2:** กดปุ่มด้านล่างส่งแผงร้านยศใหม่เข้าห้องนี้ ปุ่มเติมซองจะเปิดใช้ทันที เมนูเลือกยศซื้อด้วยยอดเงินได้อยู่แล้ว`
                        : '**ขั้นที่ 2:** ยังไม่มีรายการยศที่ขาย ไปเพิ่มยศและราคาที่หน้าเว็บ Studio หัวข้อร้านขายยศก่อน แล้วกดปุ่มด้านล่างส่งแผงใหม่'
                ].join('\n'),
                components: [new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('meovv_setup_send_panel')
                        .setLabel('ส่งแผงร้านยศใหม่เข้าห้องนี้').setStyle(ButtonStyle.Success),
                    new ButtonBuilder().setCustomId('meovv_test_panel')
                        .setLabel('เปิดแผงโหมดจำลอง').setStyle(ButtonStyle.Secondary)
                )]
            });
        } catch (err) {
            return interaction.editReply(`❌ ${err.message}\nกดปุ่ม **⚙️ ตั้งเบอร์รับเงิน** บนแผงร้านยศเพื่อลองใหม่ได้เลย`);
        }
    }

    if (interaction.isButton() && id === 'meovv_setup_send_panel') {
        if (!isGuildManager(interaction)) {
            return interaction.reply({ content: '❌ เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมินเท่านั้น', flags: MessageFlags.Ephemeral });
        }
        const settings = loadGuildSettings(guildId);
        const posted = await postOrUpdatePanel(interaction.channel, guildId, settings);
        return interaction.reply({
            content: posted ? '✅ วางแผงร้านยศเข้าห้องนี้แล้ว' : '✅ อัปเดตแผงร้านยศเดิมในห้องนี้แล้ว ไม่ได้โพสต์ซ้อน',
            flags: MessageFlags.Ephemeral
        });
    }

    if (interaction.isStringSelectMenu() && id === 'meovv_roleshop_pick') {
        // ตอบรับทันทีก่อนกู้รายการหรือโหลดระบบครั้งแรก งานหนักทำ
        // หลังตอบรับ ผลลัพธ์แก้ใบรอเฉพาะคนกดใบเดิม
        await interaction.deferReply({ flags: MessageFlags.Ephemeral })
            .catch(() => null);
        let settings = loadGuildSettings(guildId);
        let item = (settings.roleShopItems || []).find(x => x.id === interaction.values[0]);
        if (!item && interaction.message) {
            // ฐานกับสำเนาว่างแต่แผงที่กดยังโชว์รายการอยู่ กู้จากแผงใบนี้
            // เขียนกลับฐาน+สำเนาก่อน แล้วค่อยหารายการที่เลือกอีกครั้ง
            const panelItems = guildSettingsMerge.parseRoleShopPanelMessage(interaction.message);
            if (panelItems.length) {
                settings = await adoptRecoveredItems(
                    guildId, settings, panelItems,
                    interaction.message.editedTimestamp
                        || interaction.message.createdTimestamp || 0);
                item = (settings.roleShopItems || [])
                    .find(x => x.id === interaction.values[0]);
                if (!item) {
                    // รหัสรายการที่กู้มาไม่ตรงรหัสในเมนูเดิม (ชื่อบนแผง
                    // เปลี่ยนไปจากตัวเลือก) ใช้ลำดับตัวเลือกเดิมจับคู่
                    // รายการลำดับเดียวกันบนแผงใบเดียวกันแทน
                    const evidence = guildSettingsMerge
                        .parseRoleShopPanelEvidence(interaction.message);
                    const index = evidence.options
                        .findIndex(opt => opt.id === interaction.values[0]);
                    if (index >= 0) {
                        item = (settings.roleShopItems || [])[index] || null;
                    }
                }
            }
        }
        if (!item) return interaction.editReply({ content: '❌ ไม่พบรายการยศนี้แล้ว' });

        const bal = getGuildBalance(guildId, interaction.user.id);
        const embedColor = /^#[0-9a-fA-F]{6}$/.test(String(settings.embedColor || '')) ? settings.embedColor : (config.Color || '#e12d84');
        const durationDays = durationDaysOf(item);
        const activeGrant = durationDays > 0
            ? store.GetActiveTimedRoleGrant(guildId, interaction.user.id, item.roleId)
            : null;
        const hasRole = Boolean(interaction.member?.roles?.cache?.has(item.roleId));
        const statusLine = activeGrant
            ? `\n**ยศนี้ของคุณ:** ${expiryText(activeGrant.expiresAt)}\nซื้ออีกครั้งคือต่ออายุ บวก ${durationDays} วันจากวันหมดอายุเดิม เวลาที่เหลืออยู่ไม่หาย`
            : (hasRole && durationDays > 0
                ? `\n**หมายเหตุ:** คุณมียศนี้อยู่แล้ว ซื้อรายการนี้จะเริ่มนับอายุ ${durationDays} วันจากวันนี้`
                : '');
        // ไม่มีเบอร์รับเงิน จ่ายซองไม่ได้ ปุ่มนั้นต้องไม่โผล่ให้กดแล้วพัง
        // ปุ่มซื้อด้วยยอดเงินในเซิร์ฟใช้ได้ตามปกติ
        const hasPhone = /^0[689]\d{8}$/.test(String(settings.walletPhone || ''))
            && settings.walletPhone !== '0800000000';
        const payLine = hasPhone ? '' : '\nจ่ายจากยอดเงินในเซิร์ฟนี้ได้เลย เติมซองรอเจ้าของตั้งเบอร์รับเงินก่อน';
        let webBal = null;
        try { webBal = store.WalletBalances(guildId, interaction.user.id).webBalance; } catch {}
        const webLine = webBal !== null
            ? `\n**กระเป๋าเว็บของคุณ:** \`${webBal.toFixed(2)} บาท\`${bal < Number(item.price || 0) && webBal > 0 ? ' โอนเข้ากระเป๋าเซิร์ฟนี้ก่อนซื้อได้ กดปุ่มโอนด้านล่าง' : ''}`
            : '';
        const embed = new EmbedBuilder()
            .setColor(embedColor)
            .setTitle(`👑 ${item.title}`)
            .setDescription(`${item.description || 'รับยศอัตโนมัติทันทีหลังจ่ายเงิน'}\n\n**ยศที่จะได้รับ:** <@&${item.roleId}>\n**อายุ:** ${durationDays > 0 ? `${durationDays} วัน หมดอายุแล้วบอทถอดยศและแจ้งเตือนให้` : 'ถาวร'}\n**ราคา:** \`${item.price} บาท\`\n**ยอดเงินของคุณในเซิร์ฟนี้:** \`${bal.toFixed(2)} บาท\`${webLine}${statusLine}${payLine}`);
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`meovv_roleshop_buy:${item.id}`)
                .setLabel(activeGrant ? `ต่ออายุด้วยยอดเงิน (${item.price}฿)` : `ซื้อด้วยยอดเงิน (${item.price}฿)`)
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId('meovv_guild_xfer')
                .setLabel('โอนจากกระเป๋าเว็บ')
                .setStyle(ButtonStyle.Secondary),
            ...(hasPhone ? [
                new ButtonBuilder()
                    .setCustomId(`meovv_roleshop_voucher:${item.id}`)
                    .setLabel('จ่ายด้วยซองอั่งเปาทันที')
                    .setStyle(ButtonStyle.Primary)
            ] : [])
        );
        return interaction.editReply({ embeds: [embed], components: [row] });
    }

    if (interaction.isButton() && id === 'meovv_guild_bal') {
        return showGuildBalance(interaction);
    }

    if (interaction.isButton() && id === 'meovv_guild_xfer') {
        let webBal = 0;
        try { webBal = store.WalletBalances(guildId, interaction.user.id).webBalance; } catch {}
        if (!(webBal > 0)) {
            return interaction.reply({
                content: '🌐 กระเป๋าเว็บของคุณตอนนี้ไม่มีเงินให้โอน เติมเงินที่หน้าร้านบนเว็บก่อน แล้วกลับมากดโอนได้เลย',
                flags: MessageFlags.Ephemeral
            });
        }
        return interaction.showModal(
            new ModalBuilder()
                .setCustomId('meovv_guild_xfer_modal')
                .setTitle('โอนจากกระเป๋าเว็บเข้ากระเป๋าเซิร์ฟนี้')
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('amount')
                            .setLabel(`จำนวนเงิน (บาท) กระเป๋าเว็บมี ${webBal.toFixed(2)} บาท`)
                            .setStyle(TextInputStyle.Short)
                            .setPlaceholder(`เช่น ${webBal.toFixed(2)}`)
                            .setRequired(true)
                    )
                )
        );
    }

    if (interaction.isModalSubmit() && id === 'meovv_guild_xfer_modal') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const amount = money(String(interaction.fields.getTextInputValue('amount') || '').replace(/,/g, ''));
        if (!(amount > 0)) {
            return interaction.editReply('❌ ใส่จำนวนเงินเป็นตัวเลขให้ถูกหน่อย เช่น 39 หรือ 39.50');
        }
        try {
            const out = store.TransferWebToGuild(guildId, interaction.user.id, amount, {
                idempotencyKey: `interaction:${interaction.id}`
            });
            return interaction.editReply(
                `✅ โอน **${out.amount.toFixed(2)} บาท** จากกระเป๋าเว็บเข้ากระเป๋าเซิร์ฟนี้แล้ว\n`
                + `👛 กระเป๋าเซิร์ฟนี้คงเหลือ **${out.guildBalance.toFixed(2)} บาท** เลือกยศซื้อได้เลย\n`
                + `🌐 กระเป๋าเว็บคงเหลือ **${out.webBalance.toFixed(2)} บาท**`
            );
        } catch (err) {
            if (err.code === 'INSUFFICIENT_BALANCE') {
                let webBal = 0;
                try { webBal = store.WalletBalances(guildId, interaction.user.id).webBalance; } catch {}
                return interaction.editReply(`❌ กระเป๋าเว็บมีแค่ **${webBal.toFixed(2)} บาท** โอนเกินยอดไม่ได้ ใส่จำนวนไม่เกินยอดนี้แล้วลองใหม่`);
            }
            return interaction.editReply(`❌ โอนไม่สำเร็จ: ${err.message}`);
        }
    }

    if (interaction.isButton() && id === 'meovv_guild_topup') {
        return interaction.showModal(
            new ModalBuilder()
                .setCustomId('meovv_guild_topup_modal')
                .setTitle('🧧 เติมเงินซองอั่งเปา (เข้าเซิร์ฟนี้)')
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('link')
                            .setLabel('วางลิงก์ซองอั่งเปา TrueMoney')
                            .setStyle(TextInputStyle.Short)
                            .setPlaceholder('https://gift.truemoney.com/campaign/?v=...')
                            .setRequired(true)
                    )
                )
        );
    }

    if (interaction.isButton() && id.startsWith('meovv_roleshop_voucher:')) {
        const itemId = id.slice('meovv_roleshop_voucher:'.length);
        return interaction.showModal(
            new ModalBuilder()
                .setCustomId(`meovv_roleshop_voucher_modal:${itemId}`)
                .setTitle('🧧 จ่ายด้วยซองอั่งเปา & รับยศทันที')
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('link')
                            .setLabel('วางลิงก์ซองอั่งเปา TrueMoney')
                            .setStyle(TextInputStyle.Short)
                            .setPlaceholder('https://gift.truemoney.com/campaign/?v=...')
                            .setRequired(true)
                    )
                )
        );
    }

    if (interaction.isModalSubmit() && id === 'meovv_guild_topup_modal') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const link = interaction.fields.getTextInputValue('link');
        const res = await redeemToGuildPhone(guildId, interaction.user, link);
        if (!res.ok) return interaction.editReply(res.error);

        if (res.settings.paymentLogChannelId) {
            await send(interaction.client, res.settings.paymentLogChannelId, {
                embeds: [
                    new EmbedBuilder()
                        .setColor(0x22c55e)
                        .setTitle('🧧 เติมเงินเข้าเซิร์ฟเวอร์สำเร็จ')
                        .setDescription(`ลูกค้า: <@${interaction.user.id}>\nจำนวนเงิน: \`${res.amount}฿\`\nผู้โอน: \`${res.payer}\`\nเลขรายการเติมเงิน: \`${res.ref}\``)
                        .setTimestamp()
                ]
            });
        }
        return interaction.editReply(`✅ เงินเข้าจริงแล้ว **+${res.amount} บาท** เข้ากระเป๋าเซิร์ฟนี้\nเลขรายการเติมเงิน: \`${res.ref}\`\nยอดคงเหลือในเซิร์ฟนี้: **${res.balance.toFixed(2)} บาท**\nยอดนี้ใช้ซื้อยศในเซิร์ฟนี้ได้เลย เลือกยศจากแผงร้านยศ`);
    }

    if (interaction.isModalSubmit() && id.startsWith('meovv_roleshop_voucher_modal:')) {
        const itemId = id.slice('meovv_roleshop_voucher_modal:'.length);
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const link = interaction.fields.getTextInputValue('link');
        const res = await redeemToGuildPhone(guildId, interaction.user, link);
        if (!res.ok) return interaction.editReply(res.error);

        const item = (res.settings.roleShopItems || []).find(x => x.id === itemId);
        if (!item) {
            return interaction.editReply(`✅ เงินเข้าจริงแล้ว **+${res.amount} บาท** เข้ากระเป๋าเซิร์ฟนี้ แต่ไม่พบรายการยศนี้แล้ว ยอดคงเหลือ ${res.balance.toFixed(2)} บาท ใช้ซื้อยศอื่นในเซิร์ฟนี้ได้เลย`);
        }
        const orderOut = await grantGuildRoleOrder(interaction, item, res.settings);
        if (!orderOut.ok) {
            const stillDue = Math.max(0, Math.round((Number(item.price || 0) - Number(res.balance || 0)) * 100) / 100);
            const mismatch = stillDue > 0
                ? voucherAmountMismatchMessage({ amountReceived: res.amount, dueBefore: item.price, stillDue })
                : `เงินเข้าจริงแล้ว +${res.amount} บาท เข้ากระเป๋าเซิร์ฟนี้ คงเหลือ ${res.balance.toFixed(2)} บาท`;
            return interaction.editReply(`✅ ${mismatch}\n${orderOut.error}`);
        }
        const mainRoleLine = await grantMainGuildCustomerRole(interaction);
        const expiryLine = orderOut.expiresAt ? `\n⏳ ${orderOut.renewed ? 'ต่ออายุแล้ว ' : ''}${expiryText(orderOut.expiresAt)}` : '';
        if (orderOut.duplicate) {
            return interaction.editReply(`✅ เงินเข้าจริงแล้ว **+${res.amount} บาท** รายการซื้อยศเดิมทำสำเร็จไปแล้ว ไม่หักเงินซ้ำ ได้ยศ <@&${orderOut.role.id}> ในเซิร์ฟนี้แล้ว${expiryLine}${mainRoleLine}\nเลขออเดอร์: \`${orderOut.ref}\` · ยอดคงเหลือในเซิร์ฟนี้: \`${orderOut.remain.toFixed(2)} บาท\``);
        }
        return interaction.editReply(`✅ เงินเข้าจริงแล้ว **+${res.amount} บาท** สิทธิ์ออกแล้ว ได้ยศ <@&${orderOut.role.id}> ในเซิร์ฟนี้ทันที${expiryLine}${mainRoleLine}\nใช้ห้องและสิทธิ์ของยศนี้ในเซิร์ฟนี้ได้เลย\nเลขออเดอร์: \`${orderOut.ref}\` · ยอดคงเหลือในเซิร์ฟนี้: \`${orderOut.remain.toFixed(2)} บาท\``);
    }

    if (interaction.isButton() && id.startsWith('meovv_roleshop_buy:')) {
        const itemId = id.slice('meovv_roleshop_buy:'.length);
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const settings = loadGuildSettings(guildId);
        const item = (settings.roleShopItems || []).find(x => x.id === itemId);
        if (!item) return interaction.editReply('❌ ไม่พบรายการยศนี้แล้ว');
        // ตัวกันกดซ้ำอยู่ใน grantGuildRoleOrder ใช้ร่วมกับทางจ่ายซองอั่งเปา
        const out = await grantGuildRoleOrder(interaction, item, settings);
        if (!out.ok) return interaction.editReply(out.error);
        const mainRoleLine = await grantMainGuildCustomerRole(interaction);
        const expiryLine = out.expiresAt ? `\n⏳ ${out.renewed ? 'ต่ออายุแล้ว ' : ''}${expiryText(out.expiresAt)}` : '';
        if (out.duplicate) {
            return interaction.editReply(`✅ รายการเดิมทำเสร็จแล้ว ไม่หักเงินซ้ำ ได้ยศ <@&${out.role.id}> แล้ว${expiryLine}${mainRoleLine}\nเลขออเดอร์: \`${out.ref}\` · ยอดคงเหลือในเซิร์ฟนี้: \`${out.remain.toFixed(2)} บาท\``);
        }
        return interaction.editReply(`✅ ${out.renewed ? 'ต่ออายุ' : 'ซื้อ'} **${item.title}** สำเร็จ! ได้ยศ <@&${out.role.id}> แล้ว${expiryLine}${mainRoleLine}\nเลขออเดอร์: \`${out.ref}\` · ยอดคงเหลือในเซิร์ฟนี้: \`${out.remain.toFixed(2)} บาท\``);
    }
}

// วางแผงร้านยศแบบไม่ซ้อน: ใช้ล็อกตัวเดียวกับชั้นบอทหลัก กดส่งพร้อมกัน
// สองทางจะได้เรียงคิวกันจริง เจอแผงเดิมของบอทตัวนี้แก้ใบล่าสุดและลบ
// ใบซ้ำของตัวเองทิ้ง แก้ใบเดิมไม่ได้ส่งใบใหม่ก่อนแล้วค่อยลบใบเก่า
// คืน true เมื่อโพสต์ใหม่จริง
let panelDedupePromise = null;
function loadPanelDedupe() {
    if (!panelDedupePromise) {
        panelDedupePromise = import('../../lib/panelDedupe.js').catch(() => null);
    }
    return panelDedupePromise;
}

// เขียนรายการที่กู้ได้กลับไฟล์สำเนา ใช้ตอนตัวจัดการร้านร่วมยังไม่พร้อม
// เก็บเซิร์ฟอื่นไว้ครบ ค่าว่างของเซิร์ฟนี้ห้ามทับรายการที่เพิ่งกู้มา
function writeRecoveredItemsToMirror(guildId, items) {
    try {
        let all = {};
        try {
            const parsed = JSON.parse(fs.readFileSync(GUILD_SETTINGS_PATH, 'utf8'));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) all = parsed;
        } catch {}
        const prev = all[guildId] && typeof all[guildId] === 'object' ? all[guildId] : {};
        all[guildId] = {
            ...prev,
            roleShopItems: items,
            roleShopClearedAt: '',
            updatedAt: new Date().toISOString()
        };
        const tmp = `${GUILD_SETTINGS_PATH}.${process.pid}.${Date.now().toString(36)}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(all, null, 2));
        fs.renameSync(tmp, GUILD_SETTINGS_PATH);
    } catch {}
}

// รับรายการที่กู้จากแผงเดิมเข้าชุดค่าจริง: เขียนกลับฐานและไฟล์สำเนา
// ผ่านตัวจัดการร้านร่วม ตัวนั้นปฏิเสธเองถ้าเจ้าของลบหมดหลังวางแผง
async function adoptRecoveredItems(guildId, settings, items, panelTimestampMs = 0) {
    const current = settings && typeof settings === 'object'
        ? settings : loadGuildSettings(guildId);
    if (!items.length || guildSettingsMerge.roleShopItemsOf(current).length) {
        return current;
    }
    if (!guildSettingsMerge.canRecoverFromPanel(current, panelTimestampMs)) {
        return current;
    }
    try {
        const storeManager = await require('./TestMode').getSharedStoreManager();
        if (storeManager?.adoptRecoveredRoleShopItems) {
            const saved = storeManager.adoptRecoveredRoleShopItems(
                guildId, items, panelTimestampMs);
            if (saved && guildSettingsMerge.roleShopItemsOf(saved).length) {
                return guildSettingsMerge.mergeGuildSettings(saved, current);
            }
            if (saved) return saved;
        }
    } catch {}
    writeRecoveredItemsToMirror(guildId, items);
    return { ...current, roleShopItems: items, roleShopClearedAt: '' };
}

// ฐานกับสำเนาว่างหมดแต่แผงเดิมในห้องนี้ยังโชว์รายการครบ
// อ่านรายการจากแผงเดิมกลับมาก่อนวางแผงใหม่ทุกครั้ง ไม่งั้นการรีเฟรช
// แผงครั้งเดียวจะแก้แผงเดิมเป็นว่างและหลักฐานชุดสุดท้ายหายไปเลย
async function recoverRoleShopItemsFromChannel(channel, guildId, settings = null) {
    const current = settings && typeof settings === 'object'
        ? guildSettingsMerge.mergeGuildSettings(settings, loadGuildSettings(guildId))
        : loadGuildSettings(guildId);
    if (guildSettingsMerge.roleShopItemsOf(current).length) return current;
    if (!channel?.messages?.fetch) return current;
    const dedupe = await loadPanelDedupe();
    const botUserId = channel.client?.user?.id || '';
    const markers = ['meovv_guild_bal', 'meovv_roleshop_pick', 'meovv_guild_topup'];
    // อ่านลึกเท่าตัวแก้แผง แผงเดิมจมเกิน 50 ข้อความในห้องหน้าร้าน
    // ต้องเจอก่อนแก้แผงเป็นว่าง ไม่งั้นหลักฐานชุดสุดท้ายหายถาวร
    const { candidates } = await guildSettingsMerge
        .fetchPanelCandidateMessages(channel, message => (dedupe?.isBotPanelMessage
            ? dedupe.isBotPanelMessage(message, botUserId, markers)
            : String(message.author?.id || '') === String(botUserId)));
    for (const message of candidates) {
        const items = guildSettingsMerge.parseRoleShopPanelMessage(message);
        const panelMs = message.editedTimestamp || message.createdTimestamp || 0;
        // แผงใบนี้เก่ากว่าเครื่องหมายลบ ไล่ใบถัดไปก่อนสรุปว่ากู้ไม่ได้
        if (items.length
            && guildSettingsMerge.canRecoverFromPanel(current, panelMs)) {
            return adoptRecoveredItems(guildId, current, items, panelMs);
        }
    }
    // ข้อความรายการบนแผงเดิมโดนแก้เป็นว่างไปแล้ว แต่เมนูเลือกยศ
    // หรือช่องจำนวนรายการยังเหลือ เป็นหลักฐานว่าเคยขายจริง
    // ตั้งรายการเดิมกลับคู่กับยศจริงในเซิร์ฟเวอร์ ราคาเดิมจากเมนู
    // หรือสามขั้น 59/99/149 บาท แผงว่างล้วนของเซิร์ฟใหม่ไม่มี
    // หลักฐานนี้ จึงไม่ถูกเดารายการให้ เจ้าของลบหมดเองหลังวางแผง
    // เวลาแผงเก่ากว่าเครื่องหมายลบ ตัวรับรายการข้างล่างปฏิเสธเอง
    // ส่วนแผงที่ยังโชว์เมนูหลังเวลาลบคือรายการกลับมาขายอีกจริง
    // เครื่องหมายเก่าห้ามกลบหลักฐานนั้นตลอดไป
    const guildRoles = [...(channel.guild?.roles?.cache?.values() || [])]
        .map(role => ({
            id: String(role.id || ''),
            name: String(role.name || ''),
            managed: Boolean(role.managed),
            dangerous: [
                PermissionFlagsBits.Administrator,
                PermissionFlagsBits.ManageRoles,
                PermissionFlagsBits.ManageGuild,
                PermissionFlagsBits.BanMembers,
                PermissionFlagsBits.KickMembers,
                PermissionFlagsBits.ManageChannels
            ].some(flag => Boolean(role.permissions?.has?.(flag)))
        }));
    for (const message of candidates) {
        const panelMs = message.editedTimestamp || message.createdTimestamp || 0;
        if (!guildSettingsMerge.canSeedFromPanelEvidence(current, panelMs)) {
            continue;
        }
        const evidence = guildSettingsMerge.parseRoleShopPanelEvidence(message);
        const seeded = guildSettingsMerge
            .seedRoleShopItemsFromPanelEvidence(evidence, guildRoles);
        if (seeded.length) {
            return adoptRecoveredItems(guildId, current, seeded, panelMs);
        }
    }
    return current;
}

async function postOrUpdatePanel(channel, guildId, settings = null) {
    if (!channel?.isTextBased?.()) return false;
    // ชุดปัจจุบันว่างต้องกู้จากแผงเดิมในห้องนี้ก่อนแก้แผงเดิมเป็นว่าง
    settings = await recoverRoleShopItemsFromChannel(channel, guildId, settings)
        .catch(() => settings);
    const dedupe = await loadPanelDedupe();
    if (dedupe?.postPanelOnce) {
        // ตัวกลางเดียวกับแผงอื่น ตรวจสิทธิ์อ่านประวัติก่อนสรุปไม่มีแผงเดิม
        // ส่งแล้วสแกนซ้ำลบใบซ้ำของบอทเองเหลือใบเดียว
        const result = await dedupe.postPanelOnce({
            channel,
            botUserId: channel.client?.user?.id || '',
            markers: ['meovv_guild_bal', 'meovv_roleshop_pick', 'meovv_guild_topup'],
            payload: RoleShopPanel(guildId, settings)
        });
        return Boolean(result.posted);
    }
    const run = () => postOrUpdatePanelOnce(channel, guildId, settings, dedupe);
    return dedupe ? dedupe.sharedPanelLock().run(`${channel.id}:meovv_guild_bal`, run) : run();
}

async function postOrUpdatePanelOnce(channel, guildId, settings = null, dedupe = null) {
    const payload = RoleShopPanel(guildId, settings);
    const botUserId = channel.client?.user?.id || '';
    const markers = ['meovv_guild_bal', 'meovv_roleshop_pick', 'meovv_guild_topup'];
    const recent = await channel.messages.fetch({ limit: 100 }).catch(() => null);
    const found = recent
        ? [...recent.values()]
            .filter(m => dedupe
                ? dedupe.isBotPanelMessage(m, botUserId, markers)
                : String(m.author?.id || '') === String(botUserId))
            .sort((a, b) => (b.createdTimestamp || 0) - (a.createdTimestamp || 0))
        : [];
    if (found.length) {
        const [keeper, ...duplicates] = found;
        const editPayload = dedupe?.normalizePanelEditPayload
            ? dedupe.normalizePanelEditPayload(payload)
            : { content: null, ...payload };
        const editedMessage = await keeper.edit(editPayload).catch(() => null);
        if (editedMessage) {
            for (const duplicate of duplicates) {
                await duplicate.delete().catch(() => null);
            }
            // แผงเก่าแบบ embed แก้ทับเป็น V2 ไม่ได้ ตัวแก้ส่งใบใหม่แทน
            // แล้วลบใบเก่าให้ ผลลัพธ์ต้องบอกว่าโพสต์ใบใหม่จริง
            return String(editedMessage.id || keeper.id) !== String(keeper.id);
        }
        // แก้ใบเดิมไม่ได้ ส่งใบใหม่ให้สำเร็จก่อนแล้วค่อยลบใบเก่าของบอทเอง
        await channel.send(payload);
        for (const old of found) {
            await old.delete().catch(() => null);
        }
        return true;
    }
    await channel.send(payload);
    return true;
}

// แผงหลักกดเช็กเงินครั้งเดียวเห็นยอดเลย ใช้ข้อความเดียวกับปุ่มบนแผงร้านยศ
function showGuildBalance(interaction) {
    const guildId = interaction.guildId;
    const bal = getGuildBalance(guildId, interaction.user.id);
    let webBal = null;
    try { webBal = store.WalletBalances(guildId, interaction.user.id).webBalance; } catch {}
    const myGrants = store.ListMyTimedRoleGrants(guildId, interaction.user.id);
    const grantLines = myGrants.length
        ? `\n\n👑 **ยศมีอายุของคุณในเซิร์ฟนี้**\n${myGrants.map(g => `• <@&${g.roleId}>${g.roleTitle ? ` (${g.roleTitle})` : ''} — ${expiryText(g.expiresAt)}`).join('\n')}\nต่ออายุได้จากเมนูเลือกยศบนแผงร้านยศ บวกวันจากวันหมดอายุเดิม`
        : '';
    const lines = [
        `👛 **กระเป๋าเซิร์ฟ ${interaction.guild?.name || 'นี้'}**: \`${bal.toFixed(2)} บาท\` ใช้ซื้อยศในเซิร์ฟนี้`,
        webBal !== null
            ? `🌐 **กระเป๋าเว็บ**: \`${webBal.toFixed(2)} บาท\` ใช้จ่ายหน้าร้านกับตะกร้าใน Discord`
            : '',
        'สองยอดแยกกันเพราะเงินคนละร้าน โอนจากกระเป๋าเว็บเข้ากระเป๋าเซิร์ฟนี้ได้ กดปุ่มด้านล่างเลย โอนกลับไม่ได้'
    ].filter(Boolean).join('\n');
    return interaction.reply({
        content: `${lines}${grantLines}`,
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('meovv_guild_xfer')
                .setLabel('โอนจากกระเป๋าเว็บเข้ากระเป๋าเซิร์ฟนี้')
                .setStyle(ButtonStyle.Primary)
                .setDisabled(!(webBal > 0))
        )],
        flags: MessageFlags.Ephemeral
    });
}

// หลักฐานออเดอร์เดิมสำหรับกู้รายการยศขายเมื่อแผงกับฐานว่างหมด:
// ออเดอร์จริงซื้อยศด้วยกระเป๋าเซิร์ฟ (guild_role_orders) กับออเดอร์
// จำลอง (test_orders ใน cat_cards.db และใบรุ่นเก่าใน meovv.db)
// คืนเฉพาะชื่อยศ ราคา รหัสยศ อายุ และสถานะ เรียงใหม่สุดก่อน
// ไม่คืนข้อมูลผู้ซื้อหรือยอดเงิน ตัวตัดสินว่าใบไหนใช้เป็นหลักฐานได้
// อยู่ที่ตัววางแผนกู้กลาง (lib/autoSetup.js) ที่เดียว
function loadRoleShopOrderEvidence(guildId) {
    const gid = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(gid)) return [];
    const out = [];
    try {
        for (const order of store.ListGuildRoleOrders(gid, 300) || []) {
            out.push({
                roleTitle: order.roleTitle || '',
                price: Number(order.price) || 0,
                roleId: order.roleId || '',
                durationDays: Number(order.durationDays) || 0,
                status: order.status || '',
                isTest: false,
                createdAt: order.createdAt || ''
            });
        }
    } catch {}
    for (const file of ['cat_cards.db', 'meovv.db']) {
        let db = null;
        try {
            const dbPath = path.join(DATA_DIR, file);
            if (!fs.existsSync(dbPath)) continue;
            const { DatabaseSync } = require('node:sqlite');
            db = new DatabaseSync(dbPath, { readOnly: true });
            db.exec('PRAGMA busy_timeout = 2000;');
            const hasTable = db.prepare(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'test_orders'"
            ).get();
            if (!hasTable) continue;
            const rows = db.prepare(
                `SELECT item_title, role_id, price, status, created_at
                 FROM test_orders WHERE guild_id = ?
                 ORDER BY created_at DESC LIMIT 300`
            ).all(gid);
            for (const row of rows) {
                out.push({
                    roleTitle: row.item_title || '',
                    price: Number(row.price) || 0,
                    roleId: row.role_id || '',
                    durationDays: 0,
                    status: row.status || '',
                    isTest: true,
                    createdAt: row.created_at || ''
                });
            }
        } catch {} finally {
            try { db?.close(); } catch {}
        }
    }
    return out.sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

module.exports = {
    RoleShopPanel,
    postOrUpdatePanel,
    recoverRoleShopItemsFromChannel,
    loadRoleShopOrderEvidence,
    loadGuildSettings,
    Handle,
    getGuildBalance,
    showGuildBalance,
    maskPhone
};
