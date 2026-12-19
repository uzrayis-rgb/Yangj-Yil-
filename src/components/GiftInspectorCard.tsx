import { Calendar, Gift, Trash2, X } from 'lucide-react';
import { getGiftById } from '../data/giftsCatalog.ts';
import { formatUzDateTime, type TreeGiftItem } from '../types.ts';

interface GiftInspectorCardProps {
  gift: TreeGiftItem;
  isAdmin: boolean;
  onDelete?: (gift: TreeGiftItem) => void;
  onClose: () => void;
}

export function GiftInspectorCard({
  gift,
  isAdmin,
  onDelete,
  onClose,
}: GiftInspectorCardProps) {
  const def = getGiftById(gift.giftModelId);

  return (
    <div
      className="fixed bottom-20 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-5 z-30 w-[calc(100vw-2rem)] sm:w-96 rounded-2xl bg-[#140e30]/96 border border-[#e2b85b]/45 shadow-2xl overflow-hidden text-[#f3f0ff] animate-modal-rise"
      role="dialog"
      aria-label={gift.giftName}
    >
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-11 h-11 rounded-xl flex items-center justify-center border border-white/25 shrink-0"
            style={{
              background: `linear-gradient(135deg, ${def.hexPrimary} 0%, ${def.hexAccent} 100%)`,
            }}
          >
            <Gift className="w-5 h-5 text-white drop-shadow" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-sm sm:text-base font-bold text-[#f9e19f] truncate">
              {gift.giftName}
            </h3>
            <p className="text-[11px] font-mono text-[#bfb4dc]">
              Sovg‘a #{String(def.index).padStart(2, '0')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Yopish"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-[#c6bce3] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-4 py-3.5 space-y-3">
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="p-2 rounded-lg bg-white/[0.04] border border-white/10 min-w-0">
            <p className="text-[10px] uppercase tracking-wider text-[#a99ec9]">Yuboruvchi</p>
            <p className="font-semibold text-white truncate mt-0.5">@{gift.senderUsername}</p>
            <p className="text-[11px] text-[#c6bce3] truncate">{gift.senderDisplayName}</p>
          </div>
          <div className="p-2 rounded-lg bg-white/[0.04] border border-white/10 min-w-0">
            <p className="text-[10px] uppercase tracking-wider text-[#a99ec9]">Qabul qiluvchi</p>
            <p className="font-semibold text-[#f9e19f] truncate mt-0.5">@{gift.recipientUsername}</p>
            <p className="text-[11px] text-[#c6bce3] truncate">{gift.recipientDisplayName}</p>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[#0d0824] border border-[#e2b85b]/20 text-sm text-[#f3effc] leading-relaxed whitespace-pre-wrap break-words max-h-36 overflow-y-auto village-scroll">
          “{gift.customMessage}”
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] text-[#b5aad6] tabular-nums">
            <Calendar className="w-3.5 h-3.5" />
            <span>{gift.createdAt ? formatUzDateTime(gift.createdAt) : 'Hozirgina'}</span>
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && onDelete && (
              <button
                type="button"
                onClick={() => onDelete(gift)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600/85 hover:bg-rose-500 text-white text-[11px] font-semibold cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                O‘chirish
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
            >
              Archa
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
