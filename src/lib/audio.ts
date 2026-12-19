// Reliable, server-synchronized Christmas background music playlist & SFX engine.
// - Supports full playlist: built-in 24s stereo Christmas instrumental + ALL admin uploaded/URL songs
// - Next / Previous / Direct track selection with smooth fade-out / fade-in transitions
// - Remembers user's selected song, Play/Pause, Mute, and Volume locally AND via PostgreSQL sync callback
// - Never restarts audio unnecessarily when navigating between menus or re-syncing same track
// - Gracefully falls back to built-in instrumental if a remote URL fails to load

const STORAGE_ENABLED = 'magic_ny_music_enabled_v3';
const STORAGE_MUTED = 'magic_ny_music_muted_v3';
const STORAGE_VOLUME = 'magic_ny_music_volume_v3';
const STORAGE_PREFERRED_TRACK = 'magic_ny_music_preferred_track_v3';

export type SoundEffect =
  | 'click'
  | 'menu'
  | 'mailbox'
  | 'send'
  | 'receive'
  | 'gift'
  | 'reward'
  | 'leaderboard'
  | 'countdown'
  | 'success'
  | 'celebration';

export type MusicStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'blocked' | 'error';

export interface ActiveMusicDescriptor {
  id: string;
  name: string;
  url: string;
  version: number;
  sourceType?: 'upload' | 'url' | 'builtin';
}

export interface PlaylistItem {
  id: string; // 'builtin' or track id
  name: string;
  url: string; // empty for builtin
  sourceType: 'builtin' | 'upload' | 'url';
}

export interface MusicSnapshot {
  status: MusicStatus;
  trackName: string;
  trackId: string; // 'builtin' or track id
  isCustom: boolean;
  followingAdminDefault: boolean;
  playlist: PlaylistItem[];
  adminActiveTrackId: string | null;
}

