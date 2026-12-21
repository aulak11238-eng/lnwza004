import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  chunkText,
  createAiSupport,
  isMoneyTopicQuestion,
  seedSupportKnowledge,
  answerTextFromChunk,
  tokenize,
  answerShopQuestion,
  answerBasicShopQuestion,
  isMoneyCaseQuestion,
  isShopCatalogQuestion
} from './aiSupport.js';

const GUILD = '111111111111111111';

function freshSupport(opts = {}) {
  return createAiSupport(new DatabaseSync(':memory:'), opts);
}

test('ingest: แบ่ง chunk เก็บแหล่ง กันว่าง/ซ้ำ/ใหญ่เกิน/ชนิดผิด', () => {
  const support = freshSupport();
  const longText = Array.from({ length: 30 }, (_, i) =>
    `หัวข้อที่ ${i} ร้านเปิดทุกวัน เวลาทำการเก้าโมงถึงสามทุ่ม ทีมงานตอบในตั๋วเท่านั้น`).join('\n\n');
  const ingested = support.ingestKnowledge({
    guildId: GUILD, sourceType: 'pdf', title: 'คู่มือร้าน', text: longText
  });
  assert.equal(ingested.ok, true);
  assert.ok(ingested.chunkCount > 1);

  const duplicate = support.ingestKnowledge({
    guildId: GUILD, sourceType: 'web', title: 'สำเนา', text: longText
  });
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.sourceId, ingested.sourceId);

  assert.equal(support.ingestKnowledge({ guildId: GUILD, sourceType: 'manual', text: '   ' }).code, 'text_empty');
  assert.equal(support.ingestKnowledge({ guildId: GUILD, sourceType: 'exe', text: 'x' }).code, 'source_type_invalid');
  assert.equal(support.ingestKnowledge({ guildId: GUILD, sourceType: 'web', url: 'javascript:alert(1)', text: 'เนื้อหา' }).code, 'url_invalid');
  assert.equal(support.ingestKnowledge({ guildId: GUILD, sourceType: 'manual', text: 'ก'.repeat(200001) }).code, 'text_too_large');
  assert.equal(support.ingestKnowledge({ sourceType: 'manual', text: 'เนื้อหา' }).code, 'guild_required');

  const listed = support.listSources({ guildId: GUILD });
  assert.equal(listed.sources.length, 1);
  assert.equal(listed.sources[0].sourceType, 'pdf');
  assert.equal(support.removeSource({ guildId: GUILD, sourceId: ingested.sourceId }).ok, true);
  assert.equal(support.listSources({ guildId: GUILD }).sources.length, 0);
});

test('chunkText/tokenize: ไทยตัดคำได้ chunk ไม่เกินเพดาน', () => {
  const tokens = tokenize('ร้านเปิดกี่โมงครับ opening hours');
  assert.ok(tokens.includes('ร้าน'));
  assert.ok(tokens.includes('เปิด'));
  assert.ok(tokens.includes('opening'));
  assert.ok(!tokens.includes('ครับ'));
  const chunks = chunkText('ก'.repeat(2500));
  assert.ok(chunks.length >= 3);
  assert.ok(chunks.every(c => c.length <= 1000));
  assert.deepEqual(chunkText('  '), []);
});

test('ask: มั่นใจพอตอบจาก chunk พร้อม citations ต่ำกว่าเกณฑ์ handoff + เข้าคิว', async () => {
  const support = freshSupport();
  support.ingestKnowledge({
    guildId: GUILD, sourceType: 'manual', title: 'เวลาทำการ',
    text: 'ร้านเปิดทุกวัน เวลาทำการ 09:00 ถึง 21:00 น. ทีมงานตอบตั๋วตามคิว'
  });
  support.ingestKnowledge({
    guildId: GUILD, sourceType: 'web', title: 'วิธีรับของ', url: 'https://example.com/help',
    text: 'หลังซื้อสำเร็จ รับสินค้าได้ที่หน้าใบเสร็จ กดปุ่มรับของแล้วคัดลอกรหัสไปใช้'
  });

  const answered = await support.ask({ guildId: GUILD, question: 'ร้านเปิดกี่โมง เวลาทำการ' });
  assert.equal(answered.answered, true);
  assert.equal(answered.handoff, false);
  assert.ok(answered.confidence >= 0.55);
  assert.match(answered.answer, /\[แหล่ง: เวลาทำการ\]/);
  assert.equal(answered.citations[0].title, 'เวลาทำการ');

  const unknown = await support.ask({ guildId: GUILD, question: 'เลี้ยงแมวพันธุ์ไหนดีสำหรับคอนโด' });
  assert.equal(unknown.answered, false);
  assert.equal(unknown.handoff, true);
  assert.ok(unknown.unansweredId > 0);
  assert.match(unknown.messageTh, /เมี้ยว/);

  // ถามซ้ำคำเดิม: ไม่สร้างคิวซ้ำ นับ askedCount แทน
  const again = await support.ask({ guildId: GUILD, question: 'เลี้ยงแมวพันธุ์ไหนดีสำหรับคอนโด' });
  assert.equal(again.unansweredId, unknown.unansweredId);
  assert.equal(again.askedCount, 2);
  const queue = support.listUnanswered({ guildId: GUILD });
  assert.equal(queue.items.length, 1);
  assert.equal(queue.items[0].askedCount, 2);
});

