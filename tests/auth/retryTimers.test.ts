import { afterEach, describe, expect, it } from "vitest";
import {
  clearAllRetryTimers,
  readRetryTimer,
  retryTimerKeys,
  retryTimerMatchesPhone,
  saveRetryTimerSeconds,
} from "../../src/features/auth/session/retryTimers";
import { normalizePhoneE164, phoneIdentity } from "../../src/shared/phone";

describe("phone normalization", () => {
  it("normalizes supported Russian formats to E.164", () => {
    for (const phone of [
      "+79991234567",
      "+7 (999) 123-45-67",
      "89991234567",
      "8 (999) 123-45-67",
      "9991234567",
      "999 123-45-67",
    ]) {
      expect(normalizePhoneE164(phone)).toBe("+79991234567");
      expect(phoneIdentity(phone)).toBe("+79991234567");
    }
  });

  it("returns null for unsupported values and keeps raw identity fallback", () => {
    expect(normalizePhoneE164("+1234567")).toBeNull();
    expect(normalizePhoneE164("123")).toBeNull();
    expect(phoneIdentity(" custom ")).toBe("raw:custom");
  });
});

describe("retry timers", () => {
  afterEach(() => {
    clearAllRetryTimers();
    window.sessionStorage.clear();
  });

  it("shares one SMS cooldown between registration and password reset", () => {
    expect(retryTimerKeys.registrationOtp).toBe(retryTimerKeys.passwordReset);
    expect(retryTimerKeys.registrationOtp).not.toBe(retryTimerKeys.login);

    const until = saveRetryTimerSeconds(retryTimerKeys.registrationOtp, 60, "89991234567");
    expect(until).not.toBeNull();
    expect(readRetryTimer(retryTimerKeys.passwordReset)?.until).toBe(until);
    expect(readRetryTimer(retryTimerKeys.login)).toBeNull();
  });

  it("matches the stored phone in another accepted format only", () => {
    const until = saveRetryTimerSeconds(retryTimerKeys.passwordReset, 60, "+79991234567");
    const state = readRetryTimer(retryTimerKeys.passwordReset);

    expect(state).toEqual({ until, phone: "+79991234567" });
    expect(retryTimerMatchesPhone(state, "89991234567")).toBe(true);
    expect(retryTimerMatchesPhone(state, "9991234567")).toBe(true);
    expect(retryTimerMatchesPhone(state, "")).toBe(true);
    expect(retryTimerMatchesPhone(state, "+79990000000")).toBe(false);
  });
});
