import { useState} from 'react';
import { ArrowRight, Hash, RotateCcw, Sparkles, Volume2, X, ZoomIn} from 'lucide-react';

/**
* เดโมกดเล่นได้บนหน้าแรก — React state ล้วน ไม่เรียก API
* 1) เปิดการ์ดลูมาดริฟต์ต้นฉบับของ meovvverse (สุ่มระดับหายาก)
* 2) มินิพรีวิวโครงเซิร์ฟ Discord เปลี่ยนตามเทมเพลตที่เลือก
*/

interface CatCard {
name: string;
image: string;
rarity: string;
rarityRank: number;
blurb: string;
cardCls: string;
badgeCls: string;
}

// เดโมใช้การ์ดจริงจากชุดลูมาดริฟต์ อัตราตรงกับเกมจริง
const CAT_POOL: { weight: number; card: CatCard}[] = [
{ weight: 60, card: { name: 'พราว นักเก็บแสงดาว', image: '/cards/luma/luma_prao.svg', rarity: 'ธรรมดา 60%', rarityRank: 0, blurb: 'เก็บแสงที่หล่นจากหลังคาเมืองใส่ขวดแก้วทุกเช้า', cardCls: 'from-zinc-500/25 via-white/[0.06] to-zinc-800/40 border-white/15', badgeCls: 'bg-zinc-500/25 text-zinc-100 border-white/20' } },
{ weight: 25, card: { name: 'นารา นักวาดแผนที่เมฆ', image: '/cards/luma/luma_nara.svg', rarity: 'ไม่ธรรมดา 25%', rarityRank: 1, blurb: 'แผนที่ของเธอเปลี่ยนทุกครั้งที่ลมเปลี่ยนทิศ', cardCls: 'from-emerald-500/30 via-white/[0.06] to-emerald-900/40 border-emerald-400/35', badgeCls: 'bg-emerald-500/25 text-emerald-100 border-emerald-400/40' } },
{ weight: 10, card: { name: 'ฝ่าพายุเมฆม่วง', image: '/cards/luma/port_storm.svg', rarity: 'หายาก 10%', rarityRank: 2, blurb: 'ทั้งท่าเรือหยุดดูเรือลำเดียวฝ่าพายุ', cardCls: 'from-sky-500/30 via-white/[0.06] to-blue-900/40 border-sky-400/35', badgeCls: 'bg-sky-500/25 text-sky-100 border-sky-400/40' } },
{ weight: 4, card: { name: 'เรือตำนานแห่งท่าเมฆ', image: '/cards/luma/port_legend.svg', rarity: 'ตำนาน 4%', rarityRank: 3, blurb: 'เรือที่ไม่มีวันจอด เพราะเมืองทั้งเมืองรอแสงจากมัน', cardCls: 'from-amber-500/30 via-white/[0.06] to-yellow-900/40 border-amber-400/40', badgeCls: 'bg-amber-500/25 text-amber-100 border-amber-400/40' } },
{ weight: 1, card: { name: 'พราวใต้ฟ้าชมพู', image: '/cards/luma/luma_pink_sky.svg', rarity: 'แสงชมพูเหนือเมือง 1%', rarityRank: 4, blurb: 'แสงชมพูทั้งเมืองรวมกันในขวดเดียว', cardCls: 'from-rose-500/35 via-pink-400/15 to-rose-900/40 border-rose-400/50', badgeCls: 'bg-rose-500/30 text-rose-50 border-rose-300/50' } }
];

function drawCat(): CatCard {
const total = CAT_POOL.reduce((sum, entry) => sum + entry.weight, 0);
let roll = Math.random() * total;
for (const entry of CAT_POOL) {
roll -= entry.weight;
if (roll <= 0) return entry.card;
}
return CAT_POOL[0].card;
}

interface DemoTemplate {
id: string;
label: string;
prompt: string;
serverName: string;
categories: { name: string; channels: { name: string; voice?: boolean}[]}[];
roles: { name: string; dotCls: string}[];
}

