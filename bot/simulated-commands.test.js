// เทสต์จำลองคำสั่งบอทในเครื่องล้วน ๆ — ไม่ต่อ Discord ไม่ใช้ token จริง
// ไม่แตะเซิร์ฟเวอร์/ข้อมูลจริง: ข้อมูลทุกอย่างลงโฟลเดอร์ชั่วคราว
// ค่าตั้งบอทตัวจริงไม่ถูกโหลดเลย (สกัด require ให้คืนค่าปลอม)
// ช่องทางเงิน/สินค้าภายนอกถูกแทนด้วยของปลอมในไฟล์นี้ ไม่มีเครือข่ายออก
//
// รัน: node --test bot/simulated-commands.test.js
//
// ครอบคลุมชั้นปุ่ม/คำสั่ง (bot/XM_SYSTEM) ที่เทสต์ lib เดิมไม่ได้แตะ:
// การ์ดลูมาดริฟต์, ซีซัน/pass/raid/ประกวด, ร้านยศ (ปุ่มยศสิทธิ์สูงต้องถูกบล็อก),
// ร้านสินค้าเดิม (ราคาหน้าปุ่มถูกแก้/เงินไม่พอ/ซื้อสำเร็จส่ง DM)
// ส่วน /support กับกัน raid ตัวคำสั่งอยู่ใน bot/index.js ที่โหลดแยกไม่ได้
// (ไฟล์นั้นล็อกอินบอทตอนโหลด) จึงจำลองที่ชั้นบริการด้วยข้อมูลรูปเดียวกับ
// ที่บอทส่งผ่าน IPC จริง แล้วระบุไว้ชัดในชื่อเทสต์
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

// โฟลเดอร์ข้อมูลชั่วคราว ต้องตั้งก่อนโหลดโมดูลบอททุกตัว
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-bot-sim-'));
process.env.MEOVV_XM_DATA_DIR = TMP;
process.env.CAT_ACTIVITY_STATE_PATH = path.join(TMP, 'cat_activity.json');

// ของปลอมแทนช่องทางภายนอก ปรับพฤติกรรมต่อเทสต์ผ่านตัวแปรนี้
const fakeNet = {
    product: null, // สินค้าที่ GetProduct จะคืน
    buyResult: null, // ผลที่ BuyProduct จะคืน
    voucher: null // ผลรับซองอั่งเปาจำลอง ตั้งเฉพาะเทสต์ที่ต้องใช้
};
// ทางรับซองปัจจุบันเรียก API ผ่าน fetch ตรง ๆ ไม่ผ่าน papika แล้ว
// ดัก fetch ทั้งไฟล์: โฮสต์รับซองคืนผลจำลองจาก fakeNet.voucher
// โฮสต์อื่นโยนทิ้งเลย เทสต์ห้ามออกเครือข่ายจริงและห้ามส่งเบอร์/รหัสซองออกไป
globalThis.fetch = async (url) => {
    const target = new URL(String(url));
    if (target.hostname !== 'foryou.xworms.xyz') {
        throw new Error('เทสต์ห้ามเรียกเครือข่ายจริง');
    }
    if (!fakeNet.voucher) throw new Error('เทสต์ห้ามเรียกเครือข่ายจริง');
    return {
        ok: true,
        json: async () => ({
            success: true,
            amount: fakeNet.voucher.amount,
            name_owner: fakeNet.voucher.name_owner
        })
    };
};
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
    if (/(^|\/)config(\.js)?$/.test(request)) {
        return { Color: '#e12d84', ProfitPercent: 0, Channel_Order_Customer: '', Channel_Order_Admin: '', Channel_Topup: '' };
    }
    if (request.includes('XM_API/XM_GetProduct')) {
        return {
            SearchProducts: async () => (fakeNet.product ? [fakeNet.product] : []),
            GetProduct: async () => fakeNet.product,
            salePrice: cost => Math.ceil(Number(cost) || 0)
        };
    }
    if (request.includes('XM_API/XM_BuY')) {
        return {
            BuyProduct: async () => fakeNet.buyResult,
            GetOrder: async () => ({ ok: false, code: 'order_not_found' })
        };
    }
    if (request.includes('XM_API/XM_Balance')) return { GetApiBalance: async () => null };
    if (request.includes('XM_API/XM_Client')) {
        return { absolute: url => url || null, request: async () => { throw new Error('เทสต์ห้ามเรียกเครือข่ายจริง'); } };
    }
    return originalLoad.call(this, request, ...rest);
};

const CatCards = require('./XM_SYSTEM/CatCards');
const CatActivity = require('./XM_SYSTEM/CatActivity');
const RoleShop = require('./XM_SYSTEM/RoleShop');
const TestMode = require('./XM_SYSTEM/TestMode');
const Shop = require('./XM_SYSTEM/Shop');
const store = require('./XM_SYSTEM/XM_Store');

const GUILD = '111111111111111111';
const OLD_ACCOUNT = Date.now() - 400 * 86400000;
const NEW_ACCOUNT = Date.now() - 3600000;
let userSeq = 0;
const nextUser = (createdTimestamp = OLD_ACCOUNT) => ({
    id: String(200000000000000000n + BigInt(++userSeq)),
    username: `sim${userSeq}`,
    bot: false,
    createdTimestamp,
    displayAvatarURL: () => 'https://example.com/avatar.png'
});

// interaction ปลอม เก็บทุกอย่างที่ handler ตอบกลับไว้ตรวจ
function fakeInteraction({
    kind = 'command', commandName = '', customId = '', user = nextUser(),
    guildId = GUILD, guild = null, member = null, admin = false,
    subcommand = '', strings = {}, users = {}, booleans = {}, attachments = {}, integers = {},
    values = [], fields = {}, client = null, message = null
} = {}) {
    const seen = {
        replies: [], edits: [], updates: [], modals: [], channelSends: [], dms: [],
        deferReplies: [], deferUpdates: 0
    };
    const interaction = {
        kind, commandName, customId, user, guildId, guild, member, values,
        replied: false, deferred: false,
        memberPermissions: { has: () => admin },
        options: {
            getSubcommand: () => subcommand,
            getString: name => (name in strings ? strings[name] : null),
            getUser: name => (name in users ? users[name] : null),
            getBoolean: name => (name in booleans ? booleans[name] : null),
            getInteger: name => (name in integers ? integers[name] : null),
            getAttachment: name => (name in attachments ? attachments[name] : null)
        },
        fields: { getTextInputValue: name => fields[name] ?? '' },
        message: message || { flags: { has: () => false }, components: [], edit: async () => null },
        channel: { send: async payload => { seen.channelSends.push(payload); return { id: 'msg1' }; } },
        client: client || {
            users: { fetch: async () => null },
            channels: { fetch: async () => null }
        },
        isChatInputCommand: () => kind === 'command',
        isButton: () => kind === 'button',
        isStringSelectMenu: () => kind === 'select',
        isUserSelectMenu: () => false,
        isModalSubmit: () => kind === 'modal',
        reply: async payload => { seen.replies.push(payload); interaction.replied = true; return payload; },
        editReply: async payload => { seen.edits.push(payload); return payload; },
        update: async payload => { seen.updates.push(payload); return payload; },
        followUp: async payload => { seen.replies.push(payload); return payload; },
        deferReply: async options => {
            seen.deferReplies.push(options || {});
            interaction.deferred = true;
        },
        deferUpdate: async () => { seen.deferUpdates += 1; interaction.deferred = true; },
        showModal: async modal => { seen.modals.push(modal); return modal; }
    };
    return { interaction, seen };
}
const textOf = payload => {
    if (!payload) return '';
    if (typeof payload === 'string') return payload;
    const embedText = (payload.embeds || []).map(e => JSON.stringify(e.data || e)).join('\n');
    return `${payload.content || ''}\n${embedText}`;
};
const allText = seen => [...seen.replies, ...seen.edits, ...seen.updates].map(textOf).join('\n');

test.after(async () => {
    const shared = await CatCards.getSharedStore().catch(() => null);
    shared?.close?.();
    fs.rmSync(TMP, { recursive: true, force: true });
});

// ---------- การ์ดลูมาดริฟต์ ----------

test('การ์ดลูมาดริฟต์: /cat_daily รับเหรียญได้วันละครั้ง กดซ้ำวันเดิมไม่ได้', async () => {
    const user = nextUser();
    const first = fakeInteraction({ commandName: 'cat_daily', user });
    await CatCards.Handle(first.interaction);
    assert.match(allText(first.seen), /\+180/);

    const again = fakeInteraction({ commandName: 'cat_daily', user });
    await CatCards.Handle(again.interaction);
    assert.match(allText(again.seen), /วันนี้รับเหรียญฟรีไปแล้ว/);

    const coins = fakeInteraction({ commandName: 'cat_coins', user });
    await CatCards.Handle(coins.interaction);
    assert.match(allText(coins.seen), /คงเหลือ \*\*180\*\*/);
});

