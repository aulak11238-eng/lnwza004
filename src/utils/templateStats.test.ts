import test from 'node:test';
import assert from 'node:assert/strict';
import { SERVER_TEMPLATE_COUNT } from './templateStats';
import { CURATED_SERVER_BLUEPRINTS } from './serverDecor';

test('template count shown on the site matches the real library', () => {
  assert.equal(SERVER_TEMPLATE_COUNT, CURATED_SERVER_BLUEPRINTS.length);
});
