const test = require('node:test');
const assert = require('node:assert/strict');
const { createUniqueCustomId, studioButtonCustomId } = require('./studioCardButtons.js');

test('การ์ดมีปุ่มชนิดเดียวกันสามปุ่ม รหัสไม่ซ้ำและตัวรับอ่านค่าเดิมได้', () => {
    const unique = createUniqueCustomId();
    const roleId = '123456789012345678';
    const ids = [
        studioButtonCustomId({ action: 'ticket', topic: 'ติดต่อสอบถาม' }, unique),
        studioButtonCustomId({ action: 'ticket', topic: 'ติดต่อสอบถาม' }, unique),
        studioButtonCustomId({ action: 'ticket', topic: 'ติดต่อสอบถาม' }, unique),
        studioButtonCustomId({ action: 'verify', roleId }, unique),
        studioButtonCustomId({ action: 'verify', roleId }, unique),
        studioButtonCustomId({ action: 'selfrole', roleId }, unique),
        studioButtonCustomId({ action: 'selfrole', roleId }, unique)
    ];
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(ids[1].split(':')[1], 'ติดต่อสอบถาม');
    assert.equal(ids[4].split(':')[1], roleId);
    assert.equal(ids[6].split(':')[1], roleId);
    assert.ok(ids.every(id => id.length <= 100));
});

test('หัวข้อตั๋วมีเครื่องหมายคั่น ไม่ทำให้ตัวรับอ่านหัวข้อเพี้ยน', () => {
    const unique = createUniqueCustomId();
    assert.equal(
        studioButtonCustomId({ action: 'ticket', topic: 'สั่งซื้อ: ด่วน' }, unique),
        'meovv_ticket_open:สั่งซื้อ ด่วน'
    );
});

// อาการจริง: ปุ่มชนิดเดียวกันสามปุ่มบนการ์ดใบเดียว กดใบที่สองและสาม
// พัง เพราะเลขท้ายรูปเก่า :2 ถูกตัวรับอ่านเป็นรหัสยศหรือหัวข้อตั๋ว
test('ปุ่มซ้ำสามใบ ถอดเลขท้ายแล้วตัวรับอ่านค่าเดิมทุกใบ', () => {
    const { stripDuplicateButtonSuffix } = require('./studioCardButtons.js');
    const unique = createUniqueCustomId();
    const roleId = '123456789012345678';
    const verifyIds = [1, 2, 3].map(() =>
        studioButtonCustomId({ action: 'verify', roleId }, unique));
    assert.equal(new Set(verifyIds).size, 3);
    assert.deepEqual(verifyIds.map(stripDuplicateButtonSuffix),
        [`meovv_verify:${roleId}`, `meovv_verify:${roleId}`, `meovv_verify:${roleId}`]);
    const ticketIds = [1, 2, 3].map(() =>
        studioButtonCustomId({ action: 'ticket', topic: 'ติดต่อสอบถาม' }, unique));
    assert.deepEqual(ticketIds.map(id => stripDuplicateButtonSuffix(id).split(':')[1]),
        ['ติดต่อสอบถาม', 'ติดต่อสอบถาม', 'ติดต่อสอบถาม']);
    // ปุ่มยืนยันไม่ระบุยศซ้ำกัน เลขท้ายต้องไม่ถูกอ่านเป็นรหัสยศ
    const plainUnique = createUniqueCustomId();
    const plainIds = [1, 2, 3].map(() =>
        studioButtonCustomId({ action: 'verify' }, plainUnique));
    assert.deepEqual(plainIds.map(stripDuplicateButtonSuffix),
        ['meovv_verify', 'meovv_verify', 'meovv_verify']);
});

test('เลขท้ายรูปเก่าจากการ์ดรุ่นก่อน ตัวรับยังอ่านค่าเดิมได้', () => {
    const { stripDuplicateButtonSuffix } = require('./studioCardButtons.js');
    const roleId = '123456789012345678';
    assert.equal(stripDuplicateButtonSuffix('meovv_verify:2'), 'meovv_verify');
    assert.equal(stripDuplicateButtonSuffix(`meovv_verify:${roleId}:2`), `meovv_verify:${roleId}`);
    assert.equal(stripDuplicateButtonSuffix(`meovv_selfrole:${roleId}:3`), `meovv_selfrole:${roleId}`);
    assert.equal(stripDuplicateButtonSuffix('meovv_ticket_open:ติดต่อสอบถาม:2'),
        'meovv_ticket_open:ติดต่อสอบถาม');
    // รหัสปกติและค่าจริงไม่ถูกตัดทิ้ง
    assert.equal(stripDuplicateButtonSuffix(`meovv_verify:${roleId}`), `meovv_verify:${roleId}`);
    assert.equal(stripDuplicateButtonSuffix('meovv_faq:buy'), 'meovv_faq:buy');
    assert.equal(stripDuplicateButtonSuffix('meovv_panel_back:dup2'), 'meovv_panel_back');
    assert.equal(stripDuplicateButtonSuffix('cc_open:dup3'), 'cc_open');
});
