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

  assert.deepEqual(diff.existingCategories, ['ต้อนรับ']);
  assert.deepEqual(diff.newCategories, ['ห้องใหม่']);
  assert.deepEqual(diff.existingChannels, ['กฎและยืนยันตัวตน']);
  assert.deepEqual(diff.newChannels, ['เปิด-ticket-ใหม่', 'ประกาศร้าน']);
  assert.deepEqual(diff.existingRoles, ['Admin']);
  assert.deepEqual(diff.newRoles, ['VIP Buyer']);
});
