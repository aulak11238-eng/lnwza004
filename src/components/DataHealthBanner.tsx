import React, { useEffect, useState } from 'react';
import { AlertTriangle, Download } from 'lucide-react';

// แถบเตือนข้อมูลเสี่ยงหาย โชว์เฉพาะเจ้าของร้านเมื่อโฟลเดอร์ข้อมูลยัง
// อยู่ในตัวแอปหรือเครื่องนี้เพิ่งเปิดฐานใหม่ เผยแพร่รุ่นใหม่หรือย้าย
// เครื่องแล้วออเดอร์กับยอดกระเป๋าอาจหายทั้งก้อน ปุ่มเดียวพาไปจุด
// ดาวน์โหลดไฟล์สำรองเข้ารหัส ไม่โชว์เส้นทางไฟล์บนเครื่อง
interface DataHealth {
  insideAppDir?: boolean;
  persistentDirConfigured?: boolean;
  freshDatabase?: boolean;
  hasData?: boolean;
  counts?: {
    orders?: number;
    walletAccounts?: number;
    guildWalletAccounts?: number;
    guildSettings?: number;
  };
  warnings?: string[];
  ownerStepsTh?: string[];
}

export function DataHealthBanner({
  headers
}: {
  headers: () => Record<string, string>;
}) {
  const [health, setHealth] = useState<DataHealth | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/admin/overview', { headers: headers(), credentials: 'include' })
      .then(res => res.json().catch(() => null))
      .then(data => {
        if (!alive) return;
        if (data?.ok && data.overview?.dataHealth) {
          setHealth(data.overview.dataHealth as DataHealth);
        } else {
          setLoadFailed(true);
        }
      })
      .catch(() => { if (alive) setLoadFailed(true); });
    return () => {
      alive = false;
    };
    // โหลดครั้งเดียวตอนเปิดหลังบ้าน สถานะโฟลเดอร์ข้อมูลไม่เปลี่ยนระหว่างใช้
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const warnings = Array.isArray(health?.warnings) ? health.warnings : [];
  if (!health && loadFailed) {
    return (
      <div role="alert" className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4">
        <p className="text-sm font-extrabold text-amber-100">เช็กสุขภาพข้อมูลไม่ได้ตอนนี้</p>
        <p className="text-xs leading-relaxed text-amber-100/90">
          โหลดสถานะโฟลเดอร์ข้อมูลไม่สำเร็จ อย่าเพิ่งเผยแพร่รุ่นใหม่จนกว่าจะเช็กได้
          และดาวน์โหลดไฟล์สำรองเข้ารหัสเก็บไว้นอกเครื่องก่อนทุกครั้ง
        </p>
      </div>
    );
  }
  if (!health || (!health.freshDatabase && !health.insideAppDir && warnings.length === 0)) {
    return null;
  }
  const ownerSteps = Array.isArray(health.ownerStepsTh) ? health.ownerStepsTh : [];

  const counts = health.counts || {};
  const openBackup = () => {
    const box = document.getElementById('admin-backup-restore') as HTMLDetailsElement | null;
    if (box) {
      box.open = true;
      box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div
      role="alert"
      className="rounded-2xl border border-rose-400/40 bg-rose-500/10 p-4 space-y-2"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="w-5 h-5 shrink-0 text-rose-300" />
        <div className="space-y-1">
          <p className="text-sm font-extrabold text-rose-100">
            {health.freshDatabase
              ? 'เครื่องนี้เป็นฐานข้อมูลใหม่ ยังไม่มีออเดอร์และยอดเดิม'
              : 'ข้อมูลร้านยังอยู่ในตัวแอป เสี่ยงหายตอนเผยแพร่รุ่นใหม่'}
          </p>
          {warnings.map(warning => (
            <p key={warning} className="text-xs leading-relaxed text-rose-100/90">
              {warning}
            </p>
          ))}
          <p className="text-xs text-rose-100/80">
            ตอนนี้มีออเดอร์ {Number(counts.orders || 0).toLocaleString('th-TH')} ใบ ·
            กระเป๋าร้านหลัก {Number(counts.walletAccounts || 0).toLocaleString('th-TH')} บัญชี ·
            กระเป๋าเซิร์ฟ {Number(counts.guildWalletAccounts || 0).toLocaleString('th-TH')} บัญชี ·
            ตั้งค่าเซิร์ฟ {Number(counts.guildSettings || 0).toLocaleString('th-TH')} เซิร์ฟ
          </p>
          {ownerSteps.length > 0 && (
            <ol className="list-decimal pl-5 space-y-1 text-xs leading-relaxed text-rose-100/90">
              {ownerSteps.map(step => <li key={step}>{step}</li>)}
            </ol>
          )}
          <p className="text-xs leading-relaxed text-rose-100/80">
            ดาวน์โหลดไฟล์สำรองเข้ารหัสเก็บไว้นอกเครื่องก่อนเผยแพร่ทุกครั้ง
            ไฟล์ไม่มีเบอร์รับเงินและรหัสลับ กู้คืนแล้วเจ้าของกรอกเบอร์รับเงินเอง
            และเติมคีย์สต็อกกลับเอง
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={openBackup}
        className="btn-glow-white min-h-[52px] w-full sm:w-auto px-6 py-3 rounded-full text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span>ดาวน์โหลดไฟล์สำรองเข้ารหัสตอนนี้</span>
      </button>
    </div>
  );
}
