import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Link2,
  Music,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getSessionToken } from '../../lib/session.ts';
import { winterAudio } from '../../lib/audio.ts';
import type { MusicTrackInfo, UserProfile } from '../../types.ts';

interface AdminMusicPanelProps {
  adminProfile: UserProfile;
  onMusicChanged: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes) return 'URL';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AdminMusicPanel({ onMusicChanged }: AdminMusicPanelProps) {
  const [tracks, setTracks] = useState<MusicTrackInfo[]>([]);
  const [activeTrackId, setActiveTrackId] = useState<string | null>(null);
  const [storageEngine, setStorageEngine] = useState<'postgres' | 'disk'>('disk');
  const [tgAdminsReady, setTgAdminsReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [addMode, setAddMode] = useState<'upload' | 'url'>('upload');
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [trackName, setTrackName] = useState('');
  const [audioUrlInput, setAudioUrlInput] = useState('');
  const [activateOnUpload, setActivateOnUpload] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const getToken = async (): Promise<string> => {
    const token = getSessionToken();
    if (!token) throw new Error('Telegram orqali qayta tizimga kiring.');
    return token;
  };

  const stopPreview = useCallback(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.src = '';
    }
    setPreviewId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopPreview();
    };
  }, [stopPreview]);

  const loadTracks = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/music', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        tracks?: MusicTrackInfo[];
        activeTrackId?: string | null;
        telegramAdminsConfigured?: boolean;
        storageEngine?: 'postgres' | 'disk';
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Musiqalar ro'yxatini yuklab bo'lmadi.");
      setTracks(data.tracks || []);
      setActiveTrackId(data.activeTrackId || null);
      setTgAdminsReady(Boolean(data.telegramAdminsConfigured));
      if (data.storageEngine) setStorageEngine(data.storageEngine);
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : "Ma'lumotlarni yuklashda xatolik.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTracks();
  }, [loadTracks]);

  const handleTogglePreview = (track: MusicTrackInfo) => {
    if (previewId === track.id) {
      stopPreview();
      return;
    }
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.addEventListener('ended', () => setPreviewId(null));
      previewAudioRef.current.addEventListener('error', () => {
        setPreviewId(null);
        setStatusMsg({ type: 'err', text: "Bu audio faylni/havolani ijro etib bo'lmadi." });
      });
    }
    if (winterAudio.getStatus() === 'playing') {
      winterAudio.pauseMusic();
    }
    previewAudioRef.current.src = track.url;
    previewAudioRef.current.volume = Math.max(0.25, winterAudio.getVolume());
    previewAudioRef.current
      .play()
      .then(() => setPreviewId(track.id))
      .catch(() => {
        setStatusMsg({ type: 'err', text: "Brauzer audio oldindan ko'rishni blokladi." });
      });
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setSelectedFile(file);
    if (file && !trackName.trim()) {
      setTrackName(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || uploading) return;
    if (selectedFile.size > 20 * 1024 * 1024) {
      setStatusMsg({ type: 'err', text: 'Audio fayl hajmi 20 MB dan oshmasligi kerak.' });
      return;
    }

    setUploading(true);
    setStatusMsg(null);
    try {
      const token = await getToken();
      const bodyBuf = await selectedFile.arrayBuffer();
      const res = await fetch('/api/admin/music/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': selectedFile.type || 'audio/mpeg',
          'X-Track-Name': encodeURIComponent(trackName.trim() || selectedFile.name),
          'X-File-Name': encodeURIComponent(selectedFile.name),
          'X-Activate': activateOnUpload ? '1' : '0',
        },
        body: bodyBuf,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        track?: MusicTrackInfo;
        activeTrackId?: string | null;
        version?: number;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.track) {
        throw new Error(data.error || "Musiqani yuklab bo'lmadi.");
      }

      if (activateOnUpload) {
        await winterAudio.syncActiveTrack({
          id: data.track.id,
          name: data.track.name,
          url: data.track.url,
          version: data.version || Date.now(),
          sourceType: 'upload',
        });
      }
      onMusicChanged();
      winterAudio.playSfx('success');
      setSelectedFile(null);
      setTrackName('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      setStatusMsg({
        type: 'ok',
        text: activateOnUpload
          ? `✅ "${data.track.name}" yuklandi va barcha foydalanuvchilar uchun faollashtirildi!`
          : `✅ "${data.track.name}" kutubxonaga saqlandi.`,
      });
      await loadTracks();
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Yuklashda xatolik yuz berdi.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleAddUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!audioUrlInput.trim() || !trackName.trim() || uploading) return;
    setUploading(true);
    setStatusMsg(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/music/url', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: trackName.trim(),
          url: audioUrlInput.trim(),
          activateImmediately: activateOnUpload,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        track?: MusicTrackInfo;
        version?: number;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.track) {
        throw new Error(data.error || "Audio havolani qo'shib bo'lmadi.");
      }
      if (activateOnUpload) {
        await winterAudio.syncActiveTrack({
          id: data.track.id,
          name: data.track.name,
          url: data.track.url,
          version: data.version || Date.now(),
          sourceType: 'url',
        });
      }
      onMusicChanged();
      winterAudio.playSfx('success');
      setAudioUrlInput('');
      setTrackName('');
      setStatusMsg({
        type: 'ok',
        text: `✅ "${data.track.name}" havolasi saqlandi!`,
      });
      await loadTracks();
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : "Havolani qo'shishda xatolik.",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleRename = async (trackId: string) => {
    if (!editingName.trim()) return;
    setBusyId(trackId);
    setStatusMsg(null);
    try {
      const token = await getToken();
      const res = await fetch(`/api/admin/music/${encodeURIComponent(trackId)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: editingName.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || "Nomni yangilab bo'lmadi.");
      setEditingId(null);
      setEditingName('');
      onMusicChanged();
      setStatusMsg({ type: 'ok', text: '✅ Musiqa nomi yangilandi.' });
      await loadTracks();
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : "Nomni o'zgartirishda xatolik.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleActivate = async (trackId: string | null) => {
    setBusyId(trackId || '__default__');
    setStatusMsg(null);
    stopPreview();
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/music/activate', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ trackId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        activeTrack?: MusicTrackInfo | null;
        activeTrackId?: string | null;
        version?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) throw new Error(data.error || "Musiqani almashtirib bo'lmadi.");

      await winterAudio.syncActiveTrack(
        data.activeTrack
          ? {
              id: data.activeTrack.id,
              name: data.activeTrack.name,
              url: data.activeTrack.url,
              version: data.version || Date.now(),
              sourceType: data.activeTrack.sourceType,
            }
          : null,
      );
      onMusicChanged();
      winterAudio.playSfx('success');
      setStatusMsg({
        type: 'ok',
        text: data.activeTrack
          ? `✅ Faol musiqa yangilandi: "${data.activeTrack.name}"!`
          : '✅ Standart Yangi yil instrumental musiqasiga qaytildi.',
      });
      setActiveTrackId(data.activeTrackId || null);
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Faollashtirishda xatolik.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (track: MusicTrackInfo) => {
    setBusyId(track.id);
    setStatusMsg(null);
    if (previewId === track.id) stopPreview();
    try {
      const token = await getToken();
      const res = await fetch(`/api/admin/music/${encodeURIComponent(track.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || "Musiqani o'chirib bo'lmadi.");

      if (activeTrackId === track.id) {
        await winterAudio.syncActiveTrack(null);
      }
      onMusicChanged();
      winterAudio.playSfx('click');
      setStatusMsg({ type: 'ok', text: `🗑 "${track.name}" o‘chirildi.` });
      await loadTracks();
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : "O'chirishda xatolik.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const activeTrack = tracks.find((t) => t.id === activeTrackId) || null;
  const appPlaying = winterAudio.getStatus() === 'playing';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-bold text-[#f9e19f] flex items-center gap-2">
            <Music className="w-4 h-4" />
            MUSIQA BOSHQARUVI
          </h3>
          <p className="text-xs text-[#c6bce3] mt-0.5">
            O‘zgarishlar darhol saqlanadi va qayta deploy qilmasdan barcha foydalanuvchilarga yetkaziladi.
          </p>
        </div>
        <span className="text-[11px] px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/10 text-[#e6dcfb]">
          Saqlash: {storageEngine === 'postgres' ? 'PostgreSQL (doimiy)' : 'Mahalliy disk'}
        </span>
      </div>

      {statusMsg && (
        <div
          className={`p-3 rounded-xl text-xs border ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-100'
              : 'bg-rose-500/15 border-rose-400/35 text-rose-100'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Currently Active Music Card */}
      <div className="p-4 rounded-xl bg-[#20144a] border border-[#e2b85b]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wider text-[#f6dc99] font-semibold">
            Hozirgi asosiy fon musiqasi
          </p>
          <p className="text-sm font-bold text-white truncate mt-0.5">
            {activeTrack ? activeTrack.name : 'Standart Yangi yil instrumental'}
          </p>
          <p className="text-[11px] text-[#c6bce3] mt-0.5">
            {activeTrack
              ? `${formatBytes(activeTrack.sizeBytes)} · ${
                  activeTrack.sourceType === 'url'
                    ? 'Audio URL'
                    : activeTrack.source === 'telegram_bot'
                      ? 'Telegram bot orqali'
                      : 'Admin panel orqali'
                }`
              : 'Ichki stereofonik bayram musiqasi (har doim ishlaydi)'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => winterAudio.togglePlayPause()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#e2b85b] text-[#140c30] text-xs font-bold cursor-pointer"
          >
            {appPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {appPlaying ? 'To‘xtatish' : 'Ijro etish'}
          </button>
          {activeTrack && (
            <button
              type="button"
              disabled={busyId === '__default__'}
              onClick={() => handleActivate(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Standartga qaytish
            </button>
          )}
        </div>
      </div>

      {/* Add Song Mode Switcher */}
      <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 space-y-3">
        <div className="flex items-center gap-1.5 p-1 bg-[#0d0824] rounded-lg w-fit border border-white/10">
          <button
            type="button"
            onClick={() => setAddMode('upload')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              addMode === 'upload' ? 'bg-[#e2b85b] text-[#140c30]' : 'text-[#cfc5e8] hover:text-white'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            Fayl yuklash
          </button>
          <button
            type="button"
            onClick={() => setAddMode('url')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              addMode === 'url' ? 'bg-[#e2b85b] text-[#140c30]' : 'text-[#cfc5e8] hover:text-white'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            Audio URL qo‘shish
          </button>
        </div>

        {addMode === 'upload' ? (
          <form onSubmit={handleUpload} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/mpeg,audio/mp3,audio/mp4,audio/m4a,audio/ogg,audio/wav,audio/aac,audio/webm,.mp3,.m4a,.ogg,.wav,.aac"
                onChange={handleFilePick}
                className="w-full text-xs text-[#d6ceeb] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#e2b85b] file:text-[#140c30] file:cursor-pointer cursor-pointer"
              />
              <input
                type="text"
                maxLength={100}
                value={trackName}
                onChange={(e) => setTrackName(e.target.value)}
                placeholder="Musiqa nomi (ixtiyoriy)"
                className="w-full px-3 py-2 rounded-lg bg-[#0d0824] border border-white/15 text-xs text-white placeholder:text-[#8f83b3] focus:outline-none focus:border-[#e2b85b]"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <label className="inline-flex items-center gap-2 text-xs text-[#d8cfee] cursor-pointer">
                <input
                  type="checkbox"
                  checked={activateOnUpload}
                  onChange={(e) => setActivateOnUpload(e.target.checked)}
                  className="accent-[#e2b85b]"
                />
                Yuklangandan so‘ng darhol faollashtirish
              </label>
              <button
                type="submit"
                disabled={!selectedFile || uploading}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#e2b85b] hover:bg-[#f0ca72] disabled:opacity-50 text-[#140c30] text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Yuklanmoqda...' : 'Musiqani saqlash'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleAddUrl} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                maxLength={100}
                value={trackName}
                onChange={(e) => setTrackName(e.target.value)}
                placeholder="Musiqa nomi (masalan: Jingle Bells)"
                className="w-full px-3 py-2 rounded-lg bg-[#0d0824] border border-white/15 text-xs text-white placeholder:text-[#8f83b3] focus:outline-none focus:border-[#e2b85b]"
              />
              <input
                type="url"
                value={audioUrlInput}
                onChange={(e) => setAudioUrlInput(e.target.value)}
                placeholder="https://example.com/song.mp3"
                className="w-full px-3 py-2 rounded-lg bg-[#0d0824] border border-white/15 text-xs text-white placeholder:text-[#8f83b3] focus:outline-none focus:border-[#e2b85b]"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <label className="inline-flex items-center gap-2 text-xs text-[#d8cfee] cursor-pointer">
                <input
                  type="checkbox"
                  checked={activateOnUpload}
                  onChange={(e) => setActivateOnUpload(e.target.checked)}
                  className="accent-[#e2b85b]"
                />
                Qo‘shilgandan so‘ng darhol faollashtirish
              </label>
              <button
                type="submit"
                disabled={!audioUrlInput.trim() || !trackName.trim() || uploading}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#e2b85b] hover:bg-[#f0ca72] disabled:opacity-50 text-[#140c30] text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <Link2 className="w-3.5 h-3.5" />
                {uploading ? 'Saqlanmoqda...' : 'Havolani qo‘shish'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Tracks Library */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-[#d8cfee]">
          Mavjud qo‘shiqlar kutubxonasi ({tracks.length})
        </p>
        {loading ? (
          <p className="py-6 text-center text-xs text-[#b5aad6]">Yuklanmoqda...</p>
        ) : tracks.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#b5aad6] rounded-xl border border-white/10 bg-white/[0.02]">
            Hozircha maxsus musiqa qo‘shilmagan. Yuqoridan MP3 yuklang, URL qo‘shing yoki Telegram botga audio yuboring.
          </p>
        ) : (
          <div className="space-y-2">
            {tracks.map((t) => {
              const isActive = t.id === activeTrackId;
              const isPreviewing = previewId === t.id;
              const isEditing = editingId === t.id;
              return (
                <div
                  key={t.id}
                  className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                    isActive
                      ? 'bg-[#2a1a5e] border-[#e2b85b]/60'
                      : 'bg-white/[0.04] border-white/10'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          maxLength={100}
                          className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-[#0d0824] border border-[#e2b85b]/50 text-xs text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => handleRename(t.id)}
                          aria-label="Saqlash"
                          className="p-1.5 rounded-lg bg-emerald-600 text-white cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          aria-label="Bekor qilish"
                          className="p-1.5 rounded-lg bg-white/10 text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs sm:text-sm font-semibold text-white truncate flex items-center gap-1.5">
                        {isActive && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                        <span className="truncate">{t.name}</span>
                      </p>
                    )}
                    <p className="text-[11px] text-[#b5aad6] mt-0.5 tabular-nums">
                      {formatBytes(t.sizeBytes)} ·{' '}
                      {t.sourceType === 'url'
                        ? 'Havola'
                        : t.source === 'telegram_bot'
                          ? 'Telegram'
                          : 'Web'}{' '}
                      · {new Date(t.createdAt).toLocaleDateString('uz-UZ')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleTogglePreview(t)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white cursor-pointer"
                    >
                      {isPreviewing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                      {isPreviewing ? 'Pauza' : 'Tinglash'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(t.id);
                        setEditingName(t.name);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      Nom
                    </button>
                    {!isActive && (
                      <button
                        type="button"
                        disabled={busyId === t.id}
                        onClick={() => handleActivate(t.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#e2b85b] text-[#140c30] text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Faollashtirish
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyId === t.id}
                      onClick={() => handleDelete(t)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600/85 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      O‘chirish
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Telegram Bot /start Preview (uses production-safe /api/bot/welcome-image!) */}
      <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 flex flex-col sm:flex-row gap-3 items-start">
        <img
          src="/api/bot/welcome-image"
          alt="Telegram /start salomlashish rasmi"
          className="w-full sm:w-36 h-24 object-cover rounded-lg border border-white/15 shrink-0"
        />
        <div className="space-y-1 text-xs text-[#cfc5e8]">
          <p className="font-semibold text-[#f9e19f]">
            Telegram bot /start rasmi va bevosita audio yuklash
          </p>
          <p className="leading-relaxed">
            Foydalanuvchilar <code className="font-mono text-white">/start</code> bosganda ushbu
            matnsiz rasm, o‘zbekcha tabrik va <strong>“🎄 YANGI YIL MO‘JIZASIGA KIRISH”</strong>{' '}
            tugmasi bitta xabarda yuboriladi.
          </p>
          <p className="text-[11px] text-[#b5aad6]">
            {tgAdminsReady
              ? 'Telegram orqali MP3 yuklash faol: botga bevosita audio fayl yuboring yoki /music yozing.'
              : 'Telegram chatidan MP3 yuklash uchun server sozlamalariga TELEGRAM_ADMIN_IDS ni qo‘shing.'}
          </p>
        </div>
      </div>
    </div>
  );
}
