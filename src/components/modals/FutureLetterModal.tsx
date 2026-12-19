import { useEffect, useState } from 'react';
import { Gift, Lock, Sparkles } from 'lucide-react';
import { ModalShell } from '../ModalShell.tsx';
import { completeActivity, fetchMyFutureLetter, saveFutureLetter } from '../../lib/store.ts';
import { formatUzDateTime, type FutureLetterItem, type UserProfile } from '../../types.ts';

interface FutureLetterModalProps {
  profile: UserProfile | null;
  serverNowMs: number;
  futureUnlockAtMs: number;
  onRequireSignIn: () => void;
  onSaved: () => void;
  onClose: () => void;
}

export function FutureLetterModal({
  profile,
  serverNowMs,
  futureUnlockAtMs,
  onRequireSignIn,
  onSaved,
  onClose,
}: FutureLetterModalProps) {
  const [letter, setLetter] = useState<FutureLetterItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState("2028-yilgi menga salom");
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setLoading(true);
    fetchMyFutureLetter(profile.uid, serverNowMs)
      .then((item) => setLetter(item))
      .catch(() => setError("Maktub holatini yuklashda xatolik yuz berdi."))
      .finally(() => setLoading(false));
  }, [profile, serverNowMs]);

  const handleSave = async () => {
    if (!profile || saving) return;
    setSaving(true);
    setError(null);
    try {
      const unlockDate = new Date(futureUnlockAtMs);
      await saveFutureLetter(profile.uid, title, text, unlockDate);
      await completeActivity(profile.uid, 'future_letter');
      setLetter({
        id: profile.uid,
        userId: profile.uid,
        title: title.trim(),
        unlockAt: unlockDate,
        isUnlocked: false,
        createdAt: new Date(serverNowMs),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Maktubni saqlashda xatolik yuz berdi.");
    } finally {
      setSaving(false);
    }
  };

  const targetDate = letter?.unlockAt || new Date(futureUnlockAtMs);
  const remainingDays = Math.max(0, Math.ceil((targetDate.getTime() - serverNowMs) / 86400_000));

  if (!profile) {
    return (
      <ModalShell
        title="Kelajakdagi o'zingizga xat"
        subtitle="Ochilish sanasi: 2028-yil 1-yanvar 00:00 (Toshkent)"
        onClose={onClose}
      >
        <div className="py-8 text-center space-y-4">
          <Gift className="w-10 h-10 text-[#f6dc99] mx-auto" />
          <p className="text-sm text-[#d4cbe8] max-w-md mx-auto leading-relaxed">
            Kelajakdagi o'zingizga shaxsiy maktub yozib muhrlash uchun tizimga kiring. Xatingiz belgilangan sanagacha maxfiy saqlanadi.
          </p>
          <button
            type="button"
            onClick={onRequireSignIn}
            className="px-6 py-2.5 rounded-xl bg-[#e2b85b] text-[#140c30] text-sm font-semibold cursor-pointer"
          >
            Kirish
          </button>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell
      title="Kelajakdagi o'zingizga xat"
      subtitle={`Ochilish sanasi: ${formatUzDateTime(targetDate)} (Toshkent vaqti)`}
      onClose={onClose}
    >
      <div className="space-y-5">
        {error && (
          <div className="p-3 rounded-lg bg-[#3b1829] border border-rose-400/35 text-xs text-rose-100">
            {error}
          </div>
        )}

        {loading ? (
          <p className="py-10 text-center text-sm text-[#c6bce3]">Yuklanmoqda...</p>
        ) : letter ? (
          <div className="p-5 rounded-xl bg-[#201448] border border-[#e2b85b]/35 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg text-[#f9e19f]">{letter.title}</h3>
                <p className="text-xs text-[#cfc5e8] mt-1 tabular-nums">
                  Muhrlangan: {formatUzDateTime(letter.createdAt)} · Ochilishiga: {remainingDays} kun qoldi
                </p>
              </div>
              {letter.isUnlocked ? (
                <Sparkles className="w-6 h-6 text-[#f6dc99] shrink-0" />
              ) : (
                <Lock className="w-6 h-6 text-[#e2b85b] shrink-0" />
              )}
            </div>

            {letter.isUnlocked && letter.letterText ? (
              <p className="text-sm text-white leading-relaxed pt-3 border-t border-white/10 whitespace-pre-wrap">
                {letter.letterText}
              </p>
            ) : (
              <p className="text-sm text-[#dfd6f5] leading-relaxed pt-3 border-t border-white/10">
                Xatingiz ishonchli muhrlangan. U belgilangan sanada — {formatUzDateTime(letter.unlockAt)} da avtomatik ochiladi. Ungacha hatto siz ham matnni ko'ra olmaysiz.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#f6dc99] mb-2">
                Maktub sarlavhasi
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d0824] border border-white/15 text-sm text-white focus:outline-none focus:border-[#e2b85b]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#f6dc99] mb-2">
                2028-yilgi o'zingizga xatingiz
              </label>
              <textarea
                rows={6}
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={2500}
                placeholder="Orzularingiz, maqsadlaringiz va kelajakdagi o'zingizga tilaklaringizni yozing..."
                className="w-full px-3.5 py-3 rounded-xl bg-[#0d0824] border border-white/15 text-sm text-white leading-relaxed focus:outline-none focus:border-[#e2b85b] resize-none"
              />
              <div className="flex justify-between text-[11px] text-[#b5aad6] mt-1.5 tabular-nums">
                <span>Saqlangandan so'ng {remainingDays} kun yopiq turadi</span>
                <span>{text.length} / 2500</span>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={saving || title.trim().length < 2 || text.trim().length < 5}
                onClick={handleSave}
                className="px-6 py-2.5 rounded-xl bg-[#e2b85b] text-[#140c30] text-sm font-semibold disabled:opacity-40 cursor-pointer"
              >
                {saving ? 'Muhrlanmoqda...' : 'Xatni muhrlash'}
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
