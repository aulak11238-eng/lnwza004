import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDiscordIdList,
  resolveAdminRoleLists,
  roleForDiscordId,
  authorizeAdminAction,
  createStepUpChallenge,
  verifyStepUpChallenge,
  createStepUpManager,
  redactForAudit,
  diffForAudit,
  buildAuditEntry,
  verifyAuditEntryHash,
  createUnlockGuard,
  buildAdminOverview,
  softDeleteRecord,
  restoreSoftDeleted,
  isSoftDeleted,
  activeRecords,
  purgeCandidates,
  resolveNamespace,
  namespaceKey,
  parseNamespacedKey,
  filterByNamespace,
  createNamespaceScope,
  safeCsvCell,
  toSafeCsv,
  isShortOrderCode,
  timingSafeSecretEqual,
  decideOrderLookup,
  createOrderLookupGuard,
  createAdminGuard
} from './adminGuard.js';

const OWNER = '111111111111111111';
const STAFF = '222222222222222222';
const SUPPORT = '333333333333333333';
const OUTSIDER = '444444444444444444';
const NOW = Date.parse('2026-12-21T05:00:00.000Z'); // 12:00 เวลาไทย

// ---------- roles ----------
test('parseDiscordIdList accepts string/array/Set and drops invalid ids', () => {
  assert.deepEqual(parseDiscordIdList(`${OWNER}, ${STAFF} garbage 123`), [OWNER, STAFF]);
  assert.deepEqual(parseDiscordIdList([OWNER, OWNER, 'x']), [OWNER]);
  assert.deepEqual(parseDiscordIdList(new Set([SUPPORT])), [SUPPORT]);
  assert.deepEqual(parseDiscordIdList(''), []);
  assert.deepEqual(parseDiscordIdList(null), []);
});

test('role lists merge config + env, legacy ADMIN_DISCORD_IDS is owner', () => {
  const lists = resolveAdminRoleLists({
    staffIds: [STAFF],
    env: { ADMIN_DISCORD_IDS: OWNER, SUPPORT_DISCORD_IDS: SUPPORT }
  });
  assert.deepEqual(lists, { owner: [OWNER], staff: [STAFF], support: [SUPPORT] });
  assert.equal(roleForDiscordId(OWNER, lists), 'owner');
  assert.equal(roleForDiscordId(STAFF, lists), 'staff');
  assert.equal(roleForDiscordId(SUPPORT, lists), 'support');
  assert.equal(roleForDiscordId(OUTSIDER, lists), null);
  assert.equal(roleForDiscordId('not-an-id', lists), null);
});

test('highest role wins when an id is in several lists', () => {
  const config = { ownerIds: [OWNER], staffIds: [OWNER, STAFF], supportIds: [STAFF, SUPPORT] };
  assert.equal(roleForDiscordId(OWNER, config), 'owner');
  assert.equal(roleForDiscordId(STAFF, config), 'staff');
});

test('authorize: support views, staff refunds with step-up, payout change is owner-only', () => {
  const config = { ownerIds: [OWNER], staffIds: [STAFF], supportIds: [SUPPORT] };
  assert.equal(authorizeAdminAction({ discordId: SUPPORT, action: 'overview', config }).ok, true);
  assert.equal(authorizeAdminAction({ discordId: SUPPORT, action: 'refund', config, stepUpVerified: true }).code, 'insufficient_role');
  assert.equal(authorizeAdminAction({ discordId: STAFF, action: 'refund', config }).code, 'step_up_required');
  assert.equal(authorizeAdminAction({ discordId: STAFF, action: 'refund', config, stepUpVerified: true }).ok, true);
  assert.equal(authorizeAdminAction({ discordId: STAFF, action: 'change_payout_account', config, stepUpVerified: true }).code, 'insufficient_role');
  assert.equal(authorizeAdminAction({ discordId: OWNER, action: 'change_payout_account', config }).code, 'step_up_required');
  assert.equal(authorizeAdminAction({ discordId: OWNER, action: 'delete', config, stepUpVerified: true }).ok, true);
  assert.equal(authorizeAdminAction({ discordId: OUTSIDER, action: 'overview', config }).code, 'not_admin');
  // fail-closed: unknown action denied even for owner
  assert.equal(authorizeAdminAction({ discordId: OWNER, action: 'nuke_everything', config }).code, 'unknown_action');
});

