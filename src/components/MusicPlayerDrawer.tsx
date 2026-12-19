import { Check, Music, Pause, Play, RotateCcw, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react';
import { winterAudio, type MusicSnapshot } from '../lib/audio.ts';

interface MusicPlayerDrawerProps {
  snapshot: MusicSnapshot;
  muted: boolean;
  volume: number;
  onTogglePlayPause: () => void;
  onToggleMute: () => void;
  onVolumeChange: (val: number) => void;
  onClose: () => void;
}

export function MusicPlayerDrawer({
  snapshot,
  muted,
  volume,
  onTogglePlayPause,
  onToggleMute,
  onVolumeChange,
  onClose,
}: MusicPlayerDrawerProps) {
  const isPlaying = snapshot.status === 'playing';
  const hasMultiple = snapshot.playlist.length > 1;

  return (
    <div
      role="dialog"
      aria-label="Musiqa tanlash menyusi"
      className="fixed bottom-20 left-1/2 -translate-x-1/2 z-30 w-[min(92vw,360px)] rounded-2xl bg-[#140d30]/96 border border-[#e2b85b]/40 shadow-2xl p-4 space-y-3.5 text-white backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wider text-[#f6dc99] font-semibold flex items-center gap-1.5">
            <Music className="w-3.5 h-3.5" />
            Musiqa pleyeri
          </p>
          <p className="text-sm font-bold text-white truncate mt-0.5">{snapshot.trackName}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Yopish"
          className="p-1.5 rounded-lg text-[#cfc5e8] hover:text-white hover:bg-white/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Transport controls */}
      <div className="flex items-center justify-center gap-3 py-1">
        <button
          type="button"
          disabled={!hasMultiple}
          onClick={() => {
            winterAudio.playSfx('click');
            winterAudio.prevTrack();
          }}
          aria-label="Oldingi qo‘shiq"
          className="p-2 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-35 cursor-pointer"
        >
          <SkipBack className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onTogglePlayPause}
          aria-label={isPlaying ? 'Pauza' : 'Ijro etish'}
          className="p-3 rounded-full bg-[#e2b85b] hover:bg-[#f0ca72] text-[#140c30] cursor-pointer shadow-lg"
        >
          {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
        </button>
        <button
          type="button"
          disabled={!hasMultiple}
          onClick={() => {
            winterAudio.playSfx('click');
            winterAudio.nextTrack();
          }}
          aria-label="Keyingi qo‘shiq"
          className="p-2 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-35 cursor-pointer"
        >
          <SkipForward className="w-4 h-4" />
        </button>
      </div>

      {/* Volume row */}
      <div className="flex items-center gap-2.5 px-1">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Ovozni yoqish' : 'Ovozni o‘chirish'}
          className="text-[#d4cbe8] hover:text-white cursor-pointer"
        >
          {muted || volume === 0 ? (
            <VolumeX className="w-4 h-4 text-rose-300" />
          ) : (
            <Volume2 className="w-4 h-4" />
          )}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={muted ? 0 : volume}
          onChange={(e) => onVolumeChange(Number(e.target.value))}
          aria-label="Musiqa balandligi"
          className="flex-1 accent-[#e2b85b] cursor-pointer"
        />
        <span className="text-[11px] font-mono tabular-nums text-[#cfc5e8] w-8 text-right">
          {muted ? '0%' : `${Math.round(volume * 100)}%`}
        </span>
      </div>

      {/* Song selection list */}
      <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5 border-t border-white/10 pt-2.5">
        <div className="flex items-center justify-between text-[11px] text-[#b5aad6] px-1">
          <span>Mavjud qo‘shiqlar ({snapshot.playlist.length})</span>
          {!snapshot.followingAdminDefault && (
            <button
              type="button"
              onClick={() => {
                winterAudio.playSfx('click');
                winterAudio.selectTrack(null, true);
              }}
              className="inline-flex items-center gap-1 text-[#f6dc99] hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Tavsiya etilgan
            </button>
          )}
        </div>

        {snapshot.playlist.map((item) => {
          const isSelected = item.id === snapshot.trackId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                winterAudio.playSfx('click');
                winterAudio.selectTrack(item.id, true);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#e2b85b]/20 border border-[#e2b85b]/55 text-[#f9e19f]'
                  : 'bg-white/[0.04] hover:bg-white/[0.09] border border-transparent text-[#e6dcfb]'
              }`}
            >
              <div className="min-w-0">
                <p className="font-semibold truncate">{item.name}</p>
                <p className="text-[10px] text-[#b5aad6]">
                  {item.sourceType === 'builtin'
                    ? 'Standart bayram musiqasi'
                    : item.sourceType === 'url'
                      ? 'Audio havola'
                      : 'Yuklangan trek'}
                  {snapshot.adminActiveTrackId === item.id ? ' · Asosiy' : ''}
                </p>
              </div>
              {isSelected && <Check className="w-4 h-4 shrink-0 text-[#f9e19f]" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
