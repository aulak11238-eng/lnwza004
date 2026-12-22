import test from 'node:test';
import assert from 'node:assert/strict';
import type { CouponRecord } from '../types';
import {
  channelOptionLabel,
  guildOptionLabel,
  promoCouponStatus,
  roleOptionLabel
} from './BotAdminPage';

test('channel label uses backend label when provided', () => {
  const channels = [
    { id: '111111111111111111', name: 'ทั่วไป', label: '# ทั่วไป · หมวดคุยเล่น (ห้องหลัก)' },
    { id: '222222222222222222', name: 'ทั่วไป' }
  ];
  assert.equal(
    channelOptionLabel(channels[0], channels, []),
    '# ทั่วไป · หมวดคุยเล่น (ห้องหลัก)'
  );
});

test('channel label stays short when the name is unique', () => {
  const channels = [{ id: '111111111111111111', name: 'ประกาศ', parentId: '900' }];
  const categories = [{ id: '900', name: 'ข้อมูลร้าน' }];
  assert.equal(channelOptionLabel(channels[0], channels, categories), '# ประกาศ');
});

test('duplicate channel names are separated by their category', () => {
  const categories = [
    { id: '900', name: 'คุยเล่น' },
    { id: '901', name: 'ช่วยเหลือ' }
  ];
  const channels = [
    { id: '111111111111111111', name: 'ทั่วไป', parentId: '900' },
    { id: '222222222222222222', name: 'ทั่วไป', parentId: '901' }
  ];
  assert.equal(
    channelOptionLabel(channels[0], channels, categories),
    '# ทั่วไป · หมวด คุยเล่น'
  );
  assert.equal(
    channelOptionLabel(channels[1], channels, categories),
    '# ทั่วไป · หมวด ช่วยเหลือ'
  );
});

test('duplicate channels in the same category fall back to the id tail', () => {
  const categories = [{ id: '900', name: 'คุยเล่น' }];
  const channels = [
    { id: '111111111111111111', name: 'ทั่วไป', parentId: '900' },
    { id: '222222222222229999', name: 'ทั่วไป', parentId: '900' },
    { id: '333333333333338888', name: 'ทั่วไป' }
  ];
  assert.equal(
    channelOptionLabel(channels[0], channels, categories),
    '# ทั่วไป · หมวด คุยเล่น · รหัสท้าย 1111'
  );
  assert.equal(
    channelOptionLabel(channels[1], channels, categories),
    '# ทั่วไป · หมวด คุยเล่น · รหัสท้าย 9999'
  );
  assert.equal(channelOptionLabel(channels[2], channels, categories), '# ทั่วไป · รหัสท้าย 8888');
});

test('duplicate category names also get an id tail in the channel label', () => {
  const categories = [
    { id: '900000000000001111', name: 'คุยเล่น' },
    { id: '900000000000002222', name: 'คุยเล่น' }
  ];
  const channels = [
    { id: '111111111111111111', name: 'ทั่วไป', parentId: '900000000000001111' },
    { id: '222222222222222222', name: 'ทั่วไป', parentId: '900000000000002222' }
  ];
  assert.equal(
    channelOptionLabel(channels[0], channels, categories),
    '# ทั่วไป · หมวด คุยเล่น (หมวดรหัสท้าย 1111)'
  );
});

test('role label uses backend label and keeps the dangerous warning', () => {
  const roles = [
    { id: '111', name: 'ทีมงาน', label: '@ทีมงาน (ดูแลร้าน)', dangerous: true },
    { id: '222', name: 'ทีมงาน' }
  ];
  assert.equal(
    roleOptionLabel(roles[0], roles),
    '@ทีมงาน (ดูแลร้าน) ⛔ สิทธิ์ผู้ดูแล ห้ามแจก/ขาย'
  );
  assert.equal(
    roleOptionLabel(roles[0], roles, { dangerousNote: false }),
    '@ทีมงาน (ดูแลร้าน)'
  );
});

