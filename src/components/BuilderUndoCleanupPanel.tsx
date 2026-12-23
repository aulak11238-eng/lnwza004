import React, { useEffect, useState } from 'react';
import {
  Eye,
  History,
  Trash2,
  Archive,
  RefreshCw,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Loader2
} from 'lucide-react';
import { displayLegacyTestName } from '../utils/displayNames';

interface DeployHistoryItem {
  id: string;
  kind: 'role' | 'category' | 'channel';
  name: string;
  parentId?: string;
  status: 'active' | 'undone' | 'archived';
}

interface DeployHistoryEntry {
  id: number;
  guildId: string;
  actorTag: string;
  items: DeployHistoryItem[];
  activeCount: number;
  createdAt: string;
}

interface DiffSummary {
  toCreateRoles: { name: string; color: string; perm: string }[];
  toSkipRoles: string[];
  toCreateCats: string[];
  toSkipCats: string[];
  toCreateChannels: { name: string; category: string; type: string; access: string }[];
  toSkipChannels: string[];
  summary: {
    createRolesCount: number;
    skipRolesCount: number;
    createCatsCount: number;
    skipCatsCount: number;
    createChannelsCount: number;
    skipChannelsCount: number;
  };
}

interface LiveResource {
  id: string;
  name: string;
  kind: 'role' | 'category' | 'channel';
}

interface BuilderUndoCleanupPanelProps {
  guildId: string;
  botPresent: boolean;
  blueprint: unknown;
  onNotify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
  refreshSignal?: number;
}

