import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../../src/api/http";
import {
  createMeDocument,
  upsertMeIdentifier,
  updateMeEngagementType,
} from "../../src/api/profile";
import { configureTelemetrySink, type TelemetryEvent } from "../../src/shared/telemetry";
import { server } from "../mocks/server";
import {
  apiBase,
  buildDocument,
  buildIdentifier,
  buildProfile,
  documentsUrl,
  engagementTypeUrl,
  profileUrl,
  renderProfile,
  seedSignedInSession,
} from "./profileTestUtils";

async function fillPassport(
  user: ReturnType<typeof userEvent.setup>,
  values: { number?: string; country?: string; issuedAt?: string; validFrom?: string; validTo?: string } = {},
) {
  if (values.country !== undefined) {
    const country = screen.getByLabelText("Код страны выдачи (ISO-2)");
    await user.clear(country);
    await user.type(country, values.country);
  }
  await user.type(screen.getByLabelText("Номер документа"), values.number ?? "4510123456");
  fireEvent.change(screen.getByLabelText("Дата выдачи"), { target: { value: values.issuedAt ?? "2015-05-06" } });
  fireEvent.change(screen.getByLabelText("Действует с"), { target: { value: values.validFrom ?? "2015-05-06" } });
  if (values.validTo !== undefined) {
    fireEvent.change(screen.getByLabelText("Действует по"), { target: { value: values.validTo } });
  }
}

