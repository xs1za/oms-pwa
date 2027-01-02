const publicPaths = new Set(["/login", "/register", "/password-reset", "/shift-offers"]);

export type RedirectLocation = {
  pathname: string;
  search: string;
  hash: string;
  assign: (url: string) => void;
};

export function loginRedirectTarget(location: Pick<RedirectLocation, "pathname" | "search" | "hash">): string | null {
  if (publicPaths.has(location.pathname)) return null;
  const next = `${location.pathname}${location.search}${location.hash}`;
  return `/login?next=${encodeURIComponent(next)}`;
}

export function redirectToLogin(location?: RedirectLocation): void {
  const targetLocation =
    location ?? (typeof window === "undefined" ? null : (window.location as unknown as RedirectLocation));
  if (!targetLocation) return;
  const target = loginRedirectTarget(targetLocation);
  if (target) targetLocation.assign(target);
}
