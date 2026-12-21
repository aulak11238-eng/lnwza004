import React, { useEffect, useRef, useState } from 'react';
import { Search, Shield, Ban, X, User, Loader2, Sparkles, ArrowLeftRight } from 'lucide-react';

export interface DiscordUserOption {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  contact?: string;
  balance?: number;
  ordersCount?: number;
  totalSpent?: number;
  lastOrderRef?: string;
  isStaff?: boolean;
  staffRole?: string;
  storeBanned?: boolean;
  banReason?: string;
  sources?: string[];
}

interface DiscordUserPickerProps {
  value: string;
  onChange: (discordUserId: string, user?: DiscordUserOption | null) => void;
  authHeaders?: () => Record<string, string>;
  guildId?: string;
  placeholder?: string;
  label?: string;
  disabled?: boolean;
  className?: string;
}

function shortUserTag(id: string): string {
  const s = String(id || '').trim();
  return s.length > 6 ? `#${s.slice(-4)}` : s;
}

export const DiscordUserPicker: React.FC<DiscordUserPickerProps> = ({
  value,
  onChange,
  authHeaders,
  guildId = '',
  placeholder = 'ค้นหาชื่อลูกค้า @username หรือเลขออเดอร์ MV-...',
  label,
  disabled = false,
  className = ''
}) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<DiscordUserOption[]>([]);
  const [selected, setSelected] = useState<DiscordUserOption | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<number | null>(null);
  const resolvedRef = useRef<string>('');

  const resolveProfileById = async (uid: string) => {
    if (!/^\d{15,22}$/.test(uid) || resolvedRef.current === uid) return;
    resolvedRef.current = uid;
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(uid)}`, {
        credentials: 'include',
        headers: authHeaders ? authHeaders() : {}
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok && data.profile?.user) {
        const u = data.profile.user;
        const opt: DiscordUserOption = {
          id: String(u.id || uid),
          username: String(u.username || ''),
          displayName: String(u.displayName || u.username || `ลูกค้า ${shortUserTag(uid)}`),
          avatarUrl: String(u.avatarUrl || ''),
          contact: String(u.contact || ''),
          balance: Number(data.profile.balance || 0),
          ordersCount: Array.isArray(data.profile.orders) ? data.profile.orders.length : 0,
          totalSpent: Number(data.profile.totalSpent || 0),
          isStaff: Boolean(data.profile.staff),
          staffRole: data.profile.staff?.role || '',
          storeBanned: Boolean(data.profile.ban),
          banReason: data.profile.ban?.reason || ''
        };
        setSelected(opt);
        setQuery('');
        setOpen(false);
        onChange(opt.id, opt);
      }
    } catch {
      // ค้นไม่สำเร็จก็เงียบไว้ ใช้รายชื่อเดิมต่อ
    }
  };

  useEffect(() => {
    if (!value) {
      setSelected(null);
      resolvedRef.current = '';
      if (document.activeElement !== boxRef.current?.querySelector('input')) {
        setQuery('');
      }
    } else if (selected?.id !== value) {
      void resolveProfileById(value);
    }
  }, [value]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const runSearch = async (q: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (guildId) params.set('guildId', guildId);
      const res = await fetch(`/api/admin/users/search?${params.toString()}`, {
        credentials: 'include',
        headers: authHeaders ? authHeaders() : {}
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok && Array.isArray(data.users)) {
        setResults(data.users);
      } else {
        setResults([]);
      }
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (nextVal: string) => {
    setQuery(nextVal);
    setOpen(true);
    const trimmed = nextVal.trim();
    if (/^\d{15,22}$/.test(trimmed)) {
      resolvedRef.current = '';
      onChange(trimmed, null);
      void resolveProfileById(trimmed);
    } else if (!trimmed) {
      setSelected(null);
      resolvedRef.current = '';
      onChange('', null);
    }
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      runSearch(trimmed);
    }, 200);
  };

  const handleFocus = () => {
    setOpen(true);
    if (!results.length) void runSearch(query);
  };

  const handleSelect = (user: DiscordUserOption) => {
    setSelected(user);
    resolvedRef.current = user.id;
    setQuery('');
    setOpen(false);
    onChange(user.id, user);
  };

  const handleClear = () => {
    setSelected(null);
    resolvedRef.current = '';
    setQuery('');
    setResults([]);
    onChange('', null);
    window.setTimeout(() => {
      const input = boxRef.current?.querySelector('input');
      input?.focus();
    }, 0);
  };

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      {label && (
        <label className="block text-[11px] font-medium text-zinc-400 mb-1">
          {label}
        </label>
      )}

      {selected ? (
        <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-400/25 bg-emerald-500/[0.06] px-3 py-2 text-xs text-zinc-100">
          {selected.avatarUrl ? (
            <img src={selected.avatarUrl} alt="" className="h-8 w-8 rounded-full object-cover shrink-0 ring-1 ring-white/15" />
          ) : (
            <div className="h-8 w-8 rounded-full bg-pink-500/20 text-pink-300 flex items-center justify-center shrink-0">
              <User className="h-4 w-4" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-white truncate">{selected.displayName}</span>
              {selected.username && (
                <span className="text-[11px] text-zinc-400 truncate">@{selected.username}</span>
              )}
              <span className="text-[10px] font-mono text-zinc-500">{shortUserTag(selected.id)}</span>
            </div>
            <div className="flex items-center gap-2 text-[11px] mt-0.5">
              {typeof selected.balance === 'number' && (
                <span className="text-emerald-300 font-semibold tabular-nums">
                  กระเป๋า ฿{selected.balance.toLocaleString('th-TH')}
                </span>
              )}
              {selected.ordersCount ? (
                <span className="text-zinc-400">{selected.ordersCount} ออเดอร์</span>
              ) : null}
              {selected.isStaff && (
                <span className="text-sky-300 font-medium">• {selected.staffRole || 'staff'}</span>
              )}
              {selected.storeBanned && (
                <span className="text-rose-300 font-medium">• แบนร้าน</span>
              )}
            </div>
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={handleClear}
              className="shrink-0 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/30 hover:bg-white/10 px-2.5 py-1 text-[11px] text-zinc-200 cursor-pointer"
              aria-label="เปลี่ยนผู้ใช้"
            >
              <ArrowLeftRight className="h-3 w-3" />
              <span>เปลี่ยน</span>
            </button>
          )}
        </div>
      ) : (
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3.5 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            value={query}
            disabled={disabled}
            onChange={(e) => handleInputChange(e.target.value)}
            onFocus={handleFocus}
            placeholder={placeholder}
            autoComplete="off"
            className="w-full rounded-2xl border border-white/12 bg-black/40 pl-9 pr-14 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-pink-400/60 focus:outline-none disabled:opacity-50"
          />
          <div className="absolute right-2.5 flex items-center gap-1">
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-pink-400" />}
            {(query || value) && !disabled && (
              <button
                type="button"
                onClick={handleClear}
                className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="ล้างการค้นหา"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {open && !selected && (
        <div className="absolute left-0 right-0 z-50 mt-1.5 max-h-68 overflow-y-auto rounded-2xl border border-white/15 bg-[#15121b]/98 backdrop-blur-xl shadow-2xl divide-y divide-white/5">
          <div className="px-3 py-1.5 flex items-center gap-1.5 text-[10px] text-zinc-400 bg-white/[0.02]">
            <Sparkles className="h-3 w-3 text-pink-300" />
            <span>{query.trim() ? 'ผลการค้นหาลูกค้าและสมาชิก' : 'ลูกค้าและสมาชิกที่ใช้งานล่าสุด'}</span>
          </div>
          {!loading && results.length === 0 && (
            <div className="px-3 py-4 text-center text-xs text-zinc-400">
              ไม่พบผู้ใช้ — ลองพิมพ์ชื่อ @username หรือเลขออเดอร์ MV-...
            </div>
          )}
          {results.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => handleSelect(u)}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-white/[0.06] transition cursor-pointer"
            >
              {u.avatarUrl ? (
                <img src={u.avatarUrl} alt="" className="h-8 w-8 rounded-full object-cover shrink-0 bg-zinc-800" />
              ) : (
                <div className="h-8 w-8 rounded-full bg-pink-500/15 text-pink-300 flex items-center justify-center shrink-0">
                  <User className="h-4 w-4" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-semibold text-white truncate">{u.displayName}</span>
                  {u.username && <span className="text-[11px] text-zinc-400">@{u.username}</span>}
                  {u.isStaff && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">
                      <Shield className="h-2.5 w-2.5" />
                      {u.staffRole || 'staff'}
                    </span>
                  )}
                  {u.storeBanned && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-300">
                      <Ban className="h-2.5 w-2.5" />
                      แบน
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-[10px] text-zinc-400">
                  <span className="font-mono text-zinc-500">{shortUserTag(u.id)}</span>
                  {u.lastOrderRef && <span>• {u.lastOrderRef}</span>}
                  {u.ordersCount ? <span>• {u.ordersCount} ออเดอร์</span> : null}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xs font-semibold text-emerald-300 tabular-nums">฿{Number(u.balance || 0).toLocaleString('th-TH')}</div>
                {u.totalSpent ? (
                  <div className="text-[10px] text-zinc-500 tabular-nums">ซื้อ ฿{Number(u.totalSpent).toLocaleString('th-TH')}</div>
                ) : null}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
