const fs = require('fs');
const path = require('path');
// MEOVV_XM_DATA_DIR ใช้เฉพาะเทสต์จำลองในเครื่อง ให้ชี้ไปโฟลเดอร์ชั่วคราว
// ไม่แตะข้อมูลจริง ค่าเริ่มต้นยังเป็น XM_DATA เดิม
const DIR = process.env.MEOVV_XM_DATA_DIR || path.join(__dirname, '../XM_DATA');
fs.mkdirSync(DIR, { recursive: true });

const file = name => path.join(DIR, `${name}.json`);
const read = name => {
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
function AddBalance(id, amount, meta = {}) {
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
    return out.balance;
}
function DeductBalance(id, amount, meta = {}) {
    const cleanId = String(id || '').trim();
    const value = money(amount);
    if (!(value > 0)) return false;
    try {
        getWallet().applyDelta({
            userId: cleanId,
            deltaSatang: -Math.round(value * 100),
            kind: meta.kind || 'bot_debit',
            ref: meta.ref || '',
            note: meta.note || '',
            idempotencyKey: meta.idempotencyKey || ''
        });
        return true;
    } catch (err) {
        if (err.code === 'INSUFFICIENT_BALANCE') return false;
        throw err;
    }
}

// ประวัติตามหลัง Add/Deduct: แถวประวัติเขียนพร้อมยอดไปแล้ว ฟังก์ชันนี้เติม
// kind/ref/note ลงแถวเดิมเมื่อยอดตรงกัน ไม่เขียนซ้ำสองแถว
function RecordWalletTx({ userId, kind = 'topup', amount = 0, balanceAfter = 0, ref = '', note = '' }) {
    const cleanId = String(userId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return false;
    try {
        getWallet().recordTransaction({
            userId: cleanId,
            kind,
            amountSatang: Math.round(money(amount) * 100),
            balanceAfterSatang: Math.round(money(balanceAfter) * 100),
            ref,
            note
        });
        return true;
    } catch {
        return false;
    }
}

module.exports = { read, set, GetBalance, AddBalance, DeductBalance, RecordWalletTx };
