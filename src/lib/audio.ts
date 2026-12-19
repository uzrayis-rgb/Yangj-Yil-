// Reliable, self-contained & server-synchronized Christmas background music & SFX engine.
// - Supports dynamic admin-uploaded MP3/M4A/OGG/WAV/AAC/WebM tracks streamed from /api/music/stream/:id
// - Falls back seamlessly to an original 24-second stereo Christmas music-box + pad WAV Blob
// - Smooth fade-out / fade-in transitions when administrators change music
// - Zero unnecessary repeated downloads (tracks active track ID & version)
// - Persists user Play/Pause, Mute, and Volume settings in localStorage

const STORAGE_ENABLED = 'magic_ny_music_enabled_v2';
const STORAGE_MUTED = 'magic_ny_music_muted_v2';
const STORAGE_VOLUME = 'magic_ny_music_volume_v2';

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
}

export interface MusicSnapshot {
  status: MusicStatus;
  trackName: string;
  trackId: string | null;
  isCustom: boolean;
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
  private activeTrack: ActiveMusicDescriptor | null = null;
  private loadedTrackKey = '__none__'; // 'builtin' or `${id}@${version}`
  private listeners = new Set<(status: MusicStatus) => void>();
  private snapshotListeners = new Set<(snap: MusicSnapshot) => void>();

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
    } catch {
      // ignore storage errors
    }
  }

  public getSnapshot(): MusicSnapshot {
    return {
      status: this.status,
      trackName: this.activeTrack?.name || DEFAULT_TRACK_NAME,
      trackId: this.activeTrack?.id || null,
      isCustom: Boolean(this.activeTrack),
    };
  }

  private emit(next: MusicStatus) {
    this.status = next;
    this.listeners.forEach((cb) => cb(next));
    const snap = this.getSnapshot();
    this.snapshotListeners.forEach((cb) => cb(snap));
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
    return this.activeTrack?.name || DEFAULT_TRACK_NAME;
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

  private getTargetTrackKey(): string {
    return this.activeTrack ? `${this.activeTrack.id}@${this.activeTrack.version}` : 'builtin';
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
      // If custom track fails to load, fall back automatically to built-in instrumental
      if (this.activeTrack) {
        console.warn('Custom track failed to load; falling back to built-in Christmas track.');
        this.activeTrack = null;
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

  private fadeVolume(el: HTMLAudioElement, from: number, to: number, durationMs = 450): Promise<void> {
    return new Promise((resolve) => {
      const steps = 12;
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
    const desiredKey = this.getTargetTrackKey();
    if (this.audioEl && this.loadedTrackKey === desiredKey) return this.audioEl;
    if (this.building || typeof window === 'undefined') return this.audioEl;

    this.building = true;
    this.emit('loading');

    try {
      let srcUrl: string | null = null;
      if (this.activeTrack?.url && /^(\/api\/|https?:\/\/)/.test(this.activeTrack.url)) {
        srcUrl = this.activeTrack.url;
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
      console.error('Background music setup failed:', err);
      this.emit('error');
      return null;
    } finally {
      this.building = false;
    }
  }

  /**
   * Synchronizes the active background music from server/Firestore.
   * Does NOTHING if the exact same track & version is already loaded (no re-download).
   */
  public async syncActiveTrack(nextTrack: ActiveMusicDescriptor | null): Promise<void> {
    const nextKey = nextTrack ? `${nextTrack.id}@${nextTrack.version}` : 'builtin';
    const currentKey = this.getTargetTrackKey();
    if (nextKey === currentKey && this.loadedTrackKey !== '__none__') {
      return;
    }

    const wasPlaying = this.enabled && this.status === 'playing';
    this.activeTrack = nextTrack;
    this.emitSnapshot();

    // Smooth crossfade when swapping tracks during active playback
    if (this.audioEl && wasPlaying) {
      this.transitioning = true;
      try {
        const startVol = this.muted ? 0 : this.volume;
        await this.fadeVolume(this.audioEl, startVol, 0, 380);
        this.audioEl.pause();
        const el = await this.ensureMusicElement();
        if (el) {
          el.volume = 0;
          await el.play();
          await this.fadeVolume(el, 0, this.muted ? 0 : this.volume, 480);
          this.emit('playing');
        }
      } catch {
        this.emit('blocked');
      } finally {
        this.transitioning = false;
      }
      return;
    }

    // If not currently playing, just reset loaded key so next Play loads the updated track
    if (this.loadedTrackKey !== nextKey) {
      this.loadedTrackKey = '__none__';
    }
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
        this.fadeVolume(el, el.volume, targetVol, 350).catch(() => undefined);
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
        this.fadeVolume(this.audioEl, startVol, 0, 220)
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

export const winterAudio = new WinterAudioEngine();
