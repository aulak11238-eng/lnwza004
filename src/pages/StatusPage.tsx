import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, CheckCircle2, AlertTriangle, XCircle, RefreshCw } from 'lucide-react';
import { summarizeRuntime, type RuntimeSummary, type StatusRuntime } from './statusRuntime';

interface StatusComponent {
  id: string;
  labelTh: string;
  status: string;
  noteTh: string;
}

interface ChangelogEntry {
  date?: string;
  titleTh?: string;
  itemsTh?: string[];
}

interface PublicStatus {
  overall: string;
  overallTh: string;
  components: StatusComponent[];
  changelog: Array<string | ChangelogEntry>;
  updatedAt: string;
}

// ไอคอนสถานะแยกตามชนิดชัด ๆ ไม่ใช้ธงเปิดปิดซ้อนกัน (composition patterns)
function StatusIcon({ status }: { status: string }) {
  if (status === 'operational') {
    return <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0 text-emerald-300" />;
  }
  if (status === 'outage') {
    return <XCircle aria-hidden="true" className="h-5 w-5 shrink-0 text-red-300" />;
  }
  return <AlertTriangle aria-hidden="true" className="h-5 w-5 shrink-0 text-amber-300" />;
}

const statusDateFormat = new Intl.DateTimeFormat('th-TH', {
  dateStyle: 'medium',
  timeStyle: 'short'
});

function formatUpdatedAt(updatedAt: string): string {
  const at = new Date(updatedAt);
  return Number.isNaN(at.getTime()) ? '' : statusDateFormat.format(at);
}

function OverallCard({ status, runtime }: { status: PublicStatus; runtime: RuntimeSummary }) {
  const updatedTh = formatUpdatedAt(status.updatedAt);
  return (
    <div className="status-panel mt-5 flex items-center gap-3.5 rounded-3xl px-5 py-4">
      <span
        aria-hidden="true"
        className={`status-orb ${status.overall === 'operational' ? 'status-orb-ok' : status.overall === 'outage' ? 'status-orb-down' : 'status-orb-warn'}`}
      />
      <StatusIcon status={status.overall} />
      <div className="min-w-0">
        <p className="font-bold text-balance text-white">{status.overallTh}</p>
        <p className="text-xs break-words text-zinc-400 tabular-nums">
          {updatedTh ? `อัปเดต ${updatedTh}` : 'เซิร์ฟเวอร์ไม่ได้บอกเวลาอัปเดต'}
        </p>
        <p className="mt-0.5 text-xs break-words text-zinc-300 tabular-nums">
          บอทตัวที่ตอบ: {runtime.lineTh}
        </p>
      </div>
    </div>
  );
}

// รุ่นเว็บ รุ่นบอท รหัสเครื่อง แยกบรรทัดให้เห็นชัด เทียบกับแผงหลัก
// ใน Discord ได้ทันที รุ่นไม่ตรงมีแถบเตือนบอกทางแก้ ไม่เงียบ
function RuntimeCard({ runtime }: { runtime: RuntimeSummary }) {
  const rows = [
    { label: 'รุ่นเว็บ', value: runtime.webVersion || 'ไม่ทราบ' },
    { label: 'รุ่นบอทตัวที่ตอบ', value: runtime.botVersion || 'บอทยังไม่รายงานรุ่น' },
    { label: 'รหัสเครื่องตัวที่ตอบ', value: runtime.instanceId || 'ยังไม่มีรหัสเครื่อง' },
    ...(runtime.ownInstanceId && runtime.ownInstanceId !== runtime.instanceId
      ? [{ label: 'รหัสเครื่องเว็บหน้านี้', value: runtime.ownInstanceId }]
      : [])
  ];
  return (
    <section aria-label="รุ่นเว็บและบอท" className="mt-4">
      {runtime.warningTh ? (
        <p
          role="alert"
          className="mb-3 flex items-start gap-2 rounded-2xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-sm break-words text-amber-100"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{runtime.warningTh}</span>
        </p>
      ) : null}
      <ul className="status-panel divide-y divide-white/[0.07] rounded-3xl">
        {rows.map(row => (
          <li key={row.label} className="flex items-center justify-between gap-3 px-5 py-3">
            <span className="text-sm text-zinc-400">{row.label}</span>
            <span className="text-sm font-semibold break-words text-white tabular-nums">
              {row.value}
            </span>
          </li>
        ))}
        <li className="flex items-center justify-between gap-3 px-5 py-3">
          <span className="text-sm text-zinc-400">เทียบรุ่นเว็บกับบอท</span>
          <span
            className={`text-sm font-semibold ${
              runtime.match === 'match'
                ? 'text-emerald-300'
                : runtime.match === 'mismatch'
                  ? 'text-amber-300'
                  : 'text-zinc-300'
            }`}
          >
            {runtime.match === 'match'
              ? 'ตรงกัน'
              : runtime.match === 'mismatch'
                ? 'ไม่ตรงกัน'
                : 'ยังเทียบไม่ได้'}
          </span>
        </li>
      </ul>
    </section>
  );
}

