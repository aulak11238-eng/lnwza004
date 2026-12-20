import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEO_PAGES,
  SEO_SLUGS,
  SEO_PRICING,
  appendSeoEntriesToSitemapXml,
  buildSeoSitemapEntries,
  escapeHtml,
  getSeoPage,
  listSeoPages,
  normalizeBaseUrl,
  renderSeoHtml,
  seoCanonicalUrl,
  seoJsonLd,
  seoPagePath
} from './seoPages.js';
import { PLAN_CATALOG } from './plans.js';
import { buildSitemap } from './analyticsOps.js';

const BASE = 'https://meovvverse.ai.studio';
const REQUIRED_SLUGS = [
  'bot-khai-khong-discord',
  'bot-ran-kha-discord',
  'game-card-maew',
  'sang-server-discord-ai',
  'ai-support-ran-kha'
];

test('มีหน้า SEO ไทยครบ 5 หน้า slug ตรงตามที่กำหนด ไม่ซ้ำกัน', () => {
  assert.deepEqual([...SEO_SLUGS], REQUIRED_SLUGS);
  assert.equal(new Set(SEO_SLUGS).size, 5);
  assert.equal(listSeoPages().length, 5);
  for (const slug of REQUIRED_SLUGS) {
    assert.equal(getSeoPage(slug).slug, slug);
    assert.equal(seoPagePath(slug), `/${slug}`);
  }
  assert.equal(getSeoPage('ไม่มีหน้านี้'), null);
  assert.equal(getSeoPage(''), null);
  assert.equal(seoPagePath('ไม่มีหน้านี้'), null);
});

test('ทุกหน้ามี title/meta/keywords/h1 เนื้อหาไทยหลายย่อหน้า FAQ อย่างน้อย 4 ข้อ และ CTA ภายใน', () => {
  const thai = /[฀-๿]/;
  for (const page of SEO_PAGES) {
    assert.ok(page.title.length >= 20 && thai.test(page.title), page.slug);
    assert.ok(page.metaDescription.length >= 80 && page.metaDescription.length <= 320, page.slug);
    assert.ok(Array.isArray(page.keywords) && page.keywords.length >= 4, page.slug);
    assert.ok(page.h1.length >= 10 && thai.test(page.h1), page.slug);
    // บทนำ + ส่วนเนื้อหา รวมกันต้องเป็นเนื้อหาจริงหลายย่อหน้า ไม่ใช่หน้าเปล่า
    assert.ok(page.intro.length >= 2, page.slug);
    assert.ok(page.sections.length >= 3, page.slug);
    const paragraphs = page.intro.length +
      page.sections.reduce((sum, section) => sum + section.paragraphs.length, 0);
    assert.ok(paragraphs >= 6, `${page.slug} paragraphs=${paragraphs}`);
    const chars = [...page.intro, ...page.sections.flatMap(s => s.paragraphs)].join('').length;
    assert.ok(chars >= 1500, `${page.slug} chars=${chars}`);
    for (const section of page.sections) {
      assert.ok(section.heading && thai.test(section.heading), page.slug);
      assert.ok(section.paragraphs.length >= 1, page.slug);
    }
    assert.ok(page.faq.length >= 4, page.slug);
    for (const item of page.faq) {
      assert.ok(item.question.endsWith('ไหม') || item.question.length >= 10, item.question);
      assert.ok(item.answer.length >= 40 && thai.test(item.answer), item.question);
    }
    assert.ok(['/builder', '/store', '/ai'].includes(page.primaryCta.href), page.slug);
    assert.ok(page.primaryCta.label.length >= 5, page.slug);
  }
});

test('ราคาโปร่งใสตรงกับ lib/plans.js ทุกหน้า: Free / Pro 149 / Studio 399 ไม่แต่งตัวเลขผู้ใช้หรือยอดขาย', () => {
  assert.deepEqual(
    SEO_PRICING.map(p => [p.id, p.priceThb, p.durationDays]),
    [['free', 0, 0], ['pro', 149, 30], ['studio', 399, 30]]
  );
  for (const plan of SEO_PRICING) {
    assert.equal(plan.priceThb, PLAN_CATALOG[plan.id].priceThb);
    assert.equal(plan.description, PLAN_CATALOG[plan.id].description);
  }
  const allText = JSON.stringify(SEO_PAGES);
  assert.ok(allText.includes('149'));
  assert.ok(allText.includes('399'));
  // ห้ามอ้างจำนวนผู้ใช้/ยอดขาย/อันดับที่ไม่มีหลักฐาน และห้ามสัญญารายได้
  for (const banned of ['ผู้ใช้กว่า', 'ร้านค้ากว่า', 'ยอดขายกว่า', 'อันดับ 1', 'การันตีรายได้', 'รวยแน่นอน', 'K-pop', 'เคป๊อป']) {
    assert.ok(!allText.includes(banned), banned);
  }
  // ทุกหน้าต้องมีข้อความไม่สัญญารายได้หรือขอบเขตที่ชัดเจนอยู่ในเนื้อหา/FAQ
  for (const page of SEO_PAGES) {
    const text = JSON.stringify(page);
    assert.ok(text.includes('ไม่') && (text.includes('รายได้') || text.includes('เงินจริง')), page.slug);
  }
});

