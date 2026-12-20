import { useState} from 'react';
import { ArrowRight, Hash, RotateCcw, Sparkles, Volume2} from 'lucide-react';

/**
* เดโมกดเล่นได้บนหน้าแรก — React state ล้วน ไม่เรียก API
* 1) เปิดการ์ดลูมาดริฟต์ต้นฉบับของ meovvverse (สุ่มระดับหายาก)
* 2) มินิพรีวิวโครงเซิร์ฟ Discord เปลี่ยนตามเทมเพลตที่เลือก
*/

interface CatCard {
name: string;
emoji: string;
rarity: string;
rarityRank: number;
blurb: string;
cardCls: string;
badgeCls: string;
}

const CAT_POOL: { weight: number; card: CatCard}[] = [
{
weight: 46,
card: {
name: 'น้องโมจิ',
emoji: '🐱',
rarity: 'ธรรมดา',
rarityRank: 0,
blurb: 'แมวหน้าร้านตัวแรก ชอบนอนเฝ้าตะกร้าสินค้า',
cardCls: 'from-zinc-500/25 via-white/[0.06] to-zinc-800/40 border-white/15',
badgeCls: 'bg-zinc-500/25 text-zinc-100 border-white/20'
}
},
{
weight: 30,
card: {
name: 'น้องพุดดิ้ง',
emoji: '😺',
rarity: 'หายาก',
rarityRank: 1,
blurb: 'ยิ้มเก่ง ต้อนรับสมาชิกใหม่เข้าห้องแนะนำตัวทุกวัน',
cardCls: 'from-sky-500/30 via-white/[0.06] to-blue-900/40 border-sky-400/35',
badgeCls: 'bg-sky-500/25 text-sky-100 border-sky-400/40'
}
},
{
weight: 15,
card: {
name: 'น้องชาไทย',
emoji: '🐈',
rarity: 'เอพิค',
rarityRank: 2,
blurb: 'ผู้ดูแลห้องคาเฟ่ ชงชาเก่งและจัดโต๊ะคุยเป็นระเบียบ',
cardCls: 'from-violet-500/30 via-white/[0.06] to-purple-900/40 border-violet-400/35',
badgeCls: 'bg-violet-500/25 text-violet-100 border-violet-400/40'
}
},
{
weight: 7,
card: {
name: 'น้องนิลกาฬ',
emoji: '🐈‍⬛',
rarity: 'ตำนาน',
rarityRank: 3,
blurb: 'แมวดำผู้พิทักษ์ ตรวจตั๋วและกันสแปมตอนดึก',
cardCls: 'from-amber-500/30 via-white/[0.06] to-yellow-900/40 border-amber-400/40',
badgeCls: 'bg-amber-500/25 text-amber-100 border-amber-400/40'
}
},
{
weight: 2,
card: {
name: 'น้องเมี้ยวชมพู',
emoji: '😻',
rarity: 'แมวชมพูในตำนาน',
rarityRank: 4,
blurb: 'มาสคอตประจำ meovvverse เจอตัวยากที่สุดในซองนี้',
cardCls: 'from-rose-500/35 via-pink-400/15 to-rose-900/40 border-rose-400/50',
badgeCls: 'bg-rose-500/30 text-rose-50 border-rose-300/50'
}
}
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
name: '',
channels: [{ name: 'ตารางซ้อม'}, { name: 'ผลแข่ง'}, { name: 'รับสมัครสมาชิก'}]
},
{
name: '',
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

export function HomeDemo({ onTryBuilder}: { onTryBuilder: () => void}) {
const [card, setCard] = useState<CatCard | null>(null);
const [opened, setOpened] = useState(0);
const [bestRank, setBestRank] = useState(-1);
const [templateId, setTemplateId] = useState(DEMO_TEMPLATES[0].id);

const template = DEMO_TEMPLATES.find(t => t.id === templateId)?? DEMO_TEMPLATES[0];

const openPack = () => {
const next = drawCat();
setCard(next);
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
<div className="text-6xl leading-none" aria-hidden="true">
{card.emoji}
</div>
<div className="text-base font-extrabold text-white">{card.name}</div>
<span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${card.badgeCls}`}>
{card.rarity}
</span>
<p className="text-xs text-zinc-300 leading-relaxed max-w-[280px]">{card.blurb}</p>
</>
): (
<>
<div className="text-6xl leading-none" aria-hidden="true">
🐾
</div>
<div className="text-base font-extrabold text-white">ซองยังไม่เปิด</div>
<p className="text-xs text-zinc-300 leading-relaxed max-w-[280px]">
ข้างในมีแมว 5 ระดับ ตั้งแต่ธรรมดาถึงแมวชมพูในตำนาน ลุ้นดูว่าจะได้ตัวไหน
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
</div>

{/* Mini server-structure preview */}
<div className="rounded-[22px] bg-white/[0.03] border border-white/10 p-4 sm:p-5 flex flex-col gap-4 min-w-0">
<h3 className="text-sm font-extrabold text-white">พิมพ์บอก AI แล้วโครงเซิร์ฟหน้าตาแบบนี้</h3>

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
💬 {template.prompt}
</div>
<div className="text-sm font-extrabold text-white truncate">🐱 {template.serverName}</div>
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
</section>
);
}
