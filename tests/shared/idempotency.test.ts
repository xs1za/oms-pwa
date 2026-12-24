import { describe, expect, it } from "vitest";
import { createIdempotencyKey } from "../../src/shared/idempotency";

describe("createIdempotencyKey", () => {
  it("returns a UUIDv4 for one user action", () => {
    expect(createIdempotencyKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  });
});
