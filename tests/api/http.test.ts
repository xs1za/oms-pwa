import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { ApiClient } from "../../src/api/http";
import { getAccessToken, hasRefreshToken, setSession } from "../../src/auth/session";
import { redirectToLogin } from "../../src/auth/redirect";
import { server } from "../mocks/server";

const redirectMock = vi.mocked(redirectToLogin);

function tokenResponse(accessToken: string, refreshToken: string | null = "refresh-new") {
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: "bearer",
    expires_at: "2026-12-24T11:00:00Z",
  };
}

describe("ApiClient", () => {
  it("uses one refresh for concurrent 401 responses and replays safe GET requests", async () => {
    await setSession({ access_token: "access-old", refresh_token: "refresh-old", token_type: "bearer", expires_at: "2026-12-24T10:00:00Z" });
    let refreshCalls = 0;
    const seenAuthorization: string[] = [];

    server.use(
      http.post("https://api.test/v1/auth/refresh", async ({ request }) => {
        refreshCalls += 1;
        const body = (await request.json()) as { refresh_token: string };
        expect(body.refresh_token).toBe("refresh-old");
        return HttpResponse.json(tokenResponse("access-new"));
      }),
      http.get("https://api.test/v1/protected/:id", ({ request }) => {
        const authorization = request.headers.get("authorization") ?? "";
        seenAuthorization.push(authorization);
        if (authorization === "Bearer access-old") {
          return HttpResponse.json({ detail: { code: "invalid_token", message: "Expired" } }, { status: 401 });
        }
        return HttpResponse.json({ ok: true });
      }),
    );

    const client = new ApiClient("https://api.test/");
    const results = await Promise.all([
      client.request<{ ok: boolean }>("/v1/protected/1"),
      client.request<{ ok: boolean }>("/v1/protected/2"),
      client.request<{ ok: boolean }>("/v1/protected/3"),
    ]);

    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(refreshCalls).toBe(1);
    expect(getAccessToken()).toBe("access-new");
    expect(seenAuthorization).toContain("Bearer access-new");
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("does not automatically replay a POST after a successful refresh", async () => {
    await setSession({ access_token: "access-old", refresh_token: "refresh-old", token_type: "bearer", expires_at: "2026-12-24T10:00:00Z" });
    let postCalls = 0;
    let refreshCalls = 0;
    server.use(
      http.post("https://api.test/v1/auth/refresh", () => {
        refreshCalls += 1;
        return HttpResponse.json(tokenResponse("access-new"));
      }),
      http.post("https://api.test/v1/bookings", () => {
        postCalls += 1;
        return HttpResponse.json({ detail: { code: "invalid_token", message: "Expired" } }, { status: 401 });
      }),
    );

    const client = new ApiClient("https://api.test");
    await expect(
      client.request("/v1/bookings", { method: "POST", body: {}, idempotencyKey: "key-1" }),
    ).rejects.toMatchObject({ code: "unknown_error", httpStatus: 401 });
    expect(postCalls).toBe(1);
    expect(refreshCalls).toBe(1);
    expect(getAccessToken()).toBe("access-new");
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("replays a POST only when replayAfterRefresh is enabled and rebuilds its body", async () => {
    await setSession({ access_token: "access-old", refresh_token: "refresh-old", token_type: "bearer", expires_at: "2026-12-24T10:00:00Z" });
    let refreshCalls = 0;
    let rebuilds = 0;
    const seen: Array<{ auth: string | null; body: unknown }> = [];
    server.use(
      http.post("https://api.test/v1/auth/refresh", () => {
        refreshCalls += 1;
        return HttpResponse.json(tokenResponse("access-new", "refresh-new"));
      }),
      http.post("https://api.test/v1/logout-like", async ({ request }) => {
        const auth = request.headers.get("authorization");
        const body = await request.json();
        seen.push({ auth, body });
        if (auth === "Bearer access-old") {
          return HttpResponse.json({ detail: { code: "invalid_token", message: "Expired" } }, { status: 401 });
        }
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const client = new ApiClient("https://api.test");
    await client.request("/v1/logout-like", {
      method: "POST",
      body: { refresh_token: "old-body" },
      replayAfterRefresh: true,
      bodyAfterRefresh: () => {
        rebuilds += 1;
        return { refresh_token: "new-body" };
      },
    });

    expect(refreshCalls).toBe(1);
    expect(rebuilds).toBe(1);
    expect(seen).toEqual([
      { auth: "Bearer access-old", body: { refresh_token: "old-body" } },
      { auth: "Bearer access-new", body: { refresh_token: "new-body" } },
    ]);
  });

  it("replays a refreshed GET exactly once even when the replay returns 5xx", async () => {
    await setSession({ access_token: "access-old", refresh_token: "refresh-old", token_type: "bearer", expires_at: "2026-12-24T10:00:00Z" });
    let oldTokenCalls = 0;
    let newTokenCalls = 0;
    server.use(
      http.post("https://api.test/v1/auth/refresh", () => HttpResponse.json(tokenResponse("access-new"))),
      http.get("https://api.test/v1/protected/1", ({ request }) => {
        if (request.headers.get("authorization") === "Bearer access-old") {
          oldTokenCalls += 1;
          return HttpResponse.json({ detail: { code: "invalid_token", message: "Expired" } }, { status: 401 });
        }
        newTokenCalls += 1;
        return HttpResponse.json({ detail: { code: "people_service_unavailable", message: "down" } }, { status: 503 });
      }),
    );

    const client = new ApiClient("https://api.test");
    await expect(client.request("/v1/protected/1")).rejects.toMatchObject({
      code: "people_service_unavailable",
      httpStatus: 503,
    });
    expect(oldTokenCalls).toBe(1);
    expect(newTokenCalls).toBe(1);
  });

  it("retries a GET once after a 5xx response and returns the second response", async () => {
    let calls = 0;
    server.use(
      http.get("https://api.test/v1/catalog", () => {
        calls += 1;
        if (calls === 1) return HttpResponse.json({ detail: { code: "unknown_code", message: "boom" } }, { status: 502 });
        return HttpResponse.json({ items: [] });
      }),
    );

    const client = new ApiClient("https://api.test");
    await expect(client.request("/v1/catalog", { auth: "anonymous" })).resolves.toEqual({ items: [] });
    expect(calls).toBe(2);
  });

  it("retries a GET once after a network error and never retries a second network error", async () => {
    let calls = 0;
    server.use(
      http.get("https://api.test/v1/catalog", () => {
        calls += 1;
        if (calls === 1) return HttpResponse.error();
        return HttpResponse.json({ ok: true });
      }),
    );
    const client = new ApiClient("https://api.test");
    await expect(client.request("/v1/catalog", { auth: "anonymous" })).resolves.toEqual({ ok: true });
    expect(calls).toBe(2);

    calls = 0;
    server.use(http.get("https://api.test/v1/failing", () => {
      calls += 1;
      return HttpResponse.error();
    }));
    await expect(client.request("/v1/failing", { auth: "anonymous" })).rejects.toMatchObject({
      code: "unknown_error",
      httpStatus: 0,
    });
    expect(calls).toBe(2);
  });

  it("retries a GET at most once after repeated 5xx responses and never retries 4xx", async () => {
    let failureCalls = 0;
    let notFoundCalls = 0;
    server.use(
      http.get("https://api.test/v1/failing", () => {
        failureCalls += 1;
        return HttpResponse.json({ detail: { code: "people_service_unavailable", message: "down" } }, { status: 503 });
      }),
      http.get("https://api.test/v1/missing", () => {
        notFoundCalls += 1;
        return HttpResponse.json({ detail: { code: "shift_not_found", message: "Nope" } }, { status: 404 });
      }),
    );

    const client = new ApiClient("https://api.test");
    await expect(client.request("/v1/failing", { auth: "anonymous" })).rejects.toMatchObject({ httpStatus: 503 });
    expect(failureCalls).toBe(2);
    await expect(client.request("/v1/missing", { auth: "anonymous" })).rejects.toMatchObject({ code: "shift_not_found" });
    expect(notFoundCalls).toBe(1);
  });

  it("never retries POST on 5xx or network errors", async () => {
    let serverErrorCalls = 0;
    let networkErrorCalls = 0;
    server.use(
      http.post("https://api.test/v1/bookings", () => {
        serverErrorCalls += 1;
        return HttpResponse.json({ detail: { code: "people_service_unavailable", message: "down" } }, { status: 503 });
      }),
      http.post("https://api.test/v1/other", () => {
        networkErrorCalls += 1;
        return HttpResponse.error();
      }),
    );

    const client = new ApiClient("https://api.test");
    await expect(
      client.request("/v1/bookings", { method: "POST", auth: "anonymous", body: {} }),
    ).rejects.toMatchObject({ httpStatus: 503 });
    expect(serverErrorCalls).toBe(1);
    await expect(client.request("/v1/other", { method: "POST", auth: "anonymous", body: {} })).rejects.toMatchObject({
      code: "unknown_error",
      httpStatus: 0,
    });
    expect(networkErrorCalls).toBe(1);
  });

  it("does not retry aborted or timed out GET requests", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new DOMException("Aborted", "AbortError"));
    const client = new ApiClient("https://api.test");
    await expect(client.request("/v1/protected/1", { auth: "anonymous" })).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    fetchSpy.mockRejectedValueOnce(new DOMException("Request timed out", "TimeoutError"));
    await expect(client.request("/v1/protected/2", { auth: "anonymous" })).rejects.toMatchObject({
      code: "unknown_error",
      httpStatus: 0,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("clears the session and redirects when refresh_token_reused is returned without a second refresh", async () => {
    await setSession({ access_token: "access-old", refresh_token: "refresh-old", token_type: "bearer", expires_at: "2026-12-24T10:00:00Z" });
    let refreshCalls = 0;
    server.use(
      http.post("https://api.test/v1/auth/refresh", () => {
        refreshCalls += 1;
        return HttpResponse.json({ detail: { code: "refresh_token_reused", message: "Reused" } }, { status: 401 });
      }),
      http.get("https://api.test/v1/protected/:id", () =>
        HttpResponse.json({ detail: { code: "invalid_token", message: "Expired" } }, { status: 401 }),
      ),
    );

    const client = new ApiClient("https://api.test");
    await expect(client.request("/v1/protected/1")).rejects.toMatchObject({ code: "refresh_token_reused" });
    expect(refreshCalls).toBe(1);
    expect(getAccessToken()).toBeNull();
    expect(await hasRefreshToken()).toBe(false);
    expect(redirectMock).toHaveBeenCalledTimes(1);
  });

  it("clears the session without a refresh call when no refresh token is stored", async () => {
    await setSession({ access_token: "access-old", refresh_token: null, token_type: "bearer", expires_at: "2026-12-24T10:00:00Z" });
    let refreshCalls = 0;
    server.use(
      http.post("https://api.test/v1/auth/refresh", () => {
        refreshCalls += 1;
        return HttpResponse.json(tokenResponse("access-new"));
      }),
      http.get("https://api.test/v1/protected/1", () =>
        HttpResponse.json({ detail: { code: "invalid_token", message: "Expired" } }, { status: 401 }),
      ),
    );

    const client = new ApiClient("https://api.test");
    await expect(client.request("/v1/protected/1")).rejects.toMatchObject({ code: "invalid_token", httpStatus: 401 });
    expect(refreshCalls).toBe(0);
    expect(getAccessToken()).toBeNull();
    expect(redirectMock).toHaveBeenCalledTimes(1);
  });

  it("sends Bearer only for authenticated requests and strips caller Authorization for anonymous calls", async () => {
    await setSession({ access_token: "access-marker", refresh_token: null, token_type: "bearer", expires_at: "2026-12-24T10:00:00Z" });
    const seen: Array<string | null> = [];
    server.use(
      http.get("https://api.test/v1/anonymous", ({ request }) => {
        seen.push(request.headers.get("authorization"));
        return HttpResponse.json({ ok: true });
      }),
      http.get("https://api.test/v1/protected", ({ request }) => {
        seen.push(request.headers.get("authorization"));
        return HttpResponse.json({ ok: true });
      }),
    );

    const client = new ApiClient("https://api.test");
    await client.request("/v1/anonymous", { auth: "anonymous", headers: { Authorization: "Bearer leak" } });
    await client.request("/v1/protected");
    expect(seen).toEqual([null, "Bearer access-marker"]);
  });

  it("rejects cross-origin paths before issuing a request", async () => {
    let calls = 0;
    server.use(
      http.get("https://api.test/v1/ok", () => {
        calls += 1;
        return HttpResponse.json({ ok: true });
      }),
    );
    const client = new ApiClient("https://api.test");
    await expect(client.request("https://evil.test/v1/ok")).rejects.toMatchObject({ code: "unknown_error" });
    await expect(client.request("//evil.test/v1/ok")).rejects.toMatchObject({ code: "unknown_error" });
    await expect(client.request("/\\evil.test/v1/ok")).rejects.toMatchObject({ code: "unknown_error" });
    expect(calls).toBe(0);
  });

  it("reads X-Next-Cursor for paginated responses", async () => {
    server.use(
      http.get("https://api.test/v1/bookings", () =>
        HttpResponse.json({ items: [{ booking_id: "1" }] }, { headers: { "X-Next-Cursor": "cursor-2" } }),
      ),
      http.get("https://api.test/v1/bookings/last", () => HttpResponse.json({ items: [] })),
    );

    const client = new ApiClient("https://api.test");
    await expect(client.requestPage<{ booking_id: string }>("/v1/bookings")).resolves.toEqual({
      items: [{ booking_id: "1" }],
      nextCursor: "cursor-2",
    });
    await expect(client.requestPage("/v1/bookings/last", { auth: "anonymous" })).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
  });
});
