import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSession,
  getAccessToken,
  hasRefreshToken,
  refreshAccessToken,
  restoreSession,
  setSession,
} from "../../src/auth/session";
import { redirectToLogin } from "../../src/auth/redirect";
import { server } from "../mocks/server";

const redirectMock = vi.mocked(redirectToLogin);
const refreshUrl = "https://api.test/v1/auth/refresh";

function tokenPayload(accessToken: string, refreshToken: string | null = "refresh-new") {
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: "bearer",
    expires_at: "2026-12-24T11:00:00Z",
  };
}

async function seedStoredRefreshToken(token: string): Promise<void> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("oms-performer-pwa", 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("session")) {
        request.result.createObjectStore("session");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open database"));
  });
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction("session", "readwrite");
    transaction.objectStore("session").put(token, "refresh-token");
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not seed refresh token"));
  });
  database.close();
}

describe("session storage and refresh", () => {
  beforeEach(() => {
    window.__PWA_CONFIG__ = { API_BASE_URL: "https://api.test" };
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, "locks");
    delete window.__PWA_CONFIG__;
  });

  it("keeps access token in memory only and refresh token in IndexedDB", async () => {
    await setSession({
      access_token: "access-marker",
      token_type: "bearer",
      expires_at: "2026-12-24T10:00:00Z",
    });

    expect(getAccessToken()).toBe("access-marker");
    expect(await hasRefreshToken()).toBe(false);
    expect(localStorage.length).toBe(0);

    await setSession({
      access_token: "access-marker-2",
      refresh_token: "refresh-marker",
      refresh_expires_at: "2026-12-31T10:00:00Z",
      token_type: "bearer",
      expires_at: "2026-12-24T10:00:00Z",
    });
    expect(await hasRefreshToken()).toBe(true);
    expect(JSON.stringify({ ...localStorage })).not.toContain("refresh-marker");
  });

  it("restores a session from IndexedDB and rotates the stored refresh token", async () => {
    await seedStoredRefreshToken("refresh-old");
    let refreshCalls = 0;
    server.use(
      http.post(refreshUrl, async ({ request }) => {
        refreshCalls += 1;
        const body = (await request.json()) as { refresh_token: string };
        expect(body.refresh_token).toBe("refresh-old");
        return HttpResponse.json(tokenPayload("access-restored", "refresh-rotated"));
      }),
    );

    await expect(restoreSession()).resolves.toBe(true);
    expect(refreshCalls).toBe(1);
    expect(getAccessToken()).toBe("access-restored");
    expect(await hasRefreshToken()).toBe(true);
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("returns false from restoreSession when no refresh token is stored", async () => {
    let refreshCalls = 0;
    server.use(
      http.post(refreshUrl, () => {
        refreshCalls += 1;
        return HttpResponse.json(tokenPayload("unexpected"));
      }),
    );

    await expect(restoreSession()).resolves.toBe(false);
    expect(refreshCalls).toBe(0);
  });

  it("single-flights concurrent refresh calls through the fallback map with normalized base URLs", async () => {
    await setSession({
      access_token: "access-old",
      refresh_token: "refresh-old",
      token_type: "bearer",
      expires_at: "2026-12-24T10:00:00Z",
    });
    let refreshCalls = 0;
    server.use(
      http.post(refreshUrl, async () => {
        refreshCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return HttpResponse.json(tokenPayload("access-new"));
      }),
    );

    const results = await Promise.all([
      refreshAccessToken("access-old", "https://api.test"),
      refreshAccessToken("access-old", "https://api.test/"),
      refreshAccessToken("access-old", "https://API.TEST"),
    ]);

    expect(results).toEqual(["access-new", "access-new", "access-new"]);
    expect(refreshCalls).toBe(1);
  });

  it("uses navigator.locks.request with the shared oms-auth-refresh lock name", async () => {
    await setSession({
      access_token: "access-old",
      refresh_token: "refresh-old",
      token_type: "bearer",
      expires_at: "2026-12-24T10:00:00Z",
    });
    let refreshCalls = 0;
    server.use(
      http.post(refreshUrl, () => {
        refreshCalls += 1;
        return HttpResponse.json(tokenPayload("access-locked"));
      }),
    );
    const requestLock = vi.fn(async (_name: string, callback: () => Promise<string | null>) => callback());
    Object.defineProperty(navigator, "locks", { value: { request: requestLock }, configurable: true });

    await expect(refreshAccessToken("access-old", "https://api.test")).resolves.toBe("access-locked");
    expect(requestLock).toHaveBeenCalledWith("oms-auth-refresh", expect.any(Function));
    expect(refreshCalls).toBe(1);
  });

  it("clears the session and redirects on refresh_token_reused without another refresh attempt", async () => {
    await setSession({
      access_token: "access-old",
      refresh_token: "refresh-old",
      token_type: "bearer",
      expires_at: "2026-12-24T10:00:00Z",
    });
    let refreshCalls = 0;
    server.use(
      http.post(refreshUrl, () => {
        refreshCalls += 1;
        return HttpResponse.json({ detail: { code: "refresh_token_reused", message: "Reused" } }, { status: 401 });
      }),
    );

    await expect(refreshAccessToken("access-old", "https://api.test")).rejects.toMatchObject({
      code: "refresh_token_reused",
    });
    expect(refreshCalls).toBe(1);
    expect(getAccessToken()).toBeNull();
    expect(await hasRefreshToken()).toBe(false);
    expect(redirectMock).toHaveBeenCalledTimes(1);

    await expect(refreshAccessToken("access-old", "https://api.test")).resolves.toBeNull();
    expect(refreshCalls).toBe(1);
  });

  it("clears the session and redirects when the refresh response is invalid", async () => {
    await setSession({
      access_token: "access-old",
      refresh_token: "refresh-old",
      token_type: "bearer",
      expires_at: "2026-12-24T10:00:00Z",
    });
    server.use(http.post(refreshUrl, () => HttpResponse.json({ access_token: "missing-type" })));

    await expect(refreshAccessToken("access-old", "https://api.test")).rejects.toMatchObject({
      code: "unknown_error",
    });
    expect(getAccessToken()).toBeNull();
    expect(await hasRefreshToken()).toBe(false);
    expect(redirectMock).toHaveBeenCalledTimes(1);
  });

  it("rejects an invalid API base URL without sending the refresh token anywhere", async () => {
    await setSession({
      access_token: "access-old",
      refresh_token: "refresh-old",
      token_type: "bearer",
      expires_at: "2026-12-24T10:00:00Z",
    });
    let refreshCalls = 0;
    server.use(
      http.post(refreshUrl, () => {
        refreshCalls += 1;
        return HttpResponse.json(tokenPayload("access-new"));
      }),
    );

    await expect(refreshAccessToken("access-old", "https://user:pass@api.test")).rejects.toMatchObject({
      code: "unknown_error",
      httpStatus: 0,
    });
    expect(refreshCalls).toBe(0);
    expect(getAccessToken()).toBeNull();
    expect(await hasRefreshToken()).toBe(false);
  });

  it("does not refresh again when the access token was already rotated by another request", async () => {
    await setSession({
      access_token: "access-current",
      refresh_token: "refresh-current",
      token_type: "bearer",
      expires_at: "2026-12-24T10:00:00Z",
    });
    let refreshCalls = 0;
    server.use(
      http.post(refreshUrl, () => {
        refreshCalls += 1;
        return HttpResponse.json(tokenPayload("access-unexpected"));
      }),
    );

    await expect(refreshAccessToken("access-old", "https://api.test")).resolves.toBe("access-current");
    expect(refreshCalls).toBe(0);

    await clearSession();
  });
});