test('JSON-LD เป็น FAQPage + SoftwareApplication ราคา THB ครบ ไม่มีคะแนนรีวิวแต่งเอง', () => {
  for (const page of SEO_PAGES) {
    const [faqLd, appLd] = seoJsonLd(page, BASE);
    assert.equal(faqLd['@type'], 'FAQPage');
    assert.equal(faqLd.mainEntity.length, page.faq.length);
    assert.equal(faqLd.mainEntity[0].name, page.faq[0].question);
    assert.equal(faqLd.mainEntity[0].acceptedAnswer.text, page.faq[0].answer);
    assert.equal(appLd['@type'], 'SoftwareApplication');
    assert.equal(appLd.url, `${BASE}/${page.slug}`);
    assert.equal(appLd.inLanguage, 'th-TH');
    assert.deepEqual(appLd.offers.map(o => [o.priceCurrency, o.price]), [
      ['THB', '0.00'],
      ['THB', '149.00'],
      ['THB', '399.00']
    ]);
    assert.ok(!('aggregateRating' in appLd));
    assert.ok(!('review' in appLd));
  }
  assert.deepEqual(seoJsonLd('ไม่มีหน้านี้', BASE), []);
  assert.equal(seoJsonLd('game-card-maew', BASE)[1].applicationCategory, 'GameApplication');
});

test('renderSeoHtml: canonical, OG, JSON-LD, ตารางราคา, ลิงก์ภายใน /builder /store /ai และหน้าอื่นครบ', () => {
  for (const page of SEO_PAGES) {
    const html = renderSeoHtml(page, BASE);
    assert.ok(html.startsWith('<!DOCTYPE html>'));
    assert.ok(html.includes('<html lang="th">'));
    assert.ok(html.includes(`<link rel="canonical" href="${BASE}/${page.slug}">`));
    assert.ok(html.includes(`<meta property="og:url" content="${BASE}/${page.slug}">`));
    assert.ok(html.includes('<meta property="og:title"'));
    assert.ok(html.includes('<meta property="og:description"'));
    assert.ok(html.includes('<meta property="og:locale" content="th_TH">'));
    assert.ok(html.includes(`<title>${escapeHtml(page.title)}</title>`));
    assert.ok(html.includes(`<h1>${escapeHtml(page.h1)}</h1>`));
    assert.equal((html.match(/application\/ld\+json/g) || []).length, 2);
    assert.ok(html.includes('"@type":"FAQPage"'));
    assert.ok(html.includes('"@type":"SoftwareApplication"'));
    assert.ok(html.includes('149 บาท / 30 วัน'));
    assert.ok(html.includes('399 บาท / 30 วัน'));
    for (const href of ['/builder', '/store', '/ai']) {
      assert.ok(html.includes(`href="${href}"`), `${page.slug} ${href}`);
    }
    // ลิงก์ภายในไปหน้าอื่นอีก 4 หน้า
    for (const other of SEO_PAGES.filter(p => p.slug !== page.slug)) {
      assert.ok(html.includes(`href="/${other.slug}"`), `${page.slug} -> ${other.slug}`);
    }
    for (const item of page.faq) {
      assert.ok(html.includes(escapeHtml(item.question)), item.question);
    }
  }
  // รับ slug เป็นสตริงได้ และ slug ไม่รู้จักคืน null ไม่เรนเดอร์หน้าเปล่า
  assert.ok(renderSeoHtml('bot-khai-khong-discord', BASE).includes('บอทขายของ'));
  assert.equal(renderSeoHtml('ไม่มีหน้านี้', BASE), null);
  assert.equal(renderSeoHtml(null, BASE), null);
});

