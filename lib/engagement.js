export const CHECKIN_REWARD_SCHEDULE = [2, 2, 3, 3, 4, 5, 10];

export const DEFAULT_ECONOMY_CONFIG = {
  checkinEnabled: true,
  checkinSchedule: [...CHECKIN_REWARD_SCHEDULE],
  referralEnabled: true,
  referralRatePercent: 5,
  referralMinOrder: 10,
  referralMaxPayout: 250
};

export function sanitizeEconomyConfig(input = {}) {
  const clampNum = (val, fallback, min, max, integer = false) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    const c = Math.min(max, Math.max(min, n));
    return integer ? Math.floor(c) : Math.round(c * 100) / 100;
  };
  const rawSched = Array.isArray(input.checkinSchedule) ? input.checkinSchedule : [];
  const checkinSchedule = CHECKIN_REWARD_SCHEDULE.map((def, idx) =>
    clampNum(rawSched[idx], def, 0, 500, false)
  );
  return {
    checkinEnabled: input.checkinEnabled !== false,
    checkinSchedule,
    referralEnabled: input.referralEnabled !== false,
    referralRatePercent: clampNum(input.referralRatePercent, DEFAULT_ECONOMY_CONFIG.referralRatePercent, 0, 30, false),
    referralMinOrder: clampNum(input.referralMinOrder, DEFAULT_ECONOMY_CONFIG.referralMinOrder, 0, 5000, false),
    referralMaxPayout: clampNum(input.referralMaxPayout, DEFAULT_ECONOMY_CONFIG.referralMaxPayout, 1, 2000, false)
  };
}

export function getBangkokDateKey(nowMs = Date.now()) {
  const bkkMs = Number(nowMs) + 7 * 60 * 60 * 1000;
  return new Date(bkkMs).toISOString().slice(0, 10);
}

export function getPreviousDateKey(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return '';
  const ts = Date.parse(`${dateKey}T00:00:00Z`);
  if (!Number.isFinite(ts)) return '';
  return new Date(ts - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function computeCheckinReward(prevLastDate = '', prevStreak = 0, todayKey = getBangkokDateKey(), customSchedule = null) {
  const schedule = Array.isArray(customSchedule) && customSchedule.length === 7
    ? customSchedule
    : CHECKIN_REWARD_SCHEDULE;
  const cleanToday = String(todayKey || '').trim();
  const cleanPrev = String(prevLastDate || '').trim();
  if (cleanPrev && cleanPrev === cleanToday) {
    return {
      ok: false,
      alreadyClaimed: true,
      streak: Math.max(1, Number(prevStreak) || 1),
      cycleDay: ((Math.max(1, Number(prevStreak) || 1) - 1) % 7) + 1,
      rewardAmount: 0,
      error: 'วันนี้คุณเช็กอินรับโบนัสไปแล้ว กลับมาเช็กอินใหม่พรุ่งนี้นะ'
    };
  }

  const yesterdayKey = getPreviousDateKey(cleanToday);
  const continued = Boolean(cleanPrev && yesterdayKey && cleanPrev === yesterdayKey);
  const nextStreak = continued ? Math.max(1, Number(prevStreak) || 0) + 1 : 1;
  const cycleIdx = (nextStreak - 1) % schedule.length;
  const rewardAmount = Math.max(0, Number(schedule[cycleIdx] ?? 0));

  return {
    ok: true,
    alreadyClaimed: false,
    streak: nextStreak,
    cycleDay: cycleIdx + 1,
    rewardAmount,
    isMilestoneDay7: cycleIdx === 6,
    dateKey: cleanToday
  };
}

export function escapeCsvCell(value) {
  const raw = value == null ? '' : String(value);
  const normalized = raw.replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(normalized) ? `'${normalized}` : normalized;
  if (/[",]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function rowsToCsv(headers, rows, { bom = true } = {}) {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const bodyLines = (Array.isArray(rows) ? rows : []).map(row =>
    headers.map((_, idx) => escapeCsvCell(Array.isArray(row) ? row[idx] : '')).join(',')
  );
  const csv = [headerLine, ...bodyLines].join('\n');
  return bom ? `\uFEFF${csv}` : csv;
}

export function formatFlashCountdown(endsAtIso, nowMs = Date.now()) {
  if (!endsAtIso) return '';
  const endTs = Date.parse(String(endsAtIso));
  if (!Number.isFinite(endTs)) return '';
  const diffSec = Math.floor((endTs - Number(nowMs)) / 1000);
  if (diffSec <= 0) return 'หมดเวลา Flash Sale';
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `เหลือ ${days}วัน ${hours}ชม.`;
  if (hours > 0) return `เหลือ ${hours}ชม. ${mins}น.`;
  return `เหลือ ${mins}น. ${String(secs).padStart(2, '0')}วิ.`;
}

export function matchAutoReply(content, rules = []) {
  const cleanMsg = String(content || '').trim();
  if (!cleanMsg || !Array.isArray(rules) || !rules.length) return null;
  const lowerMsg = cleanMsg.toLowerCase();

  for (const r of rules) {
    const trigger = String(r?.triggerText || r?.trigger_text || '').trim();
    if (!trigger) continue;
    const lowerTrigger = trigger.toLowerCase();
    const mode = r?.matchMode === 'contains' || r?.match_mode === 'contains' ? 'contains' : 'exact';
    if (mode === 'exact' && lowerMsg === lowerTrigger) {
      return r;
    }
    if (mode === 'contains' && lowerMsg.includes(lowerTrigger)) {
      return r;
    }
  }
  return null;
}
