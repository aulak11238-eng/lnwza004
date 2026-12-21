import test from 'node:test';
import assert from 'node:assert/strict';
import { canSeeAdminSection, canSeeOwnerArea } from './adminAccess.ts';
import {
  customerMatchesQuery,
  dedupeById,
  imagePathLabel,
  isRoleShopStepReady,
  isSuspiciouslyEmptyOwnerLoad,
  productCodeLabel,
  searchAdminNavItems,
  shortIdLabel,
  thaiInternalText,
  thaiStaffPerm,
  thaiStaffRole
} from './adminAccess.ts';

test('guests and plain customers never see the owner area', () => {
  assert.equal(canSeeOwnerArea(null, false), false);
  assert.equal(canSeeOwnerArea({ authenticated: false, isAdmin: true }, false), false);
  assert.equal(canSeeOwnerArea({ authenticated: true }, false), false);
  assert.equal(canSeeOwnerArea({ authenticated: true, permissions: [] }, false), false);
});

test('owner, admin, staff with permissions and unlocked sessions see it', () => {
  assert.equal(canSeeOwnerArea({ authenticated: true, isOwner: true }, false), true);
  assert.equal(canSeeOwnerArea({ authenticated: true, isAdmin: true }, false), true);
  assert.equal(canSeeOwnerArea({ authenticated: true, permissions: ['orders'] }, false), true);
  assert.equal(canSeeOwnerArea(null, true), true);
});

test('admin sections follow owner/permission gates', () => {
  assert.equal(canSeeAdminSection({ ownerOnly: true }, false, ['orders', 'stock']), false);
  assert.equal(canSeeAdminSection({ ownerOnly: true }, true, []), true);
  assert.equal(canSeeAdminSection({ perm: 'orders' }, false, ['orders']), true);
  assert.equal(canSeeAdminSection({ perm: 'orders' }, false, ['stock']), false);
  assert.equal(canSeeAdminSection({ perm: 'orders' }, true, []), true);
  assert.equal(canSeeAdminSection({}, false, []), true);
});

test('dedupeById keeps first channel/role per id', () => {
  assert.deepEqual(
    dedupeById([{ id: '1', name: 'a' }, { id: '2', name: 'b' }, { id: '1', name: 'a2' }, { id: '', name: 'x' }]),
    [{ id: '1', name: 'a' }, { id: '2', name: 'b' }]
  );
  assert.deepEqual(dedupeById(null), []);
});

test('admin menu search finds stock menu by สินค้า and สต็อก across tabs', () => {
  const items = [
    { id: 'admin-guild-server', label: 'เลือกเซิร์ฟเวอร์', keywords: 'เซิร์ฟเวอร์ สิทธิ์', tab: 'guild' },
    { id: 'admin-owner-stock', label: 'สินค้าและสต็อกคีย์', keywords: 'สินค้า สต็อก คีย์ stock', tab: 'owner' },
    { id: 'admin-owner-stock', label: 'สินค้าและสต็อกคีย์', keywords: 'สินค้า สต็อก คีย์ stock', tab: 'owner' },
    { id: 'admin-owner-orders', label: 'คำสั่งซื้อ', keywords: 'ออเดอร์ สลิป', tab: 'owner' }
  ];
  assert.deepEqual(searchAdminNavItems(items, 'สินค้า').map(i => i.id), ['admin-owner-stock']);
  assert.deepEqual(searchAdminNavItems(items, 'สต็อก').map(i => i.id), ['admin-owner-stock']);
  assert.equal(searchAdminNavItems(items, '').length, 3);
});

test('customer search only matches the searched person', () => {
  const buyer = { id: '111111111111111111', username: 'testbuyer', displayName: 'Test Buyer', lastOrderRef: 'MV-1' };
  const other = { id: '222222222222222222', username: 'someoneelse', displayName: 'Other', lastOrderRef: 'MV-2' };
  assert.equal(customerMatchesQuery(buyer, 'testbuyer'), true);
  assert.equal(customerMatchesQuery(buyer, '@testbuyer'), true);
  assert.equal(customerMatchesQuery(other, 'testbuyer'), false);
  assert.equal(customerMatchesQuery(buyer, ''), false);
});

test('role shop step is ready only after choosing a role and saving', () => {
  const draft = [{ roleId: '', title: 'VIP', price: 59, durationDays: 0 }];
  assert.equal(isRoleShopStepReady([], draft), false);
  const chosen = [{ roleId: 'r1', title: 'VIP', price: 59, durationDays: 0 }];
  assert.equal(isRoleShopStepReady([], chosen), false);
  assert.equal(isRoleShopStepReady(chosen, chosen), true);
  assert.equal(isRoleShopStepReady(chosen, [{ ...chosen[0], price: 79 }]), false);
  assert.equal(isRoleShopStepReady(chosen, []), false);
});

test('suspiciously empty first owner load triggers one retry', () => {
  const base = { authenticated: true, orders: 0, coupons: 0, stock: 0, hasAnalytics: false, botStatusKnown: true };
  assert.equal(isSuspiciouslyEmptyOwnerLoad(base), true);
  assert.equal(isSuspiciouslyEmptyOwnerLoad({ ...base, orders: 3 }), false);
  assert.equal(isSuspiciouslyEmptyOwnerLoad({ ...base, authenticated: false }), false);
  assert.equal(isSuspiciouslyEmptyOwnerLoad({ ...base, orders: 3, botStatusKnown: false }), true);
});

test('internal codes become natural Thai for display only', () => {
  assert.equal(thaiInternalText('Owner Full Access'), 'เจ้าของร้าน (สิทธิ์เต็ม)');
  assert.equal(thaiInternalText('RBAC / Audit Logs / Action Queue / Customer 360 / Retry DeCoS'),
    'สิทธิ์ตามบทบาท / บันทึกการทำงาน / คิวงานเร่งด่วน / ข้อมูลลูกค้า / ลองส่งมอบกรอบโปรไฟล์ซ้ำ');
  assert.equal(thaiInternalText('admin_unlock'), 'ปลดล็อกหลังบ้าน');
  assert.equal(thaiInternalText('user_login'), 'ลูกค้าเข้าสู่ระบบ');
  assert.equal(thaiInternalText('admin_login_failed'), 'เข้าสู่ระบบหลังบ้านไม่สำเร็จ');
  assert.equal(thaiInternalText('mystery_chest'), 'เปิดหีบสมบัติ');
  assert.equal(productCodeLabel('plan_pro_30d'), 'แพ็กโปร 30 วัน');
  assert.equal(productCodeLabel('some_product'), '');
  assert.equal(imagePathLabel('/banner/aurora.svg'), 'ภาพปกสำเร็จรูป (แสงเหนือ)');
  assert.equal(imagePathLabel('/uploads/x.png'), 'รูปที่อัปโหลดไว้');
  assert.equal(thaiStaffRole('manager'), 'ผู้จัดการ');
  assert.equal(thaiStaffRole('Owner Full Access'), 'เจ้าของร้าน (สิทธิ์เต็ม)');
  assert.equal(thaiStaffPerm('refunds'), 'คืนเงินเข้ากระเป๋าเงิน');
  assert.equal(shortIdLabel('123456789012345678'), '#5678');
});
