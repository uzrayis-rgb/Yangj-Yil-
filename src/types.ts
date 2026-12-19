export type VillageModal =
  | null
  | 'leaderboard'
  | 'wishes'
  | 'send'
  | 'gifts'
  | 'future'
  | 'countdown'
  | 'info'
  | 'activities'
  | 'profile'
  | 'admin';

export interface ServerTimeSync {
  serverOffsetMs: number;
  revealAtMs: number;
  futureLetterUnlockAtMs: number;
  isRevealed: boolean;
  tashkentFormatted: string;
  botUsername: string | null;
  synced: boolean;
}

export interface UserProfile {
  uid: string;
  email?: string;
  telegramId?: string;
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
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface WishItem {
  id: string;
  senderId: string;
  recipientId: string;
  slot: 1 | 2;
  senderDisplayName: string;
  senderUsername?: string;
  identityType: 'name' | 'username';
  recipientDisplayName: string;
  status: 'active' | 'reported' | 'deleted';
  createdAt: Date | null;
  wishText?: string; // Only populated when server/Firestore allows read
  isLocked?: boolean;
}

export interface TreeGiftItem {
  id: string;
  senderId: string;
  senderTelegramId?: string;
  senderUsername: string;
  senderDisplayName: string;
  recipientId: string;
  recipientTelegramId?: string;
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
  createdAt: Date | null;
}

export interface FutureLetterItem {
  id: string;
  userId: string;
  title: string;
  unlockAt: Date;
  isUnlocked: boolean;
  createdAt: Date | null;
  letterText?: string;
}

export interface ReportItem {
  id: string;
  wishId: string;
  reporterId: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: Date | null;
}

export interface MusicTrackInfo {
  id: string;
  name: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  source: 'admin_web' | 'telegram_bot';
  url: string;
  createdAt: string;
}

export interface ActiveMusicResponse {
  activeTrack: MusicTrackInfo | null;
  version: number;
  updatedAt: string | null;
  defaultBuiltin: boolean;
}

export interface AppSettings {
  revealAt: Date;
  futureLetterUnlockAt: Date;
  announcementUz: string;
  activeMusicId?: string;
  activeMusicName?: string;
  activeMusicUrl?: string;
  musicVersion?: number;
  updatedAt: Date | null;
}

export interface AuditLogItem {
  id: string;
  adminId: string;
  action: string;
  targetId?: string;
  note?: string;
  createdAt: Date | null;
}

export interface ActivityDefinition {
  key: string;
  title: string;
  description: string;
  actionModal: VillageModal;
}

export const ADMIN_EMAIL = 'uzrayis@gmail.com';
export const DEFAULT_REVEAL_ISO = '2026-12-31T19:00:00.000Z'; // 2027-01-01 00:00:00 Asia/Tashkent
export const DEFAULT_FUTURE_ISO = '2027-12-31T19:00:00.000Z'; // 2028-01-01 00:00:00 Asia/Tashkent

export const LOCKED_WISH_NOTICE_UZ =
  "🎁 SIZGA YANGI YIL UCHUN TILAKLAR KELDI!\nKimlar sizga tilak yuborganini ko'rishingiz mumkin.\nAmmo ularning nima yozganini hozircha bilolmaysiz.\nBARCHA TILAKLAR 1-YANVAR SOAT 00:00 DA OCHILADI! 🎄";

export const DAILY_ACTIVITIES: ActivityDefinition[] = [
  {
    key: 'visit_village',
    title: "Qishki qishloqni kashf eting",
    description: "3D qishloqdagi bezaklar va ob'ektlarni tomosha qiling.",
    actionModal: 'info',
  },
  {
    key: 'send_wish',
    title: "Do'stingizga tilak yuboring",
    description: "Sehrli pochta qutisi orqali samimiy Yangi yil tilagini yozing.",
    actionModal: 'send',
  },
  {
    key: 'share_link',
    title: "Shaxsiy havolangizni ulashing",
    description: "Do'stlaringizni taklif qiling va ko'proq tilak to'plang.",
    actionModal: 'profile',
  },
  {
    key: 'future_letter',
    title: "Kelajakdagi o'zingizga xat",
    description: "2028-yil 1-yanvarda ochiladigan shaxsiy maktubingizni muhrlang.",
    actionModal: 'future',
  },
  {
    key: 'check_leaderboard',
    title: "Reyting jadvalini ko'ring",
    description: "Eng ko'p tilak olgan ishtirokchilar o'rinlari bilan tanishing.",
    actionModal: 'leaderboard',
  },
];

export function buildShareMessage(link: string): string {
  return [
    "🎄 Senga Yangi yil tilagi yubormoqchiman!",
    "Menga ham tilak yubor, balki bu yilgi eng chiroyli tilak sendan bo'lar!",
    "🎁 Mening maxsus havolam:",
    link,
    "Eslatma: Barcha tilaklar 1-yanvar soat 00:00 da ochiladi!",
  ].join('\n');
}

export function formatUzDateTime(date: Date | null | undefined): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('uz-UZ', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}
