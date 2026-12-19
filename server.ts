import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Authoritative timestamps in UTC corresponding to Asia/Tashkent (UTC+5)
// January 1, 2027 00:00:00 Asia/Tashkent === 2026-12-31T19:00:00.000Z
export const DEFAULT_REVEAL_AT_ISO = '2026-12-31T19:00:00.000Z';
export const DEFAULT_FUTURE_LETTER_UNLOCK_ISO = '2027-12-31T19:00:00.000Z';
const ADMIN_EMAIL = 'uzrayis@gmail.com';

// Read public Firebase projectId for verifying Google-signed Firebase Auth ID tokens
let FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    if (parsed.projectId) FIREBASE_PROJECT_ID = parsed.projectId;
  }
} catch {
  // leave empty if unavailable
}

// Welcome image asset path (served safely from disk, never imported into tsx)
const WELCOME_IMAGE_FILENAME = 'magic_new_year_welcome_1797643370950.jpg';
const WELCOME_IMAGE_DIR = path.resolve(__dirname, 'src', 'assets', 'images');
const WELCOME_IMAGE_PATH = path.resolve(WELCOME_IMAGE_DIR, WELCOME_IMAGE_FILENAME);

// Persistent server-side music storage directory (survives restarts)
const MUSIC_DIR = path.resolve(__dirname, 'data', 'music');
const MUSIC_STATE_PATH = path.resolve(MUSIC_DIR, 'music_state.json');
const MAX_MUSIC_BYTES = 20 * 1024 * 1024; // 20 MB

const ALLOWED_AUDIO_MIME_TO_EXT: Record<string, string> = {
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/webm': '.webm',
};

const EXT_TO_MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
};

export interface StoredMusicTrack {
  id: string;
  name: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  source: 'admin_web' | 'telegram_bot';
  createdAt: string;
}

interface MusicState {
  activeTrackId: string | null;
  version: number;
  updatedAt: string | null;
  tracks: StoredMusicTrack[];
}

function ensureMusicDir(): void {
  fs.mkdirSync(MUSIC_DIR, { recursive: true });
}

function loadMusicState(): MusicState {
  ensureMusicDir();
  try {
    if (fs.existsSync(MUSIC_STATE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(MUSIC_STATE_PATH, 'utf8')) as Partial<MusicState>;
      const tracks = Array.isArray(raw.tracks)
        ? raw.tracks.filter((t) => t && isValidTrackId(t.id) && typeof t.fileName === 'string')
        : [];
      // Verify backing files still exist
      const validTracks = tracks.filter((t) => {
        const p = resolveMusicFile(t.fileName);
        return p !== null && fs.existsSync(p);
      });
      const activeId =
        typeof raw.activeTrackId === 'string' && validTracks.some((t) => t.id === raw.activeTrackId)
          ? raw.activeTrackId
          : null;
      return {
        activeTrackId: activeId,
        version: typeof raw.version === 'number' && raw.version >= 1 ? raw.version : 1,
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
        tracks: validTracks,
      };
    }
  } catch (err) {
    console.error('Failed to read music_state.json:', err);
  }
  return { activeTrackId: null, version: 1, updatedAt: null, tracks: [] };
}

