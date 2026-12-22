import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  Search,
  X
} from 'lucide-react';
import {
  customerMatchesQuery,
  dedupeById,
  shortIdLabel,
  thaiInternalText,
  thaiStaffRole
} from '../utils/adminAccess';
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

interface CustomerSearchResult {
  id: string;
  username?: string;
  displayName?: string;
  avatarUrl?: string;
  contact?: string;
  balance?: number;
  ordersCount?: number;
  lastOrderRef?: string;
  storeBanned?: boolean;
}

const ORDER_STATUS_THAI: Record<string, string> = {
  pending_payment: 'รอจ่ายเงิน',
  pending_review: 'สลิปรอตรวจ',
  paid: 'จ่ายแล้ว',
  delivered: 'ส่งแล้ว',
  cancelled: 'ยกเลิกแล้ว'
};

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
  // ค้นลูกค้า: ผลต้องตรงคำค้นเสมอ ผลรอบเก่าห้ามทับผลรอบใหม่
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerResults, setCustomerResults] = useState<CustomerSearchResult[]>([]);
  const [customerSearching, setCustomerSearching] = useState(false);
  const [customerSearched, setCustomerSearched] = useState(false);
  const [selectedCustomerLabel, setSelectedCustomerLabel] = useState('');
  const customerSearchSeqRef = useRef(0);
  const customerSearchTimerRef = useRef<number | null>(null);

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
        setStoreBans([...new Map<string, { discordUserId: string; reason: string; bannedBy: string; createdAt: string }>(data.bans.map((b: any) => [String(b.discordUserId), b])).values()]);
      }
    } catch {
      // ignore
    }
  }, [adminHeaders, isOwner]);

  useEffect(() => {
    void loadQueue();
    void loadStoreBans();
  }, [loadQueue, loadStoreBans]);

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

  const runCustomerSearch = useCallback(
    async (query: string, seq: number) => {
      try {
        const params = new URLSearchParams({ q: query });
        const res = await fetch(`/api/admin/users/search?${params.toString()}`, {
          credentials: 'include',
          headers: adminHeaders()
        });
        const data = await res.json().catch(() => ({}));
        if (seq !== customerSearchSeqRef.current) return;
        const users: CustomerSearchResult[] =
          res.ok && data.ok && Array.isArray(data.users) ? data.users : [];
        // โชว์เฉพาะคนที่ตรงคำค้นจริง รายชื่อไม่เกี่ยวต้องไม่โผล่มาแล้วหาย
        setCustomerResults(dedupeById(users.filter(u => customerMatchesQuery(u, query))));
      } catch {
        if (seq === customerSearchSeqRef.current) setCustomerResults([]);
      } finally {
        if (seq === customerSearchSeqRef.current) {
          setCustomerSearching(false);
          setCustomerSearched(true);
        }
      }
    },
    [adminHeaders]
  );

  const handleCustomerQueryChange = (next: string) => {
    setCustomerQuery(next);
    setSelectedCustomerLabel('');
    const query = next.trim();
    const seq = ++customerSearchSeqRef.current;
    if (customerSearchTimerRef.current) window.clearTimeout(customerSearchTimerRef.current);
    if (query.length < 2) {
      setCustomerResults([]);
      setCustomerSearching(false);
      setCustomerSearched(false);
      if (!query) {
        setLookupId('');
        setProfile(null);
      }
      return;
    }
    setCustomerSearching(true);
    setCustomerSearched(false);
    customerSearchTimerRef.current = window.setTimeout(() => {
      void runCustomerSearch(query, seq);
    }, 220);
  };

  const pickCustomer = (user: CustomerSearchResult) => {
    customerSearchSeqRef.current += 1;
    setLookupId(user.id);
    setSelectedCustomerLabel(
      `${user.displayName || user.username || 'ลูกค้า'}${user.username ? ` (@${user.username})` : ''}`
    );
    setCustomerQuery('');
    setCustomerResults([]);
    setCustomerSearched(false);
    void loadCustomer(user.id);
  };

  const clearCustomer = () => {
    customerSearchSeqRef.current += 1;
    setLookupId('');
    setProfile(null);
    setCustomerQuery('');
    setCustomerResults([]);
    setSelectedCustomerLabel('');
    setCustomerSearched(false);
  };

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
        onNotify(`ลองส่งกรอบโปรไฟล์ที่ค้าง ${data.total} รายการ สำเร็จ ${data.succeeded?.length || 0} รายการ`, 'success');
        void loadQueue();
      } else {
        onNotify(data.error || 'ลองส่งของซ้ำไม่สำเร็จ', 'error');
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
        onNotify(`ย้ายไฟล์อัปโหลดเก่ากว่า 30 วันไปถังพักแล้ว ${data.removed || 0} ไฟล์`, 'success');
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
        onNotify('ส่งออกไฟล์ตารางไม่สำเร็จ', 'error');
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
      onNotify(`ดาวน์โหลดไฟล์ตาราง (${type === 'wallet' ? 'สมุดบัญชีกระเป๋าเงิน' : 'ออเดอร์'}) แล้ว`, 'success');
    } catch {
      onNotify('ส่งออกไฟล์ตารางไม่สำเร็จ', 'error');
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
        body: JSON.stringify({ reason: banReason.trim() || 'ระงับการใช้ร้านชั่วคราว' })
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
        onNotify('ปลดแบนร้านค้าแล้ว', 'success');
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
    <div className="space-y-8">
      {/* สรุปคิวงานเร่งด่วน */}
      {(canOrders || isOwner) && (
        <div className="border-b border-white/[0.08] pb-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#e12d84]" />
                <span>คิวงานเร่งด่วน</span>
                {queue && queue.totalUrgent > 0 && (
                  <span className="rounded-md bg-rose-500/20 px-2 py-0.5 text-xs font-bold text-rose-200">
                    {queue.totalUrgent} รายการ
                  </span>
                )}
              </h2>
              <p className="text-xs text-zinc-300 mt-1">
                รวมงานที่ต้องจัดการและเครื่องมือด่วน เช่น ส่งออกตาราง ลองส่งกรอบโปรไฟล์ซ้ำ และเช็กสต็อกใกล้หมด
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void loadQueue()}
                className="btn-glass px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${queueLoading ? 'animate-spin' : ''}`} />
                รีเฟรช
              </button>
              {canStock && (
                <button
                  type="button"
                  disabled={busyAction === 'lowstock'}
                  onClick={() => setConfirmReq({ title: 'เช็กสต็อกใกล้หมดและแจ้งเข้า Discord?', description: 'ถ้ามีสินค้าใกล้หมด จะส่งแจ้งเตือนเข้าห้องแอดมินใน Discord ให้', confirmLabel: 'ยืนยันเช็กสต็อก', tone: 'warning', onConfirm: handleCheckLowStock })}
                  className="btn-glass px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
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
                    onClick={() => setConfirmReq({ title: 'ลองส่งกรอบโปรไฟล์ที่ค้างทั้งหมดซ้ำ?', description: 'จะลองส่งออเดอร์กรอบโปรไฟล์ที่ค้างทุกใบอีกที ลูกค้าที่ได้ไปแล้วจะไม่ส่งซ้ำ', confirmLabel: 'ยืนยันลองส่งของซ้ำ', tone: 'warning', onConfirm: handleBulkRetryDecos })}
                    className="btn-glass px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-sky-300" />
                    ลองส่งกรอบที่ค้างซ้ำ
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === 'csv-orders'}
                    onClick={() => void handleExportCsv('orders')}
                    className="btn-glass px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-300" />
                    ตารางออเดอร์
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === 'csv-wallet'}
                    onClick={() => void handleExportCsv('wallet')}
                    className="btn-glass px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-300" />
                    ตารางกระเป๋าเงิน
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === 'dailyreport'}
                    onClick={() => setConfirmReq({ title: 'ส่งยอดขายวันนี้เข้า Discord?', description: 'สรุปยอดขายวันนี้จะส่งเข้าห้องแอดมินใน Discord ทันที', confirmLabel: 'ยืนยันส่งรายงาน', tone: 'warning', onConfirm: handleSendDailyReport })}
                    className="btn-glass px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5 text-pink-300" />
                    ส่งยอดขายวันนี้เข้า Discord
                  </button>
                  <span aria-hidden="true" className="hidden sm:block w-px h-5 bg-white/15 mx-1" />
                  <button
                    type="button"
                    disabled={busyAction === 'uploads'}
                    onClick={() => setConfirmReq({ title: 'ล้างรูปเก่า 30 วัน?', description: 'ไฟล์อัปโหลดเก่ากว่า 30 วันจะย้ายไปถังพัก เปิดจากเว็บไม่ได้ ถ้ารูปเก่ายังใช้ในสินค้าหรือสลิปที่ต้องตรวจย้อนหลัง อย่ากด', confirmLabel: 'ล้างรูปเก่า', tone: 'danger', requireText: 'ล้างรูปเก่า', onConfirm: handleCleanupUploads })}
                    className="btn-danger-quiet px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    ล้างรูปเก่า 30 วัน
                  </button>
                </>
              )}
            </div>
          </div>

          {!queue && queueLoading && (
            <div className="flex items-center gap-2 text-xs text-zinc-400 py-2" role="status">
              <Loader2 className="w-4 h-4 animate-spin text-pink-400" />
              <span>กำลังโหลดคิวงานเร่งด่วน…</span>
            </div>
          )}
          {queue && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border-y border-white/[0.08] divide-y sm:divide-y-0 lg:divide-x divide-white/[0.08]">
                {[
                  { label: 'สลิปรอตรวจ', val: queue.pendingSlips, tone: queue.pendingSlips ? 'text-amber-300' : 'text-zinc-200' },
                  { label: 'ส่งออโต้พลาด', val: queue.failedAutoDeliver, tone: queue.failedAutoDeliver ? 'text-rose-300' : 'text-zinc-200' },
                  { label: 'เคลมรอตอบ', val: queue.openClaims, tone: queue.openClaims ? 'text-amber-300' : 'text-zinc-200' },
                  { label: 'ตั๋วช่วยเหลือเปิดอยู่', val: queue.openTickets, tone: queue.openTickets ? 'text-sky-300' : 'text-zinc-200' },
                  { label: 'หมดสต็อก', val: queue.outOfStock, tone: queue.outOfStock ? 'text-rose-300' : 'text-zinc-200' },
                  { label: 'ใกล้หมด (≤2)', val: queue.lowStock, tone: queue.lowStock ? 'text-amber-300' : 'text-zinc-200' }
                ].map((c) => (
                  <div key={c.label} className="py-3.5 px-3 first:pl-0 last:pr-0">
                    <div className="text-xs text-zinc-300">{c.label}</div>
                    <div className={`text-2xl font-extrabold font-mono tabular-nums mt-0.5 ${c.tone}`}>{c.val}</div>
                  </div>
                ))}
              </div>
              {queue.backupOverdue && (
                <div className="border-l-2 border-amber-400 pl-3.5 py-1 text-xs text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {queue.lastBackupAt
                      ? `สำรองฐานข้อมูลล่าสุดเมื่อ ${new Date(queue.lastBackupAt).toLocaleDateString('th-TH')} (เกิน 7 วันแล้ว แนะนำดาวน์โหลดไฟล์สำรองเก็บไว้)`
                      : 'ยังไม่เคยดาวน์โหลดไฟล์สำรองฐานข้อมูลผ่านระบบนี้ แนะนำกดสำรองข้อมูลเก็บไว้'}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ข้อมูลลูกค้าและแบนร้านค้า (เฉพาะเจ้าของร้าน) */}
      {isOwner && (
        <div className="border-b border-white/[0.08] pb-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-sky-300" />
                <span>ข้อมูลลูกค้าและแบนร้านค้า</span>
              </h2>
              <p className="text-xs text-zinc-300 mt-0.5">
                ค้นหาด้วยชื่อผู้ใช้ ชื่อแสดง หรือเลขออเดอร์ เพื่อดูประวัติทั้งหมดและจัดการแบนร้านค้า
              </p>
            </div>
            {storeBans.length > 0 && (
              <span className="rounded-md bg-rose-500/15 border border-rose-500/30 px-2.5 py-1 text-xs text-rose-200 font-semibold">
                แบนร้านค้าอยู่ {storeBans.length} บัญชี
              </span>
            )}
          </div>

          {selectedCustomerLabel ? (
            <div className="flex items-center justify-between gap-2 border-y border-emerald-400/25 py-2.5 text-xs text-zinc-100">
              <span className="min-w-0 truncate">
                ลูกค้าที่เลือก: <strong className="text-white">{selectedCustomerLabel}</strong>
              </span>
              <button
                type="button"
                onClick={clearCustomer}
                className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
              >
                <X className="w-3 h-3" /> ล้างการเลือก
              </button>
            </div>
          ) : (
            <div className="space-y-2 max-w-2xl">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={customerQuery}
                  onChange={e => handleCustomerQueryChange(e.target.value)}
                  placeholder="ค้นหาชื่อลูกค้า ชื่อผู้ใช้ หรือเลขออเดอร์"
                  aria-label="ค้นหาลูกค้า"
                  className="glass-input w-full rounded-xl pl-9 pr-4 py-2.5 text-xs"
                />
                {customerSearching && (
                  <Loader2 className="w-4 h-4 animate-spin text-sky-300 absolute right-3.5 top-1/2 -translate-y-1/2" />
                )}
              </div>
              {customerQuery.trim().length >= 2 && !customerSearching && customerSearched && customerResults.length === 0 && (
                <p className="text-xs text-zinc-400 px-1">
                  ไม่พบลูกค้าที่ตรงกับ “{customerQuery.trim()}” ลองพิมพ์ชื่อผู้ใช้ให้ครบหรือใช้เลขออเดอร์
                </p>
              )}
              {customerResults.length > 0 && (
                <div className="rounded-xl border border-white/10 bg-[#101016] divide-y divide-white/[0.06] overflow-hidden">
                  {customerResults.map(u => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => pickCustomer(u)}
                      className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left text-xs hover:bg-white/[0.06] cursor-pointer"
                    >
                      {u.avatarUrl ? (
                        <img src={u.avatarUrl} alt="" className="h-8 w-8 rounded-full object-cover shrink-0" />
                      ) : (
                        <span className="h-8 w-8 rounded-full bg-pink-500/20 text-pink-300 flex items-center justify-center shrink-0">
                          <User className="h-4 w-4" />
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block font-bold text-white truncate">
                          {u.displayName || u.username || 'ลูกค้า'}
                          {u.username ? <span className="ml-1.5 font-normal text-zinc-400">@{u.username}</span> : null}
                        </span>
                        <span className="block text-xs text-zinc-400 truncate">
                          รหัสบัญชี {shortIdLabel(u.id)}
                          {typeof u.ordersCount === 'number' ? ` · ${u.ordersCount} ออเดอร์` : ''}
                          {u.lastOrderRef ? ` · ออเดอร์ล่าสุด ${u.lastOrderRef}` : ''}
                          {u.storeBanned ? ' · แบนร้านค้าอยู่' : ''}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {profileLoading && (
            <div className="flex items-center gap-2 text-xs text-zinc-400 py-2">
              <Loader2 className="w-4 h-4 animate-spin text-pink-400" />
              <span>กำลังดึงข้อมูลลูกค้า...</span>
            </div>
          )}

          {profile && !profileLoading && (
            <div className="surface-flat rounded-xl p-4 sm:p-5 space-y-4">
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
                        <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-2 py-0.5 text-xs font-bold text-rose-200">
                          <Ban className="w-3 h-3" /> แบนร้านค้าอยู่
                        </span>
                      )}
                      {profile.staff && (
                        <span className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-2 py-0.5 text-xs font-bold text-sky-200">
                          <ShieldCheck className="w-3 h-3" /> ทีมงาน ({thaiStaffRole(profile.staff.role)})
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-zinc-400">รหัสบัญชี {shortIdLabel(profile.user.id)}</div>
                  </div>
                </div>
                <div className="flex items-center gap-6 text-xs">
                  <div>
                    <div className="text-zinc-400 text-xs">กระเป๋าเงิน</div>
                    <div className="font-bold text-lg text-emerald-300 font-mono tabular-nums">฿{Number(profile.balance || 0).toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-zinc-400 text-xs">ยอดซื้อสะสม</div>
                    <div className="font-bold text-lg text-white font-mono tabular-nums">฿{Number(profile.totalSpent || 0).toFixed(2)}</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 border-y border-white/[0.08] py-3 gap-3 text-xs">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-pink-300 shrink-0" />
                  <div>
                    <div className="text-xs text-zinc-400">ออเดอร์</div>
                    <div className="font-bold text-white font-mono">{profile.orders.length}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-300 shrink-0" />
                  <div>
                    <div className="text-xs text-zinc-400">รายการเงิน</div>
                    <div className="font-bold text-white font-mono">{profile.transactions.length}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Ticket className="w-4 h-4 text-sky-300 shrink-0" />
                  <div>
                    <div className="text-xs text-zinc-400">ตั๋วช่วยเหลือ</div>
                    <div className="font-bold text-white font-mono">{profile.tickets.length}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-amber-300 shrink-0" />
                  <div>
                    <div className="text-xs text-zinc-400">เคลม / คูปอง</div>
                    <div className="font-bold text-white font-mono">{profile.claims.length} / {profile.savedCoupons.length}</div>
                  </div>
                </div>
              </div>

              {profile.orders.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-zinc-300">ออเดอร์ล่าสุด</div>
                  <div className="max-h-40 overflow-y-auto divide-y divide-white/[0.06]">
                    {profile.orders.slice(0, 6).map((o: any) => (
                      <div key={o.ref} className="flex items-center justify-between gap-2 py-2 text-xs">
                        <span className="font-mono text-pink-300">{o.ref}</span>
                        <span className="truncate flex-1 text-zinc-200">{thaiInternalText(o.title)}</span>
                        <span className="font-mono text-emerald-300">{o.isTest || /^TEST-/i.test(String(o.ref || '')) || /^TEST-SLIP-/i.test(String(o.slipRef || '')) ? 'จำลอง ฿0 จริง' : `฿${o.paidAmount || o.price}`}</span>
                        <span className="text-zinc-400">{ORDER_STATUS_THAI[o.status] || thaiInternalText(o.status)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-white/[0.08]">
                {profile.ban ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-rose-200">
                      เหตุผลที่แบน: {profile.ban.reason} ({profile.ban.bannedBy})
                    </span>
                    <button
                      type="button"
                      disabled={busyAction === `unban-${profile.user.id}`}
                      onClick={() => setConfirmReq({ title: `ปลดแบน ${profile.user.displayName}?`, description: 'ลูกค้าจะกลับมาซื้อสินค้าและใช้กระเป๋าเงินในร้านได้อีกครั้ง', confirmLabel: 'ยืนยันปลดแบน', tone: 'warning', onConfirm: () => handleStoreUnban(profile.user.id) })}
                      className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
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
                      className="flex-1 min-w-[180px] rounded-lg border border-rose-500/40 bg-black/40 px-3.5 py-1.5 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setConfirmBan(false)}
                      className="rounded-lg border border-white/15 px-3 py-1.5 text-zinc-300 cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="button"
                      disabled={busyAction === 'ban'}
                      onClick={() => void handleStoreBan()}
                      className="rounded-lg bg-rose-600 hover:bg-rose-500 px-3.5 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      ยืนยันแบนร้านค้า
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300">บัญชีนี้ใช้งานร้านค้าได้ปกติ</span>
                    <button
                      type="button"
                      onClick={() => setConfirmBan(true)}
                      className="btn-danger-quiet inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer"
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
            <div className="space-y-2 pt-3 border-t border-white/[0.08]">
              <div className="text-xs font-semibold text-zinc-300">รายชื่อที่ถูกแบนจากร้านค้า</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {storeBans.map((b) => (
                  <div key={b.discordUserId} className="flex items-center justify-between gap-2 border-l-2 border-rose-400/70 pl-3 py-1.5 text-xs">
                    <div className="min-w-0">
                      <div className="text-rose-200 truncate">รหัสบัญชี {shortIdLabel(b.discordUserId)}</div>
                      <div className="text-zinc-400 truncate">{b.reason}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setConfirmReq({ title: 'ปลดแบนบัญชีนี้?', description: `เหตุผลเดิม: ${b.reason || 'ไม่ได้ระบุ'} ปลดแล้วลูกค้ากลับมาซื้อของและใช้กระเป๋าเงินในร้านได้เหมือนเดิม`, confirmLabel: 'ยืนยันปลดแบน', tone: 'warning', onConfirm: () => handleStoreUnban(b.discordUserId) })}
                      className="shrink-0 rounded-lg border border-white/15 px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                    >
                      ปลดแบน
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      )}
      <AdminConfirmModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
};
