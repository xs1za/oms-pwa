import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, parseApiError } from "../../src/api/errors";
import { resolveIdentifierErrorField } from "../../src/features/profile/formErrors";
import { IdentifierForm } from "../../src/features/profile/IdentifierForm";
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

describe("profile review fixes", () => {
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

  it("clears the valid_from error when switching to name_change_certificate", async () => {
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
    await user.type(screen.getByLabelText("Номер документа"), "4510123456");
    fireEvent.change(screen.getByLabelText("Дата выдачи"), { target: { value: "2015-05-06" } });
    await user.click(screen.getByRole("button", { name: "Добавить документ" }));

    expect(await screen.findByText("Укажите дату начала действия паспорта.")).toBeInTheDocument();
    expect(screen.getByLabelText("Действует с")).toHaveAttribute("aria-invalid", "true");

    await user.selectOptions(screen.getByLabelText("Тип документа"), "name_change_certificate");

    expect(screen.queryByText("Укажите дату начала действия паспорта.")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Действует с")).toHaveAttribute("aria-invalid", "false");
    expect(postCalls).toBe(0);
  });

  it("keeps the identifier form values after a network error and blocks double submit while pending", async () => {
    const user = userEvent.setup();
    let calls = 0;
    let resolveFirst!: () => void;
    const firstPending = new Promise<Response>((resolve) => {
      resolveFirst = () => resolve(HttpResponse.error());
    });
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.put(`${apiBase}/v1/me/identifiers/:identifierType`, () => {
        calls += 1;
        return firstPending;
      }),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Идентификаторы" });
    const input = screen.getByLabelText("ИНН");
    await user.type(input, "500100732259");
    const button = screen.getByRole("button", { name: "Сохранить идентификатор" });
    await user.click(button);
    await waitFor(() => expect(calls).toBe(1));

    expect(button).toBeDisabled();
    await user.click(button);
    expect(calls).toBe(1);

    resolveFirst();
    expect(
      await screen.findByText("Не удалось связаться с сервером. Проверьте подключение и повторите попытку."),
    ).toBeInTheDocument();
    expect(input).toHaveValue("500100732259");
    expect(screen.getByLabelText("Код страны")).toHaveValue("RU");
    expect(button).toBeEnabled();
  });

  it("allows a manual identifier retry after a network error", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.put(`${apiBase}/v1/me/identifiers/:identifierType`, () => {
        calls += 1;
        if (calls === 1) return HttpResponse.error();
        return HttpResponse.json(buildIdentifier({ identifier_id: "ident-retry" }));
      }),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Идентификаторы" });
    await user.type(screen.getByLabelText("ИНН"), "500100732259");
    await user.click(screen.getByRole("button", { name: "Сохранить идентификатор" }));
    await screen.findByText("Не удалось связаться с сервером. Проверьте подключение и повторите попытку.");

    await user.click(screen.getByRole("button", { name: "Сохранить идентификатор" }));
    expect(await screen.findByText("Идентификатор сохранён.")).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it("blocks double engagement type submit while pending and preserves the choice after a network error", async () => {
    const user = userEvent.setup();
    let calls = 0;
    let resolveFirst!: () => void;
    const firstPending = new Promise<Response>((resolve) => {
      resolveFirst = () => resolve(HttpResponse.error());
    });
    server.use(
      http.get(profileUrl, () => HttpResponse.json(buildProfile())),
      http.put(engagementTypeUrl, () => {
        calls += 1;
        if (calls === 1) return firstPending;
        return HttpResponse.json({ engagement_type: "gph", engagement_type_validation_status: "pending" });
      }),
    );

    renderProfile();
    await screen.findByRole("heading", { name: "Документы" });
    const select = screen.getByLabelText("Тип занятости");
    await user.selectOptions(select, "gph");
    const button = screen.getByRole("button", { name: "Сохранить тип занятости" });
    await user.click(button);
    await waitFor(() => expect(calls).toBe(1));

    expect(button).toBeDisabled();
    await user.click(button);
    expect(calls).toBe(1);

    resolveFirst();
    expect(
      await screen.findByText("Не удалось связаться с сервером. Проверьте подключение и повторите попытку."),
    ).toBeInTheDocument();
    expect(select).toHaveValue("gph");
    expect(button).toBeEnabled();

    await user.click(button);
    expect(await screen.findByText("Тип занятости сохранён.")).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it("renders IdentifierForm without a ToastProvider and still submits", async () => {
    const user = userEvent.setup();
    let sentBody: unknown = null;
    window.__PWA_CONFIG__ = { API_BASE_URL: apiBase };
    server.use(
      http.put(`${apiBase}/v1/me/identifiers/:identifierType`, async ({ request }) => {
        sentBody = await request.json();
        return HttpResponse.json(buildIdentifier());
      }),
    );

    render(<IdentifierForm />);
    const input = screen.getByLabelText("ИНН");
    await user.type(input, "500100732259");
    await user.click(screen.getByRole("button", { name: "Сохранить идентификатор" }));

    await waitFor(() => expect(input).toHaveValue(""));
    expect(sentBody).toEqual({ identifier_value: "500100732259", country_code: "RU" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not map generic validation_error responses to identifier_value", () => {
    const generic = parseApiError(
      { detail: { code: "validation_error", message: "Request body must be valid JSON" } },
      422,
    );
    expect(resolveIdentifierErrorField(generic)).toBeNull();

    const checksum = new ApiError("invalid_identifier", "Russian individual INN checksum is invalid", 422);
    expect(resolveIdentifierErrorField(checksum)).toBe("identifier_value");

    const country = new ApiError(
      "invalid_identifier",
      "country_code must be RU for INN/SNILS in this API version",
      422,
    );
    expect(resolveIdentifierErrorField(country)).toBe("country_code");
  });
});
