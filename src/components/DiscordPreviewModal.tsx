import { useMemo, useState } from 'react';
import { X, Hash, Volume2, ShieldCheck, ArrowRight, Sparkles } from 'lucide-react';
import { CURATED_SERVER_BLUEPRINTS } from '../utils/serverDecor';
import { useApp } from '../context/AppContext';

interface DiscordPreviewModalProps {
  open: boolean;
  onClose: () => void;
  initialPresetId?: string;
}

export function DiscordPreviewModal({ open, onClose, initialPresetId }: DiscordPreviewModalProps) {
  const { navigate, showToast } = useApp();
  const [presetId, setPresetId] = useState<string>(initialPresetId || CURATED_SERVER_BLUEPRINTS[0].id);

  const activePreset = useMemo(
    () =>
      CURATED_SERVER_BLUEPRINTS.find(p => p.id === presetId) ||
      CURATED_SERVER_BLUEPRINTS[0],
    [presetId]
  );

  const [selectedCatIdx, setSelectedCatIdx] = useState(0);
  const [selectedChIdx, setSelectedChIdx] = useState(0);

  if (!open) return null;

  const cats = activePreset.blueprint.cats || [];
  const safeCat = cats[selectedCatIdx] || cats[0];
  const chs = safeCat?.chs || [];
  const safeCh = chs[selectedChIdx] || chs[0];
  const themeColor = activePreset.blueprint.themeColor || '#e12d84';

  const handleApplyTemplate = () => {
    try {
      localStorage.setItem('meovv_builder_draft_v1', JSON.stringify(activePreset.blueprint));
    } catch {}
    onClose();
    navigate('builder');
    showToast(`โหลดเทมเพลต "${activePreset.label}" เข้าสตูดิโอจัดเซิร์ฟแล้ว`, 'success');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 overflow-y-auto"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-[#0e1017] border border-white/15 shadow-[0_28px_68px_rgba(0,0,0,0.85)] w-full max-w-5xl rounded-[28px] p-4 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
          <div>
            <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-rose-300" />
              <span>ตัวอย่างโครงสร้างเซิร์ฟ</span>
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              ลองกดดูห้อง ยศ และธีมก่อนนำไปใช้งาน
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างตัวอย่าง Discord"
            className="btn-glass w-9 h-9 rounded-full flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Preset Switcher Pills */}
        <div className="relative">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 pr-10">
            {CURATED_SERVER_BLUEPRINTS.slice(0, 6).map(p => {
              const active = p.id === activePreset.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setPresetId(p.id);
                    setSelectedCatIdx(0);
                    setSelectedChIdx(0);
                  }}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-white text-zinc-950'
                      : 'bg-white/[0.06] border border-white/10 text-zinc-200 hover:bg-white/[0.12]'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 bottom-1 w-10 bg-gradient-to-l from-[#0e1017] to-transparent"
          />
        </div>

        {/* Realistic Discord Window Simulation */}
        <div className="rounded-2xl overflow-hidden border border-white/15 bg-[#1e1f22] grid grid-cols-1 md:grid-cols-12 min-h-[380px]">
          {/* Channel List Sidebar */}
          <div className="md:col-span-4 bg-[#2b2d31] p-3 space-y-3 max-h-[380px] overflow-y-auto border-b md:border-b-0 md:border-r border-black/30">
            <div className="px-2 pb-2 border-b border-white/10 flex items-center justify-between">
              <span className="text-xs font-extrabold text-white truncate">{activePreset.label}</span>
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: themeColor }}
              />
            </div>

            {cats.map((cat, ci) => (
              <div key={`${cat.name}-${ci}`} className="space-y-1">
                <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-zinc-400 truncate">
                  {cat.name}
                </div>
                <div className="space-y-0.5">
                  {cat.chs.map((ch, chi) => {
                    const isSelected = ci === selectedCatIdx && chi === selectedChIdx;
                    return (
                      <button
                        key={`${ch.name}-${chi}`}
                        type="button"
                        onClick={() => {
                          setSelectedCatIdx(ci);
                          setSelectedChIdx(chi);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-white/15 text-white font-bold'
                            : 'text-zinc-300 hover:bg-white/[0.06]'
                        }`}
                      >
                        {ch.type === 'voice' ? (
                          <Volume2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        ) : (
                          <Hash className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        )}
                        <span className="truncate">{ch.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Active Channel Stage */}
          <div className="md:col-span-5 bg-[#313338] p-4 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="pb-2.5 border-b border-white/10 flex items-center gap-2">
                {safeCh?.type === 'voice' ? (
                  <Volume2 className="w-4 h-4 text-zinc-400" />
                ) : (
                  <Hash className="w-4 h-4 text-zinc-400" />
                )}
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-white truncate">{safeCh?.name || 'ทั่วไป'}</div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {safeCh?.topic || 'ห้องพูดคุยหลักประจำเซิร์ฟเวอร์'}
                  </div>
                </div>
              </div>

              {/* Simulated Discord Bot Embed */}
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-full bg-zinc-900 border border-white/20 flex items-center justify-center text-xs font-extrabold text-white shrink-0">
                  MV
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="font-bold text-white">meovv Bot</span>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#5865F2] text-white">APP</span>
                  </div>
                  <div
                    className="rounded-xl bg-[#2b2d31] p-3.5 border-l-4 space-y-1.5"
                    style={{ borderLeftColor: themeColor }}
                  >
                    <div className="text-xs font-extrabold text-white">
                      {safeCh?.type === 'voice' ? `ห้องเสียง: ${safeCh.name}` : `ยินดีต้อนรับสู่ #${safeCh?.name || 'ทั่วไป'}`}
                    </div>
                    <p className="text-[11px] text-zinc-300 leading-relaxed">
                      {safeCh?.topic ||
                        'ระบบจัดหมวดหมู่ห้อง สิทธิ์การมองเห็น และการ์ดต้อนรับอัตโนมัติพร้อมใช้งานทันทีเมื่อนำไปติดตั้งกับเซิร์ฟของคุณ'}
                    </p>
                    <div className="pt-1 flex flex-wrap gap-1.5 text-[10px] font-semibold">
                      <span className="px-2 py-0.5 rounded bg-white/10 text-zinc-200">
                        สิทธิ์: {safeCh?.access === 'staff' ? 'เฉพาะทีมงาน' : safeCh?.access === 'public' ? 'สาธารณะ' : 'สมาชิก'}
                      </span>
                      {safeCh?.tag && (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                          ระบบอัตโนมัติ: {safeCh.tag}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="text-[11px] text-zinc-400">
              {activePreset.summary}
            </div>
          </div>

          {/* Roles Column */}
          <div className="md:col-span-3 bg-[#2b2d31] p-3 space-y-2.5 border-t md:border-t-0 md:border-l border-black/30">
            <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 px-1 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>ยศในเซิร์ฟ ({activePreset.blueprint.roles.length})</span>
            </div>
            <div className="space-y-1.5">
              {activePreset.blueprint.roles.map((r, ri) => (
                <div
                  key={`${r.name}-${ri}`}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-black/25 text-xs"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: r.color || '#94a3b8' }}
                  />
                  <span className="font-semibold truncate" style={{ color: r.color || '#e4e4e7' }}>
                    {r.name}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-xs text-zinc-400">
            ปรับแต่งชื่อห้อง สียศ และดีไซน์เพิ่มเติมได้ในหน้าสตูดิโอจัดเซิร์ฟ
          </span>
          <button
            type="button"
            onClick={handleApplyTemplate}
            className="btn-glow-white px-5 py-2.5 rounded-full text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer"
          >
            <span>นำโครงสร้างนี้ไปใช้ทันที</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
