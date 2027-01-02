import "@testing-library/jest-dom/vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAccessToken, hasRefreshToken } from "../../src/auth/session";
import { clearRetryTimer, retryTimerKeys, saveRetryTimerSeconds } from "../../src/features/auth/session/retryTimers";
import { server } from "../mocks/server";
import { apiBase, buildMe, buildProfile, buildTokenResponse, renderAppAt } from "./authTestUtils";

const tokenUrl = `${apiBase}/v1/auth/token`;
const meUrl = `${apiBase}/v1/auth/me`;
const profileUrl = `${apiBase}/v1/me/performer-profile`;

function installSuccessfulSignIn(canBook: boolean, profileCalls?: { count: number }) {
  server.use(
    http.post(tokenUrl, () => HttpResponse.json(buildTokenResponse())),
    http.get(meUrl, () => HttpResponse.json(buildMe())),
    http.get(profileUrl, () => {
      if (profileCalls) profileCalls.count += 1;
      return HttpResponse.json(buildProfile(canBook));
    }),
  );
}

async function fillLogin(user: ReturnType<typeof userEvent.setup>, username = "+79991234567", password = "S3cure-pass") {
  await user.type(screen.getByLabelText("Логин или телефон"), username);
  await user.type(screen.getByLabelText("Пароль"), password);
}