test('ask: เคสเงินของตัวเอง handoff เสมอ ไม่เรียก LLM แต่บอกเงื่อนไขให้ก่อน', async () => {
  let routerCalls = 0;
  const router = {
    call: async () => { routerCalls += 1; return { ok: true, content: 'ตอบเองเลย', provider: 'fake' }; }
  };
  const support = freshSupport({ router });
  support.ingestKnowledge({
    guildId: GUILD, sourceType: 'manual', title: 'นโยบายคืนเงิน',
    text: 'คืนเงินได้ภายในเจ็ดวัน ส่งสลิปให้ทีมงานตรวจ โอนเงินคืนเข้าบัญชีเดิม'
  });
  for (const question of [
    'ขอคืนเงินหน่อยครับ',
    'สลิปผ่านไหม โอนเงินแล้ว',
    'เงินไม่เข้า เติมเงินไปแล้ว'
  ]) {
    const result = await support.ask({ guildId: GUILD, question });
    assert.equal(result.handoff, true, question);
    assert.equal(result.reason, 'money_topic', question);
    assert.equal(result.answer, '');
    // ไม่ทิ้งผู้ใช้ว่าง ๆ บอกเงื่อนไขและขั้นต่อไปให้ก่อนส่งต่อ
    assert.match(result.messageTh, /เปิดตั๋วพร้อมเลขออเดอร์/, question);
  }
  assert.equal(routerCalls, 0);
  assert.equal(isMoneyTopicQuestion('ราคาแพ็กโปรเท่าไหร่'), false);
  assert.equal(isMoneyTopicQuestion('เวลาทำการร้าน'), false);
});

