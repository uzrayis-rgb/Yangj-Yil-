import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve project root reliably whether running via tsx (server/db.ts) or bundled (dist-server/server.js)
function resolveProjectRoot(): string {
  const candidates = [
    process.cwd(),
    path.resolve(__dirname, '..'),
    __dirname,
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
  }
  return path.resolve(__dirname, '..');
}

export const ROOT_DIR = resolveProjectRoot();
export const DATA_DIR = path.resolve(ROOT_DIR, 'data');
export const DB_PATH = path.resolve(DATA_DIR, 'app_db.json');
export const MUSIC_DIR = path.resolve(DATA_DIR, 'music');

export const DEFAULT_REVEAL_AT_ISO = '2026-12-31T19:00:00.000Z'; // 2027-01-01 00:00:00 Asia/Tashkent
export const DEFAULT_FUTURE_LETTER_UNLOCK_ISO = '2027-12-31T19:00:00.000Z'; // 2028-01-01 00:00:00 Asia/Tashkent

export interface DbUser {
  uid: string; // Always `tg_<telegramId>`
  telegramId: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  displayName: string;
  photoUrl?: string;
  referralCode: string;
  isBlocked: boolean;
  receivedCount: number;
  sentCount: number;
  referralCount: number;
  preferredTrackId?: string | null; // null = follow admin default, 'builtin' = built-in instrumental, or track id
  musicMuted?: boolean;
  musicVolume?: number;
  language?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbWish {
  id: string; // `${senderId}__${recipientId}__${slot}`
  senderId: string;
  recipientId: string;
  slot: 1 | 2;
  senderDisplayName: string;
  senderUsername?: string;
  identityType: 'name' | 'username';
  recipientDisplayName: string;
  wishText: string;
  status: 'active' | 'reported' | 'deleted';
  createdAt: string;
}

export interface DbFutureLetter {
  id: string; // user uid
  userId: string;
  title: string;
  letterText: string;
  unlockAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbReferral {
  id: string; // `${inviterId}__${invitedUserId}`
  inviterId: string;
  invitedUserId: string;
  createdAt: string;
}

export interface DbDailyProgress {
  id: string; // `${userId}__${activityKey}`
  userId: string;
  activityKey: string;
  completedAt: string;
}

export interface DbReport {
  id: string;
  wishId: string;
  reporterId: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: string;
}

export interface DbTreeGift {
  id: string;
  senderId: string;
  senderTelegramId: string;
  senderUsername: string;
  senderDisplayName: string;
  recipientId: string;
  recipientTelegramId: string;
  recipientUsername: string;
  recipientDisplayName: string;
  giftModelId: string;
  giftName: string;
  customMessage: string;
  posX: number;
  posY: number;
  posZ: number;
  rotY: number;
  slotIndex: number;
  createdAt: string;
}

export interface DbAppSettings {
  revealAt: string;
  futureLetterUnlockAt: string;
  announcementUz: string;
  activeMusicId: string | null;
  musicVersion: number;
  updatedAt: string;
}

export interface DbAuditLog {
  id: string;
  adminId: string;
  action: string;
  targetId?: string;
  note?: string;
  createdAt: string;
}

export interface DbMusicTrack {
  id: string;
  name: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  source: 'admin_web' | 'telegram_bot';
  sourceType: 'upload' | 'url';
  audioUrl?: string | null;
  createdAt: string;
}

export interface AppDatabase {
  users: Record<string, DbUser>;
  wishes: Record<string, DbWish>;
  futureLetters: Record<string, DbFutureLetter>;
  referrals: Record<string, DbReferral>;
  dailyProgress: Record<string, DbDailyProgress>;
  reports: Record<string, DbReport>;
  treeGifts: Record<string, DbTreeGift>;
  musicTracks: DbMusicTrack[];
  auditLogs: DbAuditLog[];
  settings: DbAppSettings;
}

function defaultDatabase(): AppDatabase {
  const now = new Date().toISOString();
  return {
    users: {},
    wishes: {},
    futureLetters: {},
    referrals: {},
    dailyProgress: {},
    reports: {},
    treeGifts: {},
    musicTracks: [],
    auditLogs: [],
    settings: {
      revealAt: DEFAULT_REVEAL_AT_ISO,
      futureLetterUnlockAt: DEFAULT_FUTURE_LETTER_UNLOCK_ISO,
      announcementUz: '',
      activeMusicId: null,
      musicVersion: 1,
      updatedAt: now,
    },
  };
}

let memoryDb: AppDatabase | null = null;
let pool: pg.Pool | null = null;
let storageEngine: 'postgres' | 'disk' = 'disk';
let dbConnected = false;
let lastDbError: string | null = null;
let initPromise: Promise<void> | null = null;

function ensureDataDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(MUSIC_DIR, { recursive: true });
}

function resolveDatabaseUrl(): string {
  const raw = (process.env.DATABASE_URL || '').trim();
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    return raw.slice(1, -1).trim();
  }
  return raw;
}

