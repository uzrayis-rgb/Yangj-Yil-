import { useState } from 'react';
import { Copy, Check, LogOut, Share2, Shield, MessageSquareText } from 'lucide-react';
import { ModalShell } from '../ModalShell.tsx';
import { completeActivity, updateOwnProfile } from '../../lib/store.ts';
import {
  buildShareMessage,
  SHARE_MESSAGE_AFTER_LINK,
  SHARE_MESSAGE_BEFORE_LINK,
  type UserProfile,
} from '../../types.ts';

interface ProfileModalProps {
  profile: UserProfile | null;
  botUsername: string | null;
  isAdmin: boolean;
  onRequireSignIn: () => void;
  onSignOut: () => void;
  onOpenAdmin: () => void;
  onProfileUpdated: (name: string, username?: string) => void;
  onClose: () => void;
}

export function ProfileModal({
  profile,
  botUsername,
  isAdmin,
  onRequireSignIn,
  onSignOut,
  onOpenAdmin,
  onProfileUpdated,
  onClose,
}: ProfileModalProps) {
  const [copied, setCopied] = useState<'link' | 'message' | null>(null);
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  if (!profile) {
    return (
      <ModalShell
        title="Profilim"
        subtitle="Shaxsiy havola olish va statistikani kuzatish uchun kiring"
        onClose={onClose}
      >
        <div className="py-8 text-center space-y-4">
          <p className="text-sm text-[#d4cbe8] max-w-md mx-auto leading-relaxed">
            Ro'yxatdan o'tganingizdan so'ng sizga maxsus taklif havolasi beriladi va do'stlaringizdan tilaklar qabul qila olasiz.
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

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const personalLink = botUsername
    ? `https://t.me/${botUsername}?start=${encodeURIComponent(profile.referralCode)}`
    : `${origin}/?ref=${encodeURIComponent(profile.referralCode)}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(personalLink);
      setCopied('link');
      await completeActivity(profile.uid, 'share_link');
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setNotice("Havolani qo'lda nusxalang.");
    }
  };

  const handleCopyInvitation = async () => {
    try {
      await navigator.clipboard.writeText(buildShareMessage(personalLink));
      setCopied('message');
      await completeActivity(profile.uid, 'share_link');
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setNotice("Taklif matnini qo'lda nusxalang.");
    }
  };

  const handleTelegramShare = async () => {
    await completeActivity(profile.uid, 'share_link');
    const text = buildShareMessage(personalLink);
    const tgShareUrl = `https://t.me/share/url?url=${encodeURIComponent(personalLink)}&text=${encodeURIComponent(text)}`;
    window.location.assign(tgShareUrl);
  };

  const handleSave = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const updated = await updateOwnProfile(profile.uid, { displayName });
      onProfileUpdated(updated.displayName, updated.username);
      setNotice("Profil yangilandi.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Yangilashda xatolik.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title={profile.displayName}
      subtitle={profile.username ? `@${profile.username}` : "Shaxsiy profil va taklif havolasi"}
      onClose={onClose}
    >
      <div className="space-y-5">
        {/* Stats Row */}
        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10">
            <p className="font-mono tabular-nums text-xl font-bold text-[#f9e19f]">
              {profile.receivedCount}
            </p>
            <p className="text-[11px] text-[#c6bce3] mt-0.5">Kelgan</p>
          </div>
          <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10">
            <p className="font-mono tabular-nums text-xl font-bold text-white">
              {profile.sentCount}
            </p>
            <p className="text-[11px] text-[#c6bce3] mt-0.5">Yuborilgan</p>
          </div>
          <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10">
            <p className="font-mono tabular-nums text-xl font-bold text-white">
              {profile.referralCount}
            </p>
            <p className="text-[11px] text-[#c6bce3] mt-0.5">Takliflar</p>
          </div>
        </div>

        {/* Referral Link & Invitation Preview Box */}
        <div className="p-4 rounded-xl bg-[#201448] border border-[#e2b85b]/35 space-y-3">
          <p className="text-xs font-semibold text-[#f9e19f]">Shaxsiy tilak havolangiz</p>
          <a
            href={personalLink}
            target="_blank"
            rel="noopener noreferrer"
            className="block text-xs font-mono break-all text-[#f9e19f] hover:text-white underline underline-offset-2 bg-[#0d0824] px-3 py-2.5 rounded-lg border border-white/10"
          >
            {personalLink}
          </a>

          <div className="p-3 rounded-lg bg-[#0d0824]/80 border border-white/10 text-xs text-[#e6dcfb] leading-relaxed whitespace-pre-line max-h-48 overflow-y-auto space-y-1.5">
            <p>{SHARE_MESSAGE_BEFORE_LINK}</p>
            <a
              href={personalLink}
              target="_blank"
              rel="noopener noreferrer"
              className="block font-mono break-all text-[#f9e19f] hover:text-white underline underline-offset-2 py-0.5"
            >
              {personalLink}
            </a>
            <p>{SHARE_MESSAGE_AFTER_LINK}</p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
            >
              {copied === 'link' ? <Check className="w-4 h-4 text-[#f6dc99]" /> : <Copy className="w-4 h-4" />}
              {copied === 'link' ? 'Nusxalandi' : 'Havolani nusxalash'}
            </button>
            <button
              type="button"
              onClick={handleCopyInvitation}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
            >
              {copied === 'message' ? <Check className="w-4 h-4 text-[#f6dc99]" /> : <MessageSquareText className="w-4 h-4" />}
              {copied === 'message' ? 'Matn nusxalandi' : 'Matnni nusxalash'}
            </button>
          </div>
          <button
            type="button"
            onClick={handleTelegramShare}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#e2b85b] hover:bg-[#f0ca72] text-xs font-semibold text-[#140c30] cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            Telegramda ulashish
          </button>
        </div>

        {/* Verified Telegram Account Info (read-only) */}
        <div className="space-y-3 pt-2 border-t border-white/10">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-lg bg-[#0d0824] border border-white/10">
              <p className="text-[10px] uppercase tracking-wider text-[#a99ec9]">Tasdiqlangan Telegram ID</p>
              <p className="font-mono text-sm text-[#f9e19f] mt-0.5 tabular-nums">
                {profile.telegramId || '—'}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-[#0d0824] border border-white/10">
              <p className="text-[10px] uppercase tracking-wider text-[#a99ec9]">Telegram username</p>
              <p className="font-mono text-sm text-white mt-0.5 truncate">
                {profile.username ? `@${profile.username}` : 'O‘rnatilmagan'}
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#cfc5e8] mb-1">Ko'rinadigan ism</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={120}
              className="w-full px-3 py-2 rounded-lg bg-[#0d0824] border border-white/15 text-sm text-white focus:outline-none focus:border-[#e2b85b]"
            />
          </div>

          {notice && <p className="text-xs text-[#f6dc99]">{notice}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
              >
                {saving ? 'Saqlanmoqda...' : 'Saqlash'}
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2a1d52] border border-[#e2b85b]/45 text-xs font-semibold text-[#f9e19f] cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5" />
                  Admin panel
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs text-rose-300 hover:bg-rose-500/10 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Chiqish
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
