import { describe, expect, it } from "vitest";
import { parseApiError, sanitizeSensitiveText } from "../../src/api/errors";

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
});