test('answerUnanswered: คำตอบเจ้าของกลายเป็น knowledge ปิดคิว ตอบเองครั้งหน้า', async () => {
  const support = freshSupport();
  const handoff = await support.ask({ guildId: GUILD, question: 'เปลี่ยนชื่อในเกมทำยังไง' });
  assert.equal(handoff.handoff, true);

  const done = support.answerUnanswered({
    unansweredId: handoff.unansweredId,
    answer: 'เปลี่ยนชื่อในเกมได้ที่เมนูตั้งค่าโปรไฟล์ กดไอคอนดินสอข้างชื่อ แล้วบันทึก',
    answeredBy: '222222222222222222'
  });
  assert.equal(done.ok, true);
  assert.ok(done.sourceId > 0);
  assert.equal(support.listUnanswered({ guildId: GUILD }).items.length, 0);
  assert.equal(support.answerUnanswered({ unansweredId: handoff.unansweredId, answer: 'ซ้ำ' }).code, 'already_answered');
  assert.equal(support.answerUnanswered({ unansweredId: 9999, answer: 'x' }).code, 'unanswered_not_found');

  const answered = await support.ask({ guildId: GUILD, question: 'เปลี่ยนชื่อในเกมทำยังไง' });
  assert.equal(answered.answered, true);
  assert.match(answered.answer, /ตั้งค่าโปรไฟล์/);
  assert.match(answered.answer, /\[แหล่ง: คำตอบทีมงาน/);
});

test('ask: router เรียบเรียงจาก chunk ได้ แต่พังแล้ว fallback extractive', async () => {
  const support = freshSupport({
    router: { call: async () => ({ ok: true, content: 'ร้านเปิด 09:00-21:00 ค่ะ', provider: 'fake' }) }
  });
  support.ingestKnowledge({
    guildId: GUILD, sourceType: 'manual', title: 'เวลาทำการ',
    text: 'ร้านเปิดทุกวัน เวลาทำการ 09:00 ถึง 21:00 น.'
  });
  const llm = await support.ask({ guildId: GUILD, question: 'ร้านเปิดกี่โมง เวลาทำการ' });
  assert.equal(llm.usedLlm, true);
  assert.match(llm.answer, /\[แหล่ง: เวลาทำการ\]/);

  const broken = freshSupport({ router: { call: async () => { throw new Error('down'); } } });
  broken.ingestKnowledge({
    guildId: GUILD, sourceType: 'manual', title: 'เวลาทำการ',
    text: 'ร้านเปิดทุกวัน เวลาทำการ 09:00 ถึง 21:00 น.'
  });
  const fallback = await broken.ask({ guildId: GUILD, question: 'ร้านเปิดกี่โมง เวลาทำการ' });
  assert.equal(fallback.answered, true);
  assert.equal(fallback.usedLlm, false);
});

test('stats: อัตราตอบได้/ส่งต่อ + แยกเซิร์ฟเวอร์ไม่ปนกัน', async () => {
  const support = freshSupport();
  support.ingestKnowledge({
    guildId: GUILD, sourceType: 'discord', title: 'กฎเซิร์ฟ',
    text: 'กฎเซิร์ฟเวอร์ ห้ามสแปม ห้ามส่งลิงก์เชิญ เคารพสมาชิกทุกคน'
  });
  await support.ask({ guildId: GUILD, question: 'กฎเซิร์ฟเวอร์ห้ามสแปมไหม' });
  await support.ask({ guildId: GUILD, question: 'ขอคืนเงิน' });
  await support.ask({ guildId: GUILD, question: 'ดาวอังคารมีแมวไหม' });
  const stats = support.stats({ guildId: GUILD });
  assert.equal(stats.sources, 1);
  assert.equal(stats.totalAsks, 3);
  assert.equal(stats.answered, 1);
  assert.equal(stats.handoffs, 2);
  assert.equal(stats.handoffByReason.money_topic, 1);
  assert.ok(Math.abs(stats.answerRate - 1 / 3) < 0.001);
  assert.equal(stats.unansweredOpen, 2);

  // อีกเซิร์ฟไม่มีความรู้ของเซิร์ฟนี้
  const other = await support.ask({ guildId: '333333333333333333', question: 'กฎเซิร์ฟเวอร์ห้ามสแปมไหม' });
  assert.equal(other.handoff, true);
  assert.equal(other.reason, 'no_knowledge');
});


test('ชุดคำถามพื้นฐาน: ถามราคา Pro และเงื่อนไขคืนเงินตอบเองพร้อมแหล่งอ้างอิง', async () => {
  const support = freshSupport();
  assert.ok(seedSupportKnowledge(support) > 0);
  assert.equal(seedSupportKnowledge(support), 0); // ใส่ซ้ำไม่เพิ่มของซ้ำ
  for (const question of ['ราคา Pro เท่าไหร่', 'แพ็ก Pro ราคาเท่าไหร่', 'ราคาแพ็กเกจ Studio ต่อเดือนเท่าไหร่ครับ']) {
    const result = await support.ask({ guildId: 'meovvverse', question });
    assert.equal(result.answered, true, question);
    assert.match(result.answer, /149 บาท/);
    assert.ok(result.citations.length > 0);
    assert.ok(result.citations[0].url.startsWith('https://meovvverse.ai.studio'));
  }
  const refund = await support.ask({ guildId: 'meovvverse', question: 'ขอคืนเงินได้ไหม' });
  assert.equal(refund.answered, true);
  assert.equal(refund.handoff, false);
  assert.match(refund.answer, /7 วัน/);
});

test('คำตอบสำเร็จรูป: ไม่หลุด "คำถาม:/คำตอบ:" และไม่เรียก AI ให้รอ', async () => {
  assert.equal(answerTextFromChunk('คำถาม: ราคาเท่าไหร่ คำตอบ: 149 บาท'), '149 บาท');
  assert.equal(answerTextFromChunk('ร้านเปิดทุกวัน'), 'ร้านเปิดทุกวัน');

  let llmCalls = 0;
  const support = freshSupport({
    router: { call: async () => { llmCalls += 1; return { ok: true, content: 'เรียบเรียงแล้ว' }; } }
  });
  seedSupportKnowledge(support);
  const result = await support.ask({ guildId: 'meovvverse', question: 'ราคาแพ็ก Pro เท่าไหร่' });
  assert.equal(result.answered, true);
  assert.match(result.answer, /149 บาท/);
  assert.doesNotMatch(result.answer, /คำถาม:|คำตอบ:/);
  assert.equal(result.usedLlm, false);
  assert.equal(llmCalls, 0);
});

const SHOP_CATALOG = [
  { id: 'pro', title: 'แพ็ก Pro รายเดือน', category: 'ai', price: 149, unlimited: true, description: 'กดปุ่มเปิดแพ็กในแผงร้าน สิทธิ์เข้าอัตโนมัติหลังจ่ายยืนยัน', warrantyDays: 30 },
  { id: 'card', title: 'เซ็ตการ์ดประกาศ', category: 'digital', price: 69, availableCount: 2, description: '' },
  { id: 'nitro-x', title: 'ของต้องห้าม', category: 'nitro', price: 99, availableCount: 9 }
];

test('AI ประจำร้านตอบราคา/สต็อก/วิธีใช้จากแค็ตตาล็อกจริงเท่านั้น', () => {
  const price = answerShopQuestion({ question: 'แพ็ก Pro รายเดือน ราคาเท่าไหร่', products: SHOP_CATALOG });
  assert.equal(price.answered, true);
  assert.match(price.answer, /฿149/);
  assert.deepEqual(price.productIds, ['pro']);

  const stock = answerShopQuestion({ question: 'เซ็ตการ์ดประกาศ เหลือกี่ชิ้น', products: SHOP_CATALOG });
  assert.match(stock.answer, /เหลือ 2 ชิ้น/);

  const usage = answerShopQuestion({ question: 'แพ็ก Pro รายเดือน ใช้ยังไง', products: SHOP_CATALOG });
  assert.match(usage.answer, /กดปุ่มเปิดแพ็ก/);

  // แค็ตตาล็อกไม่ได้เขียนวิธีใช้ไว้ ต้องส่งต่อคน ไม่เดาขั้นตอน
  const noUsage = answerShopQuestion({ question: 'เซ็ตการ์ดประกาศ ใช้ยังไง', products: SHOP_CATALOG });
  assert.equal(noUsage.handoff, true);
  assert.equal(noUsage.reason, 'no_usage_info');

  // ราคาเปลี่ยนในแค็ตตาล็อก คำตอบต้องเปลี่ยนตาม ไม่ใช้ตัวเลขเก่า
  const changed = answerShopQuestion({
    question: 'แพ็ก Pro รายเดือน ราคาเท่าไหร่',
    products: [{ ...SHOP_CATALOG[0], price: 199 }]
  });
  assert.match(changed.answer, /฿199/);
  assert.equal(changed.answer.includes('149'), false);

  // หมวดต้องห้ามไม่โผล่ในคำตอบ
  const list = answerShopQuestion({ question: 'มีอะไรขายบ้าง', products: SHOP_CATALOG });
  assert.equal(list.answer.includes('ของต้องห้าม'), false);
});

test('AI ประจำร้าน: เรื่องเงินส่งต่อคน คูปอง/รีวิวจากข้อมูลจริง ไม่แต่ง', () => {
  const money = answerShopQuestion({ question: 'โอนเงินแล้วสลิปไม่ผ่าน คืนเงินได้ไหม', products: SHOP_CATALOG });
  assert.equal(money.handoff, true);
  assert.equal(money.reason, 'money_topic');

  const noCoupon = answerShopQuestion({ question: 'มีคูปองส่วนลดไหม', products: SHOP_CATALOG, coupons: [] });
  assert.equal(noCoupon.answered, true);
  assert.match(noCoupon.answer, /ยังไม่มีคูปองที่เปิดโชว์/);

  const coupon = answerShopQuestion({
    question: 'มีคูปองส่วนลดไหม', products: SHOP_CATALOG,
    coupons: [{ code: 'MEOVV20', labelTh: 'ลด 20%', conditionsTh: 'ขั้นต่ำ ฿100' }]
  });
  assert.match(coupon.answer, /MEOVV20/);

  const review = answerShopQuestion({
    question: 'เซ็ตการ์ดประกาศ รีวิวเป็นยังไง', products: SHOP_CATALOG,
    reviewSummaries: [{ productId: 'card', productTitle: 'เซ็ตการ์ดประกาศ', totalReviews: 4, averageRating: 4.5, labelTh: '⭐ 4.5 จาก 4 รีวิว' }]
  });
  assert.match(review.answer, /4\.5 จาก 4 รีวิว/);

  const empty = answerShopQuestion({ question: 'ราคาเท่าไหร่', products: [] });
  assert.equal(empty.handoff, true);
  assert.equal(isShopCatalogQuestion('เหลือกี่ชิ้น', SHOP_CATALOG), true);
  assert.equal(isShopCatalogQuestion('วันนี้อากาศเป็นยังไง', SHOP_CATALOG), false);
});

test('ask ผูกแค็ตตาล็อกแล้วไม่หยิบราคาเก่าในคลังมาตอบ', async () => {
  const support = freshSupport();
  seedSupportKnowledge(support, GUILD);
  const stale = await support.ask({
    guildId: GUILD,
    question: 'แพ็ก Pro ราคาเท่าไหร่',
    catalog: [{ id: 'pro', title: 'แพ็ก Pro', category: 'ai', price: 199, unlimited: true }]
  });
  assert.equal(stale.answered, true);
  assert.equal(stale.source, 'catalog');
  assert.match(stale.answer, /฿199/);
  assert.equal(stale.answer.includes('149'), false);

  const money = await support.ask({
    guildId: GUILD, question: 'จ่ายเงินแล้วของไม่มา คืนเงินหน่อย', catalog: SHOP_CATALOG
  });
  assert.equal(money.handoff, true);
  assert.equal(money.reason, 'money_topic');
});

test('ผู้ช่วยหน้าแรก: คำถามพื้นฐานตอบทันที ไม่ส่งต่อทีมงาน ไม่ใช่ 0%', async () => {
  const support = freshSupport({
    shopInfoProvider: () => ({ payoutConfigured: true })
  });
  seedSupportKnowledge(support);
  const cases = [
    ['จ่ายเงินช่องทางไหนได้บ้าง', /ซองอั่งเปา TrueMoney.*PromptPay QR.*กระเป๋าเงิน/],
    ['คืนเงินได้ไหม เงื่อนไขยังไง', /7 วัน.*เปิดตั๋วพร้อมเลขออเดอร์/],
    ['วิธีสั่งซื้อยังไง', /ใส่ตะกร้า.*สั่งซื้อ/],
    ['ราคาแพ็กเท่าไหร่', /149 บาท\/30 วัน.*399 บาท\/30 วัน/]
  ];
  for (const [question, pattern] of cases) {
    const result = await support.ask({ guildId: 'meovvverse', question });
    assert.equal(result.answered, true, question);
    assert.equal(result.handoff, false, question);
    assert.equal(result.confidence, 1, question);
    assert.match(result.answer, pattern, question);
    assert.equal(result.usedLlm, false, question);
  }
  // ไม่เข้าคิวคำถามที่ตอบไม่ได้เลยสักข้อ
  assert.equal(support.listUnanswered({ guildId: 'meovvverse' }).items.length, 0);
});

test('เบอร์รับเงินยังไม่ตั้ง: บอกตรงว่าพร้อมเพย์/ซองจ่ายไม่ได้ ใช้กระเป๋าได้', async () => {
  const support = freshSupport({
    shopInfoProvider: () => ({ payoutConfigured: false })
  });
  const result = await support.ask({ guildId: 'meovvverse', question: 'จ่ายเงินช่องทางไหนได้บ้าง' });
  assert.equal(result.answered, true);
  assert.equal(result.handoff, false);
  assert.match(result.answer, /ยังไม่ได้ตั้งเบอร์รับเงิน/);
  assert.match(result.answer, /PromptPay QR กับซองอั่งเปา TrueMoney ยังไม่ได้/);
  assert.match(result.answer, /กระเป๋าเงินในเว็บจ่ายได้/);
  // ถามวิธีสั่งซื้อตอนเบอร์ยังไม่ตั้ง ก็ต้องบอกสถานะเดียวกัน ไม่ชวนจ่ายทางที่ปิดอยู่
  const order = answerBasicShopQuestion('สั่งซื้อยังไง', { payoutConfigured: false });
  assert.match(order.answer, /ยังไม่ได้ตั้งเบอร์รับเงิน/);
});

test('แยกเคสเงินของตัวเองออกจากคำถามพื้นฐาน', () => {
  assert.equal(isMoneyCaseQuestion('จ่ายเงินช่องทางไหนได้บ้าง'), false);
  assert.equal(isMoneyCaseQuestion('คืนเงินได้ไหม'), false);
  assert.equal(isMoneyCaseQuestion('เงื่อนไขคืนเงินคืออะไร'), false);
  assert.equal(isMoneyCaseQuestion('โอนเงินแล้วของไม่มา'), true);
  assert.equal(isMoneyCaseQuestion('ขอคืนเงินออเดอร์ของผม'), true);
  assert.equal(isMoneyCaseQuestion('สลิปนี้ผ่านไหม'), true);
  const shop = answerShopQuestion({ question: 'จ่ายเงินช่องทางไหนได้บ้าง', products: SHOP_CATALOG, shopInfo: { payoutConfigured: true } });
  assert.equal(shop.answered, true);
  assert.equal(shop.handoff, false);
});