// ---------- step-up ----------
test('step-up challenge binds actor/action/target and expires quickly', () => {
  const { ok, challenge } = createStepUpChallenge({
    actorId: STAFF, action: 'refund', targetId: 'MV-ABC123', nowMs: NOW
  });
  assert.equal(ok, true);
  assert.equal(challenge.phrase, 'ยืนยันคืนเงิน MV-ABC123');
  assert.equal(Date.parse(challenge.expiresAt) - NOW, 120000);

  const good = { actorId: STAFF, action: 'refund', targetId: 'MV-ABC123', typedText: 'ยืนยันคืนเงิน MV-ABC123', nowMs: NOW + 1000 };
  assert.equal(verifyStepUpChallenge(challenge, good).ok, true);
  assert.equal(verifyStepUpChallenge(challenge, { ...good, typedText: 'ยืนยัน' }).code, 'phrase_mismatch');
  assert.equal(verifyStepUpChallenge(challenge, { ...good, actorId: OWNER }).code, 'actor_mismatch');
  assert.equal(verifyStepUpChallenge(challenge, { ...good, targetId: 'MV-OTHER1' }).code, 'target_mismatch');
  assert.equal(verifyStepUpChallenge(challenge, { ...good, action: 'delete' }).code, 'action_mismatch');
  assert.equal(verifyStepUpChallenge(challenge, { ...good, nowMs: NOW + 121000 }).code, 'expired');
});

test('step-up only for refund/delete/payout and ttl is clamped short', () => {
  assert.equal(createStepUpChallenge({ actorId: OWNER, action: 'overview', nowMs: NOW }).ok, false);
  const { challenge } = createStepUpChallenge({
    actorId: OWNER, action: 'change_payout_account', nowMs: NOW, ttlMs: 60 * 60 * 1000
  });
  assert.equal(challenge.phrase, 'ยืนยันเปลี่ยนเบอร์รับเงิน');
  assert.equal(challenge.ttlMs, 600000); // clamp สูงสุด 10 นาที
});

test('step-up manager is one-time use and cancels after repeated wrong phrases', () => {
  const manager = createStepUpManager({ maxAttempts: 2 });
  const { challenge } = manager.issue({ actorId: STAFF, action: 'delete', targetId: 'item-1', nowMs: NOW });
  const wrong = { actorId: STAFF, action: 'delete', targetId: 'item-1', typedText: 'ลบเลย', nowMs: NOW };
  assert.equal(manager.verify(challenge.id, wrong).code, 'phrase_mismatch');
  assert.equal(manager.verify(challenge.id, wrong).code, 'attempts_exhausted');
  assert.equal(manager.verify(challenge.id, { ...wrong, typedText: challenge.phrase }).code, 'invalid_challenge');

  const second = manager.issue({ actorId: STAFF, action: 'delete', targetId: 'item-2', nowMs: NOW }).challenge;
  const right = { actorId: STAFF, action: 'delete', targetId: 'item-2', typedText: second.phrase, nowMs: NOW };
  assert.equal(manager.verify(second.id, right).ok, true);
  assert.equal(manager.verify(second.id, right).code, 'invalid_challenge'); // replay ไม่ได้
});

// ---------- audit ----------
test('audit entry redacts secrets, masks payout account, diffs changes, hash verifies', () => {
  const entry = buildAuditEntry({
    actorId: OWNER, actorTag: 'boss', role: 'owner',
    action: 'change_payout_account', targetType: 'shop', targetId: 'main',
    before: { payoutAccount: '0812345678', adminPasscode: 'dummy-passcode', note: 'เดิม' },
    after: { payoutAccount: '0899991234', adminPasscode: 'dummy-passcode-2', note: 'เดิม' },
    reason: 'เปลี่ยนเบอร์รับเงิน', ip: '203.0.113.7', nowMs: NOW, id: 'audit-1'
  });
  const serialized = JSON.stringify(entry);
  assert.doesNotMatch(serialized, /dummy-passcode/);
  assert.doesNotMatch(serialized, /0812345678|0899991234/);
  assert.equal(entry.changes.payoutAccount.from, '***5678');
  assert.equal(entry.changes.payoutAccount.to, '***1234');
  assert.equal(entry.changes.adminPasscode.to, '[redacted]');
  assert.equal(entry.changes.note, undefined); // ไม่เปลี่ยน ไม่ลง diff
  assert.equal(entry.namespace, 'live');
  assert.equal(verifyAuditEntryHash(entry), true);
  assert.equal(verifyAuditEntryHash({ ...entry, reason: 'แก้ย้อนหลัง' }), false);
});