function getRenderInternalHostname(connStr: string): string | null {
  try {
    const parsed = new URL(connStr);
    const host = (parsed.hostname || '').trim();
    // Render internal DB hostnames look like "dpg-xxxxxxxxxxxx-a" with no domain suffix
    if (/^dpg-[a-z0-9-]+$/i.test(host)) {
      return host;
    }
  } catch {
    // ignore invalid URL here; Pool will surface a safe error
  }
  return null;
}

function isRunningOnRender(): boolean {
  return process.env.RENDER === 'true' || Boolean(process.env.RENDER_SERVICE_ID);
}

function shouldUseSsl(connStr: string): pg.PoolConfig['ssl'] {
  if (/sslmode=disable/i.test(connStr)) return false;
  if (/localhost|127\.0\.0\.1|::1/i.test(connStr) && !/sslmode=require/i.test(connStr)) {
    return false;
  }
  return { rejectUnauthorized: false };
}

export function getStorageStatus() {
  return {
    engine: storageEngine,
    postgresConfigured: Boolean(resolveDatabaseUrl()),
    connected: dbConnected,
    lastError: lastDbError,
  };
}

function loadDiskDb(): AppDatabase {
  ensureDataDirs();
  try {
    if (fs.existsSync(DB_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8')) as Partial<AppDatabase>;
      const base = defaultDatabase();
      const tracks = Array.isArray(parsed.musicTracks) ? parsed.musicTracks : [];
      return {
        users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
        wishes: parsed.wishes && typeof parsed.wishes === 'object' ? parsed.wishes : {},
        futureLetters:
          parsed.futureLetters && typeof parsed.futureLetters === 'object'
            ? parsed.futureLetters
            : {},
        referrals: parsed.referrals && typeof parsed.referrals === 'object' ? parsed.referrals : {},
        dailyProgress:
          parsed.dailyProgress && typeof parsed.dailyProgress === 'object'
            ? parsed.dailyProgress
            : {},
        reports: parsed.reports && typeof parsed.reports === 'object' ? parsed.reports : {},
        treeGifts: parsed.treeGifts && typeof parsed.treeGifts === 'object' ? parsed.treeGifts : {},
        musicTracks: tracks,
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        settings:
          parsed.settings && typeof parsed.settings === 'object'
            ? {
                revealAt: parsed.settings.revealAt || base.settings.revealAt,
                futureLetterUnlockAt:
                  parsed.settings.futureLetterUnlockAt || base.settings.futureLetterUnlockAt,
                announcementUz: String(parsed.settings.announcementUz || ''),
                activeMusicId:
                  typeof parsed.settings.activeMusicId === 'string'
                    ? parsed.settings.activeMusicId
                    : null,
                musicVersion:
                  typeof parsed.settings.musicVersion === 'number' &&
                  parsed.settings.musicVersion >= 1
                    ? parsed.settings.musicVersion
                    : 1,
                updatedAt: parsed.settings.updatedAt || base.settings.updatedAt,
              }
            : base.settings,
      };
    }
  } catch (err) {
    console.error('[DB] Failed to read app_db.json:', err instanceof Error ? err.message : err);
  }
  return defaultDatabase();
}

function saveDiskDb(): void {
  if (!memoryDb) return;
  ensureDataDirs();
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(memoryDb, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

// Legacy migration: import any tracks from old data/music/music_state.json if present
function readLegacyMusicState(): {
  activeTrackId: string | null;
  version: number;
  tracks: DbMusicTrack[];
} | null {
  const legacyPath = path.resolve(MUSIC_DIR, 'music_state.json');
  if (!fs.existsSync(legacyPath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(legacyPath, 'utf8')) as {
      activeTrackId?: string | null;
      version?: number;
      tracks?: Array<Partial<DbMusicTrack>>;
    };
    const tracks: DbMusicTrack[] = Array.isArray(raw.tracks)
      ? raw.tracks
          .filter((t) => t && typeof t.id === 'string' && typeof t.fileName === 'string')
          .map((t) => ({
            id: String(t.id),
            name: String(t.name || 'Yangi yil musiqasi'),
            fileName: String(t.fileName),
            mimeType: String(t.mimeType || 'audio/mpeg'),
            sizeBytes: Number(t.sizeBytes || 0),
            source: t.source === 'telegram_bot' ? 'telegram_bot' : 'admin_web',
            sourceType: t.sourceType === 'url' ? 'url' : 'upload',
            audioUrl: t.audioUrl || null,
            createdAt: typeof t.createdAt === 'string' ? t.createdAt : new Date().toISOString(),
          }))
      : [];
    return {
      activeTrackId: typeof raw.activeTrackId === 'string' ? raw.activeTrackId : null,
      version: typeof raw.version === 'number' && raw.version >= 1 ? raw.version : 1,
      tracks,
    };
  } catch {
    return null;
  }
}

async function runPgQuery<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  values?: unknown[],
  attempts = 3,
): Promise<pg.QueryResult<T>> {
  if (!pool) throw new Error('PostgreSQL pool is not initialized');
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await pool.query<T>(text, values);
      dbConnected = true;
      lastDbError = null;
      return res;
    } catch (err) {
      lastErr = err;
      const code = (err as { code?: string })?.code || '';
      const isTransient =
        code === 'ECONNRESET' ||
        code === 'ETIMEDOUT' ||
        code === 'ECONNREFUSED' ||
        code === '57P01' ||
        code === '53300' ||
        code === '08006' ||
        code === '08001';
      if (!isTransient || i === attempts - 1) {
        lastDbError = err instanceof Error ? err.message : String(err);
        if (isTransient) dbConnected = false;
        throw err;
      }
      await new Promise((r) => setTimeout(r, 400 * Math.pow(2, i)));
    }
  }
  throw lastErr;
}

