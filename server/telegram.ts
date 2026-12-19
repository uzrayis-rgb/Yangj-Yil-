import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveWelcomeImagePaths() {
  const candidates = [
    path.resolve(process.cwd(), 'src', 'assets', 'images'),
    path.resolve(__dirname, '..', 'src', 'assets', 'images'),
  ];
  const filename = 'magic_new_year_welcome_1797643370950.jpg';
  for (const dir of candidates) {
    const full = path.resolve(dir, filename);
    if (fs.existsSync(full)) {
      return { dir, full };
    }
  }
  const fallbackDir = candidates[0];
  return { dir: fallbackDir, full: path.resolve(fallbackDir, filename) };
}

const WELCOME_IMG = resolveWelcomeImagePaths();
export const WELCOME_IMAGE_DIR = WELCOME_IMG.dir;
export const WELCOME_IMAGE_PATH = WELCOME_IMG.full;

export const WELCOME_CAPTION_UZ = [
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

export function escapeHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Support both TELEGRAM_BOT_TOKEN and BOT_TOKEN seamlessly for Render compatibility
export function getBotToken(): string {
  return (process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN || '').trim();
}

export function getTelegramAdminIds(): string[] {
  return (process.env.TELEGRAM_ADMIN_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d+$/.test(s));
}

export function isTelegramAdmin(userId?: string | number | null): boolean {
  if (!userId) return false;
  const clean = String(userId).replace(/\D/g, '');
  if (!clean) return false;
  return getTelegramAdminIds().includes(clean);
}

export function getPublicAppUrl(): string {
  const candidates = [
    process.env.RENDER_EXTERNAL_URL || '',
    process.env.APP_URL || '',
  ];
  for (const raw of candidates) {
    const clean = raw.trim().replace(/\/$/, '');
    if (
      clean &&
      clean.startsWith('https://') &&
      !clean.includes('MY_APP_URL') &&
      !clean.includes('localhost')
    ) {
      return clean;
    }
  }
  return '';
}

export function buildPersonalWishLink(referralCode: string, appBaseUrl: string): string {
  const botUsername = getResolvedBotUsername();
  const safeCode = encodeURIComponent(referralCode);
  if (botUsername) {
    return `https://t.me/${botUsername}?start=${safeCode}`;
  }
  return appBaseUrl ? `${appBaseUrl}/?ref=${safeCode}` : 'https://t.me';
}

export function buildPersonalWishInvitationText(link: string): string {
  return [
    '🎄✨ Sizdan bir iltimosim bor...',
    '',
    'Yangi yil yaqinlashmoqda. Bu yil sizdan men uchun oddiy sovg‘a emas, balki qalbingizdan chiqqan samimiy bir tilak kutaman. ❤️',
    '',
    'Balki bir og‘iz shirin so‘zingiz, chiroyli tilagingiz men uchun eng esda qolarli Yangi yil sovg‘asi bo‘lar...',
    '',
    'Men sizdan o‘zim uchun arzigulik, chin qalbingizdan chiqqan tilaklar kutib qolaman. 🥹🎁',
    '',
    '👇 Mana bu havola orqali menga o‘z tilagingizni yozib qoldiring:',
    link,
    '',
    '❤️ Sizning tilagingiz men uchun juda qadrlidir!',
    '',
    '🔐 Eslatma: Siz yozgan tilak Yangi yil kirib kelganda ochiladi! 🎆',
  ].join('\n');
}

export function buildPersonalWishInvitationHtml(link: string): string {
  const safeLink = escapeHtml(link);
  return [
    '🎄✨ Sizdan bir iltimosim bor...',
    '',
    'Yangi yil yaqinlashmoqda. Bu yil sizdan men uchun oddiy sovg‘a emas, balki qalbingizdan chiqqan samimiy bir tilak kutaman. ❤️',
    '',
    'Balki bir og‘iz shirin so‘zingiz, chiroyli tilagingiz men uchun eng esda qolarli Yangi yil sovg‘asi bo‘lar...',
    '',
    'Men sizdan o‘zim uchun arzigulik, chin qalbingizdan chiqqan tilaklar kutib qolaman. 🥹🎁',
    '',
    '👇 Mana bu havola orqali menga o‘z tilagingizni yozib qoldiring:',
    `<a href="${safeLink}">${safeLink}</a>`,
    '',
    '❤️ Sizning tilagingiz men uchun juda qadrlidir!',
    '',
    '🔐 Eslatma: Siz yozgan tilak Yangi yil kirib kelganda ochiladi! 🎆',
  ].join('\n');
}

export function buildMainMenuKeyboard(
  appBaseUrl: string,
  startParam?: string,
  inviterName?: string,
) {
  const makeUrl = (open?: string): string => {
    if (!appBaseUrl) return 'https://t.me';
    const params = new URLSearchParams();
    if (startParam) params.set('ref', startParam);
    if (open) params.set('open', open);
    const qs = params.toString();
    return qs ? `${appBaseUrl}/?${qs}` : appBaseUrl;
  };

  const rows: Array<Array<Record<string, unknown>>> = [];

  if (startParam && inviterName) {
    const shortName = inviterName.length > 22 ? `${inviterName.slice(0, 20)}…` : inviterName;
    rows.push([
      {
        text: `✉️ ${shortName}ga tilak yuborish`,
        web_app: { url: makeUrl('send') },
      },
    ]);
  }

  rows.push(
    [
      {
        text: '🎄 YANGI YIL MO‘JIZASIGA KIRISH',
        web_app: { url: makeUrl() },
      },
    ],
    [{ text: '🔗 Shaxsiy havolam', callback_data: 'share_my_link' }],
    [
      { text: '🎁 50 xil Sovg‘alar', web_app: { url: makeUrl('gifts') } },
      { text: '✉️ Tilak yuborish', web_app: { url: makeUrl('send') } },
    ],
    [
      { text: '🎄 Tilaklarim', web_app: { url: makeUrl('wishes') } },
      { text: '🏆 Reyting', web_app: { url: makeUrl('leaderboard') } },
    ],
    [
      { text: '⏳ Hisoblagich', web_app: { url: makeUrl('countdown') } },
      { text: '💌 Kelajak xati', web_app: { url: makeUrl('future') } },
    ],
    [
      { text: '⭐ Vazifalar', web_app: { url: makeUrl('activities') } },
      { text: '👤 Profilim', web_app: { url: makeUrl('profile') } },
    ],
  );

  return { inline_keyboard: rows };
}

export function verifyTelegramInitData(initData: string, botToken: string) {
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
  const computedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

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
    if (!user?.id || !Number.isFinite(Number(user.id))) return null;
    const startParam = params.get('start_param') || null;
    return { user, authDate, startParam };
  } catch {
    return null;
  }
}