test('การ์ดลูมาดริฟต์: บัญชีใหม่เกินไปรับเหรียญฟรีไม่ได้ (กันปั๊มหลายบัญชี)', async () => {
    const user = nextUser(NEW_ACCOUNT);
    const daily = fakeInteraction({ commandName: 'cat_daily', user });
    await CatCards.Handle(daily.interaction);
    assert.match(allText(daily.seen), /อายุอย่างน้อย 3 วัน/);
});

test('การ์ดลูมาดริฟต์: /cat_pack เปิดซองหักเหรียญ เหรียญไม่พอเปิดไม่ได้', async () => {
    const rich = nextUser();
    await CatCards.Handle(fakeInteraction({ commandName: 'cat_daily', user: rich }).interaction);
    const pack = fakeInteraction({ commandName: 'cat_pack', user: rich });
    await CatCards.Handle(pack.interaction);
    assert.match(allText(pack.seen), /เปิดซอง Luma Drift Cards/);
    assert.match(allText(pack.seen), /"value":"120"/); // 180 - 60

    const broke = nextUser();
    const denied = fakeInteraction({ commandName: 'cat_pack', user: broke });
    await CatCards.Handle(denied.interaction);
    assert.match(allText(denied.seen), /เหรียญแสงดาวไม่พอ/);
});

test('การ์ดลูมาดริฟต์: ปุ่มเปิดซองของคนอื่นกดแทนไม่ได้ เจ้าของกดได้', async () => {
    const owner = nextUser();
    await CatCards.Handle(fakeInteraction({ commandName: 'cat_daily', user: owner }).interaction);

    const stranger = fakeInteraction({ kind: 'button', customId: `cc_open:${owner.id}`, user: nextUser() });
    await CatCards.Handle(stranger.interaction);
    assert.match(allText(stranger.seen), /ปุ่มนี้เป็นของเจ้าของซองเท่านั้น/);

    const own = fakeInteraction({ kind: 'button', customId: `cc_open:${owner.id}`, user: owner });
    await CatCards.Handle(own.interaction);
    assert.ok(own.seen.updates.length >= 1); assert.ok(own.seen.edits.length >= 3);
    assert.match(allText(own.seen), /เปิดซอง Luma Drift Cards/);
});

test('การ์ดลูมาดริฟต์: wishlist เพิ่ม/ดู/เอาออก และคอลเลกชัน/อันดับตอบได้', async () => {
    const user = nextUser();
    const add = fakeInteraction({
        commandName: 'cat_wishlist', subcommand: 'add', user, strings: { 'การ์ด': 'มะลิ' }
    });
    await CatCards.Handle(add.interaction);
    assert.match(allText(add.seen), /เพิ่ม .* เข้า wishlist แล้ว/);

    const list = fakeInteraction({ commandName: 'cat_wishlist', subcommand: 'list', user });
    await CatCards.Handle(list.interaction);
    assert.match(allText(list.seen), /มะลิ/);

    const remove = fakeInteraction({
        commandName: 'cat_wishlist', subcommand: 'remove', user, strings: { 'การ์ด': 'มะลิ' }
    });
    await CatCards.Handle(remove.interaction);
    assert.match(allText(remove.seen), /ออกจาก wishlist แล้ว/);

    const collection = fakeInteraction({ commandName: 'cat_collection', user });
    await CatCards.Handle(collection.interaction);
    assert.match(allText(collection.seen), /คอลเลกชันการ์ดลูมาดริฟต์/);

    const top = fakeInteraction({ commandName: 'cat_top', user });
    await CatCards.Handle(top.interaction);
    assert.match(allText(top.seen), /อันดับนักสะสม/);
});

test('การ์ดลูมาดริฟต์: เทรดกับบอท/ตัวเอง/การ์ดที่ไม่มี ถูกปฏิเสธ คำสั่งอื่น handler ไม่ยุ่ง', async () => {
    const user = nextUser();
    const botUser = { ...nextUser(), bot: true };
    const toBot = fakeInteraction({
        commandName: 'cat_trade', subcommand: 'propose', user,
        users: { 'สมาชิก': botUser }, strings: { 'การ์ดของฉัน': 'มะลิ', 'การ์ดที่ขอ': 'มะลิ' }
    });
    await CatCards.Handle(toBot.interaction);
    assert.match(allText(toBot.seen), /เทรดกับบอทไม่ได้/);

    const noCard = fakeInteraction({
        commandName: 'cat_trade', subcommand: 'propose', user,
        users: { 'สมาชิก': nextUser() }, strings: { 'การ์ดของฉัน': 'มะลิ', 'การ์ดที่ขอ': 'มะลิ' }
    });
    await CatCards.Handle(noCard.interaction);
    assert.match(allText(noCard.seen), /คุณไม่มีการ์ด/);

    const other = fakeInteraction({ commandName: 'meovv', user });
    await CatCards.Handle(other.interaction);
    assert.equal(other.seen.replies.length, 0);
});

// ---------- ซีซัน / pass / raid / ประกวด ----------

test('ซีซัน/pass: ดูซีซัน เช็กอินได้ XP ครั้งเดียว เคลมรางวัลแล้วเคลมซ้ำไม่ได้', async () => {
    const user = nextUser();
    const season = fakeInteraction({ commandName: 'cat_season', subcommand: 'view', user });
    await CatActivity.Handle(season.interaction);
    assert.match(allText(season.seen), /ซีซัน/);

    const checkin = fakeInteraction({ commandName: 'cat_pass', subcommand: 'checkin', user });
    await CatActivity.Handle(checkin.interaction);
    assert.match(allText(checkin.seen), /เช็กอินแล้ว \+20 XP/);

    const again = fakeInteraction({ commandName: 'cat_pass', subcommand: 'checkin', user });
    await CatActivity.Handle(again.interaction);
    assert.doesNotMatch(allText(again.seen), /เช็กอินแล้ว/);

    const claim = fakeInteraction({ commandName: 'cat_pass', subcommand: 'claim', user });
    await CatActivity.Handle(claim.interaction);
    assert.match(allText(claim.seen), /เคลมรางวัล pass แล้ว/);

    const reclaim = fakeInteraction({ commandName: 'cat_pass', subcommand: 'claim', user });
    await CatActivity.Handle(reclaim.interaction);
    assert.match(allText(reclaim.seen), /ยังไม่มีรางวัลรอเคลม/);
});

test('raid: คนธรรมดาเปิด/ปิดไม่ได้ แอดมินเปิดได้ ตีซ้ำติดคูลดาวน์ ปิดก่อนบอสตายไม่ได้', async () => {
    const player = nextUser();
    const deniedStart = fakeInteraction({
        commandName: 'cat_raid', subcommand: 'start', user: player,
        strings: { 'บอส': 'market_rat_king' }
    });
    await CatActivity.Handle(deniedStart.interaction);
    assert.match(allText(deniedStart.seen), /เฉพาะแอดมิน/);

    const start = fakeInteraction({
        commandName: 'cat_raid', subcommand: 'start', user: nextUser(), admin: true,
        strings: { 'บอส': 'market_rat_king' }
    });
    await CatActivity.Handle(start.interaction);
    assert.match(allText(start.seen), /เปิด raid แล้ว/);

    const hit = fakeInteraction({ commandName: 'cat_raid', subcommand: 'attack', user: player });
    await CatActivity.Handle(hit.interaction);
    assert.match(allText(hit.seen), /ดาเมจ \d+/);

    const hitAgain = fakeInteraction({ commandName: 'cat_raid', subcommand: 'attack', user: player });
    await CatActivity.Handle(hitAgain.interaction);
    assert.doesNotMatch(allText(hitAgain.seen), /💥 ตี/);

    const status = fakeInteraction({ commandName: 'cat_raid', subcommand: 'status', user: player });
    await CatActivity.Handle(status.interaction);
    assert.match(allText(status.seen), /HP \*\*\d+\/5000\*\*/);

    const deniedFinalize = fakeInteraction({ commandName: 'cat_raid', subcommand: 'finalize', user: player });
    await CatActivity.Handle(deniedFinalize.interaction);
    assert.match(allText(deniedFinalize.seen), /เฉพาะแอดมิน/);

    // บอสยังไม่ตายและยังไม่หมดเวลา แอดมินปิดก่อนเพื่อแจกรางวัลไม่ได้
    const finalize = fakeInteraction({
        commandName: 'cat_raid', subcommand: 'finalize', user: nextUser(), admin: true
    });
    await CatActivity.Handle(finalize.interaction);
    assert.match(allText(finalize.seen), /raid ยังไม่จบ/);
});

