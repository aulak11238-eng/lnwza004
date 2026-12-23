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
  resolveCatalogPageArg,
  planCheckout,
  recipientIdForOrder,
  resolveCartLines,
  sellableProducts,
  validateGift,
  validatePayload,
  buildOrderInputFromCart,
  buildTestOrderPayload,
  listCatalogCategories,
  filterProductsByCategory,
  validateCartStock,
  buildReviewsPayload,
  buildAiAnswerPayload,
  buildCouponModal,
  buildAskAiModal,
  roleShopPanelState,
  fixRoleShopPanelPayload,
  fixStockPanelPayload,
  MAIN_STOCK_SCOPE_TH,
  rawMentionUserIds,
  replaceRawUserMentions,
  fixMentionPayload,
  isGuildBoundProduct,
  validateCartTargetGuild,
  validateOrderTargetGuild,
  destinationGuildIdForOrder,
  buildTargetGuildModal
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

test('ประตูส่งของ: ออเดอร์ยังไม่จ่าย/คืนเงินแล้ว ส่งของไม่ได้', async () => {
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
  assert.match(text, /ปุ่มตั้งเบอร์รับเงินในแผงหลัก/);
  assert.doesNotMatch(text, /setup_shop|role_shop/);
  assert.equal(validatePayload(payload).ok, true);
  // โหมดจำลองต้องชี้ทางออเดอร์จำลองแทนการโอนจริง
  const testPayload = buildCheckoutPayload({ order, plan, ownerId: OWNER, testMode: true });
  assert.match(payloadText(testPayload), /ออเดอร์จำลอง/);
  assert.match(payloadText(testPayload), /ไม่โอนเงินจริง/);
});

test('ออเดอร์ตะกร้ามีปุ่มหักกระเป๋าเว็บ จ่ายได้แม้ร้านยังไม่ตั้งเบอร์รับเงิน', () => {
  const order = { ref: 'MV-WALLET1', title: 'แพ็ก Pro', price: 39, paidAmount: 0, status: 'pending_payment' };
  const enough = planCheckout({ order, walletPhone: '', walletBalance: 39 });
  assert.equal(enough.configured, false);
  assert.equal(enough.canPayWallet, true);
  const payload = buildCheckoutPayload({ order, plan: enough, ownerId: OWNER });
  const text = payloadText(payload);
  assert.match(text, /wallet_pay/);
  assert.match(text, /หักกระเป๋าเว็บ/);
  assert.match(text, /คงเหลือ/);
  assert.equal(validatePayload(payload).ok, true);

  // ยอดไม่พอ ปุ่มหักกระเป๋าปิดและบอกยอดคงเหลือตรง ๆ
  const short = planCheckout({ order, walletPhone: '', walletBalance: 10 });
  assert.equal(short.canPayWallet, false);
  const shortText = payloadText(buildCheckoutPayload({ order, plan: short, ownerId: OWNER }));
  assert.match(shortText, /ยังไม่พอจ่ายใบนี้/);
});

test('แคตตาล็อกโหมดจำลองมีป้ายและปุ่มออเดอร์จำลอง นอกโหมดไม่มี', () => {
  const products = sellableProducts(rawProducts.slice(0, 2));
  const normal = payloadText(buildCatalogPayload({ products, ownerId: OWNER }));
  assert.doesNotMatch(normal, /test_order/);
  assert.doesNotMatch(normal, /test_panel/);
  const payload = buildCatalogPayload({ products, ownerId: OWNER, testMode: true });
  assert.match(payloadText(payload), /โหมดจำลอง/);
  assert.match(payloadText(payload), /test_order/);
  assert.equal(validatePayload(payload).ok, true);
});

