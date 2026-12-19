import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  deleteDoc,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import {
  DEFAULT_FUTURE_ISO,
  DEFAULT_REVEAL_ISO,
  type AppSettings,
  type AuditLogItem,
  type FutureLetterItem,
  type ReportItem,
  type TreeGiftItem,
  type UserProfile,
  type WishItem,
} from '../types.ts';
import { computeNonOverlappingGiftPosition, getGiftById } from '../data/giftsCatalog.ts';

function toDateOrNull(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  if (typeof val === 'string') {
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function makeReferralCode(uid: string): string {
  return uid.slice(0, 12).replace(/[^a-zA-Z0-9_\-]/g, '');
}

function mapProfile(id: string, data: Record<string, unknown>): UserProfile {
  return {
    uid: String(data.uid || id),
    email: typeof data.email === 'string' ? data.email : undefined,
    telegramId: typeof data.telegramId === 'string' ? data.telegramId : undefined,
    username: typeof data.username === 'string' ? data.username : undefined,
    firstName: typeof data.firstName === 'string' ? data.firstName : undefined,
    lastName: typeof data.lastName === 'string' ? data.lastName : undefined,
    displayName: String(data.displayName || 'Ishtirokchi'),
    photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : undefined,
    referralCode: String(data.referralCode || makeReferralCode(id)),
    isBlocked: Boolean(data.isBlocked),
    receivedCount: Number(data.receivedCount || 0),
    sentCount: Number(data.sentCount || 0),
    referralCount: Number(data.referralCount || 0),
    createdAt: toDateOrNull(data.createdAt),
    updatedAt: toDateOrNull(data.updatedAt),
  };
}

export async function ensureUserProfile(
  user: User,
  telegramMeta?: { telegramId?: string; username?: string; firstName?: string; lastName?: string; photoUrl?: string },
): Promise<UserProfile> {
  const userRef = doc(db, 'users', user.uid);
  const publicRef = doc(db, 'public_profiles', user.uid);

  try {
    const existing = await getDoc(userRef);
    const baseName =
      telegramMeta?.firstName
        ? [telegramMeta.firstName, telegramMeta.lastName].filter(Boolean).join(' ').trim()
        : user.displayName?.trim() || user.email?.split('@')[0] || 'Foydalanuvchi';

    const cleanDisplayName = baseName.slice(0, 120) || 'Foydalanuvchi';
    const refCode = makeReferralCode(user.uid);

    if (!existing.exists()) {
      const batch = writeBatch(db);
      const userData: Record<string, unknown> = {
        uid: user.uid,
        displayName: cleanDisplayName,
        referralCode: refCode,
        isBlocked: false,
        receivedCount: 0,
        sentCount: 0,
        referralCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (user.email) userData.email = user.email.slice(0, 200);
      if (user.photoURL || telegramMeta?.photoUrl) {
        userData.photoUrl = (telegramMeta?.photoUrl || user.photoURL || '').slice(0, 500);
      }
      if (telegramMeta?.telegramId) userData.telegramId = telegramMeta.telegramId.slice(0, 64);
      if (telegramMeta?.username) userData.username = telegramMeta.username.slice(0, 64);
      if (telegramMeta?.firstName) userData.firstName = telegramMeta.firstName.slice(0, 100);
      if (telegramMeta?.lastName) userData.lastName = telegramMeta.lastName.slice(0, 100);

      const publicData: Record<string, unknown> = {
        uid: user.uid,
        displayName: cleanDisplayName,
        referralCode: refCode,
        isBlocked: false,
        receivedCount: 0,
        sentCount: 0,
        referralCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (userData.photoUrl) publicData.photoUrl = userData.photoUrl;
      if (userData.telegramId) publicData.telegramId = userData.telegramId;
      if (userData.username) publicData.username = userData.username;

      batch.set(userRef, userData);
      batch.set(publicRef, publicData);
      await batch.commit();

      const fresh = await getDoc(publicRef);
      return mapProfile(user.uid, { ...userData, ...(fresh.data() || {}) });
    }

    // Update Telegram metadata if newly verified
    const current = existing.data() as Record<string, unknown>;
    const updates: Record<string, unknown> = {};
    if (telegramMeta?.telegramId && !current.telegramId) {
      updates.telegramId = telegramMeta.telegramId.slice(0, 64);
    }
    if (telegramMeta?.username && current.username !== telegramMeta.username) {
      updates.username = telegramMeta.username.slice(0, 64);
    }
    if (Object.keys(updates).length > 0) {
      const batch = writeBatch(db);
      batch.update(userRef, { ...updates, updatedAt: serverTimestamp() });
      batch.update(publicRef, { ...updates, updatedAt: serverTimestamp() });
      await batch.commit();
    }

    const pubSnap = await getDoc(publicRef);
    const merged = { ...current, ...(pubSnap.exists() ? pubSnap.data() : {}) };
    return mapProfile(user.uid, merged);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function updateOwnProfile(uid: string, patch: { displayName: string; username?: string }) {
  const cleanName = patch.displayName.trim().slice(0, 120);
  const cleanUser = patch.username?.trim().replace(/^@/, '').slice(0, 64) || '';
  if (!cleanName) {
    throw new Error("Ism bo'sh bo'lishi mumkin emas.");
  }
  try {
    const batch = writeBatch(db);
    const payload: Record<string, unknown> = {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    };
    if (cleanUser) payload.username = cleanUser;
    batch.update(doc(db, 'users', uid), payload);
    batch.update(doc(db, 'public_profiles', uid), payload);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function getPublicProfileByRefOrUid(refOrUid: string): Promise<UserProfile | null> {
  const clean = refOrUid.trim();
  if (!clean) return null;
  try {
    // Direct UID lookup first
    if (/^[a-zA-Z0-9_\-]{3,128}$/.test(clean)) {
      const snap = await getDoc(doc(db, 'public_profiles', clean));
      if (snap.exists()) return mapProfile(snap.id, snap.data() as Record<string, unknown>);
    }

    // Lookup by referralCode
    const byCode = await getDocs(
      query(collection(db, 'public_profiles'), where('referralCode', '==', clean), where('isBlocked', '==', false), limit(1)),
    );
    if (!byCode.empty) {
      const d = byCode.docs[0];
      return mapProfile(d.id, d.data() as Record<string, unknown>);
    }

    // Lookup by telegramId
    const byTg = await getDocs(
      query(collection(db, 'public_profiles'), where('telegramId', '==', clean), where('isBlocked', '==', false), limit(1)),
    );
    if (!byTg.empty) {
      const d = byTg.docs[0];
      return mapProfile(d.id, d.data() as Record<string, unknown>);
    }
    return null;
  } catch (error) {
    console.error('Failed to look up recipient:', error);
    return null;
  }
}

export async function recordReferral(inviterId: string, invitedUserId: string): Promise<void> {
  if (!inviterId || !invitedUserId || inviterId === invitedUserId) return;
  const referralId = `${inviterId}__${invitedUserId}`;
  const refDoc = doc(db, 'referrals', referralId);
  try {
    const existing = await getDoc(refDoc);
    if (existing.exists()) return;
    const inviterSnap = await getDoc(doc(db, 'public_profiles', inviterId));
    if (!inviterSnap.exists()) return;

    const batch = writeBatch(db);
    batch.set(refDoc, {
      inviterId,
      invitedUserId,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'public_profiles', inviterId), {
      referralCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    // Non-fatal if already recorded
    console.warn('Referral record skipped:', error);
  }
}

export async function fetchLeaderboard(maxCount = 50): Promise<UserProfile[]> {
  try {
    const q = query(
      collection(db, 'public_profiles'),
      where('isBlocked', '==', false),
      orderBy('receivedCount', 'desc'),
      limit(maxCount),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapProfile(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'public_profiles');
  }
}

export async function fetchRecipientsList(maxCount = 40): Promise<UserProfile[]> {
  try {
    const q = query(
      collection(db, 'public_profiles'),
      where('isBlocked', '==', false),
      limit(maxCount),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapProfile(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  } catch (error) {
    console.error('Recipient list error:', error);
    return [];
  }
}

export async function countWishesSentToRecipient(senderId: string, recipientId: string): Promise<{ usedSlots: number[]; remaining: number }> {
  const usedSlots: number[] = [];
  try {
    const s1 = await getDoc(doc(db, 'wishes', `${senderId}__${recipientId}__1`));
    if (s1.exists()) usedSlots.push(1);
    const s2 = await getDoc(doc(db, 'wishes', `${senderId}__${recipientId}__2`));
    if (s2.exists()) usedSlots.push(2);
    return { usedSlots, remaining: Math.max(0, 2 - usedSlots.length) };
  } catch (error) {
    console.warn('Could not check existing wish slots:', error);
    return { usedSlots: [], remaining: 2 };
  }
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
  if (params.senderId === params.recipientId) {
    throw new Error("O'zingizga tilak yuborishingiz mumkin emas. Do'stingizni tanlang!");
  }
  const cleanText = params.wishText.trim();
  if (cleanText.length < 2 || cleanText.length > 800) {
    throw new Error("Tilak matni 2 dan 800 tagacha belgidan iborat bo'lishi kerak.");
  }
  const cleanSenderName = params.senderDisplayName.trim().slice(0, 100);
  if (!cleanSenderName) {
    throw new Error("Yuboruvchi ismi yoki Telegram username ko'rsatilishi shart.");
  }

  // Server-side moderation check
  const modRes = await fetch('/api/wishes/moderate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: cleanText }),
  });
  const modData = (await modRes.json()) as { allowed?: boolean; error?: string };
  if (!modRes.ok || !modData.allowed) {
    throw new Error(modData.error || "Tilak matni qoidalarga mos kelmadi.");
  }

  const { usedSlots } = await countWishesSentToRecipient(params.senderId, params.recipientId);
  let slot: 1 | 2 | null = null;
  if (!usedSlots.includes(1)) slot = 1;
  else if (!usedSlots.includes(2)) slot = 2;

  if (!slot) {
    throw new Error("Siz ushbu foydalanuvchiga maksimal 2 ta tilak yuborib bo'lgansiz.");
  }

  const wishId = `${params.senderId}__${params.recipientId}__${slot}`;
  const wishRef = doc(db, 'wishes', wishId);
  const secretRef = doc(db, 'wishes', wishId, 'secret', 'content');
  const recPubRef = doc(db, 'public_profiles', params.recipientId);
  const senderUserRef = doc(db, 'users', params.senderId);
  const senderPubRef = doc(db, 'public_profiles', params.senderId);

  try {
    const batch = writeBatch(db);
    const metaPayload: Record<string, unknown> = {
      senderId: params.senderId,
      recipientId: params.recipientId,
      slot,
      senderDisplayName: cleanSenderName,
      identityType: params.identityType,
      recipientDisplayName: params.recipientDisplayName.trim().slice(0, 120),
      status: 'active',
      createdAt: serverTimestamp(),
    };
    if (params.senderUsername) {
      metaPayload.senderUsername = params.senderUsername.replace(/^@/, '').slice(0, 64);
    }

    batch.set(wishRef, metaPayload);
    batch.set(secretRef, {
      senderId: params.senderId,
      recipientId: params.recipientId,
      wishText: cleanText,
      createdAt: serverTimestamp(),
    });
    batch.update(recPubRef, {
      receivedCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    batch.update(senderUserRef, {
      sentCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    batch.update(senderPubRef, {
      sentCount: increment(1),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return { wishId, slot };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `wishes/${wishId}`);
  }
}

export async function fetchMyReceivedWishes(uid: string, canAttemptSecretRead: boolean): Promise<WishItem[]> {
  try {
    const q = query(
      collection(db, 'wishes'),
      where('recipientId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100),
    );
    const snap = await getDocs(q);
    const items: WishItem[] = [];

    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      if (data.status === 'deleted') continue;

      const item: WishItem = {
        id: d.id,
        senderId: String(data.senderId),
        recipientId: String(data.recipientId),
        slot: data.slot === 2 ? 2 : 1,
        senderDisplayName: String(data.senderDisplayName || 'Ishtirokchi'),
        senderUsername: typeof data.senderUsername === 'string' ? data.senderUsername : undefined,
        identityType: data.identityType === 'username' ? 'username' : 'name',
        recipientDisplayName: String(data.recipientDisplayName || ''),
        status: (data.status as WishItem['status']) || 'active',
        createdAt: toDateOrNull(data.createdAt),
        isLocked: true,
      };

      // Only attempt reading secret content once reveal time is reached (Firestore enforces server-side!)
      if (canAttemptSecretRead) {
        try {
          const secSnap = await getDoc(doc(db, 'wishes', d.id, 'secret', 'content'));
          if (secSnap.exists()) {
            item.wishText = String(secSnap.data().wishText || '');
            item.isLocked = false;
          }
        } catch {
          // Server security rule correctly denied early access
          item.isLocked = true;
        }
      }

      items.push(item);
    }

    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'wishes');
  }
}

export async function fetchMySentWishes(uid: string): Promise<WishItem[]> {
  try {
    const q = query(
      collection(db, 'wishes'),
      where('senderId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    const items: WishItem[] = [];
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      let text: string | undefined;
      try {
        const sec = await getDoc(doc(db, 'wishes', d.id, 'secret', 'content'));
        if (sec.exists()) text = String(sec.data().wishText || '');
      } catch {
        // ignore
      }
      items.push({
        id: d.id,
        senderId: String(data.senderId),
        recipientId: String(data.recipientId),
        slot: data.slot === 2 ? 2 : 1,
        senderDisplayName: String(data.senderDisplayName || ''),
        senderUsername: typeof data.senderUsername === 'string' ? data.senderUsername : undefined,
        identityType: data.identityType === 'username' ? 'username' : 'name',
        recipientDisplayName: String(data.recipientDisplayName || ''),
        status: (data.status as WishItem['status']) || 'active',
        createdAt: toDateOrNull(data.createdAt),
        wishText: text,
        isLocked: false,
      });
    }
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'wishes');
  }
}

export async function reportWish(wishId: string, reporterId: string, reason: string): Promise<void> {
  const cleanReason = reason.trim().slice(0, 400);
  if (cleanReason.length < 3) {
    throw new Error("Shikoyat sababi kamida 3 ta belgidan iborat bo'lishi kerak.");
  }
  const reportId = `${reporterId}_${Date.now()}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'reports', reportId), {
      wishId,
      reporterId,
      reason: cleanReason,
      status: 'open',
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'wishes', wishId), { status: 'reported' });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `reports/${reportId}`);
  }
}

export async function saveFutureLetter(
  uid: string,
  title: string,
  letterText: string,
  unlockAtDate: Date,
): Promise<void> {
  const cleanTitle = title.trim().slice(0, 120);
  const cleanBody = letterText.trim().slice(0, 2500);
  if (!cleanTitle || cleanBody.length < 5) {
    throw new Error("Sarlavha va kamida 5 belgidan iborat maktub matnini kiriting.");
  }
  const metaRef = doc(db, 'future_letters', uid);
  const secRef = doc(db, 'future_letters', uid, 'secret', 'content');
  try {
    const unlockTs = Timestamp.fromDate(unlockAtDate);
    const batch = writeBatch(db);
    batch.set(metaRef, {
      userId: uid,
      title: cleanTitle,
      unlockAt: unlockTs,
      isUnlocked: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(secRef, {
      userId: uid,
      letterText: cleanBody,
      unlockAt: unlockTs,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `future_letters/${uid}`);
  }
}

export async function fetchMyFutureLetter(uid: string, nowMs: number): Promise<FutureLetterItem | null> {
  try {
    const snap = await getDoc(doc(db, 'future_letters', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    const unlockAt = toDateOrNull(data.unlockAt) || new Date(DEFAULT_FUTURE_ISO);
    const item: FutureLetterItem = {
      id: snap.id,
      userId: String(data.userId),
      title: String(data.title || 'Kelajakdagi menga maktub'),
      unlockAt,
      isUnlocked: Boolean(data.isUnlocked) || nowMs >= unlockAt.getTime(),
      createdAt: toDateOrNull(data.createdAt),
    };
    if (nowMs >= unlockAt.getTime()) {
      try {
        const sec = await getDoc(doc(db, 'future_letters', uid, 'secret', 'content'));
        if (sec.exists()) {
          item.letterText = String(sec.data().letterText || '');
          item.isUnlocked = true;
        }
      } catch {
        item.isUnlocked = false;
      }
    }
    return item;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `future_letters/${uid}`);
  }
}

export async function fetchDailyProgress(uid: string): Promise<Set<string>> {
  try {
    const q = query(collection(db, 'daily_progress'), where('userId', '==', uid), limit(25));
    const snap = await getDocs(q);
    return new Set(snap.docs.map((d) => String(d.data().activityKey)));
  } catch (error) {
    console.warn('Daily progress load failed:', error);
    return new Set();
  }
}

export async function completeActivity(uid: string, activityKey: string): Promise<void> {
  if (!auth.currentUser) return;
  const docId = `${uid}__${activityKey}`;
  try {
    const ref = doc(db, 'daily_progress', docId);
    const existing = await getDoc(ref);
    if (existing.exists()) return;
    await setDoc(ref, {
      userId: uid,
      activityKey,
      completedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Activity completion skipped:', error);
  }
}

export async function fetchAppSettings(): Promise<AppSettings> {
  try {
    const snap = await getDoc(doc(db, 'app_settings', 'global'));
    if (!snap.exists()) {
      return {
        revealAt: new Date(DEFAULT_REVEAL_ISO),
        futureLetterUnlockAt: new Date(DEFAULT_FUTURE_ISO),
        announcementUz: '',
        updatedAt: null,
      };
    }
    const data = snap.data() as Record<string, unknown>;
    return {
      revealAt: toDateOrNull(data.revealAt) || new Date(DEFAULT_REVEAL_ISO),
      futureLetterUnlockAt: toDateOrNull(data.futureLetterUnlockAt) || new Date(DEFAULT_FUTURE_ISO),
      announcementUz: String(data.announcementUz || ''),
      activeMusicId: typeof data.activeMusicId === 'string' ? data.activeMusicId : undefined,
      activeMusicName: typeof data.activeMusicName === 'string' ? data.activeMusicName : undefined,
      activeMusicUrl: typeof data.activeMusicUrl === 'string' ? data.activeMusicUrl : undefined,
      musicVersion: typeof data.musicVersion === 'number' ? data.musicVersion : undefined,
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
async function writeAuditLog(adminId: string, action: string, targetId?: string, note?: string) {
  try {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await setDoc(doc(db, 'audit_logs', id), {
      adminId,
      action: action.slice(0, 100),
      targetId: targetId?.slice(0, 200) || '',
      note: note?.slice(0, 400) || '',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log write failed:', err);
  }
}

export async function fetchAdminOverview() {
  try {
    const [profilesSnap, wishesSnap, reportsSnap, logsSnap, settings] = await Promise.all([
      getDocs(query(collection(db, 'public_profiles'), limit(200))),
      getDocs(query(collection(db, 'wishes'), limit(300))),
      getDocs(query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(100))),
      getDocs(query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(50))),
      fetchAppSettings(),
    ]);

    const profiles = profilesSnap.docs.map((d) => mapProfile(d.id, d.data() as Record<string, unknown>));
    const wishes = wishesSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        senderId: String(data.senderId),
        recipientId: String(data.recipientId),
        slot: data.slot === 2 ? 2 : 1,
        senderDisplayName: String(data.senderDisplayName || ''),
        senderUsername: typeof data.senderUsername === 'string' ? data.senderUsername : undefined,
        identityType: data.identityType === 'username' ? 'username' : 'name',
        recipientDisplayName: String(data.recipientDisplayName || ''),
        status: (data.status as WishItem['status']) || 'active',
        createdAt: toDateOrNull(data.createdAt),
      } as WishItem;
    });
    const reports: ReportItem[] = reportsSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        wishId: String(data.wishId),
        reporterId: String(data.reporterId),
        reason: String(data.reason || ''),
        status: (data.status as ReportItem['status']) || 'open',
        createdAt: toDateOrNull(data.createdAt),
      };
    });
    const auditLogs: AuditLogItem[] = logsSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        adminId: String(data.adminId),
        action: String(data.action),
        targetId: typeof data.targetId === 'string' ? data.targetId : undefined,
        note: typeof data.note === 'string' ? data.note : undefined,
        createdAt: toDateOrNull(data.createdAt),
      };
    });

    const totalReferrals = profiles.reduce((acc, p) => acc + p.referralCount, 0);
    return {
      profiles,
      wishes,
      reports,
      auditLogs,
      settings,
      stats: {
        totalUsers: profiles.length,
        activeUsers: profiles.filter((p) => !p.isBlocked && (p.sentCount > 0 || p.receivedCount > 0)).length,
        totalWishes: wishes.filter((w) => w.status !== 'deleted').length,
        totalReferrals,
        openReports: reports.filter((r) => r.status === 'open').length,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin_overview');
  }
}

export async function adminToggleBlockUser(adminId: string, targetUid: string, nextBlocked: boolean) {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'public_profiles', targetUid), {
      isBlocked: nextBlocked,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', targetUid), {
      isBlocked: nextBlocked,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    await writeAuditLog(adminId, nextBlocked ? 'BLOCK_USER' : 'UNBLOCK_USER', targetUid);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `public_profiles/${targetUid}`);
  }
}

export async function adminDeleteWish(adminId: string, wishId: string, reportId?: string) {
  try {
    await deleteDoc(doc(db, 'wishes', wishId, 'secret', 'content')).catch(() => undefined);
    await deleteDoc(doc(db, 'wishes', wishId));
    if (reportId) {
      await updateDoc(doc(db, 'reports', reportId), { status: 'resolved' });
    }
    await writeAuditLog(adminId, 'DELETE_WISH', wishId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `wishes/${wishId}`);
  }
}

export async function adminDismissReport(adminId: string, reportId: string) {
  try {
    await updateDoc(doc(db, 'reports', reportId), { status: 'dismissed' });
    await writeAuditLog(adminId, 'DISMISS_REPORT', reportId);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
  }
}

export async function adminSaveSettings(
  adminId: string,
  params: { revealAt: Date; futureLetterUnlockAt: Date; announcementUz: string },
) {
  try {
    const existing = await fetchAppSettings();
    const payload: Record<string, unknown> = {
      revealAt: Timestamp.fromDate(params.revealAt),
      futureLetterUnlockAt: Timestamp.fromDate(params.futureLetterUnlockAt),
      announcementUz: params.announcementUz.trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    };
    if (existing.activeMusicId) payload.activeMusicId = existing.activeMusicId;
    if (existing.activeMusicName) payload.activeMusicName = existing.activeMusicName;
    if (existing.activeMusicUrl) payload.activeMusicUrl = existing.activeMusicUrl;
    if (typeof existing.musicVersion === 'number') payload.musicVersion = existing.musicVersion;
    await setDoc(doc(db, 'app_settings', 'global'), payload);
    await writeAuditLog(adminId, 'UPDATE_SETTINGS', 'global', params.announcementUz.slice(0, 120));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'app_settings/global');
  }
}

export async function adminSyncMusicMetadata(
  adminId: string,
  params: { activeMusicId: string | null; activeMusicName: string | null; activeMusicUrl: string | null; musicVersion: number },
) {
  try {
    const existing = await fetchAppSettings();
    const payload: Record<string, unknown> = {
      revealAt: Timestamp.fromDate(existing.revealAt),
      futureLetterUnlockAt: Timestamp.fromDate(existing.futureLetterUnlockAt),
      announcementUz: existing.announcementUz,
      musicVersion: params.musicVersion,
      updatedAt: serverTimestamp(),
    };
    if (params.activeMusicId && params.activeMusicName && params.activeMusicUrl) {
      payload.activeMusicId = params.activeMusicId.slice(0, 80);
      payload.activeMusicName = params.activeMusicName.slice(0, 160);
      payload.activeMusicUrl = params.activeMusicUrl.slice(0, 400);
    }
    await setDoc(doc(db, 'app_settings', 'global'), payload);
    await writeAuditLog(
      adminId,
      params.activeMusicId ? 'UPDATE_MUSIC' : 'RESET_MUSIC',
      params.activeMusicId || 'builtin',
      params.activeMusicName || 'Standart Yangi yil instrumental',
    );
  } catch (error) {
    console.warn('Music metadata sync to Firestore skipped:', error);
  }
}

// ---- Real-Time 3D Gifts Under the Christmas Tree ----
function mapTreeGift(id: string, data: Record<string, unknown>): TreeGiftItem {
  return {
    id,
    senderId: String(data.senderId || ''),
    senderTelegramId: typeof data.senderTelegramId === 'string' ? data.senderTelegramId : undefined,
    senderUsername: String(data.senderUsername || 'Ishtirokchi'),
    senderDisplayName: String(data.senderDisplayName || 'Ishtirokchi'),
    recipientId: String(data.recipientId || ''),
    recipientTelegramId: typeof data.recipientTelegramId === 'string' ? data.recipientTelegramId : undefined,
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

export function subscribeTreeGifts(
  onUpdate: (gifts: TreeGiftItem[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(
    collection(db, 'tree_gifts'),
    where('slotIndex', '>=', 0),
    orderBy('slotIndex', 'asc'),
    limit(120),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => mapTreeGift(d.id, d.data() as Record<string, unknown>));
      onUpdate(list);
    },
    (err) => {
      console.error('Tree gifts snapshot error:', err);
      onError?.(err);
    },
  );
}

export async function sendTreeGift(params: {
  sender: UserProfile;
  recipient: UserProfile;
  giftModelId: string;
  customMessage: string;
  existingCount: number;
  usedSlots: number[];
}): Promise<TreeGiftItem> {
  const giftDef = getGiftById(params.giftModelId);
  const cleanMessage = params.customMessage.trim().slice(0, 600);
  if (cleanMessage.length < 1) {
    throw new Error("Iltimos, sovg'a uchun xabaringizni yozing.");
  }

  // Server-side moderation check
  const modRes = await fetch('/api/wishes/moderate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: cleanMessage }),
  });
  const modData = (await modRes.json()) as { allowed?: boolean; error?: string };
  if (!modRes.ok || !modData.allowed) {
    throw new Error(modData.error || "Xabar matni qoidalarga mos kelmadi.");
  }

  // Choose next free non-overlapping slot around the central tree
  const taken = new Set(params.usedSlots);
  let slotIndex = params.existingCount;
  for (let i = 0; i < params.usedSlots.length + 10; i++) {
    if (!taken.has(i)) {
      slotIndex = i;
      break;
    }
  }
  const pos = computeNonOverlappingGiftPosition(slotIndex);

  const giftDocId = `g_${Date.now()}_${params.sender.uid.slice(0, 6)}_${slotIndex}`;
  const senderUser = (params.sender.username || params.sender.displayName.replace(/\s+/g, '_')).replace(/^@/, '').slice(0, 80);
  const recUser = (params.recipient.username || params.recipient.displayName.replace(/\s+/g, '_')).replace(/^@/, '').slice(0, 80);

  const payload: Record<string, unknown> = {
    senderId: params.sender.uid,
    senderUsername: senderUser,
    senderDisplayName: params.sender.displayName.slice(0, 120),
    recipientId: params.recipient.uid,
    recipientUsername: recUser,
    recipientDisplayName: params.recipient.displayName.slice(0, 120),
    giftModelId: giftDef.id,
    giftName: giftDef.nameUz,
    customMessage: cleanMessage,
    posX: pos.posX,
    posY: pos.posY,
    posZ: pos.posZ,
    rotY: pos.rotY,
    slotIndex,
    createdAt: serverTimestamp(),
  };
  if (params.sender.telegramId) payload.senderTelegramId = params.sender.telegramId.slice(0, 64);
  if (params.recipient.telegramId) payload.recipientTelegramId = params.recipient.telegramId.slice(0, 64);

  try {
    await setDoc(doc(db, 'tree_gifts', giftDocId), payload);
    return {
      id: giftDocId,
      senderId: params.sender.uid,
      senderTelegramId: params.sender.telegramId,
      senderUsername: senderUser,
      senderDisplayName: params.sender.displayName,
      recipientId: params.recipient.uid,
      recipientTelegramId: params.recipient.telegramId,
      recipientUsername: recUser,
      recipientDisplayName: params.recipient.displayName,
      giftModelId: giftDef.id,
      giftName: giftDef.nameUz,
      customMessage: cleanMessage,
      posX: pos.posX,
      posY: pos.posY,
      posZ: pos.posZ,
      rotY: pos.rotY,
      slotIndex,
      createdAt: new Date(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tree_gifts/${giftDocId}`);
  }
}

export async function adminDeleteTreeGift(adminId: string, giftDocId: string) {
  try {
    await deleteDoc(doc(db, 'tree_gifts', giftDocId));
    await writeAuditLog(adminId, 'DELETE_TREE_GIFT', giftDocId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tree_gifts/${giftDocId}`);
  }
}