test('ประกวด UGC: ส่งแล้วรอตรวจ ช่วงส่งผลงานโหวตไม่ได้แม้แอดมินอนุมัติแล้ว', async () => {
    const author = nextUser();
    const deniedStart = fakeInteraction({
        commandName: 'cat_ugc', subcommand: 'start', user: author,
        strings: { 'หัวข้อ': 'แมวตลาดเช้า' }
    });
    await CatActivity.Handle(deniedStart.interaction);
    assert.match(allText(deniedStart.seen), /เฉพาะแอดมิน/);

    const admin = nextUser();
    const start = fakeInteraction({
        commandName: 'cat_ugc', subcommand: 'start', user: admin, admin: true,
        strings: { 'หัวข้อ': 'แมวตลาดเช้า' }
    });
    await CatActivity.Handle(start.interaction);
    assert.match(allText(start.seen), /เปิดประกวด/);

    const submit = fakeInteraction({
        commandName: 'cat_ugc', subcommand: 'submit', user: author,
        strings: { 'ชื่อการ์ด': 'แมวขายผัก', 'คำอธิบาย': 'วาดเองจากแมวแถวบ้าน' },
        booleans: { 'ยืนยันต้นฉบับ': true },
        attachments: { 'ภาพผลงาน': { id: 'att-sim-1' } }
    });
    await CatActivity.Handle(submit.interaction);
    assert.match(allText(submit.seen), /รอแอดมินตรวจ/);
    const entryId = allText(submit.seen).match(/รหัส \*\*(e\d+)\*\*/)[1];

    const earlyVote = fakeInteraction({
        commandName: 'cat_ugc', subcommand: 'vote', user: nextUser(),
        strings: { 'รหัสผลงาน': entryId }
    });
    await CatActivity.Handle(earlyVote.interaction);
    assert.doesNotMatch(allText(earlyVote.seen), /🗳️ โหวตแล้ว/);

    const review = fakeInteraction({
        commandName: 'cat_ugc', subcommand: 'review', user: admin, admin: true,
        strings: { 'รหัสผลงาน': entryId }, booleans: { 'อนุมัติ': true }
    });
    await CatActivity.Handle(review.interaction);
    assert.match(allText(review.seen), /approved/);

    // ยังอยู่ในช่วงส่งผลงาน (7 วันแรก) โหวตยังไม่เปิด แม้ผลงานอนุมัติแล้ว
    // โหวตสำเร็จ/โหวตซ้ำ/โหวตตัวเองในช่วงโหวตจริงครอบคลุมใน lib/catActivity.test.js
    for (const voter of [nextUser(), author]) {
        const vote = fakeInteraction({
            commandName: 'cat_ugc', subcommand: 'vote', user: voter,
            strings: { 'รหัสผลงาน': entryId }
        });
        await CatActivity.Handle(vote.interaction);
        assert.match(allText(vote.seen), /ยังไม่ถึงช่วงโหวต/);
    }
});

// ---------- ร้านยศ: ปุ่มยศสิทธิ์สูงต้องถูกบล็อก ----------

function writeRoleShopSettings(items) {
    fs.writeFileSync(path.join(TMP, 'guild_settings.json'), JSON.stringify({
        [GUILD]: { walletPhone: '0812345678', roleShopItems: items }
    }));
}
function fakeGuildWithRole(role, { alreadyHas = false } = {}) {
    const added = [];
    const guild = {
        id: GUILD, name: 'เซิร์ฟจำลอง',
        roles: { cache: new Map([[role.id, role]]), fetch: async () => role },
        members: { me: { roles: { highest: { position: 50 } } } }
    };
    const member = {
        roles: {
            cache: { has: () => alreadyHas },
            add: async r => { added.push(r.id); }
        }
    };
    return { guild, member, added };
}
async function pressBuyRole({ role, price = 59, balance = 100, alreadyHas = false }) {
    const user = nextUser();
    writeRoleShopSettings([{ id: 'item1', title: role.name, roleId: role.id, price }]);
    store.set('guild_balances', `${GUILD}:${user.id}`, balance);
    const { guild, member, added } = fakeGuildWithRole(role, { alreadyHas });
    const press = fakeInteraction({
        kind: 'button', customId: 'meovv_roleshop_buy:item1', user, guild, member
    });
    await RoleShop.Handle(press.interaction);
    return { ...press, user, added, balanceAfter: RoleShop.getGuildBalance(GUILD, user.id) };
}

test('ร้านยศ: ปุ่มซื้อยศสิทธิ์ผู้ดูแลทุกแบบถูกบล็อก ไม่หักเงิน ไม่มอบยศ', async () => {
    const dangerous = [
        ['Administrator', 1n << 3n], ['ManageRoles', 1n << 28n],
        ['ManageChannels', 1n << 4n], ['ManageGuild', 1n << 5n],
        ['BanMembers', 1n << 2n], ['KickMembers', 1n << 1n],
        ['ManageWebhooks', 1n << 29n]
    ];
    for (const [name, bit] of dangerous) {
        const role = { id: '333333333333333333', name, position: 10, managed: false, permissions: { bitfield: bit } };
        const out = await pressBuyRole({ role });
        assert.match(allText(out.seen), /สิทธิ์ผู้ดูแล/, name);
        assert.deepEqual(out.added, [], name);
        assert.equal(out.balanceAfter, 100, name);
    }
    // @everyone กับยศที่บอทอื่นจัดการ ก็ขายไม่ได้เหมือนกัน
    for (const role of [
        { id: GUILD, name: '@everyone', position: 0, managed: false, permissions: { bitfield: 0n } },
        { id: '333333333333333333', name: 'BotRole', position: 10, managed: true, permissions: { bitfield: 0n } }
    ]) {
        const out = await pressBuyRole({ role });
        assert.deepEqual(out.added, [], role.name);
        assert.equal(out.balanceAfter, 100, role.name);
    }
});

test('ร้านยศ: ยศธรรมดาซื้อได้หักเงินถูก เงินไม่พอ/มียศอยู่แล้วไม่หัก', async () => {
    const vip = { id: '444444444444444444', name: 'VIP', position: 5, managed: false, permissions: { bitfield: (1n << 11n) | (1n << 10n) } };

    const bought = await pressBuyRole({ role: vip, price: 59, balance: 100 });
    assert.match(allText(bought.seen), /ซื้อ \*\*VIP\*\* สำเร็จ/);
    assert.deepEqual(bought.added, [vip.id]);
    assert.equal(bought.balanceAfter, 41);

    const poor = await pressBuyRole({ role: vip, price: 59, balance: 10 });
    assert.match(allText(poor.seen), /ยอดเงินในเซิร์ฟนี้ไม่พอ/);
    assert.deepEqual(poor.added, []);
    assert.equal(poor.balanceAfter, 10);

    const has = await pressBuyRole({ role: vip, price: 59, balance: 100, alreadyHas: true });
    assert.match(allText(has.seen), /มียศ .* อยู่แล้ว/);
    assert.deepEqual(has.added, []);
    assert.equal(has.balanceAfter, 100);
});

