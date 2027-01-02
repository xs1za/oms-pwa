export type ApiErrorCode = string;

const knownCodes = new Set([
  "address_already_bound",
  "booking_already_exists",
  "booking_not_cancellable",
  "booking_not_found",
  "booking_overlap",
  "channel_binding_not_found",
  "channel_not_active",
  "consent_required",
  "idempotency_in_progress",
  "idempotency_key_reuse",
  "invalid_code",
  "invalid_cursor",
  "invalid_document",
  "invalid_engagement_type",
  "invalid_identifier",
  "invalid_period",
  "invalid_token",
  "link_expired",
  "link_not_found",
  "link_not_ready",
  "link_rate_limited",
  "login_rate_limited",
  "offer_cancelled",
  "offer_declined",
  "offer_expired",
  "offer_link_not_found",
  "offer_link_rate_limited",
  "offer_lost",
  "offer_not_active",
  "offer_not_found",
  "offer_token_not_found",
  "offer_unavailable",
  "people_service_unavailable",
  "performer_account_not_linked",
  "performer_blocked",
  "performer_not_ready",
  "performer_profile_not_found",
  "performer_profile_sync_pending",
  "performer_role_required",
  "performer_service_unavailable",
  "rate_limit_unavailable",
  "refresh_token_reused",
  "registration_already_completed",
  "registration_challenge_expired",
  "registration_incomplete",
  "registration_ticket_expired",
  "reset_request_expired",
  "retry_too_soon",
  "shift_already_assigned",
  "shift_already_booked",
  "shift_closed",
  "shift_not_bookable",
  "shift_not_found",
  "shift_not_sourcing",
  "shift_started",
  "sms_limit_exceeded",
  "sms_provider_unavailable",
  "telegram_already_linked",
  "telegram_unavailable",
  "token_expired",
  "token_revoked",
  "too_many_attempts",
  "unknown_channel",
  "validation_error",
  "weak_password",
]);

const genericErrorMessage = "Не удалось выполнить запрос. Повторите попытку позже.";

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly httpStatus: number;
  readonly retryAfterSeconds: number | null;
  readonly field: string | null;

  constructor(
    code: ApiErrorCode,
    message: string,
    httpStatus: number,
    retryAfterSeconds: number | null = null,
    field: string | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.retryAfterSeconds = retryAfterSeconds;
    this.field = field;
  }
}

export function parseRetryAfterSeconds(value: string | null | undefined, nowMs = Date.now()): number | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds)) return null;
    return Math.max(0, Math.ceil(seconds));
  }
  const timestamp = Date.parse(trimmed);
  if (Number.isNaN(timestamp)) return null;
  return Math.max(0, Math.ceil((timestamp - nowMs) / 1000));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function sanitizeSensitiveText(value: string): string {
  return value
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[ссылка]")
    .replace(/(\/v1\/(?:shift-offers|offer-links)\/)[^/?#\s"'<>]+/gi, "$1[скрыто]")
    .replace(/(\/public\/shift-offers\/)[^/?#\s"'<>]+/gi, "$1[скрыто]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [скрыто]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[токен]")
    .replace(/(\bReferer\s*[:=]\s*)[^\s,;]+/gi, "$1[скрыто]")
    .replace(
      /(["']?(?:track|access_token|refresh_token|token)["']?\s*[:=]\s*["']?)[^"'&#\s,}<>]*/gi,
      "$1[скрыто]",
    )
    .replace(
      /(["']?(?:password|new_password|registration_ticket|otp|otp_code)["']?\s*[:=]\s*["']?)[^"'&#\s,}<>]*/gi,
      "$1[скрыто]",
    )
    .replace(
      /(?:\+\d[\d\s().-]{8,20}\d|\b(?:[78][\s().-]*)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2}\b)/g,
      (match) => {
        const digits = match.replace(/\D/g, "");
        return digits.length >= 10 && digits.length <= 15 ? "[телефон]" : match;
      },
    );
}

export function parseApiError(
  payload: unknown,
  httpStatus: number,
  retryAfterHeader?: string | null,
  nowMs = Date.now(),
): ApiError {
  const retryAfterSeconds = parseRetryAfterSeconds(retryAfterHeader, nowMs);
  if (!isRecord(payload) || !isRecord(payload.detail)) {
    return new ApiError("unknown_error", genericErrorMessage, httpStatus, retryAfterSeconds);
  }

  const { code, message, field } = payload.detail;
  if (typeof code !== "string" || typeof message !== "string" || !knownCodes.has(code)) {
    return new ApiError("unknown_error", genericErrorMessage, httpStatus, retryAfterSeconds);
  }

  return new ApiError(
    code,
    sanitizeSensitiveText(message),
    httpStatus,
    retryAfterSeconds,
    typeof field === "string" && field.length > 0 ? field : null,
  );
}

export function createUnknownApiError(httpStatus: number): ApiError {
  return new ApiError("unknown_error", genericErrorMessage, httpStatus);
}
