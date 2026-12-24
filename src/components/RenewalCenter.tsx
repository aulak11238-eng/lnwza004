import React, { useEffect, useState } from 'react';
import { CalendarClock, ReceiptText } from 'lucide-react';

// รายการต่ออายุแพ็กและใบค้างจ่าย แสดงเสมอแม้ยังไม่มีข้อมูล
// ลูกค้าเห็นเฉพาะของตัวเอง เจ้าของเห็นรวมจากปลายทางแอดมิน
interface RenewalPlan {
  id: string | number;
  planNameTh: string;
  guildIdTail?: string;
  expiresAt: string;
  daysLeft?: number | null;
  expiringSoon?: boolean;
  renewPath: string;
  renewLabelTh: string;
}

interface RenewalOrder {
  ref: string;
  title: string;
  dueAmount: number;
  deadlineAt?: string;
  simulated?: boolean;
  labelTh?: string;
  payPath: string;
  payLabelTh: string;
}

interface RenewalData {
  plans: RenewalPlan[];
  unpaidOrders: RenewalOrder[];
  counts?: { plans: number; expiringSoon: number; unpaidOrders: number };
  emptyTh?: { plans: string; unpaidOrders: string };
}

const thaiDate = (iso: string) => {
  const ms = Date.parse(iso || '');
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    dateStyle: 'medium',
    timeStyle: 'short'
  });
};

export function RenewalCenter({
  endpoint,
  headers,
  title = 'ต่ออายุและใบค้างจ่าย'
}: {
  endpoint: string;
  headers?: () => Record<string, string>;
  title?: string;
}) {
  const [data, setData] = useState<RenewalData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(endpoint, { headers: headers?.(), credentials: 'include', cache: 'no-store' })
      .then(res => res.json().catch(() => null))
      .then(json => {
        if (!alive) return;
        if (json?.ok) setData(json as RenewalData);
        else setFailed(true);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
    // โหลดครั้งเดียวตอนเปิดส่วนนี้
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint]);

  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-white inline-flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-amber-300" aria-hidden="true" />
          {title}
        </h2>
        {data?.counts && (
          <span className="text-[11px] text-zinc-400">
            แพ็ก {data.counts.plans.toLocaleString('th-TH')} รายการ ·
            ใกล้หมด {data.counts.expiringSoon.toLocaleString('th-TH')} ·
            ใบค้างจ่าย {data.counts.unpaidOrders.toLocaleString('th-TH')} ใบ
          </span>
        )}
      </div>
      {!data && !failed && <p className="text-xs text-zinc-400">กำลังโหลดรายการต่ออายุและใบค้างจ่าย…</p>}
      {failed && (
        <p className="text-xs text-amber-200">
          โหลดรายการต่ออายุและใบค้างจ่ายไม่สำเร็จตอนนี้ รายการเดิมยังอยู่ ลองเปิดหน้านี้อีกครั้ง
        </p>
      )}
      {data && (
        <div className="grid md:grid-cols-2 gap-3">
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2.5">
            <h3 className="text-xs font-bold text-white">แพ็กที่ต้องต่ออายุ</h3>
            {data.plans.length === 0 ? (
              <p className="text-xs leading-relaxed text-zinc-400">
                {data.emptyTh?.plans || 'ยังไม่มีแพ็กที่ต้องต่ออายุ'}
              </p>
            ) : data.plans.map(plan => (
              <div key={String(plan.id)} className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 first:border-t-0 first:pt-0">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white">
                    {plan.planNameTh}
                    {plan.guildIdTail ? <span className="text-zinc-400"> · เซิร์ฟ …{plan.guildIdTail}</span> : null}
                  </p>
                  <p className={`text-[11px] ${plan.expiringSoon ? 'text-amber-200' : 'text-zinc-400'}`}>
                    หมดอายุ {thaiDate(plan.expiresAt)} เวลาไทย
                    {typeof plan.daysLeft === 'number' ? ` · เหลือ ${Math.max(0, plan.daysLeft).toLocaleString('th-TH')} วัน` : ''}
                  </p>
                </div>
                <a
                  href={plan.renewPath}
                  className="btn-glow-white min-h-[44px] px-4 py-2 rounded-full text-xs font-extrabold inline-flex items-center cursor-pointer"
                >
                  {plan.renewLabelTh}
                </a>
              </div>
            ))}
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2.5">
            <h3 className="text-xs font-bold text-white inline-flex items-center gap-1.5">
              <ReceiptText className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
              ใบค้างจ่าย
            </h3>
            {data.unpaidOrders.length === 0 ? (
              <p className="text-xs leading-relaxed text-zinc-400">
                {data.emptyTh?.unpaidOrders || 'ยังไม่มีใบค้างจ่าย'}
              </p>
            ) : data.unpaidOrders.map(order => (
              <div key={order.ref} className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 first:border-t-0 first:pt-0">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white">
                    {order.title} <span className="font-mono text-zinc-400">{order.ref}</span>
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    ยอดค้าง ฿{Number(order.dueAmount || 0).toLocaleString('th-TH')}
                    {order.deadlineAt ? ` · จ่ายก่อน ${thaiDate(order.deadlineAt)} เวลาไทย` : ''}
                    {order.labelTh ? ` · ${order.labelTh}` : ''}
                  </p>
                </div>
                {order.payPath ? (
                  <a
                    href={order.payPath}
                    className="btn-glow-white min-h-[44px] px-4 py-2 rounded-full text-xs font-extrabold inline-flex items-center cursor-pointer"
                  >
                    {order.payLabelTh}
                  </a>
                ) : (
                  <span className="text-[11px] font-semibold text-zinc-400">{order.payLabelTh}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