test('ร้านยศ: กดซื้อพร้อมกันสองครั้งและกดซ้ำ หักครั้งเดียว มอบยศครั้งเดียว ประวัติแถวเดียว', async () => {
    const vip = { id: '444444444444444444', name: 'VIP', position: 5, managed: false, permissions: { bitfield: 0n } };
    const user = nextUser();
    writeRoleShopSettings([{ id: 'item1', title: 'VIP', roleId: vip.id, price: 59 }]);
    store.set('guild_balances', `${GUILD}:${user.id}`, 100);
    const { guild, member, added } = fakeGuildWithRole(vip);
    // มอบยศช้าหน่อยให้สองครั้งทับกันจริง แคชยศไม่เห็นยศเลยตลอดเทสต์
    member.roles.add = async r => {
        await new Promise(resolve => setTimeout(resolve, 30));
        added.push(r.id);
    };
    const press = () => fakeInteraction({
        kind: 'button', customId: 'meovv_roleshop_buy:item1', user, guild, member
    });

    const [first, second] = [press(), press()];
    await Promise.all([RoleShop.Handle(first.interaction), RoleShop.Handle(second.interaction)]);
    const refOf = seen => allText(seen).match(/เลขออเดอร์: `([^`]+)`/)?.[1];
    assert.match(allText(first.seen), /สำเร็จ/);
    assert.match(allText(second.seen), /สำเร็จ/);
    assert.ok(refOf(first.seen));
    assert.equal(refOf(second.seen), refOf(first.seen));
    assert.deepEqual(added, [vip.id]);
    assert.equal(RoleShop.getGuildBalance(GUILD, user.id), 41);

    // กดซ้ำหลังสำเร็จ คืนผลเดิมเลขอ้างอิงเดิม ไม่หักซ้ำ ไม่มอบซ้ำ
    const third = press();
    await RoleShop.Handle(third.interaction);
    assert.match(allText(third.seen), /ไม่หักเงินซ้ำ/);
    assert.equal(refOf(third.seen), refOf(first.seen));
    assert.deepEqual(added, [vip.id]);
    assert.equal(RoleShop.getGuildBalance(GUILD, user.id), 41);

    // ประวัติเงินในฐานข้อมูลมีแถวหักซื้อยศแถวเดียว
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(TMP, 'meovv.db'), { readOnly: true });
    const rows = db.prepare(
        "SELECT ref, amount_satang FROM guild_wallet_transactions WHERE guild_id = ? AND discord_user_id = ? AND kind = 'guild_role_buy'"
    ).all(GUILD, user.id);
    db.close();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].ref, refOf(first.seen));
    assert.equal(Number(rows[0].amount_satang), -5900);
});

test('ร้านยศ: ปุ่มยอดเงินชนกับจ่ายซองอั่งเปาพร้อมกัน ยังหักครั้งเดียว', async () => {
    const vip = { id: '444444444444444444', name: 'VIP', position: 5, managed: false, permissions: { bitfield: 0n } };
    const user = nextUser();
    writeRoleShopSettings([{ id: 'item1', title: 'VIP', roleId: vip.id, price: 59 }]);
    store.set('guild_balances', `${GUILD}:${user.id}`, 100);
    const { guild, member, added } = fakeGuildWithRole(vip);
    member.roles.add = async r => {
        await new Promise(resolve => setTimeout(resolve, 30));
        added.push(r.id);
    };
    fakeNet.voucher = { ok: 'success', amount: '10', name_owner: 'เจ้าของซองจำลอง' };
    try {
        const byButton = fakeInteraction({
            kind: 'button', customId: 'meovv_roleshop_buy:item1', user, guild, member
        });
        const byVoucher = fakeInteraction({
            kind: 'modal', customId: 'meovv_roleshop_voucher_modal:item1', user, guild, member,
            fields: { link: 'https://gift.truemoney.com/campaign/?v=SIMVOUCHER1' }
        });
        await Promise.all([
            RoleShop.Handle(byButton.interaction),
            RoleShop.Handle(byVoucher.interaction)
        ]);
        // ซองเข้าเงิน 10 ยอดก่อนหัก 110 หักค่ายศ 59 ครั้งเดียวเหลือ 51
        assert.deepEqual(added, [vip.id]);
        assert.equal(RoleShop.getGuildBalance(GUILD, user.id), 51);
        assert.match(allText(byButton.seen), /สำเร็จ|ไม่หักเงินซ้ำ|สิทธิ์ออกแล้ว/);
        assert.match(allText(byVoucher.seen), /สำเร็จ|ไม่หักเงินซ้ำ|สิทธิ์ออกแล้ว/);
    } finally {
        fakeNet.voucher = null;
    }
});

test('ร้านยศ: เลือกจากเมนูแล้วได้ปุ่มซื้อผูกกับรายการนั้น เช็กยอดปุ่มตอบถูก', async () => {
    const user = nextUser();
    writeRoleShopSettings([{ id: 'vip1', title: 'VIP', roleId: '444444444444444444', price: 59 }]);
    store.set('guild_balances', `${GUILD}:${user.id}`, 80);

    const pick = fakeInteraction({
        kind: 'select', customId: 'meovv_roleshop_pick', user, values: ['vip1']
    });
    await RoleShop.Handle(pick.interaction);
    assert.equal(pick.seen.deferReplies.length, 1, 'เมนูเลือกยศต้องตอบรับทันทีก่อนงานหนัก');
    const buttons = pick.seen.edits[0].components[0].components.map(b => b.data.custom_id);
    assert.ok(buttons.includes('meovv_roleshop_buy:vip1'));
    assert.ok(buttons.includes('meovv_roleshop_voucher:vip1'));

    const bal = fakeInteraction({ kind: 'button', customId: 'meovv_guild_bal', user });
    await RoleShop.Handle(bal.interaction);
    assert.match(allText(bal.seen), /80\.00 บาท/);
});

test('ร้านยศไม่มีเบอร์รับเงิน: เลือกยศแล้วซื้อด้วยยอดเงินในเซิร์ฟได้ ไม่โชว์ปุ่มจ่ายซอง', async () => {
    const user = nextUser();
    const role = {
        id: '444444444444444444', name: 'VIP', managed: false, position: 5,
        permissions: { bitfield: 0n }
    };
    fs.writeFileSync(path.join(TMP, 'guild_settings.json'), JSON.stringify({
        [GUILD]: {
            walletPhone: '',
            roleShopItems: [{ id: 'vip1', title: 'VIP', roleId: role.id, price: 59 }]
        }
    }));
    store.set('guild_balances', `${GUILD}:${user.id}`, 80);
    const { guild, member, added } = fakeGuildWithRole(role);

    const pick = fakeInteraction({
        kind: 'select', customId: 'meovv_roleshop_pick', user, values: ['vip1'], guild, member
    });
    await RoleShop.Handle(pick.interaction);
    assert.equal(pick.seen.deferReplies.length, 1, 'เมนูเลือกยศต้องตอบรับทันทีก่อนงานหนัก');
    const buttons = pick.seen.edits[0].components[0].components.map(b => b.data.custom_id);
    assert.ok(buttons.includes('meovv_roleshop_buy:vip1'));
    assert.ok(!buttons.some(id => id.startsWith('meovv_roleshop_voucher:')),
        'ไม่มีเบอร์ ปุ่มจ่ายซองต้องไม่โผล่');
    assert.match(allText(pick.seen), /จ่ายจากยอดเงินในเซิร์ฟนี้ได้เลย/);

    const buy = fakeInteraction({
        kind: 'button', customId: 'meovv_roleshop_buy:vip1', user, guild, member
    });
    await RoleShop.Handle(buy.interaction);
    assert.match(allText(buy.seen), /สำเร็จ/);
    assert.deepEqual(added, [role.id]);
    assert.equal(RoleShop.getGuildBalance(GUILD, user.id), 21);
});

// ---------- ร้านสินค้าเดิม ----------

const fakeProduct = {
    id: 'p1', name_th: 'กรอบจำลอง', type_label: 'กรอบโปรไฟล์',
    collection_name: 'ชุดจำลอง', price: 100, available: true
};

test('ร้านค้า: ราคาบนปุ่มถูกแก้ให้ถูกลง ระบบไม่ขายตามราคาปลอม', async () => {
    fakeNet.product = fakeProduct;
    const user = nextUser();
    store.set('balance', user.id, 500);
    const press = fakeInteraction({ kind: 'button', customId: 'xm_buy:1:p1', user });
    await Shop.Handle(press.interaction);
    assert.match(allText(press.seen), /ราคาเปลี่ยน/);
    assert.equal(store.GetBalance(user.id), 500);
    assert.deepEqual(store.read('orders_pending'), {});
});

test('ร้านค้า: เงินไม่พอซื้อไม่ได้ เงินพอซื้อสำเร็จหักเงินและส่งของทาง DM', async () => {
    fakeNet.product = fakeProduct;
    fakeNet.buyResult = { ok: true, data: { status: 'success', id: 'api1', gifts: ['CODE-SIM-1'] } };

    const poor = nextUser();
    store.set('balance', poor.id, 10);
    const denied = fakeInteraction({ kind: 'button', customId: 'xm_buy:100:p1', user: poor });
    await Shop.Handle(denied.interaction);
    assert.match(allText(denied.seen), /ยอดเงินไม่พอ/);
    assert.equal(store.GetBalance(poor.id), 10);

    const buyer = nextUser();
    store.set('balance', buyer.id, 150);
    const dms = [];
    const press = fakeInteraction({
        kind: 'button', customId: 'xm_buy:100:p1', user: buyer,
        client: {
            users: { fetch: async () => ({ send: async text => { dms.push(text); } }) },
            channels: { fetch: async () => null }
        }
    });
    await Shop.Handle(press.interaction);
    assert.equal(store.GetBalance(buyer.id), 50);
    assert.equal(dms.length, 1);
    assert.match(dms[0], /CODE-SIM-1/);
    assert.equal(Object.keys(store.read('orders_success')).length, 1);
});

test('ร้านค้า: ปุ่มเช็กยอดตอบยอดของตัวเอง', async () => {
    const user = nextUser();
    store.set('balance', user.id, 77);
    const press = fakeInteraction({ kind: 'button', customId: 'xm_balance', user });
    await Shop.Handle(press.interaction);
    assert.match(allText(press.seen), /ยอดเงิน 77\.00 บ\./);
});

// ---------- ซัพพอร์ต / กัน raid (ชั้นบริการ รูปข้อมูลเดียวกับที่บอทส่ง) ----------

test('ซัพพอร์ต: คำถามราคาและเงื่อนไขคืนเงินตอบเอง เคสคืนเงินของตัวเองส่งต่อทีมงาน', async () => {
    const { DatabaseSync } = require('node:sqlite');
    const { createAiSupport, seedSupportKnowledge } = await import('../lib/aiSupport.js');
    const support = createAiSupport(new DatabaseSync(':memory:'));
    seedSupportKnowledge(support, GUILD);

    // รูปเดียวกับที่คำสั่ง /support ส่งผ่าน IPC: guildId + userId + question
    const price = await support.ask({ guildId: GUILD, userId: nextUser().id, question: 'ราคา Pro เท่าไหร่' });
    assert.equal(price.handoff, false);
    assert.match(price.answer, /149 บาท/);
    assert.ok(price.citations.length > 0);
    assert.ok(price.confidence >= 0.55);

    const refund = await support.ask({ guildId: GUILD, userId: nextUser().id, question: 'ขอคืนเงินได้ไหม' });
    assert.equal(refund.handoff, false);
    assert.match(refund.answer, /7 วัน/);

    const ownCase = await support.ask({ guildId: GUILD, userId: nextUser().id, question: 'โอนเงินแล้วของไม่มา ขอคืนเงินออเดอร์ของผม' });
    assert.equal(ownCase.handoff, true);

    const unknown = await support.ask({ guildId: GUILD, userId: nextUser().id, question: 'เลี้ยงแมวพันธุ์ไหนดีสำหรับคอนโด' });
    assert.equal(unknown.handoff, true);
});

test('กัน raid: โพสต์ห้องล่อ/บัญชีใหม่ชวนของฟรีเสี่ยงสูงแต่ไม่แบนเอง สมาชิกปกติผ่าน', async () => {
    const { DatabaseSync } = require('node:sqlite');
    const { createAntiRaid } = await import('../lib/antiRaid.js');
    const antiRaid = createAntiRaid(new DatabaseSync(':memory:'));
    const honeypot = '555555555555555555';
    antiRaid.setConfig({ guildId: GUILD, honeypotChannelIds: [honeypot] });

    const hit = antiRaid.evaluateMessage({
        guildId: GUILD, userId: nextUser().id, channelId: honeypot,
        content: 'สวัสดีครับ', accountCreatedAtMs: OLD_ACCOUNT, isAdmin: false
    });
    assert.ok(hit.riskScore >= 50);
    assert.equal(hit.autoExecutable, false);
    assert.equal(hit.banSuggested, false);

    const raidJoin = antiRaid.evaluateJoin({
        guildId: GUILD, userId: nextUser().id, username: 'free nitro gift',
        accountCreatedAtMs: NEW_ACCOUNT, hasAvatar: false, isBot: false
    });
    assert.ok(['timeout_recommended', 'alert_admin'].includes(raidJoin.action));
    assert.equal(raidJoin.autoExecutable, false);

    const normal = antiRaid.evaluateJoin({
        guildId: GUILD, userId: nextUser().id, username: 'somchai',
        accountCreatedAtMs: OLD_ACCOUNT, hasAvatar: true, isBot: false
    });
    assert.equal(normal.action, 'none');
});

// ---------- โหมดจำลอง: กดปุ่มทำครบวง ไม่ต้องพิมพ์คำสั่ง ----------

test('แผงร้านยศสาธารณะยังไม่ตั้งเบอร์: เมนูเลือกยศซื้อด้วยยอดเงินได้ ปิดเฉพาะเติมซอง', () => {
    const panel = RoleShop.RoleShopPanel(GUILD, {
        walletPhone: '', testMode: false,
        roleShopItems: [
            { id: 'vip1', title: 'VIP', roleId: '444444444444444444', price: 59 },
            { id: 'vip2', title: 'VIP Plus', roleId: '444444444444444445', price: 99 },
            { id: 'vip3', title: 'VIP Max', roleId: '444444444444444446', price: 149 }
        ]
    });
    const text = JSON.stringify(panel.embeds[0].data);
    assert.doesNotMatch(text, /ร้านยังไม่เปิดขาย/);
    assert.match(text, /ซื้อด้วยยอดเงินในเซิร์ฟได้เลย/);
    assert.match(text, /เติมซองรอเจ้าของตั้งเบอร์รับเงิน/);
    assert.doesNotMatch(text, /setup_shop/);
    const flat = panel.components.flatMap(row => row.components);
    const ids = flat.map(b => b.data.custom_id);
    // มียศขาย 3 รายการ เมนูเลือกยศต้องโผล่ครบทั้งที่ยังไม่มีเบอร์รับเงิน
    const pick = flat.find(b => b.data.custom_id === 'meovv_roleshop_pick');
    assert.ok(pick, 'ไม่มีเบอร์ เมนูเลือกยศต้องยังอยู่');
    assert.equal(pick.options.length, 3);
    assert.equal(flat.find(b => b.data.custom_id === 'meovv_guild_topup').data.disabled, true);
    assert.notEqual(flat.find(b => b.data.custom_id === 'meovv_guild_bal').data.disabled, true);
    assert.ok(!ids.includes('meovv_setup_phone')); // ปุ่มแอดมินอยู่แผงหลัก ไม่โชว์สาธารณะ
    assert.ok(!ids.includes('meovv_test_panel'));
    assert.ok(!ids.includes('meovv_test_order')); // ยังไม่เปิดโหมด ไม่มีปุ่มออเดอร์จำลอง

    const testPanel = RoleShop.RoleShopPanel(GUILD, {
        walletPhone: '', testMode: true,
        roleShopItems: [{ id: 'vip1', title: 'VIP', roleId: '444444444444444444', price: 59 }]
    });
    const testIds = testPanel.components.flatMap(row => row.components.map(b => b.data.custom_id));
    assert.ok(testIds.includes('meovv_test_order'));
    assert.ok(testIds.includes('meovv_test_role_buy')); // ลองซื้อยศได้แม้ร้านยังไม่เปิด/ไม่มีเบอร์
    assert.match(JSON.stringify(testPanel.embeds[0].data), /โหมดจำลอง/);
});

test('โหมดจำลองกดปุ่มครบวง: เปิดโหมด เหรียญรายวัน เปิดซอง ออเดอร์ สลิป อนุมัติ ไม่มอบยศ', async () => {
    const adminUser = nextUser();
    const member = nextUser(NEW_ACCOUNT); // บัญชีใหม่ที่เคยติดเหรียญรายวันจริง

    // สมาชิกธรรมดากดเปิดโหมดเองไม่ได้
    const denied = fakeInteraction({ kind: 'button', customId: 'meovv_test_on', user: member });
    await TestMode.Handle(denied.interaction);
    assert.match(allText(denied.seen), /เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมิน/);

    // แอดมินกดเปิดโหมดจากแผง
    const on = fakeInteraction({ kind: 'button', customId: 'meovv_test_on', user: adminUser, admin: true });
    await TestMode.Handle(on.interaction);
    assert.match(allText(on.seen), /เปิดโหมดจำลองแล้ว/);
    assert.match(allText(on.seen), /สถานะโหมดจำลอง: \*\*🟢 เปิดอยู่\*\*/);

    // บัญชีใหม่รับเหรียญจำลองรายวันได้ (ไม่เช็กอายุ) แล้วเปิดซองจำลอง
    const daily = fakeInteraction({ kind: 'button', customId: 'meovv_test_daily', user: member });
    await TestMode.Handle(daily.interaction);
    assert.match(allText(daily.seen), /รับเหรียญจำลองแล้ว \*\*\+180\*\*/);

    const pack = fakeInteraction({ kind: 'button', customId: 'meovv_test_pack', user: member });
    await TestMode.Handle(pack.interaction);
    assert.match(allText(pack.seen), /เปิดซองจำลอง/);
    assert.match(allText(pack.seen), /ไม่เข้าคอลเลกชันจริง/);

    // สร้างออเดอร์จำลองจากปุ่ม แล้วส่งสลิปจำลองผ่าน modal
    const order = fakeInteraction({ kind: 'button', customId: 'meovv_test_order', user: member });
    await TestMode.Handle(order.interaction);
    const orderText = allText(order.seen);
    const ref = orderText.match(/TEST-[A-F0-9]{6}/)?.[0];
    assert.ok(ref, orderText);
    assert.match(orderText, /ไม่โอนเงินจริง/);

    const slip = fakeInteraction({
        kind: 'modal', customId: `meovv_test_slip_modal:${ref}`, user: member,
        fields: { note: 'โอนจำลองยอดตามออเดอร์' }
    });
    await TestMode.Handle(slip.interaction);
    assert.match(allText(slip.seen), /รับสลิปจำลองแล้ว/);

    // สมาชิกธรรมดาอนุมัติเองไม่ได้ แอดมินกดอนุมัติได้แต่ไม่มอบยศ/ของจริง
    const selfApprove = fakeInteraction({
        kind: 'button', customId: `meovv_test_decide:${ref}:approve`, user: member
    });
    await TestMode.Handle(selfApprove.interaction);
    assert.match(allText(selfApprove.seen), /เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมิน/);

    const approve = fakeInteraction({
        kind: 'button', customId: `meovv_test_decide:${ref}:approve`, user: adminUser, admin: true
    });
    await TestMode.Handle(approve.interaction);
    assert.match(allText(approve.seen), /อนุมัติสลิปจำลองแล้ว/);
    assert.match(allText(approve.seen), /ไม่ได้มอบยศ\/ของจริง/);

    // ปิดโหมดแล้วเหรียญจำลองใช้ต่อไม่ได้
    const off = fakeInteraction({ kind: 'button', customId: 'meovv_test_off', user: adminUser, admin: true });
    await TestMode.Handle(off.interaction);
    assert.match(allText(off.seen), /ปิดโหมดจำลองแล้ว/);
    const packAfterOff = fakeInteraction({ kind: 'button', customId: 'meovv_test_pack', user: member });
    await TestMode.Handle(packAfterOff.interaction);
    assert.match(allText(packAfterOff.seen), /ยังไม่ได้เปิดโหมดจำลอง/);
});

test('ปุ่มตั้งเบอร์รับเงิน: แอดมินกรอกผ่าน modal แล้วบันทึกขั้นต่อไปชัด', async () => {
    const adminUser = nextUser();
    const open = fakeInteraction({ kind: 'button', customId: 'meovv_setup_phone', user: adminUser, admin: true });
    await RoleShop.Handle(open.interaction);
    assert.equal(open.seen.modals.length, 1);

    const member = nextUser();
    const denied = fakeInteraction({ kind: 'button', customId: 'meovv_setup_phone', user: member });
    await RoleShop.Handle(denied.interaction);
    assert.match(allText(denied.seen), /เฉพาะเจ้าของเซิร์ฟเวอร์หรือแอดมิน/);
    assert.equal(denied.seen.modals.length, 0);

    const submit = fakeInteraction({
        kind: 'modal', customId: 'meovv_setup_phone_modal', user: adminUser, admin: true,
        fields: { phone: '0812345678' }
    });
    await RoleShop.Handle(submit.interaction);
    assert.match(allText(submit.seen), /ขั้นที่ 1 เสร็จแล้ว/);
    assert.match(allText(submit.seen), /ขั้นที่ 2/);
    const ids = submit.seen.edits[0].components.flatMap(row => row.components.map(b => b.data.custom_id));
    assert.ok(ids.includes('meovv_setup_send_panel'));
});

test('ตัวติดตั้งไม่โชว์รหัสระบบในหัวข้อห้อง และแผงประจำห้องไม่โพสต์ซ้ำ', () => {
    // bot/index.js โหลดแยกไม่ได้ (ล็อกอินตอนโหลด) จึงตรวจจากซอร์สตรง ๆ
    // กันถอยหลังจุดที่ใช้งานจริงเจอ: หัวข้อ meovv:auto:*, แผงร้านยศซ้ำเพราะ
    // เครื่องหมายหาแผงเดิมไม่ตรง custom_id จริง และแผงยืนยันซ้ำสองห้อง
    const source = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
    assert.doesNotMatch(source, /topic: `\$\{topic\} · \$\{marker\}`/);
    assert.doesNotMatch(source, /postPanelIfMissing\(rooms\.shop, 'role_shop'/);
    assert.match(source, /postOrUpdateRoleShopPanel\(rooms\.shop/);
    assert.match(source, /\['meovv_guild_bal', 'meovv_roleshop_pick', 'meovv_guild_topup'\]/);
    assert.match(source, /setupRoomIds/);
    assert.match(source, /cleanupDuplicateSetupRoom/);
    // ห้องต้อนรับเป็นข้อความทัก + ปุ่มไปห้องยืนยัน ไม่ใช่แผงยืนยันตัวตนอันที่สอง
    assert.match(source, /meovv_welcome_info/);
    assert.match(source, /ไปห้องยืนยันตัวตน/);
    // /stock บอกขอบเขตสต็อกร้านหลัก และข้อความห้องการ์ดแปลงแท็กดิบเป็นชื่อ
    assert.match(source, /สต็อกร้านหลักของ meovv \(ใช้ร่วมทุกเซิร์ฟเวอร์/);
    assert.match(source, /ensureChannelMentionSafe\(interaction\.channel\)/);
    assert.match(source, /fixMentionPayloadForGuild/);
    // สถานะร้านบนแผงหลักตัดสินจากแผงที่วางจริงทุกห้อง ไม่ใช่ห้อง
    // หน้าร้านห้องเดียว เจอห้องไหนบันทึกทะเบียนไว้ซิงก์รอบต่อไป
    // และรีเฟรชแผงขายยศต้องไล่ทุกห้อง ไม่ค้างสถานะจำลองชุดเก่า
    assert.match(source, /const otherRooms = /);
    assert.match(source, /recordRoleShopPanelChannel\(\s*interaction\.guildId, foundRoom\.id/);
    assert.match(source, /source: 'any-room'/);
    // ยศขายได้จริงต้องมอบได้จริง ยศอยู่สูงกว่ายศบอทไม่นับเป็นของขาย
    assert.match(source, /ยศนี้อยู่สูงกว่ายศบอท/);
});

test('ฐานข้อมูลการ์ดเปิดพลาดชั่วคราวแล้วลองเปิดใหม่เอง ไม่ปิดค้างจนรีสตาร์ท', async () => {
    const user = nextUser();
    const before = fakeInteraction({ commandName: 'cat_coins', user });
    await CatCards.Handle(before.interaction);
    assert.doesNotMatch(allText(before.seen), /ปิดชั่วคราว/);
    // แกล้งว่าเปิดฐานข้อมูลพลาดและครบเวลารอแล้ว
    CatCards.__simulateStoreFailureForTest();
    const after = fakeInteraction({ commandName: 'cat_coins', user });
    await CatCards.Handle(after.interaction);
    assert.doesNotMatch(allText(after.seen), /ปิดชั่วคราว/, 'ต้องลองเปิดฐานข้อมูลใหม่เองและใช้ได้');
    assert.ok(await CatCards.getSharedStore(), 'store ต้องกลับมาใช้ได้');
    // แผงหลักใช้ค่านี้ตัดสินพร้อมใช้ ต้องมาจากการลองเปิดฐานจริง
    const status = await CatCards.getCardDbStatus();
    assert.equal(status.ready, true);
});

// จำลองกดปุ่มการ์ดชนิดเดียวกันสามใบ: รหัสไม่ซ้ำตอนส่ง และตัวรับ
// อ่านหัวข้อตั๋วกับรหัสยศเดิมได้ทุกใบ ไม่ใช่พังใบที่สองเป็นต้นไป
test('การ์ดปุ่มซ้ำสามใบ กดทุกใบตัวรับอ่านค่าเดิม', () => {
    const {
        createUniqueCustomId, studioButtonCustomId, stripDuplicateButtonSuffix
    } = require('./studioCardButtons.js');
    const unique = createUniqueCustomId();
    const roleId = '123456789012345678';
    const pressed = [
        { action: 'ticket', topic: 'ติดต่อสอบถาม' },
        { action: 'ticket', topic: 'ติดต่อสอบถาม' },
        { action: 'ticket', topic: 'ติดต่อสอบถาม' },
        { action: 'verify', roleId },
        { action: 'verify', roleId },
        { action: 'verify', roleId }
    ].map(button => studioButtonCustomId(button, unique));
    assert.equal(new Set(pressed).size, pressed.length, 'Discord ต้องรับทั้งข้อความ');
    const readBack = pressed.map(id => stripDuplicateButtonSuffix(id).split(':')[1]);
    assert.deepEqual(readBack,
        ['ติดต่อสอบถาม', 'ติดต่อสอบถาม', 'ติดต่อสอบถาม', roleId, roleId, roleId]);
});

// อาการจริง 2.32.0: แผงเหรียญปุ่มเปิดซองซ้ำสองปุ่ม ห้องต่อสู้โชว์
// [object Object] ปุ่มกลับชื่อไม่ตรงปลายทาง
test('แผงเหรียญเปิดซองใบเดียว ห้องต่อสู้บทพูดจริง ปุ่มกลับแผงการ์ด', async () => {
    const user = nextUser();
    await CatCards.Handle(fakeInteraction({ commandName: 'cat_daily', user }).interaction);
    const coins = fakeInteraction({ commandName: 'cat_coins', user });
    await CatCards.Handle(coins.interaction);
    const payload = coins.seen.replies.at(-1);
    const buttons = (payload.components || []).flatMap(row =>
        (row.components || row.data?.components || []).map(b => b.data || b));
    const ids = buttons.map(b => b.custom_id).filter(Boolean);
    assert.equal(ids.filter(id => id.startsWith('cc_open')).length, 1, 'เปิดซองต้องมีใบเดียว');
    assert.equal(new Set(ids).size, ids.length, 'รหัสปุ่มห้ามซ้ำทั้งข้อความ');
    assert.ok(buttons.some(b => b.label === 'กลับแผงการ์ด'
        && String(b.custom_id).endsWith(':cat')), 'ปุ่มกลับต้องพาไปแผงการ์ดตามชื่อ');
    const embed = payload.embeds?.[0]?.data || payload.embeds?.[0] || {};
    assert.equal(embed.image, undefined, 'กล่องเช็กเหรียญต้องไม่มีแถบรูปว่าง');
    assert.equal(embed.thumbnail, undefined, 'กล่องเช็กเหรียญต้องไม่มีรูปย่อค้าง');
    assert.match(embed.description, /คงเหลือ \*\*180\*\* เหรียญ/);
    assert.match(embed.description, /อัตราออก/);
    assert.ok(ids.some(id => id.startsWith('cc_daily')), 'ปุ่มรับเหรียญต้องอยู่ครบ');
    assert.ok(ids.some(id => id.startsWith('cc_collection')), 'ปุ่มคอลเลกชันต้องอยู่ครบ');
    assert.ok(ids.some(id => id.startsWith('cc_top')), 'ปุ่มอันดับต้องอยู่ครบ');

    for (let i = 0; i < 3; i += 1) {
        await CatCards.Handle(fakeInteraction({ commandName: 'cat_pack', user }).interaction);
    }
    const battle = fakeInteraction({ kind: 'button', customId: `cc_battle:${user.id}`, user });
    await CatCards.Handle(battle.interaction);
    const text = allText(battle.seen);
    assert.ok(!text.includes('[object Object]'), 'ห้องต่อสู้ห้ามโชว์ object ดิบ');
    assert.match(text, /ห้องต่อสู้|การ์ดอย่างน้อย 3 แบบ/);
});

// คำสั่งโหมดจำลองเปลี่ยนชื่อเป็นภาษาไทย คำสั่งเก่าต้องตอบชี้ทาง ไม่หายเงียบ
test('คำสั่ง /โหมดจำลอง เปิดแผงได้ คำสั่งเก่า /test_mode ตอบชี้ชื่อใหม่พร้อมปุ่ม', async () => {
    const names = TestMode.commands.map(c => c.toJSON().name);
    assert.deepEqual(names, ['โหมดจำลอง', 'test_mode']);
    const subs = TestMode.commands[0].toJSON().options.map(o => o.name);
    assert.deepEqual(subs,
        ['เปิดแผง', 'เปิด', 'ปิด', 'เติมเหรียญ', 'รายวัน', 'เปิดซอง', 'ออเดอร์', 'ส่งสลิป', 'อนุมัติ', 'ปฏิเสธ', 'ยกเลิก']);

    const user = nextUser();
    const legacy = fakeInteraction({ commandName: 'test_mode', subcommand: 'panel', user });
    await TestMode.Handle(legacy.interaction);
    const legacyText = allText(legacy.seen);
    assert.match(legacyText, /เปลี่ยนชื่อเป็น \*\*\/โหมดจำลอง\*\*/);
    const legacyButtons = (legacy.seen.replies[0]?.components || [])
        .flatMap(row => row.components.map(b => b.data));
    assert.ok(legacyButtons.some(b => b.custom_id === 'meovv_test_panel'),
        'คำสั่งเก่าต้องมีปุ่มเปิดแผงให้กดต่อ ไม่ต้องพิมพ์คำสั่งใหม่เอง');

    const fresh = fakeInteraction({ commandName: 'โหมดจำลอง', subcommand: 'เปิดแผง', user });
    await TestMode.Handle(fresh.interaction);
    assert.match(allText(fresh.seen), /แผงควบคุมโหมดจำลอง/);
});

// ---------- สลิปจำลองครั้งแรกต้องเข้า ไม่โต้ตอบล้มเหลว ----------

test('ปุ่มส่งสลิปตอนระบบยังโหลดไม่เสร็จ เปิดฟอร์มทันทีไม่รอโหลด', async () => {
    const user = nextUser();
    TestMode.__setLibsReadyForTest(null);
    try {
        const press = fakeInteraction({
            kind: 'button', customId: 'meovv_test_slip:TEST-COLD01', user
        });
        await TestMode.Handle(press.interaction);
        assert.equal(press.seen.modals.length, 1, 'ต้องเปิดฟอร์มเลย ไม่รอโหลดระบบ');
        assert.equal(press.seen.modals[0].toJSON().custom_id,
            'meovv_test_slip_modal:TEST-COLD01');
        assert.equal(press.seen.replies.length, 0);
        assert.equal(press.seen.deferReplies.length, 0);
    } finally {
        await TestMode.loadLibs();
    }
});

test('ส่งสลิปจำลองครั้งแรกจากใบเฉพาะคนกดแบบเก่า เข้าเลยไม่แก้ทับใบเดิม', async () => {
    const adminUser = nextUser();
    const member = nextUser();
    const on = fakeInteraction({
        kind: 'button', customId: 'meovv_test_on', user: adminUser, admin: true
    });
    await TestMode.Handle(on.interaction);
    assert.match(allText(on.seen), /เปิดโหมดจำลองแล้ว/);

    const order = fakeInteraction({
        kind: 'button', customId: 'meovv_test_order', user: member
    });
    await TestMode.Handle(order.interaction);
    const ref = allText(order.seen).match(/TEST-[A-F0-9]{6}/)?.[0];
    assert.ok(ref, allText(order.seen));

    // ใบเฉพาะคนกดแบบเก่า: ธงเฉพาะคนกดอย่างเดียว ไม่มีธง Components V2
    // เดิมตอบรับแบบแก้ใบเดิมแล้วแก้ทับด้วยแผง V2 ไม่ได้ โต้ตอบล้มเหลว
    // ครั้งแรก ตอนนี้ตอบรับเป็นใบรอเฉพาะคนกดติดธง V2 ตั้งแต่แรก
    const slip = fakeInteraction({
        kind: 'modal', customId: `meovv_test_slip_modal:${ref}`, user: member,
        fields: { note: 'โอนจำลองยอดตามออเดอร์' },
        message: { id: '800000000000000777', flags: 64, components: [] }
    });
    await TestMode.Handle(slip.interaction);
    assert.equal(slip.seen.deferUpdates, 0, 'ห้ามตอบรับแบบแก้ใบเก่า');
    assert.equal(slip.seen.deferReplies.length, 1);
    assert.equal(slip.seen.deferReplies[0].flags, 64 | 32768,
        'ใบรอต้องติดธงเฉพาะคนกดและ Components V2 ตั้งแต่ตอบรับ');
    assert.equal(slip.seen.updates.length, 0, 'ห้ามแก้ทับใบเฉพาะคนกดแบบเก่า');
    assert.match(allText(slip.seen), /รับสลิปจำลองแล้ว/);

    const off = fakeInteraction({
        kind: 'button', customId: 'meovv_test_off', user: adminUser, admin: true
    });
    await TestMode.Handle(off.interaction);
    assert.match(allText(off.seen), /ปิดโหมดจำลองแล้ว/);
});

// ---------- DM ออเดอร์จำลองใบเดียวต่อสถานะ ----------

const DM_BOT_ID = '999999999999999999';
const DM_APPROVED_LABEL = '✅ อนุมัติแล้ว (จำลอง ไม่มอบยศ/ของจริง)';
function fakeDmSetup(dbName, { sendDelayMs = 0, onSend = null } = {}) {
    const buyer = nextUser();
    const messages = [];
    let seq = 800000000000000000n;
    const channel = {
        id: '700000000000000001',
        messages: {
            fetch: async ({ limit = 100, before } = {}) => {
                let list = [...messages];
                if (before) list = list.filter(m => BigInt(m.id) < BigInt(before));
                return list.slice(0, limit);
            }
        },
        send: async payload => {
            if (sendDelayMs) {
                await new Promise(resolve => setTimeout(resolve, sendDelayMs));
            }
            const msg = {
                id: String(++seq),
                author: { id: DM_BOT_ID },
                content: payload.content,
                delete: async () => {
                    const at = messages.indexOf(msg);
                    if (at >= 0) messages.splice(at, 1);
                    return msg;
                }
            };
            messages.unshift(msg);
            if (onSend) onSend(messages, msg, payload);
            return msg;
        }
    };
    const buyerUser = { ...buyer, createDM: async () => channel };
    const client = {
        user: { id: DM_BOT_ID },
        users: { fetch: async () => buyerUser }
    };
    const libs = {
        testStore: { dbPath: path.join(TMP, dbName) },
        discordSync: {
            testOrderStatusLabel: status =>
                (status === 'approved_test' ? DM_APPROVED_LABEL : status)
        },
        store: { getGuildSettings: () => ({}) }
    };
    const orderFor = ref => ({
        ref, status: 'approved_test', guildId: GUILD,
        buyerId: buyer.id, itemTitle: 'ยศจำลอง (จำลอง)', price: 59
    });
    const notify = (order, options = { claimWaitMs: 3000, claimPollMs: 10 }) =>
        TestMode.notifyTestOrderDm(libs, { user: buyerUser, client }, client, order, options);
    return { buyer, messages, channel, libs, orderFor, notify };
}

test('DM อนุมัติจำลอง: สองทางเรียกพร้อมกัน ส่งใบเดียว', async () => {
    const setup = fakeDmSetup('dm-concurrent.db', { sendDelayMs: 40 });
    const order = setup.orderFor('TEST-DM0001');
    const results = await Promise.all([setup.notify(order), setup.notify(order)]);
    assert.deepEqual([...results].sort(), ['duplicate', 'sent']);
    assert.equal(setup.messages.length, 1, 'DM อนุมัติต้องมีใบเดียว');
    assert.match(setup.messages[0].content, /TEST-DM0001/);
    assert.match(setup.messages[0].content, /อนุมัติแล้ว/);

    // บอทเริ่มใหม่ ตัวกันซ้ำในหน่วยความจำหาย ประวัติ DM ถูกล้างจากสายตา
    // บันทึกในฐานข้อมูลยังกันไม่ให้ทักซ้ำอยู่
    setup.messages.length = 0;
    TestMode.__resetNotifyMemoryForTest();
    assert.equal(await setup.notify(order), 'duplicate');
    assert.equal(setup.messages.length, 0, 'เริ่มใหม่แล้วห้ามทักซ้ำ');
});

test('DM อนุมัติจำลอง: เจอใบเดิมในประวัติก่อนส่ง ไม่ส่งซ้ำและบันทึกกันซ้ำ', async () => {
    const setup = fakeDmSetup('dm-history.db');
    const order = setup.orderFor('TEST-DM0002');
    setup.messages.push({
        id: '800000000000000100',
        author: { id: DM_BOT_ID },
        content: `🧪 **ออเดอร์จำลอง \`TEST-DM0002\`**\nสถานะ: **${DM_APPROVED_LABEL}**`,
        delete: async () => null
    });
    TestMode.__resetNotifyMemoryForTest();
    assert.equal(await setup.notify(order), 'duplicate');
    assert.equal(setup.messages.length, 1, 'เจอใบเดิมแล้วห้ามส่งใบที่สอง');

    // รอบหลังใบเดิมอยู่ลึกเกินที่ค้นหรือประวัติหายจากสายตา
    // บันทึกที่ลงฐานไว้ตอนเจอใบเดิมยังกันซ้ำให้
    setup.messages.length = 0;
    TestMode.__resetNotifyMemoryForTest();
    assert.equal(await setup.notify(order), 'duplicate');
    assert.equal(setup.messages.length, 0);
});

