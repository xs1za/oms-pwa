const challengeStorageKey = "oms.auth.registration.challenge";

export type StoredRegistrationChallenge = {
  challengeId: string;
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

export function saveRegistrationChallenge(challenge: StoredRegistrationChallenge): void {
  getStorage()?.setItem(challengeStorageKey, JSON.stringify(challenge));
}

export function readRegistrationChallenge(nowMs = Date.now()): StoredRegistrationChallenge | null {
  const storage = getStorage();
  if (!storage) return null;
  const raw = storage.getItem(challengeStorageKey);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      clearRegistrationChallenge();
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.challengeId !== "string" ||
      record.challengeId.length === 0 ||
      typeof record.expiresAt !== "string" ||
      typeof record.phone !== "string" ||
      record.phone.length === 0
    ) {
      clearRegistrationChallenge();
      return null;
    }
    const expiresAtMs = Date.parse(record.expiresAt);
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
      clearRegistrationChallenge();
      return null;
    }
    return {
      challengeId: record.challengeId,
      expiresAt: record.expiresAt,
      phone: record.phone,
    };
  } catch {
    clearRegistrationChallenge();
    return null;
  }
}

export function clearRegistrationChallenge(): void {
  getStorage()?.removeItem(challengeStorageKey);
}
