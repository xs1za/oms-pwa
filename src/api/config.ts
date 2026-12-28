const defaultApiBaseUrl = "https://api.oms.test";

function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

export function parseApiBaseUrl(configured: string): URL {
  const value = configured.trim();
  const schemeMatch = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value);
  if (!schemeMatch) {
    throw new Error("API_BASE_URL must be a valid absolute URL");
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("API_BASE_URL must be a valid absolute URL");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("API_BASE_URL must use HTTP or HTTPS");
  }

  const authority = value.slice(schemeMatch[0].length);
  if (!authority || authority.startsWith("/") || authority.startsWith("\\")) {
    throw new Error("API_BASE_URL must include a hostname");
  }
  if (!parsed.hostname) {
    throw new Error("API_BASE_URL must include a hostname");
  }
  if (parsed.username || parsed.password) {
    throw new Error("API_BASE_URL must not contain credentials");
  }
  if (parsed.pathname !== "/") {
    throw new Error("API_BASE_URL must not contain a path");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("API_BASE_URL must not contain query or fragment");
  }
  if (parsed.protocol !== "https:" && !isLoopbackHost(parsed.hostname)) {
    throw new Error("API_BASE_URL must use HTTPS outside localhost");
  }
  return parsed;
}

export function normalizeApiBaseUrl(configured: string): string {
  return parseApiBaseUrl(configured).origin;
}

export function getApiBaseUrl(): string {
  const runtimeApiBaseUrl =
    typeof window === "undefined" ? undefined : window.__PWA_CONFIG__?.API_BASE_URL;
  const configured =
    runtimeApiBaseUrl?.trim() ||
    import.meta.env.API_BASE_URL?.trim() ||
    defaultApiBaseUrl;
  return normalizeApiBaseUrl(configured);
}