test('DM อนุมัติจำลอง: ส่งพลาดครั้งแรก รอบหลังส่งแทนได้ไม่ค้างถาวร', async () => {
    const setup = fakeDmSetup('dm-retry.db');
    const order = setup.orderFor('TEST-DM0003');
    const realSend = setup.channel.send;
    let attempts = 0;
    setup.channel.send = async payload => {
        attempts += 1;
        if (attempts === 1) throw new Error('ผู้ซื้อปิด DM ไว้ชั่วคราว');
        return realSend(payload);
    };
    assert.equal(await setup.notify(order), 'failed');
    assert.equal(setup.messages.length, 0);
    assert.equal(await setup.notify(order), 'sent');
    assert.equal(setup.messages.length, 1);
    TestMode.__resetNotifyMemoryForTest();
    assert.equal(await setup.notify(order), 'duplicate');
    assert.equal(setup.messages.length, 1);
});

test('DM อนุมัติจำลอง: บอทอีกเครื่องคนละฐานส่งตัดหน้า เหลือใบแรกสุดใบเดียว', async () => {
    const setup = fakeDmSetup('dm-cross.db', {
        onSend: (messages, _msg, payload) => {
            // อีกเครื่องส่งใบเดียวกันไปก่อนแล้ว แต่เพิ่งโผล่ในประวัติตอนนี้
            messages.push({
                id: '799999999999999999',
                author: { id: DM_BOT_ID },
                content: payload.content,
                delete: async () => null
            });
        }
    });
    const order = setup.orderFor('TEST-DM0004');
    assert.equal(await setup.notify(order), 'duplicate');
    assert.equal(setup.messages.length, 1, 'ต้องเหลือ DM ใบเดียว');
    assert.equal(setup.messages[0].id, '799999999999999999',
        'ใบที่เก็บไว้คือใบแรกสุด ใบซ้ำของเครื่องนี้ถูกลบ');
});

