// โครงรอโหลดใช้ร่วมกันทุกหน้า
// โหลดช้าแล้วต้องเห็นว่ากำลังโหลด ไม่ใช่เห็นสถานะว่างเหมือนไม่มีข้อมูลจริง

export function SectionSkeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div
      className="glass-panel rounded-[26px] p-4 sm:p-5 space-y-3"
      role="status"
      aria-label={label}
      aria-busy="true"
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
        <span className="h-2 w-2 rounded-full bg-pink-300 animate-pulse shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="skeleton-block h-4 w-2/5" aria-hidden="true" />
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton-block h-11 w-full" aria-hidden="true" />
      ))}
    </div>
  );
}

export function InlineLoading({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400" role="status">
      <span className="h-1.5 w-1.5 rounded-full bg-pink-300 animate-pulse shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}
