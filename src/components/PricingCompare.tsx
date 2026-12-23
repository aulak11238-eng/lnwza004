import { ArrowRight, CheckCircle2, Crown } from 'lucide-react';

/**
 * ตารางราคาเทียบ 3 ช่องบนหน้าแรก: ฟรี / Pro 149 บาท/เดือน / Studio 399 บาท/เดือน
 */

interface PricingTier {
  id: 'free' | 'pro' | 'studio';
  name: string;
  priceLabel: string;
  tagline: string;
  features: string[];
  ctaLabel: string;
  highlighted?: boolean;
}

const TIERS: PricingTier[] = [
  {
    id: 'free',
    name: 'ฟรี',
    priceLabel: '0 บาท',
    tagline: 'เริ่มจัดเซิร์ฟแรกได้เลย ไม่ต้องผูกบัตร',
    features: [
      'พิมพ์บอกว่าอยากได้ห้องแบบไหน ระบบร่างโครงเซิร์ฟให้จากแบบพื้นฐาน',
      'เห็นรายการห้องและยศก่อนสร้างจริงทุกครั้ง',
      'ยืนยันก่อนแก้ และกดย้อนกลับได้',
      'ห้องต้อนรับสมาชิกและกฎเซิร์ฟพื้นฐาน'
    ],
    ctaLabel: 'ลองจัดเซิร์ฟฟรี'
  },
  {
    id: 'pro',
    name: 'Pro',
    priceLabel: '149 บาท/เดือน',
    tagline: 'สำหรับร้านและคอมมูนิตี้ที่เริ่มขายจริง',
    features: [
      'ทุกอย่างในแพ็กฟรี',
      'เทมเพลตพรีเมียมร้านค้า ตั๋วสั่งซื้อ และห้องรีวิว',
      'ระบบขายยศและร้านประจำเซิร์ฟของคุณ',
      'แต่งการ์ดประกาศร้าน สี และปุ่มกดได้เอง',
      'โควตาใช้จัดเซิร์ฟมากกว่าแพ็กฟรี'
    ],
    ctaLabel: 'เลือกแพ็ก Pro ในร้าน',
    highlighted: true
  },
  {
    id: 'studio',
    name: 'Studio',
    priceLabel: '399 บาท/เดือน',
    tagline: 'สำหรับทีมที่ดูแลหลายเซิร์ฟหลายร้าน',
    features: [
      'ทุกอย่างในแพ็ก Pro',
      'ดูแลหลายเซิร์ฟและหลายร้านในบัญชีเดียว',
      'ตั้งชื่อบอท สียศ และแบรนด์แยกเฉพาะเซิร์ฟ',
      'คูปอง สมาชิก และรายงานยอดขายของร้าน',
      'ช่องทางช่วยเหลือด่วนจากทีมงาน'
    ],
    ctaLabel: 'เลือกแพ็ก Studio ในร้าน'
  }
];

export function PricingCompare({
  onStartFree,
  onChoosePaid
}: {
  onStartFree: () => void;
  onChoosePaid: (tier: 'pro' | 'studio') => void;
}) {
  return (
    <section aria-label="ตารางราคาแพ็กเกจ" className="py-8 border-t border-white/10 space-y-6">
      <div className="space-y-1.5">
        <h2 className="text-xl sm:text-2xl font-extrabold text-white">ราคาเดียว ชัดตั้งแต่หน้าแรก</h2>
        <p className="text-sm text-zinc-300 leading-relaxed max-w-2xl">
          เริ่มฟรีก่อนได้ อัปเกรดทีหลังเมื่อเซิร์ฟเริ่มขายจริง จ่ายผ่านซองอั่งเปา TrueMoney สลิปโอนเงิน หรือกระเป๋าเงินในเว็บ
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
        {TIERS.map(tier => (
          <article
            key={tier.id}
            className={`rounded-2xl border p-5 flex flex-col gap-4 min-w-0 ${
              tier.highlighted
                ? 'bg-pink-500/[0.06] border-pink-400/35'
                : 'bg-white/[0.02] border-white/10'
            }`}
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-white">{tier.name}</h3>
                {tier.highlighted && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-pink-200 bg-pink-500/20 rounded-full px-2.5 py-0.5">
                    <Crown className="w-3 h-3" />
                    แนะนำ
                  </span>
                )}
              </div>
              <div className="text-2xl font-extrabold text-white tabular-nums">{tier.priceLabel}</div>
              <p className="text-xs text-zinc-300 leading-relaxed">{tier.tagline}</p>
            </div>

            <ul className="space-y-2.5 flex-1">
              {tier.features.map(feature => (
                <li key={feature} className="flex items-start gap-2 text-[13px] text-zinc-200 leading-relaxed">
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 mt-0.5 ${tier.highlighted ? 'text-pink-300' : 'text-emerald-300'}`}
                  />
                  <span className="min-w-0">{feature}</span>
                </li>
              ))}
            </ul>

            <button
              type="button"
              onClick={tier.id === 'free' ? onStartFree : () => onChoosePaid(tier.id as 'pro' | 'studio')}
              className={`w-full py-2.5 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                tier.highlighted ? 'btn-glow-white' : 'btn-glass'
              }`}
            >
              <span>{tier.ctaLabel}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
