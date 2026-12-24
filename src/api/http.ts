import { ApiError, createUnknownApiError, parseApiError } from "./errors";
import { getApiBaseUrl } from "./config";
import { clearSession, getAccessToken, refreshAccessToken } from "../auth/session";

export type RequestAuth = "required" | "anonymous";

export type ApiRequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  auth?: RequestAuth;
  signal?: AbortSignal;
  idempotencyKey?: string;
  headers?: HeadersInit;
};

const requestTimeoutMs = 15_000;

async function expireSession(): Promise<void> {
  await clearSession();
  if (window.location.pathname !== "/login") window.location.assign("/login");
}

function createRequestSignal(parent?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(new DOMException("Request timed out", "TimeoutError")), requestTimeoutMs);
  const abortParent = () => controller.abort(parent?.reason);
  if (parent?.aborted) abortParent();
  else parent?.addEventListener("abort", abortParent, { once: true });
  return {
    signal: controller.signal,
    cleanup: () => {
      window.clearTimeout(timeoutId);
      parent?.removeEventListener("abort", abortParent);
    },
  };
}

async function readPayload(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) return null;
  return response.json().catch(() => null);
}

export class ApiClient {
  constructor(private readonly baseUrl = getApiBaseUrl()) {}

  async request<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
    const method = options.method ?? "GET";
    const auth = options.auth ?? "required";
    const url = new URL(path, `${this.baseUrl}/`);
    let token = auth === "required" ? getAccessToken() : null;

    let response = await this.fetchWithGetRetry(url, method, options, token);
    if (response.status === 401 && auth === "required" && token) {
      token = await refreshAccessToken(token, this.baseUrl);
      if (method === "GET" && token) {
        response = await this.fetchOnce(url, method, options, token);
        if (response.status === 401) await expireSession();
      }
    }

    const payload = await readPayload(response);
    if (!response.ok) {
      const error = parseApiError(payload, response.status);
      if (response.status === 401 && auth === "required" && !token) {
        await expireSession();
      }
      throw error;
    }

    return payload as T;
  }

  private async fetchWithGetRetry(
    url: URL,
    method: ApiRequestOptions["method"],
    options: ApiRequestOptions,
    token: string | null,
  ): Promise<Response> {
    try {
      const first = await this.fetchOnce(url, method, options, token);
      if (method === "GET" && first.status >= 500) return this.fetchOnce(url, method, options, token);
      return first;
    } catch (error) {
      if (method !== "GET" || options.signal?.aborted) throw error;
      return this.fetchOnce(url, method, options, token);
    }
  }

  private async fetchOnce(
    url: URL,
    method: ApiRequestOptions["method"],
    options: ApiRequestOptions,
    token: string | null,
  ): Promise<Response> {
    const request = createRequestSignal(options.signal);
    const headers = new Headers(options.headers);
    headers.set("Accept", "application/json");
    if (options.body !== undefined) headers.set("Content-Type", "application/json");
    if (token) headers.set("Authorization", `Bearer ${token}`);
    else headers.delete("Authorization");
    if (options.idempotencyKey) headers.set("Idempotency-Key", options.idempotencyKey);

    try {
      return await fetch(url, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: request.signal,
      });
    } finally {
      request.cleanup();
    }
  }
}

export const apiClient = new ApiClient();

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export { createUnknownApiError };
