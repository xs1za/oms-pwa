import { createUnknownApiError, parseApiError } from "../api/errors";
import { getApiBaseUrl, normalizeApiBaseUrl } from "../api/config";
import { redirectToLogin } from "./redirect";

const databaseName = "oms-performer-pwa";
const databaseVersion = 1;
const storeName = "session";
const refreshTokenKey = "refresh-token";
const refreshLockName = "oms-auth-refresh";

export type TokenResponse = {
  access_token: string;
  token_type: "bearer";
  expires_at: string;
  refresh_token?: string | null;
  refresh_expires_at?: string | null;
};

export const sessionChangedEvent = "oms:session-changed";

let accessToken: string | null = null;
let accessTokenExpiresAt: string | null = null;
let databasePromise: Promise<IDBDatabase> | null = null;
const fallbackRefreshes = new Map<string, Promise<string | null>>();

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, databaseVersion);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName)) {
        request.result.createObjectStore(storeName);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open session storage"));
    request.onblocked = () => reject(new Error("Session storage upgrade is blocked"));
  });
  return databasePromise;
}

async function readRefreshToken(): Promise<string | null> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction(storeName, "readonly").objectStore(storeName).get(refreshTokenKey);
    request.onsuccess = () => resolve(typeof request.result === "string" ? request.result : null);
    request.onerror = () => reject(request.error ?? new Error("Could not read refresh token"));
  });
}

async function writeRefreshToken(token: string | null): Promise<void> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    const store = transaction.objectStore(storeName);
    if (token) store.put(token, refreshTokenKey);
    else store.delete(refreshTokenKey);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not save refresh token"));
    transaction.onabort = () => reject(transaction.error ?? new Error("Refresh token update was aborted"));
  });
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getAccessTokenExpiresAt(): string | null {
  return accessTokenExpiresAt;
}

export async function setSession(tokens: TokenResponse): Promise<void> {
  await writeRefreshToken(typeof tokens.refresh_token === "string" && tokens.refresh_token.length > 0 ? tokens.refresh_token : null);
  accessToken = tokens.access_token;
  accessTokenExpiresAt = typeof tokens.expires_at === "string" ? tokens.expires_at : null;
  window.dispatchEvent(new Event(sessionChangedEvent));
}

export async function clearSession(): Promise<void> {
  accessToken = null;
  accessTokenExpiresAt = null;
  await writeRefreshToken(null);
  window.dispatchEvent(new Event(sessionChangedEvent));
}

export async function hasRefreshToken(): Promise<boolean> {
  return (await readRefreshToken()) !== null;
}

export async function getRefreshToken(): Promise<string | null> {
  return readRefreshToken();
}

export async function closeSessionDatabase(): Promise<void> {
  const pending = databasePromise;
  databasePromise = null;
  if (!pending) return;
  try {
    const database = await pending;
    database.close();
  } catch {
    // The database may never have been opened.
  }
}

async function failRefresh(error: unknown): Promise<never> {
  await clearSession();
  redirectToLogin();
  throw error;
}

function isValidTokenResponse(payload: unknown, status: number): payload is TokenResponse {
  if (typeof payload !== "object" || payload === null) return false;
  const candidate = payload as Record<string, unknown>;
  if (typeof candidate.access_token !== "string" || candidate.access_token.length === 0) return false;
  if (candidate.token_type !== "bearer") return false;
  if (typeof candidate.expires_at !== "string") return false;
  if (candidate.refresh_token !== undefined && candidate.refresh_token !== null && typeof candidate.refresh_token !== "string") {
    return false;
  }
  if (
    candidate.refresh_expires_at !== undefined &&
    candidate.refresh_expires_at !== null &&
    typeof candidate.refresh_expires_at !== "string"
  ) {
    return false;
  }
  if (status >= 400) return false;
  return true;
}

async function performRefresh(staleAccessToken: string | null, normalizedApiBaseUrl: string): Promise<string | null> {
  if (accessToken && accessToken !== staleAccessToken) return accessToken;
  const refreshToken = await readRefreshToken();
  if (!refreshToken) return null;

  let response: Response;
  try {
    response = await fetch(`${normalizedApiBaseUrl}/v1/auth/refresh`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return failRefresh(createUnknownApiError(0));
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    return failRefresh(parseApiError(payload, response.status, response.headers.get("Retry-After")));
  }
  if (!isValidTokenResponse(payload, response.status)) {
    return failRefresh(createUnknownApiError(response.status));
  }

  await setSession(payload);
  return accessToken;
}

export async function refreshAccessToken(
  staleAccessToken: string | null,
  apiBaseUrl = getApiBaseUrl(),
): Promise<string | null> {
  let normalizedApiBaseUrl: string;
  try {
    normalizedApiBaseUrl = normalizeApiBaseUrl(apiBaseUrl);
  } catch {
    return failRefresh(createUnknownApiError(0));
  }

  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (locks) {
    return locks.request(refreshLockName, () => performRefresh(staleAccessToken, normalizedApiBaseUrl));
  }

  const existing = fallbackRefreshes.get(normalizedApiBaseUrl);
  if (existing) return existing;
  const refresh = performRefresh(staleAccessToken, normalizedApiBaseUrl).finally(() => {
    fallbackRefreshes.delete(normalizedApiBaseUrl);
  });
  fallbackRefreshes.set(normalizedApiBaseUrl, refresh);
  return refresh;
}

export async function restoreSession(): Promise<boolean> {
  const token = await readRefreshToken();
  if (!token) return false;
  return (await refreshAccessToken(null)) !== null;
}
