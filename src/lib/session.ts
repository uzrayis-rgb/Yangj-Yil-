// In-memory Telegram Bearer session token holder (never persisted to localStorage).
// Telegram Mini App re-verifies window.Telegram.WebApp.initData on every fresh launch.

let sessionToken: string | null = null;

export function setSessionToken(token: string | null) {
  sessionToken = token;
}

export function getSessionToken(): string | null {
  return sessionToken;
}

export function clearSessionToken() {
  sessionToken = null;
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (sessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${sessionToken}`);
  }
  if (
    options.body &&
    typeof options.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    cache: options.cache || 'no-store',
  });

  const text = await res.text();
  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }

  if (!res.ok) {
    const errMsg =
      (json as { error?: string })?.error ||
      `So'rov xatosi (${res.status})`;
    throw new Error(errMsg);
  }
  return json as T;
}