test('redactForAudit and diffForAudit handle nested secrets', () => {
  const redacted = redactForAudit({ nested: { token: 'dummy-token', keep: 1 }, list: [{ secret: 'x' }] });
  assert.equal(redacted.nested.token, '[redacted]');
  assert.equal(redacted.nested.keep, 1);
  assert.equal(redacted.list[0].secret, '[redacted]');
  assert.deepEqual(diffForAudit({ a: 1 }, { a: 1 }), {});
});

// ---------- unlock rate limit + alert ----------
test('unlock guard alerts at threshold, locks at max, success resets', () => {
  const alerts = [];
  const guard = createUnlockGuard({
    maxFailures: 5, alertThreshold: 3, windowMs: 600000, lockoutMs: 900000,
    onAlert: a => alerts.push(a)
  });
  assert.equal(guard.check(STAFF, { nowMs: NOW }).allowed, true);
  guard.recordFailure(STAFF, { nowMs: NOW });
  guard.recordFailure(STAFF, { nowMs: NOW + 1000 });
  const third = guard.recordFailure(STAFF, { nowMs: NOW + 2000 });
  assert.equal(third.shouldAlert, true);
  assert.equal(third.alert.type, 'admin_unlock_failures');
  assert.equal(third.locked, false);
  guard.recordFailure(STAFF, { nowMs: NOW + 3000 });
  const fifth = guard.recordFailure(STAFF, { nowMs: NOW + 4000 });
  assert.equal(fifth.locked, true);
  assert.equal(fifth.alert.type, 'admin_unlock_locked');
  assert.equal(fifth.retryAfterMs, 900000);
  assert.equal(alerts.length, 2);
  // ระหว่างล็อก ผิดเพิ่มไม่ยืดเวลาและไม่ยิง alert ซ้ำ
  const during = guard.recordFailure(STAFF, { nowMs: NOW + 5000 });
  assert.equal(during.shouldAlert, false);
  assert.equal(guard.check(STAFF, { nowMs: NOW + 5000 }).allowed, false);
  // พ้น lockout แล้วปลดล็อกได้
  assert.equal(guard.check(STAFF, { nowMs: NOW + 4000 + 900000 }).allowed, true);
  // สำเร็จล้างตัวนับ
  guard.recordFailure(STAFF, { nowMs: NOW });
  guard.recordSuccess(STAFF, { nowMs: NOW });
  assert.equal(guard.check(STAFF, { nowMs: NOW }).failures, 0);
});

