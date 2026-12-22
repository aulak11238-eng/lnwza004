import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOW_STOCK_THRESHOLD,
  actorAuditIdentity,
  buildSalesChart,
  canDeliverOrder,
  generateStockKey,
  generateStockKeys,
  isLowStock,
  isMaskedStockKey,
  maskReceiverPhone,
  maskStockKey,
  maskStockProduct,
  normalizeAiQuotaRow,
  receiverPhoneForViewer,
  resolveMaskedStockItems,
  sessionFingerprint,
  slipDecisionBlockReason,
  summarizeAiQuotas,
  testSlipDecisionBlockReason,
  validateQuotaReset,
  validateWalletAdjust,
  decryptBackupSnapshot,
  encryptBackupSnapshot,
  encryptedBackupFilename,
  isEncryptedBackup,
  unwrapBackupSnapshot,
  validateBackupPassword
} from './adminSafety.js';

test('stock keys are long crypto-random and never sequential', () => {
  const keys = generateStockKeys(200);
  assert.equal(new Set(keys).size, 200);
  for (const key of keys) {
    assert.match(key, /^MEOVV-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.doesNotMatch(key, /-00[123]$/);
  }
  assert.notEqual(generateStockKey(), generateStockKey());
  // ไม่ชนกับคีย์ที่มีอยู่เดิม
  const more = generateStockKeys(10, { existing: keys });
  assert.ok(more.every(k => !keys.includes(k)));
});

test('maskStockKey hides all but last 4 and masked product does not mutate original', () => {
  const product = { id: 'p1', items: ['MEOVV-ABCD-EFGH-JKMN-PQRS', 'SHORT'] };
  const masked = maskStockProduct(product);
  assert.equal(masked.items[0], '••••••••PQRS');
  assert.equal(masked.itemsMasked, true);
  assert.equal(masked.itemCount, 2);
  assert.equal(product.items[0], 'MEOVV-ABCD-EFGH-JKMN-PQRS');
  assert.ok(isMaskedStockKey(masked.items[0]));
  assert.equal(maskStockKey('abc'), '••••');
});

test('resolveMaskedStockItems restores real keys and rejects unknown masks', () => {
  const existing = ['MEOVV-AAAA-BBBB-CCCC-DDDD', 'MEOVV-EEEE-FFFF-GGGG-HHHH'];
  const incoming = [maskStockKey(existing[1]), 'NEW-KEY-1234'];
  const resolved = resolveMaskedStockItems(incoming, existing);
  assert.equal(resolved.ok, true);
  assert.deepEqual(resolved.items, [existing[1], 'NEW-KEY-1234']);

  const bad = resolveMaskedStockItems(['••••••••ZZZZ'], existing);
  assert.equal(bad.ok, false);
  assert.match(bad.error, /ปิดบัง/);
});

test('receiver phone masked for non-owner, full for owner', () => {
  assert.equal(maskReceiverPhone('0961234567'), '096•••4567');
  assert.equal(receiverPhoneForViewer('0961234567', { isOwner: false }), '096•••4567');
  assert.equal(receiverPhoneForViewer('0961234567', { isOwner: true }), '0961234567');
  assert.equal(maskReceiverPhone(''), '');
});

test('canDeliverOrder blocks unpaid and unverified slip, allows free/paid/slip-approved', () => {
  const unpaid = canDeliverOrder({ status: 'pending_payment', price: 100, paidAmount: 0 });
  assert.equal(unpaid.ok, false);
  assert.equal(unpaid.code, 'unpaid');
  assert.match(unpaid.reason, /ยังจ่ายไม่ครบ/);
  assert.equal(unpaid.remaining, 100);

  const partial = canDeliverOrder({ status: 'paid', price: 100, paidAmount: 50 });
  assert.equal(partial.ok, false);
  assert.equal(partial.remaining, 50);

  assert.equal(canDeliverOrder({ status: 'pending_payment', price: 0, paidAmount: 0 }).ok, true);
  assert.equal(canDeliverOrder({ status: 'paid', price: 100, paidAmount: 100 }).ok, true);

  const slipShort = canDeliverOrder({
    status: 'pending_review', price: 100, paidAmount: 0, slipRef: 'SLIP1', slipAmount: 40
  });
  assert.equal(slipShort.ok, false);
  assert.equal(slipShort.code, 'slip_not_verified');
  assert.match(slipShort.reason, /สลิปยังไม่ผ่าน/);

  const slipOk = canDeliverOrder({
    status: 'pending_review', price: 100, paidAmount: 0, slipRef: 'SLIP1', slipAmount: 100
  });
  assert.equal(slipOk.ok, true);
  assert.equal(slipOk.slipCredit, 100);

  assert.equal(canDeliverOrder({ status: 'cancelled', price: 0, paidAmount: 0 }).ok, false);
});

test('กดอนุมัติ/ปฏิเสธสลิปซ้ำ บอกตรงว่าตัดสินไปแล้ว ทั้งจำลองและจริง', () => {
  // สลิปจริง: รอตรวจตัดสินได้ นอกนั้นบอกผลเดิมตรง ๆ
  assert.equal(slipDecisionBlockReason({ status: 'pending_review', slipRef: 'S1' }, { approve: true }), '');
  assert.equal(slipDecisionBlockReason({ status: 'pending_review', slipRef: 'S1' }, { approve: false }), '');
  assert.match(slipDecisionBlockReason({ status: 'delivered', slipRef: 'S1' }, { approve: true }), /อนุมัติสลิปไปแล้ว.*กดซ้ำไม่ได้/);
  assert.match(slipDecisionBlockReason({ status: 'delivered', slipRef: 'S1' }, { approve: false }), /อนุมัติสลิปไปแล้ว.*ปฏิเสธซ้ำไม่ได้/);
  assert.match(slipDecisionBlockReason({ status: 'paid', slipRef: 'S1' }, { approve: true }), /อนุมัติสลิปไปแล้ว.*รอส่งของ/);
  assert.match(slipDecisionBlockReason({ status: 'cancelled', slipRef: 'S1' }, { approve: true }), /ปฏิเสธสลิปไปแล้ว.*อนุมัติซ้ำไม่ได้/);
  assert.match(slipDecisionBlockReason({ status: 'cancelled', slipRef: 'S1' }, { approve: false }), /ปฏิเสธสลิปไปแล้ว.*กดซ้ำไม่ได้/);
  assert.match(slipDecisionBlockReason({ status: 'cancelled' }, { approve: true }), /ถูกยกเลิกไปแล้ว/);
  assert.match(slipDecisionBlockReason({ status: 'pending_payment' }, { approve: true }), /ยังไม่มีสลิปให้อนุมัติ/);
  assert.match(slipDecisionBlockReason({ status: 'pending_payment' }, { approve: false }), /ยังไม่มีสลิปให้ปฏิเสธ/);
  // จ่ายกระเป๋า/ส่งแล้วโดยไม่มีสลิป ไม่กล่าวหาว่าอนุมัติสลิป
  assert.match(slipDecisionBlockReason({ status: 'delivered' }, { approve: false }), /ส่งของไปแล้ว.*ปฏิเสธสลิปไม่ได้/);
  assert.doesNotMatch(slipDecisionBlockReason({ status: 'delivered' }, { approve: true }), /อนุมัติสลิปไปแล้ว/);

  // สลิปจำลองบนเว็บ
  const sim = { simulated: true };
  assert.equal(slipDecisionBlockReason(
    { status: 'pending_review', slipRef: 'TEST-SLIP-MV-1' }, { approve: true, ...sim }), '');
  assert.match(slipDecisionBlockReason(
    { status: 'delivered', slipRef: 'TEST-SLIP-MV-1', paymentMethod: 'test_slip_simulated_approved' },
    { approve: true, ...sim }), /อนุมัติสลิปจำลองไปแล้ว.*กดซ้ำไม่ได้/);
  assert.match(slipDecisionBlockReason(
    { status: 'delivered', slipRef: 'TEST-SLIP-MV-1', paymentMethod: 'test_slip_simulated_approved' },
    { approve: false, ...sim }), /อนุมัติสลิปจำลองไปแล้ว.*ปฏิเสธซ้ำไม่ได้/);
  assert.match(slipDecisionBlockReason(
    { status: 'pending_payment', paymentMethod: 'test_slip_simulated_rejected' },
    { approve: false, ...sim }), /ปฏิเสธสลิปจำลองไปแล้ว.*กดซ้ำไม่ได้/);
  assert.match(slipDecisionBlockReason(
    { status: 'pending_payment', paymentMethod: 'test_slip_simulated_rejected' },
    { approve: true, ...sim }), /ปฏิเสธสลิปจำลองไปแล้ว.*รอส่งสลิปจำลองใหม่/);
  assert.match(slipDecisionBlockReason(
    { status: 'pending_payment' }, { approve: true, ...sim }), /ยังไม่ได้ส่งสลิปจำลอง.*อนุมัติไม่ได้/);
  assert.match(slipDecisionBlockReason(
    { status: 'pending_review', slipRef: 'REAL1' }, { approve: true, ...sim }), /สลิปจริง.*ตัดสินแบบจำลองไม่ได้/);
  assert.match(slipDecisionBlockReason(
    { status: 'cancelled', slipRef: 'TEST-SLIP-MV-1' }, { approve: true, ...sim }), /ยกเลิกแล้ว ออเดอร์จำลองนี้/);

  // สลิปจำลองในแชท (ตารางจำลองแยก)
  assert.equal(testSlipDecisionBlockReason('slip_submitted', true), '');
  assert.match(testSlipDecisionBlockReason('approved_test', true), /อนุมัติสลิปจำลองไปแล้ว.*กดซ้ำไม่ได้/);
  assert.match(testSlipDecisionBlockReason('approved_test', false), /อนุมัติสลิปจำลองไปแล้ว.*ปฏิเสธซ้ำไม่ได้/);
  assert.match(testSlipDecisionBlockReason('delivered_test', true), /อนุมัติและส่งจำลองไปแล้ว/);
  assert.match(testSlipDecisionBlockReason('rejected_test', false), /ปฏิเสธสลิปจำลองไปแล้ว.*กดซ้ำไม่ได้/);
  assert.match(testSlipDecisionBlockReason('rejected_test', true), /ปฏิเสธสลิปจำลองไปแล้ว.*อนุมัติซ้ำไม่ได้/);
  assert.match(testSlipDecisionBlockReason('awaiting_slip', true), /ยังไม่ได้ส่งสลิปจำลอง.*อนุมัติไม่ได้/);
  assert.match(testSlipDecisionBlockReason('cancelled_test', false), /ยกเลิกแล้ว ออเดอร์จำลองนี้/);
  assert.match(testSlipDecisionBlockReason('expired_test', true), /หมดอายุแล้ว/);
});

test('validateWalletAdjust requires non-zero amount, reason, matching username, amount confirm and request ref', () => {
  const base = {
    userId: '123456789012345678',
    amount: 100,
    reason: 'ชดเชยออเดอร์มีปัญหา',
    username: 'somchai',
    confirmUsername: 'somchai',
    confirmAmount: 100,
    requestRef: 'ADJ-test-0001'
  };
  assert.equal(validateWalletAdjust(base).ok, true);
  assert.equal(validateWalletAdjust({ ...base, amount: 0, confirmAmount: 0 }).ok, false);
  assert.equal(validateWalletAdjust({ ...base, reason: '' }).ok, false);
  assert.equal(validateWalletAdjust({ ...base, confirmUsername: 'other' }).ok, false);
  assert.equal(validateWalletAdjust({ ...base, confirmAmount: 50 }).ok, false);
  assert.equal(validateWalletAdjust({ ...base, username: '' }).ok, false);
  assert.equal(validateWalletAdjust({ ...base, userId: '123' }).ok, false);
  // ไม่มีเลขอ้างอิงหรือเลขสั้นเดาง่าย กดซ้ำกันไม่ได้ ต้องปฏิเสธ
  assert.equal(validateWalletAdjust({ ...base, requestRef: '' }).ok, false);
  assert.equal(validateWalletAdjust({ ...base, requestRef: 'short' }).ok, false);
  assert.equal(validateWalletAdjust(base).requestRef, 'ADJ-test-0001');
  assert.equal(validateWalletAdjust({ ...base, requestRef: undefined, idempotencyKey: 'ADJ-test-0002' }).requestRef, 'ADJ-test-0002');
  // confirmText ที่มีทั้งชื่อและยอดใช้ได้
  const viaText = validateWalletAdjust({
    userId: base.userId, delta: -50, reason: 'หักคืนยอดผิด',
    username: 'somchai', confirmText: 'somchai -50', requestRef: 'ADJ-test-0003'
  });
  assert.equal(viaText.ok, true);
  assert.equal(viaText.amount, -50);
});

test('AI quota rows normalize used/remaining/limit and reset needs guild id confirm', () => {
  const row = normalizeAiQuotaRow(
    { guildId: '111111111111111111', usedTokens: 300, monthlyTokenLimit: 1000 },
    'เซิร์ฟใช้งาน'
  );
  assert.equal(row.used, 300);
  assert.equal(row.remaining, 700);
  assert.equal(row.limit, 1000);
  assert.equal(row.guildName, 'เซิร์ฟใช้งาน');

  const summary = summarizeAiQuotas([row, { guildId: '222222222222222222', used: 100, limit: 500 }]);
  assert.equal(summary.used, 400);
  assert.equal(summary.limit, 1500);
  assert.equal(summary.remaining, 1100);
  assert.equal(summary.guildCount, 2);

  assert.equal(validateQuotaReset({ guildId: '111111111111111111', confirm: '111111111111111111' }).ok, true);
  assert.equal(validateQuotaReset({ guildId: '111111111111111111', confirm: 'yes' }).ok, false);
  assert.equal(validateQuotaReset({ guildId: '111111111111111111' }).ok, false);
});

test('sales chart includes today (Bangkok) as last bar even with zero sales', () => {
  // 2026-12-21 01:30 เวลาไทย = 2026-12-20T18:30Z
  const nowMs = Date.parse('2026-12-20T18:30:00.000Z');
  const chart = buildSalesChart([
    { status: 'delivered', paidAmount: 100, createdAt: '2026-12-20T18:00:00.000Z' }, // วันนี้ไทย
    { status: 'paid', paidAmount: 50, createdAt: '2026-12-19T18:00:00.000Z' }, // เมื่อวานไทย
    { status: 'pending_payment', paidAmount: 999, createdAt: '2026-12-20T18:00:00.000Z' }
  ], { nowMs });
  assert.equal(chart.series.length, 7);
  assert.equal(chart.today.date, '2026-12-21');
  assert.equal(chart.today.revenue, 100);
  assert.equal(chart.series[6].revenue, 100);
  assert.equal(chart.series[5].revenue, 50);

  const empty = buildSalesChart([], { nowMs });
  assert.equal(empty.today.date, '2026-12-21');
  assert.equal(empty.today.revenue, 0);
});

test('low stock threshold is a single shared value and counts items array', () => {
  assert.equal(LOW_STOCK_THRESHOLD, 2);
  assert.equal(isLowStock({ items: ['a', 'b'] }), true);
  assert.equal(isLowStock({ items: ['a', 'b', 'c'] }), false);
  assert.equal(isLowStock({ stock: 0 }), true);
  assert.equal(isLowStock({ stock: 0, unlimited: true }), false);
});

test('session fingerprint never exposes the token and audit identity uses real username', () => {
  const fp = sessionFingerprint('super-secret-token-value');
  assert.equal(fp.length, 16);
  assert.doesNotMatch(fp, /secret/);

  const identity = actorAuditIdentity(
    { actorId: '111111111111111111', actorTag: 'ชื่อแสดง', actorUsername: 'realuser', role: 'staff' },
    { id: '111111111111111111', username: 'realuser' }
  );
  assert.equal(identity.actorTag, 'realuser');
  assert.equal(identity.actorId, '111111111111111111');
  assert.equal(identity.actorRole, 'staff');
});

test('ไฟล์สำรองเข้ารหัส: เปิดคืนได้ครบ ไฟล์ที่ดาวน์โหลดไม่มีคีย์/ข้อมูลเปล่าให้เห็น', () => {
  const snapshot = {
    exportedAt: '2026-12-21T00:00:00.000Z',
    stockProducts: [{ id: 'p1', items: ['MEOVV-AAAA-BBBB-CCCC-DDDD'] }],
    coupons: [{ code: 'WELCOME10' }],
    orders: [{ ref: 'MV-1', receiptSecret: 'receipt-secret-xyz' }],
    guildSettings: [{ guildId: '111111111111111111' }]
  };
  const password = 'รหัสผ่านสำรองของแอดมิน-2026';
  const envelope = encryptBackupSnapshot(snapshot, password, { nowMs: Date.parse('2026-12-21T03:00:00.000Z') });
  assert.equal(isEncryptedBackup(envelope), true);
  const downloaded = JSON.stringify(envelope);
  assert.doesNotMatch(downloaded, /MEOVV-AAAA/);
  assert.doesNotMatch(downloaded, /receipt-secret-xyz/);
  assert.doesNotMatch(downloaded, /WELCOME10/);
  assert.deepEqual(decryptBackupSnapshot(envelope, password), snapshot);
  assert.deepEqual(unwrapBackupSnapshot(envelope, password), {
    snapshot, encrypted: true, legacy: false
  });
  // เข้ารหัสไฟล์เดิมซ้ำได้เกลือ/ตัวเข้ารหัสไม่ซ้ำกัน
  const again = encryptBackupSnapshot(snapshot, password);
  assert.notEqual(again.kdf.salt, envelope.kdf.salt);
  assert.notEqual(again.ciphertext, envelope.ciphertext);
  assert.match(encryptedBackupFilename(Date.parse('2026-12-21T03:00:00.000Z')),
    /^meovv-backup-2026-12-21\.encrypted\.json$/);
});

test('ไฟล์สำรองเข้ารหัส: รหัสผิด ไฟล์ถูกแก้ พารามิเตอร์ปลอม และรหัสสั้น เปิดไม่ได้', () => {
  const snapshot = { stockProducts: [], coupons: [], guildSettings: [] };
  const envelope = encryptBackupSnapshot(snapshot, 'correct-password-123');
  assert.throws(() => decryptBackupSnapshot(envelope, 'wrong-password-123'),
    err => err.code === 'backup_decrypt_failed');
  assert.throws(() => decryptBackupSnapshot(envelope, ''),
    err => err.code === 'backup_password_required');
  const tampered = { ...envelope, ciphertext: Buffer.from('tampered-bytes-here').toString('base64') };
  assert.throws(() => decryptBackupSnapshot(tampered, 'correct-password-123'),
    err => err.code === 'backup_decrypt_failed');
  // ไฟล์ปลอมสั่ง scrypt หนักผิดปกติ ต้องปฏิเสธก่อนคำนวณ ไม่ใช่ค้างตามมัน
  const heavy = { ...envelope, kdf: { ...envelope.kdf, N: 2 ** 30 } };
  assert.throws(() => decryptBackupSnapshot(heavy, 'correct-password-123'),
    err => err.code === 'backup_decrypt_failed');
  assert.throws(() => encryptBackupSnapshot(snapshot, 'short'),
    err => err.code === 'backup_password_weak');
  assert.equal(validateBackupPassword('long-enough-password', 'long-enough-password').ok, true);
  assert.equal(validateBackupPassword('long-enough-password', 'not-the-same-password').ok, false);
});

test('ไฟล์สำรองเก่า JSON เปล่ายังกู้คืนได้ ไฟล์มั่วถูกปฏิเสธ', () => {
  const legacy = { exportedAt: '2026-01-01T00:00:00.000Z', stockProducts: [], coupons: [], guildSettings: [] };
  assert.deepEqual(unwrapBackupSnapshot(legacy), { snapshot: legacy, encrypted: false, legacy: true });
  assert.equal(isEncryptedBackup(legacy), false);
  assert.throws(() => unwrapBackupSnapshot({ hello: 'world' }),
    err => err.code === 'backup_format_invalid');
  assert.throws(() => unwrapBackupSnapshot(null), err => err.code === 'backup_format_invalid');
});
