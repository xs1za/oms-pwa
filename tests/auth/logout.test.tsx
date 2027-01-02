import "@testing-library/jest-dom/vitest";
import { QueryClient } from "@tanstack/react-query";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAccessToken, hasRefreshToken, setSession } from "../../src/auth/session";
import { server } from "../mocks/server";
import { apiBase, renderAppAt } from "./authTestUtils";

const logoutUrl = `${apiBase}/v1/auth/logout`;
const profileUrl = `${apiBase}/v1/me/performer-profile`;

async function seedSignedInSession() {
  await setSession({
    access_token: "access-marker",
    refresh_token: "refresh-marker",
    token_type: "bearer",
    expires_at: new Date(Date.now() + 60 * 60_000).toISOString(),
    refresh_expires_at: new Date(Date.now() + 600 * 60_000).toISOString(),
  });
}

describe("logout flow", () => {
  beforeEach(() => {
    window.__PWA_CONFIG__ = { API_BASE_URL: apiBase };
  });

  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
    delete window.__PWA_CONFIG__;
  });

  it("posts the refresh token to /auth/logout, clears state and navigates to /login", async () => {
    const user = userEvent.setup();
    const clearQueryClient = vi.spyOn(QueryClient.prototype, "clear");
    let logoutBody: unknown;
    let logoutCalls = 0;
    const deletedCaches: string[] = [];
    Object.defineProperty(globalThis, "caches", {
      configurable: true,
      value: {
        keys: async () => ["oms-shell-v1"],
        delete: async (key: string) => {
          deletedCaches.push(key);
          return true;
        },
      },
    });
    await seedSignedInSession();
    server.use(
      http.post(logoutUrl, async ({ request }) => {
        logoutCalls += 1;
        expect(request.headers.get("authorization")).toBe("Bearer access-marker");
        logoutBody = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
      http.get(profileUrl, () =>
        HttpResponse.json({
          person_id: "1234",
          display_name: "Иван Петров",
          phone: "+79991234567",
          email: null,
          engagement_type: "self_employed",
          engagement_type_validation_status: "pending",
          medical_book_status: "none",
          funnel_stage: "PERFORMER_DOCS_PENDING",
          rating: 4,
          rating_max: 5,
          booking_blocked: false,
          block_reason: null,
          booking_eligibility: { can_book: true, reasons: [] },
          missing_documents: [],
          documents: [],
          identifiers: [],
          updated_at: "2026-12-24T10:00:00Z",
        }),
      ),
    );

    renderAppAt("/profile");
    expect(await screen.findByText("Профиль готов к бронированию смен.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Выйти" }));

    await waitFor(() => expect(window.location.pathname).toBe("/login"));
    expect(logoutCalls).toBe(1);
    expect(logoutBody).toEqual({ refresh_token: "refresh-marker" });
    expect(getAccessToken()).toBeNull();
    const remainingDatabases = await indexedDB.databases();
    expect(remainingDatabases.map((database) => database.name)).not.toContain("oms-performer-pwa");
    expect(await hasRefreshToken()).toBe(false);
    expect(deletedCaches).toEqual(["oms-shell-v1"]);
    expect(clearQueryClient).toHaveBeenCalled();
    expect(await screen.findByText("Вы вышли из аккаунта.")).toBeInTheDocument();
  });

  it("refreshes an expired access token and replays logout with the rotated refresh token", async () => {
    const user = userEvent.setup();
    await setSession({
      access_token: "access-expired",
      refresh_token: "refresh-old",
      token_type: "bearer",
      expires_at: new Date(Date.now() - 60_000).toISOString(),
      refresh_expires_at: new Date(Date.now() + 600 * 60_000).toISOString(),
    });
    let refreshCalls = 0;
    const logoutTokens: Array<string | null> = [];
    const logoutBodies: unknown[] = [];
    server.use(
      http.post(`${apiBase}/v1/auth/refresh`, async ({ request }) => {
        refreshCalls += 1;
        expect(await request.json()).toEqual({ refresh_token: "refresh-old" });
        return HttpResponse.json({
          access_token: "access-new",
          token_type: "bearer",
          expires_at: new Date(Date.now() + 60 * 60_000).toISOString(),
          refresh_token: "refresh-new",
        });
      }),
      http.post(logoutUrl, async ({ request }) => {
        logoutTokens.push(request.headers.get("authorization"));
        logoutBodies.push(await request.json());
        if (request.headers.get("authorization") === "Bearer access-expired") {
          return HttpResponse.json({ detail: { code: "invalid_token", message: "Expired" } }, { status: 401 });
        }
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderAppAt("/shifts");
    await user.click(screen.getByRole("button", { name: "Выйти" }));

    await waitFor(() => expect(window.location.pathname).toBe("/login"));
    expect(refreshCalls).toBe(1);
    expect(logoutTokens).toEqual(["Bearer access-expired", "Bearer access-new"]);
    expect(logoutBodies).toEqual([{ refresh_token: "refresh-old" }, { refresh_token: "refresh-new" }]);
    expect(getAccessToken()).toBeNull();
    const remainingDatabases = await indexedDB.databases();
    expect(remainingDatabases.map((database) => database.name)).not.toContain("oms-performer-pwa");
    expect(await hasRefreshToken()).toBe(false);
    expect(await screen.findByText("Вы вышли из аккаунта.")).toBeInTheDocument();
  });

  it("clears local state and shows a message when the logout request fails with a network error", async () => {
    const user = userEvent.setup();
    await seedSignedInSession();
    server.use(http.post(logoutUrl, () => HttpResponse.error()));

    renderAppAt("/shifts");
    await user.click(screen.getByRole("button", { name: "Выйти" }));

    await waitFor(() => expect(window.location.pathname).toBe("/login"));
    expect(getAccessToken()).toBeNull();
    const remainingDatabases = await indexedDB.databases();
    expect(remainingDatabases.map((database) => database.name)).not.toContain("oms-performer-pwa");
    expect(await hasRefreshToken()).toBe(false);
    expect(await screen.findByText("Сеанс завершён на устройстве.")).toBeInTheDocument();
  });

  it("redirects protected routes without a session to /login and keeps the original path", async () => {
    renderAppAt("/shifts?filter=city");
    expect(await screen.findByRole("heading", { name: "Вход" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/login");
    expect(new URLSearchParams(window.location.search).get("next")).toBe("/shifts?filter=city");
  });

  it("redirects /profile without a session to /login", async () => {
    renderAppAt("/profile");
    expect(await screen.findByRole("heading", { name: "Вход" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/login");
    expect(new URLSearchParams(window.location.search).get("next")).toBe("/profile");
  });

  it("keeps /shift-offers accessible without a session", async () => {
    renderAppAt("/shift-offers");
    await waitFor(() => expect(window.location.pathname).toBe("/shift-offers"));
    expect(screen.queryByRole("heading", { name: "Вход" })).not.toBeInTheDocument();
  });
});