test('duplicate role names are separated by position, members and color', () => {
  const roles = [
    { id: '111111111111111111', name: 'VIP', position: 12, memberCount: 30, color: '#e12d84' },
    { id: '222222222222222222', name: 'VIP', position: 5, memberCount: 120, color: '#5865f2' }
  ];
  assert.equal(
    roleOptionLabel(roles[0], roles),
    '@VIP · ลำดับยศ 12 · สมาชิก 30 คน · สี #e12d84'
  );
  assert.equal(
    roleOptionLabel(roles[1], roles),
    '@VIP · ลำดับยศ 5 · สมาชิก 120 คน · สี #5865f2'
  );
});

test('duplicate roles with no distinguishing data fall back to the id tail', () => {
  const roles = [
    { id: '111111111111111111', name: 'สมาชิก' },
    { id: '222222222222227777', name: 'สมาชิก' }
  ];
  assert.equal(roleOptionLabel(roles[0], roles), '@สมาชิก · รหัสท้าย 1111');
  assert.equal(roleOptionLabel(roles[1], roles), '@สมาชิก · รหัสท้าย 7777');
});

test('unique role keeps the dangerous warning only when asked', () => {
  const roles = [{ id: '111', name: 'ผู้ดูแล', dangerous: true }];
  assert.equal(roleOptionLabel(roles[0], roles), '@ผู้ดูแล ⛔ สิทธิ์ผู้ดูแล ห้ามแจก/ขาย');
  assert.equal(roleOptionLabel(roles[0], roles, { dangerousNote: false }), '@ผู้ดูแล');
});

test('duplicate guild names are separated by the id tail', () => {
  const guilds = [
    { id: '111111111111111111', name: 'ร้านของฉัน', botPresent: true },
    { id: '222222222222226666', name: 'ร้านของฉัน', botPresent: false }
  ];
  assert.equal(
    guildOptionLabel(guilds[0], guilds),
    'ร้านของฉัน · รหัสท้าย 1111 · มีบอทในเซิร์ฟแล้ว'
  );
  assert.equal(
    guildOptionLabel(guilds[1], guilds),
    'ร้านของฉัน · รหัสท้าย 6666 · ยังไม่มีบอทในเซิร์ฟ'
  );
});

const baseCoupon = (overrides: Partial<CouponRecord>): CouponRecord => ({
  code: 'TEST10',
  discountType: 'percent',
  discountValue: 10,
  minSpend: 0,
  maxDiscount: 0,
  maxUses: 100,
  usedCount: 3,
  active: true,
  expiresAt: '',
  createdAt: '2026-12-21T00:00:00.000Z',
  ...overrides
});

test('promo coupon status covers off, live and unknown', () => {
  const now = Date.parse('2026-12-21T12:00:00.000Z');
  assert.equal(promoCouponStatus('', [baseCoupon({})], now).state, 'off');
  assert.equal(promoCouponStatus('TEST10', [], now).state, 'unknown');
  const live = promoCouponStatus('test10', [baseCoupon({})], now);
  assert.equal(live.state, 'live');
  assert.equal(live.remainingUses, 97);
});

test('promo coupon status flags expired, inactive, exhausted and missing', () => {
  const now = Date.parse('2026-12-21T12:00:00.000Z');
  assert.equal(
    promoCouponStatus('TEST10', [baseCoupon({ expiresAt: '2026-12-21T11:00:00.000Z' })], now)
      .state,
    'expired'
  );
  assert.equal(
    promoCouponStatus('TEST10', [baseCoupon({ active: false })], now).state,
    'inactive'
  );
  assert.equal(
    promoCouponStatus('TEST10', [baseCoupon({ maxUses: 3, usedCount: 3 })], now).state,
    'exhausted'
  );
  assert.equal(promoCouponStatus('NOPE', [baseCoupon({})], now).state, 'missing');
  // คูปองของเซิร์ฟลูกค้าไม่นับเป็นคูปองหน้าแรกของร้านหลัก
  assert.equal(
    promoCouponStatus('TEST10', [baseCoupon({ guildId: '123456789012345678' })], now).state,
    'missing'
  );
});
