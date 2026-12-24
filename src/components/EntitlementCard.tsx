import { useState } from 'react';
import { CheckCircle2, Clock, Copy, Loader2, Server, Sparkles, TriangleAlert } from 'lucide-react';
import type { OrderEntitlement } from '../types';
import { useApp } from '../context/AppContext';

// การ์ด "สิทธิ์ที่คุณได้" หลังจ่าย / ในประวัติออเดอร์ / สิทธิ์ของฉัน
// ลูกค้าซื้อแพ็ก 199/499 แล้วต้องเห็นทันที: ได้อะไร อยู่เซิร์ฟไหน
// โทเคนเหลือเท่าไหร่ กดไปใช้ตรงไหน ไม่ต้องเดาจากข้อความส่งมอบบรรทัดเดียว
// ข้อมูลมาจากเซิร์ฟเวอร์ (lib/entitlementView.js) การ์ดนี้แค่แสดงผล

const fmt = (n: number) => n.toLocaleString('th-TH');

function thaiDate(iso: string | null): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

export function EntitlementCard({
  entitlement,
  orderRef,
  receiptSecret,
  compact = false,
  onCopy
}: {
  entitlement?: OrderEntitlement | null;
  orderRef?: string;
  receiptSecret?: string;
  compact?: boolean;
  onCopy?: (text: string, message: string) => void;
}) {
  const { auth, selectedGuildId, showToast, refreshGuilds } = useApp();
  const [attached, setAttached] = useState<OrderEntitlement | null>(null);
  const [attachGuildId, setAttachGuildId] = useState('');
  const [attaching, setAttaching] = useState(false);
  if (!entitlement) return null;
  const e = attached || entitlement;
  const managedGuilds = auth?.entitlementGuilds?.length
    ? auth.entitlementGuilds
    : (auth?.managedGuilds || auth?.guilds || []);
  const effectiveAttachGuildId = (attachGuildId || selectedGuildId || '').trim();

  // ใบเก่าจ่ายแล้วสิทธิ์ค้างเพราะไม่รู้เซิร์ฟ เลือกเซิร์ฟตรงนี้ระบบเปิดให้ทันที
  const attachGuild = async () => {
    if (!orderRef || !/^\d{15,22}$/.test(effectiveAttachGuildId)) {
      showToast('เลือกเซิร์ฟเวอร์ที่จะเปิดสิทธิ์ก่อน', 'warn');
      return;
    }
    setAttaching(true);
    try {
      const res = await fetch(`/api/store/orders/${encodeURIComponent(orderRef)}/entitlement-guild`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(receiptSecret ? { 'x-order-secret': receiptSecret } : {})
        },
        body: JSON.stringify({ guildId: effectiveAttachGuildId })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'ผูกเซิร์ฟไม่สำเร็จ ลองอีกครั้งหรือแจ้งแอดมินพร้อมเลขออเดอร์', 'error');
        return;
      }
      if (data.entitlement) setAttached(data.entitlement as OrderEntitlement);
      showToast('เปิดสิทธิ์ให้เซิร์ฟนี้แล้ว ใช้คำสั่ง /ai ใน Discord ได้เลย', 'success');
    } catch {
      showToast('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ ลองอีกครั้งได้เลย', 'error');
    } finally {
      setAttaching(false);
    }
  };
  const warn = e.state === 'pending_guild' || e.state === 'pending_activation' || e.state === 'pending_bot_invite';
  const waiting = e.state === 'unpaid' || e.state === 'pending_review';
  const ai = e.ai;
  const usedPct =
    ai && ai.usedTokens !== null && ai.monthlyTokenLimit > 0
      ? Math.min(100, Math.round((ai.usedTokens / ai.monthlyTokenLimit) * 100))
      : null;

  const copy = async (text: string) => {
    if (onCopy) {
      onCopy(text, `คัดลอก ${text} แล้ว ไปวางใน Discord เซิร์ฟของคุณได้เลย`);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
    } catch {}
  };

  return (
    <section
      aria-label="สิทธิ์ที่คุณได้จากออเดอร์นี้"
      className={`rounded-2xl border p-4 space-y-3 ${
        warn
          ? 'border-amber-400/40 bg-amber-500/10'
          : waiting
            ? 'border-white/12 bg-white/[0.04]'
            : 'border-emerald-400/30 bg-emerald-500/[0.08]'
      }`}
    >
      <div className="flex items-start gap-2.5">
        {warn ? (
          <TriangleAlert className="w-5 h-5 shrink-0 text-amber-300" aria-hidden="true" />
        ) : waiting ? (
          <Clock className="w-5 h-5 shrink-0 text-zinc-300" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-300" aria-hidden="true" />
        )}
        <div className="min-w-0">
          <h3 className="text-sm font-extrabold text-white">{e.headlineTh}</h3>
          <p className={`text-xs leading-relaxed ${warn ? 'text-amber-100' : 'text-zinc-300'}`}>
            {e.stateLabelTh}
            {warn && orderRef ? (
              <>
                {' '}
                เลขออเดอร์ <span className="font-mono font-bold">{orderRef}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 text-xs text-zinc-200">
        <Server className="w-4 h-4 shrink-0 text-sky-300" aria-hidden="true" />
        {e.guildId ? (
          <span className="break-all">
            เซิร์ฟเวอร์: <strong className="text-white">{e.guildName || 'เซิร์ฟของคุณ'}</strong>{' '}
            <span className="font-mono text-zinc-400">({e.guildId})</span>
          </span>
        ) : (
          <span>ยังไม่ได้ระบุเซิร์ฟเวอร์ที่จะเปิดสิทธิ์</span>
        )}
      </div>

      {ai && (
        <div className="rounded-xl bg-black/35 border border-white/10 p-3 space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
              <Sparkles className="w-3.5 h-3.5 text-pink-300" aria-hidden="true" />
              โทเคน AI คงเหลือ
            </span>
            {ai.remainingTokens !== null ? (
              <span className="font-mono tabular-nums text-base font-extrabold text-emerald-200">
                {fmt(ai.remainingTokens)}
                <span className="text-xs font-semibold text-zinc-400"> / {fmt(ai.monthlyTokenLimit)} โทเคน</span>
              </span>
            ) : (
              <span className="font-mono tabular-nums text-sm font-bold text-zinc-200">
                {fmt(ai.monthlyTokenLimit)} โทเคน/เดือน
              </span>
            )}
          </div>
          {usedPct !== null && (
            <div
              className="h-1.5 overflow-hidden rounded-full bg-white/10"
              role="progressbar"
              aria-valuenow={usedPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`ใช้โควตา AI ไปแล้ว ${usedPct}%`}
            >
              <div
                className={`h-full rounded-full ${usedPct >= 90 ? 'bg-rose-400' : usedPct >= 70 ? 'bg-amber-300' : 'bg-emerald-300'}`}
                style={{ width: `${usedPct}%` }}
              />
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-zinc-400">
            {ai.usedTokens !== null ? `ใช้ไปแล้ว ${fmt(ai.usedTokens)} โทเคน · ` : ''}
            ตอบครั้งละไม่เกิน {fmt(ai.maxOutputTokens)} โทเคน
            {ai.resetAt ? ` · โควตารีเซ็ต ${thaiDate(ai.resetAt)}` : ''}
            {ai.matchesPurchase === false
              ? ' · ยอดนี้เป็นโควตาปัจจุบันของเซิร์ฟ (อัปเกรดแพ็กทีหลังยอดจะเปลี่ยนตามแพ็กใหม่)'
              : ''}
          </p>
          {e.discordCommands.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[11px] text-zinc-300">ใช้ใน Discord เซิร์ฟนี้:</span>
              {e.discordCommands.map(cmd => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => void copy(cmd)}
                  className="btn-glass min-h-[32px] px-2.5 py-1 rounded-full font-mono text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  aria-label={`คัดลอกคำสั่ง ${cmd}`}
                >
                  {cmd}
                  <Copy className="w-3 h-3" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {!compact && (
        <ul className="space-y-1.5">
          {e.benefits.map(b => (
            <li key={b.labelTh} className="text-xs leading-relaxed text-zinc-200">
              <strong className="text-white">{b.labelTh}</strong>
              {b.detailTh ? <span className="text-zinc-400"> — {b.detailTh}</span> : null}
            </li>
          ))}
          {e.planExpiresAt && (
            <li className="text-xs text-zinc-300">
              แพ็กหมดอายุ {thaiDate(e.planExpiresAt)}
              {e.planDaysLeft ? ` · เหลือ ${e.planDaysLeft} วัน` : ''}
            </li>
          )}
        </ul>
      )}

      {e.missingGuild && orderRef && (
        <div className="space-y-2">
          {managedGuilds.length > 0 && (
            <select
              aria-label="เลือกเซิร์ฟเวอร์ที่จะเปิดสิทธิ์"
              value={effectiveAttachGuildId}
              onChange={ev => setAttachGuildId(ev.target.value)}
              className="glass-input w-full rounded-2xl px-4 py-2.5 text-xs"
            >
              <option value="">— เลือกเซิร์ฟเวอร์ของคุณ —</option>
              {managedGuilds.map(g => (
                <option key={g.id} value={g.id}>
                  {g.name}{g.isMain ? ' (เซิร์ฟหลักของร้าน)' : ''} …{g.idTail || g.id.slice(-4)}{g.botPresent === false ? ' (บอทยังไม่อยู่ในเซิร์ฟนี้)' : ''}
                </option>
              ))}
            </select>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              aria-label="รหัสเซิร์ฟเวอร์ที่จะเปิดสิทธิ์"
              value={attachGuildId}
              onChange={ev => setAttachGuildId(ev.target.value.replace(/[^0-9]/g, ''))}
              placeholder="ไม่เห็นเซิร์ฟที่ต้องการ พิมพ์รหัสเซิร์ฟเองได้ ตัวเลข 15–22 หลัก"
              className="glass-input flex-1 min-w-[220px] rounded-2xl px-4 py-2.5 text-xs font-mono"
            />
            {auth?.authenticated && (
              <button
                type="button"
                onClick={() => void refreshGuilds()}
                className="min-h-[44px] px-4 py-2 rounded-full text-xs font-bold border border-white/20 text-white cursor-pointer"
              >
                รีเฟรชรายชื่อเซิร์ฟ
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={attaching}
            onClick={() => void attachGuild()}
            className="btn-glow-white min-h-[44px] w-full px-4 py-2.5 rounded-full text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {attaching && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            เปิดสิทธิ์ให้เซิร์ฟนี้เลย
          </button>
        </div>
      )}

      {e.actions.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-0.5">
          {e.actions.map((a, i) => (
            <a
              key={`${a.href}-${a.labelTh}`}
              href={a.href}
              title={a.hintTh}
              className={`min-h-[40px] px-4 py-2 rounded-full text-xs font-extrabold inline-flex items-center cursor-pointer ${
                i === 0 ? 'btn-glow-white' : 'btn-glass'
              }`}
            >
              {a.labelTh}
            </a>
          ))}
        </div>
      )}
      {!compact && e.actions[0]?.hintTh && (
        <p className="text-[11px] text-zinc-500">{e.actions.map(a => a.hintTh).filter(Boolean).join(' · ')}</p>
      )}
    </section>
  );
}
