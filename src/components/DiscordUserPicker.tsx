import React, { useEffect, useRef, useState } from 'react';
import { Search, Shield, Ban, X, User, Loader2 } from 'lucide-react';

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

export const DiscordUserPicker: React.FC<DiscordUserPickerProps> = ({
  value,
  onChange,
  authHeaders,
  guildId = '',
  placeholder = 'ค้นหาชื่อ @username, ออเดอร์ MV-..., หรือวาง Discord ID',
  label,
  disabled = false,
  className = ''
}) => {
  const [query, setQuery] = useState(value || '');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<DiscordUserOption[]>([]);
  const [selected, setSelected] = useState<DiscordUserOption | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!value) {
      setSelected(null);
      if (document.activeElement !== boxRef.current?.querySelector('input')) {
        setQuery('');
      }
    } else if (selected?.id !== value) {
      setQuery(value);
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
      onChange(trimmed, null);
    } else if (!trimmed) {
      setSelected(null);
      onChange('', null);
    }
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      runSearch(trimmed);
    }, 220);
  };

  const handleFocus = () => {
    setOpen(true);
    if (!results.length) runSearch(query);
  };

  const handleSelect = (user: DiscordUserOption) => {
    setSelected(user);
    setQuery(user.username ? `${user.displayName} (@${user.username})` : user.displayName);
    setOpen(false);
    onChange(user.id, user);
  };

  const handleClear = () => {
    setSelected(null);
    setQuery('');
    setResults([]);
    onChange('', null);
  };

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      {label && (
        <label className="block text-[11px] font-medium text-zinc-400 mb-1">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-zinc-400" />
        <input
          type="text"
          value={query}
          disabled={disabled}
          onChange={(e) => handleInputChange(e.target.value)}
          onFocus={handleFocus}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full rounded-xl border border-white/10 bg-black/40 pl-8 pr-16 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-pink-500/60 focus:outline-none disabled:opacity-50"
        />
        <div className="absolute right-2 flex items-center gap-1">
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-pink-400" />}
          {(query || value) && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              className="rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              aria-label="ล้างการค้นหา"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {selected && (
        <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-pink-500/20 bg-pink-500/5 px-2.5 py-1.5 text-[11px] text-zinc-200">
          {selected.avatarUrl ? (
            <img src={selected.avatarUrl} alt="" className="h-5 w-5 rounded-full object-cover" />
          ) : (
            <User className="h-4 w-4 text-pink-400" />
          )}
          <span className="font-medium truncate">{selected.displayName}</span>
          <span className="font-mono text-zinc-400">{selected.id}</span>
          {typeof selected.balance === 'number' && (
            <span className="ml-auto text-emerald-300 font-medium">฿{selected.balance.toFixed(0)}</span>
          )}
        </div>
      )}

      {open && (
        <div className="absolute left-0 right-0 z-50 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-white/15 bg-[#15121b] shadow-2xl divide-y divide-white/5">
          {!loading && results.length === 0 && (
            <div className="px-3 py-3 text-center text-xs text-zinc-400">
              ไม่พบผู้ใช้ที่ตรงกับคำค้น — พิมพ์ @username, เลขออเดอร์ หรือวาง Discord ID 15–22 หลักได้
            </div>
          )}
          {results.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => handleSelect(u)}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-white/5 transition"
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
                  <span className="text-xs font-medium text-white truncate">{u.displayName}</span>
                  {u.username && <span className="text-[11px] text-zinc-400">@{u.username}</span>}
                  {u.isStaff && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">
                      <Shield className="h-2.5 w-2.5" />
                      {u.staffRole || 'staff'}
                    </span>
                  )}
                  {u.storeBanned && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-300">
                      <Ban className="h-2.5 w-2.5" />
                      แบน
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-[10px] text-zinc-500 font-mono">
                  <span>{u.id}</span>
                  {u.lastOrderRef && <span className="text-zinc-400">• {u.lastOrderRef}</span>}
                  {u.ordersCount ? <span className="text-zinc-400">• {u.ordersCount} ออเดอร์</span> : null}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xs font-semibold text-emerald-300">฿{Number(u.balance || 0).toFixed(0)}</div>
                {u.totalSpent ? (
                  <div className="text-[10px] text-zinc-500">ซื้อ ฿{Number(u.totalSpent).toFixed(0)}</div>
                ) : null}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
