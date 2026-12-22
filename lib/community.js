// community.js — กิจกรรมชุมชน meovvverse: แจกรางวัลรายสัปดาห์ + ห้องฝากแจกผลงาน
// (pure logic + state ในหน่วยความจำ ซีเรียลไลซ์เป็น JSON ได้ ไม่แตะ IO/Discord/เงิน)
//
// หลักการ:
// - สุ่มผู้ชนะแบบตรวจซ้ำได้ (verifiable draw): ผลขึ้นกับ seed + รายชื่อผู้เข้าร่วม
//   ใครก็คำนวณซ้ำด้วย verifyDraw() ได้ ประกาศ seed หลังจับรางวัลเสมอ
//   จับแล้วจับซ้ำไม่ได้ (ทำซ้ำได้ไม่ซ้ำซ้อน) กันแอดมินสุ่มใหม่จนได้คนถูกใจ
// - กันบัญชีซ้ำพื้นฐาน: บอทเข้าไม่ได้ / บัญชีอายุน้อยกว่าเกณฑ์เข้าไม่ได้ /
//   ผู้ใช้คนเดียวเข้าได้ครั้งเดียว / สัญญาณซ้ำ (signalHash ที่ผู้เรียกแฮชมาแล้ว
//   เช่น แฮช IP/อุปกรณ์ ห้ามส่งค่าดิบ) ชนกับผู้เข้าร่วมคนอื่น = ปฏิเสธ
// - รางวัลเปิดสิทธิ์ครั้งเดียว (claim ครั้งที่สองไม่ได้) และยศรางวัลต้องไม่ใช่
//   ยศสิทธิ์สูง (ตรวจด้วย roleGuard เดิม)
// - ไม่บังคับชวนเพื่อน/บูสต์เซิร์ฟเพื่อเข้าร่วม (ผิดกฎ Discord) — validation ปฏิเสธ
// - ผลงานชุมชนต้องผ่านการอนุมัติก่อนเผยแพร่ เครดิตผู้สร้างติดไปกับผลงานเสมอ
//   ห้ามลิขสิทธิ์ผู้อื่น / K-pop / สายเทา (T-pop / GL / BL ไทยอนุญาต)
// - นับยอดโหลดกันซ้ำ: ผู้ใช้ 1 คน นับให้ผลงาน 1 ชิ้นวันละ 1 ครั้ง (เวลาไทย)
//   เจ้าของโหลดงานตัวเองไม่นับ
//
// การต่อสาย: ตัวประสานงานหลัก เก็บ state ผ่าน exportState()/importState()
// (เช่น ลง SQLite/JSON) และเป็นคนโพสต์ประกาศ/แจกยศจริงใน Discord

import { createHash, randomBytes } from 'node:crypto';
import { dangerousPermissionNames } from './roleGuard.js';

const clean = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const DAY_MS = 24 * 60 * 60 * 1000;

