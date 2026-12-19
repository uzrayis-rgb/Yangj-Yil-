# 00:00 — Magic New Year

Interactive 3D New Year winter village & Telegram Mini App platform targeting **January 1, 2027, 00:00:00 Asia/Tashkent (UTC+5)**.

## Key Features
- **Interactive 3D Winter Village** (Three.js + WebGL with studio PMREM reflections, snowfall, twinkling stars, and automatic lightweight 2D fallback).
- **Authoritative Countdown** synchronized to the backend `/api/time` endpoint (`Asia/Tashkent`).
- **Locked Wishes System** enforced at the database layer via split collections (`wishes/{id}` metadata vs `wishes/{id}/secret/content` guarded by `request.time >= revealAt`).
- **Strict Identity & 2-Wish Limit** enforced mathematically via deterministic document IDs (`${senderId}__${recipientId}__1` and `__2`).
- **Automatic Midnight Reveal** with golden/purple fireworks and celebration sound effects.
- **Golden Dice Leaderboard**, **Future Letter (locked until Jan 1, 2028)**, **Daily Activities**, **Referral Sharing**, and **Secure Admin Panel**.
- **Original Procedural Web Audio Music & SFX** with persisted ON/OFF and volume controls.

## Environment Variables (`.env`)
Copy `.env.example` and configure in AI Studio Settings → Secrets:
- `APP_URL`: Deployed HTTPS URL of this app.
- `TELEGRAM_BOT_TOKEN`: Token from `@BotFather` (enables cryptographic `initData` verification and `/start` bot replies).
- `TELEGRAM_BOT_USERNAME`: Bot username without `@` (used for `https://t.me/<BOT>?start=<REF>` links).
- `TELEGRAM_WEBHOOK_SECRET`: Optional secret header for `/api/telegram/webhook`.

## Telegram Bot Setup
After deploying, register your bot webhook:
```bash
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://<APP_URL>/api/telegram/webhook","secret_token":"<TELEGRAM_WEBHOOK_SECRET>"}'
```

## Scripts
- `npm run dev` — Starts full-stack Express + Vite server on port 3000.
- `npm run build` — Builds production client bundle into `dist/`.
- `npm run start` — Runs production Express server via `tsx server.ts`.
- `npm run lint` — TypeScript check (`tsc --noEmit`).
