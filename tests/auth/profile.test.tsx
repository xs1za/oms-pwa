import "@testing-library/jest-dom/vitest";
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setSession } from "../../src/auth/session";
import { server } from "../mocks/server";
import { apiBase, buildProfile, renderAppAt } from "./authTestUtils";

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

describe("profile page", () => {
  beforeEach(async () => {
    window.__PWA_CONFIG__ = { API_BASE_URL: apiBase };
    await seedSignedInSession();
  });

  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
    delete window.__PWA_CONFIG__;
  });

  it("shows an error and retries the profile request", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get(profileUrl, () => {
        calls += 1;
        if (calls <= 2) {
          return HttpResponse.json(
            { detail: { code: "people_service_unavailable", message: "OMS2 unavailable" } },
            { status: 503 },
          );
        }
        return HttpResponse.json(buildProfile(false));
      }),
    );

    renderAppAt("/profile");
    expect(await screen.findByRole("heading", { name: "Не удалось загрузить профиль" })).toBeInTheDocument();
    expect(screen.getByText("Сервис временно недоступен. Попробуйте позже.")).toBeInTheDocument();
    expect(calls).toBe(2);

    await user.click(screen.getByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Документы на проверке. Раздел документов показывает состав и статус.")).toBeInTheDocument();
    expect(calls).toBe(3);
  });

  it("aborts the performer_profile_sync_pending retry loop on unmount", async () => {
    vi.useFakeTimers();
    try {
      let calls = 0;
      server.use(
        http.get(profileUrl, () => {
          calls += 1;
          return HttpResponse.json(
            { detail: { code: "performer_profile_sync_pending", message: "Pending" } },
            { status: 409 },
          );
        }),
      );

      const view = renderAppAt("/profile");
      await vi.advanceTimersByTimeAsync(0);
      expect(calls).toBe(1);

      view.unmount();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(calls).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
