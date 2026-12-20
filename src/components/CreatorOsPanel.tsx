import { useEffect, useState } from 'react';
import { AlertTriangle, Check, ClipboardCheck, Copy, Gift, LayoutGrid, Lock, ShieldCheck, Wallet } from 'lucide-react';

// Creator OS รอบสี่ ส่วน C — แผงเทมเพลตแฟนด้อมไทยต้นฉบับ (T-pop / GL / BL)
// ห้องฝากผลงานอนุมัติ, payout ค้างจ่าย/อนุมัติ (ไม่โอนเงินจริงในระบบ)
// และ Giveaway Compliance Kit (เช็กลิสต์เตือน ไม่ใช่คำปรึกษากฎหมาย)
// ตรรกะจริงอยู่ฝั่งเซิร์ฟเวอร์ lib/creatorOs.js ไฟล์นี้เรียก /api/creator-os/* เท่านั้น
// การ mount: วาง <CreatorOsPanel loggedIn onRequireLogin showToast /> ในหน้าที่ต้องการ
// (ยังไม่ผูกเข้าหน้าใหญ่เพื่อเลี่ยงชนงาน worker อื่น — ดู docs/CREATOR-OS.md)

interface TemplateSummary {
  id: string;
  category: string;
  titleTh: string;
  descriptionTh: string;
  channelCount: number;
  ipNoticeTh: string;
}

interface Submission {
  id: string;
  title: string;
  description: string;
  category: string;
  creditLine: string;
  status: string;
}

interface ComplianceCheck {
  code: string;
  severity: 'block' | 'warn' | 'info';
  labelTh: string;
  fixTh: string;
}

interface PayoutSummary {
  pendingHoldThb: number;
  netAvailableThb: number;
  reservedThb: number;
  paidManualThb: number;
  debtThb: number;
  canRequest: boolean;
  noteTh: string;
}

const CATEGORIES = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'tpop', label: 'T-pop ไทย' },
  { id: 'gl', label: 'GL ไทย' },
  { id: 'bl', label: 'BL ไทย' },
  { id: 'fanwork', label: 'งานแฟนเมด' }
];

const ATTESTATIONS = [
  { id: 'ownWork', labelTh: 'เป็นผลงานของตัวเอง หรือมีสิทธิ์เผยแพร่เป็นลายลักษณ์อักษร' },
  { id: 'noArtistImage', labelTh: 'ไม่มีภาพ/ชื่อ/โลโก้ศิลปินหรือค่ายที่ไม่มีสิทธิ์ใช้' },
  { id: 'noKpopIp', labelTh: 'ไม่ใช่ผลงานสาย K-pop และไม่ใช้ IP ของผู้อื่นโดยไม่มีสิทธิ์' },
  { id: 'creditComplete', labelTh: 'ระบุเครดิตและเงื่อนไขการใช้ต่อครบถ้วน' },
  { id: 'noPersonalData', labelTh: 'ไม่มีข้อมูลส่วนตัวของผู้อื่นในผลงาน' }
];

type Tab = 'templates' | 'submissions' | 'compliance' | 'payout';