// ---------- overview ----------
test('overview aggregates sales, pending, low stock, AI quota, costs, bot, errors', () => {
  const overview = buildAdminOverview({
    orders: [
      { ref: 'MV-AAAAAA', status: 'paid', paidAmount: 100, createdAt: '2026-12-21T02:00:00.000Z' },
      { ref: 'MV-BBBBBB', status: 'delivered', paidAmount: 300, createdAt: '2026-12-20T02:00:00.000Z' },
      { ref: 'MV-CCCCCC', status: 'pending', paidAmount: 50, createdAt: '2026-12-19T05:00:00.000Z' },
      { ref: 'MV-DDDDDD', status: 'refunded', paidAmount: 80, refundAmount: 80, createdAt: '2026-12-20T03:00:00.000Z' },
      { ref: 'TEST-1', status: 'paid', paidAmount: 9999, namespace: 'test', createdAt: '2026-12-21T02:00:00.000Z' }
    ],
    products: [
      { id: 'p1', title: 'ของใกล้หมด', stock: 2 },
      { id: 'p2', title: 'ของหมด', stock: 0 },
      { id: 'p3', title: 'ของเยอะ', stock: 50 },
      { id: 'p4', title: 'ไม่จำกัด', stock: 0, unlimited: true }
    ],
    aiQuota: { providers: [
      { name: 'free-a', used: 900, limit: 1000, cost: 0 },
      { name: 'paid-b', used: 100, limit: 1000, cost: 25 }
    ] },
    costs: { hosting: 100 },
    bot: { online: true, uptimeMs: 3600000, guildCount: 3, pingMs: 42, lastHeartbeatAt: new Date(NOW - 60000).toISOString() },
    errors: [
      { at: new Date(NOW - 3600000).toISOString(), level: 'error', message: 'boom token=dummy-secret-value' },
      { at: new Date(NOW - 90000000).toISOString(), level: 'error', message: 'old' }
    ]
  }, { nowMs: NOW });

  assert.equal(overview.namespace, 'live');
  assert.equal(overview.sales.totalRevenue, 400); // ไม่นับออเดอร์ test
  assert.equal(overview.sales.todayRevenue, 100);
  assert.equal(overview.sales.paidOrderCount, 2);
  assert.equal(overview.sales.refundedCount, 1);
  assert.equal(overview.sales.refundedAmount, 80);
  assert.equal(overview.pendingOrders.count, 2); // pending รอจ่าย + paid รอส่งของ
  assert.deepEqual(overview.pendingOrders.byStatus, { paid: 1, pending: 1 });
  assert.equal(overview.pendingOrders.oldestAgeMs, 2 * 86400000);
  assert.deepEqual(overview.lowStock.map(i => i.id), ['p2', 'p1']);
  assert.equal(overview.aiQuota.used, 1000);
  assert.equal(overview.aiQuota.limit, 2000);
  assert.equal(overview.aiQuota.ratio, 0.5);
  assert.equal(overview.aiQuota.warning, false);
  assert.equal(overview.costs.total, 125); // hosting 100 + AI 25
  assert.equal(overview.costs.breakdown.ai, 25);
  assert.equal(overview.bot.online, true);
  assert.equal(overview.bot.status, 'online');
  assert.equal(overview.errors.recent24h, 1);
  assert.doesNotMatch(overview.errors.latest[0].message, /dummy-secret-value/);
  const codes = overview.alerts.map(a => a.code);
  assert.ok(codes.includes('pending_orders_stale'));
  assert.ok(codes.includes('low_stock'));
  assert.ok(codes.includes('recent_errors'));
});

test('overview test mode counts only test data; stale bot and full AI quota alert', () => {
  const overview = buildAdminOverview({
    orders: [
      { ref: 'MV-AAAAAA', status: 'paid', paidAmount: 100, createdAt: '2026-12-21T02:00:00.000Z' },
      { ref: 'TEST-1', status: 'paid', paidAmount: 999, namespace: 'test', createdAt: '2026-12-21T02:00:00.000Z' }
    ],
    aiQuota: { used: 1000, limit: 1000 },
    bot: { online: true, lastHeartbeatAt: new Date(NOW - 3600000).toISOString() }
  }, { nowMs: NOW, testMode: true });
  assert.equal(overview.namespace, 'test');
  assert.equal(overview.sales.totalRevenue, 999);
  assert.equal(overview.bot.status, 'stale');
  assert.equal(overview.bot.online, false);
  const codes = overview.alerts.map(a => a.code);
  assert.ok(codes.includes('ai_quota_exhausted'));
  assert.ok(codes.includes('bot_stale'));
});

// ---------- soft delete / undo ----------
test('soft delete does not mutate, undo restores within window, purge after window', () => {
  const record = { id: 'p1', title: 'สินค้า' };
  const deleted = softDeleteRecord(record, { actorId: STAFF, reason: 'เลิกขาย', nowMs: NOW, undoWindowMs: 86400000 });
  assert.equal(deleted.ok, true);
  assert.equal(record.deletedAt, undefined);
  assert.equal(isSoftDeleted(deleted.record), true);
  assert.equal(softDeleteRecord(deleted.record, { nowMs: NOW }).code, 'already_deleted');
  assert.deepEqual(activeRecords([record, deleted.record]), [record]);

  const restored = restoreSoftDeleted(deleted.record, { actorId: OWNER, nowMs: NOW + 1000 });
  assert.equal(restored.ok, true);
  assert.equal(isSoftDeleted(restored.record), false);
  assert.equal(restored.record.title, 'สินค้า');
  assert.equal(restored.record.restoredBy, OWNER);

  const tooLate = restoreSoftDeleted(deleted.record, { nowMs: NOW + 90000000 });
  assert.equal(tooLate.code, 'undo_expired');
  assert.equal(restoreSoftDeleted(deleted.record, { nowMs: NOW + 90000000, force: true }).ok, true);
  assert.deepEqual(purgeCandidates([deleted.record], { nowMs: NOW + 90000000 }), [deleted.record]);
  assert.deepEqual(purgeCandidates([deleted.record], { nowMs: NOW }), []);
});

