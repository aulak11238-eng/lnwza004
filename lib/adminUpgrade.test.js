import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAppDatabase } from './db.js';
import { createAdminUpgradeManager } from './adminUpgrade.js';
import {
  computeBlueprintDiff,
  csvCell,
  isTrustedCookieMutation,
  isValidDiscordId
} from './security.js';

test('csvCell neutralizes spreadsheet formulas and escapes quotes cleanly', () => {
  assert.equal(csvCell('=cmd|"/C calc"!A0'), `"'=cmd|""/C calc""!A0"`);
  assert.equal(csvCell('+1+1'), `"'+1+1"`);
  assert.equal(csvCell('@SUM(A1:A2)'), `"'@SUM(A1:A2)"`);
  assert.equal(csvCell('normal text'), `"normal text"`);
});

test('isTrustedCookieMutation checks exact origin or Bearer token', () => {
  const allow = (o) => o === 'https://meovvverse.ai.studio';
  assert.equal(isTrustedCookieMutation({ headers: { origin: 'https://meovvverse.ai.studio' } }, allow), true);
  assert.equal(isTrustedCookieMutation({ headers: { origin: 'https://evil.example.com' } }, allow), false);
  assert.equal(isTrustedCookieMutation({ headers: { authorization: 'Bearer 0123456789abcdef012345' } }, allow), true);
  assert.equal(isTrustedCookieMutation({ headers: {} }, allow), false);
});

test('computeBlueprintDiff separates new vs duplicate roles, categories, and channels', () => {
  const diff = computeBlueprintDiff(
    {
      roles: [
        { name: 'Admin', color: '#ff0000', perm: 'admin' },
        { name: 'VIP', color: '#00ff00', perm: 'vip' }
      ],
      cats: [
        {
          name: 'Store',
          chs: [
            { name: 'general', type: 'text', access: 'public' },
            { name: 'vip-lounge', type: 'text', access: 'member' }
          ]
        }
      ]
    },
    {
      roles: [{ id: '1', name: 'admin' }],
      categories: [{ id: '2', name: 'store' }],
      textChannels: [{ id: '3', name: 'general' }],
      voiceChannels: []
    }
  );
  assert.equal(diff.summary.skipRolesCount, 1);
  assert.equal(diff.summary.createRolesCount, 1);
  // ห้องใหม่ในหมวด Store ไปอยู่หมวดหลักชุมชนชุดเดียว ไม่สร้างหมวด Store ซ้ำ
  assert.deepEqual(diff.toCreateCats, ['💬 ชุมชน']);
  assert.equal(diff.summary.skipCatsCount, 0);
  assert.equal(diff.summary.createChannelsCount, 1);
  assert.equal(diff.summary.skipChannelsCount, 1);
  assert.equal(diff.toCreateChannels[0].name, 'vip-lounge');
});

