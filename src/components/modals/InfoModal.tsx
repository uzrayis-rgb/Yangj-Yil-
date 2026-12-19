import { Monitor, Smartphone } from 'lucide-react';
import { ModalShell } from '../ModalShell.tsx';

interface InfoModalProps {
  force2D: boolean;
  onToggle2D: () => void;
  onClose: () => void;
}

export function InfoModal({ force2D, onToggle2D, onClose }: InfoModalProps) {
  return (
    <ModalShell
      title="00:00 — Magic New Year haqida"
      subtitle="Qoidalar, xavfsizlik va 3D qishki qishloq qo'llanmasi"
      onClose={onClose}
    >
      <div className="space-y-5 text-sm text-[#ddd4f5] leading-relaxed">
        <div className="space-y-2.5">
          <h3 className="font-display text-base text-[#f9e19f]">Asosiy qoidalar</h3>
          <ul className="space-y-2 list-disc pl-5 text-xs sm:text-sm text-[#cfc5e8]">
            <li>Har bir tilak yuboruvchining ismi yoki Telegram username bilan yuboriladi. Anonim tilak taqiqlangan.</li>
            <li>Bitta akkaunt bitta do'stiga maksimal <strong>2 ta</strong> tilak yubora oladi.</li>
            <li>2027-yil 1-yanvar soat 00:00 (Toshkent vaqti) gacha faqat yuboruvchining ismi va tilaklar soni ko'rinadi.</li>
            <li>Matnlar server xavfsizlik qoidalari bilan yopilgan bo'lib, yarim tunda avtomatik ochiladi.</li>
            <li>Kelajakdagi o'zingizga yozilgan maktub 2028-yil 1-yanvar soat 00:00 da ochiladi.</li>
          </ul>
        </div>

        <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-white">Grafika rejimi</p>
            <p className="text-xs text-[#c6bce3] mt-0.5">
              {force2D ? 'Yengil 2D rejim faol' : 'To‘liq 3D qishki qishloq faol'}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggle2D}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#e2b85b] text-[#140c30] text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {force2D ? <Monitor className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
            {force2D ? "3D ga o'tish" : "2D rejimga o'tish"}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
