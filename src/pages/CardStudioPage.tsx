import { useEffect, useRef, useState } from 'react';
import {
  Send,
  Plus,
  Trash2,
  Download,
  Image as ImageIcon,
  Webhook,
  Bot,
  Upload,
  BookmarkPlus,
  RotateCcw,
  Code2,
  Copy,
  X,
  Cloud,
  Globe,
  Share2,
  Clock
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BRAND_AVATAR_URL, BRAND_COVER_URL } from '../utils/brand';
import { BANNER_IMAGE_KEYS, freeImageUrl } from '../../lib/freeImages.js';
import { uploadImageFile } from '../utils/imageUpload';
import { AdminConfirmModal, type AdminConfirmRequest } from '../components/AdminConfirm';
import { parseDiscordEmbedJson } from '../utils/embedJson';
import { displayLegacyTestName } from '../utils/displayNames';
import {
  fetchCloudEmbedDrafts,
  getCloudBoundDiscordId,
  signInWithGoogleCloud,
  signOutGoogleCloud,
  subscribeCloudAuth,
  syncEmbedDraftToCloud
} from '../lib/firebase';
import type { User } from 'firebase/auth';
import type { CommunityTemplate, GifAsset, ScheduledEmbed } from '../types';
import { cloudErrorTh, createInFlightGuard, stableDraftId } from '../utils/cloudDraft';

interface EmbedField {
  name: string;
  value: string;
  inline: boolean;
}

type ButtonActionType = 'link' | 'selfrole' | 'ticket' | 'verify';

interface EmbedButton {
  label: string;
  action: ButtonActionType;
  url: string;
  roleId?: string;
  topic?: string;
}

interface CardDraft {
  botName: string;
  channelName: string;
  title: string;
  description: string;
  color: string;
  footer: string;
  imageUrl: string;
  fields: EmbedField[];
  buttons: EmbedButton[];
}

interface SavedCardPreset {
  id: string;
  name: string;
  draft: CardDraft;
}

const DRAFT_KEY = 'meovv_card_draft_v1';
const PRESETS_KEY = 'meovv_card_presets_v1';

const BANNER_PRESETS = [
  { id: 'cosmos', label: 'กาแล็กซีกังหัน', url: freeImageUrl(BANNER_IMAGE_KEYS.cosmos, 1200, 400) },
  { id: 'aurora', label: 'แสงเหนือ', url: freeImageUrl(BANNER_IMAGE_KEYS.aurora, 1200, 400) },
  { id: 'grid', label: 'ห้องเกมแสงนีออน', url: freeImageUrl(BANNER_IMAGE_KEYS.grid, 1200, 400) },
  { id: 'nebula', label: 'ดาวและเนบิวลา', url: freeImageUrl(BANNER_IMAGE_KEYS.nebula, 1200, 400) },
  { id: 'paw', label: 'แมวแสงนีออน', url: freeImageUrl(BANNER_IMAGE_KEYS.paw, 1200, 400) },
  { id: 'glow', label: 'กาแล็กซีเรืองแสง', url: freeImageUrl(BANNER_IMAGE_KEYS.glow, 1200, 400) }
];

function normalizeButtons(raw: unknown): EmbedButton[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 5).map(item => {
    const b = (item || {}) as Record<string, unknown>;
    const actionRaw = String(b.action || 'link');
    const action: ButtonActionType = ['link', 'selfrole', 'ticket', 'verify'].includes(actionRaw)
      ? (actionRaw as ButtonActionType)
      : 'link';
    return {
      label: String(b.label || ''),
      action,
      url: String(b.url || ''),
      roleId: b.roleId ? String(b.roleId) : '',
      topic: b.topic ? String(b.topic) : ''
    };
  });
}


// --- JSON สำหรับวางใช้ใน Discord จริง ---------------------------------------
// Discord รับเฉพาะ URL เต็มในรูปการ์ด และปุ่มแบบลิงก์ (style 5) ต้องมี url
// ที่เปิดได้จริง ส่วนปุ่มเปิดตั๋ว/ยืนยันตัวตน/รับยศต้องเป็น custom_id
// ที่บอท meovv รู้จัก ไม่งั้นวาง JSON ไปแล้ว Discord ปฏิเสธทั้งข้อความ
export function absoluteCardUrl(raw: string, origin: string): string {
  const url = String(raw || '').trim();
  if (!url || /^(data|blob|javascript):/i.test(url)) return '';
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith('//')) return `https:${url}`;
  const base = String(origin || '').replace(/\/+$/, '');
  if (!base) return '';
  return url.startsWith('/') ? `${base}${url}` : `${base}/${url}`;
}

export function buildDiscordCardJson(draft: CardDraft, origin: string): string {
  const colorInt = parseInt((draft.color || '#e12d84').replace('#', ''), 16) || 0xe12d84;
  const embed: Record<string, unknown> = {
    title: draft.title ? draft.title.slice(0, 256) : undefined,
    description: draft.description ? draft.description.slice(0, 4096) : undefined,
    color: colorInt,
    fields: draft.fields.slice(0, 25).map(f => ({
      name: String(f.name || 'หัวข้อ').slice(0, 256),
      value: String(f.value || '-').slice(0, 1024),
      inline: Boolean(f.inline)
    }))
  };
  if (draft.footer) embed.footer = { text: draft.footer.slice(0, 2048) };
  const imageUrl = absoluteCardUrl(draft.imageUrl, origin);
  if (imageUrl) embed.image = { url: imageUrl };

  const usedIds = new Set<string>();
  const uniqueId = (id: string) => {
    let out = id.slice(0, 100);
    let n = 2;
    while (usedIds.has(out)) {
      out = `${id.slice(0, 96)}:${n}`;
      n += 1;
    }
    usedIds.add(out);
    return out;
  };
  const components = draft.buttons.slice(0, 5).flatMap<Record<string, unknown>>((b, index) => {
    const label = String(b.label || '').trim().slice(0, 80);
    if (!label) return [];
    const roleId = /^\d{15,22}$/.test(String(b.roleId || '').trim()) ? String(b.roleId).trim() : '';
    if (b.action === 'ticket') {
      const topic = String(b.topic || 'ติดต่อสอบถาม').replace(/:/g, ' ').trim().slice(0, 40) || 'ติดต่อสอบถาม';
      return [{ type: 2, style: 1, label, custom_id: uniqueId(`meovv_ticket_open:${topic}`) }];
    }
    if (b.action === 'verify') {
      return [{ type: 2, style: 3, label, custom_id: uniqueId(roleId ? `meovv_verify:${roleId}` : 'meovv_verify') }];
    }
    if (b.action === 'selfrole') {
      return [{ type: 2, style: 2, label, custom_id: uniqueId(`meovv_selfrole:${roleId || '0'}`) }];
    }
    const url = absoluteCardUrl(b.url, origin);
    if (url) return [{ type: 2, style: 5, label, url }];
    // ปุ่มลิงก์ที่ยังไม่ใส่ลิงก์ ห้ามส่ง style 5 กับ url ว่างเด็ดขาด
    return [{ type: 2, style: 2, label, custom_id: uniqueId(`meovv_card_button:${index + 1}`) }];
  });

  const out: Record<string, unknown> = {
    username: (draft.botName || 'meovv').slice(0, 80),
    avatar_url: absoluteCardUrl(BRAND_AVATAR_URL, origin) || undefined,
    embeds: [embed]
  };
  if (components.length) out.components = [{ type: 1, components }];
  return JSON.stringify(out, null, 2);
}

