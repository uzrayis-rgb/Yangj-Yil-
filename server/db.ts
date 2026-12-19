import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const DB_PATH = path.resolve(DATA_DIR, 'app_db.json');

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

export interface AppDatabase {
  users: Record<string, DbUser>;
  wishes: Record<string, DbWish>;
  futureLetters: Record<string, DbFutureLetter>;
  referrals: Record<string, DbReferral>;
  dailyProgress: Record<string, DbDailyProgress>;
  reports: Record<string, DbReport>;
  treeGifts: Record<string, DbTreeGift>;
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
    auditLogs: [],
    settings: {
      revealAt: DEFAULT_REVEAL_AT_ISO,
      futureLetterUnlockAt: DEFAULT_FUTURE_LETTER_UNLOCK_ISO,
      announcementUz: '',
      updatedAt: now,
    },
  };
}

let memoryDb: AppDatabase | null = null;

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function getDb(): AppDatabase {
  if (memoryDb) return memoryDb;
  ensureDataDir();
  try {
    if (fs.existsSync(DB_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8')) as Partial<AppDatabase>;
      const base = defaultDatabase();
      memoryDb = {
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
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        settings:
          parsed.settings && typeof parsed.settings === 'object'
            ? {
                revealAt: parsed.settings.revealAt || base.settings.revealAt,
                futureLetterUnlockAt:
                  parsed.settings.futureLetterUnlockAt || base.settings.futureLetterUnlockAt,
                announcementUz: String(parsed.settings.announcementUz || ''),
                updatedAt: parsed.settings.updatedAt || base.settings.updatedAt,
              }
            : base.settings,
      };
      return memoryDb;
    }
  } catch (err) {
    console.error('Failed to read app_db.json, initializing fresh store:', err);
  }
  memoryDb = defaultDatabase();
  saveDb();
  return memoryDb;
}

export function saveDb(): void {
  if (!memoryDb) return;
  ensureDataDir();
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(memoryDb, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function makeTelegramUid(telegramId: string | number): string {
  const clean = String(telegramId).replace(/\D/g, '');
  if (!clean) throw new Error('Invalid Telegram ID');
  return `tg_${clean}`;
}

export function upsertTelegramUser(input: {
  telegramId: string | number;
  firstName?: string;
  lastName?: string;
  username?: string;
  photoUrl?: string;
}): { user: DbUser; created: boolean } {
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
    saveDb();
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
    createdAt: now,
    updatedAt: now,
  };
  db.users[uid] = created;
  saveDb();
  return { user: created, created: true };
}

export function addAuditLog(adminId: string, action: string, targetId?: string, note?: string) {
  const db = getDb();
  db.auditLogs.unshift({
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    adminId,
    action: action.slice(0, 100),
    targetId: targetId?.slice(0, 200),
    note: note?.slice(0, 400),
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 200) {
    db.auditLogs.length = 200;
  }
  saveDb();
}
