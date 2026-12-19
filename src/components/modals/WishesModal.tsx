import { useEffect, useState } from 'react';
import { Flag, Lock, MailOpen, Send } from 'lucide-react';
import { ModalShell } from '../ModalShell.tsx';
import { fetchMyReceivedWishes, fetchMySentWishes, reportWish } from '../../lib/store.ts';
import {
  formatUzDateTime,
  LOCKED_WISH_NOTICE_UZ,
  type UserProfile,
  type WishItem,
} from '../../types.ts';

interface WishesModalProps {
  profile: UserProfile | null;
  isRevealed: boolean;
  onRequireSignIn: () => void;
  onOpenSend: () => void;
  onClose: () => void;
}

export function WishesModal({
  profile,
  isRevealed,
  onRequireSignIn,
  onOpenSend,
  onClose,
}: WishesModalProps) {
  const [tab, setTab] = useState<'received' | 'sent'>('received');
  const [received, setReceived] = useState<WishItem[]>([]);
  const [sent, setSent] = useState<WishItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportingWishId, setReportingWishId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      fetchMyReceivedWishes(profile.uid, isRevealed),
      fetchMySentWishes(profile.uid),
    ])
      .then(([rec, snt]) => {
        if (!active) return;
        setReceived(rec);
        setSent(snt);
      })
      .catch(() => {
        if (active) setError("Tilaklarni yuklashda xatolik yuz berdi.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [profile, isRevealed]);

  const submitReport = async (wishId: string) => {
    if (!profile) return;
    try {
      await reportWish(wishId, profile.uid, reportReason);
      setReceived((prev) => prev.map((w) => (w.id === wishId ? { ...w, status: 'reported' } : w)));
      setReportingWishId(null);
      setReportReason('');
      setReportFeedback("Shikoyatingiz administratorga yuborildi.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Shikoyat yuborib bo'lmadi.");
    }
  };

  if (!profile) {
    return (
      <ModalShell
        title="Tilaklarim"
        subtitle="Sizga yuborilgan Yangi yil tilaklarini ko'rish uchun kiring"
        onClose={onClose}
      >
        <div className="py-8 text-center space-y-4">
          <Lock className="w-10 h-10 text-[#f6dc99] mx-auto" />
          <p className="text-sm text-[#d4cbe8] max-w-md mx-auto leading-relaxed">
            Shaxsiy tilaklar qutingizni ochish, kimlar tilak yuborganini ko'rish va 1-yanvar soat 00:00 da ularni o'qish uchun tizimga kiring.
          </p>
          <button
            type="button"
            onClick={onRequireSignIn}
            className="px-6 py-2.5 rounded-xl bg-[#e2b85b] text-[#140c30] font-semibold text-sm hover:bg-[#f0ca72] transition-colors cursor-pointer"
          >
            Kirish
          </button>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell
      title="Tilaklarim"
      subtitle={`Qabul qilingan: ${received.length} ta · Yuborilgan: ${sent.length} ta`}
      onClose={onClose}
    >
      <div className="space-y-5">
        {/* Segmented control tabs */}
        <div className="flex items-center gap-1 p-1 bg-white/5 rounded-xl border border-white/10">
          <button
            type="button"
            onClick={() => setTab('received')}
            className={`flex-1 py-2 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'received' ? 'bg-[#e2b85b] text-[#140c30]' : 'text-[#d1c8ea] hover:text-white'
            }`}
          >
            Menga kelgan ({received.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('sent')}
            className={`flex-1 py-2 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'sent' ? 'bg-[#e2b85b] text-[#140c30]' : 'text-[#d1c8ea] hover:text-white'
            }`}
          >
            Yuborganlarim ({sent.length})
          </button>
        </div>

        {tab === 'received' && !isRevealed && (
          <div className="p-4 rounded-xl bg-[#241652] border border-[#e2b85b]/35 text-sm text-[#f7eed4] whitespace-pre-line leading-relaxed">
            {LOCKED_WISH_NOTICE_UZ}
          </div>
        )}

        {reportFeedback && (
          <div className="p-3 rounded-lg bg-[#1d3b2f] border border-emerald-400/35 text-xs text-emerald-100">
            {reportFeedback}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-[#3b1829] border border-rose-400/35 text-xs text-rose-100">
            {error}
          </div>
        )}

        {loading ? (
          <p className="py-10 text-center text-sm text-[#c6bce3]">Yuklanmoqda...</p>
        ) : tab === 'received' ? (
          received.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <MailOpen className="w-9 h-9 text-[#a79bc9] mx-auto" />
              <p className="text-sm text-[#c6bce3]">
                Hozircha sizga tilak kelmagan. Shaxsiy havolangizni do'stlaringizga ulashing!
              </p>
              <button
                type="button"
                onClick={onOpenSend}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#e2b85b] text-[#140c30] text-sm font-semibold hover:bg-[#f0ca72] transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
                Tilak yuborish
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {received.map((w) => (
                <div
                  key={w.id}
                  className="p-4 rounded-xl bg-white/[0.04] border border-white/10 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[#f9e19f]">
                        {w.identityType === 'username'
                          ? `@${(w.senderUsername || w.senderDisplayName).replace(/^@/, '')}`
                          : w.senderDisplayName}
                      </p>
                      <p className="text-xs text-[#b5aad6] mt-0.5 tabular-nums">
                        {formatUzDateTime(w.createdAt)} · Tilak #{w.slot}
                        {w.status === 'reported' ? ' · Tekshiruvda' : ''}
                      </p>
                    </div>
                    {w.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => setReportingWishId(reportingWishId === w.id ? null : w.id)}
                        className="text-xs text-[#b5aad6] hover:text-rose-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        Shikoyat
                      </button>
                    )}
                  </div>

                  {isRevealed && !w.isLocked && w.wishText ? (
                    <p className="text-sm text-white leading-relaxed pt-2 border-t border-white/10 whitespace-pre-wrap">
                      {w.wishText}
                    </p>
                  ) : (
                    <div className="flex items-center gap-2 pt-2 border-t border-white/10 text-xs text-[#c9bee8]">
                      <Lock className="w-3.5 h-3.5 text-[#e2b85b] shrink-0" />
                      <span>Tilak matni 2027-yil 1-yanvar soat 00:00 da ochiladi.</span>
                    </div>
                  )}

                  {reportingWishId === w.id && (
                    <div className="pt-2 flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value)}
                        placeholder="Shikoyat sababini yozing..."
                        maxLength={400}
                        className="flex-1 px-3 py-2 rounded-lg bg-[#0d0824] border border-white/15 text-xs text-white focus:outline-none focus:border-[#e2b85b]"
                      />
                      <button
                        type="button"
                        onClick={() => submitReport(w.id)}
                        className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                      >
                        Yuborish
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        ) : sent.length === 0 ? (
          <div className="py-10 text-center space-y-3">
            <p className="text-sm text-[#c6bce3]">Siz hali hech kimga tilak yubormagansiz.</p>
            <button
              type="button"
              onClick={onOpenSend}
              className="px-5 py-2.5 rounded-xl bg-[#e2b85b] text-[#140c30] text-sm font-semibold cursor-pointer"
            >
              Birinchi tilakni yuborish
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {sent.map((w) => (
              <div
                key={w.id}
                className="p-4 rounded-xl bg-white/[0.04] border border-white/10 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[#b5aad6]">
                  <span className="font-semibold text-[#f9e19f]">
                    Kimga: {w.recipientDisplayName}
                  </span>
                  <span className="tabular-nums">{formatUzDateTime(w.createdAt)}</span>
                </div>
                {w.wishText && (
                  <p className="text-sm text-[#f1ecff] leading-relaxed whitespace-pre-wrap">
                    {w.wishText}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
}
