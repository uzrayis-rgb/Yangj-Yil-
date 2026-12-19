interface CountdownOverlayProps {
  remainingMs: number;
  isRevealed: boolean;
  onOpenDetails: () => void;
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function CountdownOverlay({
  remainingMs,
  isRevealed,
  onOpenDetails,
}: CountdownOverlayProps) {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  if (isRevealed) {
    return (
      <button
        type="button"
        onClick={onOpenDetails}
        className="pointer-events-auto text-center px-6 py-3 rounded-2xl bg-[#160f36]/90 border border-[#e2b85b]/60 shadow-xl hover:bg-[#1f164a] transition-colors cursor-pointer"
      >
        <p className="font-display text-lg sm:text-2xl font-bold text-[#f9e19f] tracking-wide">
          YANGI YILINGIZ BILAN!
        </p>
        <p className="text-xs sm:text-sm text-[#e8defc] mt-0.5">
          2027-yil muborak bo'lsin! Barcha tilaklar ochildi.
        </p>
      </button>
    );
  }

  const cells = [
    { label: 'Kun', value: pad2(days) },
    { label: 'Soat', value: pad2(hours) },
    { label: 'Daqiqa', value: pad2(minutes) },
    { label: 'Soniya', value: pad2(seconds) },
  ];

  return (
    <button
      type="button"
      onClick={onOpenDetails}
      aria-label="Yangi yil hisoblagichi tafsilotlari"
      className="pointer-events-auto flex flex-col items-center gap-1.5 px-4 sm:px-6 py-2.5 sm:py-3 rounded-2xl bg-[#110c2a]/85 border border-[#e2b85b]/35 hover:border-[#e2b85b]/70 transition-colors shadow-xl cursor-pointer"
    >
      <div className="flex items-center gap-2 sm:gap-4">
        {cells.map((cell, idx) => (
          <div key={cell.label} className="flex items-center gap-2 sm:gap-4">
            <div className="flex flex-col items-center min-w-[44px] sm:min-w-[56px]">
              <span className="font-mono tabular-nums text-xl sm:text-3xl font-bold text-[#f9e19f] leading-none">
                {cell.value}
              </span>
              <span className="text-[10px] sm:text-[11px] font-medium text-[#cfc5e8] mt-1 tracking-wide">
                {cell.label}
              </span>
            </div>
            {idx < cells.length - 1 && (
              <span className="text-[#e2b85b]/60 font-mono text-lg sm:text-2xl -mt-3">:</span>
            )}
          </div>
        ))}
      </div>
      <span className="text-[11px] text-[#f3e3b3]/90 font-medium tracking-wide">
        Tilaklaringiz Yangi yil kirib kelganda ochiladi! 🎄
      </span>
    </button>
  );
}
