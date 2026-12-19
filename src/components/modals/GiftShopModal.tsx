import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Gift,
  LogIn,
  Search,
  Send,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { ModalShell } from '../ModalShell.tsx';
import { GiftPreview3D } from '../GiftPreview3D.tsx';
import {
  GIFT_CATEGORIES,
  GIFTS_CATALOG,
  type GiftCategory,
  type GiftDefinition,
} from '../../data/giftsCatalog.ts';
import { completeActivity, fetchRecipientsList, sendTreeGift } from '../../lib/store.ts';
import { winterAudio } from '../../lib/audio.ts';
import type { TreeGiftItem, UserProfile } from '../../types.ts';

interface GiftShopModalProps {
  profile: UserProfile | null;
  existingGifts: TreeGiftItem[];
  onRequireSignIn: () => void;
  onGiftSent: (gift: TreeGiftItem) => void;
  onClose: () => void;
}

export function GiftShopModal({
  profile,
  existingGifts,
  onRequireSignIn,
  onGiftSent,
  onClose,
}: GiftShopModalProps) {
  const [category, setCategory] = useState<GiftCategory>('all');
  const [search, setSearch] = useState('');
  const [selectedGift, setSelectedGift] = useState<GiftDefinition>(GIFTS_CATALOG[0]);
  const [recipients, setRecipients] = useState<UserProfile[]>([]);
  const [loadingRecipients, setLoadingRecipients] = useState(false);
  const [recipientUid, setRecipientUid] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentGift, setSentGift] = useState<TreeGiftItem | null>(null);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoadingRecipients(true);
    fetchRecipientsList(60)
      .then((list) => {
        if (!active) return;
        setRecipients(list);
        const preferred = list.find((u) => u.uid !== profile.uid) || list[0];
        if (preferred) setRecipientUid(preferred.uid);
      })
      .catch(() => {
        if (active) setError("Foydalanuvchilar ro'yxatini yuklab bo'lmadi.");
      })
      .finally(() => {
        if (active) setLoadingRecipients(false);
      });
    return () => {
      active = false;
    };
  }, [profile]);

  const filteredGifts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return GIFTS_CATALOG.filter((g) => {
      if (category !== 'all' && g.category !== category) return false;
      if (q && !g.nameUz.toLowerCase().includes(q) && !g.category.includes(q)) return false;
      return true;
    });
  }, [category, search]);

  const selectedRecipient = useMemo(
    () => recipients.find((r) => r.uid === recipientUid) || null,
    [recipients, recipientUid],
  );

  const handleSelectGift = (gift: GiftDefinition) => {
    winterAudio.playSfx('click');
    setSelectedGift(gift);
    setError(null);
  };

  const handleCategoryChange = (cat: GiftCategory) => {
    winterAudio.playSfx('click');
    setCategory(cat);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || sending) return;
    setError(null);

    if (!selectedRecipient) {
      setError("Iltimos, sovg‘ani qabul qiluvchini tanlang.");
      return;
    }
    const cleanMsg = customMessage.trim();
    if (cleanMsg.length < 1) {
      setError("Iltimos, sovg‘a bilan birga o‘z xabaringizni yozing.");
      return;
    }

    setSending(true);
    try {
      const created = await sendTreeGift({
        sender: profile,
        recipient: selectedRecipient,
        giftModelId: selectedGift.id,
        customMessage: cleanMsg,
        existingCount: existingGifts.length,
        usedSlots: existingGifts.map((g) => g.slotIndex),
      });
      winterAudio.playSfx('send');
      window.setTimeout(() => winterAudio.playSfx('success'), 260);
      completeActivity(profile.uid, 'send_wish').catch(() => undefined);
      setSentGift(created);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Sovg‘ani yuborishda xatolik yuz berdi. Qayta urinib ko‘ring.";
      setError(msg);
    } finally {
      setSending(false);
    }
  };

  const senderLabel = profile
    ? `@${(profile.username || profile.displayName.replace(/\s+/g, '_')).replace(/^@/, '')}`
    : '';
  const recipientLabel = selectedRecipient
    ? `@${(selectedRecipient.username || selectedRecipient.displayName.replace(/\s+/g, '_')).replace(/^@/, '')}`
    : '';

  if (!profile) {
    return (
      <ModalShell
        title="Sovg‘alar do‘koni (50)"
        subtitle="Archa ostiga haqiqiy 3D sovg‘a joylashtiring"
        onClose={onClose}
        maxWidth="max-w-lg"
      >
        <div className="py-8 text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#241752] border border-[#e2b85b]/35 flex items-center justify-center">
            <Gift className="w-8 h-8 text-[#f6dc99]" />
          </div>
          <p className="text-sm text-[#d4cae8] leading-relaxed max-w-sm mx-auto">
            50 ta noyob 3D sovg‘adan birini tanlash, shaxsiy xabar yozish va uni archa ostida
            barcha foydalanuvchilar ko‘radigan qilib joylashtirish uchun tizimga kiring.
          </p>
          <button
            type="button"
            onClick={() => {
              winterAudio.playSfx('click');
              onRequireSignIn();
            }}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#e2b85b] hover:bg-[#f0ca72] text-[#140c30] text-sm font-bold cursor-pointer transition-colors"
          >
            <LogIn className="w-4 h-4" />
            Hisobga kirish
          </button>
        </div>
      </ModalShell>
    );
  }

  if (sentGift) {
    return (
      <ModalShell
        title="Sovg‘a archa ostiga qo‘yildi!"
        subtitle="Barcha foydalanuvchilar uni real vaqtda ko‘rishmoqda"
        onClose={onClose}
        maxWidth="max-w-lg"
      >
        <div className="py-4 text-center space-y-4">
          <div className="animate-scale-in">
            <GiftPreview3D gift={selectedGift} />
          </div>
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-xs font-semibold">
            <CheckCircle2 className="w-4 h-4" />
            Muvaffaqiyatli yuborildi
          </div>
          <div className="space-y-1">
            <p className="font-display text-lg text-[#f9e19f] font-bold">{sentGift.giftName}</p>
            <p className="text-xs text-[#cfc5e8]">
              <span className="text-white font-semibold">@{sentGift.senderUsername}</span>
              {' → '}
              <span className="text-[#f6dc99] font-semibold">@{sentGift.recipientUsername}</span>
            </p>
          </div>
          <p className="p-3 rounded-xl bg-white/[0.04] border border-white/10 text-sm text-[#e8e1f8] italic">
            “{sentGift.customMessage}”
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
            <button
              type="button"
              onClick={() => {
                winterAudio.playSfx('gift');
                onGiftSent(sentGift);
                onClose();
              }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#e2b85b] hover:bg-[#f0ca72] text-[#140c30] text-sm font-bold cursor-pointer"
            >
              <Eye className="w-4 h-4" />
              Archada ko‘rish
            </button>
            <button
              type="button"
              onClick={() => {
                winterAudio.playSfx('click');
                setSentGift(null);
                setCustomMessage('');
              }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              Yana sovg‘a yuborish
            </button>
          </div>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell
      title="Sovg‘alar do‘koni — 50 ta noyob 3D model"
      subtitle="Har qanday sovg‘ani tanlang, istalgan xabaringizni yozing va do‘stingizga archa ostiga yuboring"
      onClose={onClose}
      maxWidth="max-w-4xl"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Catalog Browser */}
        <div className="lg:col-span-7 space-y-3 min-w-0">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#a99ec9] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Sovg‘a nomini qidiring..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#0d0824] border border-white/15 text-sm text-white placeholder:text-[#8f83b3] focus:outline-none focus:border-[#e2b85b]"
              />
            </div>
            <span className="text-xs font-mono text-[#c6bce3] whitespace-nowrap">
              {filteredGifts.length}/50
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {GIFT_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategoryChange(cat.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  category === cat.id
                    ? 'bg-[#e2b85b] text-[#140c30]'
                    : 'bg-white/[0.06] text-[#d1c8ea] hover:bg-white/12'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[380px] overflow-y-auto village-scroll pr-1">
            {filteredGifts.length === 0 ? (
              <div className="col-span-full py-8 text-center text-sm text-[#b5aad6]">
                Qidiruv bo‘yicha sovg‘a topilmadi.
              </div>
            ) : (
              filteredGifts.map((gift) => {
                const active = gift.id === selectedGift.id;
                return (
                  <button
                    key={gift.id}
                    type="button"
                    onClick={() => handleSelectGift(gift)}
                    className={`group text-left p-2.5 rounded-xl border transition-all cursor-pointer flex flex-col gap-2 ${
                      active
                        ? 'bg-[#2a1a5e] border-[#e2b85b] shadow-lg shadow-[#e2b85b]/15'
                        : 'bg-white/[0.04] border-white/10 hover:border-white/25 hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="w-8 h-8 rounded-lg flex items-center justify-center border border-white/20 shrink-0"
                        style={{
                          background: `linear-gradient(135deg, ${gift.hexPrimary} 0%, ${gift.hexAccent} 100%)`,
                        }}
                      >
                        <Gift className="w-4 h-4 text-white drop-shadow" />
                      </span>
                      <span className="font-mono text-[10px] text-[#c6bce3]">
                        #{String(gift.index).padStart(2, '0')}
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-white leading-snug line-clamp-2">
                      {gift.nameUz}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: 3D Preview + Send Form */}
        <form onSubmit={handleSubmit} className="lg:col-span-5 space-y-3.5">
          <div>
            <GiftPreview3D gift={selectedGift} />
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-display text-sm sm:text-base font-bold text-[#f9e19f] truncate">
                  {selectedGift.nameUz}
                </p>
                <p className="text-[11px] text-[#b5aad6]">
                  Model #{String(selectedGift.index).padStart(2, '0')} · Jonli 3D ko‘rinish
                </p>
              </div>
              <span
                className="w-6 h-6 rounded-full border border-white/25 shrink-0"
                style={{
                  background: `linear-gradient(135deg, ${selectedGift.hexPrimary}, ${selectedGift.hexAccent})`,
                }}
              />
            </div>
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#f6dc99] mb-1.5">
              <Users className="w-3.5 h-3.5" />
              Qabul qiluvchini tanlang
            </label>
            {loadingRecipients ? (
              <p className="text-xs text-[#b5aad6] py-2">Ro‘yxat yuklanmoqda...</p>
            ) : recipients.length === 0 ? (
              <p className="text-xs text-amber-200/90 p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/25">
                Hozircha ro‘yxatdan o‘tgan foydalanuvchilar topilmadi.
              </p>
            ) : (
              <select
                value={recipientUid}
                onChange={(e) => setRecipientUid(e.target.value)}
                required
                className="w-full px-3 py-2.5 rounded-xl bg-[#0d0824] border border-white/15 text-sm text-white focus:outline-none focus:border-[#e2b85b]"
              >
                {recipients.map((r) => {
                  const tag = r.username ? `@${r.username}` : r.displayName;
                  return (
                    <option key={r.uid} value={r.uid}>
                      {r.displayName} ({tag}){r.uid === profile.uid ? ' — o‘zingiz' : ''}
                    </option>
                  );
                })}
              </select>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-[#f6dc99]">Shaxsiy xabaringiz</label>
              <span className="font-mono text-[11px] text-[#b5aad6] tabular-nums">
                {customMessage.length}/600
              </span>
            </div>
            <textarea
              rows={3}
              maxLength={600}
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              placeholder="Istalgan tabrik yoki samimiy xabaringizni yozing..."
              required
              className="w-full px-3 py-2.5 rounded-xl bg-[#0d0824] border border-white/15 text-sm text-white placeholder:text-[#8f83b3] focus:outline-none focus:border-[#e2b85b] resize-none"
            />
          </div>

          {/* Preview badge before sending */}
          {selectedRecipient && (
            <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-[11px] text-[#cfc5e8] space-y-1">
              <div className="flex items-center gap-1.5 text-[#f6dc99] font-semibold">
                <UserCheck className="w-3.5 h-3.5" />
                <span className="truncate">
                  {senderLabel} → {recipientLabel}
                </span>
              </div>
              <p className="text-[#bdb2dc] line-clamp-2">
                {customMessage.trim() ? `“${customMessage.trim()}”` : 'Xabaringiz archa ostidagi sovg‘ada ko‘rinadi.'}
              </p>
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={sending || !selectedRecipient || customMessage.trim().length === 0}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#e2b85b] hover:bg-[#f0ca72] disabled:opacity-50 disabled:cursor-not-allowed text-[#140c30] text-sm font-bold transition-colors cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {sending ? 'Archa ostiga joylashtirilmoqda...' : 'Sovg‘ani yuborish'}
          </button>
        </form>
      </div>
    </ModalShell>
  );
}
