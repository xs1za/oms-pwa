import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { ApiClient } from "../../src/api/http";
import { getAccessToken, setSession } from "../../src/auth/session";
import { server } from "../mocks/server";

describe("ApiClient", () => {
  it("uses one refresh for concurrent 401 responses and replays safe GET requests", async () => {
    await setSession({ access_token: "access-old", refresh_token: "refresh-old", token_type: "bearer", expires_at: "2026-12-24T10:00:00Z" });
    let refreshCalls = 0;
    const seenAuthorization: string[] = [];

    server.use(
      http.post("http://api.test/v1/auth/refresh", async ({ request }) => {
        refreshCalls += 1;
        const body = (await request.json()) as { refresh_token: string };
        expect(body.refresh_token).toBe("refresh-old");
        return HttpResponse.json({ access_token: "access-new", refresh_token: "refresh-new", token_type: "bearer", expires_at: "2026-12-24T11:00:00Z" });
      }),
      http.get("http://api.test/v1/protected/:id", ({ request }) => {
        const authorization = request.headers.get("authorization") ?? "";
        seenAuthorization.push(authorization);
        if (authorization === "Bearer access-old") {
          return HttpResponse.json({ detail: { code: "invalid_token", message: "Expired" } }, { status: 401 });
        }
        return HttpResponse.json({ ok: true });
      }),
    );

    const client = new ApiClient("http://api.test");
    const results = await Promise.all([
      client.request<{ ok: boolean }>("/v1/protected/1"),
      client.request<{ ok: boolean }>("/v1/protected/2"),
      client.request<{ ok: boolean }>("/v1/protected/3"),
    ]);

    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(refreshCalls).toBe(1);
    expect(getAccessToken()).toBe("access-new");
    expect(seenAuthorization).toContain("Bearer access-new");
  });

  it("does not automatically replay a POST", async () => {
    await setSession({ access_token: "access-old", refresh_token: "refresh-old", token_type: "bearer", expires_at: "2026-12-24T10:00:00Z" });
    let postCalls = 0;
    server.use(
      http.post("http://api.test/v1/auth/refresh", () =>
        HttpResponse.json({ access_token: "access-new", refresh_token: "refresh-new", token_type: "bearer", expires_at: "2026-12-24T11:00:00Z" }),
      ),
      http.post("http://api.test/v1/bookings", () => {
        postCalls += 1;
        return HttpResponse.json({ detail: { code: "invalid_token", message: "Expired" } }, { status: 401 });
      }),
    );

    const client = new ApiClient("http://api.test");
    await expect(client.request("/v1/bookings", { method: "POST", body: {}, idempotencyKey: "key-1" })).rejects.toMatchObject({ code: "invalid_token" });
    expect(postCalls).toBe(1);
    expect(getAccessToken()).toBe("access-new");
  });
});
