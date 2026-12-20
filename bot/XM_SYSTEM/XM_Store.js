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
const GetBalance = id => money(read('balance')[String(id || '').trim()] || 0);
function AddBalance(id, amount) {
    const cleanId = String(id || '').trim();
    const value = money(amount);
    if (!(value > 0)) throw new Error('จำนวนเงินไม่ถูกต้อง');
    const next = money(GetBalance(cleanId) + value);
    set('balance', cleanId, next);
    return next;
}
function DeductBalance(id, amount) {
    const cleanId = String(id || '').trim();
    const value = money(amount);
    const current = GetBalance(cleanId);
    if (!(value > 0) || current < value) return false;
    set('balance', cleanId, money(current - value));
    return true;
}

function RecordWalletTx({ userId, kind = 'topup', amount = 0, balanceAfter = 0, ref = '', note = '' }) {
    const cleanId = String(userId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return false;
    const dbPath = path.join(DIR, 'meovv.db');
    if (!fs.existsSync(dbPath)) return false;
    try {
        const { DatabaseSync } = require('node:sqlite');
        const db = new DatabaseSync(dbPath);
        try {
            db.prepare(`
                INSERT INTO wallet_transactions (discord_user_id, kind, amount, balance_after, ref, note, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(
                cleanId,
                String(kind || 'topup').slice(0, 24),
                money(amount),
                money(balanceAfter),
                String(ref || '').slice(0, 80),
                String(note || '').slice(0, 200),
                new Date().toISOString()
            );
        } finally {
            db.close();
        }
        return true;
    } catch {
        return false;
    }
}

module.exports = { read, set, GetBalance, AddBalance, DeductBalance, RecordWalletTx };
