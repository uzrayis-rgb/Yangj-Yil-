import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Gift,
  ListMusic,
  Pause,
  Play,
  Send,
  Shield,
  SkipBack,
  SkipForward,
  User as UserIcon,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  adminDeleteTreeGift,
  authenticateWithTelegramInitData,
  completeActivity,
  fetchAppSettings,
  getPublicProfileByRefOrUid,
  recordReferral,
  saveUserPreferences,
  signOutTelegram,
  subscribeTreeGifts,
} from './lib/store.ts';
import { winterAudio, type MusicSnapshot } from './lib/audio.ts';
import { WinterVillage3D } from './components/WinterVillage3D.tsx';
import { CountdownOverlay } from './components/CountdownOverlay.tsx';
import { FireworksCanvas } from './components/FireworksCanvas.tsx';
import { GiftInspectorCard } from './components/GiftInspectorCard.tsx';
import { MusicPlayerDrawer } from './components/MusicPlayerDrawer.tsx';
import { WishesModal } from './components/modals/WishesModal.tsx';
import { SendWishModal } from './components/modals/SendWishModal.tsx';
import { LeaderboardModal } from './components/modals/LeaderboardModal.tsx';
import { FutureLetterModal } from './components/modals/FutureLetterModal.tsx';
import { CountdownModal } from './components/modals/CountdownModal.tsx';
import { ActivitiesModal } from './components/modals/ActivitiesModal.tsx';
import { ProfileModal } from './components/modals/ProfileModal.tsx';
import { InfoModal } from './components/modals/InfoModal.tsx';
import { AdminModal } from './components/modals/AdminModal.tsx';
import { GiftShopModal } from './components/modals/GiftShopModal.tsx';
import { TelegramAuthRequiredModal } from './components/modals/TelegramAuthRequiredModal.tsx';
import {
  DEFAULT_FUTURE_ISO,
  DEFAULT_REVEAL_ISO,
  type ActiveMusicResponse,
  type TreeGiftItem,
  type UserProfile,
  type VillageModal,
} from './types.ts';

interface TelegramWebApp {
  ready?: () => void;
  expand?: () => void;
  initData?: string;
}