function encodeWavFromBuffer(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const DEFAULT_TRACK_NAME = 'Yangi yil instrumental';
const BUILTIN_ITEM: PlaylistItem = {
  id: 'builtin',
  name: DEFAULT_TRACK_NAME,
  url: '',
  sourceType: 'builtin',
};

type PrefListener = (patch: {
  preferredTrackId?: string | null;
  musicMuted?: boolean;
  musicVolume?: number;
}) => void;

class WinterAudioEngine {
  private sfxCtx: AudioContext | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private builtinBlobUrl: string | null = null;
  private building = false;
  private transitioning = false;
  private enabled = true;
  private muted = false;
  private volume = 0.55;
  private status: MusicStatus = 'idle';
  private serverTracks: PlaylistItem[] = [];
  private adminActiveTrackId: string | null = null;
  private serverVersion = 1;
  private preferredTrackId: string | null = null; // null = follow admin default, 'builtin' = built-in, or track id
  private loadedTrackKey = '__none__'; // 'builtin' or `${id}@${version}`
  private listeners = new Set<(status: MusicStatus) => void>();
  private snapshotListeners = new Set<(snap: MusicSnapshot) => void>();
  private prefListener: PrefListener | null = null;

  constructor() {
    try {
      const savedEnabled = localStorage.getItem(STORAGE_ENABLED);
      if (savedEnabled === '0') this.enabled = false;
      const savedMuted = localStorage.getItem(STORAGE_MUTED);
      if (savedMuted === '1') this.muted = true;
      const savedVol = Number(localStorage.getItem(STORAGE_VOLUME));
      if (savedVol >= 0 && savedVol <= 1 && localStorage.getItem(STORAGE_VOLUME) !== null) {
        this.volume = savedVol;
      }
      const savedPref = localStorage.getItem(STORAGE_PREFERRED_TRACK);
      if (savedPref) this.preferredTrackId = savedPref;
    } catch {
      // ignore storage errors
    }
  }

  public setPreferenceSyncCallback(cb: PrefListener | null) {
    this.prefListener = cb;
  }

  public applyServerPreferences(prefs: {
    preferredTrackId?: string | null;
    musicMuted?: boolean;
    musicVolume?: number;
  }) {
    if (prefs.preferredTrackId !== undefined) {
      this.preferredTrackId = prefs.preferredTrackId || null;
      try {
        if (this.preferredTrackId) localStorage.setItem(STORAGE_PREFERRED_TRACK, this.preferredTrackId);
        else localStorage.removeItem(STORAGE_PREFERRED_TRACK);
      } catch {
        // ignore
      }
    }
    if (typeof prefs.musicMuted === 'boolean') {
      this.muted = prefs.musicMuted;
      try {
        localStorage.setItem(STORAGE_MUTED, this.muted ? '1' : '0');
      } catch {
        // ignore
      }
    }
    if (typeof prefs.musicVolume === 'number' && Number.isFinite(prefs.musicVolume)) {
      this.volume = Math.max(0, Math.min(1, prefs.musicVolume));
      try {
        localStorage.setItem(STORAGE_VOLUME, String(this.volume));
      } catch {
        // ignore
      }
    }
    if (this.audioEl) {
      this.audioEl.volume = this.muted ? 0 : this.volume;
    }
    this.emitSnapshot();
  }

  public getPlaylist(): PlaylistItem[] {
    return [BUILTIN_ITEM, ...this.serverTracks];
  }

  private resolveCurrentItem(): PlaylistItem {
    // 1. User's explicit selection (if still valid)
    if (this.preferredTrackId === 'builtin') return BUILTIN_ITEM;
    if (this.preferredTrackId) {
      const found = this.serverTracks.find((t) => t.id === this.preferredTrackId);
      if (found) return found;
    }
    // 2. Otherwise follow admin's active default track
    if (this.adminActiveTrackId) {
      const found = this.serverTracks.find((t) => t.id === this.adminActiveTrackId);
      if (found) return found;
    }
    // 3. Always fall back to built-in stereo Christmas instrumental
    return BUILTIN_ITEM;
  }

  public getSnapshot(): MusicSnapshot {
    const item = this.resolveCurrentItem();
    return {
      status: this.status,
      trackName: item.name,
      trackId: item.id,
      isCustom: item.sourceType !== 'builtin',
      followingAdminDefault: this.preferredTrackId === null,
      playlist: this.getPlaylist(),
      adminActiveTrackId: this.adminActiveTrackId,
    };
  }

  private emit(next: MusicStatus) {
    this.status = next;
    this.listeners.forEach((cb) => cb(next));
    this.emitSnapshot();
  }

  private emitSnapshot() {
    const snap = this.getSnapshot();
    this.snapshotListeners.forEach((cb) => cb(snap));
  }

  public subscribe(cb: (status: MusicStatus) => void): () => void {
    this.listeners.add(cb);
    cb(this.status);
    return () => {
      this.listeners.delete(cb);
    };
  }

  public subscribeSnapshot(cb: (snap: MusicSnapshot) => void): () => void {
    this.snapshotListeners.add(cb);
    cb(this.getSnapshot());
    return () => {
      this.snapshotListeners.delete(cb);
    };
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public getStatus(): MusicStatus {
    return this.status;
  }

  public getActiveTrackName(): string {
    return this.resolveCurrentItem().name;
  }

  private getSfxContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.sfxCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.sfxCtx = new Ctx();
    }
    if (this.sfxCtx.state === 'suspended') {
      this.sfxCtx.resume().catch(() => undefined);
    }
    return this.sfxCtx;
  }

  private async getBuiltinBlobUrl(): Promise<string | null> {
    if (this.builtinBlobUrl) return this.builtinBlobUrl;
    if (typeof window === 'undefined') return null;

    const OfflineCtx =
      window.OfflineAudioContext ||
      (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
        .webkitOfflineAudioContext;
    if (!OfflineCtx) return null;

    const sampleRate = 22050;
    const durationSec = 24;
    const offline = new OfflineCtx(2, sampleRate * durationSec, sampleRate);

    const master = offline.createGain();
    master.gain.value = 0.85;
    master.connect(offline.destination);

    const filter = offline.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 4200;
    filter.connect(master);

    const chords: Array<{ t: number; d: number; notes: number[] }> = [
      { t: 0, d: 3, notes: [53, 60, 65, 69] },
      { t: 3, d: 3, notes: [50, 57, 62, 65] },
      { t: 6, d: 3, notes: [46, 53, 58, 62] },
      { t: 9, d: 3, notes: [48, 55, 60, 64] },
      { t: 12, d: 3, notes: [53, 60, 65, 69] },
      { t: 15, d: 3, notes: [57, 64, 67, 72] },
      { t: 18, d: 3, notes: [50, 57, 62, 69] },
      { t: 21, d: 3, notes: [48, 55, 60, 67] },
    ];

    for (const ch of chords) {
      for (const midi of ch.notes) {
        const osc = offline.createOscillator();
        const g = offline.createGain();
        osc.type = 'triangle';
        osc.frequency.value = midiToFreq(midi);
        g.gain.setValueAtTime(0.0001, ch.t);
        g.gain.linearRampToValueAtTime(0.055, ch.t + 0.6);
        g.gain.setValueAtTime(0.048, ch.t + ch.d - 0.6);
        g.gain.linearRampToValueAtTime(0.0001, ch.t + ch.d);
        osc.connect(g);
        g.connect(filter);
        osc.start(ch.t);
        osc.stop(ch.t + ch.d);
      }
    }

    const melody: Array<[number, number, number]> = [
      [0.0, 72, 0.7], [0.5, 77, 0.7], [1.0, 76, 0.6], [1.5, 74, 0.8], [2.25, 72, 0.8],
      [3.0, 74, 0.9], [3.75, 72, 0.6], [4.25, 69, 0.8], [5.0, 72, 0.9],
      [6.0, 74, 0.75], [6.5, 77, 0.75], [7.0, 79, 0.8], [7.75, 77, 0.7], [8.25, 74, 0.8],
      [9.0, 76, 1.0], [10.0, 72, 0.7], [10.75, 74, 0.8], [11.5, 72, 0.6],
      [12.0, 77, 0.85], [12.75, 76, 0.6], [13.25, 74, 0.7], [14.0, 72, 0.9],
      [15.0, 76, 0.85], [15.75, 79, 0.7], [16.5, 81, 1.1], [17.5, 79, 0.6],
      [18.0, 77, 0.85], [18.75, 74, 0.7], [19.5, 72, 0.8], [20.25, 74, 0.85],
      [21.0, 76, 0.9], [21.75, 74, 0.65], [22.5, 72, 1.3],
    ];

    for (const [t, midi, dur] of melody) {
      const freq = midiToFreq(midi);
      const osc1 = offline.createOscillator();
      const osc2 = offline.createOscillator();
      const env = offline.createGain();
      osc1.type = 'sine';
      osc1.frequency.value = freq;
      osc2.type = 'triangle';
      osc2.frequency.value = freq * 2;
      const hGain = offline.createGain();
      hGain.gain.value = 0.2;

      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.24, t + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.45);

      osc1.connect(env);
      osc2.connect(hGain);
      hGain.connect(env);
      env.connect(filter);
      osc1.start(t);
      osc2.start(t);
      osc1.stop(t + dur * 1.5);
      osc2.stop(t + dur * 1.5);
    }

    for (let t = 0; t < durationSec; t += 0.75) {
      const high = offline.createOscillator();
      const env = offline.createGain();
      high.type = 'sine';
      high.frequency.value = t % 1.5 === 0 ? 3520 : 4186;
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.028, t + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      high.connect(env);
      env.connect(master);
      high.start(t);
      high.stop(t + 0.16);
    }

    const rendered = await offline.startRendering();
    const wavBlob = encodeWavFromBuffer(rendered);
    this.builtinBlobUrl = URL.createObjectURL(wavBlob);
    return this.builtinBlobUrl;
  }

  private getTargetTrackKey(item: PlaylistItem): string {
    return item.id === 'builtin' ? 'builtin' : `${item.id}@${this.serverVersion}`;
  }

  private attachAudioElement(el: HTMLAudioElement) {
    el.loop = true;
    el.preload = 'auto';
    el.setAttribute('playsinline', 'true');
    el.addEventListener('playing', () => this.emit('playing'));
    el.addEventListener('pause', () => {
      if (this.status !== 'blocked' && this.status !== 'error' && !this.transitioning) {
        this.emit('paused');
      }
    });
    el.addEventListener('error', () => {
      const current = this.resolveCurrentItem();
      if (current.id !== 'builtin') {
        console.warn('[AUDIO] Track failed to load; falling back to built-in instrumental.');
        this.preferredTrackId = 'builtin';
        this.loadedTrackKey = '__none__';
        this.emitSnapshot();
        if (this.enabled) {
          this.startMusic().catch(() => undefined);
        }
      } else {
        this.emit('error');
      }
    });
  }

  private fadeVolume(el: HTMLAudioElement, from: number, to: number, durationMs = 360): Promise<void> {
    return new Promise((resolve) => {
      const steps = 10;
      const stepTime = Math.max(15, Math.floor(durationMs / steps));
      let i = 0;
      const timer = window.setInterval(() => {
        i += 1;
        const t = i / steps;
        el.volume = Math.max(0, Math.min(1, from + (to - from) * t));
        if (i >= steps) {
          window.clearInterval(timer);
          resolve();
        }
      }, stepTime);
    });
  }

  private async ensureMusicElement(): Promise<HTMLAudioElement | null> {
    const item = this.resolveCurrentItem();
    const desiredKey = this.getTargetTrackKey(item);
    if (this.audioEl && this.loadedTrackKey === desiredKey) return this.audioEl;
    if (this.building || typeof window === 'undefined') return this.audioEl;

    this.building = true;
    this.emit('loading');

    try {
      let srcUrl: string | null = null;
      if (item.sourceType !== 'builtin' && /^(\/api\/|https?:\/\/)/.test(item.url)) {
        srcUrl = item.url;
      } else {
        srcUrl = await this.getBuiltinBlobUrl();
      }

      if (!srcUrl) {
        this.emit('error');
        return null;
      }

      if (!this.audioEl) {
        const el = new Audio();
        this.attachAudioElement(el);
        this.audioEl = el;
      }

      this.audioEl.src = srcUrl;
      this.audioEl.load();
      this.loadedTrackKey = desiredKey;
      this.audioEl.volume = this.muted ? 0 : this.volume;
      return this.audioEl;
    } catch (err) {
      console.error('[AUDIO] Setup failed:', err);
      this.emit('error');
      return null;
    } finally {
      this.building = false;
    }
  }

  private async switchToCurrentItem(autoPlay: boolean): Promise<void> {
    const item = this.resolveCurrentItem();
    const nextKey = this.getTargetTrackKey(item);
    if (this.loadedTrackKey === nextKey && this.audioEl) {
      if (autoPlay && this.status !== 'playing') {
        await this.startMusic();
      }
      this.emitSnapshot();
      return;
    }

    const wasPlaying = this.enabled && this.status === 'playing';
    this.emitSnapshot();

    if (this.audioEl && (wasPlaying || autoPlay)) {
      this.transitioning = true;
      try {
        if (wasPlaying) {
          await this.fadeVolume(this.audioEl, this.muted ? 0 : this.volume, 0, 260);
        }
        this.audioEl.pause();
        const el = await this.ensureMusicElement();
        if (el) {
          el.volume = 0;
          await el.play();
          await this.fadeVolume(el, 0, this.muted ? 0 : this.volume, 320);
          this.emit('playing');
        }
      } catch {
        this.emit('blocked');
      } finally {
        this.transitioning = false;
      }
      return;
    }

    this.loadedTrackKey = '__none__';
    if (autoPlay && this.enabled) {
      await this.startMusic();
    }
  }

  /** Sync complete playlist + admin default track from server (does NOT restart same playing song). */
  public async syncPlaylist(params: {
    tracks: Array<{ id: string; name: string; url: string; sourceType?: 'upload' | 'url' }>;
    adminActiveTrackId: string | null;
    version: number;
  }): Promise<void> {
    const prevKey = this.getTargetTrackKey(this.resolveCurrentItem());
    const prevId = this.resolveCurrentItem().id;
    this.serverTracks = params.tracks
      .filter((t) => t && t.id && t.url)
      .map((t) => ({
        id: t.id,
        name: t.name,
        url: t.url,
        sourceType: t.sourceType === 'url' ? 'url' : 'upload',
      }));
    this.adminActiveTrackId = params.adminActiveTrackId;
    this.serverVersion = params.version || this.serverVersion;

    // If user's saved selection was deleted, fall back to following admin default
    if (
      this.preferredTrackId &&
      this.preferredTrackId !== 'builtin' &&
      !this.serverTracks.some((t) => t.id === this.preferredTrackId)
    ) {
      this.preferredTrackId = null;
      try {
        localStorage.removeItem(STORAGE_PREFERRED_TRACK);
      } catch {
        // ignore
      }
    }

    const nextItem = this.resolveCurrentItem();
    const nextKey = this.getTargetTrackKey(nextItem);
    this.emitSnapshot();

    // Only reload audio if the resolved track actually changed!
    if (nextIdChanged(prevId, nextItem.id) || (prevKey !== nextKey && this.loadedTrackKey !== '__none__')) {
      if (prevId !== nextItem.id) {
        await this.switchToCurrentItem(this.status === 'playing');
      } else {
        // Same track ID, only metadata/version changed (e.g. title renamed) — keep playing without interruption!
        this.loadedTrackKey = nextKey;
      }
    }
  }

  /** Backward-compatible single-track sync helper (used by admin actions). */
  public async syncActiveTrack(nextTrack: ActiveMusicDescriptor | null): Promise<void> {
    if (nextTrack) {
      const exists = this.serverTracks.some((t) => t.id === nextTrack.id);
      const nextTracks = exists
        ? this.serverTracks.map((t) =>
            t.id === nextTrack.id
              ? { ...t, name: nextTrack.name, url: nextTrack.url }
              : t,
          )
        : [
            {
              id: nextTrack.id,
              name: nextTrack.name,
              url: nextTrack.url,
              sourceType: nextTrack.sourceType === 'url' ? 'url' : 'upload',
            } as PlaylistItem,
            ...this.serverTracks,
          ];
      this.preferredTrackId = null;
      try {
        localStorage.removeItem(STORAGE_PREFERRED_TRACK);
      } catch {
        // ignore
      }
      await this.syncPlaylist({
        tracks: nextTracks.filter((t): t is PlaylistItem & { sourceType: 'upload' | 'url' } => t.sourceType !== 'builtin'),
        adminActiveTrackId: nextTrack.id,
        version: nextTrack.version,
      });
    } else {
      this.preferredTrackId = null;
      try {
        localStorage.removeItem(STORAGE_PREFERRED_TRACK);
      } catch {
        // ignore
      }
      await this.syncPlaylist({
        tracks: this.serverTracks.filter(
          (t): t is PlaylistItem & { sourceType: 'upload' | 'url' } => t.sourceType !== 'builtin',
        ),
        adminActiveTrackId: null,
        version: this.serverVersion + 1,
      });
    }
  }

  public async selectTrack(trackId: string | null, autoPlay = true): Promise<void> {
    this.preferredTrackId = trackId;
    try {
      if (trackId) localStorage.setItem(STORAGE_PREFERRED_TRACK, trackId);
      else localStorage.removeItem(STORAGE_PREFERRED_TRACK);
    } catch {
      // ignore
    }
    this.prefListener?.({ preferredTrackId: trackId });
    if (autoPlay) {
      this.enabled = true;
      try {
        localStorage.setItem(STORAGE_ENABLED, '1');
      } catch {
        // ignore
      }
    }
    await this.switchToCurrentItem(autoPlay);
  }

  public async nextTrack(): Promise<void> {
    const list = this.getPlaylist();
    if (list.length <= 1) return;
    const currId = this.resolveCurrentItem().id;
    const idx = list.findIndex((t) => t.id === currId);
    const next = list[(idx + 1) % list.length];
    await this.selectTrack(next.id, true);
  }

  public async prevTrack(): Promise<void> {
    const list = this.getPlaylist();
    if (list.length <= 1) return;
    const currId = this.resolveCurrentItem().id;
    const idx = list.findIndex((t) => t.id === currId);
    const prev = list[(idx - 1 + list.length) % list.length];
    await this.selectTrack(prev.id, true);
  }

  public async startMusic(): Promise<void> {
    if (!this.enabled) return;
    const el = await this.ensureMusicElement();
    if (!el) return;
    const targetVol = this.muted ? 0 : this.volume;
    try {
      el.volume = Math.min(targetVol, 0.05);
      await el.play();
      this.emit('playing');
      if (targetVol > 0.05) {
        this.fadeVolume(el, el.volume, targetVol, 320).catch(() => undefined);
      } else {
        el.volume = targetVol;
      }
    } catch {
      this.emit('blocked');
    }
  }

  public pauseMusic(): void {
    if (this.audioEl) {
      const startVol = this.audioEl.volume;
      if (startVol > 0.05) {
        this.transitioning = true;
        this.fadeVolume(this.audioEl, startVol, 0, 200)
          .then(() => {
            this.audioEl?.pause();
            if (this.audioEl) this.audioEl.volume = this.muted ? 0 : this.volume;
          })
          .finally(() => {
            this.transitioning = false;
            this.emit('paused');
          });
        return;
      }
      this.audioEl.pause();
    }
    this.emit('paused');
  }

  public async unlockFromGesture(): Promise<void> {
    this.getSfxContext();
    if (this.enabled && this.status !== 'playing') {
      await this.startMusic();
    }
  }

  public async togglePlayPause(): Promise<void> {
    const next = !(this.enabled && this.status === 'playing');
    this.enabled = next;
    try {
      localStorage.setItem(STORAGE_ENABLED, next ? '1' : '0');
    } catch {
      // ignore
    }
    if (next) {
      await this.startMusic();
    } else {
      this.pauseMusic();
    }
  }

  public setMuted(next: boolean): void {
    this.muted = next;
    try {
      localStorage.setItem(STORAGE_MUTED, next ? '1' : '0');
    } catch {
      // ignore
    }
    if (this.audioEl) {
      this.audioEl.volume = next ? 0 : this.volume;
    }
    this.prefListener?.({ musicMuted: next });
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.volume > 0 && this.muted) {
      this.muted = false;
    }
    try {
      localStorage.setItem(STORAGE_VOLUME, String(this.volume));
      localStorage.setItem(STORAGE_MUTED, this.muted ? '1' : '0');
    } catch {
      // ignore
    }
    if (this.audioEl) {
      this.audioEl.volume = this.muted ? 0 : this.volume;
    }
    this.prefListener?.({ musicVolume: this.volume, musicMuted: this.muted });
  }

  private playTone(freq: number, dur: number, peak = 0.16, type: OscillatorType = 'sine', delay = 0) {
    const ctx = this.getSfxContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    const vol = peak * Math.max(0.18, this.volume);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(vol, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(env);
    env.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  public playSfx(effect: SoundEffect): void {
    if (this.muted && effect !== 'celebration') return;
    switch (effect) {
      case 'click':
        this.playTone(987.77, 0.1, 0.12, 'sine');
        break;
      case 'menu':
        this.playTone(587.33, 0.16, 0.13, 'sine', 0);
        this.playTone(880, 0.22, 0.11, 'triangle', 0.055);
        break;
      case 'mailbox':
        this.playTone(523.25, 0.22, 0.15, 'sine', 0);
        this.playTone(659.25, 0.26, 0.15, 'sine', 0.07);
        this.playTone(783.99, 0.34, 0.14, 'triangle', 0.14);
        break;
      case 'send':
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
          this.playTone(f, 0.38, 0.16, 'sine', i * 0.065);
        });
        break;
      case 'receive':
        [659.25, 880, 1174.66].forEach((f, i) => {
          this.playTone(f, 0.45, 0.18, 'triangle', i * 0.09);
        });
        break;
      case 'gift':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          this.playTone(f, 0.48, 0.16, 'sine', i * 0.07);
        });
        break;
      case 'reward':
        [587.33, 739.99, 880, 1174.66, 1479.98].forEach((f, i) => {
          this.playTone(f, 0.36, 0.17, 'triangle', i * 0.055);
        });
        break;
      case 'leaderboard':
        [440, 554.37, 659.25, 880].forEach((f, i) => {
          this.playTone(f, 0.32, 0.15, 'sine', i * 0.06);
        });
        break;
      case 'countdown':
        this.playTone(1046.5, 0.22, 0.18, 'sine');
        break;
      case 'success':
        [587.33, 880, 1174.66].forEach((f, i) => {
          this.playTone(f, 0.36, 0.18, 'sine', i * 0.07);
        });
        break;
      case 'celebration':
        [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, i) => {
          this.playTone(f, 0.85, 0.24, 'triangle', i * 0.1);
        });
        break;
    }
  }
}

function nextIdChanged(prev: string, next: string): boolean {
  return prev !== next;
}

export const winterAudio = new WinterAudioEngine();
