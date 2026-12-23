import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBlueprintDiff } from './blueprintDiff';
import type { Blueprint } from '../types';

test('computeBlueprintDiff accurately identifies new vs existing categories, channels, and roles', () => {
  const bp: Blueprint = {
    themeColor: '#e12d84',
    cats: [
      {
        name: 'ต้อนรับ',
        chs: [
          { name: 'กฎและยืนยันตัวตน', type: 'text', access: 'public', tag: 'verify' },
          { name: 'เปิด-ticket-ใหม่', type: 'text', access: 'member', tag: 'ticket' }
        ]
      },
      {
        name: 'ห้องใหม่',
        chs: [{ name: 'ประกาศร้าน', type: 'text', access: 'member', tag: '' }]
      }
    ],
    roles: [
      { name: 'Admin', color: '#fbbf24', perm: 'admin' },
      { name: 'VIP Buyer', color: '#e12d84', perm: 'vip' }
    ]
  };

  const diff = computeBlueprintDiff(bp, {
    categories: [{ id: '1', name: 'ต้อนรับ' }],
    textChannels: [{ id: '2', name: 'กฎและยืนยันตัวตน' }],
    roles: [{ id: '3', name: 'admin' }]
  });

  // ห้องยืนยันตัวตนอยู่หมวดเริ่มต้นใช้งาน ห้องตั๋วไปหมวดร้านค้าและบริการ
  // หมวดต้อนรับเดิมไม่สร้างซ้ำ โชว์เฉพาะหมวดหลักที่ต้องสร้างจริง
  assert.deepEqual(diff.existingCategories, ['ต้อนรับ → 📌 เริ่มต้นใช้งาน']);
  assert.deepEqual(diff.newCategories, ['🛍️ ร้านค้าและบริการ', 'ห้องใหม่']);
  assert.deepEqual(diff.existingChannels, ['กฎและยืนยันตัวตน']);
  assert.deepEqual(diff.newChannels, ['เปิด-ticket-ใหม่', 'ประกาศร้าน']);
  assert.deepEqual(diff.existingRoles, ['Admin']);
  assert.deepEqual(diff.newRoles, ['VIP Buyer']);
});

test('หมวด WELCOME SHOP STAFF รวมเข้าหมวดหลักชุดเดียวในตัวดูก่อนสร้าง', () => {
  const bp: Blueprint = {
    themeColor: '#e12d84',
    cats: [
      {
        name: '✦ ━━ 『 ᴡᴇʟᴄᴏᴍᴇ & ʀᴜʟᴇs 』 ━━ ✦',
        chs: [{ name: 'ยืนยันตัวตน', type: 'text', access: 'public', tag: 'verify' }]
      },
      {
        name: '✦ ━━ 『 sʜᴏᴘ & sᴛᴏᴄᴋ 』 ━━ ✦',
        chs: [{ name: 'รายการสินค้าทั้งหมด', type: 'text', access: 'member', tag: '' }]
      },
      {
        name: '✦ ━━ 『 sᴛᴀғғ ʜǫ 』 ━━ ✦',
        chs: [{ name: 'admin-logs', type: 'text', access: 'staff', tag: '' }]
      }
    ],
    roles: []
  };
  const diff = computeBlueprintDiff(bp, {
    categories: [{ id: '1', name: '📌 เริ่มต้นใช้งาน' }],
    textChannels: [],
    roles: []
  });
  assert.deepEqual(diff.newCategories, ['🛍️ ร้านค้าและบริการ', '🔒 ทีมงาน']);
  assert.ok(diff.existingCategories.some(name => name.includes('📌 เริ่มต้นใช้งาน')));
});