async function runPostgresMigrations(): Promise<void> {
  // Strictly idempotent migrations — NEVER drop or truncate existing tables/data!
  await runPgQuery(`
    CREATE TABLE IF NOT EXISTS users (
      uid TEXT PRIMARY KEY,
      telegram_id TEXT UNIQUE NOT NULL,
      username TEXT,
      first_name TEXT,
      last_name TEXT,
      display_name TEXT NOT NULL,
      photo_url TEXT,
      referral_code TEXT NOT NULL,
      is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
      received_count INTEGER NOT NULL DEFAULT 0,
      sent_count INTEGER NOT NULL DEFAULT 0,
      referral_count INTEGER NOT NULL DEFAULT 0,
      preferred_track_id TEXT,
      music_muted BOOLEAN NOT NULL DEFAULT FALSE,
      music_volume DOUBLE PRECISION NOT NULL DEFAULT 0.55,
      language TEXT NOT NULL DEFAULT 'uz',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS wishes (
      id TEXT PRIMARY KEY,
      sender_id TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      slot SMALLINT NOT NULL CHECK (slot IN (1, 2)),
      sender_display_name TEXT NOT NULL,
      sender_username TEXT,
      identity_type TEXT NOT NULL CHECK (identity_type IN ('name', 'username')),
      recipient_display_name TEXT NOT NULL,
      wish_text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (sender_id, recipient_id, slot)
    );
    CREATE INDEX IF NOT EXISTS idx_wishes_recipient ON wishes (recipient_id);
    CREATE INDEX IF NOT EXISTS idx_wishes_sender ON wishes (sender_id);

    CREATE TABLE IF NOT EXISTS future_letters (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      letter_text TEXT NOT NULL,
      unlock_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS referrals (
      id TEXT PRIMARY KEY,
      inviter_id TEXT NOT NULL,
      invited_user_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS daily_progress (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      activity_key TEXT NOT NULL,
      completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      wish_id TEXT NOT NULL,
      reporter_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tree_gifts (
      id TEXT PRIMARY KEY,
      sender_id TEXT NOT NULL,
      sender_telegram_id TEXT NOT NULL,
      sender_username TEXT NOT NULL,
      sender_display_name TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      recipient_telegram_id TEXT NOT NULL,
      recipient_username TEXT NOT NULL,
      recipient_display_name TEXT NOT NULL,
      gift_model_id TEXT NOT NULL,
      gift_name TEXT NOT NULL,
      custom_message TEXT NOT NULL,
      pos_x DOUBLE PRECISION NOT NULL,
      pos_y DOUBLE PRECISION NOT NULL,
      pos_z DOUBLE PRECISION NOT NULL,
      rot_y DOUBLE PRECISION NOT NULL,
      slot_index INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS music_tracks (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'admin_web',
      source_type TEXT NOT NULL DEFAULT 'upload',
      audio_url TEXT,
      audio_data BYTEA,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      admin_id TEXT NOT NULL,
      action TEXT NOT NULL,
      target_id TEXT,
      note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      id TEXT PRIMARY KEY,
      reveal_at TIMESTAMPTZ NOT NULL,
      future_letter_unlock_at TIMESTAMPTZ NOT NULL,
      announcement_uz TEXT NOT NULL DEFAULT '',
      active_music_id TEXT,
      music_version INTEGER NOT NULL DEFAULT 1,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS processed_updates (
      update_id BIGINT PRIMARY KEY,
      processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Safe incremental column additions for older existing schemas
  await runPgQuery(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_track_id TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS music_muted BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS music_volume DOUBLE PRECISION NOT NULL DEFAULT 0.55;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'uz';
    ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS active_music_id TEXT;
    ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS music_version INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE music_tracks ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'upload';
    ALTER TABLE music_tracks ADD COLUMN IF NOT EXISTS audio_url TEXT;
    ALTER TABLE music_tracks ADD COLUMN IF NOT EXISTS audio_data BYTEA;
  `);

  // Ensure global settings row exists without overwriting existing data
  await runPgQuery(
    `INSERT INTO app_settings (id, reveal_at, future_letter_unlock_at, announcement_uz, music_version)
     VALUES ('global', $1, $2, '', 1)
     ON CONFLICT (id) DO NOTHING`,
    [DEFAULT_REVEAL_AT_ISO, DEFAULT_FUTURE_LETTER_UNLOCK_ISO],
  );
}

