// Rust ledger promotion gate + public status/changelog (round 5 P0).
//
// The Rust double-entry ledger (rust/meovv-core) ran in shadow mode:
// compare balances, report diffs, never touch real money. Promotion to
// source of truth must be earned, not flipped: consecutive clean shadow
// runs over a minimum window, zero total diff, then an explicit owner
// decision. Rollback is always one step back to shadow/legacy and is
// recorded. This module is the Node-side gate และบันทึกการกระทำ record; the Rust
// service stays the ledger itself. No real money moves here.

export const LEDGER_MODES = Object.freeze(['legacy', 'shadow', 'primary']);
export const PROMOTION_REQUIREMENTS = Object.freeze({
  minCleanRuns: 7,
  minWindowHours: 24 * 7,
  maxTotalAbsDiffSatang: 0
});

function clean(v, max = 200) {
  return String(v ?? '').trim().slice(0, max);
}

/**
 * ประเมินสิทธิ์เลื่อนเป็น primary จากประวัติ shadow run
 * runs: [{ at, matched, mismatched, totalAbsDiffSatang }] เก่า->ใหม่หรือใหม่->เก่าก็ได้
 */
export function evaluatePromotion(runs = [], requirements = PROMOTION_REQUIREMENTS, nowMs = Date.now()) {
  const sorted = (Array.isArray(runs) ? runs : [])
    .filter(r => Number.isFinite(Date.parse(r?.at || '')))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  let streak = 0;
  let streakStartMs = null;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const run = sorted[i];
    const cleanRun = Number(run.mismatched || 0) === 0
      && Number(run.totalAbsDiffSatang || 0) <= requirements.maxTotalAbsDiffSatang;
    if (!cleanRun) break;
    streak++;
    streakStartMs = Date.parse(run.at);
  }
  // ช่วงพิสูจน์จบที่รอบล่าสุดของ streak ไม่ใช่เวลาปัจจุบัน
  // รอบเก่าค้างเฉย ๆ โดยไม่มีข้อมูลใหม่ต้องไม่ผ่านเกณฑ์เอง
  const streakEndMs = streak > 0 ? Date.parse(sorted[sorted.length - 1].at) : null;
  const windowHours = streakStartMs === null || streakEndMs === null
    ? 0
    : Math.max(0, (streakEndMs - streakStartMs) / 3_600_000);
  const reasonsTh = [];
  if (streak < requirements.minCleanRuns) {
    reasonsTh.push(`shadow ตรงต่อเนื่อง ${streak}/${requirements.minCleanRuns} รอบ`);
  }
  if (windowHours < requirements.minWindowHours) {
    reasonsTh.push(`ช่วงพิสูจน์ ${Math.floor(windowHours)}/${requirements.minWindowHours} ชั่วโมง`);
  }
  return {
    eligible: reasonsTh.length === 0,
    cleanStreak: streak,
    windowHours: Math.round(windowHours * 10) / 10,
    requirements: { ...requirements },
    reasonsTh,
    noteTh: reasonsTh.length === 0
      ? 'ยอดตรงต่อเนื่องครบเงื่อนไข เจ้าของร้านกดเลื่อน Rust ledger เป็นแหล่งความจริงได้ พร้อมทางย้อนกลับทันที'
      : 'ยังเลื่อนไม่ได้ ต้องให้ยอด shadow ตรงต่อเนื่องครบเงื่อนไขก่อน ไม่เร่งตัดเงินจริง'
  };
}