// อ่านปุ่ม custom_id จาก JSON ที่วางเข้ามา ให้ปุ่มเปิดตั๋ว/ยืนยัน/รับยศ
// ไม่หายตอนนำเข้ากลับเข้าแต่งการ์ด
export function buttonsFromDiscordJson(raw: string): EmbedButton[] {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const rows = Array.isArray(parsed.components) ? parsed.components : [];
    const buttons: EmbedButton[] = [];
    for (const row of rows) {
      const inner = Array.isArray((row as Record<string, unknown>)?.components)
        ? ((row as Record<string, unknown>).components as unknown[])
        : [row];
      for (const item of inner) {
        const b = (item || {}) as Record<string, unknown>;
        const label = String(b.label || '').trim();
        if (!label) continue;
        const customId = String(b.custom_id || '');
        if (customId.startsWith('meovv_ticket_open')) {
          buttons.push({ label, action: 'ticket', url: '', topic: customId.split(':').slice(1).join(':') || 'ติดต่อสอบถาม' });
        } else if (customId.startsWith('meovv_verify')) {
          buttons.push({ label, action: 'verify', url: '', roleId: customId.split(':')[1] || '' });
        } else if (customId.startsWith('meovv_selfrole:')) {
          buttons.push({ label, action: 'selfrole', url: '', roleId: customId.split(':')[1] || '' });
        } else if (typeof b.url === 'string' && b.url) {
          buttons.push({ label, action: 'link', url: b.url });
        } else if (customId) {
          buttons.push({ label, action: 'link', url: '' });
        }
      }
    }
    return buttons.slice(0, 5);
  } catch {
    return [];
  }
}

function createDefaultDraft(): CardDraft {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return {
    botName: 'ทีมงาน meovv',
    channelName: 'ประกาศร้านค้า',
    title: 'เปิดให้บริการร้านค้าและจัดเซิร์ฟเวอร์ Discord',
    description: 'สั่งซื้อสินค้าในร้าน เช็กคีย์ย้อนหลัง หรือตั้งค่าระบบขายยศประจำเซิร์ฟได้ตลอด 24 ชม.',
    color: '#e12d84',
    footer: 'meovv Discord Studio',
    imageUrl: BRAND_COVER_URL,
    fields: [
      { name: 'สินค้าในร้าน', value: 'คีย์ดิจิทัลพร้อมใช้และจัดเซิร์ฟเวอร์', inline: true },
      { name: 'ช่องทางชำระ', value: 'TrueMoney อั่งเปา · สลิปโอนเงิน', inline: true }
    ],
    buttons: [{ label: 'เปิดหน้าร้านค้า', action: 'link', url: `${origin}/store` }]
  };
}

// แบบสำเร็จรูปสามแบบ กดใช้ได้ทันทีแล้วแก้ต่อได้ทุกจุด
const STARTER_DRAFTS: { id: string; label: string; draft: CardDraft }[] = [
  {
    id: 'shop-open',
    label: 'ประกาศเปิดร้าน',
    draft: {
      botName: 'ทีมงานร้าน',
      channelName: 'ประกาศร้านค้า',
      title: 'ร้านเปิดแล้ว สั่งซื้อได้เลย',
      description: 'เลือกสินค้าในห้องสินค้า กดปุ่มเปิดตั๋ว แล้วทีมงานจะดูแลจนส่งมอบเรียบร้อย',
      color: '#e12d84',
      footer: 'ขอบคุณที่อุดหนุนร้านของเรา',
      imageUrl: freeImageUrl(BANNER_IMAGE_KEYS.cosmos, 1200, 400),
      fields: [
        { name: 'เวลาทำการ', value: 'ทุกวัน 09.00–23.00 น.', inline: true },
        { name: 'ช่องทางชำระ', value: 'TrueMoney อั่งเปา · สลิปโอนเงิน', inline: true }
      ],
      buttons: [{ label: 'เปิดตั๋วสั่งซื้อ', action: 'ticket', url: '', topic: 'สั่งซื้อสินค้า' }]
    }
  },
  {
    id: 'welcome',
    label: 'ต้อนรับสมาชิกใหม่',
    draft: {
      botName: 'ทีมงานเซิร์ฟ',
      channelName: 'ต้อนรับสมาชิกใหม่',
      title: 'ยินดีต้อนรับสู่เซิร์ฟของเรา',
      description: 'อ่านกฎสั้น ๆ แล้วกดยืนยันตัวตนเพื่อเข้าห้องหลัก แนะนำตัวได้ที่ห้องแนะนำตัวเลย',
      color: '#5865f2',
      footer: 'ขอให้สนุกกับการอยู่ที่นี่',
      imageUrl: freeImageUrl(BANNER_IMAGE_KEYS.aurora, 1200, 400),
      fields: [
        { name: 'เริ่มตรงไหนดี', value: 'กดปุ่มยืนยันตัวตนด้านล่าง', inline: true },
        { name: 'มีคำถาม', value: 'เปิดตั๋วถามทีมงานได้ตลอด', inline: true }
      ],
      buttons: [{ label: 'ยืนยันตัวตน', action: 'verify', url: '' }]
    }
  },
  {
    id: 'promo',
    label: 'โปรโมชันประจำสัปดาห์',
    draft: {
      botName: 'ทีมงานร้าน',
      channelName: 'โปรโมชัน',
      title: 'โปรโมชันสัปดาห์นี้',
      description: 'ใส่รายละเอียดส่วนลดและเงื่อนไขตรงนี้ หมดเขตเมื่อไรเขียนให้ชัด ลูกค้าจะได้ตัดสินใจง่าย',
      color: '#f59e0b',
      footer: 'เงื่อนไขเป็นไปตามที่ร้านกำหนด',
      imageUrl: freeImageUrl(BANNER_IMAGE_KEYS.glow, 1200, 400),
      fields: [
        { name: 'ส่วนลด', value: 'แก้ตัวเลขตรงนี้', inline: true },
        { name: 'หมดเขต', value: 'แก้วันหมดเขตตรงนี้', inline: true }
      ],
      buttons: [{ label: 'เปิดตั๋วสั่งซื้อ', action: 'ticket', url: '', topic: 'ใช้โปรโมชัน' }]
    }
  }
];

const BUTTON_ACTION_OPTIONS: { id: ButtonActionType; label: string }[] = [
  { id: 'link', label: 'ลิงก์ URL' },
  { id: 'ticket', label: 'เปิด Ticket ห้องส่วนตัว' },
  { id: 'selfrole', label: 'รับ/ถอดยศตัวเอง' },
  { id: 'verify', label: 'ยืนยันตัวตนสมาชิก' }
];

const SCHEDULE_OPTIONS: { value: string; label: string }[] = [
  { value: '6', label: 'ทุก 6 ชม.' },
  { value: '12', label: 'ทุก 12 ชม.' },
  { value: '24', label: 'ทุกวัน' },
  { value: '48', label: 'ทุก 2 วัน' },
  { value: '72', label: 'ทุก 3 วัน' },
  { value: '168', label: 'ทุกสัปดาห์' }
];

function loadInitialDraft(): CardDraft {
  const fallback = createDefaultDraft();
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      botName: String(parsed.botName ?? fallback.botName),
      channelName: String(parsed.channelName ?? fallback.channelName),
      title: String(parsed.title ?? fallback.title),
      description: String(parsed.description ?? fallback.description),
      color: String(parsed.color ?? fallback.color),
      footer: String(parsed.footer ?? fallback.footer),
      imageUrl: String(parsed.imageUrl ?? fallback.imageUrl),
      fields: Array.isArray(parsed.fields) ? parsed.fields : fallback.fields,
      buttons: Array.isArray(parsed.buttons) ? normalizeButtons(parsed.buttons) : fallback.buttons
    };
  } catch {
    return fallback;
  }
}

