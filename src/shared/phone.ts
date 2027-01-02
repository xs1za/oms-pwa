const phoneCharsPattern = /^\+?[\d\s().-]+$/;

/**
 * Normalizes a Russian phone number the same way OMS1 does: +7XXXXXXXXXX.
 * Returns null for values that do not match a supported phone format.
 */
export function normalizePhoneE164(value: string): string | null {
  const candidate = value.trim();
  if (!candidate || !phoneCharsPattern.test(candidate)) return null;
  let digits = candidate.replace(/\D/g, "");
  if (candidate.startsWith("+")) {
    if (digits.length !== 11 || !digits.startsWith("7")) return null;
  } else if (digits.length === 11 && (digits.startsWith("7") || digits.startsWith("8"))) {
    digits = `7${digits.slice(1)}`;
  } else if (digits.length === 10) {
    digits = `7${digits}`;
  } else {
    return null;
  }
  return digits.startsWith("7") ? `+${digits}` : null;
}

/**
 * Comparison key for timers. Valid Russian phone formats map to one value,
 * so +79991234567, 89991234567 and 9991234567 share the same cooldown.
 * Invalid values fall back to the trimmed raw string.
 */
export function phoneIdentity(value: string): string {
  const normalized = normalizePhoneE164(value);
  if (normalized) return normalized;
  const trimmed = value.trim();
  if (!trimmed) return "";
  return `raw:${trimmed}`;
}
