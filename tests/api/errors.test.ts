import { describe, expect, it } from "vitest";
import { ApiError, parseApiError, parseRetryAfterSeconds, sanitizeSensitiveText } from "../../src/api/errors";

describe("parseApiError", () => {
  it("keeps a known contract code and redacts sensitive URLs", () => {
    const error = parseApiError(
      { detail: { code: "offer_token_not_found", message: "Invalid https://pwa.oms.test/shift-offers#/v1/shift-offers/secret-marker" } },
      404,
    );

    expect(error.code).toBe("offer_token_not_found");
    expect(error.httpStatus).toBe(404);
    expect(error.message).not.toContain("secret-marker");
  });

  it("maps unknown codes and malformed envelopes to a generic error", () => {
    expect(parseApiError({ detail: { code: "unlisted_code", message: "Sensitive text" } }, 500).code).toBe("unknown_error");
    expect(parseApiError({ detail: { code: "unlisted_code", message: "Sensitive text" } }, 500).message).toBe(
      "Не удалось выполнить запрос. Повторите попытку позже.",
    );
    expect(parseApiError({ error: "failed" }, 502).message).toBe("Не удалось выполнить запрос. Повторите попытку позже.");
  });

  it("recognizes new performer contract codes", () => {
    expect(parseApiError({ detail: { code: "people_service_unavailable", message: "OMS2 unavailable" } }, 503).code).toBe(
      "people_service_unavailable",
    );
  });
});

describe("parseRetryAfterSeconds", () => {
  it("parses delta seconds", () => {
    expect(parseRetryAfterSeconds("120")).toBe(120);
    expect(parseRetryAfterSeconds(" 0 ")).toBe(0);
  });

  it("parses an HTTP-date relative to now and clamps past dates to zero", () => {
    const now = Date.parse("2026-12-24T10:00:00Z");
    expect(parseRetryAfterSeconds(new Date(now + 90_000).toUTCString(), now)).toBe(90);
    expect(parseRetryAfterSeconds(new Date(now - 60_000).toUTCString(), now)).toBe(0);
  });

  it("returns null for missing, empty or malformed headers", () => {
    expect(parseRetryAfterSeconds(null)).toBeNull();
    expect(parseRetryAfterSeconds(undefined)).toBeNull();
    expect(parseRetryAfterSeconds("   ")).toBeNull();
    expect(parseRetryAfterSeconds("not a date")).toBeNull();
  });

  it("stores Retry-After on ApiError for both seconds and HTTP-date", () => {
    const payload = { detail: { code: "sms_limit_exceeded", message: "limit" } };
    const numeric = parseApiError(payload, 429, "45");
    expect(numeric).toBeInstanceOf(ApiError);
    expect(numeric.retryAfterSeconds).toBe(45);

    const now = Date.parse("2026-12-24T10:00:00Z");
    const date = parseApiError(payload, 429, new Date(now + 120_000).toUTCString(), now);
    expect(date.retryAfterSeconds).toBe(120);
  });
});

describe("sanitizeSensitiveText", () => {
  it("redacts tokens, tracking parameters, capability paths and referers", () => {
    const markers = [
      "access-marker",
      "refresh-marker",
      "track-marker",
      "capability-marker",
      "jwt-marker",
      "referer-marker",
    ];
    const sanitized = sanitizeSensitiveText(
      [
        "Authorization: Bearer access-marker",
        "refresh_token=refresh-marker",
        "https://pwa.oms.test/shift-offers?track=track-marker#/v1/shift-offers/capability-marker",
        "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJqd3QtbWFya2VyIn0.signature",
        "Referer: https://pwa.oms.test/?track=referer-marker",
        "access_token: refresh-marker",
      ].join(" | "),
    );

    for (const marker of markers) {
      expect(sanitized).not.toContain(marker);
    }
    expect(sanitized).toContain("Bearer [скрыто]");
    expect(sanitized).toContain("[ссылка]");
  });

  it("redacts passwords, OTP codes, registration tickets and phone numbers", () => {
    const markers = ["password-marker", "new-password-marker", "ticket-marker", "123456", "654321", "+79991234567"];
    const sanitized = sanitizeSensitiveText(
      [
        "password=password-marker",
        '{"new_password":"new-password-marker"}',
        "registration_ticket: ticket-marker",
        "otp=123456",
        "otp_code: 654321",
        "phone +79991234567",
      ].join(" | "),
    );

    for (const marker of markers) {
      expect(sanitized).not.toContain(marker);
    }
    expect(sanitized).toContain("[телефон]");
  });

  it.each([
    ["+79991234567", "+79991234567"],
    ["+7 (999) 123-45-67", "+7 (999) 123-45-67"],
    ["89991234567", "89991234567"],
    ["8 (999) 123-45-67", "8 (999) 123-45-67"],
    ["9991234567", "9991234567"],
    ["999 123-45-67", "999 123-45-67"],
  ])("redacts phone variant %s", (phone, marker) => {
    const sanitized = sanitizeSensitiveText(`Не удалось позвонить на ${phone}`);

    expect(sanitized).not.toContain(marker);
    expect(sanitized).not.toContain("999");
    expect(sanitized).toContain("[телефон]");
  });
});
