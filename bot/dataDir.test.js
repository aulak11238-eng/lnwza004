// เทสต์ตัวกลางโฟลเดอร์ข้อมูล — รัน: node --test bot/dataDir.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { resolveDataDir, ROOT_DIR, FALLBACK_DIR } = require('./dataDir.js');

test('ไม่ได้ตั้งค่าใช้ bot/XM_DATA เดิม', () => {
    assert.equal(resolveDataDir(''), FALLBACK_DIR);
    assert.equal(resolveDataDir('   '), FALLBACK_DIR);
    // undefined อ่านจากตัวแปรสภาพแวดล้อมจริง เทสต์นี้ไม่แตะค่านั้น
    assert.equal(resolveDataDir(null), FALLBACK_DIR);
});

test('ค่าสัมพัทธ์ยึดรากโปรเจกต์ ไม่ยึดโฟลเดอร์ทำงานของบอท', () => {
    assert.equal(resolveDataDir('data'), path.join(ROOT_DIR, 'data'));
    assert.notEqual(resolveDataDir('data'), path.join(__dirname, 'data'));
});

test('ค่าติดเครื่องหมายคำพูดและช่องว่างถอดออกก่อนใช้', () => {
    assert.equal(resolveDataDir('  "data"  '), path.join(ROOT_DIR, 'data'));
    assert.equal(resolveDataDir("'data'"), path.join(ROOT_DIR, 'data'));
});

test('ค่าเต็มใช้ตามนั้น', () => {
    const abs = path.join(ROOT_DIR, 'ที่เก็บถาวร');
    assert.equal(resolveDataDir(abs), abs);
});

test('เครื่องหมายคำพูดซ้อนกันหรือปิดไม่ครบ ถอดแบบเดียวกับฝั่งเว็บ', () => {
    const { resolveDataFile } = require('./dataDir.js');
    assert.equal(resolveDataDir(`"'data'"`), path.join(ROOT_DIR, 'data'));
    assert.equal(resolveDataDir('`data'), path.join(ROOT_DIR, 'data'));
    assert.equal(resolveDataDir('"data'), path.join(ROOT_DIR, 'data'));
    // ไฟล์สถานะกิจกรรมสัมพัทธ์ยึดรากโปรเจกต์ ไม่ยึดโฟลเดอร์ bot/
    assert.equal(
        resolveDataFile('state/cat_activity.json', '/fallback.json'),
        path.join(ROOT_DIR, 'state', 'cat_activity.json')
    );
    assert.equal(resolveDataFile('', '/fallback.json'), '/fallback.json');
    assert.equal(resolveDataFile('"/abs/state.json"', '/fallback.json'), '/abs/state.json');
});
