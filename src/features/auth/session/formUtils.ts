export function isValidPhoneInput(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

export function maskPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 4) return "***";
  const country = digits.length >= 11 ? `+${digits[0]}` : "";
  const lastTwo = digits.slice(-2);
  const operator = digits.length >= 11 ? "***" : "**";
  return `${country ? `${country} ` : ""}${operator} ***-${lastTwo}`;
}

export function isValidPassword(value: string): boolean {
  return value.length >= 8 && value.length <= 128;
}

export function isValidCode(value: string): boolean {
  return /^\d{6}$/.test(value.trim());
}

export function isValidEmail(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function readNextPath(search: string): string | null {
  const next = new URLSearchParams(search).get("next");
  if (!next) return null;
  if (!next.startsWith("/") || next.startsWith("//")) return null;
  if (next.includes("\\") || next.includes("://")) return null;
  return next;
}

export function isProtectedAppPath(path: string): boolean {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  return ["/profile", "/shifts", "/history", "/channels"].includes(pathname);
}

export function resolveSignedInDestination(canBook: boolean, nextPath: string | null): string {
  if (!canBook) return "/profile";
  if (nextPath && isProtectedAppPath(nextPath)) return nextPath;
  return "/shifts";
}
