import { useEffect, useState } from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { ModalShell } from '../ModalShell.tsx';
import { fetchDailyProgress } from '../../lib/store.ts';
import { DAILY_ACTIVITIES, type UserProfile, type VillageModal } from '../../types.ts';

interface ActivitiesModalProps {
  profile: UserProfile | null;
  onNavigate: (modal: VillageModal) => void;
  onClose: () => void;
}

export function ActivitiesModal({ profile, onNavigate, onClose }: ActivitiesModalProps) {
  const [completed, setCompleted] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!profile) return;
    fetchDailyProgress(profile.uid).then(setCompleted);
  }, [profile]);

  const doneCount = DAILY_ACTIVITIES.filter((a) => completed.has(a.key)).length;

  return (
    <ModalShell
      title="Kunlik Yangi yil vazifalari"
      subtitle={`Ixtiyoriy faollik · Bajarilgan: ${doneCount} / ${DAILY_ACTIVITIES.length}`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="h-2 rounded-full bg-white/10 overflow-hidden">
          <div
            className="h-full bg-[#e2b85b] transition-transform origin-left duration-300"
            style={{ transform: `scaleX(${doneCount / Math.max(1, DAILY_ACTIVITIES.length)})` }}
          />
        </div>

        <div className="space-y-2.5">
          {DAILY_ACTIVITIES.map((act) => {
            const isDone = completed.has(act.key);
            return (
              <button
                key={act.key}
                type="button"
                onClick={() => onNavigate(act.actionModal)}
                className="w-full text-left flex items-start gap-3.5 p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/10 transition-colors cursor-pointer"
              >
                {isDone ? (
                  <CheckCircle2 className="w-5 h-5 text-[#f6dc99] shrink-0 mt-0.5" />
                ) : (
                  <Circle className="w-5 h-5 text-[#8f83b3] shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-semibold ${isDone ? 'text-[#f9e19f]' : 'text-white'}`}>
                    {act.title}
                  </p>
                  <p className="text-xs text-[#c6bce3] mt-0.5 leading-relaxed">
                    {act.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </ModalShell>
  );
}
