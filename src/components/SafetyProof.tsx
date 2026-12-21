import { CheckCircle2, GitCompare, ShieldCheck, Undo2 } from 'lucide-react';

/**
 * ส่วนหลักฐานความปลอดภัยบนหน้าแรก:
 * เห็นรายการก่อนสร้าง / ยืนยันก่อนแก้ / ย้อนกลับได้ / บอทไม่ขอสิทธิ์ผู้ดูแลสูงสุด
 */

const SAFETY_ITEMS = [
  {
    icon: GitCompare,
    title: 'เห็นรายการก่อนสร้าง',
    detail: 'ก่อนแตะเซิร์ฟจริง ระบบโชว์รายการห้อง หมวด และยศที่จะเพิ่มหรือเปลี่ยน ให้อ่านเทียบก่อนทุกครั้ง'
  },
  {
    icon: CheckCircle2,
    title: 'ยืนยันก่อนแก้เสมอ',
    detail: 'AI ร่างให้อย่างเดียว การสร้างหรือแก้ไขเซิร์ฟเกิดขึ้นหลังคุณกดยืนยันเองเท่านั้น'
  },
  {
    icon: Undo2,
    title: 'ย้อนกลับได้',
    detail: 'จัดแล้วไม่ชอบ กดย้อนกลับเพื่อคืนโครงเซิร์ฟกลับสภาพก่อนหน้า ไม่ต้องไล่ลบห้องเองทีละห้อง'
  },
  {
    icon: ShieldCheck,
    title: 'บอทไม่ขอสิทธิ์ผู้ดูแลสูงสุด',
    detail: 'เชิญบอทด้วยสิทธิ์เท่าที่จำเป็นสำหรับงานจัดเซิร์ฟ ไม่ต้องมอบสิทธิ์ผู้ดูแลสูงสุดให้ทั้งเซิร์ฟ'
  }
];

export function SafetyProof() {
  return (
    <section aria-label="ความปลอดภัยก่อนจัดเซิร์ฟ" className="glass-panel rounded-[28px] p-5 sm:p-7 space-y-5 overflow-hidden">
      <div className="space-y-1.5">
        <h2 className="text-lg sm:text-xl font-extrabold text-white flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-300 shrink-0" />
          <span>เซิร์ฟของคุณ คุณคุมทุกขั้นตอน</span>
        </h2>
        <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
          ให้ AI ช่วยร่างได้ แต่ไม่มีอะไรเปลี่ยนในเซิร์ฟจริงโดยที่คุณไม่เห็นและไม่กดยืนยันก่อน
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {SAFETY_ITEMS.map(item => (
          <article key={item.title} className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-2 min-w-0">
            <item.icon className="w-5 h-5 text-rose-300" />
            <h3 className="text-sm font-extrabold text-white">{item.title}</h3>
            <p className="text-xs text-zinc-400 leading-relaxed">{item.detail}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