function ComponentList({ components }: { components: StatusComponent[] }) {
  if (components.length === 0) {
    return (
      <p className="status-panel mt-4 rounded-3xl px-5 py-4 text-sm text-zinc-300">
        เซิร์ฟเวอร์ยังไม่ได้ส่งรายการระบบมา กดโหลดใหม่
      </p>
    );
  }
  return (
    <ul className="status-panel mt-4 divide-y divide-white/[0.07] rounded-3xl">
      {components.map(component => (
        <li key={component.id} className="flex items-center gap-3 px-5 py-3.5">
          <StatusIcon status={component.status} />
          <div className="min-w-0">
            <p className="text-sm font-semibold break-words text-white">{component.labelTh}</p>
            <p className="text-xs break-words text-zinc-400">{component.noteTh}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function ChangelogList({ changelog }: { changelog: PublicStatus['changelog'] }) {
  if (changelog.length === 0) return null;
  return (
    <section className="mt-6">
      <h2 className="text-base font-bold text-balance text-white">อัปเดตล่าสุด</h2>
      <div className="mt-2 space-y-4">
        {changelog.map((entry, index) =>
          typeof entry === 'string' ? (
            <p key={`text-${index}`} className="text-sm leading-relaxed break-words text-zinc-300">
              {entry}
            </p>
          ) : (
            <div key={`${entry.date || ''}-${entry.titleTh || index}`}>
              <p className="text-sm font-semibold break-words text-white">
                {entry.titleTh || 'อัปเดต'}
                {entry.date ? (
                  <span className="ml-2 text-xs font-normal text-zinc-500 tabular-nums">
                    {entry.date}
                  </span>
                ) : null}
              </p>
              {Array.isArray(entry.itemsTh) && entry.itemsTh.length > 0 ? (
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed break-words text-zinc-300">
                  {entry.itemsTh.map((item, itemIndex) => (
                    <li key={`${itemIndex}-${item}`}>{item}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          )
        )}
      </div>
    </section>
  );
}

export function StatusPage() {
  const [status, setStatus] = useState<PublicStatus | null>(null);
  const [version, setVersion] = useState('');
  const [runtime, setRuntime] = useState<StatusRuntime | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  // กันโหลดซ้ำซ้อนและผลเก่าเขียนทับผลใหม่: รอบโหลดที่กำลังวิ่งอยู่ใช้ร่วมกัน
  // รอบที่ถูกยกเลิกหรือเก่ากว่าไม่แตะหน้าจออีก (client-swr-dedup)
  const inFlightRef = useRef<Promise<void> | null>(null);
  const generationRef = useRef(0);

  const load = useCallback((): Promise<void> => {
    if (inFlightRef.current) return inFlightRef.current;
    const generation = ++generationRef.current;
    let run!: Promise<void>;
    run = (async () => {
      setLoading(true);
      setError('');
      try {
        // เปิดครั้งแรกหลังเว็บอัปเดตหรือเน็ตสะดุด ลองซ้ำเองหนึ่งครั้งก่อนบอกว่าพัง
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            // สถานะกับรุ่นโหลดพร้อมกัน รุ่นโหลดพังไม่ทำให้สถานะทั้งหน้าพังตาม
            const [statusResult, versionResult] = await Promise.allSettled([
              fetch('/api/status', { cache: 'no-store' }),
              fetch('/api/version', { cache: 'no-store' })
            ]);
            if (statusResult.status !== 'fulfilled') throw new Error('โหลดสถานะไม่สำเร็จ');
            const statusRes = statusResult.value;
            const statusJson = await statusRes.json().catch(() => null);
            if (!statusRes.ok || !statusJson?.status) throw new Error('โหลดสถานะไม่สำเร็จ');
            if (generation !== generationRef.current) return;
            setStatus({
              ...statusJson.status,
              components: Array.isArray(statusJson.status.components)
                ? statusJson.status.components
                : [],
              changelog: Array.isArray(statusJson.status.changelog)
                ? statusJson.status.changelog
                : []
            });
            // รุ่นบอทกับรหัสเครื่องมากับ /api/status ชุดเดียวกับแผงหลัก
            setRuntime(
              statusJson.runtime && typeof statusJson.runtime === 'object'
                ? (statusJson.runtime as StatusRuntime)
                : null
            );
            if (versionResult.status === 'fulfilled' && versionResult.value.ok) {
              const versionJson = await versionResult.value.json().catch(() => null);
              if (generation === generationRef.current) {
                setVersion(String(versionJson?.appVersion || ''));
              }
            }
            setError('');
            return;
          } catch {
            if (attempt === 0 && generation === generationRef.current) {
              await new Promise(resolve => setTimeout(resolve, 700));
              continue;
            }
            if (generation === generationRef.current) {
              setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองกดโหลดใหม่');
            }
          }
        }
      } finally {
        if (generation === generationRef.current) setLoading(false);
        if (inFlightRef.current === run) inFlightRef.current = null;
      }
    })();
    inFlightRef.current = run;
    return run;
  }, []);

  useEffect(() => {
    void load();
    // เปิดค้างไว้สถานะต้องไม่เก่าเงียบ ๆ โหลดใหม่ทุกนาทีเฉพาะตอนเห็นหน้า
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 60_000);
    return () => clearInterval(timer);
  }, [load]);

  const runtimeSummary = summarizeRuntime(runtime, version);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8">
      <p className="star-chip mb-4">หอระฆังดาว · เฝ้าดูทุกระบบให้อยู่</p>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-balance text-white">
            <Activity aria-hidden="true" className="h-6 w-6 shrink-0 text-emerald-300" />
            สถานะระบบ
          </h1>
          <p className="mt-1 text-sm break-words text-zinc-400">
            ดูได้เลยว่าระบบไหนปกติ ระบบไหนมีปัญหา ข้อมูลมาจากเซิร์ฟเวอร์จริงตอนเปิดหน้านี้
            และโหลดใหม่เองทุกนาที
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          aria-busy={loading}
          className="btn-glass inline-flex min-h-10 shrink-0 cursor-pointer touch-manipulation items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:outline-none disabled:cursor-wait disabled:opacity-60"
        >
          <RefreshCw
            aria-hidden="true"
            className={`h-3.5 w-3.5 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`}
          />
          {loading ? 'กำลังโหลด…' : 'โหลดใหม่'}
        </button>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-5 rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm break-words text-red-200"
        >
          {error}
          {status ? ' ด้านล่างเป็นสถานะรอบล่าสุดที่โหลดได้ อาจไม่ตรงตอนนี้แล้ว' : ''}
        </p>
      ) : null}

      {loading && !status ? (
        <div className="mt-5 space-y-3" role="status" aria-live="polite" aria-label="กำลังโหลดสถานะ">
          <div
            className="hero-cover-placeholder skeleton-block h-16 rounded-3xl border border-white/10"
            aria-hidden="true"
          />
          <p className="text-xs text-zinc-400">กำลังเช็กสถานะระบบ…</p>
        </div>
      ) : null}

      {status ? (
        <div aria-live="polite">
          <OverallCard status={status} runtime={runtimeSummary} />
          <RuntimeCard runtime={runtimeSummary} />
          <ComponentList components={status.components} />
          <ChangelogList changelog={status.changelog} />
        </div>
      ) : null}
    </div>
  );
}
