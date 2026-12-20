// เทสต์ร้านค้า Components V2: payload ไม่เกิน 40, ephemeral, idempotent, gift, กันยศสูง
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MESSAGE_FLAG_EPHEMERAL,
  MESSAGE_FLAG_IS_COMPONENTS_V2,
  MAX_COMPONENTS,
  buildCatalogPayload,
  buildCartPayload,
  buildCheckoutPayload,
  buildOrderStatusPayload,
  buildSlipModal,
  checkReferralCode,
  countComponents,
  createCartStore,
  createMemoryLedger,
  encodeCustomId,
  fulfillPaidOrder,
  isEphemeralPayload,
  isOwnerAction,
  isPaymentConfirmed,
  paginateCatalog,
  parseCustomId,
  planCheckout,
  recipientIdForOrder,
  resolveCartLines,
  sellableProducts,
  validateGift,
  validatePayload,
  buildOrderInputFromCart,
  buildTestOrderPayload
} from './discordStoreV2.js';

const OWNER = '111111111111111111';
const OTHER = '222222222222222222';
const FRIEND = '333333333333333333';
const GUILD = '999999999999999999';

const rawProducts = Array.from({ length: 23 }, (_, i) => ({
  id: `prod_${i}`,
  title: `สินค้า ${i} ${'ก'.repeat(80)}`,
  category: 'digital',
  price: 49 + i,
  badge: 'Digital',
  description: 'คำอธิบาย '.repeat(40),
  image: '/banner/cosmos.svg',
  roleId: i === 0 ? '444444444444444444' : '',
  unlimited: i % 3 === 0,
  availableCount: i % 3 === 0 ? 999 : 5
}));

test('แคตตาล็อกทุกหน้า payload ไม่เกิน 40 components และผ่าน validate', () => {
  const products = sellableProducts(rawProducts);
  const { pageCount } = paginateCatalog(products, 0);
  assert.ok(pageCount > 1);
  for (let page = 0; page < pageCount; page++) {
    const payload = buildCatalogPayload({
      products, page, ownerId: OWNER, cartCount: 2,
      bannerUrl: 'https://example.com/banner.png'
    });
    const check = validatePayload(payload);
    assert.equal(check.ok, true, check.errors.join(','));
    assert.ok(check.count <= MAX_COMPONENTS, `page ${page} count ${check.count}`);
    assert.ok(payload.flags & MESSAGE_FLAG_IS_COMPONENTS_V2);
    assert.equal(payload.content, undefined);
    assert.equal(payload.embeds, undefined);
  }
});

test('แคตตาล็อก/ตะกร้า/checkout/status เป็น ephemeral เห็นเฉพาะเจ้าของ', () => {
  const products = sellableProducts(rawProducts);
  const carts = createCartStore();
  carts.add(GUILD, OWNER, 'prod_1');
  const session = carts.get(GUILD, OWNER);
  const payloads = [
    buildCatalogPayload({ products, page: 0, ownerId: OWNER }),
    buildCartPayload({ session, products, ownerId: OWNER }),
    buildCheckoutPayload({
      order: { ref: 'MV-ABC123', title: 'สินค้า', price: 100, paidAmount: 0, status: 'pending_payment' },
      plan: planCheckout({ order: { ref: 'MV-ABC123', price: 100, paidAmount: 0 }, walletPhone: '0812345678' }),
      ownerId: OWNER,
      qrImageUrl: 'attachment://promptpay-qr.png'
    }),
    buildOrderStatusPayload({
      order: { ref: 'MV-ABC123', title: 'สินค้า', price: 100, paidAmount: 100, status: 'delivered', discordUserId: OWNER, deliveredItem: 'KEY-1' },
      viewerId: OWNER
    })
  ];
  for (const payload of payloads) {
    assert.equal(isEphemeralPayload(payload), true);
    assert.ok(payload.flags & MESSAGE_FLAG_EPHEMERAL);
    assert.equal(validatePayload(payload).ok, true);
    assert.ok(countComponents(payload.components) <= MAX_COMPONENTS);
  }
});

