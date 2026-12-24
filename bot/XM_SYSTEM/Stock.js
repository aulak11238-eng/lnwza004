// /stock ร้านหลัก — ใช้สต็อก/ออเดอร์แหล่งเดียวกับเว็บ (lib/store.js, SQLite เดียวกัน)
// เดิมไฟล์นี้อ่าน-ตัดคีย์จาก stock.json เอง คนละแหล่งกับเว็บ ขายแล้วเว็บไม่รู้
// รอบซิงก์ถัดไปคีย์ที่ขายไปแล้วกลับมาโผล่ ขายซ้ำได้ ตอนนี้ซื้อผ่านออเดอร์จริง:
// สร้างออเดอร์ (จองสต็อก) -> หักกระเป๋า -> ส่งของ เงินไม่พอ = ยกเลิกคืนการจอง
const path = require('path');
const { ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } = require('discord.js');
const config = require('../config.js');
const { send } = require('./Shop');

const ROOT_DIR = path.join(__dirname, '..', '..');
const BOT_DIR = path.join(__dirname, '..');
const buying = new Set();


const DISCORD_ID_RE = /^\d{15,22}$/;

// เซิร์ฟปลายทางที่บันทึกไว้ในออเดอร์ ใช้เปิดสิทธิ์และมอบยศสินค้า
// อ่านจากช่อง guildId ก่อน รองลงมาคือรายการย่อยและป้ายในหมายเหตุ
// ไม่ใช้เซิร์ฟที่กดปุ่มแทนปลายทางที่บันทึกไว้เด็ดขาด
function destinationGuildIdForStockOrder(order) {
    const direct = String(order?.guildId || order?.guild_id || '').trim();
    if (DISCORD_ID_RE.test(direct)) return direct;
    const itemGuild = String((Array.isArray(order?.items) ? order.items : [])
        .find(i => DISCORD_ID_RE.test(String(i?.guildId || '').trim()))?.guildId || '').trim();
    if (itemGuild) return itemGuild;
    const note = String(order?.note || '');
    const labeled = note.match(/เซิร์ฟเวอร์ที่จะเปิดสิทธิ์:\s*(\d{15,22})\b/)
        || note.match(/(?:guild|เซิร์ฟ(?:เวอร์)?(?:\s*id)?)\s*[:#]\s*(\d{15,22})/i);
    return labeled ? labeled[1] : '';
}

let storePromise = null;
let storeOverride = null;

function loadStore() {
    if (storeOverride) return Promise.resolve(storeOverride);
    if (!storePromise) {
        storePromise = import('../../lib/store.js')
            // โฟลเดอร์ข้อมูลเดียวกับเว็บเสมอ ไม่ค้างที่โฟลเดอร์เดิม
            // เมื่อมีการตั้งค่าแยกไว้ ไม่งั้นสต็อกสองฝั่งแยกไฟล์กัน
            .then(lib => lib.createStoreManager(ROOT_DIR, BOT_DIR, {
                dataDir: require('../dataDir.js').resolveDataDir()
            }))
            .catch(err => {
                storePromise = null;
                throw err;
            });
    }
    return storePromise;
}

function stockStatusBadge(p) {
    if (p.unlimited) return '🟢 มีของ';
    const count = Math.max(0, Number(p.availableCount) || 0);
    if (count <= 0) return '🔴 ของหมดอยู่';
    if (count <= 3) return `🟡 ใกล้หมด (${count})`;
    return `🟢 พร้อมส่ง (${count})`;
}

// ตัวเลขทางเดินลูกค้าฝั่ง Discord ทางซื้อทันทีต้องนับครบขั้นเหมือนร้านหลัก
// บันทึกพลาดห้ามขวางการขาย
async function recordStockFunnel(store, order, step) {
    try {
        const { createAnalytics } = await import('../../lib/analyticsOps.js');
        createAnalytics(store.db).recordShopOrderStep(order, step, { channel: 'discord' });
    } catch {}
}
async function recordStockView(store, userId, productId) {
    try {
        const { createAnalytics } = await import('../../lib/analyticsOps.js');
        createAnalytics(store.db).recordShopJourneyStep({
            channel: 'discord', step: 'view_product', actorId: userId, ref: productId
        });
    } catch {}
}

async function StockPanel(customColor) {
    const store = await loadStore();
    const items = store.listPublicStock();
    const available = items.filter(p => p.unlimited || Number(p.availableCount) > 0).length;
    const embed = new EmbedBuilder()
        .setColor(/^#[0-9a-fA-F]{6}$/.test(String(customColor || '')) ? customColor : (config.Color || '#e12d84'))
        .setAuthor({ name: 'meovv STORE · AUTOMATIC DELIVERY' })
        .setTitle('📦 คลังสต็อกดิจิทัล & บริการ Discord')
        .setDescription(items.length
            ? items.map((p, idx) => {
                const badge = stockStatusBadge(p);
                const warranty = Number(p.warrantyDays || 0) > 0 ? ` · 🛡️ ประกัน ${p.warrantyDays} วัน` : '';
                return `**${idx + 1}. ${p.title}**\n　\`฿${Number(p.price || 0).toLocaleString('th-TH')}\` · ${badge}${warranty}`;
            }).join('\n')
            : 'ยังไม่มีสินค้าในสต็อก เพิ่มสินค้าที่หน้าเว็บร้านก่อน')
        // ภาพหัวพัสดุเคลื่อนไหวต้นฉบับ Google Noto พร้อมเครดิต
        .setImage('https://fonts.gstatic.com/s/e/notoemoji/latest/1f4e6/512.gif')
        .setThumbnail('https://fonts.gstatic.com/s/e/notoemoji/latest/1f431/512.gif')
        .setFooter({ text: `สินค้าพร้อมส่ง ${available}/${items.length} รายการ · ส่งของอัตโนมัติ 24 ชม. · อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) สัญญาอนุญาต CC BY 4.0` });

    const row = items.length ? new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId('xm_stock_pick')
            .setPlaceholder('เลือกสินค้าเพื่อดูรายละเอียดและสั่งซื้อ...')
            .addOptions(items.slice(0, 25).map(p => ({
                label: `${p.title} — ฿${Number(p.price || 0).toLocaleString('th-TH')}`.slice(0, 100),
                value: p.id,
                description: `${stockStatusBadge(p)}${Number(p.warrantyDays || 0) > 0 ? ` · ประกัน ${p.warrantyDays} วัน` : ''}`.slice(0, 100)
            })))
    ) : null;

    return { embeds: [embed], components: row ? [row] : [] };
}

async function Handle(interaction) {
    const id = interaction.customId || '';
    if (interaction.isStringSelectMenu() && id === 'xm_stock_pick') {
        const store = await loadStore();
        const prod = store.listPublicStock().find(x => x.id === interaction.values[0]);
        if (!prod) return interaction.reply({ content: '❌ ไม่พบสินค้านี้แล้ว', flags: MessageFlags.Ephemeral });
        void recordStockView(store, interaction.user.id, prod.id);
        const badge = stockStatusBadge(prod);
        const outOfStock = !prod.unlimited && Number(prod.availableCount) <= 0;
        const fields = [
            { name: 'ราคา', value: `\`฿${Number(prod.price || 0).toLocaleString('th-TH')}\``, inline: true },
            { name: 'สถานะสต็อก', value: badge, inline: true }
        ];
        if (Number(prod.warrantyDays || 0) > 0) {
            fields.push({ name: 'การรับประกัน', value: `🛡️ ${prod.warrantyDays} วัน`, inline: true });
        }
        const embed = new EmbedBuilder()
            .setColor(outOfStock ? '#ef4444' : (config.Color || '#e12d84'))
            .setTitle(prod.title)
            .setDescription(prod.description || 'ส่งของอัตโนมัติทันทีหลังยืนยันยอด')
            .addFields(fields);
        const btn = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`xm_stock_buy:${prod.id}`)
                .setLabel(outOfStock ? 'ของหมดอยู่' : `ซื้อทันที (฿${Number(prod.price || 0).toLocaleString('th-TH')})`)
                .setStyle(outOfStock ? ButtonStyle.Secondary : ButtonStyle.Success)
                .setDisabled(outOfStock)
        );
        return interaction.reply({ embeds: [embed], components: [btn], flags: MessageFlags.Ephemeral });
    }

    if (interaction.isButton() && id.startsWith('xm_stock_buy:')) {
        const prodId = id.slice('xm_stock_buy:'.length);
        const userId = interaction.user.id;
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (buying.has(userId)) return interaction.editReply('⏳ กำลังทำรายการอยู่ รอสักครู่');
        buying.add(userId);
        try {
            const store = await loadStore();
            const prod = store.listPublicStock().find(x => x.id === prodId);
            if (!prod) return await interaction.editReply('❌ ไม่พบสินค้านี้แล้ว');
            if (!prod.unlimited && Number(prod.availableCount) <= 0) {
                return await interaction.editReply('❌ สินค้านี้ของหมดอยู่');
            }

            // ออเดอร์จริงแหล่งเดียวกับเว็บ: สร้างแล้วจองสต็อกทันที
            // ราคาตัดสินฝั่งร้าน (รวม flash sale) ไม่ใช้ราคาจากปุ่ม/ไฟล์เก่า
            let order;
            try {
                order = store.createWebOrder({
                    source: 'stock',
                    productId: prod.id,
                    contact: interaction.user.username || userId,
                    discordUserId: userId,
                    verifiedDiscord: true,
                    guildId: interaction.guildId || '',
                    note: 'ซื้อผ่านปุ่ม /stock ใน Discord'
                });
            } catch (err) {
                return await interaction.editReply(`❌ ${err.message}`);
            }

            let paidOrder;
            try {
                paidOrder = Number(order.price) > 0
                    ? store.payOrderWithWallet(order.ref, userId).order
                    : store.fulfillWebOrder(order.ref, 'delivered');
            } catch (err) {
                // จ่ายไม่สำเร็จ (ยอดไม่พอ ฯลฯ) ยกเลิกออเดอร์ คืนสต็อกที่จองไว้ทันที
                try { store.fulfillWebOrder(order.ref, 'cancelled'); } catch {}
                const bal = store.getUserBalance(userId);
                return await interaction.editReply(
                    `❌ ${err.message} (ราคา ${Number(order.price).toLocaleString('th-TH')} บาท / คงเหลือ ${bal.toFixed(2)} บาท)`
                );
            }

            void recordStockFunnel(store, paidOrder, 'order_created');
            void recordStockFunnel(store, paidOrder, 'paid');
            // แพ็ก AI/สมาชิกต้องเปิดโควตาจริงตรงนี้ เดิมทางนี้ไม่เคยเรียกตัวเปิดสิทธิ์
            // จ่ายแล้วได้แค่ข้อความ "เปิดสิทธิ์สำเร็จ" แต่โควตาไม่ขยับเงียบ ๆ
            let entitlementErrors = [];
            try {
                const [{ createAiQuotaManager }, { createPlanManager }, { createOrderFinalizer }] = await Promise.all([
                    import('../../lib/aiQuota.js'),
                    import('../../lib/plans.js'),
                    import('../../lib/orderFinalize.js')
                ]);
                const destinationGuildId = destinationGuildIdForStockOrder(paidOrder);
                const fin = createOrderFinalizer({
                    db: store.db,
                    planManager: createPlanManager(store.db),
                    aiQuota: createAiQuotaManager(store.db)
                }).finalizeOrderEntitlements(paidOrder, { guildId: destinationGuildId });
                entitlementErrors = fin.errors || [];
                if (entitlementErrors.length) {
                    store.markOrderAutoDeliverError(paidOrder.ref, `เปิดสิทธิ์ไม่ครบ: ${entitlementErrors.join(' | ')}`);
                }
            } catch (err) {
                entitlementErrors = [err.message];
                try { store.markOrderAutoDeliverError(paidOrder.ref, `เปิดสิทธิ์ไม่ครบ: ${err.message}`); } catch {}
            }

            if (!entitlementErrors.length) {
                void recordStockFunnel(store, paidOrder, 'entitlement_granted');
            }
            // ยศสินค้ามอบในเซิร์ฟปลายทางที่บันทึกในออเดอร์เท่านั้น
            // ปลายทางคนละเซิร์ฟกับที่กด ต้องไปมอบที่นั่น ไม่มอบผิดเซิร์ฟ
            if (paidOrder.roleId) {
                const destinationGuildId = destinationGuildIdForStockOrder(paidOrder);
                try {
                    if (destinationGuildId && destinationGuildId !== interaction.guildId) {
                        const guild = interaction.client.guilds.cache.get(destinationGuildId)
                            || await interaction.client.guilds.fetch(destinationGuildId).catch(() => null);
                        const member = guild
                            ? (guild.members.cache.get(userId)
                                || await guild.members.fetch(userId).catch(() => null))
                            : null;
                        if (member?.roles) await member.roles.add(paidOrder.roleId);
                    } else if (destinationGuildId && interaction.member?.roles) {
                        await interaction.member.roles.add(paidOrder.roleId);
                    }
                } catch {}
            }
            const delivered = entitlementErrors.length
                ? `จ่ายแล้ว แต่เปิดสิทธิ์ยังไม่ครบ: ${entitlementErrors.join(' | ')} ทีมงานกำลังตามให้ ไม่ต้องจ่ายซ้ำ`
                : (paidOrder.deliveredItem || 'เปิดสิทธิ์ / รับบริการแล้ว (ติดต่อทีมงานหากต้องการเพิ่มเติม)');
            const remaining = store.listPublicStock().find(x => x.id === prod.id);
            const balance = store.getUserBalance(userId);

            await interaction.editReply(`${entitlementErrors.length ? '⏳' : '✅'} สั่งซื้อ **${prod.title}** ${entitlementErrors.length ? 'จ่ายแล้ว สิทธิ์กำลังตามเปิดให้' : 'สำเร็จ!'} (ออเดอร์ ${paidOrder.ref})\n**รหัส/ผลลัพธ์:** \`\`\`${delivered}\`\`\`\n(คงเหลือ ${balance.toFixed(2)} บาท)`);
            await interaction.user.send(`🎁 **${prod.title}** (เลขออเดอร์ ${paidOrder.ref})\n\`\`\`${delivered}\`\`\``).catch(() => null);
            await send(interaction.client, config.Channel_Order_Admin, {
                embeds: [new EmbedBuilder()
                    .setColor(0x22c55e)
                    .setAuthor({ name: 'ADMIN ORDER LOG' })
                    .setTitle('🛒 ขายสินค้าสต็อกสำเร็จ')
                    .addFields(
                        { name: 'ลูกค้า', value: `<@${userId}>`, inline: true },
                        { name: 'ราคา', value: `\`฿${Number(paidOrder.price || 0).toLocaleString('th-TH')}\``, inline: true },
                        { name: 'อ้างอิง', value: `\`${paidOrder.ref}\``, inline: true },
                        { name: 'สินค้า', value: `**${prod.title}**`, inline: false }
                    )
                    .setFooter({ text: `คงเหลือในสต็อก: ${prod.unlimited ? 'ไม่จำกัด' : `${Math.max(0, Number(remaining?.availableCount) || 0)} ชิ้น`}` })
                    .setTimestamp()]
            });
        } finally {
            buying.delete(userId);
        }
    }
}

module.exports = {
    StockPanel,
    Handle,
    // เทสต์จำลองในเครื่องฉีด store ชั่วคราวเข้ามาแทน ไม่แตะข้อมูลจริง
    __setStoreForTest(store) { storeOverride = store || null; },
    destinationGuildIdForStockOrder
};
