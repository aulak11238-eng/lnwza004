const fs = require('fs');
const path = require('path');
const DIR = path.join(__dirname, '../XM_DATA');
fs.mkdirSync(DIR, { recursive: true });

const file = name => path.join(DIR, `${name}.json`);
const read = name => (fs.existsSync(file(name)) ? JSON.parse(fs.readFileSync(file(name), 'utf8')) : {});
function set(name, key, value) {
    const data = read(name);
    if (value === undefined) delete data[key];
    else data[key] = value;
    fs.writeFileSync(file(name) + '.tmp', JSON.stringify(data, null, 2));
    fs.renameSync(file(name) + '.tmp', file(name));
}

const money = n => Math.round(Number(n) * 100) / 100;
const GetBalance = id => money(read('balance')[id] || 0);
function AddBalance(id, amount) {
    const value = money(amount);
    if (!(value > 0)) throw new Error('จำนวนเงินไม่ถูกต้อง');
    const next = money(GetBalance(id) + value);
    set('balance', id, next);
    return next;
}
function DeductBalance(id, amount) {
    const value = money(amount);
    const current = GetBalance(id);
    if (!(value > 0) || current < value) return false;
    set('balance', id, money(current - value));
    return true;
}

module.exports = { read, set, GetBalance, AddBalance, DeductBalance };
