import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BRAND_AVATAR_URL, BRAND_COVER_URL } from '../utils/brand';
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
  EyeOff,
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
import {
  canSeeAdminSection,
  canSeeOwnerArea,
  dedupeById,
  imagePathLabel,
  isRoleShopStepReady,
  isSuspiciouslyEmptyOwnerLoad,
  productCodeLabel,
  searchAdminNavItems,
  shortIdLabel,
  thaiInternalText,
  thaiStaffPerm,
  thaiStaffRole,
  type RoleShopItemLike
} from '../utils/adminAccess';
import { mergeBulkStockText } from '../utils/bulkStock';
import {
  pickRoleShopPanelChannel,
  suggestRoleShopItemsWithWarnings,
  validateRoleShopDraft
} from '../utils/roleShopSetup';
import { displayLegacyTestName } from '../utils/displayNames';
import { downloadCsvFile } from '../utils/engagement';
import { AdminUpgradeHub } from '../components/AdminUpgradeHub';
import { DataHealthBanner } from '../components/DataHealthBanner';
import { RenewalCenter } from '../components/RenewalCenter';
import { SectionSkeleton } from '../components/LoadingSkeleton';
import { DiscordUserPicker } from '../components/DiscordUserPicker';
import { GuildCleanupPanel } from '../components/GuildCleanupPanel';
import {
  AdminConfirmModal,
  AdminEmptyState,
  AdminPagination,
  AdminUndoToast,
  MaskedValue,
  type AdminConfirmRequest,
  type AdminUndoToastState
} from '../components/AdminConfirm';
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
  textChannels: GuildChannelOption[];
  categories: GuildCategoryOption[];
  roles: GuildRoleOption[];
}

// ---- ป้ายชื่อในช่องเลือกห้อง/ยศ ----
// เซิร์ฟเวอร์ใหญ่ ๆ มีห้องชื่อเดียวกันหลายหมวด ยศชื่อเดียวกันหลายตัว
// ถ้า backend ส่ง label ที่แยกให้แล้วมา ใช้ label นั้นตรง ๆ
// ถ้าไม่ส่ง หน้าเว็บแยกเองจากหมวดของห้อง ลำดับ/สี/จำนวนสมาชิกของยศ
// สุดท้ายถ้ายังแยกไม่ออก เติมรหัสท้ายให้รู้ว่าเป็นตัวไหน
export interface GuildChannelOption {
  id: string;
  name: string;
  label?: string;
  parentId?: string;
  parentName?: string;
  categoryName?: string;
  position?: number;
}

export interface GuildCategoryOption {
  id: string;
  name: string;
  label?: string;
  position?: number;
}

export interface GuildRoleOption {
  id: string;
  name: string;
  label?: string;
  color?: string;
  position?: number;
  memberCount?: number;
  dangerous?: boolean;
  dangerousPermissions?: string[];
}

function normalizeOptionName(name: string | null | undefined): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function optionIdTail(id: string | null | undefined): string {
  const value = String(id || '').trim();
  return value.length > 4 ? value.slice(-4) : value;
}

function sameNameOptions<T extends { name: string }>(item: T, list: T[]): T[] {
  const key = normalizeOptionName(item.name);
  return list.filter(other => normalizeOptionName(other.name) === key);
}

function channelParentLabel(
  channel: GuildChannelOption,
  categories: GuildCategoryOption[]
): string {
  const fromBackend = String(channel.parentName || channel.categoryName || '').trim();
  if (fromBackend) return fromBackend;
  const parent = categories.find(c => c.id && c.id === channel.parentId);
  if (!parent) return '';
  if (String(parent.label || '').trim()) return String(parent.label).trim();
  // หมวดชื่อซ้ำกันเอง ต้องเติมรหัสท้ายของหมวดด้วย ไม่งั้นแยกห้องไม่ออกอยู่ดี
  return sameNameOptions(parent, categories).length > 1
    ? `${parent.name} (หมวดรหัสท้าย ${optionIdTail(parent.id)})`
    : parent.name;
}

export function channelOptionLabel(
  channel: GuildChannelOption,
  channels: GuildChannelOption[],
  categories: GuildCategoryOption[] = []
): string {
  const backendLabel = String(channel.label || '').trim();
  if (backendLabel) return backendLabel;
  const base = `# ${channel.name}`;
  const dupes = sameNameOptions(channel, channels);
  if (dupes.length <= 1) return base;
  const parentLabel = channelParentLabel(channel, categories);
  const sameParentCount = parentLabel
    ? dupes.filter(other => channelParentLabel(other, categories) === parentLabel).length
    : 0;
  if (parentLabel && sameParentCount === 1) return `${base} · หมวด ${parentLabel}`;
  if (parentLabel) return `${base} · หมวด ${parentLabel} · รหัสท้าย ${optionIdTail(channel.id)}`;
  return `${base} · รหัสท้าย ${optionIdTail(channel.id)}`;
}

export function roleOptionLabel(
  role: GuildRoleOption,
  roles: GuildRoleOption[],
  options: { dangerousNote?: boolean } = {}
): string {
  const dangerousNote =
    options.dangerousNote !== false && role.dangerous ? ' ⛔ สิทธิ์ผู้ดูแล ห้ามแจก/ขาย' : '';
  const backendLabel = String(role.label || '').trim();
  if (backendLabel) {
    return dangerousNote && !backendLabel.includes('ห้าม') ? `${backendLabel}${dangerousNote}` : backendLabel;
  }
  const base = `@${role.name}`;
  const dupes = sameNameOptions(role, roles);
  if (dupes.length <= 1) return `${base}${dangerousNote}`;

  const distinguisher = (r: GuildRoleOption): string[] => {
    const parts: string[] = [];
    if (typeof r.position === 'number' && Number.isFinite(r.position)) {
      parts.push(`ลำดับยศ ${r.position}`);
    }
    if (typeof r.memberCount === 'number' && Number.isFinite(r.memberCount)) {
      parts.push(`สมาชิก ${r.memberCount.toLocaleString('th-TH')} คน`);
    }
    const color = String(r.color || '').trim();
    if (color && color.toLowerCase() !== '#000000' && color.toLowerCase() !== '#949ba4') {
      parts.push(`สี ${color}`);
    }
    return parts;
  };

  const parts = distinguisher(role);
  const candidate = parts.length ? `${base} · ${parts.join(' · ')}` : base;
  const stillAmbiguous = dupes.some(other => {
    if (other.id === role.id) return false;
    const otherParts = distinguisher(other);
    const otherCandidate = otherParts.length ? `${base} · ${otherParts.join(' · ')}` : base;
    return otherCandidate === candidate;
  });
  const separated = stillAmbiguous ? `${candidate} · รหัสท้าย ${optionIdTail(role.id)}` : candidate;
  return `${separated}${dangerousNote}`;
}

// เซิร์ฟเวอร์ชื่อซ้ำกันก็แยกด้วยรหัสท้ายเหมือนกัน ใช้ในช่องเลือกเซิร์ฟเวอร์
export function guildOptionLabel(
  guild: { id: string; name: string; label?: string; botPresent?: boolean },
  guilds: { id: string; name: string }[]
): string {
  const backendLabel = String(guild.label || '').trim();
  const status = guild.botPresent ? ' · มีบอทในเซิร์ฟแล้ว' : ' · ยังไม่มีบอทในเซิร์ฟ';
  if (backendLabel) return backendLabel;
  const dupes = sameNameOptions(guild, guilds);
  const base = dupes.length > 1 ? `${guild.name} · รหัสท้าย ${optionIdTail(guild.id)}` : guild.name;
  return `${base}${status}`;
}

// ---- สถานะคูปองที่โฆษณาบนหน้าแรก ----
// หน้าแรกสาธารณะซ่อนโค้ดที่หมดอายุ/ปิดอยู่/สิทธิ์หมดให้เองจากฝั่งเซิร์ฟเวอร์
// ตรงนี้บอกแอดมินให้เห็นชัดว่าโค้ดที่ตั้งไว้อยู่สถานะไหน และควรปิดทิ้งหรือยัง
export type PromoCouponState =
  | 'off'
  | 'live'
  | 'expired'
  | 'inactive'
  | 'exhausted'
  | 'missing'
  | 'unknown';

export interface PromoCouponStatus {
  state: PromoCouponState;
  code: string;
  expiresAt: string;
  remainingUses: number | null;
}

export function promoCouponStatus(
  code: string | null | undefined,
  coupons: (CouponRecord & { reservedCount?: number })[],
  nowMs: number = Date.now()
): PromoCouponStatus {
  const clean = String(code || '')
    .trim()
    .toUpperCase();
  if (!clean) return { state: 'off', code: '', expiresAt: '', remainingUses: null };
  if (!coupons.length) return { state: 'unknown', code: clean, expiresAt: '', remainingUses: null };
  const coupon = coupons.find(c => !c.guildId && String(c.code || '').trim().toUpperCase() === clean);
  if (!coupon) return { state: 'missing', code: clean, expiresAt: '', remainingUses: null };
  const expiresAt = String(coupon.expiresAt || '');
  const maxUses = Number(coupon.maxUses || 0);
  const used = Number(coupon.usedCount || 0) + Number(coupon.reservedCount || 0);
  const remainingUses = maxUses > 0 ? Math.max(0, maxUses - used) : null;
  if (!coupon.active) return { state: 'inactive', code: clean, expiresAt, remainingUses };
  if (expiresAt && Number.isFinite(Date.parse(expiresAt)) && Date.parse(expiresAt) < nowMs) {
    return { state: 'expired', code: clean, expiresAt, remainingUses };
  }
  if (remainingUses !== null && remainingUses <= 0) {
    return { state: 'exhausted', code: clean, expiresAt, remainingUses };
  }
  return { state: 'live', code: clean, expiresAt, remainingUses };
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
  image: BRAND_COVER_URL,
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
  { id: 'tickets', label: 'จัดการตั๋วช่วยเหลือ' },
  { id: 'claims', label: 'จัดการเคลมประกัน' },
  { id: 'refunds', label: 'คืนเงินเข้ากระเป๋าเงิน' }
];

// เกณฑ์สต็อกใกล้หมดใช้ค่าเดียวทั้งหน้า (ตรงกับป้าย "ใกล้หมด (≤2)" ในแถบงานด่วน)
// คัดเลขใบจาก Discord มาติดเครื่องหมาย `TEST-XXXX` หรือคัดเลขอ้างอิง
// สลิปจำลองมา ตัดให้เหลือเลขใบก่อนค้นและก่อนกรองบนจอ ไม่งั้นฐาน
// ค้นเจอแล้วแต่ตัวกรองบนจอตัดทิ้งจนเห็นว่าไม่พบ
const normalizeOrderQuery = (value: string) => {
  let q = String(value || '').trim().toLowerCase();
  q = q.replace(/^[`#\s]+/, '').replace(/[`\s]+$/, '').trim();
  if (q.startsWith('test-slip-')) q = q.slice('test-slip-'.length).trim();
  return q;
};

const LOW_STOCK_THRESHOLD = 2;
const ADMIN_PAGE_SIZE = 10;

const AI_PLAN_OPTIONS: { code: string; label: string }[] = [
  { code: 'free', label: 'ฟรี (5 พันโทเคน/เดือน)' },
  { code: 'ai_starter_50k', label: 'แพ็กเริ่มต้น (50 พันโทเคน/เดือน)' },
  { code: 'ai_pro_250k', label: 'แพ็กโปร (250 พันโทเคน/เดือน)' },
  { code: 'ai_ultra_1m', label: 'แพ็กใหญ่สุด (1 ล้านโทเคน/เดือน)' }
];

interface AiQuotaRow {
  guildId: string;
  guildName?: string;
  planCode: string;
  planName: string;
  monthlyTokenLimit: number;
  usedTokens: number;
  remainingTokens: number;
  resetAt?: string;
}

interface StoreBanRow {
  discordUserId: string;
  reason: string;
  bannedBy: string;
  createdAt: string;
}

interface AdminNavItem {
  id: string;
  label: string;
  keywords: string;
  tab: AdminSubTab;
  ownerOnly?: boolean;
  perm?: string;
}

// เมนูทุกแท็บรวมชุดเดียว ช่องค้นหาจะค้นข้ามแท็บตามสิทธิ์ที่เห็นได้
// ค้น "สินค้า" หรือ "สต็อก" จากแท็บตั้งค่าเซิร์ฟก็ต้องเจอเมนูสินค้าและสต็อกคีย์
const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { id: 'admin-guild-server', label: 'เลือกเซิร์ฟเวอร์', keywords: 'เซิร์ฟเวอร์ สิทธิ์ บันทึก ตั้งค่าเฉพาะเซิร์ฟ', tab: 'guild' },
  { id: 'admin-guild-identity', label: 'ชื่อบอทและร้านขายยศ', keywords: 'ชื่อบอท เบอร์รับเงิน ยศที่ขาย กระเป๋าเงิน', tab: 'guild' },
  { id: 'admin-guild-welcome', label: 'ต้อนรับและตั๋วช่วยเหลือ', keywords: 'ต้อนรับ welcome ticket ตั๋ว', tab: 'guild' },
  { id: 'admin-guild-cleanup', label: 'ลบห้องและยศ', keywords: 'ลบห้อง ลบยศ เคลียร์ห้อง เคลียร์ยศ สร้างห้องใช้งาน สร้างยศใช้งาน cleanup', tab: 'guild' },
  { id: 'admin-guild-analytics', label: 'สถิติประจำเซิร์ฟ', keywords: 'สถิติ รายได้', tab: 'guild' },
  { id: 'admin-guild-automod', label: 'ดูแลแชทอัตโนมัติและแต้มเลเวล', keywords: 'automod xp เลเวล เชิญเพื่อน กันสแปม', tab: 'guild' },
  { id: 'admin-guild-orders', label: 'คำสั่งซื้อยศ', keywords: 'ออเดอร์ยศ สลิป อนุมัติ', tab: 'guild' },
  { id: 'admin-guild-coupons', label: 'คูปองประจำเซิร์ฟ', keywords: 'คูปอง coupon ส่วนลด', tab: 'guild' },
  { id: 'admin-guild-grants', label: 'สิทธิ์ยศมีกำหนดเวลา', keywords: 'ยศ หมดอายุ', tab: 'guild' },
  { id: 'admin-guild-autoreply', label: 'ตอบกลับอัตโนมัติ', keywords: 'ตอบกลับ คำสั่ง', tab: 'guild' },
  { id: 'admin-owner-analytics', label: 'สรุปยอดขาย', keywords: 'ยอดขาย กราฟ วันนี้ หลังบ้านร้าน', tab: 'owner', ownerOnly: true },
  { id: 'admin-owner-hub', label: 'งานด่วนและข้อมูลลูกค้า', keywords: 'คิวงาน ลูกค้า แบน ค้นหา', tab: 'owner', perm: 'orders' },
  { id: 'admin-owner-customers', label: 'รายชื่อลูกค้า', keywords: 'ลูกค้า ค้นหา แบน กระเป๋าเงิน', tab: 'owner', perm: 'orders' },
  { id: 'admin-owner-quota', label: 'โควตา AI', keywords: 'โควตา ai อัปเกรด รีเซ็ต แพ็ก', tab: 'owner', ownerOnly: true },
  { id: 'admin-owner-bot', label: 'สถานะบอทหลัก', keywords: 'บอท เปิด ปิด รีสตาร์ต', tab: 'owner', ownerOnly: true },
  { id: 'admin-owner-coupons', label: 'เบอร์รับเงินและคูปอง', keywords: 'คูปอง coupon เบอร์รับเงิน', tab: 'owner', perm: 'coupons' },
  { id: 'admin-owner-arcade', label: 'เกมแจกรางวัลของร้าน', keywords: 'อาร์เคด เกม รางวัล แบน', tab: 'owner', perm: 'coupons' },
  { id: 'admin-owner-economy', label: 'เช็กอินและแนะนำเพื่อน', keywords: 'เช็กอิน โบนัส แนะนำเพื่อน', tab: 'owner', ownerOnly: true },
  { id: 'admin-owner-season', label: 'รางวัลซีซัน', keywords: 'ซีซัน รางวัล', tab: 'owner', ownerOnly: true },
  { id: 'admin-owner-site', label: 'ประกาศหน้าร้าน', keywords: 'ประกาศ ปรับปรุง', tab: 'owner', ownerOnly: true },
  { id: 'admin-owner-wallet', label: 'ปรับเครดิตกระเป๋าเงิน', keywords: 'กระเป๋าเงิน เติมเครดิต ปรับยอด ลูกค้า', tab: 'owner', ownerOnly: true },
  { id: 'admin-owner-stock', label: 'สินค้าและสต็อกคีย์', keywords: 'สินค้า สต็อก คีย์ สต็อกคีย์ เพิ่มสินค้า', tab: 'owner', perm: 'stock' },
  { id: 'admin-owner-claims', label: 'เคลมประกัน', keywords: 'เคลม ประกัน คีย์ทดแทน', tab: 'owner', perm: 'claims' },
  { id: 'admin-owner-orders', label: 'คำสั่งซื้อ', keywords: 'ออเดอร์ สลิป ส่งของ คืนเงิน', tab: 'owner', perm: 'orders' },
  { id: 'admin-owner-staff', label: 'ทีมงานและสิทธิ์', keywords: 'ทีมงาน สิทธิ์ บทบาท', tab: 'owner', ownerOnly: true },
  { id: 'admin-owner-audit', label: 'บันทึกการทำงาน', keywords: 'ประวัติ บันทึก ย้อนหลัง', tab: 'owner', ownerOnly: true },
  { id: 'admin-invite', label: 'เชิญบอทและคำสั่ง', keywords: 'เชิญบอท คำสั่ง', tab: 'invite' }
];

// ใบจำลองแยกยอดขายจริงทุกตัวส่งออกและยอดลูกค้า เกณฑ์เดียวกับฝั่งเซิร์ฟเวอร์
const isSimulatedAdminOrder = (o: any): boolean => Boolean(
  o?.isTest || o?.testMode || /^TEST-/i.test(String(o?.ref || ''))
  || /^TEST-SLIP-/i.test(String(o?.slipRef || ''))
  || String(o?.status || '').endsWith('_test')
  || /(^|[^A-Za-z])TEST([^A-Za-z]|$)|จำลอง|ทดสอบ/i.test(String(o?.testReason || ''))
  || /(^|[^A-Za-z])TEST([^A-Za-z]|$)|จำลอง|ทดสอบ/i.test(String(o?.couponCode || ''))
);

const ORDER_STATUS_THAI: Record<string, { label: string; cls: string }> = {
  pending_payment: { label: 'รอจ่ายเงิน', cls: 'text-zinc-300' },
  pending_review: { label: 'สลิปรอตรวจ', cls: 'text-amber-300 font-bold' },
  paid: { label: 'จ่ายแล้ว', cls: 'text-sky-300' },
  delivered: { label: 'ส่งแล้ว', cls: 'text-emerald-300' },
  cancelled: { label: 'ยกเลิกแล้ว', cls: 'text-rose-300' }
};

