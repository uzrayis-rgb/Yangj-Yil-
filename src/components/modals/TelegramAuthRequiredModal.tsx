import { ExternalLink, Send } from 'lucide-react';
import { ModalShell } from '../ModalShell.tsx';

interface TelegramAuthRequiredModalProps {
  botUsername: string | null;
  errorMessage?: string | null;
  onRetry?: () => void;
  onClose: () => void;
}

export function TelegramAuthRequiredModal({
  botUsername,
  errorMessage,
  onRetry,
  onClose,
}: TelegramAuthRequiredModalProps) {
  const validUsername =
    botUsername && /^[a-zA-Z0-9_]{4,64}$/.test(botUsername) ? botUsername : null;
  const botUrl = validUsername ? `https://t.me/${validUsername}` : null;

  return (
    <ModalShell
      title="Faqat Telegram orqali kirish"
      subtitle="Xavfsiz avtorizatsiya Telegram hisobingiz orqali amalga oshiriladi"
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <div className="py-4 text-center space-y-4">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-[#229ED9]/20 border border-[#229ED9]/45 flex items-center justify-center">
          <Send className="w-8 h-8 text-[#63c4f2]" />
        </div>

        <p className="text-sm text-[#e1daf5] leading-relaxed">
          Bu ilovaga faqat <strong>Telegram hisobingiz</strong> orqali kirish mumkin.
          Google hisobi talab qilinmaydi. Telegram ID va profilingiz avtomatik ravishda
          tasdiqlanadi.
        </p>

        {errorMessage && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100">
            {errorMessage}
          </div>
        )}

        <div className="space-y-2.5 pt-1">
          {botUrl ? (
            <a
              href={botUrl}
              target="_blank"
              rel="noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#229ED9] hover:bg-[#1f91c7] text-white text-sm font-bold transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              Telegram botni ochish (@{validUsername})
            </a>
          ) : (
            <p className="text-xs text-[#cfc5e8] p-3 rounded-xl bg-white/[0.04] border border-white/10">
              Ilovani Telegram bot ichidagi{' '}
              <strong className="text-[#f9e19f]">“🎄 YANGI YIL MO‘JIZASIGA KIRISH”</strong>{' '}
              tugmasi orqali oching.
            </p>
          )}

          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="w-full px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
            >
              Qayta tekshirish
            </button>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