export interface TelegramBotStatus {
  configured: boolean;
  botUsername: string | null;
  botDisplayName: string | null;
  mode: 'webhook' | 'polling' | 'idle';
  webhookUrl: string | null;
  pendingUpdates: number;
  lastError: string | null;
  adminIdsConfigured: boolean;
}

const botState: TelegramBotStatus = {
  configured: false,
  botUsername: null,
  botDisplayName: null,
  mode: 'idle',
  webhookUrl: null,
  pendingUpdates: 0,
  lastError: null,
  adminIdsConfigured: false,
};

export function getBotStatus(): TelegramBotStatus {
  return {
    ...botState,
    configured: Boolean(getBotToken()),
    adminIdsConfigured: getTelegramAdminIds().length > 0,
  };
}

export function getResolvedBotUsername(): string | null {
  if (botState.botUsername) return botState.botUsername;
  const envUser = (process.env.TELEGRAM_BOT_USERNAME || '').trim().replace(/^@/, '');
  if (envUser && /^[a-zA-Z0-9_]{4,64}$/.test(envUser)) {
    return envUser;
  }
  return null;
}

async function tgApi<T = unknown>(
  method: string,
  body?: Record<string, unknown>,
): Promise<{ ok: boolean; result?: T; description?: string; error_code?: number }> {
  const token = getBotToken();
  if (!token) return { ok: false, description: 'Bot token not configured' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(35_000),
    });
    return (await res.json()) as {
      ok: boolean;
      result?: T;
      description?: string;
      error_code?: number;
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, description: msg.replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot***') };
  }
}

export async function sendTelegramMessage(
  chatId: number | string,
  text: string,
  replyMarkup?: unknown,
  options?: { disableWebPagePreview?: boolean },
): Promise<boolean> {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: replyMarkup,
  };
  if (options?.disableWebPagePreview) {
    payload.link_preview_options = { is_disabled: true };
  }
  const res = await tgApi('sendMessage', payload);
  if (!res.ok) {
    console.error('[TG] sendMessage failed:', res.description);
    botState.lastError = res.description || 'sendMessage failed';
  }
  return res.ok;
}

