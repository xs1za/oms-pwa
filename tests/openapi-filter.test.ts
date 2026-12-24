import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { filterPerformerOpenApi, isPerformerPath } from "../scripts/openapi-filter.mjs";

const fixturePath = path.resolve("tests/fixtures/openapi-sample.json");

describe("performer OpenAPI allowlist", () => {
  it("keeps performer paths and drops operator and ops paths", async () => {
    const document = JSON.parse(await readFile(fixturePath, "utf8"));
    const filtered = filterPerformerOpenApi(document);

    expect(Object.keys(filtered.paths)).toEqual(["/v1/auth/token", "/v1/me/performer-profile"]);
    expect(filtered.components.schemas).toHaveProperty("Token");
    expect(filtered.components.schemas).toHaveProperty("PerformerProfile");
    expect(filtered.components.schemas).not.toHaveProperty("OperatorPerson");
    expect(filtered.components.schemas).not.toHaveProperty("UnusedOpsSchema");
    expect(filtered.components.responses).toHaveProperty("TokenResponse");
  });

  it("matches the concrete performer endpoint families", () => {
    expect(isPerformerPath("/v1/auth/token")).toBe(true);
    expect(isPerformerPath("/v1/notification-channels/telegram/link")).toBe(true);
    expect(isPerformerPath("/v1/shift-offers/{token}/accept")).toBe(true);
    expect(isPerformerPath("/v1/people")).toBe(false);
    expect(isPerformerPath("/v1/shifts/{shiftId}/history")).toBe(false);
    expect(isPerformerPath("/internal/offers/{offerId}/delivery-link")).toBe(false);
  });
});
