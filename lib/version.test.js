import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_VERSION, API_VERSION, SCHEMA_VERSION, getSystemVersionInfo } from './version.js';

test('getSystemVersionInfo returns coherent v2.58.11 version metadata and runtime versions', () => {
  const info = getSystemVersionInfo();
  assert.equal(info.appVersion, APP_VERSION);
  assert.equal(info.apiVersion, API_VERSION);
  assert.equal(info.schemaVersion, SCHEMA_VERSION);
  assert.equal(APP_VERSION, '2.58.11');
  assert.equal(SCHEMA_VERSION, 2);
  assert.ok(info.runtime.node.startsWith('v'));
  assert.ok(info.runtime.express && info.runtime.express !== 'unknown');
  assert.ok(info.runtime.discordJs && info.runtime.discordJs !== 'unknown');
  assert.ok(Array.isArray(info.changelog) && info.changelog.length >= 4);
});
