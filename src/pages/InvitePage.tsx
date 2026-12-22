import { useEffect, useState } from 'react';
import { Bot, ExternalLink, Terminal, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BRAND_AVATAR_URL, BRAND_COVER_URL } from '../utils/brand';

type CmdKey = '/meovv' | '/stock' | '/role_shop' | '/setup_shop' | '/ticket';

const COMMAND_PREVIEWS: Record<
  CmdKey,
  { title: string; body: string; note: string }
> = {
  '/meovv': {
    title: 'เมนูหลักของเซิร์ฟเวอร์ (/meovv)',
    body: 'จัดวางหมวดหมู่ สร้างห้องแชท ตั้งยศ และเปิดหน้าจัดการร้านได้ทันทีจากใน Discord',
    note: 'ซิงค์ตรงกับแบบร่างในแท็บจัดเซิร์ฟ'
  },
  '/stock': {
    title: 'คลังสินค้าดิจิทัล (/stock)',
    body: 'แสดงสินค้าพร้อมส่งในร้าน ให้สมาชิกกดสั่งซื้อ จ่ายซองอั่งเปา และรับคีย์ทาง DM อัตโนมัติ',
    note: 'ซิงค์สต็อกและออเดอร์กับหน้าร้าน /store'
  },
  '/role_shop': {
    title: 'ร้านขายยศประจำเซิร์ฟ (/role_shop)',
    body: 'สมาชิกเลือกซื้อยศที่แอดมินตั้งไว้และจ่ายด้วยซองอั่งเปาเข้าเบอร์ของเซิร์ฟนั้นโดยตรง',
    note: 'ระบบมอบยศให้อัตโนมัติทันทีที่ตรวจซองผ่าน'
  },
  '/setup_shop': {
    title: 'ตั้งค่าร้านในเซิร์ฟ (/setup_shop)',
    body: 'เปลี่ยนเบอร์รับเงิน TrueMoney ชื่อเล่นบอท และสียศของเซิร์ฟคุณได้ทันที',
    note: 'ปรับแก้ได้ทุกเมื่อ ไม่ต้องใช้รหัสเจ้าของร้าน'
  },
  '/ticket': {
    title: 'เปิดห้องติดต่อทีมงาน (/ticket)',
    body: 'สร้างห้องคุยส่วนตัวระหว่างสมาชิกกับทีมงาน มีปุ่มปิดห้องและเก็บบันทึกไว้ตรวจย้อนหลัง',
    note: 'ดูห้องที่ยังเปิดอยู่จากหน้าเว็บได้ด้วย'
  }
};

