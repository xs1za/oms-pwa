import "@testing-library/jest-dom/vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "../mocks/server";
import {
  apiBase,
  buildDocument,
  buildIdentifier,
  buildProfile,
  profileUrl,
  renderProfile,
  seedSignedInSession,
} from "./profileTestUtils";

describe("performer profile page", () => {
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

  it("shows a loading state while the profile request is pending", async () => {
    let resolveProfile!: (value: Record<string, unknown>) => void;
    const pending = new Promise<Record<string, unknown>>((resolve) => {
      resolveProfile = resolve;
    });
    server.use(
      http.get(profileUrl, async () => HttpResponse.json(await pending)),
    );

    renderProfile();
    expect(await screen.findByText("Загружаем профиль")).toBeInTheDocument();

    resolveProfile(buildProfile());
    expect(await screen.findByText("Иван Петров")).toBeInTheDocument();
    expect(screen.queryByText("Загружаем профиль")).not.toBeInTheDocument();
  });

  it("renders every profile field, rating, documents and identifiers from the server response", async () => {
    server.use(
      http.get(profileUrl, () =>
        HttpResponse.json(
          buildProfile({
            display_name: "Пётр Смирнов",
            phone: "+79990001122",
            email: "petr@example.org",
            engagement_type: "gph",
            engagement_type_validation_status: "verified",
            medical_book_status: "non_food",
            funnel_stage: "PERFORMER_READY_NON_FOOD",
            rating: 3.75,
            rating_max: 5,
            booking_blocked: false,
            block_reason: null,
            booking_eligibility: { can_book: false, reasons: ["documents_pending"] },
            missing_documents: ["passport"],
            documents: [
              buildDocument({
                document_id: "doc-42",
                document_type: "name_change_certificate",
                passport_kind: null,
                issuing_country_code: "KZ",
                verification_status: "verified",
                status: "active",
                issued_at: "2023-04-05",
                valid_from: null,
                valid_to: null,
                is_primary: false,
              }),
            ],
            identifiers: [
              buildIdentifier({
                identifier_id: "ident-7",
                identifier_type: "snils",
                country_code: "RU",
                verification_status: "verified",
                status: "active",
              }),
            ],
            updated_at: "2026-12-25T12:30:00Z",
          }),
        ),
      ),
    );

    renderProfile();

    expect(await screen.findByText("Пётр Смирнов")).toBeInTheDocument();
    expect(screen.getByText("3.75 / 5")).toBeInTheDocument();
    expect(screen.getByText("petr@example.org")).toBeInTheDocument();
    expect(screen.getByText("+79990001122")).toBeInTheDocument();
    expect(screen.getByText("PERFORMER_READY_NON_FOOD")).toBeInTheDocument();
    expect(screen.getByText("passport")).toBeInTheDocument();
    expect(screen.getByText("2026-12-25T12:30:00Z")).toBeInTheDocument();
    expect(screen.getByText("doc-42")).toBeInTheDocument();
    expect(screen.getByText("KZ")).toBeInTheDocument();
    expect(screen.getByText("2023-04-05")).toBeInTheDocument();
    expect(screen.getByText("ident-7")).toBeInTheDocument();

    const details = document.querySelector("#profile-details") as HTMLElement;
    expect(within(details).getByText("Пётр Смирнов")).toBeInTheDocument();

    const rating = document.querySelector("#rating") as HTMLElement;
    expect(within(rating).getByText("3.75 / 5")).toBeInTheDocument();
    expect(within(rating).getByRole("link", { name: /история/i })).toHaveAttribute("href", "/history");

    const medical = document.querySelector("#medical-book") as HTMLElement;
    expect(within(medical).getByText("non_food")).toBeInTheDocument();
    expect(medical).toHaveTextContent("меняет оператор");

    const engagement = document.querySelector("#engagement-type") as HTMLElement;
    expect(within(engagement).getByText("gph")).toBeInTheDocument();
    expect(within(engagement).getByText("verified")).toBeInTheDocument();

    const documents = document.querySelector("#documents") as HTMLElement;
    expect(within(documents).getByText("name_change_certificate")).toBeInTheDocument();
    expect(within(documents).getByText("Не указан (null)")).toBeInTheDocument();
    expect(within(documents).getByText("verified")).toBeInTheDocument();
    expect(within(documents).getByText("active")).toBeInTheDocument();

    const identifiers = document.querySelector("#identifiers") as HTMLElement;
    expect(within(identifiers).getByText("snils")).toBeInTheDocument();
    expect(within(identifiers).getByText("ident-7")).toBeInTheDocument();
  });

  it("shows empty states for documents and identifiers", async () => {
    server.use(http.get(profileUrl, () => HttpResponse.json(buildProfile())));
    renderProfile();

    expect(await screen.findByText("Документов пока нет.")).toBeInTheDocument();
    expect(screen.getByText("Идентификаторы не указаны.")).toBeInTheDocument();
    expect(screen.getByText("Недостающих документов нет")).toBeInTheDocument();
  });

  it("shows block_reason, rating and keeps catalog and history links when booking_blocked is true", async () => {
    server.use(
      http.get(profileUrl, () =>
        HttpResponse.json(
          buildProfile({
            booking_blocked: true,
            block_reason: "Два подряд отказа от смены",
            rating: 2.5,
            rating_max: 5,
            booking_eligibility: { can_book: false, reasons: ["account_blocked", "rating_blocked"] },
          }),
        ),
      ),
    );

    renderProfile();

    expect(await screen.findByText("Два подряд отказа от смены")).toBeInTheDocument();
    expect(screen.getByText("2.5 / 5")).toBeInTheDocument();
    expect(screen.getByText("Заблокировано")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Каталог смен" })).toHaveAttribute("href", "/shifts");
    expect(screen.getByRole("link", { name: "История смен" })).toHaveAttribute("href", "/history");
    expect(screen.getByRole("link", { name: "Смены" })).toHaveAttribute("href", "/shifts");
    expect(screen.getByRole("link", { name: "История" })).toHaveAttribute("href", "/history");
  });

  it("shows the account link waiting screen for 403 performer_account_not_linked and retries", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get(profileUrl, () => {
        calls += 1;
        if (calls === 1) {
          return HttpResponse.json(
            { detail: { code: "performer_account_not_linked", message: "Account is not linked" } },
            { status: 403 },
          );
        }
        return HttpResponse.json(buildProfile());
      }),
    );

    renderProfile();

    expect(await screen.findByRole("heading", { name: "Ожидается привязка аккаунта" })).toBeInTheDocument();
    expect(screen.getByText(/не привязана к профилю исполнителя/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Проверить снова" }));
    expect(await screen.findByText("Иван Петров")).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it("retries 409 performer_profile_sync_pending after 5 seconds at most three times, then shows a message", async () => {
    let calls = 0;
    const delays: number[] = [];
    const realSetTimeout = window.setTimeout.bind(window);
    const setTimeoutSpy = vi.spyOn(window, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      if (timeout === 5_000) {
        delays.push(timeout);
        return realSetTimeout(handler, 0, ...args);
      }
      return realSetTimeout(handler, timeout, ...args);
    }) as typeof window.setTimeout);
    server.use(
      http.get(profileUrl, () => {
        calls += 1;
        return HttpResponse.json(
          { detail: { code: "performer_profile_sync_pending", message: "Sync pending" } },
          { status: 409 },
        );
      }),
    );

    try {
      renderProfile();
      expect(await screen.findByRole("heading", { name: "Профиль ещё синхронизируется" })).toBeInTheDocument();
      expect(screen.getByText("Профиль исполнителя ещё синхронизируется. Попробуйте позже.")).toBeInTheDocument();
      expect(calls).toBe(4);
      expect(delays).toEqual([5_000, 5_000, 5_000]);
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it("handles a 401 through the transport refresh and renders the profile after retry", async () => {
    let profileCalls = 0;
    let refreshCalls = 0;
    server.use(
      http.get(profileUrl, () => {
        profileCalls += 1;
        if (profileCalls === 1) {
          return HttpResponse.json({ detail: { code: "token_expired", message: "Expired" } }, { status: 401 });
        }
        return HttpResponse.json(buildProfile());
      }),
      http.post(`${apiBase}/v1/auth/refresh`, () => {
        refreshCalls += 1;
        return HttpResponse.json({
          access_token: "access-new",
          token_type: "bearer",
          expires_at: new Date(Date.now() + 60 * 60_000).toISOString(),
          refresh_token: "refresh-new",
          refresh_expires_at: new Date(Date.now() + 600 * 60_000).toISOString(),
        });
      }),
    );

    renderProfile();

    expect(await screen.findByText("Иван Петров")).toBeInTheDocument();
    await waitFor(() => expect(refreshCalls).toBe(1));
    expect(profileCalls).toBe(2);
  });
});
