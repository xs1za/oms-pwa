import "@testing-library/jest-dom/vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAccessToken, hasRefreshToken } from "../../src/auth/session";
import { saveRegistrationTicket } from "../../src/features/auth/session/registrationTicket";
import { server } from "../mocks/server";
import { apiBase, buildMe, buildProfile, buildTokenResponse, renderAppAt } from "./authTestUtils";

const registrationUrl = `${apiBase}/v1/auth/registration`;
const phoneVerificationsUrl = `${apiBase}/v1/auth/registration/phone-verifications`;
const meUrl = `${apiBase}/v1/auth/me`;
const profileUrl = `${apiBase}/v1/me/performer-profile`;

function futureIso(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function seedTicket(ticket = "ticket-1"): void {
  saveRegistrationTicket({
    registration_ticket: ticket,
    expires_at: futureIso(15),
    phone: "+79991234567",
  });
}

async function fillProfileForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Фамилия"), "Петров");
  await user.type(screen.getByLabelText("Имя"), "Иван");
  await user.type(screen.getByLabelText("Отчество"), "Сергеевич");
  await user.selectOptions(screen.getByLabelText("Пол"), "M");
  await user.type(screen.getByLabelText("Email"), "ivan@example.com");
  await user.type(screen.getByLabelText("Пароль"), "S3cure-pass");
  await user.click(screen.getByLabelText(/обработку персональных данных/));
  await user.click(screen.getByLabelText(/самозанятых/));
}

function installSuccessProfileHandlers(canBook: boolean) {
  server.use(
    http.get(meUrl, ({ request }) => {
      expect(request.headers.get("authorization")).toBe("Bearer access-marker");
      return HttpResponse.json(buildMe());
    }),
    http.get(profileUrl, ({ request }) => {
      expect(request.headers.get("authorization")).toBe("Bearer access-marker");
      return HttpResponse.json(buildProfile(canBook));
    }),
  );
}

