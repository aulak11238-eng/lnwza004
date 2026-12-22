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

test('ตัวเฝ้าตอบรับแทนแล้ว ตัวจัดการเรียก defer ซ้ำต้องไม่พัง งานเดินต่อได้', async () => {
  const ix = fakeInteraction('button');
  // จำลอง discord.js จริง: defer ซ้ำหลังตอบรับแล้วโยนข้อผิดพลาด
  const realDeferUpdate = ix.deferUpdate.bind(ix);
  ix.deferUpdate = async function () {
    if (this.deferred || this.replied) throw new Error('InteractionAlreadyReplied');
    return realDeferUpdate();
  };
  const done = armInteractionWatchdog(ix, { delayMs: 20 });
  await sleep(50); // ตัวเฝ้าตอบรับแทนแล้ว
  await ix.deferUpdate(); // ปุ่มตั้งค่าทั้งหมดเรียกซ้ำ ต้องไม่โยน
  await ix.followUp({ content: 'ผลตั้งค่า', flags: 64 });
  assert.equal(ix.calls.at(-1)[0], 'followUp');
  done();
});

test('ตัวเฝ้าตอบรับแบบแก้แผงเดิม แต่ตัวจัดการขอตอบเฉพาะคนกด ผลต้องไปข้อความตาม ไม่ทับแผง', async () => {
  const ix = fakeInteraction('select');
  const done = armInteractionWatchdog(ix, { delayMs: 20 });
  await sleep(50);
  await ix.deferReply({ flags: 64 });
  await ix.editReply('ปลดล็อกห้องให้แล้ว');
  const last = ix.calls.at(-1);
  assert.equal(last[0], 'followUp');
  assert.equal(last[1].content, 'ปลดล็อกห้องให้แล้ว');
  assert.equal(last[1].flags, 64);
  done();
});