test('DM อนุมัติจำลอง: เว็บทักไปก่อนแล้ว Discord ต้องไม่ทักใบที่สอง', async () => {
    const setup = fakeDmSetup('dm-web-first.db');
    // เว็บอนุมัติแล้วทัก DM ไปก่อน บันทึกจองใช้ชื่อสถานะฝั่งเว็บ delivered
    // เดิมฝั่ง Discord เช็กเฉพาะ approved_test เลยไม่เห็นว่าทักไปแล้ว
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(setup.libs.testStore.dbPath);
    try {
        db.exec(`CREATE TABLE IF NOT EXISTS test_order_dm_notices (
            ref TEXT NOT NULL, status TEXT NOT NULL,
            buyer_id TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'sending',
            claim_id TEXT NOT NULL DEFAULT '', message_id TEXT NOT NULL DEFAULT '',
            claimed_at INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (ref, status))`);
        db.prepare(`INSERT INTO test_order_dm_notices
            (ref, status, buyer_id, state, claim_id, claimed_at, sent_at)
            VALUES ('TEST-DM0005', 'delivered', ?, 'sent', 'web', ?, ?)`)
            .run(setup.buyer.id, Date.now(), Date.now());
    } finally {
        db.close();
    }
    TestMode.__resetNotifyMemoryForTest();
    const order = setup.orderFor('TEST-DM0005');
    assert.equal(await setup.notify(order), 'duplicate');
    assert.equal(setup.messages.length, 0, 'เว็บทักแล้ว Discord ห้ามทักซ้ำ');
    // สถานะส่งมอบจำลองก็คือขั้นอนุมัติเดียวกัน ไม่ใช่ DM อีกใบ
    assert.equal(await setup.notify({ ...order, status: 'delivered_test' }), 'duplicate');
    assert.equal(setup.messages.length, 0);
});