// ---------- namespace ----------
test('namespace keys, filtering and cross-namespace write guard', () => {
  assert.equal(resolveNamespace({}), 'live');
  assert.equal(resolveNamespace({ testMode: true }), 'test');
  assert.equal(resolveNamespace({ env: { APP_ENV: 'staging' } }), 'test');
  assert.equal(namespaceKey('test', 'orders'), 'test:orders');
  assert.equal(namespaceKey('live', 'test:orders'), 'live:orders');
  assert.deepEqual(parseNamespacedKey('test:orders'), { namespace: 'test', key: 'orders' });
  assert.deepEqual(parseNamespacedKey('orders'), { namespace: 'live', key: 'orders' });

  const rows = [{ id: 'a' }, { id: 'b', namespace: 'test' }, { id: 'TEST-c' }, { id: 'd', isTest: true }];
  assert.deepEqual(filterByNamespace(rows, 'live').map(r => r.id), ['a']);
  assert.deepEqual(filterByNamespace(rows, 'test').map(r => r.id), ['b', 'TEST-c', 'd']);

  const scope = createNamespaceScope('test');
  assert.equal(scope.key('stock'), 'test:stock');
  assert.equal(scope.assertRecord({ id: 'x', namespace: 'test' }).ok, true);
  assert.equal(scope.assertRecord({ id: 'x' }).ok, false);
  assert.equal(scope.tag({ id: 'x' }).isTest, true);
});

// ---------- CSV ----------
test('CSV export neutralizes formula injection and redacts secret columns', () => {
  const csv = toSafeCsv([
    { ref: 'MV-AAAAAA', title: '=2+5+cmd|calc', amount: -50, receiptSecret: 'dummy-receipt', payoutAccount: '0812345678' },
    { ref: 'MV-BBBBBB', title: '  @SUM(1+1)', amount: 100, receiptSecret: 'dummy2', payoutAccount: '0899991234' },
    { ref: 'MV-CCCCCC', title: '+HYPERLINK("http://evil")', amount: '-12.5', receiptSecret: 'dummy3', payoutAccount: '' },
    { ref: 'MV-DDDDDD', title: 'สินค้า "พิเศษ", ขายดี', amount: 10, receiptSecret: 'dummy4', payoutAccount: '' }
  ], { columns: [
    { key: 'ref', label: 'รหัสออเดอร์' },
    { key: 'title', label: 'สินค้า' },
    { key: 'amount', label: 'ยอด' },
    { key: 'receiptSecret', label: 'receiptSecret' },
    { key: 'payoutAccount', label: 'payoutAccount' }
  ] });
  assert.ok(csv.startsWith('\ufeff'));
  assert.doesNotMatch(csv, /dummy-receipt|dummy2|0812345678/);
  assert.match(csv, /"\[redacted\]"/);
  assert.match(csv, /"\*\*\*5678"/);
  assert.match(csv, /"'=2\+5\+cmd\|calc"/);
  assert.match(csv, /"' {2}@SUM\(1\+1\)"/);
  assert.match(csv, /"'\+HYPERLINK\(""http:\/\/evil""\)"/);
  assert.match(csv, /"-50"/); // ตัวเลขติดลบจริงยังเป็นตัวเลข
  assert.match(csv, /"-12\.5"/);
  assert.match(csv, /"สินค้า ""พิเศษ"", ขายดี"/);
});

test('safeCsvCell handles tab/CR formula starts and plain values', () => {
  assert.equal(safeCsvCell('\t=cmd'), '"\'\t=cmd"');
  assert.equal(safeCsvCell('-cmd'), '"\'-cmd"');
  assert.equal(safeCsvCell('ปกติ'), '"ปกติ"');
  assert.equal(safeCsvCell(null), '""');
  assert.equal(toSafeCsv([], { bom: false }), '');
});

