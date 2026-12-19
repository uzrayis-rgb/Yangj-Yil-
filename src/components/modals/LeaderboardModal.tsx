import { useEffect, useMemo, useState } from 'react';
import { Award, Search, Trophy } from 'lucide-react';
import { ModalShell } from '../ModalShell.tsx';
import { fetchLeaderboard } from '../../lib/store.ts';
import type { UserProfile } from '../../types.ts';

interface LeaderboardModalProps {
  profile: UserProfile | null;
  onClose: () => void;
}

const PAGE_SIZE = 10;

export function LeaderboardModal({ profile, onClose }: LeaderboardModalProps) {
  const [rows, setRows] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchLeaderboard(100)
      .then((data) => {
        if (active) setRows(data);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.displayName.toLowerCase().includes(q) ||
        (r.username || '').toLowerCase().includes(q),
    );
  }, [rows, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const top3 = rows.slice(0, 3);
  const myRank = profile ? rows.findIndex((r) => r.uid === profile.uid) + 1 : 0;

  return (
    <ModalShell
      title="Reyting jadvali"
      subtitle="Eng ko'p haqiqiy Yangi yil tilagi qabul qilgan ishtirokchilar"
      onClose={onClose}
    >
      <div className="space-y-5">
        {profile && myRank > 0 && (
          <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-[#241652] border border-[#e2b85b]/40">
            <span className="text-xs sm:text-sm text-[#e6dcfb]">
              Sizning o'rningiz: <strong className="text-[#f9e19f] tabular-nums">#{myRank}</strong>
            </span>
            <span className="text-xs sm:text-sm font-semibold text-[#f9e19f] tabular-nums">
              {profile.receivedCount} ta tilak
            </span>
          </div>
        )}

        {/* Top 3 Podium */}
        {!loading && top3.length > 0 && !search.trim() && (
          <div className="grid grid-cols-3 gap-2.5 items-end pt-2 pb-1">
            {[top3[1], top3[0], top3[2]].map((entry, slotIdx) => {
              if (!entry) return <div key={slotIdx} />;
              const place = slotIdx === 1 ? 1 : slotIdx === 0 ? 2 : 3;
              const colorClass =
                place === 1
                  ? 'text-[#f6d475] border-[#f6d475]/55 bg-[#2a1d52]'
                  : place === 2
                    ? 'text-[#d8dee9] border-[#d8dee9]/40 bg-[#1e1540]'
                    : 'text-[#d99b66] border-[#d99b66]/40 bg-[#1b123a]';
              return (
                <div
                  key={entry.uid}
                  className={`flex flex-col items-center text-center p-3 rounded-xl border ${colorClass} ${
                    place === 1 ? 'py-5' : 'py-3.5'
                  }`}
                >
                  {place === 1 ? (
                    <Trophy className="w-7 h-7 mb-1.5" />
                  ) : (
                    <Award className="w-5 h-5 mb-1.5" />
                  )}
                  <span className="text-[11px] font-bold tabular-nums">{place}-o'rin</span>
                  <span className="text-xs font-semibold text-white truncate max-w-full mt-1">
                    {entry.displayName}
                  </span>
                  <span className="text-xs font-mono tabular-nums mt-1">
                    {entry.receivedCount}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Search */}
        <div className="relative">
          <Search className="w-4 h-4 text-[#a99ec9] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Ism yoki @username bo'yicha qidirish..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0d0824] border border-white/15 text-sm text-white focus:outline-none focus:border-[#e2b85b]"
          />
        </div>

        {loading ? (
          <p className="py-10 text-center text-sm text-[#c6bce3]">Yuklanmoqda...</p>
        ) : pageRows.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#c6bce3]">
            {rows.length === 0
              ? "Hozircha reytingda ishtirokchilar yo'q. Birinchi bo'lib ro'yxatdan o'ting!"
              : "Qidiruv bo'yicha hech kim topilmadi."}
          </p>
        ) : (
          <div className="divide-y divide-white/10 rounded-xl border border-white/10 overflow-hidden bg-white/[0.02]">
            {pageRows.map((row) => {
              const rank = rows.findIndex((r) => r.uid === row.uid) + 1;
              return (
                <div
                  key={row.uid}
                  className={`flex items-center justify-between gap-3 px-4 py-3 ${
                    profile?.uid === row.uid ? 'bg-[#e2b85b]/10' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-7 font-mono text-xs text-[#cfc5e8] tabular-nums shrink-0">
                      #{rank}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {row.displayName}
                      </p>
                      {row.username && (
                        <p className="text-xs text-[#b5aad6] truncate">@{row.username}</p>
                      )}
                    </div>
                  </div>
                  <span className="font-mono text-sm font-bold text-[#f9e19f] tabular-nums shrink-0">
                    {row.receivedCount}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-1 text-xs">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-3.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
            >
              Oldingi
            </button>
            <span className="text-[#c6bce3] tabular-nums">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
            >
              Keyingi
            </button>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
