import { afterEach, describe, expect, it } from "vitest";
import { configureTelemetrySink, emitTelemetry, type TelemetryEvent } from "../../src/shared/telemetry";

describe("emitTelemetry", () => {
  afterEach(() => {
    configureTelemetrySink(() => undefined);
  });

  it("passes only sanitized event fields to the sink", () => {
    const events: TelemetryEvent[] = [];
    configureTelemetrySink((event) => events.push(event));

    emitTelemetry({
      name: "api_request_failed https://pwa.oms.test/shift-offers#/v1/shift-offers/capability-marker",
      code: "Bearer access-marker",
      correlationId: "track=track-marker refresh_token=refresh-marker",
    });

    expect(events).toHaveLength(1);
    const serialized = JSON.stringify(events[0]);
    expect(serialized).not.toContain("capability-marker");
    expect(serialized).not.toContain("access-marker");
    expect(serialized).not.toContain("track-marker");
    expect(serialized).not.toContain("refresh-marker");
    expect(Object.isFrozen(events[0])).toBe(true);
  });
});
