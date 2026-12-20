// Ops center (round 5 P0): admin exception center, AI provider
// dashboard + citation/memory controls, live-ops economy + A/B tests.
//
// Leaders do not hunt problems page by page: one exception queue sorted
// by severity with bulk export and alerts. AI answers must cite real
// sources and memory must be user-controlled. Game economy needs
// sink/faucet visibility and experiments need deterministic assignment.
import crypto from 'node:crypto';

function money(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}
function clean(v, max = 200) {
  return String(v ?? '').trim().slice(0, max);
}

/**
 * รวมงานผิดปกติจากทุกะบบเป็นคิวเดียว เรียง critical -> warning -> info
 * input ทุกตัวเป็นข้อมูลจริงจากระบบเดิม ไม่มีข้อมูล = ไม่มีรายการแต่ง
 */
export function buildExceptionCenter({
  payoutPlan = null,
  reconciliation = null,
  refundCases = [],
  orders = [],
  aiProviders = [],
  ledger = null,
  lowStock = [],
  nowMs = Date.now()
} = {}) {
  const items = [];
  const add = (severity, kind, titleTh, detailTh, ref = '') =>
    items.push({ severity, kind, titleTh, detailTh, ref: clean(ref, 80) });

  if (payoutPlan?.overdueCount > 0) {
    add('critical', 'payout_overdue',
      `payout เกิน SLA ${payoutPlan.overdueCount} รายการ`,
      `ค้างจ่ายรวม ฿${money(payoutPlan.openAmountThb).toLocaleString('th-TH')} เก่าสุด ${payoutPlan.oldestAgeHours} ชั่วโมง เคลียร์ตามคิวเกิน SLA นานสุดก่อน`);
  } else if (payoutPlan?.openCount > 0) {
    add('warning', 'payout_open',
      `payout ค้างอยู่ ${payoutPlan.openCount} รายการ`,
      `ยอดรวม ฿${money(payoutPlan.openAmountThb).toLocaleString('th-TH')} ยังไม่เกิน SLA`);
  }
  for (const m of reconciliation?.mismatches || []) {
    add('critical', 'reconciliation', `กระทบยอดไม่ตรง: ${m.kind}`,
      `ออเดอร์ ${m.ref} ราคา ฿${m.priceThb} จ่าย ฿${m.paidThb ?? m.slipThb ?? 0}`, m.ref);
  }
  for (const c of refundCases || []) {
    if (['open', 'escalated'].includes(c.status)) {
      add(c.status === 'escalated' ? 'critical' : 'warning', 'refund_case',
        `เคส${c.kind === 'dispute' ? 'ข้อพิพาท' : 'คืนเงิน'}รอตัดสิน ฿${money(c.amountThb)}`,
        c.reason || '', c.orderRef);
    }
  }
  const stalePending = (orders || []).filter(o =>
    ['pending_payment', 'pending_review'].includes(o.status)
    && Number.isFinite(Date.parse(o.createdAt || ''))
    && nowMs - Date.parse(o.createdAt) > 24 * 3_600_000);
  if (stalePending.length) {
    add('warning', 'stale_orders',
      `ออเดอร์ค้างชำระ/รอตรวจเกิน 24 ชั่วโมง ${stalePending.length} รายการ`,
      stalePending.slice(0, 5).map(o => o.ref).join(', '));
  }
  for (const p of aiProviders || []) {
    if (p.circuitOpen) {
      add('warning', 'ai_circuit_open', `AI เจ้า ${p.name} circuit เปิดอยู่`,
        'เจ้าล้มเหลวซ้ำ ระบบข้ามไปเจ้าถัดไปอัตโนมัติ ตรวจ key/โควตาเจ้านี้');
    }
  }
  if (!(aiProviders || []).length) {
    add('critical', 'ai_not_configured', 'ยังไม่มีเจ้า AI ที่ตั้งค่า key',
      'ตั้ง GEMINI_API_KEY หรือเจ้าฟรีอื่นใน AI Studio Secrets แล้วเผยแพร่ใหม่ ดู docs/AI-KEYS-SETUP.md');
  }
  if (ledger && ledger.mode !== 'primary' && ledger.promotion && !ledger.promotion.eligible) {
    add('info', 'ledger_shadow', 'Rust ledger ยังอยู่โหมดเงา',
      ledger.promotion.reasonsTh?.join(' · ') || 'รอ shadow ตรงต่อเนื่องครบเงื่อนไข');
  }
  for (const item of lowStock || []) {
    add('warning', 'low_stock', `สต็อกใกล้หมด: ${clean(item.title, 80)}`,
      `เหลือ ${Number(item.availableCount ?? item.qty ?? 0)} ชิ้น`, item.id || '');
  }
  const rank = { critical: 0, warning: 1, info: 2 };
  items.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return {
    generatedAt: new Date(nowMs).toISOString(),
    counts: {
      critical: items.filter(i => i.severity === 'critical').length,
      warning: items.filter(i => i.severity === 'warning').length,
      info: items.filter(i => i.severity === 'info').length,
      total: items.length
    },
    items,
    alertTh: items.some(i => i.severity === 'critical')
      ? 'มีงานวิกฤตต้องเคลียร์ก่อนงานอื่น'
      : items.length ? 'มีงานต้องติดตาม ไม่มีงานวิกฤต' : 'ไม่มีงานผิดปกติค้างอยู่ ✓'
  };
}