export function InvitePage({ embedded = false }: { embedded?: boolean }) {
  const { auth, startDiscordOAuth } = useApp();
  const [cmd, setCmd] = useState<CmdKey>('/meovv');
  const [botTag, setBotTag] = useState('meovv');
  // สถานะบอทจากเซิร์ฟเวอร์จริงเท่านั้น ยังไม่รู้ผลบอกว่ากำลังเช็ก
  // บอทล้มหรือเช็กไม่ได้ต้องบอกตรง ไม่โชว์เขียวเหมือนปกติ
  const [botState, setBotState] = useState<'checking' | 'online' | 'offline' | 'unknown'>('checking');
  const [statusLabel, setStatusLabel] = useState('กำลังเช็กสถานะบอท…');
  const [statusNote, setStatusNote] = useState('');
  const [inviteUrl, setInviteUrl] = useState('');
  const [previewBanner, setPreviewBanner] = useState(BRAND_COVER_URL);

  useEffect(() => {
    let alive = true;
    const load = () => {
      fetch('/api/invite-config', { cache: 'no-store' })
        .then(r => r.json().catch(() => null))
        .then(d => {
          if (!alive) return;
          if (!d?.ok) {
            setBotState('unknown');
            setStatusLabel('เช็กสถานะบอทไม่ได้ตอนนี้');
            setStatusNote('เซิร์ฟเวอร์ไม่ตอบเรื่องสถานะบอท ลองโหลดหน้าใหม่ ถ้ายังเช็กไม่ได้ให้ถือว่าบอทยังไม่พร้อมก่อน');
            return;
          }
          if (d.botTag) setBotTag(d.botTag);
          if (d.inviteUrl) setInviteUrl(d.inviteUrl);
          if (d.homeImage) setPreviewBanner(d.homeImage);
          const live = d.botStatus && typeof d.botStatus === 'object' ? d.botStatus : null;
          if (live?.online === true || d.status === 'online') {
            setBotState('online');
            setStatusLabel(String(live?.labelTh || 'บอทกำลังออนไลน์'));
            setStatusNote('');
          } else {
            setBotState('offline');
            setStatusLabel(String(live?.labelTh || 'บอทยังไม่ออนไลน์ตอนนี้'));
            setStatusNote(
              String(live?.messageTh || '') ||
                'เชิญบอทเข้าเซิร์ฟไว้ก่อนได้ พอบอทกลับมาออนไลน์จะเริ่มทำงานในเซิร์ฟให้เอง คำสั่งใน Discord ใช้ไม่ได้จนกว่าบอทจะกลับมา'
            );
          }
        })
        .catch(() => {
          if (!alive) return;
          setBotState('unknown');
          setStatusLabel('เช็กสถานะบอทไม่ได้ตอนนี้');
          setStatusNote('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองโหลดหน้าใหม่ ถ้ายังเช็กไม่ได้ให้ถือว่าบอทยังไม่พร้อมก่อน');
        });
    };
    load();
    // เปิดค้างไว้แล้วบอทล้มต้องเห็นเอง โหลดสถานะซ้ำทุกครึ่งนาทีตอนเห็นหน้า
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 30_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const current = COMMAND_PREVIEWS[cmd];

  return (
    <div className={embedded ? 'space-y-6' : 'max-w-6xl mx-auto px-4 pt-6 md:pt-10 pb-28 md:pb-16 space-y-6'}>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* Left: Invite CTA */}
        <section className="lg:col-span-6 flex flex-col gap-5">
          <div className="space-y-3">
            <div className="text-xs text-zinc-300" role="status" aria-live="polite">
              <span className="font-semibold text-white">{botTag}</span>
              <span aria-hidden="true"> · </span>
              <span
                className={`font-semibold ${
                  botState === 'online'
                    ? 'text-emerald-300'
                    : botState === 'checking'
                      ? 'text-zinc-300'
                      : 'text-amber-300'
                }`}
              >
                {statusLabel}
              </span>
              {statusNote && (
                <p className="mt-1.5 max-w-md leading-relaxed text-amber-200/90">{statusNote}</p>
              )}
            </div>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white leading-[1.18] [text-wrap:balance]">
              เชิญบอทครั้งเดียว จัดเซิร์ฟ ขายของ และดูแลห้องติดต่อทีมงานได้ทันที
            </h1>
            <p className="text-sm text-zinc-300 leading-relaxed">
              สร้างห้องและยศ มีคลังสินค้าพร้อมส่ง ร้านขายยศแยกเบอร์รับเงินต่อเซิร์ฟ และห้องติดต่อทีมงาน
            </p>
          </div>

          <ol className="divide-y divide-white/[0.08] border-y border-white/[0.08] text-xs sm:text-sm text-zinc-200">
            {[
              'กดปุ่มเชิญด้านล่าง แล้วเลือกเซิร์ฟเวอร์ของคุณ',
              'ตรวจรายการสิทธิ์ในหน้าจอ Discord แล้วกดอนุญาต',
              'กลับมาที่เว็บเพื่อจัดห้อง ยศ และตั้งค่าร้านต่อได้เลย'
            ].map((step, i) => (
              <li key={step} className="flex items-start gap-3 py-3 leading-relaxed">
                <span className="font-mono font-bold text-[#e12d84] shrink-0">{i + 1}.</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => startDiscordOAuth('bot')}
              className="w-full py-3.5 px-5 rounded-xl bg-[#5865F2] hover:bg-[#4752c4] text-white text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Bot className="w-4 h-4" />
              <span>เชิญบอทเข้าเซิร์ฟเวอร์</span>
            </button>
            {(inviteUrl || auth?.directInviteUrl) && (
              <p className="text-center text-xs text-zinc-400">
                ปุ่มหลักใช้ไม่ได้?{' '}
                <a
                  href={inviteUrl || auth?.directInviteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-zinc-200 underline underline-offset-2 hover:text-white"
                >
                  เชิญตรงผ่านลิงก์ Discord
                  <ExternalLink className="w-3 h-3" />
                </a>{' '}
                (จะไม่ซิงค์กับเว็บอัตโนมัติ)
              </p>
            )}
          </div>

          <div className="pt-4 border-t border-white/[0.08] space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white">
              <ShieldCheck className="w-4 h-4 text-emerald-300" />
              <span>สิทธิ์ขั้นต่ำที่บอทใช้ทำงาน</span>
            </div>
            <ul className="text-xs text-zinc-300 leading-relaxed list-disc pl-4 space-y-1">
              <li>จัดการห้องและหมวดหมู่ — สร้างโครงเซิร์ฟและห้องติดต่อทีมงาน</li>
              <li>จัดการยศ — สร้างและให้ยศตามร้านกับยืนยันตัวตน</li>
              <li>ส่งข้อความ แนบไฟล์ อีโมจิภายนอก และอ่านประวัติแชท — โพสต์แผง ประกาศ และการ์ด</li>
              <li>จัดการข้อความ — ปักหมุดและลบแผงซ้ำของบอทเอง</li>
              <li>ดูแลสมาชิกชั่วคราวและเตะบัญชีผิดเกณฑ์ — ใช้เฉพาะระบบกันคนป่วนที่เจ้าของเซิร์ฟเปิดเอง</li>
              <li>เปลี่ยนชื่อเล่นของบอทเอง — แสดงชื่อร้านในเซิร์ฟเวอร์</li>
              <li>ไม่ขอสิทธิ์ผู้ดูแลสูงสุด ไม่ขอแบนสมาชิก และไม่ขอจัดการเซิร์ฟเวอร์</li>
            </ul>
            <p className="text-xs text-zinc-400 pt-1">
              ตรวจสิทธิ์จริงในหน้าจออนุญาตของ Discord ก่อนกดยืนยัน ถอนบอทได้ทุกเมื่อจากตั้งค่าเซิร์ฟเวอร์
            </p>
          </div>
        </section>

        {/* Right: Interactive Slash Command Preview */}
        <aside className="lg:col-span-6 lg:border-l lg:border-white/[0.08] lg:pl-8 flex flex-col gap-4">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Terminal className="w-4 h-4 text-[#e12d84]" />
            <span>กดใช้คำสั่งในเซิร์ฟเวอร์</span>
          </div>

          <div className="flex flex-wrap gap-1 border-b border-white/[0.08]" role="tablist" aria-label="เลือกคำสั่งตัวอย่าง">
            {(Object.keys(COMMAND_PREVIEWS) as CmdKey[]).map(key => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={cmd === key}
                onClick={() => setCmd(key)}
                className={`px-3 py-2 text-xs font-mono font-bold border-b-2 transition-colors cursor-pointer ${
                  cmd === key
                    ? 'border-[#e12d84] text-white'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {key}
              </button>
            ))}
          </div>

          <div className="rounded-xl bg-[#2b2d31]/90 border border-white/10 p-4">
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
                  <strong className="text-white">meovv</strong>
                  <span className="px-1.5 py-0.5 rounded bg-[#5865F2] text-white text-[11px] font-bold">
                    APP
                  </span>
                </div>
                <div className="rounded-lg bg-[#232428] overflow-hidden flex">
                  <div className="w-1 shrink-0 bg-[#e12d84]" />
                  <div className="p-3.5 space-y-2 flex-1 min-w-0">
                    <div className="text-sm font-bold text-white">{current.title}</div>
                    <p className="text-xs text-zinc-200 leading-relaxed">{current.body}</p>
                    <img
                      src={previewBanner}
                      alt="Preview"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (previewBanner !== BRAND_COVER_URL) {
                          setPreviewBanner(BRAND_COVER_URL);
                        }
                      }}
                      className="w-full h-24 object-cover rounded-lg bg-white/[0.04]"
                    />
                    <div className="text-xs text-zinc-400">{current.note}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
