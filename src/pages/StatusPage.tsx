import { useEffect, useState } from 'react';
import { Activity, CheckCircle2, AlertTriangle, XCircle, RefreshCw } from 'lucide-react';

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

function StatusIcon({ status }: { status: string }) {
  if (status === 'operational') return <CheckCircle2 className="h-5 w-5 text-emerald-300" />;
  if (status === 'outage') return <XCircle className="h-5 w-5 text-red-300" />;
  return <AlertTriangle className="h-5 w-5 text-amber-300" />;
}

export function StatusPage() {
  const [status, setStatus] = useState<PublicStatus | null>(null);
  const [version, setVersion] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async (attempt = 0): Promise<void> => {
    setLoading(true);
    if (attempt === 0) setError('');
    try {
      const [statusRes, versionRes] = await Promise.all([
        fetch('/api/status', { cache: 'no-store' }),
        fetch('/api/version', { cache: 'no-store' })
      ]);
      const statusJson = await statusRes.json().catch(() => null);
      const versionJson = await versionRes.json().catch(() => null);
      if (!statusRes.ok || !statusJson?.status) throw new Error('โหลดสถานะไม่สำเร็จ');
      setStatus({
        ...statusJson.status,
        components: Array.isArray(statusJson.status.components) ? statusJson.status.components : [],
        changelog: Array.isArray(statusJson.status.changelog) ? statusJson.status.changelog : []
      });
      setVersion(String(versionJson?.appVersion || ''));
      setError('');
      setLoading(false);
    } catch {
      // เปิดครั้งแรกหลังเว็บอัปเดตหรือเน็ตสะดุด ลองซ้ำเองหนึ่งครั้งก่อนบอกว่าพัง
      if (attempt === 0) {
        await new Promise(resolve => setTimeout(resolve, 700));
        return load(1);
      }
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองกดโหลดใหม่อีกครั้ง');
    } finally {
      if (attempt > 0) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white">
            <Activity className="h-6 w-6 text-pink-300" />
            สถานะระบบ
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            ดูได้เลยว่าระบบไหนปกติ ระบบไหนมีปัญหา ข้อมูลมาจากเซิร์ฟเวอร์จริงตอนเปิดหน้านี้
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/10 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          โหลดใหม่
        </button>
      </div>

      {error && (
        <p className="mt-5 rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</p>
      )}

      {loading && !status && (
        <div className="mt-5 space-y-3" role="status" aria-label="กำลังโหลดสถานะ">
          <div className="h-20 hero-cover-placeholder skeleton-block rounded-3xl border border-white/10" />
          <div className="h-40 hero-cover-placeholder skeleton-block rounded-3xl border border-white/10" />
        </div>
      )}

      {status && (
        <>
          <div className="mt-5 flex items-center gap-3 rounded-3xl border border-white/12 bg-white/[0.04] px-5 py-4">
            <StatusIcon status={status.overall} />
            <div>
              <p className="font-bold text-white">{status.overallTh}</p>
              <p className="text-xs text-zinc-400">
                อัปเดต {new Date(status.updatedAt).toLocaleString('th-TH')}
                {version ? ` · รุ่น ${version}` : ''}
              </p>
            </div>
          </div>

          <ul className="mt-4 divide-y divide-white/[0.07] rounded-3xl border border-white/12 bg-white/[0.03]">
            {status.components.map(component => (
              <li key={component.id} className="flex items-center gap-3 px-5 py-3.5">
                <StatusIcon status={component.status} />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">{component.labelTh}</p>
                  <p className="text-xs text-zinc-400">{component.noteTh}</p>
                </div>
              </li>
            ))}
          </ul>

          {status.changelog.length > 0 && (
            <section className="mt-6">
              <h2 className="text-base font-bold text-white">อัปเดตล่าสุด</h2>
              <div className="mt-2 space-y-4">
                {status.changelog.map((entry, index) =>
                  typeof entry === 'string' ? (
                    <p key={index} className="text-sm leading-relaxed text-zinc-300">{entry}</p>
                  ) : (
                    <div key={index}>
                      <p className="text-sm font-semibold text-white">
                        {entry.titleTh || 'อัปเดต'}
                        {entry.date ? <span className="ml-2 text-xs font-normal text-zinc-500">{entry.date}</span> : null}
                      </p>
                      {Array.isArray(entry.itemsTh) && entry.itemsTh.length > 0 && (
                        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed text-zinc-300">
                          {entry.itemsTh.map((item, itemIndex) => (
                            <li key={itemIndex}>{item}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )
                )}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
