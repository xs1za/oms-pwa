import { createUnknownApiError, parseApiError } from "../api/errors";
import { getApiBaseUrl } from "../api/config";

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

let accessToken: string | null = null;
let databasePromise: Promise<IDBDatabase> | null = null;
let fallbackRefresh: Promise<string | null> | null = null;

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

export async function setSession(tokens: TokenResponse): Promise<void> {
  await writeRefreshToken(tokens.refresh_token ?? null);
  accessToken = tokens.access_token;
  window.dispatchEvent(new Event("oms:session-changed"));
}

export async function clearSession(): Promise<void> {
  accessToken = null;
  await writeRefreshToken(null);
  window.dispatchEvent(new Event("oms:session-changed"));
}

export async function hasRefreshToken(): Promise<boolean> {
  return (await readRefreshToken()) !== null;
}

async function performRefresh(staleAccessToken: string | null, apiBaseUrl = getApiBaseUrl()): Promise<string | null> {
  if (accessToken && accessToken !== staleAccessToken) return accessToken;
  const refreshToken = await readRefreshToken();
  if (!refreshToken) return null;

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}/v1/auth/refresh`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    await clearSession();
    throw createUnknownApiError(0);
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = parseApiError(payload, response.status);
    await clearSession();
    if (error.code === "refresh_token_reused" && window.location.pathname !== "/login") {
      window.location.assign("/login");
    }
    throw error;
  }

  if (
    typeof payload !== "object" ||
    payload === null ||
    !("access_token" in payload) ||
    typeof payload.access_token !== "string" ||
    !("refresh_token" in payload) ||
    typeof payload.refresh_token !== "string"
  ) {
    await clearSession();
    throw createUnknownApiError(response.status);
  }

  await setSession(payload as TokenResponse);
  return accessToken;
}

export async function refreshAccessToken(
  staleAccessToken: string | null,
  apiBaseUrl = getApiBaseUrl(),
): Promise<string | null> {
  const locks = navigator.locks;
  if (locks) {
    return locks.request(refreshLockName, () => performRefresh(staleAccessToken, apiBaseUrl));
  }

  if (!fallbackRefresh) {
    fallbackRefresh = performRefresh(staleAccessToken, apiBaseUrl).finally(() => {
      fallbackRefresh = null;
    });
  }
  return fallbackRefresh;
}

export async function restoreSession(): Promise<boolean> {
  const token = await readRefreshToken();
  if (!token) return false;
  return (await refreshAccessToken(null)) !== null;
}
