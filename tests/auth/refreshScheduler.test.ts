import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAccessToken, setSession } from "../../src/auth/session";
import {
  startSessionRefreshScheduler,
  stopSessionRefreshSchedulerForTests,
} from "../../src/features/auth/session/refreshScheduler";
import { server } from "../mocks/server";
import { apiBase } from "./authTestUtils";

const refreshUrl = `${apiBase}/v1/auth/refresh`;

describe("session refresh scheduler", () => {
  beforeEach(() => {
    window.__PWA_CONFIG__ = { API_BASE_URL: apiBase };
  });

  afterEach(() => {
    stopSessionRefreshSchedulerForTests();
    delete window.__PWA_CONFIG__;
  });

  it("schedules a refresh before access token expiry and reschedules after rotation", async () => {
    await setSession({
      access_token: "access-old",
      refresh_token: "refresh-old",
      token_type: "bearer",
      expires_at: new Date(Date.now() + 31_000).toISOString(),
    });

    const realSetTimeout = window.setTimeout.bind(window);
    const scheduled: Array<{ delay: number; run: () => void }> = [];
    const setTimeoutSpy = vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      if (typeof handler === "function" && typeof timeout === "number" && timeout >= 1_000) {
        scheduled.push({
          delay: timeout,
          run: () => (handler as (...handlerArgs: unknown[]) => void)(...args),
        });
        return realSetTimeout(() => undefined, 0);
      }
      return realSetTimeout(handler, timeout, ...args);
    }) as typeof window.setTimeout);

    let refreshCalls = 0;
    server.use(
      http.post(refreshUrl, async ({ request }) => {
        refreshCalls += 1;
        expect(await request.json()).toEqual({ refresh_token: "refresh-old" });
        return HttpResponse.json({
          access_token: "access-new",
          token_type: "bearer",
          expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
          refresh_token: "refresh-new",
        });
      }),
    );

    const stop = startSessionRefreshScheduler();
    try {
      expect(scheduled).toHaveLength(1);
      expect(scheduled[0]?.delay).toBe(1_000);
      expect(refreshCalls).toBe(0);

      scheduled[0]?.run();
      await vi.waitFor(() => expect(getAccessToken()).toBe("access-new"));
      expect(refreshCalls).toBe(1);
      expect(scheduled.length).toBeGreaterThanOrEqual(2);
      const rotationDelay = scheduled.find((entry) => entry.delay >= 560_000)?.delay;
      expect(rotationDelay).toBeDefined();
      expect(rotationDelay).toBeLessThanOrEqual(570_000);
    } finally {
      stop();
      setTimeoutSpy.mockRestore();
    }
  });
});
