const defaultApiBaseUrl = "https://api.oms.test";

export function getApiBaseUrl(): string {
  const runtimeApiBaseUrl =
    typeof window === "undefined" ? undefined : window.__PWA_CONFIG__?.API_BASE_URL;
  const configured =
    runtimeApiBaseUrl?.trim() ||
    import.meta.env.API_BASE_URL?.trim() ||
    defaultApiBaseUrl;
  const parsed = new URL(configured);
  if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") {
    throw new Error("API_BASE_URL must use HTTPS outside localhost");
  }
  return parsed.toString().replace(/\/$/, "");
}
