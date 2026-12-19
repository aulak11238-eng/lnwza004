export function parseBulkStockItems(rawText: string): string[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .flatMap(line => {
      const trimmed = line.trim();
      if (!trimmed) return [];
      if (trimmed.includes(',') && !trimmed.includes('://')) {
        return trimmed
          .split(',')
          .map(part => part.trim().replace(/^["']|["']$/g, ''))
          .filter(Boolean);
      }
      return [trimmed.replace(/^["']|["']$/g, '')];
    })
    .filter(Boolean);

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const item of lines) {
    if (!seen.has(item)) {
      seen.add(item);
      unique.push(item);
    }
  }
  return unique;
}

export function mergeBulkStockText(existingText: string, importedRaw: string): {
  mergedText: string;
  addedCount: number;
  totalCount: number;
} {
  const existing = parseBulkStockItems(existingText);
  const incoming = parseBulkStockItems(importedRaw);
  const seen = new Set(existing);
  const merged = [...existing];
  let addedCount = 0;
  for (const item of incoming) {
    if (!seen.has(item)) {
      seen.add(item);
      merged.push(item);
      addedCount += 1;
    }
  }
  return {
    mergedText: merged.join('\n'),
    addedCount,
    totalCount: merged.length
  };
}
