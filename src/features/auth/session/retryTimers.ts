const smsRetryTimerKey = "oms.auth.retry.sms";

/**
 * Registration and password reset share one SMS cooldown because OMS1 counts
 * both against the same per-phone SMS budget. Login has its own timer.
 */
import { normalizePhoneE164, phoneIdentity } from "../../../shared/phone";

export const retryTimerKeys = {
  registrationOtp: smsRetryTimerKey,
  login: "oms.auth.retry.login",
  passwordReset: smsRetryTimerKey,
} as const;

export type RetryTimerKey = (typeof retryTimerKeys)[keyof typeof retryTimerKeys];

export type RetryTimerState = {
  until: number;
  phone?: string;
};

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function parseTimerState(raw: string): RetryTimerState | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (typeof record.until !== "number" || !Number.isFinite(record.until)) return null;
    if (record.phone !== undefined && typeof record.phone !== "string") return null;
    return {
      until: record.until,
      ...(typeof record.phone === "string" ? { phone: record.phone } : {}),
    };
  } catch {
    return null;
  }
}

export function readRetryTimer(key: RetryTimerKey, nowMs = Date.now()): RetryTimerState | null {
  const storage = getStorage();
  if (!storage) return null;
  const raw = storage.getItem(key);
  if (!raw) return null;
  const state = parseTimerState(raw);
  if (!state || state.until <= nowMs) {
    storage.removeItem(key);
    return null;
  }
  return state;
}

/**
 * A timer stored with a phone only blocks that phone in any accepted format.
 * An empty phone field means the phone is not known yet (for example after
 * reload), so the timer stays visible until the user enters a different number.
 */
export function retryTimerMatchesPhone(state: RetryTimerState | null, phone?: string): boolean {
  if (!state) return false;
  if (!state.phone) return true;
  const candidate = phone?.trim();
  if (!candidate) return true;
  const storedIdentity = phoneIdentity(state.phone);
  return storedIdentity.length > 0 && storedIdentity === phoneIdentity(candidate);
}

export function saveRetryTimerUntil(key: RetryTimerKey, until: number, phone?: string): void {
  const storage = getStorage();
  if (!storage) return;
  if (!Number.isFinite(until) || until <= Date.now()) {
    storage.removeItem(key);
    return;
  }
  const storedPhone = phone ? (normalizePhoneE164(phone) ?? phone.trim()) : "";
  const state: RetryTimerState = { until, ...(storedPhone ? { phone: storedPhone } : {}) };
  storage.setItem(key, JSON.stringify(state));
}

export function saveRetryTimerSeconds(key: RetryTimerKey, seconds: number | null | undefined, phone?: string): number | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const until = Date.now() + Math.ceil(seconds) * 1000;
  saveRetryTimerUntil(key, until, phone);
  return until;
}

export function clearRetryTimer(key: RetryTimerKey): void {
  getStorage()?.removeItem(key);
}

export function clearAllRetryTimers(): void {
  const storage = getStorage();
  if (!storage) return;
  for (const key of new Set(Object.values(retryTimerKeys))) storage.removeItem(key);
}