describe("registration flow", () => {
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

  it("runs phone OTP, stores ticket, sends consents and registers to /shifts", async () => {
    const user = userEvent.setup();
    let startBody: unknown;
    let confirmBody: unknown;
    let registrationBody: Record<string, unknown> | null = null;
    let idempotencyKey: string | null = null;

    server.use(
      http.post(phoneVerificationsUrl, async ({ request }) => {
        startBody = await request.json();
        return HttpResponse.json(
          {
            challenge_id: "challenge-1",
            expires_at: futureIso(5),
            retry_after_seconds: 60,
            delivery_channel: "sms",
          },
          { status: 202 },
        );
      }),
      http.post(`${phoneVerificationsUrl}/challenge-1/confirm`, async ({ request }) => {
        confirmBody = await request.json();
        return HttpResponse.json({
          registration_ticket: "ticket-abc",
          expires_at: futureIso(15),
          phone: "+79991234567",
        });
      }),
      http.post(registrationUrl, async ({ request }) => {
        idempotencyKey = request.headers.get("idempotency-key");
        registrationBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            ...buildTokenResponse({ access_token: "access-marker", refresh_token: "refresh-marker" }),
            user: {
              user_id: "user-1",
              person_id: "1234",
              roles: ["performer"],
              display_name: "Иван Петров",
            },
            performer: { status: "pending_verification", funnel_stage: "PERFORMER_DOCS_PENDING" },
          },
          { status: 201 },
        );
      }),
    );
    installSuccessProfileHandlers(true);

    renderAppAt("/register");
    await user.type(screen.getByLabelText("Телефон"), "+79991234567");
    await user.click(screen.getByRole("button", { name: "Получить код" }));

    expect(await screen.findByLabelText("Код из SMS")).toBeInTheDocument();
    expect(startBody).toEqual({ phone: "+79991234567", locale: "ru-RU" });
    expect(screen.getByRole("button", { name: "Отправить код повторно" })).toBeDisabled();
    expect(screen.getByText(/Отправить код повторно можно через/)).toBeInTheDocument();

    await user.type(screen.getByLabelText("Код из SMS"), "000000");
    await user.click(screen.getByRole("button", { name: "Подтвердить телефон" }));

    expect(await screen.findByLabelText("Фамилия")).toBeInTheDocument();
    expect(confirmBody).toEqual({ code: "000000" });
    expect(JSON.stringify(window.sessionStorage)).toContain("ticket-abc");
    expect(JSON.stringify(window.sessionStorage)).toContain("+79991234567");

    await fillProfileForm(user);
    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));

    await waitFor(() => expect(window.location.pathname).toBe("/shifts"));
    expect(idempotencyKey).toMatch(/^[0-9a-f-]{36}$/i);
    expect(registrationBody).toMatchObject({
      registration_ticket: "ticket-abc",
      password: "S3cure-pass",
      last_name: "Петров",
      first_name: "Иван",
      middle_name: "Сергеевич",
      gender: "M",
      email: "ivan@example.com",
      consents: [
        { code: "personal_data_processing", version: "2026-05-01", accepted: true },
        { code: "self_employed_terms", version: "2026-05-01", accepted: true },
        { code: "offer_notifications", version: "2026-05-01", accepted: false },
      ],
    });
    expect(getAccessToken()).toBe("access-marker");
    expect(await hasRefreshToken()).toBe(true);
    expect(JSON.stringify(window.sessionStorage)).not.toContain("ticket-abc");
    expect(JSON.stringify(window.localStorage)).not.toContain("access-marker");
    expect(JSON.stringify(window.sessionStorage)).not.toContain("access-marker");
  });

  it("routes registration to /profile with eligibility reasons when can_book is false", async () => {
    const user = userEvent.setup();
    installSuccessProfileHandlers(false);
    server.use(
      http.post(registrationUrl, () =>
        HttpResponse.json(
          {
            ...buildTokenResponse(),
            user: { user_id: "u", person_id: "1", roles: ["performer"], display_name: null },
            performer: {},
          },
          { status: 201 },
        ),
      ),
    );
    seedTicket();
    renderAppAt("/register");
    await fillProfileForm(user);
    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));

    expect(await screen.findByText("Документы на проверке. Раздел документов показывает состав и статус.")).toBeInTheDocument();
    expect(screen.getByText("Тип занятости не подтверждён. Раздел типа занятости.")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/profile");
  });

  it("returns to phone step on 410 registration_ticket_expired and clears the ticket", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(registrationUrl, () =>
        HttpResponse.json(
          { detail: { code: "registration_ticket_expired", message: "Срок регистрации истёк" } },
          { status: 410 },
        ),
      ),
    );
    seedTicket();
    renderAppAt("/register");
    await fillProfileForm(user);
    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));

    expect(await screen.findByLabelText("Телефон")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Срок подтверждения телефона истёк");
    expect(JSON.stringify(window.sessionStorage)).not.toContain("ticket-1");
  });

  it("reuses the same ticket and Idempotency-Key on 409 registration_incomplete retry", async () => {
    const user = userEvent.setup();
    const requests: Array<{ key: string | null; ticket: unknown }> = [];
    let attempt = 0;
    installSuccessProfileHandlers(true);
    server.use(
      http.post(registrationUrl, async ({ request }) => {
        const body = (await request.json()) as { registration_ticket: string };
        requests.push({ key: request.headers.get("idempotency-key"), ticket: body.registration_ticket });
        attempt += 1;
        if (attempt === 1) {
          return HttpResponse.json(
            { detail: { code: "registration_incomplete", message: "Регистрация не завершена" } },
            { status: 409 },
          );
        }
        return HttpResponse.json(
          {
            ...buildTokenResponse(),
            user: { user_id: "u", person_id: "1", roles: ["performer"], display_name: null },
            performer: {},
          },
          { status: 201 },
        );
      }),
    );
    seedTicket("ticket-retry");
    renderAppAt("/register");
    await fillProfileForm(user);
    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Регистрация не завершена");
    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));

    await waitFor(() => expect(window.location.pathname).toBe("/shifts"));
    expect(requests).toHaveLength(2);
    expect(requests[0]).toEqual(requests[1]);
    expect(requests[0]?.ticket).toBe("ticket-retry");
    expect(requests[0]?.key).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("keeps ticket and fields on 422 weak_password and lets the user retry without a new OTP", async () => {
    const user = userEvent.setup();
    let startCalls = 0;
    let registrationCalls = 0;
    installSuccessProfileHandlers(true);
    server.use(
      http.post(phoneVerificationsUrl, () => {
        startCalls += 1;
        return HttpResponse.json({ detail: { code: "validation_error", message: "unexpected" } }, { status: 500 });
      }),
      http.post(registrationUrl, async ({ request }) => {
        registrationCalls += 1;
        const body = (await request.json()) as { registration_ticket: string };
        expect(body.registration_ticket).toBe("ticket-weak");
        if (registrationCalls === 1) {
          return HttpResponse.json(
            { detail: { code: "weak_password", message: "weak" } },
            { status: 422 },
          );
        }
        return HttpResponse.json(
          {
            ...buildTokenResponse(),
            user: { user_id: "u", person_id: "1", roles: ["performer"], display_name: null },
            performer: {},
          },
          { status: 201 },
        );
      }),
    );
    seedTicket("ticket-weak");
    renderAppAt("/register");
    await fillProfileForm(user);
    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));

    expect(await screen.findByText("Пароль должен содержать от 8 до 128 символов.")).toBeInTheDocument();
    expect(screen.getByLabelText("Фамилия")).toHaveValue("Петров");
    expect(JSON.stringify(window.sessionStorage)).toContain("ticket-weak");
    expect(startCalls).toBe(0);

    const password = screen.getByLabelText("Пароль");
    await user.clear(password);
    await user.type(password, "Another-pass-1");
    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));
    await waitFor(() => expect(window.location.pathname).toBe("/shifts"));
    expect(registrationCalls).toBe(2);
    expect(startCalls).toBe(0);
  });

  it("keeps ticket and fields on 422 consent_required", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(registrationUrl, () =>
        HttpResponse.json({ detail: { code: "consent_required", message: "Consent required" } }, { status: 422 }),
      ),
    );
    seedTicket("ticket-consent");
    renderAppAt("/register");
    await fillProfileForm(user);
    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));

    expect(await screen.findByText("Примите обязательные согласия.")).toBeInTheDocument();
    expect(screen.getByLabelText("Имя")).toHaveValue("Иван");
    expect(JSON.stringify(window.sessionStorage)).toContain("ticket-consent");
  });

  it("navigates to /login on 409 registration_already_completed", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(registrationUrl, () =>
        HttpResponse.json(
          { detail: { code: "registration_already_completed", message: "already" } },
          { status: 409 },
        ),
      ),
    );
    seedTicket("ticket-done");
    renderAppAt("/register");
    await fillProfileForm(user);
    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));

    await waitFor(() => expect(window.location.pathname).toBe("/login"));
    expect(screen.getByRole("heading", { name: "Вход" })).toBeInTheDocument();
    expect(JSON.stringify(window.sessionStorage)).not.toContain("ticket-done");
  });

  it("blocks SMS resend for Retry-After, restores it after remount and sends only after countdown", async () => {
    const user = userEvent.setup();
    let startCalls = 0;
    server.use(
      http.post(phoneVerificationsUrl, () => {
        startCalls += 1;
        if (startCalls === 1) {
          return HttpResponse.json(
            { detail: { code: "sms_limit_exceeded", message: "limit" } },
            { status: 429, headers: { "Retry-After": "2" } },
          );
        }
        return HttpResponse.json(
          {
            challenge_id: "challenge-after-timer",
            expires_at: futureIso(5),
            retry_after_seconds: 60,
            delivery_channel: "sms",
          },
          { status: 202 },
        );
      }),
    );

    const first = renderAppAt("/register");
    await user.type(screen.getByLabelText("Телефон"), "+79991234567");
    await user.click(screen.getByRole("button", { name: "Получить код" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Лимит отправки SMS");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeDisabled();
    expect(screen.getByText(/Отправка SMS доступна через/)).toBeInTheDocument();
    expect(startCalls).toBe(1);

    first.unmount();
    renderAppAt("/register");
    expect(screen.getByLabelText("Телефон")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeDisabled();
    expect(startCalls).toBe(1);

    const button = screen.getByRole("button", { name: "Получить код" });
    await waitFor(() => expect(button).toBeEnabled(), { timeout: 3000 });
    await user.type(screen.getByLabelText("Телефон"), "+79991234567");
    await user.click(button);
    expect(await screen.findByLabelText("Код из SMS")).toBeInTheDocument();
    expect(startCalls).toBe(2);
  });

  it("returns to phone step with a message on 410 registration_challenge_expired and clears the challenge", async () => {
    const user = userEvent.setup();
    server.use(
      http.post(phoneVerificationsUrl, () =>
        HttpResponse.json(
          {
            challenge_id: "challenge-expired",
            expires_at: futureIso(5),
            retry_after_seconds: 60,
            delivery_channel: "sms",
          },
          { status: 202 },
        ),
      ),
      http.post(`${phoneVerificationsUrl}/challenge-expired/confirm`, () =>
        HttpResponse.json(
          { detail: { code: "registration_challenge_expired", message: "Expired" } },
          { status: 410 },
        ),
      ),
    );

    renderAppAt("/register");
    await user.type(screen.getByLabelText("Телефон"), "+79991234567");
    await user.click(screen.getByRole("button", { name: "Получить код" }));
    await screen.findByLabelText("Код из SMS");
    await user.type(screen.getByLabelText("Код из SMS"), "000000");
    await user.click(screen.getByRole("button", { name: "Подтвердить телефон" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Срок действия кода подтверждения истёк");
    expect(screen.getByLabelText("Телефон")).toHaveValue("+79991234567");
    expect(JSON.stringify(window.sessionStorage)).not.toContain("challenge-expired");
  });

  it("keeps the SMS timer blocked when the same phone is entered in another format", async () => {
    const user = userEvent.setup();
    let startCalls = 0;
    server.use(
      http.post(phoneVerificationsUrl, () => {
        startCalls += 1;
        return HttpResponse.json(
          { detail: { code: "sms_limit_exceeded", message: "limit" } },
          { status: 429, headers: { "Retry-After": "60" } },
        );
      }),
    );

    renderAppAt("/register");
    const phoneInput = screen.getByLabelText("Телефон");
    await user.type(phoneInput, "+79991234567");
    await user.click(screen.getByRole("button", { name: "Получить код" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Лимит отправки SMS");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeDisabled();

    await user.clear(phoneInput);
    await user.type(phoneInput, "89991234567");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeDisabled();
    expect(screen.getByText(/Отправка SMS доступна через/)).toBeInTheDocument();

    await user.clear(phoneInput);
    await user.type(phoneInput, "9991234567");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeDisabled();
    expect(startCalls).toBe(1);
  });

  it("does not block a different phone with the SMS timer stored for the first number", async () => {
    const user = userEvent.setup();
    const startBodies: unknown[] = [];
    server.use(
      http.post(phoneVerificationsUrl, async ({ request }) => {
        startBodies.push(await request.json());
        if (startBodies.length === 1) {
          return HttpResponse.json(
            { detail: { code: "sms_limit_exceeded", message: "limit" } },
            { status: 429, headers: { "Retry-After": "60" } },
          );
        }
        return HttpResponse.json(
          {
            challenge_id: "challenge-other-phone",
            expires_at: futureIso(5),
            retry_after_seconds: 60,
            delivery_channel: "sms",
          },
          { status: 202 },
        );
      }),
    );

    renderAppAt("/register");
    const phoneInput = screen.getByLabelText("Телефон");
    await user.type(phoneInput, "+79991234567");
    await user.click(screen.getByRole("button", { name: "Получить код" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Лимит отправки SMS");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeDisabled();

    await user.clear(phoneInput);
    await user.type(phoneInput, "+79990000000");
    expect(screen.getByRole("button", { name: "Получить код" })).toBeEnabled();
    expect(screen.queryByText(/Отправка SMS доступна через/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Получить код" }));
    expect(await screen.findByLabelText("Код из SMS")).toBeInTheDocument();
    expect(startBodies).toEqual([
      { phone: "+79991234567", locale: "ru-RU" },
      { phone: "+79990000000", locale: "ru-RU" },
    ]);
  });

  it("keeps the ticket and fields on 503 people_service_unavailable and retries manually with the same Idempotency-Key", async () => {
    const user = userEvent.setup();
    const requests: Array<{ key: string | null; ticket: unknown }> = [];
    installSuccessProfileHandlers(true);
    server.use(
      http.post(registrationUrl, async ({ request }) => {
        const body = (await request.json()) as { registration_ticket: string };
        requests.push({ key: request.headers.get("idempotency-key"), ticket: body.registration_ticket });
        if (requests.length === 1) {
          return HttpResponse.json(
            { detail: { code: "people_service_unavailable", message: "OMS2 unavailable" } },
            { status: 503 },
          );
        }
        return HttpResponse.json(
          {
            ...buildTokenResponse(),
            user: { user_id: "u", person_id: "1", roles: ["performer"], display_name: null },
            performer: {},
          },
          { status: 201 },
        );
      }),
    );
    seedTicket("ticket-503");
    renderAppAt("/register");
    await fillProfileForm(user);
    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Сервис временно недоступен");
    expect(requests).toHaveLength(1);
    expect(screen.getByLabelText("Фамилия")).toHaveValue("Петров");
    expect(JSON.stringify(window.sessionStorage)).toContain("ticket-503");

    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));
    await waitFor(() => expect(window.location.pathname).toBe("/shifts"));
    expect(requests).toHaveLength(2);
    expect(requests[0]).toEqual(requests[1]);
    expect(requests[0]?.key).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("retries registration manually after a network error with the same ticket and Idempotency-Key", async () => {
    const user = userEvent.setup();
    const requests: Array<{ key: string | null; ticket: unknown }> = [];
    installSuccessProfileHandlers(true);
    server.use(
      http.post(registrationUrl, async ({ request }) => {
        const body = (await request.json()) as { registration_ticket: string };
        requests.push({ key: request.headers.get("idempotency-key"), ticket: body.registration_ticket });
        if (requests.length === 1) return HttpResponse.error();
        return HttpResponse.json(
          {
            ...buildTokenResponse(),
            user: { user_id: "u", person_id: "1", roles: ["performer"], display_name: null },
            performer: {},
          },
          { status: 201 },
        );
      }),
    );
    seedTicket("ticket-network");
    renderAppAt("/register");
    await fillProfileForm(user);
    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось связаться с сервером");
    expect(requests).toHaveLength(1);
    expect(screen.getByLabelText("Имя")).toHaveValue("Иван");
    expect(JSON.stringify(window.sessionStorage)).toContain("ticket-network");

    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));
    await waitFor(() => expect(window.location.pathname).toBe("/shifts"));
    expect(requests).toHaveLength(2);
    expect(requests[0]).toEqual(requests[1]);
    expect(requests[0]?.key).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("shows a validation error and sends nothing for an invalid phone", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.post(phoneVerificationsUrl, () => {
        calls += 1;
        return HttpResponse.json({}, { status: 202 });
      }),
    );
    renderAppAt("/register");
    await user.type(screen.getByLabelText("Телефон"), "123");
    await user.click(screen.getByRole("button", { name: "Получить код" }));
    expect(await screen.findByText(/Укажите корректный номер телефона/)).toBeInTheDocument();
    expect(calls).toBe(0);
  });
});

describe("registration telemetry hygiene", () => {
  beforeEach(() => {
    window.__PWA_CONFIG__ = { API_BASE_URL: apiBase };
  });

  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
    delete window.__PWA_CONFIG__;
  });

  it("does not log password, OTP, ticket or tokens during registration", async () => {
    const consoleSpies = [
      vi.spyOn(console, "log").mockImplementation(() => undefined),
      vi.spyOn(console, "info").mockImplementation(() => undefined),
      vi.spyOn(console, "warn").mockImplementation(() => undefined),
      vi.spyOn(console, "error").mockImplementation(() => undefined),
    ];
    const user = userEvent.setup();
    server.use(
      http.post(registrationUrl, () =>
        HttpResponse.json(
          {
            ...buildTokenResponse({ access_token: "secret-access", refresh_token: "secret-refresh" }),
            user: { user_id: "u", person_id: "1", roles: ["performer"], display_name: null },
            performer: {},
          },
          { status: 201 },
        ),
      ),
      http.get(meUrl, ({ request }) => {
        expect(request.headers.get("authorization")).toBe("Bearer secret-access");
        return HttpResponse.json(buildMe());
      }),
      http.get(profileUrl, ({ request }) => {
        expect(request.headers.get("authorization")).toBe("Bearer secret-access");
        return HttpResponse.json(buildProfile(true));
      }),
    );
    seedTicket("secret-ticket");
    renderAppAt("/register");
    await fillProfileForm(user);
    await user.click(screen.getByRole("button", { name: "Завершить регистрацию" }));
    await waitFor(() => expect(window.location.pathname).toBe("/shifts"));

    const output = consoleSpies.flatMap((spy) => spy.mock.calls.flat()).map(String).join(" ");
    expect(output).not.toContain("S3cure-pass");
    expect(output).not.toContain("secret-ticket");
    expect(output).not.toContain("secret-access");
    expect(output).not.toContain("secret-refresh");
    expect(output).not.toContain("+79991234567");
  });
});
