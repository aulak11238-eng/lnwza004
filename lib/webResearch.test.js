import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDuckDuckGoHtml, researchPromptBlock, searchWeb } from './webResearch.js';

const html = `<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent('https://example.com/a')}">หัวข้อ &amp; ตัวอย่าง</a><a class="result__snippet">สรุป <b>สำคัญ</b> จากเว็บ</a></div>`;

test('parseDuckDuckGoHtml แกะลิงก์จริงและ snippet', () => {
  const sources = parseDuckDuckGoHtml(html);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].url, 'https://example.com/a');
  assert.match(sources[0].title, /หัวข้อ/);
  assert.match(researchPromptBlock(sources), /\[1\]/);
});

test('searchWeb ค้นไม่สำเร็จคืน sources ว่าง ไม่แต่งแหล่ง', async () => {
  const result = await searchWeb('ตัวอย่าง', { fetchImpl: async () => { throw new Error('down'); } });
  assert.equal(result.ok, false);
  assert.deepEqual(result.sources, []);
});
