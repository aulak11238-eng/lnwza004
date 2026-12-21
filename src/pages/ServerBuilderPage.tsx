import { useEffect, useRef, useState } from 'react';
import {
  Wand2,
  Rocket,
  ShieldCheck,
  Download,
  Plus,
  Trash2,
  RefreshCw,
  CheckCircle2,
  Hash,
  Volume2,
  Lock,
  Sparkles,
  LayoutGrid,
  Upload,
  FileJson,
  BookmarkPlus,
  RotateCcw,
  GitCompare,
  Cloud,
  Globe,
  Share2,
  X,
  Palette,
  SeparatorHorizontal
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { computeBlueprintDiff, type ExistingGuildSnapshot } from '../utils/blueprintDiff';
import { BuilderUndoCleanupPanel } from '../components/BuilderUndoCleanupPanel';
import { displayLegacyTestName } from '../utils/displayNames';
import { AdminConfirmModal, type AdminConfirmRequest } from '../components/AdminConfirm';
import {
  CURATED_SERVER_BLUEPRINTS,
  DECOR_STYLES,
  ROLE_PALETTES,
  applyRolePalette,
  applyServerDecorStyle,
  createDividerChannel,
  isDividerChannelName,
  type RolePaletteId,
  type ServerDecorStyleId
} from '../utils/serverDecor';
import {
  fetchCloudBlueprints,
  getCloudBoundDiscordId,
  signInWithGoogleCloud,
  signOutGoogleCloud,
  subscribeCloudAuth,
  syncBlueprintToCloud
} from '../lib/firebase';
import type { User } from 'firebase/auth';
import type { Blueprint, CommunityTemplate } from '../types';
import { cloudErrorTh, createInFlightGuard, stableDraftId } from '../utils/cloudDraft';
import { normalizeHealthIssues, type HealthIssueCard } from '../utils/healthIssues';

const BUILDER_DRAFT_KEY = 'meovv_builder_draft_v1';
const BUILDER_PRESETS_KEY = 'meovv_builder_presets_v1';
const GUILD_SNAPSHOTS_KEY = 'meovv_guild_snapshots_v1';

interface SavedBuilderPreset {
  id: string;
  name: string;
  blueprint: Blueprint;
}

interface GuildSnapshotRecord {
  id: string;
  guildId: string;
  guildName: string;
  createdAt: string;
  blueprint: Blueprint;
}

interface DeployJobState {
  jobId: string;
  status: 'running' | 'completed' | 'failed';
  step: number;
  total: number;
  logs: string[];
  error?: string;
}

const PRESET_CATEGORIES: { id: 'all' | 'shop' | 'community' | 'gaming' | 'work'; label: string }[] = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'shop', label: 'ร้านค้า & ตลาด' },
  { id: 'community', label: 'คอมมูนิตี้ & คาเฟ่' },
  { id: 'gaming', label: 'เกม & RP' },
  { id: 'work', label: 'ทำงาน & Dev' }
];

interface HealthResult {
  score: number;
  grade: string;
  issues: HealthIssueCard[];
}

const HEALTH_LEVEL_STYLE: Record<HealthIssueCard['level'], string> = {
  critical: 'bg-rose-500/15 border-rose-400/40 text-rose-200',
  warn: 'bg-amber-500/15 border-amber-400/40 text-amber-200',
  tip: 'bg-sky-500/15 border-sky-400/40 text-sky-200'
};

