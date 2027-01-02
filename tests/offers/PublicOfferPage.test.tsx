import { StrictMode } from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setSession } from "../../src/auth/session";
import { describeUnavailableReason, PublicOfferPage } from "../../src/features/offers/PublicOfferPage";
import { publicOfferTokenStorageKey } from "../../src/features/offers/publicOfferUrl";
import { configureTelemetrySink, type TelemetryEvent } from "../../src/shared/telemetry";
import { server } from "../mocks/server";

const apiOrigin = "https://api.oms.test";
const capabilityToken = "capability-token_123.abc~";
const trackingToken = "tracking-token_456.xyz~";
const onSiteContactMarker = "SECRET-ON-SITE-CONTACT";

type RequestRecord = {
  method: string;
  url: string;
  pathname: string;
  authorization: string | null;
};

function inspectRequest(request: Request): RequestRecord {
  const url = new URL(request.url);
  return {
    method: request.method,
    url: request.url,
    pathname: url.pathname,
    authorization: request.headers.get("authorization"),
  };
}

function buildOffer(overrides: { available?: boolean; reason?: string | null } = {}) {
  return {
    offer: {
      id: "offer-123",
      campaign_id: "campaign-123",
      shift_id: "shift-123",
      performer_id: "performer-123",
      status: "sent",
      expires_at: "2026-12-24T18:00:00Z",
      sent_at: "2026-12-24T10:00:00Z",
    },
    shift: {
      starts_at: "2026-12-25T09:00:00Z",
      ends_at: "2026-12-25T17:00:00Z",
      timezone: "Europe/Moscow",
      client: { name: "Клиент", object_name: "Объект" },
      location: { address: "ул. Пример, 1", city: "Москва", country_code: "RU" },
      pay: { rate: "400.00", currency: "RUB", unit: "hour", total: "3200.00" },
      on_site_contact: onSiteContactMarker,
    },
    available: overrides.available ?? true,
    reason: overrides.reason ?? null,
  };
}

type OfferFixture = ReturnType<typeof buildOffer>;

function installOfferHandlers(
  options: {
    offer?: OfferFixture;
    getResponse?: () => Response;
    viewedResponse?: (offer: OfferFixture) => Response;
  } = {},
) {
  const offer = options.offer ?? buildOffer();
  const calls = {
    get: [] as RequestRecord[],
    viewed: [] as RequestRecord[],
    confirm: [] as RequestRecord[],
  };

  server.use(
    http.get(`${apiOrigin}/v1/shift-offers/:token`, ({ request }) => {
      calls.get.push(inspectRequest(request));
      if (options.getResponse) return options.getResponse();
      return HttpResponse.json(offer);
    }),
    http.post(`${apiOrigin}/v1/shift-offers/:token/viewed`, ({ request }) => {
      calls.viewed.push(inspectRequest(request));
      if (options.viewedResponse) return options.viewedResponse(offer);
      return HttpResponse.json({
        status: "logged",
        offerStatus: offer.offer.status,
        shiftStatus: "A20_SOURCING",
        available: offer.available,
        reason: offer.reason,
      });
    }),
    http.post(`${apiOrigin}/v1/offer-links/:token/confirm`, ({ request }) => {
      calls.confirm.push(inspectRequest(request));
      return HttpResponse.json({ confirmed: true });
    }),
  );

  return calls;
}

function openOfferUrl(trackToken: string | null = trackingToken): void {
  const query = trackToken ? `?track=${trackToken}` : "";
  window.history.replaceState({}, "", `/shift-offers${query}#/v1/shift-offers/${capabilityToken}`);
}

function expectAnonymous(requests: RequestRecord[]): void {
  expect(requests.length).toBeGreaterThan(0);
  for (const request of requests) {
    expect(request.authorization, `${request.method} ${request.pathname}`).toBeNull();
  }
}

