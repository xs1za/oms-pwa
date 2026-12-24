import { describe, expect, it } from "vitest";
import { parseApiError } from "../../src/api/errors";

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
    expect(parseApiError({ error: "failed" }, 502).message).toBe("Не удалось выполнить запрос. Повторите попытку позже.");
  });
});
