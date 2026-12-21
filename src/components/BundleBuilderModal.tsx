import { useMemo, useState } from 'react';
import { X, Layers, Check, ShoppingBag, Sparkles } from 'lucide-react';
import type { StockProduct } from '../types';
import { useApp } from '../context/AppContext';
import { resolveProductImage } from '../utils/productMedia';
import { computeBundleSummary } from '../utils/bundleRules';

interface BundleBuilderModalProps {
  open: boolean;
  onClose: () => void;
  products: StockProduct[];
}

export function BundleBuilderModal({ open, onClose, products }: BundleBuilderModalProps) {
  const { addToCart, setCartDrawerOpen, showToast } = useApp();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const selectedProducts = useMemo(
    () => products.filter(p => selectedIds.includes(p.id)),
    [products, selectedIds]
  );

  const summary = useMemo(
    () => computeBundleSummary(selectedProducts.map(p => Number(p.effectivePrice ?? p.price))),
    [selectedProducts]
  );

  if (!open) return null;

  const toggleProduct = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const handleAddBundleToCart = () => {
    if (!selectedProducts.length) return;
    for (const p of selectedProducts) {
      addToCart(p);
    }
    onClose();
    setCartDrawerOpen(true);
    showToast(
      summary.discountPercent > 0
        ? `เพิ่มเซ็ต ${selectedProducts.length} ชิ้นลงตะกร้าแล้ว (รับส่วนลดเซ็ตแนะนำ ${summary.discountPercent}%)`
        : `เพิ่ม ${selectedProducts.length} รายการลงตะกร้าแล้ว`,
      'success'
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 overflow-y-auto"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-[#0e1017] border border-white/15 shadow-[0_28px_68px_rgba(0,0,0,0.8)] w-full max-w-4xl rounded-[28px] p-5 sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
          <div>
            <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
              <Layers className="w-5 h-5 text-sky-300" />
              <span>จัดเซ็ตสินค้า</span>
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              2 ชิ้นลด 5% · 3 ชิ้นขึ้นไปลด 12% (สูงสุด ฿250)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างจัดเซ็ต"
            className="btn-glass w-9 h-9 rounded-full flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tier Progress Bar */}
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-white inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>{summary.nextTierHint}</span>
            </span>
            <span className="font-mono font-bold text-emerald-300 tabular-nums">
              {summary.itemCount} / 3 ชิ้น
            </span>
          </div>
          <div className="h-2 rounded-full bg-black/55 overflow-hidden border border-white/10">
            <div
              className="h-full bg-gradient-to-r from-sky-400 via-amber-300 to-emerald-400 transition-[width] duration-300"
              style={{ width: `${summary.progressPercent}%` }}
            />
          </div>
        </div>

        {/* Product Picker Grid */}
        {products.length === 0 ? (
          <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-8 text-center text-xs text-zinc-400">
            ยังไม่มีสินค้าพร้อมจัดเซ็ตในขณะนี้
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[340px] overflow-y-auto pr-1">
            {products.map(p => {
              const selected = selectedIds.includes(p.id);
              const price = Number(p.effectivePrice ?? p.price);
              const outOfStock = !p.unlimited && Number(p.availableCount ?? 0) <= 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={outOfStock}
                  onClick={() => toggleProduct(p.id)}
                  className={`text-left rounded-2xl border p-3 flex items-center gap-3 transition-colors ${
                    outOfStock
                      ? 'bg-white/[0.02] border-white/10 opacity-45 cursor-not-allowed'
                      : selected
                        ? 'bg-emerald-500/15 border-emerald-400/60 cursor-pointer'
                        : 'bg-white/[0.035] border-white/10 hover:bg-white/[0.08] cursor-pointer'
                  }`}
                >
                  <img
                    src={resolveProductImage(p.id, p.image, p.category)}
                    alt={p.title}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-xl object-cover shrink-0 bg-zinc-950"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-bold text-white truncate">{p.title}</div>
                    <div className="text-xs font-mono text-emerald-300 tabular-nums mt-0.5">
                      ฿{price.toLocaleString('th-TH')}
                    </div>
                  </div>
                  <div
                    className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 ${
                      selected
                        ? 'bg-emerald-400 border-emerald-300 text-zinc-950'
                        : 'border-white/25 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Footer Totals */}
        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5 text-xs">
            <div className="text-zinc-400">
              ราคารวมปกติ <span className="font-mono tabular-nums text-zinc-200">฿{summary.subtotal.toLocaleString('th-TH')}</span>
              {summary.discountAmount > 0 && (
                <span className="ml-2 text-emerald-300 font-bold">
                  (ประหยัด ฿{summary.discountAmount.toLocaleString('th-TH')} · -{summary.discountPercent}%)
                </span>
              )}
            </div>
            <div className="text-base font-extrabold text-white font-mono tabular-nums">
              ประมาณการสุทธิ ฿{summary.finalTotal.toLocaleString('th-TH')}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="btn-glass px-4 py-2.5 rounded-full text-xs font-semibold cursor-pointer"
              >
                ล้างที่เลือก
              </button>
            )}
            <button
              type="button"
              disabled={!selectedProducts.length}
              onClick={handleAddBundleToCart}
              className="btn-glow-white px-5 py-2.5 rounded-full text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>เพิ่มทั้งเซ็ตลงตะกร้า</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
