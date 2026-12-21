import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Bot, Check, Copy, Gift, Image as ImageIcon, Layers, LayoutGrid, Lock, Smile, Sparkles } from 'lucide-react';
import type { AppRoute } from '../types';
import { CURATED_SERVER_BLUEPRINTS } from '../utils/serverDecor';
// @ts-expect-error -- lib/freeLibrary.js เป็น pure JS ฝั่งเซิร์ฟเวอร์/เทสต์ ยังไม่มี type declarations
// (แคตตาล็อกและตรรกะนับยอดใช้ตัวจริงอยู่ที่นั่น ไฟล์นี้แค่ประกาศชนิดให้ตรงกัน ดู docs/FREE-LIBRARY.md)
import * as freeLibraryJs from '../../lib/freeLibrary.js';
import { AnimatedEmoji, AnimatedEmojiCredit, ANIMATED_EMOJI_LIST, SHOP_ANIMATED_EMOJI_LIST } from './AnimatedEmoji';

interface FreeItem {
  id: string;
  kind: 'template' | 'card_pack' | 'banner_pack' | 'emoji_pack' | 'ai_trial';
  title: string;
  detail: string;
  category?: string;
  sourceId?: string;
  unlock: 'none' | 'login' | 'bot_install';
  action: 'builder' | 'studio' | 'bot' | 'copy';
  ctaLabel: string;
  upsell?: string;
}

interface UsageState {
  counts: Record<string, number>;
  seen: Record<string, string>;
}

const freeLibrary = freeLibraryJs as unknown as {
  FREE_LIBRARY_ITEMS: FreeItem[];
  CAT_EMOJI_PACK: { name: string; text: string }[];
  evaluateUnlock: (
    item: FreeItem,
    ctx: { loggedIn: boolean; botInstalled: boolean }
  ) => { unlocked: boolean; missing: string[]; label: string };
  normalizeUsageState: (raw: unknown) => UsageState;
  recordUse: (
    state: UsageState,
    input: { itemId: string; userId: string; nowMs?: number }
  ) => { state: UsageState; counted: boolean; reason: string; totalForItem: number };
};

const USAGE_KEY = 'meovv_free_library_usage_v1';
// คีย์ร่างตัวจัดเซิร์ฟตัวเดียวกับ ServerBuilderPage — กดใช้เทมเพลตแล้วเปิด builder จะเจอโครงนั้นเลย
const BUILDER_DRAFT_KEY = 'meovv_builder_draft_v1';

const KIND_META: Record<FreeItem['kind'], { label: string; icon: typeof Gift }> = {
  template: { label: 'เทมเพลตเซิร์ฟเวอร์ฟรี', icon: LayoutGrid },
  card_pack: { label: 'แพ็กการ์ดตัวอย่างฟรี', icon: Layers },
  banner_pack: { label: 'แบนเนอร์ตัวอย่างฟรี', icon: ImageIcon },
  emoji_pack: { label: 'อีโมจิแมวของเรา', icon: Smile },
  ai_trial: { label: 'โควตา AI ฟรี', icon: Sparkles }
};

function loadUsage(): UsageState {
  try {
    return freeLibrary.normalizeUsageState(JSON.parse(localStorage.getItem(USAGE_KEY) || 'null'));
  } catch {
    return { counts: {}, seen: {} };
  }
}

/**
 * คลังของฟรีบนหน้าแรก — ดึงคนด้วยของต้นฉบับที่ใช้ได้จริงทันที (เทมเพลตเซิร์ฟ 10 แบบ
 * จากตัวจัดเซิร์ฟจริง การ์ด/แบนเนอร์ตัวอย่าง อีโมจิแมว โควตา AI ฟรี)
 * ปลดล็อกด้วยล็อกอิน/ติดตั้งบอทเท่านั้น ไม่มีการแลกปั่นสมาชิก
 *
 * ยอดใช้ตอนนี้เก็บใน localStorage ของเครื่องนี้เท่านั้น (กันนับซ้ำรายผู้ใช้ต่อวัน
 * ด้วยตรรกะเดียวกับ lib/freeLibrary.js) และป้ายใน UI บอกตรง ๆ ว่าเป็นยอดในเครื่อง
 * จนกว่า backend จะนับรวมทุกผู้ใช้ — ห้ามโชว์เป็นยอดรวมปลอม
 */