export async function sendTelegramWelcomePhoto(
  chatId: number | string,
  caption: string,
  replyMarkup: unknown,
): Promise<boolean> {
  const token = getBotToken();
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
        signal: AbortSignal.timeout(25_000),
      });
      const json = (await response.json()) as { ok?: boolean; description?: string };
      if (json.ok) return true;
      console.error('[TG] sendPhoto failed, falling back to sendMessage:', json.description);
      botState.lastError = json.description || 'sendPhoto failed';
    }
  } catch (err) {
    const safeMsg = (err instanceof Error ? err.message : String(err)).replace(
      /bot\d+:[A-Za-z0-9_-]+/g,
      'bot***',
    );
    console.error('[TG] sendPhoto exception:', safeMsg);
    botState.lastError = safeMsg;
  }

  return sendTelegramMessage(chatId, caption, replyMarkup);
}

export async function answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
  try {
    await tgApi('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      text: text ? text.slice(0, 190) : undefined,
    });
  } catch (err) {
    console.error('[TG] answerCallbackQuery error:', err instanceof Error ? err.message : err);
  }
}

export async function downloadTelegramAudioFile(
  fileId: string,
  maxBytes: number,
): Promise<{ buffer: Buffer; filePath: string }> {
  const token = getBotToken();
  if (!token) throw new Error('Bot token is not configured');

  const meta = await tgApi<{ file_path?: string; file_size?: number }>('getFile', {
    file_id: fileId,
  });
  const filePath = meta.result?.file_path;
  if (!meta.ok || !filePath || filePath.includes('..')) {
    throw new Error(meta.description || 'Invalid Telegram file_path');
  }
  if (meta.result?.file_size && meta.result.file_size > maxBytes) {
    throw new Error('Audio fayl 20 MB dan katta bo‘lmasligi kerak.');
  }

  const downloadUrl = `https://api.telegram.org/file/bot${token}/${filePath}`;
  const parsedUrl = new URL(downloadUrl);
  if (parsedUrl.hostname !== 'api.telegram.org' || parsedUrl.protocol !== 'https:') {
    throw new Error('Unexpected Telegram file URL');
  }

  const fileRes = await fetch(downloadUrl, { signal: AbortSignal.timeout(30_000) });
  if (!fileRes.ok) throw new Error(`Telegram file download failed: ${fileRes.status}`);
  const arrBuf = await fileRes.arrayBuffer();
  return { buffer: Buffer.from(arrBuf), filePath };
}

export async function fetchBotInfo(): Promise<boolean> {
  const res = await tgApi<{ id: number; username?: string; first_name?: string }>('getMe');
  if (res.ok && res.result) {
    botState.configured = true;
    botState.botUsername = res.result.username || null;
    botState.botDisplayName = res.result.first_name || null;
    console.log(`[TG] Bot connected: @${botState.botUsername || res.result.first_name}`);
    return true;
  }
  botState.lastError = res.description || 'getMe failed';
  console.warn('[TG] getMe failed:', res.description);
  return false;
}

export async function refreshWebhookStatus(): Promise<TelegramBotStatus> {
  if (!getBotToken()) return getBotStatus();
  const info = await tgApi<{
    url?: string;
    pending_update_count?: number;
    last_error_message?: string;
  }>('getWebhookInfo');
  if (info.ok && info.result) {
    botState.webhookUrl = info.result.url || null;
    botState.pendingUpdates = info.result.pending_update_count || 0;
    botState.lastError = info.result.last_error_message || null;
  }
  return getBotStatus();
}

export async function registerTelegramWebhook(): Promise<{ ok: boolean; error?: string; url?: string }> {
  // Strictly ensure polling is stopped BEFORE registering webhook (single mode guarantee)
  stopTelegramPolling();

  const appUrl = getPublicAppUrl();
  if (!appUrl) {
    return { ok: false, error: 'Public HTTPS APP_URL or RENDER_EXTERNAL_URL is not configured.' };
  }
  const webhookUrl = `${appUrl}/api/telegram/webhook`;
  const payload: Record<string, unknown> = {
    url: webhookUrl,
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: false,
  };
  const secret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (secret) {
    payload.secret_token = secret;
  }

  const res = await tgApi('setWebhook', payload);
  if (res.ok) {
    botState.mode = 'webhook';
    botState.webhookUrl = webhookUrl;
    botState.lastError = null;
    console.log(`[TG] Webhook mode active: ${webhookUrl}`);
    return { ok: true, url: webhookUrl };
  }
  botState.lastError = res.description || 'setWebhook failed';
  console.error('[TG] setWebhook failed:', res.description);
  return { ok: false, error: res.description };
}