export function createLedgerPromotion(db, { now = Date.now } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new Error('createLedgerPromotion ต้องได้รับ db (node:sqlite)');
  db.exec(`
    CREATE TABLE IF NOT EXISTS ledger_shadow_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL DEFAULT 'rust-shadow',
      matched INTEGER NOT NULL DEFAULT 0,
      mismatched INTEGER NOT NULL DEFAULT 0,
      total_abs_diff_satang INTEGER NOT NULL DEFAULT 0,
      at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ledger_mode (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      mode TEXT NOT NULL DEFAULT 'shadow',
      decided_by TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ledger_mode_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_mode TEXT NOT NULL,
      to_mode TEXT NOT NULL,
      decided_by TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rust_shadow_cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      domain TEXT NOT NULL,
      clean INTEGER NOT NULL DEFAULT 0,
      diff_json TEXT NOT NULL DEFAULT '[]',
      risk_flags_json TEXT NOT NULL DEFAULT '[]',
      cause TEXT NOT NULL DEFAULT '',
      ref TEXT NOT NULL DEFAULT '',
      at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rust_shadow_cases_domain_at
      ON rust_shadow_cases(domain, at);
    CREATE TABLE IF NOT EXISTS rust_shadow_domain_approvals (
      domain TEXT PRIMARY KEY,
      decided_by TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      at TEXT NOT NULL
    );
  `);
  const iso = ms => new Date(ms).toISOString();
  if (!db.prepare('SELECT id FROM ledger_mode WHERE id = 1').get()) {
    db.prepare("INSERT INTO ledger_mode (id, mode, updated_at) VALUES (1, 'shadow', ?)").run(iso(now()));
  }

  function recordShadowRun({ source = 'rust-shadow', matched = 0, mismatched = 0, totalAbsDiffSatang = 0, at = '' } = {}) {
    const atIso = at && Number.isFinite(Date.parse(at)) ? new Date(Date.parse(at)).toISOString() : iso(now());
    const info = db.prepare(`INSERT INTO ledger_shadow_runs
      (source, matched, mismatched, total_abs_diff_satang, at) VALUES (?, ?, ?, ?, ?)`)
      .run(clean(source, 60), Math.max(0, Math.floor(matched) || 0),
        Math.max(0, Math.floor(mismatched) || 0),
        Math.max(0, Math.floor(totalAbsDiffSatang) || 0), atIso);
    return { ok: true, runId: Number(info.lastInsertRowid), at: atIso };
  }
  function listShadowRuns(limit = 100) {
    return db.prepare('SELECT * FROM ledger_shadow_runs ORDER BY at DESC LIMIT ?')
      .all(Math.max(1, Math.min(500, limit)))
      .map(r => ({
        id: r.id, source: r.source, matched: r.matched, mismatched: r.mismatched,
        totalAbsDiffSatang: r.total_abs_diff_satang, at: r.at
      }));
  }
  function getMode() {
    const row = db.prepare('SELECT * FROM ledger_mode WHERE id = 1').get();
    return {
      mode: row?.mode || 'shadow',
      decidedBy: row?.decided_by || '',
      reason: row?.reason || '',
      updatedAt: row?.updated_at || null,
      sourceOfTruthTh: row?.mode === 'primary'
        ? 'Rust ledger เป็นแหล่งความจริงยอดเงิน'
        : row?.mode === 'shadow'
          ? 'ระบบเดิมเป็นแหล่งความจริง Rust ledger เทียบยอดโหมดเงา'
          : 'ระบบเดิมเป็นแหล่งความจริงอย่างเดียว'
    };
  }
  function setMode(toMode, { decidedBy = '', reason = '', force = false } = {}) {
    if (!LEDGER_MODES.includes(toMode)) {
      return { ok: false, code: 'invalid_mode', reasonTh: `โหมดต้องเป็น ${LEDGER_MODES.join('/')}` };
    }
    const current = getMode().mode;
    if (current === toMode) return { ok: true, duplicate: true, mode: getMode() };
    // เลื่อนขึ้น primary ต้องผ่านเกณฑ์ shadow เสมอ ย้อนกลับลงทำได้ทันทีทุกเมื่อ
    if (toMode === 'primary' && !force) {
      const verdict = evaluatePromotion(listShadowRuns(200), PROMOTION_REQUIREMENTS, now());
      if (!verdict.eligible) {
        return {
          ok: false, code: 'promotion_not_eligible',
          reasonTh: `ยังเลื่อนเป็นแหล่งความจริงไม่ได้: ${verdict.reasonsTh.join(' · ')}`,
          verdict
        };
      }
    }
    if (toMode === 'primary' && force && !clean(reason, 300)) {
      return { ok: false, code: 'reason_required', reasonTh: 'บังคับเลื่อนข้ามเกณฑ์ต้องระบุเหตุผลเพื่อบันทึกตรวจสอบ' };
    }
    const at = iso(now());
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE ledger_mode SET mode = ?, decided_by = ?, reason = ?, updated_at = ? WHERE id = 1')
        .run(toMode, clean(decidedBy, 60), clean(reason, 300), at);
      db.prepare(`INSERT INTO ledger_mode_history (from_mode, to_mode, decided_by, reason, at)
        VALUES (?, ?, ?, ?, ?)`).run(current, toMode, clean(decidedBy, 60), clean(reason, 300), at);
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }
    return { ok: true, duplicate: false, fromMode: current, mode: getMode() };
  }
  // เก็บผลเทียบพฤติกรรมรายเคสจากธุรกรรมจริง แยกสาย อ่านอย่างเดียว
  // ref เก็บเฉพาะรหัสอ้างอิงธุรกรรม ไม่เก็บชื่อ เบอร์ หรือข้อมูลส่วนตัว
  function recordCommerceRun(result = {}, { refs = [], at = '' } = {}) {
    const rows = Array.isArray(result.results) ? result.results.slice(0, 200) : [];
    if (!rows.length) return { ok: false, recorded: 0, reason: 'no_results' };
    const atIso = at && Number.isFinite(Date.parse(at)) ? new Date(Date.parse(at)).toISOString() : iso(now());
    const stmt = db.prepare(`INSERT INTO rust_shadow_cases
      (domain, clean, diff_json, risk_flags_json, cause, ref, at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    db.exec('BEGIN IMMEDIATE');
    try {
      rows.forEach((row, i) => {
        const diffs = Array.isArray(row?.diffs) ? row.diffs.slice(0, 20) : [];
        const cleanCase = row?.clean === true && diffs.length === 0 && !row?.error;
        stmt.run(
          clean(row?.domain || 'unknown', 60) || 'unknown',
          cleanCase ? 1 : 0,
          JSON.stringify(diffs.map(d => ({
            field: clean(d?.field, 60), node: clean(d?.node, 120), rust: clean(d?.rust, 120)
          }))),
          JSON.stringify((Array.isArray(row?.rust?.riskFlags) ? row.rust.riskFlags : [])
            .slice(0, 20).map(f => clean(f, 80))),
          cleanCase ? '' : clean(row?.error ? 'unknown_domain' : 'rule_diff', 60),
          clean(refs[i] || row?.ref || '', 80),
          atIso
        );
      });
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }
    return { ok: true, recorded: rows.length, at: atIso, decidesMoney: false };
  }

  function commerceSummary() {
    const rows = db.prepare(`
      SELECT domain, COUNT(*) AS total, SUM(clean) AS matched,
        SUM(CASE WHEN clean = 0 THEN 1 ELSE 0 END) AS mismatched,
        MIN(at) AS first_at, MAX(at) AS last_at
      FROM rust_shadow_cases GROUP BY domain ORDER BY domain
    `).all();
    const approvals = new Map(db.prepare('SELECT * FROM rust_shadow_domain_approvals').all()
      .map(r => [r.domain, { decidedBy: r.decided_by, reason: r.reason, at: r.at }]));
    return rows.map(r => {
      const recent = db.prepare(
        'SELECT clean, at FROM rust_shadow_cases WHERE domain = ? ORDER BY at DESC, id DESC LIMIT 200'
      ).all(r.domain);
      let cleanStreak = 0;
      for (const c of recent) {
        if (!c.clean) break;
        cleanStreak++;
      }
      const windowHours = cleanStreak > 1
        ? Math.max(0, (Date.parse(recent[0].at) - Date.parse(recent[cleanStreak - 1].at)) / 3_600_000)
        : 0;
      const openDiffs = cleanStreak === 0 && recent.length ? 1 : 0;
      return {
        domain: r.domain,
        total: Number(r.total || 0),
        matched: Number(r.matched || 0),
        mismatched: Number(r.mismatched || 0),
        zeroDiff: Number(r.mismatched || 0) === 0,
        cleanStreak,
        windowHours: Math.round(windowHours * 10) / 10,
        firstAt: r.first_at,
        lastAt: r.last_at,
        // อนุมัติรายสายได้เมื่อเคสล่าสุดตรงต่อเนื่องครบและไม่มีเคสต่างค้างหลัง streak
        eligibleForOwnerApproval: cleanStreak >= 50 && windowHours >= 24 * 7 && openDiffs === 0,
        approval: approvals.get(r.domain) || null,
        decidesMoney: false
      };
    });
  }

  function approveDomain(domain, { decidedBy = '', reason = '' } = {}) {
    const cleanDomain = clean(domain, 60);
    const summary = commerceSummary().find(s => s.domain === cleanDomain);
    if (!summary) return { ok: false, code: 'domain_not_found', reasonTh: 'ยังไม่มีเคสเงาของสายนี้' };
    if (!summary.eligibleForOwnerApproval) {
      return {
        ok: false, code: 'domain_not_eligible',
        reasonTh: `สาย ${cleanDomain} ยังอนุมัติไม่ได้ ต้องตรงต่อเนื่องอย่างน้อย 50 เคสครบ 7 วันและไม่มีเคสต่างค้าง (ตอนนี้ตรงต่อเนื่อง ${summary.cleanStreak} เคส ${summary.windowHours} ชั่วโมง)`,
        summary
      };
    }
    if (!clean(decidedBy, 60)) return { ok: false, code: 'decided_by_required', reasonTh: 'ต้องระบุเจ้าของผู้อนุมัติรายสาย' };
    db.prepare(`INSERT INTO rust_shadow_domain_approvals (domain, decided_by, reason, at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(domain) DO UPDATE SET decided_by = excluded.decided_by,
        reason = excluded.reason, at = excluded.at`)
      .run(cleanDomain, clean(decidedBy, 60), clean(reason, 300), iso(now()));
    return { ok: true, domain: cleanDomain, summary: commerceSummary().find(s => s.domain === cleanDomain) };
  }

  function status() {
    const runs = listShadowRuns(200);
    return {
      ...getMode(),
      promotion: evaluatePromotion(runs, PROMOTION_REQUIREMENTS, now()),
      recentRuns: runs.slice(0, 10),
      commerceByDomain: commerceSummary(),
      rollbackTh: 'ย้อนกลับได้ทันทีหนึ่งขั้นเป็น shadow หรือ legacy โดยไม่แก้ยอดเงิน ประวัติการตัดสินใจเก็บครบ'
    };
  }
  return {
    recordShadowRun, listShadowRuns, getMode, setMode, status,
    recordCommerceRun, commerceSummary, approveDomain
  };
}

// --- หน้าสถานะระบบ + บันทึกการเปลี่ยนแปลงสาธารณะ ---
export const STATUS_COMPONENTS = Object.freeze([
  { id: 'web', labelTh: 'เว็บไซต์และร้านค้า' },
  { id: 'bot', labelTh: 'บอท Discord' },
  { id: 'ai', labelTh: 'meovv AI' },
  { id: 'payments', labelTh: 'ชำระเงิน PromptPay/TrueMoney' },
  { id: 'ledger', labelTh: 'บัญชีแยกประเภท Rust' }
]);

export const PUBLIC_CHANGELOG = Object.freeze([
  {
    date: '2026-12-21',
    titleTh: 'รอบห้า: เงินและตัวเลขต้องเชื่อถือได้',
    itemsTh: [
      'SLA จ่ายเงินครีเอเตอร์และยอดค้างจ่ายสาธารณะแบบไม่ระบุตัวตน',
      'ตรวจสลิปสี่ชั้น บัญชี ยอด ซ้ำ เวลา พร้อมรายงานกระทบยอด',
      'หน้า AI โชว์เฉพาะโมเดลที่ใช้ได้จริง แชทสลับเจ้าอัตโนมัติทุกเจ้าที่ตั้งค่าไว้',
      'สร้างรูปตรงคำสั่งไทยมากขึ้น เจ้าฟรีติดป้ายอาจมีลายน้ำชัดเจน'
    ]
  },
  {
    date: '2026-12-21',
    titleTh: 'รอบสี่: รวม meovv AI และ เครื่องมือครีเอเตอร์',
    itemsTh: [
      'หน้า AI แชทไทย โมเดล บุคลิก ความจำ สร้างรูป ใช้ร่วมเว็บและบอท',
      'จ่ายแพ็กผ่านแชทเปิดสิทธิ์ฝั่งเว็บ ส่งรูปสลิปในแชทได้',
      'เทมเพลตแฟนด้อมไทยต้นฉบับ ชุดตรวจแจกรางวัลถูกกฎ'
    ]
  },
  {
    date: '2026-12-21',
    titleTh: 'รอบสาม: ความปลอดภัยแอดมินและร้านใน Discord',
    itemsTh: [
      'ปุ่มเสี่ยงทุกปุ่มมีหน้าต่างยืนยันและเลิกทำได้',
      'ร้านค้า Components V2 ใน Discord จ่าย QR เห็นเฉพาะผู้ซื้อ',
      'เกมการ์ดลูมาดริฟต์ซีซัน battle pass ไม่ขายสุ่ม กิลด์ raid'
    ]
  }
]);

/** สถานะสาธารณะจากสัญญาณจริงที่ผู้เรียกส่งมา ไม่แต่งสถานะเขียวเอง */
export function buildPublicStatus({ dbOk = false, botRunning = false, botNoteTh = '', aiConfigured = false, ledgerMode = 'shadow', nowMs = Date.now() } = {}) {
  const components = STATUS_COMPONENTS.map(c => {
    let status = 'operational';
    let noteTh = 'ทำงานปกติ';
    if (c.id === 'web' && !dbOk) { status = 'outage'; noteTh = 'ฐานข้อมูลตอบไม่ได้'; }
    // บอทไม่ทำงานต้องบอกสาเหตุจริงจากสถานะกลาง ไม่เหลือแค่คำว่าออฟไลน์
    // ข้อความสาเหตุไม่มีค่ากุญแจอยู่แล้ว เป็นคำแนะนำให้แก้ที่ไหนเท่านั้น
    if (c.id === 'bot' && !botRunning) { status = 'degraded'; noteTh = String(botNoteTh || '').slice(0, 400) || 'บอทออฟไลน์หรือกำลังเริ่มใหม่'; }
    if (c.id === 'ai' && !aiConfigured) { status = 'degraded'; noteTh = 'ยังไม่ได้ตั้ง key เจ้า AI บนเซิร์ฟเวอร์นี้'; }
    if (c.id === 'payments' && !dbOk) { status = 'outage'; noteTh = 'รับชำระเงินไม่ได้ชั่วคราว'; }
    if (c.id === 'ledger') {
      noteTh = ledgerMode === 'primary'
        ? 'Rust ledger เป็นแหล่งความจริง'
        : 'โหมดเงาเทียบยอด ยังไม่ตัดเงินจริง';
    }
    return { ...c, status, noteTh };
  });
  const overall = components.some(c => c.status === 'outage')
    ? 'outage'
    : components.some(c => c.status === 'degraded') ? 'degraded' : 'operational';
  return {
    overall,
    overallTh: overall === 'operational' ? 'ทุกระบบทำงานปกติ'
      : overall === 'degraded' ? 'บางระบบทำงานได้จำกัด' : 'มีระบบขัดข้อง',
    components,
    changelog: PUBLIC_CHANGELOG,
    updatedAt: new Date(nowMs).toISOString()
  };
}
