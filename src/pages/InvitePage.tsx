import { useEffect, useState } from 'react';
import { Bot, ExternalLink, ArrowRight, Sparkles, Terminal } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BRAND_AVATAR_URL, BRAND_COVER_GIF_URL } from '../components/AuthModal';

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
  const { auth, navigate, startDiscordOAuth } = useApp();
  const [cmd, setCmd] = useState<CmdKey>('/meovv');
  const [botTag, setBotTag] = useState('meovv');
  const [statusLabel, setStatusLabel] = useState('พร้อมเชิญเข้าเซิร์ฟเวอร์');
  const [inviteUrl, setInviteUrl] = useState('');
  const [previewBanner, setPreviewBanner] = useState(BRAND_COVER_GIF_URL);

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
    <div className={embedded ? 'space-y-6' : 'max-w-6xl mx-auto px-4 pt-5 md:pt-8 pb-28 md:pb-16 space-y-6'}>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Invite CTA */}
        <section className="lg:col-span-6 glass-panel rounded-[28px] p-6 sm:p-8 flex flex-col justify-between gap-6">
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

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => startDiscordOAuth('bot')}
              className="w-full py-3 px-5 rounded-full bg-[#5865F2] hover:bg-[#4752c4] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_26px_rgba(88,101,242,0.34)] transition-transform active:scale-95"
            >
              <Bot className="w-4 h-4" />
              <span>เพิ่มบอทเข้าเซิร์ฟเวอร์ (OAuth + ซิงค์เว็บ)</span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(inviteUrl || auth?.directInviteUrl) && (
                <a
                  href={inviteUrl || auth?.directInviteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-glass py-2.5 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <span>เชิญตรง (ไม่ต้องตั้ง Redirect)</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              <button
                type="button"
                onClick={() => navigate('store')}
                className="btn-glow-white py-2.5 px-4 rounded-full text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>เปิดหน้าร้านค้า</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* Right: Interactive Slash Command Preview */}
        <aside className="lg:col-span-6 glass-panel rounded-[28px] p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between text-xs text-zinc-300">
            <span className="flex items-center gap-1.5 font-bold text-white">
              <Terminal className="w-4 h-4 text-rose-400" />
              <span>ทดลองคำสั่งในเซิร์ฟเวอร์</span>
            </span>
            <button
              type="button"
              onClick={() => navigate('studio')}
              className="btn-glass px-3 py-1.5 rounded-full text-xs flex items-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>ปรับแต่งการ์ด</span>
            </button>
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

          <div className="flex-1 rounded-2xl bg-[#2b2d31]/85 border border-white/10 p-4 flex flex-col justify-between gap-3">
            <div className="flex items-start gap-3">
              <img
                src={BRAND_AVATAR_URL}
                alt="meovv"
                className="w-9 h-9 rounded-full object-cover border border-white/20 shrink-0"
              />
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
                        if (previewBanner !== BRAND_COVER_GIF_URL) {
                          setPreviewBanner(BRAND_COVER_GIF_URL);
                        }
                      }}
                      className="w-full h-32 object-cover rounded-lg"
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