export function CardStudioPage() {
  const { auth, authChecked, selectedGuildId, setSelectedGuildId, openAuthModal, showToast } = useApp();
  const [confirmRequest, setConfirmRequest] = useState<AdminConfirmRequest | null>(null);

  const initial = loadInitialDraft();
  const [botName, setBotName] = useState(initial.botName);
  const [channelName, setChannelName] = useState(initial.channelName);
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [color, setColor] = useState(initial.color);
  const [footer, setFooter] = useState(initial.footer);
  const [imageUrl, setImageUrl] = useState(initial.imageUrl);
  const [fields, setFields] = useState<EmbedField[]>(initial.fields);
  const [buttons, setButtons] = useState<EmbedButton[]>(initial.buttons);

  const [savedPresets, setSavedPresets] = useState<SavedCardPreset[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(PRESETS_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  });
  const [presetName, setPresetName] = useState('');
  const [uploadingImg, setUploadingImg] = useState(false);

  const [gifs, setGifs] = useState<GifAsset[]>([]);
  const [channels, setChannels] = useState<{ id: string; name: string }[]>([]);
  const [channelsLoading, setChannelsLoading] = useState(false);
  const [channelsLoaded, setChannelsLoaded] = useState(false);
  const [guildRoles, setGuildRoles] = useState<
    { id: string; name: string; dangerous?: boolean; dangerousPermissions?: string[] }[]
  >([]);
  const [targetChannelId, setTargetChannelId] = useState('');
  const [editMessageId, setEditMessageId] = useState('');
  const [lastSentMessageId, setLastSentMessageId] = useState('');
  const [sendMode, setSendMode] = useState<'bot' | 'webhook'>('bot');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [sending, setSending] = useState(false);
  const [jsonModalOpen, setJsonModalOpen] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState('');
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [savingPreset, setSavingPreset] = useState(false);
  const cloudGuardRef = useRef(createInFlightGuard());

  const [communityModalOpen, setCommunityModalOpen] = useState(false);
  const [communityTemplates, setCommunityTemplates] = useState<CommunityTemplate[]>([]);
  const [loadingCommunity, setLoadingCommunity] = useState(false);
  const [publishTitle, setPublishTitle] = useState('');
  const [publishDesc, setPublishDesc] = useState('');
  const [publishingTemplate, setPublishingTemplate] = useState(false);

  const [schedules, setSchedules] = useState<ScheduledEmbed[]>([]);
  const [scheduleHours, setScheduleHours] = useState('24');
  const [creatingSchedule, setCreatingSchedule] = useState(false);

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
      const fresh = createDefaultDraft();
      setBotName(fresh.botName);
      setChannelName(fresh.channelName);
      setTitle(fresh.title);
      setDescription(fresh.description);
      setColor(fresh.color);
      setFooter(fresh.footer);
      setImageUrl(fresh.imageUrl);
      setFields(fresh.fields);
      setButtons(fresh.buttons);
      setSavedPresets([]);
      setWebhookUrl('');
      setEditMessageId('');
      setLastSentMessageId('');
    }
    prevAuthUidRef.current = nextUid;
  }, [auth?.authenticated, auth?.user?.id]);

  // Auto-save current card draft to localStorage
  useEffect(() => {
    try {
      const payload: CardDraft = {
        botName,
        channelName,
        title,
        description,
        color,
        footer,
        imageUrl,
        fields,
        buttons
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(payload));
    } catch {}
  }, [botName, channelName, title, description, color, footer, imageUrl, fields, buttons]);

  useEffect(() => {
    try {
      localStorage.setItem(PRESETS_KEY, JSON.stringify(savedPresets));
    } catch {}
  }, [savedPresets]);

  useEffect(() => {
    fetch('/api/assets')
      .then(r => r.json())
      .then(d => {
        if (d?.ok && Array.isArray(d.gifs)) setGifs(d.gifs);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!auth?.authenticated || !selectedGuildId) {
      setChannels([]);
      setGuildRoles([]);
      setChannelsLoading(false);
      setChannelsLoaded(false);
      return;
    }
    let active = true;
    setChannelsLoading(true);
    fetch(`/api/bot/guild-resources?guildId=${encodeURIComponent(selectedGuildId)}`, {
      credentials: 'include'
    })
      .then(r => r.json())
      .then(d => {
        if (!active) return;
        if (!d?.ok) {
          setChannels([]);
          setGuildRoles([]);
          return;
        }
        const chs = Array.isArray(d.textChannels) ? d.textChannels : [];
        const rls = Array.isArray(d.roles) ? d.roles : [];
        setChannels(chs);
        setGuildRoles(rls);
        setTargetChannelId(prev => (prev && chs.some((c: { id: string }) => c.id === prev) ? prev : chs[0]?.id || ''));
      })
      .catch(() => {
        if (active) {
          setChannels([]);
          setGuildRoles([]);
        }
      })
      .finally(() => {
        if (active) {
          setChannelsLoading(false);
          setChannelsLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [auth?.authenticated, selectedGuildId]);

  useEffect(() => {
    if (!auth?.authenticated || !selectedGuildId) {
      setSchedules([]);
      return;
    }
    let active = true;
    fetch(`/api/bot/scheduled-embeds?guildId=${encodeURIComponent(selectedGuildId)}`, {
      credentials: 'include'
    })
      .then(r => r.json())
      .then(d => {
        if (active && d?.ok && Array.isArray(d.schedules)) {
          setSchedules(d.schedules);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [auth?.authenticated, selectedGuildId]);

  const loadCommunityCardTemplates = async () => {
    setLoadingCommunity(true);
    try {
      const res = await fetch('/api/templates?kind=card', { credentials: 'include', cache: 'no-store' });
      const data = await res.json();
      if (data?.ok && Array.isArray(data.templates)) {
        setCommunityTemplates(data.templates);
      }
    } catch {}
    finally {
      setLoadingCommunity(false);
    }
  };

  const handleDeleteCardTemplate = async (tpl: CommunityTemplate) => {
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
      showToast(`ลบแบบการ์ด "${displayLegacyTestName(tpl.title)}" แล้ว`, 'success');
    } catch {
      showToast('ลบเทมเพลตไม่สำเร็จ', 'error');
    }
  };

  const handlePublishCardTemplate = async () => {
    const cleanTitle = publishTitle.trim() || title.trim();
    if (cleanTitle.length < 2) {
      showToast('ระบุชื่อเทมเพลตอย่างน้อย 2 ตัวอักษร', 'warn');
      return;
    }
    setPublishingTemplate(true);
    try {
      const res = await fetch('/api/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          kind: 'card',
          title: cleanTitle,
          description: publishDesc.trim(),
          payload: {
            accent: color,
            embeds: [{ title, description, color, imageUrl, footer, fields }],
            buttons
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'แชร์เทมเพลตการ์ดไม่สำเร็จ', 'error');
        return;
      }
      setPublishTitle('');
      setPublishDesc('');
      showToast('แชร์แบบการ์ดลงคลังชุมชนแล้ว!', 'success');
      await loadCommunityCardTemplates();
    } catch {
      showToast('แชร์เทมเพลตการ์ดไม่สำเร็จ', 'error');
    } finally {
      setPublishingTemplate(false);
    }
  };

  const handleUseCommunityCardTemplate = async (tpl: CommunityTemplate) => {
    const p = (tpl.payload || {}) as {
      accent?: string;
      embeds?: Array<{
        title?: string;
        description?: string;
        color?: string;
        imageUrl?: string;
        footer?: string;
        fields?: Array<{ name?: string; value?: string; inline?: boolean }>;
      }>;
      buttons?: unknown;
    };
    const e0 = p.embeds?.[0] || {};
    applyDraft({
      botName,
      channelName,
      title: String(e0.title || tpl.title),
      description: String(e0.description || ''),
      color: String(e0.color || p.accent || '#e12d84'),
      footer: String(e0.footer || ''),
      imageUrl: String(e0.imageUrl || ''),
      fields: Array.isArray(e0.fields)
        ? e0.fields.map(f => ({
            name: String(f.name || ''),
            value: String(f.value || ''),
            inline: Boolean(f.inline)
          }))
        : [],
      buttons: normalizeButtons(p.buttons)
    });
    setCommunityModalOpen(false);
    showToast(`โหลดแบบการ์ด "${displayLegacyTestName(tpl.title)}" แล้ว`, 'success');
    try {
      await fetch(`/api/templates/${encodeURIComponent(tpl.id)}/use`, { method: 'POST' });
    } catch {}
  };

  // ปุ่ม self-role/verify ห้ามชี้ไปยศสิทธิ์ผู้ดูแล (บอทตรวจซ้ำตอนโพสต์และตอนกด)
  const findDangerousButtonRole = () =>
    buttons.find(
      b =>
        (b.action === 'selfrole' || b.action === 'verify') &&
        b.roleId &&
        guildRoles.find(r => r.id === b.roleId)?.dangerous
    );

  const handleCreateSchedule = async () => {
    if (!auth?.authenticated || !selectedGuildId || !targetChannelId) {
      showToast('เลือกเซิร์ฟเวอร์และห้องแชทก่อนตั้งเวลาส่ง', 'warn');
      return;
    }
    if (findDangerousButtonRole()) {
      showToast('ปุ่มแจกยศชี้ไปยศสิทธิ์ผู้ดูแล ห้ามใช้เด็ดขาด กรุณาเปลี่ยนเป็นยศสมาชิกธรรมดา', 'error');
      return;
    }
    setCreatingSchedule(true);
    try {
      const res = await fetch('/api/bot/scheduled-embeds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          guildId: selectedGuildId,
          channelId: targetChannelId,
          title: title || 'ประกาศตั้งเวลา',
          embeds: [{ title, description, color, footer, imageUrl, fields }],
          buttons,
          intervalHours: Number(scheduleHours) || 24
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'ตั้งเวลาส่งไม่สำเร็จ', 'error');
        return;
      }
      if (Array.isArray(data.schedules)) setSchedules(data.schedules);
      showToast(`ตั้งเวลาส่งซ้ำทุก ${Number(scheduleHours) || 24} ชม. เรียบร้อย!`, 'success');
    } catch {
      showToast('ตั้งเวลาส่งไม่สำเร็จ', 'error');
    } finally {
      setCreatingSchedule(false);
    }
  };

  const handleDeleteSchedule = async (id: number) => {
    if (!selectedGuildId) return;
    try {
      const res = await fetch(
        `/api/bot/scheduled-embeds/${id}?guildId=${encodeURIComponent(selectedGuildId)}`,
        {
          method: 'DELETE',
          credentials: 'include'
        }
      );
      const data = await res.json();
      if (data?.ok) {
        setSchedules(Array.isArray(data.schedules) ? data.schedules : []);
        showToast('ยกเลิกการส่งตั้งเวลาแล้ว', 'info');
      }
    } catch {}
  };

  // บันทึกแบบการ์ด: ในเครื่องเสมอ ขึ้นคลาวด์เมื่อเชื่อมไว้ บอกผลทุกครั้ง
  // รหัสคงที่จากชื่อ+เนื้อหา กดซ้ำแบบเดิมไม่สร้างซ้ำ
  const handleSavePreset = async () => cloudGuardRef.current.run('card-cloud-save', async () => {
    const clean = presetName.trim() || title.trim().slice(0, 24) || 'แบบการ์ดของฉัน';
    const draftPayload: CardDraft = { botName, channelName, title, description, color, footer, imageUrl, fields, buttons };
    const draftId = stableDraftId(clean, draftPayload).replace(/^bp_/, 'draft_');
    const next: SavedCardPreset = { id: draftId, name: clean, draft: draftPayload };
    setSavedPresets(prev => [next, ...prev.filter(x => x.id !== draftId)].slice(0, 12));
    setPresetName('');
    if (!cloudUser?.uid) {
      showToast(`บันทึกแบบการ์ด "${clean}" ในเครื่องแล้ว ยังไม่ได้ขึ้นคลาวด์ กดปุ่มคลาวด์เพื่อเชื่อมก่อน`, 'info');
      return;
    }
    if (!cloudUser.emailVerified) {
      showToast(`บันทึกแบบการ์ด "${clean}" ในเครื่องแล้ว ขึ้นคลาวด์ไม่ได้ อีเมล Google ยังไม่ยืนยัน`, 'warn');
      return;
    }
    setSavingPreset(true);
    try {
      await syncEmbedDraftToCloud(cloudUser.uid, {
        id: draftId,
        title: clean,
        accent: color,
        embeds: [{ botName, channelName, title, description, color, footer, imageUrl, fields }],
        buttons: buttons.map(b => ({
          label: b.label,
          url: b.url || '',
          action: b.action || 'link',
          ...(b.roleId ? { roleId: b.roleId } : {}),
          ...(b.topic ? { topic: b.topic } : {})
        }))
      });
      showToast(`บันทึกแบบการ์ด "${clean}" ขึ้นคลาวด์แล้ว`, 'success');
    } catch (err) {
      showToast(`${cloudErrorTh(err, 'บันทึกแบบการ์ดขึ้นคลาวด์')} (เก็บไว้ในเครื่องแล้ว กดบันทึกอีกครั้งเพื่อลองใหม่)`, 'error');
    } finally {
      setSavingPreset(false);
    }
  });

  const handleLoadCloudDrafts = async () => cloudGuardRef.current.run('card-cloud-load', async () => {
    setCloudSyncing(true);
    try {
      const user = cloudUser || (await signInWithGoogleCloud(auth?.user?.id || ''));
      if (!user?.uid) throw new Error('cloud/not-signed-in');
      setCloudUser(user);
      if (!user.emailVerified) {
        const err = new Error('cloud/email-not-verified') as Error & { code?: string };
        err.code = 'cloud/email-not-verified';
        throw err;
      }
      const list = await fetchCloudEmbedDrafts(user.uid);
      if (list.length === 0) {
        showToast('เชื่อมคลาวด์แล้ว แต่ยังไม่มีแบบการ์ดบนคลาวด์ กดบันทึกแบบก่อน', 'info');
        return;
      }
      setSavedPresets(prev => {
        const byId = new Map(prev.map(item => [item.id, item]));
        for (const item of list) {
          const e0 = (item.embeds[0] || {}) as Partial<CardDraft>;
          byId.set(item.id, {
            id: item.id,
            name: item.title,
            draft: {
              botName: String(e0.botName || 'ทีมงาน meovv'),
              channelName: String(e0.channelName || 'ประกาศร้านค้า'),
              title: String(e0.title || item.title),
              description: String(e0.description || ''),
              color: String(e0.color || item.accent || '#e12d84'),
              footer: String(e0.footer || ''),
              imageUrl: String(e0.imageUrl || ''),
              fields: Array.isArray(e0.fields) ? (e0.fields as EmbedField[]) : [],
              buttons: normalizeButtons(item.buttons)
            }
          });
        }
        return [...byId.values()].slice(0, 15);
      });
      showToast(`ซิงก์แบบการ์ดจากคลาวด์ ${list.length} รายการแล้ว`, 'success');
    } catch (err) {
      showToast(`${cloudErrorTh(err, 'โหลดแบบการ์ดจากคลาวด์')} กดปุ่มคลาวด์เพื่อลองใหม่ได้เลย`, 'error');
    } finally {
      setCloudSyncing(false);
    }
  });

  const applyDraft = (d: CardDraft) => {
    setBotName(d.botName);
    setChannelName(d.channelName);
    setTitle(d.title);
    setDescription(d.description);
    setColor(d.color);
    setFooter(d.footer);
    setImageUrl(d.imageUrl);
    setFields(d.fields || []);
    setButtons(normalizeButtons(d.buttons));
  };

  const handleResetDraft = () => {
    const def = createDefaultDraft();
    applyDraft(def);
    showToast('รีเซ็ตกลับเป็นค่าตั้งต้นแล้ว', 'info');
  };

  const handleUploadImage = async (file: File | null) => {
    if (!file) return;
    setUploadingImg(true);
    const out = await uploadImageFile(file);
    setUploadingImg(false);
    if (!out.ok || !out.url) {
      showToast(out.error || 'อัปโหลดรูปไม่สำเร็จ', 'error');
      return;
    }
    setImageUrl(out.url);
    showToast('อัปโหลดรูปแบนเนอร์เรียบร้อย', 'success');
  };

  const openJsonModal = () => {
    setJsonText(
      buildDiscordCardJson(
        { botName, channelName, title, description, color, footer, imageUrl, fields, buttons },
        window.location.origin
      )
    );
    setJsonError('');
    setJsonModalOpen(true);
  };

  const handleApplyEmbedJson = () => {
    const parsed = parseDiscordEmbedJson(jsonText);
    if (!parsed.ok) {
      setJsonError(parsed.error);
      return;
    }
    const d = parsed.data;
    if (d.botName) setBotName(d.botName);
    setTitle(d.title);
    setDescription(d.description);
    setColor(d.color);
    setFooter(d.footer);
    if (d.imageUrl) setImageUrl(d.imageUrl);
    setFields(d.fields);
    const importedButtons = buttonsFromDiscordJson(jsonText);
    setButtons(importedButtons.length ? importedButtons : normalizeButtons(d.buttons));
    setJsonModalOpen(false);
    setJsonError('');
    showToast('นำเข้าข้อมูลการ์ดจาก JSON แล้ว', 'success');
  };

  const handleCopyEmbedJson = async () => {
    try {
      await navigator.clipboard.writeText(jsonText);
      showToast('คัดลอกโค้ดการ์ดแล้ว วางใช้ต่อได้เลย', 'success');
    } catch {
      showToast('คัดลอกไม่สำเร็จ', 'warn');
    }
  };

  const handleSendToDiscord = async () => {
    if (sendMode === 'webhook') {
      const trimmedUrl = webhookUrl.trim();
      if (!trimmedUrl) {
        showToast('วางลิงก์ Webhook ของ Discord ก่อนกดส่ง', 'warn');
        return;
      }
      if (!/^https:\/\/(?:ptb\.|canary\.)?discord\.com\/api\/webhooks\/\d{15,22}\/[A-Za-z0-9._-]+$/.test(trimmedUrl)) {
        showToast('ลิงก์ Webhook ไม่ถูกต้อง (ต้องขึ้นต้นด้วย https://discord.com/api/webhooks/...)', 'error');
        return;
      }
      setSending(true);
      try {
        const res = await fetch('/api/bot/send-webhook', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            webhookUrl: trimmedUrl,
            username: botName,
            embeds: [{ title, description, color, footer, imageUrl, fields }]
          }),
          signal: AbortSignal.timeout(12000)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          showToast(data?.error || 'ส่งผ่าน Webhook ไม่สำเร็จ', 'error');
        } else {
          showToast('ส่งการ์ดผ่าน Webhook เข้าห้อง Discord เรียบร้อย!', 'success');
        }
      } catch (err) {
        showToast(
          err instanceof Error && err.name === 'TimeoutError'
            ? 'การส่ง Webhook หมดเวลา กรุณาลองใหม่'
            : 'ส่งผ่าน Webhook ไม่สำเร็จ',
          'error'
        );
      } finally {
        setSending(false);
      }
      return;
    }

    if (!auth?.authenticated) {
      openAuthModal('เข้าสู่ระบบ Discord เพื่อส่งการ์ดเข้าห้องจริง');
      return;
    }
    if (!selectedGuildId || !targetChannelId) {
      showToast('เลือกเซิร์ฟเวอร์และห้องแชทก่อนส่ง', 'warn');
      return;
    }
    if (findDangerousButtonRole()) {
      showToast('ปุ่มแจกยศชี้ไปยศสิทธิ์ผู้ดูแล ห้ามใช้เด็ดขาด กรุณาเปลี่ยนเป็นยศสมาชิกธรรมดา', 'error');
      return;
    }
    setSending(true);
    try {
      const cleanEditId = editMessageId.replace(/[^0-9]/g, '').trim();
      const res = await fetch('/api/bot/send-embed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          guildId: selectedGuildId,
          channelId: targetChannelId,
          editMessageId: cleanEditId,
          embeds: [{ title, description, color, footer, imageUrl, fields }],
          buttons
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data?.error || 'ส่งการ์ดเข้าห้องไม่สำเร็จ', 'error');
      } else {
        if (data.messageId) setLastSentMessageId(String(data.messageId));
        const note = [data.droppedButtonsTh, data.imageFallbackTh].filter(Boolean).join(' ');
        showToast(
          `${data.edited
            ? `แก้ไขข้อความเดิมใน #${data.channelName || 'ห้องแชท'} เรียบร้อย!`
            : `ส่งการ์ดไปที่ #${data.channelName || 'ห้องแชท'} เรียบร้อย!`}${note ? ` ${note}` : ''}`,
          note ? 'info' : 'success'
        );
      }
    } catch {
      showToast('ส่งการ์ดไม่สำเร็จ', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 pt-5 md:pt-8 pb-28 md:pb-16 space-y-6">
      <header className="pb-5 border-b border-white/10 space-y-1.5">
        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white [text-wrap:balance]">
          แต่งการ์ดประกาศและแบนเนอร์
        </h1>
        <p className="text-sm text-zinc-300 leading-relaxed max-w-2xl">
          แก้ข้อความ สีแถบ และใส่รูปแบนเนอร์ พร้อมดูตัวอย่างแบบ Discord ทันที
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Embed Controls */}
        <div className="lg:col-span-6 space-y-5">
          {/* แบบสำเร็จรูป กดใช้เลย */}
          <div className="space-y-2 pb-4 border-b border-white/10">
            <div className="text-xs font-bold text-white">เริ่มจากแบบสำเร็จรูป</div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="เลือกแบบการ์ดสำเร็จรูป">
              {STARTER_DRAFTS.map(starter => (
                <button
                  key={starter.id}
                  type="button"
                  onClick={() => {
                    applyDraft(starter.draft);
                    showToast(`ใช้แบบ "${starter.label}" แล้ว แก้ข้อความต่อได้เลย`, 'success');
                  }}
                  className="btn-glass min-h-[40px] px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                >
                  {starter.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-zinc-400">กดแล้วตัวอย่างด้านข้างเปลี่ยนทันที</p>
          </div>

          {/* บันทึกแบบ & เมนูรองแบบเงียบ ไม่แย่งปุ่มส่ง */}
          <div className="space-y-3 pb-4 border-b border-white/10">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="text"
                autoComplete="off"
                aria-label="ชื่อแบบการ์ดที่จะบันทึก"
                value={presetName}
                onChange={e => setPresetName(e.target.value)}
                placeholder="ตั้งชื่อแบบการ์ด…"
                className="glass-input flex-1 min-w-0 rounded-full px-3.5 py-2 text-xs"
              />
              <button
                type="button"
                disabled={savingPreset}
                onClick={() => void handleSavePreset()}
                className="btn-glass min-h-[40px] px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>บันทึกแบบ</span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <button
                type="button"
                disabled={cloudSyncing}
                onClick={() => void handleLoadCloudDrafts()}
                className="inline-flex min-h-[40px] items-center gap-1 text-zinc-300 hover:text-white cursor-pointer disabled:opacity-50"
              >
                <Cloud className="w-3.5 h-3.5 text-sky-300" />
                <span>{cloudSyncing ? 'กำลังดึงการ์ดคลาวด์…' : cloudUser ? 'ดึงการ์ดคลาวด์' : 'เชื่อมคลาวด์'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCommunityModalOpen(true);
                  void loadCommunityCardTemplates();
                }}
                className="inline-flex min-h-[40px] items-center gap-1 text-zinc-300 hover:text-white cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-emerald-300" />
                <span>เทมเพลตชุมชน</span>
              </button>
              <button
                type="button"
                onClick={openJsonModal}
                className="inline-flex min-h-[40px] items-center gap-1 text-zinc-300 hover:text-white cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>JSON</span>
              </button>
              <button
                type="button"
                onClick={handleResetDraft}
                aria-label="รีเซ็ตแบบการ์ด"
                className="inline-flex min-h-[40px] items-center gap-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>รีเซ็ต</span>
              </button>
            </div>
          </div>

          {savedPresets.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-zinc-400">แบบที่บันทึกไว้:</span>
              {savedPresets.map(p => (
                <div
                  key={p.id}
                  className="inline-flex items-center rounded-full bg-white/[0.06] border border-white/15 pl-3 pr-1.5 py-1 text-[11px] gap-1.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      applyDraft(p.draft);
                      showToast(`โหลดแบบ "${displayLegacyTestName(p.name)}" แล้ว`, 'info');
                    }}
                    className="min-h-[32px] min-w-0 break-words text-left text-white font-semibold hover:underline cursor-pointer"
                  >
                    {displayLegacyTestName(p.name)}
                  </button>
                  <button
                    type="button"
                    aria-label={`ลบแบบ ${displayLegacyTestName(p.name)}`}
                    onClick={() => setSavedPresets(prev => prev.filter(x => x.id !== p.id))}
                    className="w-8 h-8 -my-1 rounded-full text-zinc-400 hover:text-rose-300 hover:bg-white/10 flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-300 mb-1.5">ชื่อผู้ส่ง (ตัวอย่าง)</label>
              <input
                type="text"
                autoComplete="off"
                aria-label="ชื่อผู้ส่ง (ตัวอย่าง)"
                value={botName}
                onChange={e => setBotName(e.target.value)}
                className="glass-input w-full rounded-full px-4 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-300 mb-1.5">สีแถบการ์ด</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="เลือกสีแถบการ์ด"
                  value={color}
                  onChange={e => setColor(e.target.value)}
                  className="w-9 h-9 rounded-full bg-transparent border border-white/15 cursor-pointer shrink-0"
                />
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="รหัสสีแถบการ์ด"
                  value={color}
                  onChange={e => setColor(e.target.value)}
                  className="glass-input flex-1 rounded-full px-4 py-2 text-xs font-mono"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs text-zinc-300 mb-1.5">หัวข้อการ์ด</label>
            <input
              type="text"
              autoComplete="off"
              aria-label="หัวข้อการ์ด"
              value={title}
              onChange={e => setTitle(e.target.value)}
              className="glass-input w-full rounded-full px-4 py-2.5 text-xs font-semibold"
            />
          </div>

          <div>
            <label className="block text-xs text-zinc-300 mb-1.5">ข้อความหลัก</label>
            <textarea
              rows={3}
              aria-label="ข้อความหลักของการ์ด"
              value={description}
              onChange={e => setDescription(e.target.value)}
              className="glass-input w-full rounded-2xl px-4 py-3 text-xs"
            />
          </div>

          {/* Fields (foldable) */}
          <details open className="fold-section space-y-2.5">
            <summary className="flex items-center text-xs font-semibold text-zinc-200 py-1">
              หัวข้อย่อยในการ์ด ({fields.length})
            </summary>
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => setFields(prev => [...prev, { name: 'หัวข้อใหม่', value: 'รายละเอียด', inline: true }])}
                className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>เพิ่มช่อง</span>
              </button>
            </div>
            {fields.map((f, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  value={f.name}
                  onChange={e =>
                    setFields(prev => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                  }
                  placeholder="ชื่อช่อง"
                  className="col-span-4 glass-input rounded-full px-3.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={f.value}
                  onChange={e =>
                    setFields(prev => prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)))
                  }
                  placeholder="รายละเอียด"
                  className="col-span-7 glass-input rounded-full px-3.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setFields(prev => prev.filter((_, i) => i !== idx))}
                  aria-label="ลบช่อง"
                  className="col-span-1 text-rose-400 hover:text-rose-300 flex justify-center cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </details>

          {/* Interactive Buttons (foldable) */}
          <details open className="fold-section space-y-2.5">
            <summary className="flex items-center text-xs font-semibold text-zinc-200 py-1">
              ปุ่มลิงก์และปุ่มโต้ตอบใต้การ์ด ({buttons.length}/5)
            </summary>
            <div className="flex items-center justify-end">
              <button
                type="button"
                disabled={buttons.length >= 5}
                onClick={() =>
                  setButtons(prev => [
                    ...prev,
                    { label: 'เปิด Ticket สอบถาม', action: 'ticket', url: '', topic: 'ติดต่อสอบถาม', roleId: '' }
                  ])
                }
                className="btn-glass px-3 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <Plus className="w-3 h-3" />
                <span>เพิ่มปุ่ม ({buttons.length}/5)</span>
              </button>
            </div>
            {buttons.map((b, idx) => (
              <div
                key={idx}
                className="p-2.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={b.label}
                    onChange={e =>
                      setButtons(prev => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                    }
                    placeholder="ข้อความบนปุ่ม"
                    className="flex-1 min-w-0 glass-input rounded-full px-3.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setButtons(prev => prev.filter((_, i) => i !== idx))}
                    aria-label="ลบปุ่ม"
                    className="text-rose-400 flex justify-center cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="ประเภทการทำงานของปุ่ม">
                  {BUTTON_ACTION_OPTIONS.map(opt => {
                    const active = (b.action || 'link') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setButtons(prev =>
                            prev.map((x, i) => (i === idx ? { ...x, action: opt.id } : x))
                          )
                        }
                        className={`rounded-full px-3 py-1.5 text-[11px] font-bold cursor-pointer transition-colors ${
                          active
                            ? 'bg-white text-zinc-950 border border-white'
                            : 'bg-white/[0.06] border border-white/12 text-zinc-200 hover:bg-white/[0.12]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {(b.action || 'link') === 'link' && (
                  <input
                    type="url"
                    value={b.url}
                    onChange={e =>
                      setButtons(prev => prev.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x)))
                    }
                    placeholder="https://discord.com/..."
                    className="glass-input w-full rounded-full px-3.5 py-1.5 text-xs font-mono"
                  />
                )}

                {b.action === 'ticket' && (
                  <input
                    type="text"
                    value={b.topic || ''}
                    onChange={e =>
                      setButtons(prev => prev.map((x, i) => (i === idx ? { ...x, topic: e.target.value } : x)))
                    }
                    placeholder="หัวข้อ Ticket เมื่อกด เช่น สั่งซื้อสินค้า / ติดต่อแอดมิน"
                    className="glass-input w-full rounded-full px-3.5 py-1.5 text-xs"
                  />
                )}

                {(b.action === 'selfrole' || b.action === 'verify') && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={b.roleId || ''}
                      onChange={e =>
                        setButtons(prev => prev.map((x, i) => (i === idx ? { ...x, roleId: e.target.value } : x)))
                      }
                      className="glass-input rounded-full px-3.5 py-1.5 text-[11px]"
                    >
                      <option value="">
                        {b.action === 'verify' ? '-- ไม่บังคับเลือกยศ (ใช้ตั้งค่าเซิร์ฟ) --' : '-- เลือกยศที่จะสลับ --'}
                      </option>
                      {guildRoles.map(r => (
                        <option key={r.id} value={r.id} disabled={Boolean(r.dangerous)}>
                          @{r.name}{r.dangerous ? ' ⛔ สิทธิ์ผู้ดูแล ห้ามแจก' : ''}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={b.roleId || ''}
                      onChange={e =>
                        setButtons(prev => prev.map((x, i) => (i === idx ? { ...x, roleId: e.target.value } : x)))
                      }
                      placeholder="หรือกรอก Role ID 15–22 หลัก"
                      className="glass-input rounded-full px-3.5 py-1.5 text-[11px] font-mono"
                    />
                  </div>
                )}
              </div>
            ))}
          </details>

          <details className="fold-section space-y-2">
            <summary className="flex items-center text-xs font-semibold text-zinc-200 py-1">
              รูปแบนเนอร์และข้อความท้ายการ์ด
            </summary>
            <div className="flex items-center justify-end">
              <label className="btn-glass min-h-[40px] px-3.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3 h-3" />
                <span>{uploadingImg ? 'กำลังอัปโหลด…' : 'อัปโหลดรูปจากเครื่อง'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  aria-label="อัปโหลดรูปแบนเนอร์จากเครื่อง"
                  className="sr-only"
                  onChange={e => {
                    handleUploadImage(e.target.files?.[0] || null);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                aria-label="ลิงก์รูปหรือ GIF"
                value={imageUrl}
                onChange={e => setImageUrl(e.target.value)}
                placeholder="URL รูปหรือ GIF…"
                className="glass-input min-w-0 rounded-full px-4 py-2 text-xs font-mono"
              />
              <input
                type="text"
                autoComplete="off"
                aria-label="ข้อความท้ายการ์ด"
                value={footer}
                onChange={e => setFooter(e.target.value)}
                placeholder="ข้อความท้ายการ์ด"
                className="glass-input min-w-0 rounded-full px-4 py-2 text-xs"
              />
            </div>
          </details>

          {/* Send via Bot or Webhook */}
          <div className="pt-4 border-t border-white/[0.08] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-white">ส่งเข้าห้อง Discord จริง</div>
              <div className="tactile-group">
                <button
                  type="button"
                  data-active={sendMode === 'bot'}
                  aria-pressed={sendMode === 'bot'}
                  onClick={() => setSendMode('bot')}
                  className="tactile-btn min-h-[40px] px-3.5 py-1 text-[11px] font-bold"
                >
                  <Bot className="w-3 h-3" />
                  <span>ผ่านบอท</span>
                </button>
                <button
                  type="button"
                  data-active={sendMode === 'webhook'}
                  aria-pressed={sendMode === 'webhook'}
                  onClick={() => setSendMode('webhook')}
                  className="tactile-btn min-h-[40px] px-3.5 py-1 text-[11px] font-bold"
                >
                  <Webhook className="w-3 h-3" />
                  <span>ผ่านลิงก์ Webhook</span>
                </button>
              </div>
            </div>

            {sendMode === 'webhook' ? (
              <input
                type="url"
                autoComplete="off"
                spellCheck={false}
                aria-label="ลิงก์ Webhook ของ Discord"
                value={webhookUrl}
                onChange={e => setWebhookUrl(e.target.value)}
                placeholder="วางลิงก์ https://discord.com/api/webhooks/…"
                className="glass-input w-full min-w-0 rounded-full px-4 py-2.5 text-xs font-mono"
              />
            ) : auth?.authenticated ? (
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    aria-label="เลือกเซิร์ฟเวอร์ที่จะส่งการ์ด"
                    value={selectedGuildId}
                    onChange={e => setSelectedGuildId(e.target.value)}
                    disabled={!authChecked}
                    className="glass-input rounded-full px-4 py-2 text-xs disabled:opacity-60"
                  >
                    {!authChecked && <option value="">กำลังโหลดเซิร์ฟเวอร์ของคุณ…</option>}
                    {(auth.managedGuilds || []).map(g => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="เลือกห้องที่จะส่งการ์ด"
                    value={targetChannelId}
                    onChange={e => {
                      setTargetChannelId(e.target.value);
                      const ch = channels.find(c => c.id === e.target.value);
                      if (ch) setChannelName(ch.name);
                    }}
                    disabled={channelsLoading}
                    aria-busy={channelsLoading}
                    className="glass-input rounded-full px-4 py-2 text-xs disabled:opacity-60"
                  >
                    {channelsLoading || (!channelsLoaded && selectedGuildId) ? (
                      <option value="">กำลังโหลดห้องแชท…</option>
                    ) : channels.length === 0 ? (
                      <option value="">ไม่พบห้องแชท (เช็กสิทธิ์บอท)</option>
                    ) : (
                      channels.map(c => (
                        <option key={c.id} value={c.id}>
                          # {c.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <input
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="รหัสข้อความเดิมที่ต้องการแก้"
                    value={editMessageId}
                    onChange={e => setEditMessageId(e.target.value)}
                    placeholder="วาง Message ID ถ้าต้องการแก้ข้อความเดิม"
                    className="glass-input flex-1 min-w-0 rounded-full px-4 py-2 text-xs font-mono"
                  />
                  {editMessageId && (
                    <button
                      type="button"
                      onClick={() => setEditMessageId('')}
                      className="btn-glass px-3 py-1.5 rounded-full text-xs text-zinc-300 cursor-pointer self-start sm:self-auto"
                    >
                      ล้าง ID
                    </button>
                  )}
                </div>

                {lastSentMessageId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-2xl bg-emerald-500/10 border border-emerald-400/25 text-[11px] text-emerald-100">
                    <span>
                      Message ID ล่าสุด: <strong className="font-mono text-white">{lastSentMessageId}</strong>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditMessageId(lastSentMessageId)}
                        className="btn-glass px-2.5 py-1 rounded-full text-[10px] font-semibold cursor-pointer"
                      >
                        แก้ไขโพสต์นี้ต่อ
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(lastSentMessageId);
                            showToast('คัดลอก Message ID แล้ว', 'success');
                          } catch {}
                        }}
                        className="btn-glass px-2.5 py-1 rounded-full text-[10px] font-semibold cursor-pointer"
                      >
                        คัดลอก ID
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            <button
              type="button"
              disabled={sending}
              aria-busy={sending}
              onClick={handleSendToDiscord}
              className="btn-glow-white w-full py-2.5 px-5 rounded-full text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {sending
                  ? 'กำลังดำเนินการ…'
                  : editMessageId.trim() && sendMode === 'bot'
                    ? 'อัปเดตข้อความการ์ดเดิมใน Discord'
                    : 'ส่งการ์ดเข้า Discord'}
              </span>
            </button>

            {sendMode === 'bot' && auth?.authenticated && selectedGuildId && (
              <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-300" />
                    <span>ตั้งเวลาส่งประกาศล่วงหน้า</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="ความถี่ในการส่งซ้ำ">
                    {SCHEDULE_OPTIONS.map(opt => {
                      const active = scheduleHours === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setScheduleHours(opt.value)}
                          className={`rounded-full px-3 py-1.5 text-[11px] font-bold cursor-pointer transition-colors ${
                            active
                              ? 'bg-white text-zinc-950 border border-white'
                              : 'bg-white/[0.06] border border-white/12 text-zinc-200 hover:bg-white/[0.12]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    disabled={creatingSchedule || !targetChannelId}
                    onClick={handleCreateSchedule}
                    className="btn-glass px-4 py-2 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {creatingSchedule ? 'กำลังบันทึก...' : 'ตั้งเวลาส่งวนซ้ำเข้าห้องนี้'}
                  </button>
                </div>

                {schedules.length > 0 && (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto pt-1">
                    {schedules.map(sc => {
                      const chName = channels.find(c => c.id === sc.channelId)?.name || sc.channelId;
                      return (
                        <div
                          key={sc.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-white truncate">{sc.title}</div>
                            <div className="text-zinc-400 font-mono truncate">
                              #{chName} · ทุก {sc.intervalHours} ชม. · รอบถัดไป{' '}
                              {new Date(sc.nextRunAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}
                            </div>
                          </div>
                          <button
                            type="button"
                            aria-label={`ยกเลิกตั้งเวลา ${sc.title}`}
                            onClick={() => setConfirmRequest({ title: 'ยกเลิกการส่งการ์ดตั้งเวลา?', description: 'การ์ดใบนี้จะไม่ถูกส่งซ้ำตามเวลาที่ตั้งไว้อีก', confirmLabel: 'ยืนยันยกเลิกตั้งเวลา', tone: 'danger', onConfirm: () => handleDeleteSchedule(sc.id) })}
                            className="text-rose-300 hover:text-rose-200 p-1 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Discord Preview + Banner & GIF Gallery */}
        <div className="lg:col-span-6 space-y-5 lg:sticky lg:top-24">
          {/* Discord Embed Preview */}
          <div className="glass-panel rounded-[26px] overflow-hidden">
            <div className="px-5 py-3 border-b border-white/[0.08] flex items-center justify-between text-xs text-zinc-400">
              <span># {channelName.trim() || 'ประกาศร้านค้า'}</span>
              <span>ตัวอย่างใน Discord</span>
            </div>
            <div className="p-5 bg-[#2b2d31]/85">
              <div className="flex items-start gap-3">
                <span className="relative w-9 h-9 rounded-full shrink-0 overflow-hidden border border-white/20 bg-gradient-to-br from-rose-500/70 to-indigo-500/70 flex items-center justify-center" aria-hidden="true">
                  <span className="text-base leading-none">🐱</span>
                  <img
                    src={BRAND_AVATAR_URL}
                    alt=""
                    onError={e => { e.currentTarget.style.display = 'none'; }}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                </span>
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex items-center gap-2 text-xs">
                    <strong className="text-white">{botName.trim() || 'ทีมงาน meovv'}</strong>
                    <span className="px-1.5 py-0.5 rounded bg-[#5865F2] text-white text-[10px] font-bold">
                      APP
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#232428] overflow-hidden flex">
                    <div className="w-1 shrink-0" style={{ backgroundColor: color }} />
                    <div className="p-3.5 space-y-2.5 flex-1 min-w-0">
                      <div className="text-sm font-bold text-white">{title.trim() || 'หัวข้อการ์ดของคุณ'}</div>
                      <p className="text-xs text-zinc-200 whitespace-pre-wrap leading-relaxed">
                        {description.trim() || 'ข้อความหลักจะแสดงตรงนี้ — พิมพ์ในฟอร์มด้านซ้ายเพื่อดูตัวอย่างสด'}
                      </p>
                      {fields.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                          {fields.map((f, i) => (
                            <div key={i}>
                              <div className="text-[11px] font-bold text-white">{f.name}</div>
                              <div className="text-[11px] text-zinc-300">{f.value}</div>
                            </div>
                          ))}
                        </div>
                      )}
                      {imageUrl ? (
                        <img
                          key={imageUrl}
                          src={imageUrl}
                          alt="ภาพประกอบการ์ดประกาศ" width={1200} height={400} decoding="async"
                          referrerPolicy="no-referrer"
                          onError={e => { e.currentTarget.style.display = 'none'; }}
                          className="img-fallback-bg w-full h-44 object-cover rounded-lg mt-2"
                        />
                      ) : (
                        <div aria-hidden="true" className="hero-cover-placeholder w-full h-24 rounded-lg mt-2 flex items-center justify-center text-3xl">
                          🐱
                        </div>
                      )}
                      {footer && <div className="text-[11px] text-zinc-400 pt-1">{footer}</div>}
                    </div>
                  </div>

                  {buttons.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      {buttons.map((b, i) => {
                        const cls =
                          b.action === 'verify'
                            ? 'bg-[#248046] text-white'
                            : b.action === 'ticket'
                              ? 'bg-[#5865F2] text-white'
                              : 'bg-[#4e5058] text-white';
                        return (
                          <span key={i} className={`px-3 py-1 rounded-md text-xs font-medium ${cls}`}>
                            {b.label}
                            {(b.action || 'link') === 'link' ? ' ↗' : ''}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Curated Banners & GIFs */}
          <div className="glass-panel rounded-[26px] p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold text-white flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-rose-400" />
                <span>แบนเนอร์และ GIF สำเร็จรูป</span>
              </h2>
              {imageUrl && (
                <a
                  href={imageUrl}
                  download
                  className="btn-glass px-3 py-1 rounded-full text-[11px] text-zinc-200 flex items-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  <span>ดาวน์โหลดรูป</span>
                </a>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {BANNER_PRESETS.map(b => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setImageUrl(b.url)}
                  className={`rounded-2xl overflow-hidden border text-left transition-transform active:scale-95 cursor-pointer ${
                    imageUrl === b.url
                      ? 'border-white shadow-[0_0_16px_rgba(255,255,255,0.22)]'
                      : 'border-white/12 opacity-80 hover:opacity-100'
                  }`}
                >
                  <img src={b.url} alt={b.label} width={1200} height={400} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.visibility = 'hidden'; }} className="img-fallback-bg w-full h-14 object-cover" />
                  <div className="px-2.5 py-1 text-[10px] font-semibold text-white bg-black/55 truncate">
                    {b.label}
                  </div>
                </button>
              ))}
              {gifs.map(g => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setImageUrl(g.rawPath)}
                  className={`rounded-2xl overflow-hidden border text-left transition-transform active:scale-95 cursor-pointer ${
                    imageUrl === g.rawPath
                      ? 'border-white shadow-[0_0_16px_rgba(255,255,255,0.22)]'
                      : 'border-white/12 opacity-80 hover:opacity-100'
                  }`}
                >
                  <img src={g.url} alt={g.label} width={512} height={512} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.visibility = 'hidden'; }} className="img-fallback-bg w-full h-14 object-cover" />
                  <div className="px-2.5 py-1 text-[10px] font-semibold text-white bg-black/55 truncate">
                    {g.label}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Discord / Discohook Embed JSON Modal */}
      {jsonModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md"
          onClick={e => {
            if (e.target === e.currentTarget) setJsonModalOpen(false);
          }}
        >
          <div className="glass-panel-elevated w-full max-w-xl rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-white">นำเข้า หรือคัดลอก Embed JSON</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  รองรับโค้ดรูปแบบ Discohook และไฟล์ JSON สำหรับส่งการ์ดเข้า Discord
                  รูปกับลิงก์ถูกเติมเป็น URL เต็มให้แล้ว ปุ่มเปิดตั๋ว ยืนยันตัวตน และรับยศใช้ custom_id ของบอท meovv
                  {imageUrl.toLowerCase().endsWith('.svg')
                    ? ' รูปปัจจุบันเป็น SVG ซึ่ง Discord อาจไม่แสดง แนะนำเปลี่ยนเป็น PNG หรือ JPG ก่อนวางใช้จริง'
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setJsonModalOpen(false)}
                aria-label="ปิดหน้าต่าง JSON"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <textarea
              rows={11}
              value={jsonText}
              onChange={e => {
                setJsonText(e.target.value);
                if (jsonError) setJsonError('');
              }}
              spellCheck={false}
              className="glass-input w-full rounded-2xl p-3.5 text-xs font-mono leading-relaxed"
            />

            {jsonError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-3.5 py-2 text-xs text-rose-200">
                {jsonError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCopyEmbedJson}
                className="btn-glass px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>คัดลอก JSON</span>
              </button>
              <button
                type="button"
                onClick={handleApplyEmbedJson}
                className="btn-glow-white px-5 py-2 rounded-full text-xs font-extrabold cursor-pointer"
              >
                นำเข้าลงการ์ด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Community Card Templates Modal */}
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
                  <span>คลังแบบการ์ดประกาศจากชุมชน</span>
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  หยิบแบบการ์ดสวยๆ ไปปรับแต่งต่อ หรือแชร์ดีไซน์ของคุณให้คนอื่นนำไปใช้
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCommunityModalOpen(false)}
                aria-label="ปิดคลังแบบการ์ดชุมชน"
                className="btn-glass w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2.5">
              <div className="text-xs font-bold text-white flex items-center gap-1.5">
                <Share2 className="w-3.5 h-3.5 text-rose-300" />
                <span>แชร์แบบการ์ดปัจจุบันให้ชุมชน</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={publishTitle}
                  onChange={e => setPublishTitle(e.target.value)}
                  placeholder="ชื่อแบบการ์ด (เว้นว่างใช้หัวข้อการ์ด)"
                  className="glass-input rounded-full px-3.5 py-2 text-xs"
                />
                <input
                  type="text"
                  value={publishDesc}
                  onChange={e => setPublishDesc(e.target.value)}
                  placeholder="คำอธิบายสั้นๆ (เช่น การ์ดยืนยันตัวตน)"
                  className="glass-input rounded-full px-3.5 py-2 text-xs"
                />
              </div>
              <button
                type="button"
                disabled={publishingTemplate}
                onClick={handlePublishCardTemplate}
                className="btn-glow-white px-5 py-2 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {publishingTemplate ? 'กำลังแชร์...' : 'แชร์การ์ดนี้ลงคลังชุมชน'}
              </button>
            </div>

            {loadingCommunity ? (
              <div className="py-10 text-center text-xs text-zinc-400">กำลังโหลดแบบการ์ดชุมชน...</div>
            ) : communityTemplates.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-400">
                ยังไม่มีแบบการ์ดในคลังชุมชน ลองแชร์แบบแรกได้เลย!
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {communityTemplates.map(tpl => {
                  const p = (tpl.payload || {}) as {
                    accent?: string;
                    embeds?: Array<{ title?: string; description?: string }>;
                  };
                  return (
                    <div
                      key={tpl.id}
                      className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: p.accent || '#e12d84' }}
                            />
                            <span className="text-xs font-bold text-white truncate">{displayLegacyTestName(tpl.title)}</span>
                          </div>
                          <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                            ใช้แล้ว {tpl.usesCount}
                          </span>
                        </div>
                        {(tpl.description || p.embeds?.[0]?.description) && (
                          <p className="text-[11px] text-zinc-300 line-clamp-2">
                            {displayLegacyTestName(tpl.description || p.embeds?.[0]?.description || '')}
                          </p>
                        )}
                        <div className="text-[10px] text-zinc-400">โดย {tpl.authorTag}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleUseCommunityCardTemplate(tpl)}
                          className="btn-glass flex-1 py-2 rounded-full text-xs font-semibold cursor-pointer"
                        >
                          โหลดแบบการ์ดนี้
                        </button>
                        {tpl.canDelete && (
                          <button
                            type="button"
                            onClick={() => setConfirmRequest({ title: `ลบแบบการ์ด "${displayLegacyTestName(tpl.title)}"?`, description: 'แบบการ์ดนี้จะหายจากคลังชุมชน คนอื่นโหลดไปใช้ต่อไม่ได้', confirmLabel: 'ยืนยันลบแบบการ์ด', tone: 'danger', onConfirm: () => handleDeleteCardTemplate(tpl) })}
                            aria-label={`ลบแบบการ์ด ${displayLegacyTestName(tpl.title)}`}
                            title="ลบแบบการ์ดนี้"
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
          </div>
        </div>
      )}
      <AdminConfirmModal request={confirmRequest} onClose={() => setConfirmRequest(null)} />
    </div>
  );
}
