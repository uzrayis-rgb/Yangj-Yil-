import { apiFetch, clearSessionToken, setSessionToken } from './session.ts';
import {
  DEFAULT_FUTURE_ISO,
  DEFAULT_REVEAL_ISO,
  type AppSettings,
  type AuditLogItem,
  type FutureLetterItem,
  type ReportItem,
  type TreeGiftItem,
  type UserPreferences,
  type UserProfile,
  type WishItem,
} from '../types.ts';

function toDateOrNull(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Date) return val;
  if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function mapProfile(data: Record<string, unknown>): UserProfile {
  return {
    uid: String(data.uid || ''),
    telegramId: typeof data.telegramId === 'string' ? data.telegramId : undefined,
    username: typeof data.username === 'string' ? data.username : undefined,
    firstName: typeof data.firstName === 'string' ? data.firstName : undefined,
    lastName: typeof data.lastName === 'string' ? data.lastName : undefined,
    displayName: String(data.displayName || 'Telegram foydalanuvchi'),
    photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : undefined,
    referralCode: String(data.referralCode || data.uid || ''),
    isBlocked: Boolean(data.isBlocked),
    receivedCount: Number(data.receivedCount || 0),
    sentCount: Number(data.sentCount || 0),
    referralCount: Number(data.referralCount || 0),
    createdAt: toDateOrNull(data.createdAt),
    updatedAt: toDateOrNull(data.updatedAt),
  };
}

function mapTreeGift(data: Record<string, unknown>): TreeGiftItem {
  return {
    id: String(data.id || ''),
    senderId: String(data.senderId || ''),
    senderTelegramId: typeof data.senderTelegramId === 'string' ? data.senderTelegramId : undefined,
    senderUsername: String(data.senderUsername || 'Ishtirokchi'),
    senderDisplayName: String(data.senderDisplayName || 'Ishtirokchi'),
    recipientId: String(data.recipientId || ''),
    recipientTelegramId:
      typeof data.recipientTelegramId === 'string' ? data.recipientTelegramId : undefined,
    recipientUsername: String(data.recipientUsername || 'Ishtirokchi'),
    recipientDisplayName: String(data.recipientDisplayName || 'Ishtirokchi'),
    giftModelId: String(data.giftModelId || 'gift_red_box'),
    giftName: String(data.giftName || "Sovg'a"),
    customMessage: String(data.customMessage || ''),
    posX: Number(data.posX || 0),
    posY: Number(data.posY || 0.12),
    posZ: Number(data.posZ || 2.2),
    rotY: Number(data.rotY || 0),
    slotIndex: Number(data.slotIndex || 0),
    createdAt: toDateOrNull(data.createdAt),
  };
}

// ---- Telegram-Only Authentication ----
export async function authenticateWithTelegramInitData(initData: string): Promise<{
  profile: UserProfile;
  preferences?: UserPreferences;
  isAdmin: boolean;
  startParam: string | null;
}> {
  const res = await apiFetch<{
    ok: boolean;
    token: string;
    profile: Record<string, unknown>;
    preferences?: UserPreferences;
    isAdmin: boolean;
    startParam: string | null;
  }>('/api/telegram/auth', {
    method: 'POST',
    body: JSON.stringify({ initData }),
  });
  setSessionToken(res.token);
  return {
    profile: mapProfile(res.profile),
    preferences: res.preferences,
    isAdmin: Boolean(res.isAdmin),
    startParam: res.startParam || null,
  };
}

export async function fetchCurrentSession(): Promise<{
  profile: UserProfile;
  preferences?: UserPreferences;
  isAdmin: boolean;
} | null> {
  try {
    const res = await apiFetch<{
      ok: boolean;
      profile: Record<string, unknown>;
      preferences?: UserPreferences;
      isAdmin: boolean;
    }>('/api/auth/me');
    if (!res.ok) return null;
    return {
      profile: mapProfile(res.profile),
      preferences: res.preferences,
      isAdmin: Boolean(res.isAdmin),
    };
  } catch {
    return null;
  }
}

export async function fetchUserPreferences(): Promise<UserPreferences | null> {
  try {
    const res = await apiFetch<{ preferences: UserPreferences }>('/api/preferences');
    return res.preferences || null;
  } catch {
    return null;
  }
}

