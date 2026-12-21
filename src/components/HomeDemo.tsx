import { useEffect, useRef, useState} from 'react';
import { CARD_BACK_URL, cardImageUrl } from '../../lib/freeImages.js';
import { BRAND_AVATAR_URL } from '../utils/brand';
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
{ weight: 60, card: { name: 'พราว นักเก็บแสงดาว', image: cardImageUrl('luma_prao'), rarity: 'ธรรมดา 60%', rarityRank: 0, blurb: 'เก็บแสงที่หล่นจากหลังคาเมืองใส่ขวดแก้วทุกเช้า', cardCls: 'from-zinc-500/25 via-white/[0.06] to-zinc-800/40 border-white/15', badgeCls: 'bg-zinc-500/25 text-zinc-100 border-white/20' } },
{ weight: 25, card: { name: 'นารา นักวาดแผนที่เมฆ', image: cardImageUrl('luma_nara'), rarity: 'ไม่ธรรมดา 25%', rarityRank: 1, blurb: 'แผนที่ของเธอเปลี่ยนทุกครั้งที่ลมเปลี่ยนทิศ', cardCls: 'from-emerald-500/30 via-white/[0.06] to-emerald-900/40 border-emerald-400/35', badgeCls: 'bg-emerald-500/25 text-emerald-100 border-emerald-400/40' } },
{ weight: 10, card: { name: 'ฝ่าพายุเมฆม่วง', image: cardImageUrl('port_storm'), rarity: 'หายาก 10%', rarityRank: 2, blurb: 'ทั้งท่าเรือหยุดดูเรือลำเดียวฝ่าพายุ', cardCls: 'from-sky-500/30 via-white/[0.06] to-blue-900/40 border-sky-400/35', badgeCls: 'bg-sky-500/25 text-sky-100 border-sky-400/40' } },
{ weight: 4, card: { name: 'เรือตำนานแห่งท่าเมฆ', image: cardImageUrl('port_legend'), rarity: 'ตำนาน 4%', rarityRank: 3, blurb: 'เรือที่ไม่มีวันจอด เพราะเมืองทั้งเมืองรอแสงจากมัน', cardCls: 'from-amber-500/30 via-white/[0.06] to-yellow-900/40 border-amber-400/40', badgeCls: 'bg-amber-500/25 text-amber-100 border-amber-400/40' } },
{ weight: 1, card: { name: 'พราวใต้ฟ้าชมพู', image: cardImageUrl('luma_pink_sky'), rarity: 'แสงชมพูเหนือเมือง 1%', rarityRank: 4, blurb: 'แสงชมพูทั้งเมืองรวมกันในขวดเดียว', cardCls: 'from-rose-500/35 via-pink-400/15 to-rose-900/40 border-rose-400/50', badgeCls: 'bg-rose-500/30 text-rose-50 border-rose-300/50' } }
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
const revealTimer = useRef<number | undefined>(undefined);

useEffect(() => () => window.clearTimeout(revealTimer.current), []);

// รูปการ์ดตัวอย่างโหลดเก็บไว้ก่อน ตอนเฉลยจะได้ชัดทันทีไม่ค้างเบลอระหว่างโหลด
useEffect(() => {
CAT_POOL.forEach(({ card: poolCard }) => { const preload = new Image(); preload.src = poolCard.image; });
}, []);

// ภาพขยายกด Esc ปิดได้ ไม่ต้องเล็งปุ่มปิดอย่างเดียว
useEffect(() => {
if (!zoomCard) return;
const onKeyDown = (e: KeyboardEvent) => {
if (e.key === 'Escape') setZoomCard(false);
};
window.addEventListener('keydown', onKeyDown);
return () => window.removeEventListener('keydown', onKeyDown);
}, [zoomCard]);

const template = DEMO_TEMPLATES.find(t => t.id === templateId)?? DEMO_TEMPLATES[0];

const openPack = () => {
const next = drawCat();
setRevealing(true);
setCard(next);
window.clearTimeout(revealTimer.current);
revealTimer.current = window.setTimeout(() => setRevealing(false), 650);
setOpened(count => count + 1);
setBestRank(rank => Math.max(rank, next.rarityRank));
};

