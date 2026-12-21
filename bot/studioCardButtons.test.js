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
