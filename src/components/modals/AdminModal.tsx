import { useEffect, useState } from 'react';
import { Ban, CheckCircle, RefreshCw, Trash2 } from 'lucide-react';
import { ModalShell } from '../ModalShell.tsx';
import { AdminMusicPanel } from './AdminMusicPanel.tsx';
import { apiFetch } from '../../lib/session.ts';
import {
  adminDeleteTreeGift,
  adminDeleteWish,
  adminDismissReport,
  adminSaveSettings,
  adminToggleBlockUser,
  fetchAdminOverview,
} from '../../lib/store.ts';
import {
  formatUzDateTime,
  type AppSettings,
  type AuditLogItem,
  type ReportItem,
  type TreeGiftItem,
  type UserProfile,
  type WishItem,
} from '../../types.ts';

interface AdminModalProps {
  adminProfile: UserProfile;
  treeGifts: TreeGiftItem[];
  onSettingsUpdated: () => void;
  onClose: () => void;
}

export function AdminModal({ adminProfile, treeGifts, onSettingsUpdated, onClose }: AdminModalProps) {
  const [tab, setTab] = useState<'stats' | 'music' | 'gifts' | 'reports' | 'users' | 'settings' | 'logs'>('stats');
  const [loading, setLoading] = useState(true);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [wishes, setWishes] = useState<WishItem[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [stats, setStats] = useState({
    totalUsers: 0,
    activeUsers: 0,
    totalWishes: 0,
    totalReferrals: 0,
    openReports: 0,
  });
  const [announcement, setAnnouncement] = useState('');
  const [revealInput, setRevealInput] = useState('');
  const [futureInput, setFutureInput] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [botStatus, setBotStatus] = useState<{
    configured: boolean;
    botUsername: string | null;
    mode: string;
    webhookUrl: string | null;
    pendingUpdates: number;
    lastError: string | null;
  } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [data, bStatus] = await Promise.all([
        fetchAdminOverview(),
        fetch('/api/telegram/status').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      if (bStatus) setBotStatus(bStatus);
      setProfiles(data.profiles);
      setWishes(data.wishes);
      setReports(data.reports);
      setLogs(data.auditLogs);
      setStats(data.stats);
      const s: AppSettings = data.settings;
      setAnnouncement(s.announcementUz);
      setRevealInput(s.revealAt.toISOString().slice(0, 16));
      setFutureInput(s.futureLetterUnlockAt.toISOString().slice(0, 16));
    } catch {
      setNotice("Admin ma'lumotlarini yuklashda xatolik.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSaveSettings = async () => {
    try {
      const revealAt = new Date(revealInput + 'Z');
      const futureLetterUnlockAt = new Date(futureInput + 'Z');
      if (Number.isNaN(revealAt.getTime()) || Number.isNaN(futureLetterUnlockAt.getTime())) {
        setNotice("Sana formati noto'g'ri.");
        return;
      }
      await adminSaveSettings(adminProfile.uid, {
        revealAt,
        futureLetterUnlockAt,
        announcementUz: announcement,
      });
      setNotice("Sozlamalar saqlandi.");
      onSettingsUpdated();
      await load();
    } catch {
      setNotice("Sozlamalarni saqlab bo'lmadi.");
    }
  };

  return (
    <ModalShell
      title="Administrator paneli"
      subtitle="Boshqaruv, moderatsiya va tizim sozlamalari"
      onClose={onClose}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1 p-1 bg-white/5 rounded-xl border border-white/10">
          {[
            { id: 'stats', label: 'Statistika' },
            { id: 'music', label: '🎵 Musiqa' },
            { id: 'gifts', label: `Sovg‘alar (${treeGifts.length})` },
            { id: 'reports', label: `Shikoyatlar (${stats.openReports})` },
            { id: 'users', label: `Foydalanuvchilar (${stats.totalUsers})` },
            { id: 'settings', label: 'Sozlamalar' },
            { id: 'logs', label: 'Jurnal' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                tab === t.id ? 'bg-[#e2b85b] text-[#140c30]' : 'text-[#d1c8ea] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {notice && (
          <div className="p-3 rounded-lg bg-[#241652] border border-[#e2b85b]/35 text-xs text-[#f9e19f]">
            {notice}
          </div>
        )}

        {loading ? (
          <p className="py-10 text-center text-sm text-[#c6bce3]">Yuklanmoqda...</p>
        ) : tab === 'stats' ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                { label: "Jami foydalanuvchilar", val: stats.totalUsers },
                { label: "Faol ishtirokchilar", val: stats.activeUsers },
                { label: "Jami tilaklar", val: stats.totalWishes },
                { label: "Archa ostidagi sovg‘alar", val: treeGifts.length },
                { label: "Jami takliflar", val: stats.totalReferrals },
                { label: "Ochiq shikoyatlar", val: stats.openReports },
              ].map((k) => (
                <div key={k.label} className="p-4 rounded-xl bg-white/[0.04] border border-white/10">
                  <p className="font-mono tabular-nums text-2xl font-bold text-[#f9e19f]">{k.val}</p>
                  <p className="text-xs text-[#c6bce3] mt-1">{k.label}</p>
                </div>
              ))}
            </div>
            {botStatus && (
              <div className="mt-3 p-4 rounded-xl bg-white/[0.04] border border-white/10 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#f9e19f]">Telegram Bot holati</p>
                    <p className="text-xs text-[#cfc5e8] mt-0.5">
                      @{botStatus.botUsername || '—'} · Rejim: <strong className="text-white">{botStatus.mode}</strong> · Navbatda: {botStatus.pendingUpdates}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiFetch('/api/telegram/register-webhook', { method: 'POST' });
                        setNotice('Telegram webhook qayta ulandi.');
                        await load();
                      } catch (err) {
                        setNotice(err instanceof Error ? err.message : 'Webhook ulashda xatolik.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#229ED9] hover:bg-[#1f90c6] text-white text-xs font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Webhookni ulash
                  </button>
                </div>
                {botStatus.lastError && (
                  <p className="text-[11px] text-rose-200 break-words">Oxirgi xatolik: {botStatus.lastError}</p>
                )}
              </div>
            )}
          </>
        ) : tab === 'music' ? (
          <AdminMusicPanel adminProfile={adminProfile} onMusicChanged={onSettingsUpdated} />
        ) : tab === 'gifts' ? (
          treeGifts.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#c6bce3]">
              Archa ostida hozircha sovg‘alar yo‘q.
            </p>
          ) : (
            <div className="space-y-2.5">
              {treeGifts.map((g) => (
                <div
                  key={g.id}
                  className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#f9e19f] truncate">
                      {g.giftName} · @{g.senderUsername} → @{g.recipientUsername}
                    </p>
                    <p className="text-xs text-[#e3dcf5] mt-1 break-words">{g.customMessage}</p>
                    <p className="text-[11px] text-[#b5aad6] mt-0.5 tabular-nums">
                      {g.createdAt ? formatUzDateTime(g.createdAt) : 'Hozirgina'} · O‘rin #{g.slotIndex + 1}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await adminDeleteTreeGift(adminProfile.uid, g.id);
                      setNotice("Sovg‘a archa ostidan o‘chirildi.");
                      load();
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-xs font-semibold text-white cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    O‘chirish
                  </button>
                </div>
              ))}
            </div>
          )
        ) : tab === 'reports' ? (
          reports.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#c6bce3]">Hozircha shikoyatlar yo'q.</p>
          ) : (
            <div className="space-y-2.5">
              {reports.map((r) => (
                <div
                  key={r.id}
                  className="p-4 rounded-xl bg-white/[0.04] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-mono text-[#f9e19f] truncate">Tilak: {r.wishId}</p>
                    <p className="text-sm text-white mt-1">{r.reason}</p>
                    <p className="text-[11px] text-[#b5aad6] mt-0.5 tabular-nums">
                      {formatUzDateTime(r.createdAt)} · Holat: {r.status}
                    </p>
                  </div>
                  {r.status === 'open' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminDeleteWish(adminProfile.uid, r.wishId, r.id);
                          setNotice("Tilak o'chirildi.");
                          load();
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-xs font-semibold text-white cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        O'chirish
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminDismissReport(adminProfile.uid, r.id);
                          load();
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/10 text-xs font-semibold text-white cursor-pointer"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        Yopish
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        ) : tab === 'users' ? (
          <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-white/[0.02]">
            {profiles.map((p) => (
              <div key={p.uid} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">
                    {p.displayName} {p.isBlocked ? '(Bloklangan)' : ''}
                  </p>
                  <p className="text-xs text-[#b5aad6] tabular-nums">
                    Kelgan: {p.receivedCount} · Yuborgan: {p.sentCount} · Taklif: {p.referralCount}
                  </p>
                </div>
                {p.uid !== adminProfile.uid && (
                  <button
                    type="button"
                    onClick={async () => {
                      await adminToggleBlockUser(adminProfile.uid, p.uid, !p.isBlocked);
                      load();
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      p.isBlocked
                        ? 'bg-emerald-600/80 text-white'
                        : 'bg-rose-600/80 text-white'
                    }`}
                  >
                    <Ban className="w-3.5 h-3.5" />
                    {p.isBlocked ? 'Ochish' : 'Bloklash'}
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : tab === 'settings' ? (
          <div className="space-y-4">
            <div>
              <label className="block text-xs text-[#f6dc99] mb-1">E'lon matni</label>
              <textarea
                rows={3}
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                maxLength={500}
                className="w-full px-3 py-2 rounded-lg bg-[#0d0824] border border-white/15 text-sm text-white focus:outline-none focus:border-[#e2b85b]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#f6dc99] mb-1">Tilaklar ochilish vaqti (UTC)</label>
                <input
                  type="datetime-local"
                  value={revealInput}
                  onChange={(e) => setRevealInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0d0824] border border-white/15 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-[#f6dc99] mb-1">Kelajak xati ochilishi (UTC)</label>
                <input
                  type="datetime-local"
                  value={futureInput}
                  onChange={(e) => setFutureInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0d0824] border border-white/15 text-xs text-white"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleSaveSettings}
              className="px-5 py-2.5 rounded-xl bg-[#e2b85b] text-[#140c30] text-sm font-semibold cursor-pointer"
            >
              Sozlamalarni saqlash
            </button>
          </div>
        ) : (
          <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-white/[0.02]">
            {logs.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#c6bce3]">Harakatlar jurnali bo'sh.</p>
            ) : (
              logs.map((l) => (
                <div key={l.id} className="px-4 py-2.5 text-xs flex items-center justify-between gap-2">
                  <span className="text-white font-mono">
                    {l.action} {l.targetId ? `· ${l.targetId}` : ''}
                  </span>
                  <span className="text-[#b5aad6] tabular-nums">{formatUzDateTime(l.createdAt)}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </ModalShell>
  );
}
