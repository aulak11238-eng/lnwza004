// ผูกบัญชีคลาวด์กับ Discord เก็บแค่รหัสในเครื่อง ไม่ต้องโหลด Firebase
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, v),
  removeItem: (k: string) => store.delete(k)
};

const { bindCloudSessionToDiscord, getCloudBoundDiscordId, isCloudSessionMatchingDiscord } =
  await import('./cloudBinding.ts');

test('bind/get/match: ผูกแล้วอ่านกลับได้ คนละบัญชีไม่ตรง ล้างแล้วหาย', () => {
  bindCloudSessionToDiscord('111111111111111111');
  assert.equal(getCloudBoundDiscordId(), '111111111111111111');
  assert.equal(isCloudSessionMatchingDiscord('111111111111111111'), true);
  assert.equal(isCloudSessionMatchingDiscord('222222222222222222'), false);
  assert.equal(isCloudSessionMatchingDiscord(''), false);
  bindCloudSessionToDiscord('');
  assert.equal(getCloudBoundDiscordId(), '');
  assert.equal(isCloudSessionMatchingDiscord('111111111111111111'), false);
});
