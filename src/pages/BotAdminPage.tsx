import { useCallback, useEffect, useState } from 'react';
import {
  Save,
  Send,
  Plus,
  Trash2,
  Lock,
  Power,
  RotateCw,
  Square,
  Ticket,
  CheckCircle2,
  Bot,
  Terminal,
  Copy,
  ExternalLink,
  Upload,
  AlertTriangle,
  Download,
  Pencil,
  PackagePlus,
  BarChart3,
  Eye,
  X,
  Receipt,
  Shield,
  Award,
  Users,
  FileText,
  Zap,
  RotateCcw,
  Clock,
  Megaphone,
  MessageSquare,
  Wallet,
  Search,
  Bell,
  Gamepad2,
  Ban,
  Coins
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { InvitePage } from './InvitePage';
import { uploadImageFile } from '../utils/imageUpload';
import { mergeBulkStockText } from '../utils/bulkStock';
import { downloadCsvFile } from '../utils/engagement';
import { AdminUpgradeHub } from '../components/AdminUpgradeHub';
import { DiscordUserPicker } from '../components/DiscordUserPicker';
import type {
  AdminAnalytics,
  AdminArcadeOverview,
  ArcadeConfig,
  ArcadeSeasonConfig,
  AuditLogEntry,
  AutoModConfig,
  CouponRecord,
  EconomyConfig,
  GuildAnalytics,
  GuildAutoReply,
  GuildInviteEntry,
  GuildRoleGrant,
  GuildSettings,
  GuildXpEntry,
  LevelingConfig,
  RoleShopItem,
  SiteConfig,
  StaffMember,
  StockProduct,
  TicketRecord,
  WarrantyClaim,
  WebOrder
} from '../types';

type AdminSubTab = 'guild' | 'invite' | 'owner';

interface BotAdminPageProps {
  initialTab?: AdminSubTab;
}

interface GuildResourceData {
  textChannels: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  roles: { id: string; name: string; dangerous?: boolean; dangerousPermissions?: string[] }[];
}

interface GuildPermStatus {
  botInGuild: boolean;
  ready: boolean;
  channelsCount?: number;
  rolesCount?: number;
  warnings: string[];
}

interface TicketRow {
  channelId: string;
  openerTag: string;
  topic: string;
  status: string;
  closedBy?: string;
  messageCount?: number;
}

interface StockFormState {
  id: string;
  title: string;
  category: 'digital' | 'service';
  price: string;
  flashSalePrice: string;
  flashSaleEndsAt: string;
  warrantyDays: string;
  badge: string;
  description: string;
  image: string;
  roleId: string;
  unlimited: boolean;
  itemsText: string;
}

const EMPTY_STOCK_FORM: StockFormState = {
  id: '',
  title: '',
  category: 'digital',
  price: '49',
  flashSalePrice: '',
  flashSaleEndsAt: '',
  warrantyDays: '0',
  badge: 'พร้อมส่ง',
  description: '',
  image: '/banner/cosmos.png',
  roleId: '',
  unlimited: false,
  itemsText: ''
};

const DEFAULT_AUTOMOD: AutoModConfig = {
  enabled: false,
  antiInvite: true,
  antiSpam: true,
  blockedWords: [],
  antiRaid: false,
  minAccountAgeDays: 7,
  antiRaidAction: 'log',
  logChannelId: ''
};

const DEFAULT_LEVELING: LevelingConfig = {
  enabled: false,
  xpPerMessage: 15,
  cooldownSec: 45,
  announceChannelId: '',
  roleRewards: []
};

const DEFAULT_SETTINGS: GuildSettings = {
  guildId: '',
  welcomeEnabled: false,
  welcomeChannelId: '',
  welcomeTitle: 'ยินดีต้อนรับสู่เซิร์ฟเวอร์!',
  welcomeMessage: 'สวัสดี {user} ยินดีต้อนรับสู่ {server} (สมาชิกคนที่ #{memberCount})',
  welcomeColor: '#e12d84',
  welcomeImage: '',
  autoRoleId: '',
  ticketCategoryId: '',
  ticketLogChannelId: '',
  staffRoleId: '',
  botNickname: '',
  botRoleColor: '',
  embedColor: '#e12d84',
  walletPhone: '',
  paymentLogChannelId: '',
  renewalReminderDays: 3,
  roleShopItems: [],
  automod: DEFAULT_AUTOMOD,
  leveling: DEFAULT_LEVELING
};

// ยศสิทธิ์ผู้ดูแล (Administrator/ManageRoles ฯลฯ) ห้ามใช้แจกอัตโนมัติหรือขาย
// ฝั่งบอทตรวจซ้ำตอนแจกจริงเสมอ ตรงนี้แค่กันเลือกผิดตั้งแต่หน้าเว็บ
function isDangerousGuildRole(
  roles: GuildResourceData['roles'],
  roleId: string
): boolean {
  return Boolean(roleId && roles.find(r => r.id === roleId)?.dangerous);
}

const STAFF_PERM_LABELS: { id: string; label: string }[] = [
  { id: 'orders', label: 'จัดการออเดอร์' },
  { id: 'stock', label: 'จัดการสินค้า/สต็อก' },
  { id: 'coupons', label: 'จัดการคูปอง' },
  { id: 'tickets', label: 'จัดการ Ticket' },
  { id: 'claims', label: 'จัดการเคลมประกัน' },
  { id: 'refunds', label: 'คืนเงินเข้า Wallet' }
];

const ORDER_STATUS_THAI: Record<string, { label: string; cls: string }> = {
  pending_payment: { label: 'รอชำระเงิน', cls: 'text-zinc-300' },
  pending_review: { label: 'สลิปรอตรวจสอบ', cls: 'text-amber-300 font-bold' },
  paid: { label: 'ชำระแล้ว', cls: 'text-sky-300' },
  delivered: { label: 'ส่งมอบแล้ว', cls: 'text-emerald-300' },
  cancelled: { label: 'ยกเลิกแล้ว', cls: 'text-rose-300' }
};

export function BotAdminPage({ initialTab = 'guild' }: BotAdminPageProps) {
  const { auth, selectedGuildId, setSelectedGuildId, openAuthModal, startDiscordOAuth, openGuildShop, refreshWallet, showToast } =
    useApp();
  const selectedGuild = auth?.managedGuilds?.find(g => g.id === selectedGuildId) || null;

  const [subTab, setSubTab] = useState<AdminSubTab>(initialTab);
  const [settings, setSettings] = useState<GuildSettings>(DEFAULT_SETTINGS);
  const [resources, setResources] = useState<GuildResourceData>({
    textChannels: [],
    categories: [],
    roles: []
  });
  const [permStatus, setPermStatus] = useState<GuildPermStatus | null>(null);
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [transcriptModalTicket, setTranscriptModalTicket] = useState<TicketRecord | null>(null);
  const [guildAnalytics, setGuildAnalytics] = useState<GuildAnalytics | null>(null);
  const [guildXp, setGuildXp] = useState<GuildXpEntry[]>([]);
  const [guildInvites, setGuildInvites] = useState<GuildInviteEntry[]>([]);
  const [guildBoardView, setGuildBoardView] = useState<'xp' | 'invites'>('xp');
  const [newRewardLevel, setNewRewardLevel] = useState('5');
  const [newRewardRoleId, setNewRewardRoleId] = useState('');
  const [rolePanelChannelId, setRolePanelChannelId] = useState('');
  const [savingGuild, setSavingGuild] = useState(false);
  const [uploadingWelcome, setUploadingWelcome] = useState(false);

  const [adminToken, setAdminToken] = useState<string>(() => {
    try {
      return localStorage.getItem('meovv_admin_token') || '';
    } catch {
      return '';
    }
  });
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [ownerAuthInfo, setOwnerAuthInfo] = useState<{
    isOwner: boolean;
    role: string;
    permissions: string[];
  }>({ isOwner: false, role: 'none', permissions: [] });
  const [passcode, setPasscode] = useState('');
  const [botRunning, setBotRunning] = useState(false);
  const [botTag, setBotTag] = useState('');
  const [shopConfig, setShopConfig] = useState<{ WalletPhone: string; ProfitPercent: number }>({
    WalletPhone: '0969732390',
    ProfitPercent: 50
  });
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [adminOrders, setAdminOrders] = useState<WebOrder[]>([]);
  const [guildOrders, setGuildOrders] = useState<WebOrder[]>([]);
  const [guildCoupons, setGuildCoupons] = useState<CouponRecord[]>([]);
  const [guildRoleGrants, setGuildRoleGrants] = useState<GuildRoleGrant[]>([]);
  const [newGuildCouponCode, setNewGuildCouponCode] = useState('');
  const [newGuildCouponVal, setNewGuildCouponVal] = useState('10');
  const [adminStock, setAdminStock] = useState<StockProduct[]>([]);
  const [adminCoupons, setAdminCoupons] = useState<CouponRecord[]>([]);
  const [couponViewFilter, setCouponViewFilter] = useState<'store' | 'game'>('store');
  const [slipPreviewUrl, setSlipPreviewUrl] = useState('');
  const [newCouponCode, setNewCouponCode] = useState('');
  const [newCouponVal, setNewCouponVal] = useState('10');
  const [newCouponMaxDisc, setNewCouponMaxDisc] = useState('0');
  const [arcadeOverview, setArcadeOverview] = useState<AdminArcadeOverview | null>(null);
  const [arcadeConfigForm, setArcadeConfigForm] = useState<ArcadeConfig>({
    enabled: true,
    dailyUserLimit: 5,
    dailyBudgetThb: 200,
    cooldownSeconds: 15,
    couponMinSpend: 40,
    couponMaxDiscount: 35,
    requireLoginForRewards: true
  });
  const [savingArcadeCfg, setSavingArcadeCfg] = useState(false);
  const [cleaningGameCoupons, setCleaningGameCoupons] = useState(false);
  const [banUidInput, setBanUidInput] = useState('');
  const [banReasonInput, setBanReasonInput] = useState('');
  const [economyForm, setEconomyForm] = useState<EconomyConfig>({
    checkinEnabled: true,
    checkinSchedule: [2, 2, 3, 3, 4, 5, 10],
    referralEnabled: true,
    referralRatePercent: 5,
    referralMinOrder: 10,
    referralMaxPayout: 250
  });
  const [savingEconomy, setSavingEconomy] = useState(false);
  const [seasonForm, setSeasonForm] = useState<ArcadeSeasonConfig>({
    title: 'อันดับประจำสัปดาห์',
    firstPrizeLabel: 'คูปองลด 20% + ฿30 Wallet',
    secondPrizeLabel: 'คูปองลด 15% + ฿15 Wallet',
    thirdPrizeLabel: 'คูปองลด 10% + ฿10 Wallet'
  });
  const [savingSeason, setSavingSeason] = useState(false);

  const [stockForm, setStockForm] = useState<StockFormState>(EMPTY_STOCK_FORM);
  const [savingStock, setSavingStock] = useState(false);
  const [uploadingStockImg, setUploadingStockImg] = useState(false);

  const [warrantyClaims, setWarrantyClaims] = useState<WarrantyClaim[]>([]);
  const [resolvingClaim, setResolvingClaim] = useState<WarrantyClaim | null>(null);
  const [claimManualKey, setClaimManualKey] = useState('');
  const [claimAdminNote, setClaimAdminNote] = useState('');
  const [refundTargetOrder, setRefundTargetOrder] = useState<WebOrder | null>(null);
  const [refundReason, setRefundReason] = useState('คืนเงินตามคำขอ');
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [staffIdInput, setStaffIdInput] = useState('');
  const [staffNameInput, setStaffNameInput] = useState('');
  const [staffRoleInput, setStaffRoleInput] = useState<'manager' | 'cashier' | 'support'>('support');
  const [staffPermsInput, setStaffPermsInput] = useState<string[]>(['tickets', 'claims']);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [backupPreview, setBackupPreview] = useState<{
    snapshot: Record<string, unknown>;
    summary: {
      stockCount: number;
      couponCount: number;
      guildSettingsCount: number;
      existingStockCount: number;
      existingCouponCount: number;
    };
  } | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);

  const [guildAutoReplies, setGuildAutoReplies] = useState<GuildAutoReply[]>([]);
  const [replyTrigger, setReplyTrigger] = useState('');
  const [replyMode, setReplyMode] = useState<'contains' | 'exact'>('contains');
  const [replyText, setReplyText] = useState('');
  const [replyUseEmbed, setReplyUseEmbed] = useState(false);
  const [savingReply, setSavingReply] = useState(false);

  const [siteConfig, setSiteConfig] = useState<SiteConfig>({
    announcement: '',
    announcementUrl: '',
    promoCouponCode: '',
    maintenanceMode: false,
    maintenanceMessage: '',
    showDecos: false
  });
  const [savingSiteConfig, setSavingSiteConfig] = useState(false);

  const [walletAdjustUserId, setWalletAdjustUserId] = useState('');
  const [walletAdjustUserLabel, setWalletAdjustUserLabel] = useState('');
  const [confirmBotPower, setConfirmBotPower] = useState<null | 'stop' | 'restart'>(null);
  const [walletAdjustDelta, setWalletAdjustDelta] = useState('50');
  const [walletAdjustReason, setWalletAdjustReason] = useState('แอดมินปรับยอดเครดิตหน้าร้าน');
  const [savingWalletAdjust, setSavingWalletAdjust] = useState(false);
  const [walletAdjustResult, setWalletAdjustResult] = useState<{
    label: string;
    previous: number;
    balance: number;
    delta: number;
  } | null>(null);
  const [customerRefreshKey, setCustomerRefreshKey] = useState(0);

  const [adminOrderQuery, setAdminOrderQuery] = useState('');
  const [adminOrderFilter, setAdminOrderFilter] = useState<'all' | 'pending_review' | 'service' | 'delivered'>('all');

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  const showOwnerTab = Boolean(
    auth?.isAdmin ||
      auth?.isOwner ||
      (auth?.permissions && auth.permissions.length > 0) ||
      initialTab === 'owner' ||
      adminUnlocked
  );

  const hasPerm = useCallback(
    (perm: string) => Boolean(ownerAuthInfo.isOwner || ownerAuthInfo.permissions.includes(perm)),
    [ownerAuthInfo]
  );

  const adminHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (adminToken) h['Authorization'] = `Bearer ${adminToken}`;
    return h;
  }, [adminToken]);

  const loadGuildData = useCallback(async () => {
    if (!auth?.authenticated || !selectedGuildId) return;
    try {
      const q = `guildId=${encodeURIComponent(selectedGuildId)}`;
      const [setRes, resRes, tktRes, permRes, ordRes, cpnRes, grRes, gaRes, xpRes, invRes, arRes] = await Promise.all([
        fetch(`/api/bot/guild-settings?${q}`, { credentials: 'include' }),
        fetch(`/api/bot/guild-resources?${q}`, { credentials: 'include' }),
        fetch(`/api/bot/tickets?${q}`, { credentials: 'include' }),
        fetch(`/api/bot/guild-permissions?${q}`, { credentials: 'include' }),
        fetch(`/api/bot/guild-orders?${q}`, { credentials: 'include' }),
        fetch(`/api/bot/guild-coupons?${q}`, { credentials: 'include' }),
        fetch(`/api/bot/guild-role-grants?${q}`, { credentials: 'include' }),
        fetch(`/api/bot/guild-analytics?${q}`, { credentials: 'include' }),
        fetch(`/api/bot/guild-xp?${q}`, { credentials: 'include' }),
        fetch(`/api/bot/guild-invites?${q}`, { credentials: 'include' }),
        fetch(`/api/bot/guild-auto-replies?${q}`, { credentials: 'include' })
      ]);
      const setJson = await setRes.json().catch(() => null);
      const resJson = await resRes.json().catch(() => null);
      const tktJson = await tktRes.json().catch(() => null);
      const permJson = await permRes.json().catch(() => null);
      const ordJson = await ordRes.json().catch(() => null);
      const cpnJson = await cpnRes.json().catch(() => null);
      const grJson = await grRes.json().catch(() => null);
      const gaJson = await gaRes.json().catch(() => null);
      const xpJson = await xpRes.json().catch(() => null);
      const invJson = await invRes.json().catch(() => null);
      const arJson = await arRes.json().catch(() => null);

      if (setJson?.ok && setJson.settings) {
        setSettings({
          ...DEFAULT_SETTINGS,
          ...setJson.settings,
          guildId: selectedGuildId,
          automod: { ...DEFAULT_AUTOMOD, ...(setJson.settings.automod || {}) },
          leveling: { ...DEFAULT_LEVELING, ...(setJson.settings.leveling || {}) }
        });
      }
      if (resJson?.ok) {
        const channels = Array.isArray(resJson.textChannels) ? resJson.textChannels : [];
        setResources({
          textChannels: channels,
          categories: Array.isArray(resJson.categories) ? resJson.categories : [],
          roles: Array.isArray(resJson.roles) ? resJson.roles : []
        });
        if (!rolePanelChannelId && channels[0]?.id) {
          setRolePanelChannelId(channels[0].id);
        }
      }
      if (tktJson?.ok && Array.isArray(tktJson.tickets)) {
        setTickets(tktJson.tickets);
      }
      if (ordJson?.ok && Array.isArray(ordJson.orders)) {
        setGuildOrders(ordJson.orders);
      } else {
        setGuildOrders([]);
      }
      setGuildCoupons(cpnJson?.ok && Array.isArray(cpnJson.coupons) ? cpnJson.coupons : []);
      setGuildRoleGrants(grJson?.ok && Array.isArray(grJson.grants) ? grJson.grants : []);
      setGuildAnalytics(gaJson?.ok && gaJson.analytics ? gaJson.analytics : null);
      setGuildXp(xpJson?.ok && Array.isArray(xpJson.leaderboard) ? xpJson.leaderboard : []);
      setGuildInvites(invJson?.ok && Array.isArray(invJson.invites) ? invJson.invites : []);
      setGuildAutoReplies(arJson?.ok && Array.isArray(arJson.autoReplies) ? arJson.autoReplies : []);
      if (permJson?.ok) {
        setPermStatus({
          botInGuild: Boolean(permJson.botInGuild),
          ready: Boolean(permJson.ready),
          channelsCount: permJson.channelsCount,
          rolesCount: permJson.rolesCount,
          warnings: Array.isArray(permJson.warnings) ? permJson.warnings : []
        });
      }
    } catch {}
  }, [auth?.authenticated, selectedGuildId, rolePanelChannelId]);

  const loadOwnerConsole = useCallback(async () => {
    try {
      const statusRes = await fetch('/api/admin/auth-status', {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : {},
        credentials: 'include'
      });
      const st = await statusRes.json();
      setAdminUnlocked(Boolean(st.authenticated));
      const isOwner = Boolean(st.isOwner);
      const perms = Array.isArray(st.permissions) ? st.permissions : [];
      setOwnerAuthInfo({
        isOwner,
        role: String(st.role || (isOwner ? 'owner' : 'none')),
        permissions: perms
      });
      if (!st.authenticated) return;

      const can = (p: string) => isOwner || perms.includes(p);
      const safeJson = (url: string, enabled: boolean) =>
        enabled
          ? fetch(url, { headers: adminHeaders(), credentials: 'include' })
              .then(r => r.json().catch(() => null))
              .catch(() => null)
          : Promise.resolve(null);

      const [bj, cj, oj, sj, aj, cpj, arcJ, econJ, seaJ, clj, stfJ, audJ, scJson] = await Promise.all([
        safeJson('/api/bot/status', isOwner),
        safeJson('/api/bot/config', isOwner),
        safeJson('/api/admin/orders', can('orders')),
        safeJson('/api/admin/stock', can('stock')),
        safeJson('/api/admin/analytics', isOwner),
        safeJson('/api/admin/coupons', can('coupons')),
        safeJson('/api/admin/arcade', can('coupons')),
        safeJson('/api/admin/economy-config', isOwner),
        safeJson('/api/admin/season-config', can('coupons')),
        safeJson('/api/admin/warranty-claims', can('claims')),
        safeJson('/api/admin/staff', isOwner),
        safeJson('/api/admin/audit-logs?limit=60', isOwner),
        safeJson('/api/admin/site-config', isOwner)
      ]);

      if (bj) {
        setBotRunning(Boolean(bj.running));
        setBotTag(String(bj.botTag || ''));
      }
      if (cj?.ok && cj.config) {
        setShopConfig({
          WalletPhone: String(cj.config.WalletPhone || '0969732390'),
          ProfitPercent: Number(cj.config.ProfitPercent || 50)
        });
      }
      if (oj?.ok && Array.isArray(oj.orders)) setAdminOrders(oj.orders.slice(0, 80));
      if (sj?.ok && Array.isArray(sj.products)) setAdminStock(sj.products);
      if (aj?.ok && aj.analytics) setAnalytics(aj.analytics);
      if (cpj?.ok && Array.isArray(cpj.coupons)) setAdminCoupons(cpj.coupons);
      if (arcJ?.ok && arcJ.config) {
        setArcadeOverview(arcJ);
        setArcadeConfigForm(arcJ.config);
      }
      if (econJ?.ok && econJ.config) {
        setEconomyForm(econJ.config);
      }
      if (seaJ?.ok && seaJ.config) {
        setSeasonForm(seaJ.config);
      }
      if (clj?.ok && Array.isArray(clj.claims)) setWarrantyClaims(clj.claims);
      if (stfJ?.ok && Array.isArray(stfJ.staff)) setStaffMembers(stfJ.staff);
      if (audJ?.ok && Array.isArray(audJ.logs)) setAuditLogs(audJ.logs);
      if (scJson?.ok && scJson.config) setSiteConfig(scJson.config);
    } catch {}
  }, [adminToken, adminHeaders]);

  useEffect(() => {
    loadGuildData();
  }, [loadGuildData]);

  useEffect(() => {
    if (subTab === 'owner') loadOwnerConsole();
  }, [subTab, loadOwnerConsole]);

  const handleSaveGuildSettings = async () => {
    if (!auth?.authenticated) {
      openAuthModal('เข้าสู่ระบบและเลือกเซิร์ฟเวอร์ก่อนบันทึก');
      return;
    }
    if (!selectedGuildId) {
      showToast('บัญชีนี้ยังไม่มีเซิร์ฟเวอร์ที่มีสิทธิ์ Manage Server / Admin', 'warn');
      return;
    }
    if (isDangerousGuildRole(resources.roles, settings.autoRoleId)) {
      showToast('ยศแจกสมาชิกใหม่มีสิทธิ์ระดับผู้ดูแล ห้ามแจกอัตโนมัติ กรุณาเลือกยศสมาชิกธรรมดา', 'error');
      return;
    }
    const badShopItem = settings.roleShopItems.find(
      item => !item.roleId || isDangerousGuildRole(resources.roles, item.roleId)
    );
    if (badShopItem) {
      showToast(
        !badShopItem.roleId
          ? 'รายการยศที่ขายยังไม่ได้เลือกยศ กรุณาเลือกยศก่อนบันทึก'
          : 'ห้ามขายยศที่มีสิทธิ์ระดับผู้ดูแล กรุณาเปลี่ยนเป็นยศ VIP/สมาชิกธรรมดา',
        'error'
      );
      return;
    }
    const badReward = (settings.leveling?.roleRewards || []).find(rw =>
      isDangerousGuildRole(resources.roles, rw.roleId)
    );
    if (badReward) {
      showToast('ยศรางวัล XP มีสิทธิ์ระดับผู้ดูแล ห้ามแจกอัตโนมัติ กรุณาเปลี่ยนยศรางวัล', 'error');
      return;
    }
    setSavingGuild(true);
    try {
      const res = await fetch('/api/bot/guild-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...settings, guildId: selectedGuildId })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'บันทึกตั้งค่าไม่สำเร็จ', 'error');
      } else {
        setSettings({ ...DEFAULT_SETTINGS, ...data.settings, guildId: selectedGuildId });
        showToast('บันทึกการตั้งค่าเซิร์ฟเวอร์เรียบร้อย', 'success');
      }
    } catch {
      showToast('บันทึกไม่สำเร็จ', 'error');
    } finally {
      setSavingGuild(false);
    }
  };

  const handleUploadWelcomeImg = async (file: File | null) => {
    if (!file) return;
    setUploadingWelcome(true);
    const out = await uploadImageFile(file);
    setUploadingWelcome(false);
    if (!out.ok || !out.url) {
      showToast(out.error || 'อัปโหลดรูปไม่สำเร็จ', 'error');
      return;
    }
    setSettings(prev => ({ ...prev, welcomeImage: out.url || '' }));
    showToast('อัปโหลดภาพต้อนรับแล้ว กดบันทึกด้านบนเพื่อใช้งานจริง', 'success');
  };

  const handleCopyGuildShopLink = async () => {
    if (!selectedGuildId) return;
    const url = `${window.location.origin}/s/${selectedGuildId}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('คัดลอกลิงก์หน้าร้านขายยศประจำเซิร์ฟแล้ว', 'success');
    } catch {}
  };

  const handleTestWelcome = async () => {
    if (!selectedGuildId) return;
    try {
      const res = await fetch('/api/bot/guild-settings/test-welcome', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...settings, guildId: selectedGuildId })
      });
      const data = await res.json();
      showToast(
        data?.ok ? 'ส่งการ์ดต้อนรับทดสอบเข้าห้องแล้ว!' : data?.error || 'ส่งทดสอบไม่สำเร็จ',
        data?.ok ? 'success' : 'warn'
      );
    } catch {
      showToast('ส่งทดสอบไม่สำเร็จ', 'error');
    }
  };

  const handleSendRoleShopPanel = async () => {
    if (!selectedGuildId || !rolePanelChannelId) {
      showToast('เลือกห้องแชทก่อนส่งแผงขายยศ', 'warn');
      return;
    }
    try {
      const res = await fetch('/api/bot/role-shop/send-panel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ guildId: selectedGuildId, channelId: rolePanelChannelId })
      });
      const data = await res.json();
      showToast(
        data?.ok ? 'ส่งแผงขายยศเข้าห้อง Discord แล้ว!' : data?.error || 'ส่งแผงไม่สำเร็จ',
        data?.ok ? 'success' : 'warn'
      );
    } catch {
      showToast('ส่งแผงไม่สำเร็จ', 'error');
    }
  };

  const handleCloseTicket = async (channelId: string) => {
    try {
      const res = await fetch(`/api/bot/tickets/${encodeURIComponent(channelId)}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ guildId: selectedGuildId })
      });
      const data = await res.json();
      if (data?.ok) {
        setTickets(data.tickets || []);
        if (data.deleted) {
          showToast('ปิด Ticket และลบห้องใน Discord พร้อมบันทึกแชทแล้ว!', 'success');
        } else if (data.localOnly) {
          showToast('บันทึกปิด Ticket แล้ว (บอทออฟไลน์ จึงยังไม่ได้ลบห้องบน Discord)', 'info');
        } else {
          showToast(data.deleteError || 'ปิด Ticket แล้ว (ไม่สามารถลบห้องใน Discord อัตโนมัติ)', 'warn');
        }
      } else {
        showToast(data?.error || 'ปิด Ticket ไม่สำเร็จ', 'warn');
      }
    } catch {}
  };

  const handleOpenTranscript = async (channelId: string) => {
    try {
      const res = await fetch(`/api/bot/tickets/${encodeURIComponent(channelId)}/transcript`, {
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data.ticket) {
        showToast(data?.error || 'ไม่พบประวัติแชท Ticket นี้', 'warn');
        return;
      }
      setTranscriptModalTicket(data.ticket);
    } catch {
      showToast('โหลดประวัติแชทไม่สำเร็จ', 'error');
    }
  };

  const handleDownloadTranscriptTxt = (tkt: TicketRecord) => {
    const lines = [
      `Ticket #${tkt.channelId} | Topic: ${tkt.topic}`,
      `Opened by: ${tkt.openerTag} (${tkt.openerId}) at ${tkt.createdAt}`,
      `Status: ${tkt.status}${tkt.closedBy ? ` | Closed by: ${tkt.closedBy}` : ''}`,
      '------------------------------------------------------------',
      ...((tkt.transcript || []).map(m => `[${m.createdAt}] ${m.authorTag}: ${m.content}`))
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ticket-${tkt.channelId}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const addRoleShopItem = () => {
    // ค่าเริ่มต้นต้องเป็น "ยังไม่เลือกยศ" ห้ามชี้ไปยศสูงสุด (มักเป็น Owner)
    const item: RoleShopItem = {
      roleId: '',
      title: 'VIP Member',
      price: 59,
      durationDays: 0,
      description: 'รับยศประจำเซิร์ฟเวอร์ทันทีหลังยืนยันยอด'
    };
    setSettings(prev => ({ ...prev, roleShopItems: [...prev.roleShopItems, item] }));
  };

  const handleCreateGuildCoupon = async () => {
    if (!selectedGuildId || !newGuildCouponCode.trim()) return;
    try {
      const res = await fetch('/api/bot/guild-coupons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          guildId: selectedGuildId,
          code: newGuildCouponCode.trim().toUpperCase(),
          discountType: 'percent',
          discountValue: Number(newGuildCouponVal) || 10,
          maxUses: 100
        })
      });
      const data = await res.json();
      if (data?.ok) {
        setNewGuildCouponCode('');
        setGuildCoupons(Array.isArray(data.coupons) ? data.coupons : []);
        showToast(`สร้างโค้ดร้านยศ ${data.coupon?.code || ''} แล้ว`, 'success');
      } else {
        showToast(data?.error || 'สร้างโค้ดส่วนลดไม่สำเร็จ', 'warn');
      }
    } catch {
      showToast('สร้างโค้ดส่วนลดไม่สำเร็จ', 'error');
    }
  };

  const handleDeleteGuildCoupon = async (code: string) => {
    if (!selectedGuildId) return;
    try {
      const res = await fetch(
        `/api/bot/guild-coupons/${encodeURIComponent(code)}?guildId=${encodeURIComponent(selectedGuildId)}`,
        {
          method: 'DELETE',
          credentials: 'include'
        }
      );
      const data = await res.json();
      if (data?.ok) {
        setGuildCoupons(Array.isArray(data.coupons) ? data.coupons : []);
        showToast(`ลบโค้ด ${code} แล้ว`, 'info');
      }
    } catch {}
  };

  const handleAdminUnlock = async (viaDiscord: boolean) => {
    try {
      const res = await fetch(viaDiscord ? '/api/admin/discord-unlock' : '/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: viaDiscord ? '{}' : JSON.stringify({ passcode })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'ปลดล็อกสิทธิ์ไม่สำเร็จ', 'error');
        return;
      }
      if (data.token) {
        setAdminToken(data.token);
        try {
          localStorage.setItem('meovv_admin_token', data.token);
        } catch {}
      }
      setPasscode('');
      setAdminUnlocked(true);
      showToast('ปลดล็อกสิทธิ์เจ้าของร้านแล้ว', 'success');
      loadOwnerConsole();
    } catch {
      showToast('ปลดล็อกไม่สำเร็จ', 'error');
    }
  };

  const handleBotPower = async (action: 'start' | 'restart' | 'stop') => {
    try {
      const res = await fetch('/api/bot/control', {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({ action })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'สั่งงานบอทไม่สำเร็จ', 'error');
      } else {
        showToast(`สั่ง ${action} บอทแล้ว`, 'success');
        loadOwnerConsole();
      }
    } catch {}
  };

  const handleSaveShopConfig = async () => {
    try {
      const res = await fetch('/api/bot/config', {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify(shopConfig)
      });
      const data = await res.json();
      showToast(data?.ok ? 'บันทึกการตั้งค่าร้านแล้ว' : data?.error || 'บันทึกไม่สำเร็จ', data?.ok ? 'success' : 'error');
    } catch {}
  };

  const handleGuildOrderStatus = async (ref: string, status: 'delivered' | 'cancelled') => {
    if (!selectedGuildId) return;
    try {
      const res = await fetch(`/api/bot/guild-orders/${encodeURIComponent(ref)}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ guildId: selectedGuildId, status })
      });
      const data = await res.json();
      if (data?.ok) {
        showToast(
          status === 'delivered' ? `อนุมัติและมอบยศให้ออเดอร์ ${ref} แล้ว` : `ยกเลิกออเดอร์ ${ref} แล้ว`,
          status === 'delivered' ? 'success' : 'info'
        );
        loadGuildData();
      } else {
        showToast(data?.error || 'อัปเดตออเดอร์ไม่สำเร็จ', 'error');
      }
    } catch {
      showToast('อัปเดตออเดอร์ไม่สำเร็จ', 'error');
    }
  };

  const handleOrderStatus = async (ref: string, status: string) => {
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(ref)}/status`, {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({ status })
      });
      const data = await res.json();
      if (data?.ok) {
        showToast(`อัปเดตออเดอร์ ${ref} เรียบร้อย`, 'success');
        loadOwnerConsole();
      } else {
        showToast(data?.error || 'อัปเดตไม่สำเร็จ', 'error');
      }
    } catch {}
  };

  const handleServiceStatus = async (ref: string, serviceStatus: string) => {
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(ref)}/service-status`, {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({ serviceStatus })
      });
      const data = await res.json();
      if (data?.ok) {
        showToast(`อัปเดตคิวงาน ${ref} แล้ว`, 'success');
        loadOwnerConsole();
      } else {
        showToast(data?.error || 'อัปเดตคิวงานไม่สำเร็จ', 'warn');
      }
    } catch {}
  };

  const handleCreateCoupon = async () => {
    if (!newCouponCode.trim()) return;
    try {
      const res = await fetch('/api/admin/coupons', {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          code: newCouponCode.trim().toUpperCase(),
          discountType: 'percent',
          discountValue: Number(newCouponVal) || 10,
          maxDiscount: Number(newCouponMaxDisc) || 0,
          maxUses: 100
        })
      });
      const data = await res.json();
      if (data?.ok) {
        setNewCouponCode('');
        showToast(`สร้างคูปอง ${data.coupon.code} แล้ว`, 'success');
        loadOwnerConsole();
      } else {
        showToast(data?.error || 'สร้างคูปองไม่สำเร็จ', 'warn');
      }
    } catch {}
  };

  const handleSaveArcadeConfig = async () => {
    setSavingArcadeCfg(true);
    try {
      const res = await fetch('/api/admin/arcade/config', {
        method: 'PUT',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify(arcadeConfigForm)
      });
      const data = await res.json();
      if (data?.ok) {
        setArcadeOverview(data);
        setArcadeConfigForm(data.config);
        showToast('บันทึกการตั้งค่า meovv Arcade แล้ว', 'success');
      } else {
        showToast(data?.error || 'บันทึกไม่สำเร็จ', 'warn');
      }
    } catch {
      showToast('เชื่อมต่อไม่สำเร็จ', 'error');
    } finally {
      setSavingArcadeCfg(false);
    }
  };

  const handleCleanupGameCoupons = async () => {
    setCleaningGameCoupons(true);
    try {
      const res = await fetch('/api/admin/arcade/cleanup-coupons', {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (data?.ok) {
        if (Array.isArray(data.coupons)) setAdminCoupons(data.coupons);
        if (data.overview) setArcadeOverview(data.overview);
        showToast(`ล้างโค้ดเกมที่หมดอายุ/ใช้แล้ว ${data.deletedCount || 0} ใบเรียบร้อย`, 'success');
      } else {
        showToast(data?.error || 'ล้างโค้ดเกมไม่สำเร็จ', 'warn');
      }
    } catch {
      showToast('เชื่อมต่อไม่สำเร็จ', 'error');
    } finally {
      setCleaningGameCoupons(false);
    }
  };

  const handleDeleteArcadePlay = async (playId: number) => {
    try {
      const res = await fetch(`/api/admin/arcade/plays/${playId}`, {
        method: 'DELETE',
        headers: adminHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (data?.ok) {
        if (data.overview) setArcadeOverview(data.overview);
        showToast('ลบรายการคะแนนออกจากตารางอันดับแล้ว', 'success');
      }
    } catch {}
  };

  const handleBanArcadeUser = async () => {
    const uid = banUidInput.trim();
    if (!uid) return;
    try {
      const res = await fetch('/api/admin/arcade/bans', {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({ discordUserId: uid, reason: banReasonInput.trim() })
      });
      const data = await res.json();
      if (data?.ok) {
        if (data.overview) setArcadeOverview(data.overview);
        setBanUidInput('');
        setBanReasonInput('');
        showToast(`ระงับสิทธิ์รับรางวัลบัญชี ${uid} แล้ว`, 'success');
      } else {
        showToast(data?.error || 'ระงับบัญชีไม่สำเร็จ', 'warn');
      }
    } catch {}
  };

  const handleUnbanArcadeUser = async (uid: string) => {
    try {
      const res = await fetch(`/api/admin/arcade/bans/${encodeURIComponent(uid)}`, {
        method: 'DELETE',
        headers: adminHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (data?.ok) {
        if (data.overview) setArcadeOverview(data.overview);
        showToast(`ปลดระงับสิทธิ์บัญชี ${uid} แล้ว`, 'success');
      }
    } catch {}
  };

  const handleExportArcadeCsv = async () => {
    try {
      const res = await fetch('/api/admin/arcade/export-csv', {
        headers: adminHeaders(),
        credentials: 'include'
      });
      if (!res.ok) {
        showToast('ส่งออก CSV ไม่สำเร็จ', 'warn');
        return;
      }
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'meovv-arcade-plays.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('ส่งออกไฟล์ CSV ประวัติเกมแล้ว', 'success');
    } catch {
      showToast('เชื่อมต่อไม่สำเร็จ', 'error');
    }
  };

  const handleSaveEconomyConfig = async () => {
    setSavingEconomy(true);
    try {
      const res = await fetch('/api/admin/economy-config', {
        method: 'PUT',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify(economyForm)
      });
      const data = await res.json();
      if (data?.ok && data.config) {
        setEconomyForm(data.config);
        showToast('บันทึกเรตเช็คอินและค่าแนะนำเพื่อนแล้ว', 'success');
      } else {
        showToast(data?.error || 'บันทึกไม่สำเร็จ', 'warn');
      }
    } catch {
      showToast('เชื่อมต่อไม่สำเร็จ', 'error');
    } finally {
      setSavingEconomy(false);
    }
  };

  const handleSaveSeasonConfig = async () => {
    setSavingSeason(true);
    try {
      const res = await fetch('/api/admin/season-config', {
        method: 'PUT',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify(seasonForm)
      });
      const data = await res.json();
      if (data?.ok && data.config) {
        setSeasonForm(data.config);
        showToast('บันทึกของรางวัลซีซันประจำสัปดาห์แล้ว', 'success');
      } else {
        showToast(data?.error || 'บันทึกไม่สำเร็จ', 'warn');
      }
    } catch {
      showToast('เชื่อมต่อไม่สำเร็จ', 'error');
    } finally {
      setSavingSeason(false);
    }
  };

  const handleDeleteCoupon = async (code: string) => {
    try {
      const res = await fetch(`/api/admin/coupons/${encodeURIComponent(code)}`, {
        method: 'DELETE',
        headers: adminHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (data?.ok) {
        showToast(`ลบคูปอง ${code} แล้ว`, 'info');
        loadOwnerConsole();
      } else {
        showToast(data?.error || 'ลบคูปองไม่สำเร็จ', 'warn');
      }
    } catch {}
  };

  const handleSaveStockProduct = async () => {
    if (!stockForm.title.trim()) {
      showToast('ระบุชื่อสินค้าก่อนบันทึก', 'warn');
      return;
    }
    setSavingStock(true);
    try {
      const items = stockForm.itemsText
        .split('\n')
        .map(s => s.trim())
        .filter(Boolean);
      const flashNum = Number(stockForm.flashSalePrice);
      const payload = {
        id: stockForm.id.trim() || undefined,
        title: stockForm.title.trim(),
        category: stockForm.category,
        price: Number(stockForm.price) || 0,
        flashSalePrice: Number.isFinite(flashNum) && flashNum > 0 ? flashNum : 0,
        flashSaleEndsAt: stockForm.flashSaleEndsAt ? new Date(stockForm.flashSaleEndsAt).toISOString() : '',
        warrantyDays: Math.max(0, Math.floor(Number(stockForm.warrantyDays) || 0)),
        badge: stockForm.badge.trim(),
        description: stockForm.description.trim(),
        image: stockForm.image.trim(),
        roleId: stockForm.roleId.trim(),
        unlimited: stockForm.unlimited,
        items
      };
      const res = await fetch('/api/admin/stock', {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'บันทึกสินค้าไม่สำเร็จ', 'error');
        return;
      }
      setStockForm(EMPTY_STOCK_FORM);
      showToast(`บันทึกสินค้า "${data.product.title}" แล้ว`, 'success');
      loadOwnerConsole();
    } catch {
      showToast('บันทึกสินค้าไม่สำเร็จ', 'error');
    } finally {
      setSavingStock(false);
    }
  };

  const handleEditStockProduct = (p: StockProduct) => {
    const endsLocal = p.flashSaleEndsAt ? new Date(p.flashSaleEndsAt).toISOString().slice(0, 16) : '';
    setStockForm({
      id: p.id,
      title: p.title,
      category: p.category === 'service' ? 'service' : 'digital',
      price: String(p.price),
      flashSalePrice: p.flashSalePrice ? String(p.flashSalePrice) : '',
      flashSaleEndsAt: endsLocal,
      warrantyDays: String(p.warrantyDays ?? 0),
      badge: p.badge || '',
      description: p.description || '',
      image: p.image || '/banner/cosmos.png',
      roleId: p.roleId || '',
      unlimited: Boolean(p.unlimited),
      itemsText: Array.isArray(p.items) ? p.items.join('\n') : ''
    });
  };

  const handleDeleteStockProduct = async (id: string, title: string) => {
    try {
      const res = await fetch(`/api/admin/stock/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: adminHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        showToast(`ลบสินค้า "${title}" แล้ว`, 'info');
        if (stockForm.id === id) setStockForm(EMPTY_STOCK_FORM);
        loadOwnerConsole();
      } else {
        showToast(data?.error || 'ลบสินค้าไม่สำเร็จ', 'error');
      }
    } catch {}
  };

  const handleDownloadBackup = async () => {
    try {
      const res = await fetch('/api/admin/backup-db', {
        headers: adminHeaders(),
        credentials: 'include'
      });
      if (!res.ok) {
        showToast('ส่งออกไฟล์สำรองข้อมูลไม่สำเร็จ', 'error');
        return;
      }
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `meovv-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('ดาวน์โหลดไฟล์สำรองข้อมูลแล้ว', 'success');
    } catch {
      showToast('สำรองข้อมูลไม่สำเร็จ', 'error');
    }
  };

  const handleUploadBackupPreview = async (file: File | null) => {
    if (!file) return;
    try {
      const txt = await file.text();
      const snapshot = JSON.parse(txt);
      const res = await fetch('/api/admin/restore-db', {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({ snapshot, apply: false })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'ไฟล์สำรองไม่ถูกต้อง', 'error');
        return;
      }
      setBackupPreview({ snapshot, summary: data.summary });
    } catch {
      showToast('อ่านไฟล์สำรองข้อมูลไม่สำเร็จ', 'error');
    }
  };

  const handleApplyBackupRestore = async () => {
    if (!backupPreview) return;
    setRestoringBackup(true);
    try {
      const res = await fetch('/api/admin/restore-db', {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({ snapshot: backupPreview.snapshot, apply: true })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'กู้คืนข้อมูลไม่สำเร็จ', 'error');
        return;
      }
      setBackupPreview(null);
      showToast('กู้คืนข้อมูลจากไฟล์สำรองเรียบร้อยแล้ว!', 'success');
      loadOwnerConsole();
    } catch {
      showToast('กู้คืนข้อมูลไม่สำเร็จ', 'error');
    } finally {
      setRestoringBackup(false);
    }
  };

  const handleConfirmRefundOrder = async () => {
    if (!refundTargetOrder) return;
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(refundTargetOrder.ref)}/refund`, {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({ reason: refundReason.trim() || 'คืนเงินตามคำขอ' })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'คืนเงินเข้ากระเป๋าไม่สำเร็จ', 'error');
        return;
      }
      showToast(`คืนเงิน ฿${data.refundAmount} เข้ากระเป๋าลูกค้าแล้ว`, 'success');
      setRefundTargetOrder(null);
      await refreshWallet();
      setCustomerRefreshKey(k => k + 1);
      loadOwnerConsole();
    } catch {
      showToast('คืนเงินไม่สำเร็จ', 'error');
    }
  };

  const handleResolveClaim = async (claimId: number, action: 'approve_auto' | 'approve_manual' | 'reject') => {
    try {
      const res = await fetch(`/api/admin/warranty-claims/${claimId}/resolve`, {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          action: action === 'reject' ? 'reject' : 'approve',
          replacementKey: action === 'approve_manual' ? claimManualKey.trim() : '',
          adminNote: claimAdminNote.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'จัดการคำขอเคลมไม่สำเร็จ', 'error');
        return;
      }
      showToast(action === 'reject' ? 'ปฏิเสธคำขอเคลมแล้ว' : 'เปลี่ยนคีย์ทดแทนให้ลูกค้าแล้ว!', 'success');
      setResolvingClaim(null);
      setClaimManualKey('');
      setClaimAdminNote('');
      loadOwnerConsole();
    } catch {
      showToast('จัดการคำขอเคลมไม่สำเร็จ', 'error');
    }
  };

  const handleSaveStaffMember = async () => {
    const cleanId = staffIdInput.trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
      showToast('กรุณากรอก Discord User ID ให้ถูกต้อง (ตัวเลข 15–22 หลัก)', 'warn');
      return;
    }
    try {
      const res = await fetch('/api/admin/staff', {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          discordUserId: cleanId,
          displayName: staffNameInput.trim(),
          role: staffRoleInput,
          permissions: staffPermsInput
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'บันทึกสิทธิ์ทีมงานไม่สำเร็จ', 'error');
        return;
      }
      setStaffMembers(Array.isArray(data.staff) ? data.staff : []);
      setStaffIdInput('');
      setStaffNameInput('');
      showToast(`บันทึกสิทธิ์ทีมงาน ${data.member?.displayName || cleanId} แล้ว`, 'success');
      loadOwnerConsole();
    } catch {
      showToast('บันทึกสิทธิ์ทีมงานไม่สำเร็จ', 'error');
    }
  };

  const handleDeleteStaffMember = async (discordUserId: string) => {
    try {
      const res = await fetch(`/api/admin/staff/${encodeURIComponent(discordUserId)}`, {
        method: 'DELETE',
        headers: adminHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (data?.ok) {
        setStaffMembers(Array.isArray(data.staff) ? data.staff : []);
        showToast('ถอดสิทธิ์ทีมงานเรียบร้อย', 'info');
        loadOwnerConsole();
      }
    } catch {}
  };

  const handleCreateAutoReply = async () => {
    if (!selectedGuildId) return;
    if (!replyTrigger.trim() || !replyText.trim()) {
      showToast('กรุณากรอกคำทริกเกอร์และข้อความตอบกลับ', 'warn');
      return;
    }
    setSavingReply(true);
    try {
      const res = await fetch('/api/bot/guild-auto-replies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          guildId: selectedGuildId,
          triggerText: replyTrigger.trim(),
          matchMode: replyMode,
          responseText: replyText.trim(),
          useEmbed: replyUseEmbed
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'เพิ่มคำสั่งตอบกลับไม่สำเร็จ', 'warn');
        return;
      }
      setGuildAutoReplies(Array.isArray(data.autoReplies) ? data.autoReplies : []);
      setReplyTrigger('');
      setReplyText('');
      setReplyUseEmbed(false);
      showToast('เพิ่มคำสั่งตอบกลับอัตโนมัติแล้ว', 'success');
    } catch {
      showToast('เพิ่มคำสั่งตอบกลับไม่สำเร็จ', 'error');
    } finally {
      setSavingReply(false);
    }
  };

  const handleDeleteAutoReply = async (id: number) => {
    if (!selectedGuildId) return;
    try {
      const res = await fetch(
        `/api/bot/guild-auto-replies/${id}?guildId=${encodeURIComponent(selectedGuildId)}`,
        {
          method: 'DELETE',
          credentials: 'include'
        }
      );
      const data = await res.json();
      if (data?.ok) {
        setGuildAutoReplies(Array.isArray(data.autoReplies) ? data.autoReplies : []);
        showToast('ลบคำสั่งตอบกลับแล้ว', 'info');
      }
    } catch {}
  };

  const handleExportGuildOrdersCsv = () => {
    downloadCsvFile(
      `guild-orders-${selectedGuildId || 'server'}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['เลขออเดอร์', 'รายการยศ', 'ราคา', 'สถานะ', 'ผู้ซื้อ Discord', 'ช่องทางติดต่อ', 'ธนาคาร', 'อ้างอิงสลิป', 'วันที่'],
      guildOrders.map(o => [
        o.ref,
        o.title,
        o.price,
        o.status,
        o.discordUserId || '',
        o.contact || '',
        o.slipBank || '',
        o.slipRef || '',
        o.createdAt || ''
      ])
    );
    showToast('ส่งออกไฟล์ CSV คำสั่งซื้อยศแล้ว', 'success');
  };

  const handleSaveSiteConfig = async () => {
    setSavingSiteConfig(true);
    try {
      const res = await fetch('/api/admin/site-config', {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify(siteConfig)
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'บันทึกประกาศหน้าร้านไม่สำเร็จ', 'error');
        return;
      }
      if (data.config) setSiteConfig(data.config);
      showToast('อัปเดตประกาศและตั้งค่าหน้าร้านแล้ว', 'success');
      loadOwnerConsole();
    } catch {
      showToast('บันทึกประกาศหน้าร้านไม่สำเร็จ', 'error');
    } finally {
      setSavingSiteConfig(false);
    }
  };

  const handleAdjustCustomerWallet = async () => {
    const cleanId = walletAdjustUserId.trim();
    const delta = Number(walletAdjustDelta);
    if (!/^\d{15,22}$/.test(cleanId)) {
      showToast('กรุณาเลือกลูกค้าจากรายชื่อค้นหาก่อนปรับยอด', 'warn');
      return;
    }
    if (!Number.isFinite(delta) || delta === 0) {
      showToast('กรุณาระบุจำนวนเงินที่ต้องการปรับ (ไม่เท่ากับ 0)', 'warn');
      return;
    }
    setSavingWalletAdjust(true);
    try {
      const res = await fetch('/api/bot/users/balance', {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          userId: cleanId,
          delta,
          reason: walletAdjustReason.trim() || 'แอดมินปรับยอดเครดิต'
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'ปรับยอด Wallet ไม่สำเร็จ', 'error');
        return;
      }
      const label = walletAdjustUserLabel || `ลูกค้า #${cleanId.slice(-4)}`;
      const nextBalance = Number(data.balance ?? 0);
      const prevBalance = Number(data.previous ?? (nextBalance - delta));
      setWalletAdjustResult({ label, previous: prevBalance, balance: nextBalance, delta });
      showToast(`ปรับยอด Wallet ของ ${label} เป็น ฿${nextBalance.toLocaleString('th-TH')} แล้ว`, 'success');
      setWalletAdjustUserId('');
      setWalletAdjustUserLabel('');
      await refreshWallet();
      setCustomerRefreshKey(k => k + 1);
      loadOwnerConsole();
    } catch {
      showToast('ปรับยอด Wallet ไม่สำเร็จ', 'error');
    } finally {
      setSavingWalletAdjust(false);
    }
  };

  const filteredAdminOrders = adminOrders.filter(o => {
    if (adminOrderFilter === 'pending_review' && o.status !== 'pending_review') return false;
    if (adminOrderFilter === 'service' && o.category !== 'service') return false;
    if (adminOrderFilter === 'delivered' && o.status !== 'delivered') return false;
    const q = adminOrderQuery.trim().toLowerCase();
    if (!q) return true;
    return [o.ref, o.title, o.contact, o.discordUserId, o.slipRef, o.giftDiscordId]
      .filter(Boolean)
      .some(val => String(val).toLowerCase().includes(q));
  });

  const handleExportAdminOrdersCsv = () => {
    downloadCsvFile(
      `orders-${new Date().toISOString().slice(0, 10)}.csv`,
      ['เลขออเดอร์', 'รายการ', 'หมวด', 'ราคา', 'ชำระจริง', 'สถานะ', 'สถานะบริการ', 'Discord ID', 'ติดต่อ', 'วันที่'],
      filteredAdminOrders.map(o => [
        o.ref,
        o.title,
        o.category || 'digital',
        o.fullPrice || o.price,
        o.paidAmount || o.price,
        o.status,
        o.serviceStatus || '',
        o.discordUserId || '',
        o.contact || '',
        o.createdAt || ''
      ])
    );
    showToast(`ส่งออกไฟล์ CSV ${filteredAdminOrders.length} ออเดอร์แล้ว`, 'success');
  };

  const handleExportAuditLogsCsv = () => {
    downloadCsvFile(
      `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      ['เวลา', 'ผู้ดำเนินการ', 'บทบาท', 'การกระทำ', 'เป้าหมาย', 'สรุป'],
      auditLogs.map(lg => [lg.createdAt, lg.actorTag, lg.actorRole, lg.action, lg.targetId, lg.summary])
    );
    showToast('ส่งออกไฟล์ CSV Audit Logs แล้ว', 'success');
  };

  // Setup wizard steps completion flags for guild tab
  const stepBotReady = Boolean(selectedGuild?.botPresent && permStatus?.ready);
  const stepWalletReady = Boolean(settings.walletPhone);
  const stepShopReady = settings.roleShopItems.length > 0 || Boolean(settings.welcomeEnabled);

  const maxDailyRevenue = Math.max(
    1,
    ...(analytics?.dailySeries || []).map(d => Number(d.revenue || 0))
  );

  return (
    <div className="max-w-6xl mx-auto px-4 pt-5 md:pt-8 pb-28 md:pb-16 space-y-6">
      <section className="glass-panel rounded-[28px] p-5 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white [text-wrap:balance]">
            จัดการบอทและร้านขายยศประจำเซิร์ฟ
          </h1>
          <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
            เชิญบอทเข้าเซิร์ฟ ทดลองคำสั่ง ตั้งชื่อเล่นบอท สีบทบาท เบอร์รับเงิน และสร้างลิงก์หน้าร้านขายยศแยกเฉพาะเซิร์ฟของคุณ
          </p>
        </div>

        <div className="tactile-group self-start lg:self-auto">
          <button
            type="button"
            data-active={subTab === 'guild'}
            onClick={() => setSubTab('guild')}
            className="tactile-btn px-4 py-2 text-xs font-bold"
          >
            ตั้งค่าเฉพาะเซิร์ฟ
          </button>
          <button
            type="button"
            data-active={subTab === 'invite'}
            onClick={() => setSubTab('invite')}
            className="tactile-btn px-4 py-2 text-xs font-bold"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>เชิญบอทและคำสั่ง</span>
          </button>
          {showOwnerTab && (
            <button
              type="button"
              data-active={subTab === 'owner'}
              onClick={() => setSubTab('owner')}
              className="tactile-btn px-4 py-2 text-xs font-bold"
            >
              <Lock className="w-3 h-3" />
              <span>หลังบ้านร้าน</span>
            </button>
          )}
        </div>
      </section>

      {subTab === 'invite' ? (
        <InvitePage embedded />
      ) : subTab === 'guild' ? (
        !auth?.authenticated ? (
          <div className="glass-panel rounded-[26px] p-6 sm:p-10 text-center space-y-4">
            <h2 className="text-lg font-extrabold text-white">เข้าสู่ระบบ Discord เพื่อตั้งค่าบอทในเซิร์ฟของคุณ</h2>
            <p className="text-xs sm:text-sm text-zinc-300 max-w-md mx-auto leading-relaxed">
              บัญชีที่มีสิทธิ์ Admin / Manage Server ของเซิร์ฟไหน สามารถปรับชื่อเล่นบอท สียศ เบอร์รับเงิน และเปิดหน้าร้านขายยศของเซิร์ฟนั้นได้ทันที
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => openAuthModal()}
                className="px-6 py-3 rounded-full bg-[#5865F2] hover:bg-[#4752c4] text-white text-xs font-bold cursor-pointer shadow-[0_0_24px_rgba(88,101,242,0.32)]"
              >
                เข้าสู่ระบบด้วย Discord
              </button>
              <button
                type="button"
                onClick={() => setSubTab('invite')}
                className="btn-glass px-5 py-3 rounded-full text-xs font-semibold cursor-pointer"
              >
                เชิญบอท / ดูคำสั่งทั้งหมด
              </button>
            </div>
          </div>
        ) : (auth.managedGuilds || []).length === 0 ? (
          <div className="glass-panel rounded-[26px] p-6 sm:p-10 text-center space-y-4">
            <h2 className="text-lg font-extrabold text-white">บัญชีนี้ยังไม่มีเซิร์ฟเวอร์ที่มีสิทธิ์ตั้งค่าบอท</h2>
            <p className="text-xs sm:text-sm text-zinc-300 max-w-md mx-auto leading-relaxed">
              ต้องเป็นบัญชีที่มีสิทธิ์ <strong className="text-white">Administrator</strong> หรือ{' '}
              <strong className="text-white">Manage Server</strong> ในเซิร์ฟเวอร์ Discord อย่างน้อย 1 แห่ง จึงจะปรับตั้งค่าบอทและร้านขายยศประจำเซิร์ฟได้
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setSubTab('invite')}
                className="btn-glow-white px-6 py-2.5 rounded-full text-xs font-extrabold cursor-pointer"
              >
                เชิญบอท / ดูคำสั่งทั้งหมด
              </button>
              <button
                type="button"
                onClick={() => openAuthModal('สลับไปบัญชี Discord ที่มีสิทธิ์จัดการเซิร์ฟเวอร์')}
                className="btn-glass px-5 py-2.5 rounded-full text-xs font-semibold cursor-pointer"
              >
                สลับบัญชี Discord
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Server Selector Bar + Permission Check */}
            <div className="glass-panel rounded-[26px] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <label className="block text-[11px] text-zinc-400 mb-1.5">เลือกเซิร์ฟเวอร์ที่ต้องการตั้งค่า</label>
                  <select
                    value={selectedGuildId}
                    onChange={e => setSelectedGuildId(e.target.value)}
                    className="glass-input w-full sm:max-w-sm rounded-full px-4 py-2.5 text-xs font-semibold"
                  >
                    {(auth.managedGuilds || []).map(g => (
                      <option key={g.id} value={g.id}>
                        {g.name} {g.botPresent ? '· บอทพร้อมใช้งาน' : '· ยังไม่มีบอทในเซิร์ฟ'}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedGuild && !selectedGuild.botPresent && (
                    <button
                      type="button"
                      onClick={() => startDiscordOAuth('bot', selectedGuild.id)}
                      className="px-4 py-2.5 rounded-full bg-[#5865F2] hover:bg-[#4752c4] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Bot className="w-3.5 h-3.5" />
                      <span>เชิญบอทเข้าเซิร์ฟนี้</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingGuild}
                    onClick={handleSaveGuildSettings}
                    className="btn-glow-white px-6 py-2.5 rounded-full text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    <span>{savingGuild ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่าเซิร์ฟนี้'}</span>
                  </button>
                </div>
              </div>

              {/* 3-Step Setup Wizard & Permission Status */}
              <div className="pt-3 border-t border-white/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-4 text-zinc-300">
                  <span className={`inline-flex items-center gap-1.5 ${stepBotReady ? 'text-emerald-300 font-semibold' : ''}`}>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>1. เชิญบอทและตรวจสิทธิ์</span>
                  </span>
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <span className={`inline-flex items-center gap-1.5 ${stepWalletReady ? 'text-emerald-300 font-semibold' : ''}`}>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>2. ระบุเบอร์รับเงิน</span>
                  </span>
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <span className={`inline-flex items-center gap-1.5 ${stepShopReady ? 'text-emerald-300 font-semibold' : ''}`}>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>3. เปิดขายยศ / ต้อนรับ</span>
                  </span>
                </div>

                {selectedGuildId && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyGuildShopLink}
                      className="btn-glass px-3.5 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>คัดลอกลิงก์ร้านขายยศ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openGuildShop(selectedGuildId)}
                      className="btn-glass px-3.5 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 text-white cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>เปิดดูหน้าร้านยศ</span>
                    </button>
                  </div>
                )}
              </div>

              {permStatus && permStatus.warnings.length > 0 && (
                <div className="rounded-2xl bg-amber-500/10 border border-amber-400/25 px-4 py-2.5 text-xs text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{permStatus.warnings[0]}</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Identity + Wallet Phone */}
              <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-4">
                <h2 className="text-sm font-bold text-white">ชื่อบอท สียศ และเบอร์รับเงินประจำเซิร์ฟ</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-300 mb-1.5">ชื่อเล่นบอทในเซิร์ฟนี้</label>
                    <input
                      type="text"
                      value={settings.botNickname}
                      onChange={e => setSettings(prev => ({ ...prev, botNickname: e.target.value }))}
                      placeholder="เช่น น้องร้านแมว"
                      className="glass-input w-full rounded-full px-4 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-300 mb-1.5">สียศบอท (meovv Theme)</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={settings.botRoleColor || '#e12d84'}
                        onChange={e => setSettings(prev => ({ ...prev, botRoleColor: e.target.value }))}
                        className="w-9 h-9 rounded-full bg-transparent border border-white/15 cursor-pointer shrink-0"
                      />
                      <input
                        type="text"
                        value={settings.botRoleColor}
                        onChange={e => setSettings(prev => ({ ...prev, botRoleColor: e.target.value }))}
                        placeholder="#e12d84"
                        className="glass-input flex-1 min-w-0 rounded-full px-4 py-2 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-300 mb-1.5">เบอร์ TrueMoney รับเงิน (แยกต่อเซิร์ฟ)</label>
                    <input
                      type="tel"
                      value={settings.walletPhone}
                      onChange={e => setSettings(prev => ({ ...prev, walletPhone: e.target.value }))}
                      placeholder="09xxxxxxxx"
                      className="glass-input w-full rounded-full px-4 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-300 mb-1.5">ห้องแจ้งเตือนสลิป/อั่งเปา</label>
                    <select
                      value={settings.paymentLogChannelId}
                      onChange={e => setSettings(prev => ({ ...prev, paymentLogChannelId: e.target.value }))}
                      className="glass-input w-full rounded-full px-4 py-2 text-xs"
                    >
                      <option value="">-- ไม่ระบุ --</option>
                      {resources.textChannels.map(c => (
                        <option key={c.id} value={c.id}>
                          # {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="pt-4 border-t border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-white">รายการยศที่เปิดขาย (/role_shop)</h3>
                    <button
                      type="button"
                      onClick={addRoleShopItem}
                      className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>เพิ่มยศที่ขาย</span>
                    </button>
                  </div>

                  {settings.roleShopItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-2xl bg-white/[0.03] border border-white/[0.09] space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={item.title}
                          onChange={e =>
                            setSettings(prev => ({
                              ...prev,
                              roleShopItems: prev.roleShopItems.map((x, i) =>
                                i === idx ? { ...x, title: e.target.value } : x
                              )
                            }))
                          }
                          placeholder="ชื่อยศที่ขาย"
                          className="glass-input flex-1 min-w-0 rounded-full px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setSettings(prev => ({
                              ...prev,
                              roleShopItems: prev.roleShopItems.filter((_, i) => i !== idx)
                            }))
                          }
                          aria-label="ลบยศ"
                          className="w-8 h-8 rounded-full text-rose-400 hover:bg-rose-500/15 flex justify-center items-center shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="number"
                          value={item.price}
                          onChange={e =>
                            setSettings(prev => ({
                              ...prev,
                              roleShopItems: prev.roleShopItems.map((x, i) =>
                                i === idx ? { ...x, price: Number(e.target.value) || 0 } : x
                              )
                            }))
                          }
                          placeholder="ราคา (฿)"
                          className="glass-input rounded-full px-3 py-1.5 text-xs font-mono"
                        />
                        <select
                          value={item.roleId}
                          onChange={e =>
                            setSettings(prev => ({
                              ...prev,
                              roleShopItems: prev.roleShopItems.map((x, i) =>
                                i === idx ? { ...x, roleId: e.target.value } : x
                              )
                            }))
                          }
                          className="glass-input rounded-full px-2.5 py-1.5 text-[11px]"
                        >
                          <option value="">เลือกยศ</option>
                          {resources.roles.map(r => (
                            <option key={r.id} value={r.id} disabled={Boolean(r.dangerous)}>
                              @{r.name}{r.dangerous ? ' ⛔ สิทธิ์ผู้ดูแล ห้ามแจก/ขาย' : ''}
                            </option>
                          ))}
                        </select>
                        <select
                          value={String(Number(item.durationDays || 0))}
                          onChange={e =>
                            setSettings(prev => ({
                              ...prev,
                              roleShopItems: prev.roleShopItems.map((x, i) =>
                                i === idx ? { ...x, durationDays: Number(e.target.value) || 0 } : x
                              )
                            }))
                          }
                          aria-label="ระยะเวลายศ"
                          className="glass-input rounded-full px-2.5 py-1.5 text-[11px]"
                        >
                          <option value="0">ถาวร (ตลอดชีพ)</option>
                          <option value="7">อายุ 7 วัน</option>
                          <option value="15">อายุ 15 วัน</option>
                          <option value="30">อายุ 30 วัน</option>
                          <option value="90">อายุ 90 วัน</option>
                        </select>
                      </div>
                    </div>
                  ))}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-zinc-400">แจ้งเตือน DM ก่อนยศหมดอายุ (วัน)</span>
                    <select
                      value={String(settings.renewalReminderDays ?? 3)}
                      onChange={e =>
                        setSettings(prev => ({ ...prev, renewalReminderDays: Number(e.target.value) || 0 }))
                      }
                      aria-label="วันแจ้งเตือนต่ออายุยศ"
                      className="glass-input rounded-full px-3 py-1 text-[11px]"
                    >
                      <option value="0">ปิดแจ้งเตือน</option>
                      <option value="1">1 วันก่อนหมดอายุ</option>
                      <option value="3">3 วันก่อนหมดอายุ</option>
                      <option value="7">7 วันก่อนหมดอายุ</option>
                    </select>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={rolePanelChannelId}
                      onChange={e => setRolePanelChannelId(e.target.value)}
                      className="glass-input flex-1 rounded-full px-4 py-2 text-xs"
                    >
                      <option value="">เลือกห้องส่งแผงขายยศ...</option>
                      {resources.textChannels.map(c => (
                        <option key={c.id} value={c.id}>
                          # {c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleSendRoleShopPanel}
                      className="btn-glass px-4 py-2 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>ส่งแผงขายยศ</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Welcome & Tickets */}
              <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">ข้อความต้อนรับและห้อง Ticket</h2>
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.welcomeEnabled}
                      onChange={e => setSettings(prev => ({ ...prev, welcomeEnabled: e.target.checked }))}
                    />
                    <span>เปิดต้อนรับ</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-300 mb-1.5">ห้องต้อนรับ</label>
                    <select
                      value={settings.welcomeChannelId}
                      onChange={e => setSettings(prev => ({ ...prev, welcomeChannelId: e.target.value }))}
                      className="glass-input w-full rounded-full px-4 py-2 text-xs"
                    >
                      <option value="">-- เลือกห้อง --</option>
                      {resources.textChannels.map(c => (
                        <option key={c.id} value={c.id}>
                          # {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-300 mb-1.5">ยศแจกสมาชิกใหม่</label>
                    <select
                      value={settings.autoRoleId}
                      onChange={e => setSettings(prev => ({ ...prev, autoRoleId: e.target.value }))}
                      className="glass-input w-full rounded-full px-4 py-2 text-xs"
                    >
                      <option value="">-- ไม่แจก --</option>
                      {resources.roles.map(r => (
                        <option key={r.id} value={r.id} disabled={Boolean(r.dangerous)}>
                              @{r.name}{r.dangerous ? ' ⛔ สิทธิ์ผู้ดูแล ห้ามแจก/ขาย' : ''}
                            </option>
                      ))}
                    </select>
                  </div>
                </div>

                <input
                  type="text"
                  value={settings.welcomeTitle}
                  onChange={e => setSettings(prev => ({ ...prev, welcomeTitle: e.target.value }))}
                  placeholder="หัวข้อการ์ดต้อนรับ"
                  className="glass-input w-full rounded-full px-4 py-2 text-xs"
                />

                <textarea
                  rows={2}
                  value={settings.welcomeMessage}
                  onChange={e => setSettings(prev => ({ ...prev, welcomeMessage: e.target.value }))}
                  placeholder="ใช้ {user}, {server}, {memberCount}"
                  className="glass-input w-full rounded-2xl px-4 py-2.5 text-xs"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={settings.welcomeImage}
                    onChange={e => setSettings(prev => ({ ...prev, welcomeImage: e.target.value }))}
                    placeholder="ลิงก์รูปแบนเนอร์ต้อนรับ (หรืออัปโหลดด้านข้าง)"
                    className="glass-input flex-1 min-w-[180px] rounded-full px-4 py-2 text-xs font-mono"
                  />
                  <label className="btn-glass px-3.5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingWelcome ? 'กำลังอัปโหลด...' : 'อัปโหลดรูป'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={e => {
                        handleUploadWelcomeImg(e.target.files?.[0] || null);
                        e.currentTarget.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleTestWelcome}
                    className="btn-glass px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
                  >
                    ทดสอบส่งการ์ดต้อนรับ
                  </button>
                </div>

                <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Ticket className="w-3.5 h-3.5 text-amber-300" />
                    <span>Ticket และบันทึกแชท ({tickets.filter(t => t.status === 'open').length} เปิดอยู่)</span>
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-300 mb-1.5">
                      ยศทีมงาน (Staff) ที่เห็นห้อง Ticket
                    </label>
                    <select
                      value={settings.staffRoleId}
                      onChange={e => setSettings(prev => ({ ...prev, staffRoleId: e.target.value }))}
                      className="glass-input w-full rounded-full px-4 py-2 text-xs"
                    >
                      <option value="">-- อัตโนมัติ (หายศ Staff/Mod ให้เอง) --</option>
                      {resources.roles.map(r => (
                        <option key={r.id} value={r.id}>
                          @{r.name}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-zinc-400 mt-1">
                      ยศนี้จะเห็นและตอบในห้อง Ticket ได้ทุกห้อง กดบันทึกการตั้งค่าด้านบนเพื่อใช้งาน
                    </p>
                  </div>
                  {tickets.length === 0 ? (
                    <p className="text-xs text-zinc-400">ยังไม่มี Ticket ในเซิร์ฟเวอร์นี้</p>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {tickets.slice(0, 12).map(t => (
                        <div
                          key={t.channelId}
                          className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-white/[0.04] text-xs"
                        >
                          <div className="min-w-0 pr-2">
                            <div className="text-white font-semibold truncate">{t.openerTag || t.channelId}</div>
                            <div className="text-[11px] text-zinc-400 truncate">
                              {t.topic} · {t.status}
                              {t.closedBy ? ` · ปิดโดย ${t.closedBy}` : ''}
                              {t.messageCount ? ` · ${t.messageCount} ข้อความ` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {t.status !== 'open' && (
                              <button
                                type="button"
                                onClick={() => handleOpenTranscript(t.channelId)}
                                className="btn-glass px-2.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <FileText className="w-3 h-3" />
                                <span>บันทึกแชท</span>
                              </button>
                            )}
                            {t.status === 'open' && (
                              <button
                                type="button"
                                onClick={() => handleCloseTicket(t.channelId)}
                                className="px-3 py-1 rounded-full bg-rose-500/20 text-rose-200 hover:bg-rose-500/30 text-[11px] font-semibold cursor-pointer"
                              >
                                ปิด & ลบห้อง
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Guild Analytics Summary */}
            {guildAnalytics && (
              <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-rose-300" />
                    <span>สถิติร้านค้าและกิจกรรมประจำเซิร์ฟ</span>
                  </h2>
                  <span className="text-[11px] text-zinc-400 font-mono">
                    อัปเดตล่าสุด
                  </span>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10">
                    <div className="text-[11px] text-zinc-400">รายได้ร้านยศ</div>
                    <div className="text-xl font-extrabold font-mono tabular-nums text-white mt-0.5">
                      ฿{Number(guildAnalytics.revenue || 0).toLocaleString('th-TH')}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10">
                    <div className="text-[11px] text-zinc-400">ออเดอร์ยศที่สำเร็จ</div>
                    <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-300 mt-0.5">
                      {guildAnalytics.paidOrders}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10">
                    <div className="text-[11px] text-zinc-400">ยศชั่วคราวใช้งานอยู่</div>
                    <div className="text-xl font-extrabold font-mono tabular-nums text-sky-300 mt-0.5">
                      {guildAnalytics.activeGrants}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10">
                    <div className="text-[11px] text-zinc-400">ตั๋วบริการ (เปิด/ปิดแล้ว)</div>
                    <div className="text-xl font-extrabold font-mono tabular-nums text-white mt-0.5">
                      {guildAnalytics.openTickets} / {guildAnalytics.closedTickets}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Auto-Mod, Anti-Raid & XP Leveling + Invite Tracker */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Shield className="w-4 h-4 text-emerald-300" />
                    <span>Auto-Mod & ป้องกัน Raid</span>
                  </h2>
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.automod?.enabled)}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          automod: { ...(prev.automod || DEFAULT_AUTOMOD), enabled: e.target.checked }
                        }))
                      }
                    />
                    <span>เปิดใช้งาน</span>
                  </label>
                </div>

                <div className="flex flex-wrap gap-4 text-xs text-zinc-200">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.automod?.antiInvite)}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          automod: { ...(prev.automod || DEFAULT_AUTOMOD), antiInvite: e.target.checked }
                        }))
                      }
                    />
                    <span>บล็อกลิงก์เชิญ Discord อื่น</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.automod?.antiSpam)}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          automod: { ...(prev.automod || DEFAULT_AUTOMOD), antiSpam: e.target.checked }
                        }))
                      }
                    />
                    <span>กันสแปมแชทรัว</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.automod?.antiRaid)}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          automod: { ...(prev.automod || DEFAULT_AUTOMOD), antiRaid: e.target.checked }
                        }))
                      }
                    />
                    <span>กันบัญชีใหม่ (Anti-Raid)</span>
                  </label>
                </div>

                <div>
                  <label className="block text-xs text-zinc-300 mb-1.5">คำต้องห้าม (คั่นด้วยเครื่องหมายจุลภาค , )</label>
                  <input
                    type="text"
                    value={(settings.automod?.blockedWords || []).join(', ')}
                    onChange={e =>
                      setSettings(prev => ({
                        ...prev,
                        automod: {
                          ...(prev.automod || DEFAULT_AUTOMOD),
                          blockedWords: e.target.value
                            .split(',')
                            .map(w => w.trim())
                            .filter(Boolean)
                        }
                      }))
                    }
                    placeholder="เช่น scam, แฮก, พนัน"
                    className="glass-input w-full rounded-full px-4 py-2 text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">อายุบัญชีขั้นต่ำ (วัน)</label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={settings.automod?.minAccountAgeDays ?? 7}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          automod: {
                            ...(prev.automod || DEFAULT_AUTOMOD),
                            minAccountAgeDays: Math.max(1, Number(e.target.value) || 7)
                          }
                        }))
                      }
                      className="glass-input w-full rounded-full px-3.5 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">เมื่อพบ Raid</label>
                    <select
                      value={settings.automod?.antiRaidAction || 'log'}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          automod: {
                            ...(prev.automod || DEFAULT_AUTOMOD),
                            antiRaidAction: e.target.value === 'kick' ? 'kick' : 'log'
                          }
                        }))
                      }
                      className="glass-input w-full rounded-full px-3 py-2 text-xs"
                    >
                      <option value="log">แจ้งเตือน Log อย่างเดียว</option>
                      <option value="kick">เตะออกอัตโนมัติ (Kick)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">ห้องแจ้งเตือน Mod</label>
                    <select
                      value={settings.automod?.logChannelId || ''}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          automod: { ...(prev.automod || DEFAULT_AUTOMOD), logChannelId: e.target.value }
                        }))
                      }
                      className="glass-input w-full rounded-full px-3 py-2 text-xs"
                    >
                      <option value="">-- ไม่ระบุ --</option>
                      {resources.textChannels.map(c => (
                        <option key={c.id} value={c.id}>
                          # {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Award className="w-4 h-4 text-amber-300" />
                    <span>ระบบเลเวล XP & ยศรางวัล</span>
                  </h2>
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.leveling?.enabled)}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          leveling: { ...(prev.leveling || DEFAULT_LEVELING), enabled: e.target.checked }
                        }))
                      }
                    />
                    <span>เปิดสะสม XP</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">XP ต่อข้อความ</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={settings.leveling?.xpPerMessage ?? 15}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          leveling: {
                            ...(prev.leveling || DEFAULT_LEVELING),
                            xpPerMessage: Math.max(1, Number(e.target.value) || 15)
                          }
                        }))
                      }
                      className="glass-input w-full rounded-full px-3.5 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">คูลดาวน์ (วินาที)</label>
                    <input
                      type="number"
                      min={5}
                      max={300}
                      value={settings.leveling?.cooldownSec ?? 45}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          leveling: {
                            ...(prev.leveling || DEFAULT_LEVELING),
                            cooldownSec: Math.max(5, Number(e.target.value) || 45)
                          }
                        }))
                      }
                      className="glass-input w-full rounded-full px-3.5 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">ห้องประกาศอัปเลเวล</label>
                    <select
                      value={settings.leveling?.announceChannelId || ''}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          leveling: { ...(prev.leveling || DEFAULT_LEVELING), announceChannelId: e.target.value }
                        }))
                      }
                      className="glass-input w-full rounded-full px-3 py-2 text-xs"
                    >
                      <option value="">ห้องที่คุยล่าสุด</option>
                      {resources.textChannels.map(c => (
                        <option key={c.id} value={c.id}>
                          # {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Level Role Rewards */}
                <div className="space-y-2 pt-2 border-t border-white/[0.08]">
                  <div className="text-[11px] text-zinc-300 font-semibold">แจกยศอัตโนมัติเมื่อถึงเลเวล</div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="number"
                      min={1}
                      max={200}
                      value={newRewardLevel}
                      onChange={e => setNewRewardLevel(e.target.value)}
                      placeholder="Lv."
                      className="glass-input w-20 rounded-full px-3 py-1.5 text-xs font-mono"
                    />
                    <select
                      value={newRewardRoleId}
                      onChange={e => setNewRewardRoleId(e.target.value)}
                      className="glass-input flex-1 min-w-[140px] rounded-full px-3 py-1.5 text-xs"
                    >
                      <option value="">-- เลือกยศรางวัล --</option>
                      {resources.roles.map(r => (
                        <option key={r.id} value={r.id} disabled={Boolean(r.dangerous)}>
                              @{r.name}{r.dangerous ? ' ⛔ สิทธิ์ผู้ดูแล ห้ามแจก/ขาย' : ''}
                            </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const lvl = Math.max(1, Math.floor(Number(newRewardLevel) || 5));
                        if (!newRewardRoleId) return;
                        setSettings(prev => {
                          const cur = prev.leveling || DEFAULT_LEVELING;
                          const filtered = cur.roleRewards.filter(x => x.level !== lvl);
                          return {
                            ...prev,
                            leveling: {
                              ...cur,
                              roleRewards: [...filtered, { level: lvl, roleId: newRewardRoleId }].sort(
                                (a, b) => a.level - b.level
                              )
                            }
                          };
                        });
                      }}
                      className="btn-glass px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                    >
                      + เพิ่มรางวัล
                    </button>
                  </div>
                  {(settings.leveling?.roleRewards || []).length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(settings.leveling?.roleRewards || []).map(rw => {
                        const roleName = resources.roles.find(r => r.id === rw.roleId)?.name || rw.roleId;
                        return (
                          <div
                            key={rw.level}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.06] border border-white/12 text-[11px]"
                          >
                            <span className="font-mono font-bold text-amber-300">Lv.{rw.level}</span>
                            <span className="text-white">@{roleName}</span>
                            <button
                              type="button"
                              aria-label={`ลบรางวัลเลเวล ${rw.level}`}
                              onClick={() =>
                                setSettings(prev => ({
                                  ...prev,
                                  leveling: {
                                    ...(prev.leveling || DEFAULT_LEVELING),
                                    roleRewards: (prev.leveling?.roleRewards || []).filter(x => x.level !== rw.level)
                                  }
                                }))
                              }
                              className="text-zinc-400 hover:text-rose-300 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* XP & Invite Leaderboards */}
                <div className="pt-2 border-t border-white/[0.08] space-y-2.5">
                  <div className="tactile-group">
                    <button
                      type="button"
                      data-active={guildBoardView === 'xp'}
                      onClick={() => setGuildBoardView('xp')}
                      className="tactile-btn px-3 py-1 text-[11px] font-bold"
                    >
                      อันดับ XP ({guildXp.length})
                    </button>
                    <button
                      type="button"
                      data-active={guildBoardView === 'invites'}
                      onClick={() => setGuildBoardView('invites')}
                      className="tactile-btn px-3 py-1 text-[11px] font-bold"
                    >
                      อันดับเชิญเพื่อน ({guildInvites.length})
                    </button>
                  </div>

                  {guildBoardView === 'xp' ? (
                    guildXp.length === 0 ? (
                      <p className="text-xs text-zinc-400">ยังไม่มีสถิติ XP ในเซิร์ฟเวอร์นี้</p>
                    ) : (
                      <div className="space-y-1 max-h-36 overflow-y-auto">
                        {guildXp.slice(0, 8).map(u => (
                          <div
                            key={u.discordUserId}
                            className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-white/[0.04] text-[11px]"
                          >
                            <span className="text-white truncate">
                              #{u.rank} {u.username}
                            </span>
                            <span className="font-mono text-amber-300 shrink-0">
                              Lv.{u.level} · {u.xp} XP
                            </span>
                          </div>
                        ))}
                      </div>
                    )
                  ) : guildInvites.length === 0 ? (
                    <p className="text-xs text-zinc-400">ยังไม่มีสถิติ Invite Tracker</p>
                  ) : (
                    <div className="space-y-1 max-h-36 overflow-y-auto">
                      {guildInvites.slice(0, 8).map(inv => (
                        <div
                          key={inv.inviterId}
                          className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-white/[0.04] text-[11px]"
                        >
                          <span className="text-white truncate">
                            #{inv.rank} {inv.inviterTag}
                          </span>
                          <span className="font-mono text-emerald-300 shrink-0">
                            {inv.realJoins} คน (รวม {inv.totalJoins} / ออก {inv.fakeLeaves})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Guild Role Shop Orders Verification Panel */}
            <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-amber-300" />
                    <span>คำสั่งซื้อยศประจำเซิร์ฟ ({guildOrders.length})</span>
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    ตรวจสอบหลักฐานการโอนเงินของลูกค้าในเซิร์ฟนี้ แล้วกดอนุมัติเพื่อมอบยศให้อัตโนมัติ
                  </p>
                </div>
                {guildOrders.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportGuildOrdersCsv}
                    className="btn-glass px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ส่งออก CSV</span>
                  </button>
                )}
              </div>

              {guildOrders.length === 0 ? (
                <p className="text-xs text-zinc-400">ยังไม่มีคำสั่งซื้อยศในเซิร์ฟเวอร์นี้</p>
              ) : (
                <div className="space-y-2.5">
                  {guildOrders.map(o => {
                    const st = ORDER_STATUS_THAI[o.status] || { label: o.status, cls: 'text-zinc-300' };
                    return (
                      <div
                        key={o.ref}
                        className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          {o.slipImageUrl && (
                            <button
                              type="button"
                              onClick={() => setSlipPreviewUrl(o.slipImageUrl || '')}
                              aria-label={`ดูสลิป ${o.ref}`}
                              className="w-12 h-12 rounded-xl overflow-hidden border border-white/20 bg-black/50 shrink-0 cursor-pointer hover:opacity-90"
                            >
                              <img
                                src={o.slipImageUrl}
                                alt={`สลิป ${o.ref}`}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          )}
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-white">{o.ref}</span>
                              <span className={st.cls}>{st.label}</span>
                              <span className="font-mono tabular-nums text-white font-semibold">฿{o.price}</span>
                            </div>
                            <div className="text-zinc-200 truncate">{o.title}</div>
                            <div className="text-[11px] text-zinc-400 truncate">
                              ผู้ซื้อ: {o.contact || o.discordUserId || '-'}
                              {o.slipBank ? ` · ${o.slipBank}` : ''}
                              {o.slipRef ? ` · อ้างอิง ${o.slipRef}` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {o.slipImageUrl && (
                            <button
                              type="button"
                              onClick={() => setSlipPreviewUrl(o.slipImageUrl || '')}
                              className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>ดูรูปสลิป</span>
                            </button>
                          )}
                          {o.status !== 'delivered' && o.status !== 'cancelled' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleGuildOrderStatus(o.ref, 'delivered')}
                                className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold cursor-pointer ${
                                  o.status === 'pending_review'
                                    ? 'bg-amber-400 text-zinc-950'
                                    : 'bg-emerald-500/20 text-emerald-200'
                                }`}
                              >
                                อนุมัติและมอบยศ
                              </button>
                              <button
                                type="button"
                                onClick={() => handleGuildOrderStatus(o.ref, 'cancelled')}
                                className="px-3 py-1.5 rounded-full bg-rose-500/20 text-rose-200 text-[11px] font-semibold cursor-pointer"
                              >
                                ยกเลิก
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            {/* Guild Coupons & Expiring Role Grants */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-3">
                <div>
                  <h2 className="text-sm font-bold text-white">คูปองส่วนลดประจำร้านเซิร์ฟนี้ ({guildCoupons.length})</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    ใช้ได้เฉพาะลิงก์ร้าน <span className="font-mono">/s/{selectedGuildId}</span> ไม่ปนกับร้านหลัก
                  </p>
                </div>
                <div className="grid grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={newGuildCouponCode}
                    onChange={e => setNewGuildCouponCode(e.target.value)}
                    placeholder="โค้ดเช่น VIP10"
                    className="col-span-5 glass-input rounded-full px-3.5 py-2 text-xs font-mono uppercase"
                  />
                  <input
                    type="number"
                    value={newGuildCouponVal}
                    onChange={e => setNewGuildCouponVal(e.target.value)}
                    placeholder="% ลด"
                    className="col-span-3 glass-input rounded-full px-3 py-2 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleCreateGuildCoupon}
                    className="col-span-4 btn-glass px-3 py-2 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    สร้างโค้ด (%)
                  </button>
                </div>
                {guildCoupons.length === 0 ? (
                  <p className="text-xs text-zinc-400">ยังไม่มีคูปองเฉพาะเซิร์ฟเวอร์นี้</p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {guildCoupons.map(c => (
                      <div
                        key={c.code}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-bold text-white">{c.code}</span>
                          <span className="text-emerald-300 font-semibold">
                            -{c.discountValue}
                            {c.discountType === 'percent' ? '%' : '฿'}
                          </span>
                          <span className="text-[11px] text-zinc-400 font-mono tabular-nums">
                            ใช้แล้ว {c.usedCount}/{c.maxUses}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label={`ลบโค้ด ${c.code}`}
                          onClick={() => handleDeleteGuildCoupon(c.code)}
                          className="text-rose-300 hover:text-rose-200 p-1 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-3">
                <div>
                  <h2 className="text-sm font-bold text-white">สิทธิ์ยศแบบมีกำหนดเวลา ({guildRoleGrants.length})</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    บอทจะถอดยศอัตโนมัติและทัก DM แจ้งต่ออายุเมื่อถึงวันหมดอายุ
                  </p>
                </div>
                {guildRoleGrants.length === 0 ? (
                  <p className="text-xs text-zinc-400">ยังไม่มียศแบบกำหนดเวลาที่มอบในเซิร์ฟนี้</p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {guildRoleGrants.map(gr => (
                      <div
                        key={gr.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {gr.roleTitle || gr.roleId} · <span className="font-mono text-zinc-300">{gr.discordUserId}</span>
                          </div>
                          <div className="text-[11px] text-zinc-400 font-mono tabular-nums">
                            หมดอายุ: {new Date(gr.expiresAt).toLocaleDateString('th-TH')} · {gr.orderRef}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold shrink-0 ${
                            gr.revokedAt ? 'text-zinc-500' : 'text-emerald-300'
                          }`}
                        >
                          {gr.revokedAt ? 'หมดอายุ/ถอดแล้ว' : 'ใช้งานอยู่'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Guild Custom Auto-Replies Panel */}
            <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-sky-300" />
                    <span>คำสั่งตอบกลับอัตโนมัติประจำเซิร์ฟ ({guildAutoReplies.length})</span>
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    เมื่อสมาชิกพิมพ์คำที่ตั้งไว้ในแชท Discord บอทจะตอบกลับทันที (รองรับ {'{user}'} และ {'{server}'})
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
                <div className="lg:col-span-5 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={replyTrigger}
                      onChange={e => setReplyTrigger(e.target.value)}
                      placeholder="คำทริกเกอร์ เช่น !ราคา, !วิธีซื้อ"
                      className="glass-input rounded-full px-3.5 py-2 text-xs"
                    />
                    <select
                      value={replyMode}
                      onChange={e => setReplyMode(e.target.value === 'exact' ? 'exact' : 'contains')}
                      className="glass-input rounded-full px-3 py-2 text-xs"
                    >
                      <option value="contains">มีคำนี้อยู่ในข้อความ</option>
                      <option value="exact">พิมพ์ตรงกันทั้งหมด</option>
                    </select>
                  </div>
                  <textarea
                    rows={2}
                    value={replyText}
                    onChange={e => setReplyText(e.target.value)}
                    placeholder="ข้อความตอบกลับ เช่น สวัสดี {user} ดูสินค้าได้ที่หน้าร้านเลยครับ!"
                    className="glass-input w-full rounded-2xl px-3.5 py-2.5 text-xs"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={replyUseEmbed}
                        onChange={e => setReplyUseEmbed(e.target.checked)}
                      />
                      <span>ส่งเป็นการ์ด Embed</span>
                    </label>
                    <button
                      type="button"
                      disabled={savingReply}
                      onClick={handleCreateAutoReply}
                      className="btn-glass px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{savingReply ? 'กำลังเพิ่ม...' : 'เพิ่มคำตอบอัตโนมัติ'}</span>
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7 space-y-1.5 max-h-48 overflow-y-auto">
                  {guildAutoReplies.length === 0 ? (
                    <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 text-xs text-zinc-400">
                      ยังไม่มีคำสั่งตอบกลับอัตโนมัติในเซิร์ฟเวอร์นี้
                    </div>
                  ) : (
                    guildAutoReplies.map(rule => (
                      <div
                        key={rule.id}
                        className="flex items-start justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-white/[0.04] border border-white/[0.08] text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-white">{rule.triggerText}</span>
                            <span className="text-[10px] text-sky-300 font-semibold">
                              {rule.matchMode === 'exact' ? 'ตรงทั้งหมด' : 'มีคำนี้'}
                              {rule.useEmbed ? ' · Embed' : ''}
                            </span>
                          </div>
                          <div className="text-zinc-300 line-clamp-2">{rule.responseText}</div>
                        </div>
                        <button
                          type="button"
                          aria-label={`ลบคำสั่งตอบกลับ ${rule.triggerText}`}
                          onClick={() => handleDeleteAutoReply(rule.id)}
                          className="text-rose-300 hover:text-rose-200 p-1 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )
      ) : !adminUnlocked ? (
        <div className="glass-panel rounded-[26px] p-6 sm:p-8 max-w-md mx-auto space-y-4">
          <div className="flex items-center gap-2 text-white font-extrabold text-base">
            <Lock className="w-4 h-4 text-amber-300" />
            <span>ปลดล็อกสิทธิ์เจ้าของร้าน</span>
          </div>
          <p className="text-xs text-zinc-300 leading-relaxed">
            ปลดล็อกด้วยบัญชี Discord AdminID หรือรหัสผ่านเจ้าของร้านเพื่อคุมบอท คลังสินค้า และออเดอร์
          </p>
          {auth?.authenticated && (
            <button
              type="button"
              onClick={() => handleAdminUnlock(true)}
              className="w-full py-2.5 px-4 rounded-full bg-[#5865F2] hover:bg-[#4752c4] text-white text-xs font-bold cursor-pointer shadow-[0_0_24px_rgba(88,101,242,0.3)]"
            >
              ปลดล็อกด้วย Discord ที่ล็อกอินอยู่
            </button>
          )}
          <div className="flex gap-2">
            <input
              type="password"
              value={passcode}
              onChange={e => setPasscode(e.target.value)}
              placeholder="รหัสผ่านแอดมิน..."
              className="glass-input flex-1 rounded-full px-4 py-2 text-xs"
            />
            <button
              type="button"
              onClick={() => handleAdminUnlock(false)}
              className="btn-glow-white px-5 py-2 rounded-full text-xs font-extrabold cursor-pointer whitespace-nowrap"
            >
              ปลดล็อก
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Actor RBAC Status Bar */}
          <div className="glass-panel rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-300" />
              <span className="font-bold text-white">
                {ownerAuthInfo.isOwner
                  ? 'สิทธิ์: เจ้าของร้านสูงสุด (Owner Full Access)'
                  : `สิทธิ์ทีมงาน: ${ownerAuthInfo.role}`}
              </span>
            </div>
            {ownerAuthInfo.isOwner && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  className="btn-glass px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>สำรองข้อมูล (.json)</span>
                </button>
                <label className="btn-glass px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>กู้คืนจากไฟล์สำรอง</span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={e => {
                      void handleUploadBackupPreview(e.target.files?.[0] || null);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          {/* Owner Analytics KPIs & 7-Day Chart */}
          {ownerAuthInfo.isOwner && analytics && (
            <div className="glass-panel rounded-[26px] p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-rose-400" />
                  <span>สรุปยอดขายและภาพรวมร้าน</span>
                </h2>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                  <div className="text-[11px] text-zinc-400">ยอดขายรวม</div>
                  <div className="text-2xl font-extrabold font-mono tabular-nums text-white mt-1">
                    ฿{Number(analytics.webRevenue || 0).toLocaleString('th-TH')}
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                  <div className="text-[11px] text-zinc-400">ออเดอร์ที่ชำระแล้ว</div>
                  <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-300 mt-1">
                    {analytics.paidCount}
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                  <div className="text-[11px] text-zinc-400">สลิปรอตรวจสอบ</div>
                  <div className="text-2xl font-extrabold font-mono tabular-nums text-amber-300 mt-1">
                    {analytics.pendingReviewCount}
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                  <div className="text-[11px] text-zinc-400">Ticket เปิดอยู่</div>
                  <div className="text-2xl font-extrabold font-mono tabular-nums text-white mt-1">
                    {analytics.openTicketsCount}
                  </div>
                </div>
              </div>

              {analytics.dailySeries && analytics.dailySeries.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-white/[0.08]">
                  <div className="text-xs text-zinc-400">ยอดขายย้อนหลัง 7 วัน</div>
                  <div className="grid grid-cols-7 gap-2 items-end h-28 pt-2">
                    {analytics.dailySeries.map(day => {
                      const pct = Math.max(8, Math.round((Number(day.revenue || 0) / maxDailyRevenue) * 100));
                      return (
                        <div key={day.date} className="flex flex-col items-center justify-end h-full gap-1.5">
                          <div className="w-full flex-1 flex items-end justify-center">
                            <div
                              title={`${day.date}: ฿${day.revenue} (${day.orders} ออเดอร์)`}
                              style={{ height: `${pct}%` }}
                              className="w-full max-w-[34px] rounded-t-lg bg-gradient-to-t from-rose-500/60 to-white/85"
                            />
                          </div>
                          <span className="text-[10px] font-mono tabular-nums text-zinc-400">{day.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Action Queue & Customer 360 Hub */}
          {(ownerAuthInfo.isOwner || hasPerm('orders')) && (
            <AdminUpgradeHub
              isOwner={ownerAuthInfo.isOwner}
              canOrders={hasPerm('orders')}
              canStock={hasPerm('stock')}
              adminHeaders={adminHeaders}
              refreshTrigger={customerRefreshKey}
              onNotify={(msg, tone) =>
                showToast(msg, tone === 'warn' ? 'info' : (tone || 'info'))
              }
            />
          )}

          {/* Bot Power & Shop Config */}
          {(ownerAuthInfo.isOwner || hasPerm('coupons')) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {ownerAuthInfo.isOwner && (
                <div className="glass-panel rounded-[26px] p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-bold text-white">สถานะบอทหลัก</h2>
                      <p className="text-xs text-zinc-400">
                        {botRunning ? `ออนไลน์ (${botTag || 'meovv'})` : 'ปิดอยู่ / รอเปิดทำงาน'}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                        botRunning ? 'text-emerald-300' : 'text-zinc-400'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{botRunning ? 'Running' : 'Stopped'}</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleBotPower('start')}
                      className="px-4 py-2 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/25 text-emerald-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>เปิดบอท</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirmBotPower === 'restart') {
                          setConfirmBotPower(null);
                          void handleBotPower('restart');
                        } else {
                          setConfirmBotPower('restart');
                        }
                      }}
                      className={`px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                        confirmBotPower === 'restart'
                          ? 'bg-amber-500/30 border border-amber-400/50 text-amber-100'
                          : 'btn-glass'
                      }`}
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>{confirmBotPower === 'restart' ? 'กดยืนยันรีสตาร์ต' : 'รีสตาร์ต'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirmBotPower === 'stop') {
                          setConfirmBotPower(null);
                          void handleBotPower('stop');
                        } else {
                          setConfirmBotPower('stop');
                        }
                      }}
                      className={`px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                        confirmBotPower === 'stop'
                          ? 'bg-rose-600/50 border border-rose-400 text-white'
                          : 'bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/25 text-rose-100'
                      }`}
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>{confirmBotPower === 'stop' ? 'กดยืนยันปิดบอท' : 'ปิดบอท'}</span>
                    </button>
                    {confirmBotPower && (
                      <button
                        type="button"
                        onClick={() => setConfirmBotPower(null)}
                        className="px-3 py-2 rounded-full border border-white/15 text-xs text-zinc-300 hover:bg-white/10 cursor-pointer"
                      >
                        ยกเลิก
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="glass-panel rounded-[26px] p-6 space-y-3">
                <h2 className="text-sm font-bold text-white">
                  {ownerAuthInfo.isOwner ? 'เบอร์รับเงินและคูปองส่วนลด' : 'จัดการคูปองส่วนลดร้าน'}
                </h2>
                {ownerAuthInfo.isOwner && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="tel"
                      value={shopConfig.WalletPhone}
                      onChange={e => setShopConfig(prev => ({ ...prev, WalletPhone: e.target.value }))}
                      placeholder="เบอร์รับเงินร้าน"
                      className="glass-input rounded-full px-4 py-2 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleSaveShopConfig}
                      className="btn-glow-white px-4 py-2 rounded-full text-xs font-extrabold cursor-pointer"
                    >
                      บันทึกเบอร์ร้าน
                    </button>
                  </div>
                )}
                {hasPerm('coupons') && (() => {
                  const storeCoupons = adminCoupons.filter(c => !c.code.startsWith('GAME-'));
                  const gameCoupons = adminCoupons.filter(c => c.code.startsWith('GAME-'));
                  const shownCoupons = couponViewFilter === 'game' ? gameCoupons : storeCoupons;
                  return (
                    <>
                      <div className="grid grid-cols-12 gap-2">
                        <input
                          type="text"
                          value={newCouponCode}
                          onChange={e => setNewCouponCode(e.target.value)}
                          placeholder="โค้ดคูปองใหม่"
                          className="col-span-4 glass-input rounded-full px-3.5 py-2 text-xs font-mono"
                        />
                        <input
                          type="number"
                          value={newCouponVal}
                          onChange={e => setNewCouponVal(e.target.value)}
                          placeholder="%"
                          title="เปอร์เซ็นต์ส่วนลด"
                          className="col-span-2 glass-input rounded-full px-2.5 py-2 text-xs font-mono"
                        />
                        <input
                          type="number"
                          value={newCouponMaxDisc}
                          onChange={e => setNewCouponMaxDisc(e.target.value)}
                          placeholder="ลดสูงสุด"
                          title="จำกัดส่วนลดสูงสุดกี่บาท (0=ไม่จำกัด)"
                          className="col-span-3 glass-input rounded-full px-2.5 py-2 text-xs font-mono"
                        />
                        <button
                          type="button"
                          onClick={handleCreateCoupon}
                          className="col-span-3 btn-glass px-3 py-2 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          สร้างโค้ด
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setCouponViewFilter('store')}
                            className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                              couponViewFilter === 'store'
                                ? 'bg-white text-zinc-950'
                                : 'bg-white/[0.06] text-zinc-300 border border-white/10'
                            }`}
                          >
                            คูปองร้านหลัก ({storeCoupons.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setCouponViewFilter('game')}
                            className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                              couponViewFilter === 'game'
                                ? 'bg-white text-zinc-950'
                                : 'bg-white/[0.06] text-zinc-300 border border-white/10'
                            }`}
                          >
                            คูปองเกม ({gameCoupons.length})
                          </button>
                        </div>
                        {couponViewFilter === 'game' && (
                          <button
                            type="button"
                            disabled={cleaningGameCoupons}
                            onClick={handleCleanupGameCoupons}
                            className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold text-amber-200 cursor-pointer disabled:opacity-50"
                          >
                            {cleaningGameCoupons ? 'กำลังล้าง...' : 'ล้างโค้ดหมดอายุ/ใช้แล้ว'}
                          </button>
                        )}
                      </div>

                      {shownCoupons.length === 0 ? (
                        <p className="text-[11px] text-zinc-500 py-2">
                          {couponViewFilter === 'game' ? 'ยังไม่มีคูปองจากมินิเกม' : 'ยังไม่มีคูปองร้านหลัก'}
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-40 overflow-y-auto">
                          {shownCoupons.map(c => (
                            <div
                              key={c.code}
                              className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs"
                            >
                              <div className="min-w-0 flex flex-wrap items-center gap-2">
                                <span className="font-mono font-bold text-white">{c.code}</span>
                                <span className="text-emerald-300 font-semibold">
                                  -{c.discountValue}
                                  {c.discountType === 'percent' ? '%' : '฿'}
                                  {c.maxDiscount && c.maxDiscount > 0 ? ` (สูงสุด ฿${c.maxDiscount})` : ''}
                                </span>
                                {c.minSpend > 0 && (
                                  <span className="text-[10px] text-zinc-400">ขั้นต่ำ ฿{c.minSpend}</span>
                                )}
                                <span className="text-[11px] text-zinc-400 font-mono tabular-nums">
                                  ใช้แล้ว {c.usedCount}/{c.maxUses}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleDeleteCoupon(c.code)}
                                aria-label={`ลบคูปอง ${c.code}`}
                                className="text-rose-300 hover:text-rose-200 p-1 cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Admin meovv Arcade Control & Daily Budget Panel */}
          {hasPerm('coupons') && arcadeOverview && (
            <div className="glass-panel rounded-[26px] p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Gamepad2 className="w-4 h-4 text-rose-300" />
                  <h2 className="text-sm font-bold text-white">ควบคุม meovv Arcade และงบแจกรางวัลรายวัน</h2>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={arcadeConfigForm.enabled}
                    onChange={e => setArcadeConfigForm(prev => ({ ...prev, enabled: e.target.checked }))}
                    className="accent-emerald-400"
                  />
                  <span className={arcadeConfigForm.enabled ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                    {arcadeConfigForm.enabled ? 'เปิดให้บริการ' : 'ปิดปรับปรุงชั่วคราว'}
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div className="rounded-2xl bg-black/35 border border-white/10 p-3">
                  <div className="text-[11px] text-zinc-400">รอบเล่นวันนี้</div>
                  <div className="text-lg font-mono font-extrabold text-white tabular-nums">
                    {arcadeOverview.todayStats.totalPlays}
                  </div>
                  <div className="text-[10px] text-zinc-500">ทดลองเล่น {arcadeOverview.todayStats.practicePlays} รอบ</div>
                </div>
                <div className="rounded-2xl bg-black/35 border border-white/10 p-3">
                  <div className="text-[11px] text-zinc-400">เครดิตที่แจกวันนี้</div>
                  <div className="text-lg font-mono font-extrabold text-amber-300 tabular-nums">
                    ฿{arcadeOverview.todayStats.totalWalletCredited.toFixed(0)}
                  </div>
                  <div className="text-[10px] text-zinc-400">
                    เหลืองบ ฿{arcadeOverview.todayStats.budgetRemaining.toFixed(0)} / ฿{arcadeConfigForm.dailyBudgetThb}
                  </div>
                </div>
                <div className="rounded-2xl bg-black/35 border border-white/10 p-3">
                  <div className="text-[11px] text-zinc-400">คูปองเกมที่ออกวันนี้</div>
                  <div className="text-lg font-mono font-extrabold text-emerald-300 tabular-nums">
                    {arcadeOverview.todayStats.couponsIssued}
                  </div>
                  <div className="text-[10px] text-zinc-500">ค้างในระบบ {arcadeOverview.gameCouponCount} ใบ</div>
                </div>
                <div className="rounded-2xl bg-black/35 border border-white/10 p-3">
                  <div className="text-[11px] text-zinc-400">ผู้เล่นวันนี้</div>
                  <div className="text-lg font-mono font-extrabold text-sky-300 tabular-nums">
                    {arcadeOverview.todayStats.uniquePlayers}
                  </div>
                  <div className="text-[10px] text-zinc-500">ไม่ซ้ำบัญชี/เซสชัน</div>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">โควตา/คน/วัน</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={arcadeConfigForm.dailyUserLimit}
                    onChange={e => setArcadeConfigForm(prev => ({ ...prev, dailyUserLimit: Number(e.target.value) || 5 }))}
                    className="glass-input w-full rounded-full px-3 py-1.5 text-xs font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">งบแจกรวม/วัน (฿)</span>
                  <input
                    type="number"
                    min={0}
                    max={50000}
                    value={arcadeConfigForm.dailyBudgetThb}
                    onChange={e => setArcadeConfigForm(prev => ({ ...prev, dailyBudgetThb: Number(e.target.value) || 0 }))}
                    className="glass-input w-full rounded-full px-3 py-1.5 text-xs font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">คูลดาวน์ (วิ)</span>
                  <input
                    type="number"
                    min={3}
                    max={300}
                    value={arcadeConfigForm.cooldownSeconds}
                    onChange={e => setArcadeConfigForm(prev => ({ ...prev, cooldownSeconds: Number(e.target.value) || 15 }))}
                    className="glass-input w-full rounded-full px-3 py-1.5 text-xs font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">ขั้นต่ำคูปอง (฿)</span>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={arcadeConfigForm.couponMinSpend}
                    onChange={e => setArcadeConfigForm(prev => ({ ...prev, couponMinSpend: Number(e.target.value) || 0 }))}
                    className="glass-input w-full rounded-full px-3 py-1.5 text-xs font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">ลดสูงสุดต่อใบ (฿)</span>
                  <input
                    type="number"
                    min={5}
                    max={500}
                    value={arcadeConfigForm.couponMaxDiscount}
                    onChange={e => setArcadeConfigForm(prev => ({ ...prev, couponMaxDiscount: Number(e.target.value) || 35 }))}
                    className="glass-input w-full rounded-full px-3 py-1.5 text-xs font-mono"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={arcadeConfigForm.requireLoginForRewards}
                    onChange={e =>
                      setArcadeConfigForm(prev => ({ ...prev, requireLoginForRewards: e.target.checked }))
                    }
                    className="accent-rose-400"
                  />
                  <span>บังคับล็อกอิน Discord ก่อนรับเงินและคูปองจริง (ป้องกันปั๊มโค้ด)</span>
                </label>
                <button
                  type="button"
                  disabled={savingArcadeCfg}
                  onClick={handleSaveArcadeConfig}
                  className="btn-glow-white px-5 py-2 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  {savingArcadeCfg ? 'กำลังบันทึก...' : 'บันทึกกติกา Arcade'}
                </button>
              </div>

              {arcadeOverview.recentPlays.length > 0 && (
                <div className="pt-3 border-t border-white/[0.08] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-zinc-200">บันทึกรอบเล่นล่าสุด (ลบคะแนนผิดปกติได้)</div>
                    <button
                      type="button"
                      onClick={handleExportArcadeCsv}
                      className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>ส่งออก CSV</span>
                    </button>
                  </div>
                  <div className="max-h-48 overflow-y-auto space-y-1">
                    {arcadeOverview.recentPlays.slice(0, 15).map(p => (
                      <div
                        key={p.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-black/30 border border-white/[0.06] text-[11px]"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-zinc-400">{p.playerLabel}</span>
                          <span className="text-white font-semibold">{p.gameMode}</span>
                          <span className="font-mono text-sky-300">{p.score} pts</span>
                        </div>
                        <div className="flex items-center gap-2 font-mono">
                          {p.rewardType === 'practice' ? (
                            <span className="text-zinc-500">ทดลองเล่น</span>
                          ) : p.rewardCode ? (
                            <span className="text-amber-300">{p.rewardCode}</span>
                          ) : (
                            <span className="text-emerald-300">+฿{p.rewardValue}</span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteArcadePlay(p.id)}
                            aria-label={`ลบคะแนน #${p.id}`}
                            className="text-zinc-500 hover:text-rose-300 p-0.5 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Anti-Abuse: Arcade Reward Ban List */}
              <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
                <div className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                  <Ban className="w-3.5 h-3.5 text-rose-300" />
                  <span>ระงับสิทธิ์รับรางวัลเฉพาะบัญชี Discord ({arcadeOverview.bans?.length || 0})</span>
                </div>
                <div className="flex flex-wrap gap-2 items-start">
                  <DiscordUserPicker
                    value={banUidInput}
                    authHeaders={adminHeaders}
                    onChange={(uid) => setBanUidInput(uid)}
                    placeholder="ค้นหา @username / ชื่อ / ID เพื่อระงับสิทธิ์"
                    className="flex-1 min-w-[220px]"
                  />
                  <input
                    type="text"
                    value={banReasonInput}
                    onChange={e => setBanReasonInput(e.target.value)}
                    placeholder="เหตุผล (เช่น ปั๊มโค้ด)"
                    className="glass-input flex-1 min-w-[150px] rounded-full px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleBanArcadeUser}
                    className="btn-glass px-4 py-1.5 rounded-full text-xs font-bold text-rose-200 border-rose-400/35 hover:bg-rose-500/20 cursor-pointer"
                  >
                    ระงับสิทธิ์
                  </button>
                </div>
                {arcadeOverview.bans && arcadeOverview.bans.length > 0 && (
                  <div className="space-y-1">
                    {arcadeOverview.bans.map(b => (
                      <div
                        key={b.discordUserId}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-400/25 text-[11px]"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-rose-200">{b.discordUserId}</span>
                          <span className="text-zinc-300">{b.reason}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleUnbanArcadeUser(b.discordUserId)}
                          className="text-emerald-300 hover:underline text-[11px] font-semibold cursor-pointer"
                        >
                          ปลดระงับ
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Owner: Live Daily Check-in & Referral Economy Config */}
          {ownerAuthInfo.isOwner && (
            <div className="glass-panel rounded-[26px] p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Coins className="w-4 h-4 text-amber-300" />
                  <span>ตั้งค่าโบนัสเช็คอินรายวัน & ลิงก์แนะนำเพื่อน</span>
                </h2>
                <button
                  type="button"
                  disabled={savingEconomy}
                  onClick={handleSaveEconomyConfig}
                  className="btn-glow-white px-5 py-1.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  {savingEconomy ? 'กำลังบันทึก...' : 'บันทึกเรตโบนัส'}
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="rounded-2xl bg-black/30 border border-white/10 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-zinc-100">โบนัสเช็คอินรายวัน (7 วันวนรอบ, ฿)</span>
                    <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={economyForm.checkinEnabled}
                        onChange={e => setEconomyForm(prev => ({ ...prev, checkinEnabled: e.target.checked }))}
                        className="accent-emerald-400"
                      />
                      <span className={economyForm.checkinEnabled ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                        {economyForm.checkinEnabled ? 'เปิด' : 'ปิด'}
                      </span>
                    </label>
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {economyForm.checkinSchedule.map((val, idx) => (
                      <label key={idx} className="space-y-1 text-center">
                        <span className="block text-[10px] text-zinc-400">วัน {idx + 1}</span>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={val}
                          onChange={e => {
                            const next = [...economyForm.checkinSchedule];
                            next[idx] = Math.max(0, Number(e.target.value) || 0);
                            setEconomyForm(prev => ({ ...prev, checkinSchedule: next }));
                          }}
                          className="glass-input w-full rounded-xl px-1 py-1 text-center text-[11px] font-mono"
                        />
                      </label>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl bg-black/30 border border-white/10 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-zinc-100">ค่าคอมฯ ลิงก์แนะนำเพื่อน</span>
                    <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={economyForm.referralEnabled}
                        onChange={e => setEconomyForm(prev => ({ ...prev, referralEnabled: e.target.checked }))}
                        className="accent-emerald-400"
                      />
                      <span className={economyForm.referralEnabled ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                        {economyForm.referralEnabled ? 'เปิด' : 'ปิด'}
                      </span>
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="space-y-1">
                      <span className="block text-[10px] text-zinc-400">เปอร์เซ็นต์ (%)</span>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        value={economyForm.referralRatePercent}
                        onChange={e =>
                          setEconomyForm(prev => ({ ...prev, referralRatePercent: Math.max(0, Number(e.target.value) || 0) }))
                        }
                        className="glass-input w-full rounded-full px-3 py-1.5 text-xs font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[10px] text-zinc-400">ยอดซื้อขั้นต่ำ (฿)</span>
                      <input
                        type="number"
                        min={0}
                        max={5000}
                        value={economyForm.referralMinOrder}
                        onChange={e =>
                          setEconomyForm(prev => ({ ...prev, referralMinOrder: Math.max(0, Number(e.target.value) || 0) }))
                        }
                        className="glass-input w-full rounded-full px-3 py-1.5 text-xs font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[10px] text-zinc-400">จ่ายสูงสุด/บิล (฿)</span>
                      <input
                        type="number"
                        min={1}
                        max={2000}
                        value={economyForm.referralMaxPayout}
                        onChange={e =>
                          setEconomyForm(prev => ({ ...prev, referralMaxPayout: Math.max(1, Number(e.target.value) || 1) }))
                        }
                        className="glass-input w-full rounded-full px-3 py-1.5 text-xs font-mono"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Weekly Season Prize Pool Editor */}
              <div className="pt-3 border-t border-white/[0.08] space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-amber-200">ของรางวัลซีซันมินิเกมประจำสัปดาห์ (Top 3)</span>
                  <button
                    type="button"
                    disabled={savingSeason}
                    onClick={handleSaveSeasonConfig}
                    className="btn-glass px-4 py-1 rounded-full text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {savingSeason ? 'กำลังบันทึก...' : 'บันทึกรางวัลซีซัน'}
                  </button>
                </div>
                <input
                  type="text"
                  value={seasonForm.title}
                  onChange={e => setSeasonForm(prev => ({ ...prev, title: e.target.value }))}
                  placeholder="ชื่อซีซันประจำสัปดาห์"
                  className="glass-input w-full rounded-full px-4 py-1.5 text-xs"
                />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={seasonForm.firstPrizeLabel}
                    onChange={e => setSeasonForm(prev => ({ ...prev, firstPrizeLabel: e.target.value }))}
                    placeholder="รางวัลอันดับ #1"
                    className="glass-input rounded-full px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={seasonForm.secondPrizeLabel}
                    onChange={e => setSeasonForm(prev => ({ ...prev, secondPrizeLabel: e.target.value }))}
                    placeholder="รางวัลอันดับ #2"
                    className="glass-input rounded-full px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={seasonForm.thirdPrizeLabel}
                    onChange={e => setSeasonForm(prev => ({ ...prev, thirdPrizeLabel: e.target.value }))}
                    placeholder="รางวัลอันดับ #3"
                    className="glass-input rounded-full px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Storefront Announcement, Promo Code, Maintenance Mode & Manual Customer Wallet Adjustment */}
          {ownerAuthInfo.isOwner && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="glass-panel rounded-[26px] p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Megaphone className="w-4 h-4 text-rose-300" />
                    <span>ประกาศหน้าร้านและโหมดปรับปรุง</span>
                  </h2>
                  <label className="inline-flex items-center gap-2 text-xs text-amber-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={siteConfig.maintenanceMode}
                      onChange={e => setSiteConfig(prev => ({ ...prev, maintenanceMode: e.target.checked }))}
                    />
                    <span>เปิดโหมดปรับปรุง</span>
                  </label>
                </div>
                <input
                  type="text"
                  value={siteConfig.announcement}
                  onChange={e => setSiteConfig(prev => ({ ...prev, announcement: e.target.value }))}
                  placeholder="ข้อความประกาศบนหน้าร้าน (เช่น โปรโมชั่นพิเศษวันนี้)"
                  className="glass-input w-full rounded-full px-4 py-2 text-xs"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={siteConfig.promoCouponCode}
                    onChange={e => setSiteConfig(prev => ({ ...prev, promoCouponCode: e.target.value.toUpperCase() }))}
                    placeholder="โค้ดคูปองแนะนำ (เช่น MEOVV10)"
                    className="glass-input rounded-full px-4 py-2 text-xs font-mono uppercase"
                  />
                  <input
                    type="text"
                    value={siteConfig.announcementUrl}
                    onChange={e => setSiteConfig(prev => ({ ...prev, announcementUrl: e.target.value }))}
                    placeholder="ลิงก์เมื่อคลิกประกาศ (ไม่บังคับ)"
                    className="glass-input rounded-full px-4 py-2 text-xs font-mono"
                  />
                </div>
                {siteConfig.maintenanceMode && (
                  <input
                    type="text"
                    value={siteConfig.maintenanceMessage}
                    onChange={e => setSiteConfig(prev => ({ ...prev, maintenanceMessage: e.target.value }))}
                    placeholder="ข้อความแจ้งปิดปรับปรุงชั่วคราว..."
                    className="glass-input w-full rounded-full px-4 py-2 text-xs"
                  />
                )}
                <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(siteConfig.showDecos)}
                    onChange={e => setSiteConfig(prev => ({ ...prev, showDecos: e.target.checked }))}
                  />
                  <span>แสดงหมวดกรอบโปรไฟล์บนหน้าร้าน (ปิดไว้ชั่วคราวเมื่อไม่ติ๊ก)</span>
                </label>

                <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
                  <label className="inline-flex items-center gap-2 text-xs text-rose-200 font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(siteConfig.eventActive)}
                      onChange={e => setSiteConfig(prev => ({ ...prev, eventActive: e.target.checked }))}
                    />
                    <span>เปิดแบนเนอร์อีเวนต์นับถอยหลังพิเศษบนหน้าร้าน</span>
                  </label>
                  {siteConfig.eventActive && (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={siteConfig.eventTitle || ''}
                        onChange={e => setSiteConfig(prev => ({ ...prev, eventTitle: e.target.value }))}
                        placeholder="ชื่ออีเวนต์ (เช่น แจกโค้ดรอบดึก ลดทันที 15%!)"
                        className="glass-input w-full rounded-full px-4 py-2 text-xs"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="datetime-local"
                          value={siteConfig.eventEndsAt ? siteConfig.eventEndsAt.slice(0, 16) : ''}
                          onChange={e =>
                            setSiteConfig(prev => ({
                              ...prev,
                              eventEndsAt: e.target.value ? new Date(e.target.value).toISOString() : ''
                            }))
                          }
                          className="glass-input rounded-full px-3 py-2 text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={siteConfig.eventCouponCode || ''}
                          onChange={e =>
                            setSiteConfig(prev => ({
                              ...prev,
                              eventCouponCode: e.target.value.toUpperCase()
                            }))
                          }
                          placeholder="โค้ดคูปองอีเวนต์ (เช่น NIGHT15)"
                          className="glass-input rounded-full px-4 py-2 text-xs font-mono uppercase"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={savingSiteConfig}
                  onClick={handleSaveSiteConfig}
                  className="btn-glow-white w-full py-2.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  {savingSiteConfig ? 'กำลังบันทึก...' : 'บันทึกประกาศหน้าร้าน'}
                </button>
              </div>

              <div className="glass-panel rounded-[26px] p-6 space-y-3">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-300" />
                  <span>เติม / ปรับเครดิต Wallet ลูกค้า</span>
                </h2>
                <p className="text-xs text-zinc-400">
                  ใส่ยอดเป็นบวก (+) เพื่อเติมเครดิต หรือติดลบ (-) เพื่อหักยอด พร้อมบันทึกประวัติในสมุดบัญชีลูกค้าและ Audit Log
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-start">
                  <DiscordUserPicker
                    value={walletAdjustUserId}
                    authHeaders={adminHeaders}
                    onChange={(uid, user) => {
                      setWalletAdjustUserId(uid);
                      setWalletAdjustUserLabel(user ? (user.displayName || (user.username ? `@${user.username}` : '')) : '');
                    }}
                    placeholder="ค้นหาชื่อลูกค้า @username หรือเลขออเดอร์ MV-..."
                  />
                  <input
                    type="number"
                    value={walletAdjustDelta}
                    onChange={e => setWalletAdjustDelta(e.target.value)}
                    placeholder="จำนวนเงิน (+/- ฿)"
                    className="glass-input rounded-xl px-4 py-2 text-xs font-mono"
                  />
                </div>
                <input
                  type="text"
                  value={walletAdjustReason}
                  onChange={e => setWalletAdjustReason(e.target.value)}
                  placeholder="เหตุผล / หมายเหตุที่แสดงในประวัติ Wallet"
                  className="glass-input w-full rounded-full px-4 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={savingWalletAdjust}
                  onClick={handleAdjustCustomerWallet}
                  className="btn-glass w-full py-2.5 rounded-full text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingWalletAdjust ? 'กำลังปรับยอด...' : 'ยืนยันปรับยอด Wallet ลูกค้า'}
                </button>
                {walletAdjustResult && (
                  <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">
                      ปรับยอด {walletAdjustResult.label} ({walletAdjustResult.delta > 0 ? `+฿${walletAdjustResult.delta.toLocaleString('th-TH')}` : `-฿${Math.abs(walletAdjustResult.delta).toLocaleString('th-TH')}`})
                    </span>
                    <span className="font-mono tabular-nums text-emerald-100">
                      ฿{walletAdjustResult.previous.toLocaleString('th-TH')} → ฿{walletAdjustResult.balance.toLocaleString('th-TH')}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Full Stock Product CRUD Manager */}
          {hasPerm('stock') && (
            <div className="glass-panel rounded-[26px] p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <PackagePlus className="w-4 h-4 text-rose-400" />
                  <span>จัดการสินค้าและสต็อกคีย์ ({adminStock.length})</span>
                </h2>
                {stockForm.id && (
                  <button
                    type="button"
                    onClick={() => setStockForm(EMPTY_STOCK_FORM)}
                    className="btn-glass px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                  >
                    + เพิ่มสินค้าใหม่
                  </button>
                )}
              </div>

              {(() => {
                const lowItems = adminStock.filter(
                  p => !p.unlimited && (p.items?.length ?? p.availableCount ?? 0) <= 3
                );
                if (!lowItems.length) return null;
                return (
                  <div className="rounded-2xl bg-amber-500/10 border border-amber-400/25 px-4 py-3 text-xs text-amber-100 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-bold text-amber-200">แจ้งเตือนสินค้าสต็อกใกล้หมด ({lowItems.length} รายการ)</div>
                      <div className="text-amber-100/85">
                        {lowItems
                          .map(p => `${p.title} (เหลือ ${p.items?.length ?? p.availableCount ?? 0} ชิ้น)`)
                          .join(' · ')}
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Product List */}
                <div className="lg:col-span-6 space-y-2.5">
                  {adminStock.map(p => {
                    const remain = p.items?.length ?? p.availableCount ?? 0;
                    const isLow = !p.unlimited && remain <= 3;
                    return (
                      <div
                        key={p.id}
                        className={`p-3.5 rounded-2xl bg-white/[0.04] border flex items-center justify-between gap-3 ${
                          isLow ? 'border-amber-400/35' : 'border-white/10'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-white truncate">{p.title}</span>
                            {Number(p.flashSalePrice) > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-500/25 text-rose-200 text-[10px] font-bold">
                                Flash ฿{p.flashSalePrice}
                              </span>
                            )}
                            {Number(p.warrantyDays) > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 text-[10px] font-semibold">
                                ประกัน {p.warrantyDays} วัน
                              </span>
                            )}
                            {Number(p.restockSubscribersCount) > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px] font-semibold inline-flex items-center gap-1">
                                <Bell className="w-2.5 h-2.5" />
                                <span>รอแจ้งเติม {p.restockSubscribersCount}</span>
                              </span>
                            )}
                          </div>
                          <div
                            className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                              isLow ? 'text-amber-300 font-semibold' : 'text-zinc-400'
                            }`}
                          >
                            ฿{p.price} · {p.unlimited ? 'ไม่จำกัดจำนวน' : `เหลือ ${remain} ชิ้น`}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEditStockProduct(p)}
                            aria-label={`แก้ไข ${p.title}`}
                            className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>แก้/เติมคีย์</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStockProduct(p.id, p.title)}
                            aria-label={`ลบ ${p.title}`}
                            className="w-8 h-8 rounded-full bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Add / Edit Stock Form */}
                <div className="lg:col-span-6 rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
                  <div className="text-xs font-bold text-white">
                    {stockForm.id ? `แก้ไขสินค้า (${stockForm.id})` : 'เพิ่มสินค้าใหม่เข้าหน้าร้าน'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={stockForm.title}
                      onChange={e => setStockForm(prev => ({ ...prev, title: e.target.value }))}
                      placeholder="ชื่อสินค้า"
                      className="glass-input rounded-full px-3.5 py-2 text-xs"
                    />
                    <div className="flex gap-2">
                      <input
                        type="number"
                        value={stockForm.price}
                        onChange={e => setStockForm(prev => ({ ...prev, price: e.target.value }))}
                        placeholder="ราคา"
                        className="glass-input w-24 rounded-full px-3.5 py-2 text-xs font-mono"
                      />
                      <select
                        value={stockForm.category}
                        onChange={e =>
                          setStockForm(prev => ({
                            ...prev,
                            category: e.target.value === 'service' ? 'service' : 'digital'
                          }))
                        }
                        className="glass-input flex-1 rounded-full px-3 py-2 text-xs"
                      >
                        <option value="digital">คีย์ดิจิทัล</option>
                        <option value="service">บริการ Discord</option>
                      </select>
                    </div>
                  </div>

                  {/* Flash Sale & Warranty */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] text-zinc-400 mb-1 flex items-center gap-1">
                        <Zap className="w-3 h-3 text-rose-300" />
                        <span>ราคา Flash Sale (0=ปิด)</span>
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={stockForm.flashSalePrice}
                        onChange={e => setStockForm(prev => ({ ...prev, flashSalePrice: e.target.value }))}
                        placeholder="เช่น 29"
                        className="glass-input w-full rounded-full px-3.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-zinc-400 mb-1">หมดโปร Flash Sale</label>
                      <input
                        type="datetime-local"
                        value={stockForm.flashSaleEndsAt}
                        onChange={e => setStockForm(prev => ({ ...prev, flashSaleEndsAt: e.target.value }))}
                        className="glass-input w-full rounded-full px-3 py-1.5 text-[11px] font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-zinc-400 mb-1">รับประกันสินค้า (วัน)</label>
                      <input
                        type="number"
                        min={0}
                        max={365}
                        value={stockForm.warrantyDays}
                        onChange={e => setStockForm(prev => ({ ...prev, warrantyDays: e.target.value }))}
                        placeholder="เช่น 7"
                        className="glass-input w-full rounded-full px-3.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <input
                    type="text"
                    value={stockForm.description}
                    onChange={e => setStockForm(prev => ({ ...prev, description: e.target.value }))}
                    placeholder="คำอธิบายสินค้าสั้นๆ"
                    className="glass-input w-full rounded-full px-3.5 py-2 text-xs"
                  />

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={stockForm.image}
                      onChange={e => setStockForm(prev => ({ ...prev, image: e.target.value }))}
                      placeholder="ลิงก์รูปภาพ"
                      className="glass-input flex-1 rounded-full px-3.5 py-2 text-xs font-mono"
                    />
                    <label className="btn-glass px-3.5 py-2 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0">
                      <Upload className="w-3 h-3" />
                      <span>{uploadingStockImg ? 'อัปโหลด...' : 'อัปโหลดรูป'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={async e => {
                          const file = e.target.files?.[0] || null;
                          e.currentTarget.value = '';
                          if (!file) return;
                          setUploadingStockImg(true);
                          const out = await uploadImageFile(file);
                          setUploadingStockImg(false);
                          if (out.ok && out.url) {
                            setStockForm(prev => ({ ...prev, image: out.url || prev.image }));
                            showToast('อัปโหลดรูปสินค้าแล้ว', 'success');
                          } else {
                            showToast(out.error || 'อัปโหลดรูปไม่สำเร็จ', 'error');
                          }
                        }}
                      />
                    </label>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={stockForm.unlimited}
                      onChange={e => setStockForm(prev => ({ ...prev, unlimited: e.target.checked }))}
                    />
                    <span>เป็นบริการไม่จำกัดจำนวนชิ้น</span>
                  </label>

                  {!stockForm.unlimited && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-zinc-400">รายการคีย์ / รหัสพร้อมส่ง</span>
                        <label className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer">
                          <Upload className="w-3 h-3" />
                          <span>นำเข้าไฟล์ .txt / .csv</span>
                          <input
                            type="file"
                            accept=".txt,.csv,text/plain,text/csv"
                            className="hidden"
                            onChange={async e => {
                              const file = e.target.files?.[0];
                              e.currentTarget.value = '';
                              if (!file) return;
                              try {
                                const content = await file.text();
                                const res = mergeBulkStockText(stockForm.itemsText, content);
                                setStockForm(prev => ({ ...prev, itemsText: res.mergedText }));
                                showToast(`เพิ่มคีย์ใหม่ ${res.addedCount} รายการ (รวม ${res.totalCount} ชิ้น)`, 'success');
                              } catch {
                                showToast('อ่านไฟล์คีย์ไม่สำเร็จ', 'error');
                              }
                            }}
                          />
                        </label>
                      </div>
                      <textarea
                        rows={3}
                        value={stockForm.itemsText}
                        onChange={e => setStockForm(prev => ({ ...prev, itemsText: e.target.value }))}
                        placeholder="วางคีย์สินค้าทีละบรรทัด หรือกดปุ่มนำเข้าไฟล์ .txt / .csv ด้านบน"
                        className="glass-input w-full rounded-2xl px-3.5 py-2.5 text-xs font-mono"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={savingStock}
                    onClick={handleSaveStockProduct}
                    className="btn-glow-white w-full py-2.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    {savingStock ? 'กำลังบันทึก...' : stockForm.id ? 'บันทึกการแก้ไขสินค้า' : 'เพิ่มสินค้าเข้าหน้าร้าน'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Warranty Claims Queue */}
          {hasPerm('claims') && (
            <div className="glass-panel rounded-[26px] p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-sky-300" />
                  <span>คิวแจ้งเคลมสินค้าประกัน ({warrantyClaims.filter(c => c.status === 'open').length} รอดำเนินการ)</span>
                </h2>
              </div>
              {warrantyClaims.length === 0 ? (
                <p className="text-xs text-zinc-400">ยังไม่มีคำขอเคลมสินค้าในระบบ</p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {warrantyClaims.map(cl => (
                    <div
                      key={cl.id}
                      className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-white">#{cl.id} · {cl.orderRef}</span>
                          <span
                            className={`text-[11px] font-semibold ${
                              cl.status === 'replaced'
                                ? 'text-emerald-300'
                                : cl.status === 'rejected'
                                  ? 'text-rose-300'
                                  : 'text-amber-300'
                            }`}
                          >
                            {cl.status === 'open' ? 'รอตรวจสอบ' : cl.status === 'replaced' ? 'เปลี่ยนคีย์แล้ว' : 'ปฏิเสธ'}
                          </span>
                        </div>
                        <div className="text-zinc-200">{cl.reason}</div>
                        {cl.replacementKey && (
                          <div className="text-[11px] font-mono text-emerald-300 truncate">
                            คีย์ทดแทน: {cl.replacementKey}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {cl.proofUrl && (
                          <button
                            type="button"
                            onClick={() => setSlipPreviewUrl(cl.proofUrl)}
                            className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            <span>ดูหลักฐาน</span>
                          </button>
                        )}
                        {cl.status === 'open' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleResolveClaim(cl.id, 'approve_auto')}
                              className="px-3 py-1.5 rounded-full bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 text-[11px] font-bold cursor-pointer"
                            >
                              เคลมดึงสต็อกอัตโนมัติ
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResolvingClaim(cl);
                                setClaimManualKey('');
                                setClaimAdminNote('');
                              }}
                              className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer"
                            >
                              ใส่คีย์/ปฏิเสธ
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Orders Management Table (including pending_review approval & 1-Click Refund) */}
          {hasPerm('orders') && (
            <div className="glass-panel rounded-[26px] p-6 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-white">
                  คำสั่งซื้อล่าสุด ({filteredAdminOrders.length}/{adminOrders.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={adminOrderQuery}
                      onChange={e => setAdminOrderQuery(e.target.value)}
                      placeholder="ค้นหาเลขออเดอร์, สินค้า, ID..."
                      className="glass-input rounded-full pl-8 pr-3.5 py-1.5 text-xs w-52"
                    />
                  </div>
                  <div className="tactile-group">
                    {(
                      [
                        ['all', 'ทั้งหมด'],
                        ['pending_review', 'รอตรวจสลิป'],
                        ['service', 'คิวบริการ'],
                        ['delivered', 'ส่งแล้ว']
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        data-active={adminOrderFilter === id}
                        onClick={() => setAdminOrderFilter(id)}
                        className="tactile-btn px-2.5 py-1 text-[11px] font-bold"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleExportAdminOrdersCsv}
                    className="btn-glass px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ส่งออก CSV</span>
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-zinc-400 border-b border-white/[0.08]">
                    <tr>
                      <th className="py-2.5 pr-3">เลขออเดอร์</th>
                      <th className="py-2.5 pr-3">รายการและสลิป</th>
                      <th className="py-2.5 pr-3 text-right">ราคา</th>
                      <th className="py-2.5 pr-3">สถานะ</th>
                      <th className="py-2.5 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {filteredAdminOrders.map(o => {
                      const st = ORDER_STATUS_THAI[o.status] || { label: o.status, cls: 'text-zinc-300' };
                      const canRefund =
                        hasPerm('refunds') &&
                        (o.status === 'paid' || o.status === 'delivered') &&
                        !o.refundedAt &&
                        Boolean(o.discordUserId);
                      return (
                        <tr key={o.ref}>
                          <td className="py-2.5 pr-3 font-mono text-white align-top">
                            <div>{o.ref}</div>
                            {o.paymentPlan === 'deposit_50' && (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px]">
                                มัดจำ 50% (฿{o.paidAmount}/{o.fullPrice})
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-zinc-200 max-w-[260px] align-top">
                            <div className="truncate">{o.title}</div>
                            {o.giftDiscordId && (
                              <div className="text-[10px] text-rose-300 truncate">
                                ของขวัญถึง Discord: {o.giftDiscordId}
                              </div>
                            )}
                            {(o.slipBank || o.slipRef || o.slipImageUrl) && (
                              <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-zinc-400">
                                {o.slipImageUrl && (
                                  <button
                                    type="button"
                                    onClick={() => setSlipPreviewUrl(o.slipImageUrl || '')}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 text-zinc-100 hover:bg-white/20 cursor-pointer"
                                  >
                                    <Eye className="w-3 h-3" />
                                    <span>ดูสลิป</span>
                                  </button>
                                )}
                                {o.slipBank && <span>{o.slipBank}</span>}
                                {o.slipRef && <span className="font-mono">{o.slipRef}</span>}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-white align-top">
                            ฿{o.price}
                          </td>
                          <td className="py-2.5 pr-3 align-top">
                            <div className={st.cls}>{st.label}</div>
                            {o.refundedAt && (
                              <div className="text-[10px] text-rose-300 mt-0.5">คืนเงินเข้า Wallet แล้ว</div>
                            )}
                            {o.category === 'service' && (
                              <select
                                value={o.serviceStatus || 'queued'}
                                onChange={e => handleServiceStatus(o.ref, e.target.value)}
                                aria-label={`คิวงานบริการ ${o.ref}`}
                                className="mt-1 glass-input rounded-full px-2.5 py-0.5 text-[10px]"
                              >
                                <option value="queued">รอรับคิวงาน</option>
                                <option value="in_progress">กำลังดำเนินการ</option>
                                <option value="completed">เสร็จสมบูรณ์</option>
                              </select>
                            )}
                          </td>
                          <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap align-top">
                            <button
                              type="button"
                              onClick={() => handleOrderStatus(o.ref, 'delivered')}
                              className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                                o.status === 'pending_review'
                                  ? 'bg-amber-400 text-zinc-950 font-bold'
                                  : 'bg-emerald-500/20 text-emerald-200'
                              }`}
                            >
                              {o.status === 'pending_review' ? 'อนุมัติและส่งของ' : 'ส่งมอบแล้ว'}
                            </button>
                            {canRefund && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRefundTargetOrder(o);
                                  setRefundReason('คืนเงินตามคำขอ');
                                }}
                                className="px-3 py-1 rounded-full bg-sky-500/20 text-sky-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>คืนเงิน Wallet</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleOrderStatus(o.ref, 'cancelled')}
                              className="px-3 py-1 rounded-full bg-rose-500/20 text-rose-200 text-[11px] font-semibold cursor-pointer"
                            >
                              ยกเลิก
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Owner-Only: Staff RBAC & Audit Logs */}
          {ownerAuthInfo.isOwner && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="glass-panel rounded-[26px] p-6 space-y-4">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-sky-300" />
                  <span>ทีมงานและสิทธิ์หลังบ้าน (RBAC · {staffMembers.length})</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-start">
                  <DiscordUserPicker
                    value={staffIdInput}
                    authHeaders={adminHeaders}
                    onChange={(uid, user) => {
                      setStaffIdInput(uid);
                      if (user && !staffNameInput.trim()) {
                        setStaffNameInput(user.displayName || user.username || '');
                      }
                    }}
                    placeholder="ค้นหาทีมงาน @username หรือ ID"
                  />
                  <input
                    type="text"
                    value={staffNameInput}
                    onChange={e => setStaffNameInput(e.target.value)}
                    placeholder="ชื่อทีมงาน"
                    className="glass-input rounded-xl px-3.5 py-2 text-xs"
                  />
                  <select
                    value={staffRoleInput}
                    onChange={e => {
                      const nextRole = e.target.value as 'manager' | 'cashier' | 'support';
                      setStaffRoleInput(nextRole);
                      setStaffPermsInput(
                        nextRole === 'manager'
                          ? ['orders', 'stock', 'coupons', 'tickets', 'claims']
                          : nextRole === 'cashier'
                            ? ['orders', 'claims']
                            : ['tickets', 'claims']
                      );
                    }}
                    className="glass-input rounded-full px-3 py-2 text-xs"
                  >
                    <option value="manager">Manager (ผู้จัดการ)</option>
                    <option value="cashier">Cashier (ตรวจสลิป/เคลม)</option>
                    <option value="support">Support (ตั๋ว/เคลม)</option>
                  </select>
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] text-zinc-200">
                  {STAFF_PERM_LABELS.map(p => (
                    <label key={p.id} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={staffPermsInput.includes(p.id)}
                        onChange={e =>
                          setStaffPermsInput(prev =>
                            e.target.checked ? [...prev, p.id] : prev.filter(x => x !== p.id)
                          )
                        }
                      />
                      <span>{p.label}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleSaveStaffMember}
                  className="btn-glass px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
                >
                  + บันทึกสิทธิ์ทีมงาน
                </button>

                {staffMembers.length > 0 && (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pt-2 border-t border-white/[0.08]">
                    {staffMembers.map(st => (
                      <div
                        key={st.discordUserId}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {st.displayName} · <span className="text-sky-300">{st.role}</span>
                          </div>
                          <div className="text-[10px] text-zinc-400 font-mono truncate">
                            {st.discordUserId} · {st.permissions.join(', ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`ลบทีมงาน ${st.displayName}`}
                          onClick={() => handleDeleteStaffMember(st.discordUserId)}
                          className="text-rose-300 hover:text-rose-200 p-1 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="glass-panel rounded-[26px] p-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-300" />
                    <span>บันทึกการทำงานย้อนหลัง (Audit Logs · {auditLogs.length})</span>
                  </h2>
                  {auditLogs.length > 0 && (
                    <button
                      type="button"
                      onClick={handleExportAuditLogsCsv}
                      className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>ส่งออก CSV</span>
                    </button>
                  )}
                </div>
                {auditLogs.length === 0 ? (
                  <p className="text-xs text-zinc-400">ยังไม่มีประวัติการทำงาน</p>
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto">
                    {auditLogs.map(lg => (
                      <div key={lg.id} className="p-2.5 rounded-xl bg-white/[0.035] border border-white/[0.08] text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white truncate">{lg.summary || lg.action}</span>
                          <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                            {new Date(lg.createdAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}
                          </span>
                        </div>
                        <div className="text-[10px] text-zinc-400 mt-0.5">
                          โดย {lg.actorTag} ({lg.actorRole}) · {lg.action}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Ticket Transcript Modal */}
      {transcriptModalTicket && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setTranscriptModalTicket(null);
          }}
        >
          <div className="glass-panel-elevated w-full max-w-2xl rounded-3xl p-5 sm:p-6 space-y-4 max-h-[88vh] flex flex-col">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-white">
                  ประวัติแชท Ticket #{transcriptModalTicket.channelId}
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  หัวข้อ: {transcriptModalTicket.topic} · ผู้เปิด: {transcriptModalTicket.openerTag}
                  {transcriptModalTicket.closedBy ? ` · ปิดโดย ${transcriptModalTicket.closedBy}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadTranscriptTxt(transcriptModalTicket)}
                  className="btn-glass px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>โหลด .txt</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTranscriptModalTicket(null)}
                  aria-label="ปิดประวัติแชท"
                  className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 rounded-2xl bg-black/45 border border-white/10 p-4 text-xs">
              {(transcriptModalTicket.transcript || []).length === 0 ? (
                <p className="text-zinc-400 text-center py-8">ไม่มีข้อความที่ถูกบันทึกไว้ในตั๋วนี้</p>
              ) : (
                (transcriptModalTicket.transcript || []).map((entry, idx) => (
                  <div key={idx} className="space-y-0.5 pb-2 border-b border-white/[0.06] last:border-b-0">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className={`font-bold ${entry.isBot ? 'text-sky-300' : 'text-white'}`}>
                        {entry.authorTag}
                      </span>
                      <span className="font-mono text-zinc-500">
                        {new Date(entry.createdAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}
                      </span>
                    </div>
                    {entry.content && <p className="text-zinc-200 whitespace-pre-wrap">{entry.content}</p>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Resolve Claim Modal */}
      {resolvingClaim && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setResolvingClaim(null);
          }}
        >
          <div className="glass-panel-elevated max-w-md w-full rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-white">จัดการคำขอเคลม #{resolvingClaim.id}</h3>
              <button
                type="button"
                onClick={() => setResolvingClaim(null)}
                aria-label="ปิดหน้าต่างเคลม"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-zinc-300">สาเหตุ: {resolvingClaim.reason}</div>
            <input
              type="text"
              value={claimManualKey}
              onChange={e => setClaimManualKey(e.target.value)}
              placeholder="กรอกคีย์/ไอดีทดแทนใหม่ (ถ้าไม่ดึงสต็อกอัตโนมัติ)"
              className="glass-input w-full rounded-full px-4 py-2 text-xs font-mono"
            />
            <input
              type="text"
              value={claimAdminNote}
              onChange={e => setClaimAdminNote(e.target.value)}
              placeholder="หมายเหตุถึงลูกค้า (ไม่บังคับ)"
              className="glass-input w-full rounded-full px-4 py-2 text-xs"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleResolveClaim(resolvingClaim.id, 'approve_manual')}
                className="btn-glow-white flex-1 py-2 rounded-full text-xs font-extrabold cursor-pointer"
              >
                ส่งคีย์ทดแทน
              </button>
              <button
                type="button"
                onClick={() => handleResolveClaim(resolvingClaim.id, 'reject')}
                className="px-4 py-2 rounded-full bg-rose-500/25 text-rose-100 text-xs font-bold cursor-pointer"
              >
                ปฏิเสธคำขอ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Refund Modal */}
      {refundTargetOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setRefundTargetOrder(null);
          }}
        >
          <div className="glass-panel-elevated max-w-md w-full rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-white">ยืนยันคืนเงินเข้า Wallet</h3>
              <button
                type="button"
                onClick={() => setRefundTargetOrder(null)}
                aria-label="ปิดหน้าต่างคืนเงิน"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-300">
              คืนยอด <strong className="text-white font-mono">฿{refundTargetOrder.paidAmount || refundTargetOrder.price}</strong>{' '}
              สำหรับออเดอร์ <strong className="font-mono text-white">{refundTargetOrder.ref}</strong> เข้ากระเป๋าเว็บของลูกค้า
            </p>
            <input
              type="text"
              value={refundReason}
              onChange={e => setRefundReason(e.target.value)}
              placeholder="เหตุผลการคืนเงิน"
              className="glass-input w-full rounded-full px-4 py-2 text-xs"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setRefundTargetOrder(null)}
                className="btn-glass px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleConfirmRefundOrder}
                className="btn-glow-white flex-1 py-2 rounded-full text-xs font-extrabold cursor-pointer"
              >
                ยืนยันคืนเงินเข้า Wallet
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Backup Dry-Run Restore Confirmation Modal */}
      {backupPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setBackupPreview(null);
          }}
        >
          <div className="glass-panel-elevated max-w-md w-full rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-white">ตรวจสอบไฟล์สำรองก่อนกู้คืน (Dry-Run)</h3>
              <button
                type="button"
                onClick={() => setBackupPreview(null)}
                aria-label="ปิดหน้าต่างกู้คืน"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-400">สินค้าในไฟล์สำรอง</span>
                <strong className="font-mono text-white">{backupPreview.summary.stockCount} รายการ</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">คูปองส่วนลด</span>
                <strong className="font-mono text-white">{backupPreview.summary.couponCount} รายการ</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">การตั้งค่าเซิร์ฟเวอร์</span>
                <strong className="font-mono text-white">{backupPreview.summary.guildSettingsCount} เซิร์ฟ</strong>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setBackupPreview(null)}
                className="btn-glass px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={restoringBackup}
                onClick={handleApplyBackupRestore}
                className="btn-glow-white flex-1 py-2 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {restoringBackup ? 'กำลังกู้คืน...' : 'ยืนยันกู้คืนข้อมูลทันที'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slip Proof Lightbox Modal */}
      {slipPreviewUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setSlipPreviewUrl('');
          }}
        >
          <div className="glass-panel-elevated max-w-md w-full rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white">หลักฐานภาพประกอบ</span>
              <button
                type="button"
                onClick={() => setSlipPreviewUrl('')}
                aria-label="ปิดรูปหลักฐาน"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-2xl overflow-hidden bg-black/60 border border-white/10 max-h-[72vh] flex items-center justify-center">
              <img src={slipPreviewUrl} alt="หลักฐานประกอบ" className="max-h-[70vh] w-auto object-contain" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
