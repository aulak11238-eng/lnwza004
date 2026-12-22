// เทสต์จำลองร้านยศมีอายุ + แอดมินปิด/คืนเงินออเดอร์ค้าง ในเครื่องล้วน ๆ
// ไม่ต่อ Discord ไม่ใช้ token จริง ข้อมูลลงโฟลเดอร์ชั่วคราวทั้งหมด
// รัน: node --test bot/role-shop-timed.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-role-timed-'));
process.env.MEOVV_XM_DATA_DIR = TMP;

const originalLoad = Module._load;
Module._load = function (request, ...rest) {
    if (/(^|\/)config(\.js)?$/.test(request)) {
        return { Color: '#e12d84', ProfitPercent: 0, Channel_Order_Customer: '', Channel_Order_Admin: '', Channel_Topup: '' };
    }
    if (request === 'papika-fetcher') {
        return { PAPIKACHII_VOUCHER: async () => { throw new Error('เทสต์ห้ามเรียกเครือข่ายจริง'); } };
    }
    return originalLoad.call(this, request, ...rest);
};

const RoleShop = require('./XM_SYSTEM/RoleShop');
const store = require('./XM_SYSTEM/XM_Store');

const GUILD = '111111111111111111';
const GUILD2 = '111111111111111112';
const VIP = { id: '444444444444444444', name: 'VIP', position: 5, managed: false, permissions: { bitfield: 0n } };
let userSeq = 0;
const nextUser = () => ({ id: String(200000000000000000n + BigInt(++userSeq)), username: `sim${userSeq}`, bot: false });

function fakeInteraction({ kind = 'button', customId = '', user = nextUser(), guild = null, member = null, admin = false, values = [], fields = {}, dms = [] } = {}) {
    const seen = { replies: [], edits: [], updates: [], modals: [] };
    const interaction = {
        customId, user, guildId: guild?.id || GUILD, guild, member, values,
        replied: false, deferred: false,
        memberPermissions: { has: () => admin },
        fields: { getTextInputValue: name => fields[name] ?? '' },
        message: { edit: async () => null },
        channel: { send: async () => ({ id: 'msg1' }) },
        client: {
            users: { fetch: async id => ({ id, send: async content => { dms.push({ id, content }); } }) },
            channels: { fetch: async () => null }
        },
        isChatInputCommand: () => false,
        isButton: () => kind === 'button',
        isStringSelectMenu: () => kind === 'select',
        isUserSelectMenu: () => false,
        isModalSubmit: () => kind === 'modal',
        reply: async payload => { seen.replies.push(payload); interaction.replied = true; return payload; },
        editReply: async payload => { seen.edits.push(payload); return payload; },
        update: async payload => { seen.updates.push(payload); return payload; },
        deferReply: async () => { interaction.deferred = true; },
        showModal: async modal => { seen.modals.push(modal); return modal; }
    };
    return { interaction, seen };
}
const textOf = payload => (typeof payload === 'string'
    ? payload
    : `${payload?.content || ''}\n${(payload?.embeds || []).map(e => JSON.stringify(e.data || e)).join('\n')}`);
const allText = seen => [...seen.replies, ...seen.edits, ...seen.updates].map(textOf).join('\n');

function writeSettings(items) {
    fs.writeFileSync(path.join(TMP, 'guild_settings.json'), JSON.stringify({
        [GUILD]: { walletPhone: '0812345678', roleShopItems: items }
    }));
}
function fakeGuild({ alreadyHas = false, members = {} } = {}) {
    const added = [];
    const guild = {
        id: GUILD, name: 'เซิร์ฟจำลอง', ownerId: '999999999999999999',
        roles: { cache: new Map([[VIP.id, VIP]]), fetch: async () => VIP },
        members: {
            me: { roles: { highest: { position: 50 } } },
            fetch: async id => members[id] || null
        }
    };
    const member = {
        roles: {
            cache: { has: () => alreadyHas },
            add: async r => { added.push(r.id); }
        }
    };
    return { guild, member, added };
}
function ageGrantedOrder(ref, msAgo) {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(TMP, 'meovv.db'));
    db.prepare('UPDATE guild_role_orders SET updated_at = ? WHERE ref = ?')
        .run(new Date(Date.now() - msAgo).toISOString(), ref);
    db.close();
}

test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