test('escape ทุกค่า: เนื้อหาที่มีแท็ก/สคริปต์หลุดออกมาเป็น HTML ไม่ได้', () => {
  const evil = {
    slug: 'bot-khai-khong-discord',
    title: '<script>alert(1)</script>',
    metaDescription: '"><img src=x onerror=alert(1)>',
    keywords: ['<b>คำ</b>'],
    h1: '<script>alert(2)</script>',
    intro: ['<iframe src="https://evil.example"></iframe>'],
    sections: [{ heading: '<h2>ปลอม</h2>', paragraphs: ['</section><script>alert(3)</script>'], bullets: ['<li>ปลอม</li>'] }],
    faq: [{ question: '</script><script>alert(4)</script>', answer: 'คำตอบ & <b>ตัวหนา</b>' }],
    primaryCta: { label: '<b>กด</b>', href: 'javascript:alert(5)' }
  };
  const html = renderSeoHtml(evil, BASE);
  assert.ok(!html.includes('<script>alert'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<iframe'));
  assert.ok(!html.includes('javascript:alert'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('href="#"'), 'CTA ที่ไม่ใช่ลิงก์ภายในต้องถูกแทนด้วย #');
  // JSON-LD ต้อง escape </script> ไม่ให้หลุดออกจากแท็กสคริปต์ของตัวเอง
  assert.ok(html.includes('\\u003c/script\\u003e'));
  assert.equal((html.match(/<\/script>/g) || []).length, 2, 'ปิดแท็กสคริปต์ได้เฉพาะ JSON-LD 2 ก้อน');
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('baseUrl: ตัด slash ท้าย รับเฉพาะ http/https ค่าอันตรายตกไปค่าเริ่มต้น', () => {
  assert.equal(normalizeBaseUrl('https://example.com///'), 'https://example.com');
  assert.equal(normalizeBaseUrl('http://localhost:3000/'), BASE); // canonical ใช้โดเมนหลักเสมอ
  assert.equal(normalizeBaseUrl('javascript:alert(1)'), BASE);
  assert.equal(normalizeBaseUrl('ไม่ใช่ url'), BASE);
  assert.equal(normalizeBaseUrl(''), BASE);
  assert.equal(normalizeBaseUrl(undefined), BASE);
  assert.equal(seoCanonicalUrl('ai-support-ran-kha', 'https://example.com/'), 'https://example.com/ai-support-ran-kha');
  assert.equal(seoCanonicalUrl('ไม่มีหน้านี้', BASE), null);
  const html = renderSeoHtml('sang-server-discord-ai', 'javascript:alert(1)');
  assert.ok(html.includes(`<link rel="canonical" href="${BASE}/sang-server-discord-ai">`));
  assert.ok(!html.includes('javascript:'));
});

test('buildSeoSitemapEntries ต่อกับ sitemap เดิมได้: รูปแบบ entry ตรง buildSitemap และ append ไม่ซ้ำ', () => {
  const entries = buildSeoSitemapEntries(BASE, { nowMs: Date.parse('2026-12-21T00:00:00+07:00') });
  assert.equal(entries.length, 5);
  assert.deepEqual(entries.map(e => e.loc), REQUIRED_SLUGS.map(slug => `${BASE}/${slug}`));
  for (const entry of entries) {
    assert.equal(entry.lastmod, '2026-12-20'); // 2026-12-21 00:00 +07 = 2026-12-20 UTC
    assert.equal(entry.changefreq, 'weekly');
    assert.equal(entry.priority, '0.8');
  }
  // ต่อท้าย XML จาก buildSitemap เดิมของ analyticsOps
  const original = buildSitemap({ baseUrl: BASE, products: [] });
  const merged = appendSeoEntriesToSitemapXml(original, BASE);
  assert.ok(merged.includes(`<loc>${BASE}/store</loc>`), 'รายการเดิมต้องอยู่ครบ');
  for (const slug of REQUIRED_SLUGS) {
    assert.equal(merged.split(`<loc>${BASE}/${slug}</loc>`).length - 1, 1, slug);
  }
  assert.ok(merged.trimEnd().endsWith('</urlset>'));
  // append ซ้ำต้องไม่เกิดรายการซ้ำ
  const mergedTwice = appendSeoEntriesToSitemapXml(merged, BASE);
  assert.equal(mergedTwice, merged);
  // XML ว่าง/พังก็ยังได้ sitemap ที่ใช้ได้
  const fresh = appendSeoEntriesToSitemapXml('', BASE);
  assert.ok(fresh.startsWith('<?xml'));
  assert.ok(fresh.includes(`<loc>${BASE}/bot-khai-khong-discord</loc>`));
});


test('canonical: โดเมนหลังบ้าน run.app ถูกแทนด้วยโดเมนหลัก', () => {
  const backend = 'https://ais-pre-example.asia-east1.run.app';
  assert.equal(normalizeBaseUrl(backend), BASE);
  assert.ok(seoCanonicalUrl(SEO_SLUGS[0], backend).startsWith(`${BASE}/`));
  assert.ok(!renderSeoHtml(SEO_SLUGS[0], backend).includes('run.app'));
});
