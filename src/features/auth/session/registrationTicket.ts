import type { RegistrationTicketResponse } from "../../../api/auth";

const ticketStorageKey = "oms.auth.registration.ticket";
const idempotencyStorageKey = "oms.auth.registration.idempotency-key";

export type StoredRegistrationTicket = {
  registrationTicket: string;
  expiresAt: string;
  phone: string;
};

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function saveRegistrationTicket(response: RegistrationTicketResponse): StoredRegistrationTicket {
  const stored: StoredRegistrationTicket = {
    registrationTicket: response.registration_ticket,
    expiresAt: response.expires_at,
    phone: response.phone,
  };
  const storage = getStorage();
  if (storage) {
    storage.setItem(ticketStorageKey, JSON.stringify(stored));
    storage.removeItem(idempotencyStorageKey);
  }
  return stored;
}

export function readRegistrationTicket(nowMs = Date.now()): StoredRegistrationTicket | null {
  const storage = getStorage();
  if (!storage) return null;
  const raw = storage.getItem(ticketStorageKey);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      clearRegistrationTicket();
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.registrationTicket !== "string" ||
      record.registrationTicket.length === 0 ||
      typeof record.expiresAt !== "string" ||
      typeof record.phone !== "string"
    ) {
      clearRegistrationTicket();
      return null;
    }
    const expiresAtMs = Date.parse(record.expiresAt);
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
      clearRegistrationTicket();
      return null;
    }
    return {
      registrationTicket: record.registrationTicket,
      expiresAt: record.expiresAt,
      phone: record.phone,
    };
  } catch {
    clearRegistrationTicket();
    return null;
  }
}

export function clearRegistrationTicket(): void {
  const storage = getStorage();
  if (!storage) return;
  storage.removeItem(ticketStorageKey);
  storage.removeItem(idempotencyStorageKey);
}

export function readRegistrationIdempotencyKey(): string | null {
  const storage = getStorage();
  if (!storage) return null;
  const value = storage.getItem(idempotencyStorageKey);
  return value && value.length > 0 ? value : null;
}

export function saveRegistrationIdempotencyKey(key: string): void {
  const storage = getStorage();
  storage?.setItem(idempotencyStorageKey, key);
}
