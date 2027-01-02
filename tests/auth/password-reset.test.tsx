import "@testing-library/jest-dom/vitest";
import { QueryClient } from "@tanstack/react-query";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAccessToken, hasRefreshToken, setSession } from "../../src/auth/session";
import { clearRetryTimer, retryTimerKeys, saveRetryTimerSeconds } from "../../src/features/auth/session/retryTimers";
import { server } from "../mocks/server";
import { apiBase, renderAppAt } from "./authTestUtils";

const requestUrl = `${apiBase}/v1/auth/password-reset/requests`;
const confirmUrl = `${apiBase}/v1/auth/password-reset/confirm`;

function futureIso(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

async function requestReset(user: ReturnType<typeof userEvent.setup>, phone = "+79991234567") {
  await user.type(screen.getByLabelText("Телефон"), phone);
  await user.click(screen.getByRole("button", { name: "Получить код" }));
}

async function fillConfirm(user: ReturnType<typeof userEvent.setup>, code = "000000", password = "New-pass-123") {
  await user.type(screen.getByLabelText("Код из SMS"), code);
  await user.type(screen.getByLabelText("Новый пароль"), password);
  await user.click(screen.getByRole("button", { name: "Изменить пароль" }));
}

describe("password reset flow", () => {
  beforeEach(() => {
    window.__PWA_CONFIG__ = { API_BASE_URL: apiBase };
  });

  afterEach(() => {
    cleanup();
    clearRetryTimer(retryTimerKeys.passwordReset);
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
    delete window.__PWA_CONFIG__;
  });

  it("requests reset, shows request_id/expires_at/delivery_channel and sends confirm payload", async () => {
    const user = userEvent.setup();
    let requestBody: unknown;
    let confirmBody: unknown;
    const expiresAt = futureIso(10);
    server.use(
      http.post(requestUrl, async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json({
          request_id: "reset-request-1",
          expires_at: expiresAt,
          delivery_channel: "sms",
        });
      }),
      http.post(confirmUrl, async ({ request }) => {
        confirmBody = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderAppAt("/password-reset");
    await requestReset(user);

    expect(await screen.findByText("reset-request-1")).toBeInTheDocument();
    expect(screen.getByText(expiresAt)).toBeInTheDocument();
    expect(screen.getByText("sms")).toBeInTheDocument();
    expect(requestBody).toEqual({ phone: "+79991234567" });

    await fillConfirm(user);

    await waitFor(() => expect(window.location.pathname).toBe("/login"));
    expect(confirmBody).toEqual({
      request_id: "reset-request-1",
      code: "000000",
      new_password: "New-pass-123",
    });
    expect(await screen.findByText("Пароль изменён. Войдите с новым паролем.")).toBeInTheDocument();
  });

  it("clears local session, QueryClient, IndexedDB and Cache Storage after 204 and requires login again", async () => {
    const user = userEvent.setup();
    const clearQueryClient = vi.spyOn(QueryClient.prototype, "clear");
    const deletedCaches: string[] = [];
    Object.defineProperty(globalThis, "caches", {
      configurable: true,
      value: {
        keys: async () => ["oms-shell-v1", "oms-api-v1"],
        delete: async (key: string) => {
          deletedCaches.push(key);
          return true;
        },
      },
    });

    await setSession({
      access_token: "access-marker",
      refresh_token: "refresh-marker",
      token_type: "bearer",
      expires_at: futureIso(60),
      refresh_expires_at: futureIso(600),
    });
    server.use(
      http.post(requestUrl, () =>
        HttpResponse.json({
          request_id: "reset-request-2",
          expires_at: futureIso(10),
          delivery_channel: "sms",
        }),
      ),
      http.post(confirmUrl, () => new HttpResponse(null, { status: 204 })),
    );

    renderAppAt("/password-reset");
    await requestReset(user);
    await screen.findByText("reset-request-2");
    await fillConfirm(user);

    await waitFor(() => expect(window.location.pathname).toBe("/login"));
    expect(getAccessToken()).toBeNull();
    const remainingDatabases = await indexedDB.databases();
    expect(remainingDatabases.map((database) => database.name)).not.toContain("oms-performer-pwa");
    expect(await hasRefreshToken()).toBe(false);
    expect(clearQueryClient).toHaveBeenCalled();
    expect(deletedCaches.sort()).toEqual(["oms-api-v1", "oms-shell-v1"]);
    expect(screen.getByRole("heading", { name: "Вход" })).toBeInTheDocument();
  });

  it("returns to request step on 429 too_many_attempts after confirmation", async () => {
    const user = userEvent.setup();
    let requestCalls = 0;
    server.use(
      http.post(requestUrl, () => {
        requestCalls += 1;
        return HttpResponse.json({
          request_id: "reset-too-many",
          expires_at: futureIso(10),
          delivery_channel: "sms",
        });
      }),
      http.post(confirmUrl, () =>
        HttpResponse.json(
          { detail: { code: "too_many_attempts", message: "Too many attempts" } },
          { status: 429 },
        ),
      ),
    );

    renderAppAt("/password-reset");
    await requestReset(user);
    await screen.findByText("reset-too-many");
    await fillConfirm(user);

    expect(await screen.findByRole("alert")).toHaveTextContent("Превышено число попыток ввода кода");
    expect(screen.queryByLabelText("Код из SMS")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Запросить новый код" }));
    expect(screen.getByLabelText("Телефон")).toHaveValue("+79991234567");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeEnabled();
    expect(requestCalls).toBe(1);
  });

  it("blocks password reset with the shared SMS cooldown stored by registration for the same phone", async () => {
    const user = userEvent.setup();
    saveRetryTimerSeconds(retryTimerKeys.registrationOtp, 120, "+79991234567");
    let requestCalls = 0;
    server.use(
      http.post(requestUrl, () => {
        requestCalls += 1;
        return HttpResponse.json({
          request_id: "reset-shared-timer",
          expires_at: futureIso(10),
          delivery_channel: "sms",
        });
      }),
    );

    renderAppAt("/password-reset");
    const phoneInput = screen.getByLabelText("Телефон");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeDisabled();

    await user.type(phoneInput, "8 (999) 123-45-67");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeDisabled();
    expect(screen.getByText(/Отправка SMS будет доступна через/)).toBeInTheDocument();
    expect(requestCalls).toBe(0);
  });

  it("blocks the same phone entered in another format by the stored reset timer", async () => {
    const user = userEvent.setup();
    saveRetryTimerSeconds(retryTimerKeys.passwordReset, 120, "+79991234567");
    let requestCalls = 0;
    server.use(
      http.post(requestUrl, () => {
        requestCalls += 1;
        return HttpResponse.json({
          request_id: "reset-same-phone-format",
          expires_at: futureIso(10),
          delivery_channel: "sms",
        });
      }),
    );

    renderAppAt("/password-reset");
    const phoneInput = screen.getByLabelText("Телефон");
    await user.type(phoneInput, "89991234567");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeDisabled();
    expect(requestCalls).toBe(0);
  });

  it("does not block a different phone with a reset timer stored for another number", async () => {
    const user = userEvent.setup();
    saveRetryTimerSeconds(retryTimerKeys.passwordReset, 120, "+79991234567");
    const bodies: unknown[] = [];
    server.use(
      http.post(requestUrl, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({
          request_id: "reset-other-phone",
          expires_at: futureIso(10),
          delivery_channel: "sms",
        });
      }),
    );

    renderAppAt("/password-reset");
    const phoneInput = screen.getByLabelText("Телефон");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeDisabled();

    await user.type(phoneInput, "+79990000000");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeEnabled();
    expect(screen.queryByText(/Отправка SMS будет доступна через/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Получить код" }));
    expect(await screen.findByText("reset-other-phone")).toBeInTheDocument();
    expect(bodies).toEqual([{ phone: "+79990000000" }]);
  });

  it("returns to the request step with a message on 410 reset_request_expired", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(requestUrl, () =>
        HttpResponse.json({
          request_id: "reset-expired",
          expires_at: futureIso(10),
          delivery_channel: "sms",
        }),
      ),
      http.post(confirmUrl, () =>
        HttpResponse.json(
          { detail: { code: "reset_request_expired", message: "Request expired" } },
          { status: 410 },
        ),
      ),
    );

    renderAppAt("/password-reset");
    await requestReset(user);
    await screen.findByText("reset-expired");
    await fillConfirm(user);

    expect(await screen.findByRole("alert")).toHaveTextContent("Срок восстановления пароля истёк");
    await user.click(screen.getByRole("button", { name: "Запросить новый код" }));
    expect(screen.getByLabelText("Телефон")).toBeInTheDocument();
  });

  it("keeps the confirmation form on 422 invalid_code", async () => {
    const user = userEvent.setup();
    let confirmCalls = 0;
    server.use(
      http.post(requestUrl, () =>
        HttpResponse.json({
          request_id: "reset-invalid-code",
          expires_at: futureIso(10),
          delivery_channel: "sms",
        }),
      ),
      http.post(confirmUrl, () => {
        confirmCalls += 1;
        return HttpResponse.json({ detail: { code: "invalid_code", message: "Invalid code" } }, { status: 422 });
      }),
    );

    renderAppAt("/password-reset");
    await requestReset(user);
    await screen.findByText("reset-invalid-code");
    await fillConfirm(user);

    expect(await screen.findByText("Неверный код. Проверьте код из SMS.")).toBeInTheDocument();
    expect(confirmCalls).toBe(1);
    expect(screen.getByText("reset-invalid-code")).toBeInTheDocument();
  });

  it("shows a password error on 422 weak_password without dropping back to request", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(requestUrl, () =>
        HttpResponse.json({
          request_id: "reset-weak",
          expires_at: futureIso(10),
          delivery_channel: "sms",
        }),
      ),
      http.post(confirmUrl, () =>
        HttpResponse.json({ detail: { code: "weak_password", message: "Password too weak" } }, { status: 422 }),
      ),
    );

    renderAppAt("/password-reset");
    await requestReset(user);
    await screen.findByText("reset-weak");
    await fillConfirm(user, "000000", "weakpass");

    expect(await screen.findByText("Пароль должен содержать от 8 до 128 символов.")).toBeInTheDocument();
    expect(screen.getByText("reset-weak")).toBeInTheDocument();
  });

  it("blocks SMS requests for Retry-After on 429 sms_limit_exceeded and restores the timer after reload", async () => {
    const user = userEvent.setup();
    let requestCalls = 0;
    server.use(
      http.post(requestUrl, () => {
        requestCalls += 1;
        return HttpResponse.json(
          { detail: { code: "sms_limit_exceeded", message: "SMS limit exceeded" } },
          { status: 429, headers: { "Retry-After": "2" } },
        );
      }),
    );

    const first = renderAppAt("/password-reset");
    await requestReset(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("Лимит отправки SMS");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeDisabled();
    expect(screen.getByText(/Отправка SMS будет доступна через/)).toBeInTheDocument();
    expect(requestCalls).toBe(1);

    first.unmount();
    renderAppAt("/password-reset");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeDisabled();
    expect(requestCalls).toBe(1);
    await waitFor(
      () => expect(screen.getByRole("button", { name: "Получить код" })).toBeEnabled(),
      { timeout: 3000 },
    );
  });

  it("restores a stored reset timer with the same end time after remount", async () => {
    saveRetryTimerSeconds(retryTimerKeys.passwordReset, 120);
    renderAppAt("/password-reset");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeDisabled();
    const firstText = screen.getByText(/Отправка SMS будет доступна через/).textContent;
    cleanup();
    renderAppAt("/password-reset");
    expect(screen.getByText(/Отправка SMS будет доступна через/).textContent).toBe(firstText);
  });
});
