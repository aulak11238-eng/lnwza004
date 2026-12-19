import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeBulkStockText, parseBulkStockItems } from './bulkStock.ts';

describe('bulkStock utils', () => {
  it('parses newline and CSV stock keys without duplicates', () => {
    const parsed = parseBulkStockItems('KEY-1, "KEY-2"\nKEY-1\nhttps://gift.example/abc,ignored-if-url\n');
    assert.deepEqual(parsed, ['KEY-1', 'KEY-2', 'https://gift.example/abc,ignored-if-url']);
  });

  it('merges newly imported keys with existing lines and reports counts', () => {
    const res = mergeBulkStockText('AAA-111\nBBB-222', 'BBB-222\nCCC-333,DDD-444');
    assert.equal(res.addedCount, 2);
    assert.equal(res.totalCount, 4);
    assert.equal(res.mergedText, 'AAA-111\nBBB-222\nCCC-333\nDDD-444');
  });
});