test('ปุ่มผูกเจ้าของ: คนอื่นกดตะกร้าของผู้ซื้อไม่ได้', () => {
  const id = encodeCustomId('checkout', OWNER, 'MV-ABC123');
  assert.deepEqual(parseCustomId(id), { action: 'checkout', ownerId: OWNER, arg: 'MV-ABC123' });
  assert.equal(isOwnerAction(id, OWNER), true);
  assert.equal(isOwnerAction(id, OTHER), false);
  assert.equal(parseCustomId('xm_stock_buy:prod_1'), null);
  assert.equal(parseCustomId('dsv2:cart:not-an-id:'), null);
});

test('สินค้าหมวดต้องห้าม/ราคาผิดถูกตัดจากแคตตาล็อก สินค้าหมดสต็อกกดซื้อไม่ได้', () => {
  const products = sellableProducts([
    { id: 'a', title: 'Nitro ราคาถูก', category: 'nitro', price: 99, unlimited: true },
    { id: 'b', title: 'บัญชีพร้อมใช้', category: 'account', price: 99, unlimited: true },
    { id: 'c', title: 'ปั้มสมาชิก', category: 'member_boost', price: 99, unlimited: true },
    { id: 'd', title: 'ราคาศูนย์', category: 'digital', price: 0, unlimited: true },
    { id: 'e', title: 'ของหมด', category: 'digital', price: 50, unlimited: false, availableCount: 0 },
    { id: 'f', title: 'ของดี', category: 'service', price: 50, unlimited: true }
  ]);
  assert.deepEqual(products.map(p => p.id), ['e', 'f']);
  const payload = buildCatalogPayload({ products, page: 0, ownerId: OWNER });
  const json = JSON.stringify(payload);
  assert.ok(json.includes('"disabled":true'));
});

test('ตะกร้า: เพดานชนิด/จำนวน, TTL, ราคาคิดจากแคตตาล็อกปัจจุบัน', () => {
  let nowMs = 1_000_000;
  const carts = createCartStore({ ttlMs: 1000, now: () => nowMs });
  for (let i = 0; i < 8; i++) assert.equal(carts.add(GUILD, OWNER, `p${i}`).ok, true);
  assert.equal(carts.add(GUILD, OWNER, 'p9').ok, false); // เกิน 8 ชนิด
  const carts2 = createCartStore();
  for (let i = 0; i < 15; i++) carts2.add(GUILD, OWNER, 'p1');
  assert.equal(carts2.add(GUILD, OWNER, 'p1').ok, false); // เกิน 15 ชิ้น
  nowMs += 2000;
  assert.equal(carts.get(GUILD, OWNER).lines.size, 0); // หมด TTL แล้วตะกร้าใหม่

  const products = sellableProducts([{ id: 'x', title: 'X', category: 'digital', price: 120, unlimited: true }]);
  const carts3 = createCartStore();
  carts3.add(GUILD, OWNER, 'x');
  carts3.add(GUILD, OWNER, 'x');
  const resolved = resolveCartLines(carts3.get(GUILD, OWNER), products);
  assert.equal(resolved.total, 240);
  assert.equal(resolved.count, 2);
});

test('ตะกร้าเต็มสุด payload ยังไม่เกิน 40 components', () => {
  const products = sellableProducts(rawProducts);
  const carts = createCartStore();
  for (let i = 0; i < 8; i++) carts.add(GUILD, OWNER, `prod_${i}`);
  carts.setGift(GUILD, OWNER, FRIEND);
  carts.setReferral(GUILD, OWNER, 'MV1234ABCD');
  const payload = buildCartPayload({ session: carts.get(GUILD, OWNER), products, ownerId: OWNER });
  const check = validatePayload(payload);
  assert.equal(check.ok, true, check.errors.join(','));
  assert.ok(check.count <= MAX_COMPONENTS, `count ${check.count}`);
});