export async function saveUserPreferences(patch: Partial<UserPreferences>): Promise<UserPreferences | null> {
  try {
    const res = await apiFetch<{ ok: boolean; preferences: UserPreferences }>('/api/preferences', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return res.preferences || null;
  } catch {
    return null;
  }
}

export async function signOutTelegram(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  clearSessionToken();
}

// ---- Profile / Leaderboard / Referrals ----
export async function updateOwnProfile(
  _uid: string,
  patch: { displayName: string; username?: string },
): Promise<UserProfile> {
  const res = await apiFetch<{ ok: boolean; profile: Record<string, unknown> }>('/api/users/me', {
    method: 'PATCH',
    body: JSON.stringify({ displayName: patch.displayName }),
  });
  return mapProfile(res.profile);
}

export async function getPublicProfileByRefOrUid(refOrUid: string): Promise<UserProfile | null> {
  try {
    const res = await apiFetch<{ user: Record<string, unknown> | null }>(
      `/api/users/lookup/${encodeURIComponent(refOrUid)}`,
    );
    return res.user ? mapProfile(res.user) : null;
  } catch {
    return null;
  }
}

export async function recordReferral(inviterCode: string, _invitedUserId: string): Promise<void> {
  try {
    await apiFetch('/api/referrals', {
      method: 'POST',
      body: JSON.stringify({ inviterCode }),
    });
  } catch {
    // ignore non-fatal
  }
}

export async function fetchLeaderboard(maxCount = 50): Promise<UserProfile[]> {
  const res = await apiFetch<{ users: Record<string, unknown>[] }>(
    `/api/users/leaderboard?limit=${encodeURIComponent(String(maxCount))}`,
  );
  return (res.users || []).map(mapProfile);
}

export async function fetchRecipientsList(_maxCount = 60): Promise<UserProfile[]> {
  const res = await apiFetch<{ users: Record<string, unknown>[] }>('/api/users/recipients');
  return (res.users || []).map(mapProfile);
}

// ---- Wishes (Server-Enforced Reveal Lock & 2-Wish Limit) ----
export async function countWishesSentToRecipient(
  _senderId: string,
  recipientId: string,
): Promise<{ used: number; remaining: number; nextSlot: 1 | 2 | null }> {
  return apiFetch(`/api/wishes/remaining/${encodeURIComponent(recipientId)}`);
}

export async function sendWishAtomic(params: {
  senderId: string;
  recipientId: string;
  recipientDisplayName: string;
  senderDisplayName: string;
  senderUsername?: string;
  identityType: 'name' | 'username';
  wishText: string;
}): Promise<{ wishId: string; slot: 1 | 2 }> {
  return apiFetch('/api/wishes', {
    method: 'POST',
    body: JSON.stringify({
      recipientId: params.recipientId,
      identityType: params.identityType,
      senderDisplayName: params.senderDisplayName,
      wishText: params.wishText,
    }),
  });
}

export async function fetchMyReceivedWishes(
  _uid: string,
  _canAttemptSecretRead: boolean,
): Promise<WishItem[]> {
  const res = await apiFetch<{ wishes: Record<string, unknown>[] }>('/api/wishes/received');
  return (res.wishes || []).map((d) => ({
    id: String(d.id),
    senderId: String(d.senderId),
    recipientId: String(d.recipientId),
    slot: d.slot === 2 ? 2 : 1,
    senderDisplayName: String(d.senderDisplayName || 'Ishtirokchi'),
    senderUsername: typeof d.senderUsername === 'string' ? d.senderUsername : undefined,
    identityType: d.identityType === 'username' ? 'username' : 'name',
    recipientDisplayName: String(d.recipientDisplayName || ''),
    status: (d.status as WishItem['status']) || 'active',
    createdAt: toDateOrNull(d.createdAt),
    wishText: typeof d.wishText === 'string' ? d.wishText : undefined,
    isLocked: Boolean(d.isLocked),
  }));
}

export async function fetchMySentWishes(_uid: string): Promise<WishItem[]> {
  const res = await apiFetch<{ wishes: Record<string, unknown>[] }>('/api/wishes/sent');
  return (res.wishes || []).map((d) => ({
    id: String(d.id),
    senderId: String(d.senderId),
    recipientId: String(d.recipientId),
    slot: d.slot === 2 ? 2 : 1,
    senderDisplayName: String(d.senderDisplayName || ''),
    senderUsername: typeof d.senderUsername === 'string' ? d.senderUsername : undefined,
    identityType: d.identityType === 'username' ? 'username' : 'name',
    recipientDisplayName: String(d.recipientDisplayName || ''),
    status: (d.status as WishItem['status']) || 'active',
    createdAt: toDateOrNull(d.createdAt),
    wishText: typeof d.wishText === 'string' ? d.wishText : undefined,
    isLocked: false,
  }));
}

export async function reportWish(wishId: string, _reporterId: string, reason: string): Promise<void> {
  await apiFetch(`/api/wishes/${encodeURIComponent(wishId)}/report`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

// ---- Future Letters ----
export async function saveFutureLetter(
  _uid: string,
  title: string,
  letterText: string,
  _unlockAtDate: Date,
): Promise<void> {
  await apiFetch('/api/future-letter', {
    method: 'PUT',
    body: JSON.stringify({ title, letterText }),
  });
}

export async function fetchMyFutureLetter(
  _uid: string,
  _nowMs: number,
): Promise<FutureLetterItem | null> {
  const res = await apiFetch<{ letter: Record<string, unknown> | null }>('/api/future-letter');
  if (!res.letter) return null;
  const d = res.letter;
  return {
    id: String(d.id),
    userId: String(d.userId),
    title: String(d.title || 'Kelajakdagi menga maktub'),
    unlockAt: toDateOrNull(d.unlockAt) || new Date(DEFAULT_FUTURE_ISO),
    isUnlocked: Boolean(d.isUnlocked),
    createdAt: toDateOrNull(d.createdAt),
    letterText: typeof d.letterText === 'string' ? d.letterText : undefined,
  };
}

// ---- Daily Activities ----
export async function fetchDailyProgress(_uid: string): Promise<Set<string>> {
  try {
    const res = await apiFetch<{ completedKeys: string[] }>('/api/activities');
    return new Set(res.completedKeys || []);
  } catch {
    return new Set();
  }
}

export async function completeActivity(_uid: string, activityKey: string): Promise<void> {
  try {
    await apiFetch(`/api/activities/${encodeURIComponent(activityKey)}`, { method: 'POST' });
  } catch {
    // ignore if unauthenticated
  }
}

// ---- App Settings ----
export async function fetchAppSettings(): Promise<AppSettings> {
  try {
    const res = await apiFetch<{ settings: Record<string, unknown> }>('/api/settings');
    const data = res.settings || {};
    return {
      revealAt: toDateOrNull(data.revealAt) || new Date(DEFAULT_REVEAL_ISO),
      futureLetterUnlockAt: toDateOrNull(data.futureLetterUnlockAt) || new Date(DEFAULT_FUTURE_ISO),
      announcementUz: String(data.announcementUz || ''),
      updatedAt: toDateOrNull(data.updatedAt),
    };
  } catch {
    return {
      revealAt: new Date(DEFAULT_REVEAL_ISO),
      futureLetterUnlockAt: new Date(DEFAULT_FUTURE_ISO),
      announcementUz: '',
      updatedAt: null,
    };
  }
}

// ---- Admin Operations ----
export async function fetchAdminOverview() {
  const data = await apiFetch<{
    profiles: Record<string, unknown>[];
    wishes: Record<string, unknown>[];
    reports: Record<string, unknown>[];
    auditLogs: Record<string, unknown>[];
    settings: Record<string, unknown>;
    stats: {
      totalUsers: number;
      activeUsers: number;
      totalWishes: number;
      totalReferrals: number;
      openReports: number;
    };
  }>('/api/admin/overview');

  return {
    profiles: (data.profiles || []).map(mapProfile),
    wishes: (data.wishes || []).map((d) => ({
      id: String(d.id),
      senderId: String(d.senderId),
      recipientId: String(d.recipientId),
      slot: d.slot === 2 ? 2 : 1,
      senderDisplayName: String(d.senderDisplayName || ''),
      senderUsername: typeof d.senderUsername === 'string' ? d.senderUsername : undefined,
      identityType: d.identityType === 'username' ? 'username' : 'name',
      recipientDisplayName: String(d.recipientDisplayName || ''),
      status: (d.status as WishItem['status']) || 'active',
      createdAt: toDateOrNull(d.createdAt),
    })) as WishItem[],
    reports: (data.reports || []).map((d) => ({
      id: String(d.id),
      wishId: String(d.wishId),
      reporterId: String(d.reporterId),
      reason: String(d.reason || ''),
      status: (d.status as ReportItem['status']) || 'open',
      createdAt: toDateOrNull(d.createdAt),
    })) as ReportItem[],
    auditLogs: (data.auditLogs || []).map((d) => ({
      id: String(d.id),
      adminId: String(d.adminId),
      action: String(d.action),
      targetId: typeof d.targetId === 'string' ? d.targetId : undefined,
      note: typeof d.note === 'string' ? d.note : undefined,
      createdAt: toDateOrNull(d.createdAt),
    })) as AuditLogItem[],
    settings: {
      revealAt: toDateOrNull(data.settings?.revealAt) || new Date(DEFAULT_REVEAL_ISO),
      futureLetterUnlockAt:
        toDateOrNull(data.settings?.futureLetterUnlockAt) || new Date(DEFAULT_FUTURE_ISO),
      announcementUz: String(data.settings?.announcementUz || ''),
      updatedAt: toDateOrNull(data.settings?.updatedAt),
    } as AppSettings,
    stats: data.stats,
  };
}

export async function adminToggleBlockUser(
  _adminId: string,
  targetUid: string,
  nextBlocked: boolean,
) {
  await apiFetch(`/api/admin/users/${encodeURIComponent(targetUid)}/block`, {
    method: 'POST',
    body: JSON.stringify({ isBlocked: nextBlocked }),
  });
}

export async function adminDeleteWish(_adminId: string, wishId: string, reportId?: string) {
  const qs = reportId ? `?reportId=${encodeURIComponent(reportId)}` : '';
  await apiFetch(`/api/admin/wishes/${encodeURIComponent(wishId)}${qs}`, { method: 'DELETE' });
}

export async function adminDismissReport(_adminId: string, reportId: string) {
  await apiFetch(`/api/admin/reports/${encodeURIComponent(reportId)}/dismiss`, {
    method: 'POST',
  });
}

export async function adminSaveSettings(
  _adminId: string,
  params: { revealAt: Date; futureLetterUnlockAt: Date; announcementUz: string },
) {
  await apiFetch('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({
      revealAt: params.revealAt.toISOString(),
      futureLetterUnlockAt: params.futureLetterUnlockAt.toISOString(),
      announcementUz: params.announcementUz,
    }),
  });
}