export function CreatorOsPanel({
  loggedIn,
  onRequireLogin,
  showToast
}: {
  loggedIn: boolean;
  onRequireLogin?: () => void;
  showToast?: (message: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [tab, setTab] = useState<Tab>('templates');
  const [category, setCategory] = useState('all');
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [fandomName, setFandomName] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [workTitle, setWorkTitle] = useState('');
  const [workCategory, setWorkCategory] = useState('tpop');
  const [attested, setAttested] = useState<Record<string, boolean>>({});
  const [checks, setChecks] = useState<ComplianceCheck[] | null>(null);
  const [canLaunch, setCanLaunch] = useState<boolean | null>(null);
  const [termsDraft, setTermsDraft] = useState('');
  const [prizeLabel, setPrizeLabel] = useState('');
  const [prizeValue, setPrizeValue] = useState('');
  const [purchaseRequired, setPurchaseRequired] = useState(false);
  const [payout, setPayout] = useState<PayoutSummary | null>(null);
  const [transparency, setTransparency] = useState<any>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch(`/api/creator-os/templates${category === 'all' ? '' : `?category=${category}`}`)
      .then(r => r.json())
      .then(data => setTemplates(data.templates || []))
      .catch(() => setTemplates([]));
  }, [category]);

  useEffect(() => {
    if (tab !== 'submissions') return;
    fetch('/api/creator-os/submissions')
      .then(r => r.json())
      .then(data => setSubmissions(data.submissions || []))
      .catch(() => setSubmissions([]));
  }, [tab]);

  useEffect(() => {
    if (tab !== 'payout') return;
    fetch('/api/creator-os/payout/transparency')
      .then(r => r.json())
      .then(data => setTransparency(data.transparency || null))
      .catch(() => setTransparency(null));
  }, [tab]);

  useEffect(() => {
    if (tab !== 'payout' || !loggedIn) return;
    fetch('/api/creator-os/payout/me')
      .then(r => r.json())
      .then(data => setPayout(data.summary || null))
      .catch(() => setPayout(null));
  }, [tab, loggedIn]);

  const toast = (message: string, tone: 'info' | 'success' | 'error' = 'info') => showToast?.(message, tone);

  const renderTemplate = async (id: string) => {
    const params = new URLSearchParams({ fandomName, eventName: 'กิจกรรมของด้อม' });
    const data = await fetch(`/api/creator-os/templates/${id}?${params}`).then(r => r.json()).catch(() => null);
    if (!data?.ok) {
      toast(data?.error || 'โหลดเทมเพลตไม่สำเร็จ', 'error');
      return;
    }
    setAnnouncement(data.template.announcementTh);
    toast(`เตรียมเทมเพลต "${data.template.titleTh}" แล้ว`, 'success');
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast('ก๊อปอัตโนมัติไม่สำเร็จ ลองกดค้างเพื่อคัดลอกแทน', 'error');
    }
  };

  const submitWork = async () => {
    if (!loggedIn) {
      toast('ล็อกอิน Discord ก่อนฝากผลงาน', 'info');
      onRequireLogin?.();
      return;
    }
    const data = await fetch('/api/creator-os/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: workTitle,
        kind: 'template',
        category: workCategory,
        license: 'own',
        attestations: attested
      })
    }).then(r => r.json()).catch(() => null);
    if (!data?.ok) {
      toast(data?.error || 'ส่งผลงานไม่สำเร็จ', 'error');
      return;
    }
    setWorkTitle('');
    toast('ส่งผลงานเข้าคิวตรวจแล้ว ทีมงานอนุมัติก่อนเผยแพร่ทุกชิ้น', 'success');
  };

  const checkCompliance = async () => {
    const now = Date.now();
    const data = await fetch('/api/creator-os/compliance/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'กิจกรรมแจกรางวัลของด้อม',
        prize: { type: 'item', label: prizeLabel, valueThb: Number(prizeValue) || 0 },
        startsAt: new Date(now).toISOString(),
        endsAt: new Date(now + 7 * 86_400_000).toISOString(),
        announceResultsAt: new Date(now + 8 * 86_400_000).toISOString(),
        claimWindowDays: 7,
        minAge: 13,
        regions: ['ประเทศไทย'],
        entryMethod: 'button',
        isRandomDraw: true,
        randomMethod: 'verifiable_seed',
        purchaseRequired,
        organizer: { name: '', contact: '' },
        pdpa: { collectsPersonalData: false }
      })
    }).then(r => r.json()).catch(() => null);
    if (!data?.ok) {
      toast('ตรวจเงื่อนไขไม่สำเร็จ ลองใหม่อีกครั้ง', 'error');
      return;
    }
    setChecks(data.compliance.checks || []);
    setCanLaunch(Boolean(data.compliance.canLaunch));
    setTermsDraft(data.termsDraftTh || '');
  };

  const tabButton = (id: Tab, label: string, Icon: typeof Gift) => (
    <button
      type="button"
      onClick={() => setTab(id)}
      className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold cursor-pointer border transition-colors inline-flex items-center gap-1.5 ${
        tab === id
          ? 'bg-white text-zinc-900 border-white'
          : 'bg-white/[0.04] text-zinc-300 border-white/10 hover:bg-white/[0.08]'
      }`}
    >
      <Icon className="w-3.5 h-3.5" />
      {label}
    </button>
  );

  const inputClass =
    'w-full rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-white/30';

  return (
    <section aria-label="Creator OS" className="glass-panel rounded-[28px] p-5 sm:p-7 space-y-5 overflow-hidden">
      <div className="space-y-1.5">
        <h2 className="text-lg sm:text-xl font-extrabold text-white inline-flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-rose-300" />
          Creator OS สำหรับครีเอเตอร์แฟนด้อมไทย
        </h2>
        <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed max-w-2xl">
          เทมเพลตต้นฉบับ T-pop / GL / BL ที่แต่งเองทั้งหมด ไม่มีชื่อหรือภาพศิลปิน/ค่าย
          ฝากผลงานผ่านการอนุมัติก่อนเผยแพร่ ยอด payout เป็นยอดค้างจ่ายรอทีมงานอนุมัติ
          ไม่มีการโอนเงินจริงในระบบ และชุดตรวจเงื่อนไขแจกรางวัลเป็นเช็กลิสต์เตือน ไม่ใช่คำปรึกษากฎหมาย
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabButton('templates', 'เทมเพลตแฟนด้อม', LayoutGrid)}
        {tabButton('submissions', 'ห้องฝากผลงาน', ClipboardCheck)}
        {tabButton('compliance', 'ตรวจเงื่อนไขแจกรางวัล', Gift)}
        {tabButton('payout', 'ยอดค้างจ่ายของฉัน', Wallet)}
      </div>

      {tab === 'templates' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer border ${
                  category === c.id
                    ? 'bg-rose-300 text-zinc-900 border-rose-300'
                    : 'bg-white/[0.04] text-zinc-300 border-white/10'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
          <input
            value={fandomName}
            onChange={e => setFandomName(e.target.value)}
            placeholder="ชื่อด้อมของคุณ (เฉพาะชื่อที่คุณมีสิทธิ์ใช้)"
            className={inputClass}
            maxLength={80}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {templates.map(t => (
              <article key={t.id} className="rounded-2xl bg-white/[0.035] border border-white/10 p-4 flex flex-col gap-2.5">
                <h3 className="text-sm font-extrabold text-white leading-snug">{t.titleTh}</h3>
                <p className="text-xs text-zinc-400 leading-relaxed flex-1">{t.descriptionTh}</p>
                <p className="text-[10px] text-zinc-500">{t.channelCount} ห้อง · งานต้นฉบับ · {t.ipNoticeTh}</p>
                <button
                  type="button"
                  onClick={() => renderTemplate(t.id)}
                  className="btn-glow-white px-3.5 py-1.5 rounded-full text-[11px] font-extrabold cursor-pointer self-start"
                >
                  เตรียมข้อความประกาศ
                </button>
              </article>
            ))}
          </div>
          {announcement && (
            <div className="rounded-2xl bg-white/[0.035] border border-white/10 p-4 space-y-2">
              <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">{announcement}</p>
              <button
                type="button"
                onClick={() => copyText(announcement)}
                className="px-3 py-1.5 rounded-full text-[11px] font-bold bg-white/[0.06] border border-white/10 text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'ก๊อปแล้ว' : 'ก๊อปข้อความประกาศ'}
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'submissions' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {submissions.length === 0 && (
              <p className="text-xs text-zinc-500">ยังไม่มีผลงานที่ผ่านการอนุมัติ — เป็นคนแรกที่ฝากผลงานต้นฉบับกันเลย</p>
            )}
            {submissions.map(s => (
              <article key={s.id} className="rounded-2xl bg-white/[0.035] border border-white/10 p-4 space-y-1.5">
                <h3 className="text-sm font-extrabold text-white">{s.title}</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">{s.description}</p>
                <p className="text-[10px] text-zinc-500">{s.creditLine}</p>
              </article>
            ))}
          </div>
          <div className="rounded-2xl bg-white/[0.035] border border-white/10 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-white">ฝากผลงานของตัวเองเข้าคิวตรวจ</h3>
            <input
              value={workTitle}
              onChange={e => setWorkTitle(e.target.value)}
              placeholder="ชื่อผลงานต้นฉบับของคุณ"
              className={inputClass}
              maxLength={160}
            />
            <select value={workCategory} onChange={e => setWorkCategory(e.target.value)} className={inputClass}>
              <option value="tpop">T-pop ไทย</option>
              <option value="gl">GL ไทย</option>
              <option value="bl">BL ไทย</option>
              <option value="fanwork">งานแฟนเมดทั่วไป</option>
              <option value="general">ทั่วไป</option>
            </select>
            <div className="space-y-1.5">
              {ATTESTATIONS.map(a => (
                <label key={a.id} className="flex items-start gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(attested[a.id])}
                    onChange={e => setAttested(prev => ({ ...prev, [a.id]: e.target.checked }))}
                    className="mt-0.5"
                  />
                  {a.labelTh}
                </label>
              ))}
            </div>
            <button
              type="button"
              onClick={submitWork}
              className="btn-glow-white px-4 py-2 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {!loggedIn && <Lock className="w-3.5 h-3.5" />}
              ส่งเข้าคิวตรวจ
            </button>
          </div>
        </div>
      )}

      {tab === 'compliance' && (
        <div className="space-y-4">
          <p className="text-xs text-amber-200/90 inline-flex items-start gap-1.5 leading-relaxed">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            ผลตรวจเป็นเช็กลิสต์เตือนเรื่องอายุ พื้นที่ รางวัล การสุ่ม เอกสาร และ PDPA
            ไม่ใช่คำปรึกษากฎหมายและไม่รับรองว่าแคมเปญชอบด้วยกฎหมาย
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              value={prizeLabel}
              onChange={e => setPrizeLabel(e.target.value)}
              placeholder="ชื่อรางวัล เช่น การ์ดแฟนอาร์ตต้นฉบับ"
              className={inputClass}
              maxLength={200}
            />
            <input
              value={prizeValue}
              onChange={e => setPrizeValue(e.target.value.replace(/[^0-9.]/g, ''))}
              placeholder="มูลค่ารางวัลโดยประมาณ (บาท)"
              inputMode="decimal"
              className={inputClass}
            />
          </div>
          <label className="flex items-start gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={purchaseRequired}
              onChange={e => setPurchaseRequired(e.target.checked)}
              className="mt-0.5"
            />
            ผู้เข้าร่วมต้องซื้อสินค้าก่อนจึงมีสิทธิ์ลุ้นรางวัล
          </label>
          <button
            type="button"
            onClick={checkCompliance}
            className="btn-glow-white px-4 py-2 rounded-full text-xs font-extrabold cursor-pointer"
          >
            ตรวจเงื่อนไขก่อนเปิดแคมเปญ
          </button>
          {checks && (
            <div className="space-y-2">
              <p className={`text-sm font-extrabold ${canLaunch ? 'text-emerald-300' : 'text-rose-300'}`}>
                {canLaunch ? 'ไม่พบจุดที่ต้องหยุดเปิดแคมเปญ (ยังต้องตรวจทานเอง)' : 'มีจุดที่ต้องแก้ก่อนเปิดแคมเปญ'}
              </p>
              {checks.map(c => (
                <div key={c.code} className="rounded-xl bg-white/[0.035] border border-white/10 p-3 text-xs leading-relaxed">
                  <span className={c.severity === 'block' ? 'text-rose-300 font-bold' : 'text-amber-200 font-bold'}>
                    {c.severity === 'block' ? 'ต้องแก้ก่อนเปิด' : 'คำเตือน'}: {c.labelTh}
                  </span>
                  <div className="text-zinc-400">วิธีแก้: {c.fixTh}</div>
                </div>
              ))}
              {termsDraft && (
                <div className="rounded-2xl bg-white/[0.035] border border-white/10 p-4 space-y-2">
                  <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap">{termsDraft}</p>
                  <button
                    type="button"
                    onClick={() => copyText(termsDraft)}
                    className="px-3 py-1.5 rounded-full text-[11px] font-bold bg-white/[0.06] border border-white/10 text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" /> ก๊อปร่างเงื่อนไข
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'payout' && (
        <div className="space-y-3">
          {transparency && (
            <div className="rounded-2xl bg-emerald-500/[0.06] border border-emerald-400/20 p-4 space-y-2">
              <div className="text-xs font-extrabold text-emerald-200">{transparency.sla?.headline}</div>
              <ul className="text-[11px] text-zinc-300 leading-relaxed list-disc pl-4">
                {(transparency.sla?.lines || []).map((line: string) => <li key={line}>{line}</li>)}
              </ul>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-zinc-300">
                <span>ค้างจ่ายรวม ฿{Number(transparency.openAmountThb || 0).toLocaleString('th-TH')} ({transparency.openCount} รายการ)</span>
                <span className={transparency.overdueCount ? 'text-red-300' : 'text-emerald-300'}>
                  เกิน SLA {transparency.overdueCount} รายการ
                </span>
                <span>จ่ายยืนยันแล้ว 30 วัน ฿{Number(transparency.paidLast30dAmountThb || 0).toLocaleString('th-TH')}</span>
                {transparency.zeroBacklog && <span className="text-emerald-300 font-bold">ไม่มีค้างจ่าย ✓</span>}
              </div>
              <p className="text-[11px] text-zinc-500">{transparency.sla?.noteTh}</p>
            </div>
          )}
          {!loggedIn ? (
            <button
              type="button"
              onClick={() => onRequireLogin?.()}
              className="btn-glow-white px-4 py-2 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" /> ล็อกอิน Discord เพื่อดูยอดค้างจ่าย
            </button>
          ) : payout ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                ['พร้อมขอเบิก', payout.netAvailableThb],
                ['พักยอดอยู่', payout.pendingHoldThb],
                ['จองไว้ในคำขอเบิก', payout.reservedThb],
                ['ยืนยันโอนภายนอกแล้ว', payout.paidManualThb],
                ['หนี้ clawback ค้างหัก', payout.debtThb]
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-2xl bg-white/[0.035] border border-white/10 p-4">
                  <div className="text-base font-extrabold font-mono tabular-nums text-white">
                    ฿{Number(value).toLocaleString('th-TH')}
                  </div>
                  <div className="text-[11px] text-zinc-500">{label}</div>
                </div>
              ))}
              <p className="col-span-full text-xs text-zinc-400 leading-relaxed">{payout.noteTh}</p>
            </div>
          ) : (
            <p className="text-xs text-zinc-500">กำลังโหลดยอดค้างจ่าย…</p>
          )}
        </div>
      )}
    </section>
  );
}