export function FreeLibrary({
  loggedIn,
  botInstalled,
  userId,
  onNavigate,
  onRequireLogin,
  showToast
}: {
  loggedIn: boolean;
  botInstalled: boolean;
  userId: string | null;
  onNavigate: (route: AppRoute) => void;
  onRequireLogin: () => void;
  showToast: (message: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [usage, setUsage] = useState<UsageState>(() => loadUsage());
  const [kindFilter, setKindFilter] = useState<'all' | FreeItem['kind']>('all');
  const [copiedId, setCopiedId] = useState('');
  const [serverCounts, setServerCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    fetch('/api/free-library/usage').then(r => r.json()).then(data => {
      const counts: Record<string, number> = {};
      for (const item of data.items || []) counts[item.itemId] = item.uses;
      setServerCounts(counts);
    }).catch(() => {});
  }, []);

  const items = useMemo(
    () => freeLibrary.FREE_LIBRARY_ITEMS.filter(item => kindFilter === 'all' || item.kind === kindFilter),
    [kindFilter]
  );
  const totalServerUses = useMemo(() => Object.values(serverCounts).reduce((sum, n) => sum + n, 0), [serverCounts]);
  const totalLocalUses = useMemo(
    () => Object.values(usage.counts).reduce((sum, n) => sum + n, 0),
    [usage]
  );

  const countUse = (item: FreeItem) => {
    // ยังไม่ล็อกอินใช้รหัสประจำเครื่องนี้แทน เพื่อกันนับซ้ำรายวันในเครื่องเดียวกัน
    const result = freeLibrary.recordUse(usage, {
      itemId: item.id,
      userId: userId || 'guest-this-device'
    });
    setUsage(result.state);
    try {
      localStorage.setItem(USAGE_KEY, JSON.stringify(result.state));
    } catch {
      // localStorage เต็ม/ถูกปิด — ของฟรียังใช้ได้ต่อ แค่ยอดในเครื่องไม่ถูกบันทึก
    }
  };

  const handleUse = async (item: FreeItem) => {
    const unlock = freeLibrary.evaluateUnlock(item, { loggedIn, botInstalled });
    if (!unlock.unlocked) {
      if (unlock.missing.includes('login')) {
        showToast('ล็อกอิน Discord ก่อน แล้วกลับมากดใช้ของฟรีชิ้นนี้ได้เลย', 'info');
        onRequireLogin();
        return;
      }
      if (unlock.missing.includes('bot_install')) {
        showToast('ติดตั้งบอทเข้าเซิร์ฟของคุณก่อน โควตา AI ฟรีจะเปิดให้อัตโนมัติ', 'info');
        onNavigate('invite');
        return;
      }
    }

    countUse(item);
    try {
      let deviceId = localStorage.getItem('meovv_device_id') || '';
      if (!deviceId) { deviceId = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('meovv_device_id', deviceId); }
      fetch('/api/free-library/use', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itemId: item.id, deviceId }) })
        .then(r => r.json()).then(data => {
          const counts: Record<string, number> = {};
          for (const row of data.summary || []) counts[row.itemId] = row.uses;
          if (Object.keys(counts).length) setServerCounts(counts);
        }).catch(() => {});
    } catch {}

    if (item.action === 'copy') {
      const text = freeLibrary.CAT_EMOJI_PACK.map(e => e.text).join('\n');
      try {
        await navigator.clipboard.writeText(text);
        setCopiedId(item.id);
        showToast('ก๊อปชุดอีโมจิแมวแล้ว วางใน Discord ได้เลย', 'success');
        window.setTimeout(() => setCopiedId(''), 2000);
      } catch {
        showToast('ก๊อปอัตโนมัติไม่สำเร็จ ลองกดค้างเพื่อคัดลอกข้อความแทน', 'error');
      }
      return;
    }

    if (item.action === 'builder' && item.sourceId) {
      const preset = CURATED_SERVER_BLUEPRINTS.find(p => p.id === item.sourceId);
      if (preset) {
        try {
          localStorage.setItem(BUILDER_DRAFT_KEY, JSON.stringify(preset.blueprint));
        } catch {
          // เขียนร่างไม่ได้ก็ยังพาไปหน้า builder ให้เลือกเทมเพลตเองได้
        }
        showToast(`โหลดเทมเพลต "${preset.label}" เข้าตัวจัดเซิร์ฟแล้ว`, 'success');
      }
      onNavigate('builder');
      return;
    }

    onNavigate(item.action === 'bot' ? 'bot' : 'studio');
  };

  return (
    <section aria-label="คลังของฟรี" className="py-7 border-t border-white/10 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1.5">
          <h2 className="text-xl font-extrabold text-white inline-flex items-center gap-2">
            <Gift className="w-5 h-5 text-pink-300" />
            คลังของฟรี กดใช้ได้เลย
          </h2>
          <p className="text-sm text-zinc-300 leading-relaxed max-w-2xl">
            เทมเพลตเซิร์ฟ การ์ด แบนเนอร์ อีโมจิแมว และโควตา AI ฟรี ใช้ได้ทันที บางชิ้นแค่ล็อกอินหรือติดตั้งบอทก่อน
          </p>
        </div>
        <div className="text-xs text-zinc-300 shrink-0 sm:text-right">
          {(totalServerUses || totalLocalUses) > 0 ? (
            <>
              <div className="text-lg font-extrabold font-mono tabular-nums text-white">{(totalServerUses || totalLocalUses).toLocaleString('th-TH')}</div>
              <div>ครั้งที่มีคนใช้ของฟรี</div>
            </>
          ) : (
            <>
              <div className="text-lg font-extrabold font-mono tabular-nums text-white">{freeLibrary.FREE_LIBRARY_ITEMS.length}</div>
              <div>รายการฟรี</div>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setKindFilter('all')}
          data-active={kindFilter === 'all'}
          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
            kindFilter === 'all'
              ? 'bg-white text-zinc-950'
              : 'bg-white/[0.05] text-zinc-300 hover:bg-white/10'
          }`}
        >
          ทั้งหมด ({freeLibrary.FREE_LIBRARY_ITEMS.length})
        </button>
        {(Object.keys(KIND_META) as FreeItem['kind'][]).map(kind => {
          const count = freeLibrary.FREE_LIBRARY_ITEMS.filter(item => item.kind === kind).length;
          return (
            <button
              key={kind}
              type="button"
              onClick={() => setKindFilter(kind)}
              data-active={kindFilter === kind}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                kindFilter === kind
                  ? 'bg-white text-zinc-950'
                  : 'bg-white/[0.05] text-zinc-300 hover:bg-white/10'
              }`}
            >
              {KIND_META[kind].label} ({count})
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map(item => {
          const unlock = freeLibrary.evaluateUnlock(item, { loggedIn, botInstalled });
          const Icon = KIND_META[item.kind].icon;
          const localUses = usage.counts[item.id] || 0;
          return (
            <article
              key={item.id}
              className="rounded-2xl bg-white/[0.025] border border-white/10 p-4 flex flex-col gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-pink-200">
                  <Icon className="w-3.5 h-3.5" />
                  {KIND_META[item.kind].label}
                </span>
                <span className="text-xs font-mono text-zinc-400">
                  {localUses > 0 ? `ใช้แล้ว ${localUses} วัน` : 'ฟรี'}
                </span>
              </div>
              <h3 className="text-sm font-bold text-white leading-snug">{item.title}</h3>
              <p className="text-[13px] text-zinc-300 leading-relaxed flex-1">{item.detail}</p>
              {item.upsell && <p className="text-xs text-amber-200/90 leading-relaxed">{item.upsell}</p>}
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
                <span className="inline-flex items-center gap-1 text-xs text-zinc-300">
                  {unlock.unlocked ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-300" />
                      {unlock.label}
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 text-amber-300" />
                      {unlock.label}
                    </>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => handleUse(item)}
                  className="btn-glass px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {item.action === 'copy' ? (
                    copiedId === item.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />
                  ) : item.unlock === 'bot_install' && !unlock.unlocked ? (
                    <Bot className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowRight className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedId === item.id ? 'ก๊อปแล้ว' : item.ctaLabel}</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {(kindFilter === 'all' || kindFilter === 'emoji_pack') && (
        <div className="rounded-2xl bg-white/[0.025] border border-white/10 p-4">
          <h3 className="text-sm font-bold text-white">อิโมจิเคลื่อนไหวแนวร้านค้า {ANIMATED_EMOJI_LIST.length} ตัว ใช้ได้เลย</h3>
          <p className="mt-1 text-[13px] text-zinc-300 leading-relaxed">
            ชุดนี้ขยับจริงทุกตัว โหลดจากต้นทางของ Google โดยตรง เป็นอิโมจิทั่วไปอย่างมงกุฎ เหรียญ ตะกร้า และของขวัญ
            ไม่ใช้โลโก้แบรนด์หรือตัวละครมีลิขสิทธิ์ อัปโหลดเข้า Discord ได้ {SHOP_ANIMATED_EMOJI_LIST.length} ตัว
            คือตัวที่ไฟล์ไม่เกินเพดานของ Discord บอทอัปโหลดให้เองตอนตั้งค่าทั้งหมด ชื่อขึ้นต้น meovv_
            ตัวที่ติดป้ายเว็บและรูปย่อคือไฟล์ใหญ่เกินเพดานทั้งสองรูปแบบ ใช้แสดงบนเว็บและรูปย่อแผงแทน
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {ANIMATED_EMOJI_LIST.map((entry) => (
              <span
                key={entry.id}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.05] px-2.5 py-1 text-xs text-zinc-200"
                title={entry.use}
              >
                <AnimatedEmoji id={entry.id} size={24} />
                {entry.label}
                <span className="text-[10px] text-zinc-400">
                  {entry.guildUpload ? `อัปโหลด Discord ได้ meovv_${entry.id}` : 'เว็บและรูปย่อ'}
                </span>
              </span>
            ))}
          </div>
          <AnimatedEmojiCredit className="mt-3" />
        </div>
      )}
    </section>
  );
}