const OPENABLE_MODALS = new Set<Exclude<VillageModal, null | 'admin'>>([
  'wishes',
  'send',
  'gifts',
  'leaderboard',
  'future',
  'countdown',
  'activities',
  'profile',
  'info',
]);

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-screen flex items-center justify-center bg-[#0b0820] text-[#f3f0ff] p-6 text-center">
          <div className="max-w-md space-y-3">
            <h1 className="font-display text-xl text-[#f9e19f]">00:00 — Magic New Year</h1>
            <p className="text-sm text-[#cfc5e8]">
              Ilovani yuklashda kutilmagan xatolik yuz berdi. Sahifani qayta yuklang.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-xl bg-[#e2b85b] text-[#140c30] text-sm font-semibold cursor-pointer"
            >
              Qayta yuklash
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function MagicNewYearApp() {
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [showTelegramPrompt, setShowTelegramPrompt] = useState(false);
  const [activeModal, setActiveModal] = useState<VillageModal>(null);
  const [referralRecipient, setReferralRecipient] = useState<UserProfile | null>(null);
  const [pendingRefCode, setPendingRefCode] = useState<string | null>(null);

  // Authoritative server time state
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [serverNowMs, setServerNowMs] = useState(() => Date.now());
  const [revealAtMs, setRevealAtMs] = useState(() => Date.parse(DEFAULT_REVEAL_ISO));
  const [futureUnlockAtMs, setFutureUnlockAtMs] = useState(() => Date.parse(DEFAULT_FUTURE_ISO));
  const [botUsername, setBotUsername] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  // Real-time 3D gifts under the tree
  const [treeGifts, setTreeGifts] = useState<TreeGiftItem[]>([]);
  const [selectedGift, setSelectedGift] = useState<TreeGiftItem | null>(null);
  const initialGiftsLoadedRef = useRef(false);
  const prevGiftIdsRef = useRef<Set<string>>(new Set());

  // Audio & UI state
  const [musicSnap, setMusicSnap] = useState<MusicSnapshot>(() => winterAudio.getSnapshot());
  const musicStatus = musicSnap.status;
  const [musicMuted, setMusicMuted] = useState(() => winterAudio.isMuted());
  const [musicVolume, setMusicVolume] = useState(() => winterAudio.getVolume());
  const [musicDrawerOpen, setMusicDrawerOpen] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [force2D, setForce2D] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const celebratedRef = useRef(false);
  const prefTimerRef = useRef<number | null>(null);
  const pendingPrefPatchRef = useRef<{
    preferredTrackId?: string | null;
    musicMuted?: boolean;
    musicVolume?: number;
  }>({});

  const isRevealed = serverNowMs >= revealAtMs;
  const remainingMs = Math.max(0, revealAtMs - serverNowMs);

  // 1. Real-time 3D gifts stream via SSE + polling fallback
  useEffect(() => {
    const unsubGifts = subscribeTreeGifts((list) => {
      setTreeGifts(list);
      const nextIds = new Set(list.map((g) => g.id));
      if (initialGiftsLoadedRef.current) {
        let arrived = false;
        for (const g of list) {
          if (!prevGiftIdsRef.current.has(g.id)) {
            arrived = true;
            break;
          }
        }
        if (arrived) {
          winterAudio.playSfx('receive');
        }
      } else {
        initialGiftsLoadedRef.current = true;
      }
      prevGiftIdsRef.current = nextIds;
      setSelectedGift((curr) => (curr ? list.find((g) => g.id === curr.id) || null : null));
    });
    return () => unsubGifts();
  }, []);

  // 2. Sync authoritative server time + global app settings
  const syncTimeAndSettings = useCallback(async () => {
    try {
      const before = Date.now();
      const res = await fetch('/api/time', { cache: 'no-store' });
      const after = Date.now();
      if (res.ok) {
        const data = (await res.json()) as {
          serverNowMs: number;
          revealAtMs: number;
          futureLetterUnlockAtMs: number;
          botUsername: string | null;
          announcementUz?: string;
        };
        const rttHalf = (after - before) / 2;
        const offset = data.serverNowMs + rttHalf - after;
        setServerOffsetMs(offset);
        setServerNowMs(Date.now() + offset);
        setRevealAtMs(data.revealAtMs);
        setFutureUnlockAtMs(data.futureLetterUnlockAtMs);
        if (data.botUsername) setBotUsername(data.botUsername);
        if (typeof data.announcementUz === 'string') setAnnouncement(data.announcementUz);
      }
    } catch {
      // keep existing offset silently
    }
  }, []);

  useEffect(() => {
    syncTimeAndSettings();
    const resync = window.setInterval(syncTimeAndSettings, 60_000);
    return () => window.clearInterval(resync);
  }, [syncTimeAndSettings]);

  // Live authoritative tick + automatic midnight reveal celebration
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now() + serverOffsetMs;
      setServerNowMs(now);
      if (now >= revealAtMs && !celebratedRef.current) {
        celebratedRef.current = true;
        setCelebrating(true);
        winterAudio.playSfx('celebration');
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [serverOffsetMs, revealAtMs]);

  // 3. Telegram-Only Authentication via WebApp initData (ZERO Google Auth!)
  const runTelegramAuth = useCallback(async () => {
    setAuthError(null);
    const tg = (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
    tg?.ready?.();
    tg?.expand?.();

    const initData = tg?.initData || '';
    if (!initData || initData.length < 10) {
      setProfile(null);
      setIsAdmin(false);
      setAuthReady(true);
      return;
    }

    try {
      const res = await authenticateWithTelegramInitData(initData);
      setProfile(res.profile);
      setIsAdmin(res.isAdmin);
      setShowTelegramPrompt(false);
      if (res.preferences) {
        winterAudio.applyServerPreferences(res.preferences);
        setMusicMuted(Boolean(res.preferences.musicMuted));
        setMusicVolume(
          typeof res.preferences.musicVolume === 'number' ? res.preferences.musicVolume : 0.55,
        );
      }
      if (res.startParam) {
        setPendingRefCode((prev) => prev || res.startParam);
      }
    } catch (err) {
      setProfile(null);
      setIsAdmin(false);
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Telegram autentifikatsiyasi amalga oshmadi.',
      );
    } finally {
      setAuthReady(true);
    }
  }, []);

  // Read URL deep links (?ref=, ?start=, ?open=) & authenticate on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref') || params.get('start');
    if (ref) setPendingRefCode(ref);

    const openTarget = params.get('open') as Exclude<VillageModal, null | 'admin'> | null;
    if (openTarget && OPENABLE_MODALS.has(openTarget)) {
      setActiveModal(openTarget);
    }

    runTelegramAuth();
  }, [runTelegramAuth]);

  // Resolve referral recipient card & record referral when signed in
  useEffect(() => {
    if (!pendingRefCode) return;
    getPublicProfileByRefOrUid(pendingRefCode).then((found) => {
      if (found) {
        setReferralRecipient(found);
        setActiveModal((curr) => curr || 'send');
      }
    });
    if (profile && pendingRefCode !== profile.uid && pendingRefCode !== profile.telegramId) {
      recordReferral(pendingRefCode, profile.uid);
    }
  }, [pendingRefCode, profile]);

  const refreshProfile = useCallback(async () => {
    await runTelegramAuth();
  }, [runTelegramAuth]);

  // 4. Sync complete music playlist & active track via SSE + polling without restarting playing song
  const syncActiveMusic = useCallback(async () => {
    try {
      const res = await fetch('/api/music/playlist', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as ActiveMusicResponse;
      await winterAudio.syncPlaylist({
        tracks: Array.isArray(data.tracks) ? data.tracks : data.activeTrack ? [data.activeTrack] : [],
        adminActiveTrackId: data.activeTrackId ?? data.activeTrack?.id ?? null,
        version: data.version || 1,
      });
    } catch {
      // keep currently loaded music silently
    }
  }, []);

  // Persist user music preferences (selected song, mute, volume) to DB when signed in
  useEffect(() => {
    if (!profile) {
      winterAudio.setPreferenceSyncCallback(null);
      return;
    }
    winterAudio.setPreferenceSyncCallback((patch) => {
      pendingPrefPatchRef.current = { ...pendingPrefPatchRef.current, ...patch };
      if (prefTimerRef.current !== null) {
        window.clearTimeout(prefTimerRef.current);
      }
      prefTimerRef.current = window.setTimeout(() => {
        const toSave = { ...pendingPrefPatchRef.current };
        pendingPrefPatchRef.current = {};
        prefTimerRef.current = null;
        saveUserPreferences(toSave).catch(() => undefined);
      }, 400);
    });
    return () => {
      winterAudio.setPreferenceSyncCallback(null);
      if (prefTimerRef.current !== null) {
        window.clearTimeout(prefTimerRef.current);
        prefTimerRef.current = null;
      }
    };
  }, [profile?.uid]);

  useEffect(() => {
    const unsub = winterAudio.subscribeSnapshot((next) => {
      setMusicSnap(next);
    });
    syncActiveMusic();

    const interval = window.setInterval(syncActiveMusic, 25_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') syncActiveMusic();
    };
    document.addEventListener('visibilitychange', onVis);

    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      es = new EventSource('/api/events');
      es.addEventListener('music', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as ActiveMusicResponse;
          if (Array.isArray(data.tracks)) {
            winterAudio.syncPlaylist({
              tracks: data.tracks,
              adminActiveTrackId: data.activeTrackId ?? data.activeTrack?.id ?? null,
              version: data.version || 1,
            });
          } else {
            syncActiveMusic();
          }
        } catch {
          syncActiveMusic();
        }
      });
      es.addEventListener('settings', () => {
        syncTimeAndSettings();
      });
    }

    const onGesture = () => {
      winterAudio.unlockFromGesture();
    };
    window.addEventListener('pointerdown', onGesture, { once: true });

    return () => {
      unsub();
      es?.close();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointerdown', onGesture);
    };
  }, [syncActiveMusic, syncTimeAndSettings]);

  const handleSelectObject = useCallback(
    (target: Exclude<VillageModal, null | 'admin'>) => {
      winterAudio.unlockFromGesture();
      if (target === 'leaderboard') winterAudio.playSfx('leaderboard');
      else if (target === 'send') winterAudio.playSfx('mailbox');
      else if (target === 'future' || target === 'gifts') winterAudio.playSfx('gift');
      else if (target === 'countdown') winterAudio.playSfx('countdown');
      else winterAudio.playSfx('menu');

      if (profile && target === 'info') completeActivity(profile.uid, 'visit_village');
      if (profile && target === 'leaderboard') completeActivity(profile.uid, 'check_leaderboard');
      setSelectedGift(null);
      setActiveModal(target);
    },
    [profile],
  );

  const handleRequireSignIn = useCallback(() => {
    winterAudio.unlockFromGesture();
    winterAudio.playSfx('click');
    const tg = (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
    if (tg?.initData && tg.initData.length >= 10) {
      runTelegramAuth();
    } else {
      setShowTelegramPrompt(true);
    }
  }, [runTelegramAuth]);

  const handleInspectGift = useCallback((gift: TreeGiftItem) => {
    winterAudio.unlockFromGesture();
    winterAudio.playSfx('gift');
    setSelectedGift(gift);
  }, []);

  const handleDeleteGift = useCallback(
    async (gift: TreeGiftItem) => {
      if (!profile || !isAdmin) return;
      try {
        winterAudio.playSfx('click');
        await adminDeleteTreeGift(profile.uid, gift.id);
        setSelectedGift(null);
      } catch (err) {
        console.error('Delete gift failed:', err);
      }
    },
    [profile, isAdmin],
  );

  const handleTogglePlayPause = async () => {
    await winterAudio.togglePlayPause();
    winterAudio.playSfx('click');
  };

  const handleToggleMute = () => {
    const next = !musicMuted;
    winterAudio.setMuted(next);
    setMusicMuted(next);
    if (!next) winterAudio.playSfx('click');
  };

  const handleVolumeChange = (val: number) => {
    winterAudio.setVolume(val);
    setMusicVolume(val);
    if (val > 0 && musicMuted) setMusicMuted(false);
  };

  const isMusicPlaying = musicStatus === 'playing';
  const musicLabel =
    musicStatus === 'loading'
      ? 'Yuklanmoqda...'
      : musicStatus === 'blocked'
        ? 'Ijro etish'
        : musicStatus === 'error'
          ? 'Qayta urinish'
          : isMusicPlaying
            ? 'Pauza'
            : 'Musiqa';

  // Fetch settings on demand after admin edits
  const handleSettingsUpdated = useCallback(async () => {
    await syncTimeAndSettings();
    const s = await fetchAppSettings();
    setRevealAtMs(s.revealAt.getTime());
    setFutureUnlockAtMs(s.futureLetterUnlockAt.getTime());
    setAnnouncement(s.announcementUz || '');
  }, [syncTimeAndSettings]);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0b0820] select-none">
      {/* Full-Viewport 3D Interactive Christmas Village */}
      <WinterVillage3D
        receivedCount={profile?.receivedCount || 0}
        isRevealed={isRevealed}
        serverOffsetMs={serverOffsetMs}
        force2D={force2D}
        treeGifts={treeGifts}
        selectedGift={selectedGift}
        onSelectObject={handleSelectObject}
        onInspectGift={handleInspectGift}
      />

      {/* Golden & Purple Celebration Fireworks at Midnight */}
      <FireworksCanvas active={celebrating || isRevealed} />

      {/* Minimal Top HUD: Brand + Live Countdown + Telegram Profile */}
      <header className="fixed top-0 inset-x-0 z-20 pointer-events-none px-4 sm:px-6 pt-3 sm:pt-4 flex flex-col items-center gap-2.5">
        <div className="w-full max-w-6xl flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => handleSelectObject('info')}
            className="pointer-events-auto font-display text-sm sm:text-base font-bold tracking-wider text-[#f9e19f] whitespace-nowrap shrink-0 cursor-pointer"
          >
            00:00 — Magic New Year
          </button>

          <div className="pointer-events-auto flex items-center gap-2 shrink-0">
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  winterAudio.playSfx('menu');
                  setActiveModal('admin');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1a1140]/90 border border-[#e2b85b]/40 text-xs font-semibold text-[#f9e19f] cursor-pointer whitespace-nowrap"
              >
                <Shield className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Admin</span>
              </button>
            )}
            {authReady && (
              <button
                type="button"
                onClick={() => {
                  if (profile) {
                    winterAudio.playSfx('menu');
                    setActiveModal('profile');
                  } else {
                    handleRequireSignIn();
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#229ED9] hover:bg-[#1e8ec4] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                {profile ? <UserIcon className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                {profile ? profile.displayName.split(' ')[0] : 'Telegram'}
              </button>
            )}
          </div>
        </div>

        <CountdownOverlay
          remainingMs={remainingMs}
          isRevealed={isRevealed}
          onOpenDetails={() => handleSelectObject('countdown')}
        />

        {announcement && (
          <div className="pointer-events-auto max-w-lg px-4 py-1.5 rounded-lg bg-[#1d1342]/90 border border-[#e2b85b]/35 text-[11px] sm:text-xs text-[#f6eed7] text-center">
            {announcement}
          </div>
        )}
      </header>

      {/* Floating Gift Inspector Card */}
      {selectedGift && !activeModal && (
        <GiftInspectorCard
          gift={selectedGift}
          isAdmin={isAdmin}
          onDelete={handleDeleteGift}
          onClose={() => {
            winterAudio.playSfx('click');
            setSelectedGift(null);
          }}
        />
      )}

      {/* Floating Music Selection Drawer */}
      {musicDrawerOpen && (
        <MusicPlayerDrawer
          snapshot={musicSnap}
          muted={musicMuted}
          volume={musicVolume}
          onTogglePlayPause={handleTogglePlayPause}
          onToggleMute={handleToggleMute}
          onVolumeChange={handleVolumeChange}
          onClose={() => setMusicDrawerOpen(false)}
        />
      )}

      {/* Collapsible Minimal Bottom Dock (Gifts Shortcut + Audio Playlist Controls + 2D/3D) */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[calc(100vw-1rem)]">
        <button
          type="button"
          onClick={() => {
            winterAudio.playSfx('click');
            setDockOpen((v) => !v);
          }}
          className="px-3 py-1 rounded-t-lg bg-[#120c2c]/95 border border-b-0 border-white/15 text-[11px] font-medium text-[#d8cfee] hover:text-white inline-flex items-center gap-1 cursor-pointer"
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          {dockOpen ? 'Yashirish' : 'Boshqaruv'}
        </button>

        {dockOpen && (
          <div className="flex items-center gap-2 sm:gap-2.5 px-3 sm:px-4 py-2.5 rounded-2xl bg-[#120c2c]/95 border border-white/15 shadow-2xl overflow-x-auto">
            <button
              type="button"
              onClick={() => handleSelectObject('gifts')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#e2b85b]/15 hover:bg-[#e2b85b]/25 border border-[#e2b85b]/40 text-xs font-semibold text-[#f9e19f] cursor-pointer whitespace-nowrap"
            >
              <Gift className="w-3.5 h-3.5" />
              <span>Sovg‘alar ({treeGifts.length})</span>
            </button>

            <span className="h-4 w-px bg-white/15 shrink-0" aria-hidden="true" />

            <button
              type="button"
              disabled={musicSnap.playlist.length <= 1}
              onClick={() => {
                winterAudio.playSfx('click');
                winterAudio.prevTrack();
              }}
              aria-label="Oldingi qo‘shiq"
              className="text-[#d4cbe8] hover:text-white disabled:opacity-30 cursor-pointer shrink-0"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleTogglePlayPause}
              title={musicSnap.trackName}
              aria-label={isMusicPlaying ? 'Musiqani pauza qilish' : 'Musiqani ijro etish'}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#f9e19f] hover:text-white cursor-pointer whitespace-nowrap"
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isMusicPlaying
                    ? 'bg-emerald-400 animate-pulse'
                    : musicStatus === 'loading'
                      ? 'bg-amber-300 animate-pulse'
                      : 'bg-white/30'
                }`}
                aria-hidden="true"
              />
              {isMusicPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span className="hidden md:inline">{musicLabel}</span>
            </button>

            <button
              type="button"
              disabled={musicSnap.playlist.length <= 1}
              onClick={() => {
                winterAudio.playSfx('click');
                winterAudio.nextTrack();
              }}
              aria-label="Keyingi qo‘shiq"
              className="text-[#d4cbe8] hover:text-white disabled:opacity-30 cursor-pointer shrink-0"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                winterAudio.playSfx('click');
                setMusicDrawerOpen((v) => !v);
              }}
              aria-label="Musiqa tanlash menyusi"
              title="Musiqa ro‘yxati"
              className={`p-1 rounded-lg cursor-pointer shrink-0 transition-colors ${
                musicDrawerOpen
                  ? 'bg-[#e2b85b]/25 text-[#f9e19f]'
                  : 'text-[#d4cbe8] hover:text-white hover:bg-white/10'
              }`}
            >
              <ListMusic className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={musicMuted ? 'Ovozni yoqish' : 'Ovozni o‘chirish'}
              className="text-[#d4cbe8] hover:text-white cursor-pointer shrink-0"
            >
              {musicMuted || musicVolume === 0 ? (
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
              value={musicMuted ? 0 : musicVolume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              aria-label="Musiqa balandligi"
              className="w-14 sm:w-20 accent-[#e2b85b] cursor-pointer shrink-0"
            />

            <span className="h-4 w-px bg-white/15 shrink-0" aria-hidden="true" />

            <button
              type="button"
              onClick={() => {
                winterAudio.playSfx('click');
                setForce2D((v) => !v);
              }}
              className="text-xs font-medium text-[#d4cbe8] hover:text-white cursor-pointer whitespace-nowrap"
            >
              {force2D ? '3D' : '2D'}
            </button>
          </div>
        )}
      </div>

      {/* Active Modals */}
      {activeModal === 'wishes' && (
        <WishesModal
          profile={profile}
          isRevealed={isRevealed}
          onRequireSignIn={handleRequireSignIn}
          onOpenSend={() => setActiveModal('send')}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'send' && (
        <SendWishModal
          profile={profile}
          initialRecipient={referralRecipient}
          onRequireSignIn={handleRequireSignIn}
          onWishSent={refreshProfile}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'leaderboard' && (
        <LeaderboardModal profile={profile} onClose={() => setActiveModal(null)} />
      )}

      {activeModal === 'future' && (
        <FutureLetterModal
          profile={profile}
          serverNowMs={serverNowMs}
          futureUnlockAtMs={futureUnlockAtMs}
          onRequireSignIn={handleRequireSignIn}
          onSaved={refreshProfile}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'countdown' && (
        <CountdownModal
          serverNowMs={serverNowMs}
          revealAtMs={revealAtMs}
          remainingMs={remainingMs}
          isRevealed={isRevealed}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'activities' && (
        <ActivitiesModal
          profile={profile}
          onNavigate={(target) => setActiveModal(target)}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'profile' && (
        <ProfileModal
          profile={profile}
          botUsername={botUsername}
          isAdmin={isAdmin}
          onRequireSignIn={handleRequireSignIn}
          onSignOut={async () => {
            await signOutTelegram();
            setProfile(null);
            setIsAdmin(false);
            setActiveModal(null);
          }}
          onOpenAdmin={() => setActiveModal('admin')}
          onProfileUpdated={(name, uname) => {
            setProfile((prev) => (prev ? { ...prev, displayName: name, username: uname } : prev));
          }}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'info' && (
        <InfoModal
          force2D={force2D}
          onToggle2D={() => setForce2D((v) => !v)}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'gifts' && (
        <GiftShopModal
          profile={profile}
          existingGifts={treeGifts}
          onRequireSignIn={handleRequireSignIn}
          onGiftSent={(createdGift) => {
            setSelectedGift(createdGift);
            setActiveModal(null);
          }}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'admin' && profile && isAdmin && (
        <AdminModal
          adminProfile={profile}
          treeGifts={treeGifts}
          onSettingsUpdated={handleSettingsUpdated}
          onClose={() => setActiveModal(null)}
        />
      )}

      {showTelegramPrompt && (
        <TelegramAuthRequiredModal
          botUsername={botUsername}
          errorMessage={authError}
          onRetry={runTelegramAuth}
          onClose={() => setShowTelegramPrompt(false)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MagicNewYearApp />
    </ErrorBoundary>
  );
}
