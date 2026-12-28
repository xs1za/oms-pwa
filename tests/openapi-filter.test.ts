import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertPerformerDocument,
  filterPerformerOpenApi,
  isPerformerOperation,
  isPerformerPath,
} from "../scripts/openapi-filter.mjs";

const fixturePath = path.resolve("tests/fixtures/openapi-sample.json");
const publicBundlePath = path.resolve("tests/fixtures/openapi-public.snapshot.json");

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

  it("matches the concrete performer endpoint families and methods", () => {
    expect(isPerformerPath("/v1/auth/token")).toBe(true);
    expect(isPerformerPath("/v1/notification-channels/telegram/link")).toBe(true);
    expect(isPerformerPath("/v1/shift-offers/{token}/accept")).toBe(true);
    expect(isPerformerPath("/v1/shifts/{shiftId}/bookings")).toBe(true);
    expect(isPerformerPath("/v1/people")).toBe(false);
    expect(isPerformerPath("/v1/shifts/{shiftId}/history")).toBe(false);
    expect(isPerformerPath("/v1/offer-links/{token}")).toBe(false);
    expect(isPerformerPath("/internal/offers/{offerId}/delivery-link")).toBe(false);

    expect(isPerformerOperation("/v1/shifts/{shiftId}", "GET")).toBe(true);
    expect(isPerformerOperation("/v1/shifts/{shiftId}", "PATCH")).toBe(false);
    expect(isPerformerOperation("/v1/shifts/{shiftId}/bookings", "POST")).toBe(true);
    expect(isPerformerOperation("/v1/shifts/{shiftId}/bookings", "GET")).toBe(false);
    expect(isPerformerOperation("/v1/shifts", "POST")).toBe(false);
    expect(isPerformerOperation("/v1/offer-links/{token}/confirm", "POST")).toBe(true);
    expect(isPerformerOperation("/v1/offer-links/{token}", "GET")).toBe(false);
  });

  it("filters the committed public bundle snapshot so operator operations and schemas never leak", async () => {
    const document = JSON.parse(await readFile(publicBundlePath, "utf8"));
    expect(() => assertPerformerDocument(document)).toThrow();
    const filtered = filterPerformerOpenApi(document);
    expect(() => assertPerformerDocument(filtered)).not.toThrow();

    const paths = filtered.paths as Record<string, Record<string, unknown>>;
    expect(paths).toHaveProperty("/v1/shifts/available");
    expect(paths).toHaveProperty("/v1/shifts/{shiftId}");
    expect(paths).toHaveProperty("/v1/shifts/{shiftId}/bookings");
    expect(Object.keys(paths["/v1/shifts/{shiftId}"] ?? {})).toEqual(expect.arrayContaining(["get"]));
    expect(paths["/v1/shifts/{shiftId}"]).not.toHaveProperty("patch");
    expect(paths["/v1/shifts/{shiftId}/bookings"]).toHaveProperty("post");
    expect(paths).toHaveProperty("/v1/offer-links/{token}/confirm");
    expect(paths).not.toHaveProperty("/v1/offer-links/{token}");
    expect(paths).not.toHaveProperty("/v1/shifts");
    expect(paths).not.toHaveProperty("/v1/people");
    expect(paths).not.toHaveProperty("/v1/operations/events");

    const serialized = JSON.stringify(filtered);
    for (const forbidden of [
      /\boms5CreateShift\b/,
      /\boms5UpdateShift\b/,
      /\boms5CreateOfferCampaign\b/,
      /\boms1ServiceLogin\b/,
      /\/internal\//,
    ]) {
      expect(serialized).not.toMatch(forbidden);
    }
    expect(serialized).toContain("oms5CreateShiftBooking");
  });
});