describe("login flow", () => {
  beforeEach(() => {
    window.__PWA_CONFIG__ = { API_BASE_URL: apiBase };
  });

  afterEach(() => {
    cleanup();
    clearRetryTimer(retryTimerKeys.login);
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
    delete window.__PWA_CONFIG__;
  });

  it("logs in by E.164 phone, keeps access in memory, refresh in IndexedDB and routes to /shifts", async () => {
    const user = userEvent.setup();
    let loginBody: unknown;
    const profileCalls = { count: 0 };
    server.use(
      http.post(tokenUrl, async ({ request }) => {
        loginBody = await request.json();
        return HttpResponse.json(buildTokenResponse());
      }),
      http.get(meUrl, () => HttpResponse.json(buildMe())),
      http.get(profileUrl, () => {
        profileCalls.count += 1;
        return HttpResponse.json(buildProfile(true));
      }),
    );

    renderAppAt("/login");
    await fillLogin(user);
    await user.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => expect(window.location.pathname).toBe("/shifts"));
    expect(loginBody).toEqual({ username: "+79991234567", password: "S3cure-pass" });
    expect(profileCalls.count).toBe(1);
    expect(getAccessToken()).toBe("access-marker");
    expect(await hasRefreshToken()).toBe(true);
    expect(window.localStorage.length).toBe(0);
    expect(JSON.stringify(window.sessionStorage)).not.toContain("access-marker");
    expect(JSON.stringify(window.sessionStorage)).not.toContain("refresh-marker");
  });

  it("routes to /profile with eligibility reasons when can_book is false", async () => {
    const user = userEvent.setup();
    installSuccessfulSignIn(false);
    renderAppAt("/login");
    await fillLogin(user, "ivan.petrov");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(await screen.findByText("Документы на проверке. Раздел документов показывает состав и статус.")).toBeInTheDocument();
    expect(screen.getByText("Тип занятости не подтверждён. Раздел типа занятости.")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/profile");
  });

  it("returns to the protected path saved in next after login", async () => {
    const user = userEvent.setup();
    installSuccessfulSignIn(true);
    renderAppAt("/shifts?filter=city");

    expect(await screen.findByRole("heading", { name: "Вход" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/login");
    expect(new URLSearchParams(window.location.search).get("next")).toBe("/shifts?filter=city");

    await fillLogin(user);
    await user.click(screen.getByRole("button", { name: "Войти" }));
    await waitFor(() => expect(window.location.pathname).toBe("/shifts"));
    expect(window.location.search).toBe("?filter=city");
  });

  it("rejects login when /auth/me has no performer role and clears tokens", async () => {
    const user = userEvent.setup();
    let profileCalls = 0;
    server.use(
      http.post(tokenUrl, () => HttpResponse.json(buildTokenResponse())),
      http.get(meUrl, () => HttpResponse.json(buildMe(["manager"]))),
      http.get(profileUrl, () => {
        profileCalls += 1;
        return HttpResponse.json(buildProfile(true));
      }),
    );

    renderAppAt("/login");
    await fillLogin(user);
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Недоступна роль исполнителя");
    expect(profileCalls).toBe(0);
    expect(getAccessToken()).toBeNull();
    expect(await hasRefreshToken()).toBe(false);
    expect(window.location.pathname).toBe("/login");
  });

  it("shows a waiting screen for 403 performer_account_not_linked and lets the user retry later", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(tokenUrl, () => HttpResponse.json(buildTokenResponse())),
      http.get(meUrl, () => HttpResponse.json(buildMe())),
      http.get(profileUrl, () =>
        HttpResponse.json(
          { detail: { code: "performer_account_not_linked", message: "Account is not linked" } },
          { status: 403 },
        ),
      ),
    );

    renderAppAt("/login");
    await fillLogin(user, "ivan.petrov");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(await screen.findByRole("heading", { name: "Ожидается привязка аккаунта" })).toBeInTheDocument();
    expect(screen.getByText(/Повторите вход позже/)).toBeInTheDocument();
    expect(getAccessToken()).toBeNull();
    expect(await hasRefreshToken()).toBe(false);

    await user.click(screen.getByRole("button", { name: "Повторить вход" }));
    expect(screen.getByRole("heading", { name: "Вход" })).toBeInTheDocument();
    expect(screen.getByLabelText("Логин или телефон")).toHaveValue("ivan.petrov");
  });

  it("shows a generic error for 401 invalid_token", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(tokenUrl, () =>
        HttpResponse.json({ detail: { code: "invalid_token", message: "Invalid credentials" } }, { status: 401 }),
      ),
    );

    renderAppAt("/login");
    await fillLogin(user, "ivan.petrov", "wrong-password");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Неверный логин или пароль.");
    expect(screen.getByLabelText("Логин или телефон")).toHaveValue("ivan.petrov");
  });

  it("shows the generic error for a 401 with an unknown code instead of invalid credentials", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(tokenUrl, () =>
        HttpResponse.json({ detail: { code: "unlisted_auth_code", message: "Unknown failure" } }, { status: 401 }),
      ),
    );

    renderAppAt("/login");
    await fillLogin(user, "ivan.petrov", "wrong-password");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Не удалось выполнить действие. Повторите попытку позже.");
    expect(alert).not.toHaveTextContent("Неверный логин или пароль.");
  });

  it("retries 409 performer_profile_sync_pending every 5 seconds and signs in after the profile syncs", async () => {
    const user = userEvent.setup();
    let profileCalls = 0;
    const retryDelays: number[] = [];
    const realSetTimeout = window.setTimeout.bind(window);
    const setTimeoutSpy = vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      if (timeout === 5_000) {
        retryDelays.push(timeout);
        return realSetTimeout(handler, 0, ...args);
      }
      return realSetTimeout(handler, timeout, ...args);
    }) as typeof window.setTimeout);

    try {
      server.use(
        http.post(tokenUrl, () => HttpResponse.json(buildTokenResponse())),
        http.get(meUrl, () => HttpResponse.json(buildMe())),
        http.get(profileUrl, () => {
          profileCalls += 1;
          if (profileCalls <= 2) {
            return HttpResponse.json(
              { detail: { code: "performer_profile_sync_pending", message: "Sync pending" } },
              { status: 409 },
            );
          }
          return HttpResponse.json(buildProfile(true));
        }),
      );

      renderAppAt("/login");
      await fillLogin(user);
      await user.click(screen.getByRole("button", { name: "Войти" }));

      await waitFor(() => expect(window.location.pathname).toBe("/shifts"));
      expect(profileCalls).toBe(3);
      expect(retryDelays).toEqual([5_000, 5_000]);
      expect(getAccessToken()).toBe("access-marker");
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it("keeps the login on 503 people_service_unavailable and does not retry POST automatically", async () => {
    const user = userEvent.setup();
    let loginCalls = 0;
    server.use(
      http.post(tokenUrl, () => {
        loginCalls += 1;
        return HttpResponse.json(
          { detail: { code: "people_service_unavailable", message: "OMS2 unavailable" } },
          { status: 503 },
        );
      }),
    );

    renderAppAt("/login");
    await fillLogin(user, "ivan.petrov");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Сервис временно недоступен");
    expect(loginCalls).toBe(1);
    expect(screen.getByLabelText("Логин или телефон")).toHaveValue("ivan.petrov");
  });

  it("blocks login for Retry-After, restores the timer after reload and unlocks at zero", async () => {
    const user = userEvent.setup();
    let loginCalls = 0;
    server.use(
      http.post(tokenUrl, () => {
        loginCalls += 1;
        if (loginCalls === 1) {
          return HttpResponse.json(
            { detail: { code: "login_rate_limited", message: "Too many login attempts" } },
            { status: 429, headers: { "Retry-After": "2" } },
          );
        }
        return HttpResponse.json(buildTokenResponse());
      }),
      http.get(meUrl, () => HttpResponse.json(buildMe())),
      http.get(profileUrl, () => HttpResponse.json(buildProfile(true))),
    );

    const first = renderAppAt("/login");
    await fillLogin(user);
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Слишком много попыток входа");
    expect(screen.getByRole("button", { name: "Войти" })).toBeDisabled();
    expect(screen.getByText(/Повторить вход можно через/)).toBeInTheDocument();
    expect(loginCalls).toBe(1);

    first.unmount();
    renderAppAt("/login");
    expect(screen.getByRole("button", { name: "Войти" })).toBeDisabled();
    expect(screen.getByText(/Повторить вход можно через/)).toBeInTheDocument();
    expect(loginCalls).toBe(1);

    await fillLogin(user);
    const button = screen.getByRole("button", { name: "Войти" });
    await waitFor(() => expect(button).toBeEnabled(), { timeout: 3000 });
    await user.click(button);
    await waitFor(() => expect(window.location.pathname).toBe("/shifts"));
    expect(loginCalls).toBe(2);
  });

  it("restores a stored login timer with the same end time", async () => {
    saveRetryTimerSeconds(retryTimerKeys.login, 120);
    renderAppAt("/login");
    expect(screen.getByRole("button", { name: "Войти" })).toBeDisabled();
    const firstText = screen.getByText(/Повторить вход можно через/).textContent;
    cleanup();
    renderAppAt("/login");
    expect(screen.getByText(/Повторить вход можно через/).textContent).toBe(firstText);
    expect(screen.getByRole("button", { name: "Войти" })).toBeDisabled();
  });

  it("validates phone E.164 client-side without sending a request", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.post(tokenUrl, () => {
        calls += 1;
        return HttpResponse.json(buildTokenResponse());
      }),
    );
    renderAppAt("/login");
    await fillLogin(user, "+123", "password-1");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(await screen.findByText(/Укажите телефон в формате E\.164/)).toBeInTheDocument();
    expect(calls).toBe(0);
  });
});
