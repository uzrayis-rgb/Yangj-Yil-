import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}

export function ModalShell({
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-2xl',
}: ModalShellProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center p-0 sm:p-5 bg-[#060414]/82"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`animate-modal-rise w-full ${maxWidth} max-h-[88vh] sm:max-h-[84vh] flex flex-col bg-[#140e30] border border-[#e2b85b]/25 sm:rounded-2xl rounded-t-2xl shadow-2xl overflow-hidden text-[#f3f0ff]`}
      >
        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 pt-5 pb-4 border-b border-white/10 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold tracking-wide text-[#f6dc99] truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs sm:text-sm text-[#c6bce3] mt-1 leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="w-10 h-10 shrink-0 rounded-lg flex items-center justify-center text-[#c6bce3] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="village-scroll overflow-y-auto px-5 sm:px-6 py-5 flex-1">
          {children}
        </div>
      </div>
    </div>
  );
}
