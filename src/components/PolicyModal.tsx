import React, { useState } from 'react';
import { X, FileText, ShieldCheck, RefreshCw } from 'lucide-react';

export type PolicyTab = 'terms' | 'refund' | 'privacy';

interface PolicyModalProps {
  open: boolean;
  initialTab?: PolicyTab;
  onClose: () => void;
}

const TABS: { id: PolicyTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'terms', label: 'เงื่อนไขการใช้งาน', icon: FileText },
  { id: 'refund', label: 'การคืนเงิน / เคลมประกัน', icon: RefreshCw },
  { id: 'privacy', label: 'ความเป็นส่วนตัว', icon: ShieldCheck }
];

export const PolicyModal: React.FC<PolicyModalProps> = ({ open, initialTab = 'terms', onClose }) => {
  const [tab, setTab] = useState<PolicyTab>(initialTab);

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="ข้อตกลงและนโยบาย"
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-white/10 bg-[#141118] text-zinc-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 className="text-base font-semibold text-white">ข้อตกลงและนโยบายการใช้บริการ</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white transition"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-2 px-5 pt-4 border-b border-white/10 overflow-x-auto">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition ${
                  active
                    ? 'border-pink-500 text-pink-300'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            );
          })}
        </div>

        <div className="p-5 max-h-[65vh] overflow-y-auto space-y-4 text-sm text-zinc-300 leading-relaxed">
          {tab === 'terms' && (
            <>
              <p className="text-zinc-200 font-medium">1. ขอบเขตการใช้งาน</p>
              <p>
                meovv Studio ให้บริการออกแบบเซิร์ฟเวอร์ Discord, บอทดูแลเซิร์ฟเวอร์, ระบบร้านค้าอัตโนมัติ และสินค้าดิจิทัลสำหรับบัญชี Discord ที่คุณเป็นเจ้าของหรือได้รับสิทธิ์ดูแลเท่านั้น
              </p>
              <p className="text-zinc-200 font-medium">2. การใช้งานอย่างเหมาะสม</p>
              <p>
                ห้ามนำระบบไปใช้ส่งสแปม หลอกลวง หรือละเมิดข้อตกลงของ Discord หากตรวจพบการทุจริต เช่น สลิปปลอม หรือการดึงซองซ้ำ ทีมงานขอสงวนสิทธิ์ระงับบัญชีร้านค้าโดยไม่แจ้งล่วงหน้า
              </p>
              <p className="text-zinc-200 font-medium">3. ความรับผิดชอบต่อบัญชี</p>
              <p>
                โปรดเก็บรหัสใบเสร็จและลิงก์คำสั่งซื้อไว้เป็นความลับ และตรวจสอบรายละเอียดสินค้าก่อนกดชำระเงินทุกครั้ง
              </p>
            </>
          )}

          {tab === 'refund' && (
            <>
              <p className="text-zinc-200 font-medium">1. เงื่อนไขการเคลมประกันสินค้า</p>
              <p>
                สินค้าประเภทดิจิทัล/ไอดี/รหัสที่ระบุระยะเวลารับประกัน สามารถแจ้งเคลมผ่านหน้าใบเสร็จหรือระบบเคลมประกันได้ตลอดอายุประกัน โดยแนบเลขออเดอร์ รหัสใบเสร็จ และหลักฐานปัญหาที่ชัดเจน
              </p>
              <p className="text-zinc-200 font-medium">2. การคืนเงิน</p>
              <p>
                กรณีชำระเงินสำเร็จแต่ระบบไม่สามารถส่งมอบสินค้าได้ หรือสินค้าหมดสต็อกหลังรับยอด ทีมงานจะดำเนินการคืนยอดเข้ากระเป๋าเครดิตร้านค้า หรือประสานงานคืนเงินตามช่องทางเดิม
              </p>
              <p className="text-zinc-200 font-medium">3. กรณีไม่อยู่ในเงื่อนไข</p>
              <p>
                ไม่รองรับการคืนเงินหรือเปลี่ยนสินค้ากรณีเปลี่ยนใจหลังส่งมอบรหัสแล้ว, ป้อน Discord ID ผู้รับผิดพลาด, หรือเปลี่ยนรหัสผ่าน/ละเมิดกฎการใช้งานของผู้ให้บริการปลายทาง
              </p>
            </>
          )}

          {tab === 'privacy' && (
            <>
              <p className="text-zinc-200 font-medium">1. ข้อมูลที่เราจัดเก็บ</p>
              <p>
                เมื่อเข้าสู่ระบบด้วย Discord ระบบจะเก็บเฉพาะข้อมูลจำเป็น ได้แก่ Discord User ID, ชื่อผู้ใช้, รูปโปรไฟล์, รายชื่อเซิร์ฟเวอร์ที่คุณมีสิทธิ์จัดการ รวมถึงประวัติคำสั่งซื้อ ยอดกระเป๋า และคูปองของคุณ
              </p>
              <p className="text-zinc-200 font-medium">2. คุกกี้และความปลอดภัย</p>
              <p>
                ระบบใช้คุกกี้แบบ HttpOnly และ Secure เพื่อรักษาเซสชันการเข้าสู่ระบบและป้องกันการปลอมคำขอ (CSRF) ไม่มีการขายหรือเปิดเผยข้อมูลส่วนบุคคลให้บุคคลภายนอก
              </p>
              <p className="text-zinc-200 font-medium">3. การออกจากระบบและการลบข้อมูล</p>
              <p>
                คุณสามารถกดออกจากระบบได้ทุกเมื่อ และสามารถติดต่อทีมงานผ่าน Ticket บน Discord หากต้องการตรวจสอบหรือขอลบประวัติคำสั่งซื้อของคุณ
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