test('แผงออเดอร์จำลองในร้าน: ปุ่มสลิปจำลอง/ตัดสิน/กลับ และเช็กเอาต์มีปุ่มตั้งค่า', () => {
  const waiting = buildTestOrderPayload({
    order: { ref: 'TEST-ABC123', itemTitle: 'ยศ VIP (จำลอง)', price: 59, status: 'awaiting_slip' },
    ownerId: OWNER
  });
  assert.match(payloadText(waiting), /test_slip/);
  assert.match(payloadText(waiting), /ไม่โอนเงินจริง/);
  assert.equal(validatePayload(waiting).ok, true);

  const submitted = buildTestOrderPayload({
    order: { ref: 'TEST-ABC123', itemTitle: 'ยศ VIP (จำลอง)', price: 59, status: 'slip_submitted', slipNote: 'จำลอง' },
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

const shopProducts = sellableProducts([
  { id: 'pro', title: 'แพ็ก Pro', category: 'ai', price: 149, unlimited: true },
  { id: 'card', title: 'เซ็ตการ์ดประกาศ', category: 'digital', price: 69, availableCount: 2 },
  { id: 'svc', title: 'บริการตั้งเซิร์ฟเวอร์', category: 'service', price: 299, availableCount: 1 }
]);

test('แผงเดียวเลือกหมวด: กรองสินค้าตามหมวด มีปุ่มคูปอง รีวิว ถาม AI', () => {
  assert.deepEqual(
    listCatalogCategories(shopProducts).map(c => [c.id, c.count]),
    [['ai', 1], ['digital', 1], ['service', 1]]
  );
  assert.equal(filterProductsByCategory(shopProducts, 'digital').products[0].id, 'card');
  assert.equal(filterProductsByCategory(shopProducts, 'ไม่มีหมวดนี้').category, 'all');

  const payload = buildCatalogPayload({
    products: shopProducts, ownerId: OWNER, category: 'digital',
    coupons: [{ code: 'MEOVV20', labelTh: 'ลด 20%', conditionsTh: 'ขั้นต่ำ ฿100' }],
    reviewSummaries: [{ productId: 'card', productTitle: 'เซ็ตการ์ดประกาศ', totalReviews: 4, averageRating: 4.5, labelTh: '⭐ 4.5 จาก 4 รีวิว' }],
    reviewsOverall: { totalReviews: 4, averageRating: 4.5, labelTh: '⭐ 4.5 จาก 4 รีวิว' }
  });
  assert.equal(validatePayload(payload).ok, true);
  const text = JSON.stringify(payload);
  assert.match(text, /เลือกหมวดสินค้า/);
  assert.match(text, /เซ็ตการ์ดประกาศ/);
  assert.equal(text.includes('แพ็ก Pro'), false);
  assert.match(text, /MEOVV20/);
  assert.match(text, /4\.5 จาก 4 รีวิว/);
  assert.match(text, /ถาม AI ประจำร้าน/);
  assert.match(text, /ใส่คูปอง/);
  assert.match(text, /รีวิวจริง/);
});

test('ตะกร้ากันจำนวนเกินสต็อกจริงทั้งตอนใส่ ตอนแสดง และก่อนจ่าย', () => {
  const carts = createCartStore();
  const card = shopProducts.find(p => p.id === 'card'); // เหลือ 2
  assert.equal(carts.add(GUILD, OWNER, 'card', card).ok, true);
  assert.equal(carts.add(GUILD, OWNER, 'card', card).ok, true);
  const over = carts.add(GUILD, OWNER, 'card', card);
  assert.equal(over.ok, false);
  assert.match(over.error, /เหลือ 2 ชิ้น/);
  assert.equal(carts.totalQty(carts.get(GUILD, OWNER)), 2);

  // สต็อกลดหลังใส่ตะกร้า (คนอื่นซื้อไปก่อน) ต้องจับได้ตอนแสดง/ก่อนจ่าย
  const shrunk = sellableProducts([
    { id: 'card', title: 'เซ็ตการ์ดประกาศ', category: 'digital', price: 69, availableCount: 1 }
  ]);
  const check = validateCartStock(carts.get(GUILD, OWNER), shrunk);
  assert.equal(check.ok, false);
  assert.match(check.error, /เกิน|เหลือ 1/);
  const payload = buildCartPayload({ session: carts.get(GUILD, OWNER), products: shrunk, ownerId: OWNER });
  assert.equal(validatePayload(payload).ok, true);
  const text = JSON.stringify(payload);
  assert.match(text, /เกินสต็อกจริง/);
  assert.match(text, /"disabled":true/);

  // สินค้าไม่จำกัดจำนวนใส่ได้ตามเพดานตะกร้าเดิม
  const pro = shopProducts.find(p => p.id === 'pro');
  assert.equal(carts.add(GUILD, OTHER, 'pro', pro).ok, true);
});

test('ตะกร้าแสดงผลคูปองจากยอดจริง และส่ง couponCode เข้าออเดอร์', () => {
  const carts = createCartStore();
  carts.add(GUILD, OWNER, 'pro', shopProducts[0]);
  carts.setCoupon(GUILD, OWNER, 'meovv20');
  const session = carts.get(GUILD, OWNER);
  const payload = buildCartPayload({
    session, products: shopProducts, ownerId: OWNER,
    couponPreview: { valid: true, code: 'MEOVV20', discountAmount: 29.8, finalPrice: 119.2, originalPrice: 149 }
  });
  const text = JSON.stringify(payload);
  assert.match(text, /MEOVV20/);
  assert.match(text, /จ่าย ฿119\.20|สร้างออเดอร์และจ่าย ฿119\.20/);
  assert.equal(validatePayload(payload).ok, true);

  const input = buildOrderInputFromCart({ session, buyerId: OWNER, buyerName: 'buyer', guildId: GUILD });
  assert.equal(input.couponCode, 'MEOVV20');

  const invalid = buildCartPayload({
    session, products: shopProducts, ownerId: OWNER,
    couponPreview: { valid: false, reason: 'คูปองนี้ใช้ได้เมื่อสั่งซื้อขั้นต่ำ ฿500', discountAmount: 0, finalPrice: 149 }
  });
  assert.match(JSON.stringify(invalid), /ใช้กับตะกร้านี้ไม่ได้/);
  assert.match(JSON.stringify(invalid), /"disabled":true/);
});

test('แผงรีวิว/คำตอบ AI/modal คูปอง-ถาม AI ผูกเจ้าของและไม่เกินเพดาน', () => {
  const reviews = buildReviewsPayload({
    ownerId: OWNER,
    reviewSummaries: [{
      productId: 'card', productTitle: 'เซ็ตการ์ดประกาศ', totalReviews: 2,
      averageRating: 4.5, labelTh: '⭐ 4.5 จาก 2 รีวิว',
      latest: [{ rating: 5, comment: 'ส่งไวมาก', authorLabel: 'ลูกค้า ก***' }]
    }],
    reviewsOverall: { totalReviews: 2, averageRating: 4.5, labelTh: '⭐ 4.5 จาก 2 รีวิว' }
  });
  assert.equal(validatePayload(reviews).ok, true);
  assert.match(JSON.stringify(reviews), /ส่งไวมาก/);

  const empty = buildReviewsPayload({ ownerId: OWNER, reviewSummaries: [] });
  assert.match(JSON.stringify(empty), /ยังไม่มีรีวิวจากผู้ซื้อจริง/);

  const ai = buildAiAnswerPayload({ question: 'ราคาเท่าไหร่', answer: '฿149', ownerId: OWNER });
  assert.equal(validatePayload(ai).ok, true);
  const handoff = buildAiAnswerPayload({
    question: 'คืนเงิน', handoff: true, messageTh: 'ส่งต่อให้ทีมงานแล้ว', ownerId: OWNER
  });
  assert.match(JSON.stringify(handoff), /ส่งต่อให้ทีมงาน/);

  assert.equal(parseCustomId(buildCouponModal({ ownerId: OWNER }).custom_id).action, 'coupon_submit');
  assert.equal(parseCustomId(buildAskAiModal({ ownerId: OWNER }).custom_id).action, 'ask_submit');
});

test('แผงร้านเต็มสุด (แบนเนอร์+จำลอง+หมวด+คูปอง) ยังไม่เกิน 40 components', () => {
  const many = sellableProducts(Array.from({ length: 20 }, (_, i) => ({
    id: `p${i}`, title: `สินค้า ${i}`, category: i % 2 ? 'digital' : 'service',
    price: 50 + i, availableCount: 5, description: 'รายละเอียด '.repeat(10)
  })));
  const payload = buildCatalogPayload({
    products: many, ownerId: OWNER, cartCount: 3, testMode: true,
    bannerUrl: 'https://example.com/banner.png',
    coupons: [{ code: 'MEOVV20', labelTh: 'ลด 20%', conditionsTh: 'ขั้นต่ำ ฿100' }]
  });
  const check = validatePayload(payload);
  assert.equal(check.ok, true, check.errors.join(', '));
  assert.ok(countComponents(payload.components) <= MAX_COMPONENTS);
});

test('แผงร้านยศ 0 รายการบอกสถานะว่าง ปิดปุ่มเติมซองและเมนูเลือกยศ', () => {
  const state = roleShopPanelState({ items: [], hasPhone: true });
  assert.equal(state.empty, true);
  assert.equal(state.canBuy, false);
  assert.match(state.descriptionTh, /ยังไม่มียศเปิดขาย.*0 รายการ/);
  assert.doesNotMatch(state.footerTh, /เลือกยศด้านล่าง/);

  const payload = fixRoleShopPanelPayload({
    embeds: [{
      title: '👑 ร้านค้ายศอัตโนมัติ',
      description: 'เจ้าของเซิร์ฟเวอร์ยังไม่ได้เพิ่มรายการยศที่ขาย',
      footer: { text: 'เลือกยศด้านล่างหรือเติมซองอั่งเปาเพื่อรับยศอัตโนมัติ 24 ชม.' }
    }],
    components: [
      { type: 1, components: [{ type: 3, custom_id: 'meovv_roleshop_pick', options: [] }] },
      { type: 1, components: [
        { type: 2, custom_id: 'meovv_guild_topup', label: 'เติมซอง' },
        { type: 2, custom_id: 'meovv_guild_bal', label: 'เช็กยอด' }
      ] }
    ]
  }, { items: [], hasPhone: true });
  assert.match(payload.embeds[0].description, /ยังไม่มียศเปิดขาย/);
  assert.match(payload.embeds[0].footer.text, /ยังไม่มียศเปิดขาย/);
  const flat = payload.components.flatMap(row => row.components);
  assert.ok(!flat.some(c => c.custom_id === 'meovv_roleshop_pick'));
  assert.equal(flat.find(c => c.custom_id === 'meovv_guild_topup').disabled, true);
  // ปุ่มเช็กยอดยังใช้ได้จริง ไม่ปิดตามไปด้วย
  assert.notEqual(flat.find(c => c.custom_id === 'meovv_guild_bal').disabled, true);

  // มียศแต่ยังไม่ตั้งเบอร์รับเงิน: ซื้อด้วยยอดเงินในเซิร์ฟได้เลย
  // เบอร์ใช้รับซองอย่างเดียว ปิดเฉพาะปุ่มเติมซอง ไม่ปิดเมนูเลือกยศ
  const noPhone = roleShopPanelState({ items: [{ id: 'a' }], hasPhone: false });
  assert.equal(noPhone.canBuy, true);
  assert.equal(noPhone.disableSelect, false);
  assert.equal(noPhone.disableTopup, true);
  assert.match(noPhone.footerTh, /ซื้อด้วยยอดเงินในเซิร์ฟได้เลย/);
  assert.match(noPhone.footerTh, /เติมซองรอเจ้าของตั้งเบอร์รับเงิน/);
  const noPhonePayload = fixRoleShopPanelPayload({
    embeds: [{ title: '👑 ร้านค้ายศอัตโนมัติ', description: 'VIP', footer: { text: 'เดิม' } }],
    components: [
      { type: 1, components: [{ type: 3, custom_id: 'meovv_roleshop_pick', options: [{ label: 'VIP', value: 'a' }] }] },
      { type: 1, components: [
        { type: 2, custom_id: 'meovv_guild_topup', label: 'เติมซอง' },
        { type: 2, custom_id: 'meovv_guild_bal', label: 'เช็กยอด' }
      ] }
    ]
  }, { items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], hasPhone: false });
  const noPhoneFlat = noPhonePayload.components.flatMap(row => row.components);
  assert.ok(noPhoneFlat.some(c => c.custom_id === 'meovv_roleshop_pick'),
    'ไม่มีเบอร์ เมนูเลือกยศต้องยังอยู่ให้ซื้อด้วยยอดเงิน');
  assert.equal(noPhoneFlat.find(c => c.custom_id === 'meovv_guild_topup').disabled, true);
  assert.notEqual(noPhoneFlat.find(c => c.custom_id === 'meovv_guild_bal').disabled, true);
  const ready = roleShopPanelState({ items: [{ id: 'a' }], hasPhone: true });
  assert.equal(ready.canBuy, true);
  assert.equal(ready.disableTopup, false);
});

test('แผงรีเฟรชสถานะว่างค้าง ห้ามลบรายการ 3 รายการออกจากแผงที่มีของจริง', () => {
  const payload = fixRoleShopPanelPayload({
    embeds: [{
      title: '👑 ร้านค้ายศอัตโนมัติ',
      description: [
        '**1. สมาชิก** — <@&555555555555555555>\n　`฿59` · ถาวร',
        '**2. ลูกค้า** — <@&666666666666666666>\n　`฿99` · ถาวร',
        '**3. สมาชิกประจำ** — <@&777777777777777777>\n　`฿149` · ถาวร'
      ].join('\n'),
      footer: { text: 'เลือกยศด้านล่าง' }
    }],
    components: [
      { type: 1, components: [{
        type: 3, custom_id: 'meovv_roleshop_pick',
        options: [
          { label: 'สมาชิก (59฿)', value: 'member59' },
          { label: 'ลูกค้า (99฿)', value: 'customer99' },
          { label: 'สมาชิกประจำ (149฿)', value: 'regular149' }
        ]
      }] },
      { type: 1, components: [
        { type: 2, custom_id: 'meovv_guild_topup', label: 'เติมซอง' },
        { type: 2, custom_id: 'meovv_guild_bal', label: 'เช็กยอด' }
      ] }
    ]
  }, { items: [], hasPhone: false });
  assert.match(payload.embeds[0].description, /สมาชิกประจำ/);
  const flat = payload.components.flatMap(row => row.components);
  assert.ok(flat.some(c => c.custom_id === 'meovv_roleshop_pick'));
});

test('แคตตาล็อกสินค้า 0 รายการไม่บอกให้เลือกสินค้า ปิดตะกร้าและคูปอง', () => {
  const payload = buildCatalogPayload({ products: [], ownerId: OWNER });
  const text = JSON.stringify(payload);
  assert.match(text, /ยังไม่มีสินค้าเปิดขาย/);
  assert.doesNotMatch(text, /เลือกหมวด เลือกสินค้าใส่ตะกร้า/);
  assert.equal(validatePayload(payload).ok, true);
});

test('/stock บอกชัดว่าเป็นสต็อกร้านหลัก ไม่ใช่สต็อกเฉพาะเซิร์ฟเวอร์', () => {
  const payload = fixStockPanelPayload({
    embeds: [{ title: '📦 คลังสต็อก', description: '**1. สินค้า**', footer: { text: 'พร้อมส่ง 1/1' } }],
    components: []
  }, { guildName: 'เซิร์ฟใช้งาน' });
  assert.match(payload.embeds[0].description, /สต็อกร้านหลักของ meovv/);
  assert.match(payload.embeds[0].description, /ไม่ใช่สต็อกเฉพาะเซิร์ฟเวอร์นี้/);
  assert.match(payload.embeds[0].description, /เซิร์ฟใช้งาน/);
  assert.match(payload.embeds[0].footer.text, /สต็อกร้านหลัก/);
  assert.match(MAIN_STOCK_SCOPE_TH, /ใช้ร่วมกันทุกเซิร์ฟเวอร์/);
  // เรียกซ้ำไม่เติมขอบเขตซ้อน
  const again = fixStockPanelPayload(payload, { guildName: 'เซิร์ฟใช้งาน' });
  assert.equal(again.embeds[0].description.split('สต็อกร้านหลักของ meovv').length - 1, 1);
});

test('แท็กดิบ <@ตัวเลข> ในหัวข้อและข้อความฝังห้องการ์ดกลายเป็นชื่อผู้ใช้', () => {
  const id = '123456789012345678';
  assert.deepEqual(rawMentionUserIds(`สวัสดี <@${id}> และ <@!${id}>`), [id]);
  assert.equal(replaceRawUserMentions(`<@${id}> เปิดซองได้ใบหายาก`, { [id]: 'มะลิ' }),
    '@มะลิ เปิดซองได้ใบหายาก');
  assert.equal(replaceRawUserMentions(`<@${id}> เปิดซอง`, {}), '@สมาชิก เปิดซอง');

  const payload = fixMentionPayload({
    content: `<@${id}> มีคนเสนอเทรดการ์ดกับคุณ`,
    embeds: [{
      title: `📣 <@${id}> เปิดซองได้ใบหายาก`,
      description: `**#1** <@${id}> — 100 คะแนน`,
      footer: { text: `โดย <@${id}>` },
      fields: [{ name: 'ผู้ชนะ', value: `<@${id}>` }]
    }]
  }, { [id]: 'มะลิ' });
  assert.doesNotMatch(JSON.stringify(payload.embeds), /<@!?\d{15,22}>/);
  assert.match(payload.embeds[0].title, /@มะลิ/);
  assert.match(payload.embeds[0].description, /@มะลิ/);
  // ข้อความธรรมดาเก็บแท็กไว้เรียกคน พร้อมอนุญาตให้ Discord แสดงชื่อ
  assert.equal(payload.content, `<@${id}> มีคนเสนอเทรดการ์ดกับคุณ`);
  assert.deepEqual(payload.allowedMentions, { users: [id] });

  // เดิมสั่งปิดการแท็กทั้งหมด ต้องเคารพเดิมและแทนด้วยชื่อแทน
  const muted = fixMentionPayload(
    { content: `<@${id}> สวัสดี`, allowedMentions: { parse: [] } },
    { [id]: 'มะลิ' }
  );
  assert.equal(muted.content, '@มะลิ สวัสดี');
});

test('ปุ่มเปลี่ยนหน้าเก็บแค่ทิศ กดจากแผงเก่าเดินจากหน้าปัจจุบัน ไม่ใช้เลขค้าง', () => {
  const products = sellableProducts(rawProducts);
  const payload = buildCatalogPayload({ products, page: 1, ownerId: OWNER });
  const pageButtons = [];
  const walk = node => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    const parsed = parseCustomId(node.custom_id || '');
    if (parsed?.action === 'page') pageButtons.push(parsed.arg);
    walk(node.components || []);
    if (node.accessory) walk(node.accessory);
  };
  walk(payload.components);
  assert.deepEqual(pageButtons, ['prev', 'next'], 'ปุ่มหน้าต้องไม่ฝังเลขหน้าเป้าหมาย');

  // ทิศใหม่: เดินจากหน้าปัจจุบันเสมอ ชนขอบแล้วหยุดที่ขอบ
  assert.equal(resolveCatalogPageArg('next', 0, 5), 1);
  assert.equal(resolveCatalogPageArg('next', 1, 5), 2);
  assert.equal(resolveCatalogPageArg('next', 4, 5), 4);
  assert.equal(resolveCatalogPageArg('prev', 2, 5), 1);
  assert.equal(resolveCatalogPageArg('prev', 0, 5), 0);
  // แผงรุ่นก่อนฝังเลขเป้าหมาย: ตีความเป็นทิศ ไม่กระโดดตามเลขค้าง
  assert.equal(resolveCatalogPageArg('1', 0, 5), 1);
  assert.equal(resolveCatalogPageArg('3', 1, 5), 2, 'เลขค้างสูงกว่า เดินถัดไปแค่หนึ่งหน้า');
  assert.equal(resolveCatalogPageArg('1', 2, 5), 1);
  assert.equal(resolveCatalogPageArg('0', 3, 5), 2, 'เลขค้างต่ำกว่า ถอยแค่หนึ่งหน้า');
  assert.equal(resolveCatalogPageArg('2', 2, 5), 2, 'อยู่หน้านั้นแล้ว แสดงแผงล่าสุดซ้ำ');
  assert.equal(resolveCatalogPageArg('', 2, 5), 2);
  assert.equal(resolveCatalogPageArg('next', 9, 5), 4, 'หน้าปัจจุบันเกินขอบ ตัดเข้าขอบก่อนเดิน');
});

// อาการจริง: แท็กดิบหลุดในแผงปุ่มแบบใหม่ เพราะตัวแก้เดินแค่ embeds
test('แท็กดิบใน components แผงปุ่มแบบใหม่กลายเป็นชื่อทุกชั้น', () => {
  const id = '123456789012345678';
  const payload = fixMentionPayload({
    components: [{ type: 17, components: [
      { type: 10, content: `ของขวัญให้ <@${id}>` },
      { type: 1, components: [{ type: 2, label: `ดูของ <@${id}>`, custom_id: 'x' }] },
      { type: 1, components: [{ type: 3, placeholder: `เลือก <@${id}>`, options: [{ label: `<@${id}>`, value: '1', description: `โดย <@${id}>` }] }] }
    ] }]
  }, { [id]: 'มะลิ' });
  assert.doesNotMatch(JSON.stringify(payload.components), /<@!?\d{15,22}>/);
  assert.match(JSON.stringify(payload.components), /@มะลิ/);
});

test('รูปหัวแผงร้านลิงก์แบรนด์รุ่นเก่าตกไปแบนเนอร์เมืองลอยฟ้า ไม่โชว์กรอบพัง', () => {
  const payload = buildCatalogPayload({
    products: sellableProducts(rawProducts), page: 0, ownerId: OWNER,
    bannerUrl: 'https://meovvverse.ai.studio/brand/meovv-cover.gif'
  });
  const text = JSON.stringify(payload);
  assert.match(text, /2797789/);
  assert.doesNotMatch(text, /notoemoji/);
  assert.ok(!text.includes('meovv-cover.gif'));
  assert.equal(validatePayload(payload).ok, true, validatePayload(payload).errors.join(','));
  const svgPayload = buildCatalogPayload({
    products: sellableProducts(rawProducts), page: 0, ownerId: OWNER,
    bannerUrl: 'https://meovvverse.ai.studio/banner/home-mascot.svg'
  });
  assert.match(JSON.stringify(svgPayload), /2797789/);
});

test('แผงเหลือหลักฐานชิ้นเดียว รายการหรือเมนู ห้ามแก้เป็นว่างทับ', () => {
  const descOnly = fixRoleShopPanelPayload({
    embeds: [{
      title: '👑 ร้านค้ายศอัตโนมัติ',
      description: '**1. สมาชิก** — <@&555555555555555555>\n　`฿59` · ถาวร',
      footer: { text: 'เลือกยศด้านล่าง' }
    }],
    components: [{ type: 1, components: [
      { type: 2, custom_id: 'meovv_guild_topup', label: 'เติมซอง' }
    ] }]
  }, { items: [], hasPhone: false });
  assert.match(descOnly.embeds[0].description, /สมาชิก/);
  const menuOnly = fixRoleShopPanelPayload({
    embeds: [{
      title: '👑 ร้านค้ายศอัตโนมัติ',
      description: 'ตอนนี้ยังไม่มียศเปิดขาย (0 รายการ)',
      footer: { text: 'ยังไม่มียศเปิดขาย' }
    }],
    components: [{ type: 1, components: [{
      type: 3, custom_id: 'meovv_roleshop_pick',
      options: [{ label: 'สมาชิก (59฿)', value: 'member59' }]
    }] }]
  }, { items: [], hasPhone: false });
  assert.ok(menuOnly.components.flatMap(r => r.components)
    .some(c => c.custom_id === 'meovv_roleshop_pick'));
  // รายการค้างราคาเป็นศูนย์ไม่ทำให้แผงดูมีของขาย
  assert.equal(roleShopPanelState({
    items: [{ id: 'a', roleId: '555555555555555555', title: 'สมาชิก', price: 0 }],
    hasPhone: true
  }).empty, true);
});

test('หน้าร้าน Discord หน้าแรกต้องเห็นแพ็ก AI 199 และชุดใหญ่ 499 เสมอ', () => {
  // สินค้าที่แอดมินเพิ่มเอง (เซ็ตพรอมต์/เครดิต) ได้ลำดับหน้าสุดจากฐานข้อมูล
  // แพ็กตั้งต้นอยู่ท้ายสุด ถ้าเรียงตามฐานตรง ๆ หน้าแรก (5 รายการ) จะไม่เห็น
  // แพ็ก 199/499 เลย ลูกค้านึกว่าร้านไม่มีแพ็กขาย
  const raw = [
    { id: 'prompt_set', title: 'เซ็ตพรอมต์', category: 'digital', price: 59, unlimited: true },
    { id: 'credit_pack', title: 'เครดิต', category: 'digital', price: 100, unlimited: true },
    { id: 'plan_pro_30d', title: 'Pro', category: 'plan', price: 149, unlimited: true },
    { id: 'plan_studio_30d', title: 'Studio', category: 'plan', price: 399, unlimited: true },
    { id: 'nitro_promo_pack', title: 'ชุดโค้ดตกแต่ง', category: 'digital', price: 39, unlimited: false, availableCount: 3 },
    { id: 'studio_card_set', title: 'เซ็ตการ์ดประกาศ', category: 'service', price: 69, unlimited: true },
    { id: 'server_pro_bundle', title: 'จัดเซิร์ฟเวอร์ Pro', category: 'service', price: 99, unlimited: true },
    { id: 'ai_starter_50k', title: 'แพ็ก AI Starter', category: 'ai', price: 79, unlimited: true },
    { id: 'ai_pro_250k', title: 'แพ็ก AI Pro', category: 'ai', price: 199, unlimited: true },
    { id: 'ai_ultra_1m', title: 'ชุดใหญ่', category: 'ai', price: 499, unlimited: true }
  ];
  const products = sellableProducts(raw);
  const firstPage = paginateCatalog(products, 0).items.map(p => p.id);
  assert.ok(firstPage.includes('ai_pro_250k'), `หน้าแรกต้องมีแพ็ก 199 เห็น: ${firstPage}`);
  assert.ok(firstPage.includes('ai_ultra_1m'), `หน้าแรกต้องมีชุดใหญ่ 499 เห็น: ${firstPage}`);
  // ของเดิมทุกชิ้นยังอยู่ครบ ไม่หาย ไม่ซ้ำ
  assert.deepEqual([...products.map(p => p.id)].sort(), raw.map(p => p.id).sort());
  const payload = buildCatalogPayload({ products, page: 0, ownerId: '111111111111111111' });
  const text = JSON.stringify(payload);
  assert.match(text, /฿199/);
  assert.match(text, /฿499/);
  assert.equal(validatePayload(payload).ok, true);
});

test('แจ้งเตือนออเดอร์ต้องลงห้องแจ้งเตือนที่ตั้งไว้ประจำเซิร์ฟก่อนห้องรวมเก่า', async () => {
  const { resolveOrderNotifyChannelId } = await import('./discordStoreV2.js');
  const guildLog = '222222222222222222';
  const rulesRoom = '333333333333333333';
  // เซิร์ฟตั้งห้องแจ้งเตือนไว้แล้ว ห้องรวมเก่า (ที่อาจชี้ห้องกฎกติกา) ห้ามชนะ
  assert.equal(resolveOrderNotifyChannelId({
    guildSettings: { paymentLogChannelId: guildLog },
    globalChannelId: rulesRoom
  }), guildLog);
  assert.equal(resolveOrderNotifyChannelId({
    guildSettings: { adminAlertChannelId: guildLog },
    globalChannelId: rulesRoom
  }), guildLog);
  assert.equal(resolveOrderNotifyChannelId({
    guildSettings: { setupRoomIds: { alerts: guildLog } },
    globalChannelId: rulesRoom
  }), guildLog);
  // เซิร์ฟไม่ได้ตั้งไว้ ค่อยใช้ห้องรวมของร้านหลัก
  assert.equal(resolveOrderNotifyChannelId({
    guildSettings: {}, globalChannelId: rulesRoom
  }), rulesRoom);
  assert.equal(resolveOrderNotifyChannelId({ guildSettings: null, globalChannelId: '' }), '');
  // ค่าเสีย/ไม่ใช่เลขห้องต้องไม่ถูกหยิบไปส่งมั่ว
  assert.equal(resolveOrderNotifyChannelId({
    guildSettings: { paymentLogChannelId: 'ห้องกฎ' }, globalChannelId: rulesRoom
  }), rulesRoom);
});


// ---------- เซิร์ฟปลายทางในตะกร้า ----------
const MAIN_GUILD = '888888888888888888';
const OTHER_GUILD = '777777777777777777';
const guildBoundProducts = sellableProducts([
  { id: 'ai_pro_250k', title: 'แพ็ก AI Pro', category: 'ai', price: 199, unlimited: true },
  { id: 'ai_ultra_1m', title: 'ชุดใหญ่', category: 'ai', price: 499, unlimited: true },
  { id: 'studio_card_set', title: 'เซ็ตการ์ดประกาศ', category: 'service', price: 69, unlimited: true },
  { id: 'vip_role', title: 'ยศ VIP', category: 'vip', price: 99, unlimited: true, roleId: '444444444444444444' },
  { id: 'key_plain', title: 'คีย์ทั่วไป', category: 'digital', price: 49, unlimited: true }
]);
const guildOptionsFixture = [
  { id: MAIN_GUILD, name: 'เซิร์ฟหลักของร้าน', isMain: true },
  { id: GUILD, name: 'เซิร์ฟที่กดซื้อ', isCurrent: true },
  { id: OTHER_GUILD, name: 'เซิร์ฟของลูกค้า' }
];

test('สินค้าผูกเซิร์ฟ: แพ็ก 199/499 งานบริการ และสินค้าผูกยศ ต้องเลือกปลายทาง', () => {
  const byId = Object.fromEntries(guildBoundProducts.map(p => [p.id, p]));
  assert.equal(isGuildBoundProduct(byId.ai_pro_250k), true);
  assert.equal(isGuildBoundProduct(byId.ai_ultra_1m), true);
  assert.equal(isGuildBoundProduct(byId.studio_card_set), true);
  assert.equal(isGuildBoundProduct(byId.vip_role), true);
  assert.equal(isGuildBoundProduct(byId.key_plain), false);
});

test('ตะกร้าตั้งเซิร์ฟหลักไว้ก่อน เปลี่ยนได้ ไม่เลือกสร้างออเดอร์ไม่ได้', () => {
  const carts = createCartStore();
  carts.add(GUILD, OWNER, 'ai_pro_250k', guildBoundProducts[0]);
  const session = carts.get(GUILD, OWNER);
  const ctx = { session, products: guildBoundProducts, guildOptions: guildOptionsFixture, mainGuildId: MAIN_GUILD, currentGuildId: GUILD };

  const byDefault = validateCartTargetGuild(ctx);
  assert.equal(byDefault.ok, true);
  assert.equal(byDefault.targetGuildId, MAIN_GUILD);
  assert.equal(byDefault.source, 'main_default');

  const payload = buildCartPayload({ session, products: guildBoundProducts, ownerId: OWNER, guildOptions: guildOptionsFixture, mainGuildId: MAIN_GUILD, currentGuildId: GUILD });
  const text = JSON.stringify(payload);
  assert.match(text, /เซิร์ฟที่จะเปิดสิทธิ์/);
  assert.match(text, /target_guild/);
  assert.match(text, /ใส่รหัสเซิร์ฟเอง/);
  assert.equal(validatePayload(payload).ok, true);

  carts.setTargetGuild(GUILD, OWNER, OTHER_GUILD, 'เซิร์ฟของลูกค้า');
  const changed = validateCartTargetGuild(ctx);
  assert.equal(changed.targetGuildId, OTHER_GUILD);
  assert.equal(changed.source, 'chosen');

  // ไม่มีเซิร์ฟหลักและยังไม่เลือกเอง = ประตูปิด ปุ่มสร้างออเดอร์ปิด
  const carts2 = createCartStore();
  carts2.add(GUILD, OWNER, 'ai_ultra_1m', guildBoundProducts[1]);
  const noChoice = validateCartTargetGuild({
    session: carts2.get(GUILD, OWNER), products: guildBoundProducts,
    guildOptions: [{ id: GUILD, name: 'เซิร์ฟที่กดซื้อ', isCurrent: true }], currentGuildId: GUILD
  });
  assert.equal(noChoice.ok, false);
  assert.match(noChoice.error, /เลือกเซิร์ฟ/);
  const blockedPayload = buildCartPayload({
    session: carts2.get(GUILD, OWNER), products: guildBoundProducts, ownerId: OWNER,
    guildOptions: [{ id: GUILD, name: 'เซิร์ฟที่กดซื้อ', isCurrent: true }], currentGuildId: GUILD
  });
  assert.match(JSON.stringify(blockedPayload), /ยังไม่ได้เลือกเซิร์ฟ/);
  assert.match(JSON.stringify(blockedPayload), /"disabled":true/);

  // เลือกไว้แล้วแต่บอทเข้าเซิร์ฟนั้นไม่ได้อีก ห้ามแอบสลับไปเซิร์ฟหลักแทน
  carts.setTargetGuild(GUILD, OWNER, OTHER_GUILD, 'เซิร์ฟของลูกค้า');
  const stale = validateCartTargetGuild({
    session, products: guildBoundProducts,
    guildOptions: guildOptionsFixture.filter(o => o.id !== OTHER_GUILD),
    mainGuildId: MAIN_GUILD, currentGuildId: GUILD
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.source, 'stale');
});

test('ตะกร้าเต็มสุดพร้อมตัวเลือกเซิร์ฟยังไม่เกิน 40 components', () => {
  const many = sellableProducts(Array.from({ length: 8 }, (_, i) => ({
    id: i === 0 ? 'ai_pro_250k' : `bound_${i}`, title: `สินค้าผูกเซิร์ฟ ${i}`,
    category: 'ai', price: 199, unlimited: true, roleId: '444444444444444444'
  })));
  for (const withGift of [false, true]) {
    const carts = createCartStore();
    many.forEach(p => carts.add(GUILD, OWNER, p.id, p));
    if (withGift) carts.setGift(GUILD, OWNER, FRIEND);
    carts.setCoupon(GUILD, OWNER, 'MEOVV20');
    const payload = buildCartPayload({
      session: carts.get(GUILD, OWNER), products: many, ownerId: OWNER,
      guildOptions: guildOptionsFixture, mainGuildId: MAIN_GUILD, currentGuildId: GUILD
    });
    const check = validatePayload(payload);
    assert.equal(check.ok, true, check.errors.join(','));
    assert.ok(check.count <= MAX_COMPONENTS, `gift=${withGift} count ${check.count}`);
  }
});

test('ออเดอร์บันทึกเซิร์ฟปลายทางที่เลือก ไม่ใช้เซิร์ฟที่กดซื้อแทน', () => {
  const carts = createCartStore();
  carts.add(GUILD, OWNER, 'ai_ultra_1m', guildBoundProducts[1]);
  const session = carts.get(GUILD, OWNER);
  assert.throws(
    () => buildOrderInputFromCart({ session, buyerId: OWNER, buyerName: 'buyer', guildId: GUILD, needsTargetGuild: true }),
    /เลือกเซิร์ฟ/);
  carts.setTargetGuild(GUILD, OWNER, OTHER_GUILD, 'เซิร์ฟของลูกค้า');
  const input = buildOrderInputFromCart({
    session, buyerId: OWNER, buyerName: 'buyer', guildId: GUILD,
    targetGuildId: OTHER_GUILD, needsTargetGuild: true,
    idempotencyKey: 'dsv2-123456789012345678'
  });
  assert.equal(input.guildId, OTHER_GUILD);
  assert.equal(input.targetGuildId, OTHER_GUILD);
  assert.match(input.note, new RegExp(`เซิร์ฟเวอร์ที่จะเปิดสิทธิ์: ${OTHER_GUILD}`));
  assert.equal(input.idempotencyKey, 'dsv2-123456789012345678');
  assert.equal(destinationGuildIdForOrder({ guildId: input.guildId, note: input.note }), OTHER_GUILD);

  // สินค้าไม่ผูกเซิร์ฟใช้เซิร์ฟที่กดซื้อเดิม ไม่ถูกปลายทางเก่าดึงไป
  const carts2 = createCartStore();
  carts2.add(GUILD, OWNER, 'key_plain', guildBoundProducts[4]);
  carts2.setTargetGuild(GUILD, OWNER, OTHER_GUILD, 'เซิร์ฟของลูกค้า');
  const plain = buildOrderInputFromCart({
    session: carts2.get(GUILD, OWNER), buyerId: OWNER, buyerName: 'buyer',
    guildId: GUILD, needsTargetGuild: false
  });
  assert.equal(plain.guildId, GUILD);
  assert.equal(plain.targetGuildId, '');
});

test('ใบผูกเซิร์ฟไม่ระบุปลายทาง จ่ายไม่ได้ทุกช่องทางและมีตัวเลือกให้เลือกก่อน', () => {
  const order = {
    ref: 'MV-GUILD1', title: 'แพ็ก AI Pro', price: 199, paidAmount: 0,
    status: 'pending_payment', productId: 'ai_pro_250k',
    items: [{ productId: 'ai_pro_250k', category: 'ai' }], guildId: '', note: ''
  };
  assert.equal(validateOrderTargetGuild(order).ok, false);
  const plan = planCheckout({ order, walletPhone: '0812345678', walletBalance: 500 });
  assert.equal(plan.guildGateOk, false);
  assert.equal(plan.canPayWallet, false);
  const payload = buildCheckoutPayload({
    order, plan, ownerId: OWNER,
    guildOptions: guildOptionsFixture, mainGuildId: MAIN_GUILD, currentGuildId: GUILD
  });
  const text = JSON.stringify(payload);
  assert.match(text, /ยังไม่ได้เลือกเซิร์ฟ/);
  assert.match(text, /order_guild/);
  assert.match(text, /ใส่รหัสเซิร์ฟเอง/);
  assert.equal(validatePayload(payload).ok, true);
  const disabledCount = (text.match(/"disabled":true/g) || []).length;
  assert.ok(disabledCount >= 3, `ปุ่มจ่ายต้องปิดครบ เห็น ${disabledCount}`);

  const chosen = { ...order, guildId: OTHER_GUILD };
  assert.equal(validateOrderTargetGuild(chosen).ok, true);
  assert.equal(planCheckout({ order: chosen, walletPhone: '0812345678', walletBalance: 500 }).canPayWallet, true);
  const statusText = JSON.stringify(buildOrderStatusPayload({
    order: chosen, viewerId: OWNER, targetGuildName: 'เซิร์ฟของลูกค้า', mainGuildId: MAIN_GUILD
  }));
  assert.match(statusText, /เซิร์ฟของลูกค้า/);
});

test('ปุ่มเลือกเซิร์ฟผูกเจ้าของตะกร้า คนอื่นกดแทนไม่ได้', () => {
  for (const action of ['target_guild', 'target_guild_manual', 'order_guild', 'order_guild_manual']) {
    const id = encodeCustomId(action, OWNER, 'MV-GUILD1');
    assert.equal(isOwnerAction(id, OWNER), true, action);
    assert.equal(isOwnerAction(id, OTHER), false, action);
  }
  assert.equal(parseCustomId(buildTargetGuildModal({ ownerId: OWNER }).custom_id).action, 'target_guild_submit');
  assert.equal(parseCustomId(buildTargetGuildModal({ ownerId: OWNER, ref: 'MV-GUILD1' }).custom_id).action, 'order_guild_submit');
});

test('สมุดบัญชียศแยกตามเซิร์ฟปลายทาง ให้ผิดเซิร์ฟมาก่อนยังให้ซ้ำในเซิร์ฟที่เลือกได้', async () => {
  const ledger = createMemoryLedger();
  const grantedIn = [];
  const order = {
    ref: 'MV-GUILD2', status: 'paid', paidAmount: 199, price: 199,
    discordUserId: OWNER, roleId: '444444444444444444', items: [], deliveredItem: null
  };
  const depsFor = guildId => ({
    order, ledger, guildId,
    getRole: async id => ({ id, name: 'VIP', managed: false, permissions: { bitfield: 0n } }),
    grantRole: async () => { grantedIn.push(guildId); },
    deliver: async () => {}
  });
  await fulfillPaidOrder(depsFor(GUILD));
  await fulfillPaidOrder(depsFor(OTHER_GUILD));
  const again = await fulfillPaidOrder(depsFor(OTHER_GUILD));
  assert.deepEqual(grantedIn, [GUILD, OTHER_GUILD]);
  assert.equal(again.duplicate, true);
});