/** CSV ปลอดภัยจาก formula injection สำหรับ export งานผิดปกติ/ออเดอร์ */
export function safeCsv(rows = [], columns = []) {
  const escapeCell = value => {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const header = columns.map(escapeCell).join(',');
  const lines = (Array.isArray(rows) ? rows : []).map(row =>
    columns.map(col => escapeCell(row?.[col])).join(','));
  return [header, ...lines].join('\n') + '\n';
}

// --- AI provider dashboard / citation / memory controls ---
export function aiProviderDashboard({ routerStatus = {}, attempts = [] } = {}) {
  const byProvider = new Map();
  for (const a of attempts || []) {
    const name = clean(a.provider, 40) || 'unknown';
    if (!byProvider.has(name)) {
      byProvider.set(name, { name, calls: 0, successes: 0, failures: 0, tokensUsed: 0, totalMs: 0 });
    }
    const row = byProvider.get(name);
    row.calls++;
    if (a.ok) row.successes++;
    else row.failures++;
    row.tokensUsed += Math.max(0, Number(a.tokensUsed) || 0);
    row.totalMs += Math.max(0, Number(a.ms) || 0);
  }
  const configured = (routerStatus.providers || []).map(p => ({
    name: p.name,
    model: p.model,
    circuitOpen: Boolean(p.circuitOpen),
    ...(byProvider.get(p.name) || { calls: 0, successes: 0, failures: 0, tokensUsed: 0, totalMs: 0 })
  }));
  for (const row of configured) {
    row.successRatePercent = row.calls
      ? Math.round((row.successes / row.calls) * 1000) / 10
      : null;
    row.avgMs = row.calls ? Math.round(row.totalMs / row.calls) : null;
    delete row.totalMs;
  }
  return {
    configured: Boolean(routerStatus.configured),
    providers: configured,
    noteTh: configured.length
      ? 'ต้นทุนเจ้าฟรีเป็นโควตาไม่ใช่เงินสด โทเคนและอัตราสำเร็จวัดจากคำขอจริง'
      : 'ยังไม่ได้ตั้ง key เจ้าไหนเลย ดู docs/AI-KEYS-SETUP.md'
  };
}

/**
 * ตรวจ citation: แหล่งต้องมีชื่อ+URL http(s) จริง เลขอ้างอิง [n] ในคำตอบ
 * ที่เกินจำนวนแหล่งถือว่าแต่งแหล่ง ต้องตัด/เตือน ไม่ปล่อยผ่านเงียบ ๆ
 */
export function validateCitations(answer = '', sources = []) {
  const validSources = (Array.isArray(sources) ? sources : []).filter(s =>
    clean(s?.title, 200) && /^https?:\/\/[^\s]+$/i.test(clean(s?.url, 500)));
  const cited = [...String(answer || '').matchAll(/\[(\d{1,2})\]/g)]
    .map(m => Number(m[1]));
  const invalidCitations = [...new Set(cited.filter(n => n < 1 || n > validSources.length))];
  return {
    ok: invalidCitations.length === 0,
    validSources: validSources.map((s, i) => ({
      index: i + 1, title: clean(s.title, 200), url: clean(s.url, 500)
    })),
    citedIndexes: [...new Set(cited)],
    invalidCitations,
    noteTh: invalidCitations.length
      ? `คำตอบอ้างแหล่ง [${invalidCitations.join(', ')}] ที่ไม่มีจริง ต้องแก้ก่อนเผยแพร่`
      : validSources.length
        ? 'แหล่งอ้างอิงครบและเลขอ้างอิงตรง'
        : 'ไม่มีแหล่งอ้างอิง คำตอบนี้ไม่ใช่ผลค้นเว็บ'
  };
}

const MEMORY_SECRET_RE = /(api[_-]?key|token|password|รหัสผ่าน|secret)\s*[:=]|\b\d{13}\b|\b\d{9,}\b/i;
export function validateMemoryContent(content = '') {
  const text = clean(content, 500);
  if (text.length < 2) return { ok: false, code: 'empty_memory', reasonTh: 'พิมพ์สิ่งที่อยากให้จำอย่างน้อย 2 ตัวอักษร' };
  if (MEMORY_SECRET_RE.test(text)) {
    return { ok: false, code: 'secret_in_memory', reasonTh: 'ห้ามบันทึก key รหัสผ่าน หรือเลขประจำตัวลงความจำ AI' };
  }
  return { ok: true, content: text };
}
export const MEMORY_CONTROLS_TH = Object.freeze({
  lines: Object.freeze([
    'ความจำบันทึกเฉพาะที่ผู้ใช้สั่งจำหรือบันทึกเอง ไม่จำอัตโนมัติจากทุกบทสนทนา',
    'ดูรายการความจำและลบรายตัวได้ทุกเมื่อ ลบแล้วไม่ถูกฉีดเข้า prompt อีก',
    'ห้ามบันทึก key รหัสผ่าน เลขบัญชี หรือเลขประจำตัวลงความจำ',
    'ความจำแยกตามบัญชี Discord แขกแยกตามอุปกรณ์แบบ hash'
  ])
});

// --- Live ops: เศรษฐกิจเกม sink/faucet + A/B test ---
export function gameEconomyReport(entries = []) {
  let faucet = 0;
  let sink = 0;
  const byReason = new Map();
  for (const e of entries || []) {
    const delta = Math.round(Number(e.delta) || 0);
    if (delta > 0) faucet += delta;
    if (delta < 0) sink += -delta;
    const reason = clean(e.reason, 60) || 'unknown';
    byReason.set(reason, (byReason.get(reason) || 0) + delta);
  }
  const net = faucet - sink;
  return {
    faucetCoins: faucet,
    sinkCoins: sink,
    netCoins: net,
    sinkFaucetRatio: faucet > 0 ? Math.round((sink / faucet) * 1000) / 1000 : null,
    byReason: [...byReason.entries()]
      .map(([reason, delta]) => ({ reason, delta }))
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)),
    healthTh: faucet === 0
      ? 'ยังไม่มีเหรียญไหลเข้า'
      : sink / faucet < 0.5
        ? 'เหรียญไหลเข้ามากกว่าออกมาก เสี่ยงเฟ้อ เพิ่ม sink ที่ผู้เล่นอยากใช้'
        : sink / faucet > 1.2
          ? 'เหรียญออกมากกว่าเข้า ผู้เล่นอาจขาดเหรียญ ตรวจรางวัลรายวัน'
          : 'สมดุล sink/faucet อยู่ในช่วงปลอดภัย'
  };
}