const DEMO_TEMPLATES: DemoTemplate[] = [
{
id: 'shop',
label: 'ร้านค้าพร้อมขาย',
prompt: '“ทำเซิร์ฟร้านขายของ มีห้องสินค้า เปิดตั๋วซื้อของ และห้องรีวิว”',
serverName: 'ร้านน้องเมี้ยว',
categories: [
{
name: '『 หน้าร้าน 』',
channels: [{ name: 'ประกาศร้าน'}, { name: 'สินค้าและราคา'}, { name: 'รีวิวลูกค้า'}]
},
{
name: '『 สั่งซื้อ 』',
channels: [{ name: 'เปิดตั๋วสั่งซื้อ'}, { name: 'แจ้งชำระเงิน'}, { name: 'ถาม-ตอบ'}]
},
{
name: '『 ทีมงาน 』',
channels: [{ name: 'แจ้งยอดแอดมิน'}, { name: 'ห้องพักทีมงาน', voice: true}]
}
],
roles: [
{ name: 'เจ้าของร้าน', dotCls: 'bg-rose-400'},
{ name: 'แอดมิน', dotCls: 'bg-amber-400'},
{ name: 'ลูกค้า VIP', dotCls: 'bg-violet-400'},
{ name: 'สมาชิก', dotCls: 'bg-sky-400'}
]
},
{
id: 'community',
label: 'คอมมูนิตี้คาเฟ่',
prompt: '“ทำเซิร์ฟคาเฟ่นั่งชิล มีห้องแนะนำตัว มีม และลานเพลง”',
serverName: 'คาเฟ่แมวชมพู',
categories: [
{
name: '「 ต้อนรับ 」',
channels: [{ name: 'แนะนำตัว'}, { name: 'กฎของคาเฟ่'}, { name: 'ประกาศกิจกรรม'}]
},
{
name: '「 นั่งชิล 」',
channels: [{ name: 'คุยเล่น'}, { name: 'ห้องมีม'}, { name: 'อวดรูปแมว'}]
},
{
name: '「 โต๊ะเสียง 」',
channels: [
{ name: 'ลานเพลง Lofi', voice: true},
{ name: 'โต๊ะคุย 1', voice: true}
]
}
],
roles: [
{ name: 'เจ้าของคาเฟ่', dotCls: 'bg-rose-400'},
{ name: 'บาริสต้า', dotCls: 'bg-amber-400'},
{ name: 'ลูกค้าประจำ', dotCls: 'bg-emerald-400'},
{ name: 'แขกใหม่', dotCls: 'bg-sky-400'}
]
},
{
id: 'gaming',
label: 'แคลนเกม',
prompt: '“ทำเซิร์ฟแคลนเกม แยกห้องหาตี้ ตารางซ้อม และห้องเสียงทีม”',
serverName: 'แคลนเมี้ยวไฟต์',
categories: [
{
name: '「 ตารางทีม 」',
channels: [{ name: 'ตารางซ้อม'}, { name: 'ผลแข่ง'}, { name: 'รับสมัครสมาชิก'}]
},
{
name: '「 หาตี้ 」',
channels: [{ name: 'หาตี้ LFG'}, { name: 'คุยกลยุทธ์'}, { name: 'คลิปไฮไลต์'}]
},
{
name: '',
channels: [
{ name: 'Squad Alpha', voice: true},
{ name: 'Squad Bravo', voice: true}
]
}
],
roles: [
{ name: 'หัวหน้าแคลน', dotCls: 'bg-rose-400'},
{ name: 'โค้ช', dotCls: 'bg-amber-400'},
{ name: 'ตัวจริง', dotCls: 'bg-violet-400'},
{ name: 'ตัวสำรอง', dotCls: 'bg-sky-400'}
]
}
];

type DemoScenario = 'structure' | 'panel' | 'shop';

const SCENARIO_TABS: { id: DemoScenario; label: string}[] = [
{ id: 'structure', label: 'โครงเซิร์ฟ'},
{ id: 'panel', label: 'แผงปุ่มบอท'},
{ id: 'shop', label: 'ร้านขายยศ'}
];

// ตัวอย่างจำลองแผงปุ่มที่สมาชิกเห็นจริงใน Discord กดแล้วมีผลตอบกลับทันที
const PANEL_BUTTONS: { id: string; label: string; reply: string}[] = [
{ id: 'ticket', label: 'เปิดตั๋วสั่งซื้อ', reply: 'บอทเปิดห้องส่วนตัวให้ลูกค้าคนนั้นทันที ทีมงานเห็นเฉพาะห้องของตัวเอง'},
{ id: 'verify', label: 'ยืนยันตัวตน', reply: 'สมาชิกได้ยศยืนยันตัวตนแล้ว เข้าห้องหลักของเซิร์ฟได้เลย'},
{ id: 'role', label: 'รับยศสีชมพู', reply: 'ชื่อสมาชิกเปลี่ยนเป็นสีชมพู กดซ้ำเพื่อถอดยศออกเองได้'}
];