test('gift: ห้ามให้ตัวเอง/บอท และผู้รับของคือเพื่อน ไม่ใช่ผู้ซื้อ', () => {
  assert.equal(validateGift({ buyerId: OWNER, giftUserId: OWNER }).ok, false);
  assert.equal(validateGift({ buyerId: OWNER, giftUserId: FRIEND, giftIsBot: true }).ok, false);
  assert.equal(validateGift({ buyerId: OWNER, giftUserId: FRIEND }).ok, true);
  const order = { discordUserId: OWNER, giftDiscordId: FRIEND };
  assert.equal(recipientIdForOrder(order), FRIEND);
  assert.equal(recipientIdForOrder({ discordUserId: OWNER, giftDiscordId: '' }), OWNER);

  // สถานะออเดอร์ของขวัญ: ผู้ซื้อไม่เห็นคีย์ของเพื่อน ผู้รับเห็น
  const delivered = {
    ref: 'MV-GIFT01', title: 'ของขวัญ', price: 99, paidAmount: 99,
    status: 'delivered', discordUserId: OWNER, giftDiscordId: FRIEND, deliveredItem: 'SECRET-KEY'
  };
  const buyerView = JSON.stringify(buildOrderStatusPayload({ order: delivered, viewerId: OWNER }));
  const friendView = JSON.stringify(buildOrderStatusPayload({ order: delivered, viewerId: FRIEND }));
  assert.equal(buyerView.includes('SECRET-KEY'), false);
  assert.equal(friendView.includes('SECRET-KEY'), true);
});

test('affiliate: กันรหัสตัวเองและวงจรแนะนำ', () => {
  const resolveSelf = () => ({ discordUserId: OWNER, code: 'MVSELF1234' });
  assert.equal(checkReferralCode({ code: 'MVSELF1234', buyerId: OWNER, resolveReferrer: resolveSelf }).ok, false);
  const resolveFriend = () => ({ discordUserId: FRIEND, code: 'MVFRIEND12' });
  // FRIEND เคยถูก OWNER ชวนมาก่อน (OWNER -> FRIEND) ถ้า OWNER ใช้รหัส FRIEND จะเป็นวงจร
  const cycle = checkReferralCode({
    code: 'MVFRIEND12', buyerId: OWNER, resolveReferrer: resolveFriend,
    edges: [{ referrerId: OWNER, buyerId: FRIEND }]
  });
  assert.equal(cycle.ok, false);
  const fine = checkReferralCode({ code: 'mvfriend12', buyerId: OWNER, resolveReferrer: resolveFriend, edges: [] });
  assert.equal(fine.ok, true);
  assert.equal(fine.referrerId, FRIEND);
  assert.equal(checkReferralCode({ code: '!!', buyerId: OWNER, resolveReferrer: resolveFriend }).ok, false);
  assert.equal(checkReferralCode({ code: '', buyerId: OWNER, resolveReferrer: resolveFriend }).ok, true);
});

test('checkout plan: ยอดค้าง/เบอร์ placeholder/จ่ายครบแล้ว', () => {
  const plan = planCheckout({ order: { ref: 'MV-1', price: 200, paidAmount: 50, status: 'pending_payment' }, walletPhone: '0812345678' });
  assert.equal(plan.amountDue, 150);
  assert.equal(plan.configured, true);
  assert.equal(plan.maskedPhone, '081-xxx-5678');
  assert.equal(planCheckout({ order: { price: 10 }, walletPhone: '0800000000' }).configured, false);
  assert.equal(planCheckout({ order: { price: 10, paidAmount: 10, status: 'delivered' }, walletPhone: '0812345678' }).alreadyPaid, true);
});

test('ประตูส่งของ: ออเดอร์ยังไม่ชำระ/คืนเงินแล้ว ส่งของไม่ได้', async () => {
  assert.equal(isPaymentConfirmed({ status: 'pending_payment', paidAmount: 0 }), false);
  assert.equal(isPaymentConfirmed({ status: 'pending_review', paidAmount: 100 }), false);
  assert.equal(isPaymentConfirmed({ status: 'delivered', paidAmount: 100, refundedAt: '2026-01-01' }), false);
  assert.equal(isPaymentConfirmed({ status: 'delivered', paidAmount: 100 }), true);
  let delivered = 0;
  const res = await fulfillPaidOrder({
    order: { ref: 'MV-NOPAY', status: 'pending_payment', paidAmount: 0, discordUserId: OWNER, deliveredItem: 'KEY' },
    ledger: createMemoryLedger(),
    getRole: async () => null,
    grantRole: async () => {},
    deliver: async () => { delivered++; }
  });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'payment-not-confirmed');
  assert.equal(delivered, 0);
});