describe("PublicOfferPage", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    configureTelemetrySink(() => undefined);
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
    document.head.querySelectorAll('meta[name="referrer"]').forEach((node) => node.remove());
  });

  it("loads the offer anonymously, scrubs the URL, calls viewed and confirm once, and shows public fields", async () => {
    await setSession({
      access_token: "access-marker",
      refresh_token: "refresh-marker",
      token_type: "bearer",
      expires_at: "2026-12-24T11:00:00Z",
    });
    const calls = installOfferHandlers();
    openOfferUrl();

    render(
      <StrictMode>
        <PublicOfferPage />
      </StrictMode>,
    );

    expect(window.location.pathname).toBe("/shift-offers");
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("");
    expect(window.sessionStorage.getItem(publicOfferTokenStorageKey)).toBe(capabilityToken);
    const storedKeys = Array.from({ length: window.sessionStorage.length }, (_, index) =>
      window.sessionStorage.key(index),
    );
    expect(storedKeys).toEqual([publicOfferTokenStorageKey]);
    for (const key of storedKeys) {
      if (!key) continue;
      expect(window.sessionStorage.getItem(key)).not.toContain(trackingToken);
    }

    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => {
      expect(calls.viewed).toHaveLength(1);
      expect(calls.confirm).toHaveLength(1);
    });
    expectAnonymous([...calls.get, ...calls.viewed, ...calls.confirm]);
    expect(calls.get[0]?.pathname).toBe(`/v1/shift-offers/${capabilityToken}`);
    expect(calls.viewed[0]?.pathname).toBe(`/v1/shift-offers/${capabilityToken}/viewed`);
    expect(calls.confirm[0]?.pathname).toBe(`/v1/offer-links/${trackingToken}/confirm`);

    const text = document.body.textContent ?? "";
    for (const expected of [
      "Оффер на смену",
      "Клиент",
      "Объект",
      "ул. Пример, 1",
      "Москва",
      "RU",
      "400.00",
      "RUB",
      "hour",
      "3200.00",
      "Europe/Moscow",
      "2026-12-24T18:00:00Z",
      "25.12.2026",
      "12:00",
      "20:00",
    ]) {
      expect(text).toContain(expected);
    }
    expect(screen.getByText(/Оффер не резервирует смену[\s\S]*FCFS/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Принять" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Отклонить" })).toBeEnabled();
    expect(document.querySelector('time[datetime="2026-12-25T09:00:00Z"]')).not.toBeNull();
    expect(document.querySelector('time[datetime="2026-12-25T17:00:00Z"]')).not.toBeNull();
    expect(document.querySelector('time[datetime="2026-12-24T18:00:00Z"]')).not.toBeNull();

    expect(text).not.toContain(onSiteContactMarker);
    expect(document.documentElement.outerHTML).not.toContain(onSiteContactMarker);
    expect(text).not.toContain(capabilityToken);
    expect(text).not.toContain(trackingToken);
    expect(document.head.querySelector('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  });

  it("does not call confirm or store a tracking token when track is absent", async () => {
    const calls = installOfferHandlers();
    openOfferUrl(null);

    render(<PublicOfferPage />);

    expect(window.location.pathname).toBe("/shift-offers");
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("");

    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => expect(calls.viewed).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(calls.confirm).toHaveLength(0);
    expectAnonymous([...calls.get, ...calls.viewed]);
    const text = document.body.textContent ?? "";
    expect(text).not.toContain(capabilityToken);
    expect(text).not.toContain(onSiteContactMarker);
  });

  it.each([
    ["/shift-offers", "missing fragment"],
    ["/shift-offers#/v1/shift-offers/", "empty capability token"],
    ["/shift-offers#/v1/other/token", "wrong fragment"],
    ["/shift-offers#not-a-route", "malformed fragment"],
    [`/shift-offers?track=${trackingToken}`, "track without capability fragment"],
    [`/shift-offers#/v1/shift-offers/${capabilityToken}?track=${trackingToken}`, "query inside fragment"],
  ])("shows invalid link without API requests for %s", async (url) => {
    let apiCalls = 0;
    server.use(
      http.all(`${apiOrigin}/*`, () => {
        apiCalls += 1;
        return HttpResponse.json({ detail: { code: "unknown_error", message: "unexpected" } }, { status: 500 });
      }),
    );
    window.history.replaceState({}, "", url);

    render(<PublicOfferPage />);

    expect(screen.getByRole("heading", { name: "Ссылка недействительна" })).toBeInTheDocument();
    expect(apiCalls).toBe(0);
    expect(window.location.pathname).toBe("/shift-offers");
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("");
    expect(window.sessionStorage.length).toBe(0);
    expect(screen.queryByRole("button", { name: "Принять" })).not.toBeInTheDocument();
  });

  it("restores the capability token from sessionStorage after reload", async () => {
    const calls = installOfferHandlers();
    window.sessionStorage.setItem(publicOfferTokenStorageKey, capabilityToken);
    window.history.replaceState({}, "", "/shift-offers");

    render(<PublicOfferPage />);

    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => expect(calls.viewed).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(calls.confirm).toHaveLength(0);
    expect(calls.get[0]?.pathname).toBe(`/v1/shift-offers/${capabilityToken}`);
    expectAnonymous([...calls.get, ...calls.viewed]);
    expect(screen.getByRole("button", { name: "Принять" })).toBeInTheDocument();
  });

  it("shows the invalid link state on 404 offer_token_not_found and clears the stored token", async () => {
    let postCalls = 0;
    server.use(
      http.get(`${apiOrigin}/v1/shift-offers/:token`, () =>
        HttpResponse.json(
          {
            detail: {
              code: "offer_token_not_found",
              message: `Offer not found: https://pwa.oms.test/shift-offers?track=${trackingToken}#/v1/shift-offers/${capabilityToken}`,
            },
          },
          { status: 404 },
        ),
      ),
      http.post(`${apiOrigin}/*`, () => {
        postCalls += 1;
        return HttpResponse.json({ detail: { code: "offer_token_not_found", message: "not found" } }, { status: 404 });
      }),
    );
    openOfferUrl();

    render(<PublicOfferPage />);

    await screen.findByRole("heading", { name: "Ссылка недействительна" });
    expect(postCalls).toBe(0);
    expect(window.sessionStorage.getItem(publicOfferTokenStorageKey)).toBeNull();
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("");
    const text = document.body.textContent ?? "";
    expect(text).not.toContain(capabilityToken);
    expect(text).not.toContain(trackingToken);
  });

  const unavailableCases: Array<[string | null, string]> = [
    ["token_expired", "Срок действия ссылки истёк."],
    ["shift_already_assigned", "Смена уже занята другим исполнителем."],
    ["shift_already_booked", "Смена уже занята другим исполнителем."],
    ["shift_not_sourcing", "Смена больше не набирает исполнителей."],
    ["shift_not_bookable", "Смена уже недоступна для бронирования."],
    ["shift_closed", "Смена уже закрыта."],
    ["shift_started", "Смена уже началась."],
    ["offer_lost", "Оффер проигран: смена уже занята другим исполнителем."],
    ["offer_expired", "Срок действия оффера истёк."],
    ["offer_declined", "Вы уже отклонили этот оффер."],
    ["offer_cancelled", "Оффер отменён."],
    ["offer_unavailable", "Оффер больше недоступен."],
    ["offer_not_active", "Оффер больше не активен."],
    ["booking_overlap", "У вас уже есть пересекающаяся бронь."],
    ["performer_not_ready", "Профиль исполнителя пока не готов к бронированию."],
    ["performer_blocked", "Бронирование смен недоступно для вашего профиля."],
    [null, "Оффер больше не действует."],
  ];

  it.each(unavailableCases)("hides actions and explains unavailable reason %s", async (reason, expectedMessage) => {
    const calls = installOfferHandlers({ offer: buildOffer({ available: false, reason }) });
    openOfferUrl(null);

    render(<PublicOfferPage />);

    expect(await screen.findByRole("heading", { name: "Оффер больше не действует" })).toBeInTheDocument();
    expect(screen.getByText(expectedMessage)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Принять" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Отклонить" })).not.toBeInTheDocument();
    await waitFor(() => expect(calls.viewed).toHaveLength(1));
  });

  it("describes every unavailable reason with a user-facing message", () => {
    for (const [reason] of unavailableCases) {
      expect(describeUnavailableReason(reason)).not.toBe("");
    }
    expect(describeUnavailableReason("some_new_reason")).toBe("Оффер больше не действует.");
  });

  it("accepts an available offer, shows the OMS5 result, and sends no Authorization header", async () => {
    const user = userEvent.setup();
    const calls = installOfferHandlers();
    const acceptCalls: RequestRecord[] = [];
    server.use(
      http.post(`${apiOrigin}/v1/shift-offers/:token/accept`, ({ request }) => {
        acceptCalls.push(inspectRequest(request));
        return HttpResponse.json({
          offer: { id: "offer-123", status: "won" },
          assignment: {
            id: "assignment-123",
            shift_id: "shift-123",
            performer_id: "performer-123",
            status: "assigned",
            engagement_type: "self_employed",
            assigned_at: "2026-12-24T12:00:00Z",
          },
          shift: { id: "shift-123", status: "A30_CHOICE", on_site_contact: onSiteContactMarker },
        });
      }),
    );
    openOfferUrl(null);

    render(<PublicOfferPage />);
    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => expect(calls.viewed).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "Принять" }));

    expect(await screen.findByRole("heading", { name: "Оффер принят" })).toBeInTheDocument();
    expect(screen.getByText("offer-123")).toBeInTheDocument();
    expect(screen.getByText("won")).toBeInTheDocument();
    expect(screen.getByText("assignment-123")).toBeInTheDocument();
    expect(screen.getByText("assigned")).toBeInTheDocument();
    expect(screen.getByText("self_employed")).toBeInTheDocument();
    expect(screen.getByText("A30_CHOICE")).toBeInTheDocument();
    expect(document.documentElement.outerHTML).not.toContain(onSiteContactMarker);
    expect(acceptCalls).toHaveLength(1);
    expectAnonymous(acceptCalls);
    expect(screen.queryByRole("button", { name: "Принять" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Отклонить" })).not.toBeInTheDocument();
  });

  it("declines an available offer and shows confirmation", async () => {
    const user = userEvent.setup();
    const calls = installOfferHandlers();
    const declineCalls: RequestRecord[] = [];
    const offer = buildOffer();
    server.use(
      http.post(`${apiOrigin}/v1/shift-offers/:token/decline`, ({ request }) => {
        declineCalls.push(inspectRequest(request));
        return HttpResponse.json({
          ...offer,
          offer: { ...offer.offer, status: "declined" },
          available: false,
          reason: "offer_declined",
        });
      }),
    );
    openOfferUrl(null);

    render(<PublicOfferPage />);
    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => expect(calls.viewed).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "Отклонить" }));

    expect(await screen.findByRole("heading", { name: "Оффер отклонён" })).toBeInTheDocument();
    expect(screen.getByText("Ответ сохранён. Оффер больше не действует.")).toBeInTheDocument();
    expect(screen.getByText("Статус оффера: declined")).toBeInTheDocument();
    expect(document.documentElement.outerHTML).not.toContain(onSiteContactMarker);
    expect(declineCalls).toHaveLength(1);
    expectAnonymous(declineCalls);
    expect(screen.queryByRole("button", { name: "Принять" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Отклонить" })).not.toBeInTheDocument();
  });

  it("shows a lost offer state on 409 accept without retrying the POST", async () => {
    const user = userEvent.setup();
    const calls = installOfferHandlers();
    const acceptCalls: RequestRecord[] = [];
    server.use(
      http.post(`${apiOrigin}/v1/shift-offers/:token/accept`, ({ request }) => {
        acceptCalls.push(inspectRequest(request));
        return HttpResponse.json(
          { detail: { code: "offer_lost", message: "Offer is already lost" } },
          { status: 409 },
        );
      }),
    );
    openOfferUrl(null);

    render(<PublicOfferPage />);
    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => expect(calls.viewed).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "Принять" }));

    expect(await screen.findByRole("heading", { name: "Оффер больше не действует" })).toBeInTheDocument();
    expect(screen.getByText("Оффер проигран: смена уже занята другим исполнителем.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Принять" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Отклонить" })).not.toBeInTheDocument();
    expect(acceptCalls).toHaveLength(1);
    expectAnonymous(acceptCalls);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(acceptCalls).toHaveLength(1);
  });

  it("shows an action error after a network failure, re-enables the button, and does not auto-retry POST", async () => {
    const user = userEvent.setup();
    const calls = installOfferHandlers();
    const acceptCalls: RequestRecord[] = [];
    let attempt = 0;
    server.use(
      http.post(`${apiOrigin}/v1/shift-offers/:token/accept`, ({ request }) => {
        acceptCalls.push(inspectRequest(request));
        attempt += 1;
        if (attempt === 1) return HttpResponse.error();
        return HttpResponse.json({
          offer: { id: "offer-123", status: "won" },
          assignment: {
            id: "assignment-123",
            shift_id: "shift-123",
            performer_id: "performer-123",
            status: "assigned",
            engagement_type: "self_employed",
            assigned_at: "2026-12-24T12:00:00Z",
          },
          shift: { id: "shift-123", status: "A30_CHOICE" },
        });
      }),
    );
    openOfferUrl(null);

    render(<PublicOfferPage />);
    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => expect(calls.viewed).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "Принять" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось отправить ответ. Попробуйте ещё раз.");
    expect(acceptCalls).toHaveLength(1);
    const retryButton = screen.getByRole("button", { name: "Принять" });
    expect(retryButton).toBeEnabled();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(acceptCalls).toHaveLength(1);

    await user.click(retryButton);

    expect(await screen.findByRole("heading", { name: "Оффер принят" })).toBeInTheDocument();
    expect(acceptCalls).toHaveLength(2);
    expectAnonymous(acceptCalls);
  });

  it("keeps tokens and on_site_contact out of DOM, logs, telemetry, storage, and Cache Storage", async () => {
    const events: TelemetryEvent[] = [];
    configureTelemetrySink((event) => events.push(event));
    const consoleMocks = [
      vi.spyOn(console, "log").mockImplementation(() => undefined),
      vi.spyOn(console, "info").mockImplementation(() => undefined),
      vi.spyOn(console, "warn").mockImplementation(() => undefined),
      vi.spyOn(console, "error").mockImplementation(() => undefined),
    ];
    const cachesDescriptor = Object.getOwnPropertyDescriptor(window, "caches");
    const cacheOpen = vi.fn();
    Object.defineProperty(window, "caches", {
      configurable: true,
      value: { open: cacheOpen, keys: vi.fn(), has: vi.fn(), match: vi.fn() },
    });

    try {
      await setSession({
        access_token: "access-marker",
        refresh_token: "refresh-marker",
        token_type: "bearer",
        expires_at: "2026-12-24T11:00:00Z",
      });
      server.use(
        http.get(`${apiOrigin}/v1/shift-offers/:token`, () =>
          HttpResponse.json(
            {
              detail: {
                code: "offer_token_not_found",
                message: `Sensitive ${onSiteContactMarker} ${capabilityToken} ${trackingToken} https://pwa.oms.test/shift-offers?track=${trackingToken}#/v1/shift-offers/${capabilityToken}`,
              },
            },
            { status: 404 },
          ),
        ),
        http.all(`${apiOrigin}/*`, () => HttpResponse.json({})),
      );
      openOfferUrl();

      render(<PublicOfferPage />);

      await screen.findByRole("heading", { name: "Ссылка недействительна" });
      expect(window.location.pathname).toBe("/shift-offers");
      expect(window.location.search).toBe("");
      expect(window.location.hash).toBe("");

      const serializedEvents = JSON.stringify(events);
      expect(serializedEvents).toContain("api_request_failed");
      expect(serializedEvents).toContain("offer_token_not_found");
      const domMarkup = document.documentElement.outerHTML;
      const consoleCalls = JSON.stringify(consoleMocks.map((mock) => mock.mock.calls));
      const storageValues: string[] = [];
      for (let index = 0; index < window.sessionStorage.length; index += 1) {
        const key = window.sessionStorage.key(index);
        if (key) storageValues.push(`${key}=${window.sessionStorage.getItem(key) ?? ""}`);
      }
      const forbidden = [
        capabilityToken,
        trackingToken,
        onSiteContactMarker,
        "access-marker",
        "refresh-marker",
      ];
      for (const marker of forbidden) {
        expect(domMarkup, `DOM must not contain ${marker}`).not.toContain(marker);
        expect(serializedEvents, `telemetry must not contain ${marker}`).not.toContain(marker);
        expect(consoleCalls, `console must not contain ${marker}`).not.toContain(marker);
        expect(storageValues.join("|"), `storage must not contain ${marker}`).not.toContain(marker);
      }
      expect(cacheOpen).not.toHaveBeenCalled();
    } finally {
      if (cachesDescriptor) Object.defineProperty(window, "caches", cachesDescriptor);
      else Reflect.deleteProperty(window, "caches");
    }
  });

  it("retries GET after the page error state and still calls viewed and confirm once", async () => {
    const user = userEvent.setup();
    let getCalls = 0;
    const viewedCalls: RequestRecord[] = [];
    const confirmCalls: RequestRecord[] = [];
    server.use(
      http.get(`${apiOrigin}/v1/shift-offers/:token`, () => {
        getCalls += 1;
        if (getCalls <= 2) return HttpResponse.error();
        return HttpResponse.json(buildOffer());
      }),
      http.post(`${apiOrigin}/v1/shift-offers/:token/viewed`, ({ request }) => {
        viewedCalls.push(inspectRequest(request));
        return HttpResponse.json({
          status: "logged",
          offerStatus: "viewed",
          shiftStatus: "A20_SOURCING",
          available: true,
          reason: null,
        });
      }),
      http.post(`${apiOrigin}/v1/offer-links/:token/confirm`, ({ request }) => {
        confirmCalls.push(inspectRequest(request));
        return HttpResponse.json({ confirmed: true });
      }),
    );
    openOfferUrl();

    render(<PublicOfferPage />);

    expect(await screen.findByRole("heading", { name: "Не удалось загрузить предложение" })).toBeInTheDocument();
    expect(getCalls).toBe(2);
    expect(viewedCalls).toHaveLength(0);
    expect(confirmCalls).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Повторить" }));

    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => {
      expect(viewedCalls).toHaveLength(1);
      expect(confirmCalls).toHaveLength(1);
    });
    expect(getCalls).toBe(3);
    expectAnonymous([...viewedCalls, ...confirmCalls]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(viewedCalls).toHaveLength(1);
    expect(confirmCalls).toHaveLength(1);
  });

  it("updates availability from viewed response and clears stored token for a terminal reason", async () => {
    let viewedCalls = 0;
    server.use(
      http.get(`${apiOrigin}/v1/shift-offers/:token`, () => HttpResponse.json(buildOffer())),
      http.post(`${apiOrigin}/v1/shift-offers/:token/viewed`, () => {
        viewedCalls += 1;
        return HttpResponse.json({
          status: "logged",
          offerStatus: "lost",
          shiftStatus: "A20_SOURCING",
          available: false,
          reason: "offer_lost",
        });
      }),
      http.post(`${apiOrigin}/v1/offer-links/:token/confirm`, () => HttpResponse.json({ confirmed: true })),
    );
    openOfferUrl(null);

    render(<PublicOfferPage />);

    expect(await screen.findByRole("heading", { name: "Оффер больше не действует" })).toBeInTheDocument();
    expect(screen.getByText("Оффер проигран: смена уже занята другим исполнителем.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Принять" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Отклонить" })).not.toBeInTheDocument();
    expect(viewedCalls).toBe(1);
    expect(window.sessionStorage.getItem(publicOfferTokenStorageKey)).toBeNull();
  });

  it("keeps the offer usable when viewed fails and does not retry viewed", async () => {
    let viewedCalls = 0;
    server.use(
      http.get(`${apiOrigin}/v1/shift-offers/:token`, () => HttpResponse.json(buildOffer())),
      http.post(`${apiOrigin}/v1/shift-offers/:token/viewed`, () => {
        viewedCalls += 1;
        return HttpResponse.json(
          { detail: { code: "people_service_unavailable", message: "down" } },
          { status: 500 },
        );
      }),
    );
    openOfferUrl(null);

    render(<PublicOfferPage />);

    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => expect(viewedCalls).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(viewedCalls).toBe(1);
    expect(screen.getByRole("button", { name: "Принять" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Отклонить" })).toBeEnabled();
    expect(window.sessionStorage.getItem(publicOfferTokenStorageKey)).toBe(capabilityToken);
  });

  it.each(["accept", "decline"] as const)(
    "shows the invalid link state on 404 for %s and clears the stored token",
    async (action) => {
      const user = userEvent.setup();
      const calls = installOfferHandlers();
      let actionCalls = 0;
      server.use(
        http.post(`${apiOrigin}/v1/shift-offers/:token/${action}`, () => {
          actionCalls += 1;
          return HttpResponse.json(
            { detail: { code: "offer_token_not_found", message: "not found" } },
            { status: 404 },
          );
        }),
      );
      openOfferUrl(null);

      render(<PublicOfferPage />);
      await screen.findByRole("heading", { name: "Оффер на смену" });
      await waitFor(() => expect(calls.viewed).toHaveLength(1));

      await user.click(screen.getByRole("button", { name: action === "accept" ? "Принять" : "Отклонить" }));

      expect(await screen.findByRole("heading", { name: "Ссылка недействительна" })).toBeInTheDocument();
      expect(actionCalls).toBe(1);
      expect(window.sessionStorage.getItem(publicOfferTokenStorageKey)).toBeNull();
    },
  );

  it("shows an action error after a decline network failure, re-enables the button, and does not auto-retry", async () => {
    const user = userEvent.setup();
    const calls = installOfferHandlers();
    let declineCalls = 0;
    server.use(
      http.post(`${apiOrigin}/v1/shift-offers/:token/decline`, () => {
        declineCalls += 1;
        if (declineCalls === 1) return HttpResponse.error();
        return HttpResponse.json({
          ...buildOffer(),
          offer: { ...buildOffer().offer, status: "declined" },
          available: false,
          reason: "offer_declined",
        });
      }),
    );
    openOfferUrl(null);

    render(<PublicOfferPage />);
    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => expect(calls.viewed).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "Отклонить" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось отправить ответ. Попробуйте ещё раз.");
    expect(declineCalls).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(declineCalls).toBe(1);
    const retryButton = screen.getByRole("button", { name: "Отклонить" });
    expect(retryButton).toBeEnabled();

    await user.click(retryButton);

    expect(await screen.findByRole("heading", { name: "Оффер отклонён" })).toBeInTheDocument();
    expect(declineCalls).toBe(2);
    expect(window.sessionStorage.getItem(publicOfferTokenStorageKey)).toBeNull();
  });

  it("treats performer_profile_sync_pending 409 as retryable and keeps actions available", async () => {
    const user = userEvent.setup();
    const calls = installOfferHandlers();
    let acceptCalls = 0;
    server.use(
      http.post(`${apiOrigin}/v1/shift-offers/:token/accept`, () => {
        acceptCalls += 1;
        return HttpResponse.json(
          { detail: { code: "performer_profile_sync_pending", message: "projection is not ready" } },
          { status: 409 },
        );
      }),
    );
    openOfferUrl(null);

    render(<PublicOfferPage />);
    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => expect(calls.viewed).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "Принять" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Профиль исполнителя ещё синхронизируется. Попробуйте позже.",
    );
    expect(acceptCalls).toBe(1);
    expect(screen.getByRole("button", { name: "Принять" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Отклонить" })).toBeEnabled();
    expect(window.sessionStorage.getItem(publicOfferTokenStorageKey)).toBe(capabilityToken);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(acceptCalls).toBe(1);
  });

  it("shows the readiness reason and hides actions on 403 performer_not_ready", async () => {
    const user = userEvent.setup();
    const calls = installOfferHandlers();
    let acceptCalls = 0;
    server.use(
      http.post(`${apiOrigin}/v1/shift-offers/:token/accept`, () => {
        acceptCalls += 1;
        return HttpResponse.json(
          { detail: { code: "performer_not_ready", message: "Performer is not ready for booking" } },
          { status: 403 },
        );
      }),
    );
    openOfferUrl(null);

    render(<PublicOfferPage />);
    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => expect(calls.viewed).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "Принять" }));

    expect(await screen.findByRole("heading", { name: "Оффер больше не действует" })).toBeInTheDocument();
    expect(screen.getByText("Профиль исполнителя пока не готов к бронированию.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Принять" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Отклонить" })).not.toBeInTheDocument();
    expect(acceptCalls).toBe(1);
    expect(window.sessionStorage.getItem(publicOfferTokenStorageKey)).toBe(capabilityToken);
  });

  it("shows a mapped reason on terminal 409 accept and clears the stored token", async () => {
    const user = userEvent.setup();
    const calls = installOfferHandlers();
    server.use(
      http.post(`${apiOrigin}/v1/shift-offers/:token/accept`, () =>
        HttpResponse.json({ detail: { code: "token_expired", message: "Offer token has expired" } }, { status: 409 }),
      ),
    );
    openOfferUrl(null);

    render(<PublicOfferPage />);
    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => expect(calls.viewed).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "Принять" }));

    expect(await screen.findByRole("heading", { name: "Оффер больше не действует" })).toBeInTheDocument();
    expect(screen.getByText("Срок действия ссылки истёк.")).toBeInTheDocument();
    expect(window.sessionStorage.getItem(publicOfferTokenStorageKey)).toBeNull();
  });

  it("skips confirm for a malformed track value", async () => {
    const calls = installOfferHandlers();
    window.history.replaceState(
      {},
      "",
      `/shift-offers?track=bad%2Ftoken#/v1/shift-offers/${capabilityToken}`,
    );

    render(<PublicOfferPage />);

    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => expect(calls.viewed).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls.confirm).toHaveLength(0);
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("");
  });

  it("keeps the offer usable when confirm fails and does not retry confirm", async () => {
    const calls = installOfferHandlers();
    let confirmCalls = 0;
    server.use(
      http.post(`${apiOrigin}/v1/offer-links/:token/confirm`, () => {
        confirmCalls += 1;
        return HttpResponse.json({ detail: { code: "offer_link_not_found", message: "not found" } }, { status: 404 });
      }),
    );
    openOfferUrl();

    render(<PublicOfferPage />);

    await screen.findByRole("heading", { name: "Оффер на смену" });
    await waitFor(() => expect(calls.viewed).toHaveLength(1));
    await waitFor(() => expect(confirmCalls).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(confirmCalls).toBe(1);
    expect(screen.getByRole("button", { name: "Принять" })).toBeEnabled();
  });

  it("renders the legacy raw shift response fields and never shows on_site_contact", async () => {
    const calls = installOfferHandlers({
      getResponse: () =>
        HttpResponse.json({
          offer: { id: "offer-123", status: "sent", expires_at: "2026-12-24T18:00:00Z" },
          shift: {
            id: "shift-123",
            status: "A20_SOURCING",
            starts_at: "2026-12-25T09:00:00Z",
            ends_at: "2026-12-25T17:00:00Z",
            location: "ул. Складская, 1",
            pay_rate: "400.00",
            pay_currency: "RUB",
            pay_unit: "hour",
            on_site_contact: onSiteContactMarker,
          },
          available: true,
          reason: null,
        }),
    });
    openOfferUrl(null);

    render(<PublicOfferPage />);

    expect(await screen.findByRole("heading", { name: "Оффер на смену" })).toBeInTheDocument();
    expect(screen.getByText("ул. Складская, 1")).toBeInTheDocument();
    expect(screen.getByText("400.00")).toBeInTheDocument();
    expect(screen.getByText("RUB")).toBeInTheDocument();
    expect(screen.getByText("hour")).toBeInTheDocument();
    expect(document.documentElement.outerHTML).not.toContain(onSiteContactMarker);
    expect(screen.getByRole("button", { name: "Принять" })).toBeEnabled();
    await waitFor(() => expect(calls.viewed).toHaveLength(1));
  });
});