test('adminUpgrade handles store bans, deploy history partial undo, smart user search, and action queue', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-upgrade-test-'));
  const { db } = createAppDatabase(tmpDir);
  const mgr = createAdminUpgradeManager(db);

  const mockStore = {
    readWebOrders: () => [
      {
        ref: 'MV-TEST01',
        title: 'VIP Pack',
        category: 'digital',
        price: 99,
        paidAmount: 99,
        status: 'pending_review',
        discordUserId: '111111111111111111',
        contact: '@alice_meovv',
        createdAt: '2026-12-20T00:00:00.000Z'
      }
    ],
    listStaffMembers: () => [],
    listWarrantyClaims: () => [{ id: 1, status: 'open', orderRef: 'MV-TEST01' }],
    listAdminStock: () => [
      { id: 'p1', title: 'Empty Key', unlimited: false, items: [] },
      { id: 'p2', title: 'Low Key', unlimited: false, items: ['k1'] },
      { id: 'p3', title: 'Infinite', unlimited: true, items: [] }
    ],
    getUserBalance: (id) => (id === '111111111111111111' ? 150 : 0),
    listWalletTransactions: () => [],
    listUserSavedCoupons: () => [],
    listUserRoleGrants: () => [],
    getUserLoyalty: () => ({ tier: 'bronze', totalSpent: 99 }),
    getStaffRecord: () => null
  };

  try {
    // Store bans
    assert.equal(isValidDiscordId('111111111111111111'), true);
    assert.equal(isValidDiscordId('abc'), false);
    mgr.upsertStoreBan('111111111111111111', 'สลิปปลอม', 'Owner');
    assert.equal(mgr.getStoreBan('111111111111111111')?.reason, 'สลิปปลอม');
    assert.equal(mgr.listStoreBans().length, 1);
    assert.equal(mgr.removeStoreBan('111111111111111111'), true);
    assert.equal(mgr.getStoreBan('111111111111111111'), null);

    // Deploy history partial undo
    const dep = mgr.recordDeployHistory({
      guildId: '222222222222222222',
      actorTag: 'Owner',
      items: [
        { id: '333333333333333333', kind: 'category', name: 'New Cat' },
        { id: '444444444444444444', kind: 'channel', name: 'new-ch', parentId: '333333333333333333' },
        { id: '555555555555555555', kind: 'role', name: 'VIP' }
      ]
    });
    assert.ok(dep?.id);
    const updated = mgr.markDeployItemsUndone(dep.id, ['444444444444444444'], 'archive');
    assert.equal(updated?.activeCount, 2);
    assert.equal(updated?.items.find(i => i.id === '444444444444444444')?.status, 'archived');

    // Smart user search by order ref and username (no raw ID needed!)
    const byOrder = mgr.searchUsers('MV-TEST01', mockStore);
    assert.equal(byOrder[0]?.id, '111111111111111111');
    const byName = mgr.searchUsers('alice', mockStore);
    assert.equal(byName[0]?.balance, 150);

    // Customer 360 profile
    const profile = mgr.getCustomerProfile('111111111111111111', mockStore);
    assert.equal(profile.orders.length, 1);
    assert.equal(profile.balance, 150);

    // Action queue
    const q = mgr.buildActionQueue(mockStore);
    assert.equal(q.pendingSlips, 1);
    assert.equal(q.openClaims, 1);
    assert.equal(q.outOfStock, 1);
    assert.equal(q.lowStock, 1);
    assert.equal(q.backupOverdue, true);

    mgr.setMetaValue('last_backup_at', new Date().toISOString());
    assert.equal(mgr.buildActionQueue(mockStore).backupOverdue, false);

    // Formula-safe CSV export
    const csv = mgr.buildOrdersCsv(mockStore);
    assert.match(csv, /MV-TEST01/);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('adminUpgrade discovers wallet-only users from balance.json and wallet_transactions', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-wallet-users-'));
  const { db } = createAppDatabase(tmpDir);
  const mgr = createAdminUpgradeManager(db);
  const balOnlyId = '777777777777777777';
  const txOnlyId = '888888888888888888';

  const mockStore = {
    readWebOrders: () => [],
    readXmJson: (name) => (name === 'balance' ? { [balOnlyId]: 250, 'invalid-key': 99 } : {}),
    listStaffMembers: () => [],
    getUserBalance: (id) => (id === balOnlyId ? 250 : id === txOnlyId ? 120 : 0)
  };

  try {
    db.prepare(`
      INSERT INTO wallet_transactions (discord_user_id, kind, amount, balance_after, ref, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(txOnlyId, 'admin_credit', 120, 120, 'ADMIN', 'เติมเครดิตจำลอง', '2026-12-20T05:00:00.000Z');

    const byBal = mgr.searchUsers(balOnlyId, mockStore);
    assert.equal(byBal.length, 1);
    assert.equal(byBal[0].id, balOnlyId);
    assert.equal(byBal[0].balance, 250);

    const byTx = mgr.searchUsers(txOnlyId, mockStore);
    assert.equal(byTx.length, 1);
    assert.equal(byTx[0].id, txOnlyId);
    assert.equal(byTx[0].balance, 120);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ตัวส่งออกเก่าแยกใบจำลองและรายการกระเป๋าจำลองออกจากยอดจริง', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-export-sim-'));
  const { db } = createAppDatabase(tmpDir);
  const mgr = createAdminUpgradeManager(db);
  const mockStore = {
    readWebOrders: () => [
      { ref: 'MV-REAL01', title: 'ยศจริง', category: 'digital', price: 149, paidAmount: 149, status: 'delivered', createdAt: '2026-12-22T00:00:00.000Z' },
      { ref: 'MV-SIM001', title: 'ยศจำลอง', category: 'digital', price: 199, paidAmount: 199, status: 'delivered', slipRef: 'TEST-SLIP-MV-SIM001', createdAt: '2026-12-22T00:00:00.000Z' }
    ]
  };
  try {
    const csv = mgr.buildOrdersCsv(mockStore);
    assert.match(csv, /kind/);
    assert.match(csv, /MV-SIM001[\s\S]*จำลอง/);
    const simLine = csv.split('\n').find(line => line.includes('MV-SIM001'));
    assert.ok(simLine.includes('"0"'), `ยอดจ่ายจริงของใบจำลองต้องเป็นศูนย์: ${simLine}`);
    assert.ok(simLine.includes('"199"'), `ยอดจำลองแยกคอลัมน์ไว้ดู: ${simLine}`);
    db.prepare(`INSERT INTO wallet_transactions (discord_user_id, kind, amount, balance_after, ref, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run('111111111111111111', 'admin_credit', 500, 500, 'ADMIN', 'เติมเครดิตจำลอง', '2026-12-22T00:00:00.000Z');
    db.prepare(`INSERT INTO wallet_transactions (discord_user_id, kind, amount, balance_after, ref, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run('111111111111111111', 'topup', 149, 649, 'MV-REAL01', 'เติมเงินจริง', '2026-12-22T00:01:00.000Z');
    const walletCsv = mgr.buildWalletCsv();
    assert.match(walletCsv, /kind/);
    const simWallet = walletCsv.split('\n').find(line => line.includes('เติมเครดิตจำลอง'));
    assert.ok(simWallet.includes('จำลอง'), simWallet);
    assert.ok(simWallet.includes('"0"'), `ยอดจริงของรายการจำลองต้องเป็นศูนย์: ${simWallet}`);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('computeBlueprintDiff รวมหมวด WELCOME SHOP STAFF เข้าหมวดหลักชุดเดียว', () => {
  const diff = computeBlueprintDiff(
    {
      roles: [],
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
          name: '✦ ━━ 『 ᴛɪᴄᴋᴇᴛ & ᴠᴏᴜᴄʜ 』 ━━ ✦',
          chs: [{ name: 'เปิดตั๋วสั่งซื้อ', type: 'text', access: 'member', tag: 'ticket' }]
        },
        {
          name: '✦ ━━ 『 sᴛᴀғғ ʜǫ 』 ━━ ✦',
          chs: [{ name: 'admin-logs', type: 'text', access: 'staff', tag: '' }]
        }
      ]
    },
    {
      roles: [],
      categories: [{ id: '1', name: '📌 เริ่มต้นใช้งาน' }],
      textChannels: [],
      voiceChannels: []
    }
  );
  // หมวดเริ่มต้นใช้งานมีอยู่แล้ว SHOP กับ TICKET รวมเป็นหมวดร้านค้าใบเดียว
  assert.deepEqual(diff.toCreateCats, ['🛍️ ร้านค้าและบริการ', '🔒 ทีมงาน']);
  assert.ok(diff.toSkipCats.some(name => name.includes('📌 เริ่มต้นใช้งาน')));
  assert.deepEqual(
    diff.toCreateChannels.map(ch => ch.category),
    ['📌 เริ่มต้นใช้งาน', '🛍️ ร้านค้าและบริการ', '🛍️ ร้านค้าและบริการ', '🔒 ทีมงาน']
  );
});