function saveMusicState(state: MusicState): void {
  ensureMusicDir();
  const tmpPath = `${MUSIC_STATE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, MUSIC_STATE_PATH);
}

function isValidTrackId(id: string): boolean {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(id);
}

function resolveMusicFile(fileName: string): string | null {
  const safeBase = path.basename(fileName);
  const resolved = path.resolve(MUSIC_DIR, safeBase);
  if (!resolved.startsWith(MUSIC_DIR + path.sep)) return null;
  return resolved;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeDecodeHeader(raw: string | string[] | undefined, fallback: string): string {
  const str = String(raw || '').trim();
  if (!str) return fallback;
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

function sanitizeTrackName(raw: string, fallback = 'Yangi yil musiqasi'): string {
  const cleaned = raw
    .replace(/\.[^.]+$/, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, 100);
  return cleaned || fallback;
}

function formatTrackResponse(track: StoredMusicTrack) {
  return {
    ...track,
    url: `/api/music/stream/${encodeURIComponent(track.id)}`,
  };
}

function hasValidAudioSignature(buf: Buffer, ext: string): boolean {
  if (buf.length < 12) return false;
  // MP3: ID3 header or MPEG frame sync
  if (ext === '.mp3') {
    const isId3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
    const isSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    return isId3 || isSync;
  }
  // WAV: RIFF....WAVE
  if (ext === '.wav') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WAVE'
    );
  }
  // OGG: OggS
  if (ext === '.ogg') {
    return buf.subarray(0, 4).toString('ascii') === 'OggS';
  }
  // M4A/MP4: ftyp at offset 4
  if (ext === '.m4a') {
    return buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  // AAC ADTS / ADIF
  if (ext === '.aac') {
    const isAdts = buf[0] === 0xff && (buf[1] & 0xf0) === 0xf0;
    const isAdif = buf.subarray(0, 4).toString('ascii') === 'ADIF';
    return isAdts || isAdif;
  }
  // WebM EBML header
  if (ext === '.webm') {
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  return false;
}

function storeNewAudioTrack(params: {
  buffer: Buffer;
  name: string;
  mimeType: string;
  originalFileName?: string;
  source: 'admin_web' | 'telegram_bot';
  activateImmediately?: boolean;
}): { track: StoredMusicTrack; state: MusicState } {
  if (params.buffer.length === 0 || params.buffer.length > MAX_MUSIC_BYTES) {
    throw new Error("Audio fayl hajmi 1 baytdan 20 MB gacha bo'lishi kerak.");
  }

  const normalizedMime = params.mimeType.split(';')[0].trim().toLowerCase();
  const origExt = params.originalFileName ? path.extname(params.originalFileName).toLowerCase() : '';
  const ext =
    ALLOWED_AUDIO_MIME_TO_EXT[normalizedMime] ||
    (origExt && EXT_TO_MIME[origExt] ? origExt : '');

  if (!ext) {
    throw new Error("Faqat MP3, M4A, OGG, WAV, AAC yoki WebM audio fayllarga ruxsat etiladi.");
  }

  if (!hasValidAudioSignature(params.buffer, ext)) {
    throw new Error("Fayl tarkibi haqiqiy audio formatiga mos kelmadi.");
  }

  const id = `trk_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const fileName = `${id}${ext}`;
  const dest = resolveMusicFile(fileName);
  if (!dest) throw new Error("Xavfsiz fayl yo'lini yaratib bo'lmadi.");

  ensureMusicDir();
  fs.writeFileSync(dest, params.buffer);

  const track: StoredMusicTrack = {
    id,
    name: sanitizeTrackName(params.name || params.originalFileName || 'Yangi yil musiqasi'),
    fileName,
    mimeType: EXT_TO_MIME[ext] || normalizedMime || 'audio/mpeg',
    sizeBytes: params.buffer.length,
    source: params.source,
    createdAt: new Date().toISOString(),
  };

  const state = loadMusicState();
  state.tracks.unshift(track);
  if (params.activateImmediately) {
    state.activeTrackId = track.id;
  }
  state.version += 1;
  state.updatedAt = new Date().toISOString();
  saveMusicState(state);

  return { track, state };
}

// ---- Firebase Auth ID Token Verification (Google Public Certs, no firebase-admin required) ----
let cachedCerts: { map: Record<string, string>; expiresAt: number } = {
  map: {},
  expiresAt: 0,
};

async function getGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts.expiresAt > now && Object.keys(cachedCerts.map).length > 0) {
    return cachedCerts.map;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
  );
  if (!res.ok) throw new Error('Failed to fetch Google public certificates');
  const map = (await res.json()) as Record<string, string>;
  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600_000;
  cachedCerts = { map, expiresAt: now + Math.max(60_000, ttlMs) };
  return map;
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseToken | null> {
  if (!FIREBASE_PROJECT_ID) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const certs = await getGoogleSecureTokenCerts();
    const pem = certs[header.kid];
    if (!pem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const signatureValid = verifier.verify(pem, base64UrlDecode(parts[2]));
    if (!signatureValid) return null;

    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string') return null;
    if (!payload.exp || payload.exp <= nowSec) return null;
    if (!payload.iat || payload.iat > nowSec + 300) return null;

    return {
      uid: payload.sub,
      email: payload.email,
      emailVerified: payload.email_verified === true,
    };
  } catch {
    return null;
  }
}

