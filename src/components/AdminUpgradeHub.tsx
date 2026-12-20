import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  AlertTriangle,
  RefreshCw,
  Download,
  Ban,
  ShieldCheck,
  UserCheck,
  ShoppingBag,
  Wallet,
  Ticket,
  RotateCcw,
  Trash2,
  Loader2,
  CheckCircle2,
  User,
  Sparkles
} from 'lucide-react';
import { DiscordUserPicker } from './DiscordUserPicker';
import { AdminConfirmModal, type AdminConfirmRequest } from './AdminConfirm';

interface ActionQueue {
  pendingSlips: number;
  failedAutoDeliver: number;
  openClaims: number;
  openTickets: number;
  outOfStock: number;
  lowStock: number;
  outOfStockItems: { id: string; title: string; qty: number }[];
  lowStockItems: { id: string; title: string; qty: number }[];
  activeStoreBans: number;
  lastBackupAt: string;
  backupOverdue: boolean;
  totalUrgent: number;
}

interface CustomerProfile {
  user: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    contact: string;
  };
  balance: number;
  totalSpent: number;
  loyalty?: { points?: number; tier?: string } | null;
  ban?: { discordUserId: string; reason: string; bannedBy: string; createdAt: string } | null;
  staff?: { role?: string; displayName?: string } | null;
  orders: any[];
  transactions: any[];
  savedCoupons: any[];
  roleGrants: any[];
  claims: any[];
  tickets: any[];
}

interface AdminUpgradeHubProps {
  isOwner: boolean;
  canOrders: boolean;
  canStock: boolean;
  adminHeaders: () => Record<string, string>;
  refreshTrigger?: number;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'warn' | 'info') => void;
}