test('fulfill idempotent: เรียกซ้ำไม่ให้ยศ/ส่งของซ้ำ และ gift ส่งให้เพื่อน', async () => {
  const ledger = createMemoryLedger();
  const granted = [];
  const deliveredTo = [];
  const order = {
    ref: 'MV-IDEM01', status: 'delivered', paidAmount: 99, price: 99,
    discordUserId: OWNER, giftDiscordId: FRIEND,
    roleId: '444444444444444444',
    items: [{ roleId: '444444444444444444' }, { roleId: '555555555555555555' }],
    deliveredItem: 'GIFT-KEY'
  };
  const deps = {
    order, ledger, guildId: GUILD,
    getRole: async id => ({ id, name: `Role ${id}`, managed: false, permissions: { bitfield: 1n << 10n } }),
    grantRole: async (role, recipientId) => { granted.push(`${role.id}->${recipientId}`); },
    deliver: async ({ recipientId, isGift }) => { deliveredTo.push(`${recipientId}:${isGift}`); }
  };
  const first = await fulfillPaidOrder(deps);
  assert.equal(first.ok, true);
  assert.equal(first.recipientId, FRIEND);
  assert.deepEqual(granted.sort(), [
    `444444444444444444->${FRIEND}`,
    `555555555555555555->${FRIEND}`
  ]);
  assert.deepEqual(deliveredTo, [`${FRIEND}:true`]);

  const second = await fulfillPaidOrder(deps);
  assert.equal(second.duplicate, true);
  assert.equal(granted.length, 2); // ไม่ให้ยศซ้ำ
  assert.equal(deliveredTo.length, 1); // ไม่ส่งของซ้ำ
});

test('กันยศสูง: ยศ Administrator/ManageRoles/@everyone/managed ถูกบล็อก ไม่เรียก grantRole', async () => {
  const cases = [
    { id: '444444444444444444', name: 'Admin', managed: false, permissions: { bitfield: 1n << 3n } },
    { id: '444444444444444444', name: 'Mod', managed: false, permissions: { bitfield: 1n << 28n } },
    { id: GUILD, name: '@everyone', managed: false, permissions: { bitfield: 0n } },
    { id: '444444444444444444', name: 'BotRole', managed: true, permissions: { bitfield: 0n } }
  ];
  for (const role of cases) {
    let grantCalls = 0;
    const res = await fulfillPaidOrder({
      order: {
        ref: 'MV-ROLE01', status: 'delivered', paidAmount: 99,
        discordUserId: OWNER, roleId: role.id, items: [], deliveredItem: ''
      },
      ledger: createMemoryLedger(), guildId: GUILD,
      getRole: async () => role,
      grantRole: async () => { grantCalls++; },
      deliver: async () => {}
    });
    assert.equal(grantCalls, 0, role.name);
    assert.equal(res.blockedRoles.length, 1, role.name);
    assert.equal(res.grantedRoles.length, 0, role.name);
  }
});

test('ให้ยศพลาดแล้วลองใหม่ได้ (ledger บันทึกเฉพาะตอนสำเร็จ)', async () => {
  const ledger = createMemoryLedger();
  let attempts = 0;
  const deps = {
    order: {
      ref: 'MV-RETRY1', status: 'paid', paidAmount: 99,
      discordUserId: OWNER, roleId: '444444444444444444', items: [], deliveredItem: null
    },
    ledger, guildId: GUILD,
    getRole: async id => ({ id, name: 'VIP', managed: false, permissions: { bitfield: 0n } }),
    grantRole: async () => { attempts++; if (attempts === 1) throw new Error('Missing Permissions'); },
    deliver: async () => {}
  };
  const first = await fulfillPaidOrder(deps);
  assert.equal(first.pendingRoles.length, 1);
  const second = await fulfillPaidOrder(deps);
  assert.deepEqual(second.grantedRoles, ['444444444444444444']);
  const third = await fulfillPaidOrder(deps);
  assert.equal(third.duplicate, true);
  assert.equal(attempts, 2);
});

test('buildOrderInputFromCart: ไม่ส่งราคาจากแชท ขยายจำนวนตามตะกร้า ใส่ gift/referral', () => {
  const carts = createCartStore();
  carts.add(GUILD, OWNER, 'prod_1');
  carts.add(GUILD, OWNER, 'prod_1');
  carts.add(GUILD, OWNER, 'prod_2');
  carts.setGift(GUILD, OWNER, FRIEND, 'สุขสันต์วันเกิด');
  carts.setReferral(GUILD, OWNER, 'MVFRIEND12');
  const input = buildOrderInputFromCart({
    session: carts.get(GUILD, OWNER), buyerId: OWNER, buyerName: 'buyer', guildId: GUILD
  });
  assert.equal(input.items.length, 3);
  assert.equal(input.items.every(i => i.source === 'stock' && !('price' in i)), true);
  assert.equal(input.giftDiscordId, FRIEND);
  assert.equal(input.referralCode, 'MVFRIEND12');
  assert.equal(input.verifiedDiscord, true);
});

