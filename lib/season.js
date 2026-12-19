export const DEFAULT_SEASON_CONFIG = {
  title: 'อันดับประจำสัปดาห์',
  firstPrizeLabel: 'คูปองลด 20% + ฿30 Wallet',
  secondPrizeLabel: 'คูปองลด 15% + ฿15 Wallet',
  thirdPrizeLabel: 'คูปองลด 10% + ฿10 Wallet'
};

export function sanitizeSeasonConfig(input = {}) {
  const cleanText = (val, fallback, maxLen = 80) => {
    const s = String(val ?? '').trim();
    return (s || fallback).slice(0, maxLen);
  };
  return {
    title: cleanText(input.title, DEFAULT_SEASON_CONFIG.title, 90),
    firstPrizeLabel: cleanText(input.firstPrizeLabel, DEFAULT_SEASON_CONFIG.firstPrizeLabel, 70),
    secondPrizeLabel: cleanText(input.secondPrizeLabel, DEFAULT_SEASON_CONFIG.secondPrizeLabel, 70),
    thirdPrizeLabel: cleanText(input.thirdPrizeLabel, DEFAULT_SEASON_CONFIG.thirdPrizeLabel, 70)
  };
}

/**
 * Returns the Bangkok (UTC+7) Monday 00:00 -> next Monday 00:00 weekly season window.
 */
export function getCurrentWeeklySeasonWindow(nowMs = Date.now()) {
  const BKK_OFFSET_MS = 7 * 60 * 60 * 1000;
  const shifted = new Date(Number(nowMs) + BKK_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const date = shifted.getUTCDate();
  const day = shifted.getUTCDay(); // 0=Sun .. 6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;

  const mondayShiftedMs = Date.UTC(year, month, date + diffToMonday, 0, 0, 0, 0);
  const nextMondayShiftedMs = mondayShiftedMs + 7 * 86400_000;

  const startedAtMs = mondayShiftedMs - BKK_OFFSET_MS;
  const endsAtMs = nextMondayShiftedMs - BKK_OFFSET_MS;

  // Compute ISO week key based on Monday's Thursday
  const thursday = new Date(mondayShiftedMs + 3 * 86400_000);
  const weekYear = thursday.getUTCFullYear();
  const jan1 = Date.UTC(weekYear, 0, 1);
  const weekNum = Math.ceil(((thursday.getTime() - jan1) / 86400_000 + 1) / 7);
  const seasonKey = `${weekYear}-W${String(weekNum).padStart(2, '0')}`;

  return {
    seasonKey,
    startedAtIso: new Date(startedAtMs).toISOString(),
    endsAtIso: new Date(endsAtMs).toISOString(),
    endsAtMs,
    remainingMs: Math.max(0, endsAtMs - Number(nowMs))
  };
}

export function formatRemainingCountdown(endsAtIso, nowMs = Date.now()) {
  const endMs = Date.parse(String(endsAtIso || ''));
  if (!Number.isFinite(endMs)) return '';
  const diffSec = Math.max(0, Math.floor((endMs - Number(nowMs)) / 1000));
  if (diffSec <= 0) return 'จบช่วงเวลาแล้ว';
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `${days} วัน ${hours} ชม. ${mins} น.`;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