export const AdminUpgradeHub: React.FC<AdminUpgradeHubProps> = ({
  isOwner,
  canOrders,
  canStock,
  adminHeaders,
  refreshTrigger = 0,
  onNotify
}) => {
  const [queue, setQueue] = useState<ActionQueue | null>(null);
  const [queueLoading, setQueueLoading] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [confirmReq, setConfirmReq] = useState<AdminConfirmRequest | null>(null);

  const [lookupId, setLookupId] = useState('');
  const [profileLoading, setProfileLoading] = useState(false);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [banReason, setBanReason] = useState('');
  const [confirmBan, setConfirmBan] = useState(false);
  const [storeBans, setStoreBans] = useState<{ discordUserId: string; reason: string; bannedBy: string; createdAt: string }[]>([]);
  const [aiQuotas, setAiQuotas] = useState<{ guildId: string; guildName?: string; planCode: string; planName: string; monthlyTokenLimit: number; usedTokens: number; remainingTokens: number; resetAt: string }[]>([]);
  const [connectedGuilds, setConnectedGuilds] = useState<{ id: string; name: string; iconUrl?: string; memberCount?: number }[]>([]);
  const [quotaGuildId, setQuotaGuildId] = useState('');
  const [quotaCustomMode, setQuotaCustomMode] = useState(false);
  const [quotaPlanCode, setQuotaPlanCode] = useState('ai_starter_50k');

  const loadQueue = useCallback(async () => {
    if (!canOrders && !isOwner) return;
    setQueueLoading(true);
    try {
      const res = await fetch('/api/admin/action-queue', {
        credentials: 'include',
        headers: adminHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) setQueue(data.queue);
    } catch {
      // ignore
    } finally {
      setQueueLoading(false);
    }
  }, [adminHeaders, canOrders, isOwner]);

  const loadStoreBans = useCallback(async () => {
    if (!isOwner) return;
    try {
      const res = await fetch('/api/admin/store-bans', {
        credentials: 'include',
        headers: adminHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok && Array.isArray(data.bans)) {
        setStoreBans(data.bans);
      }
    } catch {
      // ignore
    }
  }, [adminHeaders, isOwner]);

  const loadAiQuotas = useCallback(async () => {
    if (!isOwner) return;
    try {
      const res = await fetch('/api/admin/ai-quotas', {
        credentials: 'include',
        headers: adminHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        if (Array.isArray(data.quotas)) setAiQuotas(data.quotas);
        if (Array.isArray(data.guilds)) {
          setConnectedGuilds(data.guilds);
          if (!quotaGuildId && data.guilds.length > 0 && !quotaCustomMode) {
            setQuotaGuildId(data.guilds[0].id);
          }
        }
      }
    } catch {
      // ignore
    }
  }, [adminHeaders, isOwner]);

  const handleSetAiQuota = async () => {
    const clean = quotaGuildId.trim();
    if (!/^\d{15,22}$/.test(clean)) {
      onNotify('กรุณากรอก Guild ID ตัวเลข 15–22 หลัก', 'warn');
      return;
    }
    setBusyAction('ai_quota');
    try {
      const res = await fetch('/api/admin/ai-quota/upgrade', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...adminHeaders() },
        body: JSON.stringify({ guildId: clean, planCode: quotaPlanCode })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || 'ตั้งค่าแพ็ก AI ไม่สำเร็จ');
      onNotify(`ตั้งแพ็ก ${data.quota?.planName || quotaPlanCode} ให้เซิร์ฟ ${clean} แล้ว`, 'success');
      setQuotaGuildId('');
      await loadAiQuotas();
    } catch (err: any) {
      onNotify(err?.message || 'ตั้งค่าแพ็ก AI ไม่สำเร็จ', 'error');
    } finally {
      setBusyAction('');
    }
  };

  useEffect(() => {
    void loadQueue();
    void loadStoreBans();
    void loadAiQuotas();
  }, [loadQueue, loadStoreBans, loadAiQuotas]);

  const loadCustomer = useCallback(async (uid: string) => {
    const clean = uid.trim();
    if (!/^\d{15,22}$/.test(clean)) {
      setProfile(null);
      return;
    }
    setProfileLoading(true);
    setConfirmBan(false);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(clean)}`, {
        credentials: 'include',
        headers: adminHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setProfile(data.profile);
      } else {
        onNotify(data.error || 'โหลดข้อมูลลูกค้าไม่สำเร็จ', 'error');
      }
    } catch {
      onNotify('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'error');
    } finally {
      setProfileLoading(false);
    }
  }, [adminHeaders, onNotify]);

  useEffect(() => {
    if (!refreshTrigger) return;
    void loadQueue();
    if (/^\d{15,22}$/.test(lookupId.trim())) {
      void loadCustomer(lookupId);
    }
  }, [refreshTrigger, lookupId, loadCustomer, loadQueue]);

  const handleBulkRetryDecos = async () => {
    setBusyAction('retry');
    try {
      const res = await fetch('/api/admin/orders/bulk-retry-decos', {
        method: 'POST',
        credentials: 'include',
        headers: adminHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        onNotify(`Retry DeCoS ${data.total} รายการ: สำเร็จ ${data.succeeded?.length || 0}`, 'success');
        void loadQueue();
      } else {
        onNotify(data.error || 'Retry ไม่สำเร็จ', 'error');
      }
    } catch {
      onNotify('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleCheckLowStock = async () => {
    setBusyAction('lowstock');
    try {
      const res = await fetch('/api/admin/stock/check-low', {
        method: 'POST',
        credentials: 'include',
        headers: adminHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        if (data.sent) {
          onNotify('ส่งแจ้งเตือนสต็อกเข้าห้องแอดมิน Discord แล้ว', 'success');
        } else {
          onNotify('สต็อกทุกรายการอยู่ในเกณฑ์ปกติ', 'info');
        }
      } else {
        onNotify(data.error || 'ส่งแจ้งเตือนไม่สำเร็จ', 'warn');
      }
    } catch {
      onNotify('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleSendDailyReport = async () => {
    setBusyAction('dailyreport');
    try {
      const res = await fetch('/api/admin/reports/send-daily', {
        method: 'POST',
        credentials: 'include',
        headers: adminHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        onNotify('ส่งสรุปยอดขายประจำวันเข้า Discord แล้ว', 'success');
      } else {
        onNotify(data.error || 'ส่งรายงานยอดขายไม่สำเร็จ', 'warn');
      }
    } catch {
      onNotify('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleCleanupUploads = async () => {
    setBusyAction('uploads');
    try {
      const res = await fetch('/api/admin/uploads/cleanup', {
        method: 'POST',
        credentials: 'include',
        headers: adminHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        onNotify(`ลบไฟล์อัปโหลดเก่ากว่า 30 วันแล้ว ${data.removed || 0} ไฟล์`, 'success');
      } else {
        onNotify(data.error || 'เคลียร์ไฟล์ไม่สำเร็จ', 'error');
      }
    } catch {
      onNotify('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleExportCsv = async (type: 'orders' | 'wallet') => {
    setBusyAction(`csv-${type}`);
    try {
      const res = await fetch(`/api/admin/users/export-csv?type=${type}`, {
        credentials: 'include',
        headers: adminHeaders()
      });
      if (!res.ok) {
        onNotify('ส่งออก CSV ไม่สำเร็จ', 'error');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `meovv-${type}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(`ดาวน์โหลด CSV (${type === 'wallet' ? 'สมุดบัญชี Wallet' : 'ออเดอร์'}) แล้ว`, 'success');
    } catch {
      onNotify('ส่งออก CSV ไม่สำเร็จ', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleStoreBan = async () => {
    if (!profile) return;
    setBusyAction('ban');
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(profile.user.id)}/ban`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...adminHeaders() },
        body: JSON.stringify({ reason: banReason.trim() || 'ระงับการใช้งานร้านค้าชั่วคราว' })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        onNotify(`ระงับการใช้งานร้านค้า ${profile.user.displayName} แล้ว`, 'success');
        setConfirmBan(false);
        setBanReason('');
        await Promise.all([loadCustomer(profile.user.id), loadStoreBans(), loadQueue()]);
      } else {
        onNotify(data.error || 'ระงับบัญชีไม่สำเร็จ', 'error');
      }
    } catch {
      onNotify('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleStoreUnban = async (uid: string) => {
    setBusyAction(`unban-${uid}`);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(uid)}/ban`, {
        method: 'DELETE',
        credentials: 'include',
        headers: adminHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        onNotify('ปลดแบนร้านค้าเรียบร้อย', 'success');
        await Promise.all([
          profile?.user.id === uid ? loadCustomer(uid) : Promise.resolve(),
          loadStoreBans(),
          loadQueue()
        ]);
      } else {
        onNotify(data.error || 'ปลดแบนไม่สำเร็จ', 'error');
      }
    } catch {
      onNotify('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'error');
    } finally {
      setBusyAction('');
    }
  };

  return (
    <div className="space-y-5">
      {/* Action Queue Summary */}
      {(canOrders || isOwner) && (
        <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-pink-400" />
                <span>คิวงานเร่งด่วน (Action Queue)</span>
                {queue && queue.totalUrgent > 0 && (
                  <span className="rounded-full bg-rose-500/25 border border-rose-400/40 px-2 py-0.5 text-[11px] font-bold text-rose-200">
                    {queue.totalUrgent} รายการ
                  </span>
                )}
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                รวมงานที่ต้องจัดการ + เครื่องมือแอดมินด่วน (ส่งออก CSV, Retry DeCoS, เช็กสต็อกใกล้หมด)
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => void loadQueue()}
                className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${queueLoading ? 'animate-spin' : ''}`} />
                รีเฟรช
              </button>
              {canStock && (
                <button
                  type="button"
                  disabled={busyAction === 'lowstock'}
                  onClick={() => void handleCheckLowStock()}
                  className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
                  แจ้งสต็อกเข้า Discord
                </button>
              )}
              {isOwner && (
                <>
                  <button
                    type="button"
                    disabled={busyAction === 'retry'}
                    onClick={() => void handleBulkRetryDecos()}
                    className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-sky-300" />
                    Retry DeCoS ทั้งหมด
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === 'csv-orders'}
                    onClick={() => void handleExportCsv('orders')}
                    className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-300" />
                    CSV ออเดอร์
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === 'csv-wallet'}
                    onClick={() => void handleExportCsv('wallet')}
                    className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-300" />
                    CSV Wallet
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === 'dailyreport'}
                    onClick={() => void handleSendDailyReport()}
                    className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5 text-pink-300" />
                    ส่งยอดขายวันนี้เข้า Discord
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === 'uploads'}
                    onClick={() => setConfirmReq({ title: 'ล้างรูปเก่า 30 วัน?', description: 'ไฟล์อัปโหลดเก่ากว่า 30 วันจะถูกลบถาวร เลิกทำไม่ได้', confirmLabel: 'ล้างรูปเก่า', tone: 'danger', requireText: 'ล้างรูปเก่า', onConfirm: handleCleanupUploads })}
                    className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-zinc-300" />
                    ล้างรูปเก่า 30 วัน
                  </button>
                </>
              )}
            </div>
          </div>

          {queue && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                {[
                  { label: 'สลิปรอตรวจ', val: queue.pendingSlips, tone: queue.pendingSlips ? 'text-amber-300 border-amber-500/30 bg-amber-500/10' : 'text-zinc-300 border-white/10 bg-white/[0.03]' },
                  { label: 'ส่งออโต้พลาด', val: queue.failedAutoDeliver, tone: queue.failedAutoDeliver ? 'text-rose-300 border-rose-500/30 bg-rose-500/10' : 'text-zinc-300 border-white/10 bg-white/[0.03]' },
                  { label: 'เคลมรอตอบ', val: queue.openClaims, tone: queue.openClaims ? 'text-amber-300 border-amber-500/30 bg-amber-500/10' : 'text-zinc-300 border-white/10 bg-white/[0.03]' },
                  { label: 'Ticket เปิด', val: queue.openTickets, tone: queue.openTickets ? 'text-sky-300 border-sky-500/30 bg-sky-500/10' : 'text-zinc-300 border-white/10 bg-white/[0.03]' },
                  { label: 'หมดสต็อก', val: queue.outOfStock, tone: queue.outOfStock ? 'text-rose-300 border-rose-500/30 bg-rose-500/10' : 'text-zinc-300 border-white/10 bg-white/[0.03]' },
                  { label: 'ใกล้หมด (≤2)', val: queue.lowStock, tone: queue.lowStock ? 'text-amber-300 border-amber-500/30 bg-amber-500/10' : 'text-zinc-300 border-white/10 bg-white/[0.03]' }
                ].map((c) => (
                  <div key={c.label} className={`rounded-2xl border p-3 ${c.tone}`}>
                    <div className="text-[11px] opacity-80">{c.label}</div>
                    <div className="text-xl font-extrabold font-mono mt-0.5">{c.val}</div>
                  </div>
                ))}
              </div>
              {queue.backupOverdue && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {queue.lastBackupAt
                      ? `สำรองฐานข้อมูลล่าสุดเมื่อ ${new Date(queue.lastBackupAt).toLocaleDateString('th-TH')} (เกิน 7 วันแล้ว แนะนำดาวน์โหลด Backup เก็บไว้)`
                      : 'ยังไม่เคยดาวน์โหลด Backup ฐานข้อมูลผ่านระบบนี้ แนะนำกดสำรองข้อมูลเก็บไว้'}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Customer 360 & Store Ban (Owner only) */}
      {isOwner && (
        <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-sky-300" />
                <span>Customer 360 &amp; แบนร้านค้า (ค้นหาแทนการพิมพ์ Discord ID)</span>
              </h2>
              <p className="text-xs text-zinc-400">
                พิมพ์ชื่อ @username, ชื่อแสดง, เลขออเดอร์ MV-... หรือวาง Discord ID เพื่อดูประวัติทั้งหมดและจัดการแบนร้านค้า
              </p>
            </div>
            {storeBans.length > 0 && (
              <span className="rounded-full bg-rose-500/20 border border-rose-500/30 px-2.5 py-1 text-[11px] text-rose-200 font-semibold">
                แบนร้านค้าอยู่ {storeBans.length} บัญชี
              </span>
            )}
          </div>

          <DiscordUserPicker
            value={lookupId}
            authHeaders={adminHeaders}
            onChange={(uid) => {
              setLookupId(uid);
              if (/^\d{15,22}$/.test(uid)) {
                void loadCustomer(uid);
              } else {
                setProfile(null);
              }
            }}
          />

          {profileLoading && (
            <div className="flex items-center gap-2 text-xs text-zinc-400 py-2">
              <Loader2 className="w-4 h-4 animate-spin text-pink-400" />
              <span>กำลังดึงข้อมูลลูกค้า...</span>
            </div>
          )}

          {profile && !profileLoading && (
            <div className="rounded-2xl border border-white/10 bg-black/30 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {profile.user.avatarUrl ? (
                    <img src={profile.user.avatarUrl} alt="" className="h-11 w-11 rounded-full object-cover border border-white/15" />
                  ) : (
                    <div className="h-11 w-11 rounded-full bg-pink-500/15 text-pink-300 flex items-center justify-center">
                      <User className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-white">{profile.user.displayName}</span>
                      {profile.user.username && <span className="text-xs text-zinc-400">@{profile.user.username}</span>}
                      {profile.ban && (
                        <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                          <Ban className="w-3 h-3" /> แบนร้านค้าอยู่
                        </span>
                      )}
                      {profile.staff && (
                        <span className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                          <ShieldCheck className="w-3 h-3" /> Staff ({profile.staff.role})
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-zinc-500">{profile.user.id}</div>
                  </div>
                </div>
                <div className="flex items-center gap-4 text-xs">
                  <div>
                    <div className="text-zinc-400 text-[10px]">Wallet</div>
                    <div className="font-bold text-emerald-300 font-mono">฿{Number(profile.balance || 0).toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-zinc-400 text-[10px]">ยอดซื้อสะสม</div>
                    <div className="font-bold text-white font-mono">฿{Number(profile.totalSpent || 0).toFixed(2)}</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded-xl bg-white/[0.03] border border-white/5 p-2.5 flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-pink-300 shrink-0" />
                  <div>
                    <div className="text-[10px] text-zinc-400">ออเดอร์</div>
                    <div className="font-bold text-white">{profile.orders.length}</div>
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/5 p-2.5 flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-300 shrink-0" />
                  <div>
                    <div className="text-[10px] text-zinc-400">รายการเงิน</div>
                    <div className="font-bold text-white">{profile.transactions.length}</div>
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/5 p-2.5 flex items-center gap-2">
                  <Ticket className="w-4 h-4 text-sky-300 shrink-0" />
                  <div>
                    <div className="text-[10px] text-zinc-400">Ticket</div>
                    <div className="font-bold text-white">{profile.tickets.length}</div>
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/5 p-2.5 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-amber-300 shrink-0" />
                  <div>
                    <div className="text-[10px] text-zinc-400">เคลม / คูปอง</div>
                    <div className="font-bold text-white">{profile.claims.length} / {profile.savedCoupons.length}</div>
                  </div>
                </div>
              </div>

              {profile.orders.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-zinc-300">ออเดอร์ล่าสุด</div>
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {profile.orders.slice(0, 6).map((o: any) => (
                      <div key={o.ref} className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[11px]">
                        <span className="font-mono text-pink-300">{o.ref}</span>
                        <span className="truncate flex-1 text-zinc-200">{o.title}</span>
                        <span className="font-mono text-emerald-300">฿{o.paidAmount || o.price}</span>
                        <span className="text-zinc-400">{o.status}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-white/10">
                {profile.ban ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-rose-200">
                      เหตุผลที่แบน: {profile.ban.reason} ({profile.ban.bannedBy})
                    </span>
                    <button
                      type="button"
                      disabled={busyAction === `unban-${profile.user.id}`}
                      onClick={() => void handleStoreUnban(profile.user.id)}
                      className="rounded-full bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      ปลดแบนร้านค้า
                    </button>
                  </div>
                ) : confirmBan ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <input
                      type="text"
                      value={banReason}
                      onChange={(e) => setBanReason(e.target.value)}
                      placeholder="เหตุผลการแบน (เช่น สลิปปลอม / ป่วนระบบ)"
                      className="flex-1 min-w-[180px] rounded-full border border-rose-500/40 bg-black/40 px-3.5 py-1.5 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setConfirmBan(false)}
                      className="rounded-full border border-white/15 px-3 py-1.5 text-zinc-300 cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="button"
                      disabled={busyAction === 'ban'}
                      onClick={() => void handleStoreBan()}
                      className="rounded-full bg-rose-600 hover:bg-rose-500 px-3.5 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      ยืนยันแบนร้านค้า
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-400">บัญชีนี้ใช้งานร้านค้าได้ปกติ</span>
                    <button
                      type="button"
                      onClick={() => setConfirmBan(true)}
                      className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 px-3 py-1.5 text-rose-200 font-semibold cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      แบนจากร้านค้า
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {storeBans.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="text-[11px] font-semibold text-zinc-300">รายชื่อที่ถูกแบนจากร้านค้า</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {storeBans.map((b) => (
                  <div key={b.discordUserId} className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/20 bg-rose-500/5 px-3 py-1.5 text-[11px]">
                    <div className="min-w-0">
                      <div className="font-mono text-rose-200 truncate">{b.discordUserId}</div>
                      <div className="text-zinc-400 truncate">{b.reason}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleStoreUnban(b.discordUserId)}
                      className="shrink-0 rounded-lg border border-white/15 px-2 py-1 text-[10px] text-zinc-200 hover:bg-white/10 cursor-pointer"
                    >
                      ปลดแบน
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2.5 pt-3 border-t border-white/10">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                โควตา AI ประจำเซิร์ฟเวอร์
              </div>
              {connectedGuilds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setQuotaCustomMode(v => !v)}
                  className="text-[11px] text-zinc-400 hover:text-white cursor-pointer"
                >
                  {quotaCustomMode ? 'เลือกจากเซิร์ฟที่เชื่อมต่อ' : 'ระบุเซิร์ฟอื่น'}
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {connectedGuilds.length > 0 && !quotaCustomMode ? (
                <select
                  value={quotaGuildId}
                  onChange={(e) => setQuotaGuildId(e.target.value)}
                  className="flex-1 min-w-[200px] rounded-full border border-white/15 bg-black/60 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-400/50"
                >
                  {connectedGuilds.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}{g.memberCount ? ` (${g.memberCount} คน)` : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={quotaGuildId}
                  onChange={(e) => setQuotaGuildId(e.target.value)}
                  placeholder="วางรหัสเซิร์ฟเวอร์ (เฉพาะเซิร์ฟที่ยังไม่ได้เชิญบอท)"
                  className="flex-1 min-w-[200px] rounded-full border border-white/15 bg-black/40 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-400/50"
                />
              )}
              <select
                value={quotaPlanCode}
                onChange={(e) => setQuotaPlanCode(e.target.value)}
                className="rounded-full border border-white/15 bg-black/60 px-3 py-2 text-xs text-white focus:outline-none"
              >
                <option value="free">Free (5K/เดือน)</option>
                <option value="ai_starter_50k">Starter (50K/เดือน)</option>
                <option value="ai_pro_250k">Pro (250K/เดือน)</option>
                <option value="ai_ultra_1m">Ultra Flagship (1M/เดือน)</option>
              </select>
              <button
                type="button"
                disabled={busyAction === 'ai_quota'}
                onClick={() => setConfirmReq({ title: 'อัปเกรดแพ็ก AI?', description: 'เปลี่ยนแพ็กโควตาโดยไม่ล้างยอดใช้ไปเดิมและไม่เลื่อนวันรีเซ็ต', confirmLabel: 'อัปเกรดแพ็ก', tone: 'warning', onConfirm: handleSetAiQuota })}
                className="rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 px-4 py-2 text-xs font-semibold text-cyan-100 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'ai_quota' ? 'กำลังบันทึก...' : 'อัปเกรดแพ็ก'}
              </button>
            </div>
            {aiQuotas.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {aiQuotas.slice(0, 8).map((q) => (
                  <div key={q.guildId} className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-[11px] space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-100 truncate">
                        {q.guildName || `เซิร์ฟเวอร์ #${q.guildId.slice(-4)}`}
                      </span>
                      <span className="text-cyan-200 font-semibold shrink-0">{q.planCode.toUpperCase()}</span>
                    </div>
                    <div className="text-zinc-400 tabular-nums">
                      ใช้แล้ว {q.usedTokens.toLocaleString()} / {q.monthlyTokenLimit.toLocaleString()} (เหลือ {q.remainingTokens.toLocaleString()})
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <AdminConfirmModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
};
