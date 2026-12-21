import { useEffect, useState } from 'react';
import { BadgeCheck, Copy, Flame, Share2, ShoppingBag, Star, TicketPercent, Timer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { FreeImage } from '../components/FreeImage';
import { productImageUrl } from '../../lib/freeImages.js';

/** หน้าร้านสาธารณะ /shop/:slug */

interface ShopProduct {
  id: string; title: string; price: number; description?: string; image?: string;
  availableCount?: number; unlimited?: boolean; soldCount?: number; dropEndsAt?: string;
}
interface ShopPage {
  profile?: { slug: string; name?: string; displayName?: string; description?: string; tagline?: string; avatarUrl?: string; verified?: boolean };
  name?: string; slug?: string; description?: string;
  products?: ShopProduct[]; bestSellers?: ShopProduct[]; liveDrops?: ShopProduct[];
  reviews?: { rating: number; text?: string; comment?: string; createdAt?: string }[] | { averageRating: number | null; reviewCount: number; recent: { rating: number; text?: string; comment?: string; createdAt?: string }[] };
  reviewSummary?: { average: number | null; count: number };
  coupons?: { code: string; labelTh?: string; discountPercent?: number }[];
  publicCoupons?: { code: string; labelTh?: string }[];
  affiliate?: { ratePercent?: number; noteTh?: string };
  shareUrl?: string;
}

const NUMBER_TH = new Intl.NumberFormat('th-TH');
const DATE_TIME_TH = new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' });

function ProductCard({ product: p, badge, onBuy }: { product: ShopProduct; badge?: string; onBuy: (p: ShopProduct) => void }) {
  return (
    <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-4 space-y-2 min-w-0">
      <FreeImage src={p.image || productImageUrl(p.id, 800, 600)} alt={p.title} width={800} height={600} className="w-full aspect-[4/3] object-cover rounded-2xl" loading="lazy" />
      {badge && <div className="text-[10px] font-extrabold text-rose-300 inline-flex items-center gap-1"><Flame className="w-3 h-3" aria-hidden="true" />{badge}</div>}
      <h3 className="text-sm font-extrabold text-white break-words">{p.title}</h3>
      {p.description && <p className="text-xs text-zinc-400 leading-relaxed line-clamp-3 break-words">{p.description}</p>}
      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="font-mono tabular-nums font-extrabold text-white">฿{NUMBER_TH.format(Number(p.price))}</div>
        <button type="button" onClick={() => onBuy(p)} aria-label={`ซื้อ ${p.title}`}
          className="btn-glass min-h-[40px] px-4 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0">
          <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" /> ซื้อ
        </button>
      </div>
      {typeof p.soldCount === 'number' && p.soldCount > 0 && (
        <div className="text-[11px] text-zinc-500">ขายแล้ว {NUMBER_TH.format(p.soldCount)} ชิ้น จากออเดอร์จริง</div>
      )}
      {p.dropEndsAt && (
        <div className="text-[11px] text-amber-200 inline-flex items-center gap-1">
          <Timer className="w-3 h-3" aria-hidden="true" /> drop ถึง {DATE_TIME_TH.format(new Date(p.dropEndsAt))}
        </div>
      )}
    </article>
  );
}

export function PublicShopPage({ slug }: { slug: string }) {
  const { addToCart, showToast, navigate } = useApp();
  const [page, setPage] = useState<ShopPage | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [ref] = useState(() => new URLSearchParams(window.location.search).get('ref') || '');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/public-shop/${encodeURIComponent(slug)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`)
      .then(async r => { const d = await r.json(); if (!r.ok || !d?.ok) throw new Error(d?.error || 'ไม่พบร้านนี้'); return d; })
      .then(d => { if (alive) setPage(d.page || d.shop || d); })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : 'โหลดร้านไม่สำเร็จ'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [slug, ref]);

  if (loading) return <div className="max-w-6xl mx-auto px-4 py-8" role="status" aria-label="กำลังโหลดร้าน"><div className="h-24 sm:h-32 hero-cover-placeholder skeleton-block rounded-3xl border border-white/10" aria-hidden="true" /><p className="mt-3 text-xs text-zinc-400">กำลังโหลดหน้าร้าน…</p></div>;
  if (error || !page) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-3">
        <h1 className="text-xl font-extrabold text-white">ไม่พบหน้าร้านนี้</h1>
        <p className="text-sm text-zinc-400">{error || 'ลิงก์อาจเปลี่ยนหรือร้านปิดชั่วคราว'}</p>
        <button type="button" onClick={() => navigate('store')} className="btn-glass min-h-[40px] px-4 py-2 rounded-full text-xs font-bold cursor-pointer">ไปหน้าร้านหลัก</button>
      </div>
    );
  }

  const profile = page.profile || { slug, name: page.name || slug, description: page.description };
  const products = page.products || [];
  const best = page.bestSellers || [];
  const drops = page.liveDrops || [];
  const reviewObj = Array.isArray(page.reviews) ? null : page.reviews;
  const reviewList = Array.isArray(page.reviews) ? page.reviews : reviewObj?.recent || [];
  const avg = page.reviewSummary?.average ?? reviewObj?.averageRating ?? null;
  const reviewCount = page.reviewSummary?.count ?? reviewObj?.reviewCount ?? reviewList.length;
  const shareUrl = page.shareUrl || `${window.location.origin}/shop/${profile.slug}`;

  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: profile.displayName || profile.name || profile.slug, url: shareUrl });
      else { await navigator.clipboard.writeText(shareUrl); showToast('คัดลอกลิงก์ร้านแล้ว', 'success'); }
    } catch { /* ผู้ใช้ยกเลิกการแชร์ */ }
  };

  const buy = (p: ShopProduct) => {
    addToCart({
      id: p.id, title: p.title, category: 'ร้านสาธารณะ', price: p.price,
      badge: '', description: p.description || '', image: p.image || '',
      unlimited: Boolean(p.unlimited), availableCount: p.availableCount
    });
    showToast(`เพิ่ม ${p.title} ลงตะกร้าแล้ว`, 'success');
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-8">
      <header className="glass-panel rounded-[28px] p-6 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {profile.avatarUrl && <img src={profile.avatarUrl} alt="" width={56} height={56} className="w-14 h-14 rounded-2xl object-cover border border-white/15 shrink-0" />}
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-extrabold text-white flex items-center gap-1.5 break-words">
                {profile.displayName || profile.name}
                {profile.verified && <BadgeCheck className="w-5 h-5 text-[#5865F2]" aria-label="ร้านยืนยันแล้ว" />}
              </h1>
              <div className="text-xs text-zinc-400">/shop/{profile.slug}</div>
              {avg !== null && reviewCount > 0 ? (
                <div className="text-xs text-amber-200 inline-flex items-center gap-1 mt-1">
                  <Star className="w-3.5 h-3.5 fill-current" /> {avg.toFixed(1)} จาก {NUMBER_TH.format(reviewCount)} รีวิวจริง
                </div>
              ) : <div className="text-xs text-zinc-500 mt-1">ยังไม่มีรีวิวจากออเดอร์จริง</div>}
            </div>
          </div>
          <button type="button" onClick={() => void share()}
            className="btn-glass min-h-[40px] px-4 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0">
            <Share2 className="w-3.5 h-3.5" /> แชร์ร้าน
          </button>
        </div>
        {profile.description && <p className="text-sm text-zinc-300 leading-relaxed">{profile.description}</p>}
        {!!(page.publicCoupons || page.coupons)?.length && (
          <div className="flex flex-wrap gap-2">
            {(page.publicCoupons || page.coupons || []).map(c => (
              <button key={c.code} type="button"
                onClick={() => { void navigator.clipboard.writeText(c.code).then(() => showToast(`คัดลอกคูปอง ${c.code} แล้ว`, 'success')).catch(() => showToast(`คัดลอกไม่สำเร็จ พิมพ์โค้ด ${c.code} เองได้เลย`, 'warn')); }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3.5 py-1.5 text-xs font-bold text-emerald-100 cursor-pointer">
                <TicketPercent className="w-3.5 h-3.5" /> {c.code}{c.labelTh ? ` · ${c.labelTh}` : ''} <Copy className="w-3 h-3" />
              </button>
            ))}
          </div>
        )}
        {page.affiliate?.ratePercent ? (
          <p className="text-xs text-zinc-400">แนะนำเพื่อนรับค่าคอม {page.affiliate.ratePercent}% {page.affiliate.noteTh || 'จ่ายเป็นเครดิตในเว็บหลังออเดอร์สำเร็จ'}</p>
        ) : null}
      </header>

      {!!drops.length && (
        <section aria-label="Live drop" className="space-y-3">
          <h2 className="text-base font-extrabold text-white">Live drop ตอนนี้</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{drops.map(p => <ProductCard key={p.id} product={p} badge="LIVE DROP" onBuy={buy} />)}</div>
        </section>
      )}
      {!!best.length && (
        <section aria-label="สินค้าขายดี" className="space-y-3">
          <h2 className="text-base font-extrabold text-white">สินค้าขายดีจากออเดอร์จริง</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{best.map(p => <ProductCard key={p.id} product={p} badge="ขายดี" onBuy={buy} />)}</div>
        </section>
      )}
      <section aria-label="สินค้าทั้งหมด" className="space-y-3">
        <h2 className="text-base font-extrabold text-white">สินค้าทั้งหมด</h2>
        {products.length
          ? <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{products.map(p => <ProductCard key={p.id} product={p} onBuy={buy} />)}</div>
          : <p className="text-sm text-zinc-400">ร้านนี้ยังไม่มีสินค้าพร้อมขาย</p>}
      </section>

      {!!reviewList.length && (
        <section aria-label="รีวิวลูกค้า" className="space-y-3">
          <h2 className="text-base font-extrabold text-white">รีวิวจากลูกค้าจริง</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {reviewList.slice(0, 8).map((r, i) => (
              <blockquote key={i} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-1">
                <div className="text-amber-300 text-xs" role="img" aria-label={`คะแนน ${Math.max(0, Math.min(5, Math.round(r.rating)))} จาก 5 ดาว`}>{'★'.repeat(Math.max(0, Math.min(5, Math.round(r.rating))))}</div>
                <p className="text-sm text-zinc-200 leading-relaxed">{r.text || r.comment || ''}</p>
              </blockquote>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