export async function configureBotMenus(): Promise<void> {
  await tgApi('setMyCommands', {
    commands: [
      { command: 'start', description: 'Botni boshlash va asosiy menyu' },
      { command: 'share', description: 'Shaxsiy tilak havolamni olish' },
      { command: 'menu', description: 'Asosiy menyuni ochish' },
      { command: 'gifts', description: '50 xil 3D sovg‘alar do‘koni' },
      { command: 'wishes', description: 'Tilaklarimni ko‘rish' },
      { command: 'top', description: 'Reyting jadvali' },
      { command: 'music', description: 'Musiqa boshqaruvi (Admin)' },
    ],
  });

  const appUrl = getPublicAppUrl();
  if (appUrl) {
    await tgApi('setChatMenuButton', {
      menu_button: {
        type: 'web_app',
        text: '🎄 Magic New Year',
        web_app: { url: appUrl },
      },
    });
  }
}

let pollingActive = false;
let pollingAbort = false;
let lastUpdateOffset = 0;

export function stopTelegramPolling() {
  pollingAbort = true;
  pollingActive = false;
  if (botState.mode === 'polling') {
    botState.mode = 'idle';
  }
}

export async function startTelegramPolling(
  onUpdate: (update: Record<string, unknown>) => Promise<void>,
): Promise<void> {
  if (pollingActive) return;
  pollingActive = true;
  pollingAbort = false;

  // Strictly remove any existing webhook BEFORE starting polling so there is ZERO conflict
  const delRes = await tgApi('deleteWebhook', { drop_pending_updates: false });
  if (!delRes.ok) {
    console.warn('[TG] deleteWebhook warning before polling:', delRes.description);
  }
  botState.webhookUrl = null;
  botState.mode = 'polling';
  console.log('[TG] Long-polling mode active (webhook cleared).');

  const loop = async () => {
    while (!pollingAbort) {
      const res = await tgApi<Array<Record<string, unknown>>>('getUpdates', {
        offset: lastUpdateOffset,
        timeout: 25,
        allowed_updates: ['message', 'callback_query'],
      });
      if (!res.ok) {
        if (res.error_code === 409) {
          botState.lastError =
            'Polling paused: another bot instance or webhook is active (HTTP 409).';
          console.warn('[TG]', botState.lastError);
          break;
        }
        botState.lastError = res.description || 'getUpdates failed';
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      botState.lastError = null;
      const updates = res.result || [];
      for (const u of updates) {
        const uid = Number(u.update_id || 0);
        if (uid >= lastUpdateOffset) lastUpdateOffset = uid + 1;
        try {
          await onUpdate(u);
        } catch (err) {
          console.error('[TG] Error processing update:', err instanceof Error ? err.message : err);
        }
      }
    }
    pollingActive = false;
    if (botState.mode === 'polling') botState.mode = 'idle';
  };

  loop().catch((err) => {
    console.error('[TG] Polling loop stopped:', err instanceof Error ? err.message : err);
    pollingActive = false;
    if (botState.mode === 'polling') botState.mode = 'idle';
  });
}

export function isWebhookModeActive(): boolean {
  return botState.mode === 'webhook';
}

export async function bootstrapTelegramBot(
  onUpdate: (update: Record<string, unknown>) => Promise<void>,
): Promise<void> {
  if (!getBotToken()) {
    console.log('[TG] Bot token not configured (TELEGRAM_BOT_TOKEN / BOT_TOKEN); skipping bot bootstrap.');
    return;
  }

  await fetchBotInfo();
  await configureBotMenus();

  const desiredMode = (process.env.TELEGRAM_MODE || 'auto').trim().toLowerCase();
  const appUrl = getPublicAppUrl();

  if (desiredMode === 'polling') {
    await startTelegramPolling(onUpdate);
    return;
  }

  if (desiredMode === 'webhook' || appUrl) {
    const reg = await registerTelegramWebhook();
    if (reg.ok) {
      await refreshWebhookStatus();
      return;
    }
    // In auto mode only, fall back cleanly to polling if webhook cannot be set
    if (desiredMode === 'auto') {
      await startTelegramPolling(onUpdate);
    }
    return;
  }

  await startTelegramPolling(onUpdate);
}
