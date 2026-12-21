import test from 'node:test';
import assert from 'node:assert/strict';
import { createWalletRefresher, type WalletSnapshot } from './walletSync';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('คำขอเก่าตอบทีหลัง ห้ามเขียนยอดเก่าทับยอดใหม่หลังเช็กอิน', async () => {
  const first = deferred<WalletSnapshot | null>();
  const second = deferred<WalletSnapshot | null>();
  const queue = [first, second];
  const applied: number[] = [];
  const refresh = createWalletRefresher(
    () => queue.shift()!.promise,
    snapshot => applied.push(snapshot.balance)
  );

  const staleCall = refresh(); // โหลดพื้นหลังก่อนเช็กอิน ยอด 100
  const freshCall = refresh(); // หลังเช็กอิน ยอด 110

  second.resolve({ balance: 110 });
  assert.equal(await freshCall, 110);

  first.resolve({ balance: 100 });
  assert.equal(await staleCall, null);
  assert.deepEqual(applied, [110], 'จอต้องค้างยอดล่าสุด ไม่ย้อนกลับไปยอดเก่า');
});

test('โหลดไม่สำเร็จหรือไม่มีข้อมูล คงยอดเดิมไว้ ไม่ล้างเป็นศูนย์', async () => {
  const applied: number[] = [];
  const refreshNull = createWalletRefresher(async () => null, s => applied.push(s.balance));
  assert.equal(await refreshNull(), null);

  const refreshError = createWalletRefresher(
    async () => {
      throw new Error('เน็ตหลุด');
    },
    s => applied.push(s.balance)
  );
  assert.equal(await refreshError(), null);
  assert.deepEqual(applied, []);
});

test('เรียกทีละครั้งตามปกติ ใช้ยอดที่ได้ทุกครั้ง', async () => {
  let balance = 50;
  const applied: number[] = [];
  const refresh = createWalletRefresher(async () => ({ balance }), s => applied.push(s.balance));
  assert.equal(await refresh(), 50);
  balance = 65.9;
  assert.equal(await refresh(), 65.9);
  assert.deepEqual(applied, [50, 65.9]);
});