return (
<section aria-label="เดโมทดลองเล่นบนหน้าแรก" className="py-7 border-b border-white/10 space-y-6">
<div className="space-y-1.5">
<h2 className="text-xl sm:text-2xl font-extrabold text-white flex items-center gap-2">
<Sparkles className="w-5 h-5 text-pink-300 shrink-0" />
<span>ลองเล่นก่อน ไม่ต้องสมัคร</span>
</h2>
<p className="text-sm text-zinc-300 leading-relaxed max-w-2xl">
ลองเปิดการ์ดและสลับดูโครงเซิร์ฟตัวอย่างได้เลย เข้าหน้าจัดเซิร์ฟแล้วแก้ชื่อห้อง สี และยศต่อได้ทั้งหมด
</p>
</div>

<div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-10 items-start">
{/* Cat card pack demo */}
<div className="flex flex-col gap-4 min-w-0">
<div className="flex items-baseline justify-between gap-3">
<h3 className="text-base font-bold text-white">ซองการ์ดตัวอย่าง</h3>
<span className="text-xs text-zinc-300 shrink-0 tabular-nums">
เปิดแล้ว {opened} ซอง
{bestRank >= 0 && <> · ดีสุด {CAT_POOL.find(e => e.card.rarityRank === bestRank)?.card.rarity}</>}
</span>
</div>

<div
key={opened}
className={`home-demo-pop flex-1 rounded-2xl border bg-gradient-to-br p-5 flex flex-col items-center justify-center text-center gap-2.5 min-h-[160px] sm:min-h-[210px] ${
card? card.cardCls: 'from-pink-500/15 via-white/[0.03] to-violet-900/20 border-white/12'
}`}
aria-live="polite"
>
{card? (
<>
<button type="button" onClick={() => !revealing && setZoomCard(true)} aria-label={`ขยายการ์ด ${card.name}`} className="relative block cursor-pointer rounded-xl">
<img src={revealing ? CARD_BACK_URL : card.image} alt={revealing ? 'ซองกำลังเปล่งแสง' : card.name} width={600} height={840} decoding="async" onError={e => { if (!e.currentTarget.src.endsWith(CARD_BACK_URL)) e.currentTarget.src = CARD_BACK_URL; }} className={`img-fallback-bg w-28 sm:w-36 rounded-xl shadow-lg transition-[transform,filter] duration-700 ${revealing ? 'scale-105 brightness-125' : 'scale-100 brightness-100'}`} />
<span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-xs font-medium text-white"><ZoomIn className="w-3 h-3" />ขยาย</span>
</button>
<div className="text-base font-bold text-white">{card.name}</div>
<span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${card.badgeCls}`}>
{card.rarity}
</span>
<p className="text-xs sm:text-[13px] text-zinc-200 leading-relaxed max-w-[300px]">{card.blurb}</p>
</>
): (
<>
<img src={cardImageUrl('back')} alt="หลังการ์ดลูมาดริฟต์" width={600} height={840} className="img-fallback-bg w-28 sm:w-36 rounded-xl shadow-lg" />
<div className="text-base font-bold text-white">ยังไม่ได้เปิดซอง</div>
<p className="text-xs sm:text-[13px] text-zinc-300 leading-relaxed max-w-[300px]">
สุ่มชมภาพการ์ดต้นฉบับ 24 แบบจากชุดลูมาดริฟต์
</p>
</>
)}
</div>

<div className="flex flex-wrap items-center gap-3">
<button
type="button"
onClick={openPack}
className="btn-glow-white w-full sm:w-auto min-h-[48px] px-5 py-2.5 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
>
<RotateCcw className="w-3.5 h-3.5" />
<span>{card? 'เปิดอีกซอง': 'เปิดซองตัวอย่าง'}</span>
</button>
{onPlayCards && (
<button type="button" onClick={onPlayCards} className="w-full sm:w-auto min-h-[44px] py-2 text-xs font-semibold text-zinc-200 hover:text-white underline decoration-white/25 underline-offset-4 inline-flex items-center justify-center sm:justify-start gap-1 cursor-pointer">
<span>ไปเล่นเกมการ์ดจริง</span>
<ArrowRight className="w-3.5 h-3.5" />
</button>
)}
</div>
<p className="text-xs text-zinc-400">
ตัวอย่างหน้าแรก ไม่ผูกบัญชีและไม่มีรางวัลจริง
</p>
</div>

{/* Mini server-structure preview */}
<div className="flex flex-col gap-4 min-w-0 lg:border-l lg:border-white/10 lg:pl-10">
<h3 className="text-base font-bold text-white">ตัวอย่างโครงเซิร์ฟที่ AI ร่างให้</h3>

<div className="flex items-center gap-1 border-b border-white/10 overflow-x-auto" role="tablist" aria-label="เลือกสถานการณ์ตัวอย่าง">
{SCENARIO_TABS.map(tab => (
<button
key={tab.id}
type="button"
role="tab"
aria-selected={scenario === tab.id}
onClick={() => setScenario(tab.id)}
className={`relative min-h-[40px] px-3 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
scenario === tab.id ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
}`}
>
{tab.label}
{scenario === tab.id && (
<span aria-hidden="true" className="absolute inset-x-1.5 bottom-0 h-0.5 rounded-full bg-pink-400" />
)}
</button>
))}
</div>

{scenario === 'structure' && (
<>
<div className="flex flex-wrap gap-2" role="tablist" aria-label="เลือกเทมเพลตตัวอย่าง">
{DEMO_TEMPLATES.map(tpl => (
<button
key={tpl.id}
type="button"
role="tab"
aria-selected={templateId === tpl.id}
onClick={() => setTemplateId(tpl.id)}
className={`min-h-[40px] px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
templateId === tpl.id
? 'bg-white text-zinc-950'
: 'bg-white/[0.05] text-zinc-300 hover:bg-white/10'
}`}
>
{tpl.label}
</button>
))}
</div>

<div key={template.id} className="home-demo-pop rounded-2xl border border-white/10 bg-[#12121a] p-4 space-y-3 min-w-0">
<p className="text-xs text-pink-200 leading-relaxed break-words">
{template.prompt}
</p>
<div className="flex items-center gap-2 text-sm font-bold text-white border-b border-white/10 pb-2.5">
<img src={BRAND_AVATAR_URL} alt="" width={24} height={24} className="h-6 w-6 rounded-lg shrink-0" />
<span>{template.serverName}</span>
</div>
<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
{template.categories.map(cat => (
<div key={cat.name || 'voice'} className="min-w-0">
{cat.name && <div className="text-xs font-semibold text-zinc-400">{cat.name}</div>}
<ul className="mt-1 space-y-1">
{cat.channels.map(ch => (
<li key={ch.name} className="flex items-center gap-1.5 text-xs text-zinc-200 min-w-0">
{ch.voice? (
<Volume2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
): (
<Hash className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
)}
<span>{ch.name}</span>
</li>
))}
</ul>
</div>
))}
</div>
<div className="flex flex-wrap gap-x-3 gap-y-1.5 pt-2 border-t border-white/[0.08]">
{template.roles.map(role => (
<span
key={role.name}
className="inline-flex items-center gap-1.5 text-xs text-zinc-300"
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
<div key="panel" className="home-demo-pop rounded-2xl border border-white/10 bg-[#12121a] p-4 space-y-3 min-w-0">
<div className="text-sm font-bold text-white">แผงปุ่มใน Discord</div>
<p className="text-xs text-zinc-300 leading-relaxed">สมาชิกกดปุ่มได้เอง ไม่ต้องพิมพ์คำสั่ง ลองกดดูข้อความตอบกลับ</p>
<div className="flex flex-wrap gap-2">
{PANEL_BUTTONS.map(btn => (
<button key={btn.id} type="button" aria-pressed={panelReply === btn.reply} onClick={() => setPanelReply(btn.reply)} className="min-h-[40px] rounded-lg bg-[#5865F2] hover:bg-[#4752c4] px-3.5 py-2 text-xs font-bold text-white cursor-pointer transition-colors">
{btn.label}
</button>
))}
</div>
{panelReply ? (
<p role="status" className="rounded-xl bg-emerald-500/12 border border-emerald-400/25 px-3 py-2 text-xs text-emerald-100 leading-relaxed">{panelReply}</p>
) : (
<p className="text-xs text-zinc-400">ตัวอย่างจำลอง ตั้งค่าจริงได้ในหน้าบอท</p>
)}
</div>
)}

{scenario === 'shop' && (
<div key="shop" className="home-demo-pop rounded-2xl border border-white/10 bg-[#12121a] divide-y divide-white/[0.08] px-4 py-1 min-w-0">
{SHOP_ROWS.map(row => (
<div key={row.name} className="flex items-center justify-between gap-3 py-3">
<div className="min-w-0">
<div className="text-sm font-semibold text-white">{row.name}</div>
<div className="text-xs text-zinc-400">{row.note}</div>
</div>
<span className="font-mono tabular-nums text-sm font-bold text-white shrink-0">{row.price}</span>
</div>
))}
<p className="py-2.5 text-xs text-zinc-400">ราคาและระยะเวลาเจ้าของเซิร์ฟตั้งเองได้</p>
</div>
)}

<div>
<button
type="button"
onClick={onTryBuilder}
className="btn-glass w-full sm:w-auto min-h-[48px] px-5 py-2.5 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
>
<span>ลองจัดเซิร์ฟของตัวเองฟรี</span>
<ArrowRight className="w-3.5 h-3.5" />
</button>
</div>
</div>
</div>

{zoomCard && card && (
<div className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/85 backdrop-blur-md" role="dialog" aria-modal="true" aria-label={`การ์ด ${card.name} ขนาดใหญ่`} onClick={() => setZoomCard(false)}>
<div className="relative w-full max-w-sm" onClick={e => e.stopPropagation()}>
<span className="card-rarity-badge">{card.rarity}</span>
<img src={card.image} alt={card.name} width={600} height={840} decoding="async" fetchPriority="high" onError={e => { if (!e.currentTarget.src.endsWith(CARD_BACK_URL)) e.currentTarget.src = CARD_BACK_URL; }} className="img-fallback-bg w-full rounded-[24px] shadow-2xl" />
<div className="mt-3 text-center space-y-1">
<div className="text-lg font-extrabold text-white">{card.name}</div>
<p className="text-xs text-zinc-300 leading-relaxed">{card.blurb}</p>
</div>
<button type="button" onClick={() => setZoomCard(false)} aria-label="ปิดภาพขยาย" className="btn-glass absolute -top-3 -right-3 w-10 h-10 rounded-full flex items-center justify-center cursor-pointer">
<X className="w-4 h-4" />
</button>
</div>
</div>
)}
</section>
);
}