async function hydrateCacheFromPostgres(): Promise<AppDatabase> {
  const next = defaultDatabase();

  const [
    usersRes,
    wishesRes,
    lettersRes,
    refsRes,
    progRes,
    reportsRes,
    giftsRes,
    tracksRes,
    logsRes,
    settingsRes,
  ] = await Promise.all([
    runPgQuery('SELECT * FROM users'),
    runPgQuery('SELECT * FROM wishes'),
    runPgQuery('SELECT * FROM future_letters'),
    runPgQuery('SELECT * FROM referrals'),
    runPgQuery('SELECT * FROM daily_progress'),
    runPgQuery('SELECT * FROM reports'),
    runPgQuery('SELECT * FROM tree_gifts'),
    runPgQuery(
      'SELECT id, name, file_name, mime_type, size_bytes, source, source_type, audio_url, created_at FROM music_tracks ORDER BY created_at DESC',
    ),
    runPgQuery('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200'),
    runPgQuery("SELECT * FROM app_settings WHERE id = 'global'"),
  ]);

  for (const r of usersRes.rows) {
    next.users[r.uid] = {
      uid: r.uid,
      telegramId: r.telegram_id,
      username: r.username || undefined,
      firstName: r.first_name || undefined,
      lastName: r.last_name || undefined,
      displayName: r.display_name,
      photoUrl: r.photo_url || undefined,
      referralCode: r.referral_code,
      isBlocked: Boolean(r.is_blocked),
      receivedCount: Number(r.received_count || 0),
      sentCount: Number(r.sent_count || 0),
      referralCount: Number(r.referral_count || 0),
      preferredTrackId: r.preferred_track_id ?? null,
      musicMuted: Boolean(r.music_muted),
      musicVolume:
        typeof r.music_volume === 'number' && Number.isFinite(r.music_volume)
          ? r.music_volume
          : 0.55,
      language: r.language || 'uz',
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  for (const r of wishesRes.rows) {
    next.wishes[r.id] = {
      id: r.id,
      senderId: r.sender_id,
      recipientId: r.recipient_id,
      slot: r.slot === 2 ? 2 : 1,
      senderDisplayName: r.sender_display_name,
      senderUsername: r.sender_username || undefined,
      identityType: r.identity_type === 'username' ? 'username' : 'name',
      recipientDisplayName: r.recipient_display_name,
      wishText: r.wish_text,
      status: (r.status as DbWish['status']) || 'active',
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  for (const r of lettersRes.rows) {
    next.futureLetters[r.user_id] = {
      id: r.id,
      userId: r.user_id,
      title: r.title,
      letterText: r.letter_text,
      unlockAt: new Date(r.unlock_at).toISOString(),
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  for (const r of refsRes.rows) {
    next.referrals[r.id] = {
      id: r.id,
      inviterId: r.inviter_id,
      invitedUserId: r.invited_user_id,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  for (const r of progRes.rows) {
    next.dailyProgress[r.id] = {
      id: r.id,
      userId: r.user_id,
      activityKey: r.activity_key,
      completedAt: new Date(r.completed_at).toISOString(),
    };
  }

  for (const r of reportsRes.rows) {
    next.reports[r.id] = {
      id: r.id,
      wishId: r.wish_id,
      reporterId: r.reporter_id,
      reason: r.reason,
      status: (r.status as DbReport['status']) || 'open',
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  for (const r of giftsRes.rows) {
    next.treeGifts[r.id] = {
      id: r.id,
      senderId: r.sender_id,
      senderTelegramId: r.sender_telegram_id,
      senderUsername: r.sender_username,
      senderDisplayName: r.sender_display_name,
      recipientId: r.recipient_id,
      recipientTelegramId: r.recipient_telegram_id,
      recipientUsername: r.recipient_username,
      recipientDisplayName: r.recipient_display_name,
      giftModelId: r.gift_model_id,
      giftName: r.gift_name,
      customMessage: r.custom_message,
      posX: Number(r.pos_x),
      posY: Number(r.pos_y),
      posZ: Number(r.pos_z),
      rotY: Number(r.rot_y),
      slotIndex: Number(r.slot_index),
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  next.musicTracks = tracksRes.rows.map((r) => ({
    id: r.id,
    name: r.name,
    fileName: r.file_name,
    mimeType: r.mime_type,
    sizeBytes: Number(r.size_bytes || 0),
    source: r.source === 'telegram_bot' ? 'telegram_bot' : 'admin_web',
    sourceType: r.source_type === 'url' ? 'url' : 'upload',
    audioUrl: r.audio_url || null,
    createdAt: new Date(r.created_at).toISOString(),
  }));

  next.auditLogs = logsRes.rows.map((r) => ({
    id: r.id,
    adminId: r.admin_id,
    action: r.action,
    targetId: r.target_id || undefined,
    note: r.note || undefined,
    createdAt: new Date(r.created_at).toISOString(),
  }));

  if (settingsRes.rows[0]) {
    const s = settingsRes.rows[0];
    next.settings = {
      revealAt: new Date(s.reveal_at).toISOString(),
      futureLetterUnlockAt: new Date(s.future_letter_unlock_at).toISOString(),
      announcementUz: s.announcement_uz || '',
      activeMusicId:
        s.active_music_id && next.musicTracks.some((t) => t.id === s.active_music_id)
          ? s.active_music_id
          : null,
      musicVersion: Number(s.music_version || 1),
      updatedAt: new Date(s.updated_at).toISOString(),
    };
  }

  return next;
}

export async function initDb(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    ensureDataDirs();
    const databaseUrl = resolveDatabaseUrl();

    if (databaseUrl) {
      const renderInternalHost = getRenderInternalHostname(databaseUrl);
      if (renderInternalHost && !isRunningOnRender()) {
        const hint = `Render internal hostname "${renderInternalHost}" is only reachable inside Render. Use the External Database URL (with .render.com domain) outside Render.`;
        lastDbError = hint;
        console.warn(`[DB] ${hint} Using local disk store until configured.`);
      } else {
        try {
          pool = new Pool({
            connectionString: databaseUrl,
            ssl: shouldUseSsl(databaseUrl),
            max: 12,
            idleTimeoutMillis: 30_000,
            connectionTimeoutMillis: 10_000,
          });
          pool.on('error', (err) => {
            console.error('[DB] PostgreSQL pool error:', err.message);
            dbConnected = false;
            lastDbError = err.message;
          });

          await runPostgresMigrations();
          memoryDb = await hydrateCacheFromPostgres();
          storageEngine = 'postgres';
          dbConnected = true;
          lastDbError = null;
          console.log(
            `[DB] PostgreSQL connected & migrated (users: ${Object.keys(memoryDb.users).length}, wishes: ${Object.keys(memoryDb.wishes).length}, music: ${memoryDb.musicTracks.length}).`,
          );
          return;
        } catch (err) {
          const code = (err as { code?: string })?.code || '';
          const msg = err instanceof Error ? err.message : String(err);
          const safeMsg =
            code === 'ENOTFOUND'
              ? `${msg} (verify DATABASE_URL hostname; on Render, use the External Database URL when connecting from outside Render)`
              : msg;
          lastDbError = safeMsg;
          console.error('[DB] PostgreSQL initialization failed:', safeMsg);
          if (process.env.NODE_ENV === 'production') {
            console.error('[DB] Falling back to disk store until PostgreSQL recovers.');
          }
          pool?.end().catch(() => undefined);
          pool = null;
        }
      }
    }

    // Disk fallback (local preview / environments without DATABASE_URL)
    storageEngine = 'disk';
    dbConnected = true;
    memoryDb = loadDiskDb();

    // Seamlessly import legacy music_state.json tracks once if disk musicTracks is empty
    if (memoryDb.musicTracks.length === 0) {
      const legacy = readLegacyMusicState();
      if (legacy && legacy.tracks.length > 0) {
        memoryDb.musicTracks = legacy.tracks;
        memoryDb.settings.activeMusicId = legacy.activeTrackId;
        memoryDb.settings.musicVersion = Math.max(memoryDb.settings.musicVersion, legacy.version);
      }
    }
    saveDiskDb();
    console.log(
      `[DB] Local disk store active at data/app_db.json (users: ${Object.keys(memoryDb.users).length}, music: ${memoryDb.musicTracks.length}). Set DATABASE_URL for permanent PostgreSQL storage.`,
    );
  })();
  return initPromise;
}

export function getDb(): AppDatabase {
  if (!memoryDb) {
    memoryDb = loadDiskDb();
  }
  return memoryDb;
}

export function saveDb(): void {
  if (storageEngine === 'disk') {
    saveDiskDb();
  }
}

export function makeTelegramUid(telegramId: string | number): string {
  const clean = String(telegramId).replace(/\D/g, '');
  if (!clean) throw new Error('Invalid Telegram ID');
  return `tg_${clean}`;
}

// ---- Durable Entity Write Helpers (PostgreSQL verified before resolving!) ----

export async function saveUser(user: DbUser): Promise<void> {
  const db = getDb();
  db.users[user.uid] = user;
  if (storageEngine === 'postgres' && pool) {
    await runPgQuery(
      `INSERT INTO users (
        uid, telegram_id, username, first_name, last_name, display_name, photo_url,
        referral_code, is_blocked, received_count, sent_count, referral_count,
        preferred_track_id, music_muted, music_volume, language, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
      ON CONFLICT (uid) DO UPDATE SET
        telegram_id = EXCLUDED.telegram_id,
        username = EXCLUDED.username,
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        display_name = EXCLUDED.display_name,
        photo_url = EXCLUDED.photo_url,
        referral_code = EXCLUDED.referral_code,
        is_blocked = EXCLUDED.is_blocked,
        received_count = EXCLUDED.received_count,
        sent_count = EXCLUDED.sent_count,
        referral_count = EXCLUDED.referral_count,
        preferred_track_id = EXCLUDED.preferred_track_id,
        music_muted = EXCLUDED.music_muted,
        music_volume = EXCLUDED.music_volume,
        language = EXCLUDED.language,
        updated_at = EXCLUDED.updated_at`,
      [
        user.uid,
        user.telegramId,
        user.username || null,
        user.firstName || null,
        user.lastName || null,
        user.displayName,
        user.photoUrl || null,
        user.referralCode,
        Boolean(user.isBlocked),
        user.receivedCount,
        user.sentCount,
        user.referralCount,
        user.preferredTrackId ?? null,
        Boolean(user.musicMuted),
        typeof user.musicVolume === 'number' ? user.musicVolume : 0.55,
        user.language || 'uz',
        user.createdAt,
        user.updatedAt,
      ],
    );
  } else {
    saveDiskDb();
  }
}

export async function upsertTelegramUser(input: {
  telegramId: string | number;
  firstName?: string;
  lastName?: string;
  username?: string;
  photoUrl?: string;
}): Promise<{ user: DbUser; created: boolean }> {
  const db = getDb();
  const tgId = String(input.telegramId).replace(/\D/g, '');
  if (!tgId) throw new Error('Invalid Telegram ID');
  const uid = `tg_${tgId}`;
  const now = new Date().toISOString();

  const first = (input.firstName || '').trim().slice(0, 100);
  const last = (input.lastName || '').trim().slice(0, 100);
  const uname = (input.username || '').trim().replace(/^@/, '').slice(0, 64);
  const photo = (input.photoUrl || '').trim().slice(0, 500);
  const computedName =
    [first, last].filter(Boolean).join(' ').trim() ||
    (uname ? `@${uname}` : `Telegram ${tgId.slice(-4)}`);

  const existing = db.users[uid];
  if (existing) {
    existing.telegramId = tgId;
    if (first) existing.firstName = first;
    if (last) existing.lastName = last;
    if (uname) existing.username = uname;
    if (photo && /^https?:\/\//i.test(photo)) existing.photoUrl = photo;
    if (!existing.displayName && computedName) existing.displayName = computedName.slice(0, 120);
    existing.updatedAt = now;
    await saveUser(existing);
    return { user: existing, created: false };
  }

  const created: DbUser = {
    uid,
    telegramId: tgId,
    username: uname || undefined,
    firstName: first || undefined,
    lastName: last || undefined,
    displayName: computedName.slice(0, 120),
    photoUrl: photo && /^https?:\/\//i.test(photo) ? photo : undefined,
    referralCode: uid,
    isBlocked: false,
    receivedCount: 0,
    sentCount: 0,
    referralCount: 0,
    preferredTrackId: null,
    musicMuted: false,
    musicVolume: 0.55,
    language: 'uz',
    createdAt: now,
    updatedAt: now,
  };
  await saveUser(created);
  return { user: created, created: true };
}

export async function saveWishAndCounters(wish: DbWish, sender: DbUser, recipient: DbUser): Promise<void> {
  const db = getDb();
  if (storageEngine === 'postgres' && pool) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO wishes (
          id, sender_id, recipient_id, slot, sender_display_name, sender_username,
          identity_type, recipient_display_name, wish_text, status, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          wish.id,
          wish.senderId,
          wish.recipientId,
          wish.slot,
          wish.senderDisplayName,
          wish.senderUsername || null,
          wish.identityType,
          wish.recipientDisplayName,
          wish.wishText,
          wish.status,
          wish.createdAt,
        ],
      );
      await client.query(
        'UPDATE users SET received_count = received_count + 1, updated_at = $2 WHERE uid = $1',
        [recipient.uid, wish.createdAt],
      );
      await client.query(
        'UPDATE users SET sent_count = sent_count + 1, updated_at = $2 WHERE uid = $1',
        [sender.uid, wish.createdAt],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }
  db.wishes[wish.id] = wish;
  recipient.receivedCount += 1;
  recipient.updatedAt = wish.createdAt;
  sender.sentCount += 1;
  sender.updatedAt = wish.createdAt;
  if (storageEngine !== 'postgres') saveDiskDb();
}

export async function deleteWishAndAdjustCounters(wishId: string, reportId?: string): Promise<boolean> {
  const db = getDb();
  const wish = db.wishes[wishId];
  if (!wish) return false;
  const now = new Date().toISOString();

  if (storageEngine === 'postgres' && pool) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM wishes WHERE id = $1', [wishId]);
      await client.query(
        'UPDATE users SET received_count = GREATEST(0, received_count - 1), updated_at = $2 WHERE uid = $1',
        [wish.recipientId, now],
      );
      await client.query(
        'UPDATE users SET sent_count = GREATEST(0, sent_count - 1), updated_at = $2 WHERE uid = $1',
        [wish.senderId, now],
      );
      if (reportId) {
        await client.query("UPDATE reports SET status = 'resolved' WHERE id = $1", [reportId]);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  delete db.wishes[wishId];
  if (db.users[wish.recipientId]) {
    db.users[wish.recipientId].receivedCount = Math.max(
      0,
      db.users[wish.recipientId].receivedCount - 1,
    );
    db.users[wish.recipientId].updatedAt = now;
  }
  if (db.users[wish.senderId]) {
    db.users[wish.senderId].sentCount = Math.max(0, db.users[wish.senderId].sentCount - 1);
    db.users[wish.senderId].updatedAt = now;
  }
  if (reportId && db.reports[reportId]) {
    db.reports[reportId].status = 'resolved';
  }
  if (storageEngine !== 'postgres') saveDiskDb();
  return true;
}

export async function saveReport(report: DbReport, wish: DbWish): Promise<void> {
  const db = getDb();
  if (storageEngine === 'postgres' && pool) {
    await runPgQuery(
      `INSERT INTO reports (id, wish_id, reporter_id, reason, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status`,
      [report.id, report.wishId, report.reporterId, report.reason, report.status, report.createdAt],
    );
    await runPgQuery("UPDATE wishes SET status = 'reported' WHERE id = $1", [wish.id]);
  }
  db.reports[report.id] = report;
  wish.status = 'reported';
  if (storageEngine !== 'postgres') saveDiskDb();
}

export async function updateReportStatus(reportId: string, status: DbReport['status']): Promise<void> {
  const db = getDb();
  if (storageEngine === 'postgres' && pool) {
    await runPgQuery('UPDATE reports SET status = $2 WHERE id = $1', [reportId, status]);
  }
  if (db.reports[reportId]) db.reports[reportId].status = status;
  if (storageEngine !== 'postgres') saveDiskDb();
}

export async function saveTreeGift(gift: DbTreeGift): Promise<void> {
  const db = getDb();
  if (storageEngine === 'postgres' && pool) {
    await runPgQuery(
      `INSERT INTO tree_gifts (
        id, sender_id, sender_telegram_id, sender_username, sender_display_name,
        recipient_id, recipient_telegram_id, recipient_username, recipient_display_name,
        gift_model_id, gift_name, custom_message, pos_x, pos_y, pos_z, rot_y, slot_index, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [
        gift.id,
        gift.senderId,
        gift.senderTelegramId,
        gift.senderUsername,
        gift.senderDisplayName,
        gift.recipientId,
        gift.recipientTelegramId,
        gift.recipientUsername,
        gift.recipientDisplayName,
        gift.giftModelId,
        gift.giftName,
        gift.customMessage,
        gift.posX,
        gift.posY,
        gift.posZ,
        gift.rotY,
        gift.slotIndex,
        gift.createdAt,
      ],
    );
  }
  db.treeGifts[gift.id] = gift;
  if (storageEngine !== 'postgres') saveDiskDb();
}

export async function deleteTreeGiftRecord(giftId: string): Promise<boolean> {
  const db = getDb();
  if (!db.treeGifts[giftId]) return false;
  if (storageEngine === 'postgres' && pool) {
    await runPgQuery('DELETE FROM tree_gifts WHERE id = $1', [giftId]);
  }
  delete db.treeGifts[giftId];
  if (storageEngine !== 'postgres') saveDiskDb();
  return true;
}

export async function saveFutureLetterRecord(letter: DbFutureLetter): Promise<void> {
  const db = getDb();
  if (storageEngine === 'postgres' && pool) {
    await runPgQuery(
      `INSERT INTO future_letters (id, user_id, title, letter_text, unlock_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (user_id) DO UPDATE SET
         title = EXCLUDED.title,
         letter_text = EXCLUDED.letter_text,
         unlock_at = EXCLUDED.unlock_at,
         updated_at = EXCLUDED.updated_at`,
      [
        letter.id,
        letter.userId,
        letter.title,
        letter.letterText,
        letter.unlockAt,
        letter.createdAt,
        letter.updatedAt,
      ],
    );
  }
  db.futureLetters[letter.userId] = letter;
  if (storageEngine !== 'postgres') saveDiskDb();
}

export async function saveReferralRecord(referral: DbReferral, inviter: DbUser): Promise<boolean> {
  const db = getDb();
  if (db.referrals[referral.id]) return false;
  if (storageEngine === 'postgres' && pool) {
    const res = await runPgQuery(
      `INSERT INTO referrals (id, inviter_id, invited_user_id, created_at)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [referral.id, referral.inviterId, referral.invitedUserId, referral.createdAt],
    );
    if (res.rowCount === 0) return false;
    await runPgQuery(
      'UPDATE users SET referral_count = referral_count + 1, updated_at = $2 WHERE uid = $1',
      [inviter.uid, referral.createdAt],
    );
  }
  db.referrals[referral.id] = referral;
  inviter.referralCount += 1;
  inviter.updatedAt = referral.createdAt;
  if (storageEngine !== 'postgres') saveDiskDb();
  return true;
}

export async function saveDailyProgressRecord(progress: DbDailyProgress): Promise<void> {
  const db = getDb();
  if (db.dailyProgress[progress.id]) return;
  if (storageEngine === 'postgres' && pool) {
    await runPgQuery(
      `INSERT INTO daily_progress (id, user_id, activity_key, completed_at)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (id) DO NOTHING`,
      [progress.id, progress.userId, progress.activityKey, progress.completedAt],
    );
  }
  db.dailyProgress[progress.id] = progress;
  if (storageEngine !== 'postgres') saveDiskDb();
}

export async function saveSettingsRecord(settings: DbAppSettings): Promise<void> {
  const db = getDb();
  if (storageEngine === 'postgres' && pool) {
    await runPgQuery(
      `INSERT INTO app_settings (id, reveal_at, future_letter_unlock_at, announcement_uz, active_music_id, music_version, updated_at)
       VALUES ('global', $1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET
         reveal_at = EXCLUDED.reveal_at,
         future_letter_unlock_at = EXCLUDED.future_letter_unlock_at,
         announcement_uz = EXCLUDED.announcement_uz,
         active_music_id = EXCLUDED.active_music_id,
         music_version = EXCLUDED.music_version,
         updated_at = EXCLUDED.updated_at`,
      [
        settings.revealAt,
        settings.futureLetterUnlockAt,
        settings.announcementUz,
        settings.activeMusicId,
        settings.musicVersion,
        settings.updatedAt,
      ],
    );
  }
  db.settings = settings;
  if (storageEngine !== 'postgres') saveDiskDb();
}

export async function addAuditLog(
  adminId: string,
  action: string,
  targetId?: string,
  note?: string,
): Promise<void> {
  const db = getDb();
  const entry: DbAuditLog = {
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    adminId,
    action: action.slice(0, 100),
    targetId: targetId?.slice(0, 200),
    note: note?.slice(0, 400),
    createdAt: new Date().toISOString(),
  };
  if (storageEngine === 'postgres' && pool) {
    try {
      await runPgQuery(
        `INSERT INTO audit_logs (id, admin_id, action, target_id, note, created_at)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [entry.id, entry.adminId, entry.action, entry.targetId || null, entry.note || null, entry.createdAt],
      );
    } catch (err) {
      console.error('[DB] Failed to persist audit log:', err instanceof Error ? err.message : err);
    }
  }
  db.auditLogs.unshift(entry);
  if (db.auditLogs.length > 200) db.auditLogs.length = 200;
  if (storageEngine !== 'postgres') saveDiskDb();
}

// ---- Music Persistence (PostgreSQL BYTEA / URL + Disk Fallback) ----

export async function insertMusicTrack(track: DbMusicTrack, audioData?: Buffer | null): Promise<void> {
  const db = getDb();
  if (storageEngine === 'postgres' && pool) {
    await runPgQuery(
      `INSERT INTO music_tracks (
        id, name, file_name, mime_type, size_bytes, source, source_type, audio_url, audio_data, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        track.id,
        track.name,
        track.fileName,
        track.mimeType,
        track.sizeBytes,
        track.source,
        track.sourceType,
        track.audioUrl || null,
        audioData || null,
        track.createdAt,
      ],
    );
  } else if (track.sourceType === 'upload' && audioData) {
    ensureDataDirs();
    const safeBase = path.basename(track.fileName);
    const dest = path.resolve(MUSIC_DIR, safeBase);
    if (!dest.startsWith(MUSIC_DIR + path.sep)) {
      throw new Error('Unsafe audio path');
    }
    fs.writeFileSync(dest, audioData);
  }
  db.musicTracks.unshift(track);
  if (storageEngine !== 'postgres') saveDiskDb();
}

export async function renameMusicTrack(trackId: string, nextName: string): Promise<DbMusicTrack | null> {
  const db = getDb();
  const track = db.musicTracks.find((t) => t.id === trackId);
  if (!track) return null;
  if (storageEngine === 'postgres' && pool) {
    await runPgQuery('UPDATE music_tracks SET name = $2 WHERE id = $1', [trackId, nextName]);
  }
  track.name = nextName;
  if (storageEngine !== 'postgres') saveDiskDb();
  return track;
}

export async function deleteMusicTrackRecord(trackId: string): Promise<DbMusicTrack | null> {
  const db = getDb();
  const idx = db.musicTracks.findIndex((t) => t.id === trackId);
  if (idx === -1) return null;
  const [removed] = db.musicTracks.splice(idx, 1);
  if (storageEngine === 'postgres' && pool) {
    await runPgQuery('DELETE FROM music_tracks WHERE id = $1', [trackId]);
  }
  if (removed.sourceType === 'upload' && removed.fileName) {
    const safeBase = path.basename(removed.fileName);
    const fp = path.resolve(MUSIC_DIR, safeBase);
    if (fp.startsWith(MUSIC_DIR + path.sep) && fs.existsSync(fp)) {
      try {
        fs.unlinkSync(fp);
      } catch {
        // ignore missing local file
      }
    }
  }
  if (storageEngine !== 'postgres') saveDiskDb();
  return removed;
}

export async function loadMusicBinary(
  track: DbMusicTrack,
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (track.sourceType !== 'upload') return null;
  if (storageEngine === 'postgres' && pool) {
    const res = await runPgQuery<{ audio_data: Buffer | null; mime_type: string }>(
      'SELECT audio_data, mime_type FROM music_tracks WHERE id = $1',
      [track.id],
    );
    const row = res.rows[0];
    if (row?.audio_data && Buffer.isBuffer(row.audio_data)) {
      return { buffer: row.audio_data, mimeType: row.mime_type || track.mimeType || 'audio/mpeg' };
    }
  }
  const safeBase = path.basename(track.fileName);
  const fp = path.resolve(MUSIC_DIR, safeBase);
  if (fp.startsWith(MUSIC_DIR + path.sep) && fs.existsSync(fp)) {
    return { buffer: fs.readFileSync(fp), mimeType: track.mimeType || 'audio/mpeg' };
  }
  return null;
}

// Persistent Telegram update deduplication across server restarts
export async function claimTelegramUpdateId(updateId: number): Promise<boolean> {
  if (storageEngine === 'postgres' && pool) {
    try {
      const res = await runPgQuery(
        `INSERT INTO processed_updates (update_id, processed_at)
         VALUES ($1, NOW())
         ON CONFLICT (update_id) DO NOTHING
         RETURNING update_id`,
        [updateId],
        1,
      );
      return (res.rowCount || 0) > 0;
    } catch {
      return true;
    }
  }
  return true;
}
