import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import {
  addAuditLog,
  claimTelegramUpdateId,
  deleteMusicTrackRecord,
  deleteTreeGiftRecord,
  deleteWishAndAdjustCounters,
  getDb,
  getStorageStatus,
  initDb,
  insertMusicTrack,
  loadMusicBinary,
  renameMusicTrack,
  ROOT_DIR,
  saveDailyProgressRecord,
  saveFutureLetterRecord,
  saveReferralRecord,
  saveReport,
  saveSettingsRecord,
  saveTreeGift,
  saveUser,
  saveWishAndCounters,
  updateReportStatus,
  upsertTelegramUser,
  type DbMusicTrack,
  type DbTreeGift,
  type DbUser,
} from './server/db.ts';
import {
  answerCallbackQuery,
  bootstrapTelegramBot,
  buildMainMenuKeyboard,
  buildPersonalWishInvitationHtml,
  buildPersonalWishInvitationText,
  buildPersonalWishLink,
  downloadTelegramAudioFile,
  escapeHtml,
  getBotStatus,
  getBotToken,
  getPublicAppUrl,
  getResolvedBotUsername,
  isTelegramAdmin,
  isWebhookModeActive,
  refreshWebhookStatus,
  registerTelegramWebhook,
  sendTelegramMessage,
  sendTelegramWelcomePhoto,
  verifyTelegramInitData,
  WELCOME_CAPTION_UZ,
  WELCOME_IMAGE_DIR,
  WELCOME_IMAGE_PATH,
} from './server/telegram.ts';
import { computeNonOverlappingGiftPosition, getGiftById } from './src/data/giftsCatalog.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Ephemeral fallback signing key when SESSION_SECRET isn't configured
const SESSION_SIGNING_KEY =
  (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7 days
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

function isValidTrackId(id: string): boolean {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(id);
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
    .replace(/\.(mp3|m4a|ogg|wav|aac|webm)$/i, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, 100);
  return cleaned || fallback;
}

// Validate external audio URL safely (block javascript:, data:, loopback & private IP ranges)
function validateExternalAudioUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000) {
    return { ok: false, error: "Audio URL noto'g'ri." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Haqiqiy HTTPS audio havola kiriting." };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Faqat https:// yoki http:// havolalarga ruxsat etiladi.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return { ok: false, error: 'Ichki yoki mahalliy havolalarga ruxsat etilmaydi.' };
  }
  return { ok: true, url: parsed.toString() };
}

function formatTrackResponse(track: DbMusicTrack) {
  return {
    id: track.id,
    name: track.name,
    fileName: track.fileName,
    mimeType: track.mimeType,
    sizeBytes: track.sizeBytes,
    source: track.source,
    sourceType: track.sourceType,
    url:
      track.sourceType === 'url' && track.audioUrl
        ? track.audioUrl
        : `/api/music/stream/${encodeURIComponent(track.id)}`,
    audioUrl: track.sourceType === 'url' ? track.audioUrl || null : null,
    createdAt: track.createdAt,
  };
}