test('modal ส่งสลิปผูกเจ้าของและออเดอร์', () => {
  const modal = buildSlipModal({ ownerId: OWNER, ref: 'MV-ABC123' });
  assert.deepEqual(parseCustomId(modal.custom_id), { action: 'slip_submit', ownerId: OWNER, arg: 'MV-ABC123' });
  assert.equal(modal.components[0].components[0].custom_id, 'slip_qr');
});

const payloadText = payload => JSON.stringify(payload);

test('แผงเช็กเอาต์ยังไม่ตั้งเบอร์รับเงิน: บอกขั้นตั้งค่าชัด ไม่ใช่ปุ่มหายเงียบ', () => {
  const order = { ref: 'MV-TEST01', title: 'ยศ VIP', price: 99, paidAmount: 0, status: 'pending_payment' };
  const plan = planCheckout({ order, walletPhone: '' });
  assert.equal(plan.configured, false);
  const payload = buildCheckoutPayload({ order, plan, ownerId: OWNER });
  const text = payloadText(payload);
  assert.match(text, /ยังไม่ได้ตั้งเบอร์รับเงิน/);
  assert.match(text, /เบอร์รับเงินและคูปอง/);
  assert.match(text, /\/setup_shop/);
  assert.match(text, /\/role_shop/);
  assert.equal(validatePayload(payload).ok, true);
  // โหมดทดสอบต้องชี้ทางออเดอร์ทดสอบแทนการโอนจริง
  const testPayload = buildCheckoutPayload({ order, plan, ownerId: OWNER, testMode: true });
  assert.match(payloadText(testPayload), /ออเดอร์ทดสอบ/);
  assert.match(payloadText(testPayload), /ไม่โอนเงินจริง/);
});

test('แคตตาล็อกโหมดทดสอบมีป้ายและปุ่มออเดอร์ทดสอบ นอกโหมดไม่มี', () => {
  const products = sellableProducts(rawProducts.slice(0, 2));
  const normal = payloadText(buildCatalogPayload({ products, ownerId: OWNER }));
  assert.doesNotMatch(normal, /test_order/);
  const payload = buildCatalogPayload({ products, ownerId: OWNER, testMode: true });
  assert.match(payloadText(payload), /โหมดทดสอบ/);
  assert.match(payloadText(payload), /test_order/);
  assert.equal(validatePayload(payload).ok, true);
});

test('แผงออเดอร์ทดสอบในร้าน: ปุ่มสลิปจำลอง/ตัดสิน/กลับ และเช็กเอาต์มีปุ่มตั้งค่า', () => {
  const waiting = buildTestOrderPayload({
    order: { ref: 'TEST-ABC123', itemTitle: 'ยศ VIP (ทดสอบ)', price: 59, status: 'awaiting_slip' },
    ownerId: OWNER
  });
  assert.match(payloadText(waiting), /test_slip/);
  assert.match(payloadText(waiting), /ไม่โอนเงินจริง/);
  assert.equal(validatePayload(waiting).ok, true);

  const submitted = buildTestOrderPayload({
    order: { ref: 'TEST-ABC123', itemTitle: 'ยศ VIP (ทดสอบ)', price: 59, status: 'slip_submitted', slipNote: 'จำลอง' },
    ownerId: OWNER
  });
  assert.match(payloadText(submitted), /test_approve/);
  assert.match(payloadText(submitted), /test_reject/);

  const order = { ref: 'MV-TEST02', title: 'ยศ VIP', price: 59, paidAmount: 0, status: 'pending_payment' };
  const checkout = buildCheckoutPayload({
    order, plan: planCheckout({ order, walletPhone: '' }), ownerId: OWNER, testMode: true
  });
  assert.match(payloadText(checkout), /setup_guide/);
  assert.match(payloadText(checkout), /test_order/);
  assert.equal(validatePayload(checkout).ok, true);
});
