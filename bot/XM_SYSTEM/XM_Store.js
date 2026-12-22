const fs = require('fs');
const path = require('path');
// โฟลเดอร์ข้อมูลยึดรากโปรเจกต์เสมอผ่านตัวกลางเดียวกับทุกโมดูล
// ค่าสัมพัทธ์ที่ตีความตามโฟลเดอร์ทำงานเคยทำให้บอทกับเว็บเปิดฐานคนละไฟล์
const DIR = require('../dataDir.js').resolveDataDir();
fs.mkdirSync(DIR, { recursive: true });

const file = name => path.join(DIR, `${name}.json`);
const read = name => {
    // ยอดกระเป๋ายศอ่านจาก SQLite เสมอ ไฟล์ guild_balances.json เป็นแค่สำเนา
    if (name === 'guild_balances') {
        try { return getGuildWallet().listBalances(); } catch { return {}; }
    }
    try {
        if (!fs.existsSync(file(name))) return {};
        const parsed = JSON.parse(fs.readFileSync(file(name), 'utf8'));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
};
function set(name, key, value) {
    // ตั้งยอดกระเป๋าร้านหลักตรง ๆ ต้องเข้า SQLite พร้อมประวัติ ไม่เขียนไฟล์ทับยอดจริง
    if (name === 'balance' && /^\d{15,22}$/.test(String(key || '').trim())) {
        const target = value === undefined ? 0 : money(value);
        if (target >= 0) {
            const current = GetBalance(key);
            const delta = Math.round((target - current) * 100);
            if (delta !== 0) {
                getWallet().applyDelta({
                    userId: String(key).trim(),
                    deltaSatang: delta,
                    kind: 'bot_set_balance',
                    note: 'ตั้งยอดกระเป๋าโดยตรงผ่าน XM_Store'
                });
            }
            return;
        }
    }
    // ตั้งยอดกระเป๋ายศตรง ๆ ต้องเข้า SQLite พร้อมประวัติ ไม่เขียนไฟล์ทับยอดจริง
    if (name === 'guild_balances') {
        const [guildId, userId, ...rest] = String(key || '').trim().split(':');
        if (!rest.length && /^\d{15,22}$/.test(guildId || '') && /^\d{15,22}$/.test(userId || '')) {
            const target = value === undefined ? 0 : money(value);
            if (target >= 0) {
                getGuildWallet().setBalance({
                    guildId,
                    userId,
                    targetSatang: Math.round(target * 100),
                    kind: 'guild_set_balance',
                    note: 'ตั้งยอดกระเป๋ายศโดยตรงผ่าน XM_Store'
                });
                return;
            }
        }
        // คีย์/ยอดกระเป๋ายศรูปแบบผิด ไม่เขียนลงไฟล์สำเนาให้ยอดจริงเพี้ยน
        return;
    }
    const data = read(name);
    if (value === undefined) delete data[key];
    else data[key] = value;
    fs.writeFileSync(file(name) + '.tmp', JSON.stringify(data, null, 2));
    fs.renameSync(file(name) + '.tmp', file(name));
}

const money = n => {
    const v = Math.round(Number(n) * 100) / 100;
    return Number.isFinite(v) ? v : 0;
};

// กระเป๋าร้านหลักใช้แกนเดียวกับเว็บ (lib/walletLedger.cjs): ยอดอยู่ใน SQLite
// ปรับยอดพร้อมประวัติในธุรกรรมเดียว balance.json เป็นแค่สำเนาอ่านอย่างเดียว
// เดิมบอทแก้ balance.json ตรง ๆ ยอดจึงหลุดจากประวัติและชนกับฝั่งเว็บได้
let walletLedger = null;
function getWallet() {
    if (walletLedger) return walletLedger;
    const { DatabaseSync } = require('node:sqlite');
    const { createWalletLedger } = require('../../lib/walletLedger.cjs');
    const db = new DatabaseSync(path.join(DIR, 'meovv.db'));
    walletLedger = createWalletLedger({ db, dataDir: DIR });
    return walletLedger;
}

const GetBalance = id => money(getWallet().getBalance(String(id || '').trim()));
function AddBalanceDetailed(id, amount, meta = {}) {
    const cleanId = String(id || '').trim();
    const value = money(amount);
    if (!(value > 0)) throw new Error('จำนวนเงินไม่ถูกต้อง');
    const out = getWallet().applyDelta({
        userId: cleanId,
        deltaSatang: Math.round(value * 100),
        kind: meta.kind || 'bot_credit',
        ref: meta.ref || '',
        note: meta.note || '',
        idempotencyKey: meta.idempotencyKey || ''
    });
    return {
        balance: out.balance, resultBalance: out.resultBalance,
        currentBalance: out.currentBalance, previous: out.previous,
        duplicate: out.duplicate, txId: out.txId
    };
}
function AddBalance(id, amount, meta = {}) {
    return AddBalanceDetailed(id, amount, meta).balance;
}
function DeductBalanceDetailed(id, amount, meta = {}) {
    const cleanId = String(id || '').trim();
    const value = money(amount);
    if (!(value > 0)) return { ok: false, insufficient: true, balance: GetBalance(cleanId) };
    try {
        const out = getWallet().applyDelta({
            userId: cleanId,
            deltaSatang: -Math.round(value * 100),
            kind: meta.kind || 'bot_debit',
            ref: meta.ref || '',
            note: meta.note || '',
            idempotencyKey: meta.idempotencyKey || ''
        });
        return {
            ok: true, balance: out.balance, resultBalance: out.resultBalance,
            currentBalance: out.currentBalance, previous: out.previous,
            duplicate: out.duplicate, txId: out.txId
        };
    } catch (err) {
        if (err.code === 'INSUFFICIENT_BALANCE') {
            return { ok: false, insufficient: true, balance: money((err.balanceSatang || 0) / 100) };
        }
        throw err;
    }
}
function DeductBalance(id, amount, meta = {}) {
    return DeductBalanceDetailed(id, amount, meta).ok;
}

// ประวัติตามหลัง Add/Deduct: แถวประวัติเขียนพร้อมยอดไปแล้ว ฟังก์ชันนี้เติม
// kind/ref/note ลงแถวเดิมเมื่อยอดตรงกัน ไม่เขียนซ้ำสองแถว
function RecordWalletTx({ userId, kind = 'topup', amount = 0, balanceAfter = 0, ref = '', note = '', idempotencyKey = '' }) {
    const cleanId = String(userId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return false;
    try {
        getWallet().recordTransaction({
            userId: cleanId,
            kind,
            amountSatang: Math.round(money(amount) * 100),
            balanceAfterSatang: Math.round(money(balanceAfter) * 100),
            ref,
            note,
            idempotencyKey
        });
        return true;
    } catch {
        return false;
    }
}

// จองซอง TrueMoney ในฐานข้อมูลเดียวกับเว็บ กดพร้อมกันข้ามช่องทางมีผู้ชนะคนเดียว
// รับซองสำเร็จแล้วแถวจองเก็บยอดไว้ถาวร รีสตาร์ตแล้วกดซองเดิมจะไม่เติมซ้ำ
const ClaimVoucher = input => getWallet().claimVoucher(input);
const CompleteVoucherClaim = input => getWallet().completeVoucherClaim(input);
const ReleaseVoucherClaim = (code, opts) => getWallet().releaseVoucherClaim(code, opts);
const GetVoucherClaim = code => getWallet().getVoucherClaim(code);
const FindWalletTx = idempotencyKey => getWallet().findByIdempotencyKey(idempotencyKey);

// กระเป๋ายศประจำเซิร์ฟใช้แกน lib/guildWalletLedger.cjs แบบเดียวกับกระเป๋าหลัก:
// ยอดสตางค์อยู่ใน SQLite ปรับยอดพร้อมประวัติในธุรกรรมเดียว มีคีย์กันเติมซ้ำ
// guild_balances.json เป็นแค่สำเนาอ่านอย่างเดียวสำหรับโค้ดเก่า/ถอยรุ่น
// ใช้ฐาน meovv.db เดียวกับเว็บและกระเป๋าหลัก แต่คนละการเชื่อมต่อ
let guildWalletLedger = null;
function getGuildWallet() {
    if (guildWalletLedger) return guildWalletLedger;
    const { DatabaseSync } = require('node:sqlite');
    const { createGuildWalletLedger } = require('../../lib/guildWalletLedger.cjs');
    const db = new DatabaseSync(path.join(DIR, 'meovv.db'));
    guildWalletLedger = createGuildWalletLedger({ db, dataDir: DIR });
    return guildWalletLedger;
}

const GetGuildBalance = (guildId, userId) => money(getGuildWallet().getBalance(guildId, userId));
function AddGuildBalance(guildId, userId, amount, meta = {}) {
    const value = money(amount);
    if (!(value > 0)) throw new Error('จำนวนเงินไม่ถูกต้อง');
    const out = getGuildWallet().applyDelta({
        guildId: String(guildId || '').trim(),
        userId: String(userId || '').trim(),
        deltaSatang: Math.round(value * 100),
        kind: meta.kind || 'guild_credit',
        ref: meta.ref || '',
        note: meta.note || '',
        idempotencyKey: meta.idempotencyKey || ''
    });
    return { balance: out.balance, duplicate: out.duplicate, txId: out.txId };
}
function DeductGuildBalance(guildId, userId, amount, meta = {}) {
    const value = money(amount);
    if (!(value > 0)) return false;
    try {
        const out = getGuildWallet().applyDelta({
            guildId: String(guildId || '').trim(),
            userId: String(userId || '').trim(),
            deltaSatang: -Math.round(value * 100),
            kind: meta.kind || 'guild_debit',
            ref: meta.ref || '',
            note: meta.note || '',
            idempotencyKey: meta.idempotencyKey || ''
        });
        return { balance: out.balance, duplicate: out.duplicate, txId: out.txId };
    } catch (err) {
        if (err.code === 'INSUFFICIENT_BALANCE') return false;
        throw err;
    }
}
// เช็กว่ารายการเงินกระเป๋ายศคีย์นี้เคยบันทึกแล้วหรือยัง (กันเติมซองซ้ำก่อนเรียกผู้ให้บริการ)
const FindGuildWalletTx = idempotencyKey => getGuildWallet().findByIdempotencyKey(idempotencyKey);

// จองออเดอร์ซื้อยศพร้อมหักเงินในธุรกรรมเดียว กดพร้อมกัน/กดซ้ำได้ใบเดิม
// เงินไม่พอคืน action 'insufficient' ไม่เหลือออเดอร์ค้าง
function ClaimGuildRoleOrder(guildId, userId, { itemId = '', roleId, price, ref, note = '', memberHasRole = false, durationDays = 0, roleTitle = '', renewTimed = false } = {}) {
    try {
        return getGuildWallet().claimRoleOrder({
            guildId: String(guildId || '').trim(),
            userId: String(userId || '').trim(),
            itemId,
            roleId,
            priceSatang: Math.round(money(price) * 100),
            ref,
            note,
            memberHasRole,
            durationDays,
            roleTitle,
            renewTimed
        });
    } catch (err) {
        if (err.code === 'INSUFFICIENT_BALANCE') {
            return { action: 'insufficient', duplicate: false, order: null, balance: money((err.balanceSatang || 0) / 100) };
        }
        throw err;
    }
}
const CompleteGuildRoleOrder = ref => getGuildWallet().completeRoleOrder(ref);
const RefundGuildRoleOrder = (ref, note = '') => getGuildWallet().refundRoleOrder(ref, { note });
const FindActiveGuildRoleOrder = (guildId, userId, roleId) => getGuildWallet().findActiveRoleOrder(guildId, userId, roleId);
const FindGuildRoleOrderByRef = ref => getGuildWallet().findRoleOrderByRef(ref);
const ListPendingGuildRoleOrders = (guildId, limit) => getGuildWallet().listPendingRoleOrders(guildId, limit);
const ListGuildRoleOrders = (guildId, limit) => getGuildWallet().listRoleOrders(guildId, limit);
const GuildRoleOrderSummary = guildId => getGuildWallet().roleOrderSummary(guildId);

// โอนกระเป๋าเว็บเข้ากระเป๋าเซิร์ฟ ใช้ตัวกลางเดียวกับฝั่งเว็บ
// สองบัญชีต้องอยู่บนการเชื่อมต่อเดียวกันถึงจะโอนในธุรกรรมเดียวได้
let walletBridge = null;
function getWalletBridge() {
    if (walletBridge) return walletBridge;
    const { DatabaseSync } = require('node:sqlite');
    const { createWalletBridge } = require('../../lib/walletBridge.cjs');
    const db = new DatabaseSync(path.join(DIR, 'meovv.db'));
    walletBridge = createWalletBridge({ db, dataDir: DIR });
    return walletBridge;
}
const WalletBalances = (guildId, userId) => getWalletBridge().balances({
    guildId: String(guildId || '').trim(),
    userId: String(userId || '').trim()
});
function TransferWebToGuild(guildId, userId, amount, meta = {}) {
    const value = money(amount);
    if (!(value > 0)) throw new Error('ใส่จำนวนเงินที่จะโอนให้ถูกหน่อย');
    return getWalletBridge().transferWebToGuild({
        guildId: String(guildId || '').trim(),
        userId: String(userId || '').trim(),
        amountSatang: Math.round(value * 100),
        idempotencyKey: meta.idempotencyKey || ''
    });
}

// วันหมดอายุยศมีอายุอยู่ตาราง guild_role_grants ฐาน meovv.db เดียวกับเว็บ
// รอบกวาดฝั่งเว็บถอดยศ+แจ้งเตือนให้เอง ตัวนี้แค่บันทึก/ต่ออายุ/อ่าน
let timedRoleGrants = null;
function getTimedRoleGrants() {
    if (timedRoleGrants) return timedRoleGrants;
    const { DatabaseSync } = require('node:sqlite');
    const { createTimedRoleGrants } = require('../../lib/timedRoleGrants.cjs');
    const db = new DatabaseSync(path.join(DIR, 'meovv.db'));
    timedRoleGrants = createTimedRoleGrants({ db });
    return timedRoleGrants;
}
const RecordTimedRoleGrant = input => getTimedRoleGrants().recordOrExtendGrant(input);
const GetActiveTimedRoleGrant = (guildId, userId, roleId) => getTimedRoleGrants().getActiveGrant(guildId, userId, roleId);
const ListMyTimedRoleGrants = (guildId, userId) => getTimedRoleGrants().listActiveGrantsForUser(guildId, userId);

module.exports = {
    read, set, GetBalance, AddBalance, AddBalanceDetailed, DeductBalance, DeductBalanceDetailed, RecordWalletTx,
    ClaimVoucher, CompleteVoucherClaim, ReleaseVoucherClaim, GetVoucherClaim, FindWalletTx,
    GetGuildBalance, AddGuildBalance, DeductGuildBalance, FindGuildWalletTx,
    WalletBalances, TransferWebToGuild,
    ClaimGuildRoleOrder, CompleteGuildRoleOrder, RefundGuildRoleOrder, FindActiveGuildRoleOrder,
    FindGuildRoleOrderByRef, ListPendingGuildRoleOrders, ListGuildRoleOrders, GuildRoleOrderSummary,
    RecordTimedRoleGrant, GetActiveTimedRoleGrant, ListMyTimedRoleGrants
};
