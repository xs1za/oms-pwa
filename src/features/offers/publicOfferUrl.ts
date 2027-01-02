export const publicOfferRoutePath = "/shift-offers";
export const publicOfferTokenStorageKey = "oms.public-offer.capability-token";

export function isPublicOfferPath(pathname: string): boolean {
  return pathname === publicOfferRoutePath || pathname === `${publicOfferRoutePath}/`;
}

const capabilityFragmentPattern = /^#\/v1\/shift-offers\/([A-Za-z0-9._~-]+)$/;
const tokenPattern = /^[A-Za-z0-9._~-]+$/;

export type PublicOfferLink =
  | { kind: "valid"; token: string; trackToken: string | null }
  | { kind: "invalid" };

export type PublicOfferLinkInput = {
  hash: string;
  search: string;
  storedToken: string | null;
};

export function parseCapabilityFragment(hash: string): string | null {
  const match = capabilityFragmentPattern.exec(hash);
  return match?.[1] ?? null;
}

export function parseTrackingToken(search: string): string | null {
  const value = new URLSearchParams(search).get("track");
  if (!value || !tokenPattern.test(value)) return null;
  return value;
}

export function resolvePublicOfferLink(input: PublicOfferLinkInput): PublicOfferLink {
  if (input.hash.length > 0) {
    const token = parseCapabilityFragment(input.hash);
    if (!token) return { kind: "invalid" };
    return { kind: "valid", token, trackToken: parseTrackingToken(input.search) };
  }
  if (input.search.length > 0) return { kind: "invalid" };
  if (input.storedToken && tokenPattern.test(input.storedToken)) {
    return { kind: "valid", token: input.storedToken, trackToken: null };
  }
  return { kind: "invalid" };
}

function getSessionStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readStoredPublicOfferToken(storage: Storage | null = getSessionStorage()): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(publicOfferTokenStorageKey);
  } catch {
    return null;
  }
}

export function storePublicOfferToken(token: string, storage: Storage | null = getSessionStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(publicOfferTokenStorageKey, token);
  } catch {
    // Storage can be unavailable in private browsing; the current document still works.
  }
}

export function clearStoredPublicOfferToken(storage: Storage | null = getSessionStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(publicOfferTokenStorageKey);
  } catch {
    // Ignore unavailable storage.
  }
}

export function readInitialPublicOfferLink(): PublicOfferLink {
  if (typeof window === "undefined") return { kind: "invalid" };
  return resolvePublicOfferLink({
    hash: window.location.hash,
    search: window.location.search,
    storedToken: readStoredPublicOfferToken(),
  });
}

export function scrubPublicOfferUrl(): void {
  if (typeof window === "undefined") return;
  const { pathname, search, hash } = window.location;
  if (!search && !hash) return;
  window.history.replaceState(window.history.state, "", pathname);
}
