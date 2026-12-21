import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Hash,
  Loader2,
  RotateCcw,
  SearchCheck,
  Shield,
  ShieldAlert,
  Trash2
} from 'lucide-react';
import type { GuildSettings } from '../types';

// ลบห้อง/ยศทีละรายการ ต้องกดตรวจผลกระทบก่อนเสมอ
// ห้องหรือยศใช้งานลบแล้วสร้างใหม่จากหน้าเดียวกันได้เลย
// ฝั่งเซิร์ฟเวอร์ยังไม่มีปลายทางชุดนี้ก็ไม่พัง แค่บอกชัดว่ายังใช้ไม่ได้

export type CleanupKind = 'channel' | 'role';

export interface CleanupChannelOption {
  id: string;
  name: string;
  label?: string;
  parentId?: string;
  parentName?: string;
  categoryName?: string;
  position?: number;
  isSystemChannel?: boolean;
  systemChannel?: boolean;
  important?: boolean;
  protected?: boolean;
  canDelete?: boolean;
  blockReason?: string;
}

export interface CleanupCategoryOption {
  id: string;
  name: string;
}

export interface CleanupRoleOption {
  id: string;
  name: string;
  label?: string;
  color?: string;
  position?: number;
  memberCount?: number;
  dangerous?: boolean;
  dangerousPermissions?: string[];
  managed?: boolean;
  aboveBot?: boolean;
  higherThanBot?: boolean;
  editable?: boolean;
  canDelete?: boolean;
  blockReason?: string;
}

interface GuildCleanupPanelProps {
  guildId: string;
  botPresent: boolean;
  channels: CleanupChannelOption[];
  categories: CleanupCategoryOption[];
  roles: CleanupRoleOption[];
  settings?: GuildSettings | null;
  loading?: boolean;
  onChanged?: () => void | Promise<void>;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'warn' | 'error') => void;
}

type BusyAction = '' | 'preview' | 'delete' | 'test' | 'recreate';
type StatusTone = 'info' | 'working' | 'success' | 'error';

interface PanelStatus {
  tone: StatusTone;
  text: string;
}

interface PreviewResult {
  kind: CleanupKind;
  id: string;
  name: string;
  confirmText: string;
  usages: string[];
  impacts: string[];
  warnings: string[];
  blockedReason: string;
  important: boolean;
  snapshot: unknown;
  previewId: string;
  confirmCode: string;
  requiresDoubleConfirm: boolean;
  requiresMemberAck: boolean;
}

interface SavedSnapshot {
  kind: CleanupKind;
  name: string;
  snapshot: unknown;
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

// รายการผลกระทบจากเซิร์ฟเวอร์มาได้หลายทรง ทั้งข้อความตรง ๆ และก้อนข้อมูล
function listToLines(value: unknown): string[] {
  const lines: string[] = [];
  for (const item of asList(value)) {
    if (typeof item === 'string') {
      if (item.trim()) lines.push(item.trim());
      continue;
    }
    const row = asRecord(item);
    const head =
      asText(row.label) || asText(row.title) || asText(row.name) || asText(row.where);
    const detail =
      asText(row.detail) || asText(row.description) || asText(row.note) || asText(row.message);
    const count =
      typeof row.count === 'number' && Number.isFinite(row.count)
        ? `${row.count.toLocaleString('th-TH')} รายการ`
        : '';
    const line = [head, detail, count].filter(Boolean).join(' · ');
    if (line) lines.push(line);
  }
  return lines;
}

function mergeLines(...groups: string[][]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of groups.flat()) {
    const key = line.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(line.trim());
  }
  return out;
}

// พิมพ์ต้องตรงเป๊ะ ตัวพิมพ์ใหญ่เล็กและช่องว่างนับหมด
export function isExactConfirm(typed: string, confirmText: string): boolean {
  return confirmText.length > 0 && typed === confirmText;
}

// เหตุผลที่ลบยศตัวนี้ไม่ได้ รู้ตั้งแต่หน้าเว็บไม่ต้องรอเซิร์ฟเวอร์ตอบ
export function roleBlockReason(role: CleanupRoleOption | null | undefined): string {
  if (!role) return '';
  if (role.name === '@everyone') return 'ยศ @everyone ลบไม่ได้ เป็นยศพื้นฐานของเซิร์ฟเวอร์';
  if (role.managed) return 'ยศนี้ Discord หรือบอทตัวอื่นดูแลอยู่ ลบจากตรงนี้ไม่ได้';
  if (role.aboveBot || role.higherThanBot || role.editable === false) {
    return 'ยศนี้อยู่สูงกว่ายศของบอท บอทแตะไม่ได้ ต้องเลื่อนยศบอทขึ้นไปก่อนหรือลบเองใน Discord';
  }
  if (role.dangerous) {
    const perms = (role.dangerousPermissions || []).filter(Boolean).join(', ');
    return perms
      ? `ยศนี้มีสิทธิ์ผู้ดูแล (${perms}) กันไว้ไม่ให้ลบจากหน้านี้ เผื่อกดพลาดแล้วทีมงานหลุดสิทธิ์กันหมด`
      : 'ยศนี้มีสิทธิ์ผู้ดูแล กันไว้ไม่ให้ลบจากหน้านี้ เผื่อกดพลาดแล้วทีมงานหลุดสิทธิ์กันหมด';
  }
  if (role.canDelete === false) {
    return asText(role.blockReason) || 'เซิร์ฟเวอร์บอกว่ายศนี้ลบไม่ได้';
  }
  return '';
}