test('ซื้อยศมีอายุผ่านปุ่ม บันทึกวันหมดอายุ โชว์ตอนเช็กยอด กดซ้ำทันทีไม่หัก ต่ออายุบวกจากวันเดิม', async () => {
    const user = nextUser();
    writeSettings([{ id: 'vip30', title: 'VIP 30 วัน', roleId: VIP.id, price: 59, durationDays: 30 }]);
    store.set('guild_balances', `${GUILD}:${user.id}`, 200);
    const { guild, member, added } = fakeGuild();
    const press = () => fakeInteraction({ customId: 'meovv_roleshop_buy:vip30', user, guild, member });

    const first = press();
    await RoleShop.Handle(first.interaction);
    assert.match(allText(first.seen), /ซื้อ \*\*VIP 30 วัน\*\* สำเร็จ/);
    assert.match(allText(first.seen), /หมดอายุ <t:\d+:f>/);
    assert.deepEqual(added, [VIP.id]);
    assert.equal(RoleShop.getGuildBalance(GUILD, user.id), 141);
    const grant1 = store.GetActiveTimedRoleGrant(GUILD, user.id, VIP.id);
    assert.ok(grant1);
    const expiry1 = Date.parse(grant1.expiresAt);
    assert.ok(Math.abs(expiry1 - (Date.now() + 30 * 86400_000)) < 60_000);
    const ref1 = allText(first.seen).match(/เลขออเดอร์: `([^`]+)`/)[1];
    assert.match(ref1, /^MV-[A-F0-9]{10}$/, 'ซื้อยศใน Discord ใช้เลขกลางชุดเดียวกับแอดมิน');

    // เช็กยอดเห็นยศมีอายุของตัวเองพร้อมวันหมดอายุ
    const bal = fakeInteraction({ customId: 'meovv_guild_bal', user, guild, member });
    await RoleShop.Handle(bal.interaction);
    assert.match(allText(bal.seen), /ยศมีอายุของคุณ/);
    assert.match(allText(bal.seen), /หมดอายุ <t:\d+:f>/);

    // มียศอยู่แล้วกดซ้ำทันที คืนผลเดิมไม่หักเป็นค่าต่ออายุ
    member.roles.cache.has = () => true;
    const doublePress = press();
    await RoleShop.Handle(doublePress.interaction);
    assert.match(allText(doublePress.seen), /ไม่หักเงินซ้ำ/);
    assert.equal(RoleShop.getGuildBalance(GUILD, user.id), 141);

    // พ้นช่วงกันกดซ้ำ ซื้อซ้ำคือต่ออายุ วันหมดอายุเลื่อนจากวันเดิมอีก 30 วัน
    ageGrantedOrder(ref1, 120_000);
    const renew = press();
    await RoleShop.Handle(renew.interaction);
    assert.match(allText(renew.seen), /ต่ออายุ \*\*VIP 30 วัน\*\* สำเร็จ/);
    assert.equal(RoleShop.getGuildBalance(GUILD, user.id), 82);
    const grant2 = store.GetActiveTimedRoleGrant(GUILD, user.id, VIP.id);
    assert.equal(Date.parse(grant2.expiresAt) - expiry1, 30 * 86400_000);
});

test('แอดมินคืนเงินออเดอร์ยศค้างด้วยเลขอ้างอิง กดซ้ำไม่คืนซ้ำ คนธรรมดาเข้าไม่ได้', async () => {
    const buyer = nextUser();
    const admin = nextUser();
    writeSettings([{ id: 'vip30', title: 'VIP 30 วัน', roleId: VIP.id, price: 59, durationDays: 30 }]);
    store.set('guild_balances', `${GUILD}:${buyer.id}`, 100);
    const claim = store.ClaimGuildRoleOrder(GUILD, buyer.id, {
        itemId: 'vip30', roleId: VIP.id, price: 59, ref: 'ROLE-PENDING-REFUND',
        durationDays: 30, roleTitle: 'VIP 30 วัน', renewTimed: true
    });
    assert.equal(claim.action, 'charged');
    assert.equal(RoleShop.getGuildBalance(GUILD, buyer.id), 41);

    const { guild, member } = fakeGuild();
    // คนธรรมดากดปุ่มแอดมินไม่เห็นรายการ
    const denied = fakeInteraction({ customId: 'meovv_roleorder_admin', user: buyer, guild, member });
    await RoleShop.Handle(denied.interaction);
    assert.match(allText(denied.seen), /เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมิน/);
    assert.doesNotMatch(allText(denied.seen), /ROLE-PENDING-REFUND/);

    // แอดมินเห็นรายการค้าง เลือกใบ แล้วกดคืนเงิน
    const list = fakeInteraction({ customId: 'meovv_roleorder_admin', user: admin, guild, member, admin: true });
    await RoleShop.Handle(list.interaction);
    assert.match(allText(list.seen), /ROLE-PENDING-REFUND/);

    const pick = fakeInteraction({
        kind: 'select', customId: 'meovv_roleorder_pick', user: admin, guild, member, admin: true,
        values: ['ROLE-PENDING-REFUND']
    });
    await RoleShop.Handle(pick.interaction);
    assert.match(allText(pick.seen), /ค้างอยู่/);
    const buttonIds = pick.seen.updates[0].components.flatMap(row => row.components.map(b => b.data.custom_id));
    assert.ok(buttonIds.includes('meovv_roleorder_close:ROLE-PENDING-REFUND'));
    assert.ok(buttonIds.includes('meovv_roleorder_refund:ROLE-PENDING-REFUND'));

    const dms = [];
    const refund = fakeInteraction({
        customId: 'meovv_roleorder_refund:ROLE-PENDING-REFUND', user: admin, guild, member, admin: true, dms
    });
    await RoleShop.Handle(refund.interaction);
    assert.match(allText(refund.seen), /คืนเงินออเดอร์ `ROLE-PENDING-REFUND`.*59 บาท/);
    assert.equal(RoleShop.getGuildBalance(GUILD, buyer.id), 100);
    assert.equal(dms.length, 1);
    assert.equal(dms[0].id, buyer.id);

    // กดคืนเงินซ้ำ ไม่คืนรอบสอง
    const refundAgain = fakeInteraction({
        customId: 'meovv_roleorder_refund:ROLE-PENDING-REFUND', user: admin, guild, member, admin: true, dms
    });
    await RoleShop.Handle(refundAgain.interaction);
    assert.match(allText(refundAgain.seen), /คืนเงินไปก่อนแล้ว ไม่ได้คืนซ้ำ/);
    assert.equal(RoleShop.getGuildBalance(GUILD, buyer.id), 100);
    assert.equal(dms.length, 1);
});

test('แอดมินปิดออเดอร์ค้าง มอบยศ+บันทึกวันหมดอายุ กดซ้ำไม่ทำซ้ำ ค้นใบเซิร์ฟอื่นไม่เจอ', async () => {
    const buyer = nextUser();
    const admin = nextUser();
    writeSettings([{ id: 'vip30', title: 'VIP 30 วัน', roleId: VIP.id, price: 59, durationDays: 30 }]);
    store.set('guild_balances', `${GUILD}:${buyer.id}`, 100);
    store.ClaimGuildRoleOrder(GUILD, buyer.id, {
        itemId: 'vip30', roleId: VIP.id, price: 59, ref: 'ROLE-PENDING-CLOSE',
        durationDays: 30, roleTitle: 'VIP 30 วัน', renewTimed: true
    });
    // ใบของเซิร์ฟอื่น แอดมินเซิร์ฟนี้ต้องแตะไม่ได้
    store.set('guild_balances', `${GUILD2}:${buyer.id}`, 100);
    store.ClaimGuildRoleOrder(GUILD2, buyer.id, {
        itemId: 'vip30', roleId: VIP.id, price: 59, ref: 'ROLE-OTHER-GUILD',
        durationDays: 30, roleTitle: 'VIP 30 วัน', renewTimed: true
    });

    const buyerMember = { roles: { cache: { has: () => false }, add: async () => {} } };
    const { guild, member, added } = fakeGuild({ members: { [buyer.id]: buyerMember } });
    buyerMember.roles.add = async r => { added.push(r.id); };

    const findOther = fakeInteraction({
        kind: 'modal', customId: 'meovv_roleorder_find_modal', user: admin, guild, member, admin: true,
        fields: { ref: 'ROLE-OTHER-GUILD' }
    });
    await RoleShop.Handle(findOther.interaction);
    assert.match(allText(findOther.seen), /ไม่พบออเดอร์ยศ `ROLE-OTHER-GUILD` ในเซิร์ฟนี้/);

    const dms = [];
    const close = fakeInteraction({
        customId: 'meovv_roleorder_close:ROLE-PENDING-CLOSE', user: admin, guild, member, admin: true, dms
    });
    await RoleShop.Handle(close.interaction);
    assert.match(allText(close.seen), /ปิดออเดอร์ `ROLE-PENDING-CLOSE` แล้ว/);
    assert.match(allText(close.seen), /หมดอายุ <t:\d+:f>/);
    assert.deepEqual(added, [VIP.id]);
    assert.equal(RoleShop.getGuildBalance(GUILD, buyer.id), 41);
    assert.ok(store.GetActiveTimedRoleGrant(GUILD, buyer.id, VIP.id));
    assert.equal(dms.length, 1);

    const closeAgain = fakeInteraction({
        customId: 'meovv_roleorder_close:ROLE-PENDING-CLOSE', user: admin, guild, member, admin: true, dms
    });
    await RoleShop.Handle(closeAgain.interaction);
    assert.match(allText(closeAgain.seen), /ปิดไปก่อนแล้ว ไม่ได้ทำซ้ำ/);
    assert.deepEqual(added, [VIP.id]);
    assert.equal(RoleShop.getGuildBalance(GUILD, buyer.id), 41);
    assert.equal(dms.length, 1);

    // ปิดแล้วกดคืนเงินไม่ได้ เงินไม่ขยับ
    const refundClosed = fakeInteraction({
        customId: 'meovv_roleorder_refund:ROLE-PENDING-CLOSE', user: admin, guild, member, admin: true, dms
    });
    await RoleShop.Handle(refundClosed.interaction);
    assert.match(allText(refundClosed.seen), /คืนเงินทางนี้ไม่ได้/);
    assert.equal(RoleShop.getGuildBalance(GUILD, buyer.id), 41);
});
