import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommunity, verifyDraw, drawOrder, validateWorkContent } from './community.js';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.parse('2026-12-21T00:00:00+07:00');
const oldAccount = new Date(T0 - 90 * DAY).toISOString();

function setup() {
  let nowMs = T0;
  let seq = 0;
  const community = createCommunity({ now: () => nowMs, idGen: p => `${p}_${++seq}` });
  return { community, setNow: v => { nowMs = v; }, advance: ms => { nowMs += ms; } };
}

function makeGiveaway(community, extra = {}) {
  const out = community.createGiveaway({
    guildId: '999999999999999999',
    title: 'แจกประจำสัปดาห์',
    prize: { type: 'coupon', label: 'คูปองส่วนลด 20%' },
    startsAt: new Date(T0).toISOString(),
    endsAt: new Date(T0 + 7 * DAY).toISOString(),
    winnerCount: 2,
    ...extra
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  return out.giveaway;
}

test('สร้างกิจกรรม: ปฏิเสธยศรางวัลสิทธิ์สูงและเงื่อนไขชวนเพื่อน/บูสต์', () => {
  const { community } = setup();
  const dangerous = community.createGiveaway({
    title: 'x',
    prize: { type: 'role', label: 'แอดมิน', roleId: '123', permissions: '8' }
  });
  assert.equal(dangerous.code, 'dangerous_prize_role');

  const unknownPerms = community.createGiveaway({
    title: 'x',
    prize: { type: 'role', label: 'VIP', roleId: '123' }
  });
  assert.equal(unknownPerms.code, 'prize_role_permissions_unknown');

  const invite = community.createGiveaway({
    title: 'x',
    prize: { type: 'xp', label: '100 XP' },
    requirement: 'invite'
  });
  assert.equal(invite.code, 'requirement_forbidden');
});

test('เข้าร่วม: กันบอท บัญชีใหม่ เข้าซ้ำ และสัญญาณบัญชีซ้ำ', () => {
  const { community } = setup();
  const g = makeGiveaway(community);
  assert.equal(community.enterGiveaway(g.id, { userId: 'u1', isBot: true, accountCreatedAt: oldAccount }).code, 'bot_forbidden');
  assert.equal(community.enterGiveaway(g.id, { userId: 'u1', accountCreatedAt: new Date(T0 - DAY).toISOString() }).code, 'account_too_new');
  assert.equal(community.enterGiveaway(g.id, { userId: 'u1' }).code, 'account_age_unknown');
  assert.equal(community.enterGiveaway(g.id, { userId: 'u1', accountCreatedAt: oldAccount, signalHash: 'sig-a' }).ok, true);
  assert.equal(community.enterGiveaway(g.id, { userId: 'u1', accountCreatedAt: oldAccount }).code, 'already_entered');
  assert.equal(community.enterGiveaway(g.id, { userId: 'u2', accountCreatedAt: oldAccount, signalHash: 'sig-a' }).code, 'possible_alt_account');
  assert.equal(community.enterGiveaway(g.id, { userId: 'u2', accountCreatedAt: oldAccount, signalHash: 'sig-b' }).ok, true);
});

test('สุ่มผู้ชนะตรวจซ้ำได้ จับซ้ำได้ผลเดิม ประกาศผลมี seed', () => {
  const { community, advance } = setup();
  const g = makeGiveaway(community);
  const ids = ['u1', 'u2', 'u3', 'u4', 'u5'];
  for (const id of ids) {
    assert.equal(community.enterGiveaway(g.id, { userId: id, accountCreatedAt: oldAccount }).ok, true);
  }
  // ยังเปิดรับอยู่ จับไม่ได้
  assert.equal(community.drawWinners(g.id, { seed: 'seed-1' }).code, 'still_open');

  advance(7 * DAY);
  const drawn = community.drawWinners(g.id, { seed: 'seed-1', drawnBy: 'admin1' });
  assert.equal(drawn.ok, true);
  const winners = drawn.giveaway.draw.winners.map(w => w.userId);
  assert.equal(winners.length, 2);
  assert.equal(verifyDraw({ entrantIds: ids, seed: 'seed-1', winnerCount: 2, winners }), true);
  assert.equal(verifyDraw({ entrantIds: ids, seed: 'seed-อื่น', winnerCount: 2, winners }), false);
  assert.deepEqual(drawOrder(ids, 'seed-1').slice(0, 2), winners);
  assert.match(drawn.announcement, /seed=seed-1/);
  assert.match(drawn.announcement, new RegExp(`<@${winners[0]}>`));

  // จับซ้ำ (แม้ seed ต่าง) ต้องได้ผลเดิม
  const again = community.drawWinners(g.id, { seed: 'seed-ใหม่' });
  assert.equal(again.alreadyDrawn, true);
  assert.deepEqual(again.giveaway.draw.winners.map(w => w.userId), winners);
});

test('เปิดสิทธิ์รางวัลครั้งเดียว คนไม่ใช่ผู้ชนะรับไม่ได้', () => {
  const { community, advance } = setup();
  const g = makeGiveaway(community, { winnerCount: 1 });
  community.enterGiveaway(g.id, { userId: 'u1', accountCreatedAt: oldAccount });
  community.enterGiveaway(g.id, { userId: 'u2', accountCreatedAt: oldAccount });
  advance(7 * DAY);
  const drawn = community.drawWinners(g.id, { seed: 's' });
  const winner = drawn.giveaway.draw.winners[0].userId;
  const loser = winner === 'u1' ? 'u2' : 'u1';
  assert.equal(community.claimPrize(g.id, { userId: loser }).code, 'not_winner');
  const claim = community.claimPrize(g.id, { userId: winner });
  assert.equal(claim.ok, true);
  assert.ok(claim.claimId.startsWith('claim_'));
  assert.equal(community.claimPrize(g.id, { userId: winner }).code, 'already_claimed');
});

test('หมดเวลารับรางวัลแล้วเปิดสิทธิ์ไม่ได้', () => {
  const { community, advance } = setup();
  const g = makeGiveaway(community, { winnerCount: 1, claimWindowDays: 3 });
  community.enterGiveaway(g.id, { userId: 'u1', accountCreatedAt: oldAccount });
  advance(7 * DAY);
  community.drawWinners(g.id, { seed: 's' });
  advance(4 * DAY);
  assert.equal(community.claimPrize(g.id, { userId: 'u1' }).code, 'claim_expired');
});

const goodWork = {
  authorId: 'author1',
  authorName: 'น้องแมว',
  title: 'เทมเพลตคาเฟ่ T-pop',
  description: 'เทมเพลตเซิร์ฟแฟนคลับ T-pop และซีรีส์ GL ไทย ทำเองทั้งหมด',
  kind: 'template',
  url: 'https://example.com/cafe-template',
  license: 'own',
  attestOwnWork: true
};

test('ส่งผลงาน: รออนุมัติก่อนเผยแพร่ อนุมัติแล้วมีเครดิตผู้สร้าง', () => {
  const { community } = setup();
  const out = community.submitWork(goodWork);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.work.status, 'pending');
  assert.equal(community.listWorks().length, 0);
  assert.equal(community.listWorks({ status: 'pending' }).length, 1);

  // อนุมัติงานตัวเองไม่ได้
  assert.equal(community.moderateWork(out.work.id, { moderatorId: 'author1', decision: 'approve' }).code, 'self_moderation_forbidden');

  const approved = community.moderateWork(out.work.id, { moderatorId: 'mod1', decision: 'approve' });
  assert.equal(approved.ok, true);
  const listed = community.listWorks();
  assert.equal(listed.length, 1);
  assert.match(listed[0].creditLine, /น้องแมว/);
  // ตรวจซ้ำไม่ได้ บอกตรงว่าอนุมัติไปแล้ว
  const dupWork = community.moderateWork(out.work.id, { moderatorId: 'mod1', decision: 'approve' });
  assert.equal(dupWork.code, 'already_moderated');
  assert.match(dupWork.reason, /อนุมัติผลงานนี้ไปแล้ว.*กดซ้ำไม่ได้/);
  assert.match(
    community.moderateWork(out.work.id, { moderatorId: 'mod1', decision: 'reject', reason: 'x' }).reason,
    /อนุมัติผลงานนี้ไปแล้ว.*ปฏิเสธซ้ำไม่ได้/);
});

test('ปฏิเสธผลงานต้องมีเหตุผล', () => {
  const { community } = setup();
  const out = community.submitWork(goodWork);
  assert.equal(community.moderateWork(out.work.id, { moderatorId: 'mod1', decision: 'reject' }).code, 'reason_required');
  const rejected = community.moderateWork(out.work.id, { moderatorId: 'mod1', decision: 'reject', reason: 'ลิงก์เสีย' });
  assert.equal(rejected.work.status, 'rejected');
  assert.match(
    community.moderateWork(out.work.id, { moderatorId: 'mod1', decision: 'reject', reason: 'ลิงก์เสีย' }).reason,
    /ปฏิเสธผลงานนี้ไปแล้ว.*กดซ้ำไม่ได้/);
  assert.equal(community.listWorks().length, 0);
});

test('validation ผลงาน: ห้าม K-pop/ลิขสิทธิ์/สายเทา/ไฟล์โปรแกรม T-pop ผ่าน', () => {
  const { community } = setup();
  assert.equal(community.submitWork({ ...goodWork, title: 'การ์ด BTS K-pop' }).violations?.includes('kpop_forbidden'), true);
  assert.equal(community.submitWork({ ...goodWork, description: 'ดูดมาจากเว็บอื่น แจกต่อ' }).violations?.includes('copyright_forbidden'), true);
  assert.equal(community.submitWork({ ...goodWork, description: 'โปรเกมโกงเกมฟรี' }).violations?.includes('grey_area_forbidden'), true);
  assert.equal(community.submitWork({ ...goodWork, url: 'https://example.com/tool.exe' }).violations?.includes('executable_forbidden'), true);
  assert.equal(community.submitWork({ ...goodWork, url: 'http://example.com/x' }).violations?.includes('url_must_be_https'), true);
  assert.equal(community.submitWork({ ...goodWork, license: 'cc-by', credit: '' }).violations?.includes('credit_required'), true);
  assert.equal(community.submitWork({ ...goodWork, attestOwnWork: false }).code, 'attestation_required');
  assert.deepEqual(validateWorkContent(goodWork), []);
});

test('นับยอดโหลดกันซ้ำรายวัน เจ้าของโหลดเองไม่นับ', () => {
  const { community, advance } = setup();
  const out = community.submitWork(goodWork);
  // ยังไม่อนุมัติ โหลดไม่ได้
  assert.equal(community.recordDownload(out.work.id, { userId: 'fan1' }).code, 'not_approved');
  community.moderateWork(out.work.id, { moderatorId: 'mod1', decision: 'approve' });

  assert.equal(community.recordDownload(out.work.id, { userId: 'author1' }).counted, false);
  const first = community.recordDownload(out.work.id, { userId: 'fan1' });
  assert.equal(first.counted, true);
  assert.equal(first.downloads, 1);
  const dup = community.recordDownload(out.work.id, { userId: 'fan1' });
  assert.equal(dup.counted, false);
  assert.equal(dup.downloads, 1);
  assert.equal(community.recordDownload(out.work.id, { userId: 'fan2' }).downloads, 2);

  advance(DAY);
  assert.equal(community.recordDownload(out.work.id, { userId: 'fan1' }).counted, true);
});

test('ส่งผลงานซ้ำชื่อเดิมและเกินโควตารายวันถูกปฏิเสธ', () => {
  const { community } = setup();
  assert.equal(community.submitWork(goodWork).ok, true);
  assert.equal(community.submitWork(goodWork).code, 'duplicate_work');
  assert.equal(community.submitWork({ ...goodWork, title: 'งานสอง' }).ok, true);
  assert.equal(community.submitWork({ ...goodWork, title: 'งานสาม' }).ok, true);
  assert.equal(community.submitWork({ ...goodWork, title: 'งานสี่' }).code, 'daily_limit');
});

test('export/import state คงกิจกรรม ผลงาน และยอดโหลดไว้', () => {
  const { community, advance } = setup();
  const g = makeGiveaway(community, { winnerCount: 1 });
  community.enterGiveaway(g.id, { userId: 'u1', accountCreatedAt: oldAccount });
  const work = community.submitWork(goodWork).work;
  community.moderateWork(work.id, { moderatorId: 'mod1', decision: 'approve' });
  community.recordDownload(work.id, { userId: 'fan1' });

  const restored = createCommunity({ now: () => T0 });
  const summary = restored.importState(JSON.stringify(community.exportState()));
  assert.deepEqual(summary, { ok: true, giveaways: 1, works: 1 });
  assert.equal(restored.getGiveaway(g.id).giveaway.entrantCount, 1);
  assert.equal(restored.getWork(work.id).work.downloads, 1);
  // ยอดโหลดกันซ้ำยังจำได้หลัง restore
  assert.equal(restored.recordDownload(work.id, { userId: 'fan1' }).counted, false);
  advance(0);
});