// ---------- order lookup ----------
test('short order code requires receipt secret; owner and correct secret pass', () => {
  const order = { ref: 'MV-ABC123', receiptSecret: 'dummy-receipt-secret', discordUserId: OUTSIDER };
  assert.equal(isShortOrderCode('MV-ABC123'), true);
  assert.equal(timingSafeSecretEqual('abc', 'abc'), true);
  assert.equal(timingSafeSecretEqual('abc', 'abd'), false);
  assert.equal(timingSafeSecretEqual('', ''), false);

  assert.equal(decideOrderLookup({ code: 'MV-ABC123', order }).code, 'secret_required');
  assert.equal(decideOrderLookup({ code: 'MV-ABC123', order: null }).code, 'secret_required'); // ไม่เปิดเผยว่ามีออเดอร์ไหม
  assert.equal(decideOrderLookup({ code: 'MV-ABC123', order, receiptSecret: 'wrong' }).code, 'secret_mismatch');
  assert.equal(decideOrderLookup({ code: 'mv-abc123', order, receiptSecret: 'dummy-receipt-secret' }).ok, true);
  assert.equal(decideOrderLookup({ code: 'MV-ABC123', order, actorDiscordId: OUTSIDER }).ok, true);
  assert.equal(decideOrderLookup({ code: 'MV-ABC123', order: null, receiptSecret: 'whatever' }).code, 'not_found');
  assert.equal(decideOrderLookup({ code: '!!', order }).code, 'invalid_code');
  const limited = decideOrderLookup({
    code: 'MV-ABC123', order, receiptSecret: 'dummy-receipt-secret',
    rateLimit: { allowed: false, retryAfterMs: 60000 }
  });
  assert.equal(limited.code, 'rate_limited');
  assert.equal(limited.httpStatus, 429);
  assert.equal(limited.retryAfterMs, 60000);
});

test('order lookup guard rate-limits repeated guessing and alerts', () => {
  const alerts = [];
  const guard = createOrderLookupGuard({
    maxFailures: 3, alertThreshold: 2, onAlert: a => alerts.push(a)
  });
  const order = { ref: 'MV-ABC123', receiptSecret: 'dummy-receipt-secret' };
  const guess = { code: 'MV-ABC123', order, receiptSecret: 'wrong' };
  assert.equal(guard.attempt('203.0.113.9', guess, { nowMs: NOW }).code, 'secret_mismatch');
  assert.equal(guard.attempt('203.0.113.9', guess, { nowMs: NOW }).code, 'secret_mismatch');
  const third = guard.attempt('203.0.113.9', guess, { nowMs: NOW });
  assert.equal(third.code, 'rate_limited');
  assert.ok(third.retryAfterMs > 0);
  assert.ok(alerts.length >= 1);
  // แม้ secret ถูกก็ยังติด rate limit จนกว่าจะพ้น lockout
  const blocked = guard.attempt('203.0.113.9',
    { code: 'MV-ABC123', order, receiptSecret: 'dummy-receipt-secret' }, { nowMs: NOW + 1000 });
  assert.equal(blocked.code, 'rate_limited');
  // IP อื่นไม่โดนหางเลข และสำเร็จแล้วล้างตัวนับ
  assert.equal(guard.attempt('203.0.113.10',
    { code: 'MV-ABC123', order, receiptSecret: 'dummy-receipt-secret' }, { nowMs: NOW }).ok, true);
});

