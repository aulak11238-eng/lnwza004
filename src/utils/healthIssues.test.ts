import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeHealthIssues } from './healthIssues';

test('object จาก guild-health กลายเป็นข้อความล้วน ไม่เหลือก้อนข้อมูลให้ React พัง', () => {
  const cards = normalizeHealthIssues([
    {
      level: 'critical',
      id: 'everyone-perms',
      title: 'สมาชิกทุกคนมีสิทธิ์อันตราย',
      detail: '@everyone ได้สิทธิ์: ผู้ดูแลระบบ',
      fix: 'ตั้งค่าเซิร์ฟ → บทบาท → @everyone แล้วปิดสิทธิ์เหล่านี้',
      action: null
    }
  ]);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].levelLabel, 'ต้องแก้ด่วน');
  assert.equal(cards[0].title, 'สมาชิกทุกคนมีสิทธิ์อันตราย');
  assert.equal(cards[0].detail, '@everyone ได้สิทธิ์: ผู้ดูแลระบบ');
  assert.match(cards[0].fix, /@everyone/);
  assert.equal(cards[0].actionLabel, null);
  for (const value of Object.values(cards[0])) {
    assert.ok(value === null || typeof value === 'string', 'ทุกช่องต้องเป็นข้อความหรือ null');
  }
});

test('มี action แล้วได้ป้ายปุ่มพาไปแก้ ไม่มี action ไม่โชว์ปุ่ม', () => {
  const cards = normalizeHealthIssues([
    { level: 'tip', id: 'orphans', title: 'ห้องไม่อยู่ในหมวดหมู่', detail: '', fix: 'จัดเข้าหมวดหมู่', action: 'organize' },
    { level: 'tip', id: 'rules', title: 'ยังไม่ได้ตั้งห้องกฎ', detail: '', fix: '', action: 'card-rules' },
    { level: 'warn', id: 'x', title: 'เรื่องอื่น', detail: '', fix: '', action: 'something-new' }
  ]);
  assert.equal(cards.find(c => c.title.includes('หมวดหมู่'))?.actionLabel, 'ไปจัดหมวดหมู่ห้อง');
  assert.equal(cards.find(c => c.title.includes('ห้องกฎ'))?.actionLabel, 'ไปทำการ์ดกฎเซิร์ฟ');
  assert.equal(cards.find(c => c.title === 'เรื่องอื่น')?.actionLabel, 'ไปตั้งค่า');
});

test('รวมสองแหล่ง ตัดหัวข้อซ้ำ เรียงเรื่องด่วนก่อน', () => {
  const cards = normalizeHealthIssues(
    [
      { level: 'tip', id: 'a', title: 'คำแนะนำเล็ก ๆ', detail: '', fix: '', action: null },
      { level: 'critical', id: 'b', title: 'เรื่องด่วน', detail: '', fix: '', action: null }
    ],
    [
      { level: 'warn', title: 'เรื่องด่วน', detail: 'ซ้ำกับข้างบน', fix: '' },
      { level: 'warn', title: 'เรื่องควรแก้', detail: '', fix: '' }
    ]
  );
  assert.deepEqual(
    cards.map(c => c.title),
    ['เรื่องด่วน', 'เรื่องควรแก้', 'คำแนะนำเล็ก ๆ']
  );
});

test('ข้อมูลแปลก ๆ ไม่ทำให้พัง: ข้อความล้วน ค่าว่าง ระดับที่ไม่รู้จัก', () => {
  const cards = normalizeHealthIssues(
    ['ห้องกฎยังไม่มี', '', null, 42, { level: 'แปลก', title: 'หัวข้อเดียว' }, { detail: 'มีแต่รายละเอียด' }],
    undefined,
    'ไม่ใช่รายการ'
  );
  assert.equal(cards.length, 3);
  assert.equal(cards[0].title, 'ห้องกฎยังไม่มี');
  assert.equal(cards[1].level, 'tip');
  assert.equal(cards[2].title, 'มีแต่รายละเอียด');
  assert.equal(cards[2].detail, '');
});
