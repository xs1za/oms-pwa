import { sanitizeSensitiveText } from "../api/errors";

export type TelemetryEvent = {
  name: string;
  code?: string;
  correlationId?: string;
};

type TelemetrySink = (event: Readonly<TelemetryEvent>) => void;

let sink: TelemetrySink = () => undefined;

export function configureTelemetrySink(nextSink: TelemetrySink): void {
  sink = nextSink;
}

export function emitTelemetry(event: TelemetryEvent): void {
  const safeEvent: TelemetryEvent = {
    name: sanitizeSensitiveText(event.name),
    ...(event.code ? { code: sanitizeSensitiveText(event.code) } : {}),
    ...(event.correlationId ? { correlationId: sanitizeSensitiveText(event.correlationId) } : {}),
  };
  sink(Object.freeze(safeEvent));
}