// ---------- factory ----------
test('createAdminGuard wires roles + step-up authorize flow end to end', () => {
  const guard = createAdminGuard({
    env: { ADMIN_DISCORD_IDS: OWNER, STAFF_DISCORD_IDS: STAFF, SUPPORT_DISCORD_IDS: SUPPORT }
  });
  assert.equal(guard.roleFor(STAFF), 'staff');
  assert.equal(guard.authorize({ discordId: SUPPORT, action: 'overview' }).ok, true);

  const needsStepUp = guard.authorize({ discordId: STAFF, action: 'refund', targetId: 'MV-ABC123', nowMs: NOW });
  assert.equal(needsStepUp.code, 'step_up_required');
  const { challenge } = guard.issueStepUp({ actorId: STAFF, action: 'refund', targetId: 'MV-ABC123', nowMs: NOW });
  const wrong = guard.authorize({
    discordId: STAFF, action: 'refund', targetId: 'MV-ABC123',
    stepUpChallengeId: challenge.id, typedText: 'คืนเลย', nowMs: NOW
  });
  assert.equal(wrong.ok, false);
  const right = guard.authorize({
    discordId: STAFF, action: 'refund', targetId: 'MV-ABC123',
    stepUpChallengeId: challenge.id, typedText: challenge.phrase, nowMs: NOW
  });
  assert.equal(right.ok, true);
  // challenge เดิมใช้ซ้ำไม่ได้
  const replay = guard.authorize({
    discordId: STAFF, action: 'refund', targetId: 'MV-ABC123',
    stepUpChallengeId: challenge.id, typedText: challenge.phrase, nowMs: NOW
  });
  assert.equal(replay.ok, false);

  const entry = guard.audit({ actorId: STAFF, role: 'staff', action: 'refund', targetId: 'MV-ABC123', nowMs: NOW });
  assert.equal(entry.namespace, 'live');
  assert.equal(verifyAuditEntryHash(entry), true);
  assert.equal(guard.overview({ orders: [] }, { nowMs: NOW }).namespace, 'live');
});

test('overview ใช้เกณฑ์สต็อกใกล้หมดค่าเดียวกับ action queue และนับจาก items', () => {
  const overview = buildAdminOverview({
    orders: [],
    products: [
      { id: 'a', title: 'เหลือสอง', items: ['k1', 'k2'] },
      { id: 'b', title: 'เหลือสาม', items: ['k1', 'k2', 'k3'] },
      { id: 'c', title: 'หมด', items: [] },
      { id: 'd', title: 'ไม่จำกัด', items: [], unlimited: true }
    ]
  }, { nowMs: NOW });
  assert.equal(overview.lowStockThreshold, 2);
  assert.deepEqual(overview.lowStock.map(i => i.id), ['c', 'a']);
});

test('overview กราฟยอดขายรวมวันนี้และโควตา AI ต่อเซิร์ฟเวอร์จากข้อมูลจริง', () => {
  const overview = buildAdminOverview({
    orders: [
      { ref: 'MV-AAAAAA', status: 'delivered', paidAmount: 120, createdAt: new Date(NOW).toISOString() }
    ],
    aiQuota: [
      { guildId: '111111111111111111', guildName: 'เซิร์ฟหนึ่ง', usedTokens: 400, monthlyTokenLimit: 1000 },
      { guildId: '222222222222222222', guildName: 'เซิร์ฟสอง', usedTokens: 100, monthlyTokenLimit: 500 }
    ]
  }, { nowMs: NOW });
  assert.equal(overview.sales.todayRevenue, 120);
  assert.equal(overview.sales.chart.length, 7);
  assert.equal(overview.sales.chart[6].revenue, 120);
  assert.equal(overview.sales.today.revenue, 120);
  assert.equal(overview.aiQuota.used, 500);
  assert.equal(overview.aiQuota.limit, 1500);
  assert.equal(overview.aiQuota.remaining, 1000);
  assert.deepEqual(
    overview.aiQuota.guilds.map(g => [g.guildId, g.used, g.remaining, g.limit]),
    [['111111111111111111', 400, 600, 1000], ['222222222222222222', 100, 400, 500]]
  );
});

test('order lookup ต้องมี receipt secret เสมอแม้รหัสออเดอร์ยาว', () => {
  const order = { ref: 'MV-947A4A784E', receiptSecret: 'receipt-secret-value', discordUserId: '111111111111111111' };
  assert.equal(decideOrderLookup({ code: order.ref, order }).ok, false);
  assert.equal(decideOrderLookup({ code: order.ref, order, receiptSecret: 'wrong' }).code, 'secret_mismatch');
  assert.equal(decideOrderLookup({ code: order.ref, order, receiptSecret: 'receipt-secret-value' }).ok, true);
  assert.equal(decideOrderLookup({ code: order.ref, order, actorDiscordId: '111111111111111111' }).ok, true);
});
