export function escapeCsvCell(value: unknown): string {
  const raw = value == null ? '' : String(value);
  const normalized = raw.replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(normalized) ? `'${normalized}` : normalized;
  if (/[",]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function downloadCsvFile(filename: string, headers: string[], rows: unknown[][]): void {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const bodyLines = rows.map(row => headers.map((_, idx) => escapeCsvCell(row[idx] ?? '')).join(','));
  const csv = `\uFEFF${[headerLine, ...bodyLines].join('\n')}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function formatFlashCountdownText(endsAtIso?: string, nowMs = Date.now()): string {
  if (!endsAtIso) return '';
  const endTs = Date.parse(String(endsAtIso));
  if (!Number.isFinite(endTs)) return '';
  const diffSec = Math.floor((endTs - nowMs) / 1000);
  if (diffSec <= 0) return 'หมดโปร Flash';
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `เหลือ ${days}วัน ${hours}ชม.`;
  if (hours > 0) return `เหลือ ${hours}ชม. ${mins}น.`;
  return `เหลือ ${mins}น. ${String(secs).padStart(2, '0')}วิ.`;
}
