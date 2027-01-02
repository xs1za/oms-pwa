import { ApiError, createUnknownApiError, parseApiError } from "./errors";
import { getApiBaseUrl, normalizeApiBaseUrl } from "./config";
import { readNextCursor, type CursorPage } from "./pagination";
import { clearSession, getAccessToken, refreshAccessToken } from "../auth/session";
import { redirectToLogin } from "../auth/redirect";
import { emitTelemetry } from "../shared/telemetry";

export type RequestAuth = "required" | "anonymous";

export type ApiRequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  auth?: RequestAuth;
  signal?: AbortSignal;
  idempotencyKey?: string;
  headers?: HeadersInit;
  /**
   * Opt-in replay for a non-GET request after a successful token refresh.
   * Use only for idempotent operations such as logout.
   */
  replayAfterRefresh?: boolean;
  /** Rebuilds the request body after a token refresh (for example a rotated refresh token). */
  bodyAfterRefresh?: () => unknown | Promise<unknown>;
};

export type ApiResponse<T> = {
  data: T;
  headers: Headers;
  status: number;
};

const requestTimeoutMs = 15_000;

export async function expireSession(): Promise<void> {
  await clearSession();
  redirectToLogin();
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

function buildSameOriginUrl(baseUrl: string, path: string): URL {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    throw new Error("API base URL must be a valid absolute URL");
  }
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error("API path must be an absolute path without a host");
  }
  const url = new URL(path, `${baseUrl.replace(/\/+$/, "")}/`);
  if (url.origin !== base.origin) {
    throw new Error("API path must use the configured API origin");
  }
  return url;
}

export class ApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl = getApiBaseUrl()) {
    this.baseUrl = normalizeApiBaseUrl(baseUrl);
  }

  async request<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
    return (await this.requestWithResponse<T>(path, options)).data;
  }

  async requestPage<T>(path: string, options: ApiRequestOptions = {}): Promise<CursorPage<T>> {
    const response = await this.requestWithResponse<{ items?: T[] }>(path, options);
    return {
      items: Array.isArray(response.data?.items) ? response.data.items : [],
      nextCursor: readNextCursor(response.headers),
    };
  }

  async requestWithResponse<T>(path: string, options: ApiRequestOptions = {}): Promise<ApiResponse<T>> {
    try {
      return await this.performRequest<T>(path, options);
    } catch (error) {
      if (error instanceof ApiError) {
        emitTelemetry({ name: "api_request_failed", code: error.code });
        throw error;
      }
      if (error instanceof DOMException && error.name === "AbortError") {
        throw error;
      }
      if (error instanceof DOMException && error.name === "TimeoutError") {
        emitTelemetry({ name: "api_request_failed", code: "timeout" });
        throw createUnknownApiError(0);
      }
      emitTelemetry({ name: "api_request_failed", code: "network_error" });
      throw createUnknownApiError(0);
    }
  }

  private async performRequest<T>(path: string, options: ApiRequestOptions): Promise<ApiResponse<T>> {
    const method = options.method ?? "GET";
    const auth = options.auth ?? "required";
    const url = buildSameOriginUrl(this.baseUrl, path);
    let token = auth === "required" ? getAccessToken() : null;
    let response = await this.fetchWithGetRetry(url, method, options, token);
    let sessionExpired = false;

    if (response.status === 401 && auth === "required" && (token || options.replayAfterRefresh)) {
      const refreshedToken = await refreshAccessToken(token, this.baseUrl);
      if (!refreshedToken) {
        await expireSession();
        sessionExpired = true;
      } else if (method === "GET" || options.replayAfterRefresh) {
        token = refreshedToken;
        const body = options.bodyAfterRefresh ? await options.bodyAfterRefresh() : options.body;
        response = await this.fetchOnce(url, method, { ...options, body }, token);
        if (response.status === 401) {
          await expireSession();
          sessionExpired = true;
        }
      } else {
        // POST/PUT/PATCH/DELETE are never replayed automatically. The session
        // is refreshed, but the stale 401 from the previous token is not
        // surfaced to the screen; the user can repeat the action safely.
        throw createUnknownApiError(401);
      }
    }

    const data = await readPayload(response);
    if (!response.ok) {
      const error = parseApiError(data, response.status, response.headers.get("Retry-After"));
      if (response.status === 401 && auth === "required" && !token && !sessionExpired) {
        await expireSession();
      }
      throw error;
    }

    return { data: data as T, headers: response.headers, status: response.status };
  }

  private async fetchWithGetRetry(
    url: URL,
    method: ApiRequestOptions["method"],
    options: ApiRequestOptions,
    token: string | null,
  ): Promise<Response> {
    let first: Response;
    try {
      first = await this.fetchOnce(url, method, options, token);
    } catch (error) {
      const retryable =
        method === "GET" &&
        !options.signal?.aborted &&
        !(error instanceof DOMException && (error.name === "AbortError" || error.name === "TimeoutError"));
      if (!retryable) throw error;
      // Exactly one automatic retry for a safe GET. Errors from the retry
      // propagate to requestWithResponse without a third attempt.
      return this.fetchOnce(url, method, options, token);
    }
    if (method !== "GET" || first.status < 500) return first;
    return this.fetchOnce(url, method, options, token);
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
