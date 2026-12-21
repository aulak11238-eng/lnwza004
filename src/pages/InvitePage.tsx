import { useEffect, useState } from 'react';
import { Bot, ExternalLink, Terminal, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BRAND_AVATAR_URL, BRAND_COVER_URL } from '../components/AuthModal';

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
    body: 'เปลี่ยนเบอร์รับเงิน TrueMoney ชื่อเล่นบอท และสียศ meovv Theme สำหรับเซิร์ฟคุณได้ทันที',
    note: 'ปรับแก้ได้ทุกเมื่อ ไม่ต้องใช้รหัสเจ้าของร้าน'
  },
  '/ticket': {
    title: 'เปิดห้อง Ticket (/ticket)',
    body: 'สร้างห้องพูดคุยส่วนตัวระหว่างสมาชิกและทีมงาน พร้อมปุ่มปิดห้องและบันทึก Log',
    note: 'จัดการคิว Ticket จากหน้าเว็บได้ด้วย'
  }
};

export function InvitePage({ embedded = false }: { embedded?: boolean }) {
  const { auth, startDiscordOAuth } = useApp();
  const [cmd, setCmd] = useState<CmdKey>('/meovv');
  const [botTag, setBotTag] = useState('meovv');
  const [statusLabel, setStatusLabel] = useState('พร้อมเชิญเข้าเซิร์ฟเวอร์');
  const [inviteUrl, setInviteUrl] = useState('');
  const [previewBanner, setPreviewBanner] = useState(BRAND_COVER_URL);

  useEffect(() => {
    fetch('/api/invite-config')
      .then(r => r.json())
      .then(d => {
        if (!d?.ok) return;
        if (d.botTag) setBotTag(d.botTag);
        if (d.status === 'online') setStatusLabel('บอทกำลังออนไลน์');
        if (d.inviteUrl) setInviteUrl(d.inviteUrl);
        if (d.homeImage) setPreviewBanner(d.homeImage);
      })
      .catch(() => {});
  }, []);

  const current = COMMAND_PREVIEWS[cmd];

  return (
    <div className={embedded ? 'space-y-4' : 'max-w-6xl mx-auto px-4 pt-5 md:pt-8 pb-28 md:pb-16 space-y-4'}>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Invite CTA */}
        <section className="lg:col-span-6 glass-panel rounded-[28px] p-5 sm:p-6 flex flex-col gap-4">
          <div className="space-y-3.5">
            <div className="text-xs text-zinc-400">
              <span>{botTag}</span>
              <span aria-hidden="true"> · </span>
              <span className="text-emerald-300 font-semibold">{statusLabel}</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white leading-[1.1] [text-wrap:balance]">
              เชิญบอทครั้งเดียว จัดเซิร์ฟ ขายของ และเปิด Ticket ครบในบอทเดียว
            </h1>
            <p className="text-sm text-zinc-300 leading-relaxed">
              รองรับคำสั่งสร้างห้อง-ยศ คลังคีย์ดิจิทัล ร้านขายยศแยกเบอร์รับเงินต่อเซิร์ฟ และระบบเปิด Ticket ดูแลสมาชิกอัตโนมัติ
            </p>
          </div>

          <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-zinc-300">
            {[
              '1. กดปุ่มเชิญด้านล่าง แล้วเลือกเซิร์ฟเวอร์ของคุณ',
              '2. ตรวจรายการสิทธิ์ในหน้าจอ Discord แล้วกดอนุญาต',
              '3. กลับมาที่เว็บเพื่อจัดห้อง ยศ และตั้งค่าร้านต่อได้เลย'
            ].map(step => (
              <li key={step} className="rounded-2xl bg-white/[0.04] border border-white/10 px-3 py-2.5 leading-relaxed">
                {step}
              </li>
            ))}
          </ol>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => startDiscordOAuth('bot')}
              className="w-full py-3.5 px-5 rounded-full bg-[#5865F2] hover:bg-[#4752c4] text-white text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_26px_rgba(88,101,242,0.34)] transition-transform active:scale-95"
            >
              <Bot className="w-4 h-4" />
              <span>เชิญบอทเข้าเซิร์ฟเวอร์</span>
            </button>
            {(inviteUrl || auth?.directInviteUrl) && (
              <p className="text-center text-[11px] text-zinc-400">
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
                (แบบนี้จะไม่ซิงค์กับเว็บอัตโนมัติ)
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-4 py-3 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
              สิทธิ์ขั้นต่ำที่บอทใช้ทำงาน
            </div>
            <ul className="text-[11px] text-zinc-300 leading-relaxed list-disc pl-4 space-y-0.5">
              <li>จัดการห้องและหมวดหมู่ — สร้างโครงเซิร์ฟและห้องติดต่อทีมงาน</li>
              <li>จัดการยศ — สร้างยศและมอบยศให้สมาชิกตามระบบร้านและยืนยันตัวตน</li>
              <li>ส่งข้อความ ฝังลิงก์ แนบไฟล์ อีโมจิภายนอก และอ่านประวัติแชท — โพสต์แผง ประกาศ และการ์ด</li>
              <li>จัดการข้อความ — ปักหมุดและเก็บกวาดแผงซ้ำของบอทเอง</li>
              <li>ดูแลสมาชิกชั่วคราวและเตะบัญชีผิดเกณฑ์ — ใช้เฉพาะระบบกัน raid ที่เจ้าของเซิร์ฟเปิดเอง</li>
              <li>เปลี่ยนชื่อเล่นของบอทเอง — แสดงชื่อร้านในเซิร์ฟเวอร์</li>
              <li>ไม่ขอสิทธิ์ผู้ดูแลสูงสุด ไม่ขอแบนสมาชิก และไม่ขอจัดการเซิร์ฟเวอร์</li>
            </ul>
            <p className="text-[11px] text-zinc-400">
              ตรวจรายการสิทธิ์จริงในหน้าจออนุญาตของ Discord ทุกครั้งก่อนกดยืนยัน และถอนบอทออกได้ทุกเมื่อจากตั้งค่าเซิร์ฟเวอร์
            </p>
          </div>
        </section>

        {/* Right: Interactive Slash Command Preview */}
        <aside className="lg:col-span-6 glass-panel rounded-[28px] p-5 sm:p-6 flex flex-col gap-3.5">
          <div className="flex items-center justify-between text-xs text-zinc-300">
            <span className="flex items-center gap-1.5 font-bold text-white">
              <Terminal className="w-4 h-4 text-rose-400" />
              <span>ทดลองคำสั่งในเซิร์ฟเวอร์</span>
            </span>
          </div>

          <div className="tactile-group flex-wrap self-start">
            {(Object.keys(COMMAND_PREVIEWS) as CmdKey[]).map(key => (
              <button
                key={key}
                type="button"
                data-active={cmd === key}
                onClick={() => setCmd(key)}
                className="tactile-btn px-3.5 py-1.5 text-xs font-mono font-bold"
              >
                {key}
              </button>
            ))}
          </div>

          <div className="rounded-2xl bg-[#2b2d31]/85 border border-white/10 p-4">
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
                  <span className="px-1.5 py-0.5 rounded bg-[#5865F2] text-white text-[10px] font-bold">
                    APP
                  </span>
                </div>
                <div className="rounded-xl bg-[#232428] overflow-hidden flex">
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
                    <div className="text-[11px] text-zinc-400">{current.note}</div>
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
