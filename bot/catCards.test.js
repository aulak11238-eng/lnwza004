// เทสต์ชั้นบอทการ์ดลูมาดริฟต์แบบจำลองเครื่องเผยแพร่
// แต่ละเคสวิ่งโปรเซสลูกแยก cwd=bot/ เหมือนบอทจริงที่ถูก fork มา
// ไม่ต่อ Discord ไม่ใช้ token ข้อมูลลงโฟลเดอร์ชั่วคราวเท่านั้น
// รัน: node --test bot/catCards.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const run = promisify(execFile);
const ROOT = path.resolve(__dirname, '..');
const BOT_DIR = __dirname;

// โปรเซสลูก: โหลด CatCards แบบบอทจริง แล้วกด เช็กเหรียญ → รับเหรียญ →
// เช็กเหรียญ → เปิดซอง พิมพ์ผลเป็น JSON บรรทัดเดียวให้เทสต์ตรวจยอดเดินต่อเนื่อง
const CHILD = `
const CatCards = require(${JSON.stringify(path.join(BOT_DIR, 'XM_SYSTEM', 'CatCards.js'))});
const user = { id: '200000000000000001', username: 'sim', bot: false,
  createdTimestamp: Date.now() - 400 * 86400000, displayAvatarURL: () => null };
function fake(customId) {
  const seen = [];
  const interaction = {
    customId, user, client: { users: { fetch: async () => user } },
    channelId: '1', channel: { send: async () => ({}) },
    message: { flags: { has: () => false } },
    replied: false, deferred: false,
    isChatInputCommand: () => false, isButton: () => true,
    reply: async p => { seen.push(p); interaction.replied = true; return p; },
    update: async p => { seen.push(p); interaction.replied = true; return p; },
    editReply: async p => { seen.push(p); return p; },
    followUp: async p => { seen.push(p); return p; }
  };
  return { interaction, seen };
}
const textOf = seen => seen.map(p =>
  p.content || p.embeds?.[0]?.data?.description || p.embeds?.[0]?.data?.title || '').join(' | ');
(async () => {
  const status = await CatCards.getCardDbStatus();
  const presses = {};
  for (const id of ['cc_coins', 'cc_daily', 'cc_coins', 'cc_open']) {
    const { interaction, seen } = fake(id);
    await CatCards.Handle(interaction);
    presses[id] = textOf(seen);
  }
  // ปุ่มการ์ดรุ่นเก่าที่ไม่รู้จัก ต้องตอบพร้อมปุ่มกลับ ไม่เงียบจนหมดเวลา
  const legacy = fake('cc_ปุ่มรุ่นเก่า');
  await CatCards.Handle(legacy.interaction);
  presses.legacy = textOf(legacy.seen);
  presses.legacyButtons = JSON.stringify(legacy.seen).includes('cp:open:200000000000000001:cat');
  // แผงเหรียญมีปุ่มกลับแผงการ์ดปลายทางตรงชื่อ
  const coins = fake('cc_coins');
  await CatCards.Handle(coins.interaction);
  presses.coinsBackButton = JSON.stringify(coins.seen).includes('cp:open:200000000000000001:cat');
  const store = await CatCards.getSharedStore();
  console.log(JSON.stringify({
    status, presses,
    dbPath: store ? store.dbPath : null,
    player: store ? store.getPlayer(user.id) : null
  }));
  process.exit(0);
})().catch(err => { console.error(err); process.exit(1); });
`;

async function pressInBotProcess(envValue) {
  const { stdout } = await run(process.execPath, ['-e', CHILD], {
    cwd: BOT_DIR,
    env: { ...process.env, MEOVV_XM_DATA_DIR: envValue },
    timeout: 60000
  });
  return JSON.parse(stdout.trim().split('\n').at(-1));
}

function assertPressFlow(result, expectedDbPath) {
  assert.equal(result.status.ready, true, result.status.noteTh);
  assert.equal(result.dbPath, expectedDbPath);
  assert.equal(result.status.dbPath, expectedDbPath);
  assert.doesNotMatch(result.presses.cc_coins, /ปิดชั่วคราว|สะดุดชั่วคราว/);
  assert.match(result.presses.legacy, /แผงการ์ดรุ่นเก่า/);
  assert.equal(result.presses.legacyButtons, true, 'ปุ่มรุ่นเก่าต้องมีปุ่มกลับแผงการ์ด');
  assert.equal(result.presses.coinsBackButton, true, 'แผงเหรียญต้องมีปุ่มกลับแผงการ์ด');
  assert.match(result.presses.cc_daily, /รับเหรียญฟรีวันนี้แล้ว \*\*\+180\*\*/);
  assert.equal(result.player.packsOpened, 1);
  // รับ 180 เปิดซอง 60 เหลือ 120 บวกโบนัสครบชุดถ้าซองแรกเก็บครบชุดเล็ก
  assert.ok([120, 420, 470, 520].includes(result.player.coins),
    `ยอดเหรียญต้องเป็น 120 บวกโบนัสครบชุดเท่านั้น ได้ ${result.player.coins}`);
  assert.equal(Object.values(result.player.collection).reduce((s, n) => s + n, 0), 3);
}

test('บอท cwd=bot/ ค่าตั้งสัมพัทธ์ติดเครื่องหมายคำพูด: เปิดไฟล์เดียวกับที่เว็บคำนวณ', async (t) => {
  const rel = `catcards-bot-test-${process.pid}-${Date.now()}`;
  t.after(() => fs.rmSync(path.join(ROOT, rel), { recursive: true, force: true }));
  const result = await pressInBotProcess(`"${rel}"`);
  assertPressFlow(result, path.join(ROOT, rel, 'cat_cards.db'));
});

test('บอท cwd=bot/ โฟลเดอร์ข้อมูลยังไม่มีและไฟล์ฐานว่างเปล่า: สร้างให้เอง กดได้ครบ', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-bot-empty-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dataDir = path.join(dir, 'ยังไม่มี', 'โฟลเดอร์นี้');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'cat_cards.db'), '');
  fs.writeFileSync(path.join(dataDir, 'cat_cards.json'), '');
  const result = await pressInBotProcess(` '${dataDir}' `);
  assertPressFlow(result, path.join(dataDir, 'cat_cards.db'));
});

test('บอท cwd=bot/ ตารางเก่าขาดช่องและ JSON เดิมเสียแต่ฐานมีผู้เล่น: กดได้ ไม่ปิดทั้งระบบ', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catcards-bot-old-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { DatabaseSync } = require('node:sqlite');
  const old = new DatabaseSync(path.join(dir, 'cat_cards.db'));
  old.exec(`
    CREATE TABLE cat_players (user_id TEXT, coins INTEGER, pity INTEGER);
    INSERT INTO cat_players VALUES ('200000000000000001', 0, 0);
  `);
  old.close();
  fs.writeFileSync(path.join(dir, 'cat_cards.json'), '{ไฟล์เก่าเสียค้างอยู่');
  const result = await pressInBotProcess(dir);
  assertPressFlow(result, path.join(dir, 'cat_cards.db'));
});
