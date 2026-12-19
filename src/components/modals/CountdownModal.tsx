import { Clock } from 'lucide-react';
import { ModalShell } from '../ModalShell.tsx';
import { formatUzDateTime } from '../../types.ts';

interface CountdownModalProps {
  serverNowMs: number;
  revealAtMs: number;
  remainingMs: number;
  isRevealed: boolean;
  onClose: () => void;
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function CountdownModal({
  serverNowMs,
  revealAtMs,
  remainingMs,
  isRevealed,
  onClose,
}: CountdownModalProps) {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  return (
    <ModalShell
      title="Soat 00:00 — Rasmiy hisoblagich"
      subtitle="Barcha hisob-kitoblar server vaqti (Asia/Tashkent, UTC+5) bilan sinxronlashtirilgan"
      onClose={onClose}
    >
      <div className="space-y-6">
        <div className="grid grid-cols-4 gap-2 sm:gap-3 text-center">
          {[
            { label: 'Kun', value: pad2(days) },
            { label: 'Soat', value: pad2(hours) },
            { label: 'Daqiqa', value: pad2(minutes) },
            { label: 'Soniya', value: pad2(seconds) },
          ].map((c) => (
            <div
              key={c.label}
              className="p-3 sm:p-5 rounded-xl bg-[#201448] border border-[#e2b85b]/30"
            >
              <p className="font-mono tabular-nums text-2xl sm:text-4xl font-bold text-[#f9e19f]">
                {c.value}
              </p>
              <p className="text-[11px] sm:text-xs text-[#cfc5e8] mt-1">{c.label}</p>
            </div>
          ))}
        </div>

        <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-white/[0.02] text-sm">
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[#c6bce3] inline-flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#e2b85b]" />
              Hozirgi Toshkent vaqti
            </span>
            <span className="font-mono tabular-nums text-white text-xs sm:text-sm">
              {formatUzDateTime(new Date(serverNowMs))}
            </span>
          </div>
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[#c6bce3]">Tilaklar ochilish vaqti</span>
            <span className="font-mono tabular-nums text-[#f9e19f] text-xs sm:text-sm">
              {formatUzDateTime(new Date(revealAtMs))}
            </span>
          </div>
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[#c6bce3]">Holat</span>
            <span className="text-white text-xs sm:text-sm font-medium">
              {isRevealed ? "Ochilgan — Yangi yil muborak!" : "Tilaklaringiz Yangi yil kirib kelganda ochiladi! 🎄"}
            </span>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