const SHOP_ROWS: { name: string; price: string; note: string}[] = [
{ name: 'ยศ VIP 30 วัน', price: '฿99', note: 'หมดอายุแล้วบอทถอดยศให้เอง'},
{ name: 'ยศลูกค้าประจำ', price: '฿49', note: 'จ่ายครั้งเดียว ใช้ถาวร'},
{ name: 'ห้องส่วนตัว 7 วัน', price: '฿29', note: 'ต่ออายุจากปุ่มเดิมได้'}
];

export function HomeDemo({ onTryBuilder, onPlayCards}: { onTryBuilder: () => void; onPlayCards?: () => void}) {
const [card, setCard] = useState<CatCard | null>(null);
const [revealing, setRevealing] = useState(false);
const [opened, setOpened] = useState(0);
const [bestRank, setBestRank] = useState(-1);
const [templateId, setTemplateId] = useState(DEMO_TEMPLATES[0].id);
const [scenario, setScenario] = useState<DemoScenario>('structure');
const [panelReply, setPanelReply] = useState('');
const [zoomCard, setZoomCard] = useState(false);

const template = DEMO_TEMPLATES.find(t => t.id === templateId)?? DEMO_TEMPLATES[0];

const openPack = () => {
const next = drawCat();
setRevealing(true);
setCard(next);
window.setTimeout(() => setRevealing(false), 650);
setOpened(count => count + 1);
setBestRank(rank => Math.max(rank, next.rarityRank));
};

return (
<section aria-label="เดโมทดลองเล่นบนหน้าแรก" className="glass-panel rounded-[28px] p-5 sm:p-7 space-y-5 overflow-hidden">
<div className="space-y-1.5">
<h2 className="text-lg sm:text-xl font-extrabold text-white flex items-center gap-2">
<Sparkles className="w-5 h-5 text-rose-300 shrink-0" />
<span>ลองเล่นก่อน ไม่ต้องสมัคร</span>
</h2>
<p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
เปิดการ์ดลูมาดริฟต์เล่นเพลิน ๆ แล้วดูตัวอย่างโครงเซิร์ฟที่ AI จัดให้ — ของจริงในหน้าจัดเซิร์ฟแก้ชื่อห้อง สี และยศต่อได้ทั้งหมด
</p>
</div>

<div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
{/* Cat card pack demo */}
<div className="rounded-[22px] bg-white/[0.03] border border-white/10 p-4 sm:p-5 flex flex-col gap-4 min-w-0">
<div className="flex items-center justify-between gap-2">
<h3 className="text-sm font-extrabold text-white">ซองการ์ดลูมาดริฟต์ meovvverse</h3>
<span className="text-[11px] text-zinc-400 shrink-0">
เปิดแล้ว {opened} ซอง
{bestRank >= 0 && <> · ดีที่สุด: {CAT_POOL.find(e => e.card.rarityRank === bestRank)?.card.rarity}</>}
</span>
</div>

<div
key={opened}
className={`home-demo-pop flex-1 rounded-2xl border bg-gradient-to-br p-5 flex flex-col items-center justify-center text-center gap-2 min-h-[190px] ${
card? card.cardCls: 'from-rose-500/20 via-white/[0.05] to-pink-900/30 border-rose-400/30'
}`}
aria-live="polite"
>
{card? (
<>
<button type="button" onClick={() => !revealing && setZoomCard(true)} aria-label={`ขยายการ์ด ${card.name}`} className="relative block cursor-pointer rounded-2xl">
<span className="card-rarity-badge">{card.rarity}</span>
<img src={revealing ? '/cards/luma/back.svg' : card.image} alt={revealing ? 'ซองกำลังเปล่งแสง' : card.name} onError={e => { e.currentTarget.src = '/cards/luma/back.svg'; }} className={`img-fallback-bg w-32 sm:w-40 rounded-2xl shadow-2xl transition duration-700 ${revealing ? 'scale-105 brightness-125' : 'scale-100'}`} />
<span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/65 border border-white/25 px-2 py-0.5 text-[10px] font-bold text-white"><ZoomIn className="w-3 h-3" />แตะขยาย</span>
</button>
<div className="text-base font-extrabold text-white">{card.name}</div>
<span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${card.badgeCls}`}>
{card.rarity}
</span>
<p className="text-xs text-zinc-300 leading-relaxed max-w-[280px]">{card.blurb}</p>
</>
): (
<>
<img src="/cards/luma/back.svg" alt="หลังการ์ดลูมาดริฟต์" className="img-fallback-bg w-32 sm:w-40 rounded-2xl shadow-2xl" />
<div className="text-base font-extrabold text-white">ซองยังไม่เปิด</div>
<p className="text-xs text-zinc-300 leading-relaxed max-w-[280px]">
การ์ดต้นฉบับ 24 แบบจากเมืองลอยฟ้า ท่าเรือเมฆ หอระฆังดาว และป่าแสงเหนือ
</p>
</>
)}
</div>

<button
type="button"
onClick={openPack}
className="btn-glow-white w-full py-2.5 rounded-full text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
>
<RotateCcw className="w-3.5 h-3.5" />
<span>{card? 'เปิดอีกซอง': 'เปิดซองการ์ดลูมาดริฟต์'}</span>
</button>
<p className="text-[11px] text-zinc-500 leading-relaxed">
เดโมเล่นฟรีบนหน้าแรก ไม่ผูกกับบัญชีและไม่มีรางวัลจริง — เอาไว้ลองสัมผัสบรรยากาศร้านก่อน
</p>
{onPlayCards && (
<button type="button" onClick={onPlayCards} className="btn-glass w-full py-2.5 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer">
<span>เล่นเกมการ์ดจริงเลย ไม่ต้องสร้างเด็คก่อน</span>
<ArrowRight className="w-3.5 h-3.5" />
</button>
)}
</div>

{/* Mini server-structure preview */}
<div className="rounded-[22px] bg-white/[0.03] border border-white/10 p-4 sm:p-5 flex flex-col gap-4 min-w-0">
<h3 className="text-sm font-extrabold text-white">พิมพ์บอก AI แล้วโครงเซิร์ฟหน้าตาแบบนี้</h3>

<div className="tactile-group" role="tablist" aria-label="เลือกสถานการณ์ตัวอย่าง">
{SCENARIO_TABS.map(tab => (
<button key={tab.id} type="button" role="tab" aria-selected={scenario === tab.id} data-active={scenario === tab.id} onClick={() => setScenario(tab.id)} className="tactile-btn px-3.5 py-1.5 text-xs font-bold">
{tab.label}
</button>
))}
</div>

{scenario === 'structure' && (
<>
<div className="tactile-group" role="tablist" aria-label="เลือกเทมเพลตตัวอย่าง">
{DEMO_TEMPLATES.map(tpl => (
<button
key={tpl.id}
type="button"
role="tab"
aria-selected={templateId === tpl.id}
data-active={templateId === tpl.id}
onClick={() => setTemplateId(tpl.id)}
className="tactile-btn px-3.5 py-1.5 text-xs font-bold"
>
{tpl.label}
</button>
))}
</div>

<div key={template.id} className="home-demo-pop flex-1 rounded-2xl bg-black/45 border border-white/10 p-4 space-y-3 min-w-0">
<div className="rounded-xl bg-rose-500/10 border border-rose-400/25 px-3 py-2 text-xs text-rose-100 leading-relaxed break-words">
{template.prompt}
</div>
<div className="flex items-center gap-2 text-sm font-extrabold text-white"><img src="/brand/meovv-avatar.svg" alt="" className="h-6 w-6 rounded-lg shrink-0" /><span className="truncate">{template.serverName}</span></div>
<div className="space-y-2.5">
{template.categories.map(cat => (
<div key={cat.name} className="min-w-0">
<div className="text-[11px] font-bold text-zinc-400 truncate">{cat.name}</div>
<ul className="mt-1 space-y-0.5">
{cat.channels.map(ch => (
<li key={ch.name} className="flex items-center gap-1.5 text-xs text-zinc-200 min-w-0">
{ch.voice? (
<Volume2 className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
): (
<Hash className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
)}
<span className="truncate">{ch.name}</span>
</li>
))}
</ul>
</div>
))}
</div>
<div className="flex flex-wrap gap-1.5 pt-1">
{template.roles.map(role => (
<span
key={role.name}
className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200 bg-white/[0.06] border border-white/12 rounded-full px-2.5 py-0.5"
>
<span className={`w-2 h-2 rounded-full shrink-0 ${role.dotCls}`} aria-hidden="true" />
{role.name}
</span>
))}
</div>
</div>

</>
)}

{scenario === 'panel' && (
<div key="panel" className="home-demo-pop flex-1 rounded-2xl bg-black/45 border border-white/10 p-4 space-y-3 min-w-0">
<div className="text-sm font-extrabold text-white">แผงบริการของร้าน</div>
<p className="text-xs text-zinc-300 leading-relaxed">สมาชิกกดปุ่มเองได้เลย ไม่ต้องพิมพ์คำสั่ง ลองกดดูว่าบอทตอบอะไร</p>
<div className="flex flex-wrap gap-2">
{PANEL_BUTTONS.map(btn => (
<button key={btn.id} type="button" onClick={() => setPanelReply(btn.reply)} className="rounded-lg bg-[#5865F2] hover:bg-[#4752c4] px-3.5 py-2 text-xs font-bold text-white cursor-pointer transition-colors">
{btn.label}
</button>
))}
</div>
{panelReply ? (
<p role="status" className="rounded-xl bg-emerald-500/12 border border-emerald-400/30 px-3 py-2 text-xs text-emerald-100 leading-relaxed">🤖 {panelReply}</p>
) : (
<p className="text-[11px] text-zinc-500">ตัวอย่างจำลอง กดปุ่มด้านบนได้เลย ของจริงตั้งค่าได้ในหน้าตั้งค่าบอท</p>
)}
</div>
)}

{scenario === 'shop' && (
<div key="shop" className="home-demo-pop flex-1 rounded-2xl bg-black/45 border border-white/10 p-4 space-y-2.5 min-w-0">
<div className="text-sm font-extrabold text-white">ร้านขายยศประจำเซิร์ฟ</div>
{SHOP_ROWS.map(row => (
<div key={row.name} className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5">
<div className="min-w-0">
<div className="text-xs font-bold text-white truncate">{row.name}</div>
<div className="text-[11px] text-zinc-400 truncate">{row.note}</div>
</div>
<span className="font-mono tabular-nums text-sm font-extrabold text-white shrink-0">{row.price}</span>
</div>
))}
<p className="text-[11px] text-zinc-500 leading-relaxed">ตัวอย่างจำลอง ราคาและระยะเวลาเจ้าของเซิร์ฟตั้งเองได้ เงินเข้ากระเป๋าของเซิร์ฟนั้น</p>
</div>
)}

<button
type="button"
onClick={onTryBuilder}
className="btn-glow-white w-full py-2.5 rounded-full text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
>
<span>ลองจัดเซิร์ฟของตัวเองฟรี</span>
<ArrowRight className="w-3.5 h-3.5" />
</button>
</div>
</div>

{zoomCard && card && (
<div className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/85 backdrop-blur-md" role="dialog" aria-label={`การ์ด ${card.name} ขนาดใหญ่`} onClick={() => setZoomCard(false)}>
<div className="relative w-full max-w-sm" onClick={e => e.stopPropagation()}>
<span className="card-rarity-badge">{card.rarity}</span>
<img src={card.image} alt={card.name} onError={e => { e.currentTarget.src = '/cards/luma/back.svg'; }} className="img-fallback-bg w-full rounded-[24px] shadow-2xl" />
<div className="mt-3 text-center space-y-1">
<div className="text-lg font-extrabold text-white">{card.name}</div>
<p className="text-xs text-zinc-300 leading-relaxed">{card.blurb}</p>
</div>
<button type="button" onClick={() => setZoomCard(false)} aria-label="ปิดภาพขยาย" className="btn-glass absolute -top-3 -right-3 w-9 h-9 rounded-full flex items-center justify-center cursor-pointer">
<X className="w-4 h-4" />
</button>
</div>
</div>
)}
</section>
);
}
