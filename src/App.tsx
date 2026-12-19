import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ChevronDown,
  ChevronUp,
  Gift,
  Pause,
  Play,
  Shield,
  User as UserIcon,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { auth, logOut, signInWithGoogle, testConnection } from './lib/firebase.ts';
import {
  adminDeleteTreeGift,
  completeActivity,
  ensureUserProfile,
  fetchAppSettings,
  getPublicProfileByRefOrUid,
  recordReferral,
  subscribeTreeGifts,
} from './lib/store.ts';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './lib/firebase.ts';
import { winterAudio, type MusicSnapshot } from './lib/audio.ts';
import { WinterVillage3D } from './components/WinterVillage3D.tsx';
import { CountdownOverlay } from './components/CountdownOverlay.tsx';
import { FireworksCanvas } from './components/FireworksCanvas.tsx';
import { GiftInspectorCard } from './components/GiftInspectorCard.tsx';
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
import {
  ADMIN_EMAIL,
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
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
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
  const [dockOpen, setDockOpen] = useState(true);
  const [force2D, setForce2D] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const celebratedRef = useRef(false);
  const tgMetaRef = useRef<{
    telegramId?: string;
    username?: string;
    firstName?: string;
    lastName?: string;
    photoUrl?: string;
  }>({});

  const isRevealed = serverNowMs >= revealAtMs;
  const remainingMs = Math.max(0, revealAtMs - serverNowMs);
  const isAdmin = Boolean(user?.email === ADMIN_EMAIL && user?.emailVerified);

  // 1. Validate Firestore connectivity on mount + real-time gifts stream
  useEffect(() => {
    testConnection();
    const unsubGifts = subscribeTreeGifts((list) => {
      setTreeGifts(list);
      const nextIds = new Set(list.map((g) => g.id));
      if (initialGiftsLoadedRef.current) {
        let arrivedForMe = false;
        for (const g of list) {
          if (!prevGiftIdsRef.current.has(g.id)) {
            arrivedForMe = true;
            break;
          }
        }
        if (arrivedForMe) {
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
        };
        const rttHalf = (after - before) / 2;
        const offset = data.serverNowMs + rttHalf - after;
        setServerOffsetMs(offset);
        setServerNowMs(Date.now() + offset);
        setRevealAtMs(data.revealAtMs);
        setFutureUnlockAtMs(data.futureLetterUnlockAtMs);
        if (data.botUsername) setBotUsername(data.botUsername);
      }
    } catch {
      // keep existing offset silently
    }

    try {
      const settings = await fetchAppSettings();
      if (settings.revealAt) setRevealAtMs(settings.revealAt.getTime());
      if (settings.futureLetterUnlockAt) {
        setFutureUnlockAtMs(settings.futureLetterUnlockAt.getTime());
      }
      setAnnouncement(settings.announcementUz || '');
    } catch {
      // defaults stay active
    }
  }, []);

  useEffect(() => {
    syncTimeAndSettings();
    const resync = window.setInterval(syncTimeAndSettings, 60_000);
    return () => window.clearInterval(resync);
  }, [syncTimeAndSettings]);

  // Live 1-second authoritative tick + automatic midnight reveal trigger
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

  // 3. Detect Telegram Mini App & referral deep link
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref') || params.get('start');
    if (ref) setPendingRefCode(ref);

    const tg = (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
    if (tg) {
      tg.ready?.();
      tg.expand?.();
      if (tg.initData && tg.initData.length > 10) {
        fetch('/api/telegram/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ initData: tg.initData }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.ok && data.user) {
              tgMetaRef.current = data.user;
              if (data.startParam && !ref) {
                setPendingRefCode(String(data.startParam));
              }
            }
          })
          .catch(() => undefined);
      }
    }
  }, []);

  // Resolve referral recipient card
  useEffect(() => {
    if (!pendingRefCode) return;
    getPublicProfileByRefOrUid(pendingRefCode).then((found) => {
      if (found) {
        setReferralRecipient(found);
        setActiveModal('send');
      }
    });
  }, [pendingRefCode]);

  // 4. Auth state listener & Firestore profile sync
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setProfile(null);
        setAuthReady(true);
        return;
      }
      try {
        const prof = await ensureUserProfile(nextUser, tgMetaRef.current);
        setProfile(prof);
        if (referralRecipient && referralRecipient.uid !== prof.uid) {
          recordReferral(referralRecipient.uid, prof.uid);
        }
      } catch (err) {
        console.error('Profile sync failed:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, [referralRecipient]);

  // Record referral when user signs in with pending recipient
  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      const updated = await ensureUserProfile(auth.currentUser, tgMetaRef.current);
      setProfile(updated);
    } catch {
      // ignore
    }
  }, []);

  // Sync active background music from server & Firestore without repeated downloads
  const syncActiveMusic = useCallback(async () => {
    try {
      const res = await fetch('/api/music/active', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as ActiveMusicResponse;
      if (data.activeTrack) {
        await winterAudio.syncActiveTrack({
          id: data.activeTrack.id,
          name: data.activeTrack.name,
          url: data.activeTrack.url,
          version: data.version,
        });
      } else {
        await winterAudio.syncActiveTrack(null);
      }
    } catch {
      // keep currently loaded music silently
    }
  }, []);

  // Subscribe to background music engine & unlock on first user interaction
  useEffect(() => {
    const unsub = winterAudio.subscribeSnapshot((next) => {
      setMusicSnap(next);
    });
    syncActiveMusic();

    const interval = window.setInterval(syncActiveMusic, 20_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') syncActiveMusic();
    };
    document.addEventListener('visibilitychange', onVis);

    // Real-time Firestore trigger when admin changes music from Admin Panel
    const unsubSettings = onSnapshot(
      doc(db, 'app_settings', 'global'),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data() as Record<string, unknown>;
        if (typeof d.activeMusicId === 'string' && typeof d.activeMusicUrl === 'string') {
          winterAudio.syncActiveTrack({
            id: d.activeMusicId,
            name: typeof d.activeMusicName === 'string' ? d.activeMusicName : 'Yangi yil musiqasi',
            url: d.activeMusicUrl,
            version: typeof d.musicVersion === 'number' ? d.musicVersion : 1,
          });
        } else if (typeof d.musicVersion === 'number') {
          syncActiveMusic();
        }
      },
      () => undefined,
    );

    const onGesture = () => {
      winterAudio.unlockFromGesture();
    };
    window.addEventListener('pointerdown', onGesture, { once: true });
    return () => {
      unsub();
      unsubSettings();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointerdown', onGesture);
    };
  }, [syncActiveMusic]);

  const handleSelectObject = useCallback(
    (target: Exclude<VillageModal, null | 'admin'>) => {
      winterAudio.unlockFromGesture();
      if (target === 'leaderboard') winterAudio.playSfx('leaderboard');
      else if (target === 'send') winterAudio.playSfx('mailbox');
      else if (target === 'future' || target === 'gifts') winterAudio.playSfx('gift');
      else if (target === 'countdown') winterAudio.playSfx('countdown');
      else winterAudio.playSfx('menu');

      if (profile && target === 'info') {
        completeActivity(profile.uid, 'visit_village');
      }
      if (profile && target === 'leaderboard') {
        completeActivity(profile.uid, 'check_leaderboard');
      }
      setSelectedGift(null);
      setActiveModal(target);
    },
    [profile],
  );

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

  const handleSignIn = async () => {
    try {
      winterAudio.unlockFromGesture();
      winterAudio.playSfx('click');
      await signInWithGoogle();
    } catch (err) {
      console.error('Sign in failed:', err);
    }
  };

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

      {/* Minimal Top HUD: Brand + Live Countdown + Auth */}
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
                    handleSignIn();
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#e2b85b] hover:bg-[#f0ca72] text-[#140c30] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <UserIcon className="w-3.5 h-3.5" />
                {profile ? profile.displayName.split(' ')[0] : 'Kirish'}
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

      {/* Floating Gift Inspector Card when clicking any gift under the tree */}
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

      {/* Collapsible Minimal Bottom Dock (Gifts Shortcut + Audio Controls + 2D/3D) */}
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
          <div className="flex items-center gap-2.5 sm:gap-3 px-3.5 sm:px-4 py-2.5 rounded-2xl bg-[#120c2c]/95 border border-white/15 shadow-2xl overflow-x-auto">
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
              <span className="hidden sm:inline">{musicLabel}</span>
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
              className="w-16 sm:w-20 accent-[#e2b85b] cursor-pointer shrink-0"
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
          onRequireSignIn={handleSignIn}
          onOpenSend={() => setActiveModal('send')}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'send' && (
        <SendWishModal
          profile={profile}
          initialRecipient={referralRecipient}
          onRequireSignIn={handleSignIn}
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
          onRequireSignIn={handleSignIn}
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
          onRequireSignIn={handleSignIn}
          onSignOut={async () => {
            await logOut();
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
          onRequireSignIn={handleSignIn}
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
          onSettingsUpdated={syncTimeAndSettings}
          onClose={() => setActiveModal(null)}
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