function hasValidAudioSignature(buf: Buffer, ext: string): boolean {
  if (buf.length < 12) return false;
  if (ext === '.mp3') {
    const isId3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
    const isSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    return isId3 || isSync;
  }
  if (ext === '.wav') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WAVE'
    );
  }
  if (ext === '.ogg') {
    return buf.subarray(0, 4).toString('ascii') === 'OggS';
  }
  if (ext === '.m4a') {
    return buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (ext === '.aac') {
    const isAdts = buf[0] === 0xff && (buf[1] & 0xf0) === 0xf0;
    const isAdif = buf.subarray(0, 4).toString('ascii') === 'ADIF';
    return isAdts || isAdif;
  }
  if (ext === '.webm') {
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  return false;
}

async function storeNewUploadedTrack(params: {
  buffer: Buffer;
  name: string;
  mimeType: string;
  originalFileName?: string;
  source: 'admin_web' | 'telegram_bot';
  activateImmediately?: boolean;
}): Promise<{ track: DbMusicTrack; activeTrackId: string | null; version: number; updatedAt: string }> {
  if (params.buffer.length === 0 || params.buffer.length > MAX_MUSIC_BYTES) {
    throw new Error("Audio fayl hajmi 1 baytdan 20 MB gacha bo'lishi kerak.");
  }

  const normalizedMime = params.mimeType.split(';')[0].trim().toLowerCase();
  const origExt = params.originalFileName ? path.extname(params.originalFileName).toLowerCase() : '';
  const ext =
    ALLOWED_AUDIO_MIME_TO_EXT[normalizedMime] ||
    (origExt && EXT_TO_MIME[origExt] ? origExt : '');

  if (!ext) {
    throw new Error('Faqat MP3, M4A, OGG, WAV, AAC yoki WebM audio fayllarga ruxsat etiladi.');
  }

  if (!hasValidAudioSignature(params.buffer, ext)) {
    throw new Error('Fayl tarkibi haqiqiy audio formatiga mos kelmadi.');
  }

  const id = `trk_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const fileName = `${id}${ext}`;
  const now = new Date().toISOString();

  const track: DbMusicTrack = {
    id,
    name: sanitizeTrackName(params.name || params.originalFileName || 'Yangi yil musiqasi'),
    fileName,
    mimeType: EXT_TO_MIME[ext] || normalizedMime || 'audio/mpeg',
    sizeBytes: params.buffer.length,
    source: params.source,
    sourceType: 'upload',
    audioUrl: null,
    createdAt: now,
  };

  await insertMusicTrack(track, params.buffer);

  const db = getDb();
  const nextSettings = {
    ...db.settings,
    activeMusicId: params.activateImmediately ? track.id : db.settings.activeMusicId,
    musicVersion: db.settings.musicVersion + 1,
    updatedAt: now,
  };
  await saveSettingsRecord(nextSettings);

  return {
    track,
    activeTrackId: nextSettings.activeMusicId,
    version: nextSettings.musicVersion,
    updatedAt: nextSettings.updatedAt,
  };
}

function getActiveMusicPayload() {
  const db = getDb();
  const active = db.settings.activeMusicId
    ? db.musicTracks.find((t) => t.id === db.settings.activeMusicId) || null
    : null;
  return {
    activeTrack: active ? formatTrackResponse(active) : null,
    activeTrackId: active?.id || null,
    tracks: db.musicTracks.map(formatTrackResponse),
    version: db.settings.musicVersion,
    updatedAt: db.settings.updatedAt,
    defaultBuiltin: !active,
  };
}

// ---- Signed Bearer Session Tokens (Telegram-Only Authentication) ----
interface SessionPayload {
  uid: string;
  telegramId: string;
  iat: number;
  exp: number;
}

function createSessionToken(uid: string, telegramId: string): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    uid,
    telegramId,
    iat: now,
    exp: now + SESSION_TTL_SEC,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.uid || !payload.telegramId || !payload.exp) return null;
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  tgUser?: DbUser;
  tgIsAdmin?: boolean;
}

function readBearerUser(req: Request): { user: DbUser; isAdmin: boolean } | null {
  const authHeader = String(req.headers.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const payload = verifySessionToken(match[1].trim());
  if (!payload) return null;
  const db = getDb();
  const user = db.users[payload.uid];
  if (!user || user.telegramId !== payload.telegramId) return null;
  return { user, isAdmin: isTelegramAdmin(user.telegramId) };
}

function requireTelegramAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const session = readBearerUser(req);
  if (!session) {
    res.status(401).json({ error: 'Iltimos, Telegram hisobingiz orqali tizimga kiring.' });
    return;
  }
  req.tgUser = session.user;
  req.tgIsAdmin = session.isAdmin;
  next();
}

function requireTelegramAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const session = readBearerUser(req);
  if (!session) {
    res.status(401).json({ error: 'Telegram orqali administrator kirishi talab qilinadi.' });
    return;
  }
  if (!session.isAdmin) {
    res.status(403).json({ error: "Bu bo'lim faqat vakolatli Telegram administrator uchun." });
    return;
  }
  req.tgUser = session.user;
  req.tgIsAdmin = true;
  next();
}

function serializePublicUser(u: DbUser) {
  return {
    uid: u.uid,
    telegramId: u.telegramId,
    username: u.username,
    firstName: u.firstName,
    lastName: u.lastName,
    displayName: u.displayName,
    photoUrl: u.photoUrl,
    referralCode: u.referralCode,
    isBlocked: u.isBlocked,
    receivedCount: u.receivedCount,
    sentCount: u.sentCount,
    referralCount: u.referralCount,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

// ---- Real-Time Server-Sent Events (SSE) Broadcasting ----
const sseClients = new Set<Response>();
function broadcastEvent(event: string, data: unknown) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function getSortedTreeGifts(): DbTreeGift[] {
  const db = getDb();
  return Object.values(db.treeGifts)
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .slice(0, 120);
}

const BANNED_PATTERNS = [
  /https?:\/\/\S+\.(ru|xyz|top|click)\b/i,
  /\b(casino|stavka|1xbet|porn|sex|scam|crypto\s+giveaway)\b/i,
];

function isTextClean(text: string): { allowed: boolean; error?: string } {
  const repeatedChar = /(.)\1{12,}/.test(text);
  const matchesBanned = BANNED_PATTERNS.some((p) => p.test(text));
  if (repeatedChar || matchesBanned) {
    return {
      allowed: false,
      error: "Xabarda ruxsat etilmagan so'zlar yoki spam belgilar aniqlandi.",
    };
  }
  return { allowed: true };
}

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

async function recordReferralSafe(inviterCodeOrUid: string, invitedUid: string): Promise<void> {
  const db = getDb();
  const clean = inviterCodeOrUid.trim();
  if (!clean || clean === invitedUid) return;
  const inviter =
    db.users[clean] ||
    Object.values(db.users).find(
      (u) => !u.isBlocked && (u.referralCode === clean || u.telegramId === clean),
    );
  if (!inviter || inviter.uid === invitedUid) return;
  const refId = `${inviter.uid}__${invitedUid}`;
  if (db.referrals[refId]) return;
  try {
    await saveReferralRecord(
      {
        id: refId,
        inviterId: inviter.uid,
        invitedUserId: invitedUid,
        createdAt: new Date().toISOString(),
      },
      inviter,
    );
  } catch (err) {
    console.error('[DB] Failed to save referral:', err instanceof Error ? err.message : err);
  }
}

// Rate limiter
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

// Deduplicate only exact Telegram retry update_ids (NEVER swallow intentional repeated /start!)
const processedUpdateIds = new Map<number, number>();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (now > v.resetAt) rateBuckets.delete(k);
  }
  for (const [id, ts] of processedUpdateIds.entries()) {
    if (now - ts > 10 * 60_000) processedUpdateIds.delete(id);
  }
}, 60_000).unref();

async function sendPersonalWishShareMessage(
  chatId: number | string,
  user: DbUser,
  appBaseUrl: string,
): Promise<void> {
  const personalLink = buildPersonalWishLink(user.referralCode, appBaseUrl);
  const invitationHtml = buildPersonalWishInvitationHtml(personalLink);
  const invitationPlain = buildPersonalWishInvitationText(personalLink);
  const tgShareUrl = `https://t.me/share/url?url=${encodeURIComponent(personalLink)}&text=${encodeURIComponent(invitationPlain)}`;

  await sendTelegramMessage(
    chatId,
    invitationHtml,
    {
      inline_keyboard: [
        [{ text: '📤 Do‘stlarga ulashish', url: tgShareUrl }],
        [
          {
            text: '🎄 Tilaklarimni ko‘rish',
            web_app: { url: appBaseUrl ? `${appBaseUrl}/?open=wishes` : 'https://t.me' },
          },
          {
            text: '⏳ Hisoblagich',
            web_app: { url: appBaseUrl ? `${appBaseUrl}/?open=countdown` : 'https://t.me' },
          },
        ],
      ],
    },
    { disableWebPagePreview: true },
  );
}

// Shared Telegram Update Handler (used identically by BOTH Webhook AND Polling!)
async function handleTelegramUpdate(update: Record<string, unknown>): Promise<void> {
  const updateId = typeof update?.update_id === 'number' ? update.update_id : undefined;
  if (updateId !== undefined) {
    if (processedUpdateIds.has(updateId)) return;
    processedUpdateIds.set(updateId, Date.now());
    const claimed = await claimTelegramUpdateId(updateId);
    if (!claimed) return;
  }

  // Handle inline buttons — ALWAYS answer callback_query so Telegram never hangs!
  if (update?.callback_query && typeof update.callback_query === 'object') {
    const cq = update.callback_query as {
      id: string;
      from?: { id: number; first_name?: string; last_name?: string; username?: string };
      message?: { chat?: { id: number } };
      data?: string;
    };
    const chatId = cq.message?.chat?.id;
    const data = cq.data || '';

    try {
      if (data === 'share_my_link') {
        await answerCallbackQuery(cq.id, 'Shaxsiy havolangiz tayyor!');
        if (chatId && cq.from?.id) {
          const { user } = await upsertTelegramUser({
            telegramId: cq.from.id,
            firstName: cq.from.first_name,
            lastName: cq.from.last_name,
            username: cq.from.username,
          });
          await sendPersonalWishShareMessage(chatId, user, getPublicAppUrl());
        }
        return;
      }

      if (!isTelegramAdmin(cq.from?.id)) {
        await answerCallbackQuery(cq.id, 'Bu tugma faqat administratorlar uchun.');
        return;
      }

      const db = getDb();
      if (data.startsWith('music_activate:')) {
        const trackId = data.slice('music_activate:'.length);
        const track = db.musicTracks.find((t) => t.id === trackId);
        if (track) {
          await saveSettingsRecord({
            ...db.settings,
            activeMusicId: track.id,
            musicVersion: db.settings.musicVersion + 1,
            updatedAt: new Date().toISOString(),
          });
          broadcastEvent('music', getActiveMusicPayload());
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
        await saveSettingsRecord({
          ...db.settings,
          activeMusicId: null,
          musicVersion: db.settings.musicVersion + 1,
          updatedAt: new Date().toISOString(),
        });
        broadcastEvent('music', getActiveMusicPayload());
        await answerCallbackQuery(cq.id, "Standart Yangi yil musiqasiga o'tildi.");
        if (chatId) {
          await sendTelegramMessage(
            chatId,
            '🎵 Maxsus musiqa to‘xtatildi. Mini App standart Yangi yil instrumental musiqasiga qaytdi.',
          );
        }
      } else if (data.startsWith('music_delete:')) {
        const trackId = data.slice('music_delete:'.length);
        const removed = await deleteMusicTrackRecord(trackId);
        if (removed) {
          await saveSettingsRecord({
            ...db.settings,
            activeMusicId: db.settings.activeMusicId === trackId ? null : db.settings.activeMusicId,
            musicVersion: db.settings.musicVersion + 1,
            updatedAt: new Date().toISOString(),
          });
          broadcastEvent('music', getActiveMusicPayload());
          await answerCallbackQuery(cq.id, "🗑 Musiqa o'chirildi.");
          if (chatId) {
            await sendTelegramMessage(
              chatId,
              `🗑 <b>${escapeHtml(removed.name)}</b> kutubxonadan o‘chirildi.`,
            );
          }
        } else {
          await answerCallbackQuery(cq.id, 'Musiqa topilmadi.');
        }
      } else {
        await answerCallbackQuery(cq.id);
      }
    } catch (err) {
      console.error('[TG] callback_query error:', err instanceof Error ? err.message : err);
      await answerCallbackQuery(cq.id, 'Xatolik yuz berdi. Qayta urinib ko‘ring.');
    }
    return;
  }

  const msg = update?.message as
    | {
        chat?: { id: number; type?: string };
        from?: { id: number; first_name?: string; last_name?: string; username?: string };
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
      }
    | undefined;

  if (!msg?.chat?.id) return;

  // Automatically register/update Telegram user on ANY private interaction via Bot API
  let registeredUser: DbUser | null = null;
  if (msg.from?.id) {
    try {
      const { user } = await upsertTelegramUser({
        telegramId: msg.from.id,
        firstName: msg.from.first_name,
        lastName: msg.from.last_name,
        username: msg.from.username,
      });
      registeredUser = user;
    } catch (err) {
      console.error('[DB] Failed to auto-register Telegram user:', err instanceof Error ? err.message : err);
    }
  }

  // 1. Admin audio/MP3 upload directly through Telegram Bot chat
  const audioCandidate =
    msg.audio ||
    (msg.document &&
    (msg.document.mime_type?.startsWith('audio/') ||
      /\.(mp3|m4a|ogg|wav|aac|webm)$/i.test(msg.document.file_name || ''))
      ? msg.document
      : undefined);

  if (audioCandidate) {
    if (!isTelegramAdmin(msg.from?.id)) {
      await sendTelegramMessage(
        msg.chat.id,
        '⛔ Kechirasiz, fon musiqasini yuklash faqat vakolatli administratorlar uchun.',
      );
      return;
    }

    try {
      const { buffer, filePath } = await downloadTelegramAudioFile(
        audioCandidate.file_id,
        MAX_MUSIC_BYTES,
      );
      const titleFromMeta = msg.audio
        ? [msg.audio.performer, msg.audio.title].filter(Boolean).join(' — ')
        : '';
      const displayName =
        msg.caption?.trim() || titleFromMeta || audioCandidate.file_name || path.basename(filePath);
      const mime =
        audioCandidate.mime_type || EXT_TO_MIME[path.extname(filePath).toLowerCase()] || 'audio/mpeg';

      const { track } = await storeNewUploadedTrack({
        buffer,
        name: displayName,
        mimeType: mime,
        originalFileName: audioCandidate.file_name || path.basename(filePath),
        source: 'telegram_bot',
        activateImmediately: true,
      });
      broadcastEvent('music', getActiveMusicPayload());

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
      await sendTelegramMessage(msg.chat.id, `⚠️ Musiqani yuklab bo‘lmadi: ${escapeHtml(msgErr)}`);
    }
    return;
  }

  const rawText = (msg.text || '').trim();
  if (!rawText) return;

  const cmdToken = rawText.split(/\s+/)[0].toLowerCase().split('@')[0];
  const appBaseUrl = getPublicAppUrl();

  // 2. /music admin command
  if (cmdToken === '/music') {
    if (!isTelegramAdmin(msg.from?.id)) {
      await sendTelegramMessage(
        msg.chat.id,
        '⛔ Bu buyruq faqat vakolatli administratorlar uchun.',
      );
      return;
    }
    const db = getDb();
    const active = db.settings.activeMusicId
      ? db.musicTracks.find((t) => t.id === db.settings.activeMusicId) || null
      : null;
    await sendTelegramMessage(
      msg.chat.id,
      [
        '🎵 <b>MUSIQA BOSHQARUVI</b>',
        '',
        `Faol musiqa: <b>${escapeHtml(active ? active.name : 'Standart Yangi yil instrumental')}</b>`,
        `Saqlangan treklar soni: <b>${db.musicTracks.length}</b>`,
        '',
        'Yangi musiqa yuklash uchun MP3 / audio faylni shu botga yuboring.',
      ].join('\n'),
      {
        inline_keyboard: active
          ? [[{ text: '⏹ Standartga qaytarish', callback_data: 'music_stop' }]]
          : [],
      },
    );
    return;
  }

  // 3. /start — ALWAYS responds immediately with photorealistic photo + exact Uzbek welcome + FULL main menu!
  if (cmdToken === '/start') {
    const parts = rawText.split(/\s+/);
    const startParam = parts[1] && /^[a-zA-Z0-9_\-]{3,64}$/.test(parts[1]) ? parts[1] : '';
    let inviterName: string | undefined;
    if (startParam && registeredUser) {
      await recordReferralSafe(startParam, registeredUser.uid);
      const db = getDb();
      const inviter = Object.values(db.users).find(
        (u) =>
          !u.isBlocked &&
          u.uid !== registeredUser!.uid &&
          (u.referralCode === startParam || u.uid === startParam || u.telegramId === startParam),
      );
      if (inviter) inviterName = inviter.displayName;
    }

    const menu = buildMainMenuKeyboard(appBaseUrl, startParam || undefined, inviterName);
    await sendTelegramWelcomePhoto(msg.chat.id, WELCOME_CAPTION_UZ, menu);
    return;
  }

  // 3b. /share or /link — Send user's exact Uzbek personal wish-sharing invitation with clickable link
  if (cmdToken === '/share' || cmdToken === '/link') {
    if (registeredUser) {
      await sendPersonalWishShareMessage(msg.chat.id, registeredUser, appBaseUrl);
    } else {
      await sendTelegramMessage(
        msg.chat.id,
        'Shaxsiy havolangizni olish uchun /start buyrug‘ini bosing.',
      );
    }
    return;
  }

  // 4. Quick commands in private chat
  if (cmdToken === '/menu' || cmdToken === '/help') {
    const menu = buildMainMenuKeyboard(appBaseUrl);
    await sendTelegramMessage(
      msg.chat.id,
      '🎄 <b>Asosiy menyu</b>\nQuyidagi tugmalardan birini tanlang:',
      menu,
    );
    return;
  }

  if (cmdToken === '/gifts') {
    await sendTelegramMessage(
      msg.chat.id,
      '🎁 <b>50 xil 3D sovg‘alar do‘koni</b>\nIstalgan sovg‘ani tanlang va archa ostiga yuboring!',
      {
        inline_keyboard: [
          [
            {
              text: '🎁 Sovg‘alar do‘konini ochish',
              web_app: { url: appBaseUrl ? `${appBaseUrl}/?open=gifts` : 'https://t.me' },
            },
          ],
        ],
      },
    );
    return;
  }

  if (cmdToken === '/wishes') {
    const db = getDb();
    const isRevealed = Date.now() >= Date.parse(db.settings.revealAt);
    const receivedCount = registeredUser ? registeredUser.receivedCount : 0;
    const text = isRevealed
      ? `🎄 <b>Tilaklarim</b>\nYangi yil muborak! Sizga jami <b>${receivedCount} ta</b> tilak kelgan. Ularni o‘qish uchun quyidagi tugmani bosing:`
      : `🎄 <b>Tilaklarim</b>\nTilaklaringiz Yangi yil kirib kelganda ochiladi! 🎄\n\nHozircha sizga kelgan tilaklar soni: <b>${receivedCount} ta</b>`;
    await sendTelegramMessage(msg.chat.id, text, {
      inline_keyboard: [
        [
          {
            text: '🎄 Tilaklarimni ochish',
            web_app: { url: appBaseUrl ? `${appBaseUrl}/?open=wishes` : 'https://t.me' },
          },
        ],
        [{ text: '🔗 Shaxsiy havolam', callback_data: 'share_my_link' }],
      ],
    });
    return;
  }

  if (cmdToken === '/top') {
    const db = getDb();
    const top = Object.values(db.users)
      .filter((u) => !u.isBlocked)
      .sort((a, b) => b.receivedCount - a.receivedCount)
      .slice(0, 10);
    const lines =
      top.length === 0
        ? ['Hozircha reyting bo‘sh. Birinchi bo‘lib tilak yuboring!']
        : top.map(
            (u, i) =>
              `${i + 1}. <b>${escapeHtml(u.displayName)}</b> — ${u.receivedCount} ta tilak`,
          );
    await sendTelegramMessage(
      msg.chat.id,
      ['🏆 <b>ENG FAOL ISHTIROKCHILAR</b>', '', ...lines].join('\n'),
      {
        inline_keyboard: [
          [
            {
              text: '🏆 To‘liq reyting',
              web_app: { url: appBaseUrl ? `${appBaseUrl}/?open=leaderboard` : 'https://t.me' },
            },
          ],
        ],
      },
    );
    return;
  }

  if (msg.chat.type === 'private') {
    await sendTelegramMessage(
      msg.chat.id,
      '🎄 Buyruqni tushunmadim. Quyidagi menyu orqali <b>00:00 — Magic New Year</b> olamiga kiring:',
      buildMainMenuKeyboard(appBaseUrl),
    );
  }
}

// Validation schemas
const authSchema = z.object({ initData: z.string().min(10).max(4096) });
const moderateSchema = z.object({ text: z.string().trim().min(1).max(800) });
const updateProfileSchema = z.object({ displayName: z.string().trim().min(1).max(120) });
const createWishSchema = z.object({
  recipientId: z.string().min(3).max(128),
  identityType: z.enum(['name', 'username']),
  senderDisplayName: z.string().trim().min(1).max(120),
  wishText: z.string().trim().min(2).max(800),
});
const reportWishSchema = z.object({ reason: z.string().trim().min(3).max(400) });
const futureLetterSchema = z.object({
  title: z.string().trim().min(1).max(120),
  letterText: z.string().trim().min(5).max(2500),
});
const treeGiftSchema = z.object({
  recipientId: z.string().min(3).max(128),
  giftModelId: z.string().min(2).max(64),
  customMessage: z.string().trim().min(1).max(600),
});
const referralSchema = z.object({ inviterCode: z.string().min(2).max(128) });
const activateMusicSchema = z.object({ trackId: z.string().nullable() });
const addMusicUrlSchema = z.object({
  name: z.string().trim().min(1).max(100),
  url: z.string().trim().min(8).max(1000),
  activateImmediately: z.boolean().optional(),
});
const renameMusicSchema = z.object({ name: z.string().trim().min(1).max(100) });
const preferencesSchema = z.object({
  preferredTrackId: z.string().max(64).nullable().optional(),
  musicMuted: z.boolean().optional(),
  musicVolume: z.number().min(0).max(1).optional(),
  language: z.enum(['uz']).optional(),
});
const settingsSchema = z.object({
  revealAt: z.string().min(8).max(64),
  futureLetterUnlockAt: z.string().min(8).max(64),
  announcementUz: z.string().max(500),
});
const blockUserSchema = z.object({ isBlocked: z.boolean() });

async function startServer() {
  await initDb();

  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Binary music upload endpoint BEFORE json body parser (20 MB limit)
  app.post(
    '/api/admin/music/upload',
    rateLimit(15, 60_000),
    requireTelegramAdmin,
    express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '20mb' }),
    async (req: AuthedRequest, res) => {
      try {
        const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const contentType = String(req.headers['content-type'] || 'audio/mpeg');
        const rawName = safeDecodeHeader(req.headers['x-track-name'], 'Yangi yil musiqasi');
        const rawFile = safeDecodeHeader(req.headers['x-file-name'], 'music.mp3');
        const activate = String(req.headers['x-activate'] || '1') !== '0';

        const saved = await storeNewUploadedTrack({
          buffer,
          name: rawName,
          mimeType: contentType,
          originalFileName: rawFile,
          source: 'admin_web',
          activateImmediately: activate,
        });

        if (req.tgUser) {
          await addAuditLog(req.tgUser.uid, 'UPLOAD_MUSIC', saved.track.id, saved.track.name);
        }
        broadcastEvent('music', getActiveMusicPayload());

        res.json({
          ok: true,
          track: formatTrackResponse(saved.track),
          activeTrackId: saved.activeTrackId,
          version: saved.version,
          updatedAt: saved.updatedAt,
          storageEngine: getStorageStatus().engine,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Musiqani saqlab bo'lmadi.";
        res.status(400).json({ ok: false, error: msg });
      }
    },
  );

  app.use(express.json({ limit: '100kb' }));

  // ---- Real-Time Server-Sent Events Stream ----
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(': connected\n\n');
    sseClients.add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  // ---- Welcome Image ----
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

  // ---- Health & Authoritative Time ----
  app.get('/api/health', (_req, res) => {
    const db = getDb();
    const bot = getBotStatus();
    const storage = getStorageStatus();
    res.json({
      ok: true,
      service: '00:00 — Magic New Year',
      authMode: 'telegram_only',
      storageEngine: storage.engine,
      postgresConfigured: storage.postgresConfigured,
      dbConnected: storage.connected,
      serverTimeIso: new Date().toISOString(),
      tashkentTime: formatTashkentTime(new Date()),
      telegramBotConfigured: bot.configured,
      telegramAdminsConfigured: bot.adminIdsConfigured,
      telegramMode: bot.mode,
      botUsername: getResolvedBotUsername(),
      usersCount: Object.keys(db.users).length,
      wishesCount: Object.keys(db.wishes).length,
      treeGiftsCount: Object.keys(db.treeGifts).length,
      activeMusicVersion: db.settings.musicVersion,
      musicTracksCount: db.musicTracks.length,
    });
  });

  app.get('/api/time', (_req, res) => {
    const now = new Date();
    const db = getDb();
    const revealAtMs = Date.parse(db.settings.revealAt);
    const futureLetterUnlockAtMs = Date.parse(db.settings.futureLetterUnlockAt);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      serverNowMs: now.getTime(),
      serverNowIso: now.toISOString(),
      revealAtMs,
      revealAtIso: db.settings.revealAt,
      futureLetterUnlockAtMs,
      futureLetterUnlockAtIso: db.settings.futureLetterUnlockAt,
      timezone: 'Asia/Tashkent',
      tashkentFormatted: formatTashkentTime(now),
      isRevealed: now.getTime() >= revealAtMs,
      remainingMs: Math.max(0, revealAtMs - now.getTime()),
      botUsername: getResolvedBotUsername(),
      announcementUz: db.settings.announcementUz || '',
    });
  });

  // ---- Telegram Bot Diagnostics & Webhook Healing ----
  app.get('/api/telegram/status', async (_req, res) => {
    const status = await refreshWebhookStatus();
    res.json({
      ...status,
      botUsername: getResolvedBotUsername() || status.botUsername,
    });
  });

  app.post('/api/telegram/register-webhook', requireTelegramAdmin, async (_req, res) => {
    const result = await registerTelegramWebhook();
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  // ---- Telegram-Only Authentication ----
  app.post('/api/telegram/auth', rateLimit(40, 60_000), async (req, res) => {
    const parsed = authSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Noto'g'ri Telegram initData." });
      return;
    }

    const botToken = getBotToken();
    if (!botToken) {
      res.status(503).json({
        ok: false,
        error: 'Bot token serverda sozlanmagan (TELEGRAM_BOT_TOKEN / BOT_TOKEN).',
      });
      return;
    }

    const verified = verifyTelegramInitData(parsed.data.initData, botToken);
    if (!verified) {
      res.status(401).json({
        ok: false,
        error: 'Telegram autentifikatsiya imzosi tasdiqlanmadi. Ilovani Telegram orqali qayta oching.',
      });
      return;
    }

    try {
      const { user } = await upsertTelegramUser({
        telegramId: verified.user.id,
        firstName: verified.user.first_name,
        lastName: verified.user.last_name,
        username: verified.user.username,
        photoUrl: verified.user.photo_url,
      });

      if (verified.startParam) {
        await recordReferralSafe(verified.startParam, user.uid);
      }

      const token = createSessionToken(user.uid, user.telegramId);
      res.json({
        ok: true,
        token,
        profile: serializePublicUser(user),
        preferences: {
          preferredTrackId: user.preferredTrackId ?? null,
          musicMuted: Boolean(user.musicMuted),
          musicVolume: typeof user.musicVolume === 'number' ? user.musicVolume : 0.55,
          language: user.language || 'uz',
        },
        isAdmin: isTelegramAdmin(user.telegramId),
        startParam: verified.startParam,
      });
    } catch (err) {
      console.error('[AUTH] Failed to persist Telegram user:', err instanceof Error ? err.message : err);
      res.status(500).json({ ok: false, error: "Ma'lumotlar bazasiga yozishda xatolik." });
    }
  });

  app.post('/api/telegram/verify', rateLimit(30, 60_000), (req, res) => {
    const parsed = authSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Noto'g'ri Telegram initData." });
      return;
    }
    const botToken = getBotToken();
    if (!botToken) {
      res.status(503).json({ ok: false, error: 'Bot token serverda sozlanmagan.' });
      return;
    }
    const verified = verifyTelegramInitData(parsed.data.initData, botToken);
    if (!verified) {
      res.status(401).json({ ok: false, error: 'Telegram imzosi tasdiqlanmadi.' });
      return;
    }
    res.json({
      ok: true,
      telegramUser: verified.user,
      authDate: verified.authDate,
      startParam: verified.startParam,
      isAdmin: isTelegramAdmin(verified.user.id),
    });
  });

  app.get('/api/auth/me', requireTelegramAuth, (req: AuthedRequest, res) => {
    const u = req.tgUser!;
    res.json({
      ok: true,
      profile: serializePublicUser(u),
      preferences: {
        preferredTrackId: u.preferredTrackId ?? null,
        musicMuted: Boolean(u.musicMuted),
        musicVolume: typeof u.musicVolume === 'number' ? u.musicVolume : 0.55,
        language: u.language || 'uz',
      },
      isAdmin: Boolean(req.tgIsAdmin),
    });
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.json({ ok: true });
  });

  // ---- User Preferences (Persisted in PostgreSQL) ----
  app.get('/api/preferences', requireTelegramAuth, (req: AuthedRequest, res) => {
    const u = req.tgUser!;
    res.json({
      preferences: {
        preferredTrackId: u.preferredTrackId ?? null,
        musicMuted: Boolean(u.musicMuted),
        musicVolume: typeof u.musicVolume === 'number' ? u.musicVolume : 0.55,
        language: u.language || 'uz',
      },
    });
  });

  app.patch('/api/preferences', requireTelegramAuth, async (req: AuthedRequest, res) => {
    const parsed = preferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Sozlamalar noto'g'ri." });
      return;
    }
    const u = req.tgUser!;
    const db = getDb();
    if (parsed.data.preferredTrackId !== undefined) {
      const tid = parsed.data.preferredTrackId;
      if (tid === null || tid === 'builtin' || db.musicTracks.some((t) => t.id === tid)) {
        u.preferredTrackId = tid;
      } else {
        u.preferredTrackId = null;
      }
    }
    if (typeof parsed.data.musicMuted === 'boolean') u.musicMuted = parsed.data.musicMuted;
    if (typeof parsed.data.musicVolume === 'number') {
      u.musicVolume = Math.max(0, Math.min(1, parsed.data.musicVolume));
    }
    if (parsed.data.language) u.language = parsed.data.language;
    u.updatedAt = new Date().toISOString();

    try {
      await saveUser(u);
      res.json({
        ok: true,
        preferences: {
          preferredTrackId: u.preferredTrackId ?? null,
          musicMuted: Boolean(u.musicMuted),
          musicVolume: typeof u.musicVolume === 'number' ? u.musicVolume : 0.55,
          language: u.language || 'uz',
        },
      });
    } catch (err) {
      console.error('[DB] Failed to save user preferences:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Sozlamalarni saqlab bo‘lmadi.' });
    }
  });

  // ---- Users / Leaderboard / Referrals ----
  app.get('/api/users/leaderboard', (req, res) => {
    const max = Math.min(100, Math.max(1, Number(req.query.limit || 50)));
    const db = getDb();
    const list = Object.values(db.users)
      .filter((u) => !u.isBlocked)
      .sort((a, b) => b.receivedCount - a.receivedCount)
      .slice(0, max)
      .map(serializePublicUser);
    res.json({ users: list });
  });

  app.get('/api/users/recipients', (_req, res) => {
    const db = getDb();
    const list = Object.values(db.users)
      .filter((u) => !u.isBlocked)
      .sort((a, b) => a.displayName.localeCompare(b.displayName))
      .slice(0, 100)
      .map(serializePublicUser);
    res.json({ users: list });
  });

  app.get('/api/users/lookup/:ref', (req, res) => {
    const clean = String(req.params.ref || '').trim();
    if (!clean) {
      res.status(404).json({ user: null });
      return;
    }
    const db = getDb();
    const found =
      db.users[clean] ||
      Object.values(db.users).find(
        (u) => !u.isBlocked && (u.referralCode === clean || u.telegramId === clean),
      ) ||
      null;
    if (!found || found.isBlocked) {
      res.status(404).json({ user: null });
      return;
    }
    res.json({ user: serializePublicUser(found) });
  });

  // Users may ONLY edit their displayName — NEVER telegramId or verified Telegram username!
  app.patch('/api/users/me', requireTelegramAuth, async (req: AuthedRequest, res) => {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Ism 1 dan 120 gacha belgidan iborat bo'lishi kerak." });
      return;
    }
    const user = req.tgUser!;
    user.displayName = parsed.data.displayName;
    user.updatedAt = new Date().toISOString();
    try {
      await saveUser(user);
      res.json({ ok: true, profile: serializePublicUser(user) });
    } catch (err) {
      console.error('[DB] Failed to update profile:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Profilni saqlab bo‘lmadi.' });
    }
  });

  app.post('/api/referrals', requireTelegramAuth, async (req: AuthedRequest, res) => {
    const parsed = referralSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Noto'g'ri taklif kodi." });
      return;
    }
    await recordReferralSafe(parsed.data.inviterCode, req.tgUser!.uid);
    res.json({ ok: true });
  });

  // ---- Wishes (Server-Enforced Reveal Lock & Max-2 Limit) ----
  app.post('/api/wishes/moderate', rateLimit(60, 60_000), (req, res) => {
    const parsed = moderateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ allowed: false, error: "Matn bo'sh yoki juda uzun." });
      return;
    }
    const check = isTextClean(parsed.data.text);
    if (!check.allowed) {
      res.status(400).json(check);
      return;
    }
    res.json({ allowed: true });
  });

  app.get('/api/wishes/remaining/:recipientId', requireTelegramAuth, (req: AuthedRequest, res) => {
    const senderId = req.tgUser!.uid;
    const recipientId = String(req.params.recipientId || '').trim();
    const db = getDb();
    const slot1 = Boolean(db.wishes[`${senderId}__${recipientId}__1`]);
    const slot2 = Boolean(db.wishes[`${senderId}__${recipientId}__2`]);
    const used = (slot1 ? 1 : 0) + (slot2 ? 1 : 0);
    res.json({
      used,
      remaining: Math.max(0, 2 - used),
      nextSlot: !slot1 ? 1 : !slot2 ? 2 : null,
    });
  });

  app.post('/api/wishes', requireTelegramAuth, rateLimit(20, 60_000), async (req: AuthedRequest, res) => {
    const sender = req.tgUser!;
    if (sender.isBlocked) {
      res.status(403).json({ error: 'Hisobingiz bloklangan.' });
      return;
    }
    const parsed = createWishSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Tilak ma'lumotlari noto'g'ri." });
      return;
    }
    const { recipientId, identityType, senderDisplayName, wishText } = parsed.data;
    if (sender.uid === recipientId) {
      res.status(400).json({ error: "O'zingizga tilak yuborib bo'lmaydi." });
      return;
    }
    const cleanCheck = isTextClean(wishText);
    if (!cleanCheck.allowed) {
      res.status(400).json({ error: cleanCheck.error });
      return;
    }
    const db = getDb();
    const recipient = db.users[recipientId];
    if (!recipient || recipient.isBlocked) {
      res.status(404).json({ error: 'Qabul qiluvchi topilmadi.' });
      return;
    }
    const slot1Id = `${sender.uid}__${recipient.uid}__1`;
    const slot2Id = `${sender.uid}__${recipient.uid}__2`;
    const slot: 1 | 2 | null = !db.wishes[slot1Id] ? 1 : !db.wishes[slot2Id] ? 2 : null;
    if (!slot) {
      res.status(400).json({ error: 'Bu foydalanuvchiga allaqachon 2 ta tilak yuborgansiz.' });
      return;
    }

    const effectiveUsername = identityType === 'username' ? sender.username : undefined;
    const effectiveDisplayName =
      identityType === 'username' && sender.username
        ? `@${sender.username}`
        : senderDisplayName || sender.displayName;

    const wishId = `${sender.uid}__${recipient.uid}__${slot}`;
    const now = new Date().toISOString();

    try {
      await saveWishAndCounters(
        {
          id: wishId,
          senderId: sender.uid,
          recipientId: recipient.uid,
          slot,
          senderDisplayName: effectiveDisplayName.slice(0, 120),
          senderUsername: effectiveUsername,
          identityType: identityType === 'username' && sender.username ? 'username' : 'name',
          recipientDisplayName: recipient.displayName,
          wishText,
          status: 'active',
          createdAt: now,
        },
        sender,
        recipient,
      );
      res.json({ ok: true, wishId, slot });
    } catch (err) {
      console.error('[DB] Failed to save wish:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: "Tilakni ma'lumotlar bazasiga saqlab bo'lmadi." });
    }
  });

  app.get('/api/wishes/received', requireTelegramAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const uid = req.tgUser!.uid;
    const revealAtMs = Date.parse(db.settings.revealAt);
    // Strictly lock ALL received wishes until New Year (Asia/Tashkent, UTC+5) arrives
    const isRevealed = Date.now() >= revealAtMs;

    const list = Object.values(db.wishes)
      .filter((w) => w.recipientId === uid && w.status !== 'deleted')
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((w) => ({
        id: w.id,
        senderId: w.senderId,
        recipientId: w.recipientId,
        slot: w.slot,
        senderDisplayName: w.senderDisplayName,
        senderUsername: w.senderUsername,
        identityType: w.identityType,
        recipientDisplayName: w.recipientDisplayName,
        status: w.status,
        createdAt: w.createdAt,
        isLocked: !isRevealed,
        wishText: isRevealed ? w.wishText : undefined,
      }));
    res.json({ wishes: list });
  });

  app.get('/api/wishes/sent', requireTelegramAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const uid = req.tgUser!.uid;
    const list = Object.values(db.wishes)
      .filter((w) => w.senderId === uid && w.status !== 'deleted')
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((w) => ({ ...w, isLocked: false }));
    res.json({ wishes: list });
  });

  app.post('/api/wishes/:wishId/report', requireTelegramAuth, async (req: AuthedRequest, res) => {
    const parsed = reportWishSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Shikoyat sababi kamida 3 belgidan iborat bo'lishi kerak." });
      return;
    }
    const db = getDb();
    const wish = db.wishes[String(req.params.wishId || '')];
    if (!wish || wish.recipientId !== req.tgUser!.uid) {
      res.status(404).json({ error: 'Tilak topilmadi.' });
      return;
    }
    const id = `rep_${Date.now()}_${req.tgUser!.telegramId}`;
    try {
      await saveReport(
        {
          id,
          wishId: wish.id,
          reporterId: req.tgUser!.uid,
          reason: parsed.data.reason,
          status: 'open',
          createdAt: new Date().toISOString(),
        },
        wish,
      );
      res.json({ ok: true });
    } catch (err) {
      console.error('[DB] Failed to save report:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Shikoyatni saqlab bo‘lmadi.' });
    }
  });

  // ---- Real-Time 3D Tree Gifts ----
  app.get('/api/tree-gifts', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ gifts: getSortedTreeGifts() });
  });

  app.post('/api/tree-gifts', requireTelegramAuth, rateLimit(20, 60_000), async (req: AuthedRequest, res) => {
    const sender = req.tgUser!;
    if (sender.isBlocked) {
      res.status(403).json({ error: 'Hisobingiz bloklangan.' });
      return;
    }
    const parsed = treeGiftSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Sovg'a ma'lumotlari noto'g'ri." });
      return;
    }
    const cleanCheck = isTextClean(parsed.data.customMessage);
    if (!cleanCheck.allowed) {
      res.status(400).json({ error: cleanCheck.error });
      return;
    }
    const db = getDb();
    const recipient = db.users[parsed.data.recipientId];
    if (!recipient || recipient.isBlocked) {
      res.status(404).json({ error: 'Qabul qiluvchi topilmadi.' });
      return;
    }

    const giftDef = getGiftById(parsed.data.giftModelId);
    const existingList = Object.values(db.treeGifts);
    const taken = new Set(existingList.map((g) => g.slotIndex));
    let slotIndex = existingList.length;
    for (let i = 0; i < existingList.length + 10; i++) {
      if (!taken.has(i)) {
        slotIndex = i;
        break;
      }
    }
    const pos = computeNonOverlappingGiftPosition(slotIndex);
    const giftDocId = `g_${Date.now()}_${sender.telegramId.slice(-6)}_${slotIndex}`;

    const senderUsername = (sender.username || sender.displayName.replace(/\s+/g, '_')).replace(/^@/, '');
    const recipientUsername = (recipient.username || recipient.displayName.replace(/\s+/g, '_')).replace(/^@/, '');

    const gift: DbTreeGift = {
      id: giftDocId,
      senderId: sender.uid,
      senderTelegramId: sender.telegramId,
      senderUsername: senderUsername.slice(0, 80),
      senderDisplayName: sender.displayName.slice(0, 120),
      recipientId: recipient.uid,
      recipientTelegramId: recipient.telegramId,
      recipientUsername: recipientUsername.slice(0, 80),
      recipientDisplayName: recipient.displayName.slice(0, 120),
      giftModelId: giftDef.id,
      giftName: giftDef.nameUz,
      customMessage: parsed.data.customMessage.slice(0, 600),
      posX: pos.posX,
      posY: pos.posY,
      posZ: pos.posZ,
      rotY: pos.rotY,
      slotIndex,
      createdAt: new Date().toISOString(),
    };

    try {
      await saveTreeGift(gift);
      broadcastEvent('tree_gifts', { gifts: getSortedTreeGifts(), addedGiftId: giftDocId });
      res.json({ ok: true, gift });
    } catch (err) {
      console.error('[DB] Failed to save tree gift:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: "Sovg'ani saqlab bo'lmadi." });
    }
  });

  app.delete('/api/admin/tree-gifts/:giftId', requireTelegramAdmin, async (req: AuthedRequest, res) => {
    const id = String(req.params.giftId || '');
    try {
      const removed = await deleteTreeGiftRecord(id);
      if (!removed) {
        res.status(404).json({ error: "Sovg'a topilmadi." });
        return;
      }
      await addAuditLog(req.tgUser!.uid, 'DELETE_TREE_GIFT', id);
      broadcastEvent('tree_gifts', { gifts: getSortedTreeGifts(), deletedGiftId: id });
      res.json({ ok: true });
    } catch (err) {
      console.error('[DB] Failed to delete tree gift:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: "Sovg'ani o'chirib bo'lmadi." });
    }
  });

  // ---- Future Letters (Strictly Locked Until 2028) ----
  app.get('/api/future-letter', requireTelegramAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const letter = db.futureLetters[req.tgUser!.uid];
    if (!letter) {
      res.json({ letter: null });
      return;
    }
    const unlocked = Date.now() >= Date.parse(letter.unlockAt);
    res.json({
      letter: {
        id: letter.id,
        userId: letter.userId,
        title: letter.title,
        unlockAt: letter.unlockAt,
        isUnlocked: unlocked,
        createdAt: letter.createdAt,
        letterText: unlocked ? letter.letterText : undefined,
      },
    });
  });

  app.put('/api/future-letter', requireTelegramAuth, async (req: AuthedRequest, res) => {
    const parsed = futureLetterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Sarlavha va kamida 5 belgidan iborat maktub matnini kiriting." });
      return;
    }
    const db = getDb();
    const now = new Date().toISOString();
    const unlockAt = db.settings.futureLetterUnlockAt;
    try {
      await saveFutureLetterRecord({
        id: req.tgUser!.uid,
        userId: req.tgUser!.uid,
        title: parsed.data.title,
        letterText: parsed.data.letterText,
        unlockAt,
        createdAt: now,
        updatedAt: now,
      });
      res.json({ ok: true, unlockAt });
    } catch (err) {
      console.error('[DB] Failed to save future letter:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Maktubni saqlab bo‘lmadi.' });
    }
  });

  // ---- Daily Activities ----
  app.get('/api/activities', requireTelegramAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const keys = Object.values(db.dailyProgress)
      .filter((p) => p.userId === req.tgUser!.uid)
      .map((p) => p.activityKey);
    res.json({ completedKeys: keys });
  });

  app.post('/api/activities/:key', requireTelegramAuth, async (req: AuthedRequest, res) => {
    const key = String(req.params.key || '').trim();
    if (!/^[a-zA-Z0-9_-]{2,64}$/.test(key)) {
      res.status(400).json({ error: 'Invalid activity key' });
      return;
    }
    const id = `${req.tgUser!.uid}__${key}`;
    try {
      await saveDailyProgressRecord({
        id,
        userId: req.tgUser!.uid,
        activityKey: key,
        completedAt: new Date().toISOString(),
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('[DB] Failed to save activity:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Vazifani saqlab bo‘lmadi.' });
    }
  });

  // ---- Public Settings & Admin Management ----
  app.get('/api/settings', (_req, res) => {
    const db = getDb();
    res.json({ settings: db.settings });
  });

  app.get('/api/admin/overview', requireTelegramAdmin, (_req, res) => {
    const db = getDb();
    const profiles = Object.values(db.users).map(serializePublicUser);
    const wishes = Object.values(db.wishes).map((w) => ({
      id: w.id,
      senderId: w.senderId,
      recipientId: w.recipientId,
      slot: w.slot,
      senderDisplayName: w.senderDisplayName,
      senderUsername: w.senderUsername,
      identityType: w.identityType,
      recipientDisplayName: w.recipientDisplayName,
      status: w.status,
      createdAt: w.createdAt,
    }));
    const reports = Object.values(db.reports).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
    const totalReferrals = profiles.reduce((acc, p) => acc + p.referralCount, 0);

    res.json({
      profiles,
      wishes,
      reports,
      auditLogs: db.auditLogs.slice(0, 50),
      settings: db.settings,
      storage: getStorageStatus(),
      stats: {
        totalUsers: profiles.length,
        activeUsers: profiles.filter((p) => !p.isBlocked && (p.sentCount > 0 || p.receivedCount > 0))
          .length,
        totalWishes: wishes.filter((w) => w.status !== 'deleted').length,
        totalReferrals,
        openReports: reports.filter((r) => r.status === 'open').length,
      },
    });
  });

  app.post('/api/admin/users/:uid/block', requireTelegramAdmin, async (req: AuthedRequest, res) => {
    const parsed = blockUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payload' });
      return;
    }
    const db = getDb();
    const target = db.users[String(req.params.uid || '')];
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    target.isBlocked = parsed.data.isBlocked;
    target.updatedAt = new Date().toISOString();
    try {
      await saveUser(target);
      await addAuditLog(
        req.tgUser!.uid,
        parsed.data.isBlocked ? 'BLOCK_USER' : 'UNBLOCK_USER',
        target.uid,
      );
      res.json({ ok: true });
    } catch (err) {
      console.error('[DB] Failed to update block flag:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Foydalanuvchi holatini saqlab bo‘lmadi.' });
    }
  });

  app.delete('/api/admin/wishes/:wishId', requireTelegramAdmin, async (req: AuthedRequest, res) => {
    const wishId = String(req.params.wishId || '');
    const reportId = typeof req.query.reportId === 'string' ? req.query.reportId : undefined;
    try {
      const deleted = await deleteWishAndAdjustCounters(wishId, reportId);
      if (!deleted) {
        res.status(404).json({ error: 'Tilak topilmadi.' });
        return;
      }
      await addAuditLog(req.tgUser!.uid, 'DELETE_WISH', wishId);
      res.json({ ok: true });
    } catch (err) {
      console.error('[DB] Failed to delete wish:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: "Tilakni o'chirib bo'lmadi." });
    }
  });

  app.post('/api/admin/reports/:reportId/dismiss', requireTelegramAdmin, async (req: AuthedRequest, res) => {
    const reportId = String(req.params.reportId || '');
    try {
      await updateReportStatus(reportId, 'dismissed');
      await addAuditLog(req.tgUser!.uid, 'DISMISS_REPORT', reportId);
      res.json({ ok: true });
    } catch (err) {
      console.error('[DB] Failed to dismiss report:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Shikoyatni yopib bo‘lmadi.' });
    }
  });

  app.put('/api/admin/settings', requireTelegramAdmin, async (req: AuthedRequest, res) => {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Sozlamalar formati noto'g'ri." });
      return;
    }
    const rDate = new Date(parsed.data.revealAt);
    const fDate = new Date(parsed.data.futureLetterUnlockAt);
    if (Number.isNaN(rDate.getTime()) || Number.isNaN(fDate.getTime())) {
      res.status(400).json({ error: "Sana formati noto'g'ri." });
      return;
    }
    const db = getDb();
    const nextSettings = {
      ...db.settings,
      revealAt: rDate.toISOString(),
      futureLetterUnlockAt: fDate.toISOString(),
      announcementUz: parsed.data.announcementUz.trim().slice(0, 500),
      updatedAt: new Date().toISOString(),
    };
    try {
      await saveSettingsRecord(nextSettings);
      await addAuditLog(
        req.tgUser!.uid,
        'UPDATE_SETTINGS',
        'global',
        nextSettings.announcementUz.slice(0, 120),
      );
      broadcastEvent('settings', { settings: nextSettings });
      res.json({ ok: true, settings: nextSettings });
    } catch (err) {
      console.error('[DB] Failed to save settings:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Sozlamalarni saqlab bo‘lmadi.' });
    }
  });

  // ---- Music Endpoints (Public Playlist + PostgreSQL Streaming + Admin CRUD) ----
  app.get('/api/music/active', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getActiveMusicPayload());
  });

  app.get('/api/music/playlist', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getActiveMusicPayload());
  });

  app.get('/api/music/stream/:trackId', async (req, res) => {
    const trackId = String(req.params.trackId || '');
    if (!isValidTrackId(trackId)) {
      res.status(400).json({ error: 'Invalid track id' });
      return;
    }
    const db = getDb();
    const track = db.musicTracks.find((t) => t.id === trackId);
    if (!track) {
      res.status(404).json({ error: 'Track not found' });
      return;
    }
    if (track.sourceType === 'url' && track.audioUrl) {
      res.redirect(302, track.audioUrl);
      return;
    }

    try {
      const bin = await loadMusicBinary(track);
      if (!bin) {
        res.status(404).json({ error: 'Audio data missing' });
        return;
      }

      const total = bin.buffer.length;
      res.setHeader('Content-Type', bin.mimeType || 'audio/mpeg');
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
            res.end(bin.buffer.subarray(start, end + 1));
            return;
          }
        }
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }

      res.setHeader('Content-Length', String(total));
      res.end(bin.buffer);
    } catch (err) {
      console.error('[MUSIC] Stream failed:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Failed to stream audio' });
    }
  });

  app.get('/api/admin/music', requireTelegramAdmin, (_req, res) => {
    const db = getDb();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      activeTrackId: db.settings.activeMusicId,
      version: db.settings.musicVersion,
      updatedAt: db.settings.updatedAt,
      tracks: db.musicTracks.map(formatTrackResponse),
      telegramAdminsConfigured: getBotStatus().adminIdsConfigured,
      storageEngine: getStorageStatus().engine,
    });
  });

  app.post('/api/admin/music/url', requireTelegramAdmin, async (req: AuthedRequest, res) => {
    const parsed = addMusicUrlSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Musiqa nomi va to'g'ri audio URL kiriting." });
      return;
    }
    const urlCheck = validateExternalAudioUrl(parsed.data.url);
    if (!urlCheck.ok) {
      res.status(400).json({ ok: false, error: urlCheck.error });
      return;
    }

    const id = `trk_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();
    const track: DbMusicTrack = {
      id,
      name: sanitizeTrackName(parsed.data.name),
      fileName: '',
      mimeType: 'audio/mpeg',
      sizeBytes: 0,
      source: 'admin_web',
      sourceType: 'url',
      audioUrl: urlCheck.url,
      createdAt: now,
    };

    try {
      await insertMusicTrack(track, null);
      const db = getDb();
      const nextSettings = {
        ...db.settings,
        activeMusicId: parsed.data.activateImmediately ? track.id : db.settings.activeMusicId,
        musicVersion: db.settings.musicVersion + 1,
        updatedAt: now,
      };
      await saveSettingsRecord(nextSettings);
      await addAuditLog(req.tgUser!.uid, 'ADD_MUSIC_URL', track.id, track.name);
      broadcastEvent('music', getActiveMusicPayload());

      res.json({
        ok: true,
        track: formatTrackResponse(track),
        activeTrackId: nextSettings.activeMusicId,
        version: nextSettings.musicVersion,
        updatedAt: nextSettings.updatedAt,
      });
    } catch (err) {
      console.error('[MUSIC] Failed to add URL track:', err instanceof Error ? err.message : err);
      res.status(500).json({ ok: false, error: "Audio havolani saqlab bo'lmadi." });
    }
  });

  app.patch('/api/admin/music/:trackId', requireTelegramAdmin, async (req: AuthedRequest, res) => {
    const trackId = String(req.params.trackId || '');
    if (!isValidTrackId(trackId)) {
      res.status(400).json({ ok: false, error: "Noto'g'ri track ID." });
      return;
    }
    const parsed = renameMusicSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Musiqa nomi 1–100 belgi oralig‘ida bo‘lishi kerak.' });
      return;
    }
    try {
      const updated = await renameMusicTrack(trackId, sanitizeTrackName(parsed.data.name));
      if (!updated) {
        res.status(404).json({ ok: false, error: 'Musiqa topilmadi.' });
        return;
      }
      const db = getDb();
      await saveSettingsRecord({
        ...db.settings,
        musicVersion: db.settings.musicVersion + 1,
        updatedAt: new Date().toISOString(),
      });
      await addAuditLog(req.tgUser!.uid, 'RENAME_MUSIC', trackId, updated.name);
      broadcastEvent('music', getActiveMusicPayload());
      res.json({ ok: true, track: formatTrackResponse(updated) });
    } catch (err) {
      console.error('[MUSIC] Failed to rename track:', err instanceof Error ? err.message : err);
      res.status(500).json({ ok: false, error: "Nomni yangilab bo'lmadi." });
    }
  });

  app.post('/api/admin/music/activate', requireTelegramAdmin, async (req: AuthedRequest, res) => {
    const parsed = activateMusicSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Noto'g'ri musiqa identifikatori." });
      return;
    }
    const db = getDb();
    const targetId = parsed.data.trackId;
    if (targetId !== null) {
      if (!isValidTrackId(targetId) || !db.musicTracks.some((t) => t.id === targetId)) {
        res.status(404).json({ ok: false, error: 'Musiqa topilmadi.' });
        return;
      }
    }

    const nextSettings = {
      ...db.settings,
      activeMusicId: targetId,
      musicVersion: db.settings.musicVersion + 1,
      updatedAt: new Date().toISOString(),
    };
    try {
      await saveSettingsRecord(nextSettings);
      const activeTrack = targetId ? db.musicTracks.find((t) => t.id === targetId) || null : null;
      await addAuditLog(
        req.tgUser!.uid,
        targetId ? 'UPDATE_MUSIC' : 'RESET_MUSIC',
        targetId || 'builtin',
        activeTrack?.name || 'Standart Yangi yil instrumental',
      );
      broadcastEvent('music', getActiveMusicPayload());

      res.json({
        ok: true,
        activeTrack: activeTrack ? formatTrackResponse(activeTrack) : null,
        activeTrackId: nextSettings.activeMusicId,
        version: nextSettings.musicVersion,
        updatedAt: nextSettings.updatedAt,
      });
    } catch (err) {
      console.error('[MUSIC] Failed to activate track:', err instanceof Error ? err.message : err);
      res.status(500).json({ ok: false, error: "Musiqani almashtirib bo'lmadi." });
    }
  });

  app.delete('/api/admin/music/:trackId', requireTelegramAdmin, async (req: AuthedRequest, res) => {
    const trackId = String(req.params.trackId || '');
    if (!isValidTrackId(trackId)) {
      res.status(400).json({ ok: false, error: "Noto'g'ri track ID." });
      return;
    }
    try {
      const removed = await deleteMusicTrackRecord(trackId);
      if (!removed) {
        res.status(404).json({ ok: false, error: 'Musiqa topilmadi.' });
        return;
      }
      const db = getDb();
      const nextSettings = {
        ...db.settings,
        activeMusicId: db.settings.activeMusicId === trackId ? null : db.settings.activeMusicId,
        musicVersion: db.settings.musicVersion + 1,
        updatedAt: new Date().toISOString(),
      };
      await saveSettingsRecord(nextSettings);
      await addAuditLog(req.tgUser!.uid, 'DELETE_MUSIC', trackId, removed.name);
      broadcastEvent('music', getActiveMusicPayload());

      res.json({
        ok: true,
        activeTrackId: nextSettings.activeMusicId,
        version: nextSettings.musicVersion,
        updatedAt: nextSettings.updatedAt,
      });
    } catch (err) {
      console.error('[MUSIC] Failed to delete track:', err instanceof Error ? err.message : err);
      res.status(500).json({ ok: false, error: "Musiqani o'chirib bo'lmadi." });
    }
  });

  // ---- Telegram Webhook Endpoint ----
  app.post('/api/telegram/webhook', rateLimit(180, 60_000), async (req, res) => {
    const expectedSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
    if (expectedSecret) {
      const provided = String(req.headers['x-telegram-bot-api-secret-token'] || '');
      const a = Buffer.from(provided);
      const b = Buffer.from(expectedSecret);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ ok: false });
        return;
      }
    }

    // Strict single-mode guard: ignore webhook hits if currently running polling
    if (getBotStatus().mode === 'polling' && !isWebhookModeActive()) {
      res.json({ ok: true, ignored: 'polling_mode' });
      return;
    }

    try {
      await handleTelegramUpdate(req.body as Record<string, unknown>);
      res.json({ ok: true });
    } catch (err) {
      console.error('[TG] Webhook processing error:', err instanceof Error ? err.message : err);
      res.json({ ok: true });
    }
  });

  // Frontend Vite middleware in dev, static dist in production (Render compatible)
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[SERVER] 00:00 — Magic New Year listening on http://0.0.0.0:${PORT}`);
    bootstrapTelegramBot(handleTelegramUpdate).catch((err) => {
      console.error('[TG] Bootstrap error:', err instanceof Error ? err.message : err);
    });
  });
}

startServer().catch((err) => {
  console.error('[SERVER] Fatal startup error:', err);
  process.exit(1);
});
