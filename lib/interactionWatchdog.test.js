import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { armInteractionWatchdog } = require('./interactionWatchdog.cjs');

function fakeInteraction(kind = 'button') {
  const calls = [];
  return {
    calls,
    replied: false,
    deferred: false,
    isButton: () => kind === 'button',
    isStringSelectMenu: () => kind === 'select',
    isChatInputCommand: () => kind === 'command',
    isModalSubmit: () => kind === 'modal',
    async deferUpdate() { calls.push('deferUpdate'); this.deferred = true; },
    async deferReply(opts) { calls.push(['deferReply', opts]); this.deferred = true; },
    async reply(payload) {
      if (this.deferred || this.replied) throw new Error('already replied');
      calls.push(['reply', payload]); this.replied = true; return payload;
    },
    async update(payload) {
      if (this.deferred && !this._watchdogDeferred) throw new Error('already deferred');
      calls.push(['update', payload]); this.replied = true; return payload;
    },
    async editReply(payload) { calls.push(['editReply', payload]); this.replied = true; return payload; },
    async followUp(payload) { calls.push(['followUp', payload]); return payload; }
  };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

test('ปุ่มตอบช้าเกินกำหนด ตัวเฝ้าตอบรับให้ก่อน แล้วคำตอบจริงตามมาได้', async () => {
  const ix = fakeInteraction('button');
  const done = armInteractionWatchdog(ix, { delayMs: 20 });
  await sleep(50);
  assert.deepEqual(ix.calls, ['deferUpdate']);
  await ix.reply({ content: 'เสร็จแล้ว', flags: 64 });
  assert.equal(ix.calls[1][0], 'followUp');
  assert.equal(ix.calls[1][1].content, 'เสร็จแล้ว');
  done();
});

test('ปุ่มตอบเร็ว ตัวเฝ้าไม่แทรก', async () => {
  const ix = fakeInteraction('button');
  const done = armInteractionWatchdog(ix, { delayMs: 30 });
  await ix.reply({ content: 'ทันที' });
  done();
  await sleep(50);
  assert.deepEqual(ix.calls.map(c => c[0]), ['reply']);
});

test('คำสั่งตอบช้า ตัวเฝ้าตอบรับแบบเห็นเฉพาะคนกด แล้วแก้คำตอบเดิม', async () => {
  const ix = fakeInteraction('command');
  const done = armInteractionWatchdog(ix, { delayMs: 20 });
  await sleep(50);
  assert.equal(ix.calls[0][0], 'deferReply');
  await ix.reply({ content: 'ผลลัพธ์' });
  assert.equal(ix.calls[1][0], 'editReply');
  done();
});

test('เปิดหน้าต่างกรอกข้อมูลแล้ว ตัวเฝ้าไม่ตอบทับ', async () => {
  const ix = fakeInteraction('button');
  const done = armInteractionWatchdog(ix, { delayMs: 20, modalShown: () => true });
  await sleep(50);
  assert.deepEqual(ix.calls, []);
  done();
});