export const BuilderUndoCleanupPanel: React.FC<BuilderUndoCleanupPanelProps> = ({
  guildId,
  botPresent,
  blueprint,
  onNotify,
  refreshSignal = 0
}) => {
  const [tab, setTab] = useState<'preview' | 'history' | 'cleanup'>('preview');
  const [diffLoading, setDiffLoading] = useState(false);
  const [diff, setDiff] = useState<DiffSummary | null>(null);

  const [historyLoading, setHistoryLoading] = useState(false);
  const [history, setHistory] = useState<DeployHistoryEntry[]>([]);
  const [selectedHistoryIds, setSelectedHistoryIds] = useState<Record<number, string[]>>({});
  const [undoBusyKey, setUndoBusyKey] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<{
    type: 'undo' | 'cleanup';
    entryId?: number;
    mode: 'delete' | 'archive';
    count: number;
    // ผลดูก่อนลบจริง โชว์ให้เจ้าของอ่านก่อนกดยืนยันชั้นสุดท้าย
    // ห้องมีข้อความคนและยศมีคนถืออยู่บอกชัดในบรรทัดเหล่านี้
    previewLines?: string[];
    previewId?: string;
    confirmCode?: string;
    deletableCount?: number;
  } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);

  const [cleanupLoading, setCleanupLoading] = useState(false);
  const [liveItems, setLiveItems] = useState<LiveResource[]>([]);
  const [selectedCleanupKeys, setSelectedCleanupKeys] = useState<string[]>([]);
  const [cleanupBusy, setCleanupBusy] = useState(false);

  const loadHistory = async () => {
    if (!guildId || !botPresent) return;
    setHistoryLoading(true);
    try {
      const res = await fetch(`/api/bot/deploy-history?guildId=${encodeURIComponent(guildId)}`, {
        credentials: 'include'
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok && Array.isArray(data.history)) {
        setHistory(data.history);
      }
    } catch {
      // ignore
    } finally {
      setHistoryLoading(false);
    }
  };

  const loadLiveResources = async () => {
    if (!guildId || !botPresent) return;
    setCleanupLoading(true);
    try {
      const res = await fetch(`/api/bot/guild-resources?guildId=${encodeURIComponent(guildId)}`, {
        credentials: 'include'
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        const list: LiveResource[] = [
          ...(Array.isArray(data.categories) ? data.categories.map((c: any) => ({ id: String(c.id), name: String(c.name), kind: 'category' as const })) : []),
          ...(Array.isArray(data.textChannels) ? data.textChannels.map((c: any) => ({ id: String(c.id), name: String(c.name), kind: 'channel' as const })) : []),
          ...(Array.isArray(data.voiceChannels) ? data.voiceChannels.map((c: any) => ({ id: String(c.id), name: String(c.name), kind: 'channel' as const })) : []),
          ...(Array.isArray(data.roles)
            ? data.roles
                .filter((r: any) => r.name !== '@everyone' && !r.managed)
                .map((r: any) => ({ id: String(r.id), name: String(r.name), kind: 'role' as const }))
            : [])
        ];
        setLiveItems(list);
        setSelectedCleanupKeys([]);
      }
    } catch {
      onNotify('โหลดรายการห้องและยศไม่สำเร็จ', 'err');
    } finally {
      setCleanupLoading(false);
    }
  };

  const runPreviewDiff = async () => {
    if (!guildId || !botPresent) {
      onNotify('เลือกเซิร์ฟที่มีบอทอยู่ก่อน', 'err');
      return;
    }
    setDiffLoading(true);
    try {
      const res = await fetch('/api/bot/preview-blueprint', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId, blueprint })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        onNotify(data.error || 'เช็กโครงสร้างไม่สำเร็จ', 'err');
        return;
      }
      setDiff(data.diff);
      onNotify('เช็กแล้ว อะไรสร้างใหม่ อะไรข้าม', 'ok');
    } catch {
      onNotify('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'err');
    } finally {
      setDiffLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'history') void loadHistory();
    if (tab === 'cleanup') void loadLiveResources();
  }, [guildId, botPresent, tab, refreshSignal]);

  const toggleHistoryItem = (entryId: number, itemId: string) => {
    setSelectedHistoryIds((prev) => {
      const cur = prev[entryId] || [];
      const next = cur.includes(itemId) ? cur.filter((x) => x !== itemId) : [...cur, itemId];
      return { ...prev, [entryId]: next };
    });
  };

  const selectAllActiveInEntry = (entry: DeployHistoryEntry) => {
    const activeIds = entry.items.filter((i) => i.status === 'active').map((i) => i.id);
    setSelectedHistoryIds((prev) => ({
      ...prev,
      [entry.id]: prev[entry.id]?.length === activeIds.length ? [] : activeIds
    }));
  };

  // ผลรายชิ้น: ข้ามหรือพลาดชิ้นไหนเพราะอะไร บอกชื่อกับเหตุผลทุกชิ้น
  // ไม่สรุปแค่ตัวเลขรวมแล้วปล่อยเจ้าของเดาเองว่าอะไรค้างอยู่
  const resultDetailText = (result: any): string => {
    const parts: string[] = [];
    for (const item of Array.isArray(result?.skipped) ? result.skipped : []) {
      parts.push(`ข้าม "${displayLegacyTestName(String(item?.name || ''))}": ${String(item?.reason || 'ลบไม่ได้')}`);
    }
    for (const item of Array.isArray(result?.errors) ? result.errors : []) {
      parts.push(`ลบ "${displayLegacyTestName(String(item?.name || ''))}" ไม่สำเร็จ: ${String(item?.error || 'ลบไม่สำเร็จ')}`);
    }
    return parts.length ? ` · ${parts.join(' · ')}` : '';
  };

  // กดลบต้องดูก่อนลบจริงก่อนเสมอ เห็นผลกระทบ ห้องมีข้อความคน
  // และยศมีคนถืออยู่ครบ แล้วค่อยกดยืนยันชั้นสุดท้ายเอง
  const requestDeleteConfirm = async (
    type: 'undo' | 'cleanup',
    items: { kind: string; id: string }[],
    entryId?: number
  ) => {
    if (!items.length) {
      onNotify('ติ๊กเลือกรายการที่จะลบก่อน', 'err');
      return;
    }
    setPreviewBusy(true);
    try {
      const res = await fetch('/api/bot/guild-cleanup/preview', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId, items })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        onNotify(data.error || 'ตรวจผลกระทบก่อนลบไม่สำเร็จ', 'err');
        return;
      }
      setPendingConfirm({
        type,
        entryId,
        mode: 'delete',
        count: items.length,
        previewLines: Array.isArray(data.preview?.lines)
          ? data.preview.lines.map((line: unknown) => displayLegacyTestName(String(line)))
          : [],
        previewId: data.preview?.previewId || '',
        confirmCode: data.preview?.confirmCode || '',
        deletableCount: Number(data.preview?.deletableCount) || 0
      });
    } catch {
      onNotify('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'err');
    } finally {
      setPreviewBusy(false);
    }
  };

  const executeUndo = async (entryId: number, mode: 'delete' | 'archive') => {
    const entry = history.find((h) => h.id === entryId);
    if (!entry) return;
    const picked = selectedHistoryIds[entryId]?.length
      ? selectedHistoryIds[entryId]
      : entry.items.filter((i) => i.status === 'active').map((i) => i.id);
    if (!picked.length) {
      onNotify('ไม่มีรายการที่เลือกสำหรับจัดการ', 'err');
      return;
    }
    setPendingConfirm(null);
    setUndoBusyKey(`${entryId}:${mode}`);
    try {
      const res = await fetch(`/api/bot/deploy-history/${entryId}/undo`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemIds: picked, mode })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        onNotify(data.error || 'ย้อนกลับไม่สำเร็จ', 'err');
        return;
      }
      const deletedCount = data.result?.deleted?.length || 0;
      const archivedCount = data.result?.archived?.length || 0;
      onNotify(
        `${mode === 'archive' ? `ซ่อนเก็บ ${archivedCount}` : `ลบ ${deletedCount}`} รายการแล้ว${resultDetailText(data.result)}`,
        'ok'
      );
      setSelectedHistoryIds((prev) => ({ ...prev, [entryId]: [] }));
      await loadHistory();
    } catch {
      onNotify('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'err');
    } finally {
      setUndoBusyKey('');
    }
  };

  const executeCleanup = async (
    mode: 'delete' | 'archive',
    preview?: { previewId?: string; confirmCode?: string }
  ) => {
    const picked = liveItems.filter((item) => selectedCleanupKeys.includes(`${item.kind}:${item.id}`));
    if (!picked.length) {
      onNotify('ติ๊กเลือกห้องหรือยศก่อน', 'err');
      return;
    }
    if (mode === 'delete' && !preview?.previewId) {
      onNotify('กดดูก่อนลบก่อน ยังลบเลยไม่ได้', 'err');
      return;
    }
    setPendingConfirm(null);
    setCleanupBusy(true);
    try {
      const res = await fetch('/api/bot/guild-cleanup', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId, mode, items: picked,
          previewId: preview?.previewId || '',
          confirmCode: preview?.confirmCode || '',
          // เจ้าของอ่านผลดูก่อนลบและกดยืนยันชั้นสุดท้ายเองแล้ว
          doubleConfirmed: true, confirmMembers: true, confirmHumanMessages: true
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        onNotify(data.error || 'จัดการรายการไม่สำเร็จ', 'err');
        return;
      }
      const deletedCount = data.result?.deleted?.length || 0;
      const archivedCount = data.result?.archived?.length || 0;
      onNotify(
        `${mode === 'archive' ? `ซ่อนเก็บแล้ว ${archivedCount}` : `ลบ ${deletedCount}`} รายการ${resultDetailText(data.result)}`,
        'ok'
      );
      await loadLiveResources();
    } catch {
      onNotify('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'err');
    } finally {
      setCleanupBusy(false);
    }
  };

  if (!guildId || !botPresent) return null;

  return (
    <section className="rounded-2xl border border-white/10 bg-[#14111a]/80 backdrop-blur-md p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-semibold text-white">เช็กก่อนสร้าง &amp; ย้อนกลับได้</h3>
          <p className="text-xs text-zinc-400">ดูก่อนสร้างจริงว่าจะเพิ่มอะไรบ้าง ลบหรือซ่อนเก็บเฉพาะห้อง/ยศที่ไม่ชอบ ยศสำคัญจะไม่แตะให้</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'preview' as const, label: 'ตรวจก่อนสร้าง', icon: Eye },
            { id: 'history' as const, label: 'ประวัติ & ย้อนกลับ', icon: History },
            { id: 'cleanup' as const, label: 'เคลียร์ของเดิม', icon: Trash2 }
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setPendingConfirm(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium border transition cursor-pointer ${
                tab === id
                  ? 'border-pink-500/50 bg-pink-500/15 text-pink-200'
                  : 'border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {pendingConfirm && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-100">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" />
            <div>
              <strong>ยืนยันการ{pendingConfirm.mode === 'archive' ? 'ซ่อนเก็บ' : 'ลบทิ้งถาวร'} {pendingConfirm.count} รายการ?</strong>
              <p className="text-amber-200/80 mt-0.5">
                {pendingConfirm.mode === 'archive'
                  ? 'ห้องที่เลือกจะย้ายไปหมวด 📦-archive และซ่อนจาก @everyone (กู้คืนได้)'
                  : 'อ่านผลกระทบรายชิ้นด้านล่างให้ครบก่อนกดยืนยันชั้นสุดท้าย ของที่ลบไม่ได้จะบอกเหตุผลไว้'}
              </p>
              {pendingConfirm.mode === 'delete' && pendingConfirm.previewLines && (
                <div className="mt-2 max-h-48 overflow-y-auto rounded-lg bg-black/30 p-2.5 space-y-1 text-[11px] leading-5 text-amber-50/90">
                  {pendingConfirm.previewLines.map((line, i) => (
                    <div key={i} className="whitespace-pre-wrap break-words">{line}</div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPendingConfirm(null)}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={pendingConfirm.mode === 'delete' && !pendingConfirm.deletableCount}
              onClick={() => {
                if (pendingConfirm.type === 'undo' && pendingConfirm.entryId) {
                  void executeUndo(pendingConfirm.entryId, pendingConfirm.mode);
                } else {
                  void executeCleanup(pendingConfirm.mode, pendingConfirm);
                }
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-40 ${
                pendingConfirm.mode === 'archive' ? 'bg-sky-600 hover:bg-sky-500' : 'bg-red-600 hover:bg-red-500'
              }`}
            >
              {pendingConfirm.mode === 'delete' && !pendingConfirm.deletableCount
                ? 'ลบไม่ได้ตามเหตุผลด้านบน'
                : 'ยืนยันชั้นสุดท้าย'}
            </button>
          </div>
        </div>
      )}

      {tab === 'preview' && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => void runPreviewDiff()}
            disabled={diffLoading}
            className="inline-flex items-center gap-2 rounded-xl bg-pink-600 hover:bg-pink-500 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
          >
            {diffLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
            ตรวจสิ่งที่จะสร้างก่อนกดจริง
          </button>

          {diff && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-1.5">
                <div className="font-semibold text-white flex items-center justify-between">
                  <span>ยศที่จะสร้าง</span>
                  <span className="text-emerald-300">+{diff.summary.createRolesCount} ใหม่</span>
                </div>
                {diff.toCreateRoles.length > 0 && (
                  <div className="space-y-1 text-emerald-200/90">
                    {diff.toCreateRoles.map((r, i) => (
                      <div key={i}>+ {displayLegacyTestName(r.name)}</div>
                    ))}
                  </div>
                )}
                {diff.toSkipRoles.length > 0 && (
                  <div className="pt-1 text-zinc-500">ข้ามที่มีอยู่แล้ว: {diff.toSkipRoles.map(n => displayLegacyTestName(n)).join(', ')}</div>
                )}
              </div>

              <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-1.5">
                <div className="font-semibold text-white flex items-center justify-between">
                  <span>หมวดที่จะสร้าง</span>
                  <span className="text-emerald-300">+{diff.summary.createCatsCount} ใหม่</span>
                </div>
                {diff.toCreateCats.length > 0 && (
                  <div className="space-y-1 text-emerald-200/90">
                    {diff.toCreateCats.map((c, i) => (
                      <div key={i}>+ {c}</div>
                    ))}
                  </div>
                )}
                {diff.toSkipCats.length > 0 && (
                  <div className="pt-1 text-zinc-500">ข้ามที่มีชื่อซ้ำ: {diff.toSkipCats.join(', ')}</div>
                )}
              </div>

              <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-1.5">
                <div className="font-semibold text-white flex items-center justify-between">
                  <span>ห้อง (Channels)</span>
                  <span className="text-emerald-300">+{diff.summary.createChannelsCount} ใหม่</span>
                </div>
                {diff.toCreateChannels.length > 0 && (
                  <div className="max-h-32 overflow-y-auto space-y-1 text-emerald-200/90">
                    {diff.toCreateChannels.map((ch, i) => (
                      <div key={i}>+ {ch.type === 'voice' ? '🔊' : '#'} {ch.name}</div>
                    ))}
                  </div>
                )}
                {diff.toSkipChannels.length > 0 && (
                  <div className="pt-1 text-zinc-500">ข้ามชื่อซ้ำ {diff.summary.skipChannelsCount} ห้อง</div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-400">รายการที่สร้างโดย Server Builder ในเซิร์ฟเวอร์นี้</span>
            <button
              type="button"
              onClick={() => void loadHistory()}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/10 cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${historyLoading ? 'animate-spin' : ''}`} />
              รีเฟรช
            </button>
          </div>
          {!historyLoading && history.length === 0 && (
            <div className="rounded-xl border border-white/5 bg-black/25 p-4 text-center text-xs text-zinc-400">
              ยังไม่มีประวัติการสร้างโครงในเซิร์ฟนี้ (กดสร้างครั้งหน้า จะจำทุกห้องกับยศไว้ให้ย้อนกลับได้)
            </div>
          )}
          <div className="space-y-3">
            {history.map((entry) => {
              const activeItems = entry.items.filter((i) => i.status === 'active');
              const pickedCount = (selectedHistoryIds[entry.id] || []).length || activeItems.length;
              return (
                <div key={entry.id} className="rounded-xl border border-white/10 bg-black/30 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white">สร้างครั้งที่ #{entry.id}</span>
                      <span className="text-zinc-400">โดย {entry.actorTag}</span>
                      <span className="text-zinc-500">{new Date(entry.createdAt).toLocaleString('th-TH')}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {activeItems.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => selectAllActiveInEntry(entry)}
                            className="rounded-lg border border-white/10 px-2 py-1 text-[11px] text-zinc-300 hover:bg-white/10 cursor-pointer"
                          >
                            เลือกทั้งหมด
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(undoBusyKey)}
                            onClick={() => setPendingConfirm({ type: 'undo', entryId: entry.id, mode: 'archive', count: pickedCount })}
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                          >
                            <Archive className="h-3 w-3" />
                            ซ่อนเก็บ
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(undoBusyKey) || previewBusy}
                            onClick={() => {
                              const pickedIds = selectedHistoryIds[entry.id]?.length
                                ? selectedHistoryIds[entry.id]
                                : activeItems.map((i) => i.id);
                              void requestDeleteConfirm(
                                'undo',
                                entry.items
                                  .filter((i) => pickedIds.includes(i.id))
                                  .map((i) => ({ kind: i.kind, id: i.id })),
                                entry.id
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 px-2.5 py-1 text-[11px] text-red-200 hover:bg-red-500/25 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            ลบทิ้ง ({pickedCount})
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                    {entry.items.map((item) => {
                      const isDone = item.status !== 'active';
                      const checked = (selectedHistoryIds[entry.id] || []).includes(item.id);
                      return (
                        <label
                          key={item.id}
                          className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                            isDone
                              ? 'border-white/5 bg-white/[0.02] text-zinc-500 line-through'
                              : checked
                                ? 'border-pink-500/40 bg-pink-500/10 text-zinc-100 cursor-pointer'
                                : 'border-white/10 bg-black/30 text-zinc-300 cursor-pointer hover:border-white/20'
                          }`}
                        >
                          {!isDone ? (
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleHistoryItem(entry.id, item.id)}
                              className="accent-pink-500"
                            />
                          ) : (
                            <CheckCircle2 className="h-3 w-3 shrink-0 text-zinc-500" />
                          )}
                          <span className="uppercase text-[9px] px-1 rounded bg-white/10 text-zinc-300">
                            {item.kind === 'role' ? 'ยศ' : item.kind === 'category' ? 'หมวด' : 'ห้อง'}
                          </span>
                          <span className="truncate">{displayLegacyTestName(item.name)}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'cleanup' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="inline-flex items-center gap-1.5 text-amber-200/90">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              จะข้ามยศ @everyone ยศบอท ยศที่สูงกว่าบอท และห้องสุดท้ายให้เอง
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void loadLiveResources()}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/10 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${cleanupLoading ? 'animate-spin' : ''}`} />
                รีเฟรช
              </button>
              <button
                type="button"
                disabled={!selectedCleanupKeys.length || cleanupBusy}
                onClick={() => setPendingConfirm({ type: 'cleanup', mode: 'archive', count: selectedCleanupKeys.length })}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 disabled:opacity-40 px-2.5 py-1 text-[11px] text-sky-200 cursor-pointer"
              >
                <Archive className="h-3 w-3" />
                ซ่อนเก็บ ({selectedCleanupKeys.length})
              </button>
              <button
                type="button"
                disabled={!selectedCleanupKeys.length || cleanupBusy || previewBusy}
                onClick={() => void requestDeleteConfirm(
                  'cleanup',
                  liveItems
                    .filter((item) => selectedCleanupKeys.includes(`${item.kind}:${item.id}`))
                    .map((item) => ({ kind: item.kind, id: item.id }))
                )}
                className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 disabled:opacity-40 px-2.5 py-1 text-[11px] text-red-200 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                ลบ ({selectedCleanupKeys.length})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-56 overflow-y-auto">
            {liveItems.map((item) => {
              const key = `${item.kind}:${item.id}`;
              const checked = selectedCleanupKeys.includes(key);
              return (
                <label
                  key={key}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] cursor-pointer ${
                    checked
                      ? 'border-red-500/40 bg-red-500/10 text-red-100'
                      : 'border-white/10 bg-black/30 text-zinc-300 hover:border-white/20'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedCleanupKeys((prev) =>
                        prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
                      )
                    }
                    className="accent-red-500"
                  />
                  <span className="uppercase text-[9px] px-1 rounded bg-white/10 text-zinc-300">
                    {item.kind === 'role' ? 'ยศ' : item.kind === 'category' ? 'หมวด' : 'ห้อง'}
                  </span>
                  <span className="truncate">{displayLegacyTestName(item.name)}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