// ---- Real-Time 3D Tree Gifts ----
export async function fetchTreeGifts(): Promise<TreeGiftItem[]> {
  const res = await apiFetch<{ gifts: Record<string, unknown>[] }>('/api/tree-gifts');
  return (res.gifts || []).map(mapTreeGift);
}

export function subscribeTreeGifts(
  onUpdate: (gifts: TreeGiftItem[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  let active = true;
  fetchTreeGifts()
    .then((list) => {
      if (active) onUpdate(list);
    })
    .catch((err) => onError?.(err));

  let es: EventSource | null = null;
  if (typeof EventSource !== 'undefined') {
    es = new EventSource('/api/events');
    es.addEventListener('tree_gifts', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          gifts?: Record<string, unknown>[];
        };
        if (active && Array.isArray(parsed.gifts)) {
          onUpdate(parsed.gifts.map(mapTreeGift));
        }
      } catch {
        // ignore parse error
      }
    });
  }

  // Gentle fallback sync every 30s in case SSE drops through a proxy
  const poll = window.setInterval(() => {
    fetchTreeGifts()
      .then((list) => {
        if (active) onUpdate(list);
      })
      .catch(() => undefined);
  }, 30_000);

  return () => {
    active = false;
    es?.close();
    window.clearInterval(poll);
  };
}

export async function sendTreeGift(params: {
  sender: UserProfile;
  recipient: UserProfile;
  giftModelId: string;
  customMessage: string;
  existingCount: number;
  usedSlots: number[];
}): Promise<TreeGiftItem> {
  const res = await apiFetch<{ ok: boolean; gift: Record<string, unknown> }>('/api/tree-gifts', {
    method: 'POST',
    body: JSON.stringify({
      recipientId: params.recipient.uid,
      giftModelId: params.giftModelId,
      customMessage: params.customMessage,
    }),
  });
  return mapTreeGift(res.gift);
}

export async function adminDeleteTreeGift(_adminId: string, giftDocId: string) {
  await apiFetch(`/api/admin/tree-gifts/${encodeURIComponent(giftDocId)}`, {
    method: 'DELETE',
  });
}