export function BotAdminPage({ initialTab = 'guild' }: BotAdminPageProps) {
  const { auth, authChecked, selectedGuildId, setSelectedGuildId, openAuthModal, startDiscordOAuth, openGuildShop, refreshWallet, refreshGuilds, applyWalletBalance, showToast } =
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
  const [guildLoading, setGuildLoading] = useState(false);
  const [guildLoadedOnce, setGuildLoadedOnce] = useState(false);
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
  const [unlocking, setUnlocking] = useState(false);
  const [botRunning, setBotRunning] = useState<boolean | null>(null);
  const [ownerLoading, setOwnerLoading] = useState(false);
  const [ownerLoadedOnce, setOwnerLoadedOnce] = useState(false);
  const [botTag, setBotTag] = useState('');
  // รุ่นกับรหัสเครื่องของบอทตัวที่ตอบ เทียบกับรุ่นเว็บได้เลย
  const [botIdentity, setBotIdentity] = useState('');
  // สถานะบอทชุดเดียวจากเซิร์ฟเวอร์ (ออนไลน์/กำลังเชื่อม/ค้าง/รอเชื่อมใหม่)
  const [botStatus, setBotStatus] = useState<{
    state: string; labelTh: string; messageTh: string; online: boolean; canRetry: boolean;
  } | null>(null);
  const [shopConfig, setShopConfig] = useState<{
    WalletPhone: string; ProfitPercent: number;
    MainGuildId: string; Role_Customer_ID: string; Role_PlanPro_ID: string; Role_PlanStudio_ID: string;
  }>({
    WalletPhone: '',
    ProfitPercent: 50,
    MainGuildId: '',
    Role_Customer_ID: '',
    Role_PlanPro_ID: '',
    Role_PlanStudio_ID: ''
  });
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  // ตัวเลข funnel ขายของ 30 วัน แยกเว็บ/Discord ของจำลองแยกถัง
  const [shopFunnel, setShopFunnel] = useState<{
    real: Record<string, { labelTh: string; steps: Array<{ step: string; labelTh: string; events: number; actors: number; valueThb: number; conversionFromPrevPercent: number | null }> }>;
    simulated: { labelTh: string; channels: Record<string, { labelTh: string; steps: Array<{ step: string; labelTh: string; events: number }> }> };
    noteTh: string;
  } | null>(null);
  const [adminOrders, setAdminOrders] = useState<WebOrder[]>([]);
  const [guildOrders, setGuildOrders] = useState<WebOrder[]>([]);
  const [guildOrderQuery, setGuildOrderQuery] = useState('');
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
  const [newCouponPublic, setNewCouponPublic] = useState(false);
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
    firstPrizeLabel: 'คูปองลด 20% + ฿30 เข้ากระเป๋าเงิน',
    secondPrizeLabel: 'คูปองลด 15% + ฿15 เข้ากระเป๋าเงิน',
    thirdPrizeLabel: 'คูปองลด 10% + ฿10 เข้ากระเป๋าเงิน'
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
      orderCount?: number;
      realOrderCount?: number;
      simulatedOrderCount?: number;
      realPaidOrders?: number;
      realRevenue?: number;
      simulatedPaidOrders?: number;
      simulatedRevenue?: number;
      walletAccountCount?: number;
      walletTotalSatang?: number;
      guildWalletAccountCount?: number;
      guildWalletTotalSatang?: number;
      stockKeysOmitted?: number;
    };
  } | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [backupPassword, setBackupPassword] = useState('');
  const [backupPasswordConfirm, setBackupPasswordConfirm] = useState('');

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
  // โค้ดคูปองที่บันทึกจริงบนหน้าแรก แยกจากช่องที่กำลังพิมพ์แก้อยู่
  // สถานะและปุ่มปิดทันทีอ้างอิงตัวที่บันทึกจริงเท่านั้น
  const [savedPromoCodes, setSavedPromoCodes] = useState<{ promo: string; event: string }>({
    promo: '',
    event: ''
  });
  // เดินเวลาไว้เช็กคูปองหมดอายุเอง หน้าแอดมินเปิดค้างไว้สถานะจะเปลี่ยนตามเวลา
  const [siteConfigNowMs, setSiteConfigNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (subTab !== 'owner') return;
    const timer = window.setInterval(() => setSiteConfigNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [subTab]);

  const [walletAdjustUserId, setWalletAdjustUserId] = useState('');
  const [walletAdjustUserLabel, setWalletAdjustUserLabel] = useState('');
  const [walletAdjustDelta, setWalletAdjustDelta] = useState('0');
  const [walletAdjustReason, setWalletAdjustReason] = useState('แอดมินปรับยอดเครดิตหน้าร้าน');
  const [savingWalletAdjust, setSavingWalletAdjust] = useState(false);
  const [walletAdjustResult, setWalletAdjustResult] = useState<{
    label: string;
    previous: number;
    balance: number;
    delta: number;
    requestRef?: string;
    duplicate?: boolean;
  } | null>(null);
  // เลขอ้างอิงของรายการปรับยอดที่กำลังกดยืนยัน เน็ตหลุดแล้วกดซ้ำใช้เลขเดิม
  // ยอดจึงไม่ขยับซ้ำ รายการใหม่หรือเลิกทำค่อยสร้างเลขใหม่
  const pendingWalletAdjustRef = useRef<{ key: string; requestRef: string } | null>(null);
  const walletAdjustRequestRef = (key: string) => {
    if (pendingWalletAdjustRef.current?.key === key) return pendingWalletAdjustRef.current.requestRef;
    const requestRef = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? `ADJ-${crypto.randomUUID()}`
      : `ADJ-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    pendingWalletAdjustRef.current = { key, requestRef };
    return requestRef;
  };
  const [customerRefreshKey, setCustomerRefreshKey] = useState(0);

  const [adminOrderQuery, setAdminOrderQuery] = useState('');
  const [adminOrderFilter, setAdminOrderFilter] = useState<
    'all' | 'pending_payment' | 'pending_review' | 'paid' | 'delivered' | 'cancelled' | 'service'
  >('all');
  const [adminOrderPage, setAdminOrderPage] = useState(1);

  // ยืนยันก่อนทำ + เลิกทำ (modal/toast ของเราเอง ไม่ใช้ window.confirm)
  const [confirmRequest, setConfirmRequest] = useState<AdminConfirmRequest | null>(null);
  const [undoToast, setUndoToast] = useState<AdminUndoToastState | null>(null);
  // ค้นหากลาง + เมนูส่วนต่าง ๆ
  const [navQuery, setNavQuery] = useState('');
  const [activeSection, setActiveSection] = useState('admin-guild-identity');
  // หน้าแอดมินยาวมาก ค่าเริ่มต้นโชว์ทีละส่วน กดสลับเป็นดูทั้งหมดได้จากเมนูซ้าย
  const [focusMode, setFocusMode] = useState(true);
  // ส่วนลบห้อง/ยศพับไว้ก่อนเสมอ กดเมนูหรือกดหัวส่วนถึงจะเปิด
  const [cleanupOpen, setCleanupOpen] = useState(false);
  // ปิดบังข้อมูลอ่อนไหวบนหน้าจอ (แสดงชั่วคราวเมื่อกด)
  const [showGuildPhone, setShowGuildPhone] = useState(false);
  const [showShopPhone, setShowShopPhone] = useState(false);
  const [showStockKeys, setShowStockKeys] = useState(false);
  const [cleaningUploads, setCleaningUploads] = useState(false);
  // โควตา AI + รายชื่อแบนร้านค้า (อ่านจาก API ที่มีอยู่)
  const [aiQuotas, setAiQuotas] = useState<AiQuotaRow[]>([]);
  const [aiQuotaGuilds, setAiQuotaGuilds] = useState<{ id: string; name: string; memberCount?: number }[]>([]);
  const [quotaGuildId, setQuotaGuildId] = useState('');
  const [quotaPlanCode, setQuotaPlanCode] = useState('');
  const [quotaLoaded, setQuotaLoaded] = useState(false);
  const [storeBans, setStoreBans] = useState<StoreBanRow[]>([]);
  // ลูกค้า (สรุปจากออเดอร์ล่าสุดที่โหลดมา) ค้นหา/กรอง/แบ่งหน้า
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerStatusFilter, setCustomerStatusFilter] = useState<
    'all' | 'pending_payment' | 'pending_review' | 'paid' | 'delivered' | 'cancelled' | 'banned'
  >('all');
  const [customerPage, setCustomerPage] = useState(1);
  // ชุดยศที่ขายที่บันทึกจริงล่าสุด ใช้ตัดสินขั้นตอนที่ 3 (เลือกยศค้างไว้ยังไม่นับ)
  const [savedRoleShopItems, setSavedRoleShopItems] = useState<RoleShopItemLike[]>([]);
  const [showStockImageUrl, setShowStockImageUrl] = useState(false);
  const [showWelcomeImageUrl, setShowWelcomeImageUrl] = useState(false);
  const guildLoadSeqRef = useRef(0);
  const selectedGuildIdRef = useRef(selectedGuildId);
  selectedGuildIdRef.current = selectedGuildId;
  const ownerLoadSeqRef = useRef(0);
  const ownerRetriedRef = useRef(false);

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  const showOwnerTab = canSeeOwnerArea(auth, adminUnlocked);
  // เปิดลิงก์หลังบ้านตรง ๆ แต่ไม่มีสิทธิ์ ให้ตกไปแท็บเชิญบอท ไม่โชว์โครงหลังบ้าน
  const effectiveSubTab: AdminSubTab = subTab === 'owner' && !showOwnerTab ? 'invite' : subTab;
  const guildFirstLoading = guildLoading && !guildLoadedOnce;
  const guildEmptyTitle = (emptyTitle: string) =>
    guildFirstLoading ? 'กำลังโหลดข้อมูลเซิร์ฟ…' : emptyTitle;
  const ownerEmptyTitle = (emptyTitle: string) =>
    ownerLoadedOnce ? emptyTitle : 'กำลังโหลดข้อมูลหลังบ้าน…';

  const hasPerm = useCallback(
    (perm: string) => Boolean(ownerAuthInfo.isOwner || ownerAuthInfo.permissions.includes(perm)),
    [ownerAuthInfo]
  );

  const adminHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (adminToken) h['Authorization'] = `Bearer ${adminToken}`;
    return h;
  }, [adminToken]);

  const askConfirm = useCallback((request: AdminConfirmRequest) => {
    setConfirmRequest(request);
  }, []);

  const showUndo = useCallback(
    (message: string, onUndo: () => void | Promise<void>, undoLabel = 'เลิกทำ') => {
      setUndoToast({ id: Date.now(), message, undoLabel, onUndo });
    },
    []
  );

  const loadGuildData = useCallback(async () => {
    if (!auth?.authenticated || !selectedGuildId) {
      setGuildLoading(false);
      return;
    }
    // สลับเซิร์ฟเร็ว ๆ ผลโหลดของเซิร์ฟเก่าห้ามทับข้อมูลเซิร์ฟที่เลือกอยู่
    const seq = ++guildLoadSeqRef.current;
    const guildId = selectedGuildId;
    setGuildLoading(true);
    try {
      const q = `guildId=${encodeURIComponent(guildId)}`;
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
      if (seq !== guildLoadSeqRef.current) return;

      if (setJson?.ok && setJson.settings) {
        const loaded: GuildSettings = {
          ...DEFAULT_SETTINGS,
          ...setJson.settings,
          guildId,
          automod: { ...DEFAULT_AUTOMOD, ...(setJson.settings.automod || {}) },
          leveling: { ...DEFAULT_LEVELING, ...(setJson.settings.leveling || {}) }
        };
        setSettings(loaded);
        setSavedRoleShopItems(Array.isArray(loaded.roleShopItems) ? loaded.roleShopItems : []);
      }
      if (resJson?.ok) {
        // ห้อง/หมวด/ยศที่ซ้ำกันตามรหัสให้เหลือรายการเดียว
        const channels = dedupeById<GuildChannelOption>(Array.isArray(resJson.textChannels) ? resJson.textChannels : []);
        setResources({
          textChannels: channels,
          categories: dedupeById<GuildCategoryOption>(Array.isArray(resJson.categories) ? resJson.categories : []),
          roles: dedupeById<GuildRoleOption>(Array.isArray(resJson.roles) ? resJson.roles : [])
        });
        // ไม่เลือกห้องส่งแผงขายยศให้เอง ผู้ใช้ต้องเลือกเองก่อนส่ง
        setRolePanelChannelId(prev => (prev && channels.some(c => c.id === prev) ? prev : ''));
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
    } catch {
    } finally {
      if (seq === guildLoadSeqRef.current) {
        setGuildLoading(false);
        setGuildLoadedOnce(true);
      }
    }
  }, [auth?.authenticated, selectedGuildId]);

  // หลังลบ/สร้างห้องหรือยศใหม่ รายการจาก Discord มักมาช้ากว่าคำตอบแรก
  // โหลดเต็มหนึ่งรอบ แล้วตามเก็บเฉพาะห้อง/หมวด/ยศอีกสามรอบแบบไม่ใช้แคช
  // รายการที่เพิ่งสร้างจะโผล่เอง ไม่ต้องรีเฟรชหน้า และไม่ทับแบบฟอร์มที่แก้ค้างไว้
  const refreshGuildResourcesAfterChange = useCallback(async () => {
    const guildId = selectedGuildId;
    if (!guildId) return;
    await loadGuildData();
    for (const waitMs of [700, 1600, 3200]) {
      await new Promise(resolve => window.setTimeout(resolve, waitMs));
      if (selectedGuildIdRef.current !== guildId) return;
      try {
        const res = await fetch(
          `/api/bot/guild-resources?guildId=${encodeURIComponent(guildId)}&fresh=${Date.now()}`,
          { credentials: 'include', cache: 'no-store' }
        );
        const json = await res.json().catch(() => null);
        if (!json?.ok || selectedGuildIdRef.current !== guildId) continue;
        const channels = dedupeById<GuildChannelOption>(
          Array.isArray(json.textChannels) ? json.textChannels : []
        );
        setResources({
          textChannels: channels,
          categories: dedupeById<GuildCategoryOption>(
            Array.isArray(json.categories) ? json.categories : []
          ),
          roles: dedupeById<GuildRoleOption>(Array.isArray(json.roles) ? json.roles : [])
        });
        setRolePanelChannelId(prev => (prev && channels.some(c => c.id === prev) ? prev : ''));
      } catch {
        // รอบถัดไปยังลองต่อให้เอง
      }
    }
  }, [loadGuildData, selectedGuildId]);

  const loadOwnerConsole = useCallback(async () => {
    // โหลดซ้อนกันหลายรอบ (ปลดล็อก + สลับแท็บ) ให้ผลรอบล่าสุดเท่านั้นที่เขียนลงจอ
    const seq = ++ownerLoadSeqRef.current;
    setOwnerLoading(true);
    try {
      const statusRes = await fetch('/api/admin/auth-status', {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : {},
        credentials: 'include'
      });
      const st = await statusRes.json();
      if (seq !== ownerLoadSeqRef.current) return;
      setAdminUnlocked(Boolean(st.authenticated));
      const isOwner = Boolean(st.isOwner);
      const perms = Array.isArray(st.permissions) ? st.permissions : [];
      setOwnerAuthInfo({
        isOwner,
        role: String(st.role || (isOwner ? 'owner' : 'none')),
        permissions: perms
      });
      if (!st.authenticated) {
        setOwnerLoadedOnce(true);
        return;
      }

      const can = (p: string) => isOwner || perms.includes(p);
      const safeJson = (url: string, enabled: boolean) =>
        enabled
          ? fetch(url, { headers: adminHeaders(), credentials: 'include' })
              .then(r => r.json().catch(() => null))
              .catch(() => null)
          : Promise.resolve(null);

      const [bj, cj, oj, sj, aj, cpj, arcJ, econJ, seaJ, clj, stfJ, audJ, scJson, quotaJ, banJ, funnelJ] = await Promise.all([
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
        safeJson('/api/admin/site-config', isOwner),
        safeJson('/api/admin/ai-quotas', isOwner),
        safeJson('/api/admin/store-bans', isOwner),
        safeJson('/api/admin/analytics-ops?days=30', isOwner)
      ]);
      if (seq !== ownerLoadSeqRef.current) return;

      const botStatusKnown = Boolean(bj && typeof bj.running === 'boolean');
      if (botStatusKnown) {
        setBotRunning(Boolean(bj.running));
        setBotTag(String(bj.botTag || ''));
        setBotIdentity([
          bj.botVersion ? `บอทรุ่น ${bj.botVersion}` : '',
          bj.instanceId ? `เครื่อง ${bj.instanceId}` : '',
          bj.versionMatch === false ? `เว็บรุ่น ${bj.appVersion || ''} ไม่ตรงกัน` : ''
        ].filter(Boolean).join(' · '));
        if (bj.status && typeof bj.status === 'object') setBotStatus(bj.status);
      } else if (isOwner) {
        setBotRunning(null);
        setBotStatus({
          state: 'unknown',
          labelTh: 'เช็กสถานะไม่ได้',
          messageTh: 'เชื่อมต่อเซิร์ฟเวอร์เพื่อเช็กสถานะบอทไม่ได้ตอนนี้ อย่าเพิ่งเชื่อว่าบอทปกติ ลองโหลดหน้าใหม่',
          online: false,
          canRetry: false
        });
      }
      if (cj?.ok && cj.config) {
        setShopConfig({
          WalletPhone: String(cj.config.WalletPhone || ''),
          ProfitPercent: Number(cj.config.ProfitPercent || 50),
          MainGuildId: String(cj.config.MainGuildId || ''),
          Role_Customer_ID: String(cj.config.Role_Customer_ID || ''),
          Role_PlanPro_ID: String(cj.config.Role_PlanPro_ID || ''),
          Role_PlanStudio_ID: String(cj.config.Role_PlanStudio_ID || '')
        });
      }
      if (oj?.ok && Array.isArray(oj.orders)) setAdminOrders(oj.orders);
      if (sj?.ok && Array.isArray(sj.products)) setAdminStock(sj.products);
      if (aj?.ok && aj.analytics) setAnalytics(aj.analytics);
      if (funnelJ?.ok && funnelJ.analytics?.shopFunnel) setShopFunnel(funnelJ.analytics.shopFunnel);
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
      if (scJson?.ok && scJson.config) {
        setSiteConfig(scJson.config);
        setSavedPromoCodes({
          promo: String(scJson.config.promoCouponCode || ''),
          event: String(scJson.config.eventCouponCode || '')
        });
      }
      if (quotaJ?.ok) {
        setQuotaLoaded(true);
        const quotas: AiQuotaRow[] = Array.isArray(quotaJ.quotas) ? quotaJ.quotas : [];
        if (Array.isArray(quotaJ.quotas)) setAiQuotas(quotas);
        if (Array.isArray(quotaJ.guilds)) {
          const guilds = dedupeById<{ id: string; name: string; memberCount?: number }>(quotaJ.guilds);
          setAiQuotaGuilds(guilds);
          setQuotaGuildId(prev => (prev && guilds.some(g => g.id === prev) ? prev : guilds[0]?.id || ''));
        }
      }
      if (banJ?.ok && Array.isArray(banJ.bans)) setStoreBans(banJ.bans);

      // โหลดครั้งแรกแล้วว่างทุกอย่างผิดปกติ ลองโหลดซ้ำเองอีกครั้งเดียวก่อนโชว์เลขศูนย์
      const suspicious = isSuspiciouslyEmptyOwnerLoad({
        authenticated: true,
        orders: oj?.ok && Array.isArray(oj.orders) ? oj.orders.length : 0,
        coupons: cpj?.ok && Array.isArray(cpj.coupons) ? cpj.coupons.length : 0,
        stock: sj?.ok && Array.isArray(sj.products) ? sj.products.length : 0,
        hasAnalytics: Boolean(aj?.ok && aj.analytics),
        botStatusKnown: isOwner ? botStatusKnown : true
      });
      if (suspicious && !ownerRetriedRef.current) {
        ownerRetriedRef.current = true;
        window.setTimeout(() => {
          void loadOwnerConsole();
        }, 900);
        return;
      }
      ownerRetriedRef.current = false;
      setOwnerLoadedOnce(true);
    } catch {
      if (seq === ownerLoadSeqRef.current) setOwnerLoadedOnce(true);
    } finally {
      if (seq === ownerLoadSeqRef.current) setOwnerLoading(false);
    }
  }, [adminToken, adminHeaders]);

  useEffect(() => {
    loadGuildData();
  }, [loadGuildData]);

  useEffect(() => {
    if (subTab === 'owner') loadOwnerConsole();
  }, [subTab, loadOwnerConsole]);

  // ค้นเลขออเดอร์ให้ถามฐานตรง ๆ ใบจำลองเพิ่งสร้างใน Discord จะได้เจอ
  // ทันที ไม่ต้องรีเฟรชหน้าเพราะรายการบนจอโหลดมาก่อนใบนั้นเกิด
  useEffect(() => {
    const q = normalizeOrderQuery(adminOrderQuery);
    if (subTab !== 'owner' || q.length < 3) return;
    const timer = window.setTimeout(() => {
      fetch(`/api/admin/orders?q=${encodeURIComponent(q)}`, {
        headers: adminHeaders(),
        credentials: 'include',
        cache: 'no-store'
      })
        .then(r => r.json().catch(() => null))
        .then(data => {
          if (!data?.ok || !Array.isArray(data.orders)) return;
          setAdminOrders(prev => {
            const byRef = new Map(prev.map(o => [o.ref, o]));
            for (const order of data.orders) byRef.set(order.ref, order);
            return [...byRef.values()].sort((a, b) =>
              String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
          });
        })
        .catch(() => null);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [adminOrderQuery, subTab, adminHeaders]);

  // ค้นใบในหน้าเซิร์ฟก็ถามฐานตรง ๆ เหมือนกัน ใบจำลองเก่าที่หลุดรายการ
  // ล่าสุดของเซิร์ฟไปแล้วต้องค้นเลขเจอและกดปุ่มสลิปจำลองต่อได้เลย
  useEffect(() => {
    const q = normalizeOrderQuery(guildOrderQuery);
    if (!selectedGuildId || q.length < 3) return;
    const guildId = selectedGuildId;
    const timer = window.setTimeout(() => {
      fetch(`/api/bot/guild-orders?guildId=${encodeURIComponent(guildId)}&q=${encodeURIComponent(q)}`, {
        headers: adminHeaders(),
        credentials: 'include',
        cache: 'no-store'
      })
        .then(r => r.json().catch(() => null))
        .then(data => {
          if (!data?.ok || !Array.isArray(data.orders)) return;
          if (selectedGuildIdRef.current !== guildId) return;
          setGuildOrders(prev => {
            const byRef = new Map(prev.map(o => [o.ref, o]));
            for (const order of data.orders) byRef.set(order.ref, order);
            return [...byRef.values()].sort((a, b) =>
              String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
          });
        })
        .catch(() => null);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [guildOrderQuery, selectedGuildId, adminHeaders]);

  // สถานะบอทต้องสด: เช็กซ้ำทุก 15 วินาทีเฉพาะตอนอยู่แท็บเจ้าของร้าน
  // บอทหลุดหรือกลับมาออนไลน์จะเห็นเอง ไม่ต้องรีเฟรชหน้า
  useEffect(() => {
    if (subTab !== 'owner' || !ownerAuthInfo.isOwner) return;
    const tick = () => {
      fetch('/api/bot/status', { headers: adminHeaders(), credentials: 'include' })
        .then(r => r.json().catch(() => null))
        .then(bj => {
          if (!bj || typeof bj.running !== 'boolean') {
            setBotRunning(null);
            setBotStatus({
              state: 'unknown',
              labelTh: 'เช็กสถานะไม่ได้',
              messageTh: 'เชื่อมต่อเซิร์ฟเวอร์เพื่อเช็กสถานะบอทไม่ได้ตอนนี้ สถานะล่าสุดอาจไม่ตรงแล้ว ลองโหลดหน้าใหม่',
              online: false,
              canRetry: false
            });
            return;
          }
          setBotRunning(Boolean(bj.running));
          setBotTag(String(bj.botTag || ''));
          setBotIdentity([
            bj.botVersion ? `บอทรุ่น ${bj.botVersion}` : '',
            bj.instanceId ? `เครื่อง ${bj.instanceId}` : '',
            bj.versionMatch === false ? `เว็บรุ่น ${bj.appVersion || ''} ไม่ตรงกัน` : ''
          ].filter(Boolean).join(' · '));
          if (bj.status && typeof bj.status === 'object') setBotStatus(bj.status);
        })
        .catch(() => {
          setBotRunning(null);
          setBotStatus({
            state: 'unknown',
            labelTh: 'เช็กสถานะไม่ได้',
            messageTh: 'เชื่อมต่อเซิร์ฟเวอร์เพื่อเช็กสถานะบอทไม่ได้ตอนนี้ สถานะล่าสุดอาจไม่ตรงแล้ว ลองโหลดหน้าใหม่',
            online: false,
            canRetry: false
          });
        });
    };
    const timer = window.setInterval(tick, 15000);
    return () => window.clearInterval(timer);
  }, [subTab, ownerAuthInfo.isOwner, adminHeaders]);

  useEffect(() => {
    const firstOfTab =
      effectiveSubTab === 'owner'
        ? 'admin-owner-analytics'
        : effectiveSubTab === 'invite'
          ? 'admin-invite'
          : 'admin-guild-identity';
    setActiveSection(prev =>
      prev.startsWith(`admin-${effectiveSubTab}-`) || prev === firstOfTab ? prev : firstOfTab
    );
  }, [effectiveSubTab]);

  // โหมดดูทั้งหมด: เลื่อนหน้าแล้วเมนูซ้ายไฮไลต์ตามส่วนที่กำลังอ่านอยู่
  useEffect(() => {
    if (focusMode) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const sections = Array.from(document.querySelectorAll<HTMLElement>('[id^="admin-"]'));
      let current = '';
      for (const el of sections) {
        if (el.getBoundingClientRect().top <= 150) current = el.id;
      }
      if (current) setActiveSection(prev => (prev === current ? prev : current));
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [focusMode, effectiveSubTab]);

  // ช่องเลือกแพ็ก AI ให้ตรงกับแพ็กจริงของเซิร์ฟที่เลือก
  // เซิร์ฟที่ยังไม่มีแพ็กต้องว่าง ไม่ค้างแพ็กเริ่มต้นไว้หลอกตา
  useEffect(() => {
    if (!quotaGuildId) return;
    setQuotaPlanCode(aiQuotas.find(q => q.guildId === quotaGuildId)?.planCode || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotaGuildId]);

  const handleSaveGuildSettings = async () => {
    if (!auth?.authenticated) {
      openAuthModal('เข้าสู่ระบบและเลือกเซิร์ฟเวอร์ก่อนบันทึก');
      return;
    }
    if (!selectedGuildId) {
      showToast('บัญชีนี้ยังไม่มีเซิร์ฟเวอร์ที่ดูแลอยู่', 'warn');
      return;
    }
    if (isDangerousGuildRole(resources.roles, settings.autoRoleId)) {
      showToast('ยศแจกสมาชิกใหม่เป็นยศแอดมิน แจกเองไม่ได้ เลือกยศสมาชิกธรรมดาแทน', 'error');
      return;
    }
    const roleShopIssues = validateRoleShopDraft(settings.roleShopItems, resources.roles);
    if (roleShopIssues.length > 0) {
      showToast(roleShopIssues[0], 'error');
      return;
    }
    const badReward = (settings.leveling?.roleRewards || []).find(rw =>
      isDangerousGuildRole(resources.roles, rw.roleId)
    );
    if (badReward) {
      showToast('ยศรางวัล XP เป็นยศแอดมิน แจกเองไม่ได้ เปลี่ยนยศรางวัลหน่อย', 'error');
      return;
    }
    setSavingGuild(true);
    try {
      const res = await fetch('/api/bot/guild-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          ...settings,
          guildId: selectedGuildId,
          // ลบยศขายหมดเองจริงเท่านั้นถึงส่งธงล้าง จอโหลดไม่ครบจะไม่ล้างรายการจริง
          // ส่งรหัสรายการชุดที่จอเห็นครบไปด้วย ฝั่งเซิร์ฟเวอร์ใช้ยืนยันว่าลบตั้งใจจริง
          clearRoleShopItems: settings.roleShopItems.length === 0 && savedRoleShopItems.length > 0,
          clearRoleShopItemIds: settings.roleShopItems.length === 0 && savedRoleShopItems.length > 0
            ? savedRoleShopItems.map(item => item.id)
            : []
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'บันทึกตั้งค่าไม่สำเร็จ', 'error');
      } else {
        const savedSettings: GuildSettings = {
          ...DEFAULT_SETTINGS,
          ...data.settings,
          guildId: selectedGuildId,
          automod: { ...DEFAULT_AUTOMOD, ...(data.settings.automod || {}) },
          leveling: { ...DEFAULT_LEVELING, ...(data.settings.leveling || {}) }
        };
        setSettings(savedSettings);
        setSavedRoleShopItems(
          Array.isArray(savedSettings.roleShopItems) ? savedSettings.roleShopItems : []
        );
        showToast('บันทึกการตั้งค่าเซิร์ฟเวอร์แล้ว', 'success');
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
        data?.ok ? 'ส่งการ์ดต้อนรับเข้าห้องแล้ว ลองดูได้เลย!' : data?.error || 'ลองส่งการ์ดต้อนรับไม่สำเร็จ',
        data?.ok ? 'success' : 'warn'
      );
    } catch {
      showToast('ลองส่งการ์ดต้อนรับไม่สำเร็จ', 'error');
    }
  };

  const handleSendRoleShopPanel = async () => {
    if (!selectedGuildId) {
      showToast('เลือกเซิร์ฟเวอร์ก่อนส่งแผงขายยศ', 'warn');
      return;
    }
    if (!rolePanelChannelId) {
      showToast('ยังไม่ได้เลือกห้อง เลือกห้องที่จะส่งแผงขายยศก่อน', 'warn');
      return;
    }
    if (!resources.textChannels.some(c => c.id === rolePanelChannelId)) {
      setRolePanelChannelId('');
      showToast('ห้องที่เลือกไว้ใช้ไม่ได้แล้ว เลือกห้องส่งแผงขายยศใหม่หน่อย', 'warn');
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
      if (data?.ok) {
        showToast('ส่งแผงขายยศเข้าห้อง Discord แล้ว!', 'success');
      } else {
        const errText = String(data?.error || '');
        showToast(
          /ไม่พบห้อง|channel/i.test(errText)
            ? 'ห้องที่เลือกไว้ใช้ไม่ได้แล้ว เลือกห้องส่งแผงขายยศใหม่หน่อย'
            : errText || 'ส่งแผงไม่สำเร็จ',
          'warn'
        );
      }
    } catch {
      showToast('ส่งแผงไม่สำเร็จ', 'error');
    }
  };

  const handleCloseTicket = (channelId: string, openerTag?: string) => {
    const snapshot = tickets;
    askConfirm({
      title: 'ปิดตั๋วช่วยเหลือ และลบห้องแชท?',
      description: `ตั๋วช่วยเหลือของ ${openerTag || channelId} จะปิดและห้องใน Discord จะลบ (บันทึกแชทยังเปิดดูย้อนหลังได้)`,
      confirmLabel: 'ยืนยันปิดตั๋วช่วยเหลือ',
      tone: 'danger',
      onConfirm: async () => {
        try {
          const res = await fetch(`/api/bot/tickets/${encodeURIComponent(channelId)}/close`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ guildId: selectedGuildId })
          });
          const data = await res.json();
          if (data?.ok) {
            setTickets(Array.isArray(data.tickets) ? data.tickets : snapshot.filter(t => t.channelId !== channelId));
            if (data.deleted) {
              showToast('ปิดตั๋วช่วยเหลือ และลบห้องใน Discord พร้อมบันทึกแชทแล้ว!', 'success');
            } else if (data.localOnly) {
              showToast('บันทึกปิดตั๋วแล้ว (บอทออฟไลน์ เลยยังไม่ได้ลบห้องบน Discord)', 'info');
            } else {
              showToast(data.deleteError || 'ปิดตั๋วแล้ว (ลบห้องใน Discord ให้เองไม่ได้)', 'warn');
            }
            showUndo('ปิดตั๋วแล้ว กดเลิกทำเปิดกลับได้จริง (ห้องลบไปแล้ว จะสร้างห้องใหม่ให้)', async () => {
              try {
                const undoRes = await fetch(`/api/bot/tickets/${encodeURIComponent(channelId)}/reopen`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  credentials: 'include',
                  body: JSON.stringify({ guildId: selectedGuildId })
                });
                const undoData = await undoRes.json().catch(() => null);
                if (undoRes.ok && undoData?.ok) {
                  if (Array.isArray(undoData.tickets)) setTickets(undoData.tickets);
                  showToast(
                    undoData.alreadyOpen
                      ? 'ตั๋วช่วยเหลือนี้เปิดอยู่แล้ว'
                      : undoData.recreated
                        ? 'เปิดตั๋วช่วยเหลือ กลับแล้ว สร้างห้อง Discord ใหม่พร้อมสรุปแชทเดิมให้แล้ว'
                        : 'เปิดตั๋วช่วยเหลือ กลับในห้องเดิมแล้ว',
                    'success'
                  );
                } else {
                  showToast(undoData?.error || 'เปิดตั๋วช่วยเหลือ กลับไม่สำเร็จ', 'error');
                }
              } catch {
                showToast('เปิดตั๋วช่วยเหลือ กลับไม่สำเร็จ', 'error');
              }
            });
          } else {
            showToast(data?.error || 'ปิดตั๋วช่วยเหลือ ไม่สำเร็จ', 'warn');
          }
        } catch {
          showToast('ปิดตั๋วช่วยเหลือ ไม่สำเร็จ', 'error');
        }
      }
    });
  };

  const handleOpenTranscript = async (channelId: string) => {
    try {
      const res = await fetch(`/api/bot/tickets/${encodeURIComponent(channelId)}/transcript`, {
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data.ticket) {
        showToast(data?.error || 'ไม่พบประวัติแชท ตั๋วช่วยเหลือนี้', 'warn');
        return;
      }
      setTranscriptModalTicket(data.ticket);
    } catch {
      showToast('โหลดประวัติแชทไม่สำเร็จ', 'error');
    }
  };

  const handleDownloadTranscriptTxt = (tkt: TicketRecord) => {
    const lines = [
      `Ticket #${tkt.channelId} | Topic: ${displayLegacyTestName(tkt.topic)}`,
      `Opened by: ${tkt.openerTag} (${tkt.openerId}) at ${tkt.createdAt}`,
      `Status: ${tkt.status}${tkt.closedBy ? ` | Closed by: ${tkt.closedBy}` : ''}`,
      '------------------------------------------------------------',
      ...((tkt.transcript || []).map(m => `[${m.createdAt}] ${m.authorTag}: ${displayLegacyTestName(m.content)}`))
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

  // ปุ่มเดียวร่างยศที่ขายจากยศปลอดภัยในเซิร์ฟ + เลือกห้องร้านให้ถ้าชื่อห้องชัด
  // เป็นแค่ร่าง เจ้าของตรวจราคาแล้วกดบันทึกเอง ไม่ขายแทนโดยไม่เห็นราคา
  const handleAutoRoleShopSetup = () => {
    if (!selectedGuildId) {
      showToast('เลือกเซิร์ฟเวอร์ก่อนตั้งยศขาย', 'warn');
      return;
    }
    if (resources.roles.length === 0) {
      showToast('ยังอ่านรายชื่อยศของเซิร์ฟนี้ไม่ได้ เช็กว่าบอทอยู่ในเซิร์ฟแล้วลองใหม่', 'warn');
      return;
    }
    const { items: suggested, warnings: suggestWarnings } =
      suggestRoleShopItemsWithWarnings(resources.roles, settings.roleShopItems);
    if (suggested.length === 0) {
      showToast(
        suggestWarnings[0] || (settings.roleShopItems.length > 0
          ? 'ยศปลอดภัยที่ขายได้อยู่ในรายการครบแล้ว ปรับราคาแล้วกดบันทึกได้เลย'
          : 'ไม่พบยศสมาชิกธรรมดาที่ขายได้ สร้างยศ VIP ใน Discord ก่อน หรือกดเพิ่มยศที่ขายเอง'),
        'warn'
      );
      return;
    }
    setSettings(prev => ({ ...prev, roleShopItems: [...prev.roleShopItems, ...suggested] }));
    const panelChannel = rolePanelChannelId || pickRoleShopPanelChannel(resources.textChannels);
    if (panelChannel && panelChannel !== rolePanelChannelId) setRolePanelChannelId(panelChannel);
    showToast(
      `ร่างยศที่ขายให้ ${suggested.length} รายการแล้ว ตรวจราคาแล้วกดบันทึกการตั้งค่าเซิร์ฟนี้${panelChannel ? ' จากนั้นส่งแผงขายยศได้เลย' : ' ส่วนห้องส่งแผงเลือกเองด้านล่าง'}${suggestWarnings.length ? ` · ${suggestWarnings.join(' · ')}` : ''}`,
      suggestWarnings.length ? 'warn' : 'success'
    );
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
          maxUses: 100,
          public: newCouponPublic
        })
      });
      const data = await res.json();
      if (data?.ok) {
        setNewGuildCouponCode('');
        if (Array.isArray(data.coupons)) {
          setGuildCoupons(data.coupons);
        } else if (data.coupon) {
          setGuildCoupons(prev => [data.coupon, ...prev.filter(c => c.code !== data.coupon.code)]);
        }
        showToast(`สร้างโค้ดร้านยศ ${data.coupon?.code || ''} แล้ว`, 'success');
        void loadGuildData();
      } else {
        showToast(data?.error || 'สร้างโค้ดส่วนลดไม่สำเร็จ', 'warn');
      }
    } catch {
      showToast('สร้างโค้ดส่วนลดไม่สำเร็จ', 'error');
    }
  };

  const handleDeleteGuildCoupon = (coupon: CouponRecord) => {
    if (!selectedGuildId) return;
    askConfirm({
      title: `ลบโค้ดส่วนลด ${coupon.code}?`,
      description: 'ลูกค้าจะใช้โค้ดนี้กับร้านยศของเซิร์ฟนี้ไม่ได้อีก กดเลิกทำหลังลบเพื่อสร้างโค้ดเดิมกลับได้',
      confirmLabel: 'ยืนยันลบโค้ด',
      tone: 'danger',
      onConfirm: async () => {
        const res = await fetch(
          `/api/bot/guild-coupons/${encodeURIComponent(coupon.code)}?guildId=${encodeURIComponent(selectedGuildId)}`,
          { method: 'DELETE', credentials: 'include' }
        );
        const data = await res.json().catch(() => null);
        if (!data?.ok) {
          showToast(data?.error || 'ลบโค้ดไม่สำเร็จ', 'warn');
          return;
        }
        setGuildCoupons(prev =>
          Array.isArray(data.coupons) ? data.coupons : prev.filter(c => c.code !== coupon.code)
        );
        showToast(`ลบโค้ด ${coupon.code} แล้ว`, 'info');
        showUndo(`ลบโค้ด ${coupon.code} แล้ว`, async () => {
          const undoRes = await fetch('/api/bot/guild-coupons', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              guildId: selectedGuildId,
              code: coupon.code,
              discountType: coupon.discountType,
              discountValue: coupon.discountValue,
              maxUses: coupon.maxUses || 100
            })
          });
          const undoData = await undoRes.json().catch(() => null);
          if (undoData?.ok) {
            setGuildCoupons(prev =>
              Array.isArray(undoData.coupons)
                ? undoData.coupons
                : [coupon, ...prev.filter(c => c.code !== coupon.code)]
            );
            showToast(`สร้างโค้ด ${coupon.code} กลับแล้ว`, 'success');
          } else {
            showToast(undoData?.error || 'สร้างโค้ดกลับไม่สำเร็จ', 'error');
          }
        }, 'สร้างโค้ดกลับ');
      }
    });
  };

  const handleAdminUnlock = async (viaDiscord: boolean) => {
    if (unlocking) return;
    if (!viaDiscord && !passcode.trim()) {
      showToast('กรอกรหัสผ่านเจ้าของร้านก่อน', 'warn');
      return;
    }
    setUnlocking(true);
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
    } finally {
      setUnlocking(false);
    }
  };

  const doBotPower = async (action: 'start' | 'restart' | 'stop' | 'retry') => {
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
        return false;
      }
      setBotRunning(action !== 'stop');
      if (data?.status && typeof data.status === 'object') setBotStatus(data.status);
      showToast(
        action === 'start' ? 'เปิดบอทแล้ว'
          : action === 'retry' ? 'กำลังลองเชื่อมบอทใหม่ รอสถานะเปลี่ยนเป็นออนไลน์สักครู่'
          : action === 'restart' ? 'รีสตาร์ตบอทแล้ว' : 'ปิดบอทแล้ว',
        'success'
      );
      void loadOwnerConsole();
      return true;
    } catch {
      showToast('สั่งงานบอทไม่สำเร็จ', 'error');
      return false;
    }
  };

  const handleBotPower = (action: 'start' | 'restart' | 'stop' | 'retry') => {
    if (action === 'start' || action === 'retry') {
      void doBotPower(action);
      return;
    }
    askConfirm({
      title: action === 'stop' ? 'ปิดบอทหลัก?' : 'รีสตาร์ตบอทหลัก?',
      description:
        action === 'stop'
          ? 'บอทจะหยุดตอบคำสั่งและหยุดมอบยศอัตโนมัติทุกเซิร์ฟจนกว่าจะเปิดอีกครั้ง กดเลิกทำหลังปิดเพื่อเปิดบอทกลับได้ทันที'
          : 'บอทจะตัดการเชื่อมต่อและเชื่อมใหม่ ระหว่างนี้คำสั่งอาจไม่ตอบชั่วครู่',
      confirmLabel: action === 'stop' ? 'ยืนยันปิดบอท' : 'ยืนยันรีสตาร์ต',
      tone: action === 'stop' ? 'danger' : 'warning',
      onConfirm: async () => {
        const ok = await doBotPower(action);
        if (ok) {
          showUndo(
            action === 'stop' ? 'ปิดบอทแล้ว' : 'รีสตาร์ตบอทแล้ว',
            async () => {
              await doBotPower('start');
            },
            'เปิดบอทอีกครั้ง'
          );
        }
      }
    });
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
      if (data?.ok && data.config) {
        setShopConfig({
          WalletPhone: String(data.config.WalletPhone || ''),
          ProfitPercent: Number(data.config.ProfitPercent || shopConfig.ProfitPercent),
          MainGuildId: String(data.config.MainGuildId || ''),
          Role_Customer_ID: String(data.config.Role_Customer_ID || ''),
          Role_PlanPro_ID: String(data.config.Role_PlanPro_ID || ''),
          Role_PlanStudio_ID: String(data.config.Role_PlanStudio_ID || '')
        });
      }
      showToast(data?.ok ? 'บันทึกการตั้งค่าร้านแล้ว' : data?.error || 'บันทึกไม่สำเร็จ', data?.ok ? 'success' : 'error');
      if (data?.ok) void loadOwnerConsole();
    } catch {
      showToast('บันทึกการตั้งค่าร้านไม่สำเร็จ', 'error');
    }
  };

  const doGuildOrderStatus = async (order: WebOrder, status: string) => {
    if (!selectedGuildId) return false;
    try {
      const res = await fetch(`/api/bot/guild-orders/${encodeURIComponent(order.ref)}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ guildId: selectedGuildId, status })
      });
      const data = await res.json();
      if (!data?.ok) {
        showToast(data?.error || 'อัปเดตออเดอร์ไม่สำเร็จ', 'error');
        return false;
      }
      setGuildOrders(prev => prev.map(o => (o.ref === order.ref ? { ...o, status } : o)));
      showToast(
        status === 'delivered'
          ? `อนุมัติและมอบยศให้ออเดอร์ ${order.ref} แล้ว`
          : status === 'cancelled'
            ? `ยกเลิกออเดอร์ ${order.ref} แล้ว`
            : `คืนสถานะออเดอร์ ${order.ref} แล้ว`,
        status === 'cancelled' ? 'info' : 'success'
      );
      void loadGuildData();
      return true;
    } catch {
      showToast('อัปเดตออเดอร์ไม่สำเร็จ', 'error');
      return false;
    }
  };

  const handleGuildOrderStatus = (order: WebOrder, status: 'delivered' | 'cancelled') => {
    const previousStatus = order.status;
    askConfirm({
      title:
        status === 'cancelled'
          ? `ยกเลิกออเดอร์ ${order.ref}?`
          : `อนุมัติสลิปและมอบยศออเดอร์ ${order.ref}?`,
      description:
        status === 'cancelled'
          ? `"${order.title}" ฿${order.price} จะยกเลิกและไม่ให้ยศ กดเลิกทำหลังยกเลิก คืนสถานะเดิม (${ORDER_STATUS_THAI[previousStatus]?.label || previousStatus}) ได้`
          : `ตรวจสลิปของ "${order.title}" ฿${order.price} แล้วใช่ไหม จะให้ยศผู้ซื้อทันที`,
      confirmLabel: status === 'cancelled' ? 'ยืนยันยกเลิกออเดอร์' : 'ยืนยันอนุมัติและมอบยศ',
      tone: status === 'cancelled' ? 'danger' : 'warning',
      onConfirm: async () => {
        const ok = await doGuildOrderStatus(order, status);
        if (ok && status === 'cancelled') {
          showUndo(`ยกเลิกออเดอร์ ${order.ref} แล้ว`, async () => {
            await doGuildOrderStatus({ ...order, status }, previousStatus);
          });
        }
      }
    });
  };

  const doOrderStatus = async (order: WebOrder, status: string) => {
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.ref)}/status`, {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({ status })
      });
      const data = await res.json();
      if (!data?.ok) {
        showToast(data?.error || 'อัปเดตไม่สำเร็จ', 'error');
        return false;
      }
      setAdminOrders(prev => prev.map(o => (o.ref === order.ref ? { ...o, status } : o)));
      showToast(
        status === 'cancelled'
          ? `ยกเลิกออเดอร์ ${order.ref} แล้ว`
          : status === 'delivered'
            ? `ส่งออเดอร์ ${order.ref} แล้ว`
            : `คืนสถานะออเดอร์ ${order.ref} แล้ว`,
        'success'
      );
      setCustomerRefreshKey(k => k + 1);
      void loadOwnerConsole();
      return true;
    } catch {
      showToast('อัปเดตไม่สำเร็จ', 'error');
      return false;
    }
  };

  const handleOrderStatus = (order: WebOrder, status: 'delivered' | 'cancelled') => {
    const previousStatus = order.status;
    askConfirm({
      title:
        status === 'cancelled'
          ? `ยกเลิกออเดอร์ ${order.ref}?`
          : order.status === 'pending_review'
            ? `อนุมัติสลิปและส่งออเดอร์ ${order.ref}?`
            : `ส่งออเดอร์ ${order.ref}?`,
      description:
        status === 'cancelled'
          ? `"${order.title}" ฿${order.price} จะยกเลิก กดเลิกทำหลังยกเลิก คืนสถานะเดิม (${ORDER_STATUS_THAI[previousStatus]?.label || previousStatus}) ได้`
          : `"${order.title}" ฿${order.price} จะมาร์กว่าส่งแล้ว${order.status === 'pending_review' ? ' และถือว่าสลิปผ่านแล้ว' : ''}`,
      confirmLabel: status === 'cancelled' ? 'ยืนยันยกเลิกออเดอร์' : 'ยืนยันส่งของ',
      tone: status === 'cancelled' ? 'danger' : 'warning',
      onConfirm: async () => {
        const ok = await doOrderStatus(order, status);
        if (ok && status === 'cancelled') {
          showUndo(`ยกเลิกออเดอร์ ${order.ref} แล้ว`, async () => {
            await doOrderStatus({ ...order, status }, previousStatus);
          });
        }
      }
    });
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
        setAdminOrders(prev => prev.map(o => (o.ref === ref ? { ...o, serviceStatus } : o)));
        showToast(`อัปเดตคิวงาน ${ref} แล้ว`, 'success');
        void loadOwnerConsole();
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
          maxUses: 100,
          public: newCouponPublic
        })
      });
      const data = await res.json();
      if (data?.ok) {
        setNewCouponCode('');
        if (data.coupon) {
          setAdminCoupons(prev => [data.coupon, ...prev.filter(c => c.code !== data.coupon.code)]);
          setCouponViewFilter(data.coupon.code.startsWith('GAME-') ? 'game' : 'store');
        }
        showToast(`สร้างคูปอง ${data.coupon?.code || ''} แล้ว`, 'success');
        void loadOwnerConsole();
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
        showToast('บันทึกการตั้งค่าเกมแจกรางวัลแล้ว', 'success');
      } else {
        showToast(data?.error || 'บันทึกไม่สำเร็จ', 'warn');
      }
    } catch {
      showToast('เชื่อมต่อไม่สำเร็จ', 'error');
    } finally {
      setSavingArcadeCfg(false);
    }
  };

  const handleCleanupGameCoupons = () => {
    const snapshot = adminCoupons.filter(c => c.code.startsWith('GAME-'));
    askConfirm({
      title: 'ล้างโค้ดเกมที่หมดอายุ/ใช้แล้ว?',
      description: `จะลบคูปองเกม (GAME-*) ที่หมดอายุหรือใช้ครบแล้วออกจากรายการ (ตอนนี้มี ${snapshot.length} ใบ) กดเลิกทำหลังล้าง สร้างใบที่ลบกลับได้`,
      confirmLabel: 'ยืนยันล้างโค้ดเกม',
      tone: 'warning',
      onConfirm: async () => {
        setCleaningGameCoupons(true);
        try {
          const res = await fetch('/api/admin/arcade/cleanup-coupons', {
            method: 'POST',
            headers: adminHeaders(),
            credentials: 'include'
          });
          const data = await res.json();
          if (!data?.ok) {
            showToast(data?.error || 'ล้างโค้ดเกมไม่สำเร็จ', 'warn');
            return;
          }
          const nextCoupons: CouponRecord[] = Array.isArray(data.coupons) ? data.coupons : adminCoupons;
          setAdminCoupons(nextCoupons);
          if (data.overview) setArcadeOverview(data.overview);
          showToast(`ล้างโค้ดเกมที่หมดอายุ/ใช้แล้ว ${data.deletedCount || 0} ใบแล้ว`, 'success');
          const removed = snapshot.filter(c => !nextCoupons.some(n => n.code === c.code));
          if (removed.length > 0) {
            showUndo(`ล้างโค้ดเกมไป ${removed.length} ใบ`, async () => {
              for (const c of removed) {
                await fetch('/api/admin/coupons', {
                  method: 'POST',
                  headers: adminHeaders(),
                  credentials: 'include',
                  body: JSON.stringify({
                    code: c.code,
                    discountType: c.discountType,
                    discountValue: c.discountValue,
                    maxDiscount: c.maxDiscount || 0,
                    maxUses: c.maxUses || 100
                  })
                }).catch(() => null);
              }
              setAdminCoupons(prev => [
                ...removed.filter(c => !prev.some(x => x.code === c.code)),
                ...prev
              ]);
              showToast(`สร้างโค้ดเกมกลับ ${removed.length} ใบแล้ว`, 'success');
              void loadOwnerConsole();
            }, 'สร้างโค้ดกลับ');
          }
        } catch {
          showToast('เชื่อมต่อไม่สำเร็จ', 'error');
        } finally {
          setCleaningGameCoupons(false);
        }
      }
    });
  };

  const handleDeleteArcadePlay = (playId: number) => {
    const snapshot = arcadeOverview;
    askConfirm({
      title: `ลบรายการคะแนน #${playId}?`,
      description: 'รายการนี้จะหายจากตารางอันดับและประวัติรอบเล่น กดเลิกทำหลังลบเพื่อคืนรายการเดิมกลับเซิร์ฟเวอร์ได้จริง',
      confirmLabel: 'ยืนยันลบคะแนน',
      tone: 'danger',
      onConfirm: async () => {
        const res = await fetch(`/api/admin/arcade/plays/${playId}`, {
          method: 'DELETE',
          headers: adminHeaders(),
          credentials: 'include'
        });
        const data = await res.json().catch(() => null);
        if (!data?.ok) {
          showToast(data?.error || 'ลบคะแนนไม่สำเร็จ', 'warn');
          return;
        }
        if (data.overview) setArcadeOverview(data.overview);
        showToast('ลบรายการคะแนนออกจากตารางอันดับแล้ว', 'success');
        showUndo('ลบรายการคะแนนแล้ว', async () => {
          const undoRes = await fetch(`/api/admin/arcade/plays/${playId}/restore`, {
            method: 'POST',
            headers: adminHeaders(),
            credentials: 'include'
          });
          const undoData = await undoRes.json().catch(() => null);
          if (undoRes.ok && undoData?.ok) {
            if (undoData.overview) setArcadeOverview(undoData.overview);
            else if (snapshot) setArcadeOverview(snapshot);
            showToast('คืนรายการคะแนนกลับเซิร์ฟเวอร์แล้ว', 'success');
          } else {
            showToast(undoData?.error || 'คืนรายการคะแนนไม่สำเร็จ', 'error');
          }
        });
      }
    });
  };

  const doBanArcadeUser = async (uid: string, reason: string) => {
    const res = await fetch('/api/admin/arcade/bans', {
      method: 'POST',
      headers: adminHeaders(),
      credentials: 'include',
      body: JSON.stringify({ discordUserId: uid, reason })
    });
    const data = await res.json().catch(() => null);
    if (!data?.ok) {
      showToast(data?.error || 'ระงับบัญชีไม่สำเร็จ', 'warn');
      return false;
    }
    if (data.overview) setArcadeOverview(data.overview);
    showToast(`ระงับสิทธิ์รับรางวัลบัญชี ${uid} แล้ว`, 'success');
    return true;
  };

  const doUnbanArcadeUser = async (uid: string) => {
    const res = await fetch(`/api/admin/arcade/bans/${encodeURIComponent(uid)}`, {
      method: 'DELETE',
      headers: adminHeaders(),
      credentials: 'include'
    });
    const data = await res.json().catch(() => null);
    if (!data?.ok) {
      showToast(data?.error || 'ปลดระงับไม่สำเร็จ', 'warn');
      return false;
    }
    if (data.overview) setArcadeOverview(data.overview);
    showToast(`ปลดระงับสิทธิ์บัญชี ${uid} แล้ว`, 'success');
    return true;
  };

  const handleBanArcadeUser = () => {
    const uid = banUidInput.trim();
    if (!uid) {
      showToast('เลือกลูกค้าที่ต้องการระงับสิทธิ์ก่อน', 'warn');
      return;
    }
    const reason = banReasonInput.trim();
    askConfirm({
      title: 'ระงับสิทธิ์รับรางวัลเกมของร้าน?',
      description: `บัญชี ${uid}${reason ? ` เหตุผล: ${reason}` : ''} จะรับรางวัลจากมินิเกมไม่ได้จนกว่าจะปลดระงับ กดเลิกทำหลังระงับเพื่อปลดกลับได้ทันที`,
      confirmLabel: 'ยืนยันระงับสิทธิ์',
      tone: 'danger',
      onConfirm: async () => {
        const ok = await doBanArcadeUser(uid, reason);
        if (ok) {
          setBanUidInput('');
          setBanReasonInput('');
          showUndo(`ระงับสิทธิ์บัญชี ${uid} แล้ว`, async () => {
            await doUnbanArcadeUser(uid);
          }, 'ปลดระงับ');
        }
      }
    });
  };

  const handleUnbanArcadeUser = (ban: { discordUserId: string; reason?: string }) => {
    askConfirm({
      title: 'ปลดระงับสิทธิ์รับรางวัล?',
      description: `บัญชี ${ban.discordUserId} จะกลับมารับรางวัลจากมินิเกมได้อีกครั้ง`,
      confirmLabel: 'ยืนยันปลดระงับ',
      tone: 'warning',
      onConfirm: async () => {
        const ok = await doUnbanArcadeUser(ban.discordUserId);
        if (ok) {
          showUndo(`ปลดระงับบัญชี ${ban.discordUserId} แล้ว`, async () => {
            await doBanArcadeUser(ban.discordUserId, ban.reason || '');
          }, 'ระงับอีกครั้ง');
        }
      }
    });
  };

  const handleExportArcadeCsv = async () => {
    try {
      const res = await fetch('/api/admin/arcade/export-csv', {
        headers: adminHeaders(),
        credentials: 'include'
      });
      if (!res.ok) {
        showToast('ส่งออกไฟล์ตารางไม่สำเร็จ', 'warn');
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
      showToast('ส่งออกไฟล์ตาราง ประวัติเกมแล้ว', 'success');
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
        showToast('บันทึกเรตเช็กอินและค่าแนะนำเพื่อนแล้ว', 'success');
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

  const handleDeleteCoupon = (coupon: CouponRecord) => {
    askConfirm({
      title: `ลบคูปอง ${coupon.code}?`,
      description: `ส่วนลด ${coupon.discountValue}${coupon.discountType === 'percent' ? '%' : '฿'} ใช้ไปแล้ว ${coupon.usedCount}/${coupon.maxUses} ครั้ง ลบแล้วลูกค้าใช้โค้ดนี้ไม่ได้อีก กดเลิกทำหลังลบเพื่อสร้างโค้ดเดิมกลับได้`,
      confirmLabel: 'ยืนยันลบคูปอง',
      tone: 'danger',
      onConfirm: async () => {
        const res = await fetch(`/api/admin/coupons/${encodeURIComponent(coupon.code)}`, {
          method: 'DELETE',
          headers: adminHeaders(),
          credentials: 'include'
        });
        const data = await res.json().catch(() => null);
        if (!data?.ok) {
          showToast(data?.error || 'ลบคูปองไม่สำเร็จ', 'warn');
          return;
        }
        setAdminCoupons(prev => prev.filter(c => c.code !== coupon.code));
        showToast(`ลบคูปอง ${coupon.code} แล้ว`, 'info');
        showUndo(`ลบคูปอง ${coupon.code} แล้ว`, async () => {
          const undoRes = await fetch('/api/admin/coupons', {
            method: 'POST',
            headers: adminHeaders(),
            credentials: 'include',
            body: JSON.stringify({
              code: coupon.code,
              discountType: coupon.discountType,
              discountValue: coupon.discountValue,
              maxDiscount: coupon.maxDiscount || 0,
              maxUses: coupon.maxUses || 100
            })
          });
          const undoData = await undoRes.json().catch(() => null);
          if (undoData?.ok) {
            setAdminCoupons(prev => [
              undoData.coupon || coupon,
              ...prev.filter(c => c.code !== coupon.code)
            ]);
            showToast(`สร้างคูปอง ${coupon.code} กลับแล้ว`, 'success');
            void loadOwnerConsole();
          } else {
            showToast(undoData?.error || 'สร้างคูปองกลับไม่สำเร็จ', 'error');
          }
        }, 'สร้างคูปองกลับ');
      }
    });
  };

  const handleSaveStockProduct = async () => {
    if (!stockForm.title.trim()) {
      showToast('ใส่ชื่อสินค้าก่อนบันทึก', 'warn');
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
      setShowStockKeys(false);
      if (data.product) {
        setAdminStock(prev => {
          const exists = prev.some(x => x.id === data.product.id);
          return exists
            ? prev.map(x => (x.id === data.product.id ? data.product : x))
            : [data.product, ...prev];
        });
      }
      showToast(`บันทึกสินค้า "${data.product.title}" แล้ว`, 'success');
      void loadOwnerConsole();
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
      image: p.image || BRAND_COVER_URL,
      roleId: p.roleId || '',
      unlimited: Boolean(p.unlimited),
      itemsText: Array.isArray(p.items) ? p.items.join('\n') : ''
    });
  };

  const handleDeleteStockProduct = (product: StockProduct) => {
    askConfirm({
      title: `ลบสินค้า "${product.title}"?`,
      description: `สินค้าราคา ฿${product.price} ${product.unlimited ? '(ไม่จำกัดจำนวน)' : `คงเหลือ ${product.items?.length ?? product.availableCount ?? 0} ชิ้น`} จะหายจากหน้าร้านทันที กดเลิกทำหลังลบเพื่อสร้างสินค้าเดิมพร้อมคีย์คงเหลือกลับได้`,
      confirmLabel: 'ยืนยันลบสินค้า',
      tone: 'danger',
      onConfirm: async () => {
        const res = await fetch(`/api/admin/stock/${encodeURIComponent(product.id)}`, {
          method: 'DELETE',
          headers: adminHeaders(),
          credentials: 'include'
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) {
          showToast(data?.error || 'ลบสินค้าไม่สำเร็จ', 'error');
          return;
        }
        setAdminStock(prev => prev.filter(x => x.id !== product.id));
        if (stockForm.id === product.id) setStockForm(EMPTY_STOCK_FORM);
        showToast(`ลบสินค้า "${product.title}" แล้ว`, 'info');
        showUndo(`ลบสินค้า "${product.title}" แล้ว`, async () => {
          const undoRes = await fetch('/api/admin/stock', {
            method: 'POST',
            headers: adminHeaders(),
            credentials: 'include',
            body: JSON.stringify({
              id: product.id,
              title: product.title,
              category: product.category,
              price: product.price,
              flashSalePrice: product.flashSalePrice || 0,
              flashSaleEndsAt: product.flashSaleEndsAt || '',
              warrantyDays: product.warrantyDays || 0,
              badge: product.badge,
              description: product.description,
              image: product.image,
              roleId: product.roleId || '',
              unlimited: product.unlimited,
              items: Array.isArray(product.items) ? product.items : []
            })
          });
          const undoData = await undoRes.json().catch(() => null);
          if (undoData?.ok && undoData.product) {
            setAdminStock(prev => [undoData.product, ...prev.filter(x => x.id !== product.id)]);
            showToast(`สร้างสินค้า "${product.title}" กลับแล้ว`, 'success');
            void loadOwnerConsole();
          } else {
            showToast(undoData?.error || 'สร้างสินค้ากลับไม่สำเร็จ', 'error');
          }
        }, 'สร้างสินค้ากลับ');
      }
    });
  };

  const handleDownloadBackup = async () => {
    if (backupPassword.length < 12) {
      showToast('ตั้งรหัสผ่านไฟล์สำรองอย่างน้อย 12 ตัวอักษรก่อนดาวน์โหลด ลืมรหัสผ่านแล้วเปิดไฟล์ไม่ได้', 'warn');
      return;
    }
    if (backupPassword !== backupPasswordConfirm) {
      showToast('รหัสผ่านไฟล์สำรองที่พิมพ์สองครั้งไม่ตรงกัน', 'warn');
      return;
    }
    try {
      const res = await fetch('/api/admin/backup-db', {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({ password: backupPassword, confirmPassword: backupPasswordConfirm })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        showToast(err?.error || 'ส่งออกไฟล์สำรองข้อมูลไม่สำเร็จ', 'error');
        return;
      }
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `meovv-backup-${new Date().toISOString().slice(0, 10)}.encrypted.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      // ล้างรหัสผ่านออกจากหน้าจอทันทีหลังดาวน์โหลด ไม่ค้างไว้ให้คนอื่นเห็น
      setBackupPassword('');
      setBackupPasswordConfirm('');
      showToast('ดาวน์โหลดไฟล์สำรองเข้ารหัสแล้ว เก็บรหัสผ่านแยกจากไฟล์ ไฟล์นี้ไม่มีเบอร์รับเงินและรหัสลับ', 'success');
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
        body: JSON.stringify({ snapshot, apply: false, password: backupPassword })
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

  const handleApplyBackupRestore = () => {
    if (!backupPreview) return;
    const snapshotToRestore = backupPreview.snapshot;
    askConfirm({
      title: 'กู้คืนฐานข้อมูลจากไฟล์สำรอง?',
      description: `สินค้า คูปอง และตั้งค่าเซิร์ฟในไฟล์จะอัปเดตทับรายการเดิม (สินค้า ${backupPreview.summary.stockCount} รายการ · คูปอง ${backupPreview.summary.couponCount} รายการ · ตั้งค่าเซิร์ฟ ${backupPreview.summary.guildSettingsCount} เซิร์ฟ) ออเดอร์ ${backupPreview.summary.orderCount ?? 0} ใบและยอดกระเป๋าจะเติมเฉพาะที่ยังไม่มี ไม่ลดยอดปัจจุบันและไม่เขียนทับออเดอร์ที่มีอยู่ ไฟล์ไม่มีเบอร์รับเงินและคีย์สต็อก กู้แล้วกรอกเบอร์รับเงินเอง ส่วนคีย์เดิมบนเครื่องนี้ยังอยู่ จะเก็บข้อมูลตอนนี้ไว้ก่อน กดเลิกทำหลังกู้คืนย้อนกลับได้`,
      confirmLabel: 'ยืนยันกู้คืนฐานข้อมูล',
      tone: 'danger',
      requireText: 'กู้คืน',
      requireTextHint: 'งานนี้อัปเดตข้อมูลทั้งร้าน พิมพ์คำว่า',
      onConfirm: async () => {
        setRestoringBackup(true);
        try {
          // เก็บ snapshot ปัจจุบันไว้ก่อน เพื่อให้ปุ่มเลิกทำย้อนกลับได้จริง
          let previousSnapshot: Record<string, unknown> | null = null;
          try {
            const backupRes = backupPassword.length >= 12 ? await fetch('/api/admin/backup-db', {
              method: 'POST',
              headers: adminHeaders(),
              credentials: 'include',
              body: JSON.stringify({ password: backupPassword, confirmPassword: backupPassword })
            }) : null;
            if (backupRes?.ok) previousSnapshot = await backupRes.json().catch(() => null);
          } catch {}
          const res = await fetch('/api/admin/restore-db', {
            method: 'POST',
            headers: adminHeaders(),
            credentials: 'include',
            body: JSON.stringify({ snapshot: snapshotToRestore, apply: true, password: backupPassword })
          });
          const data = await res.json();
          if (!res.ok || !data.ok) {
            showToast(data?.error || 'กู้คืนข้อมูลไม่สำเร็จ', 'error');
            return;
          }
          setBackupPreview(null);
          showToast('กู้คืนข้อมูลจากไฟล์สำรองแล้ว!', 'success');
          void loadOwnerConsole();
          if (previousSnapshot) {
            showUndo('กู้คืนฐานข้อมูลแล้ว', async () => {
              const undoRes = await fetch('/api/admin/restore-db', {
                method: 'POST',
                headers: adminHeaders(),
                credentials: 'include',
                body: JSON.stringify({ snapshot: previousSnapshot, apply: true, password: backupPassword })
              });
              const undoData = await undoRes.json().catch(() => null);
              if (undoData?.ok) {
                showToast('ย้อนกลับไปข้อมูลก่อนกู้คืนแล้ว', 'success');
                void loadOwnerConsole();
              } else {
                showToast(undoData?.error || 'ย้อนกลับข้อมูลไม่สำเร็จ', 'error');
              }
            }, 'ย้อนกลับข้อมูลเดิม');
          }
        } catch {
          showToast('กู้คืนข้อมูลไม่สำเร็จ', 'error');
        } finally {
          setRestoringBackup(false);
        }
      }
    });
  };

  // ปุ่มสลิปจำลองใช้ร่วมกันสองหน้า: เจ้าของร้านตัดสินใบทุกทาง ส่วนหน้า
  // เซิร์ฟตัดสินเฉพาะใบของเซิร์ฟตัวเอง เซิร์ฟเวอร์ตรวจขอบเขตซ้ำอีกชั้น
  const handleSimulatedSlip = async (
    order: WebOrder,
    action: 'submit' | 'approve' | 'reject',
    scope: 'owner' | 'guild' = 'owner'
  ) => {
    const base = scope === 'guild' ? '/api/bot/guild-orders' : '/api/admin/orders';
    const url = action === 'submit'
      ? `${base}/${encodeURIComponent(order.ref)}/simulated-slip`
      : `${base}/${encodeURIComponent(order.ref)}/simulated-slip/decide`;
    const res = await fetch(url, {
      method: 'POST',
      headers: adminHeaders(),
      credentials: 'include',
      body: JSON.stringify(action === 'submit' ? {} : { approve: action === 'approve' })
    });
    const data = await res.json().catch(() => null);
    if (!data?.ok) {
      showToast(data?.error || 'สลิปจำลองไม่สำเร็จ', 'warn');
      return;
    }
    showToast(
      action === 'submit'
        ? 'ส่งสลิปจำลองแล้ว ไม่ใช่เงินจริง'
        : action === 'approve'
          ? 'อนุมัติสลิปจำลองและส่งจำลองแล้ว ไม่มอบสิทธิ์จริง'
          : data.order?.rawStatus === 'rejected_test'
            ? 'ปฏิเสธสลิปจำลองแล้ว'
            : 'ปฏิเสธสลิปจำลองแล้ว ออเดอร์กลับไปรอส่งใหม่',
      'success'
    );
    // ใบเก่าที่ค้นเจอไม่ได้อยู่ในรายการล่าสุด โหลดใหม่แล้วต้องเอาใบที่เพิ่ง
    // ตัดสินกลับเข้าจอด้วย ไม่งั้นกดอนุมัติเสร็จใบหายจากหน้าทันที
    const updated = data.order as WebOrder | undefined;
    const mergeUpdated = (prev: WebOrder[]) => {
      if (!updated?.ref) return prev;
      const byRef = new Map(prev.map(o => [o.ref, o]));
      byRef.set(updated.ref, { ...byRef.get(updated.ref), ...updated });
      return [...byRef.values()].sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    };
    if (scope === 'guild') {
      setGuildOrders(mergeUpdated);
      void loadGuildData().then(() => setGuildOrders(mergeUpdated));
    } else {
      setAdminOrders(mergeUpdated);
      void loadOwnerConsole().then(() => setAdminOrders(mergeUpdated));
    }
  };

  const handleConfirmRefundOrder = async () => {
    if (!refundTargetOrder) return;
    try {
      const requestRef = walletAdjustRequestRef(`refund:${refundTargetOrder.ref}`);
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(refundTargetOrder.ref)}/refund`, {
        method: 'POST',
        headers: adminHeaders(),
        credentials: 'include',
        body: JSON.stringify({ reason: refundReason.trim() || 'คืนเงินตามคำขอ', requestRef })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'คืนเงินเข้ากระเป๋าไม่สำเร็จ', 'error');
        return;
      }
      pendingWalletAdjustRef.current = null;
      showToast(data.duplicate
        ? `ออเดอร์นี้คืนเงิน ฿${data.refundAmount} ไปแล้ว ไม่ได้คืนซ้ำ`
        : `คืนเงิน ฿${data.refundAmount} เข้ากระเป๋าลูกค้าแล้ว`, 'success');
      setAdminOrders(prev =>
        prev.map(o =>
          o.ref === refundTargetOrder.ref ? { ...o, refundedAt: new Date().toISOString() } : o
        )
      );
      setRefundTargetOrder(null);
      await refreshWallet();
      setCustomerRefreshKey(k => k + 1);
      void loadOwnerConsole();
    } catch {
      showToast('คืนเงินไม่สำเร็จ', 'error');
    }
  };

  const handleResolveClaim = (claimId: number, action: 'approve_auto' | 'approve_manual' | 'reject') => {
    const snapshot = warrantyClaims;
    askConfirm({
      title:
        action === 'reject'
          ? `ปฏิเสธคำขอเคลม #${claimId}?`
          : `อนุมัติเคลม #${claimId} และส่งคีย์ทดแทน?`,
      description:
        action === 'reject'
          ? 'ลูกค้าจะไม่ได้คีย์ทดแทนจากคำขอนี้ กดเลิกทำหลังปฏิเสธเพื่อคืนคำขอเป็นรอตรวจบนเซิร์ฟเวอร์ได้จริง'
          : action === 'approve_auto'
            ? 'จะดึงคีย์จากสต็อกสินค้าเดิมส่งให้ลูกค้าทันที'
            : 'จะส่งคีย์/ไอดีทดแทนที่กรอกไว้ให้ลูกค้าทันที',
      confirmLabel: action === 'reject' ? 'ยืนยันปฏิเสธเคลม' : 'ยืนยันส่งคีย์ทดแทน',
      tone: action === 'reject' ? 'danger' : 'warning',
      onConfirm: async () => {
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
          setWarrantyClaims(prev =>
            prev.map(c =>
              c.id === claimId ? { ...c, status: action === 'reject' ? 'rejected' : 'replaced' } : c
            )
          );
          showToast(action === 'reject' ? 'ปฏิเสธคำขอเคลมแล้ว' : 'เปลี่ยนคีย์ทดแทนให้ลูกค้าแล้ว!', 'success');
          setResolvingClaim(null);
          setClaimManualKey('');
          setClaimAdminNote('');
          void loadOwnerConsole();
          if (action === 'reject') {
            showUndo('ปฏิเสธคำขอเคลมแล้ว', async () => {
              const undoRes = await fetch(`/api/admin/warranty-claims/${claimId}/reopen`, {
                method: 'POST',
                headers: adminHeaders(),
                credentials: 'include'
              });
              const undoData = await undoRes.json().catch(() => null);
              if (undoRes.ok && undoData?.ok) {
                setWarrantyClaims(prev =>
                  prev.map(c => (c.id === claimId ? { ...c, status: 'open' } : c))
                );
                if (!snapshot.some(c => c.id === claimId)) void loadOwnerConsole();
                showToast('คืนคำขอเคลมเป็นรอตรวจบนเซิร์ฟเวอร์แล้ว', 'success');
              } else {
                showToast(undoData?.error || 'คืนคำขอเคลมไม่สำเร็จ', 'error');
              }
            });
          }
        } catch {
          showToast('จัดการคำขอเคลมไม่สำเร็จ', 'error');
        }
      }
    });
  };

  const handleSaveStaffMember = async () => {
    const cleanId = staffIdInput.trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
      showToast('กรอก Discord User ID ให้ถูก (ตัวเลข 15–22 หลัก)', 'warn');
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
      if (Array.isArray(data.staff)) {
        setStaffMembers(data.staff);
      } else if (data.member) {
        setStaffMembers(prev => [
          data.member,
          ...prev.filter(m => m.discordUserId !== data.member.discordUserId)
        ]);
      }
      setStaffIdInput('');
      setStaffNameInput('');
      showToast(`บันทึกสิทธิ์ทีมงาน ${data.member?.displayName || cleanId} แล้ว`, 'success');
      loadOwnerConsole();
    } catch {
      showToast('บันทึกสิทธิ์ทีมงานไม่สำเร็จ', 'error');
    }
  };

  const handleDeleteStaffMember = (member: StaffMember) => {
    askConfirm({
      title: `ถอดสิทธิ์ทีมงาน ${member.displayName}?`,
      description: `บทบาท ${member.role} จะเข้าหลังบ้านไม่ได้อีก กดเลิกทำหลังถอดเพื่อคืนสิทธิ์เดิมได้`,
      confirmLabel: 'ยืนยันถอดสิทธิ์',
      tone: 'danger',
      onConfirm: async () => {
        const res = await fetch(`/api/admin/staff/${encodeURIComponent(member.discordUserId)}`, {
          method: 'DELETE',
          headers: adminHeaders(),
          credentials: 'include'
        });
        const data = await res.json().catch(() => null);
        if (!data?.ok) {
          showToast(data?.error || 'ถอดสิทธิ์ทีมงานไม่สำเร็จ', 'warn');
          return;
        }
        setStaffMembers(prev =>
          Array.isArray(data.staff) ? data.staff : prev.filter(m => m.discordUserId !== member.discordUserId)
        );
        showToast('ถอดสิทธิ์ทีมงานแล้ว', 'info');
        showUndo(`ถอดสิทธิ์ ${member.displayName} แล้ว`, async () => {
          const undoRes = await fetch('/api/admin/staff', {
            method: 'POST',
            headers: adminHeaders(),
            credentials: 'include',
            body: JSON.stringify({
              discordUserId: member.discordUserId,
              displayName: member.displayName,
              role: member.role,
              permissions: member.permissions
            })
          });
          const undoData = await undoRes.json().catch(() => null);
          if (undoData?.ok) {
            setStaffMembers(prev =>
              Array.isArray(undoData.staff)
                ? undoData.staff
                : [member, ...prev.filter(m => m.discordUserId !== member.discordUserId)]
            );
            showToast(`คืนสิทธิ์ทีมงาน ${member.displayName} แล้ว`, 'success');
            void loadOwnerConsole();
          } else {
            showToast(undoData?.error || 'คืนสิทธิ์ทีมงานไม่สำเร็จ', 'error');
          }
        }, 'คืนสิทธิ์');
      }
    });
  };

  const handleCreateAutoReply = async () => {
    if (!selectedGuildId) return;
    if (!replyTrigger.trim() || !replyText.trim()) {
      showToast('กรอกคำทริกเกอร์กับข้อความตอบกลับหน่อย', 'warn');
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
      if (Array.isArray(data.autoReplies)) {
        setGuildAutoReplies(data.autoReplies);
      } else if (data.autoReply) {
        setGuildAutoReplies(prev => [data.autoReply, ...prev]);
      }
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

  const handleDeleteAutoReply = (rule: GuildAutoReply) => {
    if (!selectedGuildId) return;
    askConfirm({
      title: `ลบคำสั่งตอบกลับ "${rule.triggerText}"?`,
      description: 'บอทจะหยุดตอบกลับอัตโนมัติสำหรับคำนี้ทันที กดเลิกทำหลังลบเพื่อสร้างกฎเดิมกลับได้',
      confirmLabel: 'ยืนยันลบคำสั่งตอบกลับ',
      tone: 'danger',
      onConfirm: async () => {
        const res = await fetch(
          `/api/bot/guild-auto-replies/${rule.id}?guildId=${encodeURIComponent(selectedGuildId)}`,
          { method: 'DELETE', credentials: 'include' }
        );
        const data = await res.json().catch(() => null);
        if (!data?.ok) {
          showToast(data?.error || 'ลบคำสั่งตอบกลับไม่สำเร็จ', 'warn');
          return;
        }
        setGuildAutoReplies(prev =>
          Array.isArray(data.autoReplies) ? data.autoReplies : prev.filter(r => r.id !== rule.id)
        );
        showToast('ลบคำสั่งตอบกลับแล้ว', 'info');
        showUndo(`ลบคำสั่งตอบกลับ "${rule.triggerText}" แล้ว`, async () => {
          const undoRes = await fetch('/api/bot/guild-auto-replies', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              guildId: selectedGuildId,
              triggerText: rule.triggerText,
              matchMode: rule.matchMode,
              responseText: rule.responseText,
              useEmbed: rule.useEmbed
            })
          });
          const undoData = await undoRes.json().catch(() => null);
          if (undoData?.ok) {
            setGuildAutoReplies(prev =>
              Array.isArray(undoData.autoReplies) ? undoData.autoReplies : [rule, ...prev]
            );
            showToast('สร้างคำสั่งตอบกลับเดิมกลับแล้ว', 'success');
          } else {
            showToast(undoData?.error || 'สร้างคำสั่งตอบกลับไม่สำเร็จ', 'error');
          }
        }, 'สร้างกลับ');
      }
    });
  };

  const handleExportGuildOrdersCsv = () => {
    downloadCsvFile(
      `guild-orders-${selectedGuildId || 'server'}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['เลขออเดอร์', 'รายการยศ', 'ราคา', 'จ่ายจริง', 'ยอดจำลอง', 'สถานะ', 'ช่องทางซื้อ', 'ประเภทใบ', 'ผู้ซื้อ Discord', 'ช่องทางติดต่อ', 'ธนาคาร', 'อ้างอิงสลิป', 'วันที่'],
      guildOrders.map(o => [
        o.ref,
        o.title,
        o.price,
        isSimulatedAdminOrder(o) ? 0 : (o.paidAmount || o.price),
        isSimulatedAdminOrder(o) ? (o.paidAmount || o.price) : 0,
        o.statusTh || ORDER_STATUS_THAI[o.status]?.label || 'ไม่ทราบสถานะ',
        o.channelTh || (o.channel === 'discord_wallet' ? 'ซื้อใน Discord ด้วยกระเป๋าเซิร์ฟ' : 'ซื้อผ่านหน้าร้านประจำเซิร์ฟ'),
        isSimulatedAdminOrder(o) ? 'จำลอง ไม่นับยอดขายจริง' : 'จริง',
        o.discordUserId || '',
        o.contact || '',
        o.slipBank || '',
        o.slipRef || '',
        o.createdAt || ''
      ])
    );
    showToast('ส่งออกไฟล์ตาราง คำสั่งซื้อยศแล้ว', 'success');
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
      if (data.config) {
        setSiteConfig(data.config);
        setSavedPromoCodes({
          promo: String(data.config.promoCouponCode || ''),
          event: String(data.config.eventCouponCode || '')
        });
      }
      showToast('อัปเดตประกาศและตั้งค่าหน้าร้านแล้ว', 'success');
      loadOwnerConsole();
    } catch {
      showToast('บันทึกประกาศหน้าร้านไม่สำเร็จ', 'error');
    } finally {
      setSavingSiteConfig(false);
    }
  };

  // ปิดคูปองที่โฆษณาบนหน้าแรกทันทีหลังลองใช้เสร็จ ไม่ต้องลบโค้ดในช่องแล้วกดบันทึกเอง
  // ส่งเฉพาะช่องคูปอง ค่าอื่นที่แก้ค้างในฟอร์มจะไม่ถูกบันทึกตามไปด้วย
  // ตัวคูปองยังอยู่ในร้านเหมือนเดิม แค่ไม่โชว์บนหน้าแรกแล้ว
  const handleClosePromoCoupon = (kind: 'promo' | 'event') => {
    const code = kind === 'promo' ? savedPromoCodes.promo : savedPromoCodes.event;
    if (!code) return;
    askConfirm({
      title: kind === 'promo' ? 'ปิดคูปองหน้าแรกทันที?' : 'ปิดคูปองอีเวนต์หน้าแรกทันที?',
      description: `โค้ด ${code} จะหายจากหน้าแรกทันทีหลังยืนยัน ตัวคูปองยังอยู่ในร้านและคนที่เก็บโค้ดไว้แล้วยังใช้ได้ตามเงื่อนไขเดิม ถ้าจะโชว์อีกค่อยใส่โค้ดแล้วบันทึกใหม่`,
      confirmLabel: 'ปิดคูปองหน้าแรกเลย',
      tone: 'danger',
      onConfirm: async () => {
        setSavingSiteConfig(true);
        try {
          const res = await fetch('/api/admin/site-config', {
            method: 'POST',
            headers: adminHeaders(),
            credentials: 'include',
            body: JSON.stringify(
              kind === 'promo' ? { promoCouponCode: '' } : { eventCouponCode: '' }
            )
          });
          const data = await res.json().catch(() => null);
          if (!res.ok || !data?.ok) {
            showToast(data?.error || 'ปิดคูปองหน้าแรกไม่สำเร็จ ลองใหม่', 'error');
            return;
          }
          setSavedPromoCodes(prev => ({ ...prev, [kind]: '' }));
          setSiteConfig(prev =>
            kind === 'promo' ? { ...prev, promoCouponCode: '' } : { ...prev, eventCouponCode: '' }
          );
          showToast(`ปิดคูปอง ${code} บนหน้าแรกแล้ว`, 'success');
        } catch {
          showToast('ปิดคูปองหน้าแรกไม่สำเร็จ ลองใหม่', 'error');
        } finally {
          setSavingSiteConfig(false);
        }
      }
    });
  };

  // กล่องสถานะคูปองหน้าแรก โชว์ชัดว่ากำลังโฆษณาอยู่ หมดอายุแล้ว หรือปิดอยู่
  // พร้อมปุ่มปิดทันทีหลังลองใช้ ไม่ต้องเดาว่าโค้ดยังค้างบนหน้าแรกหรือไม่
  const renderPromoCouponStatus = (kind: 'promo' | 'event') => {
    const savedCode = kind === 'promo' ? savedPromoCodes.promo : savedPromoCodes.event;
    if (kind === 'event' && !savedCode) return null;
    const status = promoCouponStatus(savedCode, adminCoupons, siteConfigNowMs);
    const expiryText = status.expiresAt
      ? new Date(status.expiresAt).toLocaleString('th-TH', {
          dateStyle: 'medium',
          timeStyle: 'short'
        })
      : '';
    const remainMs = status.expiresAt ? Date.parse(status.expiresAt) - siteConfigNowMs : 0;
    const remainText =
      remainMs > 0
        ? remainMs >= 86_400_000
          ? `เหลือประมาณ ${Math.ceil(remainMs / 86_400_000)} วัน`
          : remainMs >= 3_600_000
            ? `เหลือประมาณ ${Math.ceil(remainMs / 3_600_000)} ชั่วโมง`
            : `เหลือประมาณ ${Math.max(1, Math.ceil(remainMs / 60_000))} นาที`
        : '';
    const label = kind === 'promo' ? 'คูปองหน้าแรก' : 'คูปองอีเวนต์หน้าแรก';
    const boxCls =
      status.state === 'off'
        ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100'
        : status.state === 'live' || status.state === 'unknown'
          ? 'border-amber-400/40 bg-amber-500/10 text-amber-100'
          : 'border-rose-400/40 bg-rose-500/10 text-rose-100';
    const headline =
      status.state === 'off'
        ? `${label} ปิดอยู่ ไม่โชว์โค้ดใดบนหน้าแรก`
        : status.state === 'live'
          ? `กำลังโชว์${label}: ${status.code}`
          : status.state === 'expired'
            ? `โค้ด ${status.code} หมดอายุแล้ว หน้าแรกซ่อนให้เองอัตโนมัติ`
            : status.state === 'inactive'
              ? `โค้ด ${status.code} ถูกปิดใช้งานอยู่ หน้าแรกไม่โชว์แล้ว`
              : status.state === 'exhausted'
                ? `โค้ด ${status.code} ใช้ครบสิทธิ์แล้ว หน้าแรกซ่อนให้เองอัตโนมัติ`
                : status.state === 'missing'
                  ? `ไม่พบคูปอง ${status.code} ในร้าน หน้าแรกจะไม่โชว์โค้ดนี้`
                  : `ตั้งโค้ด ${status.code} ไว้บนหน้าแรก แต่ตรวจสถานะคูปองตอนนี้ไม่ได้`;
    const formCode =
      kind === 'promo' ? siteConfig.promoCouponCode : siteConfig.eventCouponCode || '';
    const hasUnsavedChange = formCode.trim().toUpperCase() !== savedCode.trim().toUpperCase();

    return (
      <div className={`rounded-2xl border px-3.5 py-3 space-y-2 text-xs ${boxCls}`} role="status">
        <div className="font-bold leading-snug break-words">{headline}</div>
        {status.state === 'live' && (
          <div className="leading-relaxed break-words">
            {expiryText
              ? `คูปองหมดอายุ ${expiryText} (${remainText}) พอหมดอายุหน้าแรกจะซ่อนโค้ดให้เอง`
              : 'คูปองนี้ไม่มีวันหมดอายุ จะโชว์บนหน้าแรกต่อไปจนกว่าจะกดปิด'}
            {status.remainingUses !== null
              ? ` · เหลือสิทธิ์อีก ${status.remainingUses.toLocaleString('th-TH')} ครั้ง`
              : ''}
          </div>
        )}
        {(status.state === 'expired' ||
          status.state === 'inactive' ||
          status.state === 'exhausted' ||
          status.state === 'missing') && (
          <div className="leading-relaxed">
            โค้ดยังค้างอยู่ในช่องตั้งค่า กดปุ่มด้านล่างเพื่อล้างออกให้จบ
            {expiryText ? ` (หมดอายุ ${expiryText})` : ''}
          </div>
        )}
        {hasUnsavedChange && (
          <div className="leading-relaxed">
            ช่องโค้ดมีการแก้ที่ยังไม่บันทึก สถานะด้านบนคือโค้ดที่บันทึกจริงบนหน้าแรกตอนนี้
          </div>
        )}
        {savedCode && (
          <button
            type="button"
            disabled={savingSiteConfig}
            onClick={() => handleClosePromoCoupon(kind)}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-full bg-rose-500 hover:bg-rose-400 text-white text-[13px] font-extrabold cursor-pointer disabled:opacity-50"
          >
            {savingSiteConfig
              ? 'กำลังปิดคูปองหน้าแรก...'
              : kind === 'promo'
                ? 'ปิดคูปองหน้าแรกทันที (ลองใช้เสร็จแล้ว)'
                : 'ปิดคูปองอีเวนต์หน้าแรกทันที'}
          </button>
        )}
      </div>
    );
  };

  const postWalletAdjust = async (userId: string, delta: number, reason: string, username = '', requestRef = '') => {
    const res = await fetch('/api/bot/users/balance', {
      method: 'POST',
      headers: adminHeaders(),
      credentials: 'include',
      body: JSON.stringify({ userId, delta, amount: delta, reason, username: username || userId, confirmUsername: username || userId, confirmAmount: delta, requestRef })
    });
    const data = await res.json().catch(() => null);
    return { res, data };
  };

  const handleAdjustCustomerWallet = () => {
    const cleanId = walletAdjustUserId.trim();
    const delta = Number(walletAdjustDelta);
    if (!/^\d{15,22}$/.test(cleanId)) {
      showToast('เลือกลูกค้าจากรายชื่อค้นหาก่อนปรับยอด', 'warn');
      return;
    }
    if (!Number.isFinite(delta) || delta === 0) {
      showToast('ใส่จำนวนเงินที่จะปรับหน่อย (เริ่มที่ 0 ต้องใส่ยอดที่ไม่เท่ากับ 0)', 'warn');
      return;
    }
    const label = walletAdjustUserLabel || `ลูกค้า #${cleanId.slice(-4)}`;
    const reason = walletAdjustReason.trim() || 'แอดมินปรับยอดเครดิต';
    askConfirm({
      title: 'ยืนยันปรับยอดกระเป๋าเงินลูกค้า?',
      description: `ลูกค้า: ${label} · ${delta > 0 ? `เติมเครดิต +฿${delta.toLocaleString('th-TH')}` : `หักเครดิต -฿${Math.abs(delta).toLocaleString('th-TH')}`} · เหตุผล: ${reason} ตรวจชื่อและยอดให้ตรงก่อนยืนยัน กดเลิกทำหลังบันทึกเพื่อปรับยอดคืนได้`,
      confirmLabel: delta > 0 ? `ยืนยันเติม ฿${delta.toLocaleString('th-TH')}` : `ยืนยันหัก ฿${Math.abs(delta).toLocaleString('th-TH')}`,
      tone: delta > 0 ? 'warning' : 'danger',
      onConfirm: async () => {
        setSavingWalletAdjust(true);
        try {
          const requestRef = walletAdjustRequestRef(`${cleanId}:${delta}:${reason}`);
          const { res, data } = await postWalletAdjust(cleanId, delta, reason, label, requestRef);
          if (!res.ok || !data?.ok) {
            showToast(data?.error || 'ปรับยอดกระเป๋าเงินไม่สำเร็จ', 'error');
            return;
          }
          pendingWalletAdjustRef.current = null;
          const nextBalance = Number(data.balance ?? 0);
          const prevBalance = Number(data.previous ?? nextBalance - delta);
          setWalletAdjustResult({
            label, previous: prevBalance, balance: nextBalance, delta,
            requestRef: String(data.requestRef || requestRef), duplicate: Boolean(data.duplicate)
          });
          if (cleanId === auth?.user?.id) applyWalletBalance(nextBalance);
          showToast(data.duplicate
            ? `รายการนี้บันทึกไปแล้ว ยอดของ ${label} ยังเป็น ฿${nextBalance.toLocaleString('th-TH')} ไม่ได้ปรับซ้ำ`
            : `ปรับยอดกระเป๋าเงินของ ${label} เป็น ฿${nextBalance.toLocaleString('th-TH')} แล้ว`, 'success');
          setWalletAdjustUserId('');
          setWalletAdjustUserLabel('');
          setWalletAdjustDelta('0');
          await refreshWallet();
          setCustomerRefreshKey(k => k + 1);
          void loadOwnerConsole();
          showUndo(`ปรับยอดกระเป๋าเงินของ ${label} แล้ว`, async () => {
            const undoReason = `เลิกทำรายการปรับยอด: ${reason}`;
            const undoRef = walletAdjustRequestRef(`undo:${cleanId}:${-delta}:${undoReason}`);
            const undo = await postWalletAdjust(cleanId, -delta, undoReason, label, undoRef);
            if (undo.res.ok && undo.data?.ok) {
              pendingWalletAdjustRef.current = null;
              setWalletAdjustResult({
                label,
                previous: Number(undo.data.previous ?? nextBalance),
                balance: Number(undo.data.balance ?? prevBalance),
                delta: -delta,
                requestRef: String(undo.data.requestRef || undoRef),
                duplicate: Boolean(undo.data.duplicate)
              });
              showToast(`ปรับยอดกระเป๋าเงินของ ${label} คืนแล้ว`, 'success');
              await refreshWallet();
              setCustomerRefreshKey(k => k + 1);
              void loadOwnerConsole();
            } else {
              showToast(undo.data?.error || 'เลิกทำรายการปรับยอดไม่สำเร็จ', 'error');
            }
          }, 'ปรับยอดคืน');
        } catch {
          showToast('ปรับยอดกระเป๋าเงินไม่สำเร็จ', 'error');
        } finally {
          setSavingWalletAdjust(false);
        }
      }
    });
  };

  // ล้างรูปอัปโหลดเก่า 30 วัน: ย้ายไปถังพักบนเซิร์ฟเวอร์ กดเลิกทำย้ายกลับได้จริง
  const handleCleanupUploads = () => {
    askConfirm({
      title: 'ล้างรูปอัปโหลดเก่ากว่า 30 วัน?',
      description:
        'ไฟล์รูปที่อัปโหลดเกิน 30 วันจะย้ายไปถังพัก เปิดจากเว็บไม่ได้ กดเลิกทำหลังล้างย้ายไฟล์กลับที่เดิมได้ ถ้ารูปเก่ายังใช้ในสินค้าหรือสลิปที่ต้องตรวจย้อนหลัง อย่ากด',
      confirmLabel: 'ยืนยันล้างรูปเก่า',
      tone: 'danger',
      requireText: 'ล้างรูปเก่า',
      requireTextHint: 'พิมพ์คำว่า',
      onConfirm: async () => {
        setCleaningUploads(true);
        try {
          const res = await fetch('/api/admin/uploads/cleanup', {
            method: 'POST',
            headers: adminHeaders(),
            credentials: 'include'
          });
          const data = await res.json().catch(() => null);
          if (res.ok && data?.ok) {
            showToast(`ย้ายไฟล์อัปโหลดเก่ากว่า 30 วันไปถังพักแล้ว ${data.removed || 0} ไฟล์`, 'success');
            if (data.batchId && data.removed > 0) {
              showUndo(`ล้างรูปเก่าแล้ว ${data.removed} ไฟล์`, async () => {
                const undoRes = await fetch(
                  `/api/admin/uploads/cleanup/${encodeURIComponent(data.batchId)}/undo`,
                  { method: 'POST', headers: adminHeaders(), credentials: 'include' }
                );
                const undoData = await undoRes.json().catch(() => null);
                if (undoRes.ok && undoData?.ok) {
                  showToast(
                    `คืนไฟล์รูปกลับที่เดิมแล้ว ${undoData.restored || 0} ไฟล์`
                      + (undoData.conflicts?.length
                        ? ` (ชนชื่อไฟล์ใหม่ ${undoData.conflicts.length} ไฟล์ เก็บไว้ในถังพัก ไม่เขียนทับ)`
                        : ''),
                    undoData.conflicts?.length ? 'warn' : 'success'
                  );
                } else {
                  showToast(undoData?.error || 'คืนไฟล์รูปไม่สำเร็จ', 'error');
                }
              });
            }
          } else {
            showToast(data?.error || 'ล้างรูปเก่าไม่สำเร็จ', 'error');
          }
        } catch {
          showToast('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'error');
        } finally {
          setCleaningUploads(false);
        }
      }
    });
  };

  // โควตา AI: แยกปุ่มอัปเกรดแพ็ก ออกจากรีเซ็ตโควตาแพ็กเดิม ทั้งคู่ยืนยัน+เลิกทำคืนแพ็กเดิม
  const doSetAiQuota = async (guildId: string, planCode: string) => {
    const res = await fetch('/api/admin/ai-quota', {
      method: 'POST',
      headers: adminHeaders(),
      credentials: 'include',
      body: JSON.stringify({ guildId, planCode })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      showToast(data?.error || 'ตั้งค่าโควตา AI ไม่สำเร็จ', 'error');
      return false;
    }
    if (data.quota) {
      setAiQuotas(prev => {
        const row: AiQuotaRow = {
          ...data.quota,
          guildName: prev.find(q => q.guildId === guildId)?.guildName || data.quota.guildName || ''
        };
        return prev.some(q => q.guildId === guildId)
          ? prev.map(q => (q.guildId === guildId ? row : q))
          : [row, ...prev];
      });
    }
    void loadOwnerConsole();
    return true;
  };

  const handleAiQuotaAction = (mode: 'upgrade' | 'reset') => {
    const guildId = quotaGuildId.trim();
    if (!/^\d{15,22}$/.test(guildId)) {
      showToast('เลือกเซิร์ฟเวอร์หรือกรอกรหัสเซิร์ฟเวอร์ตัวเลข 15–22 หลักก่อน', 'warn');
      return;
    }
    const current = aiQuotas.find(q => q.guildId === guildId) || null;
    const guildLabel =
      current?.guildName || aiQuotaGuilds.find(g => g.id === guildId)?.name || `เซิร์ฟเวอร์ #${guildId.slice(-4)}`;
    if (mode === 'reset' && !current) {
      showToast('เซิร์ฟนี้ยังไม่มีโควตาเดิมให้รีเซ็ต ใช้ปุ่มอัปเกรด/ตั้งแพ็กก่อน', 'warn');
      return;
    }
    if (mode === 'upgrade' && !quotaPlanCode) {
      showToast('เลือกแพ็ก AI ที่จะตั้งให้เซิร์ฟนี้ก่อนกดอัปเกรด', 'warn');
      return;
    }
    const targetPlan = mode === 'reset' ? current!.planCode : quotaPlanCode;
    const targetLabel = AI_PLAN_OPTIONS.find(o => o.code === targetPlan)?.label || targetPlan;
    askConfirm({
      title: mode === 'reset' ? 'รีเซ็ตโควตา AI เป็นแพ็กเดิม?' : 'อัปเกรด/ตั้งแพ็กโควตา AI?',
      description:
        mode === 'reset'
          ? `${guildLabel} จะเริ่มนับโควตาใหม่เต็มจำนวนของแพ็กเดิม (${current!.planName} ใช้ไปแล้ว ${current!.usedTokens.toLocaleString('th-TH')}/${current!.monthlyTokenLimit.toLocaleString('th-TH')} โทเคน) โดยไม่เปลี่ยนแพ็ก`
          : `${guildLabel} จะเปลี่ยนเป็นแพ็ก ${targetLabel} และเริ่มนับโควตาใหม่เต็มจำนวน${current ? ` (เดิม ${current.planName} ใช้ไป ${current.usedTokens.toLocaleString('th-TH')}/${current.monthlyTokenLimit.toLocaleString('th-TH')} โทเคน)` : ''}`,
      confirmLabel: mode === 'reset' ? 'ยืนยันรีเซ็ตโควตา' : 'ยืนยันอัปเกรดแพ็ก',
      tone: 'warning',
      onConfirm: async () => {
        const ok = await doSetAiQuota(guildId, targetPlan);
        if (!ok) return;
        showToast(
          mode === 'reset' ? `รีเซ็ตโควตา AI ของ ${guildLabel} แล้ว` : `ตั้งแพ็ก AI ${targetLabel} ให้ ${guildLabel} แล้ว`,
          'success'
        );
        if (current && current.planCode !== targetPlan) {
          showUndo('เปลี่ยนแพ็กโควตา AI แล้ว', async () => {
            const undone = await doSetAiQuota(guildId, current.planCode);
            if (undone) showToast(`คืนแพ็กเดิม ${current.planName} แล้ว (โควตาเริ่มนับใหม่)`, 'success');
          }, 'คืนแพ็กเดิม');
        }
      }
    });
  };

  // แบน/ปลดแบนลูกค้าจากร้านค้า: ยืนยัน + เลิกทำสลับกลับ + อัปเดตรายชื่อทันที
  const doStoreBan = async (uid: string, reason: string) => {
    const res = await fetch(`/api/admin/users/${encodeURIComponent(uid)}/ban`, {
      method: 'POST',
      headers: adminHeaders(),
      credentials: 'include',
      body: JSON.stringify({ reason })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      showToast(data?.error || 'แบนลูกค้าไม่สำเร็จ', 'error');
      return false;
    }
    setStoreBans(prev => [
      { discordUserId: uid, reason, bannedBy: 'แอดมิน', createdAt: new Date().toISOString() },
      ...prev.filter(b => b.discordUserId !== uid)
    ]);
    setCustomerRefreshKey(k => k + 1);
    void loadOwnerConsole();
    return true;
  };

  const doStoreUnban = async (uid: string) => {
    const res = await fetch(`/api/admin/users/${encodeURIComponent(uid)}/ban`, {
      method: 'DELETE',
      headers: adminHeaders(),
      credentials: 'include'
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      showToast(data?.error || 'ปลดแบนลูกค้าไม่สำเร็จ', 'error');
      return false;
    }
    setStoreBans(prev => prev.filter(b => b.discordUserId !== uid));
    setCustomerRefreshKey(k => k + 1);
    void loadOwnerConsole();
    return true;
  };

  const handleStoreBanCustomer = (uid: string, label: string) => {
    if (!/^\d{15,22}$/.test(uid)) {
      showToast('ลูกค้ารายนี้ไม่มีรหัสบัญชีที่ใช้แบนได้', 'warn');
      return;
    }
    askConfirm({
      title: `แบนลูกค้า ${label} จากร้านค้า?`,
      description: 'ลูกค้าจะซื้อสินค้าและใช้กระเป๋าเงินในร้านไม่ได้จนกว่าจะปลดแบน กดเลิกทำหลังแบนเพื่อปลดกลับได้ทันที',
      confirmLabel: 'ยืนยันแบนลูกค้า',
      tone: 'danger',
      onConfirm: async () => {
        const ok = await doStoreBan(uid, 'แอดมินระงับการใช้ร้านชั่วคราว');
        if (ok) {
          showToast(`แบนลูกค้า ${label} แล้ว`, 'success');
          showUndo(`แบนลูกค้า ${label} แล้ว`, async () => {
            if (await doStoreUnban(uid)) showToast(`ปลดแบนลูกค้า ${label} แล้ว`, 'success');
          }, 'ปลดแบน');
        }
      }
    });
  };

  const handleStoreUnbanCustomer = (uid: string, label: string) => {
    const previous = storeBans.find(b => b.discordUserId === uid);
    askConfirm({
      title: `ปลดแบนลูกค้า ${label}?`,
      description: 'ลูกค้าจะกลับมาซื้อสินค้าและใช้กระเป๋าเงินในร้านได้อีกครั้ง',
      confirmLabel: 'ยืนยันปลดแบน',
      tone: 'warning',
      onConfirm: async () => {
        const ok = await doStoreUnban(uid);
        if (ok) {
          showToast(`ปลดแบนลูกค้า ${label} แล้ว`, 'success');
          showUndo(`ปลดแบนลูกค้า ${label} แล้ว`, async () => {
            if (await doStoreBan(uid, previous?.reason || 'แอดมินระงับการใช้ร้านชั่วคราว')) {
              showToast(`แบนลูกค้า ${label} อีกครั้งแล้ว`, 'success');
            }
          }, 'แบนอีกครั้ง');
        }
      }
    });
  };

  const filteredAdminOrders = useMemo(() => adminOrders.filter(o => {
    const q = normalizeOrderQuery(adminOrderQuery);
    // พิมพ์เลขค้นแล้วต้องเจอใบนั้นเลย ตัวกรองสถานะที่ค้างอยู่ห้ามบัง
    if (!q && adminOrderFilter === 'service' && o.category !== 'service') return false;
    if (!q && adminOrderFilter !== 'all' && adminOrderFilter !== 'service' && o.status !== adminOrderFilter) return false;
    if (!q) return true;
    return [o.ref, o.title, o.contact, o.discordUserId, o.slipRef, o.giftDiscordId]
      .filter(Boolean)
      .some(val => String(val).toLowerCase().includes(q));
  }), [adminOrders, adminOrderFilter, adminOrderQuery]);

  const visibleGuildOrders = useMemo(() => {
    const q = normalizeOrderQuery(guildOrderQuery);
    if (!q) return guildOrders;
    return guildOrders.filter(o =>
      [o.ref, o.title, o.contact, o.discordUserId, o.slipRef]
        .filter(Boolean)
        .some(val => String(val).toLowerCase().includes(q)));
  }, [guildOrders, guildOrderQuery]);

  const adminOrderTotalPages = Math.max(1, Math.ceil(filteredAdminOrders.length / ADMIN_PAGE_SIZE));
  const safeAdminOrderPage = Math.min(adminOrderPage, adminOrderTotalPages);
  const pagedAdminOrders = filteredAdminOrders.slice(
    (safeAdminOrderPage - 1) * ADMIN_PAGE_SIZE,
    safeAdminOrderPage * ADMIN_PAGE_SIZE
  );

  const handleExportAdminOrdersCsv = () => {
    downloadCsvFile(
      `orders-${new Date().toISOString().slice(0, 10)}.csv`,
      ['เลขออเดอร์', 'ประเภทใบ', 'รายการ', 'หมวด', 'ราคา', 'จ่ายจริง', 'ยอดจำลอง', 'สถานะ', 'สถานะบริการ', 'Discord ID', 'ติดต่อ', 'วันที่'],
      filteredAdminOrders.map(o => [
        o.ref,
        isSimulatedAdminOrder(o) ? 'จำลอง ไม่นับยอดขายจริง' : 'จริง',
        o.title,
        o.category || 'digital',
        o.fullPrice || o.price,
        // ใบจำลองจ่ายจริงเป็นศูนย์เสมอ ไม่หยิบราคามาแทนยอดจ่าย
        isSimulatedAdminOrder(o) ? 0 : (o.paidAmount || o.price),
        isSimulatedAdminOrder(o) ? (o.paidAmount || o.price) : 0,
        o.status,
        o.serviceStatus || '',
        o.discordUserId || '',
        o.contact || '',
        o.createdAt || ''
      ])
    );
    showToast(`ส่งออกไฟล์ตาราง ${filteredAdminOrders.length} ออเดอร์แล้ว`, 'success');
  };

  const handleExportAuditLogsCsv = () => {
    downloadCsvFile(
      `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      ['เวลา', 'คนทำ', 'บทบาท', 'การกระทำ', 'เป้าหมาย', 'สรุป'],
      auditLogs.map(lg => [lg.createdAt, lg.actorTag, lg.actorRole, lg.action, lg.targetId, lg.summary])
    );
    showToast('ส่งออกไฟล์ตารางบันทึกการทำงานแล้ว', 'success');
  };

  // Setup wizard steps completion flags for guild tab
  const stepBotReady = Boolean(selectedGuild?.botPresent && permStatus?.ready);
  const stepWalletReady = Boolean(settings.walletPhone);
  const stepShopReady = isRoleShopStepReady(savedRoleShopItems, settings.roleShopItems);

  const maxDailyRevenue = Math.max(
    1,
    ...(analytics?.dailySeries || []).map(d => Number(d.revenue || 0))
  );

  // ยอดขายวันนี้จาก dailySeries (จับคู่ด้วยวันที่จริง ไม่เดาว่าตัวสุดท้ายคือวันนี้)
  const todayKey = new Date().toLocaleDateString('en-CA');
  const todaySales = (analytics?.dailySeries || []).find(d => String(d.date).slice(0, 10) === todayKey) || null;

  // สรุปลูกค้าจากออเดอร์ที่โหลดมาแล้ว (อัปเดตทันทีเมื่อออเดอร์เปลี่ยน ไม่ต้องค้นซ้ำ)
  const customerRows = useMemo(() => {
    const bannedCustomerIds = new Set(storeBans.map(b => b.discordUserId));
    const map = new Map<
      string,
      {
        id: string;
        label: string;
        contact: string;
        orders: number;
        spent: number;
        statuses: string[];
        lastStatus: string;
        lastRef: string;
        lastAt: string;
        banned: boolean;
      }
    >();
    for (const o of adminOrders) {
      const id = String(o.discordUserId || o.contact || '').trim();
      if (!id) continue;
      const row =
        map.get(id) ||
        {
          id,
          label: o.contact || `ลูกค้า #${id.slice(-4)}`,
          contact: o.contact || '',
          orders: 0,
          spent: 0,
          statuses: [],
          lastStatus: o.status,
          lastRef: o.ref,
          lastAt: o.createdAt || '',
          banned: bannedCustomerIds.has(id)
        };
      // ใบจำลองโชว์ในรายการออเดอร์ได้ แต่จำนวนใบและยอดซื้อจริงของลูกค้าห้ามนับใบจำลอง
      if (!isSimulatedAdminOrder(o)) row.orders += 1;
      if (!isSimulatedAdminOrder(o) && (o.status === 'paid' || o.status === 'delivered')) {
        row.spent += Number(o.paidAmount || o.price || 0);
      }
      if (!row.statuses.includes(o.status)) row.statuses.push(o.status);
      if ((o.createdAt || '') >= row.lastAt) {
        row.lastAt = o.createdAt || '';
        row.lastStatus = o.status;
        row.lastRef = o.ref;
      }
      row.banned = bannedCustomerIds.has(id);
      map.set(id, row);
    }
    return [...map.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  }, [adminOrders, storeBans]);
  const filteredCustomers = useMemo(() => customerRows.filter(c => {
    if (customerStatusFilter === 'banned' && !c.banned) return false;
    if (
      customerStatusFilter !== 'all' &&
      customerStatusFilter !== 'banned' &&
      !c.statuses.includes(customerStatusFilter)
    )
      return false;
    const q = customerQuery.trim().toLowerCase();
    if (!q) return true;
    return [c.id, c.label, c.contact, c.lastRef].some(v => String(v).toLowerCase().includes(q));
  }), [customerRows, customerStatusFilter, customerQuery]);
  const customerTotalPages = Math.max(1, Math.ceil(filteredCustomers.length / ADMIN_PAGE_SIZE));
  const safeCustomerPage = Math.min(customerPage, customerTotalPages);
  const pagedCustomers = filteredCustomers.slice(
    (safeCustomerPage - 1) * ADMIN_PAGE_SIZE,
    safeCustomerPage * ADMIN_PAGE_SIZE
  );

  const canSeeNavItem = (item: AdminNavItem) => {
    if (item.tab === 'owner' && !showOwnerTab) return false;
    if (item.tab === 'guild' && !auth?.authenticated) return false;
    // ยังไม่ปลดล็อกหลังบ้าน เห็นแค่ทางเข้าหลังบ้าน ไม่เห็นโครงเมนูข้างใน
    if (item.tab === 'owner' && !adminUnlocked) return item.id === 'admin-owner-analytics' && effectiveSubTab !== 'owner';
    if (adminUnlocked && item.tab === 'owner' && !canSeeAdminSection(item, ownerAuthInfo.isOwner, ownerAuthInfo.permissions)) {
      return false;
    }
    return true;
  };
  const visibleNavItems = ADMIN_NAV_ITEMS.filter(canSeeNavItem);
  const navSearching = navQuery.trim().length > 0;
  const filteredNavItems = navSearching
    ? searchAdminNavItems(visibleNavItems, navQuery)
    : visibleNavItems.filter(
        item =>
          item.tab === effectiveSubTab ||
          item.id === 'admin-invite' ||
          ((effectiveSubTab === 'owner' || effectiveSubTab === 'invite') && item.id === 'admin-guild-server') ||
          (effectiveSubTab !== 'owner' && item.id === 'admin-owner-analytics')
      );
  const goToAdminSection = (item: AdminNavItem) => {
    setActiveSection(item.id);
    if (item.id === 'admin-guild-cleanup') setCleanupOpen(true);
    if (item.tab !== effectiveSubTab) setSubTab(item.tab);
    if (focusMode) {
      // ส่วนที่เลือกจะโผล่แทนส่วนเดิม เลื่อนไปหัวเนื้อหาให้เห็นตั้งแต่ต้นส่วน
      window.setTimeout(() => {
        document
          .querySelector('.admin-content')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
      return;
    }
    const scroll = () => {
      const el = document.getElementById(item.id);
      if (!el) return false;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      // หัวข้อต้องไม่ถูกแถบบนบัง ถ้าเลื่อนแล้วยังชิดเกินไปให้ขยับลงอีก
      window.setTimeout(() => {
        const top = el.getBoundingClientRect().top;
        if (top < 116) window.scrollBy({ top: top - 124, behavior: 'smooth' });
      }, 380);
      return true;
    };
    window.setTimeout(() => {
      if (!scroll()) {
        window.setTimeout(() => {
          if (!scroll()) showToast('ส่วนนี้ยังไม่พร้อมแสดง (อาจต้องปลดล็อกสิทธิ์หรือรอโหลดข้อมูลก่อน)', 'info');
        }, 450);
      }
    }, 90);
  };
  // ระหว่างโหลดครั้งแรกยังไม่โชว์เลขศูนย์หลอก ให้โชว์เครื่องหมายรอแทน
  const ownerCount = (n: number) => (ownerLoadedOnce ? String(n) : '…');

  return (
    <div data-admin-focus={focusMode && auth?.authenticated ? 'true' : 'false'} data-admin-focus-section={activeSection} className="admin-page max-w-7xl mx-auto px-3 sm:px-4 pt-4 md:pt-8 pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-20 scroll-mb-36 space-y-4 sm:space-y-6 min-w-0 overflow-x-clip [&_input]:min-w-0 [&_select]:min-w-0 [&_textarea]:min-w-0 [&_h2]:[overflow-wrap:anywhere] [&_h3]:[overflow-wrap:anywhere]">
      <section className="border-b border-white/[0.08] pb-3.5 sm:pb-5 flex flex-col lg:flex-row lg:items-end justify-between gap-3 sm:gap-4 min-w-0">
        <div className="space-y-1.5 sm:space-y-2 max-w-2xl">
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white leading-[1.18] [text-wrap:balance] break-words">
            จัดการบอทและร้านประจำเซิร์ฟ
          </h1>
          <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
            {auth?.authenticated
              ? 'เชิญบอทเข้าเซิร์ฟ กดใช้คำสั่ง ตั้งชื่อเล่นบอท สียศ เบอร์รับเงิน และเปิดหน้าร้านขายยศแยกเฉพาะเซิร์ฟของคุณ'
              : 'เชิญบอทเข้าเซิร์ฟเวอร์ Discord ดูคำสั่งทั้งหมด และเข้าสู่ระบบเพื่อตั้งค่าบอทในเซิร์ฟที่คุณดูแล'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 sm:gap-2 border-b border-white/[0.08] lg:border-b-0 self-start lg:self-auto max-w-full" role="tablist" aria-label="หมวดจัดการบอท">
          <button
            type="button"
            role="tab"
            aria-selected={effectiveSubTab === 'guild'}
            onClick={() => setSubTab('guild')}
            className={`min-h-[44px] px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              effectiveSubTab === 'guild'
                ? 'border-[#e12d84] text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            ตั้งค่าเฉพาะเซิร์ฟ
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveSubTab === 'invite'}
            onClick={() => setSubTab('invite')}
            className={`min-h-[44px] px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              effectiveSubTab === 'invite'
                ? 'border-[#e12d84] text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>เชิญบอทและคำสั่ง</span>
          </button>
          {showOwnerTab && (
            <button
              type="button"
              role="tab"
              aria-selected={effectiveSubTab === 'owner'}
              onClick={() => setSubTab('owner')}
              className={`min-h-[44px] px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                effectiveSubTab === 'owner'
                  ? 'border-[#e12d84] text-white'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Lock className="w-3 h-3" />
              <span>หลังบ้านร้าน</span>
            </button>
          )}
        </div>
      </section>

      <div className={auth?.authenticated ? 'lg:grid lg:grid-cols-[232px_minmax(0,1fr)] lg:gap-7 lg:items-start' : 'min-w-0'}>
        {auth?.authenticated && (
        <aside className="pb-3 mb-4 border-b border-white/[0.08] bg-[#09090d]/85 backdrop-blur-md lg:bg-transparent lg:backdrop-blur-none lg:border-b-0 lg:border-r lg:pr-5 lg:mb-0 lg:pb-0 sticky top-[72px] z-30 lg:top-20 space-y-2.5 lg:space-y-3 min-w-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              autoComplete="off"
              value={navQuery}
              onChange={e => setNavQuery(e.target.value)}
              placeholder="ค้นเมนู เช่น สินค้า สต็อก ออเดอร์…"
              aria-label="ค้นหาเมนูและส่วนงานแอดมิน"
              className="glass-input w-full rounded-xl pl-9 pr-3.5 py-2 text-xs"
            />
          </div>
          <p className={`${navSearching ? 'block' : 'hidden lg:block'} text-xs text-zinc-400 px-0.5 leading-relaxed`}>
            {navSearching
              ? `เจอ ${filteredNavItems.length} เมนูจากทุกแท็บ กดแล้วจะสลับแท็บให้เอง`
              : 'ค้นเมนูข้ามแท็บตามสิทธิ์ที่มีได้ทันที'}
          </p>
          <nav
            aria-label="เมนูส่วนงานแอดมิน"
            className="chip-row flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible pb-1.5 lg:pb-0 -mx-1 px-1 pr-7 lg:mx-0 lg:px-0 lg:[mask-image:none]"
          >
            {filteredNavItems.map(item => {
              const isActive = activeSection === item.id && item.tab === effectiveSubTab;
              return (
                <button
                  key={`${item.tab}-${item.id}-${item.label}`}
                  type="button"
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => goToAdminSection(item)}
                  className={`flex items-center shrink-0 lg:shrink whitespace-nowrap lg:whitespace-normal text-left min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-white/[0.1] text-white border-l-2 border-[#e12d84]'
                      : 'text-zinc-300 border-l-2 border-transparent hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  {item.id === 'admin-owner-analytics' && !adminUnlocked ? 'หลังบ้านร้าน' : item.label}
                  {navSearching && item.tab !== effectiveSubTab && (
                    <span className="ml-1.5 text-xs text-zinc-400">
                      ({item.tab === 'owner' ? 'หลังบ้านร้าน' : item.tab === 'guild' ? 'ตั้งค่าเซิร์ฟ' : 'เชิญบอท'})
                    </span>
                  )}
                </button>
              );
            })}
            {filteredNavItems.length === 0 && (
              <p className="text-xs text-zinc-400 px-2 py-1.5 whitespace-nowrap">
                ไม่พบเมนูที่ตรงกับ "{navQuery}" ลองคำอื่น เช่น สินค้า สต็อก ออเดอร์
              </p>
            )}
          </nav>
          <button
            type="button"
            aria-pressed={focusMode}
            onClick={() => setFocusMode(v => !v)}
            className="btn-glass w-full min-h-[44px] px-3.5 py-2 rounded-full text-xs font-bold cursor-pointer"
          >
            {focusMode ? 'กำลังดูทีละส่วน · กดเพื่อดูทั้งหมด' : 'กำลังดูทั้งหมด · กดเพื่อดูทีละส่วน'}
          </button>
        </aside>
        )}
        <div className="admin-content min-w-0 space-y-6 scroll-mt-[248px] lg:scroll-mt-24">
      {!authChecked && subTab !== 'invite' ? (
        <div className="py-8 text-center" role="status" aria-label="กำลังเช็กบัญชี">
          <img src={BRAND_AVATAR_URL} alt="" className="mx-auto h-10 w-10 rounded-2xl animate-pulse" />
          <p className="mt-3 text-xs text-zinc-400">กำลังเช็กบัญชี Discord ของคุณ…</p>
        </div>
      ) : effectiveSubTab === 'invite' ? (
        <div id="admin-invite" className="scroll-mt-32 min-w-0">
          <InvitePage embedded />
        </div>
      ) : effectiveSubTab === 'guild' ? (
        !auth?.authenticated ? (
          <div className="surface-flat rounded-2xl p-5 sm:p-10 mb-8 lg:mb-0 scroll-mt-24 text-center space-y-3.5 sm:space-y-4">
            <h2 className="text-lg font-extrabold text-white">เข้าสู่ระบบ Discord เพื่อตั้งค่าบอทในเซิร์ฟของคุณ</h2>
            <p className="text-xs sm:text-sm text-zinc-300 max-w-md mx-auto leading-relaxed">
              บัญชีที่ดูแลเซิร์ฟเวอร์ Discord ไหนอยู่ จะตั้งค่าบอทและเปิดหน้าร้านขายยศของเซิร์ฟนั้นได้ทันทีหลังเข้าสู่ระบบ
            </p>
            <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-left max-w-3xl mx-auto">
              {[
                'ชื่อบอท สียศ และเบอร์รับเงินของเซิร์ฟ',
                'ร้านขายยศ ส่งแผงขายเข้าห้องได้เลย',
                'ข้อความต้อนรับและตั๋วช่วยเหลือ'
              ].map(text => (
                <li
                  key={text}
                  className="flex items-start gap-2 rounded-lg bg-white/[0.025] border border-white/[0.08] px-3.5 py-3 text-xs font-semibold text-zinc-200 leading-relaxed"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => openAuthModal()}
                className="w-full sm:w-auto min-h-[52px] px-8 py-3 rounded-full bg-[#5865F2] hover:bg-[#4752c4] text-white text-sm font-bold cursor-pointer"
              >
                เข้าสู่ระบบด้วย Discord
              </button>
              <button
                type="button"
                onClick={() => setSubTab('invite')}
                className="min-h-[44px] px-2 text-xs font-semibold text-zinc-300 underline underline-offset-4 hover:text-white cursor-pointer"
              >
                ยังไม่ได้เชิญบอท ดูวิธีเชิญและคำสั่งก่อน
              </button>
            </div>
          </div>
        ) : (auth.managedGuilds || []).length === 0 ? (
          <div className="glass-panel rounded-[26px] p-4 sm:p-6 sm:p-10 text-center space-y-4">
            <h2 className="text-lg font-extrabold text-white">บัญชีนี้ยังไม่มีเซิร์ฟเวอร์ที่มีสิทธิ์ตั้งค่าบอท</h2>
            <p className="text-xs sm:text-sm text-zinc-300 max-w-md mx-auto leading-relaxed">
              ต้องเป็นบัญชีที่ดูแลเซิร์ฟเวอร์ Discord อย่างน้อย 1 แห่ง ถึงจะปรับตั้งค่าบอทและร้านขายยศประจำเซิร์ฟได้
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
            <div id="admin-guild-server" className="glass-panel rounded-[26px] p-4 sm:p-5 space-y-4 scroll-mt-32">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <label className="block text-[11px] text-zinc-400 mb-1.5">เลือกเซิร์ฟเวอร์ที่ต้องการตั้งค่า</label>
                  <select
                    aria-label="เลือกเซิร์ฟเวอร์ที่ต้องการตั้งค่า"
                    value={selectedGuildId}
                    onChange={e => setSelectedGuildId(e.target.value)}
                    className="glass-input w-full min-w-0 sm:max-w-sm rounded-full px-4 py-2.5 text-xs font-semibold"
                  >
                    {(auth.managedGuilds || []).map(g => (
                      <option key={g.id} value={g.id}>
                        {guildOptionLabel(g, auth.managedGuilds || [])}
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
                    aria-busy={savingGuild}
                    onClick={handleSaveGuildSettings}
                    className="btn-glow-white px-6 py-2.5 rounded-full text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    <span>{savingGuild ? 'กำลังบันทึก…' : 'บันทึกการตั้งค่าเซิร์ฟนี้'}</span>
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
                    <span>2. ใส่เบอร์รับเงิน</span>
                  </span>
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <span className={`inline-flex items-center gap-1.5 ${stepShopReady ? 'text-emerald-300 font-semibold' : ''}`}>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>3. เลือกยศที่ขายและบันทึก{stepShopReady ? '' : ' (ยังไม่เสร็จ)'}</span>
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
                      onClick={() =>
                        goToAdminSection({
                          id: 'admin-guild-cleanup',
                          label: 'ลบห้องและยศ',
                          keywords: '',
                          tab: 'guild'
                        })
                      }
                      className="min-h-[44px] px-2 py-1.5 text-[11px] font-semibold text-zinc-400 underline underline-offset-4 hover:text-zinc-100 cursor-pointer"
                    >
                      ลบห้องหรือยศ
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

            {guildFirstLoading && (
              <SectionSkeleton label="กำลังโหลดห้อง ยศ ตั๋ว และตั้งค่าของเซิร์ฟนี้…" rows={3} />
            )}
            {guildLoading && guildLoadedOnce && (
              <p className="text-[11px] text-zinc-400" role="status">
                กำลังโหลดข้อมูลเซิร์ฟที่เลือกใหม่ ข้อมูลเดิมยังแสดงอยู่ระหว่างรอ
              </p>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Identity + Wallet Phone */}
              <div id="admin-guild-identity" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-4 scroll-mt-32 min-w-0">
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
                    <label className="block text-xs text-zinc-300 mb-1.5">สียศบอท</label>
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
                    <div className="flex items-center gap-2">
                      <input
                        type={showGuildPhone ? 'tel' : 'password'}
                        value={settings.walletPhone}
                        onChange={e => setSettings(prev => ({ ...prev, walletPhone: e.target.value }))}
                        placeholder="09xxxxxxxx"
                        autoComplete="off"
                        className="glass-input flex-1 min-w-0 rounded-full px-4 py-2 text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowGuildPhone(v => !v)}
                        className="btn-glass px-3 py-2 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {showGuildPhone ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        <span>{showGuildPhone ? 'ซ่อนเบอร์' : 'แสดงเบอร์'}</span>
                      </button>
                    </div>
                    {settings.walletPhone && !showGuildPhone && (
                      <p className="text-[11px] text-zinc-500 mt-1">
                        เบอร์ที่บันทึก: <MaskedValue value={settings.walletPhone} kind="phone" label="เบอร์รับเงิน" />
                      </p>
                    )}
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
                          {channelOptionLabel(c, resources.textChannels, resources.categories)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="pt-4 border-t border-white/[0.08] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-white">รายการยศที่เปิดขาย</h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAutoRoleShopSetup}
                        className="btn-glow-white px-3 py-1.5 rounded-full text-[11px] font-extrabold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Zap className="w-3 h-3" />
                        <span>ตั้งยศขายให้เลย</span>
                      </button>
                      <button
                        type="button"
                        onClick={addRoleShopItem}
                        className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>เพิ่มยศที่ขาย</span>
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] leading-5 text-zinc-400">
                    กดตั้งยศขายให้เลย ระบบร่างรายการจากยศสมาชิกธรรมดาในเซิร์ฟนี้ให้เอง
                    ไม่แตะยศทีมงานหรือยศสิทธิ์ผู้ดูแล ตรวจราคาแล้วกดบันทึกการตั้งค่าเซิร์ฟนี้
                    จากนั้นส่งแผงขายยศเข้าห้องได้เลย
                  </p>
                  {!guildFirstLoading && validateRoleShopDraft(settings.roleShopItems, resources.roles).length > 0 && (
                    <div className="rounded-2xl border border-amber-300/25 bg-amber-300/[0.07] px-3 py-2 text-[11px] leading-5 text-amber-200">
                      {validateRoleShopDraft(settings.roleShopItems, resources.roles).map(issue => (
                        <p key={issue}>{issue}</p>
                      ))}
                    </div>
                  )}

                  {settings.roleShopItems.length === 0 && (
                    <AdminEmptyState
                      title={guildEmptyTitle('ยังไม่มียศที่เปิดขาย')}
                      description="กดตั้งยศขายให้เลยเพื่อร่างรายการจากยศในเซิร์ฟนี้ หรือกดเพิ่มยศที่ขายแล้วเลือกเอง จากนั้นตรวจราคาและกดบันทึกการตั้งค่าเซิร์ฟนี้"
                    />
                  )}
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
                            askConfirm({
                              title: `ลบยศที่ขาย "${item.title}"?`,
                              description: 'รายการนี้จะหายจากแบบฟอร์ม กดเลิกทำหลังลบเพื่อคืนรายการเดิมได้ (ยังไม่บันทึกจนกว่าจะกดบันทึกการตั้งค่าเซิร์ฟ)',
                              confirmLabel: 'ยืนยันลบยศที่ขาย',
                              tone: 'danger',
                              onConfirm: () => {
                                setSettings(prev => ({
                                  ...prev,
                                  roleShopItems: prev.roleShopItems.filter((_, i) => i !== idx)
                                }));
                                showUndo(`ลบยศที่ขาย "${item.title}" แล้ว`, () => {
                                  setSettings(prev => {
                                    const next = [...prev.roleShopItems];
                                    next.splice(Math.min(idx, next.length), 0, item);
                                    return { ...prev, roleShopItems: next };
                                  });
                                });
                              }
                            })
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
                              {roleOptionLabel(r, resources.roles)}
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
                          {channelOptionLabel(c, resources.textChannels, resources.categories)}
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
              <div id="admin-guild-welcome" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-4 scroll-mt-32 min-w-0">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">ข้อความต้อนรับและห้องตั๋วช่วยเหลือ</h2>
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
                          {channelOptionLabel(c, resources.textChannels, resources.categories)}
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
                              {roleOptionLabel(r, resources.roles)}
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
                  {showWelcomeImageUrl ? (
                    <input
                      type="text"
                      value={settings.welcomeImage}
                      onChange={e => setSettings(prev => ({ ...prev, welcomeImage: e.target.value }))}
                      placeholder="วางลิงก์รูปแบนเนอร์ต้อนรับ"
                      aria-label="ลิงก์รูปแบนเนอร์ต้อนรับ"
                      className="glass-input flex-1 min-w-[180px] rounded-full px-4 py-2 text-xs"
                    />
                  ) : (
                    <span className="flex-1 min-w-[180px] rounded-full border border-white/10 bg-white/[0.04] px-4 py-2 text-xs text-zinc-200">
                      รูปต้อนรับ: {imagePathLabel(settings.welcomeImage)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowWelcomeImageUrl(v => !v)}
                    className="btn-glass px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer shrink-0"
                  >
                    {showWelcomeImageUrl ? 'ซ่อนช่องลิงก์' : 'วางลิงก์รูปเอง'}
                  </button>
                  <label className="btn-glass px-3.5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingWelcome ? 'กำลังอัปโหลด...' : 'อัปโหลดรูป'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="sr-only"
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
                    ลองส่งการ์ดต้อนรับ
                  </button>
                </div>

                <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Ticket className="w-3.5 h-3.5 text-amber-300" />
                    <span>ตั๋วช่วยเหลือและบันทึกแชท ({tickets.filter(t => t.status === 'open').length} เปิดอยู่)</span>
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-300 mb-1.5">
                      ยศทีมงานที่เห็นห้องตั๋วช่วยเหลือ
                    </label>
                    <select
                      value={settings.staffRoleId}
                      onChange={e => setSettings(prev => ({ ...prev, staffRoleId: e.target.value }))}
                      className="glass-input w-full rounded-full px-4 py-2 text-xs"
                    >
                      <option value="">-- อัตโนมัติ (หายศทีมงานให้เอง) --</option>
                      {resources.roles.map(r => (
                        <option key={r.id} value={r.id}>
                          {roleOptionLabel(r, resources.roles, { dangerousNote: false })}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-zinc-400 mt-1">
                      ยศนี้จะเห็นและตอบในห้องตั๋วช่วยเหลือได้ทุกห้อง กดบันทึกการตั้งค่าด้านบนเพื่อใช้งาน
                    </p>
                  </div>
                  {tickets.length === 0 ? (
                    <AdminEmptyState title={guildEmptyTitle('ยังไม่มีตั๋วช่วยเหลือในเซิร์ฟเวอร์นี้')} description="เมื่อสมาชิกเปิดตั๋วช่วยเหลือ รายการและบันทึกแชทจะแสดงที่นี่" />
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
                                onClick={() => handleCloseTicket(t.channelId, t.openerTag)}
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
              <div id="admin-guild-analytics" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-4 scroll-mt-32">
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
                {(guildAnalytics.walletOrders?.pendingOrders || guildAnalytics.walletOrders?.refundedOrders || guildAnalytics.testOrders?.totalOrders) ? (
                  <p className="text-[11px] text-zinc-400 mt-3">
                    รายได้นับเฉพาะใบมอบยศแล้ว รวมใบกดซื้อใน Discord ด้วยกระเป๋าเซิร์ฟ
                    {guildAnalytics.walletOrders?.pendingOrders ? ` · ใบค้างหักเงินแล้วรอมอบยศ ${guildAnalytics.walletOrders.pendingOrders} ใบ ฿${guildAnalytics.walletOrders.pendingAmount.toLocaleString('th-TH')} ยังไม่นับรายได้` : ''}
                    {guildAnalytics.walletOrders?.refundedOrders ? ` · คืนเงินแล้ว ${guildAnalytics.walletOrders.refundedOrders} ใบ ฿${guildAnalytics.walletOrders.refundedAmount.toLocaleString('th-TH')}` : ''}
                    {guildAnalytics.testOrders?.totalOrders ? ` · ออเดอร์จำลอง ${guildAnalytics.testOrders.totalOrders} ใบ แยกออกจากยอดขายจริง` : ''}
                  </p>
                ) : null}
              </div>
            )}

            {/* Auto-Mod, Anti-Raid & XP Leveling + Invite Tracker */}
            <div id="admin-guild-automod" className="grid grid-cols-1 lg:grid-cols-2 gap-6 scroll-mt-32">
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
                          {channelOptionLabel(c, resources.textChannels, resources.categories)}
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
                          {channelOptionLabel(c, resources.textChannels, resources.categories)}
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
                              {roleOptionLabel(r, resources.roles)}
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
                  {(settings.leveling?.roleRewards || []).length === 0 ? (
                    <AdminEmptyState
                      title={guildEmptyTitle('ยังไม่มีรางวัลยศตามเลเวล')}
                      description="เลือกเลเวลและยศรางวัลด้านบน แล้วกดเพิ่มรางวัล จากนั้นบันทึกการตั้งค่าเซิร์ฟ"
                    />
                  ) : (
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
                                askConfirm({
                                  title: `ลบรางวัลยศเลเวล ${rw.level}?`,
                                  description: `สมาชิกที่ถึงเลเวล ${rw.level} จะไม่ได้ยศ @${roleName} อัตโนมัติอีก กดเลิกทำหลังลบเพื่อคืนรางวัลเดิมได้ (ยังไม่บันทึกจนกว่าจะกดบันทึกการตั้งค่าเซิร์ฟ)`,
                                  confirmLabel: 'ยืนยันลบรางวัล',
                                  tone: 'danger',
                                  onConfirm: () => {
                                    setSettings(prev => ({
                                      ...prev,
                                      leveling: {
                                        ...(prev.leveling || DEFAULT_LEVELING),
                                        roleRewards: (prev.leveling?.roleRewards || []).filter(
                                          x => x.level !== rw.level
                                        )
                                      }
                                    }));
                                    showUndo(`ลบรางวัลยศเลเวล ${rw.level} แล้ว`, () => {
                                      setSettings(prev => {
                                        const cur = prev.leveling || DEFAULT_LEVELING;
                                        return {
                                          ...prev,
                                          leveling: {
                                            ...cur,
                                            roleRewards: [
                                              ...cur.roleRewards.filter(x => x.level !== rw.level),
                                              rw
                                            ].sort((a, b) => a.level - b.level)
                                          }
                                        };
                                      });
                                    });
                                  }
                                })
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
                      <AdminEmptyState title={guildEmptyTitle('ยังไม่มีสถิติ XP ในเซิร์ฟเวอร์นี้')} description="เปิดระบบ XP และให้สมาชิกเริ่มแชท อันดับจะแสดงที่นี่" />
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
                    <AdminEmptyState title={guildEmptyTitle('ยังไม่มีสถิติ Invite Tracker')} description="เมื่อมีสมาชิกเชิญเพื่อนเข้าเซิร์ฟ อันดับผู้เชิญจะแสดงที่นี่" />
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
            <div id="admin-guild-orders" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-4 scroll-mt-32">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-amber-300" />
                    <span>คำสั่งซื้อยศประจำเซิร์ฟ ({guildOrders.length})</span>
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    เช็กหลักฐานโอนเงินของลูกค้าในเซิร์ฟนี้ แล้วกดอนุมัติให้ยศไปเลย
                  </p>
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={guildOrderQuery}
                    onChange={e => setGuildOrderQuery(e.target.value)}
                    placeholder="ค้นเลขออเดอร์ รวมใบจำลองเก่า..."
                    aria-label="ค้นหาออเดอร์ของเซิร์ฟนี้"
                    className="glass-input rounded-full pl-8 pr-3.5 py-1.5 text-xs w-60 max-w-full"
                  />
                </div>
                {guildOrders.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportGuildOrdersCsv}
                    className="btn-glass px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ส่งออกตาราง</span>
                  </button>
                )}
              </div>

              {visibleGuildOrders.length === 0 ? (
                <AdminEmptyState title={guildOrderQuery.trim() ? 'ไม่พบออเดอร์ที่ค้นหาในเซิร์ฟนี้' : guildEmptyTitle('ยังไม่มีคำสั่งซื้อยศในเซิร์ฟเวอร์นี้')} description={guildOrderQuery.trim() ? 'ลองเช็กเลขออเดอร์อีกครั้ง ใบจำลองเก่าค้นด้วยเลข TEST- ได้' : 'เมื่อลูกค้าซื้อยศผ่านลิงก์ร้านประจำเซิร์ฟหรือกดซื้อใน Discord ด้วยกระเป๋าเซิร์ฟ ออเดอร์จะแสดงที่นี่ใบเดียวกัน'} />
              ) : (
                <div className="space-y-2.5">
                  {visibleGuildOrders.map(o => {
                    const baseSt = ORDER_STATUS_THAI[o.status] || { label: o.statusTh || 'ไม่ทราบสถานะ', cls: 'text-zinc-300' };
                    // ใบจำลองโชว์สถานะจำลองของตัวเอง ไม่ใช้คำของใบจริง
                    const st = o.isTest && o.statusTh ? { ...baseSt, label: o.statusTh } : baseSt;
                    const fromDiscordWallet = o.channel === 'discord_wallet' || o.source === 'discord_wallet';
                    const fromDiscordTest = o.channel === 'discord_test' || o.source === 'discord_test';
                    const deliverBlockReason =
                      o.status === 'pending_payment'
                        ? 'ยังไม่จ่ายเงิน ส่งของไม่ได้'
                        : o.status === 'pending_review' && !o.slipImageUrl && !o.slipRef
                          ? 'ไม่พบหลักฐานสลิป อนุมัติไม่ได้'
                          : '';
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
                              {o.isTest && <span className="text-amber-300 font-semibold">ออเดอร์จำลอง ไม่นับยอดขายจริง</span>}
                              {fromDiscordWallet && <span className="text-sky-300">ซื้อใน Discord ด้วยกระเป๋าเซิร์ฟ</span>}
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
                          {fromDiscordWallet && o.status === 'claimed' && (
                            <span className="text-[11px] text-amber-300">ใบค้างจัดการจากปุ่มออเดอร์ยศค้างบนแผงร้านยศใน Discord</span>
                          )}
                          {/* ใบจำลองทุกทางตัดสินจากเว็บนี้ได้เลย ไม่ต้องกลับไป Discord */}
                          {o.isTest && o.status === 'pending_payment' && (
                            <button
                              type="button"
                              onClick={() => void handleSimulatedSlip(o, 'submit', 'guild')}
                              className="px-3 py-1.5 rounded-full bg-violet-500/20 text-violet-100 text-[11px] font-semibold cursor-pointer"
                            >
                              ส่งสลิปจำลอง
                            </button>
                          )}
                          {o.isTest && o.status === 'pending_review' && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleSimulatedSlip(o, 'approve', 'guild')}
                                className="px-3.5 py-1.5 rounded-full bg-violet-400 text-zinc-950 text-[11px] font-bold cursor-pointer"
                              >
                                อนุมัติสลิปจำลอง
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSimulatedSlip(o, 'reject', 'guild')}
                                className="px-3 py-1.5 rounded-full bg-white/[0.08] text-zinc-200 text-[11px] font-semibold cursor-pointer"
                              >
                                ปฏิเสธสลิปจำลอง
                              </button>
                            </>
                          )}
                          {!o.isTest && !fromDiscordWallet && !fromDiscordTest && o.status !== 'delivered' && o.status !== 'cancelled' && (
                            <>
                              <span className="inline-flex flex-col items-start gap-1">
                                <button
                                  type="button"
                                  disabled={Boolean(deliverBlockReason)}
                                  title={deliverBlockReason || undefined}
                                  onClick={() => handleGuildOrderStatus(o, 'delivered')}
                                  className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold ${
                                    deliverBlockReason
                                      ? 'bg-white/[0.06] text-zinc-500 cursor-not-allowed'
                                      : o.status === 'pending_review'
                                        ? 'bg-amber-400 text-zinc-950 cursor-pointer'
                                        : 'bg-emerald-500/20 text-emerald-200 cursor-pointer'
                                  }`}
                                >
                                  อนุมัติและมอบยศ
                                </button>
                                {deliverBlockReason && (
                                  <span className="text-[10px] text-amber-300">{deliverBlockReason}</span>
                                )}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleGuildOrderStatus(o, 'cancelled')}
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
              <div id="admin-guild-coupons" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-3 scroll-mt-32 min-w-0">
                <div>
                  <h2 className="text-sm font-bold text-white">คูปองส่วนลดประจำร้านเซิร์ฟนี้ ({guildCoupons.length})</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    ใช้เฉพาะร้านขายยศของเซิร์ฟนี้ ไม่ปนกับร้านหลัก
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
                  <AdminEmptyState title={guildEmptyTitle('ยังไม่มีคูปองเฉพาะเซิร์ฟเวอร์นี้')} description="สร้างโค้ดด้านบน ใช้กับลิงก์ร้านขายยศของเซิร์ฟนี้อย่างเดียว" />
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
                          onClick={() => handleDeleteGuildCoupon(c)}
                          className="text-rose-300 hover:text-rose-200 p-1 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div id="admin-guild-grants" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-3 scroll-mt-32 min-w-0">
                <div>
                  <h2 className="text-sm font-bold text-white">สิทธิ์ยศแบบมีกำหนดเวลา ({guildRoleGrants.length})</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    บอทจะถอดยศอัตโนมัติและส่งข้อความส่วนตัวแจ้งต่ออายุเมื่อถึงวันหมดอายุ
                  </p>
                </div>
                {guildRoleGrants.length === 0 ? (
                  <AdminEmptyState title={guildEmptyTitle('ยังไม่มียศแบบกำหนดเวลาที่มอบในเซิร์ฟนี้')} description="เมื่อมอบยศแบบมีวันหมดอายุ รายการและวันถอดยศจะแสดงที่นี่" />
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {guildRoleGrants.map(gr => (
                      <div
                        key={gr.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {gr.roleTitle || 'ยศที่มอบ'} · <span className="text-zinc-300">ลูกค้า {shortIdLabel(gr.discordUserId)}</span>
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
            <div id="admin-guild-autoreply" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-4 scroll-mt-32">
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
<AdminEmptyState title={guildEmptyTitle('ยังไม่มีคำสั่งตอบกลับอัตโนมัติในเซิร์ฟเวอร์นี้')} description="เพิ่มคำทริกเกอร์ด้านซ้าย บอทจะได้ตอบสมาชิกทันที" />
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
                          onClick={() => handleDeleteAutoReply(rule)}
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

            {/* ลบห้อง/ยศเป็นส่วนอันตราย พับเก็บไว้ก่อน ไม่เปิดค้างท้ายหน้า
                กดหัวส่วนหรือกดเมนูซ้ายถึงจะเปิดแผงตรวจผลกระทบก่อนลบ */}
            <div id="admin-guild-cleanup" className="scroll-mt-32 min-w-0">
              <details
                open={cleanupOpen}
                onToggle={e => setCleanupOpen(e.currentTarget.open)}
                className="rounded-[26px] border border-rose-400/25 bg-rose-500/[0.04]"
              >
                <summary className="flex min-h-[52px] cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-sm font-bold text-white sm:px-5">
                  <Trash2 className="h-4 w-4 shrink-0 text-rose-300" />
                  <span>ลบห้องและยศ</span>
                  <span className="rounded-full border border-rose-300/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-extrabold text-rose-200">
                    ส่วนอันตราย
                  </span>
                  <span className="text-xs font-semibold text-zinc-400">
                    {cleanupOpen ? 'กดเพื่อพับเก็บ' : 'พับไว้ก่อน กดเพื่อเปิดใช้'}
                  </span>
                </summary>
                <div className="px-2 pb-2 sm:px-3 sm:pb-3">
                  <GuildCleanupPanel
                    guildId={selectedGuildId}
                    botPresent={Boolean(selectedGuild?.botPresent)}
                    channels={resources.textChannels}
                    categories={resources.categories}
                    roles={resources.roles}
                    settings={settings}
                    loading={guildLoading}
                    onChanged={refreshGuildResourcesAfterChange}
                    onNotify={showToast}
                  />
                </div>
              </details>
            </div>
          </div>
        )
      ) : !adminUnlocked ? (
        <div className="surface-flat rounded-2xl p-6 sm:p-8 max-w-md mx-auto space-y-4">
          <div className="flex items-center gap-2 text-white font-extrabold text-base">
            <Lock className="w-4 h-4 text-amber-300" />
            <span>ปลดล็อกสิทธิ์เจ้าของร้าน</span>
          </div>
          <p className="text-xs text-zinc-300 leading-relaxed">
            ปลดล็อกด้วยบัญชี Discord ของเจ้าของร้านหรือทีมงาน หรือรหัสผ่านเจ้าของร้าน
          </p>
          {auth?.authenticated && (
            <button
              type="button"
              disabled={unlocking}
              onClick={() => handleAdminUnlock(true)}
              className="w-full py-2.5 px-4 rounded-xl bg-[#5865F2] hover:bg-[#4752c4] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {unlocking ? 'กำลังปลดล็อก...' : 'ปลดล็อกด้วย Discord ที่ล็อกอินอยู่'}
            </button>
          )}
          <div className="flex gap-2">
            <input
              type="password"
              value={passcode}
              onChange={e => setPasscode(e.target.value)}
              placeholder="รหัสผ่านเจ้าของร้าน..."
              aria-label="รหัสผ่านเจ้าของร้าน"
              autoComplete="current-password"
              onKeyDown={e => {
                if (e.key === 'Enter') void handleAdminUnlock(false);
              }}
              className="glass-input flex-1 rounded-xl px-3.5 py-2 text-xs"
            />
            <button
              type="button"
              disabled={unlocking || !passcode.trim()}
              onClick={() => handleAdminUnlock(false)}
              className="btn-glow-white px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {unlocking ? 'กำลังตรวจ...' : 'ปลดล็อก'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          {ownerLoading && !ownerLoadedOnce && (
            <SectionSkeleton
              label="กำลังโหลดข้อมูลหลังบ้าน (ออเดอร์ คูปอง สินค้า สถานะบอท) ตัวเลขจะขึ้นเมื่อข้อมูลมาถึง"
              rows={3}
            />
          )}
          {/* แถบสถานะสิทธิ์ของผู้ใช้หลังบ้าน */}
          <div className="border-b border-white/[0.08] pb-4 flex flex-col gap-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-emerald-300" />
                <span className="font-bold text-white">
                  {ownerAuthInfo.isOwner
                    ? 'สิทธิ์: เจ้าของร้าน (สิทธิ์เต็ม)'
                    : `สิทธิ์ทีมงาน: ${thaiStaffRole(ownerAuthInfo.role)}`}
                </span>
              </div>
            </div>
            {ownerAuthInfo.isOwner && <DataHealthBanner headers={adminHeaders} />}
            {(ownerAuthInfo.isOwner || hasPerm('orders')) && (
              <RenewalCenter endpoint="/api/admin/renewals" headers={adminHeaders} title="ต่ออายุและใบค้างจ่ายของลูกค้าทั้งหมด" />
            )}
            {(auth?.guildDiagnostics || []).length > 0 && (
              <div className="rounded-2xl border border-amber-400/30 bg-amber-500/[0.07] p-4 space-y-1.5">
                <p className="text-xs font-bold text-amber-100">เซิร์ฟที่ยังไม่โผล่ในตัวเลือก และเหตุผล</p>
                {(auth?.guildDiagnostics || []).map(d => (
                  <p key={`${d.id}-${d.reasonTh}`} className="text-[11px] leading-relaxed text-amber-100/90">
                    {d.name ? `${d.name} …${d.idTail || ''} — ` : ''}{d.reasonTh}
                  </p>
                ))}
                <button
                  type="button"
                  onClick={() => void refreshGuilds()}
                  className="min-h-[44px] px-4 py-2 rounded-full text-xs font-bold border border-amber-300/40 text-amber-100 cursor-pointer"
                >
                  รีเฟรชรายชื่อเซิร์ฟ
                </button>
              </div>
            )}
            {ownerAuthInfo.isOwner && (
              <details id="admin-backup-restore" className="w-full scroll-mt-32">
                <summary className="min-h-[44px] inline-flex items-center px-2 text-xs font-semibold text-zinc-300 underline underline-offset-4 hover:text-white cursor-pointer">
                  สำรองและกู้คืนข้อมูล
                </summary>
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-white/[0.08] p-3.5">
                <p className="w-full text-xs text-zinc-400 leading-relaxed">
                  ตั้งรหัสผ่านแล้วกดสำรองข้อมูลเข้ารหัส เก็บไฟล์ไว้นอกเครื่องก่อนเผยแพร่รุ่นใหม่ทุกครั้ง ไฟล์ไม่มีเบอร์รับเงิน คีย์สต็อก และรหัสลับ กู้คืนแล้วกรอกเบอร์รับเงินเองและเติมคีย์สต็อกกลับเอง ออเดอร์กับยอดกระเป๋าเติมเฉพาะที่ยังไม่มี ไม่ลดยอดปัจจุบัน ส่วนล้างรูปเก่าจะย้ายไฟล์ไปถังพัก ทั้งกู้คืนและล้างรูปต้องพิมพ์คำยืนยันก่อนทำจริง
                </p>
                <input
                  type="password"
                  value={backupPassword}
                  onChange={e => setBackupPassword(e.target.value)}
                  placeholder="รหัสผ่านไฟล์สำรอง 12 ตัวขึ้นไป"
                  aria-label="รหัสผ่านไฟล์สำรอง"
                  autoComplete="new-password"
                  className="glass-input rounded-lg px-3 py-1.5 text-xs w-52"
                />
                <input
                  type="password"
                  value={backupPasswordConfirm}
                  onChange={e => setBackupPasswordConfirm(e.target.value)}
                  placeholder="พิมพ์รหัสผ่านอีกครั้ง"
                  aria-label="ยืนยันรหัสผ่านไฟล์สำรอง"
                  autoComplete="new-password"
                  className="glass-input rounded-lg px-3 py-1.5 text-xs w-44"
                />
                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  className="btn-glow-white min-h-[52px] px-6 py-3 rounded-full text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>ดาวน์โหลดไฟล์สำรองเข้ารหัส</span>
                </button>
                <span aria-hidden="true" className="hidden sm:block w-px h-6 bg-white/15" />
                <span className="text-xs text-rose-200/80 font-medium">การกระทำที่มีผลกระทบ:</span>
                <label
                  title="อัปเดตสินค้า คูปอง และตั้งค่าเซิร์ฟจากไฟล์ เติมออเดอร์และยอดที่ยังไม่มี ต้องพิมพ์คำยืนยันก่อนกู้คืนจริง"
                  className="btn-danger-quiet min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>กู้คืนจากไฟล์สำรอง</span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    className="sr-only"
                    onChange={e => {
                      void handleUploadBackupPreview(e.target.files?.[0] || null);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  disabled={cleaningUploads}
                  onClick={handleCleanupUploads}
                  title="ย้ายไฟล์รูปอัปโหลดเก่ากว่า 30 วันไปถังพัก ต้องพิมพ์คำยืนยัน"
                  className="btn-danger-quiet min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{cleaningUploads ? 'กำลังล้างรูปเก่า...' : 'ล้างรูปเก่า 30 วัน'}</span>
                </button>
                </div>
              </details>
            )}
          </div>

          {/* Owner Analytics KPIs & 7-Day Chart */}
          {ownerAuthInfo.isOwner && analytics && (
            <div id="admin-owner-analytics" className="space-y-5 border-b border-white/[0.08] pb-6 scroll-mt-32">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#e12d84]" />
                  <span>สรุปยอดขายและภาพรวมร้าน</span>
                </h2>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-5 border-y border-white/[0.08] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]">
                <div className="py-4 pr-4 lg:pr-5">
                  <div className="text-xs text-rose-200 font-medium">ยอดขายรวมวันนี้</div>
                  <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-white mt-1">
                    ฿{Number(todaySales?.revenue || 0).toLocaleString('th-TH')}
                  </div>
                  <div className="text-xs text-zinc-400 mt-1">
                    {todaySales ? `${todaySales.orders} ออเดอร์วันนี้` : 'ยังไม่มียอดวันนี้'}
                  </div>
                </div>
                <div className="py-4 pl-4 lg:px-5">
                  <div className="text-xs text-zinc-300">ยอดขายรวมทั้งหมด</div>
                  <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-white mt-1">
                    ฿{Number(analytics.webRevenue || 0).toLocaleString('th-TH')}
                  </div>
                </div>
                <div className="py-4 pr-4 lg:px-5">
                  <div className="text-xs text-zinc-300">ออเดอร์ที่จ่ายแล้ว</div>
                  <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-emerald-300 mt-1">
                    {analytics.paidCount}
                  </div>
                </div>
                <div className="py-4 pl-4 lg:px-5">
                  <div className="text-xs text-zinc-300">สลิปรอตรวจ</div>
                  <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-amber-300 mt-1">
                    {analytics.pendingReviewCount}
                  </div>
                </div>
                <div className="py-4 lg:pl-5 col-span-2 lg:col-span-1">
                  <div className="text-xs text-zinc-300">ตั๋วช่วยเหลือเปิดอยู่</div>
                  <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-white mt-1">
                    {analytics.openTicketsCount}
                  </div>
                </div>
              </div>

              {analytics.dailySeries && analytics.dailySeries.length > 0 ? (
                <div className="space-y-2 pt-1">
                  <div className="text-xs text-zinc-300">
                    ยอดขายย้อนหลัง 7 วัน (แท่งสีชมพูเข้มคือวันนี้ ฿
                    {Number(todaySales?.revenue || 0).toLocaleString('th-TH')})
                  </div>
                  <div className="grid grid-cols-7 gap-2 items-end h-28 pt-2">
                    {analytics.dailySeries.map(day => {
                      const pct = Math.max(8, Math.round((Number(day.revenue || 0) / maxDailyRevenue) * 100));
                      const isToday = String(day.date).slice(0, 10) === todayKey;
                      return (
                        <div key={day.date} className="flex flex-col items-center justify-end h-full gap-1.5 min-w-0">
                          <span
                            className={`text-xs font-mono tabular-nums truncate max-w-full ${
                              isToday ? 'text-rose-200 font-bold' : 'text-zinc-400'
                            }`}
                          >
                            ฿{Number(day.revenue || 0).toLocaleString('th-TH')}
                          </span>
                          <div className="w-full flex-1 flex items-end justify-center">
                            <div
                              title={`${day.date}: ฿${day.revenue} (${day.orders} ออเดอร์)${isToday ? ' · วันนี้' : ''}`}
                              style={{ height: `${pct}%` }}
                              className={`w-full max-w-[34px] rounded-t-lg ${
                                isToday
                                  ? 'bg-gradient-to-t from-rose-600 to-rose-300 ring-1 ring-rose-200/60'
                                  : 'bg-gradient-to-t from-rose-500/40 to-white/70'
                              }`}
                            />
                          </div>
                          <span
                            className={`text-[10px] font-mono tabular-nums ${
                              isToday ? 'text-rose-200 font-bold' : 'text-zinc-400'
                            }`}
                          >
                            {isToday ? 'วันนี้' : day.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <AdminEmptyState
                  title={ownerEmptyTitle('ยังไม่มีข้อมูลกราฟยอดขายรายวัน')}
                  description="เมื่อมีออเดอร์ที่จ่ายแล้ว กราฟยอดขายย้อนหลัง 7 วันและยอดวันนี้จะแสดงที่นี่"
                />
              )}

              <div className="space-y-3 pt-1">
                  <div className="text-sm font-bold text-white">ลูกค้าเดินถึงขั้นไหน (30 วันล่าสุด)</div>
                  {!shopFunnel && (
                    <p className="text-xs text-zinc-400">กำลังโหลดตัวเลขทางเดินลูกค้า หรือโหลดไม่สำเร็จตอนนี้ เปิดหน้านี้อีกครั้งเพื่อเช็กตัวเลขล่าสุด</p>
                  )}
                  {shopFunnel && (<>
                  <div className="grid md:grid-cols-2 gap-4">
                    {Object.values(shopFunnel.real).map(ch => (
                      <div key={ch.labelTh} className="border border-white/[0.08] rounded-2xl p-4 space-y-2">
                        <div className="text-xs font-bold text-rose-200">{ch.labelTh}</div>
                        {ch.steps.map(s => (
                          <div key={s.step} className="flex items-baseline justify-between gap-3 text-sm">
                            <span className="text-zinc-300">{s.labelTh}</span>
                            <span className="font-mono tabular-nums text-white">
                              {s.events.toLocaleString('th-TH')} ครั้ง
                              {s.conversionFromPrevPercent !== null && (
                                <span className="text-zinc-400"> · {s.conversionFromPrevPercent}% จากขั้นก่อน</span>
                              )}
                              {s.step === 'paid' && s.valueThb > 0 && (
                                <span className="text-emerald-300"> · ฿{s.valueThb.toLocaleString('th-TH')}</span>
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                  <div className="text-xs text-zinc-400">
                    {shopFunnel.simulated.labelTh}: {Object.values(shopFunnel.simulated.channels).map(ch =>
                      `${ch.labelTh} ${ch.steps.map(s => `${s.labelTh} ${s.events}`).join(' · ')}`).join(' | ')}
                  </div>
                  <div className="text-xs text-zinc-500">{shopFunnel.noteTh}</div>
                  </>)}
                </div>
            </div>
          )}

          {/* คิวงานเร่งด่วนและข้อมูลลูกค้า */}
          {(ownerAuthInfo.isOwner || hasPerm('orders')) && (
            <div id="admin-owner-hub" className="scroll-mt-32 min-w-0">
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
            </div>
          )}


          {/* รายชื่อลูกค้าจากออเดอร์ล่าสุด: ค้นหา/กรองสถานะ/แบ่งหน้า/แบน */}
          {hasPerm('orders') && (
            <div id="admin-owner-customers" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-4 scroll-mt-32">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Users className="w-4 h-4 text-sky-300" />
                    <span>รายชื่อลูกค้า ({ownerLoadedOnce ? `${filteredCustomers.length}/${customerRows.length}` : 'กำลังโหลด…'})</span>
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    สรุปจากออเดอร์ที่โหลดมา อัปเดตทันทีเมื่อออเดอร์หรือสถานะแบนเปลี่ยน ไม่ต้องค้นซ้ำ
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={customerQuery}
                      onChange={e => {
                        setCustomerQuery(e.target.value);
                        setCustomerPage(1);
                      }}
                      placeholder="ค้นหาชื่อ รหัสบัญชี หรือเลขออเดอร์..."
                      aria-label="ค้นหาลูกค้า"
                      className="glass-input rounded-full pl-8 pr-3.5 py-1.5 text-xs w-56 max-w-full"
                    />
                  </div>
                  <select
                    value={customerStatusFilter}
                    onChange={e => {
                      setCustomerStatusFilter(e.target.value as typeof customerStatusFilter);
                      setCustomerPage(1);
                    }}
                    aria-label="กรองลูกค้าตามสถานะออเดอร์"
                    className="glass-input rounded-full px-3 py-1.5 text-xs"
                  >
                    <option value="all">ทุกสถานะ</option>
                    <option value="pending_payment">มีออเดอร์รอจ่ายเงิน</option>
                    <option value="pending_review">มีสลิปรอตรวจ</option>
                    <option value="paid">จ่ายแล้ว</option>
                    <option value="delivered">ส่งแล้ว</option>
                    <option value="cancelled">เคยยกเลิก</option>
                    <option value="banned">ถูกแบนจากร้านค้า</option>
                  </select>
                </div>
              </div>
              {pagedCustomers.length === 0 ? (
                <AdminEmptyState
                  title={!ownerLoadedOnce ? 'กำลังโหลดรายชื่อลูกค้า…' : customerRows.length === 0 ? 'ยังไม่มีลูกค้าจากออเดอร์' : 'ไม่พบลูกค้าที่ตรงกับตัวกรอง'}
                  description={
                    customerRows.length === 0
                      ? 'เมื่อมีคำสั่งซื้อเข้ามา รายชื่อลูกค้าจะสรุปแสดงที่นี่อัตโนมัติ'
                      : 'ลองล้างคำค้นหาหรือเปลี่ยนสถานะที่กรอง'
                  }
                />
              ) : (
                <div className="space-y-2">
                  {pagedCustomers.map(c => (
                    <div
                      key={c.id}
                      className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-white truncate">{c.label}</span>
                          {c.banned && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 text-[10px] font-bold">
                              แบนจากร้านค้าอยู่
                            </span>
                          )}
                          <span className="text-zinc-400">
                            ล่าสุด: {ORDER_STATUS_THAI[c.lastStatus]?.label || c.lastStatus} · {c.lastRef}
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-400 font-mono tabular-nums truncate">
                          รหัสบัญชี {shortIdLabel(c.id)} · {c.orders} ออเดอร์ · ยอดจ่ายรวม ฿{c.spent.toLocaleString('th-TH')}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {ownerAuthInfo.isOwner && /^\d{15,22}$/.test(c.id) && (
                          <button
                            type="button"
                            onClick={() => {
                              setWalletAdjustUserId(c.id);
                              setWalletAdjustUserLabel(c.label);
                              setWalletAdjustDelta('0');
                              goToAdminSection({
                                id: 'admin-owner-wallet',
                                label: 'ปรับเครดิตกระเป๋าเงิน',
                                keywords: 'wallet',
                                tab: 'owner'
                              });
                            }}
                            className="btn-glass px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Wallet className="w-3 h-3" />
                            <span>ปรับกระเป๋าเงิน</span>
                          </button>
                        )}
                        {ownerAuthInfo.isOwner &&
                          (c.banned ? (
                            <button
                              type="button"
                              onClick={() => handleStoreUnbanCustomer(c.id, c.label)}
                              className="px-3 py-1.5 rounded-full bg-emerald-500/20 text-emerald-200 text-[11px] font-semibold cursor-pointer"
                            >
                              ปลดแบน
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleStoreBanCustomer(c.id, c.label)}
                              className="px-3 py-1.5 rounded-full bg-rose-500/20 text-rose-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Ban className="w-3 h-3" />
                              <span>แบนลูกค้า</span>
                            </button>
                          ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <AdminPagination
                page={safeCustomerPage}
                totalPages={customerTotalPages}
                total={filteredCustomers.length}
                onPage={setCustomerPage}
              />
            </div>
          )}

          {/* โควตา AI: ใช้ไป/คงเหลือ/ทั้งหมด แยกอัปเกรดออกจากรีเซ็ต */}
          {ownerAuthInfo.isOwner && (
            <div id="admin-owner-quota" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-4 scroll-mt-32">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Zap className="w-4 h-4 text-cyan-300" />
                  <span>โควตา AI ประจำเซิร์ฟเวอร์</span>
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  ปุ่มอัปเกรดใช้เปลี่ยนแพ็ก ส่วนปุ่มรีเซ็ตใช้เริ่มนับโควตาใหม่ของแพ็กเดิมโดยไม่เปลี่ยนแพ็ก
                </p>
              </div>
              {!quotaLoaded ? (
                <AdminEmptyState
                  title="กำลังโหลดข้อมูลโควตา AI…"
                  description="รอข้อมูลจากระบบโควตา หากค้างนานให้กดโหลดหน้าใหม่หรือตรวจว่าเซิร์ฟเวอร์เชื่อมต่ออยู่"
                />
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    {aiQuotaGuilds.length > 0 ? (
                      <select
                        value={quotaGuildId}
                        onChange={e => setQuotaGuildId(e.target.value)}
                        aria-label="เลือกเซิร์ฟเวอร์สำหรับโควตา AI"
                        className="glass-input flex-1 min-w-[200px] rounded-full px-3.5 py-2 text-xs"
                      >
                        {aiQuotaGuilds.map(g => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                            {aiQuotaGuilds.filter(other => other.name === g.name).length > 1
                              ? ` · รหัสท้าย ${g.id.slice(-4)}`
                              : ''}
                            {g.memberCount ? ` (${g.memberCount} คน)` : ''}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={quotaGuildId}
                        onChange={e => setQuotaGuildId(e.target.value)}
                        placeholder="วางรหัสเซิร์ฟเวอร์ตัวเลข 15–22 หลัก"
                        aria-label="รหัสเซิร์ฟเวอร์สำหรับโควตา AI"
                        className="glass-input flex-1 min-w-[200px] rounded-full px-3.5 py-2 text-xs font-mono"
                      />
                    )}
                    <select
                      value={quotaPlanCode}
                      onChange={e => setQuotaPlanCode(e.target.value)}
                      aria-label="เลือกแพ็กโควตา AI ที่จะอัปเกรด"
                      className="glass-input rounded-full px-3 py-2 text-xs"
                    >
                      <option value="">เลือกแพ็กที่จะตั้ง…</option>
                      {AI_PLAN_OPTIONS.map(o => (
                        <option key={o.code} value={o.code}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleAiQuotaAction('upgrade')}
                      className="rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 px-4 py-2 text-xs font-bold text-cyan-100 cursor-pointer"
                    >
                      อัปเกรดแพ็ก
                    </button>
                    <button
                      type="button"
                      disabled={!aiQuotas.some(q => q.guildId === quotaGuildId.trim())}
                      title={
                        aiQuotas.some(q => q.guildId === quotaGuildId.trim())
                          ? 'เริ่มนับโควตาใหม่ของแพ็กเดิม'
                          : 'เซิร์ฟนี้ยังไม่มีโควตาเดิมให้รีเซ็ต'
                      }
                      onClick={() => handleAiQuotaAction('reset')}
                      className="rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 px-4 py-2 text-xs font-bold text-amber-100 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      รีเซ็ตโควตาแพ็กเดิม
                    </button>
                  </div>
                  {aiQuotas.length === 0 ? (
                    <AdminEmptyState
                      title={ownerEmptyTitle('ยังไม่มีเซิร์ฟเวอร์ที่ตั้งโควตา AI')}
                      description="เลือกเซิร์ฟเวอร์และแพ็กด้านบน แล้วกดอัปเกรดแพ็กเพื่อเริ่มใช้งาน"
                    />
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {aiQuotas.map(q => {
                        const pct =
                          q.monthlyTokenLimit > 0
                            ? Math.min(100, Math.round((q.usedTokens / q.monthlyTokenLimit) * 100))
                            : 0;
                        return (
                          <div key={q.guildId} className="rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-xs space-y-1.5 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-white truncate">
                                {q.guildName || `เซิร์ฟเวอร์ #${q.guildId.slice(-4)}`}
                              </span>
                              <span className="text-cyan-200 font-semibold shrink-0">{thaiInternalText(q.planName || q.planCode)}</span>
                            </div>
                            <div className="text-zinc-300 tabular-nums">
                              ใช้ไป {q.usedTokens.toLocaleString('th-TH')} · คงเหลือ{' '}
                              {q.remainingTokens.toLocaleString('th-TH')} · ทั้งหมด{' '}
                              {q.monthlyTokenLimit.toLocaleString('th-TH')} โทเคน
                            </div>
                            <div className="h-2 rounded-full bg-white/[0.07] overflow-hidden" aria-hidden="true">
                              <div
                                className={`h-full rounded-full ${pct >= 90 ? 'bg-rose-400' : pct >= 70 ? 'bg-amber-300' : 'bg-cyan-300'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="text-[11px] text-zinc-500 tabular-nums">
                              ใช้แล้ว {pct}%
                              {q.resetAt ? ` · รีเซ็ตรอบถัดไป ${new Date(q.resetAt).toLocaleDateString('th-TH')}` : ''}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Bot Power & Shop Config */}
          {(ownerAuthInfo.isOwner || hasPerm('coupons')) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {ownerAuthInfo.isOwner && (
                <div id="admin-owner-bot" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-4 scroll-mt-32 min-w-0">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-white">สถานะบอทหลัก</h2>
                      <p className="text-xs text-zinc-400">
                        {botStatus
                          ? botStatus.messageTh
                          : botRunning === null
                            ? 'กำลังตรวจสถานะบอท…'
                            : botRunning
                              ? `ออนไลน์ (${botTag || 'meovv'})`
                              : 'ปิดอยู่ / รอเปิดทำงาน'}
                      </p>
                      {botIdentity && (
                        <p className="text-xs text-zinc-500">{botIdentity}</p>
                      )}
                    </div>
                    <span
                      role="status"
                      aria-live="polite"
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                        botStatus?.online ? 'text-emerald-300' : botStatus ? 'text-amber-300' : 'text-zinc-400'
                      }`}
                    >
                      {botStatus?.online ? (
                        <CheckCircle2 aria-hidden="true" className="w-4 h-4" />
                      ) : (
                        <AlertTriangle aria-hidden="true" className="w-4 h-4" />
                      )}
                      <span>{botStatus ? botStatus.labelTh : botRunning === null ? 'กำลังตรวจ…' : botRunning ? 'กำลังทำงาน' : 'หยุดทำงาน'}</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={botRunning !== false}
                      title={botRunning ? 'บอทเปิดและออนไลน์อยู่แล้ว' : botRunning === null ? 'รอตรวจสถานะบอทก่อน' : undefined}
                      onClick={() => handleBotPower('start')}
                      className={`px-4 py-2 rounded-full border text-xs font-semibold flex items-center gap-1.5 ${
                        botRunning === false
                          ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/25 text-emerald-100 cursor-pointer'
                          : 'bg-white/[0.05] border-white/10 text-zinc-500 cursor-not-allowed'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{botRunning ? 'บอทเปิดอยู่แล้ว' : 'เปิดบอท'}</span>
                    </button>
                    {botStatus && !botStatus.online && (
                      <button
                        type="button"
                        disabled={!botStatus.canRetry}
                        title={botStatus.canRetry ? 'ปิดตัวที่ค้างหรือยกเลิกรอบรอ แล้วเชื่อมใหม่ทันที' : botStatus.messageTh}
                        onClick={() => handleBotPower('retry')}
                        className="px-4 py-2 rounded-full border text-xs font-semibold flex items-center gap-1.5 bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/25 text-amber-100 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        <span>ลองเชื่อมใหม่</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={botRunning !== true}
                      title={botRunning === false ? 'บอทปิดอยู่ เปิดบอทก่อนถึงจะรีสตาร์ตได้' : undefined}
                      onClick={() => handleBotPower('restart')}
                      className="btn-glass px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>รีสตาร์ต</span>
                    </button>
                    <button
                      type="button"
                      disabled={botRunning !== true}
                      title={botRunning === false ? 'บอทปิดอยู่แล้ว' : undefined}
                      onClick={() => handleBotPower('stop')}
                      className="px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/25 text-rose-100 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>ปิดบอท</span>
                    </button>
                  </div>
                </div>
              )}

              <div id="admin-owner-coupons" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-3 scroll-mt-32 min-w-0">
                <h2 className="text-sm font-bold text-white">
                  {ownerAuthInfo.isOwner ? 'เบอร์รับเงินและคูปองส่วนลด' : 'จัดการคูปองส่วนลดร้าน'}
                </h2>
                {ownerAuthInfo.isOwner && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type={showShopPhone ? 'tel' : 'password'}
                        value={shopConfig.WalletPhone}
                        onChange={e => setShopConfig(prev => ({ ...prev, WalletPhone: e.target.value }))}
                        placeholder="เบอร์รับเงินร้าน"
                        autoComplete="off"
                        className="glass-input flex-1 min-w-0 rounded-full px-4 py-2 text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowShopPhone(v => !v)}
                        aria-label={showShopPhone ? 'ซ่อนเบอร์รับเงินร้าน' : 'แสดงเบอร์รับเงินร้านชั่วคราว'}
                        className="btn-glass px-3 py-2 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {showShopPhone ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        <span className="hidden sm:inline">{showShopPhone ? 'ซ่อน' : 'แสดง'}</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveShopConfig}
                      className="btn-glow-white px-4 py-2 rounded-full text-xs font-extrabold cursor-pointer"
                    >
                      บันทึกเบอร์ร้าน
                    </button>
                  </div>
                )}
                {ownerAuthInfo.isOwner && shopConfig.WalletPhone && !showShopPhone && (
                  <p className="text-[11px] text-zinc-500">
                    เบอร์รับเงินที่บันทึก: <MaskedValue value={shopConfig.WalletPhone} kind="phone" label="เบอร์รับเงินร้าน" />
                  </p>
                )}
                {ownerAuthInfo.isOwner && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-zinc-400">
                      ยศเซิร์ฟหลัก: ซื้อของหรือแพ็กจ่ายครบแล้วได้ยศทันทีทั้งเว็บและ Discord
                      ใส่รหัสเซิร์ฟหลักกับรหัสยศในเซิร์ฟนั้น ลากยศบอทไว้เหนือยศที่จะมอบ
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {([
                        ['MainGuildId', 'รหัสเซิร์ฟหลักของร้าน'],
                        ['Role_Customer_ID', 'รหัสยศลูกค้า (ทุกสินค้า)'],
                        ['Role_PlanPro_ID', 'รหัสยศแพ็ก Pro'],
                        ['Role_PlanStudio_ID', 'รหัสยศแพ็ก Studio']
                      ] as const).map(([field, label]) => (
                        <input
                          key={field}
                          type="text"
                          inputMode="numeric"
                          value={shopConfig[field]}
                          onChange={e => setShopConfig(prev => ({ ...prev, [field]: e.target.value.replace(/[^0-9]/g, '') }))}
                          placeholder={label}
                          aria-label={label}
                          autoComplete="off"
                          className="glass-input rounded-full px-4 py-2 text-xs font-mono"
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveShopConfig}
                      className="btn-glow-white px-4 py-2 rounded-full text-xs font-extrabold cursor-pointer"
                    >
                      บันทึกยศเซิร์ฟหลัก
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
                        <label className="col-span-12 flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
                          <input type="checkbox" checked={newCouponPublic} onChange={e => setNewCouponPublic(e.target.checked)} />
                          โชว์โค้ดนี้บนแผงร้านกับหน้าร้านสาธารณะ (ไม่ติ๊ก = เฉพาะคนที่รู้โค้ด)
                        </label>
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
                            คูปองร้านหลัก ({ownerCount(storeCoupons.length)})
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
                            คูปองเกม ({ownerCount(gameCoupons.length)})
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
                        <AdminEmptyState
                          title={!ownerLoadedOnce ? 'กำลังโหลดคูปอง…' : couponViewFilter === 'game' ? 'ยังไม่มีคูปองจากมินิเกม' : 'ยังไม่มีคูปองร้านหลัก'}
                          description={
                            couponViewFilter === 'game'
                              ? 'คูปองที่ผู้เล่นชนะจากมินิเกมจะแสดงที่นี่'
                              : 'สร้างโค้ดด้านบน คูปองใหม่จะแสดงในรายการทันที'
                          }
                        />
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
                                onClick={() => handleDeleteCoupon(c)}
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
            <div id="admin-owner-arcade" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-4 scroll-mt-32">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Gamepad2 className="w-4 h-4 text-rose-300" />
                  <h2 className="text-sm font-bold text-white">ควบคุมเกมแจกรางวัลของร้านและงบรายวัน</h2>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={arcadeConfigForm.enabled}
                    onChange={e => setArcadeConfigForm(prev => ({ ...prev, enabled: e.target.checked }))}
                    className="accent-emerald-400"
                  />
                  <span className={arcadeConfigForm.enabled ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                    {arcadeConfigForm.enabled ? 'เปิดอยู่' : 'ปิดปรับปรุงอยู่'}
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div className="rounded-2xl bg-black/35 border border-white/10 p-3">
                  <div className="text-[11px] text-zinc-400">รอบเล่นวันนี้</div>
                  <div className="text-lg font-mono font-extrabold text-white tabular-nums">
                    {arcadeOverview.todayStats.totalPlays}
                  </div>
                  <div className="text-[10px] text-zinc-500">เล่นจำลอง {arcadeOverview.todayStats.practicePlays} รอบ</div>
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

              {arcadeOverview.recentPlays.length === 0 ? (
                <div className="pt-3 border-t border-white/[0.08]">
                  <AdminEmptyState
                    title={ownerEmptyTitle('ยังไม่มีบันทึกรอบเล่น Arcade')}
                    description="เมื่อผู้เล่นเริ่มเล่นมินิเกม รอบเล่นและรางวัลจะแสดงที่นี่"
                  />
                </div>
              ) : (
                <div className="pt-3 border-t border-white/[0.08] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-zinc-200">บันทึกรอบเล่นล่าสุด (ลบคะแนนผิดปกติได้)</div>
                    <button
                      type="button"
                      onClick={handleExportArcadeCsv}
                      className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>ส่งออกตาราง</span>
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
                            <span className="text-zinc-500">เล่นจำลอง</span>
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
                {!arcadeOverview.bans || arcadeOverview.bans.length === 0 ? (
                  <AdminEmptyState
                    title={ownerEmptyTitle('ยังไม่มีบัญชีที่ถูกระงับสิทธิ์รับรางวัล')}
                    description="บัญชีที่ระงับสิทธิ์จากฟอร์มด้านบนจะแสดงที่นี่และปลดระงับได้"
                  />
                ) : (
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
                          onClick={() => handleUnbanArcadeUser(b)}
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
            <div id="admin-owner-economy" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-4 scroll-mt-32 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Coins className="w-4 h-4 text-amber-300" />
                  <span>ตั้งค่าโบนัสเช็กอินรายวัน & ลิงก์แนะนำเพื่อน</span>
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
                    <span className="font-bold text-zinc-100">โบนัสเช็กอินรายวัน (7 วันวนรอบ, ฿)</span>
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
              <div id="admin-owner-season" className="pt-3 border-t border-white/[0.08] space-y-2.5 text-xs scroll-mt-32">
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
              <div id="admin-owner-site" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-3 scroll-mt-32 min-w-0">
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
                {renderPromoCouponStatus('promo')}
                {renderPromoCouponStatus('event')}
                {siteConfig.maintenanceMode && (
                  <input
                    type="text"
                    value={siteConfig.maintenanceMessage}
                    onChange={e => setSiteConfig(prev => ({ ...prev, maintenanceMessage: e.target.value }))}
                    placeholder="ข้อความแจ้งปิดปรับปรุงอยู่..."
                    className="glass-input w-full rounded-full px-4 py-2 text-xs"
                  />
                )}
                <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(siteConfig.showDecos)}
                    onChange={e => setSiteConfig(prev => ({ ...prev, showDecos: e.target.checked }))}
                  />
                  <span>แสดงหมวดกรอบโปรไฟล์บนหน้าร้าน (ไม่ติ๊ก = ปิดไว้)</span>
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

              <div id="admin-owner-wallet" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-3 scroll-mt-32 min-w-0">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-300" />
                  <span>เติม / ปรับเครดิตกระเป๋าเงิน ลูกค้า</span>
                </h2>
                <p className="text-xs text-zinc-400">
                  ใส่ยอดเป็นบวก (+) เพื่อเติมเครดิต หรือติดลบ (-) เพื่อหักยอด พร้อมบันทึกประวัติในสมุดบัญชีลูกค้าและบันทึกการทำงาน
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
                    placeholder="0 (ใส่ + เพื่อเติม / - เพื่อหัก)"
                    aria-label="จำนวนเงินที่ต้องการปรับ Wallet เริ่มที่ 0"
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
                  disabled={savingWalletAdjust || !walletAdjustUserId || Number(walletAdjustDelta) === 0}
                  title={
                    !walletAdjustUserId
                      ? 'เลือกลูกค้าก่อน'
                      : Number(walletAdjustDelta) === 0
                        ? 'ใส่ยอดที่ไม่เท่ากับ 0 ก่อน'
                        : undefined
                  }
                  onClick={handleAdjustCustomerWallet}
                  className="btn-glass w-full py-2.5 rounded-full text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {savingWalletAdjust ? 'กำลังปรับยอด...' : 'ตรวจชื่อและยอดก่อนบันทึก Wallet'}
                </button>
                {(!walletAdjustUserId || Number(walletAdjustDelta) === 0) && (
                  <p className="text-[11px] text-zinc-500">
                    {!walletAdjustUserId
                      ? 'เลือกลูกค้าจากช่องค้นหาก่อน จะให้ยืนยันชื่อกับยอดอีกทีก่อนบันทึก'
                      : 'ยอดเริ่มที่ 0 ใส่จำนวนเงิน (+ เติม / - หัก) ก่อน จะให้ยืนยันชื่อกับยอดอีกที'}
                  </p>
                )}
                {walletAdjustResult && (
                  <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">
                      ปรับยอด {walletAdjustResult.label} ({walletAdjustResult.delta > 0 ? `+฿${walletAdjustResult.delta.toLocaleString('th-TH')}` : `-฿${Math.abs(walletAdjustResult.delta).toLocaleString('th-TH')}`})
                    </span>
                    <span className="font-mono tabular-nums text-emerald-100">
                      ฿{walletAdjustResult.previous.toLocaleString('th-TH')} → ฿{walletAdjustResult.balance.toLocaleString('th-TH')}
                    </span>
                    {walletAdjustResult.requestRef && (
                      <span className="w-full text-[11px] text-emerald-200/80">
                        เลขอ้างอิง {walletAdjustResult.requestRef}
                        {walletAdjustResult.duplicate ? ' · รายการเดิม ไม่ได้ปรับซ้ำ' : ''}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Full Stock Product CRUD Manager */}
          {hasPerm('stock') && (
            <div id="admin-owner-stock" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-5 scroll-mt-32">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <PackagePlus className="w-4 h-4 text-rose-400" />
                  <span>จัดการสินค้าและสต็อกคีย์ ({ownerCount(adminStock.length)})</span>
                </h2>
                {stockForm.id && (
                  <button
                    type="button"
                    onClick={() => { setStockForm(EMPTY_STOCK_FORM); setShowStockKeys(false); }}
                    className="btn-glass px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                  >
                    + เพิ่มสินค้าใหม่
                  </button>
                )}
              </div>

              {(() => {
                const lowItems = adminStock.filter(
                  p => !p.unlimited && (p.items?.length ?? p.availableCount ?? 0) <= LOW_STOCK_THRESHOLD
                );
                if (!lowItems.length) return null;
                return (
                  <div className="rounded-2xl bg-amber-500/10 border border-amber-400/25 px-4 py-3 text-xs text-amber-100 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-bold text-amber-200">แจ้งเตือนสินค้าสต็อกใกล้หมด เหลือไม่เกิน {LOW_STOCK_THRESHOLD} ชิ้น ({lowItems.length} รายการ)</div>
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
                <div className="lg:col-span-6 space-y-2.5 min-w-0">
                  {adminStock.length === 0 && (
                    <AdminEmptyState
                      title={!ownerLoadedOnce ? 'กำลังโหลดสินค้า…' : 'ยังไม่มีสินค้าในร้าน'}
                      description={!ownerLoadedOnce ? 'ข้อมูลสินค้ากำลังมา รอสักครู่' : 'กรอกฟอร์มด้านขวาเพื่อเพิ่มสินค้าและคีย์ชุดแรกเข้าหน้าร้าน'}
                    />
                  )}
                  {adminStock.map(p => {
                    const remain = p.items?.length ?? p.availableCount ?? 0;
                    const isLow = !p.unlimited && remain <= LOW_STOCK_THRESHOLD;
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
                                โปรลดราคา ฿{p.flashSalePrice}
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
                          {Array.isArray(p.items) && p.items.length > 0 && (
                            <div className="text-[11px] text-zinc-500 mt-0.5">
                              คีย์คงเหลือตัวอย่าง: <MaskedValue value={p.items[0]} label="คีย์สต็อก" />
                              {p.items.length > 1 ? ` และอีก ${p.items.length - 1} คีย์` : ''}
                            </div>
                          )}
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
                            onClick={() => handleDeleteStockProduct(p)}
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
                    {stockForm.id ? `แก้ไขสินค้า: ${stockForm.title || productCodeLabel(stockForm.id) || 'สินค้าที่เลือก'}` : 'เพิ่มสินค้าใหม่เข้าหน้าร้าน'}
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
                        <span>ราคาโปรลดพิเศษ (0 = ปิด)</span>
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
                      <label className="block text-[10px] text-zinc-400 mb-1">หมดโปรลดพิเศษ</label>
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
                    {showStockImageUrl ? (
                      <input
                        type="text"
                        value={stockForm.image}
                        onChange={e => setStockForm(prev => ({ ...prev, image: e.target.value }))}
                        placeholder="วางลิงก์รูปสินค้า"
                        aria-label="ลิงก์รูปสินค้า"
                        className="glass-input flex-1 min-w-0 rounded-full px-3.5 py-2 text-xs"
                      />
                    ) : (
                      <span className="flex-1 min-w-0 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs text-zinc-200 truncate">
                        รูปสินค้า: {imagePathLabel(stockForm.image)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowStockImageUrl(v => !v)}
                      className="btn-glass px-3 py-2 rounded-full text-[11px] font-semibold cursor-pointer shrink-0"
                    >
                      {showStockImageUrl ? 'ซ่อนช่องลิงก์' : 'วางลิงก์เอง'}
                    </button>
                    <label className="btn-glass px-3.5 py-2 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0">
                      <Upload className="w-3 h-3" />
                      <span>{uploadingStockImg ? 'อัปโหลด...' : 'อัปโหลดรูป'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="sr-only"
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
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-zinc-400">
                          รายการคีย์ / รหัสพร้อมส่ง ({stockForm.itemsText.split('\n').filter(x => x.trim()).length} คีย์
                          {showStockKeys ? ' · กำลังแสดง' : ' · ปิดบังอยู่'})
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowStockKeys(v => !v)}
                          className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          {showStockKeys ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          <span>{showStockKeys ? 'ซ่อนคีย์' : 'แสดงคีย์ชั่วคราว'}</span>
                        </button>
                        <label className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer">
                          <Upload className="w-3 h-3" />
                          <span>นำเข้าไฟล์ .txt / .csv</span>
                          <input
                            type="file"
                            accept=".txt,.csv,text/plain,text/csv"
                            className="sr-only"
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
                        autoComplete="off"
                        spellCheck={false}
                        className={`glass-input w-full rounded-2xl px-3.5 py-2.5 text-xs font-mono ${
                          showStockKeys ? '' : '[-webkit-text-security:disc]'
                        }`}
                      />
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2">
                    {stockForm.id && (
                      <button
                        type="button"
                        disabled={savingStock}
                        onClick={() => {
                          setStockForm(EMPTY_STOCK_FORM);
                          setShowStockKeys(false);
                          showToast('ยกเลิกการแก้ไขสินค้าแล้ว ฟอร์มกลับเป็นเพิ่มสินค้าใหม่', 'info');
                        }}
                        className="btn-glass px-5 py-2.5 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        ยกเลิกการแก้ไข
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={savingStock}
                      onClick={handleSaveStockProduct}
                      className="btn-glow-white flex-1 py-2.5 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      {savingStock ? 'กำลังบันทึก...' : stockForm.id ? 'บันทึกการแก้ไขสินค้า' : 'เพิ่มสินค้าเข้าหน้าร้าน'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Warranty Claims Queue */}
          {hasPerm('claims') && (
            <div id="admin-owner-claims" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-3 scroll-mt-32">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-sky-300" />
                  <span>คิวแจ้งเคลมประกัน ({warrantyClaims.filter(c => c.status === 'open').length} รออยู่)</span>
                </h2>
              </div>
              {warrantyClaims.length === 0 ? (
                <AdminEmptyState title={ownerEmptyTitle('ยังไม่มีคำขอเคลมสินค้าในระบบ')} description="เมื่อลูกค้าแจ้งเคลมประกัน คำขอและหลักฐานจะแสดงที่นี่" />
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
                            {cl.status === 'open' ? 'รอตรวจ' : cl.status === 'replaced' ? 'เปลี่ยนคีย์แล้ว' : 'ปฏิเสธ'}
                          </span>
                        </div>
                        <div className="text-zinc-200">{cl.reason}</div>
                        {cl.replacementKey && (
                          <div className="text-[11px] text-emerald-300">
                            คีย์ทดแทน:{' '}
                            <MaskedValue value={cl.replacementKey} label="คีย์ทดแทน" />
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
            <div id="admin-owner-orders" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-4 scroll-mt-32">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-white">
                  คำสั่งซื้อล่าสุด ({ownerLoadedOnce ? `${filteredAdminOrders.length}/${adminOrders.length}` : 'กำลังโหลด…'})
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={adminOrderQuery}
                      onChange={e => {
                        setAdminOrderQuery(e.target.value);
                        setAdminOrderPage(1);
                      }}
                      placeholder="ค้นหาเลขออเดอร์หรือชื่อสินค้า..."
                      aria-label="ค้นหาออเดอร์"
                      className="glass-input rounded-full pl-8 pr-3.5 py-1.5 text-xs w-52 max-w-full"
                    />
                  </div>
                  <div className="tactile-group flex flex-wrap max-w-full">
                    {(
                      [
                        ['all', 'ทั้งหมด'],
                        ['pending_payment', 'รอจ่ายเงิน'],
                        ['pending_review', 'รอตรวจสลิป'],
                        ['paid', 'จ่ายแล้ว'],
                        ['service', 'คิวบริการ'],
                        ['delivered', 'ส่งแล้ว'],
                        ['cancelled', 'ยกเลิกแล้ว']
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        data-active={adminOrderFilter === id}
                        onClick={() => {
                          setAdminOrderFilter(id);
                          setAdminOrderPage(1);
                        }}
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
                    <span>ส่งออกตาราง</span>
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto -mx-1 px-1">
                <table className="data-table w-full min-w-[660px] text-left text-[13px]">
                  <thead className="text-zinc-300 border-b border-white/[0.1] text-xs">
                    <tr>
                      <th className="py-3 pr-3 font-semibold">เลขออเดอร์</th>
                      <th className="py-3 pr-3 font-semibold">รายการและสลิป</th>
                      <th className="py-3 pr-3 text-right font-semibold">ราคา</th>
                      <th className="py-3 pr-3 font-semibold">สถานะ</th>
                      <th className="py-3 pl-3 text-right font-semibold sticky right-0 z-10 bg-[#09090d]/95">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {pagedAdminOrders.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-4">
                          <AdminEmptyState
                            title={!ownerLoadedOnce ? 'กำลังโหลดคำสั่งซื้อ…' : adminOrders.length === 0 ? 'ยังไม่มีคำสั่งซื้อ' : 'ไม่พบออเดอร์ที่ตรงกับตัวกรอง'}
                            description={
                              adminOrders.length === 0
                                ? 'ลูกค้าสั่งซื้อปุ๊บ ออเดอร์จะโชว์ที่นี่พร้อมสลิปให้ตรวจ'
                                : 'ลองล้างคำค้นหาหรือเลือกสถานะทั้งหมด'
                            }
                          />
                        </td>
                      </tr>
                    )}
                    {pagedAdminOrders.map(o => {
                      const baseSt = ORDER_STATUS_THAI[o.status] || { label: o.statusTh || o.status, cls: 'text-zinc-300' };
                      const st = o.isTest && o.statusTh ? { ...baseSt, label: o.statusTh } : baseSt;
                      // ใบจาก Discord ทางอื่นโชว์เลขเดียวกันให้ค้นเจอ แต่จัดการจากช่องทางเดิมของมัน
                      // ยกเว้นใบจำลอง: ปุ่มสลิปจำลองบนหน้านี้ตัดสินได้ทุกทาง
                      const fromOtherChannel = ['discord_wallet', 'discord_xm', 'discord_test'].includes(o.source || '');
                      const deliverBlockReason =
                        o.isTest
                          ? 'ใบจำลองใช้ปุ่มสลิปจำลอง'
                          : fromOtherChannel
                            ? 'ใบนี้จัดการจากช่องทางที่สั่งซื้อ'
                          : o.status === 'pending_payment'
                          ? 'ยังไม่จ่ายเงิน ส่งของไม่ได้'
                          : o.status === 'pending_review' && !o.slipImageUrl && !o.slipRef
                            ? 'ไม่พบหลักฐานสลิป อนุมัติไม่ได้'
                            : o.status === 'delivered'
                              ? 'ส่งแล้ว'
                              : o.status === 'cancelled'
                                ? 'ออเดอร์ถูกยกเลิกแล้ว'
                                : '';
                      const canRefund =
                        hasPerm('refunds') &&
                        !o.isTest &&
                        !fromOtherChannel &&
                        (o.status === 'paid' || o.status === 'delivered') &&
                        !o.refundedAt &&
                        Boolean(o.discordUserId);
                      return (
                        <tr key={o.ref} className="hover:bg-white/[0.02] transition-colors">
                          <td className="py-3 pr-3 font-mono text-white align-top">
                            <div>{o.ref}</div>
                            {o.channelTh && (
                              <div className="mt-1 font-sans text-xs text-sky-300">{o.channelTh}</div>
                            )}
                            {o.isTest && (
                              <div className="mt-1 font-sans text-xs font-semibold text-amber-300">ออเดอร์จำลอง ไม่นับยอดขายจริง</div>
                            )}
                            {o.paymentPlan === 'deposit_50' && (
                              <span className="inline-block mt-1 px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 text-xs">
                                มัดจำ 50% (฿{o.paidAmount}/{o.fullPrice})
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-3 text-zinc-200 max-w-[260px] align-top">
                            <div className="font-medium leading-snug">{o.title}</div>
                            {o.giftDiscordId && (
                              <div className="text-xs text-rose-300 mt-0.5">
                                ของขวัญถึงลูกค้า {shortIdLabel(o.giftDiscordId)}
                              </div>
                            )}
                            {(o.slipBank || o.slipRef || o.slipImageUrl) && (
                              <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-zinc-300">
                                {o.slipImageUrl && (
                                  <button
                                    type="button"
                                    onClick={() => setSlipPreviewUrl(o.slipImageUrl || '')}
                                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-white/15 bg-white/[0.06] text-zinc-100 hover:bg-white/[0.12] cursor-pointer"
                                  >
                                    <Eye className="w-3 h-3" />
                                    <span>ดูสลิป</span>
                                  </button>
                                )}
                                {o.slipBank && <span>{o.slipBank}</span>}
                                {o.slipRef && <span className="font-mono text-zinc-400">{o.slipRef}</span>}
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-3 text-right font-mono tabular-nums font-bold text-white align-top">
                            ฿{o.price}
                          </td>
                          <td className="py-3 pr-3 align-top">
                            <div className={`text-xs font-semibold ${st.cls}`}>{st.label}</div>
                            {o.refundedAt && (
                              <div className="text-xs text-rose-300 mt-0.5">คืนเงินเข้ากระเป๋าเงินแล้ว</div>
                            )}
                            {o.category === 'service' && (
                              <select
                                value={o.serviceStatus || 'queued'}
                                onChange={e => handleServiceStatus(o.ref, e.target.value)}
                                aria-label={`คิวงานบริการ ${o.ref}`}
                                className="mt-1.5 glass-input rounded-lg px-2.5 py-1 text-xs"
                              >
                                <option value="queued">รอรับคิวงาน</option>
                                <option value="in_progress">กำลังทำอยู่</option>
                                <option value="completed">เสร็จสมบูรณ์</option>
                              </select>
                            )}
                          </td>
                          <td className="py-3 pl-3 text-right align-top sticky right-0 z-10 bg-[#09090d]/95">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <span className="inline-flex flex-col items-end gap-1">
                                <button
                                  type="button"
                                  disabled={Boolean(deliverBlockReason)}
                                  title={deliverBlockReason || undefined}
                                  onClick={() => handleOrderStatus(o, 'delivered')}
                                  className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ${
                                    deliverBlockReason
                                      ? 'bg-white/[0.06] text-zinc-500 cursor-not-allowed'
                                      : o.status === 'pending_review'
                                        ? 'bg-amber-400 text-zinc-950 font-bold cursor-pointer'
                                        : 'bg-emerald-500/20 text-emerald-200 cursor-pointer'
                                  }`}
                                >
                                  {o.status === 'pending_review' ? 'อนุมัติและส่งของ' : 'ส่งของ'}
                                </button>
                                {deliverBlockReason && (
                                  <span className="text-xs text-amber-300/90 whitespace-normal text-right">
                                    {deliverBlockReason}
                                  </span>
                                )}
                              </span>
                              {o.isTest && o.status === 'pending_payment' && !['discord_wallet', 'discord_xm'].includes(o.source || '') && (
                                <button
                                  type="button"
                                  onClick={() => void handleSimulatedSlip(o, 'submit')}
                                  className="px-3 py-1 rounded-lg bg-violet-500/20 text-violet-100 text-xs font-semibold whitespace-nowrap cursor-pointer"
                                >
                                  ส่งสลิปจำลอง
                                </button>
                              )}
                              {o.isTest && o.status === 'pending_review' && (String(o.slipRef || '').startsWith('TEST-SLIP-') || o.source === 'discord_test' || o.rawStatus === 'slip_submitted') && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleSimulatedSlip(o, 'approve')}
                                    className="px-3 py-1 rounded-lg bg-violet-400 text-zinc-950 text-xs font-bold whitespace-nowrap cursor-pointer"
                                  >
                                    อนุมัติสลิปจำลอง
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleSimulatedSlip(o, 'reject')}
                                    className="px-3 py-1 rounded-lg bg-white/[0.08] text-zinc-200 text-xs font-semibold whitespace-nowrap cursor-pointer"
                                  >
                                    ปฏิเสธสลิปจำลอง
                                  </button>
                                </>
                              )}
                              {canRefund && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRefundTargetOrder(o);
                                    setRefundReason('คืนเงินตามคำขอ');
                                  }}
                                  className="px-3 py-1 rounded-lg bg-sky-500/20 text-sky-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>คืนเงินเข้ากระเป๋า</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={fromOtherChannel || o.status === 'cancelled' || o.status === 'delivered'}
                                title={
                                  o.status === 'cancelled'
                                    ? 'ยกเลิกไปแล้ว'
                                    : o.status === 'delivered'
                                      ? 'ส่งแล้ว ยกเลิกไม่ได้'
                                      : undefined
                                }
                                onClick={() => handleOrderStatus(o, 'cancelled')}
                                className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ml-1 ${
                                  o.status === 'cancelled' || o.status === 'delivered'
                                    ? 'bg-white/[0.05] text-zinc-500 cursor-not-allowed'
                                    : 'btn-danger-quiet cursor-pointer'
                                }`}
                              >
                                ยกเลิก
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <AdminPagination
                page={safeAdminOrderPage}
                totalPages={adminOrderTotalPages}
                total={filteredAdminOrders.length}
                onPage={setAdminOrderPage}
              />
            </div>
          )}

          {/* ทีมงาน สิทธิ์ตามบทบาท และบันทึกการทำงาน (เฉพาะเจ้าของร้าน) */}
          {ownerAuthInfo.isOwner && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div id="admin-owner-staff" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-4 scroll-mt-32 min-w-0">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-sky-300" />
                  <span>ทีมงานและสิทธิ์หลังบ้าน ({ownerLoadedOnce ? `${staffMembers.length} คน` : 'กำลังโหลด…'})</span>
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
                    placeholder="ค้นหาทีมงานด้วยชื่อผู้ใช้หรือรหัสบัญชี"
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
                    <option value="manager">ผู้จัดการ</option>
                    <option value="cashier">คนตรวจสลิปและเคลม</option>
                    <option value="support">คนดูแลลูกค้า (ตั๋วช่วยเหลือ/เคลม)</option>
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

                {staffMembers.length === 0 ? (
                  <AdminEmptyState
                    title={ownerEmptyTitle('ยังไม่มีทีมงานหลังบ้าน')}
                    description="ค้นหาบัญชี Discord ด้านบน เลือกบทบาทและสิทธิ์ แล้วกดบันทึกสิทธิ์ทีมงาน"
                  />
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pt-2 border-t border-white/[0.08]">
                    {staffMembers.map(st => (
                      <div
                        key={st.discordUserId}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {st.displayName} · <span className="text-sky-300">{thaiStaffRole(st.role)}</span>
                          </div>
                          <div className="text-[10px] text-zinc-400 font-mono truncate">
                            รหัสบัญชี {shortIdLabel(st.discordUserId)} · {st.permissions.map(thaiStaffPerm).join(', ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`ลบทีมงาน ${st.displayName}`}
                          onClick={() => handleDeleteStaffMember(st)}
                          className="text-rose-300 hover:text-rose-200 p-1 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div id="admin-owner-audit" className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-3 scroll-mt-32 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-300" />
                    <span>บันทึกการทำงานย้อนหลัง ({ownerLoadedOnce ? `${auditLogs.length} รายการล่าสุด` : 'กำลังโหลด…'})</span>
                  </h2>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void loadOwnerConsole()}
                      className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" />
                      <span>โหลดบันทึกใหม่</span>
                    </button>
                    {auditLogs.length > 0 && (
                      <button
                        type="button"
                        onClick={handleExportAuditLogsCsv}
                        className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>ส่งออกตาราง</span>
                      </button>
                    )}
                  </div>
                </div>
                {auditLogs.length === 0 ? (
                  <AdminEmptyState title={ownerEmptyTitle('ยังไม่มีประวัติการทำงาน')} description="แอดมินกับทีมงานทำอะไรไว้ จะบันทึกโชว์ที่นี่" />
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto">
                    {auditLogs.map(lg => (
                      <div key={lg.id} className="p-2.5 rounded-xl bg-white/[0.035] border border-white/[0.08] text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white truncate">{thaiInternalText(lg.summary || lg.action)}</span>
                          <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                            {new Date(lg.createdAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}
                          </span>
                        </div>
                        <div className="text-[10px] text-zinc-400 mt-0.5">
                          โดย {lg.actorTag} · {thaiStaffRole(lg.actorRole)}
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

        </div>
      </div>

      <AdminConfirmModal request={confirmRequest} onClose={() => setConfirmRequest(null)} />
      <AdminUndoToast toast={undoToast} onDismiss={() => setUndoToast(null)} />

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
                  ประวัติแชทตั๋วช่วยเหลือ #{transcriptModalTicket.channelId}
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  หัวข้อ: {displayLegacyTestName(transcriptModalTicket.topic)} · ผู้เปิด: {transcriptModalTicket.openerTag}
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
                    {entry.content && <p className="text-zinc-200 whitespace-pre-wrap">{displayLegacyTestName(entry.content)}</p>}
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
              type="password" autoComplete="off"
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
              <h3 className="text-sm font-extrabold text-white">ยืนยันคืนเงินเข้ากระเป๋าเงิน</h3>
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
              สำหรับออเดอร์ <strong className="font-mono text-white">{refundTargetOrder.ref}</strong> เข้ากระเป๋าเงินของลูกค้า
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
                ยืนยันคืนเงินเข้ากระเป๋าเงิน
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
              <h3 className="text-sm font-extrabold text-white">เช็กไฟล์สำรองก่อนกู้คืน</h3>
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
              <div className="flex justify-between">
                <span className="text-zinc-400">ออเดอร์จริงในไฟล์</span>
                <strong className="font-mono text-white">
                  {backupPreview.summary.realOrderCount ?? 0} ใบ · จ่ายแล้ว {backupPreview.summary.realPaidOrders ?? 0} ใบ · ฿{Number(backupPreview.summary.realRevenue || 0).toLocaleString('th-TH')}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">ออเดอร์จำลองในไฟล์ ไม่นับยอดขายจริง</span>
                <strong className="font-mono text-white">
                  {backupPreview.summary.simulatedOrderCount ?? 0} ใบ · ฿{Number(backupPreview.summary.simulatedRevenue || 0).toLocaleString('th-TH')} จำลอง
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">ยอดกระเป๋าร้านหลักในไฟล์</span>
                <strong className="font-mono text-white">
                  {backupPreview.summary.walletAccountCount ?? 0} บัญชี · ฿{(Number(backupPreview.summary.walletTotalSatang || 0) / 100).toLocaleString('th-TH')}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">ยอดกระเป๋าเซิร์ฟในไฟล์</span>
                <strong className="font-mono text-white">
                  {backupPreview.summary.guildWalletAccountCount ?? 0} บัญชี · ฿{(Number(backupPreview.summary.guildWalletTotalSatang || 0) / 100).toLocaleString('th-TH')}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">คีย์สต็อกที่ไม่ได้อยู่ในไฟล์</span>
                <strong className="font-mono text-white">{backupPreview.summary.stockKeysOmitted ?? 0} ชิ้น</strong>
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-amber-200">
              ออเดอร์กับยอดกระเป๋าเติมเฉพาะที่ยังไม่มี ไม่ลดยอดปัจจุบันและไม่เขียนทับออเดอร์ที่มีอยู่
              ไฟล์ไม่มีเบอร์รับเงินและคีย์สต็อก กู้แล้วกรอกเบอร์รับเงินเอง ส่วนคีย์เดิมบนเครื่องนี้ยังอยู่
              ถ้ากู้ลงเครื่องใหม่ต้องเติมคีย์สต็อกกลับเอง ขั้นต่อไปต้องพิมพ์คำว่า "กู้คืน" ให้ตรงก่อนทำจริง
              และเลิกทำย้อนกลับได้หลังกู้คืน
            </p>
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
                {restoringBackup ? 'กำลังกู้คืน...' : 'ไปขั้นพิมพ์คำยืนยันกู้คืน'}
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
