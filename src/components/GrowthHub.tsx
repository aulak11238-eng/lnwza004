import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BadgeCheck, Bot, CheckCircle2, Clock3, Copy, HelpCircle, Link2, Play, ShieldCheck, Sparkles, Star, Store, Timer } from 'lucide-react';

/** เริ่มร้านใน 3 นาที ตัวเลขจริง และถามซัพพอร์ต */

interface TemplateItem {
  id: string;
  label?: string;
  nameTh?: string;
  taglineTh?: string;
  estimatedSetupMinutes?: number;
  setupChecklist?: { labelTh?: string; label?: string; title?: string; minutes?: number }[];
  name?: string;
  title?: string;
  description?: string;
  setupMinutes?: number;
  categories?: { name: string; channels?: (string | { name: string })[] }[];
  roles?: (string | { name: string })[];
  checklist?: (string | { label?: string; labelTh?: string; title?: string; minutes?: number })[];
}

interface ProofStat { key: string; label?: string; labelTh?: string; value: number | string; display?: string | null; show?: boolean }
interface ProofData {
  stats?: ProofStat[];
  headline?: ProofStat[];
  pricingNoteTh?: string;
  freeNoteTh?: string;
}

const FALLBACK_TEMPLATES: TemplateItem[] = [
  { id: 'shop', label: 'ร้านค้าพร้อมขาย', description: 'ห้องสินค้า เปิดตั๋วซื้อของ รีวิว และแจ้งชำระเงิน', setupMinutes: 3 },
  { id: 'community', label: 'คอมมูนิตี้คาเฟ่', description: 'แนะนำตัว กฎ กิจกรรม และโต๊ะเสียงนั่งชิล', setupMinutes: 3 },
  { id: 'clan', label: 'แคลนเกม', description: 'หาตี้ ตารางซ้อม ผลแข่ง และห้องเสียงทีม', setupMinutes: 3 },
  { id: 'fandom', label: 'แฟนด้อมไทยต้นฉบับ', description: 'ห้องผลงานต้นฉบับ กิจกรรม และพื้นที่พูดคุยปลอดภัย', setupMinutes: 3 },
  { id: 'studio', label: 'สตูดิโอ / ฟรีแลนซ์', description: 'รับงาน ใบเสนอราคา ส่งงาน และซัพพอร์ตลูกค้า', setupMinutes: 3 },
  { id: 'cafe', label: 'คาเฟ่ / ร้านอาหาร', description: 'เมนู โปรโมชัน จองโต๊ะ และรีวิวลูกค้า', setupMinutes: 3 }
];

function channelName(c: string | { name: string }) { return typeof c === 'string' ? c : c.name; }
function roleName(r: string | { name: string }) { return typeof r === 'string' ? r : r.name; }