export function channelBlockReason(
  channel: CleanupChannelOption | null | undefined
): string {
  if (!channel) return '';
  if (channel.protected) return 'ห้องนี้ระบบกันไว้ ไม่ให้ลบจากหน้านี้';
  if (channel.canDelete === false) {
    return asText(channel.blockReason) || 'เซิร์ฟเวอร์บอกว่าห้องนี้ลบไม่ได้';
  }
  return '';
}

// ห้องชื่อพวกนี้มักเป็นห้องหลักของเซิร์ฟ ลบทีคนทั้งเซิร์ฟรู้สึกได้
const SYSTEM_CHANNEL_NAMES = [
  'rules',
  'rule',
  'welcome',
  'announcements',
  'announcement',
  'general',
  'กฎ',
  'กฎระเบียบ',
  'ประกาศ',
  'ต้อนรับ',
  'ยินดีต้อนรับ',
  'ห้องหลัก',
  'คุยทั่วไป'
];

export function looksLikeSystemChannel(name: string): boolean {
  const clean = name.trim().toLowerCase().replace(/^[#\s]+/, '');
  return SYSTEM_CHANNEL_NAMES.some(
    key => clean === key || clean.startsWith(`${key}-`) || clean.startsWith(`${key}_`)
  );
}

// จุดที่ห้อง/ยศถูกใช้อยู่ในตั้งค่าของเซิร์ฟนี้ เห็นได้เลยก่อนกดตรวจ
export function localUsages(
  kind: CleanupKind,
  id: string,
  settings: GuildSettings | null | undefined
): string[] {
  if (!id || !settings) return [];
  const lines: string[] = [];
  if (kind === 'channel') {
    if (settings.welcomeChannelId === id) lines.push('ห้องส่งข้อความต้อนรับสมาชิกใหม่');
    if (settings.paymentLogChannelId === id) lines.push('ห้องแจ้งเตือนสลิปและอั่งเปา');
    if (settings.ticketLogChannelId === id) lines.push('ห้องเก็บบันทึกตั๋วช่วยเหลือ');
    if (settings.ticketCategoryId === id) lines.push('หมวดห้องตั๋วช่วยเหลือ');
    if (settings.automod?.logChannelId === id) lines.push('ห้องแจ้งเตือนดูแลแชทอัตโนมัติ');
    if (settings.leveling?.announceChannelId === id) lines.push('ห้องประกาศเลเวลอัป');
  } else {
    if (settings.autoRoleId === id) lines.push('ยศที่แจกให้สมาชิกใหม่อัตโนมัติ');
    if (settings.staffRoleId === id) lines.push('ยศทีมงานของเซิร์ฟนี้');
    for (const item of settings.roleShopItems || []) {
      if (item.roleId === id) {
        lines.push(`ยศที่เปิดขายอยู่${item.title ? ` ในชื่อ "${item.title}"` : ''}`);
      }
    }
    for (const reward of settings.leveling?.roleRewards || []) {
      if (reward.roleId === id) lines.push(`รางวัลเลเวล ${reward.level} ในระบบแต้มเลเวล`);
    }
  }
  return lines;
}

// ข้อความตอนเรียก API ไม่ผ่าน แยกให้ชัดว่ายังไม่มีระบบนี้หรือพังอย่างอื่น
export function cleanupErrorMessage(
  status: number,
  serverMessage: string,
  actionLabel: string
): string {
  if (status === 404 || status === 405 || status === 501) {
    return `เซิร์ฟเวอร์ยังไม่มีระบบ${actionLabel}นี้ (ตอบกลับ ${status}) ยังไม่มีอะไรถูกลบหรือสร้าง รออัปเดตฝั่งเซิร์ฟเวอร์ก่อนแล้วค่อยกดใหม่`;
  }
  if (serverMessage) return serverMessage;
  if (status === 401 || status === 403) {
    return `บัญชีนี้ไม่มีสิทธิ์${actionLabel}ในเซิร์ฟนี้ หรือสิทธิ์ของบอทไม่พอ (ตอบกลับ ${status})`;
  }
  if (status > 0) return `${actionLabel}ไม่สำเร็จ เซิร์ฟเวอร์ตอบกลับ ${status} ลองใหม่อีกครั้ง`;
  return `เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ${actionLabel}ยังไม่เกิดขึ้น ลองใหม่อีกครั้ง`;
}

function pickSnapshot(data: JsonRecord): unknown {
  const root = asRecord(data.preview ?? data.data ?? data.result ?? data);
  const candidates = [
    data.snapshot,
    root.snapshot,
    asRecord(data.deleted).snapshot,
    asRecord(data.resource).snapshot,
    asRecord(root.impact).snapshot
  ];
  return candidates.find(item => item !== undefined && item !== null) ?? null;
}

function pickCreatedId(data: JsonRecord, kind: CleanupKind): string {
  const root = asRecord(data.data ?? data.result ?? data);
  const nested = [root.resource, root.channel, root.role, root.created, root.item]
    .map(asRecord)
    .find(row => asText(row.id));
  return (
    asText(nested?.id) ||
    asText(root.id) ||
    asText(kind === 'channel' ? root.channelId : root.roleId) ||
    asText(data.id)
  );
}

function pickCreatedName(data: JsonRecord): string {
  const root = asRecord(data.data ?? data.result ?? data);
  const nested = [root.resource, root.channel, root.role, root.created, root.item]
    .map(asRecord)
    .find(row => asText(row.name));
  return asText(nested?.name) || asText(root.name) || asText(data.name);
}

const IMPACT_COUNT_LABELS: Record<string, string> = {
  memberCount: 'สมาชิกที่มียศนี้',
  membersWithRole: 'สมาชิกที่มียศนี้',
  messageCount: 'ข้อความในห้อง',
  messages: 'ข้อความในห้อง',
  pinnedCount: 'ข้อความที่ปักหมุดไว้',
  threadCount: 'เธรดในห้อง',
  childCount: 'ห้องย่อยใต้หมวดนี้',
  channelCount: 'ห้องที่เกี่ยว',
  roleCount: 'ยศที่เกี่ยว',
  orderCount: 'คำสั่งซื้อที่เกี่ยว',
  grantCount: 'สิทธิ์ยศที่ยังค้างอยู่',
  ticketCount: 'ตั๋วช่วยเหลือที่เกี่ยว'
};

function normalizePreview(
  data: JsonRecord,
  kind: CleanupKind,
  id: string,
  fallbackName: string
): PreviewResult {
  const root = asRecord(data.preview ?? data.data ?? data.result ?? data);
  const item = asRecord(asList(root.items)[0]);
  const impact = asRecord(root.impact ?? root.impacts ?? data.impact);

  const usages = mergeLines(
    listToLines(item.usages ?? root.usages ?? root.usedIn ?? root.usedBy ?? root.references),
    listToLines(impact.usages ?? impact.usedIn ?? impact.usedBy ?? impact.references)
  );
  const impacts = mergeLines(
    listToLines(item.impact ?? root.effects ?? root.consequences),
    listToLines(impact.effects ?? impact.consequences ?? impact.lines ?? impact.details),
    Array.isArray(root.impact) ? listToLines(root.impact) : [],
    Array.isArray(data.impact) ? listToLines(data.impact) : []
  );
  const summary =
    asText(root.summary) || asText(impact.summary) || asText(root.description);
  if (summary) impacts.unshift(summary);
  for (const [key, label] of Object.entries(IMPACT_COUNT_LABELS)) {
    const value = impact[key] ?? root[key];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      impacts.push(`${label} ${value.toLocaleString('th-TH')}`);
    }
  }

  const warnings = mergeLines(
    listToLines(item.warnings ?? root.warnings ?? root.warning),
    listToLines(impact.warnings ?? impact.warning)
  );

  let blockedReason =
    listToLines(item.blockReasons).join(' · ') || asText(root.blockReason) || asText(root.blockedReason) || asText(impact.blockReason);
  const blockedFlag =
    item.blocked === true || root.blocked === true ||
    root.canDelete === false ||
    root.deletable === false ||
    root.allowed === false ||
    root.protected === true ||
    impact.blocked === true ||
    impact.canDelete === false;
  if (blockedFlag && !blockedReason) {
    blockedReason =
      kind === 'role'
        ? 'เซิร์ฟเวอร์บอกว่ายศนี้ลบไม่ได้ อาจเป็นยศผู้ดูแลหรืออยู่สูงกว่าบอท'
        : 'เซิร์ฟเวอร์บอกว่าห้องนี้ลบไม่ได้ อาจเป็นห้องที่ระบบกันไว้';
  }
  if (kind === 'role') {
    if (root.aboveBot === true || root.higherThanBot === true || root.editable === false) {
      blockedReason =
        blockedReason ||
        'ยศนี้อยู่สูงกว่ายศของบอท บอทแตะไม่ได้ ต้องเลื่อนยศบอทขึ้นไปก่อนหรือลบเองใน Discord';
    }
    if (root.dangerous === true || root.isAdmin === true || root.administrator === true) {
      blockedReason =
        blockedReason ||
        'ยศนี้มีสิทธิ์ผู้ดูแล กันไว้ไม่ให้ลบจากหน้านี้ เผื่อกดพลาดแล้วทีมงานหลุดสิทธิ์กันหมด';
    }
  }

  const important =
    item.risk === 'high' || root.requiresDoubleConfirm === true || root.isSystemChannel === true ||
    root.systemChannel === true ||
    root.important === true ||
    root.isImportant === true ||
    root.critical === true ||
    impact.isSystemChannel === true ||
    impact.important === true;

  return {
    kind,
    id,
    name: asText(item.name) || asText(asRecord(root.resource).name) || asText(root.name) || fallbackName,
    confirmText: asText(item.name) || asText(root.confirmText) || asText(data.confirmText) || fallbackName,
    usages,
    impacts: mergeLines(impacts),
    warnings,
    blockedReason,
    important,
    snapshot: pickSnapshot(data),
    previewId: asText(root.previewId),
    confirmCode: asText(root.confirmCode),
    requiresDoubleConfirm: root.requiresDoubleConfirm === true,
    requiresMemberAck: root.requiresMemberAck === true
  };
}

function idTail(id: string): string {
  return id.length > 4 ? id.slice(-4) : id;
}

function channelLabel(
  channel: CleanupChannelOption,
  channels: CleanupChannelOption[],
  categories: CleanupCategoryOption[]
): string {
  if (asText(channel.label)) return asText(channel.label);
  const parentName =
    asText(channel.parentName) ||
    asText(channel.categoryName) ||
    categories.find(c => c.id === channel.parentId)?.name ||
    '';
  const dupes = channels.filter(
    c => c.name.trim().toLowerCase() === channel.name.trim().toLowerCase()
  ).length;
  const parts = [`# ${channel.name}`];
  if (parentName) parts.push(`หมวด ${parentName}`);
  if (dupes > 1) parts.push(`รหัสท้าย ${idTail(channel.id)}`);
  return parts.join(' · ');
}

function roleLabel(role: CleanupRoleOption, roles: CleanupRoleOption[]): string {
  if (asText(role.label)) return asText(role.label);
  const dupes = roles.filter(
    r => r.name.trim().toLowerCase() === role.name.trim().toLowerCase()
  ).length;
  const parts = [`@${role.name}`];
  if (typeof role.memberCount === 'number') {
    parts.push(`สมาชิก ${role.memberCount.toLocaleString('th-TH')} คน`);
  }
  if (dupes > 1 && typeof role.position === 'number') parts.push(`ลำดับยศ ${role.position}`);
  if (dupes > 1) parts.push(`รหัสท้าย ${idTail(role.id)}`);
  return parts.join(' · ');
}

export function GuildCleanupPanel({
  guildId,
  botPresent,
  channels,
  categories,
  roles,
  settings,
  loading = false,
  onChanged,
  onNotify
}: GuildCleanupPanelProps) {
  const [kind, setKind] = useState<CleanupKind>('channel');
  const [selectedId, setSelectedId] = useState('');
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [typedConfirm, setTypedConfirm] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState<BusyAction>('');
  const [status, setStatus] = useState<PanelStatus | null>(null);
  const [saved, setSaved] = useState<SavedSnapshot | null>(null);
  const [pendingSelect, setPendingSelect] = useState<{ kind: CleanupKind; id: string } | null>(
    null
  );

  // กันกดซ้ำตอนคำขอยังไม่กลับ ใช้ตัวแปรอ้างอิงเพราะสถานะบนจออัปเดตช้ากว่ามือคนกด
  const busyRef = useRef<BusyAction>('');
  const guildRef = useRef(guildId);
  guildRef.current = guildId;

  const selectedChannel =
    kind === 'channel' ? channels.find(c => c.id === selectedId) || null : null;
  const selectedRole = kind === 'role' ? roles.find(r => r.id === selectedId) || null : null;
  const selectedName = selectedChannel?.name || selectedRole?.name || '';
  const kindWord = kind === 'channel' ? 'ห้อง' : 'ยศ';

  const localBlocked =
    kind === 'role' ? roleBlockReason(selectedRole) : channelBlockReason(selectedChannel);
  const previewForSelected =
    preview && preview.kind === kind && preview.id === selectedId ? preview : null;
  const blockedReason = localBlocked || previewForSelected?.blockedReason || '';
  const knownUsages = useMemo(
    () => localUsages(kind, selectedId, settings),
    [kind, selectedId, settings]
  );
  const shownUsages = mergeLines(knownUsages, previewForSelected?.usages || []);
  const isImportantChannel =
    kind === 'channel' &&
    Boolean(selectedChannel) &&
    (selectedChannel?.isSystemChannel === true ||
      selectedChannel?.systemChannel === true ||
      selectedChannel?.important === true ||
      knownUsages.length > 0 ||
      looksLikeSystemChannel(selectedName) ||
      previewForSelected?.important === true);

  const confirmReady = previewForSelected
    ? isExactConfirm(typedConfirm, previewForSelected.confirmText)
    : false;
  const canDelete = Boolean(
    botPresent &&
      previewForSelected &&
      !blockedReason &&
      acknowledged &&
      confirmReady &&
      !busy
  );

  // รายการที่เลือกไว้ต้องอยู่ในช่องเลือกเสมอ ถึงคำค้นจะไม่ตรงก็ตาม
  // ไม่งั้นช่องเลือกจะว่างทั้งที่ยังเลือกค้างอยู่ คนกดจะงงว่ากำลังจะลบอะไร
  const filteredChannels = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter(
      c =>
        c.id === selectedId ||
        channelLabel(c, channels, categories).toLowerCase().includes(q)
    );
  }, [channels, categories, search, selectedId]);
  const filteredRoles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return roles;
    return roles.filter(
      r => r.id === selectedId || roleLabel(r, roles).toLowerCase().includes(q)
    );
  }, [roles, search, selectedId]);

  // สลับเซิร์ฟแล้วล้างทุกอย่าง ของเซิร์ฟเก่าห้ามค้างมาลบผิดเซิร์ฟ
  useEffect(() => {
    setSelectedId('');
    setSearch('');
    setPreview(null);
    setTypedConfirm('');
    setAcknowledged(false);
    setStatus(null);
    setSaved(null);
    setPendingSelect(null);
  }, [guildId]);

  // ของที่เพิ่งสร้างโผล่ในรายการเมื่อไหร่ เลือกให้เลย จะได้กดตรวจต่อทันที
  useEffect(() => {
    if (!pendingSelect) return;
    const list = pendingSelect.kind === 'channel' ? channels : roles;
    if (list.some(item => item.id === pendingSelect.id)) {
      setKind(pendingSelect.kind);
      setSelectedId(pendingSelect.id);
      setSearch('');
      setPreview(null);
      setTypedConfirm('');
      setAcknowledged(false);
      setPendingSelect(null);
    }
  }, [pendingSelect, channels, roles]);

  // รายการที่เลือกไว้หายไปจากเซิร์ฟแล้ว (มีคนลบไปก่อน) ล้างผลตรวจทิ้ง
  useEffect(() => {
    if (!selectedId || loading || busyRef.current) return;
    const list = kind === 'channel' ? channels : roles;
    if (list.length > 0 && !list.some(item => item.id === selectedId)) {
      setSelectedId('');
      setPreview(null);
      setTypedConfirm('');
      setAcknowledged(false);
    }
  }, [selectedId, kind, channels, roles, loading]);

  const resetSelectionState = () => {
    setPreview(null);
    setTypedConfirm('');
    setAcknowledged(false);
  };

  const pickKind = (next: CleanupKind) => {
    if (busyRef.current || next === kind) return;
    setKind(next);
    setSelectedId('');
    setSearch('');
    resetSelectionState();
    setStatus(null);
  };

  const pickItem = (id: string) => {
    setSelectedId(id);
    resetSelectionState();
    setStatus(null);
  };

  const setBusyBoth = (action: BusyAction) => {
    busyRef.current = action;
    setBusy(action);
  };

  const postJson = async (
    path: string,
    body: JsonRecord,
    actionLabel: string
  ): Promise<JsonRecord> => {
    let res: Response;
    try {
      res = await fetch(path, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
    } catch {
      throw new Error(cleanupErrorMessage(0, '', actionLabel));
    }
    const text = await res.text().catch(() => '');
    let data: JsonRecord = {};
    try {
      data = asRecord(text ? JSON.parse(text) : {});
    } catch {
      data = {};
    }
    const serverMessage = asText(data.error) || asText(data.message);
    if (!res.ok || data.ok === false) {
      throw new Error(cleanupErrorMessage(res.status, serverMessage, actionLabel));
    }
    return data;
  };

  const fail = (err: unknown, fallback: string) => {
    const text = err instanceof Error && err.message ? err.message : fallback;
    setStatus({ tone: 'error', text });
    onNotify?.(text, 'error');
  };

  const handlePreview = async () => {
    if (busyRef.current) return;
    if (!botPresent) {
      setStatus({ tone: 'error', text: 'บอทยังไม่ได้อยู่ในเซิร์ฟนี้ เชิญบอทเข้าก่อนถึงจะลบห้องหรือยศได้' });
      return;
    }
    if (!selectedId) {
      setStatus({ tone: 'error', text: `เลือก${kindWord}ที่จะลบก่อน แล้วค่อยกดตรวจผลกระทบ` });
      return;
    }
    const startGuild = guildId;
    setBusyBoth('preview');
    setStatus({ tone: 'working', text: `กำลังตรวจว่า${kindWord} "${selectedName}" ใช้อยู่ตรงไหนบ้าง…` });
    try {
      const data = await postJson(
        '/api/bot/guild-cleanup/preview',
        { guildId, items: [{ kind, id: selectedId }] },
        'ตรวจผลกระทบก่อนลบ'
      );
      if (guildRef.current !== startGuild) return;
      const result = normalizePreview(data, kind, selectedId, selectedName);
      setPreview(result);
      setTypedConfirm('');
      setAcknowledged(false);
      setStatus({
        tone: 'success',
        text: result.blockedReason
          ? `ตรวจแล้ว ${kindWord} "${result.name}" ลบจากหน้านี้ไม่ได้ อ่านเหตุผลด้านล่าง`
          : `ตรวจแล้ว อ่านผลกระทบของ${kindWord} "${result.name}" ให้ครบก่อนกดลบ`
      });
    } catch (err) {
      if (guildRef.current === startGuild) fail(err, 'ตรวจผลกระทบไม่สำเร็จ ลองใหม่อีกครั้ง');
    } finally {
      setBusyBoth('');
    }
  };

  const handleDelete = async () => {
    if (busyRef.current || !canDelete || !previewForSelected) return;
    const startGuild = guildId;
    const target = previewForSelected;
    setBusyBoth('delete');
    setStatus({ tone: 'working', text: `กำลังลบ${kindWord} "${target.name}"… อย่าเพิ่งปิดหน้านี้` });
    try {
      const data = await postJson(
        '/api/bot/guild-cleanup',
        {
          guildId,
          mode: 'delete',
          items: [{ kind, id: target.id }],
          previewId: target.previewId,
          confirmCode: target.confirmCode,
          confirmName: typedConfirm,
          doubleConfirmed: acknowledged,
          confirmMembers: acknowledged
        },
        `ลบ${kindWord}`
      );
      if (guildRef.current !== startGuild) return;
      const snapshot = pickSnapshot(data) ?? target.snapshot;
      const isTestResource =
        target.name.includes('ห้องใช้งาน') ||
        target.name.includes('ยศใช้งาน') ||
        // ชื่อเดิมของห้อง/ยศที่ระบบสร้างไว้ก่อนเปลี่ยนคำ ยังต้องจำได้ ไม่งั้นกดสร้างคืนให้ไม่ได้
        target.name.includes('ห้องทดสอบ') ||
        target.name.includes('ยศทดสอบ');
      if (isTestResource) {
        setSaved({ kind, name: target.name, snapshot });
      } else {
        setSaved(null);
      }
      setSelectedId('');
      resetSelectionState();
      const doneText =
        asText(data.message) ||
        (isTestResource
          ? `ลบ${kindWord}ใช้งาน "${target.name}" แล้ว กดสร้างใหม่ด้านล่างได้เลย`
          : `ลบ${kindWord} "${target.name}" แล้ว ถ้าต้องใช้คืนให้สร้างใหม่ใน Discord แล้วตั้งค่าระบบที่ผูกไว้ใหม่`);
      setStatus({ tone: 'success', text: doneText });
      onNotify?.(doneText, 'success');
      void onChanged?.();
    } catch (err) {
      if (guildRef.current === startGuild) fail(err, `ลบ${kindWord}ไม่สำเร็จ ลองใหม่อีกครั้ง`);
    } finally {
      setBusyBoth('');
    }
  };

  const handleCreateTest = async () => {
    if (busyRef.current) return;
    if (!botPresent) {
      setStatus({ tone: 'error', text: 'บอทยังไม่ได้อยู่ในเซิร์ฟนี้ เชิญบอทเข้าก่อนถึงจะสร้างห้องหรือยศใช้งานได้' });
      return;
    }
    const startGuild = guildId;
    setBusyBoth('test');
    setStatus({ tone: 'working', text: `กำลังสร้าง${kindWord}ใช้งานในเซิร์ฟนี้…` });
    try {
      const data = await postJson(
        '/api/bot/guild-cleanup/test-resource',
        { guildId, kind, action: 'create' },
        `สร้าง${kindWord}ใช้งาน`
      );
      if (guildRef.current !== startGuild) return;
      const createdId = pickCreatedId(data, kind);
      const createdName = pickCreatedName(data);
      const doneText = createdName
        ? `สร้าง${kindWord}ใช้งาน "${createdName}" แล้ว เลือกมันในช่องด้านบน กดตรวจผลกระทบ แล้วลองลบได้เลย`
        : `สร้าง${kindWord}ใช้งานแล้ว รอรายการอัปเดตแล้วเลือกมันในช่องด้านบนได้เลย`;
      setStatus({ tone: 'success', text: doneText });
      onNotify?.(doneText, 'success');
      if (createdId) setPendingSelect({ kind, id: createdId });
      void onChanged?.();
    } catch (err) {
      if (guildRef.current === startGuild) {
        fail(err, `สร้าง${kindWord}ใช้งานไม่สำเร็จ ลองใหม่อีกครั้ง`);
      }
    } finally {
      setBusyBoth('');
    }
  };

  const handleRecreate = async () => {
    if (busyRef.current || !saved) return;
    const startGuild = guildId;
    const target = saved;
    const word = target.kind === 'channel' ? 'ห้อง' : 'ยศ';
    setBusyBoth('recreate');
    setStatus({ tone: 'working', text: `กำลังสร้าง${word} "${target.name}" กลับมา…` });
    try {
      const data = await postJson(
        '/api/bot/guild-cleanup/test-resource',
        { guildId, kind: target.kind, action: 'create' },
        `สร้าง${word}ใหม่`
      );
      if (guildRef.current !== startGuild) return;
      const createdId = pickCreatedId(data, target.kind);
      const createdName = pickCreatedName(data) || target.name;
      setSaved(null);
      const doneText = `สร้าง${word} "${createdName}" กลับมาแล้ว เช็กใน Discord อีกทีว่าสิทธิ์และตำแหน่งตรงเดิมไหม`;
      setStatus({ tone: 'success', text: doneText });
      onNotify?.(doneText, 'success');
      if (createdId) setPendingSelect({ kind: target.kind, id: createdId });
      void onChanged?.();
    } catch (err) {
      if (guildRef.current === startGuild) fail(err, `สร้าง${word}ใหม่ไม่สำเร็จ ลองใหม่อีกครั้ง`);
    } finally {
      setBusyBoth('');
    }
  };

  const deleteDisabledReason = !botPresent
    ? 'บอทยังไม่ได้อยู่ในเซิร์ฟนี้'
    : !selectedId
      ? `เลือก${kindWord}ก่อน`
      : blockedReason
        ? blockedReason
        : !previewForSelected
          ? 'กดตรวจผลกระทบก่อนลบก่อน ยังลบเลยไม่ได้'
          : !acknowledged
            ? 'ติ๊กยืนยันว่าอ่านผลกระทบแล้วก่อน'
            : !confirmReady
              ? `พิมพ์ "${previewForSelected.confirmText}" ให้ตรงเป๊ะก่อน`
              : '';

  return (
    <section
      aria-label="ลบห้องและยศ"
      className="glass-panel rounded-[26px] p-4 sm:p-6 space-y-4 scroll-mt-32 min-w-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Trash2 className="w-4 h-4 text-rose-300" />
            <span>ลบห้องและยศ</span>
          </h2>
          <p className="text-xs text-zinc-400 mt-1 leading-5">
            เลือกห้องหรือยศ กดตรวจผลกระทบก่อนทุกครั้ง ห้องหรือยศใช้งานลบแล้วสร้างใหม่ได้ในหน้านี้
            ไม่แน่ใจให้สร้างมาลองลบก่อน ของจริงจะได้ไม่หาย
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="เลือกว่าจะลบห้องหรือยศ">
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => pickKind('channel')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold border cursor-pointer disabled:opacity-50 ${
              kind === 'channel'
                ? 'border-rose-400/50 bg-rose-500/15 text-rose-100'
                : 'border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10'
            }`}
          >
            <Hash className="w-3.5 h-3.5" />
            ลบห้อง
          </button>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => pickKind('role')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold border cursor-pointer disabled:opacity-50 ${
              kind === 'role'
                ? 'border-rose-400/50 bg-rose-500/15 text-rose-100'
                : 'border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            ลบยศ
          </button>
        </div>
      </div>

      {!botPresent && (
        <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
          <span>บอทยังไม่ได้อยู่ในเซิร์ฟนี้ เชิญบอทเข้าก่อน หน้านี้ถึงจะสร้างห้อง/ยศใช้งาน หรือลบอะไรได้</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
        <div className="space-y-2 min-w-0">
          <label htmlFor="guild-cleanup-search" className="block text-xs text-zinc-300">
            ค้น{kindWord}ในเซิร์ฟนี้
          </label>
          <input
            id="guild-cleanup-search"
            type="text"
            value={search}
            disabled={Boolean(busy)}
            onChange={e => setSearch(e.target.value)}
            placeholder={kind === 'channel' ? 'พิมพ์ชื่อห้อง เช่น ประกาศ' : 'พิมพ์ชื่อยศ เช่น VIP'}
            className="glass-input w-full rounded-full px-4 py-2 text-xs"
          />
          <label htmlFor="guild-cleanup-select" className="block text-xs text-zinc-300">
            เลือก{kindWord}ที่จะลบ
          </label>
          <select
            id="guild-cleanup-select"
            value={selectedId}
            disabled={Boolean(busy) || loading}
            onChange={e => pickItem(e.target.value)}
            className="glass-input w-full rounded-full px-4 py-2.5 text-xs"
          >
            <option value="">
              {loading
                ? `กำลังโหลดรายการ${kindWord}…`
                : kind === 'channel'
                  ? filteredChannels.length
                    ? '-- เลือกห้อง --'
                    : 'ไม่เจอห้องที่ตรงกับคำค้น'
                  : filteredRoles.length
                    ? '-- เลือกยศ --'
                    : 'ไม่เจอยศที่ตรงกับคำค้น'}
            </option>
            {kind === 'channel'
              ? filteredChannels.map(channel => (
                  <option key={channel.id} value={channel.id}>
                    {channelLabel(channel, channels, categories)}
                    {channelBlockReason(channel) ? ' · ลบจากหน้านี้ไม่ได้' : ''}
                  </option>
                ))
              : filteredRoles.map(role => (
                  <option key={role.id} value={role.id}>
                    {roleLabel(role, roles)}
                    {roleBlockReason(role) ? ' · ลบจากหน้านี้ไม่ได้' : ''}
                  </option>
                ))}
          </select>
          {selectedId && (
            <p className="text-[11px] text-zinc-500">
              เลือกอยู่: {kind === 'channel' ? `# ${selectedName}` : `@${selectedName}`} · รหัสท้าย{' '}
              {idTail(selectedId)}
            </p>
          )}
        </div>

        <div className="flex flex-wrap lg:flex-col gap-2">
          <button
            type="button"
            disabled={Boolean(busy) || !botPresent}
            onClick={() => void handleCreateTest()}
            className="btn-glass px-4 py-2.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {busy === 'test' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FlaskConical className="w-3.5 h-3.5" />
            )}
            <span>{busy === 'test' ? `กำลังสร้าง${kindWord}ใช้งาน…` : `สร้าง${kindWord}ใช้งาน`}</span>
          </button>
          <button
            type="button"
            disabled={Boolean(busy) || !botPresent || !selectedId}
            onClick={() => void handlePreview()}
            className="btn-glow-white px-4 py-2.5 rounded-full text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {busy === 'preview' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <SearchCheck className="w-3.5 h-3.5" />
            )}
            <span>{busy === 'preview' ? 'กำลังตรวจ…' : 'ตรวจผลกระทบก่อนลบ'}</span>
          </button>
        </div>
      </div>

      {selectedId && shownUsages.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-xs space-y-1.5">
          <p className="font-semibold text-white">
            {kindWord}นี้ใช้อยู่ตรงไหนบ้าง{previewForSelected ? '' : ' (จากตั้งค่าของเซิร์ฟ กดตรวจเพื่อดูครบ ๆ)'}
          </p>
          <ul className="list-disc pl-5 space-y-1 text-zinc-300">
            {shownUsages.map(line => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {isImportantChannel && (
        <div
          role="alert"
          className="rounded-2xl border border-red-400/50 bg-red-500/15 px-4 py-3 text-xs text-red-100 flex items-start gap-2"
        >
          <ShieldAlert className="w-5 h-5 shrink-0 text-red-300" />
          <div className="space-y-1">
            <p className="font-bold">หยุดอ่านตรงนี้ก่อน ห้องนี้เป็นห้องสำคัญของเซิร์ฟ</p>
            <p className="leading-5 text-red-100/90">
              {knownUsages.length > 0
                ? `ห้อง "${selectedName}" ถูกใช้อยู่ในระบบของเซิร์ฟ (${knownUsages.join(', ')}) ลบไปแล้วระบบพวกนั้นจะไม่มีห้องให้ส่งข้อความ ต้องไปตั้งห้องใหม่เอง`
                : `ห้อง "${selectedName}" ดูเป็นห้องหลักที่สมาชิกใช้กันประจำ ข้อความเก่าในห้องจะหายไปด้วยและเอากลับมาไม่ได้`}
            </p>
          </div>
        </div>
      )}

      {blockedReason && selectedId && (
        <div
          role="alert"
          className="rounded-2xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-xs text-red-100 flex items-start gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
          <span>
            <strong>ลบ{kindWord}นี้จากหน้านี้ไม่ได้</strong> — {blockedReason}
          </span>
        </div>
      )}

      {previewForSelected && (
        <div className="rounded-2xl border border-white/10 bg-black/25 px-4 py-3.5 text-xs space-y-3">
          <p className="font-semibold text-white">
            ผลตรวจ{kindWord} "{previewForSelected.name}"
          </p>

          {shownUsages.length === 0 && (
            <p className="text-zinc-300 leading-5">
              ไม่เจอว่า{kindWord}นี้ถูกใช้อยู่ในตั้งค่าของเซิร์ฟ
              {kind === 'channel'
                ? ' แต่ข้อความเก่าในห้องจะหายไปพร้อมห้อง'
                : ' แต่สมาชิกที่มียศนี้จะหลุดยศทันทีที่ลบ'}
            </p>
          )}

          {previewForSelected.impacts.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-semibold text-zinc-100">ลบแล้วจะเกิดอะไรขึ้น</p>
              <ul className="list-disc pl-5 space-y-1 text-zinc-300">
                {previewForSelected.impacts.map(line => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}

          {previewForSelected.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 space-y-1 text-amber-100">
              <p className="font-semibold">ข้อควรระวัง</p>
              <ul className="list-disc pl-5 space-y-1">
                {previewForSelected.warnings.map(line => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}

          {previewForSelected.impacts.length === 0 &&
            previewForSelected.warnings.length === 0 &&
            shownUsages.length === 0 && (
              <p className="text-zinc-400 leading-5">
                เซิร์ฟเวอร์ไม่ได้ส่งรายละเอียดผลกระทบมาเพิ่ม อ่านชื่อ{kindWord}ให้ชัวร์ก่อนลบ
              </p>
            )}

          {!blockedReason && (
            <div className="space-y-3 pt-1 border-t border-white/[0.08]">
              <label className="flex items-start gap-2.5 text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  disabled={Boolean(busy)}
                  onChange={e => setAcknowledged(e.target.checked)}
                  className="mt-0.5 accent-rose-500"
                />
                <span>
                  อ่านผลกระทบข้างบนแล้ว ยอมรับว่า{kindWord} "{previewForSelected.name}" จะถูกลบ
                  {isImportantChannel ? ' ทั้งที่รู้ว่าเป็นห้องสำคัญของเซิร์ฟ' : ''}
                </span>
              </label>

              <div className="space-y-1.5">
                <label htmlFor="guild-cleanup-confirm" className="block text-zinc-300">
                  พิมพ์ <strong className="text-white">{previewForSelected.confirmText}</strong>{' '}
                  ให้ตรงเป๊ะเพื่อยืนยัน
                </label>
                <input
                  id="guild-cleanup-confirm"
                  type="text"
                  value={typedConfirm}
                  disabled={Boolean(busy)}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  onChange={e => setTypedConfirm(e.target.value)}
                  placeholder={previewForSelected.confirmText}
                  className="glass-input w-full sm:max-w-md rounded-full px-4 py-2.5 text-xs"
                />
                {typedConfirm && !confirmReady && (
                  <p className="text-[11px] text-amber-300">
                    ยังไม่ตรง ต้องพิมพ์ "{previewForSelected.confirmText}" เป๊ะ ๆ ตัวพิมพ์ใหญ่เล็กก็นับ
                  </p>
                )}
                {confirmReady && (
                  <p className="text-[11px] text-emerald-300">ตรงแล้ว กดลบได้เลยถ้าติ๊กยืนยันด้านบนแล้ว</p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!canDelete}
          onClick={() => void handleDelete()}
          className="px-5 py-2.5 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {busy === 'delete' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Trash2 className="w-3.5 h-3.5" />
          )}
          <span>
            {busy === 'delete'
              ? `กำลังลบ${kindWord}…`
              : selectedName
                ? `ลบ${kindWord} "${selectedName}"`
                : `ลบ${kindWord}`}
          </span>
        </button>
        {deleteDisabledReason && busy !== 'delete' && (
          <p className="text-[11px] text-zinc-400">ปุ่มลบยังกดไม่ได้: {deleteDisabledReason}</p>
        )}
      </div>

      {saved && (
        <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-emerald-100 space-y-0.5">
            <p className="font-semibold">
              เก็บข้อมูลเดิมของ{saved.kind === 'channel' ? 'ห้อง' : 'ยศ'} "{saved.name}" ไว้แล้ว
            </p>
            <p className="text-emerald-100/80 leading-5">
              กดสร้างใหม่ได้เลย ชื่อ สี สิทธิ์ และตำแหน่งจะกลับมาตามเดิมเท่าที่เซิร์ฟเวอร์เก็บไว้
              {saved.kind === 'channel' ? ' แต่ข้อความเก่าในห้องเอากลับมาไม่ได้' : ' แต่สมาชิกที่หลุดยศไปต้องแจกใหม่เอง'}
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(busy) || !botPresent}
            onClick={() => void handleRecreate()}
            className="shrink-0 px-4 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {busy === 'recreate' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" />
            )}
            <span>
              {busy === 'recreate'
                ? 'กำลังสร้างใหม่…'
                : `สร้าง${saved.kind === 'channel' ? 'ห้อง' : 'ยศ'} "${saved.name}" ใหม่`}
            </span>
          </button>
        </div>
      )}

      {status && (
        <div
          role={status.tone === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`rounded-2xl border px-4 py-3 text-xs flex items-start gap-2 ${
            status.tone === 'error'
              ? 'border-red-400/40 bg-red-500/10 text-red-100'
              : status.tone === 'success'
                ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100'
                : 'border-white/10 bg-white/[0.04] text-zinc-200'
          }`}
        >
          {status.tone === 'working' ? (
            <Loader2 className="w-4 h-4 shrink-0 mt-0.5 animate-spin" />
          ) : status.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
          ) : status.tone === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
          ) : null}
          <span className="leading-5">{status.text}</span>
        </div>
      )}
    </section>
  );
}
