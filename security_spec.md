# Security Specification — 00:00 Magic New Year

## 1. Data Invariants
1. **Strict Identity**: Every wish (`wishes/{wishId}`) must have `senderId == request.auth.uid` and a non-empty `senderDisplayName` (`identityType` in `['name', 'username']`). Anonymous wishes are forbidden.
2. **Two-Wish Hard Limit**: Every wish document ID must equal `${senderId}__${recipientId}__1` or `${senderId}__${recipientId}__2`. Firestore rejects any third wish or arbitrary ID.
3. **Locked Wish Content (Split Collection)**: `wishes/{wishId}` never contains `wishText`. The secret body lives at `wishes/{wishId}/secret/content` and `allow get` denies recipients until `request.time >= revealAt` (`2026-12-31T19:00:00Z` = `2027-01-01 00:00:00 Asia/Tashkent`).
4. **Future Letter Lock**: `future_letters/{letterId}/secret/content` denies reads even to its owner until `request.time >= resource.data.unlockAt` (default `2028-01-01 00:00:00 Asia/Tashkent`).
5. **PII Isolation**: User emails live exclusively in `/users/{userId}` (owner/admin read only). Leaderboard and referral lookups read `/public_profiles/{userId}` which contains zero email PII.
6. **Atomic Counters**: Sending a wish atomically writes `wishes/{wishId}`, `wishes/{wishId}/secret/content`, and increments `public_profiles/{recipientId}.receivedCount` by `+1`.
7. **Admin Privilege Separation**: Admin routes verify `request.auth.token.email_verified == true` for `uzrayis@gmail.com` or existence in `/admins/{uid}`. Users cannot write `/admins` or modify `isBlocked`.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Early Wish Read**: Recipient calls `getDoc(wishes/a__b__1/secret/content)` before `2027-01-01 00:00:00 Asia/Tashkent` -> `PERMISSION_DENIED`.
2. **Third Wish Attempt**: Sender creates `wishes/a__b__3` -> `PERMISSION_DENIED`.
3. **Sender Spoofing**: User `x` creates `wishes/y__b__1` with `senderId: "y"` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: User injects `isAdmin: true` into `/users/{uid}` -> `PERMISSION_DENIED`.
5. **Unverified Admin Email Spoof**: Token has `email: "uzrayis@gmail.com"` with `email_verified: false` -> `PERMISSION_DENIED`.
6. **PII Scraping**: User `x` reads `/users/y` -> `PERMISSION_DENIED`.
7. **Early Future Letter Read**: Owner reads `future_letters/a/secret/content` before `unlockAt` -> `PERMISSION_DENIED`.
8. **Fake Counter Bump**: Attacker updates `public_profiles/a` setting `receivedCount: 9999` -> `PERMISSION_DENIED`.
9. **Oversized Wish Text**: Sender submits `wishText` of 2000 chars -> `PERMISSION_DENIED`.
10. **Self-Referral Attack**: User creates `referrals/a__a` -> `PERMISSION_DENIED`.
11. **Global Settings Tamper**: Regular user writes `app_settings/global` -> `PERMISSION_DENIED`.
12. **Blanket Wish List Scrape**: Attacker runs unbounded `list` on `wishes` -> `PERMISSION_DENIED`.