describe("profile forms", () => {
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
    configureTelemetrySink(() => undefined);
  });

  it("has no file upload field and states that scans are not uploaded", async () => {
    server.use(http.get(profileUrl, () => HttpResponse.json(buildProfile())));
    renderProfile();

    expect(await screen.findByText(/Сканы не загружаются/)).toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    const documents = document.querySelector("#documents") as HTMLElement;
    expect(documents.querySelectorAll('input[type="file"]')).toHaveLength(0);
  });

  it("submits a passport with the OMS2 DocumentCreate fields and refetches the profile", async () => {
    const user = userEvent.setup();
    let profileGets = 0;
    let currentProfile = buildProfile({
      booking_eligibility: { can_book: false, reasons: ["documents_pending"] },
    });
    let sentBody: unknown = null;
    let sentAuth: string | null = null;
    server.use(
      http.get(profileUrl, () => {
        profileGets += 1;
        return HttpResponse.json(currentProfile);
      }),
      http.post(documentsUrl, async ({ request }) => {
        sentBody = await request.json();
        sentAuth = request.headers.get("authorization");
        const document = buildDocument({
          document_id: "doc-new",
          ...(sentBody as Record<string, unknown>),
        });
        currentProfile = buildProfile({ documents: [document] });
        return HttpResponse.json(document, { status: 201 });
      }),
    );

    renderProfile();
    expect(await screen.findByRole("heading", { name: "Документы" })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Вид паспорта"), "foreign");
    await fillPassport(user);
    await user.click(screen.getByLabelText("Основной документ (is_primary)"));
    await user.click(screen.getByRole("button", { name: "Добавить документ" }));

    expect(await screen.findByText("Документ добавлен.")).toBeInTheDocument();
    expect(sentAuth).toBe("Bearer access-marker");
    expect(sentBody).toEqual({
      document_type: "passport",
      passport_kind: "foreign",
      issuing_country_code: "RU",
      document_number: "4510123456",
      issued_at: "2015-05-06",
      valid_from: "2015-05-06",
      valid_to: null,
      is_primary: true,
    });
    expect(profileGets).toBe(2);
    expect(screen.getByText("doc-new")).toBeInTheDocument();
    expect(screen.getByLabelText("Номер документа")).toHaveValue("");
  });

  it("disables passport_kind and sends null for name_change_certificate", async () => {
    const user = userEvent.setup();
    let sentBody: unknown = null;
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.post(documentsUrl, async ({ request }) => {
        sentBody = await request.json();
        return HttpResponse.json(
          buildDocument({
            document_id: "cert-1",
            ...(sentBody as Record<string, unknown>),
            verification_status: "pending",
            status: "pending_verification",
          }),
          { status: 201 },
        );
      }),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Документы" });

    await user.selectOptions(screen.getByLabelText("Тип документа"), "name_change_certificate");
    const passportKind = screen.getByLabelText("Вид паспорта");
    expect(passportKind).toBeDisabled();
    expect(screen.getByLabelText("Основной документ (is_primary)")).toBeDisabled();

    await user.type(screen.getByLabelText("Номер документа"), "CERT-123456");
    fireEvent.change(screen.getByLabelText("Дата выдачи"), { target: { value: "2024-01-01" } });
    fireEvent.change(screen.getByLabelText("Действует по"), { target: { value: "2030-01-01" } });
    await user.click(screen.getByRole("button", { name: "Добавить документ" }));

    expect(await screen.findByText("Документ добавлен.")).toBeInTheDocument();
    expect(sentBody).toEqual({
      document_type: "name_change_certificate",
      passport_kind: null,
      issuing_country_code: "RU",
      document_number: "CERT-123456",
      issued_at: "2024-01-01",
      valid_from: null,
      valid_to: "2030-01-01",
      is_primary: false,
    });
  });

  it("shows 422 invalid_document next to the field from the response and keeps the entered values", async () => {
    const user = userEvent.setup();
    let postCalls = 0;
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.post(documentsUrl, () => {
        postCalls += 1;
        return HttpResponse.json(
          {
            detail: {
              code: "invalid_document",
              message: "issuing_country_code must be ISO 3166-1 alpha-2",
            },
          },
          { status: 422 },
        );
      }),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Документы" });

    await fillPassport(user, { country: "RUS", number: "4510123456" });
    await user.click(screen.getByRole("button", { name: "Добавить документ" }));

    const error = await screen.findByText("issuing_country_code must be ISO 3166-1 alpha-2");
    const country = screen.getByLabelText("Код страны выдачи (ISO-2)");
    expect(country).toHaveAttribute("aria-invalid", "true");
    const describedBy = country.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy as string)).toBe(error);
    expect(error).toHaveAttribute("role", "alert");
    expect(country).toHaveValue("RUS");
    expect(screen.getByLabelText("Номер документа")).toHaveValue("4510123456");
    expect(screen.getByLabelText("Дата выдачи")).toHaveValue("2015-05-06");
    expect(postCalls).toBe(1);
  });

  it("maps invalid_document messages without a field name to the right field", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.post(documentsUrl, () =>
        HttpResponse.json(
          { detail: { code: "invalid_document", message: "valid_to must not precede valid_from" } },
          { status: 422 },
        ),
      ),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Документы" });
    await fillPassport(user, { validFrom: "2024-01-01", validTo: "2020-01-01" });
    await user.click(screen.getByRole("button", { name: "Добавить документ" }));

    const validTo = screen.getByLabelText("Действует по");
    await waitFor(() => expect(validTo).toHaveAttribute("aria-invalid", "true"));
    expect(validTo).toHaveValue("2020-01-01");
    expect(screen.getByLabelText("Действует с")).toHaveAttribute("aria-invalid", "false");
  });

  it("uses detail.field from the response when provided", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.post(documentsUrl, () =>
        HttpResponse.json(
          {
            detail: {
              code: "invalid_document",
              message: "Passport number is invalid",
              field: "document_number",
            },
          },
          { status: 422 },
        ),
      ),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Документы" });
    await fillPassport(user, { number: "BAD" });
    await user.click(screen.getByRole("button", { name: "Добавить документ" }));

    expect(await screen.findByText("Passport number is invalid")).toBeInTheDocument();
    expect(screen.getByLabelText("Номер документа")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Номер документа")).toHaveValue("BAD");
  });

  it("blocks the document submit button while the request is in flight and prevents double submit", async () => {
    const user = userEvent.setup();
    let postCalls = 0;
    let resolvePost!: () => void;
    const pending = new Promise<Response>((resolve) => {
      resolvePost = () => resolve(HttpResponse.json(buildDocument({ document_id: "doc-slow" }), { status: 201 }));
    });
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.post(documentsUrl, () => {
        postCalls += 1;
        return pending;
      }),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Документы" });
    await fillPassport(user);

    const button = screen.getByRole("button", { name: "Добавить документ" });
    await user.click(button);
    await waitFor(() => expect(postCalls).toBe(1));
    expect(button).toBeDisabled();
    await user.click(button);
    expect(postCalls).toBe(1);

    resolvePost();
    expect(await screen.findByText("Документ добавлен.")).toBeInTheDocument();
    expect(postCalls).toBe(1);
  });

  it("keeps the document form values after a network error and allows a manual retry", async () => {
    const user = userEvent.setup();
    let postCalls = 0;
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.post(documentsUrl, () => {
        postCalls += 1;
        if (postCalls === 1) return HttpResponse.error();
        return HttpResponse.json(buildDocument({ document_id: "doc-retry" }), { status: 201 });
      }),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Документы" });
    await fillPassport(user, { number: "4510123456" });
    await user.click(screen.getByRole("button", { name: "Добавить документ" }));

    expect(
      await screen.findByText("Не удалось связаться с сервером. Проверьте подключение и повторите попытку."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Номер документа")).toHaveValue("4510123456");
    expect(screen.getByLabelText("Код страны выдачи (ISO-2)")).toHaveValue("RU");
    expect(screen.getByRole("button", { name: "Добавить документ" })).toBeEnabled();
    expect(postCalls).toBe(1);

    await user.click(screen.getByRole("button", { name: "Добавить документ" }));
    expect(await screen.findByText("Документ добавлен.")).toBeInTheDocument();
    expect(postCalls).toBe(2);
  });

  it("validates required document fields client-side without sending a request", async () => {
    const user = userEvent.setup();
    let postCalls = 0;
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.post(documentsUrl, () => {
        postCalls += 1;
        return HttpResponse.json(buildDocument(), { status: 201 });
      }),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Документы" });
    await user.click(screen.getByRole("button", { name: "Добавить документ" }));

    expect(await screen.findByText("Укажите номер документа.")).toBeInTheDocument();
    expect(screen.getByText("Укажите дату выдачи.")).toBeInTheDocument();
    expect(screen.getByText("Укажите дату начала действия паспорта.")).toBeInTheDocument();
    expect(screen.getByLabelText("Номер документа")).toHaveAttribute("aria-invalid", "true");
    expect(postCalls).toBe(0);
  });

  it("submits an INN identifier with country_code RU and refetches the profile", async () => {
    const user = userEvent.setup();
    let profileGets = 0;
    let currentProfile = buildProfile({
      booking_eligibility: { can_book: false, reasons: ["documents_pending"] },
    });
    let sentBody: unknown = null;
    let sentMethod: string | null = null;
    let sentPath = "";
    server.use(
      http.get(profileUrl, () => {
        profileGets += 1;
        return HttpResponse.json(currentProfile);
      }),
      http.put(`${apiBase}/v1/me/identifiers/:identifierType`, async ({ request }) => {
        const url = new URL(request.url);
        sentMethod = request.method;
        sentPath = url.pathname;
        sentBody = await request.json();
        const identifier = buildIdentifier({
          identifier_id: "ident-new",
          identifier_type: "inn",
        });
        currentProfile = buildProfile({ identifiers: [identifier] });
        return HttpResponse.json(identifier);
      }),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Идентификаторы" });

    expect(screen.getByLabelText("Код страны")).toHaveValue("RU");
    await user.type(screen.getByLabelText("ИНН"), "500100732259");
    await user.click(screen.getByRole("button", { name: "Сохранить идентификатор" }));

    expect(await screen.findByText("Идентификатор сохранён.")).toBeInTheDocument();
    expect(sentMethod).toBe("PUT");
    expect(sentPath).toBe("/v1/me/identifiers/inn");
    expect(sentBody).toEqual({ identifier_value: "500100732259", country_code: "RU" });
    expect(profileGets).toBe(2);
    expect(screen.getByText("ident-new")).toBeInTheDocument();
    expect(screen.getByLabelText("ИНН")).toHaveValue("");
  });

  it("submits SNILS to its own identifier endpoint", async () => {
    const user = userEvent.setup();
    let sentPath = "";
    let sentBody: unknown = null;
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.put(`${apiBase}/v1/me/identifiers/:identifierType`, async ({ request }) => {
        sentPath = new URL(request.url).pathname;
        sentBody = await request.json();
        return HttpResponse.json(buildIdentifier({ identifier_type: "snils", identifier_id: "snils-1" }));
      }),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Идентификаторы" });
    await user.selectOptions(screen.getByLabelText("Тип идентификатора"), "snils");
    await user.type(screen.getByLabelText("СНИЛС"), "11223344595");
    await user.click(screen.getByRole("button", { name: "Сохранить идентификатор" }));

    expect(await screen.findByText("Идентификатор сохранён.")).toBeInTheDocument();
    expect(sentPath).toBe("/v1/me/identifiers/snils");
    expect(sentBody).toEqual({ identifier_value: "11223344595", country_code: "RU" });
  });

  it("shows 422 invalid_identifier next to the identifier_value field and keeps input", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.put(`${apiBase}/v1/me/identifiers/:identifierType`, () =>
        HttpResponse.json(
          { detail: { code: "invalid_identifier", message: "Russian individual INN checksum is invalid" } },
          { status: 422 },
        ),
      ),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Идентификаторы" });
    const valueInput = screen.getByLabelText("ИНН");
    await user.type(valueInput, "500100732260");
    await user.click(screen.getByRole("button", { name: "Сохранить идентификатор" }));

    const error = await screen.findByText("Russian individual INN checksum is invalid");
    expect(valueInput).toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById(valueInput.getAttribute("aria-describedby") as string)).toBe(error);
    expect(valueInput).toHaveValue("500100732260");
    expect(screen.getByLabelText("Код страны")).toHaveAttribute("aria-invalid", "false");
  });

  it("shows invalid_identifier country_code errors next to country_code", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.put(`${apiBase}/v1/me/identifiers/:identifierType`, () =>
        HttpResponse.json(
          {
            detail: {
              code: "invalid_identifier",
              message: "country_code must be RU for INN/SNILS in this API version",
            },
          },
          { status: 422 },
        ),
      ),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Идентификаторы" });
    const country = screen.getByLabelText("Код страны");
    await user.clear(country);
    await user.type(country, "BY");
    await user.type(screen.getByLabelText("ИНН"), "500100732259");
    await user.click(screen.getByRole("button", { name: "Сохранить идентификатор" }));

    expect(
      await screen.findByText("country_code must be RU for INN/SNILS in this API version"),
    ).toBeInTheDocument();
    expect(country).toHaveAttribute("aria-invalid", "true");
    expect(country).toHaveValue("BY");
    expect(screen.getByLabelText("ИНН")).toHaveValue("500100732259");
  });

  it("updates engagement type, refetches the profile and shows pending validation status", async () => {
    const user = userEvent.setup();
    let profileGets = 0;
    let currentProfile = buildProfile({
      engagement_type: "self_employed",
      engagement_type_validation_status: "verified",
      booking_eligibility: { can_book: false, reasons: ["engagement_type_not_verified"] },
    });
    let sentBody: unknown = null;
    server.use(
      http.get(profileUrl, () => {
        profileGets += 1;
        return HttpResponse.json(currentProfile);
      }),
      http.put(engagementTypeUrl, async ({ request }) => {
        sentBody = await request.json();
        const updated = { engagement_type: "gph", engagement_type_validation_status: "pending" };
        currentProfile = buildProfile({
          engagement_type: updated.engagement_type,
          engagement_type_validation_status: updated.engagement_type_validation_status,
        });
        return HttpResponse.json(updated);
      }),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Тип занятости" });

    await user.selectOptions(screen.getByLabelText("Тип занятости"), "gph");
    await user.click(screen.getByRole("button", { name: "Сохранить тип занятости" }));

    expect(await screen.findByText("Тип занятости сохранён.")).toBeInTheDocument();
    expect(sentBody).toEqual({ engagement_type: "gph" });
    await waitFor(() => expect(profileGets).toBe(2));
    const section = document.querySelector("#engagement-type") as HTMLElement;
    expect(within(section).getByText("gph")).toBeInTheDocument();
    expect(within(section).getByText("pending")).toBeInTheDocument();
    expect(within(section).getByText("На проверке")).toBeInTheDocument();
  });

  it("shows 422 invalid_engagement_type next to the engagement type select", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.put(engagementTypeUrl, () =>
        HttpResponse.json(
          {
            detail: {
              code: "invalid_engagement_type",
              message: "engagement_type must be gph or self_employed",
            },
          },
          { status: 422 },
        ),
      ),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Тип занятости" });
    const select = screen.getByLabelText("Тип занятости");
    await user.selectOptions(select, "gph");
    await user.click(screen.getByRole("button", { name: "Сохранить тип занятости" }));

    const error = await screen.findByText("engagement_type must be gph or self_employed");
    expect(select).toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById(select.getAttribute("aria-describedby") as string)).toBe(error);
  });

  it("does not put document numbers, identifiers, phone or email into telemetry logs", async () => {
    const user = userEvent.setup();
    const events: TelemetryEvent[] = [];
    configureTelemetrySink((event) => events.push(event));
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const documentNumber = "SECRET-DOC-778899";
    const inn = "SECRET-INN-500100732259";
    const phone = "+79991234567";
    const email = "ivan@example.com";
    let identifierAttempt = 0;

    server.use(
      http.get(profileUrl, () =>
        HttpResponse.json(buildProfile({ phone, email, documents: [], identifiers: [] })),
      ),
      http.post(documentsUrl, () =>
        HttpResponse.json(
          { detail: { code: "invalid_document", message: "Passport number is invalid" } },
          { status: 422 },
        ),
      ),
      http.put(`${apiBase}/v1/me/identifiers/:identifierType`, () => {
        identifierAttempt += 1;
        if (identifierAttempt === 1) return HttpResponse.error();
        return HttpResponse.json(buildIdentifier());
      }),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Документы" });
    await fillPassport(user, { number: documentNumber });
    await user.click(screen.getByRole("button", { name: "Добавить документ" }));
    await screen.findByText("Passport number is invalid");

    await user.type(screen.getByLabelText("ИНН"), inn);
    await user.click(screen.getByRole("button", { name: "Сохранить идентификатор" }));
    await screen.findByText("Не удалось связаться с сервером. Проверьте подключение и повторите попытку.");

    const serializedEvents = JSON.stringify(events);
    expect(serializedEvents).not.toContain(documentNumber);
    expect(serializedEvents).not.toContain(inn);
    expect(serializedEvents).not.toContain(phone);
    expect(serializedEvents).not.toContain(email);

    const logged = [
      ...consoleSpy.mock.calls,
      ...warnSpy.mock.calls,
      ...errorSpy.mock.calls,
    ]
      .map((call) => call.map((item) => (typeof item === "string" ? item : JSON.stringify(item))).join(" "))
      .join("\n");
    expect(logged).not.toContain(documentNumber);
    expect(logged).not.toContain(inn);
    expect(logged).not.toContain(phone);
    expect(logged).not.toContain(email);

    expect(JSON.stringify(window.localStorage)).not.toContain(documentNumber);
    expect(JSON.stringify(window.sessionStorage)).not.toContain(documentNumber);
    expect(JSON.stringify(window.sessionStorage)).not.toContain(inn);
  });

  it("explains the medical book requirement without a client-side change action", async () => {
    server.use(http.get(profileUrl, () => HttpResponse.json(buildProfile({ medical_book_status: "none" }))));
    renderProfile();

    const medical = await waitFor(() => {
      const node = document.querySelector("#medical-book") as HTMLElement | null;
      expect(node).not.toBeNull();
      return node as HTMLElement;
    });
    expect(within(medical).getByText("none")).toBeInTheDocument();
    expect(medical).toHaveTextContent("меняет оператор");
    expect(within(medical).getByText(/non_food/)).toBeInTheDocument();
    expect(within(medical).getByText(/food/)).toBeInTheDocument();
    expect(within(medical).queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("profile api client functions", () => {
  it("calls the performer endpoints with the expected methods and payloads", async () => {
    const calls: Array<{ path: string; options: unknown }> = [];
    const client = {
      request: async <T,>(path: string, options: unknown) => {
        calls.push({ path, options });
        return {} as T;
      },
    } as unknown as ApiClient;

    await createMeDocument(
      {
        document_type: "name_change_certificate",
        passport_kind: null,
        issuing_country_code: "RU",
        document_number: "CERT-1",
        issued_at: "2024-01-01",
        valid_from: null,
        valid_to: null,
        is_primary: false,
      },
      client,
    );
    await upsertMeIdentifier("snils", { identifier_value: "11223344595", country_code: "RU" }, client);
    await updateMeEngagementType("gph", client);

    expect(calls[0]?.path).toBe("/v1/me/documents");
    expect(calls[0]?.options).toMatchObject({ method: "POST", auth: "required" });
    expect(calls[1]?.path).toBe("/v1/me/identifiers/snils");
    expect(calls[1]?.options).toMatchObject({ method: "PUT", auth: "required" });
    expect(calls[2]?.path).toBe("/v1/me/performer-profile/engagement-type");
    expect(calls[2]?.options).toMatchObject({
      method: "PUT",
      auth: "required",
      body: { engagement_type: "gph" },
    });
  });
});
