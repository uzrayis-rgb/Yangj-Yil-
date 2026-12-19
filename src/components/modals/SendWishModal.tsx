import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Send, User } from 'lucide-react';
import { ModalShell } from '../ModalShell.tsx';
import {
  completeActivity,
  countWishesSentToRecipient,
  fetchRecipientsList,
  sendWishAtomic,
} from '../../lib/store.ts';
import type { UserProfile } from '../../types.ts';

interface SendWishModalProps {
  profile: UserProfile | null;
  initialRecipient: UserProfile | null;
  onRequireSignIn: () => void;
  onWishSent: () => void;
  onClose: () => void;
}

export function SendWishModal({
  profile,
  initialRecipient,
  onRequireSignIn,
  onWishSent,
  onClose,
}: SendWishModalProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [recipients, setRecipients] = useState<UserProfile[]>([]);
  const [selectedRecipient, setSelectedRecipient] = useState<UserProfile | null>(initialRecipient);
  const [remaining, setRemaining] = useState<number>(2);
  const [identityType, setIdentityType] = useState<'name' | 'username'>(
    profile?.username ? 'username' : 'name',
  );
  const [customName, setCustomName] = useState(profile?.displayName || '');
  const [usernameValue, setUsernameValue] = useState(profile?.username || '');
  const [wishText, setWishText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    fetchRecipientsList(50).then((list) => {
      const others = list.filter((p) => p.uid !== profile.uid);
      setRecipients(others);
      if (initialRecipient && initialRecipient.uid !== profile.uid) {
        setSelectedRecipient(initialRecipient);
      }
    });
  }, [profile, initialRecipient]);

  useEffect(() => {
    if (!profile || !selectedRecipient) return;
    countWishesSentToRecipient(profile.uid, selectedRecipient.uid).then((info) => {
      setRemaining(info.remaining);
    });
  }, [profile, selectedRecipient]);

  const effectiveSenderName =
    identityType === 'username'
      ? `@${usernameValue.trim().replace(/^@/, '')}`
      : customName.trim();

  const handleConfirmSend = async () => {
    if (!profile || !selectedRecipient || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await sendWishAtomic({
        senderId: profile.uid,
        recipientId: selectedRecipient.uid,
        recipientDisplayName: selectedRecipient.displayName,
        senderDisplayName: effectiveSenderName,
        senderUsername: identityType === 'username' ? usernameValue.trim().replace(/^@/, '') : undefined,
        identityType,
        wishText,
      });
      await completeActivity(profile.uid, 'send_wish');
      setStep(4);
      onWishSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tilak yuborishda xatolik yuz berdi.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!profile) {
    return (
      <ModalShell
        title="Tilak yuborish"
        subtitle={
          initialRecipient
            ? `${initialRecipient.displayName}ga Yangi yil tilagi yuboring`
            : "Anonim tilak yuborish taqiqlangan"
        }
        onClose={onClose}
      >
        <div className="py-8 text-center space-y-4">
          <User className="w-10 h-10 text-[#f6dc99] mx-auto" />
          <p className="text-sm text-[#d4cbe8] max-w-md mx-auto leading-relaxed">
            Har bir tilak yuboruvchining ismi yoki Telegram username orqali tasdiqlanadi. Tilak yuborish uchun tizimga kiring.
          </p>
          <button
            type="button"
            onClick={onRequireSignIn}
            className="px-6 py-2.5 rounded-xl bg-[#e2b85b] text-[#140c30] font-semibold text-sm hover:bg-[#f0ca72] transition-colors cursor-pointer"
          >
            Kirish va davom etish
          </button>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell
      title="Sehrli pochta qutisi"
      subtitle={
        step === 4
          ? "Tilakingiz muvaffaqiyatli muhrlandi"
          : `${step}-qadam / 3 · Bitta foydalanuvchiga maksimal 2 ta tilak`
      }
      onClose={onClose}
    >
      <div className="space-y-5">
        {error && (
          <div className="p-3 rounded-lg bg-[#3b1829] border border-rose-400/35 text-xs text-rose-100">
            {error}
          </div>
        )}

        {step === 1 && (
          <div className="space-y-5">
            <div>
              <label className="block text-xs font-semibold text-[#f6dc99] mb-2">
                Qabul qiluvchi
              </label>
              {recipients.length === 0 && !selectedRecipient ? (
                <p className="text-xs text-[#c6bce3] p-4 rounded-xl bg-white/[0.04] border border-white/10 leading-relaxed">
                  Hozircha boshqa ishtirokchilar ro'yxatdan o'tmagan. Shaxsiy havolangizni do'stlaringizga yuboring va ular kirgach tilak almashing!
                </p>
              ) : (
                <select
                  value={selectedRecipient?.uid || ''}
                  onChange={(e) => {
                    const found = recipients.find((r) => r.uid === e.target.value) || null;
                    setSelectedRecipient(found);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d0824] border border-white/15 text-sm text-white focus:outline-none focus:border-[#e2b85b]"
                >
                  <option value="">Ishtirokchini tanlang...</option>
                  {selectedRecipient && !recipients.some((r) => r.uid === selectedRecipient.uid) && (
                    <option value={selectedRecipient.uid}>
                      {selectedRecipient.displayName}
                      {selectedRecipient.username ? ` (@${selectedRecipient.username})` : ''}
                    </option>
                  )}
                  {recipients.map((r) => (
                    <option key={r.uid} value={r.uid}>
                      {r.displayName}
                      {r.username ? ` (@${r.username})` : ''}
                    </option>
                  ))}
                </select>
              )}
              {selectedRecipient && (
                <p className="text-xs text-[#c9bee8] mt-2 tabular-nums">
                  {selectedRecipient.displayName} uchun qolgan tilak limiti: <strong className="text-[#f9e19f]">{remaining} / 2</strong>
                </p>
              )}
            </div>

            <div className="space-y-2.5">
              <label className="block text-xs font-semibold text-[#f6dc99]">
                Kim sifatida yuborasiz? (Anonim yuborish mumkin emas)
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIdentityType('name')}
                  className={`py-2.5 px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    identityType === 'name'
                      ? 'bg-[#e2b85b]/15 border-[#e2b85b] text-[#f9e19f]'
                      : 'bg-white/[0.03] border-white/10 text-[#c9bee8] hover:border-white/25'
                  }`}
                >
                  Shaxsiy / Haqiqiy ism
                </button>
                <button
                  type="button"
                  onClick={() => setIdentityType('username')}
                  className={`py-2.5 px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    identityType === 'username'
                      ? 'bg-[#e2b85b]/15 border-[#e2b85b] text-[#f9e19f]'
                      : 'bg-white/[0.03] border-white/10 text-[#c9bee8] hover:border-white/25'
                  }`}
                >
                  Telegram username
                </button>
              </div>

              {identityType === 'name' ? (
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  maxLength={100}
                  placeholder="Masalan: Dilshod Karimov"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d0824] border border-white/15 text-sm text-white focus:outline-none focus:border-[#e2b85b]"
                />
              ) : (
                <input
                  type="text"
                  value={usernameValue}
                  onChange={(e) => setUsernameValue(e.target.value)}
                  maxLength={64}
                  placeholder="@username"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d0824] border border-white/15 text-sm text-white focus:outline-none focus:border-[#e2b85b]"
                />
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={
                  !selectedRecipient ||
                  remaining <= 0 ||
                  (identityType === 'name' ? customName.trim().length < 2 : usernameValue.trim().replace(/^@/, '').length < 2)
                }
                onClick={() => {
                  setError(null);
                  setStep(2);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#e2b85b] text-[#140c30] text-sm font-semibold disabled:opacity-40 cursor-pointer"
              >
                Davom etish
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#f6dc99] mb-2">
                {selectedRecipient?.displayName} uchun Yangi yil tilagingiz
              </label>
              <textarea
                rows={5}
                value={wishText}
                onChange={(e) => setWishText(e.target.value)}
                maxLength={800}
                placeholder="Samimiy tilaklaringizni yozing. Bu xabar 2027-yil 1-yanvar soat 00:00 da ochiladi..."
                className="w-full px-3.5 py-3 rounded-xl bg-[#0d0824] border border-white/15 text-sm text-white leading-relaxed focus:outline-none focus:border-[#e2b85b] resize-none"
              />
              <div className="flex justify-between text-[11px] text-[#b5aad6] mt-1.5 tabular-nums">
                <span>Qabul qiluvchi 1-yanvargacha faqat ismingizni ko'radi</span>
                <span>{wishText.length} / 800</span>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs text-[#d4cbe8] hover:text-white cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Orqaga
              </button>
              <button
                type="button"
                disabled={wishText.trim().length < 2}
                onClick={() => setStep(3)}
                className="px-6 py-2.5 rounded-xl bg-[#e2b85b] text-[#140c30] text-sm font-semibold disabled:opacity-40 cursor-pointer"
              >
                Ko'rib chiqish
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="p-5 rounded-xl bg-[#1d1342] border border-[#e2b85b]/35 space-y-3">
              <div className="flex items-center justify-between text-xs text-[#cfc5e8]">
                <span>Kimga: <strong className="text-white">{selectedRecipient?.displayName}</strong></span>
                <span>Kimdan: <strong className="text-[#f9e19f]">{effectiveSenderName}</strong></span>
              </div>
              <p className="text-sm text-white leading-relaxed whitespace-pre-wrap pt-2 border-t border-white/10">
                {wishText.trim()}
              </p>
            </div>
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs text-[#d4cbe8] hover:text-white cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Tahrirlash
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmSend}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#e2b85b] text-[#140c30] text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Yuborilmoqda...' : 'Tasdiqlash va yuborish'}
              </button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="py-8 text-center space-y-4">
            <CheckCircle2 className="w-12 h-12 text-[#f6dc99] mx-auto" />
            <div className="space-y-1.5">
              <h3 className="font-display text-xl text-white">Tilakingiz yo'lga chiqdi!</h3>
              <p className="text-sm text-[#cfc5e8] max-w-md mx-auto leading-relaxed">
                {selectedRecipient?.displayName} hozir siz yuborganingizni ko'radi, ammo matn 2027-yil 1-yanvar soat 00:00 da avtomatik ochiladi.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2.5 rounded-xl bg-[#e2b85b] text-[#140c30] text-sm font-semibold cursor-pointer"
            >
              Qishloqqa qaytish
            </button>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