/** จัดกลุ่ม A/B แบบ deterministic: คนเดิมได้กลุ่มเดิมเสมอ ไม่ต้องเก็บ state */
export function assignAbVariant(experimentId, actorId, variants = ['A', 'B']) {
  const list = (Array.isArray(variants) && variants.length ? variants : ['A', 'B']).map(String);
  const hash = crypto.createHash('sha256')
    .update(`${clean(experimentId, 80)}|${clean(actorId, 80)}`)
    .digest();
  return list[hash[0] % list.length];
}

export function abTestResults(rows = []) {
  const byVariant = new Map();
  for (const row of rows || []) {
    const variant = clean(row.variant, 20) || 'A';
    if (!byVariant.has(variant)) byVariant.set(variant, { variant, actors: 0, conversions: 0 });
    const agg = byVariant.get(variant);
    agg.actors++;
    if (row.converted) agg.conversions++;
  }
  const variants = [...byVariant.values()].map(v => ({
    ...v,
    conversionPercent: v.actors ? Math.round((v.conversions / v.actors) * 1000) / 10 : 0
  })).sort((a, b) => a.variant.localeCompare(b.variant));
  let winner = null;
  if (variants.length >= 2 && variants.every(v => v.actors >= 30)) {
    winner = [...variants].sort((a, b) => b.conversionPercent - a.conversionPercent)[0].variant;
  }
  return {
    variants,
    winner,
    noteTh: winner
      ? `กลุ่ม ${winner} แปลงดีสุดจากตัวอย่างอย่างน้อยกลุ่มละ 30 คน`
      : 'ตัวอย่างยังน้อยกว่า 30 คนต่อกลุ่ม อย่าเพิ่งตัดสินผู้ชนะ'
  };
}