async function requireAdminAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = String(req.headers.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: "Administrator avtorizatsiyasi talab qilinadi." });
    return;
  }
  const verified = await verifyFirebaseIdToken(match[1].trim());
  if (!verified || verified.email !== ADMIN_EMAIL || !verified.emailVerified) {
    res.status(403).json({ error: "Bu bo'lim faqat vakolatli administrator uchun." });
    return;
  }
  next();
}

const BANNED_PATTERNS = [
  /https?:\/\/\S+\.(ru|xyz|top|click)\b/i,
  /\b(casino|stavka|1xbet|porn|sex|scam|crypto\s+giveaway)\b/i,
];

function formatTashkentTime(date: Date): string {
  return new Intl.DateTimeFormat('uz-UZ', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

// Simple in-memory sliding-window rate limiter per IP
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown')
      .split(',')[0]
      .trim();
    const key = `${ip}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({
        error: "Juda ko'p so'rov yuborildi. Birozdan so'ng qayta urinib ko'ring.",
      });
      return;
    }
    bucket.count += 1;
    next();
  };
}

// Deduplication caches for Telegram webhook retries & double-taps
const processedUpdateIds = new Map<number, number>();
const startChatCooldowns = new Map<string, number>();

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (now > v.resetAt) rateBuckets.delete(k);
  }
  for (const [id, ts] of processedUpdateIds.entries()) {
    if (now - ts > 10 * 60_000) processedUpdateIds.delete(id);
  }
  for (const [chatKey, ts] of startChatCooldowns.entries()) {
    if (now - ts > 10_000) startChatCooldowns.delete(chatKey);
  }
}, 60_000).unref();

function isTelegramAdmin(userId?: number): boolean {
  if (!userId) return false;
  const raw = process.env.TELEGRAM_ADMIN_IDS || '';
  const ids = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d+$/.test(s));
  return ids.includes(String(userId));
}

// Cryptographic verification of Telegram WebApp initData (HMAC-SHA256)
function verifyTelegramInitData(initData: string, botToken: string) {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) {
    return null;
  }

  const pairs: string[] = [];
  params.forEach((value, key) => {
    if (key !== 'hash') {
      pairs.push(`${key}=${value}`);
    }
  });
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const a = Buffer.from(computedHash, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  const authDate = Number(params.get('auth_date') || 0);
  if (!authDate || Date.now() / 1000 - authDate > 86_400) {
    return null;
  }

  const userRaw = params.get('user');
  if (!userRaw) return null;

  try {
    const user = JSON.parse(userRaw) as {
      id: number;
      first_name: string;
      last_name?: string;
      username?: string;
      photo_url?: string;
    };
    const startParam = params.get('start_param') || null;
    return { user, authDate, startParam };
  } catch {
    return null;
  }
}

const WELCOME_CAPTION_UZ = [
  '🎄 YANGI YIL MO‘JIZALARI OLAMIGA XUSH KELIBSIZ! ✨',
  '',
  'Assalomu alaykum! 👋',
  '',
  'Bu yerda sizni haqiqiy Yangi yil sehrlari kutmoqda! ❄️',
  '',
  '🎁 O‘zingizga yoki yaqinlaringizga tilak yuboring.',
  '🌟 50 xil sovg‘adan istaganingizni tanlang.',
  '🎅 O‘z tilagingizni yozing va archa ostida paydo bo‘lishini tomosha qiling.',
  '🏆 Reytingda qatnashing va boshqalarning tilaklarini ko‘ring.',
  '',
  '✨ Har bir tilak — yangi bir mo‘jiza!',
  '',
  'Yangi yil kayfiyatini boshlashga tayyormisiz? 🎄',
].join('\n');

async function sendTelegramMessage(chatId: number | string, text: string, replyMarkup?: unknown) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return false;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      }),
    });
    if (!response.ok) {
      console.error('Telegram sendMessage error:', response.status, await response.text());
    }
    return response.ok;
  } catch (err) {
    console.error('Telegram sendMessage failed:', err);
    return false;
  }
}

async function sendTelegramWelcomePhoto(
  chatId: number | string,
  caption: string,
  replyMarkup: unknown,
): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return false;

  try {
    if (
      WELCOME_IMAGE_PATH.startsWith(WELCOME_IMAGE_DIR + path.sep) &&
      fs.existsSync(WELCOME_IMAGE_PATH)
    ) {
      const imgBuffer = fs.readFileSync(WELCOME_IMAGE_PATH);
      const form = new FormData();
      form.append('chat_id', String(chatId));
      form.append('photo', new Blob([imgBuffer], { type: 'image/jpeg' }), 'magic_new_year.jpg');
      form.append('caption', caption);
      form.append('reply_markup', JSON.stringify(replyMarkup));

      const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: 'POST',
        body: form,
      });
      if (response.ok) return true;
      console.error('Telegram sendPhoto multipart failed:', response.status, await response.text());
    }
  } catch (err) {
    console.error('Telegram sendPhoto failed:', err);
  }

  // Fallback to text message if sendPhoto fails so users still receive the Mini App button
  return sendTelegramMessage(chatId, caption, replyMarkup);
}

async function answerCallbackQuery(callbackQueryId: string, text?: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        text: text ? text.slice(0, 190) : undefined,
      }),
    });
  } catch {
    // ignore
  }
}

async function downloadTelegramAudioFile(fileId: string): Promise<{ buffer: Buffer; filePath: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not configured');

  const metaRes = await fetch(
    `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`,
  );
  if (!metaRes.ok) throw new Error(`Telegram getFile failed: ${metaRes.status}`);
  const meta = (await metaRes.json()) as {
    ok?: boolean;
    result?: { file_path?: string; file_size?: number };
  };
  const filePath = meta.result?.file_path;
  if (!meta.ok || !filePath || filePath.includes('..')) {
    throw new Error('Invalid Telegram file_path');
  }
  if (meta.result?.file_size && meta.result.file_size > MAX_MUSIC_BYTES) {
    throw new Error('Audio fayl 20 MB dan katta bo‘lmasligi kerak.');
  }

  const downloadUrl = `https://api.telegram.org/file/bot${token}/${filePath}`;
  const parsedUrl = new URL(downloadUrl);
  if (parsedUrl.hostname !== 'api.telegram.org' || parsedUrl.protocol !== 'https:') {
    throw new Error('Unexpected Telegram file URL');
  }

  const fileRes = await fetch(downloadUrl);
  if (!fileRes.ok) throw new Error(`Telegram file download failed: ${fileRes.status}`);
  const arrBuf = await fileRes.arrayBuffer();
  return { buffer: Buffer.from(arrBuf), filePath };
}

const moderateSchema = z.object({
  text: z.string().trim().min(2).max(800),
});

const verifySchema = z.object({
  initData: z.string().min(10).max(4096),
});

const activateMusicSchema = z.object({
  trackId: z.string().nullable(),
});

async function startServer() {
  ensureMusicDir();
  const app = express();
  app.set('trust proxy', 1);

  // Basic security headers compatible with AI Studio iframe & Telegram WebApp
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Binary upload endpoint BEFORE json body parser (20 MB limit)
  app.post(
    '/api/admin/music/upload',
    rateLimit(15, 60_000),
    requireAdminAuth,
    express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '20mb' }),
    (req, res) => {
      try {
        const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const contentType = String(req.headers['content-type'] || 'audio/mpeg');
        const rawName = safeDecodeHeader(req.headers['x-track-name'], 'Yangi yil musiqasi');
        const rawFile = safeDecodeHeader(req.headers['x-file-name'], 'music.mp3');
        const activate = String(req.headers['x-activate'] || '1') !== '0';

        const { track, state } = storeNewAudioTrack({
          buffer,
          name: rawName,
          mimeType: contentType,
          originalFileName: rawFile,
          source: 'admin_web',
          activateImmediately: activate,
        });

        res.json({
          ok: true,
          track: formatTrackResponse(track),
          activeTrackId: state.activeTrackId,
          version: state.version,
          updatedAt: state.updatedAt,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Musiqani saqlab bo'lmadi.";
        res.status(400).json({ ok: false, error: msg });
      }
    },
  );

  app.use(express.json({ limit: '100kb' }));

  // Serve the text-free Christmas welcome photo
  app.get('/api/bot/welcome-image', (_req, res) => {
    if (
      !WELCOME_IMAGE_PATH.startsWith(WELCOME_IMAGE_DIR + path.sep) ||
      !fs.existsSync(WELCOME_IMAGE_PATH)
    ) {
      res.status(404).json({ error: 'Welcome image not found' });
      return;
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(WELCOME_IMAGE_PATH);
  });

  // Public active music metadata endpoint (lightweight polling/sync)
  app.get('/api/music/active', (_req, res) => {
    const state = loadMusicState();
    const active = state.activeTrackId
      ? state.tracks.find((t) => t.id === state.activeTrackId) || null
      : null;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      activeTrack: active ? formatTrackResponse(active) : null,
      version: state.version,
      updatedAt: state.updatedAt,
      defaultBuiltin: !active,
    });
  });

  // Stream uploaded audio with HTTP Range support & immutable caching
  app.get('/api/music/stream/:trackId', (req, res) => {
    const trackId = String(req.params.trackId || '');
    if (!isValidTrackId(trackId)) {
      res.status(400).json({ error: 'Invalid track id' });
      return;
    }
    const state = loadMusicState();
    const track = state.tracks.find((t) => t.id === trackId);
    if (!track) {
      res.status(404).json({ error: 'Track not found' });
      return;
    }
    const filePath = resolveMusicFile(track.fileName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Audio file missing' });
      return;
    }

    const stat = fs.statSync(filePath);
    const total = stat.size;
    res.setHeader('Content-Type', track.mimeType || 'audio/mpeg');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('ETag', `"${track.id}-${total}"`);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;
        if (start >= 0 && start <= end && end < total) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
          res.setHeader('Content-Length', String(end - start + 1));
          fs.createReadStream(filePath, { start, end }).pipe(res);
          return;
        }
      }
      res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
      return;
    }

    res.setHeader('Content-Length', String(total));
    fs.createReadStream(filePath).pipe(res);
  });

  // Admin: list all uploaded tracks
  app.get('/api/admin/music', requireAdminAuth, (_req, res) => {
    const state = loadMusicState();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      activeTrackId: state.activeTrackId,
      version: state.version,
      updatedAt: state.updatedAt,
      tracks: state.tracks.map(formatTrackResponse),
      telegramAdminsConfigured: Boolean((process.env.TELEGRAM_ADMIN_IDS || '').trim()),
    });
  });

  // Admin: activate a specific uploaded track or null (restore built-in Christmas instrumental)
  app.post('/api/admin/music/activate', requireAdminAuth, (req, res) => {
    const parsed = activateMusicSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Noto'g'ri musiqa identifikatori." });
      return;
    }

    const state = loadMusicState();
    const targetId = parsed.data.trackId;
    if (targetId !== null) {
      if (!isValidTrackId(targetId) || !state.tracks.some((t) => t.id === targetId)) {
        res.status(404).json({ ok: false, error: 'Musiqa topilmadi.' });
        return;
      }
    }

    state.activeTrackId = targetId;
    state.version += 1;
    state.updatedAt = new Date().toISOString();
    saveMusicState(state);

    const activeTrack = targetId ? state.tracks.find((t) => t.id === targetId) || null : null;
    res.json({
      ok: true,
      activeTrack: activeTrack ? formatTrackResponse(activeTrack) : null,
      activeTrackId: state.activeTrackId,
      version: state.version,
      updatedAt: state.updatedAt,
    });
  });

  // Admin: delete an uploaded music track permanently
  app.delete('/api/admin/music/:trackId', requireAdminAuth, (req, res) => {
    const trackId = String(req.params.trackId || '');
    if (!isValidTrackId(trackId)) {
      res.status(400).json({ ok: false, error: "Noto'g'ri track ID." });
      return;
    }

    const state = loadMusicState();
    const idx = state.tracks.findIndex((t) => t.id === trackId);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'Musiqa topilmadi.' });
      return;
    }

    const [removed] = state.tracks.splice(idx, 1);
    const filePath = resolveMusicFile(removed.fileName);
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch (err) {
        console.warn('Could not remove audio file:', err);
      }
    }

    if (state.activeTrackId === trackId) {
      state.activeTrackId = null;
    }
    state.version += 1;
    state.updatedAt = new Date().toISOString();
    saveMusicState(state);

    res.json({
      ok: true,
      activeTrackId: state.activeTrackId,
      version: state.version,
      updatedAt: state.updatedAt,
    });
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    const state = loadMusicState();
    res.json({
      ok: true,
      service: '00:00 — Magic New Year',
      serverTimeIso: new Date().toISOString(),
      tashkentTime: formatTashkentTime(new Date()),
      telegramBotConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      telegramAdminsConfigured: Boolean((process.env.TELEGRAM_ADMIN_IDS || '').trim()),
      botUsername: process.env.TELEGRAM_BOT_USERNAME || null,
      activeMusicVersion: state.version,
      musicTracksCount: state.tracks.length,
    });
  });

  // Authoritative server time synchronized to Asia/Tashkent (UTC+5)
  app.get('/api/time', (_req, res) => {
    const now = new Date();
    const revealAtMs = Date.parse(DEFAULT_REVEAL_AT_ISO);
    const futureLetterUnlockAtMs = Date.parse(DEFAULT_FUTURE_LETTER_UNLOCK_ISO);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      serverNowMs: now.getTime(),
      serverNowIso: now.toISOString(),
      revealAtMs,
      revealAtIso: DEFAULT_REVEAL_AT_ISO,
      futureLetterUnlockAtMs,
      futureLetterUnlockAtIso: DEFAULT_FUTURE_LETTER_UNLOCK_ISO,
      timezone: 'Asia/Tashkent',
      tashkentFormatted: formatTashkentTime(now),
      isRevealed: now.getTime() >= revealAtMs,
      remainingMs: Math.max(0, revealAtMs - now.getTime()),
      botUsername: process.env.TELEGRAM_BOT_USERNAME || null,
    });
  });

  // Basic server-side spam & content moderation for wishes
  app.post('/api/wishes/moderate', rateLimit(20, 60_000), (req, res) => {
    const parsed = moderateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        allowed: false,
        error: "Tilak matni 2 dan 800 tagacha belgidan iborat bo'lishi kerak.",
      });
      return;
    }

    const text = parsed.data.text;
    const repeatedChar = /(.)\1{12,}/.test(text);
    const matchesBanned = BANNED_PATTERNS.some((p) => p.test(text));
    if (repeatedChar || matchesBanned) {
      res.status(400).json({
        allowed: false,
        error: "Tilakda ruxsat etilmagan so'zlar yoki spam belgilar aniqlandi.",
      });
      return;
    }

    res.json({ allowed: true });
  });

  // Telegram WebApp initData cryptographic verification
  app.post('/api/telegram/verify', rateLimit(30, 60_000), (req, res) => {
    const parsed = verifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Noto'g'ri Telegram ma'lumotlari." });
      return;
    }

    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) {
      res.status(503).json({
        ok: false,
        configured: false,
        error: "TELEGRAM_BOT_TOKEN sozlanmagan.",
      });
      return;
    }

    const verified = verifyTelegramInitData(parsed.data.initData, botToken);
    if (!verified) {
      res.status(401).json({
        ok: false,
        configured: true,
        error: "Telegram imzosi tasdiqlanmadi.",
      });
      return;
    }

    res.json({
      ok: true,
      configured: true,
      user: {
        telegramId: String(verified.user.id),
        firstName: verified.user.first_name || '',
        lastName: verified.user.last_name || '',
        username: verified.user.username || '',
        photoUrl: verified.user.photo_url || '',
      },
      startParam: verified.startParam,
    });
  });

  // Telegram Bot Webhook handler (/start welcome photo, referral deep links & admin audio uploads)
  app.post('/api/telegram/webhook', rateLimit(120, 60_000), async (req, res) => {
    const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (expectedSecret) {
      const provided = String(req.headers['x-telegram-bot-api-secret-token'] || '');
      const a = Buffer.from(provided);
      const b = Buffer.from(expectedSecret);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ ok: false });
        return;
      }
    }

    const update = req.body as {
      update_id?: number;
      callback_query?: {
        id: string;
        from?: { id: number };
        message?: { chat?: { id: number } };
        data?: string;
      };
      message?: {
        chat?: { id: number };
        from?: { id: number; first_name?: string; username?: string };
        text?: string;
        caption?: string;
        audio?: {
          file_id: string;
          file_name?: string;
          mime_type?: string;
          title?: string;
          performer?: string;
          file_size?: number;
        };
        document?: {
          file_id: string;
          file_name?: string;
          mime_type?: string;
          file_size?: number;
        };
      };
    };

    // Deduplicate webhook retries by update_id
    if (typeof update?.update_id === 'number') {
      if (processedUpdateIds.has(update.update_id)) {
        res.json({ ok: true, duplicate: true });
        return;
      }
      processedUpdateIds.set(update.update_id, Date.now());
    }

    // Handle Telegram inline admin buttons for music management
    if (update?.callback_query) {
      const cq = update.callback_query;
      const chatId = cq.message?.chat?.id;
      const data = cq.data || '';
      if (!isTelegramAdmin(cq.from?.id)) {
        await answerCallbackQuery(cq.id, "Bu tugma faqat administratorlar uchun.");
        res.json({ ok: true });
        return;
      }

      if (data.startsWith('music_activate:')) {
        const trackId = data.slice('music_activate:'.length);
        const state = loadMusicState();
        const track = state.tracks.find((t) => t.id === trackId);
        if (track) {
          state.activeTrackId = track.id;
          state.version += 1;
          state.updatedAt = new Date().toISOString();
          saveMusicState(state);
          await answerCallbackQuery(cq.id, '✅ Musiqa faollashtirildi!');
          if (chatId) {
            await sendTelegramMessage(
              chatId,
              `✅ <b>Faol musiqa yangilandi!</b>\n🎵 <b>${escapeHtml(track.name)}</b>\n\nBarcha foydalanuvchilar Mini App ichida ushbu musiqani eshitishadi.`,
            );
          }
        } else {
          await answerCallbackQuery(cq.id, 'Musiqa topilmadi.');
        }
      } else if (data === 'music_stop') {
        const state = loadMusicState();
        state.activeTrackId = null;
        state.version += 1;
        state.updatedAt = new Date().toISOString();
        saveMusicState(state);
        await answerCallbackQuery(cq.id, "Standart Yangi yil musiqasiga o'tildi.");
        if (chatId) {
          await sendTelegramMessage(
            chatId,
            "🎵 Maxsus musiqa to‘xtatildi. Mini App standart Yangi yil instrumental musiqasiga qaytdi.",
          );
        }
      } else if (data.startsWith('music_delete:')) {
        const trackId = data.slice('music_delete:'.length);
        const state = loadMusicState();
        const idx = state.tracks.findIndex((t) => t.id === trackId);
        if (idx !== -1) {
          const [removed] = state.tracks.splice(idx, 1);
          const fp = resolveMusicFile(removed.fileName);
          if (fp && fs.existsSync(fp)) fs.unlinkSync(fp);
          if (state.activeTrackId === trackId) state.activeTrackId = null;
          state.version += 1;
          state.updatedAt = new Date().toISOString();
          saveMusicState(state);
          await answerCallbackQuery(cq.id, "🗑 Musiqa o'chirildi.");
          if (chatId) {
            await sendTelegramMessage(chatId, `🗑 <b>${escapeHtml(removed.name)}</b> kutubxonadan o‘chirildi.`);
          }
        } else {
          await answerCallbackQuery(cq.id, 'Musiqa topilmadi.');
        }
      } else {
        await answerCallbackQuery(cq.id);
      }

      res.json({ ok: true });
      return;
    }

    const msg = update?.message;
    if (!msg?.chat?.id) {
      res.json({ ok: true });
      return;
    }

    // 1. Handle direct MP3/audio uploads from authorized Telegram admins
    const audioCandidate =
      msg.audio ||
      (msg.document && (msg.document.mime_type?.startsWith('audio/') || /\.(mp3|m4a|ogg|wav|aac)$/i.test(msg.document.file_name || ''))
        ? msg.document
        : undefined);

    if (audioCandidate) {
      if (!isTelegramAdmin(msg.from?.id)) {
        await sendTelegramMessage(
          msg.chat.id,
          "⛔ Kechirasiz, fon musiqasini yuklash faqat vakolatli administratorlar uchun.",
        );
        res.json({ ok: true });
        return;
      }

      try {
        const { buffer, filePath } = await downloadTelegramAudioFile(audioCandidate.file_id);
        const titleFromMeta = msg.audio
          ? [msg.audio.performer, msg.audio.title].filter(Boolean).join(' — ')
          : '';
        const displayName =
          msg.caption?.trim() || titleFromMeta || audioCandidate.file_name || path.basename(filePath);
        const mime = audioCandidate.mime_type || EXT_TO_MIME[path.extname(filePath).toLowerCase()] || 'audio/mpeg';

        const { track } = storeNewAudioTrack({
          buffer,
          name: displayName,
          mimeType: mime,
          originalFileName: audioCandidate.file_name || path.basename(filePath),
          source: 'telegram_bot',
          activateImmediately: true,
        });

        await sendTelegramMessage(
          msg.chat.id,
          [
            '✅ <b>Yangi fon musiqasi saqlandi va faollashtirildi!</b>',
            `🎵 Nomi: <b>${escapeHtml(track.name)}</b>`,
            `📦 Hajmi: ${(track.sizeBytes / (1024 * 1024)).toFixed(2)} MB`,
            '',
            'Mini App foydalanuvchilari ushbu musiqani avtomatik ravishda eshitishadi.',
          ].join('\n'),
          {
            inline_keyboard: [
              [
                { text: '⏹ Standartga qaytarish', callback_data: 'music_stop' },
                { text: '🗑 O‘chirish', callback_data: `music_delete:${track.id}` },
              ],
            ],
          },
        );
      } catch (err) {
        const msgErr = err instanceof Error ? err.message : 'Xatolik yuz berdi.';
        await sendTelegramMessage(msg.chat.id, `⚠️ Musiqani yuklab bo‘lmadi: ${msgErr}`);
      }

      res.json({ ok: true });
      return;
    }

    const rawText = (msg.text || '').trim();
    if (!rawText) {
      res.json({ ok: true });
      return;
    }

    // 2. Admin /music status command in Telegram
    if (rawText === '/music' || rawText.startsWith('/music@')) {
      if (!isTelegramAdmin(msg.from?.id)) {
        res.json({ ok: true });
        return;
      }
      const state = loadMusicState();
      const active = state.activeTrackId
        ? state.tracks.find((t) => t.id === state.activeTrackId) || null
        : null;
      await sendTelegramMessage(
        msg.chat.id,
        [
          '🎵 <b>MUSIQA BOSHQARUVI</b>',
          '',
          `Faol musiqa: <b>${escapeHtml(active ? active.name : 'Standart Yangi yil instrumental')}</b>`,
          `Saqlangan treklar soni: <b>${state.tracks.length}</b>`,
          '',
          'Yangi musiqa yuklash uchun MP3 / audio faylni shu botga yuboring.',
        ].join('\n'),
        {
          inline_keyboard: active
            ? [[{ text: '⏹ Standartga qaytarish', callback_data: 'music_stop' }]]
            : [],
        },
      );
      res.json({ ok: true });
      return;
    }

    // 3. /start command — single photorealistic photo + exact Uzbek welcome + Mini App button
    if (rawText.startsWith('/start')) {
      const chatKey = String(msg.chat.id);
      const lastSent = startChatCooldowns.get(chatKey) || 0;
      if (Date.now() - lastSent < 3000) {
        res.json({ ok: true, throttled: true });
        return;
      }
      startChatCooldowns.set(chatKey, Date.now());

      const parts = rawText.split(/\s+/);
      const startParam = parts[1] && /^[a-zA-Z0-9_\-]{3,64}$/.test(parts[1]) ? parts[1] : '';
      const baseUrl = (process.env.APP_URL || '').replace(/\/$/, '');
      const appUrl = startParam
        ? `${baseUrl}/?ref=${encodeURIComponent(startParam)}`
        : baseUrl || 'https://t.me';

      const replyMarkup = {
        inline_keyboard: [
          [
            {
              text: '🎄 YANGI YIL MO‘JIZASIGA KIRISH',
              web_app: { url: appUrl },
            },
          ],
        ],
      };

      await sendTelegramWelcomePhoto(msg.chat.id, WELCOME_CAPTION_UZ, replyMarkup);
    }

    res.json({ ok: true });
  });

  // Frontend Vite middleware in dev, static build in production
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`00:00 — Magic New Year server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