export function bangkokDayKey(nowMs = Date.now()) {
  return new Date(nowMs + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function hashHex(text) {
  return createHash('sha256').update(String(text)).digest('hex');
}

// --- กฎเนื้อหาผลงานชุมชน -----------------------------------------------------
// คืนรายการรหัสกฎที่ละเมิด ว่าง = ผ่าน
const KPOP_RE = /(k[-\s]?pop|เคป๊อป|เคป็อป|ไอดอลเกาหลี|วงเกาหลี|\bbts\b|blackpink|twice|exo\b|nct\b|aespa|ive\b|newjeans|seventeen|stray\s*kids|enhypen|txt\b|itzy|red\s*velvet|girls'?\s*generation|snsd|super\s*junior|bigbang|shinee|got7|mamamoo|gidle|\(g\)idle|le\s*sserafim|babymonster|treasure\b|ateez|the\s*boyz|riize|zerobaseone|zb1)/i;
const COPYRIGHT_RE = /(ดูดมา|ก๊อปมา|ก็อปมา|copy\s*มา|แจกต่อจาก|ของร้านอื่น|เครดิตเจ้าของเดิม|ไม่รู้เจ้าของ|เจ้าของเดิมไม่รู้|หลุดมาจาก|leak(ed)?\b|พรีเมียมฟรี|nitro\s*ฟรี|แจกบัญชี|ขายบัญชี|บัญชีเถื่อน)/i;
const GREY_RE = /(hack|แฮก|แฮ็ค|crack|แครก|cheat|โปรเกม|โกงเกม|บอทปั่น|ปั่นยอด|ปั่นสมาชิก|สแปม|spam\s*bot|phishing|ฟิชชิ่ง|หลอกเอา|dox|เปิดวาร์ปข้อมูล|พนัน|บาคาร่า|สล็อต|เว็บเดิมพัน|nsfw|18\+|เรท\s*18|อนาจาร|ยาเสพติด|บุหรี่ไฟฟ้า|พอต)/i;
const EXECUTABLE_RE = /\.(exe|bat|cmd|scr|msi|ps1|vbs|jar|apk)(\?|#|$)/i;

export const WORK_LICENSES = Object.freeze(['own', 'cc0', 'cc-by', 'permission']);
export const WORK_KINDS = Object.freeze(['template', 'banner', 'card', 'emoji', 'guide', 'other']);

export function validateWorkContent({ title = '', description = '', url = '', license = '', credit = '', tags = [] } = {}) {
  const violations = [];
  const text = `${title}\n${description}\n${(Array.isArray(tags) ? tags : []).join(' ')}`;

  if (!WORK_LICENSES.includes(clean(license, 20))) violations.push('license_required');
  if ((license === 'cc-by' || license === 'permission') && !clean(credit, 200)) {
    violations.push('credit_required');
  }
  if (KPOP_RE.test(text)) violations.push('kpop_forbidden');
  if (COPYRIGHT_RE.test(text)) violations.push('copyright_forbidden');
  if (GREY_RE.test(text)) violations.push('grey_area_forbidden');

  const link = clean(url, 600);
  if (link) {
    let parsed = null;
    try { parsed = new URL(link); } catch { violations.push('url_invalid'); }
    if (parsed && parsed.protocol !== 'https:') violations.push('url_must_be_https');
    if (EXECUTABLE_RE.test(link)) violations.push('executable_forbidden');
  }
  return violations;
}

const VIOLATION_LABELS = Object.freeze({
  license_required: 'ต้องใส่สิทธิ์ผลงาน (งานตัวเอง / CC0 / CC-BY / ได้รับอนุญาต)',
  credit_required: 'ผลงาน CC-BY หรือได้รับอนุญาต ต้องใส่เครดิตเจ้าของเดิม',
  kpop_forbidden: 'ชุมชนนี้ไม่รับผลงานสาย K-pop (T-pop / GL / BL ไทยลงได้)',
  copyright_forbidden: 'ห้ามผลงานลิขสิทธิ์ผู้อื่น งานดูด/ก๊อป หรือแจกบัญชี/ของหลุด',
  grey_area_forbidden: 'ห้ามผลงานสายเทา (แฮก/โกง/ปั่นยอด/พนัน/18+ ฯลฯ)',
  url_invalid: 'ลิงก์ผลงานไม่ถูกต้อง',
  url_must_be_https: 'ลิงก์ผลงานต้องเป็น https เท่านั้น',
  executable_forbidden: 'ห้ามแนบไฟล์โปรแกรม (.exe/.bat/.apk ฯลฯ)'
});

export function violationLabels(codes = []) {
  return codes.map(c => VIOLATION_LABELS[c] || c);
}

// --- การสุ่มแบบตรวจซ้ำได้ -----------------------------------------------------
// อัลกอริทึม: เรียงผู้เข้าร่วมตาม sha256(`${seed}:${userId}`) แล้วหยิบ N คนแรก
// ประกาศ seed + รายชื่อผู้เข้าร่วมหลังจับ ใครก็ตรวจซ้ำได้ผลเดิมเป๊ะ
export function drawOrder(entrantIds, seed) {
  const ids = [...new Set((Array.isArray(entrantIds) ? entrantIds : []).map(id => clean(id, 30)).filter(Boolean))];
  return ids
    .map(id => ({ id, score: hashHex(`${seed}:${id}`) }))
    .sort((a, b) => (a.score < b.score ? -1 : a.score > b.score ? 1 : a.id < b.id ? -1 : 1))
    .map(x => x.id);
}

export function entrantsHash(entrantIds) {
  const ids = [...new Set((Array.isArray(entrantIds) ? entrantIds : []).map(id => clean(id, 30)).filter(Boolean))].sort();
  return hashHex(ids.join(','));
}

// ตรวจผลจับรางวัลซ้ำจากข้อมูลที่ประกาศไว้ คืน true เมื่อผู้ชนะตรงเป๊ะ
export function verifyDraw({ entrantIds = [], seed = '', winnerCount = 1, winners = [] } = {}) {
  if (!seed) return false;
  const expected = drawOrder(entrantIds, seed).slice(0, Math.max(0, Math.floor(winnerCount) || 0));
  const actual = (Array.isArray(winners) ? winners : []).map(w => clean(typeof w === 'string' ? w : w?.userId, 30));
  return expected.length === actual.length && expected.every((id, i) => id === actual[i]);
}

// --- ตัวจัดการชุมชน -----------------------------------------------------------
const PRIZE_TYPES = Object.freeze(['role', 'coupon', 'item', 'xp', 'custom']);
const FORBIDDEN_REQUIREMENTS = new Set(['invite', 'invites', 'boost', 'server_boost', 'vote_spam']);

export function createCommunity({ now = Date.now, idGen } = {}) {
  let seq = 0;
  const nextId = idGen || ((prefix) => `${prefix}_${now().toString(36)}${(++seq).toString(36)}${randomBytes(3).toString('hex')}`);

  const state = {
    giveaways: new Map(), // id -> giveaway
    works: new Map(), // id -> work
    downloadLog: new Map() // `${workId}:${userId}:${dayKey}` -> true
  };

  const fail = (code, reason, extra = {}) => ({ ok: false, code, reason, ...extra });

  // ----- กิจกรรมแจกรางวัล -----
  function createGiveaway({
    guildId = '', title = '', prize = {}, startsAt, endsAt,
    winnerCount = 1, minAccountAgeDays = 7, requiredRoleId = '',
    requirement = '', claimWindowDays = 7, createdBy = ''
  } = {}) {
    const startMs = startsAt ? Date.parse(startsAt) : now();
    const endMs = endsAt ? Date.parse(endsAt) : startMs + 7 * DAY_MS;
    if (!clean(title, 160)) return fail('title_required', 'ต้องตั้งชื่อกิจกรรม');
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      return fail('invalid_window', 'เวลาเริ่ม-จบกิจกรรมไม่ถูกต้อง (จบต้องหลังเริ่ม)');
    }
    const winners = Math.floor(Number(winnerCount) || 0);
    if (winners < 1 || winners > 20) return fail('invalid_winner_count', 'จำนวนผู้ชนะต้องอยู่ระหว่าง 1-20 คน');
    if (FORBIDDEN_REQUIREMENTS.has(clean(requirement, 40).toLowerCase())) {
      return fail('requirement_forbidden', 'ห้ามบังคับชวนเพื่อน/บูสต์เซิร์ฟเพื่อเข้าร่วมกิจกรรม (ผิดกฎ Discord)');
    }
    const prizeType = clean(prize?.type, 20) || 'custom';
    if (!PRIZE_TYPES.includes(prizeType)) return fail('invalid_prize_type', `ประเภทรางวัลต้องเป็น ${PRIZE_TYPES.join('/')}`);
    if (!clean(prize?.label, 200)) return fail('prize_label_required', 'ต้องใส่ชื่อรางวัล');
    if (prizeType === 'role') {
      if (!clean(prize.roleId, 30)) return fail('prize_role_required', 'รางวัลยศต้องระบุ roleId');
      const dangerous = dangerousPermissionNames(prize.permissions ?? prize.role ?? 0);
      if (dangerous.length) {
        return fail('dangerous_prize_role', `ยศรางวัลมีสิทธิ์ระดับผู้ดูแล (${dangerous.join(', ')}) ใช้เป็นรางวัลแจกไม่ได้`, { dangerousPermissions: dangerous });
      }
      // ไม่มีข้อมูลสิทธิ์ส่งมา = fail-closed สำหรับยศรางวัลทุกตัว
      if (prize.permissions === undefined && prize.role?.permissions === undefined) {
        return fail('prize_role_permissions_unknown', 'ต้องส่ง permissions ของยศรางวัลมาตรวจก่อนสร้างกิจกรรม');
      }
    }

    const giveaway = {
      id: nextId('gw'),
      guildId: clean(guildId, 30),
      title: clean(title, 160),
      prize: {
        type: prizeType,
        label: clean(prize.label, 200),
        roleId: clean(prize.roleId, 30),
        // เก็บเฉพาะค่าที่ต้องใช้แจกจริง ไม่เก็บสิทธิ์ดิบไว้เกินจำเป็น
        value: prize.value === undefined ? null : prize.value
      },
      startsAt: new Date(startMs).toISOString(),
      endsAt: new Date(endMs).toISOString(),
      winnerCount: winners,
      minAccountAgeDays: Math.max(0, Math.floor(Number(minAccountAgeDays) || 0)),
      requiredRoleId: clean(requiredRoleId, 30),
      claimWindowDays: Math.max(1, Math.floor(Number(claimWindowDays) || 7)),
      createdBy: clean(createdBy, 30),
      status: 'open', // open -> closed -> drawn | cancelled
      entrants: [], // { userId, enteredAt, signalHash }
      draw: null, // { seed, entrantsHash, winners: [{userId, claimId, claimedAt}], drawnAt, drawnBy }
      createdAt: new Date(now()).toISOString()
    };
    state.giveaways.set(giveaway.id, giveaway);
    return { ok: true, giveaway: publicGiveaway(giveaway) };
  }

  function publicGiveaway(g) {
    if (!g) return null;
    return {
      id: g.id,
      guildId: g.guildId,
      title: g.title,
      prize: { ...g.prize },
      startsAt: g.startsAt,
      endsAt: g.endsAt,
      winnerCount: g.winnerCount,
      minAccountAgeDays: g.minAccountAgeDays,
      requiredRoleId: g.requiredRoleId,
      status: g.status,
      entrantCount: g.entrants.length,
      draw: g.draw
        ? {
            seed: g.draw.seed,
            entrantsHash: g.draw.entrantsHash,
            drawnAt: g.draw.drawnAt,
            winners: g.draw.winners.map(w => ({ userId: w.userId, claimed: Boolean(w.claimedAt) }))
          }
        : null,
      createdAt: g.createdAt
    };
  }

  function getGiveaway(id) {
    const g = state.giveaways.get(clean(id, 80));
    return g ? { ok: true, giveaway: publicGiveaway(g) } : fail('not_found', 'ไม่พบกิจกรรมนี้');
  }

  // signalHash: แฮชของสัญญาณกันบัญชีซ้ำที่ผู้เรียกทำมาแล้ว (ห้ามส่ง IP/อุปกรณ์ดิบ)
  function enterGiveaway(id, { userId = '', isBot = false, accountCreatedAt = '', roleIds = [], signalHash = '' } = {}) {
    const g = state.giveaways.get(clean(id, 80));
    if (!g) return fail('not_found', 'ไม่พบกิจกรรมนี้');
    const uid = clean(userId, 30);
    if (!uid) return fail('user_required', 'ต้องใส่ผู้เข้าร่วม');
    if (isBot) return fail('bot_forbidden', 'บอทเข้าร่วมกิจกรรมไม่ได้');
    const nowMs = now();
    if (g.status !== 'open' || nowMs < Date.parse(g.startsAt)) {
      return fail('not_open', 'กิจกรรมยังไม่เปิดรับผู้เข้าร่วม');
    }
    if (nowMs >= Date.parse(g.endsAt)) return fail('ended', 'กิจกรรมปิดรับแล้ว');
    if (g.entrants.some(e => e.userId === uid)) {
      return fail('already_entered', 'คุณเข้าร่วมกิจกรรมนี้แล้ว เข้าได้ครั้งเดียวครับ');
    }
    if (g.minAccountAgeDays > 0) {
      const createdMs = Date.parse(accountCreatedAt);
      if (!Number.isFinite(createdMs)) {
        return fail('account_age_unknown', 'ตรวจอายุบัญชีไม่ได้ เลยเข้าร่วมไม่ได้ (กันบัญชีซ้ำ)');
      }
      if (nowMs - createdMs < g.minAccountAgeDays * DAY_MS) {
        return fail('account_too_new', `บัญชีต้องมีอายุอย่างน้อย ${g.minAccountAgeDays} วันถึงเข้าร่วมได้ (กันบัญชีซ้ำ)`);
      }
    }
    if (g.requiredRoleId && !(Array.isArray(roleIds) && roleIds.map(String).includes(g.requiredRoleId))) {
      return fail('required_role_missing', 'กิจกรรมนี้เฉพาะสมาชิกที่มียศที่กำหนด');
    }
    const signal = clean(signalHash, 128);
    if (signal && g.entrants.some(e => e.signalHash && e.signalHash === signal)) {
      return fail('possible_alt_account', 'สัญญาณบัญชีซ้ำกับผู้เข้าร่วมอื่น เลยเข้าร่วมไม่ได้ ถ้าเข้าใจผิดติดต่อทีมงานครับ');
    }
    g.entrants.push({ userId: uid, enteredAt: new Date(nowMs).toISOString(), signalHash: signal });
    return { ok: true, entrantCount: g.entrants.length };
  }

  function closeGiveaway(id, { closedBy = '' } = {}) {
    const g = state.giveaways.get(clean(id, 80));
    if (!g) return fail('not_found', 'ไม่พบกิจกรรมนี้');
    if (g.status === 'drawn') return fail('already_drawn', 'จับรางวัลไปแล้ว ปิดซ้ำไม่ได้');
    if (g.status === 'cancelled') return fail('cancelled', 'กิจกรรมถูกยกเลิกแล้ว');
    g.status = 'closed';
    g.closedBy = clean(closedBy, 30);
    return { ok: true, giveaway: publicGiveaway(g) };
  }

  function cancelGiveaway(id, { reason = '' } = {}) {
    const g = state.giveaways.get(clean(id, 80));
    if (!g) return fail('not_found', 'ไม่พบกิจกรรมนี้');
    if (g.status === 'drawn') return fail('already_drawn', 'จับรางวัลไปแล้ว ยกเลิกไม่ได้');
    g.status = 'cancelled';
    g.cancelReason = clean(reason, 300);
    return { ok: true, giveaway: publicGiveaway(g) };
  }

  // จับรางวัล: ต้องปิดรับก่อน (หมดเวลาหรือแอดมินปิด) จับซ้ำคืนผลเดิมเสมอ
  // seed ไม่ส่งมา = สุ่มให้ แล้วประกาศ seed ในผลลัพธ์เพื่อตรวจซ้ำ
  function drawWinners(id, { seed = '', drawnBy = '' } = {}) {
    const g = state.giveaways.get(clean(id, 80));
    if (!g) return fail('not_found', 'ไม่พบกิจกรรมนี้');
    if (g.status === 'cancelled') return fail('cancelled', 'กิจกรรมถูกยกเลิกแล้ว');
    if (g.draw) {
      return { ok: true, alreadyDrawn: true, giveaway: publicGiveaway(g), announcement: formatAnnouncement(g) };
    }
    const nowMs = now();
    if (g.status === 'open' && nowMs < Date.parse(g.endsAt)) {
      return fail('still_open', 'กิจกรรมยังเปิดรับอยู่ ปิดรับก่อนจับรางวัลครับ');
    }
    if (!g.entrants.length) return fail('no_entrants', 'ไม่มีผู้เข้าร่วม จับรางวัลไม่ได้');

    const finalSeed = clean(seed, 200) || randomBytes(16).toString('hex');
    const entrantIds = g.entrants.map(e => e.userId);
    const winnerIds = drawOrder(entrantIds, finalSeed).slice(0, Math.min(g.winnerCount, entrantIds.length));
    g.status = 'drawn';
    g.draw = {
      seed: finalSeed,
      entrantsHash: entrantsHash(entrantIds),
      entrantIds: [...entrantIds],
      winners: winnerIds.map(userId => ({
        userId,
        claimId: 'claim_' + hashHex(`${g.id}:${finalSeed}:${userId}`).slice(0, 16),
        claimedAt: null
      })),
      drawnAt: new Date(nowMs).toISOString(),
      drawnBy: clean(drawnBy, 30),
      claimDeadline: new Date(nowMs + g.claimWindowDays * DAY_MS).toISOString()
    };
    return { ok: true, alreadyDrawn: false, giveaway: publicGiveaway(g), announcement: formatAnnouncement(g) };
  }

  function formatAnnouncement(giveawayOrId) {
    const g = typeof giveawayOrId === 'string'
      ? state.giveaways.get(clean(giveawayOrId, 80))
      : giveawayOrId;
    if (!g) return '';
    if (!g.draw) {
      return `🎁 กิจกรรมแจกรางวัล: ${g.title}\nรางวัล: ${g.prize.label} (${g.winnerCount} รางวัล)\nปิดรับ: ${g.endsAt} · ผู้เข้าร่วมตอนนี้ ${g.entrants.length} คน\nกดเข้าร่วมได้เลย บัญชีเดียวเข้าได้ครั้งเดียวครับ`;
    }
    const winners = g.draw.winners.map((w, i) => `${i + 1}. <@${w.userId}>`).join('\n');
    return [
      `🎉 ประกาศผลกิจกรรม: ${g.title}`,
      `รางวัล: ${g.prize.label}`,
      `ผู้ชนะ:\n${winners}`,
      `ผู้ชนะกดรับรางวัลภายใน ${g.claimWindowDays} วัน (รับได้ครั้งเดียว)`,
      `ตรวจผลสุ่มซ้ำได้: seed=${g.draw.seed} · entrants=${g.entrants.length} · hash=${g.draw.entrantsHash.slice(0, 16)}…`
    ].join('\n');
  }

  // เปิดสิทธิ์รางวัลครั้งเดียว: คืน claim ให้ ตัวประสานงานหลัก ไปแจกจริง
  function claimPrize(id, { userId = '' } = {}) {
    const g = state.giveaways.get(clean(id, 80));
    if (!g) return fail('not_found', 'ไม่พบกิจกรรมนี้');
    if (!g.draw) return fail('not_drawn', 'ยังไม่ได้จับรางวัล');
    const uid = clean(userId, 30);
    const winner = g.draw.winners.find(w => w.userId === uid);
    if (!winner) return fail('not_winner', 'คุณไม่ได้เป็นผู้ชนะกิจกรรมนี้ครับ');
    if (winner.claimedAt) return fail('already_claimed', 'รางวัลนี้เปิดสิทธิ์ไปแล้ว รับซ้ำไม่ได้ครับ');
    if (now() > Date.parse(g.draw.claimDeadline)) {
      return fail('claim_expired', 'หมดเวลารับรางวัลแล้ว ติดต่อทีมงานครับ');
    }
    winner.claimedAt = new Date(now()).toISOString();
    return {
      ok: true,
      claimId: winner.claimId,
      prize: { ...g.prize },
      userId: uid,
      claimedAt: winner.claimedAt
    };
  }

  // ----- ห้องฝากแจกผลงานชุมชน -----
  function submitWork({
    authorId = '', authorName = '', title = '', description = '',
    kind = 'other', url = '', license = '', credit = '', tags = [],
    attestOwnWork = false
  } = {}) {
    const uid = clean(authorId, 30);
    if (!uid) return fail('author_required', 'ต้องล็อกอินก่อนฝากผลงาน');
    if (!clean(title, 160)) return fail('title_required', 'ต้องตั้งชื่อผลงาน');
    if (!WORK_KINDS.includes(clean(kind, 20))) {
      return fail('invalid_kind', `ประเภทผลงานต้องเป็น ${WORK_KINDS.join('/')}`);
    }
    if (!attestOwnWork) {
      return fail('attestation_required', 'ต้องยืนยันว่าเป็นผลงานของตัวเองหรือมีสิทธิ์เผยแพร่ก่อนส่ง');
    }
    const violations = validateWorkContent({ title, description, url, license, credit, tags });
    if (violations.length) {
      return fail('content_violation', violationLabels(violations).join(' · '), { violations });
    }
    const nowMs = now();
    const today = bangkokDayKey(nowMs);
    const submittedToday = [...state.works.values()]
      .filter(w => w.authorId === uid && bangkokDayKey(Date.parse(w.createdAt)) === today).length;
    if (submittedToday >= 3) return fail('daily_limit', 'ส่งผลงานได้วันละ 3 ชิ้นครับ พรุ่งนี้ค่อยส่งเพิ่มนะ');
    const duplicate = [...state.works.values()].some(w =>
      w.authorId === uid
      && w.title.toLowerCase() === clean(title, 160).toLowerCase()
      && (w.status === 'pending' || w.status === 'approved'));
    if (duplicate) return fail('duplicate_work', 'คุณส่งผลงานชื่อนี้ไว้แล้ว รอทีมงานตรวจก่อนครับ');

    const work = {
      id: nextId('work'),
      authorId: uid,
      authorName: clean(authorName, 80) || 'สมาชิกชุมชน',
      title: clean(title, 160),
      description: clean(description, 1000),
      kind: clean(kind, 20),
      url: clean(url, 600),
      license: clean(license, 20),
      credit: clean(credit, 200),
      tags: (Array.isArray(tags) ? tags : []).map(t => clean(t, 40)).filter(Boolean).slice(0, 8),
      status: 'pending', // pending -> approved | rejected
      downloads: 0,
      moderation: null,
      createdAt: new Date(nowMs).toISOString()
    };
    state.works.set(work.id, work);
    return { ok: true, work: publicWork(work) };
  }

  function creditLine(work) {
    if (work.license === 'cc-by' || work.license === 'permission') {
      return `ผลงานโดย ${work.credit} · เผยแพร่โดย ${work.authorName} (${work.license === 'cc-by' ? 'CC-BY' : 'ได้รับอนุญาต'})`;
    }
    if (work.license === 'cc0') return `ผลงาน CC0 · แบ่งปันโดย ${work.authorName}`;
    return `ผลงานโดย ${work.authorName}`;
  }

  function publicWork(work, { includeModeration = false } = {}) {
    if (!work) return null;
    return {
      id: work.id,
      authorId: work.authorId,
      authorName: work.authorName,
      title: work.title,
      description: work.description,
      kind: work.kind,
      url: work.url,
      license: work.license,
      credit: work.credit,
      creditLine: creditLine(work),
      tags: [...work.tags],
      status: work.status,
      downloads: work.downloads,
      createdAt: work.createdAt,
      ...(includeModeration ? { moderation: work.moderation } : {})
    };
  }

  function moderateWork(id, { moderatorId = '', decision = '', reason = '' } = {}) {
    const work = state.works.get(clean(id, 80));
    if (!work) return fail('not_found', 'ไม่พบผลงานนี้');
    if (work.status !== 'pending') {
      return fail('already_moderated', work.status === 'approved'
        ? (decision === 'approve' ? 'อนุมัติผลงานนี้ไปแล้ว กดซ้ำไม่ได้' : 'อนุมัติผลงานนี้ไปแล้ว ปฏิเสธซ้ำไม่ได้')
        : work.status === 'rejected'
          ? (decision === 'reject' ? 'ปฏิเสธผลงานนี้ไปแล้ว กดซ้ำไม่ได้' : 'ปฏิเสธผลงานนี้ไปแล้ว อนุมัติซ้ำไม่ได้')
          : 'ผลงานนี้ตรวจไปแล้ว');
    }
    const modId = clean(moderatorId, 30);
    if (!modId) return fail('moderator_required', 'ต้องใส่ผู้ตรวจผลงาน');
    if (modId === work.authorId) return fail('self_moderation_forbidden', 'อนุมัติผลงานตัวเองไม่ได้ ให้ทีมงานคนอื่นตรวจครับ');
    if (decision !== 'approve' && decision !== 'reject') {
      return fail('invalid_decision', 'decision ต้องเป็น approve หรือ reject');
    }
    if (decision === 'reject' && !clean(reason, 300)) {
      return fail('reason_required', 'ปฏิเสธผลงานต้องบอกเหตุผลให้ผู้สร้างแก้ได้');
    }
    // ตรวจกฎเนื้อหาซ้ำตอนอนุมัติ (กันข้อมูลถูกแก้ระหว่างรอตรวจ)
    if (decision === 'approve') {
      const violations = validateWorkContent(work);
      if (violations.length) {
        return fail('content_violation', violationLabels(violations).join(' · '), { violations });
      }
    }
    work.status = decision === 'approve' ? 'approved' : 'rejected';
    work.moderation = {
      moderatorId: modId,
      decision,
      reason: clean(reason, 300),
      at: new Date(now()).toISOString()
    };
    return { ok: true, work: publicWork(work, { includeModeration: true }) };
  }

  function listWorks({ status = 'approved', kind = '', limit = 50 } = {}) {
    // สาธารณะเห็นเฉพาะ approved เสมอ — pending/rejected ต้องขอแบบระบุสถานะ
    // จากฝั่งทีมงานเท่านั้น (ผู้เรียกเป็นคนคุมสิทธิ์การเข้าถึง endpoint)
    return [...state.works.values()]
      .filter(w => w.status === status)
      .filter(w => !kind || w.kind === kind)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, Math.max(1, Math.min(200, Math.floor(limit) || 50)))
      .map(w => publicWork(w, { includeModeration: status !== 'approved' }));
  }

  function getWork(id) {
    const work = state.works.get(clean(id, 80));
    return work ? { ok: true, work: publicWork(work) } : fail('not_found', 'ไม่พบผลงานนี้');
  }

  // นับยอดโหลดกันซ้ำรายวัน เจ้าของโหลดเองไม่นับ
  function recordDownload(id, { userId = '' } = {}) {
    const work = state.works.get(clean(id, 80));
    if (!work) return fail('not_found', 'ไม่พบผลงานนี้');
    if (work.status !== 'approved') return fail('not_approved', 'ผลงานนี้ยังไม่ผ่านการอนุมัติ โหลดไม่ได้');
    const uid = clean(userId, 30);
    if (!uid) return fail('user_required', 'ต้องล็อกอินก่อนโหลดผลงาน');
    if (uid === work.authorId) {
      return { ok: true, counted: false, reason: 'owner_download', downloads: work.downloads, creditLine: creditLine(work) };
    }
    const key = `${work.id}:${uid}:${bangkokDayKey(now())}`;
    if (state.downloadLog.has(key)) {
      return { ok: true, counted: false, reason: 'already_counted_today', downloads: work.downloads, creditLine: creditLine(work) };
    }
    state.downloadLog.set(key, true);
    work.downloads += 1;
    return { ok: true, counted: true, downloads: work.downloads, creditLine: creditLine(work) };
  }

  // ----- เก็บ/คืน state (ตัวประสานงานหลัก เป็นคน persist) -----
  function exportState() {
    return JSON.parse(JSON.stringify({
      giveaways: [...state.giveaways.values()],
      works: [...state.works.values()],
      downloadLog: [...state.downloadLog.keys()]
    }));
  }

  function importState(raw) {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    state.giveaways.clear();
    state.works.clear();
    state.downloadLog.clear();
    for (const g of Array.isArray(data?.giveaways) ? data.giveaways : []) {
      if (g?.id) state.giveaways.set(g.id, g);
    }
    for (const w of Array.isArray(data?.works) ? data.works : []) {
      if (w?.id) state.works.set(w.id, w);
    }
    for (const key of Array.isArray(data?.downloadLog) ? data.downloadLog : []) {
      state.downloadLog.set(String(key), true);
    }
    return { ok: true, giveaways: state.giveaways.size, works: state.works.size };
  }

  return {
    createGiveaway,
    getGiveaway,
    enterGiveaway,
    closeGiveaway,
    cancelGiveaway,
    drawWinners,
    formatAnnouncement,
    claimPrize,
    submitWork,
    moderateWork,
    listWorks,
    getWork,
    recordDownload,
    exportState,
    importState
  };
}