// การ์ดผลตรวจสุขภาพ: อ่านรู้เรื่องทีละเรื่อง มีวิธีแก้และปุ่มพาไปแก้
function HealthIssueCards({
  issues,
  onAction
}: {
  issues: HealthIssueCard[];
  onAction: (action: string) => void;
}) {
  return (
    <ul className="space-y-2">
      {issues.map(issue => (
        <li
          key={issue.key}
          className="rounded-2xl bg-white/[0.04] border border-white/10 px-3.5 py-3 space-y-1.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${HEALTH_LEVEL_STYLE[issue.level]}`}
            >
              {issue.levelLabel}
            </span>
            <span className="text-xs font-bold text-white">{issue.title}</span>
          </div>
          {issue.detail && <p className="text-[11px] leading-relaxed text-zinc-400">{issue.detail}</p>}
          {issue.fix && (
            <p className="text-[11px] leading-relaxed text-zinc-300">
              <span className="font-semibold text-zinc-100">วิธีแก้:</span> {issue.fix}
            </p>
          )}
          {issue.action && issue.actionLabel && (
            <button
              type="button"
              onClick={() => onAction(issue.action as string)}
              className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer"
            >
              {issue.actionLabel}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function ServerBuilderPage() {
  const { auth, authChecked, navigate, selectedGuildId, setSelectedGuildId, openAuthModal, showToast } = useApp();

  const [activePreset, setActivePreset] = useState(CURATED_SERVER_BLUEPRINTS[0].id);
  const [presetCategory, setPresetCategory] = useState<'all' | 'shop' | 'community' | 'gaming' | 'work'>('all');
  const [decorStyle, setDecorStyle] = useState<ServerDecorStyleId>('royal_frame');
  const [smallCapsEnabled, setSmallCapsEnabled] = useState(true);
  const [paletteId, setPaletteId] = useState<RolePaletteId>('royal_rose');

  const [blueprint, setBlueprint] = useState<Blueprint>(() => {
    try {
      const raw = localStorage.getItem(BUILDER_DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.cats) && Array.isArray(parsed.roles)) return parsed;
      }
    } catch {}
    return CURATED_SERVER_BLUEPRINTS[0].blueprint;
  });
  const [savedBlueprints, setSavedBlueprints] = useState<SavedBuilderPreset[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(BUILDER_PRESETS_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  });
  const [blueprintSaveName, setBlueprintSaveName] = useState('');
  const [blueprintPrompt, setBlueprintPrompt] = useState('');
  const [generatingBlueprint, setGeneratingBlueprint] = useState(false);

  const [bpHealth, setBpHealth] = useState<HealthResult | null>(null);
  const [guildAudit, setGuildAudit] = useState<{
    guildName: string;
    healthScore: number;
    grade: string;
    issues: HealthIssueCard[];
  } | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [deployStatus, setDeployStatus] = useState<string>('');
  const [deployJob, setDeployJob] = useState<DeployJobState | null>(null);
  const [historyRefreshSignal, setHistoryRefreshSignal] = useState(0);
  const [deploying, setDeploying] = useState(false);
  const [deployConfirmOpen, setDeployConfirmOpen] = useState(false);
  // แบบร่างเดิมก่อนเลือกเทมเพลต/ก่อนเปิดยืนยัน เก็บไว้ให้กดยกเลิกกลับได้
  // เลือกเทมเพลตซ้อนหลายครั้งก็ยังคืนแบบร่างแรกสุด ไม่ใช่เทมเพลตตัวก่อนหน้า
  const [templateSnapshot, setTemplateSnapshot] = useState<{
    blueprint: Blueprint;
    activePreset: string;
    label: string;
  } | null>(null);
  const [deployConfirmed, setDeployConfirmed] = useState(false);
  const [autoSnapshotOnDeploy, setAutoSnapshotOnDeploy] = useState(true);
  const [guildSnapshots, setGuildSnapshots] = useState<GuildSnapshotRecord[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(GUILD_SNAPSHOTS_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  });
  const [liveGuildSnapshot, setLiveGuildSnapshot] = useState<ExistingGuildSnapshot | null>(null);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [savingBlueprint, setSavingBlueprint] = useState(false);
  // สถานะคลาวด์ล่าสุดโชว์ค้างไว้ใต้ปุ่ม สำเร็จหรือพังเห็นชัด ไม่หายไปกับ toast
  const [cloudStatus, setCloudStatus] = useState<{
    tone: 'info' | 'success' | 'error';
    text: string;
    retry: 'load' | 'save' | null;
  } | null>(null);
  const [communityError, setCommunityError] = useState('');
  // กดรัวระหว่างงานเดิมยังไม่จบ ใช้คำขอเดิม ไม่สร้างแบบร่าง/เทมเพลตซ้ำ
  const cloudGuardRef = useRef(createInFlightGuard());
  // บันทึกขึ้นคลาวด์พังแล้วกดลองใหม่ ต้องใช้ชื่อกับแบบเดิมเป๊ะ
  // ไม่งั้นชื่อที่ล้างไปแล้วกลายเป็นชื่อใหม่ เกิดแบบร่างซ้ำอีกรายการ
  const cloudRetrySaveRef = useRef<{ name: string; blueprint: Blueprint } | null>(null);

  const [communityModalOpen, setCommunityModalOpen] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<AdminConfirmRequest | null>(null);
  const [communityTemplates, setCommunityTemplates] = useState<CommunityTemplate[]>([]);
  const [loadingCommunity, setLoadingCommunity] = useState(false);
  const [publishTitle, setPublishTitle] = useState('');
  const [publishDesc, setPublishDesc] = useState('');
  const [publishingTemplate, setPublishingTemplate] = useState(false);

  const managedGuilds = auth?.managedGuilds || [];
  const selectedGuild = managedGuilds.find(g => g.id === selectedGuildId) || null;

  const rememberDraftBeforeTemplate = (label: string) => {
    setTemplateSnapshot(prev =>
      prev ?? {
        blueprint: JSON.parse(JSON.stringify(blueprint)) as Blueprint,
        activePreset,
        label
      }
    );
  };

  // ยกเลิกเทมเพลต: คืนแบบร่างเดิม ปิดหน้าต่างยืนยัน ไม่เรียก API
  // สร้าง/ติดตั้งอะไรเลย และไม่ลบแบบร่างเดิมที่เก็บไว้ในเครื่อง
  const cancelTemplateSelection = () => {
    if (templateSnapshot) {
      setBlueprint(JSON.parse(JSON.stringify(templateSnapshot.blueprint)) as Blueprint);
      setActivePreset(templateSnapshot.activePreset);
      setTemplateSnapshot(null);
      showToast('ยกเลิกเทมเพลตแล้ว กลับไปใช้แบบร่างเดิม ไม่ได้สร้างอะไรเข้า Discord', 'info');
    }
    setDeployConfirmed(false);
    setDeployConfirmOpen(false);
  };

  const loadCommunityTemplates = async () => cloudGuardRef.current.run('community-load', async () => {
    setLoadingCommunity(true);
    setCommunityError('');
    try {
      const res = await fetch('/api/templates?kind=blueprint', {
        credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(15000)
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !Array.isArray(data.templates)) {
        throw new Error(data?.error || 'โหลดเทมเพลตชุมชนไม่สำเร็จ');
      }
      setCommunityTemplates(data.templates);
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      setCommunityError(timedOut
        ? 'โหลดเทมเพลตชุมชนนานเกินไป เน็ตหรือเซิร์ฟเวอร์ตอบช้า กดลองใหม่ได้เลย'
        : err instanceof Error ? err.message : 'โหลดเทมเพลตชุมชนไม่สำเร็จ กดลองใหม่ได้เลย');
    } finally {
      setLoadingCommunity(false);
    }
  });

  const handleDeleteBlueprintTemplate = async (tpl: CommunityTemplate) => {
    try {
      const res = await fetch(`/api/templates/${encodeURIComponent(tpl.id)}`, {
        method: 'DELETE',
        credentials: 'include'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'ลบเทมเพลตไม่สำเร็จ', 'error');
        return;
      }
      setCommunityTemplates(prev => prev.filter(item => item.id !== tpl.id));
      showToast(`ลบเทมเพลต "${displayLegacyTestName(tpl.title)}" แล้ว`, 'success');
    } catch {
      showToast('ลบเทมเพลตไม่สำเร็จ', 'error');
    }
  };

  const handlePublishBlueprintTemplate = async () => {
    const cleanTitle = publishTitle.trim();
    if (cleanTitle.length < 2) {
      showToast('ตั้งชื่อเทมเพลตอย่างน้อย 2 ตัวอักษร', 'warn');
      return;
    }
    await cloudGuardRef.current.run('community-publish', async () => {
      setPublishingTemplate(true);
      try {
        const res = await fetch('/api/templates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          signal: AbortSignal.timeout(20000),
          body: JSON.stringify({
            kind: 'blueprint',
            title: cleanTitle,
            description: publishDesc.trim(),
            payload: blueprint
          })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) {
          showToast(data?.error || 'แชร์เทมเพลตไม่สำเร็จ ลองกดแชร์อีกครั้ง', 'error');
          return;
        }
        setPublishTitle('');
        setPublishDesc('');
        showToast(
          data.template?.duplicate
            ? 'เทมเพลตนี้แชร์ไว้แล้ว ไม่ได้สร้างซ้ำให้'
            : 'แชร์เทมเพลตเซิร์ฟเวอร์ให้ชุมชนแล้ว!',
          'success'
        );
        await loadCommunityTemplates();
      } catch (err) {
        const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
        showToast(timedOut
          ? 'แชร์เทมเพลตนานเกินไป เช็กในรายการก่อนกดซ้ำ ถ้ายังไม่มีค่อยกดแชร์อีกครั้ง'
          : 'แชร์เทมเพลตไม่สำเร็จ เน็ตอาจหลุด ลองกดแชร์อีกครั้ง', 'error');
      } finally {
        setPublishingTemplate(false);
      }
    });
  };

  const handleUseCommunityTemplate = async (tpl: CommunityTemplate) => {
    const p = (tpl.payload || {}) as Partial<Blueprint>;
    if (!Array.isArray(p.cats) || !Array.isArray(p.roles)) {
      showToast('ข้อมูลเทมเพลตไม่สมบูรณ์', 'warn');
      return;
    }
    rememberDraftBeforeTemplate(tpl.title);
    setActivePreset('');
    setBlueprint({
      themeColor: p.themeColor || '#e12d84',
      cats: p.cats,
      roles: p.roles
    });
    setCommunityModalOpen(false);
    showToast(`โหลดเทมเพลตชุมชน "${displayLegacyTestName(tpl.title)}" แล้ว`, 'success');
    try {
      await fetch(`/api/templates/${encodeURIComponent(tpl.id)}/use`, { method: 'POST' });
    } catch {}
  };

  const prevAuthUidRef = useRef<string>(auth?.user?.id || '');

  useEffect(() => {
    const activeDiscordId = auth?.authenticated && auth?.user?.id ? String(auth.user.id) : '';
    if (!getCloudBoundDiscordId()) {
      setCloudUser(null);
      return;
    }
    const unsub = subscribeCloudAuth(st => {
      if (!st.user) {
        setCloudUser(null);
        return;
      }
      const boundId = getCloudBoundDiscordId();
      if ((boundId && boundId !== activeDiscordId) || (activeDiscordId && !boundId)) {
        setCloudUser(null);
        void signOutGoogleCloud().catch(() => {});
        return;
      }
      setCloudUser(st.user);
    });
    return unsub;
  }, [auth?.authenticated, auth?.user?.id]);

  useEffect(() => {
    const nextUid = auth?.authenticated && auth?.user?.id ? String(auth.user.id) : '';
    if (prevAuthUidRef.current && prevAuthUidRef.current !== nextUid) {
      setBlueprint(CURATED_SERVER_BLUEPRINTS[0].blueprint);
      setSavedBlueprints([]);
      setGuildSnapshots([]);
    }
    prevAuthUidRef.current = nextUid;
  }, [auth?.authenticated, auth?.user?.id]);

  useEffect(() => {
    try {
      localStorage.setItem(BUILDER_DRAFT_KEY, JSON.stringify(blueprint));
    } catch {}
  }, [blueprint]);

  useEffect(() => {
    try {
      localStorage.setItem(BUILDER_PRESETS_KEY, JSON.stringify(savedBlueprints));
    } catch {}
  }, [savedBlueprints]);

  useEffect(() => {
    try {
      localStorage.setItem(GUILD_SNAPSHOTS_KEY, JSON.stringify(guildSnapshots));
    } catch {}
  }, [guildSnapshots]);

  // บันทึกแบบร่าง: ในเครื่องเสมอ ขึ้นคลาวด์เมื่อเชื่อมไว้ และบอกผลทุกครั้ง
  // รหัสคงที่จากชื่อ+เนื้อหา กดซ้ำแบบเดิมทับรายการเดิม ไม่เกิดซ้ำเป็นแถว
  const handleSaveCustomBlueprint = async (retryOf?: { name: string; blueprint: Blueprint }) =>
    cloudGuardRef.current.run('cloud-save', async () => {
    const clean = retryOf?.name || blueprintSaveName.trim() || `แบบเซิร์ฟ ${savedBlueprints.length + 1}`;
    const snapshot = JSON.parse(JSON.stringify(retryOf?.blueprint || blueprint)) as Blueprint;
    const bpId = stableDraftId(clean, snapshot);
    const next: SavedBuilderPreset = { id: bpId, name: clean, blueprint: snapshot };
    setSavedBlueprints(prev => [next, ...prev.filter(x => x.id !== bpId)].slice(0, 12));
    setBlueprintSaveName('');
    if (!cloudUser?.uid) {
      setCloudStatus({
        tone: 'info',
        text: `บันทึก "${clean}" ไว้ในเครื่องนี้แล้ว ยังไม่ได้ขึ้นคลาวด์ กดปุ่มคลาวด์เพื่อเชื่อม Google แล้วบันทึกอีกครั้งจะขึ้นคลาวด์ให้`,
        retry: null
      });
      showToast(`บันทึกแบบเซิร์ฟ "${clean}" ในเครื่องแล้ว`, 'success');
      return;
    }
    if (!cloudUser.emailVerified) {
      cloudRetrySaveRef.current = { name: clean, blueprint: snapshot };
      setCloudStatus({
        tone: 'error',
        text: `บันทึก "${clean}" ในเครื่องแล้ว แต่ขึ้นคลาวด์ไม่ได้ อีเมลบัญชี Google ยังไม่ยืนยัน ยืนยันก่อนแล้วกดบันทึกอีกครั้ง`,
        retry: 'save'
      });
      showToast('บันทึกในเครื่องแล้ว ขึ้นคลาวด์ไม่ได้ อีเมล Google ยังไม่ยืนยัน', 'warn');
      return;
    }
    setSavingBlueprint(true);
    setCloudStatus({ tone: 'info', text: `กำลังบันทึก "${clean}" ขึ้นคลาวด์…`, retry: null });
    try {
      await syncBlueprintToCloud(cloudUser.uid, {
        id: bpId,
        name: clean,
        themeColor: snapshot.themeColor || '#e12d84',
        catsCount: snapshot.cats.length,
        rolesCount: snapshot.roles.length,
        cats: snapshot.cats,
        roles: snapshot.roles
      });
      cloudRetrySaveRef.current = null;
      setCloudStatus({ tone: 'success', text: `บันทึก "${clean}" ขึ้นคลาวด์แล้ว เปิดเครื่องอื่นเชื่อมบัญชีเดิมแล้วกดดึงจากคลาวด์ได้เลย`, retry: null });
      showToast(`บันทึกแบบเซิร์ฟ "${clean}" ขึ้นคลาวด์แล้ว`, 'success');
    } catch (err) {
      cloudRetrySaveRef.current = { name: clean, blueprint: snapshot };
      const text = cloudErrorTh(err, 'บันทึกแบบร่างขึ้นคลาวด์');
      setCloudStatus({ tone: 'error', text: `${text} (แบบร่าง "${clean}" เก็บไว้ในเครื่องแล้ว)`, retry: 'save' });
      showToast(text, 'error');
    } finally {
      setSavingBlueprint(false);
    }
    });

  // ดึงแบบร่างจากคลาวด์: เชื่อมบัญชีก่อนถ้ายังไม่เชื่อม จบทุกครั้งพร้อมบอกผล
  // ปุ่มไม่ค้าง disabled เงียบ ๆ เพราะทุกขั้นมีตัวตัดเวลาและ finally ปลดปุ่ม
  const handleLoadCloudBlueprints = async () => cloudGuardRef.current.run('cloud-load', async () => {
    setCloudSyncing(true);
    setCloudStatus({
      tone: 'info',
      text: cloudUser ? 'กำลังดึงแบบร่างจากคลาวด์…' : 'กำลังเปิดหน้าต่างเชื่อม Google เพื่อดึงแบบร่างจากคลาวด์…',
      retry: null
    });
    try {
      const user = cloudUser || (await signInWithGoogleCloud(auth?.user?.id || ''));
      if (!user?.uid) throw new Error('cloud/not-signed-in');
      setCloudUser(user);
      if (!user.emailVerified) {
        const err = new Error('cloud/email-not-verified') as Error & { code?: string };
        err.code = 'cloud/email-not-verified';
        throw err;
      }
      const list = await fetchCloudBlueprints(user.uid);
      if (list.length === 0) {
        setCloudStatus({
          tone: 'info',
          text: 'เชื่อมคลาวด์แล้ว แต่ยังไม่มีแบบร่างบนคลาวด์ กดบันทึกแบบก่อน แล้วเครื่องอื่นจะดึงได้',
          retry: null
        });
        showToast('ยังไม่พบแบบเซิร์ฟที่บันทึกไว้บนคลาวด์', 'info');
        return;
      }
      setSavedBlueprints(prev => {
        const byId = new Map(prev.map(item => [item.id, item]));
        for (const bp of list) {
          byId.set(bp.id, {
            id: bp.id,
            name: bp.name,
            blueprint: {
              themeColor: bp.themeColor,
              cats: (Array.isArray(bp.cats) ? bp.cats : []).map(c => ({
                name: c.name,
                chs: (Array.isArray(c.chs) ? c.chs : []).map(ch => ({
                  name: ch.name,
                  type: ch.type,
                  access: ch.access,
                  tag: (ch.tag === 'ticket' || ch.tag === 'verify' ? ch.tag : '') as '' | 'ticket' | 'verify'
                }))
              })),
              roles: Array.isArray(bp.roles) ? bp.roles : []
            }
          });
        }
        return [...byId.values()].slice(0, 15);
      });
      setCloudStatus({ tone: 'success', text: `ดึงแบบร่างจากคลาวด์มา ${list.length} รายการแล้ว กดชื่อแบบด้านล่างเพื่อโหลดใช้ได้เลย`, retry: null });
      showToast(`ซิงก์แบบเซิร์ฟจากคลาวด์ ${list.length} รายการแล้ว`, 'success');
    } catch (err) {
      const text = cloudErrorTh(err, 'โหลดแบบร่างจากคลาวด์');
      setCloudStatus({ tone: 'error', text, retry: 'load' });
      showToast(text, 'error');
    } finally {
      setCloudSyncing(false);
    }
  });

  useEffect(() => {
    let active = true;
    fetch('/api/analyze-blueprint', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blueprint })
    })
      .then(r => r.json())
      .then(d => {
        if (active && d?.ok && d.health) {
          setBpHealth({
            score: Number(d.health.score ?? 0),
            grade: String(d.health.grade || 'A'),
            issues: normalizeHealthIssues(d.health.issues)
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [blueprint]);

  useEffect(() => {
    if (!auth?.authenticated || !selectedGuildId || !selectedGuild?.botPresent) {
      setLiveGuildSnapshot(null);
      return;
    }
    let active = true;
    fetch(`/api/bot/guild-resources?guildId=${encodeURIComponent(selectedGuildId)}`, {
      credentials: 'include'
    })
      .then(r => r.json())
      .then(d => {
        if (!active || !d?.ok) return;
        setLiveGuildSnapshot({
          categories: Array.isArray(d.categories) ? d.categories : [],
          textChannels: Array.isArray(d.textChannels) ? d.textChannels : [],
          roles: Array.isArray(d.roles) ? d.roles : []
        });
      })
      .catch(() => {
        if (active) setLiveGuildSnapshot(null);
      });
    return () => {
      active = false;
    };
  }, [auth?.authenticated, selectedGuildId, selectedGuild?.botPresent]);

  const handleGenerateBlueprint = async () => {
    if (!blueprintPrompt.trim()) {
      showToast('พิมพ์แนวเซิร์ฟที่อยากได้ก่อน', 'warn');
      return;
    }
    setGeneratingBlueprint(true);
    try {
      const res = await fetch('/api/ai/blueprint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: blueprintPrompt.trim() })
      });
      const data = await res.json();
      if (data?.ok && data.blueprint) {
        setBlueprint(data.blueprint);
        setActivePreset('');
        showToast('สร้างโครงสร้างเซิร์ฟเรียบร้อยแล้ว', 'success');
      } else {
        showToast(data?.error || 'สร้างโครงสร้างไม่สำเร็จ', 'error');
      }
    } catch {
      showToast('สร้างโครงสร้างอัตโนมัติไม่สำเร็จ ลองใหม่อีกครั้ง', 'error');
    } finally {
      setGeneratingBlueprint(false);
    }
  };

  const handleExportBlueprintJson = () => {
    try {
      const blob = new Blob([JSON.stringify(blueprint, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `meovv-blueprint-${activePreset || 'custom'}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('ดาวน์โหลดไฟล์แบบร่าง .json แล้ว', 'success');
    } catch {
      showToast('ส่งออกไฟล์ไม่สำเร็จ', 'error');
    }
  };

  const handleImportBlueprintJson = async (file?: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.cats)) {
        showToast('ไฟล์แบบร่างไม่ถูกต้อง (ต้องมีหมวดหมู่ cats)', 'warn');
        return;
      }
      setBlueprint({
        themeColor: String(parsed.themeColor || '#e12d84'),
        cats: parsed.cats,
        roles: Array.isArray(parsed.roles) ? parsed.roles : []
      });
      setActivePreset('');
      showToast('นำเข้าแบบร่างเซิร์ฟเวอร์เรียบร้อย', 'success');
    } catch {
      showToast('อ่านไฟล์ .json ไม่สำเร็จ', 'error');
    }
  };

  const handleAuditGuild = async () => {
    if (!selectedGuildId) {
      openAuthModal('เข้าสู่ระบบและเลือกเซิร์ฟเวอร์ก่อนตรวจสุขภาพ');
      return;
    }
    setAuditing(true);
    try {
      const res = await fetch(`/api/bot/guild-health?guildId=${encodeURIComponent(selectedGuildId)}`, {
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'ตรวจสุขภาพเซิร์ฟไม่สำเร็จ (ตรวจสอบว่าบอทอยู่ในเซิร์ฟแล้ว)', 'warn');
        return;
      }
      // ผลตรวจมาเป็นก้อนข้อมูล ต้องแปลงเป็นการ์ดข้อความก่อนเสมอ
      // เดิมวางลงหน้าจอตรง ๆ เว็บเลยพังทั้งหน้า
      setGuildAudit({
        guildName: data.guildName || 'Discord Server',
        healthScore: Number(data.health?.score || 0),
        grade: String(data.health?.grade || ''),
        issues: normalizeHealthIssues(data.health?.issues, data.security?.risks, data.security?.items)
      });
      showToast('ตรวจสุขภาพเซิร์ฟเวอร์เรียบร้อย', 'success');
    } catch {
      showToast('ตรวจสุขภาพเซิร์ฟไม่สำเร็จ', 'error');
    } finally {
      setAuditing(false);
    }
  };

  const handleHealthAction = (action: string) => {
    if (action === 'card-rules') {
      navigate('studio');
      return;
    }
    if (action === 'organize' || action === 'decorate' || action === 'topics') {
      document
        .getElementById('builder-decor')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      showToast('จัดหมวดหมู่ ชื่อห้อง และคำอธิบายจากส่วนตกแต่งกับโครงห้องด้านบน แล้วกดสร้างเข้าเซิร์ฟอีกครั้ง', 'info');
      return;
    }
    navigate('bot');
  };

  const captureGuildSnapshot = async (guildId: string, loadIntoEditor: boolean): Promise<boolean> => {
    try {
      const res = await fetch('/api/bot/guild-backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ guildId })
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.blueprint) {
        if (loadIntoEditor) showToast(data?.error || 'สำรองโครงสร้างไม่สำเร็จ', 'warn');
        return false;
      }
      const gName = selectedGuild?.name || data.guildName || `Guild ${guildId.slice(-4)}`;
      const snapId = `snap_${stableDraftId(`Backup:${guildId}`, data.blueprint).slice(3)}`;
      const snap: GuildSnapshotRecord = {
        id: snapId,
        guildId,
        guildName: gName,
        createdAt: new Date().toISOString(),
        blueprint: data.blueprint
      };
      setGuildSnapshots(prev => [snap, ...prev.filter(x => x.id !== snapId)].slice(0, 10));
      if (cloudUser?.uid && cloudUser.emailVerified) {
        void syncBlueprintToCloud(cloudUser.uid, {
          id: snapId,
          name: `Backup: ${gName}`.slice(0, 80),
          themeColor: data.blueprint.themeColor || '#e12d84',
          catsCount: data.blueprint.cats?.length || 0,
          rolesCount: data.blueprint.roles?.length || 0,
          cats: data.blueprint.cats || [],
          roles: data.blueprint.roles || []
        }).then(() => {
          setCloudStatus({ tone: 'success', text: `สำรองโครงสร้าง ${gName} ขึ้นคลาวด์แล้ว`, retry: null });
        }).catch(err => {
          setCloudStatus({
            tone: 'error',
            text: `${cloudErrorTh(err, 'สำรองโครงสร้างขึ้นคลาวด์')} (สำรองในเครื่องนี้ไว้แล้ว)`,
            retry: null
          });
        });
      }
      if (loadIntoEditor) {
        setBlueprint(data.blueprint);
        setActivePreset('');
        showToast('ดูดและสำรองโครงสร้างจากเซิร์ฟเวอร์จริงแล้ว', 'success');
      }
      return true;
    } catch {
      if (loadIntoEditor) showToast('สำรองโครงสร้างไม่สำเร็จ', 'error');
      return false;
    }
  };

  const handleBackupGuild = async () => {
    if (!selectedGuildId) {
      openAuthModal('เลือกเซิร์ฟเวอร์ก่อนดูดโครงสร้าง');
      return;
    }
    await captureGuildSnapshot(selectedGuildId, true);
  };

  const handleDeployBlueprint = async () => {
    if (!selectedGuildId) {
      openAuthModal('เข้าสู่ระบบและเลือกเซิร์ฟเวอร์ก่อนส่งโครงสร้างเข้า Discord');
      return;
    }
    setDeploying(true);
    setDeployJob(null);
    setDeployStatus(
      autoSnapshotOnDeploy && selectedGuild?.botPresent
        ? 'กำลังสำรองโครงสร้างเดิมของเซิร์ฟก่อนสร้างใหม่...'
        : 'กำลังเริ่มส่งคำสั่งสร้างหมวดหมู่ ห้อง และยศ...'
    );

    if (autoSnapshotOnDeploy && selectedGuild?.botPresent) {
      const snapped = await captureGuildSnapshot(selectedGuildId, false);
      if (snapped) {
        showToast('สำรองโครงสร้างเดิมของเซิร์ฟเวอร์เก็บไว้แล้ว', 'info');
      }
    }

    setDeployStatus('กำลังส่งคำสั่งสร้างหมวดหมู่ ห้อง และยศเข้า Discord...');
    try {
      const res = await fetch('/api/bot/deploy-blueprint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ guildId: selectedGuildId, blueprint })
      });
      const data = await res.json();
      const jobId = data?.job?.jobId || data?.job?.id;
      if (!res.ok || !data.ok || !jobId) {
        setDeploying(false);
        setDeployStatus(data?.error || 'ส่งเข้า Discord ไม่สำเร็จ');
        showToast(data?.error || 'ส่งเข้า Discord ไม่สำเร็จ', 'error');
        return;
      }

      setDeployJob({
        jobId,
        status: data.job.status || 'running',
        step: Number(data.job.step || 0),
        total: Math.max(1, Number(data.job.total || 1)),
        logs: Array.isArray(data.job.logs) ? data.job.logs : []
      });

      let pollCount = 0;
      const poll = async () => {
        pollCount += 1;
        try {
          const jr = await fetch(`/api/bot/deploy-jobs/${encodeURIComponent(jobId)}`, {
            credentials: 'include'
          });
          const jd = await jr.json();
          if (jd?.job) {
            const job = jd.job;
            const total = Math.max(1, Number(job.total || 1));
            const step = Math.min(total, Number(job.step || 0));
            const logs: string[] = Array.isArray(job.logs) ? job.logs : [];
            setDeployJob({
              jobId,
              status: job.status,
              step,
              total,
              logs,
              error: job.error || ''
            });
            setDeployStatus(logs[logs.length - 1] || `ดำเนินการ ${step}/${total} ขั้นตอน`);
            if (job.status === 'completed' || job.status === 'done') {
              setDeploying(false);
              setTemplateSnapshot(null);
              setHistoryRefreshSignal((n) => n + 1);
              showToast('สร้างโครงสร้างใน Discord สำเร็จ!', 'success');
              return;
            }
            if (job.status === 'failed' || job.status === 'error') {
              setDeploying(false);
              showToast(job.error || 'สร้างโครงสร้างไม่สำเร็จ', 'error');
              return;
            }
          }
        } catch {}
        if (pollCount < 60) {
          window.setTimeout(poll, 1200);
        } else {
          setDeploying(false);
        }
      };
      window.setTimeout(poll, 900);
    } catch {
      setDeploying(false);
      showToast('ส่งเข้า Discord ไม่สำเร็จ', 'error');
    }
  };

  const addCategory = () => {
    setBlueprint(prev => ({
      ...prev,
      cats: [
        ...prev.cats,
        { name: 'หมวดหมู่ใหม่', chs: [{ name: 'ห้องแชทใหม่', type: 'text', access: 'member', tag: '' }] }
      ]
    }));
  };

  const removeCategory = (catIdx: number) => {
    setBlueprint(prev => ({
      ...prev,
      cats: prev.cats.filter((_, idx) => idx !== catIdx)
    }));
  };

  const addChannel = (catIdx: number) => {
    setBlueprint(prev => ({
      ...prev,
      cats: prev.cats.map((c, idx) =>
        idx === catIdx
          ? { ...c, chs: [...c.chs, { name: 'ห้องใหม่', type: 'text', access: 'member', tag: '', topic: '' }] }
          : c
      )
    }));
  };

  const addDividerChannel = (catIdx: number) => {
    setBlueprint(prev => ({
      ...prev,
      cats: prev.cats.map((c, idx) =>
        idx === catIdx ? { ...c, chs: [...c.chs, createDividerChannel(decorStyle)] } : c
      )
    }));
    showToast('เพิ่มเส้นคั่นตกแต่งลงหมวดหมู่แล้ว', 'success');
  };

  const handleApplyDecor = (nextStyle = decorStyle, nextSmallCaps = smallCapsEnabled) => {
    setDecorStyle(nextStyle);
    setSmallCapsEnabled(nextSmallCaps);
    setBlueprint(prev => applyServerDecorStyle(prev, nextStyle, { smallCaps: nextSmallCaps }));
    const label = DECOR_STYLES.find(s => s.id === nextStyle)?.label || nextStyle;
    showToast(`จัดแต่งโครงสร้างทั้งเซิร์ฟสไตล์ "${label}" แล้ว`, 'success');
  };

  const handleApplyColorPalette = (nextPalette: RolePaletteId) => {
    setPaletteId(nextPalette);
    setBlueprint(prev => applyRolePalette(prev, nextPalette));
    const label = ROLE_PALETTES.find(p => p.id === nextPalette)?.label || nextPalette;
    showToast(`ปรับโทนสีและสียศเป็น "${label}" แล้ว`, 'success');
  };

  const visiblePresets =
    presetCategory === 'all'
      ? CURATED_SERVER_BLUEPRINTS
      : CURATED_SERVER_BLUEPRINTS.filter(p => p.category === presetCategory);

  const totalChannels = blueprint.cats.reduce((s, c) => s + c.chs.length, 0);
  const deployPercent = deployJob
    ? Math.min(100, Math.max(0, Math.round((deployJob.step / Math.max(1, deployJob.total)) * 100)))
    : 0;
  const blueprintDiff = liveGuildSnapshot ? computeBlueprintDiff(blueprint, liveGuildSnapshot) : null;

  return (
    <div className="max-w-6xl mx-auto px-4 pt-5 md:pt-8 pb-28 md:pb-16 space-y-6">
      {/* หัวข้อหน้าจัดเซิร์ฟแบบเปิดโล่ง ไม่มีกล่องซ้อน */}
      <section className="space-y-6 pb-6 border-b border-white/10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white [text-wrap:balance]">
              จัดโครงเซิร์ฟเวอร์ Discord
            </h1>
            <p className="text-sm text-zinc-300 leading-relaxed">
              เลือกเทมเพลตหรือพิมพ์บอกแนวที่ต้องการ ดูตัวอย่างก่อนสร้างจริงได้
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate('studio')}
            className="text-xs font-semibold text-zinc-300 hover:text-white underline decoration-white/25 underline-offset-4 inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-pink-300" />
            <span>ไปหน้าแต่งการ์ด</span>
          </button>
        </div>

        {/* แถบสั่ง AI ร่างโครงห้อง (ปุ่มหลักของส่วนนี้) */}
        <form
          onSubmit={e => {
            e.preventDefault();
            handleGenerateBlueprint();
          }}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 border border-white/14 bg-white/[0.03] rounded-2xl sm:rounded-full p-1.5 sm:pl-4 focus-within:border-white/30 transition-colors"
        >
          <input
            type="text"
            autoComplete="off"
            aria-label="บอกแนวเซิร์ฟที่อยากได้"
            value={blueprintPrompt}
            onChange={e => setBlueprintPrompt(e.target.value)}
            placeholder="เช่น ร้านขายคีย์ ห้องรีวิว…"
            className="flex-1 min-w-0 bg-transparent border-0 outline-none px-2 py-2 text-sm text-white placeholder:text-zinc-400"
          />
          <button
            type="submit"
            disabled={generatingBlueprint}
            aria-busy={generatingBlueprint}
            className="btn-glow-white px-5 py-2.5 rounded-full text-xs font-bold flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Wand2 className="w-4 h-4" />
            <span>{generatingBlueprint ? 'กำลังจัดโครง…' : 'สร้างโครงห้อง'}</span>
          </button>
        </form>

        {/* คลังเทมเพลตจัดเซิร์ฟ แยกสีตามหมวดหมู่ให้อ่านง่าย */}
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-bold text-white">
                เทมเพลตสำเร็จรูป ({CURATED_SERVER_BLUEPRINTS.length} แบบ)
              </span>
              <label className="inline-flex items-center gap-1.5 text-xs text-zinc-300">
                <span>สีธีม</span>
                <input
                  type="color"
                  value={blueprint.themeColor || '#e12d84'}
                  onChange={e => setBlueprint(prev => ({ ...prev, themeColor: e.target.value }))}
                  aria-label="สีธีมเซิร์ฟเวอร์"
                  className="w-9 h-9 rounded-full bg-transparent border border-white/20 cursor-pointer shrink-0"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-1 border-b border-white/10">
              {PRESET_CATEGORIES.map(c => {
                const active = presetCategory === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPresetCategory(c.id)}
                    className={`relative min-h-[40px] px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                      active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {c.label}
                    {active && (
                      <span aria-hidden="true" className="absolute inset-x-1.5 bottom-0 h-0.5 rounded-full bg-pink-400" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {visiblePresets.map(p => {
              const isSelected = activePreset === p.id;
              const accentDot =
                p.category === 'shop'
                  ? 'bg-pink-400'
                  : p.category === 'gaming'
                    ? 'bg-sky-400'
                    : p.category === 'community'
                      ? 'bg-emerald-400'
                      : 'bg-amber-400';
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    rememberDraftBeforeTemplate(p.label);
                    setActivePreset(p.id);
                    setBlueprint(JSON.parse(JSON.stringify(p.blueprint)));
                    showToast(`โหลดเทมเพลต "${p.label}" แล้ว`, 'info');
                  }}
                  className={`text-left rounded-xl p-3.5 border transition-colors cursor-pointer space-y-1.5 ${
                    isSelected
                      ? 'bg-pink-500/[0.09] border-pink-400/50'
                      : 'bg-white/[0.02] hover:bg-white/[0.05] border-white/10'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${accentDot}`} aria-hidden="true" />
                    <span className="text-sm font-bold text-white leading-snug">{p.label}</span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">{p.summary}</p>
                </button>
              );
            })}
          </div>

          {templateSnapshot && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-pink-400/25 bg-pink-500/[0.07] px-4 py-3">
              <p className="min-w-0 text-xs leading-relaxed text-zinc-200">
                {templateSnapshot.label
                  ? `กำลังใช้เทมเพลต "${templateSnapshot.label}" แบบร่างเดิมยังเก็บไว้`
                  : 'เก็บแบบร่างก่อนยืนยันไว้ให้แล้ว'}{' '}
                กดยกเลิกเพื่อกลับไปใช้แบบร่างเดิมได้เลย ยังไม่มีอะไรถูกสร้างเข้า Discord
              </p>
              <button
                type="button"
                onClick={cancelTemplateSelection}
                className="btn-glass inline-flex min-h-[44px] shrink-0 items-center rounded-full px-4 py-2 text-xs font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-300"
              >
                ยกเลิกเทมเพลต กลับแบบร่างเดิม
              </button>
            </div>
          )}

          {/* ตัวแต่งกรอบห้องและโทนสียศ แบบเส้นคั่นบางไม่ซ้อนกล่อง */}
          <details id="builder-decor" className="pt-4 border-t border-white/10 scroll-mt-24 group" open>
            <summary className="flex items-center justify-between gap-2 text-xs font-bold text-white cursor-pointer list-none">
              <span className="inline-flex items-center gap-1.5">
                <Palette className="w-4 h-4 text-pink-300" />
                <span>กรอบชื่อห้องและโทนสียศ</span>
              </span>
              <span className="text-xs font-medium text-zinc-400">แตะเพื่อย่อ/ขยาย</span>
            </summary>

            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {DECOR_STYLES.map(st => (
                  <button
                    key={st.id}
                    type="button"
                    aria-pressed={decorStyle === st.id}
                    onClick={() => handleApplyDecor(st.id, smallCapsEnabled)}
                    className={`text-left rounded-xl px-3 py-2 border transition-colors cursor-pointer space-y-0.5 ${
                      decorStyle === st.id
                        ? 'bg-white/12 border-white/35 text-white'
                        : 'bg-white/[0.02] hover:bg-white/[0.06] border-white/10 text-zinc-300'
                    }`}
                  >
                    <div className="text-xs font-semibold">{st.label}</div>
                    <div className="text-xs text-zinc-400 font-mono truncate">{st.sampleCh}</div>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-zinc-400 mr-1">โทนสียศ:</span>
                  {ROLE_PALETTES.map(pal => (
                    <button
                      key={pal.id}
                      type="button"
                      aria-pressed={paletteId === pal.id}
                      onClick={() => handleApplyColorPalette(pal.id)}
                      className={`min-h-[40px] px-3 py-1 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                        paletteId === pal.id
                          ? 'bg-white/14 border-white/35 text-white'
                          : 'hover:bg-white/[0.06] border-white/10 text-zinc-300'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: pal.themeColor }}
                        aria-hidden="true"
                      />
                      <span>{pal.label}</span>
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={smallCapsEnabled}
                      onChange={e => handleApplyDecor(decorStyle, e.target.checked)}
                    />
                    <span>แปลงเป็น ꜱᴍᴀʟʟ ᴄᴀᴘꜱ</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleApplyDecor(decorStyle, smallCapsEnabled)}
                    className="btn-glass px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                  >
                    ใช้กับทุกห้อง
                  </button>
                </div>
              </div>
            </div>
          </details>

          {/* บันทึกแบบที่แก้ไว้ + ลิงก์รองแบบเงียบ */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/10">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <input
                type="text"
                autoComplete="off"
                aria-label="ชื่อแบบโครงเซิร์ฟที่จะบันทึก"
                value={blueprintSaveName}
                onChange={e => setBlueprintSaveName(e.target.value)}
                placeholder="ตั้งชื่อแบบเพื่อบันทึก…"
                className="glass-input min-w-0 rounded-full px-3.5 py-1.5 text-xs w-full sm:w-52"
              />
              <button
                type="button"
                disabled={savingBlueprint}
                onClick={() => void handleSaveCustomBlueprint()}
                className="btn-glass px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>{savingBlueprint ? 'กำลังบันทึก…' : 'บันทึกแบบ'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <button
                type="button"
                disabled={cloudSyncing}
                onClick={() => void handleLoadCloudBlueprints()}
                className="inline-flex items-center gap-1 text-zinc-300 hover:text-white cursor-pointer disabled:opacity-50"
              >
                <Cloud className="w-3.5 h-3.5 text-sky-300" />
                <span>{cloudSyncing ? 'กำลังดึงจากคลาวด์…' : cloudUser ? 'ดึงจากคลาวด์' : 'เชื่อมคลาวด์'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCommunityModalOpen(true);
                  void loadCommunityTemplates();
                }}
                className="inline-flex items-center gap-1 text-zinc-300 hover:text-white cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-emerald-300" />
                <span>เทมเพลตชุมชน</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActivePreset(CURATED_SERVER_BLUEPRINTS[0].id);
                  setBlueprint(CURATED_SERVER_BLUEPRINTS[0].blueprint);
                  showToast('รีเซ็ตโครงสร้างกลับเป็นค่าตั้งต้นแล้ว', 'info');
                }}
                className="inline-flex items-center gap-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>รีเซ็ต</span>
              </button>
            </div>
          </div>

          {cloudStatus && (
            <div
              role="status"
              className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                cloudStatus.tone === 'error'
                  ? 'border-rose-400/30 bg-rose-500/10 text-rose-100'
                  : cloudStatus.tone === 'success'
                    ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100'
                    : 'border-sky-400/30 bg-sky-500/10 text-sky-100'
              }`}
            >
              <Cloud className="w-3.5 h-3.5 shrink-0" />
              <span className="min-w-0 flex-1">{cloudStatus.text}</span>
              {cloudStatus.retry && (
                <button
                  type="button"
                  disabled={cloudSyncing || savingBlueprint}
                  onClick={() => void (cloudStatus.retry === 'load' ? handleLoadCloudBlueprints() : handleSaveCustomBlueprint(cloudRetrySaveRef.current || undefined))}
                  className="rounded-full border border-current px-3 py-1 font-bold cursor-pointer disabled:opacity-50"
                >
                  ลองใหม่
                </button>
              )}
            </div>
          )}

          {savedBlueprints.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {savedBlueprints.map(bp => (
                <div
                  key={bp.id}
                  className="inline-flex items-center rounded-full bg-white/[0.06] border border-white/12 pl-3 pr-1.5 py-1 text-xs gap-1.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      rememberDraftBeforeTemplate(bp.name);
                      setActivePreset('');
                      setBlueprint(bp.blueprint);
                      showToast(`โหลดแบบ "${bp.name}" แล้ว`, 'info');
                    }}
                    className="text-white font-semibold hover:underline cursor-pointer"
                  >
                    {bp.name}
                  </button>
                  <button
                    type="button"
                    aria-label={`ลบแบบ ${bp.name}`}
                    onClick={() => setSavedBlueprints(prev => prev.filter(x => x.id !== bp.id))}
                    className="w-4 h-4 rounded-full text-zinc-400 hover:text-rose-300 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Cleanly Aligned แบบร่าง Tree + Roles Editor */}
        <div className="lg:col-span-7 glass-panel rounded-[26px] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0">
              <h2 className="text-white text-sm sm:text-base font-extrabold">โครงสร้างแบบร่าง</h2>
              <p className="text-xs text-zinc-400 tabular-nums mt-0.5">
                {blueprint.cats.length} หมวด · {totalChannels} ห้อง · {blueprint.roles.length} ยศ
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportBlueprintJson}
                className="btn-glass px-3 py-2 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <FileJson className="w-3.5 h-3.5" />
                <span>ส่งออก .json</span>
              </button>
              <label className="btn-glass px-3 py-2 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                <span>นำเข้า .json</span>
                <input
                  type="file"
                  accept="application/json,.json"
                  aria-label="นำเข้าแบบโครงเซิร์ฟจากไฟล์ JSON"
                  className="sr-only"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    handleImportBlueprintJson(file);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={addCategory}
                className="btn-glow-white px-4 py-2 rounded-full text-xs font-extrabold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>เพิ่มหมวดหมู่</span>
              </button>
            </div>
          </div>

          <div className="space-y-3.5">
            {blueprint.cats.map((cat, cIdx) => (
              <div key={cIdx} className="rounded-2xl bg-white/[0.03] border border-white/[0.09] p-3.5 sm:p-4 space-y-3">
                {/* Category Header Row */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={cat.name}
                    onChange={e =>
                      setBlueprint(prev => ({
                        ...prev,
                        cats: prev.cats.map((c, idx) => (idx === cIdx ? { ...c, name: e.target.value } : c))
                      }))
                    }
                    className="glass-input flex-1 min-w-0 rounded-full px-3.5 py-2 text-xs font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => addDividerChannel(cIdx)}
                    title="แทรกเส้นคั่นตกแต่ง"
                    className="btn-glass px-2.5 py-2 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <SeparatorHorizontal className="w-3 h-3" />
                    <span className="hidden sm:inline">เส้นคั่น</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => addChannel(cIdx)}
                    className="btn-glass px-3 py-2 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    + ห้อง
                  </button>
                  <button
                    type="button"
                    onClick={() => removeCategory(cIdx)}
                    aria-label="ลบหมวดหมู่"
                    className="w-8 h-8 rounded-full text-rose-400 hover:bg-rose-500/15 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Channel Rows — aligned cleanly across mobile and desktop */}
                <div className="space-y-2">
                  {cat.chs.map((ch, hIdx) => (
                    <div
                      key={hIdx}
                      className="rounded-xl bg-black/25 border border-white/[0.06] p-2.5 space-y-2"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <input
                            type="text"
                            value={ch.name}
                            onChange={e =>
                              setBlueprint(prev => ({
                                ...prev,
                                cats: prev.cats.map((c, ci) =>
                                  ci === cIdx
                                    ? {
                                        ...c,
                                        chs: c.chs.map((x, hi) => (hi === hIdx ? { ...x, name: e.target.value } : x))
                                      }
                                    : c
                                )
                              }))
                            }
                            className="glass-input flex-1 min-w-0 rounded-full px-3 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setBlueprint(prev => ({
                                ...prev,
                                cats: prev.cats.map((c, ci) =>
                                  ci === cIdx ? { ...c, chs: c.chs.filter((_, hi) => hi !== hIdx) } : c
                                )
                              }))
                            }
                            aria-label="ลบห้อง"
                            className="sm:hidden w-8 h-8 rounded-full text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
                          <select
                            value={ch.type}
                            onChange={e =>
                              setBlueprint(prev => ({
                                ...prev,
                                cats: prev.cats.map((c, ci) =>
                                  ci === cIdx
                                    ? {
                                        ...c,
                                        chs: c.chs.map((x, hi) =>
                                          hi === hIdx ? { ...x, type: e.target.value as 'text' | 'voice' } : x
                                        )
                                      }
                                    : c
                                )
                              }))
                            }
                            className="glass-input rounded-full px-3 py-1.5 text-[11px]"
                          >
                            <option value="text"># แชท</option>
                            <option value="voice">🔊 เสียง</option>
                          </select>
                          <select
                            value={ch.access}
                            onChange={e =>
                              setBlueprint(prev => ({
                                ...prev,
                                cats: prev.cats.map((c, ci) =>
                                  ci === cIdx
                                    ? {
                                        ...c,
                                        chs: c.chs.map((x, hi) =>
                                          hi === hIdx
                                            ? { ...x, access: e.target.value as 'public' | 'member' | 'staff' }
                                            : x
                                        )
                                      }
                                    : c
                                )
                              }))
                            }
                            className="glass-input rounded-full px-3 py-1.5 text-[11px]"
                          >
                            <option value="public">สาธารณะ</option>
                            <option value="member">สมาชิก</option>
                            <option value="staff">เฉพาะทีมงาน</option>
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              setBlueprint(prev => ({
                                ...prev,
                                cats: prev.cats.map((c, ci) =>
                                  ci === cIdx ? { ...c, chs: c.chs.filter((_, hi) => hi !== hIdx) } : c
                                )
                              }))
                            }
                            aria-label="ลบห้อง"
                            className="hidden sm:flex w-7 h-7 rounded-full text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {ch.type === 'text' && !isDividerChannelName(ch.name) && (
                        <input
                          type="text"
                          value={ch.topic || ''}
                          onChange={e =>
                            setBlueprint(prev => ({
                              ...prev,
                              cats: prev.cats.map((c, ci) =>
                                ci === cIdx
                                  ? {
                                      ...c,
                                      chs: c.chs.map((x, hi) => (hi === hIdx ? { ...x, topic: e.target.value } : x))
                                    }
                                  : c
                              )
                            }))
                          }
                          placeholder="คำอธิบายหัวข้อห้อง (Channel Topic — แสดงบน Discord ด้านบนห้อง)"
                          className="w-full bg-white/[0.03] border border-white/[0.06] rounded-full px-3 py-1 text-[11px] text-zinc-300 placeholder:text-zinc-600 outline-none focus:border-white/20"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Roles Editor */}
          <div className="pt-4 border-t border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs sm:text-sm font-bold text-white">
                ยศในเซิร์ฟเวอร์ ({blueprint.roles.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setBlueprint(prev => ({
                    ...prev,
                    roles: [...prev.roles, { name: 'ยศใหม่', color: '#a855f7', perm: 'member' }]
                  }))
                }
                className="btn-glass px-3.5 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>เพิ่มยศ</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {blueprint.roles.map((role, rIdx) => (
                <div
                  key={rIdx}
                  className="flex items-center gap-2 p-2.5 rounded-2xl bg-white/[0.03] border border-white/[0.09]"
                >
                  <input
                    type="color"
                    value={role.color || '#94a3b8'}
                    onChange={e =>
                      setBlueprint(prev => ({
                        ...prev,
                        roles: prev.roles.map((r, i) => (i === rIdx ? { ...r, color: e.target.value } : r))
                      }))
                    }
                    aria-label={`สียศ ${role.name}`}
                    className="w-7 h-7 rounded-full bg-transparent border border-white/15 cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    value={role.name}
                    onChange={e =>
                      setBlueprint(prev => ({
                        ...prev,
                        roles: prev.roles.map((r, i) => (i === rIdx ? { ...r, name: e.target.value } : r))
                      }))
                    }
                    className="glass-input flex-1 min-w-0 rounded-full px-3 py-1 text-xs font-semibold"
                  />
                  <select
                    value={role.perm}
                    onChange={e =>
                      setBlueprint(prev => ({
                        ...prev,
                        roles: prev.roles.map((r, i) =>
                          i === rIdx ? { ...r, perm: e.target.value as 'admin' | 'staff' | 'vip' | 'member' } : r
                        )
                      }))
                    }
                    className="glass-input rounded-full px-2.5 py-1 text-[10px]"
                  >
                    <option value="admin">Admin</option>
                    <option value="staff">Staff</option>
                    <option value="vip">VIP</option>
                    <option value="member">Member</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setBlueprint(prev => ({
                        ...prev,
                        roles: prev.roles.filter((_, i) => i !== rIdx)
                      }))
                    }
                    aria-label={`ลบยศ ${role.name}`}
                    className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-rose-400 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Live Discord Sidebar Preview + Connect/สร้างจริง + Health */}
        <div className="lg:col-span-5 space-y-5">
          {/* Live Discord Sidebar Mockup */}
          <div className="glass-panel rounded-[26px] overflow-hidden">
            <div
              className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between"
              style={{
                background: `linear-gradient(120deg, ${blueprint.themeColor || '#e12d84'}22, transparent 70%)`
              }}
            >
              <div>
                <div className="text-xs font-extrabold text-white">ภาพจำลองแถบซ้าย Discord</div>
                <div className="text-[11px] text-zinc-400">อัปเดตสดตามโครงสร้างด้านซ้าย</div>
              </div>
              <span
                className="w-3 h-3 rounded-full border border-white/30"
                style={{ backgroundColor: blueprint.themeColor || '#e12d84' }}
              />
            </div>

            <div className="p-4 bg-[#1e1f22]/90 space-y-3 text-xs">
              {blueprint.cats.map((cat, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="text-[11px] font-bold tracking-wide text-zinc-300 px-1.5 truncate">
                    ▾ {cat.name || 'หมวดหมู่'}
                  </div>
                  <div className="space-y-0.5">
                    {cat.chs.map((ch, hi) => {
                      const isDivider = isDividerChannelName(ch.name);
                      if (isDivider) {
                        return (
                          <div
                            key={hi}
                            className="px-2 py-1 text-center text-[10px] font-mono text-zinc-500 tracking-wider truncate"
                          >
                            {ch.name}
                          </div>
                        );
                      }
                      return (
                        <div
                          key={hi}
                          className="px-2.5 py-1.5 rounded-lg text-zinc-200 bg-white/[0.025] space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              {ch.type === 'voice' ? (
                                <Volume2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                              ) : (
                                <Hash className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                              )}
                              <span className="truncate">{ch.name || 'channel'}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {ch.tag === 'verify' && (
                                <span className="text-[9px] text-emerald-300 font-semibold">VERIFY</span>
                              )}
                              {ch.tag === 'ticket' && (
                                <span className="text-[9px] text-sky-300 font-semibold">TICKET</span>
                              )}
                              {ch.access === 'staff' && (
                                <Lock className="w-3 h-3 text-amber-300/80 shrink-0" aria-label="เฉพาะทีมงาน" />
                              )}
                            </div>
                          </div>
                          {ch.topic && (
                            <div className="text-[10px] text-zinc-500 truncate pl-5">{ch.topic}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

              {(() => {
                const hasMember = blueprint.roles.some(
                  r => r.perm === 'member' || /member/i.test(r.name)
                );
                const previewRoles = hasMember
                  ? blueprint.roles
                  : [...blueprint.roles, { name: 'Member', color: '#94a3b8', perm: 'member' as const }];
                return (
                <div className="pt-2.5 border-t border-white/[0.08] space-y-1.5">
                  <div className="text-[11px] font-bold tracking-wide text-zinc-300 px-1.5">
                    ▾ ยศทั้งหมด ({previewRoles.length}){hasMember ? '' : ' · รวมยศพื้นฐาน Member'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                  {previewRoles.map((r, ri) => (
                    <span
                      key={ri}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-white/[0.05] text-[11px] font-semibold text-zinc-200"
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: r.color || '#94a3b8' }}
                      />
                      <span>{r.name}</span>
                    </span>
                  ))}
                  </div>
                </div>
                );
              })()}
            </div>
          </div>

          {/* Guild Connect & สร้างจริง */}
          <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-bold text-white">เชื่อมต่อเซิร์ฟเวอร์จริง</h2>

            {!auth?.authenticated ? (
              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                <p className="text-xs text-zinc-300 leading-relaxed">
                  เข้าสู่ระบบ Discord เพื่อเลือกเซิร์ฟเวอร์ ตรวจสุขภาพ และส่งโครงสร้างเข้าเซิร์ฟจริง
                </p>
                <button
                  type="button"
                  onClick={() => openAuthModal()}
                  className="w-full py-2.5 px-4 rounded-full bg-[#5865F2] hover:bg-[#4752c4] text-white text-xs font-bold cursor-pointer shadow-[0_0_24px_rgba(88,101,242,0.3)]"
                >
                  เข้าสู่ระบบด้วย Discord
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <select
                  aria-label="เลือกเซิร์ฟเวอร์ที่จะสร้างโครงสร้าง"
                  value={selectedGuildId}
                  onChange={e => setSelectedGuildId(e.target.value)}
                  disabled={!authChecked}
                  className="glass-input w-full rounded-full px-4 py-2.5 text-xs font-semibold disabled:opacity-60"
                >
                  {!authChecked ? (
                    <option value="">กำลังโหลดเซิร์ฟเวอร์ของคุณ…</option>
                  ) : managedGuilds.length === 0 ? (
                    <option value="">ไม่พบเซิร์ฟเวอร์ที่คุณมีสิทธิ์จัดการ</option>
                  ) : (
                    managedGuilds.map(g => (
                      <option key={g.id} value={g.id}>
                        {g.name} {g.botPresent ? '· บอทอยู่ในเซิร์ฟแล้ว' : '· ยังไม่มีบอท'}
                      </option>
                    ))
                  )}
                </select>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={auditing}
                    aria-busy={auditing}
                    onClick={handleAuditGuild}
                    className="btn-glass py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{auditing ? 'กำลังตรวจ…' : 'ตรวจสุขภาพเซิร์ฟ'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleBackupGuild}
                    className="btn-glass py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ดูดโครงเซิร์ฟมาแก้</span>
                  </button>
                </div>

                {blueprintDiff && (
                  <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-1.5 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-white">
                      <GitCompare className="w-3.5 h-3.5 text-sky-300" />
                      <span>เทียบกับเซิร์ฟจริงก่อนสร้าง</span>
                    </div>
                    <div className="text-emerald-300 font-mono tabular-nums">
                      จะสร้างเพิ่ม: {blueprintDiff.newCategories.length} หมวด · {blueprintDiff.newChannels.length} ห้อง · {blueprintDiff.newRoles.length} ยศ
                    </div>
                    <div className="text-[11px] text-zinc-400 font-mono tabular-nums">
                      พบซ้ำในเซิร์ฟแล้ว: {blueprintDiff.existingCategories.length} หมวด · {blueprintDiff.existingChannels.length} ห้อง · {blueprintDiff.existingRoles.length} ยศ
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={deploying}
                  aria-busy={deploying}
                  onClick={() => {
                    if (!selectedGuildId) {
                      openAuthModal('เข้าสู่ระบบและเลือกเซิร์ฟเวอร์ก่อนส่งโครงสร้างเข้า Discord');
                      return;
                    }
                    rememberDraftBeforeTemplate('');
                    setDeployConfirmed(false);
                    setDeployConfirmOpen(true);
                  }}
                  className="btn-glow-white w-full py-2.5 px-4 rounded-full text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {deploying ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />}
                  <span>{deploying ? 'กำลังสร้างใน Discord…' : 'สร้างโครงสร้างนี้เข้า Discord'}</span>
                </button>

                {(deployJob || deployStatus) && (
                  <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 text-xs space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-200 font-semibold truncate">{deployStatus}</span>
                      {deployJob && (
                        <span className="font-mono tabular-nums text-emerald-300 font-bold shrink-0">
                          {deployPercent}%
                        </span>
                      )}
                    </div>
                    {deployJob && (
                      <>
                        <div className="h-1.5 rounded-full bg-white/10 overflow-hidden" role="progressbar" aria-label="ความคืบหน้าการสร้างโครงสร้าง" aria-valuemin={0} aria-valuemax={100} aria-valuenow={deployPercent}>
                          <div
                            className="h-full w-full origin-left rounded-full bg-gradient-to-r from-emerald-400 to-sky-300 transition-transform"
                            style={{ transform: `scaleX(${deployPercent / 100})` }}
                          />
                        </div>
                        {deployJob.logs.length > 0 && (
                          <div className="max-h-28 overflow-y-auto space-y-1 text-[11px] text-zinc-300 font-mono bg-black/40 rounded-xl p-2.5">
                            {deployJob.logs.map((line, i) => (
                              <div key={i} className="truncate">
                                {line}
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <BuilderUndoCleanupPanel
            guildId={selectedGuildId}
            botPresent={Boolean(selectedGuild?.botPresent)}
            blueprint={blueprint}
            refreshSignal={historyRefreshSignal}
            onNotify={(msg, tone) =>
              showToast(msg, tone === 'err' ? 'error' : tone === 'info' ? 'info' : 'success')
            }
          />

          {guildSnapshots.length > 0 && (
            <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold text-white">ประวัติสำรองโครงสร้างเซิร์ฟเวอร์ ({guildSnapshots.length})</h2>
                <span className="text-[11px] text-zinc-400">กู้คืนกลับมาแก้ได้ทันที</span>
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {guildSnapshots.map(snap => (
                  <div
                    key={snap.id}
                    className="p-3 rounded-2xl bg-white/[0.035] border border-white/[0.09] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">{snap.guildName}</div>
                      <div className="text-[10px] text-zinc-400 font-mono tabular-nums">
                        {new Date(snap.createdAt).toLocaleString('th-TH')} · {snap.blueprint.cats.length} หมวด
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setActivePreset('');
                          setBlueprint(snap.blueprint);
                          showToast(`โหลดแบบสำรอง "${snap.guildName}" ลงตัวแก้ไขแล้ว`, 'success');
                        }}
                        className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                      >
                        กู้คืน
                      </button>
                      <button
                        type="button"
                        aria-label={`ดาวน์โหลด ${snap.guildName}`}
                        onClick={() => {
                          const blob = new Blob([JSON.stringify(snap.blueprint, null, 2)], { type: 'application/json' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `snapshot-${snap.guildId}.json`;
                          document.body.appendChild(a);
                          a.click();
                          document.body.removeChild(a);
                          URL.revokeObjectURL(url);
                        }}
                        className="btn-glass w-7 h-7 rounded-full flex items-center justify-center cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`ลบแบบสำรอง ${snap.guildName}`}
                        onClick={() => setGuildSnapshots(prev => prev.filter(x => x.id !== snap.id))}
                        className="text-zinc-500 hover:text-rose-300 p-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* แบบร่าง & Server Health Summary */}
          <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-300">คะแนนโครงสร้างแบบร่าง</span>
              <span className="font-mono tabular-nums text-base font-extrabold text-emerald-300">
                {bpHealth ? `${bpHealth.score}/100 (${bpHealth.grade})` : 'กำลังคำนวณ…'}
              </span>
            </div>
            {!bpHealth && (
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                เกณฑ์คะแนน: มีหมวดหมู่และห้องครบ ห้องจำเป็น (ต้อนรับ/กฎ/ประกาศ) ยศพื้นฐานรวม Member
                และห้องเฉพาะทีมงานตั้งสิทธิ์ถูกต้อง — คะแนนจะแสดงเมื่อวิเคราะห์แบบร่างเสร็จ
              </p>
            )}
            {bpHealth && bpHealth.issues.length === 0 && (
              <div className="flex items-center gap-1.5 text-xs text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>โครงสร้างครบตามเกณฑ์ ไม่พบจุดต้องแก้</span>
              </div>
            )}
            {bpHealth && bpHealth.issues.length > 0 && (
              <HealthIssueCards issues={bpHealth.issues} onAction={handleHealthAction} />
            )}

            {guildAudit && (
              <div className="pt-3 border-t border-white/[0.08] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-white font-semibold">
                    ผลตรวจ {guildAudit.guildName}
                    {guildAudit.issues.length > 0 && (
                      <span className="text-zinc-400 font-normal"> · เจอ {guildAudit.issues.length} จุด</span>
                    )}
                  </span>
                  <span className="font-mono tabular-nums text-emerald-300 font-bold">
                    {guildAudit.healthScore}/100{guildAudit.grade ? ` · เกรด ${guildAudit.grade}` : ''}
                  </span>
                </div>
                {guildAudit.issues.length === 0 ? (
                  <div className="flex items-center gap-1.5 text-xs text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>ตั้งค่าความปลอดภัยและโครงสร้างเรียบร้อย</span>
                  </div>
                ) : (
                  <HealthIssueCards issues={guildAudit.issues} onAction={handleHealthAction} />
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2-Step Non-Destructive สร้างจริง Confirmation Modal */}
      {deployConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setDeployConfirmOpen(false);
          }}
        >
          <div className="glass-panel-elevated w-full max-w-md rounded-3xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-white">ยืนยันก่อนสร้างโครงสร้างเข้า Discord</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  ตรวจสอบปลายทางและสรุปหมวดหมู่ก่อนส่งคำสั่งจริง
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeployConfirmOpen(false)}
                aria-label="ปิดหน้าต่างยืนยัน"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">เซิร์ฟเวอร์ปลายทาง</span>
                <strong className="text-white truncate">{selectedGuild?.name || selectedGuildId}</strong>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">จำนวนที่จะสร้างทั้งหมด</span>
                <span className="font-mono text-white font-semibold">
                  {blueprint.cats.length} หมวด · {totalChannels} ห้อง · {blueprint.roles.length} ยศ
                </span>
              </div>
              {blueprintDiff && (
                <div className="pt-2 border-t border-white/[0.08] space-y-1 font-mono text-[11px]">
                  <div className="text-emerald-300">
                    จะสร้างใหม่: {blueprintDiff.newCategories.length} หมวด · {blueprintDiff.newChannels.length} ห้อง · {blueprintDiff.newRoles.length} ยศ
                  </div>
                  <div className="text-zinc-400">
                    ข้ามชื่อซ้ำ: {blueprintDiff.existingCategories.length} หมวด · {blueprintDiff.existingChannels.length} ห้อง · {blueprintDiff.existingRoles.length} ยศ
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/25 p-3.5 text-[11px] text-emerald-100/90 leading-relaxed">
              ปลอดภัย: ระบบจะสร้างเฉพาะหมวดหมู่ ห้อง และยศที่ยังไม่มีในเซิร์ฟเวอร์ โดยไม่ลบห้องหรือข้อความเดิมของคุณ
            </div>

            {selectedGuild?.botPresent && (
              <label className="flex items-start gap-2.5 text-xs text-zinc-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoSnapshotOnDeploy}
                  onChange={e => setAutoSnapshotOnDeploy(e.target.checked)}
                  className="mt-0.5 rounded accent-emerald-400 cursor-pointer"
                />
                <span>สำรองโครงเดิมเก็บไว้ก่อนสร้างใหม่ กู้คืนทีหลังได้</span>
              </label>
            )}

            <label className="flex items-start gap-2.5 text-xs text-zinc-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={deployConfirmed}
                onChange={e => setDeployConfirmed(e.target.checked)}
                className="mt-0.5 rounded accent-white cursor-pointer"
              />
              <span>ฉันตรวจสอบชื่อเซิร์ฟเวอร์และโครงสร้างหมวดหมู่ถูกต้องแล้ว</span>
            </label>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={cancelTemplateSelection}
                className="btn-glass min-h-[44px] px-4 py-2.5 rounded-full text-xs font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-300"
              >
                ยกเลิก กลับแบบร่างเดิม
              </button>
              <button
                type="button"
                disabled={!deployConfirmed}
                onClick={() => {
                  setDeployConfirmOpen(false);
                  void handleDeployBlueprint();
                }}
                className="btn-glow-white flex-1 py-2.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-40"
              >
                ยืนยันสร้างเข้า Discord
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Community Blueprints Marketplace Modal */}
      {communityModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setCommunityModalOpen(false);
          }}
        >
          <div className="glass-panel-elevated w-full max-w-2xl rounded-3xl p-5 sm:p-6 space-y-5 max-h-[88vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                  <Globe className="w-4 h-4 text-emerald-300" />
                  <span>คลังเทมเพลตโครงสร้างเซิร์ฟจากชุมชน</span>
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  เลือกโหลดแบบเซิร์ฟยอดนิยมมาปรับแต่งต่อ หรือแชร์โครงสร้างของคุณให้เพื่อนๆ ใช้งาน
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCommunityModalOpen(false)}
                aria-label="ปิดคลังเทมเพลตชุมชน"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Publish Current แบบร่าง */}
            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2.5">
              <div className="text-xs font-bold text-white flex items-center gap-1.5">
                <Share2 className="w-3.5 h-3.5 text-rose-300" />
                <span>แชร์โครงสร้างปัจจุบันให้ชุมชน ({blueprint.cats.length} หมวด · {totalChannels} ห้อง)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={publishTitle}
                  onChange={e => setPublishTitle(e.target.value)}
                  placeholder="ชื่อเทมเพลต เช่น ร้านขายไอดีเกม Minimal"
                  className="glass-input rounded-full px-3.5 py-2 text-xs"
                />
                <input
                  type="text"
                  value={publishDesc}
                  onChange={e => setPublishDesc(e.target.value)}
                  placeholder="คำอธิบายสั้นๆ (ไม่บังคับ)"
                  className="glass-input rounded-full px-3.5 py-2 text-xs"
                />
              </div>
              <button
                type="button"
                disabled={publishingTemplate}
                onClick={handlePublishBlueprintTemplate}
                className="btn-glow-white px-5 py-2 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {publishingTemplate ? 'กำลังแชร์...' : 'แชร์แบบร่างนี้ลงคลังชุมชน'}
              </button>
            </div>

            {/* Templates List */}
            {loadingCommunity ? (
              <div className="py-10 text-center text-xs text-zinc-400">กำลังโหลดเทมเพลตชุมชน...</div>
            ) : communityError ? (
              <div className="py-10 text-center text-xs text-rose-200 space-y-3" role="alert">
                <p>{communityError}</p>
                <button
                  type="button"
                  onClick={() => void loadCommunityTemplates()}
                  className="btn-glass px-4 py-2 rounded-full text-xs font-bold cursor-pointer"
                >
                  โหลดเทมเพลตใหม่
                </button>
              </div>
            ) : communityTemplates.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-400">
                ยังไม่มีเทมเพลตในคลังชุมชน ลองแชร์แบบร่างแรกด้านบนได้เลย!
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {communityTemplates.map(tpl => {
                  const p = (tpl.payload || {}) as Partial<Blueprint>;
                  const catsLen = Array.isArray(p.cats) ? p.cats.length : 0;
                  const rolesLen = Array.isArray(p.roles) ? p.roles.length : 0;
                  return (
                    <div
                      key={tpl.id}
                      className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white truncate">{displayLegacyTestName(tpl.title)}</span>
                          <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                            ใช้แล้ว {tpl.usesCount}
                          </span>
                        </div>
                        {tpl.description && (
                          <p className="text-[11px] text-zinc-300 line-clamp-2">{displayLegacyTestName(tpl.description)}</p>
                        )}
                        <div className="text-[10px] text-zinc-400 flex items-center gap-2">
                          <span>โดย {tpl.authorTag}</span>
                          <span>·</span>
                          <span className="font-mono">{catsLen} หมวด · {rolesLen} ยศ</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleUseCommunityTemplate(tpl)}
                          className="btn-glass flex-1 py-2 rounded-full text-xs font-semibold cursor-pointer"
                        >
                          โหลดเทมเพลตนี้มาแก้
                        </button>
                        {tpl.canDelete && (
                          <button
                            type="button"
                            onClick={() => setConfirmRequest({ title: `ลบเทมเพลต "${displayLegacyTestName(tpl.title)}"?`, description: 'เทมเพลตนี้จะหายจากคลังชุมชน คนอื่นโหลดไปใช้ต่อไม่ได้', confirmLabel: 'ยืนยันลบเทมเพลต', tone: 'danger', onConfirm: () => handleDeleteBlueprintTemplate(tpl) })}
                            aria-label={`ลบเทมเพลต ${displayLegacyTestName(tpl.title)}`}
                            title="ลบเทมเพลตนี้"
                            className="w-8 h-8 rounded-full border border-rose-400/30 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              onClick={() => setCommunityModalOpen(false)}
              className="btn-glass inline-flex min-h-[44px] items-center rounded-full px-4 py-2 text-xs font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-300"
            >
              ยกเลิก ไม่ใช้เทมเพลตชุมชน
            </button>
          </div>
        </div>
      )}
      <AdminConfirmModal request={confirmRequest} onClose={() => setConfirmRequest(null)} />
    </div>
  );
}