export function GrowthHub({ onTryBuilder, onInviteBot, showToast }: {
  onTryBuilder: () => void;
  onInviteBot: () => void;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [templates, setTemplates] = useState<TemplateItem[]>(FALLBACK_TEMPLATES);
  const [selectedId, setSelectedId] = useState('shop');
  const [sentence, setSentence] = useState('');
  const [blueprint, setBlueprint] = useState<TemplateItem | null>(null);
  const [demoStep, setDemoStep] = useState(0);
  const [demoName, setDemoName] = useState('ร้านน้องเมี้ยว');
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [proof, setProof] = useState<ProofData | null>(null);
  const [question, setQuestion] = useState('');
  const [support, setSupport] = useState<null | {
    answer?: string; confidence?: number; handoff?: boolean;
    citations?: { title?: string; sourceType?: string; url?: string }[];
    messageTh?: string;
  }>(null);
  const [asking, setAsking] = useState(false);
  const [building, setBuilding] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/onboarding/templates').then(r => r.json()).then(d => {
      if (!alive) return;
      const list = d?.templates || d?.items;
      if (Array.isArray(list) && list.length) setTemplates(list);
    }).catch(() => {});
    fetch('/api/proof').then(r => r.json()).then(d => {
      if (alive && d?.ok) setProof(d.proof || d);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!startedAt || demoStep >= 3) return;
    const t = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 500);
    return () => window.clearInterval(t);
  }, [startedAt, demoStep]);

  const selected = useMemo(
    () => blueprint || templates.find(t => t.id === selectedId) || templates[0],
    [blueprint, templates, selectedId]
  );
  const proofStats = (proof?.headline || proof?.stats || []).filter(s => s.show !== false && Number(s.value) > 0);

  const startDemo = () => {
    setDemoStep(1);
    setStartedAt(Date.now());
    setElapsed(0);
  };

  const buildFromSentence = async () => {
    const text = sentence.trim();
    if (!text) { showToast('พิมพ์ประโยคเดียว เช่น ทำเซิร์ฟร้านขายของมีห้องรีวิว', 'info'); return; }
    setBuilding(true);
    try {
      const res = await fetch('/api/onboarding/blueprint', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sentence: text })
      });
      const d = await res.json();
      if (!res.ok || !d?.ok) throw new Error(d?.error || 'สร้างโครงไม่สำเร็จ');
      setBlueprint(d.blueprint || d.template || d);
      setDemoStep(2);
      if (!startedAt) { setStartedAt(Date.now()); setElapsed(0); }
      showToast('สร้างโครงจากประโยคเดียวแล้ว ดูตัวอย่างได้เลย', 'success');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'สร้างโครงไม่สำเร็จ', 'error');
    } finally { setBuilding(false); }
  };

  const [supportError, setSupportError] = useState('');
  const askSupport = async (preset?: string) => {
    const q = (preset ?? question).trim();
    if (!q || asking) return;
    if (preset) setQuestion(preset);
    setAsking(true);
    setSupport(null);
    setSupportError('');
    try {
      const res = await fetch('/api/ai-support/ask', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
        signal: AbortSignal.timeout(20000)
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.ok) throw new Error(d?.error || 'ถามไม่สำเร็จ ลองกดถามอีกครั้ง');
      setSupport(d.result || d);
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
      setSupportError(timedOut
        ? 'รอคำตอบนานเกินไป ลองกดถามอีกครั้ง หรือกดปุ่มคำถามพื้นฐานด้านบนได้เลย'
        : e instanceof Error ? e.message : 'ถามไม่สำเร็จ ลองกดถามอีกครั้ง');
    } finally { setAsking(false); }
  };

  const copyShare = async () => {
    const url = `${window.location.origin}/store`;
    try { await navigator.clipboard.writeText(url); showToast('คัดลอกลิงก์ร้านแล้ว', 'success'); }
    catch { showToast(url, 'info'); }
  };

  return (
    <section aria-label="เริ่มใช้งานใน 3 นาที" className="py-7 border-t border-white/10 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <h2 className="text-xl sm:text-2xl font-extrabold text-white flex items-center gap-2">
            <Timer className="w-5 h-5 text-pink-300 shrink-0" />
            <span>ลองจัดร้านและเซิร์ฟใน 3 นาที</span>
          </h2>
          <p className="text-sm text-zinc-300 leading-relaxed max-w-2xl">
            เลือกแบบสำเร็จรูปหรือพิมพ์บอกประโยคเดียว ลองดูตัวอย่างได้ทันทีไม่ต้องล็อกอิน Free ฿0 · Pro ฿149/30 วัน · Studio ฿399/30 วัน
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-200">
          <BadgeCheck className="w-4 h-4" /> ไม่ขอสิทธิ์ผู้ดูแลสูงสุด
        </span>
      </div>

      {proofStats.length > 0 && (
        <div className="flex flex-wrap gap-x-8 gap-y-3 border-y border-white/10 py-3.5" aria-label="ตัวเลขจริงจากระบบ">
          {proofStats.map(s => (
            <div key={s.key}>
              <div className="text-xl font-extrabold font-mono tabular-nums text-white">
                {s.display || (typeof s.value === 'number' ? s.value.toLocaleString('th-TH') : s.value)}
              </div>
              <div className="text-xs text-zinc-300">{s.labelTh || s.label}</div>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className="space-y-5 min-w-0">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" role="listbox" aria-label="แบบสำเร็จรูป">
            {templates.map(t => (
              <button
                key={t.id} type="button" role="option" aria-selected={selectedId === t.id && !blueprint}
                onClick={() => { setSelectedId(t.id); setBlueprint(null); if (demoStep === 0) startDemo(); else setDemoStep(Math.max(demoStep, 1)); }}
                className={`text-left rounded-xl border p-3 cursor-pointer transition-colors ${selectedId === t.id && !blueprint ? 'border-pink-400/50 bg-pink-500/10' : 'border-white/10 bg-white/[0.02] hover:border-white/25'}`}
              >
                <div className="text-xs font-bold text-white">{t.nameTh || t.label || t.name || t.title || t.id}</div>
                <div className="text-xs text-zinc-300 mt-1 leading-snug">{t.taglineTh || t.description || ''}</div>
                <div className="text-xs text-zinc-400 mt-1.5 inline-flex items-center gap-1">
                  <Clock3 className="w-3 h-3" /> ~{t.estimatedSetupMinutes || t.setupMinutes || 3} นาที
                </div>
              </button>
            ))}
          </div>

          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
            <label htmlFor="growth-sentence" className="text-xs font-bold text-white flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-300" /> หรือพิมพ์ประโยคเดียว
            </label>
            <div className="flex gap-2">
              <input
                id="growth-sentence" value={sentence} onChange={e => setSentence(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') void buildFromSentence(); }}
                placeholder="เช่น ร้านขายของ มีห้องสินค้าและตั๋ว"
                className="flex-1 min-w-0 rounded-xl bg-white/[0.04] border border-white/12 px-3 py-2 text-sm text-white placeholder:text-zinc-400 outline-none focus:border-pink-400/50"
              />
              <button type="button" onClick={() => void buildFromSentence()} disabled={building}
                className="btn-glass px-4 py-2 rounded-xl text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50">
                {building ? 'กำลังจัด…' : 'สร้างโครง'}
              </button>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <HelpCircle className="w-4 h-4 text-sky-300" /> ถามผู้ช่วยตอบคำถามของร้าน
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['จ่ายเงินช่องทางไหนได้บ้าง', 'คืนเงินได้ไหม', 'วิธีสั่งซื้อ', 'ราคาแพ็กเท่าไหร่'].map(label => (
                <button
                  key={label} type="button" disabled={asking}
                  onClick={() => void askSupport(label)}
                  className="rounded-full border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-zinc-200 cursor-pointer hover:border-sky-400/50 hover:text-white disabled:opacity-50"
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                value={question} onChange={e => setQuestion(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') void askSupport(); }}
                placeholder="เช่น จ่ายเงินช่องทางไหนได้บ้าง"
                aria-label="คำถามถึงผู้ช่วยตอบคำถามของร้าน"
                className="flex-1 min-w-0 rounded-xl bg-white/[0.04] border border-white/12 px-3 py-2 text-sm text-white placeholder:text-zinc-400 outline-none focus:border-sky-400/50"
              />
              <button type="button" onClick={() => void askSupport()} disabled={asking}
                className="btn-glass px-4 py-2 rounded-xl text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50">
                {asking ? 'กำลังตอบ…' : 'ถาม'}
              </button>
            </div>
            {supportError && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-rose-200" role="alert">
                <span>{supportError}</span>
                <button
                  type="button" disabled={asking} onClick={() => void askSupport()}
                  className="rounded-full border border-rose-300/40 px-3 py-1 font-bold cursor-pointer hover:bg-rose-400/10 disabled:opacity-50"
                >
                  ลองถามใหม่
                </button>
              </div>
            )}
            {support && (
              <div className="text-xs leading-relaxed text-zinc-200 space-y-1.5" role="status">
                <p className="whitespace-pre-line">{support.answer || support.messageTh || 'ส่งต่อให้ทีมงานช่วยตอบแล้ว'}</p>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {typeof support.confidence === 'number' && support.confidence > 0 && !support.handoff && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-white/15 px-2 py-0.5">
                      <Star className="w-3 h-3 text-amber-300" /> ตรงคำถาม {Math.round(support.confidence * 100)}%
                    </span>
                  )}
                  {support.handoff && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 text-amber-200 px-2 py-0.5">
                      <ShieldCheck className="w-3 h-3" /> ส่งต่อทีมงานตรวจเคสนี้
                    </span>
                  )}
                  {(support.citations || []).map((c, i) => (
                    <span key={i} className="text-zinc-400">แหล่ง: {c.title || c.sourceType || 'ข้อมูลร้าน'}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#12121a] p-4 space-y-4 min-w-0" aria-label="ตัวอย่างสด">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-bold text-white inline-flex items-center gap-2">
              <Play className="w-4 h-4 text-pink-300" /> ตัวอย่างสด ไม่ต้องล็อกอิน
            </div>
            <div className="text-xs font-mono tabular-nums text-zinc-300">
              {demoStep === 0 ? 'ยังไม่เริ่ม' : `ใช้เวลา ${elapsed} วิ · ขั้น ${Math.min(demoStep, 3)}/3`}
            </div>
          </div>

          <div className="flex gap-1.5" aria-hidden="true">
            {[1, 2, 3].map(n => (
              <div key={n} className={`h-1.5 flex-1 rounded-full ${demoStep >= n ? 'bg-rose-400' : 'bg-white/10'}`} />
            ))}
          </div>

          {demoStep === 0 ? (
            <button type="button" onClick={startDemo}
              className="w-full rounded-2xl border border-rose-400/40 bg-rose-400/10 py-6 text-sm font-extrabold text-white cursor-pointer hover:bg-rose-400/15">
              เริ่มจับเวลา 3 นาที
            </button>
          ) : (
            <>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-zinc-400">ชื่อร้าน / เซิร์ฟเวอร์</span>
                <input value={demoName} onChange={e => setDemoName(e.target.value)}
                  className="w-full rounded-xl bg-black/30 border border-white/10 px-3 py-2 text-sm font-bold text-white outline-none focus:border-rose-400/50" />
              </label>
              <div className="rounded-2xl bg-[#1e1f22]/80 border border-white/10 p-3 space-y-3 max-h-72 overflow-auto">
                <div className="text-sm font-extrabold text-white flex items-center gap-2">
                  <Store className="w-4 h-4 text-rose-300" /> {demoName || 'ร้านของฉัน'}
                  <span className="text-[10px] font-bold text-zinc-400">{selected?.nameTh || selected?.label || selected?.name || selected?.title || ''}</span>
                </div>
                {(selected?.categories || []).map((cat, i) => (
                  <div key={i}>
                    <div className="text-[10px] font-extrabold tracking-wide text-zinc-500 uppercase">{cat.name}</div>
                    <div className="mt-1 space-y-0.5">
                      {(cat.channels || []).map((c, j) => (
                        <div key={j} className="text-xs text-zinc-300"># {channelName(c)}</div>
                      ))}
                    </div>
                  </div>
                ))}
                {!(selected?.categories?.length) && (
                  <p className="text-xs text-zinc-400">เลือกแบบสำเร็จรูปหรือพิมพ์ประโยคเดียว โครงห้องและยศจะแสดงตรงนี้ทันที</p>
                )}
                {!!selected?.roles?.length && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {selected.roles.map((r, i) => (
                      <span key={i} className="text-[10px] font-bold rounded-full border border-white/15 px-2 py-0.5 text-zinc-200">{roleName(r)}</span>
                    ))}
                  </div>
                )}
              </div>
              {!!(selected?.setupChecklist || selected?.checklist)?.length && (
                <ul className="space-y-1 text-xs text-zinc-300">
                  {(selected.setupChecklist || selected.checklist || []).slice(0, 5).map((item, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0 mt-0.5" />
                      <span>{typeof item === 'string' ? item : item.labelTh || item.label || item.title || ''}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                {demoStep < 3 ? (
                  <button type="button" onClick={() => setDemoStep(3)}
                    className="btn-glass px-4 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                    ดูแล้ว พร้อมใช้จริง <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <>
                    <button type="button" onClick={onInviteBot}
                      className="px-4 py-2 rounded-full text-xs font-extrabold bg-[#5865F2] text-white inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#4752c4]">
                      <Bot className="w-4 h-4" /> เชิญบอทเข้าเซิร์ฟ
                    </button>
                    <button type="button" onClick={onTryBuilder}
                      className="btn-glass px-4 py-2 rounded-full text-xs font-bold cursor-pointer">แก้โครงต่อในตัวสร้าง</button>
                    <button type="button" onClick={() => void copyShare()}
                      className="btn-glass px-4 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                      <Copy className="w-3.5 h-3.5" /> แชร์ลิงก์ร้าน
                    </button>
                  </>
                )}
                <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
                  <Link2 className="w-3 h-3" /> หน้าร้านสาธารณะแชร์ลิงก์ได้
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
